import { UiDateUtils } from '@fssrepository/myscoutee-components';
import type * as ContractTypes from '../../../contracts';
import { PricingBuilder } from '../payments/pricing.builder';

import type * as AppDTOs from '../../../contracts';
import * as AppConstants from '../../../common/workspace-constants';

type ActivityResourceAssetDTO = AppDTOs.AssetDTO | AppDTOs.AssetDetailDTO;

interface CapacityMetrics {
  joined: number;
  pending: number;
  capacityMin: number;
  capacityMax: number;
}

export interface ActivityRuntimeResourceScopeRef {
  ownerId: string | null | undefined;
  subEventId: string | null | undefined;
  runtimeKind?: string | null;
  eventId?: string | null;
  groupId?: string | null;
  memberOwnerId?: string | null;
  memberOwnerType?: AppConstants.ActivityMemberOwnerType | null;
}

export interface ActivityRuntimeResourceScopeIdentity {
  isMainEvent: boolean;
  eventId: string;
  resourceOwnerId: string;
  resourceScopeId: string;
  memberOwner: AppDTOs.ActivityMemberOwnerRef | null;
  chatChannelType: ContractTypes.ChatChannelType | null;
  chatOwnerId: string;
}

export interface ActivityRuntimeResourceTargetRef extends ActivityRuntimeResourceScopeRef {
  name: string;
  description?: string | null;
  location?: string | null;
  startAt?: string | null;
  endAt?: string | null;
}

export class ActivityResourceBuilder {

  static capacityMetricsChanged(previous: AppDTOs.SubEventDTO, next: AppDTOs.SubEventDTO): boolean {
    return previous.carsAccepted !== next.carsAccepted
      || previous.carsPending !== next.carsPending
      || previous.carsCapacityMin !== next.carsCapacityMin
      || previous.carsCapacityMax !== next.carsCapacityMax
      || previous.accommodationAccepted !== next.accommodationAccepted
      || previous.accommodationPending !== next.accommodationPending
      || previous.accommodationCapacityMin !== next.accommodationCapacityMin
      || previous.accommodationCapacityMax !== next.accommodationCapacityMax
      || previous.suppliesAccepted !== next.suppliesAccepted
      || previous.suppliesPending !== next.suppliesPending
      || previous.suppliesCapacityMin !== next.suppliesCapacityMin
      || previous.suppliesCapacityMax !== next.suppliesCapacityMax;
  }

  static reportContextTimeframe(context: {
    subEvent: {
      startAt?: string;
      endAt?: string;
    };
  }): string {
    const start = context.subEvent.startAt?.trim();
    const end = context.subEvent.endAt?.trim();
    if (start && end) {
      return `${start} - ${end}`;
    }
    return start || end || '';
  }

  static assignCapacityMetrics(subEvent: ContractTypes.SubEventDTO, metrics: Record<'cars' | 'accommodation' | 'supplies', CapacityMetrics | undefined>): void {
    for (const prefix of ['cars', 'accommodation', 'supplies'] as const) {
      const metric = metrics[prefix];
      if (!metric) continue;
      subEvent[`${prefix}Accepted`] = metric.joined;
      subEvent[`${prefix}Pending`] = metric.pending;
      subEvent[`${prefix}CapacityMin`] = metric.capacityMin;
      subEvent[`${prefix}CapacityMax`] = metric.capacityMax;
    }
  }

  static chatResourceDateRange(
    chat: Pick<ContractTypes.ChatDTO, 'contextStartAtIso' | 'contextEndAtIso'>
  ): { startAtIso: string; endAtIso: string } | null {
    const startAtIso = `${chat.contextStartAtIso ?? ''}`.trim();
    const endAtIso = `${chat.contextEndAtIso ?? ''}`.trim();
    return startAtIso && endAtIso ? { startAtIso, endAtIso } : null;
  }

  static authorizationEventId(ownerIdValue: string, subEventIdValue = ''): string {
    const ownerId = `${ownerIdValue ?? ''}`.trim();
    const subEventId = `${subEventIdValue ?? ''}`.trim();
    if (!ownerId) {
      return '';
    }
    let runtimeOwnerId = ownerId;
    if (subEventId) {
      const groupOwnerMarker = ownerId.indexOf(`:${subEventId}:`);
      if (groupOwnerMarker > 0) {
        runtimeOwnerId = ownerId.slice(0, groupOwnerMarker);
      }
    }
    const slotMarker = runtimeOwnerId.indexOf(':slot:');
    return slotMarker > 0 ? runtimeOwnerId.slice(0, slotMarker) : runtimeOwnerId;
  }

