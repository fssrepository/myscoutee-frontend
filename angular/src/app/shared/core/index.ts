export { BootstrapProcessService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/bootstrap.service';
export { ActivitiesService } from './base/services/common/activities.service';
export { IntegrationService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/integrations/integration.service';
export {
  GameService,
  USER_GAME_CARDS_LOAD_CONTEXT_KEY
} from './base/services/accounts/game.service';
export {
  HelpCenterService,
  HELP_CENTER_LOAD_CONTEXT_KEY
} from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/help-center.service';
export { PrivacyPolicyService, type PrivacyPolicyOpenOptions } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/privacy-policy.service';
export { TermsPolicyService, type TermsPolicyOpenOptions } from './base/services/help/terms-policy.service';

export { IdeaPostsService } from './base/services/content/idea-posts.service';
export { LandingContentService } from './base/services/content/landing-content.service';
export { WorkspaceDeploymentConfigurationService } from './base/services/platform/workspace-deployment-configuration.service';
export { MediaService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/media/media.service';
export { AttachmentService } from './base/services/media/attachment.service';
export { NotificationsService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/notifications/notifications.service';
export { PaymentMethodsService } from './base/services/payments/payment-methods.service';
export {
  PaymentAuthorizationService,
  type PaymentAuthorizationContinuation
} from './base/services/payments/payment-authorization.service';
export { OperatorRegistryService } from './base/services/operator/operator-registry.service';
export { AdminWorkspaceDataService } from './base/services/administration/admin-workspace-data.service';
export {
  AdminParamsService,
  type AdminParamsDelayOptions
} from './base/services/affinity/admin-params.service';
export { AdminMonitoringService } from './base/services/administration/admin-monitoring.service';
export { AdminStatsService } from './base/services/administration/admin-stats.service';
export {
  AdminNotificationsService,
  type AdminNotificationDelayOptions
} from './base/services/administration/admin-notifications.service';
export {
  AdminModerationService,
  type AdminModerationActionResult,
  type AdminModerationUserPatch
} from './base/services/content/admin-moderation.service';
export {
  AdminAffinityGraphService,
  type AdminAffinityGraphRangeParams,
  type AdminAffinityGraphTileParams
} from './base/services/affinity/admin-affinity-graph.service';
export { ContactsService } from './base/services/accounts/contacts.service';
export { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
export { I18nBundleRepository, type StoredI18nBundle } from '@fssrepository/myscoutee-base/app/shared/core/base/repositories/localization/i18n-bundle.repository';
export {
  BOOTSTRAP_PROCESS_STEPS,
  SESSION_PROCESS_STEPS,
  bootstrapProcessStep,
  type BootstrapProcessListener,
  type BootstrapProcessStage,
  type BootstrapProcessState,
  type BootstrapProcessStep
} from './base/services/platform/workspace-bootstrap.service';
export { EventsService } from './base/services/events/events.service';
export { RouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/route-delay.service';
export { RouteIntervalSchedulerService } from './base/services/platform/route-interval-scheduler.service';
export { ActivityMembersService } from './base/services/events/activity-members.service';
export { ActivityResourcesService } from './base/services/events/activity-resources.service';
export { AssetsService } from './base/services/assets/assets.service';
export { ShareTokensService } from './base/services/content/share-tokens.service';
export { AssetTicketsService } from './base/services/assets/asset-tickets.service';
export { ActivityInviteCandidatesService } from './base/services/events/activity-invite-candidates.service';
export { EventChatsService } from './base/services/chat/event-chats.service';
export { ChatVoiceClipsService } from './base/services/chat/chat-voice-clips.service';
export { RatesService } from './base/services/affinity/rates.service';
export {
  UserExperiencesService,
  type UserExperiencesRouteConfig
} from './base/services/accounts/user-experiences.service';
export { USER_BY_ID_LOAD_CONTEXT_KEY, USER_PROFILE_SAVE_CONTEXT_KEY } from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/account-actions';
export { USER_FEEDBACK_SUBMIT_CONTEXT_KEY, USER_REPORT_USER_SUBMIT_CONTEXT_KEY, WorkspaceUsersService } from './base/services/accounts/workspace-users.service';
export {
  SessionService,
  type AppSession,
  type SupportSessionContext
} from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/session.service';
export * from './base/builders';
export type * from './contracts';
