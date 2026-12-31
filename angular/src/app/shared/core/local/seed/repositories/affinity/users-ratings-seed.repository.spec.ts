import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import { USER_RATES_TABLE_NAME, type UserRateRecord } from '../../../source/entity/affinity/rate.entity';
import type { WorkspaceUserRecord } from '../../../source/entity/accounts/workspace-user.entity';
import { SeedUserRatesBuilder } from '../../builders';
import { SeedUsersRatingsRepository } from './users-ratings-seed.repository';

describe('rating seed limits and existing records', () => {
  let db: WorkspaceLocalMemoryDb;
  let seed: SeedUsersRatingsRepository;
  const profile = (id: string) => ({ id, profileStatus: 'public' } as WorkspaceUserRecord);
  const existing = (id: string, fromUserId: string, toUserId: string, ownerUserId?: string): UserRateRecord => ({
    id, fromUserId, toUserId, ownerUserId, mode: 'single', rate: 7,
    createdAtIso: '2026-03-01', updatedAtIso: '2026-03-01'
  });
  const put = (rows: UserRateRecord[]) => db.write(state => ({ ...state,
    [USER_RATES_TABLE_NAME]: { ids: rows.map(row => row.id), byId: Object.fromEntries(rows.map(row => [row.id, row])),
      idsByRelevantUserId: {} }
  }));

  beforeEach(async () => {
    TestBed.configureTestingModule({});
    db = TestBed.inject(WorkspaceLocalMemoryDb);
    await db.resetStorage();
    seed = TestBed.inject(SeedUsersRatingsRepository);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('creates defaults only once when user storage is empty', () => {
    seed.seedDefaults();
    const first = db.read()[USER_RATES_TABLE_NAME];
    expect(first.ids.length).toBeGreaterThan(0);
    seed.seedDefaults([profile('new')]);
    expect(db.read()[USER_RATES_TABLE_NAME]).toBe(first);
  });

  it('seeds only stored eligible accounts and ignores duplicate and missing entries', () => {
    db.write(state => ({ ...state, users: { ids: ['a','b','missing','hidden'], byId: {
      a: profile('a'), b: profile('b'), hidden: { ...profile('hidden'), profileStatus: 'blocked' }
    } } }));
    seed.seedDefaults([]);
    const rows = Object.values(db.read()[USER_RATES_TABLE_NAME].byId);
    expect(new Set(rows.map(row => row.ownerUserId))).toEqual(new Set(['a','b']));
  });

  it('counts unique peers in both directions and pairs before selecting a cohort', () => {
    const rows = [existing('incoming', '1', 'a', 'a'), existing('outgoing', 'a', '2', 'a'),
      existing('foreign', '1', '2', 'else'), existing('legacy', 'a', '1'), existing('stale', '1', '2', 'a'),
      { ...existing('pair', '3', '4', 'a'), mode: 'pair' as const, scoreGiven: 7 },
      ...['5','6','7','8'].map(id => existing(id, 'a', id, 'a'))];
    put(rows);
    const write = vi.spyOn(db, 'write');
    seed.seedDefaults([profile('a'), profile('a'), profile(' ')]);
    expect(write).not.toHaveBeenCalled();
  });

  it.each([999, 1000])('never writes a partial cohort when %i slots are occupied', count => {
    put(Array.from({ length: count }, (_, i) => existing(String(i), 'x', 'y', 'x')));
    const write = vi.spyOn(db, 'write');
    seed.seedDefaults([profile('a'), profile('b')]);
    expect(write).not.toHaveBeenCalled();
  });

  it('preserves a stored rating if demo generation repeats its ID', () => {
    put([existing('kept', 'x', 'y', 'x')]);
    vi.spyOn(SeedUserRatesBuilder, 'toSeedRecord').mockReturnValueOnce(existing('kept', 'a', 'b', 'a'));
    seed.seedDefaults([profile('a'), profile('b')]);
    const table = db.read()[USER_RATES_TABLE_NAME];
    expect(table.byId['kept'].ownerUserId).toBe('x');
    expect(table.ids.filter(id => id === 'kept')).toHaveLength(1);
  });

  it('does not write empty batches for a single visible user', () => {
    const write = vi.spyOn(db, 'write');
    seed.seedDefaults([profile('a')]);
    expect(write).not.toHaveBeenCalled();
  });
});
