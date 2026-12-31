import type { EventCheckoutRequest } from '../../../../contracts/common/activity.interface';

import { LocalEventCheckoutBasketsMapper } from './event-checkout-basket.mapper';

describe('LocalEventCheckoutBasketsMapper applied promo codes', () => {
  it('normalizes and preserves applied promo codes through a request-record-DTO round trip', () => {
    const request: EventCheckoutRequest = {
      userId: ' user-1 ',
      sourceId: 'event-1',
      optionalSubEventIds: [],
      assetSelections: [],
      acceptedPolicyIds: [],
      appliedPromoCodes: [
        ' vipphoto20 ',
        'VIPPHOTO20',
        'vipsprint5',
        '',
        '  lucaguest10 '
      ],
      basketItems: [],
      pricingSummaryRows: [],
      checkoutState: 'draft',
      lineItems: [],
      totalAmount: 25,
      currency: 'USD'
    };

    const record = LocalEventCheckoutBasketsMapper.toRecordFromRequest(request);
    const dto = LocalEventCheckoutBasketsMapper.toDto(record);
    const roundTrippedRecord = LocalEventCheckoutBasketsMapper.cloneRecord(dto);
    dto!.appliedPromoCodes.pop();
    const expectedCodes = ['VIPPHOTO20', 'VIPSPRINT5', 'LUCAGUEST10'];

    expect(record?.userId).toBe('user-1');
    expect(record?.appliedPromoCodes).toEqual(expectedCodes);
    expect(dto?.appliedPromoCodes).toEqual(expectedCodes.slice(0, -1));
    expect(roundTrippedRecord?.appliedPromoCodes).toEqual(expectedCodes);
  });

  it('rejects missing identities and normalizes partial legacy records before exposing them', () => {
    const mapper = LocalEventCheckoutBasketsMapper;
    expect(mapper.toRecordFromRequest({} as EventCheckoutRequest)).toBeNull();
    expect(mapper.toStatePatchRecord({} as never)).toBeNull();
    expect(mapper.toStatePatchRecord({ userId: ' a ', sourceId: ' b ', checkoutState: 'confirmed', checkoutSessionId: ' s ' }))
      .toMatchObject({ userId: 'a', sourceId: 'b', checkoutSessionId: 's', resultState: null });
    expect(mapper.toStatePatchRecord({ userId: 'a', sourceId: 'b', checkoutState: 'pay', resultState: 'succeeded' }))
      .toMatchObject({ resultState: 'succeeded', checkoutSessionId: null });
    expect(mapper.recordKey(null!, null!)).toBe('');
    expect(mapper.toDto(null)).toBeNull();
    expect(mapper.cloneItemRecord(null)).toBeNull();
    expect(mapper.cloneItemRecord({ id: 'id', sourceId: 'event', label: 'Seat' } as never))
      .toMatchObject({ status: 'draft', currency: 'USD', quantity: 1 });
    const base = { userId: 'a', sourceId: 'b' };
    expect(mapper.cloneRecord(base as never)).toMatchObject({ items: [], currency: 'USD', totalAmount: 0 });
    expect(mapper.toRecordFromRequest(base as EventCheckoutRequest)).toMatchObject({ currency: 'USD', items: [] });
    expect(mapper.toDto({ ...base, status: 'deleted' } as never)?.status).toBe('draft');
  });

  it('preserves paid lines, quantities, discounts, slot choices and valid item identities', () => {
    const record = LocalEventCheckoutBasketsMapper.toRecordFromRequest({
      userId: 'buyer', sourceId: 'event', checkoutState: 'waiting', currency: 'EUR',
      appliedPromoCodes: [null, ' early '],
      basketItems: [null, { id: 'item', sourceId: 'event', label: ' Seat ', status: 'pay',
        slotSourceId: 'slot', selectedDateKey: 'day', checkoutSessionId: 'session', expiresAtIso: 'expiry' }],
      pricingSummaryRows: [{}, { label: 'Offer', detail: ' Promo ', amount: -1.237, currency: 'USD', multiplier: 2 }],
      lineItems: [{}, { id: 'one', label: 'Ticket', detail: ' Seat ', currency: 'GBP', kind: 'resource' }]
    } as unknown as EventCheckoutRequest);
    expect(record).toMatchObject({
      appliedPromoCodes: ['EARLY'], slotSourceId: 'slot', selectedDateKey: 'day', checkoutSessionId: 'session',
      expiresAtIso: 'expiry', items: [{ id: 'item', label: 'Seat', status: 'pay', resultState: 'pending', currency: 'EUR' }],
      pricingSummaryRows: [{ key: 'pricing', label: 'Pricing', amount: null, currency: 'EUR' },
        { key: 'Offer', amount: -1.24, detail: 'Promo', multiplier: 2 }],
      lineItems: [{ id: 'one', label: 'Ticket', detail: 'Seat', currency: 'GBP', kind: 'resource' }]
    });
  });
});
