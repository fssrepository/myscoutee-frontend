import { describe, expect, it } from 'vitest';
import { PricingBuilder } from '../../../../base/builders';

import {
  ActivityEventDetailDTO,
  type ActivityEventRecord,
  type ActivitySubEventResourceStateDTO,
  type ActivitySubEventStageRuntimeStateDTO,
  type SubEventsSlotDTO
} from '../../../../contracts/common/activity.interface';
import { LocalActivitySubEventStageRuntimeMapper as Runtime } from '../common/activity.mapper';
import { LocalActivityEventDetailsMapper, LocalActivityEventsMapper } from './event.mapper';

describe('Event date persistence', () => {
  it.each([
    ['', ''],
    ['2099-03-10T12:00:00Z', ''],
    ['', '2099-03-10T15:00:00Z'],
    ['2099-03-10T12:00:00Z', '2099-03-10T12:37:00Z']
  ])('preserves start %s and end %s without inventing dates', (startAtIso, endAtIso) => {
    const record = LocalActivityEventDetailsMapper.toRecord(new ActivityEventDetailDTO().apply({
      id: 'date-test', userId: 'owner', creatorUserId: 'owner', startAtIso, endAtIso
    }));
    expect(record.startAtIso).toBe(startAtIso);
    expect(record.endAtIso).toBe(endAtIso);
    const restored = LocalActivityEventDetailsMapper.toDto(JSON.parse(JSON.stringify(record)));
    expect(restored.startAtIso).toBe(startAtIso);
    expect(restored.endAtIso).toBe(endAtIso);
  });
});

describe('LocalActivityEventDetailsMapper empty child definitions', () => {
  it('canonicalizes enabled empty Slots and Sub Events to the root Event shape', () => {
    const payload = new ActivityEventDetailDTO().apply({
      id: 'event-1',
      userId: 'user-1',
      creatorUserId: 'user-1',
      title: 'Runtime Event',
      startAtIso: '2099-03-10T12:00:00Z',
      endAtIso: '2099-03-10T15:00:00Z',
      frequency: 'Custom',
      slotsEnabled: true,
      slotTemplates: [],
      subEventsEnabled: true,
      subEventDefinitions: []
    });

    const record = LocalActivityEventDetailsMapper.toRecord(payload);

    expect(record.slotsEnabled).toBe(false);
    expect(record.slotTemplates).toEqual([]);
    expect(record.frequency).toBe('One-time');
    expect(record.subEventsEnabled).toBe(false);
    expect(record.subEventDefinitions).toEqual([]);
  });
});

