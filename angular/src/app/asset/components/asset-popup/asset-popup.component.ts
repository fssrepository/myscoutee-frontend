import { activityPrimaryMenu, type ActivityPrimarySelection } from '../../../shared/ui/converters/activity/activity-primary-menu.converter';
import { MemberMenuStore } from '../../../shared/ui/context/stores/app/member-menu.store';
import { RowViewPipe } from '../../../shared/ui/converters/row-view.pipe';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import {
  UiLinkUtils,
  clampNumber,
  UiDateUtils,
  InfoCardComponent,
  PopupComponent,
  SmartListComponent,
  type AppMenuItem,
  type AppMenuItemSelectEvent,
  type AppMenuPalette,
  type AppMenuTrigger,
  type PopupActionEvent,
  type PopupControl,
  type PopupModel,
  type InfoCardData,
  type CardMenuActionEvent,
  type CardMenuAction,
  type ListQuery,
  type SingleRowData,
  type SmartListConfig,
  type SmartListItemSelectEvent,
  type SmartListPollDeltaSnapshot,
  type SmartListPollDeltaResult,
  type SmartListStateChange,
  DialogComponent,
  DialogStore
} from '@fssrepository/myscoutee-components';

import {
  CommonModule
} from '@angular/common';
import {
  signal,
  computed,
  ChangeDetectorRef,
  Component,
  HostListener,
  ViewChild,
  effect,
  inject,
  untracked,
  ChangeDetectionStrategy
} from '@angular/core';
import {
  MatIconModule
} from '@angular/material/icon';
import {
  from
} from 'rxjs';

import {
  APP_STATIC_DATA
} from '../../../shared/core/common/app-static-data';
import {
  AppUtils
} from '@fssrepository/myscoutee-base/app/shared/core/base/app-utils';
import {
  AssetCardBuilder,
  AssetDefaultsBuilder,
  AssetTicketBuilder
} from '../../../shared/core/base/builders';
import {
  AssetInfoCardConverter,
  AssetTicketInfoCardConverter,
  type ActivityCounterKey
} from '../../../shared/ui';

import { ActivityResourceBuilder, ActivityResourcesService, AssetsService, AssetTicketsService } from '../../../shared/core';
import {
  AssetEditorPopupComponent
} from '../asset-editor-popup/asset-editor-popup.component';
import {
  AssetTicketScanPopupComponent
} from '../asset-ticket-scan-popup/asset-ticket-scan-popup.component';

import {
  AssetPopupStore
} from '../../../shared/ui/context/stores/asset/asset-popup.store';
import {
  AssetAvailabilityPopupStore
} from '../../../shared/ui/context/stores/asset/asset-availability-popup.store';
import {
  AssetStore,
  type AssetVisibleListPatch
} from '../../../shared/ui/context/stores/asset/asset.store';
import {
  SubEventResourcePopupStore
} from '../../../shared/ui/context/stores/event/sub-event-resource-popup.store';
import {
  I18nService
} from '../../../shared/core';
import {
  AssetDto
} from '../../../shared/core/contracts';

import type * as AppDTOs from '../../../shared/core/contracts';
import type * as AssetContracts from '../../../shared/core/contracts/assets/asset.interface';
import * as AppConstants from '../../../shared/core/common/workspace-constants';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';
import { AppRuntimeStore } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/app/app-runtime.store';
import { ActivityStore } from '../../../shared/ui/context/stores/activity/activity.store';
interface AssetTicketListFilters {
  userId?: string;
  order?: AppConstants.AssetTicketOrder;
}

interface OwnedAssetListFilters {
  userId?: string;
  type?: AppConstants.AssetType;
  pendingOnly?: boolean;
  refreshToken?: number;
}

type AssetSupplyRequestFilter = 'all' | 'active-items' | 'pending-requests' | 'borrowed-items';
type AssetSupplyRequestRowAction = Extract<AppConstants.AssetRequestAction, 'accept' | 'remove' | 'makeManager'>;

interface AssetSupplyRequestRow extends SingleRowData {
  status: AppConstants.AssetRequestStatus | 'assigned';
  menuActions?: readonly AssetSupplyRequestRowAction[];
}

type AssetPopupMenuContext =
  | ActivityPrimarySelection
  | { menu: 'ticket-order'; order: AppConstants.AssetTicketOrder }
  | { menu: 'asset-filter'; filter: AppConstants.AssetType }
  | { menu: 'asset-assign-basket'; assetCard: AppDTOs.AssetDTO }
  | { menu: 'asset-assign-confirm' }
  | { menu: 'supply-request-filter'; filter: AssetSupplyRequestFilter }
  | { menu: 'supply-request-action'; row: AssetSupplyRequestRow; action: AssetSupplyRequestRowAction }
  | {
      menu: 'asset-info-card';
      assetCard: AppDTOs.AssetDTO;
      card: InfoCardData;
      action: CardMenuAction;
    };

@Component({
  selector: 'app-asset-popup',
  standalone: true,
  imports: [
    RowViewPipe,
    CommonModule,
    MatIconModule,
    InfoCardComponent,
    PopupComponent,
    SmartListComponent,
    DialogComponent,
    AssetEditorPopupComponent,
    AssetTicketScanPopupComponent
  ],
  templateUrl: './asset-popup.component.html',
  styleUrl: './asset-popup.component.scss',
  changeDetection: ChangeDetectionStrategy.Eager
})
export class AssetPopupComponent {
  private supplyRequestInventoryText(request: AppDTOs.AssetMemberRequestDTO, badge: boolean): string {
    const quantityLabel = this.supplyRequestQuantityLabel(request);
    const total = this.selectedSupplyTotalQuantity();
    if (total <= 0) {
      return this.translateTemplate(badge ? 'asset.requests.inventory.badge.no.quantity' : 'asset.requests.inventory.no.quantity', badge ? '{quantity} / no qty' : '{quantity} requested. No quantity configured.', {
        quantity: quantityLabel
      });
    }
    const remaining = this.selectedSupplyRemainingQuantityForRequest(request);
    if (remaining < 0) {
      return this.translateTemplate(badge ? 'asset.requests.inventory.badge.over' : 'asset.requests.inventory.over', badge ? '{quantity} / {count} over' : '{quantity} requested. {count} over the limit for this time.', {
        quantity: quantityLabel,
        count: `${Math.abs(remaining)}`
      });
    }
    return this.translateTemplate(badge ? 'asset.requests.inventory.badge.left' : 'asset.requests.inventory.left', badge ? '{quantity} / {count} left' : '{quantity} requested. {count} left for this time.', {
      quantity: quantityLabel,
      count: `${Math.max(0, remaining)}`
    });
  }

  private static readonly TICKET_POLL_INTERVAL_MS = 30_000;

  private readonly memberMenuStore = inject(MemberMenuStore);
  private readonly userProfileStore = inject(WorkspaceUserProfileStore);
  private readonly runtimeStore = inject(AppRuntimeStore);
  private readonly activityStore = inject(ActivityStore);
  private readonly assetsService = inject(AssetsService);
  private readonly assetTicketsService = inject(AssetTicketsService);
  private readonly dialogStore = inject(DialogStore);
  private readonly i18n = inject(I18nService);
  private readonly cdr = inject(ChangeDetectorRef);
  protected readonly assetPopupStore = inject(AssetPopupStore);
  protected readonly assetAvailabilityPopupStore = inject(AssetAvailabilityPopupStore);
  protected readonly assetStore = inject(AssetStore);
  private readonly resourcePopupStore = inject(SubEventResourcePopupStore);
  private readonly activityResourcesService = inject(ActivityResourcesService);
  private readonly explanationGuide = inject(ExplanationGuideService);
  protected showSupplyRequestList = false;
  protected selectedSupplyAssetId: string | null = null;
  protected readonly assetPendingOnly = signal(false);
  protected supplyRequestFilter: AssetSupplyRequestFilter = 'all';
  protected supplyRequestBusyKey = '';
  protected readonly cancelOwnedAssetDelete = (): void => this.assetStore.cancelAssetDelete();
  protected readonly confirmOwnedAssetDelete = (): void => { void this.confirmOwnedAssetDeleteAction(); };
  protected readonly supplyRequestFilters: Array<{ key: AssetSupplyRequestFilter; labelKey: string; icon: string }> = [
    { key: 'all', labelKey: 'all', icon: 'view_list' },
    { key: 'active-items', labelKey: 'asset.requests.filter.active.items', icon: 'inventory_2' },
    { key: 'pending-requests', labelKey: 'asset.requests.filter.pending.requests', icon: 'pending_actions' },
    { key: 'borrowed-items', labelKey: 'asset.requests.filter.borrowed.items', icon: 'assignment_returned' }
  ];
  protected assetSmartListQuery: Partial<ListQuery<OwnedAssetListFilters>> = {};
  protected ticketSmartListQuery: Partial<ListQuery<AssetTicketListFilters>> = {};
  private assetSmartListQueryKey = '';
  private assetSmartListQueryRevision = 0;
  private ticketSmartListQueryKey = '';
  private ticketSmartListQueryRevision = 0;
  private trackedAssetRefreshToken = 0;
  private trackedAssetRefreshOwnerUserId = '';
  private trackedAssetRefreshPromise: Promise<void> | null = null;
  private pendingAssignSaveAbortController: AbortController | null = null;
  private pendingAssignSaveRequestVersion = 0;
  private assetsExplanationContextKey: string | null = null;
  private unregisterAssetsExplanationContext: (() => void) | null = null;
  @ViewChild('assetSmartList')
  private assetSmartList?: SmartListComponent<AppDTOs.AssetDTO, OwnedAssetListFilters>;

  protected readonly assetSmartListLoadPage = (query: ListQuery<OwnedAssetListFilters>) =>
    from(this.loadOwnedAssetSmartListPage(query));
  protected readonly ticketSmartListLoadPage = (query: ListQuery<AssetTicketListFilters>) =>
    from(this.loadTicketSmartListPage(query));
  protected readonly assetSmartListConfig: SmartListConfig<AppDTOs.AssetDTO, OwnedAssetListFilters> = {
    pageSize: 18,
    defaultView: 'list',
    emptyLabel: query => query.filters?.pendingOnly === true
      ? 'No pending asset requests'
      : this.ownedAssetEmptyLabelKey(query.filters?.type ?? AppConstants.ASSET_TYPE_TRANSPORT),
    emptyDescription: query => query.filters?.pendingOnly === true
      ? 'Pending borrow requests for this asset category will appear here.'
      : this.ownedAssetEmptyDescriptionKey(query.filters?.type ?? AppConstants.ASSET_TYPE_TRANSPORT),
    headerProgress: {
      enabled: true,
      state: () => this.runtimeStore.isDataSourceAvailable() ? 'active' : 'inactive'
    },
    showStickyHeader: false,
    showGroupMarker: () => false,
    selectMode: () => this.isBasketMode(),
    listLayout: 'card-grid',
    desktopColumns: 3,
    containerClass: {
      'experience-card-list': true,
      'assets-card-list': true,
      'owned-assets-scroll-list': true
    },
    trackBy: (_index, card) => card.id
  };
  protected readonly ticketSmartListConfig: SmartListConfig<AssetContracts.AssetTicketDTO, AssetTicketListFilters> = {
    pageSize: 18,
    pollIntervalMs: AssetPopupComponent.TICKET_POLL_INTERVAL_MS,
    pollDelta: {
      revision: row => AssetTicketBuilder.revision(row),
      position: row => AssetTicketBuilder.pollPosition(row),
      load: (query, snapshot, context) => from(this.syncTicketSmartList(
        query,
        snapshot,
        context?.signal
      ))
    },
    defaultView: 'list',
    emptyLabel: 'asset.tickets.empty.title',
    emptyDescription: 'asset.tickets.empty.description',
    emptyStickyLabel: 'No tickets',
    headerProgress: {
      enabled: true,
      state: () => this.runtimeStore.isDataSourceAvailable() ? 'active' : 'inactive'
    },
    showStickyHeader: true,
    stickyHeaderClass: 'activities-sticky-header',
    listLayout: 'card-grid',
    desktopColumns: 3,
    snapMode: 'mandatory',
    scrollPaddingTop: '2.8rem',
    containerClass: {
      'experience-card-list': true,
      'assets-card-list': true,
      'activities-scroll-list': true,
      'activities-scroll-list-event-snap': true,
      'tickets-scroll-list': true
    },
    cacheable: {
      identity: row => AssetTicketBuilder.identity(row)
    },
    sortable: {
      sortKey: (row, _index, query) => this.ticketSortKey(row, query.filters?.order)
    },
    trackBy: (_index, row) => AssetTicketBuilder.identity(row),
    groupBy: row => AssetTicketInfoCardConverter.groupLabel(row.dateIso)
  };

  constructor() {
    this.syncSmartListQueries();
    effect(() => {
      this.initializeOwnedAssetsFromUser(this.userProfileStore.activeUserProfile()?.id?.trim() || this.userProfileStore.activeUserId().trim());
    });
    effect(() => {
      const activeFilter = this.assetStore.activePopupFilter();
      if (!activeFilter) {
        return;
      }
      if (activeFilter === AppConstants.ASSET_FILTER_TICKET) {
        const activeUserId = this.userProfileStore.activeUserId().trim();
        this.assetPopupStore.prepareTicketPopupOpen(
          untracked(() => this.assetTicketsService.peekTicketCountByUser(activeUserId))
        );
      } else {
        void this.refreshOwnedAssetsFromRepository(
          this.assetStore.activeOwnerUserIdRef().trim() || this.userProfileStore.getActiveUserId().trim(),
          { trackLoading: true }
        );
      }
      this.setAssetsExplanationContext(this.assetExplanationContextForFilter(activeFilter));
      this.assetPopupStore.primaryVisibleRef.set(true);
      this.assetStore.touchUiState();
    });
    effect(() => {
      this.assetStore.assetListRevision();
      this.assetStore.assetListReloadRevision();
      this.assetPopupStore.primaryVisibleRef();
      this.resourcePopupStore.assignContextRef();
      this.resourcePopupStore.selectedAssignAssetIdsRef();
      this.syncSmartListQueries();
      this.syncVisibleOwnedAssetListFromStore();
      this.cdr.markForCheck();
    });
  }

