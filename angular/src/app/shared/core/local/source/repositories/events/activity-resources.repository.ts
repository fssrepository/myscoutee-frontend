import { normalizeOwnerCollection, subEventDeletionSelection, upsertOwnerCollection } from '../../../common/record-collection';
import { Injectable, inject } from '@angular/core';

import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import { ActivityResourceBuilder } from '../../../../base/builders/events/activity-resource.builder';
import { LocalActivityResourcesMapper } from '../../mappers';
import {
  ACTIVITY_RESOURCES_TABLE_NAME,
  type ActivityResourcesRecordCollection,
  type ActivitySubEventResourceRecord
} from '../../entity/common/activity.entity';

import type * as AppDTOs from '../../../../contracts';
@Injectable({
  providedIn: 'root'
})
export class LocalActivityResourcesRepository {
  private static readonly STATUS_DELETED = 'D';
  private readonly memoryDb = inject(WorkspaceLocalMemoryDb);

  // The persisted owner key includes the asset provider. Chat and group totals need all providers.
  private readonly ownerIndexes = new WeakMap<ActivityResourcesRecordCollection, {
    byOwner: Map<string, string[]>;
    byEvent: Map<string, string[]>;
    order: Map<string, number>;
  }>();

  private ownerIndex(table: ActivityResourcesRecordCollection) {
    const cached = this.ownerIndexes.get(table);
    if (cached) return cached;
    const byOwner = new Map<string, string[]>();
    const byEvent = new Map<string, string[]>();
    const order = new Map<string, number>();
    const add = (index: Map<string, string[]>, key: string, id: string) => {
      const bucket = index.get(key);
      if (bucket) bucket.push(id);
      else index.set(key, [id]);
    };
    table.ids.forEach((id, position) => {
      const owner = table.byId[id]?.ownerId;
      if (!owner || order.has(id)) return;
      order.set(id, position);
      add(byOwner, owner, id);
      add(byEvent, owner.split(':', 1)[0], id);
    });
    const index = { byOwner, byEvent, order };
    this.ownerIndexes.set(table, index);
    return index;
  }

  private ownerIdsInOrder(table: ActivityResourcesRecordCollection, owners: readonly string[]): string[] {
    const { byOwner, order } = this.ownerIndex(table);
    const ids = owners.flatMap(owner => byOwner.get(owner) ?? []);
    return owners.length > 1 ? ids.sort((a, b) => order.get(a)! - order.get(b)!) : ids;
  }

  private eventResourceIds(table: ActivityResourcesRecordCollection, eventId: string): string[] {
    const root = eventId.split(':', 1)[0];
    const ids = this.ownerIndex(table).byEvent.get(root) ?? [];
    if (root === eventId) return ids;
    return ids.filter(id => {
      const owner = table.byId[id].ownerId;
      return owner === eventId || owner.startsWith(`${eventId}:`);
    });
  }

  async flushToIndexedDb(): Promise<void> {
    await this.memoryDb.flushToIndexedDb();
  }

  peekSubEventResourceRecord(
    ref: AppDTOs.ActivitySubEventResourceStateRefDTO
  ): ActivitySubEventResourceRecord | null {
    const normalizedRef = ActivityResourceBuilder.normalizeRef(ref);
    if (!normalizedRef) {
      return null;
    }
    const table = this.memoryDb.read()[ACTIVITY_RESOURCES_TABLE_NAME];
    let record: ActivitySubEventResourceRecord | undefined;
    for (const id of table.idsByOwnerKey[LocalActivityResourcesMapper.ownerKey(normalizedRef)] ?? []) {
      const item = table.byId[id];
      if (item?.ownerId === normalizedRef.ownerId && item.subEventId === normalizedRef.subEventId
        && item.assetOwnerUserId === normalizedRef.assetOwnerUserId && !LocalActivityResourcesMapper.isDeleted(item)
        && (!record || item.updatedMs > record.updatedMs)) {
        record = item;
      }
    }
    return record
      ? LocalActivityResourcesMapper.cloneRecord(record)
      : null;
  }

  peekSubEventResourceRecords(ownerId: string, subEventId: string): ActivitySubEventResourceRecord[] {
    return Array.from(this.activeResources(ownerId, subEventId), record => LocalActivityResourcesMapper.cloneRecord(record));
  }

  *activeResources(ownerId: string, subEventId: string): Iterable<Readonly<ActivitySubEventResourceRecord>> {
    const owner = ownerId.trim();
    const stage = subEventId.trim();
    if (!owner || !stage) return;
    const table = this.memoryDb.read()[ACTIVITY_RESOURCES_TABLE_NAME];
    for (const id of this.ownerIndex(table).byOwner.get(owner) ?? []) {
      const record = table.byId[id];
      if (record.subEventId === stage && !LocalActivityResourcesMapper.isDeleted(record)) yield record;
    }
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
    const storedTable = await this.memoryDb.readIndexedDbTableEntry<ActivityResourcesRecordCollection>(
      ACTIVITY_RESOURCES_TABLE_NAME
    );
    const table = storedTable
      ? normalizeOwnerCollection<ActivitySubEventResourceRecord>(storedTable)
      : this.memoryDb.read()[ACTIVITY_RESOURCES_TABLE_NAME];
    const entries = (this.ownerIndex(table).byOwner.get(normalizedRef.ownerId) ?? [])
      .map(id => table.byId[id])
      .filter(record => record.subEventId === normalizedRef.subEventId && !LocalActivityResourcesMapper.isDeleted(record))
      .flatMap(record => record.supplyContributionEntriesByAssetId[normalizedAssetId] ?? [])
      .sort((left, right) => Date.parse(right.addedAtIso) - Date.parse(left.addedAtIso));
    const start = normalizedPage * normalizedPageSize;
    return {
      items: entries.slice(start, start + normalizedPageSize).map(entry => ({ ...entry })),
      total: entries.length,
      page: normalizedPage,
      pageSize: normalizedPageSize
    };
  }

