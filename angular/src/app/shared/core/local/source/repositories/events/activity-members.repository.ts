import { personalBlockBetween } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/accounts/user.entity';
import { ActivityUtils } from '../../../../base/activity-utils';
import type { WorkspaceMemorySchema } from '../../../common/workspace-memory.schema';
import { GROUP_COUNTER_BUCKETS, groupMembershipBucket } from '../../../../contracts/groups/community-group.interface';
import { MINGLE_SESSIONS_TABLE_NAME } from '../../entity/events/mingle.entity';
import { EVENTS_TABLE_NAME } from '../../entity/events/event.entity';
import { Injectable, inject } from '@angular/core';

import type { UserDto } from '../../../../contracts/accounts/workspace-user.interface';
import type {
  ActivityMemberOwnerRef,
  ActivityMembersQueryOptions,
  UserGameMode,
  UserGameSocialCard
} from '../../../../contracts/common/activity.interface';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import type { ActivityEventRecord } from '../../../../contracts/common/activity.interface';

import { ACTIVITY_MEMBERS_TABLE_NAME, type ActivityMemberRecord, type ActivityMembersRecordCollection } from '../../entity/common/activity.entity';
import { UserProfileState } from '../../../../common/user-profile-state';
import { WorkspaceUsersRepository } from '../accounts/workspace-users.repository';

export interface DemoAcceptedEventMemberGroup {
  eventId: string;
  eventName: string;
  userIds: string[];
}

type LocalGameSocialMode = Extract<UserGameMode, 'outside-network' | 'friends-in-common' | 'separated-friends'>;
type LocalGameSocialCardsByMode = Record<LocalGameSocialMode, UserGameSocialCard[]>;

@Injectable({
  providedIn: 'root'
})
export class LocalActivityMembersRepository {

  private changeEventMemberStatus(eventIds: readonly string[], targetUserId: string, expectedStatus: ActivityMemberRecord['status'], nextStatus: ActivityMemberRecord['status'], nowIso: string, statusText: string): ActivityMemberRecord[] {
    const normalizedEventIds = new Set(eventIds.map(id => id.trim()).filter(Boolean));
    const normalizedTargetUserId = targetUserId.trim();
    if (normalizedEventIds.size === 0 || !normalizedTargetUserId || expectedStatus === nextStatus) {
      return [];
    }
    const currentTable = this.normalizeCollection(this.memoryDb.read()[ACTIVITY_MEMBERS_TABLE_NAME]);
    const affected = currentTable.ids
      .map(id => currentTable.byId[id])
      .filter((record): record is ActivityMemberRecord => Boolean(record))
      .filter(record => record.ownerType === 'event')
      .filter(record => normalizedEventIds.has(record.ownerId.trim()))
      .filter(record => record.userId.trim() === normalizedTargetUserId && record.status === expectedStatus)
      .map(record => this.cloneRecord(record));
    if (affected.length === 0) {
      return [];
    }
    const affectedIds = new Set(affected.map(record => record.id));
    const updatedMs = Date.parse(nowIso) || Date.now();
    this.memoryDb.write(state => {
      const table = this.normalizeCollection(state[ACTIVITY_MEMBERS_TABLE_NAME]);
      const nextById = { ...table.byId };
      for (const id of affectedIds) {
        const record = nextById[id];
        if (!record) {
          continue;
        }
        nextById[id] = {
          ...record,
          status: nextStatus,
          statusText,
          pendingSource: null,
          requestKind: null,
          invitedByUserId: nextStatus === 'accepted' ? record.invitedByUserId : null,
          invitedByActiveUser: false,
          actionAtIso: nowIso,
          updatedAtIso: nowIso,
          updatedMs
        };
      }
      return {
        ...state,
        [ACTIVITY_MEMBERS_TABLE_NAME]: {
          ...table,
          byId: nextById
        }
      };
    });
    return affected;
  }

  static withGroupCounterWrite(state: WorkspaceMemorySchema, accounts?: ReadonlySet<string>): WorkspaceMemorySchema {
    const byId = { ...state.users.byId };
    const counts = new Map<string, Record<string, number>>();
    for (const user of Object.values(byId)) if (!user.workspaceGroupId && (!accounts || accounts.has(user.id)))
      counts.set(user.id, Object.fromEntries(GROUP_COUNTER_BUCKETS.map(bucket => [`groups_${bucket}`, 0])));
    for (const member of Object.values(state.activityMembers.byId)) {
      if (member.ownerType !== 'community' || !counts.has(member.userId)) continue;
      const group = state.communityGroups.byId[member.ownerId];
      if (!group) continue;
      const restorable = member.status === 'blocked' || member.status === 'deleted' && !member.requestKind
        && member.communityAction === 'remove' && member.communityActor === member.userId;
      if (!restorable && !['accepted', 'pending'].includes(member.status)) continue;
      const bucket = groupMembershipBucket({ role: member.role, membershipStatus: restorable ? 'deleted' : member.status as 'accepted' | 'pending', requestKind: member.requestKind });
      if (bucket === 'explore' || group.lifecycleStatus === 'deleted' && bucket !== 'trash') continue;
      counts.get(member.userId)![`groups_${bucket}`]++;
    }
    for (const [id, values] of counts) byId[id] = { ...byId[id], menuCounters: { ...byId[id].menuCounters, ...values } };
    return { ...state, users: { ...state.users, byId } };
  }
  private readonly memoryDb = inject(WorkspaceLocalMemoryDb);
  private readonly localUsersRepository = inject(WorkspaceUsersRepository);
  private readonly ownerCapacityByKey = new Map<string, number>();
  private gameSocialCardsCacheToken = '';
  private acceptedMemberGraphCacheToken = '';
  private acceptedMemberGraphCache: {
    neighborsByUserId: Map<string, Set<string>>;
    edgeEventNameByKey: Map<string, string>;
  } | null = null;
  private readonly gameSocialCardsByUserId = new Map<string, LocalGameSocialCardsByMode>();

