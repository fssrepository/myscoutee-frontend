import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import type { ActivityEventRecord } from '../../../../core/contracts/common/activity.interface';
import type { SavedPaymentMethodDto } from '../../../../core/contracts/payments/payment-method.interface';
import { EventCheckoutDialogStore } from './event-checkout-dialog.store';

describe('Event checkout dialog', () => {
  const record = { id: 'walk', title: 'Weekend' } as ActivityEventRecord;
  const config = { mode: 'join' as const, userId: ' guest ', record, onSubmit: vi.fn() };

  it('distinguishes an empty preloaded basket from an unrequested one and ignores stale updates', () => {
    const store = TestBed.inject(EventCheckoutDialogStore);
    expect(store.open({ ...config, userId: ' ' })).toBeNull();
    expect(store.isCurrent(null)).toBe(false);
    const first = store.open({ ...config, loading: true })!;
    expect(first).toMatchObject({ loading: true, userId: 'guest', hasPreloadedCheckoutBasket: false, pendingReason: null });
    expect(store.isCurrent(first.id)).toBe(true);
    const second = store.open({ ...config, mode: 'invitation', pendingReason: 'waitlist', preloadedCheckoutBasket: null })!;
    expect(second).toMatchObject({ pendingReason: 'waitlist', hasPreloadedCheckoutBasket: true, preloadedCheckoutBasket: null });
    expect(store.update(first.id, config)).toBeNull();
    expect(store.update(null, config)).toBeNull();
    expect(store.update(second.id, { ...config, userId: '' })).toBeNull();
    expect(store.dialog()).toBe(second);
    store.close();
    expect(store.isCurrent(second.id)).toBe(false);
    expect(store.update(second.id, config)).toBeNull();
    expect(store.dialog()).toBeNull();
  });

  it.each(['success', 'danger', 'refund'] as const)('retains the dialog identity and copies the %s receipt', tone => {
    const store = TestBed.inject(EventCheckoutDialogStore);
    const card = { id: 'card' } as SavedPaymentMethodDto;
    const opened = store.open(config)!;
    const receipt = store.update(opened.id, {
      ...config, readOnlySummary: true, pendingReason: 'approval', paymentMethod: card, paymentProvider: ' STRIPE ',
      paymentStatusLabel: ' Done ', paymentStatusTone: tone, paymentNote: ' Note ', requiresApprovalBeforePayment: true,
      approvalGranted: true, busyConfirmLabel: ' Saving ', failureMessage: ' Retry ', allowEscapeClose: false
    });
    card.id = 'updated';
    expect(receipt).toMatchObject({ id: opened.id, readOnlySummary: true, pendingReason: 'approval',
      paymentMethod: { id: 'card' }, paymentProvider: 'stripe', paymentStatusLabel: 'Done', paymentStatusTone: tone,
      paymentNote: 'Note', busyConfirmLabel: 'Saving', failureMessage: 'Retry', allowEscapeClose: false,
      requiresApprovalBeforePayment: true, approvalGranted: true });
    expect(store.dialog()).toBe(receipt);
  });
});
