import { RowViewPipe } from '../../../../shared/ui/converters/row-view.pipe';
import { MOBILE_VIEWPORT_QUERY } from '@fssrepository/myscoutee-components/foundation';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { secureRandomUuid } from '@fssrepository/myscoutee-base/app/shared/core/common/secure-random';
import { I18nPipe } from '@fssrepository/myscoutee-components';
import {
  UiDateUtils,
  type AppMenuItem,
  type AppMenuItemSelectEvent,
  type AppMenuPalette,
  type AppMenuTrigger,
  AppMenuComponent,
  PopupComponent,
  type PopupModel,
  type CardMenuAction,
  type CardMenuActionEvent,
  type CardMenuRequestEvent,
  type InfoCardData,
  InfoCardComponent,
  SmartListComponent,
  type DateInputModel,
  type DateInputRangeValue,
  type DateInputValue,
  type ListQuery,
  type PageResult,
  type SmartListConfig,
  type SmartListLoadPage,
  type SmartListStateChange,
  DialogStore
} from '@fssrepository/myscoutee-components';

import { ChatShareStore } from '../../../../shared/ui/context/stores/chat/chat-share.store';
import {
  CommonModule
} from '@angular/common';
import {
  input,
  signal,
  Component,
  DoCheck,
  HostListener,
  ViewChild,
  ViewEncapsulation,
  computed,
  effect,
  inject,
  untracked,
  ChangeDetectionStrategy
} from '@angular/core';
import {
  FormsModule
} from '@angular/forms';
import {
  MatIconModule
} from '@angular/material/icon';
import {
  from
} from 'rxjs';

import {
  AssetInfoCardConverter
} from '../../../../shared/ui/converters/asset/asset-info-card.converter';
import {
  ChatPopupHeaderContextConverter
} from '../../../../shared/ui/converters/chat/chat-popup-header-context.converter';
import {
  ActivityUtils
} from '../../../../shared/core/base/activity-utils';
import {
  AssetCardBuilder
} from '../../../../shared/core/base/builders/assets/asset-card.builder';
import {
  AssetDefaultsBuilder
} from '../../../../shared/core/base/builders/assets/asset-defaults.builder';
import {
  PricingBuilder
} from '../../../../shared/core/base/builders/payments/pricing.builder';
import {
  ActivityResourceBuilder
} from '../../../../shared/core/base/builders/events/activity-resource.builder';
import {
  ActivityResourcesService
} from '../../../../shared/core/base/services/events/activity-resources.service';
import {
  AssetsService as SharedAssetsService
} from '../../../../shared/core/base/services/assets/assets.service';
import {
  EventsService
} from '../../../../shared/core/base/services/events/events.service';
import {
  WorkspaceDeploymentConfigurationService
} from '../../../../shared/core/base/services/platform/workspace-deployment-configuration.service';
import {
  I18nService
} from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import {
  PaymentAuthorizationService
} from '../../../../shared/core/base/services/payments/payment-authorization.service';
import {
} from '../../../../shared/core/base/services/content/share-tokens.service';
import { WorkspaceUsersService } from '../../../../shared/core/base/services/accounts/workspace-users.service';
import type {
  UserDto
} from '../../../../shared/core/contracts/accounts/workspace-user.interface';
import {
  ActivityStore
} from '../../../../shared/ui/context/stores/activity/activity.store';
import {
  ActivitiesPopupStore,
  eventChatHeaderStateFromChat,
  eventChatPopupRequestFromChat
} from '../../../../shared/ui/context/stores/activity/activities-popup.store';

import {
  AssetStore
} from '../../../../shared/ui/context/stores/asset/asset.store';
import type {
  AssetEditorCheckoutState,
  AssetEditorRuntimeAssignmentState
} from '../../../../shared/ui/context/stores/asset/asset.store';
import {
  AssetPopupStore
} from '../../../../shared/ui/context/stores/asset/asset-popup.store';
import {
  AssetBorrowDraftStore,
  assetBorrowSelectionSignature,
  type AssetBorrowDraft
} from '../../../../shared/ui/context/stores/asset/asset-borrow-draft.store';
import {
  SubEventResourcePopupStore
} from '../../../../shared/ui/context/stores/event/sub-event-resource-popup.store';
import {
  WorkspaceProfileStore
} from '../../../../shared/ui/context/stores/profile/workspace-profile.store';
import type * as ActivityContracts from '../../../../shared/core/contracts/common/activity.interface';
import { RESOURCE_FILTER_PALETTES, resourceCardMenuItems } from '../resource-menu';
import * as AppConstants from '../../../../shared/core/common/workspace-constants';
import type * as AppDTOs from '../../../../shared/core/contracts';
import type * as ContractTypes from '../../../../shared/core/contracts';
import type { ChatDTO } from '@fssrepository/myscoutee-base/app/shared/core/contracts/chat/chat.interface';
import type {
  AssetExploreBorrowDialogState,
  AssetExploreBorrowPricingPreview,
  EventResourceAssetExploreOutletActionRequest,
  AssetExplorePopupState,
  ResourceAssetDTO,
  ResourceAssetViewState,
  ResourcePopupContext
} from '../../../../shared/ui/context/stores/event/sub-event-resource-popup.store';
import type {
  AssetExploreBorrowDialogViewState
} from '../asset-explore-borrow-dialog/event-resource-asset-explore-borrow-dialog.component';
import { WorkspaceUserProfileStore } from '../../../../shared/ui/context/stores/profile/workspace-user-profile.store';

interface AssetExploreSmartListFilters {
  revision?: number;
  contextKey?: string;
}

type AssetExploreOrder = 'availability' | 'lowest-price' | 'fewest-policies';

type AssetExploreOrderOption = {
  key: AssetExploreOrder;
  label: string;
  icon: string;
};

type AssetExploreMenuContext =
  | { menu: 'asset-explore-order'; order: AssetExploreOrder }
  | {
      menu: 'asset-explore-category';
      type: AppConstants.AssetType;
      category: AppConstants.AssetCategory;
    }
  | { menu: 'asset-explore-borrow-draft'; entry: AssetExploreBorrowDraftViewState }
  | {
      menu: 'asset-explore-card';
      card: ResourceAssetDTO;
      infoCard: InfoCardData;
      action: CardMenuAction;
    };

const AGGREGATE_PALETTES: Readonly<Record<AppConstants.AssetType, AppMenuPalette>> = {
  Transport: 'blue',
  Accommodation: 'teal',
  Supplies: 'orange'
};

const ASSET_EXPLORE_ORDER_OPTIONS: readonly AssetExploreOrderOption[] = [
  { key: 'availability', label: 'available.first', icon: 'inventory_2' },
  { key: 'lowest-price', label: 'lowest.price', icon: 'payments' },
  { key: 'fewest-policies', label: 'fewest.policies', icon: 'policy' }
] as const;

export interface AssetExplorePopupViewState {
  title: string;
  subtitle: string;
  type: AppConstants.AssetType;
  category: AppConstants.AssetCategory;
  categoryOptionsByType: typeof AppConstants.ASSET_DEFAULT_CATEGORY_OPTIONS_BY_TYPE;
  dateRange: DateInputRangeValue;
  dateRangeModel: DateInputModel;
  startDate: Date | null;
  endDate: Date | null;
  startTime: string;
  endTime: string;
  loading: boolean;
  error: string | null;
  cards: ResourceAssetDTO[];
}

interface AssetExploreBorrowDraftViewState {
  cardId: string;
  title: string;
  timeframe: string;
  quantity: number;
  availabilityLabel: string;
}

@Component({
  selector: 'app-event-resource-asset-explore',
  standalone: true,
  imports: [
    RowViewPipe,
    CommonModule,
    FormsModule,
    MatIconModule,
    AppMenuComponent,
    PopupComponent,
    InfoCardComponent,
    SmartListComponent, I18nPipe
  ],
  templateUrl: './event-resource-asset-explore.component.html',
  styleUrl: './event-resource-asset-explore.component.scss',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.Eager
})
export class EventResourceAssetExploreComponent implements DoCheck {
  private applyBorrowWindow(dialog: NonNullable<ReturnType<SubEventResourcePopupStore['assetExploreBorrowDialogRef']>>, card: ResourceAssetDTO, normalizedWindow: { startAtIso: string; endAtIso: string } | null): void {
    if (!normalizedWindow) {
      return;
    }
    const { startAtIso, endAtIso } = normalizedWindow;
    const availableQuantity = this.availableQuantityForWindow(card, startAtIso, endAtIso);
    if (startAtIso === dialog.startAtIso && endAtIso === dialog.endAtIso
      && availableQuantity === dialog.availableQuantity) return;
    const invalidated = this.invalidateBorrowCheckout(dialog);
    const quantity = EventResourceAssetExploreComponent.BORROW_QUANTITY;
    this.resourcePopupStore.assetExploreBorrowDialogRef.set({
      ...invalidated,
      startAtIso,
      endAtIso,
      availableQuantity,
      quantity,
      acceptedPolicyIds: [...invalidated.acceptedPolicyIds],
      error: this.borrowAvailabilityError(availableQuantity)
    });
    this.persistChangedBorrowDraft();
  }

  private static readonly BORROW_BASKET_TTL_MS = 10 * 60 * 1000;
  private static readonly BORROW_QUANTITY = 1;

  protected readonly resourcePopupStore = inject(SubEventResourcePopupStore);
  private readonly userProfileStore = inject(WorkspaceUserProfileStore);
  private readonly activityStore = inject(ActivityStore);
  private readonly activitiesStore = inject(ActivitiesPopupStore);
  private readonly activityResourcesService = inject(ActivityResourcesService);
  private readonly assetsService = inject(SharedAssetsService);
  private readonly eventsService = inject(EventsService);
  private readonly deploymentConfiguration = inject(WorkspaceDeploymentConfigurationService);
  private readonly paymentAuthorization = inject(PaymentAuthorizationService);
  private readonly usersService = inject(WorkspaceUsersService);
  private readonly assetStore = inject(AssetStore);
  private readonly assetPopupStore = inject(AssetPopupStore);
  private readonly assetBorrowDraftStore = inject(AssetBorrowDraftStore);
  private readonly dialogStore = inject(DialogStore);
  private readonly profileStore = inject(WorkspaceProfileStore);
  private readonly i18n = inject(I18nService);

  private lastCards?: readonly ResourceAssetDTO[];
  private indexedCards?: readonly ResourceAssetDTO[];
  private readonly cardPositions = new Map<string, number>();
  private lastContextKey = '';
  private listReady = false;
  private listVisibleCount = 0;
  private listTotal = 0;
  private lastAssetExploreOutletActionRequestId = 0;
  readonly parentZIndex = input(2530);

  protected readonly order = signal<AssetExploreOrder>('availability');
  protected readonly orderOptions = ASSET_EXPLORE_ORDER_OPTIONS;
  protected readonly assetViewOutletInputs = computed(() => ({
    view: this.assetView(),
    parentZIndex: this.assetExplorePopupZIndex()
  }));
  protected smartListQuery: Partial<ListQuery<AssetExploreSmartListFilters>> = {
    filters: {
      revision: 0,
      contextKey: ''
    }
  };

  @ViewChild('assetExploreSmartList')
  private smartList?: SmartListComponent<ResourceAssetDTO, AssetExploreSmartListFilters>;

  protected readonly smartListLoadPage: SmartListLoadPage<ResourceAssetDTO, AssetExploreSmartListFilters> = (
    query
  ) => from(this.loadSmartListPage(query));

  protected readonly smartListConfig: SmartListConfig<ResourceAssetDTO, AssetExploreSmartListFilters> = {
    pageSize: 10,
    initialPageSize: 20,
    defaultView: 'list',
    headerProgress: {
      enabled: true
    },
    emptyLabel: 'asset.explore.empty.title',
    emptyDescription: 'asset.explore.empty.description',
    showStickyHeader: true,
    groupBy: card => this.groupLabel(card),
    listLayout: 'card-grid',
    desktopColumns: 3,
    snapMode: 'mandatory',
    scrollPaddingTop: '2.6rem',
    stickyHeaderClass: 'asset-explore-sticky-header',
    containerClass: {
      'experience-card-list': true,
      'assets-card-list': true,
      'asset-explore-card-list': true
    },
    trackBy: (_index, card) => card.id
  };

  readonly popupViewState = computed<AssetExplorePopupViewState | null>(() => {
    const popup = this.resourcePopupStore.assetExplorePopupRef();
    const context = this.resourcePopupStore.popupContextRef();
    if (!popup || !context) {
      return null;
    }
    const stageLabel = this.subEventStageLabel(context.subEvent);
    const windowRange = this.defaultRange(context.subEvent);
    const dateRangeModel = this.assetExploreDateRangeModel(windowRange);
    return {
      title: `Explore - ${stageLabel}`,
      subtitle: this.popupSubtitle(),
      type: popup.type,
      category: popup.category,
      categoryOptionsByType: AppConstants.ASSET_DEFAULT_CATEGORY_OPTIONS_BY_TYPE,
      dateRange: {
        startAt: popup.startAtIso,
        endAt: popup.endAtIso,
        precision: 'date'
      },
      dateRangeModel,
      startDate: UiDateUtils.isoLocalDateTimeToDate(popup.startAtIso),
      endDate: UiDateUtils.isoLocalDateTimeToDate(popup.endAtIso),
      startTime: UiDateUtils.isoLocalTimePart(popup.startAtIso),
      endTime: UiDateUtils.isoLocalTimePart(popup.endAtIso),
      loading: popup.loading,
      error: popup.error,
      cards: popup.cards
    };
  });

