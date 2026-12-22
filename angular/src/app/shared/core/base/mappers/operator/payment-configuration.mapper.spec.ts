import { PaymentConfigurationMapper } from './payment-configuration.mapper';

describe('PaymentConfigurationMapper', () => {
  it('normalizes a secure payment base URL and allows loopback HTTP', () => {
    expect(PaymentConfigurationMapper.publicBaseUrl(
      ' https://community.example.test/ '
    )).toBe('https://community.example.test');
    expect(PaymentConfigurationMapper.publicBaseUrl(
      'http://127.0.0.1:8080/'
    )).toBe('http://127.0.0.1:8080');
    expect(PaymentConfigurationMapper.publicBaseUrl(
      'http://community.example.test'
    )).toBe('');
    expect(PaymentConfigurationMapper.publicBaseUrl(
      'https://community.example.test?secret=value'
    )).toBe('');
  });

  it('requires payment routing and a valid Barion merchant email', () => {
    expect(PaymentConfigurationMapper.paymentValidationKey({
      providerId: 'stripe',
      publicBaseUrl: '',
      merchantAccount: ''
    })).toBe('operator.configuration.payment.public.url.required');
    expect(PaymentConfigurationMapper.paymentValidationKey({
      providerId: 'stripe',
      publicBaseUrl: 'https://community.example.test',
      merchantAccount: ''
    })).toBeNull();
    expect(PaymentConfigurationMapper.paymentValidationKey({
      providerId: 'barion',
      publicBaseUrl: 'https://community.example.test',
      merchantAccount: ''
    })).toBe('operator.configuration.payment.merchant.account.required');
    expect(PaymentConfigurationMapper.paymentValidationKey({
      providerId: 'barion',
      publicBaseUrl: 'https://community.example.test',
      merchantAccount: 'merchant@example.test'
    })).toBeNull();
  });
});
