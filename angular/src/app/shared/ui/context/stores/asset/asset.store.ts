import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import { ErrorHandler, Injectable, computed, inject, signal } from '@angular/core';

import { AssetDto } from '../../../../core/contracts';
import { ActivityResourceBuilder, AssetCardBuilder, PricingBuilder } from '../../../../core/base/builders';
import { GroupWorkspaceContextService } from '../../../../core/base/services/groups/group-workspace-context.service';
import * as AppConstants from '../../../../core/common/workspace-constants';
import type * as AppDTOs from '../../../../core/contracts';
import type { AssetsService } from '../../../../core/base/services/assets/assets.service';
import { type AppMenuItem, type DateInputModel, type DateInputRangeValue } from '@fssrepository/myscoutee-components';

import type {
  PricingEditorRuntimePreview
} from '../../../components/core/form/inputs/pricing-editor';
import type { SavedPaymentMethodDto } from '../../../../core/contracts/payments/payment-method.interface';
import type { EventPaymentStatusTone } from '../event/event-editor-popup.store';

type AssetWriteOptions = { reloadList?: boolean; mutation?: boolean };

interface AssetCardChange {
  position: number;
  previous: AppDTOs.AssetDTO;
  card: AppDTOs.AssetDTO;
}

interface AssetPositions {
  byId: Map<string, number[]>;
  byType: Map<AppConstants.AssetType, Map<string, number[]>>;
  manual: Set<number>;
}

export interface AssetVisibleListState {
  items: readonly AppDTOs.AssetDTO[];
  total: number;
  initialLoading: boolean;
}

export interface AssetVisibleListPatch {
  items: AppDTOs.AssetDTO[];
  total: number;
}

export interface AssetDeletedEvent {
  cardId: string;
  revision: number;
}

export type AssetFormState = Omit<AppDTOs.AssetDetailDTO, 'id' | 'requests'>;

export interface AssetEditorRuntimeRouteState {
  routeEnabled: boolean;
  routes: string[];
  editable: boolean;
  title?: string;
  subtitle?: string;
  openLabel?: string;
  emptyLabel?: string;
  readOnlyEmptyLabel?: string;
  popupTitle?: string;
  popupSubtitle?: string;
  parentZIndex?: number | null;
}

export interface AssetEditorRuntimeAssignmentState {
  quantity: number;
  quantityMax: number;
  quantityLabel?: string;
  quantityDescription?: string;
  quantityReadOnly?: boolean;
  editable: boolean;
  onChange?: (quantity: number) => void;
  onSave?: (state: { quantity: number; routeEnabled: boolean; routes: readonly string[] }) =>
    void
    | { quantity: number; routeEnabled: boolean; routes: readonly string[] }
    | Promise<void | { quantity: number; routeEnabled: boolean; routes: readonly string[] }>;
}

export type AssetEditorCheckoutMode = 'borrow' | 'join' | 'takeover' | 'payment-summary';
export type AssetEditorCheckoutPhase = 'review' | 'payment' | 'summary';

export interface AssetEditorCheckoutState {
  sourceId: string;
  mode: AssetEditorCheckoutMode;
  phase: AssetEditorCheckoutPhase;
  title: string;
  subtitle?: string | null;
  dateRange: DateInputRangeValue;
  dateRangeModel: DateInputModel;
  availableQuantity: number;
  pricingPreview: PricingEditorRuntimePreview;
  cancellationPolicy?: AppDTOs.PricingCancellationPolicy | null;
  refundPreview?: import('../../../../core/contracts/payments/payment-method.interface').PaymentRefundPreviewDto | null;
  refundPolicyUnavailable?: boolean;
  acceptedPolicyIds: string[];
  footerItems: readonly AppMenuItem<string>[];
  pendingFooterItemId?: string | null;
  pendingFooterLabel?: string | null;
  busy: boolean;
  error: string | null;
  paymentProvider?: string | null;
  paymentProviderLabel?: string | null;
  paymentStatusLabel?: string | null;
  paymentStatusTone?: EventPaymentStatusTone | null;
  paymentNote?: string | null;
  paymentMethod?: SavedPaymentMethodDto | null;
  onDateRangeChange?: (value: DateInputRangeValue) => void;
  onPolicyToggle?: (policyId: string) => void;
  onPaymentMethodChange?: (paymentMethod: SavedPaymentMethodDto) => void;
  onFooterItemSelect?: (itemId: string, event: Event) => void;
  onClose?: () => void;
}

