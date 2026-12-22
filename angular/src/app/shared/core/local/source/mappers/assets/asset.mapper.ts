import { UiDateUtils } from '@fssrepository/myscoutee-components';
import { AssetCardBuilder, AssetDefaultsBuilder, PricingBuilder } from '../../../../base/builders';
import { AppUtils } from '@fssrepository/myscoutee-base/app/shared/core/base/app-utils';
import { LocalActivityEventsMapper } from '../events/event.mapper';
import type * as ActivityContracts from '../../../../contracts/common/activity.interface';
import type * as AssetContracts from '../../../../contracts/assets/asset.interface';
import type {
  AssetAvailabilityRowRecord,
  AssetAvailabilityStatRecord,
  AssetAvailabilityRecordPageResult,
  AssetAvailabilityStatRecordPageResult,
  AssetMemberRequestRecord,
  AssetRecord,
  AssetRequestRecord
} from '../../entity/assets/asset.entity';
import type { EventTicketRecord } from '../../entity/events/event-ticket.entity';
import type { WorkspaceUserRecord } from '../../entity/accounts/workspace-user.entity';

import type * as AppDTOs from '../../../../contracts';
import * as AppConstants from '../../../../common/workspace-constants';

export interface LocalAssetProjectionOptions {
  viewerUserId?: string;
  requestMetrics?: AppDTOs.AssetRequestMetricsDTO | null;
  resolveMenuActions?: (record: AssetRecord, viewerUserId: string) => string[];
  resolveRequestMenuActions?: (
    record: AssetRecord,
    request: AppDTOs.AssetMemberRequestDTO,
    viewerUserId: string
  ) => string[];
}

export class LocalAssetsMapper {

  private static recordOwnership(record: AssetRecord, options: LocalAssetProjectionOptions, viewerUserId: string) {
    return {
      visibility: record.visibility,
      status: this.normalizeAssetStatus(record.status),
      moderationStatus: record.moderationStatus,
      ownerUserId: record.ownerUserId,
      ownerName: record.ownerName,
      requests: record.requests.filter(request => request.recordStatus !== 'D').map(request => {
        const dto = this.cloneRequest(request as AppDTOs.AssetMemberRequestDTO);
        return {
          ...dto,
          menuActions: options.resolveRequestMenuActions?.(record, dto, viewerUserId) ?? dto.menuActions ?? []
        };
      }),
      metrics: this.assetRequestMetrics(options.requestMetrics),
      menuActions: options.resolveMenuActions?.(record, viewerUserId) ?? [...(record.menuActions ?? [])]
    };
  }

  private static recordHeading(record: AssetRecord) {
    return {
      id: record.id,
      type: record.type,
      title: record.title,
      subtitle: record.subtitle,
      category: AssetDefaultsBuilder.normalizeCategory(record.type, record.category),
      city: record.city,
      capacityTotal: record.capacityTotal,
      quantity: AssetCardBuilder.storedQuantityValue({
        type: record.type,
        quantity: record.quantity,
        capacityTotal: record.capacityTotal
      })
    };
  }

  static cloneCards(cards: readonly (AppDTOs.AssetDTO | AppDTOs.AssetDetailDTO)[]): AppDTOs.AssetDTO[] {
    return AssetCardBuilder.cloneCards(cards);
  }

  static normalizeCards(cards: readonly (AppDTOs.AssetDTO | AppDTOs.AssetDetailDTO)[]): AppDTOs.AssetDTO[] {
    return cards
      .map(card => this.normalizeCard(card))
      .filter((card): card is AppDTOs.AssetDTO => Boolean(card));
  }

