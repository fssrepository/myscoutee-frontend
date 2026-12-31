import { ErrorHandler, signal } from '@angular/core';
import { ComponentFixtureAutoDetect, TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { DialogStore } from '@fssrepository/myscoutee-components';
import { ChatShareStore } from '../../../../shared/ui/context/stores/chat/chat-share.store';
import { ActivityResourcesService } from '../../../../shared/core/base/services/events/activity-resources.service';
import { AssetsService as SharedAssetsService } from '../../../../shared/core/base/services/assets/assets.service';
import { EventsService } from '../../../../shared/core/base/services/events/events.service';
import { WorkspaceDeploymentConfigurationService } from '../../../../shared/core/base/services/platform/workspace-deployment-configuration.service';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import { PaymentAuthorizationService } from '../../../../shared/core/base/services/payments/payment-authorization.service';
import { WorkspaceUsersService } from '../../../../shared/core/base/services/accounts/workspace-users.service';
import { ActivityStore } from '../../../../shared/ui/context/stores/activity/activity.store';
import { ActivitiesPopupStore } from '../../../../shared/ui/context/stores/activity/activities-popup.store';
import { AssetStore } from '../../../../shared/ui/context/stores/asset/asset.store';
import { AssetPopupStore } from '../../../../shared/ui/context/stores/asset/asset-popup.store';
import { AssetBorrowDraftStore } from '../../../../shared/ui/context/stores/asset/asset-borrow-draft.store';
import { SubEventResourcePopupStore } from '../../../../shared/ui/context/stores/event/sub-event-resource-popup.store';
import { WorkspaceProfileStore } from '../../../../shared/ui/context/stores/profile/workspace-profile.store';
import { WorkspaceUserProfileStore } from '../../../../shared/ui/context/stores/profile/workspace-user-profile.store';
import { POPUP_ADAPTERS } from '../../../../shared/ui/context/popup-adapter-loaders';
import { APP_STORAGE_KEYS } from '../../../../shared/core/common/product-storage';
import { EventResourceAssetExploreComponent } from './event-resource-asset-explore.component';

const start = '2030-07-12T12:00:00';
const end = '2030-07-12T14:00:00';
const alice = { id: 'alice', name: 'Alice', initials: 'A', gender: 'woman' };
const bob = { id: 'bob', name: 'Bob', initials: 'B', gender: 'man' };

function asset(overrides: object = {}) {
  return {
    id: 'van', title: 'Van', subtitle: 'Blue', type: 'Transport', ownerUserId: 'bob', ownerName: 'Bob',
    capacityTotal: 4, quantity: 2, city: 'Paris', imageUrl: '', description: 'Seats', routes: ['A', 'B'],
    requests: [], policies: [], ...overrides
  };
}

function explore(cards = [asset()]) {
  const mobile = signal(false);
  vi.stubGlobal('matchMedia', () => ({ matches: mobile() }));
  const checkout = signal<any>(null);
  const assets = {
    findAsset: vi.fn(() => null), hasAsset: vi.fn(() => false), showAssetForm: signal(false), assetFormCheckout: checkout,
    openAssetEditorEdit: vi.fn(options => {
      checkout.set(options.checkout ?? null);
      return 3;
    }),
    isCurrentAssetEditorLoad: vi.fn().mockReturnValue(true), applyAssetEditorForm: vi.fn(),
    setAssetEditorCheckoutState: vi.fn(checkout.set), setAssetEditorLoading: vi.fn(),
    setAssetEditorRuntimeAssignmentState: vi.fn(), closeAssetEditor: vi.fn(() => checkout.set(null))
  };
  const editor = { ensureAssetPopupLoaded: vi.fn() };
  const catalog = {
    queryVisibleAssetsPage: vi.fn(), loadOwnedAssetDetailById: vi.fn().mockResolvedValue(null),
    saveOwnedAsset: vi.fn()
  };
  const resources = { replaceSubEventResourceState: vi.fn() };
  const events = { saveCheckoutBasket: vi.fn(), authorizeCheckout: vi.fn(), updateCheckoutBasketState: vi.fn().mockResolvedValue(null) };
  const payment = { openProviderWindow: vi.fn(), completeCustomerAction: vi.fn(), closeProviderWindow: vi.fn() };
  const provider = { paymentProviderId: signal('stripe') };
  const profile = { activeUserId: signal('alice'), activeUserProfile: signal<typeof alice | null>(alice),
    getUserProfile: vi.fn(), reportTargetName: vi.fn() };
  const users = { peekCachedUsers: vi.fn(() => [alice, bob]), peekCachedUserById: vi.fn() };
  const activity = {
    activityMembersSyncByOwnerId: signal<Record<string, object>>({}), cacheActivityMemberStatusChange: vi.fn(),
    emitActivityResourceMemberDeltaSync: vi.fn()
  };
  const dialogs = { open: vi.fn() };
  const reports = { openProfileView: vi.fn(), openReportUserPopup: vi.fn() };
  const activities = { ensureEventChatPopupLoaded: vi.fn(), openStackedEventChat: vi.fn() };
  const share = {
    session: signal<object | null>(null), completed: signal<object | null>(null), busy: signal(false),
    active: vi.fn(), handleMenu: vi.fn(), controls: vi.fn(() => []), close: vi.fn(), selection: vi.fn()
  };
  const unregister = vi.fn();
  const guide = { registerContext: vi.fn(() => unregister) };
  TestBed.configureTestingModule({ providers: [
    { provide: ComponentFixtureAutoDetect, useValue: false },
    SubEventResourcePopupStore, AssetBorrowDraftStore,
    { provide: POPUP_ADAPTERS, useValue: { load: vi.fn().mockResolvedValue({}) } },
    { provide: WorkspaceUserProfileStore, useValue: profile },
    { provide: WorkspaceUsersService, useValue: users },
    { provide: ActivityStore, useValue: activity },
    { provide: ActivitiesPopupStore, useValue: activities },
    { provide: ActivityResourcesService, useValue: resources },
    { provide: AssetStore, useValue: assets },
    { provide: AssetPopupStore, useValue: editor },
    { provide: SharedAssetsService, useValue: catalog },
    { provide: EventsService, useValue: events },
    { provide: DialogStore, useValue: dialogs },
    { provide: WorkspaceProfileStore, useValue: reports },
    { provide: ExplanationGuideService, useValue: guide },
    { provide: I18nService, useValue: { revision: signal(0), currentLanguage: signal('en'),
      translate: (key: string) => key, translateParams: (key: string) => key } },
    { provide: ChatShareStore, useValue: share },
    { provide: WorkspaceDeploymentConfigurationService, useValue: provider },
    { provide: PaymentAuthorizationService, useValue: payment }
  ] });
  TestBed.overrideComponent(EventResourceAssetExploreComponent, { set: { imports: [], template: '' } });
  const fixture = TestBed.createComponent(EventResourceAssetExploreComponent);
  const view = fixture.componentInstance as any;
  const store = TestBed.inject(SubEventResourcePopupStore);
  const drafts = TestBed.inject(AssetBorrowDraftStore);
  const popup = store.assetExplorePopupRef;
  const dialog = store.assetExploreBorrowDialogRef;
  const open = (id = 'hike', options: object = {}) => {
    store.popupContextRef.set({
      origin: 'subEventResource', ownerId: 'trip', parentTitle: 'Trip', fallbackCardsByType: {},
      subEvent: { id, name: 'Hiking', startAt: start, endAt: end } as any
    });
    popup.set({ subEventId: id, type: 'Transport', category: '', startAtIso: start, endAtIso: end,
      cards: cards as any, loading: false, error: null, ...options });
  };
  open();
  return { view, store, fixture, open, popup, dialog, drafts, share, mobile, checkout, payment, provider,
    assets, catalog, editor, resources, events, profile, users, activity, dialogs, reports, activities, guide, unregister };
}

afterEach(() => {
  TestBed.resetTestingModule();
  localStorage.removeItem(APP_STORAGE_KEYS.assetBorrowDrafts);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Asset Explore template', () => {
  it('renders the empty state and server error in the actual explore outlet', () => {
    const fixture = TestBed.createComponent(EventResourceAssetExploreComponent);
    const store = TestBed.inject(SubEventResourcePopupStore);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-popup')).toBeNull();
    store.popupContextRef.set({ origin: 'subEventResource', ownerId: 'trip', parentTitle: 'Trip',
      fallbackCardsByType: {}, subEvent: { id: 'hike', name: 'Hiking', startAt: start, endAt: end } as any });
    store.assetExplorePopupRef.set({ subEventId: 'hike', type: 'Transport', category: '', startAtIso: start,
      endAtIso: end, cards: [], loading: false, error: null });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.asset-explore-empty-state')).not.toBeNull();
    store.assetExplorePopupRef.set({ ...store.assetExplorePopupRef()!, error: 'Unable to load assets' });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.asset-explore-empty-state-error').textContent).toContain('Unable to load assets');
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    expect(store.assetExplorePopupRef()).toBeNull();
  });
});

describe('Asset request snapshots', () => {
  it('saves each assignment type once, keeping only assigned fallback cards and independent bookings', async () => {
    const { view, assets, store, resources } = explore();
    const booking = { eventId: 'trip', subEventId: 'hike', acceptedPolicyIds: ['terms'] };
    const van = asset({ requests: [
      { id: 'guest', status: 'pending', booking },
      { id: 'past', status: 'accepted', booking: { ...booking, subEventId: 'past' } }
    ] });
    const water = asset({ id: 'water', type: 'Supplies' });
    const bike = asset({ id: 'bike', capacityTotal: 1 });
    assets.hasAsset.mockImplementation((...args: any[]) => args[0] === 'bike');
    assets.findAsset.mockImplementation((...args: any[]) => args[0] === 'bike' ? bike as any : null);
    const context = { ...store.popupContextRef()!, fallbackCardsByType: {
      Transport: [van, bike, asset({ id: 'unused' })], Supplies: [water]
    } } as any;
    store.popupContextRef.set(context);
    store.assignedAssetIdsByKey['hike:Transport'] = ['van', 'bike', 'gone'];
    store.assignedAssetIdsByKey['hike:Supplies'] = ['water'];
    store.setSupplyContributionEntries('hike', 'water', [{ quantity: 3 }] as any);
    const resolve = vi.spyOn(store, 'resolveAssignedAssetIds');
    const state = view.buildResourceState(context, van);
    expect(resolve).toHaveBeenCalledTimes(3);
    expect(assets.findAsset).toHaveBeenCalledTimes(4);
    expect(state.assetAssignmentIds).toEqual({ Transport: ['van', 'bike'], Accommodation: [], Supplies: ['water'] });
    expect(state.assetSettingsByType.Transport.bike.capacityMax).toBe(1);
    expect(state.fallbackAssetCardsByType.Transport).toMatchObject([{ id: 'van', requests: [{ id: 'guest' }] }]);
    state.fallbackAssetCardsByType.Transport[0].requests[0].booking.acceptedPolicyIds.push('extra');
    expect(booking.acceptedPolicyIds).toEqual(['terms']);
    state.supplyContributionEntriesByAssetId.water[0].quantity++;
    expect(store.supplyContributionEntries('hike', 'water')[0].quantity).toBe(3);
    resources.replaceSubEventResourceState.mockImplementation(async value => value);
    const saved = await view.persistBorrowedAssetAssignment(context, van);
    expect(saved.fallbackAssetCardsByType.Transport).toHaveLength(1);
    store.setSupplyContributionEntries('hike', 'old', [{ quantity: 1 }] as any);
    store.setSupplyContributionEntries('hike:other', 'old', [{ quantity: 2 }] as any);
    view.attachBoughtAssetToSubEventLocally(context, van, saved);
    const fallback = store.popupContextRef()!.fallbackCardsByType;
    expect(fallback.Supplies).toBe(context.fallbackCardsByType.Supplies);
    expect(fallback.Transport?.map(item => item.id)).toEqual(['bike', 'unused', 'van']);
    expect(store.supplyContributionEntries('hike', 'old')).toEqual([]);
    expect(store.supplyProvidedCount('hike:other', 'old')).toBe(2);
  });

  it.each([null, { ownerId: 'other' }, { groupId: 'other' }, { subEvent: { id: 'later' } }])(
    'does not publish a completed assignment into a replacement context %j', patch => {
      const { view, store } = explore();
      const context = store.popupContextRef()!;
      const saved = view.buildResourceState(context, asset());
      const replacement = patch ? { ...context, ...patch } as any : null;
      store.popupContextRef.set(replacement);
      const ids = store.assignedAssetIdsByKey['hike:Transport'];
      view.attachBoughtAssetToSubEventLocally(context, asset(), saved);
      expect(store.popupContextRef()).toBe(replacement);
      expect(store.visibleResourceStates()).toEqual([]);
      expect(store.assignedAssetIdsByKey['hike:Transport']).toBe(ids);
    }
  );

  it('keeps priced stage data isolated on a sparse assignment response', () => {
    const { view, store, activity } = explore();
    const context = { ...store.popupContextRef()!, subEvent: {
      ...store.popupContextRef()!.subEvent, pricing, carsCapacityMin: 1, carsCapacityMax: 2
    } } as any;
    store.popupContextRef.set(context);
    const card = asset({ capacityTotal: 0 });
    const state = { ...view.buildResourceState(context, card), fallbackAssetCardsByType: undefined,
      resourceMetricsByType: { Transport: { capacityMin: 0, capacityMax: 0 } } };
    view.signalBorrowedAssetMemberDelta(context, card, state, 'pending');
    expect(activity.emitActivityResourceMemberDeltaSync).toHaveBeenCalledWith(expect.objectContaining({
      capacityMinDelta: -1, capacityMaxDelta: -2, pendingMemberDelta: 1
    }));
    view.attachBoughtAssetToSubEventLocally(context, card, state);
    expect(store.popupContextRef()?.subEvent.pricing).not.toBe(pricing);
    expect(store.popupContextRef()?.fallbackCardsByType.Transport).toMatchObject([{ id: 'van' }]);
  });

  it('counts only occupancy for this stage and keeps supply units separate from pending requests', () => {
    const { view, store } = explore();
    const requests = [
      { id: 'seat', status: 'accepted', booking: { subEventId: 'hike' } },
      { id: 'ask', status: 'pending', booking: { subEventId: 'hike' } },
      { id: 'manual:hike:owner', requestKind: 'manual', status: 'accepted' },
      { id: 'wrong', status: 'pending', booking: { subEventId: 'other' } }
    ];
    const van = asset({ requests });
    const water = asset({ type: 'Supplies', id: 'water', requests });
    store.popupContextRef.update(context => ({ ...context!, fallbackCardsByType: { Transport: [van], Supplies: [water] } } as any));
    store.assignedAssetIdsByKey['hike:Transport'] = ['van'];
    store.assignedAssetIdsByKey['hike:Supplies'] = ['water'];
    store.assignedAssetSettingsByKey['hike:Transport'] = { van: { capacityMin: 1, capacityMax: 3 } } as any;
    store.setSupplyContributionEntries('hike', 'water', [{ quantity: 3 }] as any);
    expect(view.capacityMetrics({ id: 'hike' }, 'Transport')).toEqual({ joined: 1, pending: 1, capacityMin: 1, capacityMax: 3 });
    expect(view.capacityMetrics({ id: 'hike' }, 'Supplies')).toEqual({ joined: 3, pending: 0, capacityMin: 0, capacityMax: 4 });
  });

  it('rejects assignments without a resource owner and ignores metrics after closing', async () => {
    const { view, resources, store } = explore();
    const context = { ...store.popupContextRef()!, ownerId: ' ' };
    await expect(view.persistBorrowedAssetAssignment(context, asset())).rejects.toThrow('asset.borrow.error.send');
    expect(resources.replaceSubEventResourceState).not.toHaveBeenCalled();
    store.popupContextRef.set(null);
    view.syncMetrics({});
    expect(store.popupContextRef()).toBeNull();
  });

  it('counts only the selected stage, without cloning bookings or conflating manual and supplied quantities', () => {
    const { view, store } = explore();
    const requests = Array.from({ length: 300 }, (_, index) => ({
      id: String(index), status: index % 2 ? 'pending' : 'accepted', requestKind: index % 3 ? 'borrow' : 'manual',
      booking: { subEventId: index < 200 ? 'hike' : 'other' }
    }));
    expect(view.assetCardToResourceCard(asset({ requests }), 'hike')).toMatchObject({ accepted: 100, pending: 100 });
    expect(view.assetCardToResourceCard(asset({ requests }), '')).toMatchObject({ accepted: 150, pending: 150 });
    store.setSupplyContributionEntries('hike', 'van', [{ quantity: 3 }] as any);
    expect(view.assetCardToResourceCard(asset({ requests, type: 'Supplies' }), 'hike'))
      .toMatchObject({ accepted: 3, pending: 100 });
  });

  it('uses a single directory snapshot for an entire legacy borrow save', async () => {
    const { view, users, resources, store } = explore();
    const requests = Array.from({ length: 300 }, (_, id) => ({
      id: String(id), name: 'Alice', initials: 'A', requestKind: 'borrow', status: 'pending',
      booking: { eventId: 'trip', subEventId: 'hike', acceptedPolicyIds: [] }
    }));
    resources.replaceSubEventResourceState.mockImplementation(async (state: any) => state);
    const saved = await view.persistBorrowedAssetAssignment(store.popupContextRef(), asset({ requests }));
    expect(saved.assetSettingsByType.Transport.van.quantity).toBe(300);
    expect(users.peekCachedUsers).toHaveBeenCalledOnce();
  });
});

describe('visible asset pages', () => {
  it('patches one detail response through the list key without reading the remaining cards', async () => {
    const { view, catalog, popup } = explore();
    const cards = Array.from({ length: 300 }, (_, i) => asset({ id: String(i) }));
    catalog.queryVisibleAssetsPage.mockResolvedValue({ items: cards, total: 500 });
    view.ngDoCheck();
    const page = await new Promise<any>((resolve, reject) => {
      view.smartListLoadPage({ page: 0, pageSize: 300 }).subscribe({ next: resolve, error: reject });
    });
    let row = page.items[299];
    const list = {
      visibleItemByKey: vi.fn(() => row),
      patchVisibleItemByKey: vi.fn((_id, patch) => { row = patch(); return true; }),
      replaceVisibleItems: vi.fn()
    };
    view.smartList = list;
    view.onSmartListStateChange({ ...page, initialLoading: false });
    const readQuantity = vi.spyOn(view, 'availableQuantity');
    view.updateLoadedCard(popup(), { ...row, details: 'New seats' });
    view.ngDoCheck();
    expect(row.details).toBe('New seats');
    expect(list.patchVisibleItemByKey).toHaveBeenCalledWith('299', expect.any(Function));
    expect(list.replaceVisibleItems).not.toHaveBeenCalled();
    expect(readQuantity).toHaveBeenCalledTimes(2);
    expect(popup()?.cards[0]).toMatchObject({ id: '0' });
    view.updateLoadedCard(popup(), asset({ id: 'unloaded' }));
    expect(list.patchVisibleItemByKey).toHaveBeenCalledOnce();
  });

  it.each([
    ['availability', { ownerName: 'Another owner' }],
    ['availability', { title: 'Truck' }],
    ['availability', { quantity: 0 }],
    ['lowest-price', { pricing: { enabled: true, basePrice: 42 } }],
    ['fewest-policies', { policies: [ { id: 'one' } ] }],
    ['fewest-policies', { quantity: 4 }]
  ] as const)('rebuilds the visible order after %s changes %#', (order, edit) => {
    const cards = [asset(), asset({ id: 'bike' })];
    const { view, popup } = explore(cards);
    view.order.set(order);
    view.ngDoCheck();
    const list = { itemsSnapshot: () => cards, visibleItemByKey: () => cards[0],
      patchVisibleItemByKey: vi.fn(), replaceVisibleItems: vi.fn() };
    view.smartList = list;
    view.onSmartListStateChange({ items: cards, total: 25, initialLoading: false });
    view.updateLoadedCard(popup(), asset(edit));
    view.ngDoCheck();
    expect(list.patchVisibleItemByKey).not.toHaveBeenCalled();
    expect(list.replaceVisibleItems).toHaveBeenCalledWith(expect.any(Array), { total: 25 });
  });

  it('keeps policy, price and inventory labels without copying bookings to share a card', () => {
    const { view } = explore();
    const card = asset({ details: ' Overnight ', type: 'Accommodation', quantity: 0,
      policies: [terms, extra], priceLabel: '£25' });
    const info = view.itemInfoCard(card, null);
    expect(info.description).toBe('Overnight');
    expect(info.footerChips).toEqual([{ label: '£25' }, { label: '2 policies' }]);
    expect(info.mediaEnd).toMatchObject({ label: '0 left', interactive: false });
    expect(view.smartListConfig.groupBy(card)).toBe('Booked out');
    const requests = vi.fn(() => []);
    Object.defineProperty(card, 'requests', { get: requests });
    expect(view.shareItem(card)).toMatchObject({ assetType: 'Accommodation', entityId: 'van' });
    expect(requests).not.toHaveBeenCalled();
  });

  it('falls back to the full type, default order and one item on an incomplete mobile query', async () => {
    const { view, open, mobile, catalog, popup } = explore();
    open('hike', { category: null });
    const filters = view.assetExplorePopupModel().toolbarControls[0];
    expect(filters.items[0].items[0].checked).toBe(true);
    expect(filters.trigger.label).toBe('Transport');
    expect(view.orderLabel('retired')).toBe('available.first');
    expect(view.orderIcon('retired')).toBe('inventory_2');
    mobile.set(true);
    view.smartListConfig.pageSize = undefined;
    catalog.queryVisibleAssetsPage.mockResolvedValue({ items: [], total: 0 });
    await view.loadSmartListPage({});
    expect(catalog.queryVisibleAssetsPage).toHaveBeenCalledWith(expect.objectContaining({ pageSize: 1 }));
    popup.set(null);
    view.selectOrder('availability', new Event('click'));
    expect(view.queryKey()).toBe('');
    expect(view.popupViewState()).toBeNull();
  });

  it('initializes the guide and filters, then releases the context on close', () => {
    const { view, fixture, guide, unregister, store, popup } = explore();
    fixture.detectChanges();
    expect(guide.registerContext).toHaveBeenCalledWith('assets.explore');
    const model = view.assetExplorePopupModel();
    expect(model.subtitle).toContain('Trip');
    expect(model.headerControls[0].items).toHaveLength(3);
    expect(model.toolbarControls[1].value).toEqual({ startAt: start, endAt: end, precision: 'date' });
    const initial = view.smartListQuery;
    fixture.detectChanges();
    expect(view.smartListQuery).toBe(initial);
    model.onClose(new Event('click'));
    fixture.detectChanges();
    expect(popup()).toBeNull();
    expect(store.popupContextRef()?.ownerId).toBe('trip');
    expect(view.assetExplorePopupModel()).toBeNull();
    expect(unregister).toHaveBeenCalledOnce();
  });

  it('fetches a larger first page on desktop and merges later cards by id', async () => {
    const { catalog, popup, view } = explore([]);
    catalog.queryVisibleAssetsPage.mockResolvedValueOnce({ items: [asset()], total: 2, nextCursor: 'next',
      checkoutResultStates: [] });
    const page = await view.loadSmartListPage({ page: 0, pageSize: 10 });
    expect(page).toMatchObject({ total: 2, nextCursor: 'next', items: [{ id: 'van' }] });
    expect(catalog.queryVisibleAssetsPage).toHaveBeenCalledWith({
      userId: 'alice', type: 'Transport', category: '', startAtIso: start, endAtIso: end,
      page: 0, pageSize: 20, cursor: null, order: 'availability'
    });
    catalog.queryVisibleAssetsPage.mockResolvedValueOnce({ items: [asset({ quantity: 3 }), asset({ id: 'car' })], total: 2 });
    const next = await view.loadSmartListPage({ page: 1, pageSize: 10, cursor: page.nextCursor });
    expect(next.nextCursor).toBeNull();
    expect(catalog.queryVisibleAssetsPage).toHaveBeenLastCalledWith(expect.objectContaining({
      page: 1, pageSize: 10, cursor: 'next'
    }));
    expect(popup()?.cards).toMatchObject([{ id: 'van', quantity: 3 }, { id: 'car' }]);
    expect(popup()?.cards[0]).not.toBe(next.items[0]);
  });

  it('respects the mobile page size and replaces the previous first page', async () => {
    const { mobile, view, catalog, popup } = explore();
    mobile.set(true);
    catalog.queryVisibleAssetsPage.mockResolvedValue({ items: [asset({ id: 'bike' })], total: 1 });
    await view.loadSmartListPage({ page: -1, pageSize: 5 });
    expect(catalog.queryVisibleAssetsPage).toHaveBeenCalledWith(expect.objectContaining({ page: 0, pageSize: 5 }));
    expect(popup()?.cards.map(card => card.id)).toEqual(['bike']);
  });

  it('shows a loading error only when there are no previous cards to keep', async () => {
    const { catalog, popup, view, open } = explore();
    catalog.queryVisibleAssetsPage.mockRejectedValue(new Error('offline'));
    const empty = { items: [], total: 0, nextCursor: null };
    expect(await view.loadSmartListPage({})).toEqual(empty);
    expect(popup()).toMatchObject({ cards: [{ id: 'van' }], error: null, loading: false });
    open('hike', { cards: [], loading: true });
    expect(await view.loadSmartListPage({})).toEqual(empty);
    expect(popup()).toMatchObject({ error: 'Unable to load visible assets right now.', loading: false });
    view.closeExplorePopup();
    expect(await view.loadSmartListPage({})).toEqual(empty);
    expect(catalog.queryVisibleAssetsPage).toHaveBeenCalledTimes(2);
  });

  it.each(['order', 'sub-event', 'close', 'category', 'account'])(
    'discards pages that arrive after a change of %s', async change => {
      const { view, popup, catalog, profile, open } = explore();
      catalog.queryVisibleAssetsPage.mockResolvedValue({ items: [asset({ id: 'stale' })], total: 1 });
      const result = view.loadSmartListPage({ page: 0, pageSize: 10 });
      switch (change) {
        case 'order': view.selectOrder('lowest-price', new Event('click')); break;
        case 'sub-event': open('swim'); break;
        case 'close': view.closeExplorePopup(); break;
        case 'category': view.selectCategory('Supplies', ''); break;
        case 'account': profile.activeUserProfile.set(bob); break;
      }
      const current = popup();
      expect(await result).toEqual({ items: [], total: 0, nextCursor: null });
      expect(popup()).toBe(current);
    }
  );

  it('ignores a late failure after choosing a new order', async () => {
    const { catalog, view, popup } = explore([]);
    catalog.queryVisibleAssetsPage.mockRejectedValue(new Error('timeout'));
    const result = view.loadSmartListPage({ page: 0, pageSize: 10 });
    view.selectOrder('fewest-policies', new Event('click'));
    await result;
    expect(popup()?.error).toBeNull();
  });
});

describe('asset discovery controls', () => {
  it('distinguishes identical stage titles and date ranges across users and sub-events', () => {
    const { view, open, profile } = explore();
    view.ngDoCheck();
    const hike = view.smartListQuery.filters.contextKey;
    open('swim');
    view.ngDoCheck();
    const swim = view.smartListQuery.filters.contextKey;
    expect(swim).not.toBe(hike);
    profile.activeUserProfile.set(bob);
    view.ngDoCheck();
    expect(view.smartListQuery.filters.contextKey).not.toBe(swim);
  });

  it('switches between a whole type and a category, preserving results for repeated selections', () => {
    const { view, popup } = explore();
    const model = view.assetExplorePopupModel();
    const menu = model.toolbarControls[0];
    const current = popup();
    const select = (context: object) => model.onMenuSelect({ itemSelect: { context, sourceEvent: new Event('click') } });
    select(menu.items[0].items[0].context);
    expect(popup()).toBe(current);
    const category = menu.items[1].items[1];
    select(category.context);
    expect(popup()).toMatchObject({ type: category.context.type, category: category.context.category,
      cards: [], loading: true, error: null });
    const updated = view.assetExplorePopupModel().toolbarControls[0];
    expect(updated.trigger.label).toBe(category.label);
    expect(updated.items[1].items[1].checked).toBe(true);
    select(updated.items[1].items[0].context);
    expect(popup()?.category).toBe('');
    expect(view.assetExplorePopupModel().toolbarControls[0].items[1].items[0].active).toBe(true);
  });

  it('keeps hours and only refreshes when the selected days change', () => {
    const { view, popup } = explore();
    const { onDateInputChange } = view.assetExplorePopupModel();
    const previous = popup();
    onDateInputChange({ value: null });
    onDateInputChange({ value: { startAt: start, endAt: end, precision: 'date' } });
    expect(popup()).toBe(previous);
    onDateInputChange({ value: { startAt: '2030-07-13T00:00:00', endAt: '2030-07-14T00:00:00', precision: 'date' } });
    expect(popup()?.startAtIso).toMatch(/^2030-07-13T12:00/);
    expect(popup()?.endAtIso).toMatch(/^2030-07-14T14:00/);
    expect(popup()?.cards).toEqual([]);
  });

  it('closes only for a matching share and ignores escape during submission', () => {
    const { share, fixture, view, popup } = explore();
    share.session.set({ kind: 'asset', id: 'my-share', parentZIndex: 3000 });
    share.completed.set({ kind: 'asset', id: 'different' });
    fixture.detectChanges();
    expect(view.assetViewOutletInputs().parentZIndex).toBe(3100);
    share.active.mockReturnValue(true);
    share.busy.set(true);
    view.onEscapePressed(new KeyboardEvent('keydown', { cancelable: true }));
    expect(popup()).not.toBeNull();
    share.busy.set(false);
    share.completed.set({ kind: 'asset', id: 'my-share' });
    fixture.detectChanges();
    expect(popup()).toBeNull();
    expect(share.close).toHaveBeenCalledWith('asset');
  });

  it('dismisses the asset view before closing standalone exploration', () => {
    const { store, view, popup } = explore();
    store.assetExploreOnlyRef.set(true);
    store.assetExploreAssetViewIdRef.set('van');
    expect(view.assetView()).toMatchObject({ mode: 'view', source: { id: 'van' } });
    const event = new KeyboardEvent('keydown', { cancelable: true });
    view.onEscapePressed(event);
    expect(event.defaultPrevented).toBe(true);
    expect(view.assetView()).toBeNull();
    view.onEscapePressed(event);
    expect(popup()).not.toBeNull();
    view.onEscapePressed(new KeyboardEvent('keydown'));
    expect(popup()).toBeNull();
    expect(store.popupContextRef()).toBeNull();
  });

  it('orders the visible list by price or policies while preserving the server total', () => {
    const cards = [asset({ id: 'paid', quantity: 3, pricing: { enabled: true, basePrice: 40 } }),
      asset({ id: 'free', policies: [{ id: 'terms' }] })];
    const { view } = explore(cards);
    view.ngDoCheck();
    const list = { itemsSnapshot: () => cards, replaceVisibleItems: vi.fn() };
    view.smartList = list;
    view.onSmartListStateChange({ items: cards, total: 25, initialLoading: false });
    const items = view.orderMenuItems();
    const select = (index: number) => view.onMenuSelect({ context: items[index].context, sourceEvent: new Event('click') });
    select(1);
    expect(list.replaceVisibleItems).toHaveBeenLastCalledWith([cards[1], cards[0]], { total: 25 });
    expect(view.orderMenuTrigger()).toMatchObject({ icon: 'payments', label: 'lowest.price' });
    select(2);
    expect(list.replaceVisibleItems).toHaveBeenLastCalledWith(cards, { total: 25 });
    select(0);
    expect(list.replaceVisibleItems).toHaveBeenLastCalledWith(cards, { total: 25 });
  });

  it('uses the server policy count for summary rows before detailed policies have loaded', () => {
    const { view } = explore();
    const card = asset({ policies: undefined, policyCount: 3 });
    const disabled = asset({ id: 'truck', policiesEnabled: false, policyCount: 4 });
    view.selectOrder('fewest-policies', new Event('click'));
    expect(view.smartListConfig.groupBy(card)).toBe('2+ policies');
    expect(view.smartListConfig.groupBy(disabled)).toBe('No policies');
    expect(view.cardsForView([card, disabled])).toEqual([disabled, card]);
  });

  it('groups available inventory, price thresholds and enabled policies', () => {
    const { view } = explore();
    const { groupBy, trackBy } = view.smartListConfig;
    expect(trackBy(1, asset())).toBe('van');
    expect([1, 2, 4].map(quantity => groupBy(asset({ quantity })))).toEqual(['1 left', '2-3 left', '4+ left']);
    view.selectOrder('lowest-price', new Event('click'));
    expect([0, 19, 20, 40].map(basePrice => groupBy(asset({ pricing: { enabled: true, basePrice } }))))
      .toEqual(['Free borrow', 'Under $20', '$20 - $39', '$40 and up']);
    view.selectOrder('fewest-policies', new Event('click'));
    expect([[], [{ id: 'a' }], [{ id: 'a' }, { id: 'b' }]].map(policies => groupBy(asset({ policies }))))
      .toEqual(['No policies', '1 policy', '2+ policies']);
  });
});

const pricing = { enabled: true, mode: 'fixed', basePrice: 20, currency: 'EUR' };
const terms = { id: 'terms', title: 'Conditions', required: true };
const extra = { id: 'extra', title: 'Extras', required: false };
const windowForTrip = { eventId: 'trip', subEventId: 'hike', startAtIso: start, endAtIso: end };

async function borrowing(overrides: object = {}, loaded: object = {}) {
  const card = asset(overrides);
  const scene = explore([card]);
  const { assets, catalog, events, resources, view, fixture } = scene;
  catalog.loadOwnedAssetDetailById.mockResolvedValue({ ...card, borrowWindow: windowForTrip, ...loaded });
  catalog.saveOwnedAsset.mockImplementation(async (_owner, item) => item);
  resources.replaceSubEventResourceState.mockImplementation(async state => state);
  events.saveCheckoutBasket.mockResolvedValue({ items: [] });
  events.authorizeCheckout.mockResolvedValue({ id: 'session' });
  assets.showAssetForm.set(true);
  view.openBorrowFromBadge(card);
  await Promise.resolve();
  fixture.detectChanges();
  return scene;
}

describe('borrowing windows and policies', () => {
  it('hydrates details for the viewer and only permits changes to optional policies', async () => {
    const { checkout, catalog, dialog, view, store, fixture, assets } = await borrowing(
      { policies: [terms, extra] }, { policies: [terms, extra, { ...terms, id: 'new' }] });
    expect(catalog.loadOwnedAssetDetailById).toHaveBeenCalledWith('alice', 'van', { eventId: 'trip', subEventId: 'hike' });
    expect(assets.setAssetEditorLoading).toHaveBeenCalledWith(false);
    expect(checkout().footerItems.at(-1).disabled).toBe(false);
    expect(dialog()?.acceptedPolicyIds).toEqual(['terms', 'new']);
    checkout().onPolicyToggle('terms');
    checkout().onPolicyToggle('unknown');
    checkout().onPolicyToggle(' ');
    expect(dialog()?.acceptedPolicyIds).toEqual(['terms', 'new']);
    store.requestBorrowPolicyToggle(' extra ');
    fixture.detectChanges();
    expect(checkout().acceptedPolicyIds).toEqual(['terms', 'new', 'extra']);
    checkout().onPolicyToggle('extra');
    expect(dialog()?.acceptedPolicyIds).toEqual(['terms', 'new']);
    expect(view.borrowDialogViewState()).toMatchObject({ quantity: 1, totalAmount: 0, payable: false,
      submitLabel: 'asset.borrow.send.request', busyLabel: 'asset.borrow.sending.request' });
  });

  it.each([null, { ...windowForTrip, eventId: 'other' }, { ...windowForTrip, subEventId: 'other' },
    { ...windowForTrip, startAtIso: end }, { ...windowForTrip, endAtIso: 'invalid' }])(
    'blocks submission when the server does not authorize the selected window %#', async borrowWindow => {
      const { view, dialog, checkout, catalog } = await borrowing({}, { borrowWindow });
      expect(dialog()).toMatchObject({ borrowWindow: null, error: 'asset.borrow.error.checkout' });
      expect(checkout().footerItems.at(-1)).toMatchObject({ disabled: true, palette: 'danger' });
      view.confirmBorrow();
      expect(catalog.saveOwnedAsset).not.toHaveBeenCalled();
    }
  );

  it('limits time edits to the server window and keeps quantity fixed at one', async () => {
    const { dialog, store, fixture, checkout, view } = await borrowing();
    store.requestBorrowTimeChange('start', '12:30');
    fixture.detectChanges();
    expect(dialog()?.startAtIso).toMatch(/T12:30/);
    store.requestBorrowTimeChange('end', '12:15');
    fixture.detectChanges();
    expect(dialog()?.endAtIso).toMatch(/T13:30/);
    store.requestBorrowDateRangeChange(new Date('2030-07-14T14:00:00'), null);
    fixture.detectChanges();
    expect(dialog()?.startAtIso).toMatch(/T13:00/);
    expect(dialog()?.endAtIso).toMatch(/T14:00/);
    checkout().onDateRangeChange({ startAt: start, endAt: end, precision: 'minute' });
    expect(dialog()?.startAtIso).toMatch(/T12:00/);
    store.requestBorrowQuantityChange(5);
    fixture.detectChanges();
    store.requestBorrowQuantityBlur('0');
    fixture.detectChanges();
    expect(dialog()?.quantity).toBe(1);
    expect(checkout().footerItems.at(-1).disabled).toBe(false);
  });

  it('rechecks inventory at confirmation and refuses to save a disappearing asset', async () => {
    const { view, popup, dialog, catalog } = await borrowing();
    const card = popup()!.cards[0];
    const booking = { ...windowForTrip, quantity: 2 };
    popup.set({ ...popup()!, cards: [{ ...card, requests: [{ requestKind: 'borrow', status: 'pending', booking } as any] }] });
    view.confirmBorrow();
    expect(dialog()).toMatchObject({ availableQuantity: 0, error: expect.stringContaining('no longer available') });
    popup.set({ ...popup()!, cards: [] });
    expect(view.borrowDialogViewState()).toBeNull();
    view.confirmBorrow();
    expect(popup()?.error).toBe('asset.borrow.error.no.longer.available');
    expect(dialog()).toBeNull();
    expect(catalog.saveOwnedAsset).not.toHaveBeenCalled();
  });

  it('locks checkout when the server returns no stock and no configured provider', async () => {
    const { view, checkout, provider, dialog, fixture } = await borrowing({ pricing }, { quantity: 0, capacityTotal: 0 });
    provider.paymentProviderId.set(null as any);
    fixture.detectChanges();
    expect(dialog()?.availableQuantity).toBe(0);
    expect(checkout().footerItems.at(-1).disabled).toBe(true);
    expect(view.cashOnly()).toBe(true);
  });

  it('dismisses an unconfirmed basket without persisting or opening a confirmation', async () => {
    const { dialog, checkout, dialogs, drafts, assets } = await borrowing({ pricing });
    checkout().onFooterItemSelect('borrow-cancel', new Event('click'));
    expect(dialog()).toBeNull();
    expect(assets.closeAssetEditor).toHaveBeenCalledOnce();
    expect(dialogs.open).not.toHaveBeenCalled();
    expect(drafts.list('alice', 'hike')).toEqual([]);
  });
});

describe('borrow basket lifecycle', () => {
  it('submits one free request and removes the last item from the results', async () => {
    const { store, fixture, dialog, catalog, events, resources, popup, activity, payment } = await borrowing({ quantity: 1 });
    store.requestBorrowConfirm(new Event('click'));
    fixture.detectChanges();
    expect(dialog()?.busy).toBe(true);
    await vi.waitFor(() => expect(dialog()).toBeNull());
    expect(events.saveCheckoutBasket).not.toHaveBeenCalled();
    expect(events.authorizeCheckout).not.toHaveBeenCalled();
    expect(payment.openProviderWindow).not.toHaveBeenCalled();
    expect(catalog.saveOwnedAsset).toHaveBeenCalledWith('bob', expect.objectContaining({
      requests: [expect.objectContaining({ requestKind: 'borrow', status: 'pending', userId: 'alice',
        booking: expect.objectContaining({ eventId: 'trip', subEventId: 'hike', quantity: 1, totalAmount: 0 }) })]
    }));
    expect(resources.replaceSubEventResourceState.mock.calls[0][0]).toMatchObject({
      ownerId: 'trip', subEventId: 'hike', assetAssignmentIds: { Transport: ['van'] }
    });
    expect(activity.emitActivityResourceMemberDeltaSync).toHaveBeenCalled();
    expect(popup()?.cards).toEqual([]);
  });

  it('saves a priced basket once and continues an unchanged review', async () => {
    const { view, checkout, dialog, drafts, events, fixture } = await borrowing({ pricing });
    expect(view.borrowDialogViewState()).toMatchObject({ totalAmount: 20, payable: true, currency: 'EUR' });
    checkout().onFooterItemSelect('borrow-confirm', new Event('click'));
    await Promise.resolve();
    fixture.detectChanges();
    expect(dialog()?.paymentStep).toBe(true);
    expect(checkout().footerItems.at(-1).disabled).toBe(true);
    expect(drafts.read('alice', 'hike', 'van')).toMatchObject({ paymentStep: true, quantity: 1 });
    checkout().onFooterItemSelect('borrow-back', new Event('click'));
    expect(view.borrowDialogViewState().submitLabel).toBe('asset.borrow.continue');
    view.confirmBorrow();
    expect(dialog()?.paymentStep).toBe(true);
    expect(events.saveCheckoutBasket).toHaveBeenCalledOnce();
    checkout().onPaymentMethodChange({ id: 'card' });
    fixture.detectChanges();
    expect(checkout().footerItems.at(-1).disabled).toBe(false);
    expect(drafts.read('alice', 'hike', 'van')?.paymentMethod?.id).toBe('card');
  });

  it('does not open payment on a different asset when the original basket finishes saving', async () => {
    const { view, dialog, popup, drafts, catalog } = await borrowing({ pricing });
    view.confirmBorrow();
    view.closeExplorePopup();
    const next = asset({ id: 'bus', pricing });
    catalog.loadOwnedAssetDetailById.mockResolvedValue({ ...next, borrowWindow: windowForTrip });
    popup.set({ subEventId: 'hike', type: 'Transport', category: '', startAtIso: start, endAtIso: end,
      cards: [next] as any, loading: false, error: null });
    view.openBorrowFromBadge(next);
    await Promise.resolve();
    expect(dialog()).toMatchObject({ cardId: 'bus', paymentStep: false });
    expect(drafts.read('alice', 'hike', 'bus')).toBeNull();
  });

  it('does not save a free request for the previous actor after an account switch', async () => {
    const { view, profile, catalog, dialog } = await borrowing();
    view.confirmBorrow();
    profile.activeUserProfile.set(bob);
    await Promise.resolve();
    expect(catalog.saveOwnedAsset).not.toHaveBeenCalled();
    expect(dialog()).toBeNull();
  });
});

async function paymentReview(cash = false) {
  const scene = await borrowing({ pricing, policies: [terms, extra] });
  const { view, checkout, fixture, provider } = scene;
  if (cash) provider.paymentProviderId.set('');
  view.confirmBorrow();
  await Promise.resolve();
  if (!cash) checkout().onPaymentMethodChange({ id: 'card' });
  fixture.detectChanges();
  return scene;
}

describe('borrow payments', () => {
  it('preserves a completed borrow when only the checkout state update is offline', async () => {
    const { view, dialog, catalog, drafts, events, payment } = await paymentReview();
    const report = vi.spyOn(TestBed.inject(ErrorHandler), 'handleError').mockImplementation(() => {});
    const offline = new Error('offline');
    events.updateCheckoutBasketState.mockRejectedValueOnce(offline);
    view.confirmBorrow();
    await vi.waitFor(() => expect(payment.closeProviderWindow).toHaveBeenCalledOnce());
    expect(events.updateCheckoutBasketState).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      sourceId: 'van', userId: 'alice', resultState: 'succeeded', checkoutState: 'pay', checkoutSessionId: 'session'
    }));
    expect(report).toHaveBeenCalledWith(offline);
    expect(dialog()).toBeNull();
    expect(drafts.list('alice', 'hike')).toEqual([]);
    view.confirmBorrow();
    expect(catalog.saveOwnedAsset).toHaveBeenCalledOnce();
  });

  it.each([true, false])('finishes a cash-only (%s) checkout once and clears the draft', async cash => {
    const { checkout, events, dialog, catalog, view, drafts, payment, popup } = await paymentReview(cash);
    expect(checkout().footerItems.at(-1).disabled).toBe(false);
    expect(checkout().footerItems.at(-1)).toMatchObject({
      label: cash ? 'event.editor.payment.cash.confirm' : 'asset.borrow.pay', disabled: false
    });
    view.confirmBorrow();
    view.confirmBorrow();
    view.closeBorrowDialog();
    expect(dialog()?.busy).toBe(true);
    await vi.waitFor(() => expect(dialog()).toBeNull());
    expect(catalog.saveOwnedAsset).toHaveBeenCalledOnce();
    expect(payment.openProviderWindow).toHaveBeenCalledTimes(cash ? 0 : 1);
    expect(payment.completeCustomerAction).toHaveBeenCalledTimes(cash ? 0 : 1);
    expect(events.authorizeCheckout).toHaveBeenCalledTimes(cash ? 0 : 1);
    expect(events.updateCheckoutBasketState).toHaveBeenCalledWith(expect.objectContaining({
      resultState: 'succeeded', checkoutState: cash ? 'confirmed' : 'pay', checkoutSessionId: cash ? null : 'session',
      checkoutRequest: expect.objectContaining({ totalAmount: 20, paymentMethodId: cash ? null : 'card' })
    }));
    expect(drafts.list('alice', 'hike')).toEqual([]);
    expect(popup()?.cards[0].requests[0].booking).toMatchObject({ totalAmount: 20, paymentSessionId: cash ? null : 'session' });
  });

  it('keeps the basket and closes the provider when authorization fails', async () => {
    const { view, payment, events, dialog, drafts, catalog } = await paymentReview();
    payment.openProviderWindow.mockReturnValue('window');
    events.authorizeCheckout.mockResolvedValue(null);
    view.confirmBorrow();
    await vi.waitFor(() => expect(payment.closeProviderWindow).toHaveBeenCalledWith('window'));
    expect(dialog()).toMatchObject({ busy: false, error: 'asset.borrow.error.payment' });
    expect(events.updateCheckoutBasketState).toHaveBeenCalledWith(expect.objectContaining({ resultState: 'failed' }));
    expect(drafts.list('alice', 'hike')).toHaveLength(1);
    expect(catalog.saveOwnedAsset).not.toHaveBeenCalled();
  });

  it.each(['authorization', 'provider', 'asset', 'assignment', 'basket'])(
    'does not modify a reopened basket after finishing the previous %s step', async step => {
      const { view, catalog, events, payment, resources, activity, dialog, popup, open } = await paymentReview();
      const reopen = () => {
        view.closeExplorePopup();
        open('swim');
        const next = asset({ pricing });
        catalog.loadOwnedAssetDetailById.mockResolvedValue({
          ...next, borrowWindow: { ...windowForTrip, subEventId: 'swim' }
        });
        view.openBorrowFromBadge(next);
      };
      if (step === 'authorization') events.authorizeCheckout.mockImplementation(async () => {
        reopen();
        return { id: 'old' };
      });
      if (step === 'provider') payment.completeCustomerAction.mockImplementation(async () => reopen());
      if (step === 'asset') catalog.saveOwnedAsset.mockImplementation(async (_owner, item) => {
        reopen();
        return item;
      });
      if (step === 'assignment') resources.replaceSubEventResourceState.mockImplementation(async state => {
        reopen();
        return state;
      });
      if (step === 'basket') events.updateCheckoutBasketState.mockImplementation(async () => reopen());
      view.confirmBorrow();
      await vi.waitFor(() => expect(payment.closeProviderWindow).toHaveBeenCalledOnce());
      expect(popup()?.subEventId).toBe('swim');
      expect(dialog()).toMatchObject({ cardId: 'van', paymentStep: false, busy: false, error: null });
      expect(activity.emitActivityResourceMemberDeltaSync).not.toHaveBeenCalled();
      if (step === 'authorization') expect(payment.completeCustomerAction).not.toHaveBeenCalled();
      if (step === 'provider') expect(catalog.saveOwnedAsset).not.toHaveBeenCalled();
      if (step === 'asset') expect(resources.replaceSubEventResourceState).not.toHaveBeenCalled();
      if (step === 'assignment') expect(events.updateCheckoutBasketState).not.toHaveBeenCalled();
    }
  );

  it('requires a new review after an optional policy changes', async () => {
    const { view, store, fixture, checkout, events, dialog, drafts } = await paymentReview();
    store.requestBorrowDialogBack();
    fixture.detectChanges();
    checkout().onPolicyToggle('extra');
    fixture.detectChanges();
    expect(checkout().footerItems.at(-1)).toMatchObject({ label: 'asset.borrow.update', palette: 'orange' });
    expect(drafts.read('alice', 'hike', 'van')?.acceptedPolicyIds).toEqual(['terms', 'extra']);
    events.saveCheckoutBasket.mockRejectedValue(new Error('basket failed'));
    view.confirmBorrow();
    await vi.waitFor(() => expect(dialog()?.busy).toBe(false));
    expect(dialog()?.error).toBe('basket failed');
    expect(events.saveCheckoutBasket).toHaveBeenCalledTimes(2);
  });
});

