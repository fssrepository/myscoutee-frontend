import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { SessionService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/session.service';
import { isFirebaseLoginEnabled } from '@fssrepository/myscoutee-base/app/shared/core/common/firebase-login-mode';
import { HttpAdminWorkspaceService } from '../../../http/services/administration/admin-workspace.service';
import { LOCAL_ADAPTER, TRANSPORT_ADAPTERS } from '../../product-adapters';
import { WorkspaceUsersService } from '../accounts/workspace-users.service';
import { ShareTokensService } from '../content/share-tokens.service';
import { AdminWorkspaceDataService } from './admin-workspace-data.service';

describe('Admin workspace data', () => {
  const endpoint = '/api/admin/dashboard';
  const dashboard = { activeAdmin: { id: 'moderator' }, blockedUsers: [{ userId: 'b' }] };

  function fixture(mode: 'local' | 'http' = 'http') {
    const local = { loadDashboard: vi.fn().mockResolvedValue(dashboard) };
    const poll = vi.fn(), resolveToken = vi.fn();
    TestBed.configureTestingModule({ providers: [
      provideHttpClient(), provideHttpClientTesting(),
      { provide: SessionService, useValue: {} },
      { provide: ShareTokensService, useValue: { resolveToken } },
      { provide: WorkspaceUsersService, useValue: { pollUserRealtimeSnapshot: poll } },
      { provide: TRANSPORT_ADAPTERS, useValue: { reference: (id: unknown) =>
        id === LOCAL_ADAPTER.ADMIN_WORKSPACE ? local : TestBed.inject(HttpAdminWorkspaceService) } }
    ] });
    const data = TestBed.inject(AdminWorkspaceDataService);
    Object.assign(data, { resolveRouteMode: () => mode });
    return { data, http: TestBed.inject(HttpTestingController), local, poll, resolveToken };
  }

  afterEach(() => TestBed.inject(HttpTestingController).verify());

  it('uses the configured login mode and never polls the transport for a demo dashboard', async () => {
    const { data, poll, local } = fixture('local');
    expect(data.isFirebaseAdminMode).toBe(isFirebaseLoginEnabled());
    expect(data.shouldUseLocalAdminHelpSession).toBe(true);
    expect(await data.loadDashboard('mod')).toBe(dashboard);
    expect(await data.loadDashboardMenuCounters('mod')).toBeNull();
    expect(poll).not.toHaveBeenCalled();
    expect(local.loadDashboard).toHaveBeenCalledExactlyOnceWith('mod');
  });

  it('resolves shared help without assuming a signed-in user and handles unavailable tokens', async () => {
    const { data, resolveToken } = fixture();
    const item = { kind: 'adminHelp', url: '/game' };
    resolveToken.mockResolvedValueOnce(item).mockRejectedValueOnce(new Error('expired'));
    expect(await data.resolveAdminHelpToken('key')).toBe(item);
    expect(resolveToken).toHaveBeenCalledWith('key', '');
    expect(await data.resolveAdminHelpToken('old')).toBeNull();
  });

  it('issues one GET for each selected queue with only its own filter and no automatic counter request', async () => {
    const { data, http, poll } = fixture();
    const base = data.loadDashboard();
    http.expectOne({ method: 'GET', url: endpoint }).flush(dashboard);
    expect(await base).toEqual(dashboard);
    const reports = data.loadReportedUsersDashboard(' mod ', 'resolved');
    http.expectOne({ method: 'GET', url: endpoint + '?adminUserId=mod&reportsStatus=resolved' }).flush(dashboard);
    expect(await reports).toEqual(dashboard);
    const feedback = data.loadFeedbackDashboard('', 'unresolved');
    http.expectOne({ method: 'GET', url: endpoint + '?feedbackStatus=unresolved' }).flush(dashboard);
    expect(await feedback).toEqual(dashboard);
    const blocked = data.loadBlockedUsers();
    http.expectOne(endpoint).flush(dashboard);
    expect(await blocked).toEqual(dashboard.blockedUsers);
    const empty = data.loadBlockedUsers('mod');
    http.expectOne(endpoint + '?adminUserId=mod').flush({});
    expect(await empty).toEqual([]);
    expect(poll).not.toHaveBeenCalled();
  });

  it('encodes the source identifier and uses the dashboard returned by the resolve request', async () => {
    const { data, http } = fixture();
    const resolving = data.setReportResolved(' a/b ', true, ' mod ');
    const report = http.expectOne({ method: 'POST', url: '/api/admin/reports/a%2Fb/resolve' });
    expect(report.request.body).toEqual({ resolved: true, adminUserId: 'mod' });
    report.flush(dashboard);
    expect(await resolving).toEqual(dashboard);
    const undo = data.setFeedbackResolved('a?b', false);
    const feedback = http.expectOne({ method: 'POST', url: '/api/admin/feedback/a%3Fb/resolve' });
    expect(feedback.request.body).toEqual({ resolved: false });
    feedback.flush(null);
    await expect(undo).rejects.toThrow('Admin dashboard is unavailable.');
    const unavailable = data.loadDashboard();
    http.expectOne(endpoint).flush(null);
    await expect(unavailable).rejects.toThrow('Admin dashboard is unavailable.');
  });

  it('only reads counters for a specific admin and clamps incomplete snapshots', async () => {
    const { data, poll } = fixture();
    expect(await data.loadDashboardMenuCounters(null!)).toBeNull();
    expect(poll).not.toHaveBeenCalled();
    poll.mockResolvedValueOnce({ counters: { adminJobs: -1, adminMetrics: 2.8 } }).mockResolvedValueOnce(null);
    expect(await data.loadDashboardMenuCounters(' mod ')).toEqual({ adminJobs: 0, adminMetrics: 2 });
    expect(poll).toHaveBeenCalledExactlyOnceWith('mod', null);
    expect(await data.loadDashboardMenuCounters('mod')).toEqual({ adminJobs: 0, adminMetrics: 0 });
  });
});
