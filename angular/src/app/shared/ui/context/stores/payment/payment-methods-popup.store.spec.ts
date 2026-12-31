import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { SavedPaymentMethodDto } from '../../../../core/contracts/payments/payment-method.interface';
import { POPUP_ADAPTERS } from '../../popup-adapter-loaders';
import { ActivityInvitePopupStore } from '../activity/activity-invite-popup.store';
import { ActivityStore } from '../activity/activity.store';
import { WorkspaceUserProfileStore } from '../profile/workspace-user-profile.store';
import { PaymentMethodsPopupStore } from './payment-methods-popup.store';

const card: SavedPaymentMethodDto = {
  id: 'saved', status: 'active', provider: 'stripe', brand: 'Visa', last4: '4242',
  expiryMonth: 2, expiryYear: 2031, cardholderName: 'Member', artworkKey: '', artworkUrl: '',
  createdAtIso: '', updatedAtIso: ''
};

function setup() {
  const activeUserId = signal('payer');
  const patch = vi.fn();
  const badge = vi.fn();
  const load = vi.fn().mockResolvedValue({ PaymentMethodsPopupComponent: class PaymentPopup {} });
  const members = { openActivityInvitePopup: vi.fn(), ensureAssetMemberPickerPopupLoaded: vi.fn() };
  TestBed.configureTestingModule({ providers: [
    { provide: POPUP_ADAPTERS, useValue: { load } },
    { provide: ActivityInvitePopupStore, useValue: members },
    { provide: ActivityStore, useValue: { patchUserCounterOverrides: badge } },
    { provide: WorkspaceUserProfileStore, useValue: { activeUserId, patchActiveUserProfile: patch } }
  ] });
  const store = TestBed.inject(PaymentMethodsPopupStore);
  TestBed.tick();
  return { store, activeUserId, patch, badge, load, members };
}

