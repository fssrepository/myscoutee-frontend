import { computed, signal } from '@angular/core';
import { SideMenuComponent } from './side-menu.component';

describe('App setup in Settings', () => {
  it.each(['member', 'admin', 'operator'])('keeps one live setup action for %s', role => {
    const missing = signal(2);
    const open = vi.fn();
    const closeSideMenu = vi.fn();
    const menu = Object.assign(Object.create(SideMenuComponent.prototype), {
      isPrivilegedWorkspaceMode: () => role !== 'member',
      isOperatorMode: () => role === 'operator',
      isAdminMode: () => role === 'admin',
      deploymentBranding: () => ({ productName: 'MyScoutee' }),
      pwaService: { appVersionLabel: signal('v1.6.2') },
      appSetupStore: {
        missingCount: missing, launcherIcon: () => 'install_mobile',
        launcherPalette: () => 'violet', open
      },
      helpCenterService: { activeVersionLabel: () => '', hasActiveRevision: () => true },
      privacyPolicy: { activeVersionLabel: () => '' },
      termsPolicy: { activeVersionLabel: () => '' },
      notificationCenterStore: {
        unreadCount: () => 0, muted: () => false,
        permissionActionPending: () => false, permissionBusy: () => false
      },
      accountLocationMissing: () => false,
      connectionOffline: () => false,
      explanationGuide: { enabled: () => true },
      closeSideMenu
    });
    menu.settingsMenuItems = computed(() => menu.buildSettingsMenuItems());
    expect(menu.settingsMenuItems()).toContainEqual(expect.objectContaining({
      id: 'report-bugs', counter: 'v1.6.2'
    }));
    const header = () => menu.buildNavigatorHeaderActionMenuModel().groups[0].items;
    expect(header().map((item: { id: string }) => item.id))
      .toEqual(['notifications', 'explanations', 'settings']);
    const actions = () => header().find((item: { id: string }) => item.id === 'settings')
      .items.filter((item: { id: string }) => item.id === 'permissions');
    expect(actions()).toEqual([expect.objectContaining({
      label: 'app.setup.title', icon: 'install_mobile', surface: 'tinted', palette: 'violet', counter: { value: 2 }
    })]);
    missing.set(0);
    expect(actions()).toEqual([expect.objectContaining({ counter: null })]);
    menu.onNavigatorHeaderActionMenuSelect({ id: actions()[0].id });
    expect(closeSideMenu).toHaveBeenCalledOnce();
    expect(open).toHaveBeenCalledOnce();
  });
});