@Injectable({
  providedIn: 'root'
})
export class AssetStore {
  private readonly i18n = inject(I18nService);
  private readonly actionErrors = inject(ErrorHandler);
  readonly deleteDialogText = computed(() => {
    this.i18n.revision();
    const id = this.pendingAssetDeleteCardIdRef();
    const card = id ? this.findAsset(id) : null;
    const message = this.pendingAssetDeleteLabelRef() || (id ? card ? `Delete ${card.title}?` : 'Delete this item?' : '');
    return { title: this.i18n.translate('confirmation.delete.asset'), message: this.i18n.translate(message),
      confirmLabel: this.i18n.translate('delete'), busyConfirmLabel: this.i18n.translate('delete.busy'),
      cancelLabel: this.i18n.translate('cancel'), closeLabel: this.i18n.translate('close'),
      errorMessage: this.i18n.translate(this.pendingAssetDeleteErrorRef()) };
  });
  private readonly workspace = inject(GroupWorkspaceContextService);
  private readonly assetCardsRef = signal<AppDTOs.AssetDTO[]>([]);
  private assetMutationVersion = 0;
  private catalogLoad?: { owner: string; version: number; result: Promise<boolean> };
  private visibleListContextKey = '';
  private visibleListSource?: readonly AppDTOs.AssetDTO[];
  private visibleUpdate?: AppDTOs.AssetDTO;
  private visibleListCardCount = 0;
  private visibleListReady = false;
  private visibleListRenderedCount = 0;

  readonly assetFilterRef = signal<AppConstants.AssetFilterType>(AppConstants.ASSET_TYPE_TRANSPORT);
  readonly activePopupFilterRef = signal<AppConstants.AssetFilterType | null>(null);
  readonly activeOwnerUserIdRef = signal('');
  readonly showAssetFormRef = signal(false);
  readonly editingAssetIdRef = signal<string | null>(null);
  readonly assetFormReadOnlyRef = signal(false);
  readonly assetFormParentZIndexRef = signal<number | null>(null);
  readonly assetFormRuntimeRouteRef = signal<AssetEditorRuntimeRouteState | null>(null);
  readonly assetFormSavedRuntimeRouteRef = signal<AssetEditorRuntimeRouteState | null>(null);
  readonly assetFormRuntimeAssignmentRef = signal<AssetEditorRuntimeAssignmentState | null>(null);
  readonly assetFormSavedRuntimeAssignmentRef = signal<AssetEditorRuntimeAssignmentState | null>(null);
  readonly assetFormCheckoutRef = signal<AssetEditorCheckoutState | null>(null);
  readonly assetFormCheckoutPendingRef = signal(false);
  readonly assetFormLoadingRef = signal(false);
  readonly assetFormSavePendingRef = signal(false);
  readonly pendingAssetDeleteCardIdRef = signal<string | null>(null);
  readonly assetDeletePendingRef = signal(false);
  readonly pendingAssetDeleteLabelRef = signal('');
  readonly pendingAssetDeleteErrorRef = signal('');
  readonly assetFormRef = signal<AssetFormState>({
    type: AppConstants.ASSET_TYPE_TRANSPORT,
    title: '',
    subtitle: '',
    city: '',
    capacityTotal: 4,
    quantity: 1,
    details: '',
    imageUrl: '',
    sourceLink: '',
    policiesEnabled: false
  });
  readonly assetFormVisibilityRef = signal<AppConstants.EventVisibility>('Public');
  readonly assetFormDraftIdRef = signal('');
  readonly assetFormLoadGenerationRef = signal(0);
  readonly assetListRevisionRef = signal(0);
  readonly assetListReloadRevisionRef = signal(0);
  readonly assetListLoadingRef = signal(false);
  readonly uiRevisionRef = signal(0);
  readonly deletedAssetEventRef = signal<AssetDeletedEvent | null>(null);

  readonly assetCards = this.assetCardsRef.asReadonly();
  private positions?: AssetPositions;

  private assetIndex(): AssetPositions {
    if (this.positions) return this.positions;
    const index: AssetPositions = { byId: new Map(), byType: new Map(), manual: new Set() };
    this.assetCards().forEach((card, position) => {
      const typed = index.byType.get(card.type) ?? new Map<string, number[]>();
      index.byType.set(card.type, typed);
      [index.byId, typed].forEach(map => {
        const positions = map.get(card.id) ?? [];
        positions.push(position);
        map.set(card.id, positions);
      });
      if (card.requests.some(request => request.requestKind === 'manual')) index.manual.add(position);
    });
    this.positions = index;
    return index;
  }

