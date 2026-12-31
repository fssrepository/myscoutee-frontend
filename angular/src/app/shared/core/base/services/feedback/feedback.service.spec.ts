import { environment } from '../../../../../../environments/environment';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { SessionService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/session.service';
import { FeedbackDetailDto, FeedbackPageResultDto, type FeedbackCardDto } from '../../../contracts/feedback/feedback.interface';
import { HttpFeedbackService } from '../../../http/services/feedback/feedback.service';
import { HTTP_ADAPTER, TRANSPORT_ADAPTERS } from '../../product-adapters';
import { FeedbackService } from './feedback.service';

describe('Feedback over HTTP', () => {
  let service: FeedbackService;
  let http: HttpTestingController;
  const query = { userId: ' user ', eventId: ' event ' };
  const submit = new FeedbackDetailDto({ eventId: 'event', cards: [{ id: 'one', eventId: 'event' } as FeedbackCardDto] });
  const post = (route: string) => http.expectOne(r => r.method === 'POST' && r.url.endsWith('/feedback/' + route));
  const fail = (route: string) => post(route).flush(null, { status: 503, statusText: 'Offline' });

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [
      provideHttpClient(), provideHttpClientTesting(),
      { provide: SessionService, useValue: {} },
      { provide: TRANSPORT_ADAPTERS, useValue: {
        reference: (id: unknown) => id === HTTP_ADAPTER.FEEDBACK ? TestBed.inject(HttpFeedbackService) : {}
      } }
    ] });
    service = TestBed.inject(FeedbackService);
    Object.assign(service, { resolveRouteMode: () => 'http' });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it.each(['remove', 'restore', 'note'] as const)('reports a rejected %s and accepts the retried change', async route => {
    const write = () => route === 'note' ? service.saveNote({ userId: 'user', eventId: 'event', text: 'my comment' })
      : service[route](query.userId, query.eventId);
    const rejected = write();
    fail(route);
    await expect(rejected).rejects.toMatchObject({ status: 503 });
    const retry = write();
    const request = post(route);
    expect(request.request.body).toMatchObject({ userId: 'user', eventId: 'event' });
    request.flush(null);
    await retry;
  });

  it('uses the relative API root when the environment omits the URL', async () => {
    const original = environment.apiBaseUrl;
    try {
      Object.assign(environment, { apiBaseUrl: undefined });
      const fallback = TestBed.runInInjectionContext(() => new HttpFeedbackService());
      const request = fallback.remove('user', 'event');
      const remove = http.expectOne({ method: 'POST', url: '/api/feedback/remove' });
      expect(remove.request.body).toEqual({ userId: 'user', eventId: 'event' });
      remove.flush(null);
      await request;
    } finally {
      environment.apiBaseUrl = original;
    }
  });

  it('fetches a page with counts and campaign in one request', async () => {
    const page = { userId: ' user ', campaignId: 'campaign', filter: 'pending' as const, page: 1, pageSize: 10 };
    const pending = service.loadPage(page);
    const request = post('page');
    expect(request.request.body).toEqual({ ...page, userId: 'user' });
    request.flush({ items: [{ eventId: 'event' }], total: 3, counts: { pending: 3 } });
    const result = await pending;
    expect(result).toBeInstanceOf(FeedbackPageResultDto);
    expect(result.itemById('event')).toBe(result.items[0]);
    expect(result.counts.pending).toBe(3);
    const empty = service.loadPage({ ...page, page: NaN, pageSize: 0 });
    const fallback = post('page');
    expect(fallback.request.body).toMatchObject({ page: 0, pageSize: 1 });
    fallback.flush(null);
    expect((await empty).total).toBe(0);
    expect((await service.loadPage({ ...page, userId: '' })).total).toBe(0);
  });

  it('distinguishes a failed detail request from an already completed empty event', async () => {
    const pending = service.loadDetail(query);
    fail('detail');
    await expect(pending).rejects.toMatchObject({ status: 503 });
    const empty = service.loadDetail(query);
    post('detail').flush(null);
    expect(await empty).toEqual(new FeedbackDetailDto({ eventId: 'event' }));
    const saved = service.loadDetail(query);
    post('detail').flush({ eventId: ' event ', cards: [{ id: 'one', eventId: 'event' }] });
    expect((await saved).cards).toHaveLength(1);
    expect((await service.loadDetail({ ...query, userId: '' })).cards).toEqual([]);
    expect((await service.loadDetail({ ...query, eventId: '' })).cards).toEqual([]);
  });

  it('requires a persisted answer and its timestamp for the requested event', async () => {
    await expect(service.submit('', submit)).rejects.toThrow('required');
    await expect(service.submit('user', new FeedbackDetailDto())).rejects.toThrow('required');
    await expect(service.submit('user', new FeedbackDetailDto({ eventId: 'event' }))).rejects.toThrow('required');
    const persisted = { ...submit, submittedAtIso: '2026-03-01T10:00Z' };
    for (const response of [null, { ...persisted, eventId: 'other' }, { ...submit }, { ...persisted, cards: [] }]) {
      const pending = service.submit(' user ', submit);
      post('submit').flush(response);
      await expect(pending).rejects.toThrow('did not confirm');
    }
    const pending = service.submit(' user ', submit);
    const request = post('submit');
    expect(request.request.body).toMatchObject({ userId: 'user', feedback: submit });
    request.flush(persisted);
    expect(await pending).toEqual(new FeedbackDetailDto(persisted));
  });

  it('keeps only recognized statistic sections and uses the largest response count for incomplete results', async () => {
    const pending = service.loadStatistics(query);
    post('stat').flush({ sections: [
      { key: 'other' }, { key: 'overall', responseCount: 6, options: [
        { key: ' good ', count: 2.8 }, { count: 3 }, { key: 'blank' }
      ] },
      { key: 'traits', responseCount: 1 }, { key: 'improve' }
    ] });
    expect(await pending).toEqual({
      eventId: 'event', totalResponses: 6, sections: [
        { key: 'overall', responseCount: 6, options: [{ key: 'good', count: 2 }] },
        { key: 'traits', responseCount: 1, options: [] }, { key: 'improve', responseCount: 0, options: [] }
      ]
    });
    const partial = service.loadStatistics(query);
    post('stat').flush({ eventId: ' event ', totalResponses: 4 });
    expect((await partial).totalResponses).toBe(4);
    const empty = service.loadStatistics(query);
    fail('stat');
    expect((await empty).sections).toEqual([]);
    expect((await service.loadStatistics({ ...query, userId: ' ' })).sections).toEqual([]);
    expect((await service.loadStatistics({ ...query, eventId: ' ' })).sections).toEqual([]);
  });

  it('encodes evaluation keys and stops aborted provider reads', async () => {
    const action = service.action({ id: 'a/b', caseId: 'case' }, { userId: 'user', action: 'restore' });
    post('evaluations/a%2Fb').flush(null);
    await action;
    const provider = () => http.expectOne(r => r.method === 'GET'
      && r.url.endsWith('/feedback/evaluations/stats/a%2Fb') && r.params.get('userId') === 'user');
    await expect(service.stats('user', 'a/b', AbortSignal.abort())).rejects.toBeDefined();
    const controller = new AbortController();
    const late = service.stats('user', 'a/b', controller.signal);
    controller.abort();
    provider().flush({ count: 2 });
    await expect(late).rejects.toBeDefined();
    const current = service.stats('user', 'a/b');
    provider().flush({ count: 1, average: 8, criteria: {} });
    expect(await current).toMatchObject({ count: 1, average: 8 });
  });
});
