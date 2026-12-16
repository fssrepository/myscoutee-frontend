import {
  HttpClient,
  HttpErrorResponse
} from '@angular/common/http';
import {
  Injectable,
  inject
} from '@angular/core';

import {
  environment
} from '../../../../../../environments/environment';
import type {
  ProfileExtDto,
  ProfileExtByIdQueryResponse,
  UserSelectorListItemDto,
  UserDeleteRequestDto,
  UserFeedbackSubmitRequestDto,
  UserByIdQueryResponse,
  UserLocationEligibilityResponseDto,
  UserImpressionsDto,
  UserLogoutRequestDto,
  UserMenuCountersDto,
  UserRealtimeCountersDto,
  UserRealtimeLongPollResponseDto,
  UserReportUserSubmitRequestDto,
  UserSelectorRole,
  UserService,
  UserSubmitActionResponseDto,
  InterfaceMode,
  UserDto
} from '../../../contracts/accounts/user.interface';
import type { EventExploreFilterPreferences, UserGameFilterPreferencesDto } from '../../../contracts/common/activity.interface';
import type * as AssetContracts from '../../../contracts/assets/asset.interface';
import type { LocationCoordinates } from '../../../contracts/accounts/user.interface';
import {
  bootstrapProcessStep,
  type BootstrapProcessState
} from '../../../base/services/platform/bootstrap.service';
import {
  OfflineCacheService
} from '../../../base/services/platform/offline-cache.service';
import {
  RouteDelayService
} from '../../../base/services/platform/route-delay.service';
import {
  AVATAR_PREVIEW_MAX_BYTES,
  SessionService
} from '../../../base/services/accounts/session.service';
import { firstValueFrom, timeout } from 'rxjs';
import { AppUtils } from '../../../base/app-utils';
import { UserProfileStore } from '../../../../ui/context/stores/profile/user-profile.store';

@Injectable({
  providedIn: 'root'
})
export class HttpUsersService implements UserService {

  private async submitUserAction(route: string, request: UserFeedbackSubmitRequestDto | UserReportUserSubmitRequestDto | UserDeleteRequestDto, timeoutMessage: string, fallback: string, signal?: AbortSignal, requestTimeoutMs?: number): Promise<UserSubmitActionResponseDto> {
    try {
      const response = await this.routeDelay.withRequestTimeout(route, this.postAbortable<UserSubmitActionResponseDto>(`${this.apiBaseUrl}${route}`, request, signal), timeoutMessage, requestTimeoutMs);
      if (!response) {
        return { submitted: true, message: null };
      }
      return {
        submitted: response.submitted !== false,
        message: typeof response.message === 'string' ? response.message : null
      };
    }
    catch (error) {
      if (this.isAbortError(error)) {
        throw error;
      }
      if (this.isTimeoutError(error, timeoutMessage)) {
        throw error;
      }
      return {
        submitted: false,
        message: fallback
      };
    }
  }

  private static readonly DEMO_USERS_ROUTE = '/auth/demo-users';
  private static readonly USER_BY_ID_ROUTE = '/auth/me';
  private static readonly USER_PROFILE_EXT_ROUTE = '/auth/me/profile-ext';
  private static readonly USER_FEEDBACK_ROUTE = '/auth/me/feedback';
  private static readonly USER_FILTER_PREFERENCES_ROUTE = '/auth/me/preferences';
  private static readonly USER_REPORT_USER_ROUTE = '/auth/me/report-user';
  private static readonly USER_LOGOUT_ROUTE = '/auth/me/logout';
  private static readonly USER_DELETE_ROUTE = '/auth/me/delete';
  private static readonly USER_REALTIME_LONG_POLL_ROUTE = '/auth/me/realtime/long-poll';
  private readonly http = inject(HttpClient);
  private readonly userProfileStore = inject(UserProfileStore);
  private readonly offlineCache = inject(OfflineCacheService);
  private readonly routeDelay = inject(RouteDelayService);
  private readonly sessionService = inject(SessionService);
  private readonly apiBaseUrl = environment.apiBaseUrl ?? '/api';
  private avatarPreviewRequestKey = '';

