import {
  USER_RATES_OUTBOX_TABLE_NAME,
  type UserRateOutboxRecord,
  type UserRateRecord
} from '../../../local/source/entity/affinity/rate.entity';
import { Injectable, inject } from '@angular/core';

import { secureRandomUuid } from '@fssrepository/myscoutee-base/app/shared/core/common/secure-random';
import { type WorkspaceMemoryDb, WorkspaceHttpMemoryDb, WorkspaceLocalMemoryDb } from '../../../common/workspace.db';
import { BaseRouteModeService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/base-route-mode.service';
import type { UserRatesSyncResult } from '../../../contracts/common/activity.interface';

@Injectable({
  providedIn: 'root'
})
export class RateOutboxRepository extends BaseRouteModeService {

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
      for (const id of lookup) {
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
          ids: table.ids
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

  peekPendingRate(id: string): UserRateRecord | undefined {
    const entry = this.memoryDb.read()[USER_RATES_OUTBOX_TABLE_NAME].byId[`upsert:${id}`];
    return entry?.status === 'pending' ? entry.payload : undefined;
  }

  queryPendingUserRateRecords(limit = Number.MAX_SAFE_INTEGER): UserRateRecord[] {
    return this.queryPendingUserRatesOutbox(limit)
      .map(record => record.payload);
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
        editId: secureRandomUuid(),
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
    const current = this.memoryDb.read()[USER_RATES_OUTBOX_TABLE_NAME].byId;
    const synced = new Set(result.syncedRateIds);
    const acknowledged: string[] = [];
    const retry: string[] = [];
    for (const sent of batch) {
      const queued = current[sent.id];
      if (!queued || queued.editId !== sent.editId) continue;
      // The server can omit rejected IDs. Only an explicit acknowledgement removes a vote.
      if (synced.has(sent.rateId)) acknowledged.push(sent.id);
      else retry.push(sent.id);
    }
    if (acknowledged.length) this.markUserRatesOutboxSynced(acknowledged);
    if (retry.length) this.markUserRatesOutboxFailed(retry, result.error ?? undefined);
  }
}
