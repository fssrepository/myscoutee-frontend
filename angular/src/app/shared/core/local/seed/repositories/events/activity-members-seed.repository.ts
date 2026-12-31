import { CONTACTS_TABLE_NAME } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/accounts/profile.entity';
import { LocalActivityMembersBuilder } from '../../../source/mappers/common/activity.mapper';
import { eventIndex } from '../../../source/repositories/events/event-record-index';
import { syncEventChatRequests } from '../../../source/repositories/events/event-chat-requests';
import { UiDateUtils } from '@fssrepository/myscoutee-components';
import { EVENTS_TABLE_NAME } from '../../../source/entity/events/event.entity';
import type { ActivityEventRecordCollection } from '../../../source/entity/events/event.entity';
import { USERS_TABLE_NAME } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/accounts/user.entity';
import { type UsersRecordCollection } from '../../../source/entity/accounts/workspace-user.entity';
import { Injectable, inject } from '@angular/core';
import { environment } from '../../../../../../../environments/environment';

import { ActivityUtils } from '../../../../base/activity-utils';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import type { UserDto } from '../../../../contracts/accounts/workspace-user.interface';
import type { WorkspaceUserRecord } from '../../../source/entity/accounts/workspace-user.entity';
import { ACTIVITY_MEMBERS_TABLE_NAME, type ActivityMemberRecord, type ActivityMembersRecordCollection } from '../../../source/entity/common/activity.entity';
import {
  ASSETS_TABLE_NAME,
  type AssetMemberRequestRecord,
  type AssetRecord
} from '../../../source/entity/assets/asset.entity';
import type { ActivityEventRecord } from '../../../../contracts/common/activity.interface';
import { UserProfileState } from '../../../../common/user-profile-state';

import { SeedAssetBuilder, SeedEventBuilder, SeedEventsBuilder } from '../../builders';
import { SEED_SCHEDULE_REFERENCE_DATE } from '../../seed-constants';
import type { ActivityMemberOwnerRef } from '../../../../contracts/common/activity.interface';
import type * as ActivityContracts from '../../../../contracts/common/activity.interface';

interface ExplicitSeedMemberUserIds {
  accepted: string[];
  pending: string[];
}

@Injectable({
  providedIn: 'root'
})
export class SeedActivityMembersRepository {
  private static readonly MAX_BOOTSTRAP_RECORDS = 5000;
  private static readonly MAX_SEEDED_ASSETS_PER_USER = 2;
  private static readonly MEMBER_MET_PLACES = [
    'Coffee Social',
    'Workshop',
    'Gallery Evening',
    'Trail Weekend',
    'Game Night'
  ];

  private readonly memoryDb = inject(WorkspaceLocalMemoryDb);
  private lastSeedToken = '';

