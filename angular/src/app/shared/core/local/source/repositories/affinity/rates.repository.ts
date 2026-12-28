import { BaseUserRatesMapper } from '../../../../base/mappers/affinity/rate.mapper';
import { AppUtils } from '@fssrepository/myscoutee-base/app/shared/core/base/app-utils';
import { UiDateUtils } from '@fssrepository/myscoutee-components';
import { validRatingSnapshot, type RatingDomain } from '../../../../contracts/affinity/rating-snapshot';
import { WorkspaceNotificationsRepository } from '../notifications/workspace-notifications.repository';
import { CAMPAIGNS_TABLE_NAME } from "../../entity/campaigns/campaign.entity";
import { aggregateCampaignRatings } from '../../../../base/campaign-rate-aggregation';
import type {
  ActivityRateRecordQuery,
  UserRateRecord,
  UserRatesRecordCollection
} from '../../entity/affinity/rate.entity';
import { USER_RATES_TABLE_NAME } from '../../entity/affinity/rate.entity';
import { USERS_TABLE_NAME, personalBlockBetween } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/accounts/user.entity';
import { Injectable, inject } from '@angular/core';

import { UserProfileState } from '../../../../common/user-profile-state';
import type { ActivityRateDTO } from '../../../../contracts/common/activity.interface';
import type { UserDto } from '../../../../contracts/accounts/workspace-user.interface';
import type { UserGameMode, UserRatesSyncResult } from '../../../../contracts/common/activity.interface';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import { RateOutboxRepository } from '../../../../base/repositories/affinity/rate-outbox.repository';
import { compareActivityRateItems } from '../../../../base/activity-rate-order';
import { ACTIVITY_MEMBERS_TABLE_NAME } from '../../entity/common/activity.entity';
import { LocalUserRatesMapper } from '../../mappers/affinity/rate.mapper';

@Injectable({
  providedIn: 'root'
})
export class LocalRatesRepository {
  private readonly memoryDb = inject(WorkspaceLocalMemoryDb);
  private readonly notifications = inject(WorkspaceNotificationsRepository);
  private readonly rateOutboxRepository = inject(RateOutboxRepository);

  queryRatedGameCardUserIds(raterUserId: string, mode: UserGameMode = 'single'): string[] {
    const normalizedRaterId = raterUserId.trim();
    if (!normalizedRaterId) {
      return [];
    }
    const state = this.memoryDb.read();
    const ratesTable = state[USER_RATES_TABLE_NAME];

    const ratedUserIds = new Set<string>();

    for (const id of ratesTable.ids) {
      const record = ratesTable.byId[id];
      if (!record) {
        continue;
      }
      if (record.ownerUserId?.trim() !== normalizedRaterId) {
        continue;
      }
      const item = LocalUserRatesMapper.toDto(record);
      if (!item || (item.direction !== 'met' && item.scoreGiven <= 0)) {
        continue;
      }
      if (mode === 'single' && item.mode !== 'individual') {
        continue;
      }
      if (mode !== 'single' && item.mode !== 'pair') {
        continue;
      }
      ratedUserIds.add(item.userId.trim());
      if (item.secondaryUserId?.trim()) {
        ratedUserIds.add(item.secondaryUserId.trim());
      }
    }

    for (const userId of this.queryPendingRatedGameCardUserIds(normalizedRaterId, mode)) {
      ratedUserIds.add(userId);
    }

    return Array.from(ratedUserIds)
      .filter(id => id.length > 0);
  }

  queryRatedGameCardPairKeys(ownerUserId: string): string[] {
    const normalizedOwnerUserId = ownerUserId.trim();
    if (!normalizedOwnerUserId) {
      return [];
    }
    const pairKeys = new Set(this.queryPendingRatedGameCardPairKeys(normalizedOwnerUserId));
    const ratesTable = this.memoryDb.read()[USER_RATES_TABLE_NAME];
    for (const id of ratesTable.ids) {
      const record = ratesTable.byId[id];
      if (!record) {
        continue;
      }
      if (record.ownerUserId?.trim() !== normalizedOwnerUserId) {
        continue;
      }
      const item = LocalUserRatesMapper.toDto(record);
      if (!item || item.mode !== 'pair' || (item.direction !== 'met' && item.scoreGiven <= 0)) {
        continue;
      }
      const pairKey = this.sortedPairKey(item.userId, item.secondaryUserId ?? '');
      if (pairKey) {
        pairKeys.add(pairKey);
      }
    }
    return [...pairKeys];
  }

  private queryPendingRatedGameCardUserIds(raterUserId: string, mode: UserGameMode = 'single'): string[] {
    return BaseUserRatesMapper.pendingRatedGameCardUserIds(this.rateOutboxRepository.queryPendingUserRateRecords(), raterUserId, mode);
  }

