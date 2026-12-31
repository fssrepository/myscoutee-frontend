import { ChangeDetectionStrategy, Component, DoCheck, Input, OnChanges, inject } from '@angular/core';
import { PricingBuilder } from '../../../core/base/builders/payments/pricing.builder';
import { MatIconModule } from '@angular/material/icon';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import { cancellationRefund, type PricingCancellationPolicy, type PricingCancellationRule } from '../../../core/contracts/payments/pricing.interface';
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
    let matched: PricingCancellationRule | undefined;
    this.rows = rules.map(rule => {
      if (!matched && rule.id === this.preview?.ruleId) matched = rule;
      return { id: rule.id, window: this.ruleWindow(rule), refund: this.ruleRefund(rule) };
    });
    const current = this.summary(rules, matched);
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

  private summary(rules: readonly PricingCancellationRule[], rule?: PricingCancellationRule): { amount: number; note: string } {
    if (this.preview) {
      return { amount: this.preview.refundableAmount,
        note: rule ? this.describe(rule) : this.preview.ruleDescription || this.i18n.translate(rules.length
          ? 'asset.borrow.cancellation.windows.passed' : 'payment.history.refund.preview.no.policy') };
    }
    if (!rules.length) {
      return { amount: 0, note: this.i18n.translate('payment.history.refund.preview.no.policy') };
    }
    const refund = cancellationRefund(rules, this.bookingStartAtIso, this.totalAmount);
    this.nextDeadline = refund.deadline;
    return {
      amount: refund.amount,
      note: refund.rule ? this.describe(refund.rule) : this.i18n.translate('asset.borrow.cancellation.windows.passed')
    };
  }

  private describe(rule: PricingCancellationRule): string {
    return this.i18n.translateParams('asset.borrow.cancellation.rule.description', {
      refund: this.ruleRefund(rule), window: this.ruleWindow(rule)
    });
  }
}
