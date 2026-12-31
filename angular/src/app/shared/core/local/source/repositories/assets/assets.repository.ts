import { pageBounds } from '../../../common/record-collection';
import { secureRandomUuid } from '@fssrepository/myscoutee-base/app/shared/core/common/secure-random';
import { Injectable, inject } from '@angular/core';

import { ActivityUtils } from '../../../../base/activity-utils';
import { AssetCardBuilder, PricingBuilder } from '../../../../base/builders';
import { UserProfileState } from '../../../../common/user-profile-state';
import type { UserDto } from '../../../../contracts/accounts/workspace-user.interface';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import { WorkspaceUsersMapper } from '../../mappers/accounts/workspace-user.mapper';
import { LocalAssetsMapper } from '../../mappers/assets/asset.mapper';
import { WorkspaceUsersRepository } from '../accounts/workspace-users.repository';
import { USERS_TABLE_NAME } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/accounts/user.entity';
import { type UsersRecordCollection } from '../../entity/accounts/workspace-user.entity';
import {
  ASSET_REQUESTS_TABLE_NAME,
  ASSETS_TABLE_NAME,
  assetRequestOwnerKey,
  type AssetMemberRequestRecord,
  type AssetRequestRecord,
  type AssetRequestsRecordCollection,
  type AssetRecord,
  type AssetsRecordCollection
} from '../../entity/assets/asset.entity';
import {
  ACTIVITY_MEMBERS_TABLE_NAME,
  type ActivityMemberRecord,
  type ActivityMembersRecordCollection
} from '../../entity/common/activity.entity';

import type * as AppDTOs from '../../../../contracts';
import type * as AppConstants from '../../../../common/workspace-constants';

interface AssetMemberIndex {
  firstByUser: Map<string, ActivityMemberRecord>;
  managers: Map<string, ActivityMemberRecord>;
  duplicates: Map<string, ActivityMemberRecord[]>;
}

interface BookingScope {
  positions: number[];
  active: Map<string, number>;
  departed: Map<string, AssetMemberRequestRecord>;
}

interface AssetRequestIndex {
  byId: Map<string, number[]>;
  scopes: Map<string, Map<string, BookingScope>>;
  accepted: Set<string>;
}

interface AssetExploreRecordProjection {
  record: AssetRecord;
  availability: number;
  price: number;
  policyCount: number;
}

export interface AssetExploreRecordPageResult {
  items: AssetRecord[];
  total: number;
  nextCursor?: string | null;
}

@Injectable({
  providedIn: 'root'
})
export class LocalAssetsRepository {
  private assetMembershipSnapshot(assetId: string) {
    const normalizedAssetId = assetId.trim();
    if (!normalizedAssetId) {
      return null;
    }
    const state = this.memoryDb.read();
    const table = state[ASSETS_TABLE_NAME];
    const requestTable = state[ASSET_REQUESTS_TABLE_NAME];
    const record = table.byId[normalizedAssetId];
    const status = LocalAssetsMapper.normalizeAssetStatus(record?.status);
    if (!record || record.id !== normalizedAssetId || status === 'B' || status === 'D' || status === 'I' || status === 'T') {
      return null;
    }
    return { record, metrics: this.assetRequestMetrics(requestTable, record) };
  }

  private static readonly VISIBLE_EXPLORE_OWNER_LIMIT = 12;
  private static readonly AFFINITY_DISTANCE_BOOST_SCALE = 10_000;
  private readonly memoryDb = inject(WorkspaceLocalMemoryDb);
  private readonly usersRepository = inject(WorkspaceUsersRepository);

  peekOwnedAssetsByUser(userId: string): AppDTOs.AssetDTO[] {
    const normalizedUserId = this.usersRepository.accountId(userId);
    if (!normalizedUserId) {
      return [];
    }
    return this.readOwnerAssets(normalizedUserId);
  }

  peekOwnedAssetById(userId: string, assetId: string): AppDTOs.AssetDTO | null {
    const owner = this.usersRepository.accountId(userId);
    const id = assetId.trim();
    if (!owner || !id) return null;
    const state = this.memoryDb.read();
    const record = state[ASSETS_TABLE_NAME].byId[id];
    if (!record || record.id !== id || !this.inOwnerList(record, owner)) return null;
    return this.toAssetDto(record, owner, this.assetRequestMetrics(state[ASSET_REQUESTS_TABLE_NAME], record));
  }

  peekAssetById(assetId: string): AppDTOs.AssetDTO | null {
    const normalizedAssetId = assetId.trim();
    if (!normalizedAssetId) {
      return null;
    }
    const state = this.memoryDb.read();
    const table = state[ASSETS_TABLE_NAME];
    const requestTable = state[ASSET_REQUESTS_TABLE_NAME];
    const record = table.byId[normalizedAssetId];
    return record?.id === normalizedAssetId && !this.isSuppressedAssetStatus(record.status)
      ? this.toAssetDto(
          record,
          record.ownerUserId,
          this.assetRequestMetrics(requestTable, record)
        )
      : null;
  }

  peekAssetForMembershipById(assetId: string): AppDTOs.AssetDTO | null {
    const snapshot = this.assetMembershipSnapshot(assetId);
    return snapshot ? this.toAssetDto(snapshot.record, snapshot.record.ownerUserId, snapshot.metrics) : null;
  }

  peekAssetDetailForMembershipById(assetId: string): AppDTOs.AssetDetailDTO | null {
    const snapshot = this.assetMembershipSnapshot(assetId);
    return snapshot ? this.toAssetDetailDto(snapshot.record, snapshot.record.ownerUserId, snapshot.metrics) : null;
  }

  peekOwnedAssetsByUsers(userIds: readonly string[]): Map<string, AppDTOs.AssetDTO[]> {
    const normalizedUserIds = [...new Set(
      userIds
        .map(userId => userId.trim())
        .filter(Boolean)
    )];
    const assetsByUserId = new Map<string, AppDTOs.AssetDTO[]>(
      normalizedUserIds.map(userId => [userId, []])
    );
    if (normalizedUserIds.length === 0) {
      return assetsByUserId;
    }
    const state = this.memoryDb.read();
    const table = state[ASSETS_TABLE_NAME];
    const requestTable = state[ASSET_REQUESTS_TABLE_NAME];
    for (const userId of normalizedUserIds) {
      const accountId = this.usersRepository.accountId(userId);
      const records = (table.idsByOwnerUserId[accountId] ?? [])
        .map(id => table.byId[id])
        .filter((record): record is AssetRecord => record?.ownerUserId === accountId && !this.isSuppressedAssetStatus(record.status))
        .sort((left, right) => right.updatedMs - left.updatedMs);
      const assets = records.map(record => this.toAssetDto(record, accountId, this.assetRequestMetrics(requestTable, record)));
      assetsByUserId.set(userId, assets);
    }
    return assetsByUserId;
  }

  async queryOwnedAssetsByUser(userId: string): Promise<AppDTOs.AssetDTO[]> {
    const normalizedUserId = this.usersRepository.accountId(userId);
    if (!normalizedUserId) {
      return [];
    }
    return this.readOwnerAssets(normalizedUserId);
  }

  async loadOwnedAssetDetailById(userId: string, assetId: string): Promise<AppDTOs.AssetDetailDTO | null> {
    return this.peekOwnedAssetDetailById(userId, assetId);
  }

  peekOwnedAssetDetailById(userId: string, assetId: string): AppDTOs.AssetDetailDTO | null {
    const normalizedUserId = this.usersRepository.accountId(userId);
    const normalizedAssetId = assetId.trim();
    if (!normalizedUserId || !normalizedAssetId) {
      return null;
    }
    const state = this.memoryDb.read();
    const record = state[ASSETS_TABLE_NAME].byId[normalizedAssetId];
    if (!record || record.id !== normalizedAssetId) return null;
    const requestTable = state[ASSET_REQUESTS_TABLE_NAME];
    const visible = record.ownerUserId === normalizedUserId
      || this.visibleToViewer(record, normalizedUserId, this.visibleOwnerIds(normalizedUserId));
    return visible && (!this.isSuppressedAssetStatus(record.status)
      || (record.ownerUserId === normalizedUserId && this.isContentModerated(record)))
      ? this.toAssetDetailDto(
          record,
          normalizedUserId,
          this.assetRequestMetrics(requestTable, record)
        )
      : null;
  }

