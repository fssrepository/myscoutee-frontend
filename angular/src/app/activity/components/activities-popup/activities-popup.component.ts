import { BlockedContactsPopupComponent } from '@fssrepository/myscoutee-base/app/shared/ui/components/blocked-contacts-popup/blocked-contacts-popup.component';
import { ChatRequestsPopupComponent } from '@fssrepository/myscoutee-base/app/shared/ui/components/chat-requests-popup/chat-requests-popup.component';
import { ContactChatAccessStore } from '../../../shared/ui/context/stores/chat/contact-chat-access.store';
import { RowViewPipe } from '../../../shared/ui/converters/row-view.pipe';
import { isMobileViewport } from '@fssrepository/myscoutee-components/foundation';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { ActivityEventDetailDTO } from '../../../shared/core/contracts/common/activity.interface';
import {
  UiLinkUtils,
  UiDateUtils,
  AppMenuDispatcher,
  type AppMenuGroup,
  type AppMenuItem,
  type AppMenuItemSelectEvent,
  type AppMenuModel,
  type AppMenuPalette,
  type AppMenuTrigger,
  type CardProfileViewData,
  type ImageCardData,
  type InfoCardData,
  PopupComponent,
  type PopupActionEvent,
  type PopupControl,
  type PopupMenuSelectEvent,
  type PopupModel,
  SmartListComponent,
  type CardMenuActionEvent,
  type ListQuery,
  type PageResult,
  type SmartListConfig,
  type SmartListItemSelectEvent,
  type SmartListLocalSortKey,
  type SmartListLoadContext,
  type SmartListLoadPage,
  type SmartListMenuItemsContext,
  type SmartListPresentation,
  type SmartListStateChange,
  type UiListConverter,
  UiPollCoordinator,
  DialogStore
} from '@fssrepository/myscoutee-components';

import { CampaignsStore } from '../../../shared/ui/context/stores/activity/campaigns.store';
import { GroupWorkspaceContextService } from '../../../shared/core/base/services/groups/group-workspace-context.service';
import { matchesActivitiesRateFilter } from './templates/rate/activities-rate-state.presenter';
import { ActivityInvitePopupStore } from '../../../shared/ui/context/stores/activity/activity-invite-popup.store';
import { FollowingStore } from '../../../shared/ui/context/stores/activity/following.store';
import {
  signal,
  computed,
  WritableSignal,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  effect,
  HostListener,
  inject,
  OnDestroy,
  untracked,
  ViewChild
} from '@angular/core';
import {
  CommonModule
} from '@angular/common';
import {
  MatIconModule
} from '@angular/material/icon';
import {
  from
} from 'rxjs';

import {
  APP_STATIC_DATA,
  type RateFilterEntry
} from '../../../shared/core/common/app-static-data';
import { CHAT_REQUEST_MESSAGE_MAX_LENGTH } from '@fssrepository/myscoutee-base/app/shared/core/contracts/accounts/contact.interface';
import type { ChatDTO } from '@fssrepository/myscoutee-base/app/shared/core/contracts/chat/chat.interface';
import { chatMemberOwnerType } from '../../../shared/core/contracts/chat/event-chat.interface';
import {
  type ActivityEventDTO,
  type EventCheckoutBasket,
  type EventCheckoutResultState,
  type ActivityMembersSummaryDto
} from '../../../shared/core/contracts/common/activity.interface';
import type {
  ActivityRateDTO,
  ActivityRateCounters
} from '../../../shared/core/contracts/common/activity.interface';
import type { UserDto } from '../../../shared/core/contracts/accounts/workspace-user.interface';
import {
  ActivityUtils
} from '../../../shared/core/base/activity-utils';
import {
  type ActivityCounterKey,
  type ActivityCounters,
  type ActivityMembersSyncState
} from '../../../shared/ui';
import {
  ActivitiesPopupStore,
  type ActivityEventSyncMessage,
  type EventChatRowPatch
} from '../../../shared/ui/context/stores/activity/activities-popup.store';
import {
  EventEditorPopupStore
} from '../../../shared/ui/context/stores/event/event-editor-popup.store';
import {
  AssetStore
} from '../../../shared/ui/context/stores/asset/asset.store';
import type { ActivitiesFeedFilters } from '../../../shared/core/contracts';
import type * as ContractTypes from '../../../shared/core/contracts';
import { resolveActivityRateOrder } from '../../../shared/core/base/activity-rate-order';

import {
  WorkspaceChatRowConverter,
  type ActivityChatSingleRowData,
  ActivityEventInfoCardConverter,
  ActivityEventInfoCardMenuConverter,
  ActivityRateImageCardConverter
} from '../../../shared/ui/converters';
import type {
  ActivityEventInfoCardMenuContext,
  ActivityEventInfoCardMenuSubject
} from '../../../shared/ui/converters';

import {
  EventCheckoutDraftStore,
  type EventCheckoutDraft
} from '../../../shared/ui/context/stores/event/event-checkout-draft.store';
import {
  EventCheckoutDialogStore
} from '../../../shared/ui/context/stores/event/event-checkout-dialog.store';
import {
  WorkspaceProfileStore
} from '../../../shared/ui/context/stores/profile/workspace-profile.store';
import {
  EventCheckoutPopupComponent
} from '../event-checkout-popup';
import {
  ActivitiesChatTemplateComponent,
  ActivitiesChatsController
} from './templates/chat/activities-chat-template.component';
import {
  ActivitiesEventTemplateComponent,
  ActivitiesEventsController
} from './templates/event/activities-event-template.component';
import {
  ActivitiesRateTemplateComponent,
  ActivitiesRatesController,
  type ActivitiesRateTemplateContext
} from './templates/rate/activities-rate-template.component';
import { shouldApplyActivitiesEventBucketLoad } from './activities-event-bucket-state-policy';
import { POPUP_ADAPTERS, POPUP_WARMUP } from '../../../shared/ui/context/popup-adapter-loaders';

import { ActivityMembersBuilder, ActivitiesService, ActivityInviteCandidatesService, ActivityMembersService, ActivityResourcesService, EventChatsService, EventsService, RatesService, WorkspaceUsersService } from '../../../shared/core';
import {
  I18nService
} from '../../../shared/core';
import type * as ActivityContracts from '../../../shared/core/contracts/common/activity.interface';

import type * as AppDTOs from '../../../shared/core/contracts';
import type * as AppConstants from '../../../shared/core/common/workspace-constants';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';
import { AppRuntimeStore } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/app/app-runtime.store';
import {
  ActivityStore,
  type ActivityChatMetricBucketPatch
} from '../../../shared/ui/context/stores/activity/activity.store';
import { MemberMenuStore } from '../../../shared/ui/context/stores/app/member-menu.store';
import { EventSubeventsPopupStore } from '../../../shared/ui/context/stores/event/event-subevents-popup.store';
// ---------------------------------------------------------------------------

type ActivitiesSmartListFilters = ActivitiesFeedFilters;
type ActivityEventCounterKey = keyof NonNullable<ActivityCounters['event']>;
type ActivitiesChatContextUnreadCounts = Partial<Record<ContractTypes.ActivitiesChatContextFilter, number>>;
type ActivityEventListType = ActivityContracts.ActivityEventRepositoryItemType;
type ActivityEventListItem = InfoCardData;
type ActivityRateListItem = ImageCardData;
type ActivityChatListItem = ActivityChatSingleRowData;
type ActivityListItem = ActivityEventListItem | ActivityRateListItem | ActivityChatListItem;
type ActivitiesSmartListConverterQuery = ListQuery<ActivitiesSmartListFilters> & {
  context?: {
    rateUsers?: readonly UserDto[];
  };
};

interface ActivityDateTimeRange {
  startIso: string;
  endIso: string;
}

type ActivitiesPopupMenuContext =
  | { menu: 'primary'; value: ContractTypes.ActivitiesPrimaryFilter }
  | { menu: 'event-scope'; value: ContractTypes.ActivitiesEventScope }
  | { menu: 'chat-context'; value: ContractTypes.ActivitiesChatContextFilter }
  | { menu: 'rate'; value: ContractTypes.RateFilterKey }
  | { menu: 'rate-social'; value: string }
  | { menu: 'secondary'; value: ContractTypes.ActivitiesSecondaryFilter }
  | { menu: 'view'; value: ContractTypes.ActivitiesView }
  | { menu: 'support-case'; value: ContractTypes.SupportCaseFilter }
  | { menu: 'quick-action'; value: 'explore' | 'create' };

