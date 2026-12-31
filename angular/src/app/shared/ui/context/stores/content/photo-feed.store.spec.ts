import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ImageGalleryStore } from '@fssrepository/myscoutee-components';
import { SessionService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/session.service';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import { PhotoFeedService } from '../../../../core/base/services/content/photo-feed.service';
import { FeedSeenOutboxRepository } from '../../../../core/base/repositories/content/feed-seen-outbox.repository';
import { WorkspaceHttpMemoryDb, WorkspaceLocalMemoryDb } from '../../../../core/common/workspace.db';
import type { PhotoFeedPost } from '../../../../core/contracts/content/photo-feed.interface';
import { WorkspaceUserProfileStore } from '../profile/workspace-user-profile.store';
import { PhotoFeedStore } from './photo-feed.store';

function setup(user = 'alice', initial?: string[]) {
  vi.useFakeTimers();
  const activeUserId = signal(user);
  const gallery = { open: vi.fn().mockReturnValue({ token: 1 }), close: vi.fn() };
  const service = { page: vi.fn(), create: vi.fn(), remove: vi.fn(), seen: vi.fn().mockResolvedValue([]) };
  function db() {
    const rows = new Map<string, string[]>();
    return {
      readIndexedDbTableEntry: vi.fn(async (key: string) => rows.get(key) ?? initial),
      updateIndexedDbTableEntry: vi.fn(async (key: string, update: (ids?: string[]) => string[]) => {
        const ids = update(rows.get(key) ?? initial);
        rows.set(key, ids);
        return ids;
      })
    };
  }
  const local = db();
  const http = db();
  TestBed.configureTestingModule({
    providers: [
      { provide: SessionService, useValue: {} },
      { provide: WorkspaceUserProfileStore, useValue: { activeUserId } },
      { provide: ImageGalleryStore, useValue: gallery },
      { provide: PhotoFeedService, useValue: service },
      { provide: WorkspaceLocalMemoryDb, useValue: local },
      { provide: WorkspaceHttpMemoryDb, useValue: http },
      { provide: I18nService, useValue: { translate: (key: string) => key } }
    ]
  });
  const outbox = TestBed.inject(FeedSeenOutboxRepository);
  const route = vi.spyOn(outbox as any, 'isLocalRouteEnabled').mockReturnValue(true);
  const store = TestBed.inject(PhotoFeedStore);
  store.open();
  TestBed.tick();
  return { store, service, local, http, gallery, activeUserId, outbox, route };
}
afterEach(() => {
  TestBed.resetTestingModule();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const post: PhotoFeedPost = {
  id: 'photo',
  creatorUserId: 'bob',
  creatorName: 'Bob',
  creatorAvatarUrl: '',
  createdAtIso: '2026-07-10',
  imageUrls: ['photo.jpg'],
  imageDetails: {},
  distanceKm: 3,
  moderationStatus: 'accepted'
};
const query = { page: 0, pageSize: 10, filters: { status: 'public' as const } };

describe('Photo feed receipts and paging', () => {
  it('sends pending IDs with the first page, skips locally seen pages and retains the next cursor', async () => {
    const { store, service, outbox } = setup('alice', ['queued']);
    const visible = { ...post, id: 'new' };
    service.page
      .mockImplementationOnce(async () => {
        store.seen(post);
        return { items: [post, { ...post, id: 'queued' }], nextCursor: 'second' };
      })
      .mockResolvedValueOnce({
        items: [visible],
        nextCursor: 'third',
        context: { revision: 3, counts: { accepted: 4 } }
      });
    const signal = new AbortController().signal;
    expect(await store.page(query, signal)).toMatchObject({ items: [visible], nextCursor: 'third' });
    expect(service.page.mock.calls).toEqual([
      ['alice', query, signal, ['queued']],
      ['alice', { ...query, page: 1, cursor: 'second' }, signal, []]
    ]);
    await outbox.persist('alice');
    expect(await outbox.withPending('alice', 5000, async ids => ids)).toEqual([post.id]);
    expect(store.count()).toBe(4);
  });

  it('does not silently end a filtered list or loop forever on repeated cursors', async () => {
    const { store, service } = setup();
    store.seen(post);
    service.page.mockResolvedValue({ items: [post], nextCursor: 'same' });
    await expect(store.page({ ...query, cursor: 'same' })).rejects.toThrow('Feed cursor did not advance.');
    expect(service.page).toHaveBeenCalledOnce();
    service.page.mockResolvedValue({ items: [post] });
    expect((await store.page({ ...query, cursor: 'last' })).items).toEqual([]);
    expect((await store.page({ ...query, filters: { status: 'seen' } })).items).toEqual([post]);
  });

  it('never sends another profile a page or a deletion from the previous feed', async () => {
    const { store, service, activeUserId } = setup();
    service.page.mockImplementationOnce(async () => {
      activeUserId.set('bob');
      return { items: [post] };
    });
    await expect(store.page(query)).rejects.toMatchObject({ name: 'AbortError' });
    expect(store.count()).toBe(0);
    TestBed.tick();
    expect(store.userId()).toBeNull();
    await expect(store.remove(post.id)).rejects.toThrow('feed.removeFailed');
    await expect(store.page(query)).rejects.toMatchObject({ name: 'AbortError' });
    expect(service.page).toHaveBeenCalledOnce();
  });

  it('does not submit the opening batch a second time during a slow page', async () => {
    const { store, service } = setup('alice', ['pending']);
    let finish!: () => void;
    service.page.mockImplementationOnce(
      () =>
        new Promise(resolve => {
          finish = () => resolve({ items: [] });
        })
    );
    const opening = store.page(query);
    await vi.advanceTimersByTimeAsync(5100);
    expect(service.seen).not.toHaveBeenCalled();
    finish();
    await opening;
  });

  it('coalesces idle writes and acknowledges only accepted IDs in batches of 50', async () => {
    const { store, service, outbox, local } = setup();
    const idle = vi.fn();
    vi.stubGlobal('requestIdleCallback', idle);
    store.seen({ ...post, creatorUserId: 'alice' });
    store.seen({ ...post, moderationStatus: 'under-review' });
    expect(idle).not.toHaveBeenCalled();
    const ids = Array.from({ length: 55 }, (_, index) => String(index));
    ids.forEach(id => store.seen({ ...post, id }));
    store.seen({ ...post, id: '1' });
    expect(idle).toHaveBeenCalledOnce();
    idle.mock.calls[0][0]();
    await vi.advanceTimersByTimeAsync(1);
    expect(local.updateIndexedDbTableEntry).toHaveBeenCalledOnce();
    service.seen.mockResolvedValueOnce(ids.slice(0, 49)).mockResolvedValueOnce(ids.slice(49));
    await vi.advanceTimersByTimeAsync(5000);
    expect(service.seen).toHaveBeenCalledWith('alice', ids.slice(0, 50));
    expect(await outbox.withPending('alice', 5000, async ids => ids)).toEqual(ids.slice(49));
    await vi.advanceTimersByTimeAsync(10000);
    expect(service.seen).toHaveBeenCalledTimes(2);
    expect(await outbox.withPending('alice', 5000, async ids => ids)).toEqual([]);
    service.page.mockResolvedValue({ items: [{ ...post, id: '1' }] });
    expect((await store.page(query)).items).toEqual([]);
  });

  it('keeps unsent receipts isolated by route and account and retries a failed write', async () => {
    const { store, outbox, route, local, http } = setup();
    vi.stubGlobal('requestIdleCallback', undefined);
    local.updateIndexedDbTableEntry.mockRejectedValueOnce(new Error('offline'));
    store.seen(post);
    await vi.advanceTimersByTimeAsync(250);
    await outbox.persist('alice');
    expect(local.updateIndexedDbTableEntry).toHaveBeenCalledTimes(2);
    expect(outbox.unseen('alice', [post])).toEqual([]);
    expect(outbox.unseen('bob', [post])).toEqual([post]);
    route.mockReturnValue(false);
    expect(outbox.unseen('alice', [post])).toEqual([post]);
    expect(outbox.enqueue('alice', 'remote')).toBe(true);
    await outbox.persist('alice');
    expect(http.updateIndexedDbTableEntry).toHaveBeenCalledOnce();
    await outbox.acknowledge('alice', ['remote']);
    expect(outbox.enqueue('alice', 'remote')).toBe(false);
  });

  it('keeps the feed readable and retries acknowledgement after a local storage failure', async () => {
    const { store, service, local, outbox } = setup('alice', ['queued']);
    service.page.mockResolvedValue({ items: [post] });
    local.updateIndexedDbTableEntry.mockRejectedValueOnce(new Error('storage'));
    expect((await store.page(query)).items).toEqual([post]);
    await vi.advanceTimersByTimeAsync(0);
    expect(await outbox.withPending('alice', 50, async ids => ids)).toEqual(['queued']);
    await store.page(query);
    expect(service.page.mock.calls[1][3]).toEqual(['queued']);
    await outbox.persist('alice');
    expect(await outbox.withPending('alice', 50, async ids => ids)).toEqual([]);
  });

  it('retries a rejected page and keeps IDs queued while the acknowledgement is being saved', async () => {
    const { store, service, local, outbox } = setup('alice', ['old']);
    service.page.mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ items: [post] });
    await expect(store.page(query)).rejects.toThrow('offline');
    let finish!: () => void;
    local.updateIndexedDbTableEntry.mockImplementationOnce(
      () =>
        new Promise(resolve => {
          finish = () => resolve([]);
        })
    );
    expect((await store.page(query)).items).toEqual([post]);
    expect(service.page.mock.calls[1][3]).toEqual(['old']);
    await store.page(query);
    expect(service.page.mock.calls[2][3]).toEqual([]);
    finish();
    await outbox.persist('alice');
    expect(outbox.unseen('alice', [{ id: 'old' }])).toEqual([]);
  });

  it('does not request the next page when the window closes or its request is cancelled', async () => {
    const { store, service, outbox } = setup();
    const controller = new AbortController();
    controller.abort();
    await expect(store.page(query, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
    service.page.mockImplementationOnce(async () => {
      store.close();
      return { items: [post] };
    });
    vi.spyOn(outbox, 'persist').mockRejectedValue(new Error('storage'));
    await expect(store.page(query)).rejects.toMatchObject({ name: 'AbortError' });
    expect(service.page).toHaveBeenCalledOnce();
    store.seen(post);
    expect(outbox.unseen('alice', [post])).toEqual([post]);
  });

  it('resets counters on profile changes and ignores older revisions', async () => {
    const { store, activeUserId, service } = setup();
    store.applyCounters('alice', { revision: 3, counts: { accepted: 4, blocked: undefined } });
    store.applyCounters('alice', { revision: 2, counts: {} });
    store.applyCounters('bob', { revision: 5, counts: {} });
    expect(store.count()).toBe(4);
    service.remove.mockResolvedValue({ revision: 4, counts: { accepted: 3, rejected: 2 } });
    await store.remove('old');
    expect(store.count()).toBe(5);
    activeUserId.set('bob');
    store.applyCounters('bob', { revision: 1, counts: { accepted: 1 } });
    TestBed.tick();
    expect(store.count()).toBe(1);
    activeUserId.set('');
    TestBed.tick();
    store.open();
    store.add();
    expect(store.count()).toBe(0);
    expect(store.userId()).toBeNull();
  });

  it('cancels the previous picker, creates from the gallery and closes the matching token', async () => {
    const { store, gallery, service } = setup();
    const event = {
      id: 'walk',
      title: 'Walk',
      organizerId: 'owner',
      organizerName: 'Alex',
      location: 'Park'
    };
    store.add();
    const request = gallery.open.mock.calls[0][0];
    const first = request.detailsConfig.selectEvent();
    const second = request.detailsConfig.selectEvent(event);
    expect(await first).toBeNull();
    expect(store.eventPicker()?.initial).toBe(event);
    store.pickEvent(event);
    expect(await second).toBe(event);
    const own = { ...post, creatorUserId: 'alice', feedCounters: { revision: 2, counts: { accepted: 5 } } };
    service.create.mockResolvedValue(own);
    await request.onSave(post.imageUrls, {});
    expect(service.create).toHaveBeenCalledWith({
      userId: 'alice',
      id: request.uploadEntityId,
      imageUrls: post.imageUrls,
      imageDetails: {}
    });
    expect(store.created()).toBe(own);
    expect(store.count()).toBe(5);
    store.view(post);
    expect(gallery.open).toHaveBeenLastCalledWith(
      expect.objectContaining({ readOnly: true, uploadOwnerId: 'bob', uploadEntityId: post.id })
    );
    store.close();
    expect(gallery.close).toHaveBeenCalledWith(gallery.open.mock.results[1].value);
  });

  it('lets a new profile schedule its own write before the previous idle callback fires', async () => {
    const { store, activeUserId, local } = setup();
    const idle = vi.fn();
    vi.stubGlobal('requestIdleCallback', idle);
    store.seen(post);
    activeUserId.set('charlie');
    TestBed.tick();
    store.open();
    store.seen(post);
    expect(idle).toHaveBeenCalledTimes(2);
    idle.mock.calls[0][0]();
    idle.mock.calls[1][0]();
    await vi.advanceTimersByTimeAsync(1);
    expect(local.updateIndexedDbTableEntry).toHaveBeenCalledTimes(2);
  });

  it('keeps a late gallery save out of a reopened feed', async () => {
    const { store, gallery, service } = setup();
    store.add();
    const request = gallery.open.mock.calls[0][0];
    service.create.mockResolvedValue(post);
    const saving = request.onSave(post.imageUrls, {});
    store.close();
    store.open();
    await saving;
    expect(store.created()).toBeNull();
    store.close();
    store.close();
  });

  it('accepts a view before its first idle write and does not replay it on reopen', async () => {
    const { store, outbox, service } = setup();
    vi.stubGlobal('requestIdleCallback', vi.fn());
    store.seen(post);
    service.page.mockResolvedValue({ items: [post] });
    expect((await store.page(query)).items).toEqual([]);
    await outbox.persist('alice');
    expect(outbox.enqueue('alice', post.id)).toBe(false);
  });
});
