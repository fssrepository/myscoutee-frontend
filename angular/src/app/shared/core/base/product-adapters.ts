import { createAdapterRegistry, SHARED_ADAPTERS } from '@fssrepository/myscoutee-base/app/shared/core/base/adapter-registry';

export const {
  LOCAL_ADAPTER, HTTP_ADAPTER, ADAPTER_MODE_LOADERS, ADAPTER_LOADERS,
  cachedAdapterType, preloadAdapterMode, TRANSPORT_ADAPTERS
} = createAdapterRegistry({
  ...SHARED_ADAPTERS,
  ACTIVITY_INVITE_CANDIDATES: 'ActivityInviteCandidatesService',
  ACTIVITY_MEMBERS: 'ActivityMembersService',
  ACTIVITY_RESOURCES: 'ActivityResourcesService',
  ADMIN_AFFINITY_GRAPH: 'AdminAffinityGraphService',
  ADMIN_MODERATION: 'AdminModerationService',
  ADMIN_MONITORING: 'AdminMonitoringService',
  ADMIN_NOTIFICATIONS: 'AdminNotificationsService',
  ADMIN_PARAMS: 'AdminParamsService',
  ADMIN_STATS: 'AdminStatsService',
  ADMIN_WORKSPACE: 'AdminWorkspaceService',
  ASSET_TICKETS: 'AssetTicketsService',
  ASSETS: 'AssetsService',
  CAMPAIGNS: 'CampaignsService',
  CASE_APPOINTMENTS: 'CaseAppointmentsService',
  COMMUNITY_ANNOUNCEMENTS: 'CommunityAnnouncementsService',
  COMMUNITY_CASES: 'CommunityCasesService',
  COMMUNITY_GROUPS: 'CommunityGroupsService',
  CONTACTS: 'ContactsService',
  CONTENT_MODERATION: 'ContentModerationService',
  EVENTS: 'EventsService',
  FEEDBACK: 'FeedbackService',
  FOLLOWING: 'FollowingService',
  GAME: 'GameService',
  IDEA_POSTS: 'IdeaPostsService',
  LANDING_CONTENT: 'LandingContentService',
  OPERATOR_REGISTRY: 'OperatorRegistryService',
  PAYMENT_METHODS: 'PaymentMethodsService',
  PHOTO_FEED: 'PhotoFeedService',
  RATES: 'RatesService',
  SERVICE_OFFERINGS: 'ServiceOfferingsService',
  SHARE_TOKENS: 'ShareTokensService',
  USER_EXPERIENCES: 'UserExperiencesService'
}, {
  local: () => import('./local-adapters').then(module => module.LOCAL_ADAPTER_TYPES),
  http: () => import('./http-adapters').then(module => module.HTTP_ADAPTER_TYPES),
  entry: () => import('./http-entry-adapters').then(module => module.HTTP_ENTRY_ADAPTER_TYPES)
});

export type AdapterMode = keyof typeof ADAPTER_MODE_LOADERS;
export type AdapterKey = keyof typeof ADAPTER_LOADERS;
export type AdapterInstance<K extends AdapterKey> = InstanceType<Awaited<ReturnType<(typeof ADAPTER_LOADERS)[K]>>>;
