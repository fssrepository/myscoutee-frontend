import { RowViewPipe } from '../../../shared/ui/converters/row-view.pipe';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import { I18nPipe } from '@fssrepository/myscoutee-components';
import {
  UiLinkUtils,
  UiDateUtils,
  AppMenuComponent,
  appMenuPaletteFromToneClass,
  type AppMenuItem,
  type AppMenuItemSelectEvent,
  type AppMenuModel,
  type AppMenuPalette,
  type AppMenuTrigger,
  CARD_MENU_ACTIONS,
  InfoCardComponent,
  PopupComponent,
  type PageResult,
  SmartListComponent,
  type InfoCardData,
  type CardMenuActionEvent,
  type CardMenuAction,
  type ListQuery,
  type PopupModel,
  type SmartListConfig,
  type SmartListLoadContext,
  type SmartListItemTemplateContext,
  type SmartListLocalSortKey,
  type SmartListStateChange,
  DialogStore
} from '@fssrepository/myscoutee-components';

import { ActivityInvitePopupStore } from '../../../shared/ui/context/stores/activity/activity-invite-popup.store';
import { untracked } from '@angular/core';
import { ChatShareStore } from '../../../shared/ui/context/stores/chat/chat-share.store';
import { FollowingStore } from '../../../shared/ui/context/stores/activity/following.store';
import { ActivityEventInfoCardMenuConverter } from '../../../shared/ui/converters/event/activity-event-info-card-menu.converter';
import { EventExploreFilterPopupComponent } from '../event-explore-filter-popup/event-explore-filter-popup.component';
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  HostListener,
  OnDestroy,
  TemplateRef,
  ViewChild,
  effect,
  computed,
  signal,
  inject
} from '@angular/core';
import {
  type ActivityMembersSyncState
} from '../../../shared/ui';
import {
  CommonModule
} from '@angular/common';
import {
  MatIconModule
} from '@angular/material/icon';
import {
  from
} from 'rxjs';

import type { EventExploreFilterPreferences, EventExploreFeedFilters } from '../../../shared/core/contracts';
import type { ActivityPendingReason } from '../../../shared/core/common/workspace-constants';
import {
  APP_STATIC_DATA
} from '../../../shared/core/common/app-static-data';
import type * as ContractTypes from '../../../shared/core/contracts';
import {
  ActivityEventDetailDTO
} from '../../../shared/core/contracts/common/activity.interface';
import {
  ActivityUtils
} from '../../../shared/core/base/activity-utils';

import { ActivityMembersBuilder, ActivityMembersService, ActivitiesService, EventsService, GameService, WorkspaceUsersService, type UserDto } from '../../../shared/core';
import {
  ActivitiesPopupStore,
  eventChatHeaderStateFromChat,
  eventChatPopupRequestFromChat
} from '../../../shared/ui/context/stores/activity/activities-popup.store';

import { EventExploreInfoCardConverter } from '../../../shared/ui';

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
import type { ActivityEventDTO, ActivityEventRecord } from '../../../shared/core/contracts/common/activity.interface';
import type { ChatDTO } from '@fssrepository/myscoutee-base/app/shared/core/contracts/chat/chat.interface';
import type { UserMenuCounterDeltasDto } from '../../../shared/core/contracts/accounts/workspace-user.interface';
import type { ActivityMemberOwnerRef } from '../../../shared/core/contracts/common/activity.interface';
import type * as ActivityContracts from '../../../shared/core/contracts/common/activity.interface';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';
import { AppRuntimeStore } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/app/app-runtime.store';
import { ActivityStore } from '../../../shared/ui/context/stores/activity/activity.store';
import { MemberMenuStore } from '../../../shared/ui/context/stores/app/member-menu.store';
import { EventSubeventsPopupStore } from '../../../shared/ui/context/stores/event/event-subevents-popup.store';

type CheckoutDraftEntry = {
  draft: EventCheckoutDraft;
  record: ActivityEventRecord | null;
};

type CheckoutDraftMenuVisual = {
  label: string;
  icon: string;
  palette: AppMenuPalette;
};

type EventExploreMenuContext =
  | { menu: 'following'; record: ActivityEventRecord; followed: boolean }
  | { menu: 'order'; order: ContractTypes.EventExploreOrder }
  | { menu: 'view'; view: ContractTypes.EventExploreView }
  | { menu: 'checkout-draft'; entry: CheckoutDraftEntry }
  | {
      menu: 'info-card';
      record: ActivityEventRecord;
      card: InfoCardData;
      action: CardMenuAction;
    };