  static normalizeCard(card: AppDTOs.AssetDTO | AppDTOs.AssetDetailDTO | null | undefined): AppDTOs.AssetDTO | null {
    const heading = AssetCardBuilder.normalizeHeading(card);
    if (!heading) return null;
    const { type } = heading;
    const requests = this.normalizeRequests(card?.requests);
    return {
      ...heading,
      description: this.assetDescription(card as AppDTOs.AssetDTO | AppDTOs.AssetDetailDTO),
      imageUrl: card?.imageUrl?.trim() ?? '',
      locationLabel: this.assetLocationLabel(card as AppDTOs.AssetDTO | AppDTOs.AssetDetailDTO, type),
      priceLabel: AssetCardBuilder.assetPriceLabel(card),
      policyCount: this.assetPolicyCount(card as AppDTOs.AssetDTO | AppDTOs.AssetDetailDTO),
      visibility: card?.visibility === 'Friends only'
        ? 'Friends only'
        : card?.visibility === 'Invitation only'
          ? 'Invitation only'
          : 'Public',
      status: this.normalizeAssetStatus(card?.status),
      moderationStatus: card?.moderationStatus,
      ...AssetCardBuilder.normalizeOwnership(card),
      requests,
      metrics: this.assetRequestMetrics(card?.metrics)
    };
  }

  private static normalizeBorrowWindow(
    window: AppDTOs.AssetBorrowWindowDTO | null | undefined
  ): AppDTOs.AssetBorrowWindowDTO | null { return AssetCardBuilder.normalizeBorrowWindow(window); }

  static fallbackAssetDto(card: AppDTOs.AssetDTO | AppDTOs.AssetDetailDTO): AppDTOs.AssetDTO {
    const requests = this.normalizeRequests(card.requests);
    return this.normalizeCard(card) ?? {
      id: `${card.id ?? ''}`.trim(),
      type: AppConstants.isAssetType(card.type) ? card.type : AppConstants.ASSET_TYPE_TRANSPORT,
      title: `${card.title ?? ''}`.trim(),
      subtitle: `${card.subtitle ?? ''}`.trim(),
      category: AssetDefaultsBuilder.normalizeCategory(card.type, card.category),
      city: `${card.city ?? ''}`.trim(),
      capacityTotal: AssetCardBuilder.capacityValue({ capacityTotal: card.capacityTotal ?? 0 }),
      quantity: AssetCardBuilder.storedQuantityValue({
        type: AppConstants.isAssetType(card.type) ? card.type : AppConstants.ASSET_TYPE_TRANSPORT,
        quantity: card.quantity,
        capacityTotal: card.capacityTotal ?? 0
      }),
      description: this.assetDescription(card),
      imageUrl: `${card.imageUrl ?? ''}`.trim(),
      sourceLink: `${card.sourceLink ?? ''}`.trim(),
      visibility: card.visibility,
      status: this.normalizeAssetStatus(card.status),
      moderationStatus: card.moderationStatus,
      ownerUserId: `${card.ownerUserId ?? ''}`.trim() || undefined,
      ownerName: `${card.ownerName ?? ''}`.trim() || undefined,
      ownerAvatarUrl: `${card.ownerAvatarUrl ?? ''}`.trim() || null,
      ownerReleasedAtIso: `${card.ownerReleasedAtIso ?? ''}`.trim() || null,
      requests,
      metrics: this.assetRequestMetrics(card.metrics),
      menuActions: Array.isArray(card.menuActions) ? [...card.menuActions] : undefined
    };
  }

  static normalizeDetail(card: AppDTOs.AssetDetailDTO | null | undefined): AppDTOs.AssetDetailDTO | null {
    const heading = AssetCardBuilder.normalizeHeading(card);
    if (!heading) return null;
    const requests = this.normalizeRequests(card?.requests);
    return {
      ...heading,
      ...AssetCardBuilder.normalizeDetailBody(card),
      visibility: card?.visibility === 'Friends only'
        ? 'Friends only'
        : card?.visibility === 'Invitation only'
          ? 'Invitation only'
          : 'Public',
      status: this.normalizeAssetStatus(card?.status),
      moderationStatus: card?.moderationStatus,
      ...AssetCardBuilder.normalizeOwnership(card),
      borrowWindow: this.normalizeBorrowWindow(card?.borrowWindow),
      requests,
      metrics: this.assetRequestMetrics(card?.metrics)
    };
  }

