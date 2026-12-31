import {
  HttpErrorResponse
} from '@angular/common/http';
import {
  computed,
  Injectable,
  inject,
  signal
} from '@angular/core';

import { transportCount } from '@fssrepository/myscoutee-base/app/shared/core/common/chat-counters';
import { workspaceChatCounters } from '../../../../core/common/workspace-chat-counters';
import { USER_BY_ID_LOAD_CONTEXT_KEY } from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/account-actions';
import type { AdminDashboardDto, AdminFeedbackDto, AdminReportDto, AdminReportedUserDto, AdminUserDto } from '../../../../core/contracts/administration/admin.interface';
import type { AdminModerationActionResult, AdminModerationUserPatch } from '../../../../core/base/services/content/admin-moderation.service';
import type { ProfileExtDto, UserDto } from '../../../../core/contracts/accounts/workspace-user.interface';
import { APP_STORAGE_KEYS } from '@fssrepository/myscoutee-base/app/shared/core/common/storage-scope';
import {
  AdminMenuStore
} from './admin-menu.store';
import { WorkspaceUserProfileStore } from '../profile/workspace-user-profile.store';
import { AppRuntimeStore } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/app/app-runtime.store';
import { ActivityStore } from '../activity/activity.store';

const ADMIN_SESSION_STORAGE_KEY = APP_STORAGE_KEYS.adminSession;

@Injectable({
  providedIn: 'root'
})
export class AdminWorkspaceStore {
  private readonly userProfileStore = inject(WorkspaceUserProfileStore);
  private readonly runtimeStore = inject(AppRuntimeStore);
  private readonly activityStore = inject(ActivityStore);
  private readonly adminMenuStore = inject(AdminMenuStore);
  private readonly dashboardRef = signal<AdminDashboardDto | null>(null);
  private readonly busyRef = signal(false);
  private readonly errorRef = signal('');
  private readonly accessDeniedRef = signal(false);

  readonly dashboard = this.dashboardRef.asReadonly();
  private readonly reported = computed(() => this.dashboardRef()?.reportedUsers);
  private readonly blocked = computed(() => this.dashboardRef()?.blockedUsers);
  private readonly reportedPositions = computed(() => this.positions(this.reported()));
  private readonly blockedPositions = computed(() => this.positions(this.blocked()));
  private readonly reportsById = computed(() => {
    const reports = new Map<string, AdminReportDto>();
    // A user may be in both lists. The review queue has precedence.
    const add = (user: AdminReportedUserDto) => user.reports.forEach(report => {
      if (!reports.has(report.id)) reports.set(report.id, report);
    });
    this.reported()?.forEach(add);
    this.blocked()?.forEach(add);
    return reports;
  });

  private positions(users: AdminReportedUserDto[] | undefined) {
    const positions = new Map<string, number>();
    users?.forEach((user, i) => {
      if (!positions.has(user.userId)) positions.set(user.userId, i);
    });
    return positions;
  }

  reportedUser(userId: string): AdminReportedUserDto | undefined {
    const id = userId.trim();
    const position = this.reportedPositions().get(id);
    return position === undefined ? this.blockedUser(id) : this.reported()![position];
  }

  blockedUser(userId: string): AdminReportedUserDto | undefined {
    const position = this.blockedPositions().get(userId.trim());
    return position === undefined ? undefined : this.blocked()![position];
  }

  report(reportId: string): AdminReportDto | undefined {
    return this.reportsById().get(reportId.trim());
  }

  readonly reviewCounts = computed(() => this.dashboardRef()?.reviewCounts ?? null);
  reviewCountsForScope(groupId: string | null) {
    return this.dashboardRef()?.reviewCountsByScope?.[groupId ?? 'main'] ?? null;
  }
  readonly menuReviewCounts = computed(() => {
    const counts = this.reviewCounts();
    return {
      reports: transportCount(counts?.reportsUnresolved),
      feedback: transportCount(counts?.feedbackUnresolved)
    };
  });
  readonly busy = this.busyRef.asReadonly();
  readonly error = this.errorRef.asReadonly();
  readonly accessDenied = this.accessDeniedRef.asReadonly();

  setBusy(busy: boolean): void {
    this.busyRef.set(busy);
  }

  setError(error: string): void {
    this.errorRef.set(error);
  }

  clearError(): void {
    this.errorRef.set('');
  }

  setAccessDenied(accessDenied: boolean): void {
    this.accessDeniedRef.set(accessDenied);
  }

