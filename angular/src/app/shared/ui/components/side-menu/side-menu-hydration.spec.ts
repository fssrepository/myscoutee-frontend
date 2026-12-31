import { signal } from '@angular/core';
import { DialogStore } from '@fssrepository/myscoutee-components';
import { UserDto } from '../../../core/contracts/accounts/workspace-user.interface';
import { SideMenuComponent } from './side-menu.component';

function setup() {
  const account = Object.assign(new UserDto(), { id: 'a', profileStatus: 'deleted' as const });
  const pending = signal(false);
  const profile = signal<UserDto | null>(null);
  const preloadDeploymentUpdate = vi.fn();
  const dialogStore = new DialogStore();
  const loadProfileExtById = vi.fn().mockResolvedValue({ profile: account });
  const saveUserProfile = vi.fn(async (user: UserDto) => user);
  const bindings = { syncHydratedUser: vi.fn() };
  const stores = {
    currentRoutePathRef: signal('/game'), hydrationRequestKeyRef: signal('demo:a'),
    hydrationRequestVersion: 0,
    profileStore: { setDeletedAccountReactivationPending: pending.set.bind(pending), bindings: () => bindings },
    userProfileStore: { setActiveUserProfile: profile.set.bind(profile) },
    sessionService: { identity: signal('demo:a'), currentSession: () => ({ kind: 'demo' }), logout: vi.fn().mockResolvedValue(undefined) },
    router: { navigate: vi.fn() }, usersService: { loadProfileExtById, saveUserProfile },
    helpCenterService: { preload: vi.fn() }, i18n: { translateParams: (key: string) => key },
    deploymentBranding: () => ({ productName: 'Test' }), dialogStore,
    injector: { get: () => ({ preloadDeploymentUpdate }) }
  };
  const menu = Object.assign(Object.create(SideMenuComponent.prototype), stores) as SideMenuComponent;
  const load = () => menu['hydrateUserAfterLogin'](account.id);
  return { ...stores, account, menu, load, pending, profile, bindings, loadProfileExtById, saveUserProfile, preloadDeploymentUpdate };
}

describe('Side menu account hydration', () => {
  it.each(['cancel', 'confirm'] as const)('discards a stale reactivation %s after the account changes', async action => {
    const s = setup();
    await s.load();
    s.menu['clearHydrationState']();
    s.pending.set(true);
    await s.dialogStore[action]();
    expect(s.saveUserProfile).not.toHaveBeenCalled();
    expect(s.sessionService.logout).not.toHaveBeenCalled();
    expect(s.pending()).toBe(true);
  });

  it('does not clear another prompt when a previous save completes later', async () => {
    const s = setup();
    await s.load();
    s.saveUserProfile.mockImplementationOnce(async user => {
      s.menu['clearHydrationState']();
      s.pending.set(true);
      return user;
    });
    vi.useFakeTimers();
    try {
      await s.dialogStore.confirm();
      vi.runAllTimers();
      expect(s.profile()).toBeNull();
      expect(s.pending()).toBe(true);
    } finally { vi.useRealTimers(); }
  });

  it('allows the same account to receive a new prompt after leaving and returning', async () => {
    const s = setup();
    const open = vi.spyOn(s.dialogStore, 'open');
    await s.load();
    s.menu['clearHydrationState']();
    await s.load();
    expect(open).toHaveBeenCalledTimes(2);
  });
});

describe('Restoring an account from its profile', () => {
  it.each(['blocked', 'inactive', 'friends only', 'public', null] as const)('restores previous visibility %s once', async previous => {
    const s = setup();
    s.account.previousProfileStatus = previous;
    s.account.deletedAtIso = new Date(Date.now() - 86400000).toISOString();
    await s.load();
    expect(s.pending()).toBe(true);
    vi.useFakeTimers();
    try {
      await s.dialogStore.confirm();
      expect(s.profile()).toBeNull();
      vi.runAllTimers();
      expect(s.profile()).toMatchObject({
        id: 'a', profileStatus: previous ?? 'public', deletedAtIso: null, previousProfileStatus: null
      });
      expect(s.pending()).toBe(false);
      expect(s.bindings.syncHydratedUser).toHaveBeenCalledExactlyOnceWith(s.profile());
    } finally { vi.useRealTimers(); }
  });

  it('keeps the failed reactivation open for retry, then lets the user cancel', async () => {
    const s = setup();
    s.saveUserProfile.mockRejectedValueOnce(Error('offline'));
    await s.load();
    await s.dialogStore.confirm();
    expect(s.pending()).toBe(true);
    expect(s.dialogStore.dialog()?.errorMessage).toBeTruthy();
    s.dialogStore.cancel();
    await Promise.resolve();
    expect(s.sessionService.logout).toHaveBeenCalledOnce();
    expect(s.router.navigate).toHaveBeenCalledWith(['/entry']);
    expect(s.pending()).toBe(false);
  });

  it('ignores a saved result queued before a different session started', async () => {
    const s = setup();
    await s.load();
    vi.useFakeTimers();
    try {
      await s.dialogStore.confirm();
      s.sessionService.identity.set('demo:b');
      vi.runAllTimers();
      expect(s.profile()).toBeNull();
    } finally { vi.useRealTimers(); }
  });

  it('ignores a missing save response and leaves the original status unchanged', async () => {
    const s = setup();
    Object.assign(s.usersService, { saveUserProfile: async () => null });
    await s.load();
    await s.dialogStore.confirm();
    expect(s.dialogStore.dialog()?.errorMessage).toBeTruthy();
    expect(s.profile()).toBeNull();
    expect(s.account.profileStatus).toBe('deleted');
  });

  it('skips missing, stale or expired reactivation prompts', async () => {
    const s = setup();
    for (const path of ['/admin', '/admin/', '/admin/workspace', '/admin/workspace/']) {
      s.currentRoutePathRef.set(path);
      expect(await s.load()).toBeNull();
    }
    expect(s.loadProfileExtById).not.toHaveBeenCalled();
    s.currentRoutePathRef.set('/game');
    s.loadProfileExtById.mockResolvedValueOnce(null);
    expect(await s.load()).toBeNull();
    const previous = s.load();
    s.menu['clearHydrationState']();
    expect(await previous).toBeNull();
    s.account.deletedAtIso = new Date(Date.now() - 31 * 86400000).toISOString();
    expect(s.menu['shouldPromptDeletedAccountReactivation'](s.account)).toBe(false);
    expect(s.dialogStore.dialog()).toBeNull();
  });

  it('loads deployment information only for the current operator request', async () => {
    const s = setup();
    s.loadProfileExtById.mockResolvedValueOnce({ profile: { ...s.account, profileStatus: 'public', operator: true } });
    await s.load();
    expect(s.loadProfileExtById).toHaveBeenCalledWith('a');
    await vi.waitFor(() => expect(s.preloadDeploymentUpdate).toHaveBeenCalledOnce());
    await s.menu['preloadOperatorUpdate'](0);
    expect(s.preloadDeploymentUpdate).toHaveBeenCalledOnce();
  });
});