  static normalizeAssetStatus(status: string | null | undefined): string {
    return AssetCardBuilder.normalizeAssetStatus(status);
  }

  static restoredAssetStatus(card: Pick<AppDTOs.AssetDTO, 'status'>): string {
    return AssetCardBuilder.restoredAssetStatus(card as AppDTOs.AssetDTO);
  }

  static cloneRequest(request: AppDTOs.AssetMemberRequestDTO): AppDTOs.AssetMemberRequestDTO {
    return AssetCardBuilder.cloneRequest(request);
  }

  static toAssetDto(record: AssetRecord, options: LocalAssetProjectionOptions = {}): AppDTOs.AssetDTO {
    const viewerUserId = options.viewerUserId?.trim() ?? '';
    return {
      ...this.recordHeading(record),
      description: record.details,
      imageUrl: record.imageUrl,
      sourceLink: record.sourceLink,
      locationLabel: record.type === AppConstants.ASSET_TYPE_ACCOMMODATION
        ? ((record.routes ?? []).map(route => route.trim()).find(Boolean) ?? record.city)
        : record.city,
      priceLabel: AssetCardBuilder.assetPriceLabel(record),
      policiesEnabled: record.policiesEnabled === true,
      policyCount: record.policiesEnabled === true ? (record.policies ?? []).length : 0,
      ...this.recordOwnership(record, options, viewerUserId)
    };
  }

  static toAssetDtos(records: readonly AssetRecord[], options: LocalAssetProjectionOptions = {}): AppDTOs.AssetDTO[] {
    return records.map(record => this.toAssetDto(record, options));
  }

  static toAssetDetailDto(record: AssetRecord, options: LocalAssetProjectionOptions = {}): AppDTOs.AssetDetailDTO {
    const viewerUserId = options.viewerUserId?.trim() ?? '';
    return {
      ...this.recordHeading(record),
      details: record.details,
      imageUrl: record.imageUrl,
      sourceLink: record.sourceLink,
      routes: [...(record.routes ?? [])],
      topics: [...(record.topics ?? [])],
      policiesEnabled: record.policiesEnabled === true,
      policies: (record.policies ?? []).map(item => ({ ...item })),
      pricing: record.pricing ? PricingBuilder.clonePricingConfig(record.pricing) : undefined,
      ...this.recordOwnership(record, options, viewerUserId)
    };
  }

  static toAssetAvailabilityDtoPage(page: AssetAvailabilityRecordPageResult): AppDTOs.AssetOccupancyPageResultDTO {
    return {
      items: page.records.map(record => this.toAssetAvailabilityRowDto(record)),
      total: page.total,
      nextCursor: page.nextCursor
    };
  }

  static toAssetAvailabilityStatDtoPage(page: AssetAvailabilityStatRecordPageResult): AppDTOs.AssetOccupancyStatsPageResultDTO {
    return {
      items: page.records.map(record => this.toAssetAvailabilityStatDto(record)),
      total: page.total,
      nextCursor: page.nextCursor
    };
  }

  private static toAssetAvailabilityStatDto(record: AssetAvailabilityStatRecord): AppDTOs.AssetOccupancyStatDTO {
    const day = UiDateUtils.dateOnly(record.date);
    const nextDay = UiDateUtils.addDays(day, 1);
    const overlapping = record.requests
      .filter(request => this.assetRequestDateRangeOverlaps(request, day, nextDay));
    const occupied = overlapping
      .filter(request => this.isCommittedAssetRequest(request))
      .reduce((sum, request) => sum + this.assetRequestOccupancyCount(request), 0);
    const pending = overlapping
      .filter(request => this.isPendingAssetRequest(request));
    const pendingQuantity = pending.reduce((sum, request) => sum + this.assetRequestQuantity(request), 0);
    const dateIso = UiDateUtils.dateKey(day);
    return {
      id: `${record.assetId}:${dateIso}`,
      assetId: record.assetId,
      ownerUserId: record.ownerUserId,
      dateIso,
      startAtIso: UiDateUtils.toIsoDateTimeLocal(day),
      endAtIso: UiDateUtils.toIsoDateTimeLocal(nextDay),
      occupied,
      capacity: Math.max(0, Math.trunc(Number(record.assetCapacity) || 0)),
      pendingCount: pending.length,
      pendingQuantity,
      itemCount: overlapping.length
    };
  }

