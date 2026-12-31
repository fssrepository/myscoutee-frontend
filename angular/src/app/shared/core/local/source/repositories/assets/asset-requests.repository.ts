import { pageBounds } from '../../../common/record-collection';
import { LocalEventsRepository } from '../events/events.repository';
import { LocalAssetsMapper } from '../../mappers/assets/asset.mapper';
import { UiDateUtils } from '@fssrepository/myscoutee-components';
import { WorkspaceUsersRepository } from '../accounts/workspace-users.repository';
import { Injectable, inject } from '@angular/core';

import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import {
  ASSET_REQUESTS_TABLE_NAME,
  visitAssetRequests,
  type AssetAvailabilityDateRangeRecord,
  type AssetAvailabilityFilterRecord,
  type AssetAvailabilityOrderRecord,
  type AssetAvailabilityRecordPageQuery,
  type AssetAvailabilityRecordPageResult,
  type AssetAvailabilityStatRecordPageQuery,
  type AssetAvailabilityStatRecordPageResult,
  type AssetRequestRecord
} from '../../entity/assets/asset.entity';

@Injectable({
  providedIn: 'root'
})
export class LocalAssetRequestsRepository {
  private readonly memoryDb = inject(WorkspaceLocalMemoryDb);
  private readonly users = inject(WorkspaceUsersRepository);
  private readonly events = inject(LocalEventsRepository);

  withWorkspaceLabels(page: import('../../../../contracts/assets/asset.interface').AssetOccupancyPageResultDTO) {
    const state = this.memoryDb.read();
    return { ...page, items: page.items.map(row => {
      const keys = row.eventId ? this.events.eventKeys(state.events, row.eventId) : [];
      const event = keys.length ? state.events.byId[keys[keys.length - 1]] : null;
      const groupId = event ? state.users.byId[event.creatorUserId]?.workspaceGroupId : undefined;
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
    const table = this.memoryDb.read()[ASSET_REQUESTS_TABLE_NAME];
    const requests: AssetRequestRecord[] = [];
    visitAssetRequests(table, normalizedOwnerUserId, normalizedAssetId, request => requests.push(this.cloneRecord(request)));
    return requests;
  }

  queryAssetAvailabilityRecordPage(query: AssetAvailabilityRecordPageQuery): AssetAvailabilityRecordPageResult {
    const requests = this.queryRecordsByOwner(query.userId, query.assetId);
    const filter = this.normalizeAvailabilityFilter(query.filter);
    const order = this.normalizeAvailabilityOrder(query.order);
    const dateRange = this.availabilityDateRange(query.dateIso, query.rangeStart, query.rangeEnd);
    const direction = order === 'earlier' ? -1 : 1;
    const now = Date.now();
    const filtered: { request: AssetRequestRecord; start: number; bucket: number }[] = [];
    requests.forEach(request => {
      if (!this.matchesAvailabilityFilter(request, filter)) return;
      const range = LocalAssetsMapper.assetRequestDateRange(request);
      const fallback = range ? null : LocalAssetsMapper.parseAssetRequestDate(request.requestedAtIso);
      const end = range?.end ?? fallback;
      if (!end || (end.getTime() < now) !== (order === 'earlier')) return;
      if (dateRange && (!range || range.start >= dateRange.end || range.end <= dateRange.start)) return;
      const start = (range?.start ?? end).getTime();
      filtered.push({ request, start, bucket: this.availabilityBucketOrder(request) });
    });
    filtered.sort((a, b) => direction * (a.start - b.start) || a.bucket - b.bucket || a.request.id.localeCompare(b.request.id));
    const total = filtered.length;
    const { start, end, nextCursor } = pageBounds(total, query, 20);
    const records = Array.from({ length: end - start }, (_, i) => ({
      request: filtered[start + i].request, requests, dateRange
    }));
    return { records, total, nextCursor };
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
    const now = Date.now();
    let assetCapacity = 0;
    const filteredRequests = requests.filter(request => {
      if (!assetCapacity) assetCapacity = Math.max(0, Math.trunc(Number(request.assetCapacity) || 0));
      if (!this.matchesAvailabilityFilter(request, filter)) return false;
      if (order === 'all') return true;
      const end = LocalAssetsMapper.assetRequestDateRange(request)?.end
        ?? LocalAssetsMapper.parseAssetRequestDate(request.requestedAtIso);
      return !!end && (end.getTime() < now) === (order === 'earlier');
    });
    const range = this.availabilityStatsRange(query.rangeStart, query.rangeEnd);
    const day = (date: Date) => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
    const total = (day(range.end) - day(range.start)) / 86_400_000 + 1;
    const { start, end, nextCursor } = pageBounds(total, query, 20);
    const records = Array.from({ length: end - start }, (_, i) => ({
      assetId: normalizedAssetId,
      ownerUserId: normalizedOwnerUserId,
      assetCapacity,
      date: order === 'earlier' ? UiDateUtils.addDays(range.end, -start - i) : UiDateUtils.addDays(range.start, start + i),
      requests: filteredRequests
    }));
    return { records, total, nextCursor };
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
      return LocalAssetsMapper.isPendingAssetRequest(request);
    }
    if (filter === 'borrowed-items') {
      return request.status === 'accepted' && request.requestKind !== 'manual';
    }
    if (filter === 'active-items') {
      return LocalAssetsMapper.isCommittedAssetRequest(request);
    }
    return true;
  }

  private availabilityBucketOrder(request: AssetRequestRecord): number {
    if (LocalAssetsMapper.isPendingAssetRequest(request)) {
      return 0;
    }
    if (request.status === 'accepted' && request.requestKind !== 'manual') {
      return 1;
    }
    return 2;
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

  private parseAvailabilityRangeBoundary(normalized: string, isEnd: boolean): Date | null {
    const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(normalized);
    const parsed = LocalAssetsMapper.parseAssetRequestDate(normalized);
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
}
