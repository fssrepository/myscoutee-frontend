import type { AssetResourceValue } from '../../../../core/base/builders/assets/asset-card.builder';
import { POPUP_ADAPTERS, POPUP_ADAPTER } from '../../popup-adapter-loaders';
import { Injectable, Type, computed, signal, inject } from '@angular/core';

import * as AppConstants from '../../../../core/common/workspace-constants';
import type {
  AssetBorrowPricingPreview
} from '../../../../core/base/builders/payments/pricing.builder';
import { ActivityResourceBuilder } from '../../../../core/base/builders/events/activity-resource.builder';
import type * as AppDTOs from '../../../../core/contracts';
import type * as ContractTypes from '../../../../core/contracts';
import type { ActivityMemberDTO } from '../../../../core/contracts/common/activity.interface';

export type ResourceAssetDTO = AssetResourceValue & {
  description?: string;
  details?: string;
  sourceLink?: string;
  policiesEnabled?: boolean;
  locationLabel?: string;
  priceLabel?: string;
  policyCount?: number;
};

export interface ResourceAssetViewState {
  card: AppDTOs.SubEventResourceCardDTO;
  mode: 'view' | 'edit';
  source: ResourceAssetDTO | null;
}

interface OutletActionRequest {
  requestId: number;
}

type ResourceAssetViewOutletContext = 'resourcePopup' | 'assetExplore';

export type EventResourcePopupOutletActionRequest =
  | (OutletActionRequest & { kind: 'assetViewClose'; event?: Event })
  | (OutletActionRequest & { kind: 'assetViewMembers'; view: ResourceAssetViewState; event: Event })
  | (OutletActionRequest & { kind: 'assignedAssetJoinClose'; event?: Event })
  | (OutletActionRequest & { kind: 'assignedAssetJoinPolicyToggle'; policyId: string })
  | (OutletActionRequest & { kind: 'assignedAssetJoinConfirm'; event?: Event });

export type EventResourceAssetExploreOutletActionRequest =
  | (OutletActionRequest & { kind: 'assetViewClose'; event?: Event })
  | (OutletActionRequest & { kind: 'borrowDialogClose'; event?: Event })
  | (OutletActionRequest & { kind: 'borrowDialogBack'; event?: Event })
  | (OutletActionRequest & { kind: 'borrowDateRangeChange'; start: Date | null; end: Date | null })
  | (OutletActionRequest & { kind: 'borrowTimeChange'; edge: 'start' | 'end'; value: string })
  | (OutletActionRequest & { kind: 'borrowQuantityChange'; value: number | string })
  | (OutletActionRequest & { kind: 'borrowQuantityBlur'; value: number | string })
  | (OutletActionRequest & { kind: 'borrowPolicyToggle'; policyId: string })
  | (OutletActionRequest & { kind: 'borrowConfirm'; event?: Event });

export interface ResourcePopupContext {
  origin: 'chat' | 'subEventResource';
  ownerId: string;
  assetOwnerUserId?: string;
  viewOnly?: boolean;
  parentTitle: string;
  popupHeader?: SubEventResourcePopupPresentationHeader | null;
  subEvent: ContractTypes.SubEventDTO;
  groupId?: string;
  groupName?: string;
  groupMemberOwnerId?: string;
  groupMemberOwnerType?: AppConstants.ActivityMemberOwnerType;
  fallbackCardsByType: Partial<Record<AppConstants.AssetType, ResourceAssetDTO[]>>;
}

export type SubEventResourcePopupType = AppConstants.SubEventResourceFilter;

export interface SubEventResourcePopupPresentationHeader {
  title: string;
  subtitle?: string | null;
}

export interface SubEventResourcePopupHeader {
  name?: string | null;
  title?: string | null;
  description?: string | null;
  location?: string | null;
  startAt?: string | null;
  endAt?: string | null;
}