describe('LocalActivityEventsMapper slot-scoped main Event runtime', () => {
  it('keeps a saved childless Event as MAIN_EVENT after serialization and replaces it with real children', () => {
    const saved = LocalActivityEventDetailsMapper.toRecord(new ActivityEventDetailDTO().apply({
      id: 'root', userId: 'owner', creatorUserId: 'owner', title: 'Saved Event',
      startAtIso: '2099-03-10T12:00:00Z', endAtIso: '2099-03-10T15:00:00Z',
      subEventsEnabled: false, subEventDefinitions: [], slotsEnabled: false,
      capacityMax: 8, acceptedMembers: 2
    }));
    const reloaded = JSON.parse(JSON.stringify(saved));
    const slots = LocalActivityEventsMapper.toSubEventsSlots('root', reloaded, {
      userId: 'owner', eventId: 'root', order: 'upcoming', rangeStart: '2099-03-01', rangeEnd: '2099-03-01'
    });
    expect(slots).toHaveLength(1);
    expect(slots[0]).toMatchObject({ id: 'main-event:root', parentEventId: 'root', slotSourceId: null });
    expect(slots[0].subEventItems).toHaveLength(1);
    expect(slots[0].subEventItems[0]).toMatchObject({
      id: 'main-event:root', eventId: 'root', runtimeKind: 'MAIN_EVENT', name: 'Saved Event',
      capacityMax: 8, membersAccepted: 2
    });
    for (const status of ['D', 'T', 'I']) {
      expect(LocalActivityEventsMapper.toSubEventsSlots('root', { ...reloaded, status })).toEqual([]);
    }
    reloaded.subEventsEnabled = true;
    reloaded.subEventDefinitions = [{ id: 'child', name: 'Programme', startOffsetMinutes: 0, durationMinutes: 60 }];
    const changed = LocalActivityEventsMapper.toSubEventsSlots('root', reloaded);
    expect(changed[0].subEventItems.map(item => item.id)).toEqual(['child']);
    expect(changed[0].subEventItems.some(item => item.runtimeKind === 'MAIN_EVENT')).toBe(false);
  });

  it('maps every Slot without Sub Event definitions to one MAIN_EVENT item', () => {
    const parent = LocalActivityEventDetailsMapper.toRecord(new ActivityEventDetailDTO().apply({
      id: 'event-1',
      userId: 'user-1',
      type: 'hosting',
      title: 'Runtime Event',
      subtitle: 'Slot-scoped main runtimes',
      location: 'Austin',
      creatorUserId: 'user-1',
      startAtIso: '2099-03-10T12:00:00Z',
      endAtIso: '2099-03-10T15:00:00Z',
      frequency: 'Custom',
      slotsEnabled: true,
      slotTemplates: [
        { id: 'slot-1', startAt: '2099-03-10T12:00:00Z', subEventDefinitions: [] },
        { id: 'slot-2', startAt: '2099-03-10T13:00:00Z', subEventDefinitions: [] }
      ],
      subEventsEnabled: false,
      subEventDefinitions: [],
      capacityMin: 1,
      capacityMax: 8,
      acceptedMembers: 1,
      pendingMembers: 0
    }));

    const slots = LocalActivityEventsMapper.toSubEventsSlots('event-1', parent, {
      userId: 'user-1',
      eventId: 'event-1',
      order: 'upcoming',
      view: 'day',
      anchorDate: '2099-03-10',
      rangeStart: '2099-03-10',
      rangeEnd: '2099-03-10'
    });

    expect(slots).toHaveLength(2);
    expect(slots.map(slot => slot.slotTemplateId)).toEqual(['slot-1', 'slot-2']);
    for (const slot of slots) {
      expect(slot.subEventItems).toHaveLength(1);
      expect(slot.subEventItems[0]).toMatchObject({
        id: `main-event:${slot.slotSourceId}`,
        runtimeKind: 'MAIN_EVENT',
        eventId: 'event-1',
        name: 'Runtime Event',
        capacityMax: 8
      });
    }
  });
});

describe('LocalActivityEventsMapper common resource metrics', () => {
  it('keeps the stored common counters for a viewer with an empty own assignment state', () => {
    const slots: readonly SubEventsSlotDTO[] = [{
      id: 'event-1:default',
      parentEventId: 'event-1',
      slotSourceId: null,
      subEventItems: [{
        id: 'sub-1',
        name: 'Sub Event',
        description: '',
        startAt: '2099-03-10T12:00:00Z',
        endAt: '2099-03-10T13:00:00Z',
        optional: false,
        capacityMin: 0,
        capacityMax: 8,
        membersAccepted: 0,
        membersPending: 0,
        carsAccepted: 1,
        carsPending: 0,
        carsCapacityMin: 0,
        carsCapacityMax: 4,
        accommodationAccepted: 1,
        accommodationPending: 0,
        accommodationCapacityMin: 0,
        accommodationCapacityMax: 3,
        suppliesAccepted: 3,
        suppliesPending: 0,
        suppliesCapacityMin: 0,
        suppliesCapacityMax: 6
      }]
    }];
    const rileyState: ActivitySubEventResourceStateDTO = {
      ownerId: 'event-1',
      subEventId: 'sub-1',
      assetOwnerUserId: 'riley',
      assetAssignmentIds: {},
      assetSettingsByType: {},
      supplyContributionEntriesByAssetId: {},
      fallbackAssetCardsByType: {},
      resourceMetricsByType: {}
    };
    const key = LocalActivityEventsMapper.subEventResourceRecordKey(rileyState);

    const result = LocalActivityEventsMapper.withSubEventStates(
      slots,
      new Map([[key, rileyState]]), new Map(),
      'riley'
    );

    expect(result[0]?.subEventItems[0]).toMatchObject({
      carsAccepted: 1,
      carsCapacityMax: 4,
      accommodationAccepted: 1,
      accommodationCapacityMax: 3,
      suppliesAccepted: 3,
      suppliesCapacityMax: 6
    });
  });
});


