import { Injectable, inject } from '@angular/core';

import { AssetTicketBuilder, type TicketIndex } from '../../../../base/builders/assets/asset-ticket.builder';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import { LocalAssetTicketsMapper } from '../../mappers/assets/asset.mapper';
import { LocalActivityMembersRepository } from '../events/activity-members.repository';
import { LocalEventsRepository } from '../events/events.repository';
import { WorkspaceUsersRepository } from '../accounts/workspace-users.repository';
import { WorkspaceNotificationsRepository } from '../notifications/workspace-notifications.repository';
import { ACTIVITY_MEMBERS_TABLE_NAME } from '../../entity/common/activity.entity';
import { EVENTS_TABLE_NAME } from '../../entity/events/event.entity';
import {
  EVENT_TICKETS_TABLE_NAME,
  type EventTicketRecord,
  type EventTicketRecordCollection,
  type EventTicketReplayAuditRecord
} from '../../entity/events/event-ticket.entity';
import type { NotificationRecord } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/notifications/notification.entity';
import { USERS_TABLE_NAME } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/accounts/user.entity';

import type { WorkspaceMemorySchema } from '../../../common/workspace-memory.schema';
import type { ActivityEventRecord } from '../../../../contracts/common/activity.interface';
import type * as AssetContracts from '../../../../contracts/assets/asset.interface';

@Injectable({
  providedIn: 'root'
})
export class LocalAssetTicketsRepository {
  private readonly memoryDb = inject(WorkspaceLocalMemoryDb);
  private readonly activityMembersRepository = inject(LocalActivityMembersRepository);
  private readonly eventsRepository = inject(LocalEventsRepository);
  private readonly usersRepository = inject(WorkspaceUsersRepository);
  private readonly notificationsRepository = inject(WorkspaceNotificationsRepository);

  peekTicketCountByUser(userId: string): number {
    return this.visibleTicketRecordsByUser(userId).length;
  }

  private readonly ticketPages = new WeakMap<WorkspaceMemorySchema, { userId: string; index: TicketIndex }>();

  private ticketPage({ userId, order }: AssetContracts.AssetTicketPageQueryDTO | AssetContracts.AssetTicketSyncRequestDTO) {
    const state = this.memoryDb.read();
    const cached = this.ticketPages.get(state);
    const now = Date.now();
    if (cached?.userId === userId && cached.index.order === order
      && now >= cached.index.now && now <= cached.index.expires) return cached.index;
    const rows = LocalAssetTicketsMapper.toTicketDTOs(
      this.visibleTicketRecordsByUser(userId), state[USERS_TABLE_NAME].byId, state.communityGroups.byId
    );
    const index = AssetTicketBuilder.index(rows, order);
    this.ticketPages.set(state, { userId, index });
    return index;
  }

  async queryTicketPage(query: AssetContracts.AssetTicketPageQueryDTO): Promise<AssetContracts.AssetTicketPageResultDTO> {
    return AssetTicketBuilder.page(this.ticketPage(query), query);
  }

  syncTickets(request: AssetContracts.AssetTicketSyncRequestDTO): AssetContracts.AssetTicketSyncResultDTO {
    return AssetTicketBuilder.sync(this.ticketPage(request), request);
  }

  synchronizeForEvent(eventId: string, now = new Date()): void {
    const normalizedEventId = eventId.trim();
    const event = this.resolveEventRecord(normalizedEventId);
    if (!normalizedEventId || !event) {
      return;
    }
    const { eligible: eligibleHolderIds, participants } = this.ticketRoster(event);
    const issuedAtIso = now.toISOString();

    this.updateTickets(state => {
      const currentTable = state[EVENT_TICKETS_TABLE_NAME];
      let nextById: EventTicketRecordCollection['byId'] | undefined;
      let nextIds: string[] | undefined;
      const ticketingEnabled = event.ticketing === true;
      const affectedUserIds = new Set(participants);
      const activeHolders = new Set<string>();
      this.ticketIndex(state).byEvent.get(normalizedEventId)?.forEach(ticket => {
        affectedUserIds.add(ticket.holderUserId);
        if (ticket.status !== 'A') return;
        if (!ticketingEnabled || !eligibleHolderIds.has(ticket.holderUserId)) {
          nextById ??= { ...currentTable.byId };
          nextById[ticket.id] = { ...ticket, status: 'D' };
        } else {
          activeHolders.add(ticket.holderUserId);
        }
      });

      if (ticketingEnabled && this.isPublished(event)) {
        for (const holderUserId of eligibleHolderIds) {
          affectedUserIds.add(holderUserId);
          if (activeHolders.has(holderUserId)) continue;
          nextById ??= { ...currentTable.byId };
          nextIds ??= currentTable.ids.slice();
          const ticket = this.createTicketRecord(
            normalizedEventId,
            holderUserId,
            issuedAtIso,
            nextIds.length
          );
          nextById[ticket.id] = ticket;
          nextIds.push(ticket.id);
        }
      }

      return this.withSynchronizedTicketCounters(nextById ? {
        ...state,
        [EVENT_TICKETS_TABLE_NAME]: { byId: nextById, ids: nextIds ?? currentTable.ids }
      } : state, affectedUserIds);
    });
  }