  eventInviteConflict(records: readonly ActivityMemberRecord[], additions: readonly string[] = []): (id: string) => boolean {
    const participants = new Set(additions);
    for (const row of records) {
      if (row.status === 'accepted' || (row.status === 'pending' && (row.requestKind === 'invite' || row.requestKind === 'waitlist-invite' || row.pendingSource === 'admin'))) {
        participants.add(row.userId);
      }
    }
    const blocked = new Set<string>();
    for (const id of participants) {
      for (const peer of this.localUsersRepository.queryUserById(id)?.blockedUserIds ?? []) blocked.add(peer);
    }
    return id => blocked.has(id) || !!this.localUsersRepository.queryUserById(id)?.blockedUserIds?.some(peer => participants.has(peer));
  }

  peekRecordsByOwner(owner: ActivityMemberOwnerRef, includeDeleted = false): ActivityMemberRecord[] {
    return this.readRecordsByOwner(owner, undefined, includeDeleted);
  }

  async queryRecordsByOwner(
    owner: ActivityMemberOwnerRef,
    options?: ActivityMembersQueryOptions
  ): Promise<ActivityMemberRecord[]> {
    return this.readRecordsByOwner(owner, options);
  }

  queryRecordsByOwners(owners: readonly ActivityMemberOwnerRef[]): Map<string, ActivityMemberRecord[]> {
    const normalizedOwners = this.normalizeOwners(owners);
    const ownerKeys = new Set(normalizedOwners.map(owner => this.ownerKey(owner)));
    const result = new Map<string, ActivityMemberRecord[]>();
    if (ownerKeys.size === 0) {
      return result;
    }
    const table = this.normalizeCollection(this.memoryDb.read()[ACTIVITY_MEMBERS_TABLE_NAME]);
    for (const ownerKey of ownerKeys) {
      result.set(ownerKey, (table.idsByOwnerKey[ownerKey] ?? [])
        .map(id => table.byId[id])
        .filter((record): record is ActivityMemberRecord => Boolean(record))
        .map(record => ({ ...record, profile: record.profile ? { ...record.profile } : record.profile })));
    }
    return result;
  }

  queryInvolvementRecordsByOwnerAndUsers(
    owner: ActivityMemberOwnerRef,
    userIds: readonly string[]
  ): Map<string, ActivityMemberRecord[]> {
    const normalizedOwner = this.normalizeOwnerRef(owner);
    const normalizedUserIds = Array.from(new Set(userIds
      .map(userId => `${userId ?? ''}`.trim())
      .filter(userId => userId.length > 0)));
    const result = new Map<string, ActivityMemberRecord[]>(
      normalizedUserIds.map(userId => [userId, []])
    );
    if (!normalizedOwner || normalizedUserIds.length === 0) {
      return result;
    }
    const userIdSet = new Set(normalizedUserIds);
    const table = this.normalizeCollection(this.memoryDb.read()[ACTIVITY_MEMBERS_TABLE_NAME]);
    for (const id of table.ids) {
      const record = table.byId[id];
      const userId = `${record?.userId ?? ''}`.trim();
      if (
        !record
        || !userIdSet.has(userId)
        || record.status === 'deleted'
        || !this.isRecordInOwnerInvolvementScope(record, normalizedOwner)
      ) {
        continue;
      }
      result.get(userId)?.push(this.cloneRecord(record));
    }
    for (const records of result.values()) {
      records.sort((left, right) => {
        const actionDelta = `${left.actionAtIso ?? ''}`.localeCompare(`${right.actionAtIso ?? ''}`);
        return actionDelta !== 0 ? actionDelta : this.ownerKey(left).localeCompare(this.ownerKey(right));
      });
    }
    return result;
  }

  queryAcceptedOwnerIdsByUserAndOwners(
    ownerType: ActivityMemberOwnerRef['ownerType'],
    ownerIds: readonly string[],
    userId: string
  ): Set<string> {
    const normalizedUserId = userId.trim();
    const normalizedOwnerIds = new Set(ownerIds
      .map(ownerId => `${ownerId ?? ''}`.trim())
      .filter(ownerId => ownerId.length > 0));
    if (!normalizedUserId || normalizedOwnerIds.size === 0) {
      return new Set<string>();
    }
    const table = this.normalizeCollection(this.memoryDb.read()[ACTIVITY_MEMBERS_TABLE_NAME]);
    const acceptedOwnerIds = new Set<string>();
    for (const ownerId of normalizedOwnerIds) {
      const owner = this.normalizeOwnerRef({ ownerType, ownerId });
      if (!owner) {
        continue;
      }
      for (const id of table.idsByOwnerKey[this.ownerKey(owner)] ?? []) {
        const record = table.byId[id];
        if (
          record?.status === 'accepted'
          && record.organizerOnly !== true
          && record.userId?.trim() === normalizedUserId
          && record.ownerType === ownerType
          && record.ownerId?.trim() === ownerId
        ) {
          acceptedOwnerIds.add(ownerId);
        }
      }
    }
    return acceptedOwnerIds;
  }

