import { UiDateUtils } from '@fssrepository/myscoutee-components';
import { WorkspaceUsersRepository } from '../accounts/workspace-users.repository';
import { Injectable, inject } from '@angular/core';

import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import {
  ASSET_REQUESTS_TABLE_NAME,
  type AssetAvailabilityDateRangeRecord,
  type AssetAvailabilityFilterRecord,
  type AssetAvailabilityOrderRecord,
  type AssetAvailabilityRecordPageQuery,
  type AssetAvailabilityRecordPageResult,
  type AssetAvailabilityStatRecordPageQuery,
  type AssetAvailabilityStatRecordPageResult,
  type AssetRequestRecord,
  type AssetRequestsRecordCollection
} from '../../entity/assets/asset.entity';

@Injectable({
  providedIn: 'root'
})
export class LocalAssetRequestsRepository {
  private readonly memoryDb = inject(WorkspaceLocalMemoryDb);
  private readonly users = inject(WorkspaceUsersRepository);

  withWorkspaceLabels(page: import('../../../../contracts/assets/asset.interface').AssetOccupancyPageResultDTO) {
    const state = this.memoryDb.read();
    const eventGroups = new Map(Object.values(state.events.byId).map(event =>
      [event.id, state.users.byId[event.creatorUserId]?.workspaceGroupId]));
    return { ...page, items: page.items.map(row => {
      const groupId = row.eventId ? eventGroups.get(row.eventId) : undefined;
      return { ...row, workspaceGroupId: groupId ?? undefined,
        workspaceGroupName: groupId ? state.communityGroups.byId[groupId]?.name : undefined };
    }) };
  }

  queryRecordsByOwner(ownerUserId: string, assetId: string): AssetRequestRecord[] {
    const normalizedOwnerUserId = this.users.accountId(ownerUserId);
    const normalizedAssetId = assetId.trim();
    if (!normalizedOwnerUserId || !normalizedAssetId) {
      return [];
    }
    const table = this.normalizeCollection(this.memoryDb.read()[ASSET_REQUESTS_TABLE_NAME]);
    return (table.idsByOwnerKey[this.ownerKey(normalizedAssetId)] ?? [])
      .map(id => table.byId[id])
      .filter((record): record is AssetRequestRecord =>
        Boolean(record)
        && record.recordStatus !== 'D'
        && record.assetId === normalizedAssetId
        && record.ownerUserId === normalizedOwnerUserId)
      .map(record => this.cloneRecord(record));
  }

  queryAssetAvailabilityRecordPage(query: AssetAvailabilityRecordPageQuery): AssetAvailabilityRecordPageResult {
    const requests = this.queryRecordsByOwner(query.userId, query.assetId);
    const filter = this.normalizeAvailabilityFilter(query.filter);
    const order = this.normalizeAvailabilityOrder(query.order);
    const dateRange = this.availabilityDateRange(query.dateIso, query.rangeStart, query.rangeEnd);
    const filtered = requests
      .filter(request => this.matchesAvailabilityOrder(request, order))
      .filter(request => this.matchesAvailabilityFilter(request, filter))
      .filter(request => !dateRange || this.assetRequestDateRangeOverlaps(request, dateRange.start, dateRange.end))
      .sort((left, right) => this.compareAvailabilityRequests(left, right, order));
    const page = this.slicePage(filtered, query.page, query.pageSize, query.cursor);
    return {
      records: page.items.map(request => ({
        request,
        requests,
        dateRange
      })),
      total: filtered.length,
      nextCursor: page.nextCursor
    };
  }

  queryAssetAvailabilityStatRecordPage(query: AssetAvailabilityStatRecordPageQuery): AssetAvailabilityStatRecordPageResult {
    const normalizedOwnerUserId = query.userId.trim();
    const normalizedAssetId = query.assetId.trim();
    if (!normalizedOwnerUserId || !normalizedAssetId) {
      return {
        records: [],
        total: 0,
        nextCursor: null
      };
    }
    const requests = this.queryRecordsByOwner(normalizedOwnerUserId, normalizedAssetId);
    const filter = this.normalizeAvailabilityFilter(query.filter);
    const order = this.normalizeAvailabilityStatsOrder(query.order);
    const filteredRequests = requests
      .filter(request => this.matchesAvailabilityOrder(request, order))
      .filter(request => this.matchesAvailabilityFilter(request, filter));
    const range = this.availabilityStatsRange(query.rangeStart, query.rangeEnd);
    const assetCapacity = this.resolveAssetCapacity(requests);
    const dates: Date[] = [];
    for (let cursor = new Date(range.start); cursor.getTime() <= range.end.getTime(); cursor = UiDateUtils.addDays(cursor, 1)) {
      dates.push(new Date(cursor));
    }
    if (order === 'earlier') {
      dates.reverse();
    }
    const page = this.slicePage(dates, query.page, query.pageSize, query.cursor);
    return {
      records: page.items.map(date => ({
        assetId: normalizedAssetId,
        ownerUserId: normalizedOwnerUserId,
        assetCapacity,
        date,
        requests: filteredRequests
      })),
      total: dates.length,
      nextCursor: page.nextCursor
    };
  }

