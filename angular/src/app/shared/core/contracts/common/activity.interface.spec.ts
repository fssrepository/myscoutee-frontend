import { describe, expect, it } from 'vitest';

import { PricingBuilder } from '../../base/builders/payments/pricing.builder';
import {
  ActivityEventDetailDTO, defaultUserGameFilterPreferences, inviteCandidatesRoute,
  type EventCheckoutBasket, type EventCheckoutBasketItem
} from './activity.interface';

describe('ActivityEventDetailDTO Mingle configuration', () => {
  it('keeps a new Mingle event unconfigured until configuration is provided', () => {
    const event = new ActivityEventDetailDTO().apply({ mode: 'Mingle' });

    expect(event.mingleConfiguration).toBeNull();
  });
});

describe('event pricing snapshots', () => {
  it('keeps the original quantity thresholds and discounts when a draft is edited', () => {
    const pricing = PricingBuilder.normalizePricingConfig({
      enabled: true, basePrice: 20,
      quantityRules: [{id: 'bulk', minQuantity: 5, actionKind: 'discount', value: 10}]
    });
    const copy = new ActivityEventDetailDTO().apply({pricing});
    copy.pricing!.quantityRules[0].minQuantity = 8;
    copy.pricing!.quantityRules[0].action.value = 25;
    expect(pricing.quantityRules).toEqual([
      {id: 'bulk', minQuantity: 5, action: {kind: 'decrease_percent', value: 10}}
    ]);
    expect(ActivityEventDetailDTO.clonePricingConfig(null)).toBeNull();
  });
});

describe('calendar recurrence', () => {
  const generate = ActivityEventDetailDTO.generateSlotOccurrenceStarts.bind(ActivityEventDetailDTO);

  it('retains the local hour and subseconds and includes both fortnight boundaries', () => {
    const start = new Date(2026, 2, 22, 16, 45, 22, 500);
    const end = new Date(2026, 3, 5, 16, 45, 22, 500);
    expect(generate(' Bi-weekly ', start, new Date(2026, 2, 1), end)).toEqual([start, end]);
    expect(generate('biweekly', start, new Date(+start + 1), new Date(+end - 1))).toEqual([]);
    expect(generate('weekly', start, new Date(2026, 2, 15), start)).toEqual([new Date(2026, 2, 15, 16, 45, 22, 500), start]);
    expect(generate('daily', start, new Date(2026, 2, 28), new Date(2026, 2, 30))).toEqual([
      new Date(2026, 2, 28, 16, 45, 22, 500), new Date(2026, 2, 29, 16, 45, 22, 500)
    ]);
  });

  it('bounds a page after filtering the first day and keeps the original leap-year anchor', () => {
    const start = new Date(2024, 1, 29, 10);
    const end = new Date(2040, 3, 10);
    expect(generate('daily', start, start, end, false, 0)).toEqual([]);
    expect(generate('daily', start, new Date(+start + 1), end, false, 2)).toEqual([
      new Date(2024, 2, 1, 10), new Date(2024, 2, 2, 10)
    ]);
    expect(generate('yearly', start, new Date(2027, 0, 1), end, false, 2)).toEqual([
      new Date(2027, 1, 28, 10), new Date(2028, 1, 29, 10)
    ]);
  });

  it('keeps the UTC appointment date even when the local date is already tomorrow', () => {
    const start = new Date('2026-03-22T23:45:59.990Z');
    const end = new Date('2026-04-05T23:45:59.990Z');
    expect(generate('biweekly', start, start, end, true)).toEqual([start, end]);
    expect(generate('monthly', new Date('2026-01-31T23:30Z'), new Date('2026-01-31T23:31Z'),
      new Date('2026-04-29T23:59Z'), true)).toEqual([new Date('2026-02-28T23:30Z'), new Date('2026-03-31T23:30Z')]);
  });

  it.each(['yearly', 'annually', 'annual'])('restores leap days for %s slots', frequency => {
    const start = new Date(2024, 1, 29, 10);
    expect(generate(frequency, start, new Date(2026, 2, 1), new Date(2028, 1, 29, 10))).toEqual([
      new Date(2027, 1, 28, 10), new Date(2028, 1, 29, 10)
    ]);
    expect(generate(frequency, start, new Date(2027, 0, 1), new Date(2027, 1, 20))).toEqual([]);
  });

  it.each(['', 'one-time', 'custom'])('copies a single in-range start for "%s"', frequency => {
    const start = new Date(2026, 2, 22, 15);
    const [copy] = generate(frequency, start, start, start);
    expect(copy).toEqual(start);
    expect(copy).not.toBe(start);
    expect(generate(frequency, start, new Date(+start + 1), new Date(+start + 2))).toEqual([]);
    expect(generate(frequency, start, new Date(+start - 2), new Date(+start - 1))).toEqual([]);
  });

  it('skips invalid dates and unsupported patterns', () => {
    const start = new Date(2026, 2, 22, 15);
    expect(generate('unknown', start, start, start)).toEqual([]);
    expect(generate('daily', new Date(NaN), start, start)).toEqual([]);
    expect(generate('weekly', start, start, new Date(NaN))).toEqual([]);
    expect(generate(null as unknown as string, start, start, start)).toEqual([start]);
  });

  it('uses the same short label for generated slots, including invalid boundaries', () => {
    const start = new Date(2026, 2, 22, 16, 45);
    const end = new Date(2026, 2, 22, 18);
    expect(ActivityEventDetailDTO.formatTimeframeLabel(start, end, 'One-time')).toBe('Mar 22 · 4:45 PM - 6:00 PM');
    expect(ActivityEventDetailDTO.formatTimeframeLabel(start, end, 'Weekly')).toBe('Weekly · Mar 22 · 4:45 PM - 6:00 PM');
    expect(ActivityEventDetailDTO.formatTimeframeLabel(new Date(NaN), new Date(NaN), 'One-time'))
      .toBe('Invalid Date · Invalid Date - Invalid Date');
  });

  it('keeps the original fortnight for afternoon slots across the spring clock change', () => {
    const start = new Date(2026, 2, 22, 16, 45);
    expect(ActivityEventDetailDTO.matchesSlotFrequency(new Date(2026, 2, 22), start, 'bi-weekly')).toBe(true);
    expect(ActivityEventDetailDTO.matchesSlotFrequency(new Date(2026, 2, 29), start, 'biweekly')).toBe(false);
    expect(ActivityEventDetailDTO.matchesSlotFrequency(new Date(2026, 3, 5), start, 'biweekly')).toBe(true);
    expect(ActivityEventDetailDTO.matchesSlotFrequency(new Date(2026, 2, 8), start, 'biweekly')).toBe(false);
  });
});

