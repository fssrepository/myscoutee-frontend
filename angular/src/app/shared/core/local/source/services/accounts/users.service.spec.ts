import { WorkspaceLocalUsersService } from './workspace-users.service';
import { LocalCountryPartitionsRepository } from '@fssrepository/myscoutee-base/app/shared/core/local/source/repositories/platform/country-partitions.repository';
import { UserDto } from '../../../../contracts/accounts/workspace-user.interface';

describe('Local profile-load location flush', () => {
  afterEach(() => vi.restoreAllMocks());
  function fixture() {
    const account = { id: 'account', activeWorkspaceGroupId: 'group-a' };
    const member = { id: 'group-profile', accountUserId: 'account' };
    const records = new Map<string, any>([['account', account], ['group-profile', member]]);
    const repository = {
      whenReady: vi.fn().mockResolvedValue(undefined), queryUserById: (id: string) => records.get(id),
      upsertUser: vi.fn((user: any) => { records.set(user.id, user); return user; }), flushToIndexedDb: vi.fn().mockResolvedValue(undefined),
      selectWorkspace: vi.fn().mockResolvedValue(undefined)
    };
    const service = Object.assign(Object.create(WorkspaceLocalUsersService.prototype), {
      usersRepository: repository, waitForRouteDelay: vi.fn().mockResolvedValue(undefined),
      countryPartitionsRepository: new LocalCountryPartitionsRepository(),
      groups: { resolveWorkspace: vi.fn().mockResolvedValue({ profile: member, accountProfile: { ...account },
        workspace: { groupId: 'group-a', profileId: 'group-profile' } }) },
      readUserById: async (id: string) => ({ user: records.get(id) }),
      roleNotifications: { memberJoined: vi.fn() }, clearRealtimeState: vi.fn(),
      profileExperiencesRepository: { queryUserExperienceRecords: () => [], replaceUserExperienceRecords: vi.fn() }
    });
    return { service, repository, records };
  }
  it.each([[0, 'country:de'], [1, 'country:es'], [2, 'country:gb'], [3, 'country:hu']])(
    'assigns a new offline user a supported partition for random value %s', (value, partitionKey) => {
      const { service } = fixture();
      const random = vi.spyOn(globalThis.crypto, 'getRandomValues').mockImplementation(sample => {
        (sample as Uint32Array)[0] = Number(value);
        return sample;
      });
      const saved = service.upsertUser({ ...new UserDto(), id: 'new-offline-account' });
      expect(saved.partitionKey).toBe(partitionKey);
      expect(saved.locationCoordinates).toBeDefined();
      service.upsertUser({ ...saved, name: 'Edited' });
      expect(random).toHaveBeenCalledOnce();
    });
  it('accepts valid offline coordinates without geographic boundary checks', async () => {
    const { service } = fixture();
    await expect(service.checkLocationEligibility({ latitude: 30.2672, longitude: -97.7431 }))
      .resolves.toMatchObject({ eligible: true, securityGateEnabled: false, locationRequired: false });
  });
  it('persists both account and selected profile before acknowledging the initial coordinates', async () => {
    const { service, repository, records } = fixture();
    const location = { latitude: 47, longitude: 19 };
    const result = await service.loadProfileExtById('account', undefined, undefined, location);
    expect(repository.flushToIndexedDb).toHaveBeenCalledOnce();
    expect(records.get('account').locationCoordinates).toEqual(location);
    expect(result.accountProfile.locationCoordinates).toEqual(location);
    expect(result.profileExt.profile.locationCoordinates).toEqual(location);
    expect(repository.selectWorkspace).not.toHaveBeenCalled();
  });
  it('finishes profile persistence while the emulated response is still pending', async () => {
    const { service, repository } = fixture();
    let releaseDelay!: () => void;
    service.waitForRouteDelay = vi.fn(() => new Promise<void>(resolve => { releaseDelay = resolve; }));
    let completed = false;
    const pending = service.loadProfileExtById('account', undefined, 'group-a', { latitude: 47, longitude: 19 })
      .then(() => { completed = true; });
    await vi.waitFor(() => expect(repository.selectWorkspace).toHaveBeenCalledWith('account', 'group-a'));
    expect(repository.flushToIndexedDb).toHaveBeenCalledOnce();
    expect(completed).toBe(false);
    releaseDelay();
    await pending;
    expect(completed).toBe(true);
  });

  it('does not rewrite location during a restored profile read', async () => {
    const { service, repository } = fixture();
    await service.loadProfileExtById('account');
    expect(repository.upsertUser).not.toHaveBeenCalled();
    expect(repository.flushToIndexedDb).not.toHaveBeenCalled();
  });
  it('does not return success if the IndexedDB flush fails', async () => {
    const { service, repository } = fixture();
    repository.flushToIndexedDb.mockRejectedValue(new Error('storage unavailable'));
    await expect(service.loadProfileExtById('account', undefined, undefined, { latitude: 47, longitude: 19 }))
      .rejects.toThrow('storage unavailable');
  });

  it('rejects a malformed pending point and returns the last accepted profile', async () => {
    const { service, repository, records } = fixture();
    const accepted = { latitude: 47.4979, longitude: 19.0402 };
    records.get('account').locationCoordinates = accepted;
    records.get('group-profile').locationCoordinates = accepted;
    const result = await service.loadProfileExtById('account', undefined, undefined, { latitude: 91, longitude: -97.7431 });
    expect(result.profileExt.profile.locationCoordinates).toEqual(accepted);
    expect(repository.upsertUser).not.toHaveBeenCalled();
    expect(repository.flushToIndexedDb).not.toHaveBeenCalled();
    expect(records.get('account').locationCoordinates).toEqual(accepted);
    expect(records.get('group-profile').locationCoordinates).toEqual(accepted);
  });

  it('rejects a malformed point if there is no previously accepted location', async () => {
    const { service, repository } = fixture();
    await expect(service.loadProfileExtById('account', undefined, 'group-b', { latitude: 91, longitude: -97.7431 }))
      .rejects.toThrow('Unavailable in your country');
    expect(service.groups.resolveWorkspace).not.toHaveBeenCalled();
    expect(repository.upsertUser).not.toHaveBeenCalled();
  });

  it.each(['saveUserProfile', 'saveUserProfileExt'])('validates age before writing through %s', async method => {
    const { service, repository, records } = fixture();
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date(2026, 6, 13, 12));
      const save = (birthday: unknown) => {
        const profile = { ...new UserDto(), id: 'account', birthday, age: 99, profileStatus: 'public' };
        return service[method](method === 'saveUserProfile' ? profile : { profile });
      };
      for (const invalid of [undefined, '', null, 20000101, '2007-02-29', '0000-01-01', '2008-07-14', '2999-01-01']) {
        await expect(save(invalid)).rejects.toThrow('birthday');
      }
      expect(repository.upsertUser).not.toHaveBeenCalled();
      expect(repository.flushToIndexedDb).not.toHaveBeenCalled();
      await expect(save('2008-07-13')).resolves.toMatchObject({ age: 18, profileStatus: 'public' });
      expect(records.get('account').age).toBe(18);
    } finally { vi.useRealTimers(); }
  });

  it.each(['saveUserProfile', 'saveUserProfileExt'])('rejects malformed coordinates through %s before writing', async method => {
    const { service, repository } = fixture();
    const profile = { id: 'account', locationCoordinates: { latitude: 91, longitude: -97.7431 } };
    await expect(service[method](method === 'saveUserProfile' ? profile : { profile }))
      .rejects.toThrow('Unavailable in your country');
    expect(repository.upsertUser).not.toHaveBeenCalled();
    expect(repository.flushToIndexedDb).not.toHaveBeenCalled();
  });
});

describe('Local demo selector location hint', () => {
  it('marks member profiles requiring setup without marking privileged selector roles', async () => {
    const records = [
      { id: 'missing' },
      { id: 'unsupported', locationCoordinates: { latitude: 30.2672, longitude: -97.7431 } },
      { id: 'valid', partitionKey: 'country:hu', locationCoordinates: { latitude: 47.4979, longitude: 19.0402 } }
    ];
    const service = Object.assign(Object.create(WorkspaceLocalUsersService.prototype), {
      waitForRouteDelay: vi.fn().mockResolvedValue(undefined),
      usersRepository: { queryAvailableDemoUsers: () => records, queryDemoBaseGroupTypes: () => new Map() },
      countryPartitionsRepository: new LocalCountryPartitionsRepository()
    });
    expect((await service.queryAvailableDemoUsers('member')).map((user: import('../../../../contracts/accounts/workspace-user.interface').UserSelectorListItemDto) => user.locationRequired)).toEqual([true, true, false]);
    expect((await service.queryAvailableDemoUsers('admin')).map((user: import('../../../../contracts/accounts/workspace-user.interface').UserSelectorListItemDto) => user.locationRequired)).toEqual([false, false, false]);
  });
});
