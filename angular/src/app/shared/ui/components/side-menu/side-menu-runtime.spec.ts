import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { FeedbackStore } from '../../context/stores/feedback/feedback.store';
import { EventCheckoutSlotPickerStore } from '../../context/stores/event/event-checkout-slot-picker.store';
import { ServiceOfferingsStore } from '../../context/stores/services/service-offerings.store';
import { CommunityAnnouncementsStore } from '../../context/stores/community/community-announcements.store';
import { CommunityCasesStore } from '../../context/stores/community/community-cases.store';
import { CampaignsStore } from '../../context/stores/activity/campaigns.store';
import { AppMenuDispatcher, DialogStore, ImageGalleryStore, OverlayNavigationStore, PopupPresenceStore } from '@fssrepository/myscoutee-components';
import { ShareTokensService } from '../../../core/base/services/content/share-tokens.service';
import { GroupWorkspaceStore } from '../../context/stores/community/group-workspace.store';
import { CommunityGroupsStore } from '../../context/stores/community/community-groups.store';
import { ContentModerationStore } from '../../context/stores/content/content-moderation.store';
import { AdminNotificationsService } from '../../../core/base/services/administration/admin-notifications.service';
import { ContentModerationService } from '../../../core/base/services/content/content-moderation.service';
import { PhotoFeedStore } from '../../context/stores/content/photo-feed.store';
import { FollowingStore } from '../../context/stores/activity/following.store';
import { AppSetupStore } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/app/app-setup.store';
import { Router } from '@angular/router';
import { AssetPopupStore } from '../../context/stores/asset/asset-popup.store';
import { ActivitiesPopupStore } from '../../context/stores/activity/activities-popup.store';
import { EventEditorPopupStore } from '../../context/stores/event/event-editor-popup.store';
import { AssetStore } from '../../context/stores/asset/asset.store';
import { SubEventResourcePopupStore } from '../../context/stores/event/sub-event-resource-popup.store';
import { PaymentMethodsService } from '../../../core/base/services/payments/payment-methods.service';
import { WorkspaceDeploymentConfigurationService } from '../../../core/base/services/platform/workspace-deployment-configuration.service';
import { HelpCenterService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/help-center.service';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import { PrivacyPolicyService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/privacy-policy.service';
import { SessionService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/session.service';
import { EventChatsService } from '../../../core/base/services/chat/event-chats.service';
import { TermsPolicyService } from '../../../core/base/services/help/terms-policy.service';
import { WorkspaceUsersService } from '../../../core/base/services/accounts/workspace-users.service';
import { WorkspaceProfileStore } from '../../context/stores/profile/workspace-profile.store';
import { WorkspaceUserProfileStore } from '../../context/stores/profile/workspace-user-profile.store';
import { AppRuntimeStore } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/app/app-runtime.store';
import { ActivityStore } from '../../context/stores/activity/activity.store';
import { MemberMenuStore } from '../../context/stores/app/member-menu.store';
import { ActivityInvitePopupStore } from '../../context/stores/activity/activity-invite-popup.store';
import { AdminMenuStore } from '../../context/stores/admin/admin-menu.store';
import { AdminWorkspaceStore } from '../../context/stores/admin/admin-workspace.store';
import { OperatorMenuStore } from '../../context/stores/operator/operator-menu.store';
import { NotificationCenterStore } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/notification/notification-center.store';
import { PaymentMethodsPopupStore } from '../../context/stores/payment/payment-methods-popup.store';
import { PwaService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/pwa.service';
import { MingleStore } from '../../context/stores/activity/mingle.store';
import { ContactChatAccessStore } from '../../context/stores/chat/contact-chat-access.store';
import { EventSubeventsPopupStore } from '../../context/stores/event/event-subevents-popup.store';
import { computed, signal } from '@angular/core';
import { DeferBlockState, TestBed } from '@angular/core/testing';
import { environment } from '../../../../../environments/environment';
import { reportBackendStatus } from '@fssrepository/myscoutee-base/app/shared/core/common/backend-connectivity';
import { DefaultUrlSerializer, NavigationEnd, NavigationStart } from '@angular/router';
import { USER_PROFILE_SAVE_CONTEXT_KEY } from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/account-actions';
import type { AppSession } from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/session.service';
import { UserDto } from '../../../core/contracts/accounts/workspace-user.interface';
import { SideMenuComponent } from './side-menu.component';

function user(id = 'member') {
  return Object.assign(new UserDto(), { id, name: 'Alice', initials: 'A', age: 30, completion: 75.7,
    locationCoordinates: { latitude: 0, longitude: 0 } });
}

function setup() {
  const active = signal<UserDto | null>(null);
  const account = signal<UserDto | null>(null);
  const id = signal('');
  const session = signal<AppSession | null>(null);
  const loaded = signal({ status: 'success' });
  const save = signal({ status: 'idle' });
  const logout = signal({ status: 'idle' });
  const online = signal(true);
  const available = signal(true);
  const overrides = signal<Record<string, unknown>>({});
  const activity = {
    getUserCounterOverrides: overrides,
    getUserCounterOverride: (_id: string, key: string) => overrides()[key] ?? null,
    captureUserCounterSyncToken: () => 'counter', applyInactiveActivitiesCounterSnapshot: vi.fn()
  };
  const profile = {
    activeUserId: id, activeUserProfile: active, setActiveUserId: (value: string) => id.set(value),
    activeUserLocationMissing: signal(false), datingLite: signal(false), datingModeAvailable: signal(true),
    activeUserIsAdmin: computed(() => !!active()?.admin), isAdminUserProfile: (value: UserDto) => value.admin,
    activityMenuCounts: signal({ events: 0, assets: 4 }), liteChatCount: () => null,
    getUserImpressions: vi.fn(), getUserProfile: vi.fn(() => account()),
    setUserRealtimePollInFlight: vi.fn(), captureUserLocationSyncToken: () => 'location',
    getUserRealtimeCursor: () => 'cursor', applyUserRealtimeProfileStatus: vi.fn(),
    applyUserRealtimeLocation: vi.fn(), applyUserRealtimeNotificationDevices: vi.fn(),
    applyUserRealtimeSnapshot: vi.fn(), markUserRealtimeImpressionsClosed: vi.fn()
  };
  const profileUi = {
    bindings: signal<object | null>({}), registerBindings: vi.fn(), clearBindings: vi.fn(),
    closeContactsPopup: vi.fn(), closeImpressionsPopup: vi.fn(), closeSettingsPopup: vi.fn(),
    impressionsPopupOpen: signal(false), profileEditorOpen: signal(false), profileEditorComponent: () => null, profileViewOpen: signal(false),
    contactsPopupOpen: signal(false), ensureImpressionsPopupLoaded: vi.fn(), ensureProfileEditorLoaded: vi.fn(),
    ensureProfileViewPopupLoaded: vi.fn(), ensureContactsPopupLoaded: vi.fn(), closeProfileEditor: vi.fn(),
    clearPrivacyConsentRequirement: vi.fn(), privacyConsentRequiredKey: signal(''), settingsPopup: signal(''),
    openSettingsPopup: vi.fn(), setDeletedAccountReactivationPending: vi.fn(), impressionsPopupUserId: signal('')
  };
  const users = {
    profileExtLoadState: loaded, savingInterfaceMode: signal(false), saveInterfaceMode: vi.fn().mockResolvedValue(true),
    loadProfileExtById: vi.fn().mockResolvedValue(null), realtimePollIntervalMs: () => 0,
    pollUserRealtimeSnapshot: vi.fn()
  };
  const group = {
    active: signal<{ groupId: string } | null>(null), switching: signal(false), isWork: signal(false),
    isCommunity: signal(false), votingHome: signal(false), interfaceModeSwitchEnabled: signal(true),
    accountId: (key: string) => account()?.id ?? key, accountUserId: () => account()?.id ?? id()
  };
  const workspaces = {
    context: group, trigger: () => ({ id: 'group' }), menuItems: vi.fn(() => [{ id: 'main' }, { id: 'group' }]),
    avatarBadgeCount: signal(13)
  };
  const notification = {
    initialize: vi.fn(), reset: vi.fn(), requestAttention: vi.fn(), isOpen: signal(false), attentionVisible: signal(false),
    unreadCount: signal(0), muted: signal(false), permissionActionPending: signal(false), permissionBusy: signal(false),
    captureUnreadSyncToken: () => 'notifications', applyRealtimeUnreadCount: vi.fn()
  };
  const moderation = { clearGlobal: vi.fn(), apply: vi.fn(), forScope: vi.fn() };
  const moderationService = { setWorkerActive: vi.fn(), snapshot: vi.fn().mockResolvedValue(null) };
  const admin = { dashboard: signal<unknown>(null), menuReviewCounts: signal({ reports: 1, feedback: 2 }) };
  const following = { state: () => ({ eventCount: 8 }), captureRevision: () => 1, applySnapshot: vi.fn() };
  const feedback = { counters: signal({ attention: 5 }), captureCounterRevision: () => 2, applyRealtimeCounters: vi.fn() };
  const photoFeed = { count: () => 7, applyCounters: vi.fn() };
  const deployment = { branding: () => ({ productName: 'Test' }), applyPaymentCardsAvailable: vi.fn(), applyPaymentCurrencies: vi.fn() };
  const payment = { applyDisplayExchangeRates: vi.fn() };
  const member = new MemberMenuStore();
  const operator = new OperatorMenuStore();
  const overlay = { register: vi.fn().mockReturnValue(7), unregister: vi.fn() };
  const popup = { visible: signal(false), topLayer: signal(0) };
  const guide = { registerContext: vi.fn(() => vi.fn()), enabled: signal(true) };
  const app = {
    open: vi.fn(),
    privacyRequested: signal(false), privacyMissing: signal(false), missingCount: signal(0),
    launcherIcon: () => 'install_mobile', launcherPalette: () => 'violet'
  };
  const policy = { activeVersionLabel: () => 'v1', activeRevision: signal<unknown>(null),
    prepareOpen: vi.fn(), loadConsent: vi.fn(), isPrivacyConsentCurrent: () => true };
  const help = { activeVersionLabel: () => 'help', hasActiveRevision: () => true, preloadAll: vi.fn() };
  const mingle = { openCurrentTable: vi.fn(), activate: vi.fn(), state: signal<{ tableNumber: number } | null>(null), visible: signal(false), attention: signal(false) };
  const activities = {
    eventChatSession: signal<unknown>(null), activitiesOpen: signal(false), activitiesPrimaryFilter: () => 'events',
    ensureEventChatPopupLoaded: vi.fn(), ensureEventMembersPopupLoaded: vi.fn(), ensureEventExplorePopupLoaded: vi.fn(),
    ensureActivitiesPopupLoaded: vi.fn(), ensureFeedbackPopupLoaded: vi.fn(), openActivities: vi.fn(),
    stackedEventChatSession: () => 'chat', stackedEventChatHeader: () => 'header', closeStackedEventChat: vi.fn()
  };
  const resource = {
    popupContextRef: signal<unknown>(null), assetExplorePopupRef: signal<unknown>(null), supplyPopupRef: signal<unknown>(null),
    assetExploreOnlyRef: signal(false), ensureEventResourcePopupLoaded: vi.fn(),
    ensureEventResourceAssetExploreLoaded: vi.fn(), ensureEventSupplyContributionsPopupLoaded: vi.fn()
  };
  const editor = { isOpen: signal(false), ensureEventEditorPopupLoaded: vi.fn() };
  const asset = { showAssetForm: signal(false), openAssetPopup: vi.fn() };
  const assetPopup = { visible: signal(false), primaryVisibleRef: signal(false), ensureAssetPopupLoaded: vi.fn() };
  const invite = { activityInvitePopup: signal<unknown>(null), ensureAssetMemberPickerPopupLoaded: vi.fn() };
  const campaign = { count: () => 3, activityCampaign: signal<unknown>('old') };
  let route!: (event: NavigationStart | NavigationEnd) => void;
  const unsubscribe = vi.fn();
  const router = {
    url: '/entry', parseUrl: (url: string) => new DefaultUrlSerializer().parse(url),
    events: { subscribe: (handler: typeof route) => { route = handler; return { unsubscribe }; } }
  };
  const navigate = (url: string) => { route(new NavigationStart(1, url)); router.url = url; route(new NavigationEnd(1, url, url)); };
  const dialogs = new DialogStore();
  TestBed.configureTestingModule({ providers: [
    { provide: Router, useValue: router },
    { provide: SessionService, useValue: {
      session, currentSession: session, activeUserId: id, identity: computed(() => session()?.sessionId ?? null)
    } },
    { provide: AppRuntimeStore, useValue: { setOnlineState: (value: boolean) => online.set(value), isOnline: online, isDataSourceAvailable: available, getLoadingState: loaded,
      selectLoadingState: (key: string) => key === USER_PROFILE_SAVE_CONTEXT_KEY ? save : logout } },
    { provide: I18nService, useValue: { revision: () => 1, translate: (key: string) => key,
      translateParams: (key: string, params: { number: number }) => key + params.number } },
    { provide: WorkspaceUsersService, useValue: users },
    { provide: WorkspaceProfileStore, useValue: profileUi },
    { provide: WorkspaceUserProfileStore, useValue: profile },
    { provide: GroupWorkspaceStore, useValue: workspaces },
    { provide: AdminWorkspaceStore, useValue: admin },
    { provide: OperatorMenuStore, useValue: operator },
    { provide: MemberMenuStore, useValue: member },
    { provide: ActivityStore, useValue: activity },
    { provide: ActivityInvitePopupStore, useValue: invite },
    { provide: ActivitiesPopupStore, useValue: activities },
    { provide: AssetStore, useValue: asset },
    { provide: AssetPopupStore, useValue: assetPopup },
    { provide: SubEventResourcePopupStore, useValue: resource },
    { provide: EventEditorPopupStore, useValue: editor },
    { provide: CampaignsStore, useValue: campaign },
    { provide: ContentModerationStore, useValue: moderation },
    { provide: ContentModerationService, useValue: moderationService },
    { provide: AdminNotificationsService, useValue: { setWorkerActive: vi.fn() } },
    { provide: FollowingStore, useValue: following },
    { provide: FeedbackStore, useValue: feedback },
    { provide: PhotoFeedStore, useValue: photoFeed },
    { provide: CommunityCasesStore, useValue: { count: () => 1 } },
    { provide: CommunityGroupsStore, useValue: { counters: () => ({ hosting: 1, participation: 2 }) } },
    { provide: PaymentMethodsService, useValue: payment },
    { provide: WorkspaceDeploymentConfigurationService, useValue: deployment },
    { provide: NotificationCenterStore, useValue: notification },
    { provide: AppMenuDispatcher, useValue: { viewport: signal(null) } },
    { provide: ExplanationGuideService, useValue: guide },
    { provide: OverlayNavigationStore, useValue: overlay },
    { provide: PopupPresenceStore, useValue: popup },
    { provide: DialogStore, useValue: dialogs },
    { provide: AppSetupStore, useValue: app },
    { provide: HelpCenterService, useValue: help },
    { provide: PrivacyPolicyService, useValue: policy },
    { provide: TermsPolicyService, useValue: policy },
    { provide: PwaService, useValue: { offerInstallAfterLogin: vi.fn(), appVersionLabel: () => 'v1' } },
    { provide: MingleStore, useValue: mingle },
    ...[ContactChatAccessStore, EventSubeventsPopupStore, EventCheckoutSlotPickerStore, ServiceOfferingsStore, CommunityAnnouncementsStore, ImageGalleryStore,
      PaymentMethodsPopupStore, ShareTokensService, EventChatsService, AdminMenuStore].map(provide => ({ provide, useValue: {} }))
  ] });
  const menu = TestBed.runInInjectionContext(() => new SideMenuComponent());
  function login(url = '/game', person = user()) {
    navigate(url);
    active.set(person);
    session.set({ kind: 'demo', userId: person.id, sessionId: 'session' });
    TestBed.tick();
  }
  return { menu, active, account, id, session, loaded, save, logout, online, available, overrides, activity,
    profile, profileUi, users, group, workspaces, notification, moderation, moderationService, admin, following, feedback,
    photoFeed, deployment, payment, member, operator, overlay, popup, guide, app, policy, help, mingle, activities, resource,
    editor, asset, assetPopup, invite, campaign, navigate, dialogs, login, unsubscribe };
}

describe('Side menu runtime', () => {
  it('hydrates the active member and keeps notification counters scoped to the account', () => {
    const s = setup();
    TestBed.tick();
    expect(s.menu['avatarVisible']()).toBe(false);
    const owner = user('owner');
    owner.activities.notifications = 7;
    s.account.set(owner);
    s.login();
    expect(s.users.loadProfileExtById).toHaveBeenCalledOnce();
    expect(s.notification.initialize).toHaveBeenLastCalledWith('owner', 7, false);
    expect(s.menu['avatarBadgeCount']()).toBe(13);
    expect(s.menu['navigatorMenuValues']()).toMatchObject({ assets: 4, feedback: 5 });
    s.menu.ngOnDestroy();
    expect(s.unsubscribe).toHaveBeenCalledOnce();
  });
});

describe('Workspace counters', () => {
  it('updates the admin header and avatar together, counting blocked support cases once', () => {
    const s = setup();
    const admin = user('admin');
    admin.admin = true;
    Object.assign(admin.activities, { adminJobs: 4, adminMetrics: 5, chat: {
      supportCases: { pending: 1, warned: 2, picked: 3, blocked: 4, solved: 5, all: 15 }
    } });
    s.login('/admin', admin);
    expect(s.menu['adminNavigatorMenuValues']()).toEqual({
      adminModeration: 0, adminReports: 1, adminFeedback: 2, adminChat: 10, adminJobs: 4, adminMetrics: 5
    });
    expect(s.menu['avatarBadgeCount']()).toBe(22);
    s.moderation.forScope.mockReturnValue({ pendingCount: 6 });
    s.group.active.set({ groupId: 'park' });
    s.overrides.set({ chat: { supportCases: { pending: 1, picked: 0, blocked: 2, warned: 0 } }, adminJobs: 0, adminMetrics: 2 });
    expect(s.menu['adminNavigatorMenuValues']()).toMatchObject({ adminModeration: 6, adminChat: 3, adminJobs: 0, adminMetrics: 2 });
    expect(s.menu['avatarBadgeCount']()).toBe(14);
    expect(s.moderation.forScope).toHaveBeenLastCalledWith('park');
    expect(s.menu['navigatorHeaderCardModel']()?.editAriaLabel).toBe('open.admin.profile');
    s.menu.ngOnDestroy();
  });

  it('respects zeros from live updates and keeps the separate feedback attention badge', () => {
    const s = setup();
    const member = user();
    Object.assign(member.activities, { tickets: 4, event: { all: 9 }, paymentRefundsPending: 2, feedback: 6 });
    s.profile.activityMenuCounts.set({ events: 9, assets: 7 });
    s.login('/game', member);
    const payments = () => s.menu['navigatorMenuModel']().groups?.[0].items?.find(i => i.id === 'payment-history');
    expect(payments()?.counter).toBe(2);
    expect(s.menu['navigatorMenuValues']()).toEqual({ feedback: 5, events: 9, tickets: 4, assets: 7 });
    s.overrides.set({ tickets: 0, event: { all: 0 }, paymentRefundsPending: 0 });
    s.profile.activityMenuCounts.set({ events: 0, assets: 7 });
    expect(payments()?.counter).toBeUndefined();
    expect(s.menu['navigatorMenuValues']()).toEqual({ feedback: 5, events: 0, tickets: 0, assets: 7 });
    expect(s.menu['navigatorHeaderCardModel']()?.badgeLabel).toBe('75%');
    s.menu.ngOnDestroy();
  });
});

describe('Menu controls for each workspace', () => {
  it('uses the right content shortcuts, counters and column count for each product', () => {
    const s = setup();
    s.login();
    const items = () => s.menu['navigatorCommunityMenuModel']().groups[0].items;
    expect(items().map(i => i.id)).toEqual(['feed', 'followed', 'groups']);
    expect(items()[2].counter).toEqual({ value: 3, max: 99 });
    expect(s.menu['navigatorCommunityColumnCount']()).toBe(3);
    s.group.isWork.set(true);
    expect(items().at(-1)).toMatchObject({ id: 'campaigns', counter: { value: 3 } });
    s.group.isWork.set(false);
    s.group.isCommunity.set(true);
    expect(items().slice(-2).map(i => i.id)).toEqual(['cases', 'services']);
    expect(s.menu['navigatorCommunityColumnCount']()).toBe(5);
    expect(s.menu['workspaceTrigger']()).toMatchObject({ disabled: false, counter: { value: 13 } });
    s.loaded.set({ status: 'loading' });
    expect(s.menu['workspaceTrigger']().disabled).toBe(true);
    expect(s.menu['menuUiState']().showWorkspaceSelector).toBe(true);
    s.profile.datingLite.set(true);
    expect(s.menu['menuUiState']().showWorkspaceSelector).toBe(false);
    expect(s.menu['navigatorTableMenuModel']()).toBeNull();
    s.mingle.visible.set(true);
    expect(s.menu['mingleTableLabel']()).toBe('mingle.tables');
    s.mingle.state.set({ tableNumber: 4 });
    expect(s.menu['navigatorTableMenuModel']()?.groups?.[0].items?.[0].label).toBe('mingle.table.number4');
    expect(s.menu['impressionButton']()).toBeNull();
    s.profile.datingLite.set(false);
    expect(s.menu['impressionButton']()?.label).toContain('starter');
    s.profile.getUserImpressions.mockReturnValue({ score: 55 });
    s.active.set(user());
    expect(s.menu['impressionButton']()?.label).toContain('gold');
    s.menu.ngOnDestroy();
  });

  it('does not expose member panels before hydration and changes the header for privileged routes', () => {
    const s = setup();
    expect(s.menu['navigatorHeaderCardModel']()).toBeNull();
    expect(s.menu['impressionButton']()).toBeNull();
    expect(s.menu['navigatorMenuValues']()).toEqual({});
    expect(s.menu['navigatorMenuModel']().groups).toEqual([]);
    expect(s.menu['adminNavigatorMenuValues']()).toBeNull();
    expect(s.menu['adminNavigatorMenuModel']().groups?.some(g => g.id === 'admin-testing')).toBe(false);
    const person = user('admin-demo-one');
    Object.assign(person, { admin: true, activities: {}, completion: NaN });
    s.login('/admin', person);
    expect(s.menu['navigatorMenuValues']()).toMatchObject({ feedback: 0, tickets: 0 });
    expect(s.menu['adminNavigatorMenuValues']()).toMatchObject({ adminChat: 0, adminMetrics: 0, adminJobs: 0 });
    expect(s.menu['adminNavigatorMenuModel']().groups?.at(-1)?.id).toBe('admin-testing');
    expect(s.menu['impressionButton']()).toBeNull();
    s.available.set(false);
    expect(s.menu['navigatorHeaderCardModel']()).toMatchObject({ editDisabled: true });
    s.navigate('/operator');
    expect(s.menu['navigationGuideContext']()).toBe('operator.navigation');
    expect(s.menu['navigatorHeaderCardModel']()).toMatchObject({ badgeLabel: 'operator' });
    s.operator.open('community');
    expect(s.menu['operatorCommunityMenuModel']().groups?.[0].items?.[0].active).toBe(true);
    s.navigate('/game');
    expect(s.menu['navigatorHeaderCardModel']()?.badgeLabel).toBe('0%');
    s.menu.ngOnDestroy();
  });

  it('uses the selected mode and reports save failures while allowing offline changes', async () => {
    const s = setup();
    s.login();
    s.users.savingInterfaceMode.set(true);
    await s.menu['changeInterfaceMode'](1);
    expect(s.users.saveInterfaceMode).not.toHaveBeenCalled();
    s.users.savingInterfaceMode.set(false);
    s.users.saveInterfaceMode.mockResolvedValueOnce(false);
    await s.menu['changeInterfaceMode'](1);
    expect(s.menu['modeSaveFailed']()).toBe(true);
    s.online.set(false);
    s.available.set(false);
    await s.menu['changeInterfaceMode'](0);
    expect(s.menu['modeSaveFailed']()).toBe(false);
    expect(s.users.saveInterfaceMode.mock.calls).toEqual([['advanced', false], ['lite', true]]);
    s.menu.ngOnDestroy();
  });

  it('keeps the launcher rail mounted through menu and popup dismissal', () => {
    const s = setup();
    s.login();
    const visible = () => s.menu['avatarVisible']();
    expect(visible()).toBe(true);
    s.menu['menuOpenRef'].set(true);
    s.menu['onCloseMenu']();
    expect(visible()).toBe(true);
    s.popup.visible.set(true);
    expect(visible()).toBe(true);
    s.popup.visible.set(false);
    expect(visible()).toBe(true);
    s.group.votingHome.set(true);
    expect(visible()).toBe(true);
    s.group.votingHome.set(false);
    s.navigate('/entry');
    expect(visible()).toBe(false);
  });

  it('opens the navigation overlay only when no popup covers it and unregisters its guide', () => {
    const s = setup();
    s.login();
    const open = () => { s.menu['menuOpenRef'].set(true); TestBed.tick(); };
    open();
    expect(s.guide.registerContext).toHaveBeenLastCalledWith('navigation.menu');
    expect(s.menu['avatarAriaLabel']()).toBe('menu.user.close.aria');
    s.overlay.register.mock.calls[0][0]();
    TestBed.tick();
    expect(s.overlay.unregister).toHaveBeenCalledWith(7);
    s.popup.visible.set(true);
    s.popup.topLayer.set(26000);
    open();
    expect(s.menu['isMenuOpen']()).toBe(false);
    expect(s.menu['floatingLauncherZIndex']()).toBe(26002);
    expect(s.notification.requestAttention).toHaveBeenCalledOnce();
    s.popup.visible.set(false);
    s.dialogs.openInfo('notice');
    open();
    expect(s.menu['isMenuOpen']()).toBe(false);
    s.dialogs.cancel();
    s.navigate('/admin');
    open();
    expect(s.guide.registerContext).toHaveBeenLastCalledWith('admin.navigation');
    s.menu.ngOnDestroy();
  });

  it('reflects unread, muted, location and offline attention in the header and floating launcher', () => {
    const s = setup();
    s.login();
    const bell = () => s.menu['navigatorHeaderActionMenuModel']().groups![0].items![0];
    const trigger = () => s.menu['notificationAttentionTrigger']();
    expect(trigger()).toMatchObject({ palette: 'violet', counter: null });
    s.notification.unreadCount.set(4);
    s.notification.attentionVisible.set(true);
    s.guide.enabled.set(false);
    expect(bell()).toMatchObject({ palette: 'violet', counter: { value: 4 } });
    expect(s.menu['notificationAttentionVisible']()).toBe(true);
    s.notification.muted.set(true);
    expect(bell().icon).toBe('notifications_off');
    expect(s.menu['notificationAttentionVisible']()).toBe(false);
    s.notification.muted.set(false);
    s.notification.attentionVisible.set(false);
    s.account.set(Object.assign(user(), { locationCoordinates: undefined }));
    expect(bell().ariaLabel).toContain('game.location.required.title');
    s.account.set(user());
    s.online.set(false);
    s.notification.permissionBusy.set(true);
    expect(bell()).toMatchObject({ icon: 'cloud_off', progress: { state: 'loading' } });
    expect(trigger()).toMatchObject({ palette: 'offline', counter: { value: 4 } });
    expect(s.menu['notificationAttentionVisible']()).toBe(true);
    s.menu['offlineAttentionDismissed'].set(true);
    expect(s.menu['notificationAttentionVisible']()).toBe(false);
    s.menu.ngOnDestroy();
  });
});

describe('Live menu updates', () => {
  const snapshot = {
    userId: 'member', counters: { notifications: 5, tickets: 4 }, feedCounters: { unread: 2 },
    following: { eventCount: 6 }, profileStatus: 'active', paymentCardsAvailable: true,
    paymentCurrencies: ['EUR'], paymentExchangeRates: { EUR: 1 }, paymentSummaryCurrency: 'EUR',
    contentModeration: { pendingCount: 2 }, locationCoordinates: { latitude: 3, longitude: 4 },
    notificationDevices: []
  };

  it('keeps the bell independent of the profile counters and passes their original revisions', async () => {
    const s = setup();
    s.login();
    s.users.pollUserRealtimeSnapshot.mockResolvedValue(snapshot);
    await s.menu['runUserRealtimeLongPollTick']('member');
    expect(s.users.pollUserRealtimeSnapshot).toHaveBeenCalledWith('member', 'cursor');
    expect(s.notification.applyRealtimeUnreadCount).toHaveBeenCalledWith('notifications', 5);
    expect(s.profile.applyUserRealtimeSnapshot).toHaveBeenCalledWith('member',
      { ...snapshot, counters: { tickets: 4 } }, 'counter');
    expect(s.profile.applyUserRealtimeLocation).toHaveBeenCalledWith('member', snapshot.locationCoordinates, 'location');
    expect(s.following.applySnapshot).toHaveBeenCalledWith('member', snapshot.following, 1);
    expect(s.feedback.applyRealtimeCounters).toHaveBeenCalledWith('member', snapshot.counters, 2);
    expect(s.payment.applyDisplayExchangeRates).toHaveBeenCalledWith({ EUR: 1 }, 'EUR');
    expect(s.photoFeed.applyCounters).toHaveBeenCalledWith('member', { unread: 2 });
    expect(s.moderation.apply).toHaveBeenCalledWith(snapshot.contentModeration);
    s.menu.ngOnDestroy();
  });

  it('keeps the visible popup state and forwards only inactive activity counters behind it', async () => {
    const s = setup();
    s.login();
    s.popup.visible.set(true);
    s.users.pollUserRealtimeSnapshot.mockResolvedValueOnce(snapshot)
      .mockResolvedValueOnce({ ...snapshot, counters: { tickets: 0 } });
    await s.menu['runUserRealtimeLongPollTick']('member');
    expect(s.activity.applyInactiveActivitiesCounterSnapshot).not.toHaveBeenCalled();
    s.activities.activitiesOpen.set(true);
    await s.menu['runUserRealtimeLongPollTick']('member');
    expect(s.activity.applyInactiveActivitiesCounterSnapshot).toHaveBeenCalledWith('counter', { tickets: 0 }, 'events');
    expect(s.profile.applyUserRealtimeSnapshot).not.toHaveBeenCalled();
    expect(s.notification.applyRealtimeUnreadCount.mock.calls).toEqual([['notifications', 5]]);
    s.menu.ngOnDestroy();
  });

  it('ignores missing, aborted and previous-profile replies and releases the pending flag on failure', async () => {
    const s = setup();
    s.login();
    const tick = (id = 'member', signal?: AbortSignal) => s.menu['runUserRealtimeLongPollTick'](id, signal);
    const abort = new AbortController();
    await tick('');
    await tick('member', AbortSignal.abort());
    expect(s.users.pollUserRealtimeSnapshot).not.toHaveBeenCalled();
    s.users.pollUserRealtimeSnapshot.mockResolvedValueOnce(null).mockResolvedValue(snapshot);
    await tick();
    const cancelled = tick('member', abort.signal);
    abort.abort();
    await cancelled;
    const pending = tick();
    s.id.set('new');
    await pending;
    expect(s.moderation.apply).not.toHaveBeenCalled();
    expect(s.notification.applyRealtimeUnreadCount).not.toHaveBeenCalled();
    s.users.pollUserRealtimeSnapshot.mockRejectedValueOnce(new Error('offline'));
    await expect(tick('new')).rejects.toThrow('offline');
    expect(s.profile.setUserRealtimePollInFlight).toHaveBeenLastCalledWith(false);
    s.menu.ngOnDestroy();
  });

  it('polls the active profile once immediately and cancels future ticks on teardown', async () => {
    vi.useFakeTimers();
    const s = setup();
    try {
      s.users.realtimePollIntervalMs = () => 1000;
      s.menu['activateUserRealtimeLongPoll']('');
      s.menu['activateUserRealtimeLongPoll']('other');
      s.login();
      await vi.advanceTimersByTimeAsync(1);
      expect(s.users.pollUserRealtimeSnapshot.mock.calls).toEqual([['member', 'cursor']]);
      s.menu.ngOnDestroy();
      await vi.advanceTimersByTimeAsync(3000);
      expect(s.users.pollUserRealtimeSnapshot).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not show a previous workspace save error after a switch', async () => {
    const s = setup();
    s.login();
    s.users.saveInterfaceMode.mockResolvedValueOnce(false);
    const pending = s.menu['changeInterfaceMode'](1);
    s.id.set('new');
    await pending;
    expect(s.menu['modeSaveFailed']()).toBe(false);
    s.menu.ngOnDestroy();
  });
});

describe('Profile avatar', () => {
  it('continues the shell timer, handles missing bindings and recovers after an overdue load', () => {
    vi.useFakeTimers();
    const s = setup();
    try {
      const avatar = () => s.menu['avatarMenuItems']()[0];
      expect(avatar()).toMatchObject({ disabled: true, progress: null });
      expect(s.menu['avatarLoadError']()).toBe(false);
      s.menu.avatarLoadStartedAt = 0;
      expect(s.menu['initialAvatarLoadTiming']().durationMs).toBe(3000);
      s.menu.avatarLoadStartedAt = Date.now() - 1500;
      s.profileUi.bindings.set(null);
      s.loaded.set({ status: 'idle' });
      s.login();
      expect(avatar()).toMatchObject({ icon: 'schedule', progress: { state: 'loading', durationMs: 1500 } });
      s.profileUi.bindings.set({});
      TestBed.tick();
      expect(avatar().disabled).toBe(true);
      vi.advanceTimersByTime(3001);
      expect(avatar().progress).toMatchObject({ state: 'error' });
      s.loaded.set({ status: 'loading' });
      TestBed.tick();
      expect(s.menu['avatarAriaLabel']()).toBe('game.profile.load.failed.title');
      s.loaded.set({ status: 'success' });
      TestBed.tick();
      expect(avatar()).toMatchObject({ disabled: false, imageFallback: 'A', counter: { value: 13 }, progress: null });
      expect(s.menu['avatarAriaLabel']()).toBe('menu.user.open.aria');
      s.loaded.set({ status: 'loading' });
      TestBed.tick();
      s.loaded.set({ status: 'timeout' });
      TestBed.tick();
      expect(avatar()).toMatchObject({ icon: 'person_off', progress: { state: 'error' } });
      s.loaded.set({ status: 'error' });
      expect(s.menu['avatarLoadError']()).toBe(true);
      s.navigate('/entry');
      TestBed.tick();
      expect(s.menu['userMenuLoadOverdueRef']()).toBe(false);
    } finally {
      s.menu.ngOnDestroy();
      vi.useRealTimers();
    }
  });

  it('allows the cached profile offline and exposes save and logout progress separately', () => {
    const s = setup();
    s.login('/game', Object.assign(user(), { gender: 'man' }));
    const avatar = () => s.menu['avatarMenuItems']()[0];
    const title = () => s.menu['profileSaveAvatarTitle']();
    expect(title()).toBeNull();
    s.workspaces.avatarBadgeCount.set(0);
    s.loaded.set({ status: 'error' });
    s.online.set(false);
    expect(avatar()).toMatchObject({ palette: 'blue', counter: null, disabled: false, progress: null });
    s.save.set({ status: 'loading' });
    expect(avatar()).toMatchObject({ icon: 'schedule', ariaLabel: 'saving.profile' });
    expect(title()).toBe('saving.profile');
    expect(s.menu['showProfileSaveRing']()).toBe(true);
    s.save.set({ status: 'error' });
    expect(avatar().ariaLabel).toBe('profile.save.failed.title');
    expect(title()).toBe('profile.save.failure.title');
    expect(s.menu['navigatorHeaderCardModel']()?.ringState).toBe('error');
    s.save.set({ status: 'timeout' });
    expect(title()).toBe('profile.save.timed.out');
    expect(s.menu['showProfileSaveRing']()).toBe(true);
    s.save.set({ status: 'success' });
    expect(s.menu['showProfileSaveRing']()).toBe(false);
    s.logout.set({ status: 'loading' });
    expect(title()).toBe('session.logout.loading');
    s.active.set(null);
    expect(avatar().disabled).toBe(true);
    s.menu.ngOnDestroy();
  });

  it('uses the authenticated preview until a different profile image loads', () => {
    const s = setup();
    s.login();
    const preview = 'data:image/png;base64,AAAA';
    const auth = { kind: 'authenticated', avatarImageUrl: 'old.jpg', sessionId: 'session',
      profile: { id: 'member' }, expiresAt: '', accessToken: 'token' } as AppSession;
    s.loaded.set({ status: 'loading' });
    s.session.set(auth);
    const image = () => s.menu['avatarMenuItems']()[0].imageUrl;
    expect(image()).toContain('old.jpg');
    s.session.set(Object.assign({}, auth, { avatarImageDataUrl: preview }));
    expect(image()).toBe(preview);
    s.loaded.set({ status: 'success' });
    s.active.set(Object.assign(user(), { images: ['old.jpg'] }));
    expect(image()).toBe(preview);
    s.active.set(Object.assign(user(), { images: ['new.jpg'] }));
    expect(image()).toContain('new.jpg');
    s.menu.ngOnDestroy();
  });
});

describe('Menu popup loading', () => {
  it('loads the requested editor, member list and explore screens', () => {
    const s = setup();
    s.login();
    const request = (value: Parameters<MemberMenuStore['requestActivitiesNavigation']>[0]) => {
      s.member.requestActivitiesNavigation(value);
      TestBed.tick();
    };
    request({ type: 'eventEditorCreate', target: 'hosting' });
    request({ type: 'eventEditor', target: 'events', eventId: 'event', readOnly: true });
    expect(s.editor.ensureEventEditorPopupLoaded).toHaveBeenCalledTimes(2);
    request({ type: 'members', ownerId: 'a' });
    request({ type: 'eventEditorMembers', ownerId: 'b' });
    expect(s.activities.ensureEventMembersPopupLoaded).toHaveBeenCalledTimes(2);
    request({ type: 'eventCheckoutDraft', sourceId: 'a' });
    request({ type: 'eventExplore' });
    expect(s.activities.ensureActivitiesPopupLoaded).toHaveBeenCalledTimes(2);
    expect(s.activities.ensureEventExplorePopupLoaded).toHaveBeenCalledTimes(2);
    s.activities.eventChatSession.set({});
    request({ type: 'assetExplore' });
    expect(s.resource.ensureEventResourcePopupLoaded).not.toHaveBeenCalled();
    s.activities.eventChatSession.set(null);
    TestBed.tick();
    expect(s.resource.ensureEventResourcePopupLoaded).toHaveBeenCalledOnce();
    s.menu.ngOnDestroy();
  });

  it('loads chat resources after the chat closes and skips supply contributions in explore-only mode', () => {
    const s = setup();
    s.login();
    s.activities.eventChatSession.set({});
    s.resource.popupContextRef.set({ origin: 'chat' });
    s.resource.assetExplorePopupRef.set({});
    s.resource.assetExploreOnlyRef.set(true);
    s.resource.supplyPopupRef.set({});
    TestBed.tick();
    expect(s.activities.ensureEventChatPopupLoaded).toHaveBeenCalledOnce();
    expect(s.resource.ensureEventResourceAssetExploreLoaded).not.toHaveBeenCalled();
    s.menu['stackedEventChatPopupInputs']().closeHostedChat();
    expect(s.activities.closeStackedEventChat).toHaveBeenCalledOnce();
    s.activities.eventChatSession.set(null);
    TestBed.tick();
    expect(s.resource.ensureEventResourceAssetExploreLoaded).toHaveBeenCalledOnce();
    expect(s.resource.ensureEventSupplyContributionsPopupLoaded).not.toHaveBeenCalled();
    s.resource.assetExploreOnlyRef.set(false);
    TestBed.tick();
    expect(s.resource.ensureEventSupplyContributionsPopupLoaded).toHaveBeenCalledOnce();
    s.menu.ngOnDestroy();
  });

  it('consumes navigator requests, clears the previous campaign and keeps the selected filters', () => {
    const s = setup();
    s.login();
    s.member.openNavigatorActivitiesRequest('chats', undefined, { adminServiceOnly: true });
    s.member.openNavigatorAssetRequest('Ticket');
    s.member.openNavigatorFeedbackRequest();
    TestBed.tick();
    expect(s.campaign.activityCampaign()).toBeNull();
    expect(s.activities.openActivities).toHaveBeenCalledWith('chats', undefined, undefined, { adminServiceOnly: true });
    expect(s.asset.openAssetPopup).toHaveBeenCalledWith('Ticket');
    expect(s.assetPopup.primaryVisibleRef()).toBe(true);
    expect(s.member.navigatorAssetRequest()).toBeNull();
    expect(s.member.navigatorActivitiesRequest()).toBeNull();
    expect(s.activities.ensureFeedbackPopupLoaded).toHaveBeenCalledOnce();
    s.menu.ngOnDestroy();
  });

  it('loads each visible profile panel, invitation picker and asset form on demand', () => {
    const s = setup();
    s.login();
    s.profileUi.profileEditorOpen.set(true);
    s.profileUi.impressionsPopupOpen.set(true);
    s.profileUi.profileViewOpen.set(true);
    s.profileUi.contactsPopupOpen.set(true);
    s.activities.activitiesOpen.set(true);
    s.invite.activityInvitePopup.set({ ownerId: 'member' });
    s.editor.isOpen.set(true);
    s.asset.showAssetForm.set(true);
    TestBed.tick();
    expect(s.profileUi.ensureProfileEditorLoaded).toHaveBeenCalledOnce();
    expect(s.profileUi.ensureImpressionsPopupLoaded).toHaveBeenCalledOnce();
    expect(s.profileUi.ensureProfileViewPopupLoaded).toHaveBeenCalledOnce();
    expect(s.profileUi.ensureContactsPopupLoaded).toHaveBeenCalledOnce();
    expect(s.activities.ensureActivitiesPopupLoaded).toHaveBeenCalledOnce();
    expect(s.editor.ensureEventEditorPopupLoaded).toHaveBeenCalledOnce();
    expect(s.invite.ensureAssetMemberPickerPopupLoaded).toHaveBeenCalledOnce();
    expect(s.assetPopup.ensureAssetPopupLoaded).toHaveBeenCalledOnce();
    s.menu['profileEditorLoadingModel'].onClose?.(new Event('close'));
    expect(s.profileUi.closeProfileEditor).toHaveBeenCalledOnce();
    s.menu['openCurrentMingleTable'](new Event('click'));
    expect(s.mingle.openCurrentTable).toHaveBeenCalledOnce();
    s.menu['openAppSetup']();
    expect(s.app.open).toHaveBeenCalledOnce();
    s.menu.ngOnDestroy();
  });
});

describe('Menu lifecycle', () => {
  it('handles browser connectivity and Escape while the editor is loading', () => {
    const s = setup();
    const fixture = TestBed.createComponent(SideMenuComponent);
    window.dispatchEvent(new Event('offline'));
    expect(s.online()).toBe(false);
    window.dispatchEvent(new Event('online'));
    expect(s.online()).toBe(true);
    s.profileUi.profileEditorOpen.set(true);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(s.profileUi.closeProfileEditor).toHaveBeenCalledOnce();
    fixture.destroy();
    s.menu.ngOnDestroy();
  });

  it('clears attention on reconnect and disables actions while the HTTP backend is unavailable', () => {
    const original = environment.activitiesDataSource;
    const s = setup();
    try {
      environment.activitiesDataSource = 'http';
      s.login();
      reportBackendStatus(503);
      TestBed.tick();
      expect(s.menu['serverActionsUnavailable']()).toBe(true);
      s.menu['offlineAttentionDismissed'].set(true);
      reportBackendStatus(200);
      TestBed.tick();
      expect(s.menu['offlineAttentionDismissed']()).toBe(false);
      expect(s.menu['serverActionsUnavailable']()).toBe(false);
    } finally {
      environment.activitiesDataSource = original;
      reportBackendStatus(200);
      s.menu.ngOnDestroy();
    }
  });

  it('ignores a pending moderation result from a previous admin', async () => {
    const s = setup();
    s.login('/admin');
    s.moderationService.snapshot.mockResolvedValueOnce({ pendingCount: 6 }).mockResolvedValueOnce({ pendingCount: 1 });
    s.group.active.set({ groupId: 'old' });
    s.admin.dashboard.set({ activeAdmin: { id: 'alice' } });
    TestBed.tick();
    s.group.active.set({ groupId: 'new' });
    s.admin.dashboard.set({ activeAdmin: { id: 'bob' } });
    TestBed.tick();
    await Promise.resolve();
    expect(s.moderation.apply.mock.calls).toEqual([[{ pendingCount: 1 }, 'new']]);
    s.moderationService.snapshot.mockRejectedValueOnce(new Error('offline'));
    s.group.active.set(null);
    TestBed.tick();
    await Promise.resolve();
    expect(s.moderation.apply).toHaveBeenCalledOnce();
    s.menu.ngOnDestroy();
  });

  it('checks the revision only once per account and opens privacy from the setup request', () => {
    const s = setup();
    const revision = { id: 'privacy', version: 3 };
    s.policy.activeRevision.set(revision);
    s.login();
    s.app.privacyRequested.set(true);
    s.policy.activeRevision.set({ ...revision });
    TestBed.tick();
    expect(s.policy.loadConsent.mock.calls).toEqual([['member', 'privacy', 3]]);
    expect(s.app.privacyRequested()).toBe(false);
    expect(s.profileUi.openSettingsPopup).toHaveBeenCalledWith('privacy');
    s.navigate('/admin');
    s.session.set(null);
    TestBed.tick();
    s.policy.activeRevision.set({ ...revision, version: 4 });
    TestBed.tick();
    expect(s.policy.loadConsent).toHaveBeenLastCalledWith('member', 'privacy', 4);
    s.menu.ngOnDestroy();
  });

  it('supports a session before the profile ID is available and disables polling after sign out', () => {
    const s = setup();
    s.navigate('/game');
    s.session.set({ kind: 'authenticated', sessionId: 'boot', profile: { id: '' } } as AppSession);
    TestBed.tick();
    expect(s.users.loadProfileExtById).toHaveBeenCalledWith(undefined);
    expect(s.menu['userRealtimePollIntervalMs']()).toBe(0);
    s.session.set(null);
    TestBed.tick();
    expect(s.menu['userRealtimePollIntervalMs']()).toBe(0);
    s.menu.ngOnDestroy();
  });

  it('recovers before timeout and reuses the active profile when dismissing impressions without an owner', () => {
    const s = setup();
    s.loaded.set({ status: 'loading' });
    s.login('/game', Object.assign(user(), { gender: 'woman', initials: undefined }));
    s.loaded.set({ status: 'success' });
    TestBed.tick();
    expect(s.menu['avatarMenuItems']()[0]).toMatchObject({ palette: 'pink', imageFallback: '' });
    s.loaded.set({ status: 'error' });
    TestBed.tick();
    expect(s.menu['avatarLoadError']()).toBe(true);
    s.menu['closeImpressionsPopup']();
    s.profileUi.impressionsPopupUserId.set('owner');
    s.menu['closeImpressionsPopup']();
    expect(s.profile.markUserRealtimeImpressionsClosed.mock.calls).toEqual([['member'], ['owner']]);
    s.menu['openAccountConfirmation']('logout');
    expect(s.dialogs.dialog()?.title).toBe('logout.question');
    s.dialogs.cancel();
    s.menu['openAccountConfirmation']('delete-account');
    expect(s.dialogs.dialog()?.message).toBe('this account');
    s.menu.ngOnDestroy();
  });

  it('forwards global popup events only while the menu is mounted', () => {
    const s = setup();
    const request = vi.spyOn(s.member, 'requestActivitiesNavigation');
    const fixture = TestBed.createComponent(SideMenuComponent);
    const open = () => window.dispatchEvent(new CustomEvent('openFeaturePopup', { detail: { type: 'eventExplore' } }));
    open();
    expect(request).toHaveBeenCalledWith({ type: 'eventExplore' });
    fixture.destroy();
    open();
    expect(request).toHaveBeenCalledOnce();
    s.menu.ngOnDestroy();
  });

  it('loads each globally requested feature once through the navigation store', () => {
    const s = setup();
    s.login();
    const open = (type: string) => {
      s.menu['onGlobalPopupRequest'](new CustomEvent('openFeaturePopup', { detail: { type } }));
      TestBed.tick();
    };
    open('unknown');
    expect(s.member.activitiesNavigationRequest()).toBeNull();
    open('eventExplore');
    expect(s.member.activitiesNavigationRequest()).toEqual({ type: 'eventExplore' });
    open('eventEditor');
    expect(s.member.activitiesNavigationRequest()).toEqual({ type: 'eventEditorCreate', target: 'events' });
    expect(s.activities.ensureEventExplorePopupLoaded).toHaveBeenCalledOnce();
    expect(s.editor.ensureEventEditorPopupLoaded).toHaveBeenCalledOnce();
    s.menu.ngOnDestroy();
  });
});

it('loads the deferred notification and gallery components without opening either on startup', async () => {
  const s = setup();
  const closed = () => null;
  Object.assign(s.profileUi, { impressionsPopupComponent: closed, profileViewPopupComponent: closed, contactsPopupComponent: closed });
  Object.assign(s.activities, {
    eventMembersPopupComponent: closed, activitiesPopupComponent: closed, eventExplorePopupComponent: closed,
    eventChatPopupComponent: closed, feedbackPopupComponent: closed, feedbackRatedDetailPopupComponent: closed
  });
  Object.assign(s.invite, { assetMemberPickerPopupComponent: closed, externalInvite: closed });
  Object.assign(s.editor, { eventEditorPopupComponent: closed });
  Object.assign(s.assetPopup, { assetPopupComponent: closed });
  Object.assign(s.photoFeed, { userId: closed });
  Object.assign(s.campaign, { session: closed, editor: closed, historyTarget: closed });
  Object.assign(s.feedback, { opened: closed });
  Object.assign(TestBed.inject(ImageGalleryStore), { request: closed });
  Object.assign(TestBed.inject(PaymentMethodsPopupStore), { component: closed });
  Object.assign(TestBed.inject(CommunityGroupsStore), { openUserId: closed, moderationContext: closed });
  Object.assign(TestBed.inject(CommunityCasesStore), { session: closed });
  Object.assign(TestBed.inject(ServiceOfferingsStore), { session: closed });
  Object.assign(TestBed.inject(EventCheckoutSlotPickerStore), { popup: closed });

  const fixture = TestBed.createComponent(SideMenuComponent);
  fixture.detectChanges();
  const selectors = 'app-notification-center-popup, app-image-gallery-popup';
  expect(fixture.nativeElement.querySelector(selectors)).toBeNull();
  const [, notifications, gallery] = await fixture.getDeferBlocks();
  await notifications.render(DeferBlockState.Complete);
  await gallery.render(DeferBlockState.Complete);
  expect(fixture.nativeElement.querySelectorAll(selectors)).toHaveLength(2);
  expect(fixture.nativeElement.querySelector('app-popup')).toBeNull();
  fixture.destroy();
  s.menu.ngOnDestroy();
});
