import type { ActivityEventRecord } from '../../../../contracts/common/activity.interface';
import type { ActivityMembersRecordCollection } from '../../entity/common/activity.entity';
import type { ContactsRecordCollection } from '../../entity/accounts/workspace-profile.entity';

export function syncEventChatRequests(
  contacts: ContactsRecordCollection, events: readonly ActivityEventRecord[], members: ActivityMembersRecordCollection
): ContactsRecordCollection {
  const requests = { ...contacts.chatAccessById };
  const changed = new Set<string>();
  const pending = new Set<string>();
  for (const event of events) {
    if (event.generated || changed.has(event.id)) continue;
    changed.add(event.id);
    if (event.cancelled || event.status !== 'A') continue;
    for (const key of members.idsByOwnerKey[`event:${event.id}`] ?? []) {
      const row = members.byId[key];
      if (row?.status !== 'pending' || (row.pendingSource !== 'admin' && row.requestKind !== 'invite' && row.requestKind !== 'waitlist-invite')) continue;
      const actor = row.invitedByUserId || event.creatorUserId;
      if (!actor || actor === row.userId) continue;
      const id = `event:${event.id.length}:${event.id}${row.userId}`;
      pending.add(id);
      const old = requests[id];
      if (old?.status === 'pending' && old.requestedBy === actor && old.message === event.title && old.expiresAtIso === event.endAtIso) continue;
      requests[id] = {
        id, eventId: event.id, leftUserId: actor, rightUserId: row.userId, requestedBy: actor,
        status: 'pending', message: event.title, requestedAtIso: row.actionAtIso, expiresAtIso: event.endAtIso,
        decidedAtIso: null, version: (old?.version ?? 0) + 1
      };
    }
  }
  for (const row of Object.values(requests)) {
    if (!row.eventId || row.status !== 'pending' || !changed.has(row.eventId) || pending.has(row.id)) continue;
    const accepted = members.idsByOwnerKey[`event:${row.eventId}`]?.some(key => {
      const member = members.byId[key];
      return member?.userId === row.rightUserId && (member.status === 'accepted' || member.status === 'pending' && member.pendingSource === 'member');
    });
    requests[row.id] = { ...row, status: accepted ? 'approved' : 'rejected', decidedAtIso: new Date().toISOString(), version: row.version + 1 };
  }
  return { ...contacts, chatAccessById: requests };
}
