import { AppUtils } from '@fssrepository/myscoutee-base/app/shared/core/base/app-utils';
import { OperatorConfigurationMapper } from '@fssrepository/myscoutee-base/app/shared/core/base/mappers/operator/operator-configuration.mapper';

export class PaymentConfigurationMapper extends OperatorConfigurationMapper {
  static readonly PAYMENT_MERCHANT_ACCOUNT_MAX_LENGTH = 254;

  static paymentMerchantAccount(value: unknown): string {
    return `${value ?? ''}`.trim();
  }

  static paymentValidationKey(value: unknown): string | null {
    const source = value && typeof value === 'object'
      ? value as {
          providerId?: unknown;
          publicBaseUrl?: unknown;
          merchantAccount?: unknown;
        }
      : {};
    const providerId = `${source.providerId ?? ''}`.trim().toLowerCase();
    if (!providerId) {
      return null;
    }
    const publicBaseUrl = `${source.publicBaseUrl ?? ''}`.trim();
    if (!publicBaseUrl) {
      return 'operator.configuration.payment.public.url.required';
    }
    if (!this.publicBaseUrl(publicBaseUrl)) {
      return 'operator.configuration.payment.public.url.invalid';
    }
    if (providerId !== 'barion') {
      return null;
    }
    const merchantAccount = this.paymentMerchantAccount(
      source.merchantAccount
    );
    if (!merchantAccount) {
      return 'operator.configuration.payment.merchant.account.required';
    }
    return (
      merchantAccount.length > this.PAYMENT_MERCHANT_ACCOUNT_MAX_LENGTH
      || !AppUtils.isEmail(merchantAccount)
    )
      ? 'operator.configuration.payment.merchant.account.invalid'
      : null;
  }
}
