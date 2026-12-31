import { TestBed } from '@angular/core/testing';
import type { ActivityMemberOwnerRef } from '../../../../contracts/common/activity.interface';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import { WorkspaceUsersRepository } from '../accounts/workspace-users.repository';
import { ACTIVITY_MEMBERS_TABLE_NAME, type ActivityMemberRecord, type ActivityMembersRecordCollection } from '../../entity/common/activity.entity';
import { EVENTS_TABLE_NAME } from '../../entity/events/event.entity';
import { LocalActivityMembersRepository } from './activity-members.repository';

describe('Local social-card request scope', () => {
  function fixture() {

    const users = ['a', 'b', 'c', 'd', 'e'].map(id => ({ id, gender: 'man', profileStatus: 'public',
      locationCoordinates: { latitude: 47, longitude: 19 } }));
    const byId = Object.fromEntries(users.map(u => [u.id, { ...u, blockedUserIds: [] as string[] }]));
    const graph = { neighborsByUserId: new Map([
      ['a', new Set(['b', 'd'])], ['b', new Set(['a', 'c'])],
      ['c', new Set(['b'])], ['d', new Set(['a'])]
    ]), edgeEventNameByKey: new Map() };
    let table = { byId, ids: Object.keys(byId) };
    const state = { activityMembers: {}, events: {}, mingleSessions: {} };
    const repository = Object.assign(Object.create(LocalActivityMembersRepository.prototype), {
      localUsersRepository: { usersTable: () => table },
      memoryDb: { read: () => state },
      acceptedEventMemberGroupsFromTable: () => [], buildAcceptedMemberGraph: () => graph,
      gameSocialCardsByUserId: new Map()
    });
    Object.defineProperty(repository, 'localActivityMemberUsers', { value: users });
    return { repository, graph, byId, advance: () => { state.activityMembers = {}; }, usersChanged: () => { table = { ...table }; } };
  }

  it('preserves all three social modes while calculating only the requested account', () => {
    const { repository } = fixture();
    const build = vi.spyOn(repository, 'buildGameSocialCards');
    expect(repository.queryGameSocialCards('a', 'friends-in-common').map((c: any) => c.userId)).toEqual(['c']);
    expect(repository.queryGameSocialCards('a', 'separated-friends').map((c: any) => [c.userId, c.secondaryUserId])).toEqual([['b', 'd']]);
    expect(repository.queryGameSocialCards('a', 'outside-network').map((c: any) => [c.userId, c.secondaryUserId])).toEqual([['c', 'e']]);
    expect(build.mock.calls.map(args => args.slice(0, 2))).toEqual([['a', 'friends-in-common'], ['a', 'separated-friends'], ['a', 'outside-network']]);
    repository.queryGameSocialCards('b', 'friends-in-common');
    expect(build).toHaveBeenCalledTimes(4);
    expect(build).toHaveBeenLastCalledWith('b', 'friends-in-common', expect.anything());
    repository.queryGameSocialCards('a', 'outside-network');
    expect(build).toHaveBeenCalledTimes(4);
  });

  it('selects by id before choosing the common friend and keeps the unfiltered cache intact', () => {
    const { repository, graph, byId, usersChanged } = fixture();
    graph.neighborsByUserId.get('c')!.add('d');
    graph.neighborsByUserId.get('d')!.add('c');
    const cards = (ids: string[]) => repository.queryGameSocialCards('a', 'friends-in-common', ids);
    expect(cards([])[0].bridgeUserId).toBe('b');
    expect(cards(['d'])).toMatchObject([{ userId: 'c', bridgeUserId: 'd', bridgeCount: 2 }]);
    expect(cards([])[0].bridgeUserId).toBe('b');
    expect(cards(['c'])).toEqual([]);
    byId['c'].blockedUserIds.push('d');
    usersChanged();
    expect(cards(['d'])).toEqual([]);
  });

  it('limits inside pairs to the selected people in either order', () => {
    const { repository, graph } = fixture();
    graph.neighborsByUserId.get('a')!.add('e');
    const pairs = (...ids: string[]) => repository.queryGameSocialCards('a', 'separated-friends', ids);
    expect(pairs('d')).toHaveLength(2);
    expect(pairs('d','b')).toEqual(pairs('b','d'));
    expect(pairs('b','d')).toMatchObject([{ userId: 'b', secondaryUserId: 'd' }]);
    expect(pairs('b','c')).toEqual([]);
    graph.neighborsByUserId.get('b')!.add('d');
    expect(pairs('b','d')).toEqual([]);
    expect(repository.gameSocialCardsByUserId.size).toBe(0);
  });

  it('filters blocked pairs and chooses an eligible bridge before ranking', () => {
    const { repository, graph, byId, usersChanged } = fixture();
    graph.neighborsByUserId.get('c')!.add('d');
    const bridges = () => repository.queryGameSocialCards('a', 'friends-in-common');
    expect(bridges()[0].bridgeCount).toBe(2);
    byId['b'].blockedUserIds.push('c', 'd');
    usersChanged();
    byId['e'].blockedUserIds.push('c');
    expect(bridges()[0]).toMatchObject({ bridgeCount: 1, bridgeUserId: 'd' });
    expect(repository.queryGameSocialCards('a', 'separated-friends')).toEqual([]);
    expect(repository.queryGameSocialCards('a', 'outside-network')).toEqual([]);
    byId['a'].blockedUserIds.push('d');
    usersChanged();
    expect(bridges()).toEqual([]);
    byId['b'].blockedUserIds.length = 0;
    usersChanged();
    expect(bridges()[0].bridgeUserId).toBe('b');
  });

  it('invalidates prior accounts on graph changes and returns detached cards', () => {
    const { repository, graph, advance } = fixture();
    const first = repository.queryGameSocialCards('a', 'outside-network');
    first[0].userId = 'changed by caller';
    expect(repository.queryGameSocialCards('a', 'outside-network')[0].userId).toBe('c');
    repository.queryGameSocialCards('b', 'outside-network');
    graph.neighborsByUserId.get('c')!.add('e');
    advance();
    expect(repository.queryGameSocialCards('a', 'outside-network')).toEqual([]);
    expect([...repository.gameSocialCardsByUserId.keys()]).toEqual(['a']);
  });

  it('counts only indexed membership rows and reads updated event capacity after an event update', () => {
    const owner = { ownerType: 'event', ownerId: 'trip' };
    const accepted = { ...owner, userId: 'a', status: 'accepted' };
    const foreign = vi.fn(() => { throw new Error('unrelated member'); });
    const activityMembers = { byId: { accepted, get foreign() { return foreign(); } },
      ids: ['foreign', 'accepted'], idsByOwnerKey: { 'event:trip': ['missing', 'accepted'] } };
    const eventTable = (capacityTotal: number) => ({ ids: ['e'], byId: { e: { id: 'trip', capacityTotal } } });
    const state = { [ACTIVITY_MEMBERS_TABLE_NAME]: activityMembers, [EVENTS_TABLE_NAME]: eventTable(10) };
    const repository = Object.assign(Object.create(LocalActivityMembersRepository.prototype), {
      memoryDb: { read: () => state }, ownerCapacityByKey: new Map(), countsByTable: new WeakMap()
    });
    expect(repository.peekCountsByOwner(owner)).toEqual({ ...owner, acceptedMembers: 1, pendingMembers: 0, capacityTotal: 10 });
    state[EVENTS_TABLE_NAME] = eventTable(12);
    expect(repository.peekCountsByOwner(owner).capacityTotal).toBe(12);
    expect(foreign).not.toHaveBeenCalled();
  });
});