  async queryVisibleAssets(query: AppDTOs.AssetExploreQueryDTO): Promise<AppDTOs.AssetDTO[]> {
    const normalizedUserId = this.usersRepository.accountId(query.userId);
    if (!normalizedUserId) {
      return [];
    }
    const normalizedCategory = `${query.category ?? ''}`.trim();
    const state = this.memoryDb.read();
    const records = this.readVisibleAssetRecords(normalizedUserId, query.type, normalizedCategory, state);
    const viewerAffinity = this.queryUserAffinity(normalizedUserId);
    return records.sort((left, right) => this.compareVisibleAssetRecords(left, right, viewerAffinity))
      .map(record => this.toAssetDto(record, normalizedUserId, this.assetRequestMetrics(state[ASSET_REQUESTS_TABLE_NAME], record)));
  }

  queryVisibleAssetRecordsPage(query: AppDTOs.AssetExplorePageQueryDTO): AssetExploreRecordPageResult {
    const normalizedUserId = this.usersRepository.accountId(query.userId);
    if (!normalizedUserId) {
      return {
        items: [],
        total: 0,
        nextCursor: null
      };
    }
    const normalizedCategory = `${query.category ?? ''}`.trim();
    const normalizedOrder = this.normalizeAssetExploreOrder(query.order);
    const startAtIso = `${query.startAtIso ?? ''}`.trim();
    const endAtIso = `${query.endAtIso ?? ''}`.trim();

    const records = this.readVisibleAssetRecords(normalizedUserId, query.type, normalizedCategory)
      .map(record => this.toAssetExploreProjection(record, startAtIso, endAtIso))
      .filter(item => item.availability > 0)
      .sort((left, right) => this.compareAssetExploreProjections(left, right, normalizedOrder));
    const total = records.length;
    const { start: startIndex, end: endIndex, nextCursor } = pageBounds(total, query, 10);
    const items = records
      .slice(startIndex, endIndex)
      .map(item => LocalAssetsMapper.cloneRecord(item.record));

    return {
      items,
      total,
      nextCursor
    };
  }

  queryVisibleAssetsPage(query: AppDTOs.AssetExplorePageQueryDTO): AppDTOs.AssetExplorePageResultDTO {
    const normalizedUserId = this.usersRepository.accountId(query.userId);
    const result = this.queryVisibleAssetRecordsPage(query);
    if (!normalizedUserId || result.items.length === 0) {
      return {
        items: [],
        total: result.total,
        nextCursor: result.nextCursor ?? null
      };
    }
    const requestTable = this.memoryDb.read()[ASSET_REQUESTS_TABLE_NAME];
    return {
      items: result.items.map(record => this.toAssetDto(record, normalizedUserId, this.assetRequestMetrics(requestTable, record))),
      total: result.total,
      nextCursor: result.nextCursor ?? null
    };
  }

  peekVisibleAssetById(userId: string, type: AppConstants.AssetType, assetId: string): AppDTOs.AssetDTO | null {
    const normalizedUserId = this.usersRepository.accountId(userId);
    const normalizedAssetId = assetId.trim();
    if (!normalizedUserId || !normalizedAssetId) {
      return null;
    }
    const state = this.memoryDb.read();
    const record = state[ASSETS_TABLE_NAME].byId[normalizedAssetId];
    if (!record || record.id !== normalizedAssetId || record.type !== type
      || !this.visibleToViewer(record, normalizedUserId, this.visibleOwnerIds(normalizedUserId))) return null;
    return this.toAssetDto(record, normalizedUserId, this.assetRequestMetrics(state[ASSET_REQUESTS_TABLE_NAME], record));
  }

  async saveOwnedAsset(userId: string, asset: AppDTOs.AssetDetailDTO): Promise<AppDTOs.AssetDTO> {
    const normalizedUserId = this.usersRepository.accountId(userId);
    const incomingRecord = normalizedUserId ? LocalAssetsMapper.toAssetRecord(asset, normalizedUserId) : null;
    if (!incomingRecord) {
      return LocalAssetsMapper.fallbackAssetDto(asset);
    }
    const nowMs = Date.now();

    this.memoryDb.write(state => {
      const table = state[ASSETS_TABLE_NAME];
      const existing = table.byId[incomingRecord.id];
      incomingRecord.ownerUserId = existing?.ownerUserId ?? normalizedUserId;
      incomingRecord.ownerName = state[USERS_TABLE_NAME].byId[incomingRecord.ownerUserId]?.name ?? existing?.ownerName;
      const nextRecord = this.withResolvedAssetRelevance(this.mergeAssetRecord(existing, incomingRecord, nowMs));
      const { nextTable, nextRequestTable } = this.updateAssetCollections(state, [nextRecord]);
      return {
        ...state,
        [USERS_TABLE_NAME]: this.synchronizeOwnerAssetPendingCounters(
          state[USERS_TABLE_NAME],
          nextTable,
          [normalizedUserId]
        ),
        [ASSETS_TABLE_NAME]: nextTable,
        [ASSET_REQUESTS_TABLE_NAME]: nextRequestTable
      };
    });

    const saved = this.memoryDb.read();
    const savedRecord = saved[ASSETS_TABLE_NAME].byId[incomingRecord.id];
    if (!savedRecord) return LocalAssetsMapper.fallbackAssetDto(asset);
    const requestTable = saved[ASSET_REQUESTS_TABLE_NAME];
    return this.toAssetDto(
      savedRecord,
      normalizedUserId,
      this.assetRequestMetrics(requestTable, savedRecord)
    );
  }

  async saveOwnedAssetRequests(
    userId: string,
    assetId: string,
    requests: readonly AppDTOs.AssetMemberRequestDTO[]
  ): Promise<AppDTOs.AssetDTO> {
    const detail = this.peekOwnedAssetDetailById(userId, assetId);
    if (!detail) {
      throw new Error('The asset details could not be loaded before saving its requests.');
    }
    return this.saveOwnedAsset(userId, {
      ...detail,
      quantity: AssetCardBuilder.storedQuantityValue(detail),
      requests: requests.map(request => LocalAssetsMapper.cloneRequest(request))
    });
  }

  applyScopedAssetMemberAction(
    assetId: string,
    eventIds: readonly string[],
    subEventId: string,
    targetUserId: string,
    targetRequestId: string,
    action: 'accept' | 'remove'
  ): boolean {
    const normalizedAssetId = assetId.trim();
    const acceptedEventIds = new Set(eventIds.map(id => id.trim()).filter(Boolean));
    const normalizedSubEventId = subEventId.trim();
    const normalizedTargetUserId = targetUserId.trim();
    const normalizedTargetRequestId = targetRequestId.trim();
    if (!normalizedAssetId || acceptedEventIds.size === 0 || !normalizedSubEventId
        || !normalizedTargetUserId || !normalizedTargetRequestId) {
      return false;
    }

    let changed = false;
    this.memoryDb.write(state => {
      const table = state[ASSETS_TABLE_NAME];
      const current = table.byId[normalizedAssetId];
      if (!current) {
        return state;
      }
      let index: ReturnType<typeof ActivityUtils.indexAssetRequestUsers> | undefined;
      const users = () => index ??= ActivityUtils.indexAssetRequestUsers(this.queryUsers());
      const candidates = this.requestIndex(current).byId.get(normalizedTargetRequestId);
      const positions = candidates?.filter(position => {
        const request = current.requests[position];
        return request.recordStatus !== 'D'
          && acceptedEventIds.has(request.booking?.eventId?.trim() ?? '')
          && request.booking?.subEventId?.trim() === normalizedSubEventId
          && ActivityUtils.resolveAssetRequestUserId(request, users).trim() === normalizedTargetUserId;
      });
      if (!positions?.length || (action === 'accept' && current.requests[positions[0]].status !== 'pending')) {
        return state;
      }
      const now = new Date();
      const nextRequests = current.requests.slice();
      positions.reverse().forEach(position => {
        if (action === 'remove') nextRequests.splice(position, 1);
        else nextRequests[position] = {
          ...current.requests[position], status: 'accepted', note: 'Borrow request approved by the owner.', menuActions: []
        };
      });
      const nextRecord = this.withResolvedAssetRelevance({
        ...current,
        requests: nextRequests,
        updatedMs: now.getTime(),
        updatedAtIso: now.toISOString()
      });
      const { nextTable, nextRequestTable } = this.updateAssetCollections(state, [nextRecord]);
      changed = true;
      return {
        ...state,
        [USERS_TABLE_NAME]: this.synchronizeOwnerAssetPendingCounters(
          state[USERS_TABLE_NAME],
          nextTable,
          [current.ownerUserId]
        ),
        [ASSETS_TABLE_NAME]: nextTable,
        [ASSET_REQUESTS_TABLE_NAME]: nextRequestTable
      };
    });
    return changed;
  }

