import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppUtils } from '@fssrepository/myscoutee-base/app/shared/core/base/app-utils';
import { SeedUserRatesBuilder as builder } from './user-rates-seed.builder';

describe('demo rating selection', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('keeps the original order of users, selects an opposite-gender partner and records both views', () => {
    const users = ['v','f','e','d','c','b','a'].map(id => ({
      id, gender: id === 'd' ? 'man' as const : 'woman' as const
    }));
    const rows = builder.buildGeneratedRateItemsForUser(users, 'v');
    expect(rows.slice(0, 6).map(row => row.userId)).toEqual(['a','b','c','d','e','f']);
    expect(rows[4]).toMatchObject({ mode: 'pair', direction: 'given', userId: 'e', secondaryUserId: 'd' });
    expect(rows[5]).toMatchObject({ mode: 'pair', direction: 'received', secondaryUserId: 'v' });
    expect(rows[6]).toMatchObject({ socialContext: 'friends-in-common', eventName: 'Single given 702' });
    expect(rows[7]).toMatchObject({ direction: 'met', met: true, scoreGiven: 0, scoreReceived: 0 });
    expect(users.map(row => row.id)).toEqual(['v','f','e','d','c','b','a']);
    const records = builder.buildActivityRateSeedRecords(users);
    expect(records).toHaveLength(users.length * rows.length);
    expect(records[1].ratingSnapshots?.['b']?.average).toBe(rows[1].scoreReceived);
    expect(records[2].ratingSnapshots?.['v']?.average).toBe(rows[2].scoreGiven);
    expect(records[3].ratingSnapshots).toBeUndefined();
    expect(records[4].ratingSnapshots?.['v']?.profileType).toBe('dating-pair');
  });

  it('falls back to the remaining candidates in a single-gender or unspecified cohort', () => {
    const users = ['a','b','c','d','e'].map(id => ({ id }));
    for (const gender of [undefined, 'man'] as const) {
      const row = builder.buildGeneratedRateItemsForUser(users.map(user => ({ ...user, gender })), 'v')[4];
      expect(row).toMatchObject({ userId: 'e', secondaryUserId: 'b' });
    }
  });

  it('breaks equal seeds by ID for sampled users, additional targets and social bridges', () => {
    vi.spyOn(AppUtils, 'hashText').mockReturnValue(0);
    const users = ['d', 'c', 'b', 'a'].map(id => ({ id }));
    const rows = builder.buildGeneratedRateItemsForUser(users, 'v', { userCoverageRatio: 0.5, extraSingleGivenCount: 1 });
    expect(rows.map(row => row.userId)).toEqual(['a', 'b', 'c', 'd', 'c']);
    expect(rows[3].bridgeUserId).toBe('a');
  });

  it('handles a lone user, zero coverage, reproducible sampling and the random ID fallback', () => {
    const users = ['a','b','c','d','e','f','g','h'].map(id => ({ id }));
    expect(builder.buildGeneratedRateItemsForUser([{ id: 'a' }], 'a', { extraSingleGivenCount: 1 })).toEqual([]);
    const random = globalThis.crypto.getRandomValues.bind(globalThis.crypto);
    vi.stubGlobal('crypto', { getRandomValues: random });
    const social = builder.buildGeneratedRateItemsForUser(users, 'a', { userCoverageRatio: 0 });
    expect(social.map(row => row.direction)).toEqual(['given','met']);
    expect(social[0].id).toMatch(/^rate-/);
    const sample = (input: typeof users) => builder.buildGeneratedRateItemsForUser(input, 'a', { userCoverageRatio: 0.5 })
      .map(({ id, ...row }) => row);
    expect(sample(users)).toHaveLength(6);
    expect(sample([...users].reverse())).toEqual(sample(users));
  });
});
