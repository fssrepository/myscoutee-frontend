import { AssetAvailabilityStatQuery } from '../../../contracts/assets/asset.interface';
import { AssetOccupancyPageQuery } from '../../../contracts/assets/asset.interface';
import { requestWithAbort } from '@fssrepository/myscoutee-base/app/shared/core/http/request-lifecycle';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';

import { environment } from '../../../../../../environments/environment';
import { AssetCardBuilder } from '../../../base/builders';
import { RouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/route-delay.service';
import { AssetDto } from '../../../contracts';
import type * as AppDTOs from '../../../contracts';
import * as AppConstants from '../../../common/workspace-constants';
@Injectable({
  providedIn: 'root'
})
export class HttpAssetsService {

  private availabilityParams(query: AssetOccupancyPageQuery | AssetAvailabilityStatQuery, userId: string, defaultOrder: string, includeDate = false): HttpParams {
    let params = new HttpParams().set('userId', userId);
    if (includeDate)
      params = params.set('dateIso', String((query as AssetOccupancyPageQuery).dateIso ?? '').trim());
    return params.set('rangeStart', String(query.rangeStart ?? '').trim()).set('rangeEnd', String(query.rangeEnd ?? '').trim()).set('filter', String(query.filter ?? 'all').trim()).set('order', String(query.order ?? defaultOrder).trim()).set('page', String(Math.max(0, Math.trunc(Number(query.page) || 0)))).set('pageSize', String(Math.max(1, Math.trunc(Number(query.pageSize) || 1)))).set('cursor', String(query.cursor ?? '').trim());
  }

  private static readonly ASSET_AVAILABILITY_ROUTE = '/assets/availability';
  private readonly http = inject(HttpClient);
  private readonly routeDelay = inject(RouteDelayService);
  private readonly apiBaseUrl = environment.apiBaseUrl ?? '/api';
  private readonly cachedAssetsByUserId = new Map<string, Map<string, AppDTOs.AssetDTO>>();
  private readonly inflightAssetsByUserId = new Map<string, Promise<AppDTOs.AssetDTO[]>>();

  peekOwnedAssetsByUser(userId: string): AppDTOs.AssetDTO[] {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return [];
    }
    const cards = this.cachedAssetsByUserId.get(normalizedUserId);
    return cards ? this.cloneCards(Array.from(cards.values()).reverse()) : [];
  }

  peekOwnedAssetById(userId: string, assetId: string): AppDTOs.AssetDTO | null {
    const normalizedAssetId = assetId.trim();
    if (!normalizedAssetId) {
      return null;
    }
    const card = this.cachedAssetsByUserId.get(userId.trim())?.get(normalizedAssetId);
    return card ? AssetDto.clone(card) : null;
  }

  async queryOwnedAssetsByUser(userId: string): Promise<AppDTOs.AssetDTO[]> {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return [];
    }
    let request = this.inflightAssetsByUserId.get(normalizedUserId);
    if (!request) {
      request = this.fetchOwnedAssetsByUser(normalizedUserId)
        .catch(() => this.peekOwnedAssetsByUser(normalizedUserId))
        .finally(() => this.inflightAssetsByUserId.delete(normalizedUserId));
      this.inflightAssetsByUserId.set(normalizedUserId, request);
    }
    return this.cloneCards(await request);
  }

  async loadOwnedAssetDetailById(
    userId: string,
    assetId: string,
    scope?: AppDTOs.AssetDetailLoadScopeDTO
  ): Promise<AppDTOs.AssetDetailDTO | null> {
    const normalizedUserId = userId.trim();
    const normalizedAssetId = assetId.trim();
    if (!normalizedUserId || !normalizedAssetId) {
      return null;
    }
    try {
      let params = new HttpParams().set('userId', normalizedUserId);
      if (scope) {
        params = params
          .set('eventId', scope.eventId.trim())
          .set('subEventId', scope.subEventId.trim());
      }
      const response = await this.http
        .get<AppDTOs.AssetDetailDTO | null>(`${this.apiBaseUrl}/assets/${encodeURIComponent(normalizedAssetId)}`, {
          params
        })
        .toPromise();
      if (response?.id?.trim() !== normalizedAssetId) return null;
      const detail = this.normalizeDetail(response);
      if (detail) {
        this.cacheCard(normalizedUserId, detail);
      }
      return detail;
    } catch {
      return null;
    }
  }

  async queryVisibleAssets(query: AppDTOs.AssetExploreQueryDTO): Promise<AppDTOs.AssetDTO[]> {
    const normalizedUserId = query.userId.trim();
    if (!normalizedUserId) {
      return [];
    }
    try {
      const response = await this.http
        .get<AppDTOs.AssetDTO[] | null>(`${this.apiBaseUrl}/assets/explore`, {
          params: new HttpParams()
            .set('userId', normalizedUserId)
            .set('type', query.type)
            .set('category', `${query.category ?? ''}`.trim())
            .set('startAtIso', `${query.startAtIso ?? ''}`.trim())
            .set('endAtIso', `${query.endAtIso ?? ''}`.trim())
        })
        .toPromise();
      return this.normalizeCards(Array.isArray(response) ? response : []);
    } catch {
      return [];
    }
  }

  async queryVisibleAssetsPage(query: AppDTOs.AssetExplorePageQueryDTO): Promise<AppDTOs.AssetExplorePageResultDTO> {
    const normalizedUserId = query.userId.trim();
    if (!normalizedUserId) {
      return {
        items: [],
        total: 0,
        nextCursor: null
      };
    }
    const page = Math.max(0, Math.trunc(Number(query.page) || 0));
    const pageSize = Math.max(1, Math.trunc(Number(query.pageSize) || 1));
    try {
      const response = await this.http
        .get<AppDTOs.AssetDTO[] | AppDTOs.AssetExplorePageResultDTO | null>(`${this.apiBaseUrl}/assets/explore`, {
          params: new HttpParams()
            .set('userId', normalizedUserId)
            .set('type', query.type)
            .set('category', `${query.category ?? ''}`.trim())
            .set('startAtIso', `${query.startAtIso ?? ''}`.trim())
            .set('endAtIso', `${query.endAtIso ?? ''}`.trim())
            .set('page', `${page}`)
            .set('pageSize', `${pageSize}`)
            .set('order', `${query.order ?? 'availability'}`.trim())
            .set('cursor', `${query.cursor ?? ''}`.trim())
        })
        .toPromise();
      if (Array.isArray(response)) {
        const items = this.normalizeCards(response);
        return {
          items,
          total: items.length,
          nextCursor: null,
          checkoutResultStates: undefined
        };
      }
      const items = this.normalizeCards(response?.items ?? []);
      return {
        items,
        total: Number.isFinite(response?.total)
          ? Math.max(0, Math.trunc(Number(response?.total)))
          : items.length,
        nextCursor: typeof response?.nextCursor === 'string' && response.nextCursor.trim().length > 0
          ? response.nextCursor
          : null,
        checkoutResultStates: response?.checkoutResultStates
          ? { ...response.checkoutResultStates }
          : undefined
      };
    } catch (error) {
      if (this.isAbortError(error)) {
        throw error;
      }
      return {
        items: [],
        total: 0,
        nextCursor: null
      };
    }
  }

  async loadOccupancyByAssetId(query: AssetOccupancyPageQuery, options: {
    signal?: AbortSignal;
  } = {}): Promise<AppDTOs.AssetOccupancyPageResultDTO> {
    const normalizedUserId = query.userId.trim();
    const normalizedAssetId = query.assetId.trim();
    if (!normalizedUserId || !normalizedAssetId) {
      return {
        items: [],
        total: 0,
        nextCursor: null
      };
    }
    try {
      const response = await this.routeDelay.withRequestTimeout(HttpAssetsService.ASSET_AVAILABILITY_ROUTE, this.requestWithAbort(this.http.get<AppDTOs.AssetOccupancyPageResultDTO | null>(`${this.apiBaseUrl}/assets/${encodeURIComponent(normalizedAssetId)}/availability`, {
        params: this.availabilityParams(query, normalizedUserId, 'later', true)
      }), options.signal), 'Asset availability request timed out.');
      return this.normalizeOccupancyPage(response);
    }
    catch (error) {
      if (this.isAbortError(error)) {
        throw error;
      }
      return {
        items: [],
        total: 0,
        nextCursor: null
      };
    }
  }

  async loadStatByAssetId(query: AssetAvailabilityStatQuery, options: {
    signal?: AbortSignal;
  } = {}): Promise<AppDTOs.AssetOccupancyStatsPageResultDTO> {
    const normalizedUserId = query.userId.trim();
    const normalizedAssetId = query.assetId.trim();
    if (!normalizedUserId || !normalizedAssetId) {
      return {
        items: [],
        total: 0,
        nextCursor: null
      };
    }
    try {
      const response = await this.routeDelay.withRequestTimeout(HttpAssetsService.ASSET_AVAILABILITY_ROUTE, this.requestWithAbort(this.http.get<AppDTOs.AssetOccupancyStatsPageResultDTO | null>(`${this.apiBaseUrl}/assets/${encodeURIComponent(normalizedAssetId)}/availability/stats`, {
        params: this.availabilityParams(query, normalizedUserId, '', false)
      }), options.signal), 'Asset availability stats request timed out.');
      return this.normalizeOccupancyStatsPage(response);
    }
    catch (error) {
      if (this.isAbortError(error)) throw error;
      return {
        items: [],
        total: 0,
        nextCursor: null
      };
    }
  }

  async saveOwnedAsset(userId: string, asset: AppDTOs.AssetDetailDTO): Promise<AppDTOs.AssetDTO> {
    const normalizedUserId = userId.trim();
    const normalizedDetail = this.normalizeDetail(asset);
    if (!normalizedUserId || !normalizedDetail) {
      throw new Error('A valid asset and owner are required.');
    }
    const response = await this.http
      .post<AppDTOs.AssetDTO | null>(`${this.apiBaseUrl}/assets/upsert`, {
        userId: normalizedUserId,
        asset: normalizedDetail
      })
      .toPromise();
    const savedAsset = this.normalizeCard(response);
    if (!savedAsset) {
      throw new Error('The asset request was not accepted by the server.');
    }
    this.cacheCard(normalizedUserId, savedAsset);
    return AssetDto.clone(savedAsset);
  }

  async saveOwnedAssetRequests(
    userId: string,
    assetId: string,
    requests: readonly AppDTOs.AssetMemberRequestDTO[]
  ): Promise<AppDTOs.AssetDTO> {
    const normalizedUserId = userId.trim();
    const normalizedAssetId = assetId.trim();
    if (!normalizedUserId || !normalizedAssetId) {
      throw new Error('A valid asset and owner are required.');
    }
    const response = await this.http
      .post<AppDTOs.AssetDTO | null>(`${this.apiBaseUrl}/assets/requests`, {
        userId: normalizedUserId,
        assetId: normalizedAssetId,
        requests: this.normalizeRequests(requests)
      })
      .toPromise();
    return this.savedRequestCard(normalizedUserId, normalizedAssetId, response);
  }

  async saveOwnedAssetRequestBatch(userId: string, cards: readonly AppDTOs.AssetDTO[]): Promise<PromiseSettledResult<AppDTOs.AssetDTO>[]> {
    const owner = userId.trim();
    const changes = cards.map(card => ({
      userId: owner, assetId: card.id.trim(), requests: this.normalizeRequests(card.requests)
    }));
    const response = await this.http.post<(AppDTOs.AssetDTO | null)[]>(
      `${this.apiBaseUrl}/assets/requests`, changes, { params: { batch: true } }
    ).toPromise();
    return changes.map(({ assetId }, index) => {
      try {
        return { status: 'fulfilled', value: this.savedRequestCard(owner, assetId, response?.[index]) };
      } catch (reason) {
        return { status: 'rejected', reason };
      }
    });
  }

  private savedRequestCard(userId: string, assetId: string, response: AppDTOs.AssetDTO | null | undefined): AppDTOs.AssetDTO {
    const savedAsset = this.normalizeCard(response);
    if (savedAsset?.id !== assetId) {
      throw new Error('The asset requests were not accepted by the server.');
    }
    this.cacheCard(userId, savedAsset);
    return AssetDto.clone(savedAsset);
  }

  async applyMemberStatusChange(
    request: AppDTOs.AssetMemberStatusChangeRequestDTO
  ): Promise<AppDTOs.AssetMemberStatusChangeDTO | null> {
    const assetId = request.assetId.trim();
    const eventId = request.eventId.trim();
    const subEventId = request.subEventId.trim();
    const actorUserId = request.actorUserId.trim();
    if (!assetId || !eventId || !subEventId || !actorUserId) {
      return null;
    }
    const response = await this.http
      .post<AppDTOs.AssetMemberStatusChangeDTO | null>(`${this.apiBaseUrl}/assets/members/action`, {
        ...request,
        assetId,
        eventId,
        subEventId,
        actorUserId
      })
      .toPromise();
    if (
      !response
      || response.assetId?.trim() !== assetId
      || response.eventId?.trim() !== eventId
      || response.subEventId?.trim() !== subEventId
      || response.userId?.trim() !== actorUserId
      || !AppConstants.ACTIVITY_MEMBER_STATUSES.includes(response.status)
    ) {
      return null;
    }
    return {
      ...response,
      previousStatus: response.previousStatus
        && AppConstants.ACTIVITY_MEMBER_STATUSES.includes(response.previousStatus)
        ? response.previousStatus
        : null,
      acceptedMemberDelta: Math.trunc(Number(response.acceptedMemberDelta) || 0),
      pendingMemberDelta: Math.trunc(Number(response.pendingMemberDelta) || 0),
      resourceAssignmentRemoved: response.resourceAssignmentRemoved === true,
      paymentTotals: response.paymentTotals
        ? {
            outgoing: { ...(response.paymentTotals.outgoing ?? {}) },
            incoming: { ...(response.paymentTotals.incoming ?? {}) },
            all: { ...(response.paymentTotals.all ?? {}) }
          }
        : null
    };
  }

  async deleteOwnedAsset(userId: string, assetId: string): Promise<void> {
    const normalizedUserId = userId.trim();
    const normalizedAssetId = assetId.trim();
    if (!normalizedUserId || !normalizedAssetId) {
      return;
    }
    await this.http.post(`${this.apiBaseUrl}/assets/delete`, {
      userId: normalizedUserId,
      assetId: normalizedAssetId
    }).toPromise();
    this.cachedAssetsByUserId.get(normalizedUserId)?.delete(normalizedAssetId);
  }

  async leaveOwnedAsset(userId: string, assetId: string): Promise<AppDTOs.AssetDTO | null> {
    const normalizedUserId = userId.trim();
    const normalizedAssetId = assetId.trim();
    if (!normalizedUserId || !normalizedAssetId) {
      return null;
    }
    try {
      const response = await this.http
        .post<AppDTOs.AssetDTO | null>(`${this.apiBaseUrl}/assets/leave-ownership`, {
          userId: normalizedUserId,
          assetId: normalizedAssetId
        })
        .toPromise();
      const normalized = this.normalizeCard(response);
      if (normalized?.id !== normalizedAssetId || normalized.status !== 'UR') {
        return null;
      }
      this.cachedAssetsByUserId.get(normalizedUserId)?.delete(normalizedAssetId);
      return AssetDto.clone(normalized);
    } catch {
      return null;
    }
  }

  async takeOverOwnedAsset(userId: string, assetId: string): Promise<AppDTOs.AssetDTO | null> {
    const normalizedUserId = userId.trim();
    const normalizedAssetId = assetId.trim();
    if (!normalizedUserId || !normalizedAssetId) {
      return null;
    }
    try {
      const response = await this.http
        .post<AppDTOs.AssetDTO | null>(`${this.apiBaseUrl}/assets/take-over`, {
          userId: normalizedUserId,
          assetId: normalizedAssetId
        })
        .toPromise();
      const normalized = this.normalizeCard(response);
      if (normalized?.id !== normalizedAssetId || normalized.status === 'UR' || normalized.ownerReleasedAtIso) {
        return null;
      }
      this.cacheCard(normalizedUserId, normalized);
      return AssetDto.clone(normalized);
    } catch {
      return null;
    }
  }

  async makeAssetManager(userId: string, assetId: string, targetUserId: string): Promise<AppDTOs.AssetDTO | null> {
    const normalizedUserId = userId.trim();
    const normalizedAssetId = assetId.trim();
    const normalizedTargetUserId = targetUserId.trim();
    if (!normalizedUserId || !normalizedAssetId || !normalizedTargetUserId) {
      return null;
    }
    try {
      const response = await this.http
        .post<AppDTOs.AssetDTO | null>(`${this.apiBaseUrl}/assets/make-manager`, {
          userId: normalizedUserId,
          assetId: normalizedAssetId,
          targetUserId: normalizedTargetUserId
        })
        .toPromise();
      const normalized = this.normalizeCard(response);
      if (normalized?.id !== normalizedAssetId) {
        return null;
      }
      this.cacheCard(normalizedUserId, normalized);
      return AssetDto.clone(normalized);
    } catch {
      return null;
    }
  }

  async revokeAssetManager(userId: string, assetId: string, targetUserId: string): Promise<AppDTOs.AssetDTO | null> {
    const normalizedUserId = userId.trim();
    const normalizedAssetId = assetId.trim();
    const normalizedTargetUserId = targetUserId.trim();
    if (!normalizedUserId || !normalizedAssetId || !normalizedTargetUserId) {
      return null;
    }
    try {
      const response = await this.http.post<AppDTOs.AssetDTO | null>(`${this.apiBaseUrl}/assets/revoke-manager`, {
        userId: normalizedUserId,
        assetId: normalizedAssetId,
        targetUserId: normalizedTargetUserId
      }).toPromise();
      const normalized = this.normalizeCard(response);
      if (normalized?.id !== normalizedAssetId) {
        return null;
      }
      this.cacheCard(normalizedUserId, normalized);
      return AssetDto.clone(normalized);
    } catch {
      return null;
    }
  }

  private async fetchOwnedAssetsByUser(userId: string): Promise<AppDTOs.AssetDTO[]> {
    const response = await this.http
      .get<AppDTOs.AssetDTO[] | null>(`${this.apiBaseUrl}/assets`, {
        params: new HttpParams().set('userId', userId)
      })
      .toPromise();
    const cards = this.normalizeCards(Array.isArray(response) ? response : []);
    this.cacheCards(userId, cards);
    return cards;
  }

  // Store oldest first so insertion is constant time and full reads still show new cards first.
  private cacheCards(userId: string, cards: readonly AppDTOs.AssetDTO[]): void {
    const cache = new Map<string, AppDTOs.AssetDTO>();
    cards.reduceRight((index, card) => index.set(card.id, AssetDto.clone(card)), cache);
    this.cachedAssetsByUserId.set(userId, cache);
  }

  private cacheCard(userId: string, card: AppDTOs.AssetDTO | AppDTOs.AssetDetailDTO): void {
    const cache = this.cachedAssetsByUserId.get(userId) ?? new Map<string, AppDTOs.AssetDTO>();
    const summary = AssetDto.clone(card);
    if ('details' in card) summary.priceLabel = AssetCardBuilder.assetPriceLabel(card);
    cache.set(card.id, summary);
    this.cachedAssetsByUserId.set(userId, cache);
  }

  private cloneCards(cards: readonly AppDTOs.AssetDTO[]): AppDTOs.AssetDTO[] {
    return AssetCardBuilder.cloneCards(cards);
  }

  private normalizeCards(cards: readonly (AppDTOs.AssetDTO | AppDTOs.AssetDetailDTO)[]): AppDTOs.AssetDTO[] {
    return cards
      .map(card => this.normalizeCard(card))
      .filter((card): card is AppDTOs.AssetDTO => Boolean(card));
  }

  private normalizeCard(
    card: AppDTOs.AssetDTO | AppDTOs.AssetDetailDTO | null | undefined
  ): AppDTOs.AssetDTO | null {
    if (!card) return null;
    const heading = AssetCardBuilder.normalizeHeading(card);
    if (!heading) return null;
    return {
      ...heading,
      description: this.assetDescription(card),
      imageUrl: card?.imageUrl?.trim() ?? '',
      sourceLink: card?.sourceLink?.trim() ?? '',
      locationLabel: this.assetLocationLabel(card, heading.type),
      priceLabel: AssetCardBuilder.assetPriceLabel(card),
      policiesEnabled: AssetCardBuilder.assetPoliciesEnabled(card),
      policyCount: this.assetPolicyCount(card),
      visibility: card?.visibility === 'Friends only'
        ? 'Friends only'
        : card?.visibility === 'Invitation only'
          ? 'Invitation only'
          : 'Public',
      status: this.normalizeAssetStatus(card?.status),
      moderationStatus: card?.moderationStatus ?? null,
      ...AssetCardBuilder.normalizeOwnership(card),
      requests: this.normalizeRequests(card.requests),
      metrics: this.assetRequestMetrics(card.metrics)
    };
  }

  private normalizeBorrowWindow(
    window: AppDTOs.AssetBorrowWindowDTO | null | undefined
  ): AppDTOs.AssetBorrowWindowDTO | null { return AssetCardBuilder.normalizeBorrowWindow(window); }

  private normalizeDetail(card: AppDTOs.AssetDetailDTO | null | undefined): AppDTOs.AssetDetailDTO | null {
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
      moderationStatus: card?.moderationStatus ?? null,
      ...AssetCardBuilder.normalizeOwnership(card),
      borrowWindow: this.normalizeBorrowWindow(card?.borrowWindow),
      requests,
      metrics: this.assetRequestMetrics(card?.metrics)
    };
  }

  private normalizeRequests(requests: readonly AppDTOs.AssetMemberRequestDTO[] | null | undefined): AppDTOs.AssetMemberRequestDTO[] {
    return Array.isArray(requests)
      ? requests
        .map(request => ({
          ...AssetCardBuilder.normalizeRequestIdentity(request),
          booking: request?.booking
            ? {
                eventId: `${request.booking.eventId ?? ''}`.trim() || undefined,
                eventTitle: `${request.booking.eventTitle ?? ''}`.trim() || undefined,
                subEventId: `${request.booking.subEventId ?? ''}`.trim() || undefined,
                subEventTitle: `${request.booking.subEventTitle ?? ''}`.trim() || undefined,
                slotKey: `${request.booking.slotKey ?? ''}`.trim() || undefined,
                slotLabel: `${request.booking.slotLabel ?? ''}`.trim() || undefined,
                timeframe: `${request.booking.timeframe ?? ''}`.trim() || undefined,
                startAtIso: `${request.booking.startAtIso ?? ''}`.trim() || undefined,
                endAtIso: `${request.booking.endAtIso ?? ''}`.trim() || undefined,
                quantity: Number.isFinite(Number(request.booking.quantity))
                  ? Math.max(1, Math.trunc(Number(request.booking.quantity)))
                  : null,
                totalAmount: request.booking.totalAmount != null
                  && Number.isFinite(Number(request.booking.totalAmount))
                  ? Math.max(0, Number(request.booking.totalAmount))
                  : null,
                previousTotalAmount: request.booking.previousTotalAmount != null
                  && Number.isFinite(Number(request.booking.previousTotalAmount))
                  ? Math.max(0, Number(request.booking.previousTotalAmount))
                  : null,
                currency: `${request.booking.currency ?? ''}`.trim() || undefined,
                paymentSessionId: `${request.booking.paymentSessionId ?? ''}`.trim() || null,
                inventoryApplied: request.booking.inventoryApplied === true ? true : null,
                acceptedPolicyIds: Array.isArray(request.booking.acceptedPolicyIds)
                  ? request.booking.acceptedPolicyIds.map((item: string) => `${item ?? ''}`.trim()).filter((item: string) => item.length > 0)
                  : []
              }
            : null
        }))
        .filter(request => request.id.length > 0)
      : [];
  }

  private assetRequestMetrics(
    metrics: AppDTOs.AssetRequestMetricsDTO | null | undefined
  ): AppDTOs.AssetRequestMetricsDTO {
    const normalized = AssetDto.cloneMetrics(metrics);
    if (normalized) {
      return normalized;
    }
    return {
      allItems: 0,
      activeItems: 0,
      assignedItems: 0,
      borrowedItems: 0,
      pendingItems: 0
    };
  }

  private assetDescription(card: AppDTOs.AssetDTO | AppDTOs.AssetDetailDTO): string {
    return ('description' in card ? card.description : card.details)?.trim() ?? '';
  }

  private assetLocationLabel(card: AppDTOs.AssetDTO | AppDTOs.AssetDetailDTO, type: AppConstants.AssetType): string { return AssetCardBuilder.assetLocationLabel(card, type); }

  private assetPolicyCount(card: AppDTOs.AssetDTO | AppDTOs.AssetDetailDTO): number { return AssetCardBuilder.assetPolicyCount(card); }

  private normalizeOccupancyPage(
    response: AppDTOs.AssetOccupancyPageResultDTO | null | undefined
  ): AppDTOs.AssetOccupancyPageResultDTO {
    const items = Array.isArray(response?.items)
      ? response.items
        .map(row => this.normalizeOccupancyRow(row))
        .filter((row): row is AppDTOs.AssetOccupancyRowDTO => Boolean(row))
      : [];
    return {
      items,
      total: Number.isFinite(response?.total)
        ? Math.max(0, Math.trunc(Number(response?.total)))
        : items.length,
      nextCursor: typeof response?.nextCursor === 'string' && response.nextCursor.trim().length > 0
        ? response.nextCursor
        : null
    };
  }

  private normalizeOccupancyStatsPage(
    response: AppDTOs.AssetOccupancyStatsPageResultDTO | null | undefined
  ): AppDTOs.AssetOccupancyStatsPageResultDTO {
    const items = Array.isArray(response?.items)
      ? response.items
        .map(row => this.normalizeOccupancyStat(row))
        .filter((row): row is AppDTOs.AssetOccupancyStatDTO => Boolean(row))
      : [];
    return {
      items,
      total: Number.isFinite(response?.total)
        ? Math.max(0, Math.trunc(Number(response?.total)))
        : items.length,
      nextCursor: typeof response?.nextCursor === 'string' && response.nextCursor.trim().length > 0
        ? response.nextCursor
        : null
    };
  }

  private normalizeOccupancyStat(
    row: AppDTOs.AssetOccupancyStatDTO | null | undefined
  ): AppDTOs.AssetOccupancyStatDTO | null {
    const id = `${row?.id ?? ''}`.trim();
    const assetId = `${row?.assetId ?? ''}`.trim();
    const dateIso = `${row?.dateIso ?? ''}`.trim();
    if (!id || !assetId || !dateIso) {
      return null;
    }
    return {
      id,
      assetId,
      ownerUserId: `${row?.ownerUserId ?? ''}`.trim(),
      dateIso,
      startAtIso: `${row?.startAtIso ?? ''}`.trim(),
      endAtIso: `${row?.endAtIso ?? ''}`.trim(),
      occupied: Math.max(0, Math.trunc(Number(row?.occupied) || 0)),
      capacity: Math.max(0, Math.trunc(Number(row?.capacity) || 0)),
      pendingCount: Math.max(0, Math.trunc(Number(row?.pendingCount) || 0)),
      pendingQuantity: Math.max(0, Math.trunc(Number(row?.pendingQuantity) || 0)),
      itemCount: Math.max(0, Math.trunc(Number(row?.itemCount) || 0))
    };
  }

  private normalizeOccupancyRow(
    row: AppDTOs.AssetOccupancyRowDTO | null | undefined
  ): AppDTOs.AssetOccupancyRowDTO | null {
    const id = `${row?.id ?? ''}`.trim();
    const assetId = `${row?.assetId ?? ''}`.trim();
    if (!id || !assetId) {
      return null;
    }
    return {
      id,
      assetId,
      workspaceGroupId: row?.workspaceGroupId,
      workspaceGroupName: row?.workspaceGroupName,
      ownerUserId: `${row?.ownerUserId ?? ''}`.trim(),
      userId: `${row?.userId ?? ''}`.trim(),
      isManager: row?.isManager === true || (row?.menuActions ?? []).includes('revokeManager'),
      dateIso: `${row?.dateIso ?? ''}`.trim(),
      startAtIso: `${row?.startAtIso ?? ''}`.trim() || undefined,
      endAtIso: `${row?.endAtIso ?? ''}`.trim() || undefined,
      title: `${row?.title ?? ''}`.trim(),
      subtitle: `${row?.subtitle ?? ''}`.trim() || undefined,
      detail: `${row?.detail ?? ''}`.trim() || undefined,
      scheduleLabel: `${row?.scheduleLabel ?? ''}`.trim() || undefined,
      avatarInitials: `${row?.avatarInitials ?? ''}`.trim() || undefined,
      avatarUrl: `${row?.avatarUrl ?? ''}`.trim() || undefined,
      gender: row?.gender === 'woman' ? 'woman' : 'man',
      status: row?.status === 'assigned' ? 'assigned' : row?.status === 'accepted' ? 'accepted' : 'pending',
      requestKind: row?.requestKind === 'manual'
        ? 'manual'
        : row?.requestKind === 'invite'
          ? 'invite'
          : 'borrow',
      quantity: Math.max(1, Math.trunc(Number(row?.quantity) || 1)),
      occupied: Math.max(0, Math.trunc(Number(row?.occupied) || 0)),
      capacity: Math.max(0, Math.trunc(Number(row?.capacity) || 0)),
      remaining: Math.trunc(Number(row?.remaining) || 0),
      pendingCount: Math.max(0, Math.trunc(Number(row?.pendingCount) || 0)),
      pendingQuantity: Math.max(0, Math.trunc(Number(row?.pendingQuantity) || 0)),
      eventId: `${row?.eventId ?? ''}`.trim() || undefined,
      eventTitle: `${row?.eventTitle ?? ''}`.trim() || undefined,
      subEventId: `${row?.subEventId ?? ''}`.trim() || undefined,
      subEventTitle: `${row?.subEventTitle ?? ''}`.trim() || undefined,
      subEventStartAtIso: `${row?.subEventStartAtIso ?? ''}`.trim() || undefined,
      subEventEndAtIso: `${row?.subEventEndAtIso ?? ''}`.trim() || undefined,
      menuActions: Array.isArray(row?.menuActions)
        ? row.menuActions.filter((action): action is AppConstants.AssetRequestAction =>
          AppConstants.ASSET_REQUEST_ACTIONS.includes(action))
        : []
    };
  }

  private requestWithAbort<T>(request$: Observable<T>, signal?: AbortSignal): Promise<T> {
    return requestWithAbort(request$, signal, () => null as T);
  }

  private isAbortError(error: unknown): boolean {
    return error instanceof Error && error.name === 'AbortError';
  }

  private normalizeAssetStatus(status: string | null | undefined): string {
    return AssetCardBuilder.normalizeAssetStatus(status);
  }

}