  queryAcceptedEventMemberGroups(): DemoAcceptedEventMemberGroup[] {
    const table = this.normalizeCollection(this.memoryDb.read()[ACTIVITY_MEMBERS_TABLE_NAME]);
    return this.acceptedEventMemberGroupsFromTable(table);
  }

  queryGameSocialCards(activeUserId: string, mode: LocalGameSocialMode): UserGameSocialCard[] {
    const normalizedUserId = activeUserId.trim();
    if (!normalizedUserId) {
      return [];
    }
    this.ensureGameSocialCardsCache(normalizedUserId);
    return (this.gameSocialCardsByUserId.get(normalizedUserId)?.[mode] ?? [])
      .map(card => ({ ...card }));
  }

  queryMetUserIds(activeUserId: string): string[] {
    const normalizedUserId = activeUserId.trim();
    if (!normalizedUserId) {
      return [];
    }
    const graph = this.queryAcceptedMemberGraph();
    return [...(graph.neighborsByUserId.get(normalizedUserId) ?? new Set<string>())]
      .filter(userId => userId !== normalizedUserId)
      .sort((left, right) => left.localeCompare(right));
  }

  didUsersMeet(leftUserId: string, rightUserId: string): boolean {
    const normalizedLeftUserId = leftUserId.trim();
    const normalizedRightUserId = rightUserId.trim();
    if (
      !normalizedLeftUserId
      || !normalizedRightUserId
      || normalizedLeftUserId === normalizedRightUserId
    ) {
      return false;
    }
    const graph = this.queryAcceptedMemberGraph();
    return graph.neighborsByUserId.get(normalizedLeftUserId)?.has(normalizedRightUserId) ?? false;
  }

  private acceptedEventMemberGroupsFromTable(
    table: ActivityMembersRecordCollection
  ): DemoAcceptedEventMemberGroup[] {
    const state = this.memoryDb.read();
    const mingleEvents = new Map(Object.values(state[EVENTS_TABLE_NAME].byId)
      .filter(event => event.mode === 'Mingle').map(event => [event.id, event.title]));
    const groupsByEventId = new Map<string, { eventName: string; userIds: Set<string> }>();
    for (const id of table.ids) {
      const record = table.byId[id];
      if (record && mingleEvents.has(record.ownerId.split(':mingle-round-')[0])) continue;
      const activityOwnerType = record?.ownerType === 'event' || record?.ownerType === 'subEvent' || record?.ownerType === 'group'
        ? record.ownerType
        : null;
      const eventId = activityOwnerType ? `${activityOwnerType}:${record?.ownerId.trim() ?? ''}` : '';
      const userId = record?.userId.trim() ?? '';
      if (!record || record.status !== 'accepted' || !eventId || !userId) {
        continue;
      }
      const group = groupsByEventId.get(eventId) ?? {
        eventName: record.metWhere?.trim() || eventId,
        userIds: new Set<string>()
      };
      group.userIds.add(userId);
      if (!group.eventName && record.metWhere?.trim()) {
        group.eventName = record.metWhere.trim();
      }
      groupsByEventId.set(eventId, group);
    }
    for (const session of Object.values(state[MINGLE_SESSIONS_TABLE_NAME].byId)) {
      if (!mingleEvents.has(session.eventId)) continue;
      for (const round of session.rounds) {
        if (!round.completedAtIso) continue;
        for (const table of round.tables) {
          groupsByEventId.set(`${session.eventId}:${round.roundNumber}:${table.tableNumber}`, {
            eventName: mingleEvents.get(session.eventId)!, userIds: new Set(table.memberUserIds)
          });
        }
      }
    }
    return [...groupsByEventId.entries()]
      .map(([eventId, group]) => ({
        eventId,
        eventName: group.eventName || eventId,
        userIds: [...group.userIds].sort(ActivityUtils.compareCodeUnits)
      }))
      .filter(group => group.userIds.length > 1)
      .sort((left, right) => left.eventId.localeCompare(right.eventId));
  }

  private ensureGameSocialCardsCache(activeUserId: string): void {
    const table = this.normalizeCollection(this.memoryDb.read()[ACTIVITY_MEMBERS_TABLE_NAME]);
    const { ids, byId } = this.localUsersRepository.usersTable();
    const blocks = ids.filter(id => byId[id]?.blockedUserIds?.length)
      .map(id => [id, byId[id].blockedUserIds]);
    const token = this.gameSocialCardsCacheTokenForTable(table) + JSON.stringify(blocks);
    if (token !== this.gameSocialCardsCacheToken) {
      this.gameSocialCardsByUserId.clear();
      this.gameSocialCardsCacheToken = token;
    }
    if (!this.gameSocialCardsByUserId.has(activeUserId)) {
      this.refreshGameSocialCardsCache(activeUserId);
    }
  }

