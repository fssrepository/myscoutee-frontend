import { signal } from '@angular/core';
import { AdminMenuStore } from '../../context/stores/admin/admin-menu.store';
import { MemberMenuStore } from '../../context/stores/app/member-menu.store';
import { SideMenuComponent } from './side-menu.component';

function choice<T extends string>(id: T) {
  return { id, item: { id }, sourceEvent: new Event('click', { cancelable: true }) };
}

function setup() {
  const role = signal('member');
  const status = signal('public');
  const stores = {
    adminMenuStore: new AdminMenuStore(), memberMenuStore: new MemberMenuStore(),
    operatorMenuStore: { open: vi.fn(), closePopup: vi.fn() },
    serverActionsUnavailable: signal(false), accountLocationMissing: signal(false),
    menuUser: () => ({ profileStatus: status() }),
    isAdminMode: () => role() === 'admin', isOperatorMode: () => role() === 'operator',
    menuOpenRef: signal(true), canToggleAvatarMenu: signal(true),
    profileStore: {
      openProfileEditor: vi.fn(), openImpressionsPopup: vi.fn(), openSettingsPopup: vi.fn(),
      closeProfileEditor: vi.fn(), profileEditorOpen: signal(false), profileEditorComponent: signal<unknown>(null)
    },
    userProfileStore: { activeUserId: signal('me'), activeUserProfile: signal<unknown>(null), getUserProfile: vi.fn() },
    usersService: { loadUserById: vi.fn() }, runtimeStore: { setOnlineState: vi.fn() },
    groupWorkspaces: { select: vi.fn() }, modeSaveFailed: signal(true),
    paymentMethodsPopupStore: { openHistory: vi.fn() },
    communityGroups: { open: vi.fn() }, cases: { open: vi.fn() }, services: { open: vi.fn() },
    photoFeedStore: { open: vi.fn() }, campaigns: { open: vi.fn() },
    notificationCenterStore: { open: vi.fn(), setDragPosition: vi.fn(), dismissAttention: vi.fn() },
    offlineAttentionDismissed: signal(false), explanationGuide: { toggleEnabled: vi.fn() },
    privacyPolicy: { prepareOpen: vi.fn() }, termsPolicy: { prepareOpen: vi.fn() },
    helpCenterService: { preload: vi.fn(), hasActiveRevision: signal(false) },
    mingleStore: { openCurrentTable: vi.fn() }, deploymentBranding: () => ({ productName: 'Test' })
  };
  const menu = Object.assign(Object.create(SideMenuComponent.prototype), stores) as SideMenuComponent;
  return { ...stores, menu, role, status };
}

