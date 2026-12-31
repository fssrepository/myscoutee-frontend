import { signal, type Type } from '@angular/core';
import { ComponentFixtureAutoDetect, TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import { UI_LIST_DEFAULTS } from '@fssrepository/myscoutee-components';
import { POPUP_ADAPTERS } from '../../../shared/ui/context/popup-adapter-loaders';
import { SubEventResourcePopupStore } from '../../../shared/ui/context/stores/event/sub-event-resource-popup.store';
import { EventResourceAssetViewComponent } from './asset-view/event-resource-asset-view.component';
import { EventResourceListComponent } from './resource-list/event-resource-list.component';
import { EventResourceAssignedAssetJoinDialogComponent } from './assigned-asset-join-dialog/event-resource-assigned-asset-join-dialog.component';
import { EventResourceAssetExploreBorrowDialogComponent } from './asset-explore-borrow-dialog/event-resource-asset-explore-borrow-dialog.component';

function component<T>(type: Type<T>) {
  const revision = signal(0);
  const i18n = { revision, translate: (key: string) => key,
    translateParams: (key: string, params: { count: number }) => key + ':' + params.count };
  TestBed.configureTestingModule({ providers: [
    { provide: ComponentFixtureAutoDetect, useValue: false },
    { provide: I18nService, useValue: i18n },
    { provide: POPUP_ADAPTERS, useValue: {} },
    SubEventResourcePopupStore
  ] });
  TestBed.overrideComponent(type, { set: { imports: [], template: '' } });
  const fixture = TestBed.createComponent(type);
  const store = TestBed.inject(SubEventResourcePopupStore);
  const set = (key: string, value: unknown) => {
    fixture.componentRef.setInput(key, value);
    fixture.detectChanges();
  };
  return { view: fixture.componentInstance as any, store, set, revision };
}

afterEach(() => {
  TestBed.resetTestingModule();
  vi.restoreAllMocks();
});

const terms = { id: 'terms', title: 'Conditions', description: '  ', required: true };
const extra = { id: 'extra', title: 'Optional', description: '', required: false };
const dialog = {
  title: 'Van', subtitle: 'Trip', currency: 'EUR', totalAmount: 10, shareAmount: 5, busy: false,
  policies: [terms, extra], acceptedPolicyIds: [], submitLabel: 'Send', busyLabel: 'Sending', availableQuantity: 1,
  lineItems: [{ amount: 10, currency: 'EUR' }, { amount: 0, currency: 'EUR' }]
};

describe('resource outlet rendering', () => {
  it.each(([
    EventResourceAssetExploreBorrowDialogComponent,
    EventResourceAssignedAssetJoinDialogComponent,
    EventResourceAssetViewComponent
  ] as Type<unknown>[]).map(type => ({ type, name: type.name })))(
    'renders the outlet only while it has data for $name', ({ type }) => {
      const fixture = TestBed.createComponent(type);
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('app-popup')).toBeNull();
      const isView = type === EventResourceAssetViewComponent;
      const key = isView ? 'view' : 'dialog';
      fixture.componentRef.setInput(key, isView
        ? { card: { type: 'Transport', routes: ['Paris', 'Dijon'], title: 'Van' }, mode: 'view' }
        : { ...dialog, paymentStep: true, lineItems: [], policies: [], error: 'Asset unavailable' });
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('app-popup')).not.toBeNull();
      expect(fixture.nativeElement.textContent).toContain(isView ? 'Paris · Dijon' : 'Asset unavailable');
      fixture.componentRef.setInput(key, null);
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('app-popup')).toBeNull();
    }
  );

  it('hides quick actions in a read-only list and keeps the filter visible', async () => {
    TestBed.overrideProvider(UI_LIST_DEFAULTS, { useValue: { loadingWindowMs: 0 } });
    const fixture = TestBed.createComponent(EventResourceListComponent);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.subevent-assets-quick-actions')).not.toBeNull();
    const bus = { card: { id: 'bus' }, infoCard: { id: 'bus', title: 'Bus to Dijon' } };
    const current = signal(bus);
    const rowView = vi.fn(() => current);
    const model = { canAssign: false, items: [bus.card], rowView, filter: 'Transport', filterCounts: {} };
    fixture.componentRef.setInput('model', model);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.subevent-assets-quick-actions')).toBeNull();
    expect(fixture.nativeElement.querySelector('.subevent-resource-filter-menu')).not.toBeNull();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('app-info-card')).not.toBeNull();
    });
    const first = fixture.nativeElement.querySelector('app-info-card');
    expect(first.textContent).toContain('Bus to Dijon');
    current.set({ ...bus, infoCard: { ...bus.infoCard, title: 'Updated bus' } });
    fixture.componentRef.setInput('model', { ...model, filterCounts: { Transport: 1 } });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-info-card')).toBe(first);
    expect(first.textContent).toContain('Updated bus');
    expect(rowView).toHaveBeenCalledOnce();
  });
});