  readonly borrowDialogViewState = computed<AssetExploreBorrowDialogViewState | null>(() => {
    this.i18n.revision();
    const dialog = this.resourcePopupStore.assetExploreBorrowDialogRef();
    const popup = this.resourcePopupStore.assetExplorePopupRef();
    const context = this.resourcePopupStore.popupContextRef();
    if (!dialog || !popup || !context) {
      return null;
    }
    const card = this.resolveCard(dialog.cardId);
    if (!card) {
      return null;
    }
    const timeframe = this.timeframeLabel(dialog.startAtIso, dialog.endAtIso);
    const pricing = this.resolveBorrowPricing(
      card,
      dialog.startAtIso,
      dialog.endAtIso,
      EventResourceAssetExploreComponent.BORROW_QUANTITY
    );
    const cancellationPolicy = PricingBuilder.compactPricingConfig(card.pricing, {
      context: 'asset',
      allowSlotFeatures: false
    }).cancellationPolicy;
    return {
      title: this.i18n.translateParams('asset.borrow.title', { asset: card.title }),
      subtitle: this.popupSubtitle(),
      timeframe,
      quantity: EventResourceAssetExploreComponent.BORROW_QUANTITY,
      availableQuantity: dialog.availableQuantity,
      dateRange: {
        startAt: dialog.startAtIso,
        endAt: dialog.endAtIso,
        precision: 'minute'
      },
      lineItems: [
        {
          id: `resource:${card.id}`,
          kind: 'resource',
          label: card.title,
          detail: timeframe || this.i18n.translate('asset.borrow.request'),
          amount: pricing.amount,
          currency: pricing.currency
        }
      ],
      totalAmount: pricing.amount,
      currency: pricing.currency,
      bookingStartAtIso: dialog.startAtIso,
      cancellationPolicy,
      policies: AssetCardBuilder.activeAssetPolicies(card).map(item => ({ ...item })),
      acceptedPolicyIds: [...dialog.acceptedPolicyIds],
      payable: pricing.amount > 0,
      paymentStep: dialog.paymentStep,
      submitLabel: pricing.amount > 0
        ? this.borrowSubmitLabel(dialog)
        : this.i18n.translate('asset.borrow.send.request'),
      busyLabel: pricing.amount > 0
        ? this.borrowBusyLabel(dialog)
        : this.i18n.translate('asset.borrow.sending.request'),
      busy: dialog.busy,
      error: dialog.error
    };
  });

  private readonly stageDrafts = computed(() => {
    const context = this.resourcePopupStore.popupContextRef();
    return context ? this.assetBorrowDraftStore.list(this.activeUser().id, context.subEvent.id) : [];
  });

  readonly borrowDraftsViewState = computed<AssetExploreBorrowDraftViewState[]>(() => {
    const popup = this.resourcePopupStore.assetExplorePopupRef();
    if (!popup) return [];
    return this.stageDrafts()
      .map(draft => {
        const candidate = this.resolveCard(draft.cardId);
        const card = candidate?.ownerUserId?.trim() === draft.ownerUserId ? candidate : null;
        return {
          cardId: draft.cardId,
          title: card?.title ?? draft.title,
          timeframe: this.timeframeLabel(draft.startAtIso || popup.startAtIso, draft.endAtIso || popup.endAtIso),
          quantity: draft.quantity,
          availabilityLabel: card ? this.availabilityLabel(this.availableQuantity(card)) : 'Unavailable for this time'
        };
      })
      .sort((left, right) => left.title.localeCompare(right.title) || left.cardId.localeCompare(right.cardId));
  });

  protected readonly chatShare = inject(ChatShareStore);

  constructor() {
    const guide = inject(ExplanationGuideService);
    const guideOpen = computed(() => this.popupViewState() !== null);
    effect(onCleanup => {
      if (guideOpen()) onCleanup(untracked(() => guide.registerContext('assets.explore')));
    });
    effect(() => {
      const completed = this.chatShare.completed();
      if (completed?.kind === 'asset' && completed.id === this.chatShare.session()?.id) {
        untracked(() => this.closeExplorePopup());
      }
    });
    effect(() => {
      if (this.assetView()) {
        void this.resourcePopupStore.ensureEventResourceAssetViewLoaded();
      }
    });

    effect(() => {
      const request = this.resourcePopupStore.eventResourceAssetExploreOutletActionRequest();
      if (!request || request.requestId <= this.lastAssetExploreOutletActionRequestId) {
        return;
      }
      this.lastAssetExploreOutletActionRequestId = request.requestId;
      untracked(() => this.handleAssetExploreOutletActionRequest(request));
    });

    effect(() => {
      const dialog = this.resourcePopupStore.assetExploreBorrowDialogRef();
      if (!dialog) {
        return;
      }
      if (dialog.scopeKey !== this.exploreScopeKey()) {
        untracked(() => this.dismissBorrowDialog(dialog));
        return;
      }
      untracked(() => this.syncBorrowCheckoutEditor(dialog));
    });
  }

  protected readonly assetExplorePopupZIndex = computed<number>(() => {
    const share = this.chatShare.session();
    return Math.max(this.parentZIndex(), share?.kind === 'asset' ? share.parentZIndex : 0) + 100;
  });

  protected readonly assetExplorePopupModel = computed<PopupModel<AssetExploreMenuContext> | null>(() => {
    this.i18n.revision();
    const explore = this.popupViewState();
    if (!explore) {
      return null;
    }
    return {
      title: explore.title,
      subtitle: explore.subtitle,
      ariaLabel: explore.title,
      closeAriaLabel: 'asset.explore.close.aria',
      closeOnBackdrop: true,
      size: 'wide',
      height: 'full',
      headerTone: 'accent',
      bodyLayout: 'fill',
      backdropTone: 'dim',
      headerControls: [
        {
          kind: 'menu',
          id: 'asset-explore-order',
          menuKind: 'select',
          trigger: this.orderMenuTrigger(),
          items: this.orderMenuItems(),
          panelAlign: 'end',
        },
        ...this.chatShare.controls<AssetExploreMenuContext>('asset')
      ],
      toolbarControls: [
        {
          kind: 'menu',
          id: 'asset-explore-category',
          menuKind: 'select',
          trigger: this.categoryMenuTrigger(explore),
          items: this.categoryMenuItems(explore),
          panelAlign: 'start',
        },
        {
          kind: 'date-input',
          id: 'asset-explore-date-range',
          align: 'end',
          model: explore.dateRangeModel,
          value: explore.dateRange
        }
      ],
      onClose: event => this.closeExplorePopup(event),
      onMenuSelect: event => this.onMenuSelect(event.itemSelect),
      onDateInputChange: event => this.onDateInputRangeChange(event.value)
    };
  });

  private handleAssetExploreOutletActionRequest(request: EventResourceAssetExploreOutletActionRequest): void {
    switch (request.kind) {
      case 'assetViewClose':
        this.closeAssetView(request.event);
        return;
      case 'borrowDialogClose':
        this.closeBorrowDialog(request.event);
        return;
      case 'borrowDialogBack':
        this.backToBorrowDetails(request.event);
        return;
      case 'borrowDateRangeChange':
        this.setBorrowDateRange(request.start, request.end);
        return;
      case 'borrowTimeChange':
        this.setBorrowTime(request.edge, request.value);
        return;
      case 'borrowQuantityChange':
        this.onBorrowQuantityChange(request.value);
        return;
      case 'borrowQuantityBlur':
        this.normalizeBorrowQuantityOnBlur(request.value);
        return;
      case 'borrowPolicyToggle':
        this.toggleBorrowPolicy(request.policyId);
        return;
      case 'borrowConfirm':
        this.confirmBorrow(request.event);
        return;
    }
  }

  ngDoCheck(): void {
    const explore = this.popupViewState();
    if (!explore) {
      this.resourcePopupStore.assetExploreAssetViewIdRef.set(null);
    }
    const cards = explore?.cards ?? [];
    const contextKey = explore
      ? [
          explore.title,
          explore.subtitle,
          this.queryKey()
        ].join(':')
      : '';
    // The popup publishes immutable pages. Scroll checks must not traverse requests.
    const previousCardCount = this.lastCards?.length ?? 0;
    const changed = this.lastCards !== explore?.cards;
    this.lastCards = explore?.cards;
    if (!explore && this.indexedCards) {
      this.indexedCards = undefined;
      this.cardPositions.clear();
    }

    if (contextKey !== this.lastContextKey) {
      this.lastContextKey = contextKey;
      this.listReady = false;
      this.listVisibleCount = 0;
      this.listTotal = 0;
      this.smartListQuery = {
        filters: {
          revision: Date.now(),
          contextKey
        }
      };
      return;
    }

    if (changed && explore && cards.length <= previousCardCount) {
      this.syncVisibleCards(cards, previousCardCount);
    }
  }

  @HostListener('window:keydown.escape', ['$event'])
  protected onEscapePressed(event: Event): void {
    const keyboardEvent = event as KeyboardEvent;
    if (keyboardEvent.defaultPrevented) {
      return;
    }
    if (this.borrowDialogViewState()) {
      keyboardEvent.preventDefault();
      keyboardEvent.stopPropagation();
      if (this.borrowDialogViewState()?.paymentStep) {
        this.backToBorrowDetails();
        return;
      }
      this.closeBorrowDialog();
      return;
    }
    if (this.assetView()) {
      keyboardEvent.preventDefault();
      keyboardEvent.stopPropagation();
      this.closeAssetView();
      return;
    }
    if (this.popupViewState()) {
      keyboardEvent.preventDefault();
      keyboardEvent.stopPropagation();
      this.closeExplorePopup();
    }
  }

  protected onSmartListStateChange(
    change: SmartListStateChange<ResourceAssetDTO, AssetExploreSmartListFilters>
  ): void {
    this.listVisibleCount = change.items.length;
    this.listTotal = change.total;
    this.listReady = !change.initialLoading;
  }

  protected readonly itemInfoCard = (card: ResourceAssetDTO, groupLabel: string | null): InfoCardData => {
    const available = this.availableQuantity(card);
    return { ...AssetInfoCardConverter.convert(this.toAssetDto(card), {
      variant: 'explore',
      groupLabel,
      availabilityLabel: this.availabilityLabel(available),
      canBorrow: available > 0,
      canReportOwner: this.canReportOwner(card)
    }), selection: this.chatShare.selection(this.shareItem(card)) };
  };

  protected shareItem(asset: ResourceAssetDTO) {
    return { kind: 'asset' as const, entityId: asset.id, title: asset.title, assetType: asset.type, ownerUserId: asset.ownerUserId };
  }

  protected openOwnerProfile(card: ResourceAssetDTO): void {
    const ownerUserId = `${card.ownerUserId ?? ''}`.trim();
    if (!ownerUserId) {
      return;
    }
    this.profileStore.openProfileView({ userId: ownerUserId, label: card.ownerName });
  }

  protected onMenuSelect(event: AppMenuItemSelectEvent<string, unknown>): void {
    if (this.chatShare.handleMenu(event)) return;
    const context = event.context as AssetExploreMenuContext | undefined;
    if (!context) {
      return;
    }
    if (context.menu === 'asset-explore-order') {
      this.selectOrder(context.order, event.sourceEvent);
      return;
    }
    if (context.menu === 'asset-explore-category') {
      event.sourceEvent.stopPropagation();
      this.selectCategory(context.type, context.category, event.sourceEvent);
      return;
    }
    if (context.menu === 'asset-explore-borrow-draft') {
      if (event.action === 'remove') {
        this.clearBorrowDraft(context.entry.cardId, event.sourceEvent);
        return;
      }
      this.continueBorrowDraft(context.entry.cardId, event.sourceEvent);
      return;
    }
    this.onCardMenuAction(context.card, {
      id: context.infoCard.id,
      actionId: context.action.id,
      action: context.action,
      card: context.infoCard
    });
  }

  protected orderMenuTrigger(): AppMenuTrigger {
    return {
      label: this.orderLabel(),
      icon: this.orderIcon(),
      ariaLabel: 'open.asset.explore.order',
      palette: this.orderPalette(this.order()),
      layout: 'pill'
    };
  }

  protected orderMenuItems(): readonly AppMenuItem<string, AssetExploreMenuContext>[] {
    return this.orderOptions.map(option => ({
      id: `asset-explore-order-${option.key}`,
      label: option.label,
      icon: option.icon,
      kind: 'radio',
      active: option.key === this.order(),
      checked: option.key === this.order(),
      palette: this.orderPalette(option.key),
      surface: 'tinted',
      context: { menu: 'asset-explore-order', order: option.key }
    }));
  }

  protected categoryMenuTrigger(explore: AssetExplorePopupViewState): AppMenuTrigger {
    const wholeType = !`${explore.category ?? ''}`.trim();
    return {
      label: wholeType
        ? AssetDefaultsBuilder.assetTypeLabel(explore.type)
        : AssetDefaultsBuilder.assetCategoryLabel(explore.category),
      icon: wholeType
        ? AssetDefaultsBuilder.assetTypeIcon(explore.type)
        : AssetDefaultsBuilder.assetCategoryIcon(explore.category),
      ariaLabel: 'open.asset.explore.category',
      palette: wholeType
        ? AGGREGATE_PALETTES[explore.type]
        : RESOURCE_FILTER_PALETTES[explore.type],
      layout: 'pill'
    };
  }

  protected categoryMenuItems(explore: AssetExplorePopupViewState): readonly AppMenuItem<string, AssetExploreMenuContext>[] {
    const selectedType = explore.type;
    const items: AppMenuItem<string, AssetExploreMenuContext>[] = [];
    for (const type of AppConstants.ASSET_TYPES) {
      const options = explore.categoryOptionsByType[type];
      if (options.length === 0) {
        continue;
      }
      items.push({
        id: `asset-explore-category-${type.toLowerCase()}`,
        label: AssetDefaultsBuilder.assetTypeLabel(type),
        icon: AssetDefaultsBuilder.assetTypeIcon(type),
        kind: 'branch',
        active: selectedType === type,
        palette: RESOURCE_FILTER_PALETTES[type],
        surface: 'tinted',
        items: [
          this.wholeAssetTypeMenuItem(type, explore),
          ...options.map(option => this.categoryMenuItem(type, option, explore))
        ]
      });
    }
    return items;
  }

