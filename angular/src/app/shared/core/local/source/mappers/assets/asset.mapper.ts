import { lastBeforeTime } from '../../../common/record-collection';
import { UiDateUtils } from '@fssrepository/myscoutee-components';
import { AssetCardBuilder, AssetDefaultsBuilder, PricingBuilder } from '../../../../base/builders';
import { AppUtils } from '@fssrepository/myscoutee-base/app/shared/core/base/app-utils';
import type * as ActivityContracts from '../../../../contracts/common/activity.interface';
import type * as AssetContracts from '../../../../contracts/assets/asset.interface';
import { visitAssetRequests, type AssetRequestsRecordCollection } from '../../entity/assets/asset.entity';
import type {
  AssetAvailabilityRowRecord,
  AssetAvailabilityStatRecord,
  AssetAvailabilityRecordPageResult,
  AssetAvailabilityStatRecordPageResult,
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

type AvailabilityCounts = Pick<AppDTOs.AssetOccupancyStatDTO, 'itemCount' | 'occupied' | 'pendingCount' | 'pendingQuantity'>;
type AvailabilityPoint = AvailabilityCounts & { time: number };
const EMPTY_COUNTS: AvailabilityCounts = { itemCount: 0, occupied: 0, pendingCount: 0, pendingQuantity: 0 };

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
          menuActions: options.resolveRequestMenuActions?.(record, dto, viewerUserId) ?? dto.menuActions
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
      .filter(card => card !== null);
  }

  static normalizeCard(
    card: AppDTOs.AssetDTO | AppDTOs.AssetDetailDTO | null | undefined
  ): (AppDTOs.AssetDTO & { sourceLink: string }) | null {
    const heading = AssetCardBuilder.normalizeHeading(card);
    if (!heading) return null;
    const { type } = heading;
    const requests = this.normalizeRequests(card?.requests);
    return {
      ...heading,
      description: this.assetDescription(card as AppDTOs.AssetDTO | AppDTOs.AssetDetailDTO),
      imageUrl: card?.imageUrl?.trim() ?? '',
      sourceLink: card?.sourceLink?.trim() ?? '',
      locationLabel: this.assetLocationLabel(card as AppDTOs.AssetDTO | AppDTOs.AssetDetailDTO, type),
      priceLabel: AssetCardBuilder.assetPriceLabel(card),
      policyCount: this.assetPolicyCount(card as AppDTOs.AssetDTO | AppDTOs.AssetDetailDTO),
      visibility: this.visibility(card?.visibility),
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
    const normalized = this.normalizeCard(card);
    if (normalized) return normalized;
    return {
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
      requests: this.normalizeRequests(card.requests),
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
      visibility: this.visibility(card?.visibility),
      status: this.normalizeAssetStatus(card?.status),
      moderationStatus: card?.moderationStatus,
      ...AssetCardBuilder.normalizeOwnership(card),
      borrowWindow: this.normalizeBorrowWindow(card?.borrowWindow),
      requests,
      metrics: this.assetRequestMetrics(card?.metrics)
    };
  }

  private static visibility(value?: AppConstants.EventVisibility): AppConstants.EventVisibility {
    return value === 'Friends only' || value === 'Invitation only' ? value : 'Public';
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
    const index = this.availabilityPage();
    return {
      items: page.records.map(record => this.toAssetAvailabilityRowDto(record, index(record.requests))),
      total: page.total,
      nextCursor: page.nextCursor
    };
  }

  static toAssetAvailabilityStatDtoPage(page: AssetAvailabilityStatRecordPageResult): AppDTOs.AssetOccupancyStatsPageResultDTO {
    const index = this.availabilityPage();
    return {
      items: page.records.map(record => this.toAssetAvailabilityStatDto(record, index(record.requests))),
      total: page.total,
      nextCursor: page.nextCursor
    };
  }

  private static toAssetAvailabilityStatDto(
    record: AssetAvailabilityStatRecord, count: ReturnType<typeof LocalAssetsMapper.availabilityIndex>
  ): AppDTOs.AssetOccupancyStatDTO {
    const day = UiDateUtils.dateOnly(record.date);
    const nextDay = UiDateUtils.addDays(day, 1);
    const dateIso = UiDateUtils.dateKey(day);
    return {
      id: `${record.assetId}:${dateIso}`,
      assetId: record.assetId,
      ownerUserId: record.ownerUserId,
      dateIso,
      startAtIso: UiDateUtils.toIsoDateTimeLocal(day),
      endAtIso: UiDateUtils.toIsoDateTimeLocal(nextDay),
      capacity: Math.max(0, Math.trunc(Number(record.assetCapacity) || 0)),
      ...count({ start: day, end: nextDay })
    };
  }

  private static toAssetAvailabilityRowDto(
    record: AssetAvailabilityRowRecord, count: ReturnType<typeof LocalAssetsMapper.availabilityIndex>
  ): AppDTOs.AssetOccupancyRowDTO {
    const request = record.request;
    const requestRange = this.assetRequestDateRange(request);
    const status = request.requestKind === 'manual' ? 'assigned' : request.status;
    const { occupied, pendingCount, pendingQuantity } = record.dateRange
      ? count(record.dateRange)
      : count(requestRange ?? this.assetRequestWindowKey(request), request);
    const pendingCurrentQuantity = this.isCommittedAssetRequest(request) ? 0 : this.assetRequestQuantity(request);
    const capacity = Math.max(0, Math.trunc(Number(request.assetCapacity) || 0));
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
      occupied,
      capacity,
      remaining: capacity - occupied - pendingCurrentQuantity,
      pendingCount,
      pendingQuantity,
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

  // A page shares one request array across its rows. Count intervals that
  // started before the end, less those that finished at or before the start.
  private static availabilityIndex(requests: readonly AssetRequestRecord[]) {
    const starts: AvailabilityPoint[] = [];
    const ends: AvailabilityPoint[] = [];
    const byWindow = new Map<string, AvailabilityCounts>();
    const undated = new Map<string, AvailabilityCounts>();
    const add = (bucket: Map<string, AvailabilityCounts>, key: string, value: AvailabilityCounts) => {
      const current = bucket.get(key);
      if (current) this.addCounts(current, value);
      else bucket.set(key, { ...value });
    };
    requests.forEach(request => {
      const range = this.assetRequestDateRange(request);
      const pending = this.isPendingAssetRequest(request);
      const counts = {
        itemCount: 1,
        occupied: this.isCommittedAssetRequest(request) ? this.assetRequestOccupancyCount(request) : 0,
        pendingCount: pending ? 1 : 0,
        pendingQuantity: pending ? this.assetRequestQuantity(request) : 0
      };
      const key = this.assetRequestWindowKey(request);
      add(byWindow, key, counts);
      if (range) {
        starts.push({ time: range.start.getTime(), ...counts });
        ends.push({ time: range.end.getTime(), ...counts });
      } else {
        add(undated, key, counts);
      }
    });
    const before = this.cumulativeAvailability(starts);
    const through = this.cumulativeAvailability(ends);
    return (range: { start: Date; end: Date } | string, request?: AssetRequestRecord) => {
      if (typeof range === 'string') return byWindow.get(range) ?? EMPTY_COUNTS;
      const left = before(range.end.getTime());
      const right = through(range.start.getTime() + 1);
      const counts = {
        itemCount: left.itemCount - right.itemCount,
        occupied: left.occupied - right.occupied,
        pendingCount: left.pendingCount - right.pendingCount,
        pendingQuantity: left.pendingQuantity - right.pendingQuantity
      };
      const missing = request && undated.get(this.assetRequestWindowKey(request));
      if (missing) this.addCounts(counts, missing);
      return counts;
    };
  }

  private static addCounts(total: AvailabilityCounts, value: AvailabilityCounts): void {
    total.itemCount += value.itemCount;
    total.occupied += value.occupied;
    total.pendingCount += value.pendingCount;
    total.pendingQuantity += value.pendingQuantity;
  }

  private static cumulativeAvailability(points: AvailabilityPoint[]) {
    points.sort((a, b) => a.time - b.time);
    points.forEach((point, index) => {
      if (index) this.addCounts(point, points[index - 1]);
    });
    return (time: number): AvailabilityCounts => lastBeforeTime(points, time) ?? EMPTY_COUNTS;
  }

  private static availabilityPage() {
    const indexes = new Map<readonly AssetRequestRecord[], ReturnType<typeof LocalAssetsMapper.availabilityIndex>>();
    return (requests: readonly AssetRequestRecord[]) => {
      let index = indexes.get(requests);
      if (!index) {
        index = this.availabilityIndex(requests);
        indexes.set(requests, index);
      }
      return index;
    };
  }

  static assetRequestDateRange(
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
    const window = [
      `${request.booking?.eventId ?? ''}`.trim(),
      `${request.booking?.subEventId ?? ''}`.trim(),
      `${request.booking?.slotLabel ?? ''}`.trim(),
      `${request.booking?.timeframe ?? ''}`.trim()
    ].filter(Boolean).join('|');
    return window ? 'window:' + window : 'id:' + request.id;
  }

  static parseAssetRequestDate(value: string | null | undefined): Date | null {
    const normalized = `${value ?? ''}`.trim();
    if (!normalized) {
      return null;
    }
    // Date-only bookings share the local midnight boundaries used for calendar pages.
    return /^\d{4}-\d{2}-\d{2}$/.test(normalized)
      ? UiDateUtils.parseDateOnlyLocal(normalized)
      : UiDateUtils.parseDate(normalized);
  }

  static isCommittedAssetRequest(request: AssetRequestRecord): boolean {
    return request.status === 'accepted' || request.requestKind === 'manual';
  }

  static isPendingAssetRequest(request: AssetRequestRecord): boolean {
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
    const startDate = UiDateUtils.shortMonthDayLabel(start);
    const startTime = UiDateUtils.clockTimeLabel(start);
    const endTime = UiDateUtils.clockTimeLabel(end);
    return sameDay
      ? `${startDate} ${startTime} - ${endTime}`
      : `${startDate} ${startTime} - ${UiDateUtils.shortMonthDayLabel(end)} ${endTime}`;
  }

  private static assetRequestMenuActions(request: AssetRequestRecord): AppConstants.AssetRequestAction[] {
    if (request.requestKind === 'manual') {
      return request.booking?.eventId && request.booking?.subEventId ? ['manage'] : [];
    }
    const scopedBorrow = request.requestKind === 'borrow'
      && Boolean(request.booking?.eventId)
      && Boolean(request.booking?.subEventId);
    const promote = !scopedBorrow && request.menuActions?.includes('makeManager');
    if (request.status === 'pending') {
      return promote ? ['accept', 'makeManager', 'remove'] : ['accept', 'remove'];
    }
    return promote ? ['makeManager'] : [];
  }

  private static normalizedCount(value: unknown): number {
    const numeric = Number(value);
    return Number.isFinite(numeric) ? Math.max(0, Math.trunc(numeric)) : 0;
  }

  static toAssetRequestMetrics(
    table: AssetRequestsRecordCollection, asset: Pick<AssetRecord, 'id' | 'ownerUserId'>
  ): AppDTOs.AssetRequestMetricsDTO {
    const metrics = this.emptyAssetRequestMetrics();
    const now = Date.now();
    visitAssetRequests(table, asset.ownerUserId, asset.id, request => {
      const end = this.assetRequestDateRange(request)?.end ?? this.parseAssetRequestDate(request.requestedAtIso);
      if (!end || end.getTime() < now) return;
      if (request.requestKind === 'manual') metrics.assignedItems++;
      else if (request.status === 'accepted') metrics.borrowedItems++;
      else if (request.status === 'pending') metrics.pendingItems++;
    });
    metrics.activeItems = metrics.assignedItems + metrics.borrowedItems;
    metrics.allItems = metrics.activeItems + metrics.pendingItems;
    return metrics;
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
    const summary = 'details' in asset ? this.normalizeDetail(asset) : this.normalizeCard(asset);
    if (!summary) return null;
    // Both normalizers return fresh nested values, including the booking policy lists.
    const detail = 'details' in summary ? summary : null;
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
      details: 'details' in summary ? summary.details : summary.description,
      imageUrl: summary.imageUrl,
      sourceLink: summary.sourceLink,
      routes: detail?.routes ?? [],
      topics: detail?.topics ?? [],
      policiesEnabled: detail?.policiesEnabled === true,
      policies: detail?.policies ?? [],
      pricing: detail?.pricing,
      visibility: this.visibility(summary.visibility),
      status: summary.status,
      moderationStatus: summary.moderationStatus,
      statusBeforeSuppression: null,
      ownerUserId: `${summary.ownerUserId ?? ''}`.trim() || ownerUserId.trim(),
      ownerName: summary.ownerName,
      ownerReleasedAtIso: summary.ownerReleasedAtIso ?? null,
      requests: summary.requests,
      menuActions: summary.menuActions,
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
    return records
      .filter(({ ticket }) => ticket.status === 'A')
      .map(({ ticket, event }) => this.toTicketDTO(
        ticket, event, creatorsByUserId[event.creatorUserId ?? ''], groupsById
      ));
  }

  static toTicketDTO(
    ticket: EventTicketRecord,
    dto: ActivityContracts.ActivityEventRecord,
    creator?: WorkspaceUserRecord,
    groupsById: Readonly<Record<string, { name: string }>> = {}
  ): AssetContracts.AssetTicketDTO {
    const creatorName = creator?.name?.trim() || dto.creatorName;
    const creatorAvatarUrl = AppUtils.firstImageUrl(creator?.images);
    const workspaceGroupName = creator?.workspaceGroupId ? groupsById[creator.workspaceGroupId]?.name : undefined;
    return {
      id: dto.id,
      workspaceGroupId: creator?.workspaceGroupId,
      workspaceGroupName,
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
        creatorAvatarUrl,
        workspaceGroupName,
        dto.creatorInitials,
        dto.distanceKm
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
}
