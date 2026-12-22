import {
  USER_RATES_OUTBOX_TABLE_NAME,
  type UserRateOutboxRecord,
  type UserRateRecord
} from '../../../local/source/entity/affinity/rate.entity';
import { Injectable, inject } from '@angular/core';

import { environment } from '../../../../../../environments/environment';
import { type WorkspaceMemoryDb, WorkspaceHttpMemoryDb, WorkspaceLocalMemoryDb } from '../../../common/workspace.db';
import { resolveRouteConfig } from '@fssrepository/myscoutee-base/app/shared/core/base/config';
import type { UserRatesSyncResult } from '../../../contracts/common/activity.interface';

@Injectable({
  providedIn: 'root'
})
export class RateOutboxRepository {

  private updatePendingOutbox(outboxIds: string[], update: (record: UserRateOutboxRecord, nowIso: string) => UserRateOutboxRecord): void {
    const normalizedIds = outboxIds
      .map(id => id.trim())
      .filter(id => id.length > 0);
    if (normalizedIds.length === 0) {
      return;
    }
    const lookup = new Set(normalizedIds);
    this.memoryDb.write(state => {
      const table = state[USER_RATES_OUTBOX_TABLE_NAME];
      const byId = { ...table.byId };
      const nowIso = new Date().toISOString();
      for (const id of table.ids) {
        if (!lookup.has(id)) {
          continue;
        }
        const record = byId[id];
        if (!record) {
          continue;
        }
        byId[id] = update(record, nowIso);
      }
      return {
        ...state,
        [USER_RATES_OUTBOX_TABLE_NAME]: {
          byId,
          ids: [...table.ids]
        }
      };
    });
  }

  private readonly localMemoryDb = inject(WorkspaceLocalMemoryDb);
  private readonly httpMemoryDb = inject(WorkspaceHttpMemoryDb);

  protected get memoryDb(): WorkspaceMemoryDb {
    return this.isLocalRouteEnabled('/activities/rates')
      ? this.localMemoryDb
      : this.httpMemoryDb;
  }

  private isLocalRouteEnabled(route: string): boolean {
    const routeConfig = resolveRouteConfig(route);
    if (routeConfig.mode) {
      return routeConfig.mode === 'local';
    }
    if (routeConfig.http) {
      return false;
    }
    return environment.activitiesDataSource !== 'http';
  }

  queryPendingUserRatesOutbox(limit = 50): UserRateOutboxRecord[] {
    const maxItems = Math.max(1, Math.trunc(Number(limit) || 50));
    const outboxTable = this.memoryDb.read()[USER_RATES_OUTBOX_TABLE_NAME];
    return outboxTable.ids
      .map(id => outboxTable.byId[id])
      .filter((record): record is UserRateOutboxRecord => Boolean(record))
      .filter(record => record.status === 'pending')
      .sort((left, right) => left.queuedAtIso.localeCompare(right.queuedAtIso))
      .slice(0, maxItems)
      .map(record => ({
        ...record,
        payload: { ...record.payload }
      }));
  }

  queryPendingUserRateRecords(limit = Number.MAX_SAFE_INTEGER): UserRateRecord[] {
    return this.queryPendingUserRatesOutbox(limit)
      .map(record => ({ ...record.payload }));
  }

  markUserRatesOutboxSynced(outboxIds: string[]): void {
    const normalizedIds = outboxIds
      .map(id => id.trim())
      .filter(id => id.length > 0);
    if (normalizedIds.length === 0) {
      return;
    }
    const lookup = new Set(normalizedIds);
    this.memoryDb.write(state => {
      const table = state[USER_RATES_OUTBOX_TABLE_NAME];
      const byId = { ...table.byId };
      const nextIds: string[] = [];
      for (const id of table.ids) {
        if (lookup.has(id)) {
          delete byId[id];
          continue;
        }
        nextIds.push(id);
      }
      return {
        ...state,
        [USER_RATES_OUTBOX_TABLE_NAME]: {
          byId,
          ids: nextIds
        }
      };
    });
  }

  markUserRatesOutboxFailed(outboxIds: string[], message?: string): void {
    this.updatePendingOutbox(outboxIds, (record, nowIso) => ({
      ...record,
      status: 'pending',
      updatedAtIso: nowIso,
      lastTriedAtIso: nowIso,
      retryCount: record.retryCount + 1,
      lastError: message?.trim() || 'Sync failed'
    }));
  }

  requeueFailedUserRatesOutbox(outboxIds: string[]): void {
    this.updatePendingOutbox(outboxIds, (record, nowIso) => ({
      ...record,
      status: 'pending',
      updatedAtIso: nowIso,
      lastError: null
    }));
  }

  enqueueUserRateOutbox(nextRecord: UserRateRecord): void {
    this.memoryDb.write(state => {
      const outboxTable = state[USER_RATES_OUTBOX_TABLE_NAME];
      const outboxId = `upsert:${nextRecord.id}`;
      const previousOutbox = outboxTable.byId[outboxId];
      const nextOutboxRecord: UserRateOutboxRecord = {
        id: outboxId,
        rateId: nextRecord.id,
        action: 'upsert',
        payload: nextRecord,
        status: 'pending',
        retryCount: previousOutbox?.retryCount ?? 0,
        queuedAtIso: previousOutbox?.queuedAtIso ?? nextRecord.updatedAtIso,
        updatedAtIso: nextRecord.updatedAtIso,
        lastTriedAtIso: previousOutbox?.lastTriedAtIso ?? null,
        syncedAtIso: null,
        lastError: null
      };
      return {
        ...state,
        [USER_RATES_OUTBOX_TABLE_NAME]: {
          byId: {
            ...outboxTable.byId,
            [outboxId]: nextOutboxRecord
          },
          ids: previousOutbox ? outboxTable.ids : [...outboxTable.ids, outboxId]
        }
      };
    });
    void this.memoryDb.flushToIndexedDb();
  }

  applyUserRatesSyncResult(batch: readonly UserRateOutboxRecord[], result: UserRatesSyncResult): void {
    this.applyUserRatesSyncOutcome(batch, result.syncedRateIds, result.failedRateIds, result.error);
  }

  private applyUserRatesSyncOutcome(
    batch: readonly UserRateOutboxRecord[],
    syncedRateIds: string[],
    failedRateIds: string[],
    error: string | null
  ): void {
    const outboxIdByRateId = new Map<string, string>();
    for (const item of batch) {
      outboxIdByRateId.set(item.rateId, item.id);
    }
    const syncedOutboxIds = syncedRateIds
      .map(rateId => outboxIdByRateId.get(rateId) ?? null)
      .filter((id): id is string => Boolean(id));
    const failedOutboxIds = failedRateIds
      .map(rateId => outboxIdByRateId.get(rateId) ?? null)
      .filter((id): id is string => Boolean(id));

    const touched = new Set([...syncedOutboxIds, ...failedOutboxIds]);
    const unresolvedOutboxIds = batch
      .map(item => item.id)
      .filter(id => !touched.has(id));

    if (syncedOutboxIds.length > 0) {
      this.markUserRatesOutboxSynced(syncedOutboxIds);
    }

    const allFailedOutboxIds = [...failedOutboxIds, ...unresolvedOutboxIds];
    if (allFailedOutboxIds.length > 0) {
      this.markUserRatesOutboxFailed(allFailedOutboxIds, error ?? undefined);
    }
  }
}
