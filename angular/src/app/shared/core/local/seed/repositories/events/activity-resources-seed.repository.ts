import { ActivityMembersBuilder } from '../../../../base/builders/events/activity-members.builder';
import { eventIndex, isGeneratedSlotRecord } from '../../../source/repositories/events/event-record-index';
import { AssetCardBuilder } from '../../../../base/builders/assets/asset-card.builder';
import { ActivityResourceBuilder } from '../../../../base/builders/events/activity-resource.builder';
import { UiDateUtils } from '@fssrepository/myscoutee-components';
import {
  EVENTS_TABLE_NAME,
  type ActivityEventRecordCollection
} from '../../../source/entity/events/event.entity';
import { Injectable, inject } from '@angular/core';
import { environment } from '../../../../../../../environments/environment';

import { AppUtils } from '@fssrepository/myscoutee-base/app/shared/core/base/app-utils';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import {
  ACTIVITY_MEMBERS_TABLE_NAME,
  type ActivityMembersRecordCollection
} from '../../../source/entity/common/activity.entity';
import {
  ACTIVITY_RESOURCES_TABLE_NAME,
  type ActivityResourcesRecordCollection,
  type ActivitySubEventAssetSettingsByTypeRecord,
  type ActivitySubEventResourceRecord
} from '../../../source/entity/common/activity.entity';
import {
  ASSET_REQUESTS_TABLE_NAME,
  ASSETS_TABLE_NAME,
  type AssetMemberRequestRecord,
  type AssetRequestRecord,
  type AssetRequestsRecordCollection,
  type AssetRecord,
  type AssetSnapshotRecord,
  type AssetsRecordCollection
} from '../../../source/entity/assets/asset.entity';
import type { ActivityEventRecord } from '../../../../contracts/common/activity.interface';

import * as AppConstants from '../../../../common/workspace-constants';

interface SeedActivityResourceRef {
  ownerId: string;
  subEventId: string;
  assetOwnerUserId: string;
}

@Injectable({
  providedIn: 'root'
})
export class SeedActivityResourcesRepository {
  private readonly memoryDb = inject(WorkspaceLocalMemoryDb);
  private lastSeedToken = '';

