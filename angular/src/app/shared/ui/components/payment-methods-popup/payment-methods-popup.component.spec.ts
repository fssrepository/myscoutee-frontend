import '@angular/compiler';
import { CUSTOM_ELEMENTS_SCHEMA, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { DialogStore, I18nPipe, UI_TRANSLATIONS } from '@fssrepository/myscoutee-components';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { AssetsService, EventsService, I18nService, PaymentMethodsService, WorkspaceDeploymentConfigurationService, WorkspaceUsersService } from '../../../core';
import type { PaymentHistoryItemDto, SavedPaymentMethodDto } from '../../../core/contracts/payments/payment-method.interface';
import { ActivitiesPopupStore } from '../../context/stores/activity/activities-popup.store';
import { AssetStore } from '../../context/stores/asset/asset.store';
import { AssetPopupStore } from '../../context/stores/asset/asset-popup.store';
import { EventCheckoutDialogStore } from '../../context/stores/event/event-checkout-dialog.store';
import { PaymentMethodsPopupStore } from '../../context/stores/payment/payment-methods-popup.store';
import { WorkspaceUserProfileStore } from '../../context/stores/profile/workspace-user-profile.store';
import { RowViewPipe } from '../../converters/row-view.pipe';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PaymentMethodsPopupComponent } from './payment-methods-popup.component';

function history(direction = 'all') {
  const payment = { id: 'paid', direction: 'expense', canRequestRefund: true };
  const untouched = { id: 'other', direction: 'expense' };
  let rows: any[] = [payment, untouched];
  const list = {
    patchVisibleItem: vi.fn((predicate, patch) => {
      const index = rows.findIndex(predicate);
      if (index < 0) return false;
      rows[index] = patch(rows[index]);
      return true;
    }),
    reinsertVisibleItem: vi.fn(item => { rows.push(item); return true; }),
    removeVisibleItems: vi.fn(predicate => { rows = rows.filter(row => !predicate(row)); })
  };
  const component = Object.assign(Object.create(PaymentMethodsPopupComponent.prototype), {
    activeUserId: () => 'payer', historyList: () => list, historyDirectionRef: signal(direction),
    store: { applyHistorySummary: vi.fn(), counterparty: () => null }, revisionRef: signal(7), loadAllHistory: vi.fn()
  });
  return { component, list, rows: () => rows, untouched };
}

const mutation = {
  item: { id: 'refund', direction: 'income', status: 'refund_requested' },
  items: [
    { id: 'paid', direction: 'expense', canRequestRefund: false },
    { id: 'refund', direction: 'income', status: 'refund_requested' }
  ],
  spendingTotals: { EUR: 100 }, incomeTotals: { EUR: 0 }, pendingRefundCount: 1
};

describe('Payment history mutation reconciliation', () => {
  it('patches canonical rows and inserts a refund without reloading or duplicating on replay', () => {
    const { component, list, rows, untouched } = history();
    component.applyPaymentHistoryMutation(mutation);
    component.applyPaymentHistoryMutation(mutation);
    expect(rows()).toEqual([mutation.items[0], untouched, mutation.items[1]]);
    expect(rows()[1]).toBe(untouched);
    expect(list.reinsertVisibleItem).toHaveBeenCalledTimes(1);
    expect(component.revisionRef()).toBe(7);
    expect(component.loadAllHistory).not.toHaveBeenCalled();
    expect(component.store.applyHistorySummary).toHaveBeenCalledWith('payer', mutation);
  });

  it('keeps an incoming refund out of the expense filter while patching its original payment', () => {
    const { component, list, rows } = history('expenses');
    component.applyPaymentHistoryMutation(mutation);
    expect(rows().map(row => row.id)).toEqual(['paid', 'other']);
    expect(rows()[0].canRequestRefund).toBe(false);
    expect(list.reinsertVisibleItem).not.toHaveBeenCalled();
    expect(component.revisionRef()).toBe(7);
  });
});