describe('resource dialog actions', () => {
  it('requires the mandatory policies and displays the total separately from the share', () => {
    const { view, set, store } = component(EventResourceAssignedAssetJoinDialogComponent);
    expect(view.display()).toBeNull();
    set('dialog', dialog);
    expect(view.zIndex()).toBe(2700);
    expect(view.display().actions[1]).toMatchObject({ label: 'Send', disabled: true, progress: null });
    expect(view.display().lines[0].amountLabel).toBe(view.display().total);
    expect(view.display().lines[1].amountLabel).toBe('');
    expect(view.display().amount).toContain('EUR 5');
    view.togglePolicy('terms');
    expect(store.eventResourcePopupOutletActionRequest()).toMatchObject({ kind: 'assignedAssetJoinPolicyToggle', policyId: 'terms' });
    set('dialog', { ...dialog, acceptedPolicyIds: [' terms '], error: 'network' });
    expect(view.display().actions[1]).toMatchObject({ palette: 'danger', disabled: false, progress: { state: 'error' } });
    view.onJoinActionMenuSelect({ id: 'join-confirm', sourceEvent: new Event('click') });
    expect(store.eventResourcePopupOutletActionRequest()?.kind).toBe('assignedAssetJoinConfirm');
    set('dialog', { ...dialog, busy: true });
    expect(view.display().popup.closeOnBackdrop).toBe(false);
    expect(view.display().actions[1]).toMatchObject({ label: 'Sending', disabled: true, progress: { state: 'loading' } });
    set('dialog', dialog);
    view.onJoinActionMenuSelect({ id: 'join-cancel', sourceEvent: new Event('click') });
    expect(store.eventResourcePopupOutletActionRequest()?.kind).toBe('assignedAssetJoinClose');
    view.display().popup.onClose();
    expect(store.eventResourcePopupOutletActionRequest()?.requestId).toBe(4);
  });

  it('switches borrowing actions from cancel to back and reports availability without negative values', () => {
    const { view, set, store, revision } = component(EventResourceAssetExploreBorrowDialogComponent);
    expect(view.display()).toBeNull();
    set('dialog', dialog);
    set('parentZIndex', 3000);
    expect(view.zIndex()).toBe(3100);
    expect(view.borrowDateRangeInputModel().range.start.label).toBe('asset.borrow.start');
    expect(view.display()).toMatchObject({ available: 'asset.borrow.available.one:1',
      lines: [{ amountLabel: view.display().amount }, { amountLabel: '' }],
      actions: [{ id: 'borrow-cancel' }, { label: 'Send', disabled: true, progress: null }] });
    const first = view.display();
    revision.update(n => n + 1);
    expect(view.display()).not.toBe(first);
    view.onBorrowActionMenuSelect({ id: 'borrow-cancel', sourceEvent: new Event('click') });
    expect(store.eventResourceAssetExploreOutletActionRequest()?.kind).toBe('borrowDialogClose');
    set('canSubmit', true);
    set('dialog', { ...dialog, paymentStep: true, availableQuantity: -2, error: 'timeout' });
    expect(view.display()).toMatchObject({ available: 'asset.borrow.available.many:0',
      actions: [{ id: 'borrow-back', label: 'back' }, { palette: 'danger', disabled: false, progress: { state: 'error' } }] });
    view.onBorrowActionMenuSelect({ id: 'borrow-back', sourceEvent: new Event('click') });
    expect(store.eventResourceAssetExploreOutletActionRequest()?.kind).toBe('borrowDialogBack');
    view.onBorrowActionMenuSelect({ id: 'borrow-confirm', sourceEvent: new Event('click') });
    expect(store.eventResourceAssetExploreOutletActionRequest()?.kind).toBe('borrowConfirm');
    set('dialog', { ...dialog, busy: true, availableQuantity: 0 });
    expect(view.display().actions[1]).toMatchObject({ label: 'Sending', disabled: true, progress: { state: 'loading' } });
    view.display().popup.onClose();
    expect(store.eventResourceAssetExploreOutletActionRequest()?.kind).toBe('borrowDialogClose');
  });

  it('converts only ranges and keeps quantity input distinct from blur', () => {
    const { view, store } = component(EventResourceAssetExploreBorrowDialogComponent);
    const action = store.eventResourceAssetExploreOutletActionRequest;
    for (const invalid of [null, '2026', {}, { startAt: '2026' }]) view.changeDateInputRange(invalid);
    expect(action()).toBeNull();
    view.changeDateInputRange({ startAt: '2030-01-02T12:15:00', endAt: '' });
    expect(action()).toMatchObject({ kind: 'borrowDateRangeChange', start: new Date(2030, 0, 2, 12, 15), end: null });
    view.changeQuantity('02');
    expect(action()).toMatchObject({ kind: 'borrowQuantityChange', value: '02' });
    view.blurQuantity(2);
    expect(action()).toMatchObject({ kind: 'borrowQuantityBlur', value: 2 });
    view.togglePolicy('cover');
    expect(action()).toMatchObject({ kind: 'borrowPolicyToggle', policyId: 'cover' });
  });
});