  private static toAssetAvailabilityRowDto(record: AssetAvailabilityRowRecord): AppDTOs.AssetOccupancyRowDTO {
    const request = record.request;
    const requestRange = this.assetRequestDateRange(request);
    const status = request.requestKind === 'manual' ? 'assigned' : request.status;
    const overlappingCommitted = record.requests
      .filter(other => this.isCommittedAssetRequest(other))
      .filter(other => {
        if (record.dateRange) {
          return this.assetRequestDateRangeOverlaps(other, record.dateRange.start, record.dateRange.end);
        }
        return this.assetRequestsOverlap(request, other);
      })
      .reduce((sum, other) => sum + this.assetRequestOccupancyCount(other), 0);
    const pendingCurrentQuantity = this.isCommittedAssetRequest(request) ? 0 : this.assetRequestQuantity(request);
    const capacity = Math.max(0, Math.trunc(Number(request.assetCapacity) || 0));
    const pendingForWindow = record.requests
      .filter(other => this.isPendingAssetRequest(other))
      .filter(other => {
        if (record.dateRange) {
          return this.assetRequestDateRangeOverlaps(other, record.dateRange.start, record.dateRange.end);
        }
        return this.assetRequestsOverlap(request, other);
      });
    return {
      id: this.sourceAssetRequestId(request),
      assetId: request.assetId,
      ownerUserId: request.ownerUserId,
      userId: request.userId,
      isManager: (request.menuActions ?? []).includes('revokeManager'),
      dateIso: requestRange ? UiDateUtils.dateKey(requestRange.start) : '',
      startAtIso: request.booking?.startAtIso,
      endAtIso: request.booking?.endAtIso,
      title: request.name,
      subtitle: [
        `${request.booking?.eventTitle ?? ''}`.trim(),
        `${request.booking?.subEventTitle ?? ''}`.trim()
      ].filter(Boolean).join(' · ') || undefined,
      detail: this.visibleAssetRequestNote(request),
      scheduleLabel: this.assetRequestScheduleLabel(request),
      avatarInitials: request.initials,
      gender: request.gender,
      status,
      requestKind: request.requestKind ?? 'borrow',
      quantity: this.assetRequestQuantity(request),
      occupied: overlappingCommitted,
      capacity,
      remaining: capacity - overlappingCommitted - pendingCurrentQuantity,
      pendingCount: pendingForWindow.length,
      pendingQuantity: pendingForWindow.reduce((sum, other) => sum + this.assetRequestQuantity(other), 0),
      eventId: `${request.booking?.eventId ?? ''}`.trim() || undefined,
      eventTitle: `${request.booking?.eventTitle ?? ''}`.trim() || undefined,
      subEventId: `${request.booking?.subEventId ?? ''}`.trim() || undefined,
      subEventTitle: `${request.booking?.subEventTitle ?? ''}`.trim() || undefined,
      subEventStartAtIso: `${request.booking?.startAtIso ?? ''}`.trim() || undefined,
      subEventEndAtIso: `${request.booking?.endAtIso ?? ''}`.trim() || undefined,
      menuActions: this.assetRequestMenuActions(request)
    };
  }

  private static sourceAssetRequestId(request: AssetRequestRecord): string {
    const requestId = `${request.requestId ?? ''}`.trim();
    if (requestId) {
      return requestId;
    }
    const projectionId = `${request.id ?? ''}`.trim();
    const prefix = `${request.assetId ?? ''}`.trim() + ':request:';
    return projectionId.startsWith(prefix)
      ? projectionId.slice(prefix.length).trim()
      : projectionId;
  }

