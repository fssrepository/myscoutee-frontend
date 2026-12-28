import { signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixtureAutoDetect, TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DialogStore } from '@fssrepository/myscoutee-components';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import { EventsService } from '../../../shared/core/base/services/events/events.service';
import { WorkspaceDeploymentConfigurationService } from '../../../shared/core/base/services/platform/workspace-deployment-configuration.service';
import { PaymentAuthorizationService } from '../../../shared/core/base/services/payments/payment-authorization.service';
import type { ActivityEventRecord } from '../../../shared/core/contracts/common/activity.interface';
import { EventCheckoutDraftStore } from '../../../shared/ui/context/stores/event/event-checkout-draft.store';
import { EventCheckoutDialogStore } from '../../../shared/ui/context/stores/event/event-checkout-dialog.store';
import { EventCheckoutSlotPickerStore } from '../../../shared/ui/context/stores/event/event-checkout-slot-picker.store';
import { ActivitiesPopupStore } from '../../../shared/ui/context/stores/activity/activities-popup.store';
import { EventEditorPopupStore } from '../../../shared/ui/context/stores/event/event-editor-popup.store';
import { ActivityStore } from '../../../shared/ui/context/stores/activity/activity.store';
import { EventCheckoutPopupComponent } from './event-checkout-popup.component';

const start = '2030-07-12T12:00:00';
const end = '2030-07-12T14:00:00';
const price = { enabled: true, basePrice: 25, currency: 'EUR' };
const slot = { id: 'friday', startAtIso: start, endAtIso: end, capacityTotal: 10, acceptedMembers: 2, slotTemplateId: 'trip' };

function review() {
  const events = {
    peekKnownRecordById: vi.fn().mockReturnValue(null),
    loadInvitationContext: vi.fn().mockResolvedValue({ checkoutBasket: null }),
    loadCheckoutBasketByEvent: vi.fn().mockResolvedValue(null),
    validateCheckoutPromoCode: vi.fn()
  };
  const draft = { read: vi.fn().mockReturnValue(null), clear: vi.fn(), save: vi.fn() };
  const editor = {
    isOpen: vi.fn().mockReturnValue(false), presentation: vi.fn().mockReturnValue({ mode: 'checkout-review' }),
    openCheckoutReview: vi.fn(() => editor.isOpen.mockReturnValue(true)),
    updateCheckoutReviewPresentation: vi.fn(), updateCheckoutReviewPhase: vi.fn(),
    ensureEventEditorPopupLoaded: vi.fn().mockResolvedValue(undefined), close: vi.fn()
  };
  const provider = { paymentProviderId: vi.fn().mockReturnValue('stripe'), applyPaymentProviderChangeResponse: vi.fn() };
  const confirmation = { open: vi.fn(), clearWarningMessage: vi.fn() };
  const picker = { popup: signal(null), slotPickerPopupComponent: signal(null) };
  const submit = vi.fn();
  TestBed.configureTestingModule({ providers: [
    { provide: ComponentFixtureAutoDetect, useValue: false },
    EventCheckoutDialogStore,
    { provide: EventCheckoutDraftStore, useValue: draft },
    { provide: EventsService, useValue: events },
    { provide: EventCheckoutSlotPickerStore, useValue: picker },
    { provide: EventEditorPopupStore, useValue: editor },
    { provide: WorkspaceDeploymentConfigurationService, useValue: provider },
    { provide: DialogStore, useValue: confirmation },
    { provide: I18nService, useValue: { revision: signal(0), translate: (key: string) => key } },
    ...[ActivityStore, ActivitiesPopupStore, PaymentAuthorizationService].map(provide => ({ provide, useValue: {} }))
  ] });
  const store = TestBed.inject(EventCheckoutDialogStore);
  const fixture = TestBed.createComponent(EventCheckoutPopupComponent);
  const view = fixture.componentInstance as any;
  const open = (record: object = {}, config: object = {}) => store.open({
    userId: 'alice', mode: 'join', onSubmit: submit,
    record: { id: 'trip', title: 'Weekend', startAtIso: start, endAtIso: end, acceptedMembers: 1,
      capacityTotal: 8, timeframe: 'Friday', ...record } as ActivityEventRecord,
    ...config
  })!;
  const enter = (record?: object, config?: object) => {
    const dialog = open(record, config);
    view.initializeDialogState(dialog);
    return dialog;
  };
  return { view, fixture, events, draft, store, editor, provider, picker, confirmation, submit, open, enter };
}

