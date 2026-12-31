import { describe, expect, it, vi } from 'vitest';

import type { AssetMemberRequestDTO, PricingConfig } from '../../../contracts';
import type { EventCheckoutPricingSummaryRow } from '../../../contracts/common/activity.interface';
import { PricingBuilder } from './pricing.builder';

describe('PricingBuilder', () => {
  it('combines checkout quantities without charging for descriptive rows', () => {
    const rows = new Map<string, EventCheckoutPricingSummaryRow>();
    const add = (key: string, amount: number | null, multiplier?: number) =>
      PricingBuilder.appendPricingSummaryRow(rows, { key, label: key, multiplier }, key, key,
        amount === null ? '' : 'per day', amount, 'EUR');
    rows.set('legacy', {key: 'legacy', label: 'legacy', amount: 5});
    add('legacy', 5);
    expect(rows.get('legacy')).toMatchObject({multiplier: 2, amount: 10});
    rows.clear();
    add('fee', 1.15, 2.8);
    add('fee', 1.15, 3);
    add('note', null);
    add('note', null, 0);
    expect([...rows.values()]).toEqual([
      { key: 'fee', label: 'fee', detail: 'per day', amount: 5.75, currency: 'EUR', multiplier: 5 },
      { key: 'note', label: 'note', detail: null, amount: null, currency: 'EUR', multiplier: 2 }
    ]);
  });

  it('keeps selected live slots in first occurrence order and resets retired scopes', () => {
    const slots = PricingBuilder.slotCatalogFromEventSlotTemplates([
      { id: ' late ', startAt: ' 18:00 ' }, { id: ' ', startAt: '' }
    ]);
    expect(slots).toEqual([
      { id: 'late', label: 'Slot 1', startAt: '18:00', endAt: null },
      { id: 'slot-2', label: 'Slot 2', startAt: null, endAt: null }
    ]);
    const ids = [' slot-2 ', '', 'retired', 'late', 'slot-2', ...Array(300).fill('late')];
    const raw = {
      chargeType: 'slot', slotPricingEnabled: 'on', slotOverrides: [
        PricingBuilder.slotOverrideFromReference(slots[0], 7, 'EUR'),
        PricingBuilder.slotOverrideFromReference({id: 'slot-2', label: 'Morning'})
      ],
      timeRules: [{ appliesTo: 'selected_slots', slotIds: ids }, { appliesTo: 'selected', slotIds: ['retired'] }],
      demandRules: [{ appliesTo: ' Selected ', slotIds: ids }, { appliesTo: 'selected' }, { appliesTo: 'all', slotIds: ids }]
    };
    const catalog = [...slots, {id: '', label: 'Draft'}];
    const config = PricingBuilder.normalizePricingConfig(raw, {slotCatalog: catalog});
    const selected = { appliesTo: 'selected_slots', slotIds: ['slot-2', 'late'] };
    const all = { appliesTo: 'all_slots', slotIds: [] };
    expect(config).toMatchObject({
      chargeType: 'per_slot', slotPricingEnabled: true,
      slotOverrides: [
        {id: 'slot-override-late', slotId: 'late', price: 7, currency: 'EUR', startAt: '18:00'},
        {id: 'slot-override-slot-2', slotId: 'slot-2', price: null, currency: 'USD'}
      ],
      timeRules: [selected, all], demandRules: [selected, all, all]
    });
    expect(PricingBuilder.normalizePricingConfig(raw, {
      slotCatalog: catalog, allowedChargeTypes: ['per_booking', 'per_slot', 'per_booking'], allowSlotFeatures: false
    })).toMatchObject({chargeType: 'per_booking', slotPricingEnabled: false, slotOverrides: [], timeRules: [all, all]});
    expect(PricingBuilder.normalizePricingConfig(raw, {
      slotCatalog: slots, allowedChargeTypes: ['per_attendee']
    }).chargeType).toBe('per_attendee');
    expect(ids[0]).toBe(' slot-2 ');
  });

  it('normalizes legacy options and date ranges while keeping editable bounds and blank promo codes on request', () => {
    const raw = {
      enabled: 'enabled', amount: 'invalid', minPrice: 20, maxPrice: 12, mode: 'time', chargeType: 'booking',
      demandRulesEnabled: 'off', quantityRulesEnabled: 'disabled', quantityRules: [null, {quantity: '4.9'}],
      timeRulesEnabled: 'true', timeRules: [
        {trigger: 'date', specificDateStart: '2030-07-14'},
        {trigger: 'date', specificDateEnd: '2030-07-18'},
        {trigger: 'date', specificDateStart: '2030-07-19', specificDateEnd: '2030-07-11'}, null
      ],
      audience: {enabled: 'false', promoCodes: [null, {code: ' free ', actionKind: 'discount', value: 100}]},
      cancellationPolicy: {rules: [null, {refundKind: 'full', offsetUnit: 'months'}, {refundKind: 'none', offsetUnit: 'hours'}]},
      slotOverrides: [null, {price: 5.123, slotId: ' slot ', currency: ' eur '}]
    };
    const config = PricingBuilder.normalizePricingConfig(raw, {
      preserveEmptyPromoCodes: true, preservePriceBounds: true, slotCatalog: [{id: 'slot', label: 'Slot'}]
    });
    expect(config).toMatchObject({
      enabled: true, basePrice: 0, minPrice: 20, maxPrice: 12, chargeType: 'per_booking', mode: 'time-based',
      demandRulesEnabled: false, quantityRulesEnabled: false, quantityRules: [{minQuantity: 2}, {minQuantity: 4}],
      timeRulesEnabled: true, timeRules: [
        {specificDateEnd: '2030-07-14'}, {specificDateStart: '2030-07-18'},
        {specificDateStart: '2030-07-11', specificDateEnd: '2030-07-19'}, {trigger: 'days_before_start'}
      ],
      audience: {enabled: false, promoCodes: [{code: ''}, {code: 'FREE'}]},
      cancellationPolicy: {rules: [{refundKind: 'percent'}, {refundValue: null}, {refundValue: null}]},
      slotOverrides: [{slotId: null, label: 'Slot 1'}, {price: 5.12, currency: 'EUR'}]
    });
    const compact = PricingBuilder.compactPricingConfig(config);
    expect(compact.maxPrice).toBe(20);
    expect(compact.audience.promoCodes.map(code => code.code)).toEqual(['FREE']);
  });

  it('applies inclusive demand and day thresholds in order and reports the cap and rounding adjustments', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(2030, 6, 12, 12));
      const pricing = PricingBuilder.normalizePricingConfig({
        basePrice: 20, mode: 'hybrid', chargeType: 'booking', maxPrice: 8.23, rounding: '0.5',
        quantityRules: [{ minQuantity: 3, actionKind: 'discount_amount', value: 2 }],
        demandRules: [
          {operator: '<=', capacityFilledPercent: 50, actionKind: 'exact_price', value: 16},
          {operator: 'gt', capacityFilledPercent: 80, actionKind: 'increase', value: 50}
        ],
        timeRules: [
          {trigger: 'days', offsetValue: 1, actionKind: 'discount', value: 25},
          {trigger: 'hours', offsetValue: 24, actionKind: 'fixed_discount', value: 2},
          {trigger: 'date', actionKind: 'surcharge_amount', value: 100}
        ]
      });
      const preview = PricingBuilder.resolveAssetBorrowPricing({
        pricing, totalQuantity: 4, requestedQuantity: 2,
        startAtIso: '2030-07-13T12:00:00', endAtIso: '2030-07-13T13:00:00'
      });
      expect(preview.amount).toBe(8);
      expect(preview.rows.map(row => row.amount)).toEqual([20, -4, -4, -2, -1.77, -0.23]);
      expect(preview.rows[1].detail).toContain('= 16');
      expect(preview.rows[2].detail).toContain('-25%');
      expect(preview.rows[3].detail).toContain('-2');
    } finally {
      vi.useRealTimers();
    }
  });

  it('falls back to one day for unavailable dates and applies the configured minimum', () => {
    const pricing = PricingBuilder.normalizePricingConfig({
      enabled: true, mode: 'time', basePrice: 4, minPrice: 6,
      timeRules: [{trigger: 'date', specificDateStart: '2030-01-01', value: 100}]
    });
    const preview = PricingBuilder.resolveAssetBorrowPricing({
      pricing, totalQuantity: 1, requestedQuantity: 1, startAtIso: '', endAtIso: ''
    });
    expect(preview.amount).toBe(6);
    expect(preview.rows.map(row => row.key)).toEqual(['base', 'min-price']);
  });

  it('isolates nested price editor changes from saved configuration and tolerates older partial records', () => {
    const saved = PricingBuilder.normalizePricingConfig({
      quantityRules: [{value: 1}], timeRules: [{value: 2}], demandRules: [{value: 3}],
      cancellationPolicy: {rules: [{refundValue: 90}]}, audience: {promoCodes: [{code: 'A', value: 4}]},
      slotOverrides: [{slotId: 'am', price: 4}]
    }, {slotCatalog: [{id: 'am', label: 'Morning'}]});
    const draft = PricingBuilder.clonePricingConfig(saved);
    draft.quantityRules[0].action.value = 0;
    draft.timeRules[0].slotIds.push('am');
    draft.demandRules[0].action.value = 0;
    draft.cancellationPolicy.rules[0].refundValue = 0;
    draft.audience.promoCodes[0].action.value = 0;
    draft.slotOverrides[0].price = 0;
    expect(saved).toMatchObject({
      quantityRules: [{action: {value: 1}}], timeRules: [{slotIds: []}], demandRules: [{action: {value: 3}}],
      cancellationPolicy: {rules: [{refundValue: 90}]}, audience: {promoCodes: [{action: {value: 4}}]},
      slotOverrides: [{price: 4}]
    });
    expect(PricingBuilder.clonePricingConfig(null)).toEqual(PricingBuilder.createDefaultPricingConfig());
    expect(PricingBuilder.clonePricingConfig({} as PricingConfig)).toMatchObject({
      quantityRules: [], timeRules: [], demandRules: [], slotOverrides: [],
      cancellationPolicy: {enabled: false, rules: []}, audience: {promoCodes: []}
    });
    const legacy = JSON.parse('{"timeRules":[{}],"demandRules":[{}]}');
    expect(PricingBuilder.clonePricingConfig(legacy)).toMatchObject({
      timeRules: [{slotIds: []}], demandRules: [{slotIds: []}]
    });
  });

  it('keeps unlinked prices and falls back to attendee charges when slot charges are disabled', () => {
    const slots = PricingBuilder.slotCatalogFromEventSlotTemplates([JSON.parse('{}')]);
    expect(slots).toEqual([{id: 'slot-1', label: 'Slot 1', startAt: null, endAt: null}]);
    const raw = {chargeType: 'per_slot', slotOverrides: [{slotId: 'other', label: 'Old slot', price: 5}]};
    expect(PricingBuilder.normalizePricingConfig(raw, {slotCatalog: slots}).slotOverrides[0])
      .toMatchObject({label: 'Old slot', slotId: 'other', price: 5});
    expect(PricingBuilder.normalizePricingConfig(raw, {
      allowSlotFeatures: false, allowedChargeTypes: ['per_slot']
    }).chargeType).toBe('per_attendee');
  });

  it('uses zero offsets and neutral adjustments for incomplete rules on a same-day borrow', () => {
    const pricing = PricingBuilder.normalizePricingConfig({
      enabled: 'unknown', mode: 'hybrid', basePrice: 10, currency: ' ',
      demandRules: [null], timeRules: [{trigger: 'days'}, {trigger: 'hours'}]
    });
    const preview = PricingBuilder.resolveAssetBorrowPricing({
      pricing, totalQuantity: 0, requestedQuantity: 0, startAtIso: '', endAtIso: ''
    });
    expect(preview).toMatchObject({amount: 10, currency: 'USD'});
    expect(preview.rows.map(row => row.amount)).toEqual([10, 0, 0, 0]);
    expect(preview.rows.slice(2).map(row => row.detail)).toEqual(['≤ 0d · +0%', '≤ 0h · +0%']);
  });

  it('keeps the first normalized override ID while allowing different prices on the same slot', () => {
    const pricing = PricingBuilder.createDefaultPricingConfig();
    pricing.slotOverrides = [
      { id: ' a ', slotId: ' s ', label: '', price: 10 },
      { id: 'a', slotId: 'other', label: 'Ignored', price: 5 },
      { id: 'b', slotId: 's', label: '', price: 20 },
      { id: '', label: '', price: null },
      { id: 'slot-override-4', label: 'Ignored', price: 40 }
    ];
    expect(PricingBuilder.syncSlotOverrides(pricing, [{ id: 's', label: ' Morning ' }]).slotOverrides)
      .toMatchObject([
        { id: 'a', slotId: 's', label: 'Morning', price: 10 },
        { id: 'b', slotId: 's', label: 'Morning', price: 20 },
        { id: 'slot-override-4', slotId: null, label: 'Slot 4', price: null }
      ]);
    expect(pricing.slotOverrides[0].id).toBe(' a ');
  });

  it('keeps the supplied currency in checkout, asset and editor amounts', () => {
    const value = new Intl.NumberFormat(undefined, { minimumFractionDigits: 2 }).format(12);
    for (const code of ['USD', ' eur ', 'CZK', 'HUF', 'CHF', 'PLN']) {
      expect(PricingBuilder.formatMoney(12, code)).toBe(code.trim().toUpperCase() + ' ' + value);
    }
    expect(PricingBuilder.formatMoney(12, undefined)).toBe(value);
    expect(PricingBuilder.formatMoney(-12, 'eur', '−')).toBe('EUR −' + value);
    expect(PricingBuilder.formatMoney(Number.NaN, '')).toBe(PricingBuilder.formatMoney(0, null));
  });

  it('keeps blank price fields nullable and clamps typed prices independently from signed adjustments', () => {
    expect(PricingBuilder.parsePriceInput('')).toBeNull();
    expect(PricingBuilder.parsePriceInput('invalid')).toBeNull();
    expect(PricingBuilder.parsePriceInput(-1)).toBe(0);
    expect(PricingBuilder.parsePriceInput('1.506')).toBe(1.51);
  });

  it('reports only active priced slots once after resolving duplicates and applying catalog labels', () => {
    const onPricedSlot = vi.fn();
    const options = {slotCatalog: [{id: 'am', label: 'Morning'}], onPricedSlot};
    const slotOverrides = [
      {id: 'first', slotId: 'am', price: 0}, {id: 'first', slotId: 'am', price: 50},
      {id: 'draft', slotId: 'am', price: null}
    ];
    PricingBuilder.normalizePricingConfig({slotOverrides, slotPricingEnabled: false}, options);
    expect(onPricedSlot).not.toHaveBeenCalled();
    PricingBuilder.normalizePricingConfig({slotOverrides}, options);
    expect(onPricedSlot).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({label: 'Morning', price: 0}));
  });

  it('keeps new asset pricing off with a zero base price', () => {
    expect(PricingBuilder.createDefaultPricingConfig('asset')).toMatchObject({
      enabled: false,
      mode: 'fixed',
      basePrice: 0,
      currency: 'USD',
      chargeType: 'per_attendee'
    });

    expect(PricingBuilder.normalizePricingConfig(undefined, {
      context: 'asset',
      allowSlotFeatures: false
    })).toMatchObject({
      enabled: false,
      basePrice: 0
    });
  });

  it('preserves every asset pricing field through save normalization', () => {
    const pricing: PricingConfig = {
      enabled: true,
      mode: 'hybrid',
      basePrice: 37.5,
      currency: 'EUR',
      taxMode: 'included',
      chargeType: 'per_attendee',
      quantityRulesEnabled: true,
      quantityRules: [{
        id: 'quantity-1',
        minQuantity: 3,
        action: { kind: 'decrease_amount', value: 2.5 }
      }],
      minPrice: 12,
      maxPrice: 80,
      rounding: 'half',
      demandRulesEnabled: true,
      demandRules: [{
        id: 'demand-1',
        operator: 'lte',
        capacityFilledPercent: 65,
        action: { kind: 'increase_percent', value: 7 },
        appliesTo: 'all_slots',
        slotIds: []
      }],
      timeRulesEnabled: true,
      timeRules: [{
        id: 'time-1',
        trigger: 'hours_before_start',
        offsetValue: 48,
        specificDateStart: null,
        specificDateEnd: null,
        action: { kind: 'decrease_percent', value: 11 },
        appliesTo: 'all_slots',
        slotIds: []
      }],
      cancellationPolicy: {
        enabled: true,
        rules: [{
          id: 'cancel-1',
          offsetUnit: 'weeks',
          offsetValue: 2,
          refundKind: 'fixed_amount',
          refundValue: 18.25
        }]
      },
      slotPricingEnabled: false,
      slotOverrides: [],
      audience: {
        enabled: true,
        memberPrice: 31,
        vipPrice: 25,
        inviteOnlyDiscountPercent: 9,
        promoCodes: [{
          id: 'promo-1',
          code: 'SAVE9',
          action: { kind: 'decrease_percent', value: 9 }
        }],
        soldOutLabel: 'Show "Waitlist"'
      }
    };

    expect(PricingBuilder.compactPricingConfig(pricing, {
      context: 'asset',
      allowSlotFeatures: false
    })).toEqual(pricing);
  });

  it('does not charge for a disabled asset even when a legacy base price exists', () => {
    expect(PricingBuilder.resolveAssetBorrowPricing({
      pricing: {
        ...PricingBuilder.createDefaultPricingConfig('asset'),
        enabled: false,
        basePrice: 10
      },
      totalQuantity: 1,
      requestedQuantity: 1,
      startAtIso: '2026-08-01T10:00:00',
      endAtIso: '2026-08-01T11:00:00'
    })).toEqual({
      amount: 0,
      currency: 'USD',
      rows: []
    });
  });

  it('applies cumulative time conditions per item and doubles quantity two', () => {
    const pricing: PricingConfig = {
      ...PricingBuilder.createDefaultPricingConfig('asset'),
      enabled: true,
      mode: 'time-based',
      basePrice: 12,
      chargeType: 'per_attendee',
      minPrice: 10,
      maxPrice: 30,
      rounding: 'whole',
      timeRulesEnabled: true,
      timeRules: [
        {
          id: 'date-uplift',
          trigger: 'specific_date',
          offsetValue: null,
          specificDateStart: '2020-07-23',
          specificDateEnd: '2020-07-25',
          action: { kind: 'increase_percent', value: 25 },
          appliesTo: 'all_slots',
          slotIds: []
        },
        {
          id: 'last-24-hours',
          trigger: 'hours_before_start',
          offsetValue: 24,
          specificDateStart: null,
          specificDateEnd: null,
          action: { kind: 'increase_amount', value: 5 },
          appliesTo: 'all_slots',
          slotIds: []
        }
      ]
    };

    const oneItem = PricingBuilder.resolveAssetBorrowPricing({
      pricing,
      totalQuantity: 4,
      requestedQuantity: 1,
      startAtIso: '2020-07-23T08:30:00',
      endAtIso: '2020-07-23T09:15:00'
    });
    const twoItems = PricingBuilder.resolveAssetBorrowPricing({
      pricing,
      totalQuantity: 4,
      requestedQuantity: 2,
      startAtIso: '2020-07-23T08:30:00',
      endAtIso: '2020-07-23T09:15:00'
    });

    expect(oneItem.amount).toBe(20);
    expect(twoItems.amount).toBe(40);
    expect(twoItems.rows).toMatchObject([
      { key: 'base', amount: 12 },
      { key: 'time:date-uplift', amount: 3 },
      { key: 'time:last-24-hours', amount: 5 },
      { key: 'quantity', amount: 20, multiplier: 2 }
    ]);
  });

  it('charges every started 24-hour period for every requested item', () => {
    const preview = PricingBuilder.resolveAssetBorrowPricing({
      pricing: {
        ...PricingBuilder.createDefaultPricingConfig('asset'),
        enabled: true,
        basePrice: 12,
        chargeType: 'per_attendee',
        minPrice: 12,
        maxPrice: 12,
        rounding: 'whole'
      },
      totalQuantity: 4,
      requestedQuantity: 2,
      startAtIso: '2026-06-01T14:00:00',
      endAtIso: '2026-07-23T15:00:00'
    });

    expect(preview.amount).toBe(1272);
    expect(preview.rows).toMatchObject([
      { key: 'base', amount: 12 },
      { key: 'duration', amount: 624, multiplier: 53 },
      { key: 'quantity', amount: 636, multiplier: 2 }
    ]);
  });

  it('applies configured quantity rules before multiplying by item count', () => {
    const preview = PricingBuilder.resolveAssetBorrowPricing({
      pricing: {
        ...PricingBuilder.createDefaultPricingConfig('asset'),
        enabled: true,
        basePrice: 12,
        chargeType: 'per_attendee',
        quantityRulesEnabled: true,
        quantityRules: [{
          id: 'two-item-uplift',
          minQuantity: 2,
          action: { kind: 'increase_amount', value: 3 }
        }]
      },
      totalQuantity: 4,
      requestedQuantity: 2,
      startAtIso: '2026-07-23T08:30:00',
      endAtIso: '2026-07-23T09:15:00'
    });

    expect(preview.amount).toBe(30);
    expect(preview.rows).toMatchObject([
      { key: 'base', amount: 12 },
      { key: 'quantity-rule:two-item-uplift', amount: 3 },
      { key: 'quantity', amount: 15, multiplier: 2 }
    ]);
  });

  it('does not inspect bookings for fixed pricing or after the last unit is taken', () => {
    const startAtIso = '2026-09-09T09:00:00';
    const endAtIso = '2026-09-09T10:00:00';
    const requests = Array.from({ length: 300 }, (_, index) => ({
      id: String(index), status: 'accepted', booking: { startAtIso, endAtIso, quantity: 3 }
    } as AssetMemberRequestDTO));
    const read = vi.fn(() => 'accepted');
    Object.defineProperty(requests[0], 'status', { get: read });
    Object.defineProperty(requests[1], 'status', { get: read });
    const pricing = { ...PricingBuilder.createDefaultPricingConfig('asset'), enabled: true, basePrice: 15 };
    expect(PricingBuilder.resolveAssetBorrowPricing({
      pricing, totalQuantity: 3, requestedQuantity: 1, startAtIso, endAtIso, requests
    }).amount).toBe(15);
    expect(read).not.toHaveBeenCalled();
    expect(PricingBuilder.availableAssetQuantity(3, requests, startAtIso, endAtIso)).toBe(0);
    expect(read).toHaveBeenCalledOnce();
  });

  it('keeps strict local windows distinct from open availability and excludes applied inventory', () => {
    const availability = PricingBuilder.availableAssetQuantity.bind(PricingBuilder);
    const booking = { startAtIso: '2026-09-09T09:00:00', endAtIso: '2026-09-09T10:00:00', quantity: 2 };
    const accepted = { id: 'a', status: 'accepted', booking } as AssetMemberRequestDTO;
    const requests = [
      { ...accepted, id: 'edge', booking: { ...booking, endAtIso: booking.startAtIso } },
      { ...accepted, id: 'counted', booking: { ...booking, inventoryApplied: true } },
      { ...accepted, id: 'deleted' },
      { ...accepted, id: 'manual', status: 'pending', requestKind: 'manual' },
      { ...accepted, id: 'pending', status: 'pending' },
      { ...accepted, id: 'unknown', booking: null },
      { ...accepted, id: 'other', booking: { eventId: 'trip' } }
    ] as AssetMemberRequestDTO[];
    const options = { include: (item: AssetMemberRequestDTO) => item.id !== 'deleted' };
    expect(availability(5, requests, booking.startAtIso, booking.endAtIso, options)).toBe(2);
    expect(availability(5, requests, booking.startAtIso, booking.endAtIso,
      { ...options, allowUnspecifiedWindow: false })).toBe(3);
    expect(availability(5, requests.slice(-1), 'trip', '')).toBe(4);
    expect(availability(5, requests.slice(-1), '', '')).toBe(4);
    expect(availability(5, undefined, '', '')).toBe(5);
    expect(availability(0, requests, '', '')).toBe(0);
  });

  it('counts overlapping pending borrows as dated demand without counting the edited request twice', () => {
    const pricing: PricingConfig = {
      ...PricingBuilder.createDefaultPricingConfig('asset'),
      enabled: true,
      mode: 'demand-based',
      basePrice: 10,
      demandRulesEnabled: true,
      demandRules: [{
        id: 'two-thirds-full',
        operator: 'gte',
        capacityFilledPercent: 60,
        action: { kind: 'increase_amount', value: 5 },
        appliesTo: 'all_slots',
        slotIds: []
      }]
    };
    const pendingRequest: AssetMemberRequestDTO = {
      id: 'pending-1',
      userId: 'borrower-1',
      name: 'Borrower',
      initials: 'B',
      gender: 'man',
      status: 'pending',
      note: '',
      requestKind: 'borrow',
      booking: {
        startAtIso: '2026-09-09T09:00:00',
        endAtIso: '2026-09-09T11:00:00',
        quantity: 1,
        inventoryApplied: null
      }
    };

    const overlapping = PricingBuilder.resolveAssetBorrowPricing({
      pricing,
      totalQuantity: 3,
      requestedQuantity: 1,
      startAtIso: '2026-09-09T09:30:00',
      endAtIso: '2026-09-09T10:30:00',
      requests: [pendingRequest]
    });
    const nonOverlapping = PricingBuilder.resolveAssetBorrowPricing({
      pricing,
      totalQuantity: 3,
      requestedQuantity: 1,
      startAtIso: '2026-09-10T09:30:00',
      endAtIso: '2026-09-10T10:30:00',
      requests: [pendingRequest]
    });
    const editingCurrent = PricingBuilder.resolveAssetBorrowPricing({
      pricing,
      totalQuantity: 3,
      requestedQuantity: 1,
      startAtIso: '2026-09-09T09:30:00',
      endAtIso: '2026-09-09T10:30:00',
      requests: [pendingRequest],
      excludeRequestId: pendingRequest.id
    });

    expect(overlapping.amount).toBe(15);
    expect(nonOverlapping.amount).toBe(10);
    expect(editingCurrent.amount).toBe(10);
  });

  it('copies audited line items in order, preserving discounts and falling back for missing descriptions', () => {
    const fallback = { key: 'history', label: 'Rental', detail: 'Three days', amount: 15, currency: 'EUR' };
    const audit = {
      lineItems: [{ id: 'seat', label: 'Seat', detail: 'One', amount: 25, currency: ' EUR ' },
        { id: '', label: 'Discount', amount: -10 }, { id: 'included', label: 'Included', amount: 0 }]
    } as Parameters<typeof PricingBuilder.assetPaymentRows>[0];
    expect(PricingBuilder.assetPaymentRows(audit, fallback, 'receipt')).toMatchObject([
      { key: 'receipt-seat', amount: 25, currency: 'EUR', detail: 'One' },
      { key: 'receipt-1', amount: -10, currency: 'EUR', detail: 'Three days' },
      { key: 'receipt-included', amount: 0, currency: 'EUR' }
    ]);
  });

  it.each([':', '::'] as const)('preserves %s summary keys, late currency and per-line rounding', separator => {
    const charge = { key: 'fee', label: ' Fee ', detail: ' Tour ', amount: 1.25, multiplier: 2 };
    const rows = [
      { id: 'one', amount: 0.335, quantity: 2, pricingSummaryRows: [charge, { label: ' ' }, { key: '', label: 'Note' }] },
      { id: 'two', currency: 'EUR', amount: 0.335, expiresAtIso: 'deadline', pricingSummaryRows: [charge, { label: 'Other', currency: ' ' }] },
      { id: 'three', expiresAtIso: 'later' }
    ] as unknown as Parameters<typeof PricingBuilder.checkoutSummary>[0];
    const summary = PricingBuilder.checkoutSummary(rows, 'GBP', separator);
    expect(summary).toMatchObject({
      currency: 'EUR', totalAmount: 1.01, expiresAtIso: 'deadline',
      lineItems: [{ amount: 0.67 }, { amount: 0.34 }, { amount: 0 }],
      pricingSummaryRows: [
        { key: ['fee', 'Tour', 1.25, 'EUR'].join(separator), label: 'Fee', amount: 5, multiplier: 4, currency: 'EUR' },
        { label: 'Note', amount: null, currency: 'EUR' },
        { label: 'Other', amount: null, currency: 'USD' }
      ]
    });
    expect(PricingBuilder.checkoutSummary([], undefined, separator)).toEqual({
      currency: 'USD', totalAmount: 0, expiresAtIso: null, lineItems: [], pricingSummaryRows: []
    });
  });

  it('does not charge for selected-slot rules without a template and treats zero capacity as empty', () => {
    const start = '2035-09-11T12:00:00Z';
    const pricing = PricingBuilder.createDefaultPricingConfig();
    const prepared = PricingBuilder.prepareEventPricing({
      ...pricing, enabled: true, mode: 'hybrid', basePrice: 15, timeRulesEnabled: true, demandRulesEnabled: true,
      demandRules: [{ id: 'empty', appliesTo: 'all_slots', slotIds: [], operator: 'lte', capacityFilledPercent: 0,
        action: { kind: 'decrease_amount', value: 2 } }],
      timeRules: [{ id: 'holiday', appliesTo: 'selected_slots', slotIds: ['trip'], trigger: 'specific_date', offsetValue: null,
        specificDateStart: '2035-09-11', specificDateEnd: '2035-09-11', action: { kind: 'increase_amount', value: 5 } }]
    }, PricingBuilder.slotCatalogFromEventSlotTemplates([{ id: 'trip', startAt: start }]));
    const occupancy = { capacityTotal: 0, acceptedMembers: 0 };
    expect(PricingBuilder.eventSlotPrice(prepared, null, start, occupancy).amount).toBe(13);
    expect(PricingBuilder.eventSlotPrice(prepared, 'trip', start, occupancy).amount).toBe(18);
  });
});
