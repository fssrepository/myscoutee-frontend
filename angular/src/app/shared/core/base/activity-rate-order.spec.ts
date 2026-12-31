import { compareSmartListLocalSortKeys } from '@fssrepository/myscoutee-components/core';
import type { ListQuery } from '@fssrepository/myscoutee-components';
import type { ActivitiesFeedFilters } from '../contracts';
import type { ActivityRateDTO } from '../contracts/common/activity.interface';

import {
  activityRatePage,
  activityRateSortKey,
  compareActivityRateItems,
  resolveActivityRateOrder
} from './activity-rate-order';

describe('activity rate ordering', () => {
  it('orders social and regular ratings together before taking a page', () => {
    const regular = rate('regular', 6, '2026-02-01', 100);
    const social = { ...rate('social', 7, '2026-02-02', 100), socialContext: 'friends-in-common' as const, bridgeUserId: 'friend' };
    const rows = [regular, social];
    const query = { ownerUserId: 'v', mode: 'single', displayDirection: 'given', sort: 'happenedAt', limit: 1 } as const;
    const first = activityRatePage(rows, query);
    expect(first).toMatchObject({ total: 2, items: [social], nextCursor: 'social' });
    expect(activityRatePage(rows, { ...query, cursor: first.nextCursor })).toMatchObject({ items: [regular], nextCursor: null });
    expect(activityRatePage(rows, { ...query, socialBadgeEnabled: false }).items).toEqual([regular]);
  });

  it('paginates tied scores and timestamps without sorting the caller array', () => {
    const rows = ['e', 'b', 'c', 'd', 'a'].map(id => rate(id, 7, '2026-02-01T12:00:00Z', 200));
    const query = { ownerUserId: 'v', mode: 'single', displayDirection: 'given', sort: 'relevance', limit: 2 } as const;
    const run = (cursor: string) => activityRatePage(rows, { ...query, cursor });
    expect(run('')).toMatchObject({ total: 5, nextCursor: 'b' });
    expect(run('b')).toMatchObject({ items: [{ id: 'c' }, { id: 'd' }], nextCursor: 'd' });
    expect(run('d')).toMatchObject({ items: [{ id: 'e' }], nextCursor: null });
    expect(run('e').items).toEqual([]);
    for (const cursor of ['unknown', '{bad', '{}', '{"id":" "}']) expect(run(cursor).nextCursor).toBe('b');
    expect(activityRatePage(rows, { ...query, offset: 2 }).items[0].id).toBe('c');
    expect(rows.map(row => row.id)).toEqual(['e', 'b', 'c', 'd', 'a']);
  });

  it('honors an exact timestamp and treats only date-only ends as inclusive UTC days', () => {
    const rows = ['2026-02-01T00:00:00Z', '2026-02-01T11:00:00Z', '2026-02-01T11:00:00.001Z'].map(
      at => rate(at, 7, at, 0));
    const query = { ownerUserId: 'v', mode: 'single', displayDirection: 'given', sort: 'happenedAt',
      secondaryFilter: 'past', rangeStartIso: rows[1].happenedAt } as const;
    expect(activityRatePage(rows, { ...query, rangeEndIso: rows[1].happenedAt }).items).toEqual([rows[1]]);
    expect(activityRatePage(rows, { ...query, rangeEndIso: '2026-02-01' }).items).toEqual(rows.slice(1));
  });

  it('gives incomplete mutual records zero relevance and defaults missing dates and distances', () => {
    const order = resolveActivityRateOrder(query({ sort: 'relevance', filters: { secondaryFilter: 'past' } }));
    expect(order.secondaryFilter).toBe('relevant');
    const invalid = { ...rate('partial', 3, 'bad', 0, 0, 'mutual'), distanceMetersExact: undefined };
    expect(activityRateSortKey(invalid, order).map(Number).slice(0, 3).every(n => n === 0)).toBe(true);
    const missing = { ...invalid, happenedAt: undefined } as unknown as ActivityRateDTO;
    expect(activityRateSortKey(missing, { sort: 'distance', secondaryFilter: 'past' })[0]).toBe(0);
  });

  it('maps the Distance view and Relevant control to the combined HTTP order', () => {
    const order = resolveActivityRateOrder(query({
      view: 'distance',
      filters: { secondaryFilter: 'relevant' }
    }));

    expect(order).toEqual({
      sort: 'distance',
      secondaryFilter: 'relevant'
    });
  });

  it('orders distance buckets first and relevance inside each bucket', () => {
    const order = { sort: 'distance', secondaryFilter: 'relevant' } as const;
    const items = [
      rate('near-low', 4, '2026-07-03T10:00:00Z', 2_000),
      rate('far-high', 10, '2026-07-03T12:00:00Z', 6_000),
      rate('near-high', 9, '2026-07-03T09:00:00Z', 4_000)
    ];

    expect(items.sort((left, right) => compareActivityRateItems(left, right, order)).map(item => item.id))
      .toEqual(['near-high', 'near-low', 'far-high']);
  });

  it('uses exact distance before identity after the inner-order values tie', () => {
    const order = { sort: 'distance', secondaryFilter: 'relevant' } as const;
    const closerWithLaterId = rate('z-closer', 8, '2026-07-03T10:00:00Z', 1_000);
    const fartherWithEarlierId = rate('a-farther', 8, '2026-07-03T10:00:00Z', 4_000);

    expect([
      activityRateSortKey(fartherWithEarlierId, order),
      activityRateSortKey(closerWithLaterId, order)
    ].sort(compareSmartListLocalSortKeys)).toEqual([
      activityRateSortKey(closerWithLaterId, order),
      activityRateSortKey(fartherWithEarlierId, order)
    ]);
  });

  it('starts the next distance bucket at exactly five kilometres', () => {
    const order = { sort: 'distance', secondaryFilter: 'relevant' } as const;
    const items = [
      rate('next-high', 10, '2026-07-03T10:00:00Z', 5_000),
      rate('near-low', 1, '2026-07-03T10:00:00Z', 4_999),
      rate('origin', 2, '2026-07-03T10:00:00Z', 0)
    ];
    expect(items.sort((a, b) => compareActivityRateItems(a, b, order)).map(item => item.id))
      .toEqual(['origin', 'near-low', 'next-high']);
  });

  it('uses harmonic mutual relevance like the backend', () => {
    const order = { sort: 'relevance', secondaryFilter: 'relevant' } as const;
    const balanced = rate('balanced', 5, '2026-07-03T10:00:00Z', 1_000, 5, 'mutual');
    const imbalanced = rate('imbalanced', 9, '2026-07-03T11:00:00Z', 1_000, 1, 'mutual');

    expect([imbalanced, balanced]
      .sort((left, right) => compareActivityRateItems(left, right, order))
      .map(item => item.id))
      .toEqual(['balanced', 'imbalanced']);
  });
});

function query(
  overrides: Partial<ListQuery<ActivitiesFeedFilters>>
): ListQuery<ActivitiesFeedFilters> {
  return {
    page: 0,
    pageSize: 20,
    ...overrides
  };
}

function rate(
  id: string,
  scoreGiven: number,
  happenedAt: string,
  distanceMetersExact: number,
  scoreReceived = 0,
  direction: ActivityRateDTO['direction'] = 'given'
): ActivityRateDTO {
  return {
    id,
    userId: `user-${id}`,
    mode: 'individual',
    direction,
    scoreGiven,
    scoreReceived,
    eventName: 'Rate',
    happenedAt,
    distanceMetersExact
  };
}