  prepareSelectedAdminSession(adminUserId: string): string {
    const normalizedAdminUserId = adminUserId.trim();
    if (normalizedAdminUserId) {
      this.persistAdminSession(normalizedAdminUserId);
    }
    return normalizedAdminUserId;
  }

  applyDashboard(dashboard: AdminDashboardDto): AdminDashboardDto {
    const normalized = this.normalizeDashboard(dashboard);
    this.dashboardRef.set(normalized);
    this.activateAdminProfile(normalized);
    return normalized;
  }

  applyBlockedUsers(users: readonly AdminReportedUserDto[]): AdminReportedUserDto[] {
    const normalized = users.map(user => this.normalizeReportedUser(user, true));
    this.patchDashboard({ blockedUsers: normalized });
    return normalized;
  }

  applyAdminMenuCounters(adminUserId: string, counters: { adminJobs: number; adminMetrics: number }): void {
    const normalizedAdminUserId = `${adminUserId ?? ''}`.trim();
    if (!normalizedAdminUserId) {
      return;
    }
    this.activityStore.patchUserCounterOverrides(normalizedAdminUserId, counters);
    const currentUser = this.userProfileStore.getUserProfile(normalizedAdminUserId);
    if (!currentUser) {
      return;
    }
    this.userProfileStore.setUserProfile({
      ...currentUser,
      activities: {
        ...currentUser.activities,
        adminJobs: counters.adminJobs,
        adminMetrics: counters.adminMetrics
      }
    });
  }

  applyModerationActionResult(userId: string, result: AdminModerationActionResult | null): void {
    if (!result) return;
    if (result.dashboard) this.applyDashboard(result.dashboard);
    const patched = this.patchModerationUser(result.userPatch);
    const selected = this.adminMenuStore.selectedReportedUser();
    if (selected?.userId !== userId) return;

    const user = patched?.userId === userId ? patched : this.reportedUser(userId) ?? selected;
    const reportId = this.adminMenuStore.selectedReport()?.id;
    const report = result.dashboard && reportId ? this.report(reportId) : undefined;
    if (report?.targetUserId === userId) {
      this.adminMenuStore.openReportDetail(user, report);
    } else {
      this.adminMenuStore.setSelectedReportedUser(user);
    }
  }

  patchModerationUser(patch: AdminModerationUserPatch | null | undefined): AdminReportedUserDto | null {
    const dashboard = this.dashboardRef();
    const normalizedUserId = `${patch?.userId ?? ''}`.trim();
    if (!dashboard || !normalizedUserId) {
      return null;
    }

    const currentUser = this.reportedUser(normalizedUserId);
    if (!currentUser) {
      return null;
    }
    const patchedUser = this.normalizeReportedUser({
      ...currentUser,
      profileStatus: patch?.profileStatus ?? currentUser.profileStatus,
      blockedAtIso: patch?.blockedAtIso !== undefined ? patch.blockedAtIso : currentUser.blockedAtIso,
      hasSupportChat: patch?.hasSupportChat !== undefined ? patch.hasSupportChat : currentUser.hasSupportChat,
      supportChatUnread: patch?.supportChatUnread !== undefined ? patch.supportChatUnread : currentUser.supportChatUnread,
      supportChatId: patch?.supportChatId !== undefined ? patch.supportChatId : currentUser.supportChatId
    });

    const reportedIndex = this.reportedPositions().get(normalizedUserId);
    let reportedUsers = dashboard.reportedUsers;
    if (reportedIndex !== undefined) {
      reportedUsers = reportedUsers.slice();
      reportedUsers[reportedIndex] = patchedUser;
    }
    const blockedIndex = this.blockedPositions().get(normalizedUserId);
    let blockedUsers = dashboard.blockedUsers;
    if (blockedIndex !== undefined) {
      blockedUsers = blockedUsers.slice();
      if (patchedUser.profileStatus === 'blocked') blockedUsers[blockedIndex] = patchedUser;
      else blockedUsers.splice(blockedIndex, 1);
    } else if (patchedUser.profileStatus === 'blocked') {
      blockedUsers = this.sortReportedUsersByDate([...blockedUsers, patchedUser]);
    }
    this.patchDashboard({ reportedUsers, blockedUsers });
    return patchedUser;
  }

  clearAdminSessionState(): void {
    this.dashboardRef.set(null);
    this.adminMenuStore.clear();
    this.accessDeniedRef.set(false);
    this.userProfileStore.setActiveUserId('');
    this.clearStoredAdminSession();
  }

