import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, type Route } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { routes } from './app.routes';
import { WorkspaceStaticContentSeed } from './shared/core/local/seed/services/platform/workspace-static-content.service';
import { CURRENT_PROFILE_FORM_VERSION } from './shared/core/common/workspace-constants';
import { type AppSession, SessionService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/session.service';
import { WorkspaceUsersService } from './shared/core/base/services/accounts/workspace-users.service';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';

@Component({ template: 'Page' })
class TestPage {}

// Exercise the production guards and redirects without loading unrelated page trees.
function guardRoutes(source: Route[]): Route[] {
  return source.map(route => {
    const { loadComponent, loadChildren, children, ...rest } = route;
    return {
      ...rest,
      ...(loadComponent || loadChildren ? { component: TestPage } : {}),
      ...(children ? { children: guardRoutes(children) } : {})
    };
  });
}

describe('startup authentication routing', () => {
  const firebaseSession: AppSession = {
    kind: 'authenticated', accessToken: 'app-token', expiresAt: '2099-07-29T12:00:00Z', sessionId: 'test-session',
    profile: { id: 'user-1', name: 'Test', email: 'test@example.com', initials: 'T' }
  };
  let storedSession: AppSession | null;
  const ensureSession = vi.fn();
  const peekCachedUserById = vi.fn();
  const loadUserById = vi.fn();
  const ensureLanguageLoaded = vi.fn();
  const useLandingLanguage = vi.fn();

  beforeEach(() => {
    storedSession = firebaseSession;
    useLandingLanguage.mockReset().mockResolvedValue(undefined);
    ensureLanguageLoaded.mockReset().mockResolvedValue(undefined);
    ensureSession.mockReset().mockImplementation(async () => storedSession);
    peekCachedUserById.mockReset().mockReturnValue(null);
    loadUserById.mockReset().mockResolvedValue({
      id: 'user-1', profileStatus: 'active', profileFormVersion: CURRENT_PROFILE_FORM_VERSION
    });
    TestBed.configureTestingModule({ providers: [
      provideRouter(guardRoutes(routes)),
      { provide: I18nService, useValue: { ensureLanguageLoaded, useLandingLanguage } },
      { provide: SessionService, useValue: {
        currentSession: () => storedSession, ensureSession
      } },
      { provide: WorkspaceUsersService, useValue: {
        localModeEnabled: false, peekCachedUserById, loadUserById
      } }
    ] });
  });

  afterEach(() => TestBed.resetTestingModule());

  it('routes all public languages, workspaces and article slugs to the existing entry page', async () => {
    storedSession = null;
    const harness = await RouterTestingHarness.create();
    const router = TestBed.inject(Router);
    const entry = routes.find(route => route.path === 'entry')!;
    expect(routes.find(route => route.matcher)?.loadComponent).toBe(entry.loadComponent);
    for (const lang of ['en', 'hu', 'de', 'es']) {
      for (const mode of ['dating', 'work', 'community']) {
        for (const suffix of ['', '/articles/first-post']) {
          const url = `/${lang}/${mode}${suffix}`;
          await harness.navigateByUrl(url);
          expect(router.url).toBe(url);
          expect(router.routerState.snapshot.root.firstChild?.params).toEqual(
            suffix ? { lang, mode, slug: 'first-post' } : { lang, mode });
          expect(useLandingLanguage).toHaveBeenLastCalledWith(lang);
        }
      }
    }
    expect(ensureSession).not.toHaveBeenCalled();
  });

  it.each(['/xx/work', '/en/admin', '/de/work/articles', '/hu/work/other/post'])(
    'keeps the existing fallback for %s', async url => {
      storedSession = null;
      await RouterTestingHarness.create(url);
      expect(TestBed.inject(Router).url).toBe('/');
      expect(useLandingLanguage).not.toHaveBeenCalled();
    });

  it('loads localized guides for a restored local session entering Game directly', async () => {
    storedSession = { kind: 'demo', userId: 'demo-member', sessionId: 'demo-session' };
    const ensureReady = vi.fn().mockResolvedValue(undefined);
    TestBed.overrideProvider(WorkspaceUsersService, { useValue: { localModeEnabled: true, loadUserById } });
    TestBed.overrideProvider(WorkspaceStaticContentSeed, { useValue: { ensureReady } });
    await RouterTestingHarness.create('/game');
    expect(TestBed.inject(Router).url).toBe('/game');
    expect(ensureReady).toHaveBeenCalledTimes(1);
    expect(loadUserById).not.toHaveBeenCalled();
  });

  it('keeps the English text reference out of a public landing visit', async () => {
    storedSession = null;
    await RouterTestingHarness.create('/entry');
    expect(TestBed.inject(Router).url).toBe('/entry');
    expect(ensureLanguageLoaded).not.toHaveBeenCalled();
  });

  it('authenticates once across the root-to-game redirect and still loads the server user', async () => {
    await RouterTestingHarness.create('/');
    expect(TestBed.inject(Router).url).toBe('/game');
    expect(ensureSession).toHaveBeenCalledTimes(1);
    expect(loadUserById).toHaveBeenCalledExactlyOnceWith(undefined, 8000);
    expect(ensureLanguageLoaded).not.toHaveBeenCalled();
  });

  it.each([
    ['admin', { admin: true }],
    ['operator', { operator: true }]
  ])('authenticates once when the cached role routes to %s', async (destination, role) => {
    peekCachedUserById.mockReturnValue({ id: 'user-1', ...role });
    loadUserById.mockResolvedValue({ id: 'user-1', ...role });
    await RouterTestingHarness.create('/');
    expect(TestBed.inject(Router).url).toBe(`/${destination}`);
    expect(ensureSession).toHaveBeenCalledTimes(1);
    expect(loadUserById).toHaveBeenCalledTimes(1);
  });

  it('rejects an invalid saved session at the protected destination', async () => {
    ensureSession.mockResolvedValue(null);
    await RouterTestingHarness.create('/');
    expect(TestBed.inject(Router).url).toBe('/entry?redirect=%2Fgame');
    expect(ensureSession).toHaveBeenCalledTimes(1);
    expect(loadUserById).not.toHaveBeenCalled();
  });

  it('does not trust a cached admin role when the server returns a member', async () => {
    peekCachedUserById.mockReturnValue({ id: 'user-1', admin: true });
    await RouterTestingHarness.create('/');
    expect(TestBed.inject(Router).url).toBe('/game');
    expect(loadUserById).toHaveBeenCalledTimes(2);
  });

  it('still requires onboarding according to the server profile', async () => {
    loadUserById.mockResolvedValue({ id: 'user-1', profileStatus: 'onboarding' });
    await RouterTestingHarness.create('/');
    expect(TestBed.inject(Router).url).toBe('/entry?redirect=%2Fgame&onboarding=1');
    expect(ensureSession).toHaveBeenCalledTimes(1);
  });

  it('keeps signed-out visitors on the public entry page', async () => {
    storedSession = null;
    await RouterTestingHarness.create('/');
    expect(TestBed.inject(Router).url).toBe('/');
    expect(ensureSession).not.toHaveBeenCalled();
    expect(loadUserById).not.toHaveBeenCalled();
  });

  it.each([
    [{ id: 'demo-member', profileStatus: 'active', profileFormVersion: CURRENT_PROFILE_FORM_VERSION }, '/game'],
    [{ id: 'demo-member', profileStatus: 'onboarding' }, '/entry?redirect=%2Fgame&onboarding=1'],
    [null, '/entry?redirect=%2Fgame']
  ])('validates an HTTP demo session at its destination (%s)', async (user, destination) => {
    storedSession = { kind: 'demo', userId: 'demo-member', sessionId: 'demo-session' };
    loadUserById.mockResolvedValue(user);
    await RouterTestingHarness.create('/game');
    expect(TestBed.inject(Router).url).toBe(destination);
    expect(loadUserById).toHaveBeenCalledExactlyOnceWith('demo-member', 8000);
  });

  it('checks authentication again on a later protected navigation', async () => {
    const harness = await RouterTestingHarness.create('/');
    await harness.navigateByUrl('/entry');
    ensureSession.mockResolvedValue(null);
    await harness.navigateByUrl('/game');
    expect(TestBed.inject(Router).url).toBe('/entry?redirect=%2Fgame');
    expect(ensureSession).toHaveBeenCalledTimes(2);
  });

  it('waits for authentication before fetching the user or activating a protected page', async () => {
    const harness = await RouterTestingHarness.create();
    let resolveSession!: (session: AppSession | null) => void;
    ensureSession.mockReturnValue(new Promise<AppSession | null>(resolve => {
      resolveSession = resolve;
    }));
    const navigation = harness.navigateByUrl('/');
    await vi.waitFor(() => expect(ensureSession).toHaveBeenCalledTimes(1));
    expect(loadUserById).not.toHaveBeenCalled();
    expect(harness.routeNativeElement).toBeNull();
    resolveSession(firebaseSession);
    await navigation;
    expect(TestBed.inject(Router).url).toBe('/game');
    expect(loadUserById).toHaveBeenCalledTimes(1);
  });

  it('does not admit a saved session when the server user lookup fails', async () => {
    loadUserById.mockRejectedValue(new Error('Unavailable'));
    await RouterTestingHarness.create('/');
    expect(TestBed.inject(Router).url).toBe('/entry?redirect=%2Fgame');
    expect(ensureSession).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['member', {}],
    ['admin', { admin: true }],
    ['operator', { operator: true }]
  ])('keeps authenticated %s on the MCP consent route with its OAuth parameters', async (_name, role) => {
    loadUserById.mockResolvedValue({ id: 'user-1', profileFormVersion: CURRENT_PROFILE_FORM_VERSION, ...role });
    const url = '/mcp/authorize?client_id=qa-client&state=qa-state';
    await RouterTestingHarness.create(url);
    expect(TestBed.inject(Router).url).toBe(url);
    expect(ensureSession).toHaveBeenCalledTimes(1);
    expect(loadUserById).toHaveBeenCalledExactlyOnceWith(undefined, 8000);
  });

  it.each([
    ['admin', { admin: true }],
    ['operator', { operator: true }]
  ])('still redirects %s away from member gameplay', async (destination, role) => {
    loadUserById.mockResolvedValue({ id: 'user-1', ...role });
    await RouterTestingHarness.create('/game');
    expect(TestBed.inject(Router).url).toBe(`/${destination}`);
  });

  it.each(['admin', 'operator'])('allows a verified dual-role profile on its requested %s route', async role => {
    loadUserById.mockResolvedValue({ id: 'user-1', admin: true, operator: true });
    await RouterTestingHarness.create('/' + role);
    expect(TestBed.inject(Router).url).toBe('/' + role);
    expect(loadUserById).toHaveBeenCalledExactlyOnceWith(undefined);
  });

  it.each(['admin', 'operator'])('preserves the requested %s route on failed account lookup', async role => {
    loadUserById.mockRejectedValue(new Error('Unavailable'));
    await RouterTestingHarness.create('/' + role);
    expect(TestBed.inject(Router).url).toBe('/entry?redirect=%2F' + role);
  });

  it('retains the OAuth destination when consent requires login', async () => {
    ensureSession.mockResolvedValue(null);
    const url = '/mcp/authorize?client_id=qa-client&state=qa-state';
    await RouterTestingHarness.create(url);
    const result = TestBed.inject(Router).parseUrl(TestBed.inject(Router).url);
    expect(result.root.children['primary'].segments[0].path).toBe('entry');
    expect(result.queryParams['redirect']).toBe(url);
    expect(loadUserById).not.toHaveBeenCalled();
  });

  it('does not activate MCP consent when the authenticated profile cannot be loaded', async () => {
    loadUserById.mockRejectedValue(new Error('Unavailable'));
    await RouterTestingHarness.create('/mcp/authorize');
    expect(TestBed.inject(Router).url).toBe('/entry?redirect=%2Fmcp%2Fauthorize');
  });
});
