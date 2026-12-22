import { SHARED_POPUPS, SHARED_POPUP_LOADERS } from '@fssrepository/myscoutee-base/app/shared/ui/context/shared-popup-loaders';
import { InjectionToken } from '@angular/core';
import { PopupAdapterProxyService } from '@fssrepository/myscoutee-base/app/shared/ui/context/popup-adapter-proxy.service';
import { preloadAdapterMode } from '../../core/base/product-adapters';
import { environment } from '../../../../environments/environment';

// Constructor modules only. Importing this table does not load a popup.
export const POPUP_ADAPTER = {
  ...SHARED_POPUPS,
  PAYMENT_AUTHORIZATION: 'src/app/shared/ui/components/payment-authorization-popup/payment-authorization-popup.component.ts',
  OPERATOR_ACTION_POPUP: 'src/app/operator/components/operator-action-popup/operator-action-popup.component.ts',
  OPERATOR_REGISTRY_POPUP: 'src/app/operator/components/operator-registry-popup/operator-registry-popup.component.ts',
  ADMIN_MONITORING_POPUP: 'src/app/admin/components/monitoring-popup/admin-monitoring-popup.component.ts',
  ADMIN_PAYMENT_SIMULATOR_POPUP: 'src/app/admin/components/payment-simulator-popup/admin-payment-simulator-popup.component.ts',
  ADMIN_AFFINITY_GRAPH_POPUP: 'src/app/admin/components/affinity-graph-popup/admin-affinity-graph-popup.component.ts',
  ADMIN_STATS_POPUP: 'src/app/admin/components/stats-popup/admin-stats-popup.component.ts',
  ADMIN_PARAMS_POPUP: 'src/app/admin/components/params-popup/admin-params-popup.component.ts',
  ADMIN_NOTIFICATIONS_POPUP: 'src/app/admin/components/notifications-popup/admin-notifications-popup.component.ts',
  ADMIN_IDEA_EDITOR_POPUP: 'src/app/admin/components/idea-editor-popup/admin-idea-editor-popup.component.ts',
  ADMIN_HELP_EDITOR_POPUP: 'src/app/admin/components/help-editor-popup/admin-help-editor-popup.component.ts',
  ADMIN_FEEDBACK_POPUP: 'src/app/admin/components/feedback-popup/admin-feedback-popup.component.ts',
  ADMIN_REPORTS_POPUP: 'src/app/admin/components/reports-popup/admin-reports-popup.component.ts',
  ACTIVITIES_POPUP: 'src/app/activity/components/activities-popup/activities-popup.component.ts',
  ASSET_AVAILABILITY_POPUP: 'src/app/asset/components/asset-availability-popup/asset-availability-popup.component.ts',
  ASSET_MEMBER_PICKER_POPUP: 'src/app/asset/components/asset-member-picker-popup/asset-member-picker-popup.component.ts',
  ASSET_POPUP: 'src/app/asset/components/asset-popup/asset-popup.component.ts',
  CAMPAIGNS_POPUP: 'src/app/shared/ui/components/campaigns-popup/campaigns-popup.component.ts',
  COMMUNITY_ANNOUNCEMENTS: 'src/app/shared/ui/components/community-announcements/community-announcements.component.ts',
  COMMUNITY_CASES_POPUP: 'src/app/shared/ui/components/community-cases-popup/community-cases-popup.component.ts',
  CONTACTS_POPUP: 'src/app/profile/components/contacts-popup/contacts-popup.component.ts',
  CONTENT_MODERATION_POPUP: 'src/app/admin/components/content-moderation-popup/content-moderation-popup.component.ts',
  EVENT_CHAT_POPUP: 'src/app/activity/components/event-chat-popup/event-chat-popup.component.ts',
  EVENT_CHECKOUT_SLOT_PICKER_POPUP: 'src/app/activity/components/event-checkout-slot-picker-popup/event-checkout-slot-picker-popup.component.ts',
  EVENT_EDITOR_POPUP: 'src/app/activity/components/event-editor-popup/event-editor-popup.component.ts',
  EVENT_EXPLORE_POPUP: 'src/app/activity/components/event-explore-popup/event-explore-popup.component.ts',
  EVENT_MEMBERS_POPUP: 'src/app/activity/components/event-members-popup/event-members-popup.component.ts',
  EVENT_RESOURCE_ASSET_EXPLORE: 'src/app/activity/components/event-resource-popup/asset-explore/event-resource-asset-explore.component.ts',
  EVENT_RESOURCE_ASSET_EXPLORE_BORROW_DIALOG: 'src/app/activity/components/event-resource-popup/asset-explore-borrow-dialog/event-resource-asset-explore-borrow-dialog.component.ts',
  EVENT_RESOURCE_ASSET_VIEW: 'src/app/activity/components/event-resource-popup/asset-view/event-resource-asset-view.component.ts',
  EVENT_RESOURCE_ASSIGNED_ASSET_JOIN_DIALOG: 'src/app/activity/components/event-resource-popup/assigned-asset-join-dialog/event-resource-assigned-asset-join-dialog.component.ts',
  EVENT_RESOURCE_POPUP: 'src/app/activity/components/event-resource-popup/event-resource-popup.component.ts',
  EVENT_SUBEVENTS_LIST_POPUP: 'src/app/activity/components/event-subevents-list-popup/event-subevents-list-popup.component.ts',
  EVENT_SUPPLY_CONTRIBUTIONS_POPUP: 'src/app/activity/components/event-supply-contributions-popup/event-supply-contributions-popup.component.ts',
  EVENT_TOURNAMENT_GROUPS_POPUP: 'src/app/activity/components/event-tournament-groups-popup/event-tournament-groups-popup.component.ts',
  EXTERNAL_INVITE_POPUP: 'src/app/shared/ui/components/external-invite-popup/external-invite-popup.component.ts',
  FEEDBACK_EVALUATION_POPUP: 'src/app/shared/ui/components/feedback-evaluation/feedback-evaluation-popup.component.ts',
  FEEDBACK_POPUP: 'src/app/shared/ui/components/feedback-popup/feedback-popup.component.ts',
  FEEDBACK_RATED_DETAIL_POPUP: 'src/app/shared/ui/components/feedback-rated-detail-popup/feedback-rated-detail-popup.component.ts',
  IMPRESSIONS_POPUP: 'src/app/profile/components/impressions-popup/impressions-popup.component.ts',
  PAYMENT_METHODS_POPUP: 'src/app/shared/ui/components/payment-methods-popup/payment-methods-popup.component.ts',
  PROFILE_EDITOR: 'src/app/profile/components/profile-editor/profile-editor.component.ts',
  PROFILE_VIEW_POPUP: 'src/app/profile/components/profile-view-popup/profile-view-popup.component.ts',
  SERVICE_OFFERINGS_POPUP: 'src/app/shared/ui/components/service-offerings/service-offerings-popup.component.ts',
} as const;