describe('borrow drafts and cancellation', () => {
  it.each(['window', 'policies'])('reviews the basket again after the server changes the %s', async change => {
    const { checkout, view, catalog, events, dialog, fixture, drafts } = await paymentReview();
    checkout().onClose();
    const update = change === 'window'
      ? { borrowWindow: { ...windowForTrip, startAtIso: '2030-07-12T12:15:00' } }
      : { policies: [terms, extra, { ...terms, id: 'safety' }] };
    catalog.loadOwnedAssetDetailById.mockResolvedValueOnce(asset({
      pricing, policies: [terms, extra], borrowWindow: windowForTrip, ...update
    }));
    view.resumeBorrowDraft('van');
    await Promise.resolve();
    fixture.detectChanges();
    expect(dialog()).toMatchObject({ paymentStep: false, checkoutSessionId: null });
    expect(checkout().phase).toBe('review');
    expect(view.borrowDialogViewState().busyLabel).toBe('asset.borrow.updating');
    const changed = drafts.read('alice', 'hike', 'van');
    expect(changed?.paymentStep).toBe(false);
    if (change === 'window') expect(changed?.startAtIso).toContain('T12:15');
    else expect(changed?.acceptedPolicyIds).toEqual(['terms', 'safety']);
    view.confirmBorrow();
    await Promise.resolve();
    expect(events.saveCheckoutBasket).toHaveBeenCalledTimes(2);
    expect(events.authorizeCheckout).not.toHaveBeenCalled();
    expect(dialog()?.paymentStep).toBe(true);
  });

  it('does not restore the previous owner’s payment or cancel their basket after a transfer', async () => {
    const { checkout, view, catalog, popup, dialog, drafts, dialogs } = await paymentReview();
    checkout().onClose();
    const previous = drafts.read('alice', 'hike', 'van');
    const replacement = asset({ ownerUserId: 'new', pricing });
    popup.set({ ...popup()!, cards: [replacement as any] });
    catalog.loadOwnedAssetDetailById.mockResolvedValueOnce({ ...replacement, borrowWindow: windowForTrip });
    expect(view.borrowDraftMenuItems()[0].palette).toBe('amber');
    expect(view.infoCardMenuItems(replacement, { actions: ['borrowAsset'] })[0].label).not.toBe('asset.borrow.continue');
    view.openBorrowDialog(replacement);
    await Promise.resolve();
    expect(dialog()).toMatchObject({ paymentStep: false, ownerUserId: 'new', paymentMethod: null,
      confirmedSelectionSignature: null });
    view.requestCancelBorrowLifecycle();
    expect(dialogs.open).not.toHaveBeenCalled();
    expect(drafts.read('alice', 'hike', 'van')).toBe(previous);
  });

  it('refreshes draft availability without enumerating the store again on a page change', async () => {
    const { view, checkout, drafts, popup, store } = await paymentReview();
    checkout().onClose();
    const saved = drafts.read('alice', 'hike', 'van')!;
    drafts.save({ ...saved, startAtIso: '', endAtIso: '' });
    const list = vi.spyOn(drafts, 'list');
    expect(view.borrowDrafts()[0].timeframe).toBe(view.timeframeLabel(start, end));
    popup.set({ ...popup()!, cards: [], startAtIso: 'invalid' });
    expect(view.borrowDraftMenuItems()[0].description).toContain('Pending borrow window');
    expect(list).toHaveBeenCalledOnce();
    store.popupContextRef.set(null);
    expect(view.borrowDrafts()).toEqual([]);
    popup.set(null);
    view.resumeBorrowDraft('van');
    expect(view.borrowDrafts()).toEqual([]);
  });


  it('resumes a saved payment, removes the draft and keeps unrelated requests', async () => {
    const { checkout, view, dialog, drafts, fixture, store } = await paymentReview();
    const draft = drafts.read('alice', 'hike', 'van')!;
    drafts.save({ ...draft, cardId: 'bike', title: 'Bike' });
    drafts.save({ ...draft, cardId: 'car', title: 'Bike' });
    drafts.save({ ...draft, userId: 'bob' });
    checkout().onClose();
    expect(dialog()).toBeNull();
    expect(view.borrowDraftMenuTrigger()).toMatchObject({ counter: 3 });
    const [bike, car, van] = view.borrowDraftMenuItems();
    expect([bike.id, car.id, van.id]).toEqual(['borrow-draft-bike', 'borrow-draft-car', 'borrow-draft-van']);
    expect(bike).toMatchObject({ palette: 'amber', detail: 'asset.borrow.review' });
    expect(van).toMatchObject({ palette: 'orange', detail: 'asset.borrow.continue' });
    const choose = (context: object, action = 'select') =>
      view.onMenuSelect({ context, action, sourceEvent: new Event('click') });
    choose(bike.context);
    expect(store.assetExplorePopupRef()?.error).toContain('no longer available');
    choose(bike.context, 'remove');
    choose(car.context, 'remove');
    expect(view.borrowDraftMenuTrigger()).toMatchObject({ counter: 1, ariaLabel: 'asset.borrow.basket.single.aria' });
    expect(view.infoCardMenuItems(asset(), { actions: ['borrowAsset'] })[0]).toMatchObject({
      icon: 'shopping_basket', label: 'asset.borrow.continue', palette: 'orange'
    });
    choose(van.context);
    await Promise.resolve();
    fixture.detectChanges();
    expect(store.assetExplorePopupRef()?.error).toBeNull();
    expect(dialog()).toMatchObject({ cardId: 'van', paymentStep: true, paymentMethod: { id: 'card' } });
    store.requestBorrowDialogClose();
    fixture.detectChanges();
    expect(dialog()).toBeNull();
    choose(van.context, 'remove');
    expect(view.borrowDrafts()).toEqual([]);
    expect(drafts.read('bob', 'hike', 'van')).not.toBeNull();
  });

  it('leaves a replacement editor open when a stale cancel arrives without its parent', async () => {
    const { view, assets, dialog, store, checkout, dialogs } = await borrowing();
    store.popupContextRef.set(null);
    checkout.set({ mode: 'borrow', sourceId: 'other' });
    view.requestCancelBorrowLifecycle();
    expect(dialog()).toBeNull();
    expect(dialogs.open).not.toHaveBeenCalled();
    expect(assets.closeAssetEditor).not.toHaveBeenCalled();
  });

  it('fills blank draft dates from the event and keeps a fallback title for unnamed assets', async () => {
    const { view, checkout, drafts, dialog, popup, catalog } = await paymentReview();
    checkout().onClose();
    const saved = drafts.read('alice', 'hike', 'van')!;
    drafts.save({ ...saved, startAtIso: '', endAtIso: '' });
    const unnamed = asset({ title: '', pricing, policies: [terms] });
    popup.set({ ...popup()!, cards: [unnamed as any] });
    catalog.loadOwnedAssetDetailById.mockResolvedValueOnce({ ...unnamed, borrowWindow: windowForTrip });
    view.resumeBorrowDraft('van');
    expect(dialog()).toMatchObject({ startAtIso: start, endAtIso: end });
    await Promise.resolve();
    view.closeBorrowDialog();
    expect(drafts.read('alice', 'hike', 'van')?.title).toBe('Borrow draft');
  });

  it('only removes a confirmed basket after successful cancellation', async () => {
    const { checkout, events, dialogs, dialog, drafts } = await paymentReview();
    checkout().onFooterItemSelect('borrow-cancel', new Event('click'));
    const confirm = dialogs.open.mock.calls[0][0];
    expect(confirm).toMatchObject({ title: 'confirmation.cancel.borrow', message: 'Van' });
    events.updateCheckoutBasketState.mockRejectedValueOnce(new Error('offline'));
    await expect(confirm.onConfirm()).rejects.toThrow('offline');
    expect(drafts.list('alice', 'hike')).toHaveLength(1);
    expect(dialog()?.cardId).toBe('van');
    await confirm.onConfirm();
    expect(events.updateCheckoutBasketState).toHaveBeenLastCalledWith(expect.objectContaining({
      userId: 'alice', sourceId: 'van', checkoutState: 'cancelled', resultState: 'deleted'
    }));
    expect(drafts.list('alice', 'hike')).toEqual([]);
    expect(dialog()).toBeNull();
  });

  it.each(['account', 'reopen'])('rejects an old cancellation prompt after %s', async change => {
    const { view, checkout, profile, dialogs, events, drafts } = await paymentReview();
    checkout().onFooterItemSelect('borrow-cancel', new Event('click'));
    const confirm = dialogs.open.mock.calls[0][0];
    if (change === 'account') {
      profile.activeUserProfile.set(bob);
    } else {
      view.closeBorrowDialog();
      view.resumeBorrowDraft('van');
      await Promise.resolve();
    }
    await expect(confirm.onConfirm()).rejects.toThrow('current borrow basket');
    expect(events.updateCheckoutBasketState).not.toHaveBeenCalled();
    expect(drafts.list('alice', 'hike')).toHaveLength(1);
  });

  it('does not close the next checkout on a late cancellation response', async () => {
    const { view, checkout, dialog, dialogs, open, catalog, drafts } = await paymentReview();
    checkout().onFooterItemSelect('borrow-cancel', new Event('click'));
    const cancelled = dialogs.open.mock.calls[0][0].onConfirm();
    view.closeExplorePopup();
    open('swim');
    catalog.loadOwnedAssetDetailById.mockResolvedValue({
      ...asset({ pricing }), borrowWindow: { ...windowForTrip, subEventId: 'swim' }
    });
    view.openBorrowFromBadge(asset({ pricing }));
    await cancelled;
    expect(dialog()?.borrowWindow?.subEventId).toBe('swim');
    expect(checkout()?.sourceId).toBe('van');
    expect(drafts.read('alice', 'hike', 'van')).toBeNull();
  });
});

