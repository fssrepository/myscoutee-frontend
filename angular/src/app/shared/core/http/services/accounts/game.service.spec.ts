import { HttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { RouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/route-delay.service';
import { RateOutboxService } from '../../../base/services/affinity/rate-outbox.service';
import { UserDto } from '../../../contracts/accounts/workspace-user.interface';
import { environment } from '../../../../../../environments/environment';
import { HttpGameService } from './game.service';

describe('HttpGameService', () => {
  const post = vi.fn();
  const users = vi.fn();
  const pairs = vi.fn();
  let http: HttpGameService;
  function respond(data: unknown) {
    post.mockReturnValueOnce({ toPromise: async () => data });
  }

  beforeEach(() => {
    post.mockReset();
    users.mockReturnValue([]);
    pairs.mockReturnValue([]);
    TestBed.configureTestingModule({ providers: [
      { provide: HttpClient, useValue: { post } },
      { provide: RouteDelayService, useValue: { withRequestTimeout: (_: string, promise: Promise<unknown>) => promise } },
      { provide: RateOutboxService, useValue: {
        queryPendingRatedGameCardUserIds: users, queryPendingRatedGameCardPairKeys: pairs
      } }
    ] });
    http = TestBed.inject(HttpGameService);
  });

  it('uses the default API route without a configured server URL', async () => {
    const original = environment.apiBaseUrl;
    try {
      environment.apiBaseUrl = undefined!;
      const service = TestBed.runInInjectionContext(() => new HttpGameService());
      respond(null);
      await service.queryUserGameCardsByFilter({ userId: 'me' });
      expect(post).toHaveBeenCalledWith('/api/game-cards/query', expect.anything());
    } finally {
      environment.apiBaseUrl = original;
    }
  });

  it('keeps the first position and latest profile across pages without inspecting older ids', async () => {
    const batch = Array.from({ length: 300 }, (_, i) => Object.assign(new UserDto(), { id: String(i) }));
    respond({ users: batch });
    await http.queryUserGameCardsByFilter({ userId: 'me' });
    const snapshot = http.queryGameCardsUsersSnapshot();
    expect(snapshot).toHaveLength(300);
    expect(snapshot[0]).not.toBe(batch[0]);
    const read = vi.fn(() => '0');
    Object.defineProperty(snapshot[0], 'id', { get: read });
    respond({ users: [{ id: '299', name: 'old' }, { id: '' }, { id: '300' }, { id: '299', name: 'latest' }] });
    await http.queryUserGameCardsByFilter({ userId: 'me', cursor: 'next' });
    const merged = http.queryGameCardsUsersSnapshot();
    expect(merged).toHaveLength(301);
    expect(merged.slice(-2)).toMatchObject([{ id: '299', name: 'latest' }, { id: '300' }]);
    expect(http.queryGameCardsUsersSnapshot()).toBe(merged);
    expect(snapshot).toHaveLength(300);
    expect(http.queryGameCardUserById('299')).toBe(merged[299]);
    expect(http.queryGameCardUserById('unknown')).toBeNull();
    expect(read).not.toHaveBeenCalled();
  });

  it('normalizes the request, suppresses rated singles and clamps the remaining count', async () => {
    users.mockReturnValue(['2']);
    respond({ filterCount: 0.6, cardUserIds: [' ', ' 1', '2'], nextCursor: ' next ' });
    expect(await http.queryUserGameCardsByFilter({
      userId: ' me ', pageSize: 91, friendUserIds: [' a', 'a', ' '], leftQuery: 'a', rightQuery: 'b', filterPreferences: {},
      excludedCardUserIds: [' a', 'a', ' ', null!], excludedSocialCardIds: ['b']
    })).toEqual({ cards: { filterCount: 0, cardUserIds: ['1'], nextCursor: 'next', socialCards: [] } });
    expect(post).toHaveBeenCalledWith(expect.stringContaining('/game-cards/query'), expect.objectContaining({
      userId: 'me', pageSize: 50, friendUserIds: ['a'], excludedCardUserIds: ['a'], excludedSocialCardIds: ['b']
    }));
  });

  it('excludes pending common friends and normalizes bridge metadata', async () => {
    users.mockReturnValue(['1']);
    respond({ socialCards: [{}, { id: 'bad' }, { id: 'x', userId: '1' },
      { id: ' y ', userId: '2', bridgeCount: 3.9, bridgeUserId: ' 3 ', socialContext: 'friends-in-common', eventName: ' E ' }
    ], filterCount: 2, nextCursor: ' ' });
    expect((await http.queryUserGameCardsByFilter({ userId: 'me', mode: 'friends-in-common' })).cards)
      .toMatchObject({ filterCount: 1, nextCursor: null, socialCards: [
        { id: 'y', userId: '2', bridgeUserId: '3', bridgeCount: 3, socialContext: 'friends-in-common', eventName: 'E' }
      ] });
  });

  it.each(['outside-network', 'separated-friends'] as const)('matches unordered pending pairs in %s', async mode => {
    pairs.mockReturnValue(['1:2']);
    respond({ filterCount: 5, socialCards: [
      { id: 'a', userId: '2', secondaryUserId: '1', socialContext: 'separated-friends' },
      { id: 'b', userId: '1', bridgeUserId: '2' }, { id: 'c', userId: '1', secondaryUserId: '1' },
      { id: 'd', userId: '1' }, { id: 'e', userId: '2', secondaryUserId: '3' }
    ] });
    expect((await http.queryUserGameCardsByFilter({ userId: 'me', mode })).cards)
      .toMatchObject({ filterCount: 3, socialCards: [{ id: 'c' }, { id: 'd' }, { id: 'e' }] });
  });

  it('skips empty identities and distinguishes timeouts from missing or failed responses', async () => {
    const request = { userId: 'me' };
    expect(await http.queryUserGameCardsByFilter({ userId: ' ' })).toEqual({ cards: null });
    expect(post).not.toHaveBeenCalled();
    respond(null);
    expect(await http.queryUserGameCardsByFilter(request)).toEqual({ cards: null });
    for (const error of ['offline', new Error('offline')]) {
      post.mockImplementationOnce(() => { throw error; });
      expect(await http.queryUserGameCardsByFilter(request)).toEqual({ cards: null });
    }
    const timeout = new Error('User game cards request timeout.');
    post.mockImplementationOnce(() => { throw timeout; });
    await expect(http.queryUserGameCardsByFilter(request)).rejects.toBe(timeout);
  });
});