  seedDefaults(
    ownerUserIds?: readonly string[],
    sourceRecordsByUserId?: ReadonlyMap<string, readonly ActivityEventRecord[]>,
    assetsByUserId?: ReadonlyMap<string, readonly AssetRecord[]>
  ): void {
    const normalizedUserIds = Array.from(new Set(
      (ownerUserIds ?? [])
        .map(userId => `${userId ?? ''}`.trim())
        .filter(userId => userId.length > 0)
    ));
    if (normalizedUserIds.length === 0) {
      return;
    }

    const state = this.memoryDb.read();
    const eventsTable = state[EVENTS_TABLE_NAME];
    const activityMembersTable = state[ACTIVITY_MEMBERS_TABLE_NAME];
    const currentTable = state[ACTIVITY_RESOURCES_TABLE_NAME];
    const currentAssetRequestsTable = state[ASSET_REQUESTS_TABLE_NAME];
    const seedToken = [
      eventsTable.ids.length,
      currentTable.ids.length,
      Object.keys(currentTable.idsByOwnerKey).length,
      currentAssetRequestsTable.ids.length,
      normalizedUserIds.join('|')
    ].join(':');
    if (this.lastSeedToken === seedToken) {
      return;
    }

    const ownedAssetsByUserId = assetsByUserId ?? this.readOwnedAssetsByUsers(
      normalizedUserIds,
      state[ASSETS_TABLE_NAME]
    );
    const sourceRecords = this.mergeSourceRecordsByUserId(
      normalizedUserIds,
      sourceRecordsByUserId,
      this.collectSourceRecordsByUserId(normalizedUserIds, eventsTable)
    );
    const contributorUserIdsByEventId = new Map<string, string[]>();
    const generatedEventResourceRecords = normalizedUserIds.flatMap(userId =>
      this.buildSeededRecordsForUser(
        userId,
        sourceRecords.get(userId)!,
        contributorUserIdsByEventId,
        activityMembersTable
      )
    );
    const manualAssignmentResourceRecords = this.buildAssetRequestResourceRecords(
      normalizedUserIds,
      currentAssetRequestsTable,
      ownedAssetsByUserId
    );
    const assetJoinShowcaseRecords = this.buildAssetJoinShowcaseRecords(sourceRecords, ownedAssetsByUserId);
    const desired = new Map<string, ActivitySubEventResourceRecord>();
    for (const record of [...generatedEventResourceRecords, ...manualAssignmentResourceRecords, ...assetJoinShowcaseRecords]) {
      desired.set(record.id, record);
    }
    const managedUserIds = new Set(normalizedUserIds);
    const nextRecords: ActivitySubEventResourceRecord[] = [];
    const retainedRecordIds = new Set<string>();
    let changed = false;

    for (const id of currentTable.ids) {
      const record = currentTable.byId[id];
      if (!record || retainedRecordIds.has(record.id)) {
        continue;
      }
      const belongsManagedUser = managedUserIds.has(record.assetOwnerUserId);
      if (belongsManagedUser && !desired.has(record.id)) {
        changed = true;
        continue;
      }
      nextRecords.push(record);
      retainedRecordIds.add(record.id);
      desired.delete(record.id);
    }

    if (!changed && !desired.size) {
      this.lastSeedToken = seedToken;
      return;
    }

    for (const record of desired.values()) nextRecords.push(record);
    const nextTable = this.buildCollection(nextRecords);
    const nextAssetsTable = this.syncManualRequestsInAssetsTable(
      state[ASSETS_TABLE_NAME],
      nextRecords,
      eventsTable
    );

    this.memoryDb.write(currentState => ({
      ...currentState,
      [ACTIVITY_RESOURCES_TABLE_NAME]: nextTable,
      [ASSETS_TABLE_NAME]: nextAssetsTable
    }));

    this.lastSeedToken = [
      eventsTable.ids.length,
      nextTable.ids.length,
      Object.keys(nextTable.idsByOwnerKey).length,
      currentAssetRequestsTable.ids.length,
      normalizedUserIds.join('|')
    ].join(':');
  }

  private buildSeededRecordsForUser(
    userId: string,
    sourceRecords: readonly ActivityEventRecord[],
    contributorUserIdsByEventId: Map<string, string[]>,
    members: ActivityMembersRecordCollection
  ): ActivitySubEventResourceRecord[] {
    const nextRecords: ActivitySubEventResourceRecord[] = [];
    let createdMs = UiDateUtils.anchorDate(environment.bootstrapOffsetInDays).getTime();

    for (const record of sourceRecords) {
      let contributors = contributorUserIdsByEventId.get(record.id);
      if (!contributors) {
        const ids = members.idsByOwnerKey[`event:${record.id}`] ?? [];
        const accepted = ids.map(id => members.byId[id])
          .filter(row => row.status === 'accepted')
          .map(row => row.userId?.trim());
        contributors = this.resolveSeededResourceContributorUserIds(record, accepted);
        contributorUserIdsByEventId.set(record.id, contributors);
      }
      if (!contributors.includes(userId)) continue;
      for (const subEventId of this.resourceSeedSubEventIds(record)) {
        const normalizedRef = { ownerId: record.id.trim(), subEventId, assetOwnerUserId: userId };
        const recordId = ActivityResourceBuilder.recordId(normalizedRef);
        const createdAtIso = new Date(createdMs).toISOString();
        nextRecords.push({
          id: recordId,
          ownerKey: ActivityResourceBuilder.ownerKey(normalizedRef),
          ownerId: normalizedRef.ownerId,
          subEventId: normalizedRef.subEventId,
          assetOwnerUserId: normalizedRef.assetOwnerUserId,
          assetAssignmentIds: {},
          assetSettingsByType: {},
          supplyContributionEntriesByAssetId: {},
          fallbackAssetCardsByType: {},
          createdMs,
          updatedMs: createdMs,
          createdAtIso,
          updatedAtIso: createdAtIso
        });
        createdMs += 1;
      }
    }

    return nextRecords;
  }

