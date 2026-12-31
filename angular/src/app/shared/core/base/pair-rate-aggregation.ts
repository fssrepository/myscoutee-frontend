import { ratingAverage } from '@fssrepository/myscoutee-components';
import { AppUtils } from '@fssrepository/myscoutee-base/app/shared/core/base/app-utils';
import { validRatingSnapshot } from '../contracts/affinity/rating-snapshot';
import type { UserRateRecord } from '../local/source/entity/affinity/rate.entity';
import type { ActivityMemberRecord } from '../local/source/entity/common/activity.entity';

/** Rebuilt with the local ratings table, including pending votes, never from earlier averages. */
export function projectPairRateRecords(
  records: readonly UserRateRecord[],
  members: readonly ActivityMemberRecord[],
  socialPairVoteIds: Record<string, true> = {}
): UserRateRecord[] {
  const keyOf = (record: UserRateRecord) => [record.fromUserId, record.toUserId].sort(AppUtils.compareCodeUnits).join('\n');
  const groups = new Map<string, Map<string, UserRateRecord>>();
  const score = (r: UserRateRecord) => r.scoreGiven || r.scoreReceived || r.rate;
  for (const record of records) {
    if (record.aggregated || record.mode !== 'pair' || record.campaignId || !record.ownerUserId || !record.fromUserId || !record.toUserId
      || record.fromUserId === record.toUserId || !(score(record) >= 1 && score(record) <= 10)) continue;
    const key = keyOf(record);
    const votes = groups.get(key) ?? new Map<string, UserRateRecord>();
    const prior = votes.get(record.ownerUserId);
    if (!prior || record.updatedAtIso > prior.updatedAtIso
      || (record.updatedAtIso === prior.updatedAtIso && record.id > prior.id)) votes.set(record.ownerUserId, record);
    groups.set(key, votes);
  }
  if (!groups.size) return [];
  const summaries: UserRateRecord[] = [];
  const rated = new Map<string, Set<string>>();
  for (const record of records) {
    if (record.mode !== 'single' || record.campaignId || !record.ownerUserId) continue;
    const key = keyOf(record);
    if (!groups.has(key)) continue;
    const users = rated.get(key) ?? new Set<string>();
    const other = record.ownerUserId === record.fromUserId ? record.toUserId : record.fromUserId;
    if ((record.scoreGiven ?? 0) > 0) users.add(record.ownerUserId);
    if ((record.scoreReceived ?? 0) > 0) users.add(other);
    rated.set(key, users);
  }
  const meetings = new Map<string, Set<string>>();
  for (const member of members) {
    if (member.status !== 'accepted' || !member.ownerId || !['event', 'subEvent', 'group'].includes(member.ownerType)) continue;
    const keys = meetings.get(member.userId) ?? new Set<string>();
    keys.add(`${member.ownerType}:${member.ownerId}`);
    meetings.set(member.userId, keys);
  }
  const met = (a: string, b: string) => {
    const keys = meetings.get(a);
    if (keys) for (const key of keys) if (meetings.get(b)?.has(key)) return true;
    return false;
  };
  for (const [key, votes] of groups) {
    // Every group has a vote. Pick its latest metadata while summing the scores.
    let [latest] = votes.values();
    const [a, b] = [latest.fromUserId, latest.toUserId].sort(AppUtils.compareCodeUnits);
    const connections = new Set<string>();
    const criteria: Record<string, number> = {};
    let detailed = 0;
    let total = 0;
    let social = false;
    for (const [voter, vote] of votes) {
      if (vote.updatedAtIso > latest.updatedAtIso
        || (vote.updatedAtIso === latest.updatedAtIso && vote.id >= latest.id)) latest = vote;
      total += score(vote);
      const participant = voter === a || voter === b;
      if (vote.socialContext === 'separated-friends' || (!participant && met(voter, a) && met(voter, b))) {
        socialPairVoteIds[vote.id] = true;
        social = true;
        const bridge = participant ? vote.bridgeUserId : voter;
        if (bridge && bridge !== a && bridge !== b) connections.add(bridge);
      }
      const snapshot = vote.ratingSnapshots?.[voter] ?? vote.ratingSnapshot;
      if (snapshot?.profileType === 'dating-pair' && validRatingSnapshot(snapshot, score(vote))) {
        for (const [id, value] of Object.entries(snapshot.criteria)) criteria[id] = (criteria[id] ?? 0) + value;
        detailed++;
      }
    }
    for (const id of Object.keys(criteria)) criteria[id] /= detailed;
    const bridgeUserId = [...connections].sort(AppUtils.compareCodeUnits)[0];
    const average = total / votes.size;
    summaries.push({
      id: `pair-average:${a}:${b}`, fromUserId: a, toUserId: b, mode: 'pair', aggregated: true,
      ratedUserIds: [...(rated.get(key) ?? [])].sort(AppUtils.compareCodeUnits),
      voteCount: votes.size, detailedVoteCount: detailed,
      socialContext: social ? 'separated-friends' : undefined, bridgeUserId, bridgeCount: connections.size,
      rate: average, scoreGiven: 0, scoreReceived: average,
      ratingSnapshot: detailed ? { version: 1, profileType: 'dating-pair', criteria, average: ratingAverage(Object.values(criteria)) } : undefined,
      createdAtIso: latest.createdAtIso, updatedAtIso: latest.updatedAtIso,
      happenedAtIso: latest.happenedAtIso || latest.createdAtIso, distanceMetersExact: latest.distanceMetersExact
    });
  }
  return summaries;
}
