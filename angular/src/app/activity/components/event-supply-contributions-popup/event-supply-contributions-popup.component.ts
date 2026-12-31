import type { KeyedSmartList } from '../../../shared/ui/smart-list-row';
import { RowViewPipe } from '../../../shared/ui/converters/row-view.pipe';
import { secureRandomUuid } from '@fssrepository/myscoutee-base/app/shared/core/common/secure-random';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import {
  clampNumber,
  UiDateUtils,
  PopupComponent,
  SingleRowComponent,
  SmartListComponent,
  type AppMenuItem,
  type AppMenuItemSelectEvent,
  type ListQuery,
  type PopupActionEvent,
  type PopupControl,
  type PopupModel,
  type SingleRowData,
  type SmartListConfig,
  type SmartListLoadPage,
  FormFlowComponent,
  type FormFlowControlModel,
  type FormFlowModel,
  DialogStore
} from '@fssrepository/myscoutee-components';

import type * as AppDTOs from '../../../shared/core/contracts';
import type * as ContractTypes from '../../../shared/core/contracts';
import * as AppConstants from '../../../shared/core/common/workspace-constants';

import {
  computed,
  Component,
  DoCheck,
  OnDestroy,
  ViewChild,
  inject,
  ChangeDetectionStrategy
} from '@angular/core';
import {
  FormsModule
} from '@angular/forms';
import {
  from
} from 'rxjs';

import {
  APP_STATIC_DATA
} from '../../../shared/core/common/app-static-data';
import {
  ActivityUtils
} from '../../../shared/core/base/activity-utils';
import {
  ActivityResourceBuilder,
  ActivityResourcesService,
  WorkspaceUsersService
} from '../../../shared/core';
import {
  AssetStore
} from '../../../shared/ui/context/stores/asset/asset.store';
import {
  SubEventResourcePopupStore
} from '../../../shared/ui/context/stores/event/sub-event-resource-popup.store';

import type {
  ResourceAssetDTO,
  SupplyBringDialogState,
  SupplyContributionPopupState
} from '../../../shared/ui/context/stores/event/sub-event-resource-popup.store';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';

interface SupplyContributionListFilters {
  revision?: number;
  contextKey?: string;
}

interface SupplyContributionScope {
  supply: SupplyContributionPopupState;
  ownerId: string;
  userId: string;
}

@Component({
  selector: 'app-event-supply-contributions-popup',
  standalone: true,
  imports: [
    RowViewPipe,
    FormsModule,
    FormFlowComponent,
    PopupComponent,
    SingleRowComponent,
    SmartListComponent
  ],
  templateUrl: './event-supply-contributions-popup.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./event-supply-contributions-popup.component.scss']
})
export class EventSupplyContributionsPopupComponent implements DoCheck, OnDestroy {
  private readonly i18n = inject(I18nService);

  protected readonly resourcePopupStore = inject(SubEventResourcePopupStore);

  private readonly userProfileStore = inject(WorkspaceUserProfileStore);
  private readonly assetStore = inject(AssetStore);
  private readonly activityResourcesService = inject(ActivityResourcesService);
  private readonly usersService = inject(WorkspaceUsersService);
  private readonly dialogStore = inject(DialogStore);
  private pendingSupplyBringAbortController: AbortController | null = null;
  private lastContextKey = '';

  ngOnDestroy(): void {
    this.abortPendingSupplyBringRequest();
  }

  protected supplyContributionSmartListQuery: Partial<ListQuery<SupplyContributionListFilters>> = {
    filters: {
      revision: 0,
      contextKey: ''
    }
  };

  @ViewChild('supplyContributionSmartList')
  private supplyContributionSmartList?: KeyedSmartList<AppDTOs.SubEventSupplyContributionRowDTO, SupplyContributionListFilters>;

  protected readonly supplyContributionSmartListLoadPage: SmartListLoadPage<
    AppDTOs.SubEventSupplyContributionRowDTO,
    SupplyContributionListFilters
  > = query => from(this.loadSupplyContributionRowsPage(query));

