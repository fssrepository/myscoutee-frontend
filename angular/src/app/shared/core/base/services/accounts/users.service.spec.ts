import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { SessionService, type AppSession } from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/session.service';
import { TicketOfflineCacheService } from '../platform/ticket-offline-cache.service';
import { AppRuntimeStore } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/app/app-runtime.store';
import { LOCAL_ADAPTER, TRANSPORT_ADAPTERS } from '../../product-adapters';
import { ActivityStore } from '../../../../ui/context/stores/activity/activity.store';
import { WorkspaceUserProfileStore } from '../../../../ui/context/stores/profile/workspace-user-profile.store';
import { GroupWorkspaceContextService } from '../groups/group-workspace-context.service';
import { UserDto } from '../../../contracts/accounts/workspace-user.interface';
import { AffiliateReferralService } from '../integrations/affiliate-referral.service';
import { WorkspaceUsersService } from './workspace-users.service';
import { APP_STORAGE_KEYS } from '@fssrepository/myscoutee-base/app/shared/core/common/storage-scope';
import { WorkspaceLocationService } from './workspace-location.service';

// Exercise the real session identity and avatar-preview update through the profile loader.
describe('Profile loads within a Firebase session', () => {
  const account: AppSession = { kind: 'authenticated', accessToken: 'app-token', expiresAt: '2099-07-29T12:00:00Z', sessionId: 'login-a', profile: {
    id: 'member', name: 'Member', initials: 'M', email: 'member@example.test'
  } } as AppSession;
  const profile = { id: 'member', profileStatus: 'active', activities: {} };
  beforeEach(() => {
    localStorage.setItem(APP_STORAGE_KEYS.session, JSON.stringify(account));
    TestBed.configureTestingModule({ providers: [SessionService,
      { provide: TicketOfflineCacheService, useValue: { activateUser: vi.fn(), clearUser: vi.fn().mockResolvedValue(undefined) } }
    ] });
  });
  afterEach(() => { localStorage.clear(); TestBed.resetTestingModule(); vi.unstubAllGlobals(); });

  function fixture() {
    const session = TestBed.inject(SessionService);
    const adapter = { queryUserById: vi.fn(), loadProfileExtById: vi.fn() };
    const service = Object.assign(Object.create(WorkspaceUsersService.prototype), {
      session, profileExtLoadSession: signal(null), workspace: { revision: signal(0), switching: signal(false), accountUserId: signal('member'), active: signal(null) },
      location: { pendingLoginCoordinates: vi.fn().mockReturnValue(null), confirmLoginCoordinates: vi.fn() },
      isLocalRouteEnabled: () => false, runtimeStore: { setStatus: vi.fn() },
      counterOverrideSignature: () => '', counterOverridesChangedSince: () => false,
      userProfileStore: { getActiveUserId: () => 'member', setUserProfile: vi.fn(), setActiveUserId: vi.fn(),
        clearUserFilterPreferences: vi.fn(), setProfileExt: vi.fn(), getProfileExt: () => null },
      activityStore: { clearUserCounterOverrides: vi.fn() }
    });
    Object.defineProperty(service, 'userService', { value: adapter });
    return { session, adapter, service };
  }

  it.each([true, false])('finishes avatar data loading with cached coordinates (%s) without native location calls', async saved => {
    const { adapter, service } = fixture();
    const coordinates = { latitude: 47, longitude: 19 };
    service.location = Object.assign(Object.create(WorkspaceLocationService.prototype), {
      pendingLoginByAccount: new Map(saved ? [['member', coordinates]] : []),
      locationCacheWrites: new Map(), legacyLocationCacheCleared: true
    });
    const query = vi.fn(() => new Promise<PermissionStatus>(() => {}));
    const getCurrentPosition = vi.fn(), watchPosition = vi.fn();
    vi.stubGlobal('navigator', { permissions: { query }, geolocation: { getCurrentPosition, watchPosition } });
    adapter.loadProfileExtById.mockResolvedValue({ profileExt: { profile, experienceEntries: [] } });
    expect(await service.loadProfileExtById()).not.toBeNull();
    expect(adapter.loadProfileExtById).toHaveBeenCalledExactlyOnceWith(
      undefined, undefined, undefined, saved ? coordinates : undefined);
    expect(service.runtimeStore.setStatus).toHaveBeenLastCalledWith('user-profile-ext', 'success');
    expect(query).not.toHaveBeenCalled();
    expect(getCurrentPosition).not.toHaveBeenCalled();
    expect(watchPosition).not.toHaveBeenCalled();
  });

  it.each(['authenticated', 'demo'])('never requests another member through /auth/me in a %s session', async kind => {
    const { session, adapter, service } = fixture();
    if (kind === 'demo') (session as any).sessionRef.set({ kind, userId: 'member', sessionId: 'demo' });
    const cached = vi.fn().mockReturnValue(null);
    service.userProfileStore.getUserProfile = cached;
    const users = Array.from({ length: 300 }, (_, i) => 'other-' + i);
    await service.warmCachedUsers(users);
    expect(adapter.queryUserById).not.toHaveBeenCalled();
    users.push(' member ', 'member');
    adapter.queryUserById.mockResolvedValue({ user: { id: 'member' } });
    await service.warmCachedUsers(users);
    expect(adapter.queryUserById.mock.calls).toEqual([['member', undefined]]);
    cached.mockReturnValueOnce({ id: 'member' });
    await service.warmCachedUsers(users);
    Object.assign(adapter, { peekCachedUserById: vi.fn().mockReturnValue({ id: 'member' }) });
    await service.warmCachedUsers(users);
    service.userProfileStore.getActiveUserId = () => ' ';
    await service.warmCachedUsers(users);
    expect(adapter.queryUserById).toHaveBeenCalledTimes(1);
    service.userProfileStore.getActiveUserId = () => 'new';
    service.loadUserById = vi.fn().mockRejectedValue(new Error('offline'));
    Object.assign(adapter, { peekCachedUserById: () => null });
    await service.warmCachedUsers(['new']);
    expect(service.loadUserById).toHaveBeenCalledWith('new');
  });

  it.each([true, false])('deduplicates resolvable IDs and tolerates a failed lookup (local=%s)', async local => {
    const { service, session } = fixture();
    service.isLocalRouteEnabled = () => local;
    if (!local) (session as any).sessionRef.set(null);
    service.peekCachedUserById = (id: string) => id === 'cached';
    let active = 0;
    let peak = 0;
    service.loadUserById = vi.fn(async (id: string) => {
      peak = Math.max(peak, ++active);
      await Promise.resolve();
      active--;
      if (id === 'first') throw new Error('offline');
    });
    await service.warmCachedUsers(['first', ' first ', ' ', 'cached', 'second']);
    expect(service.loadUserById.mock.calls).toEqual([['first'], ['second']]);
    if (!local) expect(peak).toBe(1);
  });

  it('uses the stored demo location even when visitor login coordinates remain cached', async () => {
    const { session, adapter, service } = fixture();
    (session as any).sessionRef.set({ kind: 'demo', userId: 'member', sessionId: 'demo-a' });
    service.location.pendingLoginCoordinates.mockResolvedValue({ latitude: 30.2672, longitude: -97.7431 });
    adapter.loadProfileExtById.mockResolvedValue({ profileExt: { profile, experienceEntries: [] } });
    expect(await service.loadProfileExtById('member')).not.toBeNull();
    expect(service.location.pendingLoginCoordinates).not.toHaveBeenCalled();
    expect(service.location.confirmLoginCoordinates).not.toHaveBeenCalled();
    expect(adapter.loadProfileExtById).toHaveBeenCalledWith('member', undefined, undefined, undefined);
  });

  it('passes the landing workspace to avatar hydration once, without starting a load at selection', async () => {
    const { adapter, service } = fixture();
    adapter.loadProfileExtById.mockResolvedValue({ profileExt: { profile, experienceEntries: [] } });
    service.stageInitialWorkspace('base-work');
    expect(adapter.loadProfileExtById).not.toHaveBeenCalled();
    await service.loadProfileExtById('member');
    expect(adapter.loadProfileExtById).toHaveBeenLastCalledWith('member', undefined, 'base-work', undefined);
    await service.loadProfileExtById('member');
    expect(adapter.loadProfileExtById).toHaveBeenLastCalledWith('member', undefined, undefined, undefined);
  });

  it('retains initial workspace selection after a failed hydration', async () => {
    const { adapter, service } = fixture();
    service.isTimeoutError = () => false;
    adapter.loadProfileExtById.mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ profileExt: { profile, experienceEntries: [] } });
    service.stageInitialWorkspace(null);
    expect(await service.loadProfileExtById('member')).toBeNull();
    await service.loadProfileExtById('member');
    expect(adapter.loadProfileExtById).toHaveBeenLastCalledWith('member', undefined, null, undefined);
  });

  it('does not carry an initial workspace into a different session or override an explicit selection', async () => {
    const { session, adapter, service } = fixture();
    adapter.loadProfileExtById.mockResolvedValue({ profileExt: { profile, experienceEntries: [] } });
    service.stageInitialWorkspace('base-work');
    (session as any).sessionRef.set({ ...account, sessionId: 'login-b' });
    await service.loadProfileExtById('member');
    expect(adapter.loadProfileExtById).toHaveBeenLastCalledWith('member', undefined, undefined, undefined);
    service.stageInitialWorkspace('base-work');
    await service.loadProfileExtById('member', undefined, 'explicit-group');
    expect(adapter.loadProfileExtById).toHaveBeenLastCalledWith('member', undefined, 'explicit-group', undefined);
  });

  it('accepts the very first user response when its adapter refreshes the avatar', async () => {
    const { session, adapter, service } = fixture();
    const old = session.currentSession();
    adapter.queryUserById.mockImplementation(async () => {
      session.setSessionAvatarPreview('login-a', 'https://example.test/avatar.jpg');
      return { user: profile };
    });
    expect(await service.loadUserById()).toEqual(profile);
    expect(session.currentSession()).not.toBe(old);
    expect(service.userProfileStore.setActiveUserId).toHaveBeenCalledWith('member');
  });

  it('releases the workspace when reading pending coordinates fails and ignores a replaced login', async () => {
    const { service, adapter, session } = fixture();
    service.location.pendingLoginCoordinates.mockRejectedValueOnce(new Error('storage unavailable'));
    expect(await service.loadProfileExtById()).toBeNull();
    expect(service.workspace.switching()).toBe(false);
    expect(service.runtimeStore.setStatus).toHaveBeenLastCalledWith('user-profile-ext', 'error', 'Unable to load user profile.');
    const pending = service.loadProfileExtById();
    (session as any).sessionRef.set(null);
    expect(await pending).toBeNull();
    expect(adapter.loadProfileExtById).not.toHaveBeenCalled();
    expect(service.workspace.switching()).toBe(false);
  });

  it('flushes a staged location once and releases the selector after an avatar refresh', async () => {
    const { session, adapter, service } = fixture();
    const coordinates = { latitude: 47, longitude: 19 };
    service.location.pendingLoginCoordinates.mockReturnValue(coordinates);
    adapter.loadProfileExtById.mockImplementation(async () => {
      session.setSessionAvatarPreview('login-a', 'https://example.test/avatar.jpg');
      return { profileExt: { profile, experienceEntries: [] } };
    });
    expect(await service.loadProfileExtById()).not.toBeNull();
    expect(adapter.loadProfileExtById).toHaveBeenCalledWith(undefined, undefined, undefined, coordinates);
    expect(service.location.confirmLoginCoordinates).toHaveBeenCalledWith('member', coordinates);
    expect(service.workspace.switching()).toBe(false);
  });

  it('retains staged location on failure and retries it on the next load', async () => {
    const { adapter, service } = fixture();
    service.isTimeoutError = () => false;
    const coordinates = { latitude: 47, longitude: 19 };
    service.location.pendingLoginCoordinates.mockReturnValue(coordinates);
    adapter.loadProfileExtById.mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ profileExt: { profile, experienceEntries: [] } });
    expect(await service.loadProfileExtById()).toBeNull();
    expect(service.location.confirmLoginCoordinates).not.toHaveBeenCalled();
    expect(service.workspace.switching()).toBe(false);
    expect(await service.loadProfileExtById()).not.toBeNull();
    expect(service.location.confirmLoginCoordinates).toHaveBeenCalledOnce();
  });

  it('discards the profile if the session changes while the encrypted location is acknowledged', async () => {
    const { session, adapter, service } = fixture();
    service.location.pendingLoginCoordinates.mockResolvedValue({ latitude: 47, longitude: 19 });
    service.location.confirmLoginCoordinates.mockImplementation(async () => {
      (session as any).sessionRef.set({ ...account, sessionId: 'login-b' });
    });
    adapter.loadProfileExtById.mockResolvedValue({ profileExt: { profile, experienceEntries: [] } });
    expect(await service.loadProfileExtById()).toBeNull();
    expect(service.userProfileStore.setProfileExt).not.toHaveBeenCalled();
    expect(service.workspace.switching()).toBe(false);
  });

  it('discards an old response after a real session change and still releases the selector', async () => {
    const { session, adapter, service } = fixture();
    adapter.loadProfileExtById.mockImplementation(async () => {
      (session as any).sessionRef.set({ ...account, sessionId: 'login-b' });
      return { profileExt: { profile, experienceEntries: [] } };
    });
    expect(await service.loadProfileExtById()).toBeNull();
    expect(service.userProfileStore.setProfileExt).not.toHaveBeenCalled();
    expect(service.workspace.switching()).toBe(false);
  });
});

