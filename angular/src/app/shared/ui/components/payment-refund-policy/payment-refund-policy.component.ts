import { ChangeDetectionStrategy, Component, DoCheck, Input, OnChanges, inject } from '@angular/core';
import { PricingBuilder } from '../../../core/base/builders/payments/pricing.builder';
import { MatIconModule } from '@angular/material/icon';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import type { PricingCancellationPolicy, PricingCancellationRule } from '../../../core/contracts/payments/pricing.interface';
import type { PaymentRefundPreviewDto } from '../../../core/contracts/payments/payment-method.interface';
import { I18nPipe } from '@fssrepository/myscoutee-components';

@Component({
  selector: 'app-payment-refund-policy',
  standalone: true,
  imports: [MatIconModule, I18nPipe],
  templateUrl: './payment-refund-policy.component.html',
  styleUrl: './payment-refund-policy.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class PaymentRefundPolicyComponent implements OnChanges, DoCheck {
  private readonly i18n = inject(I18nService);
  @Input() policy: PricingCancellationPolicy | null = null;
  @Input() bookingStartAtIso = '';
  @Input() totalAmount = 0;
  @Input() currency = 'USD';
  @Input() preview: PaymentRefundPreviewDto | null = null;
  @Input() unavailable = false;

  protected current = { amount: '', note: '' };
  protected rows: { id: string; window: string; refund: string }[] = [];
  private nextDeadline = Infinity;
  private localeRevision = -1;

  ngOnChanges(): void {
    this.updatePolicy();
  }

  ngDoCheck(): void {
    if (this.i18n.revision() !== this.localeRevision || Date.now() > this.nextDeadline) this.updatePolicy();
  }

  private updatePolicy(): void {
    this.localeRevision = this.i18n.revision();
    this.nextDeadline = Infinity;
    const rules = this.policy?.enabled ? this.policy.rules ?? [] : [];
    this.rows = rules.map(rule => ({ id: rule.id, window: this.ruleWindow(rule), refund: this.ruleRefund(rule) }));
    const current = this.summary(rules);
    this.current = { amount: PricingBuilder.formatMoney(current.amount, this.preview?.currency || this.currency), note: current.note };
  }

  protected ruleWindow(rule: PricingCancellationRule): string {
    const value = Math.max(0, Number(rule.offsetValue) || 0);
    const unit = rule.offsetUnit || 'days';
    return this.i18n.translateParams('asset.borrow.cancellation.window', {
      value, unit: this.i18n.translate(`asset.borrow.unit.${value === 1 ? unit.replace(/s$/, '') : unit}`)
    });
  }

  protected ruleRefund(rule: PricingCancellationRule): string {
    if (rule.refundKind === 'full') return this.i18n.translate('full.refund');
    if (rule.refundKind === 'none') return this.i18n.translate('no.refund');
    if (rule.refundKind === 'fixed_amount') return PricingBuilder.formatMoney(Math.max(0, Number(rule.refundValue) || 0), this.currency);
    return this.i18n.translateParams('asset.borrow.refund.percent', { percent: rule.refundValue ?? 0 });
  }

  private summary(rules: readonly PricingCancellationRule[]): { amount: number; note: string } {
    if (this.preview) {
      const rule = rules.find(item => item.id === this.preview?.ruleId);
      return { amount: this.preview.refundableAmount,
        note: rule ? this.describe(rule) : this.preview.ruleDescription || this.i18n.translate(rules.length
          ? 'asset.borrow.cancellation.windows.passed' : 'payment.history.refund.preview.no.policy') };
    }
    if (!rules.length) {
      return { amount: 0, note: this.i18n.translate('payment.history.refund.preview.no.policy') };
    }
    // Match PaymentRefundCalculator: UTC offsets and the earliest eligible deadline.
    const startText = this.bookingStartAtIso.trim();
    const start = new Date(/(?:Z|[+-]\d{2}:\d{2})$/.test(startText) ? startText : `${startText}Z`);
    let eligible: PricingCancellationRule | undefined;
    const now = Date.now();
    for (const rule of rules) {
      const deadline = this.deadline(rule, start);
      if (deadline >= now && deadline < this.nextDeadline) {
        eligible = rule;
        this.nextDeadline = deadline;
      }
    }
    if (!eligible) {
      return { amount: 0, note: this.i18n.translate('asset.borrow.cancellation.windows.passed') };
    }
    const paid = Math.max(0, this.totalAmount);
    const value = Math.max(0, Number(eligible.refundValue) || 0);
    const amount = eligible.refundKind === 'full' ? paid
      : eligible.refundKind === 'none' ? 0
      : eligible.refundKind === 'fixed_amount' ? Math.min(paid, value)
      : paid * Math.min(100, value) / 100;
    return { amount: Math.round(amount * 100) / 100, note: this.describe(eligible) };
  }

  private describe(rule: PricingCancellationRule): string {
    return this.i18n.translateParams('asset.borrow.cancellation.rule.description', {
      refund: this.ruleRefund(rule), window: this.ruleWindow(rule)
    });
  }

  private deadline(rule: PricingCancellationRule, start: Date): number {
    const date = new Date(start.getTime());
    const offset = Math.max(0, Math.trunc(Number(rule.offsetValue) || 0));
    if (rule.offsetUnit === 'months') {
      const day = date.getUTCDate();
      date.setUTCDate(1);
      date.setUTCMonth(date.getUTCMonth() - offset);
      const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
      date.setUTCDate(Math.min(day, lastDay));
    } else if (rule.offsetUnit === 'hours') {
      date.setUTCHours(date.getUTCHours() - offset);
    } else {
      date.setUTCDate(date.getUTCDate() - offset * (rule.offsetUnit === 'weeks' ? 7 : 1));
    }
    return date.getTime();
  }
}