  async queryAvailableDemoUsers(selectorRole: UserSelectorRole = 'member'): Promise<UserSelectorListItemDto[]> {
    type HttpDemoUserListEntry = Partial<UserDto> & Partial<UserSelectorListItemDto> & {
      gender?: string | null;
    };
    const response = await this.routeDelay.withRequestTimeout(
      HttpUsersService.DEMO_USERS_ROUTE,
      this.http
        .get<HttpDemoUserListEntry[] | null>(`${this.apiBaseUrl}/auth/demo-users`, {
          params: {
            role: selectorRole
          }
        })
        .toPromise(),
      'Users request timeout.'
    );
    if (!Array.isArray(response)) {
      return [];
    }
    return response
      .map(user => this.toDemoUserListItem(user))
      .filter((user): user is UserSelectorListItemDto => user !== null);
  }

  prepareUserSession(_userId: string, onProgress?: (state: BootstrapProcessState) => void): Promise<void> {
    onProgress?.(bootstrapProcessStep('sessionReady'));
    return Promise.resolve();
  }

  peekCachedUsers(): UserDto[] {
    return [];
  }

  peekCachedUserById(userId: string): UserDto | null {
    if (this.requiresServerProfileAuthority()) {
      return null;
    }
    const cached = this.offlineCache.readUser(userId.trim());
    return cached?.user ?? null;
  }

  async checkLocationEligibility(coordinates?: LocationCoordinates | null): Promise<UserLocationEligibilityResponseDto> {
    const hasCoordinates = !!coordinates
      && Number.isFinite(Number(coordinates.latitude))
      && Number.isFinite(Number(coordinates.longitude));
    const response = await this.http
      .get<UserLocationEligibilityResponseDto>(`${this.apiBaseUrl}/auth/eligibility`, {
        params: hasCoordinates
          ? {
              latitude: `${Number(coordinates?.latitude)}`,
              longitude: `${Number(coordinates?.longitude)}`
            }
          : {}
      })
      .toPromise();
    return {
      eligible: response?.eligible === true,
      partitionKey: typeof response?.partitionKey === 'string' ? response.partitionKey : null,
      message: typeof response?.message === 'string' ? response.message : null,
      securityGateEnabled: response?.securityGateEnabled === true,
      locationRequired: response?.locationRequired === true
    };
  }

  async queryUserById(userId?: string, requestTimeoutMs?: number): Promise<UserByIdQueryResponse> {
    const normalizedUserId = typeof userId === 'string' ? userId.trim() : '';
    const previewSession = normalizedUserId ? null : this.sessionService.currentSession();
    try {
      type HttpUserByIdResponse = UserDto & {
        filterCount?: number;
        filterPreferences?: UserGameFilterPreferencesDto | null;
        counterOverrides?: UserMenuCountersDto | null;
      };
      const me = await this.routeDelay.withRequestTimeout(
        HttpUsersService.USER_BY_ID_ROUTE,
        this.http
          .get<HttpUserByIdResponse | null>(`${this.apiBaseUrl}/auth/me`, {
            params: normalizedUserId ? { userId: normalizedUserId } : {}
          })
          .toPromise(),
        'User details request timeout.',
        requestTimeoutMs
      );
      if (!me) {
        if (this.requiresServerProfileAuthority()) {
          return { user: null };
        }
        return this.readUserByIdFallback(normalizedUserId) ?? { user: null };
      }
      const result = this.cacheUserResponse({
        user: me,
        filterCount: Number.isFinite(me.filterCount) ? Math.max(0, Math.trunc(Number(me.filterCount))) : undefined,
        filterPreferences: me.filterPreferences ?? null,
        counterOverrides: this.buildInitialMenuCounterOverrides(me, me.counterOverrides)
      }, previewSession?.kind === 'authenticated' ? previewSession.profile.id : undefined);
      if (previewSession?.kind === 'authenticated') {
        const imageUrl = me.images?.find(image => image.trim().length > 0)?.trim() ?? '';
        this.sessionService.setSessionAvatarPreview(
          previewSession.sessionId,
          imageUrl
        );
        void this.cacheAvatarPreview(previewSession.sessionId, imageUrl);
      }
      return result;
    } catch (error) {
      const status = (error as { status?: number } | null)?.status;
      if (status === 401 || status === 403) throw error;
      if ([0, 502, 503, 504].includes(status ?? -1) || this.isTimeoutError(error, 'User details request timeout.')) {
        const cached = this.offlineCache.readUser(normalizedUserId || this.sessionService.activeUserId());
        if (cached) return cached;
      }
      if (this.isTimeoutError(error, 'User details request timeout.')) {
        throw error;
      }
      if (this.requiresServerProfileAuthority()) {
        throw error;
      }
      const cached = this.offlineCache.readUser(normalizedUserId);
      return cached ?? this.readUserByIdFallback(normalizedUserId) ?? { user: null };
    }
  }

