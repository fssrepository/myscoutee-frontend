import { signal } from '@angular/core';
import { NG_VALUE_ACCESSOR } from '@angular/forms';
import { AppMenuDispatcher } from '@fssrepository/myscoutee-components';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import { PricingBuilder } from '../../../../../../core/base/builders';
import type { PricingConfig } from '../../../../../../core/contracts';
import { FormFlowPopupStore } from '../../flow/form-flow-popup.store';
import { PricingEditorInputComponent } from './pricing-editor.component';

describe('Pricing form input', () => {
  beforeEach(() => TestBed.configureTestingModule({
    imports: [PricingEditorInputComponent],
    providers: [{provide: I18nService, useValue: {
      translate: (key: string) => key, translateParams: (key: string) => key,
      revision: signal(0), currentLanguage: signal('en')
    }}]
  }));
  afterEach(() => TestBed.resetTestingModule());

  function create(context: 'asset' | 'event' | 'subevent' = 'event', summary = false) {
    const fixture = TestBed.createComponent(PricingEditorInputComponent);
    const store = TestBed.inject(FormFlowPopupStore);
    vi.spyOn(store, 'ensurePricingEditorPopupLoaded').mockResolvedValue(undefined);
    const editor = fixture.componentInstance;
    const value = {...PricingBuilder.createDefaultPricingConfig(context), enabled: true, basePrice: 10};
    fixture.componentRef.setInput('config', {
      context, presentation: summary ? 'popup-summary' : 'inline', showPreview: true
    });
    const change = vi.fn<(value: PricingConfig) => void>();
    const touch = vi.fn();
    editor.registerOnChange(change);
    editor.registerOnTouched(touch);
    editor.writeValue(value);
    fixture.detectChanges();
    return {fixture, editor, store, change, touch, value, host: fixture.nativeElement as HTMLElement};
  }

  it('updates charge modes, clamps thresholds and preserves the remaining rule identities', () => {
    const {editor, change} = create();
    const pricing = () => editor['workingPricing'];
    editor['toggleQuantityRulesEnabled']();
    editor['onQuantityRuleMinChange'](pricing().quantityRules[0], '-3');
    editor['onQuantityRuleMinChange'](pricing().quantityRules[0], '');
    expect(pricing().quantityRules[0].minQuantity).toBe(1);
    editor['toggleDemandRulesEnabled']();
    expect(pricing().mode).toBe('demand-based');
    editor['onDemandRuleThresholdChange'](pricing().demandRules[0], 102);
    editor['onDemandRuleThresholdChange'](pricing().demandRules[0], '');
    expect(pricing().demandRules[0].capacityFilledPercent).toBe(100);
    editor['toggleTimeRulesEnabled']();
    expect(pricing().mode).toBe('hybrid');
    editor['onTimeRuleOffsetChange'](pricing().timeRules[0], '24.6');
    editor['onRuleActionValueChange'](pricing().timeRules[0], '');
    expect(pricing().timeRules[0]).toMatchObject({offsetValue: 24, action: {value: 0}});
    editor['toggleDemandRulesEnabled']();
    expect(pricing().mode).toBe('time-based');
    editor['toggleTimeRulesEnabled']();
    expect(pricing().mode).toBe('fixed');
    editor['addDemandRule']();
    editor['addQuantityRule']();
    editor['addTimeRule']();
    const retained = PricingBuilder.clonePricingConfig(pricing());
    editor['removeDemandRule'](0);
    editor['removeQuantityRule'](0);
    editor['removeTimeRule'](0);
    expect(pricing()).toMatchObject({
      mode: 'hybrid', demandRules: [retained.demandRules[1]],
      quantityRules: [retained.quantityRules[1]], timeRules: [retained.timeRules[1]]
    });
    change.mockClear();
    editor['removeDemandRule'](-1);
    editor['removeQuantityRule'](1);
    editor['removeTimeRule'](2);
    expect(change).not.toHaveBeenCalled();
  });

  it('keeps date ranges ordered and removes both endpoints when a date is cleared', () => {
    const {editor} = create();
    editor['addTimeRule']();
    const rule = () => editor['workingPricing'].timeRules[0];
    rule().trigger = 'specific_date';
    const first = new Date(2030, 0, 3);
    const last = new Date(2030, 0, 9);
    editor['onTimeRuleRangeStartChange'](rule(), first);
    expect(rule().specificDateEnd).toBe('2030-01-03');
    editor['onTimeRuleRangeEndChange'](rule(), last);
    editor['onTimeRuleRangeStartChange'](rule(), first);
    expect(rule().specificDateStart).toBe('2030-01-03');
    editor['onTimeRuleRangeStartChange'](rule(), new Date(2030, 0, 10));
    expect(rule().specificDateEnd).toBe('2030-01-10');
    editor['onTimeRuleRangeEndChange'](rule(), first);
    expect(rule().specificDateStart).toBe('2030-01-03');
    editor['onTimeRuleRangeStartChange'](rule(), null);
    expect(rule().specificDateEnd).toBeNull();
    editor['onTimeRuleRangeEndChange'](rule(), last);
    expect(rule().specificDateStart).toBe('2030-01-09');
    editor['onTimeRuleRangeEndChange'](rule(), null);
    expect(rule().specificDateStart).toBeNull();
  });

  it('converts refund types, limits percentages and keeps monetary refunds in the configured currency', () => {
    const {editor} = create('subevent');
    const rules = () => editor['workingPricing'].cancellationPolicy.rules;
    editor['toggleCancellationPolicyEnabled']();
    editor['onCancellationRuleOffsetChange'](rules()[0], 'bad');
    expect(rules()[0].offsetValue).toBeNull();
    editor['onCancellationRuleRefundValueChange'](rules()[0], '120');
    expect(rules()[0].refundValue).toBe(100);
    editor['onCancellationRuleRefundKindChange'](rules()[0], 'none');
    expect(rules()[0].refundValue).toBeNull();
    editor['onCancellationRuleRefundKindChange'](rules()[0], 'fixed_amount');
    expect(rules()[0].refundValue).toBe(10);
    editor['onCancellationRuleRefundValueChange'](rules()[0], '150.546');
    expect(rules()[0].refundValue).toBe(150.55);
    editor['onCancellationRuleRefundKindChange'](rules()[0], 'full');
    editor['onCancellationRuleRefundKindChange'](rules()[0], 'percent');
    expect(rules()[0].refundValue).toBe(100);
    editor['addCancellationRule']();
    editor['removeCancellationRule'](0);
    expect(rules()).toMatchObject([{refundValue: 50}]);
  });

  it('keeps unfinished promo codes while editing and normalizes audience discounts', () => {
    const {editor} = create();
    const audience = () => editor['workingPricing'].audience;
    editor['toggleAudienceEnabled']();
    editor['onAudienceDiscountChange'](150);
    editor['onAudienceMoneyFieldChange']('vipPrice', 5.566);
    editor['onAudienceMoneyFieldChange']('memberPrice', -1);
    expect(audience()).toMatchObject({inviteOnlyDiscountPercent: 100, vipPrice: 5.57, memberPrice: 0});
    editor['addPromoCode']();
    editor['onPromoCodeTextChange'](audience().promoCodes[0], ' summer ');
    editor['onPromoCodeActionValueChange'](audience().promoCodes[0], 15);
    editor['addPromoCode']();
    editor['onPromoCodeTextChange'](audience().promoCodes[1], undefined);
    expect(audience().promoCodes).toMatchObject([{code: 'SUMMER', action: {value: 15}}, {code: ''}]);
    editor['removePromoCode'](1);
    expect(audience().promoCodes).toHaveLength(1);
  });

  it('keeps pending bounds during input and repairs the maximum on blur', () => {
    const {editor} = create();
    editor['onNullableMoneyFieldChange']('maxPrice', 5);
    editor['onNullableMoneyFieldChange']('minPrice', 9);
    expect(editor['validatePriceBounds']()).toBe(false);
    editor['onPriceBoundsBlur']();
    expect(editor['workingPricing'].maxPrice).toBe(9);
    expect(editor['validatePriceBounds']()).toBe(true);
    editor['onPriceBoundsBlur']();
    editor['onNullableMoneyFieldChange']('minPrice', '');
    expect(editor['workingPricing'].minPrice).toBeNull();
  });

  it('ignores pending edits for all disabled rule controls', () => {
    const {editor, change} = create();
    editor.setDisabledState(true);
    editor['toggleDemandRulesEnabled']();
    editor['toggleTimeRulesEnabled']();
    editor['toggleQuantityRulesEnabled']();
    editor['toggleCancellationPolicyEnabled']();
    editor['toggleAudienceEnabled']();
    editor['addQuantityRule']();
    editor['addTimeRule']();
    editor['addDemandRule']();
    editor['addPromoCode']();
    editor['addCancellationRule']();
    editor['removeQuantityRule'](0);
    editor['removeTimeRule'](0);
    editor['removeDemandRule'](0);
    editor['removePromoCode'](0);
    editor['removeCancellationRule'](0);
    editor['openWizard']();
    expect(change).not.toHaveBeenCalled();
  });

  it('does not close a different editor when another field is switched off', () => {
    const {editor, store} = create();
    store.openPricingEditorPopup({
      ownerId: 'other', title: 'Other', subtitle: '', zIndex: 4000,
      value: {}, config: {}, readOnly: false, canSave: false
    });
    editor['togglePricingEnabled']();
    expect(store.pricingEditorPopupRef()?.ownerId).toBe('other');
    expect(editor['workingPricing'].enabled).toBe(false);
  });

  it('uses the first base row even when adjustments arrive before it and shows asset billing units', () => {
    const {fixture, editor} = create('asset');
    const translate = vi.spyOn(editor['i18n'], 'translateParams');
    const preview = {
      totalAmount: 48, currency: 'EUR', rows: [
        {key: 'discount', label: 'Sale', detail: 'intro', amount: -2, currency: 'GBP'},
        {key: 'BASE:daily', label: 'Daily', amount: 10},
        {key: 'duration', label: 'Days', multiplier: 3, amount: 16},
        {key: 'quantity', label: 'Items', multiplier: 2, amount: 24},
        {key: 'note', label: 'Pickup', amount: null}
      ]
    };
    fixture.componentRef.setInput('config', {context: 'asset', runtimePreview: preview});
    fixture.detectChanges();
    const runtime = editor['runtime']!;
    expect(runtime.baseLabel).toBe('Daily');
    expect(runtime.baseAmount).toBe(PricingBuilder.formatMoney(10, 'EUR'));
    expect(runtime.total).toBe(PricingBuilder.formatMoney(48, 'EUR'));
    expect(runtime.adjustments.map(item => item.label)).toEqual(['Sale · intro', 'Days × 3', 'Items × 2', 'Pickup']);
    expect(runtime.adjustments[0].amountLabel).toBe('-' + PricingBuilder.formatMoney(2, 'GBP'));
    expect(runtime.adjustments[3].amountLabel).toBe('');
    expect(translate).toHaveBeenCalledWith('pricing.asset.billing.explanation', {
      rate: PricingBuilder.formatMoney(8, 'EUR'), days: 3, quantity: 2
    });
    fixture.componentRef.setInput('config', {context: 'asset', runtimePreview: {...preview, rows: [], emptyLabel: '  No dates  '}});
    fixture.detectChanges();
    expect(editor['runtime']).toMatchObject({emptyLabel: 'No dates', billing: '', adjustments: []});
  });

  it('normalizes leading zeros only in numeric controls and preserves decimal input', () => {
    const {editor} = create();
    const input = document.createElement('input');
    const type = (value: string) => {
      input.value = value;
      editor['normalizeNumberInput']({target: input} as unknown as Event);
      return input.value;
    };
    expect(type('001')).toBe('001');
    input.type = 'number';
    expect(type('001')).toBe('1');
    expect(type('-003.40')).toBe('-3.40');
    expect(type('0.05')).toBe('0.05');
    editor['normalizeNumberInput'](new Event('input'));
  });

  it('handles Escape and teardown without leaving the wizard attached to the form', () => {
    const {fixture, editor, store} = create('event', true);
    const escape = new KeyboardEvent('keydown', {key: 'Escape', cancelable: true});
    editor['onEscape'](escape);
    expect(escape.defaultPrevented).toBe(false);
    editor['openWizard']();
    document.dispatchEvent(escape);
    expect(escape.defaultPrevented).toBe(true);
    expect(store.pricingEditorPopupRef()).toBeNull();
    editor['openWizard']();
    expect(store.pricingEditorPopupRef()).toBeTruthy();
    fixture.destroy();
    expect(store.pricingEditorPopupRef()).toBeNull();
  });

  it('uses the first priced slot for preview and limits adjustments to the active thresholds and scopes', () => {
    const {fixture, editor} = create();
    const slotCatalog = [
      {id: 'am', label: 'Morning', startAt: 'early'},
      {id: 'pm', label: 'Afternoon', endAt: 'late'},
      {id: 'eve', label: 'Evening', startAt: '2030-07-12T18:00', endAt: '2030-07-12T19:00'}
    ];
    fixture.componentRef.setInput('config', {
      context: 'event', slotCatalog: () => slotCatalog, showPreview: () => true, showAudienceSection: () => null
    });
    fixture.detectChanges();
    const active = {appliesTo: 'selected', slotIds: ['pm', 'eve']};
    const inactive = {appliesTo: 'selected', slotIds: ['am']};
    editor.writeValue(PricingBuilder.normalizePricingConfig({
      enabled: true, basePrice: 42, mode: 'hybrid', taxMode: 'included', maxPrice: 60,
      slotOverrides: [
        PricingBuilder.slotOverrideFromReference(slotCatalog[0]),
        PricingBuilder.slotOverrideFromReference(slotCatalog[1], 20),
        PricingBuilder.slotOverrideFromReference(slotCatalog[2], 32),
        {id: 'extra', label: 'Third', price: 99},
        {id: 'extra', label: 'Duplicate', price: 101}
      ],
      quantityRules: [{minQuantity: 2, actionKind: 'exact_price', value: 12}, {minQuantity: 5, value: 100}],
      demandRules: [
        {...active, operator: 'lte', capacityFilledPercent: 50, actionKind: 'increase_amount', value: 3},
        {...inactive, value: 100}
      ],
      timeRules: [
        {...active, trigger: 'hours', offsetValue: 240, actionKind: 'decrease_amount', value: 2},
        {...inactive, trigger: 'hours', offsetValue: 240, value: 100},
        {trigger: 'date', specificDateStart: '2000-01-01', specificDateEnd: '2999-12-31', value: 0}
      ]
    }, {slotCatalog}));
    const preview = editor['currentPreview'];
    expect(preview).toMatchObject({
      basePrice: PricingBuilder.formatMoney(20, 'USD'), quantityDelta: -8, demandDelta: 3, timeDelta: -2,
      finalPrice: PricingBuilder.formatMoney(13, 'USD')
    });
    expect(editor['summary']).toContainEqual(expect.objectContaining({id: 'slots', value: 'pricing.summary.override.many'}));
    expect(editor['pricedSlotCount']).toBe(3);
    expect(editor['slotExamples'].map(slot => slot.price)).toEqual([20, 32]);
    expect(editor['demandMenus'][0].trigger.label).toBe('2 slots selected');
    const items = editor['timeRows'][0].menu.context.pricingItems();
    expect(items.filter(item => item.kind === 'checkbox').map(item => item.description)).toEqual([
      'Starts early', 'Ends late', expect.stringContaining(' - ')
    ]);
    editor['onSlotPricingEnabledChange'](false);
    expect(editor['pricedSlotCount']).toBe(0);
    expect(editor['slotExamples']).toEqual([]);
    expect(editor['currentPreview'].basePrice).toBe(PricingBuilder.formatMoney(42, 'USD'));
  });

  it.each(['hours', 'days', 'weeks', 'months'])('summarizes singular and plural cancellation windows in %s', offsetUnit => {
    const {editor} = create('asset');
    const rules = ['full', 'none', 'fixed_amount', 'percent'].map((refundKind, i) => ({
      offsetValue: i + 1, offsetUnit, refundKind, refundValue: 15
    }));
    editor.writeValue(PricingBuilder.normalizePricingConfig({enabled: true, cancellationPolicy: {rules}}));
    expect(editor['summary'].filter(item => item.id.startsWith('cancellation-')).map(item => item.value)).toEqual([
      'full.refund', 'no.refund', 'pricing.summary.refund.fixed', 'asset.borrow.refund.percent'
    ]);
  });

  it('discards actions outside an active rule menu and leaves the pricing value unchanged', () => {
    const {editor, change, fixture} = create();
    editor['addDemandRule']();
    change.mockClear();
    const event = {id: 'old', item: {id: 'old'}, sourceEvent: new Event('click')};
    editor['onRuleScopeMenuSelect'](event);
    editor['onRuleScopeMenuSelect']({...event, context: {action: 'apply', kind: 'demand', ruleId: 'old'}});
    editor['selectRuleScopeDraftMode']('all_slots');
    editor['toggleRuleScopeDraftSlot']('am');
    expect(editor['canApplyRuleScopeDraft']()).toBe(false);
    editor['applyCurrentRuleScopeDraft']();
    fixture.componentRef.setInput('readOnly', true);
    fixture.detectChanges();
    const select = vi.fn();
    editor['onRuleScopeMenuSelect']({...event, context: {select}});
    expect(select).not.toHaveBeenCalled();
    expect(change).not.toHaveBeenCalled();
  });

  it('shows a blank runtime quote without charging for notes or losing the selected currency', () => {
    const {fixture, editor} = create();
    fixture.componentRef.setInput('config', {
      context: 'event', runtimePreview: () => ({currency: ' ', rows: [{label: 'Note', currency: ' '}], totalAmount: 0})
    });
    fixture.detectChanges();
    expect(editor['runtime']).toMatchObject({
      adjustments: [{label: 'Note', amountLabel: ''}], billing: '', total: PricingBuilder.formatMoney(0, 'USD')
    });
  });

  it('exposes an Angular value accessor and turns the same field back on after clearing its price', () => {
    const {fixture, editor, change, store} = create();
    expect(fixture.debugElement.injector.get(NG_VALUE_ACCESSOR)).toContain(editor);
    expect(editor['pricingEditorPopupOutletInputs']()).toEqual({popup: null});
    editor['togglePricingEnabled']();
    editor['togglePricingEnabled']();
    editor['onBasePriceChange']('');
    editor['workingPricing'].currency = 'HUF';
    editor['onStringFieldChange']();
    expect(change).toHaveBeenLastCalledWith(expect.objectContaining({enabled: true, basePrice: 0, currency: 'HUF'}));
    expect(store.pricingEditorPopupRef()).toBeNull();
  });

  it('keeps existing tiers, refunds and blank promotion amounts on re-enabling their section', () => {
    const {editor} = create();
    editor['addQuantityRule']();
    editor['addCancellationRule']();
    editor['addPromoCode']();
    editor['onPromoCodeActionValueChange'](editor['workingPricing'].audience.promoCodes[0], '');
    editor['toggleQuantityRulesEnabled']();
    editor['toggleCancellationPolicyEnabled']();
    editor['toggleQuantityRulesEnabled']();
    editor['toggleCancellationPolicyEnabled']();
    expect(editor['workingPricing']).toMatchObject({
      quantityRules: [{minQuantity: 5}], cancellationPolicy: {rules: [{refundValue: 50}]},
      audience: {promoCodes: [{action: {value: 0}}]}
    });
  });

  it('handles incomplete slot configurations and keeps the first catalog label for a repeated ID', () => {
    const {editor, fixture} = create();
    const slotCatalog = [{id: 'am', label: 'Early'}, {id: 'am', label: 'Late'}];
    fixture.componentRef.setInput('config', {context: 'event', slotCatalog});
    fixture.detectChanges();
    const raw = {
      enabled: true, minPrice: 10, slotOverrides: [PricingBuilder.slotOverrideFromReference(slotCatalog[0])],
      demandRules: [{id: 'd', capacityFilledPercent: 0}, {id: 'd'}],
      timeRules: [{trigger: 'hours'}, {trigger: 'date', specificDateStart: 'invalid'}],
      cancellationPolicy: {rules: [{offsetValue: 0, refundValue: 0}]}
    };
    editor.writeValue(PricingBuilder.normalizePricingConfig(raw, {slotCatalog}));
    const rule = editor['workingPricing'].demandRules[0];
    const label = (slotIds: string[]) => editor['ruleScopeButtonLabel']({...rule, appliesTo: 'selected_slots', slotIds});
    expect(label(['am'])).toBe('Early');
    expect(label([])).toBe('pricing.slots.specific');
    expect(label(['old'])).toBe('pricing.slots.specific');
    expect(editor['timeRows'][1].start).toBeNull();
    expect(editor['summary'].some(item => item.id === 'slots')).toBe(false);
  });

  it('falls back to the form currency for a sparse asset quote and leaves unknown lines unpriced', () => {
    const {editor, fixture} = create('asset');
    fixture.componentRef.setInput('config', {context: 'asset', runtimePreview: {rows: [{}, {label: ' '}]}});
    fixture.detectChanges();
    const display = editor['runtime']!;
    expect(display.adjustments.map(item => item.label)).toEqual(['Pricing', 'Pricing']);
    expect(display.billing).toBe('pricing.asset.billing.explanation');
    expect(display.total).toBe(PricingBuilder.formatMoney(0, 'USD'));
    fixture.componentRef.setInput('config', {context: 'asset', runtimePreview: {}});
    fixture.detectChanges();
    expect(editor['runtime']!.adjustments).toHaveLength(0);
  });

  it('keeps slot selections empty when a draft has no eligible first slot', () => {
    const {editor, fixture} = create();
    editor['addDemandRule']();
    const dispatcher = fixture.debugElement.injector.get(AppMenuDispatcher);
    const menu = editor['demandMenus'][0];
    dispatcher.open({id: menu.id, kind: 'select'}, null);
    expect(editor['activeScopeItems']()).toBeNull();
    const ruleId = editor['workingPricing'].demandRules[0].id;
    const event = {id: 'pick', item: {id: 'pick'}, sourceEvent: new Event('click')};
    editor['onRuleScopeMenuSelect']({...event, context: {action: 'toggle-slot', kind: 'demand', ruleId}});
    editor['selectRuleScopeDraftMode']('selected_slots');
    expect(editor['canApplyRuleScopeDraft']()).toBe(false);
  });

  it('disables the rendered fields and buttons through the Angular forms API', async () => {
    const {fixture, editor, host, change} = create();
    editor.setDisabledState(true);
    fixture.detectChanges();
    await fixture.whenStable();
    const base = host.querySelector<HTMLInputElement>('[data-guide-field="pricing-basePrice"] input')!;
    expect(base.disabled).toBe(true);
    expect(host.querySelector('app-pricing-slot-panel button:not(:disabled)')).toBeNull();
    editor['togglePricingEnabled']();
    expect(change).not.toHaveBeenCalled();
    editor.setDisabledState(false);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(base.disabled).toBe(false);
  });

  it('rejects late save events from an already closed pricing editor', () => {
    const {fixture, editor, store, change, value} = create('asset', true);
    editor['openWizard']();
    fixture.detectChanges();
    const owner = store.pricingEditorPopupRef()!.ownerId;
    store.requestPricingEditorPopupClose(owner);
    fixture.detectChanges();
    expect(store.pricingEditorPopupRef()).toBeNull();
    store.requestPricingEditorPopupSave(owner, {...value, basePrice: 99});
    fixture.detectChanges();
    expect(change).not.toHaveBeenCalled();
    expect(editor['workingPricing'].basePrice).toBe(10);
    editor['openWizard']();
    fixture.detectChanges();
    const reopened = store.pricingEditorPopupRef()!;
    expect(reopened.ownerId).not.toBe(owner);
    store.requestPricingEditorPopupSave(owner, {...value, basePrice: 55});
    fixture.detectChanges();
    expect(store.pricingEditorPopupRef()).toBe(reopened);
    expect(change).not.toHaveBeenCalled();
    editor.setDisabledState(true);
    store.requestPricingEditorPopupSave(reopened.ownerId, {...value, basePrice: 33});
    fixture.detectChanges();
    expect(change).not.toHaveBeenCalled();
  });

  it.each(['event', 'asset', 'subevent'] as const)('commits only a changed and valid %s popup draft to its owner', context => {
    const {fixture, editor, store, change, touch, value, host} = create(context, true);
    host.querySelector<HTMLButtonElement>('.pricing-editor__open-btn')!.click();
    fixture.detectChanges();
    const popup = store.pricingEditorPopupRef()!;
    expect(popup.canSave).toBe(false);
    expect(popup.value).not.toBe(value);
    expect(editor['pricingEditorPopupOutletInputs']().popup).toBe(popup);
    const save = (draft: PricingConfig, owner = popup.ownerId) => {
      store.requestPricingEditorPopupSave(owner, draft, new Event('click'));
      fixture.detectChanges();
    };
    save({...value, basePrice: 21}, 'other');
    save({...value, minPrice: 10, maxPrice: 9});
    save(value);
    expect(change).not.toHaveBeenCalled();
    expect(store.pricingEditorPopupRef()).toBe(popup);
    save({...value, basePrice: 21});
    expect(change).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({basePrice: 21}));
    expect(touch).toHaveBeenCalledTimes(1);
    expect(store.pricingEditorPopupRef()).toBeNull();
    expect(value.basePrice).toBe(10);
  });

  it('reuses the lazy pricing editor for subsequent openings', async () => {
    const store = TestBed.inject(FormFlowPopupStore);
    await store.ensurePricingEditorPopupLoaded();
    const loaded = store.pricingEditorPopupComponent();
    expect(loaded).toBeTruthy();
    await store.ensurePricingEditorPopupLoaded();
    expect(store.pricingEditorPopupComponent()).toBe(loaded);
  });
});
