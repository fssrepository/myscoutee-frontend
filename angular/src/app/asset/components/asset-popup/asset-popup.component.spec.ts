import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { ChangeDetectorRef, ErrorHandler, computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';

import { DialogStore, UiLinkUtils } from '@fssrepository/myscoutee-components';
import { ActivityResourcesService, AssetTicketsService, AssetsService, I18nService, ShareTokensService } from '../../../shared/core';
import * as AppConstants from '../../../shared/core/common/workspace-constants';
import type * as AssetContracts from '../../../shared/core/contracts/assets/asset.interface';
import type { UserDto } from '../../../shared/core/contracts/accounts/workspace-user.interface';

import { ActivityStore } from '../../../shared/ui/context/stores/activity/activity.store';
import { AppRuntimeStore } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/app/app-runtime.store';
import { AssetAvailabilityPopupStore } from '../../../shared/ui/context/stores/asset/asset-availability-popup.store';
import { AssetPopupStore } from '../../../shared/ui/context/stores/asset/asset-popup.store';
import { AssetStore } from '../../../shared/ui/context/stores/asset/asset.store';

import { SubEventResourcePopupStore } from '../../../shared/ui/context/stores/event/sub-event-resource-popup.store';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';
import { AssetAvailabilityPopupComponent } from '../asset-availability-popup/asset-availability-popup.component';
import { AssetEditorPopupComponent } from '../asset-editor-popup/asset-editor-popup.component';
import { AssetPopupComponent } from './asset-popup.component';

describe('AssetPopupComponent ticket cache reactivity', () => {
  const activeUserId = signal('owner-1');
  const activeUserProfile = signal<UserDto | null>(null);
  const dbRevision = signal(0);
  const peekTicketCountByUser = vi.fn(() => {
    dbRevision();
    return 1;
  });
  const signalUserTicketBucketCount = vi.fn();
  const emitActivityResourceMemberDeltaSync = vi.fn();
  const patchUserCounterDeltas = vi.fn();
  const syncTickets = vi.fn();

  beforeEach(() => {
    activeUserId.set('owner-1');
    activeUserProfile.set(null);
    dbRevision.set(0);
    peekTicketCountByUser.mockClear();
    signalUserTicketBucketCount.mockClear();
    emitActivityResourceMemberDeltaSync.mockClear();
    patchUserCounterDeltas.mockClear();
    syncTickets.mockReset().mockResolvedValue({ upserts: [], removedIds: [], total: 0 });
    TestBed.configureTestingModule({
      providers: [
        AssetAvailabilityPopupStore,
        AssetPopupStore,
        AssetStore,
        SubEventResourcePopupStore,
        {
          provide: WorkspaceUserProfileStore,
          useValue: {
            activityMenuCounts: () => ({ rates: 2, chats: 3, events: 4, assets: 6 }),
            activeUserId: activeUserId.asReadonly(),
            activeUserProfile: () => activeUserProfile(),
            getActiveUserId: () => activeUserId(),
            getUserProfile: () => activeUserProfile()
          }
        },
        {
          provide: AppRuntimeStore,
          useValue: { isOnline: () => true }
        },
        {
          provide: ActivityStore,
          useValue: {
            getUserCounterOverrides: () => ({}),
            signalUserTicketBucketCount,
            signalUserAssetBucketCount: vi.fn(),
            emitActivityResourceMemberDeltaSync,
            patchUserCounterDeltas
          }
        },
        {
          provide: AssetsService,
          useValue: {
            peekOwnedAssetsByUser: () => [],
            queryOwnedAssetsByUser: async () => []
          }
        },
        {
          provide: AssetTicketsService,
          useValue: {
            peekTicketCountByUser,
            queryTicketPage: async () => ({ items: [], total: 0 }),
            syncTickets
          }
        },
        {
          provide: ShareTokensService,
          useValue: {}
        },
        {
          provide: DialogStore,
          useValue: {}
        },
        {
          provide: I18nService,
          useValue: {
            revision: () => 0,
            translateParams: (key: string, params: { count: number }) => key + ':' + params.count,
            translate: (value: string | null | undefined) => value ?? ''
          }
        },
        {
          provide: ActivityResourcesService,
          useValue: {}
        },
        {
          provide: ExplanationGuideService,
          useValue: {
            registerContext: () => vi.fn()
          }
        },
        {
          provide: ChangeDetectorRef,
          useValue: { markForCheck: vi.fn() }
        }
      ]
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  function lifecycle() {
    const component = TestBed.runInInjectionContext(() => new AssetPopupComponent());
    const store = TestBed.inject(AssetStore);
    const card = { ...ownedAsset('van', 'Transport', []), status: 'UR', ownerUserId: 'original',
      ownerName: 'First', ownerReleasedAtIso: '2026-01-01', menuActions: ['takeOver'] };
    store.setActiveOwnerUserId('owner-1');
    store.setAssetCards([card]);
    const api = {
      takeOverOwnedAsset: vi.fn(), deleteOwnedAsset: vi.fn(), loadOwnedAssetDetailById: vi.fn()
    };
    Object.assign(TestBed.inject(AssetsService), api);
    const open = vi.fn();
    Object.assign(TestBed.inject(DialogStore), { open });
    const action = (actionId: string) => component['onOwnedAssetCardMenuAction'](card, {
      actionId, card, id: card.id, action: { id: actionId, label: actionId, icon: 'icon' }
    });
    return { component, store, card, api, open, action };
  }

  it('keeps the original card until a takeover succeeds and lets the user retry a refusal', async () => {
    const { card, store, api, open, action } = lifecycle();
    const before = store.findAsset(card.id);
    action('takeOver');
    expect(open.mock.calls[0][0]).toMatchObject({ title: 'take.over.asset.question', message: card.title });
    const confirm = open.mock.calls[0][0].onConfirm;
    api.takeOverOwnedAsset.mockResolvedValueOnce(null);
    const rejected = confirm();
    await expect(rejected).rejects.toThrow();
    expect(store.findAsset(card.id)).toBe(before);
    api.takeOverOwnedAsset.mockResolvedValueOnce({ ...card, ownerUserId: 'owner-1', ownerName: 'New',
      ownerReleasedAtIso: null, status: 'A', menuActions: ['editAsset', 'shareAsset', 'takeOver', 'delete'] });
    const pending = confirm();
    expect(store.findAsset(card.id)).toBe(before);
    await pending;
    expect(store.findAsset(card.id)).toMatchObject({ ownerUserId: 'owner-1', ownerName: 'New',
      status: 'A', menuActions: ['editAsset', 'delete'] });
  });

  it('keeps a second owner’s asset and delete confirmation when the original deletion completes', async () => {
    const { component, card, store, action, api } = lifecycle();
    action('delete');
    const deletion = component['confirmOwnedAssetDeleteAction']();
    expect(api.deleteOwnedAsset).toHaveBeenCalledExactlyOnceWith('owner-1', 'van');
    activeUserId.set('owner-2');
    store.setActiveOwnerUserId('owner-2');
    const replacement = { ...card, title: 'New owner', ownerUserId: 'owner-2' };
    store.setAssetCards([replacement]);
    store.requestAssetDelete(replacement);
    await deletion;
    expect(store.findAsset(card.id)?.title).toBe('New owner');
    expect(store.pendingAssetDeleteCardId()).toBe('van');
    expect(store.deletedAssetEvent()).toBeNull();
  });

  it('cancels, retries and only publishes a confirmed removal once', async () => {
    const { component, store, action, api } = lifecycle();
    const counts = TestBed.inject(ActivityStore).signalUserAssetBucketCount;
    action('delete');
    component['cancelOwnedAssetDelete']();
    component['confirmOwnedAssetDelete']();
    expect(api.deleteOwnedAsset).not.toHaveBeenCalled();
    action('delete');
    api.deleteOwnedAsset.mockRejectedValueOnce(new Error('503'));
    const first = component['confirmOwnedAssetDeleteAction']();
    component['confirmOwnedAssetDelete']();
    await first;
    expect(api.deleteOwnedAsset).toHaveBeenCalledOnce();
    expect(store.pendingAssetDeleteError()).toBe('event.asset.remove.error');
    expect(store.findAsset('van')).not.toBeNull();
    expect(counts).not.toHaveBeenCalled();
    await component['confirmOwnedAssetDeleteAction']();
    expect(store.findAsset('van')).toBeNull();
    expect(store.deletedAssetEvent()).toEqual({ cardId: 'van', revision: 1 });
    expect(store.pendingAssetDeleteCardId()).toBeNull();
    expect(counts).toHaveBeenCalledExactlyOnceWith('owner-1', 'Transport', 0, undefined);
  });

  it('removes a confirmed card without clearing a newer confirmation', async () => {
    const { component, store, action, card } = lifecycle();
    const other = ownedAsset('other', 'Transport', []);
    store.setAssetCards([card, other]);
    action('delete');
    const deletion = component['confirmOwnedAssetDeleteAction']();
    store.requestAssetDelete(other);
    await deletion;
    expect(store.findAsset('van')).toBeNull();
    expect(store.pendingAssetDeleteCardId()).toBe('other');
  });

  it('skips missing or signed-out delete targets and ignores errors for closed dialogs', async () => {
    const { component, store, action, api } = lifecycle();
    api.deleteOwnedAsset.mockRejectedValueOnce(new Error('offline'));
    action('delete');
    const deletion = component['confirmOwnedAssetDeleteAction']();
    store.resetAssetDeleteDialog();
    await deletion;
    expect(store.pendingAssetDeleteError()).toBe('');
    action('delete');
    activeUserId.set('');
    await component['confirmOwnedAssetDeleteAction']();
    action('delete');
    store.removeAssetCard('van');
    await component['confirmOwnedAssetDeleteAction']();
    expect(store.pendingAssetDeleteCardId()).toBeNull();
    expect(api.deleteOwnedAsset).toHaveBeenCalledOnce();
  });

  it('discards takeovers after the actor or the selected card changes', async () => {
    const { store, open, action, api, card } = lifecycle();
    action('takeOver');
    const confirm = open.mock.calls[0][0].onConfirm;
    activeUserId.set('other');
    await confirm();
    expect(api.takeOverOwnedAsset).not.toHaveBeenCalled();
    activeUserId.set('owner-1');
    const stale = confirm();
    store.replaceAssetCard({ ...card, title: 'Updated' });
    await stale;
    expect(store.findAsset('van')?.title).toBe('Updated');
    const pending = confirm();
    activeUserId.set('other');
    await pending;
    expect(store.findAsset('van')?.ownerUserId).toBe('original');
    store.removeAssetCard('van');
    await confirm();
    expect(api.takeOverOwnedAsset).toHaveBeenCalledTimes(2);
  });

  it.each(['edit', 'editAsset'])('restores %s for the confirmed owner when the reply omits menu actions', async edit => {
    const { store, open, action, api, card } = lifecycle();
    store.replaceAssetCard({ ...card, menuActions: [edit] });
    action('takeOver');
    const confirm = open.mock.calls[0][0].onConfirm;
    api.takeOverOwnedAsset.mockResolvedValueOnce({ ...card, ownerUserId: undefined });
    await expect(confirm()).rejects.toThrow('asset.owner.takeover.error');
    api.takeOverOwnedAsset.mockResolvedValueOnce({
      ...card, status: 'A', ownerUserId: 'owner-1', ownerReleasedAtIso: null, menuActions: undefined
    });
    await confirm();
    expect(store.findAsset('van')?.menuActions).toEqual([edit, 'delete']);
  });

  it('applies matching details only to the same editor and stops loading after failure', async () => {
    const { component, card, action, store, api } = lifecycle();
    const load = api.loadOwnedAssetDetailById;
    load.mockResolvedValueOnce({ ...card, title: 'Details' });
    action('editAsset');
    expect(store.assetFormLoading()).toBe(true);
    await Promise.resolve();
    expect(store.assetForm().title).toBe('Details');
    expect(store.assetFormLoading()).toBe(false);
    load.mockResolvedValueOnce({ ...card, id: 'mismatch' });
    await component['openAssetEditor'](card);
    expect(store.findAsset('mismatch')).toBeNull();
    load.mockRejectedValueOnce(new Error('offline'));
    await component['openAssetEditor'](card);
    expect(store.editingAssetId()).toBe('van');
    expect(store.assetFormLoading()).toBe(false);
    load.mockResolvedValueOnce({ ...card, title: 'Late' });
    action('edit');
    component['openAssetEditorCreate']();
    await Promise.resolve();
    expect(store.findAsset('van')?.title).toBe('Details');
    expect(store.editingAssetId()).toBeNull();
    load.mockRejectedValueOnce(new Error('late'));
    const stale = component['openAssetEditor'](card);
    store.closeAssetEditor();
    await stale;
    expect(store.showAssetForm()).toBe(false);
    store.setActiveOwnerUserId('');
    activeUserId.set('');
    await component['openAssetEditor'](card);
    expect(store.assetFormLoading()).toBe(false);
    expect(load).toHaveBeenCalledTimes(5);
  });

  it('opens the actual asset owner’s calendar, maps and normalized external links', () => {
    const { component, store, card, action } = lifecycle();
    const availability = TestBed.inject(AssetAvailabilityPopupStore);
    const load = vi.spyOn(availability, 'ensureAssetAvailabilityPopupLoaded').mockResolvedValue();
    const link = vi.spyOn(UiLinkUtils, 'openExternalUrl').mockImplementation(() => undefined);
    component['openOwnedAssetMap'](card);
    expect(link).not.toHaveBeenCalled();
    component['openOwnedAssetMap']({ ...card, type: 'Accommodation', locationLabel: 'A & B' });
    expect(link).toHaveBeenCalledWith('https://www.google.com/maps/search/?api=1&query=A%20%26%20B');
    action('externalInfo');
    expect(link).toHaveBeenLastCalledWith(UiLinkUtils.normalizeHttpUrl(''));
    card.sourceLink = 'https://example.org';
    action('externalInfo');
    expect(link).toHaveBeenLastCalledWith(UiLinkUtils.normalizeHttpUrl(card.sourceLink));
    action('unknown');
    action('assetAvailability');
    expect(availability.availabilityPopup()).toMatchObject({ assetId: 'van', ownerUserId: 'original' });
    component['openOwnedAssetAvailability']({ ...card, ownerUserId: '' });
    expect(availability.availabilityPopup()?.ownerUserId).toBe('owner-1');
    store.setActiveOwnerUserId('');
    activeUserId.set('');
    component['openOwnedAssetAvailability']({ ...card, ownerUserId: '' });
    component['openOwnedAssetAvailability']({ ...card, id: '' });
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('keeps list rows isolated from nested request menus, bookings and metrics in the catalog', async () => {
    const { component, store } = lifecycle();
    const request = { ...ownedAssetRequest('loan', 'pending'), menuActions: ['approve'],
      booking: { acceptedPolicyIds: ['terms'] } };
    store.setAssetCards([{ ...ownedAsset('van', 'Transport', [request]), metrics: { pendingItems: 1 } }]);
    const page = await firstValueFrom(component['assetSmartListLoadPage']({ filters: { type: 'Transport' } } as any));
    const copy = page.items[0];
    copy.requests[0].menuActions!.pop();
    copy.requests[0].booking!.acceptedPolicyIds!.pop();
    copy.metrics!.pendingItems = 0;
    expect(store.cardsByType('Transport')[0]).toMatchObject({
      requests: [{ menuActions: ['approve'], booking: { acceptedPolicyIds: ['terms'] } }],
      metrics: { pendingItems: 1 }
    });
  });

  it('does not deliver a new owner’s assets to a page that started before switching', async () => {
    const { component, store } = lifecycle();
    const page = firstValueFrom(component['assetSmartListLoadPage']({ filters: { userId: 'owner-1', type: 'Transport' } } as any));
    activeUserId.set('owner-2');
    store.setActiveOwnerUserId('owner-2');
    store.setAssetCards([ownedAsset('new-owner-car', 'Transport', [])]);
    expect(await page).toEqual({ items: [], total: 0 });
  });

  it('ignores a late ticket count for a different profile or order', () => {
    const { component } = lifecycle();
    const popup = TestBed.inject(AssetPopupStore);
    popup.prepareTicketPopupOpen(2);
    const view = component as any;
    for (const filters of [{ userId: 'old' }, { userId: 'owner-1', order: 'past' }]) {
      view.onTicketSmartListStateChange({ items: [], total: 5, query: { filters } });
    }
    expect(popup.ticketTotalCountRef()).toBe(2);
    expect(signalUserTicketBucketCount).not.toHaveBeenCalled();
  });

  it('updates only the open ticket through the SmartList key and respects its holder', () => {
    const { component } = lifecycle();
    const view = component as any;
    const popup = TestBed.inject(AssetPopupStore);
    const row = ticketRow();
    const list = { visibleItemByKey: vi.fn() };
    const update = (flags = {}) => view.onTicketSmartListStateChange({
      query: {}, total: 1, ...flags,
      get items() { throw new Error('Should use the SmartList index'); }
    }, list);
    update({ initialLoading: true });
    expect(list.visibleItemByKey).not.toHaveBeenCalled();
    view.openTicketCodePopup(row, new Event('click'));
    list.visibleItemByKey.mockReturnValueOnce({ ...row, holderUserId: 'other', scanCode: 'other' });
    update({ loading: true });
    expect(signalUserTicketBucketCount).not.toHaveBeenCalled();
    expect(popup.selectedTicketRow()).toBe(row);
    list.visibleItemByKey.mockReturnValueOnce({ ...row, scanCode: 'new' });
    update();
    expect(list.visibleItemByKey).toHaveBeenLastCalledWith('events:event-1');
    expect(popup.selectedTicketCodeValueRef()).toBe('new');
    expect(signalUserTicketBucketCount).toHaveBeenCalledWith('owner-1', 1, undefined);
    activeUserId.set('');
    update();
    expect(list.visibleItemByKey).toHaveBeenCalledTimes(2);
  });

  it('loads sorted ticket pages, maps the info card and cancels polling before transport', async () => {
    const { component } = lifecycle();
    const view = component as any;
    const config = view.ticketSmartListConfig;
    const row = ticketRow();
    const fetch = vi.spyOn(TestBed.inject(AssetTicketsService), 'queryTicketPage').mockResolvedValue({ items: [row], total: 1 });
    expect(await firstValueFrom(view.ticketSmartListLoadPage({}))).toEqual({ items: [row], total: 1 });
    expect(fetch).toHaveBeenCalledWith({ userId: 'owner-1', page: 0, pageSize: 1, order: 'upcoming' });
    const filters = { userId: ' owner-1 ', order: 'past' };
    await firstValueFrom(view.ticketSmartListLoadPage({ filters, page: 2, pageSize: 8 }));
    expect(fetch).toHaveBeenLastCalledWith({ userId: 'owner-1', page: 2, pageSize: 8, order: 'past' });
    const key = config.trackBy(0, row);
    expect(view.ticketInfoCard(row, 'Today')).toMatchObject({ id: key, title: row.title, groupLabel: 'Today' });
    expect(config.pollDelta.revision(row)).toBe(row.revision);
    expect(config.pollDelta.position(row)).toBe(row.dateIso);
    expect(config.groupBy(row)).toBeTruthy();
    expect(config.sortable.sortKey(row, 0, { filters })).toEqual([-Date.parse(row.dateIso), key]);
    expect(config.sortable.sortKey({ ...row, dateIso: '' }, 0, {})).toEqual([0, key]);
    const poll = (signal?: AbortSignal) => firstValueFrom(config.pollDelta.load({ filters }, { knownItems: [] }, { signal }));
    await poll();
    expect(syncTickets).toHaveBeenCalledWith({ userId: 'owner-1', order: 'past', limit: 18, knownItems: [], loadedTail: null }, undefined);
    await poll(AbortSignal.abort());
    activeUserId.set('');
    expect(await firstValueFrom(view.ticketSmartListLoadPage({}))).toEqual({ items: [], total: 0 });
    await firstValueFrom(config.pollDelta.load({}, { knownItems: [] }));
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(syncTickets).toHaveBeenCalledOnce();
  });

  it('orders tickets through the header, then closes the scanner before closing the popup', () => {
    const { component, store } = lifecycle();
    const view = component as any;
    const popup = TestBed.inject(AssetPopupStore);
    store.openAssetPopup('Ticket');
    const model = view.assetPopupModel();
    const order = model.headerControls[0];
    const sourceEvent = new Event('click');
    expect(order.trigger.label()).toBe('upcoming');
    model.onMenuSelect({ itemSelect: { ...order.items[1], sourceEvent } });
    expect(order.trigger.icon()).toBe('history');
    expect(view.assetPopupModel().subtitle).toBe('asset.ticket.events.one:1');
    view.onAssetSmartListStateChange({});
    model.onAction({ action: model.headerControls[1], sourceEvent });
    expect(popup.ticketScanMode()).toBe('ticketScanner');
    const escape = new KeyboardEvent('keydown', { cancelable: true });
    view.onEscapePressed(escape);
    expect(escape.defaultPrevented).toBe(true);
    expect(popup.ticketScanMode()).toBeNull();
    view.onEscapePressed(escape);
    expect(store.popupOpen()).toBe(true);
    view.onEscapePressed(new KeyboardEvent('keydown'));
    expect(store.popupOpen()).toBe(false);
  });

  it('renders the closed shell and leaves Escape available to other dialogs', () => {
    const fixture = TestBed.createComponent(AssetPopupComponent);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-popup')).toBeNull();
    const escape = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    window.dispatchEvent(escape);
    expect(escape.defaultPrevented).toBe(false);
  });

  it('uses the category empty text and live connection status for both lists', async () => {
    const { component, card } = lifecycle();
    const view = component as any;
    const config = view.assetSmartListConfig;
    const online = signal(true);
    Object.assign(TestBed.inject(AppRuntimeStore), { isDataSourceAvailable: online });
    for (const available of [true, false]) {
      online.set(available);
      for (const list of [config, view.ticketSmartListConfig]) {
        expect(list.headerProgress.state()).toBe(available ? 'active' : 'inactive');
      }
    }
    expect(config.showGroupMarker()).toBe(false);
    expect(config.trackBy(10, card)).toBe(card.id);
    for (const type of AppConstants.ASSET_TYPES) {
      const query = type === 'Transport' ? {} : { filters: { type } };
      expect(config.emptyLabel(query)).toBe('asset.owned.empty.' + type.toLowerCase() + '.label');
      expect(config.emptyDescription(query)).toBe('asset.owned.empty.' + type.toLowerCase() + '.description');
    }
    const pending = { filters: { pendingOnly: true } };
    expect(config.emptyLabel(pending)).toContain('pending');
    expect(config.emptyDescription(pending)).toContain('Pending');
    expect(await firstValueFrom(view.assetSmartListLoadPage({}))).toEqual({ items: [], total: 0 });
    expect(await firstValueFrom(view.assetSmartListLoadPage({ filters: { type: 'Supplies' } }))).toEqual({ items: [], total: 0 });
  });

  it('uses the profile counters until the matching overrides arrive and keeps zero badges hidden', () => {
    const { component, store } = lifecycle();
    const view = component as any;
    store.setActiveOwnerUserId('');
    activeUserId.set('');
    expect(view.assetFilterCount('Supplies')).toBe(0);
    expect(view.assetPendingRequestCount()).toBe(0);
    activeUserId.set('owner-1');
    activeUserProfile.set({ id: 'owner-1', activities: { cars: 1, accommodation: 4, supplies: 2, tickets: 3 } } as UserDto);
    Object.assign(TestBed.inject(WorkspaceUserProfileStore), { getUserProfile: () => null });
    Object.assign(TestBed.inject(ActivityStore), { getUserCounterOverrides: () => ({
      cars: 2, asset: { supplies: 0, accommodation: Infinity, carsPending: 3 }
    }) });
    expect(view.assetFilterCount('Transport')).toBe(2);
    expect(view.assetFilterCount('Accommodation')).toBe(0);
    expect(view.assetFilterCount('Ticket')).toBe(3);
    expect(view.assetPendingRequestCount()).toBe(3);
    expect(view.assetFilterMenuItems()[2].counter).toBeNull();
  });

  it('switches category from the toolbar and Pending from the header, opens Add and routes primary navigation only once', () => {
    const { component, store } = lifecycle();
    const view = component as any;
    const navigate = vi.spyOn(view.memberMenuStore, 'openNavigatorActivitiesRequest').mockImplementation(() => undefined);
    store.openAssetPopup('Transport');
    const model = view.assetPopupModel();
    expect(model).toMatchObject({ title: 'activities', subtitle: 'assets · transport' });
    expect(view.assetPopupZIndex()).toBe(12000);
    const select = (itemSelect: any) => model.onMenuSelect({ itemSelect });
    const [, filter, add] = model.toolbarControls;
    const [pending] = model.headerControls;
    expect(filter.trigger.counter).toBeNull();
    select(filter.items[1]);
    expect(view.assetSmartListQuery.filters.type).toBe('Accommodation');
    select(pending.items[0]);
    expect(view.assetPopupModel().headerControls[0].items[0]).toMatchObject({
      ariaLabel: 'asset.filter.all.aria', checked: true, counter: null
    });
    model.onAction({ action: add });
    expect(store.assetForm().type).toBe('Accommodation');
    model.onAction({ action: { id: 'unknown' } });
    select({});
    select({ context: { menu: 'asset-info-card' } });
    select({ context: { menu: 'primary', value: 'assets' } });
    view.confirmBasketSelection();
    expect(store.popupOpen()).toBe(true);
    select({ context: { menu: 'primary', value: 'events' } });
    expect(navigate).toHaveBeenCalledExactlyOnceWith('events');
    expect(store.popupOpen()).toBe(false);
    expect(view.assetPendingOnly()).toBe(false);
  });

  it('dispatches only card actions and lets the menu and delete dialog handle Escape first', () => {
    const { component, store, card } = lifecycle();
    const view = component as any;
    store.openAssetPopup('Transport');
    const closeMenu = vi.fn();
    const menuOpen = signal(true);
    view.assetSmartList = { menuOpen, closeMenu };
    const escape = () => view.onEscapePressed(new KeyboardEvent('keydown', { cancelable: true }));
    escape();
    expect(closeMenu).toHaveBeenCalledOnce();
    menuOpen.set(false);
    view.onAssetSmartListItemSelect({ selectMode: true, item: card });
    view.onAssetDispatchedMenuSelect({});
    view.onAssetDispatchedMenuSelect({ context: { menu: 'primary' } });
    expect(store.pendingAssetDeleteCardId()).toBeNull();
    view.onAssetDispatchedMenuSelect({ context: { menu: 'asset-info-card', assetCard: card,
      card: view.ownedAssetInfoCard(card, null, false), action: { id: 'delete' } } });
    escape();
    expect(store.pendingAssetDeleteCardId()).toBe(card.id);
    expect(store.popupOpen()).toBe(true);
    store.resetAssetDeleteDialog();
    view.assetPopupModel().onClose(new Event('click'));
    expect(store.popupOpen()).toBe(false);
  });

  it('updates the guide and list queries across categories and clears the catalog at logout', async () => {
    const { component, store } = lifecycle();
    const view = component as any;
    const guide = vi.spyOn(TestBed.inject(ExplanationGuideService), 'registerContext');
    for (const type of AppConstants.ASSET_TYPES) {
      store.openAssetPopup(type);
      TestBed.tick();
      expect(view.assetSmartListQuery.filters.type).toBe(type);
      expect(guide).toHaveBeenLastCalledWith('assets.' + type.toLowerCase());
      await Promise.resolve();
    }
    view.setAssetsExplanationContext('assets.supplies');
    expect(guide).toHaveBeenCalledTimes(3);
    activeUserId.set('');
    TestBed.tick();
    expect(store.findAsset('van')).toBeNull();
    expect(view.assetSmartListQuery.filters.userId).toBe('');
  });

  it('keeps the assignment above the parent popup and uses the stage title when available', () => {
    const { view, resources, popup, store } = basket();
    store.openAssetPopup('Supplies');
    store.replaceAssetCard({ ...store.findAsset('water')!, subtitle: undefined } as any);
    view.syncVisibleOwnedAssetListFromStore();
    view.onAssetSmartListStateChange({ items: [], total: 0 });
    expect(view.assetPopupModel()).toMatchObject({
      title: 'Assign Supplies - Walk', subtitle: 'Trip - Walk', backdropTone: 'dim', toolbarControls: []
    });
    expect(view.assetPopupZIndex()).toBe(14000);
    expect(view.assetSmartListConfig.selectMode()).toBe(true);
    resources.popupContextRef.set({ ...popup, parentTitle: '' } as any);
    expect(view.assetPopupModel().subtitle).toBe('Walk');
    resources.popupContextRef.set({ ...popup, subEvent: { id: 'hike' } } as any);
    expect(view.assetPopupModel()).toMatchObject({ title: 'Assign Supplies - Sub Event', subtitle: 'Trip' });
    resources.popupContextRef.set({ ...popup, parentTitle: '', subEvent: { id: 'hike' } } as any);
    expect(view.assetPopupModel().subtitle).toBe('event');
    resources.popupContextRef.set(null);
    expect(view.assetPopupModel().subtitle).toBe('event');
    view.syncPopupSubEventMetrics();
    view.assetPopupModel().onClose(new Event('click'));
    expect(resources.assignContextRef()).toBeNull();
    expect(store.popupOpen()).toBe(false);
  });

  it('routes basket changes through selection and shows pending and retry state on the save action', async () => {
    const { view, store, resources, save } = basket();
    const card = store.findAsset('apple')!;
    const select = vi.fn(() => view.onAssetSmartListItemSelect({ item: card, selectMode: true }));
    view.onAssetFilterChange('Accommodation');
    view.openOwnedAssetAvailability(card);
    view.onOwnedAssetCardMenuAction(card, { actionId: 'delete' });
    view.onAssetSmartListItemSelect({ item: card, selectMode: false });
    expect(store.pendingAssetDeleteCardId()).toBeNull();
    expect(view.assetAssignBasketCount()).toBe(2);
    view.onOwnedAssetCardMenuAction(card, { actionId: 'toggleSelection' }, select);
    expect(view.assetAssignBasketCount()).toBe(1);
    const model = view.assetPopupModel();
    const [branch, confirm] = model.headerControls[0].items;
    const item = branch.items[0];
    model.onMenuSelect({ itemSelect: item });
    expect(view.assetAssignBasketCount()).toBe(1);
    model.onMenuSelect({ itemSelect: { ...item, action: 'remove' } });
    expect(view.assetAssignBasketCount()).toBe(0);
    save.mockRejectedValueOnce(new Error('offline'));
    expect(confirm.progress.state()).toBeNull();
    model.onMenuSelect({ itemSelect: confirm });
    expect(confirm.progress.state()).toBe('loading');
    await vi.waitFor(() => expect(confirm.progress.state()).toBe('error'));
    expect(view.assetPopupModel().headerControls[0].items[0].palette).toBe('danger');
    select();
    expect(resources.pendingAssignSaveRef()).toBeNull();
    expect(confirm.progress.state()).toBeNull();
  });

  it('leaves the basket editable after cancellation and ignores errors for a closed basket', async () => {
    const { view, resources, save } = basket();
    activeUserId.set('');
    view.confirmBasketSelection();
    expect(save).not.toHaveBeenCalled();
    activeUserId.set('owner-1');
    save.mockRejectedValueOnce(new DOMException('cancelled', 'AbortError'));
    view.confirmBasketSelection();
    await vi.waitFor(() => expect(resources.pendingAssignSaveRef()).toBeNull());
    expect(view.canConfirmBasketSelection()).toBe(true);
    save.mockRejectedValueOnce(new Error('late'));
    view.confirmBasketSelection();
    view.closeAssetPopup();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(resources.pendingAssignSaveRef()).toBeNull();
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('resolves assigned cards once for stage totals and skips missing or empty supplies', () => {
    const { view, store, resources, popup } = basket();
    const empty = { ...ownedAsset('empty', 'Supplies', []), capacityTotal: 0 };
    store.setAssetCards([empty, ownedAsset('water', 'Supplies', [])]);
    resources.assignedAssetIdsByKey['hike:Supplies'] = ['empty', 'missing', 'water'];
    resources.setSupplyContributionEntries('hike', 'water', [{ quantity: 2 }] as any);
    const resolve = vi.spyOn(resources, 'resolveAssignedAssetIds');
    expect(view.subEventAssetCapacityMetrics(popup.subEvent, 'Supplies')).toEqual({
      joined: 2, pending: 0, capacityMin: 0, capacityMax: 3
    });
    expect(resolve).toHaveBeenCalledOnce();
    activeUserProfile.set({ id: 'owner-1', name: 'Owner', initials: 'O' } as UserDto);
    store.setActiveOwnerUserId('');
    const save = vi.fn().mockResolvedValue(store.findAsset('water'));
    Object.assign(TestBed.inject(AssetsService), { saveOwnedAssetRequests: save });
    view.syncSubEventManualAssetRequests(popup.subEvent, true);
    expect(store.findAsset('empty')?.requests).toEqual([]);
    expect(save).toHaveBeenCalledWith('owner-1', 'water', expect.any(Array));
  });

  it('indexes owned assets by type and id and invalidates the index on server replacement', () => {
    const store = TestBed.inject(AssetStore);
    const cards = Array.from({ length: 300 }, (_, id) => ownedAsset(String(id), 'Transport', []));
    store.setAssetCards([...cards, ownedAsset('299', 'Supplies', [])]);
    const scan = vi.spyOn(store.assetCards(), 'find');
    expect(store.findAsset(' 299 ')).toBe(store.assetCards()[299]);
    expect(store.findAsset('299', 'Supplies')).toBe(store.assetCards()[300]);
    expect(store.hasAsset('299', 'Accommodation')).toBe(false);
    expect(store.hasAsset(' ')).toBe(false);
    expect(scan).not.toHaveBeenCalled();
    store.applyAssetCards([cards[0]]);
    expect(store.hasAsset('299')).toBe(false);
    expect(store.findAsset('0')).toBe(store.assetCards()[0]);
  });

  it('keeps keyed updates reactive and preserves adjacent cards across layout changes', () => {
    const store = TestBed.inject(AssetStore);
    const car = ownedAsset('1', 'Transport', []);
    store.setAssetCards([car, ownedAsset('2', 'Transport', [])]);
    const original = store.assetCards();
    const selected = computed(() => store.findAsset('1', 'Transport'));
    expect(selected()).toBe(original[0]);
    expect(store.replaceAssetCard(car)).toBe(false);
    expect(store.assetCards()).toBe(original);
    expect(store.replaceAssetCard({ ...car, title: 'Updated' }, { mutation: true, reloadList: false })).toBe(true);
    expect(selected()?.title).toBe('Updated');
    expect(original[0].title).toBe('1');
    expect(store.assetCards()[1]).toBe(original[1]);
    expect(store.currentAssetMutationVersion()).toBe(1);
    expect(store.assetListReloadRevision()).toBe(0);
    store.replaceAssetCard({ ...car, type: 'Supplies' });
    expect(selected()).toBeNull();
    expect(store.findAsset('1', 'Supplies')).toBe(store.assetCards()[0]);
    store.replaceAssetCard({ ...car, id: '3' });
    expect(store.findAsset('3')).toBe(store.assetCards()[0]);
    expect(store.removeAssetCard('missing')).toBe(false);
    expect(store.removeAssetCard(' ')).toBe(false);
    expect(store.removeAssetCard(' 1 ')).toBe(true);
    expect(store.findAsset('2')).toBe(original[1]);
    expect(store.assetCards()[1]).toBe(original[1]);
    expect(store.assetListReloadRevision()).toBe(3);
  });

  it('joins an in-flight catalog load and waits for it before slicing the first page', async () => {
    const view = TestBed.runInInjectionContext(() => new AssetPopupComponent()) as any;
    const store = TestBed.inject(AssetStore);
    store.setActiveOwnerUserId('owner-1');
    const catalog = TestBed.inject(AssetsService);
    let resolve!: (value: any[]) => void;
    const fetch = vi.spyOn(catalog, 'queryOwnedAssetsByUser')
      .mockImplementationOnce(() => new Promise(done => resolve = done));
    const first = store.refreshOwnedAssets('owner-1', catalog, activeUserId);
    const refresh = view.refreshOwnedAssetsFromRepository('owner-1', { trackLoading: true });
    const page = view.loadOwnedAssetSmartListPage({ filters: { type: 'Transport', userId: 'owner-1' }, pageSize: 1 });
    expect(fetch).toHaveBeenCalledOnce();
    resolve([ownedAsset('van', 'Transport', []), ownedAsset('bus', 'Transport', [])]);
    expect(await first).toBe(true);
    await refresh;
    expect(await page).toMatchObject({ total: 2, items: [{ id: 'bus' }] });
    await view.refreshOwnedAssetsFromRepository(' ');
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('saves only changed reservation requests and retries a failed card without replaying successful writes', async () => {
    const component = TestBed.runInInjectionContext(() => new AssetPopupComponent()) as any;
    const store = TestBed.inject(AssetStore);
    const resources = TestBed.inject(SubEventResourcePopupStore);
    const stage = { id: 'hike', name: 'Trip' };
    activeUserProfile.set({ id: 'owner-1', name: 'Owner', initials: 'O', gender: 'man' } as UserDto);
    store.setActiveOwnerUserId('owner-1');
    store.setAssetCards([ownedAsset('1', 'Supplies', []), ownedAsset('2', 'Supplies', [])]);
    resources.popupContextRef.set({ ownerId: 'trip', parentTitle: 'Trip', subEvent: stage } as any);
    resources.assignedAssetIdsByKey['hike:Supplies'] = ['1', '2'];
    const report = vi.spyOn(TestBed.inject(ErrorHandler), 'handleError').mockImplementation(() => {});
    const save = vi.fn(async (_user: string, id: string) => ({ ...store.findAsset(id)!, title: 'Saved ' + id }));
    const batch = vi.fn(async (_owner: string, cards: any[]) => [
      { status: 'rejected', reason: new Error('offline') },
      { status: 'fulfilled', value: { ...cards[1], title: 'Saved 2' } }
    ]);
    Object.assign(TestBed.inject(AssetsService), { saveOwnedAssetRequests: save, saveOwnedAssetRequestBatch: batch });
    component.syncSubEventManualAssetRequests(stage, true);
    expect(store.findAsset('1')?.requests).toHaveLength(1);
    expect(batch).toHaveBeenCalledExactlyOnceWith('owner-1', [
      expect.objectContaining({ id: '1' }), expect.objectContaining({ id: '2' })
    ]);
    expect(save).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(store.findAsset('2')?.title).toBe('Saved 2'));
    expect(store.findAsset('1')?.requests).toEqual([]);
    expect(report).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ message: 'offline' }));
    component.syncSubEventManualAssetRequests(stage, true);
    expect(save).toHaveBeenCalledOnce();
    expect(save).toHaveBeenLastCalledWith('owner-1', '1', expect.arrayContaining([expect.objectContaining({ requestKind: 'manual' })]));
    await vi.waitFor(() => expect(store.findAsset('1')?.title).toBe('Saved 1'));
    resources.assignedAssetIdsByKey['hike:Supplies'] = [];
    batch.mockRejectedValueOnce(new Error('batch unavailable'));
    component.syncSubEventManualAssetRequests(stage, true);
    await vi.waitFor(() => expect(report).toHaveBeenCalledTimes(2));
    expect(store.findAsset('1')?.requests).toHaveLength(1);
    expect(store.findAsset('2')?.requests).toHaveLength(1);
  });

  it.each(['owner', 'row'])('ignores late responses after the %s changed', async reason => {
    const component = TestBed.runInInjectionContext(() => new AssetPopupComponent()) as any;
    const store = TestBed.inject(AssetStore);
    const resources = TestBed.inject(SubEventResourcePopupStore);
    const stage = { id: 'hike', name: 'Trip' };
    activeUserProfile.set({ id: 'owner-1', name: 'Owner', initials: 'O', gender: 'man' } as UserDto);
    store.setActiveOwnerUserId('owner-1');
    const card = ownedAsset('1', 'Supplies', []);
    store.setAssetCards([card]);
    resources.popupContextRef.set({ ownerId: 'trip', parentTitle: 'Trip', subEvent: stage } as any);
    resources.assignedAssetIdsByKey['hike:Supplies'] = ['1'];
    const save = vi.fn().mockResolvedValue({ ...card, title: 'Late' });
    Object.assign(TestBed.inject(AssetsService), { saveOwnedAssetRequests: save });
    component.syncSubEventManualAssetRequests(stage, true);
    if (reason === 'owner') {
      activeUserProfile.set({ id: 'owner-2' } as UserDto);
      TestBed.tick();
    } else {
      store.replaceAssetCard({ ...card, title: 'New' });
    }
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(save).toHaveBeenCalledOnce();
    if (reason === 'owner') {
      expect(store.isActiveOwnerUser('owner-2')).toBe(true);
      expect(store.findAsset('1')).toBeNull();
    } else {
      expect(store.findAsset('1')?.title).toBe('New');
    }
  });

  function basket() {
    const view = TestBed.runInInjectionContext(() => new AssetPopupComponent()) as any;
    const store = TestBed.inject(AssetStore);
    const resources = TestBed.inject(SubEventResourcePopupStore);
    store.setActiveOwnerUserId(activeUserId());
    const stage = { id: 'hike', name: 'Walk' };
    const popup = { origin: 'subEventResource', ownerId: 'trip', parentTitle: 'Trip', subEvent: stage, fallbackCardsByType: {} };
    resources.popupContextRef.set(popup as any);
    resources.assignContextRef.set({ subEventId: 'hike', type: 'Supplies' });
    resources.assignedAssetIdsByKey['hike:Supplies'] = ['water'];
    store.setAssetCards([ownedAsset('water', 'Supplies', []), ownedAsset('apple', 'Supplies', []), ownedAsset('car', 'Transport', [])]);
    resources.selectedAssignAssetIdsRef.set(['apple', 'water']);
    const save = vi.fn(async (state: any, _signal: AbortSignal) => state);
    Object.assign(TestBed.inject(ActivityResourcesService), { replaceSubEventResourceState: save });
    return { view, store, resources, save, popup };
  }

  it('reads the selected rows once for count, menu and confirmation and keeps assigned assets first', () => {
    const { view, store, resources } = basket();
    const scan = vi.spyOn(store, 'cardsByType');
    const order = vi.spyOn(store, 'orderedCardsByType');
    const resolve = vi.spyOn(resources, 'resolveAssignedAssetIds');
    resources.selectedAssignAssetIdsRef.set(['apple', 'water', 'car', 'apple', 'lost']);
    expect(view.assetAssignBasketCount()).toBe(2);
    expect(view.assetAssignBasketMenuItems().map((item: any) => item.label)).toEqual(['water', 'apple']);
    const actions = view.assetAssignBasketActionItems();
    expect(actions[0].counter).toBe(2);
    expect(actions[1].disabled()).toBe(false);
    expect(order).toHaveBeenCalledOnce();
    expect(scan).not.toHaveBeenCalled();
    view.toggleAssetAssignBasketCard('apple');
    expect(view.canConfirmBasketSelection()).toBe(false);
    view.toggleAssetAssignBasketCard('water');
    expect(view.assetAssignBasketActionItems()).toHaveLength(1);
    expect(view.canConfirmBasketSelection()).toBe(true);
    view.toggleAssetAssignBasketCard('apple');
    expect(view.canConfirmBasketSelection()).toBe(true);
    expect(resolve).toHaveBeenCalledTimes(1);
    view.closeAssignPopup();
    expect(view.assetAssignBasketCount()).toBe(0);
    expect(view.buildNextAssignResourceState()).toBeNull();
  });

  it('keeps page boundaries stable when removing a selected item before loading page two', async () => {
    const { view, store, resources } = basket();
    resources.selectedAssignAssetIdsRef.set(['water']);
    const order = vi.spyOn(store, 'orderedCardsByType');
    const page = (index: number) => view.loadOwnedAssetSmartListPage({
      page: index, pageSize: 1, filters: { userId: 'owner-1', type: 'Supplies' }
    });
    const first = await page(0);
    expect(first.items.map((row: any) => row.id)).toEqual(['water']);
    view.toggleAssetAssignBasketCard('water');
    expect(view.assetAssignBasketCount()).toBe(0);
    const second = await page(1);
    expect(second.items.map((row: any) => row.id)).toEqual(['apple']);
    expect(second.total).toBe(2);
    expect(order.mock.calls.filter(call => !call[2])).toHaveLength(1);
    expect(view.canConfirmBasketSelection()).toBe(true);
  });

  it('preserves chat route, policy and booking details across a basket save for another type', async () => {
    const { view, resources, popup, save } = basket();
    const policy = { id: 'seat', title: 'Seat policy' };
    const booking = { eventId: 'trip', subEventId: 'hike', acceptedPolicyIds: ['seat'] };
    const van = {
      ...ownedAsset('van', 'Transport', [
        { ...ownedAssetRequest('seat-1', 'accepted'), booking },
        { ...ownedAssetRequest('seat-2', 'pending'), booking: { ...booking, subEventId: 'other' } }
      ]),
      details: 'Passenger van', routes: ['A', 'B'], policiesEnabled: true, policies: [policy], topics: ['travel']
    };
    resources.popupContextRef.set({ ...popup, origin: 'chat', fallbackCardsByType: { Transport: [van] } } as any);
    resources.assignedAssetIdsByKey['hike:Transport'] = ['van'];
    view.confirmAssignPopup();
    await vi.waitFor(() => expect(resources.assignContextRef()).toBeNull());
    expect(save).toHaveBeenCalledOnce();
    expect(save.mock.calls[0][0].assetSettingsByType.Transport.van.routes).toEqual(['A', 'B']);
    const result = resources.popupContextRef()?.fallbackCardsByType.Transport?.[0];
    expect(result).toMatchObject({
      id: 'van', details: 'Passenger van', routes: ['A', 'B'], topics: ['travel'], policies: [policy],
      requests: [{ id: 'seat-1', booking }]
    });
    expect(resources.subEventResourceMetricsUpdate()?.subEvent).toMatchObject({ carsAccepted: 1, carsPending: 0 });
    van.routes.push('C');
    policy.title = 'Later';
    booking.acceptedPolicyIds.push('later');
    expect(result?.routes).toEqual(['A', 'B']);
    expect(result?.policies?.[0].title).toBe('Seat policy');
    expect(result?.requests[0].booking?.acceptedPolicyIds).toEqual(['seat']);
  });

  it('keeps contributions only for retained supplies without mutating the live settings before save', () => {
    const { view, resources, store } = basket();
    const cards = Array.from({ length: 301 }, (_, i) => ownedAsset(String(i), 'Supplies', []));
    store.setAssetCards(cards);
    resources.assignedAssetIdsByKey['hike:Supplies'] = cards.slice(0, 300).map(card => card.id);
    resources.selectedAssignAssetIdsRef.set(cards.slice(1).map(card => card.id));
    resources.setSupplyContributionEntries('hike', '0', [{ quantity: 1 }] as any);
    resources.setSupplyContributionEntries('hike', '1', [{ quantity: 2 }] as any);
    const resolve = vi.spyOn(resources, 'resolveAssignedAssetIds');
    const draft = view.buildNextAssignResourceState();
    expect(resolve).toHaveBeenCalledTimes(3);
    expect(draft.assetAssignmentIds.Supplies).toHaveLength(300);
    expect(Object.keys(draft.assetSettingsByType.Supplies)).toHaveLength(300);
    expect(draft.supplyContributionEntriesByAssetId['0']).toBeUndefined();
    expect(draft.supplyContributionEntriesByAssetId['300']).toBeUndefined();
    draft.supplyContributionEntriesByAssetId['1'][0].quantity = 5;
    expect(resources.supplyProvidedCount('hike', '1')).toBe(2);
    expect(resources.assignedAssetSettingsByKey['hike:Supplies']).toBeUndefined();
    expect(resources.assignedAssetIdsByKey['hike:Supplies'][0]).toBe('0');
  });

  it.each([null, { ownerId: 'else' }, { subEventId: 'else' }, { assetOwnerUserId: 'else' }])(
    'keeps the previous assignment on an invalid reply %j and allows a retry', async override => {
      const { view, resources, save } = basket();
      save.mockImplementationOnce(async state => override ? { ...state, ...override } : null);
      view.confirmBasketSelection();
      view.confirmAssignPopup();
      view.toggleAssetAssignBasketCard('apple');
      expect(resources.selectedAssignAssetIdsRef()).toEqual(['apple', 'water']);
      expect(save).toHaveBeenCalledOnce();
      await vi.waitFor(() => expect(view.basketSaveErrorMessage()).toBe('Unable to save asset selection.'));
      expect(resources.assignedAssetIdsByKey['hike:Supplies']).toEqual(['water']);
      expect(resources.subEventResourceMetricsUpdate()).toBeNull();
      expect(view.canConfirmBasketSelection()).toBe(true);
      view.confirmAssignPopup();
      await vi.waitFor(() => expect(resources.pendingAssignSaveRef()).toBeNull());
      expect(resources.assignContextRef()).toBeNull();
      expect(save).toHaveBeenCalledTimes(2);
      expect(save.mock.calls[1][1].aborted).toBe(false);
      expect(resources.assignedAssetIdsByKey['hike:Supplies']).toEqual(['apple', 'water']);
      expect(resources.subEventResourceMetricsUpdate()).toMatchObject({ ownerId: 'trip', subEventId: 'hike' });
    });

  it.each(['close', 'viewer', 'event', 'group', 'basket', 'stage'])('ignores a late reply after a change of %s', async reason => {
    const { view, resources, save, popup } = basket();
    view.confirmAssignPopup();
    if (reason === 'close') view.closeAssignPopup();
    if (reason === 'viewer') activeUserId.set('owner-2');
    if (reason === 'event') resources.popupContextRef.set({ ...popup, ownerId: 'else' } as any);
    if (reason === 'group') resources.popupContextRef.set({ ...popup, groupId: 'else' } as any);
    if (reason === 'basket') resources.assignContextRef.set({ subEventId: 'hike', type: 'Transport' });
    if (reason === 'stage') resources.popupContextRef.set({ ...popup, subEvent: { id: 'else' } } as any);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(save.mock.calls[0][1].aborted).toBe(reason === 'close');
    expect(resources.pendingAssignSaveRef()).toBeNull();
    expect(resources.subEventResourceMetricsUpdate()).toBeNull();
    expect(resources.assignedAssetIdsByKey['hike:Supplies']).toEqual(['water']);
  });

  it('reconciles 300 assigned supplies once and preserves requests from other stages', () => {
    const component = TestBed.runInInjectionContext(() => new AssetPopupComponent()) as any;
    const store = TestBed.inject(AssetStore);
    const resources = TestBed.inject(SubEventResourcePopupStore);
    const stage = { id: 'main-event:event-1', name: 'Trip' };
    const manual = { ...ownedAssetRequest('manual:main-event:event-1:0:old', 'accepted'), requestKind: 'manual' };
    const cards = Array.from({ length: 300 }, (_, id) => ownedAsset(String(id), 'Supplies', []));
    cards[0].requests = [ownedAssetRequest('other', 'pending'), manual, manual];
    store.setAssetCards([...cards, ownedAsset('0', 'Transport', [{ ...manual, id: 'manual:elsewhere:0' }])]);
    const other = store.findAsset('0', 'Transport');
    resources.popupContextRef.set({ ownerId: 'event-1', parentTitle: 'Trip', subEvent: stage } as any);
    resources.assignedAssetIdsByKey[stage.id + ':Supplies'] = cards.map(card => card.id);
    resources.setSupplyContributionEntries(stage.id, '0', [{ quantity: 2 }] as any);
    component.syncSubEventManualAssetRequests(stage);
    expect(store.assetListRevision()).toBe(0);
    activeUserProfile.set({ id: 'owner-1', name: 'Owner', initials: 'O', gender: 'man' } as UserDto);
    const resolve = vi.spyOn(resources, 'resolveAssignedAssetIds');
    component.syncSubEventManualAssetRequests(stage);
    expect(resolve).toHaveBeenCalledTimes(2);
    expect(store.assetListRevision()).toBe(1);
    expect(store.findAsset('0')?.requests).toMatchObject([
      { id: manual.id, requestedAtIso: manual.requestedAtIso, booking: { quantity: 2 } }, { id: 'other' }
    ]);
    const snapshot = store.assetCards();
    expect(snapshot[299].requests).toMatchObject([{ id: 'manual:main-event:event-1:299', booking: { quantity: 3 } }]);
    component.syncSubEventManualAssetRequests(stage);
    expect(store.assetCards()).toBe(snapshot);
    resources.assignedAssetIdsByKey[stage.id + ':Supplies'] = [];
    component.syncSubEventManualAssetRequests(stage);
    expect(store.findAsset('0')?.requests).toMatchObject([{ id: 'other' }]);
    expect(store.findAsset('299')?.requests).toEqual([]);
    expect(store.findAsset('0', 'Transport')).toBe(other);
    expect(store.assetListRevision()).toBe(2);
    expect(store.assetListReloadRevision()).toBe(0);
    resources.assignedAssetIdsByKey[stage.id + ':Supplies'] = ['0'];
    component.syncPopupSubEventMetrics(false, { resourceMetricsByType: { Transport: { accepted: 5 } } });
    expect(resources.subEventResourceMetricsUpdate()?.subEvent).toMatchObject({
      carsAccepted: 5, suppliesAccepted: 2, suppliesCapacityMax: 3, suppliesPending: 0
    });
  });

  it('patches one SmartList row by key and reorders only when a sort key or the layout changes', () => {
    const component = TestBed.runInInjectionContext(() => new AssetPopupComponent()) as any;
    const store = TestBed.inject(AssetStore);
    const cards = Array.from({ length: 300 }, (_, id) => ownedAsset(String(id), 'Transport', []));
    store.setAssetCards(cards);
    const patchVisibleItemByKey = vi.fn((_id, patch) => patch());
    const replaceVisibleItems = vi.fn();
    component.assetSmartList = { visibleItemCount: () => 18, patchVisibleItemByKey, replaceVisibleItems };
    const sort = vi.spyOn(store, 'orderedCardsByType');
    component.syncVisibleOwnedAssetListFromStore();
    expect(sort).not.toHaveBeenCalled();
    store.openAssetPopup('Transport');
    component.syncVisibleOwnedAssetListFromStore();
    component.onAssetSmartListStateChange({ items: cards.slice(0, 18), total: 300, initialLoading: false });
    expect(sort).toHaveBeenCalledOnce();
    store.replaceAssetCard({ ...cards[1], quantity: 42 }, { reloadList: false });
    component.syncVisibleOwnedAssetListFromStore();
    component.syncVisibleOwnedAssetListFromStore();
    component.onAssetSmartListStateChange({ items: cards.slice(0, 18), total: 300, initialLoading: false });
    expect(sort).toHaveBeenCalledOnce();
    expect(patchVisibleItemByKey).toHaveBeenCalledExactlyOnceWith('1', expect.any(Function));
    expect(patchVisibleItemByKey.mock.results[0].value.quantity).toBe(42);
    expect(replaceVisibleItems).not.toHaveBeenCalled();
    store.replaceAssetCard({ ...cards[1], title: '! first' });
    component.syncVisibleOwnedAssetListFromStore();
    expect(replaceVisibleItems.mock.calls[0][0]).toHaveLength(18);
    expect(replaceVisibleItems.mock.calls[0][0][0].title).toBe('! first');
    store.replaceAssetCard({ ...cards[0], quantity: 23 });
    store.replaceAssetCard({ ...cards[1], title: '! first', quantity: 24 });
    component.syncVisibleOwnedAssetListFromStore();
    expect(replaceVisibleItems.mock.calls[1][0].slice(0, 2)).toMatchObject([{ quantity: 24 }, { quantity: 23 }]);
    store.replaceAssetCard(ownedAsset('new', 'Transport', []));
    component.syncVisibleOwnedAssetListFromStore();
    expect(replaceVisibleItems.mock.calls[2][1]).toEqual({ total: 301 });
  });

  it('removes a resolved row from the pending filter and forwards the red counter exactly once', async () => {
    const component = TestBed.runInInjectionContext(() => new AssetPopupComponent()) as any;
    const store = TestBed.inject(AssetStore);
    const service = TestBed.inject(AssetsService);
    const request = ownedAssetRequest('borrow', 'pending');
    const card = ownedAsset('1', 'Transport', [request]);
    const other = ownedAsset('2', 'Transport', []);
    Object.assign(service, {
      loadOwnedAssetDetailById: vi.fn().mockResolvedValue(card),
      saveOwnedAsset: vi.fn(async (_user, saved) => saved)
    });
    store.openAssetPopup('Transport');
    store.setActiveOwnerUserId('owner-1');
    store.setAssetCards([card, other]);
    const spare = store.findAsset('2');
    component.assetPendingOnly.set(true);
    const replaceVisibleItems = vi.fn();
    component.assetSmartList = { visibleItemCount: () => 1, replaceVisibleItems };
    component.syncVisibleOwnedAssetListFromStore();
    component.onAssetSmartListStateChange({ items: [card], total: 1, initialLoading: false });
    const availability = TestBed.createComponent(AssetAvailabilityPopupComponent).componentInstance;
    await availability['executeRowAction']({
      id: request.id, assetId: card.id, ownerUserId: 'owner-1', requestKind: 'borrow',
      status: 'pending', title: request.name, gender: request.gender, dateIso: '2026-09-07',
      quantity: 1, occupied: 0, capacity: 1, remaining: 1, pendingCount: 1, pendingQuantity: 1
    }, 'accept');
    component.syncVisibleOwnedAssetListFromStore();
    expect(replaceVisibleItems).toHaveBeenCalledExactlyOnceWith([], { total: 0 });
    expect(store.findAsset('2')).toBe(spare);
    expect(store.findAsset('1')?.requests[0].status).toBe('accepted');
    expect(emitActivityResourceMemberDeltaSync).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      assetId: '1', ownerId: 'event-1', subEventId: 'subevent-1', pendingMemberDelta: -1
    }));
    expect(patchUserCounterDeltas).toHaveBeenCalledOnce();
  });

  it('saves edited and new assets without replacing existing siblings or losing requests', async () => {
    const editor = TestBed.runInInjectionContext(() => new AssetEditorPopupComponent()) as any;
    const store = TestBed.inject(AssetStore);
    const save = vi.fn(async (_user, saved) => saved);
    Object.assign(TestBed.inject(AssetsService), { saveOwnedAsset: save });
    const first = ownedAsset('1', 'Transport', [ownedAssetRequest('borrow', 'pending')]);
    store.setAssetCards([first, ownedAsset('2', 'Transport', [])]);
    store.setActiveOwnerUserId('owner-1');
    const spare = store.findAsset('2');
    const form = { ...store.assetFormRef(), title: 'Edited', quantity: 2 };
    store.openAssetEditorEdit({ cardId: '1', form, visibility: 'Public', loading: false });
    await editor.saveAssetCard();
    expect(store.findAsset('1')).toMatchObject({ title: 'Edited', requests: [{ id: 'borrow' }] });
    expect(store.showAssetForm()).toBe(false);
    store.openAssetEditorCreate({ ...form, title: 'New' }, '3');
    await editor.saveAssetCard();
    expect(store.assetCards()[0]).toMatchObject({ id: '3', title: 'New', requests: [] });
    expect(store.findAsset('2')).toBe(spare);
    expect(save).toHaveBeenCalledTimes(2);
    expect(store.currentAssetMutationVersion()).toBe(2);
  });

  it('opens tickets independently with date order and scanning only', () => {
    const component = TestBed.runInInjectionContext(() => new AssetPopupComponent());
    TestBed.inject(AssetStore).openAssetPopup(AppConstants.ASSET_FILTER_TICKET);
    const popup = (component as any).assetPopupModel();
    expect(popup.title).toBe('ticket');
    expect(popup.subtitle).toBe('asset.ticket.events.many:0');
    expect(popup.headerControls).toMatchObject([
      { id: 'ticket-order', trigger: { palette: 'blue' } },
      { id: 'ticket-scan', palette: 'red', compactOnMobile: true }
    ]);
    expect(popup.toolbarControls).toEqual([]);
  });

  it('does not reset a scanner result when the local ticket cache changes', () => {
    const assetStore = TestBed.inject(AssetStore);
    const popupStore = TestBed.inject(AssetPopupStore);
    assetStore.activeOwnerUserIdRef.set(activeUserId());
    TestBed.runInInjectionContext(() => new AssetPopupComponent());
    TestBed.tick();

    assetStore.openAssetPopup(AppConstants.ASSET_FILTER_TICKET);
    TestBed.tick();
    expect(peekTicketCountByUser).toHaveBeenCalledOnce();

    popupStore.openTicketScanner();
    popupStore.applyTicketScannerValid(scanPayload());
    dbRevision.update(value => value + 1);
    TestBed.tick();

    expect(peekTicketCountByUser).toHaveBeenCalledOnce();
    expect(popupStore.ticketScanMode()).toBe('ticketScanner');
    expect(popupStore.ticketScannerState()).toBe('valid');
    expect(popupStore.ticketScannerResult()?.holderUserId).toBe('holder-1');
  });

  it('uses the shared activity signal for the completed 30-second Ticket poll result', () => {
    activeUserProfile.set({ id: 'owner-1', activities: { tickets: 1 } } as UserDto);
    const popupStore = TestBed.inject(AssetPopupStore);
    const component = TestBed.runInInjectionContext(() => new AssetPopupComponent());

    expect((component as any).ticketSmartListConfig.pollIntervalMs).toBe(30_000);

    (component as any).onTicketSmartListStateChange({
      items: [],
      total: 2,
      initialLoading: false,
      loading: false,
      query: {
        filters: {
          userId: 'owner-1',
          order: 'upcoming'
        }
      }
    });

    expect(popupStore.ticketTotalCountRef()).toBe(2);
    expect(signalUserTicketBucketCount).toHaveBeenCalledWith(
      'owner-1',
      2,
      activeUserProfile()!.activities
    );
  });

  it('uses the existing SmartList delta contract for Ticket polling without changing SmartList core paging', async () => {
    const row = ticketRow();
    syncTickets.mockResolvedValue({
      upserts: [row],
      removedIds: ['events:removed-event'],
      total: 1
    });
    const component = TestBed.runInInjectionContext(() => new AssetPopupComponent());
    const config = (component as any).ticketSmartListConfig;

    const result = await firstValueFrom(config.pollDelta.load({
      page: 0,
      pageSize: 6,
      filters: { userId: 'owner-1', order: 'upcoming' }
    }, {
      knownItems: [
        { id: 'events:removed-event', revision: 'old-revision' },
        { id: 'events:event-1', revision: 'same-revision' }
      ],
      loadedTail: {
        id: 'events:event-1',
        position: '2030-04-18T19:00:00.000Z'
      }
    }));

    expect(syncTickets).toHaveBeenCalledWith({
      userId: 'owner-1',
      order: 'upcoming',
      limit: 6,
      knownItems: [
        { id: 'events:removed-event', revision: 'old-revision' },
        { id: 'events:event-1', revision: 'same-revision' }
      ],
      loadedTail: {
        id: 'events:event-1',
        dateIso: '2030-04-18T19:00:00.000Z'
      }
    }, undefined);
    expect(result).toEqual({
      upserts: [row],
      removedIds: ['events:removed-event'],
      total: 1
    });
    expect(config.cacheable.identity(row, 0, {})).toBe('events:event-1');
  });

  it('shows the compact Pending toggle in the header and filters assets with pending requests', async () => {
    activeUserProfile.set({
      id: 'owner-1',
      activities: {
        asset: {
          all: 6, cars: 1, accommodation: 2, supplies: 3, tickets: 4,
          carsPending: 2,
          accommodationPending: 2,
          suppliesPending: 2
        }
      }
    } as UserDto);
    const assetStore = TestBed.inject(AssetStore);
    const component = TestBed.runInInjectionContext(() => new AssetPopupComponent());
    TestBed.tick();
    await Promise.resolve();
    const types = [
      AppConstants.ASSET_TYPE_TRANSPORT,
      AppConstants.ASSET_TYPE_ACCOMMODATION,
      AppConstants.ASSET_TYPE_SUPPLIES
    ];
    assetStore.applyAssetCards(types.flatMap((type, index) => [
      ownedAsset(`pending-${index}`, type, [
        ownedAssetRequest(`request-${index}-1`, 'pending'),
        ownedAssetRequest(`request-${index}-2`, 'pending')
      ]),
      ownedAsset(`clear-${index}`, type, [ownedAssetRequest(`accepted-${index}`, 'accepted')])
    ]), { reloadList: false });
    assetStore.openAssetPopup(AppConstants.ASSET_TYPE_TRANSPORT);

    const controls = (component as any).assetPopupToolbarControls();

    expect(controls.map((control: { id: string }) => control.id)).toEqual([
      'primary', 'asset-filter', 'asset-add'
    ]);
    expect(controls[0].trigger).toMatchObject({ label: 'assets', palette: 'teal', counter: { value: 6 } });
    expect(controls[0].items.at(-2)).toMatchObject({ label: 'events', palette: 'orange' });
    expect(controls[0].items.at(-1)).toMatchObject({ label: 'assets', palette: 'teal', counter: { value: 6 } });
    expect(controls[1].items).toMatchObject([
      { label: 'transport', counter: 1, palette: 'blue' },
      { label: 'accommodation', counter: 2, palette: 'green' },
      { label: 'supplies', counter: 3, counterTone: 'alert', icon: 'shopping_basket', palette: 'purple' }
    ]);
    const [pending] = (component as any).assetPopupHeaderControls();
    expect(pending).toMatchObject({ id: 'asset-pending-only', kind: 'menu', menuKind: 'inline', items: [
      { kind: 'toggle', layout: 'default', label: 'pending.only', palette: 'rose', counter: 2, checked: false, showToggleIndicator: true }
    ] });
    for (const type of types) {
      expect((component as any).assetPendingRequestCount(type)).toBe(2);
    }

    (component as any).toggleAssetPendingOnly(new Event('click'));
    const page = await (component as any).loadOwnedAssetSmartListPage({
      page: 0,
      pageSize: 18,
      filters: {
        userId: 'owner-1',
        type: AppConstants.ASSET_TYPE_TRANSPORT,
        pendingOnly: true
      }
    });

    expect(page.total).toBe(1);
    expect(page.items.map((card: { id: string }) => card.id)).toEqual(['pending-0']);
  });

  it('publishes the saved main-event assignment metrics before closing the basket', () => {
    const user = {
      id: 'owner-1',
      name: 'Owner One',
      initials: 'OO',
      gender: 'man'
    } as UserDto;
    activeUserProfile.set(user);

    const assetStore = TestBed.inject(AssetStore);
    const resourceStore = TestBed.inject(SubEventResourcePopupStore);
    assetStore.setActiveOwnerUserId(user.id);
    assetStore.applyAssetCards([{
      id: 'transport-1',
      type: AppConstants.ASSET_TYPE_TRANSPORT,
      title: 'Main Event Transport',
      subtitle: '',
      city: 'Austin',
      capacityTotal: 4,
      quantity: 1,
      description: '',
      imageUrl: '',
      ownerUserId: user.id,
      requests: []
    }], { reloadList: false });
    resourceStore.popupContextRef.set({
      origin: 'subEventResource',
      ownerId: 'event-1',
      assetOwnerUserId: user.id,
      parentTitle: 'Main Event',
      subEvent: {
        id: 'main-event:event-1',
        name: 'Main Event',
        runtimeKind: 'MAIN_EVENT',
        carsAccepted: 0,
        carsPending: 0,
        carsCapacityMin: 0,
        carsCapacityMax: 0
      },
      fallbackCardsByType: {}
    } as any);

    const component = TestBed.runInInjectionContext(() => new AssetPopupComponent());
    const savedState = {
      ownerId: 'event-1',
      subEventId: 'main-event:event-1',
      assetOwnerUserId: user.id,
      assetAssignmentIds: { Transport: ['transport-1'] },
      assetSettingsByType: {
        Transport: {
          'transport-1': {
            capacityMin: 0,
            capacityMax: 4,
            quantity: 1,
            addedByUserId: user.id,
            routeEnabled: false,
            routes: []
          }
        }
      },
      supplyContributionEntriesByAssetId: {},
      fallbackAssetCardsByType: {},
      resourceMetricsByType: {
        Transport: {
          accepted: 1,
          pending: 1,
          capacityMin: 0,
          capacityMax: 4
        }
      }
    };
    resourceStore.applyPersistedPopupState(savedState, 'assignment');
    (component as any).syncPopupSubEventMetrics(false, savedState);

    expect(resourceStore.subEventResourceMetricsUpdate()).toMatchObject({
      ownerId: 'event-1',
      subEventId: 'main-event:event-1',
      subEvent: {
        runtimeKind: 'MAIN_EVENT',
        carsAccepted: 1,
        carsPending: 1,
        carsCapacityMin: 0,
        carsCapacityMax: 4
      }
    });
  });
});

function ticketRow(): AssetContracts.AssetTicketDTO {
  return {
    id: 'event-1',
    revision: 'new-revision',
    scanCode: 'TKT-code',
    holderUserId: 'owner-1',
    usedAtIso: null,
    type: 'events',
    status: 'A',
    title: 'Evening event',
    subtitle: 'Main hall',
    detail: 'Tonight',
    dateIso: '2030-04-18T19:00:00.000Z'
  };
}

function scanPayload(): AssetContracts.TicketScanPayloadDTO {
  return {
    code: 'TKT-code',
    holderUserId: 'holder-1',
    holderName: 'Ticket Holder',
    holderAge: 30,
    holderCity: 'Budapest',
    holderRole: 'Member',
    eventId: 'event-1',
    eventTitle: 'Evening event',
    eventSubtitle: 'Main hall',
    eventTimeframe: 'Tonight',
    eventDateLabel: 'Tonight',
    issuedAtIso: '2030-04-18T19:00:00.000Z',
    usedAtIso: '2030-04-18T18:45:00.000Z'
  };
}

function ownedAssetRequest(id: string, status: 'pending' | 'accepted'): any {
  return {
    id,
    userId: 'borrower-1',
    name: 'Borrower One',
    initials: 'BO',
    gender: 'man',
    status,
    note: '',
    requestKind: 'borrow',
    requestedAtIso: '2030-04-18T18:00:00.000Z',
    booking: {
      eventId: 'event-1',
      subEventId: 'subevent-1',
      quantity: 1,
      acceptedPolicyIds: []
    },
    menuActions: []
  };
}

function ownedAsset(id: string, type: AppConstants.AssetType, requests: any[]): any {
  return {
    id,
    type,
    title: id,
    subtitle: '',
    city: 'Austin',
    capacityTotal: 3,
    quantity: 3,
    description: '',
    imageUrl: '',
    ownerUserId: 'owner-1',
    requests
  };
}
