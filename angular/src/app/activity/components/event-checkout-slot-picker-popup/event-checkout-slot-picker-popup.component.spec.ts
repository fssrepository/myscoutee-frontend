import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { UI_TRANSLATIONS } from '@fssrepository/myscoutee-components';
import { EventsService, type EventCheckoutSlot } from '../../../shared/core';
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

function picker(useAdapter = false) {
  const events = { loadCheckoutSlots: vi.fn().mockResolvedValue(result), saveCheckoutBasket: vi.fn().mockResolvedValue({ id: 'saved' }) };
  const draft = { save: vi.fn() };
  const unregister = vi.fn(), onSave = vi.fn();
  const adapter = { loadSlots: vi.fn().mockResolvedValue(result), saveSlots: vi.fn().mockResolvedValue(undefined) };
  TestBed.configureTestingModule({ providers: [
    { provide: EventsService, useValue: events }, { provide: EventCheckoutDraftStore, useValue: draft },
    { provide: POPUP_ADAPTERS, useValue: { load: async () => ({ EventCheckoutSlotPickerPopupComponent }) } },
    { provide: UI_TRANSLATIONS, useValue: { revision: () => 1, translate: (key: string) => key } },
    { provide: ExplanationGuideService, useValue: { registerContext: () => unregister } }
  ] }).overrideComponent(EventCheckoutSlotPickerPopupComponent, { set: { template: '', imports: [] } });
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
    expect(view['saving']).toBe(true);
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
    expect(view['saving']).toBe(false);
  });
});
