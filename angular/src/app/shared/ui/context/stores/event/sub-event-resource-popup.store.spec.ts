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
    store.supplyContributionEntriesByAssignmentKey[store.supplyAssignmentKey('hike', 'tea')] = [
      { id: 'cup', userId: 'bob', quantity: 1, addedAtIso: '2030-07-12T12:00:00' }
    ];
    store.removeDeletedAsset('water');
    expect(old[0].assetAssignmentIds.Supplies).toEqual(['water', 'tea']);
    expect(store.visibleResourceStates()[1]).toBe(old[1]);
    expect(store.visibleResourceStates().map(item => item.assetAssignmentIds.Supplies)).toEqual([['tea'], ['tea']]);
    expect(store.assignedAssetIdsByKey[key]).toEqual(['tea']);
    expect(store.supplyContributionEntries('hike', 'water')).toEqual([]);
    expect(store.supplyContributionEntries('hike', 'tea')).toHaveLength(1);
  });
});
