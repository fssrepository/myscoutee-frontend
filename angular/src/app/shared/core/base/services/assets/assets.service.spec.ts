import { TestBed } from '@angular/core/testing';
import { SessionService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/session.service';
import { RouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/route-delay.service';
import { TRANSPORT_ADAPTERS, LOCAL_ADAPTER, HTTP_ADAPTER } from '../../product-adapters';
import { AssetDetailDto } from '../../../contracts/assets/asset.interface';
import { LocalAssetRequestsRepository } from '../../../local/source/repositories/assets/asset-requests.repository';
import { LocalAssetsRepository } from '../../../local/source/repositories/assets/assets.repository';
import { LocalEventCheckoutBasketsRepository } from '../../../local/source/repositories/events/event-checkout-baskets.repository';
import { LocalEventsRepository } from '../../../local/source/repositories/events/events.repository';
import { LocalAssetsService } from '../../../local/source/services/assets/assets.service';
import { LocalActivityResourcesService } from '../../../local/source/services/events/activity-resources.service';
import { LocalAssetTicketsRepository } from '../../../local/source/repositories/assets/asset-tickets.repository';
import { LocalAssetTicketsService } from '../../../local/source/services/assets/asset-tickets.service';
import { AssetTicketsService } from './asset-tickets.service';
import { AssetsService } from './assets.service';

const van = Object.assign(new AssetDetailDto(), { id: 'van' });
const scope = { eventId: 'trip', subEventId: 'stage' };
const join = { ...scope, actorUserId: 'me', assetId: 'van', action: 'join' as const };
const leave = { ...join, action: 'leave' as const };
const empty = { items: [], total: 0, nextCursor: null };

function setup() {
  const assets = {
    peekOwnedAssetsByUser: vi.fn(() => [van]), peekOwnedAssetById: vi.fn(() => van),
    queryOwnedAssetsByUser: vi.fn(() => [van]), loadOwnedAssetDetailById: vi.fn().mockResolvedValue(van),
    queryVisibleAssets: vi.fn(() => [van]), queryVisibleAssetsPage: vi.fn().mockReturnValue({ ...empty, items: [van], total: 1 }),
    saveOwnedAsset: vi.fn().mockResolvedValue(van), saveOwnedAssetRequests: vi.fn().mockResolvedValue(van),
    deleteOwnedAsset: vi.fn(),
    leaveOwnedAsset: vi.fn(), takeOverOwnedAsset: vi.fn(), makeAssetManager: vi.fn(), revokeAssetManager: vi.fn(),
    peekAssetDetailForMembershipById: vi.fn(), applyMemberStatusChange: vi.fn(), markScopedAssetTakeOverAmount: vi.fn()
  };
  const page = { records: [], total: 7, nextCursor: 'next' };
  const requests = { queryAssetAvailabilityRecordPage: vi.fn(() => page),
    queryAssetAvailabilityStatRecordPage: vi.fn(() => page), withWorkspaceLabels: vi.fn(value => value) };
  const resources = {
    peekAssignedAssetManagerUserId: vi.fn(() => 'me'), transferAssignedAssetManager: vi.fn(),
    removeAssignedAsset: vi.fn().mockResolvedValue(true)
  };
  const events = { queryEventRecordById: vi.fn(), queryAcceptedEventOwnerIdsByUser: vi.fn(() => new Set(['trip'])) };
  const baskets = { loadBasketsByEvents: vi.fn().mockResolvedValue(new Map()) };
  const delay = vi.fn().mockResolvedValue(undefined);
  TestBed.configureTestingModule({ providers: [
    { provide: LocalAssetsRepository, useValue: assets },
    { provide: LocalAssetRequestsRepository, useValue: requests },
    { provide: LocalEventCheckoutBasketsRepository, useValue: baskets },
    { provide: LocalEventsRepository, useValue: events },
    { provide: LocalActivityResourcesService, useValue: resources },
    { provide: SessionService, useValue: {} },
    { provide: RouteDelayService, useValue: { waitForRouteDelay: delay } },
    { provide: TRANSPORT_ADAPTERS, deps: [LocalAssetsService],
      useFactory: (local: LocalAssetsService) => ({ reference: () => local }) }
  ] });
  return { api: TestBed.inject(AssetsService), assets, requests, resources, events, baskets, delay };
}

describe('Asset service with local transport', () => {
  it('uses the single batch endpoint for HTTP and preserves individual local results', async () => {
    const { api, assets } = setup();
    const local = vi.spyOn(api as any, 'isLocalRouteEnabled').mockReturnValue(true);
    assets.saveOwnedAssetRequests.mockRejectedValueOnce(new Error('missing'));
    const cards = ['van', 'car'].map(id => ({ ...van, id, description: '' }));
    expect(await api.saveOwnedAssetRequestBatch('me', cards)).toMatchObject([{ status: 'rejected' }, { status: 'fulfilled' }]);
    const batch = vi.fn().mockResolvedValue([]);
    Object.assign((api as any).httpAssetsService, { saveOwnedAssetRequestBatch: batch });
    local.mockReturnValue(false);
    await api.saveOwnedAssetRequestBatch('me', cards);
    expect(batch).toHaveBeenCalledExactlyOnceWith('me', cards);
    expect(assets.saveOwnedAssetRequests).toHaveBeenCalledTimes(2);
  });

  it('scopes detail windows to active events with an accepted viewer and a complete stage', async () => {
    const { api, assets, events } = setup();
    expect(api.peekOwnedAssetsByUser('me')).toEqual([van]);
    expect(api.peekOwnedAssetById('me', 'van')).toBe(van);
    expect(await api.queryOwnedAssetsByUser(' me ')).toEqual([van]);
    expect(assets.queryOwnedAssetsByUser).toHaveBeenCalledWith('me');
    expect(await api.loadOwnedAssetDetailById(' me ', ' van ')).toBe(van);
    const load = () => api.loadOwnedAssetDetailById(' me ', ' van ', scope);
    assets.loadOwnedAssetDetailById.mockResolvedValueOnce(null);
    expect(await load()).toBeNull();
    expect(await api.loadOwnedAssetDetailById('me', 'van', { ...scope, eventId: ' ' })).toBeNull();
    expect(events.queryEventRecordById).not.toHaveBeenCalled();
    const stage = { id: 'stage', startAt: ' a ', endAt: ' b ' };
    const trip = { id: 'trip', status: 'A', subEvents: [stage] };
    for (const event of [null, { ...trip, status: 'T' }, { ...trip, subEvents: [] },
      { ...trip, subEvents: [{ ...stage, startAt: '' }] }, { ...trip, subEvents: [{ ...stage, endAt: ' ' }] }]) {
      events.queryEventRecordById.mockReturnValue(event);
      expect(await load()).toBeNull();
    }
    events.queryEventRecordById.mockReturnValue(trip);
    events.queryAcceptedEventOwnerIdsByUser.mockReturnValueOnce(new Set());
    expect(await load()).toBeNull();
    expect(await load()).toMatchObject({ borrowWindow: { ...scope, startAtIso: 'a', endAtIso: 'b' } });
    expect(assets.loadOwnedAssetDetailById).toHaveBeenLastCalledWith('me', 'van');
  });

  it('skips empty identifiers before selecting a transport', async () => {
    const { api, delay } = setup();
    const blank = { userId: ' ', type: 'Transport' as const, pageSize: 1 };
    expect(await api.queryOwnedAssetsByUser(' ')).toEqual([]);
    expect(await api.queryVisibleAssets(blank)).toEqual([]);
    expect(await api.queryVisibleAssetsPage(blank)).toEqual(empty);
    for (const [userId, assetId] of [['', 'van'], ['me', ' ']]) {
      const query = { userId, assetId, pageSize: 1 };
      expect(await api.loadOwnedAssetDetailById(userId, assetId)).toBeNull();
      expect(await api.loadOccupancyByAssetId(query)).toEqual(empty);
      expect(await api.loadStatByAssetId(query)).toEqual(empty);
    }
    expect(delay).not.toHaveBeenCalled();
  });

  it('queries baskets for the requested page and preserves the mixed checkout result priority', async () => {
    const { api, assets, baskets } = setup();
    const query = { userId: ' me ', type: 'Transport' as const };
    expect(await api.queryVisibleAssets(query)).toEqual([van]);
    expect(assets.queryVisibleAssets).toHaveBeenCalledWith({ ...query, userId: 'me' });
    const results = { van: ['deleted', 'succeeded'], bike: [], truck: ['failed', 'pending'], car: ['deleted'], tent: [null] };
    const items = Object.keys(results).map(id => ({ ...van, id }));
    assets.queryVisibleAssetsPage.mockReturnValue({ ...empty, items, total: items.length });
    baskets.loadBasketsByEvents.mockResolvedValue(new Map(Object.entries(results)
      .map(([id, states]) => [id, { items: states.map(resultState => ({ resultState })) }])));
    expect((await api.queryVisibleAssetsPage({ ...query, pageSize: 0 })).checkoutResultStates)
      .toEqual({ van: 'succeeded', bike: 'pending', truck: 'failed', car: 'deleted', tent: 'pending' });
    expect(baskets.loadBasketsByEvents).toHaveBeenCalledWith('me', Object.keys(results));
    expect(assets.queryVisibleAssetsPage).toHaveBeenCalledWith({ ...query, userId: 'me', pageSize: 1 });
    await api.queryVisibleAssetsPage({ ...query, pageSize: 3.4 });
    expect(assets.queryVisibleAssetsPage).toHaveBeenLastCalledWith({ ...query, userId: 'me', pageSize: 3 });
  });

  it.each(['loadOccupancyByAssetId', 'loadStatByAssetId'] as const)('normalizes %s pages and respects cancellation', async method => {
    const { api, requests, delay } = setup();
    const read = method === 'loadStatByAssetId' ? requests.queryAssetAvailabilityStatRecordPage : requests.queryAssetAvailabilityRecordPage;
    const query = { userId: ' me ', assetId: ' van ', pageSize: 0 };
    expect(await api[method](query)).toEqual({ items: [], total: 7, nextCursor: 'next' });
    expect(read).toHaveBeenCalledWith({ userId: 'me', assetId: 'van', pageSize: 1, page: 0 });
    const controller = new AbortController();
    const options = { signal: controller.signal };
    await api[method]({ ...query, pageSize: 5.3, page: 2.4 }, options);
    expect(read).toHaveBeenLastCalledWith({ userId: 'me', assetId: 'van', pageSize: 5, page: 2 });
    expect(delay).toHaveBeenLastCalledWith('/assets/availability', options.signal, expect.any(String));
    const during = api[method](query, options);
    controller.abort();
    await expect(during).rejects.toMatchObject({ name: 'AbortError' });
    await expect(api[method](query, options)).rejects.toMatchObject({ name: 'AbortError' });
    expect(read).toHaveBeenCalledTimes(3);
  });

  it('only reads the previous membership snapshot when the departing member is the manager', async () => {
    const { api, assets, resources } = setup();
    assets.applyMemberStatusChange.mockResolvedValueOnce(null).mockResolvedValue({ previousStatus: 'accepted', status: 'removed' });
    expect(await api.applyMemberStatusChange(join)).toBeNull();
    expect(resources.peekAssignedAssetManagerUserId).not.toHaveBeenCalled();
    resources.peekAssignedAssetManagerUserId.mockReturnValueOnce('other');
    expect(await api.applyMemberStatusChange(leave)).toMatchObject({ resourceAssignmentRemoved: false });
    expect(assets.peekAssetDetailForMembershipById).not.toHaveBeenCalled();
    assets.applyMemberStatusChange.mockResolvedValueOnce({ previousStatus: 'pending', status: 'removed' });
    expect(await api.applyMemberStatusChange(leave)).toMatchObject({ resourceAssignmentRemoved: false });
    expect(resources.removeAssignedAsset).not.toHaveBeenCalled();
    expect(await api.applyMemberStatusChange(leave)).toMatchObject({ resourceAssignmentRemoved: true });
    expect(resources.removeAssignedAsset).toHaveBeenCalledWith('trip', 'stage', 'van', 'me');
  });

  it('preserves assignments only for an accepted successor in the same event and stage', async () => {
    const { api, assets, resources } = setup();
    const next = { requestKind: 'borrow', status: 'accepted', userId: 'ana', booking: scope };
    const other = [{ ...next, requestKind: 'manual' }, { ...next, status: 'pending' }, { ...next, userId: 'me' },
      { ...next, userId: null, booking: null }, { ...next, booking: { eventId: 'trip' } }];
    assets.applyMemberStatusChange.mockResolvedValue({ previousStatus: 'accepted', status: 'removed' });
    assets.peekAssetDetailForMembershipById.mockReturnValueOnce({ requests: other })
      .mockReturnValueOnce({ requests: [...other, next] });
    expect(await api.applyMemberStatusChange(leave)).toMatchObject({ resourceAssignmentRemoved: true });
    expect(await api.applyMemberStatusChange(leave)).toMatchObject({ resourceAssignmentRemoved: false });
    expect(resources.removeAssignedAsset).toHaveBeenCalledOnce();
    expect(assets.markScopedAssetTakeOverAmount).toHaveBeenCalledExactlyOnceWith('van', 'trip', 'stage', 'me');
  });

  it('requires a successful manager transfer before returning an accepted takeover', async () => {
    const { api, assets, resources } = setup();
    const takeover = { ...join, action: 'take-over' as const };
    const accepted = { status: 'accepted' };
    assets.applyMemberStatusChange.mockResolvedValueOnce({ status: 'pending' }).mockResolvedValue(accepted);
    expect(await api.applyMemberStatusChange(takeover)).toMatchObject({ status: 'pending' });
    expect(await api.applyMemberStatusChange(takeover)).toBeNull();
    resources.transferAssignedAssetManager.mockResolvedValue(true);
    expect(await api.applyMemberStatusChange({ ...takeover, previousManagerUserId: ' ana ' })).toBe(accepted);
    expect(resources.transferAssignedAssetManager).toHaveBeenLastCalledWith('trip', 'stage', 'van', 'ana', 'me');
    expect(assets.peekAssetDetailForMembershipById).not.toHaveBeenCalled();
  });

  it('keeps owner and target ids in the original order for asset writes', async () => {
    const { api, assets } = setup();
    expect(await api.saveOwnedAsset('me', van)).toBe(van);
    expect(assets.saveOwnedAsset).toHaveBeenCalledWith('me', van);
    expect(await api.saveOwnedAssetRequests('me', 'van', [])).toBe(van);
    expect(assets.saveOwnedAssetRequests).toHaveBeenCalledWith('me', 'van', []);
    await api.deleteOwnedAsset('me', 'van');
    expect(assets.deleteOwnedAsset).toHaveBeenCalledWith('me', 'van');
    await api.leaveOwnedAsset('me', 'van');
    expect(assets.leaveOwnedAsset).toHaveBeenCalledWith('me', 'van');
    await api.takeOverOwnedAsset('me', 'van');
    expect(assets.takeOverOwnedAsset).toHaveBeenCalledWith('me', 'van');
    await api.makeAssetManager('me', 'van', 'ana');
    expect(assets.makeAssetManager).toHaveBeenCalledWith('me', 'van', 'ana');
    await api.revokeAssetManager('me', 'van', 'ana');
    expect(assets.revokeAssetManager).toHaveBeenCalledWith('me', 'van', 'ana');
  });
});

describe('Asset ticket routing', () => {
  function tickets() {
    const local = {
      peekTicketCountByUser: vi.fn().mockReturnValue(3), queryTicketPage: vi.fn().mockResolvedValue({items: [], total: 3}),
      syncTickets: vi.fn().mockReturnValue({upserts: [], removedIds: [], total: 3}),
      validateTicket: vi.fn().mockReturnValue({valid: false, reason: 'expired', ticket: null})
    };
    const http = { peekTicketCountByUser: vi.fn().mockReturnValue(7) };
    const delay = vi.fn().mockResolvedValue(undefined);
    TestBed.configureTestingModule({providers: [
      {provide: SessionService, useValue: {}},
      {provide: RouteDelayService, useValue: {waitForRouteDelay: delay}},
      {provide: LocalAssetTicketsRepository, useValue: local},
      {provide: TRANSPORT_ADAPTERS, deps: [LocalAssetTicketsService], useFactory: (service: LocalAssetTicketsService) => ({
        reference: (key: string) => {
          if (key === LOCAL_ADAPTER.ASSET_TICKETS) return service;
          if (key === HTTP_ADAPTER.ASSET_TICKETS) return http;
          throw new Error('Unexpected ticket adapter');
        }
      })}
    ]});
    const api = TestBed.inject(AssetTicketsService);
    const mode = vi.spyOn(api as unknown as {resolveRouteMode(route: string): string}, 'resolveRouteMode').mockReturnValue('local');
    return {api, local, http, delay, mode};
  }

  const query = {userId: 'owner', page: 0, pageSize: 5, order: 'upcoming' as const};
  const request = {...query, limit: 5, knownItems: [], loadedTail: null};

  it('resolves the selected adapter for counts, pages, polling and validation', async () => {
    const {api, local, http, mode, delay} = tickets();
    expect(api.peekTicketCountByUser('owner')).toBe(3);
    expect(await api.queryTicketPage(query)).toEqual({items: [], total: 3});
    expect(await api.syncTickets(request)).toMatchObject({total: 3});
    expect(await api.syncTickets(request, new AbortController().signal)).toMatchObject({total: 3});
    expect(await api.validateTicket({userId: 'owner', code: 'code'})).toMatchObject({reason: 'expired'});
    expect(local.validateTicket).toHaveBeenCalledWith({userId: 'owner', code: 'code'});
    expect(delay).toHaveBeenCalledTimes(4);
    expect(delay.mock.calls[3][0]).toBe('/assets/tickets/validate');
    mode.mockReturnValue('http');
    expect(api.peekTicketCountByUser('owner')).toBe(7);
    expect(http.peekTicketCountByUser).toHaveBeenCalledWith('owner');
    expect(mode.mock.calls.every(args => args[0] === '/assets/tickets')).toBe(true);
  });

  it('does not start local ticket work after cancellation or validate before the delay ends', async () => {
    const {api, local, delay} = tickets();
    await expect(api.syncTickets(request, AbortSignal.abort())).rejects.toMatchObject({name: 'AbortError'});
    expect(local.syncTickets).not.toHaveBeenCalled();
    delay.mockRejectedValueOnce(new Error('offline'));
    await expect(api.validateTicket({userId: 'owner', code: 'code'})).rejects.toThrow('offline');
    expect(local.validateTicket).not.toHaveBeenCalled();
  });
});
