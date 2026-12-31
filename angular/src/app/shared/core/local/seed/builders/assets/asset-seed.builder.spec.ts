import { describe, expect, it } from 'vitest';
import { PricingBuilder } from '../../../../base/builders/payments/pricing.builder';
import { SeedPricingBuilder } from '../payments/pricing-seed.builder';
import { SeedAssetBuilder } from './asset-seed.builder';

describe('Demo asset pricing', () => {
  it('keeps demo booking prices separate from a new unpriced asset and free events', () => {
    const sample = SeedPricingBuilder.createDefaultPricingConfig('asset');
    expect(sample).toMatchObject({enabled: true, basePrice: 10, chargeType: 'per_booking'});
    expect(PricingBuilder.createDefaultPricingConfig('asset'))
      .toMatchObject({enabled: false, basePrice: 0, chargeType: 'per_attendee'});
    expect(SeedPricingBuilder.createDefaultPricingConfig()).toEqual(PricingBuilder.createDefaultPricingConfig());
    expect(SeedPricingBuilder.createDefaultPricingConfig('subevent')).toEqual(PricingBuilder.createDefaultPricingConfig('subevent'));
  });

  it('keeps absent prices absent and isolates sample rules, selections, discounts and refunds', () => {
    expect(SeedAssetBuilder.clonePricingConfig(null)).toBeNull();
    const source = SeedAssetBuilder.createSamplePricingConfig();
    expect(source).toEqual(SeedPricingBuilder.createSamplePricingConfig());
    const copy = SeedAssetBuilder.clonePricingConfig(source)!;
    copy.demandRules[0].action.value = 42;
    copy.timeRules[0].slotIds.push('slot');
    copy.audience.promoCodes[0].code = 'OTHER';
    copy.cancellationPolicy.rules[0].refundValue = 15;
    expect(source.demandRules[0].action.value).toBe(10);
    expect(source.timeRules[0].slotIds).toEqual([]);
    expect(source.audience.promoCodes[0].code).toBe('EARLY');
    expect(source.cancellationPolicy.rules[0].refundValue).toBe(50);
  });

  it.each([
    ['Transport', 'Passenger', 'Route'],
    ['Accommodation', 'Rooms', 'Check-in'],
    ['Supplies', 'Packed', 'Item condition']
  ] as const)('uses the %s fallback text and stable image seed', (type, title, detail) => {
    expect(SeedAssetBuilder.defaultAssetSubtitle(type)).toContain(title);
    expect(SeedAssetBuilder.defaultAssetDetails(type)).toContain(detail);
    expect(SeedAssetBuilder.defaultAssetImage(type)).toBe(SeedAssetBuilder.defaultAssetImage(type, ''));
  });

  it('creates independent sample catalogs covering all modes without requiring profiles', () => {
    const first = SeedAssetBuilder.buildSampleAssetCards([]);
    const second = SeedAssetBuilder.buildSampleAssetCards([]);
    expect(first).toHaveLength(16);
    expect(new Set(first.map(card => card.pricing?.mode)))
      .toEqual(new Set(['fixed', 'hybrid', 'time-based', 'demand-based']));
    expect(first[0].pricing).not.toBe(second[0].pricing);
    expect(first[0].routes).not.toBe(second[0].routes);
  });
});