  statusDeleteAssignmentScopeRequests(
    assetOwnerUserId: string,
    assetIds: readonly string[],
    ownerId: string,
    authorizationEventId: string,
    subEventId: string
  ): void {
    const normalizedAssetOwnerUserId = assetOwnerUserId.trim();
    const normalizedAssetIds = new Set(assetIds.map(id => id.trim()).filter(Boolean));
    const normalizedOwnerId = ownerId.trim();
    const normalizedAuthorizationEventId = authorizationEventId.trim();
    const normalizedSubEventId = subEventId.trim();
    if (!normalizedAssetOwnerUserId || normalizedAssetIds.size === 0 || !normalizedOwnerId || !normalizedSubEventId) {
      return;
    }
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    this.memoryDb.write(state => {
      const changes: AssetRecord[] = [];
      normalizedAssetIds.forEach(assetId => {
        const current = state[ASSETS_TABLE_NAME].byId[assetId];
        if (!current || current.ownerUserId !== normalizedAssetOwnerUserId) return;
        const { scopes } = this.requestIndex(current);
        const positions = scopes.get(normalizedOwnerId)?.get(normalizedSubEventId)?.positions ?? [];
        const aliases = normalizedAuthorizationEventId !== normalizedOwnerId
          ? scopes.get(normalizedAuthorizationEventId)?.get(normalizedSubEventId)?.positions ?? []
          : [];
        if (!positions.length && !aliases.length) return;
        const requests = current.requests.slice();
        const remove = (position: number) => {
          requests[position] = { ...requests[position], recordStatus: 'D', menuActions: [] };
        };
        positions.forEach(remove);
        aliases.forEach(remove);
        changes.push({ ...current, requests, updatedMs: nowMs, updatedAtIso: nowIso });
      });
      if (!changes.length) return state;
      const { nextTable, nextRequestTable } = this.updateAssetCollections(state, changes);
      return {
        ...state,
        [USERS_TABLE_NAME]: this.synchronizeOwnerAssetPendingCounters(
          state[USERS_TABLE_NAME],
          nextTable,
          [normalizedAssetOwnerUserId]
        ),
        [ASSETS_TABLE_NAME]: nextTable,
        [ASSET_REQUESTS_TABLE_NAME]: nextRequestTable
      };
    });
  }

  async applyMemberStatusChange(
    request: AppDTOs.AssetMemberStatusChangeRequestDTO
  ): Promise<AppDTOs.AssetMemberStatusChangeDTO | null> {
    const assetId = request.assetId.trim();
    const eventId = request.eventId.trim();
    const subEventId = request.subEventId.trim();
    const actorUserId = request.actorUserId.trim();
    if (!assetId || !eventId || !subEventId || !actorUserId
      || (request.action !== 'join' && request.action !== 'leave' && request.action !== 'take-over')) {
      return null;
    }
    const record = this.memoryDb.read()[ASSETS_TABLE_NAME].byId[assetId];
    if (!record || this.isSuppressedAssetStatus(record.status)) {
      return null;
    }
    if (request.action === 'join' && this.usersRepository.isHiddenPeer(this.usersRepository.accountId(actorUserId), record.ownerUserId)) {
      return null;
    }
    const index = this.requestIndex(record);
    const scope = index.scopes.get(eventId)?.get(subEventId);
    const position = scope?.active.get(actorUserId);
    const previous = position === undefined ? undefined : record.requests[position];
    const previousStatus = previous?.status ?? null;
    const hasAcceptedRequiredPolicies = (ids?: string[]) =>
      record.policiesEnabled !== true || AssetCardBuilder.hasRequiredAssetPolicies(record, ids ?? []);
    if (request.action === 'take-over') {
      const previousManagerUserId = `${request.previousManagerUserId ?? ''}`.trim();
      const predecessor = scope?.departed.get(previousManagerUserId);
      if (position === undefined
        || previous?.status !== 'accepted'
        || previous.requestKind !== 'borrow'
        || !hasAcceptedRequiredPolicies(request.acceptedPolicyIds)
        || !previousManagerUserId
        || previousManagerUserId === actorUserId
        || !predecessor) {
        return null;
      }
      const replacementTotal = Math.max(
        0,
        Number(previous.booking?.previousTotalAmount ?? predecessor.booking?.totalAmount) || 0
      );
      const acceptedPolicyIds = [...new Set((request.acceptedPolicyIds ?? []).map(id => id.trim()).filter(Boolean))];
      const nextRequests = record.requests.slice();
      nextRequests[position] = {
        ...previous,
        booking: {
          ...previous.booking, totalAmount: replacementTotal, previousTotalAmount: null,
          paymentSessionId: request.paymentSessionId?.trim() || null, acceptedPolicyIds
        }
      };
      await this.saveOwnedAsset(record.ownerUserId, { ...record, requests: nextRequests });
      return {
        assetId,
        eventId,
        subEventId,
        userId: actorUserId,
        previousStatus: 'accepted',
        status: 'accepted',
        acceptedMemberDelta: 0,
        pendingMemberDelta: 0
      };
    }
    if (request.action === 'join' && previous) {
      return {
        assetId,
        eventId,
        subEventId,
        userId: actorUserId,
        previousStatus,
        status: previous.status,
        acceptedMemberDelta: 0,
        pendingMemberDelta: 0
      };
    }
    let nextRequests: AssetMemberRequestRecord[];
    if (request.action === 'join') {
      const joined = request.request;
      if (!joined?.id?.trim()
        || index.byId.has(joined.id.trim())
        || joined.userId?.trim() !== actorUserId
        || joined.requestKind !== 'borrow'
        || joined.status !== 'pending'
        || joined.booking?.eventId?.trim() !== eventId
        || joined.booking.subEventId?.trim() !== subEventId
        || !hasAcceptedRequiredPolicies(joined.booking.acceptedPolicyIds)) {
        return null;
      }
      nextRequests = [joined, ...record.requests];
    } else {
      if (position === undefined) return null;
      nextRequests = record.requests.slice();
      nextRequests.splice(position, 1);
    }
    await this.saveOwnedAsset(record.ownerUserId, { ...record, requests: nextRequests });
    const status: AppConstants.ActivityMemberStatus = request.action === 'join' ? 'pending' : 'deleted';
    return {
      assetId,
      eventId,
      subEventId,
      userId: actorUserId,
      previousStatus,
      status,
      acceptedMemberDelta: this.memberStatusDelta(previousStatus, status, 'accepted'),
      pendingMemberDelta: this.memberStatusDelta(previousStatus, status, 'pending')
    };
  }

  markScopedAssetTakeOverAmount(
    assetId: string,
    eventId: string,
    subEventId: string,
    departedManagerUserId: string
  ): void {
    const normalizedAssetId = assetId.trim();
    const normalizedEventId = eventId.trim();
    const normalizedSubEventId = subEventId.trim();
    const normalizedDepartedManagerUserId = departedManagerUserId.trim();
    if (!normalizedAssetId || !normalizedEventId || !normalizedSubEventId || !normalizedDepartedManagerUserId) {
      return;
    }
    this.memoryDb.write(state => {
      const table = state[ASSETS_TABLE_NAME];
      const current = table.byId[normalizedAssetId];
      if (!current) {
        return state;
      }
      const scope = this.requestIndex(current).scopes.get(normalizedEventId)?.get(normalizedSubEventId);
      if (!scope) return state;
      const predecessor = scope.departed.get(normalizedDepartedManagerUserId);
      const replacementTotal = Math.max(0, Number(predecessor?.booking?.totalAmount) || 0);
      const replacementCurrency = predecessor?.booking?.currency?.trim();
      let requests: AssetMemberRequestRecord[] | undefined;
      scope.positions.forEach(position => {
        const entry = current.requests[position];
        if (entry.requestKind !== 'borrow' || entry.status !== 'accepted'
          || entry.userId?.trim() === normalizedDepartedManagerUserId) return;
        requests ??= current.requests.slice();
        requests[position] = {
          ...entry,
          booking: {
            ...entry.booking, previousTotalAmount: replacementTotal,
            currency: replacementCurrency || entry.booking?.currency
          }
        };
      });
      if (!requests) return state;
      const next: AssetRecord = {
        ...current,
        requests,
        updatedAtIso: new Date().toISOString(),
        updatedMs: Date.now()
      };
      const { nextTable, nextRequestTable } = this.updateAssetCollections(state, [next]);
      return {
        ...state,
        [ASSETS_TABLE_NAME]: nextTable,
        [ASSET_REQUESTS_TABLE_NAME]: nextRequestTable
      };
    });
  }