describe('activity event external link', () => {
  it('keeps the link in the list DTO so the card menu needs no detail request', () => {
    const record = LocalActivityEventDetailsMapper.toRecord(new ActivityEventDetailDTO().apply({
      id: 'external-event', userId: 'viewer', creatorUserId: 'organizer',
      sourceLink: 'https://example.com/event'
    }));
    expect(LocalActivityEventsMapper.toDto(record).sourceLink).toBe('https://example.com/event');
  });
});

describe('Event gallery persistence', () => {
  it('round-trips five ordered images and uses the first as the card cover', () => {
    const images = ['a', 'b', 'c', 'd', 'e'];
    const dto = new ActivityEventDetailDTO().apply({ id: 'gallery', userId: 'owner', creatorUserId: 'owner', imageUrls: images });
    const record = LocalActivityEventDetailsMapper.toRecord(dto.toPersistencePayload());
    const restored = LocalActivityEventDetailsMapper.toDto(record);
    expect(restored.imageUrls).toEqual(images);
    expect(LocalActivityEventsMapper.toDto(record).imageUrl).toBe('a');
    restored.apply({ imageUrls: ['b', 'c'] });
    expect(restored.toPersistencePayload().imageUrl).toBe('b');
    restored.apply({ imageUrls: [] });
    const cleared = LocalActivityEventDetailsMapper.toDto(LocalActivityEventDetailsMapper.toRecord(restored.toPersistencePayload()));
    expect(cleared.imageUrls).toEqual([]);
    expect(cleared.imageUrl).toBe('');
  });
  it('accepts legacy single images but rejects a sixth event image', () => {
    expect(new ActivityEventDetailDTO().apply({ imageUrl: 'old' }).imageUrls).toEqual(['old']);
    expect(() => new ActivityEventDetailDTO().apply({ imageUrls: ['1','2','3','4','5','6'] })).toThrow();
  });
});