describe('Payment history status semantics', () => {
  it.each([
    ['approved', 'success'], ['authorized', 'success'], ['captured', 'success'], ['succeeded', 'success'],
    ['pending', 'warning'], ['authorization_pending', 'warning'], ['customer_action_required', 'warning'],
    ['requires_action', 'warning'], ['requires_capture', 'warning'], ['refund_requested', 'warning'],
    ['failed', 'danger'], ['declined', 'danger'], ['expired', 'danger'], ['cancelled', 'danger'], ['deleted', 'danger'],
    ['released', 'accent'], ['refunded', 'accent'], ['partially_refunded', 'accent'],
    ['created', 'info'], ['unknown', 'muted']
  ])('%s has the same %s status badge for payer and recipient', (status, tone) => {
    const component = Object.assign(Object.create(PaymentMethodsPopupComponent.prototype), {
      i18n: { translate: (key: string) => key }
    });
    for (const direction of ['income', 'expense']) {
      const row = component.historyRow({ id: 'receipt', provider: 'bank-transfer', amount: 25,
        currency: 'EUR', createdAtIso: '2026-10-14T12:00:00Z', status, direction });
      expect(row.badges.find((badge: any) => badge.position === 'top-right')).toMatchObject({ tone });
      expect(row.surfaceTone).toBe(status === 'deleted' ? 'muted' : direction === 'income' ? 'success' : 'danger');
    }
  });
});