  static runtimeResourceScopeIdentity(
    ref: ActivityRuntimeResourceScopeRef
  ): ActivityRuntimeResourceScopeIdentity {
    const resourceOwnerId = `${ref.ownerId ?? ''}`.trim();
    const resourceScopeId = `${ref.subEventId ?? ''}`.trim();
    const groupId = `${ref.groupId ?? ''}`.trim();
    const memberOwnerId = `${ref.memberOwnerId ?? ''}`.trim();
    const memberOwnerType = ref.memberOwnerType === 'event' ? 'event' : 'group';
    const isMainEvent = !groupId && `${ref.runtimeKind ?? ''}`.trim().toUpperCase() === 'MAIN_EVENT';
    const eventId = `${ref.eventId ?? ''}`.trim()
      || this.authorizationEventId(resourceOwnerId, resourceScopeId);

    if (groupId) {
      const suffix = `:${resourceScopeId}:${groupId}`;
      const chatOwnerId = resourceOwnerId && resourceScopeId
        ? (resourceOwnerId.endsWith(suffix) ? resourceOwnerId : `${resourceOwnerId}${suffix}`)
        : '';
      return {
        isMainEvent: false,
        eventId,
        resourceOwnerId,
        resourceScopeId,
        memberOwner: memberOwnerId
          ? { ownerType: memberOwnerType, ownerId: memberOwnerId }
          : resourceOwnerId ? { ownerType: 'group', ownerId: resourceOwnerId } : null,
        chatChannelType: chatOwnerId ? 'groupSubEvent' : null,
        chatOwnerId
      };
    }

    if (isMainEvent) {
      return {
        isMainEvent: true,
        eventId,
        resourceOwnerId,
        resourceScopeId,
        memberOwner: eventId ? { ownerType: 'event', ownerId: eventId } : null,
        chatChannelType: eventId ? 'mainEvent' : null,
        chatOwnerId: eventId
      };
    }

    const subEventOwnerId = resourceOwnerId && resourceScopeId
      ? `${resourceOwnerId}:${resourceScopeId}`
      : resourceScopeId || resourceOwnerId;
    return {
      isMainEvent: false,
      eventId,
      resourceOwnerId,
      resourceScopeId,
      memberOwner: subEventOwnerId ? { ownerType: 'subEvent', ownerId: subEventOwnerId } : null,
      chatChannelType: resourceOwnerId && resourceScopeId ? 'optionalSubEvent' : null,
      chatOwnerId: resourceOwnerId && resourceScopeId ? subEventOwnerId : ''
    };
  }

  static runtimeResourceTarget(
    ref: ActivityRuntimeResourceTargetRef
  ): AppDTOs.SubEventDTO | null {
    const id = `${ref.subEventId ?? ''}`.trim();
    if (!id) {
      return null;
    }
    const runtimeKind = `${ref.runtimeKind ?? ''}`.trim() || null;
    const isMainEvent = runtimeKind?.toUpperCase() === 'MAIN_EVENT';
    const eventId = `${ref.eventId ?? ''}`.trim()
      || (isMainEvent ? this.authorizationEventId(`${ref.ownerId ?? ''}`, id) : '');
    return {
      id,
      runtimeKind,
      eventId: eventId || null,
      name: `${ref.name ?? ''}`.trim() || (isMainEvent ? 'Event' : 'Sub Event'),
      description: `${ref.description ?? ''}`.trim(),
      location: `${ref.location ?? ''}`.trim(),
      startAt: `${ref.startAt ?? ''}`.trim(),
      endAt: `${ref.endAt ?? ''}`.trim(),
      optional: !isMainEvent,
      capacityMin: 0,
      capacityMax: 0,
      membersAccepted: 0,
      membersPending: 0,
      carsPending: 0,
      accommodationPending: 0,
      suppliesPending: 0,
      carsAccepted: 0,
      accommodationAccepted: 0,
      suppliesAccepted: 0
    };
  }

