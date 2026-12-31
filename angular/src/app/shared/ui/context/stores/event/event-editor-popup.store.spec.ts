import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { POPUP_ADAPTERS, POPUP_ADAPTER } from '../../popup-adapter-loaders';
import { EventEditorPopupStore } from './event-editor-popup.store';

describe('Event editor popup', () => {
  it('only resolves the editor on demand and permits a retry after a load error', async () => {
    class Editor {}
    const load = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ EventEditorPopupComponent: Editor });
    TestBed.configureTestingModule({ providers: [{ provide: POPUP_ADAPTERS, useValue: { load } }] });
    const store = TestBed.inject(EventEditorPopupStore);
    expect(store.eventEditorPopupComponent()).toBeNull();
    await expect(store.ensureEventEditorPopupLoaded()).rejects.toThrow('offline');
    expect(store.eventEditorPopupComponent()).toBeNull();
    await store.ensureEventEditorPopupLoaded();
    await store.ensureEventEditorPopupLoaded();
    expect(load).toHaveBeenCalledTimes(2);
    expect(load).toHaveBeenLastCalledWith(POPUP_ADAPTER.EVENT_EDITOR_POPUP);
    expect(store.eventEditorPopupComponent()).toBe(Editor);
  });

  it('does not reopen a closed checkout or replace an editor with a late phase or presentation', () => {
    const store = TestBed.inject(EventEditorPopupStore);
    const late = () => {
      const current = store.presentation();
      store.updateCheckoutReviewPresentation({ title: 'Late' });
      store.updateCheckoutReviewPhase('payment', []);
      expect(store.presentation()).toBe(current);
    };
    late();
    store.openCreate();
    late();
    store.openEdit({ id: 'walk' });
    late();
    store.openView({ id: 'meal' });
    late();
    store.openCheckoutReview({ id: 'first' });
    store.close();
    late();
    expect(store.sourceEvent()).toBeNull();
    expect(store.isOpen()).toBe(false);
  });

  it('snapshots arrays, preserves live selection functions and updates the footer without reopening', () => {
    const store = TestBed.inject(EventEditorPopupStore);
    const items = [{ id: 'first', title: 'Seat', meta: '', amount: 10, currency: 'EUR' }];
    const rows = [{ key: 'fee', label: 'Fee' }];
    const accepted = ['terms'];
    const record = { id: 'first' };
    const opens = vi.fn();
    store.onOpen$.subscribe(opens);
    store.openCheckoutReview(record, {
      title: ' Order ', subtitle: ' Trip ', checkoutPhase: 'payment', hidePaymentPanel: true,
      hideSlotsPanel: true, hideSubEventsPanel: true, showBasketPanel: false, showPricingPanel: true,
      basketItems: items, basketPricingSummaryRows: rows, acceptedPolicyIds: accepted,
      loading: true, paymentMethodReadOnly: true, paymentProvider: 'card', paymentNote: 'Done',
      paymentStatusLabel: 'OK', paymentStatusTone: 'success', paymentTone: 'ready', basketTone: 'waiting',
      paymentMethod: () => null, basketTotalAmount: 10, basketCurrency: 'EUR', basketAddDisabled: true,
      showPromoCodeAction: true, appliedPromoCodeCount: 2, policyApprovalDisabled: true, footerMessage: 'Pay'
    });
    items.pop();
    rows.pop();
    accepted.pop();
    expect(store.presentation()).toMatchObject({
      mode: 'checkout-review', title: 'Order', subtitle: 'Trip', checkoutPhase: 'payment',
      hideSlotsPanel: true, hideSubEventsPanel: true, hidePaymentPanel: true, paymentProvider: 'card',
      basketItems: [{ id: 'first' }], basketPricingSummaryRows: [{ key: 'fee' }], acceptedPolicyIds: ['terms']
    });
    const live = { basketItems: () => items, acceptedPolicyIds: () => accepted, basketPricingSummaryRows: () => rows };
    store.updateCheckoutReviewPresentation(live);
    const actions = [{ id: 'join', label: 'Join' }];
    store.updateCheckoutReviewPhase('review', actions);
    actions.pop();
    expect(store.presentation()).toMatchObject({ ...live, checkoutPhase: 'review', footerItems: [{ id: 'join' }] });
    expect(store.sourceEvent()).toBe(record);
    expect(store.readOnly()).toBe(true);
    expect(opens).toHaveBeenCalledTimes(1);
  });
});