export interface SubEventResourcePopupRequest {
  type: SubEventResourcePopupType;
  ownerId: string;
  runtimeKind?: ContractTypes.SubEventDTO['runtimeKind'];
  eventId?: string | null;
  assetOwnerUserId?: string | null;
  viewOnly?: boolean;
  subEventId?: string | null;
  subEventIndex?: number | null;
  subEventHeader?: SubEventResourcePopupHeader | null;
  popupHeader?: SubEventResourcePopupPresentationHeader | null;
  parentTitle?: string;
  group?: {
    id?: string | null;
    groupLabel?: string;
    source?: string | null;
    pending?: number;
    accepted?: number;
    capacityMin?: number;
    capacityMax?: number;
    memberOwnerId?: string | null;
    memberOwnerType?: AppConstants.ActivityMemberOwnerType | null;
    canManage?: boolean;
    members?: readonly ActivityMemberDTO[];
    onMembersChanged?: (members: readonly ActivityMemberDTO[]) => void;
  } | null;
}

export interface SubEventResourceMetricsUpdate {
  revision: number;
  ownerId: string;
  subEventId: string;
  subEvent: ContractTypes.SubEventDTO;
  activityDelta?: number;
  assignmentQuantityUpdates?: readonly SubEventResourceAssignmentQuantityUpdate[];
}

export interface SubEventResourceAssignmentQuantityUpdate {
  assetId: string;
  type: AppConstants.AssetType;
  subEventId: string;
  quantity: number;
}

export interface SupplyContributionPopupState {
  subEventId: string;
  assetId: string;
  assetOwnerUserId: string;
  title: string;
  accepted: number;
  capacityMin: number;
  capacityTotal: number;
}

export interface PendingAssignSaveState {
  subEventId: string;
  type: AppConstants.AssetType;
  busy: boolean;
  error: string | null;
}

export interface AssetExplorePopupState {
  subEventId: string;
  type: AppConstants.AssetType;
  category: AppConstants.AssetCategory;
  startAtIso: string;
  endAtIso: string;
  loading: boolean;
  error: string | null;
  cards: ResourceAssetDTO[];
}

export interface AssetExploreBorrowDialogState {
  cardId: string;
  ownerUserId: string;
  quantity: number;
  startAtIso: string;
  endAtIso: string;
  borrowWindow: AppDTOs.AssetBorrowWindowDTO | null;
  availableQuantity: number;
  acceptedPolicyIds: string[];
  checkoutSessionId: string | null;
  paymentMethod: import('../../../../core/contracts/payments/payment-method.interface').SavedPaymentMethodDto | null;
  paymentStep: boolean;
  confirmedSelectionSignature: string | null;
  expiresAtIso: string | null;
  busy: boolean;
  error: string | null;
}

export interface AssignedAssetJoinDialogState {
  cardId: string;
  type: AppConstants.AssetType;
  sourceAssetId: string;
  mode?: 'join' | 'takeover';
  previousManagerUserId?: string | null;
  takeOverAmount?: number;
  takeOverCurrency?: string;
  acceptedPolicyIds: string[];
  checkoutSessionId?: string | null;
  paymentMethod?: import('../../../../core/contracts/payments/payment-method.interface').SavedPaymentMethodDto | null;
  paymentStep?: boolean;
  busy: boolean;
  error: string | null;
}

export type AssetExploreBorrowPricingPreview = AssetBorrowPricingPreview;

export interface SupplyBringDialogState {
  subEventId: string;
  cardId: string;
  title: string;
  quantity: number;
  min: number;
  max: number;
  busy: boolean;
  error: string | null;
}

export interface AssignedAssetJoinPricingPreview {
  totalAmount: number;
  shareAmount: number;
  shareMemberCount: number;
  currency: string;
  chargeType: AppConstants.PricingChargeType | null;
}

@Injectable({
  providedIn: 'root'
})
export class SubEventResourcePopupStore {
  private readonly popupAdapters = inject(POPUP_ADAPTERS);
  readonly assignedAssetIdsByKey: Record<string, string[]> = {};
  readonly assignedAssetSettingsByKey: Record<string, Record<string, AppDTOs.SubEventAssignedAssetSettingsDTO>> = {};
  readonly supplyContributionEntriesByAssignmentKey: Record<string, AppDTOs.SubEventSupplyContributionEntryDTO[]> = {};

