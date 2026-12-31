import { HttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';

import { environment } from '../../../../../../environments/environment';
import { AssetTicketBuilder } from '../../../base/builders/assets/asset-ticket.builder';
import type { AssetTicketDTO } from '../../../contracts/assets/asset.interface';
import { TicketOfflineCacheService } from '../../../base/services/platform/ticket-offline-cache.service';
import { HttpAssetTicketsService } from './asset-tickets.service';

describe('HttpAssetTicketsService', () => {
  const get = vi.fn();
  const post = vi.fn();
  const writeTicketPage = vi.fn();
  const readTicketPage = vi.fn();

  beforeEach(() => {
    get.mockReset();
    post.mockReset();
    writeTicketPage.mockReset();
    readTicketPage.mockReset().mockReturnValue(null);
    TestBed.configureTestingModule({
      providers: [
        HttpAssetTicketsService,
        { provide: HttpClient, useValue: { get, post } },
        {
          provide: TicketOfflineCacheService,
          useValue: { writeTicketPage, readTicketPage }
        }
      ]
    });
  });

  afterEach(() => {
    TestBed.resetTestingModule();
  });

  const row = (id: string, start = 1): AssetTicketDTO => ({
    id, type: 'events', holderUserId: 'viewer', scanCode: 'code-' + id, usedAtIso: null, title: 'Entry ' + id,
    subtitle: '', detail: '', dateIso: new Date(2040, 0, start).toISOString(), creatorName: 'Organizer'
  });

  it('does not send an unchanged ticket back to SmartList when offline', async () => {
    const saved = row('a');
    readTicketPage.mockReturnValue({items: [saved], total: 1});
    post.mockReturnValue(throwError(() => new Error('offline')));
    const result = await TestBed.inject(HttpAssetTicketsService).syncTickets({
      userId: 'viewer', order: 'upcoming', limit: 1, loadedTail: null,
      knownItems: [{ id: 'events:a', revision: AssetTicketBuilder.revision(saved) }]
    });
    expect(result).toEqual({upserts: [], removedIds: [], total: 1});
  });

  it('returns changed known tickets outside the new window and respects the loaded tail', async () => {
    const rows = ['a','b','c','d','e','f'].map((id, i) => row(id, i + 1));
    readTicketPage.mockReturnValue({items: [...rows].reverse(), total: rows.length});
    post.mockReturnValue(throwError(() => new Error('offline')));
    const result = await TestBed.inject(HttpAssetTicketsService).syncTickets({
      userId: 'viewer', order: 'upcoming', limit: 1,
      knownItems: [{id: 'events:f', revision: 'old'}, {id: 'events:gone', revision: 'gone'}],
      loadedTail: {id: 'events:c', dateIso: rows[2].dateIso}
    });
    expect(result.removedIds).toEqual(['events:gone']);
    expect(result.upserts.map(ticket => ticket.id)).toEqual(['f', 'a', 'b', 'c', 'd']);
    result.upserts[0].title = 'mutated';
    expect(rows[5].title).toBe('Entry f');
  });

  it('does not treat a partial cached page as proof that a loaded ticket was deleted', async () => {
    readTicketPage.mockReturnValue({ items: [row('a')], total: 10 });
    post.mockReturnValue(throwError(() => new Error('offline')));
    const result = await TestBed.inject(HttpAssetTicketsService).syncTickets({
      userId: 'viewer', order: 'upcoming', limit: 2, loadedTail: null,
      knownItems: [{id: 'events:b', revision: 'known'}]
    });
    expect(result.removedIds).toEqual([]);
    expect(result.total).toBe(10);
  });

  const query = {userId: 'viewer', order: 'upcoming' as const, page: 0, pageSize: 1};
  const request = {...query, limit: 0, loadedTail: null, knownItems: [{id: 'events:a', revision: 'r'}]};
  const empty = {upserts: [], removedIds: [], total: 0};

  it('stays idle without a profile or when polling is cancelled before dispatch', async () => {
    const service = TestBed.inject(HttpAssetTicketsService);
    expect(service.peekTicketCountByUser(' ')).toBe(0);
    expect(await service.queryTicketPage({...query, userId: ' '})).toEqual({items: [], total: 0});
    expect(await service.syncTickets({...request, userId: ''})).toEqual(empty);
    expect(await service.syncTickets(request, AbortSignal.abort())).toEqual(empty);
    expect(get).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
  });

  it.each([true, false])('does not publish a late response or offline fallback after abort, success %s', async success => {
    const service = TestBed.inject(HttpAssetTicketsService);
    const controller = new AbortController();
    post.mockReturnValue(success ? of({upserts: [row('late')]}) : throwError(() => new Error('offline')));
    const sync = service.syncTickets(request, controller.signal);
    controller.abort();
    expect(await sync).toEqual(empty);
    expect(writeTicketPage).not.toHaveBeenCalled();
    expect(readTicketPage).not.toHaveBeenCalled();
  });

  it('uses the default API path, handles empty pages and rejects empty validation', async () => {
    const original = environment.apiBaseUrl;
    try {
      Object.assign(environment, {apiBaseUrl: undefined});
      const service = TestBed.inject(HttpAssetTicketsService);
      get.mockReturnValue(of(null));
      expect(await service.queryTicketPage({...query, pageSize: 0})).toEqual({items: [], total: 0});
      expect(get.mock.calls[0][0]).toBe('/api/assets/tickets');
      expect(get.mock.calls[0][1].params.get('pageSize')).toBe('1');
      post.mockReturnValue(of(null));
      expect(await service.syncTickets(request)).toEqual(empty);
      expect(post.mock.calls[0][1].limit).toBe(18);
      await expect(service.validateTicket({userId: 'viewer', code: 'code'})).rejects.toThrow('empty response');
    } finally {
      environment.apiBaseUrl = original;
    }
  });

  it('keeps pages scoped by viewer and order and skips writes for unchanged polls', async () => {
    const service = TestBed.inject(HttpAssetTicketsService);
    expect(service.peekTicketCountByUser('viewer')).toBe(0);
    readTicketPage.mockImplementation((_user, order) => order === 'past' ? {items: [row('old')], total: 1} : null);
    expect(service.peekTicketCountByUser('viewer')).toBe(1);
    readTicketPage.mockReturnValue({items: [row('a'), row('b')], total: 2});
    expect(service.peekTicketCountByUser('viewer')).toBe(2);
    readTicketPage.mockReturnValue(null);
    get.mockReturnValue(of({items: [row('a'), row('b')]}));
    const page = await service.queryTicketPage({...query, pageSize: 2});
    expect(page.total).toBe(2);
    page.items[0].title = 'mutated';
    expect(service.peekTicketCountByUser('viewer')).toBe(2);
    post.mockReturnValue(of({...empty, total: 2}));
    expect((await service.syncTickets(request)).total).toBe(2);
    expect(writeTicketPage).toHaveBeenCalledTimes(1);
    post.mockReturnValue(of({upserts: [row('c', 3)], removedIds: [' events:b ', ' '], total: 2}));
    const changed = await service.syncTickets(request);
    changed.upserts[0].title = 'mutated';
    expect(changed.removedIds).toEqual(['events:b']);
    get.mockReturnValue(throwError(() => new Error('offline')));
    expect((await service.queryTicketPage({...query, pageSize: 2})).items.map(item => item.title)).toEqual(['Entry a', 'Entry c']);
    expect((await service.queryTicketPage({...query, order: 'past'})).items).toEqual([]);
    expect((await service.queryTicketPage({...query, userId: 'other'})).items).toEqual([]);
    post.mockReturnValue(throwError(() => new Error('offline')));
    expect(await service.syncTickets({...request, userId: 'other'})).toEqual({...empty, total: 1});
  });

  it('replaces stale totals and honors a newer offline snapshot', async () => {
    const service = TestBed.inject(HttpAssetTicketsService);
    post.mockReturnValue(of({...empty, total: 4}));
    await service.syncTickets(request);
    post.mockReturnValue(of({...empty, total: 3}));
    await service.syncTickets(request);
    expect(writeTicketPage).toHaveBeenCalledTimes(2);
    get.mockReturnValue(throwError(() => new Error('offline')));
    readTicketPage.mockReturnValue({items: [row('snapshot')], total: 1});
    expect((await service.queryTicketPage(query)).items[0].id).toBe('snapshot');
  });

  it('queries tickets for the selected profile instead of the signed-in actor', async () => {
    get.mockReturnValue(of({ items: [], total: 0 }));

    await TestBed.inject(HttpAssetTicketsService).queryTicketPage({
      userId: ' nagy-eszter ',
      page: 0,
      pageSize: 20,
      order: 'upcoming'
    });

    const [, options] = get.mock.calls[0];
    expect(options.params.get('userId')).toBe('nagy-eszter');
    expect(options.params.get('order')).toBe('upcoming');
  });

  it('uses the ticket sync endpoint with the SmartList known window', async () => {
    post.mockReturnValue(of({
      upserts: [{
        id: 'event-b',
        revision: 'revision-b',
        scanCode: 'TKT-b',
        holderUserId: 'holder-1',
        usedAtIso: null,
        type: 'events',
        status: 'A',
        title: 'Event B',
        subtitle: '',
        detail: '',
        dateIso: '2030-04-18T19:00:00.000Z'
      }],
      removedIds: ['events:event-a'],
      total: 1
    }));

    const result = await TestBed.inject(HttpAssetTicketsService).syncTickets({
      userId: ' holder-1 ',
      order: 'upcoming',
      limit: 6,
      knownItems: [{ id: 'events:event-a', revision: 'revision-a' }],
      loadedTail: { id: 'events:event-a', dateIso: '2030-04-18T19:00:00.000Z' }
    });

    expect(post).toHaveBeenCalledWith('/api/assets/tickets/sync', {
      userId: 'holder-1',
      order: 'upcoming',
      limit: 6,
      knownItems: [{ id: 'events:event-a', revision: 'revision-a' }],
      loadedTail: { id: 'events:event-a', dateIso: '2030-04-18T19:00:00.000Z' }
    });
    expect(result.removedIds).toEqual(['events:event-a']);
    expect(result.upserts.map(row => row.id)).toEqual(['event-b']);
    expect(result.total).toBe(1);
  });

  it('posts the raw ticket code and scanner actor without using cached ticket data', async () => {
    post.mockReturnValue(of({
      valid: false,
      reason: 'already_used',
      ticket: null
    }));

    const response = await TestBed.inject(HttpAssetTicketsService).validateTicket({
      code: ' TKT-live-code ',
      userId: ' event-manager '
    });

    expect(post).toHaveBeenCalledWith('/api/assets/tickets/validate', {
      code: 'TKT-live-code',
      userId: 'event-manager'
    });
    expect(response).toEqual({
      valid: false,
      reason: 'already_used',
      ticket: null
    });
    expect(readTicketPage).not.toHaveBeenCalled();
  });

  it('propagates ticket validation transport errors without an offline fallback', async () => {
    const transportError = new Error('network unavailable');
    post.mockReturnValue(throwError(() => transportError));

    await expect(TestBed.inject(HttpAssetTicketsService).validateTicket({
      code: 'TKT-live-code',
      userId: 'event-manager'
    })).rejects.toBe(transportError);

    expect(readTicketPage).not.toHaveBeenCalled();
  });
});