  seedDefaults(
    ownerUserIds?: readonly string[],
    assetsByUserId?: ReadonlyMap<string, readonly AssetRecord[]>,
    seedUsers: readonly WorkspaceUserRecord[] = []
  ): void {
    const state = this.memoryDb.read();
    const users = this.resolveSeedUsers(seedUsers, state[USERS_TABLE_NAME]);
    const normalizedOwnerUserIds = Array.from(new Set(
      (ownerUserIds ?? users.map(user => user.id))
        .map(userId => `${userId ?? ''}`.trim())
        .filter(userId => userId.length > 0)
    ));
    const eventsTable = state[EVENTS_TABLE_NAME];
    const currentTable = state[ACTIVITY_MEMBERS_TABLE_NAME];
    const seedToken = [
      eventsTable.ids.length,
      currentTable.ids.length,
      Object.keys(currentTable.idsByOwnerKey).length,
      normalizedOwnerUserIds.join('|')
    ].join(':');

    if (this.lastSeedToken === seedToken) {
      return;
    }

    const userIndex = ActivityUtils.indexAssetRequestUsers(users);
    const usersById = userIndex.byId;
    const desiredOwners = new Map<string, ActivityMemberRecord[]>();
    const preferredEvents = this.computePreferredEventRecords(eventsTable);
    let explicitUserIdsByEventId: Map<string, ExplicitSeedMemberUserIds> | undefined;
    for (const event of preferredEvents) {
      if (Object.hasOwn(currentTable.idsByOwnerKey, `event:${event.id}`)) continue;
      explicitUserIdsByEventId ??= this.buildExplicitSeedMemberUserIdsByEventId();
      this.setDesiredOwner(desiredOwners,
        this.buildSeededRecordsForEvent(event, users, usersById, explicitUserIdsByEventId));
    }
    this.setDesiredOwner(desiredOwners, this.buildSeededHomeSocialBridgeRecords(users, usersById));
    this.setDesiredOwner(
      desiredOwners,
      this.buildSeededTournamentGroupMemberRecords(preferredEvents, desiredOwners, currentTable)
    );
    for (const userId of normalizedOwnerUserIds) {
      this.setDesiredOwner(desiredOwners, this.buildSeededAssetOwnerRecordsForUser(
        userId,
        assetsByUserId?.get(userId) ?? SeedAssetBuilder.ownedAssets(state[ASSETS_TABLE_NAME], userId),
        users,
        userIndex,
        currentTable
      ));
    }

    const finalTable = this.mergeDesiredOwners(currentTable, desiredOwners);
    this.memoryDb.write(currentState => ({
      ...currentState,
      [ACTIVITY_MEMBERS_TABLE_NAME]: finalTable,
      [EVENTS_TABLE_NAME]: this.syncEventSummariesFromMembers(eventsTable, finalTable),
      [CONTACTS_TABLE_NAME]: syncEventChatRequests(currentState[CONTACTS_TABLE_NAME], preferredEvents, finalTable)
    }));
    this.lastSeedToken = [
      eventsTable.ids.length,
      finalTable.ids.length,
      Object.keys(finalTable.idsByOwnerKey).length,
      normalizedOwnerUserIds.join('|')
    ].join(':');
  }

  private resolveSeedUsers(
    seedUsers: readonly WorkspaceUserRecord[],
    usersTable: UsersRecordCollection
  ): UserDto[] {
    const source = seedUsers.length > 0
      ? seedUsers
      : usersTable.ids
        .map(id => usersTable.byId[id])
        .filter((user): user is UserDto => Boolean(user));
    return source
      .map(user => ({ ...user, images: [...(user.images ?? [])] }));
  }

  private setDesiredOwner(
    desiredOwners: Map<string, ActivityMemberRecord[]>,
    records: readonly ActivityMemberRecord[]
  ): void {
    for (const record of records) {
      const ownerKey = record.ownerKey;
      const bucket = desiredOwners.get(ownerKey) ?? [];
      bucket.push(record);
      desiredOwners.set(ownerKey, bucket);
    }
  }

  private mergeDesiredOwners(
    currentTable: ActivityMembersRecordCollection,
    desiredOwners: ReadonlyMap<string, readonly ActivityMemberRecord[]>
  ): ActivityMembersRecordCollection {
    let next = currentTable;
    for (const [ownerKey, records] of desiredOwners) {
      // Hydration indexes every stored record, including deliberately empty owner buckets.
      if (Object.hasOwn(currentTable.idsByOwnerKey, ownerKey)) continue;
      if (!ownerKey.startsWith('event:')
        && next.ids.length + records.length > SeedActivityMembersRepository.MAX_BOOTSTRAP_RECORDS) continue;
      if (next === currentTable) {
        next = { byId: { ...currentTable.byId }, ids: [...currentTable.ids], idsByOwnerKey: { ...currentTable.idsByOwnerKey } };
      }
      const ids: string[] = [];
      for (const record of records) {
        next.byId[record.id] = this.cloneRecord(record);
        next.ids.push(record.id);
        ids.push(record.id);
      }
      next.idsByOwnerKey[ownerKey] = ids;
    }
    return next;
  }