  protected readonly supplyContributionSmartListConfig: SmartListConfig<
    AppDTOs.SubEventSupplyContributionRowDTO,
    SupplyContributionListFilters
  > = {
    pageSize: 12,
    defaultView: 'list',
    headerProgress: {
      enabled: true
    },
    showStickyHeader: false,
    showGroupMarker: () => false,
    emptyLabel: 'event.supplies.empty.title',
    emptyDescription: 'event.supplies.empty.description',
    listLayout: 'card-grid',
    desktopColumns: 1,
    containerClass: {
      'experience-card-list': true,
      'assets-card-list': true,
      'subevent-supply-contribution-list': true
    },
    trackBy: (_index, row) => row.id,
    cacheable: {
      identity: row => row.id,
      equals: (current, next) => current.id === next.id
        && current.userId === next.userId
        && current.quantity === next.quantity
        && current.addedAtIso === next.addedAtIso
    },
    sortable: {
      sortKey: row => [-UiDateUtils.toSortableDate(row.addedAtIso), row.id]
    }
  };

  ngDoCheck(): void {
    const popup = this.resourcePopupStore.popupContextRef();
    const supply = this.resourcePopupStore.supplyPopupRef();
    const contextKey = popup && supply
      ? `${popup.ownerId}:${supply.subEventId}:${supply.assetId}:${supply.assetOwnerUserId}:${this.activityResourcesService.activeAssetOwnerUserId()}`
      : '';
    if (contextKey === this.lastContextKey) {
      return;
    }
    this.lastContextKey = contextKey;
    this.supplyContributionSmartListQuery = {
      filters: {
        revision: Date.now(),
        contextKey
      }
    };
  }

  protected readonly supplyContributionSingleRow = (row: AppDTOs.SubEventSupplyContributionRowDTO): SingleRowData => {
    return {
      id: row.id,
      title: `${row.name}, ${row.age} · ${row.city}`,
      subtitle: this.addedLabel(row.addedAtIso),
      avatarInitials: row.initials,
      avatarAriaLabel: row.name,
      badges: [{
        label: this.quantityLabel(row.quantity),
        ariaLabel: this.quantityLabel(row.quantity),
        tone: 'inverse',
        position: 'top-right'
      }],
      menuActions: this.canDeleteSupplyContribution(row) ? ['delete'] : []
    };
  };

  protected onSupplyContributionMenuSelect(event: AppMenuItemSelectEvent): void {
    if (event.id !== 'delete') return;
    const card = (event.context as { card: SingleRowData } | undefined)?.card;
    if (!card) return;
    const list = this.supplyContributionSmartList;
    const row = list?.visibleItemByKey
      ? list.visibleItemByKey(card.id)
      : list?.findVisibleItem(item => item.id === card.id);
    if (!row || !this.canDeleteSupplyContribution(row)) return;
    this.requestDeleteSupplyContribution(row);
  }

  protected supplyPopupTitle(): string {
    const context = this.resourcePopupStore.supplyPopupRef();
    const popup = this.resourcePopupStore.popupContextRef();
    if (!context || !popup) {
      return APP_STATIC_DATA.assetTypeLabels.Supplies;
    }
    return `${context.title} - ${this.subEventDisplayName(popup.subEvent)}`;
  }

  protected popupSubtitle(): string {
    const context = this.resourcePopupStore.popupContextRef();
    if (!context) {
      return this.i18n.translate('event');
    }
    const subEventName = this.subEventDisplayName(context.subEvent);
    return context.parentTitle ? `${context.parentTitle} - ${subEventName}` : subEventName;
  }

  protected readonly supplyContributionsPopupModel = computed<PopupModel>(() => {
    this.i18n.revision();
    const title = this.supplyPopupTitle();
    const viewOnly = this.resourcePopupStore.popupContextRef()?.viewOnly === true;
    return {
      title,
      subtitle: this.popupSubtitle(),
      translateTitle: false,
      translateSubtitle: false,
      ariaLabel: title,
      closeAriaLabel: 'close',
      size: 'wide',
      height: 'full',
      headerTone: 'accent',
      bodyLayout: 'fill',
      backdropTone: 'dim',
      headerActions: viewOnly ? [] : [{
        id: 'add-supply-quantity',
        icon: 'add',
        ariaLabel: 'event.supplies.add.aria',
        palette: 'blue'
      }],
      onClose: () => this.closeSupplyContributionsPopup(),
      onAction: event => this.onSupplyContributionsPopupAction(event)
    };
  });

