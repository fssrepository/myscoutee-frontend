import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { SessionService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/session.service';
import { BaseRouteModeService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/base-route-mode.service';
import { environment } from '../../../../../environments/environment';
import { preloadAdapterMode } from '../../base/product-adapters';
import { CommunityCasesService } from '../../base/services/community/community-cases.service';
import { CaseAppointmentsService } from '../../base/services/community/case-appointments.service';
import { ServiceOfferingsService } from '../../base/services/community/service-offerings.service';
import { CommunityCaseChangesStore } from '../../../ui/context/stores/community/community-case-changes.store';
import type {
  SaveCommunityCase,
  SaveCommunityScheduledTask
} from '../../contracts/community/community-case.interface';
import type { SaveServiceOffering } from '../../contracts/community/service-offering.interface';
import { afterEach, beforeAll, beforeEach, describe, it, expect, vi } from 'vitest';

import { CampaignsService } from '../../base/services/campaigns/campaigns.service';
import type { SaveCampaign } from '../../contracts/campaigns/campaign.interface';
import { PhotoFeedService } from '../../base/services/content/photo-feed.service';
import { HttpActivityInviteCandidatesService } from './events/activity-invite-candidates.service';
import type { ActivityInviteCandidatesQuery } from '../../contracts/common/activity.interface';

describe('Workspace HTTP routes', () => {
  let http: HttpTestingController;
  const page = { page: 0, pageSize: 15 };
  const url = environment.apiBaseUrl;
  beforeAll(() => preloadAdapterMode('http'));
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: SessionService, useValue: {} }]
    });
    vi.spyOn(BaseRouteModeService.prototype as any, 'resolveRouteMode').mockReturnValue('http');
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => {
    Object.assign(environment, { apiBaseUrl: url });
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
    http.verify();
  });
  function get(path: string, params: Record<string, string>, data: object = { items: [], total: 0 }) {
    const req = http.expectOne(r => r.url === (environment.apiBaseUrl ?? '/api') + path);
    expect(req.request.method).toBe('GET');
    expect(Object.fromEntries(req.request.params.keys().map(k => [k, req.request.params.get(k)]))).toEqual(
      params
    );
    req.flush(data);
  }
  async function post(pending: Promise<unknown>, path: string, body: object) {
    const req = http.expectOne({ method: 'POST', url: (environment.apiBaseUrl ?? '/api') + path });
    expect(req.request.body).toEqual(body);
    const response = { id: 'saved', version: 4 };
    req.flush(response);
    expect(await pending).toEqual(response);
  }

  it.each(['week', 'month', 'list'])('limits date filters to calendar pages in %s view', async view => {
    const cases = TestBed.inject(CommunityCasesService);
    const params = { userId: 'actor', pageSize: '15', cursor: 'after', status: 'open' };
    const range: Record<string, string> =
      view === 'month' ? {} : { rangeStart: '2026-03-01', rangeEnd: '2026-03-07' };
    const pending = cases.page('actor', {
      ...page,
      view,
      cursor: 'after',
      ...range,
      filters: { status: 'open', caseType: null }
    });
    get('/community-cases', { ...params, ...(view === 'week' ? range : {}) });
    expect((await pending).items).toEqual([]);
  });
  it('uses the service registry with the same-origin fallback and cancels superseded reads', async () => {
    Reflect.deleteProperty(environment, 'apiBaseUrl');
    const cases = TestBed.inject(CommunityCasesService);
    const offers = TestBed.inject(ServiceOfferingsService);
    const appts = TestBed.inject(CaseAppointmentsService);
    const owner = { userId: 'me' };
    const params = { ...owner, pageSize: '15', cursor: '' };
    const controller = new AbortController();
    const list = cases.page('me', page, controller.signal);
    get('/community-cases', params);
    await list;
    const task = cases.tasks('me', { ...page, filters: { status: 'paused' } }, controller.signal);
    get('/community-cases/tasks', { ...params, status: 'paused' });
    await task;
    const services = offers.page('me', page, controller.signal);
    get('/service-offerings', params);
    await services;
    const calendar = appts.calendar('me', 'from', 'until');
    get('/service-offerings/calendar', { ...owner, rangeStart: 'from', rangeEnd: 'until' }, []);
    await calendar;
    const read = cases.detail('me', 'a/b', controller.signal);
    get('/community-cases/a%2Fb', owner);
    controller.abort();
    await expect(read).rejects.toMatchObject({ name: 'AbortError' });
    await expect(offers.detail('me', 'ignored', controller.signal)).rejects.toMatchObject({
      name: 'AbortError'
    });
  });
  it('publishes the canonical case only after the action succeeds', async () => {
    const cases = TestBed.inject(CommunityCasesService);
    const changes = TestBed.inject(CommunityCaseChangesStore);
    const owner = { userId: 'me' };
    const read = cases.detail('me', 'a/b');
    get('/community-cases/a%2Fb', owner, { id: 'a/b' });
    await read;
    const draft = { ...owner, title: 'Repair' } as SaveCommunityCase;
    await post(cases.save(draft), '/community-cases', draft);
    await post(cases.read('me', 'a/b'), '/community-cases/a%2Fb/read', owner);
    const command = { ...owner, version: 3, action: 'start' as const };
    const pending = cases.action('a/b', command);
    expect(changes.change()).toBeNull();
    await post(pending, '/community-cases/a%2Fb/action', command);
    expect(changes.change()).toEqual({ accountId: 'me', value: { id: 'saved', version: 4 } });
    const tasks = cases.tasks('me', page);
    get('/community-cases/tasks', { ...owner, pageSize: '15', cursor: '' });
    await tasks;
    const task = { ...owner, title: 'Inspection' } as SaveCommunityScheduledTask;
    await post(cases.saveTask(task), '/community-cases/tasks', task);
    await post(cases.taskAction('me', 't/1', 'pause', 3), '/community-cases/tasks/t%2F1/action', {
      ...owner,
      action: 'pause',
      version: 3
    });
  });
  it('scopes provider discovery and keeps service versions on writes', async () => {
    const offers = TestBed.inject(ServiceOfferingsService);
    const pending = offers.page('me', {
      ...page,
      cursor: 'next', sort:'recent',
      filters: { scope: 'discover', category: null, serviceIds: ['one', 'two'] }
    });
    get('/service-offerings', {
      userId: 'me',
      pageSize: '15',
      cursor: 'next',
      scope: 'discover', sort:'recent',
      serviceIds: 'one,two'
    });
    await pending;
    const reviews = offers.reviews('me','a/b',page,new AbortController().signal);
    get('/service-offerings/a%2Fb',{userId:'me',feedback:'true',pageSize:'15',cursor:''},{items:[],nextCursor:null});
    expect((await reviews).items).toEqual([]);
    const item = offers.detail('me', 'a/b', new AbortController().signal);
    get('/service-offerings/a%2Fb', { userId: 'me' }, { id: 'a/b' });
    await item;
    const draft = { userId: 'me', title: 'Repair' } as SaveServiceOffering;
    await post(offers.save(draft), '/service-offerings', draft);
    await post(offers.action('me', 'a/b', 'publish', 3), '/service-offerings/a%2Fb/action', {
      userId: 'me',
      version: 3,
      action: 'publish'
    });
  });
  it('uses case identity for slots and keeps the operation id across the booking request', async () => {
    const appointments = TestBed.inject(CaseAppointmentsService);
    const owner = { userId: 'me', providerAccountId: 'worker' };
    const path = '/community-cases/a%2Fb/appointments';
    const slots = appointments.slots('a/b', 'repair', 'worker', {
      userId: 'me',
      eventId: 'unused',
      cursor: null,
      limit: 10
    });
    get(path, { ...owner, serviceId: 'repair', limit: '10' }, { appointments: [], version: 2 });
    expect((await slots).version).toBe(2);
    const draft = { ...owner, serviceId: 'repair', version: 2, slotIds: ['slot'], operationId: 'op' };
    await post(appointments.save('a/b', draft), path, draft);
    await post(appointments.cancel('me', 'a/b', 'worker', 'c/d'), path + '/c%2Fd/cancel', owner);
  });

  it.each([false, true])(
    'loads a campaign page, details and history with optional filters (%s)',
    async filtered => {
      if (!filtered) Reflect.deleteProperty(environment, 'apiBaseUrl');
      const service = TestBed.inject(CampaignsService);
      const signal = filtered ? new AbortController().signal : undefined;
      const cursor = filtered ? 'next' : '';
      const query = filtered
        ? { ...page, cursor, sort: 'title', filters: { scope: 'own' as const, category: null } }
        : page;
      const params = { userId: 'me', pageSize: '15', cursor };
      const list = service.page('me', query, signal);
      get(
        '/campaigns',
        filtered ? { ...params, sort: 'title', scope: 'own' } : { ...params, sort: 'updated' }
      );
      await list;
      const detail = service.detail('me', 'a/b', signal);
      get('/campaigns/a%2Fb', { userId: 'me' });
      await detail;
      const history = service.history('me', 'other', query, signal);
      get('/campaigns/history', { ...params, targetUserId: 'other' });
      await history;
    }
  );
  it('keeps campaign versions and escapes action paths', async () => {
    const service = TestBed.inject(CampaignsService);
    const draft = { userId: 'me', title: 'Trip' } as SaveCampaign;
    await post(service.save(draft), '/campaigns', draft);
    await post(service.action('me', 'a/b', 'publish', 3), '/campaigns/a%2Fb/action', {
      userId: 'me',
      action: 'publish',
      version: 3
    });
  });

  it.each([false, true])(
    'requests a single feed page with and without queued seen ids (%s)',
    async filtered => {
      if (!filtered) Reflect.deleteProperty(environment, 'apiBaseUrl');
      const feed = TestBed.inject(PhotoFeedService);
      const query = filtered ? { ...page, cursor: 'next', filters: { status: 'seen' as const } } : page;
      const params = { userId: 'me', pageSize: '15', ...(filtered ? { cursor: 'next' } : {}) };
      const status = filtered ? 'seen' : 'public';
      const list = feed.page('me', query);
      get('/activities/feed', { ...params, status });
      await list;
      await post(feed.page('me', query, new AbortController().signal, ['one']), '/activities/feed/page', {
        userId: 'me',
        pageSize: 15,
        cursor: filtered ? 'next' : undefined,
        status,
        seenPostIds: ['one']
      });
      const events = feed.events('me', query);
      get('/activities/feed/events', params);
      await events;
    }
  );
  it('writes and removes a post and returns acknowledged views', async () => {
    const feed = TestBed.inject(PhotoFeedService);
    const draft = { id: 'a/b', userId: 'me', imageUrls: ['cover'], imageDetails: {} };
    await post(feed.create(draft), '/activities/feed', draft);
    const read = feed.seen('me', ['a/b']);
    const seen = http.expectOne({ method: 'POST', url: url + '/activities/feed/seen' });
    expect(seen.request.body).toEqual({ userId: 'me', postIds: ['a/b'] });
    seen.flush(['a/b']);
    expect(await read).toEqual(['a/b']);
    const removed = feed.remove('me', 'a/b');
    const request = http.expectOne(r => r.method === 'DELETE' && r.url.endsWith('/activities/feed/a%2Fb'));
    expect(request.request.params.get('userId')).toBe('me');
    request.flush({ revision: 2 });
    expect((await removed).revision).toBe(2);
  });

  it.each(['chat', 'event'] as const)(
    'deduplicates %s invitations and keeps the requested page on failure',
    async ownerType => {
      const chat = ownerType === 'chat';
      if (chat) Reflect.deleteProperty(environment, 'apiBaseUrl');
      const service = TestBed.inject(HttpActivityInviteCandidatesService);
      const query: ActivityInviteCandidatesQuery = {
        owner: {
          ownerType,
          ownerId: 'room',
          title: '',
          detail: '',
          subtitle: '',
          dateIso: '',
          distanceKm: 0,
          sourceType: 'events',
          isAdmin: true
        },
        parentOwner: chat ? null : { ownerType: 'event', ownerId: 'trip' },
        activeUserId: 'me',
        page: chat ? 0 : 3,
        pageSize: chat ? 0 : 120,
        existingMemberUserIds: [' a', 'a', ''],
        pendingInviteUserIds: ['b', ' b '],
        sort: 'recent'
      };
      const path = '/activities/' + (chat ? 'chats' : 'events') + '/invite-candidates';
      const pending = service.queryCandidates(query);
      const req = http.expectOne(r => r.url.endsWith(path));
      const paging = { page: query.page, pageSize: chat ? 16 : 100 };
      expect(req.request.body).toMatchObject({
        ...paging,
        existingMemberUserIds: ['a'],
        pendingInviteUserIds: ['b'],
        parentOwnerId: chat ? null : 'trip',
        parentOwnerType: chat ? null : 'event'
      });
      const items = [{ userId: 'other' }];
      req.flush(chat ? null : { items, total: 1 });
      expect(await pending).toEqual({ ...paging, items: chat ? [] : items, total: chat ? 0 : 1 });
      const failure = service.queryCandidates(query);
      http.expectOne(r => r.url.endsWith(path)).flush(null, { status: 503, statusText: 'Offline' });
      expect(await failure).toEqual({ ...paging, items: [], total: 0 });
    }
  );
});