  private buildSeededRecordsForEvent(
    record: ActivityEventRecord,
    users: readonly UserDto[],
    usersById: ReadonlyMap<string, UserDto>,
    explicitUserIdsByEventId: ReadonlyMap<string, ExplicitSeedMemberUserIds>
  ): ActivityMemberRecord[] {
    const owner: ActivityMemberOwnerRef = { ownerType: 'event', ownerId: record.id };
    const creator = this.resolveDemoUser(
      record.creatorUserId,
      users,
      usersById,
      record.creatorName,
      record.creatorInitials,
      record.creatorCity,
      record.creatorGender
    );
    const { acceptedMemberUserIds, pendingMemberUserIds } = this.seedMemberUserIdsForEventRecord(
      record, users, explicitUserIdsByEventId.get(record.id) ?? null
    );
    const admins = new Set(this.normalizeMemberUserIds([record.creatorUserId, ...(record.adminIds ?? [])]));
    const invitations = new Set(this.normalizeMemberUserIds(record.invitedMemberUserIds));
    const requests = new Set(this.normalizeMemberUserIds(record.pendingRequestMemberUserIds));
    const entry = (userId: string, status: 'accepted' | 'pending') => {
      const user = this.resolveDemoUser(userId, users, usersById);
      const pending = status === 'pending';
      const join = requests.has(userId) && !invitations.has(userId);
      const id = `events:${record.id}:${user.id}`;
      const seed = ActivityUtils.hashText(id);
      const metAt = UiDateUtils.addDays(new Date('2026-02-24T12:00:00'), -((seed % 220) + 1));
      const metAtIso = UiDateUtils.toIsoDateTime(metAt);
      const places = SeedActivityMembersRepository.MEMBER_MET_PLACES;
      return this.toRecord(owner, {
        id, userId: user.id, name: user.name, initials: user.initials, gender: user.gender, city: user.city,
        statusText: pending ? (join ? 'Waiting for organizer approval.' : 'Invitation pending.') : user.statusText,
        role: admins.has(user.id) ? 'Admin' : 'Member', status,
        pendingSource: pending ? (join ? 'member' : 'admin') : null,
        requestKind: pending ? (join ? 'join' : 'invite') : null,
        invitedByActiveUser: false, invitedByUserId: pending && !join ? creator.id : null,
        metAtIso, actionAtIso: metAtIso, metWhere: places[seed % places.length],
        avatarUrl: ActivityUtils.firstImageUrl(user.images), profile: user
      });
    };
    return [
      ...acceptedMemberUserIds.map(id => entry(id, 'accepted')),
      ...pendingMemberUserIds.map(id => entry(id, 'pending'))
    ];
  }

  private seedMemberUserIdsForEventRecord(
    record: ActivityEventRecord,
    users: readonly UserDto[],
    explicit: ExplicitSeedMemberUserIds | null
  ): {
    acceptedMemberUserIds: string[];
    pendingMemberUserIds: string[];
  } {
    const acceptedTarget = Math.max(0, this.normalizeMemberCount(record.acceptedMembers) ?? 0);
    const pendingTarget = Math.max(0, this.normalizeMemberCount(record.pendingMembers) ?? 0);
    const ownerUserId = record.userId.trim();
    const seedActiveUserId = record.creatorUserId || ownerUserId;
    const seededMemberUserIds = SeedEventBuilder.seededEventMemberIds(
      record.id,
      Math.max(acceptedTarget + pendingTarget, acceptedTarget, 1),
      users,
      seedActiveUserId
    );
    const usedUserIds = new Set<string>();
    const explicitAcceptedUserIds = explicit ? this.normalizeMemberUserIds(explicit.accepted) : [];
    const explicitPendingUserIds = explicit
      ? this.normalizeMemberUserIds(explicit.pending).filter(userId => !explicitAcceptedUserIds.includes(userId))
      : [];

    const recordAcceptedUserIds = this.normalizeMemberUserIds(record.acceptedMemberUserIds);
    const recordPendingUserIds = this.normalizeMemberUserIds(record.pendingMemberUserIds);

    const acceptedSource = recordAcceptedUserIds.length > 0
      ? recordAcceptedUserIds
      : explicit
      ? [
          ...(ownerUserId
            && !explicitPendingUserIds.includes(ownerUserId)
            && !explicitAcceptedUserIds.includes(ownerUserId)
              ? [ownerUserId]
              : []),
          ...explicitAcceptedUserIds
        ]
      : this.normalizeMemberUserIds(seededMemberUserIds)
          .filter(userId => userId !== ownerUserId);

    const pendingSource = recordPendingUserIds.length > 0
      ? recordPendingUserIds
      : explicit
      ? [
          ...explicitPendingUserIds
        ]
      : seededMemberUserIds;

    return {
      acceptedMemberUserIds: this.collectTargetMemberUserIds(
        acceptedSource,
        seededMemberUserIds,
        acceptedTarget,
        usedUserIds
      ),
      pendingMemberUserIds: this.collectTargetMemberUserIds(
        pendingSource,
        seededMemberUserIds,
        pendingTarget,
        usedUserIds
      )
    };
  }

