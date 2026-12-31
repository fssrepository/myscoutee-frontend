import { AssetAvailabilityStatQuery } from '../../../contracts/assets/asset.interface';
import { AssetOccupancyPageQuery } from '../../../contracts/assets/asset.interface';
import { TRANSPORT_ADAPTERS, HTTP_ADAPTER, LOCAL_ADAPTER, type AdapterInstance } from '../../product-adapters';
import { Injectable, inject } from '@angular/core';

import { BaseRouteModeService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/base-route-mode.service';

import type * as AppDTOs from '../../../contracts';
@Injectable({
  providedIn: 'root'
})
export class AssetsService extends BaseRouteModeService {
  private readonly transportAdapters = inject(TRANSPORT_ADAPTERS);
  private static readonly ASSETS_ROUTE = '/assets';
  private static readonly ASSET_AVAILABILITY_ROUTE = '/assets/availability';
  private readonly localAssetsService = this.transportAdapters.reference(LOCAL_ADAPTER.ASSETS);
  private readonly httpAssetsService = this.transportAdapters.reference(HTTP_ADAPTER.ASSETS);

  private get assetsService(): AdapterInstance<typeof LOCAL_ADAPTER.ASSETS> | AdapterInstance<typeof HTTP_ADAPTER.ASSETS> {
    return this.resolveRouteService(AssetsService.ASSETS_ROUTE, this.localAssetsService, this.httpAssetsService);
  }

  private get assetAvailabilityService(): AdapterInstance<typeof LOCAL_ADAPTER.ASSETS> | AdapterInstance<typeof HTTP_ADAPTER.ASSETS> {
    return this.resolveRouteService(
      AssetsService.ASSET_AVAILABILITY_ROUTE,
      this.localAssetsService,
      this.httpAssetsService
    );
  }

  peekOwnedAssetsByUser(userId: string): AppDTOs.AssetDTO[] {
    return this.assetsService.peekOwnedAssetsByUser(userId);
  }

  peekOwnedAssetById(userId: string, assetId: string): AppDTOs.AssetDTO | null {
    return this.assetsService.peekOwnedAssetById(userId, assetId);
  }

  async queryOwnedAssetsByUser(userId: string): Promise<AppDTOs.AssetDTO[]> {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return [];
    }
    return this.assetsService.queryOwnedAssetsByUser(normalizedUserId);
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
    return this.assetsService.loadOwnedAssetDetailById(normalizedUserId, normalizedAssetId, scope);
  }

  async queryVisibleAssets(query: AppDTOs.AssetExploreQueryDTO): Promise<AppDTOs.AssetDTO[]> {
    const normalizedUserId = query.userId.trim();
    if (!normalizedUserId) {
      return [];
    }
    return this.assetsService.queryVisibleAssets({
      ...query,
      userId: normalizedUserId
    });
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
    return this.assetsService.queryVisibleAssetsPage({
      ...query,
      userId: normalizedUserId,
      pageSize: Math.max(1, Math.trunc(Number(query.pageSize) || 1))
    });
  }

  async loadOccupancyByAssetId(query: AssetOccupancyPageQuery, options: { signal?: AbortSignal } = {}): Promise<AppDTOs.AssetOccupancyPageResultDTO> {
    const normalizedUserId = query.userId.trim();
    const normalizedAssetId = query.assetId.trim();
    if (!normalizedUserId || !normalizedAssetId) {
      return {
        items: [],
        total: 0,
        nextCursor: null
      };
    }
    return this.assetAvailabilityService.loadOccupancyByAssetId({
      ...query,
      userId: normalizedUserId,
      assetId: normalizedAssetId,
      page: Math.max(0, Math.trunc(Number(query.page) || 0)),
      pageSize: Math.max(1, Math.trunc(Number(query.pageSize) || 1))
    }, options);
  }

  async loadStatByAssetId(query: AssetAvailabilityStatQuery, options: { signal?: AbortSignal } = {}): Promise<AppDTOs.AssetOccupancyStatsPageResultDTO> {
    const normalizedUserId = query.userId.trim();
    const normalizedAssetId = query.assetId.trim();
    if (!normalizedUserId || !normalizedAssetId) {
      return {
        items: [],
        total: 0,
        nextCursor: null
      };
    }
    return this.assetAvailabilityService.loadStatByAssetId({
      ...query,
      userId: normalizedUserId,
      assetId: normalizedAssetId,
      page: Math.max(0, Math.trunc(Number(query.page) || 0)),
      pageSize: Math.max(1, Math.trunc(Number(query.pageSize) || 1))
    }, options);
  }

  async saveOwnedAsset(userId: string, asset: AppDTOs.AssetDetailDTO): Promise<AppDTOs.AssetDTO> {
    return this.assetsService.saveOwnedAsset(userId, asset);
  }

  async saveOwnedAssetRequests(
    userId: string,
    assetId: string,
    requests: readonly AppDTOs.AssetMemberRequestDTO[]
  ): Promise<AppDTOs.AssetDTO> {
    return this.assetsService.saveOwnedAssetRequests(userId, assetId, requests);
  }

  async saveOwnedAssetRequestBatch(userId: string, cards: readonly AppDTOs.AssetDTO[]): Promise<PromiseSettledResult<AppDTOs.AssetDTO>[]> {
    if (!this.isLocalRouteEnabled(AssetsService.ASSETS_ROUTE)) {
      return this.httpAssetsService.saveOwnedAssetRequestBatch(userId, cards);
    }
    return Promise.allSettled(cards.map(card => this.localAssetsService.saveOwnedAssetRequests(userId, card.id, card.requests)));
  }

  async applyMemberStatusChange(
    request: AppDTOs.AssetMemberStatusChangeRequestDTO
  ): Promise<AppDTOs.AssetMemberStatusChangeDTO | null> {
    return this.assetsService.applyMemberStatusChange(request);
  }

  async deleteOwnedAsset(userId: string, assetId: string): Promise<void> {
    await this.assetsService.deleteOwnedAsset(userId, assetId);
  }

  async leaveOwnedAsset(userId: string, assetId: string): Promise<AppDTOs.AssetDTO | null> {
    return this.assetsService.leaveOwnedAsset(userId, assetId);
  }

  async takeOverOwnedAsset(userId: string, assetId: string): Promise<AppDTOs.AssetDTO | null> {
    return this.assetsService.takeOverOwnedAsset(userId, assetId);
  }

  async makeAssetManager(userId: string, assetId: string, targetUserId: string): Promise<AppDTOs.AssetDTO | null> {
    return this.assetsService.makeAssetManager(userId, assetId, targetUserId);
  }

  async revokeAssetManager(userId: string, assetId: string, targetUserId: string): Promise<AppDTOs.AssetDTO | null> {
    return this.assetsService.revokeAssetManager(userId, assetId, targetUserId);
  }

}
