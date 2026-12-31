import { signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixtureAutoDetect, TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PricingBuilder } from '../../../shared/core/base/builders/payments/pricing.builder';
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
    { provide: I18nService, useValue: { revision: signal(0), currentLanguage: () => 'en', translate: (key: string) => key } },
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
  it.each(['close', 'footer', 'card'])('ignores a stale editor %s callback after a new booking opens', async action => {
    const { view, enter, editor, store } = review();
    await view.openCheckoutReviewEditor(enter({ pricing: price }));
    const previous = editor.updateCheckoutReviewPresentation.mock.lastCall![0];
    const current = enter({ id: 'later', pricing: price }, { paymentMethod: { id: 'new', provider: 'stripe' } });
    await view.openCheckoutReviewEditor(current);
    if (action === 'close') previous.onClose();
    if (action === 'footer') previous.onFooterItemSelect({ id: 'checkout-secondary' });
    if (action === 'card') previous.onPaymentMethodChange({ id: 'old', provider: 'stripe' });
    expect(store.dialog()?.id).toBe(current.id);
    expect(view.selectedPaymentMethodRef()?.id).toBe('new');
    expect(previous.paymentMethod()).toBeNull();
    expect(previous.policyApprovalDisabled()).toBe(true);
    expect(previous.acceptedPolicyIds()).toEqual([]);
  });

  it('shows selected optional charges on the waitlist without creating an implicit basket', () => {
    const { view, enter } = review();
    enter({ pricing: price, subEvents: [
      { id: 'meal', name: 'Meal', optional: true, pricing: { ...price, basePrice: 4 } },
      { id: 'tour', name: 'Tour', optional: true, pricing: price }
    ] }, { pendingReason: 'waitlist' });
    view.selectedOptionalSubEventIds = new Set(['meal']);
    expect(view.lineItems()).toMatchObject([{ amount: 25 }, { amount: 4, label: 'Meal' }]);
    expect(view.totalAmount()).toBe(29);
    expect(view.checkoutBasket).toBeNull();
    expect(view.checkoutCancelMemberDelta()).toBeNull();
  });

  it('does not throw when checkout renders an event with an unavailable start date', () => {
    const { view, enter } = review();
    enter({ startAtIso: '', pricing: price });
    expect(view.buildBasketItemsFromCurrentSelection()).toEqual([]);
    expect(view.canContinue()).toBe(false);
    enter({ startAtIso: start, pricing: price, paymentDeadlineHours: Number.MAX_VALUE });
    expect(view.canContinue()).toBe(false);
  });

  it('restores extras against the saved slot template even when the previous review used a different slot', () => {
    const { enter, draft, view } = review();
    draft.read.mockReturnValue({ slotSourceId: 'friday', optionalSubEventIds: ['meal', 'retired'] });
    const meal = { id: 'meal', name: 'Dinner', optional: true, pricing: price };
    enter({ upcomingSlots: [slot], slotTemplates: [{ id: 'trip', subEventDefinitions: [meal] }] });
    expect(view.selectedOptionalSubEventIds).toEqual(new Set(['meal']));
    expect(view.buildBasketItemsFromCurrentSelection()).toMatchObject([{ amount: 0 }, { amount: 25, subEventId: 'meal' }]);
    draft.read.mockReturnValue({ optionalSubEventIds: ['meal'] });
    enter({ upcomingSlots: [slot], slotTemplates: [{ id: 'trip', subEventDefinitions: [meal] }] });
    expect(view.selectedOptionalSubEventIds.size).toBe(0);
  });

  it('reuses the optional catalog and quotes only the selections in catalog order', () => {
    const { enter, view } = review();
    const options = Array.from({ length: 300 }, (_, id) => ({ id: String(id), optional: true, name: String(id) }));
    enter({ upcomingSlots: [slot], slotTemplates: [{ id: 'trip', subEventDefinitions: options }] });
    view.toggleSlot(slot.id);
    const catalog = view.optionalSubEvents();
    view.toggleOptionalSubEvent('299');
    view.toggleOptionalSubEvent('unknown');
    view.toggleOptionalSubEvent('1');
    expect(view.buildBasketItemsFromCurrentSelection().slice(1).map((item: any) => item.subEventId)).toEqual(['1', '299']);
    expect(view.optionalSubEvents() === catalog).toBe(true);
    view.toggleSlot(slot.id);
    expect(view.optionalSubEvents()).toEqual([]);
  });

  it('discards the first lazy editor load if a second review starts before it completes', async () => {
    const { enter, view, editor, events } = review();
    let resume!: () => void;
    editor.ensureEventEditorPopupLoaded.mockImplementationOnce(() => new Promise<void>(resolve => { resume = resolve; }));
    const first = view.openCheckoutReviewEditor(enter());
    await view.openCheckoutReviewEditor(enter({ id: 'later' }));
    resume();
    await first;
    expect(events.loadInvitationContext).toHaveBeenCalledExactlyOnceWith('alice', 'later');
    expect(editor.updateCheckoutReviewPresentation.mock.lastCall![0].loading).toBe(false);
  });

  it('keeps the active editor for a repeat notification and leaves an unrelated editor open on teardown', async () => {
    const { fixture, open, store, view, editor, provider, events } = review();
    provider.paymentProviderId.mockReturnValue(null);
    const dialog = open({}, { mode: 'invitation' });
    fixture.detectChanges();
    await vi.waitFor(() => expect(view.checkoutReviewBodyLoading()).toBe(false));
    store.update(dialog.id, { ...dialog });
    fixture.detectChanges();
    expect(events.loadInvitationContext).toHaveBeenCalledOnce();
    const presentation = editor.updateCheckoutReviewPresentation.mock.lastCall![0];
    expect(presentation.title).toBe('accept.invitation');
    expect(presentation.paymentProvider()).toBe('');
    presentation.onPromoCodeAction();
    expect(view.promoCodePopupOpen()).toBe(false);
    editor.presentation.mockReturnValue({ mode: 'edit' });
    presentation.onFooterItemSelect({ id: 'checkout-secondary' });
    expect(store.dialog()).toBeNull();
    expect(editor.close).not.toHaveBeenCalled();
  });

  it('allows a wait request but blocks direct checkout when an approved slot has since filled', () => {
    const { enter, view } = review();
    enter({ upcomingSlots: [{ ...slot, acceptedMembers: 10 }] });
    expect(view.buildBasketItemsFromCurrentSelection()).toEqual([]);
    view.toggleSlot(slot.id);
    expect(view.isWaitingListSelection()).toBe(true);
    expect(view.checkoutTargetUnavailable()).toBe(false);
    enter({ upcomingSlots: [{ ...slot, acceptedMembers: 10 }] }, { approvalGranted: true });
    view.toggleSlot(slot.id);
    expect(view.checkoutTargetUnavailable()).toBe(true);
    enter({ upcomingSlots: [{ ...slot, capacityTotal: 0 }] });
    view.toggleSlot(slot.id);
    expect(view.checkoutTargetUnavailable()).toBe(false);
  });

  it('ignores late actions without an open dialog', async () => {
    const { view, picker, enter, store } = review();
    enter();
    view.appliedPromoCodes = ['DISCOUNT'];
    store.close();
    view.removePromoCode('DISCOUNT');
    expect(view.appliedPromoCodes).toEqual(['DISCOUNT']);
    expect(view.policies()).toEqual([]);
    expect(view.showCheckoutPricingPanel()).toBe(false);
    expect(view.repriceCheckoutBasketItems([])).toBeNull();
    await view.addCheckoutBasketSlot();
    expect(picker.popup()).toBeNull();
    await view.continuePaymentReviewCheckout();
    view.requestCheckoutBackToDetails();
    view.signalCheckoutCounterDelta(null);
    expect(view.paymentStep).toBe(false);
  });

  it.each(['resolve', 'reject', 'save'])('isolates a late %s while returning to the payment step', async outcome => {
    const { enter, view, draft, submit } = review();
    draft.read.mockReturnValue({ checkoutState: 'confirmed' });
    enter({ pricing: price, subEvents: [{ id: 'walk', name: 'Walk', optional: true, pricing: price }] });
    view.toggleOptionalSubEvent('walk');
    const replace = () => {
      draft.read.mockReturnValue(null);
      enter({ id: 'new' });
      view.errorMessage = 'keep this';
    };
    if (outcome === 'save') draft.save.mockImplementationOnce(replace);
    else submit.mockImplementationOnce(async () => {
      replace();
      if (outcome === 'reject') throw new Error('Old checkout');
    });
    await view.continuePaymentReviewCheckout();
    expect(submit).toHaveBeenCalledOnce();
    expect(view.paymentStep).toBe(false);
    expect(view.errorMessage).toBe('keep this');
    expect(draft.save).toHaveBeenCalledTimes(outcome === 'save' ? 1 : 0);
  });

  it('uses the first matching template and the first day for a selection without an explicit date', () => {
    const { view, enter } = review();
    const definition = { id: 'food', optional: true, name: 'Meal' };
    enter({ upcomingSlots: [slot], policiesEnabled: true, slotTemplates: [
      { id: 'trip', subEventDefinitions: [definition] }, { id: 'trip', subEventDefinitions: [] }
    ] });
    view.selectedSlotDateValue = null;
    expect(view.selectedSlotDateLabel()).toBe(view.availableSlotDateEntries()[0].label);
    view.toggleSlot(slot.id);
    expect(view.optionalSubEvents()).toMatchObject([definition]);
    expect(view.policies()).toEqual([]);
  });

  it('uses the editor Back behavior when Escape is pressed during an unpaid review', async () => {
    const { view, enter, editor, store } = review();
    await view.openCheckoutReviewEditor(enter({ pricing: price }));
    view.paymentStep = true;
    view.checkoutSessionId = 'outdated';
    view.errorMessage = 'Select another card';
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    expect(view.paymentStep).toBe(false);
    expect(view.checkoutSessionId).toBeNull();
    expect(view.errorMessage).toBe('');
    expect(editor.updateCheckoutReviewPhase).toHaveBeenCalledOnce();
    expect(store.dialog()).toBeTruthy();
  });

  it('uses the public promo against a VIP price and omits zero adjustments', () => {
    const { enter, view } = review();
    const action = { kind: 'decrease_amount', value: 2 };
    const catalog = { ...price, audience: { enabled: true, promoCodes: [{ code: 'SALE', action }] } };
    const { record } = enter({ pricing: catalog }, { mode: 'invitation' });
    view.vipPricingOffer.set({ ...price, maxPrice: 40, minPrice: 5,
      audience: { enabled: true, vipPrice: 20, inviteOnlyDiscountPercent: 0 } });
    view.addPromoCode({ code: null, valid: true });
    view.addPromoCode({ code: 'SALE', promoCode: { code: 'SALE', action }, valid: true });
    expect(view.resolvePricing(catalog, record, null, null, ['sale'], true)).toMatchObject({
      amount: 18, rows: [{ amount: 20 }, { key: 'promo:SALE', amount: -2 }]
    });
    expect(view.resolvePricing(price, record, null, null, ['sale'], true).amount).toBe(20);
    expect(view.normalizeAppliedPromoCodes(null)).toEqual([]);
  });

  it('quotes the main event without a timeframe, including when a waitlist suppresses the basket', () => {
    const { enter, view } = review();
    enter({ pricing: price, timeframe: '' }, { pendingReason: 'waitlist' });
    expect(view.lineItems()).toMatchObject([{ detail: 'Main event' }]);
    expect(view.totalAmount()).toBe(25);
    expect(view.currency()).toBe('EUR');
    enter({ pricing: price, timeframe: '' });
    expect(view.buildBasketItemsFromCurrentSelection()).toMatchObject([{ detail: 'Main event' }]);
  });

  it('does not request a cached record until the event has an identifier', () => {
    const { enter, view, events } = review();
    enter({ id: '' });
    expect(events.peekKnownRecordById).not.toHaveBeenCalled();
    view.checkoutTargetUnavailable();
    expect(events.peekKnownRecordById).not.toHaveBeenCalled();
    enter({}, { pendingReason: 'waitlist' });
    expect(view.totalAmount()).toBe(0);
  });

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
    expect(view.selectedSlotDateLabel()).toBe(view.availableSlotDateEntries()[0].label);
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
    expect([...view.promoCodesByCode().values()]).toEqual([discount]);
    expect(view.appliedPromoCodes).toEqual([]);
    expect(view.totalAmount()).toBe(25);
  });

  it('uses the canonical validated code even if it is newer than the event details', async () => {
    const { view, enter, events, editor } = review();
    const dialog = enter({ pricing: promo });
    await view.openCheckoutReviewEditor(dialog);
    expect([...view.promoCodesByCode().values()]).toMatchObject([{ code: 'SAVE' }]);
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
    expect([...view.promoCodesByCode().values()]).toContainEqual(definition);
    view.closePromoCodePopup();
    expect(view.promoCodePopupOpen()).toBe(false);
  });

  it('updates both the promo picker and the basket when the server changes the discount', async () => {
    const { view, enter } = review();
    await view.openCheckoutReviewEditor(enter({ pricing: promo }));
    const replacement = { ...discount, action: { kind: 'decrease_amount', value: 7 } };
    view.addPromoCode({ code: 'save', valid: true, promoCode: replacement });
    expect(view.totalAmount()).toBe(18);
    expect([...view.promoCodesByCode().values()]).toEqual([replacement]);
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

  it('prepares each price once per basket and recomputes after a discount change', () => {
    const { view, enter } = review();
    const pricing = { ...promo, slotPricingEnabled: true, slotOverrides: [
      { id: 'early', slotId: 'trip', price: 19 }, { id: 'later', slotId: 'trip', price: 50 }
    ] };
    enter({ pricing, slotTemplates: [{ id: 'trip', startAt: start }],
      subEvents: [{ id: 'lunch', name: 'Lunch', optional: true, pricing: price }] });
    const item = { kind: 'event', slotTemplateId: 'trip', label: 'Ticket', quantity: 1, currency: 'EUR' };
    const items = Array.from({ length: 300 }, (_, index) => ({ ...item, id: String(index) }));
    const extra = { ...item, kind: 'sub_event', subEventId: 'lunch' };
    const prepare = vi.spyOn(PricingBuilder, 'compactPricingConfig');
    view.appliedPromoCodes = ['save', 'SAVE'];
    const basket = view.repriceCheckoutBasketItems([...items, extra, extra, { kind: 'resource', amount: 12 }]);
    expect(basket.items[299]).toMatchObject({ amount: 14, pricingSummaryRows: [
      { key: 'base:trip', amount: 19 }, { key: 'promo:public', amount: -5 }
    ] });
    expect(basket.items.slice(-3)).toMatchObject([{ amount: 25 }, { amount: 25 }, { amount: 12 }]);
    expect(prepare.mock.calls.filter(([value]) => value === pricing)).toHaveLength(1);
    view.appliedPromoCodes = [];
    expect(view.repriceCheckoutBasketItems(items).items[0].amount).toBe(19);
  });

  it('uses the selected occurrence occupancy for demand pricing in both the basket and review', () => {
    const { view, enter } = review();
    const pricing = { ...price, mode: 'demand-based', demandRulesEnabled: true,
      demandRules: [{ id: 'busy', operator: 'gte', capacityFilledPercent: 70,
        action: { kind: 'increase_amount', value: 9 } }] };
    const full = { ...slot, acceptedMembers: 8 };
    const { record } = enter({ pricing, upcomingSlots: [full], acceptedMembers: 1, capacityTotal: 10 });
    expect(view.resolvePricing(pricing, record, 'trip', full).amount).toBe(34);
    expect(view.resolvePricing(pricing, record, 'trip', null).amount).toBe(25);
    expect(view.repriceCheckoutBasketItems([{ kind: 'event', slotSourceId: full.id, quantity: 1 }]).totalAmount).toBe(34);
    expect(view.resolvePricing(pricing, { ...record, acceptedMembers: 10 }, 'trip', slot).amount).toBe(25);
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
    vi.setSystemTime(new Date(Date.UTC(2030, 5, 12, 12)));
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
    vi.setSystemTime(new Date(Date.UTC(2030, 6, 1)));
    expect(view.cancellationPreview()).toMatchObject({ refundAmount: 12.5, note: '50% refund when cancelled at least 1 week before start.' });
    vi.setSystemTime(new Date(Date.UTC(2030, 6, 10)));
    expect(view.cancellationPreview().refundAmount).toBe(3.25);
    vi.setSystemTime(new Date(Date.UTC(2030, 6, 12, 11)));
    expect(view.cancellationPreview()).toMatchObject({ refundAmount: 0, note: 'no.refund when cancelled at least 1 hour before start.' });
    vi.setSystemTime(new Date(Date.UTC(2030, 6, 12, 11, 1)));
    expect(view.cancellationPreview().note).toContain('inside the last reimbursement window');
    for (const rule of rules) {
      expect(view.cancellationRuleWindowLabel({ ...rule, offsetValue: 2 })).toBe('2 ' + rule.offsetUnit + ' before start');
    }
  });

  it('clamps a month before March 31 to February and uses UTC for unzoned bookings', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2032-02-29T12:00:00Z'));
    const { view, enter } = review();
    const rules = [{ id: 'early', offsetUnit: 'months', offsetValue: 1, refundKind: 'full' }];
    enter({ startAtIso: '2032-03-31T12:00:00', endAtIso: '2032-03-31T13:00:00',
      pricing: { ...price, cancellationPolicy: { enabled: true, rules } } });
    expect(view.cancellationPreview()).toMatchObject({ refundAmount: 25 });
    vi.setSystemTime(new Date('2032-02-29T12:00:00.001Z'));
    expect(view.cancellationPreview()).toMatchObject({ refundAmount: 0 });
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

  it('does not submit a replacement event through a confirmation from the previous event', async () => {
    const { view, enter, submit, confirmation } = booking();
    enter({ pricing: price });
    view.requestCheckoutConfirm();
    const prompt = confirmation.open.mock.lastCall![0];
    enter({ id: 'later', pricing: price });
    await prompt.onConfirm();
    expect(submit).not.toHaveBeenCalled();
    expect(view.paymentStep).toBe(false);
  });

  it.each(['approval', 'waitlist', 'card', 'cash'])('isolates a late %s submission from the next booking', async mode => {
    const { view, enter, submit, store, draft, provider } = booking();
    enter({ pricing: price, full: mode === 'waitlist' }, { requiresApprovalBeforePayment: mode === 'approval' });
    if (mode === 'cash') {
      provider.paymentProviderId.mockReturnValue('');
      await view.submit();
    }
    const pending = view.submit();
    const next = enter({ id: 'later', pricing: price }, { userId: 'bob' });
    draft.save.mockClear();
    draft.clear.mockClear();
    view.busy = true;
    await pending;
    expect(submit).toHaveBeenCalled();
    expect(store.dialog()?.id).toBe(next.id);
    expect(draft.save).not.toHaveBeenCalled();
    expect(draft.clear).not.toHaveBeenCalled();
    expect(view.busy).toBe(true);
  });

  it.each(['before', 'during', 'after', 'decline'])('discards the previous payment %s authorization', async step => {
    const { view, enter, payment, pay, draft, sync, members, counters, result, store } = booking();
    enter({ pricing: price }, { paymentMethod: { id: 'card', provider: 'stripe' } });
    await view.submit();
    const replace = () => {
      enter({ id: 'later', pricing: price }, { userId: 'bob' });
      view.busy = true;
      view.errorMessage = 'next booking';
      draft.clear.mockClear();
    };
    pay.mockImplementationOnce(async () => {
      if (step === 'before' || step === 'decline') replace();
      if (step === 'decline') throw new Error('Rejected');
      return { membershipStatus: 'payment_pending', paymentSessionId: 'old' };
    }).mockImplementationOnce(async () => {
      if (step === 'after') replace();
      return { ...result, counterDelta: { events: 1 } };
    });
    payment.completeCustomerAction.mockImplementationOnce(async () => {
      if (step === 'during') replace();
    });
    await view.submit();
    expect(pay).toHaveBeenCalledTimes(step === 'after' ? 2 : 1);
    expect(payment.openProviderWindow).toHaveBeenCalledTimes(['during', 'after'].includes(step) ? 1 : 0);
    expect(payment.closeProviderWindow).toHaveBeenCalledOnce();
    expect(store.dialog()?.userId).toBe('bob');
    expect(view.busy).toBe(true);
    expect(view.errorMessage).toBe('next booking');
    expect(draft.clear).not.toHaveBeenCalled();
    expect(sync).not.toHaveBeenCalled();
    expect(members).not.toHaveBeenCalled();
    expect(counters).not.toHaveBeenCalled();
  });

  it('calculates booking changes at most once per confirmation and skips them for a fresh join', () => {
    const { view, enter, draft, confirmation } = booking();
    enter({ pricing: price });
    const signature = vi.spyOn(view, 'checkoutSelectionSignature');
    view.requestCheckoutConfirm();
    expect(signature).not.toHaveBeenCalled();
    expect(confirmation.open.mock.lastCall![0].warningMessage).toContain('before opening payment');
    draft.read.mockReturnValue({ checkoutState: 'waiting', pendingReason: 'waitlist' });
    view.acceptedPolicyIds.add('new');
    view.requestCheckoutConfirm();
    expect(signature).toHaveBeenCalledOnce();
    expect(confirmation.open.mock.lastCall![0]).toMatchObject({
      confirmLabel: 'update', busyConfirmLabel: 'updating', confirmPalette: 'orange',
      warningMessage: expect.stringContaining('organizer')
    });
  });

  it.each([
    [{}, {}, 'selected basket item', 'working'],
    [{ pricing: price }, { requiresApprovalBeforePayment: true }, 'submitted for approval', 'working'],
    [{ pricing: price, full: true }, {}, 'join the waitlist', 'working']
  ] as const)('explains a booking before writing it with record %j and options %j', (record, options, warning, label) => {
    const { view, enter, confirmation, submit } = booking();
    enter(record, options);
    view.onCheckoutActionMenuSelect({ id: 'checkout-confirm' });
    expect(confirmation.open.mock.lastCall![0]).toMatchObject({
      warningMessage: expect.stringContaining(warning), busyConfirmLabel: label
    });
    expect(submit).not.toHaveBeenCalled();
  });

  it('reports an unsuccessful payment and keeps the selected card available for retry', async () => {
    const { view, enter, pay, draft, store } = booking();
    const dialog = enter({ pricing: price }, { paymentMethod: { id: 'card', provider: 'stripe' } });
    await view.submit();
    pay.mockResolvedValue({ membershipStatus: 'rejected' });
    await expect(view.submit()).rejects.toThrow(dialog.failureMessage);
    expect(view.paymentStep).toBe(true);
    expect(view.busy).toBe(false);
    expect(store.dialog()?.id).toBe(dialog.id);
    expect(draft.clear).not.toHaveBeenCalled();
  });

  it('does not send a stale validated discount into the next review', async () => {
    const { view, enter, events, store, fixture } = booking();
    const pricing = { ...price, audience: { enabled: true, promoCodes: [
      { id: 'public', code: 'SAVE', action: { kind: 'decrease_amount', value: 5 } }
    ] } };
    enter({ pricing });
    fixture.detectChanges();
    await vi.waitFor(() => expect(view.checkoutReviewBodyLoading()).toBe(false));
    view.openPromoCodePopup();
    expect(view.promoCodePopupOpen()).toBe(true);
    events.validateCheckoutPromoCode.mockResolvedValue({ valid: true, code: 'SAVE' });
    const pending = view.validateCheckoutPromoCode('SAVE');
    store.open({ userId: 'alice', mode: 'join', onSubmit: vi.fn(),
      record: { id: 'other', pricing, startAtIso: start } as ActivityEventRecord });
    fixture.detectChanges();
    expect(await pending).toBeNull();
    expect(view.promoCodePopupOpen()).toBe(false);
  });

  it('clears the old provider when the server switches payment processing to cash', async () => {
    const { view, enter, provider, pay, store } = booking();
    enter();
    provider.applyPaymentProviderChangeResponse.mockImplementation(() => {
      provider.paymentProviderId.mockReturnValue(null);
      return true;
    });
    pay.mockRejectedValue(new HttpErrorResponse({ status: 409, error: {} }));
    await expect(view.submit()).rejects.toThrow(/Cash only/);
    expect(view.paymentDisabled()).toBe(false);
    expect(view.buildCheckoutRequest().paymentMethodId).toBeNull();
    expect(store.dialog()).toBeTruthy();
  });

  it('keeps the active review open when authorization cannot start without the server session', async () => {
    const { view, enter, pay, payment, store } = booking();
    enter();
    pay.mockResolvedValueOnce({ membershipStatus: 'payment_pending' });
    payment.completeCustomerAction.mockRejectedValueOnce(new Error('Missing session'));
    await expect(view.submit()).rejects.toThrow('Missing session');
    expect(payment.completeCustomerAction.mock.calls[0][0]).toMatchObject({ id: '', status: 'requires_action' });
    expect(pay).toHaveBeenCalledOnce();
    expect(store.dialog()).toBeTruthy();
  });

  it('propagates accepted membership and pending-counter changes without a separate counter payload', async () => {
    const { enter, view, pay, result, counters, members, draft } = booking();
    draft.read.mockReturnValue({ checkoutState: 'approved', pendingReason: 'approval' });
    enter({}, { approvalGranted: true, pendingReason: 'approval' });
    pay.mockResolvedValue(result);
    await view.submit();
    expect(counters).not.toHaveBeenCalled();
    expect(members).toHaveBeenCalledWith(expect.objectContaining({ acceptedMemberDelta: 1, pendingMemberDelta: -1 }));
  });

  it('skips the waitlist editor refresh if a new event opens while persisting', async () => {
    const { view, enter, draft, submit } = booking();
    enter({ full: true });
    draft.save.mockImplementationOnce(() => {
      enter({ id: 'later' });
      view.paymentStep = true;
    });
    await view.submit();
    expect(submit).toHaveBeenCalledOnce();
    expect(view.dialog().record.id).toBe('later');
    expect(view.paymentStep).toBe(true);
  });

  it('treats a provider-less card as a legacy selection and blocks a mismatched one', () => {
    const { view, enter } = booking();
    enter({ pricing: price }, { paymentMethod: { id: 'saved' } });
    expect(view.paymentDisabled()).toBe(false);
    view.selectPaymentMethod({ id: 'second', provider: 'barion' });
    expect(view.paymentDisabled()).toBe(true);
    enter();
    expect(view.paymentDisabled()).toBe(false);
  });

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

  it.each(['dialog', 'basket'])('ignores a removal confirmed after the %s changed', async change => {
    const { view, enter, confirmation, save } = basketReview();
    enter(record);
    view.applyCheckoutSlotPickerSave(null, [item, meal]);
    view.requestRemoveCheckoutBasketItem(item.id);
    const prompt = confirmation.open.mock.lastCall![0];
    if (change === 'dialog') enter({ ...record, id: 'later' });
    view.applyCheckoutSlotPickerSave(null, [item, other]);
    await prompt.onConfirm();
    expect(save).not.toHaveBeenCalled();
    expect(view.totalAmount()).toBe(50);
  });

  it.each(['dialog', 'basket'])('discards a delayed save after replacing the %s', async change => {
    const { view, enter, save } = basketReview();
    enter(record);
    view.applyCheckoutSlotPickerSave(null, [item]);
    save.mockResolvedValueOnce({ items: [item], totalAmount: 25 });
    const pending = view.syncRuntimeCheckoutBasket('draft');
    if (change === 'dialog') enter({ ...record, id: 'later' });
    view.applyCheckoutSlotPickerSave(null, [other, { ...meal, slotSourceId: 'sat' }]);
    await pending;
    expect(save).toHaveBeenCalledOnce();
    expect(view.totalAmount()).toBe(30);
  });

  it('keeps the original booking available for retry when deletion fails', async () => {
    const { view, enter, draft, save } = basketReview();
    enter(record);
    view.applyCheckoutSlotPickerSave(null, [item, meal, other]);
    draft.clear.mockClear();
    save.mockRejectedValueOnce(new Error('offline'));
    await expect(view.removeCheckoutBasketItem(item.id)).rejects.toThrow('offline');
    expect(view.totalAmount()).toBe(55);
    expect(view.selectedSlotSourceId).toBe('friday');
    expect(view.isSelectedOptionalSubEvent('meal')).toBe(true);
    expect(draft.clear).not.toHaveBeenCalled();
    await view.removeCheckoutBasketItem(item.id);
    expect(view.totalAmount()).toBe(25);
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('uses first-seen slot order, leaves orphan add-ons visible and keeps resources last', () => {
    const { view, enter } = basketReview();
    enter(record);
    const bike = { ...item, kind: 'resource', id: 'bike', slotSourceId: null, quantity: 2, amount: 8 };
    const separate = { ...meal, slotSourceId: 'separate', id: 'subevent:meal:separate' };
    view.checkoutBasket = { currency: 'USD', items: [
      bike, { ...meal, quantity: 3, currency: 'GBP', pricingSummaryRows: [{ key: 'meal' }] }, other, separate,
      { ...item, currency: '', pricingSummaryRows: [{ key: 'root' }] },
      { ...bike, id: 'skis', currency: '', pricingSummaryRows: null },
      { ...item, id: 'old', status: 'pay', resultState: 'succeeded' },
      { ...item, id: 'gone', status: 'waiting', resultState: 'deleted' }
    ] };
    expect(view.currentCheckoutState()).toBe('draft');
    expect(view.checkoutBasketPresentationItems()).toMatchObject([
      { id: item.id, amount: 40, currency: 'GBP', detail: 'Optional: Meal', pricingSummaryRows: [{ key: 'root' }, { key: 'meal' }] },
      { id: other.id }, { id: separate.id, amount: 5 }, { id: bike.id, amount: 16 },
      { id: 'skis', currency: 'USD', pricingSummaryRows: [] }
    ]);
  });

  it('updates the active lookup once per snapshot and keeps serialized rows independent', async () => {
    const { view, enter, confirmation, save } = basketReview();
    enter(record);
    const status = vi.fn(() => 'waiting');
    const row = { ...item, get status() { return status(); } };
    view.checkoutBasket = { items: [row, { ...other, status: 'pay', resultState: 'deleted' }] };
    expect(view.currentCheckoutState()).toBe('waiting');
    expect(view.checkoutHasStoredPendingMembership()).toBe(true);
    expect(view.checkoutLifecycleHasStarted()).toBe(true);
    expect(view.checkoutPaymentReviewStateActive()).toBe(false);
    expect(view.checkoutSlotPickerSelectedDateKey()).toBe(item.selectedDateKey);
    expect(status).toHaveBeenCalledOnce();
    view.requestRemoveCheckoutBasketItem(other.id);
    await view.removeCheckoutBasketItem(other.id);
    expect(confirmation.open).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
    const [copy] = view.checkoutBasketItems('confirmed');
    copy.pricingSummaryRows.push({ key: 'extra' });
    expect(row.pricingSummaryRows).toEqual([]);
    view.checkoutBasket = { items: [{ ...other, status: 'pay' }] };
    expect(view.currentCheckoutState()).toBe('pay');
    expect(view.checkoutPaymentReviewStateActive()).toBe(true);
    expect(view.checkoutLifecycleHasStarted()).toBe(false);
    expect(view.checkoutSlotPickerSelectedDateKey()).toBe(other.selectedDateKey);
    expect(view.showCheckoutLifecycleCancel()).toBe(false);
  });

  it.each([
    ['waiting', 'waitlist', 'waiting'], ['approval-pending', 'approval', 'approval']
  ])('keeps the original %s decision on partial and empty basket edits', async (checkoutState, pendingReason, tone) => {
    const { view, enter, draft, save } = basketReview();
    enter(record);
    draft.read.mockReturnValue({ checkoutState, pendingReason });
    view.checkoutBasket = { status: checkoutState, items: [item, meal, other], totalAmount: 55 };
    expect(view.checkoutBasketSurfaceTone()).toBe(tone);
    expect(view.checkoutPaymentSurfaceTone()).toBe(tone);
    await view.removeCheckoutBasketItem(item.id);
    expect(draft.save).toHaveBeenLastCalledWith(expect.objectContaining({
      checkoutState, pendingReason, basketChanged: true, totalAmount: 25, slotSourceId: other.slotSourceId
    }));
    expect(draft.save).toHaveBeenCalledOnce();
    await view.removeCheckoutBasketItem(other.id);
    expect(save.mock.lastCall![0]).toMatchObject({ basketItems: [], lineItems: [], totalAmount: 0 });
    expect(draft.save).toHaveBeenLastCalledWith(expect.objectContaining({
      checkoutState, pendingReason, basketChanged: true, totalAmount: 0, selectedDateKey: other.selectedDateKey,
      expiresAtIso: other.expiresAtIso
    }));
    expect(draft.save).toHaveBeenCalledTimes(2);
  });

  it('only reprices the remaining selection when a server basket contains settled or deleted rows', () => {
    const { view, enter } = basketReview();
    const dialog = enter(record);
    view.applyRuntimeCheckoutBasket(dialog, {
      status: 'draft', items: [{ ...item, resultState: 'succeeded' }, { ...meal, resultState: 'deleted' }, other],
      currency: 'EUR', totalAmount: 25, lineItems: [other], pricingSummaryRows: []
    });
    expect(view.totalAmount()).toBe(25);
    expect(view.selectedSlotSourceId).toBe(other.slotSourceId);
    expect(view.checkoutSlotPickerSelectedDateKey()).toBe(other.selectedDateKey);
    expect(view.isSelectedOptionalSubEvent('meal')).toBe(false);
    expect(view.lineItems().map((entry: { id: string }) => entry.id)).toEqual([other.id]);
  });

  it.each([
    ['confirmed', null, 25, true], ['approved', 'approval', 25, false],
    ['draft', null, 25, false], ['confirmed', null, 0, false]
  ])('restores %s with pending reason %s and amount %s', (checkoutState, pendingReason, totalAmount, paymentStep) => {
    const { view, enter, draft } = basketReview();
    draft.read.mockReturnValue({ checkoutState, pendingReason, totalAmount, basketItems: [item], lineItems: [item] });
    enter(record);
    expect(view.paymentStep).toBe(paymentStep);
    expect(view.shouldOpenPaymentStepFromBasket(null)).toBe(paymentStep);
    expect(view.shouldOpenPaymentStepFromBasket({ items: [{ ...item, resultState: 'deleted' }] })).toBe(false);
    expect(view.shouldOpenPaymentStepFromDraft({ basketItems: [] })).toBe(false);
    expect(view.shouldOpenPaymentStepFromDraft({ basketItems: [item], checkoutSessionId: 'live' })).toBe(true);
  });

  it.each(['draft', 'waiting'])('keeps the next booking open after a late %s cancellation', async checkoutState => {
    const { view, enter, cancel, confirmation, store, draft, leave, counters, members, removal } = basketReview();
    draft.read.mockReturnValue({ checkoutState });
    enter(record);
    cancel();
    leave.mockResolvedValue({ changed: true, membershipStatus: 'removed', counterDelta: { events: -1 } });
    const pending = confirmation.open.mock.lastCall![0].onConfirm();
    draft.read.mockReturnValue(null);
    const next = enter({ id: 'later' }, { userId: 'bob' });
    await pending;
    expect(store.dialog()?.id).toBe(next.id);
    expect(counters).not.toHaveBeenCalled();
    expect(members).not.toHaveBeenCalled();
    expect(removal).not.toHaveBeenCalled();
    expect(view.paymentStep).toBe(false);
  });

  it('does not cancel a new event through an old action', async () => {
    const { enter, cancel, confirmation, store, draft, leave } = basketReview();
    draft.read.mockReturnValue({ checkoutState: 'waiting' });
    enter(record);
    cancel();
    const prompt = confirmation.open.mock.lastCall![0];
    const next = enter({ id: 'later' });
    await prompt.onConfirm();
    expect(leave).not.toHaveBeenCalled();
    expect(store.dialog()?.id).toBe(next.id);
  });

  it('compares edited choices without reading 300 unchanged prices and invalidates on replacement', () => {
    const { view, enter } = basketReview();
    enter(record);
    const read = vi.fn(() => 25);
    const items = Array.from({ length: 300 }, (_, id) => ({ ...item, id: String(id), get amount() { return read(); } }));
    view.checkoutBasket = { items, totalAmount: 7500, status: 'waiting' };
    view.refreshCheckoutBaseline();
    read.mockClear();
    expect(view.continueLabel()).toBe('waiting.list');
    view.acceptedPolicyIds.add('new');
    expect(view.continueLabel()).toBe('update');
    view.acceptedPolicyIds.clear();
    expect(view.continueLabel()).toBe('waiting.list');
    expect(read).not.toHaveBeenCalled();
    view.checkoutBasket = { ...view.checkoutBasket, items: [...items].reverse() };
    expect(view.continueLabel()).toBe('waiting.list');
    view.checkoutBasket = { ...view.checkoutBasket, items: [{ ...items[0], amount: 20 }, ...items.slice(1)] };
    expect(view.continueLabel()).toBe('update');
  });

  it('selects the indexed occurrence or the separate next slot without rescanning the event', () => {
    const { view, enter } = basketReview();
    const nextSlot = { ...slot, id: 'later', startAtIso: '2030-07-14T12:00:00' };
    const dialog = enter({ ...record, nextSlot });
    const scan = vi.spyOn(dialog.record.upcomingSlots!, 'find');
    expect(view.checkoutActivityEventSlot(dialog, { slotSourceId: 'sat' }).id).toBe('sat');
    expect(view.checkoutActivityEventSlot(dialog, { slotSourceId: 'later' }).id).toBe('later');
    view.checkoutBasket = { items: [{ ...item, slotSourceId: null }], selectedDateKey: '2030-07-14' };
    expect(view.checkoutActivityEventSlot(dialog, {}).id).toBe('later');
    view.checkoutBasket = { items: [other], selectedDateKey: '2030-07-13' };
    expect(view.checkoutActivityEventSlot(dialog, { slotSourceId: 'missing' }).id).toBe('sat');
    view.checkoutBasket = { items: [other], selectedDateKey: '2030-07-15' };
    expect(view.checkoutActivityEventSlot(dialog, { slotSourceId: 'missing' })).toBeNull();
    expect(scan).not.toHaveBeenCalled();
  });

  it('rejects invalid stored dates without offering a different month and handles malformed slots', () => {
    const { view, enter } = basketReview();
    enter({ upcomingSlots: [{ ...slot, startAtIso: 'bad' }, { ...slot, id: 'missing', startAtIso: '' }] });
    expect(view.slotDateValueFromKey('2031-02-29')).toBeNull();
    expect(view.slotDateValueFromKey('2032-02-29')).toEqual(new Date(2032, 1, 29));
    expect(view.availableSlotDateEntries()).toEqual([]);
    expect(view.selectedSlotDateLabel()).toBe('All dates');
    expect(view.filteredSlots()).toHaveLength(2);
    view.selectedSlotSourceId = 'friday';
    expect(view.selectedSlotBadgeLabel()).toBe('Choose a slot');
    view.selectedSlotDateValue = new Date(2032, 1, 29);
    expect(view.slotPageSummary()).toBe('No slots');
    expect(view.filteredSlots()).toEqual([]);
  });

  it('only releases the outstanding payment when going back to details', () => {
    const { view, enter } = basketReview();
    enter(record);
    const paid = { ...other, status: 'pay', resultState: 'succeeded', checkoutSessionId: 'paid' };
    const removed = { ...meal, status: 'cancelled', resultState: 'deleted', checkoutSessionId: 'old' };
    view.checkoutBasket = { items: [{ ...item, checkoutSessionId: 'current' }, paid, removed], totalAmount: 25 };
    view.paymentStep = true;
    view.checkoutSessionId = 'current';
    view.busy = true;
    view.backToDetails();
    expect(view.checkoutSessionId).toBe('current');
    view.busy = false;
    view.backToDetails();
    expect(view.checkoutSessionId).toBeNull();
    expect(view.checkoutBasket.items).toMatchObject([{ status: 'draft', checkoutSessionId: null }, paid, removed]);
    const released = view.checkoutBasket;
    view.backToDetails();
    expect(view.checkoutBasket).toBe(released);
    view.checkoutBasket = { items: [{ ...item, status: 'pay' }] };
    view.checkoutSessionId = 'locked';
    view.releaseUnpaidPaymentSession();
    view.resetCheckoutSubmissionForEdit();
    expect(view.checkoutSessionId).toBe('locked');
  });

  it('keeps state-only transitions separate from writes that replace the saved items', async () => {
    const { view, enter, save, draft } = basketReview();
    const update = view.eventsService.updateCheckoutBasketState = vi.fn();
    enter(record);
    view.checkoutBasket = view.buildRuntimeBasketFromItems([item]);
    const waiting = { ...view.checkoutBasket, items: [{ ...item, status: 'waiting' }], totalAmount: 25, status: 'waiting' };
    update.mockResolvedValueOnce(waiting);
    await view.syncRuntimeCheckoutBasket('waiting', 'waitlist');
    expect(update).toHaveBeenCalledWith(expect.objectContaining({
      checkoutState: 'waiting', pendingReason: 'waitlist', checkoutRequest: null
    }));
    expect(view.checkoutBasket).toBe(waiting);
    expect(save).not.toHaveBeenCalled();
    await view.syncRuntimeCheckoutBasket('confirmed', null, true);
    expect(save.mock.lastCall![0].basketItems).toMatchObject([{ id: item.id, status: 'confirmed' }]);
    save.mockRejectedValueOnce(new Error('offline'));
    await view.persistCheckoutDraft(true, null, 'draft');
    expect(draft.save).toHaveBeenLastCalledWith(expect.objectContaining({ checkoutState: 'draft', totalAmount: 25 }));
    expect(view.checkoutBasket).toBe(waiting);
    view.checkoutSessionId = 'discard';
    view.invalidateCheckoutDraft();
    expect(draft.clear).toHaveBeenCalledWith('alice', 'trip');
    expect(view.checkoutSessionId).toBeNull();
  });

  it('does not send stale commands or synchronize an empty basket without a dialog', async () => {
    const { view, save, draft } = basketReview();
    expect(() => view.buildCheckoutRequest()).toThrow('Checkout session is not available.');
    expect(() => view.buildSelection(true, 'confirmed', null)).toThrow('Checkout session is not available.');
    expect(() => view.buildCheckoutStateChangeRequest('pay')).toThrow('Checkout session is not available.');
    await view.syncRuntimeCheckoutBasket('confirmed');
    await view.persistCheckoutDraft();
    view.clearCheckoutDraft();
    view.resetCheckoutSubmissionForEdit();
    expect(view.checkoutRecordAcceptedByCurrentUser()).toBe(false);
    expect(view.shouldAwaitApprovalBeforePayment()).toBe(false);
    expect(save).not.toHaveBeenCalled();
    expect(draft.clear).not.toHaveBeenCalled();
  });

  it.each(['waiting','approval-pending'])('preserves %s when editing with payment already started', status => {
    const { view, enter, draft } = basketReview();
    enter(record);
    const pendingReason = status === 'waiting' ? 'waitlist' : 'approval';
    draft.read.mockReturnValue({ pendingReason });
    expect(view.checkoutDecisionPendingReason()).toBe(pendingReason);
    view.paymentStep = true;
    expect(view.checkoutBasketChangeContext()).toEqual({ checkoutState: status, pendingReason });
    draft.read.mockReturnValue(null);
    view.checkoutBasket = { status, items: [item] };
    expect(view.checkoutBasketChangeContext()).toEqual({ checkoutState: status, pendingReason });
    view.checkoutBasket = null;
    expect(view.currentCheckoutState()).toBe('confirmed');
  });

  it('restores owner approval from a pending draft without treating the attendee as waitlisted', () => {
    const { view, enter, draft } = basketReview();
    enter({ ...record, acceptedMemberUserIds: [' alice '] }, { approvalGranted: true });
    expect(view.checkoutRecordAcceptedByCurrentUser()).toBe(true);
    expect(view.checkoutBasketChangeContext()).toEqual({ checkoutState: 'confirmed', pendingReason: null });
    expect(view.isWaitingListSelection()).toBe(false);
    expect(view.checkoutDecisionPendingReason()).toBeNull();
    draft.read.mockReturnValue({ pendingReason: 'approval' });
    expect(view.currentCheckoutState()).toBe('approved');
    draft.read.mockReturnValue({ checkoutState: 'approved' });
    expect(view.currentCheckoutState()).toBe('approved');
    draft.read.mockReturnValue(null);
    view.checkoutBasket = { items: [], status: 'approved' };
    expect(view.currentCheckoutState()).toBe('approved');
    expect(view.checkoutCancelMemberDelta()).toEqual({ acceptedMemberDelta: 0, pendingMemberDelta: -1 });
  });

  it('reopens payment for a session, while a changed basket returns to the details step', () => {
    const { view, enter, draft } = basketReview();
    enter(record);
    const basket = { items: [item], checkoutSessionId: 'live' };
    expect(view.shouldOpenPaymentStepFromDraft(null)).toBe(false);
    expect(view.shouldOpenPaymentStepFromBasket(basket)).toBe(true);
    draft.read.mockReturnValue({ basketChanged: true });
    expect(view.shouldOpenPaymentStepFromBasket(basket)).toBe(false);
    enter(record, { readOnlySummary: true });
    expect(view.shouldOpenPaymentStepFromDraft(null)).toBe(true);
    expect(view.shouldOpenPaymentStepFromBasket(null)).toBe(true);
  });

  it('keeps the correct price for each template when two slots share an optional id', () => {
    const { view, enter } = basketReview();
    const template = (id: string, basePrice: number) => ({
      id, subEventDefinitions: [{ id: 'meal', optional: true, name: 'Dinner', pricing: { ...price, basePrice } }]
    });
    const saturday = { ...record.upcomingSlots[1], slotTemplateId: 'late' };
    enter({ ...record, upcomingSlots: [slot, saturday], slotTemplates: [template('trip', 5), template('late', 7)] });
    const lateMeal = { ...meal, slotSourceId: 'sat', id: 'meal:sat', slotTemplateId: null };
    const basket = view.repriceCheckoutBasketItems([item, meal, { ...other, slotTemplateId: 'late' }, lateMeal]);
    expect(basket.items.map((row: any) => row.amount)).toEqual([25, 5, 25, 7]);
    expect(basket.totalAmount).toBe(62);
    expect(view.optionalSelection([lateMeal])).toEqual(new Set(['meal']));
  });

  it.each([true, false])('keeps a failed picker draft write in its original review, still current %s', async current => {
    const { view, enter, draft } = basketReview();
    await view.openCheckoutReviewEditor(enter(record));
    draft.save.mockImplementationOnce(() => { throw '  Storage unavailable  '; });
    view.applyCheckoutSlotPickerSave(null, [item]);
    if (!current) enter({ id: 'other' });
    await Promise.resolve();
    expect(view.errorMessage).toBe(current ? 'Storage unavailable' : '');
  });

  it('keeps an active payment when cancellation is requested and detects payable legacy baskets', async () => {
    const { view, enter, leave } = basketReview();
    enter({ upcomingSlots: [slot] });
    view.checkoutBasket = { items: [{ ...item, status: 'pay' }], totalAmount: 25 };
    expect(view.showCheckoutPricingPanel()).toBe(true);
    await view.cancelCheckoutLifecycle();
    expect(leave).not.toHaveBeenCalled();
    view.checkoutBasket = { items: [item] };
    expect(view.showCheckoutPricingPanel()).toBe(true);
    view.checkoutBasket = { items: [{ ...item, amount: 0 }], pricingSummaryRows: [{ amount: 2 }] };
    expect(view.showCheckoutPricingPanel()).toBe(true);
  });

  it('handles sparse legacy rows consistently when comparing selections and grouping prices', async () => {
    const { view, enter, save } = basketReview();
    enter(record);
    const sparse = { amount: 3, pricingSummaryRows: [{}] };
    const ticket = { kind: 'event', id: 'event:trip', label: 'Ticket', amount: 2, currency: 'EUR' };
    const extra = { kind: 'sub_event', id: 'subevent:meal', label: '', amount: 4 };
    view.checkoutBasket = { items: [sparse, ticket, extra], currency: 'EUR' };
    const signature = view.checkoutBasketSignature();
    expect(JSON.parse(signature)).toMatchObject({ currency: 'EUR', totalAmount: 9 });
    expect(view.checkoutBasketItems('draft')).toMatchObject([
      { resultState: 'pending', status: 'draft' }, { pricingSummaryRows: [] }, { pricingSummaryRows: [] }
    ]);
    expect(view.checkoutBasketPresentationItems()).toMatchObject([
      { amount: 6, detail: null }, { amount: 3, currency: 'EUR' }
    ]);
    view.checkoutBasket = { items: [ticket, extra, sparse] };
    expect(view.checkoutBasketSignature()).toBe(signature);
    await view.removeCheckoutBasketItem(' ');
    expect(save).not.toHaveBeenCalled();
  });

  it('derives line totals and currency from a picker selection without an existing basket', () => {
    const { view, enter } = basketReview();
    enter(record);
    view.checkoutBasket = view.buildRuntimeBasketFromItems([{ ...item, currency: 'HUF', amount: 9, quantity: 3 }]);
    expect(view.totalAmount()).toBe(27);
    expect(view.currency()).toBe('HUF');
    expect(view.lineItems()).toMatchObject([{ currency: 'HUF', amount: 27 }]);
  });

  it('synchronizes a full slot and clones event definitions without mutating the source attendees', () => {
    const { view, enter, members } = basketReview();
    const definition = { id: 'walk', name: 'Walk' };
    const dialog = enter({ subEventDefinitions: [definition], endAtIso: null, distanceKm: 3 });
    const result = { sourceId: 'trip', acceptedMembers: 8, capacityTotal: 8, pendingMembers: 0 };
    const sync = view.buildCheckoutActivityEventSync(dialog, result);
    expect(sync).toMatchObject({ full: true, endAtIso: start, distanceKm: 3, subEventDefinitions: [definition],
      acceptedMemberUserIds: ['alice'], pendingMemberUserIds: [], invitedMemberUserIds: [], pendingRequestMemberUserIds: [] });
    expect(sync.subEventDefinitions[0]).not.toBe(dialog.record.subEventDefinitions?.[0]);
    view.emitCheckoutMembershipSync('trip', result);
    expect(members).toHaveBeenLastCalledWith({ id: 'trip', acceptedMembers: 8, capacityTotal: 8, pendingMembers: 0, full: true });
    view.emitCheckoutMembershipSync('trip', { ...result, capacityTotal: 0 });
    expect(members.mock.lastCall![0]).not.toHaveProperty('full');
  });

  it('withholds a refund date for a historical ticket without a start', () => {
    const { view, enter } = basketReview();
    enter({ startAtIso: '', pricing: { ...price, cancellationPolicy: { enabled: true, rules: [
      { id: 'rule', offsetUnit: 'days', offsetValue: 1, refundKind: 'full' }
    ] } } }, { readOnlySummary: true, preloadedCheckoutBasket: {
      items: [{ ...item, resultState: 'succeeded' }], totalAmount: 25, currency: 'EUR'
    } });
    expect(view.showCancellationPolicyCard()).toBe(true);
    expect(view.cancellationPreview()).toBeNull();
    expect(view.cancellationRuleWindowLabel({ offsetUnit: 'hours' })).toContain('0 hours');
    expect(view.cancellationRuleRefundLabel({ refundKind: 'fixed_amount' })).toContain('0');
    expect(view.cancellationRuleRefundLabel({ refundKind: 'percent' })).toBe('0% refund');
  });

  it('sends one cancellation when confirmation repeats before the first response', async () => {
    const { view, enter, cancel, leave, confirmation, counters } = basketReview();
    enter({ pricing: price });
    view.checkoutSessionId = 'payment';
    leave.mockResolvedValue({ changed: true, membershipStatus: 'removed' });
    cancel();
    const prompt = confirmation.open.mock.lastCall![0];
    const pending = prompt.onConfirm();
    const action = view.checkoutFooterMenuItems().find((button: { id: string }) => button.id === 'checkout-cancel-lifecycle');
    const duplicate = prompt.onConfirm();
    await Promise.all([pending, duplicate]);
    expect(leave).toHaveBeenCalledOnce();
    expect(action).toMatchObject({ disabled: true, progress: { state: 'loading' } });
    expect(counters).not.toHaveBeenCalled();
  });

  it('resumes only a payable confirmed or approved basket and ignores missing or invalid dates', () => {
    const { view, enter, draft } = basketReview();
    draft.read.mockReturnValue({ selectedDateKey: '2030-07-12' });
    const dialog = enter(record);
    expect(view.selectedSlotDateValue).toEqual(new Date(2030, 6, 12));
    const basket = { items: [item], selectedDateKey: '2030-02-31', status: 'approved', totalAmount: 25 };
    view.applyRuntimeCheckoutBasket(dialog, basket);
    expect(view.paymentStep).toBe(true);
    expect(view.selectedSlotDateValue).toEqual(new Date(2030, 6, 12));
    expect(view.shouldOpenPaymentStepFromBasket({ ...basket, status: 'draft' })).toBe(false);
    expect(view.shouldOpenPaymentStepFromBasket({ ...basket, totalAmount: undefined })).toBe(false);
    expect(view.shouldOpenPaymentStepFromBasket({ ...basket, status: 'confirmed' })).toBe(true);
    view.applyCheckoutSlotPickerSave({ items: [item], selectedDateKey: '2030-02-31' }, []);
    expect(view.selectedSlotSourceId).toBe(slot.id);
    expect(view.selectedSlotDateValue).toEqual(new Date(2030, 6, 12));
    view.applyCheckoutSlotPickerSave({ items: [item] }, []);
    expect(view.selectedSlotDateValue).toEqual(new Date(2030, 6, 12));
    view.applyCheckoutSlotPickerSave(null, []);
    expect(view.selectedSlotSourceId).toBeNull();
    expect(view.selectedSlotDateValue).toBeNull();
  });

  it.each(['remote', 'local'])('isolates a basket edit after a replacement during the %s save', async stage => {
    const { view, enter, draft, save } = basketReview();
    draft.read.mockReturnValue({ basketChanged: true, basketItems: [item], totalAmount: 25, lineItems: [item] });
    enter(record);
    const replace = () => {
      draft.read.mockReturnValue(null);
      enter({ id: 'later' });
      view.errorMessage = 'new review';
      view.paymentStep = true;
    };
    if (stage === 'remote') save.mockImplementationOnce(async () => { replace(); return null; });
    else draft.save.mockImplementationOnce(replace);
    await view.submit();
    expect(save).toHaveBeenCalledOnce();
    expect(draft.save).toHaveBeenCalledTimes(stage === 'remote' ? 0 : 1);
    expect(view.paymentStep).toBe(true);
    expect(view.errorMessage).toBe('new review');
  });

  it('preserves active payment data when removing a different group and resets the last unpaid item to USD', async () => {
    const { view, enter, draft, save } = basketReview();
    enter({ upcomingSlots: record.upcomingSlots });
    view.checkoutSessionId = 'locked';
    view.paymentStep = true;
    view.checkoutBasket = { items: [item, { ...other, status: 'pay' }] };
    await view.removeCheckoutBasketItem(item.id);
    expect(view.checkoutSessionId).toBe('locked');
    expect(view.paymentStep).toBe(true);
    enter({ upcomingSlots: [slot] });
    view.checkoutBasket = view.buildRuntimeBasketFromItems([item]);
    await view.removeCheckoutBasketItem(item.id);
    expect(save.mock.lastCall![0]).toMatchObject({ currency: 'USD', basketItems: [] });
    expect(draft.save.mock.lastCall![0]).toMatchObject({ currency: 'USD', basketItems: [] });
  });

  it('keeps only explicit waitlist rows while ignoring historical entries', () => {
    const { view, enter } = basketReview();
    const dialog = enter({}, { pendingReason: 'waitlist' });
    const implicit = { ...item, slotSourceId: null };
    expect(view.shouldSuppressStoredWaitlistBasket(dialog, [{ ...item, resultState: 'deleted' }, implicit])).toBe(true);
    expect(view.shouldSuppressStoredWaitlistBasket(dialog, [{ ...implicit, sourceId: null }])).toBe(false);
    expect(view.shouldSuppressStoredWaitlistBasket(dialog, [{ ...item, resultState: 'succeeded' }])).toBe(false);
  });

  it('uses the first row for duplicate IDs and keeps a missing slot out of the known timetable', () => {
    const { view, enter } = basketReview();
    enter(record);
    const missing = { ...item, slotSourceId: 'old', label: 'Old slot' };
    view.checkoutBasket = { items: [missing, item] };
    expect(view.basketIndex().byId.get(item.id)).toBe(missing);
    expect(view.repriceCheckoutBasketItems([missing]).totalAmount).toBe(25);
    expect(view.slotDateKeyFromIso('invalid')).toBe('');
    expect(view.isSlotFull({ capacityTotal: 10 })).toBe(false);
  });

  it('does not refresh the editor when persisting a deletion opens a replacement review', async () => {
    const { view, enter, draft, editor } = basketReview();
    enter(record);
    view.checkoutBasket = view.buildRuntimeBasketFromItems([item, other]);
    draft.save.mockImplementationOnce(() => enter({ id: 'later' }));
    await view.removeCheckoutBasketItem(item.id);
    expect(view.dialog().record.id).toBe('later');
    expect(editor.openCheckoutReview).not.toHaveBeenCalled();
  });

  it('blocks obsolete cancellation, selection and picker actions after closing', () => {
    const { view, enter, store, cancel, confirmation, editor } = basketReview();
    enter();
    store.close();
    cancel();
    view.onCheckoutActionMenuSelect({ id: 'unknown' });
    view.selectPaymentMethod({ id: 'late' });
    expect(view.selectedPaymentMethodRef()).toBeNull();
    view.applyCheckoutSlotPickerSave(null, []);
    expect(view.canContinue()).toBe(false);
    expect(editor.openCheckoutReview).not.toHaveBeenCalled();
    expect(confirmation.open).not.toHaveBeenCalled();
  });

  it('keeps state changes without a pending reason explicit and does not prompt twice while busy', async () => {
    const { view, enter, cancel, confirmation } = basketReview();
    enter(record);
    view.checkoutBasket = view.buildRuntimeBasketFromItems([item]);
    const update = view.eventsService.updateCheckoutBasketState = vi.fn().mockResolvedValue(null);
    await view.syncRuntimeCheckoutBasket('confirmed');
    expect(update.mock.lastCall![0]).toMatchObject({ pendingReason: null, checkoutRequest: null });
    view.busy = true;
    cancel();
    expect(confirmation.open).not.toHaveBeenCalled();
  });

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
    view.requestCheckoutConfirm();
    const prompt = view.confirmationDialogStore.open.mock.lastCall[0];
    expect(prompt.title).toBe('event.checkout.update.confirm.title');
    expect(prompt.warningMessage).toBe('The updated basket will be saved before continuing.');
    await prompt.onConfirm();
    expect(save).toHaveBeenCalledWith(expect.objectContaining({
      checkoutState: 'confirmed', basketItems: [expect.objectContaining({ id: item.id })]
    }));
    expect(draft.save).toHaveBeenCalledWith(expect.objectContaining({ basketChanged: false, checkoutSessionId: null }));
    expect(submit).not.toHaveBeenCalled();
  });

  it('reopens the saved payment step and reprices an active basket but keeps historical totals fixed', async () => {
    const { view, enter, editor } = basketReview();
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
    view.switchCheckoutReviewPhase();
    expect(editor.updateCheckoutReviewPhase.mock.lastCall![1]).toEqual([]);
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
    expect(view.checkoutFooterMenuItems().at(-1).palette).toBe('success');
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
    expect(view.checkoutFooterMenuItems().at(-1).palette).toBe('orange');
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
    expect([...view.promoCodesByCode().values()]).toEqual([]);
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
