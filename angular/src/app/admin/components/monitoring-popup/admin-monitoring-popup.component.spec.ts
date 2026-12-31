import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { UI_TRANSLATIONS } from '@fssrepository/myscoutee-components';
import { AdminMonitoringService, I18nService } from '../../../shared/core';
import { AdminMonitoringSeedBuilder } from '../../../shared/core/local/seed/builders/admin/admin-monitoring-seed.builder';
import { AdminMenuStore } from '../../../shared/ui/context/stores/admin/admin-menu.store';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';
import { AdminMonitoringPopupComponent } from './admin-monitoring-popup.component';

describe('AdminMonitoringPopupComponent', () => {
  function setup() {
    const activePopup = signal('monitoring');
    const activeUserId = signal('admin');
    const closePopup = vi.fn(() => activePopup.set(''));
    const translations = { revision: signal(0), translate: (key: string) => key };
    const state = AdminMonitoringSeedBuilder.buildDefaultMonitoringState();
    state.filterCounts = { all: 8, watch: 7, workers: 2, domains: 5, delivery: 1 };
    const loadMonitoringState = vi.fn().mockResolvedValue(state);
    TestBed.configureTestingModule({ providers: [
      { provide: ExplanationGuideService, useValue: { registerContext: () => vi.fn(), popupOpen: () => false } },
      { provide: UI_TRANSLATIONS, useValue: translations },
      { provide: I18nService, useValue: translations },
      { provide: AdminMenuStore, useValue: { activePopup, closePopup } },
      { provide: AdminMonitoringService, useValue: { loadMonitoringState, monitoringLoadProgressWindowMs: () => 2048 } },
      { provide: WorkspaceUserProfileStore, useValue: { activeUserId } }
    ] });
    const fixture = TestBed.createComponent(AdminMonitoringPopupComponent);
    const component = fixture.componentInstance;
    const model = component['monitoringPopupModel'];
    return { fixture, host: fixture.nativeElement as HTMLElement, component, model, activePopup, activeUserId, closePopup, loadMonitoringState, state };
  }

  it('clears stale cards and permits a retry after a filter request fails', async () => {
    const { fixture, host, component, loadMonitoringState } = setup();
    fixture.detectChanges();
    await Promise.resolve();
    await Promise.resolve();
    fixture.detectChanges();
    expect(host.querySelectorAll('.monitoring-card')).toHaveLength(8);
    loadMonitoringState.mockRejectedValueOnce(new Error('offline'));
    await component['selectFilter']('delivery');
    fixture.detectChanges();
    expect(host.querySelector('.monitoring-error')).not.toBeNull();
    expect(host.querySelectorAll('.monitoring-card')).toHaveLength(0);
    loadMonitoringState.mockResolvedValueOnce({ categories: [] });
    await component['selectFilter']('delivery');
    expect(loadMonitoringState.mock.calls).toEqual([['admin', 'all'], ['admin', 'delivery'], ['admin', 'delivery']]);
    const control = component['monitoringPopupModel']().headerControls![0];
    if (!('kind' in control) || control.kind !== 'menu') throw new Error('Expected the monitoring menu');
    expect(control.model!.groups![0].items![0].counter).toBe(0);
    expect(component['error']()).toBe('');
  });

  it('never sends a queued request after dismissal', async () => {
    const { fixture, activePopup, loadMonitoringState } = setup();
    fixture.detectChanges();
    activePopup.set('');
    fixture.detectChanges();
    await Promise.resolve();
    expect(loadMonitoringState).not.toHaveBeenCalled();
  });

  it('renders scoped filter counters and avoids duplicate requests while loading', async () => {
    const { component, fixture, model, state, host, closePopup, loadMonitoringState } = setup();
    expect(component['filteredCategories']()).toEqual([]);
    fixture.detectChanges();
    expect(model().headerControls).toEqual([]);
    expect(host.querySelector('.monitoring-loading-state')).not.toBeNull();
    await Promise.resolve();
    await Promise.resolve();
    fixture.detectChanges();
    const control = model().headerControls![0];
    if (!('kind' in control) || control.kind !== 'menu') throw new Error('Expected the monitoring menu');
    const trigger = control.model!.groups![0].items![0];
    expect(trigger).toMatchObject({ label: 'admin.monitoring.filter.all', icon: 'schema', counter: 8 });
    expect(trigger.items?.map(item => item.counter)).toEqual([8, 7, 5, 1, 2]);
    const item = trigger.items![3];
    const sourceEvent = new Event('click');
    const stop = vi.spyOn(sourceEvent, 'stopPropagation');
    model().onMenuSelect!({ control, itemSelect: { id: trigger.id, item: trigger, sourceEvent } });
    await component['selectFilter']('all');
    expect(loadMonitoringState).toHaveBeenCalledOnce();
    loadMonitoringState.mockResolvedValueOnce({ ...state, categories: state.categories.filter(c => c.key === 'notifications') });
    model().onMenuSelect!({ control, itemSelect: { id: item.id, item, sourceEvent, context: item.context } });
    expect(stop).toHaveBeenCalledOnce();
    await component['selectFilter']('delivery');
    expect(loadMonitoringState.mock.calls).toEqual([['admin', 'all'], ['admin', 'delivery']]);
    fixture.detectChanges();
    expect(host.querySelectorAll('.monitoring-card')).toHaveLength(1);
    model().onClose!(new Event('click'));
    fixture.detectChanges();
    expect(closePopup).toHaveBeenCalledOnce();
    expect(host.querySelector('.monitoring-body')).toBeNull();
  });

  it('ignores a late result on profile switch and late failure after close', async () => {
    const { component, fixture, activePopup, activeUserId, state, loadMonitoringState } = setup();
    let finish!: (value: unknown) => void;
    let fail!: (error: Error) => void;
    loadMonitoringState.mockReturnValueOnce(new Promise(resolve => finish = resolve))
      .mockReturnValueOnce(new Promise((_resolve, reject) => fail = reject));
    fixture.detectChanges();
    await Promise.resolve();
    activeUserId.set('work');
    fixture.detectChanges();
    await Promise.resolve();
    finish(state);
    await Promise.resolve();
    expect(component['state']()).toBeNull();
    expect(component['loading']()).toBe(true);
    activePopup.set('');
    fixture.detectChanges();
    fail(new Error('closed'));
    await Promise.resolve();
    expect(component['error']()).toBe('');
    expect(component['loading']()).toBe(false);
  });

  it('distinguishes empty category states and zero-valued watch and alert metrics', () => {
    const { component, state } = setup();
    const [category] = state.categories;
    const node = category.nodes[0];
    const metric = node.metrics[0];
    const cards = (['alert', 'watch', 'ok'] as const).map(health => ({ ...category, health, nodes: [] }));
    component['state'].set({ ...state, categories: [...cards, {
      ...category, health: 'ok', nodes: [{ ...node, metrics: [
        { ...metric, status: 'watch', value: 0 }, { ...metric, status: 'alert', value: 0 }
      ] }]
    }] });
    const result = component['filteredCategories']();
    expect(new Set(result.slice(0, 3).map(item => item.healthStyle['color'])).size).toBe(3);
    const [watch, alert] = result[3].nodes[0].metrics;
    expect(alert.chipStyle).toEqual(result[2].healthStyle);
    expect(watch.chipStyle).not.toEqual(alert.chipStyle);
  });
});
