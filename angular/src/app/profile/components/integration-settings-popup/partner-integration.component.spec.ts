import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { IntegrationSettingsPopupComponent } from '@fssrepository/myscoutee-base/app/profile/components/integration-settings-popup/integration-settings-popup.component';
import { IntegrationSettingsStore } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/profile/integration-settings.store';
import { IntegrationService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/integrations/integration.service';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { PaymentMethodsService } from '../../../shared/core/base/services/payments/payment-methods.service';
import { PartnerIntegrationComponent } from './partner-integration.component';

describe('Partner integration in the shared settings popup', () => {
  function render(admin: boolean) {
    const store = {
      settings: signal({
        baseUrl: '/api', maxBatchSize: 10, maxActiveTokens: 3, tokens: [],
        affiliate: { url: '/partner', registered: 2, revenue: { purchases: 7, eventBookings: 1 } },
        participants: { registered: 3, imported: 5 }
      }),
      busy: signal(false), loading: signal(false), dirty: signal(false), mcp: signal(null),
      error: signal(''), contextVersion: signal(1), open: vi.fn(), close: vi.fn(), reload: vi.fn()
    };
    const currency = signal(0);
    TestBed.configureTestingModule({
      imports: [PartnerIntegrationComponent],
      providers: [
        { provide: IntegrationService, useValue: { absoluteBaseUrl: (path: string) => 'https://example.test' + path } },
        { provide: ExplanationGuideService, useValue: { registerContext: () => vi.fn() } },
        { provide: PaymentMethodsService, useValue: { summaryCurrencyRevision: currency } }
      ]
    }).overrideComponent(IntegrationSettingsPopupComponent, {
      set: { providers: [{ provide: IntegrationSettingsStore, useValue: store }] }
    });
    const fixture = TestBed.createComponent(PartnerIntegrationComponent);
    fixture.componentRef.setInput('adminMode', admin);
    fixture.componentRef.setInput('roleReadOnly', admin);
    fixture.detectChanges();
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    expect(root.querySelectorAll('app-integration-settings-popup')).toHaveLength(1);
    expect(root.querySelector('[data-guide-field="integration-tokens"]')).not.toBeNull();
    expect(store.open).toHaveBeenCalledExactlyOnceWith(admin, admin);
    return { fixture, root, currency, store };
  }

  it('uses the same settings for the participant counts, revenue and currency refresh', () => {
    const { fixture, root, currency, store } = render(false);
    expect(root.querySelector('[data-guide-field="affiliate-link"] .integration-count-badge')?.textContent).toBe('2');
    expect(root.querySelector('.integration-section-actions .integration-count-badge')?.textContent).toContain('3 / 5');
    root.querySelector<HTMLButtonElement>('[data-guide-control="affiliate-revenue"] button')!.click();
    fixture.detectChanges();
    expect(root.querySelector('[data-guide-field="revenue-purchases"] dd')?.textContent).toBe('7');
    currency.set(1);
    fixture.detectChanges();
    expect(store.reload).toHaveBeenCalledOnce();
  });

  it('keeps the active currency on revenue and returns to the integration on close', () => {
    const { fixture, store, root } = render(false);
    const component = fixture.componentInstance as any;
    const { affiliate } = store.settings();
    store.settings.set({ ...store.settings(), affiliate: { ...affiliate, revenue: Object.assign({}, affiliate.revenue, {
      euroSummary: { currency: 'EUR', missingRates: 0, gross: 72, refunded: 2, net: 70 }
    }) } });
    root.querySelector<HTMLButtonElement>('[data-guide-control="affiliate-revenue"] button')!.click();
    fixture.detectChanges();
    expect(root.querySelector('[data-guide-field="revenue-net"] dd')?.textContent).toContain('70.00 EUR');
    const model = component.revenuePopupModel();
    expect(model.headerControls[0].trigger.label).toBe('EUR');
    model.onMenuSelect();
    expect(component.currencyPickerOpen()).toBe(true);
    model.onClose();
    expect(component.revenueOpen()).toBe(false);
  });

  it('leaves out the revenue action while settings are unavailable', () => {
    const { fixture, store } = render(false);
    const component = fixture.componentInstance as any;
    store.settings.set(null!);
    expect(component.heading().headerControls).toEqual([]);
    expect(component.affiliateUrl()).toBe('https://example.test');
    expect(component.revenue()).toMatchObject({ purchases: 0, eventBookings: 0, euroSummary: null });
  });

  it('offers the admin client without partner counters or a currency reload', () => {
    const { fixture, root, currency, store } = render(true);
    const component = fixture.componentInstance as any;
    component.heading().onMenuSelect();
    expect(component.revenueOpen()).toBe(false);
    expect(component.clientDownloadActions[0].href()).toContain('myscoutee-client-admin#documentation');
    expect(root.querySelector('.integration-client-download')).not.toBeNull();
    expect(root.querySelector('[data-guide-field="affiliate-link"]')).toBeNull();
    expect(root.querySelector('[data-guide-control="affiliate-revenue"] button')).toBeNull();
    currency.set(1);
    fixture.detectChanges();
    expect(store.reload).not.toHaveBeenCalled();
  });
});