describe('Subevents compact calendar cells', () => {
  const slot = (id: string, day: number, hour = 10, endHour = 11): SubEventsSlotDTO => ({id, parentEventId: 'event',
    startAt: new Date(2027, 3, day, hour).toISOString(), endAt: new Date(2027, 3, day, endHour).toISOString(), subEventItems: []});
  const query = {userId: 'user', eventId: 'event', rangeStart: '2027-04-01', rangeEnd: '2027-04-02'};
  it('keeps five details, aggregates six and counts all 300 instead of truncating at 240', () => {
    const sparse = Array.from({length: 5}, (_, i) => slot(`s${i}`, 1));
    const dense = Array.from({length: 300}, (_, i) => slot(`d${i}`, 2));
    const result = LocalActivityEventsMapper.compactCalendarSlots([...sparse, ...dense], {...query, view: 'month', calendarCellLimit: 5});
    expect(result.slots).toEqual(sparse);
    expect(result.cells).toHaveLength(1);
    expect(result.cells[0].count).toBe(300);
    const six = LocalActivityEventsMapper.compactCalendarSlots(dense.slice(0, 6), {...query, view: 'month', calendarCellLimit: 5});
    expect(six.slots).toEqual([]);
    expect(six.cells[0].count).toBe(6);
  });
  it('preserves sparse portions of slots crossing a dense hour and excludes the exact end boundary', () => {
    const longer = slot('long', 1, 9, 11);
    const result = LocalActivityEventsMapper.compactCalendarSlots([longer, slot('short', 1)], {...query, view: 'week', calendarCellLimit: 1});
    expect(result.slots).toEqual([longer]);
    expect(result.cells).toHaveLength(1);
    expect(new Date(result.cells[0].startAt).getHours()).toBe(10);
    expect(result.cells[0].count).toBe(2);
  });
  it('clips at local midnight and treats missing, zero and inverted durations as points', () => {
    const overnight = slot('overnight', 0, 23, 25);
    const point = { ...slot('point', 1, 0), endAt: null };
    const late = slot('late', 2, 23, 27);
    const result = LocalActivityEventsMapper.compactCalendarSlots([
      late, slot('outside', 3, 0), slot('before', 0, 22, 24), point, overnight,
      slot('zero', 1, 0, 0), slot('inverted', 1, 0, -1), slot('early', 1, 1)
    ], { ...query, view: 'week', calendarCellLimit: 3 });
    expect(result.slots.map(row => row.id)).toEqual(['late', 'early']);
    expect(result.cells).toEqual([{startAt: new Date(2027, 3, 1).toISOString(),
      endAt: new Date(2027, 3, 1, 1).toISOString(), count: 4}]);
  });

  it('keeps only real local hours across a daylight-saving transition', () => {
    const start = new Date(2027, 2, 14), end = new Date(2027, 2, 15);
    const slots = ['a', 'b'].map(id => ({ ...slot(id, 1), startAt: start.toISOString(), endAt: end.toISOString() }));
    const result = LocalActivityEventsMapper.compactCalendarSlots(slots, { ...query,
      rangeStart: '2027-03-14', rangeEnd: '2027-03-14', view: 'week', calendarCellLimit: 1 });
    expect(result.cells).toHaveLength((+end - +start) / 3600000);
    expect(result.cells.every(cell => cell.count === 2)).toBe(true);
    expect(result.slots).toEqual([]);
  });

  it('validates compact views even when no events matched', () => {
    const valid = { ...query, view: 'month' as const, calendarCellLimit: 1 };
    for (const invalid of [{ rangeStart: '' }, { rangeEnd: '' }, { rangeStart: '2027-04-04' },
      { rangeEnd: '2027-07-01' }, { calendarCellLimit: 0 }, { calendarCellLimit: 21 }]) {
      expect(() => LocalActivityEventsMapper.compactCalendarSlots([], { ...valid, ...invalid })).toThrow(/calendar/);
    }
    expect(LocalActivityEventsMapper.compactCalendarSlots([], valid)).toEqual({slots: [], cells: []});
    expect(LocalActivityEventsMapper.compactCalendarSlots([], { ...query, calendarCellLimit: 1 }).cells).toEqual([]);
  });

  it('leaves ordinary list data unchanged', () => {
    const slots = [slot('s', 1)];
    expect(LocalActivityEventsMapper.compactCalendarSlots(slots, {...query, view: 'day'})).toEqual({slots, cells: []});
  });
});


describe('Slot current stage after batched runtime hydration', () => {
  it('keeps two slots with identical stage IDs and different runtime states independent', () => {
    const items = ['qualifiers', 'finals'].map(id => ({id, name: id, stageStatus: 'RS', groupsCount: 3, stageResultRevision: 2,
      optional: false, tournamentLeaderboardType: 'Score'}));
    const slots = ['slot-a', 'slot-b'].map(id => ({id, parentEventId: 'event', slotSourceId: id,
      subEventItems: items} as SubEventsSlotDTO));
    const states = new Map<string, ActivitySubEventStageRuntimeStateDTO>([
      ['slot-a:qualifiers', {ownerId: 'slot-a', subEventId: 'qualifiers', stageStatus: 'F'}],
      ['slot-a:finals', {ownerId: 'slot-a', subEventId: 'finals', stageStatus: 'S'}],
      ['slot-b:qualifiers', {ownerId: 'slot-b', subEventId: 'qualifiers', stageStatus: 'A'}]
    ].map(([, state]) => {
      const value = state as ActivitySubEventStageRuntimeStateDTO;
      return [LocalActivityEventsMapper.subEventStageRuntimeRecordKey(value), value];
    }));
    const resourceUpdate = Runtime.toRecord({ ownerId: 'slot-b', subEventId: 'finals', groupsCount: null });
    states.set(resourceUpdate.id, Runtime.toState(resourceUpdate)!);
    const result = LocalActivityEventsMapper.withSubEventStates(slots, new Map(), states, 'viewer');
    expect(result[1].subEventItems[1]).toMatchObject({ groupsCount: 3, stageResultRevision: 2 });
    expect(result[0].currentStage).toEqual({id: 'finals', name: 'finals', stageNumber: 2, totalStages: 2, status: 'S'});
    expect(result[1].currentStage).toEqual({id: 'qualifiers', name: 'qualifiers', stageNumber: 1, totalStages: 2, status: 'A'});
    expect(slots[0].subEventItems[0].stageStatus).toBe('RS');
  });
});