describe('visible inventory', () => {
  it('counts only unapplied committed inventory in the selected window', () => {
    const { view } = explore();
    const booking = { ...windowForTrip, quantity: 2 };
    const accepted = { status: 'accepted', requestKind: 'borrow', booking };
    const card = asset({ quantity: 6, requests: [
      accepted,
      { ...accepted, status: 'pending', booking: { ...booking, quantity: 1 } },
      { ...accepted, status: 'pending', requestKind: 'manual', booking: null },
      { ...accepted, status: 'rejected' },
      { ...accepted, status: 'pending', requestKind: 'join' },
      { ...accepted, booking: { ...booking, inventoryApplied: true } },
      { ...accepted, booking: { ...booking, startAtIso: end, endAtIso: '2030-07-12T16:00:00' } }
    ] });
    expect(view.availableQuantity(card)).toBe(2);
    expect(view.smartListConfig.groupBy({ ...card, quantity: 3 })).toBe('Booked out');
    view.openBorrowFromBadge({ ...card, quantity: 3 });
    expect(view.borrowDialogViewState()).toBeNull();
    view.closeExplorePopup();
    expect(view.availableQuantity(card)).toBe(0);
  });

  it('computes availability once per card and breaks ties by title, owner and id', () => {
    const { view } = explore();
    const check = vi.spyOn(view, 'availableQuantity');
    const cards = [
      asset({ id: 'later', ownerName: 'Carl' }), asset({ id: 'z' }), asset({ id: 'a' }),
      asset({ id: 'first', title: 'Car' }), asset({ id: 'hidden', quantity: 0 }),
      asset({ id: 'paid', pricing, quantity: 4, policies: [terms] })
    ];
    const order = (value: string) => {
      view.selectOrder(value, new Event('click'));
      check.mockClear();
      const sorted = view.cardsForView(cards);
      expect(check).toHaveBeenCalledTimes(cards.length);
      return sorted.map((card: { id: string }) => card.id);
    };
    expect(order('availability')).toEqual(['paid', 'first', 'a', 'z', 'later']);
    expect(order('lowest-price')).toEqual(['first', 'a', 'z', 'later', 'paid']);
    expect(order('fewest-policies')).toEqual(['first', 'a', 'z', 'later', 'paid']);
  });

  it('does no availability work on unchanged checks and indexes only incoming pages', () => {
    const cards = Array.from({ length: 300 }, (_, id) => asset({ id: String(id) }));
    const { view, popup } = explore(cards);
    const available = vi.spyOn(view, 'availableQuantity');
    const clone = vi.spyOn(view, 'cloneAsset');
    view.ngDoCheck();
    view.ngDoCheck();
    expect(available).not.toHaveBeenCalled();
    expect(view.resolveCard('299')).toBe(cards[299]);
    const incoming = asset({ id: '300' });
    view.mergeLoadedPage(popup(), [asset({ id: '299', title: 'Updated' }), incoming], { page: 1 });
    expect(clone).toHaveBeenCalledTimes(2);
    expect(view.resolveCard('0')).toBe(cards[0]);
    view.ngDoCheck();
    expect(available).not.toHaveBeenCalled();
    expect(view.resolveCard('299')?.title).toBe('Updated');
    expect(view.resolveCard('300')).not.toBe(incoming);
    expect(popup()!.cards).toHaveLength(301);
    view.mergeLoadedPage(popup(), [incoming], { page: 0 });
    expect(view.resolveCard('299')).toBeNull();
    expect(view.resolveCard('300')).toEqual(incoming);
  });

  it('uses the current positions after a replacement or a removal', () => {
    const { view, popup } = explore([asset(), asset({ id: 'bike' })]);
    expect(view.resolveCard('van')).toBe(popup()!.cards[0]);
    const [van, bike] = popup()!.cards;
    popup.set({ ...popup()!, cards: [bike, van] });
    view.updateLoadedCard(popup(), bike, true);
    expect(view.resolveCard('van')).toBe(van);
    expect(view.resolveCard('bike')).toBeNull();
    const current = popup();
    view.updateLoadedCard(current, bike);
    expect(popup()).toBe(current);
    view.updateLoadedCard(current, { ...van, title: 'Updated' });
    expect(view.resolveCard('van').title).toBe('Updated');
    popup.set(null);
    view.ngDoCheck();
    expect(view.resolveCard('van')).toBeNull();
  });

  it('keeps new pages under list control and refreshes the visible slice on quantity changes', () => {
    const cards = [asset(), asset({ id: 'second' })];
    const { view, popup } = explore(cards);
    const list = { itemsSnapshot: () => [cards[0]], replaceVisibleItems: vi.fn() };
    view.smartList = list;
    view.ngDoCheck();
    view.onSmartListStateChange({ items: [cards[0]], total: 25, initialLoading: false });
    const [first, second] = popup()!.cards;
    popup.set({ ...popup()!, cards: [first, second, { ...second, id: 'new' }] });
    view.ngDoCheck();
    expect(list.replaceVisibleItems).not.toHaveBeenCalled();
    popup.set({ ...popup()!, cards: [{ ...first, quantity: 0 }, second] });
    view.ngDoCheck();
    expect(list.replaceVisibleItems).toHaveBeenCalledWith([second], { total: 25 });
  });
});