  static normalizeRef(
    ref: Record<keyof AppDTOs.ActivitySubEventResourceStateRefDTO, string | null | undefined> | null | undefined
  ): AppDTOs.ActivitySubEventResourceStateRefDTO | null {
    const ownerId = `${ref?.ownerId ?? ''}`.trim();
    const subEventId = `${ref?.subEventId ?? ''}`.trim();
    const assetOwnerUserId = `${ref?.assetOwnerUserId ?? ''}`.trim();
    if (!ownerId || !subEventId || !assetOwnerUserId) {
      return null;
    }
    return {
      ownerId,
      subEventId,
      assetOwnerUserId
    };
  }

  static ownerKey(ref: AppDTOs.ActivitySubEventResourceStateRefDTO): string {
    return `${ref.assetOwnerUserId}:${ref.ownerId}`;
  }

  static recordId(ref: AppDTOs.ActivitySubEventResourceStateRefDTO): string {
    return `${ref.assetOwnerUserId}:${ref.ownerId}:${ref.subEventId}`;
  }

  static scopeId(ref: AppDTOs.ActivitySubEventResourceStateRefDTO): string {
    return `${ref.ownerId}:${ref.subEventId}:${ref.assetOwnerUserId}`;
  }

  static createEmptyState(
    ref: AppDTOs.ActivitySubEventResourceStateRefDTO
  ): AppDTOs.ActivitySubEventResourceStateDTO {
    return {
      ownerId: ref.ownerId.trim(),
      subEventId: ref.subEventId.trim(),
      assetOwnerUserId: ref.assetOwnerUserId.trim(),
      assetAssignmentIds: {},
      assetSettingsByType: {},
      supplyContributionEntriesByAssetId: {},
      fallbackAssetCardsByType: {},
      resourceMetricsByType: {}
    };
  }

  static hasResourceData(
    state: AppDTOs.ActivitySubEventResourceStateDTO | null | undefined
  ): boolean {
    if (!state) {
      return false;
    }
    return AppConstants.ASSET_TYPES.some(type =>
      (state.assetAssignmentIds?.[type] ?? []).length > 0
      || Object.keys(state.assetSettingsByType?.[type] ?? {}).length > 0
    ) || Object.values(state.supplyContributionEntriesByAssetId ?? {})
      .some(entries => (entries ?? []).length > 0);
  }

  static cloneState(
    state: AppDTOs.ActivitySubEventResourceStateDTO | null | undefined
  ): AppDTOs.ActivitySubEventResourceStateDTO | null {
    if (!state) {
      return null;
    }
    return {
      ownerId: `${state.ownerId ?? ''}`.trim(),
      subEventId: `${state.subEventId ?? ''}`.trim(),
      assetOwnerUserId: `${state.assetOwnerUserId ?? ''}`.trim(),
      assetAssignmentIds: this.cloneAssetAssignmentIds(state.assetAssignmentIds),
      assetSettingsByType: this.cloneAssetSettingsByType(state.assetSettingsByType),
      supplyContributionEntriesByAssetId: this.cloneSupplyContributionEntriesByAssetId(
        state.supplyContributionEntriesByAssetId
      ),
      fallbackAssetCardsByType: this.cloneFallbackAssetCardsByType(state.fallbackAssetCardsByType),
      resourceMetricsByType: this.cloneResourceMetricsByType(state.resourceMetricsByType)
    };
  }

  static normalizeState(
    state: AppDTOs.ActivitySubEventResourceStateDTO | null | undefined,
    fallbackRef?: AppDTOs.ActivitySubEventResourceStateRefDTO | null
  ): AppDTOs.ActivitySubEventResourceStateDTO | null {
    const next = this.cloneState(state);
    if (!next?.ownerId || !next.subEventId || !next.assetOwnerUserId) {
      return fallbackRef ? this.createEmptyState(fallbackRef) : null;
    }
    return next;
  }

  static normalizeScope(
    scope: AppDTOs.ActivitySubEventResourceScopeDTO | null | undefined,
    viewerRef: AppDTOs.ActivitySubEventResourceStateRefDTO
  ): AppDTOs.ActivitySubEventResourceScopeDTO {
    const viewerState = this.normalizeState(scope?.viewerState) ?? this.createEmptyState(viewerRef);
    const visibleByRecordId = new Map<string, AppDTOs.ActivitySubEventResourceStateDTO>();
    for (const source of scope?.visibleStates ?? []) {
      const state = this.normalizeState(source);
      if (
        !state
        || state.ownerId !== viewerRef.ownerId
        || state.subEventId !== viewerRef.subEventId
      ) {
        continue;
      }
      visibleByRecordId.set(this.recordId(state), state);
    }
    if (this.hasResourceData(viewerState)) {
      // The viewer can edit their state independently of the visible list.
      visibleByRecordId.set(this.recordId(viewerState), this.cloneState(viewerState)!);
    }
    return {
      viewerState,
      visibleStates: [...visibleByRecordId.values()]
        .sort((left, right) => left.assetOwnerUserId.localeCompare(right.assetOwnerUserId))
    };
  }