  synchronizeForMemberChange(eventId: string, holderUserId: string, now = new Date()): void {
    const normalizedEventId = eventId.trim();
    const normalizedHolderUserId = holderUserId.trim();
    const event = this.resolveEventRecord(normalizedEventId, normalizedHolderUserId);
    if (!normalizedEventId || !normalizedHolderUserId || !event) {
      return;
    }
    const holderEligible = this.ticketRoster(event).eligible.has(normalizedHolderUserId);
    const issuedAtIso = now.toISOString();

    this.updateTickets(state => {
      const currentTable = state[EVENT_TICKETS_TABLE_NAME];
      let nextById: EventTicketRecordCollection['byId'] | undefined;
      let nextIds: string[] | undefined;
      const activeTicket = this.ticketIndex(state).activeByEvent.get(normalizedEventId)?.get(normalizedHolderUserId);

      if ((!holderEligible || event.ticketing !== true) && activeTicket) {
        nextById = { ...currentTable.byId, [activeTicket.id]: { ...activeTicket, status: 'D' } };
      } else if (holderEligible && event.ticketing === true && this.isPublished(event) && !activeTicket) {
        nextById = { ...currentTable.byId };
        nextIds = currentTable.ids.slice();
        const ticket = this.createTicketRecord(
          normalizedEventId,
          normalizedHolderUserId,
          issuedAtIso,
          nextIds.length
        );
        nextById[ticket.id] = ticket;
        nextIds.push(ticket.id);
      }

      return this.withSynchronizedTicketCounters(nextById ? {
        ...state,
        [EVENT_TICKETS_TABLE_NAME]: { byId: nextById, ids: nextIds ?? currentTable.ids }
      } : state, new Set([normalizedHolderUserId]));
    });
  }

  validateTicket(
    request: AssetContracts.AssetTicketValidationRequestDTO
  ): AssetContracts.AssetTicketValidationDTO {
    const code = request.code.trim();
    const actorUserId = request.userId.trim();
    if (!AssetTicketBuilder.isDemoScanCode(code) || !actorUserId) {
      return this.invalid('invalid_code');
    }

    const ticket = this.ticketByScanCode(code);
    if (!ticket) {
      return this.invalid('not_found');
    }
    if (ticket.status !== 'A') {
      return this.invalid('revoked');
    }

    const event = this.resolveEventRecord(ticket.eventId, ticket.holderUserId);
    if (!event) {
      return this.invalid('not_found');
    }
    const roster = this.ticketRoster(event);
    if (!roster.managers.has(actorUserId)) {
      return this.invalid('not_authorized');
    }
    if (!this.isPublished(event) || !!event.trashedAtIso) {
      return this.invalid('event_unavailable');
    }
    if (event.ticketing !== true || !roster.eligible.has(ticket.holderUserId)) {
      return this.invalid('revoked');
    }
    const endAtMs = new Date(event.endAtIso).getTime();
    if (!Number.isFinite(endAtMs) || endAtMs <= Date.now()) {
      return this.invalid('expired');
    }

    const holder = this.usersRepository.queryUserById(ticket.holderUserId);
    if (!holder || ['blocked', 'inactive', 'deleted'].includes(holder.profileStatus)) {
      return this.invalid('revoked');
    }
    if (ticket.usedAtIso) {
      const attemptedAtIso = new Date().toISOString();
      this.recordReplay(ticket, event, actorUserId, attemptedAtIso, ticket.usedAtIso);
      return this.invalid('already_used');
    }

    const usedAtIso = new Date().toISOString();
    const usedTicket = this.persistTicketCheckIn(ticket, roster.acceptedByUser.get(ticket.holderUserId), actorUserId, usedAtIso);
    const state = this.memoryDb.read();
    const ticketRow = LocalAssetTicketsMapper.toTicketDTO(
      usedTicket, event, state[USERS_TABLE_NAME].byId[event.creatorUserId], state.communityGroups.byId
    );
    return {
      valid: true,
      reason: 'valid',
      ticket: AssetTicketBuilder.createScanPayload(ticketRow, holder)
    };
  }