  private buildAssetJoinShowcaseRecords(
    sourceRecordsByUserId: ReadonlyMap<string, readonly ActivityEventRecord[]>,
    assetsByUserId: ReadonlyMap<string, readonly AssetRecord[]>
  ): ActivitySubEventResourceRecord[] {
    const event = (sourceRecordsByUserId.get('u3') ?? [])
      .find(record => record.id === 'asset-join-demo-nagy-eszter');
    const activeUserId = 'u3';
    const assetManagerUserId = 'u4';
    const asset = (assetsByUserId.get(assetManagerUserId) ?? [])
      .find(record => record.id === `${assetManagerUserId}:asset-transport-3`);
    const subEventId = 'asset-join-demo-nagy-eszter-transport-pickup';
    if (!event || !asset || !this.resourceSeedSubEventIds(event).includes(subEventId)) {
      return [];
    }

    const ref = { ownerId: event.id, subEventId, assetOwnerUserId: activeUserId };
    const createdMs = UiDateUtils.anchorDate(environment.bootstrapOffsetInDays).getTime() + 50_000;
    const createdAtIso = new Date(createdMs).toISOString();
    return [{
      id: ActivityResourceBuilder.recordId(ref),
      status: 'A',
      ownerKey: ActivityResourceBuilder.ownerKey(ref),
      ownerId: ref.ownerId,
      subEventId: ref.subEventId,
      assetOwnerUserId: ref.assetOwnerUserId,
      assetAssignmentIds: {
        [AppConstants.ASSET_TYPE_TRANSPORT]: [asset.id]
      },
      assetSettingsByType: {
        [AppConstants.ASSET_TYPE_TRANSPORT]: {
          [asset.id]: {
            capacityMin: 0,
            capacityMax: AssetCardBuilder.capacityValue(asset),
            quantity: 1,
            addedByUserId: assetManagerUserId,
            routeEnabled: (asset.routes ?? []).length > 0,
            routes: this.normalizeRoutes(asset.routes)
          }
        }
      },
      supplyContributionEntriesByAssetId: {},
      fallbackAssetCardsByType: this.cloneFallbackAssetCardsByType({
        [AppConstants.ASSET_TYPE_TRANSPORT]: [asset]
      }),
      createdMs,
      updatedMs: createdMs,
      createdAtIso,
      updatedAtIso: createdAtIso
    }];
  }

  private resolveSeededResourceContributorUserIds(
    record: ActivityEventRecord,
    acceptedMemberUserIds: readonly string[]
  ): string[] {
    const creatorUserId = `${record.creatorUserId ?? ''}`.trim();
    const candidateUserIds = Array.from(new Set([
      creatorUserId,
      ...acceptedMemberUserIds
    ].filter(Boolean)));
    if (candidateUserIds.length <= 1) {
      return candidateUserIds;
    }
    const targetCount = this.resolveSeededResourceContributorTarget(record, candidateUserIds.length);
    if (targetCount >= candidateUserIds.length) {
      return candidateUserIds;
    }
    // Keep the creator first and compute each participant's weight only once.
    const start = creatorUserId ? 1 : 0;
    const ranked = candidateUserIds.slice(start).map(id => ({
      id, weight: AppUtils.hashText(`activity-resource:${record.id}:${id}`)
    }));
    ranked.sort((a, b) => a.weight - b.weight);
    return candidateUserIds.slice(0, start).concat(ranked.slice(0, targetCount - start).map(entry => entry.id));
  }