  readonly assetCount = computed(() => this.assetCardsRef().length);
  readonly assetFilter = this.assetFilterRef.asReadonly();
  readonly activePopupFilter = this.activePopupFilterRef.asReadonly();
  readonly activeOwnerUserId = this.activeOwnerUserIdRef.asReadonly();
  readonly showAssetForm = this.showAssetFormRef.asReadonly();
  readonly editingAssetId = this.editingAssetIdRef.asReadonly();
  readonly assetFormReadOnly = this.assetFormReadOnlyRef.asReadonly();
  readonly assetFormParentZIndex = this.assetFormParentZIndexRef.asReadonly();
  readonly assetFormRuntimeRoute = this.assetFormRuntimeRouteRef.asReadonly();
  readonly assetFormSavedRuntimeRoute = this.assetFormSavedRuntimeRouteRef.asReadonly();
  readonly assetFormRuntimeAssignment = this.assetFormRuntimeAssignmentRef.asReadonly();
  readonly assetFormSavedRuntimeAssignment = this.assetFormSavedRuntimeAssignmentRef.asReadonly();
  readonly assetFormCheckout = this.assetFormCheckoutRef.asReadonly();
  readonly assetFormCheckoutPending = this.assetFormCheckoutPendingRef.asReadonly();
  readonly assetFormLoading = this.assetFormLoadingRef.asReadonly();
  readonly assetFormSavePending = this.assetFormSavePendingRef.asReadonly();
  readonly pendingAssetDeleteCardId = this.pendingAssetDeleteCardIdRef.asReadonly();
  readonly assetDeletePending = this.assetDeletePendingRef.asReadonly();
  readonly pendingAssetDeleteLabel = this.pendingAssetDeleteLabelRef.asReadonly();
  readonly pendingAssetDeleteError = this.pendingAssetDeleteErrorRef.asReadonly();
  readonly assetForm = this.assetFormRef.asReadonly();
  readonly assetFormVisibility = this.assetFormVisibilityRef.asReadonly();
  readonly assetFormDraftId = this.assetFormDraftIdRef.asReadonly();
  readonly assetFormLoadGeneration = this.assetFormLoadGenerationRef.asReadonly();
  readonly assetListRevision = this.assetListRevisionRef.asReadonly();
  readonly assetListReloadRevision = this.assetListReloadRevisionRef.asReadonly();
  readonly assetListLoading = this.assetListLoadingRef.asReadonly();
  readonly uiRevision = this.uiRevisionRef.asReadonly();
  readonly deletedAssetEvent = this.deletedAssetEventRef.asReadonly();
  readonly popupOpen = computed(() => this.activePopupFilterRef() !== null);
  readonly ticketPopup = computed(() => this.popupOpen() && this.assetFilterRef() === AppConstants.ASSET_FILTER_TICKET);

  setAssetCards(cards: readonly AppDTOs.AssetDTO[]): void {
    this.positions = undefined;
    this.visibleUpdate = undefined;
    this.assetCardsRef.set(AssetDto.cloneList(cards));
  }

  applyAssetCards(
    cards: readonly (AppDTOs.AssetDTO | AppDTOs.AssetDetailDTO)[],
    options: AssetWriteOptions = {}
  ): boolean {
    const nextCards = AssetDto.cloneList(cards);
    if (AssetDto.listEquals(this.assetCardsRef(), nextCards)) {
      return false;
    }
    return this.publishCards(nextCards, options);
  }

  private publishCards(nextCards: AppDTOs.AssetDTO[], options: AssetWriteOptions): true {
    this.positions = undefined;
    this.visibleUpdate = undefined;
    if (options.mutation === true) {
      this.markAssetMutation();
    }
    this.assetCardsRef.set(nextCards);
    this.bumpAssetListRevision(options.reloadList !== false);
    return true;
  }

  replaceAssetCard(
    card: AppDTOs.AssetDTO | AppDTOs.AssetDetailDTO,
    options: AssetWriteOptions = {}
  ): boolean {
    const normalizedCard = AssetDto.clone(card);
    const positions = this.assetIndex().byId.get(normalizedCard.id);
    if (!positions) return this.publishCards([normalizedCard, ...this.assetCards()], options);
    return this.patchCards(positions, () => normalizedCard, options).length > 0;
  }

  removeAssetCard(cardId: string, options: AssetWriteOptions = {}): boolean {
    const id = cardId.trim();
    const positions = id && this.assetIndex().byId.get(id);
    if (!positions) return false;
    const next = this.assetCards().slice();
    positions.slice().reverse().forEach(position => next.splice(position, 1));
    return this.publishCards(next, options);
  }

  retireScopedAssetRequests(assetId: string, ownerId: string, subEventId: string): void {
    const positions = this.assetIndex().byId.get(assetId.trim());
    if (!positions) return;
    this.patchCards(positions, card => {
      const requests = card.requests.filter(request =>
        !ActivityResourceBuilder.isSubEventScopedAssetRequest(request, subEventId, ownerId));
      return requests.length === card.requests.length ? null : { ...card, requests };
    }, { mutation: true, reloadList: false });
  }

  syncManualAssetRequests(
    subEventId: string,
    settingsFor: (type: AppConstants.AssetType) => Record<string, AppDTOs.SubEventAssignedAssetSettingsDTO>,
    build: (
      card: AppDTOs.AssetDTO,
      settings: AppDTOs.SubEventAssignedAssetSettingsDTO,
      previous: AppDTOs.AssetMemberRequestDTO | null
    ) => AppDTOs.AssetMemberRequestDTO | null,
    options: AssetWriteOptions & {
      persist?: { ownerUserId: string; service: Pick<AssetsService, 'saveOwnedAssetRequests' | 'saveOwnedAssetRequestBatch'> }
    }
  ): AppDTOs.AssetDTO[] {
    const index = this.assetIndex();
    // Include previous reservations so removing the last assignment also clears its request.
    const candidates = new Set(index.manual);
    const assigned = new Map<number, AppDTOs.SubEventAssignedAssetSettingsDTO>();
    index.byType.forEach((positions, type) => {
      const settings = settingsFor(type);
      Object.keys(settings).forEach(id => positions.get(id)?.forEach(position => {
        candidates.add(position);
        assigned.set(position, settings[id]);
      }));
    });
    const matches = (request: AppDTOs.AssetMemberRequestDTO) =>
      ActivityResourceBuilder.isSubEventManualAssignmentRequest(request, subEventId);
    const changes: AssetCardChange[] = [];
    const dirty = this.patchCards(candidates, (card, position) => {
      const settings = assigned.get(position);
      const previous = card.requests.filter(matches);
      const request = settings ? build(card, settings, previous[0] ?? null) : null;
      if (!request && !previous.length) return null;
      if (request && previous.length === 1 && previous[0] === card.requests[0]
          && ActivityResourceBuilder.assetRequestSyncSignature(request)
            === ActivityResourceBuilder.assetRequestSyncSignature(previous[0])) return null;
      const requests = card.requests.filter(item => !matches(item));
      if (request) requests.unshift(request);
      return { ...card, requests };
    }, options, options.persist ? changes : undefined);
    if (changes.length && options.persist?.ownerUserId) {
      void this.persistManualRequests(changes, options.persist.ownerUserId, options.persist.service);
    }
    return dirty;
  }