  static cloneResourceMetricsByType(
    source: Partial<Record<AppConstants.AssetType, AppDTOs.SubEventResourceMetricDTO>> | null | undefined
  ): Partial<Record<AppConstants.AssetType, AppDTOs.SubEventResourceMetricDTO>> {
    const next: Partial<Record<AppConstants.AssetType, AppDTOs.SubEventResourceMetricDTO>> = {};
    for (const type of AppConstants.ASSET_TYPES) {
      const metric = source?.[type];
      if (!metric) {
        continue;
      }
      next[type] = {
        accepted: Math.max(0, Math.trunc(Number(metric.accepted) || 0)),
        pending: Math.max(0, Math.trunc(Number(metric.pending) || 0)),
        capacityMin: Math.max(0, Math.trunc(Number(metric.capacityMin) || 0)),
        capacityMax: Math.max(0, Math.trunc(Number(metric.capacityMax) || 0))
      };
    }
    return next;
  }

  static withPersistedResourceMetrics(
    subEvent: ContractTypes.SubEventDTO,
    state: AppDTOs.ActivitySubEventResourceStateDTO | null | undefined,
    fallback?: (type: AppConstants.AssetType) => CapacityMetrics
  ): ContractTypes.SubEventDTO {
    const next = { ...subEvent };
    const metrics = this.cloneResourceMetricsByType(state?.resourceMetricsByType);
    const capacity = (type: AppConstants.AssetType) => {
      const metric = metrics[type];
      return metric ? { ...metric, joined: metric.accepted } : fallback?.(type);
    };
    this.assignCapacityMetrics(next, {
      cars: capacity(AppConstants.ASSET_TYPE_TRANSPORT),
      accommodation: capacity(AppConstants.ASSET_TYPE_ACCOMMODATION),
      supplies: capacity(AppConstants.ASSET_TYPE_SUPPLIES)
    });
    return next;
  }

  static cloneAssetAssignmentIds(
    source: AppDTOs.ActivitySubEventAssetAssignmentIdsDTO | null | undefined
  ): AppDTOs.ActivitySubEventAssetAssignmentIdsDTO {
    const next: AppDTOs.ActivitySubEventAssetAssignmentIdsDTO = {};
    for (const type of AppConstants.ASSET_TYPES) {
      const ids = Array.isArray(source?.[type]) ? source?.[type] : [];
      const normalizedIds = Array.from(new Set(ids
        .map(id => `${id ?? ''}`.trim())
        .filter(id => id.length > 0)));
      if (normalizedIds.length > 0) {
        next[type] = normalizedIds;
      }
    }
    return next;
  }

  static cloneAssetSettingsByType(
    source: AppDTOs.ActivitySubEventAssetSettingsByTypeDTO | null | undefined
  ): AppDTOs.ActivitySubEventAssetSettingsByTypeDTO {
    const next: AppDTOs.ActivitySubEventAssetSettingsByTypeDTO = {};
    for (const type of AppConstants.ASSET_TYPES) {
      const rawMap = source?.[type];
      if (!rawMap || typeof rawMap !== 'object') {
        continue;
      }
      const normalizedMap: Record<string, AppDTOs.SubEventAssignedAssetSettingsDTO> = {};
      for (const [assetId, settings] of Object.entries(rawMap)) {
        const normalizedAssetId = assetId.trim();
        if (!normalizedAssetId || !settings) {
          continue;
        }
        const routes = this.normalizeRoutes(settings.routes);
        normalizedMap[normalizedAssetId] = {
          capacityMin: Math.max(0, Math.trunc(Number(settings.capacityMin) || 0)),
          capacityMax: Math.max(0, Math.trunc(Number(settings.capacityMax) || 0)),
          quantity: Math.max(0, Math.trunc(Number(settings.quantity) || 0)),
          addedByUserId: `${settings.addedByUserId ?? ''}`.trim(),
          routeEnabled: this.normalizeRouteEnabled(settings, routes),
          routes
        };
      }
      if (Object.keys(normalizedMap).length > 0) {
        next[type] = normalizedMap;
      }
    }
    return next;
  }