  private static assetRequestsOverlap(left: AssetRequestRecord, right: AssetRequestRecord): boolean {
    if (left.id === right.id) {
      return true;
    }
    const leftRange = this.assetRequestDateRange(left);
    const rightRange = this.assetRequestDateRange(right);
    if (leftRange && rightRange) {
      return leftRange.start.getTime() < rightRange.end.getTime()
        && rightRange.start.getTime() < leftRange.end.getTime();
    }
    const leftWindow = this.assetRequestWindowKey(left);
    const rightWindow = this.assetRequestWindowKey(right);
    return Boolean(leftWindow && rightWindow && leftWindow === rightWindow);
  }

  private static assetRequestDateRangeOverlaps(request: AssetRequestRecord, start: Date, end: Date): boolean {
    const range = this.assetRequestDateRange(request);
    return range
      ? range.start.getTime() < end.getTime() && start.getTime() < range.end.getTime()
      : false;
  }

  private static assetRequestDateRange(
    request: Pick<AssetRequestRecord, 'requestedAtIso' | 'booking'>
  ): { start: Date; end: Date } | null {
    const start = this.parseAssetRequestDate(request.booking?.startAtIso ?? request.requestedAtIso);
    if (!start) {
      return null;
    }
    const parsedEnd = this.parseAssetRequestDate(request.booking?.endAtIso);
    const end = parsedEnd && parsedEnd.getTime() > start.getTime()
      ? parsedEnd
      : UiDateUtils.addDays(start, 1);
    return { start, end };
  }

  private static assetRequestWindowKey(request: AssetRequestRecord): string {
    return [
      `${request.booking?.eventId ?? ''}`.trim(),
      `${request.booking?.subEventId ?? ''}`.trim(),
      `${request.booking?.slotLabel ?? ''}`.trim(),
      `${request.booking?.timeframe ?? ''}`.trim()
    ].filter(Boolean).join('|');
  }

  private static parseAssetRequestDate(value: string | null | undefined): Date | null {
    const normalized = `${value ?? ''}`.trim();
    if (!normalized) {
      return null;
    }
    return UiDateUtils.isoLocalDateTimeToDate(normalized) ?? UiDateUtils.parseDate(normalized);
  }

  private static isCommittedAssetRequest(request: AssetRequestRecord): boolean {
    return request.status === 'accepted' || request.requestKind === 'manual';
  }

  private static isPendingAssetRequest(request: AssetRequestRecord): boolean {
    return request.status === 'pending' && request.requestKind !== 'manual';
  }

  private static assetRequestQuantity(request: AssetRequestRecord): number {
    return Math.max(1, Math.trunc(Number(request.booking?.quantity) || 1));
  }

  private static assetRequestOccupancyCount(request: AssetRequestRecord): number {
    return request.requestKind === 'manual' ? 1 : this.assetRequestQuantity(request);
  }

  private static visibleAssetRequestNote(request: AssetRequestRecord): string | undefined {
    const note = `${request.note ?? ''}`.trim();
    if (!note || this.isSystemAssetRequestNote(note)) {
      return undefined;
    }
    return note;
  }

  private static isSystemAssetRequestNote(note: string): boolean {
    return note === 'Awaiting owner confirmation.'
      || note === 'Approved and synced with the plan.'
      || note === 'Reserved and assigned by the owner.'
      || note === 'Borrow request approved by the owner.'
      || note === 'Promoted to asset manager.';
  }

  private static assetRequestScheduleLabel(request: AssetRequestRecord): string | undefined {
    const start = this.parseAssetRequestDate(request.booking?.startAtIso);
    const end = this.parseAssetRequestDate(request.booking?.endAtIso);
    if (start && end) {
      return this.formatAssetRequestDateRange(start, end);
    }
    return `${request.booking?.timeframe ?? request.booking?.slotLabel ?? ''}`.trim() || undefined;
  }

