import { UserImpressionsBuilder } from '../../../../base/builders/accounts/user-impressions.builder';
import { LocalUserRealtimeSnapshotBuilder } from '../../builders/accounts/user-realtime-snapshot.builder';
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

  it('distinguishes missing accounts, missing profiles and accounts without a selected group', async () => {
    const { service, records } = fixture();
    await expect(service.loadProfileExtById()).rejects.toThrow('Account not found');
    records.delete('group-profile');
    await expect(service.loadProfileExtById('account')).rejects.toThrow('Profile not found');
    const account = { id: 'account' };
    records.set('account', account);
    service.groups.resolveWorkspace.mockResolvedValue({ profile: account, workspace: null });
    expect((await service.loadProfileExtById('account', undefined, undefined, { latitude: 47, longitude: 19 }))
      .profileExt.profile.id).toBe('account');
    expect(service.groups.resolveWorkspace).toHaveBeenLastCalledWith('account', null, true);
  });

  it('preserves privileged birthdays, rejects unidentified saves and records referrals only on registration', async () => {
    const { service, records } = fixture();
    service.integrationRepository = { recordRegistration: vi.fn() };
    expect(await service.saveUserProfile({ id: ' ' })).toBeNull();
    expect(await service.saveUserProfileExt({ profile: { id: '' } })).toBeNull();
    records.set('account', { id: 'account', admin: true, birthday: '1980-04-04', age: 46 });
    expect(await service.saveUserProfile({ id: 'account', admin: true, birthday: '' })).toMatchObject({ age: 46 });
    records.set('account', { id: 'account', operator: true, age: 40 });
    expect(await service.saveUserProfile({ id: 'account', operator: true })).toMatchObject({ age: 40 });
    const registration = { profile: { ...new UserDto(), id: 'new', birthday: '1990-04-04' }, experienceEntries: [], affiliateCode: 'a' };
    await service.saveUserProfileExt(registration);
    await service.saveUserProfileExt(registration);
    expect(service.integrationRepository.recordRegistration).toHaveBeenCalledExactlyOnceWith('new', 'a');
  });

  it('notifies moderators only for newly saved feedback with a known author', async () => {
    const { service, records } = fixture();
    const insertFeedbackIfAbsent = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    service.roleNotifications.publish = vi.fn();
    service.adminModerationRepository = { insertFeedbackIfAbsent };
    const feedback = { category: 'ui', subject: 'Layout', details: 'Phone' };
    expect((await service.submitUserFeedback(feedback)).submitted).toBe(false);
    expect((await service.submitUserFeedback({ ...feedback, userId: 'account' })).submitted).toBe(false);
    records.set('account', { id: 'account', images: ['profile.webp'] });
    expect((await service.submitUserFeedback({ ...feedback, userId: 'account' })).submitted).toBe(true);
    const saved = insertFeedbackIfAbsent.mock.calls[1][0];
    expect(saved).toMatchObject({ ...feedback, userImageUrl: 'profile.webp' });
    expect(service.roleNotifications.publish).toHaveBeenCalledExactlyOnceWith('feedback-submitted', saved.id);
  });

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