  private buildSeededHomeSocialBridgeRecords(
    users: readonly UserDto[], usersById: ReadonlyMap<string, UserDto>
  ): ActivityMemberRecord[] {
    const seedGroups: Array<{ ownerId: string; metWhere: string; userIds: [string, string] }> = [
      { ownerId: 'demo-home-fic-u1-bridge', metWhere: 'Coffee Social Bridge', userIds: ['u1', 'u2'] },
      { ownerId: 'demo-home-fic-u1-candidate', metWhere: 'Coffee Social Bridge', userIds: ['u2', 'u42'] },
      { ownerId: 'demo-home-fic-u4-bridge', metWhere: 'Workshop Social Bridge', userIds: ['u4', 'u3'] },
      { ownerId: 'demo-home-fic-u4-candidate', metWhere: 'Workshop Social Bridge', userIds: ['u3', 'u43'] },
      { ownerId: 'demo-home-fic-u6-bridge', metWhere: 'Gallery Social Bridge', userIds: ['u6', 'u8'] },
      { ownerId: 'demo-home-fic-u6-candidate', metWhere: 'Gallery Social Bridge', userIds: ['u8', 'u46'] }
    ];
    const records: ActivityMemberRecord[] = [];
    const metAtIso = UiDateUtils.rebaseDateTime(
      '2026-03-22T18:00:00.000Z',
      SEED_SCHEDULE_REFERENCE_DATE,
      environment.bootstrapOffsetInDays
    )
      ?? '2026-03-22T18:00:00.000Z';
    for (const group of seedGroups) {
      const owner: ActivityMemberOwnerRef = { ownerType: 'group', ownerId: group.ownerId };
      for (const userId of group.userIds) {
        const user = this.resolveDemoUser(userId, users, usersById);
        records.push(this.toRecord(owner, {
          id: `home-fic-seed:${group.ownerId}:${user.id}`.toLowerCase().replace(/[^a-z0-9:-]+/g, '-'),
          userId: user.id,
          name: user.name,
          initials: user.initials,
          gender: user.gender,
          city: user.city,
          statusText: 'Met at event.',
          role: 'Member',
          status: 'accepted',
          pendingSource: null,
          requestKind: null,
          invitedByActiveUser: false,
          invitedByUserId: null,
          metAtIso,
          actionAtIso: metAtIso,
          metWhere: group.metWhere,
          avatarUrl: user.images?.[0] ?? '',
          profile: user
        }));
      }
    }
    return records;
  }

  private buildSeededTournamentGroupMemberRecords(
    events: readonly ActivityEventRecord[],
    desiredOwners: ReadonlyMap<string, readonly ActivityMemberRecord[]>,
    current: ActivityMembersRecordCollection
  ): ActivityMemberRecord[] {
    const records: ActivityMemberRecord[] = [];
    for (const event of events) {
      const key = `event:${event.id}`;
      const parent = desiredOwners.get(key) ?? current.idsByOwnerKey[key]?.map(id => current.byId[id]) ?? [];
      const acceptedParentMembers = parent.filter(member => member.status === 'accepted' && !member.organizerOnly && member.userId.trim());
      if (acceptedParentMembers.length === 0) {
        continue;
      }
      for (const subEvent of event.subEvents ?? []) {
        if (subEvent.optional === true) {
          continue;
        }
        const subEventId = `${subEvent.id ?? ''}`.trim();
        const groupsCount = Math.max(0, Math.trunc(Number(subEvent.groupsCount) || 0));
        const groupIds = Array.from(
          { length: groupsCount },
          (_, index) => `${subEventId}-group-${index + 1}`
        );
        if (!subEventId || groupIds.length === 0) {
          continue;
        }
        acceptedParentMembers.forEach((parentMember, memberIndex) => {
          const groupId = groupIds[memberIndex % groupIds.length];
          const ownerId = `${event.id}:${subEventId}:${groupId}`;
          if (Object.hasOwn(current.idsByOwnerKey, `group:${ownerId}`)) return;
          records.push({
            ...parentMember,
            id: `seed-tournament-group-member:${ownerId}:${parentMember.userId}`,
            ownerType: 'group',
            ownerId,
            ownerKey: `group:${ownerId}`,
            metWhere: `${event.title} · ${subEvent.name ?? 'Tournament group'}`
          });
        });
      }
    }
    return records;
  }