  private resolveSeededResourceContributorTarget(record: ActivityEventRecord, maxCount: number): number {
    const seed = AppUtils.hashText(`activity-resource-target:${record.id}:${record.creatorUserId}:${record.activity}`);
    const bucket = seed % 100;
    let target = 1 + (seed % 2);
    if (bucket >= 65 && bucket < 88) {
      target = 2 + ((seed >> 3) % 3);
    } else if (bucket >= 88 && bucket < 97) {
      target = 4 + ((seed >> 5) % 3);
    } else if (bucket >= 97) {
      target = 10 + ((seed >> 7) % 4);
    }
    return Math.max(1, Math.min(maxCount, target));
  }

  private collectSourceRecordsByUserId(
    userIds: readonly string[],
    eventsTable: ActivityEventRecordCollection
  ): Map<string, Map<string, ActivityEventRecord>> {
    const byUser = new Map(userIds.map(id => [id, new Map<string, ActivityEventRecord>()]));
    for (const key of eventsTable.ids) {
      const record = eventsTable.byId[key];
      if (!record?.id?.trim() || !isGeneratedSlotRecord(record) || !record.subEventDefinitions?.length || record.status === 'T') continue;
      const admins = ActivityMembersBuilder.normalizeUserIds([record.creatorUserId, ...(record.adminIds ?? [])]);
      for (const id of admins) {
        const byEvent = byUser.get(id);
        if (!byEvent) continue;
        const current = byEvent.get(record.id);
        if (!current || this.shouldPreferParticipantSourceRecord(record, current)) byEvent.set(record.id, record);
      }
    }
    return byUser;
  }

  private mergeSourceRecordsByUserId(
    userIds: readonly string[],
    sourceRecordsByUserId: ReadonlyMap<string, readonly ActivityEventRecord[]> | undefined,
    generated: Map<string, Map<string, ActivityEventRecord>>
  ): Map<string, ActivityEventRecord[]> {
    const result = new Map<string, ActivityEventRecord[]>();
    for (const userId of userIds) {
      const byId = new Map<string, ActivityEventRecord>();
      for (const record of sourceRecordsByUserId?.get(userId) ?? []) {
        if (record.id?.trim() && isGeneratedSlotRecord(record) && record.subEventDefinitions?.length) byId.set(record.id, record);
      }
      for (const [id, record] of generated.get(userId)!) byId.set(id, record);
      result.set(userId, [...byId.values()]);
    }
    return result;
  }

  private resourceSeedSubEventIds(record: ActivityEventRecord): string[] {
    return Array.from(new Set((record.subEventDefinitions ?? [])
      .map((item, index) => item?.id?.trim() || `subevent-${index + 1}`)));
  }

  private shouldPreferParticipantSourceRecord(next: ActivityEventRecord, current: ActivityEventRecord): boolean {
    const nextPublished = this.isPublishedEventStatus(next.status);
    const currentPublished = this.isPublishedEventStatus(current.status);
    if (nextPublished !== currentPublished) {
      return nextPublished;
    }
    return next.activity >= current.activity;
  }

  private isPublishedEventStatus(status: ActivityEventRecord['status'] | null | undefined): boolean {
    return `${status ?? 'A'}`.trim() === 'A';
  }

  private readOwnedAssetsByUsers(
    userIds: readonly string[],
    table: AssetsRecordCollection
  ): Map<string, AssetRecord[]> {
    const assetsByUserId = new Map<string, AssetRecord[]>();
    for (const userId of userIds) {
      assetsByUserId.set(
        userId,
        (table.idsByOwnerUserId[userId] ?? [])
          .map(id => table.byId[id])
          .filter((record): record is AssetRecord => Boolean(record))
      );
    }
    return assetsByUserId;
  }

