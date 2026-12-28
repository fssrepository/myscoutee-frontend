import { UiDateUtils } from '@fssrepository/myscoutee-components/foundation';
import { LocalAccounts } from '@fssrepository/myscoutee-base/app/shared/core/local/source/services/accounts/users.service';
import { AppUtils } from '@fssrepository/myscoutee-base/app/shared/core/base/app-utils';
import { WorkspaceRoleNotificationsService } from '../notifications/workspace-role-notifications.service';
import { SEED_PAYMENT_EXCHANGE_RATES } from '../../../seed/payment-exchange-rates';
import { LocalCommunityGroupsService } from '../groups/community-groups.service';
import { LocalContentModerationRepository } from '../../repositories/content/content-moderation.repository';
import { PartnerIntegrationRepository } from '../../repositories/integrations/partner-integration.repository';
import { Injectable, inject } from '@angular/core';

import { WorkspaceUsersRepository } from '../../repositories/accounts/workspace-users.repository';
import { LocalOperatorRegistryRepository } from '../../repositories/operator/operator-registry.repository';
import { LocalProfileExperiencesRepository } from '../../repositories/accounts/profile-experiences.repository';
import type {
  ProfileExtDto,
  ProfileExtByIdQueryResponse,
  InterfaceMode,
  UserGameSettings,
  UserDto,
  UserByIdQueryResponse,
  UserDeleteRequestDto,
  UserFeedbackSubmitRequestDto,
  UserAssetCountersDto,
  UserAssetCounterDeltasDto,
  UserChatCountersDto,
  UserChatCounterDeltasDto,
  UserEventCountersDto,
  UserEventCounterDeltasDto,
  UserFeedbackCountersDto,
  UserFeedbackCounterDeltasDto,
  UserReportUserSubmitRequestDto,
  UserMenuCounterDeltasDto,
  UserMenuCountersDto,
  UserRealtimeLongPollResponseDto,
  UserSelectorListItemDto,
  UserSelectorRole,
  UserService,
  UserSubmitActionResponseDto
} from '../../../../contracts/accounts/workspace-user.interface';
import {
  defaultUserGameFilterPreferences,
  type EventExploreFilterPreferences,
  type UserGameFilterPreferencesDto
} from '../../../../contracts/common/activity.interface';
import type { LocationCoordinates } from '../../../../contracts/accounts/workspace-user.interface';
import { LocalUserRealtimeSnapshotBuilder, type LocalUserRealtimeSnapshotState } from '../../builders';
import { LocalProfileExperiencesMapper, LocalUserFilterPreferencesMapper, WorkspaceUsersMapper } from '../../mappers';
import { LocalActivityMembersService } from '../events/activity-members.service';
import { LocalEventsRepository } from '../../repositories/events/events.repository';
import { LocalAssetTicketsRepository } from '../../repositories/assets/asset-tickets.repository';
import { UserProfileState } from '../../../../common/user-profile-state';
import { LocalAdminSupportSessionService } from './admin-support-session.service';
import { LocalAdminModerationRepository } from '../../repositories/content/admin-moderation.repository';

@Injectable({
  providedIn: 'root'
})
export class WorkspaceLocalUsersService extends LocalAccounts<UserByIdQueryResponse> implements UserService {
  private readonly roleNotifications = inject(WorkspaceRoleNotificationsService);
  private readonly groups = inject(LocalCommunityGroupsService);
  private readonly contentModeration = inject(LocalContentModerationRepository);
  private readonly integrationRepository = inject(PartnerIntegrationRepository);

  private static readonly USER_PROFILE_EXT_ROUTE = '/auth/me/profile-ext';
  private static readonly USER_FEEDBACK_ROUTE = '/auth/me/feedback';
  private static readonly USER_REPORT_USER_ROUTE = '/auth/me/report-user';
  private static readonly USER_REALTIME_LONG_POLL_DELAY_KEY = '/local/users/realtime/long-poll';
  private static readonly USER_FILTER_PREFERENCES_ROUTE = '/auth/me/preferences';
  private static readonly USER_REALTIME_LONG_POLL_SIMULATION_STEP_MS = 30000;
  private static readonly OFFLINE_TICKET_SNAPSHOT_PAGE_SIZE = 18;
  private static readonly DELETED_ACCOUNT_PURGE_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
  private readonly activityMembersService = inject(LocalActivityMembersService);

  private readonly eventsRepository = inject(LocalEventsRepository);
  private readonly assetTicketsRepository = inject(LocalAssetTicketsRepository);
  private readonly supportSession = inject(LocalAdminSupportSessionService);
  private readonly adminModerationRepository = inject(LocalAdminModerationRepository);
  protected readonly usersRepository = inject(WorkspaceUsersRepository);
  private readonly operatorRegistryRepository = inject(LocalOperatorRegistryRepository);
  private readonly profileExperiencesRepository = inject(LocalProfileExperiencesRepository);
  private readonly realtimeCursorByUserId: Record<string, number> = {};
  private readonly realtimeLastAdvanceAtByUserId: Record<string, number> = {};
  private readonly realtimeStateByUserId: Record<string, LocalUserRealtimeSnapshotState> = {};

  async queryAvailableDemoUsers(selectorRole: UserSelectorRole = 'member'): Promise<UserSelectorListItemDto[]> {
    const [, response] = await Promise.all([
      this.waitForRouteDelay(WorkspaceLocalUsersService.DEMO_USERS_ROUTE),
      (async (): Promise<UserSelectorListItemDto[]> => {
        const users = WorkspaceUsersMapper.toSelectorListItemList(
          this.usersRepository.queryAvailableDemoUsers(selectorRole)
        );
        const baseGroups = this.usersRepository.queryDemoBaseGroupTypes(users.map(user => user.id));
        return users.map(user => ({
          ...user,
          baseGroupTypes: baseGroups.get(user.id) ?? [],
          locationRequired: selectorRole === 'member'
            && user.locationRequired === true
        }));
      })()
    ]);
    return response;
  }