  private memberStatusDelta(
    previousStatus: AppConstants.ActivityMemberStatus | null,
    status: AppConstants.ActivityMemberStatus,
    countedStatus: AppConstants.ActivityMemberStatus
  ): number {
    return (status === countedStatus ? 1 : 0) - (previousStatus === countedStatus ? 1 : 0);
  }

  async deleteOwnedAsset(userId: string, assetId: string): Promise<void> {
    const normalizedUserId = this.usersRepository.accountId(userId);
    const normalizedAssetId = assetId.trim();
    if (!normalizedUserId || !normalizedAssetId) {
      return;
    }
    this.memoryDb.write(state => {
      const table = state[ASSETS_TABLE_NAME];
      const current = table.byId[normalizedAssetId];
      if (!current || current.ownerUserId !== normalizedUserId) {
        return state;
      }
      const { nextTable, nextRequestTable } = this.updateAssetCollections(state, [], [normalizedAssetId]);
      return {
        ...state,
        [USERS_TABLE_NAME]: this.synchronizeOwnerAssetPendingCounters(
          state[USERS_TABLE_NAME],
          nextTable,
          [normalizedUserId]
        ),
        [ASSETS_TABLE_NAME]: nextTable,
        [ASSET_REQUESTS_TABLE_NAME]: nextRequestTable
      };
    });
  }

  async leaveOwnedAsset(userId: string, assetId: string): Promise<AppDTOs.AssetDTO | null> {
    const normalizedUserId = this.usersRepository.accountId(userId);
    const normalizedAssetId = assetId.trim();
    if (!normalizedUserId || !normalizedAssetId) {
      return null;
    }
    let saved: AssetRecord | null = null;
    this.memoryDb.write(state => {
      const table = state[ASSETS_TABLE_NAME];
      const current = table.byId[normalizedAssetId];
      if (
        !current
        || current.ownerUserId !== normalizedUserId
        || this.isSuppressedAssetStatus(current.status)
        || Boolean(current.ownerReleasedAtIso)
      ) {
        return state;
      }
      const nowIso = new Date().toISOString();
      saved = {
        ...current,
        status: 'UR',
        statusBeforeSuppression: LocalAssetsMapper.normalizeAssetStatus(current.status),
        ownerReleasedAtIso: nowIso,
        requests: current.requests
          .filter(request => `${request.userId ?? ''}`.trim() !== normalizedUserId)
          .map(request => LocalAssetsMapper.cloneRequest(request)),
        updatedMs: Date.now(),
        updatedAtIso: nowIso
      };
      const membersTable = state[ACTIVITY_MEMBERS_TABLE_NAME];
      const ownerKey = `asset:${normalizedAssetId}`;
      const releasedMemberIds = new Set(this.assetMemberIds(normalizedAssetId, normalizedUserId));
      const nextMembersById = { ...membersTable.byId };
      releasedMemberIds.forEach(memberId => delete nextMembersById[memberId]);
      const nextIdsByOwnerKey = { ...membersTable.idsByOwnerKey };
      nextIdsByOwnerKey[ownerKey] = (nextIdsByOwnerKey[ownerKey] ?? [])
        .filter(memberId => !releasedMemberIds.has(memberId));
      const { nextTable, nextRequestTable } = this.updateAssetCollections(state, [saved]);
      return {
        ...state,
        [USERS_TABLE_NAME]: this.synchronizeOwnerAssetPendingCounters(
          state[USERS_TABLE_NAME],
          nextTable,
          [normalizedUserId]
        ),
        [ASSETS_TABLE_NAME]: nextTable,
        [ASSET_REQUESTS_TABLE_NAME]: nextRequestTable,
        [ACTIVITY_MEMBERS_TABLE_NAME]: {
          byId: nextMembersById,
          ids: membersTable.ids.filter(memberId => !releasedMemberIds.has(memberId)),
          idsByOwnerKey: nextIdsByOwnerKey
        }
      };
    });
    return saved ? this.toAssetDto(saved, normalizedUserId) : null;
  }

  async takeOverOwnedAsset(userId: string, assetId: string): Promise<AppDTOs.AssetDTO | null> {
    const normalizedUserId = this.usersRepository.accountId(userId);
    const normalizedAssetId = assetId.trim();
    if (!normalizedUserId || !normalizedAssetId) {
      return null;
    }
    let saved: AssetRecord | null = null;
    this.memoryDb.write(state => {
      const table = state[ASSETS_TABLE_NAME];
      const current = table.byId[normalizedAssetId];
      if (!current || LocalAssetsMapper.normalizeAssetStatus(current.status) !== 'UR' || !this.canTakeOverAsset(current, normalizedUserId)) {
        return state;
      }
      const actor = this.usersRepository.queryUserById(normalizedUserId);
      saved = this.withResolvedAssetRelevance({
        ...current,
        ownerUserId: normalizedUserId,
        ownerName: actor?.name ?? current.ownerName,
        status: LocalAssetsMapper.restoredAssetStatus(current),
        statusBeforeSuppression: null,
        ownerReleasedAtIso: null,
        updatedMs: Date.now(),
        updatedAtIso: new Date().toISOString()
      });
      const { nextTable, nextRequestTable } = this.updateAssetCollections(state, [saved]);
      return {
        ...state,
        [USERS_TABLE_NAME]: this.synchronizeOwnerAssetPendingCounters(
          state[USERS_TABLE_NAME],
          nextTable,
          [current.ownerUserId, normalizedUserId]
        ),
        [ASSETS_TABLE_NAME]: nextTable,
        [ASSET_REQUESTS_TABLE_NAME]: nextRequestTable
      };
    });
    return saved ? this.toAssetDto(saved, normalizedUserId) : null;
  }

  async makeAssetManager(
    userId: string,
    assetId: string,
    targetUserId: string
  ): Promise<AppDTOs.AssetDTO | null> {
    const normalizedUserId = this.usersRepository.accountId(userId);
    const normalizedAssetId = assetId.trim();
    const normalizedTargetUserId = targetUserId.trim();
    if (!normalizedUserId || !normalizedAssetId || !normalizedTargetUserId) {
      return null;
    }

    let saved: AssetRecord | null = null;
    this.memoryDb.write(state => {
      const table = state[ASSETS_TABLE_NAME];
      const current = table.byId[normalizedAssetId];
      if (!current
        || current.ownerUserId === normalizedTargetUserId
        || !this.canManageAssetMembers(current, normalizedUserId)
        || !this.isActiveDemoUser(normalizedTargetUserId)
        || this.isAcceptedAssetManager(normalizedAssetId, normalizedTargetUserId)) {
        return state;
      }
      const now = new Date();
      const target = this.resolveAssetRoleDemoUser(normalizedTargetUserId, current);
      const nextRequests = this.promotedAssetRequests(current, target);
      saved = this.withResolvedAssetRelevance({
        ...current,
        requests: nextRequests,
        updatedMs: now.getTime(),
        updatedAtIso: now.toISOString()
      });
      const { nextTable, nextRequestTable } = this.updateAssetCollections(state, [saved]);
      const nextState = this.upsertDemoAssetManagerRecord(state, saved, normalizedUserId, target, now);
      return {
        ...nextState,
        [USERS_TABLE_NAME]: this.synchronizeOwnerAssetPendingCounters(
          nextState[USERS_TABLE_NAME],
          nextTable,
          [current.ownerUserId]
        ),
        [ASSETS_TABLE_NAME]: nextTable,
        [ASSET_REQUESTS_TABLE_NAME]: nextRequestTable
      };
    });
    return saved ? this.toAssetDto(saved, normalizedUserId) : null;
  }