  private async persistManualRequests(
    changes: AssetCardChange[],
    ownerUserId: string,
    service: Pick<AssetsService, 'saveOwnedAssetRequests' | 'saveOwnedAssetRequestBatch'>
  ): Promise<void> {
    // Assignment publication stays synchronous. Restore a failed reservation so the
    // next save can retry it, without overwriting subsequent edits or a new owner.
    let results: PromiseSettledResult<AppDTOs.AssetDTO>[];
    try {
      const first = changes[0].card;
      results = changes.length === 1
        ? [{ status: 'fulfilled', value: await service.saveOwnedAssetRequests(ownerUserId, first.id, first.requests) }]
        : await service.saveOwnedAssetRequestBatch(ownerUserId, changes.map(change => change.card));
    } catch (error) {
      this.actionErrors.handleError(error);
      results = [];
    }
    if (!this.isActiveOwnerUser(ownerUserId)) return;
    const replacements = new Map<number, AppDTOs.AssetDTO>();
    const current = this.assetCards();
    changes.forEach(({ position, card, previous }, i) => {
      const result = results[i];
      if (result?.status === 'rejected') this.actionErrors.handleError(result.reason);
      if (current[position] === card) replacements.set(position, result?.status === 'fulfilled' ? result.value : previous);
    });
    this.patchCards([...replacements.keys()], (_, position) => replacements.get(position)!, { reloadList: false });
  }

  private patchCards(
    positions: number[] | Set<number>,
    update: (card: AppDTOs.AssetDTO, position: number) => AppDTOs.AssetDTO | null,
    options: AssetWriteOptions,
    changes?: AssetCardChange[]
  ): AppDTOs.AssetDTO[] {
    const current = this.assetCards();
    const dirty: AppDTOs.AssetDTO[] = [];
    let next: AppDTOs.AssetDTO[] | undefined;
    const index = this.assetIndex();
    let layoutChanged = false;
    let stableRow: AppDTOs.AssetDTO | undefined;
    positions.forEach(position => {
      const card = current[position];
      const changed = update(card, position);
      if (!changed || AssetDto.equals(card, changed)) return;
      next ??= current.slice();
      next[position] = AssetDto.clone(changed);
      dirty.push(next[position]);
      changes?.push({ position, previous: card, card: next[position] });
      layoutChanged ||= card.type !== changed.type;
      if (card.title === changed.title) stableRow = next[position];
      if (changed.requests.some(request => request.requestKind === 'manual')) index.manual.add(position);
      else index.manual.delete(position);
    });
    if (next) {
      this.publishCards(next, options);
      if (!layoutChanged) {
        this.positions = index;
        // A second mutation before the view refreshes needs a fresh projection.
        if (dirty.length === 1 && current === this.visibleListSource) this.visibleUpdate = stableRow;
      }
    }
    return dirty;
  }

  markAssetMutation(): number {
    this.assetMutationVersion += 1;
    return this.assetMutationVersion;
  }

  currentAssetMutationVersion(): number {
    return this.assetMutationVersion;
  }

  setActiveOwnerUserId(userId: string): boolean {
    const normalizedUserId = this.workspace.accountId(userId.trim());
    if (normalizedUserId === this.activeOwnerUserIdRef()) {
      return false;
    }
    this.catalogLoad = undefined;
    this.activeOwnerUserIdRef.set(normalizedUserId);
    return true;
  }

  isActiveOwnerUser(userId: string): boolean {
    return this.activeOwnerUserIdRef() === this.workspace.accountId(userId.trim());
  }

  refreshOwnedAssets(
    owner: string,
    service: Pick<AssetsService, 'queryOwnedAssetsByUser'>,
    currentViewer: () => string
  ): Promise<boolean> {
    const version = this.assetMutationVersion;
    if (this.catalogLoad?.owner === owner && this.catalogLoad.version === version) {
      return this.catalogLoad.result;
    }
    const result = service.queryOwnedAssetsByUser(owner)
      .then(cards => {
        if (this.catalogLoad?.result !== result || this.assetMutationVersion !== version
          || !this.isActiveOwnerUser(owner) || !this.isActiveOwnerUser(currentViewer())) return false;
        this.applyAssetCards(cards, { reloadList: false });
        return true;
      }, () => false) // The cached catalog remains usable and a later open can retry.
      .finally(() => {
        if (this.catalogLoad?.result === result) this.catalogLoad = undefined;
      });
    this.catalogLoad = { owner, version, result };
    return result;
  }

