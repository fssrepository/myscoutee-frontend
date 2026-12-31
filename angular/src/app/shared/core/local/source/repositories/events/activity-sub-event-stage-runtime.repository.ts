import { subEventDeletionSelection, upsertOwnerCollection } from '../../../common/record-collection';
import { Injectable, inject } from '@angular/core';

import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import { LocalActivitySubEventStageRuntimeMapper } from '../../mappers';
import {
  ACTIVITY_SUB_EVENT_STAGE_RUNTIME_TABLE_NAME,
  type ActivitySubEventStageRuntimeRecord,
  type ActivitySubEventStageRuntimeRecordCollection
} from '../../entity/common/activity.entity';

import type * as AppDTOs from '../../../../contracts';
import type { AssetType } from '../../../../common/workspace-constants';

@Injectable({
  providedIn: 'root'
})
export class LocalActivitySubEventStageRuntimeRepository {
  private static readonly STATUS_DELETED = 'D';
  private readonly memoryDb = inject(WorkspaceLocalMemoryDb);

  async flushToIndexedDb(): Promise<void> {
    await this.memoryDb.flushToIndexedDb();
  }

  queryRecordsByRefs(
    refs: readonly AppDTOs.ActivitySubEventStageRuntimeStateRefDTO[]
  ): ActivitySubEventStageRuntimeRecord[] {
    const ids = new Set<string>();
    for (const ref of refs ?? []) {
      const normalized = LocalActivitySubEventStageRuntimeMapper.normalizeRef(ref);
      if (normalized) ids.add(LocalActivitySubEventStageRuntimeMapper.recordId(normalized));
    }
    const table = this.memoryDb.read()[ACTIVITY_SUB_EVENT_STAGE_RUNTIME_TABLE_NAME];
    return this.activeRecords(table, ids);
  }

  queryRecordsByOwnerIds(ownerIds: readonly string[]): ActivitySubEventStageRuntimeRecord[] {
    const table = this.memoryDb.read()[ACTIVITY_SUB_EVENT_STAGE_RUNTIME_TABLE_NAME];
    const owners = new Set((ownerIds ?? []).map(id => id?.trim()).filter(Boolean));
    const ids = new Set<string>();
    for (const owner of owners) {
      for (const id of table.idsByOwnerKey[owner] ?? []) {
        if (table.byId[id]?.ownerId === owner) ids.add(id);
      }
    }
    return this.activeRecords(table, ids);
  }

  private activeRecords(
    table: ActivitySubEventStageRuntimeRecordCollection, ids: ReadonlySet<string>
  ): ActivitySubEventStageRuntimeRecord[] {
    const records: ActivitySubEventStageRuntimeRecord[] = [];
    for (const id of ids) {
      const record = table.byId[id];
      if (record && !LocalActivitySubEventStageRuntimeMapper.isDeleted(record)) {
        records.push(LocalActivitySubEventStageRuntimeMapper.cloneRecord(record));
      }
    }
    return records;
  }

  peekRecord(
    ref: AppDTOs.ActivitySubEventStageRuntimeStateRefDTO
  ): ActivitySubEventStageRuntimeRecord | null {
    const normalizedRef = LocalActivitySubEventStageRuntimeMapper.normalizeRef(ref);
    if (!normalizedRef) {
      return null;
    }
    const table = this.memoryDb.read()[ACTIVITY_SUB_EVENT_STAGE_RUNTIME_TABLE_NAME];
    const record = table.byId[LocalActivitySubEventStageRuntimeMapper.recordId(normalizedRef)];
    return record && !LocalActivitySubEventStageRuntimeMapper.isDeleted(record)
      ? LocalActivitySubEventStageRuntimeMapper.cloneRecord(record)
      : null;
  }

  replaceRecord(
    record: ActivitySubEventStageRuntimeRecord
  ): ActivitySubEventStageRuntimeRecord | null {
    const normalizedRef = LocalActivitySubEventStageRuntimeMapper.normalizeRef(record);
    if (!normalizedRef) {
      return null;
    }
    const recordClone = LocalActivitySubEventStageRuntimeMapper.cloneRecord(record);
    this.memoryDb.write(currentState => {
      const table = currentState[ACTIVITY_SUB_EVENT_STAGE_RUNTIME_TABLE_NAME];
      return {
        ...currentState,
        [ACTIVITY_SUB_EVENT_STAGE_RUNTIME_TABLE_NAME]: upsertOwnerCollection(table, recordClone)
      };
    });
    return this.peekRecord(normalizedRef);
  }