  private queryPendingRatedGameCardPairKeys(ownerUserId: string): string[] {
    const normalizedOwnerUserId = ownerUserId.trim();
    if (!normalizedOwnerUserId) {
      return [];
    }
    const pairKeys = new Set<string>();
    for (const record of this.rateOutboxRepository.queryPendingUserRateRecords()) {
      if (record.ownerUserId?.trim() !== normalizedOwnerUserId) {
        continue;
      }
      const item = LocalUserRatesMapper.toDto(record);
      if (!this.shouldExcludePendingItemFromHome(item) || item.mode !== 'pair') {
        continue;
      }
      const pairKey = this.sortedPairKey(item.userId, item.secondaryUserId ?? '');
      if (pairKey) {
        pairKeys.add(pairKey);
      }
    }
    return [...pairKeys];
  }

  private shouldExcludePendingItemFromHome(item: ActivityRateDTO | null): item is ActivityRateDTO {
    if (!item) {
      return false;
    }
    if (item.direction === 'met') {
      return true;
    }
    return Number.isFinite(item.scoreGiven) && item.scoreGiven > 0;
  }

  private sortedPairKey(leftUserId: string, rightUserId: string): string | null {
    const normalizedLeftUserId = leftUserId.trim();
    const normalizedRightUserId = rightUserId.trim();
    if (!normalizedLeftUserId || !normalizedRightUserId || normalizedLeftUserId === normalizedRightUserId) {
      return null;
    }
    return [normalizedLeftUserId, normalizedRightUserId]
      .sort((left, right) => left.localeCompare(right))
      .join(':');
  }

  queryActivityRateItemsByUserId(userId: string): ActivityRateDTO[] {
    return this.buildRateItemsByUserId(userId);
  }

  peekRateItemsByUserId(userId: string, campaignId?: string | null): ActivityRateDTO[] {
    return this.buildRateItemsByUserId(userId, campaignId);
  }

  async queryRateItemsByUserId(userId: string): Promise<ActivityRateDTO[]> {
    return this.buildRateItemsByUserId(userId);
  }

  async queryActivityRateItemsPage(query: ActivityRateRecordQuery): Promise<{ items: ActivityRateDTO[]; total: number; nextCursor?: string | null }> {
    const normalizedOwnerUserId = query.ownerUserId.trim();
    if (!normalizedOwnerUserId) {
      return {
        items: [],
        total: 0,
        nextCursor: null
      };
    }
    const mode = query.mode === 'pair' ? 'pair' : 'individual';
    const filtered = this.buildRateItemsByUserId(normalizedOwnerUserId, query.campaignId)
      .filter(item => item.mode === mode)
      .filter(item => item.direction === query.displayDirection)
      .filter(item => this.matchesDynamicRateRange(item, query))
      .filter(item => this.matchesDynamicSocialFilter(item, query.socialBadgeEnabled === true))
      .sort((left, right) => this.compareDynamicRateItems(left, right, query));
    const cursorId = this.resolveDynamicRateCursorId(query.cursor);
    const limit = Math.max(1, Math.trunc(Number(query.limit) || 50));
    const startIndex = cursorId
      ? Math.max(0, filtered.findIndex(item => item.id === cursorId) + 1)
      : 0;
    const items = filtered
      .slice(startIndex, startIndex + limit)
      .map(item => ({ ...item }));

    return {
      items,
      total: filtered.length,
      nextCursor: filtered.length > startIndex + items.length && items.length > 0
        ? items[items.length - 1]?.id ?? null
        : null
    };
  }

