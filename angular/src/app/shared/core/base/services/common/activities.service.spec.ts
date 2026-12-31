import { TestBed } from '@angular/core/testing';
import { SessionService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/session.service';
import { WorkspaceUserProfileStore } from '../../../../ui/context/stores/profile/workspace-user-profile.store';
import { EventChatsService } from '../chat/event-chats.service';
import { EventsService } from '../events/events.service';
import { RatesService } from '../affinity/rates.service';
import { ActivitiesService } from './activities.service';

describe('Activities list adapters', () => {
  const events = { queryEventExplorePage: vi.fn(), explorePollIntervalMs: () => 2400 };
  const queryActivitiesChatPage = vi.fn();
  const queryActivitiesRatePage = vi.fn();
  const query = { page: 0, pageSize: 8 };
  let feed: ActivitiesService;
  beforeEach(() => {
    vi.clearAllMocks();
    TestBed.configureTestingModule({
      providers: [
        { provide: SessionService, useValue: { currentSession: () => ({ userId: 'viewer' }) } },
        {
          provide: WorkspaceUserProfileStore,
          useValue: {
            resolveActiveUserId: (session: () => { userId: string }, cached: () => unknown[]) =>
              cached()[0] ?? session().userId
          }
        },
        { provide: EventsService, useValue: events },
        { provide: EventChatsService, useValue: { queryActivitiesChatPage } },
        { provide: RatesService, useValue: { queryActivitiesRatePage } }
      ]
    });
    feed = TestBed.inject(ActivitiesService);
  });
  afterEach(() => TestBed.resetTestingModule());
  it('uses the active viewer and default order for an unfiltered first page', async () => {
    const records = [{ id: 'one', topics: ['dance'] }];
    events.queryEventExplorePage.mockResolvedValue({ records, total: 4, nextCursor: 'second' });
    const result = await feed.loadExplore({ ...query, pageSize: NaN });
    expect(result).toEqual({ items: records, total: 4, nextCursor: 'second' });
    expect(events.queryEventExplorePage).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        limit: 10,
        cursor: null,
        userId: 'viewer',
        order: 'upcoming',
        view: 'day',
        topic: '',
        mode: '',
        followedOnly: false,
        friendsOnly: false,
        openSpotsOnly: false
      })
    );
    expect(feed.explorePollIntervalMs()).toBe(2400);
  });
  it.each(['past-events', 'nearby', 'most-relevant', 'top-rated'] as const)(
    'forwards only active organizer selections for %s',
    async order => {
      events.queryEventExplorePage.mockResolvedValue({ records: [], total: 0, nextCursor: null });
      const filters = {
        userId: ' other ',
        order,
        view: 'distance' as const,
        friendsOnly: true,
        openSpotsOnly: true,
        topic: '## Café ',
        mode: 'Tournament' as const,
        followedOnly: true,
        followedOrganizerIds: ['host'],
        excludedSourceIds: ['event']
      };
      await feed.loadExplore({ ...query, pageSize: 0, cursor: 'more', filters });
      expect(events.queryEventExplorePage).toHaveBeenCalledExactlyOnceWith({
        ...filters,
        userId: 'other',
        topic: 'cafe',
        limit: 1,
        cursor: 'more'
      });
      await feed.loadExplore({ ...query, filters: { ...filters, followedOnly: false } });
      await feed.loadExplore({ ...query, filters: { ...filters, followedOrganizerIds: [] } });
      expect(events.queryEventExplorePage.mock.calls[1][0]).not.toHaveProperty('followedOrganizerIds');
      expect(events.queryEventExplorePage.mock.calls[2][0]).not.toHaveProperty('followedOrganizerIds');
    }
  );
  it('passes through chat rows with their counters and forwards cancellation', async () => {
    const signal = new AbortController().signal;
    const page = {
      items: [{ id: 'thread' }],
      total: 1,
      nextCursor: null,
      context: { chats: 4, chatCounters: { event: 2 } }
    };
    queryActivitiesChatPage.mockResolvedValue(page);
    expect(await feed.loadActivityChats(query, { signal })).toEqual(page);
    expect(queryActivitiesChatPage).toHaveBeenCalledExactlyOnceWith('viewer', query, signal);
    await feed.loadActivityChats(query);
    expect(queryActivitiesChatPage).toHaveBeenLastCalledWith('viewer', query, undefined);
  });
  it('preserves rate counters, isolates returned profile images and supports pages without profiles', async () => {
    const signal = new AbortController().signal;
    const users = [{ id: 'a', images: ['photo'] }, { id: 'b' }];
    const items = [{ id: 'rate' }];
    const counters = { individual: 2 };
    queryActivitiesRatePage
      .mockResolvedValueOnce({
        items,
        total: 2,
        users,
        gameCounter: 7,
        rateCounters: counters,
        nextCursor: 'next'
      })
      .mockResolvedValueOnce({ items: [], total: 0 });
    const page = await feed.loadActivityRates(query, { signal });
    expect(queryActivitiesRatePage).toHaveBeenCalledExactlyOnceWith('viewer', query, signal);
    expect(page).toMatchObject({
      items,
      total: 2,
      context: { users: [users[0], { id: 'b', images: [] }], gameCounter: 7, rateCounters: counters },
      nextCursor: 'next'
    });
    expect(page.context?.users[0].images).not.toBe(users[0].images);
    expect(await feed.loadActivityRates(query)).toMatchObject({ nextCursor: null, context: { users: [] } });
  });
});
