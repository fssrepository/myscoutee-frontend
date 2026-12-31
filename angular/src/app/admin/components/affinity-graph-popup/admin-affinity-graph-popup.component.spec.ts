import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { AppRuntimeStore } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/app/app-runtime.store';
import { LazyBgImageDirective, UI_TRANSLATIONS } from '@fssrepository/myscoutee-components';
import { AdminAffinityGraphService, I18nService } from '../../../shared/core';
import { AdminMenuStore } from '../../../shared/ui/context/stores/admin/admin-menu.store';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';
import { AdminAffinityGraphPopupComponent } from './admin-affinity-graph-popup.component';

describe('AdminAffinityGraphPopupComponent', () => {
  async function setup() {
    const activePopup = signal('affinity-graph');
    const activeUserId = signal(' admin ');
    const closePopup = vi.fn(() => activePopup.set(''));
    const translations = { revision: signal(0), translate: (key: string) => key };
    const graph = {
      loadInitialGraph: vi.fn().mockResolvedValue({ nodes: [] }),
      loadForests: vi.fn().mockResolvedValue({ forests: [] }),
      loadNeighborhood: vi.fn().mockResolvedValue({ depth: 2 }),
      loadTile: vi.fn().mockResolvedValue({ z: 2 })
    };
    TestBed.configureTestingModule({ providers: [
      { provide: ExplanationGuideService, useValue: { registerContext: () => vi.fn(), popupOpen: () => false } },
      { provide: UI_TRANSLATIONS, useValue: translations },
      { provide: I18nService, useValue: translations },
      { provide: AdminMenuStore, useValue: { activePopup, closePopup } },
      { provide: AdminAffinityGraphService, useValue: graph },
      { provide: AppRuntimeStore, useValue: { isDataSourceAvailable: () => true } },
      { provide: WorkspaceUserProfileStore, useValue: { activeUserId } }
    ] });
    const fixture = TestBed.createComponent(AdminAffinityGraphPopupComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();
    await Promise.resolve();
    fixture.detectChanges();
    const frame = fixture.nativeElement.querySelector('iframe') as HTMLIFrameElement;
    const target = frame.contentWindow!;
    const post = vi.spyOn(target, 'postMessage').mockImplementation(() => {});
    const send = (payload: object, origin = window.location.origin, source: Window | null = target) =>
      window.dispatchEvent(new MessageEvent('message', {
        origin, source, data: { source: 'admin-affinity-graph', ...payload }
      }));
    const request = (method: string, params?: object, requestId = method) =>
      send({ type: 'request', method, requestId, params });
    return { component, fixture, frame, send, request, graph, post, activePopup, activeUserId, closePopup };
  }

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('shows the bundled graph, transfers zoom to the indicator and closes cleanly', async () => {
    const { frame, component, send, closePopup, fixture } = await setup();
    expect(frame.src).toMatch(/assets\/admin\/affinity-graph\/index.html\?v=\d+$/);
    expect(document.body.style.overflow).toBe('hidden');
    expect(component['graphStaticChromeVisible']()).toBe(true);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    frame.dispatchEvent(new Event('load'));
    vi.advanceTimersByTime(100);
    frame.dispatchEvent(new Event('load'));
    vi.advanceTimersByTime(219);
    expect(component['graphStaticChromeVisible']()).toBe(true);
    vi.advanceTimersByTime(1);
    expect(component['graphStaticChromeVisible']()).toBe(false);
    send({ type: 'state', zoomProgress: 1.4 });
    expect(component['graphZoomProgress']()).toBe(1);
    send({ type: 'state', zoomProgress: 'invalid' });
    expect(component['graphZoomProgress']()).toBe(0);
    component['affinityGraphPopupModel'].onClose!(new Event('click'));
    fixture.detectChanges();
    expect(closePopup).toHaveBeenCalledOnce();
    expect(component['graphFrameLoaded']()).toBe(false);
    expect(fixture.nativeElement.querySelector('iframe')).toBeNull();
  });

  it('forwards normalized graph queries and returns results only to the requesting frame', async () => {
    const { request, graph, component, post } = await setup();
    request('initialGraph');
    expect(component['graphDataLoading']()).toBe(true);
    request('initialGraph');
    request('forests', { minWeight: '0.2', maxWeight: 1, forestLevel: 2, limit: 3, offset: 1 });
    request('tile', { z: 2, x: 1, y: 0, componentId: ' c ', layoutVersion: ' v2 ' });
    request('neighborhood', { userId: ' u ', depth: '2' });
    request('neighborhood', {}, 'empty');
    await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(5));
    const signal = expect.any(AbortSignal);
    expect(graph.loadInitialGraph).toHaveBeenCalledExactlyOnceWith('admin', signal);
    expect(graph.loadForests).toHaveBeenCalledWith('admin', {
      minWeight: 0.2, maxWeight: 1, forestLevel: 2, limit: 3, offset: 1
    }, signal);
    expect(graph.loadTile).toHaveBeenCalledWith('admin', expect.objectContaining({
      componentId: 'c', layoutVersion: 'v2', z: 2, x: 1, y: 0
    }), signal);
    expect(graph.loadNeighborhood).toHaveBeenCalledWith('u', 2, 'admin', {}, signal);
    expect(graph.loadNeighborhood).toHaveBeenLastCalledWith('', undefined, 'admin', {}, signal);
    expect(component['graphDataLoading']()).toBe(false);
    expect(post).toHaveBeenCalledWith({ source: 'admin-affinity-graph', type: 'response',
      requestId: 'tile', ok: true, result: { z: 2 } }, window.location.origin);
  });

  it('ignores malformed, unrelated or late messages', async () => {
    const { send, graph, activePopup } = await setup();
    const valid = { type: 'request', requestId: 'x', method: 'initialGraph' };
    send(valid, 'https://other.invalid');
    send(valid, window.location.origin, null);
    send({ ...valid, source: 'another' });
    send({ type: 'request' });
    send({ type: 'request', requestId: 'x' });
    send({ type: 'cancel' });
    send({ type: 'cancel', requestId: 'missing' });
    activePopup.set('');
    send(valid);
    expect(graph.loadInitialGraph).not.toHaveBeenCalled();
  });

  it('preloads images without starting the graph progress indicator', async () => {
    const preload = vi.spyOn(LazyBgImageDirective, 'preloadImageUrl').mockResolvedValue(true);
    const { request, component, post } = await setup();
    request('lazyImage', { imageUrl: ' avatar.png ' });
    request('lazyImage', {}, 'blank');
    expect(component['graphDataLoading']()).toBe(false);
    await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(2));
    expect(preload.mock.calls).toEqual([['avatar.png'], ['']]);
    expect(post).toHaveBeenCalledWith(expect.objectContaining({ result: { imageUrl: 'avatar.png', loaded: true } }), window.location.origin);
  });

  it('reports request failures and suppresses cancelled responses', async () => {
    const { request, graph, send, post } = await setup();
    graph.loadTile.mockRejectedValueOnce('offline').mockRejectedValueOnce(new DOMException('cancelled', 'AbortError'));
    request('tile');
    request('tile', {}, 'aborted');
    graph.loadTile.mockRejectedValueOnce(new Error('too late'));
    request('tile', {}, 'cancelled');
    send({ type: 'cancel', requestId: 'cancelled' });
    request('unsupported');
    request('initialGraph');
    send({ type: 'cancel', requestId: 'initialGraph' });
    expect(graph.loadInitialGraph.mock.calls[0][1].aborted).toBe(true);
    await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(2));
    expect(post).toHaveBeenCalledWith(expect.objectContaining({ ok: false, error: 'Affinity graph request failed.' }), window.location.origin);
    expect(post).toHaveBeenCalledWith(expect.objectContaining({ ok: false, error: 'Unsupported affinity graph request: unsupported' }), window.location.origin);
  });

  it('cancels the previous profile request and releases its indicator immediately', async () => {
    const { request, graph, activeUserId, fixture, component, post } = await setup();
    let finish!: () => void;
    graph.loadInitialGraph.mockReturnValueOnce(new Promise<void>(resolve => finish = resolve));
    request('initialGraph');
    activeUserId.set('other');
    request('tile');
    expect(graph.loadTile).not.toHaveBeenCalled();
    fixture.detectChanges();
    finish();
    expect(graph.loadInitialGraph.mock.calls[0][1].aborted).toBe(true);
    expect(component['graphDataLoading']()).toBe(false);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(post).not.toHaveBeenCalled();
  });
});
