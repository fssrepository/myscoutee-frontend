import { isBaseGroupId } from '../../../../contracts/groups/group-type';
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
const ADMIN_REPORTS_LOAD_ROUTE = '/admin/reports';
const ADMIN_BLOCKED_USERS_LOAD_ROUTE = '/admin/reports/blocked-users';
const ADMIN_FEEDBACK_LOAD_ROUTE = '/admin/feedback';
const ADMIN_REPORTS_RESOLVE_ROUTE = '/admin/reports/resolve';
const ADMIN_FEEDBACK_RESOLVE_ROUTE = '/admin/feedback/resolve';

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

  async loadReportedUsers(adminUserId?: string, status?: AdminReviewStatusFilter): Promise<AdminReportedUserDto[]> {
    return await this.loadDashboardSlice(
      adminUserId,
      ADMIN_REPORTS_LOAD_ROUTE,
      dashboard => this.filterReportedUsers(dashboard.reportedUsers, status)
    );
  }

  async loadBlockedUsers(adminUserId?: string): Promise<AdminReportedUserDto[]> {
    return await this.loadDashboardSlice(adminUserId, ADMIN_BLOCKED_USERS_LOAD_ROUTE, dashboard => dashboard.blockedUsers);
  }

  async loadFeedback(adminUserId?: string, status?: AdminReviewStatusFilter): Promise<AdminFeedbackDto[]> {
    return await this.loadDashboardSlice(
      adminUserId,
      ADMIN_FEEDBACK_LOAD_ROUTE,
      dashboard => this.filterFeedback(dashboard.feedback, status)
    );
  }

  async setReportResolved(reportId: string, resolved: boolean, adminUserId?: string): Promise<AdminDashboardDto> {
    return this.withRouteDelay(ADMIN_REPORTS_RESOLVE_ROUTE, async (): Promise<AdminDashboardDto> => {
      await this.moderationRepository.whenReady();
      const admin = this.mergeStoredAdminProfile(this.resolveDemoAdmin(adminUserId));
      const normalizedReportId = `${reportId ?? ''}`.trim();
      const storeBefore = await this.moderationRepository.readStore();
      const reportBefore = storeBefore?.reports?.find(report => report.id === normalizedReportId) ?? null;
      if (!reportBefore) throw new Error('Report not found');
      this.moderationService.requireScope(admin.id, reportBefore.reporterUserId || reportBefore.targetUserId);
      const wasResolved = this.isReviewResolved(reportBefore);
      const store = await this.moderationRepository.setReportResolved(
        normalizedReportId,
        admin.id,
        resolved ? new Date().toISOString() : null
      );
      const report = store?.reports?.find(item => item.id === normalizedReportId) ?? null;
      if (resolved && !wasResolved && report?.reporterUserId) {
        await this.moderationService.sendSupportMessage(
          report.reporterUserId,
          admin,
          this.reportResolvedMessage(report),
          'solved'
        );
      }
      return store ? this.buildDemoDashboard(admin, store) : await this.readDashboard(admin.id);
    });
  }

  async setFeedbackResolved(feedbackId: string, resolved: boolean, adminUserId?: string): Promise<AdminDashboardDto> {
    return this.withRouteDelay(ADMIN_FEEDBACK_RESOLVE_ROUTE, async (): Promise<AdminDashboardDto> => {
      await this.moderationRepository.whenReady();
      const admin = this.mergeStoredAdminProfile(this.resolveDemoAdmin(adminUserId));
      const normalizedFeedbackId = `${feedbackId ?? ''}`.trim();
      const storeBefore = await this.moderationRepository.readStore();
      const feedbackBefore = storeBefore?.feedback?.find(item => item.id === normalizedFeedbackId) ?? null;
      if (!feedbackBefore) throw new Error('Feedback not found');
      this.moderationService.requireScope(admin.id, feedbackBefore.userId);
      const wasResolved = this.isReviewResolved(feedbackBefore);
      const store = await this.moderationRepository.setFeedbackResolved(
        normalizedFeedbackId,
        admin.id,
        resolved ? new Date().toISOString() : null
      );
      const feedback = store?.feedback?.find(item => item.id === normalizedFeedbackId) ?? null;
      if (resolved && !wasResolved && feedback?.userId) {
        await this.moderationService.sendFeedbackResolvedNotification(
          feedback.id,
          feedback.userId,
          admin,
          this.feedbackResolvedMessage(feedback),
          feedback.subject
        );
      }
      return store ? this.buildDemoDashboard(admin, store) : await this.readDashboard(admin.id);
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

  resolveDemoAdmin(adminUserId?: string): AdminUserDto {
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
    const activeAdmin = this.mergeStoredAdminProfile(admin);
    const groupId = this.users.queryUserById(admin.id)?.workspaceGroupId ?? null;
    const reviewCountsByScope = Object.fromEntries(['main', 'myscoutee-work', 'myscoutee-community'].map(scope => {
      const baseId = scope === 'main' ? null : scope;
      return [scope, this.demoReviewCounts({ ...store,
        reports: store.reports.filter(report => this.moderationService.baseGroupId(report.reporterUserId || report.targetUserId) === baseId),
        feedback: store.feedback.filter(item => this.moderationService.baseGroupId(item.userId) === baseId)
      })];
    }));
    const inScope = (userId: string) => this.moderationService.baseGroupId(userId) === groupId;
    store = { ...store, reports: store.reports.filter(report => inScope(report.reporterUserId || report.targetUserId)),
      feedback: store.feedback.filter(item => inScope(item.userId)) };
    const reportsByUser = new Map<string, AdminReportDto[]>();
    for (const report of store.reports) {
      const key = report.targetUserId.trim();
      if (!key) {
        continue;
      }
      reportsByUser.set(key, [...(reportsByUser.get(key) ?? []), this.enrichDemoReport(report)]);
    }
    const reportedUsers = [...reportsByUser.entries()].map(([userId, reports]) => {
      const user = this.supportSession.findUser(userId);
      const sortedReports = [...reports].sort((first, second) =>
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
        lastReportedAtIso: sortedReports[0]?.createdDate ?? null,
        blockedAtIso: user?.profileStatus === 'blocked' ? sortedReports[0]?.createdDate ?? store.seededAtIso : null,
        hasSupportChat: this.demoSupportChatExists(activeAdmin.id, userId),
        supportChatUnread: this.demoSupportChatUnread(activeAdmin.id, userId),
        supportChatId: this.demoSupportChatId(activeAdmin.id, userId),
        reports: sortedReports
      };
    }).sort((first, second) =>
      Date.parse(`${second.lastReportedAtIso ?? ''}`) - Date.parse(`${first.lastReportedAtIso ?? ''}`)
    );
    return {
      activeAdmin,
      activeAdminProfile: this.supportSession.findUser(activeAdmin.id),
      reportedUsers,
      blockedUsers: this.demoBlockedUsers(store, reportsByUser, activeAdmin.id),
      feedback: [...store.feedback].sort((first, second) =>
        Date.parse(second.createdDate) - Date.parse(first.createdDate)
      ).map(item => this.enrichDemoFeedback(item)),
      reviewCounts: this.demoReviewCounts(store),
      reviewCountsByScope
    };
  }

  private demoBlockedUsers(
    store: AdminModerationStore,
    reportsByUser: Map<string, AdminReportDto[]>,
    adminId: string
  ): AdminReportedUserDto[] {
    const groupId = this.moderationService.baseGroupId(adminId);
    const reportedBlocked = this.users.queryAllUsers()
      .filter(user => user.profileStatus === 'blocked' && this.moderationService.baseGroupId(user.id) === groupId);
    return reportedBlocked.map(user => {
      const reports = [...(reportsByUser.get(user.id) ?? [])].sort((first, second) =>
        Date.parse(second.createdDate) - Date.parse(first.createdDate)
      );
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
        hasSupportChat: this.demoSupportChatExists(adminId, user.id),
        supportChatUnread: this.demoSupportChatUnread(adminId, user.id),
        supportChatId: this.demoSupportChatId(adminId, user.id),
        reports
      };
    }).sort((first, second) =>
      Date.parse(`${second.lastReportedAtIso ?? ''}`) - Date.parse(`${first.lastReportedAtIso ?? ''}`)
    );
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
      chatMessages: report.chatId ? this.demoChatMessages(report) : [...(report.chatMessages ?? [])]
    };
  }

  private demoChatMessages(report: AdminReportDto): AdminChatMessageDto[] {
    const { reporterUserId, targetUserId, chatId, messageId } = report;
    if (!chatId || !messageId || !targetUserId) return [];
    const chat = this.supportSession.findChatById(reporterUserId, chatId);
    if (!chat?.memberIds.includes(targetUserId)) return [];
    const message = this.supportSession.findChatMessage(chat, messageId);
    if (!message || message.senderAvatar?.userId !== targetUserId) return [];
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

  private demoSupportChatExists(adminId: string, userId: string): boolean {
    const normalizedUserId = `${userId ?? ''}`.trim();
    const normalizedAdminId = `${adminId ?? ''}`.trim();
    if (!normalizedUserId || !normalizedAdminId) {
      return false;
    }
    return Boolean(this.supportSession.findChatById(normalizedAdminId, `c-support-admin-${normalizedUserId}`));
  }

  private demoSupportChatUnread(adminId: string, userId: string): number {
    const normalizedUserId = `${userId ?? ''}`.trim();
    const normalizedAdminId = `${adminId ?? ''}`.trim();
    if (!normalizedUserId || !normalizedAdminId) {
      return 0;
    }
    const chat = this.supportSession.findChatById(normalizedAdminId, `c-support-admin-${normalizedUserId}`);
    return Math.max(0, Math.trunc(Number(chat?.unread) || 0));
  }

  private demoSupportChatId(adminId: string, userId: string): string | null {
    const normalizedUserId = `${userId ?? ''}`.trim();
    const normalizedAdminId = `${adminId ?? ''}`.trim();
    if (!normalizedUserId || !normalizedAdminId) {
      return null;
    }
    return this.supportSession.findChatById(normalizedAdminId, `c-support-admin-${normalizedUserId}`)?.id ?? null;
  }

  private demoReviewCounts(store: AdminModerationStore): AdminReviewCountsDto {
    return {
      reportsUnresolved: (store.reports ?? []).filter(report => !this.isReviewResolved(report)).length,
      reportsResolved: (store.reports ?? []).filter(report => this.isReviewResolved(report)).length,
      feedbackUnresolved: (store.feedback ?? []).filter(item => !this.isReviewResolved(item)).length,
      feedbackResolved: (store.feedback ?? []).filter(item => this.isReviewResolved(item)).length
    };
  }

  private filterReportedUsers(
    users: readonly AdminReportedUserDto[],
    status: AdminReviewStatusFilter | null | undefined
  ): AdminReportedUserDto[] {
    if (!status) {
      return [...users];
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
    feedback: readonly AdminFeedbackDto[],
    status: AdminReviewStatusFilter | null | undefined
  ): AdminFeedbackDto[] {
    return status
      ? feedback.filter(item => this.matchesReviewStatus(item, status))
      : [...feedback];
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

  private mergeStoredAdminProfile(admin: AdminUserDto): AdminUserDto {
    const stored = this.supportSession.findUser(admin.id);
    if (!stored) {
      return admin;
    }
    const name = this.adminDisplayName(`${stored.name ?? ''}`.trim() || admin.name);
    return {
      ...admin,
      name,
      initials: `${stored.initials ?? ''}`.trim() || this.initialsFromName(name, admin.initials),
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

  private adminDisplayName(name: string): string {
    return `${name ?? ''}`.trim().replace(/(?<=\s)Moderation$/i, '').trimEnd() || 'Admin';
  }

  private initialsFromName(name: string, fallback: string): string {
    const initials = name.trim().split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map(part => part.charAt(0).toUpperCase())
      .join('');
    return initials || fallback;
  }
}
