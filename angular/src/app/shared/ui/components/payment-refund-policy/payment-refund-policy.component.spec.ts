import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { UI_TRANSLATIONS } from '@fssrepository/myscoutee-components';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import { PaymentRefundPolicyComponent } from './payment-refund-policy.component';

const rules = [
  { id: 'early', offsetValue: 1, offsetUnit: 'months', refundKind: 'full' },
  { id: 'week', offsetValue: 1, offsetUnit: 'weeks', refundKind: 'percent', refundValue: 75 },
  { id: 'late', offsetValue: 2, offsetUnit: 'days', refundKind: 'fixed_amount', refundValue: 8 },
  { id: 'last', offsetValue: 1, offsetUnit: 'hours', refundKind: 'none' }
];

function setup() {
  const revision = signal(0);
  const i18n = { revision, translate: (key: string) => key,
    translateParams: (key: string, values: object) => key + ' ' + Object.values(values).join(' ') };
  TestBed.configureTestingModule({ providers: [
    { provide: I18nService, useValue: i18n }, { provide: UI_TRANSLATIONS, useExisting: I18nService }
  ] });
  const fixture = TestBed.createComponent(PaymentRefundPolicyComponent);
  const set = (key: string, value: unknown) => fixture.componentRef.setInput(key, value);
  set('bookingStartAtIso', '2032-03-31T14:00:00+02:00');
  set('totalAmount', 20);
  set('currency', 'EUR');
  const component = fixture.componentInstance;
  return { fixture, set, component, revision, current: () => component['current'] };
}

describe('Refund windows', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('switches at the first elapsed deadline, keeps exact cutoffs and updates translated rows', () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2032-02-29T12:00:00Z'));
    const { fixture, set, component, revision, current } = setup();
    set('policy', { enabled: true, rules });
    fixture.detectChanges();
    expect(current().amount).toBe('EUR 20.00');
    expect(current().note).toContain('full.refund');
    expect(fixture.nativeElement.querySelectorAll('.refund-policy__row')).toHaveLength(5);
    const rows = component['rows'];
    component.ngDoCheck();
    expect(component['rows']).toBe(rows);
    revision.set(1);
    component.ngDoCheck();
    expect(component['rows']).not.toBe(rows);
    now.mockReturnValue(Date.parse('2032-02-29T12:00:00.001Z'));
    component.ngDoCheck();
    expect(current().amount).toBe('EUR 15.00');
    now.mockReturnValue(Date.parse('2032-03-25T13:00:00Z'));
    component.ngDoCheck();
    expect(current().amount).toBe('EUR 8.00');
    now.mockReturnValue(Date.parse('2032-03-31T11:00:00Z'));
    component.ngDoCheck();
    expect(current().note).toContain('no.refund');
    now.mockReturnValue(Date.parse('2032-03-31T11:00:00.001Z'));
    component.ngDoCheck();
    expect(current().note).toBe('asset.borrow.cancellation.windows.passed');
  });

  it('preserves the server amount, currency and rule description before using a fallback', () => {
    const { fixture, set, current } = setup();
    const preview = { ruleId: 'week', refundableAmount: 7, currency: 'HUF' };
    set('policy', { enabled: true, rules });
    set('preview', preview);
    fixture.detectChanges();
    expect(current().amount).toBe('HUF 7.00');
    expect(current().note).toContain('75');
    set('preview', { ...preview, ruleId: 'older', ruleDescription: 'Historical policy' });
    fixture.detectChanges();
    expect(current().note).toBe('Historical policy');
    set('preview', { ...preview, ruleId: 'gone', currency: '' });
    fixture.detectChanges();
    expect(current()).toEqual({ amount: 'EUR 7.00', note: 'asset.borrow.cancellation.windows.passed' });
    set('policy', { enabled: true });
    fixture.detectChanges();
    expect(current().note).toBe('payment.history.refund.preview.no.policy');
    set('preview', null);
    set('policy', null);
    fixture.detectChanges();
    expect(current().amount).toBe('EUR 0.00');
    set('unavailable', true);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('payment.summary.error.open');
  });

  it('displays missing values without a negative or oversized estimate and honors the first tied rule', () => {
    const { fixture, set, current, component } = setup();
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2032-03-01T10:00:00Z'));
    const legacy = { id: 'legacy', offsetValue: null, offsetUnit: '', refundKind: 'percent' };
    set('policy', { enabled: true, rules: [legacy, { ...rules[2], offsetValue: 0, refundValue: null }] });
    fixture.detectChanges();
    expect(component['rows'][0].window).toContain('days');
    expect(current().amount).toBe('EUR 0.00');
    set('policy', { enabled: true, rules: [{ ...rules[2], refundValue: 100 }] });
    fixture.detectChanges();
    expect(current().amount).toBe('EUR 20.00');
    set('bookingStartAtIso', 'bad-date');
    fixture.detectChanges();
    expect(current().amount).toBe('EUR 0.00');
  });
});
