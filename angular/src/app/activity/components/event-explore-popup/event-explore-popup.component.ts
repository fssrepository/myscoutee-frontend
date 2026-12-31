import { type KeyedSmartList, patchVisibleRow } from '../../../shared/ui/smart-list-row';
import { RowViewPipe } from '../../../shared/ui/converters/row-view.pipe';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import { I18nPipe } from '@fssrepository/myscoutee-components';
import {
  UiLinkUtils,
  UiDateUtils,
  AppMenuComponent,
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

import type { EventExploreFilterDraft, EventExploreFeedFilters } from '../../../shared/core/contracts';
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

import { ActivityMembersService, ActivitiesService, EventsService, WorkspaceUsersService } from '../../../shared/core';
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

  private async restoreCheckoutDraft(entry: CheckoutDraftEntry, continueOnly = false): Promise<void> {
    const { draft } = entry;
    const { userId, sourceId } = draft;
    if (userId !== this.activeUserId() || this.isCheckoutDraftClearing(sourceId)) return;
    const record = entry.record
      ?? this.visibleEventExploreRecordById(sourceId)
      ?? this.eventsService.peekKnownRecordById(userId, sourceId)
      ?? await this.eventsService.queryKnownRecordById(userId, sourceId);
    if (userId !== this.activeUserId()) return;
    if (!record) {
      this.eventCheckoutDraftStore.clear(userId, sourceId);
      this.dialogStore.openInfo('This checkout draft can no longer be restored.', {
        title: 'checkout.basket.unavailable.title',
        confirmTone: 'neutral'
      });
      this.cdr.markForCheck();
      return;
    }
    const accepted = this.resolveCheckoutDraftMembershipStatus(sourceId, record) === 'accepted';
    const canContinue = this.canContinueCheckoutDraft({ draft, record }, accepted);
    if (continueOnly && !canContinue) return;
    const pendingReason = accepted || draft.checkoutState === 'approved' ? null
      : draft.pendingReason === 'waitlist' || draft.checkoutState === 'waiting' ? 'waitlist'
      : draft.pendingReason === 'approval' || draft.checkoutState === 'approval-pending' ? 'approval' : null;
    this.openEventExploreCheckout(record, {
      approvalGranted: !pendingReason && canContinue,
      pendingReason
    });
  }

  private readonly i18n = inject(I18nService);

  private readonly followingStore = inject(FollowingStore);
  private readonly selectedOrganizers = computed(() => {
    const members = this.eventExploreFilters().followedOrganizers;
    return members?.length ? new Set(members.map(member => member.userId)) : null;
  });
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
  private readonly topicTones = EventExploreInfoCardConverter.topicTones(APP_STATIC_DATA.interestOptionGroups);

  protected isOpen = false;
  private readonly explanationGuide = inject(ExplanationGuideService);
  private unregisterExplanationContext: (() => void) | null = null;
  private registeredExplanationContextKey: string | null = null;
  protected readonly eventExploreOrder = signal<ContractTypes.EventExploreOrder>('upcoming');
  protected readonly eventExploreView = signal<ContractTypes.EventExploreView>('day');
  protected readonly eventExploreFilters = signal<EventExploreFilterDraft>({
    friendsOnly: false, openSpotsOnly: false, topic: '', mode: ''
  });
  protected readonly preferencesReady = signal(false);
  private preferencesRequest: Promise<boolean> | null = null;
  protected filterPopup: EventExploreFilterDraft | null = null;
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

  protected async closeFilters(filters: EventExploreFilterDraft | null): Promise<void> {
    if (this.filterSaving) return;
    if (!filters) { this.filterPopup = null; return; }
    const userId = this.activeUserId();
    const revision = this.exploreOpenRevision;
    const current = () => revision === this.exploreOpenRevision && userId === this.activeUserId();
    this.filterSaving = true;
    this.filterSaveFailed = false;
    this.cdr.markForCheck();
    try {
      await this.usersService.savePageFilterPreferences(userId, 'event-explore', this.filterValues(filters));
      if (!current()) return;
      this.applyFilters(filters);
      this.filterPopup = null;
      this.syncEventExploreQuery();
    } catch {
      if (current()) this.filterSaveFailed = true;
    } finally {
      if (current()) {
        this.filterSaving = false;
        this.cdr.markForCheck();
      }
    }
  }

  private applyFilters(filters: EventExploreFilterDraft): void {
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
  protected readonly activeUserId = signal(this.userProfileStore.activeUserId().trim());
  private eventEditorPrewarmStarted = false;
  private lastAppliedActivityMembersUpdatedMs = 0;
  private lastAppliedActivityRuntimeUpdatedMs = 0;
  private readonly locallyTrackedMembershipSourceIds = new Set<string>();
  private readonly checkoutDraftReleaseSourceIds = signal<ReadonlySet<string>>(new Set());

  protected eventExploreSmartListQuery: Partial<ListQuery<EventExploreFeedFilters>> = {};

  @ViewChild('eventExploreSmartList')
  private eventExploreSmartList?: KeyedSmartList<ActivityEventRecord, EventExploreFeedFilters>;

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
      const followed = this.followingStore.followedIds();
      if (!this.isOpen || !this.eventExploreFilters().followedOnly || !this.eventExploreSmartList) return;
      this.eventExploreSmartList.removeVisibleItems(item => !followed.has(item.creatorUserId));
    });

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
      this.filterSaving = false;
      this.filterSaveFailed = false;
      this.preferencesRequest = null;
      this.preferencesReady.set(false);
      this.applyFilters({ friendsOnly: false, openSpotsOnly: false, topic: '', mode: '' });
      this.locallyTrackedMembershipSourceIds.clear();
      this.checkoutDraftReleaseSourceIds.set(new Set());
      this.syncEventExploreQuery();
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
        const record = this.visibleEventExploreRecordById(sync.eventId);
        if (!record) return;
        this.patchEventExploreRecord(record, {
          ...record,
          activity: Math.max(0, Math.trunc(Number(record.activity) || 0) + Math.trunc(Number(sync.activityDelta) || 0))
        });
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
        this.requestClearCheckoutDraft(context.entry, event.sourceEvent);
        return;
      }
      void this.openCheckoutDraftForm(context.entry, event.sourceEvent);
      return;
    }
  }

  private readonly followActionId = 'follow-organizer';

  protected readonly exploreRow = (record: ActivityEventRecord, groupLabel: string | null) => {
    this.i18n.revision();
    const card = this.eventExploreInfoCard(record, groupLabel);
    const menuIds = [this.followActionId, ...card.menuActions].join('\n');
    return { card, menuIds };
  };

  protected infoCardMenuItems(
    record: ActivityEventRecord,
    card: InfoCardData,
    actionIds: readonly string[]
  ): readonly AppMenuItem<string, EventExploreMenuContext>[] {
    const followed = this.followingStore.followedIds().has(record.creatorUserId);
    const followingAction: AppMenuItem<string, EventExploreMenuContext> = {
      id: this.followActionId, label: followed ? 'event.following.unfollow' : 'event.following.follow',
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
    const membershipStatus = this.eventExploreMembershipStatus(record, activeUserId);
    if (membershipStatus !== 'none' || this.locallyTrackedMembershipSourceIds.has(record.id)) {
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
      title: this.i18n.translate(record.ticketing ? 'confirmation.continue.booking' : 'confirmation.request.to.join'),
      message: record.title,
      cancelLabel: 'cancel',
      confirmLabel: record.ticketing ? this.i18n.translate('continue') : this.i18n.translate('request.send'),
      busyConfirmLabel: this.eventExploreJoinBusyLabel(record),
      confirmTone: 'accent',
      failureMessage: this.eventExploreJoinFailureMessage(record),
      onConfirm: () => this.submitEventExploreJoinRequest(record, activeUserId)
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
      if (!activeUserId) return;
      const draft = this.trackableCheckoutDraft(record.id, activeUserId);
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
    if (action.actionId === 'askOrganizer' || action.actionId === 'notifyParticipants') {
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
    const result = await (watched
      ? this.eventsService.watchEvent(activeUserId, record.id)
      : this.eventsService.unwatchEvent(activeUserId, record.id));
    if (!result || this.activeUserId() !== activeUserId) {
      return;
    }
    const current = this.visibleEventExploreRecordById(record.id);
    const nextRecord = { ...(current ?? record), watched: result.watched };
    if (current) this.patchEventExploreRecord(current, nextRecord);
    this.activitiesStore.emitActivityEventSaveResult(this.buildActivityEventDetailDTO(nextRecord));
    this.activityStore.signalUserEventCounterSnapshot(activeUserId, result.eventCounters);
    this.cdr.markForCheck();
  }

  private readonly visibleRecords = signal<readonly ActivityEventRecord[]>([]);
  private readonly legacyVisibleRecords = computed(() => new Map(this.visibleRecords().map(row => [row.id, row])));
  protected readonly checkoutDraftEntries = computed<CheckoutDraftEntry[]>(() => {
    const activeUserId = this.activeUserId().trim();
    const drafts = this.eventCheckoutDraftStore.listByUser(activeUserId);
    if (!drafts.length) return [];
    this.visibleRecords(); // Invalidate draft projections when SmartList publishes a new page or patch.
    return drafts.map(draft => ({
      draft,
      record: this.visibleEventExploreRecordById(draft.sourceId) ?? this.eventsService.peekKnownRecordById(activeUserId, draft.sourceId)
    }));
  });

  private canContinueCheckoutDraft(entry: CheckoutDraftEntry, accepted?: boolean): boolean {
    if (this.isCheckoutDraftClearing(entry.draft.sourceId)) {
      return false;
    }
    if (accepted ?? this.resolveCheckoutDraftMembershipStatus(entry.draft.sourceId, entry.record) === 'accepted') {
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
    return !this.requiresApprovalBeforePayment(entry.record, entry.draft);
  }

  protected readonly checkoutDraftMenuTrigger = computed<AppMenuTrigger>(() => {
    this.i18n.revision();
    const entries = this.checkoutDraftEntries();
    const count = entries.length;
    const changedCount = entries.reduce((count, entry) => count + Number(entry.draft.basketChanged === true), 0);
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
      const visual = this.checkoutDraftMenuVisual(entry);
      return {
        id: `checkout-draft-${entry.draft.sourceId}`,
        label: entry.draft.eventTitle,
        description: [
          this.checkoutDraftTimeframeLabel(entry),
          `${itemCount} elem · ${entry.draft.currency} ${entry.draft.totalAmount.toFixed(2)}`
        ].join('\n'),
        detail: clearing ? 'Releasing...' : visual.label,
        icon: visual.icon,
        kind: 'action',
        palette: visual.palette,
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
    const groups = new Set<string>();
    let hasSubEvent = false;
    for (const item of draft.basketItems ?? []) {
      if (item.resultState === 'deleted' || item.resultState === 'succeeded') continue;
      if (item.kind === 'sub_event') hasSubEvent = true;
      else groups.add(this.checkoutDraftBasketItemGroupKey(item));
    }
    return groups.size || (hasSubEvent ? 1 : draft.lineItems.length);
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
    return ActivityEventDetailDTO.checkoutBasketResultState({ items: draft.basketItems }) ?? 'pending';
  }

  protected async openCheckoutDraftForm(entry: CheckoutDraftEntry, event?: {
    stopPropagation?: () => void;
    preventDefault?: () => void;
  }): Promise<void> {
    this.stopDomEvent(event);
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
    await this.restoreCheckoutDraft({ draft, record: null }, true);
  }

  private async clearCheckoutDraft(draft: EventCheckoutDraft): Promise<void> {
    const { userId: activeUserId, sourceId } = draft;
    if (activeUserId !== this.activeUserId() || this.isCheckoutDraftClearing(sourceId)) return;
    this.checkoutDraftReleaseSourceIds.update(ids => new Set(ids).add(sourceId));
    this.cdr.markForCheck();
    try {
      const slotSourceId = draft.basketItems.find(item => item.slotSourceId?.trim())?.slotSourceId?.trim() ?? null;
      const leaveResult = await this.eventsService.leaveEvent(activeUserId, sourceId, {
        slotSourceId,
        removeMembershipOnly: true,
        checkoutState: 'cancelled',
        checkoutResultState: 'deleted',
        checkoutSessionId: draft.checkoutSessionId ?? null
      });
      if (activeUserId !== this.activeUserId()) return;
      if (leaveResult?.sourceId !== sourceId
          || (leaveResult.changed === false && leaveResult.reason !== 'already-applied')
          || leaveResult.membershipStatus === 'unchanged') {
        throw new Error('Unable to leave event.');
      }
      if (leaveResult.changed !== false) {
        this.signalEventExploreCounterDelta(activeUserId, leaveResult.counterDelta ?? null);
      }
      // Both leave endpoints return the parent totals, including for an already-applied cancellation.
      this.activityStore.emitActivityMembersSync({
        id: sourceId,
        acceptedMembers: leaveResult.acceptedMembers,
        pendingMembers: leaveResult.pendingMembers,
        capacityTotal: leaveResult.capacityTotal,
        full: leaveResult.full,
        currentUserMembershipStatus: 'trashed',
        viewerMembershipRemoved: true
      });
      this.activitiesStore.emitActivityEventRemoval(sourceId);
      this.eventCheckoutDraftStore.clear(activeUserId, sourceId);
      this.locallyTrackedMembershipSourceIds.delete(sourceId);
    } finally {
      if (this.activeUserId() === activeUserId) {
        this.checkoutDraftReleaseSourceIds.update(ids => {
          const remaining = new Set(ids);
          remaining.delete(sourceId);
          return remaining;
        });
        this.cdr.markForCheck();
      }
    }
  }

  private requestClearCheckoutDraft(
    entry: CheckoutDraftEntry,
    event?: { stopPropagation?: () => void; preventDefault?: () => void }
  ): void {
    this.stopDomEvent(event);
    const { draft } = entry;
    if (this.isCheckoutDraftClearing(draft.sourceId)) return;
    const visual = this.checkoutDraftMenuVisual(entry);
    const confirmLabel = visual.label === 'waiting.list'
      ? 'Leave waitlist'
      : visual.label === 'event.editor.checkout.waiting.approval'
        ? 'Cancel request'
        : visual.label === 'event.checkout.ready.for.payment' || visual.label === 'event.checkout.payment.in.progress'
          ? 'Cancel payment'
          : 'Clear basket';
    this.dialogStore.open({
      title: `${confirmLabel}?`,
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
    const page = await this.activitiesService.loadExplore({
      ...query, filters: this.exploreFilters(query.filters)
    });
    if (!current()) throw new DOMException('Explore closed', 'AbortError');
    this.eventCheckoutDraftStore.reconcileExpiredEventDrafts(userId, page.items);
    const viewer = userId.trim();
    for (const record of page.items) {
      if (viewer) this.restoreServerCheckoutDraft(viewer, record);
      if (record.exploreSortKey) this.eventExploreSortKeys.set(record.id, record.exploreSortKey);
    }
    return page;
  }

  private restoreServerCheckoutDraft(activeUserId: string, record: ActivityEventRecord): void {
    if (record.checkoutResultState === 'deleted') {
      this.eventCheckoutDraftStore.clear(activeUserId, record.id);
      return;
    }
    const basket = record.checkoutBasket;
    if (!basket?.items.length || basket.userId !== activeUserId || basket.sourceId !== record.id) return;
    if (record.checkoutResultState !== 'pending' && record.checkoutResultState !== 'failed') return;
    const draft = this.eventCheckoutDraftStore.read(activeUserId, record.id);
    if (draft && (draft.checkoutState !== 'approval-pending' || draft.basketChanged)) return;
    this.eventCheckoutDraftStore.save({
      userId: activeUserId,
      sourceId: record.id,
      eventTitle: record.title,
      eventTimeframe: record.timeframe,
      slotSourceId: basket.slotSourceId?.trim() || null,
      selectedDateKey: basket.selectedDateKey?.trim() || null,
      optionalSubEventIds: basket.items
        .filter(item => item.kind === 'sub_event')
        .map(item => item.subEventId?.trim() ?? '')
        .filter(Boolean),
      acceptedPolicyIds: draft?.acceptedPolicyIds ?? [],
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
  }

  private eventExploreInfoCard(record: ActivityEventRecord, groupLabel: string | null) {
    const card = EventExploreInfoCardConverter.convert(record, {
      groupLabel,
      topicTones: this.topicTones,
      activeUserId: this.activeUserId(),
      state: 'default'
    });
    return { ...this.withEventExploreCheckoutMenuActions(card, record),
      selection: this.chatShare.selection(this.shareItem(record)) };
  }

  protected shareItem(record: ActivityEventRecord) {
    return { kind: 'event' as const, entityId: record.id, title: record.title, ownerUserId: this.activeUserId() };
  }

  private withEventExploreCheckoutMenuActions(
    card: ReturnType<typeof EventExploreInfoCardConverter.convert>,
    record: ActivityEventRecord
  ): typeof card {
    const activeUserId = this.activeUserId().trim();
    if (!activeUserId || !this.trackableCheckoutDraft(record.id, activeUserId)) {
      return card;
    }
    return {
      ...card,
      menuActions: card.menuActions.map(actionId =>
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
    const list = this.eventExploreSmartList;
    if (!list) return null;
    if (!list.visibleItemByKey) return untracked(this.legacyVisibleRecords).get(normalizedSourceId) ?? null;
    return list.visibleItemByKey(`events:${normalizedSourceId}`)
      ?? list.visibleItemByKey(`hosting:${normalizedSourceId}`)
      ?? list.visibleItemByKey(`invitations:${normalizedSourceId}`)
      ?? null;
  }

  private patchEventExploreRecord(previous: ActivityEventRecord, next: ActivityEventRecord): void {
    patchVisibleRow(this.eventExploreSmartList, `${previous.type}:${previous.id}`, previous, next);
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
    const revision = this.exploreOpenRevision;
    await this.activitiesStore.ensureEventChatPopupLoaded();
    if (!this.isOpen || revision !== this.exploreOpenRevision || chat.ownerUserId !== this.activeUserId()) return;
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

  private filterValues({ followedOrganizers, ...filters }: EventExploreFilterDraft) {
    return followedOrganizers?.length
      ? { ...filters, followedOrganizerIds: followedOrganizers.map(member => member.userId) }
      : filters;
  }

  private exploreFilters(query?: Partial<EventExploreFeedFilters>): EventExploreFeedFilters {
    const filters = this.filterValues(this.eventExploreFilters());
    return {
      userId: this.activeUserId(),
      order: query?.order ?? this.eventExploreOrder(),
      view: query?.view ?? this.eventExploreView(),
      ...filters,
      followedOnly: filters.followedOnly === true,
      topic: EventExploreInfoCardConverter.normalizeTopic(filters.topic)
    };
  }

  private syncEventExploreQuery(): void {
    this.eventExploreSmartListQuery = { filters: this.exploreFilters() };
  }

  private applyActivityMembersSyncState(sync: ActivityMembersSyncState): void {
    const changed = this.isOpen && this.applyVisibleEventExploreMembersSync(sync);
    if (this.isOpen && sync.checkoutResultState === 'succeeded') {
      void this.restorePaidCheckoutEventExploreRecord(sync.id);
    }
    if (changed) {
      this.cdr.markForCheck();
    }
  }

  private applyActivityEventSave(sync: ActivityEventDTO): void {
    const dto = sync;
    const userJoinedEvent = this.locallyTrackedMembershipSourceIds.has(sync.id);
    if (!this.eventExploreSmartList) return;
    const existing = this.visibleEventExploreRecordById(sync.id);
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

      this.patchEventExploreRecord(existing, {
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
      });
      this.cdr.markForCheck();
      return;
    }

    if (!this.isOpen || userJoinedEvent) {
      return;
    }
    if (this.checkoutDraftReleaseSourceIds().has(sync.id.trim())) {
      return;
    }
    this.reloadEventExploreSmartList();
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
    const existingMember = this.activityMembersService.peekMembersByOwner({ ownerType: 'event', ownerId: record.id })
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

  private trackableCheckoutDraft(sourceId: string, userId: string): EventCheckoutDraft | null {
    const draft = this.eventCheckoutDraftStore.read(userId, sourceId);
    return this.isTrackableCheckoutDraft(draft) ? draft : null;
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
    const userId = this.activeUserId();
    this.eventCheckoutDialogStore.open({
      mode: 'join',
      userId,
      record,
      requiresApprovalBeforePayment: this.requiresApprovalBeforePayment(record),
      approvalGranted: dialogOptions.approvalGranted,
      pendingReason,
      busyConfirmLabel: this.eventExploreJoinBusyLabel(record, dialogOptions),
      failureMessage: this.eventExploreJoinFailureMessage(record, dialogOptions),
      onSubmit: selection => this.submitEventExploreJoinRequest(record, userId, selection)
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
    activeUserId: string,
    selection?: ActivityContracts.EventCheckoutSelection | null
  ): Promise<void> {
    if (!activeUserId || activeUserId !== this.activeUserId()) return;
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
    const current = this.visibleEventExploreRecordById(record.id) ?? record;
    if (!checkoutUpdateRequested && this.eventExploreMembershipStatus(current, activeUserId) !== 'none') return;

    const full = this.isEventExploreSelectionFull(current, selection);
    const pendingReason = selection?.pendingReason ?? (full ? 'waitlist' : null);
    const isAcceptedBooking = !full && (selection?.bookingConfirmed === true
      || (!selection && current.ticketing === true && !this.shouldUseCheckoutFlow(current)));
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
    if (this.activeUserId() !== activeUserId) return;
    if (joinResult?.reason === 'tournament-registration-closed') {
      throw new Error('event.tournament.registration.closed.message');
    }
    if (!joinResult || (joinResult.membershipStatus === 'unchanged' && !checkoutUpdateRequested)) {
      throw new Error(this.eventExploreJoinFailureMessage(record));
    }
    const visible = this.visibleEventExploreRecordById(record.id);
    const latest = visible ?? current;
    const next = { ...latest, full: joinResult.full };
    const status = joinResult.membershipStatus;
    if (status === 'accepted' || status === 'pending') {
      const accepted = status === 'accepted';
      // Slot counts belong to the selected occurrence. Only the viewer's change applies to the parent.
      if (joinResult.slotSourceId && joinResult.slotSourceId !== record.id) {
        const previous = this.eventExploreMembershipStatus(latest, activeUserId);
        next.acceptedMembers = Math.max(0, latest.acceptedMembers + Number(accepted) - Number(previous === 'accepted'));
        next.pendingMembers = Math.max(0, latest.pendingMembers + Number(!accepted) - Number(previous === 'pending'));
      } else {
        next.acceptedMembers = joinResult.acceptedMembers;
        next.pendingMembers = joinResult.pendingMembers;
        next.capacityTotal = joinResult.capacityTotal;
      }
      next.currentUserMembershipStatus = status;
      next.pendingReason = accepted ? null : joinResult.pendingReason ?? pendingReason;
      const withViewer = (ids: string[] = [], include: boolean) => {
        if (ids.includes(activeUserId) === include) return ids;
        return include ? [...ids, activeUserId] : ids.filter(id => id !== activeUserId);
      };
      next.acceptedMemberUserIds = withViewer(latest.acceptedMemberUserIds, accepted);
      next.pendingMemberUserIds = withViewer(latest.pendingMemberUserIds, !accepted);
      next.pendingRequestMemberUserIds = withViewer(latest.pendingRequestMemberUserIds, !accepted);
      next.invitedMemberUserIds = withViewer(latest.invitedMemberUserIds, false);
    }
    this.locallyTrackedMembershipSourceIds.add(record.id);
    if (visible) {
      if (next.full && this.eventExploreFilters().openSpotsOnly) this.removeVisibleEventExploreRecord(visible);
      else this.patchEventExploreRecord(visible, next);
    }
    this.activitiesStore.emitActivityEventSaveResult(
      this.buildActivityEventDetailDTO(next, joinResult.paymentSessionId ?? selection?.paymentSessionId ?? null)
    );
    this.signalEventExploreCounterDelta(activeUserId, joinResult.counterDelta ?? null);
    this.cdr.markForCheck();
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
    const currentRecord = this.visibleEventExploreRecordById(sync.id);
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
    this.patchEventExploreRecord(currentRecord, {
      ...currentRecord,
      acceptedMembers: Math.max(0, Math.trunc(Number(currentRecord.acceptedMembers) || 0) + acceptedMemberDelta),
      pendingMembers: Math.max(0, Math.trunc(Number(currentRecord.pendingMembers) || 0) + pendingMemberDelta),
      capacityTotal: currentRecord.capacityTotal,
      full: sync.full ?? currentRecord.full,
      ...(sync.currentUserMembershipStatus ? { currentUserMembershipStatus: sync.currentUserMembershipStatus } : {}),
      ...(sync.viewerMembershipRemoved ? {
        checkoutBasket: null,
        checkoutResultState: 'deleted' as const,
        pendingReason: null
      } : {})
    });
    return true;
  }

  private removeVisibleEventExploreRecord(record: ActivityEventRecord): void {
    this.eventExploreSmartList?.removeVisibleItemByIdentity(`${record.type}:${record.id}`, { totalDelta: -1 });
  }

  private restoreVisibleEventExploreRecord(record: ActivityEventRecord): void {
    if (!this.isOpen || !this.eventExploreSmartList || !this.shouldShowRestoredEventExploreRecord(record)) {
      return;
    }
    const existing = this.visibleEventExploreRecordById(record.id);
    if (existing) {
      this.patchEventExploreRecord(existing, record);
      return;
    }
    this.eventExploreSmartList.reinsertVisibleItem(record, {
      totalDelta: 1,
      loadedRange: 'before-or-within'
    });
  }

  private async restorePaidCheckoutEventExploreRecord(sourceId: string): Promise<void> {
    const activeUserId = this.activeUserId().trim();
    const normalizedSourceId = sourceId.trim();
    if (!this.isOpen || !activeUserId || !normalizedSourceId) {
      return;
    }
    const revision = this.exploreOpenRevision;
    const visible = this.visibleEventExploreRecordById(normalizedSourceId);
    const record = this.eventsService.peekKnownRecordById(activeUserId, normalizedSourceId)
      ?? await this.eventsService.queryKnownRecordById(activeUserId, normalizedSourceId);
    if (!record || !this.isOpen || revision !== this.exploreOpenRevision || activeUserId !== this.activeUserId().trim()
      || visible !== this.visibleEventExploreRecordById(normalizedSourceId)) {
      return;
    }
    this.restoreVisibleEventExploreRecord(record);
    this.cdr.markForCheck();
  }

  private shouldShowRestoredEventExploreRecord(record: ActivityEventRecord): boolean {
    if (this.eventExploreFilters().followedOnly && (!this.followingStore.followedIds().has(record.creatorUserId)
      || this.selectedOrganizers()?.has(record.creatorUserId) === false)) return false;
    if (this.eventExploreFilters().mode && record.mode !== this.eventExploreFilters().mode) return false;
    if (this.eventExploreFilters().friendsOnly) {
      return false;
    }
    if (this.eventExploreFilters().openSpotsOnly && this.isEventExploreRecordFull(record)) {
      return false;
    }
    const selectedTopic = EventExploreInfoCardConverter.normalizeTopic(this.eventExploreFilters().topic);
    if (selectedTopic && !record.topics.some(topic => EventExploreInfoCardConverter.normalizeTopic(topic) === selectedTopic)) {
      return false;
    }
    return true;
  }

  private eventExploreRecordLocalSortKey(record: ActivityEventRecord): SmartListLocalSortKey {
    // Retain the owning query's order, including grouping and tie breakers.
    // The retained key also positions a checkout record reinserted into this list.
    const key = this.eventExploreSortKeys.get(record.id) ?? record.exploreSortKey;
    return [...(key ?? [Number.MAX_SAFE_INTEGER]), record.id];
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
    paymentSessionId: string | null = null
  ): ActivityEventDTO {
    const detail = new ActivityEventDetailDTO().apply({
      userId: this.activeUserId(),
      adminIds: record.adminIds,
      full: record.full,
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
      acceptedMembers: record.acceptedMembers,
      pendingMembers: record.pendingMembers,
      capacityTotal: record.capacityTotal,
      acceptedMemberUserIds: record.acceptedMemberUserIds,
      pendingMemberUserIds: record.pendingMemberUserIds,
      pendingRequestMemberUserIds: record.pendingRequestMemberUserIds,
      invitedMemberUserIds: record.invitedMemberUserIds,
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
      pendingReason: record.pendingReason,
      topics: record.topics,
      subEvents: record.subEvents,
      mode: record.mode,
      paymentSessionId
    });
    return { ...detail, currentUserMembershipStatus: record.currentUserMembershipStatus, watched: record.watched };
  }

  private stopDomEvent(event?: { stopPropagation?: () => void; preventDefault?: () => void } | null): void {
    event?.preventDefault?.();
    event?.stopPropagation?.();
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

}
