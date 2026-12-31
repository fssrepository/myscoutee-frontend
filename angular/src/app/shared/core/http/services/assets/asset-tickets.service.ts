import { AssetTicketBuilder } from '../../../base/builders/assets/asset-ticket.builder';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { environment } from '../../../../../../environments/environment';
import type * as AssetContracts from '../../../contracts/assets/asset.interface';
import type * as AppConstants from '../../../common/workspace-constants';
import { TicketOfflineCacheService } from '../../../base/services/platform/ticket-offline-cache.service';

@Injectable({
  providedIn: 'root'
})
export class HttpAssetTicketsService {
  private readonly http = inject(HttpClient);
  private readonly offlineCache = inject(TicketOfflineCacheService);
  private readonly apiBaseUrl = environment.apiBaseUrl ?? '/api';
  private readonly cachedPages = new Map<string, AssetContracts.AssetTicketPageResultDTO & { order: AppConstants.AssetTicketOrder }>();

  peekTicketCountByUser(userId: string): number {
    const id = userId.trim();
    if (!id) return 0;
    return this.cachedPages.get(id)?.items.length
      ?? this.offlineCache.readTicketPage(id, 'upcoming')?.items.length
      ?? this.offlineCache.readTicketPage(id, 'past')?.items.length
      ?? 0;
  }

  async queryTicketPage(query: AssetContracts.AssetTicketPageQueryDTO): Promise<AssetContracts.AssetTicketPageResultDTO> {
    const normalizedUserId = query.userId.trim();
    if (!normalizedUserId) {
      return {
        items: [],
        total: 0
      };
    }

    try {
      const response = await this.http
        .get<AssetContracts.AssetTicketPageResultDTO | null>(`${this.apiBaseUrl}/assets/tickets`, {
          params: new HttpParams()
            .set('userId', normalizedUserId)
            .set('page', String(Math.max(0, Math.trunc(Number(query.page) || 0))))
            .set('pageSize', String(Math.max(1, Math.trunc(Number(query.pageSize) || 1))))
            .set('order', query.order)
        })
        .toPromise();
      const rows = this.cloneRows(response?.items ?? []);
      const total = Number.isFinite(response?.total) ? Math.max(0, Math.trunc(Number(response?.total))) : rows.length;
      this.storePage(normalizedUserId, query.order, rows, total);
      return { items: this.cloneRows(rows), total };
    } catch {
      const cached = this.readPage(normalizedUserId, query.order);
      return AssetTicketBuilder.page(AssetTicketBuilder.index(cached?.items ?? [], query.order), query);
    }
  }

  async syncTickets(
    request: AssetContracts.AssetTicketSyncRequestDTO,
    signal?: AbortSignal
  ): Promise<AssetContracts.AssetTicketSyncResultDTO> {
    const normalizedUserId = request.userId.trim();
    if (!normalizedUserId || signal?.aborted) {
      return { upserts: [], removedIds: [], total: 0 };
    }
    try {
      const response = await firstValueFrom(this.http.post<AssetContracts.AssetTicketSyncResultDTO | null>(
        `${this.apiBaseUrl}/assets/tickets/sync`,
        {
          userId: normalizedUserId,
          order: request.order,
          limit: Math.max(1, Math.trunc(Number(request.limit) || 18)),
          knownItems: request.knownItems.map(item => ({
            id: `${item.id}`.trim(),
            revision: `${item.revision}`
          })),
          loadedTail: request.loadedTail
            ? {
                id: `${request.loadedTail.id}`.trim(),
                dateIso: `${request.loadedTail.dateIso}`.trim()
              }
            : null
        }
      ));
      if (signal?.aborted) {
        return { upserts: [], removedIds: [], total: 0 };
      }
      const result = {
        upserts: this.cloneRows(response?.upserts ?? []),
        removedIds: (response?.removedIds ?? []).map(id => `${id}`.trim()).filter(Boolean),
        total: Number.isFinite(response?.total) ? Math.max(0, Math.trunc(Number(response?.total))) : 0
      };
      this.applySyncCache(normalizedUserId, request.order, result);
      return {
        upserts: this.cloneRows(result.upserts),
        removedIds: [...result.removedIds],
        total: result.total
      };
    } catch {
      if (signal?.aborted) return { upserts: [], removedIds: [], total: 0 };
      const cached = this.readPage(normalizedUserId, request.order);
      if (!cached) return { upserts: [], removedIds: [], total: request.knownItems.length };
      const index = AssetTicketBuilder.index(cached.items, request.order);
      const partialTotal = cached.total > cached.items.length ? cached.total : undefined;
      return AssetTicketBuilder.sync(index, request, partialTotal);
    }
  }

  async validateTicket(
    request: AssetContracts.AssetTicketValidationRequestDTO
  ): Promise<AssetContracts.AssetTicketValidationDTO> {
    const response = await firstValueFrom(this.http.post<AssetContracts.AssetTicketValidationDTO>(
      `${this.apiBaseUrl}/assets/tickets/validate`,
      {
        code: request.code.trim(),
        userId: request.userId.trim()
      }
    ));
    if (!response) {
      throw new Error('Ticket validation returned an empty response.');
    }
    return response;
  }

  private readPage(userId: string, order: AppConstants.AssetTicketOrder) {
    // Realtime snapshots can replace the persisted page while the list is open.
    const page = this.offlineCache.readTicketPage(userId, order);
    if (page) return page;
    const cached = this.cachedPages.get(userId);
    return cached?.order === order ? cached : null;
  }

  private storePage(
    userId: string, order: AppConstants.AssetTicketOrder, items: AssetContracts.AssetTicketDTO[], total: number
  ): void {
    this.cachedPages.set(userId, { order, items, total });
    this.offlineCache.writeTicketPage(userId, order, { items, total });
  }

  private cloneRows(rows: readonly AssetContracts.AssetTicketDTO[]): AssetContracts.AssetTicketDTO[] {
    return rows.map(row => ({ ...row }));
  }

  private applySyncCache(
    userId: string,
    order: AppConstants.AssetTicketOrder,
    result: AssetContracts.AssetTicketSyncResultDTO
  ): void {
    const previous = this.cachedPages.get(userId);
    if (!result.removedIds.length && !result.upserts.length
        && previous?.order === order && previous.total === result.total) return;
    const cached = previous?.order === order ? previous : this.readPage(userId, order);
    const rows = new Map<string, AssetContracts.AssetTicketDTO>();
    cached?.items.forEach(row => rows.set(AssetTicketBuilder.identity(row), row));
    result.removedIds.forEach(id => rows.delete(id));
    result.upserts.forEach(row => rows.set(AssetTicketBuilder.identity(row), row));
    const index = AssetTicketBuilder.index(Array.from(rows.values()), order);
    this.storePage(userId, order, index.items, result.total);
  }
}
