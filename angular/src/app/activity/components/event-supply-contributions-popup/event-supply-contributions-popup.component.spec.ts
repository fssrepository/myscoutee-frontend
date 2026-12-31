import { signal } from '@angular/core';
import { ComponentFixtureAutoDetect, TestBed } from '@angular/core/testing';
import { DialogStore, UI_TRANSLATIONS } from '@fssrepository/myscoutee-components';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import { ActivityResourceBuilder, ActivityResourcesService, WorkspaceUsersService } from '../../../shared/core';
import type { ActivitySubEventResourceStateDTO, SubEventSupplyContributionRowDTO } from '../../../shared/core/contracts';
import { POPUP_ADAPTERS } from '../../../shared/ui/context/popup-adapter-loaders';
import { AssetStore } from '../../../shared/ui/context/stores/asset/asset.store';
import { SubEventResourcePopupStore, type ResourcePopupContext } from '../../../shared/ui/context/stores/event/sub-event-resource-popup.store';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EventSupplyContributionsPopupComponent } from './event-supply-contributions-popup.component';

describe('Supply contribution removal', () => {
  it.each([true, false])('checks the live row before requesting deletion (keyed=%s)', keyed => {
    const row = { id: 'target' };
    const list = { visibleItemByKey: keyed ? vi.fn().mockReturnValueOnce(row) : undefined,
      findVisibleItem: vi.fn((match: (item: typeof row) => boolean) => match(row) ? row : null) };
    const view = Object.assign(Object.create(EventSupplyContributionsPopupComponent.prototype), {
      supplyContributionSmartList: list, canDeleteSupplyContribution: vi.fn().mockReturnValueOnce(true),
      requestDeleteSupplyContribution: vi.fn()
    });
    const action = { id: 'delete', context: { card: { id: 'target' } } };
    view.onSupplyContributionMenuSelect(action);
    view.onSupplyContributionMenuSelect(action);
    expect(view.requestDeleteSupplyContribution).toHaveBeenCalledExactlyOnceWith(row);
    expect(list.findVisibleItem).toHaveBeenCalledTimes(keyed ? 0 : 2);
  });
});

describe('Supply contribution rows', () => {
  it('resolves only the requested profiles and preserves explicit values and newest-first ordering', () => {
    const usersService = {
      peekCachedUsers: vi.fn(),
      peekCachedUserById: vi.fn((id: string) => id === 'guest'
        ? { name: 'Guest', age: 30, city: 'Rome', initials: 'G', gender: 'man' } : null)
    };
    const view = Object.assign(Object.create(EventSupplyContributionsPopupComponent.prototype), {
      userProfileStore: { activeUserProfile: () => ({ id: 'me', name: 'Current' }) }, usersService
    });
    const rows = view.buildSupplyContributionRows([
      { userId: 'guest', addedAtIso: '2026-03-01', quantity: 3.5, city: 'Milan' },
      { userId: 'missing', addedAtIso: '2026-03-02', quantity: -1 },
      { userId: 'me', addedAtIso: '2026-03-03', quantity: 1 }
    ]);
    expect(rows).toMatchObject([
      { name: 'Current', quantity: 1 },
      { name: 'Unknown member', quantity: 0 },
      { name: 'Guest', city: 'Milan', initials: 'G', age: 30, gender: 'man', quantity: 3 }
    ]);
    expect(usersService.peekCachedUsers).not.toHaveBeenCalled();
    expect(usersService.peekCachedUserById.mock.calls).toEqual([['guest'], ['missing']]);
  });
});

const row: SubEventSupplyContributionRowDTO = {
  id: 'mine', userId: 'alice', name: 'Alice', gender: 'woman', initials: 'A', city: 'Oslo',
  age: 30, quantity: 2, addedAtIso: '2030-07-12T12:00:00'
};
const scope = { ownerId: 'event', subEventId: 'stage', assetOwnerUserId: 'alice' };
const supply = {
  subEventId: 'stage', assetId: 'water', assetOwnerUserId: 'manager', title: 'Water',
  capacityMin: 3, capacityTotal: 10, accepted: 2
};
function state() {
  const snapshot = ActivityResourceBuilder.createEmptyState(scope);
  snapshot.supplyContributionEntriesByAssetId = { water: [row] };
  return snapshot;
}