afterEach(() => {
  TestBed.resetTestingModule();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('Booking review and the editor', () => {
  it('keeps the editor shell while loading and updates it with the event price once ready', async () => {
    const { view, fixture, editor, events, store, open } = review();
    const dialog = open({ pricing: price }, { loading: true });
    fixture.detectChanges();
    await Promise.resolve();
    expect(editor.openCheckoutReview).toHaveBeenCalledOnce();
    expect(editor.openCheckoutReview.mock.calls[0]).toMatchObject([
      { id: 'trip' }, { loading: true, footerItems: [], subtitle: 'Weekend' }
    ]);
    expect(events.loadInvitationContext).not.toHaveBeenCalled();
    store.update(dialog.id, { ...dialog, loading: false });
    fixture.detectChanges();
    await vi.waitFor(() => expect(view.checkoutReviewBodyLoading()).toBe(false));
    expect(events.loadInvitationContext).toHaveBeenCalledExactlyOnceWith('alice', 'trip');
    expect(editor.openCheckoutReview).toHaveBeenCalledOnce();
    const presentation = editor.updateCheckoutReviewPresentation.mock.lastCall![0];
    expect(presentation).toMatchObject({
      loading: false, basketTotalAmount: 25, basketCurrency: 'EUR', title: 'review.booking.and.pay'
    });
    expect(presentation.paymentProvider()).toBe('stripe');
    expect(presentation.paymentMethod()).toBeNull();
    expect(presentation.footerItems.at(-1)).toMatchObject({ id: 'checkout-confirm', disabled: false });
    store.close();
    fixture.detectChanges();
    expect(editor.close).toHaveBeenCalledOnce();
    expect(view.lineItems()).toEqual([]);
    expect(view.sectionTitle()).toBe('checkout');
  });

  it.each(['missing', 'offline'])('blocks confirmation when pricing is %s', async reason => {
    const { view, events, enter, editor } = review();
    const dialog = enter();
    if (reason === 'missing') events.loadInvitationContext.mockResolvedValue(null);
    else events.loadInvitationContext.mockRejectedValue(new Error('offline'));
    await view.openCheckoutReviewEditor(dialog);
    expect(view.errorMessage).toContain('Unable to load event pricing');
    expect(view.canContinue()).toBe(false);
    expect(view.checkoutReviewBodyLoading()).toBe(false);
    expect(editor.updateCheckoutReviewPresentation.mock.lastCall![0].footerItems.at(-1)).toMatchObject({
      disabled: true, progress: { state: 'error' }
    });
  });

  it('keeps a historical payment summary read-only when the basket lookup fails', async () => {
    const { view, events, enter, editor } = review();
    const dialog = enter({}, { readOnlySummary: true, paymentProvider: 'BARION', paymentStatusLabel: 'Paid' });
    events.loadCheckoutBasketByEvent.mockRejectedValue(new Error('offline'));
    await view.openCheckoutReviewEditor(dialog);
    const presentation = editor.updateCheckoutReviewPresentation.mock.lastCall![0];
    expect(events.loadInvitationContext).not.toHaveBeenCalled();
    expect(presentation).toMatchObject({ title: 'event.checkout.payment.summary', footerItems: [],
      paymentMethodReadOnly: true, paymentProvider: 'barion', paymentStatusLabel: 'Paid', showPromoCodeAction: false });
    expect(view.canContinue()).toBe(false);
    expect(presentation.policyApprovalDisabled()).toBe(true);
  });

  it('honors Escape opt-out and busy state and backs out of payment before dismissing the review', async () => {
    const { view, store, editor, enter } = review();
    const escape = () => {
      const event = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
      view.onEscapePressed(event);
      return event.defaultPrevented;
    };
    expect(escape()).toBe(false);
    enter({}, { allowEscapeClose: false });
    expect(escape()).toBe(false);
    const current = enter();
    await view.openCheckoutReviewEditor(current);
    view.busy = true;
    expect(escape()).toBe(false);
    view.close();
    expect(store.dialog()).toEqual(current);
    view.busy = false;
    view.paymentStep = true;
    expect(escape()).toBe(true);
    expect(view.paymentStep).toBe(false);
    expect(store.dialog()).toBeTruthy();
    expect(escape()).toBe(true);
    expect(store.dialog()).toBeNull();
    expect(editor.close).toHaveBeenCalledOnce();
  });
});

describe('Booking selections', () => {
  it('sorts slots by local day and time, pages within a day and ignores dates outside the calendar', () => {
    const { view, enter } = review();
    const firstDay = Array.from({ length: 11 }, (_, i) => ({
      ...slot, id: 'time-' + i, startAtIso: '2030-07-12T' + String(10 + i) + ':00:00'
    }));
    const secondDay = { ...slot, id: 'sat', startAtIso: '2030-07-13T10:00:00', endAtIso: '2030-07-13T11:00:00' };
    enter({ upcomingSlots: [...firstDay].reverse().concat(secondDay) });
    expect(view.availableSlotDateEntries()).toMatchObject([{ count: 11 }, { count: 1 }]);
    expect(view.slotCalendarFilter(null)).toBe(false);
    expect(view.slotPageSummary()).toBe('1-10 of 11');
    expect(view.pagedSlots()).toEqual(firstDay.slice(0, 10));
    view.previousSlotPage();
    view.nextSlotPage();
    view.nextSlotPage();
    expect(view.slotPageSummary()).toBe('11-11 of 11');
    view.onSlotDateChange(new Date(2030, 6, 14));
    expect(view.pagedSlots()).toEqual(firstDay.slice(10));
    view.previousSlotPage();
    expect(view.slotPageIndex).toBe(0);
    view.onSlotDateChange(new Date(2030, 6, 13, 16));
    expect(view.filteredSlots()).toEqual([secondDay]);
    expect(view.selectedSlotBadgeLabel()).toBe('Jul 13, 2030 · choose a slot');
    expect(view.canContinue()).toBe(false);
    view.toggleSlot('sat');
    expect(view.selectedSlotBadgeLabel()).toContain('10:00 AM - 11:00 AM');
    expect(view.buildBasketItemsFromCurrentSelection()).toMatchObject([{ slotSourceId: 'sat', selectedDateKey: '2030-07-13' }]);
    view.toggleSlot('sat');
    expect(view.selectedSlot()).toBeNull();
    view.onSlotDateChange(null);
    expect(view.filteredSlots()).toEqual(firstDay);
  });

  it('merges optional definitions with runtime counts and prefers the selected template', () => {
    const { view, enter } = review();
    const lunch = { id: 'lunch', name: 'Lunch', optional: true, location: 'Park', membersAccepted: 4, pricing: price };
    const tour = { id: 'tour', name: 'Tour', optional: true };
    const record = { subEvents: [lunch, { id: 'all', optional: false }] };
    enter(record);
    expect(view.optionalSubEvents()).toEqual([lunch]);
    enter({ ...record, upcomingSlots: [slot], subEventDefinitions: [{ ...tour, name: 'Default' }],
      slotTemplates: [{ id: 'trip', subEventDefinitions: [{ id: 'lunch', name: 'Picnic', optional: true }, tour] }] });
    expect(view.optionalSubEvents()).toMatchObject([{ name: 'Default' }]);
    view.toggleSlot('friday');
    expect(view.optionalSubEvents()).toMatchObject([
      { name: 'Picnic', location: 'Park', membersAccepted: 4, pricing: price }, { name: 'Tour', location: '', membersAccepted: 0 }
    ]);
    view.toggleOptionalSubEvent('lunch');
    expect(view.isSelectedOptionalSubEvent('lunch')).toBe(true);
    expect(view.buildBasketItemsFromCurrentSelection()).toMatchObject([{ amount: 0 }, { amount: 25, subEventId: 'lunch' }]);
    view.toggleOptionalSubEvent('lunch');
    expect(view.isSelectedOptionalSubEvent('lunch')).toBe(false);
  });

  it('restores valid policies and add-ons and lets users change only optional policies before payment', async () => {
    const { view, enter, draft, editor } = review();
    const policies = [{ id: 'required' }, { id: 'extra', required: false }];
    draft.read.mockReturnValue({ acceptedPolicyIds: ['extra', 'past'], optionalSubEventIds: ['one', 'past'] });
    const dialog = enter({ policiesEnabled: true, policies, subEvents: [{ id: 'one', optional: true, name: 'Club' }] });
    await view.openCheckoutReviewEditor(dialog);
    const shell = editor.updateCheckoutReviewPresentation.mock.lastCall![0];
    expect(shell.acceptedPolicyIds()).toEqual(['required', 'extra']);
    expect([...view.selectedOptionalSubEventIds]).toEqual(['one']);
    shell.onPolicyToggle('required');
    shell.onPolicyToggle('missing');
    shell.onPolicyToggle(' extra ');
    expect(shell.acceptedPolicyIds()).toEqual(['required']);
    expect(editor.updateCheckoutReviewPhase).toHaveBeenCalledOnce();
    view.paymentStep = true;
    expect(shell.policyApprovalDisabled()).toBe(true);
    shell.onPolicyToggle('extra');
    expect(view.isAcceptedPolicy('extra')).toBe(false);
    view.paymentStep = false;
    view.togglePolicy('extra');
    expect(view.isAcceptedPolicy('extra')).toBe(true);
  });
});

describe('Checkout pricing and discounts', () => {
  const discount = { id: 'public', code: 'SAVE', action: { kind: 'decrease_amount', value: 5 } };
  const promo = { ...price, audience: { enabled: true, promoCodes: [discount] } };

  it('discards server discounts when another event opens', async () => {
    const { view, open, fixture } = review();
    open({ pricing: promo });
    fixture.detectChanges();
    await vi.waitFor(() => expect(view.checkoutReviewBodyLoading()).toBe(false));
    view.addPromoCode({ valid: true, code: 'SAVE', promoCode: { ...discount, action: { ...discount.action, value: 10 } } });
    expect(view.totalAmount()).toBe(15);
    open({ id: 'other', pricing: promo });
    fixture.detectChanges();
    await vi.waitFor(() => expect(view.checkoutReviewBodyLoading()).toBe(false));
    expect(view.availableCheckoutPromoCodes()).toEqual([discount]);
    expect(view.appliedPromoCodes).toEqual([]);
    expect(view.totalAmount()).toBe(25);
  });

  it('uses the canonical validated code even if it is newer than the event details', async () => {
    const { view, enter, events, editor } = review();
    const dialog = enter({ pricing: promo });
    await view.openCheckoutReviewEditor(dialog);
    expect(view.availableCheckoutPromoCodes()).toMatchObject([{ code: 'SAVE' }]);
    editor.updateCheckoutReviewPresentation.mock.lastCall![0].onPromoCodeAction();
    expect(view.promoCodePopupOpen()).toBe(true);
    const definition = { id: 'member', code: 'VIP20', action: { kind: 'decrease_percent', value: 20 } };
    events.validateCheckoutPromoCode.mockResolvedValue({ valid: true, code: 'VIP20', promoCode: definition });
    expect(await view.validateCheckoutPromoCode(' ')).toBeNull();
    const result = await view.validateCheckoutPromoCode(' vip20 ');
    expect(events.validateCheckoutPromoCode).toHaveBeenCalledExactlyOnceWith({ sourceId: 'trip', code: 'VIP20' });
    view.addPromoCode(result);
    expect(view.appliedPromoCodes).toEqual(['VIP20']);
    expect(view.totalAmount()).toBe(20);
    expect(view.availableCheckoutPromoCodes()).toContainEqual(definition);
    view.closePromoCodePopup();
    expect(view.promoCodePopupOpen()).toBe(false);
  });

  it('updates both the promo picker and the basket when the server changes the discount', async () => {
    const { view, enter } = review();
    await view.openCheckoutReviewEditor(enter({ pricing: promo }));
    const replacement = { ...discount, action: { kind: 'decrease_amount', value: 7 } };
    view.addPromoCode({ code: 'save', valid: true, promoCode: replacement });
    expect(view.totalAmount()).toBe(18);
    expect(view.availableCheckoutPromoCodes()).toEqual([replacement]);
  });

  it('applies a code once to the main event, preserves optional charges and reverses the discount', () => {
    const { view, enter, draft } = review();
    enter({ pricing: promo, subEvents: [{ id: 'meal', name: 'Meal', optional: true, pricing: price }] });
    view.toggleOptionalSubEvent('meal');
    expect(view.totalAmount()).toBe(50);
    view.addPromoCode({ valid: false, code: 'SAVE' });
    view.addPromoCode({ valid: true, code: ' ' });
    view.addPromoCode({ valid: true, code: 'missing' });
    expect(view.appliedPromoCodes).toEqual([]);
    view.addPromoCode({ valid: true, code: ' save ' });
    view.addPromoCode({ valid: true, code: 'SAVE' });
    expect(view.appliedPromoCodes).toEqual(['SAVE']);
    expect(view.lineItems()).toMatchObject([{ amount: 20 }, { amount: 25 }]);
    expect(view.totalAmount()).toBe(45);
    expect(draft.clear).toHaveBeenCalledExactlyOnceWith('alice', 'trip');
    view.removePromoCode(' ');
    view.removePromoCode('unknown');
    view.removePromoCode(' save ');
    expect(view.appliedPromoCodes).toEqual([]);
    expect(view.totalAmount()).toBe(50);
  });

  it('applies matching demand and time rules in order, then caps, discounts and rounds the price', () => {
    const { view, enter } = review();
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2030, 6, 12, 10));
    const pricing = { ...promo, mode: 'hybrid', rounding: 'half', maxPrice: 40.2,
      demandRulesEnabled: true, demandRules: [
        { id: 'early', operator: 'lte', capacityFilledPercent: 50, action: { kind: 'increase_percent', value: 20 } },
        { id: 'late', operator: 'gte', capacityFilledPercent: 80, action: { kind: 'increase_percent', value: 50 } }
      ],
      timeRulesEnabled: true, timeRules: [
        { id: 'hours', trigger: 'hours_before_start', offsetValue: 1, action: { kind: 'increase_amount', value: 6 } },
        { id: 'day', trigger: 'days_before_start', offsetValue: 1, action: { kind: 'increase_amount', value: 5 } },
        { id: 'date', trigger: 'specific_date', specificDateStart: '2030-07-12', specificDateEnd: '2030-07-13',
          action: { kind: 'set_exact_price', value: 42 } }
      ]
    };
    const dialog = enter({ pricing });
    const result = view.resolvePricing(pricing, dialog.record, null, null, ['save', 'SAVE', 'missing']);
    expect(result.amount).toBe(35);
    expect(result.rows).toMatchObject([
      { key: 'base', amount: 25 }, { key: 'demand:early', amount: 5, detail: '+20%' },
      { key: 'time:day', amount: 5, detail: '+5' }, { key: 'time:date', amount: 7, detail: 'Set to 42' },
      { key: 'max-price', amount: -1.8 }, { key: 'promo:public', amount: -5 }, { key: 'rounding', amount: -0.2 }
    ]);
  });

  it('uses slot-specific prices and rules only for the selected template', () => {
    const { view, enter } = review();
    const pricing = { ...price, mode: 'demand-based', slotPricingEnabled: true,
      slotOverrides: [{ id: 'p', slotId: 'trip', price: 19, currency: 'EUR' }],
      demandRulesEnabled: true, demandRules: [
        { id: 'weekend', operator: 'gte', capacityFilledPercent: 0, appliesTo: 'selected_slots',
          slotIds: ['trip'], action: { kind: 'decrease_percent', value: 10 } }
      ] };
    const { record } = enter({ pricing, slotTemplates: [{ id: 'trip', startAt: start }, { id: 'other' }] });
    expect(view.resolvePricing(pricing, record, 'trip', slot)).toMatchObject({ amount: 17.1, rows: [
      { key: 'base:trip', label: 'Slot base price', amount: 19 }, { detail: '-10%', amount: -1.9 }
    ] });
    expect(view.resolvePricing(pricing, record, 'other', null).amount).toBe(25);
    expect(view.resolvePricing(pricing, record, null, null).amount).toBe(25);
  });

  it('respects the VIP invitation discount, price floor and whole-unit rounding', () => {
    const { view, enter } = review();
    const offer = { ...price, minPrice: 16.8, rounding: 'whole',
      audience: { enabled: true, vipPrice: 20, inviteOnlyDiscountPercent: 25 } };
    const { record } = enter({ pricing: price }, { mode: 'invitation' });
    view.vipPricingOffer.set(offer);
    expect(view.resolvePricing(price, record, null, null, [], true)).toMatchObject({
      amount: 17, rows: [{ label: 'VIP price', amount: 20 }, { key: 'invitation', amount: -5 },
        { key: 'min-price', amount: 1.8 }, { key: 'rounding', amount: 0.2 }]
    });
    expect(view.resolvePricing(price, record, null, null).amount).toBe(25);
    expect(view.sectionTitle()).toBe('accept.invitation.and.pay');
  });
});

