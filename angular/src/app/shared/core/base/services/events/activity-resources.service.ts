import { TRANSPORT_ADAPTERS, HTTP_ADAPTER, LOCAL_ADAPTER, type AdapterInstance } from '../../product-adapters';
import {
  Injectable,
  inject
} from '@angular/core';

import {
  BaseRouteModeService
} from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/base-route-mode.service';
import { ActivityResourceBuilder } from '../../builders/events/activity-resource.builder';
import type * as AppDTOs from '../../../contracts';
import type { AssetType } from '../../../common/workspace-constants';
import { WorkspaceUserProfileStore } from '../../../../ui/context/stores/profile/workspace-user-profile.store';
import { ActivityStore } from '../../../../ui/context/stores/activity/activity.store';
const ACTIVITY_SUB_EVENT_RESOURCES_ROUTE = '/activities/events/subevent-resources';

@Injectable({
  providedIn: 'root'
})
export class ActivityResourcesService extends BaseRouteModeService {
  private readonly transportAdapters = inject(TRANSPORT_ADAPTERS);
  private readonly localActivityResourcesService = this.transportAdapters.reference(LOCAL_ADAPTER.ACTIVITY_RESOURCES);
  private readonly httpActivityResourcesService = this.transportAdapters.reference(HTTP_ADAPTER.ACTIVITY_RESOURCES);
  private readonly userProfileStore = inject(WorkspaceUserProfileStore);
  private readonly activityStore = inject(ActivityStore);

  private get activityResourcesService(): AdapterInstance<typeof LOCAL_ADAPTER.ACTIVITY_RESOURCES> | AdapterInstance<typeof HTTP_ADAPTER.ACTIVITY_RESOURCES> {
    return this.resolveRouteService(
      ACTIVITY_SUB_EVENT_RESOURCES_ROUTE,
      this.localActivityResourcesService,
      this.httpActivityResourcesService
    );
  }

  activeAssetOwnerUserId(): string {
    return this.normalizeId(this.userProfileStore.activeUserId());
  }

  peekSubEventResourceState(
    ownerId: string | null | undefined,
    subEventId: string | null | undefined,
    assetOwnerUserId: string | null | undefined = this.activeAssetOwnerUserId()
  ): AppDTOs.ActivitySubEventResourceStateDTO | null {
    const ref = ActivityResourceBuilder.normalizeRef({ ownerId, subEventId, assetOwnerUserId });
    if (!ref) {
      return null;
    }
    return this.activityResourcesService.peekSubEventResourceState(ref);
  }

  async querySubEventResourceScope(
    ownerId: string | null | undefined,
    subEventId: string | null | undefined,
    viewerUserId: string | null | undefined = this.activeAssetOwnerUserId()
  ): Promise<AppDTOs.ActivitySubEventResourceScopeDTO | null> {
    const ref = ActivityResourceBuilder.normalizeRef({ ownerId, subEventId, assetOwnerUserId: viewerUserId });
    if (!ref) {
      return null;
    }
    return this.activityResourcesService.querySubEventResourceScope(ref);
  }

  async markResourceTypeRead(
    ownerId: string | null | undefined,
    subEventId: string | null | undefined,
    resourceType: AssetType,
    userId: string | null | undefined = this.activeAssetOwnerUserId()
  ): Promise<AppDTOs.ActivitySubEventResourceReadReceiptDTO | null> {
    const ref = ActivityResourceBuilder.normalizeRef({ ownerId, subEventId, assetOwnerUserId: userId });
    if (!ref) return null;
    const receipt = await this.activityResourcesService.markResourceTypeRead({
      ownerId: ref.ownerId,
      subEventId: ref.subEventId,
      resourceType,
      userId: ref.assetOwnerUserId
    });
    if (receipt) {
      this.activityStore.emitActivityResourceSync({
        ownerId: receipt.ownerId,
        subEventId: receipt.subEventId,
        assetOwnerUserId: receipt.userId,
        resourceType: receipt.resourceType,
        readAtIso: receipt.readAtIso
      });
    }
    return receipt;
  }

  async querySupplyContributionPage(
    ownerId: string | null | undefined,
    subEventId: string | null | undefined,
    assetId: string | null | undefined,
    page: number,
    pageSize: number,
    assetOwnerUserId: string | null | undefined = this.activeAssetOwnerUserId()
  ): Promise<AppDTOs.SubEventSupplyContributionPageDTO> {
    const ref = ActivityResourceBuilder.normalizeRef({ ownerId, subEventId, assetOwnerUserId });
    const normalizedAssetId = this.normalizeId(assetId);
    if (!ref || !normalizedAssetId) {
      return { items: [], total: 0, page: 0, pageSize: Math.max(1, Math.trunc(pageSize) || 1) };
    }
    return this.activityResourcesService.querySupplyContributionPage(
      ref,
      normalizedAssetId,
      Math.max(0, Math.trunc(page) || 0),
      Math.max(1, Math.trunc(pageSize) || 1)
    );
  }

  async replaceSubEventResourceState(
    state: AppDTOs.ActivitySubEventResourceStateDTO | null | undefined,
    signal?: AbortSignal,
    options: { emitActivityResourceSync?: boolean } = {}
  ): Promise<AppDTOs.ActivitySubEventResourceStateDTO | null> {
    if (!state) {
      return null;
    }
    const normalizedState = ActivityResourceBuilder.normalizeRef(state);
    if (!normalizedState) {
      return null;
    }
    const savedState = await this.activityResourcesService.replaceSubEventResourceState({
      ...state,
      ownerId: normalizedState.ownerId,
      subEventId: normalizedState.subEventId,
      assetOwnerUserId: normalizedState.assetOwnerUserId
    }, signal, this.activeAssetOwnerUserId());
    if (savedState && options.emitActivityResourceSync !== false) {
      this.activityStore.emitActivityResourceSync({
        ownerId: savedState.ownerId,
        subEventId: savedState.subEventId,
        assetOwnerUserId: savedState.assetOwnerUserId
      });
    }
    return savedState;
  }

  async removeSubEventResourceAssignment(
    request: AppDTOs.ActivitySubEventAssetRemovalRequestDTO,
    signal?: AbortSignal
  ): Promise<AppDTOs.ActivitySubEventResourceStateDTO | null> {
    const ref = ActivityResourceBuilder.normalizeRef(request);
    const assetId = this.normalizeId(request.assetId);
    const userId = this.activeAssetOwnerUserId();
    if (!ref || !assetId || !userId) {
      return null;
    }
    const savedState = await this.activityResourcesService.removeSubEventResourceAssignment({
      ...ref,
      assetId,
      userId
    }, signal);
    if (savedState) {
      this.activityStore.emitActivityResourceSync({
        ownerId: savedState.ownerId,
        subEventId: savedState.subEventId,
        assetOwnerUserId: savedState.assetOwnerUserId
      });
    }
    return savedState;
  }

  private normalizeId(value: string | null | undefined): string {
    return typeof value === 'string' ? value.trim() : '';
  }
}
