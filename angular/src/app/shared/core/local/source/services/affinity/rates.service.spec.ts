import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SessionService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/session.service';
import { RouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/route-delay.service';
import { RatesService } from '../../../../base/services/affinity/rates.service';
import { GameService } from '../../../../base/services/accounts/game.service';
import { RateOutboxService } from '../../../../base/services/affinity/rate-outbox.service';
import { WorkspaceUsersRepository } from '../../repositories/accounts/workspace-users.repository';
import { LocalRatesRepository } from '../../repositories/affinity/rates.repository';
import { LocalRatesService } from './rates.service';

function setup() {
  const members = new Map<string, { id: string; activities?: { game: number }; affiliateCode?: string; languages?: string[] }>([
    ['owner', { id: 'owner', activities: { game: 4.7 } }],
    ['a', { id: 'a', affiliateCode: 'private', languages: ['en'] }],
    ['b', { id: 'b' }],
    ['bridge', { id: 'bridge' }]
  ]);
  const users = {
    firstDemoUserId: vi.fn(() => 'owner'),
    queryUserById: vi.fn((id: string) => members.get(id) ?? null)
  };
  const page = { items: [{ userId: ' a ', secondaryUserId: 'b', bridgeUserId: 'bridge' },
    { userId: 'b' }, { userId: 'unknown' }, { userId: ' ' }], total: 4, nextCursor: null };
  const repository = {
    queryActivityRateItemsPage: vi.fn().mockResolvedValue(page),
    peekRateCounters: vi.fn().mockReturnValue({ regular: {}, social: {} }),
    peekRateItem: vi.fn().mockReturnValue(page.items[0]),
    peekRateItemsByUserId: vi.fn().mockReturnValue(page.items),
    queryRateItemsByUserId: vi.fn().mockReturnValue(page.items)
  };
  const wait = vi.fn().mockResolvedValue(undefined);
  TestBed.configureTestingModule({ providers: [
    { provide: LocalRatesRepository, useValue: repository },
    { provide: WorkspaceUsersRepository, useValue: users },
    { provide: RouteDelayService, useValue: { waitForRouteDelay: wait } },
    { provide: SessionService, useValue: {} },
    { provide: GameService, useValue: {} },
    { provide: RateOutboxService, useValue: {} }
  ] });
  const service = TestBed.inject(RatesService);
  service['resolveRouteMode'] = () => 'local';
  return { service, users, repository, page, wait, members };
}

describe('Local activity ratings', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('reads campaign rows synchronously and delays only the actual query', async () => {
    const { service, repository, page, wait } = setup();
    expect(service.peekRateCounters('owner', 'campaign')).toEqual({ regular: {}, social: {} });
    expect(repository.peekRateCounters).toHaveBeenCalledWith('owner', 'campaign');
    expect(service.peekRateItem('owner', 'one', 'campaign', 'b')).toBe(page.items[0]);
    expect(repository.peekRateItem).toHaveBeenCalledWith('owner', 'one', 'campaign', 'b');
    expect(service.peekRateItemsByUser('owner', 'campaign')).toEqual(page.items);
    expect(repository.peekRateItemsByUserId).toHaveBeenCalledWith('owner', 'campaign');
    expect(wait).not.toHaveBeenCalled();
    expect(await service.queryRateItemsByUser('owner')).toEqual(page.items);
    expect(repository.queryRateItemsByUserId).toHaveBeenCalledExactlyOnceWith('owner');
    expect(wait).toHaveBeenCalledOnce();
  });

  it('pages pairs with their unique participants and bridge, preserving the campaign and range', async () => {
    const { service, repository, users, members } = setup();
    const result = await service.queryActivitiesRatePage(' owner ', {
      page: 1, pageSize: 5, cursor: 'next', sort: 'distance', rangeStart: '2026-01-01', rangeEnd: '2026-02-01',
      filters: { rateFilter: 'pair-received', campaignId: 'campaign', secondaryFilter: 'past' }
    });
    expect(repository.queryActivityRateItemsPage).toHaveBeenCalledExactlyOnceWith({
      ownerUserId: 'owner', mode: 'pair', displayDirection: 'received', sort: 'distance', sortDirection: 'asc',
      limit: 5, cursor: 'next', rangeStartIso: '2026-01-01', rangeEndIso: '2026-02-01', secondaryFilter: 'past',
      socialBadgeEnabled: undefined, campaignId: 'campaign'
    });
    expect(result.users?.map(user => user.id)).toEqual(['a', 'b', 'bridge']);
    expect(result.gameCounter).toBe(4);
    expect(users.firstDemoUserId).not.toHaveBeenCalled();
    expect(users.queryUserById.mock.calls.flat()).toEqual(['owner', 'a', 'b', 'bridge', 'unknown']);
    expect(result.users?.[0]).not.toHaveProperty('affiliateCode');
    expect(result.users?.[0].languages).toEqual(['en']);
    expect(result.users?.[0].languages).not.toBe(members.get('a')?.languages);
  });

  it.each(['individual-met', 'individual-received', 'individual-mutual', 'pair-given'] as const)(
    'selects the demo viewer and honors the explicit ordering for %s', async rateFilter => {
      const { service, repository } = setup();
      await service.queryActivitiesRatePage(' ', { page: 0, pageSize: 10, direction: 'asc', filters: { rateFilter } });
      expect(repository.queryActivityRateItemsPage).toHaveBeenCalledWith(expect.objectContaining({
        ownerUserId: 'owner', displayDirection: rateFilter.split('-')[1], sortDirection: 'asc'
      }));
    });

  it('allows an empty demo table and defaults to newest individual ratings', async () => {
    const { users, repository } = setup();
    users.firstDemoUserId.mockReturnValue('');
    users.queryUserById.mockReturnValue(null);
    repository.queryActivityRateItemsPage.mockResolvedValue({ items: [], total: 0 });
    const result = await TestBed.inject(LocalRatesService).queryActivitiesRatePage('', { page: 0, pageSize: 0 });
    expect(result).toMatchObject({ users: [], gameCounter: 0, total: 0 });
    expect(repository.queryActivityRateItemsPage).toHaveBeenCalledWith(expect.objectContaining({
      ownerUserId: '', mode: 'single', displayDirection: 'given', sortDirection: 'desc', limit: 1
    }));
  });

  it('does not publish a page cancelled during the simulated request', async () => {
    const { service, wait, repository } = setup();
    const controller = new AbortController();
    const query = { page: 0, pageSize: 10 };
    const pending = service.queryActivitiesRatePage('owner', query, controller.signal);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    await expect(service.queryActivitiesRatePage('owner', query, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect(wait).toHaveBeenCalledOnce();
    expect(repository.queryActivityRateItemsPage).toHaveBeenCalledOnce();
  });
});
