import { activityPrimaryMenu, type ActivityPrimarySelection } from '../../../shared/ui/converters/activity/activity-primary-menu.converter';
import { MemberMenuStore } from '../../../shared/ui/context/stores/app/member-menu.store';
import { RowViewPipe } from '../../../shared/ui/converters/row-view.pipe';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import {
  UiLinkUtils,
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
  AssetCardBuilder,
  AssetDefaultsBuilder,
  AssetTicketBuilder
} from '../../../shared/core/base/builders';
import {
  AssetInfoCardConverter,
  AssetTicketInfoCardConverter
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
  SubEventResourcePopupStore,
  type ResourceAssetDTO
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

type AssetPopupMenuContext =
  | ActivityPrimarySelection
  | { menu: 'ticket-order'; order: AppConstants.AssetTicketOrder }
  | { menu: 'asset-filter'; filter: AppConstants.AssetType }
  | { menu: 'asset-assign-basket'; assetCard: AppDTOs.AssetDTO }
  | { menu: 'asset-assign-confirm' }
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
  private static readonly counterKeys = {
    Transport: 'cars', Accommodation: 'accommodation', Supplies: 'supplies', Ticket: 'tickets'
  } as const;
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
  protected readonly assetPendingOnly = signal(false);
  protected readonly cancelOwnedAssetDelete = (): void => this.assetStore.cancelAssetDelete();
  protected readonly confirmOwnedAssetDelete = (): void => { void this.confirmOwnedAssetDeleteAction(); };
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
      return `Assign ${context.type} - ${stageLabel}`;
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

  private readonly basketAssignments = computed(() => {
    const context = this.resourcePopupStore.assignContextRef();
    const popup = this.resourcePopupStore.popupContextRef();
    if (!context || popup?.subEvent.id !== context.subEventId) return null;
    const currentIds = this.resourcePopupStore.resolveAssignedAssetIds(context.subEventId, context.type, this.assetStore, {
      normalizeStore: false, fallbackOrigin: 'chat'
    });
    return { context, assigned: new Set(currentIds), count: currentIds.length };
  });

  private readonly basketSelection = computed(() => {
    const current = this.basketAssignments();
    if (!current) return null;
    const { context, assigned, count } = current;
    const ids = [...this.selectedAssetIds()].filter(id => this.assetStore.hasAsset(id, context.type));
    const changed = count !== ids.length || assigned.size !== ids.length || ids.some(id => !assigned.has(id));
    return { context, assigned, ids, changed };
  });

  private readonly assetAssignBasketCards = computed(() => {
    const selection = this.basketSelection();
    return selection
      ? this.assetStore.orderedCardsByType(selection.context.type, selection.assigned, this.selectedAssetIds())
      : [];
  });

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
    return !this.isBasketSavePending() && this.basketSelection()?.changed === true;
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
      const actor = this.userProfileStore.getActiveUserId().trim();
      this.dialogStore.open({
        title: 'take.over.asset.question',
        message: card.title,
        cancelLabel: 'cancel',
        confirmLabel: 'take.over',
        busyConfirmLabel: 'taking.over',
        confirmTone: 'accent',
        failureMessage: 'asset.owner.takeover.error',
        onConfirm: () => this.takeOverAssetCardById(card.id, actor)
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
      if (loadedCard?.id === card.id) {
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
    const actor = this.userProfileStore.getActiveUserId().trim();
    const card = this.assetStore.findAsset(pendingCardId);
    if (!card || !actor || !this.assetStore.isActiveOwnerUser(actor)) {
      this.assetStore.resetAssetDeleteDialog();
      return;
    }
    const current = () => this.assetStore.pendingAssetDeleteCardId() === pendingCardId
      && this.assetStore.assetDeletePending() && this.assetStore.isActiveOwnerUser(actor);
    try {
      await this.assetsService.deleteOwnedAsset(actor, pendingCardId);
    } catch {
      if (current()) this.assetStore.failAssetDelete('event.asset.remove.error');
      return;
    }
    if (!this.assetStore.isActiveOwnerUser(actor)) return;
    this.assetStore.removeAssetCard(pendingCardId, { reloadList: false, mutation: true });
    this.assetStore.recordAssetDeleted(pendingCardId);
    if (current()) this.assetStore.completeAssetDelete();
    const owner = this.assetStore.activeOwnerUserId();
    this.activityStore.signalUserAssetBucketCount(
      owner, card.type, this.assetStore.cardsByType(card.type).length,
      this.userProfileStore.getUserProfile(owner)?.activities ?? this.userProfileStore.activeUserProfile()?.activities
    );
  }

  private isPendingAssetRequest(request: AppDTOs.AssetMemberRequestDTO): boolean {
    return request.status === 'pending' && request.requestKind !== 'manual';
  }

  private async takeOverAssetCardById(cardId: string, actor: string): Promise<void> {
    const current = this.assetStore.findAsset(cardId);
    if (!current || !actor || actor !== this.userProfileStore.getActiveUserId().trim()) return;
    const saved = await this.assetsService.takeOverOwnedAsset(actor, cardId);
    if (actor !== this.userProfileStore.getActiveUserId().trim() || this.assetStore.findAsset(cardId) !== current) return;
    if (saved?.id !== cardId || !this.assetStore.isActiveOwnerUser(saved.ownerUserId ?? '')) {
      throw new Error(this.i18n.translate('asset.owner.takeover.error'));
    }
    const actions = (saved.menuActions ?? []).filter(action => action !== 'takeOver' && action !== 'share' && action !== 'shareAsset');
    this.assetStore.replaceAssetCard({
      ...saved,
      menuActions: actions.length ? actions : [current.menuActions?.includes('editAsset') ? 'editAsset' : 'edit', 'delete']
    }, { reloadList: false, mutation: true });
    this.assetStore.touchUiState();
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
    const filter = this.currentAssetSmartListType();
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
    const key = AssetPopupComponent.counterKeys[type];
    return this.normalizeAssetFilterCount(grouped?.[key] ?? overrides[key] ?? activeUser?.activities?.[key]);
  }

  private normalizeAssetFilterCount(value: unknown): number {
    const numericValue = Number(value);
    if (!Number.isFinite(numericValue)) {
      return 0;
    }
    return Math.max(0, Math.trunc(numericValue));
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
      default:
        return;
    }
  }

  protected onAssetDispatchedMenuSelect(event: AppMenuItemSelectEvent<string, unknown>): void {
    const context = event.context as AssetPopupMenuContext | undefined;
    if (!context) {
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

  private assetFilterPalette(filter: AppConstants.AssetType): AppMenuPalette {
    if (filter === AppConstants.ASSET_TYPE_ACCOMMODATION) {
      return 'green';
    }
    if (filter === AppConstants.ASSET_TYPE_SUPPLIES) {
      return 'purple';
    }
    return 'blue';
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
    if (this.selectedAssetIds().has(cardId)) {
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
    const ownerUserId = card.ownerUserId?.trim() || this.assetStore.activeOwnerUserId().trim()
      || this.userProfileStore.getActiveUserId().trim();
    if (!card.id.trim() || !ownerUserId) {
      return;
    }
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

  protected openOwnedAssetMap(card: AppDTOs.AssetDTO): void {
    const query = AssetCardBuilder.primaryLocation(card);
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

  protected onTicketSmartListStateChange(
    change: SmartListStateChange<AssetContracts.AssetTicketDTO, AssetTicketListFilters>,
    list: Pick<SmartListComponent<AssetContracts.AssetTicketDTO, AssetTicketListFilters>, 'visibleItemByKey'>
  ): void {
    const filters = change.query.filters;
    const userId = this.userProfileStore.activeUserId().trim();
    if (!userId || (filters?.userId && filters.userId.trim() !== userId)
      || (filters?.order && filters.order !== this.assetPopupStore.ticketDateOrder())) return;
    const selected = this.assetPopupStore.selectedTicketRow();
    this.assetPopupStore.updateTicketList(change.total,
      selected ? list.visibleItemByKey(AssetTicketBuilder.identity(selected)) : undefined);
    if (change.initialLoading || change.loading) return;
    this.activityStore.signalUserTicketBucketCount(
      userId, change.total, this.userProfileStore.activeUserProfile()?.activities
    );
  }

  protected onAssetSmartListStateChange(change: SmartListStateChange<AppDTOs.AssetDTO, OwnedAssetListFilters>): void {
    if (this.assetStore.ticketPopup()) {
      return;
    }
    this.applyVisibleOwnedAssetPatch(
      this.assetStore.trackVisibleAssetListState(change, () => this.visibleOwnedAssets())
    );
  }

  protected closeAssetPopup(event?: Event): void {
    event?.stopPropagation();
    if (this.isBasketMode()) {
      this.closeAssignPopup();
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

  private closeAssignPopup(): void {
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
    if (!this.canConfirmBasketSelection()) return;
    const context = this.resourcePopupStore.assignContextRef()!;
    const nextState = this.buildNextAssignResourceState();
    if (!nextState) return;

    const groupId = this.resourcePopupStore.popupContextRef()?.groupId;
    const abortController = new AbortController();
    this.pendingAssignSaveAbortController = abortController;
    const pending = { subEventId: context.subEventId, type: context.type, busy: true, error: null };
    this.resourcePopupStore.pendingAssignSaveRef.set(pending);
    const isCurrent = () => {
      if (this.resourcePopupStore.pendingAssignSaveRef() !== pending) return false;
      const active = this.resourcePopupStore.popupContextRef();
      if (this.resourcePopupStore.assignContextRef() === context && active?.ownerId === nextState.ownerId
        && active.subEvent.id === nextState.subEventId && active.groupId === groupId
        && this.userProfileStore.activeUserId().trim() === nextState.assetOwnerUserId) return true;
      this.resourcePopupStore.pendingAssignSaveRef.set(null);
      return false;
    };

    void this.activityResourcesService.replaceSubEventResourceState(nextState, abortController.signal)
      .then(savedState => {
        if (!isCurrent()) return;
        const resolvedState = savedState?.assetOwnerUserId === nextState.assetOwnerUserId
          ? this.resourcePopupStore.applyPersistedPopupState(savedState, 'assignment')
          : null;
        if (!resolvedState) throw new Error('Unable to save asset selection.');
        this.pendingAssignSaveAbortController = null;
        this.syncPopupSubEventMetrics(true, resolvedState);
        this.closeAssignPopup();
      })
      .catch(error => {
        if (!isCurrent()) return;
        this.resourcePopupStore.pendingAssignSaveRef.set(this.isAbortError(error) ? null : {
          ...pending, busy: false, error: 'Unable to save asset selection.'
        });
      })
      .finally(() => {
        if (this.pendingAssignSaveAbortController === abortController) this.pendingAssignSaveAbortController = null;
      });
  }

  private buildNextAssignResourceState(): AppDTOs.ActivitySubEventResourceStateDTO | null {
    const selection = this.basketSelection();
    const context = this.resourcePopupStore.popupContextRef();
    const assetOwnerUserId = this.userProfileStore.activeUserId().trim();
    if (!selection || !context || !assetOwnerUserId || !context.ownerId.trim() || !context.subEvent.id.trim()) return null;

    const subEventId = context.subEvent.id.trim();
    const assetAssignmentIds: AppDTOs.ActivitySubEventAssetAssignmentIdsDTO = {};
    const assetSettingsByType: AppDTOs.ActivitySubEventAssetSettingsByTypeDTO = {};
    const fallbackAssetCardsByType: AppDTOs.ActivitySubEventResourceStateDTO['fallbackAssetCardsByType'] = {};
    AppConstants.ASSET_TYPES.forEach(type => {
      const { ids, settings } = this.resolveAssignments(subEventId, type,
        type === selection.context.type ? selection.ids : undefined);
      assetAssignmentIds[type] = ids;
      assetSettingsByType[type] = settings;
      if (context.origin === 'chat') {
        fallbackAssetCardsByType[type] = this.persistedAssignedFallbackCards(context, type, ids);
      }
    });
    const supplies = assetAssignmentIds[AppConstants.ASSET_TYPE_SUPPLIES]!;
    const supplyContributionEntriesByAssetId: AppDTOs.ActivitySubEventResourceStateDTO['supplyContributionEntriesByAssetId'] = {};
    supplies.forEach(id => {
      if (selection.context.type === AppConstants.ASSET_TYPE_SUPPLIES && !selection.assigned.has(id)) return;
      supplyContributionEntriesByAssetId[id] = this.resourcePopupStore.supplyContributionEntries(subEventId, id)
        .map(entry => ({ ...entry }));
    });
    return {
      ownerId: context.ownerId.trim(), subEventId, assetOwnerUserId, assetAssignmentIds,
      assetSettingsByType, supplyContributionEntriesByAssetId, fallbackAssetCardsByType
    };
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
    const nextSubEvent = ActivityResourceBuilder.withPersistedResourceMetrics(
      context.subEvent, persistedState, type => this.subEventAssetCapacityMetrics(context.subEvent, type)
    );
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
    const totals = { joined: 0, pending: 0, capacityMin: 0, capacityMax: 0 };
    this.resolveAssignments(subEvent.id, type, undefined, (card, settings) => {
      totals.capacityMin += settings.capacityMin;
      totals.capacityMax += settings.capacityMax;
      if (type === AppConstants.ASSET_TYPE_SUPPLIES) {
        totals.joined += this.resourcePopupStore.supplyProvidedCount(subEvent.id, card.id);
      } else {
        totals.joined += ActivityResourceBuilder.subEventOccupancyRequestCount(card, subEvent.id, 'accepted');
        totals.pending += ActivityResourceBuilder.subEventOccupancyRequestCount(card, subEvent.id, 'pending');
      }
    });
    return totals;
  }

  private syncSubEventManualAssetRequests(subEvent: AppDTOs.SubEventDTO, persist = false): void {
    const context = this.resourcePopupStore.popupContextRef();
    const activeUser = this.userProfileStore.activeUserProfile();
    if (!context || !activeUser) {
      return;
    }
    const ownerUserId = persist
      ? this.assetStore.activeOwnerUserIdRef().trim() || this.userProfileStore.getActiveUserId().trim()
      : '';
    const manualRequest = ActivityResourceBuilder.manualAssetRequests(subEvent, context, activeUser, ' ');
    this.assetStore.syncManualAssetRequests(
      subEvent.id,
      type => this.resolveAssignments(subEvent.id, type).settings,
      (card, settings, previous) => {
        const quantity = card.type === AppConstants.ASSET_TYPE_SUPPLIES
          ? this.resourcePopupStore.supplyProvidedCount(subEvent.id, card.id)
            || settings.capacityMax
          : 1;
        return quantity > 0
          ? manualRequest(previous?.id ?? `manual:${subEvent.id}:${card.id}`, previous?.requestedAtIso, quantity)
          : null;
      },
      {
        mutation: persist,
        reloadList: false,
        persist: ownerUserId ? { ownerUserId, service: this.assetsService } : undefined
      }
    );
  }

  private resolveAssignments(
    subEventId: string,
    type: AppConstants.AssetType,
    selectedIds?: readonly string[],
    onResolved?: (card: ResourceAssetDTO, settings: AppDTOs.SubEventAssignedAssetSettingsDTO) => void
  ) {
    const key = this.resourcePopupStore.assetAssignmentKey(subEventId, type);
    const existing = this.resourcePopupStore.assignedAssetSettingsByKey[key] ?? {};
    const settings: Record<string, AppDTOs.SubEventAssignedAssetSettingsDTO> = {};
    const userId = this.userProfileStore.activeUserId().trim();
    const resolve = (id: string, card: ResourceAssetDTO) => {
      settings[id] = AssetCardBuilder.assignedAssetSettings(card, existing[id], userId, existing[id]?.routes ?? card.routes);
      onResolved?.(card, settings[id]);
    };
    if (selectedIds) {
      // The basket contains only owned IDs. Keep edits out of the live settings until save succeeds.
      selectedIds.forEach(id => resolve(id, this.assetStore.findAsset(id, type)!));
      return { ids: [...selectedIds], settings };
    }
    const ids = this.resourcePopupStore.resolveAssignedAssetIds(subEventId, type, this.assetStore, {
      normalizeStore: false, fallbackOrigin: 'chat', onResolved: resolve
    });
    this.resourcePopupStore.assignedAssetSettingsByKey[key] = settings;
    return { ids, settings };
  }

  private persistedAssignedFallbackCards(
    context: NonNullable<ReturnType<SubEventResourcePopupStore['popupContextRef']>>,
    type: AppConstants.AssetType,
    ids: readonly string[]
  ): AppDTOs.AssetDetailDTO[] {
    if (!ids.length || !context.fallbackCardsByType[type]?.length) return [];
    const assignedIds = new Set(ids);
    return context.fallbackCardsByType[type]
      .filter(card => assignedIds.has(card.id) && !this.assetStore.hasAsset(card.id, type))
      .map(card => AssetCardBuilder.resourceDetail(card));
  }

  private abortPendingAssignSaveRequest(): void {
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
    const trackLoading = options.trackLoading === true;
    const trackedToken = trackLoading ? ++this.trackedAssetRefreshToken : 0;
    if (trackLoading) {
      this.trackedAssetRefreshOwnerUserId = normalizedOwnerUserId;
      this.assetStore.setAssetListLoading(true);
    }
    const refreshPromise = (async () => {
      try {
        await this.assetStore.refreshOwnedAssets(normalizedOwnerUserId, this.assetsService, this.userProfileStore.activeUserId);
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

  private readonly visibleOwnedAssets = computed(() =>
    this.orderedOwnedAssetCards(this.currentAssetSmartListType())
  );

  private syncVisibleOwnedAssetListFromStore(): void {
    if (!this.assetStore.popupOpen() || this.assetStore.ticketPopup()) {
      this.assetStore.resetVisibleAssetListSync();
      return;
    }
    const type = this.currentAssetSmartListType();
    const pendingOnly = !this.isBasketMode() && this.assetPendingOnly();
    const basket = this.resourcePopupStore.assignContextRef();
    const mode = basket ? `basket:${basket.subEventId}` : pendingOnly ? 'pending' : 'assets';
    this.applyVisibleOwnedAssetPatch(this.assetStore.syncVisibleAssetList({
      contextKey: `${this.userProfileStore.activeUserId().trim()}:${type}:${mode}`,
      type,
      pendingOnly,
      cards: this.visibleOwnedAssets,
      renderedCount: this.assetSmartList?.visibleItemCount() ?? 0
    }));
  }

  private applyVisibleOwnedAssetPatch(patch: AssetVisibleListPatch | { card: AppDTOs.AssetDTO } | null): void {
    if (!patch || !this.assetSmartList) return;
    if ('card' in patch) {
      this.assetSmartList.patchVisibleItemByKey(patch.card.id, () => AssetDto.clone(patch.card));
      return;
    }
    this.assetSmartList.replaceVisibleItems(AssetDto.cloneList(patch.items), {
      total: patch.total
    });
  }

  private orderedOwnedAssetCards(type: AppConstants.AssetType, pendingOnly = this.assetPendingOnly()): AppDTOs.AssetDTO[] {
    // The row signal reflects draft toggles. Moving a row across an already
    // loaded page boundary would duplicate or skip it on the next page.
    const cards = this.assetStore.orderedCardsByType(type, this.basketAssignments()?.assigned);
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
    if (!this.assetStore.isActiveOwnerUser(userId)) return { items: [], total: 0 };
    const pendingOnly = query.filters?.pendingOnly === true;
    const filtered = type === this.currentAssetSmartListType() && pendingOnly === (!this.isBasketMode() && this.assetPendingOnly())
      ? this.visibleOwnedAssets()
      : this.orderedOwnedAssetCards(type, pendingOnly);
    const page = Math.max(0, Math.trunc(Number(query.page) || 0));
    const pageSize = Math.max(1, Math.trunc(Number(query.pageSize) || 1));
    const start = page * pageSize;
    return {
      items: AssetDto.cloneList(filtered.slice(start, start + pageSize)),
      total: filtered.length
    };
  }
}