describe('Group-profile polling keeps account counters separate', () => {
  function fixture() {
    const accountId = signal('account');
    const activeId = signal('group-profile');
    let finish!: (snapshot: unknown) => void;
    const adapter = { queryUserRealtimeLongPoll: vi.fn(() => new Promise(resolve => { finish = resolve; })) };
    const token = { userId: 'account', revision: 3 };
    const activity = { captureUserCounterSyncToken: vi.fn(() => token), applyRealtimeCounterOverrides: vi.fn() };
    const service = Object.assign(Object.create(WorkspaceUsersService.prototype), {
      workspace: { accountUserId: accountId }, userProfileStore: { activeUserId: activeId },
      activityStore: activity, offlineCache: { writeTicketPage: vi.fn() }
    });
    Object.defineProperty(service, 'userService', { value: adapter });
    return { service, activity, accountId, activeId, token, complete: () => finish({ userId: 'group-profile',
      counters: { game: 2 }, accountCounters: { game: 8, cars: 3 } }) };
  }
  it('applies the account snapshot through the existing revision guard without overwriting the group profile', async () => {
    const f = fixture(); const pending = f.service.pollUserRealtimeSnapshot('group-profile'); f.complete();
    await pending;
    expect(f.activity.applyRealtimeCounterOverrides).toHaveBeenCalledExactlyOnceWith(f.token, { game: 8, cars: 3 });
  });
  it.each(['account', 'profile'])('ignores an old account snapshot after changing %s', async kind => {
    const f = fixture(); const pending = f.service.pollUserRealtimeSnapshot('group-profile');
    (kind === 'account' ? f.accountId : f.activeId).set('other'); f.complete(); await pending;
    expect(f.activity.applyRealtimeCounterOverrides).not.toHaveBeenCalled();
  });
});


