import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { DialogStore } from '@fssrepository/myscoutee-components';
import { AssetsService, I18nService } from '../../../shared/core';
import type { AssetOccupancyStatDTO } from '../../../shared/core/contracts/assets/asset.interface';
import { AssetAvailabilityPopupStore } from '../../../shared/ui/context/stores/asset/asset-availability-popup.store';
import { AssetStore } from '../../../shared/ui/context/stores/asset/asset.store';
import { SubEventResourcePopupStore } from '../../../shared/ui/context/stores/event/sub-event-resource-popup.store';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';
import { AssetAvailabilityPopupComponent } from './asset-availability-popup.component';

const request = { assetId: 'boat', ownerUserId: 'owner', initialDateIso: '2026-10-12' };
const header = { assetId: 'boat', ownerUserId: 'owner', title: 'Sailboat', subtitle: 'Marina', capacity: 4 };
const page = { page: 0, pageSize: 20 };
const stat: AssetOccupancyStatDTO = {
  id: 'monday', assetId: 'boat', ownerUserId: 'owner', dateIso: request.initialDateIso,
  startAtIso: '2026-10-12T08:00:00', endAtIso: '2026-10-12T17:00:00',
  occupied: 2, capacity: 4, pendingCount: 1, pendingQuantity: 2, itemCount: 2
};

function setup() {
  const rows = vi.fn().mockResolvedValue({ items: [], total: 0 });
  const stats = vi.fn().mockResolvedValue({ items: [stat], total: 2, nextCursor: 'next' });
  const release = vi.fn();
  const registerContext = vi.fn(() => release);
  TestBed.configureTestingModule({
    providers: [
      AssetAvailabilityPopupStore, SubEventResourcePopupStore,
      { provide: AssetsService, useValue: { loadOccupancyByAssetId: rows, loadStatByAssetId: stats } },
      { provide: I18nService, useValue: { revision: () => 0, translate: (key: string) => key } },
      { provide: ExplanationGuideService, useValue: { registerContext, popupOpen: () => false } },
      { provide: AssetStore, useValue: {} },
      { provide: WorkspaceUserProfileStore, useValue: {} },
      { provide: DialogStore, useValue: {} }
    ]
  });
  const store = TestBed.inject(AssetAvailabilityPopupStore);
  const loadPopup = vi.spyOn(store, 'ensureAssetAvailabilityPopupLoaded').mockResolvedValue();
  const fixture = TestBed.createComponent(AssetAvailabilityPopupComponent);
  const component = fixture.componentInstance;
  const model = component['availabilityPopupModel'];
  const dayModel = component['dayListPopupModel'];
  const query = component['availabilityQuery'];
  const dayQuery = component['dayListQuery'];
  const load = component['availabilitySmartListLoadPage'];
  const loadDay = component['dayListSmartListLoadPage'];
  const calendar = component['availabilitySmartListConfig'].calendar!;
  function select(id: string, option: string, day = false) {
    const popup = day ? dayModel() : model();
    const control = [...(popup.headerControls ?? []), ...(popup.toolbarControls ?? [])].find(item => item.id === id);
    if (!control || !('kind' in control) || control.kind !== 'menu') throw new Error('Missing menu ' + id);
    const item = control.items!.find(value => value.id === option)!;
    popup.onMenuSelect!({ control, itemSelect: {
      id: item.id, item, context: item.context, sourceEvent: new MouseEvent('click')
    } });
  }
  return { store, component, fixture, model, dayModel, query, dayQuery, select, load, loadDay,
    rows, stats, loadPopup, calendar, release, registerContext };
}