  async revokeAssetManager(userId: string, assetId: string, targetUserId: string): Promise<AppDTOs.AssetDTO | null> {
    const normalizedUserId = this.usersRepository.accountId(userId);
    const normalizedAssetId = assetId.trim();
    const normalizedTargetUserId = targetUserId.trim();
    if (!normalizedUserId || !normalizedAssetId || !normalizedTargetUserId) {
      return null;
    }

    let saved: AssetRecord | null = null;
    this.memoryDb.write(state => {
      const table = state[ASSETS_TABLE_NAME];
      const current = table.byId[normalizedAssetId];
      const targetManager = this.assetMemberIndex(normalizedAssetId)?.managers.get(normalizedTargetUserId);
      if (!current
        || !this.canManageAssetMembers(current, normalizedUserId)
        || !targetManager
        || (current.ownerUserId !== normalizedUserId
          && targetManager.managerGrantedByUserId !== normalizedUserId)) {
        return state;
      }
      const now = new Date();
      saved = this.withResolvedAssetRelevance({
        ...current,
        requests: current.requests.map(request => request.userId === normalizedTargetUserId
          ? {
              ...LocalAssetsMapper.cloneRequest(request),
              note: 'Borrow request approved by the owner.',
              menuActions: ['makeManager']
            }
          : LocalAssetsMapper.cloneRequest(request)),
        updatedMs: now.getTime(),
        updatedAtIso: now.toISOString()
      });

      const membersTable = state[ACTIVITY_MEMBERS_TABLE_NAME];
      const nextMembersById = { ...membersTable.byId };
      this.assetMemberIds(normalizedAssetId, normalizedTargetUserId).forEach(memberId => {
        const member = nextMembersById[memberId];
        nextMembersById[memberId] = {
          ...member,
          role: 'Member',
          statusText: 'Accepted asset member.',
          managerGrantedByUserId: null,
          actionAtIso: now.toISOString(),
          updatedMs: now.getTime(),
          updatedAtIso: now.toISOString()
        };
      });
      const { nextTable, nextRequestTable } = this.updateAssetCollections(state, [saved]);
      return {
        ...state,
        [USERS_TABLE_NAME]: this.synchronizeOwnerAssetPendingCounters(
          state[USERS_TABLE_NAME],
          nextTable,
          [current.ownerUserId]
        ),
        [ASSETS_TABLE_NAME]: nextTable,
        [ASSET_REQUESTS_TABLE_NAME]: nextRequestTable,
        [ACTIVITY_MEMBERS_TABLE_NAME]: {
          byId: nextMembersById,
          ids: [...membersTable.ids],
          idsByOwnerKey: { ...membersTable.idsByOwnerKey }
        }
      };
    });
    return saved ? this.toAssetDto(saved, normalizedUserId) : null;
  }

  private queryUsers(): UserDto[] {
    return this.usersRepository.queryAllUsers();
  }

  // A database write replaces the members table. Index only the requested
  // asset, keeping the first row and first accepted manager for legacy duplicates.
  private readonly memberAccess = new WeakMap<ActivityMembersRecordCollection, Map<string, AssetMemberIndex>>();

  // A local write replaces the request array. Build the lookup only for
  // assets whose booking or takeover state is actually queried.
  private readonly requestIndexes = new WeakMap<readonly AssetMemberRequestRecord[], AssetRequestIndex>();

  private requestIndex(record: AssetRecord): AssetRequestIndex {
    const cached = this.requestIndexes.get(record.requests);
    if (cached) return cached;
    const index: AssetRequestIndex = { byId: new Map(), scopes: new Map(), accepted: new Set() };
    record.requests.forEach((request, position) => {
      const id = request.id?.trim() ?? '';
      const positions = index.byId.get(id);
      if (positions) positions.push(position);
      else index.byId.set(id, [position]);
      const user = request.userId?.trim();
      const deleted = request.recordStatus === 'D';
      if (user && !deleted && request.status === 'accepted') index.accepted.add(user);
      const event = request.booking?.eventId?.trim();
      const stage = request.booking?.subEventId?.trim();
      if (!event || !stage) return;
      let stages = index.scopes.get(event);
      if (!stages) index.scopes.set(event, stages = new Map());
      let scope = stages.get(stage);
      if (!scope) {
        scope = { positions: [], active: new Map(), departed: new Map() };
        stages.set(stage, scope);
      }
      if (!deleted) scope.positions.push(position);
      if (!user || request.requestKind === 'manual') return;
      if (deleted) {
        if (request.requestKind === 'borrow' && !scope.departed.has(user)) scope.departed.set(user, request);
      } else if (!scope.active.has(user)) {
        scope.active.set(user, position);
      }
    });
    this.requestIndexes.set(record.requests, index);
    return index;
  }

  private assetMemberIndex(assetId: string): AssetMemberIndex | undefined {
    const table = this.memoryDb.read()[ACTIVITY_MEMBERS_TABLE_NAME];
    const key = `asset:${assetId.trim()}`;
    const ids = table.idsByOwnerKey[key];
    if (!ids?.length) return undefined;
    let assets = this.memberAccess.get(table);
    if (!assets) this.memberAccess.set(table, assets = new Map());
    const cached = assets.get(key);
    if (cached) return cached;
    const index: AssetMemberIndex = { firstByUser: new Map(), managers: new Map(), duplicates: new Map() };
    ids.forEach(id => {
      const row = table.byId[id];
      if (!row || row.ownerKey !== key) return;
      const user = row.userId;
      if (!index.firstByUser.has(user)) {
        index.firstByUser.set(user, row);
      } else {
        const duplicates = index.duplicates.get(user);
        if (duplicates) duplicates.push(row);
        else index.duplicates.set(user, [row]);
      }
      if (row.status === 'accepted' && this.isAssetManagerRole(row.role) && !index.managers.has(user)) {
        index.managers.set(user, row);
      }
    });
    assets.set(key, index);
    return index;
  }

  private assetMemberIds(assetId: string, userId: string): string[] {
    const index = this.assetMemberIndex(assetId);
    if (!index) return [];
    const first = index.firstByUser.get(userId);
    if (!first) return [];
    const others = index.duplicates.get(userId);
    return others ? [first.id, ...others.map(row => row.id)] : [first.id];
  }

  private promotedAssetRequests(record: AssetRecord, targetUser: UserDto): AppDTOs.AssetMemberRequestDTO[] {
    const normalizedTargetUserId = targetUser.id;
    let promotedExistingRequest = false;
    const next = record.requests.map(request => {
      const cloned = LocalAssetsMapper.cloneRequest(request);
      if (request.recordStatus === 'D') {
        return cloned;
      }
      if (`${cloned.userId ?? ''}`.trim() !== normalizedTargetUserId) {
        return cloned;
      }
      promotedExistingRequest = true;
      return {
        ...cloned,
        status: 'accepted' as AppConstants.AssetRequestStatus,
        note: 'Promoted to asset manager.',
        menuActions: []
      };
    });
    if (!promotedExistingRequest) {
      const requestId = secureRandomUuid();
      next.push({
        id: `${record.id}:manager:${normalizedTargetUserId}:${requestId}`,
        userId: normalizedTargetUserId,
        name: targetUser.name,
        initials: targetUser.initials,
        gender: targetUser.gender,
        status: 'accepted',
        note: 'Promoted to asset manager.',
        requestKind: 'manual',
        requestedAtIso: new Date().toISOString(),
        booking: null,
        menuActions: []
      });
    }
    return next;
  }