  readonly popupContextRef = signal<ResourcePopupContext | null>(null);
  readonly resourceFilterRef = signal<AppConstants.AssetType>(AppConstants.ASSET_TYPE_TRANSPORT);
  readonly resourceAssetViewIdRef = signal<string | null>(null);
  readonly resourceAssetViewModeRef = signal<'view' | 'edit'>('view');
  readonly resourceAssetViewReturnToChatRef = signal(false);
  readonly supplyPopupRef = signal<SupplyContributionPopupState | null>(null);
  readonly bringDialogRef = signal<SupplyBringDialogState | null>(null);
  readonly pendingAssignSaveRef = signal<PendingAssignSaveState | null>(null);
  readonly assetExplorePopupRef = signal<AssetExplorePopupState | null>(null);
  readonly assetExploreAssetViewIdRef = signal<string | null>(null);
  readonly assetExploreOnlyRef = signal(false);
  readonly assetExploreBorrowDialogRef = signal<AssetExploreBorrowDialogState | null>(null);
  readonly assignedAssetJoinDialogRef = signal<AssignedAssetJoinDialogState | null>(null);
  readonly assignContextRef = signal<{ subEventId: string; type: AppConstants.AssetType } | null>(null);
  readonly selectedAssignAssetIdsRef = signal<string[]>([]);
  private readonly visibleResourceStatesRef = signal<AppDTOs.ActivitySubEventResourceStateDTO[]>([]);
  private readonly subEventResourcePopupRequestRef = signal<SubEventResourcePopupRequest | null>(null);
  private readonly eventResourcePopupComponentRef = signal<Type<unknown> | null>(null);
  private readonly eventResourceAssetExploreComponentRef = signal<Type<unknown> | null>(null);
  private readonly eventSupplyContributionsPopupComponentRef = signal<Type<unknown> | null>(null);
  private readonly eventResourceAssetViewComponentRef = signal<Type<unknown> | null>(null);
  private readonly eventResourceAssignedAssetJoinDialogComponentRef = signal<Type<unknown> | null>(null);
  private readonly eventResourceAssetExploreBorrowDialogComponentRef = signal<Type<unknown> | null>(null);
  private readonly eventResourcePopupOutletActionRequestRef = signal<EventResourcePopupOutletActionRequest | null>(null);
  private readonly eventResourceAssetExploreOutletActionRequestRef = signal<EventResourceAssetExploreOutletActionRequest | null>(null);
  private readonly resourceMetricsRevisionRef = signal(0);
  private readonly subEventResourceMetricsUpdateRef = signal<SubEventResourceMetricsUpdate | null>(null);
  private consumedResourceActivityDeltaRevision = 0;
  private outletActionRequestSequence = 0;

  readonly eventResourcePopupComponent = this.eventResourcePopupComponentRef.asReadonly();
  readonly eventResourceAssetExploreComponent = this.eventResourceAssetExploreComponentRef.asReadonly();
  readonly eventSupplyContributionsPopupComponent = this.eventSupplyContributionsPopupComponentRef.asReadonly();
  readonly eventResourceAssetViewComponent = this.eventResourceAssetViewComponentRef.asReadonly();
  readonly eventResourceAssignedAssetJoinDialogComponent = this.eventResourceAssignedAssetJoinDialogComponentRef.asReadonly();
  readonly eventResourceAssetExploreBorrowDialogComponent = this.eventResourceAssetExploreBorrowDialogComponentRef.asReadonly();
  readonly eventResourcePopupOutletActionRequest = this.eventResourcePopupOutletActionRequestRef.asReadonly();
  readonly eventResourceAssetExploreOutletActionRequest = this.eventResourceAssetExploreOutletActionRequestRef.asReadonly();
  readonly subEventResourcePopupRequest = this.subEventResourcePopupRequestRef.asReadonly();
  readonly assetViewOutletContext = computed(() => this.resolveAssetViewOutletContext());
  readonly resourceMetricsRevision = this.resourceMetricsRevisionRef.asReadonly();
  readonly subEventResourceMetricsUpdate = this.subEventResourceMetricsUpdateRef.asReadonly();
  readonly visibleResourceStates = this.visibleResourceStatesRef.asReadonly();

  setVisibleResourceStates(states: readonly AppDTOs.ActivitySubEventResourceStateDTO[]): void {
    this.visibleResourceStatesRef.set(states
      .map(state => ActivityResourceBuilder.cloneState(state))
      .filter((state): state is AppDTOs.ActivitySubEventResourceStateDTO => Boolean(state)));
  }

