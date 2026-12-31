import { UiDateUtils } from '@fssrepository/myscoutee-components';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import { SeedEventsBuilder } from '../../builders/events/events-seed.builder';
import { DEMO_MEMBERS } from '../../builders/accounts/demo-members';
import { ACTIVITY_MEMBERS_TABLE_NAME } from '../../../source/entity/common/activity.entity';
import type { AssetRecord } from '../../../source/entity/assets/asset.entity';
import { EVENTS_TABLE_NAME } from '../../../source/entity/events/event.entity';
import { SeedEventsRepository } from './events-seed.repository';
import { SeedActivityMembersRepository } from './activity-members-seed.repository';

describe('Restoring local demo membership', () => {
  let db: WorkspaceLocalMemoryDb;
  let seed: SeedActivityMembersRepository;

  beforeEach(async () => {
    db = TestBed.inject(WorkspaceLocalMemoryDb);
    await db.resetStorage();
    seed = TestBed.inject(SeedActivityMembersRepository);
  });
  afterEach(() => { vi.restoreAllMocks(); TestBed.resetTestingModule(); });

  it('keeps organizer-only users out of capacity and waitlist invitations out of join requests on reload', () => {
    TestBed.inject(SeedEventsRepository).seedDefaults();
    seed.seedDefaults([], undefined, DEMO_MEMBERS);
    const state = db.read();
    const events = state[EVENTS_TABLE_NAME];
    const members = state[ACTIVITY_MEMBERS_TABLE_NAME];
    const event = events.byId[events.ids[0]];
    const key = 'event:' + event.id;
    const source = members.byId[members.idsByOwnerKey[key][0]];
    const rows = [
      { ...source, id: 'organizer', userId: 'u1', status: 'accepted' as const, organizerOnly: true, role: 'Admin' as const },
      { ...source, id: 'accepted', userId: 'u2', status: 'accepted' as const, organizerOnly: false },
      { ...source, id: 'waitlist', userId: 'u3', status: 'pending' as const, pendingSource: null, requestKind: 'waitlist-invite' as const },
      { ...source, id: 'join', userId: 'u4', status: 'pending' as const, pendingSource: 'member' as const, requestKind: 'join' as const }
    ];
    db.write(current => ({ ...current,
      [EVENTS_TABLE_NAME]: { ids: ['one', 'two'], byId: { one: event, two: { ...event, userId: 'u2' } } },
      [ACTIVITY_MEMBERS_TABLE_NAME]: {
        byId: Object.fromEntries(rows.map(row => [row.id, row])), ids: rows.map(row => row.id),
        idsByOwnerKey: { [key]: rows.map(row => row.id) }
      }
    }));
    seed.seedDefaults([], undefined, DEMO_MEMBERS);
    const restored = db.read();
    for (const copy of Object.values(restored[EVENTS_TABLE_NAME].byId)) {
      expect(copy).toMatchObject({ acceptedMembers: 1, acceptedMemberUserIds: ['u2'],
        pendingMembers: 2, pendingMemberUserIds: ['u3', 'u4'],
        invitedMemberUserIds: ['u3'], pendingRequestMemberUserIds: ['u4'] });
      expect(copy.adminIds).toContain('u1');
    }
    expect(restored[ACTIVITY_MEMBERS_TABLE_NAME].idsByOwnerKey[key]).toEqual(rows.map(row => row.id));
  });

  it('restores persisted participants, preserves an empty group, and ignores a missing user ID', () => {
    TestBed.inject(SeedEventsRepository).seedDefaults();
    const events = db.read()[EVENTS_TABLE_NAME];
    const record = events.byId[events.ids[0]];
    const event = { ...record, id: 'competition', subEvents: [
      { id: 'heat', groupsCount: 2 }, { id: '', groupsCount: 1 }, { id: null, groupsCount: 1 }
    ] } as typeof record;
    seed.seedDefaults([null!]);
    const members = db.read()[ACTIVITY_MEMBERS_TABLE_NAME];
    const source = members.byId[members.ids[0]];
    const key = 'event:competition';
    const group = 'group:competition:heat:heat-group-';
    const rows = ['u1', 'u2', 'u3', ''].map((userId, index) => ({ ...source, id: 'row-' + index,
      userId, ownerKey: key, ownerId: event.id, status: 'accepted' as const, organizerOnly: index === 1,
      profile: index === 0 ? undefined : source.profile }));
    db.write(state => ({ ...state,
      [EVENTS_TABLE_NAME]: { ids: ['e'], byId: { e: event } },
      [ACTIVITY_MEMBERS_TABLE_NAME]: {
        byId: Object.fromEntries(rows.map(row => [row.id, row])), ids: rows.map(row => row.id),
        idsByOwnerKey: { [key]: rows.map(row => row.id), [group + '2']: [] }
      }
    }));
    seed.seedDefaults();
    const current = db.read();
    const table = current[ACTIVITY_MEMBERS_TABLE_NAME];
    expect(current[EVENTS_TABLE_NAME].byId['e'].acceptedMemberUserIds).toEqual(['u1', 'u3']);
    expect(table.idsByOwnerKey[group + '1'].map(id => table.byId[id].userId)).toEqual(['u1']);
    expect(table.idsByOwnerKey[group + '2']).toEqual([]);
    const write = vi.spyOn(db, 'write');
    seed.seedDefaults();
    expect(write).not.toHaveBeenCalled();
  });

  it('honors the non-event fixture limit and the stored empty buckets', () => {
    seed.seedDefaults();
    const table = db.read()[ACTIVITY_MEMBERS_TABLE_NAME];
    const member = table.byId[table.ids[0]];
    const rows = Array.from({ length: 5000 }, (_, i) => ({ ...member, id: 'stored-' + i, ownerKey: 'group:stored' }));
    db.write(state => ({ ...state, [ACTIVITY_MEMBERS_TABLE_NAME]: {
      ids: rows.map(row => row.id), byId: Object.fromEntries(rows.map(row => [row.id, row])),
      idsByOwnerKey: { 'group:stored': rows.map(row => row.id) }
    } }));
    seed.seedDefaults();
    expect(db.read()[ACTIVITY_MEMBERS_TABLE_NAME].ids).toEqual(rows.map(row => row.id));
  });

  it('resolves a legacy asset requester by name, and keeps only one request per asset', () => {
    const users = DEMO_MEMBERS.slice(0, 3).map(user => ({ ...user, city: '', images: undefined }));
    const first = { id: '', userId: 'old', name: users[1].name.toUpperCase(), initials: 'AA',
      gender: users[1].gender, status: 'accepted' as const, note: '' };
    const second = { ...first, name: 'Unknown', userId: 'new', status: 'pending' as const };
    const asset = { id: 'a', title: 'Vehicle', city: 'Paris', requests: [first, second] } as AssetRecord;
    const other = { ...asset, id: 'b', requests: [second] };
    const requestWithoutUserId = { ...asset, id: 'c', requests: [{ ...first, userId: undefined, name: users[2].name }] };
    seed.seedDefaults(['u1', 'u2'], new Map([['u1', [asset, other]], ['u2', [requestWithoutUserId]]]), users);
    const members = db.read()[ACTIVITY_MEMBERS_TABLE_NAME];
    expect(members.idsByOwnerKey['asset:a']).toEqual(['a:owner', 'a:member:1']);
    expect(members.byId['a:member:1']).toMatchObject({ userId: 'u2', statusText: 'Accepted for this asset.', city: 'Paris' });
    expect(members.byId['b:member:1']).toMatchObject({ userId: 'new', statusText: 'Waiting for owner confirmation.' });
    expect(members.byId['c:member:1'].userId).toBe('u3');
    expect(members.byId['a:owner'].city).toBe('Paris');
  });

  it('keeps an isolated owner without inventing a request', () => {
    const asset = { id: 'a', title: 'Vehicle', city: 'Paris', updatedAtIso: '', requests: [] as AssetRecord['requests'] } as AssetRecord;
    seed.seedDefaults(['owner'], new Map([['owner', [asset]]]));
    const table = db.read()[ACTIVITY_MEMBERS_TABLE_NAME];
    expect(table.idsByOwnerKey['asset:a']).toEqual(['a:owner']);
    expect(table.byId['a:owner'].name).toBe('Asset owner');
    expect(table.byId['a:owner'].actionAtIso).toBe(table.byId['a:owner'].createdAtIso);
    expect(Date.parse(table.byId['a:owner'].createdAtIso)).toBe(table.byId['a:owner'].createdMs);
  });

  it('resolves explicit demo invitations after IndexedDB omitted the projections', () => {
    TestBed.inject(SeedEventsRepository).seedDefaults();
    const events = db.read()[EVENTS_TABLE_NAME];
    const record = events.byId[events.ids[0]];
    const [item] = Object.values(SeedEventsBuilder.buildSeedInvitationItemsByUser()).flat();
    vi.spyOn(SeedEventsBuilder, 'buildSeedInvitationItemsByUser').mockReturnValueOnce({
      u1: [
        { ...item, id: undefined!, acceptedMemberUserIds: ['u3'] },
        { ...item, id: 'invited', acceptedMemberUserIds: ['u1'], pendingMemberUserIds: ['u2'] },
        { ...item, id: 'legacy', acceptedMemberUserIds: ['u2'], pendingMemberUserIds: ['u3', 'u2'] }
      ]
    });
    const event = { ...record, id: 'legacy', creatorUserId: '', userId: 'u1', adminIds: undefined,
      acceptedMembers: 2, pendingMembers: 1, acceptedMemberUserIds: undefined,
      pendingMemberUserIds: undefined, subEvents: undefined };
    db.write(state => ({ ...state, [EVENTS_TABLE_NAME]: { ids: ['one', 'invited', 'other'], byId: {
      one: event, invited: { ...event, id: 'invited', userId: 'u2', acceptedMembers: 1 }, other: { ...event, id: 'other', acceptedMembers: NaN, pendingMembers: NaN }
    } } }));
    seed.seedDefaults([], undefined, DEMO_MEMBERS);
    const restored = db.read()[EVENTS_TABLE_NAME];
    expect(restored.byId['invited'].acceptedMemberUserIds).toEqual(['u1']);
    expect(restored.byId['invited'].pendingMemberUserIds).toEqual(['u2']);
    expect(restored.byId['one'].acceptedMemberUserIds).toEqual(['u1', 'u2']);
    expect(restored.byId['one'].pendingMemberUserIds).toEqual(['u3']);
    expect(db.read()[ACTIVITY_MEMBERS_TABLE_NAME].idsByOwnerKey['event:other']).toBeUndefined();
  });

  it('keeps accepted users out of pending even with duplicate explicit IDs', () => {
    TestBed.inject(SeedEventsRepository).seedDefaults();
    const events = db.read()[EVENTS_TABLE_NAME];
    const event = { ...events.byId[events.ids[0]], id: 'dup', creatorUserId: 'u1', userId: 'u1',
      acceptedMembers: 1, pendingMembers: 1, acceptedMemberUserIds: [null!, 'u1'],
      pendingMemberUserIds: ['u1','u2'], pendingRequestMemberUserIds: ['u2'], invitedMemberUserIds: [] };
    db.write(state => ({ ...state, [EVENTS_TABLE_NAME]: { ids: ['one'], byId: { one: event } } }));
    seed.seedDefaults([], undefined, DEMO_MEMBERS);
    expect(db.read()[EVENTS_TABLE_NAME].byId['one']).toMatchObject({
      acceptedMemberUserIds: ['u1'], pendingMemberUserIds: ['u2'], pendingRequestMemberUserIds: ['u2']
    });
  });

  it('handles an unknown creator with no profile data and keeps the original bridge date if rebasing fails', () => {
    TestBed.inject(SeedEventsRepository).seedDefaults();
    const events = db.read()[EVENTS_TABLE_NAME];
    const record = events.byId[events.ids[0]];
    const legacy = { ...record, id: 'old', creatorUserId: '', creatorName: '', creatorGender: null!,
      acceptedMembers: 0, pendingMembers: 1, pendingMemberUserIds: ['u3'], pendingRequestMemberUserIds: [] };
    db.write(state => ({ ...state, [EVENTS_TABLE_NAME]: { ids: ['old'], byId: { old: legacy } } }));
    vi.spyOn(UiDateUtils, 'rebaseDateTime').mockReturnValueOnce(undefined);
    seed.seedDefaults();
    const members = db.read()[ACTIVITY_MEMBERS_TABLE_NAME];
    expect(members.byId['events:old:u3'].invitedByUserId).toBe('unknown-user');
    expect(members.byId[members.idsByOwnerKey['group:demo-home-fic-u1-bridge'][0]].metAtIso)
      .toBe('2026-03-22T18:00:00.000Z');
  });
});
