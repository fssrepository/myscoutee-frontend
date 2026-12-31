import '@angular/compiler';
import { signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { describe, expect, it, vi } from 'vitest';
import { EventCheckoutPopupComponent } from './event-checkout-popup.component';

function checkout() {
  const dialog = { id: 1, userId: 'payer', record: { id: 'event' }, loading: false,
    readOnlySummary: false, hasPreloadedCheckoutBasket: false };
  const current = signal<any>(dialog);
  let resolve: (value: any) => void = () => {};
  const context = new Promise(done => { resolve = done; });
  const component = Object.assign(Object.create(EventCheckoutPopupComponent.prototype), {
    checkoutReviewLoadSequence: 0, checkoutReviewBodyLoading: signal(false),
    vipPricingOffer: signal(null), pricingContextFailed: signal(false),
    dialogStore: { dialog: current },
    eventEditorStore: { ensureEventEditorPopupLoaded: vi.fn(async () => {}) },
    eventsService: { loadInvitationContext: vi.fn(() => context), loadCheckoutBasketByEvent: vi.fn() },
    openCheckoutReviewEditorShell: vi.fn(), applyRuntimeCheckoutBasket: vi.fn(), setCheckoutErrorMessage: vi.fn()
  });
  return { component, dialog, current, resolve };
}

describe('Review Booking context loading', () => {
  it('indexes the earliest occurrence for each slot and drops it on replacement', () => {
    const { component } = checkout();
    component.availableSlotsById = new Map();
    component.slotsByDay = new Map();
    const first = { id: 'target', startAtIso: '2028-10-01T10:00:00' };
    const repeated = { ...first, startAtIso: '2028-10-01T11:00:00' };
    const slots = Array.from({ length: 298 }, (_, id) => ({ ...first, id: String(id) }));
    component.rebuildSlotCaches([repeated, ...slots, first]);
    component.selectedSlotSourceId = 'target';
    const scan = vi.spyOn(component.availableSlots(), 'find');
    expect(component.selectedSlot()).toBe(first);
    expect(component.filteredSlots()[0]).toBe(slots[0]);
    expect(component.slotPageCount()).toBe(30);
    expect(component.availableSlotDateEntries()).toMatchObject([{ count: 300, label: 'Oct 1, 2028' }]);
    expect(scan).not.toHaveBeenCalled();
    component.rebuildSlotCaches([]);
    expect(component.selectedSlot()).toBeNull();
    expect(component.filteredSlots()).toEqual([]);
    expect(component.availableSlotDateEntries()).toEqual([]);
  });

  it('waits for the event before computing basket expiry and reuses the loaded invitation', async () => {
    const { component, dialog, current } = checkout();
    current.set({ ...dialog, loading: true });
    expect(component.buildBasketItemsFromCurrentSelection()).toEqual([]);
    const invitationContext = { checkoutBasket: { items: [] }, vipPricingOffer: { enabled: true } };
    current.set({ ...dialog, invitationContext });
    await component.openCheckoutReviewEditor(current());
    expect(component.eventsService.loadInvitationContext).not.toHaveBeenCalled();
    expect(component.vipPricingOffer()).toEqual(invitationContext.vipPricingOffer);
    expect(component.applyRuntimeCheckoutBasket).toHaveBeenCalledWith(current(), invitationContext.checkoutBasket);
  });

  it('uses the checkout failure message when HTTP has no useful explanation', () => {
    const { component } = checkout();
    const fallback = 'Unable to complete payment.';
    for (const message of ['No message available', '', undefined]) {
      expect(component.resolveErrorMessage(new HttpErrorResponse({ status: 500, error: { message } }), fallback))
        .toBe(fallback);
    }
    expect(component.resolveErrorMessage(new HttpErrorResponse({ status: 400, error: { message: 'Card expired.' } }), fallback))
      .toBe('Card expired.');
  });

  it('uses the service-composed basket and pricing response without a second delayed request', async () => {
    const { component, dialog, resolve } = checkout();
    const loading = component.openCheckoutReviewEditor(dialog);
    await Promise.resolve();
    expect(component.checkoutReviewBodyLoading()).toBe(true);
    const basket = { items: [{ id: 'reserved' }] }, offer = { enabled: true };
    resolve({ checkoutBasket: basket, vipPricingOffer: offer });
    await loading;
    expect(component.eventsService.loadInvitationContext).toHaveBeenCalledExactlyOnceWith('payer', 'event');
    expect(component.eventsService.loadCheckoutBasketByEvent).not.toHaveBeenCalled();
    expect(component.vipPricingOffer()).toBe(offer);
    expect(component.applyRuntimeCheckoutBasket).toHaveBeenCalledExactlyOnceWith(dialog, basket);
    expect(component.checkoutReviewBodyLoading()).toBe(false);
  });

  it('does not apply a late context response to a closed checkout', async () => {
    const { component, dialog, current, resolve } = checkout();
    const loading = component.openCheckoutReviewEditor(dialog);
    await Promise.resolve();
    current.set(null);
    resolve({ checkoutBasket: null, vipPricingOffer: null });
    await loading;
    expect(component.applyRuntimeCheckoutBasket).not.toHaveBeenCalled();
    expect(component.eventsService.loadCheckoutBasketByEvent).not.toHaveBeenCalled();
  });
});


describe('Checkout confirmation uses stable action keys', () => {
  it.each([
    ['join.resource', 'event.checkout.join.confirm.title'],
    ['update', 'event.checkout.update.confirm.title']
  ])('keeps the %s confirmation independent of its translated caption', (label, title) => {
    const { component } = checkout();
    const open = vi.fn();
    Object.assign(component, {
      canContinue: () => true, checkoutFooterDecisionState: () => ({ dialog: component.dialogStore.dialog() }),
      continueLabel: () => label,
      checkoutConfirmWarningMessage: () => '', busyLabel: () => 'working',
      checkoutConfirmPalette: () => 'blue', confirmationDialogStore: { open }, paymentStep: false
    });
    component.requestCheckoutConfirm();
    expect(open).toHaveBeenCalledWith(expect.objectContaining({ title, confirmLabel: label }));
  });
});
