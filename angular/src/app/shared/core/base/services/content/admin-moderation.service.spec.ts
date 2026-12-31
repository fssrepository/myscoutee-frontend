import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { HttpAdminModerationService } from '../../../http/services/content/admin-moderation.service';
import { LOCAL_ADAPTER, TRANSPORT_ADAPTERS } from '../../product-adapters';
import { AdminModerationService } from './admin-moderation.service';

describe('Admin moderation transport', () => {
  const admin = { id: 'moderator', name: 'Jo', initials: 'J', email: 'jo@example.org' };
  const dashboard = { activeAdmin: admin, reportedUsers: [], blockedUsers: [], feedback: [] };

  function setup(mode: 'local' | 'http' = 'http') {
    const local = { warnUser: vi.fn(), blockUser: vi.fn(), unblockUser: vi.fn() };
    TestBed.configureTestingModule({ providers: [
      provideHttpClient(), provideHttpClientTesting(),
      { provide: TRANSPORT_ADAPTERS, useValue: { reference: (id: unknown) =>
        id === LOCAL_ADAPTER.ADMIN_MODERATION ? local : TestBed.inject(HttpAdminModerationService) } }
    ] });
    const data = TestBed.inject(AdminModerationService);
    Object.assign(data, { resolveRouteMode: () => mode });
    return { data, http: TestBed.inject(HttpTestingController), local };
  }

  afterEach(() => TestBed.inject(HttpTestingController).verify());

  it('uses the single POST result without loading the report queue again', async () => {
    const { data, http } = setup();
    const warning = data.warnUser(' a/b ', admin, 'reason', ' r ');
    const request = http.expectOne({ method: 'POST', url: '/api/admin/users/a%2Fb/warn' });
    expect(request.request.body).toEqual({ adminUserId: admin.id, message: 'reason', reportId: 'r' });
    request.flush(dashboard);
    expect(await warning).toEqual({ dashboard });
    const block = data.blockUser('a', admin, 'blocked');
    const blocked = http.expectOne({ method: 'POST', url: '/api/admin/users/a/block' });
    expect(blocked.request.body).toEqual({ adminUserId: admin.id, message: 'blocked' });
    blocked.flush(dashboard);
    expect(await block).toEqual({ dashboard });
    const undo = data.unblockUser('a', admin);
    const unblock = http.expectOne({ method: 'POST', url: '/api/admin/users/a/unblock' });
    expect(unblock.request.body).toEqual({ adminUserId: admin.id, message: '' });
    unblock.flush(dashboard);
    expect(await undo).toEqual({ dashboard });
  });

  it('skips missing users, omits absent report ids and propagates errors', async () => {
    const { data, http } = setup();
    expect(await data.blockUser('  ', null, 'blocked')).toBeNull();
    expect(await data.unblockUser(null!, undefined)).toBeNull();
    const warning = data.warnUser('a', null, 'note');
    const request = http.expectOne('/api/admin/users/a/warn');
    expect(request.request.body).toEqual({ adminUserId: '', message: 'note' });
    request.flush(null);
    expect(await warning).toEqual({ dashboard: null });
    const denied = data.unblockUser('b', admin);
    http.expectOne('/api/admin/users/b/unblock').flush({}, { status: 403, statusText: 'Denied' });
    await expect(denied).rejects.toMatchObject({ status: 403 });
  });

  it('routes local actions to their adapter without a network request', async () => {
    const { data, local } = setup('local');
    await data.warnUser('user', admin, 'first', 'r');
    await data.blockUser('user', admin, 'second');
    await data.unblockUser('user', admin);
    expect(local.warnUser).toHaveBeenCalledExactlyOnceWith('user', admin, 'first', 'r');
    expect(local.blockUser).toHaveBeenCalledExactlyOnceWith('user', admin, 'second');
    expect(local.unblockUser).toHaveBeenCalledExactlyOnceWith('user', admin);
  });
});
