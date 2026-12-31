import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { describe, expect, it, vi } from 'vitest';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import type { PricingSlotOverride, PricingSlotReference } from '../../../../../../../core/contracts';
import { PricingSlotPanelComponent } from './pricing-slot-panel.component';

describe('Pricing slot menu and drafts', () => {
  const slots = [
    {id: 'am', label: 'Morning', startAt: '2030-07-12T10:00:00'},
    {id: 'pm', label: 'Afternoon', endAt: 'late'},
    {id: 'eve', label: 'Evening', startAt: 'early', endAt: 'late'},
    {id: 'flex', label: 'Flexible'}
  ];
  beforeEach(() => TestBed.configureTestingModule({
    imports: [PricingSlotPanelComponent],
    providers: [{provide: I18nService, useValue: {
      translate: (key: string) => key, revision: signal(0), currentLanguage: signal('en')
    }}]
  }));
  afterEach(() => TestBed.resetTestingModule());

  function create(catalog: PricingSlotReference[] = slots, overrides: PricingSlotOverride[] = []) {
    const fixture = TestBed.createComponent(PricingSlotPanelComponent);
    fixture.componentRef.setInput('currency', 'EUR');
    fixture.componentRef.setInput('slotCatalog', catalog);
    fixture.componentRef.setInput('overrides', overrides);
    fixture.detectChanges();
    const panel = fixture.componentInstance;
    const updated = vi.spyOn(panel.overridesChange, 'emit');
    const changed = vi.spyOn(panel.enabledChange, 'emit');
    return {fixture, panel, updated, changed};
  }

  it('creates only the opened menu and edits prices without rebuilding the slot list', () => {
    const catalog = Array.from({length: 300}, (_, i) => ({id: String(i), label: 'Slot ' + i}));
    const original = catalog.slice(0, 150).map(slot => ({
      id: slot.id, label: slot.label, slotId: slot.id, price: 5
    }));
    const {panel, updated} = create(catalog, original);
    const menu = vi.spyOn(panel as any, 'slotItems');
    const row = panel['rows'][149];
    panel['onPriceChange'](149, '12.345');
    expect(updated).toHaveBeenLastCalledWith(expect.arrayContaining([
      expect.objectContaining({id: '149', price: 12.35, currency: 'EUR'})
    ]));
    expect(original[149].price).toBe(5);
    expect(menu).not.toHaveBeenCalled();
    expect(panel['rows'][149]).toBe(row);
    const options = row.context.pricingItems();
    expect(menu).toHaveBeenCalledTimes(1);
    expect(options).toHaveLength(151);
    expect(options[0]).toMatchObject({label: 'Slot 149', checked: true});
    options[150].context!.select();
    expect(panel['rows'][149].override).toMatchObject({slotId: '299', price: 12.35});
    expect(updated.mock.calls[0][0]![149].slotId).toBe('149');
  });

  it('shows time windows and ignores stale selections after another row is removed', () => {
    const {fixture, panel, changed, updated} = create();
    fixture.nativeElement.querySelector('.pricing-slot-panel__toggle button').click();
    fixture.detectChanges();
    expect(changed).toHaveBeenCalledWith(true);
    expect(fixture.nativeElement.querySelectorAll('article')).toHaveLength(1);
    const options = panel['rows'][0].context.pricingItems();
    expect(options.map(item => item.description)).toEqual([
      expect.stringContaining('Starts '), 'Ends late', 'early - late', 'pricing.slot.time.follows'
    ]);
    panel['addOverride']();
    const stale = panel['rows'][0].context.pricingItems()[1];
    panel['removeOverride'](0);
    stale.context!.select();
    expect(panel['rows'][0].override.slotId).toBe('pm');
    expect(updated).toHaveBeenCalledTimes(3);
    panel['toggleEnabled']();
    panel['toggleEnabled']();
    expect(updated).toHaveBeenCalledTimes(3);
  });

  it('protects disabled fields and pending menu actions when read-only mode changes', () => {
    const {fixture, panel, updated, changed} = create();
    fixture.componentRef.setInput('enabled', true);
    fixture.detectChanges();
    panel['addOverride']();
    const action = panel['rows'][0].context.pricingItems()[1];
    fixture.componentRef.setInput('readOnly', true);
    fixture.detectChanges();
    panel['toggleEnabled']();
    panel['addOverride']();
    panel['removeOverride'](0);
    panel['onPriceChange'](0, 10);
    action.context!.select();
    expect(panel['rows'][0].trigger.disabled).toBe(true);
    expect(changed).not.toHaveBeenCalled();
    expect(updated).toHaveBeenCalledTimes(1);
  });

  it('handles empty catalogs, out-of-range controls, invalid prices and unlinked overrides', () => {
    const {panel, updated} = create([], [{id:'orphan', label:'Orphan', price:1}]);
    panel['addOverride']();
    panel['removeOverride'](-1);
    panel['removeOverride'](1);
    panel['onPriceChange'](-1, 5);
    panel['onPriceChange'](1, 5);
    expect(updated).not.toHaveBeenCalled();
    expect(panel['rows'][0].window).toBe('pricing.slot.time.window.follows');
    panel['onPriceChange'](0, -4);
    expect(panel['rows'][0].override.price).toBe(0);
    panel['onPriceChange'](0, 'not a price');
    expect(panel['rows'][0].override.price).toBeNull();
    panel['onPriceChange'](0, '');
    expect(panel['rows'][0].override.price).toBeNull();
    panel['removeOverride'](0);
    expect(updated).toHaveBeenLastCalledWith([]);
  });
});