describe('Profile save reuses the approved Login coordinates without GPS', () => {
  afterEach(() => vi.unstubAllGlobals());

  function fixture() {
    let identity = 'login';
    const point = { latitude: 47, longitude: 19 };
    const session = { identity: () => identity,
      currentSession: () => ({ kind: 'authenticated', profile: { id: 'firebase-account' } }) };
    const native = vi.fn(() => new Promise(() => {}));
    vi.stubGlobal('navigator', { permissions: { query: native }, geolocation: { getCurrentPosition: native, watchPosition: native } });
    const pendingLoginCoordinates = vi.fn().mockResolvedValue(point);
    const savedProfiles = { getUserProfile: () => null, setProfileExt: vi.fn(), setUserProfile: vi.fn(), emitProfileSaved: vi.fn() };
    const adapter = { saveUserProfileExt: vi.fn(async request => request.profile), saveUserProfile: vi.fn(async user => user) };
    const service = Object.assign(Object.create(WorkspaceUsersService.prototype), {
      session, sessionService: session, location: { pendingLoginCoordinates },
      userProfileStore: savedProfiles, profiles: savedProfiles, runtimeStore: { setStatus: vi.fn() },
      affiliateReferral: { pending: () => null, clear: vi.fn() }, isTimeoutError: () => false
    });
    Object.defineProperty(service, 'userService', { value: adapter });
    const user = { id: 'new-profile', profileStatus: 'public' };
    return { service, session, point, native, user, adapter, pendingLoginCoordinates,
      switchAccount: () => { identity = 'different-login'; } };
  }

  it.each(['saveUserProfile', 'saveUserProfileExt'] as const)('keeps the confirmed profile if %s fails', async method => {
    const f = fixture();
    f.adapter[method].mockRejectedValue(new Error('Invalid birthday'));
    expect(await f.service[method](method === 'saveUserProfile' ? f.user : { profile: f.user })).toBeNull();
    expect(f.service.userProfileStore.setUserProfile).not.toHaveBeenCalled();
    expect(f.service.userProfileStore.setProfileExt).not.toHaveBeenCalled();
    expect(f.service.userProfileStore.emitProfileSaved).not.toHaveBeenCalled();
  });

  it('sends the checked coordinates in the profile request without waiting for native APIs', async () => {
    const f = fixture(), user = f.user;
    const saved = await f.service.saveUserProfileExt({ profile: user, experienceEntries: [] });
    expect(saved.locationCoordinates).toEqual(f.point);
    expect(f.pendingLoginCoordinates).toHaveBeenCalledExactlyOnceWith('firebase-account');
    expect(f.native).not.toHaveBeenCalled();
    expect(user).not.toHaveProperty('locationCoordinates');
  });

  it('preserves the existing profile coordinates', async () => {
    const f = fixture(), user = { ...f.user, locationCoordinates: { latitude: 48, longitude: 20 } };
    const saved = await f.service.saveUserProfileExt({ profile: user, experienceEntries: [] });
    expect(saved.locationCoordinates).toEqual(user.locationCoordinates);
    expect(f.pendingLoginCoordinates).not.toHaveBeenCalled();
    expect(f.native).not.toHaveBeenCalled();
  });

  it('does not request GPS when no pending coordinates exist', async () => {
    const f = fixture(), user = f.user;
    f.pendingLoginCoordinates.mockResolvedValue(null);
    const saved = await f.service.saveUserProfileExt({ profile: user, experienceEntries: [] });
    expect(saved).not.toHaveProperty('locationCoordinates');
    expect(f.native).not.toHaveBeenCalled();
  });

  it('does not send an old registration through a replacement session', async () => {
    const f = fixture(), user = f.user;
    f.pendingLoginCoordinates.mockImplementation(async () => { f.switchAccount(); return f.point; });
    expect(await f.service.saveUserProfileExt({ profile: user, experienceEntries: [] })).toBeNull();
    expect(f.adapter.saveUserProfileExt).not.toHaveBeenCalled();
    expect(f.adapter.saveUserProfile).not.toHaveBeenCalled();
  });
});