  removeDeletedAsset(cardId: string): void {
    this.visibleResourceStatesRef.update(states => {
      const remaining: typeof states = [];
      let changed = false;
      for (const state of states) {
        let next = state;
        for (const type of AppConstants.ASSET_TYPES) {
          const ids = state.assetAssignmentIds[type];
          if (!ids?.includes(cardId)) {
            continue;
          }
          const settings = { ...state.assetSettingsByType[type] };
          delete settings[cardId];
          const cards = state.fallbackAssetCardsByType?.[type];
          next = {
            ...next,
            assetAssignmentIds: { ...next.assetAssignmentIds, [type]: ids.filter(id => id !== cardId) },
            assetSettingsByType: { ...next.assetSettingsByType, [type]: settings },
            fallbackAssetCardsByType: cards
              ? { ...next.fallbackAssetCardsByType, [type]: cards.filter(card => card.id !== cardId) }
              : next.fallbackAssetCardsByType
          };
        }
        if (next !== state) {
          changed = true;
          next.supplyContributionEntriesByAssetId = { ...state.supplyContributionEntriesByAssetId };
          delete next.supplyContributionEntriesByAssetId[cardId];
          if (!ActivityResourceBuilder.hasResourceData(next)) {
            continue;
          }
        }
        remaining.push(next);
      }
      return changed ? remaining : states;
    });
    for (const key of Object.keys(this.supplyContributionEntriesByAssignmentKey)) {
      if (key.endsWith(`:${cardId}`)) {
        delete this.supplyContributionEntriesByAssignmentKey[key];
      }
    }
    for (const key of Object.keys(this.assignedAssetIdsByKey)) {
      this.assignedAssetIdsByKey[key] = this.assignedAssetIdsByKey[key].filter(id => id !== cardId);
    }
    for (const key of Object.keys(this.assignedAssetSettingsByKey)) {
      if (!this.assignedAssetSettingsByKey[key][cardId]) {
        continue;
      }
      const next = { ...this.assignedAssetSettingsByKey[key] };
      delete next[cardId];
      this.assignedAssetSettingsByKey[key] = next;
    }
    const supplyContext = this.supplyPopupRef();
    if (supplyContext?.assetId === cardId) {
      this.supplyPopupRef.set(null);
      this.bringDialogRef.set(null);
    }
  }

  upsertVisibleResourceState(state: AppDTOs.ActivitySubEventResourceStateDTO): void {
    const normalized = ActivityResourceBuilder.normalizeState(state);
    if (!normalized) {
      return;
    }
    const recordId = ActivityResourceBuilder.recordId(normalized);
    const next = this.visibleResourceStatesRef()
      .filter(current => ActivityResourceBuilder.recordId(current) !== recordId);
    if (ActivityResourceBuilder.hasResourceData(normalized)) {
      next.push(normalized);
    }
    this.setVisibleResourceStates(next);
  }

  requestSubEventResourcePopup(request: SubEventResourcePopupRequest): void {
    this.subEventResourcePopupRequestRef.set(request);
  }

  clearSubEventResourcePopupRequest(): void {
    this.subEventResourcePopupRequestRef.set(null);
  }

  openResourcePopup(
    context: ResourcePopupContext,
    type: AppConstants.AssetType,
    visibleStates: readonly AppDTOs.ActivitySubEventResourceStateDTO[] = []
  ): void {
    this.resetResourcePopupState();
    this.resourceFilterRef.set(type);
    this.setVisibleResourceStates(visibleStates);
    this.popupContextRef.set(context);
  }

  closeResourcePopup(): void {
    this.popupContextRef.set(null);
    this.resetResourcePopupState();
  }

  resetResourcePopupState(): void {
    this.resourceAssetViewIdRef.set(null);
    this.resourceAssetViewModeRef.set('view');
    this.resourceAssetViewReturnToChatRef.set(false);
    this.supplyPopupRef.set(null);
    this.bringDialogRef.set(null);
    this.assignedAssetJoinDialogRef.set(null);
    this.assetExploreBorrowDialogRef.set(null);
    this.assetExplorePopupRef.set(null);
    this.assetExploreAssetViewIdRef.set(null);
    this.assetExploreOnlyRef.set(false);
    this.visibleResourceStatesRef.set([]);
  }

  assetAssignmentKey(subEventId: string, type: AppConstants.AssetType): string {
    return `${subEventId}:${type}`;
  }