describe('Payment methods popup', () => {
  const paymentUrl = 'https://checkout.example/register?id=attempt';
  const registration = {
    id: 'attempt', provider: 'example', status: 'pending', paymentUrl,
    expiresAtIso: '2031-02-01T10:05:00Z', replacesPaymentMethodId: null
  };
  const card: SavedPaymentMethodDto = {
    id: 'saved', status: 'active', provider: 'stripe', brand: 'Visa', last4: '4242',
    expiryMonth: 2, expiryYear: 2031, cardholderName: 'Member', artworkKey: '', artworkUrl: '',
    createdAtIso: '', updatedAtIso: ''
  };

  function transaction(fields: Partial<PaymentHistoryItemDto> = {}): PaymentHistoryItemDto {
    return {
      id: 'charge', sourceId: 'trip', direction: 'expense', provider: 'stripe', paymentMethodId: 'removed',
      status: 'captured', amount: 40, currency: 'EUR', bookingStatus: 'confirmed', auditKind: 'payment',
      createdAtIso: '2031-02-01T10:00:00Z', ...fields
    };
  }

  function setup(localMode = false) {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    vi.setSystemTime(new Date('2031-02-01T10:00:00Z'));
    const methods = {
      summaryCurrencyRevision: signal(0), localModeEnabled: localMode,
      queryPage: vi.fn(), queryAllHistory: vi.fn(), requestRefund: vi.fn(), approveRefund: vi.fn(),
      deleteCashReceipt: vi.fn(), beginRegistration: vi.fn().mockResolvedValue(registration),
      refreshRegistration: vi.fn().mockResolvedValue(registration), deletePaymentMethod: vi.fn()
    };
    const store = {
      isOpen: signal(true), picker: signal<object | null>({}), selectedPaymentMethodId: signal<string | null>(null),
      euroSummary: signal<{ currency: string; incoming: number; outgoing: number; missingRates: number } | null>(null),
      counterparty: signal<{ userId: string; name: string } | null>(null), applyHistorySummary: vi.fn(), pendingRefundCount: signal(0),
      selectPickerPaymentMethod: vi.fn(), togglePickerSelection: vi.fn(), confirm: vi.fn(), close: vi.fn()
    };
    const deployment = {
      paymentProviderId: signal<string | null>('stripe'), paymentCardsAvailable: signal(true),
      applyPaymentProviderId: vi.fn(), applyPaymentProviderChangeResponse: vi.fn()
    };
    const dialog = { open: vi.fn() };
    const events = { loadEventDetailById: vi.fn(), queryKnownRecordById: vi.fn(), loadCheckoutPaymentAudit: vi.fn() };
    const eventDialog = { open: vi.fn() };
    const assets = { peekOwnedAssetById: vi.fn(), loadOwnedAssetDetailById: vi.fn(), queryVisibleAssets: vi.fn() };
    const editor = { openAssetEditorEdit: vi.fn() };
    const revision = signal(0);
    const translateParams = vi.fn((key: string, params: Record<string, unknown>) =>
      [revision() ? 'hu' : 'en', key, ...Object.values(params)].join(' '));
    const unregister = vi.fn();
    const profile = { activeUserId: signal(' member ') };
    TestBed.configureTestingModule({
      imports: [PaymentMethodsPopupComponent],
      providers: [
        { provide: PaymentMethodsService, useValue: methods },
        { provide: WorkspaceDeploymentConfigurationService, useValue: deployment },
        { provide: PaymentMethodsPopupStore, useValue: store },
        { provide: WorkspaceUserProfileStore, useValue: profile },
        { provide: I18nService, useValue: { revision, translateParams, translate: (key: string) => key } },
        { provide: UI_TRANSLATIONS, useExisting: I18nService },
        { provide: ExplanationGuideService, useValue: { registerContext: () => unregister } },
        { provide: DialogStore, useValue: dialog },
        { provide: WorkspaceUsersService, useValue: {} },
        { provide: EventsService, useValue: events },
        { provide: ActivitiesPopupStore, useValue: { ensureActivitiesPopupLoaded: vi.fn() } },
        { provide: EventCheckoutDialogStore, useValue: eventDialog },
        { provide: AssetsService, useValue: assets },
        { provide: AssetStore, useValue: editor },
        { provide: AssetPopupStore, useValue: { ensureAssetPopupLoaded: vi.fn() } }
      ]
    }).overrideComponent(PaymentMethodsPopupComponent, {
      set: { imports: [I18nPipe, RowViewPipe], schemas: [CUSTOM_ELEMENTS_SCHEMA] }
    });
    const fixture = TestBed.createComponent(PaymentMethodsPopupComponent);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    const frame = (): HTMLIFrameElement | null => fixture.nativeElement.querySelector('iframe');
    const hold = (): string | null => fixture.nativeElement.querySelector('.payment-methods-popup__hold')?.textContent ?? null;
    const read = () => firstValueFrom(component['loadCards']({
      ...component['query'](), page: 0, pageSize: 6, filters: { revision: 0 }
    } as Parameters<typeof component['loadCards']>[0]));
    function menu(id: string, method: SavedPaymentMethodDto) {
      component['onCardMenuSelect']({ id, sourceEvent: new Event('click'), context: { item: method } } as Parameters<typeof component['onCardMenuSelect']>[0]);
    }
    function header(action: string) {
      const select = component['cardsPopupModel']().onMenuSelect!;
      select({ itemSelect: { sourceEvent: new Event('click'), context: { action } } } as Parameters<typeof select>[0]);
    }
    return { fixture, component, methods, deployment, store, dialog, revision, translateParams, profile,
      frame, hold, read, menu, header, unregister, events, eventDialog, assets, editor };
  }

  afterEach(() => {
    TestBed.resetTestingModule();
    vi.useRealTimers();
  });

  it.each([
    { provider: 'example', verificationHold: { amount: 125, currency: 'HUF' }, label: 'payment.registration.hold' },
    { provider: 'barion', verificationHold: { amount: 1, currency: 'EUR', simulated: true }, label: 'payment.registration.hold.simulated' },
    { provider: 'stripe', verificationHold: undefined, label: null }
  ])('renders the supplied URL and optional verification terms for $provider', async ({ provider, verificationHold, label }) => {
    const { component, fixture, methods, frame, hold, translateParams, revision } = setup();
    methods.beginRegistration.mockResolvedValue({ ...registration, provider, verificationHold });
    await component['beginRegistration'](null);
    fixture.detectChanges();
    const active = frame()!;
    expect(active.src).toBe(paymentUrl);
    expect(active.getAttribute('allow')).toBe('payment');
    const logo: HTMLImageElement = fixture.nativeElement.querySelector('.payment-methods-popup__provider-brand img');
    expect(logo.getAttribute('src')).toBe('assets/payment-providers/' + provider + '.svg');
    expect(logo.alt).toBe(provider.charAt(0).toUpperCase() + provider.slice(1));
    if (verificationHold) {
      expect(translateParams).toHaveBeenCalledWith(label, { amount: expect.stringContaining(String(verificationHold.amount)) });
      expect(hold()).toContain('en ' + label);
    } else {
      expect(hold()).toBeNull();
      expect(translateParams).not.toHaveBeenCalled();
    }
    fixture.detectChanges();
    expect(translateParams).toHaveBeenCalledTimes(label ? 1 : 0);
    revision.update(value => value + 1);
    fixture.detectChanges();
    expect(frame()).toBe(active);
    if (label) expect(hold()).toContain('hu ' + label);
    component['registrationPopupModel']().onClose!(new Event('click'));
    fixture.detectChanges();
    expect(frame()).toBeNull();
  });

  it('uses the server status after a matching completion signal and ignores unrelated messages', async () => {
    const { component, methods, fixture, store, frame } = setup();
    const message = (origin: string, data: unknown) => window.dispatchEvent(new MessageEvent('message', { origin, data }));
    const done = { type: 'myscoutee:payment-method-registration', status: 'completed', registrationId: registration.id };
    const origin = new URL(paymentUrl).origin;
    message(origin, done);
    await component['beginRegistration'](null);
    fixture.detectChanges();
    message('https://unrelated.example', done);
    for (const payload of [null, { ...done, type: 'other' }, { ...done, registrationId: 'old' }, { ...done, status: 'pending' }]) {
      message(origin, payload);
    }
    expect(methods.refreshRegistration).not.toHaveBeenCalled();
    expect(frame()).not.toBeNull();
    message(origin, done);
    await vi.advanceTimersByTimeAsync(0);
    fixture.detectChanges();
    expect(frame()).toBeNull();
    expect(methods.refreshRegistration).toHaveBeenCalledWith('member', 'attempt');
    expect(store.selectPickerPaymentMethod).not.toHaveBeenCalled();
    methods.refreshRegistration.mockResolvedValue({ status: 'completed', paymentMethod: card });
    await vi.advanceTimersByTimeAsync(1500);
    expect(store.selectPickerPaymentMethod).toHaveBeenCalledWith('saved');
    expect(component['error']()).toBe('');
    await vi.advanceTimersByTimeAsync(3000);
    expect(methods.refreshRegistration).toHaveBeenCalledTimes(2);
  });

  it.each(['cancelled', 'expired', 'failed'])('stops polling and translates %s', async status => {
    const { component, methods, store } = setup();
    await component['beginRegistration']('old');
    methods.refreshRegistration.mockResolvedValue({ status });
    window.dispatchEvent(new MessageEvent('message', {
      origin: new URL(paymentUrl).origin, data: { type: 'myscoutee:payment-method-registration', registrationId: 'attempt', status }
    }));
    await vi.advanceTimersByTimeAsync(4500);
    expect(methods.refreshRegistration).toHaveBeenCalledOnce();
    expect(component['registration']()).toBeNull();
    expect(component['error']()).toBe('payment.registration.error.' + status);
    expect(store.selectPickerPaymentMethod).not.toHaveBeenCalled();
  });

  it('keeps one registration and one outstanding status request while a provider is slow', async () => {
    const { component, methods, header, store } = setup();
    let resolve!: (value: unknown) => void;
    methods.refreshRegistration.mockReturnValue(new Promise(done => { resolve = done; }));
    header('add-card');
    header('add-card');
    expect(component['busy']()).toBe(true);
    await vi.advanceTimersByTimeAsync(1500);
    expect(methods.beginRegistration).toHaveBeenCalledExactlyOnceWith('member', { replacesPaymentMethodId: null });
    await component['refreshRegistration']();
    expect(methods.refreshRegistration).toHaveBeenCalledOnce();
    store.picker.set(null);
    resolve({ status: 'completed', paymentMethod: card });
    await vi.advanceTimersByTimeAsync(3000);
    expect(store.selectPickerPaymentMethod).not.toHaveBeenCalled();
    expect(component['busy']()).toBe(false);
    expect(component['registration']()).toBeNull();
  });

  it('retries temporary status failures and expires the attempt at its server deadline', async () => {
    const { component, methods, deployment } = setup();
    const error = { code: 'PAYMENT_PROVIDER_CHANGED', currentProvider: 'example' };
    methods.refreshRegistration.mockRejectedValueOnce(Object.assign(new Error('offline'), { error }));
    methods.beginRegistration.mockResolvedValue({ ...registration, expiresAtIso: '2031-02-01T10:00:03Z' });
    await component['beginRegistration'](null);
    await vi.advanceTimersByTimeAsync(1500);
    expect(deployment.applyPaymentProviderChangeResponse).toHaveBeenCalledWith(error);
    expect(component['error']()).toBe('payment.registration.error.status');
    await vi.advanceTimersByTimeAsync(4500);
    expect(component['error']()).toBe('payment.registration.error.expired');
    expect(methods.refreshRegistration).toHaveBeenCalledTimes(2);
    expect(component['registration']()).toBeNull();
  });

  it('rejects invalid URLs and preserves operator configuration errors', async () => {
    const { component, methods, deployment, frame, fixture } = setup();
    const error = { currentProvider: 'example' };
    methods.beginRegistration.mockResolvedValueOnce({ ...registration, paymentUrl: 'javascript:void(0)' })
      .mockRejectedValueOnce(Object.assign(new Error('payment.registration.changed'), { error }))
      .mockRejectedValueOnce('offline').mockResolvedValueOnce({ status: 'expired' });
    for (const key of ['error.page', 'changed', 'error.start', 'error.expired']) {
      await component['beginRegistration'](null);
      fixture.detectChanges();
      expect(component['error']()).toBe('payment.registration.' + key);
      expect(component['busy']()).toBe(false);
      expect(frame()).toBeNull();
    }
    expect(deployment.applyPaymentProviderChangeResponse).toHaveBeenCalledExactlyOnceWith(error);
    expect(methods.refreshRegistration).not.toHaveBeenCalled();
  });

  it.each(['replace-payment-card', 'retokenize-payment-card'])('replaces only the requested card via %s', async action => {
    const { component, methods, deployment, read, menu, fixture, frame } = setup();
    const replacing = { ...registration, replacesPaymentMethodId: ' saved ' };
    methods.beginRegistration.mockResolvedValue(replacing);
    menu(action, card);
    await vi.advanceTimersByTimeAsync(0);
    expect(methods.beginRegistration).toHaveBeenCalledWith('member', { replacesPaymentMethodId: card.id });
    fixture.detectChanges();
    const before = frame();
    methods.queryPage.mockResolvedValue({
      items: [card, { ...card, id: 'keep' }], pendingRegistration: replacing, currentProvider: 'example', total: 2
    });
    const page = await read();
    expect(page.items.map(row => row.id)).toEqual(['registration:attempt', 'keep']);
    expect(page.total).toBe(2);
    expect(component['paymentCard'](page.items[0])).toMatchObject({
      loading: true, disabled: true, loadingLabel: 'payment.registration.pending', paymentMenuActions: []
    });
    expect(deployment.applyPaymentProviderId).toHaveBeenCalledWith('example');
    fixture.detectChanges();
    expect(frame()).toBe(before);
    fixture.destroy();
    await vi.advanceTimersByTimeAsync(3000);
    expect(methods.refreshRegistration).not.toHaveBeenCalled();
  });

  it('resumes pending verification from the card list without forcing a frame open', async () => {
    const { component, methods, deployment, read, frame, fixture } = setup();
    methods.queryPage.mockResolvedValue({ items: [card], total: 6, pendingRegistration: registration, currentProvider: 'none' });
    const page = await read();
    expect(page.total).toBe(6);
    expect(page.items.at(-1)).toMatchObject({ status: 'registering', provider: 'example' });
    expect(deployment.applyPaymentProviderId).toHaveBeenCalledWith(null);
    fixture.detectChanges();
    expect(frame()).toBeNull();
    methods.refreshRegistration.mockResolvedValue({ status: 'completed' });
    await vi.advanceTimersByTimeAsync(1500);
    expect(component['registration']()).toBeNull();
  });

  it('orders active, re-registration and expired cards and confirms only an eligible selection', async () => {
    const { component, methods, store, read, header, deployment } = setup();
    const old = { ...card, id: 'old', expiryMonth: 1 };
    const moved = { ...card, id: 'moved', provider: 'barion' as const };
    const next = { ...card, id: 'next' };
    methods.queryPage.mockResolvedValue({ items: [old, moved, card, next], total: 4, canAdd: true });
    const page = await read();
    expect(page.items.map(row => row.id)).toEqual(['saved', 'next', 'moved', 'old']);
    expect(component['paymentCard'](moved)).toMatchObject({
      requiresRetokenization: true, disabled: true,
      paymentMenuActions: [expect.objectContaining({ id: 'retokenize-payment-card' }), expect.objectContaining({ id: 'delete-payment-card' })]
    });
    for (const method of [old, moved, { ...card, status: 'expired' }, { ...card, expiryMonth: 13 },
      { ...card, expiryMonth: 0 }, { ...card, expiryMonth: 1.5 }, { ...card, expiryYear: Number.NaN }]) {
      component['selectCard'](method, new Event('click'));
    }
    expect(store.togglePickerSelection).not.toHaveBeenCalled();
    component['selectCard'](card, new Event('click'));
    expect(store.togglePickerSelection).toHaveBeenCalledExactlyOnceWith(card.id);
    for (const id of ['old', 'moved', 'absent']) {
      store.selectedPaymentMethodId.set(id);
      header('confirm-card');
    }
    expect(store.confirm).not.toHaveBeenCalled();
    store.selectedPaymentMethodId.set(card.id);
    expect(component['paymentCard'](card).selected).toBe(true);
    header('confirm-card');
    expect(store.confirm).toHaveBeenCalledExactlyOnceWith(card);
    deployment.paymentProviderId.set(null);
    expect(component['paymentCard'](moved).requiresRetokenization).toBe(false);
    vi.setSystemTime(new Date('2031-03-01T00:00:00Z'));
    component.ngDoCheck();
    expect(component['paymentCard'](card).expired).toBe(true);
    header('confirm-card');
    expect(store.confirm).toHaveBeenCalledOnce();
    component['cardsPopupModel']().onClose!(new Event('click'));
    expect(store.close).toHaveBeenCalledOnce();
  });

  it('honors card availability and deletes only after the management dialog is confirmed', async () => {
    const { fixture, component, methods, store, deployment, header, menu, dialog, unregister } = setup();
    store.picker.set(null);
    deployment.paymentCardsAvailable.set(false);
    fixture.detectChanges();
    header('open-cards');
    expect(component['cardsOpen']()).toBe(false);
    deployment.paymentCardsAvailable.set(true);
    header('open-cards');
    expect(component['cardsOpen']()).toBe(true);
    expect(component['paymentCard'](card).paymentMenuActions?.map(action => action.id))
      .toEqual(['replace-payment-card', 'delete-payment-card']);
    component['selectCard'](card, new Event('click'));
    expect(store.togglePickerSelection).not.toHaveBeenCalled();
    menu('delete-payment-card', card);
    expect(methods.deletePaymentMethod).not.toHaveBeenCalled();
    await dialog.open.mock.calls[0][0].onConfirm();
    expect(methods.deletePaymentMethod).toHaveBeenCalledExactlyOnceWith('member', card.id);
    component['cardsPopupModel']().onClose!(new Event('click'));
    expect(component['cardsOpen']()).toBe(false);
    expect(store.close).not.toHaveBeenCalled();
    store.isOpen.set(false);
    fixture.detectChanges();
    expect(unregister).toHaveBeenCalledOnce();
  });

  it('does not open a hosted form for local cards or a missing user', async () => {
    const { component, methods, profile } = setup(true);
    await component['beginRegistration'](null);
    expect(methods.beginRegistration).not.toHaveBeenCalled();
    expect(component['cardsPopupModel']().subtitle).toBe('payment.cards.subtitle.local');
    profile.activeUserId.set(' ');
    expect(() => component['activeUserId']()).toThrow('payment.error.user.required');
  });

  it('changes the history direction once and keeps the selected counterparty and refund badges', () => {
    const { component, store } = setup();
    store.pendingRefundCount.set(3);
    store.counterparty.set({ userId: 'owner', name: 'Owner' });
    const filter = () => component['historyFilterControl']();
    expect(filter()).toMatchObject({
      items: [
        { id: 'payment-history-all', checked: true, counter: 3 },
        { id: 'payment-history-expenses', checked: false, counter: 3 },
        { id: 'payment-history-income', checked: false, counter: undefined }
      ]
    });
    const select = component['mainPopupModel']().onMenuSelect!;
    const start = component['allHistoryQuery']().filters!.revision;
    for (const direction of ['income', 'income', 'expenses', 'all']) {
      select({ itemSelect: { sourceEvent: new Event('click'), context: {
        action: 'set-history-direction', direction
      } } } as Parameters<typeof select>[0]);
      expect(component['allHistoryQuery']().filters).toMatchObject({ direction, counterpartyUserId: 'owner' });
      expect(filter()).toMatchObject({ trigger: { label: 'payment.history.filter.' + direction } });
      if (direction === 'income') expect(component['allHistoryQuery']().filters!.revision).toBe(Number(start) + 1);
    }
    expect(component['allHistoryQuery']().filters!.revision).toBe(Number(start) + 3);
  });

  it('shows neither partial total when an exchange rate is missing and restores both signs on recovery', () => {
    const { component, store } = setup();
    const totals = () => component['historyHeaderTotals']();
    expect(totals()).toEqual([]);
    const amounts = { currency: 'EUR', incoming: 7, outgoing: 25 };
    store.euroSummary.set({ ...amounts, missingRates: 1 });
    expect(totals().map(total => total.text)).toEqual(['EUR −…', 'EUR +…']);
    store.euroSummary.set({ ...amounts, missingRates: 0 });
    expect(totals()).toEqual([
      { tone: 'expense', text: expect.stringMatching(/^EUR −25/) },
      { tone: 'income', text: expect.stringMatching(/^EUR \+7/) }
    ]);
  });

  it.each([
    ['cash-receipt', 'full'], ['event-terms-changed', 'changed.terms'],
    ['assignment-manager-takeover', 'takeover'], ['', 'no.policy'], ['notice-period', 'percent']
  ])('previews the %s policy and waits for refund confirmation', async (ruleId, suffix) => {
    const { component, methods, store, dialog } = setup();
    const row = component['historyItem'](transaction({
      canRequestRefund: true, recipientUserId: 'owner', serviceContext: 'asset',
      refundPreview: { ruleId, currency: 'EUR', paidAmount: 40, refundableAmount: 30, retainedAmount: 10,
        status: 'partial', refundKind: 'percent', refundValue: 75, ruleOffsetValue: 2, ruleOffsetUnit: 'hours' }
    }));
    expect(row.menuActions).toEqual(['paymentSummary', 'askAssetOwner', 'requestRefund']);
    const choose = (id: string) => component['onPaymentHistoryMenuSelect']({
      id, context: { card: row }, sourceEvent: new Event('click')
    } as Parameters<typeof component['onPaymentHistoryMenuSelect']>[0]);
    choose('requestRefund');
    const config = dialog.open.mock.calls[0][0];
    expect(config.message).toContain('EUR +30');
    expect(config.message).toContain('EUR −10');
    expect(config.message).toContain('payment.history.refund.preview.' + suffix);
    expect(methods.requestRefund).not.toHaveBeenCalled();
    const updated = { item: transaction({ refundRequestStatus: 'pending' }) };
    methods.requestRefund.mockResolvedValue(updated);
    await config.onConfirm();
    expect(methods.requestRefund).toHaveBeenCalledExactlyOnceWith('member', 'charge');
    expect(store.applyHistorySummary).toHaveBeenCalledExactlyOnceWith('member', updated);
  });

  it.each(['cash-receipt', 'event'])('applies %s refund approval only after server success', async fulfillmentKind => {
    const { component, methods, store, dialog } = setup();
    const entry = transaction({ fulfillmentKind, auditKind: 'refund', id: 'refund', direction: 'income' });
    expect(component['historyItem'](entry).menuActions).toEqual([]);
    const row = component['historyItem']({ ...entry, canApproveRefund: true });
    expect(row.menuActions).toEqual(['approveRefund']);
    component['onPaymentHistoryMenuSelect']({
      id: 'approveRefund', context: { card: row }, sourceEvent: new Event('click')
    } as Parameters<typeof component['onPaymentHistoryMenuSelect']>[0]);
    const config = dialog.open.mock.calls[0][0];
    expect(config.message).toBe(fulfillmentKind === 'event'
      ? 'payment.history.refund.approve.message' : 'payment.cash.refund.approve.message');
    methods.approveRefund.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ item: entry });
    await expect(config.onConfirm()).rejects.toThrow('offline');
    expect(store.applyHistorySummary).not.toHaveBeenCalled();
    await config.onConfirm();
    expect(methods.approveRefund).toHaveBeenLastCalledWith('member', 'refund');
    expect(store.applyHistorySummary).toHaveBeenCalledExactlyOnceWith('member', { item: entry });
  });

  it('opens a read-only event receipt after card removal and uses the original audited amounts', async () => {
    const { component, methods, events, eventDialog } = setup();
    methods.queryPage.mockResolvedValue({ items: [card] });
    events.loadEventDetailById.mockResolvedValue(null);
    events.queryKnownRecordById.mockResolvedValue({ title: 'Trip', timeframe: 'Friday' });
    events.loadCheckoutPaymentAudit.mockResolvedValue({
      amount: 32, currency: 'GBP', lineItems: [{ id: 'seat' }], pricingSummaryRows: [{ label: 'Trip' }]
    });
    await component['openPaymentSummary'](transaction({ checkoutSessionId: 'initial' }));
    expect(events.loadCheckoutPaymentAudit).toHaveBeenCalledWith('member', 'trip', 'initial');
    expect(eventDialog.open.mock.calls[0][0]).toMatchObject({
      readOnlySummary: true, paymentMethod: null, paymentProvider: 'stripe',
      preloadedCheckoutBasket: { totalAmount: 32, currency: 'GBP', items: [{ label: 'Trip', amount: 32 }],
        lineItems: [{ id: 'seat' }], pricingSummaryRows: [{ label: 'Trip' }] }
    });
  });

  it('preserves the historical method snapshot when the current card list is unavailable', async () => {
    const { component, methods, events, eventDialog } = setup();
    events.loadEventDetailById.mockResolvedValue({ title: 'Trip' });
    await component['openPaymentSummary'](transaction({ paymentMethod: card, status: 'failed', failureReason: ' declined ' }));
    expect(methods.queryPage).not.toHaveBeenCalled();
    expect(eventDialog.open.mock.calls[0][0]).toMatchObject({
      paymentMethod: card, paymentNote: 'declined', readOnlySummary: true, paymentStatusTone: 'danger'
    });
  });

  it.each([true, false])('opens the read-only asset after card removal when audit exists=%s', async hasAudit => {
    const { component, methods, assets, events, editor } = setup();
    methods.queryPage.mockResolvedValue({ items: [] });
    assets.loadOwnedAssetDetailById.mockResolvedValue({
      id: 'trip', type: 'car', title: 'Van', requests: [
        { userId: 'member', booking: { paymentSessionId: 'other', quantity: 6 } },
        { userId: 'member', booking: { paymentSessionId: 'initial', quantity: 2, acceptedPolicyIds: ['policy'] } }
      ]
    });
    events.loadCheckoutPaymentAudit.mockResolvedValue(hasAudit ? {
      auditKind: 'booking_price_revision', amount: 32, currency: 'GBP', bookingQuantity: 3,
      lineItems: [{ id: 'seat', label: 'Seat', amount: 32, currency: 'GBP' }]
    } : null);
    await component['openPaymentSummary'](transaction({ fulfillmentKind: 'client', checkoutSessionId: 'initial' }));
    expect(component['error']()).toBe('');
    expect(editor.openAssetEditorEdit.mock.calls[0][0]).toMatchObject({
      readOnly: true, runtimeAssignment: { quantity: hasAudit ? 3 : 2, editable: false },
      checkout: { mode: 'payment-summary', paymentMethod: null, acceptedPolicyIds: ['policy'],
        refundPolicyUnavailable: !hasAudit, pricingPreview: {
          totalAmount: hasAudit ? 32 : 40, currency: hasAudit ? 'GBP' : 'EUR',
          rows: [{ label: hasAudit ? 'Seat' : 'Van' }]
        }
      }
    });
  });

  it.each(['event', 'client'])('reports missing %s sources without showing an empty receipt', async fulfillmentKind => {
    const { component, events, assets, editor, eventDialog } = setup();
    events.loadEventDetailById.mockResolvedValue(null);
    assets.queryVisibleAssets.mockResolvedValue([]);
    await component['openPaymentSummary'](transaction({ paymentMethodId: null, fulfillmentKind }));
    expect(component['error']()).toBe(fulfillmentKind === 'event'
      ? 'payment.summary.error.source.unavailable' : 'payment.summary.error.asset.unavailable');
    expect(eventDialog.open).not.toHaveBeenCalled();
    expect(editor.openAssetEditorEdit).not.toHaveBeenCalled();
  });
});