describe('Cancellation preview', () => {
  it('chooses the nearest remaining deadline, including an exact cut-off, then expires it', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2030, 5, 12, 12));
    const { view, enter } = review();
    const rules = [
      { id: 'last', offsetUnit: 'hours', offsetValue: 1, refundKind: 'none' },
      { id: 'early', offsetUnit: 'months', offsetValue: 1, refundKind: 'full' },
      { id: 'mid', offsetUnit: 'weeks', offsetValue: 1, refundKind: 'percent', refundValue: 50 },
      { id: 'late', offsetUnit: 'days', offsetValue: 1, refundKind: 'fixed_amount', refundValue: 3.25 }
    ];
    enter({ pricing: { ...price, cancellationPolicy: { enabled: true, rules } } });
    expect(view.showCancellationPolicyCard()).toBe(true);
    expect(view.cancellationRules()).toHaveLength(4);
    expect(view.cancellationPreview()).toMatchObject({ refundAmount: 25, note: 'full.refund when cancelled at least 1 month before start.' });
    vi.setSystemTime(new Date(2030, 6, 1));
    expect(view.cancellationPreview()).toMatchObject({ refundAmount: 12.5, note: '50% refund when cancelled at least 1 week before start.' });
    vi.setSystemTime(new Date(2030, 6, 10));
    expect(view.cancellationPreview().refundAmount).toBe(3.25);
    vi.setSystemTime(new Date(2030, 6, 12, 11));
    expect(view.cancellationPreview()).toMatchObject({ refundAmount: 0, note: 'no.refund when cancelled at least 1 hour before start.' });
    vi.setSystemTime(new Date(2030, 6, 12, 11, 1));
    expect(view.cancellationPreview().note).toContain('inside the last reimbursement window');
    for (const rule of rules) {
      expect(view.cancellationRuleWindowLabel({ ...rule, offsetValue: 2 })).toBe('2 ' + rule.offsetUnit + ' before start');
    }
  });

  it('hides cancellation estimates for free bookings and paid events without rules', () => {
    const { view, enter } = review();
    expect(view.cancellationPreview()).toBeNull();
    expect(view.cancellationRules()).toEqual([]);
    for (const record of [{}, { pricing: price }]) {
      enter(record);
      expect(view.showCancellationPolicyCard()).toBe(false);
      expect(view.cancellationPreview()).toBeNull();
    }
  });
});

