import { AdminPageComponent } from './admin-page.component';

describe('Admin workspace restoration after entry', () => {
  function fixture() {
    const session = { kind: 'demo', userId: 'admin-demo-one', sessionId: 'active' };
    const workspace = {
      dashboard: () => null, readStoredAdminId: () => session.userId, prepareSelectedAdminSession: vi.fn(),
      clearAdminSessionState: vi.fn()
    };
    const sessionService = {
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
    await component.initializeWorkspace();
    expect(sessionService.logout).not.toHaveBeenCalled();
    expect(router.navigate).not.toHaveBeenCalled();
  });
});
