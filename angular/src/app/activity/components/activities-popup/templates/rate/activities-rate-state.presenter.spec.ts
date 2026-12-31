import type { ActivityRateDTO } from '../../../../../shared/core/contracts/common/activity.interface';
import { activitiesRateOwnRatingValue, matchesActivitiesRateFilter, pendingActivitiesRateDirectionAfterRating } from './activities-rate-state.presenter';

describe('pendingActivitiesRateDirectionAfterRating', () => {
  const rate = (direction: ActivityRateDTO['direction'], met = false): ActivityRateDTO => ({
    id: 'rate-1',
    userId: 'user-2',
    mode: 'individual',
    direction,
    scoreGiven: direction === 'met' ? 0 : 7,
    scoreReceived: direction === 'received' ? 8 : 0,
    eventName: 'Mingle',
    happenedAt: '2026-09-21T10:00:00Z',
    met
  });

  it('keeps saved scores distinct from suggestions and unrated meetings', () => {
    expect(activitiesRateOwnRatingValue(null)).toBe(0);
    expect(activitiesRateOwnRatingValue(rate('met'))).toBe(0);
    expect(activitiesRateOwnRatingValue(rate('received'))).toBe(0);
    expect(activitiesRateOwnRatingValue({ ...rate('received'), mode: 'pair', scoreReceived: 0 })).toBe(0);
    expect(activitiesRateOwnRatingValue({ ...rate('received'), mode: 'pair', scoreReceived: 12 })).toBe(10);
    expect(activitiesRateOwnRatingValue({ ...rate('given'), scoreGiven: 0.1 })).toBe(1);
    expect(activitiesRateOwnRatingValue({ ...rate('given'), scoreGiven: Infinity })).toBe(0);
    expect(activitiesRateOwnRatingValue(rate('mutual'))).toBe(7);
  });

  it('keeps social cards in the same tab unless restricted to preferences', () => {
    const pair = { ...rate('received'), mode: 'pair' as const, socialContext: 'separated-friends' as const };
    expect(matchesActivitiesRateFilter(pair, 'pair-received', true)).toBe(false);
    expect(matchesActivitiesRateFilter(pair, 'pair-given', false)).toBe(false);
    expect(matchesActivitiesRateFilter(pair, 'pair-received', false)).toBe(true);
    expect(matchesActivitiesRateFilter(rate('received'), 'individual-received', false)).toBe(true);
  });

  it('keeps given scores, promotes pair replies and preserves mutual ratings', () => {
    expect(pendingActivitiesRateDirectionAfterRating(rate('given', true))).toBe('given');
    expect(pendingActivitiesRateDirectionAfterRating(rate('mutual'))).toBeNull();
    const pair = { ...rate('given'), mode: 'pair' as const };
    expect(pendingActivitiesRateDirectionAfterRating(pair)).toBeNull();
    expect(pendingActivitiesRateDirectionAfterRating({ ...pair, direction: 'met' })).toBe('given');
    expect(pendingActivitiesRateDirectionAfterRating({ ...pair, direction: 'received' })).toBe('given');
  });

  it('moves met evidence through given and received before returning to met', () => {
    expect(pendingActivitiesRateDirectionAfterRating(rate('met', true))).toBe('given');
    expect(pendingActivitiesRateDirectionAfterRating(rate('received', true))).toBe('met');
  });

  it('keeps a mutually rated Met in Met when editing its score', () => {
    expect(pendingActivitiesRateDirectionAfterRating({ ...rate('met', true), scoreGiven: 7, scoreReceived: 8 })).toBe('met');
  });

  it('keeps the normal received to mutual transition without met evidence', () => {
    expect(pendingActivitiesRateDirectionAfterRating(rate('received'))).toBe('mutual');
  });
});
