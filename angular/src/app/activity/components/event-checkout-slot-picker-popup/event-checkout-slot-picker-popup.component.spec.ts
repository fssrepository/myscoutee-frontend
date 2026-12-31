import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { UI_TRANSLATIONS } from '@fssrepository/myscoutee-components';
import { EventsService, type EventCheckoutBasket, type EventCheckoutBasketItem, type EventCheckoutSlot } from '../../../shared/core';
import { EventCheckoutDraftStore, EventCheckoutSlotPickerStore } from '../../../shared/ui';
import { POPUP_ADAPTERS } from '../../../shared/ui/context/popup-adapter-loaders';
import { EventCheckoutSlotPickerPopupComponent } from './event-checkout-slot-picker-popup.component';

const day = { dateKey: '2028-02-29', slotCount: 2, availableSlots: 1, lowestAmount: 12, currency: 'EUR' };
const slot: EventCheckoutSlot = {
  id: 'morning', parentEventId: 'trip', title: 'Morning', startAtIso: '2028-02-29T10:00:00Z',
  endAtIso: '2028-02-29T12:00:00Z', capacityTotal: 2, acceptedMembers: 1, pendingMembers: 0,
  availableSlots: 1, amount: 12, currency: 'EUR', pricingSummaryRows: []
};
const later = { ...slot, id: 'afternoon', startAtIso: '2028-02-29T14:00:00Z', endAtIso: '2028-02-29T15:00:00Z' };
const record = { id: 'trip', title: 'City trip', timeframe: 'Tuesday', startAtIso: slot.startAtIso, endAtIso: later.endAtIso };
const extra = { id: 'tour', name: 'Museum', capacityTotal: 1, reservedCount: 0,
  availableCount: 1, amount: 5, currency: 'EUR', pricingSummaryRows: [] };
const result = { eventId: record.id, days: [day], slots: [slot, later], total: 2,
  currency: 'EUR', optionalSubEvents: [extra] };

function picker(useAdapter = false, render = false) {
  const events = { loadCheckoutSlots: vi.fn().mockResolvedValue(result), saveCheckoutBasket: vi.fn().mockResolvedValue({ id: 'saved' }) };
  const draft = { save: vi.fn() };
  const unregister = vi.fn(), onSave = vi.fn();
  const adapter = { loadSlots: vi.fn().mockResolvedValue(result), saveSlots: vi.fn().mockResolvedValue(undefined) };
  TestBed.configureTestingModule({ providers: [
    { provide: EventsService, useValue: events }, { provide: EventCheckoutDraftStore, useValue: draft },
    { provide: POPUP_ADAPTERS, useValue: { load: async () => ({ EventCheckoutSlotPickerPopupComponent }) } },
    { provide: UI_TRANSLATIONS, useValue: { revision: () => 1, translateParams: (key: string) => key, translate: (key: string) => key } },
    { provide: ExplanationGuideService, useValue: { registerContext: () => unregister, popupOpen: () => false, enabled: () => false } }
  ] });
  if (!render) TestBed.overrideComponent(EventCheckoutSlotPickerPopupComponent, { set: { template: '', imports: [] } });
  const store = TestBed.inject(EventCheckoutSlotPickerStore);
  const request = { record, userId: 'alice', selectedDateKey: day.dateKey, onSave,
    selectionAdapter: useAdapter ? adapter : undefined };
  store.open(request);
  const fixture = TestBed.createComponent(EventCheckoutSlotPickerPopupComponent);
  fixture.detectChanges();
  const view = fixture.componentInstance;
  const rows = () => firstValueFrom(view['slotLoadPage']({
    ...view['slotListQuery'], pageSize: 10, page: 0, cursor: null
  } as Parameters<typeof view['slotLoadPage']>[0]));
  const action = (id: string) => view['header'].onMenuSelect!({
    itemSelect: { id, sourceEvent: new Event('click') }
  } as Parameters<NonNullable<typeof view['header']['onMenuSelect']>>[0]);
  const option = (target: EventCheckoutSlot, id: string) => view['onSlotMenuSelect']({
    id, context: { menu: 'slot', slot: target }, sourceEvent: new Event('click')
  } as Parameters<typeof view['onSlotMenuSelect']>[0]);
  return { view, events, store, action, rows, option, adapter, draft, unregister, request, onSave, fixture };
}

afterEach(() => TestBed.resetTestingModule());