  supplyAssignmentKey(subEventId: string, cardId: string): string {
    return `${subEventId}:${cardId}`;
  }

  supplyContributionEntries(subEventId: string, cardId: string): AppDTOs.SubEventSupplyContributionEntryDTO[] {
    return this.supplyContributionEntriesByAssignmentKey[this.supplyAssignmentKey(subEventId, cardId)] ?? [];
  }

  publishSubEventResourceMetrics(
    context: ResourcePopupContext,
    options: {
      activityDelta?: number;
      assignmentQuantityUpdates?: readonly SubEventResourceAssignmentQuantityUpdate[];
    } = {}
  ): void {
    const revision = this.resourceMetricsRevisionRef() + 1;
    this.resourceMetricsRevisionRef.set(revision);
    this.subEventResourceMetricsUpdateRef.set({
      revision,
      ownerId: context.ownerId,
      subEventId: context.subEvent.id,
      subEvent: { ...context.subEvent },
      ...(options.activityDelta === undefined
        ? {}
        : { activityDelta: Math.trunc(Number(options.activityDelta) || 0) }),
      assignmentQuantityUpdates: [...(options.assignmentQuantityUpdates ?? [])]
    });
  }

  consumeSubEventResourceActivityDelta(revision: number): boolean {
    const normalizedRevision = Math.max(0, Math.trunc(Number(revision) || 0));
    const update = this.subEventResourceMetricsUpdateRef();
    if (
      normalizedRevision === 0
      || normalizedRevision <= this.consumedResourceActivityDeltaRevision
      || update?.revision !== normalizedRevision
      || update.activityDelta === undefined
    ) {
      return false;
    }
    this.consumedResourceActivityDeltaRevision = normalizedRevision;
    return true;
  }

  requestResourceAssetViewClose(event?: Event): void {
    const resolvedContext = this.resolveAssetViewOutletContext();
    if (!resolvedContext) {
      return;
    }
    if (resolvedContext === 'assetExplore') {
      this.eventResourceAssetExploreOutletActionRequestRef.set({
        requestId: this.nextOutletActionRequestId(),
        kind: 'assetViewClose',
        event
      });
      return;
    }
    this.eventResourcePopupOutletActionRequestRef.set({
      requestId: this.nextOutletActionRequestId(),
      kind: 'assetViewClose',
      event
    });
  }

  requestResourceAssetViewMembers(view: ResourceAssetViewState, event: Event): void {
    if (this.resolveAssetViewOutletContext() !== 'resourcePopup') {
      return;
    }
    this.eventResourcePopupOutletActionRequestRef.set({
      requestId: this.nextOutletActionRequestId(),
      kind: 'assetViewMembers',
      view,
      event
    });
  }

  requestAssignedAssetJoinClose(event?: Event): void {
    this.eventResourcePopupOutletActionRequestRef.set({
      requestId: this.nextOutletActionRequestId(),
      kind: 'assignedAssetJoinClose',
      event
    });
  }

  requestAssignedAssetJoinPolicyToggle(policyId: string): void {
    this.eventResourcePopupOutletActionRequestRef.set({
      requestId: this.nextOutletActionRequestId(),
      kind: 'assignedAssetJoinPolicyToggle',
      policyId
    });
  }

  requestAssignedAssetJoinConfirm(event?: Event): void {
    this.eventResourcePopupOutletActionRequestRef.set({
      requestId: this.nextOutletActionRequestId(),
      kind: 'assignedAssetJoinConfirm',
      event
    });
  }

  requestBorrowDialogClose(event?: Event): void {
    this.eventResourceAssetExploreOutletActionRequestRef.set({
      requestId: this.nextOutletActionRequestId(),
      kind: 'borrowDialogClose',
      event
    });
  }

  requestBorrowDialogBack(event?: Event): void {
    this.eventResourceAssetExploreOutletActionRequestRef.set({
      requestId: this.nextOutletActionRequestId(),
      kind: 'borrowDialogBack',
      event
    });
  }

  requestBorrowDateRangeChange(start: Date | null, end: Date | null): void {
    this.eventResourceAssetExploreOutletActionRequestRef.set({
      requestId: this.nextOutletActionRequestId(),
      kind: 'borrowDateRangeChange',
      start,
      end
    });
  }