describe('event slot metadata at the shared schedule boundary', () => {
  it('retains and normalizes subevent definitions on a closed date override', () => {
    const definitions = ActivityEventDetailDTO.normalizeSubEventDefinitions([{
      id: 'sub-1', name: ' Briefing ', description: '', timing: 'Before', offsetMinutes: 10,
      durationMinutes: 15, location: '', optional: false, capacityMin: 1, capacityMax: 5,
      pricing: null
    }]);
    const [slot] = ActivityEventDetailDTO.normalizeSlotTemplates([{
      id: ' slot-1 ', startAt: '2026-10-12T10:00', overrideDate: '2026-10-13',
      closed: true, subEventDefinitions: definitions
    }]);
    expect(slot).toEqual({id: 'slot-1', startAt: '', overrideDate: '2026-10-13',
      closed: true, subEventDefinitions: definitions});
    expect(slot.subEventDefinitions?.[0].name).toBe('Briefing');
  });
});

describe('checkout basket snapshots', () => {
  const item: EventCheckoutBasketItem = {
    id: ' item ', sourceId: ' event ', kind: 'resource', label: ' Equipment ', detail: ' Box ',
    amount: 10, currency: ' EUR ', quantity: 2.8, status: 'confirmed', resultState: 'succeeded',
    slotSourceId: ' source ', slotTemplateId: ' tpl ', selectedDateKey: ' 2026-01-03 ', subEventId: ' sub ',
    resourceType: 'Supplies', checkoutSessionId: ' session ', createdAtIso: ' c ', updatedAtIso: ' u ', expiresAtIso: ' e ',
    pricingSummaryRows: [{key: ' fee ', label: ' Fee ', detail: ' Booking ', amount: 10, currency: ' CHF ', multiplier: 2.7},
      {key: '', label: ' Tax '}, {key: '', label: ''}]
  };

  const basket: EventCheckoutBasket = {
    userId: ' user ', sourceId: ' event ', status: 'pay', items: [item],
    slotSourceId: ' source ', selectedDateKey: ' date ', checkoutSessionId: ' session ', expiresAtIso: ' expires ',
    pricingSummaryRows: [], totalAmount: 20, currency: ' GBP ', appliedPromoCodes: [' sale ', 'SALE', '', null as unknown as string],
    lineItems: [{id: ' row ', kind: 'event', label: ' Fee ', detail: ' day ', amount: 20, currency: ''},
      {id: 'free', kind: 'resource', label: 'Extra', detail: '', amount: 0, currency: ' EUR '}]
  };

  it('isolates item and aggregate prices and respects their different fallback currencies', () => {
    const event = new ActivityEventDetailDTO().apply({ checkoutBasket: basket });
    const copy = event.checkoutBasket!;
    expect(copy).toMatchObject({userId: 'user', sourceId: 'event', status: 'pay', slotSourceId: 'source', selectedDateKey: 'date',
      checkoutSessionId: 'session', expiresAtIso: 'expires', appliedPromoCodes: ['SALE'], currency: 'GBP', totalAmount: 20});
    expect(copy.lineItems).toEqual([{id: 'row', kind: 'event', label: 'Fee', detail: 'day', amount: 20, currency: 'GBP'},
      {id: 'free', kind: 'resource', label: 'Extra', detail: '', amount: 0, currency: 'EUR'}]);
    expect(copy.items[0]).toMatchObject({id: 'item', sourceId: 'event', label: 'Equipment', detail: 'Box',
      quantity: 2, resourceType: 'Supplies', slotTemplateId: 'tpl', subEventId: 'sub', createdAtIso: 'c', updatedAtIso: 'u'});
    expect(copy.pricingSummaryRows).toEqual([
      {key: 'fee', label: 'Fee', detail: 'Booking', amount: 10, currency: 'CHF', multiplier: 2},
      {key: 'Tax', label: 'Tax', detail: null, amount: null, currency: 'GBP', multiplier: null},
      {key: 'pricing', label: 'Pricing', detail: null, amount: null, currency: 'GBP', multiplier: null}
    ]);
    expect(copy.items[0].pricingSummaryRows[1].currency).toBe('EUR');
    copy.items[0].pricingSummaryRows[0].amount = 999;
    expect(copy.pricingSummaryRows[0].amount).toBe(10);
    expect(item.pricingSummaryRows[0].amount).toBe(10);
    expect(event.apply({checkoutBasket: null}).checkoutBasket).toBeNull();
  });

  it('uses explicit summary rows even when the basket has no lines', () => {
    expect(ActivityEventDetailDTO.cloneCheckoutBasket(null)).toBeNull();
    expect(ActivityEventDetailDTO.cloneCheckoutBasket({
      ...basket, pricingSummaryRows: [{ key: 'quoted', label: 'Server price', amount: 99 }]
    })?.pricingSummaryRows).toMatchObject([{key: 'quoted', amount: 99, currency: 'GBP'}]);
    expect(ActivityEventDetailDTO.cloneCheckoutBasket({pricingSummaryRows: [{key: 'manual', label: 'Quote'}]} as EventCheckoutBasket)).toMatchObject({currency: 'USD', items: [], lineItems: [], totalAmount: 0, appliedPromoCodes: [],
        pricingSummaryRows: [{key: 'manual', label: 'Quote', currency: 'USD'}]});
    expect(ActivityEventDetailDTO.cloneCheckoutBasket({} as EventCheckoutBasket)?.pricingSummaryRows).toEqual([]);
  });

  it('omits missing and invalid items from the basket and derived price breakdown', () => {
    const invalid = { ...item, label: ' ' };
    const copy = ActivityEventDetailDTO.cloneCheckoutBasket({
      ...basket, items: [null as unknown as EventCheckoutBasketItem, invalid, item], currency: '',
      lineItems: [{}, {id: 'missing-label'}, {id: 'ok', label: 'No fee'}] as EventCheckoutBasket['lineItems']
    })!;
    expect(copy.items).toHaveLength(1);
    expect(copy.pricingSummaryRows).toHaveLength(3);
    expect(copy.lineItems).toEqual([{id: 'ok', label: 'No fee', detail: '', amount: 0, currency: 'USD'}]);
    expect(ActivityEventDetailDTO.cloneCheckoutBasketItem({...item, sourceId: ''})).toBeNull();
    expect(ActivityEventDetailDTO.cloneCheckoutBasketItem(null)).toBeNull();
    expect(ActivityEventDetailDTO.cloneCheckoutBasketItem({} as EventCheckoutBasketItem)).toBeNull();
  });

  it('normalizes missing payment and quantity values and retains subevent lines', () => {
    const basic = { id: 'one', sourceId: 'schedule', label: 'Entry' } as EventCheckoutBasketItem;
    expect(ActivityEventDetailDTO.cloneCheckoutBasketItem(basic)).toMatchObject({
      kind: 'event', status: 'draft', resultState: 'pending', currency: 'USD', amount: 0, quantity: 1, pricingSummaryRows: []
    });
    expect(ActivityEventDetailDTO.cloneCheckoutBasketItem({...basic, kind: 'sub_event', quantity: -2})?.kind).toBe('sub_event');
  });

  it('keeps failure and pending states across deleted and completed items', () => {
    const state = (...states: EventCheckoutBasketItem['resultState'][]) =>
      ActivityEventDetailDTO.checkoutBasketResultState({items: states.map(resultState => ({resultState}))});
    expect(ActivityEventDetailDTO.checkoutBasketResultState(undefined)).toBeNull();
    expect(state()).toBeNull();
    expect(state('deleted')).toBe('deleted');
    expect(state('succeeded', 'deleted')).toBe('succeeded');
    expect(state(undefined, 'succeeded')).toBe('pending');
    expect(state('succeeded', 'failed', 'pending')).toBe('failed');
    expect(['deleted', 'failed', 'succeeded', 'missing'].map(ActivityEventDetailDTO.normalizeCheckoutResultState))
      .toEqual(['deleted', 'failed', 'succeeded', 'pending']);
    const statuses = ['confirmed', 'waiting', 'approval-pending', 'approved', 'pay', 'cancelled', 'rejected'];
    expect(statuses.map(ActivityEventDetailDTO.normalizeCheckoutState)).toEqual(statuses);
  });
});

