import { LauncherMotionDirective } from './launcher-motion.directive';
import { activitySections } from '../../converters/activity/activity-primary-menu.converter';
import { ProfileSupportPopupComponent } from '../../../../profile/components/settings-popups/profile-support-popup.component';
import { WorkspaceNotificationActions } from '../notification-center-popup/workspace-notification-actions';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { type HelpCenterRevisionDto } from '@fssrepository/myscoutee-base/app/shared/core/contracts/content/content.interface';
import ADMIN_NAVIGATION from './admin-navigation.json';
import { ChangeDetectionStrategy } from '@angular/core';
import { FeedbackStore } from '../../context/stores/feedback/feedback.store';
import { EventCheckoutSlotPickerStore } from '../../context/stores/event/event-checkout-slot-picker.store';
import { ServiceOfferingsStore } from '../../context/stores/services/service-offerings.store';
import { CommunityAnnouncementsStore } from '../../context/stores/community/community-announcements.store';
import { CommunityCasesStore } from '../../context/stores/community/community-cases.store';
import { CampaignsStore } from '../../context/stores/activity/campaigns.store';
import { ExplanationLauncherComponent } from '@fssrepository/myscoutee-base/app/shared/ui/components/explanation-popup/explanation-launcher.component';
import {
  FloatingLauncherComponent,
  OverlayNavigationStore,
  AppMenuDispatcher,
  type AppMenuPalette,
  ImageGalleryPopupComponent,
  ImageGalleryStore,
  type AppMenuDragPosition,
  type AppMenuItem,
  type AppMenuItemSelectEvent,
  type AppMenuModel,
  type AppMenuTrigger,
  type AppMenuValueMap,
  type HeaderCardModel,
  AppMenuComponent,
  HeaderCardComponent,
  UiPollCoordinator,
  UiTaskScheduler,
  DialogStore,
  PopupPresenceStore,
  PopupComponent,
  type PopupModel,
  IndicatorComponent,
  I18nPipe
} from '@fssrepository/myscoutee-components';

import { ShareTokensService } from '../../../core/base/services/content/share-tokens.service';
import { GroupWorkspaceStore } from '../../context/stores/community/group-workspace.store';

import { CommunityGroupsStore } from '../../context/stores/community/community-groups.store';
import { CommunityGroupsPopupComponent } from '../community-groups-popup/community-groups-popup.component';
import { ContentModerationStore } from '../../context/stores/content/content-moderation.store';
import { AdminNotificationsService } from '../../../core/base/services/administration/admin-notifications.service';
import { ContentModerationService } from '../../../core/base/services/content/content-moderation.service';
import { PhotoFeedStore } from '../../context/stores/content/photo-feed.store';
import { PhotoFeedPopupComponent } from '../photo-feed-popup/photo-feed-popup.component';

import { FollowingStore } from '../../context/stores/activity/following.store';
import { backendUnavailable } from '@fssrepository/myscoutee-base/app/shared/core/common/backend-connectivity';
import { AppSetupStore } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/app/app-setup.store';
import {
  CommonModule
} from '@angular/common';
import {
  Component,
  HostListener,
  Input,
  Injector,
  OnDestroy,
  computed,
  effect,
  inject,
  signal,
  untracked
} from '@angular/core';
import {
  MatIconModule
} from '@angular/material/icon';
import {
  NavigationEnd,
  Router,
  type UrlTree
} from '@angular/router';
import type { Subscription } from 'rxjs';

import { WorkspaceProfileHeaderCardConverter } from '../../converters/profile/workspace-profile-header-card.converter';
import { actionableSupportCount } from '../../context/stores/app/workspace-profile.utils';
import {
  ActivityUtils
} from '../../../core/base/activity-utils';
import {
  AssetPopupStore
} from '../../context/stores/asset/asset-popup.store';
import {
  ActivitiesPopupStore,
  eventChatHeaderStateFromChat,
  eventChatPopupRequestFromChat
} from '../../context/stores/activity/activities-popup.store';
import {
  EventEditorPopupStore
} from '../../context/stores/event/event-editor-popup.store';
import {
  AssetStore
} from '../../context/stores/asset/asset.store';
import {
  SubEventResourcePopupStore
} from '../../context/stores/event/sub-event-resource-popup.store';