  private static formatAssetRequestDateRange(start: Date, end: Date): string {
    const sameDay = UiDateUtils.dateKey(start) === UiDateUtils.dateKey(end);
    const startDate = start.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    const endDate = end.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    const startTime = start.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    const endTime = end.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    return sameDay
      ? `${startDate} ${startTime} - ${endTime}`
      : `${startDate} ${startTime} - ${endDate} ${endTime}`;
  }

  private static assetRequestMenuActions(request: AssetRequestRecord): AppConstants.AssetRequestAction[] {
    if (this.isPendingAssetRequest(request)) {
      const scopedBorrow = request.requestKind === 'borrow'
        && Boolean(request.booking?.eventId)
        && Boolean(request.booking?.subEventId);
      return !scopedBorrow && (request.menuActions ?? []).includes('makeManager')
        ? ['accept', 'makeManager', 'remove']
        : ['accept', 'remove'];
    }
    if (request.requestKind === 'manual') {
      return request.booking?.eventId && request.booking?.subEventId ? ['manage'] : [];
    }
    const scopedBorrow = request.requestKind === 'borrow'
      && Boolean(request.booking?.eventId)
      && Boolean(request.booking?.subEventId);
    return !scopedBorrow && (request.menuActions ?? []).includes('makeManager') ? ['makeManager'] : [];
  }

  private static normalizedCount(value: unknown): number {
    const numeric = Number(value);
    return Number.isFinite(numeric) ? Math.max(0, Math.trunc(numeric)) : 0;
  }

  static toAssetRequestMetrics(
    requests: readonly (
      Pick<AppDTOs.AssetMemberRequestDTO, 'status' | 'requestKind' | 'requestedAtIso'>
      & { booking?: Pick<AppDTOs.AssetHireRequestBookingDTO, 'startAtIso' | 'endAtIso'> | null }
    )[] | null | undefined
  ): AppDTOs.AssetRequestMetricsDTO {
    const rows = (requests ?? []).filter(request => this.isLaterAssetRequestMetric(request));
    const assignedItems = rows.filter(request => request.requestKind === 'manual').length;
    const borrowedItems = rows.filter(request => request.status === 'accepted' && request.requestKind !== 'manual').length;
    const pendingItems = rows.filter(request => request.status === 'pending' && request.requestKind !== 'manual').length;
    const activeItems = assignedItems + borrowedItems;
    return {
      allItems: activeItems + pendingItems,
      activeItems,
      assignedItems,
      borrowedItems,
      pendingItems
    };
  }

  private static isLaterAssetRequestMetric(
    request: Pick<AppDTOs.AssetMemberRequestDTO, 'requestedAtIso'> & {
      booking?: Pick<AppDTOs.AssetHireRequestBookingDTO, 'startAtIso' | 'endAtIso'> | null;
    }
  ): boolean {
    const end = this.assetRequestDateRange(request)?.end
      ?? this.parseAssetRequestDate(request.requestedAtIso);
    return end !== null && end.getTime() >= Date.now();
  }

  static assetRequestMetrics(
    metrics: AppDTOs.AssetRequestMetricsDTO | null | undefined
  ): AppDTOs.AssetRequestMetricsDTO {
    if (metrics) {
      return {
        allItems: this.normalizedCount(metrics.allItems),
        activeItems: this.normalizedCount(metrics.activeItems),
        assignedItems: this.normalizedCount(metrics.assignedItems),
        borrowedItems: this.normalizedCount(metrics.borrowedItems),
        pendingItems: this.normalizedCount(metrics.pendingItems)
      };
    }
    return this.emptyAssetRequestMetrics();
  }

  static emptyAssetRequestMetrics(): AppDTOs.AssetRequestMetricsDTO {
    return {
      allItems: 0,
      activeItems: 0,
      assignedItems: 0,
      borrowedItems: 0,
      pendingItems: 0
    };
  }

