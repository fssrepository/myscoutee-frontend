import { TestBed } from '@angular/core/testing';
import { HttpClient } from '@angular/common/http';
import { NEVER, of, throwError } from 'rxjs';
import { vi } from 'vitest';
import { HttpRatesService } from './rates.service';
import { RateOutboxRepository } from '../../../base/repositories/affinity/rate-outbox.repository';
import { BaseUserRatesMapper } from '../../../base/mappers/affinity/rate.mapper';
import type { ActivityRateDTO } from '../../../contracts/common/activity.interface';

describe('HTTP campaign rating context', () => {
  afterEach(() => TestBed.resetTestingModule());
  it('uses only page requests and falls back to loaded rows only on a failed request', async () => {
    const row = { mode: 'individual', direction: 'given', happenedAt: '2026-10-01', scoreGiven: 7 };
    const rateCounters = { regular: { 'individual-given': 2 }, social: {} };
    const get = vi.fn()
      .mockReturnValueOnce(of({ items: [{ ...row, id: 'a' }], total: 2, nextCursor: 'a', rateCounters }))
      .mockReturnValueOnce(of({ items: [{ ...row, id: 'b' }], total: 2 }))
      .mockReturnValueOnce(throwError(() => new Error('offline')))
      .mockReturnValueOnce(of({ items: [], total: 0 }));
    TestBed.configureTestingModule({ providers: [
      { provide: HttpClient, useValue: { get } },
      { provide: RateOutboxRepository, useValue: { queryPendingUserRatesOutbox: () => [], queryPendingUserRateRecords: () => [] } }
    ] });
    const rates = TestBed.inject(HttpRatesService);
    const first = await rates.queryActivitiesRatePage('owner', { page: 0, pageSize: 1 });
    expect(first.rateCounters).toEqual(rateCounters);
    await rates.queryActivitiesRatePage('owner', { page: 1, pageSize: 1, cursor: first.nextCursor });
    expect(get.mock.calls[1][1].params.get('cursor')).toBe('a');
    const offline = await rates.queryActivitiesRatePage('owner', { page: 0, pageSize: 10 });
    expect(offline.items.map(item => item.id).sort()).toEqual(['a', 'b']);
    expect((await rates.queryActivitiesRatePage('owner', { page: 0, pageSize: 10 })).items).toEqual([]);
    expect(rates.peekRateItemsByUser('owner')).toEqual([]);
    expect(get).toHaveBeenCalledTimes(4);
    expect(get.mock.calls.every(([url]) => url.endsWith('/activities/rates/page'))).toBe(true);
  });
  it('keeps aggregate and campaign editor rows separate and includes the campaign on a reply', async () => {
    const make = (campaignId: string | null): ActivityRateDTO => ({
      id: `game-card:organizer:member${campaignId ? `:campaign:${campaignId}` : ''}`,
      userId: 'member', campaignId, mode: 'individual', direction: 'received',
      eventName: '', scoreGiven: 0, scoreReceived: campaignId ? 6 : 8, happenedAt: '2026-10-01T10:00:00Z', met: false
    });
    const get = vi.fn((url: string, options: { params: { get(key: string): string | null } }) => {
      const row = make(options.params.get('campaignId'));
      return of(url.endsWith('/page') ? { items: [row], total: 1, nextCursor: null } : [row]);
    });
    TestBed.configureTestingModule({ providers: [
      { provide: HttpClient, useValue: { get } },
      { provide: RateOutboxRepository, useValue: { queryPendingUserRatesOutbox: () => [], queryPendingUserRateRecords: () => [] } }
    ] });
    const rates = TestBed.inject(HttpRatesService);
    await rates.queryRateItemsByUser('organizer');
    const page = await rates.queryActivitiesRatePage('organizer', { page: 0, pageSize: 10,
      filters: { campaignId: 'idea-one', rateFilter: 'individual-received' } });
    const editorRow = rates.peekRateItemsByUser('organizer', 'idea-one').find(row => row.id === page.items[0].id)!;
    expect(get).toHaveBeenCalledTimes(2);
    expect(get.mock.calls[1][0]).toMatch(/\/activities\/rates\/page$/);
    expect(editorRow.scoreReceived).toBe(6);
    expect(rates.peekRateItemsByUser('organizer')[0].scoreReceived).toBe(8);
    const reply = BaseUserRatesMapper.toRecord({ kind: 'activity-rate', ownerUserId: 'organizer', rating: 9,
      item: { ...editorRow, scoreGiven: 9, direction: 'mutual' } });
    expect(reply?.campaignId).toBe('idea-one');
    expect(reply?.ownerUserId).toBe('organizer');
    expect(BaseUserRatesMapper.toSyncPayload(reply!)?.campaignId).toBe('idea-one');
  });
});

