import type { WorkspaceMemorySchema } from '../../../common/workspace-memory.schema';
import { USERS_TABLE_NAME, personalBlockBetween } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/accounts/user.entity';
import { eventIndex } from '../../repositories/events/event-record-index';
import { EVENTS_TABLE_NAME } from '../../entity/events/event.entity';
import type { ActivityEventRecord } from '../../../../contracts/common/activity.interface';
import { UserProfileState } from '../../../../common/user-profile-state';

function currentEventEnd(record: ActivityEventRecord, now: number): number | null {
  if (record.status !== 'A' || record.generated || record.parentEventId
    || record.eventType === 'tournament-room' || record.visibility === 'Invitation only') return null;
  const end = Date.parse(record.endAtIso || record.startAtIso);
  return end > now ? end : null;
}

function visibleToFollower(record: ActivityEventRecord, viewer: string): boolean {
  return record.creatorUserId !== viewer
    && (record.visibility !== 'Friends only' || UserProfileState.isFriendOfActiveUser(record.creatorUserId, viewer));
}

export function isCurrentFollowedEvent(record: ActivityEventRecord, viewer: string, now: number): boolean {
  return currentEventEnd(record, now) !== null && visibleToFollower(record, viewer);
}

/** Pure write-side maintenance; never used to reconstruct a badge in a read adapter. */
export function maintainFollowingState(previous: WorkspaceMemorySchema, next: WorkspaceMemorySchema, now = Date.now()): WorkspaceMemorySchema {
  const eventsChanged = previous[EVENTS_TABLE_NAME] !== next[EVENTS_TABLE_NAME];
  const users = next[USERS_TABLE_NAME];
  const before = previous[USERS_TABLE_NAME].byId;
  // Only collect recipients whose counters need a refresh during this write.
  const recipients = new Map<string, Set<string>>();
  const counts = new Map<string, { eventCount: number; earliest: number }>();
  for (const user of Object.values(users.byId)) {
    const following = user.following;
    if (!following) continue;
    const due = !!following.nextExpiryAtIso && Date.parse(following.nextExpiryAtIso) <= now;
    if (!eventsChanged && before[user.id]?.following === following && !due
      && before[user.id]?.blockedUserIds === user.blockedUserIds
      && !following.organizerIds.some(id => before[id]?.blockedUserIds !== users.byId[id]?.blockedUserIds)) continue;
    counts.set(user.id, { eventCount: 0, earliest: Infinity });
    for (const organizer of following.organizerIds) {
      const profile = users.byId[organizer];
      if (profile && personalBlockBetween(user, profile)) continue;
      const viewers = recipients.get(organizer);
      if (viewers) viewers.add(user.id);
      else recipients.set(organizer, new Set([user.id]));
    }
  }
  if (!counts.size) return next;
  if (recipients.size) {
    // A logical event can have several owner records. For each viewer the last
    // visible copy determines its expiry, even if a later copy is private.
    const table = next[EVENTS_TABLE_NAME];
    const deadlines = new Map<string, number>();
    for (const keys of eventIndex(table).byEvent.values()) {
      deadlines.clear();
      for (const key of keys) {
        const record = table.byId[key];
        const viewers = recipients.get(record.creatorUserId);
        if (!viewers) continue;
        const end = currentEventEnd(record, now);
        if (end === null) continue;
        for (const viewer of viewers) {
          if (visibleToFollower(record, viewer)) deadlines.set(viewer, end);
        }
      }
      for (const [viewer, deadline] of deadlines) {
        const count = counts.get(viewer)!;
        count.eventCount++;
        count.earliest = Math.min(count.earliest, deadline);
      }
    }
  }
  const byId = { ...users.byId };
  for (const [id, { eventCount, earliest }] of counts) {
    const user = byId[id];
    byId[id] = { ...user, following: { ...user.following!, eventCount,
      nextExpiryAtIso: eventCount ? new Date(earliest).toISOString() : null } };
  }
  return { ...next, [USERS_TABLE_NAME]: { ...users, byId } };
}
