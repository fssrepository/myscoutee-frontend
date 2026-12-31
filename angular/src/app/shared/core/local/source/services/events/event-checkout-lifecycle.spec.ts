import { TestBed } from '@angular/core/testing';
import type { EventCheckoutRequest, EventCheckoutState } from '../../../../contracts/common/activity.interface';
import { WorkspaceMemoryDb } from '../../../../common/workspace.db';
import { LocalEventCheckoutBasketsRepository } from '../../repositories/events/event-checkout-baskets.repository';
import { LocalEventCheckoutBasketsMapper } from '../../mappers/events/event-checkout-basket.mapper';
import { LocalEventsService } from './events.service';

const start = '2099-03-10T12:00:00Z';
const now = Date.parse('2099-03-10T09:00:00Z');

describe('Local checkout deadline and purge contract', () => {
  let persisted: any;
  let baskets: LocalEventCheckoutBasketsRepository;
  let parent: any;
  let service: any;
  const members = new Map<string, any>();
  beforeEach(() => {
    persisted = undefined;
    parent = { id: 'event', startAtIso: start, pricing: { enabled: true }, paymentDeadlineEnabled: true, paymentDeadlineHours: 4 };
    members.clear();
    TestBed.configureTestingModule({ providers: [{ provide: WorkspaceMemoryDb, useValue: {
      whenReady: async () => {}, readIndexedDbTableEntry: async () => structuredClone(persisted),
      updateIndexedDbTableEntry: async (_key: string, update: (entry: unknown) => unknown) => {
        const next = update(structuredClone(persisted));
        persisted = structuredClone(next);
        return next;
      }
    } }] });
    baskets = TestBed.inject(LocalEventCheckoutBasketsRepository);
    service = Object.assign(Object.create(LocalEventsService.prototype), {
      eventCheckoutBasketsRepository: baskets,
      waitForRouteDelay: async () => {},
      affiliateRepository: { recordPayment: vi.fn(), flushToIndexedDb: vi.fn(async () => {}) },
      usersRepository: { queryUserById: (id: string) => ({id, workspaceGroupId: null}) },
      eventsRepository: {
        queryEventRecordById: () => parent,
        peekKnownItemById: () => parent,
        leaveEvent: vi.fn((userId: string) => { members.get(userId).status = 'deleted'; }),
        flushToIndexedDb: vi.fn(async () => {})
      },
      activityMembersRepository: { eventMembership: (_id: string, userId: string) => members.get(userId) },
      assetTicketsRepository: { synchronizeForMemberChange: vi.fn() }
    });
  });
  afterEach(() => { vi.restoreAllMocks(); TestBed.resetTestingModule(); });

  const request = (userId: string, status: EventCheckoutState = 'confirmed'): EventCheckoutRequest => ({
    optionalSubEventIds: [], assetSelections: [], acceptedPolicyIds: [], appliedPromoCodes: [],
    userId, sourceId: 'event', checkoutState: status, currency: 'EUR', totalAmount: 100,
    basketItems: [{ id: 'event:item', kind: 'event', sourceId: 'event', label: 'Event', detail: '',
      amount: 100, currency: 'EUR', quantity: 1, status, resultState: 'pending',
      expiresAtIso: '2199-01-01T00:00:00Z', pricingSummaryRows: [] }],
    lineItems: [], pricingSummaryRows: []
  });

  it('uses saved grace settings instead of caller expiry, including OFF and earliest slot', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(now - 7200000);
    const saved = await service.saveCheckoutBasketRecord(request('auto'));
    expect(saved.items[0].expiresAtIso).toBe('2099-03-10T08:00:00.000Z');
    parent.paymentDeadlineEnabled = false;
    expect(service.checkoutDeadline('auto', 'event', [])).toBe('2099-03-10T12:00:00.000Z');
    parent.paymentDeadlineEnabled = true;
    parent.upcomingSlots = [{ id: 'early', startAtIso: '2099-03-10T11:00:00Z' }, { id: 'late', startAtIso: start }];
    expect(service.checkoutDeadline('auto', 'event', ['late', 'early'])).toBe('2099-03-10T07:00:00.000Z');
    vi.mocked(Date.now).mockReturnValue(now);
    await expect(service.saveCheckoutBasketRecord(request('late'))).rejects.toThrow('event.checkout.payment.deadline.passed');
  });

  it('expires manual and automatic unpaid reservations once, preserving paid membership and grace-OFF', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(now - 7200000);
    for (const [userId, status] of [['manual', 'approved'], ['auto', 'confirmed'], ['paid', 'pay'], ['off', 'confirmed']] as const) {
      parent.paymentDeadlineEnabled = userId !== 'off';
      members.set(userId, { userId, status: userId === 'paid' ? 'accepted' : 'pending' });
      await service.saveCheckoutBasketRecord(request(userId, status));
      if (userId === 'paid') await baskets.updateBasketState({ userId, sourceId: 'event', checkoutState: 'pay', resultState: 'succeeded' });
    }
    expect(await service.purgeExpiredCheckoutBaskets(now)).toBe(2);
    expect(await service.purgeExpiredCheckoutBaskets(now)).toBe(0);
    expect(await baskets.loadBasketByEvent('manual', 'event')).toBeNull();
    expect(await baskets.loadBasketByEvent('auto', 'event')).toBeNull();
    expect((await baskets.loadBasketByEvent('paid', 'event'))?.totalAmount).toBe(100);
    expect(await baskets.loadBasketByEvent('off', 'event')).not.toBeNull();
    expect([...members.values()].map(item => item.status)).toEqual(['deleted', 'deleted', 'accepted', 'pending']);
    expect(service.eventsRepository.leaveEvent).toHaveBeenCalledTimes(2);
  });

  it('preserves both owners when two checkout saves overlap', async () => {
    await Promise.all(['alex', 'kim'].map(id => service.saveCheckoutBasketRecord(request(id))));
    expect((await baskets.loadBasketByEvent('alex', 'event'))?.userId).toBe('alex');
    expect((await baskets.loadBasketByEvent('kim', 'event'))?.userId).toBe('kim');
  });

  it('hydrates only the requested keys in a batch and keeps the selected results detached', async () => {
    for (const id of ['alex', 'kim']) await service.saveCheckoutBasketRecord(request(id));
    const clone = vi.spyOn(LocalEventCheckoutBasketsMapper, 'cloneRecord');
    const page = await baskets.loadBasketsByEvents(' alex ', [' event ', 'event', '', 'missing']);
    expect([...page.keys()]).toEqual(['event']);
    expect(clone.mock.calls.some(([record]) => record?.userId === 'kim')).toBe(false);
    page.get('event')!.items[0].label = 'Changed';
    expect((await baskets.loadBasketByEvent('alex', 'event'))?.items[0].label).toBe('Event');
  });

  it('counts active reservations across owners from one snapshot without counting completed and deleted rows', async () => {
    const make = (userId: string) => LocalEventCheckoutBasketsMapper.toRecordFromRequest(request(userId))!;
    const alex = make('alex'), kim = make('kim');
    const item = { ...alex.items[0], slotSourceId: 'am', selectedDateKey: '2099-03-10' };
    alex.items = [item, { ...item, quantity: 2 }, { ...item, id: 'paid', status: 'pay', resultState: 'succeeded' },
      { ...item, id: 'gone', resultState: 'deleted' }];
    await baskets.saveBasket(alex);
    await baskets.saveBasket(kim);
    await baskets.saveBasket({ ...kim, sourceId: 'unrelated' });
    persisted.byKey['invalid'] = { sourceId: 'event' };
    const read = vi.spyOn(TestBed.inject(WorkspaceMemoryDb), 'readIndexedDbTableEntry');
    const result = await baskets.loadSlotReservations('alex', 'event');
    expect(read).toHaveBeenCalledOnce();
    expect(result.basket).toMatchObject({ status: 'pay', totalAmount: 300, slotSourceId: 'am', selectedDateKey: '2099-03-10' });
    expect(result.reservations.map(row => row.quantity)).toEqual([2, 1]);
    expect((await baskets.loadSlotReservations('other', 'absent'))).toEqual({ basket: null, reservations: [] });
    expect(await baskets.loadBasketByEvent('', 'event')).toBeNull();
    expect(await baskets.loadBasketsByEvents('alex', [])).toEqual(new Map());
    expect(await baskets.loadBasketsByEvents('', ['event'])).toEqual(new Map());
    expect(await baskets.saveBasket({ ...alex, userId: ' ' })).toBeNull();
  });

  it('keeps replaced lines as history and prices only the newest selection with the review rules', async () => {
    const source = LocalEventCheckoutBasketsMapper.toRecordFromRequest(request('alex'))!;
    const item = source.items[0];
    const pricingSummaryRows = [{ key: 'ticket', label: 'Ticket', amount: 12.5, multiplier: 2 }];
    const latest = { ...item, amount: 12.5, quantity: 2, pricingSummaryRows };
    await baskets.saveBasket(source);
    await baskets.saveBasket(source);
    const saved = await baskets.saveBasket({ ...source, items: [latest, { ...latest, id: 'extra', quantity: 1 }] });
    expect(persisted.keys).toEqual(['alex::event']);
    expect(persisted.byKey['alex::event'].items.map((row: any) => row.status))
      .toEqual(['deleted', 'deleted', 'confirmed', 'confirmed']);
    expect(saved).toMatchObject({ totalAmount: 37.5, currency: 'EUR', lineItems: [{ amount: 25 }, { amount: 12.5 }],
      pricingSummaryRows: [{ key: 'ticket::::12.5::EUR', amount: 50, multiplier: 4 }] });
    const paid = { userId: 'alex', sourceId: 'event', checkoutState: 'pay' as const, checkoutSessionId: ' session ' };
    expect(await baskets.updateBasketState(paid)).toMatchObject({ status: 'pay', checkoutSessionId: 'session' });
    expect(await baskets.updateBasketState({ ...paid, checkoutSessionId: 'other' })).toMatchObject({ checkoutSessionId: 'session' });
    expect(await baskets.updateBasketState({ ...paid, userId: '' })).toBeNull();
    expect(await baskets.updateBasketState({ ...paid, sourceId: 'other' })).toBeNull();
    expect(await baskets.saveBasket({ ...source, items: [] })).toBeNull();
    expect(persisted.byKey['alex::event']).toMatchObject({
      lineItems: [], pricingSummaryRows: [], totalAmount: 0, checkoutSessionId: null, expiresAtIso: null
    });
    expect(await baskets.loadBasketByEvent('alex', 'event')).toBeNull();
  });

  it('distinguishes due, prepaid and free accepted reservations without reopening completed lines', async () => {
    const source = LocalEventCheckoutBasketsMapper.toRecordFromRequest(request('due'))!;
    await baskets.saveBasket(source);
    expect(await baskets.finalizeAcceptedReservation('due', 'event')).toMatchObject({
      status: 'approved', items: [{ resultState: 'pending' }]
    });
    const item = source.items[0];
    await baskets.saveBasket({ ...source, userId: 'free', items: [{ ...item, amount: 0 }] });
    await baskets.saveBasket({ ...source, userId: 'paid', items: [{ ...item, checkoutSessionId: 'checkout' }] });
    for (const id of ['free', 'paid']) {
      const completed = await baskets.finalizeAcceptedReservation(id, 'event');
      expect(completed).toMatchObject({ status: 'approved', items: [{ resultState: 'succeeded' }] });
      expect(await baskets.finalizeAcceptedReservation(id, 'event')).toEqual(completed);
    }
    expect((await baskets.loadSlotReservations('due', 'event')).reservations).toHaveLength(1);
  });

  it('rechecks deadlines after a payment or removal between reading and committing an expiry', async () => {
    const source = LocalEventCheckoutBasketsMapper.toRecordFromRequest(request('due'))!;
    const item = source.items[0];
    for (const userId of ['due', 'paid', 'removed', 'other']) {
      await baskets.saveBasket({ ...source, userId, items: [{ ...item, expiresAtIso: '2020-01-01' },
        { ...item, id: 'open', expiresAtIso: null }] });
    }
    const expire = vi.fn();
    const db = TestBed.inject(WorkspaceMemoryDb);
    const read = db.readIndexedDbTableEntry.bind(db);
    vi.spyOn(db, 'readIndexedDbTableEntry').mockImplementationOnce(async key => {
      const snapshot = await read(key);
      delete persisted.byKey['removed::event'];
      persisted.byKey['paid::event'].items[0].resultState = 'succeeded';
      return snapshot;
    });
    expect(await baskets.purgeExpiredReservations(expire, now, id => id !== 'other')).toBe(1);
    expect(expire).toHaveBeenCalledExactlyOnceWith('due', 'event');
    expect((await baskets.loadBasketByEvent('paid', 'event'))?.items[0].resultState).toBe('succeeded');
    expect(await baskets.purgeExpiredReservations(expire, now)).toBe(1);
    expect(await baskets.purgeExpiredReservations(expire)).toBe(0);
  });

  it('checks a selected slot at most once and keeps the parent fallback for unlisted or undated slots', () => {
    let reads = 0;
    const ids = Array.from({ length: 300 }, (_, i) => String(i));
    parent.upcomingSlots = ids.map(id => ({
      get id() { reads++; return id; },
      startAtIso: id === '0' ? null : '2099-03-10T13:00:00Z'
    }));
    expect(service.checkoutDeadline('alex', 'event', [...ids, 'missing', '2'])).toBe('2099-03-10T08:00:00.000Z');
    expect(reads).toBeLessThanOrEqual(ids.length);
    reads = 0;
    expect(service.checkoutDeadline('alex', 'event', [])).toBe('2099-03-10T08:00:00.000Z');
    expect(reads).toBe(0);
    expect(service.checkoutDeadline('alex', 'event', ['299'])).toBe('2099-03-10T09:00:00.000Z');
  });

  it('uses the parent deadline when the selected occurrence has no rules and rejects missing starts', async () => {
    service.eventsRepository.queryEventRecordById = (_userId: string, id: string) =>
      id === 'child' ? { parentEventId: 'event' } : parent;
    delete parent.paymentDeadlineHours;
    expect(service.checkoutDeadline('alex', 'child', ['unscheduled'])).toBe('2099-03-10T08:00:00.000Z');
    parent.upcomingSlots = [{ id: 'early', startAtIso: '2099-03-10T10:00:00Z' }];
    expect(service.checkoutDeadline('alex', 'child', ['early', 'early'])).toBe('2099-03-10T06:00:00.000Z');
    parent.startAtIso = null;
    expect(() => service.checkoutDeadline('alex', 'child', [null])).toThrow('start time is required');
    parent.upcomingSlots = [{ id: 'early', startAtIso: null }];
    expect(() => service.checkoutDeadline('alex', 'child', ['early'])).toThrow('start time is required');
    parent = null;
    await expect(service.saveCheckoutBasket({ ...request('alex'), sourceId: 'child' })).rejects.toThrow('was not found');
  });

  it('keeps normalized basket changes scoped to the supplied viewer and session', async () => {
    const patch = { userId: ' alex ', sourceId: ' event ', checkoutState: 'pay', checkoutSessionId: ' bill ' };
    expect(await service.saveCheckoutBasket(request(' '))).toBeNull();
    expect(await service.updateCheckoutBasketState({ ...patch, sourceId: ' ' })).toBeNull();
    expect(await service.loadCheckoutBasketByEvent('', 'event')).toBeNull();
    expect(await service.loadCheckoutBasketByEvent('alex', ' ')).toBeNull();
    for (const ids of [['', 'event', 'bill'], ['alex', '', 'bill'], ['alex', 'event', ''], ['kim', 'event', 'bill']]) {
      expect(await service.loadCheckoutPaymentAudit(...ids)).toBeNull();
    }
    const source = request(' alex ');
    const entry = { ...source.basketItems![0], kind: 'sub_event' as const,
      pricingSummaryRows: [{ key: 'ticket', label: 'Seat', amount: 100 }] };
    expect(await service.saveCheckoutBasket({ ...source, sourceId: ' event ', basketItems: [entry] }))
      .toMatchObject({ userId: 'alex', sourceId: 'event' });
    expect(await service.updateCheckoutBasketState(patch)).toMatchObject({ checkoutSessionId: 'bill' });
    expect(await service.loadCheckoutPaymentAudit('alex', 'event', 'old')).toBeNull();
    const audit = await service.loadCheckoutPaymentAudit(' alex ', ' event ', ' bill ');
    expect(audit).toMatchObject({ auditKind: 'booking_price_revision', revisionNumber: 1, amount: 100,
      bookingQuantity: 1, currency: 'EUR', pricingSummaryRows: [{ amount: 100 }], lineItems: [{ amount: 100 }] });
    expect(audit.bookingStatus).toBe('joined');
    audit.basketItems[0].label = 'Changed';
    expect((await service.loadCheckoutBasketByEvent('alex', 'event')).items[0].label).toBe('Event');
    await service.updateCheckoutBasketState({ ...patch, checkoutState: 'cancelled' });
    expect(await service.loadCheckoutPaymentAudit('alex', 'event', 'bill')).toBeNull();
  });

  it('authorizes free resources once, reuses payment references and rejects cancelled events', async () => {
    const source = request('alex');
    const resource = { ...source.basketItems![0], sourceId: 'asset', kind: 'resource' as const, amount: 0 };
    const free = { ...source, basketItems: [resource], totalAmount: 0, currency: ' ' };
    await service.saveCheckoutBasket({ ...free, basketItems: [{ ...resource, checkoutSessionId: 'existing' }] });
    expect(await service.loadCheckoutPaymentAudit('alex', 'event', 'existing')).toMatchObject({
      amount: 0, bookingQuantity: null, auditKind: 'payment', revisionNumber: 0
    });
    parent.creatorUserId = 'organizer';
    const payment = await service.authorizeCheckout(source);
    expect(payment).toMatchObject({ amount: 100, currency: 'EUR' });
    expect(service.affiliateRepository.recordPayment).toHaveBeenCalledExactlyOnceWith(
      'alex', payment.id, 'EUR', 100, 0, false, 'event', 'organizer'
    );
    expect(await service.authorizeCheckout(free)).toMatchObject({ amount: 0, currency: 'USD' });
    parent.cancelled = true;
    await expect(service.authorizeCheckout(source)).rejects.toThrow('event.cancelled');
    expect(service.affiliateRepository.recordPayment).toHaveBeenCalledTimes(2);
    expect(service.affiliateRepository.flushToIndexedDb).toHaveBeenCalledTimes(2);
  });

  it('limits expiry to the selected base workspace, preserving accepted memberships', async () => {
    service.usersRepository.queryUserById = (id: string) => ({ workspaceGroupId: id === 'direct' ? 'myscoutee-work' : 'group' });
    service.jobGroups = { find: () => ({ groupType: 'work' }) };
    for (const id of ['direct', 'profile']) {
      members.set(id, { userId: id, status: 'accepted' });
      await service.saveCheckoutBasket(request(id));
    }
    expect(await service.purgeExpiredCheckoutBaskets(now, null)).toBe(0);
    expect(await service.purgeExpiredCheckoutBaskets(now, 'myscoutee-work')).toBe(2);
    expect(service.eventsRepository.leaveEvent).not.toHaveBeenCalled();
    expect(service.assetTicketsRepository.synchronizeForMemberChange).not.toHaveBeenCalled();
  });
});