describe('Booking confirmation', () => {
  function booking() {
    const current = review();
    const { view } = current;
    const pay = view.eventsService.payEventCheckout = vi.fn();
    const sync = view.activitiesStore.emitActivityEventSync = vi.fn();
    const members = view.activityStore.emitActivityMembersSync = vi.fn();
    const counters = view.activityStore.patchUserCounterDeltas = vi.fn();
    const payment = Object.assign(view.paymentAuthorization, {
      openProviderWindow: vi.fn().mockReturnValue({ name: 'test' }), closeProviderWindow: vi.fn(),
      completeCustomerAction: vi.fn().mockResolvedValue(undefined)
    });
    const result = { sourceId: 'trip', membershipStatus: 'accepted', acceptedMembers: 2, pendingMembers: 1, capacityTotal: 8 };
    return { ...current, pay, sync, members, counters, payment, result };
  }

  it('submits the physical basket for an approval request and saves its pending state', async () => {
    const { view, enter, submit, store, draft, pay } = booking();
    enter({ pricing: price }, { requiresApprovalBeforePayment: true });
    expect(view.sectionTitle()).toBe('review.join.request');
    expect(view.pendingNoticeTitle()).toBe('approval.required');
    await view.submit();
    expect(submit).toHaveBeenCalledWith(expect.objectContaining({
      pendingReason: 'approval', bookingConfirmed: false, checkoutState: 'approval-pending',
      basketItems: [expect.objectContaining({ sourceId: 'trip', status: 'approval-pending', amount: 25 })]
    }));
    expect(draft.save).toHaveBeenCalledWith(expect.objectContaining({ checkoutState: 'approval-pending', pendingReason: 'approval' }));
    expect(store.dialog()).toBeNull();
    expect(pay).not.toHaveBeenCalled();
  });

  it('keeps the waiting list review open for a full event and never charges', async () => {
    const { view, enter, submit, store, pay } = booking();
    enter({ full: true, pricing: price });
    expect(view.sectionTitle()).toBe('join.waiting.list');
    expect(view.pendingNoticeTitle()).toBe('waiting.list');
    await view.submit();
    expect(submit).toHaveBeenCalledWith(expect.objectContaining({
      checkoutState: 'waiting', pendingReason: 'waitlist', bookingConfirmed: false
    }));
    expect(store.dialog()).toBeTruthy();
    expect(view.paymentStep).toBe(false);
    expect(pay).not.toHaveBeenCalled();
  });

  it('blocks a stale selection when the cached record has just filled up', async () => {
    const { view, enter, events, confirmation, submit } = booking();
    enter();
    events.peekKnownRecordById.mockReturnValue({ full: true });
    expect(view.continueLabel()).toBe('status.unavailable');
    expect(view.checkoutFooterMenuItems().at(-1)).toMatchObject({ disabled: true, palette: 'neutral' });
    view.onCheckoutActionMenuSelect({ id: 'checkout-confirm' });
    await view.submit();
    expect(confirmation.open).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
  });

  it('moves from a priced booking to card selection and supports going back before payment', async () => {
    const { view, enter, submit, editor, draft, confirmation, pay } = booking();
    const dialog = enter({ pricing: price });
    await view.openCheckoutReviewEditor(dialog);
    view.onCheckoutActionMenuSelect({ id: 'checkout-confirm' });
    const request = confirmation.open.mock.lastCall![0];
    expect(request.title).toBe('event.checkout.join.confirm.title');
    await request.onConfirm();
    expect(submit).toHaveBeenCalledWith(expect.objectContaining({ checkoutState: 'confirmed', bookingConfirmed: false, totalAmount: 25 }));
    expect(draft.save).toHaveBeenCalledWith(expect.objectContaining({ totalAmount: 25, currency: 'EUR' }));
    expect(view.paymentStep).toBe(true);
    expect(view.canContinue()).toBe(false);
    const presentation = editor.updateCheckoutReviewPresentation.mock.lastCall![0];
    presentation.onPaymentMethodChange({ id: 'old', provider: 'barion' });
    expect(view.canContinue()).toBe(false);
    presentation.onPaymentMethodChange({ id: 'card', provider: 'STRIPE' });
    expect(presentation.paymentMethod().id).toBe('card');
    expect(view.canContinue()).toBe(true);
    expect(view.continueLabel()).toBe('payment');
    view.onCheckoutActionMenuSelect({ id: 'checkout-secondary' });
    expect(view.paymentStep).toBe(false);
    expect(pay).not.toHaveBeenCalled();
  });

  it('confirms a cash booking without a provider window and clears the draft only on success', async () => {
    const { view, enter, provider, submit, pay, payment, draft, store } = booking();
    provider.paymentProviderId.mockReturnValue('');
    enter({ pricing: price });
    await view.submit();
    expect(view.continueLabel()).toBe('event.editor.payment.cash.confirm');
    expect(view.canContinue()).toBe(true);
    submit.mockRejectedValueOnce(new Error('Please retry'));
    await expect(view.submit()).rejects.toThrow('Please retry');
    expect(view.busy).toBe(false);
    expect(draft.clear).not.toHaveBeenCalled();
    expect(store.dialog()).toBeTruthy();
    await view.submit();
    expect(submit).toHaveBeenLastCalledWith(expect.objectContaining({
      bookingConfirmed: true, pendingReason: null, checkoutState: 'confirmed', totalAmount: 25
    }));
    expect(pay).not.toHaveBeenCalled();
    expect(payment.openProviderWindow).not.toHaveBeenCalled();
    expect(draft.clear).toHaveBeenCalledWith('alice', 'trip');
    expect(store.dialog()).toBeNull();
  });

  it('reuses the payment session after authorization and synchronizes membership exactly once', async () => {
    const { view, enter, pay, payment, counters, sync, members, result, store } = booking();
    enter({ pricing: price, acceptedMemberUserIds: ['bob', ' bob ', ''], pendingMemberUserIds: ['alice', 'sam'],
      pendingRequestMemberUserIds: ['alice'], invitedMemberUserIds: ['alice', 'other'] },
      { paymentMethod: { id: 'card', provider: 'stripe' } });
    await view.submit();
    pay.mockResolvedValueOnce({ membershipStatus: 'payment_pending', paymentSessionId: 'session', paymentUrl: 'https://example.test/authorize' })
      .mockResolvedValueOnce({ ...result, counterDelta: { events: 1 } });
    await view.submit();
    expect(pay).toHaveBeenCalledTimes(2);
    expect(pay).toHaveBeenLastCalledWith(expect.objectContaining({ checkoutSessionId: 'session' }), 'stripe');
    expect(payment.completeCustomerAction).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'session', status: 'requires_action' }), 'alice', 'trip', { name: 'test' });
    expect(payment.closeProviderWindow).toHaveBeenCalledExactlyOnceWith({ name: 'test' });
    expect(counters).toHaveBeenCalledExactlyOnceWith('alice', { events: 1 }, null);
    expect(sync).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      id: 'trip', acceptedMemberUserIds: ['bob', 'alice'], pendingMemberUserIds: ['sam'],
      invitedMemberUserIds: ['other'], pendingRequestMemberUserIds: [], checkoutResultState: 'succeeded'
    }));
    expect(members).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      id: 'trip', acceptedMemberDelta: 1, pendingMemberDelta: 0, checkoutResultState: 'succeeded'
    }));
    expect(store.dialog()).toBeNull();
  });

  it.each(['barion', 'stripe', 'other', ''])('explains a provider switch to "%s" without clearing a booking', async next => {
    const { view, enter, provider, pay, payment, confirmation, store, sync } = booking();
    enter();
    provider.applyPaymentProviderChangeResponse.mockImplementation(() => {
      provider.paymentProviderId.mockReturnValue(next);
      return true;
    });
    pay.mockRejectedValueOnce(new HttpErrorResponse({ status: 409, error: { message: 'Provider changed' } }));
    await expect(view.submit()).rejects.toThrow(next ? /Select a compatible card/ : /Cash only/);
    expect(view.errorMessage.toLowerCase()).toContain(next || 'cash');
    expect(confirmation.clearWarningMessage).toHaveBeenCalledOnce();
    expect(payment.closeProviderWindow).toHaveBeenCalledWith(null);
    expect(store.dialog()).toBeTruthy();
    expect(sync).not.toHaveBeenCalled();
  });

  it('closes the window and leaves the review open if authorization is rejected', async () => {
    const { view, enter, pay, payment, sync, store } = booking();
    enter();
    pay.mockResolvedValueOnce({ membershipStatus: 'payment_pending', paymentSessionId: 'session' });
    payment.completeCustomerAction.mockRejectedValueOnce(new Error('Cancelled'));
    await expect(view.submit()).rejects.toThrow('Cancelled');
    expect(pay).toHaveBeenCalledOnce();
    expect(view.busy).toBe(false);
    expect(sync).not.toHaveBeenCalled();
    expect(payment.closeProviderWindow).toHaveBeenCalledExactlyOnceWith({ name: 'test' });
    expect(store.dialog()).toBeTruthy();
  });
});

