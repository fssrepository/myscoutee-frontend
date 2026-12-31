import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ActivityRateDTO } from '../../../contracts/common/activity.interface';
import type { UserRateRecord } from '../../../local/source/entity/affinity/rate.entity';
import { BaseUserRatesMapper as mapper } from './rate.mapper';

const time = '2026-03-01T10:00:00.000Z';
const card = { kind: 'game-card', raterUserId: 'v', ratedUserId: 'a', rating: 7 } as const;
const pair = { kind: 'game-card-pair', raterUserId: 'v', firstRatedUserId: 'b', secondRatedUserId: 'a', rating: 8 } as const;
const item: ActivityRateDTO = { id: 'm', userId: 'a', mode: 'individual', direction: 'received',
  scoreGiven: 0, scoreReceived: 6.5, eventName: 'Event', happenedAt: time };
const activity = { kind: 'activity-rate', ownerUserId: 'v', item, rating: 8 } as const;

describe('rating records and sync payloads', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('rejects unknown actions, missing identities, self ratings and malformed pairs', () => {
    expect(mapper.toRecord({ ...card, kind: 'unknown' } as never)).toBeNull();
    for (const change of [{ raterUserId: ' ' }, { ratedUserId: '' }, { ratedUserId: ' v ' }]) {
      expect(mapper.toRecord({ ...card, ...change })).toBeNull();
    }
    for (const change of [{ raterUserId: '' }, { firstRatedUserId: '' }, { secondRatedUserId: '' },
      { firstRatedUserId: 'a' }, { firstRatedUserId: 'v' }, { secondRatedUserId: ' v ' }]) {
      expect(mapper.toRecord({ ...pair, ...change })).toBeNull();
    }
    expect(mapper.toRecord({ ...activity, ownerUserId: ' ' })).toBeNull();
    expect(mapper.toRecord({ ...activity, item: { ...item, userId: '' } })).toBeNull();
    expect(mapper.toRecord({ ...activity, direction: 'bad' as never })).toBeNull();
  });

  it('retains the received score, campaign and the exact distance after a reply', () => {
    const row = mapper.toRecord({ ...activity, direction: 'mutual',
      item: { ...item, campaignId: ' job ', userId: ' a ', distanceMetersExact: 104.8,
        socialContext: 'friends-in-common', bridgeUserId: ' b ', bridgeCount: 2.8 } })!;
    expect(mapper.toSyncPayload(row)).toMatchObject({
      id: 'm', mode: 'single', fromUserId: 'v', toUserId: 'a', ownerUserId: 'v', campaignId: 'job',
      scoreGiven: 8, scoreReceived: 6.5, rate: 8, displayDirection: 'mutual', displayId: 'm',
      bridgeUserId: 'b', bridgeCount: 2, socialContext: 'friends-in-common', distanceMetersExact: 104,
      happenedAtIso: time, createdAtIso: time, updatedAtIso: time, eventName: 'Event'
    });
    expect(mapper.toDto(mapper.toRecord('v', item))).toMatchObject(item);
    expect(mapper.toRecord({ ...activity, item: { ...item, eventName: '', happenedAt: '' } }))
      .toMatchObject({ eventName: 'Rate', rate: 6.5 });
  });

  it('maps received pair cards in viewer order and replies to the other person only', () => {
    const row = mapper.toRecord('b', { ...item, mode: 'pair', secondaryUserId: 'b' });
    expect(row.rate).toBe(6.5);
    expect(mapper.toDto(row)).toMatchObject({ userId: 'a', secondaryUserId: 'b' });
    expect(mapper.toDto({ ...row, ownerUserId: 'a' })).toMatchObject({ userId: 'b', secondaryUserId: 'a' });
    expect(mapper.toDto({ ...row, ownerUserId: 'v' })).toMatchObject({ userId: 'a', secondaryUserId: 'b' });
    for (const change of [{ fromUserId: '' }, { toUserId: '' }, { toUserId: 'a' },
      { displayDirection: 'given' as const }, { ownerUserId: 'a', displayDirection: 'given' as const }]) {
      expect(mapper.toDto({ ...row, ...change })).toBeNull();
    }
    const reply = mapper.toRecord({ ...activity, item: { ...item, mode: 'pair', direction: 'received' } });
    expect(reply).toMatchObject({ id: 'game-card:v:a', mode: 'single', rate: 8, socialContext: undefined });
    const direct = mapper.toRecord({ ...activity, item: { ...item, mode: 'pair',
      direction: 'given', secondaryUserId: ' b ', bridgeUserId: ' w ' } });
    expect(direct).toMatchObject({ fromUserId: 'a', toUserId: 'b', bridgeUserId: 'w' });
  });

  it('preserves social metadata only for the matching mode and bounds required scores', () => {
    const social = { ...card, socialContext: 'friends-in-common' as const };
    expect(mapper.toRecord({ ...social, bridgeUserId: ' b ', bridgeCount: -1, rating: 0, campaignId: 'job' }))
      .toMatchObject({ rate: 1, id: 'game-card:v:a:campaign:job', bridgeUserId: 'b', bridgeCount: 1 });
    expect(mapper.toRecord({ ...social, rating: 12 })).toMatchObject({ rate: 10, bridgeCount: undefined });
    expect(mapper.toRecord({ ...social, mode: 'pair' })).toMatchObject({ socialContext: undefined, mode: 'pair' });
    expect(mapper.toRecord({ ...pair, socialContext: 'separated-friends' })).toMatchObject({
      id: 'game-card-pair:v:a:b', socialContext: 'separated-friends', fromUserId: 'a', toUserId: 'b'
    });
    expect(mapper.normalizeRateScore(NaN)).toBe(0);
    expect(mapper.normalizeRateScore(-2)).toBe(0);
    expect(mapper.normalizeRateScore(8.5)).toBe(8.5);
  });

  it('generates distinct IDs for anonymous rows with either browser random API', () => {
    const empty = { ...item, id: '', happenedAt: '' };
    const generated = mapper.toRecord('v', empty);
    expect(generated.id).toBeTruthy();
    expect(Date.parse(generated.createdAtIso)).toBeGreaterThan(0);
    const random = globalThis.crypto.getRandomValues.bind(globalThis.crypto);
    vi.stubGlobal('crypto', { getRandomValues: random });
    expect(mapper.toRecord('v', empty).id).toMatch(/^rate-\d+-[a-f0-9-]+$/);
  });

  it('does not send aggregates, malformed identities or an unsupported mode', () => {
    const row = mapper.toRecord(card)!;
    for (const change of [{ aggregated: true }, { id: undefined }, { fromUserId: undefined },
      { toUserId: undefined }, { mode: 'unknown' }, { fromUserId: row.toUserId }]) {
      expect(mapper.toSyncPayload({ ...row, ...change } as UserRateRecord)).toBeNull();
    }
  });

  it('uses the best stored timestamp and omits unavailable metadata in legacy rows', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(time));
    const legacy = { id: ' m ', mode: 'pair', fromUserId: ' a ', toUserId: ' b ', rate: 9 } as UserRateRecord;
    const payload = mapper.toSyncPayload(legacy);
    expect(payload).toEqual({ id: 'm', mode: 'pair', fromUserId: 'a', toUserId: 'b', rate: 9, campaignId: null,
      createdAtIso: time, updatedAtIso: time, scoreGiven: 0, scoreReceived: 0 });
    expect(mapper.toSyncPayload({ ...legacy, updatedAtIso: 'old' })?.createdAtIso).toBe('old');
    expect(mapper.toSyncPayload({ ...legacy, happenedAtIso: 'start', updatedAtIso: 'old' })?.createdAtIso).toBe('start');
    expect(mapper.toDto(legacy)).toBeNull();
    const visible = { ...legacy, id: 'm', updatedAtIso: time, displayDirection: 'given' as const, ownerUserId: 'v' };
    for (const mode of ['single', 'pair'] as const) {
      expect(mapper.toDto({ ...visible, mode })).toMatchObject({ id: 'm', happenedAt: time, eventName: 'Rate',
        distanceMetersExact: 0, scoreGiven: 0, scoreReceived: 0 });
    }
  });

  it('keeps only rated or met peers in the matching voter and mode exclusions', () => {
    const single = mapper.toRecord(card)!;
    const paired = mapper.toRecord(pair)!;
    const empty = { ...single, scoreGiven: 0 };
    const rows = [single, paired, { ...single, ownerUserId: undefined }, { ...empty, toUserId: 'ignored' },
      { ...single, displayDirection: undefined }, { ...single, toUserId: 'v' }, { ...single, toUserId: '' },
      { ...empty, displayDirection: 'met' as const, toUserId: 'met' }];
    expect(mapper.pendingRatedGameCardUserIds(rows, ' ')).toEqual([]);
    expect(mapper.pendingRatedGameCardUserIds(rows, ' v ')).toEqual(['a', 'met']);
    expect(mapper.pendingRatedGameCardUserIds(rows, 'v', 'outside-network')).toEqual(['a', 'b']);
    expect([...mapper.pendingRatedGameCardPairKeys([...rows, paired, { ...paired, scoreGiven: 0 },
      { ...paired, ownerUserId: undefined }, { ...paired, ownerUserId: 'w' }], 'v')]).toEqual(['a:b']);
  });
});