describe('Local event projection regressions', () => {
  it('carries tournament requests through DTO editing and back to the card counter', () => {
    const draft = new ActivityEventDetailDTO().apply({
      id: 'soccer', userId: 'owner', mode: 'Tournament', activity: 0,
      subEvents: [{ id: 'qualifiers', groupsPending: 3 }, { id: 'final', groupsPending: 2 }] as ActivityEventRecord['subEvents']
    });
    const saved = LocalActivityEventDetailsMapper.toRecord(draft);
    expect(saved.subEvents?.map(row => row.groupsPending)).toEqual([3, 2]);
    expect(LocalActivityEventsMapper.toDto(saved).activity).toBe(5);
    expect(LocalActivityEventDetailsMapper.toDto(saved).subEvents[1].groupsPending).toBe(2);
  });

  it('includes the last local calendar day even west of UTC', () => {
    const start = new Date(2099, 3, 5, 17);
    const parent = { id: 'course', title: 'Activities', slotsEnabled: true,
      startAtIso: start.toISOString(), endAtIso: new Date(2099, 3, 5, 19).toISOString(),
      slotTemplates: [{ id: 'class', startAt: start.toISOString() }] } as ActivityEventRecord;
    const slots = LocalActivityEventsMapper.toSubEventsSlots('course', parent,
      { userId: 'member', eventId: 'course', rangeStart: '2099-04-05', rangeEnd: '2099-04-05' });
    expect(slots.map(row => row.slotTemplateId)).toEqual(['class']);
  });

  it('reads the stored stage counters once for all occurrences of a repeated event', () => {
    const items: ActivityEventRecord['subEvents'] = [];
    let reads = 0;
    const parent = { id: 'course', title: 'Class', slotsEnabled: true, frequency: 'Daily',
      startAtIso: '2099-03-10T12:00:00', endAtIso: '2099-03-30T16:00:00',
      slotTemplates: [{ id: 'a', startAt: '2099-03-10T12:00:00' }],
      get subEvents() { reads++; return items; }
    } as ActivityEventRecord;
    const slots = LocalActivityEventsMapper.toSubEventsSlots('course', parent,
      { userId: 'member', eventId: 'course', rangeStart: '2099-03-10', rangeEnd: '2099-03-31' });
    expect(slots).toHaveLength(21);
    expect(reads).toBe(1);
  });
});

const stage = {
  name: 'Match', description: '', optional: false, timing: 'After' as const, offsetMinutes: 0, durationMinutes: 45,
  capacityMin: 0, capacityMax: 10, startAt: '', endAt: '', membersAccepted: 0, membersPending: 0,
  carsPending: 0, accommodationPending: 0, suppliesPending: 0
};

