import { AppUtils } from '@fssrepository/myscoutee-base/app/shared/core/base/app-utils';
import type { PaymentEuroSummaryDto } from '../../../../contracts/payments/payment-method.interface';
import { SEED_PAYMENT_EXCHANGE_RATES } from '../../../seed/payment-exchange-rates';

type Amounts = Partial<Pick<PaymentEuroSummaryDto, 'outgoing' | 'incoming' | 'gross' | 'refunded'>>;

export class LocalPaymentSummaryMapper {
  static currency(userId: string): string {
    const saved = globalThis.localStorage?.getItem(`myscoutee.summary-currency.${userId}`) || 'EUR';
    return Object.hasOwn(SEED_PAYMENT_EXCHANGE_RATES, saved) ? saved : 'EUR';
  }

  static build(userId: string, rows: readonly ({ currency: string } & Amounts)[]): PaymentEuroSummaryDto {
    const currency = this.currency(userId);
    const result: PaymentEuroSummaryDto = {
      currency, currencies: Object.keys(SEED_PAYMENT_EXCHANGE_RATES).sort(AppUtils.compareCodeUnits),
      outgoing: 0, incoming: 0, gross: 0, refunded: 0, net: 0, missingRates: 0
    };
    for (const row of rows) {
      const rate = SEED_PAYMENT_EXCHANGE_RATES[row.currency];
      if (!rate) { result.missingRates++; continue; }
      for (const key of ['outgoing', 'incoming', 'gross', 'refunded'] as const) {
        result[key] += Math.round((row[key] ?? 0) / rate * SEED_PAYMENT_EXCHANGE_RATES[currency] * 100);
      }
    }
    for (const key of ['outgoing', 'incoming', 'gross', 'refunded'] as const) result[key] /= 100;
    result.net = Math.round((result.gross - result.refunded) * 100) / 100;
    return result;
  }
}