function setup(render = false) {
  const actor = signal('alice');
  const profile = { activeUserProfile: signal<{ id: string; name: string } | null>({ id: 'alice', name: 'Alice' }) };
  const assets = { findAsset: vi.fn(), hasAsset: vi.fn().mockReturnValue(false) };
  const dialogs = { open: vi.fn() };
  const users = { peekCachedUserById: vi.fn(), peekCachedUsers: vi.fn(), warmCachedUsers: vi.fn() };
  const service = {
    activeAssetOwnerUserId: actor,
    querySupplyContributionPage: vi.fn().mockResolvedValue({ items: [row], total: 1 }),
    replaceSubEventResourceState: vi.fn(async (value: ActivitySubEventResourceStateDTO, _signal?: AbortSignal):
      Promise<ActivitySubEventResourceStateDTO | null> => value)
  };
  TestBed.configureTestingModule({ providers: [
    { provide: ComponentFixtureAutoDetect, useValue: render },
    { provide: UI_TRANSLATIONS, useExisting: I18nService },
    { provide: I18nService, useValue: { revision: signal(0), currentLanguage: signal('en'),
      translate: (key: string) => key, translateParams: (key: string) => key } },
    { provide: POPUP_ADAPTERS, useValue: {} },
    { provide: ActivityResourcesService, useValue: service },
    { provide: WorkspaceUsersService, useValue: users },
    { provide: WorkspaceUserProfileStore, useValue: profile },
    { provide: AssetStore, useValue: assets },
    { provide: DialogStore, useValue: dialogs },
    SubEventResourcePopupStore
  ] });
  if (!render) TestBed.overrideComponent(EventSupplyContributionsPopupComponent, { set: { imports: [], template: '' } });
  const fixture = TestBed.createComponent(EventSupplyContributionsPopupComponent);
  const view = fixture.componentInstance;
  const store = TestBed.inject(SubEventResourcePopupStore);
  const popup = { origin: 'subEventResource', ownerId: 'event', parentTitle: 'Trip',
    subEvent: { id: 'stage', name: 'Hiking' }, fallbackCardsByType: {} } as ResourcePopupContext;
  store.openResourcePopup(popup, 'Supplies', [state()]);
  store.supplyPopupRef.set({ ...supply });
  const list = { reinsertVisibleItem: vi.fn(), removeVisibleItemByIdentity: vi.fn() };
  if (!render) Object.assign(view, { supplyContributionSmartList: list });
  const confirmDelete = () => {
    view['requestDeleteSupplyContribution'](row, new Event('click'));
    return dialogs.open.mock.calls.at(-1)![0].onConfirm as () => Promise<void>;
  };
  const save = () => {
    view['openBringDialog']();
    view['confirmBringDialog'](new Event('click'));
  };
  return { view, store, fixture, service, list, actor, profile, dialogs, users, assets, popup, confirmDelete, save };
}

