import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { HttpClient, provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { EMPTY } from 'rxjs';
import { RouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/route-delay.service';
import { environment } from '../../../../../../environments/environment';
import type { AssetDTO } from '../../../contracts';
import { HttpAssetsService } from './assets.service';

describe('HTTP asset lookup by ID', () => {
  function setup() {
    const http = { get: vi.fn(), post: vi.fn() };
    TestBed.configureTestingModule({ providers: [
      { provide: HttpClient, useValue: http }, { provide: RouteDelayService, useValue: {} }
    ] });
    return { api: TestBed.inject(HttpAssetsService), http };
  }

  it('only reads the selected card, scopes ownership and preserves order on replacement and removal', async () => {
    const { api, http } = setup();
    const card = (id: string) => ({ id, title: id, requests: [] } as unknown as AssetDTO);
    api['cacheCards']('member', Array.from({ length: 300 }, (_, i) => card(String(i))));
    const readList = vi.spyOn(api, 'peekOwnedAssetsByUser');
    const copy = api.peekOwnedAssetById(' member ', ' 299 ')!;
    copy.title = 'changed';
    expect(api.peekOwnedAssetById('member', '299')?.title).toBe('299');
    expect(api.peekOwnedAssetById('another', '299')).toBeNull();
    api['cacheCard']('member', { ...card('1'), title: 'updated' });
    api['cacheCard']('member', card('new'));
    http.post.mockReturnValue({ toPromise: async () => null });
    await api.deleteOwnedAsset('member', '0');
    expect(api.peekOwnedAssetById('member', '0')).toBeNull();
    expect(readList).not.toHaveBeenCalled();
    expect(api.peekOwnedAssetsByUser('member').slice(0, 3).map(row => row.title)).toEqual(['new', 'updated', '2']);
    expect(http.get).not.toHaveBeenCalled();
  });

  it('uses the default API route and preserves an aborted page request', async () => {
    const original = environment.apiBaseUrl;
    try {
      Object.assign(environment, { apiBaseUrl: undefined });
      const { api, http } = setup();
      const aborted = Object.assign(new Error('cancelled'), { name: 'AbortError' });
      http.get.mockReturnValue({ toPromise: async () => { throw aborted; } });
      await expect(api.queryVisibleAssetsPage({ userId: 'u', type: 'Transport', pageSize: 1 })).rejects.toBe(aborted);
      expect(http.get).toHaveBeenCalledWith('/api/assets/explore', expect.anything());
    } finally {
      environment.apiBaseUrl = original;
    }
  });

  it('uses the single detail endpoint for a missing asset', async () => {
    const { api, http } = setup();
    http.get.mockReturnValue({ toPromise: async () => null });
    expect(await api.loadOwnedAssetDetailById('member', 'missing')).toBeNull();
    expect(http.get).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/assets\/missing$/), expect.anything());
  });
});