describe('asset owner and details', () => {
  it('hides owner actions for an incomplete card and breaks ties by id without owner names', () => {
    const { view, reports, profile, users } = explore();
    const card = asset({ ownerUserId: undefined, ownerName: undefined });
    const another = { ...card, id: 'bus' };
    expect(view.cardsForView([card, another])).toEqual([another, card]);
    view.openOwnerProfile(card);
    view.reportOwner(card);
    expect(view.canReportOwner(card)).toBe(false);
    expect(profile.getUserProfile).not.toHaveBeenCalled();
    expect(users.peekCachedUserById).not.toHaveBeenCalled();
    expect(reports.openProfileView).not.toHaveBeenCalled();
    expect(reports.openReportUserPopup).not.toHaveBeenCalled();
  });

  it('uses the owner on the original card for sharing, profiles and reports', () => {
    const { view, reports, profile, share } = explore();
    const card = asset({ ownerAvatarUrl: 'avatar.png' });
    const info = view.itemInfoCard(card, 'Available');
    expect(share.selection).toHaveBeenCalledWith({ entityId: 'van', kind: 'asset',
      ownerUserId: 'bob', assetType: 'Transport', title: 'Van' });
    view.openOwnerProfile(asset({ ownerUserId: '' }));
    expect(reports.openProfileView).not.toHaveBeenCalled();
    view.openOwnerProfile(card);
    expect(reports.openProfileView).toHaveBeenCalledWith({ userId: 'bob', label: 'Bob' });
    const menu = view.infoCardMenuItems(card, { card: info, actions: ['viewAsset', 'borrowAsset', 'reportOwner', 'unsupported'] });
    expect(menu.map((item: { id: string }) => item.id)).toEqual(['viewAsset', 'borrowAsset', 'reportOwner']);
    view.onMenuSelect({ context: menu[2].context });
    expect(reports.openReportUserPopup).toHaveBeenCalledWith(expect.objectContaining({
      targetUserId: 'bob', targetName: 'Bob', ownerType: 'asset', eventId: 'trip', eventTitle: 'Van'
    }));
    view.onCardMenuAction(asset({ ownerUserId: 'alice' }), { actionId: 'reportOwner' });
    expect(reports.openReportUserPopup).toHaveBeenCalledOnce();
    profile.reportTargetName.mockReturnValue('Fallback');
    view.onCardMenuAction(asset({ ownerName: '' }), { actionId: 'reportOwner' });
    expect(profile.reportTargetName).toHaveBeenCalledWith('bob', 'Owner', alice);
  });

  it('renders the owner initials and opens the owner profile without reading an unused avatar', () => {
    const { view, profile, users, reports } = explore();
    const card = asset({ ownerAvatarUrl: null });
    const info = view.itemInfoCard(card, 'Available');
    expect(info.mediaStart.leadingAccessory.label).toBe('BO');
    expect(profile.getUserProfile).not.toHaveBeenCalledWith('bob');
    expect(users.peekCachedUserById).not.toHaveBeenCalledWith('bob');
    view.openOwnerProfile(card);
    expect(reports.openProfileView).toHaveBeenCalledWith({ userId: 'bob', label: 'Bob' });
  });

  it('builds a service chat scoped to the viewer, owner and stage', async () => {
    const { view, activities } = explore();
    view.onCardMenuAction(asset({ ownerUserId: 'alice' }), { actionId: 'contactOwner' });
    expect(activities.ensureEventChatPopupLoaded).not.toHaveBeenCalled();
    view.onCardMenuAction(asset({ ownerName: '' }), { actionId: 'contactOwner' });
    await Promise.resolve();
    expect(activities.openStackedEventChat).toHaveBeenCalledWith({
      chatId: 'c-service-asset-van-hike-alice', ownerId: 'van', channelType: 'serviceEvent', parentZIndex: 2630
    }, expect.objectContaining({ serviceContext: 'asset', assetId: 'van', memberIds: ['alice', 'bob'] }));
  });

  it.each(['found', 'missing', 'error', 'stale', 'stale error', 'anonymous'])(
    'resolves a read-only editor for %s details', async state => {
      const { view, assets, catalog, profile } = explore();
      if (state === 'anonymous') profile.activeUserProfile.set({ ...alice, id: undefined as any });
      if (state.includes('error')) catalog.loadOwnedAssetDetailById.mockRejectedValue(new Error('offline'));
      if (state.includes('stale')) assets.isCurrentAssetEditorLoad.mockReturnValue(false);
      if (state === 'found' || state === 'stale') catalog.loadOwnedAssetDetailById.mockResolvedValue(asset());
      view.onCardMenuAction(asset(), { actionId: 'viewAsset' });
      await Promise.resolve();
      expect(assets.openAssetEditorEdit).toHaveBeenCalledWith(expect.objectContaining({
        cardId: 'van', readOnly: true, loading: state !== 'anonymous'
      }));
      expect(assets.applyAssetEditorForm).toHaveBeenCalledTimes(state === 'found' ? 1 : 0);
      expect(assets.setAssetEditorLoading).toHaveBeenCalledTimes(state.includes('stale') ? 0 : 1);
    }
  );
});

