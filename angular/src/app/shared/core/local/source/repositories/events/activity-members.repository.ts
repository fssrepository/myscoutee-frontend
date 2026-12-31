import { communityMemberId } from '../../entity/groups/community-group.entity';
import { personalBlockBetween } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/accounts/user.entity';
import { ActivityUtils } from '../../../../base/activity-utils';
import type { WorkspaceMemorySchema } from '../../../common/workspace-memory.schema';
import { GROUP_COUNTER_BUCKETS, groupMembershipBucket } from '../../../../contracts/groups/community-group.interface';
import { MINGLE_SESSIONS_TABLE_NAME } from '../../entity/events/mingle.entity';
import { EVENTS_TABLE_NAME } from '../../entity/events/event.entity';
import { Injectable, inject } from '@angular/core';

import type { UserDto } from '../../../../contracts/accounts/workspace-user.interface';
import type {
  ActivityMemberCounts,
  ActivityMembersSummaryDto,
  ActivityMemberOwnerRef,
  ActivityMembersQueryOptions,
  UserGameMode,
  UserGameSocialCard
} from '../../../../contracts/common/activity.interface';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import { eventIndex, retainEventIndex } from './event-record-index';

import { ACTIVITY_MEMBERS_TABLE_NAME, type ActivityMemberRecord, type ActivityMembersRecordCollection } from '../../entity/common/activity.entity';
import { UserProfileState } from '../../../../common/user-profile-state';
import { WorkspaceUsersRepository } from '../accounts/workspace-users.repository';

interface DemoAcceptedEventMemberGroup {
  eventId: string;
  eventName: string;
  userIds: string[];
}

interface AcceptedMemberGraph {
  neighborsByUserId: Map<string, Set<string>>;
  edgeEventNameByKey: Map<string, string>;
}