export const POPUP_ADAPTER_LOADERS = {
  ...SHARED_POPUP_LOADERS,
  [POPUP_ADAPTER.PAYMENT_AUTHORIZATION]: () => import('../components/payment-authorization-popup/payment-authorization-popup.component'),
  [POPUP_ADAPTER.OPERATOR_ACTION_POPUP]: () => import('../../../operator/components/operator-action-popup/operator-action-popup.component'),
  [POPUP_ADAPTER.OPERATOR_REGISTRY_POPUP]: () => import('../../../operator/components/operator-registry-popup/operator-registry-popup.component'),
  [POPUP_ADAPTER.ADMIN_MONITORING_POPUP]: () => import('../../../admin/components/monitoring-popup/admin-monitoring-popup.component'),
  [POPUP_ADAPTER.ADMIN_PAYMENT_SIMULATOR_POPUP]: () => import('../../../admin/components/payment-simulator-popup/admin-payment-simulator-popup.component'),
  [POPUP_ADAPTER.ADMIN_AFFINITY_GRAPH_POPUP]: () => import('../../../admin/components/affinity-graph-popup/admin-affinity-graph-popup.component'),
  [POPUP_ADAPTER.ADMIN_STATS_POPUP]: () => import('../../../admin/components/stats-popup/admin-stats-popup.component'),
  [POPUP_ADAPTER.ADMIN_PARAMS_POPUP]: () => import('../../../admin/components/params-popup/admin-params-popup.component'),
  [POPUP_ADAPTER.ADMIN_NOTIFICATIONS_POPUP]: () => import('../../../admin/components/notifications-popup/admin-notifications-popup.component'),
  [POPUP_ADAPTER.ADMIN_IDEA_EDITOR_POPUP]: () => import('../../../admin/components/idea-editor-popup/admin-idea-editor-popup.component'),
  [POPUP_ADAPTER.ADMIN_HELP_EDITOR_POPUP]: () => import('../../../admin/components/help-editor-popup/admin-help-editor-popup.component'),
  [POPUP_ADAPTER.ADMIN_FEEDBACK_POPUP]: () => import('../../../admin/components/feedback-popup/admin-feedback-popup.component'),
  [POPUP_ADAPTER.ADMIN_REPORTS_POPUP]: () => import('../../../admin/components/reports-popup/admin-reports-popup.component'),
  [POPUP_ADAPTER.ACTIVITIES_POPUP]: () => import('../../../activity/components/activities-popup/activities-popup.component'),
  [POPUP_ADAPTER.ASSET_AVAILABILITY_POPUP]: () => import('../../../asset/components/asset-availability-popup/asset-availability-popup.component'),
  [POPUP_ADAPTER.ASSET_MEMBER_PICKER_POPUP]: () => import('../../../asset/components/asset-member-picker-popup/asset-member-picker-popup.component'),
  [POPUP_ADAPTER.ASSET_POPUP]: () => import('../../../asset/components/asset-popup/asset-popup.component'),
  [POPUP_ADAPTER.CAMPAIGNS_POPUP]: () => import('../components/campaigns-popup/campaigns-popup.component'),
  [POPUP_ADAPTER.COMMUNITY_ANNOUNCEMENTS]: () => import('../components/community-announcements/community-announcements.component'),
  [POPUP_ADAPTER.COMMUNITY_CASES_POPUP]: () => import('../components/community-cases-popup/community-cases-popup.component'),
  [POPUP_ADAPTER.CONTACTS_POPUP]: () => import('../../../profile/components/contacts-popup/contacts-popup.component'),
  [POPUP_ADAPTER.CONTENT_MODERATION_POPUP]: () => import('../../../admin/components/content-moderation-popup/content-moderation-popup.component'),
  [POPUP_ADAPTER.EVENT_CHAT_POPUP]: () => import('../../../activity/components/event-chat-popup/event-chat-popup.component'),
  [POPUP_ADAPTER.EVENT_CHECKOUT_SLOT_PICKER_POPUP]: () => import('../../../activity/components/event-checkout-slot-picker-popup/event-checkout-slot-picker-popup.component'),
  [POPUP_ADAPTER.EVENT_EDITOR_POPUP]: () => import('../../../activity/components/event-editor-popup/event-editor-popup.component'),
  [POPUP_ADAPTER.EVENT_EXPLORE_POPUP]: () => import('../../../activity/components/event-explore-popup/event-explore-popup.component'),
  [POPUP_ADAPTER.EVENT_MEMBERS_POPUP]: () => import('../../../activity/components/event-members-popup/event-members-popup.component'),
  [POPUP_ADAPTER.EVENT_RESOURCE_ASSET_EXPLORE]: () => import('../../../activity/components/event-resource-popup/asset-explore/event-resource-asset-explore.component'),
  [POPUP_ADAPTER.EVENT_RESOURCE_ASSET_EXPLORE_BORROW_DIALOG]: () => import('../../../activity/components/event-resource-popup/asset-explore-borrow-dialog/event-resource-asset-explore-borrow-dialog.component'),
  [POPUP_ADAPTER.EVENT_RESOURCE_ASSET_VIEW]: () => import('../../../activity/components/event-resource-popup/asset-view/event-resource-asset-view.component'),
  [POPUP_ADAPTER.EVENT_RESOURCE_ASSIGNED_ASSET_JOIN_DIALOG]: () => import('../../../activity/components/event-resource-popup/assigned-asset-join-dialog/event-resource-assigned-asset-join-dialog.component'),
  [POPUP_ADAPTER.EVENT_RESOURCE_POPUP]: () => import('../../../activity/components/event-resource-popup/event-resource-popup.component'),
  [POPUP_ADAPTER.EVENT_SUBEVENTS_LIST_POPUP]: () => import('../../../activity/components/event-subevents-list-popup/event-subevents-list-popup.component'),
  [POPUP_ADAPTER.EVENT_SUPPLY_CONTRIBUTIONS_POPUP]: () => import('../../../activity/components/event-supply-contributions-popup/event-supply-contributions-popup.component'),
  [POPUP_ADAPTER.EVENT_TOURNAMENT_GROUPS_POPUP]: () => import('../../../activity/components/event-tournament-groups-popup/event-tournament-groups-popup.component'),
  [POPUP_ADAPTER.EXTERNAL_INVITE_POPUP]: () => import('../components/external-invite-popup/external-invite-popup.component'),
  [POPUP_ADAPTER.FEEDBACK_EVALUATION_POPUP]: () => import('../components/feedback-evaluation/feedback-evaluation-popup.component'),
  [POPUP_ADAPTER.FEEDBACK_POPUP]: () => import('../components/feedback-popup/feedback-popup.component'),
  [POPUP_ADAPTER.FEEDBACK_RATED_DETAIL_POPUP]: () => import('../components/feedback-rated-detail-popup/feedback-rated-detail-popup.component'),
  [POPUP_ADAPTER.IMPRESSIONS_POPUP]: () => import('../../../profile/components/impressions-popup/impressions-popup.component'),
  [POPUP_ADAPTER.PAYMENT_METHODS_POPUP]: () => import('../components/payment-methods-popup/payment-methods-popup.component'),
  [POPUP_ADAPTER.PROFILE_EDITOR]: () => import('../../../profile/components/profile-editor/profile-editor.component'),
  [POPUP_ADAPTER.PROFILE_VIEW_POPUP]: () => import('../../../profile/components/profile-view-popup/profile-view-popup.component'),
  [POPUP_ADAPTER.SERVICE_OFFERINGS_POPUP]: () => import('../components/service-offerings/service-offerings-popup.component'),
};