  private categoryMenuItem(
    type: AppConstants.AssetType,
    option: AppConstants.AssetCategory,
    explore: AssetExplorePopupViewState
  ): AppMenuItem<string, AssetExploreMenuContext> {
    const active = explore.type === type && option === explore.category;
    return {
      id: `asset-explore-category-${option}`,
      label: AssetDefaultsBuilder.assetCategoryLabel(option),
      icon: AssetDefaultsBuilder.assetCategoryIcon(option),
      kind: 'radio',
      active,
      checked: active,
      showCheck: true,
      palette: RESOURCE_FILTER_PALETTES[type],
      surface: 'tinted',
      context: { menu: 'asset-explore-category', type, category: option }
    };
  }

  private wholeAssetTypeMenuItem(
    type: AppConstants.AssetType,
    explore: AssetExplorePopupViewState
  ): AppMenuItem<string, AssetExploreMenuContext> {
    const active = explore.type === type && !`${explore.category ?? ''}`.trim();
    return {
      id: `asset-explore-category-all-${type.toLowerCase()}`,
      label: `All ${AssetDefaultsBuilder.assetTypeLabel(type)}`,
      description: `Show every ${AssetDefaultsBuilder.assetTypeLabel(type).toLowerCase()} category`,
      icon: AssetDefaultsBuilder.assetTypeIcon(type),
      kind: 'radio',
      active,
      checked: active,
      showCheck: true,
      palette: AGGREGATE_PALETTES[type],
      surface: 'tinted',
      context: { menu: 'asset-explore-category', type, category: '' }
    };
  }

  protected selectOrder(order: AssetExploreOrder, event: Event): void {
    event.stopPropagation();
    this.order.set(order);
    const cards = this.popupViewState()?.cards ?? [];
    this.syncVisibleCards(cards, this.lastCards?.length ?? 0);
  }

  protected orderLabel(order: AssetExploreOrder = this.order()): string {
    return this.orderOptions.find(option => option.key === order)?.label ?? this.i18n.translate('available.first');
  }

  protected orderIcon(order: AssetExploreOrder = this.order()): string {
    return this.orderOptions.find(option => option.key === order)?.icon ?? 'inventory_2';
  }

  protected onDateInputRangeChange(value: DateInputValue): void {
    if (!this.isDateInputRangeValue(value)) {
      return;
    }
    this.setDateRange(
      UiDateUtils.isoLocalDateTimeToDate(value.startAt),
      UiDateUtils.isoLocalDateTimeToDate(value.endAt)
    );
  }

  protected openBorrowFromBadge(card: ResourceAssetDTO): void {
    if (this.availableQuantity(card) <= 0) {
      return;
    }
    this.openBorrowDialog(card);
  }

  protected onCardMenuAction(card: ResourceAssetDTO, event: CardMenuActionEvent<InfoCardData>): void {
    if (event.actionId === 'viewAsset') {
      this.openAssetView(card, new Event('click'));
      return;
    }
    if (event.actionId === 'contactOwner') {
      void this.openServiceChat(card, new Event('click'));
      return;
    }
    if (event.actionId === 'reportOwner') {
      this.reportOwner(card, new Event('click'));
      return;
    }
    if (event.actionId === 'borrowAsset') {
      this.openBorrowDialog(card, new Event('click'));
    }
  }

  protected borrowDrafts(): AssetExploreBorrowDraftViewState[] {
    return this.borrowDraftsViewState();
  }

  protected readonly borrowDraftCount = computed<number>(() => this.borrowDrafts().length);

  protected readonly borrowDraftMenuTrigger = computed<AppMenuTrigger>(() => {
    const count = this.borrowDraftCount();
    return {
      icon: 'shopping_basket',
      closeIcon: 'close',
      ariaLabel: count === 1 ? 'asset.borrow.basket.single.aria' : `Open borrow basket with ${count} requests`,
      counter: count,
      hideLabel: true,
      layout: 'icon',
      palette: 'orange'
    };
  });

  protected readonly borrowDraftMenuItems = computed<readonly AppMenuItem<string, AssetExploreMenuContext>[]>(() => {
    this.i18n.revision();
    return this.borrowDrafts().map(entry => ({
      id: `borrow-draft-${entry.cardId}`,
      label: entry.title,
      description: [
        entry.timeframe || 'Pending borrow window',
        `Quantity ${entry.quantity} · ${entry.availabilityLabel}`
      ].join('\n'),
      detail: this.borrowDraftMenuStatusLabel(entry),
      icon: 'assignment_return',
      kind: 'action',
      palette: this.borrowDraftMenuPalette(entry),
      surface: 'tinted',
      layout: 'pill',
      removable: true,
      removeIcon: 'close',
      removeAriaLabel: `Clear ${entry.title}`,
      context: { menu: 'asset-explore-borrow-draft', entry }
    }));
  });

  private borrowDraftMenuStatusLabel(entry: AssetExploreBorrowDraftViewState): string {
    return this.borrowDraftUnavailable(entry)
      ? this.i18n.translate('asset.borrow.review')
      : this.i18n.translate('asset.borrow.continue');
  }

  private borrowDraftMenuPalette(entry: AssetExploreBorrowDraftViewState): AppMenuPalette {
    return this.borrowDraftUnavailable(entry) ? 'amber' : 'orange';
  }

  private borrowDraftUnavailable(entry: AssetExploreBorrowDraftViewState): boolean {
    const availability = entry.availabilityLabel.trim().toLowerCase();
    return availability.startsWith('0 ') || availability.includes('unavailable');
  }

  protected continueBorrowDraft(cardId: string, event?: Event): void {
    event?.stopPropagation();
    this.resumeBorrowDraft(cardId, event);
  }

  protected readonly assetView = computed<ResourceAssetViewState | null>(() => {
    const viewId = `${this.resourcePopupStore.assetExploreAssetViewIdRef() ?? ''}`.trim();
    const context = this.resourcePopupStore.popupContextRef();
    if (!viewId || !context) {
      return null;
    }
    const card = this.resolveCard(viewId);
    if (!card) {
      return null;
    }
    const resourceCard = this.assetCardToResourceCard(card, context.subEvent.id);
    return {
      card: resourceCard,
      mode: 'view',
      source: this.cloneAsset(card)
    };
  });

  protected openAssetView(card: ResourceAssetDTO, event?: Event): void {
    event?.stopPropagation();
    this.resourcePopupStore.assetExploreAssetViewIdRef.set(null);
    this.resourcePopupStore.assetExploreBorrowDialogRef.set(null);
    void this.openReadonlyAssetEditor(card);
  }

  private async openReadonlyAssetEditor(card: ResourceAssetDTO): Promise<void> {
    const viewerUserId = `${this.activeUser().id ?? ''}`.trim();
    const generation = this.assetStore.openAssetEditorEdit({
      cardId: card.id,
      form: AssetCardBuilder.buildAssetFormFromCard(card),
      visibility: AssetCardBuilder.visibilityFromCard(card),
      loading: Boolean(viewerUserId),
      readOnly: true,
      parentZIndex: this.assetExplorePopupZIndex()
    });
    void this.assetPopupStore.ensureAssetPopupLoaded();
    if (!viewerUserId) {
      this.assetStore.setAssetEditorLoading(false);
      return;
    }
    try {
      const loadedCard = await this.assetsService.loadOwnedAssetDetailById(viewerUserId, card.id);
      if (!this.assetStore.isCurrentAssetEditorLoad(generation, card.id)) {
        return;
      }
      if (loadedCard && viewerUserId === this.activeUser().id.trim()) {
        this.assetStore.applyAssetEditorForm(
          loadedCard.id,
          AssetCardBuilder.visibilityFromCard(loadedCard),
          AssetCardBuilder.buildAssetFormFromCard(loadedCard)
        );
      }
      this.assetStore.setAssetEditorLoading(false);
    } catch {
      if (this.assetStore.isCurrentAssetEditorLoad(generation, card.id)) {
        this.assetStore.setAssetEditorLoading(false);
      }
    }
  }

  protected closeAssetView(event?: Event): void {
    event?.stopPropagation();
    this.resourcePopupStore.assetExploreAssetViewIdRef.set(null);
  }

  protected closeExplorePopup(event?: Event): void {
    if (this.chatShare.active('asset') && this.chatShare.busy()) return;
    this.chatShare.close('asset');
    event?.stopPropagation();
    this.resourcePopupStore.assetExploreAssetViewIdRef.set(null);
    if (this.resourcePopupStore.assetExploreOnlyRef()) {
      this.resourcePopupStore.closeResourcePopup();
      return;
    }
    this.resourcePopupStore.assetExploreBorrowDialogRef.set(null);
    this.resourcePopupStore.assetExplorePopupRef.set(null);
  }

  protected setDateRange(start: Date | null, end: Date | null): void {
    const popup = this.resourcePopupStore.assetExplorePopupRef();
    if (!popup) {
      return;
    }
    const dateUnchanged = (current: string, selected: Date | null): boolean => {
      if (!selected) {
        return true;
      }
      const previous = UiDateUtils.isoLocalDateTimeToDate(current);
      return previous !== null
        && previous.getFullYear() === selected.getFullYear()
        && previous.getMonth() === selected.getMonth()
        && previous.getDate() === selected.getDate();
    };
    if (dateUnchanged(popup.startAtIso, start) && dateUnchanged(popup.endAtIso, end)) {
      return;
    }
    this.resourcePopupStore.assetExplorePopupRef.set(this.resolvePopupState({
      ...popup,
      startAtIso: UiDateUtils.applyDatePartToIsoLocal(popup.startAtIso, start),
      endAtIso: UiDateUtils.applyDatePartToIsoLocal(popup.endAtIso, end)
    }));
  }

  private assetExploreDateRangeModel(bounds: { startAtIso: string; endAtIso: string }): DateInputModel {
    return {
      mode: 'range',
      precision: 'date',
      valueFormat: 'iso-date-time',
      range: {
        layout: 'compact',
        bounds: {
          start: bounds.startAtIso,
          end: bounds.endAtIso
        },
        start: {
          placeholder: 'start.date',
          min: bounds.startAtIso,
          max: bounds.endAtIso
        },
        end: {
          placeholder: 'end.date',
          min: bounds.startAtIso,
          max: bounds.endAtIso
        }
      }
    };
  }

  private isDateInputRangeValue(value: DateInputValue): value is DateInputRangeValue {
    return !!value
      && typeof value === 'object'
      && 'startAt' in value
      && 'endAt' in value;
  }

  protected setBorrowDateRange(start: Date | null, end: Date | null): void {
    const dialog = this.resourcePopupStore.assetExploreBorrowDialogRef();
    if (!dialog?.borrowWindow || dialog.busy) {
      return;
    }
    const card = this.resolveCard(dialog.cardId);
    if (!card) {
      return;
    }
    const normalizedWindow = this.normalizeBorrowSelectionToWindow(
      start ? UiDateUtils.toIsoDateTimeLocal(start) : dialog.startAtIso,
      end ? UiDateUtils.toIsoDateTimeLocal(end) : dialog.endAtIso,
      dialog.borrowWindow
    );
    this.applyBorrowWindow(dialog, card, normalizedWindow);
  }

  protected setBorrowTime(edge: 'start' | 'end', value: string): void {
    const dialog = this.resourcePopupStore.assetExploreBorrowDialogRef();
    if (!dialog?.borrowWindow || dialog.busy) {
      return;
    }
    const card = this.resolveCard(dialog.cardId);
    if (!card) {
      return;
    }
    const normalizedWindow = this.normalizeBorrowSelectionToWindow(
      edge === 'start' ? UiDateUtils.applyTimePartToIsoLocal(dialog.startAtIso, value) : dialog.startAtIso,
      edge === 'end' ? UiDateUtils.applyTimePartToIsoLocal(dialog.endAtIso, value) : dialog.endAtIso,
      dialog.borrowWindow
    );
    this.applyBorrowWindow(dialog, card, normalizedWindow);
  }

  protected onBorrowQuantityChange(value: number | string): void {
    const dialog = this.resourcePopupStore.assetExploreBorrowDialogRef();
    if (!dialog || dialog.busy) {
      return;
    }
    void value;
    this.resourcePopupStore.assetExploreBorrowDialogRef.set({
      ...dialog,
      quantity: EventResourceAssetExploreComponent.BORROW_QUANTITY,
      error: this.borrowAvailabilityError(dialog.availableQuantity)
    });
  }

  protected normalizeBorrowQuantityOnBlur(value: number | string): void {
    this.onBorrowQuantityChange(value);
  }

  protected toggleBorrowPolicy(policyId: string): void {
    const dialog = this.resourcePopupStore.assetExploreBorrowDialogRef();
    if (!dialog || dialog.busy) {
      return;
    }
    const acceptedPolicyIds = AssetCardBuilder.toggleOptionalAssetPolicy(
      this.resolveCard(dialog.cardId), policyId, dialog.acceptedPolicyIds
    );
    if (!acceptedPolicyIds) return;
    const invalidated = this.invalidateBorrowCheckout(dialog);
    this.resourcePopupStore.assetExploreBorrowDialogRef.set({
      ...invalidated,
      acceptedPolicyIds,
      error: null
    });
    this.persistChangedBorrowDraft();
  }

  protected backToBorrowDetails(event?: Event): void {
    event?.stopPropagation();
    const dialog = this.resourcePopupStore.assetExploreBorrowDialogRef();
    if (!dialog || dialog.busy || !dialog.paymentStep) {
      return;
    }
    this.resourcePopupStore.assetExploreBorrowDialogRef.set({
      ...dialog,
      paymentStep: false,
      error: null
    });
  }

  private canSubmitBorrow(
    card: ResourceAssetDTO,
    dialog: AssetExploreBorrowDialogState,
    pricing: AssetExploreBorrowPricingPreview
  ): boolean {
    if (dialog.busy || dialog.availableQuantity <= 0) return false;
    if (!AssetCardBuilder.hasRequiredAssetPolicies(card, dialog.acceptedPolicyIds)) return false;
    if (
      dialog.paymentStep
      && !this.cashOnly()
      && pricing.amount > 0
      && !dialog.paymentMethod
    ) {
      return false;
    }
    const borrowWindow = dialog.borrowWindow;
    return borrowWindow !== null
      && this.isBorrowSelectionWithinWindow(dialog.startAtIso, dialog.endAtIso, borrowWindow);
  }

