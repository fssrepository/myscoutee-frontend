import { SeedUserBuilder } from '../../../seed/builders/accounts/user-seed.builder';
import { TestBed } from '@angular/core/testing';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import { LocalContentModerationRepository } from './content-moderation.repository';
import { CONTENT_MODERATION_TABLE_NAME, emptyContentModeration } from '../../entity/content/content-moderation.entity';
import { LocalPhotoFeedRepository } from './photo-feed.repository';

describe('Content moderation canonical writes', () => {
  let repository: LocalContentModerationRepository, feed: LocalPhotoFeedRepository;
  beforeEach(async () => {
    TestBed.configureTestingModule({}); await TestBed.inject(WorkspaceLocalMemoryDb).resetStorage();
    const fixtures = SeedUserBuilder.buildExpandedDemoUsers(2).map((u, index) => ({ ...u, id: index ? 'bob' : 'alice' }));
    TestBed.inject(WorkspaceLocalMemoryDb).write(state => ({ ...state, users: { ...state.users,
      ids: fixtures.map(u => u.id), byId: Object.fromEntries(fixtures.map(u => [u.id, u])) } }));
    repository = TestBed.inject(LocalContentModerationRepository); feed = TestBed.inject(LocalPhotoFeedRepository);
    await repository.saveSettings({ enabled: true, autoApprove: false, delayMinutes: 0, categories: ['asset', 'event', 'feed'] }, repository.snapshot().revision);
  });
  afterEach(() => TestBed.resetTestingModule());
  async function post() {
    return feed.insert({ id: 'post', creatorUserId: 'alice', creatorName: 'Alice', creatorAvatarUrl: '', createdAtIso: new Date().toISOString(),
      imageUrls: ['photo'], imageDetails: {}, locationCoordinates: { latitude: 0, longitude: 0 } });
  }
  it('defaults to disabled moderation without holding back publication or running auto approval', async () => {
    const defaults = emptyContentModeration().settings;
    expect(defaults.enabled).toBe(false);
    expect(defaults.autoApprove).toBe(false);
    await repository.saveSettings(defaults, repository.snapshot().revision);
    await post();
    expect(repository.snapshot().pendingCount).toBe(0);
    expect(feed.page('bob', { latitude: 0, longitude: 0 }, { page: 0, pageSize: 10 }).total).toBe(1);
    expect(await repository.approveDue()).toBe(0);
  });
  it('releases pending, rejected and blocked photos through the Job when disabled and preserves counts on repeat and re-enable', async () => {
    for (const id of ['pending', 'rejected', 'blocked']) {
      await feed.insert({ id, creatorUserId: 'alice', creatorName: 'Alice', creatorAvatarUrl: '', createdAtIso: new Date().toISOString(),
        imageUrls: ['photo'], imageDetails: {}, locationCoordinates: { latitude: 0, longitude: 0 } });
    }
    await repository.decide('feed:rejected', { adminUserId: 'admin', commandId: 'reject', expectedVersion: 1, status: 'rejected', message: '' });
    await repository.decide('feed:blocked', { adminUserId: 'admin', commandId: 'accept', expectedVersion: 1, status: 'accepted', message: '' });
    await repository.decide('feed:blocked', { adminUserId: 'admin', commandId: 'block', expectedVersion: 2, status: 'blocked', message: '' });
    const settings = { enabled: false, autoApprove: false, delayMinutes: 43200, categories: ['asset'] as const };
    await repository.saveSettings({ ...settings, categories: [...settings.categories] }, repository.snapshot().revision);
    expect(repository.snapshot().pendingCount).toBe(1);
    expect(await repository.approveDue()).toBe(3);
    expect(repository.snapshot().pendingCount).toBe(0);
    expect(repository.snapshot().counts['feed']).toEqual({ 'under-review': 0, accepted: 3, rejected: 0, blocked: 0 });
    expect(feed.page('bob', { latitude: 0, longitude: 0 }, { page: 0, pageSize: 10 }).total).toBe(3);
    const released = repository.item('feed:blocked')!;
    await expect(repository.decide(released.id, { adminUserId: 'admin', commandId: 'blocked-while-off', expectedVersion: released.version,
      status: 'blocked', message: '' })).rejects.toThrow();
    await repository.saveSettings({ ...settings, categories: [...settings.categories] }, repository.snapshot().revision);
    expect(await repository.approveDue()).toBe(0);
    expect(repository.item(released.id)?.version).toBe(released.version);
    await repository.saveSettings({ ...settings, enabled: true, categories: [...settings.categories] }, repository.snapshot().revision);
    expect(repository.snapshot().pendingCount).toBe(0);
    expect(feed.page('bob', { latitude: 0, longitude: 0 }, { page: 0, pageSize: 10 }).total).toBe(3);
  });
  it('hides pending photos and approves them through the delayed periodic Job', async () => {
    await repository.saveSettings({ enabled: true, autoApprove: true, delayMinutes: 1, categories: ['feed'] }, repository.snapshot().revision);
    await post(); expect(repository.snapshot().pendingCount).toBe(1);
    expect(feed.page('bob', { latitude: 0, longitude: 0 }, { page: 0, pageSize: 10 }).total).toBe(0);
    expect(feed.page('alice', { latitude: 0, longitude: 0 }, { page: 0, pageSize: 10, filters: { status: 'under-review' } }).total).toBe(1);
    expect(await repository.approveDue(Date.now() + 60001)).toBe(1);
    expect(repository.snapshot().pendingCount).toBe(0);
    expect(feed.page('bob', { latitude: 0, longitude: 0 }, { page: 0, pageSize: 10 }).total).toBe(1);
    expect(await repository.approveDue()).toBe(0);
  });
  it('honours delay and leaves counts unchanged on reads', async () => {
    await post(); const snapshot = repository.snapshot();
    await repository.saveSettings({ enabled: true, autoApprove: true, delayMinutes: 5, categories: ['feed'] }, snapshot.revision);
    expect(await repository.approveDue()).toBe(0);
    expect(await repository.approveDue(Date.now() + 300001)).toBe(1);
    expect(repository.snapshot().counts['feed']['accepted']).toBe(1);
    expect(repository.page('feed', 'accepted', { page: 0, pageSize: 10 }).total).toBe(1);
    expect(repository.snapshot().counts['feed']['accepted']).toBe(1);
  });
  it('moves one count, rejects stale admins and treats retries as idempotent', async () => {
    await post(); const request = { adminUserId: 'admin', commandId: 'reject', expectedVersion: 1, status: 'rejected' as const, message: '' };
    await repository.decide('feed:post', request); await repository.decide('feed:post', request);
    expect(repository.snapshot().counts['feed']).toEqual({ 'under-review': 0, rejected: 1 });
    await expect(repository.decide('feed:post', { ...request, commandId: 'other-admin', status: 'blocked' })).rejects.toThrow();
    expect(repository.snapshot().pendingCount).toBe(0);
  });
  it('retains an undelivered support message across a decision retry until acknowledgement', async () => {
    await post();
    const admin = { id: 'admin', name: 'Admin', initials: 'AD', email: 'admin@example.invalid' };
    const request = { adminUserId: admin.id, commandId: 'support-reject', expectedVersion: 1,
      status: 'rejected' as const, message: 'Please review this photo.' };
    await repository.decide('feed:post', request, admin);
    await repository.decide('feed:post', request, admin);
    expect(repository.state().pendingMessages).toHaveLength(1);
    expect(repository.state().pendingMessages[0].ownerUserId).toBe('alice');
    expect(repository.snapshot()).not.toHaveProperty('pendingMessages');
    expect(repository.snapshot().counts['feed']['rejected']).toBe(1);
    await repository.acknowledgeMessage(request.commandId);
    expect(repository.state().pendingMessages).toEqual([]);
    expect(repository.snapshot().counts['feed']['rejected']).toBe(1);
  });
  it('does not drop uppercase IDs when following a cursor and reuses unaffected rows', async () => {
    const row = await post();
    await feed.insert({ ...row, id: 'A' });
    await feed.insert({ ...row, id: 'a' });
    const first = repository.page('feed', 'under-review', { page: 0, pageSize: 1 });
    const rest = repository.page('feed', 'under-review', { page: 1, pageSize: 2, cursor: first.nextCursor });
    expect([...first.items, ...rest.items].map(item => item.id)).toEqual(['feed:A', 'feed:a', 'feed:post']);
    const untouched = feed.find('post');
    await repository.decide('feed:A', { adminUserId: 'admin', commandId: 'approve', status: 'accepted', expectedVersion: 1, message: '' });
    expect(feed.find('post')).toBe(untouched);
    expect(repository.page('all', 'under-review', { page: 0, pageSize: 20 }).items.map(item => item.id))
      .toEqual(['feed:a', 'feed:post']);
    expect(feed.counters('alice').counts).toMatchObject({ accepted: 1, 'under-review': 2 });
  });

  it('leaves content rows alone on settings and message-only writes', async () => {
    await post();
    const before = feed.find('post');
    await repository.saveSettings(repository.snapshot().settings, repository.snapshot().revision);
    expect(feed.find('post')).toBe(before);
    await repository.acknowledgeMessage('other');
    expect(feed.find('post')).toBe(before);
  });

  it('keeps duplicate event projections in sync while excluding draft and generated records', async () => {
    const db = TestBed.inject(WorkspaceLocalMemoryDb);
    const event = { id: 'party', title: 'Party', status: 'A', creatorUserId: 'alice' };
    const byId = {
      host: event, guest: { ...event, status: 'P' }, draft: { ...event, status: 'DR' },
      sub: { ...event, parentEventId: 'p' }, slot: { ...event, generated: true },
      trashed: { id: 'trashed', status: 'T' }, untouched: { id: 'other', userId: 'bob' }
    };
    db.write(state => ({ ...state, events: { byId, ids: Object.keys(byId) } as unknown as typeof state.events }));
    const rows = () => db.read().events.byId;
    expect(rows()['host']).toMatchObject({ status: 'B', moderationPreviousStatus: 'A' });
    expect(rows()['guest']).toMatchObject({ status: 'B', moderationPreviousStatus: 'P' });
    expect(repository.item('event:trashed')).toBeUndefined();
    const untouched = rows()['untouched'];
    await repository.decide('event:party', { adminUserId: 'admin', commandId: 'publish', status: 'accepted', expectedVersion: 1, message: '' });
    expect(rows()['host'].status).toBe('A');
    expect(rows()['guest'].status).toBe('P');
    expect(rows()['untouched']).toBe(untouched);
    expect(rows()['draft']).toBe(byId.draft);
    expect(rows()['sub']).toBe(byId.sub);
    expect(rows()['slot']).toBe(byId.slot);
    expect(repository.state()).not.toHaveProperty('decisions');
    expect(repository.snapshot().pendingCount).toBe(1);
  });

  it('moves group counters and versions only for a newer scope revision', async () => {
    const db = TestBed.inject(WorkspaceLocalMemoryDb);
    const byId = { g: { id: 'g', name: 'Group' }, h: { id: 'h', name: 'H', version: 3, moderationQueueRevision: 10 } };
    db.write(state => ({ ...state, communityGroups: { byId, ids: ['g', 'h'] } as unknown as typeof state.communityGroups }));
    expect(db.read().communityGroups.byId['g'].version).toBe(1);
    const settings = repository.snapshot().settings;
    await repository.saveSettings(settings, 0, 'g');
    await repository.saveSettings(settings, 0, 'h');
    await repository.saveSettings(settings, 0, 'missing');
    const groups = db.read().communityGroups.byId;
    expect(groups['g']).toMatchObject({ version: 2, moderationQueueRevision: 1, moderationPending: 0 });
    expect(groups['h']).toMatchObject({ version: 4, moderationQueueRevision: 10 });
    await expect(repository.saveSettings(settings, 0, 'g')).rejects.toThrow('moderation.changed');
    await repository.decide('group:g', { adminUserId: 'admin', commandId: 'publish', status: 'accepted', expectedVersion: 1, message: '' });
    expect(db.read().communityGroups.byId['g']).toMatchObject({ moderationStatus: 'accepted', version: 3 });
  });

  it('rejects invalid moderation actions, absent items and messages without a moderator', async () => {
    await repository.whenReady();
    const command = { commandId: 'test', adminUserId: 'admin', status: 'blocked' as const, expectedVersion: 1, message: '' };
    await expect(repository.decide('feed:unknown', command)).rejects.toThrow('moderation.changed');
    await post();
    await expect(repository.decide('feed:post', command)).rejects.toThrow('moderation.failed');
    await expect(repository.decide('feed:post', { ...command, status: 'rejected', message: 'Hello' })).rejects.toThrow('moderation.failed');
    await feed.remove('alice', 'post');
    await expect(repository.decide('feed:post', command)).rejects.toThrow('moderation.changed');
    expect(repository.page('all', 'under-review', { page: 0, pageSize: 0 }).items).toEqual([]);
  });

  it('approves at most 100 due items, updates both owners and keeps newer submissions pending', async () => {
    const db = TestBed.inject(WorkspaceLocalMemoryDb);
    const first = await post();
    const ids = Array.from({ length: 101 }, (_, i) => String(i));
    const byId = Object.fromEntries(ids.map((id, i) => [id, { ...first, id, creatorUserId: i % 2 ? 'alice' : 'bob' }]));
    db.write(state => ({ ...state, photoFeedPosts: { byId: { ...byId, post: first }, ids: [...ids, first.id] } }));
    expect(repository.snapshot().pendingCount).toBe(102);
    await repository.saveSettings({ enabled: true, autoApprove: true, delayMinutes: 1, categories: ['feed'] }, repository.snapshot().revision);
    expect(await repository.approveDue()).toBe(0);
    expect(await repository.approveDue(Date.now() + 120000)).toBe(100);
    expect(repository.state()).not.toHaveProperty('decisions');
    expect(repository.snapshot().pendingCount).toBe(2);
    expect(await repository.approveDue(Date.now() + 120000)).toBe(2);
    expect(feed.counters('alice').counts.accepted).toBe(51);
    expect(feed.counters('bob').counts.accepted).toBe(51);
  });

  it('keeps retired event states and accepts legacy assets before any review', async () => {
    const db = TestBed.inject(WorkspaceLocalMemoryDb);
    db.write(state => ({ ...state, events: { ids: ['one', 'two'], byId: {
      one: { id: 'one', status: 'A' }, two: { id: 'two', status: 'A' }
    } } as unknown as typeof state.events }));
    db.write(state => ({ ...state, events: { ...state.events, byId: {
      one: { ...state.events.byId['one'], status: 'T' },
      two: { ...state.events.byId['two'], status: 'D' }
    } } }));
    const accept = { adminUserId: 'admin', commandId: 'accept', status: 'accepted' as const, expectedVersion: 1, message: '' };
    await repository.decide('event:one', accept);
    expect(db.read().events.byId['one'].status).toBe('T');
    db.write(state => ({ ...state, events: { byId: {}, ids: [] } }));
    await repository.decide('event:two', accept);
    expect(db.read().events.ids).toEqual([]);
    await repository.saveSettings(emptyContentModeration().settings, repository.snapshot().revision);
    db.write(state => ({ ...state, assets: { ...state.assets, ids: ['legacy'], byId: {
      legacy: { ownerUserId: 'alice', name: 'Ball' }
    } } as unknown as typeof state.assets }));
    expect(repository.item('asset:legacy')).toMatchObject({ title: 'Ball', status: 'accepted' });
  });

  it('repairs a missing owner counter without counting a different owner or deleting their rows', async () => {
    const db = TestBed.inject(WorkspaceLocalMemoryDb);
    const original = await post();
    await feed.insert({ ...original, id: 'other', creatorUserId: 'bob' });
    db.write(state => ({ ...state, users: { ...state.users, byId: {
      ...state.users.byId, alice: { ...state.users.byId['alice'], feedCounters: undefined }
    } } }));
    await repository.decide('feed:post', { commandId: 'accept', adminUserId: 'admin', status: 'accepted', expectedVersion: 1, message: '' });
    expect(feed.counters('alice').counts.accepted).toBe(1);
    expect(feed.counters('bob').counts['under-review']).toBe(1);
  });

  it('handles legacy snapshots with no message queue or category counters', async () => {
    const db = TestBed.inject(WorkspaceLocalMemoryDb);
    await post();
    const settings = { ...repository.snapshot().settings, autoApprove: true, categories: [] };
    await repository.saveSettings(settings, repository.snapshot().revision);
    expect(await repository.approveDue()).toBe(0);
    const dropQueue = () => db.write(state => {
      const legacy = { ...state[CONTENT_MODERATION_TABLE_NAME] };
      Reflect.deleteProperty(legacy, 'pendingMessages');
      return { ...state, [CONTENT_MODERATION_TABLE_NAME]: { ...legacy, counts: {} } };
    });
    dropQueue();
    await repository.acknowledgeMessage('legacy');
    dropQueue();
    await repository.decide('feed:post', { commandId: 'legacy', adminUserId: 'admin', status: 'rejected', expectedVersion: 1, message: 'New' },
      { id: 'admin', name: 'Admin', initials: 'A', email: '' });
    expect(repository.state().pendingMessages).toHaveLength(1);
    expect(repository.snapshot().counts['feed']).toEqual({ 'under-review': 0, rejected: 1 });
  });

  it('combines category and state filters while bucket moves preserve category totals', async () => {
    await post();
    const feedItem = repository.item('feed:post');
    TestBed.inject(WorkspaceLocalMemoryDb).write(state => ({ ...state, [CONTENT_MODERATION_TABLE_NAME]: {
      ...repository.state(), items: { ...repository.state().items,
        'event:party': { ...feedItem, id: 'event:party', sourceId: 'party', category: 'event' },
        'asset:car': { ...feedItem, id: 'asset:car', sourceId: 'car', category: 'asset' } },
      counts: { feed: { 'under-review': 1 }, event: { 'under-review': 1 }, asset: { 'under-review': 1 } }
    } }));
    const first = repository.page('all', 'under-review', { page: 0, pageSize: 1 });
    expect(first.total).toBe(3); expect(first.items).toHaveLength(1);
    const next = repository.page('all', 'under-review', { page: 0, pageSize: 10, cursor: first.nextCursor });
    expect(next.items).toHaveLength(2);
    for (const [index, status] of (['accepted', 'blocked', 'under-review'] as const).entries()) {
      await repository.decide('feed:post', { adminUserId: 'admin', expectedVersion: index + 1, commandId: `move-${index}`, status, message: '' });
      expect(repository.page('feed', status, { page: 0, pageSize: 10 }).total).toBe(1);
      expect(repository.page('event', 'under-review', { page: 0, pageSize: 10 }).total).toBe(1);
      expect(repository.page('all', 'under-review', { page: 0, pageSize: 10 }).total).toBe(status === 'under-review' ? 3 : 2);
    }
  });

  it('publishes immediately at zero minutes without waiting for the Job', async () => {
    await repository.saveSettings({ enabled: true, autoApprove: true, delayMinutes: 0, categories: ['feed'] }, repository.snapshot().revision);
    await post();
    expect(repository.item('feed:post')?.status).toBe('accepted');
    expect(repository.item('feed:post')?.publiclyVisibleOnce).toBe(true);
    expect(repository.snapshot().pendingCount).toBe(0);
    expect(feed.page('bob', { latitude: 0, longitude: 0 }, { page: 0, pageSize: 10 }).total).toBe(1);
    expect(await repository.approveDue()).toBe(0);
  });

});
