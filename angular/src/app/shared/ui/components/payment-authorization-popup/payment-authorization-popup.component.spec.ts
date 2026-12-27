import { CUSTOM_ELEMENTS_SCHEMA, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { I18nPipe, UI_TRANSLATIONS } from '@fssrepository/myscoutee-components';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PaymentAuthorizationService, type PaymentAuthorizationWaitingSurface } from '../../../core/base/services/payments/payment-authorization.service';
import { PaymentAuthorizationPopupComponent } from './payment-authorization-popup.component';

describe('Payment authorization popup', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('keeps the active authentication form mounted across checks and removes it when finished', () => {
    const waitingSurface = signal<PaymentAuthorizationWaitingSurface | null>(null);
    const authorization = { waitingSurface, receiveProviderStatus: vi.fn(), closeWaitingSurface: vi.fn() };
    TestBed.configureTestingModule({
      imports: [PaymentAuthorizationPopupComponent],
      providers: [
        { provide: PaymentAuthorizationService, useValue: authorization },
        { provide: UI_TRANSLATIONS, useValue: { revision: signal(0), translate: (key: string) => key } }
      ]
    }).overrideComponent(PaymentAuthorizationPopupComponent, {
      set: { imports: [I18nPipe], schemas: [CUSTOM_ELEMENTS_SCHEMA] }
    });
    const fixture = TestBed.createComponent(PaymentAuthorizationPopupComponent);
    const frame = (): HTMLIFrameElement | null => fixture.nativeElement.querySelector('iframe');
    fixture.detectChanges();
    expect(frame()).toBeNull();
    expect(fixture.componentInstance['sourceUrl']()).toBeNull();
    const popup = fixture.componentInstance['popupModel']();
    expect(popup.closeOnBackdrop).toBe(false);
    window.dispatchEvent(new MessageEvent('message', { data: null }));
    waitingSurface.set({ id: 'attempt', url: 'https://payments.example/auth' });
    fixture.detectChanges();
    const active = frame()!;
    expect(active.src).toBe('https://payments.example/auth');
    const permissions = active.getAttribute('sandbox')!.split(' ');
    expect(permissions).toContain('allow-forms');
    expect(permissions).not.toContain('allow-top-navigation');
    fixture.detectChanges();
    expect(frame()).toBe(active);
    window.dispatchEvent(new MessageEvent('message', {
      source: active.contentWindow,
      origin: 'https://another.example',
      data: { source: 'myscoutee-payment-simulator', type: 'payment-authorization', id: 'attempt', status: 'captured' }
    }));
    const origin = 'https://payments.example';
    const data = { source: 'myscoutee-payment-simulator', type: 'payment-authorization', id: 'attempt', status: 'captured' };
    const send = (payload: unknown, source = active.contentWindow) =>
      window.dispatchEvent(new MessageEvent('message', { origin, source, data: payload }));
    send(data, window);
    send(null);
    send({ ...data, source: 'unrelated' });
    send({ ...data, type: 'configuration' });
    expect(authorization.receiveProviderStatus).not.toHaveBeenCalled();
    send({ source: data.source, type: data.type });
    expect(authorization.receiveProviderStatus).toHaveBeenCalledExactlyOnceWith('', '');
    authorization.receiveProviderStatus.mockClear();
    send(data);
    expect(authorization.receiveProviderStatus).toHaveBeenCalledExactlyOnceWith('attempt', 'captured');
    waitingSurface.set({ id: 'attempt', url: 'http://[' });
    send(data);
    expect(authorization.receiveProviderStatus).toHaveBeenCalledOnce();
    popup.onClose!(new Event('click'));
    expect(authorization.closeWaitingSurface).toHaveBeenCalledOnce();
    waitingSurface.set(null);
    fixture.detectChanges();
    expect(frame()).toBeNull();
  });
});