  private refreshGameSocialCardsCache(activeUserId: string): void {
    const graph = this.queryAcceptedMemberGraph();
    const { byId } = this.localUsersRepository.usersTable();
    const viewer = byId[activeUserId];
    const usersById = new Map(this.localActivityMemberUsers
      .filter(user => viewer && !personalBlockBetween(viewer, byId[user.id]))
      .map(user => [user.id, user] as const));
    const graphUserIds = [...graph.neighborsByUserId.keys()].sort(ActivityUtils.compareCodeUnits);
    const gameUserIds = [...usersById.keys()].sort(ActivityUtils.compareCodeUnits);
    if (!UserProfileState.isPublicGameProfile(usersById.get(activeUserId))) {
      this.gameSocialCardsByUserId.set(activeUserId, { 'friends-in-common': [], 'separated-friends': [], 'outside-network': [] });
      return;
    }
    const activeNeighbors = [...(graph.neighborsByUserId.get(activeUserId) ?? new Set<string>())]
      .filter(userId => userId !== activeUserId)
      .filter(userId => UserProfileState.isInsideNetworkGameProfile(usersById.get(userId)))
      .sort(ActivityUtils.compareCodeUnits);
    const activeNeighborIds = new Set(activeNeighbors);
    const cards: LocalGameSocialCardsByMode = {
      'friends-in-common': [],
      'separated-friends': [],
      'outside-network': []
    };
    for (let leftIndex = 0; leftIndex < activeNeighbors.length; leftIndex += 1) {
      const leftUserId = activeNeighbors[leftIndex];
      for (let rightIndex = leftIndex + 1; rightIndex < activeNeighbors.length; rightIndex += 1) {
        const rightUserId = activeNeighbors[rightIndex];
        const key = this.sortedPairKey(leftUserId, rightUserId);
        if (graph.neighborsByUserId.get(leftUserId)?.has(rightUserId)
          || personalBlockBetween(byId[leftUserId], byId[rightUserId])) {
          continue;
        }
        cards['separated-friends'].push({
          id: `separated-friends:${activeUserId}:${key}`,
          userId: leftUserId,
          secondaryUserId: rightUserId,
          socialContext: 'separated-friends',
          bridgeCount: 2,
          eventName: graph.edgeEventNameByKey.get(this.sortedPairKey(activeUserId, leftUserId))
            ?? graph.edgeEventNameByKey.get(this.sortedPairKey(activeUserId, rightUserId))
            ?? 'Inside Network'
        });
      }
    }
    for (const candidateUserId of graphUserIds) {
      if (
        candidateUserId === activeUserId
        || activeNeighborIds.has(candidateUserId)
        || !UserProfileState.isPublicGameProfile(usersById.get(candidateUserId))
      ) {
        continue;
      }
      const candidateNeighbors = graph.neighborsByUserId.get(candidateUserId) ?? new Set<string>();
      const bridgeUserIds = activeNeighbors
        .filter(bridgeUserId => candidateNeighbors.has(bridgeUserId) && !personalBlockBetween(byId[candidateUserId], byId[bridgeUserId]))
        .filter(bridgeUserId => UserProfileState.isInsideNetworkGameProfile(usersById.get(bridgeUserId)))
        .sort(ActivityUtils.compareCodeUnits);
      if (bridgeUserIds.length === 0) {
        continue;
      }
      const bridgeUserId = this.strongestBridgeUserId(bridgeUserIds, usersById);
      cards['friends-in-common'].push({
        id: `friends-in-common:${activeUserId}:${candidateUserId}`,
        userId: candidateUserId,
        socialContext: 'friends-in-common',
        bridgeUserId,
        bridgeCount: bridgeUserIds.length,
        eventName: graph.edgeEventNameByKey.get(this.sortedPairKey(activeUserId, bridgeUserId))
          ?? graph.edgeEventNameByKey.get(this.sortedPairKey(candidateUserId, bridgeUserId))
          ?? 'Friends in Common'
      });
    }
    for (let leftIndex = 0; leftIndex < gameUserIds.length; leftIndex += 1) {
      const leftUserId = gameUserIds[leftIndex];
      if (
        leftUserId === activeUserId
        || activeNeighborIds.has(leftUserId)
        || !UserProfileState.isPublicGameProfile(usersById.get(leftUserId))
      ) {
        continue;
      }
      for (let rightIndex = leftIndex + 1; rightIndex < gameUserIds.length; rightIndex += 1) {
        const rightUserId = gameUserIds[rightIndex];
        if (
          rightUserId === activeUserId
          || activeNeighborIds.has(rightUserId)
          || graph.neighborsByUserId.get(leftUserId)?.has(rightUserId)
          || !UserProfileState.isPublicGameProfile(usersById.get(rightUserId))
          || personalBlockBetween(byId[leftUserId], byId[rightUserId])
        ) {
          continue;
        }
        const [primaryUserId, secondaryUserId] = this.orderedPairUserIds(leftUserId, rightUserId, usersById);
        const key = this.sortedPairKey(primaryUserId, secondaryUserId);
        cards['outside-network'].push({
          id: `outside-network:${activeUserId}:${key}`,
          userId: primaryUserId,
          secondaryUserId
        });
      }
    }
    cards['friends-in-common'].sort((left, right) => {
      const bridgeDelta = (right.bridgeCount ?? 0) - (left.bridgeCount ?? 0);
      if (bridgeDelta !== 0) {
        return bridgeDelta;
      }
      const scoreDelta = this.singleDistanceScore(activeUserId, right, usersById)
        - this.singleDistanceScore(activeUserId, left, usersById);
      return scoreDelta !== 0 ? scoreDelta : left.id.localeCompare(right.id);
    });
    cards['separated-friends'].sort((left, right) => {
      const scoreDelta = this.pairDistanceScore(activeUserId, right, usersById)
        - this.pairDistanceScore(activeUserId, left, usersById);
      return scoreDelta !== 0 ? scoreDelta : left.id.localeCompare(right.id);
    });
    cards['outside-network'].sort((left, right) => {
      const scoreDelta = this.pairDistanceScore(activeUserId, right, usersById)
        - this.pairDistanceScore(activeUserId, left, usersById);
      return scoreDelta !== 0 ? scoreDelta : left.id.localeCompare(right.id);
    });
    this.gameSocialCardsByUserId.set(activeUserId, cards);
  }