describe('Basket editing and cancellation', () => {
  const item = { id: 'event:trip:friday', sourceId: 'trip', slotSourceId: 'friday', slotTemplateId: 'trip',
    selectedDateKey: '2030-07-12', label: 'Weekend', kind: 'event', amount: 25, quantity: 1, currency: 'EUR',
    status: 'draft', resultState: 'pending', pricingSummaryRows: [], expiresAtIso: '2030-07-12T08:00:00Z' };
  const meal = { ...item, id: 'subevent:meal:friday', kind: 'sub_event', subEventId: 'meal', label: 'Meal', amount: 5 };
  const other = { ...item, id: 'event:trip:sat', slotSourceId: 'sat', selectedDateKey: '2030-07-13' };
  const record = {
    pricing: price, subEvents: [{ id: 'meal', name: 'Meal', optional: true, pricing: { ...price, basePrice: 5 } }],
    upcomingSlots: [slot, { ...slot, id: 'sat', startAtIso: '2030-07-13T12:00:00' }]
  };
  function basketReview() {
    const current = review();
    const { view } = current;
    const save = view.eventsService.saveCheckoutBasket = vi.fn().mockResolvedValue(null);
    const leave = view.eventsService.leaveEvent = vi.fn();
    const removal = view.activitiesStore.emitActivityEventRemoval = vi.fn();
    const members = view.activityStore.emitActivityMembersSync = vi.fn();
    const counters = view.activityStore.patchUserCounterDeltas = vi.fn();
    const choose = view.eventCheckoutSlotPickerStore.open = vi.fn();
    view.eventCheckoutSlotPickerStore.ensureSlotPickerPopupLoaded = vi.fn().mockResolvedValue(undefined);
    const cancel = () => view.onCheckoutActionMenuSelect({ id: 'checkout-cancel-lifecycle' });
    return { ...current, save, leave, removal, members, counters, choose, cancel };
  }

  it('passes the current date to the picker and groups an optional charge under its slot', async () => {
    const { view, enter, choose, draft, editor } = basketReview();
    await view.openCheckoutReviewEditor(enter(record));
    const shell = editor.updateCheckoutReviewPresentation.mock.lastCall![0];
    view.busy = true;
    await shell.onBasketAdd();
    expect(choose).not.toHaveBeenCalled();
    view.busy = false;
    await shell.onBasketAdd();
    const options = choose.mock.lastCall![0];
    expect(options).toMatchObject({ userId: 'alice', selectedDateKey: '2030-07-12', checkoutBasket: null });
    options.onSave(null, [item, meal, other]);
    expect(view.selectedSlot().id).toBe('friday');
    expect(view.isSelectedOptionalSubEvent('meal')).toBe(true);
    expect(view.totalAmount()).toBe(55);
    expect(editor.updateCheckoutReviewPresentation.mock.lastCall![0].basketItems).toMatchObject([
      { id: item.id, amount: 30, detail: 'Optional: Meal' }, { id: other.id, amount: 25, detail: null }
    ]);
    expect(draft.save).toHaveBeenLastCalledWith(expect.objectContaining({
      optionalSubEventIds: ['meal'], selectedDateKey: '2030-07-12', totalAmount: 55, basketChanged: false
    }));
    expect(view.canContinue()).toBe(true);
  });

  it('removes a whole slot group and leaves a dated empty draft when deleting the last slot', async () => {
    const { view, enter, save, confirmation, draft, editor } = basketReview();
    await view.openCheckoutReviewEditor(enter(record));
    view.applyCheckoutSlotPickerSave(null, [item, meal, other]);
    const shell = editor.updateCheckoutReviewPresentation.mock.lastCall![0];
    const click = (id: string, action = 'remove') => shell.onBasketItemMenuSelect({ id }, {
      id: action, sourceEvent: new Event('click', { cancelable: true })
    });
    click(' ');
    click('missing');
    click(item.id, 'other');
    expect(confirmation.open).not.toHaveBeenCalled();
    click(item.id);
    expect(save).not.toHaveBeenCalled();
    const removal = confirmation.open.mock.lastCall![0];
    expect(removal).toMatchObject({ title: 'confirmation.remove.checkout.item', confirmLabel: 'remove' });
    await removal.onConfirm();
    expect(save.mock.calls[0][0].basketItems).toMatchObject([{ id: other.id }]);
    expect(save.mock.calls[0][0].optionalSubEventIds).toEqual([]);
    expect(draft.save).toHaveBeenLastCalledWith(expect.objectContaining({
      optionalSubEventIds: [], selectedDateKey: '2030-07-13', slotSourceId: 'sat'
    }));
    expect(view.totalAmount()).toBe(25);
    expect(view.selectedSlotSourceId).toBe('sat');
    expect(editor.updateCheckoutReviewPresentation.mock.lastCall![0].basketItems).toMatchObject([{ id: other.id }]);
    click(other.id);
    await confirmation.open.mock.lastCall![0].onConfirm();
    expect(view.totalAmount()).toBe(0);
    expect(view.selectedSlotSourceId).toBeNull();
    expect(view.isSelectedOptionalSubEvent('meal')).toBe(false);
    expect(draft.save).toHaveBeenLastCalledWith(expect.objectContaining({
      sourceId: 'trip', basketItems: [], totalAmount: 0, selectedDateKey: '2030-07-13'
    }));
  });

  it('discards late picker loads, picker results and basket removals after changing events', async () => {
    const { view, enter, choose, save, draft } = basketReview();
    enter(record);
    const opening = view.addCheckoutBasketSlot();
    enter({ id: 'new' });
    await opening;
    expect(choose).not.toHaveBeenCalled();
    enter(record);
    await view.addCheckoutBasketSlot();
    const picker = choose.mock.lastCall![0];
    picker.onSave(null, [item, meal]);
    save.mockResolvedValueOnce({ items: [other], totalAmount: 25 });
    const removing = view.removeCheckoutBasketItem(item.id);
    enter({ id: 'new', pricing: { ...price, basePrice: 42 } });
    draft.save.mockClear();
    picker.onSave(null, [other]);
    await removing;
    expect(view.totalAmount()).toBe(42);
    expect(view.selectedSlotSourceId).toBeNull();
    expect(draft.save).not.toHaveBeenCalled();
  });

  it('keeps an optional selection when it also belongs to the remaining slot', async () => {
    const { view, enter, save } = basketReview();
    enter(record);
    const secondMeal = { ...meal, slotSourceId: 'sat', id: 'subevent:meal:sat', selectedDateKey: other.selectedDateKey };
    view.applyCheckoutSlotPickerSave(null, [item, meal, other, secondMeal]);
    await view.removeCheckoutBasketItem(item.id);
    expect(save.mock.calls[0][0].optionalSubEventIds).toEqual(['meal']);
    expect(view.totalAmount()).toBe(30);
    await view.removeCheckoutBasketItem(other.id);
    expect(save.mock.calls[1][0].optionalSubEventIds).toEqual([]);
  });

  it.each([
    ['waiting', 'Leave waitlist', 'amber'], ['approval-pending', 'Cancel request', 'orange'],
    ['approved', 'Cancel request', 'orange'], ['pay', 'Cancel payment', 'danger']
  ])('describes the consequence of removing a %s item before any write', (status, confirmLabel, confirmPalette) => {
    const { view, enter, confirmation, save } = basketReview();
    enter(record);
    view.checkoutBasket = { items: [{ ...item, status }] };
    view.requestRemoveCheckoutBasketItem(item.id);
    expect(confirmation.open.mock.lastCall![0]).toMatchObject({ confirmLabel, confirmPalette, warningMessage: expect.any(String) });
    expect(save).not.toHaveBeenCalled();
  });

  it('cancels a draft through basket persistence without touching membership', async () => {
    const { enter, cancel, save, leave, confirmation, store, draft } = basketReview();
    draft.read.mockReturnValue({ checkoutState: 'draft' });
    enter({ pricing: price });
    cancel();
    const prompt = confirmation.open.mock.lastCall![0];
    expect(prompt.warningMessage).toContain('draft');
    await prompt.onConfirm();
    expect(save).toHaveBeenCalledWith(expect.objectContaining({
      checkoutState: 'cancelled', basketItems: [expect.objectContaining({ resultState: 'deleted' })]
    }));
    expect(leave).not.toHaveBeenCalled();
    expect(draft.clear).toHaveBeenCalledExactlyOnceWith('alice', 'trip');
    expect(store.dialog()).toBeNull();
  });

  it.each([
    ['waiting', 'waitlist', 'Leave waitlist'], ['approval-pending', 'approval', 'Cancel request']
  ])('removes only pending membership on cancellation of a %s booking', async (checkoutState, pendingReason, label) => {
    const { view, enter, cancel, leave, confirmation, store, draft, counters, members, removal } = basketReview();
    draft.read.mockReturnValue({ checkoutState, pendingReason });
    enter({ pricing: price });
    expect(view.canContinue()).toBe(false);
    expect(view.checkoutFooterMenuItems()[0]).toMatchObject({ id: 'checkout-cancel-lifecycle', label });
    leave.mockResolvedValueOnce({ changed: true, sourceId: 'trip', membershipStatus: 'removed', acceptedMembers: 2,
      pendingMembers: 0, capacityTotal: 8, counterDelta: { pending: -1 } });
    cancel();
    await confirmation.open.mock.lastCall![0].onConfirm();
    expect(leave).toHaveBeenCalledWith('alice', 'trip', expect.objectContaining({
      removeMembershipOnly: true, checkoutState: 'cancelled', checkoutResultState: 'deleted'
    }));
    expect(members).toHaveBeenCalledWith(expect.objectContaining({
      id: 'trip', acceptedMemberDelta: 0, pendingMemberDelta: -1, viewerMembershipRemoved: true
    }));
    expect(counters).toHaveBeenCalledWith('alice', { pending: -1 }, null);
    expect(removal).toHaveBeenCalledWith('trip');
    expect(store.dialog()).toBeNull();
  });

  it('keeps state after failed cancellation and skips duplicate counter changes when a retry was already applied', async () => {
    const { view, enter, cancel, leave, confirmation, store, draft, counters } = basketReview();
    enter({ pricing: price });
    view.checkoutSessionId = 'payment';
    leave.mockResolvedValueOnce(null).mockResolvedValueOnce({ changed: false, reason: 'failed' })
      .mockResolvedValueOnce({ membershipStatus: 'unchanged' })
      .mockResolvedValueOnce({ changed: false, reason: 'already-applied', membershipStatus: 'removed' });
    cancel();
    const prompt = confirmation.open.mock.lastCall![0];
    expect(prompt.confirmLabel).toBe('Cancel payment');
    for (let i = 0; i < 3; i++) await expect(prompt.onConfirm()).rejects.toThrow('Unable to leave event');
    expect(store.dialog()).toBeTruthy();
    expect(draft.clear).not.toHaveBeenCalled();
    await prompt.onConfirm();
    expect(counters).not.toHaveBeenCalled();
    expect(store.dialog()).toBeNull();
  });

  it('restores a saved slot, ignores deleted items and requires review for a changed draft', async () => {
    const { view, enter, draft, save, submit } = basketReview();
    draft.read.mockReturnValue({
      checkoutState: 'confirmed', basketChanged: true, checkoutSessionId: 'old', slotSourceId: slot.id,
      selectedDateKey: item.selectedDateKey, basketItems: [item, { ...other, resultState: 'deleted' }],
      pricingSummaryRows: [], lineItems: [item], totalAmount: 25, currency: 'EUR'
    });
    enter(record);
    expect(view.selectedSlot().id).toBe(slot.id);
    expect(view.paymentStep).toBe(false);
    expect(view.continueLabel()).toBe('update');
    expect(view.checkoutBasketItems()).toHaveLength(1);
    expect(view.checkoutBasketSurfaceTone()).toBe('changed');
    await view.submit();
    expect(save).toHaveBeenCalledWith(expect.objectContaining({
      checkoutState: 'confirmed', basketItems: [expect.objectContaining({ id: item.id })]
    }));
    expect(draft.save).toHaveBeenCalledWith(expect.objectContaining({ basketChanged: false, checkoutSessionId: null }));
    expect(submit).not.toHaveBeenCalled();
  });

  it('reopens the saved payment step and reprices an active basket but keeps historical totals fixed', async () => {
    const { view, enter } = basketReview();
    const basket = {
      status: 'confirmed', items: [{ ...item, amount: 19 }], totalAmount: 19, currency: 'EUR',
      lineItems: [{ ...item, amount: 19 }], pricingSummaryRows: [], selectedDateKey: '2030-07-12',
      checkoutSessionId: 'old', slotSourceId: slot.id, appliedPromoCodes: []
    };
    await view.openCheckoutReviewEditor(enter(record, { preloadedCheckoutBasket: basket }));
    expect(view.paymentStep).toBe(true);
    expect(view.totalAmount()).toBe(25);
    expect(view.selectedSlotSourceId).toBe('friday');
    expect(basket.items[0].amount).toBe(19);
    await view.openCheckoutReviewEditor(enter(record, { readOnlySummary: true, preloadedCheckoutBasket: {
      ...basket, items: [{ ...item, resultState: 'succeeded', amount: 19 }, { ...other, resultState: 'deleted' }]
    } }));
    expect(view.totalAmount()).toBe(19);
    expect(view.checkoutBasketItems()).toMatchObject([{ id: item.id, amount: 19 }]);
  });
});