  private buildAssetRequestResourceRecords(
    ownerUserIds: readonly string[],
    requestsTable: AssetRequestsRecordCollection,
    assetsByUserId: ReadonlyMap<string, readonly AssetRecord[]>
  ): ActivitySubEventResourceRecord[] {
    const managedUserIds = new Set(ownerUserIds);
    const assetById = new Map<string, AssetRecord>();
    for (const userId of ownerUserIds) {
      for (const asset of assetsByUserId.get(userId) ?? []) assetById.set(asset.id.trim(), asset);
    }

    const recordsById = new Map<string, ActivitySubEventResourceRecord>();
    for (const requestId of new Set(requestsTable.ids)) {
      const request = requestsTable.byId[requestId];
      if (!request || request.recordStatus === 'D' || request.requestKind !== 'manual' || request.status !== 'accepted') continue;
      const ownerUserId = request.ownerUserId?.trim();
      if (!managedUserIds.has(ownerUserId) || !request.assetId?.trim()) continue;
      const asset = assetById.get(request.assetId.trim());
      if (!asset || asset.ownerUserId?.trim() !== ownerUserId) continue;
      const normalizedRef = ActivityResourceBuilder.normalizeRef({
        ownerId: request.booking?.eventId ?? '',
        subEventId: request.booking?.subEventId ?? '',
        assetOwnerUserId: ownerUserId
      });
      if (!normalizedRef) continue;
      const recordId = ActivityResourceBuilder.recordId(normalizedRef);
      const record = recordsById.get(recordId) ?? this.createAssetRequestResourceRecord(normalizedRef, request);
      this.applyAssetRequestAssignment(record, asset, request);
      recordsById.set(recordId, record);
    }

    return [...recordsById.values()];
  }

  private createAssetRequestResourceRecord(
    ref: SeedActivityResourceRef,
    request: AssetRequestRecord
  ): ActivitySubEventResourceRecord {
    const createdMs = this.requestTime(request.createdMs, request.createdAtIso, Date.now());
    const createdAtIso = request.createdAtIso || new Date(createdMs).toISOString();
    return {
      id: ActivityResourceBuilder.recordId(ref),
      status: 'A',
      ownerKey: ActivityResourceBuilder.ownerKey(ref),
      ownerId: ref.ownerId,
      subEventId: ref.subEventId,
      assetOwnerUserId: ref.assetOwnerUserId,
      assetAssignmentIds: {},
      assetSettingsByType: {},
      supplyContributionEntriesByAssetId: {},
      fallbackAssetCardsByType: {},
      createdMs,
      updatedMs: createdMs,
      createdAtIso,
      updatedAtIso: createdAtIso
    };
  }

  private applyAssetRequestAssignment(
    record: ActivitySubEventResourceRecord,
    asset: AssetRecord,
    request: AssetRequestRecord
  ): void {
    const type = asset.type;
    const assetId = asset.id.trim();
    const settings = record.assetSettingsByType[type] ??= {};
    if (!settings[assetId]) (record.assetAssignmentIds[type] ??= []).push(assetId);

    const quantity = AssetCardBuilder.positiveQuantity(request.booking?.quantity);
    const routes = this.normalizeRoutes(asset.routes);
    settings[assetId] = {
      capacityMin: 0,
      capacityMax: type === AppConstants.ASSET_TYPE_SUPPLIES ? quantity : AssetCardBuilder.capacityValue(asset),
      quantity,
      addedByUserId: record.assetOwnerUserId,
      routeEnabled: routes.length > 0,
      routes
    };

    if (type === AppConstants.ASSET_TYPE_SUPPLIES) {
      const entries = record.supplyContributionEntriesByAssetId[assetId] ??= [];
      entries.push({
        id: `${request.id}:seed-supply`, userId: record.assetOwnerUserId, quantity,
        addedAtIso: request.createdAtIso || record.createdAtIso
      });
    }

    const updatedMs = this.requestTime(request.updatedMs, request.updatedAtIso, this.requestTime(request.createdMs, request.createdAtIso, record.createdMs));
    if (updatedMs >= record.updatedMs) {
      record.updatedMs = updatedMs;
      record.updatedAtIso = request.updatedAtIso || new Date(updatedMs).toISOString();
    }
  }

  private requestTime(ms: number, iso: string, fallback: number): number {
    const stored = Math.trunc(Number(ms));
    if (Number.isFinite(stored) && stored > 0) return stored;
    return UiDateUtils.dateTimeMs(iso) ?? fallback;
  }