describe('received pair outbox', () => {
  afterEach(() => TestBed.resetTestingModule());
  it('shows the single vote before and after the batch acknowledgement without posting the suggestion', async () => {
    const pair: ActivityRateDTO = { id: 'pair-received:a:b', userId: 'b', mode: 'pair', direction: 'received',
      ratingDomain: 'dating-pair', scoreGiven: 0, scoreReceived: 7.5, happenedAt: '2026-01-01', eventName: 'Pair rate' };
    const vote = BaseUserRatesMapper.toRecord({ kind: 'activity-rate', ownerUserId: 'a', item: pair, rating: 9 })!;
    const post = vi.fn(() => of({ syncedRateIds: [vote.id], failedRateIds: [] }));
    let pending = false;
    TestBed.configureTestingModule({ providers: [
      { provide: HttpClient, useValue: { get: () => of({ items: [pair], total: 1 }), post } },
      { provide: RateOutboxRepository, useValue: {
        queryPendingUserRatesOutbox: () => pending ? [{ payload: vote }] : [],
        queryPendingUserRateRecords: () => pending ? [vote] : [],
        applyUserRatesSyncResult: () => { pending = false; }
      } }
    ] });
    const rates = TestBed.inject(HttpRatesService);
    await rates.queryActivitiesRatePage('a', { page: 0, pageSize: 10, filters: { rateFilter: 'pair-received' } });
    pending = true;
    const expected = [expect.objectContaining({ id: 'game-card:a:b', mode: 'individual', direction: 'given',
      scoreGiven: 9, scoreReceived: 0 })];
    expect(rates.peekRateItemsByUser('a')).toEqual(expected);
    expect(post).not.toHaveBeenCalled();
    await rates.flushPendingUserRatesOutboxBatch();
    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith(expect.stringContaining('/user-rates/sync'), {
      rates: [expect.objectContaining({ id: 'game-card:a:b', mode: 'single', fromUserId: 'a', toUserId: 'b' })]
    });
    expect(rates.peekRateItemsByUser('a')).toEqual(expected);
  });
});

