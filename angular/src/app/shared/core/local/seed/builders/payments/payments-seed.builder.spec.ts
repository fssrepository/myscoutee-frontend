import { SeedPaymentsBuilder } from './payments-seed.builder';

describe('SeedPaymentsBuilder', () => {
  function state() {
    const users = {
      group: { id: 'group', name: 'Alex Turner', workspaceGroupId: 'company' },
      alex: { id: 'alex', name: 'Alex Turner' },
      duplicate: { id: 'duplicate', name: 'Alex Turner' },
      anna: { id: 'anna', name: 'Farkas Anna' },
      elijah: { id: 'elijah', name: 'Elijah Brooks' }
    };
    const title = 'Trail Access 4x4';
    const events = {
      original: { id: 'original', title: 'Snowline Shuttle Briefing' },
      later: { id: 'later', title: 'Snowline Shuttle Briefing' }
    };
    const assets = {
      other: { id: 'other', ownerUserId: 'anna', title },
      car: { id: 'car', ownerUserId: 'elijah', title }
    };
    return {
      users: { ids: Object.keys(users), byId: users },
      events: { ids: Object.keys(events), byId: events },
      assets: { ids: Object.keys(assets), byId: assets, idsByOwnerUserId: { elijah: ['gone', 'other', 'car'] } }
    } as unknown as Parameters<typeof SeedPaymentsBuilder.build>[0];
  }

  it('resolves personal names once, keeps first matches and skips invalid owner entries', () => {
    const input = state();
    const readName = vi.fn(() => 'Alex Turner');
    Object.defineProperty(input.users.byId['duplicate'], 'name', { get: readName });
    const { byId } = SeedPaymentsBuilder.build(input);
    expect(readName).toHaveBeenCalledOnce();
    expect(byId['group']).toBe(input.users.byId['group']);
    expect(byId['duplicate']).toBe(input.users.byId['duplicate']);
    expect(byId['alex'].savedPaymentMethods).toHaveLength(3);
    expect(byId['alex'].affiliatePayments).toMatchObject({
      'payment-demo-alex-event': { sourceId: 'original', recipientUserId: 'anna' },
      'payment-demo-alex-asset': { sourceId: 'car', recipientUserId: 'elijah' }
    });
    expect(input.users.byId['alex'].affiliatePayments).toBeUndefined();
  });

  it('preserves local deletions, copies a partial ledger and skips catalog work on restart', () => {
    const input = state();
    const alex = input.users.byId['alex'];
    alex.savedPaymentMethods = [];
    alex.affiliatePayments = { 'payment-demo-alex-event': {
      ownerId: '', currency: 'EUR', gross: 20, refunded: 5, eventBooking: true
    } };
    input.users = SeedPaymentsBuilder.build(input);
    expect(Object.keys(alex.affiliatePayments)).toEqual(['payment-demo-alex-event']);
    expect(input.users.byId['alex'].savedPaymentMethods).toEqual([]);
    expect(input.users.byId['alex'].affiliatePayments!['payment-demo-alex-event'].refunded).toBe(5);
    input.events.byId = {};
    input.assets.idsByOwnerUserId = {};
    expect(SeedPaymentsBuilder.build(input).byId['alex']).toBe(input.users.byId['alex']);
  });

  it('reports a missing personal account rather than assigning a group profile', () => {
    const input = state();
    delete input.users.byId['alex'];
    delete input.users.byId['duplicate'];
    expect(() => SeedPaymentsBuilder.build(input)).toThrow('Missing payment fixture member: user:Alex Turner');
  });

  it.each(['event', 'asset'])('reports missing %s sources', kind => {
    const input = state();
    if (kind === 'event') input.events.byId = {};
    else input.assets.idsByOwnerUserId = {};
    expect(() => SeedPaymentsBuilder.build(input)).toThrow('Missing payment fixture source: ' + kind);
  });
});