describe('Supply contribution popup', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  it('renders the active page and supplies an identity-stable query until the context changes', async () => {
    const { view, store, fixture, service } = setup(true);
    fixture.detectChanges();
    await fixture.whenStable();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(fixture.nativeElement.textContent).toContain('Alice');
    });
    expect(fixture.nativeElement.textContent).toContain('Required 3 · Remaining 8');
    expect(service.querySupplyContributionPage).toHaveBeenCalledWith('event', 'stage', 'water', 0, expect.any(Number), 'manager');
    const before = view['supplyContributionSmartListQuery'];
    view.ngDoCheck();
    expect(view['supplyContributionSmartListQuery']).toBe(before);
    store.supplyPopupRef.set({ ...supply, assetOwnerUserId: 'other' });
    view.ngDoCheck();
    expect(view['supplyContributionSmartListQuery']).not.toBe(before);
    view['closeSupplyContributionsPopup']();
    view.ngDoCheck();
    expect(view['supplyContributionSmartListQuery'].filters?.contextKey).toBe('');
  });

  it('paginates by asset owner and only warms profiles missing a supplied name', async () => {
    const { view, users, service, store } = setup();
    const load = (page: number, pageSize: number) => view['loadSupplyContributionRowsPage']({
      page, pageSize
    } as Parameters<typeof view['loadSupplyContributionRowsPage']>[0]);
    service.querySupplyContributionPage.mockResolvedValue({
      items: [row, { ...row, id: 'other', userId: 'bob', gender: 'man', name: ' ' }], total: 20
    });
    users.peekCachedUserById.mockReturnValue({ name: 'Bob' });
    const page = await load(2, 5);
    expect(page.total).toBe(20);
    expect(page.items[1].name).toBe('Bob');
    expect(users.warmCachedUsers).toHaveBeenCalledWith(['bob']);
    expect(service.querySupplyContributionPage).toHaveBeenCalledWith('event', 'stage', 'water', 2, 5, 'manager');
    await load(-2, 0);
    expect(service.querySupplyContributionPage).toHaveBeenLastCalledWith('event', 'stage', 'water', 0, 1, 'manager');
    store.supplyPopupRef.set(null);
    expect(await load(1, 5)).toEqual({ items: [], total: 0 });
    expect(service.querySupplyContributionPage).toHaveBeenCalledTimes(2);
  });

  it('adds an authenticated contribution without replacing other contributors or scanning unrelated profiles', async () => {
    const { view, store, service, list, users, profile } = setup();
    profile.activeUserProfile.set(null);
    users.peekCachedUsers.mockReturnValue([{ id: 'other' }]);
    const peer = { ...state(), assetOwnerUserId: 'bob',
      supplyContributionEntriesByAssetId: { water: [{ ...row, userId: 'bob', id: 'b' }] } };
    store.setVisibleResourceStates([peer, { ...peer, ownerId: 'other', assetOwnerUserId: 'elsewhere',
      supplyContributionEntriesByAssetId: { water: [{ ...row, id: 'wrong' }] } }, state()]);
    const metric = { accepted: 1, pending: 2, capacityMin: 3, capacityMax: 10 };
    service.replaceSubEventResourceState.mockImplementationOnce(async value => ({
      ...value, resourceMetricsByType: { Transport: metric, Accommodation: metric, Supplies: { ...metric, accepted: 7 } }
    }));
    view['openBringDialog'](new Event('click'));
    view['onBringItemsFlowValueChange']({ quantity: '3.8' });
    view['confirmBringDialog']();
    view['confirmBringDialog']();
    expect(service.replaceSubEventResourceState).toHaveBeenCalledOnce();
    expect(store.bringDialogRef()?.busy).toBe(true);
    view['onBringQuantityChange'](1);
    expect(store.bringDialogRef()?.quantity).toBe(3);
    await vi.waitFor(() => expect(store.bringDialogRef()).toBeNull());
    expect(users.peekCachedUsers).not.toHaveBeenCalled();
    const added = service.replaceSubEventResourceState.mock.calls[0][0].supplyContributionEntriesByAssetId['water'][0];
    expect(added).toMatchObject({ userId: 'alice', quantity: 3 });
    expect(list.reinsertVisibleItem).toHaveBeenCalledWith(expect.objectContaining({ id: added.id, quantity: 3 }),
      { totalDelta: 1, loadedRange: 'before-or-within' });
    expect(store.supplyContributionEntries('stage', 'water').map(e => e.id).sort()).toEqual(['mine', added.id].sort());
    expect(store.visibleSupplyCount('event', 'stage', 'water')).toBe(7);
    expect(store.visibleSupplyCount('other', 'stage', 'water')).toBe(2);
    expect(store.supplyPopupRef()?.accepted).toBe(7);
    expect(store.subEventResourceMetricsUpdate()?.subEvent).toMatchObject({
      carsAccepted: 1, accommodationPending: 2, suppliesAccepted: 7, suppliesCapacityMax: 10
    });
  });

  it('removes just the confirmed row, preserving the original state during the request', async () => {
    const { view, store, confirmDelete, dialogs, service, list } = setup();
    const prior = store.visibleResourceStates()[0];
    const confirm = confirmDelete();
    expect(dialogs.open.mock.calls[0][0]).toMatchObject({ message: 'Delete "Alice · 2" from supplies?' });
    expect(service.replaceSubEventResourceState).not.toHaveBeenCalled();
    await confirm();
    expect(prior.supplyContributionEntriesByAssetId['water']).toHaveLength(1);
    expect(store.supplyContributionEntries('stage', 'water')).toEqual([]);
    expect(list.removeVisibleItemByIdentity).toHaveBeenCalledWith('mine', { totalDelta: -1 });
    expect(view['canDeleteSupplyContribution']({ ...row, userId: 'bob' })).toBe(false);
    await confirm();
    await expect(confirmDelete()()).rejects.toThrow('no longer available');
    expect(service.replaceSubEventResourceState).toHaveBeenCalledOnce();
  });

  it.each(['close', 'reopen', 'switch', 'readonly', 'actor'])('ignores a stale confirmation after %s', async reason => {
    const { store, actor, service, confirmDelete, list, popup } = setup();
    const confirm = confirmDelete();
    if (reason === 'close') store.supplyPopupRef.set(null);
    if (reason === 'reopen') store.supplyPopupRef.set({ ...supply });
    if (reason === 'switch') store.popupContextRef.set({ ...popup, ownerId: 'elsewhere' });
    if (reason === 'readonly') store.popupContextRef.set({ ...popup, viewOnly: true });
    if (reason === 'actor') actor.set('bob');
    await confirm();
    expect(service.replaceSubEventResourceState).not.toHaveBeenCalled();
    expect(list.removeVisibleItemByIdentity).not.toHaveBeenCalled();
  });

  it('rejects a matching ID when the current entry belongs to another member', async () => {
    const { store, service, confirmDelete } = setup();
    const confirm = confirmDelete();
    store.setVisibleResourceStates([{ ...state(), supplyContributionEntriesByAssetId: {
      water: [{ ...row, userId: 'bob' }]
    } }]);
    await expect(confirm()).rejects.toThrow('no longer available');
    expect(service.replaceSubEventResourceState).not.toHaveBeenCalled();
  });

  it('keeps the row if the server still returns it or returns another owner', async () => {
    const { service, confirmDelete, list } = setup();
    service.replaceSubEventResourceState.mockResolvedValueOnce(state());
    await expect(confirmDelete()()).rejects.toThrow('not persisted');
    service.replaceSubEventResourceState.mockResolvedValueOnce({ ...state(), assetOwnerUserId: 'bob' });
    await expect(confirmDelete()()).rejects.toThrow('not persisted');
    expect(list.removeVisibleItemByIdentity).not.toHaveBeenCalled();
  });

  it('prevents a delayed delete response from changing a newly opened list', async () => {
    const { store, confirmDelete, list } = setup();
    const deletion = confirmDelete()();
    store.supplyPopupRef.set({ ...supply, assetId: 'juice' });
    await deletion;
    expect(list.removeVisibleItemByIdentity).not.toHaveBeenCalled();
    expect(store.subEventResourceMetricsUpdate()).toBeNull();
    expect(store.visibleResourceStates()[0].supplyContributionEntriesByAssetId['water']).toHaveLength(1);
  });

  it('does not insert a delayed save into a replacement list and aborts in-flight work on destruction', async () => {
    const { store, list, fixture, service, save } = setup();
    save();
    store.supplyPopupRef.set({ ...supply, assetId: 'juice' });
    await Promise.resolve();
    expect(list.reinsertVisibleItem).not.toHaveBeenCalled();
    expect(store.subEventResourceMetricsUpdate()).toBeNull();
    save();
    const signal = service.replaceSubEventResourceState.mock.calls[1][1]!;
    fixture.destroy();
    expect(signal.aborted).toBe(true);
    await Promise.resolve();
    expect(list.reinsertVisibleItem).not.toHaveBeenCalled();
  });

  it('distinguishes row updates and keeps the latest supplies at the top', () => {
    const { view } = setup();
    const config = view['supplyContributionSmartListConfig'];
    const cache = config.cacheable;
    if (!cache || typeof cache === 'boolean') throw new Error('Expected keyed supply rows');
    const query = { page: 0, pageSize: 12 } as Parameters<typeof view['loadSupplyContributionRowsPage']>[0];
    expect(config.showGroupMarker!({} as never)).toBe(false);
    expect(config.trackBy!(99, row)).toBe(row.id);
    expect(cache.identity!(row, 0, query)).toBe(row.id);
    expect(cache.equals!(row, { ...row }, 1, query)).toBe(true);
    for (const change of [{ id: 'moved' }, { userId: 'bob' }, { quantity: 3 }, { addedAtIso: '2031-01-01' }]) {
      expect(cache.equals!(row, { ...row, ...change }, 0, query)).toBe(false);
    }
    const sortable = config.sortable;
    if (!sortable || typeof sortable === 'boolean') throw new Error('Expected sortable supply rows');
    expect(sortable.sortKey!(row, 0, query)).toEqual([-new Date(row.addedAtIso).getTime(), 'mine']);
    expect(view['supplyContributionSingleRow'](row)).toMatchObject({
      title: 'Alice, 30 · Oslo', subtitle: 'Jul 12, 2030', badges: [{ label: '2 items' }], menuActions: ['delete']
    });
    expect(view['supplyContributionSingleRow']({ ...row, userId: 'bob', quantity: 1 })).toMatchObject({
      badges: [{ label: '1 item' }], menuActions: []
    });
    expect(view['addedLabel']('not a date')).toBe(view['addedLabel'](new Date().toISOString()));
  });

  it('shows read-only titles and rejects missing, stale and foreign actions', () => {
    const { view, store, popup, dialogs, actor, service } = setup();
    const select = (id: string) => view['onSupplyContributionMenuSelect']({ id } as never);
    select('edit');
    select('delete');
    view['requestDeleteSupplyContribution']({ ...row, userId: 'bob' });
    actor.set('');
    view['requestDeleteSupplyContribution'](row);
    expect(dialogs.open).not.toHaveBeenCalled();
    store.popupContextRef.set({ ...popup, parentTitle: '', viewOnly: true, subEvent: { ...popup.subEvent, name: '' } });
    expect(view['supplyContributionsPopupModel']()).toMatchObject({
      title: 'Water - Sub Event', subtitle: 'Sub Event', headerActions: []
    });
    view['openBringDialog']();
    expect(store.bringDialogRef()).toBeNull();
    const { name, ...unnamed } = popup.subEvent;
    store.popupContextRef.set({ ...popup, subEvent: unnamed } as ResourcePopupContext);
    expect(view['supplyPopupTitle']()).toBe('Water - Sub Event');
    store.supplyPopupRef.set(null);
    store.popupContextRef.set(null);
    view['openBringDialog']();
    view['onBringQuantityChange'](1);
    view['confirmBringDialog']();
    expect(view['supplyContributionsPopupModel']()).toMatchObject({ title: 'Supplies', subtitle: 'event' });
    expect(view['supplyRequirementLabel']()).toBe('Required 0 · Remaining 0');
    expect(service.replaceSubEventResourceState).not.toHaveBeenCalled();
  });

  it('keeps form input within remaining capacity and closes zero quantity without writing', () => {
    const { view, store, service } = setup();
    const popup = view['supplyContributionsPopupModel']();
    expect(view['bringItemsPopupModel']()).toBeNull();
    expect(view['bringItemsFlowModel']()).toBeNull();
    expect(view['bringErrorMessage']()).toBe('');
    expect(view['canSubmitBringDialog']()).toBe(false);
    const action = (id: string) => popup.onAction!({ action: { id }, sourceEvent: new Event('click') } as never);
    action('other');
    expect(store.bringDialogRef()).toBeNull();
    action('add-supply-quantity');
    const before = store.bringDialogRef();
    expect(view['bringItemsFlowModel']()).toMatchObject({
      tone: 'blue', steps: [{ controls: [{ id: 'quantity', min: 0, max: 8, disabled: false }] }]
    });
    expect(view['bringItemsPopupModel']()?.headerControls).toMatchObject([{ items: [{ disabled: false, progress: null }] }]);
    for (const value of [null, [], 2, { quantity: 'abc' }]) view['onBringItemsFlowValueChange'](value);
    expect(store.bringDialogRef()).toBe(before);
    view['onBringQuantityChange'](50);
    expect(store.bringDialogRef()?.quantity).toBe(8);
    view['onBringQuantityChange'](-1);
    view['confirmBringDialog']();
    expect(store.bringDialogRef()).toBeNull();
    store.supplyPopupRef.set({ ...supply, accepted: 12 });
    view['openBringDialog']();
    expect(view['canSubmitBringDialog']()).toBe(false);
    view['confirmBringDialog']();
    expect(service.replaceSubEventResourceState).not.toHaveBeenCalled();
    popup.onClose!(new Event('click'));
    expect(store.bringDialogRef()).toBeNull();
    expect(store.supplyPopupRef()).toBeNull();
  });

  it.each([null, state(), { ...state(), ownerId: 'wrong' }, { ...state(), subEventId: 'wrong' }])(
    'reports unconfirmed writes and allows retry for the same scope %#', async response => {
      const { view, service, store, list } = setup();
      service.replaceSubEventResourceState.mockResolvedValueOnce(response);
      view['openBringDialog']();
      const select = (id: string) => view['bringItemsPopupModel']()!.onMenuSelect!({
        itemSelect: { item: { id }, sourceEvent: new Event('click') }
      } as never);
      select('other');
      expect(service.replaceSubEventResourceState).not.toHaveBeenCalled();
      select('save-supply-quantity');
      expect(view['bringItemsPopupModel']()?.headerControls).toMatchObject([
        { items: [{ disabled: true, progress: { state: 'loading' } }] }
      ]);
      await vi.waitFor(() => expect(store.bringDialogRef()?.busy).toBe(false));
      expect(view['bringItemsPopupModel']()?.headerControls).toMatchObject([{ items: [{ progress: { state: 'error' } }] }]);
      const form = view['bringItemsFlowModel']()!;
      expect(form.tone).toBe('orange');
      const summary = form.steps[0].controls![1].summary as { value: () => string };
      expect(summary.value()).toBe('Unable to save quantity row.');
      expect(list.reinsertVisibleItem).not.toHaveBeenCalled();
      view['onBringQuantityChange'](1);
      expect(view['bringErrorMessage']()).toBe('');
      select('save-supply-quantity');
      await vi.waitFor(() => expect(store.bringDialogRef()).toBeNull());
      expect(list.reinsertVisibleItem).toHaveBeenCalledOnce();
    }
  );

  it('keeps a second request cancellable after the first request rejects', async () => {
    const { view, save, store, service } = setup();
    service.replaceSubEventResourceState.mockRejectedValueOnce(new Error('offline')).mockImplementationOnce(() => new Promise(() => {}));
    save();
    view['bringItemsPopupModel']()!.onClose!(new Event('click'));
    expect(service.replaceSubEventResourceState.mock.calls[0][1]?.aborted).toBe(true);
    save();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(store.bringDialogRef()).toMatchObject({ error: null, busy: true });
    view['cancelBringDialog']();
    expect(service.replaceSubEventResourceState.mock.calls[1][1]?.aborted).toBe(true);
    expect(store.bringDialogRef()).toBeNull();
  });

  it('ignores a submit after an asset change or lost credentials', () => {
    const { view, actor, store, service } = setup();
    view['openBringDialog']();
    store.supplyPopupRef.set({ ...supply, assetId: 'juice' });
    view['confirmBringDialog']();
    store.supplyPopupRef.set({ ...supply });
    actor.set('');
    view['confirmBringDialog']();
    expect(service.replaceSubEventResourceState).not.toHaveBeenCalled();
  });

  it('uses the new assigned fallback cards when the server omits metrics', async () => {
    const { view, store, popup, service, assets, save } = setup();
    const card = { type: 'Supplies' as const, id: 'water', title: 'Water', capacityTotal: 7, requests: [],
      quantity: 1, subtitle: '', details: '', city: '', imageUrl: '', sourceLink: '' };
    const peer = { ...state(), assetOwnerUserId: 'bob', supplyContributionEntriesByAssetId: {
      water: [{ ...row, userId: 'bob', id: 'peer', quantity: 3 }]
    } };
    store.setVisibleResourceStates([peer]);
    store.popupContextRef.set({ ...popup, fallbackCardsByType: {
      Supplies: [card, { ...card, id: 'removed' }]
    } });
    store.assignedAssetIdsByKey['stage:Supplies'] = ['water', 'tea'];
    store.assignedAssetIdsByKey['stage:Transport'] = ['car', 'missing'];
    const car = { id: 'car', type: 'Transport', requests: [], capacityTotal: 4 };
    assets.findAsset.mockImplementation(id => id === 'car' ? car : null);
    store.assignedAssetSettingsByKey['stage:Transport'] = {
      car: { capacityMin: 1, capacityMax: 3, quantity: 2, addedByUserId: 'driver', routeEnabled: true, routes: ['home'] }
    };
    service.replaceSubEventResourceState.mockImplementation(async value => ({
      ...value, fallbackAssetCardsByType: { Supplies: [
        { ...card, capacityTotal: 10 }, { ...card, id: 'tea', capacityTotal: 0 }
      ] }
    }));
    Object.assign(view, { supplyContributionSmartList: undefined });
    save();
    await vi.waitFor(() => expect(store.bringDialogRef()).toBeNull());
    expect(store.popupContextRef()?.fallbackCardsByType.Supplies?.map(c => c.id)).toEqual(['water', 'tea']);
    expect(store.subEventResourceMetricsUpdate()?.subEvent).toMatchObject({
      carsCapacityMin: 1, carsCapacityMax: 3, suppliesAccepted: 4, suppliesCapacityMax: 10
    });
    expect(store.supplyPopupRef()?.accepted).toBe(4);
    expect(view['supplyRequirementLabel']()).toBe('Required 3 · Remaining 6');
    expect(store.assignedAssetSettingsByKey['stage:Transport']['car'].routes).toEqual(['home']);
    expect(store.assignedAssetIdsByKey['stage:Transport']).toEqual(['car']);
    expect(assets.findAsset).toHaveBeenCalledTimes(4);
    expect(store.assignedAssetSettingsByKey['stage:Supplies']['water'].addedByUserId).toBe('alice');
    save();
    await vi.waitFor(() => expect(store.bringDialogRef()).toBeNull());
    const own = service.replaceSubEventResourceState.mock.calls[1][0].supplyContributionEntriesByAssetId['water'];
    expect(own.map(entry => entry.userId)).toEqual(['alice', 'alice']);
    expect(store.supplyPopupRef()?.accepted).toBe(5);
  });

  it('publishes the parent counters only when their values change', async () => {
    const { store, service, save } = setup();
    const metric = { accepted: 4, pending: 1, capacityMin: 3, capacityMax: 10 };
    service.replaceSubEventResourceState.mockImplementation(async value => ({
      ...value, resourceMetricsByType: { Transport: metric, Accommodation: metric, Supplies: metric }
    }));
    const publish = vi.spyOn(store, 'publishSubEventResourceMetrics');
    save();
    await vi.waitFor(() => expect(store.bringDialogRef()).toBeNull());
    save();
    await vi.waitFor(() => expect(store.bringDialogRef()).toBeNull());
    expect(service.replaceSubEventResourceState).toHaveBeenCalledTimes(2);
    expect(publish).toHaveBeenCalledOnce();
  });
});
