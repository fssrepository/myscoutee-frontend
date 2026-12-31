import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import { SeedUsersRepository } from '../../../seed/repositories/accounts/users-seed.repository';
import { LocalEventsRepository } from '../../repositories/events/events.repository';
import { LocalPhotoFeedRepository } from '../../repositories/content/photo-feed.repository';
import { LocalPhotoFeedService } from './photo-feed.service';

describe('Local photo feed', () => {
  const postId = '12345678-1234-1234-1234-123456789abc';
  const event = { id: 'trip', title: 'Weekend', organizerId: 'owner', organizerName: 'Host', location: 'Park' };
  const page = { page: 0, pageSize: 10 };
  let service: LocalPhotoFeedService;
  let posts: LocalPhotoFeedRepository;
  let events: LocalEventsRepository;
  let viewer: string;
  let other: string;

  beforeEach(async () => {
    TestBed.configureTestingModule({});
    const db = TestBed.inject(WorkspaceLocalMemoryDb);
    await db.resetStorage();
    service = TestBed.inject(LocalPhotoFeedService);
    posts = TestBed.inject(LocalPhotoFeedRepository);
    events = TestBed.inject(LocalEventsRepository);
    [viewer, other] = TestBed.inject(SeedUsersRepository).seedDefaults()
      .filter(user => !user.workspaceGroupId && user.locationCoordinates).map(user => user.id);
    vi.spyOn(service as unknown as { waitForRouteDelay: () => Promise<void> }, 'waitForRouteDelay').mockResolvedValue();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('uses the selected event data for a new post and respects ownership on retries and deletion', async () => {
    const references = vi.spyOn(events, 'feedEventReferences').mockReturnValue(new Map([[event.id, event]]));
    const request = { id: postId, userId: viewer, imageUrls: ['photo'],
      imageDetails: { photo: { caption: ' Hello  world ', location: 'Other', event: { ...event, title: 'Old' } } } };
    const db = TestBed.inject(WorkspaceLocalMemoryDb);
    const account = posts.user(viewer);
    db.write(state => ({ ...state, users: { ...state.users, byId: { ...state.users.byId, [viewer]: { ...account, images: [] } } } }));
    const created = await service.create(request);
    expect(created.creatorAvatarUrl).toBe('');
    expect(created.imageDetails['photo']).toEqual({ event, location: 'Park', caption: 'Hello world' });
    expect(references).toHaveBeenCalledWith(viewer, ['trip']);
    expect(await service.create(request)).toEqual(created);
    expect(references).toHaveBeenCalledTimes(1);
    await expect(service.create({ ...request, userId: other })).rejects.toThrow('Invalid feed owner.');
    await expect(service.remove(other, postId)).rejects.toThrow('feed.removeFailed');
    await service.remove(viewer, postId);
    expect(posts.find(postId).deleted).toBe(true);
    await expect(service.create(request)).rejects.toThrow('Invalid feed owner.');
    expect(await service.remove(viewer, postId)).toEqual(posts.counters(viewer));
    await expect(service.remove(viewer, 'missing')).rejects.toThrow('feed.removeFailed');
  });

  it('rejects invalid images and missing or unavailable event references before insert', async () => {
    const insert = vi.spyOn(posts, 'insert');
    const request = { id: postId, userId: viewer, imageDetails: {}, imageUrls: ['one'] };
    for (const imageUrls of [[], ['one', 'one'], ['1', '2', '3', '4', '5', '6']]) {
      await expect(service.create({ ...request, imageUrls })).rejects.toThrow('Invalid feed images.');
    }
    await expect(service.create(request)).rejects.toThrow('feed.eventRequired');
    await expect(service.create({ ...request, imageDetails: { one: { caption: 'Hi', location: '', event } } }))
      .rejects.toThrow('feed.eventRequired');
    expect(insert).not.toHaveBeenCalled();
    expect(await service.events(viewer, page)).toEqual({ items: [], total: 0, nextCursor: null });
  });

  it('validates location before marking a public page seen', async () => {
    const mark = vi.spyOn(posts, 'markSeen');
    const account = posts.user(viewer);
    await expect(service.page('missing', page)).rejects.toThrow('feed.locationRequired');
    for (const [latitude, longitude] of [[NaN, 0], [1, Infinity], [91, 0], [0, -181]]) {
      vi.spyOn(posts, 'user').mockReturnValue({ ...account, locationCoordinates: { latitude, longitude } });
      await expect(service.page(viewer, { ...page, filters: { status: 'public' } }, undefined, [postId]))
        .rejects.toThrow('feed.locationRequired');
    }
    expect(mark).not.toHaveBeenCalled();
  });

  it('checks cancellation after hydration before acknowledging a post', async () => {
    const controller = new AbortController();
    vi.spyOn(posts, 'whenReady').mockImplementation(async () => controller.abort());
    const mark = vi.spyOn(posts, 'markSeen');
    await expect(service.page(viewer, { ...page, filters: { status: 'public' } }, controller.signal, [postId]))
      .rejects.toMatchObject({ name: 'AbortError' });
    expect(mark).not.toHaveBeenCalled();
  });

  it('loads seen IDs only for discovery and rejects invalid acknowledgements', async () => {
    const mark = vi.spyOn(posts, 'markSeen');
    const db = TestBed.inject(WorkspaceLocalMemoryDb);
    const save = vi.spyOn(db, 'updateIndexedDbTableEntry').mockResolvedValue([]);
    const seen = vi.spyOn(posts, 'seenIds');
    const discovery = { ...page, filters: { status: 'public' as const } };
    await expect(service.page(viewer, discovery, undefined, Array(5001).fill(postId))).rejects.toThrow('Invalid seen posts.');
    await expect(service.page(viewer, discovery, undefined, ['bad'])).rejects.toThrow('Invalid seen posts.');
    await expect(service.page(viewer, { ...page, filters: { status: 'seen' } }, undefined, [postId]))
      .rejects.toThrow('Invalid seen posts.');
    expect(mark).not.toHaveBeenCalled();
    expect((await service.page(viewer, page)).items).toEqual([]);
    expect(await service.seen(viewer, [postId, postId])).toEqual([postId]);
    expect(save.mock.calls[0][1](null)).toEqual([]);
    await service.page(viewer, { ...page, filters: { status: 'seen' } });
    await service.page(viewer, { ...page, filters: { status: 'accepted' } });
    expect(seen).toHaveBeenCalledTimes(2);
  });
});