  private readonly exploreScopeKey = computed(() => {
    const context = this.resourcePopupStore.popupContextRef();
    const popup = this.resourcePopupStore.assetExplorePopupRef();
    const userId = this.activeUser().id.trim();
    return context && userId && popup?.subEventId === context.subEvent.id
      ? JSON.stringify([userId, context.ownerId, context.groupId, context.subEvent.id])
      : '';
  });

  private isCurrentBorrow(dialog: AssetExploreBorrowDialogState): boolean {
    return this.resourcePopupStore.assetExploreBorrowDialogRef() === dialog && dialog.scopeKey === this.exploreScopeKey();
  }

  protected confirmBorrow(event?: Event): void {
    event?.stopPropagation();
    const dialog = this.resourcePopupStore.assetExploreBorrowDialogRef();
    const popup = this.resourcePopupStore.assetExplorePopupRef();
    const context = this.resourcePopupStore.popupContextRef();
    if (!dialog || dialog.busy || !popup || !context) {
      return;
    }
    if (!this.isCurrentBorrow(dialog)) {
      this.dismissBorrowDialog(dialog);
      return;
    }
    const card = this.resolveCard(dialog.cardId);
    if (!card) {
      this.resourcePopupStore.assetExplorePopupRef.set({
        ...popup,
        error: this.i18n.translate('asset.borrow.error.no.longer.available')
      });
      this.resourcePopupStore.assetExploreBorrowDialogRef.set(null);
      return;
    }
    const availableQuantity = this.availableQuantityForWindow(card, dialog.startAtIso, dialog.endAtIso);
    const quantity = EventResourceAssetExploreComponent.BORROW_QUANTITY;
    const availabilityError = this.borrowAvailabilityError(availableQuantity);
    if (availabilityError) {
      const invalidated = this.invalidateBorrowCheckout(dialog);
      this.resourcePopupStore.assetExploreBorrowDialogRef.set({
        ...invalidated,
        availableQuantity,
        quantity,
        acceptedPolicyIds: [...invalidated.acceptedPolicyIds],
        error: availabilityError
      });
      return;
    }
    const pricing = this.resolveBorrowPricing(card, dialog.startAtIso, dialog.endAtIso, quantity);
    if (!this.canSubmitBorrow(card, dialog, pricing)) {
      return;
    }

    const activeUser = this.activeUser();
    let pending = { ...dialog, busy: true, error: null };
    const isCurrent = () => {
      if (this.isCurrentBorrow(pending)) return true;
      if (this.resourcePopupStore.assetExploreBorrowDialogRef() === pending) {
        this.dismissBorrowDialog(pending);
      }
      return false;
    };
    const paymentRequired = pricing.amount > 0;
    const onlinePayment = paymentRequired && !this.cashOnly();
    const timeframe = this.timeframeLabel(dialog.startAtIso, dialog.endAtIso);
    const lineItems: ActivityContracts.EventCheckoutLineItem[] = [
      {
        id: `resource:${card.id}`,
        kind: 'resource',
        label: card.title,
        detail: timeframe,
        amount: pricing.amount,
        currency: pricing.currency
      }
    ];
    const pricingSummaryRows: ActivityContracts.EventCheckoutPricingSummaryRow[] = pricing.rows.map(row => ({
      ...row
    }));
    const nowIso = new Date().toISOString();
    const expiresAtIso = new Date(
      Date.now() + EventResourceAssetExploreComponent.BORROW_BASKET_TTL_MS
    ).toISOString();
    const checkoutRequest = paymentRequired
      ? {
          userId: activeUser.id,
          sourceId: card.id,
          slotSourceId: null,
          optionalSubEventIds: [],
          assetSelections: [
            {
              subEventId: context.subEvent.id,
              resourceType: card.type
            }
          ],
          acceptedPolicyIds: [...dialog.acceptedPolicyIds],
          appliedPromoCodes: [],
          basketItems: [
            {
              id: `resource:${card.id}:${context.subEvent.id}`,
              kind: 'resource',
              sourceId: card.id,
              slotSourceId: null,
              subEventId: context.subEvent.id,
              resourceType: card.type,
              label: card.title,
              detail: lineItems[0].detail,
              amount: pricing.amount,
              currency: pricing.currency,
              quantity,
              status: 'confirmed',
              resultState: 'pending',
              pricingSummaryRows,
              createdAtIso: nowIso,
              updatedAtIso: nowIso,
              expiresAtIso
            }
          ],
          pricingSummaryRows,
          checkoutState: 'confirmed',
          lineItems,
          totalAmount: pricing.amount,
          currency: pricing.currency,
          paymentMethodId: onlinePayment ? dialog.paymentMethod?.id ?? null : null
        } satisfies ActivityContracts.EventCheckoutRequest
      : null;

    if (paymentRequired && !dialog.paymentStep) {
      if (this.borrowPaymentReviewStarted(dialog) && !this.borrowSelectionChanged(dialog)) {
        const nextDialog: AssetExploreBorrowDialogState = {
          ...dialog,
          checkoutSessionId: null,
          paymentStep: true,
          busy: false,
          error: null
        };
        this.resourcePopupStore.assetExploreBorrowDialogRef.set(nextDialog);
        this.saveBorrowDraft(activeUser.id, context.subEvent.id, nextDialog);
        return;
      }
      pending.checkoutSessionId = null;
      this.resourcePopupStore.assetExploreBorrowDialogRef.set(pending);
      void this.eventsService.saveCheckoutBasket(checkoutRequest!)
        .then(savedBasket => {
          if (!isCurrent()) return;
          if (!savedBasket) {
            throw new Error(this.i18n.translate('asset.borrow.error.checkout'));
          }
          const nextDialog: AssetExploreBorrowDialogState = {
            ...pending,
            checkoutSessionId: null,
            paymentStep: true,
            confirmedSelectionSignature: assetBorrowSelectionSignature(pending),
            expiresAtIso: savedBasket.expiresAtIso?.trim()
              || savedBasket.items.find(item => item.expiresAtIso?.trim())?.expiresAtIso?.trim()
              || expiresAtIso,
            busy: false,
            error: null
          };
          this.resourcePopupStore.assetExploreBorrowDialogRef.set(nextDialog);
          this.saveBorrowDraft(activeUser.id, context.subEvent.id, nextDialog);
        })
        .catch(error => {
          if (!isCurrent()) return;
          this.resourcePopupStore.assetExploreBorrowDialogRef.set({
            ...pending,
            busy: false,
            error: this.errorMessage(error, this.i18n.translate('asset.borrow.error.checkout'))
          });
        });
      return;
    }

    const providerWindow = onlinePayment
      ? this.paymentAuthorization.openProviderWindow()
      : null;
    let submittedRequestId: string | null = null;
    this.resourcePopupStore.assetExploreBorrowDialogRef.set(pending);
    const checkoutSessionPromise = onlinePayment
      ? this.eventsService.authorizeCheckout(checkoutRequest!)
      : Promise.resolve(null);

    void checkoutSessionPromise
      .then(async session => {
        if (!isCurrent()) return null;
        if (onlinePayment) {
          if (!session?.id) {
            throw new Error(this.i18n.translate('asset.borrow.error.payment'));
          }
          pending = { ...pending, checkoutSessionId: session.id };
          this.resourcePopupStore.assetExploreBorrowDialogRef.set(pending);
          this.saveBorrowDraft(activeUser.id, context.subEvent.id, pending);
          await this.paymentAuthorization.completeCustomerAction(
            session,
            activeUser.id,
            card.id,
            providerWindow
          );
          if (!isCurrent()) return null;
        }
        submittedRequestId = this.newBorrowRequestId(activeUser.id, card.id, context.subEvent.id);
        const nextRequest: AppDTOs.AssetMemberRequestDTO = {
          id: submittedRequestId,
          userId: activeUser.id,
          name: activeUser.name,
          initials: activeUser.initials,
          gender: activeUser.gender,
          status: 'pending',
          note: onlinePayment
            ? this.i18n.translate('asset.borrow.note.payment.approved')
            : paymentRequired
              ? this.i18n.translate('asset.borrow.note.cash.payment')
              : this.i18n.translate('asset.borrow.note.awaiting.owner'),
          requestKind: 'borrow',
          requestedAtIso: new Date().toISOString(),
          booking: this.bookingForRange(
            context.subEvent,
            context.ownerId,
            context.parentTitle,
            dialog.startAtIso,
            dialog.endAtIso,
            quantity,
            {
              totalAmount: pricing.amount,
              currency: pricing.currency,
              acceptedPolicyIds: dialog.acceptedPolicyIds,
              paymentSessionId: session?.id ?? dialog.checkoutSessionId ?? null,
              timeframe
            }
          )
        };
        const nextCard: ResourceAssetDTO = {
          ...card,
          quantity: AssetCardBuilder.storedQuantityValue(card),
          requests: [
            nextRequest,
            ...card.requests.filter(request => request.id !== nextRequest.id)
          ]
        };
        return this.assetsService.saveOwnedAsset(dialog.ownerUserId, this.toAssetDetailDto(nextCard));
      })
      .then(async savedCard => {
        if (!isCurrent()) return;
        if (!savedCard || savedCard.id !== card.id || savedCard.type !== card.type
          || savedCard.ownerUserId?.trim() !== dialog.ownerUserId) {
          throw new Error(this.i18n.translate('asset.borrow.error.send'));
        }
        const persistedState = await this.persistBorrowedAssetAssignment(context, savedCard);
        if (!isCurrent()) return;
        if (checkoutRequest) {
          await this.resourcePopupStore.reportAssetCheckout(
            this.eventsService, checkoutRequest, onlinePayment, pending.checkoutSessionId, 'succeeded'
          );
          if (!isCurrent()) return;
        }
        const persistedPopup = this.resourcePopupStore.assetExplorePopupRef()!;
        this.clearBorrowDraftState(activeUser.id, context.subEvent.id, pending.cardId);
        this.signalBorrowedAssetMemberDelta(
          context,
          savedCard,
          persistedState,
          submittedRequestId
        );
        this.attachBoughtAssetToSubEventLocally(context, savedCard, persistedState);
        const remainingAvailability = this.availableQuantityForWindow(
          savedCard,
          pending.startAtIso,
          pending.endAtIso
        );
        this.updateLoadedCard(persistedPopup, savedCard, remainingAvailability <= 0);
        this.dismissBorrowDialog(pending);
      })
      .catch(error => {
        if (!isCurrent()) return;
        if (checkoutRequest) {
          void this.resourcePopupStore.reportAssetCheckout(
            this.eventsService, checkoutRequest, onlinePayment, pending.checkoutSessionId, 'failed'
          );
        }
        this.resourcePopupStore.assetExploreBorrowDialogRef.set({
          ...pending,
          busy: false,
          error: this.errorMessage(error, this.i18n.translate('asset.borrow.error.send'))
        });
      })
      .finally(() => this.paymentAuthorization.closeProviderWindow(providerWindow));
  }

  protected closeBorrowDialog(event?: Event): void {
    event?.stopPropagation();
    const dialog = this.resourcePopupStore.assetExploreBorrowDialogRef();
    if (dialog?.busy) {
      return;
    }
    const context = this.resourcePopupStore.popupContextRef();
    const activeUserId = this.activeUser().id.trim();
    if (dialog && context && this.shouldPersistBorrowDraft(dialog, context.subEvent.id, activeUserId)) {
      this.saveBorrowDraft(activeUserId, context.subEvent.id, dialog);
    }
    this.dismissBorrowDialog(dialog);
  }

  private dismissBorrowDialog(dialog: AssetExploreBorrowDialogState | null): void {
    this.resourcePopupStore.assetExploreBorrowDialogRef.set(null);
    const checkout = this.assetStore.assetFormCheckout();
    if (checkout?.mode === 'borrow' && (!dialog || checkout.sourceId === dialog.cardId)) {
      this.assetStore.closeAssetEditor();
    }
  }

  private requestCancelBorrowLifecycle(event?: Event): void {
    event?.preventDefault();
    event?.stopPropagation();
    const dialog = this.resourcePopupStore.assetExploreBorrowDialogRef();
    if (!dialog || dialog.busy) {
      return;
    }
    const context = this.resourcePopupStore.popupContextRef();
    const activeUserId = this.activeUser().id.trim();
    const persistedDraft = context && activeUserId
      ? this.readBorrowDraft(activeUserId, context.subEvent.id, dialog.cardId, dialog.ownerUserId)
      : null;
    const lifecycleStarted = Boolean(
      dialog.confirmedSelectionSignature
      || dialog.checkoutSessionId
      || dialog.paymentStep
      || persistedDraft?.confirmedSelectionSignature
    );
    if (!lifecycleStarted) {
      this.dismissBorrowDialog(dialog);
      return;
    }
    const card = this.resolveCard(dialog.cardId);
    this.dialogStore.open({
      title: 'confirmation.cancel.borrow',
      message: card?.title ?? 'borrow',
      warningMessage: 'The current borrow basket will be cancelled and removed.',
      cancelLabel: 'back',
      confirmLabel: 'asset.borrow.cancel.action',
      busyConfirmLabel: 'Cancelling...',
      confirmTone: 'danger',
      confirmPalette: 'danger',
      failureMessage: 'asset.borrow.cancel.error',
      onConfirm: () => this.cancelBorrowLifecycle(dialog, context, activeUserId)
    });
  }

  private async cancelBorrowLifecycle(
    dialog: AssetExploreBorrowDialogState,
    context: ResourcePopupContext | null,
    activeUserId: string
  ): Promise<void> {
    if (!context || !activeUserId || !this.isCurrentBorrow(dialog)) {
      throw new Error('Unable to resolve the current borrow basket.');
    }
    const cancelledDraft = this.readBorrowDraft(activeUserId, context.subEvent.id, dialog.cardId, dialog.ownerUserId);
    await this.eventsService.updateCheckoutBasketState({
      userId: activeUserId,
      sourceId: dialog.cardId,
      slotSourceId: null,
      checkoutState: 'cancelled',
      resultState: 'deleted',
      checkoutSessionId: dialog.checkoutSessionId
    });
    if (cancelledDraft && this.readBorrowDraft(activeUserId, context.subEvent.id, dialog.cardId, dialog.ownerUserId) === cancelledDraft) {
      this.clearBorrowDraftState(activeUserId, context.subEvent.id, dialog.cardId);
    }
    if (this.isCurrentBorrow(dialog)) this.dismissBorrowDialog(dialog);
  }

