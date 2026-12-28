import { describe, expect, it } from 'vitest';
import type { ActivityRateDTO } from '../contracts/common/activity.interface';
import type { UserRateRecord } from '../local/source/entity/affinity/rate.entity';
import { aggregateCampaignRatings, projectCampaignRateRecords } from './campaign-rate-aggregation';

const entry: ActivityRateDTO = { id: 'one', userId: 'b', campaignId: 'one', happenedAt: '2026-02-01',
  eventName: 'First', mode: 'individual', direction: 'given', scoreGiven: 5, scoreReceived: 0 };
const record: UserRateRecord = { id: 'first', ownerUserId: 'a', fromUserId: 'a', toUserId: 'b',
  mode: 'single', rate: 5, createdAtIso: entry.happenedAt, updatedAtIso: entry.happenedAt, campaignId: 'one' };

describe('Campaign ratings', () => {
  it('indexes one canonical summary under both participants and counts each campaign once', () => {
    const rows: UserRateRecord[] = [
      record,
      { ...record, scoreGiven: 9, updatedAtIso: '2026-02-02' },
      { ...record, ownerUserId: 'b', fromUserId: 'b', toUserId: 'a', scoreGiven: 6, scoreReceived: 4 },
      { ...record, campaignId: 'two', scoreGiven: 7, scoreReceived: 8, met: true },
      { ...record, ownerUserId: 'b', campaignId: 'two', scoreGiven: 0, scoreReceived: 0 },
      { ...record, fromUserId: 'b', toUserId: 'a', campaignId: null, scoreGiven: 2, scoreReceived: 1 }
    ];
    const result = projectCampaignRateRecords(rows);
    expect(result['a']).toMatchObject([{ id: 'campaign-average:a:b', displayDirection: undefined, met: true,
      scoreGiven: 6, scoreReceived: 5, campaignId: null, happenedAtIso: '2026-02-02' }]);
    expect(result['b']).toEqual(result['a']);
  });

  it('skips self votes, missing participants, unrelated pairs and ordinary-only rows', () => {
    expect(projectCampaignRateRecords([{ ...record, campaignId: null }, { ...record, fromUserId: '' },
      { ...record, ownerUserId: undefined }, { ...record, toUserId: 'a' }, { ...record, mode: 'pair' }])).toEqual({});
    const second = { ...record, toUserId: 'c', scoreGiven: 0, scoreReceived: 7, happenedAtIso: '2026-01-30' };
    const result = projectCampaignRateRecords([record, second]);
    expect(result['a']).toMatchObject([{ toUserId: 'b', scoreGiven: 5, scoreReceived: 0 }, { toUserId: 'c',
      scoreGiven: 0, scoreReceived: 7, happenedAtIso: '2026-01-30' }]);
    expect(result['c']).toEqual([result['a'][1]]);
  });

  it('keeps the newest score per direction and campaign without merging suggestions or unrelated people', () => {
    const recent = { ...entry, id: 'new', scoreGiven: 7, happenedAt: '2026-02-03' };
    const other = { ...entry, id: 'two', campaignId: 'two', scoreGiven: 8, scoreReceived: 6 };
    const suggestion = { ...entry, id: 'pair', mode: 'pair' as const, campaignId: null };
    const plain = { ...entry, id: 'regular', userId: 'c', campaignId: null };
    const input = [entry, recent, other, suggestion, plain];
    expect(aggregateCampaignRatings(input, 'a')).toEqual([
      suggestion, plain, expect.objectContaining({ id: 'game-card:a:b', direction: 'mutual',
        scoreGiven: 7.5, scoreReceived: 6, happenedAt: recent.happenedAt, campaignId: null })
    ]);
    const snapshot = { version: 1 as const, profileType: 'campaign', criteria: { relevance: 7 }, average: 7 };
    expect(aggregateCampaignRatings([{ ...recent, ratingSnapshot: snapshot }, other], 'a', 'one')).toMatchObject([{
      id: 'game-card:a:b:campaign:one', campaignId: 'one', ratingSnapshot: snapshot, direction: 'given'
    }]);
    expect(aggregateCampaignRatings([{ ...entry, campaignId: null, scoreGiven: 3 }, entry], 'a')[0].scoreGiven).toBe(4);
  });

  it('preserves meeting evidence and handles a missing score in either direction', () => {
    const received = { ...entry, scoreGiven: 0, scoreReceived: 8 };
    expect(aggregateCampaignRatings([received], 'a')[0].direction).toBe('received');
    expect(aggregateCampaignRatings([{ ...received, met: true }], 'a')[0].direction).toBe('met');
    expect(aggregateCampaignRatings([{ ...received, direction: 'met', met: true, scoreReceived: 0 }], 'a')[0])
      .toMatchObject({ direction: 'met', met: true, scoreGiven: 0, scoreReceived: 0 });
  });
});