  protected readonly supplyRequirementLabel = computed<string>(() => {
    const supply = this.resourcePopupStore.supplyPopupRef();
    const required = Math.max(0, Math.trunc(Number(supply?.capacityMin) || 0));
    const remaining = Math.max(
      0,
      Math.trunc(Number(supply?.capacityTotal) || 0) - Math.trunc(Number(supply?.accepted) || 0)
    );
    return `Required ${required} · Remaining ${remaining}`;
  });

  protected readonly supplyContributionsPopupZIndex: number = 3200;

  protected readonly bringItemsPopupModel = computed<PopupModel | null>(() => {
    const dialog = this.resourcePopupStore.bringDialogRef();
    if (!dialog) {
      return null;
    }
    return {
      title: 'event.supplies.editor.title',
      subtitle: dialog.title,
      translateSubtitle: false,
      ariaLabel: 'event.supplies.editor.title',
      closeAriaLabel: 'event.supplies.editor.close.aria',
      size: 'small',
      height: 'auto',
      headerTone: 'accent',
      backdropTone: 'dim',
      headerControls: this.bringItemsPopupHeaderControls(dialog),
      onClose: () => this.cancelBringDialog(),
      onMenuSelect: event => this.onBringItemsMenuSelect(event.itemSelect)
    };
  });

  private bringItemsPopupHeaderControls(dialog: SupplyBringDialogState): readonly PopupControl[] {
    return [{
      kind: 'menu',
      id: 'bring-items-save',
      menuKind: 'inline',
      items: this.bringItemsSaveMenuItems(dialog),
      closeOnSelect: false
    }];
  }

  private bringItemsSaveMenuItems(
    dialog: SupplyBringDialogState
  ): readonly AppMenuItem<'save-supply-quantity'>[] {
    const canSave = this.canSubmitBringDialog();
    return [{
      id: 'save-supply-quantity',
      icon: 'done',
      kind: 'action',
      palette: 'green',
      disabled: !canSave || dialog.busy,
      ariaLabel: 'event.supplies.save.action',
      progress: dialog.busy
        ? {
            state: 'loading',
            shape: 'circle'
          }
        : dialog.error
          ? {
              state: 'error',
              shape: 'circle'
            }
          : null
    }];
  }

  private onBringItemsMenuSelect(event: AppMenuItemSelectEvent<string>): void {
    if (event.item.id === 'save-supply-quantity') {
      this.confirmBringDialog(event.sourceEvent);
    }
  }

  protected readonly bringItemsPopupZIndex: number = 3300;

  protected readonly bringItemsFlowModel = computed<FormFlowModel | null>(() => {
    const dialog = this.resourcePopupStore.bringDialogRef();
    if (!dialog) {
      return null;
    }
    const controls: FormFlowControlModel[] = [{
      id: 'quantity',
      bind: 'quantity',
      kind: 'number',
      layout: 'wide',
      label: 'pricing.asset.items',
      description: `Range: ${dialog.min} - ${dialog.max}`,
      required: true,
      min: dialog.min,
      max: dialog.max,
      step: 1,
      disabled: dialog.busy
    }];
    const errorMessage = this.bringErrorMessage();
    if (errorMessage) {
      controls.push({
        id: 'save-error',
        kind: 'static',
        layout: 'wide',
        label: 'event.supplies.save.error',
        summary: {
          hidden: true,
          value: () => errorMessage
        }
      });
    }
    return {
      title: 'event.supplies.editor.title',
      layout: 'grouped',
      tone: errorMessage ? 'orange' : 'blue',
      header: false,
      summary: { enabled: false },
      completion: { controls: 'none' },
      save: null,
      steps: [{
        id: 'quantity',
        title: '',
        chrome: 'none',
        controls
      }]
    };
  });