  private buildSeededAssetOwnerRecordsForUser(
    ownerUserId: string,
    assets: readonly AssetRecord[],
    users: UserDto[],
    userIndex: ReturnType<typeof ActivityUtils.indexAssetRequestUsers>,
    current: ActivityMembersRecordCollection
  ): ActivityMemberRecord[] {
    let fallback: readonly UserDto[] | undefined;
    return assets.slice(0, SeedActivityMembersRepository.MAX_SEEDED_ASSETS_PER_USER)
      .filter(asset => !Object.hasOwn(current.idsByOwnerKey, `asset:${asset.id}`))
      .flatMap(asset => {
        const request = asset.requests[0];
        if (!request) fallback ??= UserProfileState.friendUsersForActiveUser(users, ownerUserId, 1, userIndex.byId.get(ownerUserId));
        const entries = this.buildSeededEntriesForAsset(ownerUserId, asset, users, userIndex, request, fallback?.[0]);
        return entries.map(entry => this.toRecord({ ownerType: 'asset', ownerId: asset.id }, entry));
      });
  }

  private buildSeededEntriesForAsset(
    ownerUserId: string,
    asset: AssetRecord,
    users: UserDto[],
    userIndex: ReturnType<typeof ActivityUtils.indexAssetRequestUsers>,
    stored: AssetMemberRequestRecord | undefined,
    fallback: UserDto | undefined
  ): ActivityContracts.ActivityMemberDTO[] {
    const usersById = userIndex.byId;
    const seedBaseDate = UiDateUtils.shiftDate(
      new Date('2026-02-24T12:00:00.000Z'),
      SEED_SCHEDULE_REFERENCE_DATE,
      environment.bootstrapOffsetInDays
    );
    const owner = this.resolveDemoUser(ownerUserId, users, usersById, asset.ownerName?.trim() || 'Asset owner', '', asset.city);
    const ownerEntry: ActivityContracts.ActivityMemberDTO = {
      id: `${asset.id}:owner`,
      userId: owner.id,
      name: owner.name,
      initials: owner.initials,
      gender: owner.gender,
      city: owner.city || asset.city,
      statusText: 'Responsible manager for this asset.',
      role: 'Manager',
      status: 'accepted',
      pendingSource: null,
      requestKind: null,
      invitedByActiveUser: false,
      invitedByUserId: null,
      metAtIso: asset.updatedAtIso ?? seedBaseDate.toISOString(),
      actionAtIso: asset.updatedAtIso ?? seedBaseDate.toISOString(),
      metWhere: asset.title,
      avatarUrl: ActivityUtils.firstImageUrl(owner.images),
      profile: owner
    };
    const request = stored ?? (fallback && {
      id: `${asset.id}:request:1`, userId: fallback.id, name: fallback.name, initials: fallback.initials,
      gender: fallback.gender, status: 'pending', note: 'Waiting for owner confirmation.'
    });
    if (!request) return [ownerEntry];
    const requestUserId = ActivityUtils.resolveAssetRequestUserId(request, () => userIndex);
    const matchedUser = usersById.get(requestUserId)
      ?? ActivityUtils.findUserByName(users, request.name)
      ?? this.resolveDemoUser(requestUserId, users, usersById, request.name, request.initials, asset.city, request.gender);
    const seed = ActivityUtils.hashText(`asset-members:${asset.id}:${request.id}:${matchedUser.id}:0`);
    const actionAtIso = UiDateUtils.toIsoDateTime(UiDateUtils.addDays(seedBaseDate, -((seed % 90) + 1)));
    const status = request.status === 'pending' ? 'pending' : 'accepted';
    return [ownerEntry, {
      id: request.id?.trim() || `${asset.id}:member:1`,
      userId: matchedUser.id,
      name: request.name,
      initials: request.initials,
      gender: request.gender,
      city: matchedUser.city || asset.city,
      statusText: request.note?.trim() || (status === 'pending' ? 'Waiting for owner confirmation.' : 'Accepted for this asset.'),
      role: 'Member',
      status,
      pendingSource: status === 'pending' ? 'admin' : null,
      requestKind: status === 'pending' ? 'invite' : null,
      invitedByActiveUser: false,
      invitedByUserId: null,
      metAtIso: actionAtIso,
      actionAtIso,
      metWhere: asset.title,
      avatarUrl: ActivityUtils.firstImageUrl(matchedUser.images),
      profile: matchedUser
    }];
  }

