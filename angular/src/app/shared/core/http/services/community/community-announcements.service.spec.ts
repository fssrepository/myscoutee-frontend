import { environment } from '../../../../../../environments/environment';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { SessionService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/session.service';
import { TRANSPORT_ADAPTERS } from '../../../base/product-adapters';
import { CommunityAnnouncementsService } from '../../../base/services/community/community-announcements.service';
import { HttpCommunityAnnouncementsService } from './community-announcements.service';

describe('Community announcement requests', () => {
  let http: HttpTestingController;
  let service: CommunityAnnouncementsService;
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: SessionService, useValue: {} },
        {
          provide: TRANSPORT_ADAPTERS,
          deps: [HttpCommunityAnnouncementsService],
          useFactory: (adapter: HttpCommunityAnnouncementsService) => ({ reference: () => adapter })
        }
      ]
    });
    http = TestBed.inject(HttpTestingController);
    service = TestBed.inject(CommunityAnnouncementsService);
  });
  afterEach(() => {
    http.verify();
    TestBed.resetTestingModule();
  });
  const base = (environment.apiBaseUrl ?? '/api') + '/community-announcements';
  const query = {
    page: 0,
    pageSize: 5,
    filters: { communityId: 'homes', status: 'published' as const, voting: false }
  };
  it('gets each filtered page once including the cursor', async () => {
    for (const cursor of [undefined, '2']) {
      const pending = service.page('me', { ...query, cursor });
      const req = http.expectOne(r => r.method === 'GET' && r.url === base);
      expect(Object.fromEntries(req.request.params.keys().map(k => [k, req.request.params.get(k)]))).toEqual({
        userId: 'me',
        communityId: 'homes',
        status: 'published',
        voting: 'false',
        pageSize: '5',
        cursor: cursor ?? ''
      });
      req.flush({ items: [], total: 0 });
      expect((await pending).total).toBe(0);
    }
  });
  it('discards a late detail and skips a cancelled page', async () => {
    const controller = new AbortController();
    const pending = service.detail('me', 'a/b', controller.signal);
    const req = http.expectOne(
      r => r.method === 'GET' && r.url === base + '/a%2Fb' && r.params.get('userId') === 'me'
    );
    controller.abort();
    req.flush({ id: 'a/b' });
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    await expect(service.page('me', query, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
  });
  it('posts the document and its versioned vote to their own endpoints', async () => {
    const draft = {
      userId: 'me',
      communityId: 'homes',
      title: 'Roof',
      body: '',
      attachments: [],
      deadlineIso: null,
      voting: false
    };
    const save = service.save(draft);
    const create = http.expectOne({ method: 'POST', url: base });
    expect(create.request.body).toEqual(draft);
    create.flush({ id: 'a/b' });
    const vote = { userId: 'me', version: 2, action: 'vote' as const, choice: 'yes' as const };
    const result = service.action((await save).id, vote);
    const command = http.expectOne({ method: 'POST', url: base + '/a%2Fb/action' });
    expect(command.request.body).toEqual(vote);
    command.flush({ myBallot: 'yes' });
    expect((await result).myBallot).toBe('yes');
  });
  it('uses the same-origin base by default', async () => {
    const url = environment.apiBaseUrl;
    try {
      Reflect.deleteProperty(environment, 'apiBaseUrl');
      const adapter = TestBed.runInInjectionContext(() => new HttpCommunityAnnouncementsService());
      const pending = adapter.detail('me', 'vote');
      http.expectOne('/api/community-announcements/vote?userId=me').flush({ id: 'vote' });
      expect((await pending).id).toBe('vote');
    } finally {
      Object.assign(environment, { apiBaseUrl: url });
    }
  });
});
