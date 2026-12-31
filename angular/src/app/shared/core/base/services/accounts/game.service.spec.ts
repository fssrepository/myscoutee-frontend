import { TestBed } from '@angular/core/testing';

import { environment } from '../../../../../../environments/environment';
import { HttpGameService } from '../../../http/services/accounts/game.service';
import { LocalRatesRepository } from '../../../local/source/repositories/affinity/rates.repository';
import { LocalGameService } from '../../../local/source/services/accounts/game.service';
import { AppRuntimeStore } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/app/app-runtime.store';
import { GameService, USER_GAME_CARDS_LOAD_CONTEXT_KEY } from './game.service';
import { RateOutboxService } from '../affinity/rate-outbox.service';
import { SessionService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/session.service';

describe('GameService', () => {
  const originalActivitiesDataSource = environment.activitiesDataSource;
  const queryUserGameCardsByFilter = vi.fn();
  const queryPendingRatedGameCardUserIds = vi.fn();
  const queryPendingRatedGameCardPairKeys = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers();
    environment.activitiesDataSource = 'http';
    queryUserGameCardsByFilter.mockReset().mockResolvedValue({
      cards: {
        filterCount: 6,
        cardUserIds: [],
        socialCards: [],
        nextCursor: null
      }
    });
    queryPendingRatedGameCardUserIds.mockReset().mockReturnValue([]);
    queryPendingRatedGameCardPairKeys.mockReset().mockReturnValue([]);
    TestBed.configureTestingModule({
      providers: [
        GameService,
        AppRuntimeStore,
        {
          provide: SessionService,
          useValue: { currentSession: () => null }
        },
        {
          provide: LocalGameService,
          useValue: {
            whenReady: () => Promise.resolve(),
            didUsersMeet: () => true, queryMetUserIds: () => ['b'],
            queryUserGameCardsByFilter: vi.fn(),
            queryGameCardUserById: (id: string) => ({ id }),
            queryGameCardsUsersSnapshot: () => []
          }
        },
        {
          provide: HttpGameService,
          useValue: {
            queryUserGameCardsByFilter,
            queryGameCardUserById: (id: string) => ({ id }),
            queryGameCardsUsersSnapshot: () => []
          }
        },
        {
          provide: LocalRatesRepository,
          useValue: {
            queryRatedGameCardUserIds: () => ['c'],
            queryRatedGameCardPairKeys: () => ['a:b']
          }
        },
        {
          provide: RateOutboxService,
          useValue: {
            queryPendingRatedGameCardUserIds,
            queryPendingRatedGameCardPairKeys,
            enqueueGameCardRatingOutbox: vi.fn().mockReturnValue(true),
            enqueueGameCardPairRatingOutbox: vi.fn().mockReturnValue(true),
            flushPendingUserRatesOutboxBatch: () => Promise.resolve()
          }
        }
      ]
    });
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    environment.activitiesDataSource = originalActivitiesDataSource;
    TestBed.resetTestingModule();
  });


  it('distinguishes blank ids, HTTP routes, local membership and local rating exclusions', () => {
    const game = TestBed.inject(GameService);
    expect(game.didUsersMeet('', 'b')).toBe(false);
    expect(game.didUsersMeet('a', ' ')).toBe(false);
    expect(game.didUsersMeet(' a ', 'a')).toBe(false);
    expect(game.didUsersMeet('a', 'b')).toBe(false);
    expect(game.queryMetUserIds(' ')).toEqual([]);
    expect(game.queryMetUserIds('a')).toEqual([]);
    expect(game.queryExcludedGameCardUserIds(' ')).toEqual([]);
    expect(game.queryExcludedGameCardPairKeys(' ')).toEqual([]);
    vi.spyOn(game as unknown as { isLocalRouteEnabled(path: string): boolean }, 'isLocalRouteEnabled').mockReturnValue(true);
    expect(game.didUsersMeet(' a ', ' b ')).toBe(true);
    expect(game.queryMetUserIds(' a ')).toEqual(['b']);
    expect(game.queryExcludedGameCardUserIds('a')).toEqual(['c']);
    expect(game.queryExcludedGameCardPairKeys('a')).toEqual(['a:b']);
    expect(queryPendingRatedGameCardPairKeys).not.toHaveBeenCalled();
  });

  it('publishes errors and timeouts separately and normalizes partial card responses', async () => {
    const game = TestBed.inject(GameService);
    const status = vi.spyOn(TestBed.inject(AppRuntimeStore), 'setStatus');
    expect(await game.loadUserGameCardsByFilter({ userId: ' ' })).toBeNull();
    expect(status).toHaveBeenLastCalledWith(USER_GAME_CARDS_LOAD_CONTEXT_KEY, 'error', 'Missing user id.');
    expect(queryUserGameCardsByFilter).not.toHaveBeenCalled();
    queryUserGameCardsByFilter
      .mockRejectedValueOnce(new Error('User game cards request timeout.'))
      .mockRejectedValueOnce('offline')
      .mockResolvedValueOnce({ cards: null })
      .mockResolvedValueOnce({ cards: { filterCount: -1, nextCursor: ' ' } })
      .mockResolvedValueOnce({ cards: {} });
    expect(await game.loadUserGameCardsByFilter({ userId: 'me' })).toBeNull();
    expect(status).toHaveBeenLastCalledWith(USER_GAME_CARDS_LOAD_CONTEXT_KEY, 'timeout', 'User game cards request timeout.');
    expect(await game.loadUserGameCardsByFilter({ userId: 'me' })).toBeNull();
    expect(status).toHaveBeenLastCalledWith(USER_GAME_CARDS_LOAD_CONTEXT_KEY, 'error', 'Unable to load user game cards.');
    expect(await game.loadUserGameCardsByFilter({ userId: 'me' })).toBeNull();
    expect(status).toHaveBeenLastCalledWith(USER_GAME_CARDS_LOAD_CONTEXT_KEY, 'success', undefined);
    expect(await game.loadUserGameCardsPage('me', undefined, undefined, 2)).toEqual({
      filterCount: 0, cardUserIds: [], socialCards: [], nextCursor: null
    });
    const legacy = JSON.parse('[null, " seen ", "seen"]');
    expect((await game.loadUserGameCardsByFilter({ userId: 'me', excludedCardUserIds: legacy }))?.filterCount).toBe(0);
    expect(queryUserGameCardsByFilter.mock.calls.at(-1)![0].excludedCardUserIds).toEqual(['seen']);
  });

  it('keeps a failed continuation, clears a failed initial load and skips a finished page', async () => {
    const game = TestBed.inject(GameService);
    expect(game.shouldUseUserGameCardsStack('me')).toBe(false);
    expect(game.peekUserGameCardsStackSnapshot(' ')).toEqual(await game.loadInitialUserGameCardsStackPage(' ', null, 2));
    game.resetUserGameCardsStack('');
    queryPendingRatedGameCardUserIds.mockReturnValue(['rated', 'other']);
    queryUserGameCardsByFilter
      .mockResolvedValueOnce({ cards: {
        filterCount: 6, nextCursor: ' 1 ', cardUserIds: [' ', ' me ', 'first', 'first', 'rated']
      } })
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ cards: { filterCount: 4, cardUserIds: ['first', 'last'] } })
      .mockResolvedValueOnce({ cards: null });
    const first = await game.loadInitialUserGameCardsStackPage('me', null, 2);
    expect(first).toMatchObject({ filterCount: 6, cardUserIds: ['first'], nextCursor: '1' });
    first.cardUserIds.pop();
    expect((await game.loadNextUserGameCardsStackPage('me', null, 2)).cardUserIds).toEqual(['first']);
    expect(queryUserGameCardsByFilter.mock.calls[1][0].excludedCardUserIds).toEqual(['me', 'first', 'rated']);
    queryPendingRatedGameCardUserIds.mockReturnValue(['first']);
    const last = await game.loadNextUserGameCardsStackPage('me', null, 2);
    expect(last).toMatchObject({ filterCount: 1, cardUserIds: ['first', 'last'], nextCursor: null });
    expect(await game.loadNextUserGameCardsStackPage('me', null, 2)).toEqual(last);
    expect(queryUserGameCardsByFilter).toHaveBeenCalledTimes(3);
    await game.loadInitialUserGameCardsStackPage('me', null, 2);
    expect(game.shouldUseUserGameCardsStack('me')).toBe(false);
  });

  it('ignores a late load after reset and does not issue duplicate requests', async () => {
    const game = TestBed.inject(GameService);
    let resolve!: (value: object) => void;
    queryUserGameCardsByFilter.mockReturnValueOnce(new Promise(done => resolve = done));
    const first = game.loadInitialUserGameCardsStackPage('me', null, 2);
    expect(game.isUserGameCardsStackRequestInFlight('me')).toBe(true);
    expect((await game.loadNextUserGameCardsStackPage('me', null, 2)).requestInFlight).toBe(true);
    expect(queryUserGameCardsByFilter).toHaveBeenCalledOnce();
    game.resetUserGameCardsStack(' me ');
    expect(game.isUserGameCardsStackRequestInFlight('me')).toBe(false);
    resolve({ cards: { filterCount: 1, cardUserIds: ['late'] } });
    expect((await first).cardUserIds).toEqual([]);
    expect(game.shouldUseUserGameCardsStack('me')).toBe(false);
  });

  it('keeps the strongest bridge per candidate in insertion order without reprocessing old pages on reads', async () => {
    const game = TestBed.inject(GameService);
    const first = Array.from({ length: 300 }, (_, i) => ({ id: 's'+i, userId: 'u'+i, bridgeUserId: 'friend' }));
    queryUserGameCardsByFilter
      .mockResolvedValueOnce({ cards: { filterCount: 302, socialCards: first, nextCursor: '300' } })
      .mockResolvedValueOnce({ cards: { filterCount: 302, socialCards: [
        { id: 'best', userId: 'u1', bridgeCount: 4, eventName: '  Trip  ' },
        { id: 'weaker', userId: 'u1', bridgeCount: 2 },
        { id: 'same', userId: 'u2' }, { id: 'bad', userId: ' ' }, { id: '', userId: 'y' },
        { id: 'viewed', userId: 'rated' }, { id: 'next', userId: 'new' }
      ] } });
    await game.loadInitialUserGameCardsStackPage('me', null, 300, 'friends-in-common');
    expect(game.shouldUseUserGameCardsStack('me')).toBe(true);
    const old = game.peekUserGameCardsStackSnapshot('me').socialCards;
    const normalize = vi.spyOn(game as unknown as { normalizeIds(ids: string[]): string[] }, 'normalizeIds');
    expect(game.peekUserGameCardsStackSnapshot('me').socialCards).toBe(old);
    expect(game.isUserGameCardsStackRequestInFlight('me')).toBe(false);
    expect(normalize).not.toHaveBeenCalled();
    queryPendingRatedGameCardUserIds.mockReturnValue(['rated']);
    const next = await game.loadNextUserGameCardsStackPage('me', null, 5, 'friends-in-common');
    expect(next.socialCards).toHaveLength(301);
    expect(next.socialCards[1]).toMatchObject({ id: 'best', eventName: 'Trip' });
    expect(next.socialCards[2].id).toBe('s2');
    expect(old[1].id).toBe('s1');
    expect(next.socialCards[0]).not.toBe(old[0]);
    expect(next.filterCount).toBe(301);
  });

  it('uses the pair identity for exclusions and retains incomplete legacy cards', async () => {
    const game = TestBed.inject(GameService);
    queryPendingRatedGameCardPairKeys.mockReturnValue(['a:b']);
    queryUserGameCardsByFilter.mockResolvedValueOnce({ cards: {
      filterCount: 4, socialCards: [
        socialCard('rated', 'b', 'a'), socialCard('same', 'a', 'a'),
        { id: 'bridge', userId: 'a', bridgeUserId: 'c' }, { id: 'missing', userId: 'a' }
      ]
    } });
    const page = await game.loadInitialUserGameCardsStackPage('me', null, 4, 'outside-network');
    expect(page.socialCards.map(card => card.id)).toEqual(['same', 'bridge', 'missing']);
    expect(page.filterCount).toBe(3);
    await game.loadNextUserGameCardsStackPage('me', null, 4, 'outside-network');
    expect(queryUserGameCardsByFilter).toHaveBeenCalledOnce();
  });

  it('keeps the card count and skips delivery when a vote is rejected before queueing', async () => {
    const game = TestBed.inject(GameService);
    const outbox = TestBed.inject(RateOutboxService);
    vi.mocked(outbox.enqueueGameCardRatingOutbox).mockReturnValue(false);
    vi.mocked(outbox.enqueueGameCardPairRatingOutbox).mockReturnValue(false);
    const decrement = vi.spyOn(game as any, 'decrementUserGameCardsStackFilterCount');
    const deliver = vi.spyOn(game as any, 'scheduleUserRatesOutboxFlushFromNow');
    game.recordUserGameCardRating('me', 'me', 7);
    game.recordUserGameCardPairRating('me', 'a', 'a', 8);
    expect(decrement).not.toHaveBeenCalled();
    expect(deliver).not.toHaveBeenCalled();
  });

  it('balances rating counts and avoids overlapping flushes when a delayed write is pending', async () => {
    const service = TestBed.inject(GameService);
    const outbox = TestBed.inject(RateOutboxService);
    let release!: () => void;
    const flush = vi.spyOn(outbox, 'flushPendingUserRatesOutboxBatch')
      .mockImplementationOnce(() => new Promise<void>(resolve => release = resolve));
    service.recordUserGameCardRating(' ', 'other', 2);
    service.recordUserGameCardRating('unloaded', 'other', 2);
    service.recordUserGameCardPairRating('me', '', 'second', 3);
    service.recordUserGameCardPairRating('me', 'first', ' ', 3);
    expect(outbox.enqueueGameCardPairRatingOutbox).not.toHaveBeenCalled();
    queryUserGameCardsByFilter.mockResolvedValueOnce({ cards: { filterCount: 1, cardUserIds: ['first'] } });
    await service.loadInitialUserGameCardsStackPage('me', null, 2);
    service.recordUserGameCardRating('me', 'first', 3, 'single', undefined, undefined, undefined, undefined, 'campaign');
    expect(service.peekUserGameCardsStackSnapshot('me').filterCount).toBe(1);
    service.recordUserGameCardRating('me', 'first', 3);
    expect(service.peekUserGameCardsStackSnapshot('me').filterCount).toBe(0);
    service.kickUserRatesOutboxSync();
    await vi.advanceTimersByTimeAsync(30000);
    expect(flush).toHaveBeenCalledExactlyOnceWith(50);
    release();
    await vi.advanceTimersByTimeAsync(30000);
    expect(flush).toHaveBeenCalledTimes(2);
    TestBed.resetTestingModule();
    await vi.advanceTimersByTimeAsync(60000);
    expect(flush).toHaveBeenCalledTimes(2);
  });

  it('reads one game profile by key and rejects blanks', () => {
    const game = TestBed.inject(GameService);
    expect(game.getGameCardUserById(' viewer ')).toEqual({ id: 'viewer' });
    expect(game.getGameCardUserById(' ')).toBeNull();
    expect(game.getGameCardsUsersSnapshot()).toEqual([]);
  });

  it('forwards seen card identifiers to the paginated data source request', async () => {
    await TestBed.inject(GameService).loadUserGameCardsByFilter({
      userId: ' active-user ',
      mode: 'outside-network',
      cursor: '10',
      pageSize: 10,
      excludedCardUserIds: [' user-1 ', 'user-1', 'user-2'],
      excludedSocialCardIds: [' pair-1 ', 'pair-1', 'pair-2']
    });

    expect(queryUserGameCardsByFilter).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'active-user',
        cursor: '10',
        pageSize: 10,
        excludedCardUserIds: ['user-1', 'user-2'],
        friendUserIds: [],
        excludedSocialCardIds: ['pair-1', 'pair-2']
      }),
      undefined
    );
  });

  it('uses the loaded page identifiers when requesting the next stack page', async () => {
    queryUserGameCardsByFilter
      .mockResolvedValueOnce({
        cards: {
          filterCount: 4,
          cardUserIds: ['user-1', 'user-2'],
          socialCards: [],
          nextCursor: '2'
        }
      })
      .mockResolvedValueOnce({
        cards: {
          filterCount: 4,
          cardUserIds: ['user-3', 'user-4'],
          socialCards: [],
          nextCursor: null
        }
      });
    const service = TestBed.inject(GameService);

    await service.loadInitialUserGameCardsStackPage('active-user', null, 2);
    const secondPage = await service.loadNextUserGameCardsStackPage('active-user', null, 2);

    expect(queryUserGameCardsByFilter.mock.calls[1]?.[0]).toEqual(
      expect.objectContaining({
        cursor: '2',
        excludedCardUserIds: ['user-1', 'user-2']
      })
    );
    expect(secondPage.cardUserIds).toEqual(['user-1', 'user-2', 'user-3', 'user-4']);
    expect(secondPage.nextCursor).toBeNull();
  });

  it('forces the two-card preload and keeps the social stack positions stable', async () => {
    queryUserGameCardsByFilter
      .mockResolvedValueOnce({
        cards: {
          filterCount: 2,
          cardUserIds: [],
          socialCards: [
            socialCard('pair-1', 'user-1', 'user-2'),
            socialCard('pair-2', 'user-3', 'user-4')
          ],
          nextCursor: null
        }
      })
      .mockResolvedValueOnce({
        cards: {
          filterCount: 2,
          cardUserIds: [],
          socialCards: [
            socialCard('pair-3', 'user-5', 'user-6')
          ],
          nextCursor: null
        }
      });
    const service = TestBed.inject(GameService);

    await service.loadInitialUserGameCardsStackPage(
      'active-user',
      null,
      10,
      'separated-friends'
    );
    queryPendingRatedGameCardPairKeys.mockReturnValue(['user-1:user-2']);
    service.recordUserGameCardPairRating('active-user', 'user-1', 'user-2', 4);
    expect(service.peekUserGameCardsStackSnapshot('active-user').filterCount).toBe(1);
    const preloaded = await service.loadNextUserGameCardsStackPage(
      'active-user',
      null,
      10,
      'separated-friends',
      ['user-1'],
      undefined,
      true
    );

    expect(queryUserGameCardsByFilter).toHaveBeenCalledTimes(2);
    expect(queryUserGameCardsByFilter.mock.calls[1]?.[0]).toEqual(
      expect.objectContaining({
        cursor: null,
        friendUserIds: ['user-1'],
        excludedSocialCardIds: ['pair-1', 'pair-2']
      })
    );
    expect(preloaded.socialCards.map(card => card.id)).toEqual(['pair-1', 'pair-2', 'pair-3']);
    expect(preloaded.filterCount).toBe(2);
  });
});

function socialCard(id: string, userId: string, secondaryUserId: string) {
  return {
    id,
    userId,
    secondaryUserId,
    socialContext: 'separated-friends' as const
  };
}