describe('borrow assignment and review', () => {
  it.each(['Accommodation', 'Supplies'])('persists borrowed %s using the resource-specific counters', async type => {
    const { view, dialog, activity, resources, store } = await borrowing({ type });
    view.confirmBorrow();
    await vi.waitFor(() => expect(dialog()).toBeNull());
    expect(resources.replaceSubEventResourceState).toHaveBeenCalledOnce();
    const [state] = resources.replaceSubEventResourceState.mock.calls[0];
    expect(state.assetAssignmentIds[type]).toEqual(['van']);
    expect(state.assetSettingsByType[type].van).toMatchObject({ addedByUserId: 'alice', quantity: 1, routeEnabled: false });
    expect(store.popupContextRef()?.fallbackCardsByType[type as 'Supplies' | 'Accommodation']?.[0].id).toBe('van');
    if (type === 'Supplies') {
      expect(state.supplyContributionEntriesByAssetId.van).toMatchObject([{ userId: 'alice', quantity: 1 }]);
      expect(activity.emitActivityResourceMemberDeltaSync).not.toHaveBeenCalled();
    } else {
      expect(activity.emitActivityResourceMemberDeltaSync).toHaveBeenCalledWith(
        expect.objectContaining({ resourceType: type, pendingMemberDelta: 1 }));
    }
  });

  it('uses the same price for preview and confirmation and recalculates once when the period changes', async () => {
    const { view, checkout, events, fixture } = await borrowing({ pricing });
    const calculate = vi.spyOn(view, 'resolveBorrowPricing');
    checkout().onDateRangeChange({ startAt: '2030-07-12T12:15:00', endAt: end, precision: 'minute' });
    fixture.detectChanges();
    expect(calculate).toHaveBeenCalledOnce();
    expect(checkout().pricingPreview).toMatchObject({ currency: 'EUR', totalAmount: 20,
      rows: expect.arrayContaining([expect.objectContaining({ amount: 20 })]) });
    view.confirmBorrow();
    expect(events.saveCheckoutBasket).toHaveBeenCalledWith(expect.objectContaining({
      currency: checkout().pricingPreview.currency, totalAmount: checkout().pricingPreview.totalAmount
    }));
    await Promise.resolve();
  });

  it('returns to details before closing a paid draft on escape', async () => {
    const { view, dialog, drafts, popup } = await paymentReview();
    view.onEscapePressed(new KeyboardEvent('keydown'));
    expect(dialog()?.paymentStep).toBe(false);
    expect(view.borrowDialogViewState().busyLabel).toBe('asset.borrow.continuing');
    view.onEscapePressed(new KeyboardEvent('keydown'));
    expect(dialog()).toBeNull();
    expect(popup()).not.toBeNull();
    expect(drafts.read('alice', 'hike', 'van')).toMatchObject({ paymentStep: false });
  });

  it('prevents borrowing when loading the scope fails, then closes the overlay via the store', async () => {
    const { view, catalog, store, fixture, dialog } = explore();
    catalog.loadOwnedAssetDetailById.mockRejectedValue(new Error('offline'));
    view.onCardMenuAction(asset(), { actionId: 'borrowAsset' });
    await Promise.resolve();
    expect(dialog()?.error).toBe('asset.borrow.error.checkout');
    view.closeBorrowDialog();
    store.assetExploreAssetViewIdRef.set('van');
    store.requestResourceAssetViewClose();
    fixture.detectChanges();
    expect(store.assetExploreAssetViewIdRef()).toBeNull();
  });
});

