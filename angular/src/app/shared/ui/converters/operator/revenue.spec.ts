import { expect, it } from 'vitest';
import { revenueAmountFormatter } from './revenue';

it('renders report amounts with the currency scale and preserves legacy currency codes', () => {
  const usd = revenueAmountFormatter('en-US', { currencyCode: ' usd ', fractionDigits: 2 });
  expect(usd(128)).toBe('$1.28');
  expect(usd(undefined)).toBe('$0.00');
  const legacy = revenueAmountFormatter('en', { currencyCode: 'credits', fractionDigits: 0 });
  expect(legacy(123)).toBe('CREDITS 123');
});
