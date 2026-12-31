import { Injectable, inject } from '@angular/core';
import { partitionPoint } from '../../../common/record-collection';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import { PHOTO_FEED_TABLE_NAME, type PhotoFeedRecord } from '../../entity/content/photo-feed.entity';
import { USERS_TABLE_NAME, personalBlockBetween } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/accounts/user.entity';
import { LocalPhotoFeedMapper } from '../../mappers/content/photo-feed.mapper';
import type { PhotoFeedPost, PhotoFeedFilters } from '../../../../contracts/content/photo-feed.interface';
import { MODERATION_STATUSES } from '../../../../contracts/content/content-moderation.interface';
import type { ListQuery, PageResult } from '@fssrepository/myscoutee-components';
import type { PhotoFeedCounters } from '../../../../contracts/content/photo-feed.interface';
import { CONTENT_MODERATION_TABLE_NAME } from '../../entity/content/content-moderation.entity';
import { changeModerationItem } from '../../builders/content/content-moderation.builder';
import { APP_INDEXED_DB_KEYS } from '../../../../common/product-storage';

@Injectable({ providedIn: 'root' })
export class LocalPhotoFeedRepository {
  private readonly db = inject(WorkspaceLocalMemoryDb);
  async whenReady(): Promise<void> { await this.db.whenReady(); }
  user(id: string) { return this.db.read()[USERS_TABLE_NAME].byId[id]; }
  find(id: string) { return this.db.read()[PHOTO_FEED_TABLE_NAME].byId[id]; }
  counters(userId: string): PhotoFeedCounters { return this.user(userId)?.feedCounters ?? { revision: 0, counts: {} }; }
  async seenIds(userId: string): Promise<string[]> {
    return await this.db.readIndexedDbTableEntry<string[]>(`${APP_INDEXED_DB_KEYS.photoFeedViewsPrefix}:${userId}`) ?? [];
  }
  private visibleTo(viewerId: string, row: PhotoFeedRecord): boolean {
    const viewer = this.user(viewerId);
    const creator = this.user(row.creatorUserId);
    return !row.deleted && (creator?.workspaceGroupId ?? null) === (viewer?.workspaceGroupId ?? null)
      && !(viewer && creator && personalBlockBetween(viewer, creator));
  }
  async markSeen(userId: string, ids: string[]): Promise<string[]> {
    const allowed = ids.filter(id => {
      const row = this.find(id);
      return row && row.creatorUserId !== userId && row.moderationStatus === 'accepted' && this.visibleTo(userId, row);
    });
    await this.db.updateIndexedDbTableEntry<string[]>(`${APP_INDEXED_DB_KEYS.photoFeedViewsPrefix}:${userId}`,
      previous => [...new Set([...(previous ?? []), ...allowed])]);
    return [...new Set(ids)];
  }
  async remove(userId: string, id: string): Promise<PhotoFeedCounters> {
    this.db.write(state => {
      const row = state[PHOTO_FEED_TABLE_NAME].byId[id];
      if (!row || row.creatorUserId !== userId) throw new Error('feed.removeFailed');
      if (row.deleted) return state;
      const table = state[CONTENT_MODERATION_TABLE_NAME], item = table.items[`feed:${id}`];
      if (!item) throw new Error('feed.removeFailed');
      return { ...state, [CONTENT_MODERATION_TABLE_NAME]: changeModerationItem(table, {
        ...item, deleted: true, version: item.version + 1, commandId: `remove:${item.id}`
      }) };
    });
    await this.db.flushToIndexedDb();
    return this.counters(userId);
  }
  async insert(record: PhotoFeedRecord): Promise<PhotoFeedRecord> {
    let saved = record;
    this.db.write(state => {
      const table = state[PHOTO_FEED_TABLE_NAME];
      if (table.byId[record.id]) { saved = table.byId[record.id]; return state; }
      return { ...state, [PHOTO_FEED_TABLE_NAME]: { byId: { ...table.byId, [record.id]: record }, ids: [...table.ids, record.id] } };
    });
    await this.db.flushToIndexedDb();
    return this.find(saved.id);
  }
  page(viewer: string, origin: { latitude: number; longitude: number }, query: ListQuery<PhotoFeedFilters>, seen = new Set<string>()): PageResult<PhotoFeedPost, PhotoFeedCounters> {
    const table = this.db.read()[PHOTO_FEED_TABLE_NAME];
    const status = query.filters?.status ?? 'public';
    if (status !== 'public' && status !== 'seen' && !MODERATION_STATUSES.includes(status)) throw new Error('Invalid feed status.');
    const discovery = status === 'public' || status === 'seen';
    const items = table.ids.map(id => table.byId[id]).filter(record =>
      record.moderationStatus === (discovery ? 'accepted' : status)
      && (discovery ? record.creatorUserId !== viewer && seen.has(record.id) === (status === 'seen') : record.creatorUserId === viewer)
      && this.visibleTo(viewer, record))
      .map(record => {
        const distanceKm = LocalPhotoFeedMapper.distanceKm(record, origin);
        return { record, distanceKm, bucket: Math.floor(distanceKm / 5) };
      });
    const compare = (item: typeof items[number], bucket: number, date: string, id: string) =>
      item.bucket - bucket || date.localeCompare(item.record.createdAtIso) || item.record.id.localeCompare(id);
    items.sort((a, b) => compare(a, b.bucket, b.record.createdAtIso, b.record.id));
    let start = 0;
    if (query.cursor) {
      const [bucketValue, date, id, extra] = query.cursor.split('|');
      const bucket = Number(bucketValue);
      if (!Number.isInteger(bucket) || bucket < 0 || !Number.isFinite(Date.parse(date)) || !id || extra !== undefined) {
        throw new Error('Invalid feed cursor.');
      }
      start = partitionPoint(items, item => compare(item, bucket, date, id) <= 0);
    }
    const size = Math.max(1, Math.min(50, Math.trunc(query.pageSize) || 10));
    const page = items.slice(start, start + size);
    const last = page[page.length - 1];
    const counters = this.counters(viewer);
    return {
      items: page.map(({ record, distanceKm }) => LocalPhotoFeedMapper.toDto(record, origin, distanceKm)),
      context: counters,
      total: discovery ? items.length : counters.counts[status] ?? 0,
      nextCursor: start + size < items.length ? `${last.bucket}|${last.record.createdAtIso}|${last.record.id}` : null
    };
  }
}