describe('Side menu actions', () => {
  it.each([
    ['adminModeration', 'content-moderation'], ['adminReports', 'reports'], ['adminFeedback', 'feedback'],
    ['adminJobs', 'notifications'], ['adminParams', 'params'], ['adminPaymentSimulator', 'payment-simulator'],
    ['adminPaymentAuthorizations', 'payment-authorizations'], ['adminContent', 'help-editor'],
    ['adminArticle', 'idea-editor'], ['adminStats', 'stats'], ['adminMetrics', 'monitoring'], ['adminGraph', 'affinity-graph']
  ] as const)('opens %s only when available', (id, destination) => {
    const s = setup();
    s.serverActionsUnavailable.set(true);
    s.menu['onAdminNavigatorMenuSelect'](choice(id));
    expect(s.adminMenuStore.activePopup()).toBeNull();
    s.serverActionsUnavailable.set(false);
    s.menu['onAdminNavigatorMenuSelect'](choice(id));
    expect(s.adminMenuStore.activePopup()).toBe(destination);
  });

  it('keeps admin support separate from the member activity, asset and feedback destinations', () => {
    const { menu, memberMenuStore: member, serverActionsUnavailable, status, paymentMethodsPopupStore, menuOpenRef } = setup();
    menu['onAdminNavigatorMenuSelect'](choice('adminChat'));
    expect(member.navigatorActivitiesRequest()).toMatchObject({ primaryFilter: 'chats', adminServiceOnly: true });
    serverActionsUnavailable.set(true);
    menu['onNavigatorMenuSelect'](choice('tickets'));
    expect(member.navigatorAssetRequest()?.assetFilter).toBe('Ticket');
    menu['onNavigatorMenuSelect'](choice('events'));
    expect(member.navigatorActivitiesRequest()?.primaryFilter).toBe('chats');
    serverActionsUnavailable.set(false);
    menu['onNavigatorMenuSelect'](choice('events'));
    expect(member.navigatorActivitiesRequest()).toMatchObject({ primaryFilter: 'events', eventScope: 'all' });
    menu['onNavigatorMenuSelect'](choice('assets'));
    expect(member.navigatorAssetRequest()?.assetFilter).toBe('Transport');
    menu['onNavigatorMenuSelect'](choice('feedback'));
    expect(member.navigatorFeedbackRequest()).not.toBeNull();
    const payment = choice('payment-history');
    menu['onNavigatorMenuSelect'](payment);
    expect(payment.sourceEvent.defaultPrevented).toBe(true);
    expect(menuOpenRef()).toBe(false);
    status.set('blocked');
    menu['onNavigatorMenuSelect'](choice('payment-history'));
    menu['onNavigatorMenuSelect'](choice('tickets'));
    expect(member.navigatorAssetRequest()?.assetFilter).toBe('Transport');
    expect(paymentMethodsPopupStore.openHistory).toHaveBeenCalledOnce();
  });

  it('dispatches each community shortcut to its owner and preserves Followed in Explore', () => {
    const s = setup();
    for (const id of ['feed', 'followed', 'campaigns', 'groups', 'services', 'cases']) {
      s.menu['onNavigatorCommunityMenuSelect'](choice(id));
    }
    for (const store of [s.photoFeedStore, s.campaigns, s.services, s.cases, s.communityGroups]) {
      expect(store.open).toHaveBeenCalledOnce();
    }
    expect(s.memberMenuStore.activitiesNavigationRequest()).toEqual({ type: 'eventExplore', followedOnly: true });
    s.menu['openCurrentMingleTable'](new Event('click'));
    expect(s.mingleStore.openCurrentTable).toHaveBeenCalledOnce();
    s.menu['selectWorkspace'](choice('group'));
    s.menu['selectWorkspace'](choice('main'));
    expect(s.groupWorkspaces.select.mock.calls).toEqual([['group'], [null]]);
    expect(s.modeSaveFailed()).toBe(false);
  });

  it('respects disabled avatars and closes the operator popup before editing', () => {
    const s = setup();
    const click = new Event('click');
    s.menu['onAvatarMenuSelect'](choice('navigator-avatar'));
    expect(s.menuOpenRef()).toBe(true);
    s.menu['onAvatarMenuSelect']({ ...choice('navigator-avatar'), context: { kind: 'toggle-menu' } });
    expect(s.menuOpenRef()).toBe(false);
    s.canToggleAvatarMenu.set(false);
    s.menu['onOperatorCommunityMenuSelect'](choice('operator-community'));
    s.canToggleAvatarMenu.set(true);
    s.menu['onOperatorCommunityMenuSelect'](choice('operator-community'));
    expect(s.operatorMenuStore.open).toHaveBeenCalledExactlyOnceWith('community');
    s.menu['openNavigatorHeaderProfile'](click);
    s.serverActionsUnavailable.set(true);
    s.menu['openNavigatorHeaderProfile'](click);
    s.serverActionsUnavailable.set(false);
    s.status.set('blocked');
    s.menu['openNavigatorHeaderProfile'](click);
    expect(s.profileStore.openProfileEditor).toHaveBeenCalledOnce();
    s.role.set('admin');
    s.menu['openNavigatorHeaderProfile'](click);
    s.role.set('operator');
    s.menu['openNavigatorHeaderProfile'](click);
    expect(s.operatorMenuStore.closePopup).toHaveBeenCalledOnce();
    expect(s.profileStore.openProfileEditor).toHaveBeenCalledTimes(3);
    s.menu['closeLoadingProfile'](click);
    s.profileStore.profileEditorOpen.set(true);
    s.menu['closeLoadingProfile'](click);
    s.profileStore.profileEditorComponent.set({});
    s.menu['closeLoadingProfile'](click);
    expect(s.profileStore.closeProfileEditor).toHaveBeenCalledOnce();
  });

  it('loads the active profile for impressions only if both profile sources are empty', () => {
    const s = setup();
    const open = () => s.menu['openImpressions'](new Event('click'));
    s.status.set('blocked');
    open();
    expect(s.profileStore.openImpressionsPopup).not.toHaveBeenCalled();
    s.status.set('public');
    open();
    s.userProfileStore.activeUserProfile.set({ id: 'me' });
    open();
    s.userProfileStore.getUserProfile.mockReturnValue({ id: 'me' });
    open();
    expect(s.usersService.loadUserById).toHaveBeenCalledExactlyOnceWith('me');
    expect(s.profileStore.openImpressionsPopup).toHaveBeenCalledTimes(3);
  });
});