  static toAssetRecord(
    asset: AppDTOs.AssetDTO | AppDTOs.AssetDetailDTO,
    ownerUserId: string
  ): AssetRecord | null {
    const summary = this.normalizeCard(asset);
    if (!summary) {
      return null;
    }
    const detail = 'details' in asset
      ? this.normalizeDetail(asset)
      : null;
    const now = new Date();
    const nowMs = now.getTime();
    return {
      id: summary.id,
      type: summary.type,
      title: summary.title,
      subtitle: summary.subtitle,
      category: summary.category,
      city: summary.city,
      capacityTotal: summary.capacityTotal,
      quantity: summary.quantity,
      details: detail?.details ?? summary.description,
      imageUrl: summary.imageUrl,
      sourceLink: detail?.sourceLink ?? summary.sourceLink ?? '',
      routes: detail?.routes ? [...detail.routes] : [],
      topics: detail?.topics ? [...detail.topics] : [],
      policiesEnabled: detail?.policiesEnabled === true,
      policies: detail?.policies ? detail.policies.map(item => ({ ...item })) : [],
      pricing: detail?.pricing ? PricingBuilder.clonePricingConfig(detail.pricing) : detail?.pricing,
      visibility: summary.visibility ?? 'Public',
      status: summary.status ?? 'A',
      moderationStatus: summary.moderationStatus,
      statusBeforeSuppression: null,
      ownerUserId: `${summary.ownerUserId ?? ''}`.trim() || ownerUserId.trim(),
      ownerName: summary.ownerName,
      ownerReleasedAtIso: summary.ownerReleasedAtIso ?? null,
      requests: this.normalizeRequests(summary.requests) as AssetMemberRequestRecord[],
      menuActions: [...(summary.menuActions ?? [])],
      createdAtIso: now.toISOString(),
      updatedAtIso: now.toISOString(),
      createdMs: nowMs,
      updatedMs: nowMs
    };
  }

  static normalizeRequests(requests: readonly AppDTOs.AssetMemberRequestDTO[] | null | undefined): AppDTOs.AssetMemberRequestDTO[] {
    return Array.isArray(requests)
      ? requests
        .map(request => ({
          ...request,
          ...AssetCardBuilder.normalizeRequestIdentity(request),
          booking: request?.booking
            ? {
                ...request.booking,
                acceptedPolicyIds: [...(request.booking.acceptedPolicyIds ?? [])]
              }
            : null
        }))
        .filter(request => request.id.length > 0)
      : [];
  }

  private static assetDescription(card: AppDTOs.AssetDTO | AppDTOs.AssetDetailDTO): string {
    return 'description' in card ? card.description.trim() : card.details.trim();
  }

  private static assetLocationLabel(card: AppDTOs.AssetDTO | AppDTOs.AssetDetailDTO, type: AppConstants.AssetType): string { return AssetCardBuilder.assetLocationLabel(card, type); }

  private static assetPolicyCount(card: AppDTOs.AssetDTO | AppDTOs.AssetDetailDTO): number { return AssetCardBuilder.assetPolicyCount(card); }

  static cloneRecord(record: AssetRecord): AssetRecord {
    return {
      ...record,
      routes: [...(record.routes ?? [])],
      topics: [...(record.topics ?? [])],
      policiesEnabled: record.policiesEnabled === true,
      policies: (record.policies ?? []).map(item => ({ ...item })),
      pricing: record.pricing ? PricingBuilder.clonePricingConfig(record.pricing) : undefined,
      requests: record.requests.map(request => this.cloneRequest(request)),
      menuActions: [...(record.menuActions ?? [])]
    };
  }
}

export class LocalAssetTicketsMapper {
  static toTicketDTOs(
    records: readonly { ticket: EventTicketRecord; event: ActivityContracts.ActivityEventRecord }[],
    creatorsByUserId: Readonly<Record<string, WorkspaceUserRecord>> = {},
    groupsById: Readonly<Record<string, { name: string }>> = {}
  ): AssetContracts.AssetTicketDTO[] {
    return this.cloneDTOs(records
      .filter(({ ticket }) => ticket.status === 'A')
      .map(({ ticket, event }) => this.toTicketDTO(
        ticket, LocalActivityEventsMapper.toDto(event), creatorsByUserId[event.creatorUserId ?? ''], groupsById
      )));
  }