describe('asset checkout identity and recovery', () => {
  it('only uses the viewer profile by id when the profile store is not hydrated', async () => {
    const { view, profile, users, catalog } = explore();
    profile.activeUserProfile.set(null);
    profile.activeUserId.set('new-viewer');
    view.openAssetView(asset());
    await Promise.resolve();
    expect(catalog.loadOwnedAssetDetailById).toHaveBeenCalledWith('new-viewer', 'van');
    expect(users.peekCachedUsers).not.toHaveBeenCalled();
    users.peekCachedUserById.mockReturnValueOnce(bob);
    profile.activeUserId.set('bob');
    expect(view.activeUser()).toBe(bob);
    profile.activeUserId.set('');
    view.openBorrowFromBadge(asset());
    expect(catalog.loadOwnedAssetDetailById).toHaveBeenCalledOnce();
  });

  it.each(['account', 'stage', 'event', 'group', 'generation', 'close'])(
    'does not apply late checkout details after a change of %s', async reason => {
      const { view, assets, dialog, catalog, store, profile, fixture } = explore();
      const context = store.popupContextRef()!;
      catalog.loadOwnedAssetDetailById.mockResolvedValue({ ...asset(), borrowWindow: windowForTrip });
      view.openBorrowFromBadge(asset());
      expect(dialog()).not.toBeNull();
      if (reason === 'account') profile.activeUserProfile.set(bob);
      if (reason === 'stage') store.popupContextRef.set({ ...context, subEvent: { ...context.subEvent, id: 'later' } });
      if (reason === 'event') store.popupContextRef.set({ ...context, ownerId: 'other' });
      if (reason === 'group') store.popupContextRef.set({ ...context, groupId: 'other' });
      if (reason === 'generation') assets.isCurrentAssetEditorLoad.mockReturnValue(false);
      if (reason === 'close') view.closeBorrowDialog();
      await Promise.resolve();
      fixture.detectChanges();
      expect(assets.applyAssetEditorForm).not.toHaveBeenCalled();
      expect(assets.setAssetEditorLoading).not.toHaveBeenCalled();
      if (reason !== 'generation') expect(dialog()).toBeNull();
    }
  );

  it('does not open a basket for a missing asset owner or a closed event', () => {
    const { view, store, assets, dialog } = explore();
    view.openBorrowDialog(asset({ ownerUserId: ' ' }));
    view.openBorrowDialog(asset({ ownerUserId: undefined }));
    store.popupContextRef.set(null);
    view.openBorrowDialog(asset());
    expect(assets.openAssetEditorEdit).not.toHaveBeenCalled();
    expect(dialog()).toBeNull();
  });

  it.each([{ id: 'other' }, { ownerUserId: 'other' }, { ownerUserId: undefined }])(
    'rejects mismatched checkout details even with a matching booking window %j', async replacement => {
      const { dialog, assets, view, catalog } = await borrowing({}, replacement);
      expect(dialog()).toMatchObject({ borrowWindow: null, error: 'asset.borrow.error.checkout' });
      view.confirmBorrow();
      expect(assets.applyAssetEditorForm).not.toHaveBeenCalled();
      expect(catalog.saveOwnedAsset).not.toHaveBeenCalled();
    }
  );

  it('never sends a pending selection or stores its payment method for a replacement profile', async () => {
    const { view, profile, events, dialog, drafts, catalog } = await borrowing({ pricing });
    view.confirmBorrow();
    await vi.waitFor(() => expect(dialog()?.paymentStep).toBe(true));
    profile.activeUserProfile.set(bob);
    view.confirmBorrow();
    expect(dialog()).toBeNull();
    expect(events.authorizeCheckout).not.toHaveBeenCalled();
    expect(catalog.saveOwnedAsset).not.toHaveBeenCalled();
    expect(drafts.read('bob', 'hike', 'van')).toBeNull();
    expect(drafts.read('alice', 'hike', 'van')).not.toBeNull();
  });

  it.each([null, '   offline  ', {}, new Error('')])('allows retry after a failed basket save %#', async error => {
    const { view, dialog, events, drafts } = await borrowing({ pricing });
    if (error === null) events.saveCheckoutBasket.mockResolvedValueOnce(null);
    else events.saveCheckoutBasket.mockRejectedValueOnce(error);
    view.confirmBorrow();
    await vi.waitFor(() => expect(dialog()?.busy).toBe(false));
    expect(dialog()?.error).toBe(typeof error === 'string' ? 'offline' : 'asset.borrow.error.checkout');
    expect(drafts.read('alice', 'hike', 'van')).toBeNull();
    events.saveCheckoutBasket.mockResolvedValueOnce({ expiresAtIso: ' ', items: [{}, { expiresAtIso: ' 2031-07-12T12:00:00 ' }] });
    view.confirmBorrow();
    await vi.waitFor(() => expect(dialog()?.paymentStep).toBe(true));
    expect(dialog()?.expiresAtIso).toBe('2031-07-12T12:00:00');
  });

  it.each([{ id: 'other' }, { type: 'Supplies' }, { ownerUserId: 'other' }, { ownerUserId: undefined }])(
    'rejects a save response that belongs to a different asset %j', async patch => {
      const { view, catalog, resources, activity, dialog } = await borrowing();
      catalog.saveOwnedAsset.mockResolvedValueOnce(asset(patch));
      view.confirmBorrow();
      await vi.waitFor(() => expect(dialog()?.error).toBe('asset.borrow.error.send'));
      expect(resources.replaceSubEventResourceState).not.toHaveBeenCalled();
      expect(activity.emitActivityResourceMemberDeltaSync).not.toHaveBeenCalled();
    }
  );

  it.each([{ ownerId: 'different' }, { subEventId: 'different' }, { assetOwnerUserId: 'different' },
    { assetAssignmentIds: {} }, { assetAssignmentIds: { Transport: ['other'] } }])(
    'preserves the current counter and draft on an unrelated assignment response %j', async patch => {
      const { view, resources, activity, dialog, store, drafts } = await paymentReview(true);
      resources.replaceSubEventResourceState.mockImplementation(async state => ({ ...state, ...patch }));
      view.confirmBorrow();
      await vi.waitFor(() => expect(dialog()?.error).toBe('asset.borrow.error.send'));
      expect(activity.emitActivityResourceMemberDeltaSync).not.toHaveBeenCalled();
      expect(store.visibleResourceStates()).toEqual([]);
      expect(drafts.read('alice', 'hike', 'van')).not.toBeNull();
    }
  );

  it('keeps the form open after an unconfirmed assignment, without incrementing member counters', async () => {
    const { view, resources, activity, dialog, store, users } = await borrowing();
    resources.replaceSubEventResourceState.mockResolvedValue(null);
    users.peekCachedUsers.mockClear();
    view.confirmBorrow();
    await vi.waitFor(() => expect(dialog()?.error).toBe('asset.borrow.error.send'));
    expect(activity.emitActivityResourceMemberDeltaSync).not.toHaveBeenCalled();
    expect(store.visibleResourceStates()).toEqual([]);
    expect(users.peekCachedUsers).not.toHaveBeenCalled();
  });

  it('ignores edits and cancellation while the request is busy or the card is gone', async () => {
    const { view, dialog, popup, dialogs } = await borrowing();
    const update = () => {
      view.setBorrowTime('end', '17:00');
      view.setBorrowDateRange(null, null);
      view.toggleBorrowPolicy('extra');
      view.onBorrowQuantityChange(2);
      view.requestCancelBorrowLifecycle();
    };
    const pending = { ...dialog()!, busy: true };
    dialog.set(pending);
    update();
    expect(dialog()).toBe(pending);
    expect(dialogs.open).not.toHaveBeenCalled();
    dialog.set({ ...pending, busy: false });
    popup.set({ ...popup()!, cards: [] });
    view.setBorrowTime('start', '12:00');
    view.setBorrowDateRange(null, null);
    view.syncBorrowCheckoutEditor(dialog());
    view.clearBorrowDraft('van');
    expect(dialog()).toBeNull();
    update();
    popup.set(null);
    view.clearBorrowDraft('van');
    expect(dialog()).toBeNull();
  });
});