describe('Local user counters and snapshots', () => {
  const account = 'account';
  const group = 'group-profile';
  const makeUser = (id: string) => Object.assign(new UserDto(), { id, name: id, birthday: '1990-04-04',
    partitionKey: 'country:hu', profileStatus: 'public' as const });
  const fixture = () => {
    const users = new Map<string, any>([[account, makeUser(account)], [group, { ...makeUser(group), accountUserId: account }]]);
    const repository = {
      queryUserById: vi.fn((id: string) => users.get(id)),
      queryAllUsers: () => Array.from(users.values()), queryUserFilterPreferences: vi.fn(),
      upsertUserFilterPreferences: vi.fn(), updateGameSettings: vi.fn(), updateInterfaceMode: vi.fn(),
      isHiddenPeer: (_: string, id: string) => id === 'blocked',
      upsertUser: vi.fn(user => { users.set(user.id, user); return user; }),
      purgeUser: vi.fn((id: string) => users.delete(id)), whenReady: vi.fn(), flushToIndexedDb: vi.fn()
    };
    const read = vi.fn();
    const service = Object.assign(Object.create(WorkspaceLocalUsersService.prototype), {
      usersRepository: repository, realtimeStateByUserId: {}, realtimeCursorByUserId: {}, realtimeLastAdvanceAtByUserId: {},
      waitForRouteDelay: vi.fn(), operatorRegistryRepository: { read },
      assetTicketsRepository: { queryTicketPage: vi.fn().mockResolvedValue({ items: [], total: 0 }) },
      contentModeration: { snapshot: vi.fn().mockReturnValue({ pending: 2 }) }
    }) as WorkspaceLocalUsersService;
    return { users, repository, read, service };
  };

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.removeItem('myscoutee.summary-currency.group-profile');
  });

  it('distinguishes cached members from absent users and scopes filter writes', async () => {
    const { service, repository } = fixture();
    expect(service.peekCachedUsers()).toHaveLength(2);
    expect(service.peekCachedUserById(' ')).toBeNull();
    expect(service.peekCachedUserById('missing')).toBeNull();
    expect(service.peekCachedUserById(' account ')?.name).toBe(account);
    const filters = await service.loadPageFilterPreferences(account, 'event-explore');
    expect(filters).toMatchObject({ friendsOnly: false, openSpotsOnly: false });
    await service.savePageFilterPreferences(account, 'event-explore', filters as never);
    expect(repository.upsertUserFilterPreferences).toHaveBeenCalledWith(account,
      expect.objectContaining({ pageFilters: { 'event-explore': filters } }));
    repository.queryUserFilterPreferences.mockReturnValue({ ageMin: 26, pageFilters: { 'event-explore': filters } });
    expect(await service.loadPageFilterPreferences(account, 'event-explore')).toEqual(filters);
    await service.savePageFilterPreferences(account, 'event-explore', filters as never);
    await service.saveUserFilterPreferences(account, { ageMin: 30 });
    expect(repository.upsertUserFilterPreferences).toHaveBeenLastCalledWith(account, expect.objectContaining({ ageMin: 30 }));
    const settings = { enabled: true, newContacts: false, met: true, excludeAfterSecondMeeting: false };
    await service.saveGameSettings(account, settings);
    await service.saveInterfaceMode(account, 'advanced');
    expect(repository.updateGameSettings).toHaveBeenCalledExactlyOnceWith(account, settings);
    expect(repository.updateInterfaceMode).toHaveBeenCalledExactlyOnceWith(account, 'advanced');
    expect(repository.flushToIndexedDb).toHaveBeenCalledTimes(5);
  });

  it('keeps account inventory separate from group counters and drops blocked followed users', async () => {
    const { service, users, repository, read } = fixture();
    const owner = users.get(account);
    Object.assign(owner, { blockedUserIds: ['blocked'], menuCounters: { groups_hosting: 2 } });
    Object.assign(owner.activities, { tickets: 4, cars: 1, contactRequestsPending: 2, notifications: 5,
      asset: { tickets: 4, cars: 1, supplies: 0, accommodation: 0, carsPending: 1 } });
    const member = users.get(group);
    Object.assign(member, { admin: true, following: { organizerIds: ['visible', 'blocked'], eventCount: 2 },
      feedCounters: { revision: 1, counts: { posts: 3 } }, locationCoordinates: { latitude: 47, longitude: 19 },
      impressions: { host: { peopleMet: 2 } }, devices: [{ deviceId: 'phone', notificationsEnabled: true }],
      paymentTotals: { incoming: { EUR: 4 } } });
    Object.assign(member.activities, {
      game: 3, tickets: 9, chat: { all: 8, group: 7 }, event: { all: 4, active: 3, invitations: 1, hosting: 0 },
      feedbackCounts: { pending: 1, ownEvents: 2 }, asset: { cars: 9 }
    });
    read.mockResolvedValue({ configuration: { payment: {
      credentialConfigured: true, providerId: 'card', availableProviders: [{ id: 'card' }]
    } } });
    localStorage.setItem('myscoutee.summary-currency.group-profile', 'USD');
    expect(await service.queryUserRealtimeLongPoll(' ')).toBeNull();
    expect(await service.queryUserRealtimeLongPoll(group)).toBeNull();
    const loaded = await service.queryUserById(group);
    expect(loaded.counterOverrides).toMatchObject({
      tickets: 4, blockedCount: 1, game: 3, event: { all: 4 }, asset: { all: 1, carsPending: 1 },
      menuCounters: { feed: 3, followed: 2, groups_hosting: 2 }
    });
    repository.queryUserById.mockClear();
    const first = await service.queryUserRealtimeLongPoll(group);
    expect(repository.queryUserById.mock.calls).toEqual([[group], [account]]);
    expect(first).toMatchObject({
      userId: group, cursor: '1', accountCounters: { tickets: 4, game: 0 }, counters: { notifications: 5, game: 3 },
      contentModeration: { pending: 2 }, paymentCardsAvailable: true, paymentSummaryCurrency: 'USD',
      following: { organizerIds: ['visible'] }, locationCoordinates: member.locationCoordinates,
      offlineTicketSnapshot: { items: [], total: 0 }
    });
    expect(first?.notificationDevices).toEqual([{ deviceId: 'phone', notificationsEnabled: true }]);
    expect(first?.paymentTotals?.incoming).toEqual({ EUR: 4 });
    const now = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(now);
    expect((await service.queryUserRealtimeLongPoll(group, '1'))?.cursor).toBe('1');
    member.impressions = { host: { peopleMet: 3 }, member: { totalEvents: 1 } };
    vi.mocked(Date.now).mockReturnValue(now + 31_000);
    expect(await service.queryUserRealtimeLongPoll(group, '1')).toMatchObject({
      cursor: '2', counters: { impressionsHostChanged: true, impressionsMemberChanged: true }
    });
    expect((await service.queryUserRealtimeLongPoll(group, 'bad'))?.cursor).toBe('1');
  });

  it('normalizes replacements and deltas while keeping untouched values and detached snapshots', async () => {
    const { service, repository } = fixture();
    expect(await service.patchUserActivityCounters(' ', {})).toBeNull();
    expect(await service.patchUserActivityCounterDeltas('unknown', {})).toBeNull();
    const initial = await service.patchUserActivityCounters(account, {
      game: 4.9, chats: Number.NaN, event: { all: 4, hosting: 1 }, asset: { tickets: 3 },
      feedbackCounts: { pending: 2 }, chat: { event: 3 }, menuCounters: { feed: 4 }
    });
    expect(initial?.activities).toMatchObject({ game: 4, chats: 0, event: { all: 4 }, asset: { tickets: 3 } });
    const updated = await service.patchUserActivityCounterDeltas(account, {
      game: -8, event: { all: 1, hosting: -3 }, asset: { tickets: -1 }, chat: { event: 3 },
      feedbackCounts: { pending: 1 }
    });
    expect(updated?.activities).toMatchObject({ game: 0, event: { all: 5, hosting: 0 }, asset: { tickets: 2 },
      chat: { event: 6 }, feedbackCounts: { pending: 3 } });
    expect(initial?.activities.event?.all).toBe(4);
    await service.patchUserActivityCounters(account, { notifications: 4 });
    expect(repository.flushToIndexedDb).toHaveBeenCalledTimes(3);
  });

  it('handles sparse records and unprimed or missing notification snapshots', async () => {
    const { service, users } = fixture();
    service.syncRealtimeNotificationCount(' ', 4);
    service.syncRealtimeNotificationCount('unknown', 3);
    users.set('invalid', makeUser(' '));
    await service.queryUserById('invalid');
    const record = users.get(account);
    record.activities = { events: Number.NaN };
    record.paymentTotals = { outgoing: {}, all: {} };
    await service.queryUserById(account);
    const snapshot = await service.queryUserRealtimeLongPoll(account, '8');
    expect(snapshot).toMatchObject({ cursor: '9', paymentSummaryCurrency: 'EUR', accountCounters: null,
      counters: { events: 0 }, locationCoordinates: null });
    service.syncRealtimeNotificationCount(account, Number.NaN);
    service.syncRealtimeNotificationCount(account, 4.9);
    users.delete(account);
    expect(await service.queryUserRealtimeLongPoll(account, '9')).toMatchObject({ counters: { notifications: 4 } });
  });

  it('keeps the previous status until the purge window expires', async () => {
    const { service, users, repository } = fixture();
    await service.deleteUser({ userId: 'missing' });
    await service.deleteUser({ userId: account });
    await service.deleteUser({ userId: account });
    const row = users.get(account);
    expect(row.previousProfileStatus).toBe('public');
    delete row.previousProfileStatus;
    await service.deleteUser({ userId: account });
    const deleted = users.get(account);
    delete deleted.deletedAtIso;
    expect((await service.queryUserById(account)).user?.profileStatus).toBe('deleted');
    deleted.deletedAtIso = new Date().toISOString();
    expect((await service.queryUserById(account)).user?.profileStatus).toBe('deleted');
    deleted.deletedAtIso = '2000-01-01T00:00:00Z';
    expect((await service.queryUserById(account)).user).toBeNull();
    expect(repository.purgeUser).toHaveBeenCalledExactlyOnceWith(account);
    expect(await service.queryUserRealtimeLongPoll(account)).toBeNull();
  });
});