  static pageRows(
    rows: readonly AssetContracts.AssetTicketDTO[],
    query: AssetContracts.AssetTicketPageQueryDTO
  ): AssetContracts.AssetTicketPageResultDTO {
    const page = Math.max(0, Math.trunc(Number(query.page) || 0));
    const pageSize = Math.max(1, Math.trunc(Number(query.pageSize) || 1));
    const orderedRows = [...rows].sort((left, right) => this.toSortableDate(left.dateIso) - this.toSortableDate(right.dateIso));
    const visibleRows = orderedRows.filter(row => this.matchesTicketOrder(row, query.order));
    if (query.order === 'past') {
      visibleRows.reverse();
    }
    const startIndex = page * pageSize;
    return {
      items: this.cloneDTOs(visibleRows.slice(startIndex, startIndex + pageSize)),
      total: visibleRows.length
    };
  }

  static cloneDTOs(rows: readonly AssetContracts.AssetTicketDTO[]): AssetContracts.AssetTicketDTO[] {
    return rows.map(row => ({ ...row }));
  }

  private static toTicketDTO(
    ticket: EventTicketRecord,
    dto: ActivityContracts.ActivityEventDTO,
    creator?: WorkspaceUserRecord,
    groupsById: Readonly<Record<string, { name: string }>> = {}
  ): AssetContracts.AssetTicketDTO {
    const creatorName = creator?.name?.trim() || dto.creatorName;
    const creatorAvatarUrl = AppUtils.firstImageUrl(creator?.images);
    return {
      id: dto.id,
      workspaceGroupId: creator?.workspaceGroupId,
      workspaceGroupName: creator?.workspaceGroupId ? groupsById[creator.workspaceGroupId]?.name : undefined,
      revision: [
        ticket.id,
        ticket.code,
        ticket.status,
        ticket.issuedAtIso,
        ticket.usedAtIso,
        dto.status,
        dto.title,
        dto.subtitle,
        dto.timeframe,
        dto.startAtIso,
        dto.endAtIso,
        dto.imageUrl,
        dto.visibility,
        creatorName,
        creatorAvatarUrl
      ].map(value => `${value ?? ''}`).join('\u001f'),
      scanCode: ticket.code,
      holderUserId: ticket.holderUserId,
      usedAtIso: `${ticket.usedAtIso ?? ''}`.trim() || null,
      issuedAtIso: ticket.issuedAtIso,
      type: 'events',
      status: dto.status,
      title: dto.title,
      subtitle: dto.subtitle,
      detail: dto.timeframe,
      dateIso: dto.startAtIso,
      distanceMetersExact: Math.max(0, Math.round((Number(dto.distanceKm) || 0) * 1000)),
      isAdmin: false,
      startAt: dto.startAtIso,
      endAt: dto.endAtIso,
      imageUrl: dto.imageUrl,
      visibility: dto.visibility,
      avatarInitials: dto.creatorInitials,
      creatorInitials: dto.creatorInitials,
      creatorName,
      creatorAvatarUrl
    };
  }

  private static matchesTicketOrder(row: AssetContracts.AssetTicketDTO, order: AppConstants.AssetTicketOrder): boolean {
    const isPast = this.resolveTicketEndTimestamp(row) < Date.now();
    return order === 'past' ? isPast : !isPast;
  }

  private static resolveTicketEndTimestamp(row: AssetContracts.AssetTicketDTO): number {
    const endAtMs = this.toSortableDate(row.endAt ?? '');
    if (endAtMs > 0) {
      return endAtMs;
    }
    return this.toSortableDate(row.dateIso);
  }

  private static toSortableDate(dateIso: string): number {
    const parsed = new Date(dateIso);
    const value = parsed.getTime();
    return Number.isNaN(value) ? 0 : value;
  }
}