  static cloneSupplyContributionEntriesByAssetId(
    source: AppDTOs.ActivitySubEventSupplyContributionsByAssetIdDTO | null | undefined
  ): AppDTOs.ActivitySubEventSupplyContributionsByAssetIdDTO {
    const next: AppDTOs.ActivitySubEventSupplyContributionsByAssetIdDTO = {};
    if (!source || typeof source !== 'object') {
      return next;
    }
    for (const [assetId, rawEntries] of Object.entries(source)) {
      const normalizedAssetId = assetId.trim();
      if (!normalizedAssetId || !Array.isArray(rawEntries)) {
        continue;
      }
      const entries = rawEntries
        .map(entry => ({
          id: `${entry?.id ?? ''}`.trim(),
          userId: `${entry?.userId ?? ''}`.trim(),
          quantity: Math.max(0, Math.trunc(Number(entry?.quantity) || 0)),
          addedAtIso: `${entry?.addedAtIso ?? ''}`.trim()
        }))
        .filter(entry => entry.id.length > 0 && entry.userId.length > 0 && entry.quantity > 0)
        .sort((left, right) => UiDateUtils.toSortableDate(left.addedAtIso) - UiDateUtils.toSortableDate(right.addedAtIso));
      if (entries.length > 0) {
        next[normalizedAssetId] = entries;
      }
    }
    return next;
  }

  static cloneFallbackAssetCardsByType(
    source: Partial<Record<AppConstants.AssetType, AppDTOs.AssetDetailDTO[]>> | null | undefined
  ): Partial<Record<AppConstants.AssetType, AppDTOs.AssetDetailDTO[]>> {
    const next: Partial<Record<AppConstants.AssetType, AppDTOs.AssetDetailDTO[]>> = {};
    for (const type of AppConstants.ASSET_TYPES) {
      const cards = source?.[type];
      if (!Array.isArray(cards) || cards.length === 0) {
        continue;
      }
      next[type] = cards.map(card => this.cloneAssetCard(card));
    }
    return next;
  }

  static resolveAssignedAssetIds(
    state: AppDTOs.ActivitySubEventResourceStateDTO | null | undefined,
    type: AppConstants.AssetType,
    assets: readonly ActivityResourceAssetDTO[]
  ): string[] {
    const eligible = this.resolveAvailableAssetCards(type, state, assets);
    const stored = state?.assetAssignmentIds?.[type] ?? [];
    return stored.filter(id => eligible.has(id));
  }

  static resolveAssignedAssetSettings(
    state: AppDTOs.ActivitySubEventResourceStateDTO | null | undefined,
    type: AppConstants.AssetType
  ): Record<string, AppDTOs.SubEventAssignedAssetSettingsDTO> {
    return {
      ...(state?.assetSettingsByType?.[type] ?? {})
    };
  }

  static resolveSupplyContributionEntries(
    state: AppDTOs.ActivitySubEventResourceStateDTO | null | undefined,
    assetId: string
  ): AppDTOs.SubEventSupplyContributionEntryDTO[] {
    const normalizedAssetId = assetId.trim();
    if (!normalizedAssetId) {
      return [];
    }
    return [
      ...(state?.supplyContributionEntriesByAssetId?.[normalizedAssetId] ?? [])
    ].map(entry => ({ ...entry }));
  }

  static resourcePrefix(type: AppConstants.AssetType): 'cars' | 'accommodation' | 'supplies' {
    if (type === AppConstants.ASSET_TYPE_TRANSPORT) return 'cars';
    return type === AppConstants.ASSET_TYPE_ACCOMMODATION ? 'accommodation' : 'supplies';
  }

