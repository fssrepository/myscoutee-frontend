import { HttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';

import { TicketOfflineCacheService } from '../../../base/services/platform/ticket-offline-cache.service';
import { RouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/route-delay.service';
import { SessionService, type AppSession } from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/session.service';
import { UserDto, type UserByIdQueryResponse } from '../../../contracts/accounts/workspace-user.interface';
import { WorkspaceUserProfileStore } from '../../../../ui/context/stores/profile/workspace-user-profile.store';
import { WorkspaceHttpUsersService } from './workspace-users.service';

describe('WorkspaceHttpUsersService demo authority boundary', () => {
  const get = vi.fn();
  const post = vi.fn();
  const patch = vi.fn();
  const readUser = vi.fn();
  const writeUser = vi.fn();
  const setSessionAvatarPreview = vi.fn();
  const setSessionAvatarPreviewData = vi.fn();
  const withRequestTimeout = vi.fn();
  let currentSession: AppSession | null;

  beforeEach(() => {
    currentSession = { kind: 'demo', userId: 'demo-user' };
    get.mockReset();
    post.mockReset();
    patch.mockReset();
    readUser.mockReset();
    writeUser.mockReset();
    setSessionAvatarPreview.mockReset();
    setSessionAvatarPreviewData.mockReset();
    withRequestTimeout
      .mockReset()
      .mockImplementation((_route: string, task: Promise<unknown>) => task);
    TestBed.configureTestingModule({
      providers: [
        WorkspaceHttpUsersService,
        { provide: HttpClient, useValue: { get, post, patch } },
        { provide: TicketOfflineCacheService, useValue: { readUser, writeUser } },
        { provide: RouteDelayService, useValue: { withRequestTimeout } },
        {
          provide: SessionService,
          useValue: {
            currentSession: () => currentSession,
            activeUserId: () => currentSession?.kind === 'authenticated' ? currentSession.profile.id
              : currentSession?.kind === 'demo' ? currentSession.userId : '',
            setSessionAvatarPreview, setSessionAvatarPreviewData
          }
        },
        {
          provide: WorkspaceUserProfileStore,
          useValue: { activeUserProfile: () => null }
        }
      ]
    });
  });

  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('loads game settings with the extended profile and saves only those choices', async () => {
    const settings = { enabled: false, newContacts: false, met: false, excludeAfterSecondMeeting: true };
    const service = TestBed.inject(WorkspaceHttpUsersService);
    get.mockReturnValue(of({ profileExt: { profile: new UserDto() }, gameSettings: settings }));
    expect((await service.loadProfileExtById('demo-user')).gameSettings).toEqual(settings);
    post.mockReturnValue(of(null));
    await service.saveGameSettings('demo-user', settings);
    expect(get).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/auth\/me\/filter-preferences$/), { userId: 'demo-user', gameSettings: settings });
  });

  it('saves only the interface mode on the profile route without reloading the avatar', async () => {
    patch.mockReturnValue(of(null));
    await TestBed.inject(WorkspaceHttpUsersService).saveInterfaceMode('demo-user', 'advanced');
    expect(patch).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/\/auth\/me\/profile$/), {
      id: 'demo-user', interfaceMode: 'advanced'
    });
    expect(get).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
  });

  it('preserves separate account counters in the existing group-profile realtime response', async () => {
    post.mockReturnValue(of({ userId: 'group-profile', counters: { game: 2 }, impressions: {},
      paymentCardsAvailable: true, paymentCurrencies: ['EUR', 'HUF', 'USD'],
      paymentExchangeRates: { EUR: 1, HUF: 0.0025 }, paymentSummaryCurrency: 'HUF',
      accountCounters: { game: 8, cars: 3, contactRequestsPending: 1 } }));
    const result = await TestBed.inject(WorkspaceHttpUsersService).queryUserRealtimeLongPoll('group-profile');
    expect(result?.counters).toEqual({ game: 2 });
    expect(result?.accountCounters).toEqual({ game: 8, cars: 3, contactRequestsPending: 1 });
    expect(result?.paymentCardsAvailable).toBe(true);
    expect(result?.paymentCurrencies).toEqual(['EUR', 'HUF', 'USD']);
    expect(result?.paymentExchangeRates).toEqual({ EUR: 1, HUF: 0.0025 });
    expect(result?.paymentSummaryCurrency).toBe('HUF');
    expect(post).toHaveBeenCalledOnce();
    expect(get).not.toHaveBeenCalled();
  });

  it('sends workspace selection only on a full profile load and keeps absence distinct from base', async () => {
    const profile = cachedUserResponse().user!;
    get.mockReturnValue(of({ profileExt: { profile, experienceEntries: [] }, workspace: null }));
    const service = TestBed.inject(WorkspaceHttpUsersService);

    await service.loadProfileExtById('demo-user');
    expect(get.mock.calls.at(-1)?.[1].params).toEqual({ userId: 'demo-user' });
    await service.loadProfileExtById('demo-user', undefined, 'group-a');
    expect(get.mock.calls.at(-1)?.[1].params).toEqual({ userId: 'demo-user', groupId: 'group-a' });
    await service.loadProfileExtById('demo-user', undefined, null);
    expect(get.mock.calls.at(-1)?.[1].params).toEqual({ userId: 'demo-user', groupId: '' });
    expect(get.mock.calls.every(call => !call[1].headers?.['X-MyScoutee-Group-Id'])).toBe(true);
  });

  it('does not turn a failed workspace change into cached success and allows retry', async () => {
    const profile = cachedUserResponse().user!;
    readUser.mockReturnValue(cachedUserResponse());
    get.mockReturnValueOnce(throwError(() => ({ status: 504 })))
      .mockReturnValueOnce(of({ profileExt: { profile, experienceEntries: [] },
        workspace: { groupId: 'group-a', profileId: profile.id } }));
    const service = TestBed.inject(WorkspaceHttpUsersService);

    await expect(service.loadProfileExtById('demo-user', undefined, 'group-a')).rejects.toEqual({ status: 504 });
    expect(readUser).not.toHaveBeenCalled();
    expect((await service.loadProfileExtById('demo-user', undefined, 'group-a')).workspace?.groupId).toBe('group-a');
  });

  it('sends initial coordinates as profile-load parameters and never acknowledges them from offline cache', async () => {
    const service = TestBed.inject(WorkspaceHttpUsersService);
    get.mockReturnValueOnce(throwError(() => ({ status: 503 })))
      .mockReturnValueOnce(of({ profileExt: { profile: cachedUserResponse().user!, experienceEntries: [] } }));
    const coordinates = { latitude: 47, longitude: 19 };
    await expect(service.loadProfileExtById('demo-user', undefined, undefined, coordinates)).rejects.toEqual({ status: 503 });
    expect(readUser).not.toHaveBeenCalled();
    await service.loadProfileExtById('demo-user', undefined, undefined, coordinates);
    expect(get.mock.calls.at(-1)?.[1]).toEqual({ params: { userId: 'demo-user', ...coordinates } });
  });

  it('fails closed instead of authorizing a demo user from browser cache when the server is unavailable', async () => {
    get.mockReturnValue(throwError(() => new Error('network unavailable')));
    readUser.mockReturnValue(cachedUserResponse());

    await expect(TestBed.inject(WorkspaceHttpUsersService).queryUserById('demo-user'))
      .rejects.toThrow('network unavailable');

    expect(readUser).not.toHaveBeenCalled();
  });

  it.each([0, 503])('does not report cached summary data as a successful online avatar load after HTTP %s', async status => {
    get.mockReturnValue(throwError(() => ({ status })));
    readUser.mockReturnValue(cachedUserResponse());

    await expect(TestBed.inject(WorkspaceHttpUsersService).loadProfileExtById('demo-user'))
      .rejects.toEqual({ status });
    expect(readUser).not.toHaveBeenCalled();
  });

  it('does not expose a direct browser-cache peek during a backend demo session', () => {
    readUser.mockReturnValue(cachedUserResponse());

    expect(TestBed.inject(WorkspaceHttpUsersService).peekCachedUserById('demo-user')).toBeNull();
    expect(readUser).not.toHaveBeenCalled();
  });

  it('restores a warmed backend demo profile from cache only while offline', async () => {
    const offline = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const cached = cachedUserResponse();
    get.mockReturnValue(throwError(() => new Error('network unavailable')));
    readUser.mockReturnValue(cached);

    try {
      expect(TestBed.inject(WorkspaceHttpUsersService).peekCachedUserById('demo-user'))
        .toEqual(cached.user);
      await expect(TestBed.inject(WorkspaceHttpUsersService).queryUserById('demo-user'))
        .resolves.toEqual(cached);
    } finally {
      offline.mockRestore();
    }
  });

  it('retains read-through offline resilience for a Firebase user without making it a demo authority', async () => {
    currentSession = {
      kind: 'authenticated', accessToken: 'app-token', expiresAt: '2099-07-29T12:00:00Z', sessionId: 'test-session',
      profile: {
        id: 'firebase-user',
        name: 'Firebase User',
        email: 'firebase@example.com',
        initials: 'FU'
      }
    };
    const cached = cachedUserResponse('firebase-user');
    get.mockReturnValue(throwError(() => new Error('network unavailable')));
    readUser.mockReturnValue(cached);

    await expect(TestBed.inject(WorkspaceHttpUsersService).queryUserById('firebase-user'))
      .resolves.toEqual(cached);
    expect(readUser).toHaveBeenCalledWith('firebase-user');
  });

  it.each([401, 403])('rejects a denied account profile without authorizing from cache (%s)', async status => {
    currentSession = {
      kind: 'authenticated', accessToken: 'app-token', expiresAt: '2099-07-29T12:00:00Z', sessionId: 'operator-session', profile: { id: 'persisted-operator-id', name: 'Operator', email: 'operator@example.test', initials: 'O' },
    };
    get.mockReturnValue(throwError(() => ({ status })));
    readUser.mockReturnValue(cachedUserResponse('stale-user'));

    await expect(TestBed.inject(WorkspaceHttpUsersService).queryUserById())
      .rejects.toHaveProperty('status', status);
    await expect(TestBed.inject(WorkspaceHttpUsersService).loadProfileExtById()).rejects.toHaveProperty('status', status);
    expect(readUser).not.toHaveBeenCalled();
  });

  it('binds the server profile photo to the requesting Firebase session despite different user IDs', async () => {
    currentSession = { kind: 'authenticated', accessToken: 'app-token', expiresAt: '2099-07-29T12:00:00Z', sessionId: 'current-session', profile: {
      id: 'firebase-uid', name: 'User', email: 'user@example.test', initials: 'U'
    } };
    const user = { ...cachedUserResponse('server-profile-id').user!, images: ['/api/media/private?key=private/images/owner/profile/upload/large.webp'] };
    get.mockReturnValue(of(user));
    await TestBed.inject(WorkspaceHttpUsersService).queryUserById();
    expect(setSessionAvatarPreview).toHaveBeenCalledExactlyOnceWith('current-session', user.images[0]);
  });

  it('restores the real server profile offline using the Firebase identity that owns the session', async () => {
    currentSession = { kind: 'authenticated', accessToken: 'app-token', expiresAt: '2099-07-29T12:00:00Z', sessionId: 'current-session', profile: {
      id: 'firebase-uid', name: 'User', email: 'user@example.test', initials: 'U'
    } };
    const stored = new Map<string, UserByIdQueryResponse>();
    writeUser.mockImplementation((key, value) => stored.set(key, value));
    readUser.mockImplementation(key => stored.get(key) ?? null);
    const user = { ...cachedUserResponse('server-profile-id').user!, profileStatus: 'public' as const, profileFormVersion: 2 };
    get.mockReturnValueOnce(of(user)).mockReturnValueOnce(throwError(() => ({ status: 0 })));
    const service = TestBed.inject(WorkspaceHttpUsersService);

    await service.queryUserById();
    expect((await service.queryUserById()).user).toEqual(user);
    expect(service.peekCachedUserById('firebase-uid')).toEqual(user);
    expect(stored.has('server-profile-id')).toBe(false);
  });

  function previewSession(imageUrl: string, dataUrl?: string) {
    currentSession = { kind: 'authenticated', accessToken: 'app-token', expiresAt: '2099-07-29T12:00:00Z', sessionId: 'current-session',
      profile: { id: 'firebase-uid', name: 'User', email: 'user@example.test', initials: 'U' },
      avatarImageUrl: imageUrl, avatarImageDataUrl: dataUrl };
    return { ...cachedUserResponse('profile-id').user!, images: [imageUrl] };
  }

  it('stores only the small authenticated image once, without delaying the profile response', async () => {
    const url = '/api/media/private?key=private/images/owner/profile/upload/large.webp';
    const user = previewSession(url);
    get.mockReturnValueOnce(of(user)).mockReturnValueOnce(of(new Blob(['RIFF'], { type: 'image/webp' })));
    expect((await TestBed.inject(WorkspaceHttpUsersService).queryUserById()).user).toBe(user);
    await vi.waitFor(() => expect(setSessionAvatarPreviewData).toHaveBeenCalledExactlyOnceWith(
      'current-session', url, 'data:image/webp;base64,UklGRg=='
    ));
    expect(get.mock.calls[1][0]).toContain('small.webp');
    expect(get.mock.calls[1][1]).toEqual({ responseType: 'blob' });
  });

  it('does not download image bytes again when the matching session already has them', async () => {
    const user = previewSession('/api/media/private?key=private/images/owner/profile/upload/large.webp', 'data:image/webp;base64,UklGRg==');
    get.mockReturnValue(of(user));
    await TestBed.inject(WorkspaceHttpUsersService).queryUserById();
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('does not send a preview request to an external origin', async () => {
    const user = previewSession('https://other.example/api/media/private?key=private/images/owner/profile/upload/large.webp');
    get.mockReturnValue(of(user));
    await TestBed.inject(WorkspaceHttpUsersService).queryUserById();
    expect(get).toHaveBeenCalledTimes(1);
    expect(setSessionAvatarPreviewData).not.toHaveBeenCalled();
  });

  it.each([new Blob(['<svg/>'], { type: 'image/svg+xml' }), new Blob(['x'.repeat(65537)], { type: 'image/webp' })])(
    'keeps the authenticated profile but rejects an invalid preview blob', async blob => {
      const user = previewSession('/api/media/private?key=private/images/owner/profile/upload/large.webp');
      get.mockReturnValueOnce(of(user)).mockReturnValueOnce(of(blob));
      expect((await TestBed.inject(WorkspaceHttpUsersService).queryUserById()).user).toBe(user);
      expect(setSessionAvatarPreviewData).not.toHaveBeenCalled();
    });
  it('prepares the session and normalizes selector entries for supported products', async () => {
    const service = TestBed.inject(WorkspaceHttpUsersService);
    const progress = vi.fn();
    await service.prepareUserSession('a', progress);
    await service.prepareUserSession('b');
    expect(progress).toHaveBeenCalledOnce();
    expect(service.peekCachedUsers()).toEqual([]);
    get.mockReturnValue(of([
      { id: '' }, { id: 'a', baseGroupTypes: ['dating', 'work', 'community', 'bad'], statusText: ' Ready ', completion: 90.5 },
      { id: 'b' }, { id: 'c', completion: null }, { id: 'd', completion: 'bad' }
    ]));
    expect(await service.queryAvailableDemoUsers()).toMatchObject([
      { id: 'a', baseGroupTypes: ['dating', 'work', 'community'], statusText: 'Ready', completion: 90 },
      { id: 'b', baseGroupTypes: [], statusText: '' }, { id: 'c' }, { id: 'd', completion: 0 }
    ]);
  });

  it.each([0, 503])('does not replace the online demo identity with a cached user after status %s', async status => {
    get.mockReturnValue(throwError(() => ({ status })));
    readUser.mockReturnValue(cachedUserResponse());
    await expect(TestBed.inject(WorkspaceHttpUsersService).queryUserById()).rejects.toEqual({ status });
    expect(readUser).not.toHaveBeenCalled();
  });

  it('distinguishes missing online demo records, unspecified IDs and explicit selections', async () => {
    const service = TestBed.inject(WorkspaceHttpUsersService);
    get.mockReturnValue(of(null));
    expect(await service.queryUserById()).toEqual({ user: null });
    expect(await service.loadProfileExtById()).toEqual({ profileExt: null });
    await expect(service.loadProfileExtById('a', undefined, null)).rejects.toThrow('User profile not found.');
    expect(readUser).not.toHaveBeenCalled();
    currentSession = null;
    expect(service.peekCachedUserById('a')).toBeNull();
    expect(await service.queryUserById('a')).toEqual({ user: null });
    expect(await service.loadProfileExtById('a')).toEqual({ profileExt: null });
    expect(await service.queryUserById()).toEqual({ user: null });
    const active = cachedUserResponse('active').user;
    Object.assign(TestBed.inject(WorkspaceUserProfileStore), { activeUserProfile: () => active });
    expect((await service.loadProfileExtById()).profileExt).toEqual({ profile: active, experienceEntries: [] });
  });

  it.each(['', ' /avatar.webp '])('builds an onboarding profile only for the current Firebase account (%s)', async imageUrl => {
    previewSession('');
    Object.assign((currentSession as Extract<AppSession, { kind: 'authenticated' }>).profile, { imageUrl });
    const service = TestBed.inject(WorkspaceHttpUsersService);
    get.mockReturnValue(of(null));
    expect((await service.queryUserById()).user).toMatchObject({
      id: 'firebase-uid', profileStatus: 'onboarding', images: imageUrl ? ['/avatar.webp'] : []
    });
    get.mockReturnValue(of({ ...cachedUserResponse().user, id: ' ' }));
    await service.queryUserById('a');
    expect(writeUser).not.toHaveBeenCalled();
  });

  it('reads the cached snapshot once for a transient failure and keeps its preferences', async () => {
    previewSession('');
    const service = TestBed.inject(WorkspaceHttpUsersService);
    const cached = { ...cachedUserResponse('server-id'), filterPreferences: { ageMin: 25 }, counterOverrides: { game: 4 } };
    readUser.mockReturnValue(cached);
    get.mockReturnValue(throwError(() => ({ status: 504 })));
    expect(await service.loadProfileExtById()).toMatchObject({
      profileExt: { profile: cached.user, experienceEntries: [] }, filterPreferences: cached.filterPreferences,
      counterOverrides: cached.counterOverrides
    });
    expect(readUser).toHaveBeenCalledExactlyOnceWith('firebase-uid');
    expect(await service.queryUserById()).toBe(cached);
    expect(readUser).toHaveBeenCalledTimes(2);
  });

  it('propagates timeouts without a cached profile and handles unavailable sessionless users', async () => {
    currentSession = null;
    const service = TestBed.inject(WorkspaceHttpUsersService);
    get.mockReturnValueOnce(throwError(() => new Error('User details request timeout.')))
      .mockReturnValueOnce(throwError(() => new Error('User profile request timeout.')))
      .mockReturnValue(throwError(() => null));
    await expect(service.queryUserById('a')).rejects.toThrow('User details request timeout.');
    await expect(service.loadProfileExtById('a')).rejects.toThrow('User profile request timeout.');
    expect(await service.queryUserById()).toEqual({ user: null });
    expect(await service.loadProfileExtById()).toEqual({ profileExt: null });
    readUser.mockReturnValue(cachedUserResponse());
    expect((await service.loadProfileExtById('a')).profileExt?.profile.id).toBe('demo-user');
  });

  it('requires both poll sections and detaches ticket rows and currency maps', async () => {
    const service = TestBed.inject(WorkspaceHttpUsersService);
    expect(await service.queryUserRealtimeLongPoll(' ')).toBeNull();
    expect(post).not.toHaveBeenCalled();
    const row = { id: 'ticket' };
    const data = { counters: {}, impressions: {}, notificationDevices: [{ deviceId: 'phone', notificationsEnabled: true }],
      offlineTicketSnapshot: { items: [row], total: 1.8 }, paymentTotals: { incoming: { EUR: 5 } } };
    post.mockReturnValueOnce(of(null)).mockReturnValueOnce(of({})).mockReturnValueOnce(of({ counters: {} }))
      .mockReturnValueOnce(of(data)).mockReturnValueOnce(of({ ...data, offlineTicketSnapshot: { items: [] }, paymentTotals: { outgoing: {}, all: {} } }))
      .mockReturnValueOnce(throwError(() => new Error('User realtime request timeout.')))
      .mockReturnValueOnce(throwError(() => new Error('offline')));
    for (let i = 0; i < 3; i++) expect(await service.queryUserRealtimeLongPoll('a')).toBeNull();
    const value = await service.queryUserRealtimeLongPoll(' a ');
    expect(value).toMatchObject({ userId: 'a', notificationDevices: data.notificationDevices,
      offlineTicketSnapshot: { items: [row], total: 1 }, paymentTotals: { incoming: { EUR: 5 }, outgoing: {}, all: {} } });
    expect(value?.offlineTicketSnapshot?.items[0]).not.toBe(row);
    expect(value?.paymentTotals?.incoming).not.toBe(data.paymentTotals.incoming);
    expect((await service.queryUserRealtimeLongPoll('a'))?.offlineTicketSnapshot?.total).toBe(0);
    await expect(service.queryUserRealtimeLongPoll('a')).rejects.toThrow('User realtime request timeout.');
    expect(await service.queryUserRealtimeLongPoll('a')).toBeNull();
  });

  it('requires an event or group to claim an invitation', async () => {
    const service = TestBed.inject(WorkspaceHttpUsersService);
    post.mockReturnValueOnce(of(null)).mockReturnValueOnce(of({ eventId: 'e' })).mockReturnValueOnce(of({ groupId: 'g' }));
    await expect(service.claimPartnerInvite('a', 'token')).rejects.toThrow('Invitation could not be claimed.');
    expect(await service.claimPartnerInvite('a', 'token')).toEqual({ eventId: 'e' });
    expect(await service.claimPartnerInvite('a', 'token')).toEqual({ groupId: 'g' });
  });

  it('keeps event filters and game preferences on their own routes', async () => {
    const service = TestBed.inject(WorkspaceHttpUsersService);
    get.mockReturnValueOnce(of(null)).mockReturnValueOnce(of({ onlyFollowed: true }));
    await expect(service.loadPageFilterPreferences('a', 'event-explore')).rejects.toThrow('Missing filter preferences.');
    const filters = await service.loadPageFilterPreferences('a', 'event-explore');
    post.mockReturnValueOnce(of(null)).mockReturnValueOnce(throwError(() => new Error('offline')));
    await service.savePageFilterPreferences('a', 'event-explore', filters as never);
    await service.saveUserFilterPreferences(' ', {});
    await service.saveUserFilterPreferences(' a ', { ageMin: 25 });
    expect(post.mock.calls).toEqual([
      [expect.stringMatching(/page-filter-preferences$/), { userId: 'a', pageKey: 'event-explore', filters }],
      [expect.stringMatching(/me\/filter-preferences$/), { userId: 'a', filterPreferences: { ageMin: 25 } }]
    ]);
  });

  it('skips unidentified saves and handles profile, feedback and report responses', async () => {
    const service = TestBed.inject(WorkspaceHttpUsersService);
    const profile = cachedUserResponse().user!;
    expect(await service.saveUserProfileExt({ profile: new UserDto(), experienceEntries: [] })).toBeNull();
    expect(post).not.toHaveBeenCalled();
    post.mockReturnValueOnce(of(null)).mockReturnValueOnce(of({ ...profile, name: 'Updated' })).mockReturnValue(of({ submitted: true }));
    const request = { profile, experienceEntries: [] };
    expect(await service.saveUserProfileExt(request)).toBe(profile);
    expect((await service.saveUserProfileExt(request))?.name).toBe('Updated');
    expect((await service.submitUserFeedback({ category: 'ui', subject: 'Layout', details: 'Mobile' })).submitted).toBe(true);
    expect((await service.submitReportUser({ handle: 'user', reason: 'spam', details: 'Repeated' })).submitted).toBe(true);
  });

  it('stores a requested demo profile under its returned identifier', async () => {
    get.mockReturnValue(of(cachedUserResponse().user));
    const result = await TestBed.inject(WorkspaceHttpUsersService).queryUserById(' demo-user ');
    expect(writeUser).toHaveBeenCalledExactlyOnceWith('demo-user', result);
  });

  it('shares in-flight preview reads and retains the new key when the old read finishes', async () => {
    const service = TestBed.inject(WorkspaceHttpUsersService);
    const readers: FileReader[] = [];
    const read = vi.spyOn(FileReader.prototype, 'readAsDataURL').mockImplementation(function(this: FileReader) {
      readers.push(this);
    });
    try {
      const first = previewSession('/api/media/private?key=private/images/owner/profile/a/large.webp');
      const blob = new Blob(['RIFF'], { type: 'image/webp' });
      get.mockReturnValueOnce(of(first)).mockReturnValueOnce(of(blob)).mockReturnValueOnce(of(first));
      await service.queryUserById();
      await service.queryUserById();
      expect(readers).toHaveLength(1);
      const next = previewSession('/api/media/private?key=private/images/owner/profile/b/large.webp');
      get.mockReturnValueOnce(of(next)).mockReturnValueOnce(of(blob)).mockReturnValueOnce(of(next));
      await service.queryUserById();
      readers[0].dispatchEvent(new ProgressEvent('error'));
      await service.queryUserById();
      expect(readers).toHaveLength(2);
      readers[1].dispatchEvent(new ProgressEvent('load'));
      await Promise.resolve();
      expect(setSessionAvatarPreviewData).not.toHaveBeenCalled();
      get.mockReturnValueOnce(of(next)).mockReturnValueOnce(of(blob));
      await service.queryUserById();
      expect(readers).toHaveLength(3);
      Object.defineProperty(readers[2], 'error', { value: new DOMException('unavailable') });
      readers[2].dispatchEvent(new ProgressEvent('error'));
      await Promise.resolve();
      expect(setSessionAvatarPreviewData).not.toHaveBeenCalled();
    } finally {
      read.mockRestore();
    }
  });

});

function cachedUserResponse(userId = 'demo-user'): UserByIdQueryResponse {
  const user = new UserDto();
  user.id = userId;
  user.name = 'Cached user';
  user.initials = 'CU';
  return { user };
}
