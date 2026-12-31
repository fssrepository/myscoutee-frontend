import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AppMenuDispatcher, type PopupModel } from '@fssrepository/myscoutee-components';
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
      translate: (key: string) => key, translateParams: (key: string) => key, revision: signal(0), currentLanguage: signal('en')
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

  it('routes a real slot trigger through the editor outlet and saves only the new slot in the draft', () => {
    const fixture = TestBed.createComponent(PricingEditorPopupComponent);
    const slotCatalog = [{id: 'am', label: 'Morning'}, {id: 'pm', label: 'Afternoon'}];
    const value = {...PricingBuilder.createDefaultPricingConfig(), enabled: true, basePrice: 10,
      slotPricingEnabled: true, slotOverrides: [PricingBuilder.slotOverrideFromReference(slotCatalog[0], 15)]};
    const popup: FormFlowPricingEditorPopupState = {
      ownerId: 'slots', title: 'Pricing', subtitle: '', zIndex: 22000,
      value, config: {context: 'event', embedded: true, slotCatalog}, readOnly: false, canSave: false
    };
    fixture.componentRef.setInput('popup', popup);
    fixture.detectChanges();
    const host: HTMLElement = fixture.nativeElement;
    const trigger = host.querySelector<HTMLButtonElement>('app-pricing-slot-panel .app-menu__trigger')!;
    expect(trigger.textContent).toContain('Morning');
    trigger.click();
    fixture.detectChanges();
    const option = host.querySelector<HTMLButtonElement>('[data-guide-item="pricing-slot-override-slot-override-am-pm"]')!;
    expect(option.textContent).toContain('Afternoon');
    option.click();
    fixture.detectChanges();
    expect((fixture.componentInstance as unknown as PopupView).workingPricing.slotOverrides)
      .toMatchObject([{slotId: 'pm', price: 15}]);
    expect(value.slotOverrides[0].slotId).toBe('am');
  });

  it.each(['demand', 'time'] as const)('keeps the %s slot draft through menu repositioning and applies it to the correct rule', kind => {
    const fixture = TestBed.createComponent(PricingEditorPopupComponent);
    const slotCatalog = [{id: 'am', label: 'Morning'}, {id: 'pm', label: 'Afternoon'}];
    const rule = {id: 'same', appliesTo: 'selected_slots', slotIds: ['am']};
    const value = PricingBuilder.normalizePricingConfig({
      enabled: true, mode: 'hybrid', basePrice: 10, timeRules: [rule], demandRules: [rule]
    }, {slotCatalog});
    const popup: FormFlowPricingEditorPopupState = {
      ownerId: 'rules', title: 'Pricing', subtitle: '', zIndex: 22000,
      value, config: {context: 'event', embedded: true, slotCatalog}, readOnly: false, canSave: false
    };
    fixture.componentRef.setInput('popup', popup);
    const build = vi.spyOn(fixture.componentInstance as any, 'ruleScopeMenuItems');
    fixture.detectChanges();
    const host: HTMLElement = fixture.nativeElement;
    const triggers = host.querySelectorAll<HTMLButtonElement>('.pricing-editor__rule-grid--slots .app-menu__trigger');
    expect(build).not.toHaveBeenCalled();
    const trigger = triggers[kind === 'demand' ? 0 : 1];
    expect(trigger.textContent).toContain('Morning');
    trigger.click();
    fixture.detectChanges();
    const click = (id: string) => {
      host.querySelector<HTMLButtonElement>('[data-guide-item="' + kind + '-same-' + id + '"]')!.click();
      fixture.detectChanges();
    };
    click('slot-pm');
    trigger.click();
    fixture.detectChanges();
    trigger.click();
    fixture.detectChanges();
    click('slot-pm');
    const view = fixture.componentInstance as unknown as PopupView;
    expect(view.workingPricing.timeRules[0].slotIds).toEqual(['am']);
    expect(view.workingPricing.demandRules[0].slotIds).toEqual(['am']);
    fixture.debugElement.injector.get(AppMenuDispatcher).refreshActiveRect();
    fixture.detectChanges();
    click('slot-am');
    click('apply');
    expect(view.workingPricing.timeRules[0].slotIds).toEqual(kind === 'time' ? ['pm'] : ['am']);
    expect(view.workingPricing.demandRules[0].slotIds).toEqual(kind === 'demand' ? ['pm'] : ['am']);
    expect(value.timeRules[0].slotIds).toEqual(['am']);
    expect(value.demandRules[0].slotIds).toEqual(['am']);
  });

  it('switches scope through the live menu, blocks empty selections and permits resetting to all slots', () => {
    const fixture = TestBed.createComponent(PricingEditorPopupComponent);
    const slotCatalog = [{id: 'am', label: 'Morning'}, {id: 'pm', label: 'Afternoon'}];
    const value = PricingBuilder.normalizePricingConfig({enabled: true, demandRules: [{id: 'rate'}]}, {slotCatalog});
    const popup: FormFlowPricingEditorPopupState = {
      ownerId: 'rate', title: 'Pricing', subtitle: '', zIndex: 22000,
      value, config: {context: 'event', embedded: true, slotCatalog}, readOnly: false, canSave: false
    };
    fixture.componentRef.setInput('popup', popup);
    fixture.detectChanges();
    const editor = fixture.componentInstance;
    const host: HTMLElement = fixture.nativeElement;
    const trigger = host.querySelector<HTMLButtonElement>('.pricing-editor__rule-grid--slots .app-menu__trigger')!;
    const click = (id: string) => {
      host.querySelector<HTMLButtonElement>('[data-guide-item="demand-rate-' + id + '"]')!.click();
      fixture.detectChanges();
    };
    trigger.click();
    fixture.detectChanges();
    click('specific-slots');
    expect(editor['canApplyRuleScopeDraft']()).toBe(true);
    click('slot-am');
    expect(editor['canApplyRuleScopeDraft']()).toBe(false);
    editor['toggleRuleScopeDraftSlot']('  ');
    editor['applyCurrentRuleScopeDraft']();
    expect(editor['workingPricing'].demandRules[0].appliesTo).toBe('all_slots');
    click('slot-pm');
    click('specific-slots');
    click('apply');
    expect(editor['workingPricing'].demandRules[0].slotIds).toEqual(['pm']);
    trigger.click();
    fixture.detectChanges();
    click('all-slots');
    click('apply');
    expect(editor['workingPricing'].demandRules[0].slotIds).toEqual([]);
    trigger.click();
    fixture.detectChanges();
    click('specific-slots');
    editor['onEscape'](new KeyboardEvent('keydown', {key: 'Escape'}));
    expect(editor['canApplyRuleScopeDraft']()).toBe(false);
  });

  it('toggles pricing information and rejects invalid, unchanged and replaced popup saves', () => {
    const {fixture, view, popup} = create();
    const store = TestBed.inject(FormFlowPopupStore);
    const editor = fixture.componentInstance;
    const model = view.popupModel;
    const run = (id: string) => {
      const action = model.headerActions!.find(item => item.id === id)!;
      model.onAction!({action, sourceEvent: new Event('click')});
    };
    run('pricing-info-toggle');
    expect(view.popupModel.headerActions![0].active).toBe(false);
    run('pricing-save');
    expect(store.pricingEditorPopupActionRequest()).toBeNull();
    editor['onNullableMoneyFieldChange']('minPrice', 20);
    editor['onNullableMoneyFieldChange']('maxPrice', 10);
    const max = editor['pricingMaximumInput']!.nativeElement;
    max.scrollIntoView = vi.fn();
    run('pricing-save');
    expect(max.scrollIntoView).toHaveBeenCalledWith({block: 'center'});
    expect(store.pricingEditorPopupActionRequest()).toBeNull();
    fixture.componentRef.setInput('popup', {...popup, ownerId: 'new'});
    fixture.detectChanges();
    view.onBasePriceChange(15);
    run('pricing-save');
    expect(store.pricingEditorPopupActionRequest()).toBeNull();
    view.popupModel.onClose!(new Event('click'));
    expect(store.pricingEditorPopupActionRequest()).toMatchObject({kind: 'close', ownerId: 'new'});
  });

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