describe('Event list and detail projections', () => {
  const occurrence = {
    id: 'monday', parentEventId: 'course', slotTemplateId: 'am', title: 'Class', timeframe: 'Morning',
    startAtIso: '2099-01-05T10:00:00Z', endAtIso: '2099-01-05T12:00:00Z',
    capacityTotal: 12, acceptedMembers: 8, pendingMembers: 4
  };

  it('detaches nested pricing, policies, stages and slot previews from the stored record', () => {
    const pricing = PricingBuilder.createDefaultPricingConfig();
    const definition = { ...stage, id: 'team', pricing };
    const record = {
      ...LocalActivityEventDetailsMapper.toRecord(new ActivityEventDetailDTO()),
      id: 'course', userId: 'owner', pricing, nextSlot: occurrence, upcomingSlots: [occurrence],
      currentStage: { id: 'team', name: 'Group', stageNumber: 1, totalStages: 1, status: 'RS' },
      policies: [{ id: 'terms', title: 'Terms', description: '', required: true }], subEventDefinitions: [definition, {...stage, id: 'free'}],
      slotTemplates: [{ id: 'am', startAt: occurrence.startAtIso, subEventDefinitions: [definition, {...stage, id: 'free'}] },
        { id: 'pm', startAt: occurrence.endAtIso }],
      subEvents: [{ ...stage, id: 'team', pricing, optional: true, membersPending: 2, carsPending: 3 },
        { ...stage, id: 'free', optional: false, membersPending: 6, suppliesPending: 1 }]
    } as ActivityEventRecord;
    const page = LocalActivityEventsMapper.toDtoPage({ records: [record], total: 17, nextCursor: 'next' });
    expect(page).toMatchObject({ total: 17, nextCursor: 'next', items: [{ activity: 6, paymentDeadlineHours: 4 }] });
    const row = page.items[0];
    for (const copy of [row.pricing, row.subEventDefinitions![0].pricing, row.subEvents![0].pricing,
      row.slotTemplates![0].subEventDefinitions![0].pricing]) {
      expect(copy).toEqual(pricing);
      expect(copy).not.toBe(pricing);
    }
    expect(row.policies![0]).not.toBe(record.policies![0]);
    expect(row.currentStage).not.toBe(record.currentStage);
    expect(row.nextSlot).not.toBe(occurrence);
    expect(row.upcomingSlots![0]).not.toBe(occurrence);
    const detail = LocalActivityEventDetailsMapper.toDto(record);
    expect(detail.nextSlot).toEqual(occurrence);
    expect(detail.nextSlot).not.toBe(occurrence);
    expect(detail.currentStage).toEqual(record.currentStage);
    const saved = LocalActivityEventDetailsMapper.toRecord(detail);
    expect(saved.nextSlot).toEqual(occurrence);
    expect(saved.upcomingSlots).toEqual([occurrence]);
  });

  it('projects legacy records with absent collections, invalid coordinates and no persisted settings', () => {
    const record = { id: 'legacy', locationCoordinates: { latitude: 30, longitude: NaN } } as ActivityEventRecord;
    expect(LocalActivityEventsMapper.toDto(record)).toMatchObject({
      activity: 0, adminIds: [], policies: [], slotTemplates: [], upcomingSlots: [], subEvents: [],
      acceptedMemberUserIds: [], pendingMemberUserIds: [], invitedMemberUserIds: [], pendingRequestMemberUserIds: [],
      paymentDeadlineEnabled: true
    });
    expect(LocalActivityEventDetailsMapper.toDto(record)).toMatchObject({
      locationCoordinates: null, paymentDeadlineHours: 4, topics: [], mode: 'Casual', eventType: 'main'
    });
  });

  it('normalizes admin identities, topics, invalid capacities and absent mode during import', () => {
    const draft = Object.assign(new ActivityEventDetailDTO(), {
      creatorUserId: ' host ', adminIds: undefined, status: undefined, mode: undefined, rating: NaN,
      topics: ['#chess', 'chess', null, ' sport '], acceptedMembers: 5, capacityTotal: NaN,
      capacityMin: NaN, capacityMax: NaN, paymentDeadlineEnabled: undefined, paymentDeadlineHours: undefined,
      eventType: undefined, locationCoordinates: {latitude: 12, longitude: 30}
    });
    const saved = LocalActivityEventDetailsMapper.toRecord(draft);
    expect(saved).toMatchObject({ mode: 'Casual', userId: 'host', adminIds: ['host'], status: 'A', topics: ['chess', 'sport'],
      capacityMin: 0, capacityMax: 5, capacityTotal: 5, paymentDeadlineEnabled: true, paymentDeadlineHours: 4, eventType: 'main' });
    expect(LocalActivityEventDetailsMapper.toDto(saved).locationCoordinates).toEqual({ latitude: 12, longitude: 30 });
    Object.assign(draft, { status: 'UR', capacityMax: 9, subEvents: [{ optional: true }, { optional: false }] });
    expect(LocalActivityEventDetailsMapper.toRecord(draft)).toMatchObject({ status: 'UR', mode: 'Tournament', capacityTotal: 9 });
  });

  it('round-trips planned Mingle groups independently of the tournament defaults', () => {
    const draft = new ActivityEventDetailDTO().apply({ status: 'A', mode: 'Mingle',
      mingleConfiguration: {groupSize: 4, plannedRounds: 3, roundDurationMinutes: 20,
        breakDurationMinutes: 5, requireGenderBalance: true} });
    const saved = LocalActivityEventDetailsMapper.toRecord(draft);
    expect(saved.status).toBe('A');
    expect(saved.mingleConfiguration).toEqual(draft.mingleConfiguration);
    expect(LocalActivityEventDetailsMapper.toDto(saved).mingleConfiguration).toEqual(draft.mingleConfiguration);
  });
});

