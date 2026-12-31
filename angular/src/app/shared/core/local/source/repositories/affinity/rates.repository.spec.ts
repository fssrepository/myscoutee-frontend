import { vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { WorkspaceHttpMemoryDb, WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import { WorkspaceNotificationsRepository } from '../notifications/workspace-notifications.repository';
import { RateOutboxRepository } from '../../../../base/repositories/affinity/rate-outbox.repository';
import { BaseUserRatesMapper } from '../../../../base/mappers/affinity/rate.mapper';
import type { ActivityRateDTO } from '../../../../contracts/common/activity.interface';
import type { UserDto } from '../../../../contracts/accounts/workspace-user.interface';
import { USER_RATES_TABLE_NAME, type UserRateRecord } from '../../entity/affinity/rate.entity';
import { ACTIVITY_MEMBERS_TABLE_NAME } from '../../entity/common/activity.entity';
import { USERS_TABLE_NAME } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/accounts/user.entity';
import { projectPairRateRecords } from '../../../../base/pair-rate-aggregation';
import { LocalRatesRepository } from './rates.repository';

describe('pair vote projections', () => {
  it('keeps the only vote and resolves the latest metadata independently of input order', () => {
    const vote = BaseUserRatesMapper.toRecord({
      kind: 'game-card-pair', raterUserId: 'v1', firstRatedUserId: 'a', secondRatedUserId: 'b',
      rating: 7, socialContext: 'separated-friends'
    })!;
    const later = { ...vote, id: 'z', ownerUserId: 'v2', distanceMetersExact: 75 };
    const earlier = { ...vote, id: 'a', distanceMetersExact: 10 };
    expect(projectPairRateRecords([], [])).toEqual([]);
    expect(projectPairRateRecords([earlier], [])).toMatchObject([{ voteCount: 1, distanceMetersExact: 10 }]);
    for (const votes of [[earlier, later], [later, earlier]]) {
      expect(projectPairRateRecords(votes, [])).toMatchObject([{ voteCount: 2, distanceMetersExact: 75 }]);
    }
  });
});

describe('LocalRatesRepository Met rating lifecycle', () => {
  let db: WorkspaceLocalMemoryDb;
  let repository: LocalRatesRepository;
  let outbox: RateOutboxRepository;
  const append = vi.fn();
  const emptyMet: ActivityRateDTO = {
    id: 'meeting', userId: 'b', mode: 'individual', direction: 'met',
    scoreGiven: 0, scoreReceived: 0, met: true,
    eventName: 'Completed table', happenedAt: '2026-01-01T10:00:00Z'
  };

  beforeEach(async () => {
    append.mockClear();
    TestBed.configureTestingModule({ providers: [
      { provide: WorkspaceHttpMemoryDb, useExisting: WorkspaceLocalMemoryDb },
      { provide: WorkspaceNotificationsRepository, useValue: { append } }
    ] });
    db = TestBed.inject(WorkspaceLocalMemoryDb);
    await db.resetStorage();
    repository = TestBed.inject(LocalRatesRepository);
    outbox = TestBed.inject(RateOutboxRepository);
    const record = BaseUserRatesMapper.toRecord('a', emptyMet);
    db.write(state => ({ ...state,
      [USERS_TABLE_NAME]: { ids: ['a', 'b'], byId: {
        a: { id: 'a', profileStatus: 'public' } as UserDto,
        b: { id: 'b', profileStatus: 'public' } as UserDto
      } },
      [USER_RATES_TABLE_NAME]: { ids: [record.id], byId: { [record.id]: record },
        idsByRelevantUserId: { a: [record.id], b: [record.id] } }
    }));
  });

  afterEach(() => TestBed.resetTestingModule());

  it('reuses the page index until the scope, visibility or saved scores change', async () => {
    expect(repository.peekRateItem(' ', 'meeting')).toBeNull();
    expect(repository.peekRateItem('a', 'meeting')).toMatchObject({ scoreGiven: 0 });
    const read = vi.spyOn(outbox, 'queryPendingUserRateRecords');
    const page = await repository.queryActivityRateItemsPage({
      ownerUserId: 'a', mode: 'single', displayDirection: 'met', limit: 10, sort: 'happenedAt'
    });
    expect(repository.peekRateCounters('a').regular['individual-met']).toBe(1);
    page.items[0].scoreGiven = 10;
    const item = repository.peekRateItem(' a ', 'meeting')!;
    expect(item.scoreGiven).toBe(0);
    item.scoreGiven = 2;
    expect(repository.peekRateItem('a', 'meeting')).toMatchObject({ scoreGiven: 0 });
    expect(repository.peekRateItem('a', 'missing')).toBeNull();
    expect(read).toHaveBeenCalledTimes(1);
    expect(repository.peekRateItem('a', 'meeting', 'campaign')).toBeNull();
    expect(repository.peekRateItem('other', 'meeting')).toBeNull();
    expect(repository.peekRateItem('a', 'meeting')).toMatchObject({ scoreGiven: 0 });
    expect(outbox.peekPendingRate('meeting')).toBeUndefined();
    outbox.enqueueUserRateOutbox(BaseUserRatesMapper.toRecord('a', { ...emptyMet, direction: 'given', scoreGiven: 8 }));
    expect(outbox.peekPendingRate('meeting')?.scoreGiven).toBe(8);
    expect(repository.peekRateCounters('a').regular).toEqual({ 'individual-given': 1 });
    expect(repository.peekRateItem('a', 'meeting')).toMatchObject({ scoreGiven: 8 });
    db.write(state => ({ ...state, users: { ids: [], byId: {} } }));
    expect(repository.peekRateItem('a', 'meeting')).toBeNull();
  });

  function addUsers(...ids: string[]): void {
    db.write(state => ({ ...state, users: {
      ids: [...state.users.ids, ...ids],
      byId: { ...state.users.byId, ...Object.fromEntries(ids.map(id => [id, { id, profileStatus: 'public' } as UserDto])) }
    } }));
  }

  it('combines pending and persisted exclusions by voter and card mode without duplicates', () => {
    addUsers('c', 'd', 'x');
    const pair = (raterUserId: string, firstRatedUserId: string) => BaseUserRatesMapper.toRecord({
      kind: 'game-card-pair', raterUserId, firstRatedUserId, secondRatedUserId: 'b', rating: 7
    })!;
    const saved = pair('x', 'a');
    repository.upsertGameCardRatings([saved]);
    for (const vote of [saved, pair('x', 'c'), pair('a', 'd')]) outbox.enqueueUserRateOutbox(vote);
    outbox.enqueueUserRateOutbox(BaseUserRatesMapper.toRecord({
      kind: 'game-card', raterUserId: 'x', ratedUserId: 'd', rating: 6
    })!);
    expect(repository.queryRatedGameCardUserIds(' x ')).toEqual(['d']);
    expect(repository.queryRatedGameCardUserIds('x', 'outside-network').sort()).toEqual(['a', 'b', 'c']);
    expect(repository.queryRatedGameCardPairKeys(' x ').sort()).toEqual(['a:b', 'b:c']);
    expect(repository.queryRatedGameCardUserIds('a')).toEqual(['b']);
    expect(repository.queryRatedGameCardPairKeys('b')).toEqual([]);
  });

  it('looks up only relevant votes and participant profiles for a viewer', async () => {
    addUsers('other', 'third');
    const unrelated = BaseUserRatesMapper.toRecord('other', { ...emptyMet, id: 'other-meeting', userId: 'third' });
    repository.upsertGameCardRatings([unrelated]);
    const state = db.read();
    const unrelatedUser = vi.fn(() => ({ id: 'other' }));
    const unrelatedVote = vi.fn(() => unrelated);
    Object.defineProperty(state.users.byId, 'other', { configurable: true, get: unrelatedUser });
    Object.defineProperty(state[USER_RATES_TABLE_NAME].byId, unrelated.id, { configurable: true, get: unrelatedVote });
    expect(repository.queryRatedGameCardUserIds('a')).toEqual(['b']);
    expect(repository.queryRatedGameCardPairKeys('a')).toEqual([]);
    expect(repository.queryRatedGameCardUserIds('missing')).toEqual([]);
    expect(repository.queryRatedGameCardPairKeys('missing')).toEqual([]);
    expect(await repository.queryActivityRateItemsPage({
      ownerUserId: 'a', mode: 'single', displayDirection: 'met', sort: 'happenedAt'
    })).toMatchObject({ items: [{ userId: 'b' }], total: 1 });
    expect(unrelatedUser).not.toHaveBeenCalled();
    expect(unrelatedVote).not.toHaveBeenCalled();
  });

  it('updates pair visibility for changed memberships without rereading them per card', async () => {
    addUsers('x', 'y');
    const vote = (raterUserId: string) => BaseUserRatesMapper.toRecord({
      kind: 'game-card-pair', raterUserId, firstRatedUserId: 'a', secondRatedUserId: 'b', rating: 7
    })!;
    const page = (ownerUserId: string) => repository.queryActivityRateItemsPage({
      ownerUserId, mode: 'pair', displayDirection: 'given', sort: 'happenedAt', socialBadgeEnabled: true
    });
    const setMembership = (status: string) => db.write(state => {
      const byId = Object.fromEntries(['x', 'a', 'b'].map(userId => [userId, {
        id: userId, ownerType: 'event', ownerId: 'one', userId, status: userId === 'b' ? status : 'accepted'
      }]));
      const restored = db['restoreStoredState']({ [ACTIVITY_MEMBERS_TABLE_NAME]: { ids: Object.keys(byId), byId } });
      return { ...state, [ACTIVITY_MEMBERS_TABLE_NAME]: restored[ACTIVITY_MEMBERS_TABLE_NAME] };
    });
    repository.upsertGameCardRatings([vote('x'), vote('y')]);
    setMembership('pending');
    expect((await page('x')).items).toEqual([]);
    setMembership('accepted');
    const members = db.read()[ACTIVITY_MEMBERS_TABLE_NAME];
    const original = members.byId['a'];
    const read = vi.fn(() => original);
    Object.defineProperty(members.byId, 'a', { configurable: true, get: read });
    expect((await page('x')).items).toMatchObject([{
      userId: 'a', secondaryUserId: 'b', socialContext: 'separated-friends', bridgeCount: 2
    }]);
    expect((await page('y')).items).toEqual([]);
    expect(read).not.toHaveBeenCalled();
    setMembership('removed');
    expect((await page('x')).items).toEqual([]);
  });

  it('returns empty results for a blank viewer even with a populated index', async () => {
    expect(repository.queryRatedGameCardUserIds(' ')).toEqual([]);
    expect(repository.queryRatedGameCardPairKeys(' ')).toEqual([]);
    expect(repository.queryUserRatesByUserId(' ')).toEqual([]);
    expect(await repository.queryRateItemsByUserId(' ')).toEqual([]);
    expect(await repository.queryActivityRateItemsPage({
      ownerUserId: ' ', mode: 'single', displayDirection: 'met', sort: 'happenedAt'
    })).toEqual({ items: [], total: 0, nextCursor: null });
  });

  it('pages distinct meetings in both time orders with plain and JSON cursors and inclusive boundaries', async () => {
    addUsers('c', 'd');
    const middle = '2026-01-02T10:00:00Z';
    repository.projectMetTables([{ memberUserIds: ['a', 'a'] }], 'Solo', middle);
    repository.projectMetTables([{ memberUserIds: ['c', 'a', 'c'] }, { memberUserIds: ['a', 'c'] }], 'Second', middle);
    repository.projectMetTables([{ memberUserIds: ['a', 'd'] }], 'Third', '2026-01-03T10:00:00Z');
    const query = { ownerUserId: ' a ', mode: 'single', displayDirection: 'met', sort: 'happenedAt' } as const;
    const first = await repository.queryActivityRateItemsPage({ ...query, limit: 1 });
    expect(repository.queryMetRateItems(' a ').map(item => item.userId).sort()).toEqual(['b', 'c', 'd']);
    expect(first).toMatchObject({ total: 3, items: [{ userId: 'd' }], nextCursor: 'met:a:d' });
    for (const cursor of [first.nextCursor, JSON.stringify({ id: first.nextCursor })]) {
      const page = await repository.queryActivityRateItemsPage({ ...query, cursor });
      expect(page).toMatchObject({ total: 3, items: [{ userId: 'c' }, { userId: 'b' }], nextCursor: null });
    }
    const past = await repository.queryActivityRateItemsPage({ ...query, secondaryFilter: 'past', cursor: '{}' });
    expect(past.items.map(row => row.userId)).toEqual(['b', 'c', 'd']);
    const range = await repository.queryActivityRateItemsPage({ ...query, rangeStartIso: middle, rangeEndIso: middle });
    expect(range).toMatchObject({ total: 1, items: [{ userId: 'c', eventName: 'Second' }] });
    const rows = repository.queryUserRatesByUserId(' c ');
    expect(rows).toHaveLength(1);
    rows[0].eventName = 'Edited';
    expect(item('c').eventName).toBe('Second');
  });

  it('acknowledges saved edits, keeps rejected votes for retry and only notifies on score changes', async () => {
    const vote = BaseUserRatesMapper.toRecord({ kind: 'activity-rate', ownerUserId: 'a', item: emptyMet,
      rating: 7, direction: 'given' })!;
    await repository.flushPendingUserRatesOutboxBatch();
    expect(append).not.toHaveBeenCalled();
    outbox.enqueueUserRateOutbox(vote);
    outbox.enqueueUserRateOutbox({ ...vote, id: 'invalid', ownerUserId: ' ' });
    await repository.flushPendingUserRatesOutboxBatch();
    expect(item('b')).toMatchObject({ scoreReceived: 7 });
    expect(outbox.queryPendingUserRatesOutbox()).toMatchObject([
      { rateId: 'invalid', retryCount: 1, lastError: 'Invalid demo rate payload' }
    ]);
    expect(append).toHaveBeenCalledExactlyOnceWith([expect.objectContaining({
      kind: 'user-rated', recipientUserId: 'b', senderUserId: 'a', actionPath: '/game?ratings=1'
    })]);
    outbox.enqueueUserRateOutbox(vote);
    await repository.flushPendingUserRatesOutboxBatch();
    expect(append).toHaveBeenCalledOnce();
    outbox.enqueueUserRateOutbox({ ...vote, scoreGiven: 9, rate: 9 });
    await repository.flushPendingUserRatesOutboxBatch();
    expect(append).toHaveBeenCalledTimes(2);
    expect(item('b').scoreReceived).toBe(9);
  });

  function item(user: string): ActivityRateDTO {
    const items = repository.peekRateItemsByUserId(user);
    expect(items).toHaveLength(1);
    return items[0];
  }

  function rate(user: string, current: ActivityRateDTO, score: number): void {
    const direction = current.scoreReceived > 0 ? 'met' : 'given';
    const record = BaseUserRatesMapper.toRecord({ kind: 'activity-rate', ownerUserId: user,
      item: current, rating: score, direction });
    expect(record).not.toBeNull();
    repository.upsertGameCardRatings([record!]);
  }

  it('rejects a new Game vote with Game off but allows rating an existing meeting', () => {
    db.write(state => {
      const table = state[USERS_TABLE_NAME];
      const b = { ...table.byId['b'], gameSettings: { enabled: false, newContacts: false, met: false, excludeAfterSecondMeeting: false } };
      return { ...state, [USERS_TABLE_NAME]: { ...table, byId: { ...table.byId, b } } };
    });
    const pair = BaseUserRatesMapper.toRecord({
      kind: 'game-card-pair', raterUserId: 'v1', firstRatedUserId: 'a', secondRatedUserId: 'b',
      rating: 7, socialContext: 'separated-friends'
    })!;
    expect(repository.upsertGameCardRatings([pair])).toEqual([]);
    rate('a', item('a'), 7);
    expect(item('a').scoreGiven).toBe(7);
  });

  function storeRatings(...records: UserRateRecord[]): void {
    db.write(state => ({ ...state, [USER_RATES_TABLE_NAME]: {
      ids: records.map(row => row.id), byId: Object.fromEntries(records.map(row => [row.id, row])),
      idsByRelevantUserId: {}
    } }));
  }

  it('keeps campaign votes separate from completed meetings and normalizes table participants', () => {
    const campaign = BaseUserRatesMapper.toRecord({ kind: 'game-card', raterUserId: 'b', ratedUserId: 'a',
      rating: 7, campaignId: 'work' })!;
    const reverse = BaseUserRatesMapper.toRecord({ kind: 'game-card', raterUserId: 'c', ratedUserId: 'a', rating: 8 })!;
    const other = BaseUserRatesMapper.toRecord({ kind: 'game-card', raterUserId: 'a', ratedUserId: 'z', rating: 6 })!;
    storeRatings(campaign, reverse, other);
    const tables = [{ memberUserIds: ['a', ' a ', '', ' b', 'c'] }, { memberUserIds: ['b','a'] }];
    repository.projectMetTables(tables, 'Round', '2026-03-01T10:00:00Z');
    repository.projectMetTables(tables, 'Next', '2026-03-01T11:00:00Z');
    const { ids, byId } = db.read()[USER_RATES_TABLE_NAME];
    expect(ids).toEqual([campaign.id, reverse.id, other.id, 'met:a:b', 'met:b:c']);
    expect(byId[campaign.id].met).not.toBe(true);
    expect(byId[other.id].met).not.toBe(true);
    expect(byId[reverse.id]).toMatchObject({ eventName: 'Next', met: true, scoreGiven: 8, displayDirection: 'given' });
    expect(byId['met:a:b']).toMatchObject({ eventName: 'Next', scoreGiven: 0, scoreReceived: 0, met: true });
  });

  it('separates meetings when profile IDs contain delimiters', () => {
    repository.projectMetTables([{ memberUserIds: ['x:y', 'z'] }, { memberUserIds: ['x', 'y:z'] }],
      'Groups', '2026-02-01');
    expect(repository.queryUserRatesByUserId('x:y')).toMatchObject([{ toUserId: 'z' }]);
    expect(repository.queryUserRatesByUserId('x')).toMatchObject([{ toUserId: 'y:z' }]);
    expect(repository.queryUserRatesByUserId('unknown')).toEqual([]);
  });

  it('reconstructs both orientations of old scalar scores without inventing a vote for the peer', () => {
    const base = { mode: 'single', ownerUserId: 'a', id: 'legacy', fromUserId: 'a', toUserId: 'b',
      rate: 6, createdAtIso: '2026-01-01', updatedAtIso: '2026-01-02' } as const;
    storeRatings(base);
    expect(item('a')).toMatchObject({ scoreGiven: 6, scoreReceived: 0, direction: 'given', eventName: 'Rate' });
    expect(item('b')).toMatchObject({ scoreGiven: 0, scoreReceived: 6, direction: 'received' });
    storeRatings({ ...base, fromUserId: 'b', toUserId: 'a' });
    expect(item('a')).toMatchObject({ scoreGiven: 0, scoreReceived: 6, direction: 'received', userId: 'b' });
    expect(item('b')).toMatchObject({ scoreGiven: 6, scoreReceived: 0, direction: 'given', userId: 'a' });
    storeRatings({ ...base, rate: 0 });
    expect(repository.peekRateItemsByUserId('a')).toEqual([]);
    expect(repository.peekRateItemsByUserId('b')).toEqual([]);
    expect(repository.peekRateItemsByUserId('missing')).toEqual([]);
    storeRatings({ ...base, rate: 0, met: true, happenedAtIso: '2999-01-01' });
    expect(repository.peekRateItemsByUserId('a')).toEqual([]);
    expect(repository.peekRateItemsByUserId('b')).toEqual([]);
    storeRatings({ ...base, rate: 0, met: true });
    expect(item('b')).toMatchObject({ direction: 'met', eventName: 'Met', happenedAt: base.updatedAtIso });
  });

  it('ignores malformed and unrelated rows, including pending ratings from a different voter', () => {
    const base = BaseUserRatesMapper.toRecord('a', emptyMet);
    storeRatings({ ...base, fromUserId: '' }, { ...base, id: 'empty', toUserId: '' },
      { ...base, id: 'same', fromUserId: 'b' }, { ...base, id: 'no-owner', ownerUserId: undefined },
      { ...base, id: 'missing-pair', mode: 'pair', fromUserId: '' },
      { ...base, id: 'empty-pair', mode: 'pair', toUserId: '' },
      { ...base, id: 'self-pair', mode: 'pair', fromUserId: 'b' });
    outbox.enqueueUserRateOutbox({ ...base, id: 'else', fromUserId: 'x', ownerUserId: 'x', toUserId: 'y' });
    expect(repository.peekRateItemsByUserId('a')).toEqual([]);
    expect(repository.peekRateItemsByUserId('b')).toEqual([]);
    expect(repository.queryRatedGameCardUserIds('a', 'outside-network')).toEqual([]);
    expect(repository.upsertGameCardRatings([{ ...base, aggregated: true }, { ...base, displayDirection: undefined },
      { ...base, mode: 'pair', fromUserId: 'b' }])).toEqual([]);
  });

  it('reads legacy pair rows and hides suggestions already rated by the viewer', () => {
    addUsers('c');
    const vote = BaseUserRatesMapper.toRecord({ kind: 'game-card-pair', raterUserId: 'c',
      firstRatedUserId: 'a', secondRatedUserId: 'b', rating: 7 })!;
    const legacy = { ...vote, displayId: undefined, eventName: '', happenedAtIso: undefined, distanceMetersExact: undefined };
    const pending = vi.spyOn(outbox, 'queryPendingUserRateRecords').mockReturnValue([legacy]);
    expect(repository.peekRateItemsByUserId('c')).toMatchObject([{
      id: vote.id, distanceMetersExact: 0, happenedAt: vote.updatedAtIso, eventName: 'Pair rate'
    }]);
    const average = { ...legacy, aggregated: true, ownerUserId: undefined, scoreReceived: undefined };
    pending.mockReturnValue([average]);
    expect(repository.peekRateItemsByUserId('a')).toContainEqual(expect.objectContaining({
      scoreReceived: 7, id: 'pair-received:a:b', happenedAt: vote.createdAtIso
    }));
    expect(repository.peekRateItemsByUserId('c')).toEqual([]);
    pending.mockReturnValue([{ ...average, ratedUserIds: ['a'] }]);
    expect(repository.peekRateItemsByUserId('a')).toMatchObject([{ id: 'meeting' }]);
  });

  it('keeps a blocked intermediary out of both the submitted vote and the viewer list', () => {
    addUsers('c');
    const vote = BaseUserRatesMapper.toRecord({ kind: 'game-card', raterUserId: 'a', ratedUserId: 'b',
      rating: 7, socialContext: 'friends-in-common', bridgeUserId: 'c' })!;
    expect(repository.upsertGameCardRatings([vote])).toEqual([vote.id]);
    for (const blocked of ['b', 'a']) {
      db.write(state => ({ ...state, users: { ...state.users, byId: { ...state.users.byId,
        c: { ...state.users.byId['c'], blockedUserIds: [blocked] }
      } } }));
      expect(repository.upsertGameCardRatings([vote])).toEqual([]);
      expect(repository.peekRateItemsByUserId('a').map(row => row.id)).toEqual(['meeting']);
    }
  });

  it('keeps ratings in the appropriate workspace domain and restores missing display metadata', () => {
    const vote = BaseUserRatesMapper.toRecord({ kind: 'game-card', raterUserId: 'a', ratedUserId: 'b', rating: 9 })!;
    expect(repository.upsertGameCardRatings([{ ...vote, scoreGiven: undefined, displayId: undefined,
      createdAtIso: '', updatedAtIso: '' }])).toEqual([vote.id]);
    const stored = db.read()[USER_RATES_TABLE_NAME].byId[vote.id];
    expect(stored).toMatchObject({ displayId: vote.id, createdAtIso: vote.happenedAtIso, updatedAtIso: vote.happenedAtIso });
    expect(repository.upsertGameCardRatings([{ ...vote, scoreGiven: undefined, rate: NaN }])).toEqual([]);
    for (const [groupType, domain, memberMatching] of [['work', 'work', false], ['community', 'service-interest', false], ['community', 'dating', true]]) {
      const group = db['restoreStoredState']({ communityGroups: { ids: ['g'], byId: { g: { id: 'g', groupType, policy: { memberMatching } } } } });
      db.write(state => ({ ...state, communityGroups: group.communityGroups, users: { ...state.users, byId: {
        ...state.users.byId, a: { ...state.users.byId['a'], workspaceGroupId: 'g' }
      } } }));
      expect(repository.peekRateItemsByUserId('a').map(row => row.ratingDomain)).toEqual([domain, domain]);
    }
  });

  it('returns only records belonging to the viewer when the index has stale entries', () => {
    const pair = BaseUserRatesMapper.toRecord({ kind: 'game-card-pair', raterUserId: 'v',
      firstRatedUserId: 'a', secondRatedUserId: 'b', rating: 7 })!;
    const foreign = BaseUserRatesMapper.toRecord('x', { ...emptyMet, id: 'foreign', userId: 'y' });
    storeRatings(pair, foreign);
    const table = db.read()[USER_RATES_TABLE_NAME];
    table.idsByRelevantUserId['v'].push('gone', foreign.id);
    expect(repository.queryRatedGameCardPairKeys('v')).toEqual(['a:b']);
    expect(repository.queryUserRatesByUserId('v').map(row => row.id)).toEqual([pair.id]);
    expect(repository.peekRateItemsByUserId('v').map(row => row.id)).toEqual([pair.id]);
  });

  it('displays the campaign summary from the second participant’s perspective', () => {
    const vote = BaseUserRatesMapper.toRecord({ kind: 'game-card', raterUserId: 'a', ratedUserId: 'b',
      rating: 8, campaignId: 'one' })!;
    storeRatings(vote);
    expect(repository.peekRateItemsByUserId('b')).toMatchObject([{
      userId: 'a', direction: 'received', ratingDomain: 'campaign', scoreReceived: 8
    }]);
  });

  it('keeps meeting evidence visible without reconstructing current event membership', () => {
    expect(item('a').direction).toBe('met');
    expect(item('b').direction).toBe('met');
    expect(item('a').id).toBe(item('b').id);
  });

  it('adds completed-table evidence to an existing mutual rating without replacing either score', () => {
    const record = BaseUserRatesMapper.toRecord('a', { ...emptyMet, direction: 'mutual', met: false,
      scoreGiven: 7, scoreReceived: 9 });
    db.write(state => ({ ...state, userRates: { ...state.userRates, byId: { [record.id]: record } } }));
    expect(item('a').direction).toBe('mutual');
    repository.projectMetTables([{ memberUserIds: ['a', 'b'] }], 'Finished event', '2026-01-02T10:00:00Z');
    expect(item('a')).toMatchObject({ met: true, direction: 'met', scoreGiven: 7, scoreReceived: 9 });
    expect(item('b')).toMatchObject({ met: true, direction: 'met', scoreGiven: 9, scoreReceived: 7 });
    expect(db.read().userRates.ids).toEqual(['meeting']);
  });

  it('moves both viewers through Met, Given/Received, Met with one stored record', async () => {
    const staleFirstView = item('a');
    rate('b', item('b'), 8);
    expect(item('b')).toMatchObject({ direction: 'given', scoreGiven: 8, scoreReceived: 0 });
    expect(item('a')).toMatchObject({ direction: 'received', scoreGiven: 0, scoreReceived: 8 });
    rate('a', item('a'), 7);
    expect(item('a')).toMatchObject({ direction: 'met', scoreGiven: 7, scoreReceived: 8 });
    expect(item('b')).toMatchObject({ direction: 'met', scoreGiven: 8, scoreReceived: 7 });
    // A delayed edit must not erase the other participant's persisted rating.
    rate('a', staleFirstView, 9);
    expect(item('a')).toMatchObject({ direction: 'met', scoreGiven: 9, scoreReceived: 8 });
    expect(item('b')).toMatchObject({ direction: 'met', scoreGiven: 8, scoreReceived: 9 });
    expect(db.read()[USER_RATES_TABLE_NAME].ids).toEqual(['meeting']);
    for (const user of ['a', 'b']) {
      for (const direction of ['met', 'given', 'received', 'mutual'] as const) {
        const page = await repository.queryActivityRateItemsPage({ ownerUserId: user,
          mode: 'single', displayDirection: direction, sort: 'happenedAt', limit: 10 });
        expect(page.total).toBe(direction === 'met' ? 1 : 0);
      }
    }
  });

  it('hides blocked Suggestions in both directions without losing stored ratings', async () => {
    const users = ['a', 'b', 'x'];
    db.write(state => ({ ...state,
      users: { ids: users, byId: Object.fromEntries(users.map(id => [id, { id, profileStatus: 'public' } as UserDto])) },
      userRates: { ids: [], byId: {}, idsByRelevantUserId: {} }
    }));
    const vote = BaseUserRatesMapper.toRecord({ kind: 'game-card-pair', raterUserId: 'x',
      firstRatedUserId: 'a', secondRatedUserId: 'b', rating: 7, socialContext: 'separated-friends' })!;
    repository.upsertGameCardRatings([vote]);
    const savedVote = db.read().userRates.byId[vote.id];
    for (const blocked of [true, false]) {
      db.write(state => ({ ...state, users: { ...state.users, byId: { ...state.users.byId,
        a: { ...state.users.byId['a'], blockedUserIds: blocked ? ['x'] : [] }
      } } }));
      for (const [ownerUserId, displayDirection] of [['x', 'given'], ['a', 'received']] as const) {
        const page = await repository.queryActivityRateItemsPage({ ownerUserId, displayDirection,
          mode: 'pair', sort: 'happenedAt', socialBadgeEnabled: true, limit: 1 });
        expect(page.total).toBe(blocked ? 0 : 1);
      }
      if (blocked) expect(repository.upsertGameCardRatings([vote])).toEqual([]);
      expect(db.read().userRates.byId[vote.id]).toEqual(savedVote);
      expect(db.read().userRates.byId['pair-average:a:b']).toMatchObject({ voteCount: 1, scoreReceived: 7 });
    }
  });

  it('projects individual pair votes at write time, and hides the suggestion only for the responding viewer', async () => {
    const users = ['a', 'b', 'x', 'y', 'z'];
    db.write(state => ({ ...state,
      users: { ids: users, byId: Object.fromEntries(users.map(id => [id, { id, profileStatus: 'public' } as UserDto])) },
      userRates: { ids: [], byId: {}, idsByRelevantUserId: {} }
    }));
    const vote = (voter: string, average: number, detailed = true) => BaseUserRatesMapper.toRecord({
      kind: 'game-card-pair', raterUserId: voter, firstRatedUserId: 'b', secondRatedUserId: 'a',
      rating: average, socialContext: 'separated-friends',
      ratingSnapshot: detailed ? { version: 1, profileType: 'dating-pair', average,
        criteria: { chemistry: average - 2, interests: average + 2, values: average, compatibility: average } } : undefined
    })!;
    repository.upsertGameCardRatings([vote('x', 6), vote('y', 8)]);
    const before = item('a');
    const storage = db as unknown as {
      openIndexedDb(): Promise<IDBDatabase>;
    };
    const put = vi.fn();
    vi.spyOn(storage, 'openIndexedDb').mockResolvedValue({
      close: vi.fn(),
      transaction: () => {
        const tx = { objectStore: () => ({ put, delete: vi.fn() }), oncomplete: () => {} };
        queueMicrotask(() => tx.oncomplete());
        return tx;
      }
    } as unknown as IDBDatabase);
    await db.flushToIndexedDb();
    const writes = put.mock.calls.filter(([, key]) => key === USER_RATES_TABLE_NAME);
    expect(writes).toHaveLength(1);
    expect(writes[0][0]).toMatchObject({ byId: {
      'game-card-pair:x:a:b': { scoreGiven: 6 },
      'game-card-pair:y:a:b': { scoreGiven: 8 },
      'pair-average:a:b': { aggregated: true, scoreReceived: 7, voteCount: 2, ratedUserIds: [] }
    } });
    vi.restoreAllMocks();
    expect(before).toMatchObject({ userId: 'b', scoreReceived: 7, bridgeCount: 2, bridgeUserId: 'x',
      ratingSnapshot: { criteria: { chemistry: 5, interests: 9, values: 7, compatibility: 7 } } });
    repository.upsertGameCardRatings([vote('z', 10, false)]);
    expect(item('a')).toMatchObject({ id: before.id, scoreReceived: 8, ratingSnapshot: before.ratingSnapshot });
    repository.upsertGameCardRatings([vote('x', 3), vote('x', 3)]);
    expect(item('a')).toMatchObject({ scoreReceived: 7, ratingSnapshot: { average: 5.5 } });
    const suggestion = item('a');
    const reply = BaseUserRatesMapper.toRecord({ kind: 'activity-rate', ownerUserId: 'a', item: suggestion,
      rating: 8, ratingSnapshot: vote('x', 8).ratingSnapshot, direction: 'given' })!;
    expect(reply.id).toBe('game-card:a:b');
    expect(repository.peekRateItem('a', suggestion.id, null, 'b')).toMatchObject({ scoreReceived: 7 });
    repository.upsertGameCardRatings([reply]);
    expect(repository.peekRateItem('a', suggestion.id, null, 'b')).toMatchObject({ id: reply.id, scoreGiven: 8 });
    const stored = JSON.parse(JSON.stringify(db.read().userRates));
    expect(stored.ids).toHaveLength(5);
    expect(stored.byId['pair-average:a:b']).toMatchObject({ aggregated: true, ratedUserIds: ['a'], scoreReceived: 7 });
    expect(BaseUserRatesMapper.toSyncPayload(stored.byId['pair-average:a:b'])).toBeNull();
    await db.resetStoragePreservingTables(['users']);
    db.write(state => ({ ...state, userRates: stored }));
    expect(item('a')).toMatchObject({ mode: 'individual', direction: 'given', scoreGiven: 8, scoreReceived: 0,
      socialContext: 'friends-in-common', bridgeCount: 3, ratingDomain: 'dating-pair', ratingSnapshot: reply.ratingSnapshot });
    expect(repository.peekRateItemsByUserId('b')).toContainEqual(expect.objectContaining({ mode: 'pair', scoreReceived: 7 }));
    expect(item('x')).toMatchObject({ mode: 'pair', direction: 'given', scoreGiven: 3 });
  });

  it('remembers a single vote made before the first recommendation, also after further votes', () => {
    const users = ['a', 'b', 'x', 'y'];
    db.write(state => ({ ...state,
      users: { ids: users, byId: Object.fromEntries(users.map(id => [id, { id, profileStatus: 'public' } as UserDto])) },
      userRates: { ids: [], byId: {}, idsByRelevantUserId: {} }
    }));
    const given = BaseUserRatesMapper.toRecord({ kind: 'game-card', raterUserId: 'a', ratedUserId: 'b', rating: 5 })!;
    repository.upsertGameCardRatings([given]);
    for (const voter of ['x', 'y']) {
      const pair = BaseUserRatesMapper.toRecord({ kind: 'game-card-pair', raterUserId: voter,
        firstRatedUserId: 'a', secondRatedUserId: 'b', rating: 8 })!;
      repository.upsertGameCardRatings([pair]);
      expect(item('a')).toMatchObject({ mode: 'individual', direction: 'given', scoreGiven: 5 });
      expect(db.read().userRates.byId['pair-average:a:b'].ratedUserIds).toEqual(['a']);
      expect(repository.peekRateItemsByUserId('b')).toContainEqual(expect.objectContaining({ mode: 'pair', scoreReceived: 8 }));
    }
  });
});