  private syncEventSummariesFromMembers(
    eventsTable: ActivityEventRecordCollection,
    membersTable: ActivityMembersRecordCollection
  ): ActivityEventRecordCollection {
    let next = eventsTable;
    for (const [eventId, keys] of eventIndex(eventsTable).byEvent) {
      if (!Object.hasOwn(membersTable.idsByOwnerKey, `event:${eventId}`)) continue;
      const admins = new Set<string>();
      const projection = LocalActivityMembersBuilder.eventMembership(membersTable, eventId, admins);
      for (const key of keys) {
        const current = eventsTable.byId[key];
        const capacityTotal = Math.max(projection.acceptedMembers, current.capacityTotal);
        const adminIds = this.normalizeMemberUserIds([current.creatorUserId, ...admins]);
        if (current.acceptedMembers === projection.acceptedMembers
          && current.pendingMembers === projection.pendingMembers
          && current.capacityTotal === capacityTotal
          && this.sameUserIds(current.acceptedMemberUserIds, projection.acceptedMemberUserIds)
          && this.sameUserIds(current.pendingMemberUserIds, projection.pendingMemberUserIds)
          && this.sameUserIds(current.invitedMemberUserIds, projection.invitedMemberUserIds)
          && this.sameUserIds(current.pendingRequestMemberUserIds, projection.pendingRequestMemberUserIds)
          && this.sameUserIds(current.adminIds, adminIds)) continue;
        if (next === eventsTable) next = { byId: { ...eventsTable.byId }, ids: eventsTable.ids };
        next.byId[key] = { ...current, ...projection, adminIds, capacityTotal };
      }
    }
    return next;
  }

  private computePreferredEventRecords(table: ActivityEventRecordCollection): ActivityEventRecord[] {
    const { byId } = table;
    return Array.from(eventIndex(table).byEvent.values(), keys =>
      keys.reduce<ActivityEventRecord | undefined>((current, key) => {
        const next = byId[key];
        return !current || next.acceptedMembers >= current.acceptedMembers ? next : current;
      }, undefined)!);
  }

  private buildExplicitSeedMemberUserIdsByEventId(): Map<string, ExplicitSeedMemberUserIds> {
    const next = new Map<string, ExplicitSeedMemberUserIds>();
    const absorb = (item: {
      id?: string;
      acceptedMemberUserIds?: readonly string[];
      pendingMemberUserIds?: readonly string[];
    }): void => {
      const eventId = `${item.id ?? ''}`.trim();
      if (!eventId) {
        return;
      }
      const accepted = this.normalizeMemberUserIds(item.acceptedMemberUserIds);
      const pending = this.normalizeMemberUserIds(item.pendingMemberUserIds)
        .filter(userId => !accepted.includes(userId));
      if (accepted.length === 0 && pending.length === 0) {
        return;
      }
      const current = next.get(eventId) ?? { accepted: [], pending: [] };
      const mergedAccepted = this.normalizeMemberUserIds([...current.accepted, ...accepted]);
      const mergedPending = this.normalizeMemberUserIds([...current.pending, ...pending])
        .filter(userId => !mergedAccepted.includes(userId));
      next.set(eventId, {
        accepted: mergedAccepted,
        pending: mergedPending
      });
    };

    for (const items of Object.values(SeedEventsBuilder.buildSeedInvitationItemsByUser())) {
      for (const item of items) {
        absorb(item);
      }
    }
    for (const items of Object.values(SeedEventsBuilder.buildSeedEventItemsByUser())) {
      for (const item of items) {
        absorb(item);
      }
    }
    for (const items of Object.values(SeedEventsBuilder.buildSeedHostingItemsByUser())) {
      for (const item of items) {
        absorb(item);
      }
    }
    return next;
  }

