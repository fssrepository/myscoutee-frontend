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

  it('distinguishes disabled, incomplete and malformed provider settings', () => {
    const mapper = PaymentConfigurationMapper;
    expect(mapper.paymentValidationKey(null)).toBeNull();
    expect(mapper.paymentValidationKey({ providerId: '  ' })).toBeNull();
    expect(mapper.paymentValidationKey({ providerId: 'stripe' })).toBe('operator.configuration.payment.public.url.required');
    expect(mapper.paymentValidationKey({ providerId: 'stripe', publicBaseUrl: 'http://example.test' }))
      .toBe('operator.configuration.payment.public.url.invalid');
    const config = { providerId: ' BARION ', publicBaseUrl: 'https://example.test' };
    expect(mapper.paymentValidationKey(config)).toBe('operator.configuration.payment.merchant.account.required');
    for (const merchantAccount of ['bad', 'x'.repeat(255) + '@example.test']) {
      expect(mapper.paymentValidationKey({ ...config, merchantAccount }))
        .toBe('operator.configuration.payment.merchant.account.invalid');
    }
  });
});