describe('event details at the editor and persistence boundaries', () => {
  it('copies slot and stage metadata, preserves omitted fields and clears explicit nulls', () => {
    const nextSlot = {id: 'slot', parentEventId: 'event', slotTemplateId: 'template', title: 'Slot', timeframe: '',
      startAtIso: '', endAtIso: '', capacityTotal: 10, acceptedMembers: 1, pendingMembers: 2};
    const currentStage = {id: 'stage', name: 'A', stageNumber: 1, totalStages: 2, status: 'active'};
    const locationCoordinates = {latitude: 47, longitude: 19};
    const event = new ActivityEventDetailDTO().apply({campaignId: ' campaign ', full: true, distanceKm: 3,
      currentStage, nextSlot, upcomingSlots: [nextSlot], locationCoordinates, mode: 'Tournament',
      mingleConfiguration: ActivityEventDetailDTO.normalizeMingleConfiguration({groupSize: 1, plannedRounds: 120,
        roundDurationMinutes: 10.9, breakDurationMinutes: -3, requireGenderBalance: false})});
    expect(event.apply(undefined)).toBe(event);
    expect(event.apply({})).toMatchObject({campaignId: 'campaign', mode: 'Tournament', full: true,
      currentStage, nextSlot, locationCoordinates, mingleConfiguration: {groupSize: 2, plannedRounds: 100,
        roundDurationMinutes: 10, breakDurationMinutes: 0, requireGenderBalance: false}});
    expect(event.nextSlot).not.toBe(nextSlot);
    expect(event.upcomingSlots[0]).not.toBe(nextSlot);
    expect(event.currentStage).not.toBe(currentStage);
    expect(event.locationCoordinates).not.toBe(locationCoordinates);
    expect(event.apply({campaignId: null, nextSlot: null, currentStage: null, locationCoordinates: null,
      mingleConfiguration: null})).toMatchObject({campaignId: null, nextSlot: null, currentStage: null,
        locationCoordinates: null, mingleConfiguration: null});
    expect(ActivityEventDetailDTO.normalizeMingleConfiguration(undefined)).toEqual({
      groupSize: 4, plannedRounds: 4, roundDurationMinutes: 20, breakDurationMinutes: 5, requireGenderBalance: true
    });
  });

  it('persists instants without altering editor times or opening closed overrides', () => {
    const time = '2026-03-22T09:05';
    const instant = new Date(2026, 2, 22, 9, 5).toISOString();
    const event = new ActivityEventDetailDTO().apply({dateRange: {startAt: time, endAt: 'unparsed', precision: 'date'},
      slotTemplates: [{id: 'open', startAt: time}, {id: 'closed', startAt: '', closed: true, overrideDate: '2026-04-01'}]});
    const payload = event.toPersistencePayload();
    expect(payload.startAtIso).toBe(instant);
    expect(payload.dateRange).toEqual({startAt: instant, endAt: 'unparsed', precision: 'date'});
    expect(payload.slotTemplates.map(slot => slot.startAt)).toEqual([instant, '']);
    expect(event.slotTemplates[0].startAt).toBe(time);
    expect(event.startAtIso).toBe(time);
    expect(ActivityEventDetailDTO.toIsoDateTimeLocal(new Date(2026, 2, 22, 9, 5))).toBe(time);
    expect(ActivityEventDetailDTO.normalizeDateRange(undefined)).toEqual({startAt: '', endAt: '', precision: 'minute'});
    expect(new ActivityEventDetailDTO().toPersistencePayload().startAtIso).toBe('');
    const partial = Object.assign(new ActivityEventDetailDTO(), JSON.parse('{"startAtIso":null}'));
    expect(partial.toPersistencePayload().startAtIso).toBe('');
    const legacy = Object.assign(new ActivityEventDetailDTO(), {dateRange: {}, startAtIso: time, endAtIso: time});
    expect(legacy.apply({}).dateRange).toEqual({startAt: time, endAt: time, precision: 'minute'});
  });

  it('keeps normalized capacities consistent even with incomplete data', () => {
    const event = new ActivityEventDetailDTO();
    const range = (capacityMin: number | null, capacityMax: number | null) =>
      Object.assign(event, {capacityMin, capacityMax}).normalizeCapacityRange();
    expect(range(8.9, 3)).toEqual({min: 8, max: 8});
    expect(range(5, null)).toEqual({min: 5, max: 5});
    expect(range(null, 7)).toEqual({min: null, max: 7});
    expect(range(null, NaN)).toEqual({min: null, max: null});
  });

  it('fills missing policy and stage labels and keeps consecutive and overlapping stages distinct', () => {
    const event = new ActivityEventDetailDTO();
    const legacy = JSON.parse('[{},{"id":" ","title":" ","name":" ","description":" text ","required":false}]');
    event.applyPolicies([...legacy, {id: ' a ', title: ' A ', description: ' B ', required: true}]);
    expect(event.policies).toEqual([{id: 'policy-1', title: 'Policy 1', description: '', required: true},
      {id: 'policy-2', title: 'Policy 2', description: 'text', required: false},
      {id: 'a', title: 'A', description: 'B', required: true}]);
    event.applySubEvents([...legacy, {id: ' stage ', name: ' Round ', tournamentLeaderboardType: 'Fifa',
      startAt: '2026-01-01', endAt: '2026-01-02', capacityMin: 5, capacityMax: 3, stageResultRevision: 4}]);
    expect(event.subEvents[0]).toMatchObject({id: 'subevent-1', name: 'Sub Event 1', startAt: '', endAt: ''});
    expect(event.subEvents[1].id).toBe('subevent-2');
    expect(event.subEvents[2]).toMatchObject({id: 'stage', name: 'Round', capacityMax: 5, stageResultRevision: 4,
      tournamentLeaderboardType: 'Fifa'});
    event.applySubEventDefinitions([...legacy, {id: 'third', name: 'Final', timing: 'After',
      durationMinutes: 15, offsetMinutes: 5, tournamentLeaderboardType: 'Fifa'}]);
    expect(event.subEventDefinitions[0]).toMatchObject({id: 'subevent-definition-1', name: 'Sub Event 1'});
    expect(event.subEventDefinitions[1].name).toBe('Sub Event 2');
    const [first, second, last] = event.subEventDefinitions;
    expect(ActivityEventDetailDTO.subEventDefinitionTimeline(undefined)).toEqual([]);
    expect(ActivityEventDetailDTO.subEventDefinitionTimeline([first])[0].startOffsetMinutes).toBe(0);
    expect(ActivityEventDetailDTO.subEventDefinitionTimeline([
      {...first, timing: 'Before', durationMinutes: 20, offsetMinutes: 2}, {...second, offsetMinutes: 4}, last
    ]).map(row => row.startOffsetMinutes)).toEqual([2, 6, 11]);
  });

  it('normalizes image galleries before applying the gallery limit', () => {
    const event = new ActivityEventDetailDTO().apply({imageUrl: ' cover '});
    expect(event.imageUrls).toEqual(['cover']);
    expect(event.apply({imageUrls: [' first ', 'first', 'second', '']}).imageUrl).toBe('first');
    expect(event.apply({imageUrls: []}).imageUrl).toBe('');
    expect(ActivityEventDetailDTO.normalizeImageUrls(null)).toEqual([]);
    expect(ActivityEventDetailDTO.normalizeImageUrls(JSON.parse('[null, "a"]'))).toEqual(['a']);
    expect(() => ActivityEventDetailDTO.normalizeImageUrls(['1','2','3','4','5','6'])).toThrow('at most five');
  });

  it('normalizes event filters and chooses the invitation endpoint by owner', () => {
    expect(['private', 'friends', 'Invitation only', null].map(ActivityEventDetailDTO.normalizeVisibility))
      .toEqual(['Friends only', 'Friends only', 'Invitation only', 'Public']);
    expect(ActivityEventDetailDTO.normalizeBlindMode('Blind')).toBe('Blind Event');
    expect(ActivityEventDetailDTO.normalizeBlindMode(null)).toBe('Open Event');
    expect(ActivityEventDetailDTO.normalizeMode(undefined)).toBe('Casual');
    expect(ActivityEventDetailDTO.normalizeTopics([null, '##A', '#', 'B', 'C', 'D', 'E', 'F'])).toEqual(['A','B','C','D','E']);
    expect(ActivityEventDetailDTO.normalizeTopics('A')).toEqual([]);
    expect(ActivityEventDetailDTO.normalizeTopicToken(' ##City ')).toBe('city');
    expect(ActivityEventDetailDTO.normalizeTopicToken(undefined)).toBe('');
    expect(inviteCandidatesRoute('chat')).toBe('/activities/chats/invite-candidates');
    expect(inviteCandidatesRoute('event')).toBe('/activities/events/invite-candidates');
    expect(defaultUserGameFilterPreferences().genders).toEqual([]);
    expect(defaultUserGameFilterPreferences('man').genders).toEqual(['woman']);
    expect(defaultUserGameFilterPreferences('woman').genders).toEqual(['man']);
  });

  it('keeps usable label text for incomplete times', () => {
    expect(ActivityEventDetailDTO.buildTimeframeLabel('', '', 'Daily')).toBe('');
    expect(ActivityEventDetailDTO.buildTimeframeLabel('', 'until', 'Daily')).toBe('until');
    expect(ActivityEventDetailDTO.buildTimeframeLabel('from', '', 'Daily')).toBe('from');
    expect(ActivityEventDetailDTO.buildTimeframeLabel('2026/03/22T09:05', '2026/03/22T10:00', 'Daily'))
      .toBe('Daily · Mar 22 · 9:05 AM - 10:00 AM');
    expect(ActivityEventDetailDTO.buildTimeframeLabel('2026-03-22', '', 'Daily')).toBe('2026-03-22');
  });
});