  protected resumeBorrowDraft(cardId: string, event?: Event): void {
    event?.stopPropagation();
    const card = this.resolveCard(cardId);
    if (!card) {
      const popup = this.resourcePopupStore.assetExplorePopupRef();
      if (popup) {
        this.resourcePopupStore.assetExplorePopupRef.set({
          ...popup,
          error: 'This basket item is no longer available for the selected date range.'
        });
      }
      return;
    }
    this.openBorrowDialog(card, event);
  }

  protected clearBorrowDraft(cardId: string, event?: Event): void {
    event?.stopPropagation();
    const context = this.resourcePopupStore.popupContextRef();
    const activeUserId = this.activeUser().id.trim();
    if (!context || !activeUserId) {
      return;
    }
    this.clearBorrowDraftState(activeUserId, context.subEvent.id, cardId);
    if (this.resourcePopupStore.assetExploreBorrowDialogRef()?.cardId === cardId) {
      this.resourcePopupStore.assetExploreBorrowDialogRef.set(null);
    }
  }

  private async loadSmartListPage(
    query: ListQuery<AssetExploreSmartListFilters>
  ): Promise<PageResult<ResourceAssetDTO>> {
    const popup = this.resourcePopupStore.assetExplorePopupRef();
    if (!popup) {
      return {
        items: [],
        total: 0,
        nextCursor: null
      };
    }
    const page = Math.max(0, Math.trunc(Number(query.page) || 0));
    const pageSize = Math.max(1, Math.trunc(Number(query.pageSize) || 1));
    const basePageSize = Math.max(1, Math.trunc(Number(query.pageSize) || Number(this.smartListConfig.pageSize) || 1));
    const initialPageSize = this.initialPageSize(basePageSize);
    const size = page === 0 ? Math.max(pageSize, initialPageSize) : pageSize;
    const pageQuery: AppDTOs.AssetExplorePageQueryDTO = {
      ...this.queryFromPopup(popup),
      page,
      pageSize: size,
      cursor: query.cursor ?? null,
      order: this.order()
    };
    const requestKey = this.queryKey();
    try {
      const result = await this.assetsService.queryVisibleAssetsPage(pageQuery);
      const current = this.resourcePopupStore.assetExplorePopupRef();
      if (!current || this.queryKey() !== requestKey) {
        return {
          items: [],
          total: 0,
          nextCursor: null
        };
      }
      if (result.checkoutResultStates !== undefined) {
        this.assetBorrowDraftStore.reconcileServerCheckoutStates(
          this.activeUser().id,
          current.subEventId,
          result.items.map(card => card.id),
          result.checkoutResultStates
        );
      }
      const items = result.items.map(card => this.cloneAsset(card));
      this.mergeLoadedPage(current, items, pageQuery);
      return {
        items,
        total: result.total,
        nextCursor: result.nextCursor ?? null
      };
    } catch {
      const current = this.resourcePopupStore.assetExplorePopupRef();
      if (current && this.queryKey() === requestKey) {
        this.resourcePopupStore.assetExplorePopupRef.set({
          ...current,
          loading: false,
          error: current.cards.length > 0 ? null : 'Unable to load visible assets right now.'
        });
      }
      return {
        items: [],
        total: 0,
        nextCursor: null
      };
    }
  }

  private syncVisibleCards(cards: ResourceAssetDTO[], previousCardCount: number): void {
    if (!this.listReady || !this.smartList) {
      return;
    }
    const visibleCount = Math.max(this.listVisibleCount, this.smartList.itemsSnapshot().length);
    const allCardsWereVisible = visibleCount >= previousCardCount;
    const nextVisibleCount = allCardsWereVisible ? cards.length : Math.min(cards.length, visibleCount);
    const orderedCards = this.cardsForView(cards);
    this.smartList.replaceVisibleItems(orderedCards.slice(0, nextVisibleCount), {
      total: Math.max(orderedCards.length, this.listTotal)
    });
  }

  private mergeLoadedPage(
    popup: AssetExplorePopupState,
    items: readonly ResourceAssetDTO[],
    query: AppDTOs.AssetExplorePageQueryDTO
  ): void {
    const replace = Math.max(0, Math.trunc(Number(query.page) || 0)) === 0 && !`${query.cursor ?? ''}`.trim();
    const cards = replace ? [] : popup.cards.slice();
    if (replace) this.cardPositions.clear();
    else this.indexCards(popup.cards);
    items.forEach(card => {
      const index = this.cardPositions.get(card.id) ?? cards.length;
      this.cardPositions.set(card.id, index);
      cards[index] = this.cloneAsset(card);
    });
    this.indexedCards = cards;
    // SmartList already applies the page, including its cursor and server total.
    this.lastCards = cards;
    this.resourcePopupStore.assetExplorePopupRef.set({ ...popup, loading: false, error: null, cards });
  }

  private indexCards(cards: readonly ResourceAssetDTO[]): void {
    if (this.indexedCards === cards) return;
    this.cardPositions.clear();
    cards.forEach((card, index) => this.cardPositions.set(card.id, index));
    this.indexedCards = cards;
  }

  private updateLoadedCard(popup: AssetExplorePopupState, card: ResourceAssetDTO, remove = false): void {
    this.indexCards(popup.cards);
    const index = this.cardPositions.get(card.id);
    if (index === undefined) return;
    const cards = popup.cards.slice();
    if (remove) {
      cards.splice(index, 1);
      this.indexedCards = undefined;
      this.cardPositions.clear();
    } else {
      const next = this.cloneAsset(card);
      cards[index] = next;
      this.indexedCards = cards;
      if (this.listReady && this.smartList && this.lastCards === popup.cards) {
        const current = this.smartList.visibleItemByKey(card.id);
        if (current && this.sameListPosition(current, next)
          && this.smartList.patchVisibleItemByKey(card.id, () => next)) {
          this.lastCards = cards;
        }
      }
    }
    this.resourcePopupStore.assetExplorePopupRef.set({ ...popup, cards });
  }

  private sameListPosition(current: ResourceAssetDTO, next: ResourceAssetDTO): boolean {
    if (current.title !== next.title || current.ownerName !== next.ownerName) return false;
    const order = this.order();
    const before = this.rankCard(current, order);
    const after = this.rankCard(next, order);
    return !!before && !!after && before.primary === after.primary && before.secondary === after.secondary;
  }

  private rankCard(card: ResourceAssetDTO, order: AssetExploreOrder) {
    const available = this.availableQuantity(card);
    if (available <= 0) return null;
    if (order === 'fewest-policies') {
      const policies = AssetCardBuilder.assetPolicyCount(card);
      return { card, primary: policies, secondary: -available };
    }
    const price = this.priceAmount(card);
    return order === 'lowest-price'
      ? { card, primary: price, secondary: -available }
      : { card, primary: -available, secondary: price };
  }

  private cardsForView(source: readonly ResourceAssetDTO[]): ResourceAssetDTO[] {
    const order = this.order();
    const ranked: { card: ResourceAssetDTO; primary: number; secondary: number }[] = [];
    source.forEach(card => {
      const rank = this.rankCard(card, order);
      if (rank) ranked.push(rank);
    });
    ranked.sort((left, right) => left.primary - right.primary
      || left.secondary - right.secondary
      || left.card.title.localeCompare(right.card.title)
      || (left.card.ownerName ?? '').localeCompare(right.card.ownerName ?? '')
      || left.card.id.localeCompare(right.card.id));
    return ranked.map(item => item.card);
  }

  private groupLabel(card: ResourceAssetDTO): string {
    if (this.order() === 'lowest-price') {
      const amount = this.priceAmount(card);
      if (amount <= 0) {
        return 'Free borrow';
      }
      if (amount < 20) {
        return 'Under $20';
      }
      if (amount < 40) {
        return '$20 - $39';
      }
      return '$40 and up';
    }
    if (this.order() === 'fewest-policies') {
      const count = AssetCardBuilder.assetPolicyCount(card);
      if (count <= 0) {
        return 'No policies';
      }
      if (count === 1) {
        return '1 policy';
      }
      return '2+ policies';
    }
    const available = this.availableQuantity(card);
    if (available <= 0) {
      return 'Booked out';
    }
    if (available === 1) {
      return '1 left';
    }
    if (available <= 3) {
      return '2-3 left';
    }
    return '4+ left';
  }

  private selectCategory(
    type: AppConstants.AssetType,
    category: string,
    event?: Event
  ): void {
    event?.stopPropagation();
    const popup = this.resourcePopupStore.assetExplorePopupRef();
    if (!popup) {
      return;
    }
    const normalizedCategory = AssetDefaultsBuilder.assetCategoryLabel(category);
    const nextCategory = normalizedCategory
      ? AssetDefaultsBuilder.normalizeCategory(type, normalizedCategory)
      : '';
    if (type === popup.type && nextCategory === popup.category) {
      return;
    }
    this.resourcePopupStore.assetExplorePopupRef.set(this.resolvePopupState({
      ...popup,
      type,
      category: nextCategory
    }));
  }

  private resolvePopupState(
    popup: Pick<AssetExplorePopupState, 'subEventId' | 'type' | 'category' | 'startAtIso' | 'endAtIso'>
  ): AssetExplorePopupState {
    return {
      ...popup,
      loading: true,
      error: null,
      cards: []
    };
  }

  private queryFromPopup(
    popup: Pick<AssetExplorePopupState, 'type' | 'category' | 'startAtIso' | 'endAtIso'>
  ): AppDTOs.AssetExploreQueryDTO {
    return {
      userId: this.activeUser().id,
      type: popup.type,
      category: popup.category,
      startAtIso: popup.startAtIso,
      endAtIso: popup.endAtIso
    };
  }

  private readonly queryKey = computed(() => {
    const popup = this.resourcePopupStore.assetExplorePopupRef();
    if (!popup) return '';
    const context = this.resourcePopupStore.popupContextRef();
    return JSON.stringify([
      context?.ownerId, context?.groupId, popup.subEventId, this.activeUser().id,
      popup.type, popup.category, popup.startAtIso, popup.endAtIso, this.order()
    ]);
  });

  private availabilityLabel(available: number): string {
    if (available <= 0) {
      return '0 left';
    }
    return `${available} left`;
  }

  private availableQuantity(card: ResourceAssetDTO): number {
    const popup = this.resourcePopupStore.assetExplorePopupRef();
    if (!popup) {
      return 0;
    }
    return this.availableQuantityForWindow(card, popup.startAtIso, popup.endAtIso);
  }

  private availableQuantityForWindow(card: ResourceAssetDTO, startAtIso: string, endAtIso: string): number {
    return PricingBuilder.availableAssetQuantity(AssetCardBuilder.storedQuantityValue(card), card.requests, startAtIso, endAtIso);
  }

  private async openServiceChat(card: ResourceAssetDTO, event?: Event): Promise<void> {
    event?.stopPropagation();
    const context = this.resourcePopupStore.popupContextRef();
    const activeUserId = this.activeUser().id.trim();
    const ownerUserId = `${card.ownerUserId ?? ''}`.trim();
    const scope = this.exploreScopeKey();
    if (!context || !scope || !ownerUserId || ownerUserId === activeUserId) {
      return;
    }
    const activeUser = this.activeUser();
    const eventId = ActivityResourceBuilder.runtimeResourceScopeIdentity({
      ownerId: context.ownerId,
      subEventId: context.subEvent.id,
      groupId: context.groupId,
      runtimeKind: context.subEvent.runtimeKind,
      eventId: context.subEvent.eventId
    }).eventId;
    const chat: ChatDTO = {
      id: `c-service-asset-${card.id}-${context.subEvent.id}-${activeUserId}`,
      avatar: ActivityUtils.initialsFromText(card.ownerName || card.title),
      title: `Ask Asset Owner · ${card.title}`,
      lastMessage: `Service chat with the asset owner for ${card.title}.`,
      lastSenderId: ownerUserId,
      memberIds: [activeUserId, ownerUserId],
      members: ChatPopupHeaderContextConverter.memberSummaries([
        { id: activeUserId, user: activeUser },
        {
          id: ownerUserId,
          fallbackName: card.ownerName,
          imageUrl: card.ownerAvatarUrl
        }
      ]),
      unread: 0,
      dateIso: new Date().toISOString(),
      channelType: 'serviceEvent',
      serviceContext: 'asset',
      assetId: card.id,
      ownerId: card.id,
      ownerUserId: activeUserId,
      eventId,
      subEventId: context.subEvent.id
    };
    await this.activitiesStore.ensureEventChatPopupLoaded();
    if (this.exploreScopeKey() !== scope) return;
    this.activitiesStore.openStackedEventChat(
      {
        ...eventChatPopupRequestFromChat(chat),
        parentZIndex: this.assetExplorePopupZIndex()
      },
      eventChatHeaderStateFromChat(chat)
    );
  }

