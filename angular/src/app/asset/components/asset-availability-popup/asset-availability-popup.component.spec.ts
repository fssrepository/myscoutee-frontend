import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { DialogStore } from '@fssrepository/myscoutee-components';
import { AssetsService, I18nService } from '../../../shared/core';
import type { AssetOccupancyRowDTO, AssetOccupancyStatDTO } from '../../../shared/core/contracts/assets/asset.interface';
import { POPUP_ADAPTERS, POPUP_ADAPTER } from '../../../shared/ui/context/popup-adapter-loaders';
import { AssetAvailabilitySingleRowConverter } from '../../../shared/ui/converters/asset/asset-availability-single-row.converter';
import { AssetAvailabilityPopupStore } from '../../../shared/ui/context/stores/asset/asset-availability-popup.store';
import { ActivityStore } from '../../../shared/ui/context/stores/activity/activity.store';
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
      { provide: ActivityStore, useValue: { emitActivityResourceMemberDeltaSync: vi.fn(), patchUserCounterDeltas: vi.fn() } },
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

  const pending: AssetOccupancyRowDTO = {
    id: 'reservation', title: 'Sam', gender: 'man', userId: 'guest', ownerUserId: 'owner', assetId: 'boat',
    dateIso: stat.dateIso, requestKind: 'borrow', status: 'pending', capacity: 4, occupied: 1, remaining: 3,
    quantity: 2, pendingCount: 1, pendingQuantity: 2, menuActions: ['accept', 'remove', 'makeManager']
  };
  const metrics = { allItems: 3, pendingItems: 1, activeItems: 2, assignedItems: 1, borrowedItems: 1 };

  function booking() {
    const current = setup();
    const { store, component } = current;
    store.openAvailabilityPopup(request, { ...header, metrics });
    store.openDayListPopup(request, { ...header, metrics });
    const target = { ...pending, booking: { inventoryApplied: true, quantity: 2 } };
    const detail = { id: 'boat', type: 'Transport', quantity: 3, capacityTotal: 4, requests: [{ id: 'other' }, target] };
    const api = {
      loadOwnedAssetDetailById: vi.fn().mockResolvedValue(detail),
      saveOwnedAsset: vi.fn(async (_user: string, value: typeof detail) => value),
      makeAssetManager: vi.fn().mockResolvedValue(detail), revokeAssetManager: vi.fn().mockResolvedValue(detail)
    };
    Object.assign(TestBed.inject(AssetsService), api);
    const assets = {
      findAsset: vi.fn(), isActiveOwnerUser: vi.fn(() => true), replaceAssetCard: vi.fn(), touchUiState: vi.fn()
    };
    Object.assign(TestBed.inject(AssetStore), assets);
    const getActiveUserId = vi.fn(() => ' owner ');
    const counters = TestBed.inject(ActivityStore);
    Object.assign(TestBed.inject(WorkspaceUserProfileStore), {
      getActiveUserId, getUserProfile: () => ({ activities: { asset: { carsPending: 2, supplies: 3 } } })
    });
    const open = vi.fn();
    Object.assign(TestBed.inject(DialogStore), { open });
    Object.assign(TestBed.inject(I18nService), { translateParams: (key: string) => key });
    const choose = (id: string, row: unknown = pending) => {
      component['onRowMenuSelect']({ id, context: { card: { eagerDetail: row } } } as Parameters<
        AssetAvailabilityPopupComponent['onRowMenuSelect']>[0]);
      return open.mock.lastCall?.[0];
    };
    return { ...current, api, assets, open, choose, detail, target, getActiveUserId, counters };
  }

  it.each(['accept', 'remove'] as const)('persists %s and changes both pending counters only after success', async action => {
    const { component, store, api, choose, assets, target } = booking();
    const dialog = choose(action);
    expect(dialog.confirmTone).toBe(action === 'accept' ? 'accent' : 'danger');
    const saving = dialog.onConfirm();
    expect(component['rowMenuActions'](pending)).toEqual([]);
    expect(store.availabilityHeader()?.metrics).toEqual(metrics);
    await saving;
    const saved = api.saveOwnedAsset.mock.calls[0][1];
    expect(saved.requests[0].id).toBe('other');
    expect(target.status).toBe('pending');
    if (action === 'accept') {
      expect(saved.requests[1]).toMatchObject({ status: 'accepted', note: 'Borrow request approved by the owner.' });
      expect(saved.quantity).toBe(3);
    } else {
      expect(saved.requests).toHaveLength(1);
      expect(saved.quantity).toBe(4);
    }
    const counts = action === 'accept'
      ? { ...metrics, pendingItems: 0, activeItems: 3, borrowedItems: 2 }
      : { ...metrics, pendingItems: 0, allItems: 2 };
    expect(store.availabilityHeader()?.metrics).toEqual(counts);
    expect(store.dayListHeader()?.metrics).toEqual(counts);
    expect(component['rowMenuActions'](pending)).toEqual(pending.menuActions);
    expect(component['availabilityRevision']()).toBe(1);
    expect(component['dayListRevision']()).toBe(1);
    expect(assets.replaceAssetCard).toHaveBeenCalledExactlyOnceWith(saved, { reloadList: false, mutation: true });
    expect(assets.touchUiState).toHaveBeenCalledOnce();
  });

  it.each([
    ['Transport', 'carsPending', 'accept'],
    ['Supplies', 'suppliesPending', 'remove'],
    ['Accommodation', 'accommodationPending', 'accept']
  ])('forwards a resolved %s request to the owner and its event once', async (type, key, action) => {
    const { api, choose, detail, target, counters } = booking();
    api.loadOwnedAssetDetailById.mockResolvedValue({
      ...detail, type, requests: [{ ...target, booking: { ...target.booking, eventId: 'trip', subEventId: 'stage' } }]
    });
    await choose(action).onConfirm();
    expect(counters.emitActivityResourceMemberDeltaSync).toHaveBeenCalledExactlyOnceWith({
      ownerId: 'trip', subEventId: 'stage', assetId: 'boat', resourceType: type, pendingMemberDelta: -1
    });
    expect(counters.patchUserCounterDeltas).toHaveBeenCalledExactlyOnceWith(
      'owner', { asset: { [key]: -1 } }, expect.objectContaining({
        asset: expect.objectContaining({ carsPending: 2, supplies: 3 })
      })
    );
  });

  it('keeps new availability counts intact if the previous save completes after switching assets', async () => {
    const { store, choose, counters } = booking();
    const saving = choose('accept').onConfirm();
    store.openAvailabilityPopup({ ...request, assetId: 'van' }, { ...header, assetId: 'van', metrics });
    await saving;
    expect(store.availabilityHeader()?.metrics).toEqual(metrics);
    expect(store.dayListPopup()).toBeNull();
    expect(store.dayListHeader()).toBeNull();
    expect(counters.emitActivityResourceMemberDeltaSync).not.toHaveBeenCalled();
    expect(counters.patchUserCounterDeltas).toHaveBeenCalledOnce();
  });

  it('does not apply a second pending delta when the loaded request is already accepted', async () => {
    const { store, choose, api, detail, target, counters } = booking();
    api.loadOwnedAssetDetailById.mockResolvedValue({ ...detail, requests: [{ ...target, status: 'accepted' }] });
    await choose('accept').onConfirm();
    expect(counters.patchUserCounterDeltas).not.toHaveBeenCalled();
    expect(store.availabilityHeader()?.metrics).toEqual(metrics);
  });

  it.each(['asset', 'request', 'accept', 'remove'] as const)('leaves the list and counters intact on a failed %s check', async failure => {
    const { api, choose, assets, component, store, detail } = booking();
    if (failure === 'asset') api.loadOwnedAssetDetailById.mockResolvedValue(null);
    if (failure === 'request') api.loadOwnedAssetDetailById.mockResolvedValue({ ...detail, requests: [] });
    api.saveOwnedAsset.mockResolvedValue(detail);
    await expect(choose(failure === 'remove' ? 'remove' : 'accept').onConfirm()).rejects.toThrow('asset.requests.confirm.failure');
    expect(component['rowBusyKey']()).toBe('');
    expect(component['availabilityRevision']()).toBe(0);
    expect(store.dayListHeader()?.metrics).toEqual(metrics);
    expect(store.availabilityHeader()?.metrics).toEqual(metrics);
    expect(assets.replaceAssetCard).not.toHaveBeenCalled();
  });

  it.each(['makeManager', 'revokeManager'] as const)('patches the current menu after %s without reloading the lists', async action => {
    const { component, choose, api, store } = booking();
    const patchVisibleItemByKey = vi.fn();
    Object.assign(component, { dayListSmartList: { patchVisibleItemByKey } });
    const promoting = action === 'makeManager';
    const row = { ...pending, status: 'accepted', menuActions: [action, 'remove'] };
    const dialog = choose(action, row);
    expect(dialog.confirmTone).toBe(promoting ? 'accent' : 'warning');
    await dialog.onConfirm();
    expect((promoting ? api.makeAssetManager : api.revokeAssetManager))
      .toHaveBeenCalledExactlyOnceWith('owner', 'boat', 'guest');
    expect(api.loadOwnedAssetDetailById).not.toHaveBeenCalled();
    const patch = patchVisibleItemByKey.mock.calls[0][1];
    expect(patch(row)).toMatchObject({ isManager: promoting,
      menuActions: [promoting ? 'revokeManager' : 'makeManager', 'remove'] });
    expect(patch({ ...row, menuActions: undefined }).menuActions).toEqual([]);
    expect(component['dayListRevision']()).toBe(0);
    expect(store.dayListHeader()?.metrics).toEqual(metrics);
  });

  it('applies a manager promotion to the pending counters only after acceptance', async () => {
    const { api, choose, detail, target, counters, store } = booking();
    api.makeAssetManager.mockResolvedValue({ ...detail, requests: [{ ...target, status: 'accepted' }] });
    await choose('makeManager').onConfirm();
    expect(counters.patchUserCounterDeltas).toHaveBeenCalledOnce();
    expect(store.availabilityHeader()?.metrics?.pendingItems).toBe(0);
    expect(api.loadOwnedAssetDetailById).not.toHaveBeenCalled();
  });

  it('sends one save for repeated confirmation and ignores another owner’s counters', async () => {
    const { assets, choose, api, counters } = booking();
    const dialog = choose('accept');
    const first = dialog.onConfirm();
    const duplicate = dialog.onConfirm();
    assets.isActiveOwnerUser.mockReturnValue(false);
    await duplicate;
    await first;
    expect(api.saveOwnedAsset).toHaveBeenCalledOnce();
    expect(assets.replaceAssetCard).not.toHaveBeenCalled();
    expect(counters.patchUserCounterDeltas).not.toHaveBeenCalled();
  });

  it('ignores a stale confirmation when the original popup is replaced', async () => {
    const { store, choose, api } = booking();
    const dialog = choose('accept');
    store.openAvailabilityPopup({ ...request, assetId: 'van' });
    await dialog.onConfirm();
    expect(api.loadOwnedAssetDetailById).not.toHaveBeenCalled();
  });

  it('rejects mismatched detail and save responses before publishing counters', async () => {
    const { detail, api, choose, counters, assets } = booking();
    api.loadOwnedAssetDetailById.mockResolvedValueOnce({ ...detail, id: 'wrong' });
    await expect(choose('remove').onConfirm()).rejects.toThrow();
    expect(api.saveOwnedAsset).not.toHaveBeenCalled();
    api.saveOwnedAsset.mockResolvedValueOnce({ ...detail, id: 'wrong', requests: [] });
    await expect(choose('remove').onConfirm()).rejects.toThrow();
    expect(counters.patchUserCounterDeltas).not.toHaveBeenCalled();
    expect(assets.replaceAssetCard).not.toHaveBeenCalled();
  });

  it('prefers the visible requester and falls back to the stored request when the owner has changed', async () => {
    const { component, assets, api, target } = booking();
    const row = { ...pending, userId: undefined };
    assets.isActiveOwnerUser.mockReturnValue(false);
    assets.findAsset.mockReturnValueOnce({ requests: [{ ...target, userId: 'local' }] });
    await component['promoteAssetRequestToManager'](row);
    await component['promoteAssetRequestToManager'](row);
    expect(api.makeAssetManager.mock.calls).toEqual([['owner', 'boat', 'local'], ['owner', 'boat', 'guest']]);
    expect(assets.touchUiState).not.toHaveBeenCalled();
  });

  it('handles missing requesters, signed-out managers and rejected changes', async () => {
    const { component, api, getActiveUserId } = booking();
    api.loadOwnedAssetDetailById.mockResolvedValueOnce(null);
    await expect(component['promoteAssetRequestToManager']({ ...pending, userId: '' })).rejects.toThrow('request could not');
    getActiveUserId.mockReturnValueOnce(' ');
    await expect(component['promoteAssetRequestToManager'](pending)).rejects.toThrow('active user');
    api.makeAssetManager.mockResolvedValueOnce(null);
    api.revokeAssetManager.mockResolvedValueOnce(null);
    await expect(component['promoteAssetRequestToManager'](pending)).rejects.toThrow('Unable to promote');
    await expect(component['revokeAssetRequestManager']({ ...pending, userId: undefined })).rejects.toThrow('Unable to revoke');
  });

  it('opens the requested subevent with its existing title and ignores incomplete menu contexts', () => {
    const { component, store, choose, open, assets } = booking();
    const popup = component['resourcePopupStore'];
    const load = vi.spyOn(popup, 'ensureEventResourcePopupLoaded').mockResolvedValue();
    choose('manage', null);
    choose('manage', {});
    choose('unknown');
    choose('manage');
    expect(load).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
    assets.findAsset.mockReturnValue({ type: 'Transport' });
    choose('manage', { ...pending, eventId: 'trip', subEventId: 'ride', subEventTitle: 'Transfer',
      startAtIso: stat.startAtIso, endAtIso: stat.endAtIso });
    expect(popup.subEventResourcePopupRequest()).toMatchObject({
      ownerId: 'trip', subEventId: 'ride', parentTitle: 'Sailboat', type: 'Transport',
      subEventHeader: { name: 'Transfer', startAt: stat.startAtIso, endAt: stat.endAtIso }
    });
    store.openAvailabilityPopup(request, { ...header, type: 'Supplies' });
    choose('manage', { ...pending, eventId: 'trip', subEventId: 'meal', eventTitle: 'Lunch' });
    expect(popup.subEventResourcePopupRequest()).toMatchObject({
      ownerId: 'trip', type: 'Supplies', subEventHeader: { name: 'Sub Event', startAt: null, endAt: null }
    });
  });

  it('uses the parent header counts only on the main filter, including fractional and invalid metrics', () => {
    const { component, store } = booking();
    expect(component['filterMenuTrigger']('all', 'availability').counter).toEqual({ value: 3, max: 99 });
    expect(component['filterMenuTrigger']('all', 'day-list').counter).toBeNull();
    const counts = component['filterMenuItems']('availability');
    expect(counts.find(item => item.id.endsWith(':pending-requests'))?.counter).toEqual({ value: 1, max: 99 });
    store.openAvailabilityPopup(request, { ...header, metrics: { ...metrics, borrowedItems: 2.8, pendingItems: NaN } });
    expect(component['filterCounter']('borrowed-items', 'availability')).toBe(2);
    expect(component['filterCounter']('pending-requests', 'availability')).toBe(0);
    expect(component['filterCounter']('active-items', 'availability')).toBe(2);
    expect(component['filterMenuTrigger']('unknown' as never, 'availability').label)
      .toBe(component['filterOptions']()[0].label);
  });

  it('defaults to empty date windows and ignores unrelated controls or unchanged menu choices', () => {
    const { component, model, dayModel, query, dayQuery, store } = setup();
    expect(model()).toMatchObject({ title: 'Asset availability', subtitle: 'Time-based requests and assignments' });
    expect(dayModel()).toMatchObject({ title: 'Availability items', subtitle: null });
    expect(query().filters?.dateIso).toBeNull();
    expect(dayQuery().filters?.rangeEnd).toBeNull();
    expect(component['dayListDateRangeInputValue']()).toMatchObject({ startAt: expect.any(String), endAt: expect.any(String) });
    component['onPopupDateInputChange']({ control: { id: 'other' } } as never);
    component['onPopupMenuSelect']({ itemSelect: {} } as never);
    component['onPopupMenuSelect']({ itemSelect: { item: { context: { menu: 'other' } } } } as never);
    component['selectAvailabilityOrder']('later');
    component['selectAvailabilityFilter']('all');
    component['selectDayListFilter']('all');
    component['selectDayListRange'](null);
    component['selectDayListRange']({ startAt: '', endAt: '', precision: 'date' });
    expect(component['availabilityRevision']()).toBe(0);
    expect(component['dayListRevision']()).toBe(0);
    expect(store.dayListPopup()).toBeNull();
    store.openDayListPopup(request);
    component['selectDayListRange']({ startAt: '', endAt: '2026-10-15', precision: 'date' });
    expect(dayQuery()).toMatchObject({ rangeStart: '2026-10-15', rangeEnd: '2026-10-15' });
  });

  it('groups request cards and summaries by local date and chooses the empty description for each direction', () => {
    const { component, calendar } = setup();
    const main = component['availabilitySmartListConfig'];
    const day = component['dayListSmartListConfig'];
    const local = new Date(2026, 9, 12);
    const group = local.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
    expect(main.groupBy!(stat, { ...page, view: 'month' })).toBe(local.toLocaleDateString(undefined, {
      month: 'long', year: 'numeric' }));
    expect(day.groupBy!(pending, page)).toBe(group);
    expect(main.groupBy!({ ...stat, dateIso: 'invalid' }, page)).toBe('Availability');
    expect(calendar.resolveDateRange(pending, page)).toEqual({ start: local, end: new Date(2026, 9, 13) });
    expect(calendar.resolveDateRange({ ...pending, endAtIso: stat.endAtIso }, page)?.end).toEqual(new Date(stat.endAtIso!));
    expect(calendar.resolveDateRange({ ...stat, dateIso: '' }, page)).toEqual({ start: local, end: local });
    if (typeof main.calendarVariant !== 'function' || typeof main.emptyDescription !== 'function'
      || typeof day.emptyDescription !== 'function' || typeof day.showGroupMarker !== 'function'
      || typeof calendar.initialAnchor !== 'function') throw new Error('Missing list callbacks');
    expect(main.calendarVariant({ ...page, view: 'week' })).toBe('counter');
    expect(main.calendarVariant({ ...page, view: 'month' })).toBe('counter');
    expect(main.calendarVariant(page)).toBe('default');
    expect(calendar.initialAnchor(page)).toBeNull();
    expect(calendar.initialAnchor({ ...page, filters: { filter: 'all', revision: 0, dateIso: stat.dateIso } })).toBe(stat.dateIso);
    expect(calendar.badgeColors!.resolveKey(stat, page)).toBeNull();
    expect(day.showGroupMarker({ group: { label: group, items: [pending], startIndex: 0 }, groupIndex: 0,
      query: page, scrollable: false, totalGroups: 1 })).toBe(false);
    expect(main.emptyDescription({ ...page, view: 'week' })).toBe('');
    expect(main.emptyDescription({ ...page, direction: 'desc' })).toContain('earlier');
    expect(day.emptyDescription(page)).toContain('later');
    expect(component['availabilityRow'](pending, group).menuActions).toEqual(pending.menuActions);
    expect(component['availabilityRow']({ ...pending, menuActions: undefined }, null).menuActions).toEqual([]);
  });

  it('reads a calendar date from the selected item, handles missing dates and hides zero pending counts', () => {
    const { component, calendar, store, loadPopup } = setup();
    const select = (dateIso: string) => component['onCalendarItemSelect']({
      item: { ...stat, dateIso }, query: page, currentView: 'week', currentViewMode: 'week', selectMode: false
    });
    select(stat.dateIso);
    store.openAvailabilityPopup(request);
    select('');
    select(null as unknown as string);
    expect(loadPopup).not.toHaveBeenCalled();
    select('legacy-date');
    expect(store.dayListPopup()?.rangeStart).toBe('legacy-date');
    select(stat.dateIso);
    expect(store.dayListPopup()?.rangeStart).toBe(stat.dateIso);
    const day = { key: stat.dateIso, date: new Date(2026, 9, 12), dayNumber: 12, inCurrentMonth: true, isToday: false };
    const counter = (capacity: number) => calendar.dayCounter!({
      ...day, items: [{ ...stat, capacity, pendingCount: 0 }]
    }, page);
    expect(counter(6)).toMatchObject({ label: '2/6', alertLabel: null, alertAriaLabel: null });
    expect(counter(0)?.label).toBe('2/0');
  });

  it('loads undated requests and calendar pages with no bounds or cursor', async () => {
    const { store, load, stats, rows, model } = setup();
    store.openAvailabilityPopup({ ...request, initialDateIso: null }, { ...header, subtitle: '' });
    expect(model().subtitle).toBe('Time-based requests and assignments');
    await firstValueFrom(load(page));
    expect(rows.mock.calls[0][0]).toMatchObject({ order: 'later', dateIso: undefined });
    stats.mockResolvedValueOnce({ items: [], total: 0 });
    const result = await firstValueFrom(load({ ...page, view: 'week' }));
    expect(stats.mock.calls[0][0]).toMatchObject({ rangeStart: undefined, rangeEnd: undefined, filter: 'all' });
    expect(result.nextCursor).toBeNull();
  });

  it('keeps manual inventory and counts unchanged and restores uncapped quantities only when applied', async () => {
    const { component, api, target, detail, store } = booking();
    const manual = { ...pending, requestKind: 'manual' as const };
    api.loadOwnedAssetDetailById.mockResolvedValue({ ...detail, requests: [{ ...target, requestKind: 'manual' }] });
    await component['executeRowAction'](manual, 'accept');
    expect(api.saveOwnedAsset.mock.calls[0][1].requests[0]).toMatchObject({ note: 'Reserved and assigned by the owner.' });
    await component['executeRowAction'](manual, 'remove');
    expect(api.saveOwnedAsset.mock.calls[1][1].quantity).toBe(3);
    expect(store.availabilityHeader()?.metrics).toEqual(metrics);
    api.loadOwnedAssetDetailById.mockResolvedValueOnce({ ...detail, capacityTotal: undefined,
      requests: [{ ...target, booking: { inventoryApplied: true } }] });
    await component['applyAssetRequestAction'](pending, 'remove');
    expect(api.saveOwnedAsset.mock.calls[2][1].quantity).toBe(4);
    api.loadOwnedAssetDetailById.mockResolvedValueOnce({ ...detail, requests: [{ ...target, booking: null }] });
    await component['applyAssetRequestAction'](pending, 'remove');
    expect(api.saveOwnedAsset.mock.calls[3][1].quantity).toBe(3);
  });

  it('retains the newer busy menu while a previous confirmation finishes', async () => {
    const { component, choose, store } = booking();
    store.closeAvailabilityPopup();
    choose('accept', { ...pending, title: '' });
    store.closeDayListPopup();
    const confirm = choose('accept', { ...pending, title: null });
    const saving = confirm.onConfirm();
    component['rowBusyKey'].set('next');
    await saving;
    expect(component['rowBusyKey']()).toBe('next');
  });

  it('ignores empty quantity updates and refreshes the calendar after valid assignments', () => {
    const { component, store } = setup();
    store.openAvailabilityPopup({ ...request, view: 'week' }, header);
    const patchVisibleItemByKey = vi.fn(() => false);
    Object.assign(component, { dayListSmartList: { patchVisibleItemByKey } });
    component['applyResourceAssignmentQuantityUpdate']({});
    expect(component['availabilityRevision']()).toBe(0);
    component['applyResourceAssignmentQuantityUpdate']({ assignmentQuantityUpdates: [
      {} as never,
      { assetId: 'boat', type: 'Transport', subEventId: ' ', quantity: 1 },
      { assetId: 'boat', type: 'Transport', subEventId: 'race', quantity: NaN }
    ] });
    expect(patchVisibleItemByKey).toHaveBeenCalledOnce();
    const update = vi.mocked(patchVisibleItemByKey).mock.calls[0] as unknown as [string, (value: object) => object];
    expect(update[1]({})).toMatchObject({ quantity: 1, capacity: 0, occupied: 0, remaining: 0 });
    expect(component['availabilityRevision']()).toBe(1);
  });

  it('opens the manager once from the menu using the event fallback when both headers are absent', () => {
    const { component, fixture, store, choose, assets } = booking();
    store.closeDayListPopup();
    store.openAvailabilityPopup(request);
    assets.findAsset.mockReturnValue({ type: 'Transport' });
    const resources = component['resourcePopupStore'];
    const load = vi.spyOn(resources, 'ensureEventResourcePopupLoaded').mockResolvedValue();
    fixture.detectChanges();
    choose('manage', { ...pending, eventId: 'trip', subEventId: 'ride' });
    fixture.detectChanges();
    expect(load).toHaveBeenCalledOnce();
    expect(resources.subEventResourcePopupRequest()?.popupHeader?.title).toBe('Event - Sub Event');
  });

  it('uses default triggers for unrecognized view and order values and drops nonnumeric counts', () => {
    const { component } = setup();
    Object.assign(component, { availabilityView: () => 'legacy', availabilityOrder: () => 'legacy' });
    expect(component['viewMenuTrigger']()).toMatchObject({ label: 'View', icon: 'view_agenda', palette: 'default' });
    expect(component['orderMenuTrigger']().label).toBe(component['orderMenuOptions']()[0].label);
    expect(component['normalizeCount']('unknown')).toBe(0);
  });

  it('loads the requested overlays only while availability is open and consumes assignment revisions', () => {
    const { component, fixture, store } = setup();
    const resources = component['resourcePopupStore'];
    const load = vi.spyOn(resources, 'ensureEventResourcePopupLoaded').mockResolvedValue();
    const explore = vi.spyOn(resources, 'ensureEventResourceAssetExploreLoaded').mockResolvedValue();
    const supply = vi.spyOn(resources, 'ensureEventSupplyContributionsPopupLoaded').mockResolvedValue();
    resources.requestSubEventResourcePopup({ ownerId: 'trip', subEventId: 'ride', type: 'Transport' });
    resources.publishSubEventResourceMetrics({
      origin: 'subEventResource', ownerId: 'trip', parentTitle: 'Trip', subEvent: {
        id: 'ride', name: 'Sail', description: '', startAt: stat.startAtIso!, endAt: stat.endAtIso!,
        optional: false, capacityMin: 1, capacityMax: 4, membersAccepted: 2, membersPending: 0,
        carsPending: 0, accommodationPending: 0, suppliesPending: 0
      },
      fallbackCardsByType: {}
    }, { assignmentQuantityUpdates: [{ assetId: 'boat', subEventId: 'ride', quantity: 3, type: 'Transport' }] });
    fixture.detectChanges();
    expect(load).not.toHaveBeenCalled();
    store.openAvailabilityPopup({ ...request, view: 'week' }, header);
    fixture.detectChanges();
    expect(component['availabilityRevision']()).toBe(1);
    expect(component['resourcePopupOutletInputs']()).toEqual({ parentZIndex: 12200 });
    expect(component['assetExplorePopupOutletInputs']()).toEqual({ parentZIndex: 12200 });
    resources.assetExplorePopupRef.set({
      subEventId: 'ride', type: 'Transport', category: 'Boat', startAtIso: stat.startAtIso!, endAtIso: stat.endAtIso!,
      loading: false, error: null, cards: []
    });
    resources.supplyPopupRef.set({ subEventId: 'ride', assetId: 'boat', assetOwnerUserId: 'owner', title: 'Water',
      accepted: 1, capacityMin: 1, capacityTotal: 3 });
    resources.assetExploreOnlyRef.set(true);
    fixture.detectChanges();
    expect(explore).toHaveBeenCalledOnce();
    expect(supply).not.toHaveBeenCalled();
    resources.assetExploreOnlyRef.set(false);
    fixture.detectChanges();
    expect(supply).toHaveBeenCalledOnce();
    expect(load).toHaveBeenCalledOnce();
  });

  it('patches both lists by assignment or request identity even when their positions differ', () => {
    const { component } = setup();
    const row: AssetOccupancyRowDTO = { ...stat, requestKind: 'manual', subEventId: 'trip', quantity: 1, id: 'booking',
      title: 'Boat', gender: 'man', status: 'assigned', remaining: 2 };
    const request: AssetOccupancyRowDTO = { ...row, requestKind: 'borrow', menuActions: ['remove', 'makeManager'] };
    const main = component['availabilitySmartListConfig'].trackBy!;
    const day = component['dayListSmartListConfig'].trackBy!;
    const assignment = main(299, row);
    const manager = day(5, request);
    expect(assignment).toBe(day(1, row));
    expect(assignment).not.toBe(manager);
    expect(assignment).not.toBe(main(299, stat));
    expect(assignment).not.toBe(main(299, { ...row, assetId: 'other' }));
    const patchVisibleItem = vi.fn();
    const makeList = () => ({ patchVisibleItem, patchVisibleItemByKey: vi.fn(() => true) });
    const first = makeList(), second = makeList();
    Object.assign(component, { availabilitySmartList: first, dayListSmartList: second });
    component['applyResourceAssignmentQuantityUpdate']({
      assignmentQuantityUpdates: [{ assetId: 'boat', subEventId: 'trip', quantity: 3, type: 'Transport' }]
    });
    component['patchVisibleManagerState'](request, true);
    for (const list of [first, second]) {
      const [[key, patch], [id, promote]] = list.patchVisibleItemByKey.mock.calls as unknown as
        [string, (item: object) => object][];
      expect(key).toBe(assignment);
      expect(patch(row)).toMatchObject({ quantity: 3, capacity: 12, remaining: 10 });
      expect(id).toBe(manager);
      expect(promote(request)).toMatchObject({ isManager: true, menuActions: ['remove', 'revokeManager'] });
    }
    expect(patchVisibleItem).not.toHaveBeenCalled();
  });

  it('keeps the previous snapshot scoped to the matching assignment', () => {
    const { component } = setup();
    const patchVisibleItem = vi.fn();
    Object.assign(component, { availabilitySmartList: { patchVisibleItem } });
    component['applyResourceAssignmentQuantityUpdate']({
      assignmentQuantityUpdates: [{ assetId: 'boat', subEventId: 'trip', quantity: 2, type: 'Transport' }]
    });
    const [match, patch] = patchVisibleItem.mock.calls[0];
    const row = { ...stat, requestKind: 'manual', subEventId: 'trip' };
    expect(match(row)).toBe(true);
    expect(match({ ...row, assetId: 'other' })).toBe(false);
    expect(match({ ...row, requestKind: 'borrow' })).toBe(false);
    expect(match(stat)).toBe(false);
    expect(patch(stat)).toBe(stat);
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

  it('only loads the availability component once when reopening the day list', async () => {
    const load = vi.fn().mockResolvedValue({ AssetAvailabilityPopupComponent });
    TestBed.configureTestingModule({ providers: [{ provide: POPUP_ADAPTERS, useValue: { load } }] });
    const store = TestBed.inject(AssetAvailabilityPopupStore);
    await store.ensureAssetAvailabilityPopupLoaded();
    await store.ensureAssetAvailabilityPopupLoaded();
    expect(load).toHaveBeenCalledExactlyOnceWith(POPUP_ADAPTER.ASSET_AVAILABILITY_POPUP);
    expect(store.assetAvailabilityPopupComponent()).toBe(AssetAvailabilityPopupComponent);
  });
  it('keeps the existing day filter when clearing a range and never borrows a different owner header', () => {
    const { store } = setup();
    store.updateDayListRange(null, null);
    store.openAvailabilityPopup({ ...request, assetId: null! });
    store.openAvailabilityPopup({ ...request, ownerUserId: null! });
    expect(store.availabilityPopup()).toBeNull();
    store.openAvailabilityPopup(request, { ...header, subtitle: null, capacity: NaN, metrics });
    store.patchRequestMetrics({ activeItems: NaN, pendingItems: -2 });
    expect(store.availabilityHeader()).toMatchObject({
      capacity: 0,
      subtitle: null,
      metrics: { activeItems: 2, pendingItems: 0 }
    });
    store.openDayListPopup({
      ...request,
      ownerUserId: 'other',
      filter: 'active-items',
      initialDateIso: null
    });
    expect(store.dayListHeader()).toBeNull();
    expect(store.dayListPopup()).toBeNull();
    store.openDayListPopup({ ...request, filter: 'active-items', initialDateIso: null });
    store.updateDayListRange(null, null);
    expect(store.dayListPopup()).toMatchObject({
      rangeStart: null,
      rangeEnd: null,
      filter: 'active-items',
      initialDateIso: null
    });
    store.openDayListPopup(request);
    store.updateDayListRange(' ', ' ');
    expect(store.dayListPopup()?.initialDateIso).toBe(request.initialDateIso);
    expect(store.dayListHeader()).toBe(store.availabilityHeader());
  });
  it.each([
    ['assigned', 'Assigned', 'info'],
    ['pending', 'Pending', 'warning'],
    ['accepted', 'Borrowed', 'success']
  ] as const)('uses the %s status on the row and its badge', (status, label, tone) => {
    const row = AssetAvailabilitySingleRowConverter.convert({
      ...pending,
      status,
      title: '',
      detail: 'Crew',
      scheduleLabel: ' Mon ',
      quantity: 0
    });
    expect(row).toMatchObject({
      title: 'Request',
      badges: [{ label: label + ': 1', tone }],
      surfaceTone: tone,
      metaRows: ['Mon']
    });
    const manager = AssetAvailabilitySingleRowConverter.convert({
      ...pending,
      status,
      isManager: true,
      scheduleLabel: ' Mon '
    });
    expect(manager).toMatchObject({ surfaceTone: 'accent', detail: 'Mon', badges: [{ tone }] });
  });
});
