import {
  SeedEventsBuilder,
  URBAN_PHOTO_SPRINT_PROMO_CODES
} from './events-seed.builder';
import { SeedPricingBuilder } from '../payments/pricing-seed.builder';
import { APP_STATIC_DATA } from '../../../../common/app-static-data';
import { DEMO_MEMBERS_BY_ID } from '../accounts/demo-members';
import type { ActivityEventSeedItem, ActivityInvitationSeedItem } from '../../entity';
import type { ActivityEventRecord } from '../../../../contracts/common/activity.interface';
import { demoEventPlaceholder } from '../media/demo-image-pool';

describe('SeedEventsBuilder invitation pricing', () => {
  it('carries Urban Photo Sprint VIP promo pricing into the bootstrap record collection', () => {
    const invitationsByUser = SeedEventsBuilder.buildSeedInvitationItemsByUser();
    const invitation = invitationsByUser['u3']
      ?.find(item => item.id === 'i5');
    const expectedPresentation = demoEventPlaceholder('demo-event-invitations:u3:i5');
    const collection = SeedEventsBuilder.buildRecordCollection({
      invitationsByUser,
      eventsByUser: SeedEventsBuilder.buildSeedEventItemsByUser(),
      hostingByUser: SeedEventsBuilder.buildSeedHostingItemsByUser(),
      statusById: SeedEventsBuilder.buildSeedStatusById()
    });
    const persistedRecord = collection.ids
      .map(id => collection.byId[id])
      .find(record => (
        record?.id === 'i5'
      ));
    const pricing = persistedRecord?.pricing;
    const promoCodes = pricing?.audience.promoCodes.map(item => item.code) ?? [];

    expect(invitation).toBeDefined();
    expect(persistedRecord).toBeDefined();
    expect(invitation?.description).toBe(expectedPresentation.title);
    expect(persistedRecord?.title).toBe(expectedPresentation.title);
    expect(persistedRecord?.subtitle).toBe(expectedPresentation.subtitle);
    expect(persistedRecord?.location).toBe(expectedPresentation.location);
    expect(persistedRecord?.imageUrl).toBe(expectedPresentation.imageUrl);
    expect(persistedRecord?.invitedMemberUserIds).toContain('u3');
    expect(pricing?.enabled).toBe(true);
    expect(pricing?.audience.enabled).toBe(true);
    expect(promoCodes).toEqual([...URBAN_PHOTO_SPRINT_PROMO_CODES]);
    expect(promoCodes.length).toBeGreaterThan(1);
    expect(promoCodes.filter(code => code.startsWith('VIP')).length).toBeGreaterThan(1);
    expect(promoCodes).toEqual(promoCodes.map(code => code.trim().toUpperCase()));
    expect(new Set(promoCodes).size).toBe(promoCodes.length);
  });

  it('synchronizes frontend-local event display data without changing fixture identities', () => {
    const eventsByUser = SeedEventsBuilder.buildSeedEventItemsByUser();
    const alpine = eventsByUser['u1']?.find(item => item.id === 'e1');
    const expectedPresentation = demoEventPlaceholder('demo-event-events:u1:e1');

    expect(alpine?.id).toBe('e1');
    expect(alpine?.title).toBe(expectedPresentation.title);
    expect(alpine?.shortDescription).toBe(expectedPresentation.subtitle);
    expect(alpine?.location).toBe(expectedPresentation.location);
    expect(alpine?.imageUrl).toBe(expectedPresentation.imageUrl);
    expect(alpine?.topics).toEqual([...expectedPresentation.topics]);
  });

  it('includes an identifiable Mingle event for the local Nagy Eszter seed', () => {
    const eventsByUser = SeedEventsBuilder.buildSeedEventItemsByUser();
    const mingle = eventsByUser['u3']?.find(item => item.id === 'mingle-demo-nagy-eszter');
    const collection = SeedEventsBuilder.buildRecordCollection({
      invitationsByUser: SeedEventsBuilder.buildSeedInvitationItemsByUser(),
      eventsByUser,
      hostingByUser: SeedEventsBuilder.buildSeedHostingItemsByUser(),
      statusById: SeedEventsBuilder.buildSeedStatusById()
    });
    const persisted = collection.ids
      .map(id => collection.byId[id])
      .find(record => record?.id === 'mingle-demo-nagy-eszter' && record.userId === 'u3');

    expect(mingle?.title).toBe('Mingle Demo · Table Rotation Social');
    expect(mingle?.acceptedMemberUserIds).toHaveLength(9);
    expect(persisted?.mode).toBe('Mingle');
    expect(persisted?.acceptedMembers).toBe(9);
    expect(persisted?.mingleConfiguration).toEqual({
      groupSize: 4,
      plannedRounds: 4,
      roundDurationMinutes: 20,
      breakDurationMinutes: 5,
      requireGenderBalance: true
    });
    expect(persisted?.subEventDefinitions).toEqual([]);
  });
});

