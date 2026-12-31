import type { RatingSnapshot } from '@fssrepository/myscoutee-components';
import { describe, expect, it } from 'vitest';
import { validRatingSnapshot } from '../contracts/affinity/rating-snapshot';
import type { UserRateRecord } from '../local/source/entity/affinity/rate.entity';
import type { ActivityMemberRecord } from '../local/source/entity/common/activity.entity';
import { projectPairRateRecords } from './pair-rate-aggregation';

const day = '2026-01-01';
const vote: UserRateRecord = {
  id: 'v1', ownerUserId: 'v', fromUserId: 'b', toUserId: 'a', mode: 'pair',
  createdAtIso: day, updatedAtIso: day, rate: 6
};
const detail: RatingSnapshot = {
  version: 1, profileType: 'dating-pair', average: 6,
  criteria: { chemistry: 8, interests: 6, values: 5, compatibility: 5 }
};

describe('Pair summaries rebuilt from local ratings', () => {
  it('uses the last vote per author, including tied edits and reversed participants', () => {
    const replacement = { ...vote, id: 'v2', scoreGiven: 8, rate: 1, fromUserId: 'a', toUserId: 'b' };
    const recent = { ...vote, id: 'a', ownerUserId: 'w', updatedAtIso: '2026-01-03',
      happenedAtIso: '2026-01-02', distanceMetersExact: 75, scoreReceived: 4 };
    const newest = { ...recent, id: 'b', scoreReceived: 10, updatedAtIso: '2026-01-04' };
    for (const rows of [[vote, replacement, recent, newest], [newest, recent, replacement, vote]]) {
      expect(projectPairRateRecords(rows, [])).toMatchObject([{
        id: 'pair-average:a:b', voteCount: 2, rate: 9, scoreReceived: 9,
        happenedAtIso: '2026-01-02', updatedAtIso: '2026-01-04', distanceMetersExact: 75
      }]);
    }
  });

  it('ignores previously aggregated rows, campaigns, invalid participants and out-of-range scores', () => {
    const excluded = [{ aggregated: true }, { campaignId: 'c' }, { ownerUserId: '' },
      { fromUserId: '' }, { toUserId: '' }, { toUserId: 'b' }, { rate: 0 }, { rate: 11 }];
    for (const fields of excluded) expect(projectPairRateRecords([{ ...vote, ...fields }], [])).toEqual([]);
  });

  it('keeps individual responses directional and separate from campaign votes', () => {
    const single = { ...vote, mode: 'single' as const, ownerUserId: 'b', scoreGiven: 4 };
    const other = { ...single, fromUserId: 'c' };
    const campaign = { ...single, campaignId: 'c', scoreReceived: 5 };
    const answers = [vote, single, other, campaign, { ...single, ownerUserId: undefined }];
    expect(projectPairRateRecords(answers, [])[0].ratedUserIds).toEqual(['b']);
    expect(projectPairRateRecords([...answers, { ...single, scoreGiven: undefined, scoreReceived: 7 }], [])[0]
      .ratedUserIds).toEqual(['a', 'b']);
    expect(projectPairRateRecords([vote, { ...single, ownerUserId: 'a', scoreGiven: 0, scoreReceived: 3 }], [])[0]
      .ratedUserIds).toEqual(['b']);
  });

  it('counts shared contacts once across accepted meetings and explicit bridges', () => {
    const member = (userId: string, ownerId: string, status: ActivityMemberRecord['status'] = 'accepted',
      ownerType: ActivityMemberRecord['ownerType'] = 'event'): ActivityMemberRecord => ({
      userId, ownerId, ownerType, status, id: ownerId + userId, ownerKey: ownerType + ':' + ownerId,
      name: userId, initials: userId, gender: 'man', city: '', statusText: '', role: 'Member',
      pendingSource: null, requestKind: null, invitedByActiveUser: false, metAtIso: day, actionAtIso: day,
      metWhere: '', avatarUrl: '', createdMs: 1, updatedMs: 1, createdAtIso: day, updatedAtIso: day
    });
    const first = [member('v', 'one'), member('a', 'one'), member('v', 'two'), member('b', 'two', 'pending'),
      member('b', 'two', 'accepted', 'group'), member('v', ''), member('b', 'two', 'accepted', 'asset')];
    expect(projectPairRateRecords([vote], first)[0].bridgeCount).toBe(0);
    const participant = { ...vote, ownerUserId: 'a', socialContext: 'separated-friends' as const, bridgeUserId: 'v' };
    const both = [...first, member('b', 'two')];
    const social: Record<string, true> = {};
    expect(projectPairRateRecords([vote, { ...vote, id: 'outside', ownerUserId: 'other' }], both, social)[0])
      .toMatchObject({ bridgeCount: 1, voteCount: 2 });
    expect(social).toEqual({ [vote.id]: true });
    expect(projectPairRateRecords([vote], both)[0]).toMatchObject({
      socialContext: 'separated-friends', bridgeUserId: 'v', bridgeCount: 1
    });
    for (const bridgeUserId of ['a', 'b', undefined, 'v']) {
      const row = projectPairRateRecords([vote, participant, { ...participant, ownerUserId: 'b', bridgeUserId }], both)[0];
      expect(row.bridgeCount).toBe(1);
    }
    expect(projectPairRateRecords([vote, { ...participant, bridgeUserId: 'c' }], both)[0])
      .toMatchObject({ bridgeUserId: 'c', bridgeCount: 2 });
  });

  it('averages only valid pair details while all eligible scalar votes contribute', () => {
    const second = { ...detail, criteria: { chemistry: 6, interests: 8, values: 7, compatibility: 7 }, average: 7 };
    const rows = [
      { ...vote, ratingSnapshots: { v: detail }, ratingSnapshot: second },
      { ...vote, ownerUserId: 'w', ratingSnapshot: second, rate: 7 },
      { ...vote, ownerUserId: 'x', ratingSnapshot: detail, rate: 8 },
      { ...vote, ownerUserId: 'y', ratingSnapshot: { ...detail, profileType: 'dating' }, rate: 9 }
    ];
    expect(projectPairRateRecords(rows, [])[0]).toMatchObject({
      rate: 7.5, detailedVoteCount: 2, voteCount: 4, happenedAtIso: day,
      ratingSnapshot: { average: 6.5, criteria: { chemistry: 7, interests: 7, values: 6, compatibility: 6 } }
    });
    expect(validRatingSnapshot(undefined, 6)).toBe(true);
    for (const changes of [{ profileType: '' }, { profileType: 'unknown' }, { average: 7 }, { criteria: { ...detail.criteria, extra: 1 } },
      ...[0, 11, 5.5].map(chemistry => ({ criteria: { ...detail.criteria, chemistry } }))]) {
      expect(validRatingSnapshot({ ...detail, ...changes }, 6)).toBe(false);
    }
  });
});