  private buildCollection(records: readonly ActivitySubEventResourceRecord[]): ActivityResourcesRecordCollection {
    const byId: Record<string, ActivitySubEventResourceRecord> = {};
    const ids: string[] = [];
    const idsByOwnerKey: Record<string, string[]> = {};
    for (const record of records) {
      byId[record.id] = this.cloneRecord(record);
      ids.push(record.id);
      const ownerBucket = idsByOwnerKey[record.ownerKey] ?? [];
      ownerBucket.push(record.id);
      idsByOwnerKey[record.ownerKey] = ownerBucket;
    }
    return { byId, ids, idsByOwnerKey };
  }

  private cloneRecord(record: ActivitySubEventResourceRecord): ActivitySubEventResourceRecord {
    return {
      ...record,
      assetAssignmentIds: ActivityResourceBuilder.cloneAssetAssignmentIds(record.assetAssignmentIds),
      assetSettingsByType: this.cloneAssetSettingsByType(record.assetSettingsByType),
      supplyContributionEntriesByAssetId: ActivityResourceBuilder.cloneSupplyContributionEntriesByAssetId(
        record.supplyContributionEntriesByAssetId
      ),
      fallbackAssetCardsByType: this.cloneFallbackAssetCardsByType(
        record.fallbackAssetCardsByType
      )
    };
  }

  private syncManualRequestsInAssetsTable(
    table: AssetsRecordCollection,
    resourceRecords: readonly ActivitySubEventResourceRecord[],
    events: ActivityEventRecordCollection
  ): AssetsRecordCollection {
    const nextById = { ...table.byId };
    const { byEvent, order } = eventIndex(events);
    const requestPositions = new Map<string, Map<string, number>>();
    const bookingKey = (event: string, stage: string) => `${event.length}:${event}${stage}`;
    let changed = false;
    for (const record of resourceRecords) {
      let key = byEvent.get(record.ownerId)?.at(-1);
      if (!key) {
        // Preserve the first parent in storage order for legacy composite owner IDs.
        let first = Infinity;
        for (let split = record.ownerId.indexOf(':'); split > 0; split = record.ownerId.indexOf(':', split + 1)) {
          const parent = byEvent.get(record.ownerId.slice(0, split));
          if (parent && order.get(parent[0])! < first) {
            first = order.get(parent[0])!;
            key = parent.at(-1);
          }
        }
      }
      if (!key) continue;
      const event = events.byId[key];
      const subEventId = record.subEventId;
      if (!this.resourceSeedSubEventIds(event).includes(subEventId)) continue;
      for (const type of AppConstants.ASSET_TYPES) {
        const assignedIds = record.assetAssignmentIds[type] ?? [];
        for (const assetId of assignedIds) {
          const card = nextById[assetId];
          if (!card) {
            continue;
          }
          let positions = requestPositions.get(assetId);
          if (!positions) {
            positions = new Map();
            for (const [index, request] of card.requests.entries()) {
              if (request.requestKind !== 'manual' || !request.booking) continue;
              const { eventId, subEventId } = request.booking;
              if (!eventId || !subEventId) continue;
              const id = bookingKey(eventId.trim(), subEventId.trim());
              if (!positions.has(id)) positions.set(id, index);
            }
            requestPositions.set(assetId, positions);
          }
          const id = bookingKey(record.ownerId, subEventId);
          const existingRequestIndex = positions.get(id);
          const existingRequest = existingRequestIndex === undefined ? undefined : card.requests[existingRequestIndex];
          const settings = record.assetSettingsByType[type]?.[assetId] ?? null;
          const quantity = type === AppConstants.ASSET_TYPE_SUPPLIES
            ? (record.supplyContributionEntriesByAssetId[assetId] ?? [])
                .reduce((sum, entry) => sum + entry.quantity, 0)
              || AssetCardBuilder.positiveQuantity(settings?.quantity)
            : AssetCardBuilder.positiveQuantity(settings?.quantity);
          const desiredRequest: AssetMemberRequestRecord = {
            id: existingRequest?.id ?? `manual:${record.ownerId}:${subEventId}:${card.id}`,
            userId: record.assetOwnerUserId,
            name: 'Demo User',
            initials: 'DU',
            gender: 'man',
            status: 'accepted',
            note: '',
            requestKind: 'manual',
            requestedAtIso: existingRequest?.requestedAtIso ?? record.createdAtIso,
            booking: {
              eventId: record.ownerId,
              subEventId,
              startAtIso: event.startAtIso,
              endAtIso: event.endAtIso,
              quantity,
              totalAmount: 0,
              currency: 'USD',
              acceptedPolicyIds: [],
              paymentSessionId: '',
              inventoryApplied: true
            }
          };
          if (
            !existingRequest
            || ActivityResourceBuilder.assetRequestSyncSignature(existingRequest) !== ActivityResourceBuilder.assetRequestSyncSignature(desiredRequest)
          ) {
            const nextRequests = card === table.byId[assetId] ? [...card.requests] : card.requests;
            if (existingRequestIndex !== undefined) {
              nextRequests[existingRequestIndex] = desiredRequest;
            } else {
              positions.set(id, nextRequests.length);
              nextRequests.push(desiredRequest);
            }
            nextById[assetId] = {
              ...card,
              requests: nextRequests,
              updatedMs: record.updatedMs,
              updatedAtIso: record.updatedAtIso
            };
            changed = true;
          }
        }
      }
    }
    return changed ? { ...table, byId: nextById } : table;
  }