  private orderedPairUserIds(
    leftUserId: string,
    rightUserId: string,
    usersById: ReadonlyMap<string, UserDto>
  ): [string, string] {
    const leftUser = usersById.get(leftUserId);
    const rightUser = usersById.get(rightUserId);
    if (leftUser?.gender === 'woman' && rightUser?.gender !== 'woman') {
      return [leftUserId, rightUserId];
    }
    if (rightUser?.gender === 'woman' && leftUser?.gender !== 'woman') {
      return [rightUserId, leftUserId];
    }
    return leftUserId.localeCompare(rightUserId) <= 0
      ? [leftUserId, rightUserId]
      : [rightUserId, leftUserId];
  }

  private pairDistanceScore(
    activeUserId: string,
    card: UserGameSocialCard,
    usersById: ReadonlyMap<string, UserDto>
  ): number {
    const activeUser = usersById.get(activeUserId);
    const leftUser = usersById.get(card.userId.trim());
    const rightUser = usersById.get((card.secondaryUserId ?? '').trim());
    const pairScore = this.distanceBucketScore(leftUser, rightUser);
    const triangleScore = (
      this.distanceBucketScore(activeUser, leftUser)
      + this.distanceBucketScore(activeUser, rightUser)
    ) / 2;
    return pairScore + (triangleScore * 0.35);
  }

  private singleDistanceScore(
    activeUserId: string,
    card: UserGameSocialCard,
    usersById: ReadonlyMap<string, UserDto>
  ): number {
    return this.distanceBucketScore(usersById.get(activeUserId), usersById.get(card.userId.trim()));
  }

  private distanceBucketScore(left: UserDto | undefined, right: UserDto | undefined): number {
    const distanceMeters = this.distanceMeters(left?.locationCoordinates, right?.locationCoordinates);
    if (distanceMeters === null) {
      return 0;
    }
    const bucketIndex = Math.floor(Math.max(0, distanceMeters / 1000) / 5);
    return Math.max(0, 1 - (Math.min(bucketIndex, 12) / 12));
  }

  private distanceMeters(
    left: UserDto['locationCoordinates'] | undefined,
    right: UserDto['locationCoordinates'] | undefined
  ): number | null {
    return ActivityUtils.distanceMeters(left, right);
  }

  private toRadians(value: number): number {
    return ActivityUtils.toRadians(value);
  }

  private strongestBridgeUserId(
    bridgeUserIds: readonly string[],
    usersById: ReadonlyMap<string, UserDto>
  ): string {
    return [...bridgeUserIds]
      .sort((left, right) => {
        const affinityDelta = this.resolveUserAffinity(usersById.get(right)) - this.resolveUserAffinity(usersById.get(left));
        return affinityDelta !== 0 ? affinityDelta : left.localeCompare(right);
      })[0] ?? '';
  }

  private resolveUserAffinity(user: UserDto | undefined): number {
    const value = Number(user?.affinity);
    return Number.isFinite(value) ? Math.max(0, value) : 0;
  }

  private queryAcceptedMemberGraph(): {
    neighborsByUserId: Map<string, Set<string>>;
    edgeEventNameByKey: Map<string, string>;
  } {
    const table = this.normalizeCollection(this.memoryDb.read()[ACTIVITY_MEMBERS_TABLE_NAME]);
    const token = this.gameSocialCardsCacheTokenForTable(table);
    if (this.acceptedMemberGraphCache && this.acceptedMemberGraphCacheToken === token) {
      return this.acceptedMemberGraphCache;
    }
    const graph = this.buildAcceptedMemberGraph(this.acceptedEventMemberGroupsFromTable(table));
    this.acceptedMemberGraphCache = graph;
    this.acceptedMemberGraphCacheToken = token;
    return graph;
  }

