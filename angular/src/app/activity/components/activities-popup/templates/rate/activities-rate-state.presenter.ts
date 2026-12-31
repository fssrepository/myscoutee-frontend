import type { ActivityRateDTO } from '../../../../../shared/core/contracts/common/activity.interface';
import type * as ContractTypes from '../../../../../shared/core/contracts';
import { isSocialRate } from '../../../../../shared/core/base/activity-rate-order';

export function matchesActivitiesRateFilter(
  item: ActivityRateDTO,
  filter: ContractTypes.RateFilterKey,
  preferencesOnly: boolean
): boolean {
  return filter === `${item.mode}-${item.direction}` && (!preferencesOnly || !isSocialRate(item));
}

export function pendingActivitiesRateDirectionAfterRating(
  item: ActivityRateDTO
): ActivityRateDTO['direction'] | null {
  const direction = item.direction;
  if (item.mode === 'individual') {
    if (item.met === true) {
      if (direction === 'met') {
        return item.scoreReceived > 0 ? 'met' : 'given';
      }
      if (direction === 'received') {
        return 'met';
      }
    }
    if (direction === 'given') {
      return 'given';
    }
    if (direction === 'received') {
      return 'mutual';
    }
    return null;
  }
  if (direction === 'received' || direction === 'met') {
    return 'given';
  }
  return null;
}

export function normalizeActivitiesRateScore(value: number): number {
  return Math.min(10, Math.max(1, value));
}

export function activitiesRateHasOwnRating(
  item: ActivityRateDTO
): boolean {
  if (item.direction === 'received') {
    return false;
  }
  return Number.isFinite(item.scoreGiven) && item.scoreGiven > 0;
}

export function activitiesRateOwnRatingValue(item: ActivityRateDTO | null): number {
  if (!item) return 0;
  if (activitiesRateHasOwnRating(item)) return normalizeActivitiesRateScore(item.scoreGiven);
  return item.mode === 'pair' && item.direction === 'received' && item.scoreReceived > 0
    ? normalizeActivitiesRateScore(item.scoreReceived) : 0;
}