@Component({
  selector: 'app-event-explore-popup',
  standalone: true,
  imports: [
    RowViewPipe,
    CommonModule,
    EventExploreFilterPopupComponent,
    MatIconModule,
    AppMenuComponent,
    InfoCardComponent,
    PopupComponent,
    SmartListComponent, I18nPipe
  ],
  templateUrl: './event-explore-popup.component.html',
  styleUrl: './event-explore-popup.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class EventExplorePopupComponent implements OnDestroy {

  private async restoreCheckoutDraft(entry: CheckoutDraftEntry): Promise<void> {
    const { draft } = entry;
    const record = entry.record
      ?? this.visibleEventExploreRecordById(draft.sourceId)
      ?? this.eventsService.peekKnownRecordById(this.activeUserId(), draft.sourceId)
      ?? await this.eventsService.queryKnownRecordById(this.activeUserId(), draft.sourceId);
    if (!record) {
      this.eventCheckoutDraftStore.clear(this.activeUserId(), draft.sourceId);
      this.dialogStore.openInfo('This checkout draft can no longer be restored.', {
        title: 'checkout.basket.unavailable.title',
        confirmTone: 'neutral'
      });
      this.cdr.markForCheck();
      return;
    }
    const pendingReason = this.checkoutDraftPendingReason(draft, record);
    this.openEventExploreCheckout(record, {
      approvalGranted: pendingReason ? false : this.canContinueCheckoutDraft({ draft, record }),
      pendingReason
    });
  }

  private readonly i18n = inject(I18nService);

  protected readonly followingStore = inject(FollowingStore);
  private requestedFollowedOnly = false;

  protected openFollowedMembers(): void {
    this.memberMenuStore.requestActivitiesNavigation({ type: 'members',
      ownerId: this.activeUserId(), followedOrganizers: true, subtitle: 'event.following.members', viewOnly: true });
  }

  private changeOrganizerFollow(record: ActivityEventRecord, followed: boolean): void {
    this.eventExploreSmartList?.closeMenu();
    this.followingStore.confirmChange(record.creatorUserId, record.creatorName, followed,
      () => this.cdr.markForCheck());
  }

  private readonly cdr = inject(ChangeDetectorRef);
  private readonly activityMembersService = inject(ActivityMembersService);
  private readonly activitiesService = inject(ActivitiesService);
  private readonly eventsService = inject(EventsService);
  private readonly gameService = inject(GameService);
  private readonly externalInvites = inject(ActivityInvitePopupStore);
  private readonly usersService = inject(WorkspaceUsersService);
  private readonly profileStore = inject(WorkspaceProfileStore);
  private readonly dialogStore = inject(DialogStore);
  private readonly eventCheckoutDraftStore = inject(EventCheckoutDraftStore);
  private readonly eventCheckoutDialogStore = inject(EventCheckoutDialogStore);
  private readonly userProfileStore = inject(WorkspaceUserProfileStore);
  private readonly runtimeStore = inject(AppRuntimeStore);
  private readonly activityStore = inject(ActivityStore);
  private readonly memberMenuStore = inject(MemberMenuStore);
  private readonly activitiesStore = inject(ActivitiesPopupStore);
  protected readonly eventSubeventsStore = inject(EventSubeventsPopupStore);

  protected readonly eventExploreOrderOptions = APP_STATIC_DATA.eventExploreOrderOptions;
  protected readonly eventExploreViewOptions = APP_STATIC_DATA.activitiesViewOptions.filter(
    (option): option is { key: ContractTypes.EventExploreView; label: string; icon: string } =>
      option.key === 'day' || option.key === 'distance'
  );
  protected readonly topicFilterGroups = APP_STATIC_DATA.interestOptionGroups;

  private users: UserDto[] = [];
  private userByIdMap = new Map<string, UserDto>();

  protected isOpen = false;
  private readonly explanationGuide = inject(ExplanationGuideService);
  private unregisterExplanationContext: (() => void) | null = null;
  private registeredExplanationContextKey: string | null = null;
  protected readonly eventExploreOrder = signal<ContractTypes.EventExploreOrder>('upcoming');
  protected readonly eventExploreView = signal<ContractTypes.EventExploreView>('day');
  protected readonly eventExploreFilters = signal<EventExploreFilterPreferences>({
    friendsOnly: false, openSpotsOnly: false, topic: '', mode: ''
  });
  protected readonly preferencesReady = signal(false);
  private preferencesRequest: Promise<boolean> | null = null;
  protected filterPopup: EventExploreFilterPreferences | null = null;
  protected filterSaving = false;
  protected filterSaveFailed = false;
  private exploreOpenRevision = 0;

  protected readonly filterCount = computed(() => {
    const filters = this.eventExploreFilters();
    return Number(filters.followedOnly === true) + Number(filters.friendsOnly) + Number(filters.openSpotsOnly)
      + Number(!!filters.topic) + Number(!!filters.mode);
  });

  protected openFilters(): void {
    if (!this.preferencesReady()) return;
    this.filterSaveFailed = false;
    this.filterPopup = { ...this.eventExploreFilters() };
  }

  protected async closeFilters(filters: EventExploreFilterPreferences | null): Promise<void> {
    if (this.filterSaving) return;
    if (!filters) { this.filterPopup = null; return; }
    const userId = this.activeUserId();
    this.filterSaving = true;
    this.filterSaveFailed = false;
    this.cdr.markForCheck();
    try {
      await this.usersService.savePageFilterPreferences(userId, 'event-explore', filters);
      if (userId !== this.activeUserId()) return;
      this.applyFilters(filters);
      this.filterPopup = null;
      this.syncEventExploreQuery();
    } catch {
      if (userId === this.activeUserId()) this.filterSaveFailed = true;
    } finally {
      this.filterSaving = false;
      this.cdr.markForCheck();
    }
  }

  private applyFilters(filters: EventExploreFilterPreferences): void {
    this.eventExploreFilters.set({ ...filters });
    this.syncExplanationContext();
  }

  private syncExplanationContext(): void {
    const contextKey = this.isOpen
      ? (this.eventExploreFilters().followedOnly ? 'events.followed' : 'event.explore')
      : null;
    if (contextKey === this.registeredExplanationContextKey) return;
    this.unregisterExplanationContext?.();
    this.unregisterExplanationContext = contextKey
      ? this.explanationGuide.registerContext(contextKey)
      : null;
    this.registeredExplanationContextKey = contextKey;
  }

  ngOnDestroy(): void {
    this.unregisterExplanationContext?.();
    this.unregisterExplanationContext = null;
    this.registeredExplanationContextKey = null;
  }

  protected eventExploreHeaderProgress = 0;
  protected eventExploreHeaderProgressLoading = false;
  protected eventExploreHeaderLoadingProgress = 0;
  protected eventExploreHeaderLoadingOverdue = false;
  protected eventExploreStickyLabel = 'No items';

  protected selectedMembers: ActivityContracts.ActivityMemberDTO[] = [];
  protected selectedMembersTitle = '';
  protected selectedMembersPendingOnly = false;
  protected selectedMembersRecord: ActivityEventRecord | null = null;

  private readonly activeUserId = signal(this.userProfileStore.activeUserId().trim());
  private eventEditorPrewarmStarted = false;
  private readonly leavingEventExploreRecordIds = signal<ReadonlySet<string>>(new Set());
  private readonly eventExploreExitAnimationMs = 180;
  private lastAppliedActivityMembersUpdatedMs = 0;
  private lastAppliedActivityRuntimeUpdatedMs = 0;
  private lastPendingCheckoutDraftSourceIds = new Set<string>();
  private readonly locallyTrackedMembershipSourceIds = new Set<string>();
  private readonly checkoutDraftClearSaveSourceIds = new Set<string>();
  private readonly checkoutDraftReleaseSourceIds = signal<ReadonlySet<string>>(new Set());

  protected eventExploreSmartListQuery: Partial<ListQuery<EventExploreFeedFilters>> = {};

  @ViewChild('eventExploreSmartList')
  private eventExploreSmartList?: SmartListComponent<ActivityEventRecord, EventExploreFeedFilters>;

  protected eventExploreItemTemplateRef?: TemplateRef<SmartListItemTemplateContext<ActivityEventRecord, EventExploreFeedFilters>>;

  @ViewChild('eventExploreItemTemplate', { read: TemplateRef })
  protected set eventExploreItemTemplate(value: TemplateRef<SmartListItemTemplateContext<ActivityEventRecord, EventExploreFeedFilters>> | undefined) {
    this.eventExploreItemTemplateRef = value;
    this.cdr.markForCheck();
  }

  protected readonly eventExploreLoadPage = (query: ListQuery<EventExploreFeedFilters>, context?: SmartListLoadContext) =>
    from(this.loadEventExplorePage(query, context?.signal));

  private readonly eventExploreCompactMenuModel: AppMenuModel<string, EventExploreMenuContext> = {
    density: 'compact'
  };

  private readonly eventExploreSortKeys = new Map<string, readonly number[]>();

  protected readonly eventExploreSmartListConfig: SmartListConfig<ActivityEventRecord, EventExploreFeedFilters> = {
    pageSize: 10,
    initialPageSize: 20,
    defaultView: 'list',
    emptyLabel: 'event.explore.empty.title',
    emptyDescription: 'event.explore.empty.description',
    headerProgress: {
      enabled: true,
      state: () => this.runtimeStore.isDataSourceAvailable() ? 'active' : 'inactive'
    },
    listLayout: 'card-grid',
    desktopColumns: 3,
    snapMode: 'mandatory',
    scrollPaddingTop: '2.6rem',
    pollIntervalMs: () => this.isOpen && this.preferencesReady() && !this.dialogStore.dialog()
      ? this.activitiesService.explorePollIntervalMs()
      : 0,
    cacheable: true,
    containerClass: {
      'experience-card-list': true,
      'assets-card-list': true
    },
    stickyHeaderClass: 'event-explore-sticky-header',
    trackBy: (_index, record) => `${record.type}:${record.id}`,
    sortable: {
      sortKey: record => this.eventExploreRecordLocalSortKey(record)
    },
    groupBy: (record, query) => this.buildEventExploreGroupLabel(record, query.filters?.view ?? this.eventExploreView())
  };

  protected readonly chatShare = inject(ChatShareStore);

  constructor() {
    effect(() => {
      const completed = this.chatShare.completed();
      if (completed?.kind === 'event' && completed.id === this.chatShare.session()?.id) {
        untracked(() => this.closeEventExplore());
      }
    });
    effect(() => {
      const followedIds = this.followingStore.state().organizerIds;
      if (!this.isOpen || !this.eventExploreFilters().followedOnly || !this.eventExploreSmartList) return;
      const removed = this.eventExploreSmartList.itemsSnapshot().filter(item => !followedIds.includes(item.creatorUserId));
      if (removed.length) this.eventExploreSmartList.removeVisibleItems(
        item => !followedIds.includes(item.creatorUserId), { totalDelta: -removed.length });
    });
    this.refreshUsersDirectory();

    effect(() => {
      const request = this.memberMenuStore.activitiesNavigationRequest();
      if (!request || (request.type !== 'eventExplore' && request.type !== 'eventCheckoutDraft')) {
        return;
      }
      this.memberMenuStore.clearActivitiesNavigationRequest();
      if (request.type === 'eventCheckoutDraft') {
        void this.continueCheckoutDraftBySourceId(request.sourceId);
        return;
      }
      this.requestedFollowedOnly = request.followedOnly === true;
      if (this.requestedFollowedOnly) {
        this.applyFilters({ ...this.eventExploreFilters(), followedOnly: true });
        this.eventExploreOrder.set('upcoming');
      }
      this.openEventExplore();
    });

    effect(() => {
      const nextActiveUserId = this.userProfileStore.activeUserId().trim();
      if (nextActiveUserId === this.activeUserId()) {
        return;
      }
      this.activeUserId.set(nextActiveUserId);
      this.exploreOpenRevision++;
      this.isOpen = false;
      this.syncExplanationContext();
      this.filterPopup = null;
      this.preferencesRequest = null;
      this.preferencesReady.set(false);
      this.applyFilters({ friendsOnly: false, openSpotsOnly: false, topic: '', mode: '' });
      this.locallyTrackedMembershipSourceIds.clear();
      this.syncEventExploreQuery();
      if (this.isOpen) {
        this.reloadEventExploreSmartList();
      }
      this.cdr.markForCheck();
    });

    effect(() => {
      const sync = this.activityStore.activityMembersSync();
      if (!sync || sync.updatedMs <= this.lastAppliedActivityMembersUpdatedMs) {
        return;
      }
      this.lastAppliedActivityMembersUpdatedMs = sync.updatedMs;
      this.applyActivityMembersSyncState(sync);
    });

    effect(() => {
      const sync = this.activityStore.activityEventRuntimeSync();
      if (!sync || sync.updatedMs <= this.lastAppliedActivityRuntimeUpdatedMs) {
        return;
      }
      this.lastAppliedActivityRuntimeUpdatedMs = sync.updatedMs;
      if (this.isOpen) {
        this.eventExploreSmartList?.patchVisibleItem(
          record => record.id === sync.eventId,
          record => ({
            ...record,
            activity: Math.max(
              0,
              Math.trunc(Number(record.activity) || 0) + Math.trunc(Number(sync.activityDelta) || 0)
            )
          })
        );
        this.cdr.markForCheck();
      }
    });

    effect(() => {
      const sync = this.activitiesStore.activityEventSave();
      if (!sync) {
        return;
      }
      this.applyActivityEventSave(sync);
    });

    effect(() => {
      const request = this.eventSubeventsStore.eventSubeventsListPopup();
      if (!request || request.host !== 'eventExplore' || !this.isOpen) {
        return;
      }
      void this.eventSubeventsStore.ensureEventSubeventsListPopupLoaded();
    });

  }

  @HostListener('window:keydown.escape', ['$event'])
  protected onEscapePressed(event: Event): void {
    const keyboardEvent = event as KeyboardEvent;
    if (!this.isOpen || keyboardEvent.defaultPrevented) {
      return;
    }
    if (this.filterPopup || (this.chatShare.active('event') && this.chatShare.busy())) return;
    this.chatShare.close('event');
    keyboardEvent.preventDefault();
    keyboardEvent.stopPropagation();
    if (this.selectedMembersRecord) {
      this.closeMembersPopup();
      return;
    }
    this.closeEventExplore();
  }

  protected onEventExploreSmartListStateChange(state: SmartListStateChange<ActivityEventRecord, EventExploreFeedFilters>): void {
    this.visibleRecords.set(state.items);
    this.eventExploreHeaderProgress = state.progress;
    this.eventExploreHeaderProgressLoading = state.loading;
    this.eventExploreHeaderLoadingProgress = state.loadingProgress;
    this.eventExploreHeaderLoadingOverdue = state.loadingOverdue;
    this.eventExploreStickyLabel = state.stickyLabel || 'No items';
    this.cdr.markForCheck();
  }

  protected readonly popupModel = computed(() => {
    this.i18n.revision();
    return this.eventExplorePopupModel();
  });

  private eventExplorePopupModel(): PopupModel<EventExploreMenuContext> {
    return {
      title: this.eventExploreHeaderTitle(),
      ariaLabel: this.eventExploreHeaderTitle(),
      closeAriaLabel: 'event.explore.close.aria',
      size: 'wide',
      height: 'full',
      headerTone: 'accent',
      bodyLayout: 'fill',
      headerControls: [
        {
          id: 'event-explore-filters', icon: 'filter_alt', label: 'event.explore.filters',
          ariaLabel: 'event.explore.filters', palette: 'filter', compactOnMobile: true,
          disabled: !this.preferencesReady(),
          counter: this.filterCount() > 0 ? { value: this.filterCount(), max: 99 } : null
        },
        {
          kind: 'menu',
          id: 'event-explore-order',
          menuKind: 'select',
          model: this.eventExploreCompactMenuModel,
          trigger: this.eventExploreOrderMenuTrigger(),
          items: this.eventExploreOrderMenuItems()
        },
        {
          kind: 'menu',
          id: 'event-explore-view',
          menuKind: 'select',
          model: this.eventExploreCompactMenuModel,
          trigger: this.eventExploreViewMenuTrigger(),
          items: this.eventExploreViewMenuItems()
        },
        ...this.chatShare.controls<EventExploreMenuContext>('event')
      ],
      onAction: event => { if (event.action.id === 'event-explore-filters') this.openFilters(); },
      onClose: () => this.closeEventExplore(),
      onMenuSelect: event => this.onEventExploreMenuSelect(event.itemSelect)
    };
  }

  protected readonly eventExplorePopupZIndex = computed<number>(() => {
    const share = this.chatShare.session();
    return Math.max(2400, share?.kind === 'event' ? share.parentZIndex + 100 : 0);
  });

  protected closeEventExplore(): void {
    if (this.filterPopup) return;
    this.exploreOpenRevision++;
    this.isOpen = false;
    this.syncExplanationContext();
    this.closeEventExploreSubeventsPopup();
    this.closeMembersPopup();
    this.resetHeaderState();
    this.cdr.markForCheck();
  }

  protected selectEventExploreOrder(order: ContractTypes.EventExploreOrder, event?: Event): void {
    event?.stopPropagation();
    if (this.eventExploreOrder() === order) {
      this.cdr.markForCheck();
      return;
    }
    this.eventExploreOrder.set(order);
    this.syncEventExploreQuery();
    this.reloadEventExploreSmartList();
  }

  protected selectEventExploreView(view: ContractTypes.EventExploreView, event?: Event): void {
    event?.stopPropagation();
    if (this.eventExploreView() === view) {
      this.cdr.markForCheck();
      return;
    }
    this.eventExploreView.set(view);
    this.syncEventExploreQuery();
    this.reloadEventExploreSmartList();
  }

  protected eventExploreOrderMenuTrigger(): AppMenuTrigger {
    return {
      label: this.eventExploreOrderLabel(),
      icon: this.eventExploreOrderIcon(),
      ariaLabel: 'event.explore.order.aria',
      collapsible: true,
      palette: this.eventExploreOrderPalette(this.eventExploreOrder()),
      layout: 'pill'
    };
  }

  protected eventExploreOrderMenuItems(): readonly AppMenuItem<string, EventExploreMenuContext>[] {
    return this.eventExploreOrderOptions.map(option => ({
      id: `order-${option.key}`,
      label: option.label,
      icon: option.icon,
      kind: 'radio',
      active: option.key === this.eventExploreOrder(),
      checked: option.key === this.eventExploreOrder(),
      palette: this.eventExploreOrderPalette(option.key),
      surface: 'tinted',
      context: { menu: 'order', order: option.key }
    }));
  }

  protected eventExploreViewMenuTrigger(): AppMenuTrigger {
    return {
      label: this.eventExploreCurrentViewLabel(),
      icon: this.eventExploreCurrentViewIcon(),
      ariaLabel: 'event.explore.view.aria',
      collapsible: true,
      palette: this.eventExploreViewPalette(this.eventExploreView()),
      layout: 'pill'
    };
  }

  protected eventExploreViewMenuItems(): readonly AppMenuItem<string, EventExploreMenuContext>[] {
    return this.eventExploreViewOptions.map(option => ({
      id: `view-${option.key}`,
      label: option.label,
      icon: option.icon,
      kind: 'radio',
      active: option.key === this.eventExploreView(),
      checked: option.key === this.eventExploreView(),
      palette: this.eventExploreViewPalette(option.key),
      surface: 'tinted',
      context: { menu: 'view', view: option.key }
    }));
  }

  protected onEventExploreMenuSelect(event: AppMenuItemSelectEvent<string, unknown>): void {
    if (this.chatShare.handleMenu(event)) return;
    const context = event.context as EventExploreMenuContext | undefined;
    if (!context) {
      return;
    }
    if (context.menu === 'following') {
      void this.changeOrganizerFollow(context.record, context.followed);
      return;
    }
    if (context.menu === 'info-card') {
      this.onEventExploreCardMenuAction(context.record, {
        id: context.card.id,
        actionId: context.action.id,
        action: context.action,
        card: context.card
      });
      return;
    }
    if (context.menu === 'order') {
      this.selectEventExploreOrder(context.order, event.sourceEvent);
      return;
    }
    if (context.menu === 'view') {
      this.selectEventExploreView(context.view, event.sourceEvent);
      return;
    }
    if (context.menu === 'checkout-draft') {
      if (event.action === 'remove') {
        this.requestClearCheckoutDraft(context.entry.draft, event.sourceEvent);
        return;
      }
      void this.openCheckoutDraftForm(context.entry, event.sourceEvent);
      return;
    }
  }

  protected readonly exploreRow = (record: ActivityEventRecord, groupLabel: string | null) => {
    this.i18n.revision();
    const card = this.eventExploreInfoCard(record, groupLabel);
    const menuIds = this.infoCardMenuItems(record, card, card.menuActions ?? []).map(item => item.id).join('\n');
    return { card, menuIds };
  };

  protected infoCardMenuItems(
    record: ActivityEventRecord,
    card: InfoCardData,
    actionIds: readonly string[]
  ): readonly AppMenuItem<string, EventExploreMenuContext>[] {
    const followed = this.followingStore.state().organizerIds.includes(record.creatorUserId);
    const followingAction: AppMenuItem<string, EventExploreMenuContext> = {
      id: 'follow-organizer', label: followed ? 'event.following.unfollow' : 'event.following.follow',
      icon: followed ? 'remove_circle_outline' : 'rss_feed', palette: 'cyan', surface: 'tinted',
      context: { menu: 'following', record, followed: !followed }
    };
    return [followingAction, ...actionIds.flatMap<AppMenuItem<string, EventExploreMenuContext>>(actionId => {
      const config = CARD_MENU_ACTIONS[actionId];
      if (!config) {
        return [];
      }
      const action: CardMenuAction = {
        id: actionId,
        ...config
      };
      return [{
        id: actionId,
        label: config.label,
        icon: config.icon,
        palette: ActivityEventInfoCardMenuConverter.actionPalette(actionId, config.tone),
        surface: 'tinted',
        context: {
          menu: 'info-card',
          record,
          card,
          action
        }
      }];
    })];
  }

  protected eventExploreOrderLabel(order: ContractTypes.EventExploreOrder = this.eventExploreOrder()): string {
    return this.eventExploreOrderOptions.find(option => option.key === order)?.label ?? this.i18n.translate('upcoming');
  }

  protected eventExploreOrderIcon(order: ContractTypes.EventExploreOrder = this.eventExploreOrder()): string {
    return this.eventExploreOrderOptions.find(option => option.key === order)?.icon ?? 'event_upcoming';
  }

  protected eventExploreCurrentViewLabel(view: ContractTypes.EventExploreView = this.eventExploreView()): string {
    return this.eventExploreViewOptions.find(option => option.key === view)?.label ?? this.i18n.translate('day');
  }

  protected eventExploreCurrentViewIcon(view: ContractTypes.EventExploreView = this.eventExploreView()): string {
    return this.eventExploreViewOptions.find(option => option.key === view)?.icon ?? 'today';
  }

  private eventExploreOrderPalette(order: ContractTypes.EventExploreOrder): AppMenuPalette {
    switch (order) {
      case 'upcoming':
        return 'blue';
      case 'past-events':
        return 'slate';
      case 'nearby':
        return 'green';
      case 'top-rated':
        return 'gold';
      default:
        return 'violet';
    }
  }

  private eventExploreViewPalette(view: ContractTypes.EventExploreView): AppMenuPalette {
    return view === 'distance' ? 'teal' : 'blue';
  }

  private eventExploreTopicPalette(topic: string): AppMenuPalette {
    const normalizedTopic = this.normalizeTopic(topic);
    if (!normalizedTopic) {
      return 'neutral';
    }
    const group = this.topicFilterGroups.find(item =>
      item.options.some(option => this.normalizeTopic(option) === normalizedTopic)
    );
    return appMenuPaletteFromToneClass(group?.toneClass);
  }

  protected eventExploreHeaderTitle(): string {
    return this.i18n.translate('event.explore');
  }

  protected openEventExploreMembers(
    record: ActivityEventRecord,
    event?: { stopPropagation?: () => void; preventDefault?: () => void }
  ): void {
    this.stopDomEvent(event);
    if (!this.canPreviewEventExploreMembers(record)) {
      return;
    }
    this.memberMenuStore.requestActivitiesNavigation({
      type: 'members',
      ownerId: record.id,
      ownerType: 'event',
      subtitle: record.title,
      canManage: false,
      viewOnly: true
    });
    this.cdr.markForCheck();
  }

  protected closeMembersPopup(): void {
    this.selectedMembersRecord = null;
    this.selectedMembers = [];
    this.selectedMembersTitle = '';
    this.selectedMembersPendingOnly = false;
  }

  protected activityMembersPendingCount(): number {
    return this.selectedMembers.filter(member => member.status === 'pending').length;
  }

  protected activityMembersHeaderSummary(): string {
    const pendingCount = this.activityMembersPendingCount();
    const acceptedCount = this.selectedMembers.length - pendingCount;
    if (pendingCount <= 0) {
      return `${acceptedCount} members`;
    }
    return `${acceptedCount} members · ${pendingCount} pending`;
  }

  protected get activityMembersOrdered(): ActivityContracts.ActivityMemberDTO[] {
    if (!this.selectedMembersPendingOnly) {
      return [...this.selectedMembers];
    }
    return this.selectedMembers
      .filter(member => member.status === 'pending');
  }

  protected handleMembersTogglePendingOnly(): void {
    this.selectedMembersPendingOnly = !this.selectedMembersPendingOnly;
  }

  protected runEventExploreViewAction(
    record: ActivityEventRecord,
    event?: { stopPropagation?: () => void; preventDefault?: () => void }
  ): void {
    this.stopDomEvent(event);
    this.eventSubeventsStore.openEventSubeventsListPopup({
      eventId: record.id,
      host: 'eventExplore',
      target: record.type === 'hosting' ? 'hosting' : 'events',
      title: record.title,
      timeframe: record.slotsEnabled && record.nextSlot ? record.nextSlot.timeframe : record.timeframe,
      startAtIso: record.startAtIso,
      endAtIso: record.endAtIso,
      mode: record.mode ?? null,
      acceptedMembers: record.acceptedMembers,
      pendingMembers: record.pendingMembers,
      capacityTotal: record.capacityTotal,
      resourceOwnerUserId: record.creatorUserId,
      editorAction: 'view'
    });
    this.cdr.markForCheck();
  }

  private closeEventExploreSubeventsPopup(): void {
    if (this.eventSubeventsStore.eventSubeventsListPopup()?.host !== 'eventExplore') {
      return;
    }
    this.eventSubeventsStore.closeEventSubeventsListPopup();
  }

  protected runEventExploreJoinAction(
    record: ActivityEventRecord,
    event?: { stopPropagation?: () => void; preventDefault?: () => void }
  ): void {
    this.stopDomEvent(event);
    const activeUserId = this.activeUserId().trim();
    if (!activeUserId) {
      return;
    }
    if (record.creatorUserId === activeUserId) {
      this.dialogStore.openInfo(`You already host ${record.title}.`, {
        title: 'event.join.hosting.title',
        confirmTone: 'neutral'
      });
      return;
    }
    const existingDraft = this.trackableCheckoutDraft(record.id, activeUserId);
    if (existingDraft) {
      void this.openCheckoutDraftForm({ draft: existingDraft, record }, event);
      return;
    }
    if (this.hasTrackedMembership(record, activeUserId)) {
      const membershipStatus = this.eventExploreMembershipStatus(record, activeUserId);
      this.openEventExploreCheckout(record, {
        approvalGranted: membershipStatus === 'accepted',
        pendingReason: membershipStatus === 'accepted'
          ? null
          : this.eventExploreCheckoutPendingReason(record)
      });
      return;
    }
    if (this.shouldUseCheckoutFlow(record)) {
      this.openEventExploreCheckout(record);
      return;
    }
    this.dialogStore.open({
      title: this.eventExploreJoinDialogTitle(record),
      message: record.title,
      cancelLabel: 'cancel',
      confirmLabel: this.eventExploreJoinConfirmLabel(record),
      busyConfirmLabel: this.eventExploreJoinBusyLabel(record),
      confirmTone: 'accent',
      failureMessage: this.eventExploreJoinFailureMessage(record),
      onConfirm: () => this.submitEventExploreJoinRequest(record)
    });
  }

  protected openHostProfile(
    record: ActivityEventRecord,
    event?: { stopPropagation?: () => void; preventDefault?: () => void }
  ): void {
    this.stopDomEvent(event);
    this.profileStore.openProfileView({ userId: record.creatorUserId, label: record.creatorName });
  }

  protected canPreviewEventExploreMembers(record: ActivityEventRecord): boolean {
    return record.blindMode === 'Open Event';
  }

  protected onEventExploreCardMenuAction(record: ActivityEventRecord, action: CardMenuActionEvent<InfoCardData>): void {
    if (action.actionId === 'externalInfo') {
      UiLinkUtils.openExternalUrl(UiLinkUtils.normalizeHttpUrl(record.sourceLink));
      return;
    }
    if (action.actionId === 'view') {
      this.runEventExploreViewAction(record);
      return;
    }
    if (action.actionId === 'continueBooking' || action.actionId === 'continueBookingPending') {
      const activeUserId = this.activeUserId().trim();
      const draft = activeUserId ? this.trackableCheckoutDraft(record.id, activeUserId) : null;
      if (draft) {
        void this.openCheckoutDraftForm({ draft, record });
        return;
      }
      this.openEventExploreCheckout(record, {
        approvalGranted: false,
        pendingReason: this.eventExploreCheckoutPendingReason(record)
      });
      return;
    }
    if (action.actionId === 'addWatchlist' || action.actionId === 'removeWatchlist') {
      void this.setEventExploreWatchState(record, action.actionId === 'addWatchlist');
      return;
    }
    if (this.isEventExploreJoinMenuAction(action.actionId)) {
      this.runEventExploreJoinAction(record);
      return;
    }
    if (action.actionId === 'askOrganizer') {
      this.runEventExploreServiceChatAction(record);
      return;
    }
    if (action.actionId === 'notifyParticipants') {
      this.runEventExploreServiceChatAction(record);
      return;
    }
    if (action.actionId === 'shareEvent') {
      this.runEventExploreShareAction(record);
      return;
    }
    if (action.actionId === 'reportOrganizer') {
      this.runEventExploreReportAction(record);
    }
  }

  private async setEventExploreWatchState(record: ActivityEventRecord, watched: boolean): Promise<void> {
    const activeUserId = this.activeUserId().trim();
    if (!activeUserId || !record.id.trim()) {
      return;
    }
    const result = watched
      ? await this.eventsService.watchEvent(activeUserId, record.id)
      : await this.eventsService.unwatchEvent(activeUserId, record.id);
    if (!result) {
      return;
    }
    const nextRecord = { ...record, watched: result.watched };
    this.restoreVisibleEventExploreRecord(nextRecord);
    this.activitiesStore.emitActivityEventSaveResult({
      ...this.buildActivityEventDetailDTO(nextRecord, this.buildMemberEntries(nextRecord)),
      userId: activeUserId,
      adminIds: [...(nextRecord.adminIds ?? [])],
      currentUserMembershipStatus: nextRecord.currentUserMembershipStatus,
      watched: result.watched
    });
    this.activityStore.signalUserEventCounterSnapshot(activeUserId, result.eventCounters);
    this.cdr.markForCheck();
  }

  private readonly visibleRecords = signal<readonly ActivityEventRecord[]>([]);
  protected readonly checkoutDraftEntries = computed<CheckoutDraftEntry[]>(() => {
    const activeUserId = this.activeUserId().trim();
    const drafts = this.eventCheckoutDraftStore.listByUser(activeUserId);
    if (!drafts.length) return [];
    const visible = new Map(this.visibleRecords().map(record => [record.id, record]));
    return drafts.sort((left, right) => right.updatedAtMs - left.updatedAtMs)
      .map(draft => ({
        draft,
        record: visible.get(draft.sourceId) ?? this.eventsService.peekKnownRecordById(activeUserId, draft.sourceId)
      }));
  });

  protected canContinueCheckoutDraft(entry: CheckoutDraftEntry): boolean {
    if (this.isCheckoutDraftClearing(entry.draft.sourceId)) {
      return false;
    }
    if (this.resolveCheckoutDraftMembershipStatus(entry.draft.sourceId, entry.record) === 'accepted') {
      return true;
    }
    if (entry.draft.checkoutState === 'approved') {
      return true;
    }
    if (entry.draft.pendingReason === 'waitlist' || entry.draft.checkoutState === 'waiting') {
      return false;
    }
    if (Boolean(entry.draft.checkoutSessionId?.trim())) {
      return true;
    }
    if (!this.requiresApprovalBeforePayment(entry.record, entry.draft)) {
      return true;
    }
    return this.resolveCheckoutDraftMembershipStatus(entry.draft.sourceId, entry.record) === 'accepted';
  }

  protected readonly checkoutDraftMenuTrigger = computed<AppMenuTrigger>(() => {
    this.i18n.revision();
    const entries = this.checkoutDraftEntries();
    const count = entries.length;
    const changedCount = entries.filter(entry => entry.draft.basketChanged === true).length;
    return {
      icon: 'shopping_basket',
      closeIcon: 'close',
      ariaLabel: changedCount > 0
        ? (changedCount === 1 ? 'Open basket with 1 changed item' : `Open basket with ${changedCount} changed items`)
        : (count === 1 ? 'Open basket with 1 item' : `Open basket with ${count} items`),
      counter: changedCount > 0 ? changedCount : count,
      hideLabel: true,
      layout: 'icon',
      palette: changedCount > 0 ? 'orange' : 'green'
    };
  });

  protected readonly checkoutDraftMenuItems = computed<readonly AppMenuItem<string, EventExploreMenuContext>[]>(() => {
    this.i18n.revision();
    return this.checkoutDraftEntries().map(entry => {
      const clearing = this.isCheckoutDraftClearing(entry.draft.sourceId);
      const itemCount = this.checkoutDraftBasketItemCount(entry.draft);
      return {
        id: `checkout-draft-${entry.draft.sourceId}`,
        label: entry.draft.eventTitle,
        description: [
          this.checkoutDraftTimeframeLabel(entry),
          `${itemCount} elem · ${entry.draft.currency} ${entry.draft.totalAmount.toFixed(2)}`
        ].join('\n'),
        detail: clearing ? 'Releasing...' : this.checkoutDraftMenuStatusLabel(entry),
        icon: this.checkoutDraftMenuIcon(entry),
        kind: 'action',
        palette: this.checkoutDraftMenuPalette(entry),
        headerBadge: entry.draft.basketChanged === true ? 'Update' : null,
        surface: 'tinted',
        layout: 'pill',
        disabled: clearing,
        removable: true,
        removeIcon: 'close',
        removeAriaLabel: `Clear ${entry.draft.eventTitle}`,
        context: { menu: 'checkout-draft', entry }
      };
    });
  });

  private checkoutDraftTimeframeLabel(entry: CheckoutDraftEntry): string {
    return UiDateUtils.normalizeDateTimeRangeText(
      entry.draft.eventTimeframe || entry.record?.timeframe,
      'Pending checkout'
    );
  }

  private checkoutDraftBasketItemCount(draft: EventCheckoutDraft): number {
    const activeItems = (draft.basketItems ?? [])
      .filter(item => item.resultState !== 'deleted' && item.resultState !== 'succeeded');
    const primaryItems = activeItems.filter(item => item.kind !== 'sub_event');
    if (primaryItems.length === 0) {
      return activeItems.length > 0 ? 1 : Math.max(0, draft.lineItems.length);
    }
    const groupKeys = new Set(primaryItems.map(item => this.checkoutDraftBasketItemGroupKey(item)));
    return Math.max(1, groupKeys.size);
  }

  private checkoutDraftBasketItemGroupKey(item: ActivityContracts.EventCheckoutBasketItem): string {
    const slotSourceId = item.slotSourceId?.trim() ?? '';
    if (slotSourceId) {
      return slotSourceId;
    }
    return item.id?.trim() || item.label?.trim() || 'checkout-item';
  }

  protected isCheckoutDraftClearing(sourceId: string): boolean {
    return this.checkoutDraftReleaseSourceIds().has(sourceId.trim());
  }

  private checkoutDraftMenuStatusLabel(entry: CheckoutDraftEntry): string {
    return this.checkoutDraftMenuVisual(entry).label;
  }

  private checkoutDraftMenuIcon(entry: CheckoutDraftEntry): string {
    return this.checkoutDraftMenuVisual(entry).icon;
  }

  private checkoutDraftMenuPalette(entry: CheckoutDraftEntry): AppMenuPalette {
    return this.checkoutDraftMenuVisual(entry).palette;
  }

  private checkoutDraftMenuVisual(entry: CheckoutDraftEntry): CheckoutDraftMenuVisual {
    if (this.isCheckoutDraftClearing(entry.draft.sourceId)) {
      return {
        label: 'event.checkout.releasing',
        icon: 'hourglass_empty',
        palette: 'warning'
      };
    }

    const resultState = this.checkoutDraftResultState(entry.draft);
    if (resultState === 'failed') {
      return {
        label: 'Sikertelen',
        icon: 'error',
        palette: 'danger'
      };
    }

    if (entry.draft.checkoutState === 'cancelled') {
      return {
        label: 'Lemondva',
        icon: 'block',
        palette: 'neutral'
      };
    }

    if (entry.draft.checkoutState === 'rejected') {
      return {
        label: 'rejected',
        icon: 'block',
        palette: 'danger'
      };
    }

    if (entry.draft.basketChanged === true) {
      return {
        label: 'event.checkout.update.required',
        icon: 'edit_note',
        palette: 'orange'
      };
    }

    if ((entry.draft.checkoutState === 'approval-pending' || entry.draft.checkoutState === 'waiting')
      && this.resolveCheckoutDraftMembershipStatus(entry.draft.sourceId, entry.record) === 'accepted') {
      return Math.max(0, Number(entry.draft.totalAmount) || 0) > 0
        ? { label: 'event.checkout.ready.for.payment', icon: 'payments', palette: 'green' }
        : { label: 'approved', icon: 'verified', palette: 'success' };
    }

    if (entry.draft.pendingReason === 'waitlist' || entry.draft.checkoutState === 'waiting') {
      return {
        label: 'waiting.list',
        icon: 'hourglass_empty',
        palette: 'amber'
      };
    }

    if (entry.draft.pendingReason === 'approval' || entry.draft.checkoutState === 'approval-pending') {
      return {
        label: 'event.editor.checkout.waiting.approval',
        icon: 'pending_actions',
        palette: 'orange'
      };
    }

    if (entry.draft.checkoutState === 'confirmed') {
      return Math.max(0, Number(entry.draft.totalAmount) || 0) > 0
        ? {
            label: 'event.checkout.ready.for.payment',
            icon: 'payments',
            palette: 'green'
          }
        : {
            label: 'confirmed',
            icon: 'event_available',
            palette: 'green'
          };
    }

    if (entry.draft.checkoutState === 'approved') {
      return Math.max(0, Number(entry.draft.totalAmount) || 0) > 0
        ? {
            label: 'event.checkout.ready.for.payment',
            icon: 'payments',
            palette: 'green'
          }
        : {
            label: 'approved',
            icon: 'verified',
            palette: 'success'
          };
    }

    if (entry.draft.checkoutState === 'pay') {
      return {
        label: 'event.checkout.payment.in.progress',
        icon: 'payments',
        palette: 'green'
      };
    }

    if (this.canContinueCheckoutDraft(entry)) {
      return {
        label: 'event.checkout.can.continue',
        icon: 'event_available',
        palette: 'teal'
      };
    }

    return {
      label: 'Piszkozat',
      icon: 'shopping_basket',
      palette: 'blue'
    };
  }

  private checkoutDraftResultState(draft: EventCheckoutDraft): ActivityContracts.EventCheckoutResultState {
    const resultStates = (draft.basketItems ?? []).map(item => item.resultState ?? 'pending');
    if (resultStates.some(resultState => resultState === 'failed')) {
      return 'failed';
    }
    if (resultStates.length > 0 && resultStates.every(resultState => resultState === 'deleted')) {
      return 'deleted';
    }
    if (resultStates.length > 0 && resultStates.every(resultState => resultState === 'deleted' || resultState === 'succeeded')) {
      return 'succeeded';
    }
    return 'pending';
  }

  protected async continueCheckoutDraft(entry: CheckoutDraftEntry, event?: {
    stopPropagation?: () => void;
    preventDefault?: () => void;
  }): Promise<void> {
    this.stopDomEvent(event);
    if (!this.canContinueCheckoutDraft(entry)) {
      return;
    }
    return this.restoreCheckoutDraft(entry);
  }

  protected async openCheckoutDraftForm(entry: CheckoutDraftEntry, event?: {
    stopPropagation?: () => void;
    preventDefault?: () => void;
  }): Promise<void> {
    this.stopDomEvent(event);
    if (this.isCheckoutDraftClearing(entry.draft.sourceId)) {
      return;
    }
    return this.restoreCheckoutDraft(entry);
  }

  private async continueCheckoutDraftBySourceId(sourceId: string): Promise<void> {
    const normalizedSourceId = sourceId.trim();
    if (!normalizedSourceId) {
      return;
    }
    const activeUserId = this.activeUserId().trim() || this.userProfileStore.activeUserId().trim() || this.userProfileStore.getActiveUserId().trim();
    if (!activeUserId) {
      return;
    }
    this.activeUserId.set(activeUserId);
    const draft = this.eventCheckoutDraftStore.read(activeUserId, normalizedSourceId);
    if (!draft) {
      return;
    }
    const entry: CheckoutDraftEntry = {
      draft,
      record: this.visibleEventExploreRecordById(normalizedSourceId)
        ?? this.eventsService.peekKnownRecordById(activeUserId, normalizedSourceId)
        ?? await this.eventsService.queryKnownRecordById(activeUserId, normalizedSourceId)
    };
    await this.continueCheckoutDraft(entry);
  }

  protected async viewCheckoutDraftEvent(
    entry: CheckoutDraftEntry,
    event?: { stopPropagation?: () => void; preventDefault?: () => void }
  ): Promise<void> {
    this.stopDomEvent(event);
    if (this.isCheckoutDraftClearing(entry.draft.sourceId)) {
      return;
    }
    const sourceId = entry.draft.sourceId.trim();
    const record = entry.record
      ?? this.eventsService.peekKnownRecordById(this.activeUserId(), sourceId)
      ?? await this.eventsService.queryKnownRecordById(this.activeUserId(), sourceId);
    if (!record) {
      this.dialogStore.openInfo('This event can no longer be opened.', {
        title: 'event.unavailable.title',
        confirmTone: 'neutral'
      });
      this.cdr.markForCheck();
      return;
    }
    this.runEventExploreViewAction(record);
  }

  protected async clearCheckoutDraft(
    draft: EventCheckoutDraft,
    event?: { stopPropagation?: () => void; preventDefault?: () => void }
  ): Promise<void> {
    this.stopDomEvent(event);
    const activeUserId = this.activeUserId().trim();
    const sourceId = draft.sourceId.trim();
    if (!activeUserId || !sourceId) {
      this.eventCheckoutDraftStore.clear(activeUserId, sourceId);
      this.cdr.markForCheck();
      return;
    }
    if (this.checkoutDraftReleaseSourceIds().has(sourceId)) {
      return;
    }

    this.checkoutDraftReleaseSourceIds.update(ids => new Set(ids).add(sourceId));
    this.cdr.markForCheck();
    try {
      const slotSourceId = draft.basketItems
        .map(item => item.slotSourceId?.trim() ?? '')
        .find(Boolean) ?? null;
      const leaveResult = await this.eventsService.leaveEvent(activeUserId, sourceId, {
        slotSourceId,
        removeMembershipOnly: true,
        checkoutState: 'cancelled',
        checkoutResultState: 'deleted',
        checkoutSessionId: draft.checkoutSessionId ?? null
      });
      if (!leaveResult
          || (leaveResult.changed === false && leaveResult.reason !== 'already-applied')
          || leaveResult.membershipStatus === 'unchanged') {
        throw new Error('Unable to leave event.');
      }
      if (leaveResult.changed !== false) {
        this.signalEventExploreCounterDelta(activeUserId, leaveResult.counterDelta ?? null);
      }
      const memberDelta = this.checkoutDraftCancelMemberDelta(draft);
      this.emitCheckoutDraftMembersSync(sourceId, leaveResult, memberDelta, true);
      this.activitiesStore.emitActivityEventRemoval(sourceId);
      this.eventCheckoutDraftStore.clear(activeUserId, sourceId);
      this.locallyTrackedMembershipSourceIds.delete(sourceId);
    } finally {
      this.checkoutDraftReleaseSourceIds.update(ids => {
        const remaining = new Set(ids);
        remaining.delete(sourceId);
        return remaining;
      });
      this.cdr.markForCheck();
    }
  }

  private checkoutDraftCancelMemberDelta(
    draft: EventCheckoutDraft
  ): { acceptedMemberDelta: number; pendingMemberDelta: number } {
    const pendingReason = this.checkoutDraftPendingReason(draft);
    return pendingReason === 'waitlist' || pendingReason === 'approval'
      ? { acceptedMemberDelta: 0, pendingMemberDelta: -1 }
      : { acceptedMemberDelta: -1, pendingMemberDelta: 0 };
  }

  private emitCheckoutDraftMembersSync(
    sourceId: string | null | undefined,
    result: ActivityContracts.EventParticipationActionResultDTO | null,
    memberDelta: { acceptedMemberDelta?: number; pendingMemberDelta?: number } | null = null,
    viewerMembershipRemoved = false
  ): void {
    const normalizedSourceId = sourceId?.trim() ?? '';
    if (!normalizedSourceId) {
      return;
    }
    const record = this.eventsService.peekKnownRecordById(this.activeUserId(), normalizedSourceId);
    const matchingResult = result?.sourceId === normalizedSourceId ? result : null;
    const acceptedMembers = matchingResult?.acceptedMembers ?? record?.acceptedMembers;
    const pendingMembers = matchingResult?.pendingMembers ?? record?.pendingMembers;
    const capacityTotal = matchingResult?.capacityTotal ?? record?.capacityTotal;
    if (acceptedMembers == null || pendingMembers == null || capacityTotal == null) {
      return;
    }
    this.activityStore.emitActivityMembersSync({
      id: normalizedSourceId,
      acceptedMembers,
      pendingMembers,
      capacityTotal,
      ...(viewerMembershipRemoved ? { viewerMembershipRemoved: true } : {}),
      ...(matchingResult?.membershipStatus
        ? { currentUserMembershipStatus: this.normalizeCurrentUserMembershipStatus(matchingResult.membershipStatus) }
        : {}),
      ...(memberDelta ?? {})
    });
  }

  private normalizeCurrentUserMembershipStatus(
    value: string | null | undefined
  ): ContractTypes.ActivityCurrentUserMembershipStatus {
    return value === 'accepted'
      || value === 'pending'
      || value === 'invited'
      || value === 'trashed'
      || value === 'suppressed'
      || value === 'deleted'
      || value === 'unchanged'
      ? value
      : 'none';
  }

  private withEventExploreResultSummary(
    record: ActivityEventRecord,
    result: ActivityContracts.EventParticipationActionResultDTO | null
  ): ActivityEventRecord {
    if (!result || result.sourceId !== record.id) {
      return record;
    }
    return {
      ...record,
      acceptedMembers: Math.max(0, Math.trunc(Number(result.acceptedMembers) || 0)),
      pendingMembers: Math.max(0, Math.trunc(Number(result.pendingMembers) || 0)),
      capacityTotal: record.capacityTotal
    };
  }

  private requestClearCheckoutDraft(
    draft: EventCheckoutDraft,
    event?: { stopPropagation?: () => void; preventDefault?: () => void }
  ): void {
    this.stopDomEvent(event);
    if (this.isCheckoutDraftClearing(draft.sourceId)) {
      return;
    }
    const visual = this.checkoutDraftMenuVisual({ draft, record: null });
    const title = visual.label === 'waiting.list'
      ? 'Leave waitlist?'
      : visual.label === 'event.editor.checkout.waiting.approval'
        ? 'Cancel request?'
        : visual.label === 'event.checkout.ready.for.payment' || visual.label === 'event.checkout.payment.in.progress'
          ? 'Cancel payment?'
          : 'Clear basket?';
    const confirmLabel = visual.label === 'waiting.list'
      ? 'Leave waitlist'
      : visual.label === 'event.editor.checkout.waiting.approval'
        ? 'Cancel request'
        : visual.label === 'event.checkout.ready.for.payment' || visual.label === 'event.checkout.payment.in.progress'
          ? 'Cancel payment'
          : 'Clear basket';
    this.dialogStore.open({
      title,
      message: draft.eventTitle,
      warningMessage: 'The basket item will be cancelled and removed from the visible checkout basket.',
      cancelLabel: 'back',
      confirmLabel,
      busyConfirmLabel: `${confirmLabel}...`,
      confirmTone: visual.palette === 'danger' ? 'danger' : 'accent',
      confirmPalette: visual.palette,
      failureMessage: 'checkout.basket.item.cancel.error',
      onConfirm: async () => this.clearCheckoutDraft(draft)
    });
  }

  private async loadEventExplorePage(
    query: ListQuery<EventExploreFeedFilters>, signal?: AbortSignal
  ): Promise<PageResult<ActivityEventRecord>> {
    const userId = this.activeUserId();
    const revision = this.exploreOpenRevision;
    const current = () => this.isOpen && revision === this.exploreOpenRevision
      && userId === this.activeUserId() && !signal?.aborted;
    if (!current()) throw new DOMException('Explore closed', 'AbortError');
    this.preferencesRequest ??= this.loadExplorePreferences(userId, revision);
    const ready = await this.preferencesRequest;
    if (!current()) throw new DOMException('Explore closed', 'AbortError');
    if (!ready) throw new Error('Explore preferences unavailable');
    const filters = this.eventExploreFilters();
    const page = await this.activitiesService.loadExplore({
      ...query,
      filters: {
        userId,
        order: query.filters?.order ?? this.eventExploreOrder(),
        view: query.filters?.view ?? this.eventExploreView(),
        followedOnly: filters.followedOnly === true,
        friendsOnly: filters.friendsOnly,
        openSpotsOnly: filters.openSpotsOnly,
        topic: this.normalizeTopic(filters.topic),
        mode: filters.mode
      }
    });
    if (!current()) throw new DOMException('Explore closed', 'AbortError');
    this.eventCheckoutDraftStore.reconcileExpiredEventDrafts(userId, page.items);
    for (const record of page.items) {
      if (record.exploreSortKey) this.eventExploreSortKeys.set(record.id, record.exploreSortKey);
    }
    await this.restoreServerCheckoutDrafts(page.items);
    return page;
  }

  private async restoreServerCheckoutDrafts(records: readonly ActivityEventRecord[]): Promise<void> {
    const activeUserId = this.activeUserId().trim();
    if (!activeUserId) {
      return;
    }
    for (const record of records) {
      if (record.checkoutResultState === 'deleted') this.eventCheckoutDraftStore.clear(activeUserId, record.id);
    }
    const recordsToRestore = records.filter(record =>
      (record.checkoutResultState === 'pending' || record.checkoutResultState === 'failed')
      && (() => {
        const draft = this.eventCheckoutDraftStore.read(activeUserId, record.id);
        return !draft || (draft.checkoutState === 'approval-pending' && !draft.basketChanged);
      })()
    );
    await Promise.all(recordsToRestore.map(async record => {
      const basket = await this.eventsService.loadCheckoutBasketByEvent(activeUserId, record.id);
      if (!basket || basket.items.length === 0) {
        return;
      }
      this.eventCheckoutDraftStore.save({
        userId: activeUserId,
        sourceId: basket.sourceId || record.id,
        eventTitle: record.title,
        eventTimeframe: record.timeframe,
        slotSourceId: basket.slotSourceId?.trim() || null,
        selectedDateKey: basket.selectedDateKey?.trim() || null,
        optionalSubEventIds: basket.items
          .filter(item => item.kind === 'sub_event')
          .map(item => item.subEventId?.trim() ?? '')
          .filter(Boolean),
        acceptedPolicyIds: this.eventCheckoutDraftStore.read(activeUserId, record.id)?.acceptedPolicyIds ?? [],
        appliedPromoCodes: [...(basket.appliedPromoCodes ?? [])],
        basketItems: basket.items.map(item => ({ ...item })),
        pricingSummaryRows: basket.pricingSummaryRows.map(row => ({ ...row })),
        checkoutState: basket.status,
        lineItems: basket.lineItems.map(item => ({ ...item })),
        totalAmount: basket.totalAmount,
        currency: basket.currency,
        checkoutSessionId: basket.checkoutSessionId?.trim() || null,
        expiresAtIso: basket.expiresAtIso?.trim() || null,
        pendingReason: basket.status === 'waiting'
          ? 'waitlist'
          : basket.status === 'approval-pending'
            ? 'approval'
            : null,
        basketChanged: false,
        updatedAtMs: Date.now()
      });
    }));
  }

  private eventExploreInfoCard(record: ActivityEventRecord, groupLabel: string | null): InfoCardData {
    const card = EventExploreInfoCardConverter.convert(record, {
      groupLabel,
      topicToneGroups: this.topicFilterGroups,
      activeUserId: this.activeUserId(),
      state: this.isEventExploreRecordLeaving(record) ? 'leaving' : 'default'
    });
    return { ...this.withEventExploreCheckoutMenuActions(card, record),
      selection: this.chatShare.selection(this.shareItem(record)) };
  }

  protected shareItem(record: ActivityEventRecord) {
    return { kind: 'event' as const, entityId: record.id, title: record.title, ownerUserId: this.activeUserId() };
  }

  private withEventExploreCheckoutMenuActions(card: InfoCardData, record: ActivityEventRecord): InfoCardData {
    const activeUserId = this.activeUserId().trim();
    if (!activeUserId || !this.trackableCheckoutDraft(record.id, activeUserId)) {
      return card;
    }
    return {
      ...card,
      menuActions: (card.menuActions ?? []).map(actionId =>
        this.isEventExploreJoinMenuAction(actionId) ? 'continueBookingPending' : actionId
      )
    };
  }

  private isEventExploreJoinMenuAction(actionId: string): boolean {
    return actionId === 'joinWaitlist' || actionId === 'bookEvent' || actionId === 'requestJoin';
  }

  private visibleEventExploreRecordById(sourceId: string): ActivityEventRecord | null {
    const normalizedSourceId = sourceId.trim();
    if (!normalizedSourceId) {
      return null;
    }
    return this.eventExploreSmartList?.itemsSnapshot()
      .find(record => record.id === normalizedSourceId) ?? null;
  }

  private buildEventExploreGroupLabel(
    record: ActivityEventRecord,
    view: ContractTypes.EventExploreView
  ): string {
    if (view === 'distance') {
      return ActivityUtils.activityGroupLabel(
        { distanceMetersExact: record.distanceKm * 1000 }, 'distance',
        { dateUnavailable: '', weekPrefix: '' }
      );
    }
    const parsed = new Date(record.startAtIso);
    if (Number.isNaN(parsed.getTime())) {
      return 'Date unavailable';
    }
    return UiDateUtils.smartListDayLabel(parsed);
  }

  private runEventExploreServiceChatAction(record: ActivityEventRecord): void {
    const chat = this.buildEventExploreServiceChat(record);
    if (!chat) {
      return;
    }
    void this.openStackedEventExploreServiceChat(chat);
  }

  private async openStackedEventExploreServiceChat(chat: ChatDTO & { ownerUserId?: string }): Promise<void> {
    await this.activitiesStore.ensureEventChatPopupLoaded();
    this.activitiesStore.openStackedEventChat(
      {
        ...eventChatPopupRequestFromChat(chat),
        parentZIndex: this.eventExplorePopupZIndex()
      },
      eventChatHeaderStateFromChat(chat)
    );
  }

  private buildEventExploreServiceChat(record: ActivityEventRecord): (ChatDTO & { ownerUserId?: string }) | null {
    const activeUserId = this.activeUserId().trim();
    if (!activeUserId) {
      return null;
    }
    const organizerUserId = `${record.creatorUserId ?? ''}`.trim();
    const memberIds = [activeUserId, organizerUserId].filter(Boolean);
    return {
      id: `c-service-event-${record.id}-${activeUserId}`,
      avatar: ActivityUtils.initialsFromText(record.creatorName?.trim() || record.title),
      title: `Contact Organizer · ${record.title}`,
      lastMessage: `Service chat with the organizer for ${record.title}.`,
      lastSenderId: organizerUserId || activeUserId,
      memberIds: [...new Set(memberIds)],
      unread: 0,
      dateIso: new Date().toISOString(),
      channelType: 'serviceEvent',
      serviceContext: 'event',
      ownerId: record.id,
      ownerUserId: activeUserId
    };
  }

  private runEventExploreReportAction(record: ActivityEventRecord): void {
    const targetUserId = `${record.creatorUserId ?? ''}`.trim();
    if (!targetUserId || targetUserId === this.activeUserId().trim()) {
      return;
    }
    this.profileStore.openReportUserPopup({
      targetUserId,
      targetName: record.creatorName?.trim() || 'Organizer',
      eventId: record.id,
      eventTitle: record.title,
      eventStartAtIso: record.startAtIso,
      eventTimeframe: record.timeframe,
      ownerType: 'event'
    });
    this.cdr.markForCheck();
  }

  private runEventExploreShareAction(record: ActivityEventRecord): void {
    void this.externalInvites.openExternalInvitePopup('event', record.id, record.title, this.activeUserId().trim());
  }

  private openEventExplore(): void {
    if (this.isOpen) return;
    this.exploreOpenRevision++;
    this.preferencesRequest = null;
    this.preferencesReady.set(false);
    this.isOpen = true;
    this.syncExplanationContext();
    this.prewarmEventEditorPopup();
    this.refreshUsersDirectory();
    this.closeMembersPopup();
    this.syncEventExploreQuery();
    this.cdr.markForCheck();
  }

  private async loadExplorePreferences(userId: string, revision: number): Promise<boolean> {
    try {
      const filters = await this.usersService.loadPageFilterPreferences(userId, 'event-explore');
      if (!this.isOpen || revision !== this.exploreOpenRevision || userId !== this.activeUserId()) return false;
      this.applyFilters(this.requestedFollowedOnly ? { ...filters, followedOnly: true } : filters);
      this.preferencesReady.set(true);
      return true;
    } catch {
      if (this.isOpen && revision === this.exploreOpenRevision && userId === this.activeUserId()) {
        this.preferencesRequest = null;
        this.dialogStore.open({
          title: 'event.explore.filters', message: 'event.filters.load.failed', confirmLabel: 'OK',
          onConfirm: () => this.reloadEventExploreSmartList()
        });
      }
      return false;
    }
  }

  private syncEventExploreQuery(): void {
    this.eventExploreSmartListQuery = {
      filters: {
        userId: this.activeUserId(),
        order: this.eventExploreOrder(),
        view: this.eventExploreView(),
        followedOnly: this.eventExploreFilters().followedOnly === true,
        friendsOnly: this.eventExploreFilters().friendsOnly,
        openSpotsOnly: this.eventExploreFilters().openSpotsOnly,
        topic: this.normalizeTopic(this.eventExploreFilters().topic),
        mode: this.eventExploreFilters().mode
      }
    };
  }

  private applyActivityMembersSyncState(sync: ActivityMembersSyncState): void {
    let changed = false;
    if (this.selectedMembersRecord?.id === sync.id) {
      this.selectedMembersRecord = {
        ...this.selectedMembersRecord,
        acceptedMembers: Math.max(0, Math.trunc(Number(sync.acceptedMembers) || 0)),
        pendingMembers: Math.max(0, Math.trunc(Number(sync.pendingMembers) || 0)),
        capacityTotal: Math.max(
          Math.max(0, Math.trunc(Number(sync.acceptedMembers) || 0)),
          Math.trunc(Number(sync.capacityTotal) || 0)
        )
      };
      changed = true;
    }
    if (this.isOpen && this.applyVisibleEventExploreMembersSync(sync)) {
      changed = true;
    }
    if (this.isOpen && sync.checkoutResultState === 'succeeded') {
      void this.restorePaidCheckoutEventExploreRecord(sync.id);
    }
    if (changed) {
      this.cdr.markForCheck();
    }
  }

  private emitActivityEventSave(payload: ActivityEventDetailDTO): Promise<void> {
    return this.eventsService.saveActivityEvent(payload)
      .then(displaySync => {
        if (displaySync) {
          this.activitiesStore.emitActivityEventSaveResult(displaySync);
        }
      })
      .catch(() => {
        // Demo persistence is best-effort; UI state stays optimistic.
      });
  }

  private applyActivityEventSave(sync: ActivityEventDTO): void {
    const dto = sync;
    const userJoinedEvent = this.locallyTrackedMembershipSourceIds.has(sync.id);
    if (userJoinedEvent) {
      this.locallyTrackedMembershipSourceIds.add(sync.id);
    } else {
      this.locallyTrackedMembershipSourceIds.delete(sync.id);
    }
    if (!this.eventExploreSmartList) {
      return;
    }
    const currentItems = [...this.eventExploreSmartList.itemsSnapshot()];
    const currentIndex = currentItems.findIndex(record => record.id === sync.id);

    if (currentIndex >= 0) {
      this.checkoutDraftClearSaveSourceIds.delete(sync.id);
      const existing = currentItems[currentIndex];
      if (existing) {
        if (dto.full === true && this.eventExploreFilters().openSpotsOnly) {
          this.removeVisibleEventExploreRecord(existing);
          this.cdr.markForCheck();
          return;
        }
        const nextEndIso = dto.endAtIso ?? dto.startAtIso;
        const acceptedMembers = Number.isFinite(Number(dto.acceptedMembers))
          ? Math.max(0, Math.trunc(Number(dto.acceptedMembers)))
          : Math.max(0, existing.acceptedMembers);

        currentItems[currentIndex] = {
          ...existing,
          title: dto.title,
          subtitle: dto.subtitle,
          startAtIso: dto.startAtIso,
          endAtIso: nextEndIso,
          distanceKm: dto.distanceKm,
          visibility: dto.visibility ?? existing.visibility,
          imageUrl: dto.imageUrl.trim(),
          location: dto.location?.trim() || existing.location,
          acceptedMembers,
          pendingMembers: Number.isFinite(Number(dto.pendingMembers))
            ? Math.max(0, Math.trunc(Number(dto.pendingMembers)))
            : existing.pendingMembers,
          capacityMin: dto.capacityMin ?? existing.capacityMin,
          capacityMax: dto.capacityMax ?? existing.capacityMax,
          capacityTotal: Math.max(
            acceptedMembers,
            dto.capacityTotal ?? existing.capacityTotal
          ),
          full: dto.full ?? existing.full,
          watched: dto.watched ?? existing.watched,
          eventType: dto.eventType ?? existing.eventType,
          status: dto.status ?? existing.status
        };
        this.eventExploreSmartList.replaceVisibleItems(currentItems);
        this.cdr.markForCheck();
      }
      return;
    }

    if (!this.isOpen || userJoinedEvent) {
      return;
    }
    if (this.checkoutDraftClearSaveSourceIds.delete(sync.id.trim())) {
      return;
    }
    if (this.checkoutDraftReleaseSourceIds().has(sync.id.trim())) {
      return;
    }
    this.reloadEventExploreSmartList();
  }

  private eventMembersOwner(record: ActivityEventRecord): ActivityMemberOwnerRef {
    return {
      ownerType: 'event',
      ownerId: record.id
    };
  }

  private activityMemberSource(record: ActivityEventRecord) {
    return {
      id: record.id,
      type: record.type,
      isAdmin: true
    };
  }

  private buildMemberEntries(record: ActivityEventRecord): ActivityContracts.ActivityMemberDTO[] {
    const source = this.activityMemberSource(record);
    const rowKey = `${source.type}:${source.id}`;
    const summary = this.activityMembersService.peekSummaryByOwner(this.eventMembersOwner(record));
    const acceptedUserIds = this.ensureMemberUserIds(
      summary?.acceptedMemberUserIds ?? [],
      record.acceptedMembers,
      record,
      new Set<string>(),
      true
    );
    const pendingUserIds = this.ensureMemberUserIds(
      summary?.pendingMemberUserIds ?? [],
      record.pendingMembers,
      record,
      new Set(acceptedUserIds),
      false
    );

    const entries: ActivityContracts.ActivityMemberDTO[] = [];
    for (const userId of acceptedUserIds) {
      const user = this.resolveUser(userId, record);
      const base = ActivityMembersBuilder.toActivityMemberDTO(
        user,
        source,
        rowKey,
        record.creatorUserId,
        { status: 'accepted', pendingSource: null, invitedByActiveUser: false },
        APP_STATIC_DATA.activityMemberMetPlaces
      );
      entries.push({
        ...base,
        role: user.id === record.creatorUserId ? 'Admin' : 'Member'
      });
    }
    for (const userId of pendingUserIds) {
      const user = this.resolveUser(userId, record);
      const base = ActivityMembersBuilder.toActivityMemberDTO(
        user,
        source,
        rowKey,
        record.creatorUserId,
        { status: 'pending', pendingSource: 'admin', invitedByActiveUser: false },
        APP_STATIC_DATA.activityMemberMetPlaces
      );
      entries.push({
        ...base,
        requestKind: 'invite',
        statusText: 'Invitation pending.'
      });
    }
    return entries;
  }

  private hasTrackedMembership(record: ActivityEventRecord, userId: string): boolean {
    if (userId === this.activeUserId().trim() && this.locallyTrackedMembershipSourceIds.has(record.id)) {
      return true;
    }
    if (this.hasPendingCheckoutDraft(record.id, userId)) {
      return true;
    }
    if (record.currentUserMembershipStatus === 'accepted'
        || record.currentUserMembershipStatus === 'pending'
        || record.currentUserMembershipStatus === 'invited') {
      return true;
    }
    if (record.currentUserMembershipStatus) {
      return false;
    }
    return this.activityMembersService.peekMembersByOwner(this.eventMembersOwner(record))
      .some(member => member.userId === userId);
  }

  private eventExploreMembershipStatus(
    record: ActivityEventRecord,
    userId: string
  ): 'accepted' | 'pending' | 'none' {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return 'none';
    }
    if (record.currentUserMembershipStatus === 'accepted') {
      return 'accepted';
    }
    if (record.currentUserMembershipStatus === 'pending' || record.currentUserMembershipStatus === 'invited') {
      return 'pending';
    }
    if (record.currentUserMembershipStatus) {
      return 'none';
    }
    const existingMember = this.activityMembersService.peekMembersByOwner(this.eventMembersOwner(record))
      .find(member => member.userId === normalizedUserId);
    if (existingMember?.status === 'accepted' || (record.acceptedMemberUserIds ?? []).includes(normalizedUserId)) {
      return 'accepted';
    }
    if (
      existingMember?.status === 'pending'
      || (record.pendingMemberUserIds ?? []).includes(normalizedUserId)
      || (record.pendingRequestMemberUserIds ?? []).includes(normalizedUserId)
    ) {
      return 'pending';
    }
    return 'none';
  }

  private hasPendingCheckoutDraft(sourceId: string, userId: string): boolean {
    return this.trackableCheckoutDraft(sourceId, userId) !== null;
  }

  private trackableCheckoutDraft(sourceId: string, userId: string): EventCheckoutDraft | null {
    const draft = this.eventCheckoutDraftStore.read(userId, sourceId);
    return this.isTrackableCheckoutDraft(draft) ? draft : null;
  }

  private pendingCheckoutDraftSourceIds(): Set<string> {
    const activeUserId = this.activeUserId().trim();
    if (!activeUserId) {
      return new Set<string>();
    }
    return new Set(
      this.eventCheckoutDraftStore.listByUser(activeUserId)
        .filter(draft => this.isTrackableCheckoutDraft(draft))
        .map(draft => draft.sourceId.trim())
        .filter(sourceId => sourceId.length > 0)
    );
  }

  private requiresApprovalBeforePayment(
    record: ActivityEventRecord | null,
    draft: EventCheckoutDraft | null = null
  ): boolean {
    if (record?.approvalRequired === true) {
      return true;
    }
    return draft?.pendingReason === 'approval';
  }

  private checkoutDraftPendingReason(
    draft: EventCheckoutDraft | null | undefined,
    record?: ActivityEventRecord | null
  ): ActivityPendingReason {
    if (draft && this.resolveCheckoutDraftMembershipStatus(draft.sourceId,
      record ?? this.visibleEventExploreRecordById(draft.sourceId)
        ?? this.eventsService.peekKnownRecordById(this.activeUserId(), draft.sourceId)) === 'accepted') {
      return null;
    }
    if (draft?.checkoutState === 'approved') {
      return null;
    }
    if (draft?.pendingReason === 'waitlist' || draft?.checkoutState === 'waiting') {
      return 'waitlist';
    }
    if (draft?.pendingReason === 'approval' || draft?.checkoutState === 'approval-pending') {
      return 'approval';
    }
    return null;
  }

  private resolveCheckoutDraftMembershipStatus(
    sourceId: string,
    record: ActivityEventRecord | null
  ): 'accepted' | 'pending' | 'none' {
    const activeUserId = this.activeUserId().trim();
    const ownerId = sourceId.trim();
    if (!activeUserId || !ownerId) {
      return 'none';
    }
    if (record?.currentUserMembershipStatus) {
      return this.eventExploreMembershipStatus(record, activeUserId);
    }
    const memberEntries = this.activityMembersService.peekMembersByOwner({
      ownerType: 'event',
      ownerId
    });
    const existingEntry = memberEntries.find(member => member.userId === activeUserId);
    if (existingEntry?.status === 'accepted') {
      return 'accepted';
    }
    if (existingEntry?.status === 'pending') {
      return 'pending';
    }
    return 'none';
  }

  private isTrackableCheckoutDraft(draft: EventCheckoutDraft | null | undefined): boolean {
    if (!draft) {
      return false;
    }
    const resultState = this.checkoutDraftResultState(draft);
    if (resultState === 'deleted' || resultState === 'succeeded') {
      return false;
    }
    if (resultState === 'failed') {
      return true;
    }
    return Math.max(0, Number(draft?.totalAmount) || 0) > 0
      || draft?.pendingReason === 'waitlist'
      || draft?.pendingReason === 'approval'
      || draft?.checkoutState === 'waiting'
      || draft?.checkoutState === 'approval-pending';
  }

  private eventExploreJoinDialogTitle(
    record: ActivityEventRecord,
    options: { approvalGranted?: boolean } = {}
  ): string {
    if (this.isEventExploreRecordFull(record) && options.approvalGranted !== true) {
      return this.i18n.translate('confirmation.join.waiting.list');
    }
    if (this.requiresApprovalBeforePayment(record) && options.approvalGranted !== true) {
      return this.i18n.translate('confirmation.request.to.join');
    }
    return record.ticketing ? this.i18n.translate('confirmation.continue.booking') : this.i18n.translate('confirmation.request.to.join');
  }

  private eventExploreJoinConfirmLabel(
    record: ActivityEventRecord,
    options: { approvalGranted?: boolean } = {}
  ): string {
    if (this.isEventExploreRecordFull(record) && options.approvalGranted !== true) {
      return this.i18n.translate('event.waitlist.join.action');
    }
    if (this.requiresApprovalBeforePayment(record) && options.approvalGranted !== true) {
      return 'Send request';
    }
    return record.ticketing ? this.i18n.translate('continue') : 'Send request';
  }

  private eventExploreJoinBusyLabel(
    record: ActivityEventRecord,
    options: { approvalGranted?: boolean } = {}
  ): string {
    if (this.isEventExploreRecordFull(record) && options.approvalGranted !== true) {
      return 'Joining waitlist...';
    }
    if (this.requiresApprovalBeforePayment(record) && options.approvalGranted !== true) {
      return this.i18n.translate('request.send.busy');
    }
    return record.ticketing ? this.i18n.translate('continuing') : this.i18n.translate('request.send.busy');
  }

  private eventExploreJoinFailureMessage(
    record: ActivityEventRecord,
    options: { approvalGranted?: boolean } = {}
  ): string {
    if (this.isEventExploreRecordFull(record) && options.approvalGranted !== true) {
      return 'Unable to join the waiting list right now.';
    }
    if (this.requiresApprovalBeforePayment(record) && options.approvalGranted !== true) {
      return 'Unable to send request.';
    }
    return record.ticketing ? 'Unable to continue booking right now.' : 'Unable to send request.';
  }

  private shouldUseCheckoutFlow(record: ActivityEventRecord): boolean {
    if (this.isEventExploreRecordFull(record)) {
      return true;
    }
    if (record.approvalRequired === true) {
      return true;
    }
    if ((record.upcomingSlots?.length ?? 0) > 0) {
      return true;
    }
    if (record.policiesEnabled === true && (record.policies?.length ?? 0) > 0) {
      return true;
    }
    if ((record.subEvents ?? []).some(item => item.optional)) {
      return true;
    }
    return Boolean(record.pricing?.enabled && (Number(record.pricing?.basePrice) || 0) > 0);
  }

  private openEventExploreCheckout(
    record: ActivityEventRecord,
    options: { approvalGranted?: boolean; pendingReason?: ActivityPendingReason } = {}
  ): void {
    const dialogOptions = {
      approvalGranted: options.approvalGranted === true
    };
    const pendingReason = options.pendingReason !== undefined
      ? options.pendingReason
      : this.eventExploreCheckoutPendingReason(record);
    this.eventCheckoutDialogStore.open({
      mode: 'join',
      userId: this.activeUserId(),
      record,
      requiresApprovalBeforePayment: this.requiresApprovalBeforePayment(record),
      approvalGranted: dialogOptions.approvalGranted,
      pendingReason,
      title: this.eventExploreJoinDialogTitle(record, dialogOptions),
      subtitle: record.timeframe,
      confirmLabel: this.eventExploreJoinConfirmLabel(record, dialogOptions),
      busyConfirmLabel: this.eventExploreJoinBusyLabel(record, dialogOptions),
      failureMessage: this.eventExploreJoinFailureMessage(record, dialogOptions),
      onSubmit: (selection) => this.submitEventExploreJoinRequest(record, selection)
    });
  }

  private eventExploreCheckoutPendingReason(record: ActivityEventRecord): ActivityPendingReason {
    if (record.pendingReason === 'waitlist' || this.isEventExploreRecordFull(record)) {
      return 'waitlist';
    }
    if (this.requiresApprovalBeforePayment(record)) {
      return 'approval';
    }
    return null;
  }

  private async submitEventExploreJoinRequest(
    record: ActivityEventRecord,
    selection?: ActivityContracts.EventCheckoutSelection | null
  ): Promise<void> {
    const activeUserId = this.activeUserId().trim();
    if (!activeUserId) {
      return;
    }
    const owner = this.eventMembersOwner(record);
    const peekedMembers = this.activityMembersService.peekMembersByOwner(owner);
    const existingMembers = peekedMembers.length > 0 ? peekedMembers : this.buildMemberEntries(record);
    const existingEntry = existingMembers.find(member => member.userId === activeUserId);

    const checkoutUpdateRequested = Boolean(
      selection?.basketItems?.length
      && (selection.checkoutState === 'waiting'
        || selection.checkoutState === 'approval-pending'
        || selection.checkoutState === 'approved'
        || selection.checkoutState === 'confirmed'
        || selection.checkoutState === 'pay'
        || selection.pendingReason === 'waitlist'
        || selection.pendingReason === 'approval')
    );
    if (existingEntry && existingEntry.status !== 'deleted' && !checkoutUpdateRequested) {
      if (this.selectedMembersRecord?.id === record.id) {
        this.selectedMembers = [...existingMembers];
      }
      this.cdr.markForCheck();
      return;
    }

    const pendingReason = selection?.pendingReason ?? (this.isEventExploreSelectionFull(record, selection) ? 'waitlist' : null);
    const isAcceptedBooking = this.isConfirmedEventExploreBooking(record, selection);
    const updatesExistingMember = Boolean(existingEntry && existingEntry.status !== 'deleted');
    const optimisticExistingMembers = existingEntry?.status === 'deleted'
      ? existingMembers.filter(member => !(member.userId === activeUserId && member.status === 'deleted'))
      : existingMembers;
    const joinRequestEntry = this.buildJoinRequestEntry(record, isAcceptedBooking, pendingReason);
    const nextMembers = updatesExistingMember
      ? [
          ...optimisticExistingMembers.filter(member => member.userId !== activeUserId),
          joinRequestEntry
        ]
      : [
          ...optimisticExistingMembers,
          joinRequestEntry
        ];

    try {
      const joinResult = await this.eventsService.requestJoin(activeUserId, record.id, {
        slotSourceId: selection?.slotSourceId ?? null,
        optionalSubEventIds: selection?.optionalSubEventIds ?? [],
        assetSelections: selection?.assetSelections ?? [],
        acceptedPolicyIds: selection?.acceptedPolicyIds ?? [],
        appliedPromoCodes: selection?.appliedPromoCodes ?? [],
        paymentSessionId: selection?.paymentSessionId ?? null,
        bookingConfirmed: isAcceptedBooking,
        pendingReason,
        checkoutState: selection?.checkoutState,
        basketItems: selection?.basketItems?.length ? selection.basketItems : undefined,
        pricingSummaryRows: selection?.basketItems?.length ? (selection.pricingSummaryRows ?? []) : undefined,
        lineItems: selection?.basketItems?.length ? selection.lineItems : undefined,
        totalAmount: selection?.basketItems?.length ? selection.totalAmount : undefined,
        currency: selection?.basketItems?.length ? selection.currency : undefined
      });
      if (joinResult?.reason === 'tournament-registration-closed') {
        throw new Error('event.tournament.registration.closed.message');
      }
      if (!joinResult || (joinResult.membershipStatus === 'unchanged' && !checkoutUpdateRequested)) {
        throw new Error(this.eventExploreJoinFailureMessage(record));
      }
      const displayMembers = [...nextMembers];
      const nextRecord = this.withEventExploreMemberDelta(record, {
        acceptedMemberDelta: updatesExistingMember ? 0 : (isAcceptedBooking ? 1 : 0),
        pendingMemberDelta: updatesExistingMember ? 0 : (isAcceptedBooking ? 0 : 1)
      }, displayMembers, pendingReason, this.normalizeCurrentUserMembershipStatus(joinResult.membershipStatus));
      this.locallyTrackedMembershipSourceIds.add(record.id);
      this.restoreVisibleEventExploreRecord(nextRecord);
      this.activitiesStore.emitActivityEventSaveResult(
        this.buildActivityEventDetailDTO(nextRecord, displayMembers, joinResult.paymentSessionId ?? selection?.paymentSessionId ?? null)
      );
      this.signalEventExploreCounterDelta(activeUserId, joinResult.counterDelta ?? null);
      if (this.selectedMembersRecord?.id === record.id) {
        this.selectedMembersRecord = nextRecord;
        this.selectedMembers = displayMembers;
      }
      this.cdr.markForCheck();
    } catch (error) {
      this.locallyTrackedMembershipSourceIds.delete(record.id);
      this.restoreVisibleEventExploreRecord(record);
      throw error;
    }
  }

  private signalEventExploreCounterDelta(activeUserId: string, delta: UserMenuCounterDeltasDto | null): void {
    if (!delta) {
      return;
    }
    this.activityStore.patchUserCounterDeltas(
      activeUserId,
      delta,
      null
    );
  }

  private applyVisibleEventExploreMembersSync(sync: ActivityMembersSyncState): boolean {
    if (!this.eventExploreSmartList) {
      return false;
    }
    const currentItems = [...this.eventExploreSmartList.itemsSnapshot()];
    const currentIndex = currentItems.findIndex(record => record.id === sync.id);
    if (currentIndex < 0) {
      return false;
    }
    const currentRecord = currentItems[currentIndex];
    if (!currentRecord) {
      return false;
    }
    if (sync.full === true && this.eventExploreFilters().openSpotsOnly) {
      this.removeVisibleEventExploreRecord(currentRecord);
      return true;
    }
    const acceptedMemberDelta = Number.isFinite(Number(sync.acceptedMemberDelta))
      ? Math.trunc(Number(sync.acceptedMemberDelta))
      : Math.max(0, Math.trunc(Number(sync.acceptedMembers) || 0))
        - Math.max(0, Math.trunc(Number(currentRecord.acceptedMembers) || 0));
    const pendingMemberDelta = Number.isFinite(Number(sync.pendingMemberDelta))
      ? Math.trunc(Number(sync.pendingMemberDelta))
      : Math.max(0, Math.trunc(Number(sync.pendingMembers) || 0))
        - Math.max(0, Math.trunc(Number(currentRecord.pendingMembers) || 0));
    currentItems[currentIndex] = {
      ...currentRecord,
      acceptedMembers: Math.max(0, Math.trunc(Number(currentRecord.acceptedMembers) || 0) + acceptedMemberDelta),
      pendingMembers: Math.max(0, Math.trunc(Number(currentRecord.pendingMembers) || 0) + pendingMemberDelta),
      capacityTotal: currentRecord.capacityTotal,
      full: sync.full === true ? true : currentRecord.full,
      ...(sync.currentUserMembershipStatus ? { currentUserMembershipStatus: sync.currentUserMembershipStatus } : {}),
      ...(sync.viewerMembershipRemoved ? {
        checkoutBasket: null,
        checkoutResultState: 'deleted' as const,
        pendingReason: null
      } : {})
    };
    this.eventExploreSmartList.replaceVisibleItems(currentItems, {
      total: this.eventExploreSmartList.cursorState().total
    });
    return true;
  }

  private removeVisibleEventExploreRecord(record: ActivityEventRecord): void {
    if (!this.eventExploreSmartList) {
      return;
    }
    this.eventExploreSmartList.removeVisibleItems(
      item => item.id === record.id,
      { totalDelta: -1 }
    );
  }

  private restoreVisibleEventExploreRecord(
    record: ActivityEventRecord,
    options: { loadedRange?: 'any' | 'before-or-within' } = {}
  ): void {
    if (!this.isOpen || !this.eventExploreSmartList || !this.shouldShowRestoredEventExploreRecord(record)) {
      return;
    }
    const currentItems = [...this.eventExploreSmartList.itemsSnapshot()];
    const currentIndex = currentItems.findIndex(item => item.id === record.id);
    if (currentIndex >= 0) {
      this.eventExploreSmartList.replaceVisibleItems(
        currentItems.map(item => item.id === record.id ? record : item),
        { total: this.eventExploreSmartList.cursorState().total }
      );
      return;
    }
    this.eventExploreSmartList.reinsertVisibleItem(record, {
      totalDelta: 1,
      loadedRange: options.loadedRange ?? 'any'
    });
  }

  private async restorePaidCheckoutEventExploreRecord(sourceId: string): Promise<void> {
    const activeUserId = this.activeUserId().trim();
    const normalizedSourceId = sourceId.trim();
    if (!this.isOpen || !activeUserId || !normalizedSourceId) {
      return;
    }
    const record = this.eventsService.peekKnownRecordById(activeUserId, normalizedSourceId)
      ?? await this.eventsService.queryKnownRecordById(activeUserId, normalizedSourceId);
    if (!record || !this.isOpen) {
      return;
    }
    this.restoreVisibleEventExploreRecord(record, { loadedRange: 'before-or-within' });
    this.cdr.markForCheck();
  }

  private restoreVisibleEventExploreRecordsById(sourceIds: readonly string[]): void {
    const activeUserId = this.activeUserId().trim();
    if (!activeUserId) {
      return;
    }
    sourceIds.forEach(sourceId => {
      const record = this.eventsService.peekKnownRecordById(activeUserId, sourceId.trim());
      if (record) {
        this.restoreVisibleEventExploreRecord(record);
      }
    });
  }

  private shouldShowRestoredEventExploreRecord(record: ActivityEventRecord): boolean {
    if (this.eventExploreFilters().mode && record.mode !== this.eventExploreFilters().mode) return false;
    if (this.eventExploreFilters().friendsOnly) {
      return false;
    }
    if (this.eventExploreFilters().openSpotsOnly && this.isEventExploreRecordFull(record)) {
      return false;
    }
    const selectedTopic = this.normalizeTopic(this.eventExploreFilters().topic);
    if (selectedTopic && !record.topics.some(topic => this.normalizeTopic(topic) === selectedTopic)) {
      return false;
    }
    return true;
  }

  private sortVisibleEventExploreRecords(records: readonly ActivityEventRecord[]): ActivityEventRecord[] {
    return [...records].sort((left, right) => {
      const byOrder = this.compareEventExploreRecords(left, right);
      if (byOrder !== 0) {
        return byOrder;
      }
      return left.title.localeCompare(right.title);
    });
  }

  private eventExploreRecordLocalSortKey(record: ActivityEventRecord): SmartListLocalSortKey {
    // Retain the owning query's order, including grouping and tie breakers.
    // The retained key also positions a checkout record reinserted into this list.
    const key = this.eventExploreSortKeys.get(record.id) ?? record.exploreSortKey;
    return [...(key ?? [Number.MAX_SAFE_INTEGER]), record.id];
  }

  private compareEventExploreRecords(left: ActivityEventRecord, right: ActivityEventRecord): number {
    switch (this.eventExploreOrder()) {
      case 'nearby':
        return (Number(left.distanceKm) || 0) - (Number(right.distanceKm) || 0);
      case 'top-rated':
        return (Number(right.rating) || 0) - (Number(left.rating) || 0);
      case 'most-relevant':
        return (Number(right.affinity) || 0) - (Number(left.affinity) || 0);
      case 'past-events':
        return UiDateUtils.toSortableDate(right.startAtIso) - UiDateUtils.toSortableDate(left.startAtIso);
      case 'upcoming':
      default:
        return UiDateUtils.toSortableDate(left.startAtIso) - UiDateUtils.toSortableDate(right.startAtIso);
    }
  }

  private pruneVisibleTrackedEventExploreRecords(): void {
    // Event Explore keeps visible cards in place during checkout/member transitions.
  }

  private isEventExploreRecordLeaving(record: ActivityEventRecord): boolean {
    return this.leavingEventExploreRecordIds().has(record.id);
  }

  private async runEventExploreExitTransition(record: ActivityEventRecord, onExited: () => void): Promise<void> {
    const isVisible = this.eventExploreSmartList?.itemsSnapshot().some(item => item.id === record.id) ?? false;
    if (!isVisible) {
      onExited();
      return;
    }
    this.leavingEventExploreRecordIds.update(ids => new Set(ids).add(record.id));
    this.cdr.markForCheck();
    await this.waitForEventExploreDelay(this.eventExploreExitAnimationMs);
    onExited();
    this.leavingEventExploreRecordIds.update(ids => {
      const remaining = new Set(ids);
      remaining.delete(record.id);
      return remaining;
    });
    this.cdr.markForCheck();
  }

  private waitForEventExploreDelay(durationMs: number): Promise<void> {
    return new Promise(resolve => {
      setTimeout(resolve, Math.max(0, durationMs));
    });
  }

  private ensureMemberUserIds(
    sourceUserIds: readonly string[],
    count: number,
    record: ActivityEventRecord,
    excluded: Set<string>,
    includeCreatorFirst: boolean
  ): string[] {
    const normalizedCount = Math.max(0, Math.trunc(Number(count) || 0));
    if (normalizedCount <= 0) {
      return [];
    }
    const result: string[] = [];
    const seen = new Set<string>(excluded);
    const tryAdd = (userId: string): void => {
      const normalized = `${userId ?? ''}`.trim();
      if (!normalized || seen.has(normalized)) {
        return;
      }
      seen.add(normalized);
      result.push(normalized);
    };

    if (includeCreatorFirst) {
      tryAdd(record.creatorUserId);
    }
    for (const userId of sourceUserIds) {
      tryAdd(userId);
      if (result.length >= normalizedCount) {
        return result.slice(0, normalizedCount);
      }
    }

    const pool = [record.creatorUserId, ...this.users.map(user => user.id)];
    const seed = ActivityUtils.hashText(`event-explore-members:${record.id}:${record.type}:${includeCreatorFirst ? 'accepted' : 'pending'}`);
    for (let index = 0; result.length < normalizedCount && index < pool.length * 3; index += 1) {
      tryAdd(pool[(seed + index) % pool.length]);
    }
    return result.slice(0, normalizedCount);
  }

  private resolveUser(userId: string, record: ActivityEventRecord): UserDto {
    return this.userByIdMap.get(userId)
      ?? {
        id: userId,
        name: record.creatorName,
        age: 30,
        birthday: '1996-01-01',
        city: record.creatorCity || 'Austin',
        height: '175 cm',
        physique: 'Athletic',
        languages: ['English'],
        horoscope: 'Aries',
        initials: ActivityUtils.initialsFromText(record.creatorName),
        gender: record.creatorGender,
        statusText: 'Recently Active',
        hostTier: 'Host',
        traitLabel: 'Reliable',
        completion: 60,
        headline: '',
        about: '',
        profileStatus: 'public',
        activities: { game: 0, chats: 0, invitations: 0, events: 0, hosting: 0 }
      };
  }

  private buildJoinRequestEntry(
    record: ActivityEventRecord,
    accepted = false,
    pendingReason: ActivityPendingReason = null
  ): ActivityContracts.ActivityMemberDTO {
    const user = this.resolveUser(this.activeUserId(), record);
    const source = this.activityMemberSource(record);
    const entry = ActivityMembersBuilder.toActivityMemberDTO(
      user,
      source,
      `${source.type}:${source.id}`,
      record.creatorUserId,
      {
        status: accepted ? 'accepted' : 'pending',
        pendingSource: accepted ? null : 'member',
        invitedByActiveUser: false
      },
      APP_STATIC_DATA.activityMemberMetPlaces
    );
    return {
      ...entry,
      role: 'Member',
      requestKind: accepted ? null : (pendingReason === 'waitlist' ? 'waitlist' : pendingReason === 'approval' ? 'approval' : 'join'),
      statusText: accepted
        ? 'Joined event.'
        : pendingReason === 'waitlist'
          ? 'Waiting list.'
          : 'Waiting for admin approval.'
    };
  }

  private isConfirmedEventExploreBooking(
    record: ActivityEventRecord,
    selection?: ActivityContracts.EventCheckoutSelection | null
  ): boolean {
    if (this.isEventExploreSelectionFull(record, selection)) {
      return false;
    }
    if (selection?.bookingConfirmed === true) {
      return true;
    }
    if (record.ticketing !== true) {
      return false;
    }
    return !selection && !this.shouldUseCheckoutFlow(record);
  }

  private isEventExploreSelectionFull(
    record: ActivityEventRecord,
    selection?: ActivityContracts.EventCheckoutSelection | null
  ): boolean {
    const slotSourceId = `${selection?.slotSourceId ?? ''}`.trim();
    if (slotSourceId) {
      const slot = (record.upcomingSlots ?? []).find(item => item.id === slotSourceId) ?? null;
      return slot ? this.isEventExploreSlotFull(slot) : this.isEventExploreRecordFull(record);
    }
    if ((record.upcomingSlots?.length ?? 0) > 0) {
      return false;
    }
    return this.isEventExploreRecordFull(record);
  }

  private isEventExploreRecordFull(record: ActivityEventRecord | null): boolean {
    return record?.full === true;
  }

  private isEventExploreSlotFull(slot: ContractTypes.EventSlotOccurrenceDTO): boolean {
    const capacityTotal = Math.max(0, Math.trunc(Number(slot.capacityTotal) || 0));
    if (capacityTotal <= 0) {
      return false;
    }
    return Math.max(0, Math.trunc(Number(slot.acceptedMembers) || 0)) >= capacityTotal;
  }

  private buildActivityEventDetailDTO(
    record: ActivityEventRecord,
    members: readonly ActivityContracts.ActivityMemberDTO[],
    paymentSessionId: string | null = null
  ): ActivityEventDetailDTO {
    const summary = ActivityMembersBuilder.buildActivityMembersSummary(
      this.eventMembersOwner(record),
      members,
      record.capacityTotal
    );
    return new ActivityEventDetailDTO().apply({
      id: record.id,
      type: 'events',
      title: record.title,
      subtitle: record.subtitle,
      timeframe: record.timeframe,
      activity: Math.max(0, Math.trunc(Number(record.activity) || 0)),
      startAtIso: record.startAtIso,
      endAtIso: record.endAtIso,
      distanceKm: record.distanceKm,
      imageUrl: record.imageUrl,
      acceptedMembers: summary.acceptedMembers,
      pendingMembers: summary.pendingMembers,
      capacityTotal: summary.capacityTotal,
      acceptedMemberUserIds: [...summary.acceptedMemberUserIds],
      pendingMemberUserIds: [...summary.pendingMemberUserIds],
      pendingRequestMemberUserIds: this.pendingRequestMemberUserIdsFromMembers(members),
      capacityMin: record.capacityMin,
      capacityMax: record.capacityMax,
      autoInviter: record.autoInviter,
      frequency: record.frequency,
      ticketing: record.ticketing,
      approvalRequired: record.approvalRequired === true,
      visibility: record.visibility,
      blindMode: record.blindMode,
      status: record.status ?? 'A',
      creatorUserId: record.creatorUserId,
      creatorName: record.creatorName,
      creatorInitials: record.creatorInitials,
      creatorGender: record.creatorGender,
      creatorCity: record.creatorCity,
      location: record.location,
      locationCoordinates: record.locationCoordinates ?? null,
      sourceLink: record.sourceLink,
      pendingReason: this.eventExplorePendingReasonFromMembers(members),
      topics: [...record.topics],
      subEvents: Array.isArray(record.subEvents)
        ? record.subEvents.map(item => ({ ...item }))
        : undefined,
      mode: record.mode,
      paymentSessionId
    });
  }

  private withEventExploreMemberSummary(
    record: ActivityEventRecord,
    members: readonly ActivityContracts.ActivityMemberDTO[]
  ): ActivityEventRecord {
    const summary = ActivityMembersBuilder.buildActivityMembersSummary(
      this.eventMembersOwner(record),
      members,
      record.capacityTotal
    );
    return {
      ...record,
      acceptedMembers: summary.acceptedMembers,
      pendingMembers: summary.pendingMembers,
      capacityTotal: record.capacityTotal,
      acceptedMemberUserIds: [...summary.acceptedMemberUserIds],
      pendingMemberUserIds: [...summary.pendingMemberUserIds],
      pendingRequestMemberUserIds: this.pendingRequestMemberUserIdsFromMembers(members),
      pendingReason: this.eventExplorePendingReasonFromMembers(members),
      currentUserMembershipStatus: this.eventExploreCurrentUserMembershipStatusFromMembers(members)
    };
  }

  private withEventExploreMemberDelta(
    record: ActivityEventRecord,
    memberDelta: { acceptedMemberDelta?: number; pendingMemberDelta?: number },
    members: readonly ActivityContracts.ActivityMemberDTO[] = [],
    pendingReason: ActivityPendingReason = null,
    currentUserMembershipStatus: ContractTypes.ActivityCurrentUserMembershipStatus = 'none'
  ): ActivityEventRecord {
    const acceptedMemberDelta = Math.trunc(Number(memberDelta.acceptedMemberDelta) || 0);
    const pendingMemberDelta = Math.trunc(Number(memberDelta.pendingMemberDelta) || 0);
    const hasMembers = members.length > 0;
    return {
      ...record,
      acceptedMembers: Math.max(0, Math.trunc(Number(record.acceptedMembers) || 0) + acceptedMemberDelta),
      pendingMembers: Math.max(0, Math.trunc(Number(record.pendingMembers) || 0) + pendingMemberDelta),
      capacityTotal: record.capacityTotal,
      ...(hasMembers ? {
        acceptedMemberUserIds: members
          .filter(member => member.status === 'accepted')
          .map(member => member.userId.trim())
          .filter(userId => userId.length > 0),
        pendingMemberUserIds: members
          .filter(member => member.status === 'pending')
          .map(member => member.userId.trim())
          .filter(userId => userId.length > 0),
        pendingRequestMemberUserIds: this.pendingRequestMemberUserIdsFromMembers(members)
      } : {}),
      pendingReason: pendingReason ?? (hasMembers ? this.eventExplorePendingReasonFromMembers(members) : null),
      currentUserMembershipStatus
    };
  }

  private eventExploreCurrentUserMembershipStatusFromMembers(
    members: readonly ActivityContracts.ActivityMemberDTO[]
  ): ContractTypes.ActivityCurrentUserMembershipStatus {
    const activeUserId = this.activeUserId().trim();
    const member = members.find(item => item.userId.trim() === activeUserId);
    if (member?.status === 'accepted') {
      return 'accepted';
    }
    if (member?.status === 'pending') {
      return member.requestKind === 'invite' ? 'invited' : 'pending';
    }
    if (member?.status === 'deleted') {
      return 'deleted';
    }
    return 'none';
  }

  private eventExplorePendingReasonFromMembers(
    members: readonly ActivityContracts.ActivityMemberDTO[]
  ): ActivityPendingReason {
    if (members.some(member => member.status === 'pending' && member.requestKind === 'waitlist')) {
      return 'waitlist';
    }
    if (members.some(member => member.status === 'pending' && member.requestKind === 'approval')) {
      return 'approval';
    }
    return null;
  }

  private pendingRequestMemberUserIdsFromMembers(
    members: readonly ActivityContracts.ActivityMemberDTO[]
  ): string[] {
    return Array.from(new Set(members
      .filter(member => member.status === 'pending')
      .filter(member => member.requestKind !== 'invite' && member.requestKind !== 'waitlist-invite')
      .map(member => member.userId.trim())
      .filter(userId => userId.length > 0)));
  }

  private stopDomEvent(event?: { stopPropagation?: () => void; preventDefault?: () => void } | null): void {
    event?.preventDefault?.();
    event?.stopPropagation?.();
  }

  private refreshUsersDirectory(): void {
    const users = this.gameService.getGameCardsUsersSnapshot();
    const activeProfile = this.userProfileStore.activeUserProfile();
    const nextUsers = [...users];

    if (activeProfile && !nextUsers.some(user => user.id === activeProfile.id)) {
      nextUsers.push(activeProfile);
    }

    this.users = nextUsers;
    this.userByIdMap = new Map(nextUsers.map(user => [user.id, user]));
  }

  private prewarmEventEditorPopup(): void {
    if (this.eventEditorPrewarmStarted) {
      return;
    }
    this.eventEditorPrewarmStarted = true;
    void import('../event-editor-popup/event-editor-popup.component');
  }

  private reloadEventExploreSmartList(): void {
    this.eventExploreSortKeys.clear();
    this.resetHeaderState();
    this.eventExploreSmartList?.reload();
    this.cdr.markForCheck();
  }

  private resetHeaderState(): void {
    this.visibleRecords.set([]);
    this.eventExploreHeaderProgress = 0;
    this.eventExploreHeaderProgressLoading = false;
    this.eventExploreHeaderLoadingProgress = 0;
    this.eventExploreHeaderLoadingOverdue = false;
    this.eventExploreStickyLabel = 'No items';
  }

  protected normalizeTopic(topic: string | null | undefined): string {
    return ActivityUtils.normalizeText(`${topic ?? ''}`.replace(/^#+\s*/, '').trim());
  }

}