  private buildAcceptedMemberGraph(groups: readonly DemoAcceptedEventMemberGroup[]): {
    neighborsByUserId: Map<string, Set<string>>;
    edgeEventNameByKey: Map<string, string>;
  } {
    const neighborsByUserId = new Map<string, Set<string>>();
    const edgeEventNameByKey = new Map<string, string>();
    for (const group of groups) {
      for (let leftIndex = 0; leftIndex < group.userIds.length; leftIndex += 1) {
        for (let rightIndex = leftIndex + 1; rightIndex < group.userIds.length; rightIndex += 1) {
          this.registerAcceptedMemberEdge(
            neighborsByUserId,
            edgeEventNameByKey,
            group.userIds[leftIndex] ?? '',
            group.userIds[rightIndex] ?? '',
            group.eventName
          );
        }
      }
    }
    return { neighborsByUserId, edgeEventNameByKey };
  }

  private registerAcceptedMemberEdge(
    neighborsByUserId: Map<string, Set<string>>,
    edgeEventNameByKey: Map<string, string>,
    leftUserId: string,
    rightUserId: string,
    eventName?: string
  ): void {
    const normalizedLeftUserId = leftUserId.trim();
    const normalizedRightUserId = rightUserId.trim();
    if (!normalizedLeftUserId || !normalizedRightUserId || normalizedLeftUserId === normalizedRightUserId) {
      return;
    }
    if (!neighborsByUserId.has(normalizedLeftUserId)) {
      neighborsByUserId.set(normalizedLeftUserId, new Set<string>());
    }
    if (!neighborsByUserId.has(normalizedRightUserId)) {
      neighborsByUserId.set(normalizedRightUserId, new Set<string>());
    }
    neighborsByUserId.get(normalizedLeftUserId)?.add(normalizedRightUserId);
    neighborsByUserId.get(normalizedRightUserId)?.add(normalizedLeftUserId);
    const key = this.sortedPairKey(normalizedLeftUserId, normalizedRightUserId);
    if (eventName?.trim()) {
      edgeEventNameByKey.set(key, eventName.trim());
    }
  }

  private sortedPairKey(leftUserId: string, rightUserId: string): string {
    return [leftUserId.trim(), rightUserId.trim()].sort((left, right) => left.localeCompare(right)).join(':');
  }

  private gameSocialCardsCacheTokenForTable(table: ActivityMembersRecordCollection): string {
    const latestUpdatedMs = table.ids.reduce((latest, id) => {
      const record = table.byId[id];
      return Math.max(latest, Number.isFinite(Number(record?.updatedMs)) ? Number(record?.updatedMs) : 0);
    }, 0);
    const mingleRevision = Object.values(this.memoryDb.read()[MINGLE_SESSIONS_TABLE_NAME].byId)
      .map(session => `${session.eventId}:${session.revision}`).sort(ActivityUtils.compareCodeUnits).join('|');
    return `${table.ids.length}:${Object.keys(table.idsByOwnerKey).length}:${latestUpdatedMs}:${mingleRevision}`;
  }

  replaceRecordsByOwner(
    owner: ActivityMemberOwnerRef,
    records: readonly ActivityMemberRecord[],
    capacityTotal?: number | null
  ): void {
    const normalizedOwner = this.normalizeOwnerRef(owner);
    if (!normalizedOwner) {
      return;
    }
    this.writeOwnerRecords(normalizedOwner, records, capacityTotal);
  }

  markAcceptedEventMembersRemoved(eventIds: readonly string[], targetUserId: string, nowIso: string): ActivityMemberRecord[] {
    return this.changeEventMemberStatus(eventIds, targetUserId, 'accepted', 'removed', nowIso, 'Removed from this tournament group.');
  }

  updateEventMemberStatus(eventIds: readonly string[], targetUserId: string, expectedStatus: ActivityMemberRecord['status'], nextStatus: ActivityMemberRecord['status'], nowIso: string): ActivityMemberRecord[] {
    return this.changeEventMemberStatus(eventIds, targetUserId, expectedStatus, nextStatus, nowIso, nextStatus === 'disqualified' ? 'Disqualified from this tournament group.' : '');
  }

  normalizeOwnerRef(owner: ActivityMemberOwnerRef | null | undefined): ActivityMemberOwnerRef | null {
    const ownerType = owner?.ownerType;
    const ownerId = owner?.ownerId?.trim() ?? '';
    if ((ownerType !== 'event' && ownerType !== 'subEvent' && ownerType !== 'group' && ownerType !== 'asset' && ownerType !== 'community') || !ownerId) {
      return null;
    }
    return {
      ownerType,
      ownerId
    };
  }

  normalizeOwners(owners: readonly ActivityMemberOwnerRef[]): ActivityMemberOwnerRef[] {
    const next: ActivityMemberOwnerRef[] = [];
    const seen = new Set<string>();
    for (const owner of owners) {
      const normalizedOwner = this.normalizeOwnerRef(owner);
      if (!normalizedOwner) {
        continue;
      }
      const key = this.ownerKey(normalizedOwner);
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      next.push(normalizedOwner);
    }
    return next;
  }

  ownerKey(owner: ActivityMemberOwnerRef): string {
    return `${owner.ownerType}:${owner.ownerId}`;
  }