  openAssetPopup(filter: AppConstants.AssetFilterType): void {
    this.assetFilterRef.set(filter);
    this.activePopupFilterRef.set(filter);
    this.closeAssetEditor();
  }

  closeAssetPopup(): void {
    this.activePopupFilterRef.set(null);
    this.closeAssetEditor();
    this.resetAssetDeleteDialog();
  }

  selectAssetFilter(filter: AppConstants.AssetFilterType): void {
    this.assetFilterRef.set(filter);
    this.activePopupFilterRef.set(filter);
    this.touchUiState();
  }

  setAssetListLoading(loading: boolean): void {
    this.assetListLoadingRef.set(loading);
    this.touchUiState();
  }

  touchUiState(): void {
    this.uiRevisionRef.update(value => value + 1);
  }

  bumpAssetListRevision(reloadList = true): void {
    this.assetListRevisionRef.update(value => value + 1);
    if (reloadList) {
      this.assetListReloadRevisionRef.update(value => value + 1);
    }
  }

  recordAssetDeleted(cardId: string): void {
    const normalizedCardId = cardId.trim();
    if (!normalizedCardId) {
      return;
    }
    this.deletedAssetEventRef.update(event => ({
      cardId: normalizedCardId,
      revision: (event?.revision ?? 0) + 1
    }));
  }

  resetAssetDeleteDialog(): void {
    this.pendingAssetDeleteCardIdRef.set(null);
    this.assetDeletePendingRef.set(false);
    this.pendingAssetDeleteLabelRef.set('');
    this.pendingAssetDeleteErrorRef.set('');
    this.touchUiState();
  }

  requestAssetDelete(card: AppDTOs.AssetDTO): void {
    this.pendingAssetDeleteCardIdRef.set(card.id);
    this.pendingAssetDeleteLabelRef.set(`Delete ${card.title}?`);
    this.pendingAssetDeleteErrorRef.set('');
    this.assetDeletePendingRef.set(false);
    this.touchUiState();
  }

  cancelAssetDelete(): void {
    if (this.assetDeletePendingRef()) {
      return;
    }
    this.pendingAssetDeleteCardIdRef.set(null);
    this.pendingAssetDeleteLabelRef.set('');
    this.pendingAssetDeleteErrorRef.set('');
    this.touchUiState();
  }

  beginAssetDelete(): string | null {
    const pendingCardId = this.pendingAssetDeleteCardIdRef();
    if (!pendingCardId || this.assetDeletePendingRef()) {
      return null;
    }
    this.pendingAssetDeleteErrorRef.set('');
    this.assetDeletePendingRef.set(true);
    this.touchUiState();
    return pendingCardId;
  }

  completeAssetDelete(): void {
    this.assetDeletePendingRef.set(false);
    this.pendingAssetDeleteCardIdRef.set(null);
    this.pendingAssetDeleteLabelRef.set('');
    this.touchUiState();
  }

  failAssetDelete(message: string): void {
    this.assetDeletePendingRef.set(false);
    this.pendingAssetDeleteErrorRef.set(message);
    this.touchUiState();
  }

  openAssetEditorCreate(form: AssetFormState, draftId: string): number {
    const generation = this.bumpAssetEditorGeneration();
    this.showAssetFormRef.set(true);
    this.assetFormLoadingRef.set(false);
    this.assetFormSavePendingRef.set(false);
    this.assetFormReadOnlyRef.set(false);
    this.assetFormParentZIndexRef.set(null);
    this.assetFormRuntimeRouteRef.set(null);
    this.assetFormSavedRuntimeRouteRef.set(null);
    this.assetFormRuntimeAssignmentRef.set(null);
    this.assetFormSavedRuntimeAssignmentRef.set(null);
    this.assetFormCheckoutRef.set(null);
    this.assetFormCheckoutPendingRef.set(false);
    this.editingAssetIdRef.set(null);
    this.assetFormDraftIdRef.set(draftId.trim() || `asset-${Date.now()}`);
    this.assetFormVisibilityRef.set('Public');
    this.assetFormRef.set(form);
    this.touchUiState();
    return generation;
  }