  // Ticket writes replace the table. Profile moves also change the account's ticket list.
  private readonly ticketIndexes = new WeakMap<EventTicketRecordCollection, {
    users: WorkspaceMemorySchema[typeof USERS_TABLE_NAME];
    byCode: Map<string, EventTicketRecord>;
    byEvent: Map<string, EventTicketRecord[]>;
    activeByEvent: Map<string, Map<string, EventTicketRecord>>;
    activeByUser: Map<string, EventTicketRecord[]>;
  }>();

  private ticketIndex(state: WorkspaceMemorySchema) {
    const table = state[EVENT_TICKETS_TABLE_NAME];
    const users = state[USERS_TABLE_NAME];
    const cached = this.ticketIndexes.get(table);
    if (cached?.users === users) return cached;
    const byCode = new Map<string, EventTicketRecord>();
    const byEvent = new Map<string, EventTicketRecord[]>();
    const activeByEvent = new Map<string, Map<string, EventTicketRecord>>();
    const activeByUser = new Map<string, EventTicketRecord[]>();
    const add = (index: Map<string, EventTicketRecord[]>, key: string, ticket: EventTicketRecord) => {
      const bucket = index.get(key);
      if (bucket) bucket.push(ticket);
      else index.set(key, [ticket]);
    };
    table.ids.forEach(id => {
      const ticket = table.byId[id];
      if (!ticket) return;
      if (!byCode.has(ticket.code)) byCode.set(ticket.code, ticket);
      add(byEvent, ticket.eventId, ticket);
      if (ticket.status !== 'A') return;
      const holder = ticket.holderUserId;
      let holders = activeByEvent.get(ticket.eventId);
      if (!holders) activeByEvent.set(ticket.eventId, holders = new Map());
      if (!holders.has(holder)) holders.set(holder, ticket);
      const profile = users.byId[holder];
      if (!profile) return;
      add(activeByUser, holder, ticket);
      const account = profile.accountUserId;
      if (account && account !== holder) add(activeByUser, account, ticket);
    });
    const index = {users, byCode, byEvent, activeByEvent, activeByUser};
    this.ticketIndexes.set(table, index);
    return index;
  }

  private visibleTicketRecordsByUser(
    userId: string
  ): Array<{ ticket: EventTicketRecord; event: ActivityEventRecord }> {
    const account = this.usersRepository.accountId(userId);
    const visible: Array<{ ticket: EventTicketRecord; event: ActivityEventRecord }> = [];
    if (!account) return visible;
    this.ticketIndex(this.memoryDb.read()).activeByUser.get(account)?.forEach(ticket => {
      const event = this.resolveEventRecord(ticket.eventId, ticket.holderUserId);
      if (event && this.isPublished(event) && !event.trashedAtIso && event.ticketing === true
        && this.ticketRoster(event).eligible.has(ticket.holderUserId)) {
        visible.push({ ticket, event });
      }
    });
    return visible;
  }

  private ticketByScanCode(code: string): EventTicketRecord | null {
    return this.ticketIndex(this.memoryDb.read()).byCode.get(code) ?? null;
  }

  private persistTicketCheckIn(
    current: EventTicketRecord, memberId: string | undefined, actorUserId: string, usedAtIso: string
  ): EventTicketRecord {
    const persisted = { ...current, usedAtIso, usedByUserId: actorUserId };
    this.memoryDb.write(state => {
      const table = state[EVENT_TICKETS_TABLE_NAME];
      const membersTable = state[ACTIVITY_MEMBERS_TABLE_NAME];
      const currentMember = memberId ? membersTable.byId[memberId] : null;
      const checkedInMember = currentMember && !currentMember.checkedInAtIso
        ? {
            ...currentMember,
            attendanceStatus: 'checked-in' as const,
            checkedInAtIso: usedAtIso,
            checkedInByUserId: actorUserId,
            checkedInTicketId: current.id,
            updatedMs: new Date(usedAtIso).getTime(),
            updatedAtIso: usedAtIso
          }
        : currentMember;
      return {
        ...state,
        [EVENT_TICKETS_TABLE_NAME]: {
          ...table,
          byId: {
            ...table.byId,
            [current.id]: persisted
          }
        },
        ...(memberId && checkedInMember
          ? {
              [ACTIVITY_MEMBERS_TABLE_NAME]: {
                ...membersTable,
                byId: {
                  ...membersTable.byId,
                  [memberId]: checkedInMember
                }
              }
            }
          : {})
      };
    });
    return persisted;
  }