describe('Profile impression data', () => {
  it('ignores empty sections and accepts earned traits, badges or a positive metric', () => {
    const visible = UserImpressionsBuilder.hasImpressionsSectionData;
    expect(visible(undefined)).toBe(false);
    expect(visible({ peopleMet: 0, categoryBadges: [' '] })).toBe(false);
    expect(visible({ personalityTraits: [{ percent: 5 }, { id: 'a', percent: 0 }] as never })).toBe(false);
    expect(visible({ totalEvents: 1 })).toBe(true);
    expect(visible({ personalityBadges: ['kind'] })).toBe(true);
    expect(visible({ personalityTraits: [{ label: 'kind', evidenceCount: 2 }] as never })).toBe(true);
    expect(visible({ personalityTraits: [{ id: 'kind', label: 'Kind', percent: 1 }] })).toBe(true);
  });

  it('copies payment totals and badges without sharing arrays with the persisted profile', () => {
    const user = new UserDto();
    user.paymentTotals = { all: { EUR: 4 }, incoming: { EUR: 4 }, outgoing: {} };
    user.impressions = { host: { personalityBadges: ['kind'], categoryBadges: ['host'] } };
    const snapshot = LocalUserRealtimeSnapshotBuilder.buildInitialState(user).snapshot;
    expect(snapshot.paymentTotals).toEqual(user.paymentTotals);
    expect(snapshot.paymentTotals?.all).not.toBe(user.paymentTotals.all);
    expect(snapshot.impressions.host?.categoryBadges).toEqual(['host']);
    expect(snapshot.impressions.host?.categoryBadges).not.toBe(user.impressions.host!.categoryBadges);
    user.paymentTotals = {} as never;
    expect(LocalUserRealtimeSnapshotBuilder.buildInitialState(user).snapshot.paymentTotals).toEqual({
      incoming: {}, outgoing: {}, all: {}
    });
  });
});