  private normalizeAvailabilityFilter(filter: AssetAvailabilityFilterRecord | null | undefined): AssetAvailabilityFilterRecord {
    return filter === 'active-items' || filter === 'pending-requests' || filter === 'borrowed-items'
      ? filter
      : 'all';
  }

  private normalizeAvailabilityOrder(order: AssetAvailabilityOrderRecord | null | undefined): AssetAvailabilityOrderRecord {
    return order === 'earlier' ? 'earlier' : 'later';
  }

  private normalizeAvailabilityStatsOrder(order: AssetAvailabilityOrderRecord | null | undefined): AssetAvailabilityOrderRecord {
    if (order === 'earlier' || order === 'later') {
      return order;
    }
    return 'all';
  }

  private matchesAvailabilityFilter(
    request: AssetRequestRecord,
    filter: AssetAvailabilityFilterRecord
  ): boolean {
    if (filter === 'pending-requests') {
      return this.isPendingAvailabilityRequest(request);
    }
    if (filter === 'borrowed-items') {
      return request.status === 'accepted' && request.requestKind !== 'manual';
    }
    if (filter === 'active-items') {
      return this.isCommittedAvailabilityRequest(request);
    }
    return true;
  }

  private matchesAvailabilityOrder(
    request: AssetRequestRecord,
    order: AssetAvailabilityOrderRecord
  ): boolean {
    if (order === 'all') {
      return true;
    }
    const end = this.assetRequestDateRange(request)?.end
      ?? this.parseAvailabilityDate(request.requestedAtIso);
    if (!end) {
      return false;
    }
    const finished = end.getTime() < Date.now();
    return order === 'earlier' ? finished : !finished;
  }

  private compareAvailabilityRequests(
    left: AssetRequestRecord,
    right: AssetRequestRecord,
    order: AssetAvailabilityOrderRecord
  ): number {
    const direction = order === 'earlier' ? -1 : 1;
    return direction * (this.availabilityRequestDaySortTime(left) - this.availabilityRequestDaySortTime(right))
      || direction * (this.availabilityRequestSortTime(left) - this.availabilityRequestSortTime(right))
      || this.availabilityBucketOrder(left) - this.availabilityBucketOrder(right)
      || left.id.localeCompare(right.id);
  }

  private availabilityBucketOrder(request: AssetRequestRecord): number {
    if (this.isPendingAvailabilityRequest(request)) {
      return 0;
    }
    if (request.status === 'accepted' && request.requestKind !== 'manual') {
      return 1;
    }
    return 2;
  }

  private availabilityRequestSortTime(request: AssetRequestRecord): number {
    return this.assetRequestDateRange(request)?.start.getTime()
      ?? this.parseAvailabilityDate(request.requestedAtIso)?.getTime()
      ?? 0;
  }

  private availabilityRequestDaySortTime(request: AssetRequestRecord): number {
    const timestamp = this.availabilityRequestSortTime(request);
    return timestamp > 0 ? UiDateUtils.dateOnly(new Date(timestamp)).getTime() : 0;
  }

  private assetRequestDateRangeOverlaps(request: AssetRequestRecord, start: Date, end: Date): boolean {
    const range = this.assetRequestDateRange(request);
    return range
      ? range.start.getTime() < end.getTime() && start.getTime() < range.end.getTime()
      : false;
  }

  private assetRequestDateRange(request: AssetRequestRecord): AssetAvailabilityDateRangeRecord | null {
    const start = this.parseAvailabilityDate(request.booking?.startAtIso ?? request.requestedAtIso);
    if (!start) {
      return null;
    }
    const parsedEnd = this.parseAvailabilityDate(request.booking?.endAtIso);
    const end = parsedEnd && parsedEnd.getTime() > start.getTime()
      ? parsedEnd
      : UiDateUtils.addDays(start, 1);
    return { start, end };
  }

  private availabilityDateRange(
    dateIso: string | null | undefined,
    rangeStart: string | null | undefined,
    rangeEnd: string | null | undefined
  ): AssetAvailabilityDateRangeRecord | null {
    const range = this.availabilityQueryRange(rangeStart, rangeEnd);
    if (range) {
      return range;
    }
    const parsed = UiDateUtils.parseDateOnlyLocal(`${dateIso ?? ''}`.trim());
    if (!parsed) {
      return null;
    }
    return {
      start: parsed,
      end: UiDateUtils.addDays(parsed, 1)
    };
  }