  private recordReplay(
    ticket: EventTicketRecord, event: ActivityEventRecord, actorUserId: string,
    attemptedAtIso: string, originalUsedAtIso: string
  ): void {
    const audit: EventTicketReplayAuditRecord = {
      id: `ticket-replay:${ticket.id}:${attemptedAtIso}:${actorUserId}`,
      action: 'check-in-replay',
      result: 'already_used',
      actorUserId,
      attemptedAtIso,
      originalUsedAtIso,
      originalUsedByUserId: `${ticket.usedByUserId ?? ''}`
    };
    this.memoryDb.write(state => {
      const table = state[EVENT_TICKETS_TABLE_NAME];
      return {
        ...state,
        [EVENT_TICKETS_TABLE_NAME]: {
          ...table,
          byId: {
            ...table.byId,
            [ticket.id]: {
              ...ticket,
              replayAudits: [...(ticket.replayAudits ?? []), audit]
            }
          }
        }
      };
    });

    const actor = this.usersRepository.queryUserById(actorUserId);
    const record: NotificationRecord = {
      id: `event-ticket-replay-warning:${ticket.id}:${ticket.holderUserId}`,
      recipientUserId: ticket.holderUserId,
      kind: 'event-ticket-replay-warning',
      category: 'event',
      title: 'Ticket reuse warning',
      message: 'notification.ticket.reuse.message',
      createdAtIso: attemptedAtIso,
      readAtIso: null,
      senderUserId: actorUserId,
      senderName: actor?.name ?? actorUserId,
      senderAvatarUrl: actor?.images?.[0] ?? null,
      actionPath: '/game',
      sourceType: 'event',
      sourceId: ticket.eventId,
      occurrenceCount: 1,
      payload: {
        eventId: ticket.eventId,
        eventTitle: event.title || 'Event',
        eventScope: 'tickets',
        ticketId: ticket.id,
        ticketStatus: 'already-used',
        usedAtIso: originalUsedAtIso,
        actorUserId,
        notification_message_key: 'notification.ticket.reuse.message',
        notification_tone: 'warning',
        notification_aggregation_key: `event-ticket-replay:${ticket.id}`
      }
    };
    this.notificationsRepository.appendAggregated(record);
  }

  private resolveEventRecord(eventId: string, preferredUserId = ''): ActivityEventRecord | null {
    const normalizedEventId = eventId.trim();
    if (!normalizedEventId) {
      return null;
    }
    const table = this.memoryDb.read()[EVENTS_TABLE_NAME];
    const keys = this.eventsRepository.eventKeys(table, normalizedEventId);
    if (!keys.length) return null;
    if (keys.length === 1) return table.byId[keys[0]];
    // Multiple workspace copies share an event ID. Preserve storage order for ties.
    let copies = this.ticketEventCopies.get(keys);
    if (!copies) {
      const byUser = new Map<string, ActivityEventRecord>();
      let creator: ActivityEventRecord | undefined;
      keys.forEach(key => {
        const record = table.byId[key];
        if (!byUser.has(record.userId)) byUser.set(record.userId, record);
        if (record.userId === record.creatorUserId) creator ??= record;
      });
      copies = { byUser, fallback: creator ?? table.byId[keys[0]] };
      this.ticketEventCopies.set(keys, copies);
    }
    return copies.byUser.get(preferredUserId) ?? copies.fallback;
  }

  private readonly ticketEventCopies = new WeakMap<readonly string[], {
    byUser: Map<string, ActivityEventRecord>;
    fallback: ActivityEventRecord;
  }>();

  private readonly rosters = new WeakMap<ActivityEventRecord, {
    members: WorkspaceMemorySchema[typeof ACTIVITY_MEMBERS_TABLE_NAME];
    eligible: Set<string>;
    participants: Set<string>;
    managers: Set<string>;
    acceptedByUser: Map<string, string>;
  }>();

