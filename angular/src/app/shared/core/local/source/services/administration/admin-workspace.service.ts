import { BASE_GROUP_IDS, isBaseGroupId } from '../../../../contracts/groups/group-type';
import { WorkspaceUsersRepository } from "../../repositories/accounts/workspace-users.repository";
import { Injectable, inject } from '@angular/core';

import type { UserDto } from '../../../../contracts/accounts/workspace-user.interface';
import type {
  AdminChatMessageDto,
  AdminDashboardDto,
  AdminFeedbackDto,
  AdminModerationStore,
  AdminReportDto,
  AdminReportedUserDto,
  AdminReviewCountsDto,
  AdminUserDto
} from '../../../../contracts/administration/admin.interface';
import type { AdminReviewStatusFilter } from '../../../../base/services/administration/admin-workspace-data.service';
import { LocalAdminModerationRepository } from '../../repositories/content/admin-moderation.repository';
import { LocalAdminModerationService } from '../content/admin-moderation.service';
import { LocalAdminSupportSessionService } from '../accounts/admin-support-session.service';
import { LocalRouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/local/source/services/platform/route-delay.service';

const ADMIN_WORKSPACE_LOAD_ROUTE = '/admin';
const ADMIN_BLOCKED_USERS_LOAD_ROUTE = '/admin/reports/blocked-users';
const ADMIN_REPORTS_RESOLVE_ROUTE = '/admin/reports/resolve';
const ADMIN_FEEDBACK_RESOLVE_ROUTE = '/admin/feedback/resolve';

function latestReportFirst(first: AdminReportedUserDto, second: AdminReportedUserDto): number {
  return Date.parse(second.lastReportedAtIso ?? '') - Date.parse(first.lastReportedAtIso ?? '');
}

@Injectable({
  providedIn: 'root'
})
export class LocalAdminWorkspaceService extends LocalRouteDelayService {
  private readonly users = inject(WorkspaceUsersRepository);
  private readonly moderationRepository = inject(LocalAdminModerationRepository);
  private readonly moderationService = inject(LocalAdminModerationService);
  private readonly supportSession = inject(LocalAdminSupportSessionService);

  async loadDashboard(
    adminUserId?: string,
    filters: { reportsStatus?: AdminReviewStatusFilter; feedbackStatus?: AdminReviewStatusFilter } = {}
  ): Promise<AdminDashboardDto> {
    return await this.loadDashboardSlice(adminUserId, ADMIN_WORKSPACE_LOAD_ROUTE, dashboard => ({
      ...dashboard,
      reportedUsers: this.filterReportedUsers(dashboard.reportedUsers, filters.reportsStatus),
      feedback: this.filterFeedback(dashboard.feedback, filters.feedbackStatus)
    }));
  }

  async loadBlockedUsers(adminUserId?: string): Promise<AdminReportedUserDto[]> {
    return await this.loadDashboardSlice(adminUserId, ADMIN_BLOCKED_USERS_LOAD_ROUTE, dashboard => dashboard.blockedUsers);
  }

  async setReportResolved(reportId: string, resolved: boolean, adminUserId?: string): Promise<AdminDashboardDto> {
    return this.resolveReview('reports', reportId, resolved, adminUserId);
  }

  async setFeedbackResolved(feedbackId: string, resolved: boolean, adminUserId?: string): Promise<AdminDashboardDto> {
    return this.resolveReview('feedback', feedbackId, resolved, adminUserId);
  }

  private resolveReview(
    queue: 'reports' | 'feedback', id: string, resolved: boolean, adminUserId?: string
  ): Promise<AdminDashboardDto> {
    const route = queue === 'reports' ? ADMIN_REPORTS_RESOLVE_ROUTE : ADMIN_FEEDBACK_RESOLVE_ROUTE;
    return this.withRouteDelay(route, async () => {
      await this.moderationRepository.whenReady();
      const admin = this.mergeStoredAdminProfile(this.resolveDemoAdmin(adminUserId));
      const { store, review, wasResolved } = await this.moderationRepository.setReviewResolved(
        queue, (id ?? '').trim(), admin.id, resolved, userId => this.moderationService.requireScope(admin.id, userId)
      );
      if (resolved && !wasResolved) {
        if ('reporterUserId' in review) {
          if (review.reporterUserId) {
            await this.moderationService.sendSupportMessage(
              review.reporterUserId, admin, this.reportResolvedMessage(review), 'solved'
            );
          }
        } else if (review.userId) {
          await this.moderationService.sendFeedbackResolvedNotification(
            review.id, review.userId, admin, this.feedbackResolvedMessage(review), review.subject
          );
        }
      }
      return this.buildDemoDashboard(admin, store);
    });
  }

  private async loadDashboardSlice<T>(
    adminUserId: string | undefined,
    route: string,
    select: (dashboard: AdminDashboardDto) => T
  ): Promise<T> {
    const read = this.readDashboard(adminUserId).then(select);
    const delay = this.waitForRouteDelay(route);
    try {
      const [value] = await Promise.all([read, delay]);
      return value;
    } catch (error) {
      await delay.catch(() => undefined);
      throw error;
    }
  }

  private resolveDemoAdmin(adminUserId?: string): AdminUserDto {
    const id = `${adminUserId ?? ''}`.trim();
    const profile = this.users.queryUserById(id);
    if (profile?.admin && isBaseGroupId(profile.workspaceGroupId) && profile.accountUserId) {
      const account = this.resolveDemoAdmin(profile.accountUserId);
      return { ...account, id: profile.id, name: profile.name, initials: profile.initials, images: profile.images };
    }
    if (id === 'admin-demo-noel') {
      return {
        id: 'admin-demo-noel',
        name: 'Noel Safety',
        initials: 'NS',
        email: 'admin2@myscoutee.local',
        images: this.demoAdminImages('admin-demo-noel')
      };
    }
    return {
      id: 'admin-demo-ava',
      name: 'Ava',
      initials: 'AM',
      email: 'admin1@myscoutee.local',
      images: this.demoAdminImages('admin-demo-ava')
    };
  }

  private async readDashboard(adminUserId?: string): Promise<AdminDashboardDto> {
    await this.moderationRepository.whenReady();
    const store = await this.moderationRepository.readStore();
    if (!store?.reports?.length && !store?.feedback?.length) {
      throw new Error('Demo admin workspace is not bootstrapped.');
    }
    return this.buildDemoDashboard(this.resolveDemoAdmin(adminUserId), store);
  }

  private buildDemoDashboard(admin: AdminUserDto, store: AdminModerationStore): AdminDashboardDto {
    const activeAdminProfile = this.supportSession.findUser(admin.id);
    const activeAdmin = this.mergeStoredAdminProfile(admin, activeAdminProfile);
    const groupId = this.users.queryUserById(admin.id)?.workspaceGroupId ?? null;
    const reviewCountsByScope: Record<string, AdminReviewCountsDto> = Object.fromEntries(
      ['main', ...BASE_GROUP_IDS].map(scope => [scope, {
        reportsUnresolved: 0, reportsResolved: 0, feedbackUnresolved: 0, feedbackResolved: 0
      }])
    );
    const reportsByUser = new Map<string, AdminReportDto[]>();
    for (const report of store.reports) {
      const scope = this.moderationService.baseGroupId(report.reporterUserId || report.targetUserId);
      reviewCountsByScope[scope ?? 'main'][this.isReviewResolved(report) ? 'reportsResolved' : 'reportsUnresolved']++;
      if (scope !== groupId) continue;
      const key = report.targetUserId.trim();
      if (!key) continue;
      const reports = reportsByUser.get(key) ?? [];
      if (!reports.length) reportsByUser.set(key, reports);
      reports.push(this.enrichDemoReport(report));
    }
    const feedback: AdminFeedbackDto[] = [];
    for (const item of store.feedback) {
      const scope = this.moderationService.baseGroupId(item.userId);
      reviewCountsByScope[scope ?? 'main'][this.isReviewResolved(item) ? 'feedbackResolved' : 'feedbackUnresolved']++;
      if (scope === groupId) feedback.push(this.enrichDemoFeedback(item));
    }
    const reportedUsers = [...reportsByUser.entries()].map(([userId, reports]) => {
      const user = this.supportSession.findUser(userId);
      const sortedReports = reports.sort((first, second) =>
        Date.parse(second.createdDate) - Date.parse(first.createdDate)
      );
      return {
        userId,
        name: user?.name ?? 'Reported user',
        initials: user?.initials ?? '??',
        gender: user?.gender ?? 'woman',
        city: user?.city ?? '',
        imageUrl: this.firstUserImage(user),
        profileStatus: user?.profileStatus ?? 'public',
        reportCount: sortedReports.length,
        lastReportedAtIso: sortedReports[0].createdDate ?? null,
        blockedAtIso: user?.profileStatus === 'blocked' ? sortedReports[0].createdDate ?? store.seededAtIso : null,
        ...this.supportSession.supportChatSummary(activeAdmin.id, userId),
        reports: sortedReports
      };
    }).sort(latestReportFirst);
    return {
      activeAdmin,
      activeAdminProfile,
      reportedUsers,
      blockedUsers: this.demoBlockedUsers(store, reportsByUser, activeAdmin.id),
      feedback: feedback.sort((first, second) =>
        Date.parse(second.createdDate) - Date.parse(first.createdDate)
      ),
      reviewCounts: reviewCountsByScope[groupId ?? 'main'],
      reviewCountsByScope
    };
  }

  private demoBlockedUsers(
    store: AdminModerationStore,
    reportsByUser: Map<string, AdminReportDto[]>,
    adminId: string
  ): AdminReportedUserDto[] {
    const groupId = this.moderationService.baseGroupId(adminId);
    const reportedBlocked = this.users.queryBlockedUsers()
      .filter(user => this.moderationService.baseGroupId(user.id) === groupId);
    return reportedBlocked.map(user => {
      const reports = reportsByUser.get(user.id)?.slice() ?? [];
      return {
        userId: user.id,
        name: user.name,
        initials: user.initials,
        gender: user.gender,
        city: user.city,
        imageUrl: this.firstUserImage(user),
        profileStatus: user.profileStatus,
        reportCount: reports.length,
        lastReportedAtIso: reports[0]?.createdDate ?? store.seededAtIso,
        blockedAtIso: reports[0]?.createdDate ?? store.seededAtIso,
        ...this.supportSession.supportChatSummary(adminId, user.id),
        reports
      };
    }).sort(latestReportFirst);
  }

  private enrichDemoFeedback(feedback: AdminFeedbackDto): AdminFeedbackDto {
    const user = this.supportSession.findUser(feedback.userId);
    return {
      ...feedback,
      userName: user?.name ?? feedback.userName,
      userImageUrl: this.firstUserImage(user) ?? feedback.userImageUrl ?? null
    };
  }

  private enrichDemoReport(report: AdminReportDto): AdminReportDto {
    const reporter = this.supportSession.findUser(report.reporterUserId);
    return {
      ...report,
      reporterImageUrl: this.firstUserImage(reporter) ?? report.reporterImageUrl ?? null,
      chatMessages: this.demoChatMessages(report)
    };
  }

  private demoChatMessages(report: AdminReportDto): AdminChatMessageDto[] {
    const { reporterUserId, targetUserId, chatId, messageId } = report;
    if (!chatId) return [...(report.chatMessages ?? [])];
    const evidence = this.supportSession.reportEvidence(reporterUserId, targetUserId, chatId, messageId ?? '');
    if (!evidence) return [];
    const { message } = evidence;
    return [{
      id: message.messageId,
      sender: message.senderName,
      senderUserId: targetUserId,
      senderInitials: message.senderAvatar.initials,
      senderGender: message.senderAvatar.gender,
      text: message.bodyText,
      time: message.timeLabel,
      sentAtIso: message.sentAtIso
    }];
  }

  private filterReportedUsers(
    users: AdminReportedUserDto[],
    status: AdminReviewStatusFilter | null | undefined
  ): AdminReportedUserDto[] {
    if (!status) {
      return users;
    }
    return users.map(user => {
      const reports = user.reports.filter(report => this.matchesReviewStatus(report, status));
      return {
        ...user,
        reportCount: reports.length,
        lastReportedAtIso: reports[0]?.createdDate ?? null,
        reports
      };
    }).filter(user => user.reports.length > 0);
  }

  private filterFeedback(
    feedback: AdminFeedbackDto[],
    status: AdminReviewStatusFilter | null | undefined
  ): AdminFeedbackDto[] {
    return status
      ? feedback.filter(item => this.matchesReviewStatus(item, status))
      : feedback;
  }

  private matchesReviewStatus(
    item: { resolvedAtIso?: string | null } | null | undefined,
    status: AdminReviewStatusFilter
  ): boolean {
    const resolved = this.isReviewResolved(item);
    return status === 'resolved' ? resolved : !resolved;
  }

  private isReviewResolved(item: { resolvedAtIso?: string | null } | null | undefined): boolean {
    return `${item?.resolvedAtIso ?? ''}`.trim().length > 0;
  }

  private reportResolvedMessage(report: AdminReportDto): string {
    const subject = `${report.handle ?? ''}`.trim();
    return subject
      ? `Your report about ${subject} has been reviewed by MyScoutee moderation. Thank you for helping keep MyScoutee safe.`
      : 'Your report has been reviewed by MyScoutee moderation. Thank you for helping keep MyScoutee safe.';
  }

  private feedbackResolvedMessage(feedback: AdminFeedbackDto): string {
    const subject = `${feedback.subject ?? ''}`.trim();
    return subject
      ? `Your feedback "${subject}" has been reviewed by MyScoutee. Thank you for helping improve the app.`
      : 'Your feedback has been reviewed by MyScoutee. Thank you for helping improve the app.';
  }

  private firstUserImage(user: UserDto | null | undefined): string | null {
    return user?.images?.find(image => image.trim().length > 0) ?? null;
  }

  private mergeStoredAdminProfile(admin: AdminUserDto, stored = this.supportSession.findUser(admin.id)): AdminUserDto {
    if (!stored) {
      return admin;
    }
    const name = this.adminDisplayName(`${stored.name ?? ''}`.trim() || admin.name);
    return {
      ...admin,
      name,
      initials: `${stored.initials ?? ''}`.trim() || this.initialsFromName(name),
      headline: `${stored.headline ?? ''}`.trim() || admin.headline || null,
      about: `${stored.about ?? ''}`.trim() || admin.about || null,
      images: [...(stored.images ?? admin.images ?? [])]
    };
  }

  private demoAdminImages(adminUserId: string): string[] {
    return adminUserId.includes('noel')
      ? ['https://randomuser.me/api/portraits/men/75.jpg']
      : ['https://randomuser.me/api/portraits/women/65.jpg'];
  }

  private adminDisplayName(name: string | undefined): string {
    return `${name ?? ''}`.trim().replace(/(?<=\s)Moderation$/i, '').trimEnd() || 'Admin';
  }

  private initialsFromName(name: string): string {
    return name.split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map(part => part.charAt(0).toUpperCase())
      .join('');
  }
}