  handleAdminAccessDeniedState(sessionUserId = ''): void {
    this.dashboardRef.set(null);
    this.adminMenuStore.clear();
    this.accessDeniedRef.set(true);
    this.errorRef.set('This account does not have admin access.');
    this.clearStoredAdminSession();
    this.userProfileStore.setActiveUserId(sessionUserId.trim());
  }

  currentAdminUserId(): string {
    return this.dashboardRef()?.activeAdmin.id ?? this.readStoredAdminId();
  }

  persistAdminSession(adminUserId: string): void {
    if (typeof localStorage === 'undefined') {
      return;
    }
    localStorage.setItem(ADMIN_SESSION_STORAGE_KEY, JSON.stringify({ adminUserId }));
  }

  readStoredAdminId(): string {
    if (typeof localStorage === 'undefined') {
      return '';
    }
    const raw = localStorage.getItem(ADMIN_SESSION_STORAGE_KEY);
    if (!raw) {
      return '';
    }
    try {
      const parsed = JSON.parse(raw) as { adminUserId?: unknown };
      return typeof parsed.adminUserId === 'string' ? parsed.adminUserId.trim() : '';
    } catch {
      return '';
    }
  }

  clearStoredAdminSession(): void {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(ADMIN_SESSION_STORAGE_KEY);
    }
  }

  adminErrorMessage(error: unknown): string {
    if (this.isAdminAccessDenied(error)) {
      return 'This account does not have admin access.';
    }
    if (error instanceof HttpErrorResponse && typeof error.error?.message === 'string' && error.error.message.trim()) {
      return error.error.message.trim();
    }
    if (error instanceof Error && error.message.trim()) {
      return error.message;
    }
    return 'Admin workspace is unavailable.';
  }

  isAdminAccessDenied(error: unknown): boolean {
    return error instanceof HttpErrorResponse && (error.status === 401 || error.status === 403);
  }

  private normalizeDashboard(dashboard: AdminDashboardDto): AdminDashboardDto {
    return {
      activeAdmin: {
        ...dashboard.activeAdmin,
        headline: `${dashboard.activeAdmin.headline ?? ''}`.trim() || null,
        about: `${dashboard.activeAdmin.about ?? ''}`.trim() || null,
        images: [...(dashboard.activeAdmin.images ?? [])]
      },
      activeAdminProfile: dashboard.activeAdminProfile
        ? {
            ...dashboard.activeAdminProfile,
            headline: `${dashboard.activeAdminProfile.headline ?? ''}`.trim(),
            about: `${dashboard.activeAdminProfile.about ?? ''}`.trim(),
            images: [...(dashboard.activeAdminProfile.images ?? [])]
          }
        : null,
      reportedUsers: (dashboard.reportedUsers ?? []).map(user => this.normalizeReportedUser(user)),
      blockedUsers: (dashboard.blockedUsers ?? []).map(user => this.normalizeReportedUser(user, true)),
      feedback: (dashboard.feedback ?? []).map(item => this.normalizeFeedback(item)),
      reviewCountsByScope: dashboard.reviewCountsByScope,
      reviewCounts: dashboard.reviewCounts
        ? {
            reportsUnresolved: transportCount(dashboard.reviewCounts.reportsUnresolved),
            reportsResolved: transportCount(dashboard.reviewCounts.reportsResolved),
            feedbackUnresolved: transportCount(dashboard.reviewCounts.feedbackUnresolved),
            feedbackResolved: transportCount(dashboard.reviewCounts.feedbackResolved)
          }
        : null
    };
  }

  private patchDashboard(patch: Partial<Pick<AdminDashboardDto, 'reportedUsers' | 'blockedUsers'>>): void {
    const dashboard = this.dashboardRef();
    if (!dashboard) {
      return;
    }
    const nextDashboard = {
      ...dashboard,
      ...patch
    };
    this.dashboardRef.set(nextDashboard);
    this.activateAdminProfile(nextDashboard);
  }

  private normalizeFeedback(item: AdminFeedbackDto): AdminFeedbackDto {
    return {
      ...item,
      userImageUrl: `${item.userImageUrl ?? ''}`.trim() || null
    };
  }

  private normalizeReportedUser(user: AdminReportedUserDto, blockedFallback = false): AdminReportedUserDto {
    return {
      ...user,
      imageUrl: `${user.imageUrl ?? ''}`.trim() || null,
      blockedAtIso: `${user.blockedAtIso ?? (blockedFallback ? user.lastReportedAtIso : '') ?? ''}`.trim() || null,
      hasSupportChat: user.hasSupportChat === true,
      supportChatUnread: transportCount(user.supportChatUnread),
      supportChatId: `${user.supportChatId ?? ''}`.trim() || null,
      reports: (user.reports ?? []).map(report => ({
        ...report,
        reporterImageUrl: `${report.reporterImageUrl ?? ''}`.trim() || null,
        chatMessages: [...(report.chatMessages ?? [])]
      }))
    };
  }

  private sortReportedUsersByDate(users: AdminReportedUserDto[]): AdminReportedUserDto[] {
    return users.sort((first, second) =>
      (Date.parse(second.lastReportedAtIso ?? second.blockedAtIso ?? '') || 0)
        - (Date.parse(first.lastReportedAtIso ?? first.blockedAtIso ?? '') || 0)
    );
  }

  private activateAdminProfile(dashboard: AdminDashboardDto): void {
    const admin = dashboard.activeAdmin;
    const user = this.buildAdminProfile(admin, dashboard);
    this.userProfileStore.setProfileExt(this.buildAdminProfileExt(user));
    this.userProfileStore.setActiveUserId(user.id);
    this.runtimeStore.setStatus(USER_BY_ID_LOAD_CONTEXT_KEY, 'success');
    this.activityStore.patchUserCounterOverrides(user.id, {
      game: dashboard.reviewCounts?.reportsUnresolved ?? 0,
      chats: user.activities.chats,
      chat: workspaceChatCounters({ ...user.activities.chat, all: user.activities.chat?.all ?? user.activities.chats }),
      events: dashboard.reportedUsers.length,
      hosting: 0,
      invitations: 0,
      tickets: 0,
      feedback: dashboard.reviewCounts?.feedbackUnresolved ?? 0,
      adminJobs: user.activities.adminJobs,
      adminMetrics: user.activities.adminMetrics
    });
  }

  private buildAdminProfile(admin: AdminUserDto, dashboard: AdminDashboardDto): UserDto {
    const existingAdminProfile = this.userProfileStore.getUserProfile(admin.id) ?? dashboard.activeAdminProfile ?? null;
    const name = `${existingAdminProfile?.name ?? admin.name}`.trim() || admin.name;
    const initials = `${existingAdminProfile?.initials ?? admin.initials}`.trim() || this.initialsFromName(name, admin.initials);
    const headline = `${existingAdminProfile?.headline ?? admin.headline ?? ''}`.trim() || 'Moderation workspace';
    const about = `${existingAdminProfile?.about ?? admin.about ?? ''}`.trim() || 'Reviews reports, feedback, and support chats.';
    const images = (existingAdminProfile?.images?.length ? existingAdminProfile.images : admin.images!)
      .map(image => `${image ?? ''}`.trim())
      .filter(image => image.length > 0);
    return {
      ...existingAdminProfile,
      id: admin.id,
      name,
      age: 0,
      birthday: '',
      city: 'Admin',
      height: '',
      physique: '',
      languages: ['English'],
      horoscope: '',
      initials,
      gender: admin.id.includes('noel') ? 'man' : 'woman',
      statusText: 'Admin workspace',
      hostTier: 'Admin',
      traitLabel: 'Safety',
      completion: 100,
      headline,
      about,
      images,
      profileStatus: 'public',
      admin: true,
      activities: {
        game: dashboard.reviewCounts?.reportsUnresolved ?? 0,
        chats: transportCount(existingAdminProfile?.activities?.chats),
        chat: existingAdminProfile?.activities?.chat
          ? { ...existingAdminProfile.activities.chat }
          : {
              all: 0,
              event: 0,
              subEvent: 0,
              group: 0,
              service: 0,
              contacts: 0,
              campaign: 0,
              cases: 0,
              groupSupport: 0,
              appSupport: 0
            },
        invitations: 0,
        events: dashboard.reportedUsers.length,
        hosting: 0,
        cars: 0,
        accommodation: 0,
        supplies: 0,
        tickets: 0,
        contacts: 0,
        feedback: dashboard.reviewCounts?.feedbackUnresolved ?? 0,
        adminJobs: transportCount(existingAdminProfile?.activities?.adminJobs),
        adminMetrics: transportCount(existingAdminProfile?.activities?.adminMetrics)
      }
    };
  }

  private buildAdminProfileExt(user: UserDto): ProfileExtDto {
    return {
      profile: user,
      experienceEntries: this.userProfileStore.getProfileExt(user.id)?.experienceEntries ?? []
    };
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
