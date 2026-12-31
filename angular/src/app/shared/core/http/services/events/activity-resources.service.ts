import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { requestWithAbort } from '@fssrepository/myscoutee-base/app/shared/core/http/request-lifecycle';

import { environment } from '../../../../../../environments/environment';
import { ActivityResourceBuilder } from '../../../base/builders/events/activity-resource.builder';
import type * as AppDTOs from '../../../contracts';
@Injectable({
  providedIn: 'root'
})
export class HttpActivityResourcesService {
  private readonly http = inject(HttpClient);
  private readonly apiBaseUrl = environment.apiBaseUrl ?? '/api';
  private readonly statesByStage = new Map<string, Map<string, AppDTOs.ActivitySubEventResourceStateDTO>>();

  private stageKey(ref: AppDTOs.ActivitySubEventResourceStateRefDTO): string {
    return JSON.stringify([ref.ownerId, ref.subEventId]);
  }

  peekSubEventResourceState(
    ref: AppDTOs.ActivitySubEventResourceStateRefDTO
  ): AppDTOs.ActivitySubEventResourceStateDTO | null {
    const normalizedRef = ActivityResourceBuilder.normalizeRef(ref);
    if (!normalizedRef) {
      return null;
    }
    return ActivityResourceBuilder.cloneState(
      this.statesByStage.get(this.stageKey(normalizedRef))?.get(normalizedRef.assetOwnerUserId)
    );
  }

  async querySubEventResourceScope(
    ref: AppDTOs.ActivitySubEventResourceStateRefDTO
  ): Promise<AppDTOs.ActivitySubEventResourceScopeDTO | null> {
    const normalizedRef = ActivityResourceBuilder.normalizeRef(ref);
    if (!normalizedRef) {
      return null;
    }
    const response = await this.http
      .get<AppDTOs.ActivitySubEventResourceScopeDTO>(
        `${this.apiBaseUrl}/activities/events/subevent-resources/scope`,
        {
          params: new HttpParams()
            .set('ownerId', normalizedRef.ownerId)
            .set('subEventId', normalizedRef.subEventId)
            .set('viewerUserId', normalizedRef.assetOwnerUserId)
        }
      )
      .toPromise();
    const scope = ActivityResourceBuilder.normalizeScope(response, normalizedRef);
    // A scope response is the full stage snapshot. A missing provider is no longer assigned.
    const states = new Map(scope.visibleStates.map(state => [state.assetOwnerUserId, state]));
    states.set(scope.viewerState.assetOwnerUserId, scope.viewerState);
    this.statesByStage.set(this.stageKey(normalizedRef), states);
    return ActivityResourceBuilder.normalizeScope(scope, normalizedRef);
  }

  async markResourceTypeRead(
    request: AppDTOs.ActivitySubEventResourceReadRequestDTO
  ): Promise<AppDTOs.ActivitySubEventResourceReadReceiptDTO | null> {
    const response = await this.http
      .post<AppDTOs.ActivitySubEventResourceReadReceiptDTO | null>(
        `${this.apiBaseUrl}/activities/events/subevent-resources/read`,
        {
          ownerId: request.ownerId.trim(),
          subEventId: request.subEventId.trim(),
          resourceType: request.resourceType,
          userId: request.userId.trim()
        }
      )
      .toPromise();
    return response ?? null;
  }

  async querySupplyContributionPage(
    ref: AppDTOs.ActivitySubEventResourceStateRefDTO,
    assetId: string,
    page: number,
    pageSize: number
  ): Promise<AppDTOs.SubEventSupplyContributionPageDTO> {
    const normalizedRef = ActivityResourceBuilder.normalizeRef(ref);
    const normalizedAssetId = assetId.trim();
    const normalizedPage = Math.max(0, Math.trunc(page) || 0);
    const normalizedPageSize = Math.max(1, Math.trunc(pageSize) || 1);
    if (!normalizedRef || !normalizedAssetId) {
      return { items: [], total: 0, page: normalizedPage, pageSize: normalizedPageSize };
    }
    const response = await this.http
      .get<AppDTOs.SubEventSupplyContributionPageDTO>(
        `${this.apiBaseUrl}/activities/events/subevent-resources/contributions`,
        {
          params: new HttpParams()
            .set('ownerId', normalizedRef.ownerId)
            .set('subEventId', normalizedRef.subEventId)
            .set('assetOwnerUserId', normalizedRef.assetOwnerUserId)
            .set('assetId', normalizedAssetId)
            .set('page', normalizedPage)
            .set('pageSize', normalizedPageSize)
        }
      )
      .toPromise();
    return response ?? { items: [], total: 0, page: normalizedPage, pageSize: normalizedPageSize };
  }

  async replaceSubEventResourceState(
    state: AppDTOs.ActivitySubEventResourceStateDTO,
    signal?: AbortSignal,
    _actorUserId?: string | null
  ): Promise<AppDTOs.ActivitySubEventResourceStateDTO | null> {
    const normalizedState = ActivityResourceBuilder.normalizeState(state);
    if (!normalizedState) {
      return null;
    }
    const response = await requestWithAbort(
      this.http
        .post<AppDTOs.ActivitySubEventResourceStateDTO | null>(
          `${this.apiBaseUrl}/activities/events/subevent-resources/replace`,
          normalizedState
        ),
      signal
    );
    return this.applyAssignment(response, 'persisted');
  }

  async removeSubEventResourceAssignment(
    request: AppDTOs.ActivitySubEventAssetRemovalRequestDTO,
    signal?: AbortSignal
  ): Promise<AppDTOs.ActivitySubEventResourceStateDTO | null> {
    const response = await requestWithAbort(
      this.http.post<AppDTOs.ActivitySubEventResourceStateDTO | null>(
        `${this.apiBaseUrl}/activities/events/subevent-resources/remove-assignment`,
        request
      ),
      signal
    );
    return this.applyAssignment(response, 'removed');
  }

  private applyAssignment(
    response: AppDTOs.ActivitySubEventResourceStateDTO | null,
    action: 'persisted' | 'removed'
  ): AppDTOs.ActivitySubEventResourceStateDTO {
    const saved = ActivityResourceBuilder.normalizeState(response);
    if (!saved) throw new Error(`Activity resource assignment was not ${action}.`);
    const key = this.stageKey(saved);
    const states = this.statesByStage.get(key);
    if (ActivityResourceBuilder.hasResourceData(saved)) {
      if (states) states.set(saved.assetOwnerUserId, saved);
      else this.statesByStage.set(key, new Map([[saved.assetOwnerUserId, saved]]));
    } else {
      states?.delete(saved.assetOwnerUserId);
      if (!states?.size) this.statesByStage.delete(key);
    }
    return ActivityResourceBuilder.cloneState(saved)!;
  }
}