describe('resource details', () => {
  const card = { type: 'Transport', title: 'Van', pending: 2, routes: [' Paris ', '', 'Dijon'] };

  it('routes member actions only from the event view and clears policy details when the input changes', () => {
    const { view, set, store } = component(EventResourceAssetViewComponent);
    expect(view.display()).toBeNull();
    set('view', { card, mode: 'view', source: null });
    expect(view.display().popup.headerActions).toEqual([]);
    store.resourceAssetViewIdRef.set('car');
    const { popup } = view.display();
    expect(popup.headerActions[0].label).toBe('Members 2');
    expect(view.zIndex()).toBe(2700);
    popup.onAction({ action: { id: 'unknown' } });
    expect(store.eventResourcePopupOutletActionRequest()).toBeNull();
    const sourceEvent = new Event('click');
    popup.onAction({ action: { id: 'members' }, sourceEvent });
    expect(store.eventResourcePopupOutletActionRequest()?.kind).toBe('assetViewMembers');
    view.openPoliciesPopup(sourceEvent);
    set('parentZIndex', 3000);
    expect(view.showPoliciesPopup).toBe(true);
    view.closePoliciesPopup(sourceEvent);
    expect(view.showPoliciesPopup).toBe(false);
    view.openPoliciesPopup(sourceEvent);
    set('view', { card: { ...card, pending: 0, type: 'Members' }, mode: 'edit' });
    expect(view.showPoliciesPopup).toBe(false);
    expect(view.display()).toMatchObject({ resourceTypeIcon: 'groups', hasRoute: false, quantity: 1, totalCapacity: 1,
      popup: { title: 'edit.asset', headerActions: [{ label: 'members' }] } });
    view.display().popup.onClose(sourceEvent);
    expect(store.eventResourcePopupOutletActionRequest()?.kind).toBe('assetViewClose');
  });

  it('shows route endpoints, policy previews and dynamic pricing rules', () => {
    const { view, set } = component(EventResourceAssetViewComponent);
    const source = { capacityTotal: 4, quantity: 2, policiesEnabled: true, sourceLink: ' link ', imageUrl: ' van ',
      policies: [terms, extra, { ...extra, id: 'other', description: '  No pets  ' }],
      pricing: { enabled: true, mode: 'time-based', chargeType: 'per_attendee', currency: 'EUR', basePrice: 12,
        demandRulesEnabled: true, timeRulesEnabled: true } };
    set('view', { card, source });
    expect(view.display()).toMatchObject({ required: 1, optional: 2, sourceLink: 'link', imageUrl: 'van',
      routeSummaryTitle: '2 stops', routeSummaryMeta: 'Paris · Dijon', pricingChargeLabel: 'per attendee',
      pricingModeLabel: 'Time Based', pricingWhyLabel: expect.stringContaining('demand rules and time rules'),
      policies: [{ preview: expect.stringContaining('must approve') }, { preview: expect.stringContaining('can review') },
        { preview: 'No pets' }] });
    set('view', { card: { ...card, routes: ['Paris'] }, source: { policiesEnabled: true,
      pricing: { enabled: true, mode: 'fixed', chargeType: 'per_booking' } } });
    expect(view.display()).toMatchObject({ routeSummaryTitle: '1 stop', routeSummaryMeta: 'Paris',
      pricingChargeLabel: 'per booking', pricingWhyLabel: expect.stringContaining('Fixed') });
    set('view', { card, source: { quantity: 0, pricing: { enabled: true, chargeType: 'per_slot' } } });
    expect(view.display()).toMatchObject({ quantity: 1, pricingChargeLabel: 'per slot', pricingModeLabel: 'Fixed',
      pricingWhyLabel: expect.stringContaining('base price') });
  });
});

