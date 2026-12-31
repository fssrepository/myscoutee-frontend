import { BaseUserRatesMapper } from '../../../../base/mappers/affinity/rate.mapper';
import { AppUtils } from '@fssrepository/myscoutee-base/app/shared/core/base/app-utils';
import { UiDateUtils } from '@fssrepository/myscoutee-components';
import { validRatingSnapshot } from '../../../../contracts/affinity/rating-snapshot';
import { WorkspaceNotificationsRepository } from '../notifications/workspace-notifications.repository';
import { CAMPAIGNS_TABLE_NAME } from "../../entity/campaigns/campaign.entity";
import { aggregateCampaignRatings } from '../../../../base/campaign-rate-aggregation';
import type {
  ActivityRateRecordQuery,
  UserRateRecord
} from '../../entity/affinity/rate.entity';
import { USER_RATES_TABLE_NAME, USER_RATES_OUTBOX_TABLE_NAME } from '../../entity/affinity/rate.entity';
import { USERS_TABLE_NAME, personalBlockBetween } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/accounts/user.entity';
import { Injectable, inject } from '@angular/core';

import { UserProfileState } from '../../../../common/user-profile-state';
import type { ActivityRateCounters, ActivityRateDTO } from '../../../../contracts/common/activity.interface';
import type { UserDto } from '../../../../contracts/accounts/workspace-user.interface';
import type { UserGameMode, UserRatesSyncResult } from '../../../../contracts/common/activity.interface';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import { RateOutboxRepository } from '../../../../base/repositories/affinity/rate-outbox.repository';
import { activityRatePage, countActivityRate } from '../../../../base/activity-rate-order';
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

    for (const id of ratesTable.idsByRelevantUserId[normalizedRaterId] ?? []) {
      const record = ratesTable.byId[id];
      if (record?.ownerUserId?.trim() !== normalizedRaterId) {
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
    const pairKeys = BaseUserRatesMapper.pendingRatedGameCardPairKeys(
      this.rateOutboxRepository.queryPendingUserRateRecords(), normalizedOwnerUserId
    );
    const ratesTable = this.memoryDb.read()[USER_RATES_TABLE_NAME];
    for (const id of ratesTable.idsByRelevantUserId[normalizedOwnerUserId] ?? []) {
      const record = ratesTable.byId[id];
      if (!record) continue;
      const key = BaseUserRatesMapper.ratedGameCardPairKey(record, normalizedOwnerUserId);
      if (key) pairKeys.add(key);
    }
    return [...pairKeys];
  }

  private queryPendingRatedGameCardUserIds(raterUserId: string, mode: UserGameMode = 'single'): string[] {
    return BaseUserRatesMapper.pendingRatedGameCardUserIds(this.rateOutboxRepository.queryPendingUserRateRecords(), raterUserId, mode);
  }

  queryMetRateItems(userId: string): readonly Readonly<ActivityRateDTO>[] {
    return this.collectRateItemsByUserId(userId.trim())
      .filter(item => item.mode === 'individual' && item.direction === 'met');
  }

  // Only the most recent viewer and campaign are retained. Page reads always recheck timed Met eligibility.
  private lastRates?: {
    viewer: string;
    campaign: string | null;
    rates: object;
    outbox: object;
    users: object;
    groups: object;
    counters: ActivityRateCounters;
    byId: Map<string, ActivityRateDTO>;
    ownByPeer: Map<string, ActivityRateDTO>;
  };

  peekRateItem(userId: string, id: string, campaignId?: string | null, suggestedPeerId?: string): ActivityRateDTO | null {
    const viewer = userId.trim();
    if (!viewer) return null;
    const current = this.visibleRates(viewer, campaignId);
    const item = current.byId.get(id) ?? (suggestedPeerId ? current.ownByPeer.get(suggestedPeerId) : undefined);
    return item ? { ...item } : null;
  }

  peekRateCounters(userId: string, campaignId?: string | null): ActivityRateCounters {
    return this.visibleRates(userId.trim(), campaignId).counters;
  }

  private visibleRates(viewer: string, campaignId?: string | null) {
    const state = this.memoryDb.read();
    const cache = this.lastRates;
    if (!cache || cache.viewer !== viewer || cache.campaign !== (campaignId || null)
        || cache.rates !== state[USER_RATES_TABLE_NAME] || cache.outbox !== state[USER_RATES_OUTBOX_TABLE_NAME]
        || cache.users !== state[USERS_TABLE_NAME].byId || cache.groups !== state.communityGroups.byId) {
      this.collectRateItemsByUserId(viewer, campaignId);
    }
    return this.lastRates!;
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
    return activityRatePage(this.collectRateItemsByUserId(normalizedOwnerUserId, query.campaignId), query);
  }

  private buildRateItemsByUserId(userId: string, campaignId?: string | null): ActivityRateDTO[] {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return [];
    }
    return this.collectRateItemsByUserId(normalizedUserId, campaignId)
      .sort((left, right) => UiDateUtils.toSortableDate(right.happenedAt) - UiDateUtils.toSortableDate(left.happenedAt))
      .map(item => ({ ...item }));
  }

  private collectRateItemsByUserId(normalizedUserId: string, campaignId?: string | null): ActivityRateDTO[] {
    const state = this.memoryDb.read();
    const ratesTable = state[USER_RATES_TABLE_NAME];
    const usersById = state[USERS_TABLE_NAME].byId;
    const pending = new Map<string, UserRateRecord>();
    for (const record of this.rateOutboxRepository.queryPendingUserRateRecords()) {
      pending.set(record.id, record);
    }
    const summaries = campaignId ? [] : ratesTable.campaignProjection?.[normalizedUserId] ?? [];
    const people = new Set(summaries.map(row => row.fromUserId === normalizedUserId ? row.toUserId : row.fromUserId));
    const workspaceId = usersById[normalizedUserId]?.workspaceGroupId;
    const group = workspaceId ? state.communityGroups.byId[workspaceId] : null;
    const defaultDomain = group?.groupType === 'work' ? 'work'
      : group?.groupType === 'community' && !group.policy?.memberMatching ? 'service-interest' : null;
    const items: ActivityRateDTO[] = [];
    const counters: ActivityRateCounters = { regular: {}, social: {} };
    const byId = new Map<string, ActivityRateDTO>();
    const ownByPeer = new Map<string, ActivityRateDTO>();
    const index = (item: ActivityRateDTO) => {
      countActivityRate(counters, item);
      byId.set(item.id, item);
      if (item.mode === 'individual' && item.scoreGiven > 0) ownByPeer.set(item.userId, item);
    };
    const append = (record: UserRateRecord) => {
      const item = record.mode === 'pair'
        ? this.pairRate(record, normalizedUserId, ratesTable.socialPairVoteIds?.[record.id] === true)
        : this.singleRate(record, normalizedUserId);
      if (!item || !this.activityRateItemUsersAreVisible(item, normalizedUserId, usersById)) return;
      item.ratingDomain = item.ratingSnapshot?.profileType === 'dating-pair' ? 'dating-pair'
        : record.ratingDomain ?? (record.campaignId ? 'campaign' : defaultDomain ?? (record.mode === 'pair' ? 'dating-pair' : 'dating'));
      if (item.mode === 'individual' && people.has(item.userId)) item.id = `game-card:${normalizedUserId}:${item.userId}`;
      items.push(item);
      if (!campaignId) index(item);
    };
    const appendStored = (record: UserRateRecord) => {
      if ((record.campaignId || null) !== (campaignId || null)) return;
      const peerId = record.fromUserId === normalizedUserId ? record.toUserId : record.fromUserId;
      if (record.mode !== 'single' || !people.has(peerId)) append(record);
    };
    for (const id of ratesTable.idsByRelevantUserId[normalizedUserId] ?? []) {
      const record = pending.get(id) ?? ratesTable.byId[id];
      if (record) appendStored(record);
      pending.delete(id);
    }
    pending.forEach(appendStored);
    summaries.forEach(append);
    const result = campaignId ? aggregateCampaignRatings(items, normalizedUserId, campaignId) : items;
    if (campaignId) result.forEach(index);
    this.lastRates = {
      viewer: normalizedUserId, campaign: campaignId || null, rates: ratesTable,
      outbox: state[USER_RATES_OUTBOX_TABLE_NAME], users: usersById, groups: state.communityGroups.byId, counters, byId, ownByPeer
    };
    return result;
  }

  private activityRateItemUsersAreVisible(
    item: ActivityRateDTO,
    ownerUserId: string,
    usersById: Readonly<Record<string, UserDto>>
  ): boolean {
    const normalizedOwnerUserId = ownerUserId.trim();
    const displayedUserIds = [
      item.userId.trim(),
      item.secondaryUserId?.trim() ?? '',
      item.bridgeUserId?.trim() ?? ''
    ].filter((userId, index, ids) =>
      userId.length > 0
      && userId !== normalizedOwnerUserId
      && ids.indexOf(userId) === index
    );
    const viewer = usersById[normalizedOwnerUserId];
    const first = usersById[item.userId];
    const second = usersById[item.secondaryUserId || item.bridgeUserId || ''];
    if (first && second && personalBlockBetween(first, second)) return false;
    return displayedUserIds.every(userId => {
      const peer = usersById[userId];
      return !!peer && (!viewer || !personalBlockBetween(viewer, peer))
        && UserProfileState.isActivityRateVisibleProfile(peer);
    });
  }

  private singleRate(record: UserRateRecord, normalizedUserId: string): ActivityRateDTO | null {
    const ownerUserId = record.ownerUserId?.trim() ?? '';
    if (!ownerUserId) {
      return null;
    }

    const first = record.fromUserId.trim();
    const second = record.toUserId.trim();
    if (!first || !second || first === second) return null;
    const owns = ownerUserId === normalizedUserId;
    if (!owns && first !== normalizedUserId && second !== normalizedUserId) return null;

    const ownScore = this.dynamicScoreGiven(record);
    const peerScore = this.dynamicScoreReceived(record);
    const scoreGiven = owns ? ownScore : peerScore;
    const scoreReceived = owns ? peerScore : ownScore;
    const direction = this.singleDirection(record, scoreGiven, scoreReceived);
    const happenedAt = record.happenedAtIso?.trim() || record.updatedAtIso;
    if (!direction || (direction === 'met' && !this.isFinishedMetActivity(happenedAt))) return null;

    return {
      id: record.displayId?.trim() || record.id,
      campaignId: record.campaignId ?? null,
      ratingSnapshot: record.ratingSnapshots?.[normalizedUserId] ?? (owns ? record.ratingSnapshot : undefined),
      userId: owns ? (second === ownerUserId ? first : second) : ownerUserId,
      mode: 'individual',
      direction,
      ...(record.socialContext === 'friends-in-common' ? { socialContext: record.socialContext } : {}),
      bridgeUserId: record.bridgeUserId,
      bridgeCount: record.bridgeCount,
      scoreGiven,
      scoreReceived,
      eventName: record.eventName?.trim() || (direction === 'met' ? 'Met' : 'Rate'),
      happenedAt,
      distanceMetersExact: this.dynamicDistanceMetersExact(record),
      met: record.met === true
    };
  }

  private pairRate(
    record: UserRateRecord, normalizedUserId: string, social: boolean
  ): ActivityRateDTO | null {
    const ownerUserId = record.ownerUserId?.trim() ?? '';
    const pairUserIds = this.resolvePairUserIdsFromRecord(record);
    if (!pairUserIds) return null;
    if (record.aggregated) {
      if (!pairUserIds.includes(normalizedUserId) || record.ratedUserIds?.includes(normalizedUserId)) return null;
      const other = pairUserIds[0] === normalizedUserId ? pairUserIds[1] : pairUserIds[0];
      return {
        id: `pair-received:${normalizedUserId}:${other}`, userId: other, mode: 'pair', direction: 'received',
        ratingSnapshot: record.ratingSnapshot, scoreGiven: 0, scoreReceived: record.scoreReceived ?? record.rate,
        socialContext: record.socialContext, bridgeUserId: record.bridgeUserId, bridgeCount: record.bridgeCount,
        eventName: 'Pair rate', happenedAt: record.happenedAtIso || record.createdAtIso,
        distanceMetersExact: record.distanceMetersExact
      };
    }
    if (ownerUserId !== normalizedUserId || this.dynamicScoreGiven(record) <= 0) return null;
    const pairSocialContext = social || record.socialContext === 'separated-friends' ? 'separated-friends' : null;
    return {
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
    };
  }

  private singleDirection(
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

  private isFinishedMetActivity(happenedAt: string): boolean {
    const happenedAtMs = UiDateUtils.toSortableDate(happenedAt);
    return happenedAtMs <= 0 || happenedAtMs <= Date.now();
  }

  private dynamicDistanceMetersExact(record: UserRateRecord): number {
    if (Number.isFinite(record.distanceMetersExact)) {
      return Math.max(0, Math.trunc(Number(record.distanceMetersExact)));
    }
    return 0;
  }

  private dynamicScoreGiven(record: UserRateRecord): number {
    return BaseUserRatesMapper.normalizeRateScore(record.scoreGiven ??
      (record.fromUserId.trim() === record.ownerUserId?.trim() ? record.rate : 0));
  }

  private dynamicScoreReceived(record: UserRateRecord): number {
    return BaseUserRatesMapper.normalizeRateScore(record.scoreReceived ??
      (record.toUserId.trim() === record.ownerUserId?.trim() ? record.rate : 0));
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
    const pairs = new Map<string, Set<string>>();
    for (const table of tables) {
      const members = [...new Set(table.memberUserIds.map(id => id.trim()).filter(Boolean))].sort(AppUtils.compareCodeUnits);
      for (let i = 0; i + 1 < members.length; i++) {
        const peers = pairs.get(members[i]) ?? new Set<string>();
        for (let j = i + 1; j < members.length; j++) peers.add(members[j]);
        pairs.set(members[i], peers);
      }
    }
    if (!pairs.size) return;
    this.memoryDb.write(state => {
      const current = state[USER_RATES_TABLE_NAME];
      const byId = { ...current.byId }, ids = [...current.ids];
      for (const [left, peers] of pairs) {
        const matched = new Set<string>();
        for (const id of current.idsByRelevantUserId[left] ?? []) {
          const record = current.byId[id];
          if (record.mode !== 'single' || record.campaignId
            || (record.fromUserId !== left && record.toUserId !== left)) continue;
          const right = record.fromUserId === left ? record.toUserId : record.fromUserId;
          if (!peers.has(right)) continue;
          matched.add(right);
          const next = { ...record, met: true, eventName, happenedAtIso, updatedAtIso: happenedAtIso };
          next.displayDirection = this.singleDirection(next, this.dynamicScoreGiven(next), this.dynamicScoreReceived(next))!;
          byId[id] = next;
        }
        for (const right of peers) {
          if (matched.has(right)) continue;
          const id = `met:${encodeURIComponent(left)}:${encodeURIComponent(right)}`;
          byId[id] = { id, displayId: id, fromUserId: left, toUserId: right, ownerUserId: left,
            mode: 'single', rate: 0, scoreGiven: 0, scoreReceived: 0, met: true, displayDirection: 'met',
            eventName, happenedAtIso, createdAtIso: happenedAtIso, updatedAtIso: happenedAtIso };
          ids.push(id);
        }
      }
      return { ...state, [USER_RATES_TABLE_NAME]: { ...current, byId, ids } };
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
        const target = record.toUserId === record.ownerUserId ? from : to;
        return !!campaign && campaign.status === 'published' && record.mode === 'single'
          && owner?.workspaceGroupId === campaign.workspaceGroupId && target?.workspaceGroupId === campaign.workspaceGroupId
          && (campaign.ownerUserId === owner?.id || campaign.ownerUserId === target?.id);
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
      for (const record of normalizedRecords) {
        const previous = byId[record.id];
        if (previous) {
          record.createdAtIso = previous.createdAtIso;
          if (record.mode === 'single' && previous.met === true) {
            record.met = true;
            record.scoreReceived = previous.ownerUserId === record.ownerUserId
              ? this.dynamicScoreReceived(previous) : this.dynamicScoreGiven(previous);
            record.displayDirection = this.singleDirection(
              record, this.dynamicScoreGiven(record), this.dynamicScoreReceived(record))!;
          }
        }
        const snapshots = { ...previous?.ratingSnapshots };
        const ownerId = record.ownerUserId!;
        if (record.ratingSnapshot) snapshots[ownerId] = record.ratingSnapshot;
        else delete snapshots[ownerId];
        record.ratingSnapshots = snapshots;
        byId[record.id] = record;
        if (!previous) ids.push(record.id);
      }
      return {
        ...state,
        [USER_RATES_TABLE_NAME]: { ...table, byId, ids }
      };
    });
    return normalizedRecords.map(record => record.id);
  }

  async flushPendingUserRatesOutboxBatch(limit = 50): Promise<void> {
    const batch = this.rateOutboxRepository.queryPendingUserRatesOutbox(limit);
    if (batch.length === 0) {
      return;
    }
    const syncResult = await this.syncUserRatesBatch(batch.map(item => item.payload));
    this.rateOutboxRepository.applyUserRatesSyncResult(batch, syncResult);
  }

  private async syncUserRatesBatch(rates: UserRateRecord[]): Promise<UserRatesSyncResult> {
    const before = this.memoryDb.read()[USER_RATES_TABLE_NAME].byId;
    const syncedRateIds = this.upsertGameCardRatings(rates);
    const syncedIds = new Set(syncedRateIds);
    const state = this.memoryDb.read();
    for (const rate of rates) {
      const score = this.dynamicScoreGiven(rate), sender = state[USERS_TABLE_NAME].byId[rate.ownerUserId ?? ''];
      if (!syncedIds.has(rate.id) || !sender || score <= 0) continue;
      const previous = before[rate.id];
      if (previous && score === this.dynamicScoreGiven(previous)) continue;
      const recipients = [...new Set([rate.fromUserId, rate.toUserId])].filter(id => {
        const recipient = state[USERS_TABLE_NAME].byId[id];
        return recipient && (recipient.accountUserId ?? recipient.id) !== (sender.accountUserId ?? sender.id);
      });
      this.notifications.append(recipients.map(id => ({
        id: `user-rated:${rate.id}:${rate.updatedAtIso}:${id}`, recipientUserId: id, kind: 'user-rated', category: 'user',
        title: 'New rating', message: 'You received a new rating.', createdAtIso: state[USER_RATES_TABLE_NAME].byId[rate.id].updatedAtIso,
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
      direction: item.direction,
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
