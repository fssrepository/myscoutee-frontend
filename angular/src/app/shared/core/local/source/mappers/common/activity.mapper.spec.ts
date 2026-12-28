import { describe, expect, it } from 'vitest';

import type { ActivityMemberDTO } from '../../../../contracts/common/activity.interface';
import { LocalActivityMembersBuilder } from './activity.mapper';

describe('LocalActivityMembersBuilder', () => {
  it('orders management queries by status group and newest action time', () => {
    const entries = [
      member('member-new', 'Member', 'accepted', '2026-07-23T11:00:00Z'),
      member('pending-old', 'Member', 'pending', '2026-07-23T08:00:00Z'),
      member('admin', 'Admin', 'accepted', '2026-07-23T07:00:00Z'),
      member('pending-new', 'Member', 'pending', '2026-07-23T09:00:00Z'),
      member('manager', 'Manager', 'accepted', '2026-07-23T10:00:00Z'),
      member('member-old', 'Member', 'accepted', '2026-07-23T06:00:00Z')
    ];

    expect(LocalActivityMembersBuilder.sortEntriesForManagement(entries).map(entry => entry.userId))
      .toEqual([
        'pending-new',
        'pending-old',
        'manager',
        'admin',
        'member-new',
        'member-old'
      ]);
  });
});

function member(
  userId: string,
  role: ActivityMemberDTO['role'],
  status: ActivityMemberDTO['status'],
  actionAtIso: string
): ActivityMemberDTO {
  return {
    id: userId,
    userId,
    name: userId,
    initials: userId.slice(0, 2),
    gender: 'man',
    city: '',
    statusText: '',
    role,
    status,
    pendingSource: status === 'pending' ? 'member' : null,
    requestKind: status === 'pending' ? 'join' : null,
    invitedByActiveUser: false,
    metAtIso: actionAtIso,
    actionAtIso,
    metWhere: '',
    avatarUrl: ''
  };
}

describe('Activity owner snapshots and member history', () => {
  const builder = LocalActivityMembersBuilder;
  const owner = { ownerType: 'event' as const, ownerId: ' workshop ' };
  const time = '2028-04-04T10:00:00Z';
  const guest = member('guest', 'Member', 'accepted', time);

  it('counts unique attending users separately from invitations and organizer-only administrators', () => {
    const rows = [
      guest, guest, { ...guest, userId: '  ' },
      { ...member('host', 'Admin', 'accepted', time), organizerOnly: true },
      member('staff', 'Manager', 'accepted', time),
      member('requested', 'Member', 'pending', time),
      { ...member('invited', 'Member', 'pending', time), requestKind: 'invite' as const },
      { ...member('waiting', 'Member', 'pending', time), requestKind: 'waitlist-invite' as const }
    ].map(entry => builder.toRecord(owner, entry));
    const snapshot = builder.recordsToOwnerSnapshot(owner, rows, 1);
    expect(snapshot).toMatchObject({
      ownerId: 'workshop', acceptedMemberUserIds: ['guest', 'staff'],
      capacityOccupyingAcceptedMemberUserIds: ['guest', 'staff'], adminUserIds: ['host', 'staff'],
      invitedMemberUserIds: ['invited', 'waiting'], pendingRequestMemberUserIds: ['requested']
    });
    const summary = builder.ownerSnapshotToSummary(snapshot);
    expect(summary).toMatchObject({ acceptedMembers: 2, pendingMembers: 3, capacityTotal: 2 });
    snapshot.capacityOccupyingAcceptedMemberUserIds.pop();
    expect(snapshot.acceptedMemberUserIds).toEqual(['guest', 'staff']);
    snapshot.acceptedMemberUserIds.pop();
    expect(summary.acceptedMemberUserIds).toEqual(['guest', 'staff']);
    expect(builder.recordsToOwnerSnapshot(owner, rows, Number.NaN).capacityTotal).toBe(2);
    expect(builder.recordsToOwnerSnapshot(owner, rows, 6.8).capacityTotal).toBe(6);
  });

  it.each(['invite', 'waitlist-invite', 'approval'] as const)('retains the original inviter when a %s becomes accepted', requestKind => {
    const invitation = builder.toRecord(owner, { ...guest, status: 'pending', requestKind,
      invitedByUserId: ' host ', invitedByActiveUser: true });
    expect(invitation).toMatchObject({ invitedByUserId: 'host', invitedByActiveUser: true, ownerKey: 'event:workshop' });
    const accepted = builder.toRecord(owner, guest, { ...invitation, eventVipInvitation: true,
      createdMs: 42, eventVipOfferedAtIso: time });
    expect(accepted).toMatchObject({ createdMs: 42, createdAtIso: invitation.createdAtIso, invitedByUserId: 'host',
      invitedByActiveUser: false, eventVipInvitation: true, eventVipOfferedAtIso: time });
    const ordinary = builder.toRecord(owner, guest, invitation);
    expect(ordinary.invitedByUserId).toBe('host');
    expect(builder.toRecord(owner, { ...guest, invitedByUserId: 'other' }, ordinary).invitedByUserId).toBe('host');
    expect(builder.toRecord(owner, guest).invitedByUserId).toBeNull();
  });

  it('deduplicates history by owner, drops empty and deleted records and labels dated slots', () => {
    const record = builder.toRecord(owner, guest);
    const entries = builder.toInvolvementEntries([
      record, record, { ...record, ownerType: 'case', status: 'pending' },
      { ...record, ownerType: 'group', status: 'disqualified' },
      { ...record, ownerType: 'community', status: 'removed' },
      { ...record, ownerType: 'asset', status: 'blocked', metWhere: 'Studio' },
      { ...record, ownerType: 'subEvent', ownerId: 'trip:slot:walk:2028-04-04T10:00:00Z' },
      { ...record, ownerId: 'trip:slot:invalid' }, { ...record, ownerId: '' },
      { ...record, ownerId: 'old', status: 'deleted' }
    ]);
    expect(entries).toHaveLength(7);
    expect(entries).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'event:workshop', detail: 'Event · Accepted · Member' }),
      expect.objectContaining({ detail: 'Case · Pending · Member' }),
      expect.objectContaining({ detail: 'Group · Disqualified · Member' }),
      expect.objectContaining({ detail: 'Group · Removed · Member' }),
      expect.objectContaining({ label: 'Studio', detail: 'Asset · Blocked · Member' }),
      expect.objectContaining({ label: expect.stringMatching(/^Sub event · /) }),
      expect.objectContaining({ ownerId: 'trip:slot:invalid', label: 'Event' })
    ]));
  });
});
