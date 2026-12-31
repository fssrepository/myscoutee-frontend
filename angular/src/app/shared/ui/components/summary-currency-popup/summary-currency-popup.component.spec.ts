import { signal } from '@angular/core';
import { By } from '@angular/platform-browser';
import { TestBed } from '@angular/core/testing';
import { UI_TRANSLATIONS } from '@fssrepository/myscoutee-components';
import { PaymentMethodsService } from '../../../core/base/services/payments/payment-methods.service';
import { HttpPaymentMethodsService } from '../../../core/http/services/payments/payment-methods.service';
import { LocalPaymentMethodsService } from '../../../core/local/source/services/payments/payment-methods.service';
import { WorkspaceUserProfileStore } from '../../context/stores/profile/workspace-user-profile.store';
import { SummaryCurrencyPopupComponent } from './summary-currency-popup.component';

describe('SummaryCurrencyPopupComponent', () => {
  function picker(summary: object = { currency: 'HUF', currencies: ['EUR', 'HUF'] }) {
    const activeUserId = signal('member');
    const selectSummaryCurrency = vi.fn().mockResolvedValue(undefined);
    TestBed.configureTestingModule({ providers: [
      { provide: UI_TRANSLATIONS, useValue: { revision: signal(0), translate: (key: string) => key } },
      { provide: WorkspaceUserProfileStore, useValue: { activeUserId } },
      { provide: HttpPaymentMethodsService, useValue: { selectSummaryCurrency } },
      { provide: LocalPaymentMethodsService, useValue: { selectSummaryCurrency } }
    ] });
    const fixture = TestBed.createComponent(SummaryCurrencyPopupComponent);
    fixture.componentRef.setInput('summary', summary);
    fixture.detectChanges();
    const popup = fixture.componentInstance;
    const closed = vi.fn();
    popup.closed.subscribe(closed);
    return { fixture, popup, closed, selectSummaryCurrency, activeUserId, payments: TestBed.inject(PaymentMethodsService) };
  }

  afterEach(() => TestBed.resetTestingModule());

  it('saves once and refreshes the payment and partner totals after success', async () => {
    const { popup, payments, closed, selectSummaryCurrency } = picker();
    expect(popup['trigger']().label).toBe('HUF');
    expect(popup['items']()).toMatchObject([{ checked: false }, { checked: true }]);
    const saving = popup['save']();
    popup['model']().onMenuSelect!({} as never);
    popup['model']().onClose!(new Event('click'));
    expect(popup['items']()[0].disabled).toBe(true);
    expect(closed).not.toHaveBeenCalled();
    await saving;
    expect(selectSummaryCurrency).toHaveBeenCalledExactlyOnceWith('member', 'HUF');
    expect(payments.displayExchange().currency).toBe('HUF');
    expect(payments.summaryCurrencyRevision()).toBe(1);
    expect(closed).toHaveBeenCalledOnce();
  });

  it('keeps the previous currency on failure and allows dismissal of a legacy picker', async () => {
    const { popup, payments, closed, selectSummaryCurrency } = picker({});
    expect(popup['items']()).toMatchObject([{ label: 'EUR', checked: true }]);
    selectSummaryCurrency.mockRejectedValueOnce(new Error('offline'));
    await popup['save']();
    expect(popup['model']().errorMessage).toBe('payment.currency.save.error');
    expect(payments.summaryCurrencyRevision()).toBe(0);
    expect(closed).not.toHaveBeenCalled();
    popup['model']().onClose!(new Event('click'));
    expect(closed).toHaveBeenCalledOnce();
  });

  it('ignores an old menu after switching to a group profile', async () => {
    const { popup, activeUserId, selectSummaryCurrency } = picker();
    activeUserId.set('profile:work');
    await popup['save']();
    expect(selectSummaryCurrency).not.toHaveBeenCalled();
  });

  it('does not apply the previous profile currency to a newly selected profile', async () => {
    const { popup, payments, closed, activeUserId } = picker();
    const saving = popup['save']();
    activeUserId.set('profile:work');
    await saving;
    expect(payments.displayExchange().currency).toBe('EUR');
    expect(payments.summaryCurrencyRevision()).toBe(0);
    expect(closed).not.toHaveBeenCalled();
  });

  it('updates the displayed menu choice and ignores a late error after switching profiles', async () => {
    const { fixture, popup, selectSummaryCurrency, activeUserId } = picker();
    fixture.debugElement.query(By.css('[data-guide-control="summary-currency"]'))
      .triggerEventHandler('itemSelect', { item: { id: 'EUR' } });
    expect(popup['trigger']().label).toBe('EUR');
    selectSummaryCurrency.mockRejectedValueOnce(new Error('offline'));
    const saving = popup['save']();
    activeUserId.set('profile:work');
    await saving;
    expect(selectSummaryCurrency).toHaveBeenCalledExactlyOnceWith('member', 'EUR');
    expect(popup['model']().errorMessage).toBeNull();
  });
});
