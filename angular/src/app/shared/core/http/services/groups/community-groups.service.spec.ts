import { environment } from '../../../../../../environments/environment';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { SessionService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/session.service';
import { TRANSPORT_ADAPTERS } from '../../../base/product-adapters';
import { CommunityGroupsService } from '../../../base/services/groups/community-groups.service';
import { GroupWorkspaceContextService } from '../../../base/services/groups/group-workspace-context.service';
import { emptyWorkspaceSnapshot, type GroupWorkspace, type SaveCommunityGroup } from '../../../contracts/groups/community-group.interface';
import { HttpCommunityGroupsService } from './community-groups.service';

describe('Community group HTTP requests', () => {
  let http: HttpTestingController;
  let service: CommunityGroupsService;
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [
      provideHttpClient(), provideHttpClientTesting(),
      { provide: SessionService, useValue: {} },
      { provide: TRANSPORT_ADAPTERS, deps: [HttpCommunityGroupsService],
        useFactory: (adapter: HttpCommunityGroupsService) => ({ reference: () => adapter }) }
    ] });
    http = TestBed.inject(HttpTestingController);
    service = TestBed.inject(CommunityGroupsService);
  });
  afterEach(() => { http.verify(); TestBed.resetTestingModule(); });

  it('uses the same-origin API when no base URL is supplied', async () => {
    const url = environment.apiBaseUrl;
    try {
      Reflect.deleteProperty(environment, 'apiBaseUrl');
      const groups = TestBed.runInInjectionContext(() => new HttpCommunityGroupsService());
      const response = groups.workspaces('me');
      http.expectOne(r => r.url === '/api/groups/workspaces').flush(emptyWorkspaceSnapshot());
      expect((await response).workspaces).toEqual([]);
    } finally {
      Object.assign(environment, { apiBaseUrl: url });
    }
  });

  it('uses one request for each list operation, including the selector and counters on refresh', async () => {
    const context = emptyWorkspaceSnapshot();
    const workspace = TestBed.inject(GroupWorkspaceContextService);
    const start = service.workspaces('me');
    const selector = http.expectOne(r => r.url.endsWith('/groups/workspaces'));
    expect(selector.request.params.get('groupType')).toBe('dating');
    selector.flush(context);
    expect(await start).toEqual(context);
    workspace.active.set({ groupType: 'work' } as GroupWorkspace);
    const page = service.page('me', { page: 0, pageSize: 10 });
    const first = http.expectOne(r => r.url.endsWith('/groups'));
    expect(first.request.params.get('groupType')).toBe('work');
    expect(first.request.params.get('bucket')).toBe('explore');
    first.flush({ items: [], context });
    expect((await page).context).toEqual(context);
    const next = service.page('me', { page: 1, pageSize: 10, filters: { bucket: 'hosting', category: 'friends' }, cursor: '10', sort: 'updated' });
    const more = http.expectOne(r => r.params.get('cursor') === '10');
    expect(more.request.params.get('groupType')).toBe('work');
    more.flush({ items: [] });
    expect((await next).context).toBeUndefined();
    const sync = service.sync('me', { bucket: 'hosting', limit: 10, tailId: null, knownItems: [] });
    const poll = http.expectOne(r => r.url.endsWith('/groups/sync'));
    expect(poll.request.body).toMatchObject({ groupType: 'work', userId: 'me' });
    poll.flush({ upserts: [], removedIds: [], total: 0, context });
    expect((await sync).context).toEqual(context);
  });

  it('keeps individual reads and writes addressed to the requested group', async () => {
    const input = { id: 'my/group', userId: 'me' } as SaveCommunityGroup;
    const signal = new AbortController().signal;
    const detail = service.detail('me', 'my/group', signal);
    http.expectOne(r => r.url.endsWith('/groups/my%2Fgroup')).flush(input);
    expect(await detail).toEqual(input);
    const saved = service.save(input);
    http.expectOne(r => r.url.endsWith('/groups') && r.body === input).flush(input);
    expect(await saved).toEqual(input);
    const joined = service.join('me', 'group');
    http.expectOne(r => r.url.endsWith('/join') && r.body.groupId === 'group').flush(input);
    expect(await joined).toEqual(input);
    const report = service.report('me', 'group', 'reason');
    http.expectOne(r => r.url.endsWith('/report') && r.body.details === 'reason').flush(null);
    await report;
  });
});