  openAssetEditorEdit(options: {
    cardId: string;
    form: AssetFormState;
    visibility: AppConstants.EventVisibility;
    loading: boolean;
    readOnly?: boolean;
    parentZIndex?: number | null;
    runtimeRoute?: AssetEditorRuntimeRouteState | null;
    runtimeAssignment?: AssetEditorRuntimeAssignmentState | null;
    checkout?: AssetEditorCheckoutState | null;
  }): number {
    const generation = this.bumpAssetEditorGeneration();
    this.showAssetFormRef.set(true);
    this.assetFormLoadingRef.set(options.loading);
    this.assetFormSavePendingRef.set(false);
    this.assetFormReadOnlyRef.set(options.readOnly === true);
    this.assetFormParentZIndexRef.set(this.normalizeParentZIndex(options.parentZIndex));
    const runtimeRoute = this.cloneRuntimeRoute(options.runtimeRoute);
    const runtimeAssignment = this.cloneRuntimeAssignment(options.runtimeAssignment);
    this.assetFormRuntimeRouteRef.set(runtimeRoute);
    this.assetFormSavedRuntimeRouteRef.set(this.cloneRuntimeRoute(runtimeRoute));
    this.assetFormRuntimeAssignmentRef.set(runtimeAssignment);
    this.assetFormSavedRuntimeAssignmentRef.set(this.cloneRuntimeAssignment(runtimeAssignment));
    this.assetFormCheckoutRef.set(this.cloneCheckout(options.checkout));
    this.assetFormCheckoutPendingRef.set(false);
    this.assetFormDraftIdRef.set('');
    this.editingAssetIdRef.set(options.cardId);
    this.assetFormVisibilityRef.set(options.visibility);
    this.assetFormRef.set(runtimeAssignment
      ? {
          ...options.form,
          quantity: runtimeAssignment.quantity
        }
      : options.form);
    this.touchUiState();
    return generation;
  }

  applyAssetEditorForm(
    cardId: string,
    visibility: AppConstants.EventVisibility,
    form: AssetFormState
  ): void {
    const runtimeAssignment = this.assetFormRuntimeAssignmentRef();
    this.editingAssetIdRef.set(cardId);
    this.assetFormVisibilityRef.set(visibility);
    this.assetFormRef.set(runtimeAssignment
      ? {
          ...form,
          quantity: runtimeAssignment.quantity
        }
      : form);
    this.touchUiState();
  }

  closeAssetEditor(): number {
    const generation = this.bumpAssetEditorGeneration();
    this.showAssetFormRef.set(false);
    this.editingAssetIdRef.set(null);
    this.assetFormReadOnlyRef.set(false);
    this.assetFormParentZIndexRef.set(null);
    this.assetFormRuntimeRouteRef.set(null);
    this.assetFormSavedRuntimeRouteRef.set(null);
    this.assetFormRuntimeAssignmentRef.set(null);
    this.assetFormSavedRuntimeAssignmentRef.set(null);
    this.assetFormCheckoutRef.set(null);
    this.assetFormCheckoutPendingRef.set(false);
    this.assetFormLoadingRef.set(false);
    this.assetFormSavePendingRef.set(false);
    this.assetFormDraftIdRef.set('');
    this.touchUiState();
    return generation;
  }

  isCurrentAssetEditorLoad(generation: number, assetId: string): boolean {
    return this.showAssetFormRef()
      && this.assetFormLoadGenerationRef() === generation
      && this.editingAssetIdRef() === assetId;
  }

  setAssetEditorForm(form: AssetFormState, visibility: AppConstants.EventVisibility = this.assetFormVisibilityRef()): void {
    if (this.assetFormReadOnlyRef() || this.assetFormLoadingRef() || this.assetFormSavePendingRef()) {
      return;
    }
    this.assetFormVisibilityRef.set(visibility);
    this.assetFormRef.set(this.cloneAssetForm(form));
    this.touchUiState();
  }

  setAssetEditorRuntimeRouteState(state: {
    routeEnabled?: boolean | null;
    routes?: readonly string[] | null;
  }): void {
    const current = this.assetFormRuntimeRouteRef();
    if (!current) {
      return;
    }
    this.assetFormRuntimeRouteRef.set({
      ...current,
      routeEnabled: typeof state.routeEnabled === 'boolean' ? state.routeEnabled : current.routeEnabled,
      routes: state.routes === undefined ? current.routes : this.cloneStringList(state.routes)
    });
    this.touchUiState();
  }

  setAssetEditorRuntimeAssignmentState(state: {
    quantity?: number | null;
    quantityMax?: number | null;
    quantityLabel?: string | null;
    quantityDescription?: string | null;
    editable?: boolean | null;
  }): void {
    const current = this.assetFormRuntimeAssignmentRef();
    if (!current) {
      return;
    }
    const quantityMax = state.quantityMax === undefined
      ? current.quantityMax
      : AssetCardBuilder.positiveQuantity(state.quantityMax);
    const quantity = state.quantity === undefined
      ? AssetCardBuilder.runtimeQuantity(current.quantity, quantityMax, current.quantity)
      : AssetCardBuilder.runtimeQuantity(state.quantity, quantityMax, current.quantity);
    this.assetFormRuntimeAssignmentRef.set({
      ...current,
      quantity,
      quantityMax,
      quantityLabel: state.quantityLabel === undefined
        ? current.quantityLabel
        : `${state.quantityLabel ?? ''}`.trim() || undefined,
      quantityDescription: state.quantityDescription === undefined
        ? current.quantityDescription
        : `${state.quantityDescription ?? ''}`.trim() || undefined,
      editable: typeof state.editable === 'boolean' ? state.editable : current.editable
    });
    this.assetFormRef.set({
      ...this.assetFormRef(),
      quantity
    });
    this.touchUiState();
  }