describe('HTTP asset responses', () => {
  let api: HttpAssetsService;
  let http: HttpTestingController;
  const van: AssetDTO = { id: 'van', type: 'Transport', title: 'Van', subtitle: 'Blue', description: ' Van ',
    city: 'Oslo', quantity: 1, capacityTotal: 4, imageUrl: '', requests: [] };
  const detail = { id: 'van', type: 'Transport', details: ' Covered ', requests: [] } as any;
  const query = { userId: ' user ', assetId: ' van ', pageSize: 10 };
  const empty = { items: [], total: 0, nextCursor: null };
  const request = (path: string) => http.expectOne(req => req.url.endsWith('/assets' + path));
  const fail = (path: string) => request(path).flush('offline', { status: 503, statusText: 'Offline' });

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(),
      { provide: RouteDelayService, useValue: { withRequestTimeout: (_: string, value: Promise<unknown>) => value } }
    ] });
    api = TestBed.inject(HttpAssetsService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('sends one reservation batch and only caches matching results', async () => {
    const cards = [van, { ...van, id: 'bike' }, { ...van, id: 'bus' }];
    const save = api.saveOwnedAssetRequestBatch(' user ', cards);
    const call = request('/requests');
    expect(call.request.params.get('batch')).toBe('true');
    expect(call.request.body).toEqual(cards.map(card => ({ userId: 'user', assetId: card.id, requests: [] })));
    call.flush([van, null, { ...van, id: 'other' }]);
    expect(await save).toMatchObject([{ status: 'fulfilled', value: { id: 'van' } }, { status: 'rejected' }, { status: 'rejected' }]);
    expect(api.peekOwnedAssetById('user', 'other')).toBeNull();
    const empty = api.saveOwnedAssetRequestBatch('user', cards);
    request('/requests').flush(null);
    expect((await empty).every(item => item.status === 'rejected')).toBe(true);
  });

  it('coalesces reads, isolates returned data, and gives every waiting viewer the same offline fallback', async () => {
    const read = () => api.queryOwnedAssetsByUser(' user ');
    const first = read();
    const second = read();
    request('').flush([van, null, { id: 'bad' }, { ...van, id: 'car', visibility: 'Friends only' }]);
    const [a, b] = await Promise.all([first, second]);
    a[0].title = 'mutated';
    expect(b.map(item => item.id)).toEqual(['van', 'car']);
    expect(b[0].title).not.toBe(a[0].title);
    const one = read();
    const two = read();
    fail('');
    expect(await one).toEqual(b);
    expect(await two).toEqual(b);
    const retry = read();
    request('').flush(null);
    expect(await retry).toEqual([]);
  });

  it('does not use inherited property names as in-flight requests', async () => {
    const result = api.queryOwnedAssetsByUser('constructor');
    request('').flush([van]);
    expect(await result).toMatchObject([{ id: 'van' }]);
    expect(api.peekOwnedAssetsByUser('other')).toEqual([]);
  });

  it('rejects details for another asset before changing the cache', async () => {
    const load = () => api.loadOwnedAssetDetailById('user', 'van');
    const wrong = load();
    request('/van').flush({ ...detail, id: 'car' });
    expect(await wrong).toBeNull();
    expect(api.peekOwnedAssetById('user', 'car')).toBeNull();
    const bad = load();
    request('/van').flush({ id: 'van', type: 'unknown' });
    expect(await bad).toBeNull();
    const offline = load();
    fail('/van');
    expect(await offline).toBeNull();
  });

  it('normalizes a scoped booking once and returns a detail independent of its cached summary', async () => {
    const booking = { eventId: ' trip ', eventTitle: 'Trip', subEventId: 'stage', subEventTitle: 'Hike',
      slotKey: 's', slotLabel: 'Morning', timeframe: '10-11', startAtIso: 'a', endAtIso: 'b', quantity: 2.9,
      totalAmount: 12, previousTotalAmount: 10, currency: ' EUR ', paymentSessionId: 'payment',
      inventoryApplied: true, acceptedPolicyIds: [' terms ', '', null] };
    const normalize = vi.spyOn(api as any, 'normalizeRequests');
    const result = api.loadOwnedAssetDetailById(' user ', ' van ', { eventId: ' trip ', subEventId: ' stage ' });
    const incoming = request('/van');
    expect(incoming.request.params.get('eventId')).toBe('trip');
    expect(incoming.request.params.get('subEventId')).toBe('stage');
    incoming.flush({ ...detail, id: ' van ', visibility: 'Invitation only', requests: [
      { id: 'first', booking, menuActions: ['remove'] }, { id: 'second', booking: {} }, { id: 'last' }, { id: '' }
    ] });
    const loaded = (await result)!;
    expect(normalize).toHaveBeenCalledOnce();
    expect(loaded.requests).toMatchObject([{ booking: { eventId: 'trip', quantity: 2, currency: 'EUR', acceptedPolicyIds: ['terms'] } },
      { booking: { paymentSessionId: null, acceptedPolicyIds: [] } }, { booking: null }]);
    loaded.requests[0].booking!.acceptedPolicyIds!.push('edit');
    loaded.requests[0].menuActions!.push('accept');
    const copy = api.peekOwnedAssetById('user', 'van')!;
    expect(copy.requests[0].booking?.acceptedPolicyIds).toEqual(['terms']);
    expect(copy.requests[0].menuActions).toEqual(['remove']);
    copy.requests[0].menuActions!.pop();
    expect(api.peekOwnedAssetById('user', 'van')?.requests[0].menuActions).toEqual(['remove']);
  });

  it('uses the menu contract for a manager row and drops unknown actions and malformed rows', async () => {
    const result = api.loadOccupancyByAssetId({ ...query, dateIso: ' 2030-07-14 ' });
    const incoming = request('/van/availability');
    expect(incoming.request.params.get('dateIso')).toBe('2030-07-14');
    const row = { id: 'row', assetId: 'van', status: 'accepted', requestKind: 'invite', title: ' Guest ',
      ownerUserId: 'owner', userId: 'guest', dateIso: 'd', startAtIso: 'start', endAtIso: 'end', subtitle: 'sub',
      detail: 'info', scheduleLabel: 'time', avatarInitials: 'AB', avatarUrl: 'image', gender: 'woman',
      quantity: 2, occupied: 3, capacity: 4, remaining: 1, pendingCount: 1, pendingQuantity: 2,
      eventId: 'event', eventTitle: 'Trip', subEventId: 'stage', subEventTitle: 'Hike', subEventStartAtIso: 'a',
      subEventEndAtIso: 'b', menuActions: ['remove', 'revokeManager', 'unknown'] };
    incoming.flush({ items: [null, { id: 'bad' }, row, { id: '2', assetId: 'van' },
      { ...row, id: '3', status: 'assigned', isManager: true, requestKind: 'manual' }], total: 17, nextCursor: 'next' });
    expect(await result).toMatchObject({ items: [
      { title: 'Guest', isManager: true, menuActions: ['remove', 'revokeManager'] },
      { isManager: false, status: 'pending', menuActions: [] },
      { status: 'assigned', requestKind: 'manual' }
    ], total: 17, nextCursor: 'next' });
  });

  it('passes availability filters and handles empty, partial and paged stats', async () => {
    const load = () => api.loadStatByAssetId({ ...query, rangeStart: 'a', rangeEnd: 'b',
      order: 'later', filter: 'all', cursor: ' next ', page: 2, pageSize: 0 });
    const result = load();
    const incoming = request('/van/availability/stats');
    expect(incoming.request.params.get('cursor')).toBe('next');
    expect(incoming.request.params.get('dateIso')).toBeNull();
    const row = { id: 's', assetId: 'van', dateIso: '2030-07-14' };
    incoming.flush({ items: [null, { id: 'no-asset' }, { id: 'bad', assetId: 'van' }, row, { ...row, id: '2',
      ownerUserId: 'u', startAtIso: 'a', endAtIso: 'b', occupied: 1, capacity: 2, pendingCount: 1,
      pendingQuantity: 3, itemCount: 2 }], total: 5, nextCursor: 'next' });
    expect(await result).toMatchObject({ items: [{ id: 's', capacity: 0 }, { itemCount: 2 }], total: 5, nextCursor: 'next' });
    const noStats = load();
    request('/van/availability/stats').flush(null);
    expect(await noStats).toEqual(empty);
    const noRows = api.loadOccupancyByAssetId(query);
    request('/van/availability').flush(null);
    expect(await noRows).toEqual(empty);
  });

  it('propagates cancellation and gives empty pages for network failures', async () => {
    const controller = new AbortController();
    const result = api.loadOccupancyByAssetId(query, { signal: controller.signal });
    const incoming = request('/van/availability');
    controller.abort();
    await expect(result).rejects.toMatchObject({ name: 'AbortError' });
    expect(incoming.cancelled).toBe(true);
    await expect(api.loadStatByAssetId(query, { signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' });
    const failed = api.loadOccupancyByAssetId(query);
    fail('/van/availability');
    expect(await failed).toEqual(empty);
    const failedStats = api.loadStatByAssetId(query);
    fail('/van/availability/stats');
    expect(await failedStats).toEqual(empty);
  });

  it('accepts a legacy card with no request list or description', async () => {
    const page = api.queryOwnedAssetsByUser('user');
    request('').flush([{ id: 'old', type: 'Transport' }]);
    expect(await page).toMatchObject([{ id: 'old', description: '', requests: [] }]);
  });

  it('does not send reads or writes without an owner, asset or manager', async () => {
    const blank = { userId: ' ', type: 'Transport' as const, assetId: '', pageSize: 1 };
    expect(api.peekOwnedAssetsByUser('')).toEqual([]);
    expect(api.peekOwnedAssetById('user', '')).toBeNull();
    expect(await api.queryOwnedAssetsByUser('')).toEqual([]);
    expect(await api.queryVisibleAssets(blank)).toEqual([]);
    expect(await api.queryVisibleAssetsPage(blank)).toEqual(empty);
    await expect(api.saveOwnedAsset('', detail)).rejects.toThrow('valid asset');
    await expect(api.saveOwnedAsset('u', { ...detail, id: '' })).rejects.toThrow('valid asset');
    for (const [user, id] of [['', 'asset'], ['user', ' ']]) {
      const invalid = { ...query, userId: user, assetId: id };
      expect(await api.loadOccupancyByAssetId(invalid)).toEqual(empty);
      expect(await api.loadStatByAssetId(invalid)).toEqual(empty);
      expect(await api.loadOwnedAssetDetailById(user, id)).toBeNull();
      await expect(api.saveOwnedAssetRequests(user, id, [])).rejects.toThrow('valid asset');
      expect(await api.leaveOwnedAsset(user, id)).toBeNull();
      expect(await api.takeOverOwnedAsset(user, id)).toBeNull();
      await api.deleteOwnedAsset(user, id);
    }
  });

  it('reads legacy and cursor pages with filters, totals, checkout state and normalized page bounds', async () => {
    const filter = { userId: ' user ', type: 'Transport' as const, category: 'Car' as const,
      startAtIso: ' a ', endAtIso: ' b ', pageSize: 3, page: 2, order: 'lowest-price' as const, cursor: ' next ' };
    const first = api.queryVisibleAssetsPage({ type: 'Transport', userId: 'u', pageSize: 0 });
    const firstRequest = request('/explore');
    expect(firstRequest.request.params.get('pageSize')).toBe('1');
    firstRequest.flush([van]);
    expect(await first).toMatchObject({ items: [{ id: 'van' }], total: 1 });
    const later = api.queryVisibleAssetsPage(filter);
    const page = request('/explore');
    expect(page.request.params.get('cursor')).toBe('next');
    expect(page.request.params.get('order')).toBe('lowest-price');
    page.flush({ items: [{ ...van, visibility: 'Invitation only', metrics: { pendingItems: 2.7 } }], total: 18.5, nextCursor: 'more', checkoutResultStates: { van: 'confirmed' } });
    expect(await later).toMatchObject({ items: [{ visibility: 'Invitation only', metrics: { pendingItems: 2 } }],
      total: 18, nextCursor: 'more', checkoutResultStates: { van: 'confirmed' } });
    const missing = api.queryVisibleAssetsPage(filter);
    request('/explore').flush(null);
    expect(await missing).toEqual(empty);
    const all = api.queryVisibleAssets(filter);
    request('/explore').flush([van]);
    expect(await all).toMatchObject([{ id: 'van' }]);
    const noFilter = api.queryVisibleAssets({ userId: 'user', type: 'Transport' });
    request('/explore').flush(null);
    expect(await noFilter).toEqual([]);
    const offline = api.queryVisibleAssets(filter);
    fail('/explore');
    expect(await offline).toEqual([]);
    const retry = api.queryVisibleAssetsPage(filter);
    fail('/explore');
    expect(await retry).toEqual(empty);
  });

  it('saves normalized details, checks request response identity and only caches confirmed writes', async () => {
    const upsert = api.saveOwnedAsset(' user ', { ...detail, visibility: 'Friends only' });
    const save = request('/upsert');
    expect(save.request.body).toMatchObject({ userId: 'user', asset: { id: 'van', details: 'Covered' } });
    save.flush({ ...van, title: 'Saved' });
    (await upsert).title = 'mutated';
    expect(api.peekOwnedAssetById('user', 'van')?.title).toBe('Saved');
    const invalid = api.saveOwnedAsset('user', detail);
    request('/upsert').flush(null);
    await expect(invalid).rejects.toThrow('not accepted');
    const mismatch = api.saveOwnedAssetRequests('user', 'van', []);
    request('/requests').flush({ ...van, id: 'other' });
    await expect(mismatch).rejects.toThrow('not accepted');
    expect(api.peekOwnedAssetById('user', 'other')).toBeNull();
    const update = api.saveOwnedAssetRequests('user', 'van', []);
    request('/requests').flush({ ...van, requests: [{ id: 'r' }] });
    expect((await update).requests).toMatchObject([{ id: 'r' }]);
    const remove = api.deleteOwnedAsset(' user ', ' van ');
    fail('/delete');
    await expect(remove).rejects.toBeDefined();
    expect(api.peekOwnedAssetById('user', 'van')).toMatchObject({ id: 'van' });
    const retry = api.deleteOwnedAsset('user', 'van');
    expect(api.peekOwnedAssetById('user', 'van')).not.toBeNull();
    request('/delete').flush(null);
    await retry;
    expect(api.peekOwnedAssetsByUser('user')).toEqual([]);
  });

  it('returns an empty availability page when the HTTP stream completes without a response', async () => {
    vi.spyOn(TestBed.inject(HttpClient), 'get').mockReturnValue(EMPTY);
    expect(await api.loadOccupancyByAssetId(query)).toEqual(empty);
  });

  it('checks asset, event, stage and actor before forwarding counter and payment changes', async () => {
    const change = { assetId: 'van', eventId: 'trip', subEventId: 'stage', actorUserId: 'me', action: 'join' as const };
    for (const key of ['assetId', 'eventId', 'subEventId', 'actorUserId']) {
      expect(await api.applyMemberStatusChange({ ...change, [key]: ' ' })).toBeNull();
    }
    const response = { ...change, userId: 'me', status: 'pending' };
    const submit = (body: object | null) => {
      const call = api.applyMemberStatusChange(change);
      request('/members/action').flush(body);
      return call;
    };
    expect(await submit(null)).toBeNull();
    for (const key of ['assetId', 'eventId', 'subEventId', 'userId', 'status']) {
      expect(await submit({ ...response, [key]: 'wrong' })).toBeNull();
    }
    expect(await submit(response)).toMatchObject({ acceptedMemberDelta: 0, pendingMemberDelta: 0, paymentTotals: null });
    expect(await submit({ ...response, previousStatus: 'bad', paymentTotals: {} })).toMatchObject({
      previousStatus: null, paymentTotals: { outgoing: {}, incoming: {}, all: {} }
    });
    const totals = { outgoing: { EUR: 9 }, incoming: { EUR: 4 }, all: { EUR: 13 } };
    expect(await submit({ ...response, previousStatus: 'accepted', resourceAssignmentRemoved: true,
      paymentTotals: totals, acceptedMemberDelta: -1.5, pendingMemberDelta: 1 })).toMatchObject({
      previousStatus: 'accepted', resourceAssignmentRemoved: true, paymentTotals: totals,
      acceptedMemberDelta: -1, pendingMemberDelta: 1
    });
  });

  it.each([['makeAssetManager', '/make-manager'], ['revokeAssetManager', '/revoke-manager']] as const)(
    'validates the target and the returned asset for %s', async (method, path) => {
      for (const [user, id, target] of [['', 'van', 'bob'], ['user', '', 'bob'], ['user', 'van', '']]) {
        expect(await api[method](user, id, target)).toBeNull();
      }
      const change = () => api[method](' user ', ' van ', ' bob ');
      const wrong = change();
      request(path).flush({ ...van, id: 'other' });
      expect(await wrong).toBeNull();
      const offline = change();
      fail(path);
      expect(await offline).toBeNull();
      const valid = change();
      const post = request(path);
      expect(post.request.body).toEqual({ userId: 'user', assetId: 'van', targetUserId: 'bob' });
      post.flush(van);
      expect(await valid).toMatchObject({ id: 'van' });
      expect(api.peekOwnedAssetsByUser('user').map(item => item.id)).toEqual(['van']);
    }
  );

  it('only changes cached ownership after a matching, successful takeover or release', async () => {
    const take = () => api.takeOverOwnedAsset('user', 'van');
    const leave = () => api.leaveOwnedAsset('user', 'van');
    const other = take();
    request('/take-over').flush({ ...van, id: 'other' });
    expect(await other).toBeNull();
    const saved = take();
    request('/take-over').flush(van);
    expect(await saved).toMatchObject({ id: 'van' });
    const retry = take();
    fail('/take-over');
    await expect(retry).resolves.toBeNull();
    const awaitingOwner = { ...van, ownerUserId: 'original', status: 'UR', ownerReleasedAtIso: '2026-01-01' };
    api['cacheCard']('user', awaitingOwner);
    const denied = take();
    expect(api.peekOwnedAssetById('user', 'van')?.status).toBe('UR');
    request('/take-over').flush(null, { status: 403, statusText: 'Forbidden' });
    await expect(denied).resolves.toBeNull();
    const stale = take();
    request('/take-over').flush(awaitingOwner);
    await expect(stale).resolves.toBeNull();
    const wrong = take();
    request('/take-over').flush({ ...van, id: 'wrong' });
    await expect(wrong).resolves.toBeNull();
    expect(api.peekOwnedAssetById('user', 'van')).toMatchObject({ status: 'UR', ownerUserId: 'original' });
    const rejected = leave();
    request('/leave-ownership').flush(van);
    expect(await rejected).toBeNull();
    const failed = leave();
    fail('/leave-ownership');
    expect(await failed).toBeNull();
    const mismatch = leave();
    request('/leave-ownership').flush({ ...van, id: 'other', status: 'under-review' });
    expect(await mismatch).toBeNull();
    expect(api.peekOwnedAssetById('user', 'van')).not.toBeNull();
    const released = leave();
    request('/leave-ownership').flush({ ...van, status: 'under-review' });
    expect(await released).toMatchObject({ status: 'UR' });
    expect(api.peekOwnedAssetById('user', 'van')).toBeNull();
  });
});
