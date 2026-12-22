import {
  APP_INDEXED_DB_KEYS as sharedTables, APP_STORAGE_KEYS as sharedKeys,
  APP_STORAGE_SCOPE, scopedStorageKey, type AppStorageScope
} from '@fssrepository/myscoutee-base/app/shared/core/common/storage-scope';

export const APP_INDEXED_DB_KEYS = {
  ...sharedTables,
  adminAffinityGraph: 'adminAffinityGraph',
  adminModeration: 'adminModeration',
  adminMonitoring: 'adminMonitoring',
  adminNotificationRules: 'adminNotificationRules',
  adminParams: 'adminParams',
  adminStats: 'adminStats',
  activityMembers: 'activityMembers',
  activityResources: 'activityResources',
  activitySubEventGroups: 'activitySubEventGroups',
  activitySubEventStageRuntime: 'activitySubEventStageRuntime',
  assetRequests: 'assetRequests',
  assets: 'assets',
  events: 'events',
  eventTickets: 'eventTickets',
  feedbackStates: 'feedbackStates',
  mingleSessions: 'mingleSessions',
  eventCheckoutBaskets: 'eventCheckoutBaskets',
  ideaPosts: 'ideaPosts',
  photoFeedPosts: 'photoFeedPosts',
  photoFeedSeenOutboxPrefix: 'photoFeedSeenOutbox',
  photoFeedViewsPrefix: 'photoFeedViews',
  operatorRegistry: 'operatorRegistry',
  profileExperiences: 'profileExperiences',
  shareTokens: 'shareTokens',
  userRates: 'userRates',
  userRatesOutbox: 'userRatesOutbox',
  userFilterPreferences: 'userFilterPreferences'
} as const;

export const APP_STORAGE_KEYS = {
  ...sharedKeys,
  assetBorrowDrafts: scopedStorageKey('asset.borrow.drafts.v1'),
  eventCheckoutDrafts: scopedStorageKey('event.checkout.drafts.v1')
} as const;

export function offlineCacheTicketsStorageKey(
  userId: string,
  order: 'upcoming' | 'past',
  scope: AppStorageScope = APP_STORAGE_SCOPE
): string {
  return scopedStorageKey(`offline.v1:tickets:${userId.trim()}:${order}`, scope);
}