  setAssetEditorCheckoutState(state: AssetEditorCheckoutState | null): void {
    this.assetFormCheckoutRef.set(this.cloneCheckout(state));
    this.touchUiState();
  }

  setAssetEditorCheckoutPending(pending: boolean): void {
    this.assetFormCheckoutPendingRef.set(pending);
  }

  setAssetEditorImageUrl(imageUrl: string): void {
    if (this.assetFormReadOnlyRef() || this.assetFormLoadingRef() || this.assetFormSavePendingRef()) {
      return;
    }
    this.assetFormRef.update(form => ({ ...form, imageUrl: imageUrl.trim() }));
    this.touchUiState();
  }

  setAssetEditorLoading(loading: boolean): void {
    this.assetFormLoadingRef.set(loading);
    this.touchUiState();
  }

  beginAssetEditorSave(): boolean {
    if (this.assetFormReadOnlyRef() || this.assetFormLoadingRef() || this.assetFormSavePendingRef()) {
      return false;
    }
    this.assetFormSavePendingRef.set(true);
    this.touchUiState();
    return true;
  }

  beginAssetEditorRuntimeAssignmentSave(): boolean {
    const current = this.assetFormRuntimeAssignmentRef();
    if (!current?.editable || this.assetFormLoadingRef() || this.assetFormSavePendingRef()) {
      return false;
    }
    this.assetFormSavePendingRef.set(true);
    this.touchUiState();
    return true;
  }

  completeAssetEditorSave(generation: number): void {
    if (this.assetFormLoadGeneration() === generation) this.closeAssetEditor();
  }

  failAssetEditorSave(generation: number): void {
    if (this.assetFormLoadGeneration() !== generation) return;
    this.assetFormSavePendingRef.set(false);
    this.touchUiState();
  }

  private bumpAssetEditorGeneration(): number {
    const nextGeneration = this.assetFormLoadGenerationRef() + 1;
    this.assetFormLoadGenerationRef.set(nextGeneration);
    return nextGeneration;
  }

  private normalizeParentZIndex(value: number | null | undefined): number | null {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? Math.trunc(parsed) : null;
  }

  private cloneRuntimeRoute(
    state: AssetEditorRuntimeRouteState | null | undefined
  ): AssetEditorRuntimeRouteState | null {
    if (!state) {
      return null;
    }
    return {
      ...state,
      routeEnabled: state.routeEnabled === true,
      routes: this.cloneStringList(state.routes),
      editable: state.editable === true,
      parentZIndex: this.normalizeParentZIndex(state.parentZIndex)
    };
  }

  private cloneRuntimeAssignment(
    state: AssetEditorRuntimeAssignmentState | null | undefined
  ): AssetEditorRuntimeAssignmentState | null {
    if (!state) {
      return null;
    }
    const quantityMax = AssetCardBuilder.positiveQuantity(state.quantityMax);
    return {
      ...state,
      quantityMax,
      quantity: AssetCardBuilder.runtimeQuantity(state.quantity, quantityMax),
      editable: state.editable === true
    };
  }

  private cloneCheckout(
    state: AssetEditorCheckoutState | null | undefined
  ): AssetEditorCheckoutState | null {
    if (!state) {
      return null;
    }
    return {
      ...state,
      sourceId: state.sourceId.trim(),
      title: state.title.trim(),
      subtitle: `${state.subtitle ?? ''}`.trim() || null,
      dateRange: { ...state.dateRange },
      cancellationPolicy: state.cancellationPolicy ? structuredClone(state.cancellationPolicy) : null,
      refundPreview: state.refundPreview ? { ...state.refundPreview } : null,
      dateRangeModel: {
        ...state.dateRangeModel,
        field: state.dateRangeModel.field ? { ...state.dateRangeModel.field } : undefined,
        range: state.dateRangeModel.range
          ? {
              ...state.dateRangeModel.range,
              bounds: state.dateRangeModel.range.bounds
                ? { ...state.dateRangeModel.range.bounds }
                : state.dateRangeModel.range.bounds,
              start: state.dateRangeModel.range.start
                ? { ...state.dateRangeModel.range.start }
                : state.dateRangeModel.range.start,
              end: state.dateRangeModel.range.end
                ? { ...state.dateRangeModel.range.end }
                : state.dateRangeModel.range.end
            }
          : undefined,
        meta: state.dateRangeModel.meta ? { ...state.dateRangeModel.meta } : state.dateRangeModel.meta
      },
      availableQuantity: Math.max(0, Math.trunc(Number(state.availableQuantity) || 0)),
      pricingPreview: {
        ...state.pricingPreview,
        rows: (state.pricingPreview.rows ?? []).map(row => ({ ...row }))
      },
      acceptedPolicyIds: [...new Set(state.acceptedPolicyIds.map(policyId => policyId.trim()).filter(Boolean))],
      footerItems: (state.footerItems ?? []).map(item => ({ ...item })),
      pendingFooterItemId: `${state.pendingFooterItemId ?? ''}`.trim() || null,
      pendingFooterLabel: `${state.pendingFooterLabel ?? ''}`.trim() || null,
      paymentMethod: state.paymentMethod ? { ...state.paymentMethod } : null,
      busy: state.busy === true,
      error: `${state.error ?? ''}`.trim() || null
    };
  }