@Component({
  selector: 'app-activities-popup',
  standalone: true,
  imports: [
    RowViewPipe,
    CommonModule,
    MatIconModule,
    SmartListComponent,
    ActivitiesEventTemplateComponent,
    ActivitiesChatTemplateComponent,
    ActivitiesRateTemplateComponent,
    BlockedContactsPopupComponent, ChatRequestsPopupComponent,
    EventCheckoutPopupComponent,
    PopupComponent,
  ],
  templateUrl: './activities-popup.component.html',
  styleUrl: './activities-popup.component.scss',
  providers: [AppMenuDispatcher],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ActivitiesPopupComponent implements OnDestroy {
  private readonly popupAdapters = inject(POPUP_ADAPTERS);
  private static readonly ACTIVITY_LIST_POLL_INTERVAL_MS = 30000;

  // ── injected ──────────────────────────────────────────────────────────────
  private readonly activityInviteCandidatesService = inject(ActivityInviteCandidatesService);
  readonly externalInvites = inject(ActivityInvitePopupStore);
  private readonly followingStore = inject(FollowingStore);
  protected readonly cdr = inject(ChangeDetectorRef);
  protected readonly activitiesStore = inject(ActivitiesPopupStore);
  protected readonly chatAccess = inject(ContactChatAccessStore);
  protected blockedOpen = false;
  protected requestsOpen = false;
  private readonly activitiesService = inject(ActivitiesService);
  protected readonly eventEditorStore = inject(EventEditorPopupStore);
  protected readonly ratesService = inject(RatesService);
  protected readonly activityMembersService = inject(ActivityMembersService);
  protected readonly activityResourcesService = inject(ActivityResourcesService);
  private readonly chatsService = inject(EventChatsService);
  private readonly pollCoordinator = inject(UiPollCoordinator);
  protected readonly eventsService = inject(EventsService);
  protected readonly usersService = inject(WorkspaceUsersService);
  private readonly userProfileStore = inject(WorkspaceUserProfileStore);
  private readonly runtimeStore = inject(AppRuntimeStore);
  private readonly activityStore = inject(ActivityStore);
  protected readonly campaigns = inject(CampaignsStore);
  private readonly workspace = inject(GroupWorkspaceContextService);
  protected readonly memberMenuStore = inject(MemberMenuStore);
  protected readonly eventSubeventsStore = inject(EventSubeventsPopupStore);
  private readonly assetStore = inject(AssetStore);
  protected readonly dialogStore = inject(DialogStore);
  protected readonly profileStore = inject(WorkspaceProfileStore);
  private readonly eventCheckoutDraftStore = inject(EventCheckoutDraftStore);
  private readonly eventCheckoutDialogStore = inject(EventCheckoutDialogStore);
  private readonly i18nService = inject(I18nService);
  private readonly explanationGuide = inject(ExplanationGuideService);
  readonly activitiesRates = new ActivitiesRatesController({
    isWork: () => this.workspace.isWork(),
    campaignMenuItems: row => {
      const c = this.campaigns.activityCampaign();
      return c && c.ownerUserId !== this.userProfileStore.activeUserId() && row?.userId === c.ownerUserId && (row.scoreGiven ?? 0) > 0
        ? [{ id: 'ask-campaign', label: 'campaign.ask', icon: 'chat', palette: 'blue', context: c }] : [];
    },
    getActiveUserGender: () => this.activeUser.gender,
    getActivitiesPrimaryFilter: () => this.activitiesPrimaryFilter(),
    getActivitiesRateSocialBadgeEnabled: () => this.activitiesRateSocialBadgeEnabled(),
    getActivitiesRateSocialBadgeEnabledForFilter: filter => filter.startsWith('pair')
      ? this.activitiesPairRateSocialBadgeEnabled()
      : this.activitiesIndividualRateSocialBadgeEnabled(),
    getFilteredActivityRows: () => this.filteredActivityRows,
    getRateItems: () => this.ratesService.peekRateItemsByUser(this.activeUser.id, this.campaigns.activityCampaign()?.id),
    getSmartListCursorItem: () => this.activitiesSmartList?.cursorItem() ?? null,
    getActivitiesListScrollElement: () => this.activitiesSmartList?.scrollElement() ?? null,
    getPaginationMenuHeight: () => this.activitiesSmartList?.paginationMenuHeightPx() ?? 0,
    isPaginationMenuTarget: target => this.activitiesSmartList?.isPaginationMenuTarget(target) ?? false,
    isMobileView: () => this.isMobileView(),
    isCalendarLayoutView: () => this.isCalendarLayoutView(),
    shouldShowFullscreenToggle: () => this.shouldShowRatesFullscreenToggle(),
    isFullscreenPaginationAnimating: () => this.activitiesSmartList?.isFullscreenPaginationAnimating() ?? false,
    getRatingScale: () => this.activityRatingScale,
    getActivityRateEditorSlideDurationMs: () => this.activityRateEditorSlideDurationMs,
    getSelectedRateId: () => this.selectedActivityRateId,
    setSelectedRateId: value => { this.selectedActivityRateId = value; },
    getEditorClosing: () => this.activityRateEditorClosing,
    setEditorClosing: value => { this.activityRateEditorClosing = value; },
    getEditorCloseTimer: () => this.activityRateEditorCloseTimer,
    setEditorCloseTimer: value => { this.activityRateEditorCloseTimer = value; },
    getEditorLiftAnimationFrame: () => this.activityRateEditorLiftAnimationFrame,
    setEditorLiftAnimationFrame: value => { this.activityRateEditorLiftAnimationFrame = value; },
    getEditorOpenScrollTop: () => this.activityRateEditorOpenScrollTop,
    setEditorOpenScrollTop: value => { this.activityRateEditorOpenScrollTop = value; },
    getLastEditorLiftDelta: () => this.lastActivityRateEditorLiftDelta,
    setLastEditorLiftDelta: value => { this.lastActivityRateEditorLiftDelta = value; },
    getLastIndicatorPulseRowId: () => this.lastRateIndicatorPulseRowId,
    setLastIndicatorPulseRowId: value => { this.lastRateIndicatorPulseRowId = value; },
    getFullscreenMode: () => this.activitiesRatesFullscreenMode(),
    setFullscreenMode: value => this.activitiesStore.setActivitiesRatesFullscreenMode(value),
    getActivityRateBlinkUntilByRowId: () => this.activityRateBlinkUntilByRowId,
    getActivityRateBlinkTimeoutByRowId: () => this.activityRateBlinkTimeoutByRowId,
    setSelectedRateIdInContext: value => this.activitiesStore.setActivitiesSelectedRateId(value),
    recordActivityRate: (item, score, direction, snapshot) => this.ratesService.recordActivityRate(this.activeUser.id, item, score, direction, snapshot),
    syncVisibleRateItem: item => this.syncVisibleRateItem(item),
    refreshRateCards: rowId => this.refreshActivitiesRateCards(rowId),
    markForCheck: () => this.cdr.markForCheck(),
    runAfterNextPaint: task => this.runAfterActivitiesNextPaint(task),
    runAfterRender: task => this.runAfterActivitiesRender(task)
  });
  readonly activitiesEvents = new ActivitiesEventsController(this as never);
  readonly activitiesChats = new ActivitiesChatsController(this as never);
  protected readonly activitiesRateTemplateContext: ActivitiesRateTemplateContext = this.activitiesRates.templateContext;
  // ── Self-contained data state (no host inputs) ───────────────────────────
  private readonly isMobileView = signal(false);
  protected get activeUser(): UserDto {
    return this.userProfileStore.activeUserProfile() as UserDto | null
      ?? this.createFallbackActiveUser();
  }

  protected get chatBadge(): number { return this.userProfileStore.liteChatCount() ?? this.activityCounterValue('chats'); }
  protected get eventsBadge(): number { return this.activityCounterValue('events'); }
  protected get allEventsScopeBadge(): number { return this.eventCounterValue('all'); }
  protected get pendingBadge(): number { return this.eventCounterValue('pending'); }
  protected get hostingBadge(): number { return this.activityCounterValue('hosting'); }
  protected get invitationsBadge(): number { return this.activityCounterValue('invitations'); }
  protected get draftsBadge(): number { return this.eventCounterValue('drafts'); }
  protected get watchlistBadge(): number { return this.eventCounterValue('watchlist'); }
  protected get trashBadge(): number { return this.eventCounterValue('trash'); }
  protected get gameBadge(): number { return this.activityCounterValue('game'); }

  protected activeHostingIds: ReadonlySet<string> = new Set<string>();

  protected activityDateTimeRangeById: Record<string, ActivityDateTimeRange> = {};

  protected eventDatesById: Record<string, string> = {};
  protected hostingDatesById: Record<string, string> = {};

  protected eventDistanceById: Record<string, number> = {};
  protected hostingDistanceById: Record<string, number> = {};
  protected readonly activityImageById: Record<string, string> = {};
  protected readonly activityCapacityById: Record<string, string> = {};
  protected readonly activityPendingMembersById: Record<string, number> = {};
  protected readonly eventVisibilityById: Record<string, AppConstants.EventVisibility> = {};
  private readonly eventCapacityById: Record<string, ContractTypes.EventCapacityRange> = {};
  protected readonly activityMembersByRowId: Record<string, ActivityContracts.ActivityMemberDTO[]> = {};
  private readonly activitiesEventCardRevision = signal(0);
  private readonly eventRevisions = new Map<string, WritableSignal<number>>();
  private readonly activitiesRateCardRevision = signal(0);
  private readonly rateRevisions = new Map<string, WritableSignal<number>>();
  protected readonly leavingActivityRowIds = new Set<string>();
  protected readonly activityRowExitAnimationMs = 180;
  private lastAppliedActivityMembersUpdatedMs = 0;
  private lastAppliedActivityRuntimeUpdatedMs = 0;
  private lastAppliedActivityChatMetricBucketPatchUpdatedMs = 0;
  private unregisterActivitiesExplanationContext: (() => void) | null = null;
  private activitiesExplanationContextKey: string | null = null;
  protected get assetCards(): AppDTOs.AssetDTO[] {
    return this.assetStore.assetCards();
  }

  private activityCounterValue(key: ActivityCounterKey): number {
    const activeUser = this.userProfileStore.activeUserProfile();
    const activeUserId = activeUser?.id?.trim() ?? '';
    if (!activeUser || !activeUserId) {
      return 0;
    }
    const overrides = this.activityStore.getUserCounterOverrides(activeUserId);
    return this.normalizeBadgeCounter(overrides[key] ?? activeUser.activities?.[key]);
  }

  private eventCounterValue(key: ActivityEventCounterKey): number {
    const activeUser = this.userProfileStore.activeUserProfile();
    const activeUserId = activeUser?.id?.trim() ?? '';
    if (!activeUser || !activeUserId) {
      return 0;
    }
    const overrides = this.activityStore.getUserCounterOverrides(activeUserId);
    return this.normalizeBadgeCounter(overrides.event?.[key] ?? activeUser.activities?.event?.[key]);
  }

  private normalizeBadgeCounter(value: unknown): number {
    const numericValue = Number(value);
    if (!Number.isFinite(numericValue)) {
      return 0;
    }
    return Math.max(0, Math.trunc(numericValue));
  }

  // ── ViewChild refs ────────────────────────────────────────────────────────
  @ViewChild('activitiesSmartList')
  protected activitiesSmartList?: SmartListComponent<ActivityListItem, ActivitiesSmartListFilters>;
  // ── Static data ───────────────────────────────────────────────────────────
  protected readonly activityRatingScale   = APP_STATIC_DATA.activityRatingScale;

  protected get isBlockedUser(): boolean {
    return this.userProfileStore.activeUserProfile()?.profileStatus === 'blocked';
  }

  protected readonly activitiesPrimaryFilter = this.activitiesStore.activitiesPrimaryFilter;
  private readonly activitiesEventScope = this.activitiesStore.activitiesEventScope;
  private readonly activitiesSecondaryFilter = this.activitiesStore.activitiesSecondaryFilter;
  private readonly activitiesSupportCaseFilter = this.activitiesStore.activitiesSupportCaseFilter;
  private readonly hostingPublicationFilter = this.activitiesStore.activitiesHostingPublicationFilter;
  private readonly activitiesView = this.activitiesStore.activitiesView;
  private readonly activitiesRatesFullscreenMode = this.activitiesStore.activitiesRatesFullscreenMode;
  private readonly activitiesPairRateSocialBadgeEnabled = this.activitiesStore.activitiesPairRateSocialBadgeEnabled;
  private readonly activitiesIndividualRateSocialBadgeEnabled = this.activitiesStore.activitiesIndividualRateSocialBadgeEnabled;
  private readonly activitiesRateSocialBadgeEnabled = computed(
    () => !this.workspace.isWork() && this.activitiesStore.activitiesRateSocialBadgeEnabled()
  );
  private readonly activitiesChatContextFilter = computed(() => {
    const filter = this.activitiesStore.activitiesChatContextFilter();
    return this.isChatContextAvailable(filter) ? filter : 'all';
  });
  private readonly activitiesRateFilter = computed(() => {
    const filter = this.activitiesStore.activitiesRateFilter();
    return this.workspace.isWork() && filter.startsWith('pair-') ? 'individual-given' : filter;
  });
  protected showActivitiesViewPicker     = false;
  protected showActivitiesSecondaryPicker = false;
  protected showActivitiesPrimaryPicker = false;
  protected showActivitiesEventScopePicker = false;
  protected showActivitiesChatContextPicker = false;
  protected showActivitiesRatePicker      = false;
  protected showActivitiesQuickActionsMenu = false;
  private readonly activitySmartListItemConverter: UiListConverter<
    unknown,
    ActivityListItem,
    ListQuery<ActivitiesSmartListFilters>
  > = {
    convert: (source, query) => this.convertActivitySmartListItem(source, query),
    convertList: (sources, query) => this.convertActivitySmartListItems(sources, query)
  };
  protected readonly activitiesSmartListConfig: SmartListConfig<ActivityListItem, ActivitiesSmartListFilters> = {
    pageSize: { list: 10, week: 240, month: 240 },
    initialPageSize: 20,
    defaultView: 'day',
    containerClass: () => this.activitiesSmartListClassMap(),
    listLayout: 'card-grid',
    desktopColumns: () => this.activitiesPrimaryFilter() === 'chats' ? 1 : 3,
    snapMode: () => this.activitiesPrimaryFilter() === 'chats' ? 'none' : 'mandatory',
    scrollPaddingTop: '2.6rem',
    pollIntervalMs: () => this.activitiesSmartListPollIntervalMs(),
    headerProgress: {
      enabled: true,
      state: () => this.runtimeStore.isDataSourceAvailable() ? 'active' : 'inactive'
    },
    pagination: {
      retainFullscreen: () => this.shouldShowRatesFullscreenToggle(),
      mode: () => {
        if (!this.shouldShowRatesFullscreenToggle()) {
          return 'scroll';
        }
        return 'rating-stars';
      },
      ratingBarConfig: row => row ? this.activitiesRates.ratingBarConfig() : null,
      ratingBarValue: () => this.activitiesRates.ratingBarValue(),
      onRatingSelect: (_item, score, _query, snapshot) => this.activitiesRates.setSelectedOwnRating(score, snapshot)
    },
    calendarVariant: () => this.activitiesPrimaryFilter() === 'rates' ? 'counter' : 'default',
    cacheable: true,
    sortable: {
      sortKey: row => this.activityRowLocalSortKey(row)
    },
    converter: this.activitySmartListItemConverter,
    groupBy: row => ActivityUtils.activityGroupLabel(
      row,
      this.activitiesView(),
      APP_STATIC_DATA.activityGroupLabels
    ),
    calendar: {
      anchorRadius: 2,
      resolveDateRange: row => this.activityCalendarDateRange(row),
      badgeLabel: row => row.title,
      badgeToneClass: row => this.calendarBadgeToneClass(row),
      badgeColors: {palette: ActivityEventInfoCardConverter.calendarColors,
        resolveKey: row => this.isEventStyleActivity(row) ? ActivityEventInfoCardConverter.calendarColorKey(row) : null}
    },
    emptyLabel: () => this.activitiesEmptyLabel,
    emptyStickyLabel: () => (this.activitiesView() === 'distance' ? '0 km' : 'no.items'),
    showGroupMarker: ({ groupIndex }) => groupIndex > 0 || this.activitiesPrimaryFilter() !== 'chats',
    menuItems: context => this.activitySmartListMenuItems(context)
  };
  protected readonly activitiesSmartListLoadPage: SmartListLoadPage<ActivityListItem, ActivitiesSmartListFilters>
    = (query, context) => from(this.loadActivitiesSmartListPage(query, context));
  // ── Scroll / sticky ───────────────────────────────────────────────────────
  protected activitiesListScrollable  = true;
  protected activitiesStickyValue     = '';
  protected activitiesInitialLoadPending = false;
  private lastHandledActivitiesOpenRevision = 0;
  protected readonly activitiesPageSize  = 10;

  // ── Rates state ───────────────────────────────────────────────────────────
  protected selectedActivityRateId: string | null  = null;
  protected activityRateEditorClosing                = false;
  protected activityRateEditorCloseTimer: ReturnType<typeof setTimeout> | null = null;
  protected activityRateEditorLiftAnimationFrame: number | null = null;
  protected readonly activityRateEditorSlideDurationMs = 180;
  protected activityRateEditorOpenScrollTop: number | null = null;
  protected lastActivityRateEditorLiftDelta = 0;
  protected readonly activityRateBlinkUntilByRowId: Record<string, number>                          = {};
  protected readonly activityRateBlinkTimeoutByRowId: Record<string, ReturnType<typeof setTimeout> | null> = {};

  protected lastRateIndicatorPulseRowId: string | null = null;

  // ── Rates fullscreen state ────────────────────────────────────────────────

  // ── Delete / publish confirms ─────────────────────────────────────────────
  protected stackedActivitiesPopup: 'activityMembers' | null = null;
  protected activityMembersReadOnly = false;
  protected activityMembersPendingOnly = false;
  protected pendingActivityMemberDelete: ActivityContracts.ActivityMemberDTO | null = null;
  protected selectedActivityMembers: ActivityContracts.ActivityMemberDTO[] = [];
  protected selectedActivityMembersTitle = '';
  protected selectedActivityMembersRow: ActivityEventListItem | null = null;
  protected selectedActivityMembersRowId: string | null = null;
  protected readonly trashedActivityRowsByKey: Record<string, ActivityListItem> = {};

  protected getChatLastSender(item: ChatDTO): UserDto {
    return this.activitiesChats.getChatLastSender(item);
  }

  protected getChatMemberCount(item: ChatDTO): number {
    return this.activitiesChats.getChatMemberCount(item);
  }

  protected chatChannelType(item: ChatDTO): ContractTypes.ChatChannelType {
    return this.activitiesChats.chatChannelType(item);
  }

  protected activityChatContextFilterKey(item: ChatDTO): ContractTypes.ActivitiesChatContextFilter | null {
    return this.activitiesChats.activityChatContextFilterKey(item);
  }

  protected openActivityChat(chat: ChatDTO): void {
    this.activitiesChats.openActivityChat(chat);
  }

  protected openActivityChatForRow(sourceItem?: unknown): void {
    const chat = this.chatRecordForSourceItem(sourceItem);
    if (chat) {
      this.openActivityChat(chat);
    }
  }

  protected onActivityRowClick(event: SmartListItemSelectEvent<ActivityListItem, ActivitiesSmartListFilters>): void {
    const row = event.item;
    if (this.activitiesPrimaryFilter() === 'chats') {
      this.openActivityChatForRow(event.sourceItem);
      return;
    }
    if (this.activitiesPrimaryFilter() === 'rates') {
      this.activitiesRates.openEditor(row, event.sourceEvent);
      return;
    }
    if (this.activitiesView() === 'month' || this.activitiesView() === 'week') {
      this.activitiesEvents.runActivityItemViewAction(
        row as ActivityEventListItem,
        event.sourceEvent
      );
      return;
    }
    this.activitiesEvents.onActivityRowClick(row as ActivityEventListItem, event.sourceEvent);
  }

  protected openActivityMembers(row: ActivityListItem, event?: Event): void {
    event?.stopPropagation();
    if (!this.isEventStyleActivity(row)) {
      return;
    }
    if (this.activityEventListTypeForRow(row) !== 'invitations') {
      this.activitiesEvents.openActivityMembers(row, event);
      return;
    }
    const membersRow = this.resolveInvitationActivityMembersRow(row);
    if (this.activityEventListTypeForRow(membersRow) !== 'invitations') {
      this.activitiesEvents.openActivityMembers(membersRow, event);
      return;
    }
    const owner = ActivityEventInfoCardConverter.toActivityMembersOwner(membersRow);
    const summary = this.resolveActivityMembersPopupSummary(membersRow);
    this.memberMenuStore.requestActivitiesNavigation({
      type: 'members',
      ownerId: owner.ownerId,
      ownerType: owner.ownerType,
      subtitle: membersRow.title,
      canManage: this.activityEventDTOIsAdmin(this.eventsService.peekKnownItemById(this.activeUser.id, membersRow.id)),
      acceptedMembers: summary?.acceptedMembers,
      pendingMembers: summary?.pendingMembers,
      capacityTotal: summary?.capacityTotal
    });
  }

  protected onActivityEventCardMenuAction(row: ActivityListItem, action: CardMenuActionEvent<InfoCardData>): void {
    if (!this.isEventStyleActivity(row)) {
      return;
    }
    if (action.actionId === 'externalInfo') {
      UiLinkUtils.openExternalUrl(UiLinkUtils.normalizeHttpUrl(this.activityEventMenuSubjectFromRow(row)?.sourceLink));
      return;
    }
    if (action.actionId === 'followOrganizer' || action.actionId === 'unfollowOrganizer') {
      const organizerId = this.activityEventMenuSubjectFromRow(row)?.ownerUserId;
      if (organizerId) this.changeActivityOrganizerFollow(organizerId, row as ActivityEventListItem, action.actionId === 'followOrganizer');
      return;
    }
    if (action.actionId === 'removeWatchlist') {
      void this.removeActivityEventFromWatchlist(row as ActivityEventListItem);
      return;
    }
    this.activitiesEvents.onActivityEventCardMenuAction(row, action);
  }

  private changeActivityOrganizerFollow(organizerId: string, row: ActivityEventListItem, followed: boolean): void {
    const label = followed ? 'event.following.follow' : 'event.following.unfollow';
    this.activitiesSmartList?.closeMenu();
    this.dialogStore.open({
      title: `${label}.question`, message: this.activityEventDTOFromVisibleSource(row)?.creatorName,
      confirmLabel: label, cancelLabel: 'cancel', confirmPalette: 'cyan', failureMessage: 'event.following.failed',
      onConfirm: async () => {
        await this.followingStore.change(organizerId, followed);
        this.cdr.markForCheck();
      }
    });
  }

  private async removeActivityEventFromWatchlist(row: ActivityEventListItem): Promise<void> {
    const activeUserId = this.activeUser.id.trim();
    const dto = this.activityEventDTOFromVisibleSource(row);
    if (!activeUserId || !row.id.trim()) {
      return;
    }
    const result = await this.eventsService.unwatchEvent(activeUserId, row.id);
    if (!result) {
      return;
    }
    this.activityStore.signalUserEventCounterSnapshot(activeUserId, result.eventCounters);
    if (!result.watched && this.activitiesEventScope() === 'watchlist') {
      this.removeVisibleActivityEventRow(row.id);
    } else if (dto) {
      this.applyActivityEventSync({ ...dto, watched: result.watched });
    }
    this.cdr.markForCheck();
  }

  protected activitySmartListMenuItems(
    context: SmartListMenuItemsContext<ActivityListItem, ActivitiesSmartListFilters>
  ): readonly AppMenuItem<string, unknown>[] {
    return this.activityEventMenuItems(context.item, context.menu.items);
  }

  protected readonly activityEventRow = (row: ActivityListItem) => ({
    revision: this.activitiesEventCardRevision() + this.cardRevision(this.eventRevisions, this.activityRowIdentity(row))(),
    menuIds: this.activityEventMenuItems(row).map(item => item.id).join('\n')
  });

  private activityEventMenuItems(row: ActivityListItem | null, fallback: readonly AppMenuItem<string, unknown>[] = []): readonly AppMenuItem<string, unknown>[] {
    const subject = this.activityEventMenuSubjectFromRow(row);
    if (!subject) return fallback;
    const activeUserId = this.userProfileStore.activeUserId().trim() || this.activeUser.id;
    return ActivityEventInfoCardMenuConverter.convert(subject, { activeUserId });
  }

  protected onActivityMenuSelect(event: AppMenuItemSelectEvent<string, unknown>): void {
    const chat = event.context as { menu?: string; sourceItem?: unknown; card?: ActivityChatListItem } | undefined;
    if (chat?.menu === 'activity-chat') {
      if (event.id === 'inviteMembers') {
        const room = this.chatRecordForSourceItem(chat.sourceItem);
        if (room?.channelType === 'contact') this.openChatRequestPicker(room);
        else if (room) this.openEventChatInvite(room);
        return;
      }
      if (event.id === 'leaveResource') {
        const room = this.chatRecordFromSourceItem(chat.sourceItem);
        if (room?.canLeave && chat.card?.smartListKey) {
          this.activitiesEvents.leaveEventFromChat(room, chat.card.smartListKey);
          return;
        }
      }
      if (event.id === 'blockUser' || event.id === 'leaveResource') {
        this.chatAccess.confirmChannelAction(event, this.dialogStore, this.chatsService, (row, counters) => {
          if (counters) {
            this.activityStore.signalUserChatCounterSnapshot(this.activeUser.id, counters.chats, counters.chatCounters);
          }
          if (row.smartListKey) this.activitiesSmartList?.removeVisibleItemByIdentity(row.smartListKey);
        }, () => { void this.activitiesSmartList?.refreshVisibleItems().catch(() => undefined); });
        return;
      }
      const action = this.supportCaseActionForMenuAction(event.id);
      if (action) this.onSupportCaseAction(chat.sourceItem, action);
      return;
    }
    if (event.id === 'ask-campaign') {
      const campaign = this.campaigns.activityCampaign();
      if (campaign) void this.campaigns.ask(campaign);
      return;
    }
    if (this.activitiesRates.handleMenuSelect(event)) {
      return;
    }
    const context = event.context as ActivityEventInfoCardMenuContext | undefined;
    if (context?.menu !== 'activity-event-card') {
      return;
    }
    const row = this.activityEventRowFromMenuSubject(context.subject);
    if (!row) {
      return;
    }
    this.onActivityEventCardMenuAction(row, {
      id: row.id,
      actionId: context.action.id,
      action: context.action,
      card: row
    });
  }

  private activityEventMenuSubjectFromRow(row: ActivityListItem | null | undefined): ActivityEventInfoCardMenuSubject | null {
    if (!row || !this.isEventStyleActivity(row)) {
      return null;
    }
    const activeUserId = this.userProfileStore.activeUserId().trim() || this.activeUser.id.trim();
    const dto = this.activityEventDTOFromVisibleSource(row)
      ?? this.eventsService.peekKnownItemById(activeUserId, row.id);
    const record = this.eventsService.peekKnownRecordById(activeUserId, row.id);
    const draft = activeUserId ? this.eventCheckoutDraftStore.read(activeUserId, row.id) : null;
    const pendingForActiveUser = this.activityCheckoutPendingForActiveUser(activeUserId, dto, record);
    return {
      ...ActivityEventInfoCardMenuConverter.eventSubject(row, dto),
      cancelled: dto?.cancelled ?? record?.cancelled,
      cancellationRefundsPending: dto?.cancellationRefundsPending ?? record?.cancellationRefundsPending,
      canCancelForFullRefund: dto?.canCancelForFullRefund ?? record?.canCancelForFullRefund,
      eventScope: this.activitiesEventScope(),
      checkoutState: draft?.checkoutState ?? record?.checkoutBasket?.status ?? null,
      watched: dto?.watched ?? record?.watched ?? false,
      sourceLink: dto?.sourceLink ?? record?.sourceLink,
      organizerFollowed: this.followingStore.state().organizerIds.includes(dto?.creatorUserId ?? row.ownerUserId ?? row.ownerId ?? ''),
      checkoutMenuAction: this.activityCheckoutMenuAction(draft, record?.checkoutBasket ?? null, pendingForActiveUser, dto?.checkoutResultState ?? null)
    };
  }

  private activityEventDTOFromVisibleSource(row: ActivityEventListItem): ActivityEventDTO | null {
    const source = this.activitiesSmartList?.sourceItemSnapshot(this.activityRowIdentity(row));
    if (!source || typeof source !== 'object') {
      return null;
    }
    const dto = source as Partial<ActivityEventDTO>;
    return `${dto.id ?? ''}`.trim() === row.id ? dto as ActivityEventDTO : null;
  }

  private activityCheckoutMenuAction(
    draft: EventCheckoutDraft | null,
    basket: EventCheckoutBasket | null | undefined,
    pendingForActiveUser = false,
    fallbackResultState: EventCheckoutResultState | null = null
  ): 'continueBooking' | 'paymentSummary' | null {
    const draftResult = this.activityCheckoutDraftResultState(draft);
    if (draftResult === 'succeeded') {
      return 'paymentSummary';
    }
    if (draftResult && draftResult !== 'deleted') {
      return 'continueBooking';
    }

    const basketResult = this.activityCheckoutBasketResultState(basket) ?? fallbackResultState;
    if (basketResult === 'succeeded') {
      return 'paymentSummary';
    }
    if (basketResult && basketResult !== 'deleted') {
      return 'continueBooking';
    }
    if (pendingForActiveUser) {
      return 'continueBooking';
    }
    return null;
  }

  private activityCheckoutPendingForActiveUser(
    activeUserId: string,
    dto: ActivityEventDTO | null | undefined,
    record: {
      pendingMemberUserIds?: string[];
      invitedMemberUserIds?: string[];
      pendingRequestMemberUserIds?: string[];
      pendingReason?: unknown;
    } | null | undefined
  ): boolean {
    const userId = activeUserId.trim();
    if (!userId) {
      return false;
    }
    const pendingRequestUserIds = [
      ...(dto?.pendingRequestMemberUserIds ?? []),
      ...(record?.pendingRequestMemberUserIds ?? [])
    ].map(candidate => `${candidate ?? ''}`.trim());
    if (pendingRequestUserIds.some(candidate => candidate === userId)) {
      return true;
    }

    const invitedUserIds = new Set([
      ...(dto?.invitedMemberUserIds ?? []),
      ...(record?.invitedMemberUserIds ?? [])
    ].map(candidate => `${candidate ?? ''}`.trim()).filter(Boolean));
    if (invitedUserIds.has(userId)) {
      return false;
    }

    const pendingReason = `${dto?.pendingReason ?? record?.pendingReason ?? ''}`.trim();
    if (pendingReason === 'waitlist' || pendingReason === 'approval') {
      return true;
    }
    return [
      ...(dto?.pendingMemberUserIds ?? []),
      ...(record?.pendingMemberUserIds ?? [])
    ].some(candidate => {
      const candidateUserId = `${candidate ?? ''}`.trim();
      return candidateUserId === userId && !invitedUserIds.has(candidateUserId);
    });
  }

  private activityCheckoutDraftResultState(draft: EventCheckoutDraft | null | undefined): EventCheckoutResultState | null {
    return draft ? this.activityCheckoutBasketResultState({ items: draft.basketItems } as EventCheckoutBasket) : null;
  }

  private activityCheckoutBasketResultState(basket: Pick<EventCheckoutBasket, 'items'> | null | undefined): EventCheckoutResultState | null {
    return ActivityEventDetailDTO.checkoutBasketResultState(basket);
  }

  private activityEventRowFromMenuSubject(subject: ActivityEventInfoCardMenuSubject): ActivityEventListItem | null {
    const row = this.activitiesSmartList?.findVisibleItem(item => item.id === subject.id) ?? null;
    if (!row || !this.isEventStyleActivity(row)) {
      return null;
    }
    return row;
  }

  protected openProfileView(profileView: CardProfileViewData): void {
    if (this.activitiesPrimaryFilter() === 'rates' && this.workspace.isWork()) {
      void this.campaigns.openHistory(profileView);
      return;
    }
    this.profileStore.openProfileView(profileView);
  }

  protected isActivityIdentityTrashed(type: ActivityEventListType, id: string): boolean {
    return this.activitiesEvents.isActivityIdentityTrashed(type, id);
  }

  protected openActivityRowInEventModule(row: ActivityListItem, readOnly: boolean): void {
    if (!this.isEventStyleActivity(row)) {
      return;
    }
    this.activitiesEvents.openActivityRowInEventModule(row, readOnly);
  }

  // =========================================================================
  // Lifecycle
  // =========================================================================

  constructor() {
    this.hydrateStandaloneFallbackState();
    this.syncMobileViewFromViewport();

    effect(() => {
      const store = this.activitiesStore;
      if (store.activitiesChatContextFilter() !== this.activitiesChatContextFilter()) {
        store.setActivitiesChatContextFilter('all');
      }
      this.requestsOpen = this.chatAccess.requestsOpen();
      this.blockedOpen = this.chatAccess.blockedOpen();
      this.showActivitiesViewPicker      = store.activitiesShowViewPicker();
      this.showActivitiesSecondaryPicker = store.activitiesShowSecondaryPicker();
      this.activitiesStickyValue         = store.activitiesStickyValue();
      this.selectedActivityRateId        = store.activitiesSelectedRateId();
      this.cdr.markForCheck();
    });

    effect(() => {
      this.userProfileStore.activeUserProfile();
      this.bumpActivitiesEventCardRevision();
      this.refreshSectionBadges();
      this.cdr.markForCheck();
    });

    effect(() => {
      const isOpen = this.activitiesStore.activitiesOpen();
      const primaryFilter = this.activitiesStore.activitiesPrimaryFilter();
      const contextKey = isOpen && primaryFilter === 'rates'
        ? 'activities.rates'
        : isOpen && primaryFilter === 'chats'
          ? 'chats'
          : isOpen && primaryFilter === 'events'
            ? 'events'
            : null;
      this.setActivitiesExplanationContext(contextKey);
    });

    effect(() => {
      const request = this.eventSubeventsStore.eventSubeventsListPopup();
      if (!request || request.host !== 'activities' || !this.activitiesStore.activitiesOpen()) {
        return;
      }
      void this.eventSubeventsStore.ensureEventSubeventsListPopupLoaded();
    });

    effect(() => {
      const patch = this.activitiesStore.eventChatRowPatch();
      if (!patch) {
        return;
      }
      untracked(() => {
        this.applyEventChatRowPatch(patch);
        this.refreshSectionBadges();
        this.cdr.markForCheck();
      });
    });

    effect(() => {
      if (this.isEventActivitiesPrimaryFilter() && this.activitiesSecondaryFilter() === 'relevant') {
        this.activitiesStore.setActivitiesSecondaryFilter('recent');
      }
    });

    // React to open events: reset scroll state whenever the popup is opened.
    effect(() => {
      const isOpen = this.activitiesStore.activitiesOpen();
      const openRevision = this.activitiesStore.activitiesOpenRevision();
      if (!isOpen) {
        this.lastHandledActivitiesOpenRevision = openRevision;
        return;
      }
      if (openRevision !== this.lastHandledActivitiesOpenRevision) {
        this.lastHandledActivitiesOpenRevision = openRevision;
        this.onActivitiesOpened();
      }
    });

    effect(() => {
      const message = this.activitiesStore.activityEventSync();
      if (!message) {
        return;
      }
      this.applyActivityEventSyncMessage(message);
      this.activitiesStore.clearActivityEventSync();
      this.cdr.markForCheck();
    });

    effect(() => {
      this.eventCheckoutDraftStore.drafts();
      this.bumpActivitiesEventCardRevision();
      this.refreshSectionBadges();
      this.cdr.markForCheck();
    });

    effect(() => {
      const sync = this.activityStore.activityMembersSync();
      if (!sync || sync.updatedMs <= this.lastAppliedActivityMembersUpdatedMs) {
        return;
      }
      // Membership summaries are absolute, idempotent read-model updates. Keep
      // the underlying Activities card current while an editor or Members
      // surface is stacked above it; otherwise only a later poll repairs its
      // capacity/pending badge.
      this.lastAppliedActivityMembersUpdatedMs = sync.updatedMs;
      this.applyActivityMembersSyncState(sync);
      this.cdr.markForCheck();
    });

    effect(() => {
      const sync = this.activityStore.activityEventRuntimeSync();
      if (!sync || sync.updatedMs <= this.lastAppliedActivityRuntimeUpdatedMs) {
        return;
      }
      this.lastAppliedActivityRuntimeUpdatedMs = sync.updatedMs;
      if (!this.activitiesStore.activitiesOpen() || !this.isEventActivitiesPrimaryFilter()) {
        return;
      }
      this.applyActivityEventRuntimeSync(sync);
      this.cdr.markForCheck();
    });

    effect(() => {
      const patch = this.activityStore.activityChatMetricBucketPatch();
      if (!patch || patch.updatedMs <= this.lastAppliedActivityChatMetricBucketPatchUpdatedMs) {
        return;
      }
      this.lastAppliedActivityChatMetricBucketPatchUpdatedMs = patch.updatedMs;
      this.applyActivityChatMetricBucketPatch(patch);
      this.cdr.markForCheck();
    });

    effect(() => {
      this.assetStore.assetListRevision();
      this.cdr.markForCheck();
    });

  }

  @HostListener('window:keydown.escape', ['$event'])
  protected onEscapePressed(event: Event): void {
    const keyboardEvent = event as KeyboardEvent;
    if (keyboardEvent.defaultPrevented) {
      return;
    }
    if (!this.activitiesStore.activitiesOpen()) {
      return;
    }
    if (this.dialogStore.dialog()) {
      return;
    }
    if (this.eventEditorStore.isOpen()) {
      return;
    }
    event.stopPropagation();
    this.closeActivitiesPopup();
  }

  @HostListener('window:resize')
  protected onViewportResize(): void {
    this.syncMobileViewFromViewport();
  }

  /** Called once each time the service opens the popup. */
  private onActivitiesOpened(): void {
    this.resetActivitiesStateForOpen();
    this.activitiesRates.clearEditorState();
    this.resetActivitiesScroll();
  }

  private resetActivitiesStateForOpen(): void {
    this.activitiesSmartList?.replaceVisibleItems([], { total: 0 });
    this.eventRevisions.clear();
    this.rateRevisions.clear();
    this.activitiesStickyValue = '';
    this.lastRateIndicatorPulseRowId = null;
    this.showActivitiesPrimaryPicker = false;
    this.showActivitiesEventScopePicker = false;
    this.showActivitiesChatContextPicker = false;
    this.showActivitiesRatePicker = false;
    this.showActivitiesQuickActionsMenu = false;
  }

  ngOnDestroy(): void {
    this.activitiesRates.clearEditorState();
    this.activitiesSmartList?.clearHostedLoading();
    this.clearActivitiesExplanationContext();
  }

  private setActivitiesExplanationContext(contextKey: string | null): void {
    if (this.activitiesExplanationContextKey === contextKey) {
      return;
    }
    this.clearActivitiesExplanationContext();
    if (!contextKey) {
      return;
    }
    this.activitiesExplanationContextKey = contextKey;
    this.unregisterActivitiesExplanationContext = this.explanationGuide.registerContext(contextKey);
  }

  private clearActivitiesExplanationContext(): void {
    this.unregisterActivitiesExplanationContext?.();
    this.unregisterActivitiesExplanationContext = null;
    this.activitiesExplanationContextKey = null;
  }

  private createFallbackActiveUser(): UserDto {
    return {
      id: this.userProfileStore.activeUserId().trim(),
      name: 'Demo User',
      age: 0,
      birthday: '',
      city: '',
      height: '',
      physique: '',
      languages: [],
      horoscope: '',
      initials: 'DU',
      gender: 'woman',
      statusText: '',
      hostTier: '',
      traitLabel: '',
      completion: 0,
      headline: '',
      about: '',
      images: [],
      profileStatus: 'public',
      activities: { game: 0, chats: 0, invitations: 0, events: 0, hosting: 0 }
    };
  }

  private hydrateStandaloneFallbackState(): void {
    this.refreshSectionBadges();
  }

  private activitiesSmartListPollIntervalMs(): number {
    return this.activitiesStore.activitiesOpen()
      && !this.isCalendarLayoutView()
      && !this.dialogStore.dialog()
      && !this.activitiesStore.eventChatSession()
      ? ActivitiesPopupComponent.ACTIVITY_LIST_POLL_INTERVAL_MS
      : 0;
  }

  private applyEventChatRowPatch(patch: EventChatRowPatch): void {
    const smartList = this.activitiesSmartList;
    const chatId = `${patch.chatId ?? ''}`.trim();
    const ownerId = `${patch.ownerId ?? ''}`.trim();
    const channelType = `${patch.channelType ?? ''}`.trim();
    if (!smartList || (!chatId && !ownerId) || this.activitiesPrimaryFilter() !== 'chats' || this.isCalendarLayoutView()) {
      return;
    }
    const matchedRow = (smartList.itemsSnapshot() ?? [])
      .find(row => this.matchesEventChatRowPatch(row as ActivityChatListItem, chatId, ownerId, channelType));
    const identity = matchedRow ? this.activityRowIdentity(matchedRow) : '';
    const sourceChat = identity
      ? this.chatRecordFromSourceItem(smartList.sourceItemSnapshot(identity))
      : null;
    if (sourceChat) {
      const nextChat = this.cloneChatRecord(sourceChat);
      if (patch.unread !== undefined) {
        nextChat.unread = this.normalizeBadgeCounter(patch.unread);
      }
      if (patch.lastMessage !== undefined) {
        nextChat.lastMessage = `${patch.lastMessage ?? ''}`;
      }
      if (patch.lastSenderId !== undefined) {
        nextChat.lastSenderId = `${patch.lastSenderId ?? ''}`.trim();
      }
      if (patch.dateIso !== undefined) {
        nextChat.dateIso = `${patch.dateIso ?? ''}`.trim() || undefined;
      }
      if (patch.ownerStatus !== undefined) {
        nextChat.ownerStatus = patch.ownerStatus;
      }
      if (patch.headerRevision !== undefined) {
        nextChat.revision = Math.max(1, Math.trunc(Number(patch.headerRevision) || 1));
      }
      smartList.patchConvertedVisibleItem(nextChat, {
        predicate: row => this.matchesEventChatRowPatch(row as ActivityChatListItem, chatId, ownerId, channelType)
      });
      return;
    }
    smartList.patchVisibleItem(
      row => this.matchesEventChatRowPatch(row as ActivityChatListItem, chatId, ownerId, channelType),
      row => this.patchActivityChatRow(row as ActivityChatListItem, patch) as ActivityListItem
    );
  }

  private matchesEventChatRowPatch(
    row: ActivityChatListItem,
    chatId: string,
    ownerId: string,
    channelType: string
  ): boolean {
    if (chatId) {
      return `${row.id ?? ''}`.trim() === chatId;
    }
    if (ownerId) {
      return `${row.ownerId ?? ''}`.trim() === ownerId
        && this.matchesEventChatRowChannelType(row, channelType);
    }
    return false;
  }

  private matchesEventChatRowChannelType(row: ActivityChatListItem, channelType: string): boolean {
    if (!channelType) {
      return true;
    }
    const rowStatus = `${(row as { status?: unknown }).status ?? ''}`.trim();
    if (rowStatus === channelType) {
      return true;
    }
    return channelType === 'supportCase' && this.supportStatusFromRowStatus(rowStatus) !== null;
  }

  private patchActivityChatRow(row: ActivityChatListItem, patch: EventChatRowPatch): ActivityChatListItem {
    let next: ActivityChatListItem = row;
    const cloneNext = (): ActivityChatListItem => next === row ? { ...row } : next;

    if (patch.unread !== undefined) {
      const unread = this.normalizeBadgeCounter(patch.unread);
      if ((next.unread ?? 0) !== unread || ((next as { badgeCount?: number | null }).badgeCount ?? 0) !== unread) {
        next = cloneNext();
        next.unread = unread;
        (next as { badgeCount?: number | null }).badgeCount = unread;
        next.sortScore = unread * 10 + Math.max(0, Math.trunc(Number(next.memberCount) || 0));
      }
    }

    if (patch.lastMessage !== undefined) {
      const detail = `${patch.lastMessage ?? ''}`.trim();
      if ((next.detail ?? '') !== detail) {
        next = cloneNext();
        next.detail = detail;
      }
    }

    if (patch.dateIso !== undefined) {
      const dateIso = `${patch.dateIso ?? ''}`.trim() || undefined;
      if ((next.dateIso ?? undefined) !== dateIso) {
        next = cloneNext();
        next.dateIso = dateIso;
      }
    }

    if (patch.lastSenderId !== undefined) {
      const senderName = this.resolveActivityChatRowSenderName(patch.lastSenderId);
      if (senderName && next.title !== senderName) {
        next = cloneNext();
        next.title = senderName;
      }
    }

    if (patch.ownerStatus !== undefined || patch.headerRevision !== undefined) {
      const ownerStatus = patch.ownerStatus === undefined
        ? next.chatOwnerStatus ?? null
        : patch.ownerStatus;
      const headerRevision = patch.headerRevision === undefined
        ? next.chatRevision
        : Math.max(1, Math.trunc(Number(patch.headerRevision) || 1));
      if (next.chatOwnerStatus !== ownerStatus || next.chatRevision !== headerRevision) {
        next = cloneNext();
        next.chatOwnerStatus = ownerStatus;
        next.chatRevision = headerRevision;
        const retainedBadges = (next.badges ?? []).filter(
          badge => badge.className !== 'event-chat-owner-status-badge'
        );
        next.badges = ownerStatus === 'DR'
          ? [...retainedBadges, {
            label: this.i18nService.translate('activities.chat.event.status.underReview'),
            title: this.i18nService.translate('activities.chat.event.status.underReview'),
            tone: 'warning',
            position: 'inline',
            className: 'event-chat-owner-status-badge'
          }]
          : retainedBadges;
      }
    }

    return next;
  }

  private resolveActivityChatRowSenderName(senderId: string | null | undefined): string | null {
    const normalizedSenderId = `${senderId ?? ''}`.trim();
    if (!normalizedSenderId) {
      return null;
    }
    if (normalizedSenderId === this.activeUser.id) {
      return this.activeUser.name;
    }
    return this.usersService.peekCachedUserById(normalizedSenderId)?.name ?? null;
  }

  private doesChatMatchActiveContextFilter(chat: ChatDTO): boolean {
    if (this.isAdminServiceChatMode()) {
      return this.doesChatMatchActiveSupportCaseFilter(chat);
    }
    const filter = this.chatPageContextFilter();
    const context = this.activitiesChats.activityChatContextFilterKey(chat);
    return (Array.isArray(filter) ? !!context && filter.includes(context) : filter === 'all' || context === filter)
      && this.doesChatMatchActiveSupportCaseFilter(chat);
  }

  protected isAdminServiceChatMode(): boolean {
    return this.activitiesStore.activitiesAdminServiceOnly();
  }

  protected readonly popupModel = computed(() => {
    this.i18nService.revision();
    return this.activitiesPopupModel();
  });

  private activitiesPopupModel(): PopupModel<ActivitiesPopupMenuContext> {
    const headerControls = this.activitiesPopupHeaderControls();
    const toolbarControls = this.activitiesPopupToolbarControls();
    if (this.activitiesStore.activitiesPrimaryFilter() === 'chats' && !this.activitiesStore.activitiesAdminServiceOnly()) {
      toolbarControls.push({
        id: 'request-chat', align: 'end', icon: 'add_comment', label: 'chat.request', ariaLabel: 'chat.request',
        palette: 'green', compactOnMobile: true
      });
      headerControls.push(this.chatAccess.incomingControl(), this.chatAccess.blockedControl());
    }
    const campaign = this.activitiesHeaderLineTwo();
    return {
      title: 'activities',
      subtitle: campaign || this.activitiesHeaderLineOne(),
      secondarySubtitle: campaign ? this.activitiesHeaderLineOne() : '',
      ariaLabel: 'activities',
      closeAriaLabel: 'activity.popup.close.aria',
      size: 'wide',
      height: 'full',
      headerTone: 'accent',
      bodyLayout: 'fill',
      headerControls,
      toolbarControls,
      onClose: () => this.closeActivitiesPopup(),
      onAction: event => this.onActivitiesPopupAction(event),
      onMenuSelect: event => this.onActivitiesPopupMenuSelect(event)
    };
  }

  private onActivitiesPopupAction(event: PopupActionEvent): void {
    switch (event.action.id) {
      case 'request-chat':
        this.openChatRequestPicker();
        return;
      case 'chat-blocked':
        this.chatAccess.blockedOpen.set(true);
        return;
      case 'chat-requests':
        this.chatAccess.requestsOpen.set(true);
        return;
      case 'campaign-filter':
        void this.campaigns.open(campaign => this.campaigns.activityCampaign.set(campaign), this.campaigns.activityCampaign()?.id);
        return;
      case 'event-explore':
        this.requestOpenEventExplore();
        return;
      case 'rates-fullscreen-toggle':
        this.activitiesRates.toggleFullscreenMode(event.sourceEvent);
        return;
      default:
        return;
    }
  }

  private onActivitiesPopupMenuSelect(event: PopupMenuSelectEvent<ActivitiesPopupMenuContext>): void {
    const context = event.itemSelect.context;
    if (!context) {
      return;
    }
    switch (context.menu) {
      case 'primary':
        this.selectActivitiesPrimaryFilter(context.value);
        return;
      case 'event-scope':
        this.selectActivitiesEventScope(context.value);
        return;
      case 'chat-context':
        this.selectActivitiesChatContextFilter(context.value);
        return;
      case 'rate':
        this.selectActivitiesRateFilter(context.value);
        return;
      case 'rate-social':
        this.toggleRateSocialBadge();
        return;
      case 'secondary':
        this.selectActivitiesSecondaryFilter(context.value);
        return;
      case 'view':
        this.setActivitiesView(context.value, event.itemSelect.sourceEvent);
        return;
      case 'support-case':
        this.selectActivitiesSupportCaseFilter(context.value);
        return;
      case 'quick-action':
        if (context.value === 'explore') {
          this.requestOpenEventExplore();
          return;
        }
        this.requestOpenEventEditor();
        return;
      default:
        return;
    }
  }

  protected onChatAvailable(chat: ChatDTO | undefined): void {
    if (this.activitiesPrimaryFilter() !== 'chats') return;
    if (!chat) {
      const filter = this.activitiesChatContextFilter();
      if (!this.isAdminServiceChatMode() && (filter === 'all' || filter === 'contacts')) {
        void this.activitiesSmartList?.refreshVisibleItems().catch(() => undefined);
      }
    } else if (this.doesChatMatchActiveContextFilter(chat)) {
      this.activitiesSmartList?.upsertConvertedVisibleItem(chat, { loadedRange: 'before-or-within' });
    }
  }

  private openEventChatInvite(room: ChatDTO): void {
    const ownerType = chatMemberOwnerType(room.channelType);
    const ownerId = room.ownerId?.trim();
    if (!ownerType || !ownerId || !room.memberIds.includes(this.activeUser.id)) return;
    const eventId = ownerType === 'event' ? ownerId : room.eventId || room.navigationContext?.eventId;
    this.externalInvites.openActivityInvitePopup({
      ownerType, ownerId, title: room.title,
      parentOwner: ownerType !== 'event' && eventId ? { ownerType: 'event', ownerId: eventId } : null,
      onApply: selected => this.activityInviteCandidatesService.applyInvites(
        ownerId, selected, ownerType, { eventId, subEventId: room.subEventId }
      ),
      closeOwnerPopupOnClose: false
    });
  }

  private openChatRequestPicker(room?: ChatDTO): void {
    const actor = this.chatAccess.accountUserId();
    if (!actor) return;
    this.externalInvites.openActivityInvitePopup({
      ownerId: room?.id ?? actor, ownerType: 'chat', title: room?.title,
      headerTitle: room ? 'invite.members' : 'chat.request',
      onApply: async selected => {
        if (!selected.length || actor !== this.chatAccess.accountUserId()) return;
        const recipients = selected.filter(peer => peer.userId && peer.userId !== actor);
        if (!recipients.length) return;
        if (room) {
          const updated = await this.chatsService.addContactChatMembers(room.id, recipients.map(peer => peer.userId));
          if (actor === this.chatAccess.accountUserId()) this.onChatAvailable(updated);
          return;
        }
        const roomId = recipients.length > 1 ? crypto.randomUUID() : null;
        this.dialogStore.open({
          title: 'chat.request.question', message: recipients.map(peer => peer.name).join(', '),
          input: { label: 'chat.request.message', maxLength: CHAT_REQUEST_MESSAGE_MAX_LENGTH },
          confirmLabel: 'chat.request', cancelLabel: 'cancel', confirmPalette: 'green',
          failureMessage: 'contact.chat.error',
          onConfirm: async text => {
            if (actor !== this.chatAccess.accountUserId()) return;
            const message = text.trim() || undefined;
            const chat = roomId
              ? (await this.activityMembersService.inviteEventMembers(
                  { ownerType: 'chat', ownerId: roomId }, recipients.map(peer => peer.userId), message
                )).chat
              : await this.chatAccess.change(undefined, recipients[0].userId, 'request', message);
            if (chat && actor === this.chatAccess.accountUserId()) this.onChatAvailable(chat);
          }
        });
      }
    });
  }

  private activitiesPopupHeaderControls(): PopupControl<ActivitiesPopupMenuContext>[] {
    const controls: PopupControl<ActivitiesPopupMenuContext>[] = [];
    if (this.workspace.isWork() && this.isEventActivitiesPrimaryFilter()) {
      controls.push({
        id: 'campaign-filter', icon: 'campaign', ariaLabel: 'campaign.select', palette: 'blue',
        counter: this.campaigns.activityCampaign() ? 1 : 0, active: !!this.campaigns.activityCampaign()
      });
    }
    if (this.activitiesPrimaryFilter() === 'chats' && this.isAdminServiceChatMode()) {
      controls.push({
        kind: 'menu',
        id: 'support-case',
        trigger: this.activitiesSupportCaseMenuTrigger(),
        items: this.activitiesSupportCaseMenuItems()
      });
    }
    if (!this.isCalendarLayoutView() && this.activitiesPrimaryFilter() !== 'chats') {
      controls.push({
        kind: 'menu',
        id: 'secondary',
        trigger: this.activitiesSecondaryMenuTrigger(),
        items: this.activitiesSecondaryMenuItems()
      });
    }
    if (this.activitiesPrimaryFilter() !== 'chats') {
      controls.push({
        kind: 'menu',
        id: 'view',
        trigger: this.activitiesViewMenuTrigger(),
        items: this.activitiesViewMenuItems()
      });
    }
    return controls;
  }

  private activitiesPopupToolbarControls(): PopupControl<ActivitiesPopupMenuContext>[] {
    const controls: PopupControl<ActivitiesPopupMenuContext>[] = [];
    if (!this.isAdminServiceChatMode()) {
      controls.push({
        kind: 'menu',
        id: 'primary',
        trigger: this.activitiesPrimaryMenuTrigger(),
        items: this.activitiesPrimaryMenuItems()
      });
    }
    if (this.isEventActivitiesPrimaryFilter()) {
      controls.push({
        kind: 'menu',
        id: 'event-scope',
        trigger: this.activitiesEventScopeMenuTrigger(),
        items: this.activitiesEventScopeMenuItems()
      });
    }
    if (this.activitiesPrimaryFilter() === 'chats' && !this.isAdminServiceChatMode()) {
      controls.push({
        kind: 'menu',
        id: 'chat-context',
        trigger: this.activitiesChatContextMenuTrigger(),
        items: this.activitiesChatContextMenuItems()
      });
    }
    if (this.activitiesPrimaryFilter() === 'rates') {
      controls.push({
        kind: 'menu',
        id: 'rate',
        title: 'rates',
        trigger: this.activitiesRateMenuTrigger(),
        model: this.activitiesRateMenuModel()
      });
    }
    if (this.shouldShowStandaloneEventExploreAction()) {
      controls.push({
        id: 'event-explore',
        align: 'end',
        icon: 'explore',
        label: 'events.explore',
        ariaLabel: 'event.explore.open.aria',
        palette: 'violet',
        compactOnMobile: true
      });
    }
    if (this.shouldShowRatesFullscreenToggle()) {
      controls.push({
        id: 'rates-fullscreen-toggle',
        guideFieldId: 'fullscreen',
        guideActivateOnStep: true,
        align: 'end',
        icon: this.isRatesFullscreenModeActive() ? 'fullscreen_exit' : 'fullscreen',
        ariaLabel: this.isRatesFullscreenModeActive() ? 'activity.rates.fullscreen.exit.aria' : 'activity.rates.fullscreen.open.aria',
        palette: this.isRatesFullscreenModeActive() ? 'blue' : 'gold',
        active: this.isRatesFullscreenModeActive()
      });
    }
    if (this.shouldShowActivitiesQuickActions()) {
      controls.push({
        kind: 'menu',
        id: 'quick-actions',
        align: 'end',
        trigger: this.activitiesQuickActionsMenuTrigger(),
        items: this.activitiesQuickActionsMenuItems(),
        panelAlign: 'end'
      });
    }
    return controls;
  }

  private activitiesHeaderLineOne(): string {
    if (this.activitiesPrimaryFilter() === 'chats') {
      return this.activitiesChatsHeaderLabel();
    }
    if (this.activitiesPrimaryFilter() === 'rates') {
      const group = this.i18nService.translate(this.rateGroupLabelKeyForKey(this.activitiesRateFilter()));
      const label = this.rateFilterLabelForKey(this.activitiesRateFilter());
      return `${group} · ${label}`;
    }
    if (this.isEventActivitiesPrimaryFilter()) {
      if (this.isCalendarLayoutView()) {
        return `${this.i18nService.translate('events')} · ${this.activitiesEventScopeLabel()}`;
      }
      return this.activitiesEventScopeLabel();
    }
    if (this.isCalendarLayoutView()) {
      return this.activitiesPrimaryFilterLabel();
    }
    return `${this.activitiesPrimaryFilterLabel()} · ${this.activitiesSecondaryFilterLabel()}`;
  }

  private activitiesHeaderLineTwo(): string {
    return this.activitiesPrimaryFilter() !== 'chats' ? this.campaigns.activityCampaign()?.title ?? '' : '';
  }

  private activitiesSupportCaseMenuTrigger(): AppMenuTrigger {
    return this.activitiesSelectTrigger({
      label: this.supportCaseFilterLabelKey(),
      icon: this.supportCaseFilterIcon(),
      palette: this.supportCasePalette(this.activitiesSupportCaseFilter()),
      counter: this.supportCaseFilterCount(this.activitiesSupportCaseFilter()),
      layout: 'pill'
    });
  }

  private activitiesSupportCaseMenuItems(): readonly AppMenuItem<string, ActivitiesPopupMenuContext>[] {
    return this.activitiesSupportCaseFilters().map(option => this.activitiesMenuItem({
      id: `support-case:${option.key}`,
      label: option.labelKey,
      icon: option.icon,
      palette: this.supportCasePalette(option.key),
      counter: this.supportCaseFilterCount(option.key),
      active: option.key === this.activitiesSupportCaseFilter(),
      context: { menu: 'support-case', value: option.key }
    }));
  }

  private activitiesPrimaryMenuTrigger(): AppMenuTrigger {
    return this.activitiesSelectTrigger({
      label: this.activitiesPrimaryFilterLabel(),
      icon: this.activitiesPrimaryFilterIcon(),
      palette: this.activitiesPrimaryPalette(this.activitiesPrimaryFilter()),
      counter: this.activitiesPrimaryFilterCount(this.activitiesPrimaryFilter())
    });
  }

  private activitiesPrimaryMenuItems(): readonly AppMenuItem<string, ActivitiesPopupMenuContext>[] {
    return this.activitiesPrimaryFilters().map(option => this.activitiesMenuItem({
      id: `primary:${option.key}`,
      label: option.label,
      icon: option.icon,
      palette: this.activitiesPrimaryPalette(option.key),
      counter: this.activitiesPrimaryFilterCount(option.key),
      active: option.key === this.activitiesPrimaryFilter(),
      context: { menu: 'primary', value: option.key }
    }));
  }

  private activitiesEventScopeMenuTrigger(): AppMenuTrigger {
    return this.activitiesSelectTrigger({
      label: this.activitiesEventScopeLabel(),
      icon: this.activitiesEventScopeIcon(),
      palette: this.activitiesEventScopePalette(this.activitiesEventScope()),
      counter: this.activitiesEventScopeCount(this.activitiesEventScope())
    });
  }

  private activitiesEventScopeMenuItems(): readonly AppMenuItem<string, ActivitiesPopupMenuContext>[] {
    return this.activitiesEventScopeFilters().map(option => this.activitiesMenuItem({
      id: `event-scope:${option.key}`,
      label: option.label,
      icon: option.icon,
      palette: this.activitiesEventScopePalette(option.key),
      counter: this.activitiesEventScopeCount(option.key),
      active: option.key === this.activitiesEventScope(),
      context: { menu: 'event-scope', value: option.key }
    }));
  }

  private activitiesChatContextMenuTrigger(): AppMenuTrigger {
    return this.activitiesSelectTrigger({
      label: this.activitiesChatContextFilterLabel(),
      icon: this.activitiesChatContextFilterIcon(),
      palette: this.activitiesChatContextPalette(this.activitiesChatContextFilter()),
      counter: this.activitiesChatContextFilterCount(this.activitiesChatContextFilter())
    });
  }

  private activitiesChatContextMenuItems(): readonly AppMenuItem<string, ActivitiesPopupMenuContext>[] {
    return APP_STATIC_DATA.activitiesChatContextFilters.filter(option => this.isChatContextAvailable(option.key)).map(option => this.activitiesMenuItem({
      id: `chat-context:${option.key}`,
      label: option.label,
      icon: option.icon,
      palette: this.activitiesChatContextPalette(option.key),
      counter: this.activitiesChatContextFilterCount(option.key),
      active: option.key === this.activitiesChatContextFilter(),
      context: { menu: 'chat-context', value: option.key }
    }));
  }

  private isChatContextAvailable(filter: ContractTypes.ActivitiesChatContextFilter): boolean {
    const contexts = this.userProfileStore.liteChatContexts();
    if (contexts) return filter === 'all' || contexts.includes(filter);
    if (filter === 'campaign') return this.workspace.isWork();
    if (filter === 'cases') return this.workspace.isCommunity();
    return true;
  }

  private chatPageContextFilter() {
    const filter = this.activitiesChatContextFilter();
    return filter === 'all' ? this.userProfileStore.liteChatContexts() ?? filter : filter;
  }

  private activitiesRateMenuTrigger(): AppMenuTrigger {
    return this.activitiesSelectTrigger({
      label: this.activitiesRateFilterLabel(),
      icon: this.activitiesRateFilterIcon(this.activitiesRateFilter()),
      palette: this.activitiesRatePalette(this.activitiesRateFilter()),
      counter: this.rateFilterCount(this.activitiesRateFilter())
    });
  }

  private activitiesRateMenuModel(): AppMenuModel<string, ActivitiesPopupMenuContext> {
    type RateMenuGroup = Omit<AppMenuGroup<string, ActivitiesPopupMenuContext>, 'items' | 'headerActions'> & {
      items: AppMenuItem<string, ActivitiesPopupMenuContext>[];
      headerActions?: AppMenuItem<string, ActivitiesPopupMenuContext>[];
    };
    const groups: RateMenuGroup[] = [];
    const preferencesOnly = this.workspace.isWork() || this.userProfileStore.datingLite();
    const rateItems = this.currentRateCounters() ? undefined : this.ratesService.peekRateItemsByUser(this.activeUser.id, this.campaigns.activityCampaign()?.id);
    let currentGroup: RateMenuGroup | null = null;
    for (const option of APP_STATIC_DATA.rateFilterEntries as RateFilterEntry[]) {
      if (preferencesOnly && (option.kind === 'group' ? this.rateSocialGroupForLabel(option.label) === 'pair' : option.key.startsWith('pair-'))) continue;
      if (option.kind === 'group') {
        const groupLabel = option.label;
        const groupPalette = this.activitiesRateGroupPalette(groupLabel);
        currentGroup = {
          id: `rate-group:${groupLabel}`,
          label: option.labelKey,
          icon: this.rateSocialBadgeGroupIconForGroup(groupLabel),
          palette: groupPalette,
          items: []
        };
        groups.push(currentGroup);
        continue;
      }
      if (!currentGroup) {
        currentGroup = {
          id: 'rate-group:default',
          label: 'rate.type',
          icon: 'list',
          palette: 'gold',
          items: []
        };
        groups.push(currentGroup);
      }
      currentGroup.items.push(this.activitiesMenuItem({
        id: `rate:${option.key}`,
        label: this.rateFilterOptionLabel(option.key),
        icon: this.activitiesRateFilterIcon(option.key),
        palette: this.activitiesRatePalette(option.key),
        counter: this.rateFilterCount(option.key, rateItems),
        active: option.key === this.activitiesRateFilter(),
        context: { menu: 'rate', value: option.key }
      }));
    }
    return {
      groups,
      headerActions: preferencesOnly ? [] : [{
        id: 'rate-social',
        label: 'social',
        icon: 'diversity_3',
        kind: 'toggle',
        layout: 'pill',
        checked: () => this.activitiesRateSocialBadgeEnabled(),
        showToggleIndicator: true,
        counter: () => this.rateSocialCount(),
        counterTone: 'alert',
        palette: 'blue',
        closeOnSelect: false,
        context: { menu: 'rate-social', value: 'all' }
      }]
    };
  }

  private activitiesSecondaryMenuTrigger(): AppMenuTrigger {
    const filter = this.effectiveActivitiesSecondaryFilter();
    return this.activitiesSelectTrigger({
      label: this.activitiesSecondaryFilterLabel(),
      icon: this.activitiesSecondaryFilterIcon(),
      palette: this.activitiesSecondaryPalette(filter),
      layout: 'pill',
      collapsible: true
    });
  }

  private activitiesSecondaryMenuItems(): readonly AppMenuItem<string, ActivitiesPopupMenuContext>[] {
    return this.availableActivitiesSecondaryFilters().map(option => this.activitiesMenuItem({
      id: `secondary:${option.key}`,
      label: this.activitiesSecondaryFilterOptionLabel(option.key),
      icon: option.icon,
      palette: this.activitiesSecondaryPalette(option.key),
      active: option.key === this.effectiveActivitiesSecondaryFilter(),
      context: { menu: 'secondary', value: option.key }
    }));
  }

  private activitiesViewMenuTrigger(): AppMenuTrigger {
    return this.activitiesSelectTrigger({
      label: this.activityViewLabel(),
      icon: APP_STATIC_DATA.activitiesViewOptions.find(option => option.key === this.activitiesView())?.icon ?? 'view_agenda',
      palette: this.activitiesViewPalette(this.activitiesView()),
      layout: 'pill',
      collapsible: true
    });
  }

  private activitiesViewMenuItems(): readonly AppMenuItem<string, ActivitiesPopupMenuContext>[] {
    return APP_STATIC_DATA.activitiesViewOptions.map(option => this.activitiesMenuItem({
      id: `view:${option.key}`,
      label: option.label,
      icon: option.icon,
      palette: this.activitiesViewPalette(option.key),
      active: option.key === this.activitiesView(),
      context: { menu: 'view', value: option.key }
    }));
  }

  private activitiesQuickActionsMenuTrigger(): AppMenuTrigger {
    return {
      icon: 'add',
      closeIcon: 'close',
      ariaLabel: 'event.actions.open.aria',
      hideLabel: true,
      layout: 'icon',
      palette: 'green'
    };
  }

  private activitiesQuickActionsMenuItems(): readonly AppMenuItem<string, ActivitiesPopupMenuContext>[] {
    return [
      {
        id: 'quick-action:explore',
        label: 'events.explore',
        icon: 'explore',
        palette: 'violet',
        surface: 'tinted',
        context: { menu: 'quick-action', value: 'explore' }
      },
      {
        id: 'quick-action:create',
        label: 'event.editor.create',
        icon: 'add_circle',
        palette: 'green',
        surface: 'tinted',
        context: { menu: 'quick-action', value: 'create' }
      }
    ];
  }

  private shouldShowStandaloneEventExploreAction(): boolean {
    return this.isEventActivitiesPrimaryFilter()
      && (
        this.activitiesEventScope() === 'all'
        || this.activitiesEventScope() === 'active-events'
        || this.activitiesEventScope() === 'watchlist'
      );
  }

  private activitiesSupportCaseFilters(): Array<{ key: ContractTypes.SupportCaseFilter; labelKey: string; icon: string }> {
    return [
      { key: 'all', labelKey: 'activities.support.case.filter.all', icon: 'list' },
      { key: 'pending', labelKey: 'activities.support.case.filter.pending', icon: 'pending_actions' },
      { key: 'warned', labelKey: 'activities.support.case.filter.warned', icon: 'chat' },
      { key: 'picked', labelKey: 'activities.support.case.filter.picked', icon: 'assignment_ind' },
      { key: 'solved', labelKey: 'activities.support.case.filter.solved', icon: 'check_circle' },
      { key: 'blocked', labelKey: 'activities.support.case.filter.blocked', icon: 'block' }
    ];
  }

  private activitiesPrimaryFilters(): Array<{ key: ContractTypes.ActivitiesPrimaryFilter; label: string; icon: string }> {
    const filters: Array<{ key: ContractTypes.ActivitiesPrimaryFilter; label: string; icon: string }> = [
      { key: 'rates', label: 'rates', icon: 'star' },
      { key: 'chats', label: 'chats', icon: 'chat' }
    ];
    if (!this.userProfileStore.datingLite()) filters.push({ key: 'events', label: 'events', icon: 'event' });
    return filters;
  }

  private activitiesEventScopeFilters(): ReadonlyArray<{ key: ContractTypes.ActivitiesEventScope; label: string; icon: string }> {
    return [
      { key: 'all', label: 'all', icon: 'widgets' },
      { key: 'active-events', label: 'active.events', icon: 'event' },
      { key: 'pending', label: 'pending', icon: 'pending_actions' },
      { key: 'invitations', label: 'invitations', icon: 'mail' },
      { key: 'my-events', label: 'my.events', icon: 'stadium' },
      { key: 'drafts', label: 'drafts', icon: 'drafts' },
      { key: 'watchlist', label: 'activity.events.watchlist.label', icon: 'visibility' },
      { key: 'trash', label: 'trash', icon: 'delete' }
    ];
  }

  private supportCaseFilterLabelKey(filter: ContractTypes.SupportCaseFilter = this.activitiesSupportCaseFilter()): string {
    return this.activitiesSupportCaseFilters().find(option => option.key === filter)?.labelKey ?? 'activities.support.case.filter.all';
  }

  private supportCaseFilterIcon(filter: ContractTypes.SupportCaseFilter = this.activitiesSupportCaseFilter()): string {
    return this.activitiesSupportCaseFilters().find(option => option.key === filter)?.icon ?? 'list';
  }

  private activitiesPrimaryFilterLabel(): string {
    return this.i18nService.translate(this.activitiesPrimaryFilters().find(option => option.key === this.activitiesPrimaryFilter())?.label ?? 'chats');
  }

  private activitiesPrimaryFilterIcon(): string {
    return this.activitiesPrimaryFilters().find(option => option.key === this.activitiesPrimaryFilter())?.icon ?? 'chat';
  }

  private activitiesPrimaryFilterCount(filter: ContractTypes.ActivitiesPrimaryFilter): number {
    return this.countFrom(this.activitiesToolbarPrimaryCounts(), filter);
  }

  private activitiesEventScopeIcon(): string {
    return this.activitiesEventScopeFilters().find(option => option.key === this.activitiesEventScope())?.icon ?? 'event';
  }

  private activitiesEventScopeCount(scope: ContractTypes.ActivitiesEventScope = this.activitiesEventScope()): number {
    return this.countFrom(this.activitiesToolbarEventScopeCounts(), scope);
  }

  private activitiesChatContextFilterLabel(): string {
    return this.i18nService.translate(APP_STATIC_DATA.activitiesChatContextFilters.find(option => option.key === this.activitiesChatContextFilter())?.label ?? 'all');
  }

  private activitiesChatContextFilterIcon(): string {
    return APP_STATIC_DATA.activitiesChatContextFilters.find(option => option.key === this.activitiesChatContextFilter())?.icon ?? 'forum';
  }

  private activitiesChatsHeaderLabel(): string {
    const primary = this.activitiesPrimaryFilterLabel();
    if (this.activitiesChatContextFilter() === 'all') {
      return primary;
    }
    return `${primary} · ${this.activitiesChatContextFilterLabel()}`;
  }

  private activitiesSecondaryFilterLabel(): string {
    return this.activitiesSecondaryFilterOptionLabel(this.effectiveActivitiesSecondaryFilter());
  }

  private activitiesSecondaryFilterOptionLabel(filter: ContractTypes.ActivitiesSecondaryFilter): string {
    if (filter === 'recent') {
      return this.activitiesPrimaryFilter() === 'rates' ? this.i18nService.translate('recent') : this.i18nService.translate('upcoming');
    }
    return this.i18nService.translate(APP_STATIC_DATA.activitiesSecondaryFilters.find(option => option.key === filter)?.label ?? 'relevant');
  }

  private activitiesSecondaryFilterIcon(): string {
    return APP_STATIC_DATA.activitiesSecondaryFilters.find(option => option.key === this.effectiveActivitiesSecondaryFilter())?.icon ?? 'schedule';
  }

  private activitiesRateFilterLabel(): string {
    const label = this.rateFilterLabelForKey(this.activitiesRateFilter());
    if (!label) {
      return `${this.i18nService.translate(this.rateGroupLabelKeyForKey('individual-given'))} · ${this.i18nService.translate('given')}`;
    }
    const group = this.i18nService.translate(this.rateGroupLabelKeyForKey(this.activitiesRateFilter()));
    return `${group} · ${label}`;
  }

  private rateFilterOptionLabel(key: ContractTypes.RateFilterKey): string {
    return this.rateFilterLabelForKey(key);
  }

  private activitiesRateFilterIcon(key: ContractTypes.RateFilterKey = this.activitiesRateFilter()): string {
    const icons: Record<ContractTypes.RateFilterKey, string> = {
      'individual-given': 'north_east',
      'individual-received': 'south_west',
      'individual-mutual': 'sync_alt',
      'individual-met': 'handshake',
      'pair-given': 'group_add',
      'pair-received': 'groups_2'
    };
    return icons[key] ?? 'star';
  }

  private rateSocialBadgeGroupIconForGroup(label: string): string {
    return this.rateSocialGroupForLabel(label) === 'pair' ? 'groups_2' : 'person';
  }

  private rateFilterLabelForKey(key: ContractTypes.RateFilterKey): string {
    return this.i18nService.translate(APP_STATIC_DATA.rateFilters.find(option => option.key === key)?.label ?? 'given');
  }

  private rateGroupLabelKeyForKey(key: ContractTypes.RateFilterKey): string {
    return key.startsWith('individual')
      ? 'activity.rates.group.preferences'
      : 'activity.rates.group.suggestions';
  }

  private activityViewLabel(): string {
    return this.i18nService.translate(APP_STATIC_DATA.activitiesViewOptions.find(option => option.key === this.activitiesView())?.label ?? 'view');
  }

  private availableActivitiesSecondaryFilters(): ReadonlyArray<{ key: ContractTypes.ActivitiesSecondaryFilter; label: string; icon: string }> {
    return this.isEventActivitiesPrimaryFilter()
      ? APP_STATIC_DATA.activitiesSecondaryFilters.filter(option => option.key !== 'relevant')
      : APP_STATIC_DATA.activitiesSecondaryFilters;
  }

  private activitiesSelectTrigger(options: {
    label: string;
    icon: string;
    palette: AppMenuPalette;
    counter?: number;
    layout?: AppMenuTrigger['layout'];
    hideLabel?: boolean;
    collapsible?: boolean;
  }): AppMenuTrigger {
    const counter = Math.max(0, Math.trunc(Number(options.counter) || 0));
    return {
      label: options.label,
      icon: options.icon,
      palette: options.palette,
      layout: options.layout ?? 'pill',
      hideLabel: options.hideLabel,
      collapsible: options.collapsible,
      counter: counter > 0 ? { value: counter, max: 99 } : null
    };
  }

  private activitiesMenuItem(options: {
    id: string;
    label: string;
    icon: string;
    palette: AppMenuPalette;
    counter?: number;
    active: boolean;
    context: ActivitiesPopupMenuContext;
  }): AppMenuItem<string, ActivitiesPopupMenuContext> {
    const counter = Math.max(0, Math.trunc(Number(options.counter) || 0));
    return {
      id: options.id,
      label: options.label,
      icon: options.icon,
      kind: 'radio',
      active: options.active,
      palette: options.palette,
      surface: 'tinted',
      counter: counter > 0 ? { value: counter, max: 99 } : null,
      context: options.context
    };
  }

  private activitiesPrimaryPalette(filter: ContractTypes.ActivitiesPrimaryFilter): AppMenuPalette {
    switch (filter) {
      case 'rates':
        return 'gold';
      case 'events':
        return 'orange';
      case 'hosting':
        return 'green';
      case 'invitations':
        return 'violet';
      case 'chats':
      default:
        return 'blue';
    }
  }

  private activitiesEventScopePalette(scope: ContractTypes.ActivitiesEventScope): AppMenuPalette {
    switch (scope) {
      case 'trash':
        return 'danger';
      case 'drafts':
        return 'slate';
      case 'invitations':
        return 'violet';
      case 'my-events':
        return 'green';
      case 'pending':
        return 'amber';
      case 'watchlist':
        return 'blue';
      case 'all':
        return 'blue';
      case 'active-events':
      default:
        return 'orange';
    }
  }

  private activitiesChatContextPalette(filter: ContractTypes.ActivitiesChatContextFilter): AppMenuPalette {
    switch (filter) {
      case 'cases':
        return 'gold';
      case 'event':
        return 'orange';
      case 'subEvent':
        return 'violet';
      case 'group':
        return 'green';
      case 'service':
        return 'slate';
      case 'contacts':
        return 'purple';
      case 'groupSupport':
        return 'green';
      case 'appSupport':
        return 'blue';
      case 'all':
      default:
        return 'blue';
    }
  }

  private activitiesViewPalette(view: ContractTypes.ActivitiesView): AppMenuPalette {
    switch (view) {
      case 'distance':
        return 'teal';
      case 'month':
        return 'gold';
      case 'week':
        return 'green';
      case 'day':
      default:
        return 'blue';
    }
  }

  private activitiesSecondaryPalette(filter: ContractTypes.ActivitiesSecondaryFilter): AppMenuPalette {
    switch (filter) {
      case 'past':
        return 'slate';
      case 'relevant':
        return 'violet';
      case 'recent':
      default:
        return 'blue';
    }
  }

  private activitiesRatePalette(filter: ContractTypes.RateFilterKey): AppMenuPalette {
    switch (filter) {
      case 'individual-given':
        return 'pink';
      case 'individual-received':
        return 'blue';
      case 'individual-mutual':
        return 'violet';
      case 'individual-met':
        return 'green';
      case 'pair-given':
        return 'brown';
      case 'pair-received':
      default:
        return 'success';
    }
  }

  private supportCasePalette(filter: ContractTypes.SupportCaseFilter): AppMenuPalette {
    switch (filter) {
      case 'pending':
        return 'amber';
      case 'warned':
        return 'gold';
      case 'picked':
        return 'blue';
      case 'solved':
        return 'green';
      case 'blocked':
        return 'danger';
      case 'all':
      default:
        return 'neutral';
    }
  }

  private activitiesRateGroupPalette(label: string): AppMenuPalette {
    return this.rateSocialGroupForLabel(label) === 'pair' ? 'violet' : 'blue';
  }

  private countFrom<T extends string>(counts: Partial<Record<T, number>>, key: T): number {
    const value = Number(counts[key] ?? 0);
    if (!Number.isFinite(value)) {
      return 0;
    }
    return Math.max(0, Math.trunc(value));
  }

  protected activitiesToolbarPrimaryCounts(): Partial<Record<ContractTypes.ActivitiesPrimaryFilter, number>> {
    return {
      chats: this.chatBadge,
      events: this.allEventsScopeBadge,
      rates: this.gameBadge
    };
  }

  protected activitiesToolbarEventScopeCounts(): Partial<Record<ContractTypes.ActivitiesEventScope, number>> {
    return {
      all: this.allEventsScopeBadge,
      'active-events': this.eventsBadge,
      pending: this.pendingBadge,
      invitations: this.invitationsBadge,
      'my-events': this.hostingBadge,
      drafts: this.draftsBadge,
      watchlist: this.watchlistBadge,
      trash: this.trashBadge
    };
  }

  protected activitiesToolbarChatContextCounts(): Partial<Record<ContractTypes.ActivitiesChatContextFilter, number>> {
    return this.chatContextUnreadCountsForActiveUser();
  }

  protected activitiesToolbarSupportCaseCounts(): Partial<Record<ContractTypes.SupportCaseFilter, number>> {
    return {
      all: this.supportCaseFilterCount('all'),
      pending: this.supportCaseFilterCount('pending'),
      warned: this.supportCaseFilterCount('warned'),
      picked: this.supportCaseFilterCount('picked'),
      solved: this.supportCaseFilterCount('solved'),
      blocked: this.supportCaseFilterCount('blocked')
    };
  }

  protected activitiesToolbarRateFilterCounts(): Partial<Record<ContractTypes.RateFilterKey, number>> {
    return APP_STATIC_DATA.rateFilters.reduce<Partial<Record<ContractTypes.RateFilterKey, number>>>((counts, option) => {
      counts[option.key] = this.rateFilterCount(option.key);
      return counts;
    }, {});
  }

  private activitiesChatContextFilterCount(filter: ContractTypes.ActivitiesChatContextFilter): number {
    if (this.activitiesPrimaryFilter() !== 'chats' || !this.isChatContextAvailable(filter)) {
      return 0;
    }
    return this.normalizeBadgeCounter(this.chatContextUnreadCountsForActiveUser()[filter]);
  }

  private chatContextUnreadCountsForActiveUser(): ActivitiesChatContextUnreadCounts {
    if (this.activitiesPrimaryFilter() !== 'chats') {
      return this.emptyChatContextUnreadCounts();
    }
    const activeUserId = `${this.activeUser.id ?? ''}`.trim();
    const activeUser = this.userProfileStore.activeUserProfile();
    if (!activeUserId || !activeUser) {
      return this.emptyChatContextUnreadCounts();
    }
    const overrides = this.activityStore.getUserCounterOverrides(activeUserId);
    const profile = overrides.chat ?? activeUser.activities?.chat;
    return {
      all: this.userProfileStore.liteChatCount() ?? this.normalizeBadgeCounter(profile?.all),
      event: this.normalizeBadgeCounter(profile?.event),
      subEvent: this.normalizeBadgeCounter(profile?.subEvent),
      group: this.normalizeBadgeCounter(profile?.group),
      service: this.normalizeBadgeCounter(profile?.service),
      appSupport: this.normalizeBadgeCounter(profile?.appSupport),
      contacts: this.normalizeBadgeCounter(profile?.contacts),
      campaign: this.normalizeBadgeCounter(profile?.campaign),
      cases: this.normalizeBadgeCounter(profile?.cases),
      groupSupport: this.normalizeBadgeCounter(profile?.groupSupport)
    };
  }

  private emptyChatContextUnreadCounts(): ActivitiesChatContextUnreadCounts {
    return {
      all: 0,
      event: 0,
      subEvent: 0,
      group: 0,
      service: 0,
      appSupport: 0,
      contacts: 0,
      campaign: 0,
      cases: 0,
      groupSupport: 0
    };
  }

  private supportCaseFilterCount(filter: ContractTypes.SupportCaseFilter): number {
    const normalized = this.normalizeSupportCaseFilter(filter);
    const activeUser = this.userProfileStore.activeUserProfile();
    const supportCases = this.activityStore.getUserCounterOverrides(this.activeUser.id).chat?.supportCases
      ?? activeUser?.activities?.chat?.supportCases;
    return this.normalizeBadgeCounter(supportCases?.[normalized]);
  }

  protected selectActivitiesSupportCaseFilter(filter: ContractTypes.SupportCaseFilter): void {
    if (!this.isAdminServiceChatMode()) {
      return;
    }
    const normalizedFilter = this.normalizeSupportCaseFilter(filter);
    const currentFilter = this.normalizeSupportCaseFilter(this.activitiesStore.activitiesSupportCaseFilter());
    if (currentFilter === normalizedFilter) {
      this.showActivitiesPrimaryPicker = false;
      this.showActivitiesEventScopePicker = false;
      this.showActivitiesChatContextPicker = false;
      this.showActivitiesRatePicker = false;
      this.showActivitiesQuickActionsMenu = false;
      return;
    }
    this.activitiesStore.setActivitiesSupportCaseFilter(normalizedFilter);
    this.showActivitiesPrimaryPicker = false;
    this.showActivitiesEventScopePicker = false;
    this.showActivitiesChatContextPicker = false;
    this.showActivitiesRatePicker = false;
    this.showActivitiesQuickActionsMenu = false;
    this.resetActivitiesScroll();
    this.cdr.markForCheck();
  }

  private normalizeSupportCaseFilter(filter: ContractTypes.SupportCaseFilter | ContractTypes.SupportCaseStatus | null | undefined): ContractTypes.SupportCaseFilter {
    return filter === 'pending' || filter === 'warned' || filter === 'picked' || filter === 'solved' || filter === 'blocked'
      ? filter
      : 'all';
  }

  private doesChatMatchActiveSupportCaseFilter(chat: ChatDTO): boolean {
    if (!this.isAdminServiceChatMode()) {
      return true;
    }
    const normalized = this.normalizeSupportCaseFilter(this.activitiesStore.activitiesSupportCaseFilter());
    return normalized === 'all' || this.normalizeSupportCaseFilter(chat.supportCase?.status ?? null) === normalized;
  }

  private supportCaseActionForMenuAction(actionId: string): ContractTypes.SupportCaseAction | null {
    switch (actionId) {
      case 'supportPick':
        return 'pick';
      case 'supportUnpick':
        return 'unpick';
      case 'supportSolve':
        return 'solve';
      case 'supportBlock':
        return 'block';
      case 'supportReopen':
        return 'reopen';
      default:
        return null;
    }
  }

  private onSupportCaseAction(sourceItem: unknown, action: ContractTypes.SupportCaseAction): void {
    if (!this.isAdminServiceChatMode()) {
      return;
    }
    const chat = this.chatRecordForSourceItem(sourceItem);
    if (!chat?.supportCase) {
      return;
    }
    const config = this.supportCaseActionDialogConfig(action);
    this.dialogStore.open({
      title: this.i18n(config.titleKey),
      message: this.i18n(config.messageKey),
      cancelLabel: this.i18n('cancel'),
      confirmLabel: this.i18n(config.confirmLabelKey),
      busyConfirmLabel: this.i18n(config.busyConfirmLabelKey),
      confirmTone: config.tone,
      failureMessage: this.i18n('activities.support.case.error.update'),
      onConfirm: async () => {
        const previousStatus = chat.supportCase?.status;
        const updated = await this.chatsService.updateSupportCase(chat, action);
        if (!updated) {
          throw new Error('The support case could not be updated.');
        }
        this.applySupportCaseUpdate(updated, previousStatus);
      }
    });
  }

  private supportCaseActionDialogConfig(action: ContractTypes.SupportCaseAction): {
    titleKey: string;
    messageKey: string;
    confirmLabelKey: string;
    busyConfirmLabelKey: string;
    tone: 'accent' | 'danger' | 'neutral';
  } {
    if (action === 'pick') {
      return {
        titleKey: 'activities.support.case.confirm.pick.title',
        messageKey: 'activities.support.case.confirm.pick.message',
        confirmLabelKey: 'activities.support.case.action.pick',
        busyConfirmLabelKey: 'activities.support.case.action.pick.busy',
        tone: 'accent'
      };
    }
    if (action === 'unpick') {
      return {
        titleKey: 'activities.support.case.confirm.unpick.title',
        messageKey: 'activities.support.case.confirm.unpick.message',
        confirmLabelKey: 'activities.support.case.action.unpick',
        busyConfirmLabelKey: 'activities.support.case.action.unpick.busy',
        tone: 'neutral'
      };
    }
    if (action === 'solve') {
      return {
        titleKey: 'activities.support.case.confirm.solve.title',
        messageKey: 'activities.support.case.confirm.solve.message',
        confirmLabelKey: 'activities.support.case.action.solve',
        busyConfirmLabelKey: 'activities.support.case.action.solve.busy',
        tone: 'accent'
      };
    }
    if (action === 'block') {
      return {
        titleKey: 'activities.support.case.confirm.block.title',
        messageKey: 'activities.support.case.confirm.block.message',
        confirmLabelKey: 'activities.support.case.action.block',
        busyConfirmLabelKey: 'activities.support.case.action.block.busy',
        tone: 'danger'
      };
    }
    return {
      titleKey: 'activities.support.case.confirm.reopen.title',
      messageKey: 'activities.support.case.confirm.reopen.message',
      confirmLabelKey: 'activities.support.case.action.reopen',
      busyConfirmLabelKey: 'activities.support.case.action.reopen.busy',
      tone: 'accent'
    };
  }

  private i18n(key: string): string {
    return this.i18nService.translate(key);
  }

  private applySupportCaseUpdate(
    chat: ChatDTO,
    previousStatus: ContractTypes.SupportCaseStatus | null | undefined
  ): void {
    const nextChat = this.cloneChatRecord(chat);

    const smartList = this.activitiesSmartList;
    this.activityStore.signalUserSupportCaseStatusTransition(
      this.activeUser.id,
      previousStatus,
      nextChat.supportCase?.status,
      this.activeUser.activities?.chat
    );
    if (smartList && this.activitiesPrimaryFilter() === 'chats' && !this.isCalendarLayoutView()) {
      if (this.doesChatMatchActiveContextFilter(nextChat)) {
        smartList.patchConvertedVisibleItem(nextChat);
      } else {
        smartList.removeVisibleItemByIdentity(
          WorkspaceChatRowConverter.smartListKeyForIdentity(
            nextChat.supportCase ? 'supportCase' : nextChat.channelType,
            nextChat.ownerId,
            nextChat.id
          )
        );
      }
    }

    this.refreshSectionBadges();
    this.cdr.markForCheck();
  }

  private applyActivityChatMetricBucketPatch(patch: ActivityChatMetricBucketPatch): void {
    const smartList = this.activitiesSmartList;
    if (!smartList || this.activitiesPrimaryFilter() !== 'chats' || this.isCalendarLayoutView()) {
      return;
    }
    const sourceChat = this.chatRecordFromSourceItem(smartList.sourceItemSnapshot(patch.identity));
    if (!sourceChat) {
      return;
    }
    const nextChat = this.cloneChatRecord(sourceChat);
    nextChat.metrics = this.chatMetricsWithBucket(nextChat.metrics, patch);
    if (this.doesChatMatchActiveContextFilter(nextChat)) {
      smartList.patchConvertedVisibleItem(nextChat);
    } else {
      smartList.removeVisibleItemByIdentity(patch.identity);
    }
    this.refreshSectionBadges();
  }

  private applyActivityEventRuntimeSync(sync: {
    eventId: string;
    activityDelta: number;
    currentStage?: ActivityEventDTO['currentStage'];
  }): void {
    const smartList = this.activitiesSmartList;
    const eventId = `${sync.eventId ?? ''}`.trim();
    if (!smartList || !eventId) {
      return;
    }
    const source = smartList.sourceItemsSnapshot()
      .find((item): item is ActivityEventDTO =>
        Boolean(item)
        && typeof item === 'object'
        && `${(item as ActivityEventDTO).id ?? ''}`.trim() === eventId
      ) ?? null;
    if (!source) {
      return;
    }
    smartList.patchConvertedVisibleItem({
      ...source,
      activity: Math.max(
        0,
        Math.trunc(Number(source.activity) || 0) + Math.trunc(Number(sync.activityDelta) || 0)
      ),
      currentStage: sync.currentStage === undefined
        ? source.currentStage
        : sync.currentStage ? { ...sync.currentStage } : null
    }, {
      predicate: row => this.isEventStyleActivity(row) && row.id === eventId
    });
    this.refreshSectionBadges();
  }

  private resolveActivityEventCardTypeFromDTO(dto: ActivityEventDTO): ActivityEventListType {
    if (dto.type === 'invitations') {
      return 'invitations';
    }
    if (this.activityEventDTOIsAdmin(dto)) {
      return 'hosting';
    }
    return dto.type === 'hosting' ? 'hosting' : 'events';
  }

  private convertActivitySmartListItem(
    source: unknown,
    query: ListQuery<ActivitiesSmartListFilters>
  ): ActivityListItem {
    const primaryFilter = query.filters?.primaryFilter ?? this.activitiesPrimaryFilter();
    const eventScope = query.filters?.eventScopeFilter ?? this.activitiesEventScope();
    if (primaryFilter === 'rates') {
      return ActivityRateImageCardConverter.convert(source as ActivityRateDTO, {
        ratedUsers: (query as ActivitiesSmartListConverterQuery).context?.rateUsers ?? [],
        order: resolveActivityRateOrder(query)
      });
    }
    if (primaryFilter === 'events' || primaryFilter === 'hosting' || primaryFilter === 'invitations') {
      return ActivityEventInfoCardConverter.convert(
        source as ActivityEventDTO,
        this.activityEventInfoCardConverterOptions(eventScope)
      );
    }
    return WorkspaceChatRowConverter.convert(source as ChatDTO, {
      activeUser: this.activeUser,
      resolveUserById: userId => this.usersService.peekCachedUserById(userId),
      adminServiceMode: query.filters?.adminServiceOnly === true,
      translate: key => this.i18nService.translate(key)
    });
  }

  private convertActivitySmartListItems(
    sources: readonly unknown[],
    query: ListQuery<ActivitiesSmartListFilters>
  ): ActivityListItem[] {
    const primaryFilter = query.filters?.primaryFilter ?? this.activitiesPrimaryFilter();
    const eventScope = query.filters?.eventScopeFilter ?? this.activitiesEventScope();
    if (primaryFilter === 'rates') {
      return ActivityRateImageCardConverter.convertList(sources as readonly ActivityRateDTO[], {
        ratedUsers: (query as ActivitiesSmartListConverterQuery).context?.rateUsers ?? [],
        order: resolveActivityRateOrder(query)
      });
    }
    if (primaryFilter === 'events' || primaryFilter === 'hosting' || primaryFilter === 'invitations') {
      return ActivityEventInfoCardConverter.convertList(
        sources as readonly ActivityEventDTO[],
        this.activityEventInfoCardConverterOptions(eventScope)
      );
    }
    return WorkspaceChatRowConverter.convertList(sources as readonly ChatDTO[], {
      activeUser: this.activeUser,
      resolveUserById: userId => this.usersService.peekCachedUserById(userId),
      adminServiceMode: query.filters?.adminServiceOnly === true,
      translate: key => this.i18nService.translate(key)
    });
  }

  private activityEventInfoCardConverterOptions(
    eventScope: ContractTypes.ActivitiesEventScope = this.activitiesEventScope()
  ) {
    return {
      activeUserId: this.activeUser.id,
      trashView: eventScope === 'trash',
      translateParams: (
        key: string,
        values: Record<string, string | number>,
        fallback?: string | null
      ) => this.i18nService.translateParams(key, values, fallback)
    };
  }

  private chatRowMetricScore(row: ActivityListItem): number {
    const chatRow = row as ActivityChatListItem;
    return Number.isFinite(chatRow.sortScore)
      ? Math.max(0, Number(chatRow.sortScore))
      : Math.max(0, Math.trunc(Number(chatRow.unread) || 0)) * 10
        + Math.max(0, Math.trunc(Number(chatRow.memberCount) || 0));
  }

  private cloneChatRecord<T extends ChatDTO>(chat: T): T {
    return {
      ...chat,
      memberIds: [...(chat.memberIds ?? [])],
      members: (chat.members ?? []).map(member => ({ ...member })),
      supportCase: this.cloneChatSupportCase(chat.supportCase),
      metrics: this.cloneChatMetrics(chat.metrics)
    } as T;
  }

  protected chatRecordForSourceItem(sourceItem?: unknown): ChatDTO | null {
    const sourceChat = this.chatRecordFromSourceItem(sourceItem);
    return sourceChat ? this.cloneChatRecord(sourceChat) : null;
  }

  private chatRecordFromSourceItem(sourceItem: unknown): ChatDTO | null {
    const candidate = sourceItem;
    if (!candidate || typeof candidate !== 'object') {
      return null;
    }
    const chat = candidate as Partial<ChatDTO>;
    return typeof chat.id === 'string'
      && Array.isArray(chat.memberIds)
      && typeof chat.lastMessage === 'string'
      ? chat as ChatDTO
      : null;
  }

  private supportStatusFromRowStatus(status: string): ContractTypes.SupportCaseStatus | null {
    return status === 'pending'
      || status === 'warned'
      || status === 'picked'
      || status === 'solved'
      || status === 'blocked'
      ? status
      : null;
  }

  private cloneChatSupportCase(
    supportCase: ContractTypes.ChatSupportCase | null | undefined
  ): ContractTypes.ChatSupportCase | null | undefined {
    if (!supportCase) {
      return supportCase;
    }
    return {
      ...supportCase,
      assignee: supportCase.assignee ? { ...supportCase.assignee } : supportCase.assignee
    };
  }

  private cloneChatMetrics(
    metrics: ContractTypes.ChatMetricsDTO | null | undefined
  ): ContractTypes.ChatMetricsDTO | null | undefined {
    return metrics
      ? {
        members: metrics.members ? { ...metrics.members } : null,
        transport: metrics.transport ? { ...metrics.transport } : null,
        accommodation: metrics.accommodation ? { ...metrics.accommodation } : null,
        supplies: metrics.supplies ? { ...metrics.supplies } : null,
        groupsCount: metrics.groupsCount ?? null,
        pendingTotal: Math.max(0, Math.trunc(Number(metrics.pendingTotal) || 0))
      }
      : metrics;
  }

  private chatMetricsWithBucket(
    metrics: ContractTypes.ChatMetricsDTO | null | undefined,
    patch: ActivityChatMetricBucketPatch
  ): ContractTypes.ChatMetricsDTO {
    const next: ContractTypes.ChatMetricsDTO = this.cloneChatMetrics(metrics) ?? {
      members: null,
      transport: null,
      accommodation: null,
      supplies: null,
      groupsCount: null,
      pendingTotal: 0
    };
    next[patch.bucketType] = { ...patch.bucket };
    next.pendingTotal = this.chatMetricPendingTotal(next);
    return next;
  }

  private chatMetricPendingTotal(metrics: ContractTypes.ChatMetricsDTO): number {
    return (['members', 'transport', 'accommodation', 'supplies'] as const)
      .reduce((sum, key) => sum + Math.max(0, Math.trunc(Number(metrics[key]?.pending) || 0)), 0);
  }

  private syncActivityEventMetadata(item: ActivityEventDTO): void {
    if (item.startAtIso) {
      this.activityDateTimeRangeById[item.id] = {
        startIso: item.startAtIso,
        endIso: item.endAtIso ?? item.startAtIso
      };
    }
    this.eventDatesById[item.id] = item.startAtIso;
    this.hostingDatesById[item.id] = item.startAtIso;
    this.eventDistanceById[item.id] = item.distanceKm;
    this.hostingDistanceById[item.id] = item.distanceKm;
    if (this.activityEventStatusCode(item) === 'T') {
      const row = ActivityEventInfoCardConverter.convert(
        item,
        this.activityEventInfoCardConverterOptions()
      );
      this.trashedActivityRowsByKey[this.activityRowIdentity(row)] = row;
    } else {
      delete this.trashedActivityRowsByKey[`events:${item.id}`];
      delete this.trashedActivityRowsByKey[`hosting:${item.id}`];
      delete this.trashedActivityRowsByKey[`invitations:${item.id}`];
    }
    if (item.imageUrl?.trim()) {
      this.activityImageById[item.id] = item.imageUrl;
    } else {
      delete this.activityImageById[item.id];
    }
    this.activityCapacityById[item.id] = `${item.acceptedMembers} / ${item.capacityTotal}`;
    this.activityPendingMembersById[item.id] = item.pendingMembers;
    this.eventVisibilityById[item.id] = item.visibility;
    this.eventCapacityById[item.id] = { min: item.capacityMin ?? null, max: item.capacityMax ?? null };
  }

  private applyActivityEventDTO(update: ActivityEventDTO): ActivityEventDTO {
    const existingDTO = this.eventsService.peekKnownItemById(this.activeUser.id, update.id);
    const nextDTO = existingDTO
      ? this.patchActivityEventDTO(existingDTO, update)
      : this.cloneActivityEventDTO(update);
    this.syncActivityEventMetadata(nextDTO);
    return nextDTO;
  }

  private cloneActivityEventDTO(item: ActivityEventDTO): ActivityEventDTO {
    return {
      ...item,
      adminIds: [...(item.adminIds ?? [])],
      acceptedMemberUserIds: [...(item.acceptedMemberUserIds ?? [])],
      pendingMemberUserIds: [...(item.pendingMemberUserIds ?? [])],
      invitedMemberUserIds: [...(item.invitedMemberUserIds ?? [])],
      pendingRequestMemberUserIds: [...(item.pendingRequestMemberUserIds ?? [])]
    };
  }

  private patchActivityEventDTO(item: ActivityEventDTO, update: Partial<ActivityEventDTO>): ActivityEventDTO {
    const acceptedMembers = Math.max(0, Math.trunc(Number(update.acceptedMembers ?? item.acceptedMembers) || 0));
    const pendingMembers = Math.max(0, Math.trunc(Number(update.pendingMembers ?? item.pendingMembers) || 0));
    const capacityTotal = Math.max(
      acceptedMembers,
      Math.max(0, Math.trunc(Number(update.capacityTotal ?? item.capacityTotal) || 0))
    );
    return this.cloneActivityEventDTO({
      ...item,
      ...update,
      endAtIso: update.endAtIso ?? (update.startAtIso ? update.startAtIso : item.endAtIso),
      acceptedMembers,
      pendingMembers,
      capacityTotal
    });
  }

  private upsertVisibleEventRowFromSync(
    sync: ActivityEventDTO,
    options: { loadedRange?: 'any' | 'before-or-within' } = {}
  ): void {
    if (!this.isEventActivitiesPrimaryFilter() || this.activitiesView() === 'week' || this.activitiesView() === 'month') {
      return;
    }
    const smartList = this.activitiesSmartList;
    if (!smartList) {
      return;
    }
    const shouldShow = this.activityEventSyncMatchesCurrentScope(sync);
    const removedExisting = smartList.removeVisibleItems(
      row => this.activityEventSyncMatchesVisibleRow(row, sync),
      { totalDelta: shouldShow ? 0 : -1 }
    );
    if (!shouldShow) {
      return;
    }
    smartList.upsertConvertedVisibleItem(sync, {
      predicate: row => this.activityEventSyncMatchesVisibleRow(row, sync),
      totalDelta: removedExisting ? 0 : 1,
      loadedRange: options.loadedRange
    });
  }

  private activityEventSyncMatchesVisibleRow(row: ActivityListItem, sync: ActivityEventDTO): boolean {
    if (!this.isEventStyleActivity(row)) {
      return false;
    }
    const eventId = `${sync.id ?? ''}`.trim();
    if (!eventId) {
      return false;
    }
    const rowIdentity = this.activityRowIdentity(row);
    return row.id === eventId
      || rowIdentity === eventId
      || rowIdentity === `events:${eventId}`
      || rowIdentity === `hosting:${eventId}`
      || rowIdentity === `invitations:${eventId}`;
  }

  private activityEventSyncMatchesCurrentScope(sync: ActivityEventDTO): boolean {
    const status = this.activityEventStatusCode(sync);
    const activeUserId = this.activeUser.id.trim();
    const isTrashed = status === 'T';
    const isAdmin = this.activityEventDTOIsAdmin(sync);
    const isInvited = activeUserId.length > 0 && (sync.invitedMemberUserIds ?? []).includes(activeUserId);
    const isAccepted = activeUserId.length > 0 && (sync.acceptedMemberUserIds ?? []).includes(activeUserId);
    const isPending = activeUserId.length > 0 && (sync.pendingRequestMemberUserIds ?? []).includes(activeUserId);
    const isPendingReview = status === 'UR' || status === 'B';

    if (this.activitiesEventScope() === 'trash') {
      return isTrashed;
    }
    if (isTrashed) {
      return false;
    }
    switch (this.activitiesEventScope()) {
      case 'all':
        return isAdmin || isInvited || isAccepted || isPending;
      case 'pending':
        return (isAdmin && isPendingReview) || (!isAdmin && isPending);
      case 'invitations':
        return isInvited;
      case 'my-events':
        return isAdmin;
      case 'drafts':
        return isAdmin && status === 'DR';
      case 'watchlist':
        return sync.watched === true;
      case 'active-events':
      default:
        return !isAdmin && !isInvited && isAccepted && !isPendingReview;
    }
  }

  private activityRowLocalSortKey(row: ActivityListItem): SmartListLocalSortKey {
    if (this.activitiesPrimaryFilter() === 'chats' && !this.isCalendarLayoutView()) {
      return this.chatRowLocalSortKey(row);
    }
    if (this.isEventActivitiesPrimaryFilter() && !this.isCalendarLayoutView()) {
      return this.eventRowLocalSortKey(row);
    }
    return row.localSortKey ?? [this.activityRowIdentity(row)];
  }

  private chatRowLocalSortKey(row: ActivityListItem): SmartListLocalSortKey {
    const secondaryFilter = this.effectiveActivitiesSecondaryFilter();
    const timestamp = UiDateUtils.toSortableDate(row.dateIso ?? '');
    if (secondaryFilter === 'relevant') {
      return [
        -this.chatRowMetricScore(row),
        -timestamp,
        this.activityRowIdentity(row)
      ];
    }
    return [
      -timestamp,
      this.activityRowIdentity(row)
    ];
  }

  private eventRowLocalSortKey(row: ActivityListItem): SmartListLocalSortKey {
    const secondaryFilter = this.effectiveActivitiesSecondaryFilter();
    if (this.activitiesView() === 'distance') {
      if (secondaryFilter === 'relevant') {
        return [
          this.activityRowDistanceOrderValue(row),
          -this.activityRowBoostOrderValue(row),
          -this.activityRowTimestampOrderValue(row),
          this.activityRowIdentity(row)
        ];
      }
      return [
        this.activityRowDistanceOrderValue(row),
        -this.activityRowTimestampOrderValue(row),
        this.activityRowIdentity(row)
      ];
    }
    if (secondaryFilter === 'relevant') {
      return [
        this.activityRowDayOrderValue(row),
        -this.activityRowBoostOrderValue(row),
        -this.activityRowTimestampOrderValue(row),
        this.activityRowIdentity(row)
      ];
    }
    if (secondaryFilter === 'past') {
      return [
        -this.activityRowDayOrderValue(row),
        -this.activityRowTimestampOrderValue(row),
        this.activityRowIdentity(row)
      ];
    }
    return [
      this.activityRowDayOrderValue(row),
      this.activityRowTimestampOrderValue(row),
      this.activityRowIdentity(row)
    ];
  }

  private activityRowDistanceOrderValue(row: ActivityListItem): number {
    return row.distanceMetersExact ?? 0;
  }

  private activityRowBoostOrderValue(row: ActivityListItem): number {
    const sourceBoost = Number(this.isEventStyleActivity(row)
      ? this.eventsService.peekKnownItemById(this.activeUser.id, row.id)?.boost
      : row.sortScore);
    if (Number.isFinite(sourceBoost)) {
      return Math.max(0, sourceBoost);
    }
    return Math.max(0, Number(row.sortScore) || 0);
  }

  private activityRowTimestampOrderValue(row: ActivityListItem): number {
    const startAtIso = this.isEventStyleActivity(row)
      ? this.eventsService.peekKnownItemById(this.activeUser.id, row.id)?.startAtIso
      : null;
    return UiDateUtils.toSortableDate(startAtIso ?? row.dateIso ?? '');
  }

  private activityRowDayOrderValue(row: ActivityListItem): number {
    const timestamp = this.activityRowTimestampOrderValue(row);
    if (!Number.isFinite(timestamp)) {
      return 0;
    }
    return UiDateUtils.dateOnly(new Date(timestamp)).getTime();
  }

  protected refreshSectionBadges(): void {
    this.cdr.markForCheck();
  }

  private activityEventStatusCode(item: Pick<ActivityEventDTO, 'status'>): NonNullable<ActivityEventDTO['status']> {
    const status = `${item.status ?? ''}`.trim();
    switch (status) {
      case 'DR':
      case 'T':
      case 'UR':
      case 'B':
      case 'D':
      case 'I':
        return status;
      default:
        return 'A';
    }
  }

  private activityEventDTOIsAdmin(item: ActivityEventDTO | null | undefined): boolean {
    const activeUserId = this.activeUser?.id?.trim() ?? '';
    return !!activeUserId
      && (
        `${item?.creatorUserId ?? ''}`.trim() === activeUserId
        || (item?.adminIds ?? []).includes(activeUserId)
      );
  }

  private isOwnedActivityEventSync(sync: ActivityEventDTO): boolean {
    const activeUserId = this.activeUser?.id?.trim() ?? '';
    if (!activeUserId) {
      return false;
    }
    return `${sync.creatorUserId ?? ''}`.trim() === activeUserId
      || (sync.adminIds ?? []).includes(activeUserId);
  }

  private syncMobileViewFromViewport(): void {
    this.isMobileView.set(typeof window !== 'undefined' && isMobileViewport());
  }

  // =========================================================================
  // Close
  // =========================================================================

  protected closeActivitiesPopup(): void {
    this.chatAccess.blockedOpen.set(false);
    this.chatAccess.requestsOpen.set(false);
    this.activitiesStore.closeActivities();
  }

  // =========================================================================
  // Derived lists (computed on demand – no signals here for compat)
  // =========================================================================

  protected get filteredActivityRows(): ActivityListItem[] {
    return [...(this.activitiesSmartList?.itemsSnapshot() ?? [])];
  }

  // =========================================================================
  // Template helpers – toolbar
  // =========================================================================

  protected isEventActivitiesPrimaryFilter(): boolean {
    return this.activitiesPrimaryFilter() === 'events';
  }

  protected activitiesEventScopeLabel(): string {
    switch (this.activitiesEventScope()) {
      case 'all':
        return this.i18nService.translate('all');
      case 'pending':
        return this.i18nService.translate('pending');
      case 'invitations':
        return this.i18nService.translate('invitations');
      case 'my-events':
        return this.i18nService.translate('my.events');
      case 'drafts':
        return this.i18nService.translate('drafts');
      case 'watchlist':
        return this.i18nService.translate('activity.events.watchlist.label');
      case 'trash':
        return this.i18nService.translate('trash');
      case 'active-events':
      default:
        return this.i18nService.translate('active.events');
    }
  }

  protected shouldShowRatesFullscreenToggle(): boolean {
    return this.activitiesPrimaryFilter() === 'rates' && !this.isCalendarLayoutView();
  }

  protected isRatesFullscreenModeActive(): boolean {
    return this.activitiesRates.isFullscreenModeActive();
  }

  protected readonly activitiesSmartListPresentation = computed<SmartListPresentation>(() => {
    return this.activitiesRates.isFullscreenModeActive() ? 'fullscreen' : 'list';
  });

  protected isCalendarLayoutView(): boolean {
    return this.activitiesView() === 'month' || this.activitiesView() === 'week';
  }

  protected effectiveActivitiesSecondaryFilter(): ContractTypes.ActivitiesSecondaryFilter {
    return this.isEventActivitiesPrimaryFilter() && this.activitiesSecondaryFilter() === 'relevant'
      ? 'recent'
      : this.activitiesSecondaryFilter();
  }

  private readonly rateCounterSnapshot = signal<{ userId: string; campaignId: string | null; counters: ActivityRateCounters } | undefined>(undefined);

  private currentRateCounters(): ActivityRateCounters | undefined {
    const snapshot = this.rateCounterSnapshot();
    return snapshot && snapshot.userId === this.activeUser.id
      && snapshot.campaignId === (this.campaigns.activityCampaign()?.id ?? null) ? snapshot.counters : undefined;
  }

  rateFilterCount(filter: ContractTypes.RateFilterKey, items?: ActivityRateDTO[]): number {
    const counts = this.currentRateCounters();
    if (counts) {
      const social = filter.startsWith('pair') ? this.activitiesPairRateSocialBadgeEnabled() : this.activitiesIndividualRateSocialBadgeEnabled();
      return (social ? counts.social : counts.regular)[filter] ?? 0;
    }
    const rows = items ?? this.ratesService.peekRateItemsByUser(this.activeUser.id, this.campaigns.activityCampaign()?.id);
    return rows.filter(item => this.activitiesRates.matchesFilter(item, filter)).length;
  }

  private rateSocialCount(): number {
    const counts = this.currentRateCounters();
    if (counts) return APP_STATIC_DATA.rateFilters.reduce((sum, option) => sum + (counts.social[option.key] ?? 0), 0);
    return this.ratesService.peekRateItemsByUser(this.activeUser.id, this.campaigns.activityCampaign()?.id)
      .filter(item => APP_STATIC_DATA.rateFilters.some(option => matchesActivitiesRateFilter(item, option.key, true))).length;
  }

  toggleRateSocialBadge(): void {
    const enabled = !this.activitiesRateSocialBadgeEnabled();
    this.activitiesStore.setActivitiesRateSocialBadgeEnabled(enabled);
    this.lastRateIndicatorPulseRowId = null;
    this.selectedActivityRateId = null;
    this.activitiesStore.setActivitiesSelectedRateId(null);
    this.resetActivitiesScroll();
    this.activitiesSmartList?.reload();
    this.cdr.markForCheck();
  }

  private rateSocialGroupForLabel(labelOrGroup: string): 'individual' | 'pair' {
    const normalized = labelOrGroup.trim().toLowerCase();
    if (
      normalized === 'pair'
      || normalized === 'suggestions'
      || normalized === 'activity.rates.group.suggestions'
    ) {
      return 'pair';
    }
    return 'individual';
  }

  isHostingPublicationFilterVisible(): boolean {
    return false;
  }

  shouldShowActivitiesQuickActions(): boolean {
    return this.isEventActivitiesPrimaryFilter()
      && this.activitiesEventScope() !== 'all'
      && this.activitiesEventScope() !== 'active-events'
      && this.activitiesEventScope() !== 'pending'
      && this.activitiesEventScope() !== 'invitations'
      && this.activitiesEventScope() !== 'watchlist'
      && this.activitiesEventScope() !== 'trash';
  }

  selectActivitiesPrimaryFilter(filter: ContractTypes.ActivitiesPrimaryFilter): void {
    const currentFilter = this.activitiesStore.activitiesPrimaryFilter() as ContractTypes.ActivitiesPrimaryFilter;
    if (currentFilter === filter) {
      this.showActivitiesPrimaryPicker = false;
      this.showActivitiesEventScopePicker = false;
      this.showActivitiesChatContextPicker = false;
      this.showActivitiesRatePicker = false;
      this.showActivitiesQuickActionsMenu = false;
      return;
    }
    if (filter !== 'rates') {
      this.activitiesRates.disableFullscreenMode();
    }
    this.activitiesStore.setActivitiesPrimaryFilter(filter);
    if (filter === 'events' && this.activitiesSecondaryFilter() === 'relevant') {
      this.activitiesStore.setActivitiesSecondaryFilter('recent');
    }
    this.lastRateIndicatorPulseRowId = null;
    this.showActivitiesPrimaryPicker = false;
    this.showActivitiesEventScopePicker = false;
    this.showActivitiesChatContextPicker = false;
    this.showActivitiesRatePicker = false;
    this.showActivitiesQuickActionsMenu = false;
    this.resetActivitiesScroll();
    this.cdr.markForCheck();
  }

  toggleActivitiesEventScopePicker(event: Event): void {
    if (!this.isEventActivitiesPrimaryFilter()) {
      return;
    }
    event.stopPropagation();
    this.showActivitiesPrimaryPicker = false;
    this.showActivitiesChatContextPicker = false;
    this.showActivitiesRatePicker = false;
    this.showActivitiesViewPicker = false;
    this.showActivitiesSecondaryPicker = false;
    this.showActivitiesQuickActionsMenu = false;
    this.showActivitiesEventScopePicker = !this.showActivitiesEventScopePicker;
  }

  selectActivitiesEventScope(scope: ContractTypes.ActivitiesEventScope): void {
    const currentScope = this.activitiesStore.activitiesEventScope() as ContractTypes.ActivitiesEventScope;
    if (!this.isEventActivitiesPrimaryFilter() || currentScope === scope) {
      this.showActivitiesEventScopePicker = false;
      return;
    }
    this.activitiesStore.setActivitiesEventScope(scope);
    this.lastRateIndicatorPulseRowId = null;
    this.showActivitiesPrimaryPicker = false;
    this.showActivitiesEventScopePicker = false;
    this.showActivitiesChatContextPicker = false;
    this.showActivitiesRatePicker = false;
    this.showActivitiesQuickActionsMenu = false;
    this.resetActivitiesScroll();
    this.cdr.markForCheck();
  }

  selectActivitiesChatContextFilter(filter: ContractTypes.ActivitiesChatContextFilter): void {
    if (this.activitiesPrimaryFilter() !== 'chats' || !this.isChatContextAvailable(filter)) {
      return;
    }
    const currentFilter = this.activitiesStore.activitiesChatContextFilter() as ContractTypes.ActivitiesChatContextFilter;
    if (currentFilter === filter) {
      this.showActivitiesChatContextPicker = false;
      this.showActivitiesPrimaryPicker = false;
      this.showActivitiesEventScopePicker = false;
      this.showActivitiesRatePicker = false;
      this.showActivitiesQuickActionsMenu = false;
      return;
    }
    this.activitiesStore.setActivitiesChatContextFilter(filter);
    this.showActivitiesChatContextPicker = false;
    this.showActivitiesPrimaryPicker = false;
    this.showActivitiesEventScopePicker = false;
    this.showActivitiesRatePicker = false;
    this.showActivitiesQuickActionsMenu = false;
    this.resetActivitiesScroll();
    this.cdr.markForCheck();
  }

  selectHostingPublicationFilter(filter: ContractTypes.HostingPublicationFilter): void {
    if (!this.isHostingPublicationFilterVisible() || this.hostingPublicationFilter() === filter) {
      return;
    }
    this.activitiesStore.setActivitiesHostingPublicationFilter(filter);
    this.resetActivitiesScroll();
    this.cdr.markForCheck();
  }

  selectActivitiesSecondaryFilter(filter: ContractTypes.ActivitiesSecondaryFilter): void {
    const normalizedFilter = this.isEventActivitiesPrimaryFilter() && filter === 'relevant'
      ? 'recent'
      : filter;
    const currentFilter = this.activitiesStore.activitiesSecondaryFilter() as ContractTypes.ActivitiesSecondaryFilter;
    if (currentFilter === normalizedFilter) {
      this.showActivitiesPrimaryPicker = false;
      this.showActivitiesEventScopePicker = false;
      this.showActivitiesChatContextPicker = false;
      this.showActivitiesRatePicker = false;
      this.showActivitiesQuickActionsMenu = false;
      return;
    }
    this.activitiesStore.setActivitiesSecondaryFilter(normalizedFilter);
    this.lastRateIndicatorPulseRowId = null;
    this.showActivitiesPrimaryPicker = false;
    this.showActivitiesEventScopePicker = false;
    this.showActivitiesChatContextPicker = false;
    this.showActivitiesRatePicker = false;
    this.showActivitiesQuickActionsMenu = false;
    this.resetActivitiesScroll();
    this.cdr.markForCheck();
  }

  selectActivitiesRateFilter(filter: ContractTypes.RateFilterKey): void {
    const currentFilter = this.activitiesStore.activitiesRateFilter() as ContractTypes.RateFilterKey;
    if (currentFilter === filter) {
      this.showActivitiesPrimaryPicker = false;
      this.showActivitiesEventScopePicker = false;
      this.showActivitiesChatContextPicker = false;
      this.showActivitiesSecondaryPicker = false;
      this.showActivitiesRatePicker = false;
      this.showActivitiesQuickActionsMenu = false;
      return;
    }
    this.activitiesStore.setActivitiesRateFilter(filter);
    this.lastRateIndicatorPulseRowId = null;
    this.selectedActivityRateId = null;
    this.activitiesStore.setActivitiesSelectedRateId(null);
    this.showActivitiesPrimaryPicker = false;
    this.showActivitiesEventScopePicker = false;
    this.showActivitiesChatContextPicker = false;
    this.showActivitiesSecondaryPicker = false;
    this.showActivitiesRatePicker = false;
    this.showActivitiesQuickActionsMenu = false;
    this.resetActivitiesScroll();
    this.cdr.markForCheck();
  }

  toggleActivitiesViewPicker(event: Event): void {
    event.stopPropagation();
    if (this.activitiesPrimaryFilter() === 'chats') {
      return;
    }
    this.showActivitiesPrimaryPicker = false;
    this.showActivitiesEventScopePicker = false;
    this.showActivitiesChatContextPicker = false;
    this.showActivitiesRatePicker = false;
    this.showActivitiesQuickActionsMenu = false;
    this.activitiesStore.toggleActivitiesViewPicker();
  }

  toggleActivitiesSecondaryPicker(event: Event): void {
    event.stopPropagation();
    if (this.activitiesPrimaryFilter() === 'chats') {
      return;
    }
    this.showActivitiesPrimaryPicker = false;
    this.showActivitiesEventScopePicker = false;
    this.showActivitiesChatContextPicker = false;
    this.showActivitiesRatePicker = false;
    this.showActivitiesQuickActionsMenu = false;
    this.activitiesStore.toggleActivitiesSecondaryPicker();
  }

  setActivitiesView(view: ContractTypes.ActivitiesView, event?: Event): void {
    event?.stopPropagation();
    const currentView = this.activitiesStore.activitiesView() as ContractTypes.ActivitiesView;
    if (currentView === view) {
      this.showActivitiesViewPicker = false;
      this.showActivitiesSecondaryPicker = false;
      this.showActivitiesPrimaryPicker = false;
      this.showActivitiesEventScopePicker = false;
      this.showActivitiesChatContextPicker = false;
      this.showActivitiesRatePicker = false;
      this.showActivitiesQuickActionsMenu = false;
      return;
    }
    if (view !== 'distance') {
      this.activitiesRates.disableFullscreenMode();
    }
    this.activitiesStore.setActivitiesView(view as 'day' | 'week' | 'month' | 'distance');
    this.lastRateIndicatorPulseRowId = null;
    this.showActivitiesViewPicker = false;
    this.showActivitiesSecondaryPicker = false;
    this.showActivitiesPrimaryPicker = false;
    this.showActivitiesEventScopePicker = false;
    this.showActivitiesChatContextPicker = false;
    this.showActivitiesRatePicker = false;
    this.showActivitiesQuickActionsMenu = false;
    this.resetActivitiesScroll();
    this.cdr.markForCheck();
  }

  toggleActivitiesQuickActionsMenu(event: Event): void {
    if (!this.shouldShowActivitiesQuickActions()) {
      return;
    }
    event.stopPropagation();
    this.showActivitiesPrimaryPicker = false;
    this.showActivitiesEventScopePicker = false;
    this.showActivitiesChatContextPicker = false;
    this.showActivitiesRatePicker = false;
    this.showActivitiesViewPicker = false;
    this.showActivitiesSecondaryPicker = false;
    this.showActivitiesQuickActionsMenu = !this.showActivitiesQuickActionsMenu;
  }

  openMobileActivitiesPrimaryFilterSelector(event: Event): void {
    if (!this.isMobileView()) {
      return;
    }
    event.stopPropagation();
    this.showActivitiesEventScopePicker = false;
    this.showActivitiesChatContextPicker = false;
    this.showActivitiesRatePicker = false;
    this.showActivitiesViewPicker = false;
    this.showActivitiesSecondaryPicker = false;
    this.showActivitiesQuickActionsMenu = false;
    this.showActivitiesPrimaryPicker = !this.showActivitiesPrimaryPicker;
  }

  openMobileActivitiesEventScopeSelector(event: Event): void {
    if (!this.isMobileView() || !this.isEventActivitiesPrimaryFilter()) {
      return;
    }
    event.stopPropagation();
    this.showActivitiesPrimaryPicker = false;
    this.showActivitiesChatContextPicker = false;
    this.showActivitiesRatePicker = false;
    this.showActivitiesViewPicker = false;
    this.showActivitiesSecondaryPicker = false;
    this.showActivitiesQuickActionsMenu = false;
    this.showActivitiesEventScopePicker = !this.showActivitiesEventScopePicker;
  }

  openMobileActivitiesChatContextFilterSelector(event: Event): void {
    if (!this.isMobileView() || this.activitiesPrimaryFilter() !== 'chats') {
      return;
    }
    event.stopPropagation();
    this.showActivitiesPrimaryPicker = false;
    this.showActivitiesEventScopePicker = false;
    this.showActivitiesRatePicker = false;
    this.showActivitiesViewPicker = false;
    this.showActivitiesSecondaryPicker = false;
    this.showActivitiesQuickActionsMenu = false;
    this.showActivitiesChatContextPicker = !this.showActivitiesChatContextPicker;
  }

  openMobileActivitiesRateFilterSelector(event: Event): void {
    event.stopPropagation();
    if (!this.isMobileView() || this.activitiesPrimaryFilter() !== 'rates') {
      return;
    }
    this.showActivitiesPrimaryPicker = false;
    this.showActivitiesEventScopePicker = false;
    this.showActivitiesChatContextPicker = false;
    this.showActivitiesViewPicker = false;
    this.showActivitiesSecondaryPicker = false;
    this.showActivitiesQuickActionsMenu = false;
    this.showActivitiesRatePicker = !this.showActivitiesRatePicker;
  }

  requestOpenEventEditor(): void {
    const target: ContractTypes.EventEditorTarget = this.isEventActivitiesPrimaryFilter()
      ? (this.activitiesEventScope() === 'my-events' || this.activitiesEventScope() === 'drafts' ? 'hosting' : 'events')
      : 'events';
    this.showActivitiesQuickActionsMenu = false;
    this.memberMenuStore.requestActivitiesNavigation({
      type: 'eventEditorCreate',
      target
    });
  }

  requestOpenEventEditorForRow(
    row: any,
    readOnly = false,
    stacked = true
  ): void {
    void stacked;
    this.openActivityRowInEventModule(row, readOnly);
  }

  requestOpenEventExplore(): void {
    this.showActivitiesQuickActionsMenu = false;
    this.memberMenuStore.requestActivitiesNavigation({ type: 'eventExplore' });
  }

  // =========================================================================
  // Row rendering helpers
  // =========================================================================

  protected get activitiesEmptyLabel(): string {
    if (this.activitiesPrimaryFilter() === 'rates') {
      return this.i18nService.translate('activity.rates.empty.description');
    }
    if (this.activitiesEventScope() === 'drafts') {
      return this.i18nService.translate('activity.events.drafts.empty.description');
    }
    if (this.isEventActivitiesPrimaryFilter()) {
      if (this.activitiesEventScope() === 'trash') {
        return this.i18nService.translate('list.trash.empty.description');
      }
      if (this.activitiesEventScope() === 'all') {
        return this.i18nService.translate('activity.events.empty.description');
      }
      return `No ${this.activitiesEventScopeLabel().toLowerCase()} items in this filter.`;
    }
    return `No ${this.activitiesPrimaryFilter()} items in this filter.`;
  }

  protected trackByActivityGroup(_index: number, group: { label: string }): string {
    return group.label;
  }

  protected trackByActivityRow(_index: number, row: ActivityListItem): string {
    return this.activityRowIdentity(row);
  }

  protected trackByRateCardImage(_index: number, imageUrl: string): string {
    return imageUrl;
  }

  protected readonly rateRevision = (row: ActivityListItem | null) => {
    const revision = row ? this.cardRevision(this.rateRevisions, row.id)() : 0;
    return `${this.activitiesRateCardRevision()}:${revision}`;
  };

  protected activitiesSmartListClassMap(): Record<string, boolean> {
    return {
      'experience-card-list': true,
      'assets-card-list': true
    };
  }

  protected isEventStyleActivity(row: ActivityListItem): row is ActivityEventListItem {
    return this.isEventActivitiesPrimaryFilter()
      || !!this.eventsService.peekKnownItemById(this.activeUser.id, (row as ActivityEventListItem).id);
  }

  private activityEventDTOForRow(row: ActivityEventListItem): ActivityEventDTO | null {
    const visibleSource = this.activitiesSmartList?.sourceItemSnapshot(this.activityRowIdentity(row));
    if (this.isActivityEventDTOSource(visibleSource, row.id)) {
      return visibleSource;
    }
    return this.activityEventDTOById(row.id);
  }

  private activityEventDTOById(eventId: string): ActivityEventDTO | null {
    const normalizedEventId = eventId.trim();
    if (!normalizedEventId) {
      return null;
    }
    const visibleSource = this.activitiesSmartList?.sourceItemsSnapshot()
      .find(source => this.isActivityEventDTOSource(source, normalizedEventId));
    if (this.isActivityEventDTOSource(visibleSource, normalizedEventId)) {
      return visibleSource;
    }
    return this.eventsService.peekKnownItemById(this.activeUser.id, normalizedEventId) ?? null;
  }

  private isActivityEventDTOSource(source: unknown, eventId: string): source is ActivityEventDTO {
    return source != null
      && typeof source === 'object'
      && `${(source as Partial<ActivityEventDTO>).id ?? ''}`.trim() === eventId;
  }

  protected isActivityChatRow(row: ActivityListItem): boolean {
    return this.activitiesPrimaryFilter() === 'chats' && !!row;
  }

  protected activityRowBadge(row: ActivityListItem): number {
    if (this.isActivityChatRow(row)) {
      return (row as ActivityChatListItem).unread ?? 0;
    }
    return 0;
  }

  // ── Event-style rows ───────────────────────────────────────────────────────

  protected withActivityEventInfoCard(row: ActivityListItem): ActivityListItem {
    if (!this.isEventStyleActivity(row)) {
      return row;
    }
    const dto = this.activityEventDTOForRow(row);
    if (dto) {
      return ActivityEventInfoCardConverter.convert(
        dto,
        this.activityEventInfoCardConverterOptions()
      );
    }
    return row;
  }

  private activityEventListTypeForRow(row: ActivityEventListItem): ActivityEventListType {
    const rowType = this.activityEventListTypeFromSmartListKey(row.smartListKey);
    if (rowType) {
      return rowType;
    }
    const dto = this.eventsService.peekKnownItemById(this.activeUser.id, row.id);
    if (dto) {
      return this.resolveActivityEventCardTypeFromDTO(dto);
    }
    switch (this.activitiesEventScope()) {
      case 'invitations':
        return 'invitations';
      case 'my-events':
      case 'drafts':
        return 'hosting';
      default:
        return 'events';
    }
  }

  private activityEventListTypeFromSmartListKey(key: string | number | null | undefined): ActivityEventListType | null {
    const prefix = `${key ?? ''}`.trim().split(':')[0];
    return prefix === 'events' || prefix === 'hosting' || prefix === 'invitations'
      ? prefix
      : null;
  }

  private resolveActivityMembersPopupSummary(row: ActivityEventListItem): ActivityMembersSummaryDto | null {
    const persistedSummary = this.activityMembersService.peekSummaryByOwner(
      ActivityEventInfoCardConverter.toActivityMembersOwner(row)
    );
    if (persistedSummary) {
      return {
        ...persistedSummary,
        acceptedMemberUserIds: [...persistedSummary.acceptedMemberUserIds],
        pendingMemberUserIds: [...persistedSummary.pendingMemberUserIds]
      };
    }
    return ActivityEventInfoCardConverter.toActivityMembersSummary(row, {
      capacityByRowId: this.activityCapacityById,
      pendingMembersByRowId: this.activityPendingMembersById,
      capacityTotal: this.activityCapacityTotal(row)
    });
  }

  private activityCapacityTotal(row: ActivityEventListItem, fallbackBase = 0): number {
    const dto = this.eventsService.peekKnownItemById(this.activeUser.id, row.id);
    const dtoCapacityMax = Number(dto?.capacityMax);
    if (Number.isFinite(dtoCapacityMax) && dtoCapacityMax >= 0) {
      return Math.max(fallbackBase, Math.trunc(dtoCapacityMax));
    }
    const dtoCapacityTotal = Number(dto?.capacityTotal);
    if (Number.isFinite(dtoCapacityTotal) && dtoCapacityTotal >= 0) {
      return Math.max(fallbackBase, Math.trunc(dtoCapacityTotal));
    }
    const source = this.activityCapacityById[row.id];
    if (source) {
      const parts = source.split('/').map(part => Number.parseInt(part.trim(), 10));
      if (parts.length >= 2 && Number.isFinite(parts[1]) && parts[1] >= 0) {
        return parts[1];
      }
    }
    return fallbackBase;
  }

  private activityCalendarDateRange(row: ActivityListItem): { start: Date; end: Date } | null {
    if (this.activitiesPrimaryFilter() === 'rates') {
      const point = new Date(row.dateIso ?? '');
      if (Number.isNaN(point.getTime())) {
        return null;
      }
      return { start: point, end: new Date(point.getTime() + 60 * 1000) };
    }
    const explicit = this.activityDateTimeRangeById[row.id];
    if (explicit) {
      const start = new Date(explicit.startIso);
      const end = new Date(explicit.endIso);
      if (!Number.isNaN(start.getTime()) && !Number.isNaN(end.getTime()) && end.getTime() > start.getTime()) {
        return { start, end };
      }
    }
    return null;
  }

  private resolveInvitationActivityMembersRow(row: ActivityEventListItem): ActivityEventListItem {
    if (this.activityEventListTypeForRow(row) !== 'invitations') {
      return row;
    }
    const matchingDTO = this.activityEventDTOForRow(row);
    if (matchingDTO) {
      return ActivityEventInfoCardConverter.convert(
        matchingDTO,
        this.activityEventInfoCardConverterOptions()
      );
    }
    return row;
  }

  private applyActivityMembersSummary(row: ActivityEventListItem, summary: ActivityMembersSummaryDto): void {
    this.activityCapacityById[row.id] = `${summary.acceptedMembers} / ${summary.capacityTotal}`;
    this.activityPendingMembersById[row.id] = summary.pendingMembers;
    this.applyActivityMembersSummaryToRow(row, summary);
    this.bumpActivitiesEventCardRevision(row);
  }

  private applyActivityMembersSyncState(sync: ActivityMembersSyncState): void {
    if (sync.viewerMembershipRemoved) {
      this.activitiesStore.clearActivityEventSave();
    }
    if (sync.viewerMembershipRemoved && this.removeVisibleActivityMembershipRow(sync.id)) {
      this.bumpActivitiesEventCardRevision(`events:${sync.id}`);
      this.bumpActivitiesEventCardRevision(`invitations:${sync.id}`);
      return;
    }
    const capacityParts = `${this.activityCapacityById[sync.id] ?? ''}`.split('/');
    const hasCurrentAcceptedMembers = (capacityParts[0] ?? '').trim().length > 0;
    const fallbackAcceptedMembers = Math.max(0, Math.trunc(Number(sync.acceptedMembers) || 0));
    const currentAcceptedMembers = hasCurrentAcceptedMembers
      ? Math.max(0, Math.trunc(Number(capacityParts[0]) || 0))
      : fallbackAcceptedMembers;
    const eventDTO = this.activityEventDTOById(sync.id);
    const knownCapacityTotal = Math.max(
      0,
      Math.trunc(Number(eventDTO?.capacityTotal) || 0),
      Math.trunc(Number(eventDTO?.capacityMax) || 0)
    );
    const currentCapacityTotal = Math.max(
      currentAcceptedMembers,
      Math.trunc(Number(capacityParts[1]) || 0),
      Math.trunc(Number(sync.capacityTotal) || 0),
      knownCapacityTotal
    );
    const hasCurrentPendingMembers = this.activityPendingMembersById[sync.id] !== undefined;
    const fallbackPendingMembers = Math.max(0, Math.trunc(Number(sync.pendingMembers) || 0));
    const currentPendingMembers = hasCurrentPendingMembers
      ? Math.max(0, Math.trunc(Number(this.activityPendingMembersById[sync.id]) || 0))
      : fallbackPendingMembers;
    const acceptedMembers = Number.isFinite(Number(sync.acceptedMemberDelta))
      ? Math.max(0, currentAcceptedMembers + Math.trunc(Number(sync.acceptedMemberDelta)))
      : Math.max(0, Math.trunc(Number(sync.acceptedMembers) || 0));
    const pendingMembers = Number.isFinite(Number(sync.pendingMemberDelta))
      ? Math.max(0, currentPendingMembers + Math.trunc(Number(sync.pendingMemberDelta)))
      : Math.max(0, Math.trunc(Number(sync.pendingMembers) || 0));
    const capacityTotal = Math.max(
      acceptedMembers,
      currentCapacityTotal
    );
    this.activityCapacityById[sync.id] = `${acceptedMembers} / ${capacityTotal}`;
    this.activityPendingMembersById[sync.id] = pendingMembers;
    const matchesEvent = (row: ActivityListItem): boolean =>
      row.id === sync.id && this.isEventStyleActivity(row);
    const patchedEventDTO = eventDTO
      ? this.patchActivityEventDTO(eventDTO, {
          acceptedMembers,
          pendingMembers,
          capacityTotal
        })
      : null;
    const patchedFromSource = patchedEventDTO
      ? this.activitiesSmartList?.patchConvertedVisibleItem(patchedEventDTO, {
          predicate: row => matchesEvent(row)
        }) === true
      : false;
    if (!patchedFromSource) {
      this.activitiesSmartList?.patchVisibleItem(
        row => matchesEvent(row),
        row => this.patchActivityEventInfoCardMembers(row, acceptedMembers, pendingMembers, capacityTotal)
      );
    }
    this.bumpActivitiesEventCardRevision(`events:${sync.id}`);
    this.bumpActivitiesEventCardRevision(`hosting:${sync.id}`);
    this.bumpActivitiesEventCardRevision(`invitations:${sync.id}`);
  }

  private patchActivityEventInfoCardMembers(
    row: ActivityListItem,
    acceptedMembers: number,
    pendingMembers: number,
    capacityTotal: number
  ): ActivityListItem {
    const eventRow = row as ActivityEventListItem;
    if (!eventRow.mediaEnd || eventRow.mediaEnd.interactive !== true) {
      return row;
    }
    return {
      ...eventRow,
      mediaEnd: {
        ...eventRow.mediaEnd,
        label: `${acceptedMembers} / ${capacityTotal}`,
        pendingCount: pendingMembers
      }
    };
  }

  private removeVisibleActivityMembershipRow(sourceId: string): boolean {
    if (!this.activitiesSmartList || !this.shouldRemoveVisibleActivityMembershipRow()) {
      return false;
    }
    return this.removeVisibleActivityEventRow(sourceId);
  }

  private removeVisibleActivityEventRow(sourceId: string): boolean {
    if (!this.activitiesSmartList) {
      return false;
    }
    const normalizedSourceId = sourceId.trim();
    const matchingIdentities = new Set([
      normalizedSourceId,
      `events:${normalizedSourceId}`,
      `hosting:${normalizedSourceId}`,
      `invitations:${normalizedSourceId}`
    ]);
    return this.activitiesSmartList.removeVisibleItems(
      row => this.isEventStyleActivity(row)
        && (row.id === normalizedSourceId || matchingIdentities.has(this.activityRowIdentity(row))),
      { totalDelta: -1 }
    );
  }

  private shouldRemoveVisibleActivityMembershipRow(): boolean {
    if (!this.isEventActivitiesPrimaryFilter()) {
      return false;
    }
    return this.activitiesEventScope() === 'all'
      || this.activitiesEventScope() === 'active-events'
      || this.activitiesEventScope() === 'pending'
      || this.activitiesEventScope() === 'invitations'
      || this.activitiesEventScope() === 'my-events'
      || this.activitiesEventScope() === 'drafts';
  }

  private applyActivityMembersSummaryToRow(row: ActivityEventListItem, summary: ActivityMembersSummaryDto): void {
    const dto = this.eventsService.peekKnownItemById(this.activeUser.id, row.id);
    if (!dto) {
      return;
    }
    Object.assign(row, ActivityEventInfoCardConverter.convert(this.patchActivityEventDTO(dto, {
      acceptedMembers: summary.acceptedMembers,
      pendingMembers: summary.pendingMembers,
      capacityTotal: summary.capacityTotal
    }), this.activityEventInfoCardConverterOptions()));
  }

  protected persistSelectedActivityMembers(): void {
    if (!this.selectedActivityMembersRow || !this.selectedActivityMembersRowId) {
      return;
    }
    const owner = ActivityEventInfoCardConverter.toActivityMembersOwner(this.selectedActivityMembersRow);
    if (!owner) {
      return;
    }
    const acceptedMembers = this.selectedActivityMembers
      .filter(member => member.status === 'accepted' && member.organizerOnly !== true)
      .length;
    const summary = ActivityMembersBuilder.buildActivityMembersSummary(
      owner,
      this.selectedActivityMembers,
      this.activityCapacityTotal(this.selectedActivityMembersRow, acceptedMembers)
    );
    this.applyActivityMembersSummary(this.selectedActivityMembersRow, summary);
    void this.activityMembersService.replaceMembersByOwner(owner, this.selectedActivityMembers, summary.capacityTotal);
  }

  private maybeDismissActivityRateEditor(target: Element): void {
    if (!this.activitiesRates.isEditorOpen()) {
      return;
    }
    if (
      this.activitiesSmartList?.isPaginationMenuTarget(target)
      || target.closest('.activities-rate-score-badge')
      || target.closest('.activities-rate-profile-card.is-rate-editor-selected')
    ) {
      return;
    }
    this.activitiesRates.clearEditorState();
  }

  protected runAfterActivitiesRender(task: () => void): void {
    if (typeof globalThis.requestAnimationFrame === 'function') {
      globalThis.requestAnimationFrame(() => globalThis.requestAnimationFrame(task));
      return;
    }
    setTimeout(task, 0);
  }

  protected runAfterActivitiesNextPaint(task: () => void): void {
    if (typeof globalThis.requestAnimationFrame === 'function') {
      globalThis.requestAnimationFrame(task);
      return;
    }
    setTimeout(task, 0);
  }
  // =========================================================================
  // Calendar – SmartList config helpers
  // =========================================================================

  protected calendarBadgeToneClass(row: ActivityListItem): string {
    const paletteSize = 8;
    const toneIndex = (ActivityUtils.hashText(row.id) % paletteSize) + 1;
    return `calendar-badge-tone-${toneIndex}`;
  }

  // =========================================================================
  // SmartList state reset
  // =========================================================================

  protected resetActivitiesScroll(): void {
    this.activitiesSmartList?.clearHostedLoading();
    this.activitiesSmartList?.replaceVisibleItems([], { total: 0 });
    this.eventRevisions.clear();
    this.rateRevisions.clear();
    this.activitiesStickyValue = '';
    this.activitiesStore.setActivitiesStickyValue('');
    this.activitiesListScrollable = true;
    this.activitiesInitialLoadPending = true;
    this.cdr.markForCheck();
  }

  // =========================================================================
  // Surface click (closes pickers / menus)
  // =========================================================================

  protected onActivitiesPopupSurfaceClick(event: MouseEvent): void {
    const target = event.target;
    if (target instanceof Element && this.isInsideActivitiesFilterSurface(target)) {
      return;
    }
    if (
      this.showActivitiesViewPicker
      || this.showActivitiesSecondaryPicker
      || this.showActivitiesPrimaryPicker
      || this.showActivitiesEventScopePicker
      || this.showActivitiesChatContextPicker
      || this.showActivitiesRatePicker
      || this.showActivitiesQuickActionsMenu
    ) {
      this.showActivitiesViewPicker      = false;
      this.showActivitiesSecondaryPicker = false;
      this.showActivitiesPrimaryPicker = false;
      this.showActivitiesEventScopePicker = false;
      this.showActivitiesChatContextPicker = false;
      this.showActivitiesRatePicker = false;
      this.showActivitiesQuickActionsMenu = false;
      this.cdr.markForCheck();
    }
    if (!(target instanceof Element)) {
      return;
    }
    this.maybeDismissActivityRateEditor(target);
  }

  // =========================================================================
  // Private helpers
  // =========================================================================

  private isInsideActivitiesFilterSurface(target: Element): boolean {
    return !!target.closest(
      '.popup-filter-picker, .popup-filter-panel, .activities-view-picker-panel, .popup-mobile-filter-picker, .popup-mobile-filter-panel, .popup-view-fab'
    );
  }

  protected chatCountValue(value: unknown): number {
    return Math.max(0, Math.trunc(Number(value) || 0));
  }

  protected applyActivityEventSync(sync: ActivityEventDTO): void {
    const dto = this.applyActivityEventDTO(sync);
    const status = this.activityEventStatusCode(dto);
    const isOwned = this.isOwnedActivityEventSync(sync);

    this.activityDateTimeRangeById[dto.id] = {
      startIso: dto.startAtIso,
      endIso: dto.endAtIso ?? dto.startAtIso
    };
    this.eventDatesById[dto.id] = dto.startAtIso;
    this.hostingDatesById[dto.id] = dto.startAtIso;
    this.eventDistanceById[dto.id] = dto.distanceKm;
    this.hostingDistanceById[dto.id] = dto.distanceKm;
    if (isOwned) {
      const nextActiveIds = new Set(this.activeHostingIds);
      if (status === 'A') {
        nextActiveIds.add(dto.id);
      } else {
        nextActiveIds.delete(dto.id);
      }
      this.activeHostingIds = nextActiveIds;
    }
    if (dto.imageUrl.trim().length > 0) {
      this.activityImageById[dto.id] = dto.imageUrl;
    } else {
      delete this.activityImageById[dto.id];
    }
    if (dto.visibility) {
      this.eventVisibilityById[dto.id] = dto.visibility;
    }
    if (dto.capacityMin !== undefined || dto.capacityMax !== undefined) {
      const existingCapacity = this.eventCapacityById[dto.id] ?? { min: 0, max: 0 };
      this.eventCapacityById[dto.id] = {
        min: dto.capacityMin ?? existingCapacity.min,
        max: dto.capacityMax ?? existingCapacity.max
      };
    }
    this.clearInvitationMemberCacheFromActivityEventSync(dto);

    this.upsertVisibleEventRowFromSync(dto, { loadedRange: 'before-or-within' });
    this.applyActivitiesEventMemberSnapshot(dto);
    this.bumpActivitiesEventCardRevision(`events:${dto.id}`);
    this.bumpActivitiesEventCardRevision(`hosting:${dto.id}`);
    this.bumpActivitiesEventCardRevision(`invitations:${dto.id}`);
    this.refreshSectionBadges();
  }

  private applyActivityEventSyncMessage(message: ActivityEventSyncMessage): void {
    if (message.kind === 'remove') {
      this.removeVisibleActivityEventRow(message.sourceId);
      this.bumpActivitiesEventCardRevision(`events:${message.sourceId}`);
      this.bumpActivitiesEventCardRevision(`hosting:${message.sourceId}`);
      this.bumpActivitiesEventCardRevision(`invitations:${message.sourceId}`);
      return;
    }
    this.applyActivityEventSync(message.event);
  }

  private cardRevision(index: Map<string, WritableSignal<number>>, key: string): WritableSignal<number> {
    let revision = index.get(key);
    if (!revision) {
      revision = signal(0);
      index.set(key, revision);
    }
    return revision;
  }

  private bumpActivitiesEventCardRevision(row?: ActivityListItem | string | null): void {
    const revision = row
      ? this.cardRevision(this.eventRevisions, typeof row === 'string' ? row : this.activityRowIdentity(row))
      : this.activitiesEventCardRevision;
    revision.update(value => value + 1);
  }

  private refreshActivitiesRateCards(rowId?: string | null): void {
    const key = rowId?.trim();
    const revision = key ? this.cardRevision(this.rateRevisions, key) : this.activitiesRateCardRevision;
    revision.update(value => value + 1);
    this.cdr.markForCheck();
  }

  private syncVisibleRateItem(item: ActivityRateDTO): void {
    const smartList = this.activitiesSmartList;
    if (!smartList || this.activitiesPrimaryFilter() !== 'rates') {
      return;
    }
    if (this.activitiesRates.matchesFilter(item, this.activitiesRateFilter())) {
      smartList.patchConvertedVisibleItem(item);
      return;
    }
    smartList.removeVisibleItemByIdentity(`rates:${item.id}`);
  }

  private clearInvitationMemberCacheFromActivityEventSync(sync: ActivityEventDTO): void {
    const activeUserId = this.activeUser.id.trim();
    if (!activeUserId) {
      return;
    }
    delete this.activityMembersByRowId[`invitations:${sync.id}`];
  }

  protected cloneSyncedSubEventForms(items: readonly ContractTypes.SubEventDTO[]): ContractTypes.SubEventDTO[] {
    return items.map(item => ({
      ...item
    }));
  }

  protected cloneSyncedSlotTemplates(
    items: readonly ContractTypes.EventSlotTemplateDTO[] | null | undefined
  ): ContractTypes.EventSlotTemplateDTO[] | undefined {
    if (!Array.isArray(items)) {
      return undefined;
    }
    return items.map(item => ({ ...item }));
  }

  private applyActivitiesEventMemberSnapshot(sync: ActivityEventDTO): void {
    const dto = sync;
    const acceptedRaw = Number(dto.acceptedMembers);
    const pendingRaw = Number(dto.pendingMembers);
    const hasAccepted = Number.isFinite(acceptedRaw);
    const hasPending = Number.isFinite(pendingRaw);
    if (!hasAccepted && !hasPending) {
      return;
    }
    const acceptedMembers = hasAccepted ? Math.max(0, Math.trunc(acceptedRaw)) : 0;
    const pendingMembers = hasPending ? Math.max(0, Math.trunc(pendingRaw)) : 0;
    const capacityRaw = Number(dto.capacityTotal);
    const capacityTotal = Number.isFinite(capacityRaw)
      ? Math.max(acceptedMembers, Math.trunc(capacityRaw))
      : acceptedMembers;
    this.activityCapacityById[sync.id] = `${acceptedMembers} / ${capacityTotal}`;
    this.activityPendingMembersById[sync.id] = pendingMembers;

    const eventRow = ActivityEventInfoCardConverter.convert(
      dto,
      this.activityEventInfoCardConverterOptions()
    );
    const summary: ActivityMembersSummaryDto = {
      ownerType: 'event',
      ownerId: sync.id,
      acceptedMembers,
      pendingMembers,
      capacityTotal,
      acceptedMemberUserIds: [],
      pendingMemberUserIds: []
    };
    this.applyActivityMembersSummary(eventRow, summary);
    delete this.activityMembersByRowId[`events:${sync.id}`];
    delete this.activityMembersByRowId[`hosting:${sync.id}`];
    delete this.activityMembersByRowId[`invitations:${sync.id}`];
  }

  protected readonly activitiesSmartListQuery = computed<Partial<ListQuery<ActivitiesSmartListFilters>>>(() => {
    const nextFilters: Record<string, unknown> = {
      campaignId: this.activitiesPrimaryFilter() !== 'chats' ? this.campaigns.activityCampaign()?.id ?? null : null,
      primaryFilter: this.activitiesPrimaryFilter(),
      eventScopeFilter: this.activitiesEventScope(),
      secondaryFilter: this.activitiesSecondaryFilter(),
      chatContextFilter: this.activitiesPrimaryFilter() === 'chats' ? this.chatPageContextFilter() : this.activitiesChatContextFilter(),
      supportCaseFilter: this.activitiesSupportCaseFilter(),
      hostingPublicationFilter: this.hostingPublicationFilter(),
      rateFilter: this.activitiesRateFilter(),
      rateSocialBadgeEnabled: this.activitiesRateSocialBadgeEnabled(),
      adminServiceOnly: this.activitiesStore.activitiesAdminServiceOnly()
    };
    return { view: this.activitiesView(), filters: nextFilters as ActivitiesSmartListFilters };
  });

  protected onActivitiesSmartListStateChange(change: SmartListStateChange<ActivityListItem, ActivitiesSmartListFilters>): void {
    let shouldMarkForCheck = false;

    if (this.activitiesInitialLoadPending !== change.initialLoading) {
      this.activitiesInitialLoadPending = change.initialLoading;
      shouldMarkForCheck = true;
    }

    if (this.activitiesListScrollable !== change.scrollable) {
      this.activitiesListScrollable = change.scrollable;
      shouldMarkForCheck = true;
    }

    if (this.activitiesStickyValue !== change.stickyLabel) {
      this.activitiesStickyValue = change.stickyLabel;
      this.activitiesStore.setActivitiesStickyValue(change.stickyLabel);
      shouldMarkForCheck = true;
    }

    if (this.isRatesFullscreenModeActive()) {
      this.activitiesRates.syncFullscreenSelection();
    }
    if (shouldMarkForCheck) {
      this.cdr.markForCheck();
    }
  }

  protected activityRowIdentity(row: ActivityListItem): string {
    const smartListKey = `${row.smartListKey ?? ''}`.trim();
    if (smartListKey) {
      return smartListKey;
    }
    if (this.activitiesPrimaryFilter() === 'chats') {
      return `chats:${row.id}`;
    }
    if (this.activitiesPrimaryFilter() === 'rates') {
      return `rates:${row.id}`;
    }
    if (this.isEventActivitiesPrimaryFilter()) {
      return `${this.activityEventListTypeForRow(row as ActivityEventListItem)}:${row.id}`;
    }
    return row.id;
  }

  private async loadActivitiesSmartListPage(
    query: ListQuery<ActivitiesSmartListFilters>,
    context?: SmartListLoadContext
  ): Promise<PageResult<ActivityListItem>> {
    const requestedPrimaryFilter = query.filters?.primaryFilter ?? this.activitiesPrimaryFilter();
    if (query.page === 0 && !query.cursor) {
      const phase = requestedPrimaryFilter === 'rates' ? POPUP_WARMUP.activityRates
        : requestedPrimaryFilter === 'events' || requestedPrimaryFilter === 'hosting' || requestedPrimaryFilter === 'invitations'
          ? POPUP_WARMUP.activityEvents : POPUP_WARMUP.activityChats;
      this.popupAdapters.prepare(phase, context?.signal);
    }
    if (requestedPrimaryFilter === 'rates') {
      const userId = this.activeUser.id;
      const page = await this.activitiesService.loadActivityRates(query, {
        signal: context?.signal
      });
      if (!context?.signal?.aborted && this.activitiesPrimaryFilter() === requestedPrimaryFilter && this.activeUser.id === userId) {
        if (!query.cursor) {
          const counters = page.context?.rateCounters;
          this.rateCounterSnapshot.set(counters ? { userId, campaignId: query.filters?.campaignId ?? null, counters } : undefined);
        }
        if (Number.isFinite(page.context?.gameCounter)) {
          this.activityStore.signalUserRateCounterSnapshot(userId, page.context?.gameCounter);
        }
      }
      return {
        items: this.activitiesSmartList?.convertItems(page.items, {
          rateUsers: page.context?.users ?? []
        }) ?? [],
        total: page.total,
        nextCursor: page.nextCursor ?? null
      };
    }
    if (requestedPrimaryFilter === 'events' || requestedPrimaryFilter === 'hosting' || requestedPrimaryFilter === 'invitations') {
      const page = await this.eventsService.loadActivityEvents(query, {
        signal: context?.signal
      });
      const queryEventScope = query.filters?.eventScopeFilter ?? this.activitiesEventScope();
      if (shouldApplyActivitiesEventBucketLoad({
        currentPrimaryFilter: this.activitiesPrimaryFilter(),
        currentEventScope: this.activitiesEventScope(),
        queryPrimaryFilter: requestedPrimaryFilter,
        queryEventScope,
        aborted: context?.signal?.aborted === true,
        currentView: query.view ?? null
      })) {
        if (page.context?.eventCounters) {
          this.activityStore.signalUserEventCounterSnapshot(this.activeUser.id, page.context.eventCounters);
        } else {
          this.activityStore.signalUserEventBucketCount(
            this.activeUser.id,
            queryEventScope,
            page.total,
            this.activeUser.activities
          );
        }
      }
      return {
        items: this.activitiesSmartList?.convertItems(page.items) ?? [],
        total: page.total,
        nextCursor: page.nextCursor ?? null
      };
    }
    const userId = this.activeUser.id;
    const before = this.activityStore.getUserCounterOverrides(userId);
    const page = await this.activitiesService.loadActivityChats(query, { signal: context?.signal });
    const current = this.activityStore.getUserCounterOverrides(userId);
    if (
      context?.signal?.aborted !== true
      && this.activeUser.id === userId
      && this.activitiesPrimaryFilter() === requestedPrimaryFilter
      && current.chats === before.chats && current.chat === before.chat
      && Number.isFinite(page.context?.chats)
      && page.context?.chatCounters
    ) {
      this.activityStore.signalUserChatCounterSnapshot(
        userId,
        page.context.chats,
        page.context.chatCounters
      );
    }
    return {
      items: this.activitiesSmartList?.convertItems(page.items) ?? [],
      total: page.total,
      nextCursor: page.nextCursor ?? null
    };
  }
}
