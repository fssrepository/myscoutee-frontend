import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { POPUP_ADAPTER, POPUP_ADAPTERS } from '../../popup-adapter-loaders';
import { SubEventResourcePopupStore, type ResourceAssetViewState } from './sub-event-resource-popup.store';

function setup() {
  const load = vi.fn();
  TestBed.configureTestingModule({ providers: [
    SubEventResourcePopupStore, { provide: POPUP_ADAPTERS, useValue: { load } }
  ] });
  return { store: TestBed.inject(SubEventResourcePopupStore), load };
}

afterEach(() => { TestBed.resetTestingModule(); });

describe('resource popup store', () => {
  it('only publishes complete replies to the active stage and keeps unrelated card snapshots intact', () => {
    const { store } = setup();
    const card = { id: 'van', type: 'Transport', requests: [
      { id: 'other', booking: { eventId: 'other', subEventId: 'hike' } },
      { id: 'trip', booking: { eventId: 'trip', subEventId: 'hike' } }
    ] };
    const state = { ownerId: 'trip', subEventId: 'hike', assetOwnerUserId: 'alice',
      assetAssignmentIds: { Transport: ['van'] }, assetSettingsByType: {}, supplyContributionEntriesByAssetId: {},
      fallbackAssetCardsByType: { Transport: [card] } } as any;
    expect(store.applyPersistedPopupState(state, 'resource')).toBeNull();
    const retained = { id: 'water', type: 'Supplies', requests: [] };
    const initial = { origin: 'chat', ownerId: 'trip', subEvent: { id: 'hike' },
      fallbackCardsByType: { Supplies: [retained] } } as any;
    store.popupContextRef.set(initial);
    expect(store.applyPersistedPopupState({ ...state, assetOwnerUserId: '' }, 'resource')).toBeNull();
    expect(store.applyPersistedPopupState({ ...state, ownerId: 'else' }, 'resource')).toBeNull();
    expect(store.applyPersistedPopupState({ ...state, subEventId: 'else' }, 'resource')).toBeNull();
    expect(store.popupContextRef()).toBe(initial);
    expect(store.visibleResourceStates()).toEqual([]);
    expect(store.assignedAssetIdsByKey).toEqual({});
    store.applyPersistedPopupState(state, 'resource');
    expect(store.contextFallbackCard('hike', 'Transport', 'van')?.requests.map(row => row.id)).toEqual(['trip']);
    expect(store.contextFallbackCard('hike', 'Supplies', 'water')).toBe(retained);
    expect(store.assignedAssetIdsByKey['hike:Transport']).toEqual(['van']);
    expect(store.visibleResourceState(state)?.fallbackAssetCardsByType?.Transport?.[0].requests).toHaveLength(2);
    store.applyPersistedPopupState(state, 'assignment');
    expect(store.contextFallbackCard('hike', 'Supplies', 'water')).toBe(retained);
    store.popupContextRef.set({ ...initial, origin: 'subEventResource' });
    store.applyPersistedPopupState(state, 'assignment');
    expect(store.popupContextRef()?.fallbackCardsByType).toEqual({});
    expect(store.visibleFallbackCard('Transport', 'van')?.id).toBe('van');
  });

  it('scopes replacement, totals and deletion to exact stage and supply ids', () => {
    const { store } = setup();
    const row = { id: 'cup', userId: 'bob', quantity: 2, addedAtIso: '2030-07-12T12:00:00' };
    const first = { ownerId: 'trip', subEventId: 'main', assetOwnerUserId: 'bob',
      assetAssignmentIds: { Supplies: ['a:tea'] }, assetSettingsByType: {},
      supplyContributionEntriesByAssetId: { 'a:tea': [row] } };
    const second = { ...first, subEventId: 'main:a', assetAssignmentIds: { Supplies: ['tea'] },
      supplyContributionEntriesByAssetId: { tea: [{ ...row, quantity: 5 }] } };
    store.setVisibleResourceStates([first, second]);
    expect(store.visibleSupplyCount('trip', 'main', 'a:tea')).toBe(2);
    expect(store.visibleSupplyCount('trip', 'main:a', 'tea')).toBe(5);
    store.replaceStageAssignments(second);
    store.replaceStageAssignments(first);
    row.quantity = 9;
    first.assetAssignmentIds.Supplies.push('water');
    expect(store.assignedAssetIdsByKey['main:Supplies']).toEqual(['a:tea']);
    expect(store.supplyContributionEntries('main', 'a:tea')[0].quantity).toBe(2);
    expect(store.supplyProvidedCount('main:a', 'tea')).toBe(5);
    store.removeDeletedAsset('tea');
    expect(store.supplyProvidedCount('main:a', 'tea')).toBe(0);
    expect(store.supplyProvidedCount('main', 'a:tea')).toBe(2);
    store.replaceStageAssignments({ ...first, supplyContributionEntriesByAssetId: {} });
    expect(store.supplyContributionEntries('main', 'a:tea')).toEqual([]);
  });

  it('loads each outlet from its own adapter and reuses the loaded component', async () => {
    const { store, load } = setup();
    const outlets = [
      ['EventResourcePopup', POPUP_ADAPTER.EVENT_RESOURCE_POPUP],
      ['EventResourceAssetExplore', POPUP_ADAPTER.EVENT_RESOURCE_ASSET_EXPLORE],
      ['EventSupplyContributionsPopup', POPUP_ADAPTER.EVENT_SUPPLY_CONTRIBUTIONS_POPUP],
      ['EventResourceAssetView', POPUP_ADAPTER.EVENT_RESOURCE_ASSET_VIEW],
      ['EventResourceAssignedAssetJoinDialog', POPUP_ADAPTER.EVENT_RESOURCE_ASSIGNED_ASSET_JOIN_DIALOG],
      ['EventResourceAssetExploreBorrowDialog', POPUP_ADAPTER.EVENT_RESOURCE_ASSET_EXPLORE_BORROW_DIALOG]
    ] as const;
    for (const [name, adapter] of outlets) {
      class Outlet {}
      load.mockResolvedValueOnce({ [name + 'Component']: Outlet });
      await store[`ensure${name}Loaded`]();
      await store[`ensure${name}Loaded`]();
      expect(load).toHaveBeenLastCalledWith(adapter);
      const property = (name.charAt(0).toLowerCase() + name.slice(1) + 'Component') as
        `${Uncapitalize<typeof name>}Component`;
      expect(store[property]()).toBe(Outlet);
    }
    expect(load).toHaveBeenCalledTimes(outlets.length);
  });

  it('routes actions to the topmost asset view only', () => {
    const { store } = setup();
    store.requestResourceAssetViewClose();
    expect(store.assetViewOutletContext()).toBeNull();
    store.resourceAssetViewIdRef.set('car');
    store.assetExploreAssetViewIdRef.set('bike');
    store.requestResourceAssetViewMembers({} as ResourceAssetViewState, new Event('click'));
    store.requestResourceAssetViewClose();
    expect(store.eventResourcePopupOutletActionRequest()).toBeNull();
    expect(store.eventResourceAssetExploreOutletActionRequest()?.kind).toBe('assetViewClose');
    store.assetExploreAssetViewIdRef.set(null);
    store.requestResourceAssetViewClose();
    expect(store.eventResourcePopupOutletActionRequest()?.kind).toBe('assetViewClose');
  });

  it('preserves order and values of borrowing actions between outlets', () => {
    const { store } = setup();
    const start = new Date(2030, 3, 5);
    const event = new Event('click');
    const actions = [
      [() => store.requestBorrowDateRangeChange(start, null), { kind: 'borrowDateRangeChange', start, end: null }],
      [() => store.requestBorrowTimeChange('end', '12:00'), { kind: 'borrowTimeChange', edge: 'end', value: '12:00' }],
      [() => store.requestBorrowQuantityChange('2'), { kind: 'borrowQuantityChange', value: '2' }],
      [() => store.requestBorrowQuantityBlur(2), { kind: 'borrowQuantityBlur', value: 2 }],
      [() => store.requestBorrowPolicyToggle('cover'), { kind: 'borrowPolicyToggle', policyId: 'cover' }],
      [() => store.requestBorrowConfirm(event), { kind: 'borrowConfirm', event }],
      [() => store.requestBorrowDialogBack(event), { kind: 'borrowDialogBack', event }],
      [() => store.requestBorrowDialogClose(event), { kind: 'borrowDialogClose', event }]
    ] as const;
    for (const [index, [act, payload]] of actions.entries()) {
      act();
      expect(store.eventResourceAssetExploreOutletActionRequest()).toEqual({ requestId: index + 1, ...payload });
    }
  });

  it('consumes only a fresh activity delta for the current revision', () => {
    const { store } = setup();
    const context = { ownerId: 'trip', subEvent: { id: 'hike' } } as Parameters<typeof store.publishSubEventResourceMetrics>[0];
    expect(store.consumeSubEventResourceActivityDelta(0)).toBe(false);
    expect(store.consumeSubEventResourceActivityDelta(1)).toBe(false);
    store.publishSubEventResourceMetrics(context);
    expect(store.consumeSubEventResourceActivityDelta(1)).toBe(false);
    store.publishSubEventResourceMetrics(context, { activityDelta: -1.5 });
    expect(store.subEventResourceMetricsUpdate()?.activityDelta).toBe(-1);
    expect(store.consumeSubEventResourceActivityDelta(1)).toBe(false);
    expect(store.consumeSubEventResourceActivityDelta(2)).toBe(true);
    expect(store.consumeSubEventResourceActivityDelta(2)).toBe(false);
  });

  it('indexes assignments by type, stage and owner without cloning unaffected state on replacement', () => {
    const { store } = setup();
    const settings = { capacityMin: 1, capacityMax: 10, quantity: 1, addedByUserId: 'alice', routeEnabled: false, routes: [] };
    const first = { ownerId: 'trip', subEventId: 'hike', assetOwnerUserId: 'alice',
      assetAssignmentIds: { Supplies: ['water', 'tea'] }, assetSettingsByType: { Supplies: { water: settings } },
      supplyContributionEntriesByAssetId: {} };
    const second = { ...first, assetOwnerUserId: 'bob',
      assetSettingsByType: { Supplies: { water: { ...settings, capacityMin: 4 } } } };
    store.setVisibleResourceStates([first, second, { ...second, subEventId: 'other' }, { ...first, assetSettingsByType: {} }]);
    const current = store.visibleResourceStates();
    expect(store.visibleResourceState(first)).toBe(current[0]);
    expect(store.visibleAssignmentSettings('hike', 'Supplies', 'water')?.capacityMin).toBe(1);
    expect(store.visibleAssignmentSettings('hike', 'Supplies', 'water', ' bob ')?.capacityMin).toBe(4);
    expect(store.visibleAssignmentSettings('hike', 'Supplies', 'water', 'other')?.capacityMin).toBe(1);
    expect(store.visibleAssignmentSettings('hike', 'Transport', 'water')).toBeUndefined();
    expect(store.visibleAssignmentSettings('other', 'Supplies', 'water')?.capacityMin).toBe(4);
    expect(store.visibleAssignmentSettings('hike', 'Supplies', 'tea')).toBeUndefined();
    store.upsertVisibleResourceState({ ...second, assetAssignmentIds: {}, assetSettingsByType: {} });
    expect(store.visibleResourceState(second)).toBeUndefined();
    expect(store.visibleResourceState(first)).toBe(current[0]);
    store.upsertVisibleResourceState(second);
    second.assetSettingsByType.Supplies.water.capacityMin = 9;
    expect(store.visibleAssignmentSettings('hike', 'Supplies', 'water', 'bob')?.capacityMin).toBe(4);
  });

  it('keeps unrelated assignments when removing an asset across owners', () => {
    const { store } = setup();
    const state = { ownerId: 'trip', subEventId: 'hike', assetOwnerUserId: 'alice',
      assetAssignmentIds: { Supplies: ['water', 'tea'] }, assetSettingsByType: {}, supplyContributionEntriesByAssetId: {} };
    store.setVisibleResourceStates([state, { ...state, assetOwnerUserId: 'bob', assetAssignmentIds: { Supplies: ['tea'] } }]);
    const old = store.visibleResourceStates();
    store.upsertVisibleResourceState({ ...state, ownerId: '' });
    store.removeDeletedAsset('missing');
    expect(store.visibleResourceStates()).toBe(old);
    const key = store.assetAssignmentKey('hike', 'Supplies');
    store.assignedAssetIdsByKey[key] = ['water', 'tea'];
    store.setSupplyContributionEntries('hike', 'tea', [
      { id: 'cup', userId: 'bob', quantity: 1, addedAtIso: '2030-07-12T12:00:00' }
    ]);
    store.removeDeletedAsset('water');
    expect(old[0].assetAssignmentIds.Supplies).toEqual(['water', 'tea']);
    expect(store.visibleResourceStates()[1]).toBe(old[1]);
    expect(store.visibleResourceStates().map(item => item.assetAssignmentIds.Supplies)).toEqual([['tea'], ['tea']]);
    expect(store.assignedAssetIdsByKey[key]).toEqual(['tea']);
    expect(store.supplyContributionEntries('hike', 'water')).toEqual([]);
    expect(store.supplyContributionEntries('hike', 'tea')).toHaveLength(1);
  });
});

