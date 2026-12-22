import { signal } from '@angular/core';
import { WorkspaceLocationService } from './workspace-location.service';
import { DialogStore } from '@fssrepository/myscoutee-components';

describe('Workspace account location', () => {
  function fixture() {
    let profile = { id: 'member', admin: false, profileStatus: 'active', locationCoordinates: undefined as { latitude: number; longitude: number } | undefined };
    const save = vi.fn().mockImplementation(async user => user);
    const service = Object.assign(Object.create(WorkspaceLocationService.prototype), {
      trackingEnabled: signal(true), rememberBrowserCoordinates: vi.fn(), browserCoordinatesCacheId: () => 'member:browser', locationCacheWrites: new Map(),
      workspace: { accountId: () => 'account' },
      userProfileStore: {
        activeUserId: () => 'member',
        setUserProfile: vi.fn((user: typeof profile) => { profile = user; })
      },
      sessionService: { currentSession: () => ({ kind: 'authenticated', accessToken: 'app-token', expiresAt: '2099-07-29T12:00:00Z', profile: { id: 'member' } }) },
      resolveTrackedUser: () => profile,
      isLocalUserRouteEnabled: () => false,
      requestCurrentCoordinates: vi.fn().mockResolvedValue({ latitude: 47, longitude: 19 }),
      ensureCoordinateWatch: vi.fn(),
      storeCoordinates: vi.fn(),
      httpUsersService: async () => ({ saveUserProfile: save }),
      pendingCoordinatesByUserId: new Map(),
      lastPersistedCoordinatesByUserId: new Map(),
      primedLocationUserIds: new Set(),
      syncingUserIds: new Set(),
      blockedUserIds: new Set(),
      geolocationWatchId: null,
      geolocationWatchUserId: '',
      dialogStore: new DialogStore(),
      stopCoordinateWatch: vi.fn()
    });
    return { service, save, profile: () => profile };
  }

  it('updates an active demo group profile through its owning account', async () => {
    const { service, save } = fixture();
    service.sessionService.currentSession = () => ({ kind: 'demo', userId: 'account' });
    expect(await service.saveCurrentCoordinates({ latitude: 47, longitude: 19 })).toBe(true);
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ id: 'member' }));
    service.sessionService.currentSession = () => ({ kind: 'demo', userId: 'other-account' });
    expect(await service.saveCurrentCoordinates({ latitude: 48, longitude: 20 })).toBe(false);
    expect(save).toHaveBeenCalledOnce();
  });
});
