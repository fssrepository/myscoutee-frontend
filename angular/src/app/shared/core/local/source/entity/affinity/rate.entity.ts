import { UserGameFilterPreferencesDto } from '../../../../contracts/common/activity.interface';
import type { RatingSnapshot } from '@fssrepository/myscoutee-components';
import type { RatingDomain } from '../../../../contracts/affinity/rating-snapshot';
import type { EventExploreFilterPreferences } from '../../../../contracts/common/activity.interface';
import { APP_INDEXED_DB_KEYS } from '../../../../common/product-storage';

export const USER_RATES_TABLE_NAME = APP_INDEXED_DB_KEYS.userRates;
export const USER_RATES_OUTBOX_TABLE_NAME = APP_INDEXED_DB_KEYS.userRatesOutbox;
export const USER_FILTER_PREFERENCES_TABLE_NAME = APP_INDEXED_DB_KEYS.userFilterPreferences;

export interface UserRateRecord {
  aggregated?: boolean;
  ratedUserIds?: string[];
  voteCount?: number;
  detailedVoteCount?: number;
  ratingDomain?: RatingDomain;
  campaignId?: string | null;
  ratingSnapshot?: RatingSnapshot;
  ratingSnapshots?: Record<string, RatingSnapshot>;
  id: string;
  fromUserId: string;
  toUserId: string;
  rate: number;
  mode: 'single' | 'pair';
  createdAtIso: string;
  updatedAtIso: string;
  ownerUserId?: string;
  displayId?: string;
  displayDirection?: 'given' | 'received' | 'mutual' | 'met';
  socialContext?: 'separated-friends' | 'friends-in-common';
  bridgeUserId?: string;
  bridgeCount?: number;
  scoreGiven?: number;
  scoreReceived?: number;
  eventName?: string;
  happenedAtIso?: string;
  distanceMetersExact?: number;
  met?: boolean;
}

export type ActivityRateRecordSort = 'happenedAt' | 'distance' | 'relevance';

export interface ActivityRateRecordQuery {
  campaignId?: string | null;
  ownerUserId: string;
  mode: 'single' | 'pair';
  displayDirection: 'given' | 'received' | 'mutual' | 'met';
  socialBadgeEnabled?: boolean;
  sort: ActivityRateRecordSort;
  sortDirection?: 'asc' | 'desc';
  secondaryFilter?: 'recent' | 'past' | 'relevant';
  cursor?: string | null;
  offset?: number;
  limit?: number;
  rangeStartIso?: string;
  rangeEndIso?: string;
}

export interface UserRateOutboxRecord {
  /** Identifies this edit locally, including replies with the same original meeting date. */
  editId?: string;
  id: string;
  rateId: string;
  action: 'upsert';
  payload: UserRateRecord;
  status: 'pending' | 'synced' | 'failed';
  retryCount: number;
  queuedAtIso: string;
  updatedAtIso: string;
  lastTriedAtIso: string | null;
  syncedAtIso: string | null;
  lastError: string | null;
}

export interface UserRatesRecordCollection {
  socialPairVoteIds?: Record<string, true>;
  campaignProjection?: Record<string, UserRateRecord[]>;
  byId: Record<string, UserRateRecord>;
  ids: string[];
  idsByRelevantUserId: Record<string, string[]>;
}

export interface UserRatesOutboxRecordCollection {
  byId: Record<string, UserRateOutboxRecord>;
  ids: string[];
}

export interface UserFilterPreferencesRecord extends UserGameFilterPreferencesDto {
pageFilters?: Partial<Record<'event-explore', EventExploreFilterPreferences>>;
}

export interface UserFilterPreferencesRecordCollection {
  byId: Record<string, UserFilterPreferencesRecord>;
  ids: string[];
}

export type UserRatesMemorySchema = Record<typeof USER_RATES_TABLE_NAME, UserRatesRecordCollection>
  & Record<typeof USER_RATES_OUTBOX_TABLE_NAME, UserRatesOutboxRecordCollection>
  & Record<typeof USER_FILTER_PREFERENCES_TABLE_NAME, UserFilterPreferencesRecordCollection>;
