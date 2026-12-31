import { requestWithAbort } from '@fssrepository/myscoutee-base/app/shared/core/http/request-lifecycle';
import { ActivityUtils } from '../../../base/activity-utils';
import type { ListQuery } from '@fssrepository/myscoutee-components';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { Observable } from 'rxjs';

import { environment } from '../../../../../../environments/environment';

import type { UserRateRecord } from '../../../local/source/entity/affinity/rate.entity';
import type { ActivitiesFeedFilters } from '../../../contracts';
import type {
  ActivityRateCounters,
  ActivityRateDTO,
  ActivityRatePageResultDTO,
  UserRateSyncPayloadDTO,
  UserRatesSyncRequestDTO,
  UserRatesSyncResponseDTO
} from '../../../contracts/common/activity.interface';
import type { UserRatesSyncResult } from '../../../contracts/common/activity.interface';
import type { IRatesService } from '../../../contracts/common/activity.interface';
import type { UserDto } from '../../../contracts/accounts/workspace-user.interface';
import { activityRateFilter, activityRatePage, countActivityRate, isSocialRate, resolveActivityRateOrder } from '../../../base/activity-rate-order';
import { BaseUserRatesMapper } from '../../../base/mappers';
import { RateOutboxRepository } from '../../../base/repositories/affinity/rate-outbox.repository';

class CachedRates {
  readonly byId = new Map<string, ActivityRateDTO>();
  readonly byTab = new Map<string, Map<string, ActivityRateDTO>>();

  set(row: ActivityRateDTO): void {
    const id = row.id.trim();
    if (!id) return;
    this.remove(id);
    const tab = this.tab(row);
    const rows = this.byTab.get(tab) ?? new Map<string, ActivityRateDTO>();
    const copy = { ...row };
    rows.set(id, copy);
    this.byTab.set(tab, rows);
    this.byId.set(id, copy);
  }

  remove(id: string): void {
    const old = this.byId.get(id);
    if (!old) return;
    this.byTab.get(this.tab(old))!.delete(id);
    this.byId.delete(id);
  }

  *items(tabs: readonly string[]): Iterable<ActivityRateDTO> {
    for (const tab of tabs) {
      const rows = this.byTab.get(tab);
      if (rows) yield* rows.values();
    }
  }

  clearTab(tab: string): void {
    this.byTab.get(tab)?.forEach((_, id) => this.byId.delete(id));
    this.byTab.delete(tab);
  }

  private tab(row: ActivityRateDTO): string {
    return `${row.mode}-${row.direction}:${isSocialRate(row)}`;
  }
}

@Injectable({
  providedIn: 'root'
})
export class HttpRatesService implements IRatesService {
  private static readonly USER_RATES_SYNC_ROUTE = '/user-rates/sync';
  private static readonly USER_RATES_ROUTE = '/activities/rates';
  private static readonly USER_RATES_PAGE_ROUTE = '/activities/rates/page';

  private readonly rateOutboxRepository = inject(RateOutboxRepository);
  private readonly http = inject(HttpClient);
  private readonly apiBaseUrl = environment.apiBaseUrl ?? '/api';
  private readonly cachedRatesByUserId = new Map<string, CachedRates>();

  private readonly cacheRevision = signal(0);

  peekRateCounters(userId: string, campaignId?: string | null): ActivityRateCounters {
    this.cacheRevision();
    const viewer = userId.trim();
    const counts: ActivityRateCounters = { regular: {}, social: {} };
    if (!viewer) return counts;
    const rows = this.cachedRatesByUserId.get(this.cacheKey(viewer, campaignId));
    rows?.byTab.forEach(tab => {
      const first = tab.values().next().value;
      if (first) countActivityRate(counts, first, tab.size);
    });
    const pending = this.rateOutboxRepository.queryPendingUserRateRecords();
    if (!pending.length) return counts;
    // Adjust only the queued votes and the suggestions they supersede.
    const removed = new Set<string>();
    const subtract = (id: string) => {
      const row = rows?.byId.get(id);
      if (row && !removed.has(id)) {
        removed.add(id);
        countActivityRate(counts, row, -1);
      }
    };
    for (const item of this.overlayPending(viewer, [], campaignId, pending)) {
      subtract(item.id);
      if (item.mode === 'individual' && item.scoreGiven > 0) subtract(`pair-received:${viewer}:${item.userId}`);
      countActivityRate(counts, item);
    }
    return counts;
  }

