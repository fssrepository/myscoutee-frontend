import { describe, expect, it } from 'vitest';
import { defaultUserGameFilterPreferences } from '../../../../contracts/common/activity.interface';
import type { UserFilterPreferencesRecord } from '../../entity/affinity/rate.entity';
import { LocalUserRatesMapper, LocalUserFilterPreferencesMapper as mapper } from './rate.mapper';

describe('Local game preferences', () => {
  it('keeps page-specific choices out of Home and isolates all persisted lists from edits', () => {
    const defaults = defaultUserGameFilterPreferences();
    const stored = mapper.toRecord(defaults);
    const home = mapper.toDto({ ...stored, pageFilters: {} });
    expect(home).toEqual(defaults);
    expect(home).not.toHaveProperty('pageFilters');
    for (const [field, values] of Object.entries(defaults)) {
      if (!Array.isArray(values)) continue;
      const key = field as keyof typeof defaults;
      expect(stored[key]).not.toBe(values);
      expect(home[key]).not.toBe(stored[key]);
    }
  });

  it('restores missing lists from old game profiles as empty values', () => {
    const restored = mapper.toDto({} as UserFilterPreferencesRecord);
    expect(Object.keys(restored).sort()).toEqual(Object.entries(defaultUserGameFilterPreferences())
      .filter(([, value]) => Array.isArray(value)).map(([key]) => key).sort());
    expect(Object.values(restored).every(value => Array.isArray(value) && !value.length)).toBe(true);
  });

  it('uses the strongest direction when weighting a pair and retains a score on a round trip', () => {
    const record = LocalUserRatesMapper.toRecord({ kind: 'game-card', raterUserId: 'me', ratedUserId: 'guest', rating: 7 })!;
    const dto = LocalUserRatesMapper.toDto(record)!;
    expect(LocalUserRatesMapper.toRecord('me', dto).scoreGiven).toBe(7);
    expect(LocalUserRatesMapper.affinityWeight({ ...record, scoreReceived: 9 })).toBe(0.9);
    expect(LocalUserRatesMapper.affinityWeight({ ...record, scoreReceived: 0, scoreGiven: 0, rate: 0 })).toBe(0);
  });
});
