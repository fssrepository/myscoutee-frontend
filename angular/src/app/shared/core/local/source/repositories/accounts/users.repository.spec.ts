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