describe('Explore scope changes and partial data', () => {
  it.each(['account', 'stage', 'group', 'close'])('does not open a delayed service chat after %s changes', async change => {
    const { activities, view, profile, open, store } = explore();
    view.onCardMenuAction(asset(), { actionId: 'contactOwner' });
    expect(activities.ensureEventChatPopupLoaded).toHaveBeenCalledOnce();
    if (change === 'account') profile.activeUserProfile.set(bob);
    if (change === 'stage') open('next');
    if (change === 'group') store.popupContextRef.update(context => ({ ...context!, groupId: 'next' }));
    if (change === 'close') view.closeExplorePopup();
    await Promise.resolve();
    expect(activities.openStackedEventChat).not.toHaveBeenCalled();
  });

  it('discards details requested under a previous viewer', async () => {
    const { view, profile, assets, catalog } = explore();
    catalog.loadOwnedAssetDetailById.mockResolvedValue(asset());
    view.openAssetView(asset());
    profile.activeUserProfile.set(bob);
    await Promise.resolve();
    expect(assets.applyAssetEditorForm).not.toHaveBeenCalled();
    expect(assets.setAssetEditorLoading).toHaveBeenCalledWith(false);
  });

  it('leaves the date window and order intact when an incomplete or delegated menu event arrives', () => {
    const { view, share, popup, store, activities } = explore();
    const before = popup();
    view.setDateRange(null, null);
    view.onMenuSelect({});
    share.handleMenu.mockReturnValueOnce(true);
    view.onMenuSelect({ context: { menu: 'asset-explore-order', order: 'lowest-price' } });
    expect(popup()).toBe(before);
    expect(view.order()).toBe('availability');
    const state = view.popupViewState();
    const partial = { ...state, categoryOptionsByType: { Transport: [], Accommodation: [], Supplies: [] } };
    expect(view.categoryMenuItems(partial)).toEqual([]);
    const categories = view.categoryMenuItems(state);
    expect(categories.map((branch: any) => branch.label)).toEqual(['Transport', 'Accommodation', 'Supplies']);
    expect(categories[0].items.slice(1).map((item: any) => item.label)).toEqual(state.categoryOptionsByType.Transport);
    view.onCardMenuAction(asset(), { actionId: 'unknown' });
    view.onCardMenuAction(asset({ ownerUserId: undefined }), { actionId: 'contactOwner' });
    expect(activities.ensureEventChatPopupLoaded).not.toHaveBeenCalled();
    store.assetExploreAssetViewIdRef.set('missing');
    expect(view.assetView()).toBeNull();
    expect(view.resolveCard('  ')).toBeNull();
    store.closeResourcePopup();
    view.selectCategory('Transport', '');
    view.setDateRange(null, null);
    view.clearBorrowDraft('van');
    view.onEscapePressed(new KeyboardEvent('keydown'));
    expect(popup()).toBeNull();
    expect(view.popupSubtitle()).toBe('event');
  });

  it('normalizes missing dates to the allowed window and refuses unparseable booking bounds', async () => {
    const { view, dialog, catalog, checkout, fixture } = await borrowing();
    expect(view.normalizeBorrowSelectionToWindow('invalid', 'invalid', windowForTrip)).toEqual(
      { startAtIso: expect.stringContaining('T12:00'), endAtIso: expect.stringContaining('T14:00') });
    dialog.set({ ...dialog()!, startAtIso: 'invalid', borrowWindow: { ...windowForTrip, endAtIso: undefined as any } });
    fixture.detectChanges();
    expect(view.borrowDialogViewState().lineItems[0].detail).toBe('asset.borrow.request');
    expect(checkout().footerItems.at(-1).disabled).toBe(true);
    view.confirmBorrow();
    expect(catalog.saveOwnedAsset).not.toHaveBeenCalled();
  });

  it('uses the parent or stage subtitle alone and supports a missing event title', () => {
    const { view, store } = explore();
    const context = store.popupContextRef()!;
    store.popupContextRef.set({ ...context, parentTitle: '' });
    expect(view.popupViewState().subtitle).toBe('Hiking');
    store.popupContextRef.set({ ...context, subEvent: { ...context.subEvent, name: undefined as any } });
    expect(view.popupViewState()).toMatchObject({ title: 'Explore - Sub Event', subtitle: 'Trip' });
    store.popupContextRef.set({ ...store.popupContextRef()!, parentTitle: '' });
    expect(view.popupViewState().subtitle).toBe('event');
    expect(view.timeframeLabel('invalid', end)).toBe('');
    view.i18n.currentLanguage.set('hu');
    expect(view.timeframeLabel(start, '2030-07-14T14:00:00')).toContain(' - ');
  });

  it('keeps the previous draft while a stale editor reports changes', async () => {
    const { view, dialog, drafts } = await paymentReview();
    const old = dialog()!;
    const review = drafts.read('alice', 'hike', 'van');
    view.setBorrowDateRange(null, null);
    view.setBorrowTime('start', '12:00');
    expect(dialog()).toBe(old);
    expect(drafts.read('alice', 'hike', 'van')).toBe(review);
    view.setBorrowTime('start', '12:15');
    expect(dialog()).toMatchObject({ paymentStep: false, checkoutSessionId: null });
    const saved = drafts.read('alice', 'hike', 'van');
    expect(saved?.startAtIso).toMatch(/T12:15/);
    view.saveBorrowDraft('alice', 'hike', old);
    expect(drafts.read('alice', 'hike', 'van')).toBe(saved);
    const current = dialog();
    view.backToBorrowDetails();
    expect(dialog()).toBe(current);
  });

  it('rejects a missing required choice and ignores an invalid authorized range', async () => {
    const { view, dialog, catalog } = await borrowing({ policies: [terms] });
    dialog.set({ ...dialog()!, acceptedPolicyIds: [] });
    view.confirmBorrow();
    await Promise.resolve();
    expect(catalog.saveOwnedAsset).not.toHaveBeenCalled();
    dialog.set({ ...dialog()!, borrowWindow: { ...windowForTrip, endAtIso: start } });
    const invalid = dialog();
    view.setBorrowTime('end', '13:00');
    expect(dialog()).toBe(invalid);
  });

  it('retains existing bookings and forwards the pending count on top of the matching parent snapshot', async () => {
    const old = { id: 'old', userId: 'other', status: 'pending', requestKind: 'borrow',
      booking: { ...windowForTrip, inventoryApplied: true, acceptedPolicyIds: ['terms'] } };
    const { view, catalog, activity, resources, store, dialog } = await borrowing({ requests: [old] });
    activity.activityMembersSyncByOwnerId.set({ van: { eventId: 'trip', subEventId: 'hike',
      acceptedMembers: 1, pendingMembers: 2 } });
    store.popupContextRef.update(context => ({ ...context!, subEvent: {
      ...context!.subEvent, carsCapacityMin: 1, carsCapacityMax: 3
    } }));
    resources.replaceSubEventResourceState.mockImplementation(async state => ({ ...state,
      resourceMetricsByType: { Transport: { capacityMin: 2, capacityMax: 5, pending: 3, accepted: 1 } }
    }));
    view.confirmBorrow();
    await vi.waitFor(() => expect(dialog()).toBeNull());
    const saved = catalog.saveOwnedAsset.mock.calls[0][1];
    expect(saved.requests[1]).toEqual(old);
    expect(saved.requests[1].booking.acceptedPolicyIds).not.toBe(old.booking.acceptedPolicyIds);
    expect(activity.cacheActivityMemberStatusChange).toHaveBeenCalledWith(expect.objectContaining({ pendingMemberDelta: 1 }),
      { acceptedMembers: 1, pendingMembers: 2, capacityTotal: 4 });
    expect(activity.emitActivityResourceMemberDeltaSync).toHaveBeenCalledWith(expect.objectContaining({
      assetId: 'van', pendingMemberDelta: 1, capacityMinDelta: 1, capacityMaxDelta: 2
    }));
  });
});