  private openBorrowDialog(card: ResourceAssetDTO, event?: Event): void {
    event?.stopPropagation();
    const popup = this.resourcePopupStore.assetExplorePopupRef();
    const context = this.resourcePopupStore.popupContextRef();
    if (!popup || !context) {
      return;
    }
    const ownerUserId = `${card.ownerUserId ?? ''}`.trim();
    if (!ownerUserId) {
      return;
    }
    const scopeKey = this.exploreScopeKey();
    if (!scopeKey) return;
    const activeUserId = this.activeUser().id.trim();
    const draft = this.readBorrowDraft(activeUserId, context.subEvent.id, card.id, ownerUserId);
    const startAtIso = `${draft?.startAtIso ?? popup.startAtIso}`.trim() || popup.startAtIso;
    const endAtIso = `${draft?.endAtIso ?? popup.endAtIso}`.trim() || popup.endAtIso;
    const availableQuantity = this.availableQuantityForWindow(card, startAtIso, endAtIso);
    const requestedQuantity = EventResourceAssetExploreComponent.BORROW_QUANTITY;
    if (popup.error) {
      this.resourcePopupStore.assetExplorePopupRef.set({
        ...popup,
        error: null
      });
    }
    const nextDialog: AssetExploreBorrowDialogState = {
      scopeKey,
      cardId: card.id,
      ownerUserId,
      quantity: requestedQuantity,
      startAtIso,
      endAtIso,
      borrowWindow: null,
      availableQuantity,
      acceptedPolicyIds: AssetCardBuilder.initialAssetPolicyIds(card, draft?.acceptedPolicyIds),
      checkoutSessionId: draft?.checkoutSessionId ?? null,
      paymentMethod: draft?.paymentMethod ? { ...draft.paymentMethod } : null,
      paymentStep: !!draft?.confirmedSelectionSignature
        && assetBorrowSelectionSignature(draft) === draft.confirmedSelectionSignature,
      confirmedSelectionSignature: draft?.confirmedSelectionSignature ?? null,
      expiresAtIso: draft?.expiresAtIso ?? null,
      busy: false,
      error: this.borrowAvailabilityError(availableQuantity)
    };
    this.resourcePopupStore.assetExploreBorrowDialogRef.set(nextDialog);
    void this.openBorrowCheckoutEditor(card, nextDialog);
  }

  private async openBorrowCheckoutEditor(
    card: ResourceAssetDTO,
    dialog: AssetExploreBorrowDialogState
  ): Promise<void> {
    const generation = this.assetStore.openAssetEditorEdit({
      cardId: card.id,
      form: AssetCardBuilder.buildAssetFormFromCard(card),
      visibility: AssetCardBuilder.visibilityFromCard(card),
      loading: true,
      readOnly: true,
      parentZIndex: this.assetExplorePopupZIndex(),
      runtimeAssignment: this.borrowRuntimeAssignmentState(dialog),
      checkout: this.borrowCheckoutState(card, dialog)
    });
    void this.assetPopupStore.ensureAssetPopupLoaded();
    const currentLoad = () => this.assetStore.isCurrentAssetEditorLoad(generation, card.id)
      && this.resourcePopupStore.assetExploreBorrowDialogRef()?.cardId === card.id
      && this.exploreScopeKey() === dialog.scopeKey;
    try {
      const context = this.resourcePopupStore.popupContextRef()!;
      const eventId = ActivityResourceBuilder.runtimeResourceScopeIdentity({
        ownerId: context.ownerId,
        subEventId: context.subEvent.id,
        groupId: context.groupId,
        runtimeKind: context.subEvent.runtimeKind,
        eventId: context.subEvent.eventId
      }).eventId;
      const loadedCard = await this.assetsService.loadOwnedAssetDetailById(this.activeUser().id, card.id, {
        eventId,
        subEventId: context.subEvent.id
      });
      if (!currentLoad()) return;
      const loadedBorrowWindow = loadedCard?.borrowWindow;
      const borrowWindow = loadedBorrowWindow?.eventId.trim() === eventId
        && loadedBorrowWindow.subEventId.trim() === context.subEvent.id.trim()
        ? loadedBorrowWindow
        : null;
      const normalizedSelection = borrowWindow
        ? this.normalizeBorrowSelectionToWindow(dialog.startAtIso, dialog.endAtIso, borrowWindow)
        : null;
      if (!loadedCard || loadedCard.id !== card.id || loadedCard.ownerUserId?.trim() !== dialog.ownerUserId
        || !borrowWindow || !normalizedSelection) {
        throw new Error('Invalid asset checkout response');
      }
      this.assetStore.applyAssetEditorForm(
        loadedCard.id,
        AssetCardBuilder.visibilityFromCard(loadedCard),
        AssetCardBuilder.buildAssetFormFromCard(loadedCard)
      );
      // currentLoad verified the popup scope, including the viewer and stage.
      this.updateLoadedCard(this.resourcePopupStore.assetExplorePopupRef()!, loadedCard);
      const currentDialog = this.resourcePopupStore.assetExploreBorrowDialogRef()!;
      const availableQuantity = this.availableQuantityForWindow(
        loadedCard,
        normalizedSelection.startAtIso,
        normalizedSelection.endAtIso
      );
      const next = {
        ...currentDialog,
        ...normalizedSelection,
        borrowWindow: { ...borrowWindow },
        availableQuantity,
        quantity: EventResourceAssetExploreComponent.BORROW_QUANTITY,
        acceptedPolicyIds: AssetCardBuilder.initialAssetPolicyIds(loadedCard, currentDialog.acceptedPolicyIds),
        error: this.borrowAvailabilityError(availableQuantity)
      };
      const changed = this.borrowSelectionChanged(next);
      this.resourcePopupStore.assetExploreBorrowDialogRef.set(changed ? this.invalidateBorrowCheckout(next) : next);
      if (changed) this.persistChangedBorrowDraft();
    } catch {
      if (!currentLoad()) return;
      this.resourcePopupStore.assetExploreBorrowDialogRef.set({
        ...this.resourcePopupStore.assetExploreBorrowDialogRef()!,
        borrowWindow: null,
        error: this.i18n.translate('asset.borrow.error.checkout')
      });
    }
    this.assetStore.setAssetEditorLoading(false);
  }

  private syncBorrowCheckoutEditor(dialog: AssetExploreBorrowDialogState): void {
    const checkout = this.assetStore.assetFormCheckout();
    if (
      !this.assetStore.showAssetForm()
      || checkout?.mode !== 'borrow'
      || checkout.sourceId !== dialog.cardId
    ) {
      return;
    }
    const card = this.resolveCard(dialog.cardId);
    if (!card) {
      return;
    }
    const assignment = this.borrowRuntimeAssignmentState(dialog);
    this.assetStore.setAssetEditorRuntimeAssignmentState({
      quantity: assignment.quantity,
      quantityMax: assignment.quantityMax,
      quantityLabel: assignment.quantityLabel,
      quantityDescription: assignment.quantityDescription,
      editable: assignment.editable
    });
    this.assetStore.setAssetEditorCheckoutState(this.borrowCheckoutState(card, dialog));
  }

  private borrowRuntimeAssignmentState(
    dialog: AssetExploreBorrowDialogState
  ): AssetEditorRuntimeAssignmentState {
    const availableQuantity = Math.max(0, Math.trunc(Number(dialog.availableQuantity) || 0));
    return {
      quantity: EventResourceAssetExploreComponent.BORROW_QUANTITY,
      quantityMax: EventResourceAssetExploreComponent.BORROW_QUANTITY,
      quantityLabel: this.i18n.translate('quantity'),
      quantityDescription: this.i18n.translateParams(
        availableQuantity === 1
          ? 'asset.borrow.available.one'
          : 'asset.borrow.available.many',
        { count: availableQuantity }
      ),
      editable: false
    };
  }

  private selectBorrowPaymentMethod(paymentMethod: AppDTOs.SavedPaymentMethodDto): void {
    const dialog = this.resourcePopupStore.assetExploreBorrowDialogRef();
    if (!dialog || dialog.busy) return;
    this.resourcePopupStore.assetExploreBorrowDialogRef.set({
      ...dialog,
      paymentMethod: { ...paymentMethod },
      checkoutSessionId: null,
      error: null
    });
    this.persistChangedBorrowDraft();
  }

  private borrowCheckoutState(
    card: ResourceAssetDTO,
    dialog: AssetExploreBorrowDialogState
  ): AssetEditorCheckoutState {
    const pricing = this.resolveBorrowPricing(
      card, dialog.startAtIso, dialog.endAtIso, EventResourceAssetExploreComponent.BORROW_QUANTITY
    );
    return {
      sourceId: card.id,
      mode: 'borrow',
      phase: dialog.paymentStep ? 'payment' : 'review',
      cancellationPolicy: PricingBuilder.compactPricingConfig(card.pricing, {
        context: 'asset', allowSlotFeatures: false
      }).cancellationPolicy,
      title: this.i18n.translateParams('asset.borrow.title', { asset: card.title }),
      subtitle: this.popupSubtitle(),
      dateRange: {
        startAt: dialog.startAtIso,
        endAt: dialog.endAtIso,
        precision: 'minute'
      },
      dateRangeModel: this.borrowCheckoutDateRangeModel(dialog),
      availableQuantity: dialog.availableQuantity,
      pricingPreview: {
        rows: pricing.rows.map(row => ({ ...row })),
        totalAmount: pricing.amount,
        currency: pricing.currency
      },
      acceptedPolicyIds: [...dialog.acceptedPolicyIds],
      paymentMethod: dialog.paymentMethod ? { ...dialog.paymentMethod } : null,
      footerItems: this.borrowCheckoutFooterItems(card, dialog, pricing),
      busy: dialog.busy,
      error: dialog.error,
      onDateRangeChange: value => this.onBorrowCheckoutDateRangeChange(value),
      onPolicyToggle: policyId => this.toggleBorrowPolicy(policyId),
      onPaymentMethodChange: paymentMethod => this.selectBorrowPaymentMethod(paymentMethod),
      onFooterItemSelect: (itemId, sourceEvent) => {
        if (itemId === 'borrow-cancel') {
          this.requestCancelBorrowLifecycle(sourceEvent);
          return;
        }
        if (itemId === 'borrow-back') {
          this.backToBorrowDetails(sourceEvent);
          return;
        }
        this.confirmBorrow(sourceEvent);
      },
      onClose: () => this.closeBorrowDialog()
    };
  }

  private borrowCheckoutFooterItems(
    card: ResourceAssetDTO,
    dialog: AssetExploreBorrowDialogState,
    pricing: AssetExploreBorrowPricingPreview
  ): readonly AppMenuItem<string>[] {
    const submitLabel = dialog.busy
      ? (pricing.amount > 0 ? this.borrowBusyLabel(dialog) : this.i18n.translate('asset.borrow.sending.request'))
      : (pricing.amount > 0 ? this.borrowSubmitLabel(dialog) : this.i18n.translate('asset.borrow.send.request'));
    const hasError = !dialog.busy && Boolean(dialog.error);
    const paymentReviewStarted = pricing.amount > 0 && this.borrowPaymentReviewStarted(dialog);
    const items: AppMenuItem<string>[] = [];
    if (dialog.paymentStep) {
      items.push({
        id: 'borrow-back',
        label: this.i18n.translate('back'),
        layout: 'action',
        palette: 'neutral',
        disabled: dialog.busy
      });
    }
    items.push(
      {
        id: 'borrow-cancel',
        label: this.i18n.translate('cancel'),
        layout: 'action',
        palette: 'danger',
        disabled: dialog.busy
      },
      {
        id: 'borrow-confirm',
        label: submitLabel,
        layout: 'action',
        palette: hasError
          ? 'danger'
          : paymentReviewStarted
            ? (this.borrowSelectionChanged(dialog) ? 'orange' : 'success')
            : 'blue',
        disabled: !this.canSubmitBorrow(card, dialog, pricing),
        progress: dialog.busy || hasError
          ? {
              state: dialog.busy ? 'loading' : 'error',
              shape: 'button'
            }
          : null
      }
    );
    return items;
  }

  private cashOnly(): boolean {
    return !`${this.deploymentConfiguration.paymentProviderId() ?? ''}`.trim();
  }

  private borrowSubmitLabel(dialog: AssetExploreBorrowDialogState): string {
    if (dialog.paymentStep) {
      return this.cashOnly()
        ? this.i18n.translate('event.editor.payment.cash.confirm')
        : this.i18n.translate('asset.borrow.pay');
    }
    if (this.borrowPaymentReviewStarted(dialog)) {
      return this.i18n.translate(
        this.borrowSelectionChanged(dialog) ? 'asset.borrow.update' : 'asset.borrow.continue'
      );
    }
    return this.i18n.translate('asset.borrow.confirm');
  }

  private borrowBusyLabel(dialog: AssetExploreBorrowDialogState): string {
    if (dialog.paymentStep) {
      return this.cashOnly()
        ? this.i18n.translate('event.editor.payment.cash.confirming')
        : this.i18n.translate('asset.borrow.paying');
    }
    if (this.borrowPaymentReviewStarted(dialog)) {
      return this.i18n.translate(
        this.borrowSelectionChanged(dialog) ? 'asset.borrow.updating' : 'asset.borrow.continuing'
      );
    }
    return this.i18n.translate('asset.borrow.confirming');
  }

  private borrowCheckoutDateRangeModel(
    dialog: Pick<AssetExploreBorrowDialogState, 'borrowWindow' | 'paymentStep' | 'busy'>
  ): DateInputModel {
    const borrowWindow = dialog.borrowWindow;
    return {
      mode: 'range',
      precision: 'minute',
      valueFormat: 'iso-date-time',
      disabled: !borrowWindow || dialog.paymentStep || dialog.busy,
      range: {
        bounds: borrowWindow
          ? { start: borrowWindow.startAtIso, end: borrowWindow.endAtIso }
          : null,
        start: {
          label: this.i18n.translate('asset.borrow.start'),
          min: borrowWindow?.startAtIso,
          max: borrowWindow?.endAtIso
        },
        end: {
          label: this.i18n.translate('asset.borrow.end'),
          min: borrowWindow?.startAtIso,
          max: borrowWindow?.endAtIso
        }
      }
    };
  }

  private onBorrowCheckoutDateRangeChange(value: DateInputRangeValue): void {
    this.setBorrowDateRange(
      UiDateUtils.isoLocalDateTimeToDate(value.startAt),
      UiDateUtils.isoLocalDateTimeToDate(value.endAt)
    );
  }

  private invalidateBorrowCheckout(dialog: AssetExploreBorrowDialogState): AssetExploreBorrowDialogState {
    if (!dialog.paymentStep && !dialog.checkoutSessionId) {
      return dialog;
    }
    return {
      ...dialog,
      checkoutSessionId: null,
      paymentStep: false
    };
  }

