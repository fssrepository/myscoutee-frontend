import { UiDateUtils, type ListQuery as SharedListQuery } from '@fssrepository/myscoutee-components';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';

import type * as ContractTypes from '../../../../contracts';
import type { ActivityEventRecord, SubEventsSlotDTO } from '../../../../contracts/common/activity.interface';
import type { UserDto } from '../../../../contracts/accounts/workspace-user.interface';
import { UserProfileState } from '../../../../common/user-profile-state';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import { USERS_TABLE_NAME } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/accounts/user.entity';
import {
  ACTIVITY_MEMBERS_TABLE_NAME,
  ACTIVITY_SUB_EVENT_GROUPS_TABLE_NAME,
  ACTIVITY_SUB_EVENT_STAGE_RUNTIME_TABLE_NAME
} from '../../entity/common/activity.entity';
import { CONTACTS_TABLE_NAME } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/accounts/profile.entity';
import { EVENTS_TABLE_NAME } from '../../entity/events/event.entity';

import { RouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/route-delay.service';
import { LocalEventsService } from '../../services/events/events.service';
import { WorkspaceNotificationsRepository } from '../notifications/workspace-notifications.repository';
import { LocalFollowingService } from '../../services/accounts/following.service';
import { LocalActivitySubEventStageRuntimeRepository } from './activity-sub-event-stage-runtime.repository';
import { syncEventChatRequests } from './event-chat-requests';
import { eventIndex } from './event-record-index';
import { LocalActivityMembersRepository } from './activity-members.repository';
import { LocalActivityMembersBuilder, LocalActivitySubEventStageRuntimeMapper } from '../../mappers/common/activity.mapper';
import { LocalEventParticipationActionMapper } from '../../mappers/events/event-participation-action.mapper';
import { LocalEventsRepository } from './events.repository';

type PickEventMethods = {
  normalizePersistedEventRecord: LocalEventsRepository['normalizePersistedEventRecord'];
};

describe('LocalEventsRepository event membership pages', () => {
  let memoryDb: WorkspaceLocalMemoryDb;
  let repository: LocalEventsRepository;

  beforeEach(async () => {
    TestBed.configureTestingModule({});
    memoryDb = TestBed.inject(WorkspaceLocalMemoryDb);
    await memoryDb.resetStorage();
    repository = TestBed.inject(LocalEventsRepository);
  });

  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('only normalizes copies of the requested event, breaks ties in table order and refreshes on write', () => {
    const others = Array.from({ length: 300 }, (_, i) => eventRecord({ id: 'other-' + i }));
    const first = eventRecord({ id: 'target', acceptedMembers: 3, title: 'First' });
    const winner = { ...first, userId: 'owner-2', title: 'Second' };
    const draft = eventRecord({ id: 'target', status: 'DR', userId: 'owner-3', acceptedMembers: 9 });
    seedEvents([...others, first, winner, draft]);
    const normalizations = vi.spyOn(repository as unknown as PickEventMethods, 'normalizePersistedEventRecord');
    expect(repository.queryEventRecordById('', ' target ')?.title).toBe('Second');
    expect(normalizations).toHaveBeenCalledTimes(3);
    const table = memoryDb.read()[EVENTS_TABLE_NAME];
    const unrelated = table.byId[eventRecordKey(others[299])];
    const read = vi.fn(() => others[299].id);
    Object.defineProperty(unrelated, 'id', { get: read, configurable: true });
    expect(repository.queryEventRecordById('', 'target')?.acceptedMembers).toBe(3);
    expect(repository.queryEventRecordById('', 'missing')).toBeNull();
    expect(read).not.toHaveBeenCalled();
    expect(normalizations).toHaveBeenCalledTimes(6);
    seedEvents([{ ...first, title: 'Changed' }]);
    expect(repository.queryEventRecordById('', 'target')?.title).toBe('Changed');
  });

  it('restricts feedback to the requested accepted event using the same index as event details', () => {
    const accepted = eventRecord({ id: 'target', acceptedMemberUserIds: ['guest'], acceptedMembers: 1 });
    const others = Array.from({ length: 300 }, (_, i) => ({ ...accepted, id: 'other-' + i }));
    seedEvents([...others, accepted, { ...accepted, id: 'deleted', status: 'T' }]);
    const all = repository.queryFeedbackCandidateItemsByUser('guest');
    expect(all).toHaveLength(301);
    const normalize = vi.spyOn(repository as unknown as PickEventMethods, 'normalizePersistedEventRecord');
    expect(repository.queryFeedbackCandidateItemsByUser('guest', ' target ')).toEqual(all.slice(-1));
    expect(repository.queryFeedbackCandidateItemsByUser('guest', 'missing')).toEqual([]);
    expect(normalize).toHaveBeenCalledTimes(1);
    expect(repository.queryFeedbackCandidateItemsByUser('owner-1', 'target')).toEqual([]);
    expect(repository.queryFeedbackCandidateItemsByUser('other', 'target')).toEqual([]);
  });

  it('excludes incomplete slot parents and generated children from the parent index', () => {
    seedEvents([
      eventRecord({ id: 'legacy', slotsEnabled: true, slotTemplates: undefined }),
      eventRecord({ id: 'child', generated: true, parentEventId: 'legacy', slotsEnabled: true })
    ]);
    const index = eventIndex(memoryDb.read().events);
    expect(index.slotParents.size).toBe(0);
    expect(index.byParent.get('legacy')).toHaveLength(1);
  });

  it('shares indexed capacities and updates all copies without inspecting unrelated events', () => {
    const members = TestBed.inject(LocalActivityMembersRepository);
    const others = Array.from({ length: 300 }, (_, i) => eventRecord({ id: 'outside-' + i }));
    const first = eventRecord({ id: 'trip', capacityTotal: 12, acceptedMembers: 3, pendingMembers: 2 });
    seedEvents([...others, first, { ...first, userId: 'owner-2', capacityTotal: 19 }]);
    const initial = memoryDb.read();
    const keys = repository.eventKeys(initial.events, 'trip');
    expect(keys).toHaveLength(2);
    const unrelated = vi.fn(() => 'outside-299');
    Object.defineProperty(initial.events.byId[eventRecordKey(others[299])], 'id', { get: unrelated });
    memoryDb.write(state => ({ ...state, users: { ...state.users } }));
    expect(memoryDb.read().events).toBe(initial.events);
    expect(memoryDb.read()[ACTIVITY_MEMBERS_TABLE_NAME]).toBe(initial[ACTIVITY_MEMBERS_TABLE_NAME]);
    const owner = { ownerType: 'event' as const, ownerId: 'trip' };
    expect(members.resolveOwnerCapacityTotal(owner, 1)).toBe(12);
    expect(members.resolveOwnerCapacityTotal({ ...owner, ownerId: 'absent' }, 1)).toBe(4);
    members.replaceRecordsByOwner(owner, [], 10);
    const changed = memoryDb.read().events;
    expect(changed).not.toBe(initial.events);
    expect(repository.eventKeys(changed, 'trip')).toBe(keys);
    for (const key of keys) {
      expect(changed.byId[key]).toMatchObject({ acceptedMembers: 0, pendingMembers: 0, capacityTotal: 10 });
      expect(initial.events.byId[key].acceptedMembers).toBe(3);
    }
    members.replaceRecordsByOwner(owner, [], 10);
    members.replaceRecordsByOwner({ ...owner, ownerId: 'missing' }, [], 3);
    expect(memoryDb.read().events).toBe(changed);
    expect(unrelated).not.toHaveBeenCalled();
  });

  it('uses the existing event index for a single watch, unwatch or read among 300 unrelated events', () => {
    const others = Array.from({ length: 300 }, (_, i) => eventRecord({ id: 'other-' + i }));
    const target = eventRecord({ id: 'selected', watchingUserIds: ['other-viewer'] });
    seedEvents([...others, target, { ...target, userId: 'owner-2' }]);
    const table = memoryDb.read()[EVENTS_TABLE_NAME];
    const keys = repository.eventKeys(table, 'selected');
    expect(keys).toHaveLength(2);
    const read = vi.fn(() => others[299].id);
    Object.defineProperty(table.byId[eventRecordKey(others[299])], 'id', { get: read, configurable: true });

    expect(repository.peekKnownItemById(' viewer ', ' selected ')?.watched).toBe(false);
    expect(repository.peekKnownItemById('viewer', 'missing')).toBeNull();
    expect(read).not.toHaveBeenCalled();
    expect(repository.watchEvent('viewer', 'selected')?.watched).toBe(true);
    const watched = memoryDb.read()[EVENTS_TABLE_NAME];
    for (const key of keys) expect(watched.byId[key].watchingUserIds).toEqual(['other-viewer', 'viewer']);
    expect(repository.watchEvent('viewer', 'selected')?.watched).toBe(true);
    expect(memoryDb.read()[EVENTS_TABLE_NAME]).toBe(watched);
    expect(repository.unwatchEvent('viewer', 'selected')?.watched).toBe(false);
    for (const key of keys) expect(memoryDb.read()[EVENTS_TABLE_NAME].byId[key].watchingUserIds).toEqual(['other-viewer']);
    expect(read).not.toHaveBeenCalled();
  });

  it('selects the same visible copy as the personal list followed by Explore', () => {
    const direct = eventRecord({ id: 'owned', userId: 'viewer', creatorUserId: 'viewer', title: 'Mine' });
    const copy = eventRecord({ id: 'owned', title: 'Other copy', activity: 100 });
    const visible = eventRecord({ id: 'public', title: 'Earlier', activity: 10 });
    seedEvents([
      copy, direct, visible, { ...visible, userId: 'owner-2', title: 'Latest' },
      eventRecord({ id: 'member', acceptedMemberUserIds: ['viewer'] }),
      eventRecord({ id: 'followed', watchingUserIds: ['viewer'] }),
      eventRecord({ id: 'draft', status: 'DR' }),
      eventRecord({ id: 'private', visibility: 'Invitation only' }),
      eventRecord({ id: 'slot', eventType: 'slot', parentEventId: 'public' })
    ]);
    const visibleRecords = [...repository.queryItemsByUser('viewer'), ...repository.queryExploreItems('viewer')];
    for (const id of ['owned', 'public', 'member', 'followed', 'draft', 'private', 'slot', 'missing']) {
      expect(repository.peekKnownItemById('viewer', id)).toEqual(visibleRecords.find(record => record.id === id) ?? null);
    }
    expect(repository.peekKnownItemById('viewer', 'owned')?.title).toBe('Mine');
    expect(repository.peekKnownItemById('viewer', 'public')?.title).toBe('Latest');
    expect(repository.watchEvent('viewer', 'private')).toBeNull();
    expect(repository.watchEvent('viewer', 'draft')).toBeNull();
    expect(repository.watchEvent('', 'public')).toBeNull();
    expect(repository.unwatchEvent('viewer', ' ')).toBeNull();
  });

  it('checks a shared Explore link against only its indexed copies, using the same rules as the full list', () => {
    const unrelated = Array.from({ length: 300 }, (_, i) => eventRecord({ id: 'other-' + i }));
    const events = [
      eventRecord({ id: 'shared', status: 'DR' }),
      eventRecord({ id: 'shared', userId: 'owner-2', invitedMemberUserIds: ['viewer'] }),
      eventRecord({ id: 'draft', status: 'DR' }),
      eventRecord({ id: 'private', visibility: 'Invitation only' }),
      eventRecord({ id: 'slot', eventType: 'slot', parentEventId: 'shared' }),
      eventRecord({ id: 'owned', creatorUserId: 'viewer' })
    ];
    seedEvents([...unrelated, ...events]);
    const visible = new Set(repository.queryExploreItems('viewer', true).map(record => record.id));
    expect(visible.has('shared')).toBe(true);
    const table = memoryDb.read()[EVENTS_TABLE_NAME];
    repository.eventKeys(table, 'shared');
    const read = vi.fn(() => 'owner-1');
    Object.defineProperty(table.byId[eventRecordKey(unrelated[0])], 'creatorUserId', { get: read, configurable: true });
    for (const id of ['shared', 'draft', 'private', 'slot', 'owned', 'gone', '']) {
      expect(repository.canExploreEvent(' viewer ', id)).toBe(visible.has(id));
    }
    expect(repository.canExploreEvent(' ', 'shared')).toBe(false);
    expect(read).not.toHaveBeenCalled();
  });

  it('resolves aliases only on the preferred copy and preserves legacy key order', () => {
    const alternate = { ...eventRecord({ id: 'alternate', acceptedMembers: 2 }), sourceId: ' canonical ' };
    const direct = eventRecord({ id: 'canonical' });
    const other = eventRecord({ id: 'alternate', userId: 'owner-2', acceptedMembers: 1 });
    seedEvents([alternate, direct, other]);
    const table = memoryDb.read()[EVENTS_TABLE_NAME];
    expect(repository['sourceKeys'](table, 'canonical')).toEqual([eventRecordKey(alternate), eventRecordKey(direct)]);
    expect(repository['preferredEventBySource'](table, 'canonical')?.id).toBe('alternate');
    expect(repository['preferredEventBySource'](table, 'absent')).toBeNull();
    expect(repository.queryEventRecordById('', 'canonical')?.id).toBe('canonical');
    seedEvents([alternate, direct, { ...other, acceptedMembers: 3 }]);
    expect(repository['preferredEventBySource'](memoryDb.read()[EVENTS_TABLE_NAME], 'canonical')?.id).toBe('canonical');
    const key = eventRecordKey(direct);
    expect(repository['resolveStateRecordKeysFromTable']({ byId: { [key]: direct }, ids: ['stale', key, key] },
      direct.userId, direct.id)).toEqual([key]);
  });

  it('keeps the correct parent and isolates tournament rooms across separate event families', () => {
    const room = eventRecord({ id: 'room', parentEventId: 'parent', generated: true, eventType: 'tournament-room' });
    seedEvents([eventRecord({ id: 'parent' }), room, { ...room, id: 'sibling' },
      { ...room, id: 'unrelated', parentEventId: 'other' }, { ...room, id: 'slot', eventType: 'slot' }]);
    expect(repository.queryGeneratedTournamentRoomsByParent(' parent ').map(row => row.id)).toEqual(['room', 'sibling']);
    expect(repository.queryGeneratedTournamentRoomsByParent('missing')).toEqual([]);
    expect(repository.queryGeneratedTournamentRoomsByParent(' ')).toEqual([]);
    expect(repository.querySubEventsByEventId('', 'room')?.parentRecord.id).toBe('parent');
    expect(repository.querySubEventsByEventId('', 'parent')?.parentEventId).toBe('parent');
    expect(repository.querySubEventsByEventId('', 'unknown')).toBeNull();
  });

  it('updates generated dates without duplicating live slots or removing another parent’s occurrences', () => {
    const now = new Date('2030-04-18T10:00:00Z');
    vi.spyOn(Date, 'now').mockReturnValue(now.getTime());
    vi.spyOn(UiDateUtils, 'anchorDate').mockReturnValue(now);
    const parent = eventRecord({
      id: 'parent', slotsEnabled: true, frequency: 'One-time', slotTemplates: [
        { id: 'first', startAt: '2030-04-18T19:00:00.000Z' },
        { id: 'second', startAt: '2030-04-18T20:00:00.000Z' }
      ].map(slot => ({ ...slot, subEventDefinitions: [{
        id: 'visit', name: 'Visit', description: '', timing: 'During', offsetMinutes: 0,
        durationMinutes: 60, optional: false, capacityMin: 1, capacityMax: 4
      }] }))
    });
    seedEvents([parent]);
    repository.saveEventSnapshot({ ...parent, id: 'other' });
    repository.synchronizeEventMemberProjection('parent');
    const slots = (id: string) => repository.queryEventRecordById('', id)?.upcomingSlots ?? [];
    expect(slots('parent').map(slot => slot.slotTemplateId)).toEqual(['first', 'second']);
    const first = slots('parent')[0].id;
    const second = slots('parent')[1].id;
    const others = slots('other');
    expect(others).toHaveLength(2);
    repository.saveEventSnapshot({ ...parent, slotTemplates: parent.slotTemplates!.slice(1) });
    expect(repository.queryEventRecordById('', first)).toBeNull();
    expect(slots('parent').map(slot => slot.id)).toEqual([second]);
    expect(slots('other')).toEqual(others);
    repository.synchronizeEventMemberProjection('parent');
    expect(memoryDb.read()[EVENTS_TABLE_NAME].ids).toHaveLength(5);
  });

  it('updates 300 members across owner copies once without charging capacity for organizers', () => {
    seedUsers([user('owner-1', 'Owner'), user('viewer-1', 'Guest')]);
    const event = eventRecord({ id: 'parent', capacityTotal: 400 });
    seedEvents([event, { ...event, userId: 'owner-2', capacityTotal: 200 }]);
    repository.requestJoin('viewer-1', event.id, null, true);
    memoryDb.write(state => {
      const table = state[ACTIVITY_MEMBERS_TABLE_NAME];
      const key = 'event:parent';
      const original = table.byId[table.idsByOwnerKey[key][0]];
      const rows = Array.from({ length: 300 }, (_, i) => ({
        ...original, id: 'row-' + i, userId: 'member-' + i,
        organizerOnly: i === 0, status: i < 298 ? 'accepted' as const : 'pending' as const,
        pendingSource: i === 298 ? 'admin' as const : null
      }));
      const ids = rows.map(row => row.id);
      return { ...state, [ACTIVITY_MEMBERS_TABLE_NAME]: {
        byId: Object.fromEntries(rows.map(row => [row.id, row])), ids, idsByOwnerKey: { [key]: ids }
      } };
    });
    const project = vi.spyOn(LocalActivityMembersBuilder, 'eventMembership');
    const result = repository.synchronizeEventMemberProjection(event.id)!;
    expect(project).toHaveBeenCalledTimes(1);
    project.mockRestore();
    expect(result.acceptedMemberUserIds).toHaveLength(297);
    expect(result.acceptedMemberUserIds).not.toContain('member-0');
    expect(result.pendingMemberUserIds).toEqual(['member-298', 'member-299']);
    expect(result.invitedMemberUserIds).toEqual(['member-298']);
    expect(result.pendingRequestMemberUserIds).toEqual(['member-299']);
    const table = memoryDb.read()[EVENTS_TABLE_NAME];
    expect(table.byId[table.ids[0]]).toMatchObject({ acceptedMembers: 297, capacityTotal: 400, full: false });
    expect(table.byId[table.ids[1]]).toMatchObject({ acceptedMembers: 297, capacityTotal: 297, full: true });
  });

  it('keeps waiting-list requests pending even when an older snapshot lists the guest as accepted', () => {
    const event = eventRecord({ acceptedMemberUserIds: ['viewer-1'] });
    expect(LocalEventParticipationActionMapper.toResult(event, 'viewer-1', { pendingReason: 'waitlist' }))
      .toMatchObject({ membershipStatus: 'pending', pendingReason: 'waitlist' });
  });

  it('preserves the contact snapshot for an event with no invitation changes', () => {
    const contacts = { byOwnerUserId: {}, ownerUserIds: [] };
    const members = memoryDb.read()[ACTIVITY_MEMBERS_TABLE_NAME];
    expect(syncEventChatRequests(contacts, [eventRecord({ status: 'DR' })], members)).toBe(contacts);
  });

  it('opens and closes invitations in batches without touching requests for other events', () => {
    seedUsers([user('owner-1', 'Owner'), user('viewer-1', 'Guest')]);
    seedEvents([eventRecord()]);
    repository.requestJoin('viewer-1', 'event-1', null, false);
    const table = memoryDb.read()[ACTIVITY_MEMBERS_TABLE_NAME];
    const row = table.byId[table.idsByOwnerKey['event:event-1'][0]];
    const invite = { ...row, status: 'pending' as const, pendingSource: 'admin' as const, requestKind: 'invite' as const };
    const members = { ...table, byId: { a: invite, b: { ...invite, userId: 'other' } },
      idsByOwnerKey: { 'event:event-1': ['a', 'b'] } };
    const opened = syncEventChatRequests(memoryDb.read()[CONTACTS_TABLE_NAME], [eventRecord()], members);
    expect(Object.values(opened.chatAccessById!)).toHaveLength(2);
    expect(syncEventChatRequests(opened, [eventRecord({ id: 'other' })], members)).toBe(opened);
    const closed = syncEventChatRequests(opened, [eventRecord({ cancelled: true })], members);
    expect(Object.values(closed.chatAccessById!).map(row => row.status)).toEqual(['rejected', 'rejected']);
    expect(syncEventChatRequests(closed, [eventRecord({ cancelled: true })], members)).toBe(closed);
  });

  it('falls back to the event creator and ignores self invitations and missing membership buckets', () => {
    seedUsers([user('owner-1', 'Owner'), user('viewer-1', 'Guest')]);
    seedEvents([eventRecord()]);
    repository.synchronizeEventMemberProjection('event-1');
    repository.requestJoin('viewer-1', 'event-1', null, false);
    const table = memoryDb.read()[ACTIVITY_MEMBERS_TABLE_NAME];
    const id = table.idsByOwnerKey['event:event-1'][0];
    const request = table.byId[id];
    const sync = (invitedByUserId: string | null, pendingSource: 'admin' | 'member') => {
      memoryDb.write(state => ({ ...state, [ACTIVITY_MEMBERS_TABLE_NAME]: { ...table, byId: { ...table.byId,
        [id]: { ...request, status: 'pending', pendingSource, requestKind: pendingSource === 'admin' ? 'invite' : null, invitedByUserId }
      } } }));
      repository.synchronizeEventMemberProjection('event-1');
      return Object.values(memoryDb.read()[CONTACTS_TABLE_NAME].chatAccessById ?? {});
    };
    expect(sync('viewer-1', 'admin')).toEqual([]);
    expect(sync(null, 'admin')).toMatchObject([{ requestedBy: 'owner-1', status: 'pending' }]);
    expect(sync(null, 'member')).toMatchObject([{ status: 'approved' }]);
  });

  it.each([true, false])('stores and resolves a separate invitation request on membership change (accept=%s)', accept => {
    seedUsers([user('owner-1', 'Owner'), user('viewer-1', 'Guest')]);
    seedEvents([eventRecord()]);
    repository.requestJoin('viewer-1', 'event-1', null, false);
    memoryDb.write(state => {
      const table = state[ACTIVITY_MEMBERS_TABLE_NAME];
      const id = table.idsByOwnerKey['event:event-1'][0];
      const invitation = { ...table.byId[id], pendingSource: 'admin' as const, requestKind: 'invite' as const, invitedByUserId: 'owner-1' };
      return { ...state, [ACTIVITY_MEMBERS_TABLE_NAME]: { ...table, byId: { ...table.byId, [id]: invitation } } };
    });
    const requests = () => Object.values(memoryDb.read()[CONTACTS_TABLE_NAME].chatAccessById ?? {}).filter(r => r.eventId === 'event-1');
    repository.synchronizeEventMemberProjection('event-1');
    repository.synchronizeEventMemberProjection('event-1');
    expect(requests()).toMatchObject([{ rightUserId: 'viewer-1', requestedBy: 'owner-1', message: 'Waitlist Test Event', status: 'pending', version: 1 }]);
    if (accept) repository.requestJoin('viewer-1', 'event-1', null, true);
    else repository.leaveEvent('viewer-1', 'event-1', { removeMembershipOnly: true });
    expect(requests()).toMatchObject([{ status: accept ? 'approved' : 'rejected', version: 2 }]);
  });

  it('returns only the tournament room actually left with the parent event', () => {
    seedUsers([user('owner-1', 'Owner'), user('viewer-1', 'Guest')]);
    seedEvents([
      eventRecord({ id: 'parent', capacityTotal: 6 }),
      ...['joined', 'other'].map(id => eventRecord({
        id, parentEventId: 'parent', generated: true, eventType: 'tournament-room', capacityTotal: 6
      }))
    ]);
    repository.requestJoin('viewer-1', 'parent', 'joined', true);
    const leave = () => repository.leaveEvent('viewer-1', 'parent', { removeMembershipOnly: true });
    const joined = () => repository.queryAcceptedEventOwnerIdsByUser(['parent', 'joined', 'other'], 'viewer-1');
    expect(joined()).toEqual(new Set(['parent', 'joined']));
    const result = leave();
    expect(joined()).toEqual(new Set());
    expect(result?.rooms.map(room => room.id)).toEqual(['joined']);
    expect(result?.rooms[0].acceptedMemberUserIds).not.toContain('viewer-1');
    expect(leave()?.rooms).toEqual([]);
  });

  it('restores only rooms left with the parent after capacity becomes available', () => {
    seedUsers([user('owner-1', 'Owner'), user('viewer-1', 'Guest'), user('viewer-2', 'Peer')]);
    seedEvents([eventRecord({ id: 'parent', capacityTotal: 1 })]);
    repository.requestJoin('viewer-1', 'parent', null, true);
    const owner = { ownerType: 'subEvent' as const, ownerId: 'parent:stage' };
    memoryDb.write(state => {
      const table = state[ACTIVITY_MEMBERS_TABLE_NAME];
      const parent = table.byId[table.idsByOwnerKey['event:parent'][0]];
      const child = { ...parent, ...owner, id: 'stage', ownerKey: 'subEvent:parent:stage' };
      const other = { ...child, id: 'earlier', ownerId: 'parent:earlier', ownerKey: 'subEvent:parent:earlier', status: 'deleted' as const };
      return { ...state, [ACTIVITY_MEMBERS_TABLE_NAME]: {
        byId: { ...table.byId, stage: child, earlier: other }, ids: [...table.ids, 'stage', 'earlier'],
        idsByOwnerKey: { ...table.idsByOwnerKey, [child.ownerKey]: ['stage'], [other.ownerKey]: ['earlier'] }
      } };
    });
    const left = repository.leaveEvent('viewer-1', 'parent', { removeMembershipOnly: true });
    expect(left?.childRooms).toEqual([owner]);
    repository.requestJoin('viewer-2', 'parent', null, true);
    expect(repository.restoreItem('viewer-1', 'parent')).toBeNull();
    expect(memoryDb.read()[ACTIVITY_MEMBERS_TABLE_NAME].byId['stage'].status).toBe('deleted');
    repository.leaveEvent('viewer-2', 'parent', { removeMembershipOnly: true });
    expect(repository.restoreItem('viewer-1', 'parent')).toEqual([owner]);
    const members = memoryDb.read()[ACTIVITY_MEMBERS_TABLE_NAME];
    expect(members.byId['stage'].status).toBe('accepted');
    expect(members.byId['earlier'].status).toBe('deleted');
  });

  it('keeps the existing follow private until the organizer unblocks the viewer', async () => {
    const owner = user('owner-1', 'Owner');
    const viewer = { ...user('viewer-1', 'Guest'), following: { organizerIds: [owner.id], eventCount: 0 } };
    seedUsers([owner, viewer]);
    seedEvents([eventRecord()]);
    const following = TestBed.inject(LocalFollowingService);
    const count = () => memoryDb.read()[USERS_TABLE_NAME].byId[viewer.id].following?.eventCount;
    expect(count()).toBe(1);
    const block = (ids: string[]) => memoryDb.write(state => {
      const users = state[USERS_TABLE_NAME];
      return { ...state, [USERS_TABLE_NAME]: { ...users, byId: { ...users.byId,
        [owner.id]: { ...users.byId[owner.id], blockedUserIds: ids } } } };
    });
    block([viewer.id]);
    expect(count()).toBe(0);
    expect(await following.members(viewer.id)).toEqual([]);
    await expect(following.change(viewer.id, owner.id, true)).rejects.toThrow();
    block([]);
    expect(count()).toBe(1);
    expect((await following.members(viewer.id))[0].id).toBe(owner.id);
  });

  it('filters blocked organizers before Explore paging and prevents direct reads and new joins', () => {
    const owner = user('owner-1', 'Owner');
    const viewer = user('viewer-1', 'Guest');
    const third = user('third', 'Third');
    seedUsers([owner, viewer, third]);
    seedEvents([eventRecord()]);
    const total = (userId: string) => repository.queryEventExplorePage({
      userId, order: 'upcoming', view: 'day', friendsOnly: false, openSpotsOnly: false, topic: '', mode: '', limit: 1
    }).total;
    expect(total(viewer.id)).toBe(1);
    for (const [actor, peer] of [[owner, viewer], [viewer, owner]]) {
      seedUsers([{ ...actor, blockedUserIds: [peer.id] } as UserDto, peer, third]);
      expect(total(viewer.id)).toBe(0);
      expect(total(third.id)).toBe(1);
      expect(repository.queryEventRecordById(viewer.id, 'event-1')).toBeNull();
      expect(repository.requestJoin(viewer.id, 'event-1')).toBeNull();
    }
    seedUsers([owner, viewer, third]);
    expect(total(viewer.id)).toBe(1);
    repository.requestJoin(viewer.id, 'event-1', null, true);
    seedUsers([{ ...owner, blockedUserIds: [viewer.id] } as UserDto, viewer, third]);
    expect(repository.queryEventRecordById(viewer.id, 'event-1')?.id).toBe('event-1');
  });

  it('intersects selected organizers with current follows before counting and paging', () => {
    const viewer = { ...user('viewer', 'Guest'), following: {organizerIds: ['owner-1','second'], eventCount: 0} };
    seedUsers([viewer, user('owner-1','First'), user('second','Second'), user('third','Third')]);
    seedEvents(['owner-1','second','third'].map(id=>eventRecord({id, userId:id, creatorUserId:id})));
    const query = { userId: 'viewer', order:'upcoming' as const, view:'day' as const, followedOnly:true,
      friendsOnly:false, openSpotsOnly:false, topic:'', limit:1 };
    expect(repository.queryEventExplorePage(query).total).toBe(2);
    expect(repository.queryEventExplorePage({...query,followedOrganizerIds:['second','third']})).toMatchObject({
      total:1, records:[{creatorUserId:'second'}], nextCursor:null
    });
    expect(repository.queryEventExplorePage({...query,followedOrganizerIds:['third']}).total).toBe(0);
  });

  it('filters event formats before counting and paginating Explore', () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2030-04-18T10:00:00.000Z'));
    seedUsers([user('owner-1', 'Owner'), user('viewer-1', 'Viewer')]);
    seedEvents([
      eventRecord({ id: 'standard', mode: 'Casual' }),
      eventRecord({ id: 'mingle-a', mode: 'Mingle' }),
      eventRecord({ id: 'tournament', mode: 'Tournament' }),
      eventRecord({ id: 'mingle-b', mode: 'Mingle' })
    ]);
    const query = { userId: 'viewer-1', order: 'upcoming' as const, view: 'day' as const,
      friendsOnly: false, openSpotsOnly: false, topic: '', mode: 'Mingle' as const, limit: 1 };
    const first = repository.queryEventExplorePage(query);
    expect(first.total).toBe(2);
    expect(first.records).toHaveLength(1);
    expect(first.records[0].mode).toBe('Mingle');
    const second = repository.queryEventExplorePage({ ...query, cursor: first.nextCursor });
    expect(second.records).toHaveLength(1);
    expect(second.records[0].id).not.toBe(first.records[0].id);
    expect(second.nextCursor).toBeNull();
    expect(repository.queryEventExplorePage({ ...query, mode: '', limit: 10 }).total).toBe(4);
    vi.restoreAllMocks();
  });

  it('keeps separate event badges for current membership, pending reviews, hosting, watchlist and trash', () => {
    const viewer = 'viewer-1';
    const own = { userId: viewer, creatorUserId: viewer };
    const accepted = { acceptedMemberUserIds: [viewer] };
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2030-04-18T20:00:00.000Z'));
    try {
      seedEvents([
        eventRecord({ id: 'going', ...accepted }),
        eventRecord({ id: 'ended', ...accepted, endAtIso: '2030-04-18T20:00:00.000Z' }),
        eventRecord({ id: 'pending', pendingRequestMemberUserIds: [viewer] }),
        eventRecord({ id: 'invited', invitedMemberUserIds: [viewer] }),
        eventRecord({ id: 'hosting', ...own }),
        eventRecord({ id: 'draft', ...own, status: 'DR' }),
        eventRecord({ id: 'review', ...own, status: 'UR' }),
        eventRecord({ id: 'trash', ...own, status: 'T' }),
        eventRecord({ id: 'watched', watchingUserIds: [viewer] }),
        eventRecord({ id: 'unrelated' })
      ]);
      const count = () => repository.queryUserEventCounterSnapshot(' viewer-1 ');
      expect(count()).toEqual({
        events: 1, invitations: 1, hosting: 3,
        event: { all: 6, active: 1, pending: 2, invitations: 1, hosting: 3, drafts: 1, watchlist: 1, trash: 1 }
      });
      const ids = (scope: ContractTypes.ActivitiesEventScope) =>
        repository.queryActivitiesEventRecordPage(viewer, eventsPage(scope)).records.map(item => item.id).sort();
      expect(ids('active-events')).toEqual(['going']);
      expect(ids('invitations')).toEqual(['invited']);
      expect(ids('my-events')).toEqual(['draft', 'hosting', 'review']);
      expect(ids('pending')).toEqual(['pending', 'review']);
      expect(ids('drafts')).toEqual(['draft']);
      expect(ids('trash')).toEqual(['trash']);
      expect(ids('watchlist')).toEqual(['watched']);
      expect(ids('all')).toEqual(['draft', 'going', 'hosting', 'invited', 'pending', 'review']);
      repository.unwatchEvent(viewer, 'watched');
      expect(count().event.watchlist).toBe(0);
      expect(repository.queryUserEventCounterSnapshot('  ').event).toEqual({
        all: 0, active: 0, pending: 0, invitations: 0, hosting: 0, drafts: 0, watchlist: 0, trash: 0
      });
    } finally { now.mockRestore(); }
  });

  it('uses one projection per event for the entire badge snapshot', () => {
    seedEvents(Array.from({ length: 300 }, (_, i) =>
      eventRecord({ id: 'member-' + i, acceptedMemberUserIds: ['viewer'] })));
    const normalized = vi.spyOn(repository as unknown as PickEventMethods, 'normalizePersistedEventRecord');
    expect(repository.queryUserEventCounterSnapshot('viewer').event.active).toBe(300);
    expect(normalized).toHaveBeenCalledTimes(300);
  });

  it('keeps direct and member records ahead of public watches and hides private and draft watches', () => {
    seedEvents([
      eventRecord({ id: 'public', watchingUserIds: ['viewer', 'guest'] }),
      eventRecord({ id: 'private', visibility: 'Invitation only', watchingUserIds: ['viewer'] }),
      eventRecord({ id: 'draft', status: 'DR', watchingUserIds: ['viewer'] }),
      eventRecord({ id: 'member', acceptedMemberUserIds: ['viewer'], watchingUserIds: ['viewer'] }),
      eventRecord({ id: 'invited', invitedMemberUserIds: ['guest'] }),
      eventRecord({ id: 'pending', pendingRequestMemberUserIds: ['guest'] }),
      eventRecord({ id: 'direct', creatorUserId: 'viewer', userId: 'viewer' })
    ]);
    const invitations = repository.queryInvitationItemsByUser('guest');
    expect(invitations.map(row => row.id)).toEqual(['invited']);
    expect(repository.queryInvitationItemsByUser('guest', ' invited ')).toEqual(invitations);
    expect(repository.queryInvitationItemsByUser('guest', 'pending')).toEqual([]);
    expect(repository.queryInvitationItemsByUser('viewer', 'invited')).toEqual([]);
    expect(repository.queryItemsByUser(' viewer ').map(record => record.id)).toEqual(['direct', 'member', 'public']);
    expect(repository.queryItemsByUser('guest').map(record => record.id)).toEqual(['invited', 'pending', 'public']);
    expect(repository.queryHostingItemsByUser('viewer').map(record => record.id)).toEqual(['direct']);
  });

  it('preserves the draft through trash, restores once and clears cancellation on republish', () => {
    const owner = 'owner-1';
    const id = 'editable';
    const record = eventRecord({ id, ticketing: true });
    const read = () => memoryDb.read()[EVENTS_TABLE_NAME].byId[eventRecordKey(record)];
    seedEvents([record, eventRecord({ id: 'other' })]);
    repository.unpublishItem('other-viewer', id);
    expect(read().status).toBe('A');
    repository.unpublishItem(owner, id);
    expect(read().status).toBe('DR');
    const drafts = eventsPage('my-events');
    drafts.filters = { ...drafts.filters!, hostingPublicationFilter: 'drafts' };
    expect(repository.queryActivitiesEventRecordPage(owner, drafts).records.map(item => item.id)).toEqual([id]);
    repository.trashItem(owner, id);
    repository.trashItem(owner, id);
    expect(repository.isItemTrashed(owner, id)).toBe(true);
    expect(read().statusBeforeSuppression).toBe('DR');
    expect(repository.queryActivitiesEventRecordPage(owner, eventsPage('trash')).records).toContainEqual(expect.objectContaining({ id, ticketing: true }));
    repository.restoreItem(owner, id);
    expect(read()).toMatchObject({ status: 'DR', statusBeforeSuppression: null, trashedAtIso: null });
    repository.publishItem(owner, id);
    repository.cancelItem(owner, id);
    expect(read().cancelled).toBe(true);
    repository.publishItem(owner, id);
    expect(read()).toMatchObject({ status: 'A', cancelled: false, cancellationRefundsPending: false });
    expect(repository.queryActivitiesEventRecordPage(owner, eventsPage('trash')).records).toEqual([]);
    expect(read().ticketing).toBe(true);
    expect(repository.isItemTrashed('', id)).toBe(false);
    expect(repository.isItemTrashed(owner, 'unknown')).toBe(false);
    repository.trashItem(' ', id);
    repository.trashItem(owner, '');
    repository.trashItem('other-viewer', id);
    expect(read().status).toBe('A');
  });

  it('creates a personal trash copy for a participant without hiding the organizer event', () => {
    const original = eventRecord({ acceptedMemberUserIds: ['viewer'] });
    seedEvents([original]);
    expect(repository.queryActivitiesEventRecordPage('viewer', eventsPage('active-events')).total).toBe(1);
    expect(repository.queryActivitiesEventRecordPage(' ', eventsPage('active-events')).total).toBe(0);
    expect(repository.leaveEvent('viewer', original.id)?.record).toMatchObject({ userId: 'viewer', status: 'T' });
    expect(repository.isItemTrashed('viewer', original.id)).toBe(true);
    expect(repository.isItemTrashed(original.creatorUserId, original.id)).toBe(false);
    expect(repository.queryActivitiesEventRecordPage('viewer', eventsPage('trash')).records.map(item => item.id)).toEqual([original.id]);
    repository.restoreItem('viewer', original.id);
    expect(repository.isItemTrashed('viewer', original.id)).toBe(false);
    expect(repository.queryActivitiesEventRecordPage('viewer', eventsPage('active-events')).total).toBe(1);
  });

  it('resolves a personal invitation before the active host and keeps legacy storage keys readable', () => {
    const host = eventRecord({ invitedMemberUserIds: ['viewer'] });
    const invitation = { ...host, userId: 'viewer', type: 'invitations' as const, status: 'T' as const };
    seedEvents([host, invitation]);
    expect(repository.isItemTrashed(' viewer ', host.id)).toBe(true);
    expect(repository.isItemTrashed(host.creatorUserId, host.id)).toBe(false);
    expect(repository.isItemTrashed('outsider', host.id)).toBe(false);
    memoryDb.write(state => ({
      ...state, [EVENTS_TABLE_NAME]: { ids: ['legacy'], byId: { legacy: invitation } }
    }));
    expect(repository.isItemTrashed('viewer', host.id)).toBe(true);
  });

  function stage(overrides: Partial<ContractTypes.SubEventDTO> = {}): ContractTypes.SubEventDTO {
    return {
      id: 'first', name: 'Qualifier', description: '', stageStatus: 'RS',
      startAt: '2030-04-18T19:00:00Z', endAt: '2030-04-18T22:00:00Z',
      tournamentLeaderboardType: 'Score', groupsCount: 2, optional: false, capacityMin: 1, capacityMax: 8,
      membersAccepted: 0, membersPending: 0, carsPending: 0, accommodationPending: 0, suppliesPending: 0,
      ...overrides
    };
  }

  it('never applies an unaddressed stage command to the first round', () => {
    seedEvents([eventRecord({ subEvents: [stage({ stageStatus: 'SR' })] })]);
    const request = { sourceId: 'event-1', userId: 'owner-1', action: 'finalize-stage' };
    expect(repository.applyStageAction({ ...request, userId: 'guest', subEventIndex: 0 })).toBeNull();
    expect(repository.applyStageAction({ ...request, sourceId: 'absent', subEventIndex: 0 })).toBeNull();
    expect(repository.applyStageAction({ ...request, action: 'unknown', subEventIndex: 0 })).toBeNull();
    expect(repository.applyStageAction({ ...request, userId: ' ', subEventIndex: 0 })).toBeNull();
    expect(repository.applyStageAction({ ...request, sourceId: ' ', subEventIndex: 0 })).toBeNull();
    expect(repository.applyStageAction(request)).toBeNull();
    expect(repository.applyStageAction({ ...request, subEventId: 'missing', subEventIndex: null })).toBeNull();
    expect(repository.applyStageAction({ ...request, subEventIndex: 0 })?.stageResultRevision).toBe(1);
  });

  it('runs a tournament from opening through suspension, score review, reopening and refinalization', () => {
    const first = stage();
    const later = stage({ id: 'second', name: 'Final' });
    const host = eventRecord({ subEvents: [first, later], autoInviter: true });
    const copy = { ...host, userId: 'other', subEvents: [later, first] };
    seedEvents([copy, host]);
    const apply = (action: string, reason?: string) => repository.applyStageAction({
      userId: 'owner-1', sourceId: host.id, subEventId: 'first', subEventIndex: 1, action, reason
    });
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2030-04-18T18:59:59Z'));
    try {
      expect(apply('start-tournament')?.stageStatus).toBe('RS');
      now.mockReturnValue(Date.parse(first.startAt));
      expect(apply('start-tournament')).toMatchObject({ stageStatus: 'A', autoInviter: false, subEventIndex: 0 });
      expect(apply('suspend-tournament', '  weather  ')).toMatchObject({ stageStatus: 'S', stageStatusReason: 'weather' });
      expect(apply('resume-tournament')?.stageStatus).toBe('A');
      expect(apply('close-stage')?.stageStatus).toBe('A');
      now.mockReturnValue(Date.parse(first.endAt) + 1);
      expect(apply('suspend-tournament')?.stageStatus).toBe('A');
      expect(apply('close-stage')?.stageStatus).toBe('SR');
      expect(apply('finalize-stage')).toMatchObject({
        stageStatus: 'F', stageFinalizedByUserId: 'owner-1', stageResultRevision: 1
      });
      expect(apply('finalize-stage')?.stageResultRevision).toBe(1);
      expect(apply('reopen-scores')).toMatchObject({ stageStatus: 'SR', stageFinalizedAt: null, stageResultRevision: 1 });
      expect(apply('finalize-stage')?.stageResultRevision).toBe(2);
      const table = memoryDb.read()[EVENTS_TABLE_NAME];
      expect(table.byId[eventRecordKey(host)].subEvents?.map(item => item.stageStatus)).toEqual(['F', 'RS']);
      expect(table.byId[eventRecordKey(copy)].subEvents?.map(item => item.stageStatus)).toEqual(['RS', 'F']);
    } finally { now.mockRestore(); }
  });

  it('does not reopen scores once a later stage is in use', () => {
    const first = stage({ stageStatus: 'F' });
    const request = { sourceId: 'event-1', userId: 'owner-1', action: 'reopen-scores', subEventIndex: 0 };
    const later = stage({ id: 'final', stageStatus: 'A', stageStatusUpdatedAt: '2030-04-20T12:00:00Z' });
    seedEvents([eventRecord({ subEvents: [first, later] })]);
    expect(repository.applyStageAction(request)?.stageStatus).toBe('F');
    seedEvents([eventRecord({ subEvents: [first, { ...later, stageStatusUpdatedAt: null }] })]);
    expect(repository.applyStageAction(request)).toMatchObject({ stageStatus: 'SR', stageResultRevision: 1 });
  });

  function tournamentBoard(mode: 'Score' | 'Fifa', terminal = false) {
    const eventId = 'cup';
    const subEventId = 'first';
    const groupId = 'first-group-1';
    const ownerId = [eventId, subEventId, groupId].join(':');
    const ownerKey = 'group:' + ownerId;
    seedUsers([user('owner-1', 'Host'), user('a', 'Alex')]);
    seedEvents([eventRecord({
      id: eventId, mode: 'Tournament', capacityTotal: 4, capacityMax: 4,
      subEvents: [stage({
        tournamentLeaderboardType: mode, capacityMax: 4, tournamentGroupCapacityMin: 2,
        tournamentGroupCapacityMax: 4, tournamentAdvancePerGroup: 2
      })]
    })]);
    repository.requestJoin('a', eventId, null, true);
    memoryDb.write(state => {
      const table = state[ACTIVITY_MEMBERS_TABLE_NAME];
      const original = table.byId[table.idsByOwnerKey['event:cup'][0]];
      const rows = ['a', 'a:b', 'b:c', 'c'].map((userId, index) => ({
        ...original, ownerKey, ownerId, ownerType: 'group' as const, id: 'group-' + index, userId,
        name: ['Alex', 'Ben', 'Cam', 'Dan'][index],
        status: terminal && index === 2 ? 'disqualified' as const
          : terminal && index === 3 ? 'removed' as const : 'accepted' as const
      }));
      const ids = rows.map(row => row.id);
      return { ...state, [ACTIVITY_MEMBERS_TABLE_NAME]: {
        byId: { ...table.byId, ...Object.fromEntries(rows.map(row => [row.id, row])) },
        ids: [...table.ids, ...ids], idsByOwnerKey: { ...table.idsByOwnerKey, [ownerKey]: ids }
      } };
    });
    const request = { actorUserId: 'owner-1', eventId, subEventId, groupId, mode };
    const save = (changes: Partial<ContractTypes.SubEventLeaderboardEntryUpsertRequestDTO>) =>
      repository.upsertSubEventLeaderboardEntry({ ...request, ...changes })!.groups[0];
    return { save, request, read: () => repository.querySubEventLeaderboard(eventId, subEventId)!.groups[0] };
  }

  it('preserves each distinct pairing and replaces the same game with reversed home and away sides', () => {
    const { read, save } = tournamentBoard('Fifa');
    expect(read().members.map(member => member.id)).toEqual(['a', 'a:b', 'b:c', 'c']);
    const first = save({ homeMemberId: 'a', awayMemberId: 'b:c', homeScore: 2, awayScore: 0 });
    const matchId = first.fifaMatches[0].id;
    const second = save({ homeMemberId: 'a:b', awayMemberId: 'c', homeScore: 0, awayScore: 1 });
    expect(second.fifaMatches).toHaveLength(2);
    expect(second.advancingMemberIds).toEqual(['a', 'c']);
    const replay = save({ homeMemberId: 'b:c', awayMemberId: 'a', homeScore: 1, awayScore: 1, note: ' draw ' });
    expect(replay.fifaMatches).toMatchObject([{ id: matchId, note: 'draw' }, { homeMemberId: 'a:b' }]);
    expect(replay.fifaRows[0]).toMatchObject({ memberId: 'c', points: 3, wins: 1, played: 1, goalDiff: 1 });
    expect(replay.fifaRows[1]).toMatchObject({ points: 1, draws: 1, played: 1 });
    expect(replay.fifaRows[3]).toMatchObject({ memberId: 'a:b', points: 0, losses: 1 });
    expect(first.fifaMatches[0].homeScore).toBe(2);
    replay.fifaMatches[0].note = 'local edit';
    expect(read().fifaMatches[0].note).toBe('draw');
  });

  it('accumulates score entries, separates terminal standings and returns detached results', () => {
    const { save, read } = tournamentBoard('Score', true);
    const first = save({ memberId: 'a:b', scoreValue: 4.9, note: ' round one ' });
    expect(first.scoreEntries[0]).toMatchObject({ value: 4, note: 'round one' });
    save({ memberId: 'b:c', scoreValue: 30 });
    save({ memberId: 'c', scoreValue: 7 });
    save({ memberId: 'unknown', scoreValue: 15 });
    const last = save({ memberId: 'a:b', scoreValue: -1 });
    expect(first.scoreEntries).toHaveLength(1);
    expect(last.advancingMemberIds).toEqual(['a:b', 'a']);
    expect(last.scoreRows).toMatchObject([
      { memberId: 'a:b', total: 3, updates: 2, positionLabel: '1' },
      { memberId: 'a', total: 0, positionLabel: '2' },
      { memberId: 'b:c', total: 30, positionLabel: 'DQ' },
      { memberId: 'c', total: 7, positionLabel: 'R' },
      { positionLabel: 'V' }, { positionLabel: 'V' }
    ]);
    last.scoreEntries[0].note = 'changed';
    expect(read().scoreEntries[0].note).toBe('round one');
  });

  it('keeps historical matches visible without using removed opponents to decide advancement', () => {
    const { save } = tournamentBoard('Fifa', true);
    const group = save({ homeMemberId: 'a:b', awayMemberId: 'c', homeScore: 4, awayScore: 1 });
    expect(group.fifaRows[0]).toMatchObject({ memberId: 'a:b', points: 3 });
    expect(group.advancingMemberIds).toEqual(['a', 'a:b']);
  });

  it('ignores incomplete score commands, self matches and missing events or stages', () => {
    const { request, save } = tournamentBoard('Fifa', true);
    expect(repository.querySubEventLeaderboard('', 'first')).toBeNull();
    expect(repository.querySubEventLeaderboard('cup', ' ')).toBeNull();
    expect(repository.querySubEventLeaderboard('cup', 'missing')).toBeNull();
    expect(repository.querySubEventLeaderboard('unknown', 'first')).toBeNull();
    for (const key of ['groupId', 'eventId', 'subEventId']) {
      expect(repository.upsertSubEventLeaderboardEntry({ ...request, [key]: ' ' })).toBeNull();
    }
    expect(save({ mode: 'Score' }).scoreEntries).toHaveLength(0);
    expect(save({}).fifaMatches).toHaveLength(0);
    expect(save({ homeMemberId: 'a' }).fifaMatches).toHaveLength(0);
    expect(save({ homeMemberId: 'a', awayMemberId: 'a' }).fifaMatches).toHaveLength(0);
    save({ homeMemberId: 'a', awayMemberId: 'missing' });
    const board = save({ homeMemberId: 'b:c', awayMemberId: 'c', homeScore: -5, awayScore: 2 });
    expect(board.fifaRows.map(row => row.positionLabel)).toEqual(['1', '2', 'DQ', 'R', 'V', 'V']);
    expect(board.fifaRows[2]).toMatchObject({ played: 1, losses: 1, goalsFor: 0, goalsAgainst: 2 });
  });

  const groupRequest = {
    actorUserId: 'owner-1', eventId: 'cup', subEventId: 'first', name: ' Extra ', capacityMin: 3, capacityMax: 1
  };
  const groupQuery = { userId: 'owner-1', eventId: 'cup', stageId: 'first' };

  it('keeps active group IDs unique across a deletion gap and updates the stage count', () => {
    tournamentBoard('Score');
    const add = (name: string) => repository.saveTournamentGroup({ ...groupRequest, name })!.stages[0].groups;
    const first = add(' Pool 1 ').at(-1)!;
    expect(first).toMatchObject({
      name: 'Pool 1', id: 'cup:first:manual-group:1', capacityMin: 3, capacityMax: 3,
      memberOwnerId: 'cup:first:manual-group:1', source: 'manual'
    });
    const second = add('Pool 2').at(-1)!;
    expect(second.id).toBe('cup:first:manual-group:2');
    const deleted = repository.deleteTournamentGroup({ ...groupRequest, groupId: first.id });
    expect(deleted?.stages[0].groups.map(group => group.id)).toEqual(['first-group-1', second.id]);
    const groups = add('Pool 3');
    expect(groups.map(group => group.id)).toEqual(['first-group-1', second.id, 'cup:first:manual-group:3']);
    const edited = repository.saveTournamentGroup({ ...groupRequest, groupId: second.id });
    expect(edited?.stages[0].groups[1]).toMatchObject({ name: 'Extra', id: second.id });
    expect(memoryDb.read()[ACTIVITY_SUB_EVENT_STAGE_RUNTIME_TABLE_NAME].byId['cup:first'].groupsCount).toBe(3);
    const snapshot = repository.queryTournamentStageSnapshot(groupQuery);
    expect(snapshot.groups).toEqual(edited?.stages[0].groups);
    expect(snapshot.leaderboard?.groups.map(group => group.groupId)).toEqual(groups.map(group => group.id));
    expect(repository.queryTournamentGroups(groupQuery)).toEqual(edited);
  });

  it('reads only the requested stage and owner buckets, even with other tournaments in storage', () => {
    tournamentBoard('Fifa');
    repository.saveTournamentGroup(groupRequest);
    repository.saveTournamentGroup({ ...groupRequest, slotId: 'cup:slot:later' });
    const db = memoryDb.read();
    const groups = db[ACTIVITY_SUB_EVENT_GROUPS_TABLE_NAME];
    const runtimes = db[ACTIVITY_SUB_EVENT_STAGE_RUNTIME_TABLE_NAME];
    const unrelated = vi.fn();
    Object.defineProperty(groups.byId, groups.idsByOwnerKey['cup:slot:later:first'][0],
      { enumerable: true, get: unrelated });
    Object.defineProperty(runtimes.byId, 'cup:slot:later:first', { enumerable: true, get: unrelated });
    const rows = repository.queryTournamentStageGroups({ ...groupQuery, userId: 'a' });
    expect(rows[0]).toMatchObject({ viewerAccepted: true, membersAccepted: 4, membersPending: 0 });
    expect(rows[1]).toMatchObject({ source: 'manual', viewerAccepted: false });
    expect(unrelated).not.toHaveBeenCalled();
  });

  it('rejects group changes outside the selected event, including an unrelated slot passed to a host', () => {
    seedEvents([
      eventRecord({ id: 'cup', subEvents: [stage()] }),
      eventRecord({ id: 'rival', userId: 'other', creatorUserId: 'other', subEvents: [stage()] })
    ]);
    const own = repository.saveTournamentGroup({ ...groupRequest, actorUserId: 'other', eventId: 'rival' });
    const groupId = own!.stages[0].groups.at(-1)!.id;
    const read = () => repository.queryTournamentGroups({ userId: 'other', eventId: 'rival' });
    repository.saveTournamentGroup({ ...groupRequest, slotId: 'rival', groupId, name: 'Overwrite' });
    expect(read()).toEqual(own);
    repository.deleteTournamentGroup({ ...groupRequest, slotId: 'rival', groupId });
    expect(read()).toEqual(own);
    repository.saveTournamentGroup({ ...groupRequest, slotId: 'rival:slot:absent' });
    expect(memoryDb.read()[ACTIVITY_SUB_EVENT_GROUPS_TABLE_NAME].ids).toHaveLength(1);
  });

  it('preserves pending counters for both group members and resources when syncing to the event', () => {
    tournamentBoard('Score');
    repository.saveTournamentGroup(groupRequest);
    memoryDb.write(state => {
      const members = state[ACTIVITY_MEMBERS_TABLE_NAME];
      const runtime = state[ACTIVITY_SUB_EVENT_STAGE_RUNTIME_TABLE_NAME];
      const record = runtime.byId['cup:first'];
      const metrics = { accepted: 1, pending: 2, capacityMin: 2, capacityMax: 1 };
      return { ...state,
        [ACTIVITY_MEMBERS_TABLE_NAME]: { ...members, byId: { ...members.byId,
          'group-2': { ...members.byId['group-2'], status: 'pending' as const }
        } },
        [ACTIVITY_SUB_EVENT_STAGE_RUNTIME_TABLE_NAME]: { ...runtime, byId: { ...runtime.byId,
          [record.id]: { ...record, groupResourceMetricsByAssetOwnerId: {
            'first-group-1': { car: { Transport: metrics }, van: { Transport: metrics } }
          } }
        } }
      };
    });
    const rows = repository.queryTournamentStageGroups(groupQuery);
    expect(rows[0].resourceMetricsByType?.['Transport']).toEqual({ accepted: 2, pending: 4, capacityMin: 4, capacityMax: 4 });
    expect(repository.queryTournamentStagePending('cup', 'first')).toBe(5);
    repository.syncTournamentStagePending('cup', 'first');
    const events = memoryDb.read()[EVENTS_TABLE_NAME];
    expect(events.byId[events.ids[0]]).toMatchObject({ activity: 5, subEvents: [{ groupsPending: 5 }] });
  });

  it('cleans parent and slot groups even when the service has already retired their stage runtimes', () => {
    seedEvents([
      eventRecord({ id: 'cup', subEvents: [stage(), stage({ id: 'second' })] }),
      eventRecord({ id: 'cup2', subEvents: [stage()] })
    ]);
    repository.saveTournamentGroup(groupRequest);
    repository.saveTournamentGroup({ ...groupRequest, slotId: 'cup:slot:later' });
    repository.saveTournamentGroup({ ...groupRequest, subEventId: 'second' });
    repository.saveTournamentGroup({ ...groupRequest, eventId: 'cup2' });
    const runtime = TestBed.inject(LocalActivitySubEventStageRuntimeRepository);
    expect(runtime.markRecordsDeletedByParentSubEventIds('cup', ['first'])).toBe(2);
    expect(repository.markTournamentGroupsDeletedByParentSubEventIds('cup', ['missing'])).toBe(0);
    expect(repository.markTournamentGroupsDeletedByParentSubEventIds('cup', ['first'])).toBe(2);
    expect(repository.markTournamentGroupsDeletedByParentSubEventIds('cup', ['first'])).toBe(0);
    const manual = (eventId: string, stageId = 'first', slotId?: string) =>
      repository.queryTournamentStageGroups({ eventId, stageId, slotId }).filter(row => row.source === 'manual');
    expect(manual('cup')).toEqual([]);
    expect(manual('cup', 'first', 'cup:slot:later')).toEqual([]);
    expect(manual('cup', 'second')).toHaveLength(1);
    expect(manual('cup2')).toHaveLength(1);
  });

  it('does not erase scores when a stale delete targets a generated group', () => {
    const { save, read, request } = tournamentBoard('Score');
    save({ memberId: 'a', scoreValue: 9 });
    repository.deleteTournamentGroup(request);
    expect(read().scoreEntries).toHaveLength(1);
  });

  it('returns empty results for unaddressed stages and leaves group changes to admins', () => {
    tournamentBoard('Score');
    expect(repository.queryTournamentGroups({ ...groupQuery, userId: ' ' })).toBeNull();
    expect(repository.queryTournamentGroups({ ...groupQuery, eventId: '' })).toBeNull();
    expect(repository.queryTournamentStageGroups({ ...groupQuery, stageId: 'missing' })).toEqual([]);
    expect(repository.queryTournamentStageGroups({ ...groupQuery, eventId: '' })).toEqual([]);
    expect(repository.queryTournamentStageSnapshot({ ...groupQuery, stageId: '' }))
      .toEqual({ groups: [], leaderboard: null });
    expect(repository.saveTournamentGroup({ ...groupRequest, name: ' ' })).toBeNull();
    expect(repository.saveTournamentGroup({ ...groupRequest, actorUserId: 'a' })?.canManage).toBe(false);
    expect(repository.saveTournamentGroup({ ...groupRequest, eventId: 'missing' })).toBeNull();
    const groups = repository.saveTournamentGroup(groupRequest)!.stages[0].groups;
    const groupId = groups.at(-1)!.id;
    const denied = repository.deleteTournamentGroup({ ...groupRequest, groupId, actorUserId: 'a' });
    expect(denied?.stages[0].groups.map(group => group.id)).toEqual(groups.map(group => group.id));
    expect(repository.markTournamentGroupsDeletedByParentSubEventIds('cup', [])).toBe(0);
    repository.syncTournamentStagePending('', 'first');
    repository.syncTournamentStagePending('cup', '');
    expect(repository.queryTournamentStageGroups(groupQuery)).toEqual(groups);
  });

  it('uses the selected slot for both groups and scores, even before a slot has its own event copy', () => {
    tournamentBoard('Score');
    const slotId = 'cup:slot:later';
    const group = repository.saveTournamentGroup({ ...groupRequest, slotId })!.stages[0].groups.at(-1)!;
    const slot = { ...groupQuery, slotId };
    const score = { actorUserId: 'owner-1', eventId: slotId, subEventId: 'first', groupId: group.id,
      mode: 'Score' as const, memberId: 'a', scoreValue: 4 };
    repository.upsertSubEventLeaderboardEntry(score);
    const snapshot = repository.queryTournamentStageSnapshot(slot);
    expect(snapshot.groups.at(-1)?.id).toBe(group.id);
    expect(snapshot.leaderboard?.eventId).toBe(slotId);
    expect(snapshot.leaderboard?.groups.at(-1)).toMatchObject({
      groupId: group.id, scoreEntries: [expect.objectContaining({ memberId: 'a', value: 4 })]
    });
    expect(repository.querySubEventLeaderboard('cup', 'first')?.groups).toHaveLength(1);
    expect(repository.queryAcceptedTournamentStageMemberUserIds(slotId, stage())).toEqual([]);
    repository.deleteTournamentGroup({ ...groupRequest, slotId, groupId: group.id });
    repository.saveTournamentGroup({ ...groupRequest, slotId });
    expect(repository.queryTournamentStageSnapshot(slot).leaderboard?.groups.at(-1)?.scoreEntries).toEqual([]);
  });

  it('combines pending resources from generated slots without dropping the other stages or duplicating a slot', () => {
    const host = eventRecord({ id: 'cup', subEvents: [stage(), stage({ id: 'second', groupsPending: 3 })] });
    const first = 'cup:slot:day';
    const second = 'cup:slot:night';
    seedEvents([host, { ...host, userId: 'copy' }, { ...host, id: 'other' }]);
    for (const slotId of [first, second]) repository.saveTournamentGroup({ ...groupRequest, slotId });
    memoryDb.write(state => {
      const runtime = state[ACTIVITY_SUB_EVENT_STAGE_RUNTIME_TABLE_NAME];
      const byId = { ...runtime.byId };
      for (const slotId of [first, second]) {
        const id = slotId + ':first';
        const groupId = id + ':manual-group:1';
        byId[id] = { ...byId[id], groupResourceMetricsByAssetOwnerId: {
          [groupId]: {
            car: { Transport: { accepted: 0, pending: 2, capacityMin: 1, capacityMax: 3 } },
            empty: { Transport: { accepted: 1, pending: 0, capacityMin: 0, capacityMax: 0 } }
          }
        } };
      }
      return { ...state, [ACTIVITY_SUB_EVENT_STAGE_RUNTIME_TABLE_NAME]: { ...runtime, byId } };
    });
    repository.syncTournamentStagePending(first, 'first');
    const events = memoryDb.read()[EVENTS_TABLE_NAME];
    for (const id of events.ids.slice(0, 2)) {
      expect(events.byId[id]).toMatchObject({ activity: 7, subEvents: [{ groupsPending: 4 }, { groupsPending: 3 }] });
    }
    expect(events.byId[events.ids[2]].activity).toBe(0);
  });

  it('allows the parent host to manage a persisted slot only in the same workspace', () => {
    seedUsers([{ ...user('owner-1', 'Host'), workspaceGroupId: 'home' },
      { ...user('helper', 'Helper'), workspaceGroupId: 'home' },
      { ...user('other', 'Other'), workspaceGroupId: 'away' }]);
    const host = eventRecord({ id: 'cup', subEvents: [stage()] });
    const slot = { ...host, eventType: 'slot' as const, id: 'persisted', parentEventId: 'cup', creatorUserId: 'helper' };
    seedEvents([host, slot, { ...slot, id: 'foreign', creatorUserId: 'other' }]);
    const saved = repository.saveTournamentGroup({ ...groupRequest, slotId: 'persisted' });
    expect(saved?.stages[0].groups.at(-1)?.name).toBe('Extra');
    repository.saveTournamentGroup({ ...groupRequest, slotId: 'foreign' });
    expect(repository.queryTournamentStageGroups({ ...groupQuery, slotId: 'foreign' })).toEqual([]);
    expect(memoryDb.read()[ACTIVITY_SUB_EVENT_GROUPS_TABLE_NAME].ids).toHaveLength(1);
  });

  it('keeps a cancelled waitlist membership out of pending activity pages', () => {
    seedUsers([
      user('owner-1', 'Owner One'),
      user('viewer-1', 'Viewer One')
    ]);
    seedEvents([
      eventRecord({
        id: 'waitlist-event',
        userId: 'owner-1',
        creatorUserId: 'owner-1'
      })
    ]);

    const joinResult = repository.requestJoin('viewer-1', 'waitlist-event', null, false, true, false);
    expect(joinResult?.pendingReason).toBe('waitlist');
    expect(repository.queryActivitiesEventRecordPage('viewer-1', eventsPage('pending')).records.map(item => item.id))
      .toEqual(['waitlist-event']);

    const leaveResult = repository.leaveEvent('viewer-1', 'waitlist-event', {
      removeMembershipOnly: true
    });

    expect(leaveResult?.record.pendingRequestMemberUserIds ?? []).not.toContain('viewer-1');
    expect(repository.queryActivitiesEventRecordPage('viewer-1', eventsPage('pending')).records.map(item => item.id))
      .toEqual([]);
    expect(repository.queryActivitiesEventRecordPage('viewer-1', eventsPage('all')).records.map(item => item.id))
      .toEqual([]);
  });

  it('keeps a tournament room nested under its parent instead of listing it as an activity event', () => {
    seedUsers([
      user('casey', 'Casey Bridge'),
      user('nova', 'Nova Social')
    ]);
    seedEvents([
      eventRecord({
        id: 'tournament-1',
        userId: 'casey',
        creatorUserId: 'casey',
        acceptedMembers: 2,
        acceptedMemberUserIds: ['casey', 'nova']
      }),
      eventRecord({
        id: 'tournament-room-1',
        userId: 'room-system',
        type: 'events',
        creatorUserId: '',
        organizerUserId: 'casey',
        creatorName: 'Casey Bridge',
        eventType: 'tournament-room',
        generated: true,
        parentEventId: 'tournament-1',
        acceptedMembers: 2,
        acceptedMemberUserIds: ['casey', 'nova']
      })
    ]);

    const active = repository.queryActivitiesEventRecordPage('casey', eventsPage('active-events')).records;
    const hosting = repository.queryActivitiesEventRecordPage('casey', eventsPage('my-events')).records;

    expect(active).toEqual([]);
    expect(hosting.map(item => item.id)).toEqual(['tournament-1']);
  });

  it('shows only still-public followed events in Watchlist', () => {
    seedUsers([
      user('owner-1', 'Owner One'),
      user('viewer-1', 'Viewer One')
    ]);
    seedEvents([
      eventRecord({ id: 'public-event', watchingUserIds: ['viewer-1'] }),
      eventRecord({ id: 'draft-event', status: 'DR', watchingUserIds: ['viewer-1'] }),
      eventRecord({ id: 'invite-only-event', visibility: 'Invitation only', watchingUserIds: ['viewer-1'] })
    ]);

    const watchlist = repository.queryActivitiesEventRecordPage('viewer-1', eventsPage('watchlist')).records;

    expect(watchlist.map(item => item.id)).toEqual(['public-event']);
  });

  it('keeps an ongoing event in upcoming Explore until the event ends', () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2030-04-18T20:00:00.000Z'));
    seedUsers([
      user('owner-1', 'Owner One'),
      user('viewer-1', 'Viewer One')
    ]);
    seedEvents([
      eventRecord({
        id: 'ended-event',
        startAtIso: '2030-04-18T17:00:00.000Z',
        endAtIso: '2030-04-18T19:00:00.000Z'
      }),
      eventRecord({
        id: 'ongoing-event',
        startAtIso: '2030-04-18T18:00:00.000Z',
        endAtIso: '2030-04-18T22:00:00.000Z'
      }),
      eventRecord({
        id: 'future-event',
        startAtIso: '2030-04-18T21:00:00.000Z',
        endAtIso: '2030-04-18T23:00:00.000Z'
      })
    ]);

    const upcoming = repository.queryEventExplorePage({
      userId: 'viewer-1',
      order: 'upcoming',
      view: 'day',
      friendsOnly: false,
      openSpotsOnly: false,
      topic: '',
      excludedSourceIds: [],
      cursor: null,
      limit: 10
    }).records;

    expect(upcoming.map(item => item.id)).toEqual([
      'ongoing-event',
      'future-event',
      'ended-event'
    ]);
    expect(upcoming.find(item => item.id === 'ongoing-event')?.exploreSortKey?.[0]).toBe(0);
    expect(upcoming.find(item => item.id === 'ended-event')?.exploreSortKey?.[0]).toBe(1);
  });

  it('projects changed-terms entitlement from the viewer payment without a viewer Event copy', () => {
    seedUsers([user('owner', 'Owner'), user('payer', 'Payer'), user('other', 'Other')]);
    seedEvents([eventRecord({ id: 'paid-event', userId: 'owner', creatorUserId: 'owner' })]);
    const payment = { ownerId: 'owner', currency: 'EUR', gross: 100, refunded: 25,
      eventBooking: true, sourceId: 'paid-event', eventRefundEligible: true };
    memoryDb.write(state => ({ ...state, [USERS_TABLE_NAME]: {
      ...state[USERS_TABLE_NAME], byId: { ...state[USERS_TABLE_NAME].byId,
        payer: { ...state[USERS_TABLE_NAME].byId['payer'], affiliatePayments: { payment } }
      }
    } }));
    expect(repository.queryEventRecordById('payer', 'paid-event')?.canCancelForFullRefund).toBe(true);
    expect(repository.peekKnownItemById('payer', 'paid-event')?.canCancelForFullRefund).toBe(true);
    expect(repository.queryEventRecordById('owner', 'paid-event')?.canCancelForFullRefund).toBe(false);
    expect(repository.queryEventRecordById('other', 'paid-event')?.canCancelForFullRefund).toBe(false);
    expect(memoryDb.read()[EVENTS_TABLE_NAME].ids).toHaveLength(1);
    memoryDb.write(state => ({ ...state, [USERS_TABLE_NAME]: {
      ...state[USERS_TABLE_NAME], byId: { ...state[USERS_TABLE_NAME].byId,
        payer: { ...state[USERS_TABLE_NAME].byId['payer'], affiliatePayments: {
          payment: { ...payment, refunded: 100 }
        } }
      }
    } }));
    expect(repository.queryEventRecordById('payer', 'paid-event')?.canCancelForFullRefund).toBe(false);
  });

  function seedUsers(users: (UserDto & { workspaceGroupId?: string })[]): void {
    memoryDb.write(state => ({
      ...state,
      [USERS_TABLE_NAME]: {
        byId: Object.fromEntries(users.map(item => [item.id, item])),
        ids: users.map(item => item.id)
      }
    }));
  }

  it('resolves the group membership ID returned by the tournament screen for the selected slot only', () => {
    tournamentBoard('Score');
    const group = repository.saveTournamentGroup(groupRequest)!.stages[0].groups.at(-1)!;
    memoryDb.write(state => {
      const table = state[ACTIVITY_MEMBERS_TABLE_NAME];
      const ownerId = group.memberOwnerId!;
      const ownerKey = 'group:' + ownerId;
      const member = { ...table.byId['group-3'], ownerId, ownerKey, userId: 'manual', id: 'guest' };
      return { ...state, [ACTIVITY_MEMBERS_TABLE_NAME]: {
        byId: { ...table.byId, guest: member }, ids: [...table.ids, 'guest'],
        idsByOwnerKey: { ...table.idsByOwnerKey, [ownerKey]: ['guest'] }
      } };
    });
    const slots = ['cup', 'other'].map(id => ({
      id, parentEventId: 'parent', slotSourceId: id, subEventItems: [stage(), stage({ id: 'later' })]
    }));
    expect(repository.queryAcceptedEventOwnerIdsByUser(['cup'], 'c')).toEqual(new Set());
    const visible = (id: string) => repository.filterSubEventsSlotsForParticipant(id, slots, true);
    expect(visible('c')).toEqual([slots[0]]);
    expect(visible('manual')).toEqual([slots[0]]);
    repository.deleteTournamentGroup({ ...groupRequest, groupId: group.id });
    expect(visible('manual')).toEqual([]);
  });

  it('normalizes missing legacy slot contents without granting participants access to unknown events', () => {
    const slots = [{} as SubEventsSlotDTO];
    expect(repository.filterSubEventsSlotsForParticipant('visitor', slots, true)).toEqual([]);
    expect(repository.filterSubEventsSlotsForParticipant('visitor', slots, false)).toEqual([{ subEventItems: [] }]);
  });

  it('filters participant slots by concrete owner, stage and group without leaking the parent membership', () => {
    seedUsers([user('owner-1', 'Host'), user('visitor', 'Visitor')]);
    seedEvents([eventRecord({ id: 'parent' })]);
    repository.requestJoin('visitor', 'parent', null, true);
    const ordinary = (id: string) => stage({ id, groupsCount: 0, tournamentLeaderboardType: undefined });
    const spare = ordinary('spare');
    const slot = (id: string, first: ContractTypes.SubEventDTO) =>
      ({ id, parentEventId: 'parent', slotSourceId: id, subEventItems: [first, spare] });
    const slots = [
      { ...slot('default', spare), slotSourceId: null },
      slot('hidden', { ...ordinary('hidden'), groupsCount: undefined }),
      slot('partial', ordinary('walk')),
      { ...slot('alias', ordinary('hike')), slotSourceId: 'original' },
      { ...slot('alias2', spare), slotSourceId: 'other' },
      slot('score', stage({ id: 'heat', groupsCount: 0 })),
      slot('fifa', stage({ id: 'match', groupsCount: 0, tournamentLeaderboardType: 'Fifa' })),
      slot('numbered', stage({ id: 'round' })),
      slot('legacy', stage({ id: 'legacy-round' })),
      slot('fallback', ordinary('')),
      slot('organizer', ordinary('organizer-only')),
      slot('pending', ordinary('requested')),
      { id: 'standalone', parentEventId: '', subEventItems: [] }
    ];
    memoryDb.write(state => {
      const table = state[ACTIVITY_MEMBERS_TABLE_NAME];
      const original = table.byId[table.idsByOwnerKey['event:parent'][0]];
      const member = (ownerType: 'event' | 'group' | 'subEvent', ownerId: string) => {
        const ownerKey = ownerType + ':' + ownerId;
        return { ...original, ownerType, ownerId, ownerKey, id: ownerKey + ':visitor' };
      };
      const rows = [
        member('subEvent', 'alias:hike'), member('event', 'alias2'),
        member('subEvent', 'partial:walk'), member('subEvent', 'heat'), member('subEvent', 'match'),
        member('group', 'round:group:2'), member('group', 'legacy-round-group-1'),
        member('subEvent', 'fallback:subevent-1'), member('event', 'standalone'),
        { ...member('event', 'organizer'), organizerOnly: true },
        { ...member('event', 'pending'), status: 'pending' as const }
      ];
      return { ...state, [ACTIVITY_MEMBERS_TABLE_NAME]: {
        byId: { ...table.byId, ...Object.fromEntries(rows.map(row => [row.id, row])) },
        ids: [...table.ids, ...rows.map(row => row.id)],
        idsByOwnerKey: { ...table.idsByOwnerKey, ...Object.fromEntries(rows.map(row => [row.ownerKey, [row.id]])) }
      } };
    });
    const filter = (id: string, enabled = true) => repository.filterSubEventsSlotsForParticipant(id, slots, enabled);
    expect(filter(' ')).toEqual([]);
    expect(filter('outsider')).toEqual([]);
    expect(filter('visitor', false)).toEqual(slots);
    const visible = filter(' visitor ');
    expect(visible.map(item => [item.id, item.subEventItems.length])).toEqual([
      ['default', 2], ['partial', 1], ['alias', 1], ['alias2', 2], ['score', 2], ['fifa', 2], ['numbered', 2], ['legacy', 2],
      ['fallback', 1], ['standalone', 0]
    ]);
    expect(visible[1].subEventItems[0].id).toBe('walk');
    expect(visible[0].subEventItems).not.toBe(slots[0].subEventItems);
    expect(slots[2].subEventItems).toHaveLength(2);
  });

  it('resolves feedback admins from all copies of the event without reading unrelated rows', () => {
    const unrelated = eventRecord({ id: 'outside' });
    seedEvents([
      unrelated, eventRecord({ id: 'trip', adminIds: [' host ', 'owner-1', ''] }),
      eventRecord({ id: ' trip ', userId: 'owner-2', creatorUserId: 'other', adminIds: undefined })
    ]);
    const table = memoryDb.read().events;
    eventIndex(table);
    const read = vi.fn(() => 'outside');
    Object.defineProperty(table.byId[eventRecordKey(unrelated)], 'id', { get: read, configurable: true });
    expect(repository.feedbackAdminUserIds('trip')).toEqual(['owner-1', 'host', 'other']);
    expect(repository.feedbackAdminUserIds('missing')).toEqual([]);
    expect(read).not.toHaveBeenCalled();
  });

  it('updates stage resource counts for all source copies while preserving the event index', () => {
    const root = eventRecord({ id: 'trip', subEvents: [stage(), stage({ id: 'other' })] });
    const copy = { ...eventRecord({ id: 'copy', subEvents: [stage()] }), sourceId: 'trip' };
    const empty = eventRecord({ id: 'trip', userId: 'guest', subEvents: undefined });
    seedEvents([root, copy, empty]);
    const original = memoryDb.read().events;
    const index = eventIndex(original);
    const write = vi.spyOn(memoryDb, 'write');
    repository.updateSubEventResourceMetrics(' ', 'first', {});
    repository.updateSubEventResourceMetrics('trip', ' ', {});
    repository.updateSubEventResourceMetrics('trip', 'absent', {});
    expect(write).not.toHaveBeenCalled();
    repository.updateSubEventResourceMetrics(' trip ', ' first ', {
      Transport: { accepted: 2.7, pending: -1, capacityMin: 1, capacityMax: 3 },
      Accommodation: { accepted: 4, pending: 5, capacityMin: 6, capacityMax: 7 },
      Supplies: { accepted: 8, pending: 9, capacityMin: 10, capacityMax: 11 }
    });
    const updated = memoryDb.read().events;
    expect(eventIndex(updated)).toBe(index);
    const stages = (record: ActivityEventRecord) => updated.byId[eventRecordKey(record)].subEvents!;
    expect(stages(root)[0]).toMatchObject({
      carsAccepted: 2, carsPending: 0, carsCapacityMin: 1, carsCapacityMax: 3,
      accommodationAccepted: 4, accommodationPending: 5, accommodationCapacityMin: 6, accommodationCapacityMax: 7,
      suppliesAccepted: 8, suppliesPending: 9, suppliesCapacityMin: 10, suppliesCapacityMax: 11
    });
    expect(stages(copy)[0]).toEqual(stages(root)[0]);
    expect(stages(root)[1]).toBe(root.subEvents![1]);
    expect(updated.byId[eventRecordKey(empty)]).toBe(original.byId[eventRecordKey(empty)]);
    repository.updateSubEventResourceMetrics('trip', 'first', {});
    expect(memoryDb.read().events.byId[eventRecordKey(root)].subEvents![0])
      .toMatchObject({ carsAccepted: 0, accommodationAccepted: 0, suppliesAccepted: 0 });
  });

  it('paginates Activities by day, relevance and distance without losing tied events', () => {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2030-04-17T08:00:00Z'));
    const row = (id: string, boost: number, distanceKm: number, hour: number) => eventRecord({
      id, campaignId: 'trip', boost, distanceKm, acceptedMemberUserIds: ['viewer'],
      startAtIso: '2030-04-18T' + hour + ':00:00Z'
    });
    seedEvents([row('b', 1, 2, 15), row('a', 1, 2, 15), row('near', 0, 1, 18),
      row('early', 3, 2, 12), { ...row('other', 3, 1, 19), campaignId: 'other' }]);
    const read = (view: string, secondaryFilter: 'recent' | 'past' | 'relevant', cursor?: string | null, sort?: string) =>
      repository.queryActivitiesEventRecordPage('viewer', {
        page: 0, pageSize: 2, view, cursor, sort, filters: { campaignId: 'trip', secondaryFilter }
      });
    const check = (view: string, filter: 'recent' | 'past' | 'relevant', ids: string[], sort?: string) => {
      const first = read(view, filter, null, sort);
      expect(first.total).toBe(4);
      expect(first.records).toHaveLength(2);
      expect(JSON.parse(first.nextCursor!).id).toBe(ids[1]);
      const next = read(view, filter, first.nextCursor, sort);
      expect(next.total).toBe(4);
      expect(next.nextCursor).toBeNull();
      expect([...first.records, ...next.records].map(event => event.id)).toEqual(ids);
    };
    try {
      check('day', 'recent', ['early', 'a', 'b', 'near']);
      check('day', 'relevant', ['early', 'a', 'b', 'near']);
      check('distance', 'recent', ['near', 'a', 'b', 'early']);
      check('distance', 'relevant', ['near', 'early', 'a', 'b']);
      check('day', 'recent', ['near', 'a', 'b', 'early'], 'distance');
      for (const view of ['month', 'week']) {
        const calendar = read(view, 'recent');
        expect(calendar.records).toHaveLength(4);
        expect(calendar.nextCursor).toBeNull();
      }
      clock.mockReturnValue(Date.parse('2030-04-20T08:00:00Z'));
      check('day', 'past', ['near', 'a', 'b', 'early']);
    } finally { clock.mockRestore(); }
  });

  it('returns the first page when a stored Activities cursor is unusable', () => {
    seedEvents([eventRecord()]);
    const cursor = { id: 'expired', distanceMeters: 1, boost: 1, startAtMs: 1e30 };
    for (const invalid of ['{', '{}', '{"id":"e"}', '{"id":"e","distanceMeters":0}',
      '{"id":"e","distanceMeters":0,"boost":1}', JSON.stringify(cursor)]) {
      const page = repository.queryActivitiesEventRecordPage('owner-1', {
        ...eventsPage('my-events'), pageSize: 0, cursor: invalid
      });
      expect(page.records.map(row => row.id)).toEqual(['event-1']);
    }
  });

  it('uses the same Explore ordering on both sides of each cursor and preserves the visible sort key', () => {
    seedUsers([user('owner-1', 'Host'), { ...user('viewer', 'Guest'), locationCoordinates: { latitude: 47, longitude: 19 } }]);
    seedEvents([
      eventRecord({ id: 'early', rating: 1, boost: 1, startAtIso: '2030-04-18T12:00:00Z',
        locationCoordinates: { latitude: 48, longitude: 19 } }),
      eventRecord({ id: 'late', rating: 9, boost: 3, locationCoordinates: { latitude: 47, longitude: 19 } })
    ]);
    const query = { userId: 'viewer', friendsOnly: false, openSpotsOnly: false, topic: '', limit: 1 };
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2030-04-17T08:00:00Z'));
    try {
      for (const view of ['day', 'distance'] as const) {
        for (const order of ['upcoming', 'past-events', 'nearby', 'top-rated', 'most-relevant'] as const) {
          const first = repository.queryEventExplorePage({ ...query, order, view });
          const second = repository.queryEventExplorePage({ ...query, order, view, cursor: first.nextCursor });
          const earlyFirst = view === 'day' && order === 'upcoming';
          expect(first.total).toBe(2);
          expect(first.records[0].id).toBe(earlyFirst ? 'early' : 'late');
          expect(first.records[0].distanceKm).toBe(earlyFirst ? 111.2 : 0);
          expect(JSON.parse(first.nextCursor!)).toEqual({ id: first.records[0].id, tuple: first.records[0].exploreSortKey });
          expect(second.records.map(event => event.id)).toEqual([earlyFirst ? 'late' : 'early']);
          expect(second.nextCursor).toBeNull();
        }
      }
      const options = { ...query, order: 'nearby' as const, view: 'day' as const };
      for (const cursor of ['{', '{}', '{"id":"e"}', '{"id":"e","tuple":[]}', '{"id":"e","tuple":[1,2,"bad",4]}']) {
        expect(repository.queryEventExplorePage({ ...options, cursor }).records[0].id).toBe('late');
      }
      expect(repository.queryEventExplorePage({ ...options, userId: ' ' })).toEqual({ records: [], total: 0, nextCursor: null });
      expect(repository.queryExploreItems(' ')).toEqual([]);
      expect(repository.queryEventRecordById('viewer', '')).toBeNull();
      expect(repository.queryEventRecordById('absent', 'late')).toBeNull();
    } finally { clock.mockRestore(); }
  });

  it('filters Explore by accepted friends, normalized topic, available spots and excluded events before paging', () => {
    const isFriend = vi.spyOn(UserProfileState, 'isFriendOfActiveUser').mockImplementation(id => id === 'friend');
    try {
      const row = { acceptedMemberUserIds: ['friend'], topics: ['#Hiking'], capacityTotal: 3, acceptedMembers: 1 };
      seedEvents([
        eventRecord({ ...row, id: 'ok' }), eventRecord({ ...row, id: 'skip' }),
        eventRecord({ ...row, id: 'full', acceptedMembers: 3 }),
        eventRecord({ ...row, id: 'other', topics: ['Tennis'] }),
        eventRecord({ ...row, id: 'alone', acceptedMemberUserIds: [] })
      ]);
      const page = repository.queryEventExplorePage({ userId: 'viewer', order: 'upcoming', view: 'day',
        friendsOnly: true, openSpotsOnly: true, topic: ' hiking ', excludedSourceIds: [' skip '], limit: 0 });
      expect(page.records.map(row => row.id)).toEqual(['ok']);
      expect(page.total).toBe(1);
    } finally { isFriend.mockRestore(); }
  });

  it('keeps accepted events under review in Pending and locks only a started tournament', () => {
    const viewer = 'visitor';
    const acceptedMemberUserIds = [viewer];
    const stages = ['RS', 'A', 'SR', 'S', 'F'] as const;
    seedEvents([
      eventRecord({ id: 'review', status: 'UR', acceptedMemberUserIds }),
      eventRecord({ id: 'blocked', status: 'B', acceptedMemberUserIds }),
      ...stages.map(stageStatus => eventRecord({ id: stageStatus, subEvents: [stage({ stageStatus })] }))
    ]);
    expect(repository.queryActivitiesEventRecordPage(viewer, eventsPage('pending')).records.map(row => row.id))
      .toEqual(['blocked', 'review']);
    expect(repository.queryActivitiesEventRecordPage(viewer, eventsPage('active-events')).total).toBe(0);
    for (const id of ['', 'missing', 'review', 'RS']) expect(repository.isTournamentAdmissionLocked(id)).toBe(false);
    for (const id of ['A', 'SR', 'S', 'F']) expect(repository.isTournamentAdmissionLocked(id)).toBe(true);
  });

  it('can advance past a legacy event with missing dates without repeating the first page', () => {
    seedUsers([{ ...user('viewer', 'Guest'), locationCoordinates: { latitude: 47, longitude: 19 } }, user('owner-1', 'Host')]);
    seedEvents([
      eventRecord({ id: 'legacy', startAtIso: '', endAtIso: '', acceptedMemberUserIds: ['viewer'] }),
      eventRecord({ id: 'current', acceptedMemberUserIds: ['viewer'] })
    ]);
    const read = (cursor?: string | null) => repository.queryActivitiesEventRecordPage('viewer', {
      ...eventsPage('active-events'), pageSize: 1, cursor
    });
    const first = read();
    expect(first.records.map(item => item.id)).toEqual(['legacy']);
    expect(first.nextCursor).toBeTruthy();
    expect(read(first.nextCursor).records.map(item => item.id)).toEqual(['current']);
    seedEvents([
      eventRecord({ id: 'legacy', startAtIso: '', endAtIso: '' }), eventRecord({ id: 'current' })
    ]);
    const query = { userId: 'viewer', order: 'upcoming' as const, view: 'day' as const,
      friendsOnly: false, openSpotsOnly: false, topic: '', limit: 1 };
    const explore = repository.queryEventExplorePage(query);
    expect(explore.records[0].id).toBe('legacy');
    expect(repository.queryEventExplorePage({ ...query, cursor: explore.nextCursor }).records[0].id).toBe('current');
  });

  it('links only the selected feed events and keeps the same visibility rules as the picker', () => {
    seedUsers([user('owner-1', 'Host'), user('viewer', 'Guest'), { ...user('external', 'Other'), workspaceGroupId: 'other' }]);
    const hidden = { visibility: 'Invitation only' as const };
    const selected = eventRecord({ id: 'public', title: 'Weekend' });
    const records = [
      { ...selected, userId: 'copy', title: 'Old copy', status: 'DR' as const }, selected,
      eventRecord({ ...hidden, id: 'host', creatorUserId: 'viewer' }),
      eventRecord({ ...hidden, id: 'admin', adminIds: ['viewer'] }),
      eventRecord({ ...hidden, id: 'participant', acceptedMemberUserIds: ['viewer'] }),
      eventRecord({ ...hidden, id: 'private' }), eventRecord({ id: 'draft', status: 'DR' }),
      eventRecord({ id: 'foreign', creatorUserId: 'external', acceptedMemberUserIds: ['viewer'] }),
      eventRecord({ id: 'slot', generated: true })
    ];
    seedEvents([...records, ...Array.from({ length: 300 }, (_, i) => eventRecord({ id: 'other-' + i, status: 'DR' }))]);
    const reads = vi.spyOn(repository as unknown as PickEventMethods, 'normalizePersistedEventRecord');
    const chosen = repository.feedEventReferences('viewer', ['public', 'public', 'absent']);
    expect(chosen.get('public')).toEqual({ id: 'public', title: 'Weekend', location: 'Austin',
      organizerId: 'owner-1', organizerName: 'Owner One' });
    expect(reads).toHaveBeenCalledTimes(2);
    const allowed = repository.feedEventReferences('viewer', records.map(row => row.id));
    expect([...allowed.keys()].sort()).toEqual(['admin', 'host', 'participant', 'public']);
    const page = (cursor?: string | null) => repository.queryFeedEventPage('viewer', { page: 0, pageSize: 2, cursor });
    expect(page().total).toBe(4);
    expect(page().items.map(item => item.event.id)).toEqual(['admin', 'host']);
    expect(page().nextCursor).toBe('host');
    expect(page('host').items.map(item => item.event.id)).toEqual(['participant', 'public']);
    expect(page('host').nextCursor).toBeNull();
    expect(page('public').items).toEqual([]);
    const legacy = eventRecord({ id: 'legacy', location: null!, startAtIso: null! });
    const another = eventRecord({ id: 'legacy-b', startAtIso: null! });
    expect(() => page('private')).toThrow('Invalid event cursor.');
    expect(() => page('missing')).toThrow('Invalid event cursor.');
    seedEvents([legacy, another]);
    expect(repository.queryFeedEventPage('viewer', { page: 0, pageSize: 0 }).items[0].event.location).toBe('');
  });

  it('updates stage counts only for the saved tournament and its slots, keeping manual groups separate', () => {
    const cup = eventRecord({ id: 'cup', capacityMax: 8, subEvents: [
      stage({ tournamentGroupCapacityMax: 2, tournamentAdvancePerGroup: 1 }),
      stage({ id: 'break', optional: true }),
      stage({ id: 'second', tournamentGroupCapacityMax: 2 }),
      stage({ id: 'retired' })
    ] });
    seedEvents([cup, ...Array.from({ length: 300 }, (_, i) => ({ ...cup, id: 'other-' + i }))]);
    repository.saveTournamentGroup(groupRequest);
    repository.saveTournamentGroup({ ...groupRequest, slotId: 'cup:slot:later' });
    repository.saveTournamentGroup({ ...groupRequest, subEventId: 'second' });
    repository.saveTournamentGroup({ ...groupRequest, subEventId: 'retired' });
    repository.saveTournamentGroup({ ...groupRequest, eventId: 'other-1' });
    TestBed.inject(LocalActivitySubEventStageRuntimeRepository).markRecordsDeletedByParentSubEventIds('cup', ['retired']);
    const runtime = () => memoryDb.read()[ACTIVITY_SUB_EVENT_STAGE_RUNTIME_TABLE_NAME];
    const previous = runtime();
    expect(previous.byId['cup:first'].groupsCount).toBe(5);
    expect(previous.byId['cup:second'].groupsCount).toBe(3);
    const normalize = vi.spyOn(repository as unknown as PickEventMethods, 'normalizePersistedEventRecord');
    const changed = { ...cup, capacityMax: 4 };
    repository.saveEventSnapshot(changed);
    const current = runtime();
    expect(current.byId['cup:first'].groupsCount).toBe(3);
    expect(current.byId['cup:slot:later:first'].groupsCount).toBe(3);
    expect(current.byId['cup:second'].groupsCount).toBe(2);
    expect(current.byId['cup:retired']).toBe(previous.byId['cup:retired']);
    expect(current.byId['other-1:first']).toBe(previous.byId['other-1:first']);
    expect(normalize.mock.calls.some(([record]) => record?.id.startsWith('other-'))).toBe(false);
    repository.saveEventSnapshot(changed);
    expect(runtime()).toBe(current);
  });

  it('removes resolved invitations without dropping pending invitations, trash or other events', () => {
    const cup = eventRecord({ id: 'cup', acceptedMemberUserIds: ['a', 'b', 'c'], invitedMemberUserIds: ['c'] });
    const invite = (userId: string) => eventRecord({ id: 'cup', type: 'invitations', userId });
    const trash = { ...invite('b'), status: 'T' as const };
    const other = { ...invite('a'), id: 'other' };
    seedEvents([invite('a'), trash, invite('c'), other]);
    repository.saveEventSnapshot(cup);
    const events = memoryDb.read()[EVENTS_TABLE_NAME];
    expect(events.ids).toEqual([trash, invite('c'), other, cup].map(eventRecordKey));
    expect(events.byId[eventRecordKey(invite('a'))]).toBeUndefined();
  });

  it('advances entrants over empty and optional stages identically in stored and scheduled tournaments', () => {
    const stages = [
      stage({ id: 'empty' }),
      stage({ id: 'break', optional: true }),
      stage({ id: 'first', tournamentGroupCapacityMax: 2, tournamentAdvancePerGroup: 1 }),
      stage({ id: 'final', tournamentGroupCapacityMax: 2 })
    ];
    seedEvents([
      eventRecord({ id: 'stored', capacityMax: 4, subEvents: stages }),
      eventRecord({ id: 'scheduled', capacityMax: 4, subEventDefinitions: stages.map(item => ({
        ...item, timing: 'During', offsetMinutes: 0, durationMinutes: 30
      })) })
    ]);
    for (const eventId of ['stored', 'scheduled']) {
      const result = repository.queryTournamentGroups({ eventId, userId: 'viewer' })!;
      expect(result.stages.map(row => [row.subEventId, row.groups.length]))
        .toEqual([['empty', 0], ['first', 2], ['final', 1]]);
    }
  });

  it('handles a missing Mingle schedule and an undated round without inventing timestamps or groups', () => {
    seedEvents([eventRecord({ id: 'm', mode: 'Mingle' }), eventRecord({
      id: 'later', mode: 'Mingle', startAtIso: '', capacityMax: null,
      mingleConfiguration: { plannedRounds: 1, groupSize: 2, roundDurationMinutes: 5,
        breakDurationMinutes: 1, requireGenderBalance: false }
    })]);
    const read = (eventId: string) => repository.queryTournamentGroups({ eventId, userId: 'owner-1' });
    expect(read('m')?.stages).toEqual([]);
    expect(read('later')?.stages).toMatchObject([{ startAt: '', endAt: '', groups: [], stageStatus: 'RS' }]);
  });

  it('uses the room membership when present, then falls back to the original group after deletion', () => {
    tournamentBoard('Score');
    const ownerId = 'random-room:cup:first:first-group-1';
    const ownerKey = 'event:' + ownerId;
    const setRoomMember = (status: 'pending' | 'deleted') => memoryDb.write(state => {
      const table = state[ACTIVITY_MEMBERS_TABLE_NAME];
      const member = { ...table.byId['group-0'], id: 'room', ownerId, ownerKey, ownerType: 'event' as const, status };
      return { ...state, [ACTIVITY_MEMBERS_TABLE_NAME]: {
        byId: { ...table.byId, room: member }, ids: [...new Set([...table.ids, 'room'])],
        idsByOwnerKey: { ...table.idsByOwnerKey, [ownerKey]: ['room'] }
      } };
    });
    const read = () => repository.queryTournamentStageGroups({ ...groupQuery, userId: 'a' })[0];
    setRoomMember('pending');
    expect(read()).toMatchObject({ membersAccepted: 0, membersPending: 1, viewerAccepted: false });
    setRoomMember('deleted');
    expect(read()).toMatchObject({ membersAccepted: 4, membersPending: 0, viewerAccepted: true });
  });

  it('uses the current time as a fallback for an undated tournament and ignores empty event IDs', () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2030-04-18T21:00:00Z'));
    const record = eventRecord({ id: 'cup', startAtIso: '', subEventDefinitions: [
      { id: 'first', name: 'Opening', description: '', timing: 'During', offsetMinutes: 10,
        durationMinutes: 5, optional: false, capacityMin: 1, capacityMax: 10 }
    ] });
    expect(repository.saveEventSnapshot({ ...record, id: ' ' })).toBeNull();
    repository.saveEventSnapshot(record);
    expect(repository.queryTournamentGroups({ userId: 'owner-1', eventId: 'cup' })?.stages[0])
      .toMatchObject({ startAt: '2030-04-18T21:10:00.000Z', endAt: '2030-04-18T21:15:00.000Z' });
  });

  const firstDefinition = {
    id: 'first', name: 'Qualifier', description: '', timing: 'During' as const, offsetMinutes: 0,
    durationMinutes: 30, optional: false, capacityMin: 1, capacityMax: 8, tournamentGroupCapacityMax: 2
  };
  const startCup = { sourceId: 'cup', userId: 'owner-1', action: 'start-tournament', subEventId: 'first' };

  it('can start a tournament defined by its schedule and resume from its saved runtime', () => {
    const host = eventRecord({ id: 'cup', autoInviter: true, subEventDefinitions: [firstDefinition] });
    seedEvents([host]);
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse(host.startAtIso));
    expect(repository.applyStageAction(startCup)).toMatchObject({ sourceId: 'cup', stageStatus: 'A', autoInviter: false });
    expect(repository.queryEventRecordById('', 'cup')).toMatchObject({ autoInviter: false, visibility: 'Invitation only' });
    TestBed.inject(LocalActivitySubEventStageRuntimeRepository).replaceRecord(
      LocalActivitySubEventStageRuntimeMapper.toRecord({ ownerId: 'cup', subEventId: 'first', stageStatus: 'SR' })
    );
    expect(repository.applyStageAction({ ...startCup, action: 'finalize-stage' })).toMatchObject({
      sourceId: 'cup', stageStatus: 'F', stageFinalizedByUserId: 'owner-1', stageResultRevision: 1
    });
  });

  it('applies only the requested generated occurrence even near midnight with a namespaced template', () => {
    const start = new Date(2030, 3, 18, 0, 15);
    const startAt = start.toISOString();
    const slotSourceId = 'cup:slot:venue:morning:' + startAt;
    const host = eventRecord({ id: 'cup', startAtIso: startAt, endAtIso: new Date(2030, 3, 18, 5).toISOString(),
      slotsEnabled: true, autoInviter: true, frequency: 'One-time', slotTemplates: [
        { id: 'early', startAt, subEventDefinitions: [{ ...firstDefinition, id: 'other' }] },
        { id: 'venue:morning', startAt, subEventDefinitions: [firstDefinition] }
      ] });
    seedEvents([host]);
    const now = vi.spyOn(Date, 'now').mockReturnValue(start.getTime() - 90 * 86400000);
    const apply = () => repository.applyStageAction({ ...startCup, slotSourceId });
    expect(apply()).toMatchObject({ sourceId: slotSourceId, stageStatus: 'RS' });
    now.mockReturnValue(start.getTime());
    expect(apply()).toMatchObject({ sourceId: slotSourceId, stageStatus: 'A', autoInviter: false });
    expect(repository.queryEventRecordById('', 'cup')).toMatchObject({ visibility: 'Public', autoInviter: false });
    now.mockReturnValue(start.getTime() + 90 * 86400000);
    expect(repository.applyStageAction({ ...startCup, slotSourceId, action: 'close-stage' })?.stageStatus).toBe('SR');
    for (const invalid of ['other', 'cup:slot:unknown', 'cup:slot:key:invalid']) {
      expect(repository.applyStageAction({ ...startCup, slotSourceId: invalid })).toBeNull();
    }
  });

  it('reads past slots with their own stored stages or definitions and their individual runtime status', () => {
    const slot = eventRecord({ id: 'stored', parentEventId: 'cup', eventType: 'slot', subEvents: [stage()] });
    seedEvents([eventRecord({ id: 'cup' }), slot,
      { ...slot, id: 'scheduled', subEvents: [], subEventDefinitions: [firstDefinition] }]);
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse(slot.endAtIso) + 1);
    TestBed.inject(LocalActivitySubEventStageRuntimeRepository).replaceRecord(
      LocalActivitySubEventStageRuntimeMapper.toRecord({ ownerId: 'stored', subEventId: 'first', stageStatus: 'SR' })
    );
    expect(repository.applyStageAction({ ...startCup, slotSourceId: 'stored', action: 'finalize-stage' }))
      .toMatchObject({ sourceId: 'stored', stageStatus: 'F', stageResultRevision: 1 });
    expect(repository.applyStageAction({ ...startCup, slotSourceId: 'scheduled', action: 'close-stage' }))
      .toMatchObject({ sourceId: 'scheduled', stageStatus: 'SR' });
  });

  it('checks later tournament runtime when reopening, ignoring optional breaks and not touching earlier rounds', () => {
    seedEvents([eventRecord({ id: 'cup', subEvents: [
      stage({ stageStatus: 'F' }), stage({ id: 'break', optional: true, stageStatus: 'F' }),
      stage({ id: 'later', stageStatus: 'RS' })
    ] })]);
    const reopen = () => repository.applyStageAction({ ...startCup, action: 'reopen-scores' });
    const runtime = TestBed.inject(LocalActivitySubEventStageRuntimeRepository);
    runtime.replaceRecord(LocalActivitySubEventStageRuntimeMapper.toRecord({
      ownerId: 'cup', subEventId: 'later', stageStatus: 'F'
    }));
    expect(reopen()?.stageStatus).toBe('F');
    runtime.markRecordsDeletedByParentSubEventIds('cup', ['later']);
    expect(reopen()?.stageStatus).toBe('SR');
  });

  it('skips missing copies, rejects out-of-range positions and treats an unstarted stage as ready', () => {
    const host = eventRecord({ id: 'cup', subEvents: [stage({ stageStatus: undefined })] });
    const other = { ...host, userId: 'other', subEvents: undefined };
    seedEvents([other, host]);
    const readOther = () => memoryDb.read()[EVENTS_TABLE_NAME].byId[eventRecordKey(other)];
    const original = structuredClone(readOther());
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse(host.startAtIso) - 1);
    expect(repository.applyStageAction({ ...startCup, subEventId: null, subEventIndex: 5 })).toBeNull();
    expect(repository.applyStageAction(startCup)?.stageStatus).toBe('RS');
    vi.mocked(Date.now).mockReturnValue(Date.parse(host.startAtIso));
    expect(repository.applyStageAction(startCup)?.stageStatus).toBe('A');
    expect(readOther()).toEqual(original);
  });

  it('restores only suppressed copies when taking over an event, using the original publication status', () => {
    const draft = eventRecord({ id: 'release', status: 'UR', statusBeforeSuppression: 'DR' });
    const active = eventRecord({ id: 'release', userId: 'other', status: 'UR', statusBeforeSuppression: 'A' });
    const trash = eventRecord({ id: 'release', userId: 'third', status: 'T' });
    const unrelated = eventRecord({ id: 'outside', status: 'UR' });
    seedEvents([draft, active, trash, unrelated]);
    const events = () => memoryDb.read()[EVENTS_TABLE_NAME];
    const original = events();
    repository.takeOverItem('other', ' ');
    repository.takeOverItem('other', 'absent');
    expect(events()).toBe(original);
    repository.takeOverItem('other', ' release ');
    const updated = events();
    expect(updated.byId[eventRecordKey(draft)]).toMatchObject({ status: 'DR', statusBeforeSuppression: null });
    expect(updated.byId[eventRecordKey(active)]).toMatchObject({ status: 'A', statusBeforeSuppression: null });
    expect(updated.byId[eventRecordKey(trash)].status).toBe('T');
    expect(updated.byId[eventRecordKey(unrelated)].status).toBe('UR');
    repository.takeOverItem('other', 'release');
    expect(events()).toBe(updated);
  });

  it('limits tournament notifications to the accepted group members for the requested stage', () => {
    tournamentBoard('Score', true);
    expect(repository.queryAcceptedTournamentStageMemberUserIds('cup', stage())).toEqual(['a', 'a:b']);
    expect(repository.queryAcceptedTournamentStageMemberUserIds('cup', stage({ groupsCount: 0 }))).toBeNull();
    expect(repository.queryAcceptedTournamentStageMemberUserIds('cup', stage({ id: 'empty' }))).toEqual([]);
  });

  function stageNotifications(startAt: string) {
    const service = TestBed.inject(LocalEventsService);
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse(startAt));
    vi.spyOn(TestBed.inject(RouteDelayService), 'waitForRouteDelay').mockResolvedValue(undefined);
    vi.spyOn(repository, 'flushToIndexedDb').mockResolvedValue(undefined);
    const runtime = TestBed.inject(LocalActivitySubEventStageRuntimeRepository);
    vi.spyOn(runtime, 'flushToIndexedDb').mockResolvedValue(undefined);
    const writes = vi.spyOn(runtime, 'replaceRecord');
    const append = vi.spyOn(TestBed.inject(WorkspaceNotificationsRepository), 'append').mockReturnValue([]);
    return { service, writes, append };
  }

  it('notifies only the selected slot roster once even if the host retries the same action', async () => {
    seedUsers([user('owner-1', 'Host'), user('parent-only', 'Guest'), user('slot-only', 'Player')]);
    const slotId = 'cup:slot:later';
    const parent = eventRecord({ id: 'cup', acceptedMemberUserIds: ['parent-only'],
      subEvents: [stage({ name: 'Root round' })] });
    const slot = eventRecord({ id: slotId, parentEventId: 'cup', eventType: 'slot',
      subEvents: [stage({ name: 'Evening round' })] });
    seedEvents([parent, slot]);
    repository.requestJoin('slot-only', slotId, null, true);
    const { service, writes, append } = stageNotifications(slot.startAtIso);
    const command = { ...startCup, slotSourceId: slotId };
    const result = await service.applyStageAction(command);
    expect(result).toMatchObject({ sourceId: slotId, stageStatus: 'A' });
    expect(result).not.toHaveProperty('appliedEvent');
    expect(append).toHaveBeenCalledExactlyOnceWith([expect.objectContaining({
      recipientUserId: 'slot-only', title: 'Evening round started', sourceId: 'cup'
    })]);
    expect(await service.applyStageAction(command)).toEqual(result);
    expect(writes).toHaveBeenCalledTimes(1);
    expect(append).toHaveBeenCalledTimes(1);
  });

  it('does not send an empty qualifier group notice to the whole event', async () => {
    seedUsers([user('owner-1', 'Host'), user('audience', 'Guest')]);
    const host = eventRecord({ id: 'cup', acceptedMemberUserIds: ['audience'],
      subEvents: [stage({ tournamentGroupCapacityMax: 2 })] });
    seedEvents([host]);
    const { service, append } = stageNotifications(host.startAtIso);
    expect((await service.applyStageAction(startCup))?.stageStatus).toBe('A');
    expect(append).toHaveBeenCalledExactlyOnceWith([]);
  });

  it('updates only the selected roster and clears a membership that outlived its generated slot', () => {
    seedUsers([user('owner-1', 'Host'), user('guest', 'Player')]);
    seedEvents([eventRecord({ id: 'cup' }), eventRecord({ id: 'other' })]);
    repository.requestJoin('guest', 'other', null, true);
    const members = () => memoryDb.read()[ACTIVITY_MEMBERS_TABLE_NAME];
    const previous = members();
    repository.requestJoin('guest', 'cup');
    expect(previous.idsByOwnerKey['event:cup']).toBeUndefined();
    expect(members().idsByOwnerKey['event:other']).toEqual(previous.idsByOwnerKey['event:other']);
    const pending = members();
    repository.requestJoin('guest', 'cup', null, true);
    expect(members().idsByOwnerKey).toBe(pending.idsByOwnerKey);
    expect(pending.byId['event:cup:guest'].status).toBe('pending');
    const row = members().byId['event:cup:guest'];
    const orphan = { ...row, ownerId: 'cup:slot:removed', id: 'legacy-id', ownerKey: 'event:cup:slot:removed' };
    memoryDb.write(state => {
      const table = state[ACTIVITY_MEMBERS_TABLE_NAME];
      return { ...state, [ACTIVITY_MEMBERS_TABLE_NAME]: {
        byId: { ...table.byId, 'legacy-id': orphan }, ids: [...table.ids, 'legacy-id'],
        idsByOwnerKey: { ...table.idsByOwnerKey, [orphan.ownerKey]: ['legacy-id'] }
      } };
    });
    const joined = members();
    repository.leaveEvent('guest', 'cup', { removeMembershipOnly: true });
    expect(members().byId['legacy-id'].status).toBe('deleted');
    expect(members().byId['event:other:guest'].status).toBe('accepted');
    expect(members().idsByOwnerKey).toBe(joined.idsByOwnerKey);
    expect(members().ids).toBe(joined.ids);
    expect(joined.byId['legacy-id'].status).toBe('accepted');
  });

  it('keeps the original VIP invitation through approval and records acceptance only once', () => {
    seedUsers([user('owner-1', 'Host'), user('guest', 'Player')]);
    seedEvents([eventRecord({ id: 'cup' })]);
    repository.requestJoin('guest', 'cup');
    const key = 'event:cup:guest';
    const offered = '2029-01-02T10:00:00Z';
    memoryDb.write(state => {
      const table = state[ACTIVITY_MEMBERS_TABLE_NAME];
      const invite = { ...table.byId[key], requestKind: 'invite' as const, invitedByUserId: 'owner-1',
        eventVipInvitation: true, eventVipOfferedAtIso: offered };
      return { ...state, [ACTIVITY_MEMBERS_TABLE_NAME]: { ...table, byId: { ...table.byId, [key]: invite } } };
    });
    const read = () => memoryDb.read()[ACTIVITY_MEMBERS_TABLE_NAME].byId[key];
    repository.requestJoin('guest', 'cup', null, true, false, true);
    const at = read().eventVipAcceptedAtIso;
    expect(at).toBeTruthy();
    expect(read()).toMatchObject({ status: 'pending', requestKind: 'approval', eventVipInvitation: true });
    repository.requestJoin('guest', 'cup', null, true);
    repository.requestJoin('guest', 'cup', null, true);
    expect(read()).toMatchObject({ status: 'accepted', invitedByUserId: 'owner-1', eventVipAcceptedAtIso: at,
      eventVipPriceAudit: [{ action: 'accepted', actorUserId: 'guest', invitationId: 'cup:guest:' + offered }] });
  });

  it('ignores empty join and leave targets and missing event memberships', () => {
    seedEvents([eventRecord({ id: 'cup' })]);
    expect(repository.requestJoin(' ', 'cup')).toBeNull();
    expect(repository.requestJoin('guest', ' ')).toBeNull();
    expect(repository.leaveEvent('guest', '')).toBeNull();
    expect(repository.leaveEvent('guest', 'missing', { removeMembershipOnly: true })).toBeNull();
    expect(repository.leaveEvent('guest', 'missing')).toBeNull();
    expect(repository.requestJoin('guest', 'cup', 'missing', true)?.id).toBe('cup');
    expect(repository.requestJoin('owner-1', 'cup', null, true)?.id).toBe('cup');
    expect(memoryDb.read()[ACTIVITY_MEMBERS_TABLE_NAME].byId['event:cup:owner-1'].role).toBe('Admin');
  });

  it('distinguishes a pending checkout from a withdrawn request on the same roster', () => {
    seedUsers([user('owner-1', 'Host'), user('guest', 'Player')]);
    seedEvents([eventRecord({ id: 'cup' })]);
    repository.requestJoin('guest', 'cup');
    const key = 'event:cup:guest';
    memoryDb.write(state => {
      const table = state[ACTIVITY_MEMBERS_TABLE_NAME];
      const row = { ...table.byId[key], requestKind: 'payment' as const };
      return { ...state, [ACTIVITY_MEMBERS_TABLE_NAME]: { ...table, byId: { ...table.byId, [key]: row } } };
    });
    expect(repository.queryItemsByUser('guest', 'cup')[0]?.pendingReason).toBe('payment');
    repository.leaveEvent('guest', 'cup', { removeMembershipOnly: true });
    expect(repository.queryItemsByUser('guest', 'cup')).toEqual([]);
    expect(repository.queryUserEventCounterSnapshot('guest').event.trash).toBe(1);
    expect(repository.queryItemsByUser(' ')).toEqual([]);
  });

  it('keeps another parent’s stored slot when membership changes outside its date range', () => {
    const current = eventRecord({ id: 'current' });
    const archive = eventRecord({ id: 'archive', slotsEnabled: true,
      slotTemplates: [{ id: 'old', startAt: current.startAtIso, subEventDefinitions: [firstDefinition] }] });
    const past = eventRecord({ id: 'archive:slot:old', generated: true, parentEventId: archive.id,
      eventType: 'slot', acceptedMembers: 3 });
    seedEvents([current, archive, past]);
    vi.spyOn(UiDateUtils, 'anchorDate').mockReturnValue(new Date('2031-01-01'));
    expect(repository.synchronizeEventMemberProjection(' ')).toBeNull();
    expect(repository.synchronizeEventMemberProjection('missing')).toBeNull();
    repository.synchronizeEventMemberProjection('current');
    expect(repository.queryEventRecordById('', past.id)?.acceptedMembers).toBe(3);
  });

  it('counts parent admins once, separates requests and invitations and retains the slot settings', () => {
    const startAt = '2030-04-18T19:00:00.000Z';
    const parent = eventRecord({ id: 'course', slotsEnabled: true, adminIds: ['host', 'host'],
      imageUrls: ['photo'], paymentDeadlineHours: 9, paymentDeadlineEnabled: false,
      slotTemplates: [{ id: 'early', startAt, subEventDefinitions: [firstDefinition] }] });
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse(startAt));
    vi.spyOn(UiDateUtils, 'anchorDate').mockReturnValue(new Date(startAt));
    seedEvents([parent]);
    repository.synchronizeEventMemberProjection(parent.id);
    const id = 'course:slot:early:' + startAt;
    repository.requestJoin('guest', id, null, true);
    repository.requestJoin('host', id);
    repository.requestJoin('waiting', id);
    repository.requestJoin('invited', id);
    memoryDb.write(state => {
      const table = state[ACTIVITY_MEMBERS_TABLE_NAME];
      const key = 'event:' + id + ':invited';
      const invite = { ...table.byId[key], requestKind: 'invite' as const };
      return { ...state, [ACTIVITY_MEMBERS_TABLE_NAME]: { ...table, byId: { ...table.byId, [key]: invite } } };
    });
    const slot = repository.synchronizeEventMemberProjection(id);
    expect(slot).toMatchObject({
      acceptedMembers: 2, acceptedMemberUserIds: ['guest', 'host'], pendingMembers: 2,
      pendingMemberUserIds: ['waiting', 'invited'], invitedMemberUserIds: ['invited'],
      pendingRequestMemberUserIds: ['waiting'], capacityTotal: 8, imageUrls: ['photo'],
      paymentDeadlineHours: 9, paymentDeadlineEnabled: false
    });
    expect(repository.queryEventRecordById('', parent.id)?.nextSlot).toMatchObject({
      id, acceptedMembers: 2, pendingMembers: 2, capacityTotal: 8
    });
  });

  it('keeps stored slot counts without member IDs and ignores invalid and out-of-range dates', () => {
    const parent = eventRecord({ slotsEnabled: true, slotTemplates: [{ id: 'day', startAt: '2030-04-18T19:00:00Z' }] });
    const slot = eventRecord({ id: 'stored', parentEventId: parent.id, eventType: 'slot',
      acceptedMembers: 4, pendingMembers: 2, capacityTotal: 3, subEventDefinitions: undefined,
      acceptedMemberUserIds: undefined, pendingMemberUserIds: undefined });
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse(parent.startAtIso));
    seedEvents([parent, slot, { ...slot, id: 'invalid', startAtIso: 'bad' },
      { ...slot, id: 'empty', endAtIso: '' }, { ...slot, id: 'late', endAtIso: '2030-04-19T23:00:00Z' }]);
    expect(repository.queryEventRecordById('', parent.id)?.upcomingSlots).toMatchObject([
      { id: 'stored', slotTemplateId: '', acceptedMembers: 4, pendingMembers: 2, capacityTotal: 4 }
    ]);
  });

  it('uses the same preferred records for the calendar and its stored occurrences', () => {
    const startAt = '2030-04-18T19:00:00.000Z';
    const parent = eventRecord({ id: 'workshop', slotsEnabled: true, organizerUserId: 'teacher',
      slotTemplates: [{ id: 'day', startAt, subEventDefinitions: [firstDefinition] }] });
    const id = 'workshop:slot:day:' + startAt;
    const saved = eventRecord({ id, title: 'Confirmed', parentEventId: 'workshop', eventType: 'slot' });
    const draft = { ...saved, userId: 'other', status: 'DR' as const, title: 'Draft' };
    seedEvents([parent, saved, draft]);
    const read = vi.spyOn(repository as unknown as PickEventMethods, 'normalizePersistedEventRecord');
    expect(repository.queryCalendarItemsByUser('owner-1')).toMatchObject([
      { id, title: 'Confirmed', organizerUserId: 'teacher', parentEventId: 'workshop' }
    ]);
    expect(read).toHaveBeenCalledTimes(3);
    read.mockRestore();
    expect(repository.queryCalendarItemsByUser(' ')).toEqual([]);
  });

  it('skips invalid and distant schedules while respecting the smallest required stage capacity', () => {
    const startAt = '2030-04-18T19:00:00.000Z';
    const anchor = vi.spyOn(UiDateUtils, 'anchorDate').mockReturnValue(new Date('2031-01-01'));
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse(startAt));
    const parent = eventRecord({ id: 'host', slotsEnabled: true,
      slotTemplates: [{ id: 'first', startAt, subEventDefinitions: [
        firstDefinition, { ...firstDefinition, id: 'optional', optional: true, capacityMax: 1 },
        { ...firstDefinition, id: 'final', capacityMax: 3 }
      ] }] });
    const slots = () => repository.queryEventRecordById('', parent.id)?.upcomingSlots;
    repository.saveEventSnapshot(parent);
    expect(slots()).toEqual([]);
    anchor.mockReturnValue(new Date(startAt));
    repository.saveEventSnapshot({ ...parent, endAtIso: 'invalid' });
    expect(slots()).toEqual([]);
    repository.saveEventSnapshot(parent);
    expect(slots()).toMatchObject([{ capacityTotal: 3 }]);
  });

  it('keeps tournament rooms separate from the parent’s scheduled occurrences', () => {
    const startAt = '2030-04-18T19:00:00.000Z';
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse(startAt));
    vi.spyOn(UiDateUtils, 'anchorDate').mockReturnValue(new Date(startAt));
    const parent = eventRecord({ id: 'tournament', slotsEnabled: true,
      slotTemplates: [{ id: 'stage', startAt, subEventDefinitions: [firstDefinition] }] });
    const room = eventRecord({ id: 'room', eventType: 'tournament-room', parentEventId: parent.id,
      generated: true, adminIds: undefined, acceptedMemberUserIds: undefined, pendingMemberUserIds: undefined,
      invitedMemberUserIds: undefined, pendingRequestMemberUserIds: undefined });
    seedEvents([parent, room]);
    const before = repository.queryEventRecordById('', parent.id)?.upcomingSlots;
    repository.synchronizeEventMemberProjection(parent.id);
    expect(repository.queryGeneratedTournamentRoomsByParent(parent.id)).toMatchObject([
      { id: 'room', adminIds: [], acceptedMemberUserIds: [], pendingMemberUserIds: [],
        invitedMemberUserIds: [], pendingRequestMemberUserIds: [] }
    ]);
    expect(before).toEqual([]);
    expect(repository.queryEventRecordById('', parent.id)?.upcomingSlots).toMatchObject([{ slotTemplateId: 'stage' }]);
  });

  it('resolves only the winning visible copies and keeps the last equal activity', () => {
    const open = eventRecord({ id: 'public', userId: 'original', title: 'Initial', activity: 3 });
    const copies = Array.from({ length: 300 }, (_, i) =>
      ({ ...open, userId: 'copy-' + i, title: 'Copy ' + i, activity: i % 5 }));
    seedEvents([open, ...copies,
      { ...open, userId: 'last', title: 'Lower', activity: 1 },
      { ...open, userId: 'hidden', title: 'Hidden', activity: 9, visibility: 'Invitation only' },
      { ...open, id: 'friends', visibility: 'Friends only' },
      { ...open, id: 'retired', status: 'T' }]);
    const friend = vi.spyOn(UserProfileState, 'isFriendOfActiveUser').mockReturnValue(false);
    const lookup = vi.spyOn(TestBed.inject(LocalActivityMembersRepository), 'eventMembership');
    try {
      expect(repository.queryExploreItems('viewer')).toMatchObject([{ title: 'Copy 299' }]);
      expect(lookup).toHaveBeenCalledTimes(1);
      friend.mockReturnValue(true);
      expect(repository.queryExploreItems('viewer').map(row => row.id)).toEqual(['public', 'friends']);
    } finally {
      friend.mockRestore();
      lookup.mockRestore();
    }
  });

  it('keeps the original invitation in personal trash and separates tracked Explore results', () => {
    seedUsers([user('owner-1', 'Host'), user('guest', 'Player')]);
    const host = eventRecord({ id: 'invite' });
    seedEvents([host]);
    repository.requestJoin('guest', 'invite');
    expect(repository.queryExploreItems('guest')[0].currentUserMembershipStatus).toBe('pending');
    memoryDb.write(state => {
      const table = state[ACTIVITY_MEMBERS_TABLE_NAME];
      const key = 'event:invite:guest';
      const invite = { ...table.byId[key], requestKind: 'invite' as const };
      return { ...state, [ACTIVITY_MEMBERS_TABLE_NAME]: { ...table, byId: { ...table.byId, [key]: invite } } };
    });
    repository.synchronizeEventMemberProjection(host.id);
    expect(repository.queryExploreItems('guest')).toEqual([]);
    expect(repository.queryExploreItems('guest', true)[0].currentUserMembershipStatus).toBe('invited');
    repository.trashItem('guest', host.id);
    repository.trashItem('guest', host.id);
    expect(repository.queryItemsByUser('guest')).toMatchObject([
      { type: 'invitations', status: 'T', statusBeforeSuppression: 'A' }
    ]);
    repository.restoreItem('guest', host.id);
    expect(repository.queryItemsByUser('guest')).toMatchObject([{ type: 'invitations', status: 'A' }]);
    expect(repository.queryEventRecordById('', host.id)?.status).toBe('A');
  });

  it('prioritizes the host schedule over an incomplete copy and resolves detached slots', () => {
    const host = eventRecord({ id: 'cup', slotsEnabled: true, subEventDefinitions: [firstDefinition],
      slotTemplates: [{ id: 'a', startAt: '2030-04-18T19:00:00Z' }] });
    const copy = eventRecord({ id: 'cup', userId: 'viewer', type: 'events', status: 'DR',
      creatorUserId: 'third', subEventsEnabled: false, subEventDefinitions: undefined,
      subEvents: undefined, slotTemplates: undefined, upcomingSlots: undefined });
    const detached = eventRecord({ id: 'orphan', eventType: 'slot', generated: true });
    seedEvents([copy, host, detached]);
    expect(repository.querySubEventsByEventId('owner-1', ' ')).toBeNull();
    expect(repository.querySubEventsByEventId('owner-1', 'cup')?.parentRecord.userId).toBe('owner-1');
    expect(repository.querySubEventsByEventId('owner-1', 'orphan')?.parentRecord.id).toBe('orphan');
    repository.publishItem('', 'cup');
    expect(memoryDb.read()[EVENTS_TABLE_NAME].byId[eventRecordKey(copy)].status).toBe('DR');
  });

  it('reads the viewer payments once per list and rechecks them after a full refund', () => {
    seedUsers([user('owner-1', 'Host'), user('payer', 'Player')]);
    seedEvents(Array.from({ length: 300 }, (_, i) =>
      eventRecord({ id: 'trip-' + i, acceptedMemberUserIds: ['payer'] })));
    const ticket = { ownerId: 'owner-1', currency: 'EUR', gross: 100, refunded: 25,
      eventBooking: true, sourceId: 'trip-299', eventRefundEligible: true };
    const update = (refunded: number) => memoryDb.write(state => {
      const users = state[USERS_TABLE_NAME];
      const payer = { ...users.byId['payer'], affiliatePayments: {
        ticket: { ...ticket, refunded }, closed: { ...ticket, sourceId: 'trip-298', refunded: 100 },
        ineligible: { ...ticket, sourceId: 'trip-297', eventRefundEligible: false },
        unrelated: { ...ticket, sourceId: undefined }
      } };
      return { ...state, [USERS_TABLE_NAME]: { ...users, byId: { ...users.byId, payer } } };
    });
    update(25);
    const payer = memoryDb.read()[USERS_TABLE_NAME].byId['payer'];
    const initial = payer.affiliatePayments;
    const payments = vi.fn(() => initial);
    Object.defineProperty(payer, 'affiliatePayments', { get: payments, configurable: true, enumerable: true });
    const refundable = (records: ActivityEventRecord[]) => records.filter(row => row.canCancelForFullRefund).map(row => row.id);
    expect(refundable(repository.queryExploreItems('payer'))).toEqual(['trip-299']);
    expect(payments).toHaveBeenCalledTimes(1);
    expect(refundable(repository.queryItemsByUser('payer'))).toEqual(['trip-299']);
    expect(payments).toHaveBeenCalledTimes(2);
    update(100);
    expect(refundable(repository.queryExploreItems('payer'))).toEqual([]);
  });

  it('only reads pending metrics for the selected stage and leaves unrelated event rows intact', () => {
    const parent = eventRecord({ id: 'cup', subEvents: [stage(), stage({ id: 'extra' })] });
    const copy = eventRecord({ id: 'cup', userId: 'draft', subEvents: undefined, activity: 3 });
    seedEvents([parent, copy, { ...parent, id: 'other' }]);
    repository.saveTournamentGroup({ ...groupRequest, slotId: 'cup:slot:old' });
    repository.saveTournamentGroup({ ...groupRequest, slotId: 'cup:slot:late', subEventId: 'extra' });
    repository.saveTournamentGroup({ ...groupRequest, eventId: 'other' });
    const runtime = memoryDb.read()[ACTIVITY_SUB_EVENT_STAGE_RUNTIME_TABLE_NAME];
    const other = runtime.byId['other:first'];
    const read = vi.fn(() => other);
    Object.defineProperty(runtime.byId, 'other:first', { get: read, configurable: true, enumerable: true });
    const before = memoryDb.read()[EVENTS_TABLE_NAME];
    const index = eventIndex(before);
    repository.syncTournamentStagePending('missing', 'first');
    repository.syncTournamentStagePending('cup', 'absent');
    expect(memoryDb.read()[EVENTS_TABLE_NAME]).toBe(before);
    repository.syncTournamentStagePending('cup', 'first');
    const after = memoryDb.read()[EVENTS_TABLE_NAME];
    expect(after.byId[eventRecordKey(parent)].subEvents?.[0].groupsPending).toBe(0);
    expect(after.byId[eventRecordKey(copy)].activity).toBe(3);
    expect(read).not.toHaveBeenCalled();
    expect(eventIndex(after)).toBe(index);
  });

  it('uses goals scored to break a tie on points and goal difference', () => {
    const { save } = tournamentBoard('Fifa');
    save({ homeMemberId: 'a', awayMemberId: 'a:b', homeScore: 0, awayScore: 0 });
    const result = save({ homeMemberId: 'b:c', awayMemberId: 'c', homeScore: 2, awayScore: 2 });
    expect(result.advancingMemberIds).toEqual(['b:c', 'c']);
    expect(result.fifaRows.map(row => row.goalsFor)).toEqual([2, 2, 0, 0]);
  });

  it('retains the identity of unnamed former players and counts a score of zero', () => {
    const { save } = tournamentBoard('Score', true);
    memoryDb.write(state => {
      const table = state[ACTIVITY_MEMBERS_TABLE_NAME];
      const byId = { ...table.byId };
      for (const id of ['group-0', 'group-2']) byId[id] = { ...byId[id], name: ' ' };
      byId['group-3'] = { ...byId['group-3'], status: 'pending' };
      return { ...state, [ACTIVITY_MEMBERS_TABLE_NAME]: { ...table, byId } };
    });
    save({ memberId: 'b:c', scoreValue: 0 });
    const group = save({ memberId: 'a:b', scoreValue: 0 });
    expect(group.scoreRows).toContainEqual(expect.objectContaining({
      memberId: 'b:c', memberName: 'b:c', participantState: 'DQ', total: 0, updates: 1
    }));
    expect(group.members[0]).toEqual({ id: 'a', name: '-----' });
    expect(group.advancingMemberIds).toEqual(['a:b']);
    expect(repository.queryTournamentStageGroups(groupQuery)[0].membersPending).toBe(1);
  });

  it('does not save or delete groups and scores from incomplete requests', () => {
    const { read } = tournamentBoard('Score');
    const before = read();
    const groups = memoryDb.read()[ACTIVITY_SUB_EVENT_GROUPS_TABLE_NAME];
    const missing = {} as ContractTypes.EventTournamentGroupUpsertRequestDTO;
    repository.syncTournamentStagePending(missing.eventId, missing.subEventId);
    expect(repository.queryAcceptedTournamentStageMemberUserIds('cup',
      stage({ id: missing.subEventId, groupsCount: 1 }))).toEqual([]);
    expect(repository.queryAcceptedTournamentStageMemberUserIds(missing.eventId,
      stage({ id: missing.subEventId, groupsCount: 0 }))).toBeNull();
    expect(repository.saveTournamentGroup(missing)).toBeNull();
    expect(repository.deleteTournamentGroup({} as ContractTypes.EventTournamentGroupDeleteRequestDTO)).toBeNull();
    expect(repository.queryTournamentGroups({} as ContractTypes.EventTournamentGroupsQueryDTO)).toBeNull();
    expect(repository.queryTournamentStageSnapshot({} as ContractTypes.EventTournamentStageGroupsQueryDTO))
      .toEqual({ groups: [], leaderboard: null });
    expect(repository.queryTournamentStageGroups({} as ContractTypes.EventTournamentStageGroupsQueryDTO)).toEqual([]);
    expect(repository.upsertSubEventLeaderboardEntry({} as ContractTypes.SubEventLeaderboardEntryUpsertRequestDTO)).toBeNull();
    expect(repository.queryTournamentGroups({ ...groupQuery, eventId: 'unknown' })).toBeNull();
    expect(memoryDb.read()[ACTIVITY_SUB_EVENT_GROUPS_TABLE_NAME]).toBe(groups);
    expect(read()).toEqual(before);
  });

  it('handles a stale imported group without letting it hide unnamed groups or a deleted stage', () => {
    seedEvents([eventRecord({ id: 'cup', subEvents: [stage(), stage({ id: 'other' })] })]);
    repository.saveTournamentGroup({ ...groupRequest, capacityMin: 0, capacityMax: 0 });
    repository.saveTournamentGroup({ ...groupRequest, subEventId: 'other' });
    memoryDb.write(state => {
      const table = state[ACTIVITY_SUB_EVENT_GROUPS_TABLE_NAME];
      const id = table.ids[0];
      const original = table.byId[id];
      const stale = { ...original, id: 'stale', groupId: ' ' };
      const unnamed = { ...original, name: ' ' };
      return { ...state, [ACTIVITY_SUB_EVENT_GROUPS_TABLE_NAME]: {
        byId: { ...table.byId, [id]: unnamed, stale }, ids: [...table.ids, 'stale'],
        idsByOwnerKey: { ...table.idsByOwnerKey, 'cup:first': [id, 'stale'] }
      } };
    });
    const groups = repository.queryTournamentStageGroups(groupQuery);
    expect(groups).toMatchObject([{ name: 'Group', capacityMin: 0, capacityMax: 0 }]);
    expect(repository.querySubEventLeaderboard('cup', 'first')?.groups[0]).toMatchObject({
      memberCount: 4, advancePerGroup: 1
    });
    repository.saveEventSnapshot(eventRecord({ id: 'cup', subEvents: [stage()] }));
    expect(repository.queryTournamentStageGroups({ ...groupQuery, stageId: 'other' })).toEqual([]);
    expect(repository.deleteTournamentGroup({ ...groupRequest, groupId: 'cup:other:manual-group:1',
      subEventId: 'other' })?.stages).toHaveLength(1);
  });

  it('preserves the fallback state when an invitation or a detached slot no longer has a roster', () => {
    const invitation = eventRecord({ id: 'offer', userId: 'player', type: 'invitations', invitedMemberUserIds: ['player'] });
    const slot = eventRecord({ id: 'orphan', eventType: 'slot', generated: true });
    const stale = eventRecord({ id: 'older', status: 'T', invitedMemberUserIds: ['player'] });
    seedEvents([slot, stale]);
    repository.saveEventSnapshot(invitation);
    expect(repository.queryItemsByUser('player')[0].type).toBe('invitations');
    repository.trashItem('player', 'older');
    const before = memoryDb.read()[EVENTS_TABLE_NAME];
    expect(before.byId['player:invitations:older'].statusBeforeSuppression).toBeNull();
    repository.trashItem('owner-1', 'older');
    expect(memoryDb.read()[EVENTS_TABLE_NAME].byId[eventRecordKey(stale)].statusBeforeSuppression).toBeNull();
    expect(repository.leaveEvent('player', 'orphan', { removeMembershipOnly: true })?.record.id).toBe('orphan');
    expect(repository.leaveEvent('player', 'offer', { removeMembershipOnly: true, slotSourceId: 'missing' })?.record.id)
      .toBe('offer');
  });

  it('skips missing storage keys, resolves stale aliases and keeps watch changes on the parent', () => {
    const host = eventRecord({ id: 'public', userId: 'owner-1', capacityTotal: 0, topics: undefined,
      watchingUserIds: undefined, adminIds: undefined, acceptedMemberUserIds: [' ', 'viewer', 'viewer'] });
    const child = { ...host, userId: 'child', parentEventId: 'old-parent', eventType: 'slot' as const };
    const alias = { ...eventRecord({ id: 'actual', status: 'DR' }), sourceId: 'retired' };
    const preferred = eventRecord({ id: 'actual', userId: 'other' });
    seedEvents([child, host, alias, preferred]);
    memoryDb.write(state => {
      const events = state[EVENTS_TABLE_NAME];
      return { ...state, [EVENTS_TABLE_NAME]: { ...events, ids: ['absent', ...events.ids] } };
    });
    expect(repository.queryItemsByUser('viewer').map(row => row.id)).toEqual(['public']);
    expect(repository['preferredEventBySource'](memoryDb.read()[EVENTS_TABLE_NAME], 'retired')).toBeNull();
    expect(repository.watchEvent('viewer', 'public')?.watched).toBe(true);
    expect(memoryDb.read()[EVENTS_TABLE_NAME].byId[eventRecordKey(child)].watchingUserIds).toBeUndefined();
    expect(repository.queryItemsByUser('viewer')[0].full).toBe(false);
  });

  it('does not count missing group or user identities in a partial roster', () => {
    seedEvents([eventRecord({ id: '', type: 'events', userId: 'invalid' })]);
    expect(repository.queryItemsByUser('viewer')).toEqual([]);
    expect(repository.queryAcceptedTournamentStageMemberUserIds('', stage())).toEqual([]);
    expect(repository.queryAcceptedTournamentStageMemberUserIds('cup', stage({ id: ' ', groupsCount: 0 }))).toBeNull();
    expect(repository.queryAcceptedTournamentStageMemberUserIds('cup', stage({ id: ' ', groupsCount: 1 }))).toEqual([]);
    expect(repository.queryAcceptedTournamentStageMemberUserIds('cup', stage({ groupsCount: undefined }))).toBeNull();
    expect(repository.queryAcceptedTournamentStageMemberUserIds('cup', stage({ capacityMin: 0, capacityMax: 0 }))).toEqual([]);
    expect(repository.queryTournamentStagePending('', '')).toBe(0);
    expect(repository.markTournamentGroupsDeletedByParentSubEventIds('cup', ['absent'])).toBe(0);
  });

  it('keeps accepted members accepted on a retried request and ignores a different orphaned slot member', () => {
    seedUsers([user('owner-1', 'Host'), user('guest', 'Player')]);
    seedEvents([eventRecord({ id: 'cup' }), eventRecord({ id: 'cup:slot:old', parentEventId: 'cup', eventType: 'slot' })]);
    repository.requestJoin('guest', 'cup', null, true);
    repository.requestJoin('guest', 'cup');
    expect(memoryDb.read()[ACTIVITY_MEMBERS_TABLE_NAME].byId['event:cup:guest'].status).toBe('accepted');
    repository.requestJoin('other', 'cup:slot:old', null, true);
    repository.leaveEvent('guest', 'cup', { removeMembershipOnly: true });
    expect(memoryDb.read()[ACTIVITY_MEMBERS_TABLE_NAME].byId['event:cup:slot:old:other'].status).toBe('accepted');
  });

  it('skips missing topics on a legacy event when filtering the Explore list', () => {
    seedEvents([eventRecord({ id: 'legacy', topics: undefined }), eventRecord({ id: 'sport', topics: ['#football'] })]);
    expect(repository.queryEventExplorePage({
      userId: 'viewer', order: 'upcoming', view: 'day', topic: 'football', friendsOnly: false, openSpotsOnly: false, limit: 5
    }).records.map(record => record.id)).toEqual(['sport']);
  });

  it('keeps private feed events hidden from empty profiles', () => {
    const restricted = eventRecord({ id: 'private', visibility: 'Invitation only', acceptedMemberUserIds: ['new'] });
    seedUsers([{ id: 'new', statusText: 'new' } as UserDto]);
    seedEvents([restricted]);
    expect(repository.feedEventReferences('new', ['private']).size).toBe(0);
    expect(repository.feedEventReferences(' ', ['private']).size).toBe(0);
  });

  it('resolves equivalent legacy tournament definitions and defaults missing event details', () => {
    const host = eventRecord({ id: 'cup', title: undefined, subtitle: undefined, timeframe: undefined,
      subEvents: [stage({ name: '', stageStatus: undefined, tournamentGroupCapacityMin: 1 })] });
    const copy = { ...host, userId: 'owner-2' };
    seedEvents([host, copy]);
    expect(repository.querySubEventsByEventId('guest', 'cup')?.parentRecord.userId).toBe('owner-1');
    const result = repository.queryTournamentGroups(groupQuery);
    expect(result).toMatchObject({ title: '', subtitle: '', stages: [{ title: 'Stage 1', stageStatus: '' }] });
    expect(repository.queryTournamentStagePending('', '')).toBe(0);
    repository.syncTournamentStagePending('', '');
    expect(repository.markTournamentGroupsDeletedByParentSubEventIds('cup', ['missing'])).toBe(0);
    expect(repository.queryTournamentGroups(groupQuery)).toEqual(result);
  });

  it('retains the active schedule when a different owner only has a draft slot template', () => {
    const active = eventRecord({ id: 'series', title: 'Published' });
    const draft = eventRecord({ id: 'series', userId: 'draft', status: 'DR', slotsEnabled: true,
      slotTemplates: [{ id: 'c', startAt: active.startAtIso, subEventDefinitions: [firstDefinition] }] });
    seedEvents([active, draft]);
    expect(repository.synchronizeEventMemberProjection('series')?.title).toBe('Published');
    expect(memoryDb.read()[EVENTS_TABLE_NAME].ids).toHaveLength(2);
  });

  it('handles a selected occurrence that expires during a refresh or leave', () => {
    const parent = eventRecord({ id: 'parent', slotsEnabled: true,
      slotTemplates: [{ id: 'day', startAt: '2030-04-18T19:00:00Z', subEventDefinitions: [firstDefinition] }] });
    const child = eventRecord({ id: 'expired', generated: true, parentEventId: 'parent', eventType: 'slot' });
    vi.spyOn(UiDateUtils, 'anchorDate').mockReturnValue(new Date('2031-01-01'));
    seedEvents([parent, child]);
    expect(repository.synchronizeEventMemberProjection(child.id)).toBeNull();
    expect(repository.queryEventRecordById('', parent.id)).toBeTruthy();
    seedEvents([parent, child]);
    const removal = repository.leaveEvent('guest', child.id, { removeMembershipOnly: true });
    expect(removal?.record).toMatchObject({ id: 'expired', userId: 'guest' });
    expect(repository.queryEventRecordById('', child.id)).toBeNull();
  });

  it('loads the calendar without an explicit organizer and copies persisted occurrences', () => {
    const startAt = '2030-04-18T19:00:00.000Z';
    const parent = eventRecord({ id: 'parent', slotsEnabled: true, capacityTotal: 0,
      slotTemplates: [{ id: 'day', startAt, subEventDefinitions: [firstDefinition] }],
      upcomingSlots: [{ id: 'old', parentEventId: 'parent', slotTemplateId: 'day', title: 'Day', timeframe: 'Day',
        startAtIso: startAt, endAtIso: '2030-04-18T20:00:00Z', capacityTotal: 0, acceptedMembers: 0, pendingMembers: 0 }] });
    const child = eventRecord({ id: 'stored', parentEventId: parent.id, eventType: 'slot', capacityTotal: 0 });
    seedEvents([parent, child]);
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse(startAt));
    const selected = repository.querySubEventsByEventId('owner-1', 'parent')!.parentRecord;
    expect(selected.upcomingSlots).toEqual(parent.upcomingSlots);
    expect(selected.upcomingSlots?.[0]).not.toBe(parent.upcomingSlots?.[0]);
    expect(repository.queryCalendarItemsByUser('owner-1')).toMatchObject([{ organizerUserId: 'owner-1' }]);
    expect(repository.queryEventRecordById('', 'parent')?.nextSlot?.capacityTotal).toBe(0);
  });

  it('keeps a legacy schedule readable without dates, labels and user IDs', () => {
    const mingle = eventRecord({ id: 'm', mode: 'Mingle', startAtIso: undefined, location: undefined,
      mingleConfiguration: { plannedRounds: 1, groupSize: 2, roundDurationMinutes: 5,
        breakDurationMinutes: 1, requireGenderBalance: false } });
    const cup = eventRecord({ id: 'cup', adminIds: undefined, watchingUserIds: [null!, ' viewer '],
      subEvents: [stage({ tournamentLeaderboardType: 'Fifa', stageStatus: 'A' })] });
    seedEvents([mingle, cup]);
    expect(repository.queryTournamentGroups({ userId: 'viewer', eventId: 'm' })?.stages[0])
      .toMatchObject({ location: '', startAt: '', endAt: '' });
    expect(repository.isTournamentAdmissionLocked('cup')).toBe(true);
    expect(repository.queryTournamentGroups(groupQuery)?.stages[0].leaderboardType).toBe('Fifa');
    expect(repository.queryEventRecordById('', 'cup')?.watchingUserIds).toEqual(['viewer']);
    expect(repository.feedEventReferences('viewer', ['cup']).has('cup')).toBe(true);
    const query = { userId: 'viewer', order: 'upcoming', view: 'day', friendsOnly: false, openSpotsOnly: false, limit: 5 };
    expect(repository.queryEventExplorePage(query as Parameters<typeof repository.queryEventExplorePage>[0]).total).toBe(2);
  });

  function seedEvents(records: ActivityEventRecord[]): void {
    memoryDb.write(state => ({
      ...state,
      [EVENTS_TABLE_NAME]: {
        byId: Object.fromEntries(records.map(record => [eventRecordKey(record), record])),
        ids: records.map(eventRecordKey)
      }
    }));
  }
});