  protected readonly isBasketMode = computed<boolean>(() => this.resourcePopupStore.assignContextRef() !== null);

  protected assetPopupTitle(): string {
    const context = this.resourcePopupStore.assignContextRef();
    if (context) {
      const stageLabel = this.subEventStageLabel(this.resourcePopupStore.popupContextRef()?.subEvent);
      return stageLabel ? `Assign ${context.type} - ${stageLabel}` : `Assign ${context.type}`;
    }
    return this.assetStore.ticketPopup() ? 'ticket' : 'activities';
  }

  protected assetPopupSubtitle(): string {
    if (this.isBasketMode()) {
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
    if (this.assetStore.ticketPopup()) {
      const count = this.assetPopupStore.ticketTotalCountRef();
      return this.i18n.translateParams(count === 1 ? 'asset.ticket.events.one' : 'asset.ticket.events.many', { count });
    }
    return `${this.i18n.translate('assets')} · ${this.i18n.translate(this.assetStore.assetFilter().toLowerCase())}`;
  }

  protected readonly assetPopupModel = computed<PopupModel<AssetPopupMenuContext>>(() => {
    this.i18n.revision();
    return {
      title: this.assetPopupTitle(),
      subtitle: this.assetPopupSubtitle(),
      ariaLabel: this.assetPopupTitle(),
      closeAriaLabel: 'close',
      size: 'wide',
      height: 'full',
      headerTone: 'accent',
      bodyLayout: 'fill',
      backdropTone: this.isBasketMode() ? 'dim' : 'default',
      headerControls: this.assetPopupHeaderControls(),
      toolbarControls: this.assetPopupToolbarControls(),
      onClose: event => this.closeAssetPopup(event),
      onAction: event => this.onAssetPopupAction(event),
      onMenuSelect: event => this.onAssetPopupMenuSelect(event.itemSelect)
    };
  });

  protected readonly assetPopupZIndex = computed<number>(() => this.isBasketMode() ? 14000 : 12000);

  protected assetSupplyRequestsPopupModel(asset: AppDTOs.AssetDTO): PopupModel<AssetPopupMenuContext> {
    return {
      title: asset.title,
      subtitle: this.assetRequestListSubtitle(),
      ariaLabel: asset.title,
      closeAriaLabel: 'asset.requests.close',
      size: 'wide',
      height: 'full',
      headerTone: 'accent',
      bodyLayout: 'fill',
      headerControls: [{
        kind: 'menu',
        id: 'supply-request-filter',
        trigger: this.supplyRequestFilterMenuTrigger(),
        items: this.supplyRequestFilterMenuItems(),
      }],
      onClose: event => this.closeSupplyRequestList(event),
      onMenuSelect: event => this.onAssetPopupMenuSelect(event.itemSelect)
    };
  }

  protected assetSupplyRequestsPopupZIndex(): number {
    return 12200;
  }

  private assetPopupHeaderControls(): PopupControl<AssetPopupMenuContext>[] {
    if (this.isBasketMode()) {
      return [{
        kind: 'menu',
        id: 'asset-assign-actions',
        menuKind: 'inline',
        items: this.assetAssignBasketActionItems(),
        panelAlign: 'end',
        closeOnSelect: false
      }];
    }
    if (!this.assetStore.ticketPopup()) {
      return [];
    }
    return [{
      kind: 'menu',
      id: 'ticket-order',
      trigger: this.ticketOrderMenuTrigger(),
      items: this.ticketOrderMenuItems()
    }, {
      id: 'ticket-scan',
      icon: 'qr_code_scanner',
      label: 'asset.ticket.scan.title',
      ariaLabel: 'scan.ticket.aria',
      palette: 'red',
      compactOnMobile: true
    }];
  }

  private assetPopupToolbarControls(): PopupControl<AssetPopupMenuContext>[] {
    if (this.isBasketMode() || this.assetStore.ticketPopup()) {
      return [];
    }
    const pendingCount = this.assetPendingRequestCount();
    return [activityPrimaryMenu('assets', false, this.userProfileStore.activityMenuCounts()), {
      kind: 'menu',
      id: 'asset-filter',
      trigger: this.assetFilterMenuTrigger(),
      items: this.assetFilterMenuItems()
    }, {
      id: 'asset-pending-only',
      kind: 'menu',
      menuKind: 'inline',
      align: 'end',
      closeOnSelect: false,
      items: [{
        id: 'asset-pending-only', kind: 'toggle', layout: 'pill', compactOnMobile: true,
        icon: 'pending_actions', label: 'pending.only',
        ariaLabel: this.assetPendingOnly() ? 'asset.filter.all.aria' : 'asset.filter.pending.aria',
        palette: 'rose', checked: this.assetPendingOnly(),
        showToggleIndicator: true, closeOnSelect: false,
        counter: pendingCount > 0 ? pendingCount : null, counterTone: 'alert'
      }]
    }, {
      id: 'asset-add',
      align: 'end',
      icon: 'add',
      ariaLabel: 'add.asset',
      palette: 'green'
    }];
  }

  private onAssetPopupAction(event: PopupActionEvent): void {
    switch (event.action.id) {
      case 'asset-add':
        this.openAssetEditorCreate();
        return;
      case 'ticket-scan':
        this.openTicketScannerPopup(event.sourceEvent);
        return;
      default:
        return;
    }
  }

  protected assetPendingRequestCount(type = this.currentAssetSmartListType()): number {
    const ownerUserId = this.assetStore.activeOwnerUserIdRef().trim()
      || this.userProfileStore.activeUserId().trim();
    const source = this.userProfileStore.getUserProfile(ownerUserId)
      ?? this.userProfileStore.activeUserProfile();
    const assetCounters = this.activityStore.getUserCounterOverrides(ownerUserId).asset
      ?? source?.activities?.asset;
    switch (type) {
      case AppConstants.ASSET_TYPE_TRANSPORT:
        return this.normalizeAssetFilterCount(assetCounters?.carsPending);
      case AppConstants.ASSET_TYPE_ACCOMMODATION:
        return this.normalizeAssetFilterCount(assetCounters?.accommodationPending);
      case AppConstants.ASSET_TYPE_SUPPLIES:
        return this.normalizeAssetFilterCount(assetCounters?.suppliesPending);
      default:
        return 0;
    }
  }

  private toggleAssetPendingOnly(event?: Event): void {
    event?.stopPropagation();
    this.assetPendingOnly.set(!this.assetPendingOnly());
    this.assetSmartList?.closeMenu();
    this.syncSmartListQueries();
    this.cdr.markForCheck();
  }

  protected assetAssignBasketCount(): number {
    return this.assetAssignBasketCards().length;
  }

  protected assetAssignBasketActionItems(): readonly AppMenuItem<string, AssetPopupMenuContext>[] {
    const type = this.currentAssetSmartListType();
    const count = this.assetAssignBasketCount();
    const items: AppMenuItem<string, AssetPopupMenuContext>[] = [];
    if (count > 0) {
      items.push({
        id: 'asset-assign-basket',
        icon: AssetDefaultsBuilder.assetTypeIcon(type),
        openIcon: AssetDefaultsBuilder.assetTypeIcon(type),
        palette: this.assetFilterPalette(type),
        kind: 'branch',
        counter: count,
        ariaLabel: 'open.selected.assets',
        items: this.assetAssignBasketMenuItems()
      });
    }
    items.push({
      id: 'asset-assign-confirm',
      icon: 'done',
      kind: 'action',
      palette: this.basketSaveErrorMessage() ? 'danger' : 'success',
      disabled: () => !this.canConfirmBasketSelection(),
      ariaLabel: 'save.selected.assets',
      progress: {
        state: () => this.isBasketSavePending()
          ? 'loading'
          : this.basketSaveErrorMessage()
            ? 'error'
            : null
      },
      context: { menu: 'asset-assign-confirm' }
    });
    return items;
  }

  protected assetAssignBasketMenuItems(): readonly AppMenuItem<string, AssetPopupMenuContext>[] {
    return this.assetAssignBasketCards().map(card => ({
      id: `asset-assign-basket-${card.id}`,
      label: card.title,
      description: this.assetAssignBasketItemDescription(card),
      icon: AssetDefaultsBuilder.assetTypeIcon(card.type),
      kind: 'action',
      palette: this.assetFilterPalette(card.type),
      surface: 'tinted',
      removable: true,
      removeIcon: 'close',
      removeAriaLabel: `Remove ${card.title}`,
      closeOnSelect: false,
      context: { menu: 'asset-assign-basket', assetCard: card }
    }));
  }

  private assetAssignBasketCards(): AppDTOs.AssetDTO[] {
    const selected = this.selectedAssetIds();
    return this.assetAssignCandidates().filter(card => selected.has(card.id));
  }

  private assetAssignCandidates(): AppDTOs.AssetDTO[] {
    const context = this.resourcePopupStore.assignContextRef();
    if (!context) {
      return [];
    }
    const assignedIds = new Set(this.currentAssignedAssetIds(context.subEventId, context.type));
    return this.assetStore.assetCards()
      .filter(card => card.type === context.type)
      .sort((left, right) => {
        const assignedDelta = Number(assignedIds.has(right.id)) - Number(assignedIds.has(left.id));
        if (assignedDelta !== 0) {
          return assignedDelta;
        }
        return left.title.localeCompare(right.title) || left.id.localeCompare(right.id);
      });
  }

  private currentAssignedAssetIds(subEventId: string, type: AppConstants.AssetType): string[] {
    const popupContext = this.resourcePopupStore.popupContextRef();
    const eligibleIds = new Set([
      ...this.assetStore.assetCards().filter(card => card.type === type).map(card => card.id),
      ...(popupContext?.subEvent.id === subEventId && popupContext.origin !== 'subEventResource'
        ? popupContext.fallbackCardsByType[type]?.map(card => card.id) ?? []
        : [])
    ]);
    return (this.resourcePopupStore.assignedAssetIdsByKey[this.assetAssignmentKey(subEventId, type)] ?? [])
      .filter(id => eligibleIds.has(id));
  }

  private normalizedSelectedAssignAssetIds(type: AppConstants.AssetType): string[] {
    const allowedIds = new Set(this.assetStore.assetCards().filter(card => card.type === type).map(card => card.id));
    return this.resourcePopupStore.selectedAssignAssetIdsRef()
      .filter((id, index, ids) => allowedIds.has(id) && ids.indexOf(id) === index);
  }

  private assetAssignmentKey(subEventId: string, type: AppConstants.AssetType): string {
    return `${subEventId}:${type}`;
  }

  private subEventDisplayName(subEvent: AppDTOs.SubEventDTO | null | undefined): string {
    return `${subEvent?.name ?? ''}`.trim();
  }

  private subEventStageLabel(subEvent: AppDTOs.SubEventDTO | null | undefined): string {
    return this.subEventDisplayName(subEvent) || 'Sub Event';
  }

  private assetAssignBasketItemDescription(card: AppDTOs.AssetDTO): string {
    return [
      AssetDefaultsBuilder.assetTypeLabel(card.type),
      card.subtitle,
      card.city
    ].map(value => `${value ?? ''}`.trim()).filter(Boolean).join(' · ');
  }

  protected canConfirmBasketSelection(): boolean {
    const context = this.resourcePopupStore.assignContextRef();
    if (!context || this.resourcePopupStore.pendingAssignSaveRef()?.busy === true) {
      return false;
    }
    const currentIds = [...this.currentAssignedAssetIds(context.subEventId, context.type)].sort(AppUtils.compareCodeUnits);
    const nextIds = [...this.normalizedSelectedAssignAssetIds(context.type)].sort(AppUtils.compareCodeUnits);
    if (currentIds.length !== nextIds.length) {
      return true;
    }
    return currentIds.some((assetId, index) => assetId !== nextIds[index]);
  }

  protected readonly isBasketSavePending = computed<boolean>(() => this.resourcePopupStore.pendingAssignSaveRef()?.busy === true);

  protected readonly basketSaveErrorMessage = computed<string>(() => this.resourcePopupStore.pendingAssignSaveRef()?.error?.trim() ?? '');

  private readonly selectedAssetIds = computed(() => new Set(this.resourcePopupStore.selectedAssignAssetIdsRef()));

  protected readonly ownedAssetInfoCard = (
    card: AppDTOs.AssetDTO, groupLabel: string | null, selectMode: boolean
  ): InfoCardData => AssetInfoCardConverter.convert(card, {
    groupLabel,
    selectMode,
    selected: this.selectedAssetIds().has(card.id),
    selectDisabled: this.isBasketSavePending()
  });

  protected onOwnedAssetCardMenuAction(
    card: AppDTOs.AssetDTO,
    event: CardMenuActionEvent<InfoCardData>,
    selectItem?: (() => void) | null
  ): void {
    if (event.actionId === 'toggleSelection') {
      selectItem?.();
      return;
    }
    if (this.isBasketMode()) {
      return;
    }
    if (event.actionId === 'assetAvailability') {
      this.openOwnedAssetAvailability(card);
      return;
    }
    if (event.actionId === 'externalInfo') {
      UiLinkUtils.openExternalUrl(UiLinkUtils.normalizeHttpUrl(card.sourceLink ?? ''));
      return;
    }
    if (event.actionId === 'delete') {
      this.assetStore.requestAssetDelete(card);
      return;
    }
    if (event.actionId === 'takeOver') {
      this.dialogStore.open({
        title: 'take.over.asset.question',
        message: card.title,
        cancelLabel: 'cancel',
        confirmLabel: 'take.over',
        busyConfirmLabel: 'taking.over',
        confirmTone: 'accent',
        failureMessage: 'asset.owner.takeover.error',
        onConfirm: () => this.takeOverAssetCardById(card.id)
      });
      return;
    }
    if (event.actionId === 'editAsset' || event.actionId === 'edit') {
      void this.openAssetEditor(card);
    }
  }

  private async openAssetEditor(card: AppDTOs.AssetDTO): Promise<void> {
    const ownerUserId = this.assetStore.activeOwnerUserIdRef().trim()
      || this.userProfileStore.getActiveUserId().trim();
    const generation = this.assetStore.openAssetEditorEdit({
      cardId: card.id,
      form: AssetCardBuilder.buildAssetFormFromCard(card),
      visibility: AssetCardBuilder.visibilityFromCard(card),
      loading: Boolean(ownerUserId)
    });

    if (!ownerUserId) {
      this.assetStore.setAssetEditorLoading(false);
      return;
    }

    try {
      const loadedCard = await this.assetsService.loadOwnedAssetDetailById(ownerUserId, card.id);
      if (!this.assetStore.isCurrentAssetEditorLoad(generation, card.id)) {
        return;
      }
      if (loadedCard) {
        this.assetStore.replaceAssetCard(loadedCard, { reloadList: false });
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

  protected openAssetEditorCreate(): void {
    this.assetStore.openAssetEditorCreate(
      AssetCardBuilder.buildEmptyAssetForm(AssetCardBuilder.activeAssetTypeFromFilter(this.assetStore.assetFilter())),
      `asset-${Date.now()}`
    );
  }

  private async confirmOwnedAssetDeleteAction(): Promise<void> {
    const pendingCardId = this.assetStore.beginAssetDelete();
    if (!pendingCardId) {
      return;
    }
    try {
      await this.deleteAssetCardById(pendingCardId);
      this.assetStore.completeAssetDelete();
    } catch (error) {
      this.assetStore.failAssetDelete(this.resolveAssetDeleteErrorMessage(error));
    }
  }

  private resolveAssetDeleteErrorMessage(error: unknown): string {
    if (typeof error === 'string' && error.trim()) {
      return error.trim();
    }
    if (error && typeof error === 'object' && 'message' in error) {
      const message = `${(error as { message?: unknown }).message ?? ''}`.trim();
      if (message) {
        return message;
      }
    }
    return 'Unable to delete asset right now.';
  }

  private async applyAssetRequestAction(
    assetId: string,
    requestId: string,
    action: AppConstants.AssetRequestAction
  ): Promise<void> {
    const normalizedAssetId = assetId.trim();
    const normalizedRequestId = requestId.trim();
    if (!normalizedAssetId || !normalizedRequestId || (action !== 'accept' && action !== 'remove')) {
      return;
    }
    const existing = this.assetStore.assetCards().find(card => card.id === normalizedAssetId) ?? null;
    if (!existing) {
      return;
    }
    const previousRequest = existing.requests.find(request => request.id === normalizedRequestId) ?? null;

    const nextRequests = existing.requests
      .map(request => AssetCardBuilder.cloneRequest(request))
      .filter(request => {
        if (request.id !== normalizedRequestId) {
          return true;
        }
        if (action === 'remove') {
          return false;
        }
        request.status = 'accepted';
        request.note = request.requestKind === 'manual'
          ? 'Reserved and assigned by the owner.'
          : 'Borrow request approved by the owner.';
        return true;
      });

    const nextCard: AppDTOs.AssetDTO = {
      ...existing,
      quantity: AssetCardBuilder.storedQuantityValue(existing),
      requests: nextRequests
    };

    const ownerUserId = this.assetStore.activeOwnerUserIdRef().trim()
      || this.userProfileStore.getActiveUserId().trim();
    this.assetStore.applyAssetCards(this.assetStore.assetCards().map(card => (
      card.id === normalizedAssetId ? nextCard : card
    )), { reloadList: false, mutation: true });
    if (!ownerUserId) {
      return;
    }
    const assetDetail = await this.assetsService.loadOwnedAssetDetailById(ownerUserId, normalizedAssetId);
    if (!assetDetail) {
      return;
    }
    const savedCard = await this.assetsService.saveOwnedAsset(ownerUserId, {
      ...assetDetail,
      quantity: AssetCardBuilder.storedQuantityValue(assetDetail),
      requests: nextRequests
    });
    if (this.assetStore.isActiveOwnerUser(ownerUserId)) {
      this.assetStore.replaceAssetCard(savedCard, { reloadList: false });
    }
    this.emitResolvedAssetPendingDelta(existing, previousRequest, savedCard);
  }

  private emitResolvedAssetPendingDelta(
    previousCard: AppDTOs.AssetDTO,
    previousRequest: AppDTOs.AssetMemberRequestDTO | null,
    savedCard: AppDTOs.AssetDTO
  ): void {
    if (!previousRequest || !this.isPendingAssetRequest(previousRequest)) {
      return;
    }
    const stillPending = savedCard.requests.some(request => (
      request.id === previousRequest.id && this.isPendingAssetRequest(request)
    ));
    const ownerId = `${previousRequest.booking?.eventId ?? ''}`.trim();
    const subEventId = `${previousRequest.booking?.subEventId ?? ''}`.trim();
    if (stillPending || !ownerId || !subEventId) {
      return;
    }
    this.activityStore.emitActivityResourceMemberDeltaSync({
      ownerId,
      subEventId,
      assetId: previousCard.id,
      resourceType: previousCard.type,
      pendingMemberDelta: -1
    });
    const assetPendingDelta = previousCard.type === AppConstants.ASSET_TYPE_TRANSPORT
      ? { carsPending: -1 }
      : previousCard.type === AppConstants.ASSET_TYPE_ACCOMMODATION
        ? { accommodationPending: -1 }
        : previousCard.type === AppConstants.ASSET_TYPE_SUPPLIES
          ? { suppliesPending: -1 }
          : null;
    const assetOwnerUserId = this.assetStore.activeOwnerUserIdRef().trim()
      || this.userProfileStore.activeUserId().trim();
    if (assetPendingDelta && assetOwnerUserId) {
      const storedAssetCounters = (this.userProfileStore.getUserProfile(assetOwnerUserId)
        ?? this.userProfileStore.activeUserProfile())?.activities?.asset;
      this.activityStore.patchUserCounterDeltas(
        assetOwnerUserId,
        { asset: assetPendingDelta },
        {
          asset: {
            cars: this.normalizeAssetFilterCount(storedAssetCounters?.cars),
            accommodation: this.normalizeAssetFilterCount(storedAssetCounters?.accommodation),
            supplies: this.normalizeAssetFilterCount(storedAssetCounters?.supplies),
            tickets: this.normalizeAssetFilterCount(storedAssetCounters?.tickets),
            carsPending: this.normalizeAssetFilterCount(storedAssetCounters?.carsPending),
            accommodationPending: this.normalizeAssetFilterCount(storedAssetCounters?.accommodationPending),
            suppliesPending: this.normalizeAssetFilterCount(storedAssetCounters?.suppliesPending)
          }
        }
      );
    }
  }

  private isPendingAssetRequest(request: AppDTOs.AssetMemberRequestDTO): boolean {
    return request.status === 'pending' && request.requestKind !== 'manual';
  }

  private async promoteAssetRequestToManager(assetId: string, requestId: string): Promise<void> {
    const normalizedAssetId = assetId.trim();
    const normalizedRequestId = requestId.trim();
    if (!normalizedAssetId || !normalizedRequestId) {
      return;
    }
    const existing = this.assetStore.assetCards().find(card => card.id === normalizedAssetId) ?? null;
    const request = existing?.requests.find(item => item.id === normalizedRequestId) ?? null;
    const targetUserId = `${request?.userId ?? ''}`.trim();
    const ownerUserId = this.assetStore.activeOwnerUserIdRef().trim()
      || this.userProfileStore.getActiveUserId().trim();
    if (!existing || !request || !targetUserId || !ownerUserId) {
      return;
    }
    const savedCard = await this.assetsService.makeAssetManager(ownerUserId, normalizedAssetId, targetUserId);
    if (!savedCard) {
      return;
    }
    this.assetStore.replaceAssetCard(savedCard, { reloadList: false, mutation: true });
    this.assetStore.touchUiState();
  }

  private async deleteAssetCardById(cardId: string): Promise<boolean> {
    const normalizedCardId = cardId.trim();
    const deletedCard = this.assetStore.assetCards().find(card => card.id === normalizedCardId) ?? null;
    if (!normalizedCardId || !deletedCard) {
      return false;
    }
    const ownerUserId = this.assetStore.activeOwnerUserIdRef().trim()
      || this.userProfileStore.getActiveUserId().trim();
    if (ownerUserId) {
      await this.assetsService.deleteOwnedAsset(ownerUserId, normalizedCardId);
    }
    this.assetStore.removeAssetCard(normalizedCardId, { reloadList: false, mutation: true });
    this.assetStore.recordAssetDeleted(normalizedCardId);
    if (ownerUserId && this.assetStore.isActiveOwnerUser(ownerUserId)) {
      this.activityStore.signalUserAssetBucketCount(
        ownerUserId,
        deletedCard.type,
        this.assetStore.cardsByType(deletedCard.type).length,
        this.userProfileStore.getUserProfile(ownerUserId)?.activities
          ?? this.userProfileStore.activeUserProfile()?.activities
      );
    }
    return true;
  }

  private async takeOverAssetCardById(cardId: string): Promise<void> {
    const normalizedCardId = cardId.trim();
    const ownerUserId = this.assetStore.activeOwnerUserIdRef().trim()
      || this.userProfileStore.getActiveUserId().trim();
    if (!normalizedCardId || !ownerUserId) {
      return;
    }
    const current = this.assetStore.assetCards().find(card => card.id === normalizedCardId);
    if (!current) {
      return;
    }
    const nextStatus = AssetCardBuilder.restoredAssetStatus(current);
    const ownerName = this.userProfileStore.activeUserProfile()?.name?.trim() || current.ownerName;
    const nextCard: AppDTOs.AssetDTO = {
      ...current,
      ownerUserId,
      ownerName,
      status: nextStatus,
      menuActions: this.restoredTakeOverMenuActions(current, null)
    };
    this.assetStore.replaceAssetCard(nextCard, { reloadList: false, mutation: true });
    this.assetStore.touchUiState();

    const savedCard = await this.assetsService.takeOverOwnedAsset(ownerUserId, normalizedCardId);
    if (
      (this.assetStore.activeOwnerUserIdRef().trim() || this.userProfileStore.getActiveUserId().trim()) !== ownerUserId
      || !savedCard
    ) {
      return;
    }
    const resolvedStatus = AssetCardBuilder.normalizeAssetStatus(savedCard.status);
    this.assetStore.replaceAssetCard({
      ...nextCard,
      ...savedCard,
      ownerUserId: savedCard.ownerUserId ?? ownerUserId,
      ownerName: savedCard.ownerName ?? ownerName,
      status: resolvedStatus === 'UR' ? nextStatus : resolvedStatus,
      menuActions: this.restoredTakeOverMenuActions(nextCard, savedCard)
    }, { reloadList: false });
    this.assetStore.touchUiState();
  }

  private restoredTakeOverMenuActions(
    current: AppDTOs.AssetDTO,
    savedCard: AppDTOs.AssetDTO | null | undefined
  ): string[] {
    const savedStatus = AssetCardBuilder.normalizeAssetStatus(savedCard?.status);
    const savedActions = (savedCard?.menuActions ?? [])
      .map(action => `${action ?? ''}`.trim())
      .filter(action => action.length > 0 && action !== 'takeOver' && action !== 'share' && action !== 'shareAsset');
    if (savedStatus !== 'UR' && savedActions.length > 0) {
      return savedActions;
    }
    const currentActions = current.menuActions ?? [];
    const editAction = currentActions.includes('editAsset') ? 'editAsset' : 'edit';
    return [editAction, 'delete'];
  }

  private assetRequestQuantity(request: AppDTOs.AssetMemberRequestDTO): number {
    return Math.max(1, Math.trunc(Number(request.booking?.quantity) || 0));
  }

  protected ticketOrderMenuTrigger(): AppMenuTrigger {
    return {
      label: () => this.assetPopupStore.ticketDateOrder(),
      icon: () => this.assetPopupStore.ticketDateOrderIcon(),
      palette: 'blue',
      layout: 'pill',
      ariaLabel: 'open.ticket.date.ordering'
    };
  }

  protected ticketOrderMenuItems(): readonly AppMenuItem<string, AssetPopupMenuContext>[] {
    const selectedOrder = this.assetPopupStore.ticketDateOrder();
    return [
      {
        id: 'ticket-order-upcoming',
        label: 'upcoming',
        icon: 'schedule',
        kind: 'radio',
        active: selectedOrder === 'upcoming',
        palette: 'blue',
        surface: 'tinted',
        context: { menu: 'ticket-order', order: 'upcoming' }
      },
      {
        id: 'ticket-order-past',
        label: 'past',
        icon: 'history',
        kind: 'radio',
        active: selectedOrder === 'past',
        palette: 'slate',
        surface: 'tinted',
        context: { menu: 'ticket-order', order: 'past' }
      }
    ];
  }

  protected assetFilterMenuTrigger(): AppMenuTrigger {
    const filter = this.assetStore.assetFilter();
    const count = this.assetFilterCount(filter);
    return {
      label: filter.toLowerCase(),
      icon: AssetDefaultsBuilder.assetTypeIcon(filter),
      palette: this.assetFilterPalette(filter),
      counter: count > 0 ? count : null,
      ariaLabel: 'open.asset.filter'
    };
  }

  protected assetFilterMenuItems(): readonly AppMenuItem<string, AssetPopupMenuContext>[] {
    return APP_STATIC_DATA.assetTypeOptions.map(option => {
      const count = this.assetFilterCount(option);
      return {
        id: `asset-filter-${option}`,
        label: option.toLowerCase(),
        icon: AssetDefaultsBuilder.assetTypeIcon(option),
        kind: 'radio',
        active: option === this.assetStore.assetFilter(),
        palette: this.assetFilterPalette(option),
        surface: 'tinted',
        counter: count > 0 ? count : null,
        counterTone: 'alert',
        context: { menu: 'asset-filter', filter: option }
      };
    });
  }

  protected assetFilterCount(type: AppConstants.AssetFilterType): number {
    const ownerUserId = this.userProfileStore.activeUserProfile()?.id?.trim()
      || this.userProfileStore.activeUserId().trim();
    const source = this.userProfileStore.getUserProfile(ownerUserId);
    const activeUser = source ?? this.userProfileStore.activeUserProfile();
    const overrides = ownerUserId ? this.activityStore.getUserCounterOverrides(ownerUserId) : {};
    const grouped = overrides.asset ?? activeUser?.activities?.asset;
    const key = this.assetFilterCounterKey(type);
    switch (key) {
      case 'cars':
        return this.normalizeAssetFilterCount(grouped?.cars ?? overrides.cars ?? activeUser?.activities?.cars);
      case 'accommodation':
        return this.normalizeAssetFilterCount(grouped?.accommodation ?? overrides.accommodation ?? activeUser?.activities?.accommodation);
      case 'supplies':
        return this.normalizeAssetFilterCount(grouped?.supplies ?? overrides.supplies ?? activeUser?.activities?.supplies);
      case 'tickets':
        return this.normalizeAssetFilterCount(grouped?.tickets ?? overrides.tickets ?? activeUser?.activities?.tickets);
      default:
        return key ? this.normalizeAssetFilterCount(overrides[key] ?? activeUser?.activities?.[key]) : 0;
    }
  }

  private assetFilterCounterKey(
    type: AppConstants.AssetFilterType
  ): Extract<ActivityCounterKey, 'cars' | 'accommodation' | 'supplies' | 'tickets'> | null {
    switch (type) {
      case AppConstants.ASSET_TYPE_TRANSPORT:
        return 'cars';
      case AppConstants.ASSET_TYPE_ACCOMMODATION:
        return 'accommodation';
      case AppConstants.ASSET_TYPE_SUPPLIES:
        return 'supplies';
      case AppConstants.ASSET_FILTER_TICKET:
        return 'tickets';
      default:
        return null;
    }
  }

  private normalizeAssetFilterCount(value: unknown): number {
    const numericValue = Number(value);
    if (!Number.isFinite(numericValue)) {
      return 0;
    }
    return Math.max(0, Math.trunc(numericValue));
  }

  protected supplyRequestFilterMenuTrigger(): AppMenuTrigger {
    return {
      label: () => this.supplyRequestFilterLabel(),
      icon: () => this.supplyRequestFilterIcon(),
      palette: this.supplyRequestFilterPalette(this.supplyRequestFilter),
      counter: () => this.supplyRequestFilterCount(),
      layout: 'pill',
      ariaLabel: 'asset.requests.filter.open'
    };
  }

  protected supplyRequestFilterMenuItems(): readonly AppMenuItem<string, AssetPopupMenuContext>[] {
    return this.supplyRequestFilters.map(option => ({
      id: `supply-request-filter-${option.key}`,
      label: option.labelKey,
      icon: option.icon,
      kind: 'radio',
      active: option.key === this.supplyRequestFilter,
      palette: this.supplyRequestFilterPalette(option.key),
      surface: 'tinted',
      counter: () => this.supplyRequestFilterCount(option.key),
      context: { menu: 'supply-request-filter', filter: option.key }
    }));
  }

  protected supplyRequestRowActionMenuId(row: AssetSupplyRequestRow): string {
    return `asset-supply-request:${row.id}`;
  }

  protected supplyRequestRowActionMenuTrigger(row: AssetSupplyRequestRow): AppMenuTrigger {
    return {
      icon: 'more_vert',
      closeIcon: 'close',
      layout: 'icon',
      palette: 'slate',
      disabled: () => this.isSupplyRequestRowBusy(row, 'accept')
        || this.isSupplyRequestRowBusy(row, 'remove')
        || this.isSupplyRequestRowBusy(row, 'makeManager'),
      ariaLabel: 'asset.requests.actions.open'
    };
  }

  protected supplyRequestRowActionMenuItems(row: AssetSupplyRequestRow): readonly AppMenuItem<string, AssetPopupMenuContext>[] {
    const items: AppMenuItem<string, AssetPopupMenuContext>[] = [];
    if ((row.menuActions ?? []).includes('accept')) {
      items.push({
        id: `${row.id}:accept`,
        label: () => this.isSupplyRequestRowBusy(row, 'accept') ? 'accepting' : 'accept',
        icon: 'check_circle',
        palette: 'green',
        surface: 'tinted',
        disabled: () => this.isSupplyRequestRowBusy(row, 'accept'),
        context: { menu: 'supply-request-action', row, action: 'accept' }
      });
    }
    if (this.canPromoteSupplyRequestRowToManager(row)) {
      items.push({
        id: `${row.id}:makeManager`,
        label: () => this.isSupplyRequestRowBusy(row, 'makeManager')
          ? 'asset.requests.promoting'
          : 'asset.requests.promote.to.manager',
        icon: 'manage_accounts',
        palette: 'blue',
        surface: 'tinted',
        disabled: () => this.isSupplyRequestRowBusy(row, 'makeManager'),
        context: { menu: 'supply-request-action', row, action: 'makeManager' }
      });
    }
    if ((row.menuActions ?? []).includes('remove')) {
      items.push({
        id: `${row.id}:remove`,
        label: () => this.isSupplyRequestRowBusy(row, 'remove') ? 'asset.requests.rejecting' : 'reject',
        icon: 'delete',
        palette: 'danger',
        surface: 'tinted',
        disabled: () => this.isSupplyRequestRowBusy(row, 'remove'),
        context: { menu: 'supply-request-action', row, action: 'remove' }
      });
    }
    return items;
  }

  protected onAssetPopupMenuSelect(event: AppMenuItemSelectEvent<string, unknown>): void {
    if (event.id === 'asset-pending-only') {
      this.toggleAssetPendingOnly(event.sourceEvent);
      return;
    }
    const context = event.context as AssetPopupMenuContext | undefined;
    if (!context) {
      return;
    }
    switch (context.menu) {
      case 'primary':
        if (context.value !== 'assets') {
          this.closeAssetPopup(event.sourceEvent);
          this.memberMenuStore.openNavigatorActivitiesRequest(context.value);
        }
        return;
      case 'ticket-order':
        this.selectTicketDateOrder(context.order, event.sourceEvent);
        return;
      case 'asset-filter':
        this.onAssetFilterChange(context.filter);
        return;
      case 'asset-assign-basket':
        if (event.action === 'remove') {
          this.toggleAssetAssignBasketCard(context.assetCard.id, event.sourceEvent);
        }
        return;
      case 'asset-assign-confirm':
        this.confirmBasketSelection(event.sourceEvent);
        return;
      case 'supply-request-filter':
        this.selectSupplyRequestFilter(context.filter, event.sourceEvent);
        return;
      default:
        return;
    }
  }

  protected onAssetDispatchedMenuSelect(event: AppMenuItemSelectEvent<string, unknown>): void {
    const context = event.context as AssetPopupMenuContext | undefined;
    if (!context) {
      return;
    }
    if (context.menu === 'supply-request-action') {
      void this.runSupplyRequestRowAction(context.row, context.action, event.sourceEvent);
      return;
    }
    if (context.menu === 'asset-info-card') {
      this.onOwnedAssetCardMenuAction(context.assetCard, {
        id: context.card.id,
        actionId: context.action.id,
        action: context.action,
        card: context.card
      });
    }
  }

  protected onAssetSmartListItemSelect(event: SmartListItemSelectEvent<AppDTOs.AssetDTO, OwnedAssetListFilters>): void {
    if (!event.selectMode || !this.isBasketMode()) {
      return;
    }
    this.toggleAssetAssignBasketCard(event.item.id, event.sourceEvent);
  }

  private ownedAssetEmptyLabelKey(type: AppConstants.AssetType): string {
    if (type === AppConstants.ASSET_TYPE_ACCOMMODATION) {
      return 'asset.owned.empty.accommodation.label';
    }
    if (type === AppConstants.ASSET_TYPE_SUPPLIES) {
      return 'asset.owned.empty.supplies.label';
    }
    return 'asset.owned.empty.transport.label';
  }

  private ownedAssetEmptyDescriptionKey(type: AppConstants.AssetType): string {
    if (type === AppConstants.ASSET_TYPE_ACCOMMODATION) {
      return 'asset.owned.empty.accommodation.description';
    }
    if (type === AppConstants.ASSET_TYPE_SUPPLIES) {
      return 'asset.owned.empty.supplies.description';
    }
    return 'asset.owned.empty.transport.description';
  }

  private async runSupplyRequestRowAction(
    row: AssetSupplyRequestRow,
    action: AssetSupplyRequestRowAction,
    event: Event
  ): Promise<void> {
    if (action === 'accept') {
      await this.approveSupplyRequestRow(row, event);
      return;
    }
    if (action === 'remove') {
      await this.rejectSupplyRequestRow(row, event);
      return;
    }
    await this.promoteSupplyRequestRowToManager(row, event);
  }

  private assetFilterPalette(filter: AppConstants.AssetFilterType): AppMenuPalette {
    if (filter === AppConstants.ASSET_TYPE_ACCOMMODATION) {
      return 'green';
    }
    if (filter === AppConstants.ASSET_TYPE_SUPPLIES) {
      return 'purple';
    }
    if (filter === AppConstants.ASSET_FILTER_TICKET) {
      return 'sky';
    }
    return 'blue';
  }

  private supplyRequestFilterPalette(filter: AssetSupplyRequestFilter): AppMenuPalette {
    switch (filter) {
      case 'pending-requests':
        return 'amber';
      case 'borrowed-items':
        return 'violet';
      case 'active-items':
        return 'green';
      case 'all':
      default:
        return 'blue';
    }
  }

  private toggleAssetAssignBasketCard(cardId: string, event?: Event): void {
    event?.stopPropagation();
    if (this.resourcePopupStore.pendingAssignSaveRef()?.busy === true) {
      return;
    }
    if (this.resourcePopupStore.pendingAssignSaveRef()?.error) {
      this.resourcePopupStore.pendingAssignSaveRef.set(null);
    }
    const selectedIds = this.resourcePopupStore.selectedAssignAssetIdsRef();
    if (selectedIds.includes(cardId)) {
      this.resourcePopupStore.selectedAssignAssetIdsRef.set(selectedIds.filter(id => id !== cardId));
      return;
    }
    this.resourcePopupStore.selectedAssignAssetIdsRef.set([...selectedIds, cardId]);
  }

  protected openOwnedAssetAvailability(card: AppDTOs.AssetDTO, event?: Event): void {
    event?.stopPropagation();
    if (this.isBasketMode()) {
      return;
    }
    const ownerUserId = [
      card.ownerUserId,
      this.assetStore.activeOwnerUserIdRef(),
      this.userProfileStore.getActiveUserId()
    ]
      .map(value => `${value ?? ''}`.trim())
      .find(value => value.length > 0) ?? '';
    if (!card.id.trim() || !ownerUserId) {
      return;
    }
    this.selectedSupplyAssetId = null;
    this.showSupplyRequestList = false;
    this.supplyRequestFilter = 'all';
    this.supplyRequestBusyKey = '';
    this.assetSmartList?.closeMenu();
    this.assetAvailabilityPopupStore.openAvailabilityPopup(
      {
        instanceId: `asset-availability:${card.id}`,
        assetId: card.id,
        ownerUserId,
        filter: 'all',
        view: 'day',
        source: 'asset-card'
      },
      {
        assetId: card.id,
        ownerUserId,
        title: card.title,
        subtitle: card.subtitle,
        type: card.type,
        capacity: AssetCardBuilder.storedQuantityValue(card),
        metrics: AssetDto.cloneMetrics(card.metrics)
      }
    );
    void this.assetAvailabilityPopupStore.ensureAssetAvailabilityPopupLoaded();
  }

  protected closeSupplyRequestList(event?: Event): void {
    event?.stopPropagation();
    this.showSupplyRequestList = false;
    this.selectedSupplyAssetId = null;
    this.supplyRequestBusyKey = '';
    this.assetSmartList?.closeMenu();
  }

  protected selectedSupplyAsset(): AppDTOs.AssetDTO | null {
    const assetId = `${this.selectedSupplyAssetId ?? ''}`.trim();
    if (!assetId) {
      return null;
    }
    return this.assetStore.findAsset(assetId);
  }

  protected assetRequestListSubtitle(): string {
    return 'asset.requests.subtitle';
  }

  protected selectedSupplyTotalQuantity(): number {
    const asset = this.selectedSupplyAsset();
    return asset ? AssetCardBuilder.quantityValue(asset) : 0;
  }

  protected selectSupplyRequestFilter(filter: AssetSupplyRequestFilter, event?: Event): void {
    event?.stopPropagation();
    this.supplyRequestFilter = filter;
    this.assetSmartList?.closeMenu();
  }

  protected supplyRequestFilterCount(filter = this.supplyRequestFilter): number {
    return this.supplyRequestsForFilter(filter).length;
  }

  protected supplyRequestFilterLabel(): string {
    return this.supplyRequestFilters.find(option => option.key === this.supplyRequestFilter)?.labelKey ?? 'all';
  }

  protected supplyRequestFilterIcon(): string {
    return this.supplyRequestFilters.find(option => option.key === this.supplyRequestFilter)?.icon ?? 'view_list';
  }

  protected supplyRequestRows(): AssetSupplyRequestRow[] {
    return this.supplyRequestsForFilter(this.supplyRequestFilter).map(request => this.toSupplyRequestRow(request));
  }

  protected supplyRequestRowInventoryState(row: AssetSupplyRequestRow): 'available' | 'empty' | 'over' | 'unset' {
    const request = this.supplyRequestForRow(row);
    return request ? this.supplyRequestInventoryState(request) : 'unset';
  }

  protected supplyRequestRowInventoryLabel(row: AssetSupplyRequestRow): string {
    const request = this.supplyRequestForRow(row);
    return request ? this.supplyRequestInventoryLabel(request) : '';
  }

  protected isSupplyRequestRowBusy(row: AssetSupplyRequestRow, action: AppConstants.AssetRequestAction): boolean {
    return this.supplyRequestBusyKey === `${row.id}:${action}`;
  }

  protected hasSupplyRequestRowActions(row: AssetSupplyRequestRow): boolean {
    const request = this.supplyRequestForRow(row);
    return request ? this.hasSupplyRequestActions(request) : false;
  }

  protected canPromoteSupplyRequestRowToManager(row: AssetSupplyRequestRow): boolean {
    const request = this.supplyRequestForRow(row);
    return request ? this.canPromoteSupplyRequestToManager(request) : false;
  }

  protected async approveSupplyRequestRow(row: AssetSupplyRequestRow, event: Event): Promise<void> {
    const request = this.supplyRequestForRow(row);
    if (request) {
      await this.approveSupplyRequest(request, event);
    }
  }

  protected async rejectSupplyRequestRow(row: AssetSupplyRequestRow, event: Event): Promise<void> {
    const request = this.supplyRequestForRow(row);
    if (request) {
      await this.rejectSupplyRequest(request, event);
    }
  }

  protected async promoteSupplyRequestRowToManager(row: AssetSupplyRequestRow, event: Event): Promise<void> {
    const request = this.supplyRequestForRow(row);
    if (request) {
      await this.promoteSupplyRequestToManager(request, event);
    }
  }

  protected supplyRequestQuantity(request: AppDTOs.AssetMemberRequestDTO): number {
    const raw = Number(request.booking?.quantity);
    return Number.isFinite(raw) && raw > 0 ? Math.trunc(raw) : 1;
  }

  protected supplyRequestReservationLabel(request: AppDTOs.AssetMemberRequestDTO): string {
    const quantityLabel = this.supplyRequestQuantityLabel(request);
    if (this.isAssignedSupplyRequest(request)) {
      return this.translateTemplate('asset.requests.reservation.assigned', 'Assigned {quantity}', {
        quantity: quantityLabel
      });
    }
    if (request.status === 'accepted') {
      return this.translateTemplate('asset.requests.reservation.borrowed', 'Borrowed {quantity}', {
        quantity: quantityLabel
      });
    }
    return this.translateTemplate('asset.requests.reservation.borrow.request', 'Borrow request for {quantity}', {
      quantity: quantityLabel
    });
  }

  protected supplyRequestEventLabel(request: AppDTOs.AssetMemberRequestDTO): string {
    return [
      `${request.booking?.eventTitle ?? ''}`.trim(),
      `${request.booking?.subEventTitle ?? ''}`.trim()
    ].filter(Boolean).join(' · ');
  }

  protected supplyRequestScheduleLabel(request: AppDTOs.AssetMemberRequestDTO): string {
    const start = this.parseIsoDate(request.booking?.startAtIso);
    const end = this.parseIsoDate(request.booking?.endAtIso);
    if (start && end) {
      return this.formatSupplyRequestDateRange(start, end);
    }
    const timeframe = `${request.booking?.timeframe ?? ''}`.trim();
    if (timeframe) {
      return timeframe;
    }
    return `${request.booking?.slotLabel ?? ''}`.trim();
  }

  protected supplyRequestDisplayNote(request: AppDTOs.AssetMemberRequestDTO): string {
    const note = `${request.note ?? ''}`.trim();
    if (!note || this.isSystemSupplyRequestNote(note)) {
      return '';
    }
    return note;
  }

  protected supplyRequestInventoryLabel(request: AppDTOs.AssetMemberRequestDTO): string {
    return this.supplyRequestInventoryText(request, false);
  }

  protected supplyRequestInventoryBadgeLabel(request: AppDTOs.AssetMemberRequestDTO): string {
    return this.supplyRequestInventoryText(request, true);
  }

  protected supplyRequestInventoryState(request: AppDTOs.AssetMemberRequestDTO): 'available' | 'empty' | 'over' | 'unset' {
    const total = this.selectedSupplyTotalQuantity();
    if (total <= 0) {
      return 'unset';
    }
    const remaining = this.selectedSupplyRemainingQuantityForRequest(request);
    if (remaining < 0) {
      return 'over';
    }
    if (remaining === 0) {
      return 'empty';
    }
    return 'available';
  }

  protected supplyRequestStatusLabel(request: AppDTOs.AssetMemberRequestDTO): string {
    if (this.isAssignedSupplyRequest(request)) {
      return 'asset.requests.status.assigned';
    }
    return request.status === 'accepted' ? 'asset.requests.status.borrowed' : 'asset.requests.status.pending';
  }

  protected supplyRequestRowStatusLabel(row: AssetSupplyRequestRow): string {
    if (row.status === 'assigned') {
      return 'asset.requests.status.assigned';
    }
    return row.status === 'accepted' ? 'asset.requests.status.borrowed' : 'asset.requests.status.pending';
  }

  protected isSupplyRequestBusy(request: AppDTOs.AssetMemberRequestDTO, action: AppConstants.AssetRequestAction): boolean {
    return this.supplyRequestBusyKey === `${request.id}:${action}`;
  }

  protected hasSupplyRequestActions(request: AppDTOs.AssetMemberRequestDTO): boolean {
    return (request.status === 'pending' && !this.isAssignedSupplyRequest(request))
      || this.canPromoteSupplyRequestToManager(request);
  }

  protected canPromoteSupplyRequestToManager(request: AppDTOs.AssetMemberRequestDTO): boolean {
    return !this.isScopedBorrowRequest(request)
      && (request.menuActions ?? []).includes('makeManager');
  }

  protected async approveSupplyRequest(request: AppDTOs.AssetMemberRequestDTO, event: Event): Promise<void> {
    event.stopPropagation();
    const asset = this.selectedSupplyAsset();
    if (!asset || request.status !== 'pending') {
      return;
    }
    this.assetSmartList?.closeMenu();
    this.supplyRequestBusyKey = `${request.id}:accept`;
    try {
      await this.applyAssetRequestAction(asset.id, request.id, 'accept');
    } finally {
      this.supplyRequestBusyKey = '';
    }
  }

  protected async rejectSupplyRequest(request: AppDTOs.AssetMemberRequestDTO, event: Event): Promise<void> {
    event.stopPropagation();
    const asset = this.selectedSupplyAsset();
    if (!asset) {
      return;
    }
    this.assetSmartList?.closeMenu();
    this.supplyRequestBusyKey = `${request.id}:remove`;
    try {
      await this.applyAssetRequestAction(asset.id, request.id, 'remove');
    } finally {
      this.supplyRequestBusyKey = '';
    }
  }

  protected async promoteSupplyRequestToManager(request: AppDTOs.AssetMemberRequestDTO, event: Event): Promise<void> {
    event.stopPropagation();
    const asset = this.selectedSupplyAsset();
    if (!asset || !this.canPromoteSupplyRequestToManager(request)) {
      return;
    }
    this.assetSmartList?.closeMenu();
    this.supplyRequestBusyKey = `${request.id}:makeManager`;
    try {
      await this.promoteAssetRequestToManager(asset.id, request.id);
    } finally {
      this.supplyRequestBusyKey = '';
    }
  }

  protected supplyRequestEmptyLabel(): string {
    if (this.selectedSupplyTotalQuantity() <= 0) {
      return 'asset.requests.empty.no.quantity';
    }
    return 'asset.requests.empty.no.activity';
  }

  private isAssignedSupplyRequest(request: AppDTOs.AssetMemberRequestDTO): boolean {
    return request.requestKind === 'manual';
  }

  private isScopedBorrowRequest(request: AppDTOs.AssetMemberRequestDTO): boolean {
    return request.requestKind === 'borrow'
      && `${request.booking?.eventId ?? ''}`.trim().length > 0
      && `${request.booking?.subEventId ?? ''}`.trim().length > 0;
  }

  private supplyRequestsForFilter(filter: AssetSupplyRequestFilter): AppDTOs.AssetMemberRequestDTO[] {
    const requests = [...(this.selectedSupplyAsset()?.requests ?? [])];
    const ordered = requests.sort((left, right) => {
      const leftOrder = this.supplyRequestBucketOrder(left);
      const rightOrder = this.supplyRequestBucketOrder(right);
      return leftOrder - rightOrder
        || this.toSupplyRequestSortTime(right) - this.toSupplyRequestSortTime(left)
        || left.id.localeCompare(right.id);
    });
    if (filter === 'pending-requests') {
      return ordered.filter(request => request.status === 'pending' && !this.isAssignedSupplyRequest(request));
    }
    if (filter === 'borrowed-items') {
      return ordered.filter(request => request.status === 'accepted' && !this.isAssignedSupplyRequest(request));
    }
    if (filter === 'active-items') {
      return ordered.filter(request => request.status === 'accepted' || this.isAssignedSupplyRequest(request));
    }
    return ordered;
  }

  private toSupplyRequestRow(request: AppDTOs.AssetMemberRequestDTO): AssetSupplyRequestRow {
    const eventLabel = this.supplyRequestEventLabel(request);
    const scheduleLabel = this.supplyRequestScheduleLabel(request);
    const note = this.supplyRequestDisplayNote(request);
    return {
      id: request.id,
      status: this.isAssignedSupplyRequest(request) ? 'assigned' : request.status,
      title: request.name,
      subtitle: eventLabel,
      detail: note || scheduleLabel,
      dateIso: request.requestedAtIso ?? request.booking?.startAtIso ?? '',
      avatarInitials: request.initials,
      sideLabel: this.supplyRequestInventoryBadgeLabel(request),
      metaRows: [scheduleLabel].filter(Boolean),
      menuActions: this.supplyRequestMenuActions(request)
    };
  }

  private supplyRequestMenuActions(request: AppDTOs.AssetMemberRequestDTO): readonly AssetSupplyRequestRowAction[] {
    if (request.status === 'pending' && !this.isAssignedSupplyRequest(request)) {
      return this.canPromoteSupplyRequestToManager(request)
        ? ['accept', 'makeManager', 'remove']
        : ['accept', 'remove'];
    }
    return this.canPromoteSupplyRequestToManager(request) ? ['makeManager'] : [];
  }

  private supplyRequestForRow(row: AssetSupplyRequestRow): AppDTOs.AssetMemberRequestDTO | null {
    return (this.selectedSupplyAsset()?.requests ?? []).find(request => request.id === row.id) ?? null;
  }

  private supplyRequestBucketOrder(request: AppDTOs.AssetMemberRequestDTO): number {
    if (request.status === 'pending' && !this.isAssignedSupplyRequest(request)) {
      return 0;
    }
    if (request.status === 'accepted' && !this.isAssignedSupplyRequest(request)) {
      return 1;
    }
    return 2;
  }

  private toSupplyRequestSortTime(request: AppDTOs.AssetMemberRequestDTO): number {
    const parsed = this.parseIsoDate(request.requestedAtIso)
      ?? this.parseIsoDate(request.booking?.startAtIso)
      ?? this.parseIsoDate(request.booking?.endAtIso);
    return parsed ? parsed.getTime() : 0;
  }

  private selectedSupplyRemainingQuantityForRequest(request: AppDTOs.AssetMemberRequestDTO): number {
    const overlappingCommitted = (this.selectedSupplyAsset()?.requests ?? [])
      .filter(other => this.isCommittedSupplyRequest(other))
      .filter(other => this.isSupplyRequestTimeOverlap(request, other))
      .reduce((sum, other) => sum + this.supplyRequestQuantity(other), 0);
    const pendingCurrentQuantity = this.isCommittedSupplyRequest(request) ? 0 : this.supplyRequestQuantity(request);
    return this.selectedSupplyTotalQuantity() - overlappingCommitted - pendingCurrentQuantity;
  }

  private isCommittedSupplyRequest(request: AppDTOs.AssetMemberRequestDTO): boolean {
    return request.status === 'accepted'
      || this.isAssignedSupplyRequest(request)
      || (request.status === 'pending' && request.requestKind === 'borrow');
  }

  private isSupplyRequestTimeOverlap(
    left: AppDTOs.AssetMemberRequestDTO,
    right: AppDTOs.AssetMemberRequestDTO
  ): boolean {
    if (left.id === right.id) {
      return true;
    }
    const leftStart = this.parseIsoDateMs(left.booking?.startAtIso);
    const leftEnd = this.parseIsoDateMs(left.booking?.endAtIso);
    const rightStart = this.parseIsoDateMs(right.booking?.startAtIso);
    const rightEnd = this.parseIsoDateMs(right.booking?.endAtIso);
    if (leftStart !== null && leftEnd !== null && rightStart !== null && rightEnd !== null) {
      return leftStart < rightEnd && rightStart < leftEnd;
    }
    const leftSlotKey = `${left.booking?.slotKey ?? ''}`.trim();
    const rightSlotKey = `${right.booking?.slotKey ?? ''}`.trim();
    if (leftSlotKey && rightSlotKey) {
      return leftSlotKey === rightSlotKey;
    }
    const leftWindow = this.requestTimeWindowKey(left);
    const rightWindow = this.requestTimeWindowKey(right);
    if (leftWindow && rightWindow) {
      return leftWindow === rightWindow;
    }
    return true;
  }

  private requestTimeWindowKey(request: AppDTOs.AssetMemberRequestDTO): string {
    return [
      `${request.booking?.eventId ?? ''}`.trim(),
      `${request.booking?.subEventId ?? ''}`.trim(),
      `${request.booking?.slotLabel ?? ''}`.trim(),
      `${request.booking?.timeframe ?? ''}`.trim()
    ].filter(Boolean).join('|');
  }

  private supplyRequestQuantityLabel(request: AppDTOs.AssetMemberRequestDTO): string {
    const quantity = this.supplyRequestQuantity(request);
    return this.translateTemplate(
      quantity === 1 ? 'asset.requests.quantity.one' : 'asset.requests.quantity.many',
      quantity === 1 ? '{count} item' : '{count} items',
      { count: `${quantity}` }
    );
  }

  private translateTemplate(key: string, fallback: string, values: Record<string, string>): string {
    this.i18n.revision();
    const template = this.i18n.translate(key, fallback);
    return template.replace(/\{([a-zA-Z0-9_.-]+)\}/g, (match, valueKey: string) => values[valueKey] ?? match);
  }

  private isSystemSupplyRequestNote(note: string): boolean {
    return note === 'Awaiting owner confirmation.'
      || note === 'Approved and synced with the plan.'
      || note === 'Reserved and assigned by the owner.'
      || note === 'Borrow request approved by the owner.';
  }

  private formatSupplyRequestDateRange(start: Date, end: Date): string {
    const sameDay = start.toDateString() === end.toDateString();
    if (sameDay) {
      return `${this.formatSupplyRequestDate(start)} ${this.formatSupplyRequestTime(start)} - ${this.formatSupplyRequestTime(end)}`;
    }
    return `${this.formatSupplyRequestDate(start)} ${this.formatSupplyRequestTime(start)} - ${this.formatSupplyRequestDate(end)} ${this.formatSupplyRequestTime(end)}`;
  }

  private formatSupplyRequestDate(value: Date): string {
    const year = value.getFullYear();
    const month = value.toLocaleDateString('en-US', { month: 'short' });
    const day = `${value.getDate()}`.padStart(2, '0');
    return `${year} ${month} ${day}`;
  }

  private formatSupplyRequestTime(value: Date): string {
    return value.toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit'
    });
  }

  private parseIsoDate(value: string | null | undefined): Date | null {
    const normalized = `${value ?? ''}`.trim();
    if (!normalized) {
      return null;
    }
    const parsed = new Date(normalized);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  private parseIsoDateMs(value: string | null | undefined): number | null {
    return this.parseIsoDate(value)?.getTime() ?? null;
  }

  protected openOwnedAssetMap(card: AppDTOs.AssetDTO): void {
    if (!AssetCardBuilder.canOpenMap(card)) {
      return;
    }
    const query = AssetCardBuilder.primaryLocation(card).trim();
    if (!query) {
      return;
    }
    UiLinkUtils.openExternalUrl(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`);
  }

  protected onAssetFilterChange(filter: AppConstants.AssetType): void {
    if (this.isBasketMode()) {
      return;
    }
    this.assetStore.selectAssetFilter(filter);
    this.assetSmartListQuery = {
      filters: {
        userId: this.userProfileStore.activeUserId().trim(),
        type: filter,
        pendingOnly: this.assetPendingOnly(),
        refreshToken: this.assetStore.assetListReloadRevision()
      }
    };
  }

  protected selectTicketDateOrder(order: 'upcoming' | 'past', event?: Event): void {
    event?.stopPropagation();
    this.assetPopupStore.selectTicketDateOrder(
      order,
      this.assetTicketsService.peekTicketCountByUser(this.userProfileStore.activeUserId().trim())
    );
  }

  protected openTicketCodePopup(row: AssetContracts.AssetTicketDTO, event?: Event): void {
    event?.stopPropagation();
    this.assetPopupStore.openTicketCode(row, row.scanCode);
  }

  protected openTicketScannerPopup(event?: Event): void {
    event?.stopPropagation();
    this.assetPopupStore.openTicketScanner();
  }

  protected readonly ticketInfoCard = (row: AssetContracts.AssetTicketDTO, groupLabel: string | null) =>
    AssetTicketInfoCardConverter.convert(row, { groupLabel });

  protected onTicketSmartListStateChange(change: SmartListStateChange<AssetContracts.AssetTicketDTO, AssetTicketListFilters>): void {
    this.assetPopupStore.updateTicketList(change.items, change.total);
    if (change.initialLoading || change.loading) {
      return;
    }
    const activeUser = this.userProfileStore.activeUserProfile();
    const userId = change.query.filters?.userId?.trim()
      || activeUser?.id?.trim()
      || this.userProfileStore.activeUserId().trim();
    this.activityStore.signalUserTicketBucketCount(
      userId,
      change.total,
      activeUser?.activities
    );
  }

  protected onAssetSmartListStateChange(change: SmartListStateChange<AppDTOs.AssetDTO, OwnedAssetListFilters>): void {
    if (this.assetStore.ticketPopup()) {
      return;
    }
    const cards = this.orderedOwnedAssetCards(this.currentAssetSmartListType());
    this.applyVisibleOwnedAssetPatch(
      this.assetStore.trackVisibleAssetListState(change, cards)
    );
  }

  protected closeAssetPopup(event?: Event): void {
    event?.stopPropagation();
    if (this.showSupplyRequestList) {
      this.closeSupplyRequestList();
      return;
    }
    if (this.isBasketMode()) {
      this.closeAssignPopup(false);
      return;
    }
    this.assetSmartList?.closeMenu();
    this.assetPendingOnly.set(false);
    this.assetStore.closeAssetPopup();
    this.assetPopupStore.resetTicketState();
    this.clearAssetsExplanationContext();
    this.assetPopupStore.primaryVisibleRef.set(false);
    this.assetStore.touchUiState();
  }

  protected confirmBasketSelection(event?: Event): void {
    if (!this.isBasketMode()) {
      return;
    }
    this.confirmAssignPopup(event);
  }

  private closeAssignPopup(apply = false): void {
    if (apply) {
      this.confirmAssignPopup();
      return;
    }
    this.abortPendingAssignSaveRequest();
    this.resourcePopupStore.pendingAssignSaveRef.set(null);
    this.resourcePopupStore.assignContextRef.set(null);
    this.resourcePopupStore.selectedAssignAssetIdsRef.set([]);
    this.assetPopupStore.basketVisibleRef.set(false);
    this.assetStore.closeAssetPopup();
    this.assetPopupStore.resetTicketState();
    this.assetPopupStore.primaryVisibleRef.set(false);
  }

  private confirmAssignPopup(event?: Event): void {
    event?.stopPropagation();
    const context = this.resourcePopupStore.assignContextRef();
    const nextState = this.buildNextAssignResourceState();
    if (!context || !nextState || !this.canConfirmBasketSelection()) {
      return;
    }

    const requestVersion = ++this.pendingAssignSaveRequestVersion;
    const abortController = new AbortController();
    this.pendingAssignSaveAbortController = abortController;
    this.resourcePopupStore.pendingAssignSaveRef.set({
      subEventId: context.subEventId,
      type: context.type,
      busy: true,
      error: null
    });

    void this.activityResourcesService.replaceSubEventResourceState(nextState, abortController.signal)
      .then(savedState => {
        if (this.pendingAssignSaveAbortController === abortController) {
          this.pendingAssignSaveAbortController = null;
        }
        if (abortController.signal.aborted || requestVersion !== this.pendingAssignSaveRequestVersion) {
          return;
        }
        const resolvedState = ActivityResourceBuilder.normalizeState(savedState, nextState) ?? nextState;
        this.applyPersistedPopupState(resolvedState);
        this.syncPopupSubEventMetrics(true, resolvedState);
        this.resourcePopupStore.pendingAssignSaveRef.set(null);
        this.closeAssignPopup(false);
      })
      .catch(error => {
        if (this.pendingAssignSaveAbortController === abortController) {
          this.pendingAssignSaveAbortController = null;
        }
        if (abortController.signal.aborted || this.isAbortError(error) || requestVersion !== this.pendingAssignSaveRequestVersion) {
          return;
        }
        const currentPending = this.resourcePopupStore.pendingAssignSaveRef();
        if (!currentPending || currentPending.subEventId !== context.subEventId || currentPending.type !== context.type) {
          return;
        }
        this.resourcePopupStore.pendingAssignSaveRef.set({
          ...currentPending,
          busy: false,
          error: 'Unable to save asset selection.'
        });
      });
  }

  private buildNextAssignResourceState(): AppDTOs.ActivitySubEventResourceStateDTO | null {
    const context = this.resourcePopupStore.assignContextRef();
    const nextState = this.buildPopupResourceState();
    if (!context || !nextState) {
      return null;
    }
    const draft = this.buildAssignSelectionDraft(context);
    nextState.assetAssignmentIds = {
      ...nextState.assetAssignmentIds,
      [context.type]: [...draft.nextIds]
    };
    nextState.assetSettingsByType = {
      ...nextState.assetSettingsByType,
      [context.type]: draft.nextSettings
    };
    if (context.type === AppConstants.ASSET_TYPE_SUPPLIES) {
      nextState.supplyContributionEntriesByAssetId = Object.fromEntries(
        Object.entries(nextState.supplyContributionEntriesByAssetId)
          .filter(([assetId]) => draft.nextIds.includes(assetId))
          .map(([assetId, entries]) => [assetId, entries.map(entry => ({ ...entry }))])
      );
    }
    return nextState;
  }

  private buildPopupResourceState(): AppDTOs.ActivitySubEventResourceStateDTO | null {
    const context = this.resourcePopupStore.popupContextRef();
    if (!context) {
      return null;
    }
    const ownerId = context.ownerId.trim();
    const subEventId = context.subEvent.id.trim();
    const assetOwnerUserId = this.userProfileStore.activeUserId().trim();
    if (!ownerId || !subEventId || !assetOwnerUserId) {
      return null;
    }
    return {
      ownerId,
      subEventId,
      assetOwnerUserId,
      assetAssignmentIds: {
        [AppConstants.ASSET_TYPE_TRANSPORT]: [...this.currentAssignedAssetIds(subEventId, AppConstants.ASSET_TYPE_TRANSPORT)],
        [AppConstants.ASSET_TYPE_ACCOMMODATION]: [...this.currentAssignedAssetIds(subEventId, AppConstants.ASSET_TYPE_ACCOMMODATION)],
        [AppConstants.ASSET_TYPE_SUPPLIES]: [...this.currentAssignedAssetIds(subEventId, AppConstants.ASSET_TYPE_SUPPLIES)]
      },
      assetSettingsByType: {
        [AppConstants.ASSET_TYPE_TRANSPORT]: { ...this.getSubEventAssignedAssetSettings(subEventId, AppConstants.ASSET_TYPE_TRANSPORT) },
        [AppConstants.ASSET_TYPE_ACCOMMODATION]: { ...this.getSubEventAssignedAssetSettings(subEventId, AppConstants.ASSET_TYPE_ACCOMMODATION) },
        [AppConstants.ASSET_TYPE_SUPPLIES]: { ...this.getSubEventAssignedAssetSettings(subEventId, AppConstants.ASSET_TYPE_SUPPLIES) }
      },
      supplyContributionEntriesByAssetId: Object.fromEntries(
        this.currentAssignedAssetIds(subEventId, AppConstants.ASSET_TYPE_SUPPLIES).map(assetId => [
          assetId,
          this.resourcePopupStore.supplyContributionEntries(subEventId, assetId).map(entry => ({ ...entry }))
        ])
      ),
      fallbackAssetCardsByType: context.origin === 'subEventResource'
        ? {}
        : {
            [AppConstants.ASSET_TYPE_TRANSPORT]: this.persistedAssignedFallbackCards(context, AppConstants.ASSET_TYPE_TRANSPORT),
            [AppConstants.ASSET_TYPE_ACCOMMODATION]: this.persistedAssignedFallbackCards(context, AppConstants.ASSET_TYPE_ACCOMMODATION),
            [AppConstants.ASSET_TYPE_SUPPLIES]: this.persistedAssignedFallbackCards(context, AppConstants.ASSET_TYPE_SUPPLIES)
          }
    };
  }

  private buildAssignSelectionDraft(
    context: { subEventId: string; type: AppConstants.AssetType }
  ): { nextIds: string[]; nextSettings: Record<string, AppDTOs.SubEventAssignedAssetSettingsDTO> } {
    const nextIds = this.normalizedSelectedAssignAssetIds(context.type);
    const key = this.assetAssignmentKey(context.subEventId, context.type);
    const previousSettings = this.resourcePopupStore.assignedAssetSettingsByKey[key] ?? {};
    const nextSettings: Record<string, AppDTOs.SubEventAssignedAssetSettingsDTO> = {};
    for (const assetId of nextIds) {
      const source = this.assetStore.assetCards().find(card => card.id === assetId && card.type === context.type);
      if (!source) {
        continue;
      }
      const previous = previousSettings[assetId];
      const capacityLimit = Math.max(0, source.capacityTotal);
      const capacityMax = clampNumber(Math.trunc(previous?.capacityMax ?? capacityLimit), 0, capacityLimit);
      const capacityMin = clampNumber(Math.trunc(previous?.capacityMin ?? 0), 0, capacityMax);
      nextSettings[assetId] = {
        capacityMin,
        capacityMax,
        quantity: Math.max(1, Math.trunc(Number(previous?.quantity) || 1)),
        addedByUserId: previous?.addedByUserId ?? this.userProfileStore.activeUserId().trim(),
        routeEnabled: previous?.routeEnabled ?? this.normalizeAssetRoutes(context.type, this.assetRoutes(source, previous?.routes)).length > 0,
        routes: this.normalizeAssetRoutes(context.type, this.assetRoutes(source, previous?.routes))
      };
    }
    return { nextIds, nextSettings };
  }

  private applyPersistedPopupState(state: AppDTOs.ActivitySubEventResourceStateDTO): void {
    const normalizedState = ActivityResourceBuilder.normalizeState(state, state);
    if (!normalizedState) {
      return;
    }
    this.resourcePopupStore.upsertVisibleResourceState(normalizedState);
    const activeContext = this.resourcePopupStore.popupContextRef();
    const nextContext = (
      activeContext
      && activeContext.ownerId === normalizedState.ownerId
      && activeContext.subEvent.id === normalizedState.subEventId
    )
      ? {
        ...activeContext,
        fallbackCardsByType: activeContext.origin === 'subEventResource'
          ? {}
          : this.mergePersistedFallbackCards(
              activeContext.fallbackCardsByType,
              normalizedState.fallbackAssetCardsByType,
              normalizedState.subEventId
            )
      }
      : null;
    for (const type of AppConstants.ASSET_TYPES) {
      this.resourcePopupStore.assignedAssetIdsByKey[this.assetAssignmentKey(normalizedState.subEventId, type)] = [
        ...(normalizedState.assetAssignmentIds[type] ?? [])
      ];
      this.resourcePopupStore.assignedAssetSettingsByKey[this.assetAssignmentKey(normalizedState.subEventId, type)] = {
        ...(normalizedState.assetSettingsByType[type] ?? {})
      };
    }
    for (const key of Object.keys(this.resourcePopupStore.supplyContributionEntriesByAssignmentKey)) {
      if (key.startsWith(`${normalizedState.subEventId}:`)) {
        delete this.resourcePopupStore.supplyContributionEntriesByAssignmentKey[key];
      }
    }
    for (const [assetId, entries] of Object.entries(normalizedState.supplyContributionEntriesByAssetId)) {
      this.resourcePopupStore.supplyContributionEntriesByAssignmentKey[this.resourcePopupStore.supplyAssignmentKey(normalizedState.subEventId, assetId)] = entries
        .map(entry => ({ ...entry }));
    }
    if (nextContext) {
      // Assignment maps are plain scoped caches. Publish the reactive context only
      // after all of them are coherent so the following metric signal sees the save DTO.
      this.resourcePopupStore.popupContextRef.set(nextContext);
    }
  }

  private syncPopupSubEventMetrics(
    persistAssetRequests = false,
    persistedState: AppDTOs.ActivitySubEventResourceStateDTO | null = null
  ): void {
    const context = this.resourcePopupStore.popupContextRef();
    if (!context) {
      return;
    }
    // Materialize the owner's accepted manual assignment locally before deriving
    // occupancy. Persistence remains asynchronous and must not block the resource save.
    this.syncSubEventManualAssetRequests(context.subEvent, persistAssetRequests);
    let nextSubEvent = { ...context.subEvent };
    const cars = this.subEventAssetCapacityMetrics(nextSubEvent, AppConstants.ASSET_TYPE_TRANSPORT);
    const accommodation = this.subEventAssetCapacityMetrics(nextSubEvent, AppConstants.ASSET_TYPE_ACCOMMODATION);
    const supplies = this.subEventAssetCapacityMetrics(nextSubEvent, AppConstants.ASSET_TYPE_SUPPLIES);
    ActivityResourceBuilder.assignCapacityMetrics(nextSubEvent, { cars: cars, accommodation: accommodation, supplies: supplies });
    // The successful replace response is the canonical metric snapshot. Local
    // derivation remains a fallback for non-persisting UI-only updates.
    nextSubEvent = ActivityResourceBuilder.withPersistedResourceMetrics(nextSubEvent, persistedState);
    const nextContext = {
      ...context,
      subEvent: nextSubEvent
    };
    this.resourcePopupStore.popupContextRef.set(nextContext);
    this.resourcePopupStore.publishSubEventResourceMetrics(nextContext);
  }

  private subEventAssetCapacityMetrics(
    subEvent: AppDTOs.SubEventDTO,
    type: AppConstants.AssetType
  ): { joined: number; capacityMin: number; capacityMax: number; pending: number } {
    const cards = this.subEventAssignedAssetCards(subEvent.id, type);
    const settings = this.getSubEventAssignedAssetSettings(subEvent.id, type);
    const capacityMax = cards.reduce((sum, card) => sum + (settings[card.id]?.capacityMax ?? Math.max(0, card.capacityTotal)), 0);
    const capacityMin = cards.reduce((sum, card) => sum + (settings[card.id]?.capacityMin ?? 0), 0);
    const pending = type === AppConstants.ASSET_TYPE_SUPPLIES
      ? 0
      : cards.reduce((sum, card) => sum + ActivityResourceBuilder.subEventOccupancyRequestCount(card, subEvent.id, 'pending'), 0);
    if (type === AppConstants.ASSET_TYPE_SUPPLIES) {
      return {
        joined: cards.reduce((sum, card) => sum + this.resourcePopupStore.supplyContributionEntries(subEvent.id, card.id)
          .reduce((entrySum, entry) => entrySum + clampNumber(Math.trunc(entry.quantity), 0, Number.MAX_SAFE_INTEGER), 0), 0),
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

  private syncSubEventManualAssetRequests(subEvent: AppDTOs.SubEventDTO, persist = false): void {
    const context = this.resourcePopupStore.popupContextRef();
    const activeUser = this.userProfileStore.activeUserProfile();
    if (!context || !activeUser) {
      return;
    }
    let changed = false;
    const dirtyCards: AppDTOs.AssetDTO[] = [];
    const nextCards = this.assetStore.assetCards().map(card => {
      const nextManualRequest = this.buildManualAssignmentRequest(card, subEvent, context.ownerId, context.parentTitle, activeUser);
      const preservedRequests = card.requests
        .filter(request => !ActivityResourceBuilder.isSubEventManualAssignmentRequest(request, subEvent.id))
        .map(request => this.cloneAssetRequest(request));
      if (nextManualRequest) {
        preservedRequests.unshift(nextManualRequest);
      }
      const sameRequests = preservedRequests.length === card.requests.length
        && preservedRequests.every((request, index) => (
          ActivityResourceBuilder.assetRequestSyncSignature(request)
          === ActivityResourceBuilder.assetRequestSyncSignature(card.requests[index])
        ));
      if (sameRequests) {
        return card;
      }
      changed = true;
      const nextCard = {
        ...card,
        requests: preservedRequests
      };
      dirtyCards.push(nextCard);
      return nextCard;
    });
    if (!changed) {
      return;
    }
    this.assetStore.applyAssetCards(nextCards, { mutation: persist, reloadList: false });
    if (!persist) {
      return;
    }
    const ownerUserId = this.assetStore.activeOwnerUserIdRef().trim()
      || this.userProfileStore.getActiveUserId().trim();
    if (!ownerUserId) {
      return;
    }
    for (const dirtyCard of dirtyCards) {
      void this.persistAssetRequests(ownerUserId, dirtyCard);
    }
  }

  private buildManualAssignmentRequest(
    card: AppDTOs.AssetDTO,
    subEvent: AppDTOs.SubEventDTO,
    ownerId: string,
    parentTitle: string,
    activeUser: AppDTOs.UserDto
  ): AppDTOs.AssetMemberRequestDTO | null {
    if (card.type === AppConstants.ASSET_TYPE_SUPPLIES) {
      const assignedSupplyIds = new Set(this.currentAssignedAssetIds(subEvent.id, AppConstants.ASSET_TYPE_SUPPLIES));
      if (!assignedSupplyIds.has(card.id)) {
        return null;
      }
      const settings = this.getSubEventAssignedAssetSettings(subEvent.id, AppConstants.ASSET_TYPE_SUPPLIES)[card.id];
      const quantity = this.resourcePopupStore.supplyContributionEntries(subEvent.id, card.id)
        .reduce((sum, entry) => sum + clampNumber(Math.trunc(entry.quantity), 0, Number.MAX_SAFE_INTEGER), 0)
        || Math.max(0, Math.trunc(Number(settings?.capacityMax ?? card.capacityTotal) || 0));
      if (quantity <= 0) {
        return null;
      }
      const existing = card.requests.find(request => ActivityResourceBuilder.isSubEventManualAssignmentRequest(request, subEvent.id)) ?? null;
      return this.manualAssetRequest(card, subEvent, ownerId, parentTitle, activeUser, existing, quantity);
    }
    if (card.type !== AppConstants.ASSET_TYPE_TRANSPORT && card.type !== AppConstants.ASSET_TYPE_ACCOMMODATION) {
      return null;
    }
    const assignedIds = new Set(this.currentAssignedAssetIds(subEvent.id, card.type));
    if (!assignedIds.has(card.id)) {
      return null;
    }
    const existing = card.requests.find(request => ActivityResourceBuilder.isSubEventManualAssignmentRequest(request, subEvent.id)) ?? null;
    return this.manualAssetRequest(card, subEvent, ownerId, parentTitle, activeUser, existing, 1);
  }

  private manualAssetRequest(
    card: AppDTOs.AssetDTO,
    subEvent: AppDTOs.SubEventDTO,
    ownerId: string,
    parentTitle: string,
    activeUser: AppDTOs.UserDto,
    existing: AppDTOs.AssetMemberRequestDTO | null,
    quantity: number
  ): AppDTOs.AssetMemberRequestDTO {
    return {
      id: existing?.id ?? `manual:${subEvent.id}:${card.id}`,
      userId: activeUser.id,
      name: activeUser.name,
      initials: activeUser.initials,
      gender: activeUser.gender,
      status: 'accepted',
      note: 'Reserved and assigned by the owner.',
      requestKind: 'manual',
      requestedAtIso: existing?.requestedAtIso ?? new Date().toISOString(),
      booking: {
        eventId: ownerId,
        eventTitle: parentTitle,
        subEventId: subEvent.id,
        subEventTitle: subEvent.name,
        slotKey: subEvent.id,
        slotLabel: subEvent.name,
        timeframe: this.assetRequestTimeframeLabel(`${subEvent.startAt ?? ''}`.trim(), `${subEvent.endAt ?? ''}`.trim()),
        startAtIso: `${subEvent.startAt ?? ''}`.trim() || undefined,
        endAtIso: `${subEvent.endAt ?? ''}`.trim() || undefined,
        quantity,
        totalAmount: null,
        currency: null,
        acceptedPolicyIds: [],
        paymentSessionId: null,
        inventoryApplied: null
      }
    };
  }

  private assetRequestTimeframeLabel(startAtIso: string, endAtIso: string): string {
    return ActivityResourceBuilder.assetRequestTimeframeLabel(startAtIso, endAtIso, ' ');
  }

  private async persistAssetRequests(ownerUserId: string, card: AppDTOs.AssetDTO): Promise<void> {
    const savedCard = await this.assetsService.saveOwnedAssetRequests(ownerUserId, card.id, card.requests);
    if (this.assetStore.isActiveOwnerUser(ownerUserId)) {
      this.assetStore.replaceAssetCard(savedCard, { reloadList: false });
    }
  }

  private getSubEventAssignedAssetSettings(subEventId: string, type: AppConstants.AssetType): Record<string, AppDTOs.SubEventAssignedAssetSettingsDTO> {
    const key = this.assetAssignmentKey(subEventId, type);
    const assignedIds = this.currentAssignedAssetIds(subEventId, type);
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
        addedByUserId: previous?.addedByUserId ?? this.userProfileStore.activeUserId().trim(),
        routeEnabled: previous?.routeEnabled ?? this.normalizeAssetRoutes(type, this.assetRoutes(source, previous?.routes)).length > 0,
        routes: this.normalizeAssetRoutes(type, this.assetRoutes(source, previous?.routes))
      };
    }
    this.resourcePopupStore.assignedAssetSettingsByKey[key] = next;
    return next;
  }

  private subEventAssignedAssetCards(subEventId: string, type: AppConstants.AssetType): AppDTOs.AssetDTO[] {
    return this.currentAssignedAssetIds(subEventId, type)
      .map(id => this.resolveAssignedAssetCard(subEventId, type, id))
      .filter((card): card is AppDTOs.AssetDTO => card !== null);
  }

  private resolveAssignedAssetCard(
    subEventId: string,
    type: AppConstants.AssetType,
    assetId: string
  ): AppDTOs.AssetDTO | null {
    return this.assetStore.assetCards().find(card => card.id === assetId && card.type === type)
      ?? this.subEventFallbackAssetCards(subEventId, type).find(card => card.id === assetId && card.type === type)
      ?? null;
  }

  private subEventFallbackAssetCards(subEventId: string, type: AppConstants.AssetType): AppDTOs.AssetDTO[] {
    const context = this.resourcePopupStore.popupContextRef();
    if (context?.subEvent.id !== subEventId) {
      return [];
    }
    if (context.origin === 'subEventResource') {
      return [];
    }
    return (context.fallbackCardsByType[type] ?? []).map(card => new AssetDto(card));
  }

  private persistedAssignedFallbackCards(
    context: NonNullable<ReturnType<SubEventResourcePopupStore['popupContextRef']>>,
    type: AppConstants.AssetType
  ): AppDTOs.AssetDetailDTO[] {
    if (context.origin === 'subEventResource') {
      return [];
    }
    const assignedIds = new Set(this.currentAssignedAssetIds(context.subEvent.id, type));
    const ownedIds = new Set(this.assetStore.assetCards().filter(card => card.type === type).map(card => card.id));
    return (context.fallbackCardsByType[type] ?? [])
      .filter(card => assignedIds.has(card.id) && !ownedIds.has(card.id))
      .map(card => this.toAssetDetailDto(card));
  }

  private mergePersistedFallbackCards(
    current: Partial<Record<AppConstants.AssetType, (AppDTOs.AssetDTO | AppDTOs.AssetDetailDTO)[]>> | undefined,
    persisted: Partial<Record<AppConstants.AssetType, AppDTOs.AssetDetailDTO[]>> | undefined,
    subEventId: string
  ): Partial<Record<AppConstants.AssetType, AppDTOs.AssetDTO[]>> {
    const next: Partial<Record<AppConstants.AssetType, AppDTOs.AssetDTO[]>> = {};
    for (const type of AppConstants.ASSET_TYPES) {
      const nextById = new Map((current?.[type] ?? []).map(card => [card.id, new AssetDto(card)] as const));
      for (const card of persisted?.[type] ?? []) {
        nextById.set(card.id, new AssetDto({
          ...card,
          requests: card.requests.filter(request => ActivityResourceBuilder.isSubEventScopedAssetRequest(request, subEventId))
        }));
      }
      if (nextById.size > 0) {
        next[type] = [...nextById.values()];
      }
    }
    return next;
  }

  private toAssetDetailDto(card: AppDTOs.AssetDTO | AppDTOs.AssetDetailDTO): AppDTOs.AssetDetailDTO {
    return {
      id: card.id,
      type: card.type,
      title: card.title,
      subtitle: card.subtitle,
      category: card.category,
      city: card.city,
      capacityTotal: card.capacityTotal,
      quantity: card.quantity,
      details: 'details' in card ? card.details : card.description,
      imageUrl: card.imageUrl,
      sourceLink: ('sourceLink' in card ? card.sourceLink : '') ?? '',
      routes: this.assetRoutes(card),
      topics: 'topics' in card ? [...(card.topics ?? [])] : [],
      policiesEnabled: AssetCardBuilder.assetPoliciesEnabled(card),
      policies: 'policies' in card ? (card.policies ?? []).map(policy => ({ ...policy })) : [],
      pricing: 'pricing' in card ? card.pricing ?? null : null,
      visibility: card.visibility,
      status: card.status,
      ownerUserId: card.ownerUserId,
      ownerName: card.ownerName,
      ownerAvatarUrl: card.ownerAvatarUrl ?? null,
      requests: card.requests.map(request => this.cloneAssetRequest(request)),
      menuActions: card.menuActions ? [...card.menuActions] : undefined
    };
  }

  private assetRoutes(card: AppDTOs.AssetDTO | AppDTOs.AssetDetailDTO, fallback: string[] | undefined | null = null): string[] {
    return 'routes' in card && Array.isArray(card.routes)
      ? [...card.routes]
      : [...(fallback ?? [])];
  }

  private normalizeAssetRoutes(type: AppConstants.AssetType, routes: string[] | undefined | null): string[] {
    if (type === AppConstants.ASSET_TYPE_SUPPLIES) {
      return [];
    }
    const cleaned = (routes ?? [])
      .map(value => value.trim())
      .filter((value, index, values) => value.length > 0 && values.indexOf(value) === index);
    if (type === AppConstants.ASSET_TYPE_ACCOMMODATION) {
      return cleaned.length > 0 ? [cleaned[0]] : [''];
    }
    return cleaned.length > 0 ? cleaned : [''];
  }

  private cloneAssetRequest(request: AppDTOs.AssetMemberRequestDTO): AppDTOs.AssetMemberRequestDTO {
    return {
      ...request,
      booking: request.booking
        ? {
            ...request.booking,
            acceptedPolicyIds: [...(request.booking.acceptedPolicyIds ?? [])]
          }
        : null
    };
  }

  private abortPendingAssignSaveRequest(): void {
    this.pendingAssignSaveRequestVersion += 1;
    const controller = this.pendingAssignSaveAbortController;
    this.pendingAssignSaveAbortController = null;
    controller?.abort();
  }

  private isAbortError(error: unknown): boolean {
    return !!error && typeof error === 'object' && 'name' in error && (error as { name?: string }).name === 'AbortError';
  }

  @HostListener('window:keydown.escape', ['$event'])
  protected onEscapePressed(event: Event): void {
    const keyboardEvent = event as KeyboardEvent;
    if (keyboardEvent.defaultPrevented) {
      return;
    }
    if (this.assetPopupStore.ticketScanMode()) {
      keyboardEvent.preventDefault();
      keyboardEvent.stopPropagation();
      this.assetPopupStore.closeTicketScan();
      return;
    }
    if (this.assetSmartList?.menuOpen()) {
      keyboardEvent.preventDefault();
      keyboardEvent.stopPropagation();
      this.assetSmartList?.closeMenu();
      return;
    }
    if (this.showSupplyRequestList) {
      keyboardEvent.preventDefault();
      keyboardEvent.stopPropagation();
      this.closeSupplyRequestList();
      return;
    }
    if (this.assetStore.pendingAssetDeleteCardId()) {
      return;
    }
    if (this.assetStore.popupOpen()) {
      keyboardEvent.preventDefault();
      keyboardEvent.stopPropagation();
      this.closeAssetPopup();
    }
  }

  private syncSmartListQueries(): void {
    const activeUserId = this.userProfileStore.activeUserId().trim();
    const assetType = this.currentAssetSmartListType();
    const basketMode = this.isBasketMode();
    const pendingOnly = !basketMode && !this.assetStore.ticketPopup() && this.assetPendingOnly();
    const assetKey = `${activeUserId}:${assetType}:${basketMode ? 'basket' : pendingOnly ? 'pending' : 'assets'}:${this.assetStore.assetListReloadRevision()}`;
    if (assetKey !== this.assetSmartListQueryKey) {
      this.assetSmartListQueryKey = assetKey;
      this.assetSmartListQueryRevision += 1;
      this.assetSmartListQuery = {
        filters: {
          userId: activeUserId,
          type: assetType,
          pendingOnly,
          refreshToken: this.assetSmartListQueryRevision
        }
      };
    }

    const ticketOrder = this.assetPopupStore.ticketDateOrder();
    const ticketKey = `${activeUserId}:${ticketOrder}`;
    if (ticketKey !== this.ticketSmartListQueryKey) {
      this.ticketSmartListQueryKey = ticketKey;
      this.ticketSmartListQueryRevision += 1;
      this.ticketSmartListQuery = {
        filters: {
          userId: activeUserId,
          order: ticketOrder
        },
        page: 0
      };
    }
  }

  private initializeOwnedAssetsFromUser(userId: string): void {
    const normalizedUserId = userId.trim();
    if (!this.assetStore.setActiveOwnerUserId(normalizedUserId)) {
      return;
    }
    this.assetStore.resetAssetDeleteDialog();
    if (!normalizedUserId) {
      this.assetStore.applyAssetCards([], { reloadList: false });
      return;
    }
    this.assetStore.applyAssetCards(this.assetsService.peekOwnedAssetsByUser(normalizedUserId), { reloadList: false });
    void this.refreshOwnedAssetsFromRepository(normalizedUserId);
  }

  private async waitForAssetListLoad(ownerUserId: string): Promise<void> {
    const normalizedOwnerUserId = ownerUserId.trim();
    const refreshPromise = normalizedOwnerUserId
      && normalizedOwnerUserId === this.trackedAssetRefreshOwnerUserId
      ? this.trackedAssetRefreshPromise
      : null;
    if (refreshPromise) {
      await refreshPromise;
    }
  }

  private refreshOwnedAssetsFromRepository(
    ownerUserId: string,
    options: { trackLoading?: boolean } = {}
  ): Promise<void> {
    const normalizedOwnerUserId = ownerUserId.trim();
    if (!normalizedOwnerUserId) {
      return Promise.resolve();
    }
    const requestMutationVersion = this.assetStore.currentAssetMutationVersion();
    const trackLoading = options.trackLoading === true;
    const trackedToken = trackLoading ? ++this.trackedAssetRefreshToken : 0;
    if (trackLoading) {
      this.trackedAssetRefreshOwnerUserId = normalizedOwnerUserId;
      this.assetStore.setAssetListLoading(true);
    }
    const refreshPromise = (async () => {
      try {
        const cards = await this.assetsService.queryOwnedAssetsByUser(normalizedOwnerUserId);
        if (
          !this.assetStore.isActiveOwnerUser(normalizedOwnerUserId)
          || requestMutationVersion !== this.assetStore.currentAssetMutationVersion()
        ) {
          return;
        }
        this.assetStore.applyAssetCards(cards, { reloadList: false });
      } catch {
        // Keep the popup usable with the already-peeked cache if the refresh fails.
      } finally {
        if (trackLoading && this.trackedAssetRefreshToken === trackedToken) {
          this.trackedAssetRefreshPromise = null;
          this.trackedAssetRefreshOwnerUserId = '';
          this.assetStore.setAssetListLoading(false);
        }
      }
    })();
    if (trackLoading) {
      this.trackedAssetRefreshPromise = refreshPromise;
    }
    return refreshPromise;
  }

  private assetExplanationContextForFilter(filter: AppConstants.AssetFilterType): string {
    switch (filter) {
      case AppConstants.ASSET_TYPE_ACCOMMODATION:
        return 'assets.accommodation';
      case AppConstants.ASSET_TYPE_SUPPLIES:
        return 'assets.supplies';
      case AppConstants.ASSET_FILTER_TICKET:
        return 'assets.tickets';
      case AppConstants.ASSET_TYPE_TRANSPORT:
      default:
        return 'assets.transport';
    }
  }

  private setAssetsExplanationContext(contextKey: string): void {
    if (this.assetsExplanationContextKey === contextKey) {
      return;
    }
    this.clearAssetsExplanationContext();
    this.assetsExplanationContextKey = contextKey;
    this.unregisterAssetsExplanationContext = this.explanationGuide.registerContext(contextKey);
  }

  private clearAssetsExplanationContext(): void {
    this.unregisterAssetsExplanationContext?.();
    this.unregisterAssetsExplanationContext = null;
    this.assetsExplanationContextKey = null;
  }

  private currentAssetSmartListType(): AppConstants.AssetType {
    const assignType = this.resourcePopupStore.assignContextRef()?.type;
    if (assignType) {
      return assignType;
    }
    const currentFilter = this.assetStore.assetFilter();
    return currentFilter === AppConstants.ASSET_TYPE_ACCOMMODATION || currentFilter === AppConstants.ASSET_TYPE_SUPPLIES
      ? currentFilter
      : AppConstants.ASSET_TYPE_TRANSPORT;
  }

  private syncVisibleOwnedAssetListFromStore(): void {
    const active = this.assetStore.popupOpen() && !this.assetStore.ticketPopup();
    const assetType = this.currentAssetSmartListType();
    const selectedAssetKey = this.isBasketMode()
      ? this.assetAssignBasketCards().map(card => card.id).join('|')
      : '';
    const pendingOnly = !this.isBasketMode() && this.assetPendingOnly();
    const contextKey = `${this.userProfileStore.activeUserId().trim()}:${assetType}:${this.isBasketMode() ? `basket:${selectedAssetKey}` : pendingOnly ? 'pending' : 'assets'}`;
    this.applyVisibleOwnedAssetPatch(
      this.assetStore.syncVisibleAssetList({
        active,
        contextKey,
        cards: this.orderedOwnedAssetCards(assetType, pendingOnly),
        renderedCount: this.assetSmartList?.itemsSnapshot().length ?? 0
      })
    );
  }

  private applyVisibleOwnedAssetPatch(patch: AssetVisibleListPatch | null): void {
    if (!patch || !this.assetSmartList) {
      return;
    }

    this.assetSmartList.replaceVisibleItems(patch.items.map(card => this.cloneOwnedAsset(card)), {
      total: patch.total
    });
  }

  private orderedOwnedAssetCards(type: AppConstants.AssetType, pendingOnly = this.assetPendingOnly()): AppDTOs.AssetDTO[] {
    const selectedAssetIds = this.isBasketMode()
      ? new Set(this.resourcePopupStore.selectedAssignAssetIdsRef().map(id => id.trim()).filter(Boolean))
      : null;
    const cards = this.assetStore.orderedCardsByType(type, selectedAssetIds);
    return pendingOnly && !this.isBasketMode()
      ? cards.filter(card => card.requests.some(request => this.isPendingAssetRequest(request)))
      : cards;
  }

  private async loadTicketSmartListPage(
    query: ListQuery<AssetTicketListFilters>
  ): Promise<{ items: AssetContracts.AssetTicketDTO[]; total: number }> {
    const userId = query.filters?.userId?.trim() || this.userProfileStore.activeUserId().trim();
    if (!userId) {
      return {
        items: [],
        total: 0
      };
    }
    const page = await this.assetTicketsService.queryTicketPage({
      userId,
      page: Math.max(0, Math.trunc(Number(query.page) || 0)),
      pageSize: Math.max(1, Math.trunc(Number(query.pageSize) || 1)),
      order: query.filters?.order === 'past' ? 'past' : 'upcoming'
    });
    return {
      items: page.items.map(row => ({ ...row })),
      total: page.total
    };
  }

  private async syncTicketSmartList(
    query: ListQuery<AssetTicketListFilters>,
    snapshot: SmartListPollDeltaSnapshot,
    signal?: AbortSignal
  ): Promise<SmartListPollDeltaResult<AssetContracts.AssetTicketDTO>> {
    const userId = query.filters?.userId?.trim() || this.userProfileStore.activeUserId().trim();
    if (!userId || signal?.aborted) {
      return { upserts: [], removedIds: [], total: 0 };
    }
    const result = await this.assetTicketsService.syncTickets({
      userId,
      order: query.filters?.order === 'past' ? 'past' : 'upcoming',
      limit: Math.max(1, Math.trunc(Number(query.pageSize) || 18)),
      knownItems: snapshot.knownItems.map(item => ({
        id: item.id,
        revision: `${item.revision}`
      })),
      loadedTail: snapshot.loadedTail
        ? {
            id: snapshot.loadedTail.id,
            dateIso: `${snapshot.loadedTail.position}`
          }
        : null
    }, signal);
    return {
      upserts: result.upserts.map(row => ({ ...row })),
      removedIds: [...result.removedIds],
      total: result.total
    };
  }

  private ticketSortKey(
    row: AssetContracts.AssetTicketDTO,
    order: AppConstants.AssetTicketOrder | undefined
  ): readonly (string | number)[] {
    const timestamp = new Date(row.dateIso).getTime();
    const sortableTimestamp = Number.isNaN(timestamp) ? 0 : timestamp;
    return [
      order === 'past' ? -sortableTimestamp : sortableTimestamp,
      AssetTicketBuilder.identity(row)
    ];
  }

  private async loadOwnedAssetSmartListPage(
    query: ListQuery<OwnedAssetListFilters>
  ): Promise<{ items: AppDTOs.AssetDTO[]; total: number }> {
    const userId = query.filters?.userId?.trim() || this.userProfileStore.activeUserId().trim();
    const type = query.filters?.type;
    if (!userId || !AppConstants.isAssetType(type)) {
      return {
        items: [],
        total: 0
      };
    }
    await this.waitForAssetListLoad(userId);
    const filtered = this.orderedOwnedAssetCards(type, query.filters?.pendingOnly === true);
    const page = Math.max(0, Math.trunc(Number(query.page) || 0));
    const pageSize = Math.max(1, Math.trunc(Number(query.pageSize) || 1));
    const start = page * pageSize;
    return {
      items: filtered.slice(start, start + pageSize).map(card => this.cloneOwnedAsset(card)),
      total: filtered.length
    };
  }

  private cloneOwnedAsset(card: AppDTOs.AssetDTO): AppDTOs.AssetDTO {
    return {
      ...card,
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
}
