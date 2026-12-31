import { SideMenuComponent } from './side-menu.component';

describe('confirmed logout revokes the server session once', () => {
  let menu: any;
  let confirm: () => Promise<void>;
  const logoutUser = vi.fn();
  const logout = vi.fn();
  const navigate = vi.fn();
  const openInfo = vi.fn();

  beforeEach(() => {
    logoutUser.mockReset().mockResolvedValue({ submitted: true });
    logout.mockReset().mockResolvedValue(undefined);
    navigate.mockReset().mockResolvedValue(true);
    openInfo.mockReset();
    menu = Object.assign(Object.create(SideMenuComponent.prototype), {
      userProfileStore: { activeUserId: () => 'account', getUserProfile: () => ({ name: 'Alex' }) },
      settingsAccountId: () => menu.userProfileStore.activeUserId(),
      isAdminMode: () => menu.router.url === '/admin',
      usersService: { logoutUser }, sessionService: { logout, identity: () => 'original' },
      dialogStore: { open: (dialog: { onConfirm: () => Promise<void> }) => confirm = dialog.onConfirm, openInfo },
      router: { url: '/game', navigate },
      profileStore: { closeProfileEditor: vi.fn(), closeContactsPopup: vi.fn() },
      closeSideMenu: vi.fn(), closeSettingsPopup: vi.fn(),
      closeImpressionsPopup: vi.fn(), clearHydrationState: vi.fn()
    });
  });

  it.each(['/game', '/admin', '/operator'])('uses the completed user action for %s', async route => {
    menu.router.url = route;
    menu.onNavigatorHeaderActionMenuSelect({ id: 'logout' });
    expect(logoutUser).not.toHaveBeenCalled();
    await confirm();
    expect(logoutUser).toHaveBeenCalledExactlyOnceWith('account');
    expect(logout).toHaveBeenCalledExactlyOnceWith({ sessionAlreadyRevoked: true });
    expect(navigate).toHaveBeenCalledOnce();
  });

  it('retains the session and reports a rejected server action', async () => {
    logoutUser.mockResolvedValue({ submitted: false, message: 'Http failure response for https://example.test/api/auth/me/logout: 502' });
    menu.onNavigatorHeaderActionMenuSelect({ id: 'logout' });
    await confirm();
    expect(openInfo).toHaveBeenCalledWith('account.logout.error', expect.any(Object));
    expect(logout).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('still revokes through SessionService when there is no loaded profile', async () => {
    menu.userProfileStore.activeUserId = () => '';
    menu.onNavigatorHeaderActionMenuSelect({ id: 'logout' });
    await confirm();
    expect(logoutUser).not.toHaveBeenCalled();
    expect(logout).toHaveBeenCalledExactlyOnceWith({ sessionAlreadyRevoked: false });
    expect(navigate).toHaveBeenCalledOnce();
  });

  it.each(['logout', 'delete-account'] as const)('does not apply an old %s confirmation to another account', async id => {
    const deleteUser = vi.fn().mockResolvedValue({ submitted: true });
    menu.usersService.deleteUser = deleteUser;
    menu.onNavigatorHeaderActionMenuSelect({ id });
    menu.userProfileStore.activeUserId = () => 'different-account';
    await confirm();
    expect(deleteUser).not.toHaveBeenCalled();
    expect(logoutUser).not.toHaveBeenCalled();
    expect(logout).not.toHaveBeenCalled();
    expect(menu.closeSideMenu).not.toHaveBeenCalled();
  });

  it.each(['logout', 'delete-account'] as const)('does not end a new session after an earlier %s response', async id => {
    const switchAccount = async () => {
      menu.userProfileStore.activeUserId = () => 'different-account';
      return { submitted: true };
    };
    logoutUser.mockImplementationOnce(switchAccount);
    menu.usersService.deleteUser = vi.fn(switchAccount);
    menu.onNavigatorHeaderActionMenuSelect({ id });
    await confirm();
    expect(logout).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });

  it.each(['logout', 'delete-account'] as const)('rejects a stale %s after signing back into the same account', async id => {
    menu.onNavigatorHeaderActionMenuSelect({ id });
    menu.sessionService.identity = () => 'new-session';
    await confirm();
    expect(menu.closeSideMenu).not.toHaveBeenCalled();
    expect(logout).not.toHaveBeenCalled();
  });

  it('uses the account identifier on a group profile and accepts a switch within the same account', async () => {
    menu.settingsAccountId = () => 'account';
    menu.userProfileStore.activeUserId = () => 'group-a';
    menu.usersService.deleteUser = vi.fn().mockResolvedValue({ submitted: true });
    menu.onNavigatorHeaderActionMenuSelect({ id: 'delete-account' });
    menu.userProfileStore.activeUserId = () => 'group-b';
    await confirm();
    expect(menu.usersService.deleteUser).toHaveBeenCalledExactlyOnceWith('account');
    expect(logout).toHaveBeenCalledExactlyOnceWith();
    expect(navigate).toHaveBeenCalledWith(['/entry']);
  });

  it.each([undefined, 'Unable to remove profile'])('keeps the active session after a rejected deletion (%s)', async message => {
    menu.usersService.deleteUser = vi.fn().mockResolvedValue({ submitted: false, message });
    menu.userProfileStore.getUserProfile = () => null;
    menu.onNavigatorHeaderActionMenuSelect({ id: 'delete-account' });
    await confirm();
    expect(openInfo).toHaveBeenCalledWith(message ?? 'Unable to delete account.', expect.objectContaining({ confirmTone: 'danger' }));
    expect(logout).not.toHaveBeenCalled();
  });

  it('retains the original admin exit without issuing a member account deletion', async () => {
    menu.router.url = '/admin';
    menu.sessionService.identity = () => null;
    menu.usersService.deleteUser = vi.fn();
    menu.userProfileStore.getUserProfile = () => null;
    vi.stubGlobal('localStorage', undefined);
    try {
      menu.onNavigatorHeaderActionMenuSelect({ id: 'delete-account' });
      await confirm();
      expect(menu.usersService.deleteUser).not.toHaveBeenCalled();
      expect(navigate).toHaveBeenCalledWith(['/']);
    } finally { vi.unstubAllGlobals(); }
  });
});
