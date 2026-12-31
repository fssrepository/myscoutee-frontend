import { vi } from 'vitest';
import { CONTENT_MODERATION_TABLE_NAME } from '../../entity/content/content-moderation.entity';
import { LocalPhotoFeedMapper } from '../../mappers/content/photo-feed.mapper';
import { TestBed } from '@angular/core/testing';
import { SeedUsersRepository } from '../../../seed/repositories/accounts/users-seed.repository';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import { PHOTO_FEED_TABLE_NAME, type PhotoFeedRecord } from '../../entity/content/photo-feed.entity';
import { LocalContentModerationRepository } from './content-moderation.repository';
import { LocalPhotoFeedRepository } from './photo-feed.repository';
import { PhotoFeedConverter } from '../../../../../ui/converters/content/photo-feed.converter';

describe('Photo feed local persistence and distance paging', () => {
  let db: WorkspaceLocalMemoryDb;
  let repository: LocalPhotoFeedRepository;
  const origin = { latitude: 0, longitude: 0 };
  const record = (id: string, latitude: number, createdAtIso: string): PhotoFeedRecord => ({
    id, createdAtIso, creatorUserId: 'alice', creatorName: 'Alice', creatorAvatarUrl: '',
    imageUrls: ['first', 'second'], imageDetails: { first: { location: 'Park', caption: 'First caption' } },
    locationCoordinates: { latitude, longitude: 0 }
  });
  beforeEach(async () => {
    TestBed.configureTestingModule({}); db = TestBed.inject(WorkspaceLocalMemoryDb); await db.resetStorage();
    repository = TestBed.inject(LocalPhotoFeedRepository);
    const moderation = TestBed.inject(LocalContentModerationRepository);
    await moderation.saveSettings({ enabled: true, autoApprove: false, delayMinutes: 0, categories: ['feed'] }, moderation.snapshot().revision);
  });
  afterEach(() => TestBed.resetTestingModule());
  it('excludes blocks in both directions before paging, counting and marking photos seen', async () => {
    const [me, outgoing, incoming, visible] = TestBed.inject(SeedUsersRepository).seedDefaults().filter(u => !u.workspaceGroupId);
    db.write(state => ({ ...state, users: { ...state.users, byId: { ...state.users.byId,
      [me.id]: { ...state.users.byId[me.id], blockedUserIds: [outgoing.id] },
      [incoming.id]: { ...state.users.byId[incoming.id], blockedUserIds: [me.id] }
    } } }));
    const ids = [outgoing.id, incoming.id, visible.id];
    const moderation = TestBed.inject(LocalContentModerationRepository);
    for (const [index, id] of ids.entries()) {
      await repository.insert({ ...record(id, index * .01, '2026-09-21T10:00:00.000Z'), creatorUserId: id });
      await moderation.decide(`feed:${id}`, { adminUserId: 'admin', commandId: `approve:${id}`,
        expectedVersion: 1, status: 'accepted', message: '' });
    }
    const first = repository.page(me.id, origin, { page: 0, pageSize: 1 });
    expect(first.total).toBe(1);
    expect(first.items.map(item => item.id)).toEqual([visible.id]);
    expect(first.nextCursor).toBeNull();
    expect(repository.page(me.id, origin, { page: 0, pageSize: 1, filters: { status: 'seen' } }, new Set(ids)).total).toBe(1);
    const write = vi.spyOn(db, 'updateIndexedDbTableEntry').mockResolvedValue([]);
    await repository.markSeen(me.id, ids);
    expect(write.mock.calls[0][1]([])).toEqual([visible.id]);
  });
  it('groups by five kilometres, newest first within each bucket, and pages without duplicates', async () => {
    await repository.insert(record('near-old', .001, '2026-09-21T10:00:00.000Z'));
    await repository.insert(record('near-new', .035, '2026-09-22T10:00:00.000Z'));
    await repository.insert(record('far-newest', .055, '2026-09-23T10:00:00.000Z'));
    const moderation = TestBed.inject(LocalContentModerationRepository);
    for (const id of ['near-old', 'near-new', 'far-newest']) {
      await moderation.decide(`feed:${id}`, { adminUserId: 'admin', commandId: `approve:${id}`,
        expectedVersion: 1, status: 'accepted', message: '' });
    }
    const first = repository.page('bob', origin, { page: 0, pageSize: 2 });
    const second = repository.page('bob', origin, { page: 1, pageSize: 2, cursor: first.nextCursor });
    expect(first.items.map(p => p.id)).toEqual(['near-new', 'near-old']);
    expect(second.items.map(p => p.id)).toEqual(['far-newest']); expect(second.nextCursor).toBeNull();
    expect(first.total).toBe(3);
    expect(PhotoFeedConverter.convert(first.items[0]).groupLabel).toBe('0 km');
    expect(PhotoFeedConverter.convert(second.items[0]).groupLabel).toBe('5 km');
  });
  it('decodes only returned photos, breaks same-date ties by ID and rejects invalid cursors', async () => {
    const date = '2026-09-22T10:00:00.000Z';
    const moderation = TestBed.inject(LocalContentModerationRepository);
    for (const id of ['b', 'a', 'c']) {
      await repository.insert(record(id, 0, date));
      await moderation.decide('feed:' + id, { adminUserId: 'admin', commandId: 'approve:' + id,
        expectedVersion: 1, status: 'accepted', message: '' });
    }
    const map = vi.spyOn(LocalPhotoFeedMapper, 'toDto');
    const page = (cursor: string, pageSize = 1) => repository.page('bob', origin, { page: 0, pageSize, cursor });
    expect(page('0|' + date + '|a').items.map(post => post.id)).toEqual(['b']);
    expect(map).toHaveBeenCalledTimes(1);
    expect(page('0|' + date + '|c').items).toEqual([]);
    expect(page('', 0).items).toHaveLength(3);
    for (const value of ['x|date|a', '-1|date|a', '0|date|a', '0|' + date, '0|' + date + '|a|']) {
      expect(() => page(value)).toThrow('Invalid feed cursor.');
    }
    expect(() => repository.page('bob', origin, { page: 0, pageSize: 1, filters: { status: 'unknown' as never } }))
      .toThrow('Invalid feed status.');
    map.mockRestore();
  });

  it('rejects a deletion if the post has lost its moderation item', async () => {
    await repository.insert(record('post', 0, '2026-09-22T10:00:00Z'));
    const table = db.read()[CONTENT_MODERATION_TABLE_NAME];
    vi.spyOn(db, 'write').mockImplementationOnce(update => {
      update({ ...db.read(), [CONTENT_MODERATION_TABLE_NAME]: { ...table, items: {} } });
    });
    await expect(repository.remove('alice', 'post')).rejects.toThrow('feed.removeFailed');
    expect(repository.find('post').deleted).toBe(false);
  });

  it('preserves all URLs and metadata in the canonical table; repeated save does not add another row', async () => {
    const post = record('persisted', 0, '2026-09-22T10:00:00.000Z');
    await repository.insert(post); await repository.insert({ ...post, creatorName: 'Duplicate' });
    const table = db.read()[PHOTO_FEED_TABLE_NAME];
    expect(table.ids).toEqual(['persisted']); expect(table.byId['persisted']).toEqual({ ...post, moderationStatus: 'under-review', deleted: false });
    const dto = repository.page('alice', origin, { page: 0, pageSize: 10, filters: { status: 'under-review' } }).items[0];
    const card = PhotoFeedConverter.convert(dto);
    expect(card.imageUrls).toEqual(['first', 'second']); expect(card.title).toBe('First caption');
    expect(card.eagerDetail?.imageDetails['first'].location).toBe('Park');
  });
});