describe('Explore request failures and board refreshes', () => {
  it.each([true, false])('keeps the original send error when failure reporting is offline (cash %s)', async cash => {
    const { view, catalog, events, dialog, drafts, payment, checkout, fixture } = await paymentReview(cash);
    catalog.saveOwnedAsset.mockResolvedValueOnce(null);
    const report = vi.spyOn(TestBed.inject(ErrorHandler), 'handleError').mockImplementation(() => {});
    const offline = new Error('report offline');
    events.updateCheckoutBasketState.mockRejectedValueOnce(offline);
    view.confirmBorrow();
    fixture.detectChanges();
    expect(checkout().footerItems.at(-1).label).toBe(cash
      ? 'event.editor.payment.cash.confirming' : 'asset.borrow.paying');
    const pending = dialog();
    view.selectBorrowPaymentMethod({ id: 'later' });
    expect(dialog()).toBe(pending);
    await vi.waitFor(() => expect(payment.closeProviderWindow).toHaveBeenCalledOnce());
    expect(dialog()).toMatchObject({ busy: false, error: 'asset.borrow.error.send' });
    expect(report).toHaveBeenCalledWith(offline);
    expect(drafts.read('alice', 'hike', 'van')).not.toBeNull();
    expect(events.updateCheckoutBasketState).toHaveBeenCalledWith(expect.objectContaining({
      resultState: 'failed', checkoutState: cash ? 'confirmed' : 'pay'
    }));
  });

  it.each(['basket', 'payment'])('does not publish a late %s error to the next stage', async mode => {
    const { view, events, dialog, open, payment } = mode === 'basket' ? await borrowing({ pricing }) : await paymentReview();
    const reject = async () => {
      view.closeExplorePopup();
      open('new');
      throw new Error('late');
    };
    (mode === 'basket' ? events.saveCheckoutBasket : events.authorizeCheckout).mockImplementation(reject);
    view.confirmBorrow();
    if (mode === 'payment') await vi.waitFor(() => expect(payment.closeProviderWindow).toHaveBeenCalledOnce());
    else await Promise.resolve();
    expect(dialog()).toBeNull();
    expect(events.updateCheckoutBasketState).not.toHaveBeenCalled();
  });

  it('ignores a stale detail error after closing the editor', async () => {
    const { view, dialog, catalog, assets } = explore();
    catalog.loadOwnedAssetDetailById.mockRejectedValueOnce(new Error('timeout'));
    view.openBorrowFromBadge(asset());
    view.closeBorrowDialog();
    await Promise.resolve();
    expect(dialog()).toBeNull();
    expect(assets.setAssetEditorLoading).not.toHaveBeenCalled();
  });

  it('keeps the current selection on removal and ignores an already closed cancellation', async () => {
    const { view, drafts, popup, dialogs, dialog, checkout } = await paymentReview();
    popup.set({ ...popup()!, cards: [] });
    view.requestCancelBorrowLifecycle();
    expect(dialogs.open.mock.calls[0][0].message).toBe('borrow');
    drafts.clear('alice', 'hike', 'van');
    await dialogs.open.mock.calls[0][0].onConfirm();
    expect(dialog()).toBeNull();
    checkout.set({ mode: 'borrow', sourceId: 'van' });
    view.closeBorrowDialog();
    expect(checkout()).toBeNull();
  });

  it('preserves independent assignment groups and supplies on a new borrow', () => {
    const { view, store } = explore();
    const truck = asset({ id: 'truck' });
    const water = asset({ id: 'water', type: 'Supplies' });
    store.popupContextRef.update(context => ({ ...context!,
      fallbackCardsByType: { Transport: [truck], Supplies: [water] }
    } as any));
    store.assignedAssetIdsByKey['hike:Transport'] = ['truck'];
    store.assignedAssetIdsByKey['hike:Supplies'] = ['water'];
    store.setSupplyContributionEntries('hike', 'water', [{ quantity: 3 }] as any);
    const context = store.popupContextRef();
    const next = view.buildResourceState(context, water);
    expect(next.fallbackAssetCardsByType.Transport).toMatchObject([{ id: 'truck' }]);
    expect(next.assetAssignmentIds.Supplies).toEqual(['water']);
    expect(next.supplyContributionEntriesByAssetId.water).toMatchObject([{ quantity: 1 }, { quantity: 3 }]);
    expect(store.supplyContributionEntries('hike', 'water')).toEqual([{ quantity: 3 }]);
    const requests = [
      { requestKind: 'manual' }, { requestKind: 'borrow', status: 'pending', userId: 'alice', booking: windowForTrip },
      { requestKind: 'borrow', status: 'accepted', userId: 'alice', booking: windowForTrip },
      { requestKind: 'borrow', status: 'accepted', userId: 'alice', booking: { ...windowForTrip, eventId: 'other' } }
    ];
    const saved = view.buildResourceState(context, asset({ requests }));
    expect(saved.assetSettingsByType.Transport.van.quantity).toBe(2);
    expect(saved.assetAssignmentIds.Transport).toEqual(['truck', 'van']);
    expect(store.assignedAssetIdsByKey['hike:Transport']).toEqual(['truck']);
  });

  it('defaults to the configured desktop page size without a browser window', () => {
    const { view } = explore();
    const original = window;
    try {
      vi.stubGlobal('window', undefined);
      expect(view.initialPageSize(7)).toBe(20);
      view.smartListConfig.initialPageSize = undefined;
      expect(view.initialPageSize(7)).toBe(7);
    } finally {
      vi.stubGlobal('window', original);
    }
  });
});