  querySubEventResourceRecordsByRefs(
    refs: readonly AppDTOs.ActivitySubEventResourceStateRefDTO[]
  ): ActivitySubEventResourceRecord[] {
    const normalizedRefs = (refs ?? [])
      .map(ref => ActivityResourceBuilder.normalizeRef(ref))
      .filter((ref): ref is AppDTOs.ActivitySubEventResourceStateRefDTO => Boolean(ref));
    if (normalizedRefs.length === 0) {
      return [];
    }
    const table = this.memoryDb.read()[ACTIVITY_RESOURCES_TABLE_NAME];
    const scopeIds = new Set(normalizedRefs.map(ref => ActivityResourceBuilder.scopeId(ref)));
    const owners = new Set(normalizedRefs.map(ref => LocalActivityResourcesMapper.ownerKey(ref)));
    const ids = new Set<string>();
    for (const owner of owners) {
      for (const id of table.idsByOwnerKey[owner] ?? []) ids.add(id);
    }
    return Array.from(ids)
      .map(id => table.byId[id])
      .filter((record): record is ActivitySubEventResourceRecord =>
        Boolean(record)
        && scopeIds.has(ActivityResourceBuilder.scopeId(record))
        && !LocalActivityResourcesMapper.isDeleted(record))
      .map(record => LocalActivityResourcesMapper.cloneRecord(record));
  }

  queryRecordsByOwnerIds(ownerIds: readonly string[]): ActivitySubEventResourceRecord[] {
    const normalizedOwnerIds = new Set(
      (ownerIds ?? []).map(ownerId => `${ownerId ?? ''}`.trim()).filter(Boolean)
    );
    if (normalizedOwnerIds.size === 0) {
      return [];
    }
    const table = this.memoryDb.read()[ACTIVITY_RESOURCES_TABLE_NAME];
    return this.ownerIdsInOrder(table, [...normalizedOwnerIds])
      .map(id => table.byId[id])
      .filter(record => !LocalActivityResourcesMapper.isDeleted(record))
      .map(record => LocalActivityResourcesMapper.cloneRecord(record));
  }

  peekActiveRecordsByEventScope(eventId: string): ActivitySubEventResourceRecord[] {
    const normalizedEventId = `${eventId ?? ''}`.trim();
    if (!normalizedEventId) {
      return [];
    }
    const table = this.memoryDb.read()[ACTIVITY_RESOURCES_TABLE_NAME];
    return this.eventResourceIds(table, normalizedEventId)
      .map(id => table.byId[id])
      .filter(record => !LocalActivityResourcesMapper.isDeleted(record))
      .map(record => LocalActivityResourcesMapper.cloneRecord(record));
  }

  async replaceSubEventResourceRecord(
    record: ActivitySubEventResourceRecord
  ): Promise<ActivitySubEventResourceRecord | null> {
    const normalizedRef = ActivityResourceBuilder.normalizeRef(record);
    if (!normalizedRef) {
      return null;
    }
    const recordClone = LocalActivityResourcesMapper.cloneRecord(record);
    this.memoryDb.write(currentState => {
      const table = currentState[ACTIVITY_RESOURCES_TABLE_NAME];
      return {
        ...currentState,
        [ACTIVITY_RESOURCES_TABLE_NAME]: upsertOwnerCollection(table, recordClone)
      };
    });
    return LocalActivityResourcesMapper.cloneRecord(recordClone);
  }

  markRecordsDeletedByParentSubEventIds(parentEventId: string, subEventIds: readonly string[]): number {
    const selection = subEventDeletionSelection(parentEventId, subEventIds);
    if (!selection)
      return 0;
    const { normalizedParentEventId, normalizedSubEventIds, nowMs, nowIso } = selection;
    let changedCount = 0;
    this.memoryDb.write(currentState => {
      const table = currentState[ACTIVITY_RESOURCES_TABLE_NAME];
      let byId = table.byId;
      for (const id of this.eventResourceIds(table, normalizedParentEventId)) {
        const record = byId[id];
        if (LocalActivityResourcesMapper.isDeleted(record) || !normalizedSubEventIds.has(record.subEventId)) continue;
        if (byId === table.byId) byId = { ...byId };
        byId[id] = { ...record, status: LocalActivityResourcesRepository.STATUS_DELETED, updatedMs: nowMs, updatedAtIso: nowIso };
        changedCount += 1;
      }
      return changedCount
        ? { ...currentState, [ACTIVITY_RESOURCES_TABLE_NAME]: { ...table, byId } }
        : currentState;
    });
    return changedCount;
  }
}