  protected onBringItemsFlowValueChange(value: unknown): void {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      return;
    }
    this.onBringQuantityChange((value as Record<string, unknown>)['quantity'] as number | string);
  }

  private onSupplyContributionsPopupAction(event: PopupActionEvent): void {
    if (event.action.id === 'add-supply-quantity') {
      this.openBringDialog(event.sourceEvent);
    }
  }

  protected async loadSupplyContributionRowsPage(
    query: ListQuery<SupplyContributionListFilters>
  ): Promise<{ items: AppDTOs.SubEventSupplyContributionRowDTO[]; total: number }> {
    const popup = this.resourcePopupStore.popupContextRef();
    const supply = this.resourcePopupStore.supplyPopupRef();
    if (!popup || !supply) {
      return {
        items: [],
        total: 0
      };
    }
    const page = Math.max(0, Math.trunc(Number(query.page) || 0));
    const pageSize = Math.max(1, Math.trunc(Number(query.pageSize) || 1));
    const result = await this.activityResourcesService.querySupplyContributionPage(
      popup.ownerId,
      supply.subEventId,
      supply.assetId,
      page,
      pageSize,
      supply.assetOwnerUserId
    );
    await this.usersService.warmCachedUsers(result.items
      .filter(entry => !entry.name?.trim())
      .map(entry => entry.userId));
    return {
      items: this.buildSupplyContributionRows(result.items),
      total: result.total
    };
  }

  protected closeSupplyContributionsPopup(): void {
    this.abortPendingSupplyBringRequest();
    this.resourcePopupStore.supplyPopupRef.set(null);
    this.resourcePopupStore.bringDialogRef.set(null);
  }

  protected openBringDialog(event?: Event): void {
    event?.stopPropagation();
    const context = this.resourcePopupStore.supplyPopupRef();
    if (!context || this.resourcePopupStore.popupContextRef()?.viewOnly) {
      return;
    }
    const max = Math.max(0, context.capacityTotal - context.accepted);
    this.resourcePopupStore.bringDialogRef.set({
      subEventId: context.subEventId,
      cardId: context.assetId,
      title: context.title,
      quantity: 1,
      min: 0,
      max,
      busy: false,
      error: null
    });
  }

  protected cancelBringDialog(): void {
    this.abortPendingSupplyBringRequest();
    this.resourcePopupStore.bringDialogRef.set(null);
  }

  protected canSubmitBringDialog(): boolean {
    const dialog = this.resourcePopupStore.bringDialogRef();
    return !!dialog && !dialog.busy && dialog.quantity >= dialog.min && dialog.quantity <= dialog.max;
  }

  protected onBringQuantityChange(value: number | string): void {
    const dialog = this.resourcePopupStore.bringDialogRef();
    if (!dialog || dialog.busy) {
      return;
    }
    const parsed = Number(value);
    const quantity = clampNumber(
      Number.isFinite(parsed) ? Math.trunc(parsed) : dialog.quantity,
      dialog.min,
      dialog.max
    );
    if (quantity === dialog.quantity && !dialog.error) {
      return;
    }
    this.resourcePopupStore.bringDialogRef.set({
      ...dialog,
      quantity,
      error: null
    });
  }

  protected confirmBringDialog(event?: Event): void {
    event?.stopPropagation();
    const dialog = this.resourcePopupStore.bringDialogRef();
    if (
      !dialog
      || dialog.busy
      || this.resourcePopupStore.popupContextRef()?.viewOnly
      || !this.canSubmitBringDialog()
    ) {
      return;
    }
    if (dialog.quantity <= 0) {
      this.resourcePopupStore.bringDialogRef.set(null);
      return;
    }

    const scope = this.contributionScope();
    if (!scope || scope.supply.assetId !== dialog.cardId || scope.supply.subEventId !== dialog.subEventId) return;
    const nextState = this.buildPopupResourceState(scope);

    const nextEntry: AppDTOs.SubEventSupplyContributionEntryDTO = {
      id: `subevent-supply-row-${Date.now()}-${secureRandomUuid()}`,
      userId: scope.userId,
      quantity: dialog.quantity,
      addedAtIso: UiDateUtils.toIsoDateTime(new Date())
    };
    const entries = nextState.supplyContributionEntriesByAssetId;
    (entries[dialog.cardId] ??= []).unshift(nextEntry);

    this.abortPendingSupplyBringRequest();
    const abortController = new AbortController();
    this.pendingSupplyBringAbortController = abortController;
    this.resourcePopupStore.bringDialogRef.set({
      ...dialog,
      busy: true,
      error: null
    });

    void this.activityResourcesService.replaceSubEventResourceState(nextState, abortController.signal)
      .then(savedState => {
        if (abortController.signal.aborted || !this.isCurrentScope(scope)) return;
        this.applyContribution(scope, savedState, nextEntry.id, 'add');
        this.resourcePopupStore.bringDialogRef.set(null);
      })
      .catch(() => {
        const currentDialog = this.resourcePopupStore.bringDialogRef();
        if (abortController.signal.aborted || !currentDialog || !this.isCurrentScope(scope)) return;
        this.resourcePopupStore.bringDialogRef.set({
          ...currentDialog,
          busy: false,
          error: 'Unable to save quantity row.'
        });
      })
      .finally(() => {
        if (this.pendingSupplyBringAbortController === abortController) this.pendingSupplyBringAbortController = null;
      });
  }

  protected bringErrorMessage(): string {
    return this.resourcePopupStore.bringDialogRef()?.error?.trim() ?? '';
  }

  protected canDeleteSupplyContribution(row: AppDTOs.SubEventSupplyContributionRowDTO): boolean {
    return this.contributionScope()?.userId === row.userId;
  }

  protected requestDeleteSupplyContribution(row: AppDTOs.SubEventSupplyContributionRowDTO, event?: Event): void {
    event?.stopPropagation();
    const scope = this.contributionScope();
    if (!scope || scope.userId !== row.userId) return;
    this.dialogStore.open({
      title: 'confirmation.delete.supply',
      message: `Delete "${row.name} · ${row.quantity}" from supplies?`,
      cancelLabel: 'cancel',
      confirmLabel: 'delete',
      busyConfirmLabel: 'payment.cards.delete.busy',
      confirmTone: 'danger',
      failureMessage: 'event.supplies.delete.error',
      onConfirm: () => this.removeSupplyContribution(scope, row.id)
    });
  }

  private async removeSupplyContribution(scope: SupplyContributionScope, entryId: string): Promise<void> {
    if (!this.isCurrentScope(scope)) return;
    const nextState = this.buildPopupResourceState(scope);
    const assetId = scope.supply.assetId;
    const currentEntries = nextState.supplyContributionEntriesByAssetId[assetId] ?? [];
    const nextEntries = currentEntries.filter(entry => entry.id !== entryId || entry.userId !== scope.userId);
    if (nextEntries.length === currentEntries.length) {
      throw new Error('This quantity row is no longer available.');
    }
    nextState.supplyContributionEntriesByAssetId[assetId] = nextEntries;

    const savedState = await this.activityResourcesService.replaceSubEventResourceState(nextState);
    if (!this.isCurrentScope(scope)) return;
    this.applyContribution(scope, savedState, entryId, 'delete');
  }

  protected addedLabel(addedAtIso: string): string {
    const parsed = new Date(addedAtIso);
    const value = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
    return value.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
  }

  protected quantityLabel(quantity: number): string {
    const normalized = clampNumber(Math.trunc(quantity), 0, Number.MAX_SAFE_INTEGER);
    return normalized === 1 ? '1 item' : `${normalized} items`;
  }

  private buildSupplyContributionRows(
    entries: readonly AppDTOs.SubEventSupplyContributionEntryDTO[]
  ): AppDTOs.SubEventSupplyContributionRowDTO[] {
    const active = this.userProfileStore.activeUserProfile();
    return entries
      .map(entry => {
        const user = active?.id === entry.userId ? active : this.usersService.peekCachedUserById(entry.userId);
        const name = entry.name?.trim() || user?.name || 'Unknown member';
        const gender = entry.gender && AppConstants.USER_GENDERS.includes(entry.gender)
          ? entry.gender
          : user?.gender ?? 'woman';
        return {
          id: entry.id,
          userId: entry.userId,
          name,
          initials: entry.initials?.trim() || user?.initials || ActivityUtils.initialsFromText(name),
          gender,
          age: Math.max(0, Math.trunc(Number(entry.age ?? user?.age) || 0)),
          city: entry.city?.trim() || user?.city || '',
          addedAtIso: entry.addedAtIso,
          quantity: clampNumber(Math.trunc(entry.quantity), 0, Number.MAX_SAFE_INTEGER)
        };
      })
      .sort((a, b) => UiDateUtils.toSortableDate(b.addedAtIso) - UiDateUtils.toSortableDate(a.addedAtIso));
  }

  private insertVisibleSupplyContribution(entry: AppDTOs.SubEventSupplyContributionEntryDTO): void {
    const smartList = this.supplyContributionSmartList;
    const row = this.buildSupplyContributionRows([entry])[0];
    if (!smartList || !row) {
      return;
    }
    smartList.reinsertVisibleItem(row, {
      totalDelta: 1,
      loadedRange: 'before-or-within'
    });
  }

  private contributionScope(): SupplyContributionScope | null {
    const popup = this.resourcePopupStore.popupContextRef();
    const supply = this.resourcePopupStore.supplyPopupRef();
    const userId = this.activityResourcesService.activeAssetOwnerUserId();
    if (!popup || popup.viewOnly || !supply || !userId || !popup.ownerId.trim()
      || !supply.subEventId || supply.subEventId !== popup.subEvent.id) return null;
    return { supply, ownerId: popup.ownerId.trim(), userId };
  }

  private isCurrentScope(scope: SupplyContributionScope): boolean {
    const current = this.contributionScope();
    return current?.supply === scope.supply && current.ownerId === scope.ownerId && current.userId === scope.userId;
  }

  private buildPopupResourceState(scope: SupplyContributionScope): AppDTOs.ActivitySubEventResourceStateDTO {
    const ref = { ownerId: scope.ownerId, subEventId: scope.supply.subEventId, assetOwnerUserId: scope.userId };
    return ActivityResourceBuilder.cloneState(this.resourcePopupStore.visibleResourceState(ref))
      ?? ActivityResourceBuilder.createEmptyState(ref);
  }

  private applyContribution(
    scope: SupplyContributionScope,
    saved: AppDTOs.ActivitySubEventResourceStateDTO | null,
    entryId: string,
    operation: 'add' | 'delete'
  ): void {
    const state = ActivityResourceBuilder.normalizeState(saved);
    const { supply, ownerId, userId } = scope;
    if (!state || state.ownerId !== ownerId || state.subEventId !== supply.subEventId
      || state.assetOwnerUserId !== userId) {
      throw new Error('Supply update was not persisted.');
    }

    const entries = state.supplyContributionEntriesByAssetId[supply.assetId] ?? [];
    let persisted: AppDTOs.SubEventSupplyContributionEntryDTO | undefined;
    entries.forEach(entry => {
      if (entry.id === entryId) persisted = entry;
    });
    if (operation === 'add' ? persisted?.userId !== userId : !!persisted) {
      throw new Error('Supply update was not persisted.');
    }

    this.resourcePopupStore.upsertVisibleResourceState(state);
    this.resourcePopupStore.setSupplyContributionEntries(supply.subEventId, supply.assetId, entries);
    if (persisted) this.insertVisibleSupplyContribution(persisted);
    else this.supplyContributionSmartList?.removeVisibleItemByIdentity(entryId, { totalDelta: -1 });
    this.syncPopupSubEventMetrics(state, supply);
  }

  private syncPopupSubEventMetrics(
    persistedState: AppDTOs.ActivitySubEventResourceStateDTO,
    supply: SupplyContributionPopupState
  ): void {
    const context = this.resourcePopupStore.popupContextRef()!;
    const fallbackCardsByType = this.mergePersistedFallbackCards(
      context.fallbackCardsByType, persistedState.fallbackAssetCardsByType, context.subEvent.id
    );
    // Missing server metrics must use the newly returned fallback cards.
    if (AppConstants.ASSET_TYPES.some(type => !persistedState.resourceMetricsByType?.[type])) {
      this.resourcePopupStore.popupContextRef.set({ ...context, fallbackCardsByType });
    }
    const nextSubEvent = ActivityResourceBuilder.withPersistedResourceMetrics(
      context.subEvent, persistedState,
      type => this.subEventAssetCapacityMetrics(context.subEvent, type, context.ownerId)
    );
    const persistedSupplies = persistedState.resourceMetricsByType?.[AppConstants.ASSET_TYPE_SUPPLIES];
    this.resourcePopupStore.supplyPopupRef.set({
      ...supply,
      accepted: persistedSupplies?.accepted ?? this.resourcePopupStore.visibleSupplyCount(
        context.ownerId, supply.subEventId, supply.assetId
      ),
      capacityMin: persistedSupplies?.capacityMin ?? supply.capacityMin,
      capacityTotal: persistedSupplies?.capacityMax ?? supply.capacityTotal
    });
    const metricsChanged = ActivityResourceBuilder.capacityMetricsChanged(context.subEvent, nextSubEvent);
    const nextContext = { ...context, subEvent: nextSubEvent, fallbackCardsByType };
    this.resourcePopupStore.popupContextRef.set(nextContext);
    if (metricsChanged) {
      this.resourcePopupStore.publishSubEventResourceMetrics(nextContext);
    }
  }

  private subEventAssetCapacityMetrics(
    subEvent: ContractTypes.SubEventDTO,
    type: AppConstants.AssetType,
    ownerId: string
  ): { joined: number; capacityMin: number; capacityMax: number; pending: number } {
    const key = this.resourcePopupStore.assetAssignmentKey(subEvent.id, type);
    const previous = this.resourcePopupStore.assignedAssetSettingsByKey[key];
    const settings: Record<string, AppDTOs.SubEventAssignedAssetSettingsDTO> = {};
    const totals = { joined: 0, pending: 0, capacityMin: 0, capacityMax: 0 };
    this.resourcePopupStore.resolveAssignedAssetIds(subEvent.id, type, this.assetStore, {
      onResolved: (id, card) => {
        const prior = previous?.[id];
        const current = settings[id] = {
          capacityMin: Math.max(0, Math.trunc(Number(prior?.capacityMin) || 0)),
          capacityMax: Math.max(0, Math.trunc(Number(prior?.capacityMax ?? card.capacityTotal) || 0)),
          quantity: Math.max(1, Math.trunc(Number(prior?.quantity) || 1)),
          addedByUserId: `${prior?.addedByUserId ?? ''}`.trim() || this.activityResourcesService.activeAssetOwnerUserId(),
          routeEnabled: prior?.routeEnabled ?? false,
          routes: Array.isArray(prior?.routes) ? [...prior.routes] : []
        };
        totals.capacityMin += current.capacityMin;
        totals.capacityMax += current.capacityMax;
        if (type === AppConstants.ASSET_TYPE_SUPPLIES) {
          totals.joined += this.resourcePopupStore.visibleSupplyCount(ownerId, subEvent.id, id);
        } else {
          totals.joined += ActivityResourceBuilder.subEventOccupancyRequestCount(card, subEvent.id, 'accepted');
          totals.pending += ActivityResourceBuilder.subEventOccupancyRequestCount(card, subEvent.id, 'pending');
        }
      }
    });
    this.resourcePopupStore.assignedAssetSettingsByKey[key] = settings;
    return totals;
  }

  private mergePersistedFallbackCards(
    current: Partial<Record<AppConstants.AssetType, ResourceAssetDTO[]>> | undefined,
    persisted: Partial<Record<AppConstants.AssetType, ResourceAssetDTO[]>> | undefined,
    subEventId: string
  ): Partial<Record<AppConstants.AssetType, ResourceAssetDTO[]>> {
    const next: Partial<Record<AppConstants.AssetType, ResourceAssetDTO[]>> = {};
    AppConstants.ASSET_TYPES.forEach(type => {
      const ids = this.resourcePopupStore.assignedAssetIdsByKey[this.resourcePopupStore.assetAssignmentKey(subEventId, type)];
      if (!ids?.length) return;
      const assigned = new Set(ids);
      const cards = new Map<string, ResourceAssetDTO>();
      const include = (card: ResourceAssetDTO) => {
        if (assigned.has(card.id)) cards.set(card.id, card);
      };
      // The persisted response was cloned by normalizeState. Unchanged
      // cards retain their snapshot identity across contribution updates.
      current?.[type]?.forEach(include);
      persisted?.[type]?.forEach(include);
      if (cards.size) next[type] = [...cards.values()];
    });
    return next;
  }

  private abortPendingSupplyBringRequest(): void {
    const controller = this.pendingSupplyBringAbortController;
    this.pendingSupplyBringAbortController = null;
    controller?.abort();
  }

  private subEventDisplayName(subEvent: ContractTypes.SubEventDTO): string {
    const name = `${subEvent.name ?? ''}`.trim();
    return name || 'Sub Event';
  }
}