type LocalGameSocialMode = Extract<UserGameMode, 'outside-network' | 'friends-in-common' | 'separated-friends'>;
type LocalGameSocialCardsByMode = Partial<Record<LocalGameSocialMode, UserGameSocialCard[]>>;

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
    const currentTable = this.memoryDb.read()[ACTIVITY_MEMBERS_TABLE_NAME];
    const affected: ActivityMemberRecord[] = [];
    normalizedEventIds.forEach(eventId => {
      currentTable.idsByOwnerKey[`event:${eventId}`]?.forEach(id => {
        const record = currentTable.byId[id];
        if (record?.userId.trim() === normalizedTargetUserId && record.status === expectedStatus)
          affected.push(this.cloneRecord(record));
      });
    });
    if (affected.length === 0) {
      return [];
    }
    const updatedMs = Date.parse(nowIso) || Date.now();
    this.memoryDb.write(state => {
      const table = state[ACTIVITY_MEMBERS_TABLE_NAME];
      const nextById = { ...table.byId };
      for (const record of affected) {
        const id = record.id;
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
    const members = state.activityMembers;
    for (const id of accounts ?? state.users.ids) {
      const user = byId[id];
      if (user && !user.workspaceGroupId) counts.set(id, Object.fromEntries(GROUP_COUNTER_BUCKETS.map(bucket => [`groups_${bucket}`, 0])));
    }
    for (const groupId of state.communityGroups.ids) {
      const group = state.communityGroups.byId[groupId];
      if (!group) continue;
      for (const id of members.idsByOwnerKey[`community:${groupId}`] ?? []) {
        const member = members.byId[id];
        const values = member && counts.get(member.userId);
        if (!values) continue;
        const restorable = member.status === 'blocked' || member.status === 'deleted' && !member.requestKind
          && member.communityAction === 'remove' && member.communityActor === member.userId;
        if (restorable) values['groups_trash']++;
        else if (group.lifecycleStatus !== 'deleted' && (member.status === 'accepted' || member.status === 'pending')) {
          const bucket = groupMembershipBucket({ role: member.role, membershipStatus: member.status, requestKind: member.requestKind });
          values[`groups_${bucket}`]++;
        }
      }
    }
    for (const [id, values] of counts) byId[id] = { ...byId[id], menuCounters: { ...byId[id].menuCounters, ...values } };
    return { ...state, users: { ...state.users, byId } };
  }
  private readonly memoryDb = inject(WorkspaceLocalMemoryDb);
  private readonly localUsersRepository = inject(WorkspaceUsersRepository);
  private readonly ownerCapacityByKey = new Map<string, number>();
  private readonly countsByTable = new WeakMap<ActivityMembersRecordCollection, Map<string, {
    accepted: Set<string>; pending: Set<string>; acceptedRecords: number; rosterSize: number; hasAdmin: boolean;
    eventMembers?: Map<string, ActivityMemberRecord>;
  }>>();
  private cardUsers?: WorkspaceMemorySchema['users'];
  private acceptedMemberGraphCache: AcceptedMemberGraph & {
    members: ActivityMembersRecordCollection;
    sessions: WorkspaceMemorySchema[typeof MINGLE_SESSIONS_TABLE_NAME];
    events: WorkspaceMemorySchema[typeof EVENTS_TABLE_NAME];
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

  peekCountsByOwner(owner: ActivityMemberOwnerRef): ActivityMemberCounts | null {
    const normalized = this.normalizeOwnerRef(owner);
    if (!normalized) return null;
    const counts = this.ownerCounts(normalized);
    return {
      ...normalized,
      acceptedMembers: counts.accepted.size,
      pendingMembers: counts.pending.size,
      capacityTotal: this.resolveOwnerCapacityTotal(normalized, counts.acceptedRecords)
    };
  }

  peekSummaryByOwner(owner: ActivityMemberOwnerRef): ActivityMembersSummaryDto | null {
    const counts = this.peekCountsByOwner(owner);
    if (!counts) return null;
    const { accepted, pending } = this.ownerCounts(counts);
    return { ...counts, acceptedMemberUserIds: [...accepted], pendingMemberUserIds: [...pending] };
  }

  private ownerCounts(normalized: ActivityMemberOwnerRef, includeMembers = false) {
    const table = this.memoryDb.read()[ACTIVITY_MEMBERS_TABLE_NAME];
    const key = this.ownerKey(normalized);
    let byOwner = this.countsByTable.get(table);
    if (!byOwner) {
      byOwner = new Map();
      this.countsByTable.set(table, byOwner);
    }
    let counts = byOwner.get(key);
    if (!counts || (includeMembers && !counts.eventMembers)) {
      // Summaries count distinct users, but the capacity floor counts accepted records.
      const accepted = new Set<string>();
      const pending = new Set<string>();
      const eventMembers = includeMembers ? new Map<string, ActivityMemberRecord>() : undefined;
      let acceptedRecords = 0;
      let rosterSize = 0;
      let hasAdmin = false;
      for (const id of table.idsByOwnerKey[key] ?? []) {
        const record = table.byId[id];
        if (!record || record.ownerType !== normalized.ownerType || record.ownerId.trim() !== normalized.ownerId) continue;
        const userId = record.userId.trim();
        // Keep the first visible row in owner order, including older noncanonical member IDs.
        if (eventMembers && record.status !== 'deleted' && record.status !== 'removed' && !eventMembers.has(userId)) {
          eventMembers.set(userId, record);
        }
        if (record.status === 'accepted') {
          // A group member remains on the roster even when only organizing.
          rosterSize++;
          if (record.role === 'Admin') hasAdmin = true;
          if (record.organizerOnly === true) continue;
          acceptedRecords++;
          if (userId) accepted.add(userId);
        } else if (record.status === 'pending' && userId) {
          pending.add(userId);
        }
      }
      counts = { accepted, pending, acceptedRecords, rosterSize, hasAdmin, eventMembers };
      byOwner.set(key, counts);
    }
    return counts;
  }

  eventMembership(eventId: string, userId: string): Readonly<ActivityMemberRecord> | undefined {
    return this.ownerCounts({ ownerType: 'event', ownerId: eventId }, true).eventMembers!.get(userId);
  }

  communityMemberCounts(groupId: string): Readonly<{ rosterSize: number; hasAdmin: boolean }> {
    return this.ownerCounts({ ownerType: 'community', ownerId: groupId });
  }

  communityMembership(groupId: string, userId: string): ActivityMemberRecord | undefined {
    const record = this.memoryDb.read()[ACTIVITY_MEMBERS_TABLE_NAME].byId[communityMemberId(groupId, userId)];
    return record?.ownerId === groupId && record.userId === userId ? record : undefined;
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
    const result = new Map<string, ActivityMemberRecord[]>();
    if (normalizedOwners.length === 0) {
      return result;
    }
    const table = this.memoryDb.read()[ACTIVITY_MEMBERS_TABLE_NAME];
    for (const owner of normalizedOwners) {
      const ownerKey = this.ownerKey(owner);
      result.set(ownerKey, (table.idsByOwnerKey[ownerKey] ?? [])
        .map(id => table.byId[id])
        .filter((record): record is ActivityMemberRecord => Boolean(record))
        .map(record => this.cloneRecord(record)));
    }
    return result;
  }

  queryInvolvementRecordsByOwnerAndUsers(
    owner: ActivityMemberOwnerRef,
    userIds: readonly string[]
  ): Map<string, ActivityMemberRecord[]> {
    const normalizedOwner = this.normalizeOwnerRef(owner);
    const result = new Map<string, ActivityMemberRecord[]>();
    userIds.forEach(id => {
      const key = id.trim();
      if (key) result.set(key, []);
    });
    if (!normalizedOwner || !result.size) return result;
    const table = this.memoryDb.read()[ACTIVITY_MEMBERS_TABLE_NAME];
    const collect = (key: string) => {
      table.idsByOwnerKey[key]?.forEach(id => {
        const record = table.byId[id];
        if (record && record.status !== 'deleted') result.get(record.userId.trim())?.push(this.cloneRecord(record));
      });
    };
    const key = this.ownerKey(normalizedOwner);
    collect(key);
    const { ownerType, ownerId } = normalizedOwner;
    if (ownerType === 'event' || ownerType === 'subEvent' || ownerType === 'group') {
      // Only event slots may be nested below another event. Other child owners use the parent ID prefix.
      Object.keys(table.idsByOwnerKey).forEach(child => {
        const prefix = ownerType === 'event' && child.startsWith('event:') ? `${ownerId}:slot:` : `${ownerId}:`;
        if (child.startsWith(prefix, child.indexOf(':') + 1)) collect(child);
      });
    }
    for (const records of result.values()) {
      records.sort((left, right) => {
        const actionDelta = (left.actionAtIso ?? '').localeCompare(right.actionAtIso ?? '');
        return actionDelta !== 0 ? actionDelta : this.ownerKey(left).localeCompare(this.ownerKey(right));
      });
    }
    return result;
  }

  hasAcceptedParticipant(ownerType: ActivityMemberOwnerRef['ownerType'], ownerId: string, userId: string): boolean {
    const owner = this.normalizeOwnerRef({ ownerType, ownerId });
    if (!owner || !userId.trim()) return false;
    // Generated slots and groups often have no roster. Do not retain empty sets for them.
    const table = this.memoryDb.read()[ACTIVITY_MEMBERS_TABLE_NAME];
    return !!table.idsByOwnerKey[this.ownerKey(owner)]?.length && this.ownerCounts(owner).accepted.has(userId.trim());
  }

  queryAcceptedOwnerIdsByUserAndOwners(
    ownerType: ActivityMemberOwnerRef['ownerType'],
    ownerIds: readonly string[],
    userId: string
  ): Set<string> {
    const accepted = new Set<string>();
    for (const id of ownerIds) {
      if (this.hasAcceptedParticipant(ownerType, id, userId)) accepted.add(id.trim());
    }
    return accepted;
  }

  queryGameSocialCards(activeUserId: string, mode: LocalGameSocialMode, friendIds: readonly string[] = []): UserGameSocialCard[] {
    const normalizedUserId = activeUserId.trim();
    if (!normalizedUserId) {
      return [];
    }
    const graph = this.queryAcceptedMemberGraph();
    if (friendIds.length && mode !== 'outside-network') {
      return this.buildGameSocialCards(normalizedUserId, mode, graph, friendIds);
    }
    const users = this.localUsersRepository.usersTable();
    if (this.cardUsers !== users) {
      this.cardUsers = users;
      this.gameSocialCardsByUserId.clear();
    }
    const modes = this.gameSocialCardsByUserId.get(normalizedUserId) ?? {};
    const cards = modes[mode] ??= this.buildGameSocialCards(normalizedUserId, mode, graph);
    this.gameSocialCardsByUserId.set(normalizedUserId, modes);
    return cards.map(card => ({ ...card }));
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
      if (!record || record.status !== 'accepted' || !record.userId.trim()
        || !['event', 'subEvent', 'group'].includes(record.ownerType)
        || mingleEvents.has(record.ownerId.split(':mingle-round-')[0])) continue;
      const eventId = this.ownerKey(record);
      const userId = record.userId.trim();
      const group = groupsByEventId.get(eventId) ?? {
        eventName: record.metWhere?.trim() || eventId,
        userIds: new Set<string>()
      };
      group.userIds.add(userId);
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

  private buildGameSocialCards(
    activeUserId: string, mode: LocalGameSocialMode,
    graph: AcceptedMemberGraph, selected: readonly string[] = []
  ): UserGameSocialCard[] {
    const cards: UserGameSocialCard[] = [];
    const { byId } = this.localUsersRepository.usersTable();
    const viewer = byId[activeUserId];
    const usersById = new Map(this.localActivityMemberUsers
      .filter(user => viewer && !personalBlockBetween(viewer, byId[user.id]))
      .map(user => [user.id, user] as const));
    if (!UserProfileState.isPublicGameProfile(usersById.get(activeUserId))) return cards;
    const activeNeighbors = [...(graph.neighborsByUserId.get(activeUserId) ?? new Set<string>())]
      .filter(userId => userId !== activeUserId)
      .filter(userId => UserProfileState.isInsideNetworkGameProfile(usersById.get(userId)))
      .sort(ActivityUtils.compareCodeUnits);
    const activeNeighborIds = new Set(activeNeighbors);
    if (selected.some(id => !activeNeighborIds.has(id))) return cards;

    if (mode === 'separated-friends') {
      // A selected pair has just one possible combination. One selected friend anchors the pair.
      const anchor = selected[0];
      const partners = selected.length === 2 ? selected : activeNeighbors;
      const starts = anchor ? 1 : partners.length;
      for (let i = 0; i < starts; i++) {
        const first = anchor ?? partners[i];
        for (let j = anchor ? 0 : i + 1; j < partners.length; j++) {
          const second = partners[j];
          if (first === second) continue;
          const [leftUserId, rightUserId] = first < second ? [first, second] : [second, first];
          const key = this.sortedPairKey(leftUserId, rightUserId);
          if (graph.neighborsByUserId.get(leftUserId)?.has(rightUserId)
            || personalBlockBetween(byId[leftUserId], byId[rightUserId])) {
            continue;
          }
          cards.push({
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
    } else if (mode === 'friends-in-common') {
      const bridge = selected[0];
      const candidates = bridge ? graph.neighborsByUserId.get(bridge)! : graph.neighborsByUserId.keys();
      for (const candidateUserId of candidates) {
        if (
          candidateUserId === activeUserId
          || activeNeighborIds.has(candidateUserId)
          || !UserProfileState.isPublicGameProfile(usersById.get(candidateUserId))
        ) {
          continue;
        }
        const candidateNeighbors = graph.neighborsByUserId.get(candidateUserId)!;
        const bridgeUserIds = [...candidateNeighbors]
          .filter(id => activeNeighborIds.has(id) && !personalBlockBetween(byId[candidateUserId], byId[id]));
        if (!bridgeUserIds.length || (bridge && !bridgeUserIds.includes(bridge))) continue;
        const bridgeUserId = bridge ?? this.strongestBridgeUserId(bridgeUserIds, usersById);
        cards.push({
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
    } else {
      const gameUserIds = [...usersById.keys()].sort(ActivityUtils.compareCodeUnits);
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
          cards.push({
            id: `outside-network:${activeUserId}:${key}`,
            userId: primaryUserId,
            secondaryUserId
          });
        }
      }
    }
    if (cards.length < 2) return cards;
    // Distance calculation is more expensive than comparing the resulting scores.
    const single = mode === 'friends-in-common';
    return cards.map(card => ({
      card,
      score: single ? this.singleDistanceScore(activeUserId, card, usersById) : this.pairDistanceScore(activeUserId, card, usersById)
    })).sort((left, right) =>
      (single ? right.card.bridgeCount! - left.card.bridgeCount! : 0)
      || right.score - left.score || left.card.id.localeCompare(right.card.id)
    ).map(entry => entry.card);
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
    const rightUser = usersById.get(card.secondaryUserId!.trim());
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
    const distanceMeters = ActivityUtils.distanceMeters(left?.locationCoordinates, right?.locationCoordinates);
    if (distanceMeters === null) {
      return 0;
    }
    const bucketIndex = Math.floor(Math.max(0, distanceMeters / 1000) / 5);
    return Math.max(0, 1 - (Math.min(bucketIndex, 12) / 12));
  }

  private strongestBridgeUserId(
    bridgeUserIds: readonly string[],
    usersById: ReadonlyMap<string, UserDto>
  ): string {
    return [...bridgeUserIds]
      .sort((left, right) => {
        const affinityDelta = this.resolveUserAffinity(usersById.get(right)) - this.resolveUserAffinity(usersById.get(left));
        return affinityDelta !== 0 ? affinityDelta : left.localeCompare(right);
      })[0];
  }

  private resolveUserAffinity(user: UserDto | undefined): number {
    const value = Number(user?.affinity);
    return Number.isFinite(value) ? Math.max(0, value) : 0;
  }

  private queryAcceptedMemberGraph() {
    const state = this.memoryDb.read();
    const members = state[ACTIVITY_MEMBERS_TABLE_NAME];
    const sessions = state[MINGLE_SESSIONS_TABLE_NAME];
    const events = state[EVENTS_TABLE_NAME];
    const cached = this.acceptedMemberGraphCache;
    if (cached && cached.members === members && cached.sessions === sessions && cached.events === events) return cached;
    this.gameSocialCardsByUserId.clear();
    const graph = this.buildAcceptedMemberGraph(this.acceptedEventMemberGroupsFromTable(members));
    this.acceptedMemberGraphCache = { members, sessions, events, ...graph };
    return this.acceptedMemberGraphCache;
  }

  private buildAcceptedMemberGraph(groups: readonly DemoAcceptedEventMemberGroup[]): AcceptedMemberGraph {
    const neighborsByUserId = new Map<string, Set<string>>();
    const edgeEventNameByKey = new Map<string, string>();
    for (const group of groups) {
      for (let leftIndex = 0; leftIndex < group.userIds.length; leftIndex += 1) {
        for (let rightIndex = leftIndex + 1; rightIndex < group.userIds.length; rightIndex += 1) {
          this.registerAcceptedMemberEdge(
            neighborsByUserId,
            edgeEventNameByKey,
            group.userIds[leftIndex],
            group.userIds[rightIndex],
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
    eventName: string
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
    if (eventName.trim()) {
      edgeEventNameByKey.set(key, eventName.trim());
    }
  }

  private sortedPairKey(leftUserId: string, rightUserId: string): string {
    return [leftUserId.trim(), rightUserId.trim()].sort((left, right) => left.localeCompare(right)).join(':');
  }

  replaceRecordsByOwner(
    owner: ActivityMemberOwnerRef,
    records: readonly ActivityMemberRecord[],
    capacityTotal?: number | null
  ): void {
    this.writeOwnerRecords(owner, records, capacityTotal);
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
    const table = this.memoryDb.read()[ACTIVITY_MEMBERS_TABLE_NAME];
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
      const table = state[ACTIVITY_MEMBERS_TABLE_NAME];
      const nextById = { ...table.byId };
      const previousIds = table.idsByOwnerKey[ownerKey] ?? [];
      const replaced = new Set(previousIds);
      const nextIds = replaced.size ? table.ids.filter(id => !replaced.has(id)) : table.ids.slice();
      const nextIdsByOwnerKey = { ...table.idsByOwnerKey };
      previousIds.forEach(id => { delete nextById[id]; });
      delete nextIdsByOwnerKey[ownerKey];

      for (const record of normalizedRecords) {
        nextById[record.id] = record;
        nextIds.push(record.id);
        const ownerBucket = nextIdsByOwnerKey[ownerKey] ?? [];
        ownerBucket.push(record.id);
        nextIdsByOwnerKey[ownerKey] = ownerBucket;
      }

      const group = normalizedOwner.ownerType === 'community' ? state.communityGroups.byId[normalizedOwner.ownerId] : null;
      const pendingDelta = group ? normalizedRecords.filter(member => member.status === 'pending').length
        - previousIds.filter(id => table.byId[id]?.status === 'pending').length : 0;
      const groupChanged = group && (pendingDelta !== 0 || normalizedRecords.length !== previousIds.length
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
        ...normalizedRecords.map(m => m.userId), ...previousIds.map(id => table.byId[id].userId)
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
    const table = this.memoryDb.read()[EVENTS_TABLE_NAME];
    const keys = eventIndex(table).byEvent.get(eventId);
    if (!keys) return;
    const capacityTotal = Math.max(counts.acceptedMembers, counts.capacityTotal);
    let byId: typeof table.byId | undefined;
    for (const key of keys) {
      const current = table.byId[key];
      if (current.acceptedMembers === counts.acceptedMembers && current.pendingMembers === counts.pendingMembers
          && current.capacityTotal === capacityTotal) continue;
      byId ??= { ...table.byId };
      byId[key] = { ...current, ...counts, capacityTotal };
    }
    if (!byId) return;
    const next = { ...table, byId };
    this.memoryDb.write(state => ({ ...state, [EVENTS_TABLE_NAME]: next }));
    retainEventIndex(table, this.memoryDb.read()[EVENTS_TABLE_NAME]);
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
    const key = eventIndex(table).byEvent.get(normalizedEventId)?.[0];
    const record = key === undefined ? undefined : table.byId[key];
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
