import { vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import { RateOutboxRepository } from '../../../../base/repositories/affinity/rate-outbox.repository';
import { BaseUserRatesMapper } from '../../../../base/mappers/affinity/rate.mapper';
import type { ActivityRateDTO } from '../../../../contracts/common/activity.interface';
import type { UserDto } from '../../../../contracts/accounts/workspace-user.interface';
import { USER_RATES_TABLE_NAME } from '../../entity/affinity/rate.entity';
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
  const emptyMet: ActivityRateDTO = {
    id: 'meeting', userId: 'b', mode: 'individual', direction: 'met',
    scoreGiven: 0, scoreReceived: 0, met: true,
    eventName: 'Completed table', happenedAt: '2026-01-01T10:00:00Z'
  };

  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: [
      { provide: RateOutboxRepository, useValue: { queryPendingUserRateRecords: () => [] } }
    ] });
    db = TestBed.inject(WorkspaceLocalMemoryDb);
    await db.resetStorage();
    repository = TestBed.inject(LocalRatesRepository);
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

  function item(user: string): ActivityRateDTO {
    const items = repository.queryActivityRateItemsByUserId(user);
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
      putIndexedDbEntry(db: IDBDatabase, key: string, value: unknown): Promise<void>;
      deleteIndexedDbEntry(db: IDBDatabase, key: string): Promise<void>;
    };
    vi.spyOn(storage, 'openIndexedDb').mockResolvedValue({} as IDBDatabase);
    const put = vi.spyOn(storage, 'putIndexedDbEntry').mockResolvedValue();
    vi.spyOn(storage, 'deleteIndexedDbEntry').mockResolvedValue();
    await db.flushToIndexedDb();
    const writes = put.mock.calls.filter(([, key]) => key === USER_RATES_TABLE_NAME);
    expect(writes).toHaveLength(1);
    expect(writes[0][2]).toMatchObject({ byId: {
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
    repository.upsertGameCardRatings([reply]);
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