describe('HTTP rating recovery', () => {
  const row: ActivityRateDTO = { id: 'one', mode: 'individual', direction: 'given', userId: 'peer',
    eventName: 'Event', scoreGiven: 7, scoreReceived: 0, happenedAt: '2026-02-01' };
  const vote = BaseUserRatesMapper.toRecord('owner', row);

  function setup() {
    const get = vi.fn(), post = vi.fn();
    const outbox = {
      queryPendingUserRatesOutbox: vi.fn().mockReturnValue([]),
      queryPendingUserRateRecords: vi.fn().mockReturnValue([]),
      applyUserRatesSyncResult: vi.fn()
    };
    TestBed.configureTestingModule({ providers: [
      { provide: HttpClient, useValue: { get, post } },
      { provide: RateOutboxRepository, useValue: outbox }
    ] });
    return { rates: TestBed.inject(HttpRatesService), get, post, outbox };
  }

  afterEach(() => TestBed.resetTestingModule());

  it('keeps cached results separate from edits and replaces only the current viewer’s pending votes', async () => {
    const { rates, get, outbox } = setup();
    expect(await rates.queryRateItemsByUser(' ')).toEqual([]);
    expect(rates.peekRateItemsByUser(' ')).toEqual([]);
    expect(get).not.toHaveBeenCalled();
    get.mockReturnValueOnce(of([row, { ...row, id: ' ' }])).mockReturnValueOnce(throwError(() => new Error('offline')));
    const loaded = await rates.queryRateItemsByUser(' owner ');
    loaded[0].scoreGiven = 1;
    expect(rates.peekRateItemsByUser('owner')).toEqual([row]);
    outbox.queryPendingUserRateRecords.mockReturnValue([
      { ...vote, scoreGiven: 9 }, { ...vote, ownerUserId: 'another', scoreGiven: 4 },
      { ...vote, campaignId: 'campaign', scoreGiven: 5 }, { ...vote, displayDirection: undefined }
    ]);
    expect(await rates.queryRateItemsByUser('owner')).toMatchObject([{ id: 'one', scoreGiven: 9 }]);
    outbox.queryPendingUserRateRecords.mockReturnValue([]);
    get.mockReturnValueOnce(of(null));
    expect(await rates.queryRateItemsByUser('owner')).toEqual([]);
    expect(rates.peekRateItemsByUser('owner')).toEqual([]);
  });

  it('pages only cached social rows within the inclusive range when offline', async () => {
    const { rates, get } = setup();
    const social = { ...row, socialContext: 'friends-in-common' };
    const items = ['2026-01-31', '2026-02-01', '2026-02-02', '2026-02-03'].map((happenedAt, i) =>
      ({ ...social, happenedAt, id: 'item-' + i }));
    get.mockReturnValueOnce(of([...items, row])).mockReturnValue(throwError(() => new Error('offline')));
    await rates.queryRateItemsByUser('owner');
    const query = { page: 0, pageSize: 1, rangeStart: '2026-02-01', rangeEnd: '2026-02-02',
      filters: { rateSocialBadgeEnabled: true } };
    const first = await rates.queryActivitiesRatePage('owner', query);
    expect(first).toMatchObject({ items: [items[2]], nextCursor: 'item-2', total: 2 });
    const params = get.mock.calls[1][1].params;
    expect(params.get('rangeStartIso')).toBe(query.rangeStart);
    expect(params.get('rangeEndIso')).toBe(query.rangeEnd);
    expect(params.get('socialBadgeEnabled')).toBe('true');
    for (const cursor of [first.nextCursor, JSON.stringify({ id: ' item-2 ' })]) {
      const last = await rates.queryActivitiesRatePage('owner', { ...query, cursor });
      expect(last).toMatchObject({ items: [items[1]], nextCursor: null, total: 2 });
    }
    expect((await rates.queryActivitiesRatePage('owner', { ...query, filters: {} })).items).toEqual([row]);
  });

  it('normalizes counters and clones users without sharing the transport response', async () => {
    const { rates, get } = setup();
    const user = { id: 'peer', images: ['original'], languages: ['en'] };
    get.mockReturnValueOnce(of({ users: [user], total: 3.8, nextCursor: ' next ', gameCounter: -1 }))
      .mockReturnValueOnce(of(null));
    const query = { page: 0, pageSize: 10 };
    const page = await rates.queryActivitiesRatePage('owner', query);
    expect(page).toMatchObject({ total: 3, items: [], nextCursor: 'next', gameCounter: 0, users: [{ id: 'peer' }] });
    expect(page.users?.[0].images).not.toBe(user.images);
    expect(await rates.queryActivitiesRatePage('owner', query)).toMatchObject({ total: 0, items: [], users: [], nextCursor: null });
  });

  it('propagates cancellation before a page, during flush and during a request without serving stale rows', async () => {
    const { rates, get } = setup();
    const query = { page: 0, pageSize: 10 };
    const controller = new AbortController();
    const pending = rates.queryActivitiesRatePage('owner', query, controller.signal);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    await expect(rates.queryActivitiesRatePage('owner', query, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect(get).not.toHaveBeenCalled();
    get.mockReturnValue(NEVER);
    const next = new AbortController();
    const page = rates.queryActivitiesRatePage('owner', query, next.signal);
    await Promise.resolve();
    expect(get).toHaveBeenCalledOnce();
    next.abort();
    await expect(page).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('never sends materialized averages and deduplicates rejected source ids', async () => {
    const { rates, post, outbox } = setup();
    const invalid = { payload: { ...vote, aggregated: true } };
    const batch = [invalid, invalid];
    outbox.queryPendingUserRatesOutbox.mockReturnValue(batch);
    await rates.flushPendingUserRatesOutboxBatch();
    expect(post).not.toHaveBeenCalled();
    expect(outbox.applyUserRatesSyncResult).toHaveBeenCalledExactlyOnceWith(batch, {
      syncedRateIds: [], failedRateIds: [vote.id], error: 'No valid user rates to sync'
    });
  });

  it('distinguishes transport failure, an empty reply and partial acknowledgements', async () => {
    const { rates, post, outbox } = setup();
    const batch = [{ payload: vote }, { payload: { ...vote, id: 'invalid', toUserId: vote.fromUserId } }];
    outbox.queryPendingUserRatesOutbox.mockReturnValue(batch);
    post.mockReturnValueOnce(throwError(() => new Error('offline'))).mockReturnValueOnce(of(null))
      .mockReturnValueOnce(of({ syncedRateIds: [' one ', ' '], failedRateIds: [' invalid ', ''] }));
    for (const error of ['User rates sync request failed', 'Empty sync response']) {
      await rates.flushPendingUserRatesOutboxBatch(2);
      expect(outbox.applyUserRatesSyncResult).toHaveBeenLastCalledWith(batch, {
        syncedRateIds: [], failedRateIds: ['one', 'invalid'], error
      });
    }
    await rates.flushPendingUserRatesOutboxBatch(2);
    expect(outbox.applyUserRatesSyncResult).toHaveBeenLastCalledWith(batch, {
      syncedRateIds: ['one'], failedRateIds: ['invalid'], error: null
    });
    for (const [, body] of post.mock.calls) expect(body.rates).toMatchObject([{ id: 'one' }]);
  });
});