  private availabilityQueryRange(
    rangeStart: string | null | undefined,
    rangeEnd: string | null | undefined
  ): AssetAvailabilityDateRangeRecord | null {
    const startInput = `${rangeStart ?? ''}`.trim();
    const endInput = `${rangeEnd ?? ''}`.trim();
    if (!startInput && !endInput) {
      return null;
    }
    const start = this.parseAvailabilityRangeBoundary(startInput || endInput, false);
    const explicitEnd = Boolean(endInput);
    let end = explicitEnd
      ? this.parseAvailabilityRangeBoundary(endInput, true)
      : null;
    if (!start) {
      return null;
    }
    end = end ?? UiDateUtils.addDays(start, 1);
    if (end.getTime() < start.getTime()) {
      return { start: end, end: start };
    }
    if (end.getTime() === start.getTime()) {
      return { start, end: UiDateUtils.addDays(start, 1) };
    }
    return { start, end };
  }

  private parseAvailabilityRangeBoundary(value: string, isEnd: boolean): Date | null {
    const normalized = `${value ?? ''}`.trim();
    if (!normalized) {
      return null;
    }
    const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(normalized);
    const parsed = dateOnly
      ? UiDateUtils.parseDateOnlyLocal(normalized)
      : this.parseAvailabilityDate(normalized);
    if (!parsed) {
      return null;
    }
    return isEnd && dateOnly ? UiDateUtils.addDays(parsed, 1) : parsed;
  }

  private availabilityStatsRange(
    rangeStart: string | null | undefined,
    rangeEnd: string | null | undefined
  ): AssetAvailabilityDateRangeRecord {
    const fallback = UiDateUtils.dateOnly(new Date());
    const start = UiDateUtils.parseDateOnlyLocal(`${rangeStart ?? ''}`.trim()) ?? UiDateUtils.startOfMonth(fallback);
    const end = UiDateUtils.parseDateOnlyLocal(`${rangeEnd ?? ''}`.trim()) ?? UiDateUtils.endOfMonth(start);
    if (end.getTime() < start.getTime()) {
      return { start: end, end: start };
    }
    return { start, end };
  }

  private parseAvailabilityDate(value: string | null | undefined): Date | null {
    const normalized = `${value ?? ''}`.trim();
    if (!normalized) {
      return null;
    }
    return UiDateUtils.isoLocalDateTimeToDate(normalized) ?? UiDateUtils.parseDate(normalized);
  }

  private isCommittedAvailabilityRequest(request: AssetRequestRecord): boolean {
    return request.status === 'accepted' || request.requestKind === 'manual';
  }

  private isPendingAvailabilityRequest(request: AssetRequestRecord): boolean {
    return request.status === 'pending' && request.requestKind !== 'manual';
  }

  private resolveAssetCapacity(requests: readonly AssetRequestRecord[]): number {
    return requests
      .map(request => Math.max(0, Math.trunc(Number(request.assetCapacity) || 0)))
      .find(capacity => capacity > 0) ?? 0;
  }

  private slicePage<T>(
    items: readonly T[],
    rawPage: number | null | undefined,
    rawPageSize: number | null | undefined,
    rawCursor: string | null | undefined
  ): { items: T[]; nextCursor: string | null } {
    const total = items.length;
    const pageSize = Math.max(1, Math.trunc(Number(rawPageSize) || 20));
    const cursorOffset = this.parseCursor(rawCursor);
    const page = Math.max(0, Math.trunc(Number(rawPage) || 0));
    const start = Math.min(total, cursorOffset ?? (page * pageSize));
    const end = Math.min(total, start + pageSize);
    return {
      items: items.slice(start, end),
      nextCursor: end < total ? `${end}` : null
    };
  }

  private parseCursor(cursor: string | null | undefined): number | null {
    const value = Math.trunc(Number(`${cursor ?? ''}`.trim()));
    return Number.isFinite(value) && value >= 0 ? value : null;
  }

  private normalizeCollection(value: unknown): AssetRequestsRecordCollection {
    const raw = value as Partial<AssetRequestsRecordCollection> | null | undefined;
    return {
      byId: raw?.byId && typeof raw.byId === 'object'
        ? { ...(raw.byId as Record<string, AssetRequestRecord>) }
        : {},
      ids: Array.isArray(raw?.ids) ? raw.ids.map(id => String(id)).filter(Boolean) : [],
      idsByOwnerKey: this.cloneOwnerKeyIndex(raw?.idsByOwnerKey)
    };
  }

  private cloneOwnerKeyIndex(index: Record<string, readonly string[] | string[] | undefined> | undefined): Record<string, string[]> {
    const next: Record<string, string[]> = {};
    for (const [ownerKey, ids] of Object.entries(index ?? {})) {
      if (!ownerKey.trim() || !Array.isArray(ids)) {
        continue;
      }
      next[ownerKey] = ids.map(id => String(id)).filter(Boolean);
    }
    return next;
  }

  private cloneRecord(record: AssetRequestRecord): AssetRequestRecord {
    return {
      ...record,
      booking: record.booking
        ? {
            ...record.booking,
            acceptedPolicyIds: [...(record.booking.acceptedPolicyIds ?? [])]
          }
        : null,
      menuActions: [...(record.menuActions ?? [])]
    };
  }

  private ownerKey(assetId: string): string {
    return `asset:${assetId.trim()}`;
  }
}
