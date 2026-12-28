import type { ListQuery as SharedListQuery } from '@fssrepository/myscoutee-components';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';

import type * as ContractTypes from '../../../../contracts';
import type { ActivityEventRecord } from '../../../../contracts/common/activity.interface';
import type { UserDto } from '../../../../contracts/accounts/workspace-user.interface';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import { USERS_TABLE_NAME } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/accounts/user.entity';
import { ACTIVITY_MEMBERS_TABLE_NAME } from '../../entity/common/activity.entity';
import { CONTACTS_TABLE_NAME } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/accounts/profile.entity';
import { EVENTS_TABLE_NAME } from '../../entity/events/event.entity';

import { LocalFollowingService } from '../../services/accounts/following.service';
import { LocalEventsRepository } from './events.repository';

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
    const result = leave();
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

  function seedUsers(users: UserDto[]): void {
    memoryDb.write(state => ({
      ...state,
      [USERS_TABLE_NAME]: {
        byId: Object.fromEntries(users.map(item => [item.id, item])),
        ids: users.map(item => item.id)
      }
    }));
  }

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