  private borrowPaymentReviewStarted(dialog: AssetExploreBorrowDialogState): boolean {
    return !dialog.paymentStep && Boolean(dialog.confirmedSelectionSignature?.trim());
  }

  private borrowSelectionChanged(dialog: AssetExploreBorrowDialogState): boolean {
    const baseline = dialog.confirmedSelectionSignature?.trim();
    return !!baseline && assetBorrowSelectionSignature(dialog) !== baseline;
  }

  private persistChangedBorrowDraft(): void {
    const dialog = this.resourcePopupStore.assetExploreBorrowDialogRef();
    const context = this.resourcePopupStore.popupContextRef();
    const activeUserId = this.activeUser().id.trim();
    if (!dialog || !context || !activeUserId || !dialog.confirmedSelectionSignature) {
      return;
    }
    this.saveBorrowDraft(activeUserId, context.subEvent.id, dialog);
  }

  private borrowAvailabilityError(availableQuantity: number): string | null {
    return availableQuantity < EventResourceAssetExploreComponent.BORROW_QUANTITY
      ? 'This asset is no longer available for the selected date range.'
      : null;
  }

  private readBorrowDraft(userId: string, subEventId: string, cardId: string, ownerId: string | null | undefined): AssetBorrowDraft | null {
    const draft = this.assetBorrowDraftStore.read(userId, subEventId, cardId);
    return draft && draft.ownerUserId === ownerId?.trim() ? draft : null;
  }

  private saveBorrowDraft(userId: string, subEventId: string, dialog: AssetExploreBorrowDialogState): void {
    if (!this.isCurrentBorrow(dialog) || !userId.trim() || !subEventId.trim() || !dialog.cardId.trim()) {
      return;
    }
    const card = this.resolveCard(dialog.cardId);
    const next: AssetBorrowDraft = {
      userId: userId.trim(),
      subEventId: subEventId.trim(),
      cardId: dialog.cardId,
      ownerUserId: dialog.ownerUserId,
      title: card?.title?.trim() || 'Borrow draft',
      quantity: EventResourceAssetExploreComponent.BORROW_QUANTITY,
      startAtIso: dialog.startAtIso,
      endAtIso: dialog.endAtIso,
      acceptedPolicyIds: dialog.acceptedPolicyIds,
      checkoutSessionId: dialog.checkoutSessionId,
      paymentMethod: dialog.paymentMethod,
      paymentStep: dialog.paymentStep,
      confirmedSelectionSignature: dialog.confirmedSelectionSignature,
      expiresAtIso: dialog.expiresAtIso,
      updatedAtMs: Date.now()
    };
    this.assetBorrowDraftStore.save(next);
  }

  private clearBorrowDraftState(userId: string, subEventId: string, cardId: string): void {
    this.assetBorrowDraftStore.clear(userId, subEventId, cardId);
  }

  private shouldPersistBorrowDraft(dialog: AssetExploreBorrowDialogState, subEventId: string, userId: string): boolean {
    return Boolean(
      dialog.checkoutSessionId
      || dialog.paymentStep
      || dialog.confirmedSelectionSignature
      || this.readBorrowDraft(userId, subEventId, dialog.cardId, dialog.ownerUserId)
    );
  }

  private activeUser(): UserDto {
    const activeUserId = this.userProfileStore.activeUserId().trim();
    return this.userProfileStore.activeUserProfile()
      ?? this.usersService.peekCachedUserById(activeUserId)
      ?? this.createFallbackUser(activeUserId);
  }

  private readonly requestUsers = computed(() =>
    ActivityUtils.indexAssetRequestUsers(this.usersService.peekCachedUsers())
  );

  private popupSubtitle(): string {
    const context = this.resourcePopupStore.popupContextRef();
    if (!context) {
      return this.i18n.translate('event');
    }
    const subEventName = this.subEventDisplayName(context.subEvent);
    if (context.parentTitle && subEventName) {
      return `${context.parentTitle} - ${subEventName}`;
    }
    return context.parentTitle || subEventName || this.i18n.translate('event');
  }

  private defaultRange(subEvent: ContractTypes.SubEventDTO): { startAtIso: string; endAtIso: string } {
    return ActivityResourceBuilder.defaultAssetExploreRange(subEvent);
  }

  private resolveCard(cardId: string): ResourceAssetDTO | null {
    const normalizedCardId = cardId.trim();
    if (!normalizedCardId) {
      return null;
    }
    const cards = this.resourcePopupStore.assetExplorePopupRef()?.cards;
    if (!cards) return null;
    this.indexCards(cards);
    const index = this.cardPositions.get(normalizedCardId);
    return index === undefined ? null : cards[index];
  }

  private assetCardToResourceCard(card: ResourceAssetDTO, subEventId: string): AppDTOs.SubEventResourceCardDTO {
    let pending = 0;
    let accepted = 0;
    card.requests.forEach(request => {
      if (subEventId && !this.isSubEventScopedAssetRequest(request, subEventId)) return;
      if (request.status === 'pending') pending++;
      if (request.status === 'accepted') accepted++;
    });
    return {
      id: `asset-explore-view-${card.id}`,
      type: card.type,
      sourceAssetId: card.id,
      title: card.title,
      subtitle: card.subtitle,
      city: card.city,
      details: ActivityResourceBuilder.assetDetailText(card),
      imageUrl: card.imageUrl,
      sourceLink: ActivityResourceBuilder.assetSourceLink(card),
      routes: AssetCardBuilder.normalizeAssetRoutes(card.type, card.routes),
      capacityTotal: Math.max(0, card.capacityTotal),
      accepted: card.type === AppConstants.ASSET_TYPE_SUPPLIES
        ? this.resourcePopupStore.supplyProvidedCount(subEventId, card.id)
        : accepted,
      pending,
      isMembers: false
    };
  }

  private resolveBorrowPricing(card: ResourceAssetDTO, startAtIso: string, endAtIso: string, quantity: number): AssetExploreBorrowPricingPreview {
    return PricingBuilder.resolveAssetBorrowPricing({
      pricing: card.pricing,
      totalQuantity: AssetCardBuilder.storedQuantityValue(card),
      requestedQuantity: quantity,
      startAtIso,
      endAtIso,
      requests: card.requests
    });
  }

  private attachBoughtAssetToSubEventLocally(
    context: ResourcePopupContext,
    card: ResourceAssetDTO,
    persistedState: AppDTOs.ActivitySubEventResourceStateDTO
  ): void {
    const activeContext = this.resourcePopupStore.popupContextRef();
    if (activeContext?.subEvent.id !== context.subEvent.id || activeContext.ownerId !== context.ownerId
      || activeContext.groupId !== context.groupId) return;
    const persistedCards = persistedState.fallbackAssetCardsByType?.[card.type] ?? [];
    const nextPersistedState: AppDTOs.ActivitySubEventResourceStateDTO = {
      ...persistedState,
      fallbackAssetCardsByType: {
        ...(persistedState.fallbackAssetCardsByType ?? {}),
        [card.type]: [
          ...persistedCards.filter(item => item.id !== card.id),
          this.toAssetDetailDto(card)
        ]
      }
    };
    this.resourcePopupStore.upsertVisibleResourceState(nextPersistedState);
    this.resourcePopupStore.replaceStageAssignments(nextPersistedState);
    const existing = activeContext.fallbackCardsByType[card.type] ?? [];
    this.resourcePopupStore.popupContextRef.set({
      ...activeContext,
      fallbackCardsByType: {
        ...activeContext.fallbackCardsByType,
        [card.type]: [
          ...existing.filter(item => item.id !== card.id),
          this.cloneAsset(this.assignedFallbackAssetSnapshot(context.subEvent.id, card))
        ]
      }
    });
    this.syncMetrics(nextPersistedState);
  }

  private signalBorrowedAssetMemberDelta(
    context: ResourcePopupContext,
    card: ResourceAssetDTO,
    persistedState: AppDTOs.ActivitySubEventResourceStateDTO,
    requestId: string | null
  ): void {
    if (card.type === AppConstants.ASSET_TYPE_SUPPLIES) {
      return;
    }
    const activeUserId = this.activeUser().id.trim();
    const previousMemberSync = this.activityStore.activityMembersSyncByOwnerId()[card.id];
    const previousMemberSyncMatchesScope = previousMemberSync?.eventId === context.ownerId
      && previousMemberSync.subEventId === context.subEvent.id;
    this.activityStore.cacheActivityMemberStatusChange({
      assetId: card.id,
      requestId,
      eventId: context.ownerId,
      subEventId: context.subEvent.id,
      userId: activeUserId,
      previousStatus: null,
      status: 'pending',
      acceptedMemberDelta: 0,
      pendingMemberDelta: 1
    }, {
      acceptedMembers: previousMemberSyncMatchesScope ? previousMemberSync.acceptedMembers : 0,
      pendingMembers: previousMemberSyncMatchesScope ? previousMemberSync.pendingMembers : 0,
      capacityTotal: Math.max(0, Math.trunc(Number(card.capacityTotal) || 0))
    });

    const persistedMetrics = persistedState.resourceMetricsByType?.[card.type];
    const previousMetrics = this.subEventResourceMetrics(context.subEvent, card.type);
    this.activityStore.emitActivityResourceMemberDeltaSync({
      ownerId: context.ownerId,
      subEventId: context.subEvent.id,
      assetId: card.id,
      resourceType: card.type,
      acceptedMemberDelta: 0,
      pendingMemberDelta: 1,
      capacityMinDelta: persistedMetrics
        ? Math.max(0, Math.trunc(Number(persistedMetrics.capacityMin) || 0)) - previousMetrics.capacityMin
        : 0,
      capacityMaxDelta: persistedMetrics
        ? Math.max(0, Math.trunc(Number(persistedMetrics.capacityMax) || 0)) - previousMetrics.capacityMax
        : 0
    });
  }

  private subEventResourceMetrics(
    subEvent: ContractTypes.SubEventDTO,
    type: Exclude<AppConstants.AssetType, 'Supplies'>
  ): { capacityMin: number; capacityMax: number } {
    if (type === AppConstants.ASSET_TYPE_TRANSPORT) {
      return {
        capacityMin: Math.max(0, Math.trunc(Number(subEvent.carsCapacityMin) || 0)),
        capacityMax: Math.max(0, Math.trunc(Number(subEvent.carsCapacityMax) || 0))
      };
    }
    return {
      capacityMin: Math.max(0, Math.trunc(Number(subEvent.accommodationCapacityMin) || 0)),
      capacityMax: Math.max(0, Math.trunc(Number(subEvent.accommodationCapacityMax) || 0))
    };
  }

  private async persistBorrowedAssetAssignment(
    context: ResourcePopupContext,
    card: ResourceAssetDTO
  ): Promise<AppDTOs.ActivitySubEventResourceStateDTO> {
    const nextState = this.buildResourceState(context, card);
    if (!nextState) throw new Error(this.i18n.translate('asset.borrow.error.send'));
    const savedState = await this.activityResourcesService.replaceSubEventResourceState(nextState, undefined, {
      emitActivityResourceSync: false
    });
    if (!savedState || savedState.ownerId !== nextState.ownerId || savedState.subEventId !== nextState.subEventId
      || savedState.assetOwnerUserId !== nextState.assetOwnerUserId
      || !savedState.assetAssignmentIds[card.type]?.includes(card.id)) {
      throw new Error(this.i18n.translate('asset.borrow.error.send'));
    }
    return savedState;
  }

  private syncMetrics(persistedState: AppDTOs.ActivitySubEventResourceStateDTO): void {
    const context = this.resourcePopupStore.popupContextRef();
    if (!context) {
      return;
    }
    const nextSubEvent = ActivityResourceBuilder.withPersistedResourceMetrics(
      this.cloneSubEvent(context.subEvent), persistedState,
      type => this.capacityMetrics(context.subEvent, type)
    );
    const nextContext = {
      ...context,
      subEvent: nextSubEvent
    };
    this.resourcePopupStore.popupContextRef.set(nextContext);
  }

  private buildResourceState(context: ResourcePopupContext, borrowed: ResourceAssetDTO): AppDTOs.ActivitySubEventResourceStateDTO | null {
    const ownerId = context.ownerId.trim();
    const subEventId = context.subEvent.id.trim();
    const assetOwnerUserId = this.activeUser().id;
    if (!ownerId || !subEventId || !assetOwnerUserId) {
      return null;
    }
    const assetAssignmentIds: AppDTOs.ActivitySubEventAssetAssignmentIdsDTO = {};
    const assetSettingsByType: AppDTOs.ActivitySubEventAssetSettingsByTypeDTO = {};
    const fallbackAssetCardsByType: AppDTOs.ActivitySubEventResourceStateDTO['fallbackAssetCardsByType'] = {};
    const supplyContributionEntriesByAssetId: AppDTOs.ActivitySubEventSupplyContributionsByAssetIdDTO = {};
    AppConstants.ASSET_TYPES.forEach(type => {
      const { ids, settings } = this.assignments(subEventId, type);
      const nextSettings = { ...settings };
      const fallback: AppDTOs.AssetDetailDTO[] = [];
      const replacing = type === borrowed.type;
      assetAssignmentIds[type] = ids;
      assetSettingsByType[type] = nextSettings;
      fallbackAssetCardsByType[type] = fallback;
      if (type === AppConstants.ASSET_TYPE_SUPPLIES) {
        ids.forEach(id => {
          supplyContributionEntriesByAssetId[id] = this.resourcePopupStore.supplyContributionEntries(subEventId, id).map(entry => ({ ...entry }));
        });
      }
      if (ids.length) {
        context.fallbackCardsByType[type]?.forEach(card => {
          if ((replacing && card.id === borrowed.id) || !Object.hasOwn(settings, card.id)
            || this.assetStore.hasAsset(card.id, type)) return;
          fallback.push(this.toAssetDetailDto(this.assignedFallbackAssetSnapshot(subEventId, card)));
        });
      }
      if (!replacing) return;

      // The store returns a fresh ID list. Keep the existing position when replacing a booking.
      const current = Object.hasOwn(settings, borrowed.id) ? settings[borrowed.id] : undefined;
      if (!current) ids.push(borrowed.id);
      const snapshot = this.assignedFallbackAssetSnapshot(subEventId, borrowed);
      fallback.push(this.toAssetDetailDto(snapshot));
      const routes = current?.routes ?? AssetCardBuilder.normalizeAssetRoutes(type, borrowed.routes);
      const count = snapshot.requests.reduce((total, request) => {
        if (request.requestKind !== 'borrow' || (request.status !== 'pending' && request.status !== 'accepted')
          || !ActivityResourceBuilder.isSubEventScopedAssetRequest(request, subEventId, ownerId)
          || ActivityUtils.resolveAssetRequestUserId(request, this.requestUsers) !== assetOwnerUserId) return total;
        return total + 1;
      }, 0);
      nextSettings[borrowed.id] = {
        ...current,
        capacityMin: 0,
        capacityMax: current?.capacityMax ?? Math.max(0, borrowed.capacityTotal),
        quantity: Math.max(EventResourceAssetExploreComponent.BORROW_QUANTITY, count),
        addedByUserId: current?.addedByUserId ?? assetOwnerUserId,
        routeEnabled: current?.routeEnabled ?? (type === AppConstants.ASSET_TYPE_TRANSPORT && routes.length > 0),
        routes
      };
      if (type === AppConstants.ASSET_TYPE_SUPPLIES) {
        (supplyContributionEntriesByAssetId[borrowed.id] ??= []).unshift({
          id: `subevent-supply-row-${Date.now()}-${secureRandomUuid()}`,
          userId: assetOwnerUserId,
          quantity: EventResourceAssetExploreComponent.BORROW_QUANTITY,
          addedAtIso: UiDateUtils.toIsoDateTime(new Date())
        });
      }
    });
    return { ownerId, subEventId, assetOwnerUserId, assetAssignmentIds, assetSettingsByType,
      supplyContributionEntriesByAssetId, fallbackAssetCardsByType };
  }