describe('Asset availability', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  it('renders the active asset, reuses the query and releases the guide when closed', async () => {
    const { store, fixture, model, query, registerContext, release } = setup();
    store.openAvailabilityPopup(request, header);
    fixture.detectChanges();
    await fixture.whenStable();
    const host: HTMLElement = fixture.nativeElement;
    expect(host.querySelector('app-smart-list')).not.toBeNull();
    expect(model()).toMatchObject({ title: 'Sailboat', subtitle: 'Marina' });
    const first = query();
    fixture.detectChanges();
    expect(query()).toBe(first);
    expect(registerContext).toHaveBeenCalledExactlyOnceWith('assets.availability');
    model().onClose!(new MouseEvent('click'));
    fixture.detectChanges();
    expect(host.querySelector('app-smart-list')).toBeNull();
    expect(release).toHaveBeenCalledOnce();
  });

  it('does not open a list or issue requests without a valid asset and owner', async () => {
    const { store, load, loadDay, rows, stats } = setup();
    store.openAvailabilityPopup({ ...request, ownerUserId: ' ' });
    store.openDayListPopup({ ...request, assetId: ' ' });
    expect(store.availabilityPopup()).toBeNull();
    expect(store.dayListPopup()).toBeNull();
    for (const view of ['day', 'week']) {
      expect(await firstValueFrom(load({ ...page, view }))).toMatchObject({ items: [], total: 0 });
    }
    expect(await firstValueFrom(loadDay(page))).toMatchObject({ items: [], total: 0 });
    expect(rows).not.toHaveBeenCalled();
    expect(stats).not.toHaveBeenCalled();
  });

  it('forwards the active day, direction, page cursor and cancellation signal', async () => {
    const { store, load, rows, stats } = setup();
    store.openAvailabilityPopup({ ...request, filter: 'pending-requests' }, header);
    const { signal } = new AbortController();
    const result = await firstValueFrom(load({ ...page, page: 1, cursor: 'p1', direction: 'desc' }, { signal }));
    expect(rows).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      assetId: 'boat', userId: 'owner', dateIso: request.initialDateIso, page: 1, pageSize: 20,
      filter: 'pending-requests', order: 'earlier', cursor: 'p1'
    }), { signal });
    expect(result).toEqual({ items: [], total: 0, nextCursor: null });
    expect(stats).not.toHaveBeenCalled();
  });

  it.each(['week','month'] as const)('uses the %s summary endpoint and its own range without a row order', async view => {
    const { store, load, rows, stats, query, model } = setup();
    store.openAvailabilityPopup({ ...request, view }, header);
    const bounds = { rangeStart: '2026-10-01', rangeEnd: '2026-10-31' };
    const result = await firstValueFrom(load({ ...page, ...query(), ...bounds }));
    expect(stats).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      ...bounds, assetId: 'boat', userId: 'owner', filter: 'all', order: undefined, cursor: null
    }), { signal: undefined });
    expect(result).toEqual({ items: [stat], total: 2, nextCursor: 'next' });
    expect(rows).not.toHaveBeenCalled();
    expect(model().headerControls?.map(control => control.id)).toEqual(['view']);
  });

  it('does not leak view, order and filter selections into a different asset', () => {
    const { store, select, query, component } = setup();
    store.openAvailabilityPopup(request, header);
    select('order', 'asset-availability-order:earlier');
    select('filter', 'asset-availability-filter:availability:pending-requests');
    expect(query()).toMatchObject({ direction: 'desc', filters: { order: 'earlier', filter: 'pending-requests' } });
    select('view', 'availability-view:week');
    const changed = query();
    expect(changed.view).toBe('week');
    expect(changed.filters).not.toHaveProperty('order');
    component['onViewChange']('week');
    component['onViewChange']('unknown');
    expect(query()).toBe(changed);
    store.openAvailabilityPopup({ ...request, assetId: 'car' });
    expect(query()).toMatchObject({ view: 'day', direction: 'asc', filters: { order: 'later', filter: 'all' } });
  });

  it('opens the selected calendar cell and edits only the nested list range and filter', async () => {
    const { store, component, select, query, dayQuery, dayModel, loadPopup, loadDay, rows } = setup();
    store.openAvailabilityPopup({ ...request, view: 'month', filter: 'active-items' }, header);
    const original = query();
    component['onCalendarItemSelect']({
      item: stat, query: page, currentView: 'month', currentViewMode: 'month', selectMode: false,
      calendarDateIso: '2026-10-13'
    });
    expect(loadPopup).toHaveBeenCalledOnce();
    expect(dayModel().title).toBe('Sailboat');
    expect(dayQuery()).toMatchObject({ rangeStart: '2026-10-13', rangeEnd: '2026-10-13', filters: { filter: 'active-items' } });
    select('day-list-filter', 'asset-availability-filter:day-list:borrowed-items', true);
    const control = dayModel().toolbarControls!.find(item => item.id === 'day-list-date-range')!;
    if (!('kind' in control) || control.kind !== 'date-input') throw new Error('Missing date control');
    const value = { startAt: '2026-10-13', endAt: '2026-10-15', precision: 'date' as const };
    dayModel().onDateInputChange!({ control, value });
    const changed = dayQuery();
    dayModel().onDateInputChange!({ control, value });
    expect(dayQuery()).toBe(changed);
    await firstValueFrom(loadDay({ ...page, ...changed }));
    expect(rows).toHaveBeenCalledWith(expect.objectContaining({
      rangeStart: '2026-10-13', rangeEnd: '2026-10-15', filter: 'borrowed-items'
    }), expect.anything());
    dayModel().onClose!(new MouseEvent('click'));
    expect(store.dayListPopup()).toBeNull();
    expect(query()).toBe(original);
  });

  it.each([[0, 'empty'], [2, 'occupied'], [4, 'full'], [5, 'over']] as const)(
    'shows occupied capacity %i using the header fallback and announces pending requests', (occupied, colorKey) => {
      const { store, calendar } = setup();
      store.openAvailabilityPopup(request, header);
      const day = { key: stat.dateIso, date: new Date(2026, 9, 12), dayNumber: 12, inCurrentMonth: true, isToday: false };
      const counter = calendar.dayCounter!({ ...day, items: [{ ...stat, occupied, capacity: 0 }] }, page);
      expect(counter).toMatchObject({ label: occupied + '/4', colorKey, alertLabel: '1', alertAriaLabel: '1 pending' });
      expect(calendar.dayCounter!({ ...day, items: [] }, page)).toBeNull();
    }
  );

  it('places a summary on its local calendar day and drops invalid dates', () => {
    const { calendar } = setup();
    const day = new Date(2026, 9, 12);
    expect(calendar.resolveDateRange(stat, page)).toEqual({ start: day, end: day });
    expect(calendar.resolveDateRange({ ...stat, dateIso: 'invalid', startAtIso: '' }, page)).toBeNull();
  });
});