  private ticketRoster(event: ActivityEventRecord) {
    const members = this.memoryDb.read()[ACTIVITY_MEMBERS_TABLE_NAME];
    const cached = this.rosters.get(event);
    if (cached?.members === members) return cached;
    const managers = new Set([event.creatorUserId, ...(event.adminIds ?? [])]);
    const excluded = new Set(Array.from(managers, id => id.trim()));
    const eligible = new Set((event.acceptedMemberUserIds ?? []).map(id => id.trim()).filter(Boolean));
    const participants = new Set([...excluded, ...eligible, ...(event.pendingMemberUserIds ?? []).map(id => id.trim())]);
    const acceptedByUser = new Map<string, string>();
    this.activityMembersRepository.peekRecordsByOwner({ ownerType: 'event', ownerId: event.id }, true).forEach(member => {
      const id = member.userId.trim();
      participants.add(id);
      if (member.status === 'deleted' || member.status === 'removed') return;
      const manager = member.role === 'Admin' || member.role === 'Manager';
      // Pending managers cannot hold a ticket or validate anyone else's.
      if (manager) excluded.add(id);
      if (member.status !== 'accepted') return;
      if (manager) managers.add(member.userId);
      if (id) eligible.add(id);
      if (!acceptedByUser.has(member.userId)) acceptedByUser.set(member.userId, member.id);
    });
    excluded.forEach(id => eligible.delete(id));
    participants.delete('');
    const roster = { members, eligible, participants, managers, acceptedByUser };
    this.rosters.set(event, roster);
    return roster;
  }

  private createTicketRecord(
    eventId: string,
    holderUserId: string,
    issuedAtIso: string,
    sequence: number
  ): EventTicketRecord {
    const idToken = AssetTicketBuilder.createDemoScanCode(
      `${eventId}:${issuedAtIso}:${sequence}`,
      holderUserId
    ).slice('DEMO-'.length);
    const id = `local-ticket-${idToken}`;
    return {
      id,
      code: AssetTicketBuilder.createDemoScanCode(id, holderUserId),
      eventId,
      holderUserId,
      status: 'A',
      issuedAtIso,
      usedAtIso: null,
      usedByUserId: null
    };
  }

  // TableStorage normalizes and persists even when an updater returns the same
  // state. Check the synchronous result before publishing a ticket change.
  private updateTickets(update: (state: WorkspaceMemorySchema) => WorkspaceMemorySchema): void {
    const current = this.memoryDb.read();
    const next = update(current);
    if (next !== current) this.memoryDb.write(() => next);
  }

  private withSynchronizedTicketCounters(state: WorkspaceMemorySchema, affectedUserIds: ReadonlySet<string>): WorkspaceMemorySchema {
    const tickets = this.ticketIndex(state);
    const eventsTable = state[EVENTS_TABLE_NAME];
    const usersTable = state[USERS_TABLE_NAME];
    let nextUsersById: typeof usersTable.byId | undefined;
    const available = new Map<string, boolean>();

    const counterUserIds = new Set(affectedUserIds);
    for (const userId of affectedUserIds) {
      const accountId = usersTable.byId[userId]?.accountUserId;
      if (accountId) counterUserIds.add(accountId);
    }
    for (const userId of counterUserIds) {
      const user = usersTable.byId[userId];
      if (!user) {
        continue;
      }
      let ticketCount = 0;
      tickets.activeByUser.get(userId)?.forEach(ticket => {
        let countable = available.get(ticket.eventId);
        if (countable === undefined) {
          countable = this.eventsRepository.eventKeys(eventsTable, ticket.eventId).some(key => {
            const event = eventsTable.byId[key];
            return this.isPublished(event) && event.ticketing === true && !event.trashedAtIso;
          });
          available.set(ticket.eventId, countable);
        }
        if (countable) ticketCount++;
      });
      if (user.activities.tickets === ticketCount && user.activities.asset?.tickets === ticketCount) {
        continue;
      }
      nextUsersById ??= { ...usersTable.byId };
      nextUsersById[userId] = {
        ...user,
        activities: {
          ...user.activities,
          tickets: ticketCount,
          asset: {
            ...(user.activities.asset ?? {}),
            tickets: ticketCount
          }
        }
      };
    }
    return nextUsersById
      ? {
        ...state,
        [USERS_TABLE_NAME]: {
          ...usersTable,
          byId: nextUsersById
        }
      }
      : state;
  }

  private isPublished(event: ActivityEventRecord): boolean {
    return event.cancelled !== true && `${event.status ?? 'A'}`.trim() === 'A';
  }

  private invalid(reason: Exclude<AssetContracts.AssetTicketValidationReason, 'valid'>): AssetContracts.AssetTicketValidationDTO {
    return {
      valid: false,
      reason,
      ticket: null
    };
  }
}