describe('Resource assignment lookups', () => {
  it('indexes a context once, keeps the first matching type and isolates origins and sub-events', () => {
    const { store } = setup();
    const read = vi.fn(() => '0');
    const cards = Array.from({ length: 300 }, (_, i) => ({ id: String(i), type: 'Supplies', title: String(i) }));
    Object.defineProperty(cards[0], 'id', { get: read });
    const context = {
      origin: 'subEventResource', ownerId: 'trip', parentTitle: 'Trip', subEvent: { id: 'hike' },
      fallbackCardsByType: { Supplies: [
        { id: '299', type: 'Transport' }, ...cards, { id: '299', type: 'Supplies', title: 'duplicate' }
      ] }
    } as NonNullable<ReturnType<typeof store.popupContextRef>>;
    store.popupContextRef.set(context);
    expect(store.contextFallbackCard('hike', 'Supplies', '299')).toBe(cards[299]);
    expect(read).toHaveBeenCalledOnce();
    read.mockClear();
    expect(store.contextFallbackCard('other', 'Supplies', '299')).toBeNull();
    expect(store.contextFallbackCard('hike', 'Transport', '299')).toBeNull();
    expect(store.contextFallbackCard('hike', 'Supplies', '299', 'chat')).toBeNull();
    const key = store.assetAssignmentKey('hike', 'Supplies');
    const assets = { findAsset: (id: string) => id === 'owned' ? { id } as any : null };
    const assignments = ['299', 'unknown', 'owned', '0'];
    store.assignedAssetIdsByKey[key] = assignments;
    expect(store.resolveAssignedAssetIds('hike', 'Supplies', assets, { normalizeStore: false, fallbackOrigin: 'chat' }))
      .toEqual(['owned']);
    expect(store.assignedAssetIdsByKey[key]).toBe(assignments);
    expect(store.resolveAssignedAssetIds('hike', 'Supplies', assets)).toEqual(['299', 'owned', '0']);
    expect(store.assignedAssetIdsByKey[key]).toEqual(['299', 'owned', '0']);
    expect(read).not.toHaveBeenCalled();
    store.popupContextRef.set({ ...context, origin: 'chat', fallbackCardsByType: { Supplies: [context.fallbackCardsByType.Supplies![1]] } });
    expect(store.resolveAssignedAssetIds('hike', 'Supplies', assets, { fallbackOrigin: 'chat' })).toEqual(['owned', '0']);
    expect(store.resolveAssignedAssetIds('other', 'Transport', assets)).toEqual([]);
    expect(store.assignedAssetIdsByKey[store.assetAssignmentKey('other', 'Transport')]).toEqual([]);
    store.popupContextRef.set(null);
    expect(store.contextFallbackCard('hike', 'Supplies', '0')).toBeNull();
  });
});
