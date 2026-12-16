import { HTTP_ADAPTER, LOCAL_ADAPTER, type AdapterInstance } from '../../adapter-loaders';
import { AdapterProxyService } from '../platform/adapter-proxy.service';

import { GroupWorkspaceContextService } from '../groups/group-workspace-context.service';
import { AppLocationService } from './app-location.service';
import { SessionService } from './session.service';
import { AffiliateReferralService } from '../integrations/affiliate-referral.service';
import {
  Injectable,
  computed,
  signal,
  inject
} from '@angular/core';

import {
  type ActivityCounters,
  type LoadStatus
} from '../../../../ui/context';

import type { BootstrapProcessState } from '../platform/bootstrap.service';
import type {
  ProfileExtDto,
  UserSelectorListItemDto,
  UserSelectorRole,
  UserDeleteRequestDto,
  UserFeedbackSubmitRequestDto,
  UserLocationEligibilityResponseDto,
  UserDto,
  InterfaceMode,
  UserMenuCounterDeltasDto,
  UserMenuCountersDto,
  UserLogoutRequestDto,
  UserReportUserSubmitRequestDto,
  UserRealtimeLongPollResponseDto,
  UserSubmitActionResponseDto
} from '../../../contracts/accounts/user.interface';
import type { EventExploreFilterPreferences, UserGameFilterPreferencesDto } from '../../../contracts/common/activity.interface';
import type { LocationCoordinates } from '../../../contracts/accounts/user.interface';
import {
  BaseRouteModeService
} from '../platform/base-route-mode.service';
import { UserProfileStore } from '../../../../ui/context/stores/profile/user-profile.store';
import { AppRuntimeStore, DEFAULT_LOAD_STATE } from '../../../../ui/context/stores/app/app-runtime.store';
import { ActivityStore } from '../../../../ui/context/stores/activity/activity.store';
import { RouteDelayService } from '../platform/route-delay.service';
import { OfflineCacheService } from '../platform/offline-cache.service';
import { UserRealtimeUiConverter } from '../../../../ui/converters/profile/user-realtime-ui.converter';

export { USER_GAME_CARDS_LOAD_CONTEXT_KEY } from '../../../common/constants';

export const USER_BY_ID_LOAD_CONTEXT_KEY = 'user-by-id';
const USER_PROFILE_EXT_LOAD_CONTEXT_KEY = 'user-profile-ext';
export const USER_FEEDBACK_SUBMIT_CONTEXT_KEY = 'user-feedback-submit';
export const USER_REPORT_USER_SUBMIT_CONTEXT_KEY = 'user-report-user-submit';
export const USER_PROFILE_SAVE_CONTEXT_KEY = 'user-profile-save';
export const USER_LOGOUT_CONTEXT_KEY = 'user-logout';
export const USER_DELETE_CONTEXT_KEY = 'user-delete';

@Injectable({
  providedIn: 'root'
})
export class UsersService extends BaseRouteModeService {
  private readonly transportAdapters = inject(AdapterProxyService);
  private readonly workspace = inject(GroupWorkspaceContextService);
  private readonly session = inject(SessionService);
  private readonly location = inject(AppLocationService);
  private readonly affiliateReferral = inject(AffiliateReferralService);
  private readonly localUsersService = this.transportAdapters.reference(LOCAL_ADAPTER.USERS);
  private readonly httpUsersService = this.transportAdapters.reference(HTTP_ADAPTER.USERS);
  private readonly userProfileStore = inject(UserProfileStore);
  private readonly runtimeStore = inject(AppRuntimeStore);
  private readonly activityStore = inject(ActivityStore);
  private readonly routeDelay = inject(RouteDelayService);
  private readonly offlineCache = inject(OfflineCacheService);
  private readonly profileExtLoadSession = signal<string | null>(null);
  private initialWorkspace: { session: string | null; groupId: string | null } | null = null;
  readonly profileExtLoadState = computed(() => {
    const session = this.session.identity();
    return session && session === this.profileExtLoadSession()
      ? this.runtimeStore.getLoadingState(USER_PROFILE_EXT_LOAD_CONTEXT_KEY) : DEFAULT_LOAD_STATE;
  });

