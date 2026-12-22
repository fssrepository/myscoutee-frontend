import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { PopupModel } from '@fssrepository/myscoutee-components';
import { WorkspaceDeploymentConfigurationService } from '../../../../../../../core/base/services/platform/workspace-deployment-configuration.service';
import { PricingBuilder } from '../../../../../../../core/base/builders';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import type { PricingConfig } from '../../../../../../../core/contracts';
import { FormFlowPopupStore, type FormFlowPricingEditorPopupState } from '../../../flow/form-flow-popup.store';
import { PricingEditorPopupComponent } from './pricing-editor-popup.component';

interface PopupView {
  onBasePriceChange(value: number): void;
  popupModel: PopupModel;
  workingPricing: PricingConfig;
  currencyOptions(): readonly string[];
}

describe('Shared pricing editor popup view', () => {
  beforeEach(() => TestBed.configureTestingModule({
    imports: [PricingEditorPopupComponent],
    providers: [{ provide: I18nService, useValue: {
      translate: (key: string) => key, revision: signal(0), currentLanguage: signal('en')
    } }]
  }));
  afterEach(() => TestBed.resetTestingModule());

  function create(readOnly = false, currency = 'USD') {
    const fixture = TestBed.createComponent(PricingEditorPopupComponent);
    const value = { ...PricingBuilder.createDefaultPricingConfig('event'), enabled: true, basePrice: 10, currency };
    const popup: FormFlowPricingEditorPopupState = {
      ownerId: 'pricing-owner', title: 'Pricing', subtitle: '', zIndex: 22000,
      value, config: { context: 'event', embedded: true, showPreview: false }, readOnly, canSave: false
    };
    fixture.componentRef.setInput('popup', popup);
    fixture.detectChanges();
    return { fixture, popup, value, view: fixture.componentInstance as unknown as PopupView };
  }

  it('retains the saved currency while realtime currency choices change', async () => {
    const { fixture, view } = create(false, 'HUF');
    const deployment = TestBed.inject(WorkspaceDeploymentConfigurationService);
    await fixture.whenStable();
    expect(view.workingPricing.currency).toBe('HUF');
    expect(view.currencyOptions()).toContain('HUF');
    deployment.applyPaymentCurrencies(['EUR', 'HUF', 'PLN']);
    fixture.detectChanges();
    expect(view.currencyOptions()).toEqual(['EUR', 'HUF', 'PLN']);
    expect(fixture.nativeElement.querySelector('[data-guide-field="pricing-currency"] mat-select').textContent).toContain('HUF');
    deployment.applyPaymentCurrencies(['CZK']);
    view.onBasePriceChange(20);
    expect(view.currencyOptions()).toEqual(['HUF', 'CZK']);
    expect(view.workingPricing.currency).toBe('HUF');
    expect(fixture.nativeElement.querySelector('.pricing-editor__money-code').textContent).toContain('HUF');
  });

  it('shares the form while keeping edits in the popup draft until Save', () => {
    const { fixture, value, view } = create();
    const store = TestBed.inject(FormFlowPopupStore);
    expect(fixture.nativeElement.querySelectorAll('[data-guide-field="pricing-basePrice"]')).toHaveLength(1);
    view.onBasePriceChange(25);
    expect(value.basePrice).toBe(10);
    expect(store.pricingEditorPopupActionRequest()).toBeNull();
    const model = view.popupModel;
    const action = model.headerActions?.find(item => item.id === 'pricing-save');
    expect(action?.disabled).toBe(false);
    model.onAction?.({ action: action!, sourceEvent: new Event('click') });
    const request = store.pricingEditorPopupActionRequest();
    expect(request?.kind).toBe('save');
    expect(request?.ownerId).toBe('pricing-owner');
    expect(request?.kind === 'save' && (request.value as PricingConfig).basePrice).toBe(25);
  });

  it('retains the read-only form without exposing Save', async () => {
    const { fixture, view } = create(true);
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[data-guide-field="pricing-basePrice"] input').disabled).toBe(true);
    expect(view.popupModel.headerActions?.some(item => item.id === 'pricing-save')).toBe(false);
  });

  it('renders no inline editor when the popup input is absent', () => {
    const fixture = TestBed.createComponent(PricingEditorPopupComponent);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.pricing-editor__surface')).toBeNull();
  });
});