  static chatResourceMetrics(
    subEvent: ContractTypes.SubEventDTO,
    type: AppConstants.AssetType,
    state: AppDTOs.ActivitySubEventResourceStateDTO | null | undefined
  ) {
    if (!state) {
      const prefix = this.resourcePrefix(type);
      const accepted = Math.max(0, Math.trunc(Number(subEvent[`${prefix}Accepted`]) || 0));
      const pending = Math.max(0, Math.trunc(Number(subEvent[`${prefix}Pending`]) || 0));
      const capacityMin = Math.max(0, Math.trunc(Number(subEvent[`${prefix}CapacityMin`]) || 0));
      const capacityMax = Math.max(capacityMin, Math.trunc(Number(subEvent[`${prefix}CapacityMax`]) || accepted + pending));
      return { accepted, pending, capacityMin, capacityMax };
    }
    const cards = this.resolveAvailableAssetCards(type, state, [], true);
    const settings = state.assetSettingsByType?.[type];
    let accepted = 0;
    let pending = 0;
    let capacityMax = 0;
    for (const id of state.assetAssignmentIds[type] ?? []) {
      const card = cards.get(id);
      // Source IDs are lookup aliases for chat links, not additional assignments.
      if (!card || card.id !== id) continue;
      capacityMax += Math.max(0, Math.trunc(Number(settings?.[id]?.capacityMax ?? card.capacityTotal) || 0));
      if (type === AppConstants.ASSET_TYPE_SUPPLIES) {
        for (const entry of state.supplyContributionEntriesByAssetId[id] ?? []) {
          accepted += Math.max(0, Math.trunc(Number(entry.quantity) || 0));
        }
      } else {
        accepted += this.subEventOccupancyRequestCount(card, subEvent.id, 'accepted', state.ownerId);
        pending += this.subEventOccupancyRequestCount(card, subEvent.id, 'pending', state.ownerId);
      }
    }
    return { accepted, pending, capacityMin: 0, capacityMax, cards };
  }

  static buildPersistedResourceMetrics(
    state: AppDTOs.ActivitySubEventResourceStateDTO,
    assets: readonly ActivityResourceAssetDTO[]
  ): Partial<Record<AppConstants.AssetType, AppDTOs.SubEventResourceMetricDTO>> {
    return Object.fromEntries(AppConstants.ASSET_TYPES.map(type => {
      const assignedCards = this.resolveAssignedCards(type, state, assets);
      const settings = this.resolveAssignedAssetSettings(state, type);
      const accepted = type === AppConstants.ASSET_TYPE_SUPPLIES
        ? Object.values(state.supplyContributionEntriesByAssetId ?? {})
            .flat()
            .reduce((sum, entry) => sum + Math.max(0, Math.trunc(Number(entry.quantity) || 0)), 0)
        : assignedCards.reduce((sum, card) => (
            sum + this.subEventOccupancyRequestCount(card, state.subEventId, 'accepted', state.ownerId)
          ), 0);
      const pending = type === AppConstants.ASSET_TYPE_SUPPLIES
        ? 0
        : assignedCards.reduce((sum, card) => (
            sum + this.subEventOccupancyRequestCount(card, state.subEventId, 'pending', state.ownerId)
          ), 0);
      const capacityMin = assignedCards.reduce((sum, card) => (
        sum + Math.max(0, Math.trunc(Number(settings[card.id]?.capacityMin) || 0))
      ), 0);
      const capacityMax = assignedCards.reduce((sum, card) => (
        sum + Math.max(0, Math.trunc(Number(settings[card.id]?.capacityMax ?? card.capacityTotal) || 0))
      ), 0);
      return [type, {
        accepted,
        pending,
        capacityMin,
        capacityMax: Math.max(capacityMin, capacityMax)
      }];
    })) as Partial<Record<AppConstants.AssetType, AppDTOs.SubEventResourceMetricDTO>>;
  }

  private static resolveAssignedCards(
    type: AppConstants.AssetType,
    state: AppDTOs.ActivitySubEventResourceStateDTO | null | undefined,
    assets: readonly ActivityResourceAssetDTO[]
  ): ActivityResourceAssetDTO[] {
    const availableCards = this.resolveAvailableAssetCards(type, state, assets);
    const assignedIds = state?.assetAssignmentIds?.[type] ?? [];
    return assignedIds
      .map(id => availableCards.get(id))
      .filter((card): card is ActivityResourceAssetDTO => card !== undefined);
  }

  private static resolveAvailableAssetCards(
    type: AppConstants.AssetType,
    state: AppDTOs.ActivitySubEventResourceStateDTO | null | undefined,
    assets: readonly ActivityResourceAssetDTO[],
    includeSourceIds = false
  ): Map<string, ActivityResourceAssetDTO> {
    const nextById = new Map<string, ActivityResourceAssetDTO>();
    for (const card of assets) {
      if (card.type !== type) {
        continue;
      }
      nextById.set(card.id, card);
    }
    for (const card of state?.fallbackAssetCardsByType?.[type] ?? []) {
      if (card.type !== type || nextById.get(card.id)?.id === card.id) continue;
      nextById.set(card.id, card);
      if (includeSourceIds && 'sourceAssetId' in card) {
        const source = String(card.sourceAssetId ?? '').trim();
        if (source && !nextById.has(source)) nextById.set(source, card);
      }
    }
    return nextById;
  }