describe('Checkout slot picker', () => {
  it('renders the picker and reuses the loaded popup for successive valid requests', async () => {
    const { store, fixture, request, events } = picker(false, true);
    await fixture.whenStable();
    expect(store.slotPickerPopupComponent()).toBe(EventCheckoutSlotPickerPopupComponent);
    expect(fixture.nativeElement.textContent).toContain(record.title);
    expect(fixture.nativeElement.querySelector('app-smart-list')).toBeTruthy();
    expect(events.loadCheckoutSlots).toHaveBeenCalled();
    const previous = store.popup();
    expect(store.open({ ...request, userId: ' ' })).toBeNull();
    expect(store.open({ ...request, record: { ...record, id: ' ' } })).toBeNull();
    expect(store.popup()).toBe(previous);
    const load = vi.spyOn(TestBed.inject(POPUP_ADAPTERS), 'load');
    expect(store.open({ record, userId: ' bob ' })?.userId).toBe('bob');
    fixture.detectChanges();
    expect(load).not.toHaveBeenCalled();
    store.close();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-smart-list')).toBeNull();
  });

  it('patches just the selected slot using the latest server row even when capacity is shared', async () => {
    const { view, rows } = picker();
    const [first, second] = (await rows()).items;
    const itemsSnapshot = vi.fn(() => [first, second]);
    const patchVisibleItemByKey = vi.fn();
    Object.assign(view, { slotList: { itemsSnapshot, patchVisibleItemByKey } });
    view['toggleSlot'](slot);
    expect(itemsSnapshot).not.toHaveBeenCalled();
    const [key, patch] = patchVisibleItemByKey.mock.calls[0];
    expect(key).toBe(slot.id);
    expect(patch({ ...first, slot: { ...slot, title: 'Updated' } })).toMatchObject({
      slot: { title: 'Updated' }, selection: { selected: true }
    });
    view['refreshSlotRows'](slot);
    expect(itemsSnapshot).not.toHaveBeenCalled();
    expect(patchVisibleItemByKey).toHaveBeenCalledTimes(2);
  });

  it('resolves shared capacity for the active menu only and releases it after deselection', async () => {
    const { view, rows, option } = picker();
    const [first, second] = (await rows()).items;
    const build = vi.spyOn(view as any, 'slotMenuItems');
    const resolve = view['slotListConfig'].menuItems!;
    const menuFor = (row: typeof first) => resolve({ menu: row.menu } as Parameters<typeof resolve>[0]);
    const old = menuFor(second);
    expect(menuFor(second)).toBe(old);
    expect(build).toHaveBeenCalledOnce();
    option(slot, 'optional:tour');
    expect(build).toHaveBeenCalledOnce();
    expect(menuFor(second)[0]).toMatchObject({ icon: 'block', counter: 'Unavailable' });
    expect(menuFor(first)[0]).toMatchObject({ icon: 'check_box' });
    expect(menuFor(first).at(-1)?.headerBadge).toContain('17');
    option(slot, 'optional:tour');
    expect(menuFor(second)[0]).toMatchObject({ icon: 'check_box_outline_blank' });
  });

  it('keeps already booked and sold-out rows out of the editable basket', async () => {
    const { view, events, rows, action } = picker();
    const booked = { ...slot, id: 'booked', bookedByViewer: true };
    const full = { ...slot, id: 'full', availableSlots: 0 };
    events.loadCheckoutSlots.mockResolvedValueOnce({ ...result, slots: [booked, full, slot], total: 3, nextCursor: '3' });
    const page = await rows();
    expect(page).toMatchObject({ total: 3, nextCursor: '3', items: [
      { card: { tone: 'orange' }, menu: null }, { card: { disabled: true }, menu: null }, { card: { disabled: false } }
    ] });
    expect(events.loadCheckoutSlots).toHaveBeenCalledWith(expect.objectContaining({
      eventId: record.id, userId: 'alice', view: 'day', rangeStart: day.dateKey, rangeEnd: day.dateKey, limit: 10
    }));
    view['toggleSlot'](booked);
    view['toggleSlot'](full);
    expect(view['selectedCount']()).toBe(0);
    view['toggleSlot'](slot);
    expect(view['isSelected'](slot)).toBe(true);
    view['toggleSlot'](slot);
    action('save');
    expect(events.saveCheckoutBasket).not.toHaveBeenCalled();
  });

  it('combines basket pages with pending selections and navigates over leap day', async () => {
    const { view, events, action, rows } = picker();
    view['toggleSlot'](later);
    view['toggleSlot'](slot);
    action('basket');
    events.loadCheckoutSlots.mockResolvedValueOnce({ ...result, slots: [later], total: 1 });
    expect((await rows()).items.map(row => row.slot.id)).toEqual([slot.id, later.id]);
    expect(events.loadCheckoutSlots).toHaveBeenLastCalledWith(expect.objectContaining({ view: 'basket' }));
    view['toggleSlot'](later);
    view['toggleMonthView']();
    expect(view['basketMode']).toBe(false);
    const query = view['monthListQuery'] as Parameters<typeof view['monthLoadPage']>[0];
    const page = await firstValueFrom(view['monthLoadPage'](query));
    expect(page.items).toEqual([day]);
    expect(events.loadCheckoutSlots).toHaveBeenLastCalledWith(expect.objectContaining({
      rangeStart: '2028-02-01', rangeEnd: '2028-02-29', limit: 1
    }));
    view['selectMonthSummaryDay'](null);
    expect(view['monthOverlayOpen']).toBe(true);
    view['selectMonthSummaryDay'](day);
    expect(view['monthOverlayOpen']).toBe(false);
    view['onDateChange']('2028-03-01');
    expect(view['selectedDateValue']()).toBe('2028-03-01');
    expect(view['selectedCount']()).toBe(1);
  });

  it('charges the last optional seat once and persists the itemized checkout before closing', async () => {
    const { view, action, option, rows, events, draft, onSave, store } = picker();
    await rows();
    view['toggleSlot'](slot);
    view['toggleSlot'](later);
    option(slot, 'optional:tour');
    option(later, 'optional:tour');
    option(slot, 'pricing');
    expect(view['pricingSummary']).toMatchObject({ currency: 'EUR', total: 17 });
    view['pricingSummary']!.model.onClose!(new Event('click'));
    expect(view['pricingSummary']).toBeNull();
    action('save');
    action('save');
    await vi.waitFor(() => expect(store.popup()).toBeNull());
    expect(events.saveCheckoutBasket).toHaveBeenCalledOnce();
    expect(draft.save).toHaveBeenCalledWith(expect.objectContaining({
      totalAmount: 29, currency: 'EUR', optionalSubEventIds: ['tour'], checkoutState: 'draft'
    }));
    expect(onSave).toHaveBeenCalledWith({ id: 'saved' }, [
      expect.objectContaining({ slotSourceId: slot.id, kind: 'event' }),
      expect.objectContaining({ slotSourceId: slot.id, kind: 'sub_event', amount: 5, subEventId: 'tour' }),
      expect.objectContaining({ slotSourceId: later.id, kind: 'event' })
    ]);
  });

  it('allows retry after an appointment save fails without using payment or draft storage', async () => {
    const { view, action, rows, events, draft, store, fixture, unregister, adapter } = picker(true);
    await rows();
    adapter.saveSlots.mockRejectedValueOnce(new Error(' Conflict '));
    view['toggleSlot'](slot);
    action('save');
    view['header'].onClose!(new Event('click'));
    expect(store.popup()).not.toBeNull();
    await vi.waitFor(() => expect(view['errorMessage']).toBe('Conflict'));
    action('save');
    await vi.waitFor(() => expect(store.popup()).toBeNull());
    fixture.detectChanges();
    expect(unregister).toHaveBeenCalledOnce();
    expect(adapter.saveSlots).toHaveBeenLastCalledWith(['morning']);
    expect(events.saveCheckoutBasket).not.toHaveBeenCalled();
    expect(draft.save).not.toHaveBeenCalled();
  });

  it.each(['success', 'failure'])('does not change another popup after a late basket %s', async mode => {
    const { view, events, action, store, request, fixture } = picker();
    let finish!: () => void;
    const pending = new Promise<void>((resolve, reject) => {
      finish = () => mode === 'success' ? resolve() : reject(new Error('Old trip'));
    });
    events.saveCheckoutBasket.mockReturnValueOnce(pending);
    view['toggleSlot'](slot);
    action('save');
    expect(view['saving']()).toBe(true);
    const next = store.open({ ...request, record: { ...record, id: 'other' } });
    fixture.detectChanges();
    finish();
    await pending.catch(() => undefined);
    await Promise.resolve();
    expect(store.popup()).toBe(next);
    expect(view['errorMessage']).toBe('');
    expect(view['selectedCount']()).toBe(0);
  });
  it.each(['day', 'basket', 'month'])('ignores a late %s page when the picker belongs to a different event', async mode => {
    const { view, events, store, request, fixture, rows } = picker();
    let finish!: () => void;
    events.loadCheckoutSlots.mockReturnValueOnce(new Promise(resolve => {
      finish = () => resolve({ ...result, checkoutBasket: { items: [
        { kind: 'event', slotSourceId: slot.id, status: 'confirmed', resultState: 'pending', amount: 12 }
      ] } });
    }));
    if (mode === 'basket') view['toggleBasketView']();
    const page = mode === 'month'
      ? firstValueFrom(view['monthLoadPage'](view['monthListQuery'] as Parameters<typeof view['monthLoadPage']>[0]))
      : rows();
    store.open({ ...request, record: { ...record, id: 'replacement' } });
    fixture.detectChanges();
    finish();
    expect((await page).items).toEqual([]);
    expect(view['selectedCount']()).toBe(0);
  });

  it('joins 300 basket entries by slot once and preserves local choices on hydration', () => {
    const { view } = picker();
    const upcomingSlots = Array.from({ length: 300 }, (_, i) => ({
      ...slot, id: String(i), slotTemplateId: 'am', timeframe: 'Morning', title: 'Slot ' + i
    }));
    const first = vi.fn(() => '0');
    Object.defineProperty(upcomingSlots[0], 'id', { get: first });
    upcomingSlots.push({ ...upcomingSlots[299], title: 'Duplicate' });
    const trip = { ...record, upcomingSlots };
    const event: EventCheckoutBasketItem = { id: 'event', kind: 'event', sourceId: trip.id, status: 'confirmed', label: 'Entry',
      detail: 'Details', amount: 25, currency: 'EUR', quantity: 1, pricingSummaryRows: [] };
    const tour = { ...event, kind: 'sub_event', slotSourceId: '299', subEventId: 'tour' } as const;
    const basket: EventCheckoutBasket = {
      userId: 'alice', sourceId: trip.id, status: 'confirmed', totalAmount: 25, currency: 'EUR',
      appliedPromoCodes: [], lineItems: [], pricingSummaryRows: [], items: [
        tour, { ...tour, subEventId: 'extra', resultState: 'deleted' }, { ...tour, subEventId: 'food' },
        ...Array.from({ length: 300 }, (_, i) => ({ ...event, slotSourceId: ' ' + i + ' ' })),
        { ...event, slotSourceId: ' ' }
      ]
    };
    view['initializeFromState'](trip, basket, day.dateKey);
    expect(view['selectionsBySlotId'].size).toBe(300);
    expect(first.mock.calls.length).toBeLessThan(5);
    expect(view['selectionsBySlotId'].get('299')).toMatchObject({
      slot: { title: 'Slot 299', amount: 25, availableSlots: 1 }, optionalSubEventIds: new Set(['tour', 'food'])
    });
    const fresh = { ...later, id: '299' };
    view['hydrateSelectionsFromBasket'](trip, basket, [fresh]);
    expect(view['selectionsBySlotId'].get('299')).toMatchObject({
      slot: fresh, optionalSubEventIds: new Set(['tour', 'food'])
    });
    expect(view['originalOptionsBySlot'].get('299')).toEqual(new Set(['tour', 'food']));
    expect(view['selectionsBySlotId'].get('298')?.optionalSubEventIds.size).toBe(0);
  });

  it('restores a saved basket, skips withdrawn or expired rows and lets the user release the reservation', async () => {
    const { view, events, rows, action, store } = picker();
    const kept = { kind: 'event', slotSourceId: slot.id, status: 'confirmed', resultState: 'pending', amount: 12 };
    const removed = { ...kept, slotSourceId: later.id };
    events.loadCheckoutSlots.mockResolvedValueOnce({ ...result, checkoutBasket: { items: [
      kept, { ...kept, kind: 'sub_event', subEventId: 'tour' }, { ...removed, resultState: 'deleted' },
      { ...removed, resultState: 'succeeded' }, { ...removed, status: 'cancelled' },
      { ...removed, status: 'draft', expiresAtIso: '2010-01-01T10:00:00Z' }
    ] } });
    await rows();
    expect(view['selectedCount']()).toBe(1);
    expect(view['headerMenuItems']()[1].disabled).toBe(true);
    view['openPricingSummary'](slot);
    expect(view['pricingSummary']?.total).toBe(17);
    view['toggleSlot'](slot);
    expect(view['headerMenuItems']()[1].disabled).toBe(false);
    action('save');
    await vi.waitFor(() => expect(store.popup()).toBeNull());
    expect(events.saveCheckoutBasket).toHaveBeenCalledWith(expect.objectContaining({
      basketItems: [], lineItems: [], totalAmount: 0
    }));
  });
  it('keeps the next picker open when a checkout callback starts a new booking', async () => {
    const { view, store, action, fixture, onSave, request, draft } = picker();
    onSave.mockImplementationOnce(() => {
      store.open({ ...request, record: { ...record, id: 'next' } });
      fixture.detectChanges();
      view['toggleSlot'](later);
    });
    view['toggleSlot'](slot);
    action('save');
    await vi.waitFor(() => expect(onSave).toHaveBeenCalledOnce());
    expect(draft.save).toHaveBeenCalledOnce();
    expect(store.popup()?.record.id).toBe('next');
    expect(view['headerMenuItems']()[1].disabled).toBe(false);
  });

  it('accepts a failed basket retry with the original selections and clears feedback on success', async () => {
    const { view, events, store, action, rows } = picker();
    await rows();
    events.saveCheckoutBasket.mockRejectedValueOnce(null);
    view['toggleSlot'](slot);
    action('save');
    await vi.waitFor(() => expect(view['errorMessage']).toBe('Unable to save checkout basket.'));
    expect(view['isSelected'](slot)).toBe(true);
    action('save');
    await vi.waitFor(() => expect(store.popup()).toBeNull());
    expect(view['errorMessage']).toBe('');
    expect(view['saving']()).toBe(false);
  });

  it('updates one selection without reading unrelated slots or searching all optional activities', async () => {
    const { view, events, rows, option } = picker();
    const optionalSubEvents = Array.from({ length: 300 }, (_, i) => ({ ...extra, id: 'extra-' + i }));
    events.loadCheckoutSlots.mockResolvedValueOnce({ ...result, optionalSubEvents });
    await rows();
    const unrelated = vi.fn(() => 'previous');
    const first = { ...later, get id() { return unrelated(); } };
    view['toggleSlot'](first);
    unrelated.mockClear();
    const scan = vi.spyOn(optionalSubEvents, 'filter');
    const search = vi.spyOn(optionalSubEvents, 'find');
    option(slot, 'optional:extra-299');
    expect(view['headerMenuItems']()[1].disabled).toBe(false);
    expect(view['slotRow'](slot).card.detail).toBe('Optional: Museum');
    expect(unrelated).not.toHaveBeenCalled();
    expect(scan).not.toHaveBeenCalled();
    expect(search).not.toHaveBeenCalled();
    view['toggleSlot'](slot);
    view['toggleSlot'](first);
    expect(view['headerMenuItems']()[1].disabled).toBe(true);
  });

  it('frees a reserved add-on when the entire slot is removed and restores its original count on undo', async () => {
    const { view, rows, events, option } = picker();
    const reserved = { ...extra, reservedCount: 1, availableCount: 0 };
    const kept = { kind: 'event', slotSourceId: slot.id, status: 'confirmed', resultState: 'pending', amount: 12 };
    events.loadCheckoutSlots.mockResolvedValueOnce({ ...result, optionalSubEvents: [reserved], checkoutBasket: { items: [
      kept, { ...kept, kind: 'sub_event', subEventId: 'tour' }
    ] } });
    await rows();
    expect(view['isOptionalSubEventDisabled'](later, reserved)).toBe(true);
    view['toggleSlot'](slot);
    expect(view['isOptionalSubEventDisabled'](later, reserved)).toBe(false);
    option(later, 'optional:tour');
    expect(view['optionalSubEventUsedCount'](reserved)).toBe(1);
    view['toggleSlot'](later);
    option(slot, 'optional:tour');
    expect(view['optionalSubEventUsedCount'](reserved)).toBe(1);
    expect(view['headerMenuItems']()[1].disabled).toBe(true);
    expect(view['selectionOccupancyCounted'](slot)).toBe(true);
  });

  it('ignores a delayed server echo of a slot removed while the first page was loading', async () => {
    const { view, rows, events } = picker();
    const basket = { items: [{ kind: 'event', slotSourceId: slot.id, status: 'confirmed',
      resultState: 'pending', amount: 12 }] } as EventCheckoutBasket;
    view['initializeFromState'](record, basket, day.dateKey);
    events.loadCheckoutSlots.mockResolvedValueOnce({ ...result, checkoutBasket: basket });
    view['toggleSlot'](slot);
    await rows();
    expect(view['selectedCount']()).toBe(0);
    expect(view['headerMenuItems']()[1].disabled).toBe(false);
  });

  it('keeps catalog order after selecting extras in reverse and rejects a removed menu option', async () => {
    const { view, events, rows, option } = picker();
    const lunch = { ...extra, id: 'lunch', name: 'Lunch' };
    events.loadCheckoutSlots.mockResolvedValueOnce({ ...result, optionalSubEvents: [extra, lunch] });
    await rows();
    option(slot, 'optional:gone');
    expect(view['selectedCount']()).toBe(0);
    option(slot, 'optional:lunch');
    option(slot, 'optional:tour');
    expect(view['slotRow'](slot).card.detail).toBe('Optional: Museum, Lunch');
    expect(view['selectedOptionalSubEvents'](slot)).toEqual([extra, lunch]);
  });

  it('disables selection while saving and on retry updates the header without copying loaded rows', async () => {
    const { view, events, rows, action, option, fixture } = picker();
    await rows();
    const snapshot = vi.fn(() => []);
    Object.assign(view, { slotList: { itemsSnapshot: snapshot, patchVisibleItemByKey: vi.fn() } });
    expect(view['selectionControls']().add).toMatchObject({ selected: false, disabled: false, ariaLabel: 'checkout.slot.basket.add.aria' });
    view['toggleSlot'](slot);
    events.saveCheckoutBasket.mockRejectedValueOnce(new Error('Retry'));
    action('save');
    fixture.detectChanges();
    const progress = view['headerMenuItems']()[1].progress!.state;
    if (typeof progress !== 'function') throw new Error('Expected live save state');
    expect(progress()).toBe('loading');
    expect(view['selectionControls']().remove).toMatchObject({ selected: true, disabled: true });
    view['toggleSlot'](slot);
    option(slot, 'optional:tour');
    expect(view['selectedCount']()).toBe(1);
    expect(view['selectedOptionalSubEvents'](slot)).toEqual([]);
    await vi.waitFor(() => expect(view['errorMessage']).toBe('Retry'));
    expect(progress()).toBe('error');
    expect(view['selectionControls']().remove.disabled).toBe(false);
    expect(snapshot).not.toHaveBeenCalled();
  });

  it('only patches selected rows with add-ons after a new catalog arrives', async () => {
    const { view, rows, option } = picker();
    await rows();
    option(slot, 'optional:tour');
    view['toggleSlot'](later);
    const itemsSnapshot = vi.fn(() => []);
    const patchVisibleItemByKey = vi.fn();
    Object.assign(view, { slotList: { itemsSnapshot, patchVisibleItemByKey } });
    view['applyCheckoutSlotsContext'](record, { ...result, optionalSubEvents: [{ ...extra, name: 'Gallery', amount: 10 }] });
    expect(itemsSnapshot).not.toHaveBeenCalled();
    expect(patchVisibleItemByKey).toHaveBeenCalledExactlyOnceWith(slot.id, expect.any(Function));
    const patch = patchVisibleItemByKey.mock.calls[0][1];
    expect(patch({ slot }).card).toMatchObject({ detail: 'Optional: Gallery', badge: { label: expect.stringContaining('22') } });
  });

  it('uses the calendar config for empty, available, unavailable and already booked days', () => {
    const { view } = picker();
    const config = view['monthListConfig'] as any;
    const calendar = config.calendar;
    expect(calendar.initialAnchor({ filters: { anchor: '2028-04' } })).toBe('2028-04');
    expect(calendar.initialAnchor({})).toBe('2028-02-01');
    expect(calendar.resolveDateRange(day)).toEqual({
      start: new Date('2028-02-29T00:00:00Z'), end: new Date('2028-02-29T00:00:00Z')
    });
    expect(calendar.resolveDateRange({ dateKey: 'n/a' })).toBeNull();
    expect(calendar.dayCounter({ items: [] })).toBeNull();
    const counter = (update: object) => calendar.dayCounter({ items: [{ ...day, ...update }] });
    expect(counter({})).toMatchObject({ colorKey: 'available', alertLabel: '2' });
    expect(counter({ slotCount: 0 })).toMatchObject({ colorKey: 'empty' });
    expect(counter({ availableSlots: 0 })).toMatchObject({ colorKey: 'unavailable', label: 'Unavailable' });
    expect(counter({ availableSlots: 0, bookedByViewer: true })).toMatchObject({ colorKey: 'booked', label: 'Fully booked' });
    expect(config.trackBy(0, day)).toBe(day.dateKey);
    const slots = view['slotListConfig'] as any;
    expect(slots.trackBy(0, { slot })).toBe(slot.id);
    expect(slots.groupBy({ slot })).toBe('Feb 29, 2028');
    expect(slots).toMatchObject({snapMode:'mandatory',initialScrollAnchor:'first-item',showStickyHeader:true});
    expect(slots.emptyLabel()).toContain('date');
    view['basketMode'] = true;
    expect(slots.emptyLabel()).toContain('basket');
  });

  it('uses the earliest valid day in an unsorted catalog and retains an off-page basket day', () => {
    const { view } = picker();
    const trip = { ...record, upcomingSlots: [
      { ...later, startAtIso: '2028-04-04T10:00:00Z' }, { ...slot, startAtIso: 'bad' }, slot
    ].map(item => ({ ...item, title: 'Morning', slotTemplateId: 'am', timeframe: 'Morning' })) };
    view['initializeFromState'](trip, null, '2028-01-30');
    expect(view['selectedDateKey']).toBe(day.dateKey);
    const basket = {
      selectedDateKey: '2028-05-01', items: [{ kind: 'event', slotSourceId: 'old', status: 'confirmed', selectedDateKey: '2028-05-01' }]
    } as EventCheckoutBasket;
    view['initializeFromState'](trip, basket, null);
    expect(view['selectedDateKey']).toBe('2028-05-01');
    expect(view['selectionsBySlotId'].get('old')?.slot).toMatchObject({
      startAtIso: '2028-05-01T00:00:00.000Z', endAtIso: '2028-05-01T23:59:59.000Z'
    });
    view['initializeFromState'](trip, { ...basket, selectedDateKey: null }, null);
    expect(view['selectedDateKey']).toBe('2028-05-01');
    view['initializeFromState'](record, null, null);
    expect(view['selectedDateValue']()).toBe(new Date().toISOString().slice(0, 10));
  });

  it('drives calendar, selection and close through header and SmartList callbacks', async () => {
    const { view, option, rows, store, action } = picker();
    const popup = view as any;
    const sourceEvent = new Event('click', { cancelable: true });
    const first = (await rows()).items[0];
    popup.header.onDateInputChange({ control: { id: 'other' }, value: '2028-04-01' });
    popup.header.onDateInputChange({ control: { id: 'slot-picker-date' }, value: null });
    expect(popup.selectedDateValue()).toBe(day.dateKey);
    popup.header.onDateInputChange({ control: { id: 'slot-picker-date' }, value: '2028-04-01' });
    expect(popup.selectedDateValue()).toBe('2028-04-01');
    action('basket');
    popup.header.onAction({ action: { id: 'other' }, sourceEvent });
    expect(popup.basketMode).toBe(true);
    popup.header.onAction({ action: { id: 'slot-picker-calendar' }, sourceEvent });
    expect(popup.monthOverlayOpen).toBe(true);
    expect(popup.basketMode).toBe(false);
    popup.onMonthDaySelect({ item: day, sourceEvent });
    expect(popup.selectedDateValue()).toBe(day.dateKey);
    popup.onSlotItemSelect({ item: first, selectMode: false, sourceEvent });
    expect(popup.selectedCount()).toBe(0);
    popup.onSlotItemSelect({ item: first, selectMode: true, sourceEvent });
    expect(popup.selectedCount()).toBe(1);
    expect(popup.headerMenuItems()[1].progress.state()).toBeNull();
    const [menu] = popup.slotListConfig.menuItems({ menu: first.menu });
    expect(menu.checked()).toBe(false);
    expect(menu.disabled()).toBe(false);
    option(slot, 'optional:tour');
    expect(menu.checked()).toBe(true);
    expect(menu.disabled()).toBe(false);
    expect(popup.monthListConfig.calendar.badgeColors.resolveKey()).toBeNull();
    expect(popup.slotListConfig.menuItems({ menu: { items: ['fallback'] } })).toEqual(['fallback']);
    action('other');
    option(slot, 'other');
    popup.onSlotMenuSelect({ context: {}, sourceEvent });
    popup.header.onClose(sourceEvent);
    expect(store.popup()).toBeNull();
    for (const load of ['loadSlotPage', 'loadBasketSlotPage', 'loadMonthPage']) {
      expect(await popup[load]({})).toEqual({ items: [], total: 0 });
    }
  });

  it('handles empty day, basket and month responses with default page sizes and supplied ranges', async () => {
    const { view, adapter, action } = picker(true);
    adapter.loadSlots.mockResolvedValue(null);
    const dayQuery = { pageSize: 0, cursor: 'next' } as Parameters<typeof view['loadSlotPage']>[0];
    const monthQuery = { anchorDate: '2028-04-04' } as Parameters<typeof view['loadMonthPage']>[0];
    expect(await view['loadSlotPage'](dayQuery)).toMatchObject({ items: [], total: 0 });
    expect(adapter.loadSlots).toHaveBeenLastCalledWith(expect.objectContaining({ limit: 15, cursor: 'next', view: 'day' }));
    action('basket');
    expect(await view['loadBasketSlotPage'](dayQuery)).toMatchObject({ items: [], total: 0 });
    expect(adapter.loadSlots).toHaveBeenLastCalledWith(expect.objectContaining({ limit: 15, view: 'basket' }));
    action('basket');
    expect(view['basketMode']).toBe(false);
    expect(await view['loadMonthPage'](monthQuery)).toEqual({ items: [], total: 0 });
    expect(adapter.loadSlots).toHaveBeenLastCalledWith(expect.objectContaining({ rangeStart: '2028-04-01', rangeEnd: '2028-04-30' }));
    await view['loadMonthPage']({ ...monthQuery, anchorDate: undefined, rangeStart: day.dateKey, rangeEnd: day.dateKey });
    expect(adapter.loadSlots).toHaveBeenLastCalledWith(expect.objectContaining({ rangeStart: day.dateKey, rangeEnd: day.dateKey }));
    view['toggleMonthView']();
    view['toggleMonthView']();
    expect(view['monthOverlayOpen']).toBe(false);
  });

  it('ignores impossible dates and keeps UTC midnight even at the Unix epoch', () => {
    const { view } = picker();
    view['onDateChange']('2028-02-30');
    expect(view['selectedDateValue']()).toBe(day.dateKey);
    expect(view['monthDateRange']({ ...day, dateKey: '2029-02-29' })).toBeNull();
    expect(view['checkoutDateKey']('1970-01-01T00:00:00Z')).toBe('1970-01-01');
    expect(view['checkoutDateKey']('2028-03-01T01:00:00+02:00')).toBe(day.dateKey);
    expect(view['checkoutDateKey'](null)).toBe('');
    expect(view['hydrateInitialSelection'](record, null, '2028-02-30')).toBe(view['todayKey']());
  });

  it('keeps the following appointment open on late success from its predecessor', async () => {
    const { store, view, request, adapter, fixture } = picker(true);
    let resolve!: () => void;
    adapter.saveSlots.mockReturnValueOnce(new Promise<void>(done => { resolve = done; }));
    view['toggleSlot'](slot);
    const saving = view['saveBasket']();
    const next = store.open({ ...request, userId: 'bob' });
    fixture.detectChanges();
    resolve();
    await saving;
    expect(store.popup()).toBe(next);
    expect(view['selectedCount']()).toBe(0);
    expect(view['saving']()).toBe(false);
  });

  it('includes both years across New Year and uses the event day without a timeframe', () => {
    const { view } = picker();
    const caption = (updates: Partial<typeof record>) => view['formatRecordRange']({ ...record, ...updates });
    expect(caption({ endAtIso: '2029-01-02T10:00:00Z' })).toContain('Feb 29, 2028 - Jan 2, 2029');
    expect(caption({ endAtIso: '2028-03-03T10:00:00Z' })).toContain('Feb 29 - Mar 3, 2028');
    expect(caption({ timeframe: '', endAtIso: '' })).toBe('Feb 29, 2028');
    expect(caption({ startAtIso: '', endAtIso: '' })).toBe('Tuesday');
    expect(caption({ timeframe: '', startAtIso: 'postponed', endAtIso: '' })).toBe('postponed');
  });

  it('uses the current SmartList row when a slot is booked or repriced while the menu is open', async () => {
    const { view, option, rows } = picker();
    await rows();
    const latest = { ...slot, amount: 27, availableSlots: 0, bookedByViewer: true };
    const visibleItemByKey = vi.fn((id: string) => id === latest.id ? { slot: latest } : undefined);
    Object.assign(view, { slotList: { visibleItemByKey } });
    option(slot, 'pricing');
    expect(view['pricingSummary']?.total).toBe(27);
    expect(view['slotRow'](latest).card.statusBadge?.label).toBe('Fully booked');
    option(slot, 'optional:tour');
    expect(view['selectedCount']()).toBe(0);
    expect(visibleItemByKey).toHaveBeenCalledWith(slot.id);
    option(later, 'optional:tour');
    expect(view['selectedCount']()).toBe(0);
    const menu = view['slotRow'](later).menu;
    expect((view['slotListConfig'] as any).menuItems({ menu })).toEqual([]);
  });

  it('keeps zero-price items, unnamed extras and live catalog changes consistent in the summary', () => {
    const { view, option } = picker();
    const free = { ...slot, amount: 0, title: '', currency: '', pricingSummaryRows: undefined } as unknown as EventCheckoutSlot;
    const addon = { ...extra, amount: 0, name: '', currency: '' };
    expect(view['slotMenuItems'](free, '')).toEqual([expect.objectContaining({ id: 'pricing' })]);
    view['applyCheckoutSlotsContext'](record, { ...result, optionalSubEvents: [addon] });
    expect(view['slotMenuItems'](free, '')[0].label).toBe(extra.id);
    option(free, 'optional:tour');
    expect(view['slotRow'](free).card.detail).toBe('Optional: tour');
    option(free, 'pricing');
    expect(view['pricingSummary']).toMatchObject({
      total: 0, currency: 'USD',
      items: [{ title: 'Selected slot' }, { title: 'event.checkout.optional.sub.event', currency: 'USD' }],
      rows: [{ amount: 0 }, { label: 'event.checkout.optional.sub.event', amount: 0 }]
    });
    expect(view['buildBasketItems']({ ...record, timeframe: '' }).items[0]).toMatchObject({
      detail: 'Main event', pricingSummaryRows: []
    });
    const quote = { key: 'ticket', label: 'Gallery', amount: 7, currency: 'EUR' };
    view['applyCheckoutSlotsContext'](record, { ...result, optionalSubEvents: [
      { ...extra, amount: 7, pricingSummaryRows: [quote] }
    ] });
    expect(view['pricingSummary']).toMatchObject({ total: 7, currency: 'EUR', rows: [{ amount: 0 }, quote] });
    view['applyCheckoutSlotsContext'](record, { ...result, optionalSubEvents: [] });
    expect(view['pricingSummary']).toMatchObject({ total: 0, currency: 'USD', rows: [{ amount: 0 }] });
    expect(view['buildBasketItems'](record).optionalSubEventIds).toEqual([]);
  });

  it('keeps a slot quote and legacy occurrence defaults when restoring reserved items', () => {
    const { view } = picker();
    const legacy = { ...slot, title: '', parentEventId: '', timeframe: '', slotTemplateId: null };
    const basket = { items: [
      { kind: 'event', slotSourceId: slot.id, status: 'draft', detail: 'Evening', amount: 9, currency: 'GBP' },
      { kind: 'sub_event', slotSourceId: slot.id, status: 'draft', subEventId: '' }
    ] } as EventCheckoutBasket;
    view['initializeFromState']({ ...record, upcomingSlots: [legacy] } as unknown as Parameters<typeof view['initializeFromState']>[0], basket, null);
    expect(view['selectionsBySlotId'].get(slot.id)?.slot).toMatchObject({
      parentEventId: record.id, slotTemplateId: null, title: record.title, timeframe: 'Evening',
      amount: 9, currency: 'GBP', pricingSummaryRows: []
    });
    const quote = { key: 'early', label: 'Early bird', amount: 9, currency: 'GBP' };
    const quoted = { ...slot, capacityTotal: 0, pricingSummaryRows: [quote] };
    expect(view['slotRow'](quoted).card.statusBadge?.label).toBe('Unavailable');
    expect(view['buildPricingSummary'](quoted).rows).toEqual([quote]);
    expect(view['optionalSubEventCapacityBadge']({ ...extra, capacityTotal: 0 })).toBe('Unavailable');
  });

  it('uses the current month on an invalid calendar anchor and orders undated reservations first', async () => {
    const { view, events } = picker();
    const monthQuery = { anchorDate: 'invalid' } as Parameters<typeof view['loadMonthPage']>[0];
    await view['loadMonthPage'](monthQuery);
    const current = view['todayKey']();
    expect(events.loadCheckoutSlots).toHaveBeenLastCalledWith(expect.objectContaining({
      rangeStart: view['monthStart'](current), rangeEnd: view['monthEnd'](current)
    }));
    events.loadCheckoutSlots.mockResolvedValueOnce({ ...result, slots: [later, { ...slot, startAtIso: null }] });
    const page = await view['loadBasketSlotPage']({ pageSize: 10 } as Parameters<typeof view['loadBasketSlotPage']>[0]);
    expect(page.items.map(row => row.id)).toEqual([slot.id, later.id]);
  });

  it('matches only the edited slot with older SmartList snapshots', () => {
    const { view } = picker();
    const patchVisibleItem = vi.fn();
    Object.assign(view, { slotList: { patchVisibleItem } });
    view['toggleSlot'](slot);
    const [match, patch] = patchVisibleItem.mock.calls[0];
    expect(match({ slot: later })).toBe(false);
    expect(match({ slot })).toBe(true);
    expect(patch({ slot }).selection.selected).toBe(true);
  });

  it('only reads the requested 15 of 300 reserved slots and forwards server cursors', async () => {
    const { view, events } = picker();
    const slots = Array.from({ length: 300 }, (_, i) => ({ ...slot, id: String(i) }));
    const basket = { items: slots.map(s => ({ kind: 'event', slotSourceId: s.id, status: 'confirmed' })) } as EventCheckoutBasket;
    view['initializeFromState'](record, basket, null);
    const selections = view['selectionsBySlotId'];
    const scan = vi.spyOn(selections, 'forEach');
    const page = (cursor: string | null) => view['loadBasketSlotPage']({ pageSize: 15, cursor } as Parameters<typeof view['loadBasketSlotPage']>[0]);
    events.loadCheckoutSlots.mockResolvedValueOnce({ ...result, slots: slots.slice(0, 15), total: 300, nextCursor: '15' });
    const first = await page(null);
    expect(first.items).toEqual(slots.slice(0, 15));
    expect(first.total).toBe(300);
    expect(first.nextCursor).toBe('15');
    events.loadCheckoutSlots.mockResolvedValueOnce({ ...result, slots: slots.slice(15, 30), total: 300, nextCursor: '30' });
    const second = await page(first.nextCursor!);
    expect(second.items).toEqual(slots.slice(15, 30));
    expect(events.loadCheckoutSlots).toHaveBeenLastCalledWith(expect.objectContaining({ cursor: '15' }));
    expect(scan).not.toHaveBeenCalled();
  });

  it('interleaves unsaved picks with paginated reservations once, including a local tail', async () => {
    const { view, events } = picker();
    const at = (hour: number) => ({ ...slot, id: String(hour), startAtIso: '2028-02-29T' + hour + ':00:00Z' });
    [18, 11, 13, 17, 15].forEach(hour => view['toggleSlot'](at(hour)));
    events.loadCheckoutSlots
      .mockResolvedValueOnce({ ...result, slots: [at(10), at(12)], total: 4, nextCursor: 'remote' })
      .mockResolvedValueOnce({ ...result, slots: [at(14), at(16)], total: 4, nextCursor: null });
    let cursor: string | null = null;
    const ids: string[] = [];
    do {
      const page = await view['loadBasketSlotPage']({ pageSize: 2, cursor } as Parameters<typeof view['loadBasketSlotPage']>[0]);
      expect(page.total).toBe(9);
      expect(page.items.length).toBeLessThanOrEqual(2);
      ids.push(...page.items.map(row => row.id));
      expect(ids.length).toBeLessThanOrEqual(9);
      cursor = page.nextCursor ?? null;
    } while (cursor);
    expect(ids).toEqual(['10','11','12','13','14','15','16','17','18']);
    expect(events.loadCheckoutSlots).toHaveBeenCalledTimes(2);
    expect(events.loadCheckoutSlots).toHaveBeenLastCalledWith(expect.objectContaining({ cursor: 'remote' }));
  });

  it('retains a restored draft missing from a complete response even if the row count matches', async () => {
    const { view, events } = picker();
    const basket = { items: [
      { kind: 'event', slotSourceId: slot.id, status: 'draft', selectedDateKey: day.dateKey }
    ] } as EventCheckoutBasket;
    view['initializeFromState'](record, basket, null);
    events.loadCheckoutSlots.mockResolvedValueOnce({ ...result, slots: [later], total: 1 });
    const page = await view['loadBasketSlotPage']({ pageSize: 10 } as Parameters<typeof view['loadBasketSlotPage']>[0]);
    expect(page.items.map(row => row.id)).toEqual([slot.id, later.id]);
    expect(page.total).toBe(2);
    view['toggleSlot'](slot);
    events.loadCheckoutSlots.mockResolvedValueOnce(null);
    expect(await view['loadBasketSlotPage']({ pageSize: 10 } as Parameters<typeof view['loadBasketSlotPage']>[0])).toMatchObject({
      items: [], total: 0
    });
  });

  it('drops a basket page delivered after leaving basket mode', async () => {
    const { view, action } = picker();
    action('basket');
    const page = view['loadBasketSlotPage']({ pageSize: 15 } as Parameters<typeof view['loadBasketSlotPage']>[0]);
    action('basket');
    expect(await page).toEqual({ items: [], total: 0 });
    expect(view['basketPage']).toBeUndefined();
  });

  it('updates the open pricing summary and menu without patching cards for a capacity-only refresh', async () => {
    const { view, option, rows } = picker();
    await rows();
    option(slot, 'optional:tour');
    option(slot, 'pricing');
    const patchVisibleItemByKey = vi.fn();
    Object.assign(view, { slotList: { patchVisibleItemByKey } });
    view['applyCheckoutSlotsContext'](record, { ...result, optionalSubEvents: [{ ...extra }] });
    const row = { ...extra, reservedCount: 1, description: 'Updated terms' };
    view['applyCheckoutSlotsContext'](record, { ...result, optionalSubEvents: [row] });
    expect(patchVisibleItemByKey).not.toHaveBeenCalled();
    expect(view['pricingSummary']?.items[1].detail).toBe('Updated terms');
    expect(view['slotMenuItems'](later, '')[0].description).toBe('Updated terms');
    view['applyCheckoutSlotsContext'](record, { ...result, optionalSubEvents: [{ ...row, currency: 'USD' }] });
    expect(patchVisibleItemByKey).toHaveBeenCalledTimes(1);
    view['applyCheckoutSlotsContext'](record, { ...result, optionalSubEvents: [{ ...row, id: 'later' }] });
    expect(patchVisibleItemByKey).toHaveBeenCalledTimes(2);
  });
});