describe('Indexed local membership', () => {
  const event = { ownerType: 'event', ownerId: 'trip' } as const;
  const row = (userId: string, ownerId = 'trip', ownerType: ActivityMemberRecord['ownerType'] = 'event',
    extra: Partial<ActivityMemberRecord> = {}): ActivityMemberRecord => {
    const ownerKey = `${ownerType}:${ownerId}`;
    return {
      id: `${ownerKey}:${userId}`, userId, ownerId, ownerType, ownerKey,
      name: userId, initials: userId, gender: 'man', city: '', role: 'Member', status: 'accepted', statusText: '',
      pendingSource: null, requestKind: null, invitedByActiveUser: false, metAtIso: '', actionAtIso: '2026-01-01',
      metWhere: ownerId, avatarUrl: '', createdMs: 1, updatedMs: 1, createdAtIso: '', updatedAtIso: '', ...extra
    };
  };
  let state: ReturnType<WorkspaceLocalMemoryDb['read']>;
  let repo: LocalActivityMembersRepository;
  function seed(...rows: ActivityMemberRecord[]) {
    const table: ActivityMembersRecordCollection = { ids: [], byId: {}, idsByOwnerKey: {} };
    rows.forEach(record => {
      table.ids.push(record.id);
      table.byId[record.id] = record;
      (table.idsByOwnerKey[record.ownerKey] ??= []).push(record.id);
    });
    state.activityMembers = table;
  }
  beforeEach(() => {
    const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'Z'];
    const byId = Object.fromEntries(ids.map((id, i) => [id, {
      id, name: id, profileStatus: 'public', gender: id === 'c' ? 'woman' : 'man',
      locationCoordinates: { latitude: 47 + i / 10, longitude: 19 }
    }]));
    state = { users: { ids, byId }, events: { ids: [], byId: {} }, mingleSessions: { ids: [], byId: {} },
      communityGroups: { ids: [], byId: {} } } as unknown as typeof state;
    seed();
    TestBed.configureTestingModule({ providers: [
      { provide: WorkspaceLocalMemoryDb, useValue: {
        read: () => state, write: (apply: (current: typeof state) => typeof state) => { state = apply(state); }
      } },
      { provide: WorkspaceUsersRepository, useValue: {
        usersTable: () => state.users, queryUserById: (id: string) => state.users.byId[id],
        queryAllUsers: () => state.users.ids.map(id => state.users.byId[id])
      } }
    ] });
    repo = TestBed.inject(LocalActivityMembersRepository);
  });
  afterEach(() => TestBed.resetTestingModule());

  it('updates only the requested event memberships and keeps the original records as the result', () => {
    const a = row('a', 'trip', 'event', { invitedByUserId: 'host' });
    const b = row('b');
    const pending = row('a', 'other', 'event', { status: 'pending', invitedByUserId: 'inviter' });
    seed(a, b, pending, row('a', 'trip', 'asset'));
    const table = state.activityMembers;
    Object.defineProperty(table.ids, 0, { get: () => { throw Error('full member scan'); } });
    expect(repo.markAcceptedEventMembersRemoved([' '], 'a', '')).toEqual([]);
    expect(repo.markAcceptedEventMembersRemoved(['trip'], '', '')).toEqual([]);
    expect(repo.updateEventMemberStatus(['trip'], 'a', 'accepted', 'accepted', '')).toEqual([]);
    expect(repo.markAcceptedEventMembersRemoved(['trip', ' trip ', 'missing', 'other'], ' a ', '2026-01-02')).toEqual([a]);
    expect(state.activityMembers.byId[a.id]).toMatchObject({ status: 'removed', invitedByUserId: null,
      updatedMs: Date.parse('2026-01-02'), statusText: 'Removed from this tournament group.' });
    expect(state.activityMembers.byId[b.id]).toBe(b);
    expect(repo.markAcceptedEventMembersRemoved(['trip'], 'a', '')).toEqual([]);
    expect(repo.updateEventMemberStatus(['other'], 'a', 'pending', 'accepted', '')).toEqual([pending]);
    expect(state.activityMembers.byId[pending.id].invitedByUserId).toBe('inviter');
    repo.updateEventMemberStatus(['other'], 'a', 'accepted', 'disqualified', '2026-01-03');
    expect(state.activityMembers.byId[pending.id].statusText).toContain('Disqualified');
  });

  it('shares the summary lookup for old and current IDs and respects roster order after a write', () => {
    const pending = row('a', 'trip', 'event', { id: 'events:trip:a', status: 'pending', eventVipInvitation: true });
    const direct = row('a');
    const other = row('b');
    seed(row('a', 'trip', 'event', { id: 'gone', status: 'removed' }), pending, direct, other);
    const read = vi.spyOn(state.activityMembers.idsByOwnerKey['event:trip'], Symbol.iterator);
    expect(repo.eventMembership('trip', 'a')).toBe(pending);
    expect(repo.peekSummaryByOwner(event)?.acceptedMemberUserIds).toEqual(['a', 'b']);
    expect(repo.eventMembership('trip', 'b')).toBe(other);
    expect(repo.eventMembership('trip', 'missing')).toBeUndefined();
    expect(read).toHaveBeenCalledOnce();
    read.mockRestore();
    seed({ ...pending, status: 'deleted' }, direct);
    expect(repo.peekCountsByOwner(event)?.pendingMembers).toBe(0);
    expect(repo.eventMembership('trip', 'a')).toBe(direct);
  });

  it('reads detached records and honors empty, duplicate and invalid owner references', async () => {
    const a = row('a', 'trip', 'event', { profile: state.users.byId['a'] });
    const b = row('b', 'trip', 'event', { status: 'pending' });
    seed(a, b, row('c', 'trip', 'event', { status: 'deleted' }), row('d', 'trip', 'event', { status: 'removed' }));
    const invalid = { ...event, ownerId: ' ' };
    expect(repo.peekCountsByOwner(invalid)).toBeNull();
    expect(repo.peekRecordsByOwner(invalid)).toEqual([]);
    expect(repo.peekRecordsByOwner({ ...event, ownerId: 'missing' })).toEqual([]);
    expect(repo.peekRecordsByOwner(event)).toEqual([a, b]);
    expect(await repo.queryRecordsByOwner(event, { pendingOnly: true })).toEqual([b]);
    expect(repo.queryRecordsByOwners([invalid]).size).toBe(0);
    const all = repo.queryRecordsByOwners([invalid, event, event, { ...event, ownerId: 'missing' }]);
    expect(all.size).toBe(2);
    expect(all.get('event:missing')).toEqual([]);
    const rows = all.get('event:trip')!;
    expect(rows).toHaveLength(4);
    expect(rows[0].profile).not.toBe(a.profile);
    expect(repo.normalizeOwnerRef(null)).toBeNull();
    expect(repo.normalizeOwnerRef({ ...event, ownerType: 'chat' })).toBeNull();
    expect(repo.normalizeOwnerRef({ ...event, ownerType: 'asset' })).toMatchObject({ ownerType: 'asset' });
    repo.replaceRecordsByOwner(invalid, []);
    expect(repo.peekRecordsByOwner(event, true)).toHaveLength(4);
  });

  it('separates event slots, stages and child groups without reading unrelated members', () => {
    const stage = row('a', 'trip:run', 'subEvent');
    const team = row('a', 'trip:run:blue', 'group', { actionAtIso: '2026-01-02' });
    const slot = row('a', 'trip:slot:1');
    const other = row('a', 'other');
    seed(row('a'), row('b'), stage, team, slot, other, row('a', 'trip:other'),
      row('a', 'trip:gone', 'group', { status: 'deleted' }), row('a', 'trip', 'asset'));
    Object.defineProperty(state.activityMembers.byId, other.id, { get: () => { throw Error('foreign row'); } });
    const query = (owner: ActivityMemberOwnerRef) => repo.queryInvolvementRecordsByOwnerAndUsers(owner, [' a ', 'a', '', 'absent']);
    const result = query(event);
    expect(result.size).toBe(2);
    expect(result.get('a')?.map(r => r.ownerKey)).toEqual(['event:trip', 'event:trip:slot:1', 'subEvent:trip:run', 'group:trip:run:blue']);
    expect(result.get('absent')).toEqual([]);
    expect(query(stage).get('a')).toEqual([stage, team]);
    expect(query(team).get('a')).toEqual([team]);
    expect(query({ ...event, ownerType: 'asset' }).get('a')).toHaveLength(1);
    expect(query({ ...event, ownerId: '' }).get('a')).toEqual([]);
    expect(repo.queryInvolvementRecordsByOwnerAndUsers(event, []).size).toBe(0);
  });

  it('uses the indexed roster for repeated lookups and drops stale membership on table replacement', () => {
    seed(row('a'), row('b', 'different', 'event', { ownerKey: 'event:trip' }),
      row('c', 'trip', 'group', { ownerKey: 'event:trip' }));
    expect(repo.hasAcceptedParticipant('event', 'trip', 'a')).toBe(true);
    expect(repo.hasAcceptedParticipant('event', 'trip', 'b')).toBe(false);
    expect(repo.hasAcceptedParticipant('event', 'trip', 'c')).toBe(false);
    seed(row('a', 'trip', 'event', { status: 'removed' }), row('c'));
    expect(repo.hasAcceptedParticipant('event', 'trip', 'a')).toBe(false);
    expect(repo.hasAcceptedParticipant('event', 'trip', 'c')).toBe(true);
  });

  it('counts accepted participants once per owner, excluding pending and organizer-only records', () => {
    seed(row('a'), row('b'), row('a', 'pending', 'event', { status: 'pending' }),
      row('a', 'hosting', 'event', { organizerOnly: true }), row('b', 'other'));
    const accepted = (ids: string[], user = ' a ') => repo.queryAcceptedOwnerIdsByUserAndOwners('event', ids, user);
    expect(accepted([' missing ', 'trip', ' trip ', '', 'pending', 'hosting', 'other'])).toEqual(new Set(['trip']));
    expect(accepted([]).size).toBe(0);
    expect(accepted(['trip'], ' ')).toEqual(new Set());
    expect(repo.queryAcceptedOwnerIdsByUserAndOwners('chat', ['trip'], 'a')).toEqual(new Set());
  });

  it('updates all copies of an event and maintains capacity when the roster changes', () => {
    const trip = { id: 'trip', capacityTotal: 7 };
    Object.assign(state.events, { ids: ['first', 'second', 'other'], byId: { first: trip, second: trip, other: { id: 'else' } } });
    const participants = [row('a'), row('b', 'trip', 'event', { status: 'pending' }), row('c', 'trip', 'event', { organizerOnly: true })];
    repo.replaceRecordsByOwner(event, participants, 0);
    const changed = state.events;
    expect(changed.byId['first']).toMatchObject({ acceptedMembers: 1, pendingMembers: 1, capacityTotal: 1 });
    expect(changed.byId['second']).toEqual(changed.byId['first']);
    expect(changed.byId['other']).toEqual({ id: 'else' });
    repo.replaceRecordsByOwner(event, participants, 1);
    expect(state.events).toBe(changed);
    repo.replaceRecordsByOwner({ ...event, ownerId: 'other' }, [row('a', 'other')], NaN);
    expect(repo.peekCountsByOwner({ ...event, ownerId: 'other' })?.capacityTotal).toBe(4);
    repo.replaceRecordsByOwner(event, []);
    expect(repo.peekCountsByOwner(event)).toMatchObject({ acceptedMembers: 0, pendingMembers: 0 });
    expect(repo.resolveOwnerCapacityTotal({ ownerType: 'asset', ownerId: ' ' }, 3)).toBe(3);
  });

  it('uses only completed Mingle tables, ordinary accepted meetings and distinct accounts', () => {
    Object.assign(state.events, { ids: ['dance', 'trip'], byId: {
      dance: { id: 'dance', title: 'Dance', mode: 'Mingle' }, trip: { id: 'trip' }
    } });
    Object.assign(state.mingleSessions.byId, {
      other: { eventId: 'other', rounds: [] },
      dance: { eventId: 'dance', rounds: [
        { roundNumber: 1, completedAtIso: null, tables: [{ tableNumber: 1, memberUserIds: ['a','f'] }] },
        { roundNumber: 2, completedAtIso: 'done', tables: [{ tableNumber: 1, memberUserIds: ['a','d','e'] }] }
      ] }
    });
    seed(row('a'), row('b'), row('a', 'dance'), row('c', 'dance'),
      row('a', 'dance:mingle-round-1', 'subEvent'), row('f', 'dance:mingle-round-1', 'subEvent'),
      row('a', 'else', 'asset'), row('g', 'else', 'asset'), row('g', 'trip', 'event', { status: 'pending' }),
      row(' ', 'trip'), row('g', 'alone'), row('b', 'friends', 'group', { metWhere: '' }), row('c', 'friends', 'group'));
    expect(repo.queryMetUserIds(' a ')).toEqual(['b', 'd', 'e']);
    expect(repo.queryMetUserIds('g')).toEqual([]);
    expect(repo.queryMetUserIds(' ')).toEqual([]);
    expect(repo.didUsersMeet('b', 'a')).toBe(true);
    expect(repo.didUsersMeet('c', 'b')).toBe(true);
    expect(repo.didUsersMeet('a', 'c')).toBe(false);
    expect(repo.didUsersMeet('g', 'a')).toBe(false);
    expect(repo.didUsersMeet('', 'g')).toBe(false);
    expect(repo.didUsersMeet('a', '')).toBe(false);
    expect(repo.didUsersMeet('a', 'a')).toBe(false);
    state.mingleSessions = { ids: [], byId: {} };
    expect(repo.didUsersMeet('a', 'e')).toBe(false);
    state.events = { ids: [], byId: {} };
    expect(repo.didUsersMeet('a', 'c')).toBe(true);
  });

  it('refreshes cards after replacing equal-length memberships with the same timestamp and after profile changes', () => {
    const cards = () => repo.queryGameSocialCards('a', 'friends-in-common');
    seed(row('a'), row('b'), row('b', 'coffee'), row('c', 'coffee'));
    expect(cards()).toMatchObject([{ userId: 'c', bridgeUserId: 'b', eventName: 'trip' }]);
    seed(row('a'), row('b'), row('b', 'coffee'), row('d', 'coffee'));
    expect(cards()).toMatchObject([{ userId: 'd', bridgeUserId: 'b' }]);
    state.users = { ...state.users, byId: { ...state.users.byId, d: { ...state.users.byId['d'], profileStatus: 'blocked' } } };
    expect(cards()).toEqual([]);
    expect(repo.queryGameSocialCards(' ', 'friends-in-common')).toEqual([]);
    expect(repo.queryGameSocialCards('missing', 'separated-friends')).toEqual([]);
    expect(repo.queryGameSocialCards('e', 'separated-friends')).toEqual([]);
  });

  it('orders social cards by bridge count, affinity and distance while keeping the pair orientation', () => {
    seed(row('a'), row('b'), row('a', 'second'), row('c', 'second'),
      row('b', 'batch'), row('d', 'batch'), row('e', 'batch'), row('f', 'batch'),
      row('c', 'third'), row('f', 'third'));
    state.users.byId['c'].affinity = 9;
    state.users.byId['b'].affinity = 1;
    const friends = repo.queryGameSocialCards('a', 'friends-in-common');
    expect(friends.map(c => c.userId)).toEqual(['f', 'd', 'e']);
    expect(friends[0]).toMatchObject({ bridgeCount: 2, bridgeUserId: 'c', eventName: 'second' });
    expect(repo.queryGameSocialCards('a', 'separated-friends')).toMatchObject([
      { userId: 'b', secondaryUserId: 'c', eventName: 'trip' }
    ]);
    delete state.users.byId['g'].locationCoordinates;
    const outside = repo.queryGameSocialCards('Z', 'outside-network');
    expect(outside).toContainEqual(expect.objectContaining({ userId: 'c', secondaryUserId: 'b' }));
    expect(outside).toContainEqual(expect.objectContaining({ userId: 'c', secondaryUserId: 'g' }));
    expect(outside.some(c => c.userId === 'a' && c.secondaryUserId === 'b')).toBe(false);
    expect(repo.queryGameSocialCards('a', 'outside-network').length).toBeGreaterThan(0);
  });

  it('initializes group counters only for accounts and tolerates missing group references', () => {
    Object.assign(state.users.byId['g'], { workspaceGroupId: 'trip' });
    Object.assign(state.communityGroups, { ids: ['trip', 'missing'], byId: { trip: { id: 'trip', version: 1 } } });
    const owner = { ownerType: 'community', ownerId: 'trip' } as const;
    const pending = row('b', 'trip', 'community', { status: 'pending', requestKind: 'invite' });
    repo.replaceRecordsByOwner(owner, [pending, row('a', 'trip', 'community')]);
    expect(state.communityGroups.byId['trip'].pendingMembers).toBe(1);
    const next = LocalActivityMembersRepository.withGroupCounterWrite(state);
    expect(next.users.byId['a'].menuCounters?.['groups_participation']).toBe(1);
    expect(next.users.byId['b'].menuCounters?.['groups_invitations']).toBe(1);
    expect(next.users.byId['g'].menuCounters).toBeUndefined();
    expect(next.users.byId['e'].menuCounters?.['groups_pending']).toBe(0);
  });

  it('checks personal blocks from accepted, waitlisted and newly invited users in either direction', () => {
    state.users.byId['a'].blockedUserIds = ['d'];
    state.users.byId['b'].blockedUserIds = ['e'];
    state.users.byId['c'].blockedUserIds = ['f'];
    state.users.byId['g'].blockedUserIds = ['Z'];
    const conflict = repo.eventInviteConflict([
      row('a'), row('b', 'trip', 'event', { status: 'pending', requestKind: 'waitlist-invite' }),
      row('c', 'trip', 'event', { status: 'pending', pendingSource: 'admin' }),
      row('d', 'trip', 'event', { status: 'pending', requestKind: 'join' }), row('e', 'trip', 'event', { status: 'deleted' })
    ], ['Z', 'missing']);
    expect(['d', 'e', 'f', 'g'].map(conflict)).toEqual([true, true, true, true]);
    expect(conflict('missing')).toBe(false);
  });

  it('orders tied candidates by ID and ignores malformed or duplicate Mingle seats', () => {
    Object.assign(state.events.byId, { dance: { id: 'dance', title: '', mode: 'Mingle' } });
    Object.assign(state.mingleSessions.byId, {
      dance: { eventId: 'dance', rounds: [{ roundNumber: 1, completedAtIso: 'done', tables: [
        { tableNumber: 1, memberUserIds: ['a', ' a ', 'b', ' '] },
        { tableNumber: 2, memberUserIds: ['b', 'd', 'e', ' '] }
      ] }] }
    });
    state.users.byId['e'].locationCoordinates = state.users.byId['d'].locationCoordinates;
    expect(repo.queryMetUserIds('a')).toEqual(['b']);
    expect(repo.queryGameSocialCards('a', 'friends-in-common').map(card => card.userId)).toEqual(['d', 'e']);
  });

  it('handles a missing meeting timestamp in older stage memberships', () => {
    const empty = { actionAtIso: undefined };
    seed(row('a'), row('a', 'trip:x', 'group', empty), row('a', 'trip:y', 'group', empty));
    expect(repo.queryInvolvementRecordsByOwnerAndUsers(event, ['a']).get('a')?.map(m => m.ownerId))
      .toEqual(['trip:x', 'trip:y', 'trip']);
  });

});