  async loadProfileExtById(userId?: string, requestTimeoutMs?: number, groupId?: string | null, location?: LocationCoordinates): Promise<ProfileExtByIdQueryResponse> {
    const normalizedUserId = typeof userId === 'string' ? userId.trim() : '';
    try {
      const response = await this.routeDelay.withRequestTimeout(
        HttpUsersService.USER_PROFILE_EXT_ROUTE,
        this.http
          .get<ProfileExtByIdQueryResponse | null>(`${this.apiBaseUrl}${HttpUsersService.USER_PROFILE_EXT_ROUTE}`, {
            params: { ...(normalizedUserId ? { userId: normalizedUserId } : {}),
              ...(groupId !== undefined ? { groupId: groupId ?? '' } : {}),
              ...(location ? { latitude: location.latitude, longitude: location.longitude } : {}) }
          })
          .toPromise(),
        'User profile request timeout.',
        requestTimeoutMs
      );
      const profileExt = response?.profileExt ?? null;
      if (!profileExt) {
        if (groupId !== undefined || location) throw new Error('User profile not found.');
        if (this.requiresServerProfileAuthority()) {
          return { profileExt: null };
        }
        const cached = this.readProfileExtByIdFallback(normalizedUserId);
        return cached ?? { profileExt: null };
      }
      return {
        workspace: response?.workspace ?? null,
        accountProfile: response?.accountProfile ?? null,
        profileExt,
        filterCount: Number.isFinite(response?.filterCount)
          ? Math.max(0, Math.trunc(Number(response?.filterCount)))
          : undefined,
        filterPreferences: response?.filterPreferences ?? null,
        counterOverrides: this.buildInitialMenuCounterOverrides(profileExt.profile, response?.counterOverrides ?? null)
      };
    } catch (error) {
      if (groupId !== undefined || location || this.requiresServerProfileAuthority()) throw error;
      const status = (error as { status?: number } | null)?.status;
      if (status === 401 || status === 403) throw error;
      const cacheUserId = normalizedUserId || this.sessionService.activeUserId();
      if (([0, 502, 503, 504].includes(status ?? -1) || this.isTimeoutError(error, 'User profile request timeout.'))
        && this.offlineCache.readUser(cacheUserId)?.user) {
        return this.readProfileExtByIdFallback(cacheUserId)!;
      }
      if (this.isTimeoutError(error, 'User profile request timeout.')) {
        throw error;
      }
      return this.readProfileExtByIdFallback(normalizedUserId) ?? { profileExt: null };
    }
  }