  get localModeEnabled(): boolean {
    return this.isLocalRouteEnabled('/auth/me');
  }

  peekCachedUsers(): UserDto[] {
    const byId = new Map<string, UserDto>();
    const appProfiles = this.userProfileStore.userProfilesByUserId();
    for (const [userId, user] of Object.entries(appProfiles)) {
      if (!userId.trim()) {
        continue;
      }
      byId.set(userId, this.cloneUser(user));
    }

    for (const user of this.userService.peekCachedUsers?.() ?? []) {
      if (!user?.id?.trim() || byId.has(user.id)) {
        continue;
      }
      byId.set(user.id, this.cloneUser(user));
    }

    const activeUser = this.userProfileStore.activeUserProfile();
    if (activeUser?.id?.trim()) {
      byId.set(activeUser.id, this.cloneUser(activeUser));
    }

    return [...byId.values()];
  }

  peekCachedUserById(userId: string): UserDto | null {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return null;
    }
    const appProfile = this.userProfileStore.getUserProfile(normalizedUserId);
    if (appProfile) {
      return this.cloneUser(appProfile);
    }
    const cachedUser = this.userService.peekCachedUserById?.(normalizedUserId) ?? null;
    return cachedUser ? this.cloneUser(cachedUser) : null;
  }

  async warmCachedUsers(userIds: readonly string[]): Promise<void> {
    const pendingUserIds = [...new Set(
      userIds
        .map(userId => userId.trim())
        .filter(userId => userId.length > 0)
        .filter(userId => !this.peekCachedUserById(userId))
    )];
    if (pendingUserIds.length === 0) {
      return;
    }
    await Promise.all(pendingUserIds.map(async userId => {
      try {
        await this.loadUserById(userId);
      } catch {
        // Keep enrichment warmup best-effort so screens stay responsive.
      }
    }));
  }

  private get userService(): AdapterInstance<typeof LOCAL_ADAPTER.USERS> | AdapterInstance<typeof HTTP_ADAPTER.USERS> {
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

  async checkLocationEligibility(coordinates?: LocationCoordinates | null): Promise<UserLocationEligibilityResponseDto> {
    const service = this.isLocalRouteEnabled('/auth/me')
      ? this.localUsersService
      : await this.transportAdapters.get(HTTP_ADAPTER.USERS);
    return service.checkLocationEligibility(coordinates);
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
      this.setLoadStatus(USER_BY_ID_LOAD_CONTEXT_KEY, 'error', 'Missing user id.');
      return null;
    }

    this.setLoadStatus(USER_BY_ID_LOAD_CONTEXT_KEY, 'loading');

    try {
      const response = await this.userService.queryUserById(normalizedUserId || undefined, requestTimeoutMs);
      if (!current()) return null;

      if (!response.user) {
        this.setLoadStatus(USER_BY_ID_LOAD_CONTEXT_KEY, 'error', 'User details not found.');
        return null;
      }

      const resolvedUserId = response.user.id.trim() || normalizedUserId;
      const previousActiveUserId = this.userProfileStore.getActiveUserId().trim();
      if (response.user.profileStatus === 'deleted') {
        this.setLoadStatus(USER_BY_ID_LOAD_CONTEXT_KEY, 'success');
        return response.user;
      }
      this.userProfileStore.setUserProfile(response.user);
      if (resolvedUserId && (!normalizedUserId || previousActiveUserId === normalizedUserId)) {
        this.userProfileStore.setActiveUserId(resolvedUserId);
      }
      if (resolvedUserId) {
        if (!this.counterOverridesChangedSince(counterOverrideUserId, resolvedUserId, counterOverrideSignature)) {
          this.activityStore.clearUserCounterOverrides(resolvedUserId);
          if (response.counterOverrides) {
            this.activityStore.patchUserCounterOverrides(
              resolvedUserId,
              this.normalizeCounterOverrides(response.counterOverrides, response.user.activities)
            );
          }
        }
        if (response.filterPreferences) {
          this.userProfileStore.setUserFilterPreferences(resolvedUserId, response.filterPreferences);
        } else {
          this.userProfileStore.clearUserFilterPreferences(resolvedUserId);
        }
      }

      this.setLoadStatus(USER_BY_ID_LOAD_CONTEXT_KEY, 'success');
      return response.user;
    } catch (error) {
      if (!current()) return null;
      if (this.isTimeoutError(error, 'User details request timeout.')) {
        this.setLoadStatus(USER_BY_ID_LOAD_CONTEXT_KEY, 'timeout', 'User details request timeout.');
        return null;
      }

      this.setLoadStatus(USER_BY_ID_LOAD_CONTEXT_KEY, 'error', 'Unable to load user details.');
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
      this.setLoadStatus(USER_PROFILE_EXT_LOAD_CONTEXT_KEY, 'error', 'Missing user id.');
      return null;
    }

    this.setLoadStatus(USER_PROFILE_EXT_LOAD_CONTEXT_KEY, 'loading');
    const accountId = this.session.activeUserId();
    const location = this.session.currentSession()?.kind === 'authenticated'
      ? await this.location.pendingLoginCoordinates(accountId) : null;

    try {
      if (!current()) return null;
      const response = await this.userService.loadProfileExtById(normalizedUserId || undefined, requestTimeoutMs, groupId, location ?? undefined);
      if (!current()) return null;
      const profileExt = response.profileExt;
      const user = profileExt?.profile ?? null;

      if (!profileExt || !user) {
        this.setLoadStatus(USER_PROFILE_EXT_LOAD_CONTEXT_KEY, 'error', 'User profile not found.');
        return null;
      }

      if (this.initialWorkspace === initialWorkspace) this.initialWorkspace = null;

      const resolvedUserId = user.id.trim() || normalizedUserId;
      if (user.profileStatus === 'deleted') {
        this.setLoadStatus(USER_PROFILE_EXT_LOAD_CONTEXT_KEY, 'success');
        return profileExt;
      }

      if (location) await this.location.confirmLoginCoordinates(accountId, location);
      if (!current()) return null;
      if (response.accountProfile) this.userProfileStore.setUserProfile(response.accountProfile);
      this.workspace.accountUserId.set(response.accountProfile?.id ?? user.id);
      this.workspace.active.set(response.workspace ?? null);
      this.userProfileStore.setProfileExt(profileExt);
      if (resolvedUserId) {
        this.userProfileStore.setActiveUserId(resolvedUserId);
      }
      if (resolvedUserId) {
        if (!this.counterOverridesChangedSince(counterOverrideUserId, resolvedUserId, counterOverrideSignature)) {
          this.activityStore.clearUserCounterOverrides(resolvedUserId);
          if (response.counterOverrides) {
            this.activityStore.patchUserCounterOverrides(
              resolvedUserId,
              this.normalizeCounterOverrides(response.counterOverrides, user.activities)
            );
          }
        }
        if (response.filterPreferences) {
          this.userProfileStore.setUserFilterPreferences(resolvedUserId, response.filterPreferences);
        } else {
          this.userProfileStore.clearUserFilterPreferences(resolvedUserId);
        }
      }

      this.setLoadStatus(USER_PROFILE_EXT_LOAD_CONTEXT_KEY, 'success');
      return this.userProfileStore.getProfileExt(resolvedUserId) ?? profileExt;
    } catch (error) {
      if (!current()) return null;
      if (this.isTimeoutError(error, 'User profile request timeout.')) {
        this.setLoadStatus(USER_PROFILE_EXT_LOAD_CONTEXT_KEY, 'timeout', 'User profile request timeout.');
        return null;
      }

      this.setLoadStatus(USER_PROFILE_EXT_LOAD_CONTEXT_KEY, 'error', 'Unable to load user profile.');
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

  async loadPageFilterPreferences(userId: string, pageKey: 'event-explore'): Promise<EventExploreFilterPreferences> {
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

  readonly savingInterfaceMode = signal(false);

  async saveInterfaceMode(interfaceMode: InterfaceMode): Promise<boolean> {
    const profile = this.userProfileStore.activeUserProfile();
    if (!profile || !this.userProfileStore.datingModeAvailable() || this.savingInterfaceMode()) return false;
    const previous = profile.interfaceMode ?? 'lite';
    if (previous === interfaceMode) return true;
    this.savingInterfaceMode.set(true);
    this.userProfileStore.patchProfilePreference(profile.id, { interfaceMode });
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
      this.setLoadStatus(USER_PROFILE_SAVE_CONTEXT_KEY, 'error', 'Missing user id.');
      return null;
    }

    const previousUser = this.userProfileStore.getUserProfile(user.id);
    this.userProfileStore.setUserProfile(user);
    this.setLoadStatus(USER_PROFILE_SAVE_CONTEXT_KEY, 'loading');

    try {
      const savedUser = await this.userService.saveUserProfile(user);
      if (savedUser) {
        this.userProfileStore.setUserProfile(savedUser);
        this.userProfileStore.emitProfileSaved(savedUser, previousUser);
      }
      this.setLoadStatus(USER_PROFILE_SAVE_CONTEXT_KEY, 'success');
      return savedUser;
    } catch (error) {
      if (this.isTimeoutError(error, 'Profile save request timeout.')) {
        this.setLoadStatus(USER_PROFILE_SAVE_CONTEXT_KEY, 'timeout', 'Profile save request timeout.');
        return null;
      }

      this.setLoadStatus(USER_PROFILE_SAVE_CONTEXT_KEY, 'error', 'Unable to save profile.');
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
      this.setLoadStatus(USER_PROFILE_SAVE_CONTEXT_KEY, 'error', 'Missing user id.');
      return null;
    }

    const session = this.session.identity();
    const account = this.session.currentSession();
    const previousUser = this.userProfileStore.getUserProfile(profile.id);
    this.userProfileStore.setProfileExt(request);
    this.setLoadStatus(USER_PROFILE_SAVE_CONTEXT_KEY, 'loading');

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
      }
      this.setLoadStatus(USER_PROFILE_SAVE_CONTEXT_KEY, 'success');
      return savedUser;
    } catch (error) {
      if (this.isTimeoutError(error, 'Profile save request timeout.')) {
        this.setLoadStatus(USER_PROFILE_SAVE_CONTEXT_KEY, 'timeout', 'Profile save request timeout.');
        return null;
      }

      this.setLoadStatus(USER_PROFILE_SAVE_CONTEXT_KEY, 'error', 'Unable to save profile.');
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

  async logoutUser(
    userId: string,
    requestTimeoutMs?: number,
    signal?: AbortSignal
  ): Promise<UserSubmitActionResponseDto> {
    const request: UserLogoutRequestDto = {
      userId: userId.trim()
    };
    return this.submitUserAction(
      USER_LOGOUT_CONTEXT_KEY,
      (requestSignal, timeoutMs) => this.userService.logoutUser(request, requestSignal, timeoutMs),
      requestTimeoutMs,
      'Logout request timeout.',
      'Unable to log out.',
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

  realtimePollIntervalMs(): number {
    return this.routeDelay.resolveIntervalMs('/auth/me/realtime/long-poll', 30_000);
  }

  private setLoadStatus(contextKey: string, status: LoadStatus, message?: string): void {
    this.runtimeStore.setStatus(contextKey, status, message);
  }

  private async submitUserAction(
    contextKey: string,
    requestFactory: (
      signal: AbortSignal,
      requestTimeoutMs?: number
    ) => Promise<UserSubmitActionResponseDto>,
    requestTimeoutMs: number | undefined,
    timeoutMessage: string,
    fallbackErrorMessage: string,
    signal?: AbortSignal
  ): Promise<UserSubmitActionResponseDto> {
    if (signal?.aborted) {
      this.runtimeStore.resetLoadingState(contextKey);
      return {
        submitted: false,
        message: null
      };
    }

    const requestAbortController = new AbortController();
    const unbindAbort = this.bindAbort(signal, requestAbortController);
    this.setLoadStatus(contextKey, 'loading');

    try {
      const response = await requestFactory(requestAbortController.signal, requestTimeoutMs);

      if (!response.submitted) {
        this.setLoadStatus(contextKey, 'error', response.message ?? fallbackErrorMessage);
        return {
          submitted: false,
          message: response.message ?? fallbackErrorMessage
        };
      }

      this.setLoadStatus(contextKey, 'success');
      return response;
    } catch (error) {
      if (this.isAbortError(error)) {
        this.runtimeStore.resetLoadingState(contextKey);
        return {
          submitted: false,
          message: null
        };
      }

      if (this.isTimeoutError(error, timeoutMessage)) {
        this.setLoadStatus(contextKey, 'timeout', timeoutMessage);
        return {
          submitted: false,
          message: timeoutMessage
        };
      }

      this.setLoadStatus(contextKey, 'error', fallbackErrorMessage);
      return {
        submitted: false,
        message: fallbackErrorMessage
      };
    } finally {
      unbindAbort();
    }
  }

  private isAbortError(error: unknown): boolean {
    return error instanceof Error && error.name === 'AbortError';
  }

  private isTimeoutError(error: unknown, message: string): boolean {
    return error instanceof Error && error.message === message;
  }

  private bindAbort(signal: AbortSignal | undefined, abortController: AbortController): () => void {
    if (!signal) {
      return () => undefined;
    }
    if (signal.aborted) {
      abortController.abort();
      return () => undefined;
    }
    const onAbort = () => abortController.abort();
    signal.addEventListener('abort', onAbort, { once: true });
    return () => signal.removeEventListener('abort', onAbort);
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

  private normalizeCounterOverrides(
    counterOverrides: UserMenuCountersDto | null | undefined,
    fallbackActivities: UserDto['activities']
  ): Partial<ActivityCounters> {
    if (!counterOverrides) {
      return {};
    }

    const normalizeWithFallback = (value: unknown, fallback: unknown): number | undefined => {
      if (Number.isFinite(value)) {
        return Math.max(0, Math.round(Number(value)));
      }
      if (Number.isFinite(Number(fallback))) {
        return Math.max(0, Math.round(Number(fallback)));
      }
      return undefined;
    };

    const patch: Partial<ActivityCounters> = {};
    const menuCounters = counterOverrides.menuCounters ?? fallbackActivities.menuCounters;
    if (menuCounters) patch.menuCounters = { ...menuCounters };
    const game = normalizeWithFallback(counterOverrides.game, fallbackActivities.game);
    const chats = normalizeWithFallback(counterOverrides.chats, fallbackActivities.chats);
    const invitations = normalizeWithFallback(counterOverrides.invitations, fallbackActivities.invitations);
    const events = normalizeWithFallback(counterOverrides.events, fallbackActivities.events);
    const hosting = normalizeWithFallback(counterOverrides.hosting, fallbackActivities.hosting);
    const cars = normalizeWithFallback(counterOverrides.cars, fallbackActivities.cars);
    const accommodation = normalizeWithFallback(counterOverrides.accommodation, fallbackActivities.accommodation);
    const supplies = normalizeWithFallback(counterOverrides.supplies, fallbackActivities.supplies);
    const tickets = normalizeWithFallback(counterOverrides.tickets, fallbackActivities.tickets);
    const contacts = normalizeWithFallback(counterOverrides.contacts, fallbackActivities.contacts);
    const feedback = normalizeWithFallback(counterOverrides.feedback, fallbackActivities.feedback);
    const notifications = normalizeWithFallback(counterOverrides.notifications, fallbackActivities.notifications);
    const adminJobs = normalizeWithFallback(counterOverrides.adminJobs, fallbackActivities.adminJobs);
    const adminMetrics = normalizeWithFallback(counterOverrides.adminMetrics, fallbackActivities.adminMetrics);

    if (game !== undefined) patch.game = game;
    if (chats !== undefined) patch.chats = chats;
    if (invitations !== undefined) patch.invitations = invitations;
    if (events !== undefined) patch.events = events;
    if (hosting !== undefined) patch.hosting = hosting;
    if (cars !== undefined) patch.cars = cars;
    if (accommodation !== undefined) patch.accommodation = accommodation;
    if (supplies !== undefined) patch.supplies = supplies;
    if (tickets !== undefined) patch.tickets = tickets;
    if (contacts !== undefined) patch.contacts = contacts;
    if (feedback !== undefined) patch.feedback = feedback;
    if (notifications !== undefined) patch.notifications = notifications;

    const chatAll = normalizeWithFallback(counterOverrides.chat?.all, fallbackActivities.chat?.all);
    const chatEvent = normalizeWithFallback(counterOverrides.chat?.event, fallbackActivities.chat?.event);
    const chatSubEvent = normalizeWithFallback(counterOverrides.chat?.subEvent, fallbackActivities.chat?.subEvent);
    const chatGroup = normalizeWithFallback(counterOverrides.chat?.group, fallbackActivities.chat?.group);
    const chatService = normalizeWithFallback(counterOverrides.chat?.service, fallbackActivities.chat?.service);
    const chatGroupSupport = normalizeWithFallback(counterOverrides.chat?.groupSupport, fallbackActivities.chat?.groupSupport);
    const chatAppSupport = normalizeWithFallback(counterOverrides.chat?.appSupport, fallbackActivities.chat?.appSupport);
    const supportCases = counterOverrides.chat?.supportCases ?? fallbackActivities.chat?.supportCases;
    if (chatAll !== undefined || chatEvent !== undefined || chatSubEvent !== undefined
      || chatGroup !== undefined || chatService !== undefined || chatAppSupport !== undefined || chatGroupSupport !== undefined
    ) {
      patch.chat = {
        all: chatAll ?? 0,
        event: chatEvent ?? 0,
        subEvent: chatSubEvent ?? 0,
        group: chatGroup ?? 0,
        service: chatService ?? 0,
        appSupport: chatAppSupport ?? 0,
        contacts: normalizeWithFallback(counterOverrides.chat?.contacts, fallbackActivities.chat?.contacts) ?? 0,
        groupSupport: chatGroupSupport ?? 0,
        campaign: normalizeWithFallback(counterOverrides.chat?.campaign, fallbackActivities.chat?.campaign) ?? 0,
        cases: normalizeWithFallback(counterOverrides.chat?.cases, fallbackActivities.chat?.cases) ?? 0,
        supportCases: {
          pending: normalizeWithFallback(supportCases?.pending, 0) ?? 0,
          warned: normalizeWithFallback(supportCases?.warned, 0) ?? 0,
          picked: normalizeWithFallback(supportCases?.picked, 0) ?? 0,
          solved: normalizeWithFallback(supportCases?.solved, 0) ?? 0,
          blocked: normalizeWithFallback(supportCases?.blocked, 0) ?? 0,
          all: normalizeWithFallback(supportCases?.all, 0) ?? 0
        }
      };
    }

    const eventAll = normalizeWithFallback(counterOverrides.event?.all, fallbackActivities.event?.all);
    const eventActive = normalizeWithFallback(counterOverrides.event?.active, fallbackActivities.event?.active);
    const eventPending = normalizeWithFallback(counterOverrides.event?.pending, fallbackActivities.event?.pending);
    const eventInvitations = normalizeWithFallback(counterOverrides.event?.invitations, fallbackActivities.event?.invitations);
    const eventHosting = normalizeWithFallback(counterOverrides.event?.hosting, fallbackActivities.event?.hosting);
    const eventDrafts = normalizeWithFallback(counterOverrides.event?.drafts, fallbackActivities.event?.drafts);
    const eventWatchlist = normalizeWithFallback(counterOverrides.event?.watchlist, fallbackActivities.event?.watchlist);
    const eventTrash = normalizeWithFallback(counterOverrides.event?.trash, fallbackActivities.event?.trash);
    if (eventAll !== undefined || eventActive !== undefined || eventPending !== undefined
      || eventInvitations !== undefined || eventHosting !== undefined
      || eventDrafts !== undefined || eventWatchlist !== undefined || eventTrash !== undefined
    ) {
      patch.event = {
        all: eventAll ?? 0,
        active: eventActive ?? 0,
        pending: eventPending ?? 0,
        invitations: eventInvitations ?? 0,
        hosting: eventHosting ?? 0,
        drafts: eventDrafts ?? 0,
        watchlist: eventWatchlist ?? 0,
        trash: eventTrash ?? 0
      };
    }

    const assetCars = normalizeWithFallback(counterOverrides.asset?.cars, fallbackActivities.asset?.cars);
    const assetAccommodation = normalizeWithFallback(counterOverrides.asset?.accommodation, fallbackActivities.asset?.accommodation);
    const assetSupplies = normalizeWithFallback(counterOverrides.asset?.supplies, fallbackActivities.asset?.supplies);
    const assetTickets = normalizeWithFallback(counterOverrides.asset?.tickets, fallbackActivities.asset?.tickets);
    const assetCarsPending = normalizeWithFallback(counterOverrides.asset?.carsPending, fallbackActivities.asset?.carsPending);
    const assetAccommodationPending = normalizeWithFallback(counterOverrides.asset?.accommodationPending, fallbackActivities.asset?.accommodationPending);
    const assetSuppliesPending = normalizeWithFallback(counterOverrides.asset?.suppliesPending, fallbackActivities.asset?.suppliesPending);
    if (assetCars !== undefined || assetAccommodation !== undefined || assetSupplies !== undefined || assetTickets !== undefined
      || assetCarsPending !== undefined || assetAccommodationPending !== undefined || assetSuppliesPending !== undefined) {
      patch.asset = {
        cars: assetCars ?? 0,
        accommodation: assetAccommodation ?? 0,
        supplies: assetSupplies ?? 0,
        tickets: assetTickets ?? 0,
        carsPending: assetCarsPending ?? 0,
        accommodationPending: assetAccommodationPending ?? 0,
        suppliesPending: assetSuppliesPending ?? 0
      };
    }

    const feedbackOwnEvents = normalizeWithFallback(counterOverrides.feedbackCounts?.ownEvents, fallbackActivities.feedbackCounts?.ownEvents);
    const feedbackPending = normalizeWithFallback(counterOverrides.feedbackCounts?.pending, fallbackActivities.feedbackCounts?.pending);
    const feedbackFeedbacked = normalizeWithFallback(counterOverrides.feedbackCounts?.feedbacked, fallbackActivities.feedbackCounts?.feedbacked);
    const feedbackRemoved = normalizeWithFallback(counterOverrides.feedbackCounts?.removed, fallbackActivities.feedbackCounts?.removed);
    if (feedbackOwnEvents !== undefined || feedbackPending !== undefined || feedbackFeedbacked !== undefined || feedbackRemoved !== undefined) {
      patch.feedbackCounts = {
        ownEvents: feedbackOwnEvents ?? 0,
        pending: feedbackPending ?? 0,
        feedbacked: feedbackFeedbacked ?? 0,
        removed: feedbackRemoved ?? 0
      };
    }

    if (adminJobs !== undefined) patch.adminJobs = adminJobs;
    if (adminMetrics !== undefined) patch.adminMetrics = adminMetrics;

    return patch;
  }

  private cloneUser(user: UserDto): UserDto {
    return {
      ...user,
      locationCoordinates: user.locationCoordinates
        ? {
            latitude: Number(user.locationCoordinates.latitude),
            longitude: Number(user.locationCoordinates.longitude)
          }
        : undefined,
      languages: [...(user.languages ?? [])],
      images: [...(user.images ?? [])],
      profileDetails: this.cloneProfileDetails(user.profileDetails),
      activities: {
        game: Math.max(0, Math.trunc(Number(user.activities?.game) || 0)),
        chats: Math.max(0, Math.trunc(Number(user.activities?.chats) || 0)),
        invitations: Math.max(0, Math.trunc(Number(user.activities?.invitations) || 0)),
        events: Math.max(0, Math.trunc(Number(user.activities?.events) || 0)),
        hosting: Math.max(0, Math.trunc(Number(user.activities?.hosting) || 0)),
        cars: Math.max(0, Math.trunc(Number(user.activities?.cars) || 0)),
        accommodation: Math.max(0, Math.trunc(Number(user.activities?.accommodation) || 0)),
        supplies: Math.max(0, Math.trunc(Number(user.activities?.supplies) || 0)),
        tickets: Math.max(0, Math.trunc(Number(user.activities?.tickets) || 0)),
        contacts: Math.max(0, Math.trunc(Number(user.activities?.contacts) || 0)),
        feedback: Math.max(0, Math.trunc(Number(user.activities?.feedback) || 0)),
        notifications: Math.max(0, Math.trunc(Number(user.activities?.notifications) || 0)),
        menuCounters: { ...user.activities?.menuCounters },
        paymentRefundsPending: Math.max(0, Math.trunc(Number(user.activities?.paymentRefundsPending) || 0)),
        contactRequestsPending: Math.max(0, Math.trunc(Number(user.activities?.contactRequestsPending) || 0)),
        chat: {
          all: Math.max(0, Math.trunc(Number(user.activities?.chat?.all) || 0)),
          event: Math.max(0, Math.trunc(Number(user.activities?.chat?.event) || 0)),
          subEvent: Math.max(0, Math.trunc(Number(user.activities?.chat?.subEvent) || 0)),
          group: Math.max(0, Math.trunc(Number(user.activities?.chat?.group) || 0)),
          service: Math.max(0, Math.trunc(Number(user.activities?.chat?.service) || 0)),
          appSupport: Math.max(0, Math.trunc(Number(user.activities?.chat?.appSupport) || 0)),
          contacts: Math.max(0, Math.trunc(Number(user.activities?.chat?.contacts) || 0)),
          campaign: Math.max(0, Math.trunc(Number(user.activities?.chat?.campaign) || 0)),
          cases: Math.max(0, Math.trunc(Number(user.activities?.chat?.cases) || 0)),
          groupSupport: Math.max(0, Math.trunc(Number(user.activities?.chat?.groupSupport) || 0)),
          supportCases: {
            pending: Math.max(0, Math.trunc(Number(user.activities?.chat?.supportCases?.pending) || 0)),
            warned: Math.max(0, Math.trunc(Number(user.activities?.chat?.supportCases?.warned) || 0)),
            picked: Math.max(0, Math.trunc(Number(user.activities?.chat?.supportCases?.picked) || 0)),
            solved: Math.max(0, Math.trunc(Number(user.activities?.chat?.supportCases?.solved) || 0)),
            blocked: Math.max(0, Math.trunc(Number(user.activities?.chat?.supportCases?.blocked) || 0)),
            all: Math.max(0, Math.trunc(Number(user.activities?.chat?.supportCases?.all) || 0))
          }
        },
        event: {
          all: Math.max(0, Math.trunc(Number(user.activities?.event?.all) || 0)),
          active: Math.max(0, Math.trunc(Number(user.activities?.event?.active) || 0)),
          pending: Math.max(0, Math.trunc(Number(user.activities?.event?.pending) || 0)),
          invitations: Math.max(0, Math.trunc(Number(user.activities?.event?.invitations) || 0)),
          hosting: Math.max(0, Math.trunc(Number(user.activities?.event?.hosting) || 0)),
          drafts: Math.max(0, Math.trunc(Number(user.activities?.event?.drafts) || 0)),
          watchlist: Math.max(0, Math.trunc(Number(user.activities?.event?.watchlist) || 0)),
          trash: Math.max(0, Math.trunc(Number(user.activities?.event?.trash) || 0))
        },
        asset: {
          cars: Math.max(0, Math.trunc(Number(user.activities?.asset?.cars) || 0)),
          accommodation: Math.max(0, Math.trunc(Number(user.activities?.asset?.accommodation) || 0)),
          supplies: Math.max(0, Math.trunc(Number(user.activities?.asset?.supplies) || 0)),
          tickets: Math.max(0, Math.trunc(Number(user.activities?.asset?.tickets) || 0))
        },
        feedbackCounts: {
          ownEvents: Math.max(0, Math.trunc(Number(user.activities?.feedbackCounts?.ownEvents) || 0)),
          pending: Math.max(0, Math.trunc(Number(user.activities?.feedbackCounts?.pending) || 0)),
          feedbacked: Math.max(0, Math.trunc(Number(user.activities?.feedbackCounts?.feedbacked) || 0)),
          removed: Math.max(0, Math.trunc(Number(user.activities?.feedbackCounts?.removed) || 0))
        },
        adminJobs: Math.max(0, Math.trunc(Number(user.activities?.adminJobs) || 0)),
        adminMetrics: Math.max(0, Math.trunc(Number(user.activities?.adminMetrics) || 0))
      }
    };
  }

  private cloneProfileDetails(groups: UserDto['profileDetails']): UserDto['profileDetails'] {
    if (!groups) {
      return undefined;
    }
    return groups.map(group => ({
      title: `${group.title ?? ''}`,
      rows: (group.rows ?? []).map(row => ({
        labelKey: `${row.labelKey ?? ''}`,
        value: `${row.value ?? ''}`,
        privacy: row.privacy,
        options: [...(row.options ?? [])]
      }))
    }));
  }
}