  peekRateItem(userId: string, id: string, campaignId?: string | null, suggestedPeerId?: string): ActivityRateDTO | null {
    const viewer = userId.trim();
    if (!viewer) return null;
    const cache = this.cachedRatesByUserId.get(this.cacheKey(viewer, campaignId));
    // A reply to a received pair is stored as the viewer's single vote by BaseUserRatesMapper.
    if (suggestedPeerId && !campaignId) {
      const key = `game-card:${viewer}:${suggestedPeerId}`;
      const reply = this.pendingRate(viewer, key) ?? cache?.byId.get(key);
      if (reply && reply.mode === 'individual' && reply.scoreGiven > 0) return { ...reply };
    }
    const item = this.pendingRate(viewer, id, campaignId) ?? cache?.byId.get(id);
    return item ? { ...item } : null;
  }

  private pendingRate(viewer: string, id: string, campaignId?: string | null): ActivityRateDTO | null {
    const record = this.rateOutboxRepository.peekPendingRate(id);
    return record && record.ownerUserId?.trim() === viewer && (record.campaignId ?? null) === (campaignId ?? null)
      ? BaseUserRatesMapper.toDto(record) : null;
  }

  peekRateItemsByUser(userId: string, campaignId?: string | null): ActivityRateDTO[] {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return [];
    }
    const rows = this.cachedRatesByUserId.get(this.cacheKey(normalizedUserId, campaignId));
    return this.mergePendingOutboxRateItems(normalizedUserId, rows?.byId.values() ?? [], campaignId);
  }

  async queryRateItemsByUser(userId: string, campaignId?: string | null): Promise<ActivityRateDTO[]> {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return [];
    }
    try {
      const response = await this.http
        .get<ActivityRateDTO[] | null>(`${this.apiBaseUrl}${HttpRatesService.USER_RATES_ROUTE}`, {
          params: campaignId ? new HttpParams().set('userId', normalizedUserId).set('campaignId', campaignId)
            : new HttpParams().set('userId', normalizedUserId)
        })
        .toPromise();
      const items = this.mergePendingOutboxRateItems(
        normalizedUserId,
        Array.isArray(response) ? response : [], campaignId
      );
      const cache = new CachedRates();
      items.forEach(item => cache.set(item));
      this.cachedRatesByUserId.set(this.cacheKey(normalizedUserId, campaignId), cache);
      this.cacheRevision.update(value => value + 1);
      return items;
    } catch {
      return this.peekRateItemsByUser(normalizedUserId, campaignId);
    }
  }

  async flushPendingUserRatesOutboxBatch(limit = 50): Promise<void> {
    const batch = this.rateOutboxRepository.queryPendingUserRatesOutbox(limit);
    if (batch.length === 0) {
      return;
    }
    const payloadRates: UserRateSyncPayloadDTO[] = [];
    const invalidRateIds: string[] = [];
    for (const { payload: rate, rateId } of batch) {
      const payload = rate && BaseUserRatesMapper.toSyncPayload(rate);
      if (payload) payloadRates.push(payload);
      else invalidRateIds.push(rate?.id || rateId);
    }
    const syncResult = await this.syncUserRatesBatch(payloadRates, invalidRateIds);
    // Keep acknowledged single votes visible when the delayed outbox drops them, until the next server read.
    const synced = new Set(syncResult.syncedRateIds);
    for (const { payload } of batch) {
      const owner = payload?.ownerUserId;
      if (!owner || payload.campaignId || payload.mode !== 'single' || !synced.has(payload.id)) continue;
      const cache = this.cachedRatesByUserId.get(this.cacheKey(owner));
      if (!cache) continue;
      const vote = BaseUserRatesMapper.toDto(payload);
      if (!vote) continue;
      if (vote.scoreGiven > 0) cache.remove(`pair-received:${owner}:${vote.userId}`);
      cache.set(vote);
      this.cacheRevision.update(value => value + 1);
    }
    this.rateOutboxRepository.applyUserRatesSyncResult(batch, syncResult);
  }

  async queryActivitiesRatePage(
    userId: string,
    query: ListQuery<ActivitiesFeedFilters>,
    signal?: AbortSignal
  ): Promise<ActivityRatePageResultDTO> {
    this.throwIfAborted(signal);
    try {
      await this.flushPendingUserRatesOutboxBatch();
    } catch {
      // Fall through to the mixed server/cache read below.
    }
    this.throwIfAborted(signal);
    const filter = activityRateFilter(query);
    const social = query.filters?.rateSocialBadgeEnabled;
    const tabs = social === undefined ? [`${filter}:false`, `${filter}:true`] : [`${filter}:${social}`];
    const [mode, direction] = filter.split('-') as ['individual' | 'pair', ActivityRateDTO['direction']];
    const order = resolveActivityRateOrder(query);
    let params = new HttpParams()
      .set('userId', userId)
      .set('mode', mode === 'pair' ? 'pair' : 'single')
      .set('direction', direction)
      .set('sort', order.sort)
      .set('limit', String(Math.max(1, Math.trunc(query.pageSize || 10))));
    if (social !== undefined) params = params.set('socialBadgeEnabled', String(social));
    if (query.filters?.campaignId) params = params.set('campaignId', query.filters.campaignId);
    params = params.set('secondaryFilter', order.secondaryFilter);
    if (query.cursor) {
      params = params.set('cursor', query.cursor);
    }
    if (query.rangeStart) {
      params = params.set('rangeStartIso', query.rangeStart);
    }
    if (query.rangeEnd) {
      params = params.set('rangeEndIso', query.rangeEnd);
    }

    try {
      const response = await this.requestWithAbort(
        this.http.get<{
          items?: ActivityRateDTO[] | null;
          total?: number | null;
          nextCursor?: string | null;
          users?: UserDto[] | null;
          gameCounter?: number | null;
          rateCounters?: ActivityRatePageResultDTO['rateCounters'];
        } | null>(`${this.apiBaseUrl}${HttpRatesService.USER_RATES_PAGE_ROUTE}`, { params }),
        signal
      );

      this.throwIfAborted(signal);
      const page = {
        rateCounters: response?.rateCounters,
        items: Array.isArray(response?.items) ? response.items.map(item => ({ ...item })) : [],
        total: Number.isFinite(response?.total) ? Math.max(0, Math.trunc(Number(response?.total))) : 0,
        nextCursor: typeof response?.nextCursor === 'string' && response.nextCursor.trim().length > 0
          ? response.nextCursor.trim()
          : null,
        users: Array.isArray(response?.users) ? response.users.map(user => this.cloneUser(user)) : [],
        gameCounter: Number.isFinite(response?.gameCounter)
          ? Math.max(0, Math.trunc(Number(response?.gameCounter)))
          : undefined
      };
      const key = this.cacheKey(userId.trim(), query.filters?.campaignId);
      const cache = this.cachedRatesByUserId.get(key) ?? new CachedRates();
      if (!query.cursor && !query.rangeStart && !query.rangeEnd) tabs.forEach(tab => cache.clearTab(tab));
      page.items.forEach(row => cache.set(row));
      this.cachedRatesByUserId.set(key, cache);
      this.cacheRevision.update(value => value + 1);
      return page;
    } catch (error) {
      if (this.isAbortError(error)) {
        throw error;
      }
      const owner = userId.trim();
      const campaignId = query.filters?.campaignId;
      const cached = this.cachedRatesByUserId.get(this.cacheKey(owner, campaignId));
      const pending = this.rateOutboxRepository.queryPendingUserRateRecords();
      const items = cached?.items(tabs) ?? [];
      const limit = Math.max(1, Math.trunc(Number(query.pageSize) || 10));
      const page = activityRatePage(pending.length ? this.overlayPending(owner, items, campaignId, pending) : items, {
        ownerUserId: owner, mode: mode === 'pair' ? 'pair' : 'single', displayDirection: direction,
        socialBadgeEnabled: social, ...order,
        limit, cursor: query.cursor, offset: Math.max(0, Math.trunc(Number(query.page) || 0)) * limit,
        rangeStartIso: query.rangeStart, rangeEndIso: query.rangeEnd
      });
      // A reconnect must be able to resume from an offline page using the server cursor format.
      return { ...page, users: [], nextCursor: page.nextCursor ? JSON.stringify({ id: page.nextCursor }) : null };
    }
  }

  private requestWithAbort<T>(request$: Observable<T>, signal?: AbortSignal): Promise<T> {
    return requestWithAbort(request$, signal);
  }

  private throwIfAborted(signal?: AbortSignal): void {
    if (signal?.aborted) {
      throw this.createAbortError();
    }
  }

  private createAbortError(): Error {
    const error = new Error('Request aborted.');
    error.name = 'AbortError';
    return error;
  }

  private cacheKey(userId: string, campaignId?: string | null): string {
    return JSON.stringify([userId, campaignId || null]);
  }

  private mergePendingOutboxRateItems(userId: string, items: Iterable<ActivityRateDTO>, campaignId?: string | null): ActivityRateDTO[] {
    return this.overlayPending(userId, items, campaignId, this.rateOutboxRepository.queryPendingUserRateRecords())
      .sort((left, right) => right.happenedAt.localeCompare(left.happenedAt) || left.id.localeCompare(right.id));
  }

  private overlayPending(normalizedUserId: string, items: Iterable<ActivityRateDTO>, campaignId: string | null | undefined,
    records: readonly UserRateRecord[]): ActivityRateDTO[] {
    const itemsById = new Map<string, ActivityRateDTO>();
    for (const item of items) {
      const normalizedId = item.id.trim();
      if (!normalizedId) {
        continue;
      }
      itemsById.set(normalizedId, { ...item });
    }
    const rated = new Set<string>();
    for (const record of records) {
      if (record.ownerUserId?.trim() !== normalizedUserId || (record.campaignId ?? null) !== (campaignId ?? null)) {
        continue;
      }
      const item = BaseUserRatesMapper.toDto(record);
      if (!item?.id?.trim()) {
        continue;
      }
      if (item.mode === 'individual' && item.scoreGiven > 0) rated.add(item.userId);
      itemsById.set(item.id.trim(), { ...item });
    }
    return [...itemsById.values()]
      .filter(item => item.mode !== 'pair' || item.direction !== 'received' || !rated.has(item.userId));
  }

  private isAbortError(error: unknown): boolean {
    return error instanceof Error && error.name === 'AbortError';
  }

  private cloneUser(user: UserDto): UserDto { return ActivityUtils.cloneUser(user); }

  private async syncUserRatesBatch(
    rates: readonly UserRateSyncPayloadDTO[],
    invalidRateIds: readonly string[]
  ): Promise<UserRatesSyncResult> {
    if (rates.length === 0) {
      return {
        syncedRateIds: [],
        failedRateIds: this.dedupeIds(invalidRateIds),
        error: 'No valid user rates to sync'
      };
    }
    try {
      const response = await this.http
        .post<UserRatesSyncResponseDTO | null>(
          `${this.apiBaseUrl}${HttpRatesService.USER_RATES_SYNC_ROUTE}`,
          { rates: rates.map(rate => ({ ...rate })) } satisfies UserRatesSyncRequestDTO
        )
        .toPromise();
      if (!response) {
        return {
          syncedRateIds: [],
          failedRateIds: this.dedupeIds([...rates.map(rate => rate.id), ...invalidRateIds]),
          error: 'Empty sync response'
        };
      }
      const synced = Array.isArray(response.syncedRateIds) ? response.syncedRateIds : [];
      const failed = Array.isArray(response.failedRateIds) ? response.failedRateIds : [];
      return {
        syncedRateIds: this.dedupeIds(synced),
        failedRateIds: this.dedupeIds([...failed, ...invalidRateIds]),
        error: null
      };
    } catch {
      return {
        syncedRateIds: [],
        failedRateIds: this.dedupeIds([...rates.map(rate => rate.id), ...invalidRateIds]),
        error: 'User rates sync request failed'
      };
    }
  }

  private dedupeIds(ids: readonly string[]): string[] {
    return [...new Set(ids
      .map(id => `${id ?? ''}`.trim())
      .filter(id => id.length > 0))];
  }
}