  private upsertDemoAssetManagerRecord(
    state: ReturnType<WorkspaceLocalMemoryDb['read']>,
    asset: AssetRecord,
    actorUserId: string,
    targetUser: UserDto,
    now: Date
  ): ReturnType<WorkspaceLocalMemoryDb['read']> {
    const ownerKey = `asset:${asset.id}`;
    const table = state[ACTIVITY_MEMBERS_TABLE_NAME];
    const targetUserId = targetUser.id;
    const existing = this.assetMemberIndex(asset.id)?.firstByUser.get(targetUserId);
    const recordId = existing?.id ?? `${asset.id}:manager:${targetUserId}`;
    const nowIso = now.toISOString();
    const record: ActivityMemberRecord = {
      ...(existing ?? {}),
      id: recordId,
      userId: targetUser.id,
      name: targetUser.name,
      initials: targetUser.initials,
      gender: targetUser.gender,
      city: targetUser.city || asset.city,
      statusText: 'Can help manage this asset.',
      role: 'Manager',
      status: 'accepted',
      pendingSource: null,
      requestKind: null,
      invitedByUserId: null,
      invitedByActiveUser: false,
      metAtIso: existing?.metAtIso ?? nowIso,
      actionAtIso: nowIso,
      metWhere: asset.title,
      avatarUrl: ActivityUtils.firstImageUrl(targetUser.images),
      profile: targetUser,
      ownerType: 'asset',
      ownerId: asset.id,
      ownerKey,
      createdMs: Number.isFinite(Number(existing?.createdMs)) ? Number(existing?.createdMs) : now.getTime(),
      updatedMs: now.getTime(),
      createdAtIso: existing?.createdAtIso ?? nowIso,
      updatedAtIso: nowIso,
      managerGrantedByUserId: actorUserId,
      updatedUser: actorUserId
    } as ActivityMemberRecord;
    const nextIds = table.byId[recordId] ? table.ids : [recordId, ...table.ids];
    const nextIdsByOwnerKey = { ...table.idsByOwnerKey };
    const bucket = nextIdsByOwnerKey[ownerKey] ?? [];
    nextIdsByOwnerKey[ownerKey] = existing ? bucket : [recordId, ...bucket];
    return {
      ...state,
      [ACTIVITY_MEMBERS_TABLE_NAME]: {
        byId: {
          ...table.byId,
          [recordId]: record
        },
        ids: nextIds,
        idsByOwnerKey: nextIdsByOwnerKey
      }
    };
  }

  private resolveAssetRoleDemoUser(normalizedUserId: string, asset: AssetRecord): UserDto {
    const match = this.usersRepository.queryUserById(normalizedUserId);
    if (match) return WorkspaceUsersMapper.toDto(match);
    const users = this.queryUsers();
    const template = users[ActivityUtils.hashText(`${asset.id}:${normalizedUserId}`) % Math.max(1, users.length)];
    return {
      ...(template ?? users[0]),
      id: normalizedUserId,
      name: normalizedUserId,
      initials: ActivityUtils.initialsFromText(normalizedUserId),
      city: asset.city,
      gender: template?.gender ?? 'man'
    };
  }

  private resolveMenuActions(record: AssetRecord, viewerUserId: string): string[] {
    const normalizedViewerUserId = viewerUserId.trim();
    if (!normalizedViewerUserId) {
      return [];
    }
    const sameOwner = record.ownerUserId === normalizedViewerUserId;
    const isOwner = sameOwner && !record.ownerReleasedAtIso;
    const isManager = isOwner || this.isAcceptedAssetManager(record.id, normalizedViewerUserId);
    const status = LocalAssetsMapper.normalizeAssetStatus(record.status);
    const isTakeOverCandidate = status === 'UR' && this.canTakeOverAsset(record, normalizedViewerUserId);
    if (!isManager && !isTakeOverCandidate) {
      return ['share'];
    }
    const actions: string[] = [];
    if (isTakeOverCandidate) {
      actions.push('takeOver');
    }
    actions.push('share');
    if (isOwner && !this.isSuppressedAssetStatus(status)) {
      actions.push('edit');
      actions.push('delete');
    }
    return actions;
  }

  private canTakeOverAsset(record: AssetRecord, userId: string): boolean {
    const normalizedUserId = this.usersRepository.accountId(userId);
    if (
      LocalAssetsMapper.normalizeAssetStatus(record.status) !== 'UR'
      || !record.ownerReleasedAtIso
      || !normalizedUserId
      || !this.isActiveDemoUser(normalizedUserId)
    ) {
      return false;
    }
    if (normalizedUserId === record.ownerUserId) return false;
    const index = this.assetMemberIndex(record.id);
    if (index?.managers.has(normalizedUserId)) return true;
    if (index?.managers.size && Array.from(index.managers.keys())
      .some(id => id !== record.ownerUserId && this.isActiveDemoUser(id))) return false;
    if (index?.firstByUser.get(normalizedUserId)?.status === 'accepted'
      || index?.duplicates.get(normalizedUserId)?.some(row => row.status === 'accepted')) return true;
    return this.requestIndex(record).accepted.has(normalizedUserId);
  }

  private canManageAssetMembers(record: AssetRecord, userId: string): boolean {
    const normalizedUserId = this.usersRepository.accountId(userId);
    if (!normalizedUserId || !this.isActiveDemoUser(normalizedUserId) || LocalAssetsMapper.normalizeAssetStatus(record.status) === 'T') {
      return false;
    }
    if (record.ownerUserId === normalizedUserId) {
      return !record.ownerReleasedAtIso;
    }
    return this.isAcceptedAssetManager(record.id, normalizedUserId);
  }

  private resolveRequestMenuActions(
    record: AssetRecord,
    request: AppDTOs.AssetMemberRequestDTO,
    viewerUserId: string
  ): string[] {
    const normalizedViewerUserId = viewerUserId.trim();
    const targetUserId = `${request.userId ?? ''}`.trim();
    if (!normalizedViewerUserId
      || !targetUserId
      || request.status !== 'accepted'
      || targetUserId === record.ownerUserId
      || !this.canManageAssetMembers(record, normalizedViewerUserId)
      || !this.isActiveDemoUser(targetUserId)
      || this.isAcceptedAssetManager(record.id, targetUserId)) {
      return [];
    }
    return ['makeManager'];
  }

  private isAcceptedAssetManager(assetId: string, userId: string): boolean {
    const normalizedUserId = this.usersRepository.accountId(userId);
    return Boolean(this.assetMemberIndex(assetId)?.managers.has(normalizedUserId));
  }

  private isAssetManagerRole(role: string | null | undefined): boolean {
    return role === 'Manager' || role === 'Admin';
  }

  private isSuppressedAssetStatus(status: string | null | undefined): boolean {
    const normalized = LocalAssetsMapper.normalizeAssetStatus(status);
    return normalized === 'UR' || normalized === 'B' || normalized === 'D' || normalized === 'I' || normalized === 'T';
  }

  private isContentModerated(record: AssetRecord): boolean {
    return record.status === 'B' && ['under-review', 'rejected', 'blocked'].includes(record.moderationStatus ?? '');
  }

  private isActiveDemoUser(userId: string): boolean {
    const user = this.usersRepository.queryUserById(userId.trim());
    const status = `${user?.status ?? ''}`.trim();
    const profileStatus = `${user?.profileStatus ?? ''}`.trim();
    return status !== 'B'
      && status !== 'D'
      && status !== 'I'
      && profileStatus !== 'blocked'
      && profileStatus !== 'deleted'
      && profileStatus !== 'inactive';
  }

  private inOwnerList(record: AssetRecord, owner: string): boolean {
    return (record.ownerUserId === owner && (!this.isSuppressedAssetStatus(record.status) || this.isContentModerated(record)))
      || (LocalAssetsMapper.normalizeAssetStatus(record.status) === 'UR' && this.canTakeOverAsset(record, owner));
  }

  private visibleOwnerIds(viewer: string): Set<string> {
    return new Set(this.queryVisibleExploreOwners(viewer).map(user => user.id));
  }

  private visibleToViewer(record: AssetRecord, viewer: string, owners: ReadonlySet<string>): boolean {
    return !this.isSuppressedAssetStatus(record.status) && record.ownerUserId !== viewer
      && owners.has(record.ownerUserId)
      && (record.visibility === 'Public'
        || (record.visibility === 'Friends only' && UserProfileState.isFriendOfActiveUser(record.ownerUserId, viewer)));
  }

  private readOwnerAssets(ownerUserId: string): AppDTOs.AssetDTO[] {
    ownerUserId = this.usersRepository.accountId(ownerUserId);
    const state = this.memoryDb.read();
    const table = state[ASSETS_TABLE_NAME];
    const requestTable = state[ASSET_REQUESTS_TABLE_NAME];
    const records = table.ids
      .map(id => table.byId[id])
      .filter((record): record is AssetRecord => Boolean(record))
      .filter(record => this.inOwnerList(record, ownerUserId))
      .sort((left, right) => right.updatedMs - left.updatedMs);
    return records.map(record => this.toAssetDto(record, ownerUserId, this.assetRequestMetrics(requestTable, record)));
  }