  async queryUserRealtimeLongPoll(
    userId: string,
    cursor: string | null = null,
    requestTimeoutMs?: number
  ): Promise<UserRealtimeLongPollResponseDto | null> {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return null;
    }
    try {
      type HttpLongPollResponse = {
        accountCounters?: UserMenuCountersDto | null;
        contentModeration?: UserRealtimeLongPollResponseDto['contentModeration'];
        following?: UserRealtimeLongPollResponseDto['following'];
        feedCounters?: UserRealtimeLongPollResponseDto['feedCounters'];
        paymentCardsAvailable?: boolean;
        paymentCurrencies?: readonly string[];
        paymentExchangeRates?: UserRealtimeLongPollResponseDto['paymentExchangeRates'];
        paymentSummaryCurrency?: string;
        userId?: string;
        profileStatus?: UserRealtimeLongPollResponseDto['profileStatus'];
        locationCoordinates?: UserRealtimeLongPollResponseDto['locationCoordinates'];
        notificationDevices?: UserRealtimeLongPollResponseDto['notificationDevices'];
        counters?: UserRealtimeCountersDto;
        impressions?: UserImpressionsDto;
        offlineTicketSnapshot?: AssetContracts.AssetTicketPageResultDTO | null;
        paymentTotals?: UserRealtimeLongPollResponseDto['paymentTotals'];
        cursor?: string | null;
        serverTsIso?: string;
      };
      const response = await this.routeDelay.withRequestTimeout(
        HttpUsersService.USER_REALTIME_LONG_POLL_ROUTE,
        this.http
          .post<HttpLongPollResponse | null>(
            `${this.apiBaseUrl}${HttpUsersService.USER_REALTIME_LONG_POLL_ROUTE}`,
            { userId: normalizedUserId, cursor }
          )
          .toPromise(),
        'User realtime request timeout.',
        requestTimeoutMs
      );
      if (!response || !response.counters || !response.impressions) {
        return null;
      }
      return {
        userId: response.userId ?? normalizedUserId,
        profileStatus: response.profileStatus ?? null,
        locationCoordinates: response.locationCoordinates,
        contentModeration: response.contentModeration,
        following: response.following,
        feedCounters: response.feedCounters,
        paymentCardsAvailable: response.paymentCardsAvailable === true,
        paymentCurrencies: response.paymentCurrencies,
        paymentExchangeRates: response.paymentExchangeRates,
        paymentSummaryCurrency: response.paymentSummaryCurrency,
        notificationDevices: response.notificationDevices?.map(device => ({
          deviceId: device.deviceId, notificationsEnabled: device.notificationsEnabled === true
        })),
        counters: response.counters,
        accountCounters: response.accountCounters,
        impressions: response.impressions,
        offlineTicketSnapshot: response.offlineTicketSnapshot
          ? {
              items: response.offlineTicketSnapshot.items.map(row => ({ ...row })),
              total: Math.max(0, Math.trunc(Number(response.offlineTicketSnapshot.total) || 0))
            }
          : response.offlineTicketSnapshot,
        paymentTotals: response.paymentTotals
          ? {
            outgoing: { ...(response.paymentTotals.outgoing ?? {}) },
            incoming: { ...(response.paymentTotals.incoming ?? {}) },
            all: { ...(response.paymentTotals.all ?? {}) }
          }
          : null,
        cursor: response.cursor,
        serverTsIso: response.serverTsIso
      };
    } catch (error) {
      if (this.isTimeoutError(error, 'User realtime request timeout.')) {
        throw error;
      }
      return null;
    }
  }

  async claimPartnerInvite(userId: string, token: string): Promise<{ eventId?: string | null; groupId?: string | null; workspaceGroupId?: string | null; invitationAvailable: boolean }> {
    const route = '/auth/me/partner-invite/claim';
    const result = await this.routeDelay.withRequestTimeout(route,
      this.http.post<{ eventId?: string | null; groupId?: string | null; workspaceGroupId?: string | null; invitationAvailable: boolean }>(`${this.apiBaseUrl}${route}`, { userId, token }).toPromise());
    if (!result?.eventId && !result?.groupId) throw new Error('Invitation could not be claimed.');
    return result;
  }

  async loadPageFilterPreferences(userId: string, pageKey: 'event-explore'): Promise<EventExploreFilterPreferences> {
    const result = await this.http.get<EventExploreFilterPreferences>(`${this.apiBaseUrl}/auth/me/page-filter-preferences`, {
      params: { userId, pageKey }
    }).toPromise();
    if (!result) throw new Error('Missing filter preferences.');
    return result;
  }

  async savePageFilterPreferences(userId: string, pageKey: 'event-explore', filters: EventExploreFilterPreferences): Promise<void> {
    await this.http.post(`${this.apiBaseUrl}/auth/me/page-filter-preferences`, { userId, pageKey, filters }).toPromise();
  }

  async saveUserFilterPreferences(userId: string, preferences: UserGameFilterPreferencesDto): Promise<void> {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return;
    }
    try {
      await this.routeDelay.withRequestTimeout(
        HttpUsersService.USER_FILTER_PREFERENCES_ROUTE,
        this.http
          .post(`${this.apiBaseUrl}/auth/me/filter-preferences`, {
            userId: normalizedUserId,
            filterPreferences: preferences
          })
          .toPromise()
      );
    } catch {
      // Keep UI state optimistic if backend endpoint is unavailable.
    }
  }

  async saveInterfaceMode(id: string, interfaceMode: InterfaceMode): Promise<void> {
    await this.routeDelay.withRequestTimeout(
      HttpUsersService.USER_BY_ID_ROUTE,
      this.http.patch<void>(`${this.apiBaseUrl}/auth/me/profile`, { id, interfaceMode }).toPromise(),
      'Profile save request timeout.'
    );
  }

  async saveUserProfile(user: UserDto, requestTimeoutMs?: number): Promise<UserDto | null> {
    if (!user?.id?.trim()) {
      return null;
    }
    const response = await this.routeDelay.withRequestTimeout(
      HttpUsersService.USER_BY_ID_ROUTE,
      this.http
        .post<UserDto | null>(`${this.apiBaseUrl}/auth/me/profile`, user)
        .toPromise(),
      'Profile save request timeout.',
      requestTimeoutMs
    );
    if (!response) {
      return user;
    }
    return response;
  }

  async saveUserProfileExt(request: ProfileExtDto, requestTimeoutMs?: number): Promise<UserDto | null> {
    if (!request?.profile?.id?.trim()) {
      return null;
    }
    const response = await this.routeDelay.withRequestTimeout(
      HttpUsersService.USER_PROFILE_EXT_ROUTE,
      this.http
        .post<UserDto | null>(`${this.apiBaseUrl}${HttpUsersService.USER_PROFILE_EXT_ROUTE}`, request)
        .toPromise(),
      'Profile save request timeout.',
      requestTimeoutMs
    );
    if (!response) {
      return request.profile;
    }
    return response;
  }

  async submitUserFeedback(request: UserFeedbackSubmitRequestDto, signal?: AbortSignal, requestTimeoutMs?: number): Promise<UserSubmitActionResponseDto> {
    return this.submitUserAction(HttpUsersService.USER_FEEDBACK_ROUTE, request, 'Feedback request timeout.', 'Unable to send feedback.', signal, requestTimeoutMs);
  }

  async submitReportUser(request: UserReportUserSubmitRequestDto, signal?: AbortSignal, requestTimeoutMs?: number): Promise<UserSubmitActionResponseDto> {
    return this.submitUserAction(HttpUsersService.USER_REPORT_USER_ROUTE, request, 'Report request timeout.', 'Unable to submit report.', signal, requestTimeoutMs);
  }

  async logoutUser(
    request: UserLogoutRequestDto,
    signal?: AbortSignal,
    requestTimeoutMs?: number
  ): Promise<UserSubmitActionResponseDto> {
    try {
      const response = await this.routeDelay.withRequestTimeout(
        HttpUsersService.USER_LOGOUT_ROUTE,
        this.postAbortable<UserSubmitActionResponseDto>(
          `${this.apiBaseUrl}${HttpUsersService.USER_LOGOUT_ROUTE}`,
          request,
          signal
        ),
        'Logout request timeout.',
        requestTimeoutMs
      );
      if (!response) {
        return { submitted: true, message: null };
      }
      return {
        submitted: response.submitted !== false,
        message: typeof response.message === 'string' ? response.message : null
      };
    } catch (error) {
      if (this.isAbortError(error)) {
        throw error;
      }
      if (this.isTimeoutError(error, 'Logout request timeout.')) {
        throw error;
      }
      if (error instanceof HttpErrorResponse && error.status === 401) {
        // The session is already unauthorized. Let SessionService complete
        // local sign-out and clear the current user's private cache.
        return { submitted: true, message: null };
      }
      return {
        submitted: false,
        message: 'Unable to log out.'
      };
    }
  }

  async deleteUser(request: UserDeleteRequestDto, signal?: AbortSignal, requestTimeoutMs?: number): Promise<UserSubmitActionResponseDto> {
    return this.submitUserAction(HttpUsersService.USER_DELETE_ROUTE, request, 'Delete account request timeout.', 'Unable to delete account.', signal, requestTimeoutMs);
  }

  private async cacheAvatarPreview(sessionId: string, imageUrl: string): Promise<void> {
    const session = this.sessionService.currentSession();
    if (!imageUrl || session?.kind !== 'authenticated' || session.sessionId !== sessionId
      || session.avatarImageUrl !== imageUrl || session.avatarImageDataUrl) {
      return;
    }
    const requestKey = `${sessionId}:${imageUrl}`;
    if (this.avatarPreviewRequestKey === requestKey) {
      return;
    }
    this.avatarPreviewRequestKey = requestKey;
    try {
      const url = new URL(AppUtils.mediaImageVariantUrl(imageUrl, 'small'), document.baseURI);
      if (url.origin !== new URL(document.baseURI).origin
        || !['/api/media/private', '/api/media/public', '/media/public'].includes(url.pathname)
        || !url.searchParams.get('key')?.endsWith('/small.webp')) {
        return;
      }
      // The authenticated /auth/me request has completed. Store only this tiny
      // image for the same session, so next startup needs no media cookie yet.
      const blob = await firstValueFrom(this.http.get(url.href, { responseType: 'blob' }).pipe(timeout(8000)));
      if (!blob || blob.size === 0 || blob.size > AVATAR_PREVIEW_MAX_BYTES
        || !['image/webp', 'image/png', 'image/jpeg'].includes(blob.type)) {
        return;
      }
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
        reader.onerror = () => reject(reader.error ?? new Error('Failed to read avatar image'));
        reader.readAsDataURL(blob);
      });
      this.sessionService.setSessionAvatarPreviewData(sessionId, imageUrl, dataUrl);
    } catch {
      // An optional local preview must not change the authenticated profile result.
    } finally {
      if (this.avatarPreviewRequestKey === requestKey) {
        this.avatarPreviewRequestKey = '';
      }
    }
  }

  private cacheUserResponse(response: UserByIdQueryResponse, sessionUserId?: string): UserByIdQueryResponse {
    if (!response.user?.id?.trim()) {
      return response;
    }
    this.offlineCache.writeUser(sessionUserId?.trim() || response.user.id.trim(), response);
    return response;
  }

  private readProfileExtByIdFallback(userId: string): ProfileExtByIdQueryResponse | null {
    const cached = this.offlineCache.readUser(userId.trim());
    if (cached?.user) {
      return {
        profileExt: {
          profile: cached.user,
          experienceEntries: []
        },
        filterCount: cached.filterCount,
        filterPreferences: cached.filterPreferences,
        counterOverrides: cached.counterOverrides
      };
    }

    const fallback = this.readUserByIdFallback(userId);
    return fallback?.user
      ? {
          profileExt: {
            profile: fallback.user,
            experienceEntries: []
          },
          filterCount: fallback.filterCount,
          filterPreferences: fallback.filterPreferences,
          counterOverrides: fallback.counterOverrides
        }
      : null;
  }

  private requiresServerProfileAuthority(): boolean {
    const kind = this.sessionService.currentSession()?.kind;
    return kind === 'demo' && !this.isBrowserOffline();
  }

  private isBrowserOffline(): boolean {
    return typeof navigator !== 'undefined' && navigator.onLine === false;
  }

  private readUserByIdFallback(userId: string): UserByIdQueryResponse | null {
    const normalizedUserId = userId.trim();
    if (normalizedUserId) {
      return null;
    }

    const activeProfile = this.userProfileStore.activeUserProfile();
    if (activeProfile) {
      return {
        user: activeProfile
      };
    }

    const sessionUser = this.buildAccountSessionUser();
    return sessionUser
      ? {
          user: sessionUser
        }
      : null;
  }

  private buildAccountSessionUser(): UserDto | null {
    const session = this.sessionService.currentSession();
    if (session?.kind !== 'authenticated') {
      return null;
    }

    return {
      id: session.profile.id.trim(),
      name: session.profile.name.trim(),
      age: 0,
      birthday: '',
      city: '',
      height: '',
      physique: '',
      languages: [],
      horoscope: '',
      initials: session.profile.initials.trim(),
      gender: 'man',
      statusText: '',
      hostTier: '',
      traitLabel: '',
      completion: 0,
      headline: '',
      about: '',
      images: session.profile.imageUrl?.trim() ? [session.profile.imageUrl.trim()] : [],
      profileStatus: 'onboarding',
      activities: {
        game: 0,
        chats: 0,
        invitations: 0,
        events: 0,
        hosting: 0,
        cars: 0,
        accommodation: 0,
        supplies: 0,
        tickets: 0,
        contacts: 0,
        feedback: 0,
        notifications: 0,
        paymentRefundsPending: 0,
        contactRequestsPending: 0,
        chat: {
          all: 0,
          event: 0,
          subEvent: 0,
          group: 0,
          service: 0,
          appSupport: 0,
          contacts: 0,
          campaign: 0,
          cases: 0,
          groupSupport: 0,
          supportCases: { pending: 0, warned: 0, picked: 0, solved: 0, blocked: 0, all: 0 }
        },
        event: {
          all: 0,
          active: 0,
          pending: 0,
          invitations: 0,
          hosting: 0,
          drafts: 0,
          watchlist: 0,
          trash: 0
        },
        asset: {
          cars: 0,
          accommodation: 0,
          supplies: 0,
          tickets: 0,
          carsPending: 0,
          accommodationPending: 0,
          suppliesPending: 0
        },
        feedbackCounts: {
          ownEvents: 0,
          pending: 0,
          feedbacked: 0,
          removed: 0
        },
        adminJobs: 0,
        adminMetrics: 0
      }
    };
  }

  private buildInitialMenuCounterOverrides(
    user: UserDto,
    overrides?: UserMenuCountersDto | null
  ): UserMenuCountersDto {
    return {
      game: this.normalizeInitialCounterValue(overrides?.game, user.activities?.game),
      chats: this.normalizeInitialCounterValue(overrides?.chats, user.activities?.chats),
      invitations: this.normalizeInitialCounterValue(overrides?.invitations, user.activities?.invitations),
      events: this.normalizeInitialCounterValue(overrides?.events, user.activities?.events),
      hosting: this.normalizeInitialCounterValue(overrides?.hosting, user.activities?.hosting),
      cars: this.normalizeInitialCounterValue(overrides?.cars, user.activities?.cars),
      accommodation: this.normalizeInitialCounterValue(overrides?.accommodation, user.activities?.accommodation),
      supplies: this.normalizeInitialCounterValue(overrides?.supplies, user.activities?.supplies),
      tickets: this.normalizeInitialCounterValue(overrides?.tickets, user.activities?.tickets),
      contacts: this.normalizeInitialCounterValue(overrides?.contacts, user.activities?.contacts),
      feedback: this.normalizeInitialCounterValue(overrides?.feedback, user.activities?.feedback),
      notifications: this.normalizeInitialCounterValue(overrides?.notifications, user.activities?.notifications),
      menuCounters: { ...(overrides?.menuCounters ?? user.activities?.menuCounters) },
      paymentRefundsPending: this.normalizeInitialCounterValue(
        overrides?.paymentRefundsPending,
        user.activities?.paymentRefundsPending
      ),
      contactRequestsPending: this.normalizeInitialCounterValue(
        overrides?.contactRequestsPending,
        user.activities?.contactRequestsPending
      ),
      chat: {
        all: this.normalizeInitialCounterValue(overrides?.chat?.all, user.activities?.chat?.all),
        event: this.normalizeInitialCounterValue(overrides?.chat?.event, user.activities?.chat?.event),
        subEvent: this.normalizeInitialCounterValue(overrides?.chat?.subEvent, user.activities?.chat?.subEvent),
        group: this.normalizeInitialCounterValue(overrides?.chat?.group, user.activities?.chat?.group),
        service: this.normalizeInitialCounterValue(overrides?.chat?.service, user.activities?.chat?.service),
        appSupport: this.normalizeInitialCounterValue(overrides?.chat?.appSupport, user.activities?.chat?.appSupport),
        contacts: this.normalizeInitialCounterValue(overrides?.chat?.contacts, user.activities?.chat?.contacts),
        campaign: this.normalizeInitialCounterValue(overrides?.chat?.campaign, user.activities?.chat?.campaign),
        cases: this.normalizeInitialCounterValue(overrides?.chat?.cases, user.activities?.chat?.cases),
        groupSupport: this.normalizeInitialCounterValue(overrides?.chat?.groupSupport, user.activities?.chat?.groupSupport),
        supportCases: {
          pending: this.normalizeInitialCounterValue(overrides?.chat?.supportCases?.pending, user.activities?.chat?.supportCases?.pending),
          warned: this.normalizeInitialCounterValue(overrides?.chat?.supportCases?.warned, user.activities?.chat?.supportCases?.warned),
          picked: this.normalizeInitialCounterValue(overrides?.chat?.supportCases?.picked, user.activities?.chat?.supportCases?.picked),
          solved: this.normalizeInitialCounterValue(overrides?.chat?.supportCases?.solved, user.activities?.chat?.supportCases?.solved),
          blocked: this.normalizeInitialCounterValue(overrides?.chat?.supportCases?.blocked, user.activities?.chat?.supportCases?.blocked),
          all: this.normalizeInitialCounterValue(overrides?.chat?.supportCases?.all, user.activities?.chat?.supportCases?.all)
        }
      },
      event: {
        all: this.normalizeInitialCounterValue(overrides?.event?.all, user.activities?.event?.all),
        active: this.normalizeInitialCounterValue(overrides?.event?.active, user.activities?.event?.active),
        pending: this.normalizeInitialCounterValue(overrides?.event?.pending, user.activities?.event?.pending),
        invitations: this.normalizeInitialCounterValue(overrides?.event?.invitations, user.activities?.event?.invitations),
        hosting: this.normalizeInitialCounterValue(overrides?.event?.hosting, user.activities?.event?.hosting),
        drafts: this.normalizeInitialCounterValue(overrides?.event?.drafts, user.activities?.event?.drafts),
        watchlist: this.normalizeInitialCounterValue(overrides?.event?.watchlist, user.activities?.event?.watchlist),
        trash: this.normalizeInitialCounterValue(overrides?.event?.trash, user.activities?.event?.trash)
      },
      asset: {
        cars: this.normalizeInitialCounterValue(overrides?.asset?.cars, user.activities?.asset?.cars),
        accommodation: this.normalizeInitialCounterValue(overrides?.asset?.accommodation, user.activities?.asset?.accommodation),
        supplies: this.normalizeInitialCounterValue(overrides?.asset?.supplies, user.activities?.asset?.supplies),
        tickets: this.normalizeInitialCounterValue(overrides?.asset?.tickets, user.activities?.asset?.tickets),
        carsPending: this.normalizeInitialCounterValue(overrides?.asset?.carsPending, user.activities?.asset?.carsPending),
        accommodationPending: this.normalizeInitialCounterValue(overrides?.asset?.accommodationPending, user.activities?.asset?.accommodationPending),
        suppliesPending: this.normalizeInitialCounterValue(overrides?.asset?.suppliesPending, user.activities?.asset?.suppliesPending)
      },
      feedbackCounts: {
        ownEvents: this.normalizeInitialCounterValue(overrides?.feedbackCounts?.ownEvents, user.activities?.feedbackCounts?.ownEvents),
        pending: this.normalizeInitialCounterValue(overrides?.feedbackCounts?.pending, user.activities?.feedbackCounts?.pending),
        feedbacked: this.normalizeInitialCounterValue(overrides?.feedbackCounts?.feedbacked, user.activities?.feedbackCounts?.feedbacked),
        removed: this.normalizeInitialCounterValue(overrides?.feedbackCounts?.removed, user.activities?.feedbackCounts?.removed)
      },
      adminJobs: this.normalizeInitialCounterValue(overrides?.adminJobs, user.activities?.adminJobs),
      adminMetrics: this.normalizeInitialCounterValue(overrides?.adminMetrics, user.activities?.adminMetrics)
    };
  }

  private normalizeInitialCounterValue(primaryValue: unknown, fallbackValue: unknown): number {
    if (Number.isFinite(primaryValue)) {
      return Math.max(0, Math.trunc(Number(primaryValue)));
    }
    if (Number.isFinite(fallbackValue)) {
      return Math.max(0, Math.trunc(Number(fallbackValue)));
    }
    return 0;
  }

  private postAbortable<T>(url: string, body: unknown, signal?: AbortSignal): Promise<T | null> {
    return new Promise<T | null>((resolve, reject) => {
      if (signal?.aborted) {
        reject(this.createAbortError());
        return;
      }
      let emitted = false;
      const subscription = this.http.post<T | null>(url, body).subscribe({
        next: response => {
          emitted = true;
          cleanup();
          resolve(response ?? null);
        },
        error: error => {
          cleanup();
          reject(error);
        },
        complete: () => {
          if (emitted) {
            return;
          }
          cleanup();
          resolve(null);
        }
      });
      const onAbort = () => {
        cleanup();
        subscription.unsubscribe();
        reject(this.createAbortError());
      };
      const cleanup = () => {
        signal?.removeEventListener('abort', onAbort);
      };
      signal?.addEventListener('abort', onAbort, { once: true });
    });
  }

  private createAbortError(): Error {
    const error = new Error('Request aborted.');
    error.name = 'AbortError';
    return error;
  }

  private isAbortError(error: unknown): boolean {
    return error instanceof Error && error.name === 'AbortError';
  }

  private isTimeoutError(error: unknown, message: string): boolean {
    return error instanceof Error && error.message === message;
  }

  private toDemoUserListItem(user: Partial<UserDto> & Partial<UserSelectorListItemDto> & { gender?: string | null }): UserSelectorListItemDto | null {
    const id = `${user.id ?? ''}`.trim();
    if (!id) {
      return null;
    }
    const normalizedGender = `${user.gender ?? ''}`.trim().toLowerCase() === 'man' ? 'man' : 'woman';
    return {
      id,
      locationCoordinates: user.locationCoordinates ?? null,
      locationRequired: user.locationRequired === true,
      baseGroupTypes: (user.baseGroupTypes ?? []).filter(type => type === 'dating' || type === 'work' || type === 'community'),
      name: `${user.name ?? ''}`.trim(),
      city: `${user.city ?? ''}`.trim(),
      initials: `${user.initials ?? ''}`.trim(),
      avatarUrl: `${user.avatarUrl ?? ''}`.trim(),
      gender: normalizedGender,
      statusText: `${user.statusText ?? ''}`.trim(),
      completion: user.completion === undefined || user.completion === null
        ? undefined
        : Math.max(0, Math.trunc(Number(user.completion) || 0)),
      profileFormVersion: user.profileFormVersion === undefined || user.profileFormVersion === null
        ? undefined
        : Math.max(0, Math.trunc(Number(user.profileFormVersion) || 0)),
      status: `${user.status ?? ''}`.trim(),
      deletedAtIso: typeof user.deletedAtIso === 'string' ? user.deletedAtIso : null
    };
  }
}
