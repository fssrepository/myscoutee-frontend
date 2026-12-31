import { EVENTS_TABLE_NAME } from '../../../source/entity/events/event.entity';
import type { ActivityEventRecordCollection } from '../../../source/entity/events/event.entity';
import { Injectable, inject } from '@angular/core';

import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import type { ActivityEventRecord } from '../../../../contracts/common/activity.interface';
import { SeedEventsBuilder } from '../../builders';

@Injectable({
  providedIn: 'root'
})
export class SeedEventsRepository {
  private readonly memoryDb = inject(WorkspaceLocalMemoryDb);
  private initialized = false;

  seedDefaults(): boolean {
    const state = this.memoryDb.read();
    const currentTable = state[EVENTS_TABLE_NAME];

    if (this.initialized && currentTable.ids.length > 0) {
      return false;
    }

    const seededRecords = this.buildSeededRecords();
    if (currentTable.ids.length === 0) {
      this.memoryDb.write(currentState => ({
        ...currentState,
        [EVENTS_TABLE_NAME]: seededRecords
      }));
      this.initialized = true;
      return true;
    }

    const migration = this.mergeSeededRecords(currentTable, seededRecords);
    if (migration.changed) {
      this.memoryDb.write(currentState => ({
        ...currentState,
        [EVENTS_TABLE_NAME]: migration.table
      }));
    }
    this.initialized = true;
    return migration.changed;
  }

  queryItemsByUser(userId: string): ActivityEventRecord[] {
    const owner = `${userId ?? ''}`.trim();
    return this.queryItemsByUsers([owner]).get(owner) ?? [];
  }

  queryItemsByUsers(userIds: readonly string[]): Map<string, ActivityEventRecord[]> {
    const result = new Map<string, ActivityEventRecord[]>();
    for (const id of userIds) {
      const owner = `${id ?? ''}`.trim();
      if (owner) result.set(owner, []);
    }
    if (result.size) {
      const table = this.memoryDb.read()[EVENTS_TABLE_NAME];
      for (const key of table.ids) {
        const record = table.byId[key];
        if (record) result.get(record.userId)?.push(SeedEventsBuilder.cloneRecord(record));
      }
    }
    return result;
  }

  private buildSeededRecords(): ActivityEventRecordCollection {
    return SeedEventsBuilder.buildRecordCollection({
      invitationsByUser: SeedEventsBuilder.buildSeedInvitationItemsByUser(),
      eventsByUser: SeedEventsBuilder.buildSeedEventItemsByUser(),
      hostingByUser: SeedEventsBuilder.buildSeedHostingItemsByUser(),
      statusById: SeedEventsBuilder.buildSeedStatusById()
    });
  }

  private mergeSeededRecords(
    current: ActivityEventRecordCollection,
    seeded: ActivityEventRecordCollection
  ): { table: ActivityEventRecordCollection; changed: boolean } {
    const existingIds = new Set(current.ids);
    let next: ActivityEventRecordCollection | undefined;
    for (const key of seeded.ids) {
      const record = seeded.byId[key];
      if (!record) continue;
      const previous = current.byId[key];
      const normalized = SeedEventsBuilder.cloneRecord(record);
      const exists = existingIds.has(key);
      if (exists && previous && this.sameRecord(previous, normalized)) continue;
      next ??= { byId: { ...current.byId }, ids: [...current.ids] };
      next.byId[key] = normalized;
      if (!exists) {
        next.ids.push(key);
        existingIds.add(key);
      }
    }
    return { table: next ?? current, changed: !!next };
  }

  private sameRecord(left: ActivityEventRecord, right: ActivityEventRecord): boolean {
    // The moderation write hook owns this decision, not the event fixture.
    const stored = SeedEventsBuilder.cloneRecord(left);
    delete stored.moderationStatus;
    return JSON.stringify(stored) === JSON.stringify(right);
  }
}