describe('Workspace profile transport and state', () => {
  const identity = signal('session-a');
  const adapter = {
    queryUserById: vi.fn(), loadProfileExtById: vi.fn(), queryAvailableDemoUsers: vi.fn(), prepareUserSession: vi.fn(),
    peekCachedUsers: vi.fn(), peekCachedUserById: vi.fn(), queryUserRealtimeLongPoll: vi.fn(),
    saveInterfaceMode: vi.fn(), saveGameSettings: vi.fn(), saveUserProfile: vi.fn(), saveUserProfileExt: vi.fn(),
    submitUserFeedback: vi.fn(), submitReportUser: vi.fn(), deleteUser: vi.fn(), saveUserFilterPreferences: vi.fn(),
    loadPageFilterPreferences: vi.fn(), savePageFilterPreferences: vi.fn(), patchUserActivityCounters: vi.fn(),
    patchUserActivityCounterDeltas: vi.fn(), claimPartnerInvite: vi.fn()
  };
  const localInvite = vi.fn();
  const writeTicketPage = vi.fn();
  const member = (id = 'viewer') => Object.assign(new UserDto(), {
    id, name: id, profileStatus: 'public' as const, locationCoordinates: { latitude: 47, longitude: 19 }
  });
  let service: WorkspaceUsersService;
  let workspace: GroupWorkspaceContextService;
  let profiles: WorkspaceUserProfileStore;
  let activity: ActivityStore;
  let runtime: AppRuntimeStore;
  let local = false;
  beforeEach(() => {
    local = false;
    identity.set('session-a');
    vi.resetAllMocks();
    TestBed.configureTestingModule({ providers: [
      { provide: TRANSPORT_ADAPTERS, useValue: {
        reference: (key: string) => key === LOCAL_ADAPTER.INTEGRATION ? { claimExternalInvite: localInvite } : adapter,
        get: async () => adapter
      } },
      { provide: SessionService, useValue: { identity, currentSession: () => null, activeUserId: () => 'viewer' } },
      { provide: TicketOfflineCacheService, useValue: { writeTicketPage } },
      { provide: AffiliateReferralService, useValue: { pending: () => null, clear: vi.fn() } },
      { provide: WorkspaceLocationService, useValue: {} }
    ] });
    service = TestBed.inject(WorkspaceUsersService);
    vi.spyOn(service as any, 'resolveRouteMode').mockImplementation(() => local ? 'local' : 'http');
    workspace = TestBed.inject(GroupWorkspaceContextService);
    profiles = TestBed.inject(WorkspaceUserProfileStore);
    activity = TestBed.inject(ActivityStore);
    runtime = TestBed.inject(AppRuntimeStore);
  });
  afterEach(() => { vi.restoreAllMocks(); TestBed.resetTestingModule(); });

  it('resolves cached profiles by ID without listing or mutating the adapter records', () => {
    const current = member();
    const other = member('other');
    profiles.setActiveUserProfile(current);
    adapter.peekCachedUsers.mockReturnValue([member(''), { ...current, name: 'stale' }, other]);
    adapter.peekCachedUserById.mockReturnValueOnce(other).mockReturnValueOnce(null);
    expect(service.peekCachedUserById(' ')).toBeNull();
    const first = service.peekCachedUserById(' viewer ')!;
    first.locationCoordinates!.latitude = 0;
    expect(profiles.activeUserProfile()?.locationCoordinates?.latitude).toBe(47);
    expect(adapter.peekCachedUserById).not.toHaveBeenCalled();
    service.peekCachedUserById(' other ')!.images!.push('edited');
    expect(other.images).toEqual([]);
    expect(service.peekCachedUserById('unknown')).toBeNull();
    expect(adapter.peekCachedUsers).not.toHaveBeenCalled();
    expect(service.peekCachedUsers().map(user => user.name)).toEqual(['viewer', 'other']);
  });

  it('prepares the requested demo identity and tries the local invitation before server claims', async () => {
    adapter.queryAvailableDemoUsers.mockResolvedValue([{ id: 'm' }]);
    expect(await service.loadAvailableDemoUsers()).toEqual([{ id: 'm' }]);
    expect(adapter.queryAvailableDemoUsers).toHaveBeenCalledWith('member');
    const progress = vi.fn();
    await service.prepareDemoUserSession('m', progress);
    expect(adapter.prepareUserSession).toHaveBeenCalledWith('m', progress);
    local = true;
    localInvite.mockResolvedValueOnce({ groupId: 'group' }).mockResolvedValueOnce(null);
    expect(await service.claimPartnerInvite('m', 'secret')).toEqual({ groupId: 'group' });
    expect(adapter.claimPartnerInvite).not.toHaveBeenCalled();
    profiles.setActiveUserProfile(member());
    adapter.claimPartnerInvite.mockResolvedValue({ eventId: 'event' });
    expect(await service.claimPartnerInvite('m', 't')).toEqual({ eventId: 'event' });
    expect(localInvite).toHaveBeenLastCalledWith('viewer', 't');
    local = false;
    await service.claimPartnerInvite('m', 'http');
    expect(localInvite).toHaveBeenCalledTimes(2);
  });

  it('keeps game filters and page filters independent and saves game settings only for public users', async () => {
    const settings = { enabled: true, newContacts: false, met: true, excludeAfterSecondMeeting: false };
    await service.saveGameSettings(settings);
    profiles.setActiveUserProfile(member());
    await service.saveGameSettings(settings);
    expect(adapter.saveGameSettings).toHaveBeenCalledExactlyOnceWith('viewer', settings);
    expect(profiles.activeUserProfile()?.gameSettings).toEqual(settings);
    await service.saveUserFilterPreferences('', {});
    await service.saveUserFilterPreferences(' viewer ', { ageMin: 25 });
    expect(adapter.saveUserFilterPreferences).toHaveBeenCalledExactlyOnceWith('viewer', { ageMin: 25 });
    expect(profiles.getUserFilterPreferences('viewer')).toMatchObject({ ageMin: 25 });
    adapter.loadPageFilterPreferences.mockResolvedValue({ followedOnly: true });
    const page = await service.loadPageFilterPreferences('viewer', 'event-explore');
    await service.savePageFilterPreferences('viewer', 'event-explore', page as never);
    expect(adapter.savePageFilterPreferences).toHaveBeenCalledExactlyOnceWith('viewer', 'event-explore', { followedOnly: true });
  });

  it('serializes interface changes and restores the previous value on failure', async () => {
    expect(await service.saveInterfaceMode('advanced')).toBe(false);
    profiles.setActiveUserProfile(member());
    expect(await service.saveInterfaceMode('lite')).toBe(true);
    adapter.saveInterfaceMode.mockRejectedValueOnce(new Error('offline'));
    const saving = service.saveInterfaceMode('advanced');
    expect(await service.saveInterfaceMode('lite')).toBe(false);
    expect(await saving).toBe(false);
    expect(profiles.activeUserProfile()?.interfaceMode).toBe('lite');
    expect(await service.saveInterfaceMode('advanced')).toBe(true);
    expect(profiles.activeUserProfile()?.interfaceMode).toBe('advanced');
    expect(service.savingInterfaceMode()).toBe(false);
  });

  it('merges a partial offline snapshot with the profile while preserving live updates during the next request', async () => {
    const user = member();
    Object.assign(user.activities, { chat: { contacts: 3 }, event: { hosting: 4 }, asset: { tickets: 6 } });
    profiles.setActiveUserProfile(user);
    adapter.queryUserById.mockResolvedValueOnce({ user, filterPreferences: { ageMin: 35 }, counterOverrides: {
      game: 2, chat: { event: 5 }, event: { all: 8 }, asset: { all: 3 }, blockedCount: 7,
      contactRequestsPending: 2, paymentRefundsPending: 3
    } });
    expect(await service.loadUserById(' viewer ')).toBe(user);
    expect(activity.getUserCounterOverrides('viewer')).toMatchObject({
      game: 2, chat: { contacts: 3, event: 5 }, event: { hosting: 4, all: 8 }, asset: { all: 3, tickets: 6 },
      blockedCount: 7, contactRequestsPending: 2, paymentRefundsPending: 3
    });
    expect(profiles.getUserFilterPreferences('viewer')).toMatchObject({ ageMin: 35 });
    adapter.queryUserById.mockResolvedValue({ user, counterOverrides: { game: 0 } });
    const loading = service.loadUserById();
    activity.setUserCounterOverride('viewer', 'game', 11);
    await loading;
    expect(activity.getUserCounterOverrides('viewer').game).toBe(11);
    expect(profiles.getUserFilterPreferences('viewer')).toBeNull();
  });

  it('loads a group profile without losing its account and clears pending status for the next login', async () => {
    const profile = member('group');
    const settings = { enabled: true };
    expect(service.profileExtLoadState().status).toBe('idle');
    adapter.loadProfileExtById.mockResolvedValue({
      profileExt: { profile, experienceEntries: [] }, accountProfile: member(), gameSettings: settings,
      workspace: { groupId: 'g', profileId: 'group' }, counterOverrides: { game: 4 }
    });
    const load = service.loadProfileExtById('viewer');
    expect(service.profileExtLoadState().status).toBe('loading');
    expect((await load)?.profile.gameSettings).toEqual(settings);
    expect(profiles.activeUserId()).toBe('group');
    expect(workspace.accountUserId()).toBe('viewer');
    expect(profiles.getUserProfile('viewer')?.id).toBe('viewer');
    expect(activity.getUserCounterOverrides('group').game).toBe(4);
    expect(service.profileExtLoadState().status).toBe('success');
    identity.set('session-b');
    expect(service.profileExtLoadState().status).toBe('idle');
  });

  it('rejects invalid local loads and never selects a deleted or unrelated user', async () => {
    local = true;
    expect(await service.loadUserById()).toBeNull();
    expect(await service.loadProfileExtById(' ')).toBeNull();
    expect(workspace.switching()).toBe(false);
    expect(adapter.queryUserById).not.toHaveBeenCalled();
    profiles.setActiveUserProfile(member());
    const deleted = { ...member('gone'), profileStatus: 'deleted' };
    adapter.queryUserById.mockResolvedValueOnce({ user: deleted }).mockResolvedValueOnce({ user: member('friend') });
    adapter.loadProfileExtById.mockResolvedValueOnce({ profileExt: { profile: deleted } });
    expect(await service.loadUserById('gone')).toEqual(deleted);
    expect((await service.loadProfileExtById('gone'))?.profile).toEqual(deleted);
    await service.loadUserById('friend');
    expect(profiles.activeUserId()).toBe('viewer');
    expect(profiles.getUserProfile('gone')).toBeNull();
  });

  it('isolates missing profiles, missing identifiers and timeout states', async () => {
    adapter.queryUserById.mockResolvedValueOnce({ user: null }).mockResolvedValueOnce({ user: member('') })
      .mockRejectedValueOnce(new Error('User details request timeout.')).mockRejectedValueOnce(new Error('offline'));
    adapter.loadProfileExtById.mockResolvedValueOnce({ profileExt: null }).mockResolvedValueOnce({ profileExt: { profile: member('') } })
      .mockRejectedValueOnce(new Error('User profile request timeout.'));
    expect(await service.loadUserById()).toBeNull();
    expect(await service.loadProfileExtById()).toBeNull();
    expect(service.profileExtLoadState().status).toBe('error');
    await service.loadUserById();
    await service.loadProfileExtById();
    expect(profiles.activeUserId()).toBe('');
    expect(await service.loadUserById()).toBeNull();
    expect(runtime.getLoadingState('user-by-id').status).toBe('timeout');
    expect(await service.loadProfileExtById()).toBeNull();
    expect(service.profileExtLoadState().status).toBe('timeout');
    expect(await service.loadUserById()).toBeNull();
    expect(runtime.getLoadingState('user-by-id').status).toBe('error');
  });

  it('retains a newer landing selection when the earlier request finishes', async () => {
    service.stageInitialWorkspace('old');
    adapter.loadProfileExtById.mockResolvedValue({ profileExt: { profile: member(), experienceEntries: [] } });
    const first = service.loadProfileExtById();
    service.stageInitialWorkspace('new');
    await first;
    await service.loadProfileExtById();
    expect(adapter.loadProfileExtById.mock.calls.map(args => args[2])).toEqual(['old', 'new']);
  });

  it('ignores late responses and errors during a workspace transition', async () => {
    adapter.queryUserById.mockResolvedValueOnce({ user: member() }).mockRejectedValueOnce(new Error('stale'));
    const first = service.loadUserById();
    const second = service.loadUserById();
    workspace.revision.update(n => n + 1);
    expect(await first).toBeNull();
    expect(await second).toBeNull();
    adapter.loadProfileExtById.mockRejectedValueOnce(new Error('stale')).mockResolvedValueOnce({ profileExt: { profile: member() } });
    const old = service.loadProfileExtById();
    const current = service.loadProfileExtById();
    expect(await service.loadUserById()).toBeNull();
    expect(await old).toBeNull();
    expect((await current)?.profile.id).toBe('viewer');
    expect(adapter.queryUserById).toHaveBeenCalledTimes(2);
  });

  it('updates local badges immediately and only replaces the profile after a successful delta', async () => {
    profiles.setActiveUserProfile(member());
    await service.patchLocalUserActivityCounters('viewer', { events: 3 });
    await service.patchLocalUserActivityCounterDeltas('viewer', { events: 1 });
    local = true;
    await service.patchLocalUserActivityCounters(' ', { events: 3 });
    await service.patchLocalUserActivityCounterDeltas('', { events: 1 });
    await service.patchLocalUserActivityCounterDeltas('viewer', null);
    expect(adapter.patchUserActivityCounterDeltas).not.toHaveBeenCalled();
    expect(adapter.patchUserActivityCounters).not.toHaveBeenCalled();
    adapter.patchUserActivityCounters.mockRejectedValueOnce(new Error('offline'));
    adapter.patchUserActivityCounterDeltas.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(member());
    await service.patchLocalUserActivityCounters(' viewer ', { events: 3 });
    await service.patchLocalUserActivityCounterDeltas('viewer', { events: 1 });
    expect(profiles.activeUserProfile()?.activities.events).toBe(3);
    await service.patchLocalUserActivityCounterDeltas('viewer', { events: -3 });
    expect(profiles.activeUserProfile()?.activities.events).toBe(0);
  });

  it.each(['basic', 'extended'])('publishes the %s profile only after a confirmed save', async kind => {
    const save = (user: UserDto) => kind === 'basic' ? service.saveUserProfile(user)
      : service.saveUserProfileExt({ profile: user, experienceEntries: [] });
    const request = kind === 'basic' ? adapter.saveUserProfile : adapter.saveUserProfileExt;
    expect(await save(member(' '))).toBeNull();
    expect(request).not.toHaveBeenCalled();
    const user = member();
    request.mockRejectedValueOnce(new Error('Profile save request timeout.')).mockResolvedValueOnce(null).mockResolvedValueOnce(user);
    expect(await save(user)).toBeNull();
    expect(runtime.getLoadingState('user-profile-save').status).toBe('timeout');
    expect(await save(user)).toBeNull();
    expect(profiles.getUserProfile('viewer')).toBeNull();
    expect(await save(user)).toEqual(user);
    expect(profiles.getUserProfile('viewer')?.id).toBe('viewer');
  });

  it.each(['basic', 'extended'])('ignores late %s saves and errors after signing in again', async kind => {
    const save = () => kind === 'basic' ? service.saveUserProfile(member())
      : service.saveUserProfileExt({ profile: member(), experienceEntries: [] });
    const request = kind === 'basic' ? adapter.saveUserProfile : adapter.saveUserProfileExt;
    request.mockResolvedValueOnce(member()).mockRejectedValueOnce(new Error('stale'));
    const success = save();
    const failure = save();
    identity.set('session-b');
    runtime.resetLoadingState('user-profile-save');
    expect(await success).toBeNull();
    expect(await failure).toBeNull();
    expect(runtime.getLoadingState('user-profile-save').status).toBe('idle');
    expect(profiles.getUserProfile('viewer')).toBeNull();
  });

  it('submits reports, feedback and deletion through the selected adapter', async () => {
    const sent = { submitted: true, message: null };
    adapter.submitUserFeedback.mockResolvedValue(sent);
    adapter.submitReportUser.mockResolvedValue(sent);
    adapter.deleteUser.mockResolvedValue(sent);
    expect(await service.submitUserFeedback({ category: 'app', subject: 'Layout', details: 'Phone' })).toEqual(sent);
    expect(await service.submitReportUser({ handle: 'a', reason: 'spam', details: 'Repeated' })).toEqual(sent);
    expect(await service.deleteUser(' viewer ', 500)).toEqual(sent);
    expect(adapter.deleteUser).toHaveBeenCalledExactlyOnceWith({ userId: 'viewer' }, expect.any(AbortSignal), 500);
  });

  it('polls an identified profile and writes only supplied ticket pages', async () => {
    expect(await service.pollUserRealtimeSnapshot(' ')).toBeNull();
    expect(adapter.queryUserRealtimeLongPoll).not.toHaveBeenCalled();
    const offlineTicketSnapshot = { items: [], total: 0 };
    adapter.queryUserRealtimeLongPoll.mockResolvedValueOnce({ offlineTicketSnapshot }).mockRejectedValueOnce(new Error('offline'));
    expect(await service.pollUserRealtimeSnapshot(' viewer ')).toEqual({ offlineTicketSnapshot });
    expect(writeTicketPage).toHaveBeenCalledExactlyOnceWith('viewer', 'upcoming', offlineTicketSnapshot);
    expect(await service.pollUserRealtimeSnapshot('viewer')).toBeNull();
  });
});
