import { RowViewPipe } from '../../../../shared/ui/converters/row-view.pipe';
import { MOBILE_VIEWPORT_QUERY } from '@fssrepository/myscoutee-components/foundation';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { secureRandomUuid } from '@fssrepository/myscoutee-base/app/shared/core/common/secure-random';
import { I18nPipe } from '@fssrepository/myscoutee-components';
import {
  clampNumber,
  UiDateUtils,
  type AppMenuItem,
  type AppMenuItemSelectEvent,
  type AppMenuPalette,
  type AppMenuTrigger,
  AppMenuComponent,
  PopupComponent,
  type PopupModel,
  CARD_MENU_ACTIONS,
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
  EventChatsService
} from '../../../../shared/core/base/services/chat/event-chats.service';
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
  GameService
} from '../../../../shared/core/base/services/accounts/game.service';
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
  categoryOptions: readonly AppConstants.AssetCategory[];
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
    const invalidated = this.invalidateBorrowCheckout(dialog);
    const quantity = EventResourceAssetExploreComponent.BORROW_QUANTITY;
    this.resourcePopupStore.assetExploreBorrowDialogRef.set({
      ...invalidated,
      startAtIso,
      endAtIso,
      availableQuantity,
      quantity,
      acceptedPolicyIds: [...invalidated.acceptedPolicyIds],
      error: this.borrowAvailabilityError(quantity, availableQuantity)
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
  private readonly chatsService = inject(EventChatsService);
  private readonly assetsService = inject(SharedAssetsService);
  private readonly eventsService = inject(EventsService);
  private readonly deploymentConfiguration = inject(WorkspaceDeploymentConfigurationService);
  private readonly paymentAuthorization = inject(PaymentAuthorizationService);
  private readonly gameService = inject(GameService);
  private readonly usersService = inject(WorkspaceUsersService);
  private readonly assetStore = inject(AssetStore);
  private readonly assetPopupStore = inject(AssetPopupStore);
  private readonly assetBorrowDraftStore = inject(AssetBorrowDraftStore);
  private readonly dialogStore = inject(DialogStore);
  private readonly profileStore = inject(WorkspaceProfileStore);
  private readonly i18n = inject(I18nService);

  private lastCardsSignature = '';
  private lastContextKey = '';
  private lastCardCount = 0;
  private listReady = false;
  private listVisibleCount = 0;
  private listTotal = 0;
  private pendingBorrowRequestVersion = 0;
  private lastAssetExploreOutletActionRequestId = 0;
  private readonly localReservationsByKey = new Map<string, {
    startAtIso: string;
    endAtIso: string;
    quantity: number;
  }>();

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
      title: stageLabel ? `Explore - ${stageLabel}` : 'Explore',
      subtitle: this.popupSubtitle(),
      type: popup.type,
      category: popup.category,
      categoryOptions: AppConstants.ASSET_TYPES.flatMap(type => AssetDefaultsBuilder.assetCategoryOptions(type)),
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
      policies: (AssetCardBuilder.assetPoliciesEnabled(card) ? card.policies ?? [] : []).map(item => ({ ...item })),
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

  readonly borrowDraftsViewState = computed<AssetExploreBorrowDraftViewState[]>(() => {
    const popup = this.resourcePopupStore.assetExplorePopupRef();
    const context = this.resourcePopupStore.popupContextRef();
    const activeUserId = this.activeUser().id.trim();
    if (!popup || !context || !activeUserId) {
      return [];
    }
    return this.listBorrowDrafts(activeUserId, context.subEvent.id)
      .map(draft => {
        const card = popup.cards.find(item => item.id === draft.cardId) ?? null;
        return {
          cardId: draft.cardId,
          title: card?.title ?? draft.title,
          timeframe: this.timeframeLabel(draft.startAtIso || popup.startAtIso, draft.endAtIso || popup.endAtIso),
          quantity: Math.max(1, Math.trunc(Number(draft.quantity) || 1)),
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
          explore.type,
          explore.category,
          this.order(),
          explore.startDate?.getTime() ?? 'start',
          explore.endDate?.getTime() ?? 'end',
          explore.startTime,
          explore.endTime
        ].join(':')
      : '';
    const signature = `${contextKey}:${cards.map(card => [
      card.id,
      card.quantity ?? '',
      card.capacityTotal,
      card.requests.length,
      this.availabilityLabel(this.availableQuantity(card))
    ].join(':')).join('|')}`;

    if (contextKey !== this.lastContextKey) {
      this.lastContextKey = contextKey;
      this.lastCardsSignature = signature;
      this.lastCardCount = cards.length;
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

    if (signature === this.lastCardsSignature) {
      return;
    }

    const previousCardCount = this.lastCardCount;
    this.lastCardsSignature = signature;
    this.lastCardCount = cards.length;
    if (cards.length <= previousCardCount) {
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
      ownerAvatarUrl: this.ownerAvatarUrl(card),
      availabilityLabel: this.availabilityLabel(available),
      canBorrow: available > 0,
      canReportOwner: this.canReportOwner(card)
    }), selection: this.chatShare.selection(this.shareItem(card)) };
  };

  protected shareItem(card: ResourceAssetDTO) {
    const asset = this.toAssetDto(card);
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
        ? this.assetTypeAggregatePalette(explore.type)
        : this.assetCategoryPalette(explore.category),
      layout: 'pill'
    };
  }

  protected categoryMenuItems(explore: AssetExplorePopupViewState): readonly AppMenuItem<string, AssetExploreMenuContext>[] {
    const selectedType = explore.type;
    const items: AppMenuItem<string, AssetExploreMenuContext>[] = [];
    for (const type of AppConstants.ASSET_TYPES) {
      const options = explore.categoryOptions.filter(option => AssetDefaultsBuilder.assetCategoryType(option) === type);
      if (options.length === 0) {
        continue;
      }
      items.push({
        id: `asset-explore-category-${type.toLowerCase()}`,
        label: AssetDefaultsBuilder.assetTypeLabel(type),
        icon: AssetDefaultsBuilder.assetTypeIcon(type),
        kind: 'branch',
        active: selectedType === type,
        palette: this.resourceTypePalette(type),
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
      palette: this.assetCategoryPalette(option),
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
      palette: this.assetTypeAggregatePalette(type),
      surface: 'tinted',
      context: { menu: 'asset-explore-category', type, category: '' }
    };
  }

  protected selectOrder(order: AssetExploreOrder, event: Event): void {
    event.stopPropagation();
    this.order.set(order);
    const cards = this.popupViewState()?.cards ?? [];
    this.syncVisibleCards(cards, this.lastCardCount);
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
    const card = this.resourcePopupStore.assetExplorePopupRef()?.cards.find(item => item.id === viewId) ?? null;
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
      if (loadedCard) {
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
    if (!dialog || !dialog.borrowWindow) {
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
    if (!dialog || !dialog.borrowWindow) {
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
      error: this.borrowAvailabilityError(
        EventResourceAssetExploreComponent.BORROW_QUANTITY,
        dialog.availableQuantity
      )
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
    const normalizedPolicyId = `${policyId ?? ''}`.trim();
    if (!normalizedPolicyId) {
      return;
    }
    const card = this.resolveCard(dialog.cardId);
    const policy = (card && AssetCardBuilder.assetPoliciesEnabled(card) ? card.policies ?? [] : [])
      .find(item => `${item.id ?? ''}`.trim() === normalizedPolicyId);
    if (!policy || policy.required !== false) {
      return;
    }
    const nextAccepted = new Set(dialog.acceptedPolicyIds);
    if (nextAccepted.has(normalizedPolicyId)) {
      nextAccepted.delete(normalizedPolicyId);
    } else {
      nextAccepted.add(normalizedPolicyId);
    }
    const invalidated = this.invalidateBorrowCheckout(dialog);
    this.resourcePopupStore.assetExploreBorrowDialogRef.set({
      ...invalidated,
      acceptedPolicyIds: [...nextAccepted],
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

  protected canSubmitBorrow(): boolean {
    const dialog = this.resourcePopupStore.assetExploreBorrowDialogRef();
    if (!dialog || dialog.busy || dialog.availableQuantity <= 0) {
      return false;
    }
    const card = this.resolveCard(dialog.cardId);
    if (!card) {
      return false;
    }
    const acceptedPolicyIds = new Set(dialog.acceptedPolicyIds.map(item => item.trim()).filter(Boolean));
    if ((AssetCardBuilder.assetPoliciesEnabled(card) ? card.policies ?? [] : [])
      .some(policy => policy.required !== false && !acceptedPolicyIds.has(`${policy.id ?? ''}`.trim()))) {
      return false;
    }
    const pricing = this.resolveBorrowPricing(
      card,
      dialog.startAtIso,
      dialog.endAtIso,
      EventResourceAssetExploreComponent.BORROW_QUANTITY
    );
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

  protected confirmBorrow(event?: Event): void {
    event?.stopPropagation();
    const dialog = this.resourcePopupStore.assetExploreBorrowDialogRef();
    const popup = this.resourcePopupStore.assetExplorePopupRef();
    const context = this.resourcePopupStore.popupContextRef();
    if (!dialog || !popup || !context) {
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
    const availabilityError = this.borrowAvailabilityError(quantity, availableQuantity);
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
    if (!this.canSubmitBorrow()) {
      return;
    }

    const activeUser = this.activeUser();
    const requestVersion = ++this.pendingBorrowRequestVersion;
    const pricing = this.resolveBorrowPricing(card, dialog.startAtIso, dialog.endAtIso, quantity);
    const paymentRequired = pricing.amount > 0;
    const onlinePayment = paymentRequired && !this.cashOnly();
    const lineItems: ActivityContracts.EventCheckoutLineItem[] = [
      {
        id: `resource:${card.id}`,
        kind: 'resource',
        label: card.title,
        detail: this.timeframeLabel(dialog.startAtIso, dialog.endAtIso)
          || this.i18n.translate('asset.borrow.request'),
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
      this.resourcePopupStore.assetExploreBorrowDialogRef.set({
        ...dialog,
        checkoutSessionId: null,
        paymentStep: false,
        busy: true,
        error: null
      });
      void this.eventsService.saveCheckoutBasket(checkoutRequest!)
        .then(savedBasket => {
          const currentDialog = this.resourcePopupStore.assetExploreBorrowDialogRef();
          if (!savedBasket || !currentDialog || requestVersion !== this.pendingBorrowRequestVersion) {
            throw new Error(this.i18n.translate('asset.borrow.error.checkout'));
          }
          const nextDialog: AssetExploreBorrowDialogState = {
            ...currentDialog,
            checkoutSessionId: null,
            paymentStep: true,
            confirmedSelectionSignature: this.borrowSelectionSignature(currentDialog),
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
          const currentDialog = this.resourcePopupStore.assetExploreBorrowDialogRef();
          if (!currentDialog || requestVersion !== this.pendingBorrowRequestVersion) {
            return;
          }
          this.resourcePopupStore.assetExploreBorrowDialogRef.set({
            ...currentDialog,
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
    this.resourcePopupStore.assetExploreBorrowDialogRef.set({
      ...dialog,
      busy: true,
      error: null
    });
    const checkoutSessionPromise = onlinePayment
      ? this.eventsService.authorizeCheckout(checkoutRequest!)
      : Promise.resolve(null);

    void checkoutSessionPromise
      .then(async session => {
        if (onlinePayment && (!session || !session.id)) {
          throw new Error(this.i18n.translate('asset.borrow.error.payment'));
        }
        if (onlinePayment && session) {
          const currentDialog = this.resourcePopupStore.assetExploreBorrowDialogRef();
          if (!currentDialog || requestVersion !== this.pendingBorrowRequestVersion) {
            throw new Error(this.i18n.translate('asset.borrow.error.payment'));
          }
          const pendingDialog: AssetExploreBorrowDialogState = {
            ...currentDialog,
            checkoutSessionId: session.id,
            paymentStep: true,
            busy: true,
            error: null
          };
          this.resourcePopupStore.assetExploreBorrowDialogRef.set(pendingDialog);
          this.saveBorrowDraft(activeUser.id, context.subEvent.id, pendingDialog);
          await this.paymentAuthorization.completeCustomerAction(
            session,
            activeUser.id,
            card.id,
            providerWindow
          );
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
              inventoryApplied: false
            }
          )
        };
        const nextCard: ResourceAssetDTO = {
          ...card,
          quantity: AssetCardBuilder.storedQuantityValue(card),
          requests: [
            nextRequest,
            ...card.requests
              .filter(request => request.id !== nextRequest.id)
              .map(request => ({
                ...request,
                booking: request.booking
                  ? {
                      ...request.booking,
                      acceptedPolicyIds: [...(request.booking.acceptedPolicyIds ?? [])]
                    }
                  : null
              }))
          ]
        };
        return this.assetsService.saveOwnedAsset(dialog.ownerUserId, this.toAssetDetailDto(nextCard));
      })
      .then(async savedCard => {
        const currentDialog = this.resourcePopupStore.assetExploreBorrowDialogRef();
        const currentPopup = this.resourcePopupStore.assetExplorePopupRef();
        if (!currentDialog || !currentPopup || requestVersion !== this.pendingBorrowRequestVersion) {
          return;
        }
        const persistedState = await this.persistBorrowedAssetAssignment(
          context,
          savedCard
        );
        const persistedDialog = this.resourcePopupStore.assetExploreBorrowDialogRef();
        const persistedPopup = this.resourcePopupStore.assetExplorePopupRef();
        if (!persistedDialog || !persistedPopup || requestVersion !== this.pendingBorrowRequestVersion) {
          return;
        }
        if (checkoutRequest) {
          await this.eventsService.updateCheckoutBasketState({
            userId: activeUser.id,
            sourceId: card.id,
            slotSourceId: null,
            checkoutState: onlinePayment ? 'pay' : 'confirmed',
            resultState: 'succeeded',
            checkoutSessionId: persistedDialog.checkoutSessionId,
            checkoutRequest
          });
        }
        this.clearBorrowDraftState(activeUser.id, context.subEvent.id, currentDialog.cardId);
        this.signalBorrowedAssetMemberDelta(
          context,
          savedCard,
          persistedState,
          submittedRequestId
        );
        this.attachBoughtAssetToSubEventLocally(context, savedCard, persistedState);
        this.clearLocalReservation(context.subEvent.id, savedCard.id);
        const remainingAvailability = this.availableQuantityForWindow(
          savedCard,
          currentDialog.startAtIso,
          currentDialog.endAtIso
        );
        const nextCards = remainingAvailability <= 0
          ? persistedPopup.cards.filter(cardItem => cardItem.id !== savedCard.id)
          : persistedPopup.cards.map(cardItem => cardItem.id === savedCard.id ? this.cloneAsset(savedCard) : cardItem);
        this.resourcePopupStore.assetExplorePopupRef.set({
          ...persistedPopup,
          cards: nextCards
        });
        this.dismissBorrowDialog(persistedDialog);
      })
      .catch(error => {
        const currentDialog = this.resourcePopupStore.assetExploreBorrowDialogRef();
        if (!currentDialog || requestVersion !== this.pendingBorrowRequestVersion) {
          return;
        }
        if (checkoutRequest) {
          void this.eventsService.updateCheckoutBasketState({
            userId: activeUser.id,
            sourceId: card.id,
            slotSourceId: null,
            checkoutState: onlinePayment ? 'pay' : 'confirmed',
            resultState: 'failed',
            checkoutSessionId: currentDialog.checkoutSessionId,
            checkoutRequest
          });
        }
        this.resourcePopupStore.assetExploreBorrowDialogRef.set({
          ...currentDialog,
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
    if (dialog && context && !dialog.busy && this.shouldPersistBorrowDraft(dialog, context.subEvent.id, activeUserId)) {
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
      ? this.readBorrowDraft(activeUserId, context.subEvent.id, dialog.cardId)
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
      onConfirm: async () => this.cancelBorrowLifecycle(dialog)
    });
  }

  private async cancelBorrowLifecycle(dialog: AssetExploreBorrowDialogState): Promise<void> {
    const currentDialog = this.resourcePopupStore.assetExploreBorrowDialogRef();
    const context = this.resourcePopupStore.popupContextRef();
    const activeUserId = this.activeUser().id.trim();
    if (!currentDialog || currentDialog.cardId !== dialog.cardId || !context || !activeUserId) {
      throw new Error('Unable to resolve the current borrow basket.');
    }
    await this.eventsService.updateCheckoutBasketState({
      userId: activeUserId,
      sourceId: dialog.cardId,
      slotSourceId: null,
      checkoutState: 'cancelled',
      resultState: 'deleted',
      checkoutSessionId: currentDialog.checkoutSessionId
    });
    this.clearBorrowDraftState(activeUserId, context.subEvent.id, dialog.cardId);
    this.dismissBorrowDialog(currentDialog);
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
    const requestKey = this.queryKey(pageQuery, pageQuery.order);
    try {
      const result = await this.assetsService.queryVisibleAssetsPage(pageQuery);
      const current = this.resourcePopupStore.assetExplorePopupRef();
      if (!current || this.queryKey(this.queryFromPopup(current), pageQuery.order) !== requestKey) {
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
      if (current && this.queryKey(this.queryFromPopup(current), pageQuery.order) === requestKey) {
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
    let nextVisibleCount = Math.min(cards.length, visibleCount);
    if (cards.length > previousCardCount && allCardsWereVisible) {
      nextVisibleCount = Math.min(cards.length, visibleCount + (cards.length - previousCardCount));
    }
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
    const nextById = new Map<string, ResourceAssetDTO>();
    const source = replace ? [] : popup.cards;
    for (const card of source) {
      nextById.set(card.id, this.cloneAsset(card));
    }
    for (const card of items) {
      nextById.set(card.id, this.cloneAsset(card));
    }
    this.resourcePopupStore.assetExplorePopupRef.set({
      ...popup,
      loading: false,
      error: null,
      cards: [...nextById.values()]
    });
  }

  private cardsForView(source: readonly ResourceAssetDTO[] = this.popupViewState()?.cards ?? []): ResourceAssetDTO[] {
    const availability = (card: ResourceAssetDTO) => this.availableQuantity(card);
    const cards = [...source].filter(card => availability(card) > 0);
    const price = (card: ResourceAssetDTO) => this.priceAmount(card);
    const policyCount = (card: ResourceAssetDTO) => AssetCardBuilder.assetPoliciesEnabled(card) ? (card.policies ?? []).length : 0;
    cards.sort((left, right) => {
      if (this.order() === 'lowest-price') {
        const priceDelta = price(left) - price(right);
        if (priceDelta !== 0) {
          return priceDelta;
        }
        const availabilityDelta = availability(right) - availability(left);
        if (availabilityDelta !== 0) {
          return availabilityDelta;
        }
      } else if (this.order() === 'fewest-policies') {
        const policyDelta = policyCount(left) - policyCount(right);
        if (policyDelta !== 0) {
          return policyDelta;
        }
        const availabilityDelta = availability(right) - availability(left);
        if (availabilityDelta !== 0) {
          return availabilityDelta;
        }
      } else {
        const availabilityDelta = availability(right) - availability(left);
        if (availabilityDelta !== 0) {
          return availabilityDelta;
        }
        const priceDelta = price(left) - price(right);
        if (priceDelta !== 0) {
          return priceDelta;
        }
      }
      return left.title.localeCompare(right.title)
        || (left.ownerName ?? '').localeCompare(right.ownerName ?? '')
        || left.id.localeCompare(right.id);
    });
    return cards;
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
      const count = AssetCardBuilder.assetPoliciesEnabled(card) ? (card.policies ?? []).length : 0;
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

  private queryKey(query: AppDTOs.AssetExploreQueryDTO, order: AssetExploreOrder = this.order()): string {
    return [
      query.userId.trim(),
      query.type,
      `${query.category ?? ''}`.trim(),
      `${query.startAtIso ?? ''}`.trim(),
      `${query.endAtIso ?? ''}`.trim(),
      order
    ].join('|');
  }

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
    const totalQuantity = AssetCardBuilder.storedQuantityValue(card);
    const overlappingCommitted = card.requests
      .filter(request => request.status === 'accepted'
        || request.requestKind === 'manual'
        || (request.status === 'pending' && request.requestKind === 'borrow'))
      .filter(request => request.booking?.inventoryApplied !== true)
      .filter(request => this.isWindowOverlap(request, startAtIso, endAtIso))
      .reduce((sum, request) => sum + this.requestQuantity(request), 0);
    const locallyReserved = this.localReservedQuantity(card, startAtIso, endAtIso);
    return Math.max(0, totalQuantity - overlappingCommitted - locallyReserved);
  }

  private localReservedQuantity(card: ResourceAssetDTO, startAtIso: string, endAtIso: string): number {
    const subEventId = `${this.resourcePopupStore.popupContextRef()?.subEvent.id ?? ''}`.trim();
    if (!subEventId) {
      return 0;
    }
    const reservation = this.localReservationsByKey.get(this.localReservationKey(subEventId, card.id));
    if (!reservation) {
      return 0;
    }
    return this.isRangeOverlap(reservation.startAtIso, reservation.endAtIso, startAtIso, endAtIso)
      ? reservation.quantity
      : 0;
  }

  private rememberLocalReservation(subEventId: string, assetId: string, startAtIso: string, endAtIso: string, quantity: number): void {
    const normalizedSubEventId = subEventId.trim();
    const normalizedAssetId = assetId.trim();
    if (!normalizedSubEventId || !normalizedAssetId) {
      return;
    }
    this.localReservationsByKey.set(this.localReservationKey(normalizedSubEventId, normalizedAssetId), {
      startAtIso: startAtIso.trim(),
      endAtIso: endAtIso.trim(),
      quantity: Math.max(1, Math.trunc(Number(quantity) || 1))
    });
  }

  private clearLocalReservation(subEventId: string, assetId: string): void {
    const normalizedSubEventId = subEventId.trim();
    const normalizedAssetId = assetId.trim();
    if (!normalizedSubEventId || !normalizedAssetId) {
      return;
    }
    this.localReservationsByKey.delete(this.localReservationKey(normalizedSubEventId, normalizedAssetId));
  }

  private localReservationKey(subEventId: string, assetId: string): string {
    return `${subEventId}:${assetId}`;
  }

  private async openServiceChat(card: ResourceAssetDTO, event?: Event): Promise<void> {
    event?.stopPropagation();
    const context = this.resourcePopupStore.popupContextRef();
    const activeUserId = this.activeUser().id.trim();
    const ownerUserId = `${card.ownerUserId ?? ''}`.trim();
    if (!context || !activeUserId || !ownerUserId || ownerUserId === activeUserId) {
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
    await this.openStackedServiceChat(chat);
  }

  private async openStackedServiceChat(chat: ChatDTO): Promise<void> {
    await this.activitiesStore.ensureEventChatPopupLoaded();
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
    const activeUserId = this.activeUser().id.trim();
    const draft = this.readBorrowDraft(activeUserId, context.subEvent.id, card.id);
    const startAtIso = `${draft?.startAtIso ?? popup.startAtIso}`.trim() || popup.startAtIso;
    const endAtIso = `${draft?.endAtIso ?? popup.endAtIso}`.trim() || popup.endAtIso;
    const availableQuantity = this.availableQuantityForWindow(card, startAtIso, endAtIso);
    const requestedQuantity = EventResourceAssetExploreComponent.BORROW_QUANTITY;
    const activePolicies = AssetCardBuilder.assetPoliciesEnabled(card) ? card.policies ?? [] : [];
    const validPolicyIds = new Set(activePolicies.map(policy => `${policy.id ?? ''}`.trim()).filter(Boolean));
    const requiredPolicyIds = activePolicies
      .filter(policy => policy.required !== false)
      .map(policy => `${policy.id ?? ''}`.trim())
      .filter(Boolean);
    if (popup.error) {
      this.resourcePopupStore.assetExplorePopupRef.set({
        ...popup,
        error: null
      });
    }
    const nextDialog: AssetExploreBorrowDialogState = {
      cardId: card.id,
      ownerUserId,
      quantity: requestedQuantity,
      startAtIso,
      endAtIso,
      borrowWindow: null,
      availableQuantity,
      acceptedPolicyIds: [...new Set([
        ...requiredPolicyIds,
        ...(draft?.acceptedPolicyIds ?? [])
      ])]
        .map(policyId => `${policyId ?? ''}`.trim())
        .filter(policyId => validPolicyIds.has(policyId)),
      checkoutSessionId: `${
        draft?.checkoutSessionId
        ?? ''
      }`.trim() || null,
      paymentMethod: draft?.paymentMethod ? { ...draft.paymentMethod } : null,
      paymentStep: Boolean(
        draft?.confirmedSelectionSignature && !this.borrowDraftSelectionChanged(draft)
      ),
      confirmedSelectionSignature: draft?.confirmedSelectionSignature ?? null,
      expiresAtIso: draft?.expiresAtIso ?? null,
      busy: false,
      error: this.borrowAvailabilityError(requestedQuantity, availableQuantity)
    };
    this.resourcePopupStore.assetExploreBorrowDialogRef.set(nextDialog);
    void this.openBorrowCheckoutEditor(card, nextDialog);
  }

  private async openBorrowCheckoutEditor(
    card: ResourceAssetDTO,
    dialog: AssetExploreBorrowDialogState
  ): Promise<void> {
    const ownerUserId = `${card.ownerUserId ?? dialog.ownerUserId ?? ''}`.trim();
    const generation = this.assetStore.openAssetEditorEdit({
      cardId: card.id,
      form: AssetCardBuilder.buildAssetFormFromCard(card),
      visibility: AssetCardBuilder.visibilityFromCard(card),
      loading: Boolean(ownerUserId),
      readOnly: true,
      parentZIndex: this.assetExplorePopupZIndex(),
      runtimeAssignment: this.borrowRuntimeAssignmentState(dialog),
      checkout: this.borrowCheckoutState(card, dialog)
    });
    void this.assetPopupStore.ensureAssetPopupLoaded();
    if (!ownerUserId) {
      this.assetStore.setAssetEditorLoading(false);
      return;
    }
    try {
      const context = this.resourcePopupStore.popupContextRef();
      if (!context) {
        throw new Error(this.i18n.translate('asset.borrow.error.checkout'));
      }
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
      if (!this.assetStore.isCurrentAssetEditorLoad(generation, card.id)) {
        return;
      }
      const loadedBorrowWindow = loadedCard?.borrowWindow;
      const borrowWindow = loadedBorrowWindow?.eventId.trim() === eventId
        && loadedBorrowWindow.subEventId.trim() === context.subEvent.id.trim()
        ? loadedBorrowWindow
        : null;
      const normalizedSelection = borrowWindow
        ? this.normalizeBorrowSelectionToWindow(dialog.startAtIso, dialog.endAtIso, borrowWindow)
        : null;
      if (loadedCard && borrowWindow && normalizedSelection) {
        this.assetStore.applyAssetEditorForm(
          loadedCard.id,
          AssetCardBuilder.visibilityFromCard(loadedCard),
          AssetCardBuilder.buildAssetFormFromCard(loadedCard)
        );
        const popup = this.resourcePopupStore.assetExplorePopupRef();
        if (popup) {
          this.resourcePopupStore.assetExplorePopupRef.set({
            ...popup,
            cards: popup.cards.map(item =>
              item.id === loadedCard.id ? this.cloneAsset(loadedCard) : item
            )
          });
        }
        const currentDialog = this.resourcePopupStore.assetExploreBorrowDialogRef();
        if (currentDialog?.cardId === loadedCard.id) {
          const activePolicies = AssetCardBuilder.assetPoliciesEnabled(loadedCard) ? loadedCard.policies ?? [] : [];
          const validPolicyIds = new Set(activePolicies.map(policy => `${policy.id ?? ''}`.trim()).filter(Boolean));
          const requiredPolicyIds = activePolicies
            .filter(policy => policy.required !== false)
            .map(policy => `${policy.id ?? ''}`.trim())
            .filter(Boolean);
          const availableQuantity = this.availableQuantityForWindow(
            loadedCard,
            normalizedSelection.startAtIso,
            normalizedSelection.endAtIso
          );
          const quantity = EventResourceAssetExploreComponent.BORROW_QUANTITY;
          this.resourcePopupStore.assetExploreBorrowDialogRef.set({
            ...currentDialog,
            startAtIso: normalizedSelection.startAtIso,
            endAtIso: normalizedSelection.endAtIso,
            borrowWindow: { ...borrowWindow },
            availableQuantity,
            quantity,
            acceptedPolicyIds: [...new Set([
              ...requiredPolicyIds,
              ...currentDialog.acceptedPolicyIds
            ])].filter(policyId => validPolicyIds.has(policyId)),
            error: this.borrowAvailabilityError(quantity, availableQuantity)
          });
        }
      } else {
        const currentDialog = this.resourcePopupStore.assetExploreBorrowDialogRef();
        if (currentDialog?.cardId === card.id) {
          this.resourcePopupStore.assetExploreBorrowDialogRef.set({
            ...currentDialog,
            borrowWindow: null,
            error: this.i18n.translate('asset.borrow.error.checkout')
          });
        }
      }
      this.assetStore.setAssetEditorLoading(false);
    } catch {
      if (this.assetStore.isCurrentAssetEditorLoad(generation, card.id)) {
        const currentDialog = this.resourcePopupStore.assetExploreBorrowDialogRef();
        if (currentDialog?.cardId === card.id) {
          this.resourcePopupStore.assetExploreBorrowDialogRef.set({
            ...currentDialog,
            borrowWindow: null,
            error: this.i18n.translate('asset.borrow.error.checkout')
          });
        }
        this.assetStore.setAssetEditorLoading(false);
      }
    }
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
      pricingPreview: this.borrowPricingRuntimePreview(
        card,
        dialog.startAtIso,
        dialog.endAtIso,
        EventResourceAssetExploreComponent.BORROW_QUANTITY
      ),
      acceptedPolicyIds: [...dialog.acceptedPolicyIds],
      paymentMethod: dialog.paymentMethod ? { ...dialog.paymentMethod } : null,
      footerItems: this.borrowCheckoutFooterItems(card, dialog),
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
    dialog: AssetExploreBorrowDialogState
  ): readonly AppMenuItem<string>[] {
    const pricing = this.resolveBorrowPricing(
      card,
      dialog.startAtIso,
      dialog.endAtIso,
      EventResourceAssetExploreComponent.BORROW_QUANTITY
    );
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
        disabled: !this.canSubmitBorrow()
          || dialog.busy
          || (
            pricing.amount > 0
            && dialog.paymentStep
            && !this.cashOnly()
            && !dialog.paymentMethod
          ),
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
    dialog?: Pick<AssetExploreBorrowDialogState, 'borrowWindow' | 'paymentStep' | 'busy'>
  ): DateInputModel {
    const borrowWindow = dialog?.borrowWindow ?? null;
    return {
      mode: 'range',
      precision: 'minute',
      valueFormat: 'iso-date-time',
      disabled: dialog !== undefined
        && (!borrowWindow || dialog.paymentStep === true || dialog.busy === true),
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

  private borrowPricingRuntimePreview(
    card: ResourceAssetDTO,
    startAtIso: string,
    endAtIso: string,
    quantity: number,
    storedAmount?: number | null,
    storedCurrency?: string | null,
    paymentAudit?: ActivityContracts.EventCheckoutPaymentAudit | null
  ): AssetEditorCheckoutState['pricingPreview'] {
    if (paymentAudit) {
      const currency = `${paymentAudit.currency ?? 'USD'}`.trim() || 'USD';
      const auditRows = paymentAudit.pricingSummaryRows.length > 0
        ? paymentAudit.pricingSummaryRows.map(row => ({ ...row }))
        : paymentAudit.lineItems.map((lineItem, index) => ({
            key: `base-payment-audit-${lineItem.id || index}`,
            label: lineItem.label,
            detail: lineItem.detail || this.timeframeLabel(startAtIso, endAtIso),
            amount: Math.max(0, Number(lineItem.amount) || 0),
            currency: lineItem.currency?.trim() || currency,
            multiplier: null
          }));
      return {
        rows: auditRows.length > 0
          ? auditRows
          : [{
              key: 'base-payment-audit',
              label: card.title,
              detail: this.timeframeLabel(startAtIso, endAtIso),
              amount: Math.max(0, Number(paymentAudit.amount) || 0),
              currency
            }],
        totalAmount: Math.max(0, Number(paymentAudit.amount) || 0),
        currency
      };
    }
    const calculated = this.resolveBorrowPricing(card, startAtIso, endAtIso, quantity);
    const amount = Number.isFinite(storedAmount) ? Math.max(0, Number(storedAmount)) : calculated.amount;
    const currency = `${storedCurrency ?? calculated.currency ?? 'USD'}`.trim() || 'USD';
    const useCalculatedRows = !Number.isFinite(storedAmount) || amount === calculated.amount;
    return {
      rows: useCalculatedRows
        ? calculated.rows.map(row => ({ ...row }))
        : [{
            key: 'base-borrow',
            label: 'pricing.base',
            detail: this.timeframeLabel(startAtIso, endAtIso),
            amount,
            currency
          }],
      totalAmount: amount,
      currency
    };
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

  private borrowSelectionSignature(
    dialog: Pick<AssetExploreBorrowDialogState, 'quantity' | 'startAtIso' | 'endAtIso' | 'acceptedPolicyIds'>
  ): string {
    return assetBorrowSelectionSignature(dialog);
  }

  private borrowSelectionChanged(dialog: AssetExploreBorrowDialogState): boolean {
    const baseline = dialog.confirmedSelectionSignature?.trim() ?? '';
    return Boolean(baseline) && this.borrowSelectionSignature(dialog) !== baseline;
  }

  private borrowDraftSelectionChanged(draft: AssetBorrowDraft): boolean {
    const baseline = draft.confirmedSelectionSignature?.trim() ?? '';
    return Boolean(baseline) && assetBorrowSelectionSignature(draft) !== baseline;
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

  private borrowAvailabilityError(requestedQuantity: number, availableQuantity: number): string | null {
    if (availableQuantity <= 0) {
      return 'This asset is no longer available for the selected date range.';
    }
    if (requestedQuantity > availableQuantity) {
      return availableQuantity === 1
        ? 'Only 1 item is still available for the selected date range.'
        : `Only ${availableQuantity} items are still available for the selected date range.`;
    }
    return null;
  }

  private listBorrowDrafts(userId: string, subEventId: string): AssetBorrowDraft[] {
    return this.assetBorrowDraftStore.list(userId, subEventId);
  }

  private readBorrowDraft(userId: string, subEventId: string, cardId: string): AssetBorrowDraft | null {
    return this.assetBorrowDraftStore.read(userId, subEventId, cardId);
  }

  private saveBorrowDraft(userId: string, subEventId: string, dialog: AssetExploreBorrowDialogState): void {
    if (!userId.trim() || !subEventId.trim() || !dialog.cardId.trim()) {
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
      acceptedPolicyIds: [...new Set(dialog.acceptedPolicyIds)].map(item => item.trim()).filter(Boolean),
      checkoutSessionId: dialog.checkoutSessionId?.trim() || null,
      paymentMethod: dialog.paymentMethod ? { ...dialog.paymentMethod } : null,
      paymentStep: dialog.paymentStep,
      confirmedSelectionSignature: dialog.confirmedSelectionSignature?.trim() || null,
      expiresAtIso: dialog.expiresAtIso?.trim() || null,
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
      || this.readBorrowDraft(userId, subEventId, dialog.cardId)
    );
  }

  private activeUser(): UserDto {
    const activeUserId = this.userProfileStore.activeUserId().trim();
    return this.userProfileStore.activeUserProfile()
      ?? this.usersService.peekCachedUserById(activeUserId)
      ?? this.users[0]
      ?? this.createFallbackUser(activeUserId);
  }

  private ownerAvatarUrl(card: ResourceAssetDTO): string | null {
    const projectedOwnerAvatarUrl = `${card.ownerAvatarUrl ?? ''}`.trim();
    if (projectedOwnerAvatarUrl) {
      return projectedOwnerAvatarUrl;
    }
    const ownerUserId = `${card.ownerUserId ?? ''}`.trim();
    if (!ownerUserId) {
      return null;
    }
    const owner = this.resolveOwnerUser(card);
    return owner?.images?.map(image => image.trim()).find(Boolean) ?? null;
  }

  private resolveOwnerUser(card: ResourceAssetDTO): UserDto {
    const ownerUserId = `${card.ownerUserId ?? ''}`.trim();
    return this.userProfileStore.getUserProfile(ownerUserId)
      ?? this.gameService.getGameCardsUsersSnapshot().find(user => user.id === ownerUserId)
      ?? this.usersService.peekCachedUserById(ownerUserId)
      ?? {
        ...this.createFallbackUser(ownerUserId),
        name: card.ownerName?.trim() || 'Asset owner',
        initials: ActivityUtils.initialsFromText(card.ownerName?.trim() || 'Asset owner')
      };
  }

  private get users(): UserDto[] {
    return this.usersService.peekCachedUsers();
  }

  private ownedAssetCards(): ResourceAssetDTO[] {
    return this.assetStore.assetCards();
  }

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
    return this.resourcePopupStore.assetExplorePopupRef()?.cards.find(card => card.id === normalizedCardId) ?? null;
  }

  private assetCardToResourceCard(card: ResourceAssetDTO, subEventId: string): AppDTOs.SubEventResourceCardDTO {
    const managerUserId = `${card.ownerUserId ?? ''}`.trim() || null;
    return {
      id: `asset-explore-view-${card.id}`,
      type: card.type,
      sourceAssetId: card.id,
      title: card.title,
      subtitle: card.subtitle,
      city: card.city,
      details: this.assetDetailText(card),
      imageUrl: card.imageUrl,
      sourceLink: this.assetSourceLink(card),
      routes: this.normalizeRoutes(card.type, card.routes),
      capacityTotal: Math.max(0, card.capacityTotal),
      accepted: card.type === AppConstants.ASSET_TYPE_SUPPLIES
        ? this.subEventSupplyProvidedCount(card.id, subEventId)
        : this.assetAcceptedCount(card, subEventId),
      pending: this.assetPendingCount(card, subEventId),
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
    for (const type of AppConstants.ASSET_TYPES) {
      const key = this.assignmentKey(context.subEvent.id, type);
      this.resourcePopupStore.assignedAssetIdsByKey[key] = [...(nextPersistedState.assetAssignmentIds[type] ?? [])];
      this.resourcePopupStore.assignedAssetSettingsByKey[key] = {
        ...(nextPersistedState.assetSettingsByType[type] ?? {})
      };
    }
    for (const key of Object.keys(this.resourcePopupStore.supplyContributionEntriesByAssignmentKey)) {
      if (key.startsWith(`${context.subEvent.id}:`)) {
        delete this.resourcePopupStore.supplyContributionEntriesByAssignmentKey[key];
      }
    }
    for (const [assetId, entries] of Object.entries(nextPersistedState.supplyContributionEntriesByAssetId)) {
      this.resourcePopupStore.supplyContributionEntriesByAssignmentKey[
        this.supplyAssignmentKey(context.subEvent.id, assetId)
      ] = entries.map(entry => ({ ...entry }));
    }
    const activeContext = this.resourcePopupStore.popupContextRef();
    if (activeContext?.subEvent.id === context.subEvent.id) {
      const nextFallbackCards = this.cloneFallbackCards(activeContext.fallbackCardsByType);
      const existingCards = nextFallbackCards[card.type] ?? [];
      nextFallbackCards[card.type] = [
        ...existingCards.filter(item => item.id !== card.id),
        this.assignedFallbackAssetSnapshot(context.subEvent.id, card)
      ];
      const nextContext = {
        ...activeContext,
        fallbackCardsByType: nextFallbackCards
      };
      this.resourcePopupStore.popupContextRef.set(nextContext);
      this.syncMetrics(false, nextPersistedState, false);
      return;
    }
    this.syncMetrics(false, nextPersistedState, false);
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
    type: AppConstants.AssetType
  ): { capacityMin: number; capacityMax: number } {
    if (type === AppConstants.ASSET_TYPE_TRANSPORT) {
      return {
        capacityMin: Math.max(0, Math.trunc(Number(subEvent.carsCapacityMin) || 0)),
        capacityMax: Math.max(0, Math.trunc(Number(subEvent.carsCapacityMax) || 0))
      };
    }
    if (type === AppConstants.ASSET_TYPE_ACCOMMODATION) {
      return {
        capacityMin: Math.max(0, Math.trunc(Number(subEvent.accommodationCapacityMin) || 0)),
        capacityMax: Math.max(0, Math.trunc(Number(subEvent.accommodationCapacityMax) || 0))
      };
    }
    return {
      capacityMin: Math.max(0, Math.trunc(Number(subEvent.suppliesCapacityMin) || 0)),
      capacityMax: Math.max(0, Math.trunc(Number(subEvent.suppliesCapacityMax) || 0))
    };
  }

  private async persistBorrowedAssetAssignment(
    context: ResourcePopupContext,
    card: ResourceAssetDTO
  ): Promise<AppDTOs.ActivitySubEventResourceStateDTO> {
    const currentState = this.buildResourceState(context);
    if (!currentState) {
      throw new Error(this.i18n.translate('asset.borrow.error.send'));
    }
    const type = card.type;
    const currentIds = currentState.assetAssignmentIds[type] ?? [];
    const currentSettings = currentState.assetSettingsByType[type] ?? {};
    const capacityLimit = Math.max(0, card.capacityTotal);
    const activeUserId = this.activeUser().id;
    const assignedItemCount = card.requests.filter(request =>
      request.requestKind === 'borrow'
      && (request.status === 'pending' || request.status === 'accepted')
      && ActivityResourceBuilder.isSubEventScopedAssetRequest(
        request,
        context.subEvent.id,
        context.ownerId
      )
      && ActivityUtils.resolveAssetRequestUserId(request, this.users) === activeUserId
    ).length;
    const currentAssignment = currentSettings[card.id];
    const nextState: AppDTOs.ActivitySubEventResourceStateDTO = {
      ...currentState,
      assetAssignmentIds: {
        ...currentState.assetAssignmentIds,
        [type]: currentIds.includes(card.id) ? [...currentIds] : [...currentIds, card.id]
      },
      assetSettingsByType: {
        ...currentState.assetSettingsByType,
        [type]: {
          ...currentSettings,
          [card.id]: {
            ...currentAssignment,
            capacityMin: 0,
            capacityMax: currentAssignment?.capacityMax ?? capacityLimit,
            quantity: Math.max(
              EventResourceAssetExploreComponent.BORROW_QUANTITY,
              assignedItemCount
            ),
            addedByUserId: currentAssignment?.addedByUserId ?? activeUserId,
            routeEnabled: currentAssignment?.routeEnabled ?? (
              type === AppConstants.ASSET_TYPE_TRANSPORT
              && this.normalizeRoutes(type, card.routes).length > 0
            ),
            routes: currentAssignment?.routes ?? this.normalizeRoutes(type, card.routes)
          }
        }
      },
      supplyContributionEntriesByAssetId: type === AppConstants.ASSET_TYPE_SUPPLIES
        ? {
            ...currentState.supplyContributionEntriesByAssetId,
            [card.id]: [
              {
                id: `subevent-supply-row-${Date.now()}-${secureRandomUuid()}`,
                userId: activeUserId,
                quantity: EventResourceAssetExploreComponent.BORROW_QUANTITY,
                addedAtIso: UiDateUtils.toIsoDateTime(new Date())
              },
              ...(currentState.supplyContributionEntriesByAssetId[card.id] ?? [])
            ]
          }
        : { ...currentState.supplyContributionEntriesByAssetId },
      fallbackAssetCardsByType: {
        ...(currentState.fallbackAssetCardsByType ?? {}),
        [type]: [
          ...(currentState.fallbackAssetCardsByType?.[type] ?? [])
            .filter(existing => existing.id !== card.id),
          this.toAssetDetailDto(this.assignedFallbackAssetSnapshot(context.subEvent.id, card))
        ]
      }
    };
    const savedState = await this.activityResourcesService.replaceSubEventResourceState(nextState, undefined, {
      emitActivityResourceSync: false
    });
    if (!savedState?.assetAssignmentIds[type]?.includes(card.id)) {
      throw new Error(this.i18n.translate('asset.borrow.error.send'));
    }
    return savedState;
  }

  private syncMetrics(
    persistResourceState = false,
    persistedState: AppDTOs.ActivitySubEventResourceStateDTO | null = null,
    publishUpdate = true
  ): void {
    const context = this.resourcePopupStore.popupContextRef();
    if (!context) {
      return;
    }
    const previousPendingActivity = this.resourcePendingActivityCount(context.subEvent);
    let nextSubEvent = this.cloneSubEvent(context.subEvent);
    const cars = this.capacityMetrics(nextSubEvent, AppConstants.ASSET_TYPE_TRANSPORT);
    const accommodation = this.capacityMetrics(nextSubEvent, AppConstants.ASSET_TYPE_ACCOMMODATION);
    const supplies = this.capacityMetrics(nextSubEvent, AppConstants.ASSET_TYPE_SUPPLIES);
    ActivityResourceBuilder.assignCapacityMetrics(nextSubEvent, { cars: cars, accommodation: accommodation, supplies: supplies });
    nextSubEvent = ActivityResourceBuilder.withPersistedResourceMetrics(nextSubEvent, persistedState);
    const nextContext = {
      ...context,
      subEvent: nextSubEvent
    };
    this.resourcePopupStore.popupContextRef.set(nextContext);
    if (publishUpdate) {
      this.resourcePopupStore.publishSubEventResourceMetrics(nextContext, {
        activityDelta: this.resourcePendingActivityCount(nextSubEvent) - previousPendingActivity
      });
    }
    if (persistResourceState) {
      this.persistResourceState(nextContext);
    }
  }

  private resourcePendingActivityCount(subEvent: ContractTypes.SubEventDTO): number {
    return [
      subEvent.carsPending,
      subEvent.accommodationPending,
      subEvent.suppliesPending
    ].reduce((sum, value) => sum + Math.max(0, Math.trunc(Number(value) || 0)), 0);
  }

  private persistResourceState(context: ResourcePopupContext | null = this.resourcePopupStore.popupContextRef()): void {
    const nextState = this.buildResourceState(context);
    if (!nextState) {
      return;
    }
    void this.activityResourcesService.replaceSubEventResourceState(nextState);
  }

  private buildResourceState(context: ResourcePopupContext | null): AppDTOs.ActivitySubEventResourceStateDTO | null {
    if (!context) {
      return null;
    }
    const ownerId = context.ownerId.trim();
    const subEventId = context.subEvent.id.trim();
    const assetOwnerUserId = this.activeUser().id;
    if (!ownerId || !subEventId || !assetOwnerUserId) {
      return null;
    }
    return {
      ownerId,
      subEventId,
      assetOwnerUserId,
      assetAssignmentIds: {
        [AppConstants.ASSET_TYPE_TRANSPORT]: [...this.resolveAssignedAssetIds(subEventId, AppConstants.ASSET_TYPE_TRANSPORT)],
        [AppConstants.ASSET_TYPE_ACCOMMODATION]: [...this.resolveAssignedAssetIds(subEventId, AppConstants.ASSET_TYPE_ACCOMMODATION)],
        [AppConstants.ASSET_TYPE_SUPPLIES]: [...this.resolveAssignedAssetIds(subEventId, AppConstants.ASSET_TYPE_SUPPLIES)]
      },
      assetSettingsByType: {
        [AppConstants.ASSET_TYPE_TRANSPORT]: { ...this.getAssignedAssetSettings(subEventId, AppConstants.ASSET_TYPE_TRANSPORT) },
        [AppConstants.ASSET_TYPE_ACCOMMODATION]: { ...this.getAssignedAssetSettings(subEventId, AppConstants.ASSET_TYPE_ACCOMMODATION) },
        [AppConstants.ASSET_TYPE_SUPPLIES]: { ...this.getAssignedAssetSettings(subEventId, AppConstants.ASSET_TYPE_SUPPLIES) }
      },
      supplyContributionEntriesByAssetId: Object.fromEntries(
        this.resolveAssignedAssetIds(subEventId, AppConstants.ASSET_TYPE_SUPPLIES).map(assetId => [
          assetId,
          this.supplyContributionEntries(subEventId, assetId).map(entry => ({ ...entry }))
        ])
      ),
      fallbackAssetCardsByType: {
        [AppConstants.ASSET_TYPE_TRANSPORT]: this.persistedFallbackCards(context, AppConstants.ASSET_TYPE_TRANSPORT),
        [AppConstants.ASSET_TYPE_ACCOMMODATION]: this.persistedFallbackCards(context, AppConstants.ASSET_TYPE_ACCOMMODATION),
        [AppConstants.ASSET_TYPE_SUPPLIES]: this.persistedFallbackCards(context, AppConstants.ASSET_TYPE_SUPPLIES)
      }
    };
  }

  private capacityMetrics(subEvent: ContractTypes.SubEventDTO, type: AppConstants.AssetType): {
    joined: number;
    capacityMin: number;
    capacityMax: number;
    pending: number;
  } {
    const cards = this.assignedAssetCards(subEvent.id, type);
    const settings = this.getAssignedAssetSettings(subEvent.id, type);
    const capacityMax = cards.reduce((sum, card) => sum + (settings[card.id]?.capacityMax ?? Math.max(0, card.capacityTotal)), 0);
    const capacityMin = cards.reduce((sum, card) => sum + (settings[card.id]?.capacityMin ?? 0), 0);
    const pending = type === AppConstants.ASSET_TYPE_SUPPLIES
      ? 0
      : cards.reduce((sum, card) => sum + ActivityResourceBuilder.subEventOccupancyRequestCount(card, subEvent.id, 'pending'), 0);
    if (type === AppConstants.ASSET_TYPE_SUPPLIES) {
      return {
        joined: cards.reduce((sum, card) => sum + this.subEventSupplyProvidedCount(card.id, subEvent.id), 0),
        capacityMin,
        capacityMax,
        pending
      };
    }
    return {
      joined: cards.reduce((sum, card) => sum + ActivityResourceBuilder.subEventOccupancyRequestCount(card, subEvent.id, 'accepted'), 0),
      capacityMin,
      capacityMax,
      pending
    };
  }

  private assignedAssetCards(subEventId: string, type: AppConstants.AssetType): ResourceAssetDTO[] {
    return this.resolveAssignedAssetIds(subEventId, type)
      .map(id => this.resolveAssignedAssetCard(subEventId, type, id))
      .filter((card): card is ResourceAssetDTO => card !== null);
  }

  private getAssignedAssetSettings(subEventId: string, type: AppConstants.AssetType): Record<string, AppDTOs.SubEventAssignedAssetSettingsDTO> {
    const key = this.assignmentKey(subEventId, type);
    const assignedIds = this.resolveAssignedAssetIds(subEventId, type);
    const existing = this.resourcePopupStore.assignedAssetSettingsByKey[key] ?? {};
    const next: Record<string, AppDTOs.SubEventAssignedAssetSettingsDTO> = {};
    for (const assetId of assignedIds) {
      const source = this.resolveAssignedAssetCard(subEventId, type, assetId);
      if (!source) {
        continue;
      }
      const previous = existing[assetId];
      next[assetId] = {
        ...AssetCardBuilder.assignedAssetCapacities(source, previous),
        addedByUserId: previous?.addedByUserId ?? this.activeUser().id,
        routeEnabled: previous?.routeEnabled ?? this.normalizeRoutes(type, previous?.routes).length > 0,
        routes: this.normalizeRoutes(type, previous?.routes)
      };
    }
    this.resourcePopupStore.assignedAssetSettingsByKey[key] = next;
    return next;
  }

  private resolveAssignedAssetIds(subEventId: string, type: AppConstants.AssetType): string[] {
    const key = this.assignmentKey(subEventId, type);
    const eligibleIds = [
      ...this.ownedAssetCards().filter(card => card.type === type).map(card => card.id),
      ...this.fallbackAssetCards(subEventId, type).map(card => card.id)
    ];
    const eligible = new Set(eligibleIds);
    const stored = this.resourcePopupStore.assignedAssetIdsByKey[key];
    if (!stored) {
      this.resourcePopupStore.assignedAssetIdsByKey[key] = [];
      return [];
    }
    const normalized = stored.filter(id => eligible.has(id));
    if (normalized.length !== stored.length) {
      this.resourcePopupStore.assignedAssetIdsByKey[key] = [...normalized];
    }
    return normalized;
  }

  private resolveAssignedAssetCard(subEventId: string, type: AppConstants.AssetType, assetId: string): ResourceAssetDTO | null {
    return this.ownedAssetCards().find(card => card.id === assetId && card.type === type)
      ?? this.fallbackAssetCards(subEventId, type).find(card => card.id === assetId && card.type === type)
      ?? null;
  }

  private fallbackAssetCards(subEventId: string, type: AppConstants.AssetType): ResourceAssetDTO[] {
    const context = this.resourcePopupStore.popupContextRef();
    if (context?.subEvent.id !== subEventId) {
      return [];
    }
    return context.fallbackCardsByType[type] ?? [];
  }

  private persistedFallbackCards(context: ResourcePopupContext, type: AppConstants.AssetType): AppDTOs.AssetDetailDTO[] {
    const assignedIds = new Set(this.resolveAssignedAssetIds(context.subEvent.id, type));
    const ownedIds = new Set(this.ownedAssetCards().filter(card => card.type === type).map(card => card.id));
    return (context.fallbackCardsByType[type] ?? [])
      .filter(card => assignedIds.has(card.id) && !ownedIds.has(card.id))
      .map(card => this.toAssetDetailDto(this.assignedFallbackAssetSnapshot(context.subEvent.id, card)));
  }

  private assignedFallbackAssetSnapshot(subEventId: string, card: ResourceAssetDTO): ResourceAssetDTO {
    const nextCard = this.cloneAsset(card);
    return {
      ...nextCard,
      requests: nextCard.requests.filter(request => this.isSubEventScopedAssetRequest(request, subEventId))
    };
  }

  private cloneFallbackCards(
    fallbackCardsByType?: Partial<Record<AppConstants.AssetType, ResourceAssetDTO[]>>
  ): Partial<Record<AppConstants.AssetType, ResourceAssetDTO[]>> {
    return AssetCardBuilder.cloneFallbackCards(fallbackCardsByType);
  }

  private bookingForRange(
    subEvent: ContractTypes.SubEventDTO,
    ownerId: string,
    parentTitle: string,
    startAtIso: string,
    endAtIso: string,
    quantity: number,
    options: {
      totalAmount?: number | null;
      currency?: string | null;
      acceptedPolicyIds?: string[];
      paymentSessionId?: string | null;
      inventoryApplied?: boolean | null;
    } = {}
  ): AppDTOs.AssetHireRequestBookingDTO | null {
    const absoluteStartAtIso = UiDateUtils.isoLocalDateTimeToDate(startAtIso)?.toISOString();
    const absoluteEndAtIso = UiDateUtils.isoLocalDateTimeToDate(endAtIso)?.toISOString();
    return {
      eventId: ownerId,
      eventTitle: parentTitle,
      subEventId: subEvent.id,
      subEventTitle: subEvent.name,
      slotKey: subEvent.id,
      slotLabel: subEvent.name,
      timeframe: this.timeframeLabel(startAtIso, endAtIso),
      startAtIso: absoluteStartAtIso,
      endAtIso: absoluteEndAtIso,
      quantity,
      totalAmount: options.totalAmount ?? null,
      currency: options.currency ?? null,
      acceptedPolicyIds: [...(options.acceptedPolicyIds ?? [])],
      paymentSessionId: options.paymentSessionId ?? null,
      inventoryApplied: options.inventoryApplied === true ? true : null
    };
  }

  private newBorrowRequestId(userId: string, assetId: string, subEventId: string): string {
    const generation = secureRandomUuid();
    return `borrow:${userId}:${assetId}:${subEventId}:${generation}`;
  }

  private requestQuantity(request: AppDTOs.AssetMemberRequestDTO): number {
    return Math.max(1, Math.trunc(Number(request.booking?.quantity) || 0));
  }

  private isSubEventScopedAssetRequest(request: AppDTOs.AssetMemberRequestDTO, subEventId: string): boolean {
    return ActivityResourceBuilder.isSubEventScopedAssetRequest(request, subEventId);
  }

  private assetRequestsForView(card: ResourceAssetDTO, subEventId: string): AppDTOs.AssetMemberRequestDTO[] {
    const requests = card.requests
      .filter(request => this.isSubEventScopedAssetRequest(request, subEventId))
      .map(request => ({
        ...request,
        booking: request.booking
          ? {
              ...request.booking,
              acceptedPolicyIds: [...(request.booking.acceptedPolicyIds ?? [])]
            }
          : null
      }));
    return requests;
  }

  private assetPendingCount(card: ResourceAssetDTO, subEventId?: string): number {
    const requests = subEventId ? this.assetRequestsForView(card, subEventId) : card.requests;
    return requests.filter(request => request.status === 'pending').length;
  }

  private assetAcceptedCount(card: ResourceAssetDTO, subEventId?: string): number {
    const requests = subEventId ? this.assetRequestsForView(card, subEventId) : card.requests;
    return requests.filter(request => request.status === 'accepted').length;
  }

  private isWindowOverlap(request: AppDTOs.AssetMemberRequestDTO, startAtIso: string, endAtIso: string): boolean {
    return PricingBuilder.isPricingWindowOverlap(request, startAtIso, endAtIso);
  }

  private isRangeOverlap(leftStartAtIso: string, leftEndAtIso: string, rightStartAtIso: string, rightEndAtIso: string): boolean {
    const leftStart = this.parseLocalDateMs(leftStartAtIso);
    const leftEnd = this.parseLocalDateMs(leftEndAtIso);
    const rightStart = this.parseLocalDateMs(rightStartAtIso);
    const rightEnd = this.parseLocalDateMs(rightEndAtIso);
    if (leftStart !== null && leftEnd !== null && rightStart !== null && rightEnd !== null) {
      return leftStart < rightEnd && rightStart < leftEnd;
    }
    const leftWindow = [leftStartAtIso.trim(), leftEndAtIso.trim()].filter(Boolean).join('|');
    const rightWindow = [rightStartAtIso.trim(), rightEndAtIso.trim()].filter(Boolean).join('|');
    if (leftWindow && rightWindow) {
      return leftWindow === rightWindow;
    }
    return true;
  }

  private isValidWindow(startAtIso: string, endAtIso: string): boolean {
    const start = UiDateUtils.isoLocalDateTimeToDate(startAtIso);
    const end = UiDateUtils.isoLocalDateTimeToDate(endAtIso);
    return !!start && !!end && start.getTime() < end.getTime();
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
    return safeStartMs < safeEndMs
      ? {
          startAtIso: UiDateUtils.toIsoDateTimeLocal(new Date(safeStartMs)),
          endAtIso: UiDateUtils.toIsoDateTimeLocal(new Date(safeEndMs))
        }
      : null;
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
      id: card.id,
      type: card.type,
      title: card.title,
      subtitle: card.subtitle,
      category: card.category,
      city: card.city,
      capacityTotal: card.capacityTotal,
      quantity: AssetCardBuilder.storedQuantityValue(card),
      description: this.assetDetailText(card),
      imageUrl: card.imageUrl,
      locationLabel: card.locationLabel ?? (
        card.type === AppConstants.ASSET_TYPE_ACCOMMODATION
          ? this.normalizeRoutes(card.type, card.routes).find(Boolean)
          : card.city
      ),
      priceLabel: AssetCardBuilder.assetPriceLabel(card) ?? 'Free borrow',
      policiesEnabled: AssetCardBuilder.assetPoliciesEnabled(card),
      policyCount: AssetCardBuilder.assetPoliciesEnabled(card) ? card.policyCount ?? (card.policies ?? []).length : 0,
      visibility: card.visibility,
      status: card.status,
      ownerUserId: card.ownerUserId,
      ownerName: card.ownerName,
      ownerAvatarUrl: card.ownerAvatarUrl ?? null,
      requests: card.requests.map(request => ({
        ...request,
        booking: request.booking
          ? {
              ...request.booking,
              acceptedPolicyIds: [...(request.booking.acceptedPolicyIds ?? [])]
            }
          : null
      })),
      menuActions: card.menuActions ? [...card.menuActions] : undefined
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

  private normalizeRoutes(type: AppConstants.AssetType, routes: string[] | undefined | null): string[] {
    return AssetCardBuilder.normalizeAssetRoutes(type, routes);
  }

  private assetDetailText(card: ResourceAssetDTO): string {
    return `${card.details ?? card.description ?? ''}`.trim();
  }

  private assetSourceLink(card: ResourceAssetDTO): string {
    return `${card.sourceLink ?? ''}`.trim();
  }

  private supplyAssignmentKey(subEventId: string, cardId: string): string {
    return `${subEventId}:${cardId}`;
  }

  private supplyContributionEntries(subEventId: string, cardId: string): AppDTOs.SubEventSupplyContributionEntryDTO[] {
    return this.resourcePopupStore.supplyContributionEntriesByAssignmentKey[this.supplyAssignmentKey(subEventId, cardId)] ?? [];
  }

  private subEventSupplyProvidedCount(cardId: string, subEventId: string): number {
    return this.supplyContributionEntries(subEventId, cardId)
      .reduce((sum, entry) => sum + clampNumber(Math.trunc(entry.quantity), 0, Number.MAX_SAFE_INTEGER), 0);
  }

  private assignmentKey(subEventId: string, type: AppConstants.AssetType): string {
    return `${subEventId}:${type}`;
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
    return (request.actions ?? []).flatMap(actionId => {
      const config = CARD_MENU_ACTIONS[actionId];
      if (!config) {
        return [];
      }
      const action: CardMenuAction = {
        id: actionId,
        ...config
      };
      const continueBorrow = actionId === 'borrowAsset' && this.hasBorrowDraft(card.id);
      return [{
        id: actionId,
        label: continueBorrow ? this.i18n.translate('asset.borrow.continue') : config.label,
        icon: continueBorrow ? 'shopping_basket' : config.icon,
        palette: continueBorrow ? 'orange' : this.infoCardActionPalette(config.tone),
        surface: 'tinted',
        context: {
          menu: 'asset-explore-card',
          card,
          infoCard: request.card,
          action
        }
      }];
    });
  }

  private hasBorrowDraft(cardId: string): boolean {
    const context = this.resourcePopupStore.popupContextRef();
    const activeUserId = this.activeUser().id.trim();
    return Boolean(
      context
      && activeUserId
      && this.readBorrowDraft(activeUserId, context.subEvent.id, cardId)?.confirmedSelectionSignature
    );
  }

  private infoCardActionPalette(tone: CardMenuAction['tone']): AppMenuPalette {
    switch (tone) {
      case 'accent':
        return 'green';
      case 'share':
        return 'teal';
      case 'review':
        return 'violet';
      case 'warning':
        return 'warning';
      case 'destructive':
        return 'danger';
      default:
        return 'neutral';
    }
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

  private assetCategoryPalette(category: AppConstants.AssetCategory): AppMenuPalette {
    return this.resourceTypePalette(AssetDefaultsBuilder.assetCategoryType(category));
  }

  private assetTypeAggregatePalette(type: AppConstants.AssetType): AppMenuPalette {
    switch (type) {
      case AppConstants.ASSET_TYPE_TRANSPORT:
        return 'blue';
      case AppConstants.ASSET_TYPE_ACCOMMODATION:
        return 'teal';
      case AppConstants.ASSET_TYPE_SUPPLIES:
        return 'orange';
      default:
        return 'default';
    }
  }

  private resourceTypePalette(type: AppConstants.SubEventResourceFilter): AppMenuPalette {
    switch (type) {
      case 'Members':
        return 'blue';
      case AppConstants.ASSET_TYPE_TRANSPORT:
        return 'sky';
      case AppConstants.ASSET_TYPE_ACCOMMODATION:
        return 'green';
      case AppConstants.ASSET_TYPE_SUPPLIES:
        return 'brown';
      default:
        return 'default';
    }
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

  private openGoogleMapsSearch(query: string): void { return ActivityUtils.openGoogleMapsSearch(query); }

  private openGoogleMapsDirections(stops: string[]): void { return ActivityUtils.openGoogleMapsDirections(stops); }
}