export type PopupAdapterKey = keyof typeof POPUP_ADAPTER_LOADERS;
// These public surfaces use the guide's data, without workspace adapters.
export const PUBLIC_POPUP_ADAPTERS: ReadonlySet<PopupAdapterKey> = new Set([
  POPUP_ADAPTER.DOCUMENT_VIEWER,
  POPUP_ADAPTER.APP_SETUP,
  POPUP_ADAPTER.PAYMENT_AUTHORIZATION,
]);
export type PopupAdapterModule<K extends PopupAdapterKey> = Awaited<ReturnType<(typeof POPUP_ADAPTER_LOADERS)[K]>>;

// Outgoing module calls prepared during the visible list's first load.
// Preparation does not combine these modules into one download.
export const POPUP_WARMUP = {
  activityRates: [POPUP_ADAPTER.PROFILE_VIEW_POPUP],
  activityEvents: [POPUP_ADAPTER.EVENT_MEMBERS_POPUP, POPUP_ADAPTER.EVENT_EXPLORE_POPUP, POPUP_ADAPTER.ASSET_POPUP],
  activityChats: [POPUP_ADAPTER.EVENT_CHAT_POPUP]
} as const satisfies Record<string, readonly PopupAdapterKey[]>;

export const POPUP_ADAPTERS = new InjectionToken<PopupAdapterProxyService<typeof POPUP_ADAPTER_LOADERS>>('Popup adapters', {
  providedIn: 'root',
  factory: () => new PopupAdapterProxyService(POPUP_ADAPTER_LOADERS, key =>
    PUBLIC_POPUP_ADAPTERS.has(key) ? undefined : preloadAdapterMode(environment.activitiesDataSource))
});