  private collectTargetMemberUserIds(
    sourceUserIds: readonly string[],
    fallbackUserIds: readonly string[],
    target: number,
    usedUserIds: Set<string>
  ): string[] {
    const next: string[] = [];
    for (const userId of this.normalizeMemberUserIds([...sourceUserIds, ...fallbackUserIds])) {
      if (next.length >= target) {
        break;
      }
      if (usedUserIds.has(userId)) {
        continue;
      }
      next.push(userId);
      usedUserIds.add(userId);
    }
    return next;
  }

  private resolveDemoUser(
    userId: string,
    users: readonly UserDto[],
    usersById: ReadonlyMap<string, UserDto>,
    fallbackName = 'Unknown User',
    fallbackInitials = ActivityUtils.initialsFromText(fallbackName),
    fallbackCity = '',
    fallbackGender: UserDto['gender'] = 'man'
  ): UserDto {
    const normalizedUserId = userId.trim();
    const byId = usersById.get(normalizedUserId);
    if (byId) {
      return byId;
    }
    const templateSeed = ActivityUtils.hashText(`${normalizedUserId}:${fallbackName}`);
    const template = users[templateSeed % Math.max(1, users.length)];
    return {
      ...(template ?? {

        age: 30,
        birthday: '1996-01-01',
        height: '170 cm',
        physique: '',
        languages: [],
        horoscope: '',
        statusText: 'Recently Active',
        hostTier: '',
        traitLabel: '',
        completion: 0,
        headline: '',
        about: '',
        profileStatus: 'public',
        activities: { game: 0, chats: 0, invitations: 0, events: 0, hosting: 0 }
      }),
      id: normalizedUserId || template?.id || 'unknown-user',
      name: fallbackName || template?.name || 'Unknown User',
      initials: fallbackInitials || template?.initials || 'UN',
      city: fallbackCity || template?.city || '',
      gender: fallbackGender || template?.gender || 'man'
    };
  }

  private toRecord(owner: ActivityMemberOwnerRef, member: ActivityContracts.ActivityMemberDTO): ActivityMemberRecord {
    const ownerKey = `${owner.ownerType}:${owner.ownerId}`;
    const timestamp = UiDateUtils.toSortableDate(member.actionAtIso);
    const createdMs = Number.isFinite(timestamp) ? timestamp : Date.now();
    const createdAtIso = Number.isFinite(timestamp) ? member.actionAtIso : new Date(createdMs).toISOString();
    const invitedByUserId = member.status === 'pending'
      && (member.requestKind === 'invite' || member.requestKind === 'waitlist-invite')
      ? member.invitedByUserId?.trim() || null
      : null;
    return {
      ...member,
      actionAtIso: createdAtIso,
      invitedByUserId,
      invitedByActiveUser: invitedByUserId ? member.invitedByActiveUser === true : false,
      ownerType: owner.ownerType,
      ownerId: owner.ownerId,
      ownerKey,
      createdMs,
      updatedMs: createdMs,
      createdAtIso,
      updatedAtIso: createdAtIso
    };
  }

  private cloneRecord(record: ActivityMemberRecord): ActivityMemberRecord {
    return {
      ...record,
      profile: record.profile ? { ...record.profile, images: [...(record.profile.images ?? [])] } : record.profile
    };
  }

  private sameUserIds(left: readonly string[] | undefined, right: readonly string[] | undefined): boolean {
    const leftIds = this.normalizeMemberUserIds(left);
    const rightIds = this.normalizeMemberUserIds(right);
    return leftIds.length === rightIds.length && leftIds.every((userId, index) => userId === rightIds[index]);
  }

  private normalizeMemberUserIds(userIds: readonly string[] | undefined): string[] {
    if (!Array.isArray(userIds)) {
      return [];
    }
    return Array.from(new Set(userIds
      .map(userId => `${userId ?? ''}`.trim())
      .filter(userId => userId.length > 0)));
  }

  private normalizeMemberCount(value: unknown): number | null {
    if (!Number.isFinite(Number(value))) {
      return null;
    }
    return Math.max(0, Math.trunc(Number(value)));
  }
}
