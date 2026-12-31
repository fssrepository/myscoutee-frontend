import { AdminStatsSeedBuilder } from '../../../shared/core/local/seed/builders/admin/admin-stats-seed.builder';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { UI_TRANSLATIONS } from '@fssrepository/myscoutee-components';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { I18nService, AdminStatsService, type AdminStatsDashboardDto } from '../../../shared/core';
import { AdminMenuStore } from '../../../shared/ui/context/stores/admin/admin-menu.store';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';
import { AdminStatsPopupComponent } from './admin-stats-popup.component';

function dashboard(): AdminStatsDashboardDto {
  const timeline = ['first', 'last'].map((dateKey, index) => ({
    dateKey, label: dateKey, registrations: 0, activeUsers: index + 1, ratings: 0,
    events: 0, assets: 0, messages: 0, moderation: 0
  }));
  return {
    generatedAtIso: '', source: 'demo', healthScore: 0, healthLabelKey: '', healthSummaryKey: '',
    kpis: [], segments: [], attention: [], topCities: [], topTopics: [], timeline,
    eventTypes: [], activityMix: [],
    graph: {
      healthScore: 0, healthLabelKey: '', insightKey: '', metrics: [], signals: [], timeline: [],
      communities: [{ key: 'city', labelKey: '', value: 10, total: 20 }],
      bridgeUsers: [{ key: 'bridge', labelKey: '', value: 1 }]
    }
  };
}

