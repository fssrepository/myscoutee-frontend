import { vi } from 'vitest';

// Each case represents a fresh page: adapters/storage scope are fixed at bootstrap.
describe('Workspace failover', () => {
  const base = document.baseURI;
  const snapshot = (ready: boolean, age = 0) => {
    let element = document.getElementById('myscoutee-runtime-status');
    if (!element) {
      element = document.createElement('script'); element.id = 'myscoutee-runtime-status';
      element.setAttribute('type', 'application/json'); document.head.append(element);
    }
    element.textContent = JSON.stringify({ ready, checkedAt: Math.floor(Date.now() / 1000) - age });
  };
  let mode: typeof import('../../../../environments/environment').environment;
  let failover: typeof import('@fssrepository/myscoutee-base/app/shared/core/common/demo-failover');
  let connectivity: typeof import('@fssrepository/myscoutee-base/app/shared/core/common/backend-connectivity');
  let fetchStatus: ReturnType<typeof vi.fn>;
  beforeEach(async () => {
    vi.resetModules();
    await import('../../../../backend');
    localStorage.clear();
    snapshot(true);
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    vi.stubGlobal('location', { pathname: new URL(base).pathname, reload: vi.fn() });
    mode = (await import('../../../../environments/environment')).environment;
    Object.assign(mode, { activitiesDataSource: 'http', operatorRegistryDataSource: 'session',
      firebaseLoginEnabled: true, firebaseMessagingEnabled: true,
      paymentIntegrationEnabled: true, paymentSimulatorConfigUrl: '/api/payment' });
    fetchStatus = vi.fn();
    vi.stubGlobal('fetch', fetchStatus);
    failover = await import('@fssrepository/myscoutee-base/app/shared/core/common/demo-failover');
    connectivity = await import('@fssrepository/myscoutee-base/app/shared/core/common/backend-connectivity');
  });
  afterEach(() => {
    document.querySelector('[data-test-popup]')?.remove();
    document.getElementById('myscoutee-runtime-status')?.remove();
    localStorage.clear();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it.each(['down', 'stale', 'invalid', 'missing'])('uses existing local adapters for an anonymous %s snapshot', async state => {
    snapshot(state !== 'down', state === 'stale' ? 30 : 0);
    if (state === 'invalid') document.getElementById('myscoutee-runtime-status')!.textContent = '<!--# include -->';
    if (state === 'missing') document.getElementById('myscoutee-runtime-status')!.remove();
    await failover.prepareDemoFailover();
    expect(fetchStatus).not.toHaveBeenCalled();
    expect(mode.activitiesDataSource).toBe('local');
    expect(mode.operatorRegistryDataSource).toBe('local');
    expect(mode.firebaseLoginEnabled).toBe(false);
    expect(mode.paymentIntegrationEnabled).toBe(false);
    expect(connectivity.backendUnavailable()).toBe(true);
    expect(localStorage.length).toBe(0);
    expect(failover.demoFailoverLocalUser()).toBeNull();
  });

  it('resumes a server demo over LAN HTTP without Web Crypto', async () => {
    vi.stubGlobal('crypto', {});
    vi.stubGlobal('location', { pathname: '/game', reload: vi.fn() });
    const session = JSON.stringify({ kind: 'demo', userId: 'bf057de7c586eede7e84bdc7' });
    localStorage.setItem('myscoutee.http.session.v1', session);
    await failover.prepareDemoFailover();
    await failover.checkDemoFailover();
    expect(mode.activitiesDataSource).toBe('http');
    expect(localStorage.getItem('myscoutee.http.session.v1')).toBe(session);
    expect(localStorage.getItem('myscoutee.demo.session.v1')).toBeNull();
    expect(fetchStatus).not.toHaveBeenCalled();
    expect(location.reload).not.toHaveBeenCalled();
  });

  it('leaves article image URLs alone when HTTP is healthy', async () => {
    await failover.prepareDemoFailover();
    const { WORKSPACE_IMAGE_URLS } = await import('./workspace-images');
    const path = 'assets/articles/community-fault.webp';
    expect(mode.activitiesDataSource).toBe('http');
    expect(WORKSPACE_IMAGE_URLS.resolveSourceUrl(path)).toBe(path);
  });

  it('uses the precached illustration for standalone article images missing from an HTTP build', async () => {
    snapshot(false);
    await failover.prepareDemoFailover();
    const { WORKSPACE_IMAGE_URLS } = await import('./workspace-images');
    const { IdeaPostsService } = await import('../base/services/content/idea-posts.service');
    const { SeedIdeaPostsBuilder } = await import('../local/seed/builders/content/idea-posts-seed.builder');
    const service: InstanceType<typeof IdeaPostsService> = Object.create(IdeaPostsService.prototype);
    const imageUrl = 'assets/articles/community-fault.webp';
    const original = 'https://cdn.example.org/' + imageUrl;
    const fallback = 'assets/idea/article-fallback.svg';
    expect(WORKSPACE_IMAGE_URLS.resolveSourceUrl('/' + imageUrl)).toBe(fallback);
    const posts = SeedIdeaPostsBuilder.buildDefaultPosts().filter(post => post.imageUrl?.startsWith('assets/articles/'));
    expect(new Set(posts.map(post => post.imageUrl)).size).toBe(12);
    for (const card of service.publishedIdeaInfoCards(posts)) {
      expect(card.imageUrl).toBe(fallback);
      expect(card.eagerDetail?.imageUrl).toBe(fallback);
      expect(card.eagerDetail?.contentHtml).toContain(fallback);
      expect(card.eagerDetail?.contentHtml).not.toContain('assets/articles/');
    }
    const contentHtml = `<img src='${original}'>`;
    const [external] = service.publishedIdeaInfoCards([{ ...posts[0], imageUrl: original, contentHtml }]);
    expect(external.eagerDetail).toMatchObject({ imageUrl: original, contentHtml });
    expect(WORKSPACE_IMAGE_URLS.resolveSourceUrl('/media/public?key=images/system/test.webp'))
      .toBe('/media/public?key=images/system/test.webp');
  });

  it.each(['/game'])('retains a selected local demo on workspace reload at %s', async path => {
    snapshot(false);
    vi.stubGlobal('location', { pathname: path, reload: vi.fn() });
    const selected = JSON.stringify({ kind: 'demo', userId: 'selected-local-demo' });
    localStorage.setItem('myscoutee.demo.session.v1', selected);
    await failover.prepareDemoFailover();
    expect(mode.activitiesDataSource).toBe('local');
    expect(localStorage.getItem('myscoutee.demo.session.v1')).toBe(selected);
    expect(localStorage.getItem('myscoutee.http.session.v1')).toBeNull();
    expect(fetchStatus).not.toHaveBeenCalled();
  });
});