describe('Payment history and saved method selection', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('reuses the component and only confirms an active picker with a detached card', async () => {
    const { store, load } = setup();
    const onSelect = vi.fn();
    store.selectPickerPaymentMethod('saved');
    store.togglePickerSelection('saved');
    store.confirm(card);
    expect(store.selectedPaymentMethodId()).toBeNull();
    await store.openManage();
    expect(store.picker()).toBeNull();
    expect(store.isOpen()).toBe(true);
    await store.openPicker({ selectedPaymentMethodId: ' saved ', onSelect });
    expect(load).toHaveBeenCalledOnce();
    expect(store.component()?.name).toBe('PaymentPopup');
    store.togglePickerSelection(' ');
    store.selectPickerPaymentMethod(' ');
    expect(store.selectedPaymentMethodId()).toBe('saved');
    store.togglePickerSelection('saved');
    expect(store.selectedPaymentMethodId()).toBeNull();
    store.togglePickerSelection(' new ');
    expect(store.selectedPaymentMethodId()).toBe('new');
    store.selectPickerPaymentMethod(' saved ');
    store.confirm(card);
    expect(onSelect).toHaveBeenCalledWith(card);
    expect(onSelect.mock.calls[0][0]).not.toBe(card);
    expect(store.isOpen()).toBe(false);
  });

  it.each(['close', 'switch'])('does not open a stale picker after %s during loading', async reason => {
    const { store, activeUserId } = setup();
    const pending = store.openPicker({ onSelect: vi.fn() });
    if (reason === 'close') store.close();
    else activeUserId.set('next');
    await pending;
    expect(store.isOpen()).toBe(false);
    expect(store.picker()).toBeNull();
    await store.openHistory();
    TestBed.tick();
    expect(store.isOpen()).toBe(true);
  });

  it('preserves the latest request when the old component load completes last', async () => {
    const { store, load } = setup();
    let finish!: (value: object) => void;
    load.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    const first = store.openHistory();
    const onSelect = vi.fn();
    await store.openPicker({ onSelect });
    finish({ PaymentMethodsPopupComponent: class PaymentPopup {} });
    await first;
    expect(store.picker()?.onSelect).toBe(onSelect);
    expect(store.selectedPaymentMethodId()).toBeNull();
    await store.openHistory();
    expect(store.picker()).toBeNull();
  });

  it('keeps the selected counterparty only in the active history window', async () => {
    const { store, members, activeUserId } = setup();
    const member = { userId: 'guest' };
    await store.openHistory();
    await store.chooseCounterparty();
    const first = members.openActivityInvitePopup.mock.calls[0][0];
    expect(first.initialSelection).toEqual([]);
    first.onApply([member]);
    expect(store.counterparty()).toBe(member);
    await store.chooseCounterparty();
    const second = members.openActivityInvitePopup.mock.calls[1][0];
    expect(second.initialSelection).toEqual([member]);
    second.onApply([]);
    expect(store.counterparty()).toBeNull();
    store.close();
    await store.openHistory();
    first.onApply([member]);
    expect(store.counterparty()).toBeNull();
    const pending = store.chooseCounterparty();
    activeUserId.set('other');
    await pending;
    TestBed.tick();
    expect(members.openActivityInvitePopup).toHaveBeenCalledTimes(2);
    expect(store.isOpen()).toBe(false);
  });

  it('cancels a pending counterparty selection on close even if the same account reopens', async () => {
    const { store, members } = setup();
    let finish!: () => void;
    await store.openHistory();
    members.ensureAssetMemberPickerPopupLoaded.mockReturnValue(new Promise<void>(resolve => { finish = resolve; }));
    const pending = store.chooseCounterparty();
    store.close();
    await store.openHistory();
    finish();
    await pending;
    expect(members.openActivityInvitePopup).not.toHaveBeenCalled();
  });

  it('publishes the refund badge and separate currency totals only for the current viewer', async () => {
    const { store, activeUserId, badge, patch } = setup();
    await store.openHistory();
    expect(store.euroSummary()).toBeNull();
    expect(store.pendingRefundCount()).toBe(0);
    const euroSummary = { currencies: ['EUR'], currency: 'EUR', incoming: 1, outgoing: 2, gross: 0, net: 0, refunded: 0, missingRates: 0 };
    const summary = { spendingTotals: { EUR: 0.1, USD: 3 }, incomeTotals: { EUR: 0.2, HUF: 80 }, pendingRefundCount: 2.8, euroSummary };
    store.applyHistorySummary('wrong', summary);
    expect(patch).not.toHaveBeenCalled();
    store.applyHistorySummary('payer', summary);
    expect(badge).toHaveBeenCalledWith('payer', { paymentRefundsPending: 2 });
    expect(store.euroSummary()).toEqual(euroSummary);
    expect(store.pendingRefundCount()).toBe(2);
    summary.spendingTotals.EUR = 99;
    expect(patch.mock.calls[0][0]({ activities: { events: 3 } })).toEqual({
      activities: { events: 3, paymentRefundsPending: 2 },
      paymentTotals: { incoming: { EUR: 0.2, HUF: 80 }, outgoing: { EUR: 0.1, USD: 3 }, all: { EUR: 0.3, USD: 3, HUF: 80 } }
    });
    store.applyHistorySummary('payer', { ...summary, euroSummary: null, pendingRefundCount: NaN });
    expect(store.euroSummary()).toBeNull();
    expect(store.pendingRefundCount()).toBe(0);
    activeUserId.set('next');
    TestBed.tick();
    expect(store.isOpen()).toBe(false);
  });

  it('rejects confirmation during a profile switch before the close effect runs', async () => {
    const { store, activeUserId, members } = setup();
    const onSelect = vi.fn();
    await store.chooseCounterparty();
    expect(members.ensureAssetMemberPickerPopupLoaded).not.toHaveBeenCalled();
    await store.openPicker({ onSelect });
    activeUserId.set('other');
    store.confirm(card);
    expect(onSelect).not.toHaveBeenCalled();
    expect(store.isOpen()).toBe(false);
  });
});