  requestBorrowTimeChange(edge: 'start' | 'end', value: string): void {
    this.eventResourceAssetExploreOutletActionRequestRef.set({
      requestId: this.nextOutletActionRequestId(),
      kind: 'borrowTimeChange',
      edge,
      value
    });
  }

  requestBorrowQuantityChange(value: number | string): void {
    this.eventResourceAssetExploreOutletActionRequestRef.set({
      requestId: this.nextOutletActionRequestId(),
      kind: 'borrowQuantityChange',
      value
    });
  }

  requestBorrowQuantityBlur(value: number | string): void {
    this.eventResourceAssetExploreOutletActionRequestRef.set({
      requestId: this.nextOutletActionRequestId(),
      kind: 'borrowQuantityBlur',
      value
    });
  }

  requestBorrowPolicyToggle(policyId: string): void {
    this.eventResourceAssetExploreOutletActionRequestRef.set({
      requestId: this.nextOutletActionRequestId(),
      kind: 'borrowPolicyToggle',
      policyId
    });
  }

  requestBorrowConfirm(event?: Event): void {
    this.eventResourceAssetExploreOutletActionRequestRef.set({
      requestId: this.nextOutletActionRequestId(),
      kind: 'borrowConfirm',
      event
    });
  }

  async ensureEventResourcePopupLoaded(): Promise<void> {
    if (this.eventResourcePopupComponentRef()) {
      return;
    }
    const module = await this.popupAdapters.load(POPUP_ADAPTER.EVENT_RESOURCE_POPUP);
    this.eventResourcePopupComponentRef.set(module.EventResourcePopupComponent);
  }

  async ensureEventResourceAssetExploreLoaded(): Promise<void> {
    if (this.eventResourceAssetExploreComponentRef()) {
      return;
    }
    const module = await this.popupAdapters.load(POPUP_ADAPTER.EVENT_RESOURCE_ASSET_EXPLORE);
    this.eventResourceAssetExploreComponentRef.set(module.EventResourceAssetExploreComponent);
  }

  async ensureEventSupplyContributionsPopupLoaded(): Promise<void> {
    if (this.eventSupplyContributionsPopupComponentRef()) {
      return;
    }
    const module = await this.popupAdapters.load(POPUP_ADAPTER.EVENT_SUPPLY_CONTRIBUTIONS_POPUP);
    this.eventSupplyContributionsPopupComponentRef.set(module.EventSupplyContributionsPopupComponent);
  }

  async ensureEventResourceAssetViewLoaded(): Promise<void> {
    if (this.eventResourceAssetViewComponentRef()) {
      return;
    }
    const module = await this.popupAdapters.load(POPUP_ADAPTER.EVENT_RESOURCE_ASSET_VIEW);
    this.eventResourceAssetViewComponentRef.set(module.EventResourceAssetViewComponent);
  }

  async ensureEventResourceAssignedAssetJoinDialogLoaded(): Promise<void> {
    if (this.eventResourceAssignedAssetJoinDialogComponentRef()) {
      return;
    }
    const module = await this.popupAdapters.load(POPUP_ADAPTER.EVENT_RESOURCE_ASSIGNED_ASSET_JOIN_DIALOG);
    this.eventResourceAssignedAssetJoinDialogComponentRef.set(module.EventResourceAssignedAssetJoinDialogComponent);
  }

  async ensureEventResourceAssetExploreBorrowDialogLoaded(): Promise<void> {
    if (this.eventResourceAssetExploreBorrowDialogComponentRef()) {
      return;
    }
    const module = await this.popupAdapters.load(POPUP_ADAPTER.EVENT_RESOURCE_ASSET_EXPLORE_BORROW_DIALOG);
    this.eventResourceAssetExploreBorrowDialogComponentRef.set(module.EventResourceAssetExploreBorrowDialogComponent);
  }

  private nextOutletActionRequestId(): number {
    this.outletActionRequestSequence += 1;
    return this.outletActionRequestSequence;
  }

  private resolveAssetViewOutletContext(): ResourceAssetViewOutletContext | null {
    if (this.assetExploreAssetViewIdRef()) {
      return 'assetExplore';
    }
    if (this.resourceAssetViewIdRef()) {
      return 'resourcePopup';
    }
    return null;
  }
}