describe('Slot resource hydration', () => {
  const mapper = LocalActivityEventsMapper;

  it('hydrates against the slot owner and falls back to the row id for a detached occurrence', () => {
    const slots = [{}, { id: 'empty' }, {id: 'slot', subEventItems: [{}]}] as SubEventsSlotDTO[];
    const ref = { ownerId: 'slot', subEventId: 'subevent-1' };
    expect(mapper.subEventStateLookups(slots, ' viewer ')).toEqual({
      resourceLookups: [{ ...ref, assetOwnerUserId: 'viewer' }], stageRuntimeLookups: [ref]
    });
    expect(mapper.subEventStateLookups(slots, '')).toEqual({ resourceLookups: [], stageRuntimeLookups: [ref] });
    expect(mapper.subEventStateLookups(null!, null!)).toEqual({ resourceLookups: [], stageRuntimeLookups: [] });
    expect(mapper.subEventResourceRecordKey({ownerId: null!, subEventId: null!, assetOwnerUserId: null!})).toBe('');
    expect(mapper.subEventStageRuntimeRecordKey({ownerId: null!, subEventId: null!})).toBe('');
    expect(mapper.subEventResourceMetricKey(null, undefined, null)).toBe('');
    expect(mapper.withSubEventStates(slots, new Map(), new Map([['slot:subevent-1', { ...ref,
      stageStatus: 'F', stageResultRevision: 4, groupsCount: 2 }]]), '')[2].subEventItems[0])
      .toMatchObject({ stageStatus: 'F', stageResultRevision: 4, groupsCount: 2 });
  });

  it('counts unique assigned vehicles and supply quantities and trusts hydrated totals when available', () => {
    const slots = mapper.toSubEventsSlots('class', { id: 'class' } as ActivityEventRecord);
    const settings = {capacityMin: 1, capacityMax: 4, quantity: 1, addedByUserId: 'viewer', routeEnabled: false, routes: []};
    const resource: ActivitySubEventResourceStateDTO = {
      ownerId: 'class', subEventId: 'main-event:class', assetOwnerUserId: 'viewer',
      assetAssignmentIds: { Transport: ['car', ' car ', ''] },
      assetSettingsByType: { Transport: { car: settings, unused: settings }, Supplies: { ball: settings, net: settings } },
      supplyContributionEntriesByAssetId: { ball: [
        { id: 'a', userId: 'viewer', quantity: 3, addedAtIso: '' },
        { id: 'b', userId: 'friend', quantity: 2, addedAtIso: '' }
      ] }
    };
    const resources = new Map([[mapper.subEventResourceRecordKey(resource), resource]]);
    const [local] = mapper.withSubEventStates(slots, resources, new Map(), 'viewer');
    expect(local.subEventItems[0]).toMatchObject({ carsAccepted: 1, carsCapacityMax: 4,
      accommodationAccepted: 0, suppliesAccepted: 5, suppliesCapacityMin: 2, suppliesCapacityMax: 8 });
    const [hydrated] = mapper.withSubEventStates(slots, resources, new Map(), 'viewer',
      new Map([['class:main-event:class:Supplies', {accepted: 7, pending: 2}]]));
    expect(hydrated.subEventItems[0]).toMatchObject({ suppliesAccepted: 7, suppliesPending: 2, suppliesCapacityMax: 8 });
    const [missing] = mapper.withSubEventStates([hydrated], new Map(), new Map(), 'viewer');
    expect(missing.subEventItems[0]).toEqual(hydrated.subEventItems[0]);
  });
});