describe('Returning to a checkout in progress', () => {
  it('restores a confirmed payment and reopens its details without submitting an unchanged selection again', async () => {
    const { view, enter, submit, draft, confirmation } = review();
    draft.read.mockReturnValue({ checkoutState: 'confirmed' });
    enter({ pricing: price });
    expect(view.continueLabel()).toBe('continue');
    expect(view.busyLabel()).toBe('continuing');
    view.requestCheckoutConfirm();
    expect(view.paymentStep).toBe(true);
    expect(view.paymentDisabled()).toBe(true);
    expect(submit).not.toHaveBeenCalled();
    expect(confirmation.open).not.toHaveBeenCalled();
  });

  it.each([false, true])('saves edits before returning to payment, with request failure %s', async fail => {
    const { view, enter, submit, draft } = review();
    draft.read.mockReturnValue({ checkoutState: 'confirmed' });
    enter({ pricing: price, subEvents: [{ id: 'walk', name: 'Walk', optional: true, pricing: price }] });
    view.toggleOptionalSubEvent('walk');
    expect(view.continueLabel()).toBe('update');
    expect(view.busyLabel()).toBe('updating');
    if (fail) submit.mockRejectedValueOnce(new Error('Retry update'));
    await view.continuePaymentReviewCheckout();
    expect(submit).toHaveBeenCalledWith(expect.objectContaining({
      optionalSubEventIds: ['walk'], bookingConfirmed: true, checkoutState: 'confirmed', totalAmount: 50
    }));
    expect(view.paymentStep).toBe(!fail);
    expect(view.busy).toBe(false);
    expect(view.errorMessage).toBe(fail ? 'Retry update' : '');
    expect(draft.save).toHaveBeenCalledTimes(fail ? 0 : 1);
  });

  it('avoids implicit waitlist items and accepts an explicit slot only when it is available', async () => {
    const { view, enter } = review();
    const dialog = enter({ pricing: price }, { pendingReason: 'waitlist' });
    const main = { kind: 'event', sourceId: dialog.record.id, id: 'event:trip:main' };
    view.applyRuntimeCheckoutBasket(dialog, { items: [main] });
    expect(view.checkoutBasketItems()).toEqual([]);
    expect(view.lineItems()).toMatchObject([{ kind: 'event', amount: 25 }]);
    expect(view.pendingNoticeText()).toContain('wait request');
    const full = { ...slot, acceptedMembers: 10 };
    enter({ upcomingSlots: [full, { ...slot, id: 'open' }] });
    view.toggleSlot(full.id);
    expect(view.isWaitingListSelection()).toBe(true);
    expect(view.slotCapacityLabel(full)).toBe('10 / 10 · full');
    view.toggleSlot('open');
    expect(view.isWaitingListSelection()).toBe(false);
    expect(view.slotCapacityLabel(slot)).toBe('2 / 10');
    expect(view.pendingNoticeText()).toContain('admin approves');
  });

  it('retains the original pending membership when updating items and preserves it on a failed join', async () => {
    const { view, enter, draft, submit, store } = review();
    draft.read.mockReturnValue({ checkoutState: 'approval-pending', pendingReason: 'approval' });
    enter({ pricing: price, policiesEnabled: true, policies: [{ id: 'optional', required: false }] });
    expect(view.canContinue()).toBe(false);
    expect(view.continueLabel()).toBe('event.editor.checkout.waiting.approval');
    expect(view.busyLabel()).toBe('continuing');
    view.togglePolicy('optional');
    expect(view.canContinue()).toBe(true);
    expect(view.continueLabel()).toBe('update');
    expect(view.busyLabel()).toBe('updating');
    submit.mockRejectedValueOnce(new Error('Try later'));
    await expect(view.submit()).rejects.toThrow('Try later');
    expect(submit).toHaveBeenCalledWith(expect.objectContaining({
      pendingReason: 'approval', checkoutState: 'approval-pending', acceptedPolicyIds: ['optional']
    }));
    expect(view.busy).toBe(false);
    expect(store.dialog()).toBeTruthy();
    expect(draft.clear).not.toHaveBeenCalled();
  });

  it('shows a session conflict without retrying payment and restores the details phase', async () => {
    const { view, enter, submit, store } = review();
    enter({ pricing: price });
    submit.mockRejectedValueOnce(new HttpErrorResponse({ status: 409, error: { message: 'Payment session expired' } }));
    await expect(view.submit()).rejects.toThrow('Checkout details changed. A fresh payment session is needed.');
    expect(view.paymentStep).toBe(false);
    expect(view.busy).toBe(false);
    expect(store.dialog()).toBeTruthy();
    expect(submit).toHaveBeenCalledOnce();
  });

  it('does not close a busy editor, then accepts the editor close and ignores repeated notifications', async () => {
    const { view, enter, editor, store } = review();
    await view.openCheckoutReviewEditor(enter());
    const presentation = editor.updateCheckoutReviewPresentation.mock.lastCall![0];
    view.busy = true;
    presentation.onClose();
    expect(store.dialog()).toBeTruthy();
    view.busy = false;
    presentation.onClose();
    presentation.onClose();
    expect(editor.close).toHaveBeenCalledOnce();
    expect(store.dialog()).toBeNull();
    expect(view.continueLabel()).toBe('continue');
    expect(view.busyLabel()).toBe('working');
    expect(view.availableCheckoutPromoCodes()).toEqual([]);
    expect(view.slotPageSummary()).toBe('No slots');
    expect(view.selectedSlotBadgeLabel()).toBe('Choose a slot');
    expect(view.currency()).toBe('USD');
    expect(view.totalAmount()).toBe(0);
  });

  it('offers the supported confirmation action for cash and card providers', async () => {
    const { view, enter, provider, confirmation } = review();
    enter({ pricing: price }, { paymentMethod: { id: 'card', provider: 'stripe' } });
    await view.submit();
    for (const [id, label, busy, warning] of [
      ['stripe', 'payment', 'event.checkout.paying', 'event.checkout.payment.confirm.message'],
      ['', 'event.editor.payment.cash.confirm', 'event.editor.payment.cash.confirming', 'event.editor.payment.cash.confirm.warning']
    ]) {
      provider.paymentProviderId.mockReturnValue(id);
      view.requestCheckoutConfirm();
      expect(confirmation.open.mock.lastCall![0]).toMatchObject({
        title: 'event.checkout.payment.confirm.title', confirmLabel: label, busyConfirmLabel: busy, warningMessage: warning
      });
    }
  });

  it('prevents a late summary or pricing failure from replacing a newly opened event', async () => {
    const { view, enter, events } = review();
    events.loadCheckoutBasketByEvent.mockImplementation(async () => {
      enter({ id: 'second', pricing: price });
      return null;
    });
    await view.openCheckoutReviewEditor(enter({}, { readOnlySummary: true }));
    expect(view.totalAmount()).toBe(25);
    events.loadInvitationContext.mockImplementation(async () => {
      enter({ id: 'third' });
      throw new Error('offline');
    });
    await view.openCheckoutReviewEditor(enter());
    expect(view.errorMessage).toBe('');
    expect(view.dialog().record.id).toBe('third');
  });
});
