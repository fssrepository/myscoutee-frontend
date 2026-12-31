import { ActivityResourceBuilder } from '../../../../base/builders/events/activity-resource.builder';
import { describe, expect, it, vi } from 'vitest';

import type { ActivityMemberDTO } from '../../../../contracts/common/activity.interface';
import {
  LocalActivityInviteCandidatesMapper, LocalActivityMembersBuilder,
  LocalActivityResourcesMapper as Resources, LocalActivitySubEventStageRuntimeMapper as Runtime
} from './activity.mapper';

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

describe('Activity member history', () => {
  const builder = LocalActivityMembersBuilder;
  const owner = { ownerType: 'event' as const, ownerId: ' workshop ' };
  const time = '2028-04-04T10:00:00Z';
  const guest = member('guest', 'Member', 'accepted', time);

  it('ignores stale keys and empty identities while keeping each participant once', () => {
    const attendee = builder.toRecord(owner, guest);
    const ids = ['stale', 'blank', 'guest', 'copy'];
    const table = { ids, idsByOwnerKey: { 'event:workshop': ids }, byId: {
      blank: { ...attendee, userId: '  ' }, guest: attendee, copy: { ...attendee, id: 'copy' }
    } };
    expect(builder.eventMembership(table, owner.ownerId)).toMatchObject({
      acceptedMembers: 1, acceptedMemberUserIds: ['guest'], pendingMembers: 0
    });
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
      { ...record, ownerId: 'old', status: 'deleted' }, { ...record, ownerId: null! }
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

describe('LocalActivitySubEventStageRuntimeMapper', () => {
  const ref = { ownerId: 'cup', subEventId: 'final' };

  it('keeps normalized stage progress and preserves stored counts during partial edits', () => {
    const initial = Runtime.toRecord({ ...ref, groupsCount: 4, stageResultRevision: 2 });
    const updated = Runtime.toRecord({ ownerId: ' cup ', subEventId: ' final ', stageStatus: ' S ',
      stageStatusReason: ' Rain ', stageStatusUpdatedAt: '2029-12-29T11:00:00Z' }, initial);
    expect(updated).toMatchObject({ ...ref, id: 'cup:final', ownerKey: 'cup', createdMs: initial.createdMs,
      createdAtIso: initial.createdAtIso, stageStatus: 'S', stageStatusReason: 'Rain', groupsCount: 4, stageResultRevision: 2 });
    expect(Runtime.toState(updated)).toMatchObject({ ...ref, groupsCount: 4, stageResultRevision: 2,
      stageStatus: 'S', groupsResourcePendingRead: 0 });
    expect(Runtime.toState({ ...updated, status: 'D' })).toBeNull();
    expect(Runtime.isDeleted(null)).toBe(false);
    expect(Runtime.toState({ ...updated, subEventId: '' })).toBeNull();
  });

  it('uses the fallback reference only when needed and normalizes result revisions and counts', () => {
    expect(Runtime.normalizeState(null, ref)).toMatchObject({ ...ref, groupsCount: null });
    expect(Runtime.normalizeState(null)).toBeNull();
    expect(Runtime.normalizeState({ ...ref, groupsCount: 2.8, stageResultRevision: -1,
      stageFinalizedAt: ' now ', stageFinalizedByUserId: ' admin ' }))
      .toMatchObject({ groupsCount: 2, stageResultRevision: 0, stageFinalizedAt: 'now', stageFinalizedByUserId: 'admin' });
    expect(() => Runtime.toRecord({ ...ref, ownerId: ' ' })).toThrow('Invalid sub-event stage runtime state');
  });

  it('isolates nested resource totals and tolerates missing buckets in stored stages', () => {
    const record = Runtime.toRecord(ref);
    const metric = { accepted: 2, pending: 1, capacityMin: 2, capacityMax: 3 };
    record.groupResourceMetricsByAssetOwnerId = { pool: { driver: { Transport: metric } }, empty: null! };
    record.groupResourceReadAtByUserId = { pool: { alex: null! }, empty: null! };
    const copy = Runtime.cloneRecord(record);
    expect(copy.groupResourceMetricsByAssetOwnerId).toEqual({ pool: { driver: { Transport: metric } }, empty: {} });
    expect(copy.groupResourceReadAtByUserId).toEqual({ pool: { alex: {} }, empty: {} });
    metric.pending = 3;
    expect(copy.groupResourceMetricsByAssetOwnerId['pool']['driver'].Transport?.pending).toBe(1);
  });

  it('does not replace the stage configuration with zero on a resource-only update', () => {
    const update = { ...ref, groupsCount: null, stageResultRevision: null };
    expect(Runtime.toState(Runtime.toRecord(update))).toMatchObject(update);
    const previous = Runtime.toRecord({ ...ref, groupsCount: 3, stageResultRevision: 2 });
    expect(Runtime.toRecord(update, previous)).toMatchObject({ groupsCount: 3, stageResultRevision: 2 });
    expect(Runtime.toRecord({ ...ref, groupsCount: 0, stageResultRevision: 0 }, previous))
      .toMatchObject({ groupsCount: 0, stageResultRevision: 0 });
  });
});

describe('Local activity resources and invitations', () => {
  const ref = { ownerId: 'trip', subEventId: 'pool', assetOwnerUserId: 'driver' };

  it('keeps resource generations separate while preserving identity on edit and isolating assignments', () => {
    const state = Resources.normalizeState(null, ref)!;
    state.assetAssignmentIds.Transport = ['van'];
    const record = Resources.toRecord(state);
    const clone = Resources.cloneRecord(record);
    clone.assetAssignmentIds.Transport?.push('car');
    expect(Resources.toState(record)?.assetAssignmentIds.Transport).toEqual(['van']);
    expect(Resources.toRecord(state, record)).toMatchObject({ id: record.id, createdAtIso: record.createdAtIso });
    expect(Resources.toRecord(state).id).not.toBe(record.id);
    expect(Resources.toState({ ...record, status: 'D' })).toBeNull();
    expect(Resources.toState({ ...record, ownerId: '' })).toBeNull();
    expect(Resources.isDeleted(null)).toBe(false);
  });

  it('keeps new resources distinct when the browser only supplies getRandomValues', () => {
    const state = Resources.normalizeState(null, ref)!;
    const getRandomValues = crypto.getRandomValues.bind(crypto);
    vi.stubGlobal('crypto', { getRandomValues });
    try {
      const first = Resources.toRecord(state);
      const second = Resources.toRecord(state);
      expect(first.id).toContain(Resources.recordId(ref));
      expect(first.id).not.toBe(second.id);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('requires an event, stage and asset owner for a resource reference', () => {
    expect(ActivityResourceBuilder.normalizeRef(null)).toBeNull();
    expect(ActivityResourceBuilder.normalizeRef({ ...ref, subEventId: '' })).toBeNull();
    expect(ActivityResourceBuilder.normalizeRef({ ...ref, assetOwnerUserId: ' ' })).toBeNull();
    expect(ActivityResourceBuilder.normalizeRef({ ...ref, ownerId: ' trip ' })).toEqual(ref);
  });

  it('distinguishes invited members from the active admin and returns the resolved membership profile', () => {
    const user = {
      id: 'guest', name: 'Guest', initials: 'G', age: 30, birthday: '', city: 'Austin', height: '',
      physique: '', languages: [], horoscope: '', gender: 'woman' as const, statusText: '', hostTier: '',
      traitLabel: '', completion: 100, profileFormVersion: 1, headline: '', about: '', affinity: 0,
      images: [], profileStatus: 'public' as const,
      activities: { game: 0, chats: 0, invitations: 0, events: 0, hosting: 0 }
    };
    const candidate = { user, metAtIso: '2030-01-02T10:00:00Z', metWhere: 'Club', userRateAffinity: 10 };
    const owner = { ownerId: 'trip', ownerType: 'event' as const, isAdmin: true,
      title: 'Trip', subtitle: '', detail: '', dateIso: '', distanceKm: 1, sourceType: 'hosting' as const };
    const query = { owner, activeUserId: 'host', parentOwner: null, existingMemberUserIds: [],
      pendingInviteUserIds: [], sort: 'recent' as const, page: 0, pageSize: 10 };
    const [guest, host] = LocalActivityInviteCandidatesMapper.toEntries(query, [
      candidate, { ...candidate, user: { ...user, id: 'host' } }
    ]);
    expect(host.role).toBe('Admin');
    expect(guest).toMatchObject({ role: 'Member', id: 'hosting:trip:guest', requestKind: 'invite' });
    const row = LocalActivityMembersBuilder.toRecord(owner, guest);
    const entry = LocalActivityMembersBuilder.toEntry(row, () => user, [{ ...row, ownerType: 'chat' }]);
    expect(entry.profile).toBe(user);
    const payment = LocalActivityMembersBuilder.toRecord(owner, { ...guest, requestKind: 'payment' },
      { ...row, invitedByUserId: 'original' });
    expect(payment.invitedByUserId).toBe('original');
    expect(entry.involvements?.[0].detail).toContain('Chat');
    expect(LocalActivityMembersBuilder.toEntry({ ...row, status: 'accepted' }, () => user).invitedByUserId).toBeNull();
  });

  it('lists disqualified members before removed members and breaks equal timestamps by user ID', () => {
    const tied = ['b', 'a'].map(id => member(id, 'Member', 'disqualified', '2030-04-04'));
    expect(LocalActivityMembersBuilder.sortEntriesForManagement([
      ...tied, member('c', 'Member', 'removed', '2030-05-01')
    ]).map(row => row.userId)).toEqual(['a', 'b', 'c']);
  });
});
