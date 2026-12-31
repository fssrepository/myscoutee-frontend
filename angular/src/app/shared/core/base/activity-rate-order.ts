import { compareSmartListLocalSortKeys } from '@fssrepository/myscoutee-components/core';
import type { ListQuery } from '@fssrepository/myscoutee-components';
import type { ActivityRateRecordQuery } from '../local/source/entity/affinity/rate.entity';
import type { ActivitiesFeedFilters } from '../contracts';
import type { ActivitiesSecondaryFilter, ActivityRateCounters, ActivityRateDTO, RateFilterKey } from '../contracts/common/activity.interface';

export type ActivityRateSort = 'happenedAt' | 'distance' | 'relevance';

export interface ActivityRateOrder {
  sort: ActivityRateSort;
  secondaryFilter: ActivitiesSecondaryFilter;
}

export function activityRateFilter(query: ListQuery<ActivitiesFeedFilters>): NonNullable<ActivitiesFeedFilters['rateFilter']> {
  const value = query.filters?.rateFilter;
  return value === 'individual-received' || value === 'individual-mutual' || value === 'individual-met'
    || value === 'pair-given' || value === 'pair-received' ? value : 'individual-given';
}

export function isSocialRate(item: ActivityRateDTO): boolean {
  return item.socialContext === (item.mode === 'pair' ? 'separated-friends' : 'friends-in-common');
}

export function countActivityRate(counts: ActivityRateCounters, item: ActivityRateDTO, delta = 1): void {
  const group = isSocialRate(item) ? counts.social : counts.regular;
  const key = `${item.mode}-${item.direction}` as RateFilterKey;
  group[key] = (group[key] ?? 0) + delta;
}

export function resolveActivityRateOrder(
  query: Pick<ListQuery<ActivitiesFeedFilters>, 'sort' | 'view' | 'filters'>
): ActivityRateOrder {
  const requestedSort = query.sort;
  const sort: ActivityRateSort = query.view === 'distance' || requestedSort === 'distance'
    ? 'distance'
    : requestedSort === 'relevance'
      ? 'relevance'
      : 'happenedAt';
  const requestedSecondaryFilter = query.filters?.secondaryFilter;
  const secondaryFilter: ActivitiesSecondaryFilter = sort === 'relevance'
    ? 'relevant'
    : requestedSecondaryFilter === 'past' || requestedSecondaryFilter === 'relevant'
      ? requestedSecondaryFilter
      : 'recent';

  return { sort, secondaryFilter };
}

export function compareActivityRateItems(
  left: ActivityRateDTO,
  right: ActivityRateDTO,
  order: ActivityRateOrder
): number {
  return compareSmartListLocalSortKeys(
    activityRateSortKey(left, order),
    activityRateSortKey(right, order)
  );
}

export function activityRateSortKey(
  item: ActivityRateDTO,
  order: ActivityRateOrder,
  timestamp = activityRateTimestamp(item)
): readonly (number | string)[] {
  const relevance = activityRateRelevanceScore(item);
  const identity = item.id;
  const innerKey = order.secondaryFilter === 'past'
    ? [timestamp, -relevance]
    : order.secondaryFilter === 'relevant'
      ? [-relevance, -timestamp]
      : [-timestamp, -relevance];

  if (order.sort === 'distance') {
    const distanceMeters = activityRateDistanceMeters(item);
    return [
      activityRateDistanceBucketMeters(distanceMeters),
      ...innerKey,
      distanceMeters,
      identity
    ];
  }

  const dayStart = activityRateUtcDayStart(timestamp);
  return [
    order.secondaryFilter === 'past' ? dayStart : -dayStart,
    ...innerKey,
    identity
  ];
}

export function activityRateRelevanceScore(item: ActivityRateDTO): number {
  const scoreGiven = normalizeActivityRateScore(item.scoreGiven);
  const scoreReceived = normalizeActivityRateScore(item.scoreReceived);
  if (item.direction === 'mutual') {
    return scoreGiven > 0 && scoreReceived > 0
      ? (2 * scoreGiven * scoreReceived) / (scoreGiven + scoreReceived)
      : 0;
  }
  return scoreGiven > 0 ? scoreGiven : 5;
}

function activityRateTimestamp(item: ActivityRateDTO): number {
  const timestamp = Date.parse(item.happenedAt ?? '');
  return Number.isFinite(timestamp) ? timestamp : 0;
}

function activityRateUtcDayStart(timestamp: number): number {
  const date = new Date(timestamp);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

function activityRateDistanceMeters(item: ActivityRateDTO): number {
  return Number.isFinite(item.distanceMetersExact)
    ? Math.max(0, Math.trunc(Number(item.distanceMetersExact)))
    : 0;
}

function activityRateDistanceBucketMeters(distanceMeters: number): number {
  return Math.floor(distanceMeters / 5_000) * 5_000;
}

function normalizeActivityRateScore(value: unknown): number {
  return Number.isFinite(Number(value))
    ? Math.max(0, Math.min(10, Number(value)))
    : 0;
}

function rateCursorId(cursor: string): string {
  if (!cursor.startsWith('{')) return cursor;
  try {
    const { id } = JSON.parse(cursor);
    return typeof id === 'string' && id.trim() ? id.trim() : cursor;
  } catch {
    return cursor;
  }
}

function rateBoundary(raw: string | null | undefined, end: boolean): number {
  const timestamp = Date.parse(raw ?? '');
  if (!Number.isFinite(timestamp)) return end ? Infinity : 0;
  // Go rateMillis treats a date-only end as the last millisecond of that UTC day.
  return end && raw?.length === 10 ? timestamp + 86_399_999 : timestamp;
}

export function activityRatePage(items: Iterable<ActivityRateDTO>, query: ActivityRateRecordQuery) {
  const order: ActivityRateOrder = {
    sort: query.sort,
    secondaryFilter: query.sort === 'relevance' ? 'relevant' : query.secondaryFilter ?? 'recent'
  };
  const mode = query.mode === 'pair' ? 'pair' : 'individual';
  const start = rateBoundary(query.rangeStartIso, false);
  const end = rateBoundary(query.rangeEndIso, true);
  const cursor = rateCursorId(query.cursor?.trim() ?? '');
  const limit = Math.max(1, Math.trunc(Number(query.limit) || 50));
  const rows: { item: ActivityRateDTO; key: ReturnType<typeof activityRateSortKey> }[] = [];
  let cursorKey: ReturnType<typeof activityRateSortKey> | undefined;
  for (const item of items) {
    if (item.mode !== mode || item.direction !== query.displayDirection
        || (query.socialBadgeEnabled !== undefined && isSocialRate(item) !== query.socialBadgeEnabled)) continue;
    const timestamp = activityRateTimestamp(item);
    if (timestamp < start || timestamp > end) continue;
    const key = activityRateSortKey(item, order, timestamp);
    if (item.id === cursor) cursorKey = key;
    rows.push({ item, key });
  }
  rows.sort((a, b) => compareSmartListLocalSortKeys(a.key, b.key));
  let offset = cursor ? 0 : query.offset ?? 0;
  if (cursorKey) {
    // The full key includes identity. Resume after it without a second scan.
    let high = rows.length;
    while (offset < high) {
      const mid = Math.floor((offset + high) / 2);
      if (compareSmartListLocalSortKeys(rows[mid].key, cursorKey) <= 0) offset = mid + 1;
      else high = mid;
    }
  }
  return {
    items: rows.slice(offset, offset + limit).map(row => ({ ...row.item })),
    total: rows.length,
    nextCursor: offset + limit < rows.length ? rows[offset + limit - 1].item.id : null
  };
}