describe('Header settings and notifications', () => {
  it('only preloads the chosen help or policy revision', () => {
    const s = setup();
    const select = s.menu['onNavigatorHeaderActionMenuSelect'].bind(s.menu);
    select(choice('settings'));
    select(choice('report-bugs'));
    select(choice('help'));
    expect(s.profileStore.openSettingsPopup).not.toHaveBeenCalled();
    s.helpCenterService.hasActiveRevision.set(true);
    for (const id of ['help', 'feedback', 'privacy', 'terms'] as const) select(choice(id));
    expect(s.profileStore.openSettingsPopup.mock.calls).toEqual([['help'], ['feedback'], ['privacy'], ['terms']]);
    expect(s.helpCenterService.preload).toHaveBeenCalledExactlyOnceWith('help');
    expect(s.privacyPolicy.prepareOpen).toHaveBeenCalledOnce();
    expect(s.termsPolicy.prepareOpen).toHaveBeenCalledOnce();
    select(choice('explanations'));
    expect(s.explanationGuide.toggleEnabled).toHaveBeenCalledOnce();
  });

  it('uses the same notification center from the header and the floating button', () => {
    const s = setup();
    const { menu, notificationCenterStore: center } = s;
    menu['onWindowOffline']();
    menu['onWindowOnline']();
    expect(s.runtimeStore.setOnlineState.mock.calls).toEqual([[false], [true]]);
    menu['onNotificationAttentionSelect'](choice('other'));
    s.accountLocationMissing.set(true);
    menu['onNavigatorHeaderActionMenuSelect'](choice('notifications'));
    expect(center.open).not.toHaveBeenCalled();
    s.accountLocationMissing.set(false);
    menu['onNotificationAttentionSelect'](choice('notification-attention'));
    expect(center.open).toHaveBeenCalledOnce();
    expect(s.menuOpenRef()).toBe(false);
    menu['onNotificationDragPositionChange']({ x: 4, y: 1 });
    expect(center.setDragPosition).toHaveBeenCalledWith({ x: 4, y: 1 });
    menu['dismissNotificationLauncher']();
    expect(center.dismissAttention).toHaveBeenCalledOnce();
    expect(s.offlineAttentionDismissed()).toBe(true);
    s.menuOpenRef.set(true);
    menu['onCloseMenu']();
    expect(s.menuOpenRef()).toBe(false);
    expect(menu['notificationLauncherAriaLabel'](2.5, true)).toBe('Open notifications, 2 new, alerts muted');
    expect(menu['notificationLauncherAriaLabel'](1, false)).toBe('Open notifications, 1 new');
    expect(menu['notificationLauncherAriaLabel'](-1, false)).toBe('Open notifications');
    expect(menu['notificationLauncherAriaLabel'](0, true)).toBe('Open notifications, alerts muted');
  });

  it.each(['native', 'web', 'email'])('shares the deployment address using %s', method => {
    const s = setup();
    const share = vi.fn();
    const location = { origin: 'https://example.test', href: '' };
    const base = document.createElement('base');
    base.href = '/product/';
    if (method !== 'email') document.head.appendChild(base);
    vi.stubGlobal('window', { location, MyScouteeNativeShare: method === 'native' ? { share } : undefined });
    vi.stubGlobal('navigator', method === 'email' ? {} : { share });
    try {
      s.menu['onNavigatorHeaderActionMenuSelect'](choice('share'));
      const url = location.origin + '/product/';
      if (method === 'native') expect(share).toHaveBeenCalledExactlyOnceWith('Test', expect.any(String), url);
      if (method === 'web') expect(share).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ title: 'Test', url }));
      if (method === 'email') {
        expect(location.href).toContain('mailto:?subject=Test');
        expect(decodeURIComponent(location.href)).toContain('https://example.test/');
      }
    } finally { base.remove(); vi.unstubAllGlobals(); }
  });
});
