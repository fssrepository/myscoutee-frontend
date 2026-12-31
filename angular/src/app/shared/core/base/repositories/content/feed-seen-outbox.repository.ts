import { Injectable, inject } from '@angular/core';
import { WorkspaceHttpMemoryDb, WorkspaceLocalMemoryDb, type WorkspaceMemoryDb } from '../../../common/workspace.db';
import { APP_INDEXED_DB_KEYS } from '../../../common/product-storage';
import { BaseRouteModeService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/base-route-mode.service';

interface Queue {
  db: WorkspaceMemoryDb;
  key: string;
  pending: Set<string>;
  dirty: Set<string>;
  acknowledged: Set<string>;
  sending: boolean;
  ready: Promise<void>;
  writes: Promise<void>;
}

/** Small per-user IndexedDB entries, independent of the application snapshot. */
@Injectable({ providedIn: 'root' })
export class FeedSeenOutboxRepository extends BaseRouteModeService {
  private readonly localDb = inject(WorkspaceLocalMemoryDb);
  private readonly httpDb = inject(WorkspaceHttpMemoryDb);
  private readonly queues = new Map<string, Queue>();

  private queue(userId: string): Queue {
    const local = this.isLocalRouteEnabled('/activities/feed');
    const scopeKey = `${local ? 'local' : 'http'}:${userId}`;
    let queue = this.queues.get(scopeKey);
    if (queue) return queue;
    const db = local ? this.localDb : this.httpDb;
    const key = `${APP_INDEXED_DB_KEYS.photoFeedSeenOutboxPrefix}:${userId}`;
    queue = { db, key, pending: new Set(), dirty: new Set(), acknowledged: new Set(), sending: false, ready: Promise.resolve(), writes: Promise.resolve() };
    const created = queue;
    created.ready = db.readIndexedDbTableEntry<string[]>(key).then(ids => {
      for (const id of ids ?? []) created.pending.add(id);
    });
    this.queues.set(scopeKey, created);
    return created;
  }
  preload(userId: string): void { void this.queue(userId).ready; }
  unseen<T extends { id: string }>(userId: string, items: readonly T[]): T[] {
    const queue = this.queue(userId);
    return items.filter(item => !queue.pending.has(item.id) && !queue.acknowledged.has(item.id));
  }

  enqueue(userId: string, id: string): boolean {
    const queue = this.queue(userId);
    if (queue.pending.has(id) || queue.acknowledged.has(id)) return false;
    queue.pending.add(id);
    queue.dirty.add(id);
    return true;
  }

  // The opening page and background flush share one batch per user and route.
  // A concurrent page can load immediately without submitting the same IDs.
  async withPending<T>(userId: string, limit: number, send: (ids: string[]) => Promise<T>): Promise<T> {
    const queue = this.queue(userId);
    await queue.ready;
    if (queue.sending || !queue.pending.size) return send([]);
    const ids: string[] = [];
    for (const id of queue.pending) {
      ids.push(id);
      if (ids.length === limit) break;
    }
    queue.sending = true;
    try {
      return await send(ids);
    } finally {
      // Acknowledge may still be writing to IndexedDB when the page is already visible.
      const release = () => { queue.sending = false; };
      void queue.writes.then(release, release);
    }
  }

  persist(userId: string): Promise<void> {
    const queue = this.queue(userId);
    const operation = queue.writes.catch(() => {}).then(async () => {
      await queue.ready;
      const ids = [...queue.dirty];
      if (!ids.length) return;
      const saved = await queue.db.updateIndexedDbTableEntry<string[]>(queue.key,
        stored => [...new Set([...(stored ?? []), ...ids])]);
      for (const id of saved) queue.pending.add(id);
      for (const id of ids) queue.dirty.delete(id);
    });
    queue.writes = operation;
    return operation;
  }
  acknowledge(userId: string, ids: string[]): Promise<void> {
    const queue = this.queue(userId), acknowledged = new Set(ids);
    const operation = queue.writes.catch(() => {}).then(async () => {
      await queue.ready;
      await queue.db.updateIndexedDbTableEntry<string[]>(queue.key, stored => (stored ?? []).filter(id => !acknowledged.has(id)));
      for (const id of ids) {
        queue.pending.delete(id);
        queue.dirty.delete(id);
        queue.acknowledged.add(id);
      }
    });
    queue.writes = operation;
    return operation;
  }
}