  static isSubEventManualAssignmentRequest(request: AppDTOs.AssetMemberRequestDTO, subEventId: string): boolean {
    const normalizedSubEventId = subEventId.trim();
    const requestId = `${request.id ?? ''}`.trim();
    return (
      request.requestKind === 'manual'
      && normalizedSubEventId.length > 0
      && requestId.startsWith(`manual:${normalizedSubEventId}:`)
    );
  }

  static isSubEventScopedAssetRequest(
    request: AppDTOs.AssetMemberRequestDTO,
    subEventId: string,
    ownerId?: string | null
  ): boolean {
    const normalizedSubEventId = subEventId.trim();
    const booking = request.booking;
    if (`${booking?.subEventId ?? ''}`.trim() !== normalizedSubEventId
      && !this.isSubEventManualAssignmentRequest(request, normalizedSubEventId)) return false;

    const owner = ownerId?.trim();
    if (!owner) return true;
    const bookedOwner = `${booking?.eventId ?? ''}`.trim();
    if (owner === bookedOwner) return true;

    // Only ungrouped slot owners can also match a base-event booking.
    const marker = normalizedSubEventId ? `:${normalizedSubEventId}:` : '';
    const ungroupedSlot = (id: string) => id.includes(':slot:') && (!marker || !id.includes(marker));
    return (ungroupedSlot(owner) || ungroupedSlot(bookedOwner))
      && this.authorizationEventId(owner, normalizedSubEventId) === this.authorizationEventId(bookedOwner, normalizedSubEventId);
  }

  static assetRequestQuantity(request: AppDTOs.AssetMemberRequestDTO): number {
    return Math.max(1, Math.trunc(Number(request.booking?.quantity) || 1));
  }

  static subEventOccupancyRequestCount(
    card: ActivityResourceAssetDTO,
    subEventId: string,
    status: AppConstants.AssetRequestStatus,
    ownerId?: string | null
  ): number {
    const normalizedSubEventId = subEventId.trim();
    if (!normalizedSubEventId) {
      return 0;
    }
    return card.requests
      .filter(request =>
        request.status === status
        && this.isSubEventScopedAssetRequest(request, normalizedSubEventId, ownerId)
        && !this.isSubEventManualAssignmentRequest(request, normalizedSubEventId)
      )
      .length;
  }

  static assetRequestSyncSignature(request: AppDTOs.AssetMemberRequestDTO): string {
    return JSON.stringify({
      id: request.id,
      userId: request.userId ?? '',
      status: request.status,
      requestKind: request.requestKind ?? '',
      bookingQuantity: request.booking?.quantity ?? '',
      bookingAcceptedPolicyIds: [...(request.booking?.acceptedPolicyIds ?? [])]
    });
  }

  static subEventAssetAssignmentKey(subEventId: string, type: AppConstants.AssetType): string {
    return `${subEventId}:${type}`;
  }

  static assetDetailText(card: { details?: string | null; description?: string | null }): string {
    return `${card.details ?? card.description ?? ''}`.trim();
  }

  static assetSourceLink(card: { sourceLink?: string | null }): string {
    return `${card.sourceLink ?? ''}`.trim();
  }

  static normalizeAssetRoutes(
    type: AppConstants.AssetType,
    routes: readonly string[] | undefined | null
  ): string[] {
    if (type === AppConstants.ASSET_TYPE_SUPPLIES) {
      return [];
    }
    if (type === AppConstants.ASSET_TYPE_ACCOMMODATION) {
      const address = routes?.find(value => `${value ?? ''}`.trim());
      return [`${address ?? ''}`.trim()];
    }
    const stops = new Set<string>();
    routes?.forEach(value => {
      const stop = `${value ?? ''}`.trim();
      if (stop) stops.add(stop);
    });
    return stops.size ? [...stops] : [''];
  }