describe('Slot projection boundaries', () => {
  const query = { userId: 'owner', eventId: 'class' };
  const slots = (event: Partial<ActivityEventRecord>, options = {}) =>
    LocalActivityEventsMapper.toSubEventsSlots('class', event as ActivityEventRecord, { ...query, ...options });

  it('projects generated slots without regenerating the schedule, including legacy slots with no ids', () => {
    const [slot] = slots({ id: 'stored', generated: true, slotTemplateId: 'am', title: 'Tennis', timeframe: 'Morning',
      startAtIso: '2099-01-03T08:00:00Z', endAtIso: '2099-01-03T10:00:00Z' });
    expect(slot).toMatchObject({ id: 'stored', slotSourceId: 'stored', slotTemplateId: 'am', title: 'Tennis',
      timeframe: 'Morning', subEventItems: [{ id: 'main-event:stored', slotDurationMinutes: 120 }] });
    expect(slots({ eventType: 'slot' })[0]).toMatchObject({ id: 'class:slot', slotSourceId: null,
      subEventItems: [{ id: 'main-event:class', name: '', slotDurationMinutes: 0 }] });
    expect(slots({ eventType: 'slot', id: 'invalid' })).toEqual([]);
    expect(slots({ status: 'D' })).toEqual([]);
    expect(slots({ slotsEnabled: true })).toHaveLength(1);
    expect(slots(null!)).toEqual([]);
  });

  it('rejects invalid and out-of-window templates and restores previous slots in descending order', () => {
    const startAtIso = '2020-03-10T12:00:00';
    const parent = { slotsEnabled: true, slotTemplates: [{ id: 'am', startAt: startAtIso }] };
    expect(slots(parent)).toEqual([]);
    expect(slots({ ...parent, startAtIso })).toEqual([]);
    expect(slots({ ...parent, startAtIso, endAtIso: '2019-01-01' })).toEqual([]);
    const course = { ...parent, frequency: 'Daily', startAtIso, endAtIso: '2020-03-12T02:00:00' };
    expect(slots(course, { order: 'past' })).toEqual([]);
    const previous = slots(course, { order: 'past', rangeStart: '2020-03-10', rangeEnd: '2020-03-12' });
    expect(previous.map(slot => new Date(slot.startAt!).getDate())).toEqual([11, 10]);
    expect(previous[0].subEventItems[0].slotDurationMinutes).toBe(840);
    const point = '2099-09-10T10:00:00';
    expect(slots({ slotsEnabled: true, slotTemplates: [{id: null!, startAt: point}], startAtIso: point, endAtIso: point },
      { rangeStart: point, rangeEnd: point })[0].subEventItems[0].slotDurationMinutes).toBe(0);
  });

  it('restores stored stage counters without carrying them over to another stage', () => {
    const pricing = PricingBuilder.createDefaultPricingConfig('subevent');
    const event = { ...LocalActivityEventDetailsMapper.toRecord(new ActivityEventDetailDTO()),
      subEventsEnabled: true, startAtIso: '2099-01-01T10:00:00', endAtIso: '2099-01-01T13:00:00',
      subEventDefinitions: [{ ...stage, id: 'match', durationMinutes: 60}, { ...stage, id: 'lunch', optional: true, pricing}],
      subEvents: [{ ...stage, id: 'match', carsAccepted: 3, groupsPending: 2, suppliesCapacityMax: 7 }] } as ActivityEventRecord;
    const [match, lunch] = slots(event)[0].subEventItems;
    expect(match).toMatchObject({ carsAccepted: 3, groupsPending: 2, suppliesCapacityMax: 7 });
    expect(lunch).toMatchObject({ id: 'lunch', groupsPending: 0, groupsCount: 0, pricing });
    expect(lunch.carsAccepted).toBeUndefined();
    expect(lunch.pricing).not.toBe(pricing);
    expect(lunch.stageStatus).toBeUndefined();
    expect(slots(event, {rangeEnd: '2098-12-31'})).toEqual([]);
    expect(slots(event, {rangeStart: '2099-01-02'})).toEqual([]);
    expect(slots({ ...event, startAtIso: '' })[0].subEventItems).toHaveLength(2);
  });
});