  private readVisibleAssetRecords(
    activeUserId: string,
    type: AppConstants.AssetType,
    category: string,
    state = this.memoryDb.read()
  ): AssetRecord[] {
    const table = state[ASSETS_TABLE_NAME];
    const owners = this.visibleOwnerIds(activeUserId);
    const visible: AssetRecord[] = [];
    owners.forEach(owner => {
      const ids = table.idsByOwnerUserId[owner];
      if (!ids) return;
      new Set(ids).forEach(id => {
        const record = table.byId[id];
        if (record?.ownerUserId === owner && record.type === type && (!category || record.category === category)
          && this.visibleToViewer(record, activeUserId, owners)) visible.push(record);
      });
    });
    return visible;
  }

  private assetRequestMetrics(requestTable: AssetRequestsRecordCollection, record: AssetRecord) {
    return LocalAssetsMapper.toAssetRequestMetrics(requestTable, record);
  }

  private compareVisibleAssetRecords(
    left: AssetRecord,
    right: AssetRecord,
    viewerAffinity: number
  ): number {
    const scoreDelta = this.assetExploreScore(right, viewerAffinity) - this.assetExploreScore(left, viewerAffinity);
    if (scoreDelta !== 0) {
      return scoreDelta;
    }
    return left.title.localeCompare(right.title) || left.id.localeCompare(right.id);
  }

  private normalizeAssetExploreOrder(order: AppDTOs.AssetExploreOrder | null | undefined): AppDTOs.AssetExploreOrder {
    return order === 'lowest-price' || order === 'fewest-policies'
      ? order
      : 'availability';
  }

  private toAssetExploreProjection(
    record: AssetRecord,
    startAtIso: string,
    endAtIso: string
  ): AssetExploreRecordProjection {
    return {
      record,
      availability: this.availableQuantityForWindow(record, startAtIso, endAtIso),
      price: this.assetPriceAmount(record),
      policyCount: record.policiesEnabled === true ? (record.policies ?? []).length : 0
    };
  }

  private compareAssetExploreProjections(
    left: AssetExploreRecordProjection,
    right: AssetExploreRecordProjection,
    order: AppDTOs.AssetExploreOrder
  ): number {
    if (order === 'lowest-price') {
      return (left.price - right.price)
        || (right.availability - left.availability)
        || this.compareAssetExploreProjectionIdentity(left, right);
    }
    if (order === 'fewest-policies') {
      return (left.policyCount - right.policyCount)
        || (right.availability - left.availability)
        || this.compareAssetExploreProjectionIdentity(left, right);
    }
    return (right.availability - left.availability)
      || (left.price - right.price)
      || this.compareAssetExploreProjectionIdentity(left, right);
  }

  private compareAssetExploreProjectionIdentity(
    left: AssetExploreRecordProjection,
    right: AssetExploreRecordProjection
  ): number {
    return left.record.title.localeCompare(right.record.title)
      || (left.record.ownerName ?? '').localeCompare(right.record.ownerName ?? '')
      || left.record.id.localeCompare(right.record.id);
  }

  private availableQuantityForWindow(record: AssetRecord, startAtIso: string, endAtIso: string): number {
    return PricingBuilder.availableAssetQuantity(
      AssetCardBuilder.storedQuantityValue(record), record.requests, startAtIso, endAtIso,
      { allowUnspecifiedWindow: false, include: request => request.recordStatus !== 'D' }
    );
  }

  private assetPriceAmount(record: AssetRecord): number {
    const amount = Number(record.pricing?.basePrice);
    return Number.isFinite(amount) ? Math.max(0, amount) : 0;
  }

  private assetExploreScore(record: AssetRecord, viewerAffinity: number): number {
    const assetAffinity = this.assetAffinityOrderValue(record);
    const boost = this.assetBoostOrderValue(record);
    if (viewerAffinity > 0 && assetAffinity > 0) {
      return boost - (Math.abs(viewerAffinity - assetAffinity) / LocalAssetsRepository.AFFINITY_DISTANCE_BOOST_SCALE);
    }
    return boost + (assetAffinity / LocalAssetsRepository.AFFINITY_DISTANCE_BOOST_SCALE);
  }

  private assetAffinityOrderValue(record: AssetRecord): number {
    const stored = Number(record.affinity);
    return Number.isFinite(stored) ? Math.max(0, Math.trunc(stored)) : this.resolveAssetAffinity(record);
  }

  private assetBoostOrderValue(record: AssetRecord): number {
    const stored = Number(record.boost);
    return Number.isFinite(stored) ? Math.max(0, stored) : this.resolveAssetBoost(record);
  }

  private toAssetDto(
    record: AssetRecord,
    viewerUserId = '',
    requestMetrics?: AppDTOs.AssetRequestMetricsDTO | null
  ): AppDTOs.AssetDTO {
    const card = LocalAssetsMapper.toAssetDto(record, {
      viewerUserId,
      requestMetrics,
      resolveMenuActions: (assetRecord, activeUserId) => this.resolveMenuActions(assetRecord, activeUserId),
      resolveRequestMenuActions: (assetRecord, request, activeUserId) => this.resolveRequestMenuActions(assetRecord, request, activeUserId)
    });
    const owner = this.usersRepository.queryUserById(record.ownerUserId);
    return {
      ...card,
      ownerAvatarUrl: ActivityUtils.firstImageUrl(owner?.images) || null
    };
  }

  private toAssetDetailDto(
    record: AssetRecord,
    viewerUserId = '',
    requestMetrics?: AppDTOs.AssetRequestMetricsDTO | null
  ): AppDTOs.AssetDetailDTO {
    const card = LocalAssetsMapper.toAssetDetailDto(record, {
      viewerUserId,
      requestMetrics,
      resolveMenuActions: (assetRecord, activeUserId) => this.resolveMenuActions(assetRecord, activeUserId),
      resolveRequestMenuActions: (assetRecord, request, activeUserId) => this.resolveRequestMenuActions(assetRecord, request, activeUserId)
    });
    const owner = this.usersRepository.queryUserById(record.ownerUserId);
    return {
      ...card,
      ownerAvatarUrl: ActivityUtils.firstImageUrl(owner?.images) || null
    };
  }

  private mergeAssetRecord(
    existing: AssetRecord | undefined,
    incoming: AssetRecord,
    timestampMs: number
  ): AssetRecord {
    const timestampIso = new Date(timestampMs).toISOString();
    const requests = [...incoming.requests];
    if (existing?.requests.length) {
      const currentIds = new Set(incoming.requests.map(request => request.id));
      existing.requests.forEach(request => {
        if (!currentIds.has(request.id)) {
          requests.push({ ...request, recordStatus: 'D', menuActions: [] });
        }
      });
    }
    return {
      ...incoming,
      statusBeforeSuppression: existing?.statusBeforeSuppression ?? incoming.statusBeforeSuppression ?? null,
      ownerName: incoming.ownerName ?? existing?.ownerName,
      requests,
      createdAtIso: existing?.createdAtIso ?? timestampIso,
      updatedAtIso: timestampIso,
      createdMs: existing?.createdMs ?? timestampMs,
      updatedMs: timestampMs
    };
  }

  private withResolvedAssetRelevance(record: AssetRecord): AssetRecord {
    // updateAssetCollections clones nested data at the storage boundary.
    return {
      ...record,
      affinity: this.resolveAssetAffinity(record),
      boost: this.resolveAssetBoost(record)
    };
  }

  private resolveAssetAffinity(record: AssetRecord): number {
    const ownerAffinity = this.queryUserAffinity(record.ownerUserId);
    const tokenScore = ActivityUtils.hashText([
      record.type,
      record.title,
      record.subtitle,
      record.category,
      record.city,
      record.visibility,
      record.details,
      ...(record.routes ?? [])
    ].join('|')) % 997;
    return Math.max(0, Math.trunc(ownerAffinity + (tokenScore * 83)));
  }

  private resolveAssetBoost(record: AssetRecord): number {
    let requestCount = 0;
    let acceptedRequests = 0;
    record.requests.forEach(request => {
      if (request.recordStatus === 'D') return;
      requestCount++;
      if (request.status === 'accepted') acceptedRequests++;
    });
    const capacityAvailable = Math.max(0, Math.trunc(Number(record.capacityTotal) || 0) - acceptedRequests);
    const quantity = Math.max(0, Math.trunc(Number(record.quantity) || 0));
    return Math.max(0, (capacityAvailable * 7) + (quantity * 11) + (requestCount * 13));
  }