  static stageBooking(
    subEvent: AppDTOs.SubEventDTO,
    context: { ownerId: string; parentTitle: string },
    dateTimeSeparator?: string
  ) {
    const startAtIso = `${subEvent.startAt ?? ''}`.trim();
    const endAtIso = `${subEvent.endAt ?? ''}`.trim();
    return {
      eventId: context.ownerId,
      eventTitle: context.parentTitle,
      subEventId: subEvent.id,
      subEventTitle: subEvent.name,
      slotKey: subEvent.id,
      slotLabel: subEvent.name,
      timeframe: this.assetRequestTimeframeLabel(startAtIso, endAtIso, dateTimeSeparator),
      startAtIso: startAtIso || undefined,
      endAtIso: endAtIso || undefined
    };
  }

  static manualAssetRequests(
    subEvent: AppDTOs.SubEventDTO,
    context: { ownerId: string; parentTitle: string },
    user: Pick<AppDTOs.UserDto, 'id' | 'name' | 'initials' | 'gender'>,
    dateTimeSeparator?: string
  ) {
    let stage: ReturnType<typeof ActivityResourceBuilder.stageBooking> | undefined;
    return (id: string, requestedAtIso: string | null | undefined, quantity: number): AppDTOs.AssetMemberRequestDTO => {
      stage ??= this.stageBooking(subEvent, context, dateTimeSeparator);
      return {
        id,
        userId: user.id,
        name: user.name,
        initials: user.initials,
        gender: user.gender,
        status: 'accepted',
        note: 'Reserved and assigned by the owner.',
        requestKind: 'manual',
        requestedAtIso: requestedAtIso ?? new Date().toISOString(),
        booking: {
          ...stage,
          quantity,
          totalAmount: null,
          currency: null,
          acceptedPolicyIds: [],
          paymentSessionId: null,
          inventoryApplied: null
        }
      };
    };
  }

  private static assetRequestDate?: Intl.DateTimeFormat;
  private static assetRequestTime?: Intl.DateTimeFormat;

  static assetRequestTimeframeLabel(startAtIso: string, endAtIso: string, dateTimeSeparator = ' · '): string {
    const start = UiDateUtils.isoLocalDateTimeToDate(startAtIso);
    const end = UiDateUtils.isoLocalDateTimeToDate(endAtIso);
    if (!start || !end) {
      return '';
    }
    const date = this.assetRequestDate ??= new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });
    const time = this.assetRequestTime ??= new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' });
    return start.toDateString() === end.toDateString()
      ? `${date.format(start)}${dateTimeSeparator}${time.format(start)} - ${time.format(end)}`
      : `${date.format(start)} ${time.format(start)} - ${date.format(end)} ${time.format(end)}`;
  }

  static defaultAssetExploreRange(
    subEvent: ContractTypes.SubEventDTO
  ): { startAtIso: string; endAtIso: string } {
    const startAtIso = `${subEvent.startAt ?? ''}`.trim() || UiDateUtils.toIsoDateTimeLocal(new Date());
    const endAtIso = `${subEvent.endAt ?? ''}`.trim();
    if (endAtIso) {
      return {
        startAtIso,
        endAtIso
      };
    }
    const base = UiDateUtils.isoLocalDateTimeToDate(startAtIso) ?? new Date();
    const nextEnd = new Date(base);
    nextEnd.setHours(nextEnd.getHours() + 2);
    return {
      startAtIso,
      endAtIso: UiDateUtils.toIsoDateTimeLocal(nextEnd)
    };
  }

  private static cloneAssetCard(card: AppDTOs.AssetDetailDTO): AppDTOs.AssetDetailDTO {
    return {
      ...card,
      routes: [...(card.routes ?? [])],
      topics: [...(card.topics ?? [])],
      policies: (card.policies ?? []).map(item => ({ ...item })),
      pricing: card.pricing ? PricingBuilder.clonePricingConfig(card.pricing) : undefined,
      requests: card.requests.map(request => ({
        ...request,
        booking: request.booking
          ? {
              ...request.booking,
              acceptedPolicyIds: [...(request.booking.acceptedPolicyIds ?? [])]
            }
          : null
      }))
    };
  }

  private static normalizeRoutes(routes: readonly string[] | undefined | null): string[] {
    if (!Array.isArray(routes)) {
      return [];
    }
    return routes
      .map(route => `${route ?? ''}`.trim())
      .filter(route => route.length > 0);
  }

  private static normalizeRouteEnabled(
    settings: Partial<AppDTOs.SubEventAssignedAssetSettingsDTO>,
    routes: readonly string[]
  ): boolean {
    return typeof settings.routeEnabled === 'boolean'
      ? settings.routeEnabled
      : routes.length > 0;
  }
}
