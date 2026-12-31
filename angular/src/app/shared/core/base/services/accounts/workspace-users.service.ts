import { AccountActions, USER_PROFILE_SAVE_CONTEXT_KEY, USER_BY_ID_LOAD_CONTEXT_KEY } from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/account-actions';
import { TRANSPORT_ADAPTERS, HTTP_ADAPTER, LOCAL_ADAPTER, type AdapterInstance } from '../../product-adapters';

import { GroupWorkspaceContextService } from '../groups/group-workspace-context.service';
import { WorkspaceLocationService } from './workspace-location.service';
import { SessionService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/session.service';
import { AffiliateReferralService } from '../integrations/affiliate-referral.service';
import { Injectable, computed, signal, inject } from '@angular/core';

import { type ActivityCounters } from '../../../../ui/context';

import type { BootstrapProcessState } from '../platform/workspace-bootstrap.service';
import type {
  ProfileExtDto,
  ProfileExtByIdQueryResponse,
  UserSelectorListItemDto,
  UserSelectorRole,
  UserDeleteRequestDto,
  UserFeedbackSubmitRequestDto,
  UserDto,
  InterfaceMode,
  UserGameSettings,
  UserMenuCounterDeltasDto,
  UserMenuCountersDto,
  UserReportUserSubmitRequestDto,
  UserRealtimeLongPollResponseDto,
  UserSubmitActionResponseDto
} from '../../../contracts/accounts/workspace-user.interface';
import type { EventExploreFilterDraft, EventExploreFilterPreferences, UserGameFilterPreferencesDto } from '../../../contracts/common/activity.interface';
import { cloneUserProfile } from '../../../../ui/context/stores/app/workspace-profile.utils';
import { WorkspaceUserProfileStore } from '../../../../ui/context/stores/profile/workspace-user-profile.store';
import { DEFAULT_LOAD_STATE } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/app/app-runtime.store';
import { ActivityStore } from '../../../../ui/context/stores/activity/activity.store';
import { TicketOfflineCacheService } from '../platform/ticket-offline-cache.service';
import { UserRealtimeUiConverter } from '../../../../ui/converters/profile/user-realtime-ui.converter';

export { USER_GAME_CARDS_LOAD_CONTEXT_KEY } from '../../../common/workspace-constants';

const USER_PROFILE_EXT_LOAD_CONTEXT_KEY = 'user-profile-ext';
export const USER_FEEDBACK_SUBMIT_CONTEXT_KEY = 'user-feedback-submit';
export const USER_REPORT_USER_SUBMIT_CONTEXT_KEY = 'user-report-user-submit';
export const USER_DELETE_CONTEXT_KEY = 'user-delete';

@Injectable({
  providedIn: 'root'
})
export class WorkspaceUsersService extends AccountActions {
  protected readonly transportAdapters = inject(TRANSPORT_ADAPTERS);
  private readonly workspace = inject(GroupWorkspaceContextService);
  private readonly session = inject(SessionService);
  private readonly location = inject(WorkspaceLocationService);
  private readonly affiliateReferral = inject(AffiliateReferralService);
  protected readonly localUsersService = this.transportAdapters.reference(LOCAL_ADAPTER.USERS);
  private readonly httpUsersService = this.transportAdapters.reference(HTTP_ADAPTER.USERS);
  private readonly userProfileStore = inject(WorkspaceUserProfileStore);

  private readonly activityStore = inject(ActivityStore);

  private readonly offlineCache = inject(TicketOfflineCacheService);
  private readonly profileExtLoadSession = signal<string | null>(null);
  private initialWorkspace: { session: string | null; groupId: string | null } | null = null;
  readonly profileExtLoadState = computed(() => {
    const session = this.session.identity();
    return session && session === this.profileExtLoadSession()
      ? this.runtimeStore.getLoadingState(USER_PROFILE_EXT_LOAD_CONTEXT_KEY) : DEFAULT_LOAD_STATE;
  });

  peekCachedUsers(): UserDto[] {
    const byId = new Map<string, UserDto>();
    const appProfiles = this.userProfileStore.userProfilesByUserId();
    for (const [userId, user] of Object.entries(appProfiles)) {
      byId.set(userId, cloneUserProfile(user));
    }

    for (const user of this.userService.peekCachedUsers()) {
      if (!user?.id?.trim() || byId.has(user.id)) {
        continue;
      }
      byId.set(user.id, cloneUserProfile(user));
    }

    return [...byId.values()];
  }

  peekCachedUserById(userId: string): UserDto | null {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return null;
    }
    const appProfile = this.userProfileStore.getUserProfile(normalizedUserId);
    if (appProfile) return appProfile;
    const cachedUser = this.userService.peekCachedUserById(normalizedUserId);
    return cachedUser ? cloneUserProfile(cachedUser) : null;
  }

  async warmCachedUsers(userIds: readonly string[]): Promise<void> {
    const local = this.isLocalRouteEnabled('/auth/me');
    if (!local && this.session.currentSession()) {
      // The bearer token or demo header selects the viewer. /auth/me cannot fetch other members.
      const id = this.userProfileStore.getActiveUserId().trim();
      if (!id || this.userProfileStore.getUserProfile(id) || !userIds.some(value => value.trim() === id)) return;
      if (!this.userService.peekCachedUserById?.(id)) await this.loadUserById(id).catch(() => null);
      return;
    }

    // Only the local repository and sessionless development mode resolve arbitrary IDs.
    const pending = [...new Set(userIds.map(id => id.trim()))].filter(id => id && !this.peekCachedUserById(id));
    const warm = (id: string) => this.loadUserById(id).catch(() => null);
    if (local) {
      await Promise.all(pending.map(warm));
    } else {
      for (const id of pending) await warm(id);
    }
  }

  protected get userService(): AdapterInstance<typeof LOCAL_ADAPTER.USERS> | AdapterInstance<typeof HTTP_ADAPTER.USERS> {
    return this.resolveRouteService('/auth/me', this.localUsersService, this.httpUsersService);
  }

  private get userSelectorService(): AdapterInstance<typeof LOCAL_ADAPTER.USERS> | AdapterInstance<typeof HTTP_ADAPTER.USERS> {
    return this.resolveRouteService('/auth/demo-users', this.localUsersService, this.httpUsersService);
  }

  async loadAvailableDemoUsers(selectorRole: UserSelectorRole = 'member'): Promise<UserSelectorListItemDto[]> {
    return this.userSelectorService.queryAvailableDemoUsers(selectorRole);
  }

  async prepareDemoUserSession(
    userId: string,
    onProgress?: (state: BootstrapProcessState) => void
  ): Promise<void> {
    await this.userService.prepareUserSession(userId, onProgress);
  }

  async loadUserById(userId?: string, requestTimeoutMs?: number): Promise<UserDto | null> {
    if (this.workspace.switching()) return null;
    const revision = this.workspace.revision();
    const session = this.session.identity();
    const current = () => revision === this.workspace.revision() && session === this.session.identity();
    const normalizedUserId = typeof userId === 'string' ? userId.trim() : '';
    const counterOverrideUserId = normalizedUserId || this.userProfileStore.getActiveUserId().trim();
    const counterOverrideSignature = this.counterOverrideSignature(counterOverrideUserId);

    if (this.isLocalRouteEnabled('/auth/me') && !normalizedUserId) {
      this.runtimeStore.setStatus(USER_BY_ID_LOAD_CONTEXT_KEY, 'error', 'Missing user id.');
      return null;
    }

    this.runtimeStore.setStatus(USER_BY_ID_LOAD_CONTEXT_KEY, 'loading');

    try {
      const response = await this.userService.queryUserById(normalizedUserId || undefined, requestTimeoutMs);
      if (!current()) return null;

      if (!response.user) {
        this.runtimeStore.setStatus(USER_BY_ID_LOAD_CONTEXT_KEY, 'error', 'User details not found.');
        return null;
      }

      const resolvedUserId = response.user.id.trim() || normalizedUserId;
      const previousActiveUserId = this.userProfileStore.getActiveUserId().trim();
      if (response.user.profileStatus === 'deleted') {
        this.runtimeStore.setStatus(USER_BY_ID_LOAD_CONTEXT_KEY, 'success');
        return response.user;
      }
      this.userProfileStore.setUserProfile(response.user);
      if (resolvedUserId && (!normalizedUserId || previousActiveUserId === normalizedUserId)) {
        this.userProfileStore.setActiveUserId(resolvedUserId);
      }
      if (resolvedUserId) {
        this.applyLoadedPreferences(resolvedUserId, response.user.activities, response, counterOverrideUserId, counterOverrideSignature);
      }

      this.runtimeStore.setStatus(USER_BY_ID_LOAD_CONTEXT_KEY, 'success');
      return response.user;
    } catch (error) {
      if (!current()) return null;
      if (this.isTimeoutError(error, 'User details request timeout.')) {
        this.runtimeStore.setStatus(USER_BY_ID_LOAD_CONTEXT_KEY, 'timeout', 'User details request timeout.');
        return null;
      }

      this.runtimeStore.setStatus(USER_BY_ID_LOAD_CONTEXT_KEY, 'error', 'Unable to load user details.');
      return null;
    }
  }

  stageInitialWorkspace(groupId: string | null): void {
    this.initialWorkspace = { session: this.session.identity(), groupId };
  }

  async loadProfileExtById(userId?: string, requestTimeoutMs?: number, groupId?: string | null): Promise<ProfileExtDto | null> {
    const revision = this.workspace.revision() + 1;
    this.workspace.revision.set(revision);
    this.workspace.switching.set(true);
    const session = this.session.identity();
    const initialWorkspace = this.initialWorkspace;
    if (groupId === undefined && initialWorkspace?.session === session) {
      groupId = initialWorkspace.groupId;
    }
    this.profileExtLoadSession.set(session);
    const current = () => revision === this.workspace.revision() && this.session.identity() === session;
    const normalizedUserId = typeof userId === 'string' ? userId.trim() : '';
    const counterOverrideUserId = normalizedUserId || this.userProfileStore.getActiveUserId().trim();
    const counterOverrideSignature = this.counterOverrideSignature(counterOverrideUserId);

    if (this.isLocalRouteEnabled('/auth/me/profile-ext') && !normalizedUserId) {
      this.workspace.switching.set(false);
      this.runtimeStore.setStatus(USER_PROFILE_EXT_LOAD_CONTEXT_KEY, 'error', 'Missing user id.');
      return null;
    }

    this.runtimeStore.setStatus(USER_PROFILE_EXT_LOAD_CONTEXT_KEY, 'loading');
    const accountId = this.session.activeUserId();
    try {
      const location = this.session.currentSession()?.kind === 'authenticated'
        ? await this.location.pendingLoginCoordinates(accountId) : null;
      if (!current()) return null;
      const response = await this.userService.loadProfileExtById(normalizedUserId || undefined, requestTimeoutMs, groupId, location ?? undefined);
      if (!current()) return null;
      const profileExt = response.profileExt;
      const user = profileExt?.profile ?? null;

      if (!profileExt || !user) {
        this.runtimeStore.setStatus(USER_PROFILE_EXT_LOAD_CONTEXT_KEY, 'error', 'User profile not found.');
        return null;
      }

      if (this.initialWorkspace === initialWorkspace) this.initialWorkspace = null;

      const resolvedUserId = user.id.trim() || normalizedUserId;
      if (user.profileStatus === 'deleted') {
        this.runtimeStore.setStatus(USER_PROFILE_EXT_LOAD_CONTEXT_KEY, 'success');
        return profileExt;
      }

      if (location) await this.location.confirmLoginCoordinates(accountId, location);
      if (!current()) return null;
      if (response.accountProfile) this.userProfileStore.setUserProfile(response.accountProfile);
      this.workspace.accountUserId.set(response.accountProfile?.id ?? user.id);
      this.workspace.active.set(response.workspace ?? null);
      if (response.gameSettings) user.gameSettings = response.gameSettings;
      this.userProfileStore.setProfileExt(profileExt);
      if (resolvedUserId) {
        this.userProfileStore.setActiveUserId(resolvedUserId);
        this.applyLoadedPreferences(resolvedUserId, user.activities, response, counterOverrideUserId, counterOverrideSignature);
      }

      this.runtimeStore.setStatus(USER_PROFILE_EXT_LOAD_CONTEXT_KEY, 'success');
      return this.userProfileStore.getProfileExt(resolvedUserId) ?? profileExt;
    } catch (error) {
      if (!current()) return null;
      if (this.isTimeoutError(error, 'User profile request timeout.')) {
        this.runtimeStore.setStatus(USER_PROFILE_EXT_LOAD_CONTEXT_KEY, 'timeout', 'User profile request timeout.');
        return null;
      }

      this.runtimeStore.setStatus(USER_PROFILE_EXT_LOAD_CONTEXT_KEY, 'error', 'Unable to load user profile.');
      return null;
    } finally {
      if (revision === this.workspace.revision()) this.workspace.switching.set(false);
    }
  }

  private readonly localInvites = this.transportAdapters.reference(LOCAL_ADAPTER.INTEGRATION);

  async claimPartnerInvite(userId: string, token: string): Promise<{ eventId?: string | null; groupId?: string | null; workspaceGroupId?: string | null; invitationAvailable: boolean }> {
    if (this.localModeEnabled) {
      const local = await this.localInvites.claimExternalInvite(this.userProfileStore.activeUserId() || userId, token);
      if (local) return local;
    }
    // API invitations remain server-owned even when the browser uses local demo data.
    const httpUsersService = await this.transportAdapters.get(HTTP_ADAPTER.USERS);
    return httpUsersService.claimPartnerInvite(userId, token);
  }

  async loadPageFilterPreferences(userId: string, pageKey: 'event-explore'): Promise<EventExploreFilterDraft> {
    return this.userService.loadPageFilterPreferences(userId, pageKey);
  }

  async savePageFilterPreferences(userId: string, pageKey: 'event-explore', filters: EventExploreFilterPreferences): Promise<void> {
    await this.userService.savePageFilterPreferences(userId, pageKey, filters);
  }

  async saveUserFilterPreferences(userId: string, preferences: UserGameFilterPreferencesDto): Promise<void> {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return;
    }
    this.userProfileStore.setUserFilterPreferences(normalizedUserId, preferences);
    await this.userService.saveUserFilterPreferences(normalizedUserId, preferences);
  }

  async saveGameSettings(settings: UserGameSettings): Promise<void> {
    const profile = this.userProfileStore.activeUserProfile();
    if (profile?.profileStatus !== 'public') return;
    await this.userService.saveGameSettings(profile.id, settings);
    this.userProfileStore.patchProfilePreference(profile.id, { gameSettings: { ...settings } });
  }

  readonly savingInterfaceMode = signal(false);

  async saveInterfaceMode(interfaceMode: InterfaceMode, offline = false): Promise<boolean> {
    const profile = this.userProfileStore.activeUserProfile();
    if (!profile || !this.userProfileStore.datingModeAvailable() || this.savingInterfaceMode()) return false;
    const previous = profile.interfaceMode ?? 'lite';
    if (previous === interfaceMode) return true;
    this.userProfileStore.patchProfilePreference(profile.id, { interfaceMode });
    if (offline) return true;
    this.savingInterfaceMode.set(true);
    try {
      await this.userService.saveInterfaceMode(profile.id, interfaceMode);
      return true;
    } catch {
      this.userProfileStore.patchProfilePreference(profile.id, { interfaceMode: previous });
      return false;
    } finally {
      this.savingInterfaceMode.set(false);
    }
  }

  async saveUserProfile(user: UserDto): Promise<UserDto | null> {
    if (!user?.id?.trim()) {
      this.runtimeStore.setStatus(USER_PROFILE_SAVE_CONTEXT_KEY, 'error', 'Missing user id.');
      return null;
    }

    const session = this.session.identity();
    const previousUser = this.userProfileStore.getUserProfile(user.id);
    this.runtimeStore.setStatus(USER_PROFILE_SAVE_CONTEXT_KEY, 'loading');

    try {
      const savedUser = await this.userService.saveUserProfile(user);
      if (session !== this.session.identity()) return null;
      if (savedUser) {
        this.userProfileStore.setUserProfile(savedUser);
        this.userProfileStore.emitProfileSaved(savedUser, previousUser);
        this.runtimeStore.setStatus(USER_PROFILE_SAVE_CONTEXT_KEY, 'success');
      } else {
        this.runtimeStore.setStatus(USER_PROFILE_SAVE_CONTEXT_KEY, 'error', 'Unable to save profile.');
      }
      return savedUser;
    } catch (error) {
      if (session !== this.session.identity()) return null;
      if (this.isTimeoutError(error, 'Profile save request timeout.')) {
        this.runtimeStore.setStatus(USER_PROFILE_SAVE_CONTEXT_KEY, 'timeout', 'Profile save request timeout.');
        return null;
      }

      this.runtimeStore.setStatus(USER_PROFILE_SAVE_CONTEXT_KEY, 'error', 'Unable to save profile.');
      return null;
    }
  }

  async patchLocalUserActivityCounters(userId: string, patch: Partial<ActivityCounters>): Promise<void> {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId || !this.localModeEnabled) {
      return;
    }
    this.userProfileStore.patchUserActivityCounters(normalizedUserId, patch);
    await this.localUsersService.patchUserActivityCounters(
      normalizedUserId,
      patch as UserMenuCountersDto
    ).catch(() => {
      // The visible counter signal has already moved; local persistence is best-effort.
    });
  }

  async patchLocalUserActivityCounterDeltas(
    userId: string,
    delta: UserMenuCounterDeltasDto | null | undefined
  ): Promise<void> {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId || !delta || !this.localModeEnabled) {
      return;
    }
    const savedUser = await this.localUsersService.patchUserActivityCounterDeltas(
      normalizedUserId,
      delta
    ).catch(() => null);
    if (savedUser) {
      this.userProfileStore.setUserProfile(savedUser);
    }
  }

  async saveUserProfileExt(request: ProfileExtDto): Promise<UserDto | null> {
    const profile = request?.profile;
    if (!profile?.id?.trim()) {
      this.runtimeStore.setStatus(USER_PROFILE_SAVE_CONTEXT_KEY, 'error', 'Missing user id.');
      return null;
    }

    const session = this.session.identity();
    const account = this.session.currentSession();
    const previousUser = this.userProfileStore.getUserProfile(profile.id);
    this.runtimeStore.setStatus(USER_PROFILE_SAVE_CONTEXT_KEY, 'loading');

    try {
      const coordinates = !profile.locationCoordinates && account?.kind === 'authenticated'
        ? await this.location.pendingLoginCoordinates(account.profile.id) : null;
      if (session !== this.session.identity()) return null;
      const savedUser = await this.userService.saveUserProfileExt({
        ...request,
        profile: coordinates ? { ...profile, locationCoordinates: coordinates } : profile,
        affiliateCode: this.affiliateReferral.pending()
      });
      if (session !== this.session.identity()) return null;
      if (savedUser) {
        this.affiliateReferral.clear();
        this.userProfileStore.setProfileExt({
          profile: savedUser,
          experienceEntries: request.experienceEntries
        });
        this.userProfileStore.emitProfileSaved(savedUser, previousUser);
        this.runtimeStore.setStatus(USER_PROFILE_SAVE_CONTEXT_KEY, 'success');
      } else {
        this.runtimeStore.setStatus(USER_PROFILE_SAVE_CONTEXT_KEY, 'error', 'Unable to save profile.');
      }
      return savedUser;
    } catch (error) {
      if (session !== this.session.identity()) return null;
      if (this.isTimeoutError(error, 'Profile save request timeout.')) {
        this.runtimeStore.setStatus(USER_PROFILE_SAVE_CONTEXT_KEY, 'timeout', 'Profile save request timeout.');
        return null;
      }

      this.runtimeStore.setStatus(USER_PROFILE_SAVE_CONTEXT_KEY, 'error', 'Unable to save profile.');
      return null;
    }
  }

  async submitUserFeedback(
    request: UserFeedbackSubmitRequestDto,
    requestTimeoutMs?: number,
    signal?: AbortSignal
  ): Promise<UserSubmitActionResponseDto> {
    return this.submitUserAction(
      USER_FEEDBACK_SUBMIT_CONTEXT_KEY,
      (requestSignal, timeoutMs) => this.userService.submitUserFeedback(request, requestSignal, timeoutMs),
      requestTimeoutMs,
      'Feedback request timeout.',
      'Unable to send feedback.',
      signal
    );
  }

  async submitReportUser(
    request: UserReportUserSubmitRequestDto,
    requestTimeoutMs?: number,
    signal?: AbortSignal
  ): Promise<UserSubmitActionResponseDto> {
    return this.submitUserAction(
      USER_REPORT_USER_SUBMIT_CONTEXT_KEY,
      (requestSignal, timeoutMs) => this.userService.submitReportUser(request, requestSignal, timeoutMs),
      requestTimeoutMs,
      'Report request timeout.',
      'Unable to submit report.',
      signal
    );
  }

  async deleteUser(
    userId: string,
    requestTimeoutMs?: number,
    signal?: AbortSignal
  ): Promise<UserSubmitActionResponseDto> {
    const request: UserDeleteRequestDto = {
      userId: userId.trim()
    };
    return this.submitUserAction(
      USER_DELETE_CONTEXT_KEY,
      (requestSignal, timeoutMs) => this.userService.deleteUser(request, requestSignal, timeoutMs),
      requestTimeoutMs,
      'Delete account request timeout.',
      'Unable to delete account.',
      signal
    );
  }

  async pollUserRealtimeSnapshot(
    userId: string,
    cursor: string | null = null,
    requestTimeoutMs?: number
  ): Promise<UserRealtimeLongPollResponseDto | null> {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return null;
    }
    const accountId = this.workspace.accountUserId();
    const accountToken = accountId && accountId !== normalizedUserId
      ? this.activityStore.captureUserCounterSyncToken(accountId) : null;
    try {
      const snapshot = await this.userService.queryUserRealtimeLongPoll(normalizedUserId, cursor, requestTimeoutMs);
      if (snapshot?.accountCounters && accountToken && snapshot.userId === normalizedUserId
          && this.workspace.accountUserId() === accountId && this.userProfileStore.activeUserId() === normalizedUserId) {
        this.activityStore.applyRealtimeCounterOverrides(accountToken,
          UserRealtimeUiConverter.toCounterPatch({ counters: snapshot.accountCounters }));
      }
      if (snapshot?.offlineTicketSnapshot) {
        this.offlineCache.writeTicketPage(normalizedUserId, 'upcoming', snapshot.offlineTicketSnapshot);
      }
      return snapshot;
    } catch {
      return null;
    }
  }

  private counterOverridesChangedSince(
    requestedUserId: string,
    resolvedUserId: string,
    previousSignature: string
  ): boolean {
    const normalizedRequestedUserId = requestedUserId.trim();
    const normalizedResolvedUserId = resolvedUserId.trim();
    return normalizedRequestedUserId.length > 0
      && normalizedRequestedUserId === normalizedResolvedUserId
      && this.counterOverrideSignature(normalizedResolvedUserId) !== previousSignature;
  }

  private counterOverrideSignature(userId: string): string {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return '';
    }
    return JSON.stringify(this.activityStore.getUserCounterOverrides(normalizedUserId));
  }

  private applyLoadedPreferences(
    id: string,
    activities: UserDto['activities'],
    response: Pick<ProfileExtByIdQueryResponse, 'counterOverrides' | 'filterPreferences'>,
    requestedId: string,
    previousSignature: string
  ): void {
    if (!this.counterOverridesChangedSince(requestedId, id, previousSignature)) {
      this.activityStore.clearUserCounterOverrides(id);
      const counters = response.counterOverrides;
      if (counters) {
        // Adapters provide complete buckets. Older offline entries can contain partial ones.
        this.activityStore.patchUserCounterOverrides(id, {
          ...activities,
          ...counters,
          chat: counters.chat ? { ...activities.chat, ...counters.chat } : activities.chat,
          event: counters.event ? { ...activities.event, ...counters.event } : activities.event,
          asset: counters.asset ? { ...activities.asset, ...counters.asset } : activities.asset
        });
      }
    }
    if (response.filterPreferences) {
      this.userProfileStore.setUserFilterPreferences(id, response.filterPreferences);
    } else {
      this.userProfileStore.clearUserFilterPreferences(id);
    }
  }
}