  markResourceTypeRead(
    ref: AppDTOs.ActivitySubEventStageRuntimeStateRefDTO,
    groupId: string,
    userId: string,
    resourceType: AssetType
  ): string | null {
    return this.markResourceTypesRead(ref, groupId, userId, [resourceType]);
  }

  markResourceTypesRead(
    ref: AppDTOs.ActivitySubEventStageRuntimeStateRefDTO,
    groupId: string,
    userId: string,
    resourceTypes: readonly AssetType[],
    readAtIso = new Date().toISOString()
  ): string | null {
    const record = this.peekRecord(ref);
    const normalizedGroupId = groupId.trim();
    const normalizedUserId = userId.trim();
    const types = new Set(resourceTypes);
    if (!record || !normalizedGroupId || !normalizedUserId || types.size === 0) {
      return null;
    }
    this.setReadAt(record, normalizedGroupId, normalizedUserId, types, readAtIso);
    this.replaceRecord(record);
    return readAtIso;
  }

  private setReadAt(
    record: ActivitySubEventStageRuntimeRecord,
    groupId: string,
    userId: string,
    types: Iterable<AssetType>,
    readAtIso: string
  ): void {
    const byUser = record.groupResourceReadAtByUserId[groupId];
    const byType = { ...byUser?.[userId] };
    for (const type of types) byType[type] = readAtIso;
    record.groupResourceReadAtByUserId = {
      ...record.groupResourceReadAtByUserId, [groupId]: { ...byUser, [userId]: byType }
    };
    record.updatedMs = Date.now();
    record.updatedAtIso = readAtIso;
  }

  // Commit the detached stage snapshot and its read receipts in one write.
  replaceGroupResources(
    record: ActivitySubEventStageRuntimeRecord,
    groupId: string,
    changedTypes: readonly AssetType[],
    actorUserId?: string | null
  ): ActivitySubEventStageRuntimeRecord | null {
    if (!changedTypes.length) return this.replaceRecord(record);
    const byGroup = record.groupResourceReadAtByUserId;
    const byUser = byGroup[groupId];
    if (byUser) {
      for (const [userId, byType] of Object.entries(byUser)) {
        for (const type of changedTypes) delete byType[type];
        if (!Object.keys(byType).length) delete byUser[userId];
      }
      if (!Object.keys(byUser).length) delete byGroup[groupId];
      record.updatedMs = Date.now();
      record.updatedAtIso = new Date(record.updatedMs).toISOString();
    }
    const actor = actorUserId?.trim();
    if (actor) this.setReadAt(record, groupId, actor, changedTypes, new Date().toISOString());
    return this.replaceRecord(record);
  }

  markRecordsDeletedByParentSubEventIds(parentEventId: string, subEventIds: readonly string[]): number {
    const selection = subEventDeletionSelection(parentEventId, subEventIds);
    if (!selection)
      return 0;
    const { normalizedParentEventId, normalizedSubEventIds, nowMs, nowIso } = selection;
    let changedCount = 0;
    this.memoryDb.write(currentState => {
      const table = currentState[ACTIVITY_SUB_EVENT_STAGE_RUNTIME_TABLE_NAME];
      let byId = table.byId;
      for (const owner of Object.keys(table.idsByOwnerKey)) {
        if (owner !== normalizedParentEventId && !owner.startsWith(`${normalizedParentEventId}:`)) continue;
        for (const subEventId of normalizedSubEventIds) {
          const id = LocalActivitySubEventStageRuntimeMapper.recordId({ ownerId: owner, subEventId });
          const record = byId[id];
          if (!record || LocalActivitySubEventStageRuntimeMapper.isDeleted(record)) continue;
          if (byId === table.byId) byId = { ...byId };
          byId[id] = {
            ...record,
            status: LocalActivitySubEventStageRuntimeRepository.STATUS_DELETED,
            updatedMs: nowMs,
            updatedAtIso: nowIso
          };
          changedCount += 1;
        }
      }
      return changedCount
        ? { ...currentState, [ACTIVITY_SUB_EVENT_STAGE_RUNTIME_TABLE_NAME]: { ...table, byId } }
        : currentState;
    });
    return changedCount;
  }
}
