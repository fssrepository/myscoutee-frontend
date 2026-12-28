import { signal } from '@angular/core';
import { ComponentFixtureAutoDetect, TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { DialogStore } from '@fssrepository/myscoutee-components';
import { ChatShareStore } from '../../../../shared/ui/context/stores/chat/chat-share.store';
import { ActivityResourcesService } from '../../../../shared/core/base/services/events/activity-resources.service';
import { AssetsService as SharedAssetsService } from '../../../../shared/core/base/services/assets/assets.service';
import { EventsService } from '../../../../shared/core/base/services/events/events.service';
import { WorkspaceDeploymentConfigurationService } from '../../../../shared/core/base/services/platform/workspace-deployment-configuration.service';
import { GameService } from '../../../../shared/core/base/services/accounts/game.service';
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
    assetCards: signal([]), showAssetForm: signal(false), assetFormCheckout: checkout,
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
  const events = { saveCheckoutBasket: vi.fn(), authorizeCheckout: vi.fn(), updateCheckoutBasketState: vi.fn() };
  const payment = { openProviderWindow: vi.fn(), completeCustomerAction: vi.fn(), closeProviderWindow: vi.fn() };
  const provider = { paymentProviderId: signal('stripe') };
  const profile = { activeUserId: signal('alice'), activeUserProfile: signal<typeof alice | null>(alice),
    getUserProfile: vi.fn(), reportTargetName: vi.fn() };
  const users = { peekCachedUsers: vi.fn(() => [alice, bob]), peekCachedUserById: vi.fn() };
  const game = { getGameCardsUsersSnapshot: vi.fn(() => [bob]) };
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
    { provide: GameService, useValue: game },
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
    assets, catalog, editor, resources, events, profile, users, game, activity, dialogs, reports, activities, guide, unregister };
}

afterEach(() => {
  TestBed.resetTestingModule();
  localStorage.removeItem(APP_STORAGE_KEYS.assetBorrowDrafts);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('visible asset pages', () => {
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

  it('uses projected, profile, game and cached owner avatars in order', () => {
    const { view, profile, users, game } = explore();
    expect(view.ownerAvatarUrl(asset({ ownerAvatarUrl: ' card.jpg ' }))).toBe('card.jpg');
    profile.getUserProfile.mockReturnValueOnce({ images: [' ', 'profile.jpg'] });
    expect(view.ownerAvatarUrl(asset())).toBe('profile.jpg');
    expect(view.ownerAvatarUrl(asset())).toBeNull();
    expect(game.getGameCardsUsersSnapshot).toHaveBeenCalledOnce();
    users.peekCachedUserById.mockReturnValueOnce({ images: ['cache.jpg'] });
    expect(view.ownerAvatarUrl(asset({ ownerUserId: 'carl' }))).toBe('cache.jpg');
    expect(view.ownerAvatarUrl(asset({ ownerUserId: '' }))).toBeNull();
    expect(view.ownerAvatarUrl(asset({ ownerUserId: 'dave', ownerName: '' }))).toBeNull();
  });

  it('builds a service chat scoped to the viewer, owner and stage', async () => {
    const { view, activities } = explore();
    view.onCardMenuAction(asset({ ownerUserId: 'alice' }), { actionId: 'contactOwner' });
    expect(activities.ensureEventChatPopupLoaded).not.toHaveBeenCalled();
    view.onCardMenuAction(asset(), { actionId: 'contactOwner' });
    await Promise.resolve();
    expect(activities.openStackedEventChat).toHaveBeenCalledWith({
      chatId: 'c-service-asset-van-hike-alice', ownerId: 'van', channelType: 'serviceEvent', parentZIndex: 2630
    }, expect.objectContaining({ serviceContext: 'asset', assetId: 'van', memberIds: ['alice', 'bob'] }));
  });

  it.each(['found', 'missing', 'error', 'stale', 'stale error', 'anonymous'])(
    'resolves a read-only editor for %s details', async state => {
      const { view, assets, catalog, profile } = explore();
      if (state === 'anonymous') profile.activeUserProfile.set({ ...alice, id: '' });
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