  peekCachedUsers(): UserDto[] {
    return this.usersRepository.queryAllUsers().map(user => ({ ...user }));
  }

  peekCachedUserById(userId: string): UserDto | null {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return null;
    }
    const user = this.usersRepository.queryUserById(normalizedUserId);
    return user ? WorkspaceUsersMapper.toDto(user) : null;
  }

  protected async readUserById(userId?: string): Promise<UserByIdQueryResponse> {
    const normalizedUserId = typeof userId === 'string' ? userId.trim() : '';
    if (!normalizedUserId) {
      return {
        user: null,
        filterPreferences: null
      };
    }
    const loadedRecord = this.usersRepository.queryUserById(normalizedUserId);
    const loadedUser = loadedRecord ? WorkspaceUsersMapper.toDto(loadedRecord) : null;
    if (loadedUser?.profileStatus === 'deleted' && this.isDeletedAccountPastPurgeWindow(loadedUser)) {
      this.usersRepository.purgeUser(normalizedUserId);
      this.clearRealtimeState(normalizedUserId);
      await this.usersRepository.flushToIndexedDb();
      return {
        user: null,
        filterPreferences: null
      };
    }
    const counterOverrides = loadedUser ? this.buildInitialMenuCounterOverrides(loadedUser) : null;
    const user = loadedUser
      ? this.withActivityCounts(loadedUser, counterOverrides)
      : null;
    if (user) {
      this.primeLocalRealtimeState(user);
    }
    const allUsers = this.usersRepository.queryGameStackUsers(normalizedUserId);
    const filterCount = allUsers.length;
    const persistedFilterPreferences = this.usersRepository.queryUserFilterPreferences(normalizedUserId);
    return {
      user,
      filterCount,
      counterOverrides,
      gameSettings: user?.gameSettings,
      filterPreferences: user
        ? (
            persistedFilterPreferences
              ? LocalUserFilterPreferencesMapper.toDto(persistedFilterPreferences)
              : defaultUserGameFilterPreferences(user.gender)
          )
        : null
    };
  }

  async loadProfileExtById(userId?: string, _requestTimeoutMs?: number, groupId?: string | null, location?: LocationCoordinates): Promise<ProfileExtByIdQueryResponse> {
    const [, response] = await Promise.all([
      this.waitForRouteDelay(WorkspaceLocalUsersService.USER_PROFILE_EXT_ROUTE),
      this.readProfileExtById(userId, groupId, location)
    ]);
    return response;
  }

  private async readProfileExtById(userId?: string, groupId?: string | null, location?: LocationCoordinates): Promise<ProfileExtByIdQueryResponse> {
    await this.usersRepository.whenReady();
    const requested = this.usersRepository.queryUserById(userId ?? '');
    const accountId = requested?.accountUserId ?? userId ?? '';
    const account = this.usersRepository.queryUserById(accountId);
    if (!account) throw new Error('Account not found');
    if (location && !(await this.checkLocationEligibility(location)).eligible) {
      if (!account.locationCoordinates) {
        throw new Error(WorkspaceLocalUsersService.INELIGIBLE_REGION_MESSAGE);
      }
      // A failed pending sample does not prevent loading the last accepted profile.
      location = undefined;
    }
    const selected = await this.groups.resolveWorkspace(accountId,
      groupId === undefined ? account.activeWorkspaceGroupId ?? null : groupId, groupId === undefined);
    const resolvedId = selected.workspace?.groupId ?? null;
    if (location) {
      this.usersRepository.upsertUser({ ...account, locationCoordinates: location });
      if (selected.profile.id !== accountId) {
        const profile = this.usersRepository.queryUserById(selected.profile.id)!;
        this.usersRepository.upsertUser({ ...profile, locationCoordinates: location });
      }
      await this.usersRepository.flushToIndexedDb();
      if (selected.accountProfile) selected.accountProfile.locationCoordinates = location;
    }
    const response = await this.readUserById(selected.profile.id);
    const user = response.user;
    const result: ProfileExtByIdQueryResponse = {
      workspace: selected.workspace, accountProfile: selected.accountProfile,
      profileExt: user
        ? {
            profile: user,
            experienceEntries: LocalProfileExperiencesMapper.cloneEntries(
              this.profileExperiencesRepository.queryUserExperienceRecords(user.id)
            )
          }
        : null,
      filterCount: response.filterCount,
      counterOverrides: response.counterOverrides,
      gameSettings: response.gameSettings,
      filterPreferences: response.filterPreferences
    };
    if (!result.profileExt) throw new Error('Profile not found');
    if (groupId !== undefined || resolvedId !== (account.activeWorkspaceGroupId ?? null)) {
      await this.usersRepository.selectWorkspace(accountId, resolvedId);
    }
    return result;
  }

  async queryUserRealtimeLongPoll(
    userId: string,
    cursor?: string | null,
    _requestTimeoutMs?: number
  ): Promise<UserRealtimeLongPollResponseDto | null> {
    await this.waitForRouteDelay(WorkspaceLocalUsersService.USER_REALTIME_LONG_POLL_DELAY_KEY);
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return null;
    }
    const parsedCursor = this.parseRealtimeCursor(cursor);
    if (parsedCursor === null) {
      this.resetLocalRealtimeCursor(normalizedUserId);
    }
    let state = this.getPrimedLocalRealtimeState(normalizedUserId);
    if (!state) {
      return null;
    }
    const currentUser = this.usersRepository.queryUserById(normalizedUserId);
    if (currentUser) {
      state = LocalUserRealtimeSnapshotBuilder.rebaseState(
        state,
        WorkspaceUsersMapper.toDto(currentUser)
      );
      this.realtimeStateByUserId[normalizedUserId] = state;
    }
    const previousCursor = state.cursor;
    const nextCursor = this.resolveRealtimeCursor(normalizedUserId, parsedCursor);
    const advanced = nextCursor > previousCursor;
    if (advanced) {
      state = LocalUserRealtimeSnapshotBuilder.advanceState(state, nextCursor);
      this.realtimeStateByUserId[normalizedUserId] = state;
    }
    const snapshot = LocalUserRealtimeSnapshotBuilder.snapshotForState(state, {
      suppressImpressionChangeFlags: !advanced
    });
    if (currentUser) {
      snapshot.counters = {
        ...snapshot.counters,
        ...this.buildInitialMenuCounterOverrides(WorkspaceUsersMapper.toDto(currentUser))
      };
    }
    snapshot.contentModeration = currentUser?.admin ? this.contentModeration.snapshot() : null;
    snapshot.following = currentUser?.following ? {
      ...currentUser.following,
      organizerIds: currentUser.following.organizerIds.filter(id => !this.usersRepository.isHiddenPeer(normalizedUserId, id))
    } : { organizerIds: [], eventCount: 0 };
    snapshot.feedCounters = currentUser?.feedCounters ?? { revision: 0, counts: {} };
    const payment = (await this.operatorRegistryRepository.read())?.configuration.payment;
    snapshot.paymentCardsAvailable = payment?.credentialConfigured === true
      && payment.availableProviders.some(provider => provider.id === payment.providerId);
    snapshot.paymentCurrencies = Object.keys(SEED_PAYMENT_EXCHANGE_RATES).sort(AppUtils.compareCodeUnits);
    snapshot.paymentExchangeRates = Object.fromEntries(Object.entries(SEED_PAYMENT_EXCHANGE_RATES).map(([currency, rate]) => [currency, 1 / rate]));
    snapshot.paymentSummaryCurrency = globalThis.localStorage?.getItem(`myscoutee.summary-currency.${normalizedUserId}`) || 'EUR';
    const offlineTicketSnapshot = await this.assetTicketsRepository.queryTicketPage({
      userId: normalizedUserId,
      page: 0,
      pageSize: WorkspaceLocalUsersService.OFFLINE_TICKET_SNAPSHOT_PAGE_SIZE,
      order: 'upcoming'
    });
    const account = currentUser?.accountUserId ? this.usersRepository.queryUserById(currentUser.accountUserId) : null;
    return {
      ...snapshot,
      accountCounters: account
        ? this.buildInitialMenuCounterOverrides(WorkspaceUsersMapper.toDto(account))
        : null,
      locationCoordinates: currentUser ? WorkspaceUsersMapper.toDto(currentUser).locationCoordinates ?? null : undefined,
      offlineTicketSnapshot
    };
  }

  private primeLocalRealtimeState(user: UserDto): void {
    const normalizedUserId = user.id.trim();
    if (!normalizedUserId) {
      return;
    }
    this.realtimeStateByUserId[normalizedUserId] = LocalUserRealtimeSnapshotBuilder.buildInitialState(user);
  }

  private getPrimedLocalRealtimeState(userId: string): LocalUserRealtimeSnapshotState | null {
    return this.realtimeStateByUserId[userId] ?? null;
  }

  syncRealtimeNotificationCount(userId: string, count: number): void {
    const normalizedUserId = userId.trim();
    const state = this.realtimeStateByUserId[normalizedUserId];
    if (!normalizedUserId || !state) {
      return;
    }
    this.realtimeStateByUserId[normalizedUserId] =
      LocalUserRealtimeSnapshotBuilder.withNotificationCount(state, count);
  }

  private resetLocalRealtimeCursor(userId: string): void {
    const state = this.realtimeStateByUserId[userId];
    if (state) {
      this.realtimeStateByUserId[userId] = LocalUserRealtimeSnapshotBuilder.resetState(state);
    }
  }

  private parseRealtimeCursor(cursor: string | null | undefined): number | null {
    const normalized = cursor?.trim() ?? '';
    if (!normalized) {
      return null;
    }
    const parsed = Number.parseInt(normalized, 10);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      return null;
    }
    return Math.trunc(parsed);
  }

  private isDeletedAccountPastPurgeWindow(user: UserDto): boolean {
    const deletedAtMs = Date.parse(`${user.deletedAtIso ?? ''}`.trim());
    if (!Number.isFinite(deletedAtMs)) {
      return false;
    }
    return Date.now() - deletedAtMs > WorkspaceLocalUsersService.DELETED_ACCOUNT_PURGE_WINDOW_MS;
  }

  private resolveRealtimeCursor(userId: string, cursor: number | null): number {
    const now = Date.now();
    if (cursor === null) {
      this.realtimeCursorByUserId[userId] = 0;
      this.realtimeLastAdvanceAtByUserId[userId] = 0;
    }
    const storedCursor = this.realtimeCursorByUserId[userId] ?? 0;
    const currentCursor = cursor !== null
      ? Math.max(storedCursor, cursor)
      : storedCursor;
    this.realtimeCursorByUserId[userId] = currentCursor;

    const lastAdvanceAt = this.realtimeLastAdvanceAtByUserId[userId] ?? 0;
    const shouldAdvance = currentCursor <= 0
      || (now - lastAdvanceAt) >= WorkspaceLocalUsersService.USER_REALTIME_LONG_POLL_SIMULATION_STEP_MS;
    if (!shouldAdvance) {
      return currentCursor;
    }

    const nextCursor = currentCursor + 1;
    this.realtimeCursorByUserId[userId] = nextCursor;
    this.realtimeLastAdvanceAtByUserId[userId] = now;
    return nextCursor;
  }

  async loadPageFilterPreferences(userId: string, pageKey: 'event-explore'): Promise<EventExploreFilterPreferences> {
    const stored = this.usersRepository.queryUserFilterPreferences(userId)?.pageFilters?.[pageKey];
    return stored ? { ...stored } : { friendsOnly: false, openSpotsOnly: false, topic: '', mode: '' };
  }

  async savePageFilterPreferences(userId: string, pageKey: 'event-explore', filters: EventExploreFilterPreferences): Promise<void> {
    const stored = this.usersRepository.queryUserFilterPreferences(userId) ?? LocalUserFilterPreferencesMapper.toRecord(
      defaultUserGameFilterPreferences(this.usersRepository.queryUserById(userId)?.gender)
    );
    this.usersRepository.upsertUserFilterPreferences(userId, {
      ...stored, pageFilters: { ...stored.pageFilters, [pageKey]: { ...filters } }
    });
    await this.usersRepository.flushToIndexedDb();
  }

  async saveUserFilterPreferences(userId: string, preferences: UserGameFilterPreferencesDto): Promise<void> {
    this.usersRepository.upsertUserFilterPreferences(
      userId,
      LocalUserFilterPreferencesMapper.toRecord(preferences)
    );
    await this.usersRepository.flushToIndexedDb();
    await this.waitForRouteDelay(WorkspaceLocalUsersService.USER_FILTER_PREFERENCES_ROUTE);
  }

  async saveGameSettings(id: string, settings: UserGameSettings): Promise<void> {
    this.usersRepository.updateGameSettings(id, settings);
    await this.usersRepository.flushToIndexedDb();
    await this.waitForRouteDelay(WorkspaceLocalUsersService.USER_FILTER_PREFERENCES_ROUTE);
  }

  async saveInterfaceMode(id: string, interfaceMode: InterfaceMode): Promise<void> {
    await this.withRouteDelay(WorkspaceLocalUsersService.USER_BY_ID_ROUTE, async () => {
      this.usersRepository.updateInterfaceMode(id, interfaceMode);
      await this.usersRepository.flushToIndexedDb();
    });
  }

  async saveUserProfile(user: UserDto, _requestTimeoutMs?: number): Promise<UserDto | null> {
    return this.withRouteDelay(WorkspaceLocalUsersService.USER_BY_ID_ROUTE, async (): Promise<UserDto | null> => {
      if (!user?.id?.trim()) {
        return null;
      }
      await this.validateLocationForSave(user.locationCoordinates);
      const previous = this.usersRepository.queryUserById(user.id);
      const savedUser = this.upsertUser(this.validatedProfile(user, previous));
      await this.roleNotifications.memberJoined(previous, savedUser);
      this.clearRealtimeState(savedUser.id);
      await this.usersRepository.flushToIndexedDb();
      return savedUser;
    });
  }

  async patchUserActivityCounters(userId: string, patch: UserMenuCountersDto): Promise<UserDto | null> {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return null;
    }
    await this.usersRepository.whenReady();
    const currentRecord = this.usersRepository.queryUserById(normalizedUserId);
    if (!currentRecord) {
      return null;
    }
    const currentUser = WorkspaceUsersMapper.toDto(currentRecord);
    const savedUser = this.upsertUser({
      ...currentUser,
      activities: this.applyUserActivityCounterPatch(currentUser.activities, patch)
    });
    this.primeLocalRealtimeState(savedUser);
    await this.usersRepository.flushToIndexedDb();
    return savedUser;
  }

  async patchUserActivityCounterDeltas(userId: string, deltas: UserMenuCounterDeltasDto): Promise<UserDto | null> {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return null;
    }
    await this.usersRepository.whenReady();
    const currentRecord = this.usersRepository.queryUserById(normalizedUserId);
    if (!currentRecord) {
      return null;
    }
    const currentUser = WorkspaceUsersMapper.toDto(currentRecord);
    const savedUser = this.upsertUser({
      ...currentUser,
      activities: this.applyUserActivityCounterDeltas(currentUser.activities, deltas)
    });
    this.primeLocalRealtimeState(savedUser);
    await this.usersRepository.flushToIndexedDb();
    return savedUser;
  }

  async saveUserProfileExt(request: ProfileExtDto, _requestTimeoutMs?: number): Promise<UserDto | null> {
    const profile = request?.profile;
    if (!profile?.id?.trim()) {
      return null;
    }
    await this.usersRepository.whenReady();
    const existing = this.usersRepository.queryUserById(profile.id);
    await this.validateLocationForSave(profile.locationCoordinates);
    const savedUser = this.upsertUser(this.validatedProfile(profile, existing));
    await this.roleNotifications.memberJoined(existing, savedUser);
    if (!existing) this.integrationRepository.recordRegistration(savedUser.id, request.affiliateCode);
    this.profileExperiencesRepository.replaceUserExperienceRecords(
      savedUser.id,
      request.experienceEntries ?? []
    );
    this.clearRealtimeState(savedUser.id);
    await this.usersRepository.flushToIndexedDb();
    await this.waitForRouteDelay(WorkspaceLocalUsersService.USER_PROFILE_EXT_ROUTE);
    return savedUser;
  }

  async submitUserFeedback(
    request: UserFeedbackSubmitRequestDto,
    signal?: AbortSignal,
    _requestTimeoutMs?: number
  ): Promise<UserSubmitActionResponseDto> {
    await this.waitForRouteDelay(WorkspaceLocalUsersService.USER_FEEDBACK_ROUTE, signal);
    const author = this.usersRepository.queryUserById(request.userId ?? '');
    if (!author) return { submitted: false, message: 'Unable to send feedback.' };
    const id = `local-feedback:${crypto.randomUUID()}`;
    const created = await this.adminModerationRepository.insertFeedbackIfAbsent({
      id, userId: author.id, userName: author.name, userImageUrl: author.images?.[0] ?? null,
      category: request.category, subject: request.subject, details: request.details,
      createdDate: new Date().toISOString(), resolvedAtIso: null, resolvedByAdminUserId: null
    });
    if (!created) return { submitted: false, message: 'Unable to send feedback.' };
    await this.roleNotifications.publish('feedback-submitted', id);
    return {
      submitted: true,
      message: 'Feedback sent successfully. Thank you for helping improve MyScoutee.'
    };
  }

  async submitReportUser(
    request: UserReportUserSubmitRequestDto,
    signal?: AbortSignal,
    _requestTimeoutMs?: number
  ): Promise<UserSubmitActionResponseDto> {
    await this.waitForRouteDelay(WorkspaceLocalUsersService.USER_REPORT_USER_ROUTE, signal);
    const normalizedActiveUserId = `${request.userId ?? ''}`.trim();
    const normalizedTargetUserId = `${request.targetUserId ?? ''}`.trim();
    const normalizedEventId = `${request.eventId ?? ''}`.trim();
    const reporter = this.usersRepository.queryUserById(normalizedActiveUserId);
    const denied = { submitted: false, message: 'moderation.failed' };
    if (!reporter || !normalizedTargetUserId || normalizedActiveUserId === normalizedTargetUserId) return denied;
    const normalizedMemberEntryId = request.memberEntryId?.trim();
    const chatId = request.chatId?.trim() ?? '';
    const messageId = request.messageId?.trim() ?? '';
    const sourceType = request.sourceType?.trim();
    let memberEntryId: string | null = null;
    let normalizedTarget = request.handle.trim();
    if (sourceType === 'profile') {
      const target = this.usersRepository.queryUserById(normalizedTargetUserId);
      if (normalizedEventId || normalizedMemberEntryId || chatId || messageId || request.assetId
        || (request.sourceId && request.sourceId !== normalizedTargetUserId)
        || !target?.name?.trim() || target.deletedAtIso || !UserProfileState.isActivityRateVisibleProfile(target)
        || (target.workspaceGroupId && target.workspaceGroupId !== reporter.workspaceGroupId)
        || (target.profileStatus === 'friends only' && !UserProfileState.isFriendOfActiveUser(target.id, reporter.id))) {
        return denied;
      }
      normalizedTarget = target.name.trim();
      request = { ...request, sourceId: normalizedTargetUserId, sourceText: null };
    } else if (normalizedEventId) {
      const members = this.activityMembersService.peekMembersByOwner({
        ownerType: 'event',
        ownerId: normalizedEventId
      });
      const activeMember = members.find(member => member.userId === normalizedActiveUserId && member.status === 'accepted');
      const targetMember = members.find(member => member.userId === normalizedTargetUserId && member.status === 'accepted');
      const eventRecord = this.eventsRepository.queryEventRecordById(normalizedActiveUserId, normalizedEventId);
      const targetIsEventOrganizer = eventRecord?.status === 'A' && (
        eventRecord.creatorUserId === normalizedTargetUserId
        || (eventRecord.adminIds ?? []).includes(normalizedTargetUserId)
      );
      if ((!targetIsEventOrganizer && (!activeMember || !targetMember))
          || (normalizedMemberEntryId && normalizedMemberEntryId !== targetMember?.id)) {
        return { submitted: false, message: 'Reports can only be submitted for an event organizer or a member you shared an event with.' };
      }
      memberEntryId = targetMember?.id ?? null;
    } else if (sourceType !== 'chat' || normalizedMemberEntryId) {
      return denied;
    }
    if (chatId || sourceType === 'chat') {
      const evidence = this.supportSession.reportEvidence(normalizedActiveUserId, normalizedTargetUserId, chatId, messageId);
      if (!evidence) return denied;
      const { chat, message } = evidence;
      if (chat.channelType === 'contact') {
        if (normalizedEventId || !chat.memberIds.includes(this.usersRepository.accountId(normalizedActiveUserId))) return denied;
      } else if (!normalizedEventId || normalizedEventId !== (chat.eventId || chat.ownerId?.split(':')[0])) {
        return denied;
      }
      request = { ...request, sourceType: 'chat', sourceId: message.messageId, sourceText: message.bodyText };
    }
    const reportIdentity = [
      normalizedActiveUserId,
      normalizedTargetUserId,
      normalizedEventId,
      `${request.reason ?? ''}`.trim(),
      `${request.details ?? ''}`.trim(),
      `${request.sourceType ?? ''}`.trim().toLowerCase(),
      `${request.sourceId ?? ''}`.trim(),
      `${request.chatId ?? ''}`.trim(),
      `${request.messageId ?? ''}`.trim(),
      `${request.assetId ?? ''}`.trim()
    ].map(value => encodeURIComponent(value)).join(':');
    await this.adminModerationRepository.whenReady();
    const created = await this.adminModerationRepository.insertReportIfAbsent({
      id: `local-user-report:${reportIdentity}`,
      reporterUserId: normalizedActiveUserId,
      reporterName: reporter?.name ?? normalizedActiveUserId,
      reporterImageUrl: reporter?.images?.[0] ?? null,
      targetUserId: normalizedTargetUserId,
      handle: normalizedTarget || null,
      reason: `${request.reason ?? ''}`.trim(),
      details: `${request.details ?? ''}`.trim(),
      ...(normalizedEventId ? {
        eventId: normalizedEventId,
        eventTitle: request.eventTitle?.trim() || null,
        eventStartAtIso: request.eventStartAtIso?.trim() || null,
        memberEntryId
      } : {}),
      sourceType: `${request.sourceType ?? ''}`.trim() || null,
      sourceId: `${request.sourceId ?? ''}`.trim() || null,
      sourceText: `${request.sourceText ?? ''}`.trim() || null,
      chatId: `${request.chatId ?? ''}`.trim() || null,
      messageId: `${request.messageId ?? ''}`.trim() || null,
      assetId: `${request.assetId ?? ''}`.trim() || null,
      assetType: `${request.assetType ?? ''}`.trim() || null,
      chatTitle: null,
      chatMessages: [],
      createdDate: new Date().toISOString(),
      warnedAtIso: null,
      warnedByAdminUserId: null,
      resolvedAtIso: null,
      resolvedByAdminUserId: null
    });
    if (created) await this.roleNotifications.publish('report-submitted', `local-user-report:${reportIdentity}`);
    return {
      submitted: true,
      message: created
        ? `Report submitted successfully for ${normalizedTarget || 'the selected user'}. Our moderation team will review it.`
        : 'Report already submitted.'
    };
  }

  async deleteUser(
    request: UserDeleteRequestDto,
    signal?: AbortSignal,
    _requestTimeoutMs?: number
  ): Promise<UserSubmitActionResponseDto> {
    return this.withRouteDelay(WorkspaceLocalUsersService.USER_BY_ID_ROUTE, async (): Promise<UserSubmitActionResponseDto> => {
      const normalizedUserId = request.userId.trim();
      const user = this.usersRepository.queryUserById(normalizedUserId);
      if (user) {
        const previousProfileStatus = user.profileStatus === 'deleted'
          ? (user.previousProfileStatus ?? 'public')
          : user.profileStatus;
        this.upsertUser(WorkspaceUsersMapper.toDto({
          ...user,
          profileStatus: 'deleted',
          previousProfileStatus,
          deletedAtIso: new Date().toISOString()
        }));
        this.clearRealtimeState(normalizedUserId);
      }
      return {
        submitted: true,
        message: null
      };
    }, signal);
  }

  private validatedProfile(user: UserDto, stored: UserDto | null | undefined): UserDto {
    const birthday = user.birthday;
    if ((stored?.admin || stored?.operator) && (birthday == null || birthday === '')) {
      return { ...user, birthday: stored.birthday, age: stored.age };
    }
    const age = typeof birthday === 'string' && birthday === birthday.trim() && !birthday.startsWith('0000-')
      && UiDateUtils.isIsoDate(birthday) ? UiDateUtils.ageFromIsoDate(birthday, 0) : 0;
    if (age < 18) throw new Error('Invalid birthday or age below 18.');
    return { ...user, age };
  }

  private upsertUser(user: UserDto): UserDto {
    const normalizedUser = WorkspaceUsersMapper.toRecord(user);
    if (!normalizedUser.partitionKey && !this.usersRepository.queryUserById(normalizedUser.accountUserId ?? user.id)?.partitionKey) {
      const partition = this.countryPartitionsRepository.randomPartition();
      normalizedUser.partitionKey = partition.partitionKey;
      normalizedUser.city ||= partition.city;
      normalizedUser.locationCoordinates ??= partition.locationCoordinates;
    }
    const savedUser = this.usersRepository.upsertUser(normalizedUser);
    return WorkspaceUsersMapper.toDto(savedUser);
  }

  private applyUserActivityCounterPatch(
    current: UserDto['activities'],
    patch: UserMenuCountersDto
  ): UserDto['activities'] {
    const next = { ...current, menuCounters: { ...(patch.menuCounters ?? current.menuCounters) } } as UserDto['activities'] & Record<string, unknown>;
    const scalarKeys = [
      'game',
      'chats',
      'invitations',
      'events',
      'hosting',
      'cars',
      'accommodation',
      'supplies',
      'tickets',
      'contacts',
      'feedback',
      'notifications',
      'paymentRefundsPending',
      'contactRequestsPending',
      'adminJobs',
      'adminMetrics'
    ];
    const scalarPatch = patch as Record<string, unknown>;
    for (const key of scalarKeys) {
      if (!Object.prototype.hasOwnProperty.call(scalarPatch, key) || !Number.isFinite(scalarPatch[key])) {
        continue;
      }
      next[key] = this.normalizeUserCounter(scalarPatch[key]);
    }
    if (patch.chat) {
      next.chat = this.applyUserChatCounterPatch(current.chat, patch.chat);
    }
    if (patch.event) {
      next.event = this.applyUserEventCounterPatch(current.event, patch.event);
    }
    if (patch.asset) {
      next.asset = this.applyUserAssetCounterPatch(current.asset, patch.asset);
    }
    if (patch.feedbackCounts) {
      next.feedbackCounts = this.applyUserFeedbackCounterPatch(current.feedbackCounts, patch.feedbackCounts);
    }
    return next;
  }

  private applyUserActivityCounterDeltas(
    current: UserDto['activities'],
    deltas: UserMenuCounterDeltasDto
  ): UserDto['activities'] {
    const next = { ...current } as UserDto['activities'] & Record<string, unknown>;
    const scalarKeys = [
      'game',
      'chats',
      'invitations',
      'events',
      'hosting',
      'cars',
      'accommodation',
      'supplies',
      'tickets',
      'contacts',
      'feedback',
      'notifications',
      'paymentRefundsPending',
      'contactRequestsPending',
      'adminJobs',
      'adminMetrics'
    ];
    const deltaRecord = deltas as Record<string, unknown>;
    for (const key of scalarKeys) {
      if (!Object.prototype.hasOwnProperty.call(deltaRecord, key) || !Number.isFinite(deltaRecord[key])) {
        continue;
      }
      next[key] = this.normalizeUserCounter(this.normalizeUserCounter(next[key]) + Number(deltaRecord[key]));
    }
    if (deltas.chat) {
      next.chat = this.applyUserChatCounterDeltas(current.chat, deltas.chat);
    }
    if (deltas.event) {
      next.event = this.applyUserEventCounterDeltas(current.event, deltas.event);
    }
    if (deltas.asset) {
      next.asset = this.applyUserAssetCounterDeltas(current.asset, deltas.asset);
    }
    if (deltas.feedbackCounts) {
      next.feedbackCounts = this.applyUserFeedbackCounterDeltas(current.feedbackCounts, deltas.feedbackCounts);
    }
    return next;
  }

  private applyUserChatCounterPatch(
    current: UserDto['activities']['chat'],
    patch: UserChatCountersDto
  ): UserChatCountersDto {
    return this.applyNestedCounterPatch(
      current,
      patch,
      ['all', 'event', 'subEvent', 'group', 'service', 'appSupport', 'contacts', 'groupSupport', 'campaign', 'cases']
    );
  }

  private applyUserChatCounterDeltas(
    current: UserDto['activities']['chat'],
    deltas: UserChatCounterDeltasDto
  ): UserChatCountersDto {
    return this.applyNestedCounterDeltas(
      current,
      deltas,
      ['all', 'event', 'subEvent', 'group', 'service', 'appSupport', 'contacts', 'groupSupport', 'campaign', 'cases']
    );
  }

  private applyUserEventCounterPatch(
    current: UserDto['activities']['event'],
    patch: UserEventCountersDto
  ): UserEventCountersDto {
    return this.applyNestedCounterPatch(
      current,
      patch,
      ['all', 'active', 'pending', 'invitations', 'hosting', 'drafts', 'watchlist', 'trash']
    );
  }

  private applyUserEventCounterDeltas(
    current: UserDto['activities']['event'],
    deltas: UserEventCounterDeltasDto
  ): UserEventCountersDto {
    return this.applyNestedCounterDeltas(
      current,
      deltas,
      ['all', 'active', 'pending', 'invitations', 'hosting', 'drafts', 'watchlist', 'trash']
    );
  }

  private applyUserAssetCounterPatch(
    current: UserDto['activities']['asset'],
    patch: UserAssetCountersDto
  ): UserAssetCountersDto {
    return this.applyNestedCounterPatch(
      current,
      patch,
      ['cars', 'accommodation', 'supplies', 'tickets', 'carsPending', 'accommodationPending', 'suppliesPending']
    );
  }

  private applyUserAssetCounterDeltas(
    current: UserDto['activities']['asset'],
    deltas: UserAssetCounterDeltasDto
  ): UserAssetCountersDto {
    return this.applyNestedCounterDeltas(
      current,
      deltas,
      ['cars', 'accommodation', 'supplies', 'tickets', 'carsPending', 'accommodationPending', 'suppliesPending']
    );
  }

  private applyUserFeedbackCounterPatch(
    current: UserDto['activities']['feedbackCounts'],
    patch: UserFeedbackCountersDto
  ): UserFeedbackCountersDto {
    return this.applyNestedCounterPatch(
      current,
      patch,
      ['ownEvents', 'pending', 'feedbacked', 'removed']
    );
  }

  private applyUserFeedbackCounterDeltas(
    current: UserDto['activities']['feedbackCounts'],
    deltas: UserFeedbackCounterDeltasDto
  ): UserFeedbackCountersDto {
    return this.applyNestedCounterDeltas(
      current,
      deltas,
      ['ownEvents', 'pending', 'feedbacked', 'removed']
    );
  }

  private applyNestedCounterPatch<T extends object>(
    current: T | undefined,
    patch: T,
    keys: string[]
  ): T {
    const next = { ...(current ?? {}) } as Record<string, number>;
    const patchRecord = patch as Record<string, unknown>;
    const currentRecord = (current ?? {}) as Record<string, unknown>;
    for (const key of keys) {
      next[key] = Object.prototype.hasOwnProperty.call(patchRecord, key) && Number.isFinite(patchRecord[key])
        ? this.normalizeUserCounter(patchRecord[key])
        : this.normalizeUserCounter(currentRecord[key]);
    }
    return next as T;
  }

  private applyNestedCounterDeltas<T extends object>(
    current: T | undefined,
    deltas: Partial<Record<keyof T, number>>,
    keys: string[]
  ): T {
    const next = { ...(current ?? {}) } as Record<string, number>;
    const deltaRecord = deltas as Record<string, unknown>;
    for (const key of keys) {
      if (!Object.prototype.hasOwnProperty.call(deltaRecord, key) || !Number.isFinite(deltaRecord[key])) {
        next[key] = this.normalizeUserCounter(next[key]);
        continue;
      }
      next[key] = this.normalizeUserCounter(this.normalizeUserCounter(next[key]) + Number(deltaRecord[key]));
    }
    return next as T;
  }

  private normalizeUserCounter(value: unknown): number {
    const count = Number(value);
    return Number.isFinite(count) ? Math.max(0, Math.trunc(count)) : 0;
  }

  private buildInitialMenuCounterOverrides(user: UserDto): UserMenuCountersDto {
    const normalizeCounter = (value: unknown): number => {
      const count = Number(value);
      return Number.isFinite(count) ? Math.max(0, Math.trunc(count)) : 0;
    };

    const activities = user.activities;
    const profile = this.usersRepository.queryUserById(user.id);
    const accountId = profile?.accountUserId;
    const account = accountId ? this.usersRepository.queryUserById(accountId) : null;
    const notificationActivities = accountId ? account?.activities : activities;
    const events = normalizeCounter(activities?.events);
    const invitations = normalizeCounter(activities?.invitations);
    const hosting = normalizeCounter(activities?.hosting);
    const feedback = normalizeCounter(activities?.feedback);
    const cars = normalizeCounter(notificationActivities?.cars);
    const accommodation = normalizeCounter(notificationActivities?.accommodation);
    const supplies = normalizeCounter(notificationActivities?.supplies);
    const tickets = normalizeCounter(notificationActivities?.tickets);
    const chat = activities?.chat;
    const event = activities?.event;
    const asset = notificationActivities?.asset;
    const feedbackCounts = activities?.feedbackCounts;
    const game = normalizeCounter(activities?.game);
    const chats = normalizeCounter(activities?.chats);
    const paymentRefundsPending = normalizeCounter(activities?.paymentRefundsPending);
    const contactRequestsPending = normalizeCounter(notificationActivities?.contactRequestsPending);
    const eventTotal = normalizeCounter(event?.all ?? events + invitations + hosting);
    const menuCounters = { ...account?.menuCounters, ...profile?.menuCounters };
    const feed = Object.values(profile?.feedCounters?.counts ?? {}).reduce<number>((sum, count) => sum + normalizeCounter(count), 0);
    const assets = cars + accommodation + supplies;
    const followed = normalizeCounter(profile?.following?.eventCount);
    const datingAdvanced = eventTotal + assets + tickets + paymentRefundsPending
      + normalizeCounter(menuCounters['groups_hosting']) + normalizeCounter(menuCounters['groups_participation'])
      + followed + feed
      + (feedbackCounts ? normalizeCounter(feedbackCounts.pending) + normalizeCounter(feedbackCounts.ownEvents) : feedback);

    return {
      game,
      chats,
      invitations,
      events,
      hosting,
      cars,
      accommodation,
      supplies,
      tickets,
      contacts: normalizeCounter(notificationActivities?.contacts),
      feedback,
      notifications: normalizeCounter(notificationActivities?.notifications),
      menuCounters: { ...menuCounters, feed, followed, datingAdvanced: Math.min(2147483647, datingAdvanced) },
      paymentRefundsPending,
      contactRequestsPending,
      blockedCount: (account ?? profile)?.blockedUserIds?.length ?? 0,
      chat: {
        all: normalizeCounter(chat?.all ?? activities?.chats),
        event: normalizeCounter(chat?.event),
        subEvent: normalizeCounter(chat?.subEvent),
        group: normalizeCounter(chat?.group),
        service: normalizeCounter(chat?.service),
        appSupport: normalizeCounter(chat?.appSupport),
        contacts: normalizeCounter(chat?.contacts),
        campaign: normalizeCounter(chat?.campaign),
        cases: normalizeCounter(chat?.cases),
        groupSupport: normalizeCounter(chat?.groupSupport)
      },
      event: {
        all: eventTotal,
        active: normalizeCounter(event?.active ?? events),
        pending: normalizeCounter(event?.pending),
        invitations: normalizeCounter(event?.invitations ?? invitations),
        hosting: normalizeCounter(event?.hosting ?? hosting),
        drafts: normalizeCounter(event?.drafts),
        watchlist: normalizeCounter(event?.watchlist),
        trash: normalizeCounter(event?.trash)
      },
      asset: {
        all: assets,
        cars: normalizeCounter(asset?.cars ?? cars),
        accommodation: normalizeCounter(asset?.accommodation ?? accommodation),
        supplies: normalizeCounter(asset?.supplies ?? supplies),
        tickets: normalizeCounter(asset?.tickets ?? tickets),
        carsPending: normalizeCounter(asset?.carsPending),
        accommodationPending: normalizeCounter(asset?.accommodationPending),
        suppliesPending: normalizeCounter(asset?.suppliesPending)
      },
      feedbackCounts: {
        ownEvents: normalizeCounter(feedbackCounts?.ownEvents),
        pending: normalizeCounter(feedbackCounts?.pending ?? feedback),
        feedbacked: normalizeCounter(feedbackCounts?.feedbacked),
        removed: normalizeCounter(feedbackCounts?.removed)
      },
      adminJobs: normalizeCounter(activities?.adminJobs),
      adminMetrics: normalizeCounter(activities?.adminMetrics)
    };
  }

  private withActivityCounts(
    user: UserDto,
    counters: ReturnType<WorkspaceLocalUsersService['buildInitialMenuCounterOverrides']> | null
  ): UserDto {
    if (!counters) {
      return user;
    }
    return {
      ...user,
      activities: {
        ...user.activities,
        game: counters.game ?? user.activities.game,
        chats: counters.chats ?? user.activities.chats,
        invitations: counters.invitations ?? user.activities.invitations,
        events: counters.events ?? user.activities.events,
        hosting: counters.hosting ?? user.activities.hosting,
        cars: counters.cars ?? user.activities.cars,
        accommodation: counters.accommodation ?? user.activities.accommodation,
        supplies: counters.supplies ?? user.activities.supplies,
        tickets: counters.tickets ?? user.activities.tickets,
        contacts: counters.contacts ?? user.activities.contacts,
        feedback: counters.feedback ?? user.activities.feedback,
        notifications: counters.notifications ?? user.activities.notifications,
        menuCounters: { ...(counters.menuCounters ?? user.activities.menuCounters) },
        paymentRefundsPending: counters.paymentRefundsPending ?? user.activities.paymentRefundsPending,
        contactRequestsPending: counters.contactRequestsPending ?? user.activities.contactRequestsPending,
        blockedCount: counters.blockedCount ?? user.activities.blockedCount,
        chat: counters.chat ?? user.activities.chat,
        event: counters.event ?? user.activities.event,
        asset: counters.asset ?? user.activities.asset,
        feedbackCounts: counters.feedbackCounts ?? user.activities.feedbackCounts,
        adminJobs: counters.adminJobs ?? user.activities.adminJobs,
        adminMetrics: counters.adminMetrics ?? user.activities.adminMetrics
      }
    };
  }

  private clearRealtimeState(userId: string): void {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return;
    }
    delete this.realtimeStateByUserId[normalizedUserId];
    delete this.realtimeCursorByUserId[normalizedUserId];
    delete this.realtimeLastAdvanceAtByUserId[normalizedUserId];
  }
}
