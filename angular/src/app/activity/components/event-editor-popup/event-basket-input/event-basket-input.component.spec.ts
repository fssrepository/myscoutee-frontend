import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { EventBasketInputComponent, type EventBasketInputItem } from './event-basket-input.component';

describe('basket rendering', () => {
  it('updates one item, preserves the other menu and invalidates prices on currency changes', () => {
    const fixture = TestBed.createComponent(EventBasketInputComponent);
    const set = (key: string, value: unknown) => fixture.componentRef.setInput(key, value);
    const item: EventBasketInputItem = { id: 'a', title: 'First', meta: '', amount: 10, currency: '' };
    const other = { ...item, id: 'b', title: 'Second' };
    set('config', { showPricingSummary: true });
    set('items', [item, other]);
    set('totalAmount', 20);
    set('pricingSummaryRows', [{ key: 'base', label: 'Price', amount: 20 }]);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    const rows = component['rows'];
    const summary = component['summaryRows'];
    expect(rows[1].menu).toBeTruthy();
    fixture.detectChanges();
    expect(component['rows']).toBe(rows);
    expect(component['summaryRows']).toBe(summary);
    set('items', [{ ...item, quantity: 2 }, other]);
    set('totalAmount', 30);
    fixture.detectChanges();
    expect(component['rows'][0]).not.toBe(rows[0]);
    expect(component['rows'][1]).toBe(rows[1]);
    expect(component['rows'][0].amountLabel).toMatch(/20[.,]00/);
    expect(fixture.nativeElement.querySelector('[data-guide-field="pricing-total"]').textContent).toMatch(/30[.,]00/);
    set('config', { readOnly: true, showPricingSummary: true });
    set('currency', 'EUR');
    fixture.detectChanges();
    expect(component['rows'][1].menu).toBeNull();
    expect(component['rows'][1].amountLabel).not.toBe(rows[1].amountLabel);
    expect(component['summaryRows'][0].amountLabel).not.toBe(summary[0].amountLabel);
    expect(fixture.nativeElement.querySelectorAll('.event-basket-readonly-row')).toHaveLength(2);
    set('items', []);
    set('pricingSummaryRows', []);
    set('totalAmount', 0);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[data-guide-field="pricing-total"]')).toBeNull();
  });

  it('uses the menu row directly and rejects a stale removal after a reorder or read-only change', () => {
    const fixture = TestBed.createComponent(EventBasketInputComponent);
    const c = fixture.componentInstance as any;
    const set = (key: string, value: unknown) => fixture.componentRef.setInput(key, value);
    const first = { id: 'a', title: 'First', meta: '', amount: 0, currency: 'USD' };
    const second = { ...first, id: 'b' };
    const emitted = vi.fn();
    c.itemMenuSelect.subscribe(emitted);
    set('items', [first, second]);
    fixture.detectChanges();
    const remove = { id: 'remove', context: c.rows[1].menu.context };
    c.onItemMenuSelect(remove);
    expect(emitted).toHaveBeenCalledWith({ item: second, menuEvent: remove });
    const row = c.rows[1];
    set('items', [second, first]);
    fixture.detectChanges();
    expect(c.rows[0]).toBe(row);
    c.onItemMenuSelect(remove);
    expect(emitted).toHaveBeenLastCalledWith({ item: second, menuEvent: remove });
    set('items', [first]);
    fixture.detectChanges();
    c.onItemMenuSelect(remove);
    const current = { ...remove, context: c.rows[0].menu.context };
    set('config', { showItemMenu: false });
    fixture.detectChanges();
    c.onItemMenuSelect(current);
    set('config', { readOnly: true });
    fixture.detectChanges();
    c.onItemMenuSelect(current);
    expect(emitted).toHaveBeenCalledTimes(2);
  });

  it('presents the context, quantities and signed summary amounts and respects the add action state', () => {
    const fixture = TestBed.createComponent(EventBasketInputComponent);
    const set = (key: string, value: unknown) => fixture.componentRef.setInput(key, value);
    const c = fixture.componentInstance as any;
    const add = vi.fn();
    c.addSelect.subscribe(add);
    const sourceEvent = new Event('click', { cancelable: true });
    const config = { title: 'Fees', subtitle: 'Summary', emptyLabel: 'Empty', addIcon: 'add', addAriaLabel: 'Add', showPricingSummary: true };
    const fee = { key: 'fee', label: 'Seat', amount: 2, currency: 'EUR', detail: 'Seat fee', multiplier: 2 };
    const item = { id: '1', title: 'One', meta: 'Park', amount: 3, currency: 'EUR', quantity: 2, status: 'pay' };
    set('items', [
      { ...item, pricingSummaryRows: [fee, { ...fee, amount: -1 }, { ...fee, amount: 0 }] },
      { ...item, id: '2', quantity: 1, status: 'waiting' },
      { ...item, id: '3', status: 'confirmed', pricingSummaryRows: [{ currency: ' ' }, { key: null, label: 'Included' }] }
    ]);
    set('config', config);
    set('contextMeta', 'Park');
    set('contextAmount', 12);
    fixture.detectChanges();
    expect(c.hasContext).toBe(true);
    expect(c.contextAmountLabel).toContain('12');
    expect(c.rows.map((row: any) => row.subtitle)).toEqual(['paid · 2 items', 'waiting.list', 'confirmed · 2 items']);
    expect(c.summaryRows[0]).toMatchObject({ ...fee, amountLabel: expect.stringMatching(/^\+/) });
    expect(c.summaryRows[1].amountLabel).toMatch(/^-/);
    expect(c.summaryRows[2].amountLabel).not.toMatch(/^[+-]/);
    const amounts = () => Array.from(fixture.nativeElement.querySelectorAll('.event-basket-pricing-row strong') as NodeListOf<HTMLElement>,
      node => node.textContent?.trim());
    expect(amounts()).toEqual(c.summaryRows.map((row: any) => row.amountLabel));
    expect(c.summaryRows[3]).toMatchObject({ key: 'pricing', label: 'Pricing', amountLabel: '' });
    expect(c.summaryRows[4].key).toBe('Included');
    set('currency', null);
    fixture.detectChanges();
    expect(c.summaryRows[4].currency).toBe('USD');
    c.onAddSelect({ id: 'add', sourceEvent });
    expect(sourceEvent.defaultPrevented).toBe(true);
    c.onAddSelect({ id: 'other', sourceEvent });
    set('addDisabled', true);
    fixture.detectChanges();
    expect(c.addMenuItems[0].disabled).toBe(true);
    c.onAddSelect({ id: 'add', sourceEvent });
    set('config', { readOnly: true });
    fixture.detectChanges();
    c.onAddSelect({ id: 'add', sourceEvent });
    expect(add).toHaveBeenCalledExactlyOnceWith(sourceEvent);
  });
});
