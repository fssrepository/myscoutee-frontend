import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { UI_TRANSLATIONS } from '@fssrepository/myscoutee-components';
import { WorkspaceDeploymentConfigurationService } from '../../../../shared/core/base/services/platform/workspace-deployment-configuration.service';
import type { SavedPaymentMethodDto } from '../../../../shared/core/contracts/payments/payment-method.interface';
import { PaymentMethodsPopupStore } from '../../../../shared/ui/context/stores/payment/payment-methods-popup.store';
import { EventPaymentInputComponent } from './event-payment-input.component';

const card: SavedPaymentMethodDto = {
  id: 'saved', status: 'active', provider: 'stripe', brand: 'Visa', last4: '4242',
  expiryMonth: 2, expiryYear: 2031, cardholderName: 'Member', artworkKey: '', artworkUrl: '',
  createdAtIso: '', updatedAtIso: ''
};

function setup() {
  const paymentProviderId = signal<string | null>('stripe');
  const openPicker = vi.fn();
  TestBed.configureTestingModule({ providers: [
    { provide: PaymentMethodsPopupStore, useValue: { openPicker } },
    { provide: WorkspaceDeploymentConfigurationService, useValue: { paymentProviderId } },
    { provide: UI_TRANSLATIONS, useValue: { revision: signal(0), translate: (key: string) => key,
      translateParams: (key: string) => key } }
  ] });
  const fixture = TestBed.createComponent(EventPaymentInputComponent);
  const component = fixture.componentInstance;
  const set = (key: string, value: unknown) => fixture.componentRef.setInput(key, value);
  return { fixture, component, set, paymentProviderId, openPicker };
}

describe('Event checkout payment input', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('uses the deployment logo and opens a picker with the current saved method', () => {
    const { fixture, component, set, openPicker } = setup();
    set('totalAmount', 12.34);
    set('currency', 'EUR');
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.textContent).toContain('EUR 12.34');
    expect(root.querySelector('img')?.getAttribute('src')).toBe('assets/payment-providers/stripe.svg');
    root.querySelector('button')!.click();
    expect(openPicker.mock.calls[0][0].selectedPaymentMethodId).toBeNull();
    set('paymentMethod', card);
    fixture.detectChanges();
    expect(root.querySelector('app-payment-card')).toBeTruthy();
    root.querySelector('button')!.click();
    expect(openPicker.mock.calls[1][0].selectedPaymentMethodId).toBe('saved');
    const changed = vi.spyOn(component.paymentMethodChange, 'emit');
    openPicker.mock.calls[1][0].onSelect(card);
    expect(changed).toHaveBeenCalledWith(card);
  });

  it('honors read-only and disabled state before opening and after the picker resolves', () => {
    const { fixture, component, set, openPicker } = setup();
    const open = () => component['openPaymentMethodPicker'](new Event('click'));
    const changed = vi.spyOn(component.paymentMethodChange, 'emit');
    open();
    set('paymentMethodReadOnly', true);
    open();
    openPicker.mock.calls[0][0].onSelect(card);
    set('paymentMethodReadOnly', false);
    set('paymentMethodSelectionDisabled', true);
    open();
    openPicker.mock.calls[0][0].onSelect(card);
    expect(openPicker).toHaveBeenCalledOnce();
    expect(changed).not.toHaveBeenCalled();
    set('paymentMethodSelectionDisabled', false);
    fixture.destroy();
    openPicker.mock.calls[0][0].onSelect(card);
    expect(changed).not.toHaveBeenCalled();
  });

  it('distinguishes cash, custom labels, mismatched cards and read-only receipts', () => {
    const { component, set, paymentProviderId } = setup();
    const presentation = component['presentation'];
    paymentProviderId.set(null);
    expect(presentation()).toMatchObject({
      providerLabel: 'event.editor.payment.cash.only', status: 'event.editor.payment.cash.status', showMethod: false
    });
    set('paymentMethod', card);
    expect(component['paymentCard']()?.updateNeeded).toBe(true);
    expect(presentation().showMethod).toBe(true);
    set('paymentMethodReadOnly', true);
    expect(component['paymentCard']()).toMatchObject({ disabled: true, updateNeeded: false });
    set('paymentMethodReadOnly', false);
    set('paymentMethod', { ...card, provider: undefined });
    expect(component['paymentCard']()?.updateNeeded).toBe(false);
    set('paymentMethod', null);
    expect(component['paymentCard']()).toBeNull();
    set('providerLabel', ' Branch ');
    expect(presentation()).toMatchObject({ providerLabel: 'Branch', providerLogo: null, providerIcon: 'verified' });
    set('config', { title: 'Title', subtitle: 'Details', paymentIntegrationEnabled: true });
    set('provider', ' BARION ');
    expect(presentation()).toMatchObject({ title: 'Title', subtitle: 'Details', providerLabel: 'Barion',
      status: 'event.editor.payment.gateway.note' });
    set('statusTone', 'success');
    expect(presentation().status).toBe('event.editor.payment.ready.redirect');
    set('provider', 'stripe');
    set('statusLabel', 'Paid');
    set('note', 'Note');
    expect(presentation()).toMatchObject({ providerLabel: 'Stripe', status: 'Paid' });
    set('statusTone', 'neutral');
    expect(presentation().status).toBe('Note');
  });
});