describe('admin stats chart', () => {
  function setup(render = false) {
    const activePopup = signal<string | null>('stats');
    const activeUserId = signal('admin');
    const closePopup = vi.fn(() => activePopup.set(null));
    const loadStatsDashboard = vi.fn().mockResolvedValue(dashboard());
    TestBed.configureTestingModule({ providers: [
      { provide: ExplanationGuideService, useValue: { registerContext: () => vi.fn(), popupOpen: () => false } },
      { provide: UI_TRANSLATIONS, useValue: { revision: signal(0), translate: (key: string) => key } },
      { provide: AdminMenuStore, useValue: { activePopup, closePopup } },
      { provide: AdminStatsService, useValue: { loadStatsDashboard } },
      { provide: I18nService, useValue: { revision: signal(0), translate: () => 'Snapshot' } },
      { provide: WorkspaceUserProfileStore, useValue: { activeUserId } }
    ] });
    const fixture = render ? TestBed.createComponent(AdminStatsPopupComponent) : null;
    const component = fixture?.componentInstance ?? TestBed.runInInjectionContext(() => new AdminStatsPopupComponent());
    return { component, fixture, activePopup, activeUserId, closePopup, loadStatsDashboard };
  }

  it('discards the previous admin snapshot when the active profile changes during the request', async () => {
    const { component, activeUserId, loadStatsDashboard } = setup();
    let finish!: (data: AdminStatsDashboardDto) => void;
    loadStatsDashboard.mockReturnValueOnce(new Promise<AdminStatsDashboardDto>(resolve => finish = resolve));
    TestBed.tick();
    await Promise.resolve();
    expect(loadStatsDashboard).toHaveBeenCalledExactlyOnceWith('admin');
    activeUserId.set('work');
    TestBed.tick();
    await Promise.resolve();
    finish({ ...dashboard(), generatedAtIso: 'previous admin' });
    await Promise.resolve();
    expect(component['stats']()?.generatedAtIso).toBe('');
    expect(loadStatsDashboard.mock.calls).toEqual([['admin'], ['work']]);
  });

  it('does not send a request after closing before the queued load', async () => {
    const { activePopup, loadStatsDashboard } = setup();
    TestBed.tick();
    activePopup.set(null);
    TestBed.tick();
    await Promise.resolve();
    expect(loadStatsDashboard).not.toHaveBeenCalled();
  });

  it('moves the cursor without rebuilding the series and follows the same date on refresh', () => {
    TestBed.configureTestingModule({ providers: [
      { provide: AdminMenuStore, useValue: { activePopup: signal(null) } },
      { provide: AdminStatsService, useValue: {} },
      { provide: WorkspaceUserProfileStore, useValue: {} }
    ] });
    const component = TestBed.runInInjectionContext(() => new AdminStatsPopupComponent());
    const data = dashboard();
    component['stats'].set(data);
    const chart = component['dashboard']()!;
    expect(chart.series[0].points).toBe('12,58 288,22');
    expect(component['marker']()?.dateKey).toBe('last');
    component['timeline'].selected.set(data.timeline[0]);
    expect(component['marker']()).toMatchObject({ dateKey: 'first', x: 12, y: 58 });
    expect(component['dashboard']()!.series).toBe(chart.series);
    expect(component['graphMarker']()).toBeUndefined();
    expect(component['graph']()!.links[0]).toMatchObject({ from: [26, 28], to: [26, 28] });
    component['stats'].set({ ...data, timeline: [{ ...data.timeline[0], activeUsers: 5 }, data.timeline[1]] });
    expect(component['marker']()).toMatchObject({ dateKey: 'first', activeUsers: 5, y: 22 });
    component['stats'].set({ ...data, timeline: [] });
    expect(component['marker']()).toBeUndefined();
  });

  it('disables refresh during a request, handles failure and resets help on close', async () => {
    const { component, loadStatsDashboard, closePopup, activePopup } = setup();
    const model = component['statsPopupModel'];
    const click = (id: string) => model().onAction!({ action: { id, icon: 'refresh' }, sourceEvent: new Event('click') });
    TestBed.tick();
    expect(component['dashboard']()).toBeNull();
    expect(component['graph']()).toBeNull();
    expect(model().subtitle).toBe('Snapshot');
    expect(model().headerActions?.[0].disabled).toBe(true);
    click('stats-refresh');
    await Promise.resolve();
    await Promise.resolve();
    expect(loadStatsDashboard).toHaveBeenCalledOnce();
    click('other');
    expect(loadStatsDashboard).toHaveBeenCalledOnce();
    loadStatsDashboard.mockRejectedValueOnce(new Error('offline')).mockRejectedValueOnce('unknown');
    click('stats-refresh');
    await Promise.resolve();
    expect(component['error']()).toBe('offline');
    click('stats-refresh');
    await Promise.resolve();
    expect(component['error']()).toBe('Unable to load stats.');
    loadStatsDashboard.mockResolvedValueOnce(AdminStatsSeedBuilder.buildSeedDemoStatsSnapshot());
    click('stats-refresh');
    await Promise.resolve();
    expect(component['error']()).toBe('');
    expect(model().subtitle).toMatch(/^Snapshot: /);
    component['openGraphHelp']();
    expect(component['graphHelpOpen']()).toBe(true);
    component['graphHelpPopupModel'].onClose!(new Event('click'));
    expect(component['graphHelpOpen']()).toBe(false);
    component['openGraphHelp']();
    model().onClose!(new Event('click'));
    TestBed.tick();
    expect(closePopup).toHaveBeenCalledOnce();
    expect(component['graphHelpOpen']()).toBe(false);
    activePopup.set('stats');
    TestBed.tick();
    expect(component['stats']()).toBeNull();
    await Promise.resolve();
    await Promise.resolve();
    expect(component['loading']()).toBe(false);
  });

  it('ignores a rejection after dismissal and clears the loading state', async () => {
    const { component, loadStatsDashboard, activePopup } = setup();
    loadStatsDashboard.mockRejectedValueOnce(new Error('old'));
    TestBed.tick();
    await Promise.resolve();
    activePopup.set(null);
    TestBed.tick();
    await Promise.resolve();
    expect(component['loading']()).toBe(false);
    expect(component['error']()).toBe('');
  });

  it('shows bounded graph labels and chooses the four highest priority suggestions', () => {
    const { component } = setup();
    const data: AdminStatsDashboardDto = AdminStatsSeedBuilder.buildSeedDemoStatsSnapshot();
    const graph = data.graph;
    graph.healthScore = 90;
    data.kpis[0].percent = 0;
    data.segments[0].healthPercent = 0;
    data.timeline[0].assets = 1;
    data.timeline[0].events = 2;
    graph.communities = [{ key: 'city', label: ' Downtown ', value: 1234, total: 1300, labelKey: '' },
      { key: '', labelKey: '', value: 0 }];
    for (const item of graph.signals) item.value = 50;
    graph.signals.find(item => item.key === 'reachability-2-hop')!.value = 70;
    component['stats'].set(data);
    expect(component['dashboard']()?.segments[0].percent).toBe(0);
    expect(component['graph']()?.nodes[0]).toMatchObject({ compact: '1.2k', displayLabel: 'Downtown' });
    expect(component['graph']()?.actions.map(item => item.key)).toEqual(['keep-balance']);
    component['selectGraphFocus']('Downtown', 1234);
    expect(component['selectedGraphFocus']()).toEqual({ label: 'Downtown', value: '1234' });
    graph.signals.forEach(item => item.value = item.key === 'largest-community' ? 85 : 0);
    graph.metrics = [];
    component['stats'].set({ ...data });
    expect(component['graph']()?.actions.map(item => item.key)).toEqual([
      'collect-evidence', 'increase-reach', 'activate-bridges', 'open-discovery'
    ]);
    graph.signals.forEach(item => item.value = item.key === 'clustering' ? 90 : 60);
    component['stats'].set({ ...data });
    expect(component['graph']()?.actions.map(item => item.key)).toEqual(['collect-evidence', 'activate-bridges', 'break-cliques']);
  });

  it('keeps graph and activity selections independent through dragging and pointer loss', () => {
    const { component } = setup();
    const data: AdminStatsDashboardDto = AdminStatsSeedBuilder.buildSeedDemoStatsSnapshot();
    component['stats'].set(data);
    const timeline = component['timeline'];
    const graph = component['graphTimeline'];
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    Object.assign(svg, {
      setPointerCapture: vi.fn(), hasPointerCapture: vi.fn().mockReturnValue(true), releasePointerCapture: vi.fn(),
      getBoundingClientRect: () => ({ left: 10, width: 300 })
    });
    const event = { currentTarget: svg, clientX: -20, pointerId: 7, preventDefault: vi.fn() } as unknown as PointerEvent;
    timeline.start(event, []);
    expect(timeline.dragging()).toBe(false);
    timeline.start(event, data.timeline);
    expect(svg.setPointerCapture).toHaveBeenCalledWith(7);
    expect(component['marker']()?.dateKey).toBe(data.timeline[0].dateKey);
    expect(component['graphMarker']()?.dateKey).toBe(data.graph.timeline.at(-1)?.dateKey);
    timeline.move({ ...event, clientX: 500 }, data.timeline);
    expect(component['marker']()?.dateKey).toBe(data.timeline.at(-1)?.dateKey);
    timeline.end(event);
    expect(svg.releasePointerCapture).toHaveBeenCalledWith(7);
    graph.start(event, data.graph.timeline);
    expect(component['graphMarker']()?.dateKey).toBe(data.graph.timeline[0].dateKey);
    graph.end();
    expect(graph.dragging()).toBe(false);
    timeline.move(event, []);
    timeline.start({ ...event, currentTarget: null }, data.timeline);
    timeline.end({ ...event, currentTarget: null });
    expect(svg.releasePointerCapture).toHaveBeenCalledOnce();
  });

  it('renders the two charts, accepts keyboard focus and retains them under the refresh indicator', async () => {
    const { fixture, component, loadStatsDashboard } = setup(true);
    const data = AdminStatsSeedBuilder.buildSeedDemoStatsSnapshot();
    loadStatsDashboard.mockResolvedValue(data);
    fixture!.detectChanges();
    const host = fixture!.nativeElement as HTMLElement;
    expect(host.querySelector('.stats-loading-state')).not.toBeNull();
    await Promise.resolve();
    await Promise.resolve();
    fixture!.detectChanges();
    const plots = host.querySelectorAll('.stats-timeline-chart svg');
    expect(plots).toHaveLength(2);
    plots[0].querySelector('.stats-timeline-hit')!.dispatchEvent(new Event('focus'));
    plots[1].querySelector('.stats-timeline-hit')!.dispatchEvent(new Event('focus'));
    expect(component['marker']()?.dateKey).toBe(data.timeline[0].dateKey);
    expect(component['graphMarker']()?.dateKey).toBe(data.graph.timeline[0].dateKey);
    component['statsPopupModel']().onAction!({ action: { id: 'stats-refresh', icon: 'refresh' }, sourceEvent: new Event('click') });
    fixture!.detectChanges();
    expect(host.querySelector('.stats-loading-overlay')).not.toBeNull();
    expect(host.querySelectorAll('.stats-timeline-chart svg')).toHaveLength(2);
    await Promise.resolve();
    fixture!.detectChanges();
    expect(host.querySelector('.stats-loading-overlay')).toBeNull();
  });

  it('handles an empty snapshot without selecting a day or drawing a nonzero ring', async () => {
    const { component, loadStatsDashboard } = setup();
    const data = dashboard();
    data.timeline = [];
    Reflect.deleteProperty(data, 'healthScore');
    loadStatsDashboard.mockResolvedValue(data);
    TestBed.tick();
    await Promise.resolve();
    await Promise.resolve();
    expect(component['marker']()).toBeUndefined();
    expect(component['dashboard']()?.ring['background']).toContain(' 0deg,');
  });
});
