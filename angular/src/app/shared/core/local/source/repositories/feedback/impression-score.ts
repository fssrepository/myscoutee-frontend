import type { WorkspaceMemorySchema } from '../../../common/workspace-memory.schema';
import { EVENTS_TABLE_NAME } from '../../entity/events/event.entity';
import { FEEDBACK_STATES_TABLE_NAME } from '../../entity/feedback/feedback.entity';

const ratingPoints: Readonly<Record<string, number>> = {
  excellent: 3, great: 3, good: 2, reliable: 2, mixed: 1, neutral: 1, 'needs-work': 0, rough: 0
};

// Match the Go feedback writer. One contribution per event, independent of room size.
export function impressionScores(state: WorkspaceMemorySchema, ids: readonly string[], now = Date.now()) {
  type Activity = { sent: boolean; points: number; ratings: number };
  const users = new Map(ids.map(id => [id, new Map<string, Activity>()]));
  const events = state[EVENTS_TABLE_NAME];
  const cutoff = now - 2 * 60 * 60 * 1000;
  for (const key of events.ids) {
    const event = events.byId[key];
    if (!event?.id || event.generated || event.cancelled || (event.status && event.status !== 'A' && event.status !== 'I')
      || !(Date.parse(event.endAtIso) <= cutoff)) continue;
    for (const id of [event.creatorUserId, ...(event.acceptedMemberUserIds ?? [])]) {
      users.get(id)?.set(event.id, { sent: false, points: 0, ratings: 0 });
    }
  }
  const feedback = state[FEEDBACK_STATES_TABLE_NAME];
  for (const key of feedback.ids) {
    const record = feedback.byId[key];
    if (!record?.userId) continue;
    const viewer = users.get(record.userId)?.get(record.eventId);
    for (const answer of Object.values(record.answersByCardId)) {
      if (answer.targetUserId === record.userId) continue;
      const points = ratingPoints[answer.primaryValue ?? ''];
      if (!Number.isInteger(points)) continue;
      if (viewer) viewer.sent = true;
      const target = users.get(answer.targetUserId ?? '')?.get(record.eventId);
      if (target) {
        target.points += points;
        target.ratings++;
      }
    }
  }
  const scores = new Map<string, number>();
  for (const [id, activities] of users) {
    let score = 2 * activities.size;
    for (const entry of activities.values()) {
      if (entry.sent) score++;
      if (entry.ratings) score += Math.round(entry.points / entry.ratings);
    }
    scores.set(id, score);
  }
  return scores;
}
