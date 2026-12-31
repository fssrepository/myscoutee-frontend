import type { ActivityEventRecord } from '../../../../contracts/common/activity.interface';
import type { ActivityMembersRecordCollection } from '../../entity/common/activity.entity';
import type { ContactsRecordCollection } from '../../entity/accounts/workspace-profile.entity';

export function syncEventChatRequests(
  contacts: ContactsRecordCollection, events: readonly ActivityEventRecord[], members: ActivityMembersRecordCollection
): ContactsRecordCollection {
  const previous = contacts.chatAccessById ?? {};
  let requests = previous;
  const changed = new Set<string>();
  const outcomes = new Map<string, 'pending' | 'approved'>();
  for (const event of events) {
    if (event.generated || changed.has(event.id)) continue;
    changed.add(event.id);
    const active = !event.cancelled && event.status === 'A';
    const prefix = `event:${event.id.length}:${event.id}`;
    for (const key of members.idsByOwnerKey[`event:${event.id}`] ?? []) {
      const row = members.byId[key];
      if (row?.status === 'accepted' || (row?.status === 'pending' && row.pendingSource === 'member')) {
        const id = prefix + row.userId;
        if (previous[id]?.status === 'pending' && !outcomes.has(id)) outcomes.set(id, 'approved');
      }
      if (!active || row?.status !== 'pending' || (row.pendingSource !== 'admin' && row.requestKind !== 'invite' && row.requestKind !== 'waitlist-invite')) continue;
      const actor = row.invitedByUserId || event.creatorUserId;
      if (!actor || actor === row.userId) continue;
      const id = prefix + row.userId;
      outcomes.set(id, 'pending');
      const old = requests[id];
      if (old?.status === 'pending' && old.requestedBy === actor && old.message === event.title && old.expiresAtIso === event.endAtIso) continue;
      if (requests === previous) requests = { ...previous };
      requests[id] = {
        id, eventId: event.id, leftUserId: actor, rightUserId: row.userId, requestedBy: actor,
        status: 'pending', message: event.title, requestedAtIso: row.actionAtIso, expiresAtIso: event.endAtIso,
        decidedAtIso: null, version: (old?.version ?? 0) + 1
      };
    }
  }
  // Removed invitees are absent from the current membership bucket. Only old requests can need closing.
  if (changed.size) {
    for (const row of Object.values(previous)) {
      if (!row.eventId || row.status !== 'pending' || !changed.has(row.eventId)) continue;
      const status = outcomes.get(row.id) ?? 'rejected';
      if (status === 'pending') continue;
      if (requests === previous) requests = { ...previous };
      requests[row.id] = { ...row, status, decidedAtIso: new Date().toISOString(), version: row.version + 1 };
    }
  }
  return requests === previous ? contacts : { ...contacts, chatAccessById: requests };
}