  private cloneAssetSettingsByType(
    source: ActivitySubEventAssetSettingsByTypeRecord | null | undefined
  ): ActivitySubEventAssetSettingsByTypeRecord {
    const next: ActivitySubEventAssetSettingsByTypeRecord = {};
    for (const type of AppConstants.ASSET_TYPES) {
      const rawMap = source?.[type];
      if (!rawMap || typeof rawMap !== 'object') {
        continue;
      }
      const normalizedMap: NonNullable<ActivitySubEventAssetSettingsByTypeRecord[typeof type]> = {};
      for (const [assetId, settings] of Object.entries(rawMap)) {
        const normalizedAssetId = assetId.trim();
        if (!normalizedAssetId || !settings) {
          continue;
        }
        const routes = this.normalizeRoutes(settings.routes);
        normalizedMap[normalizedAssetId] = {
          capacityMin: Math.max(0, Math.trunc(Number(settings.capacityMin) || 0)),
          capacityMax: Math.max(0, Math.trunc(Number(settings.capacityMax) || 0)),
          quantity: AssetCardBuilder.positiveQuantity(settings?.quantity),
          addedByUserId: `${settings.addedByUserId ?? ''}`.trim(),
          routeEnabled: settings.routeEnabled === true && routes.length > 0,
          routes
        };
      }
      if (Object.keys(normalizedMap).length > 0) {
        next[type] = normalizedMap;
      }
    }
    return next;
  }

  private cloneFallbackAssetCardsByType(
    source: Partial<Record<AppConstants.AssetType, AssetSnapshotRecord[]>> | null | undefined
  ): Partial<Record<AppConstants.AssetType, AssetSnapshotRecord[]>> {
    const next: Partial<Record<AppConstants.AssetType, AssetSnapshotRecord[]>> = {};
    for (const type of AppConstants.ASSET_TYPES) {
      const cards = source?.[type];
      if (!Array.isArray(cards) || cards.length === 0) {
        continue;
      }
      next[type] = cards.map(card => ({
        ...card,
        requests: (card.requests ?? []).map(request => AssetCardBuilder.cloneRequest(request)),
        menuActions: [...(card.menuActions ?? [])]
      }));
    }
    return next;
  }

  private normalizeRoutes(routes: readonly string[] | undefined | null): string[] {
    return Array.from(new Set((routes ?? [])
      .map(route => `${route ?? ''}`.trim())
      .filter(route => route.length > 0)));
  }
}