function eventsPage(
  eventScopeFilter: ContractTypes.ActivitiesEventScope
): SharedListQuery<ContractTypes.ActivitiesFeedFilters> {
  return {
    page: 0,
    pageSize: 10,
    sort: 'date',
    direction: 'desc',
    view: 'day',
    filters: {
      primaryFilter: 'events',
      eventScopeFilter,
      secondaryFilter: 'recent',
      hostingPublicationFilter: 'all'
    }
  };
}

function eventRecord(overrides: Partial<ActivityEventRecord> = {}): ActivityEventRecord {
  const startAtIso = '2030-04-18T19:00:00.000Z';
  const endAtIso = '2030-04-18T22:00:00.000Z';
  return {
    id: 'event-1',
    userId: 'owner-1',
    type: 'hosting',
    status: 'A',
    adminIds: [],
    avatar: 'EO',
    title: 'Waitlist Test Event',
    subtitle: 'Seeded for waitlist cancellation.',
    timeframe: 'Apr 18 · 7:00 PM - 10:00 PM',
    inviter: null,
    unread: 0,
    activity: 0,
    trashedAtIso: null,
    creatorUserId: 'owner-1',
    creatorName: 'Owner One',
    creatorInitials: 'OO',
    creatorGender: 'woman',
    creatorCity: 'Austin',
    visibility: 'Public',
    blindMode: 'Open Event',
    startAtIso,
    endAtIso,
    distanceKm: 0,
    imageUrl: '',
    sourceLink: '',
    location: 'Austin',
    locationCoordinates: null,
    capacityMin: null,
    capacityMax: null,
    capacityTotal: 1,
    frequency: 'One-time',
    ticketing: false,
    approvalRequired: false,
    policiesEnabled: false,
    slotsEnabled: false,
    eventType: 'main',
    nextSlot: null,
    upcomingSlots: [],
    acceptedMembers: 0,
    pendingMembers: 0,
    acceptedMemberUserIds: [],
    pendingMemberUserIds: [],
    invitedMemberUserIds: [],
    pendingRequestMemberUserIds: [],
    pendingReason: null,
    topics: [],
    subEventsEnabled: true,
    subEventDefinitions: [],
    subEvents: [],
    mode: 'Casual',
    rating: 0,
    boost: 0,
    affinity: 0,
    ...overrides
  };
}

function user(id: string, name: string): UserDto {
  return {
    id,
    name,
    age: 30,
    birthday: '',
    city: 'Austin',
    height: '',
    physique: '',
    languages: [],
    horoscope: '',
    initials: name
      .split(/\s+/)
      .map(part => part[0] ?? '')
      .join('')
      .slice(0, 2)
      .toUpperCase(),
    gender: 'woman',
    statusText: '',
    hostTier: '',
    traitLabel: '',
    completion: 100,
    profileFormVersion: 1,
    headline: '',
    about: '',
    affinity: 0,
    images: [],
    profileStatus: 'public',
    activities: {
      game: 0,
      chats: 0,
      invitations: 0,
      events: 0,
      hosting: 0
    }
  };
}

function eventRecordKey(record: ActivityEventRecord): string {
  return `${record.userId}:${record.type}:${record.id}`;
}