  private isRecordInOwnerInvolvementScope(
    record: ActivityMemberRecord,
    owner: ActivityMemberOwnerRef
  ): boolean {
    const ownerId = owner.ownerId.trim();
    const recordOwnerId = `${record.ownerId ?? ''}`.trim();
    if (!ownerId || !recordOwnerId) {
      return false;
    }
    if (record.ownerType === owner.ownerType && recordOwnerId === ownerId) {
      return true;
    }
    if (owner.ownerType === 'event') {
      if (record.ownerType === 'event') {
        return recordOwnerId.startsWith(`${ownerId}:slot:`);
      }
      return recordOwnerId.startsWith(`${ownerId}:`);
    }
    if (owner.ownerType === 'subEvent' || owner.ownerType === 'group') {
      return recordOwnerId.startsWith(`${ownerId}:`);
    }
    return false;
  }

  resolveOwnerCapacityTotal(owner: ActivityMemberOwnerRef, acceptedMembers: number): number {
    const ownerKey = this.ownerKey(owner);
    const storedCapacity = this.ownerCapacityByKey.get(ownerKey);
    if (owner.ownerType === 'event') {
      return Math.max(
        acceptedMembers,
        storedCapacity ?? this.resolveEventCapacityTotal(owner.ownerId, acceptedMembers)
      );
    }
    return Math.max(
      acceptedMembers,
      storedCapacity ?? this.parseSampleCapacityLabel(owner.ownerId).capacityTotal ?? 0
    );
  }

  private readRecordsByOwner(
    owner: ActivityMemberOwnerRef,
    options?: ActivityMembersQueryOptions,
    includeDeleted = false
  ): ActivityMemberRecord[] {
    const normalizedOwner = this.normalizeOwnerRef(owner);
    if (!normalizedOwner) {
      return [];
    }
    const ownerKey = this.ownerKey(normalizedOwner);
    const table = this.normalizeCollection(this.memoryDb.read()[ACTIVITY_MEMBERS_TABLE_NAME]);
    return (table.idsByOwnerKey[ownerKey] ?? [])
      .map(id => table.byId[id])
      .filter((record): record is ActivityMemberRecord => Boolean(record))
      .filter(record => includeDeleted || record.status !== 'deleted' && record.status !== 'removed')
      .filter(record => options?.pendingOnly === true ? record.status === 'pending' : true)
      .map(record => this.cloneRecord(record));
  }

  private get localActivityMemberUsers(): UserDto[] {
    return this.localUsersRepository.queryAllUsers() as UserDto[];
  }

  private writeOwnerRecords(
    owner: ActivityMemberOwnerRef,
    records: readonly ActivityMemberRecord[],
    capacityTotal?: number | null
  ): void {
    const normalizedOwner = this.normalizeOwnerRef(owner);
    if (!normalizedOwner) {
      return;
    }
    const ownerKey = this.ownerKey(normalizedOwner);
    const normalizedRecords = records.map(record => ({
      ...this.cloneRecord(record),
      ownerType: normalizedOwner.ownerType,
      ownerId: normalizedOwner.ownerId,
      ownerKey
    }));

    this.memoryDb.write(state => {
      const table = this.normalizeCollection(state[ACTIVITY_MEMBERS_TABLE_NAME]);
      const nextById = { ...table.byId };
      const nextIds: string[] = [];
      const nextIdsByOwnerKey = this.cloneOwnerKeyIndex(table.idsByOwnerKey);

      for (const id of table.ids) {
        const current = table.byId[id];
        if (current?.ownerKey === ownerKey) {
          delete nextById[id];
          continue;
        }
        nextIds.push(id);
      }

      delete nextIdsByOwnerKey[ownerKey];

      for (const record of normalizedRecords) {
        nextById[record.id] = this.cloneRecord(record);
        nextIds.push(record.id);
        const ownerBucket = nextIdsByOwnerKey[ownerKey] ?? [];
        ownerBucket.push(record.id);
        nextIdsByOwnerKey[ownerKey] = ownerBucket;
      }

      const group = normalizedOwner.ownerType === 'community' ? state.communityGroups.byId[normalizedOwner.ownerId] : null;
      const pendingDelta = group ? normalizedRecords.filter(member => member.status === 'pending').length
        - (table.idsByOwnerKey[ownerKey] ?? []).filter(id => table.byId[id]?.status === 'pending').length : 0;
      const groupChanged = group && (pendingDelta !== 0 || normalizedRecords.length !== (table.idsByOwnerKey[ownerKey] ?? []).length
        || normalizedRecords.some(member => {
          const previous = table.byId[member.id];
          return !previous || member.updatedAtIso !== previous.updatedAtIso || member.status !== previous.status
            || member.role !== previous.role || member.organizerOnly !== previous.organizerOnly || member.votingEligible !== previous.votingEligible;
        }));
      const nextState = {
        ...state,
        ...(group && groupChanged ? { communityGroups: { ...state.communityGroups, byId: { ...state.communityGroups.byId,
          [group.id]: { ...group, updatedAtIso: new Date().toISOString(), pendingMembers: Math.max(0, (group.pendingMembers ?? 0) + pendingDelta), version: group.version + 1 }
        } } } : {}),
        [ACTIVITY_MEMBERS_TABLE_NAME]: {
          byId: nextById,
          ids: nextIds,
          idsByOwnerKey: nextIdsByOwnerKey
        }
      };
      return group ? LocalActivityMembersRepository.withGroupCounterWrite(nextState, new Set([
        ...normalizedRecords.map(m => m.userId), ...(table.idsByOwnerKey[ownerKey] ?? []).map(id => table.byId[id].userId)
      ])) : nextState;
    });

    const acceptedMembers = normalizedRecords
      .filter(record => record.status === 'accepted' && record.organizerOnly !== true)
      .length;
    const pendingMembers = normalizedRecords.filter(record => record.status === 'pending').length;
    const resolvedCapacityTotal = Math.max(
      acceptedMembers,
      this.normalizeMemberCount(capacityTotal) ?? this.resolveOwnerCapacityTotal(normalizedOwner, acceptedMembers)
    );
    this.ownerCapacityByKey.set(ownerKey, resolvedCapacityTotal);
    if (normalizedOwner.ownerType === 'event') {
      this.syncSingleEventMemberCounts(normalizedOwner.ownerId, {
        acceptedMembers,
        pendingMembers,
        capacityTotal: resolvedCapacityTotal
      });
    }
  }