  private buildRateItemsByUserId(userId: string, campaignId?: string | null): ActivityRateDTO[] {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return [];
    }
    const ratesTable = this.memoryDb.read()[USER_RATES_TABLE_NAME];
    const recordsById = new Map<string, UserRateRecord>();
    const usersById = this.usersById();
    const indexedIds = ratesTable.idsByRelevantUserId[normalizedUserId] ?? [];
    for (const id of indexedIds) {
      const record = ratesTable.byId[id];
      if (record) {
        recordsById.set(record.id, record);
      }
    }
    for (const record of this.rateOutboxRepository.queryPendingUserRateRecords()) {
      recordsById.set(record.id, record);
    }
    const summaries = campaignId ? [] : ratesTable.campaignProjection?.[normalizedUserId] ?? [];
    const people = new Set(summaries.map(row => row.fromUserId === normalizedUserId ? row.toUserId : row.fromUserId));
    const source = [...recordsById.values()].filter(record => campaignId ? record.campaignId === campaignId
      : !record.campaignId && !(record.mode === 'single' && people.has(record.fromUserId === normalizedUserId ? record.toUserId : record.fromUserId)));
    const state = this.memoryDb.read();
    const workspaceId = state.users.byId[normalizedUserId]?.workspaceGroupId;
    const groupType = workspaceId ? state.communityGroups.byId[workspaceId]?.groupType : 'dating';
    const items: ActivityRateDTO[] = [...source, ...summaries]
      .filter((record): record is UserRateRecord => Boolean(record))
      .flatMap(record => this.buildDynamicRateItemsForUser(record, normalizedUserId).map(item => ({ ...item,
        ratingDomain: item.ratingSnapshot?.profileType === 'dating-pair' ? 'dating-pair' : record.ratingDomain ?? (record.campaignId ? 'campaign' : (groupType === 'work' ? 'work' : groupType === 'community' ? 'service-interest' : record.mode === 'pair' ? 'dating-pair' : 'dating')) as RatingDomain })))
      .map(item => people.has(item.userId) && item.mode === 'individual' ? { ...item, id: `game-card:${normalizedUserId}:${item.userId}` } : item)
      .filter(item => this.activityRateItemUsersAreVisible(item, normalizedUserId, usersById));
    return (campaignId ? aggregateCampaignRatings(items, normalizedUserId, campaignId) : items)
      .sort((left, right) => UiDateUtils.toSortableDate(right.happenedAt) - UiDateUtils.toSortableDate(left.happenedAt));
  }

  private activityRateItemUsersAreVisible(
    item: ActivityRateDTO,
    ownerUserId: string,
    usersById: ReadonlyMap<string, UserDto>
  ): boolean {
    const normalizedOwnerUserId = ownerUserId.trim();
    const displayedUserIds = [
      item.userId?.trim() ?? '',
      item.secondaryUserId?.trim() ?? '',
      item.bridgeUserId?.trim() ?? ''
    ].filter((userId, index, ids) =>
      userId.length > 0
      && userId !== normalizedOwnerUserId
      && ids.indexOf(userId) === index
    );
    const viewer = usersById.get(normalizedOwnerUserId);
    const first = usersById.get(item.userId);
    const second = usersById.get(item.secondaryUserId || item.bridgeUserId || '');
    if (first && second && personalBlockBetween(first, second)) return false;
    return displayedUserIds.every(userId => {
      const peer = usersById.get(userId);
      return !!peer && (!viewer || !personalBlockBetween(viewer, peer))
        && UserProfileState.isActivityRateVisibleProfile(peer);
    });
  }

  private usersById(): Map<string, UserDto> {
    const usersTable = this.memoryDb.read()[USERS_TABLE_NAME];
    return new Map(usersTable.ids
      .map(id => usersTable.byId[id])
      .filter((user): user is UserDto => Boolean(user?.id?.trim()))
      .map(user => [user.id, user] as const));
  }

  private buildDynamicRateItemsForUser(record: UserRateRecord, normalizedUserId: string): ActivityRateDTO[] {
    if (record.mode === 'pair') {
      return this.buildDynamicPairRateItemsForUser(record, normalizedUserId);
    }

    return this.buildDynamicSingleRateItemsForUser(record, normalizedUserId);
  }

  private buildDynamicSingleRateItemsForUser(record: UserRateRecord, normalizedUserId: string): ActivityRateDTO[] {
    const ownerUserId = record.ownerUserId?.trim() ?? '';
    if (!ownerUserId) {
      return [];
    }

    const relatedUserId = this.resolveSingleRelatedUserId(record, ownerUserId);
    if (!relatedUserId || relatedUserId === ownerUserId) {
      return [];
    }

    const scoreGiven = this.dynamicScoreGiven(record);
    const scoreReceived = this.dynamicScoreReceived(record);
    const happenedAt = record.happenedAtIso?.trim() || record.updatedAtIso;
    const socialContext = this.resolveStoredSingleSocialContext(record);

    if (ownerUserId === normalizedUserId) {
      const direction = this.deriveOwnerSingleDirection(record, scoreGiven, scoreReceived);
      if (!direction) {
        return [];
      }
      if (direction === 'met' && !this.isFinishedMetActivity(happenedAt)) {
        return [];
      }
      return [{
        id: record.displayId?.trim() || record.id,
        campaignId: record.campaignId ?? null,
        ratingSnapshot: record.ratingSnapshots?.[normalizedUserId] ?? (record.ownerUserId === normalizedUserId ? record.ratingSnapshot : undefined),
        userId: relatedUserId,
        mode: 'individual',
        direction,
        ...(socialContext ? { socialContext } : {}),
        bridgeUserId: record.bridgeUserId,
        bridgeCount: record.bridgeCount,
        scoreGiven,
        scoreReceived,
        eventName: record.eventName?.trim() || (direction === 'met' ? 'Met' : 'Rate'),
        happenedAt,
        distanceMetersExact: this.dynamicDistanceMetersExact(record),
        met: record.met === true
      }];
    }

    if (record.fromUserId.trim() !== normalizedUserId && record.toUserId.trim() !== normalizedUserId) {
      return [];
    }

    const isMetBucket = record.met === true
      && ((scoreGiven <= 0 && scoreReceived <= 0) || (scoreGiven > 0 && scoreReceived > 0));
    const participantDirection: ActivityRateDTO['direction'] = isMetBucket ? 'met'
      : scoreReceived > 0 ? (scoreGiven > 0 ? 'mutual' : 'given') : 'received';
    if (participantDirection === 'met' && !this.isFinishedMetActivity(happenedAt)) {
      return [];
    }

    const incomingScore = scoreGiven > 0 ? scoreGiven : scoreReceived;
    if (incomingScore <= 0 && participantDirection !== 'met') {
      return [];
    }
    return [{
      id: record.displayId?.trim() || record.id,
        campaignId: record.campaignId ?? null,
      ratingSnapshot: record.ratingSnapshots?.[normalizedUserId] ?? (record.ownerUserId === normalizedUserId ? record.ratingSnapshot : undefined),
      userId: ownerUserId,
      mode: 'individual',
      direction: participantDirection,
      ...(socialContext ? { socialContext } : {}),
      bridgeUserId: record.bridgeUserId,
      bridgeCount: record.bridgeCount,
      scoreGiven: scoreReceived,
      scoreReceived: scoreGiven,
      eventName: record.eventName?.trim() || (participantDirection === 'met' ? 'Met' : 'Rate'),
      happenedAt,
      distanceMetersExact: this.dynamicDistanceMetersExact(record),
      met: record.met === true
    }];
  }

  private buildDynamicPairRateItemsForUser(record: UserRateRecord, normalizedUserId: string): ActivityRateDTO[] {
    const ownerUserId = record.ownerUserId?.trim() ?? '';
    const pairUserIds = this.resolvePairUserIdsFromRecord(record);
    if (!pairUserIds) return [];
    if (record.aggregated) {
      if (!pairUserIds.includes(normalizedUserId) || record.ratedUserIds?.includes(normalizedUserId)) return [];
      const other = pairUserIds[0] === normalizedUserId ? pairUserIds[1] : pairUserIds[0];
      return [{
        id: `pair-received:${normalizedUserId}:${other}`, userId: other, mode: 'pair', direction: 'received',
        ratingSnapshot: record.ratingSnapshot, scoreGiven: 0, scoreReceived: record.scoreReceived ?? record.rate,
        socialContext: record.socialContext, bridgeUserId: record.bridgeUserId, bridgeCount: record.bridgeCount,
        eventName: 'Pair rate', happenedAt: record.happenedAtIso || record.createdAtIso,
        distanceMetersExact: record.distanceMetersExact
      }];
    }
    if (ownerUserId !== normalizedUserId || this.dynamicScoreGiven(record) <= 0) return [];
    const pairSocialContext = this.resolveStoredPairSocialContext(record)
      ?? this.resolveDynamicPairSocialContext(ownerUserId, pairUserIds[0], pairUserIds[1]);
    return [{
      id: record.displayId?.trim() || record.id,
      campaignId: record.campaignId ?? null,
      ratingSnapshot: record.ratingSnapshots?.[normalizedUserId] ?? record.ratingSnapshot,
      userId: pairUserIds[0],
      secondaryUserId: pairUserIds[1],
      mode: 'pair',
      direction: 'given',
      ...(pairSocialContext ? { socialContext: pairSocialContext } : {}),
      bridgeUserId: pairSocialContext ? ownerUserId : undefined,
      bridgeCount: pairSocialContext === 'separated-friends' ? 2 : undefined,
      scoreGiven: this.dynamicScoreGiven(record),
      scoreReceived: this.dynamicScoreReceived(record),
      eventName: record.eventName?.trim() || 'Pair rate',
      happenedAt: record.happenedAtIso?.trim() || record.updatedAtIso,
      distanceMetersExact: this.dynamicDistanceMetersExact(record)
    }];
  }

  private resolveSingleRelatedUserId(record: UserRateRecord, ownerUserId: string): string | null {
    const fromUserId = record.fromUserId.trim();
    const toUserId = record.toUserId.trim();
    if (!fromUserId || !toUserId || fromUserId === toUserId) {
      return null;
    }
    if (fromUserId === ownerUserId) {
      return toUserId;
    }
    if (toUserId === ownerUserId) {
      return fromUserId;
    }
    return toUserId;
  }

  private deriveOwnerSingleDirection(
    record: UserRateRecord,
    scoreGiven: number,
    scoreReceived: number
  ): ActivityRateDTO['direction'] | null {
    if (record.met === true
      && ((scoreGiven <= 0 && scoreReceived <= 0) || (scoreGiven > 0 && scoreReceived > 0))) {
      return 'met';
    }
    if (scoreGiven > 0 && scoreReceived > 0) {
      return 'mutual';
    }
    if (scoreGiven > 0) {
      return 'given';
    }
    if (scoreReceived > 0) {
      return 'received';
    }
    return null;
  }

  private resolvePairUserIdsFromRecord(record: UserRateRecord): [string, string] | null {
    const firstUserId = record.fromUserId.trim();
    const secondUserId = record.toUserId.trim();
    if (!firstUserId || !secondUserId || firstUserId === secondUserId) {
      return null;
    }
    return [firstUserId, secondUserId];
  }

  private resolveDynamicPairSocialContext(
    ownerUserId: string,
    firstUserId: string,
    secondUserId: string
  ): ActivityRateDTO['socialContext'] | null {
    const normalizedOwnerUserId = ownerUserId.trim();
    const normalizedFirstUserId = firstUserId.trim();
    const normalizedSecondUserId = secondUserId.trim();
    if (
      !normalizedOwnerUserId
      || !normalizedFirstUserId
      || !normalizedSecondUserId
      || normalizedFirstUserId === normalizedSecondUserId
      || normalizedOwnerUserId === normalizedFirstUserId
      || normalizedOwnerUserId === normalizedSecondUserId
    ) {
      return null;
    }

    const ownerMetFirst = this.didUsersMeetFromIndexedDb(normalizedOwnerUserId, normalizedFirstUserId);
    const ownerMetSecond = this.didUsersMeetFromIndexedDb(normalizedOwnerUserId, normalizedSecondUserId);
    if (ownerMetFirst && ownerMetSecond) {
      return 'separated-friends';
    }

    return null;
  }

  private resolveStoredPairSocialContext(record: UserRateRecord): ActivityRateDTO['socialContext'] | null {
    return record.socialContext === 'separated-friends' ? 'separated-friends' : null;
  }

  private resolveStoredSingleSocialContext(record: UserRateRecord): ActivityRateDTO['socialContext'] | null {
    return record.socialContext === 'friends-in-common' ? 'friends-in-common' : null;
  }

  private didUsersMeetFromIndexedDb(leftUserId: string, rightUserId: string): boolean {
    const normalizedLeftUserId = leftUserId.trim();
    const normalizedRightUserId = rightUserId.trim();
    if (
      !normalizedLeftUserId
      || !normalizedRightUserId
      || normalizedLeftUserId === normalizedRightUserId
    ) {
      return false;
    }

    const table = this.memoryDb.read()[ACTIVITY_MEMBERS_TABLE_NAME];
    const groupsByOwnerKey = new Map<string, Set<string>>();
    for (const id of table.ids) {
      const record = table.byId[id];
      const ownerType = record?.ownerType === 'event' || record?.ownerType === 'subEvent' || record?.ownerType === 'group'
        ? record.ownerType
        : null;
      const ownerId = record?.ownerId?.trim() ?? '';
      const userId = record?.userId?.trim() ?? '';
      if (!ownerType || !ownerId || !userId || record.status !== 'accepted') {
        continue;
      }
      const ownerKey = `${ownerType}:${ownerId}`;
      const bucket = groupsByOwnerKey.get(ownerKey) ?? new Set<string>();
      bucket.add(userId);
      groupsByOwnerKey.set(ownerKey, bucket);
    }

    for (const members of groupsByOwnerKey.values()) {
      if (members.has(normalizedLeftUserId) && members.has(normalizedRightUserId)) {
        return true;
      }
    }

    return false;
  }

  private matchesDynamicRateRange(item: ActivityRateDTO, query: ActivityRateRecordQuery): boolean {
    const happenedAtMs = UiDateUtils.toSortableDate(item.happenedAt ?? '');
    const rangeStartMs = query.rangeStartIso ? UiDateUtils.toSortableDate(query.rangeStartIso) : null;
    const rangeEndMs = query.rangeEndIso ? UiDateUtils.toSortableDate(query.rangeEndIso) : null;
    if (rangeStartMs !== null && happenedAtMs < rangeStartMs) {
      return false;
    }
    if (rangeEndMs !== null && happenedAtMs > rangeEndMs) {
      return false;
    }
    return true;
  }

  private isFinishedMetActivity(happenedAt: string): boolean {
    const happenedAtMs = UiDateUtils.toSortableDate(happenedAt);
    return happenedAtMs <= 0 || happenedAtMs <= Date.now();
  }

  private matchesDynamicSocialFilter(item: ActivityRateDTO, socialBadgeEnabled: boolean): boolean {
    if (item.mode === 'individual') {
      const friendsInCommon = item.socialContext === 'friends-in-common';
      return socialBadgeEnabled ? friendsInCommon : !friendsInCommon;
    }
    if (item.mode === 'pair') {
      const insideNetwork = item.socialContext === 'separated-friends';
      return socialBadgeEnabled ? insideNetwork : !insideNetwork;
    }
    return true;
  }

  private compareDynamicRateItems(left: ActivityRateDTO, right: ActivityRateDTO, query: ActivityRateRecordQuery): number {
    return compareActivityRateItems(left, right, {
      sort: query.sort,
      secondaryFilter: query.sort === 'relevance'
        ? 'relevant'
        : query.secondaryFilter === 'past' || query.secondaryFilter === 'relevant'
          ? query.secondaryFilter
          : 'recent'
    });
  }

  private dynamicDistanceMetersExact(record: UserRateRecord): number {
    if (Number.isFinite(record.distanceMetersExact)) {
      return Math.max(0, Math.trunc(Number(record.distanceMetersExact)));
    }
    return 0;
  }

  private dynamicScoreGiven(record: UserRateRecord): number {
    if (Number.isFinite(Number(record.scoreGiven))) {
      return this.normalizeDynamicRateScore(Number(record.scoreGiven));
    }
    const ownerUserId = record.ownerUserId?.trim() ?? '';
    if (record.fromUserId.trim() === ownerUserId && Number.isFinite(Number(record.rate))) {
      return this.normalizeDynamicRateScore(Number(record.rate));
    }
    return 0;
  }

  private dynamicScoreReceived(record: UserRateRecord): number {
    if (Number.isFinite(Number(record.scoreReceived))) {
      return this.normalizeDynamicRateScore(Number(record.scoreReceived));
    }
    const ownerUserId = record.ownerUserId?.trim() ?? '';
    if (record.toUserId.trim() === ownerUserId && Number.isFinite(Number(record.rate))) {
      return this.normalizeDynamicRateScore(Number(record.rate));
    }
    return 0;
  }

  private normalizeDynamicRateScore(value: number): number {
    return Math.min(10, Math.max(0, Number(value) || 0));
  }

  private resolveDynamicRateCursorId(cursor: string | null | undefined): string | null {
    const normalizedCursor = `${cursor ?? ''}`.trim();
    if (!normalizedCursor) {
      return null;
    }
    try {
      const parsed = JSON.parse(normalizedCursor) as { id?: string };
      return typeof parsed.id === 'string' && parsed.id.trim().length > 0
        ? parsed.id.trim()
        : normalizedCursor;
    } catch {
      return normalizedCursor;
    }
  }

  queryUserRatesByUserId(userId: string): UserRateRecord[] {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return [];
    }
    const ratesTable = this.memoryDb.read()[USER_RATES_TABLE_NAME];
    const indexedIds = ratesTable.idsByRelevantUserId[normalizedUserId] ?? [];
    return indexedIds
      .map(id => ratesTable.byId[id])
      .filter((record): record is UserRateRecord => Boolean(record))
      .filter(record =>
        record.fromUserId === normalizedUserId
        || record.toUserId === normalizedUserId
        || record.ownerUserId === normalizedUserId
      )
      .map(record => ({ ...record }));
  }

  /** Record meeting facts at round completion without inventing either person's rating. */
  projectMetTables(tables: readonly { memberUserIds: readonly string[] }[], eventName: string, happenedAtIso: string): void {
    const pairs = new Map<string, [string, string]>();
    const pairKey = (left: string, right: string) => [left, right].sort(AppUtils.compareCodeUnits).join('\n');
    for (const table of tables) {
      const members = [...new Set(table.memberUserIds)].sort(AppUtils.compareCodeUnits);
      for (let left = 0; left < members.length; left++) {
        for (let right = left + 1; right < members.length; right++) {
          pairs.set(pairKey(members[left], members[right]), [members[left], members[right]]);
        }
      }
    }
    if (!pairs.size) return;
    this.memoryDb.write(state => {
      const current = state[USER_RATES_TABLE_NAME];
      const byId = { ...current.byId }, ids = [...current.ids];
      const matched = new Set<string>();
      for (const id of current.ids) {
        const record = current.byId[id];
        const key = pairKey(record.fromUserId, record.toUserId);
        if (record.mode !== 'single' || !pairs.has(key)) continue;
        matched.add(key);
        const next = { ...record, met: true, eventName, happenedAtIso, updatedAtIso: happenedAtIso };
        next.displayDirection = this.deriveOwnerSingleDirection(next, this.dynamicScoreGiven(next), this.dynamicScoreReceived(next)) ?? 'met';
        byId[id] = next;
      }
      for (const [key, [left, right]] of pairs) {
        if (matched.has(key)) continue;
        const id = `met:${left}:${right}`;
        byId[id] = { id, displayId: id, fromUserId: left, toUserId: right, ownerUserId: left,
          mode: 'single', rate: 0, scoreGiven: 0, scoreReceived: 0, met: true, displayDirection: 'met',
          eventName, happenedAtIso, createdAtIso: happenedAtIso, updatedAtIso: happenedAtIso };
        ids.push(id);
      }
      return { ...state, [USER_RATES_TABLE_NAME]: this.rebuildUserRatesTableIndex({ ...current, byId, ids }) };
    });
  }

  upsertGameCardRatings(records: readonly UserRateRecord[]): string[] {
    const state = this.memoryDb.read();
    const normalizedRecords = records
      .filter(record => {
        if (record.aggregated) return false;
        const users = state[USERS_TABLE_NAME].byId;
        const owner = users[record.ownerUserId ?? ''];
        const from = users[record.fromUserId];
        const to = users[record.toUserId];
        const bridge = users[record.bridgeUserId ?? ''];
        if (bridge && ((from && personalBlockBetween(bridge, from)) || (to && personalBlockBetween(bridge, to)))) return false;
        if ((from && to && personalBlockBetween(from, to))
          || (owner && from && personalBlockBetween(owner, from))
          || (owner && to && personalBlockBetween(owner, to))) return false;
        if (!record.campaignId) {
          const previous = state[USER_RATES_TABLE_NAME].byId[record.id];
          if (record.mode === 'single' && previous?.met) return true;
          return owner?.gameSettings?.enabled !== false
            && from?.gameSettings?.enabled !== false && to?.gameSettings?.enabled !== false;
        }
        const campaign = state[CAMPAIGNS_TABLE_NAME].byId[record.campaignId];
        const actor = state[USERS_TABLE_NAME].byId[record.ownerUserId ?? ''];
        const targetId = record.toUserId === record.ownerUserId ? record.fromUserId : record.toUserId;
        const target = state[USERS_TABLE_NAME].byId[targetId];
        return !!campaign && campaign.status === 'published' && record.mode === 'single'
          && actor?.workspaceGroupId === campaign.workspaceGroupId && target?.workspaceGroupId === campaign.workspaceGroupId
          && (campaign.ownerUserId === actor?.id || campaign.ownerUserId === target?.id);
      })
      .map(record => this.normalizeIncomingRateRecord(record))
      .filter((record): record is UserRateRecord => Boolean(record));
    if (normalizedRecords.length === 0) {
      return [];
    }
    this.memoryDb.write(state => {
      const table = state[USER_RATES_TABLE_NAME];
      const byId = { ...table.byId };
      const ids = [...table.ids];
      const existingIds = new Set(ids);
      for (const record of normalizedRecords) {
        const previous = byId[record.id];
        if (previous) {
          record.createdAtIso = previous.createdAtIso;
          if (record.mode === 'single' && previous.met === true) {
            record.met = true;
            record.scoreReceived = previous.ownerUserId === record.ownerUserId
              ? this.dynamicScoreReceived(previous) : this.dynamicScoreGiven(previous);
            record.displayDirection = this.deriveOwnerSingleDirection(
              record, this.dynamicScoreGiven(record), this.dynamicScoreReceived(record)) ?? record.displayDirection;
          }
        }
        const snapshots = { ...previous?.ratingSnapshots };
        const ownerId = record.ownerUserId!;
        if (record.ratingSnapshot) snapshots[ownerId] = record.ratingSnapshot;
        else delete snapshots[ownerId];
        record.ratingSnapshots = snapshots;
        byId[record.id] = record;
        if (!existingIds.has(record.id)) {
          existingIds.add(record.id);
          ids.push(record.id);
        }
      }
      return {
        ...state,
        [USER_RATES_TABLE_NAME]: this.rebuildUserRatesTableIndex({
          ...table,
          byId,
          ids
        })
      };
    });
    return normalizedRecords.map(record => record.id);
  }

  private rebuildUserRatesTableIndex(table: UserRatesRecordCollection): UserRatesRecordCollection {
    return BaseUserRatesMapper.rebuildUserRatesTableIndex(table);
  }

  private relevantUserRateUserIds(record: UserRateRecord): string[] {
    return BaseUserRatesMapper.relevantUserRateUserIds(record);
  }

  private dynamicRecordDateValue(record: UserRateRecord | null | undefined): number {
    return BaseUserRatesMapper.dynamicRecordDateValue(record);
  }

  async flushPendingUserRatesOutboxBatch(limit = 50): Promise<void> {
    const batch = this.rateOutboxRepository.queryPendingUserRatesOutbox(limit);
    if (batch.length === 0) {
      return;
    }
    const syncResult = await this.syncUserRatesBatch(batch.map(item => ({ ...item.payload })));
    this.rateOutboxRepository.applyUserRatesSyncResult(batch, syncResult);
  }

  private async syncUserRatesBatch(rates: UserRateRecord[]): Promise<UserRatesSyncResult> {
    if (rates.length === 0) {
      return {
        syncedRateIds: [],
        failedRateIds: [],
        error: null
      };
    }
    const before = this.memoryDb.read()[USER_RATES_TABLE_NAME].byId;
    const previousScores = new Map(rates.map(rate => [rate.id, before[rate.id] ? this.dynamicScoreGiven(before[rate.id]) : 0]));
    const syncedRateIds = this.upsertGameCardRatings(rates);
    const syncedIds = new Set(syncedRateIds);
    const state = this.memoryDb.read();
    for (const rate of rates) {
      const score = this.dynamicScoreGiven(rate), sender = state[USERS_TABLE_NAME].byId[rate.ownerUserId ?? ''];
      if (!syncedIds.has(rate.id) || !sender || score <= 0 || score === previousScores.get(rate.id)) continue;
      const recipients = [...new Set([rate.fromUserId, rate.toUserId])].filter(id => {
        const recipient = state[USERS_TABLE_NAME].byId[id];
        return recipient && (recipient.accountUserId ?? recipient.id) !== (sender.accountUserId ?? sender.id);
      });
      this.notifications.append(recipients.map(id => ({
        id: `user-rated:${rate.id}:${rate.updatedAtIso}:${id}`, recipientUserId: id, kind: 'user-rated', category: 'user',
        title: 'New rating', message: 'You received a new rating.', createdAtIso: rate.updatedAtIso ?? new Date().toISOString(),
        senderUserId: sender.id, senderName: sender.name, senderAvatarUrl: sender.images?.[0], sourceType: 'user-rate', sourceId: rate.id,
        actionPath: `/game?ratings=1${rate.campaignId ? `&campaignId=${encodeURIComponent(rate.campaignId)}` : ''}${sender.workspaceGroupId ? `&workspaceGroupId=${encodeURIComponent(sender.workspaceGroupId)}` : ''}`,
        payload: { notification_message_key: 'notification.kind.user-rated.message', ...(sender.workspaceGroupId ? { workspaceGroupId: sender.workspaceGroupId } : {}),
          ...(rate.campaignId ? { campaignId: rate.campaignId } : {}) }
      })));
    }
    const failedRateIds = rates
      .map(rate => rate.id.trim())
      .filter(rateId => rateId.length > 0 && !syncedIds.has(rateId));
    return {
      syncedRateIds,
      failedRateIds,
      error: failedRateIds.length > 0 ? 'Invalid demo rate payload' : null
    };
  }

  private normalizeIncomingRateRecord(record: UserRateRecord): UserRateRecord | null {
    return this.normalizeIncomingActivityRateRecord(record);
  }

  private normalizeIncomingActivityRateRecord(record: UserRateRecord): UserRateRecord | null {
    const ownerUserId = record.ownerUserId?.trim() ?? '';
    if (!ownerUserId || !validRatingSnapshot(record.ratingSnapshot, record.scoreGiven ?? record.rate)
      || (record.campaignId && record.ratingSnapshot && record.ratingSnapshot.profileType !== 'campaign')) {
      return null;
    }
    const item = LocalUserRatesMapper.toDto(record);
    if (!item) {
      return null;
    }
    const normalized = LocalUserRatesMapper.toRecord({
      kind: 'activity-rate',
      ownerUserId,
      item,
      rating: Number.isFinite(Number(record.scoreGiven)) && Number(record.scoreGiven) > 0
        ? Number(record.scoreGiven)
        : record.rate,
      direction: record.displayDirection ?? item.direction,
      ratingSnapshot: record.ratingSnapshot
    });
    if (!normalized) {
      return null;
    }
    return {
      ...normalized,
      id: record.id,
      displayId: record.displayId?.trim() || record.id,
      createdAtIso: typeof record.createdAtIso === 'string' && record.createdAtIso.trim().length > 0
        ? record.createdAtIso
        : normalized.createdAtIso,
      updatedAtIso: typeof record.updatedAtIso === 'string' && record.updatedAtIso.trim().length > 0
        ? record.updatedAtIso
        : normalized.updatedAtIso
    };
  }
}