  private cloneAssetForm(form: AssetFormState): AssetFormState {
    return {
      ...form,
      routes: [...(form.routes ?? [])],
      topics: [...(form.topics ?? [])],
      policies: (form.policies ?? []).map(policy => ({ ...policy })),
      pricing: PricingBuilder.clonePricingConfig(form.pricing ?? null)
    };
  }

  private cloneStringList(items: readonly string[] | null | undefined): string[] {
    return (items ?? []).map(item => `${item ?? ''}`.trim()).filter(item => item.length > 0);
  }

  cardsByType(type: AppConstants.AssetType): AppDTOs.AssetDTO[] {
    return this.assetCardsRef().filter(card => card.type === type);
  }

  orderedCardsByType(
    type: AppConstants.AssetType,
    selectedAssetIds: ReadonlySet<string> | null = null,
    onlyIds?: ReadonlySet<string>
  ): AppDTOs.AssetDTO[] {
    const cards: AppDTOs.AssetDTO[] = [];
    if (onlyIds) {
      const current = this.assetCards();
      const positions = this.assetIndex().byType.get(type);
      onlyIds.forEach(id => positions?.get(id)?.forEach(position => cards.push(current[position])));
    }
    return (onlyIds ? cards : this.cardsByType(type)).sort((left, right) => {
      if (selectedAssetIds) {
        const selectedDelta = Number(selectedAssetIds.has(right.id)) - Number(selectedAssetIds.has(left.id));
        if (selectedDelta !== 0) {
          return selectedDelta;
        }
      }
      return left.title.localeCompare(right.title) || left.id.localeCompare(right.id);
    });
  }

  findAsset(assetId: string, type?: AppConstants.AssetType): AppDTOs.AssetDTO | null {
    const normalizedAssetId = assetId.trim();
    if (!normalizedAssetId) {
      return null;
    }
    const cards = this.assetCards();
    const index = this.assetIndex();
    const position = (type === undefined ? index.byId : index.byType.get(type))?.get(normalizedAssetId)?.[0];
    return position === undefined ? null : cards[position];
  }

  hasAsset(assetId: string, type?: AppConstants.AssetType): boolean {
    return this.findAsset(assetId, type) !== null;
  }

  resetVisibleAssetListSync(): void {
    this.visibleListContextKey = '';
    this.visibleListSource = undefined;
    this.visibleUpdate = undefined;
    this.visibleListCardCount = 0;
    this.visibleListReady = false;
    this.visibleListRenderedCount = 0;
  }

  trackVisibleAssetListState(
    state: AssetVisibleListState,
    cards: () => readonly AppDTOs.AssetDTO[]
  ): AssetVisibleListPatch | null {
    this.visibleListRenderedCount = state.items.length;
    this.visibleListReady = !state.initialLoading;
    if (!this.visibleListReady || state.total === this.visibleListCardCount) return null;
    const current = cards();
    return state.total === current.length ? null : this.createVisibleAssetListPatch(current, state.total, state.items.length);
  }

  syncVisibleAssetList(options: {
    contextKey: string;
    type: AppConstants.AssetType;
    pendingOnly: boolean;
    cards: () => readonly AppDTOs.AssetDTO[];
    renderedCount: number;
  }): AssetVisibleListPatch | { card: AppDTOs.AssetDTO } | null {
    const source = this.assetCards();
    const update = this.visibleUpdate;
    this.visibleUpdate = undefined;
    if (options.contextKey !== this.visibleListContextKey) {
      this.visibleListContextKey = options.contextKey;
      this.visibleListSource = source;
      this.visibleListCardCount = options.cards().length;
      this.visibleListReady = false;
      this.visibleListRenderedCount = 0;
      return null;
    }
    if (source === this.visibleListSource) return null;
    this.visibleListSource = source;
    if (update && !options.pendingOnly) {
      return this.visibleListReady && update.type === options.type ? { card: update } : null;
    }
    const previousCardCount = this.visibleListCardCount;
    const cards = options.cards();
    this.visibleListCardCount = cards.length;
    return this.createVisibleAssetListPatch(cards, previousCardCount, options.renderedCount);
  }

  private createVisibleAssetListPatch(
    cards: readonly AppDTOs.AssetDTO[],
    previousCardCount: number,
    renderedCount: number
  ): AssetVisibleListPatch | null {
    if (!this.visibleListReady) {
      return null;
    }
    const visibleCount = Math.max(this.visibleListRenderedCount, renderedCount);
    const allCardsWereVisible = visibleCount >= previousCardCount;
    let nextVisibleCount = Math.min(cards.length, visibleCount);

    if (cards.length > previousCardCount && allCardsWereVisible) {
      nextVisibleCount = Math.min(cards.length, visibleCount + 1);
    }

    return {
      items: cards.slice(0, nextVisibleCount),
      total: cards.length
    };
  }
}
