import type { ActivityRateDTO } from '../../../../../shared/core/contracts/common/activity.interface';
import type * as ContractTypes from '../../../../../shared/core/contracts';
import type { ImageCardData } from '@fssrepository/myscoutee-components';

export function matchesActivitiesRateFilter(
  item: ActivityRateDTO,
  filter: ContractTypes.RateFilterKey,
  socialBadgeEnabled: boolean
): boolean {
  const [modeKey, directionKey] = filter.split('-') as ['individual' | 'pair', 'given' | 'received' | 'mutual' | 'met'];
  if (item.mode !== modeKey || item.direction !== directionKey) {
    return false;
  }
  if (modeKey === 'individual') {
    return socialBadgeEnabled
      ? item.socialContext === 'friends-in-common'
      : item.socialContext !== 'friends-in-common';
  }
  return socialBadgeEnabled
    ? item.socialContext === 'separated-friends'
    : item.socialContext !== 'separated-friends';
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

export function selectedActivitiesRateRow(
  selectedRateId: string | null,
  filteredRows: readonly ImageCardData[]
): ImageCardData | null {
  if (!selectedRateId) {
    return null;
  }
  return filteredRows.find(row => row.id === selectedRateId) ?? null;
}

export function normalizeActivitiesRateScore(value: number): number {
  return Math.min(10, Math.max(1, value));
}

export function activitiesRateOwnScore(item: ActivityRateDTO): number {
  if (Number.isFinite(item.scoreGiven) && item.scoreGiven > 0) {
    return normalizeActivitiesRateScore(item.scoreGiven);
  }
  return 5;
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
  if (activitiesRateHasOwnRating(item)) return activitiesRateOwnScore(item);
  return item.mode === 'pair' && item.direction === 'received' && item.scoreReceived > 0
    ? normalizeActivitiesRateScore(item.scoreReceived) : 0;
}