  private syncSingleEventMemberCounts(
    eventId: string,
    counts: { acceptedMembers: number; pendingMembers: number; capacityTotal: number }
  ): void {
    const normalizedEventId = eventId.trim();
    if (!normalizedEventId) {
      return;
    }
    this.memoryDb.write(state => {
      const table = state[EVENTS_TABLE_NAME];
      const nextById = { ...table.byId };
      let changed = false;

      for (const id of table.ids) {
        const current = table.byId[id];
        if (!current || current.id !== normalizedEventId) {
          continue;
        }
        nextById[id] = {
          ...current,
          acceptedMembers: counts.acceptedMembers,
          pendingMembers: counts.pendingMembers,
          capacityTotal: Math.max(counts.acceptedMembers, counts.capacityTotal)
        };
        changed = true;
      }

      if (!changed) {
        return state;
      }

      return {
        ...state,
        [EVENTS_TABLE_NAME]: {
          byId: nextById,
          ids: [...table.ids]
        }
      };
    });
  }

  private normalizeCollection(
    table: ActivityMembersRecordCollection
  ): ActivityMembersRecordCollection {
    const nextById = { ...(table.byId ?? {}) };
    const nextIds = Array.isArray(table.ids) ? table.ids.map(id => String(id)) : [];
    const nextIdsByOwnerKey = this.cloneOwnerKeyIndex(table.idsByOwnerKey);

    for (const id of nextIds) {
      const record = nextById[id];
      const ownerKey = typeof record?.ownerKey === 'string' ? record.ownerKey.trim() : '';
      if (!ownerKey) {
        continue;
      }
      const ownerBucket = nextIdsByOwnerKey[ownerKey];
      if (!ownerBucket) {
        nextIdsByOwnerKey[ownerKey] = [id];
      } else if (!ownerBucket.includes(id)) {
        ownerBucket.push(id);
      }
    }

    return {
      byId: nextById,
      ids: nextIds,
      idsByOwnerKey: nextIdsByOwnerKey
    };
  }

  private cloneOwnerKeyIndex(index: Record<string, string[] | readonly string[] | undefined> | undefined): Record<string, string[]> {
    const next: Record<string, string[]> = {};
    for (const [ownerKey, ids] of Object.entries(index ?? {})) {
      if (!ownerKey.trim() || !Array.isArray(ids)) {
        continue;
      }
      next[ownerKey] = ids.map(id => String(id));
    }
    return next;
  }

  private resolveEventCapacityTotal(eventId: string, acceptedMembers: number): number {
    const sampleCapacity = this.parseSampleCapacityLabel(eventId).capacityTotal ?? 0;
    return Math.max(acceptedMembers, sampleCapacity, 4);
  }

  private parseSampleCapacityLabel(eventId: string): { acceptedMembers: number | null; capacityTotal: number | null } {
    const normalizedEventId = eventId.trim();
    if (!normalizedEventId) {
      return { acceptedMembers: null, capacityTotal: null };
    }
    const table = this.memoryDb.read()[EVENTS_TABLE_NAME];
    const record = table.ids
      .map(id => table.byId[id])
      .filter((value): value is ActivityEventRecord => Boolean(value))
      .find(value => value.id === normalizedEventId);
    if (!record) {
      return { acceptedMembers: null, capacityTotal: null };
    }
    return {
      acceptedMembers: this.normalizeMemberCount(record.acceptedMembers),
      capacityTotal: this.normalizeMemberCount(record.capacityTotal)
    };
  }

  private cloneRecord(record: ActivityMemberRecord): ActivityMemberRecord {
    return {
      ...record,
      profile: record.profile ? { ...record.profile } : record.profile
    };
  }

  private normalizeMemberCount(value: unknown): number | null {
    if (!Number.isFinite(Number(value))) {
      return null;
    }
    return Math.max(0, Math.trunc(Number(value)));
  }
}