  private queryUserAffinity(userId: string): number {
    const user = this.usersRepository.queryUserById(this.usersRepository.accountId(userId));
    return Math.max(0, Math.trunc(Number(user?.affinity) || 0));
  }

  private assetRequestProjectionId(assetId: string, requestId: string): string {
    return `${assetId.trim()}:request:${requestId.trim()}`;
  }

  // A write can change hundreds of assets. Copy the two tables once and
  // rebuild only the affected owner buckets, preserving the original order.
  private updateAssetCollections(
    state: ReturnType<WorkspaceLocalMemoryDb['read']>,
    records: readonly AssetRecord[],
    removed: readonly string[] = []
  ) {
    const table = state[ASSETS_TABLE_NAME];
    const byId = { ...table.byId };
    const idsByOwnerUserId = { ...table.idsByOwnerUserId };
    const added: string[] = [];
    const unlink = (owner: string, id: string) => {
      idsByOwnerUserId[owner] = (idsByOwnerUserId[owner] ?? []).filter(key => key !== id);
    };
    removed.forEach(id => {
      unlink(table.byId[id].ownerUserId, id);
      delete byId[id];
    });
    // Multi-card request updates keep ownership. Only creation and takeover add an owner entry.
    records.forEach(record => {
      const current = byId[record.id];
      if (!current) added.push(record.id);
      if (current?.ownerUserId !== record.ownerUserId) {
        const owner = record.ownerUserId;
        if (current) {
          unlink(current.ownerUserId, record.id);
          unlink(owner, record.id);
        }
        idsByOwnerUserId[owner] = [record.id, ...(idsByOwnerUserId[owner] ?? [])];
      }
      byId[record.id] = LocalAssetsMapper.cloneRecord(record);
    });
    const kept = removed.length ? table.ids.filter(id => byId[id]) : table.ids;
    const ids = added.length ? added.reverse().concat(kept) : kept;
    const nextTable = { byId, ids, idsByOwnerUserId };
    const nextRequestTable = this.synchronizeAssetRequestCollection(state[ASSET_REQUESTS_TABLE_NAME], table, records, removed);
    return { nextTable, nextRequestTable };
  }

  private synchronizeAssetRequestCollection(
    table: AssetRequestsRecordCollection, previous: AssetsRecordCollection,
    assets: readonly AssetRecord[], removed: readonly string[]
  ): AssetRequestsRecordCollection {
    const byId = { ...table.byId };
    const idsByOwnerKey = { ...table.idsByOwnerKey };
    const added: string[] = [];
    const deleted = new Set<string>();
    const remove = (id: string) => {
      deleted.add(id);
      delete byId[id];
    };
    removed.forEach(assetId => {
      const key = assetRequestOwnerKey(assetId);
      idsByOwnerKey[key]?.forEach(remove);
      delete idsByOwnerKey[key];
    });
    assets.forEach(asset => {
      const ownerKey = assetRequestOwnerKey(asset.id);
      const bucket = new Set(idsByOwnerKey[ownerKey]);
      const retained = new Set<string>();
      asset.requests.forEach(request => {
        const requestId = request.id?.trim();
        if (!requestId) return;
        const id = this.assetRequestProjectionId(asset.id, requestId);
        const existing = byId[id];
        if (!existing) added.push(id);
        retained.add(id);
        bucket.add(id);
        byId[id] = this.projectRequest(asset, request, requestId, id, ownerKey, existing);
      });
      // Preserve separately imported rows that were never embedded in the card.
      previous.byId[asset.id]?.requests.forEach(request => {
        if (!request.id?.trim()) return;
        const id = this.assetRequestProjectionId(asset.id, request.id);
        if (!retained.has(id)) {
          remove(id);
          bucket.delete(id);
        }
      });
      idsByOwnerKey[ownerKey] = [...bucket];
    });
    const kept = deleted.size ? table.ids.filter(id => !deleted.has(id)) : table.ids;
    return { byId, ids: added.length ? added.reverse().concat(kept) : kept, idsByOwnerKey };
  }

  private projectRequest(
    asset: AssetRecord, request: AssetMemberRequestRecord, requestId: string,
    id: string, ownerKey: string, existing?: AssetRequestRecord
  ): AssetRequestRecord {
    const requestedAtIso = request.requestedAtIso?.trim();
    const requestedAtMs = requestedAtIso ? Date.parse(requestedAtIso) : Number.NaN;
    const cloned = LocalAssetsMapper.cloneRequest(request);
    if (request.note === 'Promoted to asset manager.') cloned.menuActions = ['revokeManager'];
    return {
      ...cloned,
      id, requestId, ownerKey,
      assetId: asset.id,
      ownerUserId: asset.ownerUserId,
      assetCapacity: Math.max(0, Math.trunc(Number(asset.capacityTotal) || 0)),
      createdMs: existing?.createdMs ?? (Number.isFinite(requestedAtMs) ? requestedAtMs : asset.createdMs),
      updatedMs: asset.updatedMs,
      createdAtIso: existing?.createdAtIso?.trim() || requestedAtIso || asset.createdAtIso,
      updatedAtIso: asset.updatedAtIso
    };
  }

  private queryVisibleExploreOwners(activeUserId: string): UserDto[] {
    let activeUser: UserDto | undefined;
    const allUsers = this.usersRepository.queryVisibleUsers(activeUserId).filter(user => {
      if (user.operator || user.profileStatus !== 'public') return false;
      if (user.id === activeUserId) activeUser = user;
      return true;
    });
    const prioritizedFriends = UserProfileState.friendUsersForActiveUser(
      allUsers,
      activeUserId,
      Math.min(8, LocalAssetsRepository.VISIBLE_EXPLORE_OWNER_LIMIT),
      activeUser
    );
    const prioritizedFriendIds = new Set(prioritizedFriends.map(user => user.id));
    const remainingUsers = allUsers
      .filter(user => user.id !== activeUserId)
      .filter(user => !prioritizedFriendIds.has(user.id))
      .sort((left, right) => left.id.localeCompare(right.id));
    return [
      ...prioritizedFriends,
      ...remainingUsers.slice(0, Math.max(0, LocalAssetsRepository.VISIBLE_EXPLORE_OWNER_LIMIT - prioritizedFriends.length))
    ];
  }

  private readonly pendingByRequests = new WeakMap<readonly AssetMemberRequestRecord[], number>();

  private pendingRequests(asset: AssetRecord): number {
    const cached = this.pendingByRequests.get(asset.requests);
    if (cached !== undefined) return cached;
    const pending = asset.requests.reduce((count, request) => count + Number(
      request.recordStatus !== 'D' && request.status === 'pending' && request.requestKind !== 'manual'
    ), 0);
    this.pendingByRequests.set(asset.requests, pending);
    return pending;
  }

  private synchronizeOwnerAssetPendingCounters(
    users: UsersRecordCollection,
    assets: AssetsRecordCollection,
    ownerUserIds: readonly string[]
  ): UsersRecordCollection {
    const nextById = { ...users.byId };
    new Set(ownerUserIds.map(id => id.trim()).filter(Boolean)).forEach(ownerUserId => {
      const user = nextById[ownerUserId];
      if (!user) return;
      let carsPending = 0;
      let accommodationPending = 0;
      let suppliesPending = 0;
      assets.idsByOwnerUserId[ownerUserId]?.forEach(assetId => {
        const asset = assets.byId[assetId];
        if (!asset || asset.ownerUserId !== ownerUserId || this.isSuppressedAssetStatus(asset.status)) return;
        const pending = this.pendingRequests(asset);
        switch (asset.type) {
          case 'Transport':
            carsPending += pending;
            break;
          case 'Accommodation':
            accommodationPending += pending;
            break;
          case 'Supplies':
            suppliesPending += pending;
            break;
        }
      });
      nextById[ownerUserId] = {
        ...user,
        activities: {
          ...user.activities,
          asset: {
            ...(user.activities.asset ?? {}),
            carsPending,
            accommodationPending,
            suppliesPending
          }
        }
      };
    });
    return {
      byId: nextById,
      ids: [...users.ids]
    };
  }
}
