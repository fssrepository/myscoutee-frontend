import { computed } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import { GroupWorkspaceContextService } from '../../../../core/base/services/groups/group-workspace-context.service';
import { AssetDto } from '../../../../core/contracts';
import { AssetStore, type AssetEditorCheckoutState } from './asset.store';

function card(id: string, title = id) {
  return Object.assign(new AssetDto(), { id, title, type: 'Transport' as const });
}

describe('AssetStore', () => {
  let store: AssetStore;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [
      AssetStore,
      { provide: I18nService, useValue: { revision: () => 0, translate: (text: string) => text } },
      { provide: GroupWorkspaceContextService, useValue: { accountId: (id: string) => id } }
    ] });
    store = TestBed.inject(AssetStore);
  });

  afterEach(() => TestBed.resetTestingModule());

  it('shares an owner refresh and refuses stale cards after a mutation or a return to the same account', async () => {
    store.setActiveOwnerUserId('alice');
    const viewer = () => 'alice';
    const load = (title: string) => store.refreshOwnedAssets('alice', {
      queryOwnedAssetsByUser: async () => [card('van', title)]
    }, viewer);
    const before = load('Before');
    expect(load('Duplicate')).toBe(before);
    store.replaceAssetCard(card('van', 'Local'), { mutation: true });
    expect(await before).toBe(false);
    expect(store.findAsset('van')?.title).toBe('Local');
    const late = load('Late');
    store.setActiveOwnerUserId('bob');
    store.setActiveOwnerUserId('alice');
    const latest = load('Latest');
    expect(await late).toBe(false);
    expect(await latest).toBe(true);
    expect(store.findAsset('van')?.title).toBe('Latest');
    expect(await store.refreshOwnedAssets('bob', { queryOwnedAssetsByUser: async () => [] }, viewer)).toBe(false);
    expect(store.findAsset('van')?.title).toBe('Latest');
  });

  it('orders only the requested keys and preserves duplicate rows within their type', () => {
    const ids = new Set(['van', 'bus', 'unknown']);
    expect(store.orderedCardsByType('Transport', null, ids)).toEqual([]);
    store.setAssetCards([card('taxi'), card('bus'), card('van', 'Z'), card('van', 'A'),
      { ...card('bus'), type: 'Supplies' }]);
    expect(store.orderedCardsByType('Transport', new Set(['van']), ids).map(row => row.title))
      .toEqual(['A', 'Z', 'bus']);
    expect(store.orderedCardsByType('Transport', null, new Set())).toEqual([]);
  });

  it('publishes a server menu change for one request while retaining the other card', () => {
    const van = card('van');
    van.requests = [{ id: 'guest', status: 'pending', menuActions: ['remove'] } as any];
    store.setAssetCards([van, card('bus')]);
    const bus = store.findAsset('bus');
    expect(store.replaceAssetCard(van)).toBe(false);
    van.requests[0].menuActions = ['accept', 'remove'];
    expect(store.replaceAssetCard(van)).toBe(true);
    expect(store.findAsset('van')?.requests[0].menuActions).toEqual(['accept', 'remove']);
    expect(store.findAsset('bus')).toBe(bus);
    expect(store.replaceAssetCard(van)).toBe(false);
  });

  it('keeps delete retries scoped to the current card and publishes distinct deletion revisions', () => {
    const van = card('van', 'Van');
    expect(store.deleteDialogText().message).toBe('');
    expect(store.beginAssetDelete()).toBeNull();
    store.setAssetCards([van]);
    store.requestAssetDelete(van);
    expect(store.deleteDialogText().message).toBe('Delete Van?');
    expect(store.beginAssetDelete()).toBe('van');
    expect(store.beginAssetDelete()).toBeNull();
    store.cancelAssetDelete();
    expect(store.pendingAssetDeleteCardId()).toBe('van');
    store.failAssetDelete('Offline');
    expect(store.deleteDialogText().errorMessage).toBe('Offline');
    store.cancelAssetDelete();
    expect(store.pendingAssetDeleteCardId()).toBeNull();
    store.pendingAssetDeleteCardIdRef.set('van');
    expect(store.deleteDialogText().message).toBe('Delete Van?');
    store.removeAssetCard('van');
    expect(store.deleteDialogText().message).toBe('Delete this item?');
    store.completeAssetDelete();
    store.recordAssetDeleted(' ');
    expect(store.deletedAssetEvent()).toBeNull();
    store.recordAssetDeleted(' van ');
    store.recordAssetDeleted('car');
    expect(store.deletedAssetEvent()).toEqual({ cardId: 'car', revision: 2 });
    store.closeAssetPopup();
    expect(store.popupOpen()).toBe(false);
  });

  it('keeps selected rows first and reconciles the loaded prefix as totals change', () => {
    const van = card('van');
    store.setAssetCards([van, card('b', 'car'), card('a', 'car')]);
    store.selectAssetFilter('Transport');
    store.setAssetListLoading(true);
    expect(store.assetListLoading()).toBe(true);
    const cards = () => store.orderedCardsByType('Transport', new Set(['van']));
    const options = { contextKey: 'trip', type: 'Transport' as const, cards, renderedCount: 3, pendingOnly: false };
    expect(cards().map(item => item.id)).toEqual(['van', 'a', 'b']);
    expect(store.syncVisibleAssetList(options)).toBeNull();
    expect(store.trackVisibleAssetListState({ items: [], total: 0, initialLoading: true }, cards)).toBeNull();
    store.replaceAssetCard({ ...van, quantity: 2 });
    expect(store.syncVisibleAssetList(options)).toBeNull();
    store.replaceAssetCard({ ...van, title: 'Van' });
    expect(store.syncVisibleAssetList(options)).toBeNull();
    store.setAssetListLoading(false);
    expect(store.trackVisibleAssetListState({ items: [van], total: 2, initialLoading: false }, cards))
      .toMatchObject({ total: 3, items: [{ id: 'van' }] });
    store.replaceAssetCard(card('new'));
    expect(store.syncVisibleAssetList(options)).toMatchObject({ total: 4, items: cards() });
    store.removeAssetCard('new');
    expect(store.trackVisibleAssetListState({ items: cards(), total: 3, initialLoading: false }, cards)).toBeNull();
    store.resetVisibleAssetListSync();
  });

  it('ignores requests for an unknown asset or another event and removes duplicate ids together', () => {
    const car = card('1');
    car.requests.push({
      id: 'manual:stage:1', requestKind: 'manual', status: 'accepted', name: 'Owner', initials: 'O',
      gender: 'man', note: '', booking: { eventId: 'trip', subEventId: 'stage', quantity: 1 } as any
    });
    store.setAssetCards([car, { ...car, type: 'Supplies', requests: [] }]);
    const snapshot = store.assetCards();
    store.retireScopedAssetRequests('missing', 'trip', 'stage');
    store.retireScopedAssetRequests('1', 'elsewhere', 'stage');
    expect(store.assetCards()).toBe(snapshot);
    store.retireScopedAssetRequests('1', 'trip', 'stage');
    expect(store.findAsset('1')?.requests).toEqual([]);
    expect(store.findAsset('1', 'Supplies')).toBe(snapshot[1]);
    expect(store.removeAssetCard('1')).toBe(true);
    expect(store.assetCount()).toBe(0);
    expect(store.hasAsset('1', 'Supplies')).toBe(false);
  });

  it('preserves form snapshots for signal readers and rejects writes while locked', () => {
    const form = { ...store.assetForm(), title: 'Van' };
    const image = computed(() => store.assetForm().imageUrl);
    const generation = store.openAssetEditorCreate(form, ' ');
    expect(store.assetFormDraftId()).toMatch(/^asset-/);
    expect(image()).toBe('');
    store.setAssetEditorImageUrl(' van.webp ');
    expect(image()).toBe('van.webp');
    expect(form.imageUrl).toBe('');
    store.setAssetEditorForm({ ...form, routes: ['A'], topics: [], policies: [{ id: 'terms' } as any] }, 'Friends only');
    expect(store.assetForm().routes).toEqual(['A']);
    store.setAssetEditorForm(form);
    const snapshot = store.assetForm();
    expect(store.beginAssetEditorSave()).toBe(true);
    expect(store.beginAssetEditorSave()).toBe(false);
    store.setAssetEditorForm({ ...form, title: 'Changed' }, 'Public');
    store.setAssetEditorImageUrl('late');
    expect(store.assetForm()).toBe(snapshot);
    expect(store.assetFormVisibility()).toBe('Friends only');
    store.failAssetEditorSave(generation);
    expect(store.assetFormSavePending()).toBe(false);
    store.applyAssetEditorForm('van', 'Public', form);
    expect(store.assetForm().title).toBe('Van');
  });

  it('isolates runtime quantities, labels and routes from saved values and late editor results', () => {
    const form = store.assetForm();
    store.setAssetEditorRuntimeRouteState({});
    store.setAssetEditorRuntimeAssignmentState({});
    expect(store.beginAssetEditorRuntimeAssignmentSave()).toBe(false);
    const generation = store.openAssetEditorEdit({
      cardId: 'van', visibility: 'Public', loading: true, parentZIndex: 3000.9, form,
      runtimeRoute: { routes: [' A ', '', ' B '], editable: true, routeEnabled: true },
      runtimeAssignment: { quantity: 5, quantityMax: 3, editable: true }
    });
    expect(store.assetFormParentZIndex()).toBe(3000);
    expect(store.isCurrentAssetEditorLoad(generation, 'van')).toBe(true);
    expect(store.isCurrentAssetEditorLoad(generation, 'car')).toBe(false);
    expect(store.beginAssetEditorRuntimeAssignmentSave()).toBe(false);
    store.applyAssetEditorForm('van', 'Public', form);
    expect(store.assetForm().quantity).toBe(3);
    store.setAssetEditorLoading(false);
    store.setAssetEditorRuntimeAssignmentState({ quantity: 3 });
    store.setAssetEditorRuntimeRouteState({ routes: [null as unknown as string, ' Park '] });
    expect(store.assetFormRuntimeRoute()?.routes).toEqual(['Park']);
    store.setAssetEditorRuntimeRouteState({ routes: null });
    store.setAssetEditorRuntimeRouteState({ routeEnabled: false });
    expect(store.assetFormSavedRuntimeRoute()?.routes).toEqual(['A', 'B']);
    expect(store.assetFormRuntimeRoute()).toMatchObject({ routes: [], routeEnabled: false });
    store.setAssetEditorRuntimeAssignmentState({ quantity: null, quantityLabel: ' Units ', quantityDescription: ' Seats ' });
    expect(store.assetFormRuntimeAssignment()).toMatchObject({ quantity: 3, quantityLabel: 'Units', quantityDescription: 'Seats' });
    store.setAssetEditorRuntimeAssignmentState({ quantityMax: 0, quantityDescription: null, quantityLabel: null, editable: true });
    expect(store.assetForm().quantity).toBe(1);
    expect(store.assetFormSavedRuntimeAssignment()?.quantity).toBe(3);
    expect(store.beginAssetEditorRuntimeAssignmentSave()).toBe(true);
    expect(store.beginAssetEditorRuntimeAssignmentSave()).toBe(false);
    store.openAssetEditorCreate(form, 'new');
    expect(store.isCurrentAssetEditorLoad(generation, 'van')).toBe(false);
    expect(store.beginAssetEditorSave()).toBe(true);
    store.failAssetEditorSave(generation);
    store.completeAssetEditorSave(generation);
    expect(store.assetFormSavePending()).toBe(true);
    expect(store.showAssetForm()).toBe(true);
    store.completeAssetEditorSave(store.assetFormLoadGeneration());
    expect(store.isCurrentAssetEditorLoad(generation, 'van')).toBe(false);
    expect(store.showAssetForm()).toBe(false);
  });

  it('copies checkout details and de-duplicates normalized policy ids', () => {
    const checkout = {
      sourceId: ' car ', title: ' Van ', subtitle: ' Ride ', mode: 'borrow', phase: 'review',
      dateRange: {}, dateRangeModel: { field: {}, range: { bounds: {}, start: {}, end: {} }, meta: {} },
      availableQuantity: 3.8, pricingPreview: { rows: [{ id: 'fee' }] }, acceptedPolicyIds: ['terms ', 'terms', ' '],
      footerItems: [{ id: 'save' }], pendingFooterItemId: ' save ', pendingFooterLabel: ' Hold ', error: ' Error ',
      cancellationPolicy: { rules: [] }, refundPreview: {}, paymentMethod: { id: 'card' }, busy: true
    };
    store.setAssetEditorCheckoutState(checkout as unknown as AssetEditorCheckoutState);
    const current = store.assetFormCheckout()!;
    expect(current).toMatchObject({ availableQuantity: 3, acceptedPolicyIds: ['terms'], pendingFooterItemId: 'save', error: 'Error' });
    expect(current.dateRangeModel.range?.start).not.toBe(checkout.dateRangeModel.range.start);
    expect(current.pricingPreview.rows[0]).not.toBe(checkout.pricingPreview.rows[0]);
    store.setAssetEditorCheckoutPending(true);
    expect(store.assetFormCheckoutPending()).toBe(true);
    const partial = { sourceId: 'a', title: 'A', dateRangeModel: { range: {} }, pricingPreview: {}, acceptedPolicyIds: [] };
    store.setAssetEditorCheckoutState(partial as unknown as AssetEditorCheckoutState);
    expect(store.assetFormCheckout()).toMatchObject({ availableQuantity: 0, footerItems: [], error: null });
    store.setAssetEditorCheckoutState({ ...partial, dateRangeModel: {} } as unknown as AssetEditorCheckoutState);
    expect(store.assetFormCheckout()?.dateRangeModel.range).toBeUndefined();
    store.setAssetEditorCheckoutState(null);
    expect(store.assetFormCheckout()).toBeNull();
  });
});