describe('Seed event projections', () => {
  const start = '2026-02-18T10:00:00';
  const event = (id: string, extra: Partial<ActivityEventSeedItem> = {}): ActivityEventSeedItem => ({
    id, title: 'Workshop', avatar: 'W', activity: 3, shortDescription: 'Skills', timeframe: '', ...extra
  });
  const invite = (id: string, inviter: string, avatar = ''): ActivityInvitationSeedItem => ({
    id, inviter, avatar, description: 'Invitation', when: '', unread: 2
  });
  const build = (options: Partial<Parameters<typeof SeedEventsBuilder.buildRecordCollection>[0]>) => {
    const table = SeedEventsBuilder.buildRecordCollection({
      invitationsByUser: {}, eventsByUser: {}, hostingByUser: {}, ...options
    });
    expect(new Set(table.ids).size).toBe(table.ids.length);
    return table.ids.map(key => table.byId[key]);
  };
  const rowsFor = (item: ActivityEventSeedItem) => build({ eventsByUser: { u1: [item] } });

  it('resolves hosts from full names, first names and initials before deterministic fallback', () => {
    const invitationsByUser = { u1: [
      invite('full', 'Maya Stone'), invite('first', 'Maya'), invite('initial', 'Unknown', 'LP'),
      invite('none', ''), invite('self', 'Farkas Anna'), invite('missing', 'Unknown', 'FA')
    ] };
    const rows = build({ invitationsByUser });
    expect(rows.slice(0, 3).map(item => item.creatorUserId)).toEqual(['u4', 'u4', 'u5']);
    expect(rows[3].creatorUserId).not.toBe('u1');
    expect(rows[4].creatorUserId).toBe('u1');
    expect(rows[5].creatorUserId).not.toBe('u1');
    expect(build({ invitationsByUser })).toEqual(rows);
    for (const row of rows) {
      expect(row.capacityTotal).toBeGreaterThanOrEqual(row.acceptedMembers);
      expect(row.topics?.length).toBeGreaterThan(0);
      expect(row.acceptedMemberUserIds).not.toContain(row.pendingMemberUserIds?.[0]);
    }
  });

  it('combines invitation, participant and hosting copies and keeps the generated non-admin copy', () => {
    const hosted = event('shared', { title: 'Host', status: 'A', acceptedMemberUserIds: ['u3', 'u3', 'u5'],
      pendingMemberUserIds: ['u4', 'u6'], adminIds: ['u8'] });
    const joined = event('shared', { title: 'Attendee', creatorUserId: 'u2', generated: true,
      acceptedMemberUserIds: ['u5'], pendingMemberUserIds: ['u1', 'u7'], ticketing: true });
    const rows = build({
      invitationsByUser: { u4: [invite('shared', 'Unknown')] },
      eventsByUser: { u1: [joined, joined] }, hostingByUser: { u2: [hosted] }
    });
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ title: 'Host', userId: 'u2', creatorUserId: 'u2', ticketing: true });
    expect(rows[0].adminIds).toContain('u8');
    expect(rows[0].invitedMemberUserIds).toContain('u4');
    expect(rows[0].pendingRequestMemberUserIds).not.toContain('u4');
    expect(rows[0].pendingRequestMemberUserIds).toContain('u6');
    expect(rows[1]).toMatchObject({ title: 'Attendee', userId: 'u1', generated: true });
  });

  it('prefers an admin over an earlier guest, then the earliest equivalent copy', () => {
    const entry = (title: string, day: number) => event('copies', {
      title, creatorUserId: 'u3', startAt: '2026-03-0' + day + 'T09:00:00', isAdmin: title !== 'Guest'
    });
    const [main] = build({ eventsByUser: {
      u1: [entry('Guest', 1)], u2: [entry('Second', 3)], u3: [entry('First', 2)], u4: [entry('Guest', 1)]
    } });
    expect(main.title).toBe('First');
    expect(main.adminIds).toEqual(expect.arrayContaining(['u2', 'u3']));
    const [copy] = build({ hostingByUser: { u3: [event('host')] }, statusById: { host: 'DR' } });
    expect(copy).toMatchObject({ creatorUserId: 'u3', status: 'DR' });
    expect(copy.location).toContain('host venue');
  });

  it('preserves explicit metadata, normalizes duplicates and fills missing profile details', () => {
    const [row] = rowsFor(event('custom', { creatorUserId: 'absent', adminIds: [' u1 '],
      acceptedMemberUserIds: ['u3', ' u3 ', 'missing'], pendingMemberUserIds: ['u3', 'u2'],
      topics: [' Tango ', 'Tango', '', null!], affinity: 7, rating: 8, boost: 2, ticketing: false,
      approvalRequired: true, locationCoordinates: { latitude: 47, longitude: 19 }, autoInviter: true
    }));
    expect(row).toMatchObject({ topics: ['Tango'], affinity: 7, rating: 8, boost: 2, ticketing: false,
      approvalRequired: true, locationCoordinates: { latitude: 47, longitude: 19 } });
    expect(row.acceptedMemberUserIds?.filter(id => id === 'u3')).toHaveLength(1);
    expect(row.pendingMemberUserIds).toEqual(['u2']);
    expect(rowsFor(event(''))).toEqual([]);
  });

  it('keeps elapsed time and recurrence captions independent of the number of slot templates', () => {
    const values = ['Every 2nd', 'bi-weekly', 'biweekly', 'monthly', 'yearly', 'annual', 'daily', 'every'];
    const events = values.map(timeframe => event(timeframe, {
      timeframe, startAt: start, endAt: '2026-02-20T20:00:00', slotsEnabled: true,
      slotTemplates: [{ id: 'template', startAt: start }], subEventsEnabled: false
    }));
    const rows = build({ eventsByUser: { u1: events } }).filter(item => !item.parentEventId);
    expect(rows.map(item => item.frequency)).toEqual([
      'Bi-weekly', 'Bi-weekly', 'Bi-weekly', 'Monthly', 'Yearly', 'Yearly', 'Daily', 'Weekly'
    ]);
    expect(rows.map(item => item.timeframe.split(' · ')[0])).toEqual([
      expect.stringMatching(/^Every 2nd/), expect.stringMatching(/^Every 2nd/), expect.stringMatching(/^Every 2nd/),
      'Monthly', 'Yearly', 'Yearly', 'Daily', expect.stringMatching(/^Every /)
    ]);
    const [overnight] = rowsFor(event('long', { startAt: start, endAt: '2026-02-20T16:00:00' }));
    expect(overnight.timeframe).toContain(' - ');
    expect(overnight.timeframe).not.toContain(' · ');
  });

  it('replaces a day, skips closed templates and rejects occurrences outside the parent period', () => {
    const date = '2026-02-19T00:00:00';
    const rows = rowsFor(event('slots', {
      startAt: start, endAt: '2026-02-20T16:00:00', slotsEnabled: true, frequency: 'Daily',
      subEventsEnabled: true, subEventDefinitions: [
        { id: 'setup', name: 'Setup', timing: 'During', offsetMinutes: 0, optional: false, durationMinutes: 25,
          description: '', capacityMin: 1, capacityMax: 3 }
      ],
      slotTemplates: [
        { id: 'normal', startAt: start }, { id: 'closed', startAt: start, closed: true },
        { id: 'skip', overrideDate: '2026-02-20T00:00:00', startAt: '2026-02-20T11:00:00', closed: true },
        { id: 'extra', overrideDate: date, startAt: '2026-02-19T12:30:00',
          subEventDefinitions: [{ name: 'Replacement', id: 'replacement', durationMinutes: 10, timing: 'During',
            offsetMinutes: 0, optional: false, description: '', capacityMin: 1, capacityMax: 3 }] },
        { id: 'late', overrideDate: date, startAt: '2026-02-20T15:52:00' },
        { id: 'early', overrideDate: date, startAt: '2026-02-17T14:00:00' },
        { id: 'bad', startAt: 'invalid' }
      ]
    }));
    expect(rows.slice(1).map(row => row.slotTemplateId)).toEqual(['normal', 'extra']);
    expect(rows[1].subEventDefinitions?.[0].name).toBe('Setup');
    expect(rows[2].subEventDefinitions?.[0].name).toBe('Replacement');
    expect(Date.parse(rows[2].endAtIso) - Date.parse(rows[2].startAtIso)).toBe(600000);
  });

  it('uses the parent stage defaults when a legacy optional definition lacks capacities and labels', () => {
    const stages = SeedEventsBuilder['buildSeededSubEventsFromDefinitions']([
      { optional: true, durationMinutes: 10 },
      { id: 'pairs', tournamentGroupCapacityMax: 4, tournamentGroupCapacityMin: 2, durationMinutes: 10 }
    ] as unknown as NonNullable<ActivityEventSeedItem['subEventDefinitions']>, {
      id: 'legacy', startAtIso: '', endAtIso: '', acceptedMembers: 2, pendingMembers: 1, capacityMax: null, creatorUserId: undefined!
    });
    expect(stages[0]).toMatchObject({ id: 'legacy-subevent-1', name: 'Sub Event 1', capacityMin: 0, capacityMax: 0 });
    expect(stages[1]).toMatchObject({ id: 'pairs', capacityMax: 4, groupsCount: 1 });
  });

  it('skips missing parents, merges repeated slots and preserves invalid overrides for later editing', () => {
    const [main, slot] = rowsFor(event('course', {
      startAt: start, endAt: '2026-02-18T20:00:00', subEventsEnabled: false, slotsEnabled: true,
      slotTemplates: [{ id: 'a', startAt: start }, { id: 'a', startAt: start, overrideDate: 'invalid' }]
    }));
    expect(main.slotTemplates?.[1].overrideDate).toBe('invalid');
    expect(SeedEventsBuilder['buildSeedGeneratedSlotRecordsForParent'](main)).toHaveLength(2);
    expect(slot.slotTemplateId).toBe('a');
    expect(SeedEventsBuilder['buildSeedGeneratedSlotRecordsForParent']({ ...main, endAtIso: 'bad' })).toEqual([]);
    expect(SeedEventsBuilder['buildSeedGeneratedSlotRecordsForParent']({ ...main, startAtIso: 'bad' })).toEqual([]);
  });

  it('uses legacy frequency hints only when the structured value is absent', () => {
    const label = (options: { startAtIso: string; endAtIso: string; hint?: string }) =>
      SeedEventsBuilder['buildSeededTimeframeLabel'](options);
    expect(label({ startAtIso: '', endAtIso: start })).toBe('Date unavailable');
    expect(label({ startAtIso: start, endAtIso: '', hint: '  Old date  ' })).toBe('Old date');
    expect(label({ startAtIso: start, endAtIso: start, hint: 'Daily' })).toContain('Daily');
    expect(label({ startAtIso: start, endAtIso: start })).toContain(' · ');
    const badStart = SeedEventsBuilder['resolveEndAtIso']({ type: 'events', title: 'Meeting', id: 'x', userId: 'u1' }, 'bad');
    expect(Number.isFinite(Date.parse(badStart))).toBe(true);
  });

  it('accepts a legacy event with only pending members and missing profiles or pricing dates', () => {
    const pricing = SeedPricingBuilder.createSamplePricingConfig();
    pricing.slotOverrides = [{ id: 'fee', slotId: 's', label: 'Price', price: 4,
      currency: 'USD', startAt: null, endAt: 'invalid' }];
    const [row] = build({ hostingByUser: { u1: [event('host-only', {
      pendingMemberUserIds: ['u3'], distanceKm: -4, pricing
    })] } });
    expect(row.status).toBe('A');
    expect(row.distanceKm).toBe(0);
    expect(row.pricing?.slotOverrides[0]).toMatchObject({ startAt: null, endAt: 'invalid' });
    const [legacy] = rowsFor(event('former', { timeframe: undefined!, acceptedMemberUserIds: ['missing'], title: '' }));
    expect(legacy.location).toContain('Event ·');
    expect(legacy.affinity).toBeGreaterThan(0);
    const [missingOwner] = build({ eventsByUser: { '': [event('x')] } });
    expect(missingOwner.creatorUserId).toBeTruthy();
    expect(SeedEventsBuilder.buildSeedInvitations('absent')).toEqual([]);
  });

  it('keeps event data usable when a demo location and interest catalogue are missing', () => {
    const member = DEMO_MEMBERS_BY_ID.get('u1')!;
    const original = APP_STATIC_DATA.interestOptionGroups;
    const spy = vi.spyOn(DEMO_MEMBERS_BY_ID, 'get').mockImplementation(id =>
      id === 'u1' ? { ...member, city: '', locationCoordinates: undefined, affinity: undefined } : undefined);
    const rebase = vi.spyOn(SeedEventsBuilder, 'rebaseSeedDateTime').mockReturnValue(undefined);
    try {
      APP_STATIC_DATA.interestOptionGroups = [];
      const [row] = rowsFor(event('no-catalogue'));
      expect(row.location).toBe('Workshop · Austin');
      expect(row.locationCoordinates?.latitude).toEqual(expect.any(Number));
      expect(row.topics).toEqual([]);
      expect(row.startAtIso).toMatch(/^2026-03/);
      expect(row.affinity).toBeGreaterThan(0);
    } finally {
      APP_STATIC_DATA.interestOptionGroups = original;
      rebase.mockRestore();
      spy.mockRestore();
    }
  });

  it('isolates nested fields and handles partial legacy copies', () => {
    const partial = { id: 'legacy', policies: [{ title: 'Notice' }], topics: ['first'],
      nextSlot: { id: 'slot' }, upcomingSlots: [{ id: 'next' }], currentStage: { id: 'stage' },
      subEventDefinitions: [{ id: 'round' }], subEventsEnabled: false } as unknown as ActivityEventRecord;
    expect(SeedEventsBuilder.cloneRecord({} as ActivityEventRecord)).toMatchObject({
      topics: [], policies: [], upcomingSlots: [], subEventDefinitions: []
    });
    const clone = SeedEventsBuilder.cloneRecord(partial);
    expect(clone).toMatchObject({ subEventsEnabled: false, acceptedMemberUserIds: [], pendingMemberUserIds: [] });
    expect(clone.policies?.[0]).not.toBe(partial.policies?.[0]);
    expect(clone.currentStage).not.toBe(partial.currentStage);
    expect(clone.nextSlot).not.toBe(partial.nextSlot);
    expect(clone.upcomingSlots?.[0]).not.toBe(partial.upcomingSlots?.[0]);
    expect(clone.subEventDefinitions?.[0]).not.toBe(partial.subEventDefinitions?.[0]);
  });
});