import { PaymentMethodsService } from '../../../core/base/services/payments/payment-methods.service';
import { WorkspaceDeploymentConfigurationService } from '../../../core/base/services/platform/workspace-deployment-configuration.service';
import { HelpCenterService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/help-center.service';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import { PrivacyPolicyService, automaticPrivacyConsentEnabled } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/privacy-policy.service';
import { SessionService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/session.service';
import { EventChatsService } from '../../../core/base/services/chat/event-chats.service';
import { TermsPolicyService } from '../../../core/base/services/help/terms-policy.service';
import { USER_BY_ID_LOAD_CONTEXT_KEY, USER_LOGOUT_CONTEXT_KEY, USER_PROFILE_SAVE_CONTEXT_KEY } from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/account-actions';
import { WorkspaceUsersService } from '../../../core/base/services/accounts/workspace-users.service';

import type { UserDto } from '../../../core';
import * as AppConstants from '../../../core/common/workspace-constants';
import {
  ProfileSettingsPopupsComponent
} from '@fssrepository/myscoutee-base/app/profile/components/settings-popups/settings-popups.component';
import {
  WorkspaceProfileStore,
  type ProfileBindings
} from '../../context/stores/profile/workspace-profile.store';
import {
  impressionBadge,
  navigatorContentMenuItem,
  navigatorTableMenuModel
} from './side-menu-presenters';

import { APP_STORAGE_KEYS } from '@fssrepository/myscoutee-base/app/shared/core/common/storage-scope';
import { WorkspaceUserProfileStore } from '../../context/stores/profile/workspace-user-profile.store';
import { AppRuntimeStore } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/app/app-runtime.store';
import { ActivityStore } from '../../context/stores/activity/activity.store';
import { MemberMenuStore } from '../../context/stores/app/member-menu.store';
import { ActivityInvitePopupStore } from '../../context/stores/activity/activity-invite-popup.store';
import { AdminMenuStore } from '../../context/stores/admin/admin-menu.store';
import { AdminWorkspaceStore } from '../../context/stores/admin/admin-workspace.store';
import {
  OperatorMenuStore
} from '../../context/stores/operator/operator-menu.store';
import { isNavigatorHydrationRoute } from './navigator-hydration-route';
import { hasOperatorRole } from '@fssrepository/myscoutee-base/app/shared/core/common/user-role';
import { shouldApplyUserRealtimeDomainSnapshot } from './user-realtime-popup-policy';
import { NotificationCenterStore } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/notification/notification-center.store';

import { PaymentMethodsPopupStore } from '../../context/stores/payment/payment-methods-popup.store';
import { PwaService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/pwa.service';

import { installSessionActiveUserSync } from './session-active-user-sync';
import { MingleStore } from '../../context/stores/activity/mingle.store';
import { environment } from '../../../../../environments/environment';
import {
  NOTIFICATION_ACTIONS,
  NotificationCenterPopupComponent
} from '@fssrepository/myscoutee-base/app/shared/ui/components/notification-center-popup/notification-center-popup.component';

interface NavigatorAvatarState {
  badgeCount: number;
  imageUrl: string | null;
}

interface SideMenuUiState {
  open: boolean;
  showWorkspaceSelector: boolean;
}

type NavigatorAvatarMenuItemId = 'navigator-avatar';
type NavigatorAvatarMenuContext = { kind: 'toggle-menu' };
type NavigatorOperatorCommunityMenuItemId = 'operator-community';
type NavigatorMenuShortcutId =
  | 'feedback'
  | 'events'
  | 'payment-history'
  | 'assets'
  | 'tickets';

type NavigatorAdminMenuShortcutId =
  | 'adminModeration'
  | 'adminReports'
  | 'adminFeedback'
  | 'adminChat'
  | 'adminJobs'
  | 'adminParams'
  | 'adminPaymentSimulator'
  | 'adminPaymentAuthorizations'
  | 'adminContent'
  | 'adminArticle'
  | 'adminStats'
  | 'adminMetrics'
  | 'adminGraph';

type NavigatorSettingsMenuItemId =
  | 'permissions'
  | 'help'
  | 'feedback'
  | 'report-bugs'
  | 'privacy'
  | 'terms'
  | 'delete-account'
  | 'logout';

type NavigatorHeaderActionMenuItemId =
  | 'notifications'
  | 'explanations'
  | 'share'
  | 'settings'
  | NavigatorSettingsMenuItemId;

@Component({
  selector: 'app-side-menu',
  providers: [{ provide: NOTIFICATION_ACTIONS, useClass: WorkspaceNotificationActions }],
  standalone: true,
  imports: [
    LauncherMotionDirective,
    FloatingLauncherComponent,
    ExplanationLauncherComponent,
    ImageGalleryPopupComponent,
    PhotoFeedPopupComponent,
    CommunityGroupsPopupComponent,
    CommonModule,
    MatIconModule,
    AppMenuComponent,
    HeaderCardComponent,
    ProfileSettingsPopupsComponent,
    ProfileSupportPopupComponent,

    NotificationCenterPopupComponent,
    PopupComponent,
    IndicatorComponent,
    I18nPipe
  ],
  templateUrl: './side-menu.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './side-menu.component.scss'
})
export class SideMenuComponent implements OnDestroy {
  private navigatorMenuItem<T extends NavigatorAdminMenuShortcutId | NavigatorMenuShortcutId>(id: T, label: string, icon: string, palette: AppMenuItem<T>['palette'], ariaLabel: string, disabled: boolean): AppMenuItem<T> {
    return { id, label, icon, palette, ariaLabel, disabled };
  }

  protected readonly moderationStore = inject(ContentModerationStore);
  private readonly moderationService = inject(ContentModerationService);
  private readonly adminNotificationsService = inject(AdminNotificationsService);
  protected readonly followingStore = inject(FollowingStore);
  private static readonly ACCOUNT_REACTIVATION_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
  private static readonly ADMIN_SESSION_STORAGE_KEY = APP_STORAGE_KEYS.adminSession;
  private static readonly USER_MENU_LOAD_DURATION_MS = 3000;
  private readonly router = inject(Router);
  private readonly userProfileStore = inject(WorkspaceUserProfileStore);
  protected readonly runtimeStore = inject(AppRuntimeStore);
  private readonly activityStore = inject(ActivityStore);
  protected readonly memberMenuStore = inject(MemberMenuStore);
  private readonly sharedLinks = inject(ShareTokensService);
  protected readonly activityInviteStore = inject(ActivityInvitePopupStore);
  private readonly adminMenuStore = inject(AdminMenuStore);
  private readonly adminWorkspaceStore = inject(AdminWorkspaceStore);
  private readonly operatorMenuStore = inject(OperatorMenuStore);
  private readonly injector = inject(Injector);
  private readonly deploymentConfiguration = inject(WorkspaceDeploymentConfigurationService);
  private readonly paymentMethods = inject(PaymentMethodsService);
  protected readonly deploymentBranding = this.deploymentConfiguration.branding;
  protected readonly explanationGuide = inject(ExplanationGuideService);
  private readonly helpCenterService = inject(HelpCenterService);
  private readonly privacyPolicy = inject(PrivacyPolicyService);
  private readonly termsPolicy = inject(TermsPolicyService);
  private readonly i18n = inject(I18nService);
  protected readonly pwaService = inject(PwaService);
  protected readonly mingleStore = inject(MingleStore);
  private readonly menuViewport = inject(AppMenuDispatcher).viewport;
  protected readonly appSetupStore = inject(AppSetupStore);
  protected openAppSetup(): void {
    this.closeSideMenu();
    this.appSetupStore.open();
  }
  protected openCurrentMingleTable(event: Event): void {
    event.stopPropagation();
    void this.mingleStore.openCurrentTable();
  }
  protected readonly mingleTableLabel = computed(() => {
    this.i18n.revision();
    const tableNumber = this.mingleStore.state()?.tableNumber;
    return tableNumber == null
      ? this.i18n.translate('mingle.tables')
      : this.i18n.translateParams('mingle.table.number', { number: tableNumber });
  });
  protected readonly navigatorTableMenuModel = computed(() =>
    this.mingleStore.visible() && !this.isPrivilegedWorkspaceMode()
      ? navigatorTableMenuModel(this.mingleTableLabel(), this.mingleStore.attention(), this.menuViewport()?.right)
      : null);
  private readonly usersService = inject(WorkspaceUsersService);
  private readonly sessionService = inject(SessionService);
  private readonly chatsService = inject(EventChatsService);
  private readonly dialogStore = inject(DialogStore);
  protected readonly groupWorkspaces = inject(GroupWorkspaceStore);
  protected readonly workspaceTrigger = computed<AppMenuTrigger>(() => {
    const workspace = this.groupWorkspaces.context.active();
    return { ...this.groupWorkspaces.trigger(workspace), ariaLabel: 'groups.workspace.select', rotateIcon: false,
      counter: { value: this.groupWorkspaces.avatarBadgeCount(), max: 99 },
      layout: 'pill', disabled: ['idle', 'loading'].includes(this.activeUserLoadState().status) };
  });
  protected readonly workspaceItems = computed(() => this.groupWorkspaces.menuItems(this.groupWorkspaces.context.active()?.groupId ?? 'main'));
  protected readonly datingModeAvailable = this.userProfileStore.datingModeAvailable;
  protected readonly datingLite = this.userProfileStore.datingLite;
  protected readonly advancedBadgeCount = this.userProfileStore.advancedBadgeCount;
  protected readonly impressionButton = computed(() => {
    if (this.datingLite()) return null;
    const user = this.menuUser();
    if (!user || this.isAdminMode() || this.isOperatorMode()) return null;
    this.i18n.revision();
    const score = (this.userProfileStore.getUserImpressions(user.id) ?? user.impressions)?.score ?? 0;
    const badge = impressionBadge(score);
    const label = this.i18n.translate('open.impressions') + ' · ' + this.i18n.translate(badge.labelKey) + ' · ' + score;
    return { ...badge, label, disabled: this.isPrimaryMenuDisabled(user) };
  });
  protected readonly modeDisabled = computed(() => this.usersService.savingInterfaceMode()
    || this.groupWorkspaces.context.switching() || this.isBlockedUser()
    || (!this.connectionOffline() && this.serverActionsUnavailable()));
  protected readonly modeSaveFailed = signal(false);

  protected async changeInterfaceMode(value: number): Promise<void> {
    if (this.modeDisabled()) return;
    this.modeSaveFailed.set(false);
    const profileId = this.userProfileStore.activeUserId();
    const saved = await this.usersService.saveInterfaceMode(value === 1 ? 'advanced' : 'lite', this.connectionOffline());
    if (!saved && this.userProfileStore.activeUserId() === profileId) this.modeSaveFailed.set(true);
  }

  protected selectWorkspace(event: AppMenuItemSelectEvent): void {
    this.modeSaveFailed.set(false);
    void this.groupWorkspaces.select(event.id === 'main' ? null : event.id);
  }
  protected readonly notificationCenterStore = inject(NotificationCenterStore);
  protected readonly popupPresenceStore = inject(PopupPresenceStore);
  protected readonly paymentMethodsPopupStore = inject(PaymentMethodsPopupStore);
  private readonly pollCoordinator = inject(UiPollCoordinator);
  protected readonly profileStore = inject(WorkspaceProfileStore);
  protected readonly settingsAccountId = computed(() => this.groupWorkspaces.context.accountId(this.userProfileStore.activeUserId()));
  protected readonly profileEditorLoadingModel: PopupModel = {
    title: 'profile', ariaLabel: 'profile', size: 'wide', height: 'full', bodyLayout: 'fill',
    onClose: () => this.profileStore.closeProfileEditor()
  };
  protected readonly activitiesStore = inject(ActivitiesPopupStore);
  protected readonly assetPopupStore = inject(AssetPopupStore);
  private readonly assetStore = inject(AssetStore);
  protected readonly campaigns = inject(CampaignsStore);
  private readonly announcements = inject(CommunityAnnouncementsStore);
  protected readonly services = inject(ServiceOfferingsStore);
  protected readonly caseSlotPicker = inject(EventCheckoutSlotPickerStore);
  protected readonly feedbackStore=inject(FeedbackStore);
  protected readonly cases = inject(CommunityCasesStore);
  protected readonly communityGroups = inject(CommunityGroupsStore);
  protected readonly photoFeedStore = inject(PhotoFeedStore);
  protected readonly navigatorCommunityMenuModel = computed(() => {
    const groups = this.communityGroups.counters();
    const items = [
      navigatorContentMenuItem('feed', this.photoFeedStore.count()),
      navigatorContentMenuItem('followed', this.followingStore.state().eventCount),
      navigatorContentMenuItem('groups', groups.hosting + groups.participation)
    ];
    if (this.groupWorkspaces.context.isWork()) items.push(navigatorContentMenuItem('campaigns', this.campaigns.count()));
    if (this.groupWorkspaces.context.isCommunity()) {
      items.push(navigatorContentMenuItem('cases', this.cases.count()), navigatorContentMenuItem('services', 0));
    }
    return {
      groups: [{ id: 'community', label: 'navigator.community', icon: 'diversity_2', palette: 'lime', items }]
    } satisfies AppMenuModel;
  });
  protected readonly navigatorCommunityColumnCount = computed(() => this.navigatorCommunityMenuModel().groups[0].items.length);
  protected readonly imageGalleryStore = inject(ImageGalleryStore);
  protected readonly eventEditorStore = inject(EventEditorPopupStore);
  protected readonly subEventResourceStore = inject(SubEventResourcePopupStore);
  protected readonly stackedEventChatPopupInputs = computed(() => ({
    chatSession: this.activitiesStore.stackedEventChatSession(),
    chatHeader: this.activitiesStore.stackedEventChatHeader(),
    closeHostedChat: () => this.activitiesStore.closeStackedEventChat()
  }));
  private readonly notificationRouteUrl = signal(this.router.url);
  private openingNotificationChat = '';
  private openingNotificationMingleTable = '';
  private openingPartnerInvite = '';
  private readonly currentRoutePathRef = signal(ActivityUtils.normalizeRoutePath(this.router.url));
  private readonly menuOpenRef = signal(false);
  private readonly userMenuLoadOverdueRef = signal(false);
  private readonly activeUserLoadState = computed(() => this.isAdminWorkspaceRoute()
    ? this.runtimeStore.getLoadingState(USER_BY_ID_LOAD_CONTEXT_KEY) : this.usersService.profileExtLoadState());
  private readonly profileSaveLoadState = this.runtimeStore.selectLoadingState(USER_PROFILE_SAVE_CONTEXT_KEY);
  private readonly userLogoutLoadState = this.runtimeStore.selectLoadingState(USER_LOGOUT_CONTEXT_KEY);
  private readonly routerEventsSubscription: Subscription;
  private readonly hydrationRequestKeyRef = signal('');
  private readonly privacyConsentCheckKeyRef = signal('');
  private readonly profileBindings: ProfileBindings = {};
  private lastHandledActivitiesRequestMs = 0;
  private lastHandledAssetRequestMs = 0;
  private lastHandledFeedbackRequestMs = 0;
  private hydrationRequestVersion = 0;
  private realtimePollingUserId = '';
  private readonly userRealtimeScheduler = new UiTaskScheduler<string>({
    intervalMs: () => this.userRealtimePollIntervalMs(),
    state: () => this.userProfileStore.activeUserId().trim(),
    task: ({ state, signal }) => this.runUserRealtimeLongPollTick(state, signal),
    pollCoordinator: this.pollCoordinator,
    pollPriority: 'notification'
  });
  private privacyConsentCheckToken = 0;
  private userMenuLoadOverdueTimer: ReturnType<typeof setTimeout> | null = null;
  protected readonly avatarState = computed<NavigatorAvatarState>(() => {
    const user = this.userProfileStore.activeUserProfile();
    const session = this.sessionService.currentSession();
    const profileImage = ActivityUtils.firstImageUrl(user?.images);
    const previewMatches = session?.kind === 'authenticated'
      && (!this.canToggleAvatarMenu() || session.avatarImageUrl === profileImage);
    const previewImage = previewMatches
      ? session.avatarImageDataUrl ?? session.avatarImageUrl
      : undefined;
    return {
      badgeCount: this.resolveUserBadgeCount(user),
      imageUrl: ActivityUtils.mediaImageVariantUrl(previewImage ?? profileImage, 'small') || null
    };
  });
  protected readonly menuUiState = computed<SideMenuUiState>(() => ({
    open: this.menuOpenRef(),
    showWorkspaceSelector: this.groupWorkspaces.context.interfaceModeSwitchEnabled()
      && !this.isOperatorMode() && !this.datingLite()
      && this.workspaceItems().length > 1
  }));
  protected readonly floatingLauncherZIndex = computed(() =>
    Math.max(24060, this.popupPresenceStore.topLayer() + 2)
  );
  protected readonly avatarVisible = computed(() => {
    const path = this.currentRoutePathRef();
    const activeUserId = this.userProfileStore.activeUserId().trim();
    return Boolean(activeUserId) && path !== '/' && !path.startsWith('/entry');
  });
  protected readonly hasBindings = computed(() => this.profileStore.bindings() !== null);
  protected readonly initialAvatarLoadTiming = signal({ start: 100, durationMs: 3000 });

  @Input() set avatarLoadStartedAt(startedAt: number) {
    // The shell and lazy menu render the same loading avatar in succession.
    // Continue its existing CSS timeline instead of starting another full ring.
    const duration = SideMenuComponent.USER_MENU_LOAD_DURATION_MS;
    const remaining = startedAt > 0 ? Math.max(0, duration - (Date.now() - startedAt)) : duration;
    this.initialAvatarLoadTiming.set({
      start: 100 * Math.min(duration, remaining) / duration,
      durationMs: Math.max(1, Math.min(duration, remaining))
    });
  }
  protected readonly isMenuOpen = computed(() => this.menuUiState().open);
  protected readonly hasOfflineProfile = computed(() =>
    this.connectionOffline() && this.userProfileStore.activeUserProfile() !== null
  );
  protected readonly canToggleAvatarMenu = computed(() =>
    this.avatarVisible()
    && this.hasBindings()
    && (this.activeUserLoadState().status === 'success' || this.hasOfflineProfile())
  );
  protected readonly isProfileSaving = computed(() => this.profileSaveLoadState().status === 'loading');
  protected readonly hasProfileSaveError = computed(() => {
    const status = this.profileSaveLoadState().status;
    return status === 'error' || status === 'timeout';
  });
  protected readonly isLoggingOut = computed(() => this.userLogoutLoadState().status === 'loading');
  protected readonly isAvatarRingLoading = computed(() => this.isProfileSaving() || this.isLoggingOut());
  protected readonly showProfileSaveRing = computed(() => this.isAvatarRingLoading() || this.hasProfileSaveError());
  protected readonly profileSaveAvatarTitle = computed(() => {
    if (this.isLoggingOut()) {
      return this.i18n.translate('session.logout.loading');
    }
    if (this.isProfileSaving()) {
      return this.i18n.translate('saving.profile');
    }
    if (this.hasProfileSaveError()) {
      return this.profileSaveLoadState().status === 'timeout'
        ? this.i18n.translate('profile.save.timed.out')
        : this.i18n.translate('profile.save.failure.title');
    }
    return null;
  });
  protected readonly avatarLoading = computed(() => {
    if (!this.avatarVisible()) {
      return false;
    }
    if (!this.hasBindings()) {
      return true;
    }
    if (this.hasOfflineProfile()) {
      return this.isProfileSaving();
    }
    const status = this.activeUserLoadState().status;
    return status === 'idle' || status === 'loading' || this.isProfileSaving();
  });
  protected readonly avatarLoadError = computed(() => {
    if (!this.avatarVisible() || !this.hasBindings()) {
      return false;
    }
    if (this.hasOfflineProfile()) {
      return this.hasProfileSaveError();
    }
    const status = this.activeUserLoadState().status;
    return status === 'error' || status === 'timeout' || this.userMenuLoadOverdueRef() || this.hasProfileSaveError();
  });
  protected readonly showAvatarLoadRing = computed(() =>
    this.avatarVisible() && (this.groupWorkspaces.context.switching() || !this.canToggleAvatarMenu() || this.isProfileSaving() || this.hasProfileSaveError())
  );
  protected readonly avatarBadgeCount = computed(() =>
    this.canToggleAvatarMenu() ? this.avatarState().badgeCount : 0
  );
  protected readonly avatarAriaLabel = computed(() => {
    if (this.canToggleAvatarMenu() && this.isProfileSaving()) {
      return this.i18n.translate('saving.profile');
    }
    if (this.canToggleAvatarMenu() && this.hasProfileSaveError()) {
      return this.i18n.translate('profile.save.failed.title');
    }
    if (this.canToggleAvatarMenu()) {
      return this.isMenuOpen() ? this.i18n.translate('menu.user.close.aria') : this.i18n.translate('menu.user.open.aria');
    }
    if (this.avatarLoadError()) {
      return this.i18n.translate('game.profile.load.failed.title');
    }
    return this.i18n.translate('loading.profile');
  });
  protected readonly avatarMenuItems = computed<readonly AppMenuItem<NavigatorAvatarMenuItemId, NavigatorAvatarMenuContext>[]>(() => {
    const user = this.userProfileStore.activeUserProfile();
    const canToggle = this.canToggleAvatarMenu();
    const imageUrl = this.avatarState().imageUrl ?? '';
    const icon = this.avatarLoading() ? 'schedule' : this.avatarLoadError() ? 'person_off' : '';
    const badgeCount = this.avatarBadgeCount();
    return [{
      id: 'navigator-avatar',
      kind: 'action',
      layout: 'image',
      palette: canToggle && user?.gender === 'man' ? 'blue' : canToggle ? 'pink' : 'neutral',
      imageUrl,
      imageAlt: this.avatarAriaLabel(),
      imageFallback: !imageUrl && canToggle ? user?.initials ?? '' : '',
      icon,
      ariaLabel: this.avatarAriaLabel(),
      disabled: !canToggle,
      counter: canToggle && badgeCount > 0 ? { value: badgeCount, max: 9 } : null,
      progress: this.showAvatarLoadRing()
        ? {
            state: this.avatarLoadError() ? 'error' : 'loading',
            shape: 'circle',
            durationMs: this.initialAvatarLoadTiming().durationMs
          }
        : null,
      context: { kind: 'toggle-menu' }
    }];
  });
  protected readonly operatorCommunityMenuModel = computed<
    AppMenuModel<NavigatorOperatorCommunityMenuItemId>
  >(() => ({
    layout: 'grid',
    density: 'compact',
    groups: [{
      id: 'operator-community-launcher',
      items: [{
        id: 'operator-community',
        label: 'operator.community',
        icon: 'forum',
        palette: 'teal',
        active: this.operatorMenuStore.activePopup() === 'community',
        disabled: !this.canToggleAvatarMenu(),
        ariaLabel: 'operator.community.open'
      }]
    }]
  }));
  private readonly offlineAttentionDismissed = signal(false);
  protected readonly connectionOffline = computed(() => !this.runtimeStore.isOnline() || backendUnavailable());
  private readonly serverActionsUnavailable = computed(() => this.groupWorkspaces.context.switching() || !this.runtimeStore.isDataSourceAvailable()
    || this.userProfileStore.activeUserLocationMissing()
    || (environment.activitiesDataSource === 'http' && backendUnavailable()));
  protected readonly notificationAttentionVisible = computed(() =>
    !this.notificationCenterStore.muted() && !this.accountLocationMissing()
      && (this.notificationCenterStore.attentionVisible() || (this.connectionOffline()
        && !this.offlineAttentionDismissed() && !this.notificationCenterStore.isOpen()))
  );
  protected readonly notificationAttentionTrigger = computed<AppMenuTrigger>(() => {
    const unreadCount = this.notificationCenterStore.unreadCount();
    const offline = this.connectionOffline();
    return {
      id: 'notification-attention',
      icon: offline ? 'cloud_off' : 'notifications_active',
      palette: offline ? 'offline' : 'violet',
      action: 'custom',
      hideLabel: true,
      counter: unreadCount > 0 ? { value: unreadCount, max: 99 } : null,
      ariaLabel: this.notificationLauncherAriaLabel(unreadCount, false) + (offline ? ' — Offline' : '')
    };
  });
  protected readonly menuUser = this.userProfileStore.activeUserProfile;
  private readonly settingsMenuItems = computed(() => this.buildSettingsMenuItems());

  private buildSettingsMenuItems(): readonly AppMenuItem<NavigatorHeaderActionMenuItemId>[] {
    const setupCount = this.appSetupStore.missingCount();
    const items: AppMenuItem<NavigatorHeaderActionMenuItemId>[] = [];
    items.push({
      id: 'permissions',
      label: 'app.setup.title',
      icon: this.appSetupStore.launcherIcon(),
      palette: this.appSetupStore.launcherPalette(), surface: 'tinted',
      counter: setupCount > 0 ? { value: setupCount } : null,
      ariaLabel: 'app.setup.title'
    });
    if (!this.isPrivilegedWorkspaceMode()) {
      items.push({
        id: 'share',
        label: `Share ${this.deploymentBranding().productName}`,
        icon: 'share',
        ariaLabel: `Share ${this.deploymentBranding().productName}`
      });
    }
    items.push({
      id: 'help',
      label: 'help',
      icon: 'help_outline',
      counter: this.helpCenterService.activeVersionLabel(),
      disabled: !this.helpCenterService.hasActiveRevision(),
      ariaLabel: 'open.help'
    });
    if (!this.isPrivilegedWorkspaceMode()) {
      items.push({
        id: 'feedback',
        label: 'feedback.send.action',
        icon: 'feedback',
        ariaLabel: 'send.feedback'
      });
    }
    items.push(
      {
        id: 'report-bugs',
        label: 'report.bugs',
        icon: 'bug_report',
        counter: this.pwaService.appVersionLabel(),
        href: 'https://github.com/fssrepository/myscoutee-frontend/issues',
        target: '_blank',
        rel: 'noopener noreferrer',
        ariaLabel: 'bug.report.action'
      },
      {
        id: 'privacy',
        label: 'privacy',
        icon: 'policy',
        counter: this.privacyPolicy.activeVersionLabel(),
        ariaLabel: 'open.privacy'
      },
      {
        id: 'terms',
        label: 'terms',
        icon: 'rule',
        counter: this.termsPolicy.activeVersionLabel(),
        ariaLabel: 'open.terms'
      }
    );
    if (!this.isPrivilegedWorkspaceMode()) {
      items.push({
        id: 'delete-account',
        label: 'delete.account',
        icon: 'delete_forever',
        palette: 'danger',
        ariaLabel: 'delete.account'
      });
    }
    items.push({
      id: 'logout',
      label: 'logout',
      icon: 'logout',
      ariaLabel: 'logout'
    });
    return items;
  }

  private readonly accountLocationMissing = computed(() => {
    const user = this.userProfileStore.getUserProfile(this.settingsAccountId());
    return !!user && !this.isPrivilegedWorkspaceMode() && (!Number.isFinite(user.locationCoordinates?.latitude) || !Number.isFinite(user.locationCoordinates?.longitude));
  });
  protected readonly navigatorHeaderActionMenuModel = computed(() => this.buildNavigatorHeaderActionMenuModel());

  private buildNavigatorHeaderActionMenuModel(): AppMenuModel<NavigatorHeaderActionMenuItemId> {
    const notificationCount = this.notificationCenterStore.unreadCount();
    const notificationsMuted = this.notificationCenterStore.muted();
    const items: AppMenuItem<NavigatorHeaderActionMenuItemId>[] = [];
    {
      items.push({
        id: 'notifications',
        label: 'notifications',
        disabled: this.notificationCenterStore.permissionActionPending() || this.accountLocationMissing(),
        progress: { state: this.notificationCenterStore.permissionBusy() ? 'loading' : null },
        icon: this.connectionOffline() ? 'cloud_off' : this.accountLocationMissing() || notificationsMuted ? 'notifications_off' : 'notifications',
        palette: this.connectionOffline() ? 'offline' : this.accountLocationMissing() || notificationsMuted ? 'slate' : notificationCount > 0 ? 'violet' : 'neutral',
        counter: notificationCount > 0 ? { value: notificationCount, max: 99 } : null,
        counterTone: 'alert',
        ariaLabel: this.notificationLauncherAriaLabel(
          notificationCount,
          notificationsMuted
        ) + (this.connectionOffline() ? ' — Offline' : this.accountLocationMissing()
          ? ' — ' + this.i18n.translate('game.location.required.title') : '')
      });
    }
    {
      items.push(
        {
          id: 'explanations',
          label: 'explanations',
          icon: 'tips_and_updates',
          kind: 'toggle',
          checked: this.explanationGuide.enabled(),
          ariaLabel: this.explanationGuide.enabled() ? 'turn.explanations.off' : 'turn.explanations.on'
        }
      );
    }
    items.push({
      id: 'settings',
      label: 'settings',
      icon: 'settings',
      ariaLabel: this.isOperatorMode()
        ? 'operator.settings.menu.aria'
        : this.isAdminMode()
          ? 'open.admin.settings.menu'
          : 'open.settings.menu',
      items: this.settingsMenuItems()
    });
    return {
      groups: [
        {
          id: 'navigator-header-actions',
          items
        }
      ]
    };
  }

  protected readonly navigatorMenuValues = computed<AppMenuValueMap<NavigatorMenuShortcutId>>(() => {
    const user = this.menuUser();
    if (!user) {
      return {};
    }
    const overrides = this.activityStore.getUserCounterOverrides(user.id);
    const counts = this.userProfileStore.activityMenuCounts();
    return {
      feedback: user.admin ? overrides.feedback ?? user.activities?.feedback ?? 0 : this.feedbackStore.counters().attention,
      events: counts.events,
      assets: counts.assets,
      tickets: overrides.tickets ?? user.activities?.tickets ?? 0
    };
  });

  protected readonly adminNavigatorMenuValues = computed(() => {
    const user = this.menuUser();
    if (!user) return null;
    const reviews = this.adminWorkspaceStore.menuReviewCounts();
    const overrides = this.activityStore.getUserCounterOverrides(user.id);
    const counters = user.activities;
    return {
      adminModeration: this.moderationStore.forScope(this.groupWorkspaces.context.active()?.groupId)?.pendingCount ?? 0,
      adminReports: reviews.reports,
      adminFeedback: reviews.feedback,
      adminChat: actionableSupportCount(overrides.chat?.supportCases ?? counters?.chat?.supportCases),
      adminJobs: overrides.adminJobs ?? counters?.adminJobs ?? 0,
      adminMetrics: overrides.adminMetrics ?? counters?.adminMetrics ?? 0
    };
  });

  protected readonly navigatorMenuModel = computed<AppMenuModel<NavigatorMenuShortcutId>>(() => {
    const user = this.menuUser();
    if (!user) {
      return { groups: [] };
    }
    const primaryDisabled = this.isPrimaryMenuDisabled(user);
    const refunds = this.activityStore.getUserCounterOverrides(user.id).paymentRefundsPending ?? user.activities?.paymentRefundsPending;
    const model: AppMenuModel<NavigatorMenuShortcutId> = {
      groups: [
        {
          id: 'activities',
          label: 'activities',
          icon: 'local_activity',
          palette: 'blue',
          items: [
            this.navigatorMenuItem('events', 'events', activitySections.events.icon, activitySections.events.palette, 'open.events', primaryDisabled),
            this.navigatorMenuItem('assets', 'assets', activitySections.assets.icon, activitySections.assets.palette, 'assets', primaryDisabled),
            this.navigatorMenuItem('tickets', 'ticket', 'qr_code_2', 'neutral-strong', 'ticket', this.isBlockedUser(user)),
            {
              id: 'feedback',
              label: 'feedback.list.title',
              icon: 'rate_review',
              palette: 'purple',
              guideId: 'navigation-feedback',
              ariaLabel: 'open.feedback',
              disabled: primaryDisabled
            },
            {
              id: 'payment-history',
              label: 'payment.history.menu',
              icon: 'receipt_long',
              palette: 'red',
              counter: refunds || undefined,
              ariaLabel: 'payment.history.open',
              disabled: primaryDisabled
            }
          ]
        }
      ]
    };
    return model;
  });
  protected readonly adminNavigatorMenuModel = computed<AppMenuModel<NavigatorAdminMenuShortcutId>>(() => {
    const disabled = this.serverActionsUnavailable();
    const paymentSimulatorConfigUrl = `${environment.paymentSimulatorConfigUrl ?? ''}`.trim();
    const activeSession = this.sessionService.session();
    const activeUserId = activeSession?.kind === 'demo'
      ? activeSession.userId.trim()
      : '';
    const showPaymentSimulator = activeUserId.startsWith('admin-demo-');
    return {
      groups: [
        ...ADMIN_NAVIGATION.map(group => ({id: group.id, label: group.label, icon: group.icon, palette: group.palette as AppMenuPalette, items: group.items.map(([id, label, icon, palette, ariaLabel]) => this.navigatorMenuItem(id as NavigatorAdminMenuShortcutId, label, icon, palette as AppMenuPalette, ariaLabel, disabled))})),
        ...(showPaymentSimulator ? [{
          id: 'admin-testing',
          label: 'admin.testing',
          icon: 'science',
          palette: 'cyan' as const,
          items: [this.navigatorMenuItem('adminPaymentSimulator' as const, 'admin.payment.simulator', 'credit_card_gear', 'cyan' as const, 'admin.payment.simulator.open', disabled || !paymentSimulatorConfigUrl), this.navigatorMenuItem('adminPaymentAuthorizations' as const, 'admin.payment.simulator.3ds', 'verified_user', 'green' as const, 'admin.payment.simulator.authorization.open', disabled || !paymentSimulatorConfigUrl)]
        }] : [])
      ]
    };
  });
  protected readonly navigationGuideContext = computed(() => this.isOperatorMode() ? 'operator.navigation' : this.isAdminMode() ? 'admin.navigation' : 'navigation.menu');

  constructor() {
    effect(() => {
      if (this.canToggleAvatarMenu()) {
        // Later saves and workspace switches own fresh, independent actions.
        this.initialAvatarLoadTiming.set({ start: 100, durationMs: SideMenuComponent.USER_MENU_LOAD_DURATION_MS });
      }
    });
    const overlayNavigation = inject(OverlayNavigationStore);
    effect(onCleanup => {
      if (!this.isMenuOpen()) return;
      if (this.popupPresenceStore.visible() || this.dialogStore.dialog()) {
        // The lazy profile placeholder is replaced by a second popup surface.
        if (this.profileStore.profileEditorOpen() && !this.profileStore.profileEditorComponent()
            && !this.profileStore.profileEditorLoadFailed()) return;
        this.closeSideMenu();
        return;
      }
      const guideContext = this.navigationGuideContext();
      const unregisterGuide = untracked(() => this.explanationGuide.registerContext(guideContext));
      onCleanup(unregisterGuide);
      const token = overlayNavigation.register(() => this.closeSideMenu());
      onCleanup(() => overlayNavigation.unregister(token));
    });
    effect(() => this.moderationService.setWorkerActive(!!this.sessionService.session()));
    effect(() => this.adminNotificationsService.setWorkerActive(!!this.sessionService.session()));
    effect(() => {
      const adminId = this.adminWorkspaceStore.dashboard()?.activeAdmin.id;
      this.moderationStore.clearGlobal();
      const groupId = this.groupWorkspaces.context.active()?.groupId;
      if (adminId) void this.moderationService.snapshot(adminId, groupId).then(snapshot => {
        if (this.adminWorkspaceStore.dashboard()?.activeAdmin.id === adminId) this.moderationStore.apply(snapshot, groupId);
      }).catch(() => {});
    });
    effect(() => this.mingleStore.activate(this.userProfileStore.activeUserId()));
    effect(() => {
      if (this.sessionService.session() && this.userProfileStore.activeUserId()) {
        this.pwaService.offerInstallAfterLogin();
      }
    });
    effect(() => { if (!this.connectionOffline()) this.offlineAttentionDismissed.set(false); });
    this.profileStore.registerBindings(this.profileBindings);

    this.routerEventsSubscription = this.router.events.subscribe(event => {
      if (event instanceof NavigationEnd) {
        this.currentRoutePathRef.set(ActivityUtils.normalizeRoutePath(event.urlAfterRedirects));
        this.notificationRouteUrl.set(event.urlAfterRedirects);
      }
    });

    effect(() => {
      const userId = this.userProfileStore.activeUserId().trim();
      const url = this.notificationRouteUrl();
      if (userId && !this.groupWorkspaces.context.switching() && this.userProfileStore.activeUserProfile()?.id === userId) {
        void this.openNotificationRoute(url);
        if (this.activeUserLoadState().status === 'success') void this.openPartnerInviteTarget(url, userId);
        void this.openSharedAssetTarget(url, userId);
      }
    });

    installSessionActiveUserSync(
      this.sessionService.session,
      this.userProfileStore.activeUserId,
      userId => this.userProfileStore.setActiveUserId(userId)
    );

    effect(() => {
      const requestKey = this.sessionService.identity();
      const routeUrl = this.currentRoutePathRef();
      if (!requestKey || !this.isNavigatorHydrationRoute(routeUrl)) {
        this.clearHydrationState();
        return;
      }
      if (this.hydrationRequestKeyRef() === requestKey) return;
      this.profileStore.setDeletedAccountReactivationPending(false);
      this.hydrationRequestKeyRef.set(requestKey);
      void this.hydrateUserAfterLogin(this.sessionService.activeUserId() || undefined);
    });

    effect(() => {
      const session = this.sessionService.session();
      const activeUserId = this.userProfileStore.activeUserId().trim();

      if (!session || !activeUserId) {
        this.stopUserRealtimeLongPoll();
        this.profileStore.closeImpressionsPopup();
        this.profileStore.closeContactsPopup();
        return;
      }
      if (this.isAdminWorkspaceRoute() || this.userProfileStore.activeUserIsAdmin()) {
        this.profileStore.closeImpressionsPopup();
        this.profileStore.closeContactsPopup();
        this.activateUserRealtimeLongPoll(activeUserId);
        return;
      }

      this.activateUserRealtimeLongPoll(activeUserId);
    });

    effect(() => {
      const session = this.sessionService.session();
      const user = this.userProfileStore.activeUserProfile();
      const activeUserId = this.userProfileStore.activeUserId().trim();
      if (
        !session
        || !user
        || !activeUserId
        || user.id.trim() !== activeUserId
      ) {
        this.notificationCenterStore.reset();
        return;
      }
      const accountId = this.settingsAccountId();
      const account = this.userProfileStore.getUserProfile(accountId) ?? user;
      void this.notificationCenterStore.initialize(
        accountId,
        Math.max(0, Math.trunc(Number(account.activities?.notifications) || 0)),
        account.notificationPreferences?.muted === true
      );
    });

    effect(() => {
      if (
        this.popupPresenceStore.visible()
        && !this.notificationCenterStore.isOpen()
      ) {
        this.notificationCenterStore.requestAttention();
      }
    });

    effect(() => {
      const session = this.sessionService.session();
      const activeUserId = this.privacyConsentAccountId();
      const revision = this.privacyPolicy.activeRevision();
      const shouldCheckPrivacyConsent = Boolean(activeUserId)
        && (this.isNavigatorHydrationRoute() || this.isAdminWorkspaceRoute())
        && (Boolean(session) || this.isAdminWorkspaceRoute());

      if (!shouldCheckPrivacyConsent) {
        this.privacyConsentCheckKeyRef.set('');
        this.appSetupStore.privacyMissing.set(true);
        this.clearActivePrivacyConsentRequirement();
        return;
      }
      if (!revision) {
        void this.privacyPolicy.prepareOpen();
        return;
      }

      const checkKey = this.privacyConsentKey(activeUserId, revision);
      if (this.privacyConsentCheckKeyRef() === checkKey) {
        return;
      }

      this.privacyConsentCheckKeyRef.set(checkKey);
      void this.ensureActivePrivacyConsent(activeUserId, revision, checkKey);
    });

    effect(() => {
      if (!this.appSetupStore.privacyRequested()) return;
      this.appSetupStore.privacyRequested.set(false);
      this.openSettingsPopup('privacy');
    });

    effect(() => {
      const isInternal = this.avatarVisible();
      const hasBindings = this.hasBindings();
      const status = this.activeUserLoadState().status;

      if (!isInternal) {
        this.closeSideMenu();
        this.clearUserMenuLoadState();
        return;
      }

      if (!hasBindings || status === 'loading' || status === 'idle') {
        void this.helpCenterService.preloadAll();
        this.beginUserMenuLoadWindow();
        return;
      }

      if (status === 'success') {
        this.clearUserMenuLoadState();
        return;
      }

      this.markUserMenuLoadOverdue();
    });

    effect(() => {
      const isOpen = this.profileStore.impressionsPopupOpen();
      if (isOpen) {
        void this.profileStore.ensureImpressionsPopupLoaded();
      }
    });

    effect(() => {
      const isOpen = this.profileStore.profileEditorOpen();
      if (isOpen) {
        void this.profileStore.ensureProfileEditorLoaded();
      }
    });

    effect(() => {
      const isOpen = this.profileStore.profileViewOpen();
      if (isOpen) {
        void this.profileStore.ensureProfileViewPopupLoaded();
      }
    });

    effect(() => {
      const isOpen = this.eventEditorStore.isOpen();
      if (isOpen) {
        void this.eventEditorStore.ensureEventEditorPopupLoaded();
      }
    });

    effect(() => {
      const request = this.memberMenuStore.activitiesNavigationRequest();
      if (!request || (request.type !== 'eventEditorCreate' && request.type !== 'eventEditor')) {
        return;
      }
      void this.eventEditorStore.ensureEventEditorPopupLoaded();
    });

    effect(() => {
      const request = this.memberMenuStore.activitiesNavigationRequest();
      if (!request || (request.type !== 'members' && request.type !== 'eventEditorMembers')) {
        return;
      }
      void this.activitiesStore.ensureEventMembersPopupLoaded();
    });

    effect(() => {
      const request = this.memberMenuStore.activitiesNavigationRequest();
      if (!request || (request.type !== 'eventExplore' && request.type !== 'eventCheckoutDraft')) {
        return;
      }
      void this.activitiesStore.ensureActivitiesPopupLoaded();
      void this.activitiesStore.ensureEventExplorePopupLoaded();
    });

    effect(() => {
      const request = this.memberMenuStore.activitiesNavigationRequest();
      if (!request || request.type !== 'assetExplore' || this.activitiesStore.eventChatSession()) {
        return;
      }
      void this.subEventResourceStore.ensureEventResourcePopupLoaded();
    });

    effect(() => {
      const session = this.activitiesStore.eventChatSession();
      if (session) {
        void this.activitiesStore.ensureEventChatPopupLoaded();
      }
    });

    effect(() => {
      const isActivitiesOpen = this.activitiesStore.activitiesOpen();
      if (isActivitiesOpen) {
        void this.activitiesStore.ensureActivitiesPopupLoaded();
      }
    });

    effect(() => {
      const isContactsOpen = this.profileStore.contactsPopupOpen();
      if (isContactsOpen) {
        void this.profileStore.ensureContactsPopupLoaded();
      }
    });

    effect(() => {
      const isAssetPopupVisible = this.assetPopupStore.visible() || this.assetStore.showAssetForm();
      if (isAssetPopupVisible) {
        void this.assetPopupStore.ensureAssetPopupLoaded();
      }
    });

    effect(() => {
      const resourcePopupVisible = !this.activitiesStore.eventChatSession()
        && this.subEventResourceStore.popupContextRef()?.origin === 'chat';
      if (resourcePopupVisible) {
        void this.subEventResourceStore.ensureEventResourcePopupLoaded();
      }
    });

    effect(() => {
      const assetExploreVisible = !this.activitiesStore.eventChatSession()
        && this.subEventResourceStore.popupContextRef()?.origin === 'chat'
        && this.subEventResourceStore.assetExplorePopupRef() !== null;
      if (assetExploreVisible) {
        void this.subEventResourceStore.ensureEventResourceAssetExploreLoaded();
      }
    });

    effect(() => {
      const supplyContributionsVisible = !this.activitiesStore.eventChatSession()
        && this.subEventResourceStore.popupContextRef()?.origin === 'chat'
        && !this.subEventResourceStore.assetExploreOnlyRef()
        && this.subEventResourceStore.supplyPopupRef() !== null;
      if (supplyContributionsVisible) {
        void this.subEventResourceStore.ensureEventSupplyContributionsPopupLoaded();
      }
    });

    effect(() => {
      const activityInvitePopup = this.activityInviteStore.activityInvitePopup();
      if (activityInvitePopup?.ownerId?.trim()) {
        void this.activityInviteStore.ensureAssetMemberPickerPopupLoaded();
      }
    });

    effect(() => {
      const request = this.memberMenuStore.navigatorActivitiesRequest();
      if (!request || request.updatedMs <= this.lastHandledActivitiesRequestMs) {
        return;
      }
      this.lastHandledActivitiesRequestMs = request.updatedMs;
      this.campaigns.activityCampaign.set(null);
      this.activitiesStore.openActivities(request.primaryFilter, request.eventScope, undefined, {
        adminServiceOnly: request.adminServiceOnly === true
      });
      this.memberMenuStore.clearNavigatorActivitiesRequest();
    });

    effect(() => {
      const request = this.memberMenuStore.navigatorAssetRequest();
      if (!request || request.updatedMs <= this.lastHandledAssetRequestMs) {
        return;
      }
      this.lastHandledAssetRequestMs = request.updatedMs;
      this.assetStore.openAssetPopup(request.assetFilter);
      this.assetPopupStore.primaryVisibleRef.set(true);
      this.memberMenuStore.clearNavigatorAssetRequest();
    });

    effect(() => {
      const request = this.memberMenuStore.navigatorFeedbackRequest();
      if (!request || request.updatedMs <= this.lastHandledFeedbackRequestMs) {
        return;
      }
      this.lastHandledFeedbackRequestMs = request.updatedMs;
      void this.activitiesStore.ensureFeedbackPopupLoaded();
    });

  }

  @HostListener('window:keydown.escape', ['$event'])
  protected closeLoadingProfile(event: Event): void {
    if (this.profileStore.profileEditorOpen() && !this.profileStore.profileEditorComponent()) {
      event.stopPropagation();
      this.profileStore.closeProfileEditor();
    }
  }

  @HostListener('window:online')
  protected onWindowOnline(): void {
    this.runtimeStore.setOnlineState(true);
  }

  @HostListener('window:offline')
  protected onWindowOffline(): void {
    this.runtimeStore.setOnlineState(false);
  }

  protected onAvatarMenuSelect(
    event: AppMenuItemSelectEvent<NavigatorAvatarMenuItemId, NavigatorAvatarMenuContext>
  ): void {
    if (event.context?.kind !== 'toggle-menu' || !this.canToggleAvatarMenu()) {
      return;
    }
    this.menuOpenRef.update(open => !open);
  }

  protected onOperatorCommunityMenuSelect(
    event: AppMenuItemSelectEvent<NavigatorOperatorCommunityMenuItemId>
  ): void {
    if (event.id !== 'operator-community' || !this.canToggleAvatarMenu()) {
      return;
    }
    event.sourceEvent.stopPropagation();
    this.operatorMenuStore.open('community');
  }

  protected onNotificationAttentionSelect(
    event: AppMenuItemSelectEvent<string>
  ): void {
    if (event.id !== 'notification-attention') {
      return;
    }
    this.openNotificationCenter(event.sourceEvent);
  }

  protected onNotificationDragPositionChange(position: AppMenuDragPosition): void {
    this.notificationCenterStore.setDragPosition(position);
  }

  protected dismissNotificationLauncher(): void {
    this.notificationCenterStore.dismissAttention();
    this.offlineAttentionDismissed.set(true);
  }

  protected onCloseMenu(): void {
    this.closeSideMenu();
  }

  protected onNavigatorHeaderActionMenuSelect(event: AppMenuItemSelectEvent<NavigatorHeaderActionMenuItemId>): void {
    switch (event.id) {
      case 'notifications':
        this.openNotificationCenter(event.sourceEvent);
        return;
      case 'explanations':
        this.onToggleExplanationGuide(event.sourceEvent);
        return;
      case 'share':
        this.onShareProfile(event.sourceEvent);
        return;
      case 'settings':
        return;
      case 'permissions':
        this.openAppSetup();
        return;
      case 'help':
      case 'feedback':
      case 'privacy':
      case 'terms':
        this.openSettingsPopup(event.id);
        return;
      case 'delete-account':
      case 'logout':
        this.openAccountConfirmation(event.id);
        return;
      case 'report-bugs':
        return;
    }
  }

  protected onNavigatorCommunityMenuSelect(event: AppMenuItemSelectEvent): void {
    event.sourceEvent.stopPropagation();
    switch (event.id) {
      case 'feed': this.photoFeedStore.open(); return;
      case 'followed':
        this.memberMenuStore.requestActivitiesNavigation({ type: 'eventExplore', followedOnly: true });
        return;
      case 'campaigns': void this.campaigns.open(); return;
      case 'services': void this.services.open(); return;
      case 'cases': void this.cases.open(); return;
      case 'groups': this.communityGroups.open(); return;
    }
  }

  protected onNavigatorMenuSelect({ id, sourceEvent }: AppMenuItemSelectEvent<NavigatorMenuShortcutId>): void {
    sourceEvent.stopPropagation();
    if (this.isBlockedUser() || (id !== 'tickets' && this.serverActionsUnavailable())) return;
    switch (id) {
      case 'feedback': this.memberMenuStore.openNavigatorFeedbackRequest(); return;
      case 'events': this.memberMenuStore.openNavigatorActivitiesRequest('events', 'all'); return;
      case 'assets': this.memberMenuStore.openNavigatorAssetRequest(AppConstants.ASSET_TYPE_TRANSPORT); return;
      case 'tickets': this.memberMenuStore.openNavigatorAssetRequest(AppConstants.ASSET_FILTER_TICKET); return;
      case 'payment-history':
        sourceEvent.preventDefault();
        this.closeSideMenu();
        void this.paymentMethodsPopupStore.openHistory();
    }
  }

  protected onAdminNavigatorMenuSelect({ id, sourceEvent }: AppMenuItemSelectEvent<NavigatorAdminMenuShortcutId>): void {
    sourceEvent.stopPropagation();
    if (this.serverActionsUnavailable()) return;
    switch (id) {
      case 'adminModeration': this.adminMenuStore.openContentModeration(); return;
      case 'adminReports': this.adminMenuStore.openReports(); return;
      case 'adminFeedback': this.adminMenuStore.openFeedback(); return;
      case 'adminChat':
        this.memberMenuStore.openNavigatorActivitiesRequest('chats', undefined, { adminServiceOnly: true });
        return;
      case 'adminJobs': this.adminMenuStore.openNotifications(); return;
      case 'adminParams': this.adminMenuStore.openParams(); return;
      case 'adminPaymentSimulator': this.adminMenuStore.openPaymentSimulator(); return;
      case 'adminPaymentAuthorizations': this.adminMenuStore.openPaymentAuthorizations(); return;
      case 'adminContent': this.adminMenuStore.openHelpEditor(); return;
      case 'adminArticle': this.adminMenuStore.openIdeaEditor(); return;
      case 'adminStats': this.adminMenuStore.openStats(); return;
      case 'adminMetrics': this.adminMenuStore.openMonitoring(); return;
      case 'adminGraph': this.adminMenuStore.openAffinityGraph(); return;
    }
  }

  protected onShareProfile(event: Event): void {
    event.stopPropagation();
    const baseHref = document.querySelector('base')?.getAttribute('href') ?? '/';
    const url = new URL(baseHref, window.location.origin).toString();
    const title = this.deploymentBranding().productName;
    const text = 'Connect with people through shared activities and experiences.';

    if (window.MyScouteeNativeShare) {
      window.MyScouteeNativeShare.share(title, text, url);
      return;
    }

    if (navigator.share) {
      void navigator.share({ title, text, url });
      return;
    }
    const shareUrl = `mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(`${text}\n\n${url}`)}`;
    window.location.href = shareUrl;
  }

  protected onToggleExplanationGuide(event: Event): void {
    event.stopPropagation();
    this.explanationGuide.toggleEnabled();
  }

  protected readonly navigatorHeaderCardModel = computed<HeaderCardModel | null>(() => {
    this.i18n.revision();
    const user = this.menuUser();
    if (!user) {
      return null;
    }
    const admin = this.isAdminMode();
    if (this.isOperatorMode()) {
      return {
        ...WorkspaceProfileHeaderCardConverter.convert(user, {
          admin: true,
          headline: this.i18n.translate('operator.workspace.title'),
          showEdit: !this.serverActionsUnavailable(),
          editDisabled: false,
          editAriaLabel: this.i18n.translate('operator.profile.open')
        }),
        badgeLabel: this.i18n.translate('operator'),
        meta: this.i18n.translate('operator.workspace.title'),
        metaIcon: 'settings_input_component'
      };
    }
    return WorkspaceProfileHeaderCardConverter.convert(user, {
      admin,
      completionPercent: this.resolveCompletionPercent(user),
      showEdit: !this.serverActionsUnavailable(),
      editDisabled: admin ? this.serverActionsUnavailable() : this.serverActionsUnavailable() || this.isBlockedUser(user),
      editAriaLabel: admin ? 'open.admin.profile' : 'open.profile.editor',
      showRing: !admin && (this.showProfileSaveRing() || this.groupWorkspaces.context.switching()),
      ringState: this.hasProfileSaveError() ? 'error' : 'loading',
      ringTitle: admin ? null : this.profileSaveAvatarTitle()
    });
  });

  protected openNavigatorHeaderProfile(event: Event): void {
    event.stopPropagation();
    if (this.serverActionsUnavailable()) return;
    if (this.isOperatorMode()) {
      this.operatorMenuStore.closePopup();
      this.closeSideMenu();
    } else if (!this.isAdminMode() && this.isBlockedUser()) {
      return;
    }
    this.profileStore.openProfileEditor();
  }

  protected isBlockedUser(user: UserDto | null = this.menuUser()): boolean {
    return user?.profileStatus === 'blocked';
  }

  protected isPrimaryMenuDisabled(user: UserDto): boolean {
    return this.serverActionsUnavailable() || this.isBlockedUser(user);
  }

  protected openImpressions(event: Event): void {
    event.stopPropagation();
    if (this.serverActionsUnavailable() || this.isBlockedUser()) return;
    const id = this.userProfileStore.activeUserId().trim();
    if (id && !this.userProfileStore.getUserProfile(id) && !this.userProfileStore.activeUserProfile()) {
      void this.usersService.loadUserById(id);
    }
    this.profileStore.openImpressionsPopup(id, { contextLabel: 'My Impressions' });
  }

  protected readonly isAdminMode = computed<boolean>(() => this.currentRoutePathRef().startsWith('/admin'));

  protected readonly isOperatorMode = computed<boolean>(() => this.currentRoutePathRef().startsWith('/operator'));

  protected isPrivilegedWorkspaceMode(): boolean {
    return this.isAdminMode() || this.isOperatorMode();
  }

  ngOnDestroy(): void {
    this.routerEventsSubscription.unsubscribe();
    this.profileStore.clearBindings(this.profileBindings);
    this.userRealtimeScheduler.destroy();
    this.userProfileStore.setUserRealtimePollInFlight(false);
    this.clearUserMenuLoadState();
  }

  private async hydrateUserAfterLogin(userId?: string): Promise<UserDto | null> {
    if (this.isAdminWorkspaceRoute()) {
      return null;
    }
    const requestVersion = ++this.hydrationRequestVersion;
    const sessionKind = this.sessionService.currentSession()?.kind;
    const serverIdentifiedSession = sessionKind === 'authenticated';
    const loadedProfileExt = await this.usersService.loadProfileExtById(
      serverIdentifiedSession ? undefined : userId
    );
    const loadedUser = loadedProfileExt?.profile ?? null;
    if (!loadedUser?.id.trim() || requestVersion !== this.hydrationRequestVersion) {
      return null;
    }
    if (this.shouldPromptDeletedAccountReactivation(loadedUser)) {
      this.profileStore.setDeletedAccountReactivationPending(true);
      this.openDeletedAccountReactivationPrompt(loadedUser, requestVersion);
      return loadedUser;
    }

    this.syncHydratedUser(loadedUser);
    void this.helpCenterService.preload('help');
    if (hasOperatorRole(loadedUser)) {
      void this.preloadOperatorUpdate(requestVersion);
    }
    return loadedUser;
  }

  private async preloadOperatorUpdate(requestVersion: number): Promise<void> {
    const { RegistryWorkspaceStore } = await import('../../context/stores/operator/registry-workspace.store');
    if (requestVersion !== this.hydrationRequestVersion) return;
    await this.injector.get(RegistryWorkspaceStore).preloadDeploymentUpdate();
  }

  private shouldPromptDeletedAccountReactivation(user: UserDto): boolean {
    if (user.profileStatus !== 'deleted') {
      return false;
    }
    const deletedAtMs = Date.parse(`${user.deletedAtIso ?? ''}`.trim());
    if (!Number.isFinite(deletedAtMs)) {
      return true;
    }
    return Date.now() - deletedAtMs <= SideMenuComponent.ACCOUNT_REACTIVATION_WINDOW_MS;
  }

  private openDeletedAccountReactivationPrompt(user: UserDto, requestVersion: number): void {
    const session = this.sessionService.identity();
    const current = () => requestVersion === this.hydrationRequestVersion && session === this.sessionService.identity();
    this.dialogStore.open({
      title: 'reactivate.account.question',
      message: this.i18n.translateParams(
        'account.reactivation.message',
        { productName: this.deploymentBranding().productName }
      ),
      cancelLabel: 'cancel',
      confirmLabel: 'Reactivate',
      busyConfirmLabel: 'Reactivating...',
      confirmTone: 'accent',
      allowBackdropClose: false,
      allowEscapeClose: false,
      failureMessage: 'account.reactivate.error',
      onCancel: async () => {
        if (!current()) return;
        this.clearHydrationState();
        await this.sessionService.logout().finally(() => this.router.navigate(['/entry']));
      },
      onConfirm: async () => {
        if (!current()) return;
        const restoredProfileStatus = this.resolveReactivatedProfileStatus(user);
        const reactivatedUser: UserDto = {
          ...user,
          profileStatus: restoredProfileStatus,
          previousProfileStatus: null,
          deletedAtIso: null
        };
        const saved = await this.usersService.saveUserProfile(reactivatedUser);
        if (!current()) return;
        if (!saved) {
          throw new Error('Unable to reactivate account.');
        }
        setTimeout(() => {
          if (!current()) return;
          this.syncHydratedUser(saved);
          this.profileStore.setDeletedAccountReactivationPending(false);
        }, 0);
      }
    });
  }

  private privacyConsentAccountId(): string {
    // The session UID only bootstraps hydration; privacy consent belongs to the
    // persisted account profile, which may have a different identifier.
    if (this.activeUserLoadState().status !== 'success') return '';
    const profileId = this.userProfileStore.activeUserProfile()?.id?.trim();
    return profileId ? this.groupWorkspaces.context.accountId(profileId) : '';
  }

  private clearActivePrivacyConsentRequirement(): void {
    const wasRequired = this.profileStore.privacyConsentRequiredKey().length > 0;
    this.profileStore.clearPrivacyConsentRequirement();
    if (wasRequired && this.profileStore.settingsPopup() === 'privacy') {
      this.profileStore.closeSettingsPopup({ force: true });
    }
  }

  private async ensureActivePrivacyConsent(userId: string, revision: HelpCenterRevisionDto, checkKey: string): Promise<void> {
    const requestToken = ++this.privacyConsentCheckToken;
    try {
      const existingConsent = await this.privacyPolicy.loadConsent(userId, revision.id, revision.version);
      if (!this.isCurrentPrivacyConsentCheck(checkKey, requestToken)) {
        return;
      }
      if (this.privacyPolicy.isPrivacyConsentCurrent(existingConsent, revision)) {
        this.appSetupStore.privacyMissing.set(false);
        this.clearActivePrivacyConsentRequirement();
        return;
      }

      const syncedAnonymousConsent = await this.privacyPolicy.syncAnonymousEntryConsent(userId, revision);
      if (!this.isCurrentPrivacyConsentCheck(checkKey, requestToken)) {
        return;
      }
      if (syncedAnonymousConsent) {
        this.appSetupStore.privacyMissing.set(false);
        this.clearActivePrivacyConsentRequirement();
        return;
      }
    } catch {
      if (!this.isCurrentPrivacyConsentCheck(checkKey, requestToken)) return;
    }

    this.appSetupStore.privacyMissing.set(true);
    if (automaticPrivacyConsentEnabled()) {
      this.profileStore.requirePrivacyConsent(checkKey);
    }
  }

  private isCurrentPrivacyConsentCheck(checkKey: string, requestToken: number): boolean {
    return (this.isNavigatorHydrationRoute() || this.isAdminWorkspaceRoute())
      && this.privacyConsentCheckToken === requestToken
      && this.privacyConsentCheckKeyRef() === checkKey;
  }

  private privacyConsentKey(userId: string, revision: HelpCenterRevisionDto): string {
    return `${userId.trim()}::${revision.id}:v${revision.version}`;
  }

  private isActivePrivacyConsentRequired(): boolean {
    const requiredKey = this.profileStore.privacyConsentRequiredKey();
    const activeUserId = this.groupWorkspaces.context.accountId(this.userProfileStore.activeUserId());
    const revision = this.privacyPolicy.activeRevision();
    if (!requiredKey || !activeUserId || !revision) {
      return false;
    }
    return requiredKey === this.privacyConsentKey(activeUserId, revision);
  }

  private resolveReactivatedProfileStatus(user: UserDto): UserDto['profileStatus'] {
    switch (user.previousProfileStatus) {
      case 'blocked':
      case 'friends only':
      case 'inactive':
      case 'public':
        return user.previousProfileStatus;
      default:
        return 'public';
    }
  }

  private syncHydratedUser(user: UserDto): void {
    this.userProfileStore.setActiveUserProfile(user);
    this.profileStore.bindings()?.syncHydratedUser?.(user);
  }

  private clearHydrationState(): void {
    this.hydrationRequestVersion += 1;
    this.hydrationRequestKeyRef.set('');
    this.profileStore.setDeletedAccountReactivationPending(false);
  }

  private closeSettingsPopup(): void {
    this.profileStore.closeSettingsPopup({
      keepPrivacyOpen: this.isActivePrivacyConsentRequired()
    });
  }

  private closeSideMenu(): void {
    this.menuOpenRef.set(false);
  }

  private openAccountConfirmation(action: 'logout' | 'delete-account'): void {
    const deleting = action === 'delete-account';
    const accountId = this.settingsAccountId();
    const session = this.sessionService.identity();
    const admin = this.isAdminMode();
    const current = () => accountId === this.settingsAccountId()
      && session === this.sessionService.identity() && admin === this.isAdminMode();
    this.dialogStore.open({
      title: deleting ? 'delete.account.question' : 'logout.question',
      message: this.userProfileStore.getUserProfile(accountId)?.name?.trim() || (deleting ? 'this account' : ''),
      warningMessage: deleting ? 'You can reactivate within 30 days. After that, the account is permanently purged.' : undefined,
      cancelLabel: 'cancel',
      confirmLabel: deleting ? 'delete' : 'logout',
      confirmTone: deleting ? 'danger' : 'accent',
      onConfirm: async () => {
        if (!current()) return;
        this.closeSideMenu();
        this.closeSettingsPopup();
        this.profileStore.closeProfileEditor();
        this.closeImpressionsPopup();
        this.profileStore.closeContactsPopup();
        if (accountId && !(deleting && admin)) {
          const result = deleting
            ? await this.usersService.deleteUser(accountId)
            : await this.usersService.logoutUser(accountId);
          if (!current()) return;
          if (!result.submitted) {
            this.dialogStore.openInfo(deleting ? result.message ?? 'Unable to delete account.' : 'account.logout.error', {
              title: deleting ? 'delete.account' : 'logout',
              confirmLabel: 'OK',
              confirmTone: deleting ? 'danger' : 'neutral'
            });
            return;
          }
        }
        this.clearHydrationState();
        if (admin) {
          if (typeof localStorage !== 'undefined') localStorage.removeItem(SideMenuComponent.ADMIN_SESSION_STORAGE_KEY);
          window.dispatchEvent(new CustomEvent('adminLogoutRequested'));
        }
        const logout = deleting ? this.sessionService.logout() : this.sessionService.logout({ sessionAlreadyRevoked: !!accountId });
        await logout.finally(() => this.router.navigate([admin ? '/' : '/entry']));
      }
    });
  }

  private closeImpressionsPopup(): void {
    const userId = this.profileStore.impressionsPopupUserId().trim() || this.userProfileStore.activeUserId().trim();
    this.userProfileStore.markUserRealtimeImpressionsClosed(userId);
    this.profileStore.closeImpressionsPopup();
  }

  private activateUserRealtimeLongPoll(userId: string): void {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId || this.userProfileStore.activeUserId().trim() !== normalizedUserId) {
      return;
    }
    const immediate = this.realtimePollingUserId !== normalizedUserId;
    this.realtimePollingUserId = normalizedUserId;
    this.userRealtimeScheduler.restart({ immediate });
  }

  private stopUserRealtimeLongPoll(): void {
    this.realtimePollingUserId = '';
    this.userRealtimeScheduler.stop({ abort: true });
    this.userProfileStore.setUserRealtimePollInFlight(false);
  }

  private userRealtimePollIntervalMs(): number {
    return this.sessionService.session() && this.userProfileStore.activeUserId().trim()
      ? this.usersService.realtimePollIntervalMs()
      : 0;
  }

  private isAdminWorkspaceRoute(routeUrl = this.currentRoutePathRef()): boolean {
    const path = ActivityUtils.normalizeRoutePath(routeUrl);
    return path === '/admin'
      || path === '/admin/'
      || path === '/admin/workspace'
      || path === '/admin/workspace/';
  }

  private isNavigatorHydrationRoute(routeUrl = this.currentRoutePathRef()): boolean {
    return isNavigatorHydrationRoute(routeUrl);
  }

  private async runUserRealtimeLongPollTick(userId: string, signal?: AbortSignal): Promise<void> {
    if (!userId || signal?.aborted) {
      return;
    }
    const followingRevision = this.followingStore.captureRevision();
    const feedbackRevision = this.feedbackStore.captureCounterRevision();
    const notificationSyncToken = this.notificationCenterStore.captureUnreadSyncToken();
    const counterSyncToken = this.activityStore.captureUserCounterSyncToken(userId);
    const locationSyncToken = this.userProfileStore.captureUserLocationSyncToken(userId);
    this.userProfileStore.setUserRealtimePollInFlight(true);
    try {
      const cursor = this.userProfileStore.getUserRealtimeCursor(userId);
      const snapshot = await this.usersService.pollUserRealtimeSnapshot(userId, cursor);
      if (
        !snapshot
        || this.userProfileStore.activeUserId().trim() !== userId
        || signal?.aborted
      ) {
        return;
      }
      this.moderationStore.apply(snapshot.contentModeration);
      this.followingStore.applySnapshot(snapshot.userId, snapshot.following, followingRevision);
      this.feedbackStore.applyRealtimeCounters(snapshot.userId, snapshot.counters, feedbackRevision);
      this.photoFeedStore.applyCounters(snapshot.userId, snapshot.feedCounters);
      this.deploymentConfiguration.applyPaymentCardsAvailable(snapshot.paymentCardsAvailable);
      this.deploymentConfiguration.applyPaymentCurrencies(snapshot.paymentCurrencies);
      this.paymentMethods.applyDisplayExchangeRates(snapshot.paymentExchangeRates, snapshot.paymentSummaryCurrency);
      this.userProfileStore.applyUserRealtimeProfileStatus(snapshot.userId, snapshot.profileStatus);
      this.userProfileStore.applyUserRealtimeLocation(snapshot.userId, snapshot.locationCoordinates, locationSyncToken);
      this.userProfileStore.applyUserRealtimeNotificationDevices(snapshot.userId, snapshot.notificationDevices);
      const { notifications, ...nonNotificationCounters } = snapshot.counters;
      if (shouldApplyUserRealtimeDomainSnapshot(this.popupPresenceStore.visible())) {
        this.userProfileStore.applyUserRealtimeSnapshot(userId, {
          ...snapshot, counters: nonNotificationCounters
        }, counterSyncToken);
      } else if (this.activitiesStore.activitiesOpen()) {
        this.activityStore.applyInactiveActivitiesCounterSnapshot(
          counterSyncToken,
          nonNotificationCounters,
          this.activitiesStore.activitiesPrimaryFilter()
        );
      }
      const nextNotificationCount = Number(notifications);
      if (Number.isFinite(nextNotificationCount)) {
        this.notificationCenterStore.applyRealtimeUnreadCount(
          notificationSyncToken,
          nextNotificationCount
        );
      }
    } finally {
      this.userProfileStore.setUserRealtimePollInFlight(false);
    }
  }

  private beginUserMenuLoadWindow(): void {
    if (this.userMenuLoadOverdueTimer || this.userMenuLoadOverdueRef()) {
      return;
    }
    this.userMenuLoadOverdueRef.set(false);
    this.userMenuLoadOverdueTimer = setTimeout(() => {
      this.userMenuLoadOverdueTimer = null;
      this.userMenuLoadOverdueRef.set(true);
    }, SideMenuComponent.USER_MENU_LOAD_DURATION_MS);
  }

  private clearUserMenuLoadState(): void {
    if (this.userMenuLoadOverdueTimer) {
      clearTimeout(this.userMenuLoadOverdueTimer);
      this.userMenuLoadOverdueTimer = null;
    }
    this.userMenuLoadOverdueRef.set(false);
  }

  private markUserMenuLoadOverdue(): void {
    if (this.userMenuLoadOverdueTimer) {
      clearTimeout(this.userMenuLoadOverdueTimer);
      this.userMenuLoadOverdueTimer = null;
    }
    this.userMenuLoadOverdueRef.set(true);
  }

  private resolveUserBadgeCount(user: UserDto | null): number {
    if (user && !this.userProfileStore.isAdminUserProfile(user)) return this.groupWorkspaces.avatarBadgeCount();
    const counts = this.adminNavigatorMenuValues();
    return counts ? counts.adminModeration + counts.adminReports + counts.adminFeedback
      + counts.adminChat + counts.adminJobs + counts.adminMetrics : 0;
  }

  private notificationLauncherAriaLabel(unreadCount: number, muted: boolean): string {
    const normalizedCount = Math.max(0, Math.trunc(Number(unreadCount) || 0));
    if (normalizedCount > 0) {
      return `Open notifications, ${normalizedCount} new${muted ? ', alerts muted' : ''}`;
    }
    return muted ? 'Open notifications, alerts muted' : 'Open notifications';
  }

  private openNotificationCenter(event: Event): void {
    event.preventDefault();
    event.stopPropagation();
    if (this.serverActionsUnavailable() || this.accountLocationMissing()) return;
    this.closeSideMenu();
    this.notificationCenterStore.open();
  }

  private openSettingsPopup(popup: 'help' | 'feedback' | 'privacy' | 'terms'): void {
    if (popup === 'help' && !this.helpCenterService.hasActiveRevision()) {
      return;
    }
    if (popup === 'privacy') {
      void this.privacyPolicy.prepareOpen();
    }
    if (popup === 'terms') {
      void this.termsPolicy.prepareOpen();
    }
    if (popup === 'help') {
      void this.helpCenterService.preload('help');
    }
    this.profileStore.openSettingsPopup(popup);
  }

  private openingNotificationRoute = '';
  private async openNotificationRoute(url: string): Promise<void> {
    if (this.openingNotificationRoute === url) return;
    const route = ActivityUtils.normalizeRoutePath(url);
    const tree = this.router.parseUrl(url);
    const params = tree.queryParams;
    const roleTarget = params['notificationTarget'];
    if (roleTarget && (route === '/operator' || route === '/admin')) {
      if (route === '/operator' && this.isOperatorMode() && roleTarget === 'updates') this.operatorMenuStore.open('updates');
      else if (route === '/admin' && this.isAdminMode()) {
        if (roleTarget === 'reports') this.adminMenuStore.openReports();
        else if (roleTarget === 'feedback') this.adminMenuStore.openFeedback();
        else if (roleTarget === 'stats') this.adminMenuStore.openStats();
        else return;
      } else return;
      this.openingNotificationRoute = url;
      try {
        delete params['notificationTarget'];
        if (this.router.url === url) await this.router.navigateByUrl(tree, { replaceUrl: true });
      } finally { if (this.openingNotificationRoute === url) this.openingNotificationRoute = ''; }
      return;
    }
    if (route !== '/game') return;
    if (!params['chatId'] && !params['mingleEventId'] && !params['communityGroupId'] && !params['caseId'] && !params['announcementId'] && !params['payments'] && !params['ratings'] && !params['feedback']) return;
    const accountId = this.groupWorkspaces.context.accountUserId();
    this.openingNotificationRoute = url;
    try {
      if (params['communityGroupId']) {
        await this.communityGroups.openInvitation(`${params['communityGroupId']}`);
        if (this.router.url === url && this.groupWorkspaces.context.accountUserId() === accountId) {
          delete params['communityGroupId'];
          delete params['workspaceGroupId'];
          await this.router.navigateByUrl(tree, { replaceUrl: true });
        }
        return;
      }
      const groupId = `${params['workspaceGroupId'] ?? ''}`.trim() || null;
      if (!await this.groupWorkspaces.select(groupId) || this.router.url !== url
          || this.groupWorkspaces.context.accountUserId() !== accountId) return;
      const userId = this.userProfileStore.activeUserId();
      if (params['caseId'] || params['announcementId'] || params['payments'] || params['ratings'] || params['feedback']) {
        const current = () => this.router.url === url && this.userProfileStore.activeUserId() === userId;
        if (params['feedback']) await this.feedbackStore.open();
        else if (params['payments']) await this.paymentMethodsPopupStore.openHistory();
        else if (params['announcementId']) await this.announcements.openReference(`${params['announcementId']}`);
        else if (params['caseId']) await this.cases.openReference(`${params['caseId']}`);
        else {
          const id = `${params['campaignId'] ?? ''}`;
          if (id) {
            await this.campaigns.loadReference(id);
            if (!current()) return;
          }
          await this.activitiesStore.ensureActivitiesPopupLoaded();
          if (!current()) return;
          this.campaigns.activityCampaign.set(id ? this.campaigns.known()[id] ?? null : null);
          this.activitiesStore.openActivities('rates');
        }
        if (current()) {
          for (const key of ['feedback', 'caseId', 'announcementId', 'payments', 'ratings', 'campaignId', 'workspaceGroupId']) delete params[key];
          await this.router.navigateByUrl(tree, { replaceUrl: true });
        }
        return;
      }
      await this.openNotificationChatTarget(url, userId, tree);
      if (this.router.url === url && this.userProfileStore.activeUserId() === userId) {
        await this.openNotificationMingleTarget(url, userId, tree);
      }
    } finally {
      if (this.openingNotificationRoute === url) this.openingNotificationRoute = '';
    }
  }

  private async openNotificationChatTarget(url: string, userId: string, tree: UrlTree): Promise<void> {
    const chatId = `${tree.queryParams['chatId'] ?? ''}`.trim();
    const targetMessageId = `${tree.queryParams['messageId'] ?? ''}`.trim();
    if (!chatId) return;
    const key = `${userId}:${chatId}:${targetMessageId}`;
    if (this.openingNotificationChat === key) return;
    this.openingNotificationChat = key;
    try {
      const chat = await this.chatsService.queryChatById(chatId);
      if (this.userProfileStore.activeUserId() !== userId || this.router.url !== url) return;
      if (!chat) return;
      await this.activitiesStore.ensureEventChatPopupLoaded();
      if (this.userProfileStore.activeUserId() !== userId || this.router.url !== url) return;
      delete tree.queryParams['chatId'];
      delete tree.queryParams['messageId'];
      delete tree.queryParams['workspaceGroupId'];
      await this.router.navigateByUrl(tree, { replaceUrl: true });
      if (this.userProfileStore.activeUserId() !== userId) return;
      this.activitiesStore.openEventChat(
        { ...eventChatPopupRequestFromChat(chat), targetMessageId: targetMessageId || null },
        eventChatHeaderStateFromChat(chat)
      );
    } finally {
      if (this.openingNotificationChat === key) this.openingNotificationChat = '';
    }
  }

  private openingSharedAsset = '';
  private async openSharedAssetTarget(url: string, userId: string): Promise<void> {
    if (ActivityUtils.normalizeRoutePath(url) !== '/game' || this.openingSharedAsset === url) return;
    const tree = this.router.parseUrl(url);
    const token = `${tree.queryParams['sharedAsset'] ?? ''}`.trim();
    if (!token) return;
    this.openingSharedAsset = url;
    try {
      const item = await this.sharedLinks.resolveToken(token, userId);
      if (this.router.url !== url || this.userProfileStore.activeUserId() !== userId) return;
      if (!item || item.kind !== 'asset' || !AppConstants.isAssetType(item.assetType)) throw new Error('Unavailable');
      delete tree.queryParams['sharedAsset']; delete tree.queryParams['affiliate'];
      if (!await this.router.navigateByUrl(tree, { replaceUrl: true }) || this.userProfileStore.activeUserId() !== userId) return;
      this.memberMenuStore.requestActivitiesNavigation({type: 'assetExplore', assetId: item.entityId, assetType: item.assetType, viewOnly: true});
    } catch {
      if (this.router.url === url && this.userProfileStore.activeUserId() === userId) this.dialogStore.open({title: 'invite.external.title', message: 'invite.external.failed', confirmLabel: 'OK'});
    } finally { if (this.openingSharedAsset === url) this.openingSharedAsset = ''; }
  }

  private async openPartnerInviteTarget(url: string, userId: string): Promise<void> {
    if (ActivityUtils.normalizeRoutePath(url) !== '/game') return;
    const tree = this.router.parseUrl(url);
    const token = `${tree.queryParams['partnerInvite'] ?? ''}`.trim();
    if (!token) return;
    const accountId = this.groupWorkspaces.context.accountId(userId);
    const key = `${accountId}:${token}`;
    if (this.openingPartnerInvite === key) return;
    this.openingPartnerInvite = key;
    this.dialogStore.open({
      title: 'event.partner.invite', confirmLabel: 'OK',
      message: 'groups.confirm.accept.title',
      failureMessage: 'event.partner.invite.failed',
      onConfirm: async () => {
        await this.claimAndOpenPartnerInviteTarget(url, userId, accountId, token, tree);
        if (this.router.url !== url && this.openingPartnerInvite === key) this.openingPartnerInvite = '';
      },
      onCancel: async () => {
        if (this.router.url === url) {
          delete tree.queryParams['partnerInvite'];
          delete tree.queryParams['affiliate'];
          await this.router.navigateByUrl(tree, { replaceUrl: true });
        }
        if (this.openingPartnerInvite === key) {
          this.openingPartnerInvite = '';
        }
      }
    });
  }

  private async claimAndOpenPartnerInviteTarget(
    url: string, userId: string, accountId: string, token: string, tree: UrlTree
  ): Promise<void> {
    try {
      const claim = await this.usersService.claimPartnerInvite(accountId, token);
      if (this.groupWorkspaces.context.accountId(this.userProfileStore.activeUserId()) !== accountId || this.router.url !== url) return;
      if (claim.invitationAvailable && claim.groupId) {
        await this.groupWorkspaces.refresh(accountId);
        if (this.groupWorkspaces.context.accountId(this.userProfileStore.activeUserId()) !== accountId || this.router.url !== url) return;
        if (!await this.groupWorkspaces.select(claim.groupId)) throw new Error('groups.switch.failed');
        if (this.groupWorkspaces.context.accountUserId() !== accountId || this.router.url !== url) return;
        delete tree.queryParams['partnerInvite'];
        delete tree.queryParams['affiliate'];
        await this.router.navigateByUrl(tree, { replaceUrl: true });
        return;
      }
      if (claim.invitationAvailable) {
        if (!await this.groupWorkspaces.select(claim.workspaceGroupId ?? null)) throw new Error('groups.switch.failed');
        if (this.groupWorkspaces.context.accountUserId() !== accountId || this.router.url !== url) return;
      }
      delete tree.queryParams['partnerInvite'];
      delete tree.queryParams['affiliate'];
      await this.router.navigateByUrl(tree, { replaceUrl: true });
      if (!claim.invitationAvailable) return;
      const selectedUserId = this.userProfileStore.activeUserId();
      // A workspace switch already loaded its profile. Refresh only when the
      // invitation stayed in the current workspace.
      if (selectedUserId === userId) await this.usersService.loadUserById(selectedUserId);
      if (this.userProfileStore.activeUserId() === selectedUserId) {
        this.activitiesStore.openActivities('events', 'all');
      }
    } catch (error) {
      throw new Error((error as { status?: number } | null)?.status === 404
        ? 'event.partner.invite.notFound' : 'event.partner.invite.failed');
    }
  }

  private async openNotificationMingleTarget(url: string, userId: string, tree: UrlTree): Promise<void> {
    const eventId = `${tree.queryParams['mingleEventId'] ?? ''}`.trim();
    if (!eventId) return;
    const key = `${userId}:${eventId}`;
    if (this.openingNotificationMingleTable === key) return;
    this.openingNotificationMingleTable = key;
    try {
      const opened = await this.mingleStore.openCurrentTable(eventId);
      if (!opened || this.userProfileStore.activeUserId() !== userId || this.router.url !== url) return;
      delete tree.queryParams['mingleEventId'];
      delete tree.queryParams['workspaceGroupId'];
      await this.router.navigateByUrl(tree, { replaceUrl: true });
    } finally {
      if (this.openingNotificationMingleTable === key) this.openingNotificationMingleTable = '';
    }
  }

  private resolveCompletionPercent(user: UserDto | null): number {
    return Number.isFinite(user?.completion) ? Math.max(0, Math.trunc(Number(user?.completion))) : 0;
  }

  @HostListener('window:openFeaturePopup', ['$event'])
  protected onGlobalPopupRequest(event: Event): void {
    const type = (event as CustomEvent<{ type?: string }>).detail?.type;
    if (type === 'eventExplore') {
      this.memberMenuStore.requestActivitiesNavigation({ type });
    } else if (type === 'eventEditor') {
      this.memberMenuStore.requestActivitiesNavigation({ type: 'eventEditorCreate', target: 'events' });
    }
  }
}