  private capacityMetrics(subEvent: ContractTypes.SubEventDTO, type: AppConstants.AssetType): {
    joined: number;
    capacityMin: number;
    capacityMax: number;
    pending: number;
  } {
    const { cards, settings } = this.assignments(subEvent.id, type);
    const totals = { joined: 0, pending: 0, capacityMin: 0, capacityMax: 0 };
    cards.forEach(card => {
      totals.capacityMin += settings[card.id].capacityMin;
      totals.capacityMax += settings[card.id].capacityMax;
      if (type === AppConstants.ASSET_TYPE_SUPPLIES) {
        totals.joined += this.resourcePopupStore.supplyProvidedCount(subEvent.id, card.id);
        return;
      }
      card.requests.forEach(request => {
        if (!this.isSubEventScopedAssetRequest(request, subEvent.id)
          || ActivityResourceBuilder.isSubEventManualAssignmentRequest(request, subEvent.id)) return;
        if (request.status === 'accepted') totals.joined++;
        if (request.status === 'pending') totals.pending++;
      });
    });
    return totals;
  }

  private assignments(subEventId: string, type: AppConstants.AssetType) {
    const key = this.resourcePopupStore.assetAssignmentKey(subEventId, type);
    const existing = this.resourcePopupStore.assignedAssetSettingsByKey[key] ?? {};
    const settings: Record<string, AppDTOs.SubEventAssignedAssetSettingsDTO> = {};
    const cards: ResourceAssetDTO[] = [];
    const activeUserId = this.activeUser().id;
    const ids = this.resourcePopupStore.resolveAssignedAssetIds(subEventId, type, this.assetStore, {
      onResolved: (id, card) => {
        settings[id] = AssetCardBuilder.assignedAssetSettings(card, existing[id], activeUserId);
        cards.push(card);
      }
    });
    this.resourcePopupStore.assignedAssetSettingsByKey[key] = settings;
    return { ids, settings, cards };
  }

  private assignedFallbackAssetSnapshot(subEventId: string, card: ResourceAssetDTO): ResourceAssetDTO {
    return {
      ...card,
      requests: card.requests.filter(request => this.isSubEventScopedAssetRequest(request, subEventId))
    };
  }

  private bookingForRange(
    subEvent: ContractTypes.SubEventDTO,
    ownerId: string,
    parentTitle: string,
    startAtIso: string,
    endAtIso: string,
    quantity: number,
    options: {
      totalAmount: number;
      currency: string;
      acceptedPolicyIds: readonly string[];
      paymentSessionId: string | null;
      timeframe: string;
    }
  ): AppDTOs.AssetHireRequestBookingDTO {
    const absoluteStartAtIso = UiDateUtils.isoLocalDateTimeToDate(startAtIso)?.toISOString();
    const absoluteEndAtIso = UiDateUtils.isoLocalDateTimeToDate(endAtIso)?.toISOString();
    return {
      eventId: ownerId,
      eventTitle: parentTitle,
      subEventId: subEvent.id,
      subEventTitle: subEvent.name,
      slotKey: subEvent.id,
      slotLabel: subEvent.name,
      timeframe: options.timeframe,
      startAtIso: absoluteStartAtIso,
      endAtIso: absoluteEndAtIso,
      quantity,
      totalAmount: options.totalAmount,
      currency: options.currency,
      acceptedPolicyIds: [...options.acceptedPolicyIds],
      paymentSessionId: options.paymentSessionId,
      inventoryApplied: null
    };
  }

  private newBorrowRequestId(userId: string, assetId: string, subEventId: string): string {
    const generation = secureRandomUuid();
    return `borrow:${userId}:${assetId}:${subEventId}:${generation}`;
  }

  private isSubEventScopedAssetRequest(request: AppDTOs.AssetMemberRequestDTO, subEventId: string): boolean {
    return ActivityResourceBuilder.isSubEventScopedAssetRequest(request, subEventId);
  }

  private isBorrowSelectionWithinWindow(
    startAtIso: string,
    endAtIso: string,
    borrowWindow: AppDTOs.AssetBorrowWindowDTO
  ): boolean {
    const start = this.parseLocalDateMinute(startAtIso);
    const end = this.parseLocalDateMinute(endAtIso);
    const lowerBound = this.parseLocalDateMinute(borrowWindow.startAtIso);
    const upperBound = this.parseLocalDateMinute(borrowWindow.endAtIso);
    return start !== null
      && end !== null
      && lowerBound !== null
      && upperBound !== null
      && lowerBound < upperBound
      && lowerBound <= start
      && start < end
      && end <= upperBound;
  }

  private normalizeBorrowSelectionToWindow(
    startAtIso: string,
    endAtIso: string,
    borrowWindow: AppDTOs.AssetBorrowWindowDTO
  ): { startAtIso: string; endAtIso: string } | null {
    const lowerBound = UiDateUtils.isoLocalDateTimeToDate(borrowWindow.startAtIso);
    const upperBound = UiDateUtils.isoLocalDateTimeToDate(borrowWindow.endAtIso);
    if (!lowerBound || !upperBound || lowerBound.getTime() >= upperBound.getTime()) {
      return null;
    }
    const lowerMs = lowerBound.getTime();
    const upperMs = upperBound.getTime();
    const minimumDurationMs = 60 * 60 * 1000;
    const requestedStart = UiDateUtils.isoLocalDateTimeToDate(startAtIso)?.getTime() ?? lowerMs;
    const requestedEnd = UiDateUtils.isoLocalDateTimeToDate(endAtIso)?.getTime() ?? upperMs;
    let safeStartMs = Math.min(upperMs, Math.max(lowerMs, requestedStart));
    let safeEndMs = Math.min(upperMs, Math.max(lowerMs, requestedEnd));
    if (safeEndMs <= safeStartMs) {
      if (safeStartMs + minimumDurationMs <= upperMs) {
        safeEndMs = safeStartMs + minimumDurationMs;
      } else {
        safeStartMs = Math.max(lowerMs, upperMs - minimumDurationMs);
        safeEndMs = upperMs;
      }
    }
    return {
      startAtIso: UiDateUtils.toIsoDateTimeLocal(new Date(safeStartMs)),
      endAtIso: UiDateUtils.toIsoDateTimeLocal(new Date(safeEndMs))
    };
  }

  private parseLocalDateMs(value: string | null | undefined): number | null {
    const parsed = UiDateUtils.isoLocalDateTimeToDate(`${value ?? ''}`.trim());
    return parsed ? parsed.getTime() : null;
  }

  private parseLocalDateMinute(value: string | null | undefined): number | null {
    const parsedMs = this.parseLocalDateMs(value);
    return parsedMs === null ? null : Math.floor(parsedMs / 60_000);
  }

  private priceAmount(card: ResourceAssetDTO): number {
    if (!card.pricing?.enabled) {
      return 0;
    }
    return Math.max(0, Number(card.pricing.basePrice) || 0);
  }

  private toAssetDto(card: ResourceAssetDTO): AppDTOs.AssetDTO {
    return {
      ...card,
      description: ActivityResourceBuilder.assetDetailText(card),
      policyCount: AssetCardBuilder.assetPolicyCount(card)
    };
  }

  private toAssetDetailDto(card: ResourceAssetDTO): AppDTOs.AssetDetailDTO { return AssetCardBuilder.resourceDetail(card); }

  private cloneAsset(card: ResourceAssetDTO): ResourceAssetDTO { return AssetCardBuilder.cloneResourceCard(card); }

  private cloneSubEvent(subEvent: ContractTypes.SubEventDTO): ContractTypes.SubEventDTO {
    return {
      ...subEvent,
      pricing: subEvent.pricing ? PricingBuilder.clonePricingConfig(subEvent.pricing) : undefined
    };
  }

  private timeframeLabel(startAtIso: string, endAtIso: string): string {
    const start = UiDateUtils.isoLocalDateTimeToDate(startAtIso);
    const end = UiDateUtils.isoLocalDateTimeToDate(endAtIso);
    if (!start || !end) {
      return '';
    }
    const locale = this.i18n.currentLanguage() === 'hu' ? 'hu-HU' : 'en-US';
    const sameDay = start.toDateString() === end.toDateString();
    const startDate = start.toLocaleDateString(locale, { month: 'short', day: 'numeric' });
    const endDate = end.toLocaleDateString(locale, { month: 'short', day: 'numeric' });
    const startTime = start.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
    const endTime = end.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
    return sameDay
      ? `${startDate} · ${startTime} - ${endTime}`
      : `${startDate} ${startTime} - ${endDate} ${endTime}`;
  }

  private canReportOwner(card: ResourceAssetDTO): boolean {
    const activeUserId = this.activeUser().id.trim();
    const ownerUserId = `${card.ownerUserId ?? ''}`.trim();
    return !!this.resourcePopupStore.popupContextRef() && !!ownerUserId && ownerUserId !== activeUserId;
  }

  private reportOwner(card: ResourceAssetDTO, event?: Event): void {
    event?.stopPropagation();
    const context = this.resourcePopupStore.popupContextRef();
    const activeUserId = this.activeUser().id.trim();
    const ownerUserId = `${card.ownerUserId ?? ''}`.trim();
    if (!context || !ownerUserId || ownerUserId === activeUserId) {
      return;
    }
    this.profileStore.openReportUserPopup({
      targetUserId: ownerUserId,
      targetName: card.ownerName?.trim() || this.reportTargetName(ownerUserId, 'Owner'),
      eventId: context.ownerId,
      eventTitle: card.title,
      eventStartAtIso: context.subEvent.startAt,
      eventTimeframe: this.reportContextTimeframe(context),
      ownerType: 'asset'
    });
  }

  private reportTargetName(userId: string, fallback: string): string {
    return this.userProfileStore.reportTargetName(userId, fallback, this.activeUser());
  }

  private reportContextTimeframe(context: ResourcePopupContext): string {
    return ActivityResourceBuilder.reportContextTimeframe(context);
  }

  protected infoCardMenuItems(
    card: ResourceAssetDTO,
    request: CardMenuRequestEvent<InfoCardData>
  ): readonly AppMenuItem<string, AssetExploreMenuContext>[] {
    const resumeLabel = request.actions?.includes('borrowAsset') && this.hasBorrowDraft(card)
      ? this.i18n.translate('asset.borrow.continue')
      : undefined;
    return resourceCardMenuItems('asset-explore-card', card, request, resumeLabel);
  }

  private hasBorrowDraft(card: ResourceAssetDTO): boolean {
    const context = this.resourcePopupStore.popupContextRef();
    const activeUserId = this.activeUser().id.trim();
    return Boolean(
      context
      && activeUserId
      && this.readBorrowDraft(activeUserId, context.subEvent.id, card.id, card.ownerUserId)?.confirmedSelectionSignature
    );
  }

  private orderPalette(order: AssetExploreOrder): AppMenuPalette {
    if (order === 'lowest-price') {
      return 'gold';
    }
    if (order === 'fewest-policies') {
      return 'violet';
    }
    return 'green';
  }

  private initialPageSize(basePageSize: number): number {
    const configuredInitialPageSize = Math.max(
      basePageSize,
      Math.trunc(Number(this.smartListConfig.initialPageSize ?? basePageSize))
    );
    if (!this.isMobileViewport()) {
      return configuredInitialPageSize;
    }
    return basePageSize;
  }

  private isMobileViewport(): boolean {
    if (typeof window === 'undefined') {
      return false;
    }
    return window.matchMedia(MOBILE_VIEWPORT_QUERY).matches;
  }

  private errorMessage(error: unknown, fallback: string): string {
    if (typeof error === 'string' && error.trim().length > 0) {
      return error.trim();
    }
    if (error instanceof Error && error.message.trim().length > 0) {
      return error.message.trim();
    }
    return fallback;
  }

  private subEventDisplayName(subEvent: ContractTypes.SubEventDTO | null | undefined): string {
    return `${subEvent?.name ?? ''}`.trim();
  }

  private subEventStageLabel(subEvent: ContractTypes.SubEventDTO | null | undefined): string {
    return this.subEventDisplayName(subEvent) || 'Sub Event';
  }

  private createFallbackUser(userId: string): UserDto { return ActivityUtils.createFallbackUser(userId); }
}
