import { WorkspaceUsersMapper } from '../../mappers/accounts/workspace-user.mapper';
import { communityMemberId, groupProfileId } from '../../entity/groups/community-group.entity';
import { BASE_GROUP_IDS } from '../../../../contracts/groups/group-type';
import { CHATS_TABLE_NAME, CHAT_MESSAGES_TABLE_NAME } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/chat/chat.entity';
import { WorkspaceLocalUsersService } from '../../services/accounts/workspace-users.service';
import { TestBed } from '@angular/core/testing';

import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import type { WorkspaceUserRecord } from '../../entity/accounts/workspace-user.entity';
import { USERS_TABLE_NAME } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/accounts/user.entity';

import { WorkspaceUsersRepository } from './workspace-users.repository';
import { LocalGameService } from '../../services/accounts/game.service';
import { LocalActivityMembersRepository } from '../events/activity-members.repository';
import { GroupWorkspaceContextService } from '../../../../base/services/groups/group-workspace-context.service';

describe('WorkspaceUsersRepository demo selector', () => {
  let memoryDb: WorkspaceLocalMemoryDb;
  let repository: WorkspaceUsersRepository;

  beforeEach(async () => {
    TestBed.configureTestingModule({});
    memoryDb = TestBed.inject(WorkspaceLocalMemoryDb);
    await memoryDb.resetStorage();
    repository = TestBed.inject(WorkspaceUsersRepository);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('maps only blocked profiles for the moderation list', () => {
    repository.upsertUser(user('viewer', 'Viewer'));
    repository.upsertUser(user('hidden', 'Hidden', { profileStatus: 'blocked' }));
    const mapped = vi.spyOn(WorkspaceUsersMapper, 'toDto');
    expect(repository.queryBlockedUsers().map(profile => profile.id)).toEqual(['hidden']);
    expect(mapped).toHaveBeenCalledOnce();
  });

  it('retains private payment and invite records through a profile edit and honors explicit card removal', () => {
    const savedPaymentMethods = [{ id: 'card' }] as WorkspaceUserRecord['savedPaymentMethods'];
    const externalInvites = [{ ownerType: 'community' as const, entityId: 'group', token: 'token', createdAtIso: '2026-01-01' }];
    repository.upsertUser(user('viewer', 'Viewer', { savedPaymentMethods, externalInvites }));
    const current = repository.queryUserById('viewer')!;
    const dto = WorkspaceUsersMapper.toDto(current);
    expect(dto).not.toHaveProperty('externalInvites');
    expect(dto).not.toHaveProperty('savedPaymentMethods');
    repository.upsertUser(WorkspaceUsersMapper.toRecord({ ...dto, name: 'Updated' }));
    expect(repository.queryUserById('viewer')).toMatchObject({ name: 'Updated', savedPaymentMethods, externalInvites });
    repository.upsertUser({ ...repository.queryUserById('viewer')!, savedPaymentMethods: [] });
    expect(repository.queryUserById('viewer')?.savedPaymentMethods).toEqual([]);
  });

  it('loads the selected profile without querying or projecting other game candidates', async () => {
    repository.upsertUser(user('viewer', 'Viewer'));
    repository.upsertUser(user('other', 'Other'));
    const gameStack = vi.spyOn(repository, 'queryGameStackUsers');
    const service = TestBed.inject(WorkspaceLocalUsersService);
    vi.spyOn(service as any, 'waitForRouteDelay').mockResolvedValue(undefined);
    expect((await service.queryUserById(' viewer ')).user).toMatchObject({ id: 'viewer', name: 'Viewer' });
    expect((await service.queryUserById('unknown')).user).toBeNull();
    expect((await service.queryUserById()).user).toBeNull();
    expect(gameStack).not.toHaveBeenCalled();
  });


  it('lists base products only for accepted account memberships with their matching group profiles', () => {
    const [work, community] = BASE_GROUP_IDS;
    const ids = ['a', 'pending', 'other', 'owner', 'wrong', 'moved', 'missing'];
    const profiles = ids.map(id => user(groupProfileId(work, id), 'Profile', {
      accountUserId: id === 'wrong' ? 'other' : id, workspaceGroupId: id === 'moved' ? community : work
    }));
    const group = { groupType: 'work', policy: { workspace: true } };
    memoryDb.write(state => ({ ...state,
      users: { ids: [], byId: Object.fromEntries(profiles.map(item => [item.id, item])) },
      communityGroups: { ids: [work, community], byId: { [work]: group, [community]: { ...group, lifecycleStatus: 'deleted' } } } as never,
      activityMembers: { ...state.activityMembers, byId: Object.fromEntries(ids.slice(0, -1).map(id => [
        communityMemberId(work, id), {
          userId: id === 'other' ? 'a' : id, ownerId: id === 'owner' ? community : work,
          status: id === 'pending' ? 'pending' : 'accepted'
        }
      ])) } as never
    }));
    const types = repository.queryDemoBaseGroupTypes(ids);
    expect(types.get('a')).toEqual(['dating', 'work']);
    for (const id of ids.slice(1)) expect(types.get(id)).toEqual(['dating']);
  });

  it('keeps hidden peers, inactive profiles and unrelated workspaces out of the payment selector', () => {
    const rows = [
      user('a', 'Alice', { blockedUserIds: ['b'] }), user('b', 'Blocked'),
      user('c', 'Zoe'), user('d', 'Zoe'), user('e', 'Anna', { profileStatus: undefined }),
      user('g', 'Group', { accountUserId: 'a', workspaceGroupId: 'g' }), user('i', 'Offline', { profileStatus: 'inactive' })
    ];
    memoryDb.write(state => ({ ...state, users: { ids: rows.map(u => u.id), byId: Object.fromEntries(rows.map(u => [u.id, u])) } }));
    expect(repository.isHiddenPeer('missing', 'b')).toBe(false);
    expect(repository.isHiddenPeer('a', 'missing')).toBe(false);
    expect(repository.isHiddenPeer('b', 'a')).toBe(true);
    expect(repository.queryVisibleUsers('missing')).toEqual([]);
    expect(repository.queryVisibleUsers('a').map(u => u.id)).not.toContain('b');
    expect(repository.queryPaymentMembers(null, 'missing')).toEqual([]);
    expect(repository.queryPaymentMembers(undefined, 'a').map(u => u.id)).toEqual(['e', 'c', 'd']);
    expect(repository.queryPaymentMembers('g', 'a').map(u => u.id)).toEqual(['g']);
    expect(repository.accountId(' g ')).toBe('a');
    expect(repository.accountId(' a ')).toBe('a');
    expect(repository.followedMembers('a')).toEqual([]);
    expect(repository.queryGameStackUsers().map(u => u.id)).toContain('a');
    expect(repository.queryGameStackUsers('a').map(u => u.id)).not.toContain('b');
  });

  it('rolls back failed workspace writes without undoing a later selection', async () => {
    repository.upsertUser(user('a', 'Alice'));
    repository.upsertUser(user('group', 'Group', { workspaceGroupId: 'g' }));
    await expect(repository.selectWorkspace('missing', 'g')).rejects.toThrow('Account not found');
    await expect(repository.selectWorkspace('group', null)).rejects.toThrow('Account not found');
    await repository.selectWorkspace('a', 'first');
    const flush = vi.spyOn(repository, 'flushToIndexedDb').mockRejectedValueOnce(new Error('offline'));
    await expect(repository.selectWorkspace('a', 'second')).rejects.toThrow('offline');
    expect(repository.queryUserById('a')?.activeWorkspaceGroupId).toBe('first');
    flush.mockRejectedValueOnce(new Error('stale'));
    const stale = repository.selectWorkspace('a', 'second');
    await Promise.all([expect(stale).rejects.toThrow('stale'), repository.selectWorkspace('a', null)]);
    expect(repository.queryUserById('a')?.activeWorkspaceGroupId).toBeNull();
  });

  it('enforces only required group fields and keeps workspace-specific user roles out of the demo selector', () => {
    const group = { id: 'group', policy: { enabled: true, requiredFields: ['city'] } };
    memoryDb.write(state => ({ ...state, communityGroups: { ids: ['group'], byId: { group } } as never }));
    const record = repository.upsertUser(user('member', 'Member', { workspaceGroupId: 'group',
      profileDetails: [{ title: 'details', rows: ['city', 'name'].map(labelKey => ({
        labelKey, value: 'sample', options: [], privacy: 'Friends' as const
      })) }]
    }));
    expect(record.profileDetails?.[0].rows.map(row => row.privacy)).toEqual(['Public', 'Friends']);
    repository.upsertUser(user('admin-demo-a', 'A'));
    repository.upsertUser(user('tier', 'Tier', { hostTier: 'Admin' }));
    repository.upsertUser(user('normal', 'Normal', { hostTier: undefined }));
    expect(repository.queryAvailableDemoUsers('admin').map(u => u.id).sort()).toEqual(['admin-demo-a', 'tier']);
    const old = user('old', 'Legacy', { id: undefined, hostTier: 'Admin' });
    memoryDb.write(state => ({ ...state, users: { ids: [...state.users.ids, 'old'], byId: { ...state.users.byId, old } } }));
    expect(repository.queryAvailableDemoUsers('admin').map(u => u.name)).toContain('Legacy');
    expect(repository.queryAvailableDemoUsers('member').map(u => u.id)).toEqual(['normal']);
    expect(repository.queryUserFilterPreferences(' ')).toBeNull();
    repository.upsertUserFilterPreferences('', {});
    expect(repository.queryUserFilterPreferences('')).toBeNull();
  });

  it('removes expired users from chats and anonymizes only messages they sent', () => {
    repository.upsertUser(user('a', 'Alice'));
    repository.upsertUser(user('b', 'Bob'));
    const other = { senderAvatar: { userId: 'b' }, senderName: 'Bob' };
    memoryDb.write(state => ({ ...state,
      [CHATS_TABLE_NAME]: { ids: ['c', 'old', 'gone'], byId: { c: { memberIds: ['a', 'b'] }, old: {} } } as never,
      [CHAT_MESSAGES_TABLE_NAME]: { ids: ['a', 'b', 'gone'], byId: {
        a: { senderAvatar: { userId: 'a' }, senderName: 'Alice' }, b: other
      } } as never
    }));
    repository.purgeUser(' ');
    repository.purgeUser(' a ');
    const state = memoryDb.read();
    expect(state.users.ids).toEqual(['b']);
    expect(state[CHATS_TABLE_NAME].byId['c'].memberIds).toEqual(['b']);
    expect(state[CHAT_MESSAGES_TABLE_NAME].byId['a']).toMatchObject({
      senderName: 'Deleted user', senderAvatar: { initials: expect.stringMatching(/^D[1-9]$/) }
    });
    expect(state[CHAT_MESSAGES_TABLE_NAME].byId['b']).toEqual(other);
  });


  it('detaches editable profile rows and normalizes legacy fields, images and notification settings', () => {
    const row = { labelKey: 'pets', value: 'Cat', privacy: 'Public', options: ['Cat'] };
    const owner = user('owner', 'Owner', { images: [' a.webp ', ' ', null] as never, notificationPreferences: { muted: true },
      profileDetails: [{}, { title: 'details', rows: [{}, row] }] as never });
    const dto = WorkspaceUsersMapper.toDto(owner);
    expect(dto.profileDetails?.[0]).toEqual({ title: '', rows: [] });
    expect(dto.profileDetails?.[1].rows[0]).toMatchObject({ labelKey: '', value: '', options: [] });
    dto.profileDetails![1].rows[1].options.push('Dog');
    expect(row.options).toEqual(['Cat']);
    const stored = WorkspaceUsersMapper.toRecord(dto);
    expect(stored.images).toEqual(['a.webp']);
    expect(stored.notificationPreferences).toEqual({ muted: true });
    expect(stored).not.toHaveProperty('notificationDevices');
  });

  it('resolves the first stored demo profile even after a stale ID without mapping other profiles', () => {
    expect(repository.firstDemoUserId()).toBe('');
    memoryDb.write(state => ({ ...state, users: {
      ids: ['removed', 'b', 'a'], byId: { a: user('a', 'A'), b: user('b', 'B') }
    } }));
    const all = vi.spyOn(repository, 'queryAllUsers');
    expect(repository.firstDemoUserId()).toBe('b');
    expect(all).not.toHaveBeenCalled();
  });

  it.each([['man', 'woman'], ['woman', 'man']] as const)('stores the initial Home filter once for a %s', async (gender, expected) => {
    const current = repository.upsertUser(user('new', 'New', { gender }));
    await repository.flushToIndexedDb();
    expect(repository.queryUserFilterPreferences(current.id)).toMatchObject({
      genders: [expected], ageMin: 18, ageMax: 120, heightMinCm: 40, heightMaxCm: 250
    });
    repository.upsertUserFilterPreferences(current.id, { genders: [], ageMin: 26 });
    repository.upsertUser({ ...current, name: 'Updated' });
    expect(repository.queryUserFilterPreferences(current.id)).toMatchObject({ genders: [], ageMin: 26 });
  });

  it('keeps Meet again active without showing new cards in either direction', () => {
    repository.upsertUser(user('actor', 'Actor'));
    repository.upsertUser(user('second', 'Second'));
    const settings = { enabled: true, newContacts: false, met: true, excludeAfterSecondMeeting: false };
    repository.updateGameSettings('actor', settings);
    expect(repository.queryUserById('actor')?.gameSettings).toEqual(settings);
    expect(repository.queryGameStackUsers('actor')).toEqual([]);
    expect(repository.queryGameStackUsers('second').some(user => user.id === 'actor')).toBe(false);
  });

  it('preserves Game off and the room choices across stale visibility changes', async () => {
    const current = repository.upsertUser(user('actor', 'Actor'));
    expect(current.gameSettings).toEqual({ enabled: true, newContacts: true, met: false, excludeAfterSecondMeeting: false });
    repository.upsertUser(user('second', 'Second'));
    const saved = { enabled: false, newContacts: false, met: false, excludeAfterSecondMeeting: true };
    repository.updateGameSettings(current.id, saved);
    for (const profileStatus of ['friends only', 'inactive', 'public'] as const) {
      repository.upsertUser({ ...current, profileStatus });
      await repository.flushToIndexedDb();
      expect(repository.queryUserById(current.id)?.gameSettings).toEqual(saved);
      expect(repository.queryGameStackUsers(current.id)).toEqual([]);
      expect(repository.queryGameStackUsers('second').some(u => u.id === current.id)).toBe(false);
      if (profileStatus !== 'public') expect(() => repository.updateGameSettings(current.id, saved)).toThrow();
    }
  });

  it('starts in Lite and preserves a mode change across a stale profile save', async () => {
    const original = repository.upsertUser(user('new-member', 'New member', {}));
    expect(original.interfaceMode).toBe('lite');
    repository.updateInterfaceMode(original.id, 'advanced');
    await repository.flushToIndexedDb();
    expect(repository.upsertUser({ ...original, name: 'Updated' }).interfaceMode).toBe('advanced');
    expect(repository.queryUserById(original.id)?.interfaceMode).toBe('advanced');
  });

  it('preserves the stored partition when another save omits it', async () => {
    const saved = repository.upsertUser(user('new-local-account', 'New account', {
      city: 'Madrid', partitionKey: 'country:es', locationCoordinates: { latitude: 40.4168, longitude: -3.7038 }
    }));
    await repository.flushToIndexedDb();
    const edited = repository.upsertUser({ ...saved, name: 'Edited account', partitionKey: undefined });
    expect(edited.partitionKey).toBe('country:es');
    expect(repository.queryUserById(saved.id)?.partitionKey).toBe('country:es');
  });

  it('inherits the account partition and coordinates when creating a workspace profile', () => {
    const account = repository.upsertUser(user('partition-account', 'Account', {
      city: 'Berlin', partitionKey: 'country:de', locationCoordinates: { latitude: 52.52, longitude: 13.405 }
    }));
    const profile = repository.upsertUser(user('partition-profile', 'Profile', {
      accountUserId: account.id, workspaceGroupId: 'new-workspace'
    }));
    expect(profile.partitionKey).toBe(account.partitionKey);
    expect(profile.locationCoordinates).toEqual(account.locationCoordinates);
    expect(profile.city).toBe(account.city);
  });

  it('loads the selected followed names with saved filters using the current user records', async () => {
    const viewer = user('viewer','Viewer', {following: {organizerIds: ['a','b','hidden'],eventCount:0}, blockedUserIds:['hidden']});
    const rows = [viewer, user('a','Anna'),user('b','Ben'),user('c','Clara'),user('hidden','Hidden')];
    memoryDb.write(state => ({ ...state, users: { ids:rows.map(u=>u.id), byId:Object.fromEntries(rows.map(u=>[u.id,u])) } }));
    const service = Object.assign(Object.create(WorkspaceLocalUsersService.prototype),{usersRepository:repository});
    const filters = {friendsOnly:false, openSpotsOnly:false, mode:'', topic:'', followedOnly:true};
    repository.upsertUserFilterPreferences('viewer', {pageFilters:{'event-explore':{...filters,mode:'',followedOrganizerIds:['b','c','hidden']}}});
    expect(await service.loadPageFilterPreferences('viewer','event-explore')).toMatchObject({
      ...filters, followedOrganizers: [{userId:'b',name:'Ben'}]
    });
    expect(repository.followedMembers('viewer').map(m=>m.userId)).toEqual(['a','b']);
  });

  it('keeps page filters when home filters change and isolates users', () => {
    const filters = { friendsOnly: true, openSpotsOnly: false, topic: 'Music', mode: 'Mingle' as const };
    repository.upsertUserFilterPreferences('viewer', { ageMin: 20, pageFilters: { 'event-explore': filters } });
    repository.upsertUserFilterPreferences('viewer', { ageMin: 30 });
    expect(repository.queryUserFilterPreferences('viewer')).toEqual({ ageMin: 30, pageFilters: { 'event-explore': filters } });
    expect(repository.queryUserFilterPreferences('other')).toBeNull();
    repository.upsertUserFilterPreferences('viewer', { pageFilters: { 'event-explore': { friendsOnly: false, openSpotsOnly: false, topic: '', mode: '' } } });
    expect(repository.queryUserFilterPreferences('viewer')?.ageMin).toBe(30);
    expect(repository.queryUserFilterPreferences('viewer')?.pageFilters?.['event-explore']?.mode).toBe('');
  });

  it('keeps Home candidates in the rater profile workspace, independently of the saved selection', () => {
    seedUsers([
      user('account', 'Account', { activeWorkspaceGroupId: 'b' }),
      user('base-peer', 'Base peer'),
      user('a-self', 'A self', { workspaceGroupId: 'a', accountUserId: 'account' }),
      user('a-peer', 'A peer', { workspaceGroupId: 'a' }),
      user('b-self', 'B self', { workspaceGroupId: 'b', accountUserId: 'account' }),
      user('b-peer', 'B peer', { workspaceGroupId: 'b' })
    ]);
    expect(repository.queryGameStackUsers('account').map(user => user.id)).toEqual(['base-peer']);
    expect(repository.queryGameStackUsers('a-self').map(user => user.id)).toEqual(['a-peer']);
    expect(repository.queryGameStackUsers('b-self').map(user => user.id)).toEqual(['b-peer']);
    expect(repository.queryGameStackUsers('missing')).toEqual([]);
  });

  it('excludes blocks before Home counts singles, mutual contacts and pairs', async () => {
    seedUsers([user('me', 'Me', { blockedUserIds: ['out'] }), user('in', 'In', { blockedUserIds: ['me'] }),
      user('out', 'Out'), user('ok', 'OK'), user('other', 'Other', { blockedUserIds: ['ok'] })]);
    expect(repository.queryGameStackUsers('me').map(u => u.id)).toEqual(['ok', 'other']);
    const service = TestBed.inject(LocalGameService);
    vi.spyOn(service as any, 'waitForRouteDelay').mockResolvedValue(undefined);
    vi.spyOn(TestBed.inject(LocalActivityMembersRepository), 'queryGameSocialCards').mockReturnValue([
      { id: 'out', userId: 'out', bridgeUserId: 'ok', socialContext: 'friends-in-common' },
      { id: 'in', userId: 'ok', bridgeUserId: 'in', socialContext: 'friends-in-common' },
      { id: 'pair', userId: 'ok', secondaryUserId: 'in', socialContext: 'separated-friends' }
    ]);
    for (const mode of ['friends-in-common', 'separated-friends'] as const) {
      const result = await service.queryUserGameCardsByFilter({ userId: 'me', mode });
      expect(result.cards?.filterCount).toBe(0);
    }
  });

  it('uses the requested profile for social cards when the saved workspace differs', async () => {
    seedUsers([
      user('account', 'Account', { activeWorkspaceGroupId: 'b' }),
      user('a-self', 'A self', { workspaceGroupId: 'a', accountUserId: 'account' }),
      user('a-peer', 'A peer', { workspaceGroupId: 'a' }),
      user('b-peer', 'B peer', { workspaceGroupId: 'b' })
    ]);
    TestBed.inject(GroupWorkspaceContextService).accountUserId.set('account');
    const service = TestBed.inject(LocalGameService);
    vi.spyOn(service as any, 'waitForRouteDelay').mockResolvedValue(undefined);
    vi.spyOn(TestBed.inject(LocalActivityMembersRepository), 'queryGameSocialCards').mockReturnValue([
      { id: 'a-card', userId: 'a-peer', bridgeUserId: 'a-self', socialContext: 'friends-in-common' },
      { id: 'b-card', userId: 'b-peer', bridgeUserId: 'a-self', socialContext: 'friends-in-common' }
    ]);
    const result = await service.queryUserGameCardsByFilter({ userId: 'a-self', mode: 'friends-in-common' });
    expect(result.cards?.socialCards?.map(card => card.id)).toEqual(['a-card']);
    expect(result.cards?.filterCount).toBe(1);
  });

  it('returns member and admin selector users alphabetically by display name', () => {
    seedUsers([
      user('zoe', 'Zoe', { affinity: 100 }),
      user('ava', 'ava', { affinity: 1 }),
      user('mia', 'Mia', { affinity: 50 }),
      user('admin-demo-zoe', 'Zoe Admin', { admin: true, affinity: 100 }),
      user('admin-demo-ava', 'ava Admin', { admin: true, affinity: 1 })
    ]);

    expect(repository.queryAvailableDemoUsers('member').map(item => item.id))
      .toEqual(['ava', 'mia', 'zoe']);
    expect(repository.queryAvailableDemoUsers('admin').map(item => item.id))
      .toEqual(['admin-demo-ava', 'admin-demo-zoe']);
  });

  it('requires the explicit operator flag for the operator selector', () => {
    seedUsers([
      user('operator-explicit', 'Explicit Operator', {
        operator: true,
        hostTier: ''
      }),
      user('operator-presentation-only', 'Presentation Only', {
        hostTier: 'Operator'
      }),
      user('regular-member', 'Regular Member')
    ]);

    expect(repository.queryAvailableDemoUsers('operator').map(item => item.id))
      .toEqual(['operator-explicit']);
    expect(repository.queryAvailableDemoUsers('member').map(item => item.id))
      .toEqual(['operator-presentation-only', 'regular-member']);
  });

  function seedUsers(users: WorkspaceUserRecord[]): void {
    memoryDb.write(state => ({
      ...state,
      [USERS_TABLE_NAME]: {
        byId: Object.fromEntries(users.map(item => [item.id, item])),
        ids: users.map(item => item.id)
      }
    }));
  }

  function user(id: string, name: string, overrides: Partial<WorkspaceUserRecord> = {}): WorkspaceUserRecord {
    return {
      id,
      name,
      age: 30,
      birthday: '',
      city: 'Budapest',
      height: '',
      physique: '',
      languages: [],
      horoscope: '',
      initials: name
        .split(/\s+/)
        .map(part => part[0] ?? '')
        .join('')
        .slice(0, 2)
        .toUpperCase(),
      gender: 'woman',
      statusText: '',
      hostTier: '',
      traitLabel: '',
      completion: 100,
      profileFormVersion: 1,
      headline: '',
      about: '',
      affinity: 0,
      images: [],
      profileStatus: 'public',
      activities: {
        game: 0,
        chats: 0,
        invitations: 0,
        events: 0,
        hosting: 0
      },
      ...overrides
    };
  }
});