describe('resource list', () => {
  const item = { card: { id: 'car', pending: 2, accepted: 1, capacityTotal: 4, routes: ['A', 'B'] },
    infoCard: { id: 'info', title: 'Van', detailRows: ['4 seats'], menuActions: ['editAsset'] } };
  const model = { filter: 'Transport', filterCounts: { Transport: 2, Accommodation: 0 }, metricIdentity: 'trip',
    items: [item.card, { id: 'bus' }], rowView: (card: { id: string }) => signal({ card, infoCard: item.infoCard }) };

  it('keeps a stable page without traversing the resources on repeated checks', () => {
    const { view, set } = component(EventResourceListComponent);
    const items = Array.from({ length: 300 }, (_, id) => ({ ...item.card, id: String(id) }));
    const rowView = vi.fn(model.rowView);
    const scan = vi.spyOn(items, 'map');
    set('model', { ...model, items, rowView });
    expect(rowView).not.toHaveBeenCalled();
    const page = view.loadResourceSmartListPage({ page: 2, pageSize: 18 });
    expect(page.items[0].view().card.id).toBe('36');
    expect(rowView).toHaveBeenCalledTimes(18);
    const first = view.resourceSmartListQuery;
    set('model', { ...model, items, canAssign: false });
    expect(view.resourceSmartListQuery).toBe(first);
    expect(scan).not.toHaveBeenCalled();
    set('model', { ...model, items, metricIdentity: 'new' });
    expect(view.resourceSmartListQuery.filters.contextKey).toBe('new:Transport');
  });

  it('updates the query only on relevant changes and pages using stable resource ids', () => {
    const { view, set } = component(EventResourceListComponent);
    const config = view.resourceSmartListConfig;
    expect(config.emptyDescription()).toContain('Assign');
    expect(config.showGroupMarker()).toBe(false);
    expect(view.loadResourceSmartListPage({})).toEqual({ items: [], total: 0 });
    expect(config.trackBy(0, item.card)).toBe('car');
    expect(view.resourceFilterMenuTrigger().counter).toBeNull();
    set('model', model);
    const first = view.resourceSmartListQuery;
    expect(first.filters.contextKey).toBe('trip:Transport');
    set('model', { ...model });
    expect(view.resourceSmartListQuery).toBe(first);
    const loaded = vi.fn();
    view.resourceSmartListLoadPage({ page: 1, pageSize: 1 }).subscribe(loaded);
    expect(loaded.mock.calls[0][0]).toMatchObject({ items: [{ id: 'bus' }], total: 2 });
    expect(loaded.mock.calls[0][0].items[0].view().card).toBe(model.items[1]);
    expect(view.loadResourceSmartListPage({}).items[0].view()).toEqual(item);
    set('model', { ...model, items: [{ ...item.card, accepted: 2 }, model.items[1]] });
    expect(view.resourceSmartListQuery.filters.revision).toBe(first.filters.revision + 1);
    set('model', { ...model, canAssign: false });
    expect(config.emptyDescription()).toContain('organizer');
    expect(view.quickActionsMenuItems()).toMatchObject([{ id: 'quick-explore' }]);
  });

  it('emits the selected filter, quick action, badge and map requests', () => {
    const { view, set } = component(EventResourceListComponent);
    set('model', model);
    const filter = vi.spyOn(view.filterSelected, 'emit');
    const assign = vi.spyOn(view.assignRequested, 'emit');
    const explore = vi.spyOn(view.exploreRequested, 'emit');
    const map = vi.spyOn(view.mapRequested, 'emit');
    const details = vi.spyOn(view.badgeDetailsRequested, 'emit');
    expect(view.resourceFilterMenuTrigger()).toMatchObject({ palette: 'sky', counter: { value: 2 } });
    const filters = view.resourceFilterMenuItems();
    expect(filters).toMatchObject([
      { palette: 'sky', active: true, counter: { value: 2 } },
      { palette: 'green', active: false, counter: null }, { palette: 'brown', active: false, counter: null }
    ]);
    const sourceEvent = new Event('click');
    for (const action of [{}, { context: { menu: 'other' } }, filters[1], ...view.quickActionsMenuItems()]) {
      view.onEventResourceMenuSelect({ ...action, sourceEvent });
    }
    expect(filter).toHaveBeenCalledExactlyOnceWith('Accommodation');
    expect(assign).toHaveBeenCalledExactlyOnceWith(sourceEvent);
    expect(explore).toHaveBeenCalledExactlyOnceWith(sourceEvent);
    view.openResourceCardMap(item);
    view.openResourceCardBadgeDetails(item);
    expect(map).toHaveBeenCalledWith(item.card);
    expect(details).toHaveBeenCalledWith(item.card);
  });

  it('preserves the source card when dispatching configured menu actions', () => {
    const { view } = component(EventResourceListComponent);
    const emit = vi.spyOn(view.cardActionRequested, 'emit');
    expect(view.infoCardMenuItems(item.card, {})).toEqual([]);
    const actions = ['editAsset', 'shareAsset', 'cancelBooking', 'leaveEvent', 'delete', 'askAssetOwner', 'unknown'];
    const menu = view.infoCardMenuItems(item.card, { card: item.infoCard, actions });
    expect(menu.map((entry: { palette: string }) => entry.palette))
      .toEqual(['green', 'teal', 'violet', 'warning', 'danger', 'neutral']);
    view.onEventResourceMenuSelect(menu[0]);
    expect(emit).toHaveBeenCalledWith({ card: item.card,
      event: expect.objectContaining({ actionId: 'editAsset', id: 'info', card: item.infoCard }) });
    const event = { actionId: 'shareAsset' };
    view.onResourceCardMenuAction(item, event);
    expect(emit).toHaveBeenLastCalledWith({ card: item.card, event });
  });
});
