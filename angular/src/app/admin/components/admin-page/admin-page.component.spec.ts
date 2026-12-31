import { TestBed } from '@angular/core/testing';
import { ErrorHandler } from '@angular/core';
import { provideRouter } from '@angular/router';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { POPUP_ADAPTERS, POPUP_ADAPTER } from '../../../shared/ui/context/popup-adapter-loaders';
import { AdminMenuStore } from '../../../shared/ui/context/stores/admin/admin-menu.store';
import { AdminWorkspaceStore } from '../../../shared/ui/context/stores/admin/admin-workspace.store';
import { AdminPageComponent } from './admin-page.component';

describe('Admin workspace restoration after entry', () => {
  function fixture() {
    const session = { kind: 'demo', userId: 'admin-demo-one', sessionId: 'active' };
    const workspace = {
      dashboard: () => null, readStoredAdminId: () => session.userId, prepareSelectedAdminSession: vi.fn(),
      clearAdminSessionState: vi.fn()
    };
    const sessionService = {
      identity: vi.fn().mockReturnValue('active'),
      ensureSession: vi.fn().mockResolvedValue(session), currentSession: vi.fn().mockReturnValue(session),
      logout: vi.fn().mockImplementation(async () => { sessionService.currentSession.mockReturnValue(null); })
    };
    const router = { url: '/admin', navigate: vi.fn() };
    const component = Object.assign(Object.create(AdminPageComponent.prototype), {
      workspace, sessionService, router, restoringWorkspace: { set: vi.fn() },
      userProfiles: { activeUserProfile: () => null }, bootstrapAdmin: vi.fn().mockResolvedValue(null)
    });
    return { component, sessionService, workspace, router };
  }

  it('keeps the active admin when the dashboard succeeds on retry', async () => {
    const { component, sessionService, router } = fixture();
    component.bootstrapAdmin.mockResolvedValueOnce(null).mockResolvedValueOnce({ activeAdmin: {} });
    await component.initializeWorkspace();
    expect(component.bootstrapAdmin).toHaveBeenCalledTimes(2);
    expect(sessionService.logout).not.toHaveBeenCalled();
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('ends a failed demo before returning to entry, so the guard cannot send it back to admin', async () => {
    const { component, sessionService, workspace, router } = fixture();
    await component.initializeWorkspace();
    expect(sessionService.logout).toHaveBeenCalledOnce();
    expect(workspace.clearAdminSessionState).toHaveBeenCalledOnce();
    expect(router.navigate).toHaveBeenCalledWith(['/entry'], { queryParams: { redirect: '/admin' }, replaceUrl: true });
    expect(sessionService.logout.mock.invocationCallOrder[0]).toBeLessThan(router.navigate.mock.invocationCallOrder[0]);
  });

  it('leaves a newer login alone when a previous dashboard request fails', async () => {
    const { component, sessionService, router } = fixture();
    sessionService.currentSession.mockReturnValue({ kind: 'authenticated', sessionId: 'next' });
    component.bootstrapAdmin.mockImplementationOnce(async () => {
      sessionService.identity.mockReturnValue('next');
      return null;
    });
    await component.initializeWorkspace();
    expect(sessionService.logout).not.toHaveBeenCalled();
    expect(router.navigate).not.toHaveBeenCalled();
  });
});

describe('Admin dashboard requests', () => {
  const account = { kind: 'authenticated', profile: { id: 'moderator' }, sessionId: 'original' };
  const dashboard = { activeAdmin: { id: 'mod' } };
  function setup() {
    const sessionService = {
      currentSession: vi.fn().mockReturnValue(account), ensureSession: vi.fn().mockResolvedValue(account),
      identity: vi.fn().mockReturnValue('original'), startAuthSession: vi.fn().mockResolvedValue(account),
      startDemoSession: vi.fn(), startTrackedDemoSession: vi.fn(), logout: vi.fn()
    };
    const workspace = {
      busy: vi.fn(), setBusy: vi.fn(), clearError: vi.fn(), setAccessDenied: vi.fn(), accessDenied: vi.fn(),
      applyDashboard: vi.fn(d => d), dashboard: vi.fn(), persistAdminSession: vi.fn(), applyAdminMenuCounters: vi.fn(),
      prepareSelectedAdminSession: vi.fn(), clearAdminSessionState: vi.fn(), readStoredAdminId: vi.fn(),
      isAdminAccessDenied: vi.fn(), handleAdminAccessDeniedState: vi.fn(), setError: vi.fn(), adminErrorMessage: () => 'error'
    };
    const api = { loadDashboard: vi.fn().mockResolvedValue(dashboard), loadDashboardMenuCounters: vi.fn().mockResolvedValue(null),
      isFirebaseAdminMode: false, shouldUseLocalAdminHelpSession: false };
    const router = { url: '/admin/workspace?source=test', navigate: vi.fn(), navigateByUrl: vi.fn() };
    const userProfiles = { activeUserProfile: vi.fn(), activeUserId: () => 'profile' };
    const component = Object.assign(Object.create(AdminPageComponent.prototype), {
      sessionService, workspace, workspaceData: api, userProfiles, router,
      demoBootstrapSelectorStore: { openDemoBootstrapSelector: vi.fn() },
      restoringWorkspace: { set: vi.fn() }, helpCenter: { preloadAll: vi.fn() }
    });
    return { component, workspace, sessionService, api, router, userProfiles };
  }

  it('discards a dashboard from an earlier login before activating its admin profile', async () => {
    const { component, sessionService, workspace, api, router } = setup();
    api.loadDashboard.mockImplementation(async () => {
      sessionService.identity.mockReturnValue('second');
      sessionService.currentSession.mockReturnValue({ ...account, sessionId: 'second' });
      return dashboard;
    });
    await component.initializeWorkspace();
    expect(workspace.applyDashboard).not.toHaveBeenCalled();
    expect(workspace.persistAdminSession).not.toHaveBeenCalled();
    expect(api.loadDashboardMenuCounters).not.toHaveBeenCalled();
    expect(router.navigate).not.toHaveBeenCalled();
    expect(workspace.setBusy).toHaveBeenLastCalledWith(false);
  });

  it('ignores a late permission error instead of clearing a new session', async () => {
    const { component, sessionService, workspace, api } = setup();
    workspace.isAdminAccessDenied.mockReturnValue(true);
    api.loadDashboard.mockImplementation(async () => {
      sessionService.identity.mockReturnValue('second');
      throw new Error('denied');
    });
    expect(await component.bootstrapAdmin()).toBeNull();
    expect(workspace.handleAdminAccessDeniedState).not.toHaveBeenCalled();
  });

  it('does not repersist the previous admin while its initial counters finish', async () => {
    const { component, sessionService, workspace, api } = setup();
    api.loadDashboardMenuCounters.mockImplementation(async () => {
      sessionService.identity.mockReturnValue('second');
      return { adminJobs: 3, adminMetrics: 2 };
    });
    expect(await component.bootstrapAdmin()).toBeNull();
    expect(workspace.applyAdminMenuCounters).not.toHaveBeenCalled();
    expect(workspace.persistAdminSession).not.toHaveBeenCalled();
    expect(component.helpCenter.preloadAll).not.toHaveBeenCalled();
  });

  it('keeps the active profile and counters through an avatar refresh within the same login', async () => {
    const { component, workspace, userProfiles, sessionService, api } = setup();
    userProfiles.activeUserProfile.mockReturnValue({ admin: true });
    api.loadDashboard.mockImplementation(async () => {
      sessionService.currentSession.mockReturnValue({ ...account, avatarImageUrl: 'new' });
      return dashboard;
    });
    const counters = { adminJobs: 3, adminMetrics: 2 };
    api.loadDashboardMenuCounters.mockResolvedValue(counters);
    await component.initializeWorkspace();
    expect(api.loadDashboard).toHaveBeenCalledExactlyOnceWith('profile');
    expect(workspace.applyAdminMenuCounters).toHaveBeenCalledExactlyOnceWith('mod', counters);
    expect(component.helpCenter.preloadAll).toHaveBeenCalledOnce();
    expect(workspace.persistAdminSession).toHaveBeenCalledWith('mod');
    api.loadDashboardMenuCounters.mockRejectedValue(new Error('offline'));
    expect(await component.bootstrapAdmin()).toBe(dashboard);
    expect(workspace.applyAdminMenuCounters).toHaveBeenCalledOnce();
    workspace.busy.mockReturnValue(true);
    workspace.dashboard.mockReturnValue(dashboard);
    expect(await component.bootstrapAdmin()).toBe(dashboard);
    await component.initializeWorkspace();
    expect(api.loadDashboard).toHaveBeenCalledTimes(2);
  });

  it('redirects an empty shell but leaves other routes alone', async () => {
    const { component, sessionService, router, workspace, api } = setup();
    sessionService.ensureSession.mockResolvedValue(null);
    router.url = '/other';
    await component.initializeWorkspace();
    expect(router.navigate).not.toHaveBeenCalled();
    router.url = '/admin';
    await component.initializeWorkspace();
    expect(router.navigate).toHaveBeenCalledWith(['/entry'], { queryParams: { redirect: '/admin' }, replaceUrl: true });
    workspace.readStoredAdminId.mockReturnValue('mod');
    expect(await component.restoreAdminSession()).toBe(false);
    sessionService.ensureSession.mockResolvedValue({ kind: 'demo', userId: 'other' });
    expect(await component.restoreAdminSession()).toBe(false);
    sessionService.ensureSession.mockRejectedValue(new Error('failed'));
    expect(await component.restoreAdminSession()).toBe(false);
    expect(workspace.clearAdminSessionState).toHaveBeenCalledTimes(3);
    expect(api.loadDashboard).not.toHaveBeenCalled();
  });

  it('does not clear or reactivate the previous admin when login changes during retry', async () => {
    const { component, workspace, sessionService } = setup();
    workspace.readStoredAdminId.mockReturnValue('mod');
    sessionService.ensureSession.mockImplementationOnce(async () => {
      sessionService.identity.mockReturnValue('second');
      return { kind: 'demo', userId: 'new' };
    }).mockImplementationOnce(async () => {
      sessionService.identity.mockReturnValue('third');
      throw new Error('cancelled');
    });
    expect(await component.restoreAdminSession()).toBe(false);
    expect(await component.restoreAdminSession()).toBe(false);
    expect(workspace.clearAdminSessionState).not.toHaveBeenCalled();
    expect(workspace.prepareSelectedAdminSession).not.toHaveBeenCalled();
  });

  it('restores authenticated admins through the active workspace or the server identity', async () => {
    const { component, workspace, userProfiles, api } = setup();
    workspace.readStoredAdminId.mockReturnValue('account');
    expect(await component.restoreAdminSession()).toBe(true);
    expect(api.loadDashboard).toHaveBeenLastCalledWith(undefined);
    userProfiles.activeUserProfile.mockReturnValue({ admin: true });
    expect(await component.restoreAdminSession()).toBe(true);
    expect(api.loadDashboard).toHaveBeenLastCalledWith('profile');
  });

  it('does not redirect when another login takes over while the demo logs out', async () => {
    const { component, sessionService, router, api } = setup();
    sessionService.ensureSession.mockResolvedValue({ kind: 'demo', userId: 'a' });
    api.loadDashboard.mockRejectedValue(new Error('offline'));
    await component.initializeWorkspace();
    expect(sessionService.logout).toHaveBeenCalledOnce();
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('distinguishes cancelled authentication, unavailable workspace and denied access', async () => {
    const { component, sessionService, workspace, api, router } = setup();
    api.isFirebaseAdminMode = true;
    sessionService.startAuthSession.mockResolvedValueOnce(null);
    await component.requestAdminLogin();
    expect(api.loadDashboard).not.toHaveBeenCalled();
    api.loadDashboard.mockRejectedValueOnce(new Error('network'));
    await component.requestAdminLogin();
    expect(workspace.setError).toHaveBeenCalledWith('error');
    expect(router.navigateByUrl).not.toHaveBeenCalled();
    workspace.isAdminAccessDenied.mockReturnValue(true);
    workspace.accessDenied.mockReturnValue(true);
    api.loadDashboard.mockRejectedValueOnce(new Error('denied'));
    await component.requestAdminLogin();
    expect(workspace.handleAdminAccessDeniedState).toHaveBeenCalledWith('moderator');
    await component.requestAdminLogin();
    expect(router.navigateByUrl).toHaveBeenCalledTimes(2);
    component.onAdminAccessDenied();
    expect(router.navigateByUrl).toHaveBeenCalledTimes(3);
    router.url = '/other';
    sessionService.currentSession.mockReturnValue(null);
    component.onAdminAccessDenied();
    expect(workspace.handleAdminAccessDeniedState).toHaveBeenLastCalledWith('');
    expect(router.navigateByUrl).toHaveBeenCalledTimes(3);
    component.onAdminLogoutRequested();
    expect(workspace.clearAdminSessionState).toHaveBeenCalledOnce();
  });

  it('opens the demo selector and waits for it to close before navigating', async () => {
    const { component, sessionService, workspace, api, router } = setup();
    await component.requestAdminLogin();
    const [request] = component.demoBootstrapSelectorStore.openDemoBootstrapSelector.mock.calls[0];
    expect(request.mode).toBe('admin');
    expect(await request.onSelect('  ')).toBe(false);
    sessionService.startTrackedDemoSession.mockResolvedValueOnce(null);
    expect(await request.onSelect('missing')).toBe(false);
    expect(sessionService.startTrackedDemoSession).toHaveBeenCalledExactlyOnceWith('missing');
    api.shouldUseLocalAdminHelpSession = true;
    sessionService.startDemoSession.mockReturnValue({ kind: 'demo', userId: 'a' });
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb));
    try {
      expect(await request.onSelect(' a ')).toBe(true);
      expect(workspace.prepareSelectedAdminSession).toHaveBeenLastCalledWith('a');
      frames.shift()!(0);
      expect(router.navigateByUrl).not.toHaveBeenCalled();
      frames.shift()!(16);
      await Promise.resolve();
      expect(router.navigateByUrl).toHaveBeenCalledExactlyOnceWith('/admin', { replaceUrl: true });
      vi.stubGlobal('requestAnimationFrame', undefined);
      sessionService.startDemoSession.mockReturnValue(null);
      expect(await request.onSelect('cancelled')).toBe(false);
      api.shouldUseLocalAdminHelpSession = false;
      sessionService.startTrackedDemoSession.mockResolvedValue({ kind: 'demo', userId: 'tracked' });
      expect(await request.onSelect('tracked')).toBe(true);
      await vi.waitFor(() => expect(router.navigateByUrl).toHaveBeenCalledTimes(2));
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('Admin lazy popups', () => {
  it('loads the selected components on demand, shares the payment module and releases the guide', async () => {
    const clearAdminSessionState = vi.fn();
    const load = vi.fn(), release = vi.fn(), handleError = vi.fn();
    const registerContext = vi.fn().mockReturnValue(release);
    TestBed.configureTestingModule({ providers: [
      { provide: POPUP_ADAPTERS, useValue: { load } },
      { provide: ExplanationGuideService, useValue: { registerContext } },
      { provide: ErrorHandler, useValue: { handleError } },
      provideRouter([]),
      { provide: AdminWorkspaceStore, useValue: { clearAdminSessionState, dashboard: () => null, accessDenied: () => false, busy: () => false, error: () => '' } }
    ] });
    const f = TestBed.createComponent(AdminPageComponent);
    const menu = TestBed.inject(AdminMenuStore);
    const view = f.componentInstance as any;
    const failure = new Error('startup failed');
    vi.spyOn(view, 'initializeWorkspace').mockRejectedValue(failure);
    f.detectChanges();
    await Promise.resolve();
    expect(handleError).toHaveBeenCalledWith(failure);
    expect(registerContext).toHaveBeenCalledWith('admin.home');
    expect(document.body.classList.contains('admin-document-no-scroll')).toBe(true);
    expect(load).not.toHaveBeenCalled();
    const pages = [
      ['openContentModeration', 'moderation', POPUP_ADAPTER.CONTENT_MODERATION_POPUP, 'ContentModeration'],
      ['openReports', 'reports', POPUP_ADAPTER.ADMIN_REPORTS_POPUP, 'AdminReports'],
      ['openFeedback', 'feedback', POPUP_ADAPTER.ADMIN_FEEDBACK_POPUP, 'AdminFeedback'],
      ['openHelpEditor', 'helpEditor', POPUP_ADAPTER.ADMIN_HELP_EDITOR_POPUP, 'AdminHelpEditor'],
      ['openIdeaEditor', 'ideaEditor', POPUP_ADAPTER.ADMIN_IDEA_EDITOR_POPUP, 'AdminIdeaEditor'],
      ['openNotifications', 'notifications', POPUP_ADAPTER.ADMIN_NOTIFICATIONS_POPUP, 'AdminNotifications'],
      ['openParams', 'params', POPUP_ADAPTER.ADMIN_PARAMS_POPUP, 'AdminParams'],
      ['openStats', 'stats', POPUP_ADAPTER.ADMIN_STATS_POPUP, 'AdminStats'],
      ['openAffinityGraph', 'affinityGraph', POPUP_ADAPTER.ADMIN_AFFINITY_GRAPH_POPUP, 'AdminAffinityGraph'],
      ['openPaymentSimulator', 'paymentSimulator', POPUP_ADAPTER.ADMIN_PAYMENT_SIMULATOR_POPUP, 'AdminPaymentSimulator'],
      ['openMonitoring', 'monitoring', POPUP_ADAPTER.ADMIN_MONITORING_POPUP, 'AdminMonitoring']
    ] as const;
    for (const [open, field, key, exported] of pages) {
      class Popup {}
      load.mockResolvedValueOnce({ [exported + 'PopupComponent']: Popup });
      menu[open]();
      f.detectChanges();
      await Promise.resolve();
      expect(load).toHaveBeenLastCalledWith(key);
      expect(view[field + 'PopupComponent']()).toBe(Popup);
      menu.closePopup();
      f.detectChanges();
      menu[open]();
      f.detectChanges();
    }
    menu.openPaymentAuthorizations();
    f.detectChanges();
    expect(load).toHaveBeenCalledTimes(pages.length);
    menu.openReports({ reports: [{ id: 'old' }] } as any);
    expect(menu.selectedReport()?.id).toBe('old');
    menu.clear();
    expect(menu.activePopup()).toBeNull();
    expect(menu.selectedReport()).toBeNull();
    expect(menu.selectedReportedUser()).toBeNull();
    const denied = vi.spyOn(view, 'handleAdminAccessDenied').mockImplementation(() => {});
    window.dispatchEvent(new Event('adminAccessDenied'));
    expect(denied).toHaveBeenCalledOnce();
    window.dispatchEvent(new Event('adminLogoutRequested'));
    expect(clearAdminSessionState).toHaveBeenCalledOnce();
    f.destroy();
    window.dispatchEvent(new Event('adminLogoutRequested'));
    expect(clearAdminSessionState).toHaveBeenCalledOnce();
    expect(release).toHaveBeenCalledOnce();
    expect(document.documentElement.classList.contains('admin-document-no-scroll')).toBe(false);
  });
});
