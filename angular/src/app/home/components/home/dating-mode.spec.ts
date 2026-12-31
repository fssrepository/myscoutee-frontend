import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { activityPrimaryMenu } from '../../../shared/ui/converters/activity/activity-primary-menu.converter';
import { ActivitiesPopupComponent } from '../../../activity/components/activities-popup/activities-popup.component';
import { EventChatPopupComponent } from '../../../activity/components/event-chat-popup/event-chat-popup.component';
import { WorkspaceUsersService } from '../../../shared/core/base/services/accounts/workspace-users.service';
import { GroupWorkspaceContextService } from '../../../shared/core/base/services/groups/group-workspace-context.service';
import { ProfileExtDto, UserDto } from '../../../shared/core/contracts/accounts/workspace-user.interface';
import type { GroupWorkspace } from '../../../shared/core/contracts/groups/community-group.interface';
import { WorkspaceHttpUsersService } from '../../../shared/core/http/services/accounts/workspace-users.service';
import { WorkspaceLocalUsersService } from '../../../shared/core/local/source/services/accounts/workspace-users.service';
import guideFields from '../../../shared/core/local/seed/data/help-center-guide-fields.json';
import { datingGuideFields } from '../../../shared/ui/components/explanation-popup/dating-guide-fields';
import { ActivitiesPopupStore } from '../../../shared/ui/context/stores/activity/activities-popup.store';
import { ActivityStore } from '../../../shared/ui/context/stores/activity/activity.store';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';
import { HomeComponent } from './home.component';

describe('Dating interface mode', () => {
  let profile: WorkspaceUserProfileStore;
  let member: UserDto;

  beforeEach(() => {
    profile = TestBed.inject(WorkspaceUserProfileStore);
    member = Object.assign(new UserDto(), { id: 'member' });
    profile.setActiveUserProfile(member);
    profile.setProfileExt({ ...new ProfileExtDto(), profile: member });
  });
  afterEach(() => TestBed.resetTestingModule());

  it('switches locally to reach Tickets offline without a preference request', async () => {
    const saveInterfaceMode = vi.fn();
    const users = Object.create(WorkspaceUsersService.prototype, {
      userProfileStore: { value: profile }, userService: { value: { saveInterfaceMode } },
      savingInterfaceMode: { value: signal(false) }
    }) as WorkspaceUsersService;
    expect(await users.saveInterfaceMode('advanced', true)).toBe(true);
    expect(profile.datingLite()).toBe(false);
    expect(await users.saveInterfaceMode('lite', true)).toBe(true);
    expect(profile.datingLite()).toBe(true);
    expect(saveInterfaceMode).not.toHaveBeenCalled();
  });

  it('defaults legacy profiles to Lite and leaves other workspaces and blocked support alone', () => {
    const workspace = TestBed.inject(GroupWorkspaceContextService);
    expect(profile.datingLite()).toBe(true);
    for (const groupType of ['work', 'community']) {
      workspace.active.set({ groupType, profileId: member.id } as GroupWorkspace);
      expect(profile.datingModeAvailable()).toBe(false);
      expect(profile.datingLite()).toBe(false);
    }
    workspace.active.set(null);
    expect(profile.datingLite()).toBe(true);
    profile.setActiveUserProfile({ ...member, profileStatus: 'blocked' });
    expect(profile.datingModeAvailable()).toBe(false);
  });

  it.each(['dating', 'work', 'community'] as const)('keeps the active %s workspace when only Lite is offered', groupType => {
    const workspace = TestBed.inject(GroupWorkspaceContextService);
    const active = groupType === 'dating' ? null : { groupType, profileId: member.id } as GroupWorkspace;
    workspace.active.set(active);
    profile.patchProfilePreference(member.id, { interfaceMode: 'advanced' });
    workspace.interfaceModeSwitchEnabled.set(false);
    expect(profile.datingLite()).toBe(true);
    expect(profile.datingModeAvailable()).toBe(false);
    const extra = groupType === 'dating' ? [] : ['event', 'groupSupport', groupType === 'work' ? 'campaign' : 'cases'];
    expect(profile.liteChatContexts()).toEqual(['contacts', 'appSupport', ...extra]);
    expect(workspace.active()).toBe(active);
    expect(profile.getProfileExt(member.id)?.profile.interfaceMode).toBe('advanced');
    workspace.interfaceModeSwitchEnabled.set(true);
    expect(profile.datingLite()).toBe(false);
    expect(profile.datingModeAvailable()).toBe(groupType === 'dating');
    expect(workspace.active()).toBe(active);
  });

  it('leaves blocked support and administrator actions outside the member interface', () => {
    TestBed.inject(GroupWorkspaceContextService).interfaceModeSwitchEnabled.set(false);
    for (const role of [{ profileStatus: 'blocked' }, { admin: true }, { operator: true }] as const) {
      profile.setActiveUserProfile({ ...member, ...role });
      expect(profile.datingLite()).toBe(false);
      expect(profile.datingModeAvailable()).toBe(false);
    }
  });

  it('forces Lite without saving over Advanced and restores the original mode when enabled', async () => {
    const enabled = TestBed.inject(GroupWorkspaceContextService).interfaceModeSwitchEnabled;
    profile.patchProfilePreference(member.id, { interfaceMode: 'advanced' });
    const saveInterfaceMode = vi.fn();
    const users = Object.assign(Object.create(WorkspaceUsersService.prototype), {
      userProfileStore: profile, savingInterfaceMode: signal(false)
    });
    Object.defineProperty(users, 'userService', { value: { saveInterfaceMode } });
    enabled.set(false);
    expect(profile.datingModeAvailable()).toBe(false);
    expect(profile.datingLite()).toBe(true);
    expect(await users.saveInterfaceMode('lite')).toBe(false);
    expect(saveInterfaceMode).not.toHaveBeenCalled();
    expect(profile.getProfileExt(member.id)?.profile.interfaceMode).toBe('advanced');
    enabled.set(true);
    expect(profile.datingModeAvailable()).toBe(true);
    expect(profile.datingLite()).toBe(false);
  });

  it('uses the same preferences-only menu for selected and forced Lite and restores Advanced filters', () => {
    const workspace = TestBed.inject(GroupWorkspaceContextService);
    const store = TestBed.inject(ActivitiesPopupStore);
    const popup = Object.assign(Object.create(ActivitiesPopupComponent.prototype), {
      workspace, userProfileStore: profile, i18nService: { translate: (key: string) => key },
      currentRateCounters: () => ({ regular: {}, social: {} }),
      activitiesRateFilter: store.activitiesRateFilter
    });
    const primary = () => activityPrimaryMenu(store.activitiesPrimaryFilter(), profile.datingLite(), profile.activityMenuCounts())
      .items!.map(item => item.context!.value);
    for (const forced of [false, true]) {
      workspace.interfaceModeSwitchEnabled.set(!forced);
      if (forced) profile.patchProfilePreference(member.id, { interfaceMode: 'advanced' });
      store.openActivities('rates', undefined, 'pair-received');
      expect(store.activitiesRateFilter()).toBe('individual-given');
      expect(primary()).toEqual(['rates', 'chats']);
      const menu = popup.activitiesRateMenuModel();
      expect(menu.headerActions).toBeUndefined();
      expect(menu.groups).toHaveLength(1);
      expect(menu.groups[0].items.map((item: { id: string }) => item.id)).toEqual([
        'rate:individual-given', 'rate:individual-received', 'rate:individual-mutual', 'rate:individual-met'
      ]);
    }
    workspace.interfaceModeSwitchEnabled.set(true);
    store.openActivities('rates', undefined, 'pair-received');
    expect(store.activitiesRateFilter()).toBe('pair-received');
    expect(primary()).toContain('events');
    expect(popup.activitiesRateMenuModel().groups).toHaveLength(2);
    expect(popup.activitiesRateMenuModel().headerActions).toBeUndefined();
  });

  it('counts only Dating memberships in the Advanced badge, including after a refresh', () => {
    const workspace = TestBed.inject(GroupWorkspaceContextService);
    const activity = TestBed.inject(ActivityStore);
    activity.patchUserCounterOverrides(member.id, {
      menuCounters: { datingAdvanced: 12, groups_hosting: 6, groups_participation: 2 }
    });
    workspace.membershipTotals.update(counts => ({ ...counts, hosting: 1, participation: 1 }));
    expect(profile.advancedBadgeCount()).toBe(6);
    workspace.membershipTotals.update(counts => ({ ...counts, hosting: 0 }));
    expect(profile.advancedBadgeCount()).toBe(5);
    workspace.active.set({ groupType: 'work' } as GroupWorkspace);
    expect(profile.advancedBadgeCount()).toBe(0);
    expect(workspace.accountId('someone-else')).toBe('someone-else');
    workspace.accountUserId.set('account');
    workspace.active.set({ groupType: 'work', profileId: member.id } as GroupWorkspace);
    expect(workspace.accountId(member.id)).toBe('account');
  });

  it('uses the server total, updates both profile views immediately and rolls back a failed save', async () => {
    const activity = TestBed.inject(ActivityStore);
    activity.patchUserCounterOverrides(member.id, { game: 30, menuCounters: { datingAdvanced: 8 } });
    expect(profile.advancedBadgeCount()).toBe(8);
    const saveInterfaceMode = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('offline'));
    const users = Object.create(WorkspaceUsersService.prototype, {
      userProfileStore: { value: profile }, userService: { value: { saveInterfaceMode } },
      savingInterfaceMode: { value: signal(false) }
    }) as WorkspaceUsersService;
    const saved = users.saveInterfaceMode('advanced');
    expect(profile.datingLite()).toBe(false);
    expect(profile.getProfileExt(member.id)?.profile.interfaceMode).toBe('advanced');
    expect(profile.advancedBadgeCount()).toBe(8);
    expect(await users.saveInterfaceMode('lite')).toBe(false);
    expect(await saved).toBe(true);
    expect(saveInterfaceMode).toHaveBeenCalledExactlyOnceWith(member.id, 'advanced');
    const failed = users.saveInterfaceMode('lite');
    expect(profile.datingLite()).toBe(true);
    expect(await failed).toBe(false);
    expect(profile.activeUserProfile()?.interfaceMode).toBe('advanced');
    expect(profile.getProfileExt(member.id)?.profile.interfaceMode).toBe('advanced');
    expect(activity.getUserCounterOverrides(member.id).game).toBe(30);
    activity.patchUserCounterOverrides(member.id, { menuCounters: { datingAdvanced: 0 } });
    expect(profile.advancedBadgeCount()).toBe(0);
  });

  it.each([true, false])('keeps Game settings across visibility changes with enabled=%s', async enabled => {
    const settings = { enabled, newContacts: false, met: enabled, excludeAfterSecondMeeting: true };
    const home = Object.assign(Object.create(HomeComponent.prototype), {});
    let visibility = 'public';
    Object.defineProperties(home, {
      avatarLoadedUser: { value: { id: member.id, gameSettings: settings } },
      isAvatarProfileSettled: { value: true }, isBlockedUser: { value: false },
      homeHeaderControlsReady: { value: true }
    });
    Object.assign(home, {
      workspace: { isCommunity: () => false }, resolvedActiveProfileStatus: () => visibility,
      gameDraft: signal({}),
      savingGame: signal(false), gameSaveError: signal(false), activeUserId: () => member.id,
      usersService: { saveGameSettings: vi.fn() }, reloadHomeSmartListAfterProfileSave: vi.fn(),
      closeLocalPopup: () => { home.localPopup = null; }
    });
    const open = () => home.onHomeHeaderMenuSelect({ context: { action: 'game' } });
    open();
    home.toggleGameChoice({ id: 'newContacts' });
    for (visibility of ['friends only', 'inactive']) {
      await home.applyGameSettings();
      home.closeLocalPopup();
      open();
      expect(home.localPopup).toBeNull();
    }
    expect(home.usersService.saveGameSettings).not.toHaveBeenCalled();
    visibility = 'public';
    open();
    expect(home.gameDraft()).toEqual(settings);
    home.toggleGameChoice({ id: 'enabled' });
    expect(home.gameDraft()).toEqual(settings);
    home.toggleGameChoice({ id: 'met' });
    await home.applyGameSettings();
    expect(home.usersService.saveGameSettings).toHaveBeenCalledExactlyOnceWith({ ...settings, enabled: !enabled, met: !enabled });
    expect(home.reloadHomeSmartListAfterProfileSave).not.toHaveBeenCalled();
  });

  it('distinguishes paused discovery from Game off', () => {
    const home = Object.create(HomeComponent.prototype);
    const gameSettings = { enabled: true, newContacts: false, met: true, excludeAfterSecondMeeting: false };
    Object.defineProperty(home, 'avatarLoadedUser', { value: { gameSettings } });
    expect(home.gameOff).toBe(false);
    expect(home.homeCardsPaused).toBe(true);
    gameSettings.newContacts = true;
    expect(home.homeCardsPaused).toBe(false);
  });

  it('derives Game from either weekly choice, never the nested repeat limit', () => {
    const home = Object.assign(Object.create(HomeComponent.prototype), {
      savingGame: signal(false),
      gameDraft: signal({ enabled: true, newContacts: true, met: false, excludeAfterSecondMeeting: false })
    });
    const toggle = (id: string) => home.toggleGameChoice({ id });
    toggle('excludeAfterSecondMeeting');
    expect(home.gameDraft().excludeAfterSecondMeeting).toBe(false);
    toggle('met');
    toggle('excludeAfterSecondMeeting');
    expect(home.gameDraft()).toEqual({ enabled: true, newContacts: true, met: true, excludeAfterSecondMeeting: true });
    toggle('newContacts');
    expect(home.gameDraft().enabled).toBe(true);
    toggle('met');
    expect(home.gameDraft()).toEqual({ enabled: false, newContacts: false, met: false, excludeAfterSecondMeeting: true });
    toggle('newContacts');
    expect(home.gameDraft().enabled).toBe(true);
  });

  it('limits Lite All, launcher counts and live rows to the same visible chat contexts', () => {
    const activitiesStore = TestBed.inject(ActivitiesPopupStore);
    const activityStore = TestBed.inject(ActivityStore);
    const counts = { all: 12, event: 3, service: 6, contacts: 2, appSupport: 1 };
    activityStore.signalUserChatCounterSnapshot(member.id, 12, counts);
    activityStore.patchUserCounterOverrides(member.id, { game: 6 });
    const home = {
      userProfileStore: profile, activitiesStore, activeUserId: () => member.id, activityStore,
      canOpenHistory: true, openHistory: vi.fn(),
      avatarLoadedUser: { activities: { contactRequestsPending: 4 } },
      memberActionsAvailable: true, isBlockedUser: false, homeHeaderControlsReady: true,
      homeSmartListQueryReady: () => true, isGameVisibilityPaused: false, isAvatarProfileSettled: true
    };
    const header = HomeComponent.prototype as any;
    const items = header.homeHeaderMenuItems.call(home);
    expect(items.map((item: { id: string }) => item.id)).toEqual(['home-game', 'home-filter', 'home-history', 'home-chat']);
    expect(items[0].counter.value).toBe(1);
    expect(items[2].counter.value).toBe(6);
    expect(items[3].counter.value).toBe(3);
    header.onHomeHeaderMenuSelect.call(home, items[2]);
    expect(home.openHistory).toHaveBeenCalledOnce();
    activityStore.signalUserChatCounterSnapshot(member.id, 9, { all: 9, event: 3, service: 6 });
    expect(header.homeHeaderMenuItems.call(home)[3].counter).toBeNull();
    activityStore.signalUserChatCounterSnapshot(member.id, 12, counts);
    const paused = { ...home, isGameVisibilityPaused: true, homeSmartListQueryReady: () => false };
    const ready = Object.getOwnPropertyDescriptor(HomeComponent.prototype, 'homeHeaderControlsReady')!.get!;
    expect(ready.call(paused)).toBe(true);
    const pausedControls = [
      { id: 'home-game', disabled: true },
      { id: 'home-history', disabled: false },
      { id: 'home-chat', disabled: false }
    ];
    expect(header.homeHeaderMenuItems.call(paused)).toMatchObject(pausedControls);
    expect(items[0]).toMatchObject({ label: 'game.settings.button', icon: 'settings', ariaLabel: 'game.settings.title' });
    const gameSettings = { enabled: true, newContacts: true, met: true, excludeAfterSecondMeeting: true };
    const gameButton = () => header.homeHeaderMenuItems.call({ ...home, avatarLoadedUser: { gameSettings } })[0];
    expect(gameButton().counter.value).toBe(3);
    gameSettings.met = false;
    expect(gameButton().counter.value).toBe(1);
    const off = { ...home, avatarLoadedUser: { gameSettings: { enabled: false, newContacts: false, met: false, excludeAfterSecondMeeting: true } } };
    expect(header.homeHeaderMenuItems.call(off)[0]).toMatchObject({ disabled: false, counter: null });
    header.onHomeHeaderMenuSelect.call(home, items[3]);
    expect(activitiesStore.activitiesOpen()).toBe(true);
    expect(activitiesStore.activitiesChatContextFilter()).toBe('all');
    const popup = Object.assign(Object.create(ActivitiesPopupComponent.prototype), {
      userProfileStore: profile, workspace: { isWork: () => false, isCommunity: () => false },
      activitiesPrimaryFilter: () => 'chats',
      activityStore, activitiesStore,
      profileCounters: () => ({ overrides: activityStore.getUserCounterOverrides(member.id) })
    });
    const primary = () => activityPrimaryMenu(activitiesStore.activitiesPrimaryFilter(), profile.datingLite(), profile.activityMenuCounts())
      .items!.map(item => item.context!.value);
    expect(primary()).toEqual(['rates', 'chats']);
    for (const key of ['all', 'contacts', 'appSupport'] as const) {
      expect(popup.isChatContextAvailable(key)).toBe(true);
      activitiesStore.setActivitiesChatContextFilter(key);
      expect(activitiesStore.activitiesChatContextFilter()).toBe(key);
    }
    for (const key of ['event', 'subEvent', 'group', 'service', 'groupSupport']) {
      expect(popup.isChatContextAvailable(key)).toBe(false);
    }
    expect(popup.activitiesChatContextFilterCount('all')).toBe(3);
    expect(popup.activitiesChatContextFilterCount('event')).toBe(0);
    popup.activitiesChatContextFilter = () => activitiesStore.activitiesChatContextFilter();
    const chatMenu = () => popup.activitiesChatContextMenuItems();
    expect(chatMenu().map((item: {label: string}) => item.label)).toEqual(['all', 'private', 'app.support']);
    expect(chatMenu()[1]).toMatchObject({ icon: 'handshake', palette: 'purple', context: { value: 'contacts' } });
    expect(popup.activitiesChatContextFilterCount('service')).toBe(0);
    activitiesStore.setActivitiesChatContextFilter('all');
    expect(popup.chatPageContextFilter()).toEqual(['contacts', 'appSupport']);
    expect(popup.doesChatMatchActiveContextFilter({ channelType: 'mainEvent' })).toBe(false);
    expect(popup.doesChatMatchActiveContextFilter({ channelType: 'contact' })).toBe(true);
    expect(popup.doesChatMatchActiveContextFilter({ channelType: 'appSupport' })).toBe(true);
    const chat = Object.assign(Object.create(EventChatPopupComponent.prototype), {
      userProfileStore: profile, session: () => null, isAdminRoleActive: () => false, isAppSupportChat: () => false
    });
    expect(chat.chatPopupHeaderControls()).toEqual([]);
    const actions = () => chat.buildComposerMenuItems().map((item: { id: string }) => item.id);
    expect(actions()).toEqual(['chat-composer-image', 'chat-composer-voice', 'chat-composer-poll']);
    profile.patchProfilePreference(member.id, { interfaceMode: 'advanced' });
    expect(header.homeHeaderMenuItems.call(paused)).toMatchObject(pausedControls);
    expect(primary()).toEqual(['rates', 'chats', 'events', 'assets']);
    for (const key of ['event', 'subEvent', 'group', 'service', 'groupSupport']) {
      expect(popup.isChatContextAvailable(key)).toBe(true);
    }
    expect(popup.activitiesChatContextFilterCount('all')).toBe(12);
    expect(popup.chatPageContextFilter()).toBe('all');
    expect(popup.doesChatMatchActiveContextFilter({ channelType: 'mainEvent' })).toBe(true);
    expect(chatMenu().slice(0, 3).map((item: {label: string}) => item.label)).toEqual(['all', 'private', 'event']);
    expect(popup.activitiesChatContextFilterCount('event')).toBe(3);
    expect(popup.activitiesChatContextFilterCount('service')).toBe(6);
    expect(actions()).toContain('chat-composer-asset');
    expect(actions()).toContain('chat-composer-event');
    expect(activitiesStore.activitiesChatContextFilter()).toBe('all');
    expect(header.homeHeaderMenuItems.call(home).map((item: { id: string }) => item.id))
      .toEqual(['home-game', 'home-filter', 'home-history', 'home-chat']);
  });

  it('opens the existing support conversation from the blocked account Home', async () => {
    const chat = { id: 'c-support-admin-member', title: 'Support' };
    const actions = { openActivities: vi.fn(), openEventChat: vi.fn(), homeChatItem: TestBed.inject(ActivitiesPopupStore).homeChatItem };
    const home = Object.assign(Object.create(HomeComponent.prototype), {
      activitiesStore: actions, chatsService: { queryChatById: vi.fn().mockResolvedValue(chat) }
    });
    Object.defineProperties(home, {
      avatarLoadedUser: { value: member }, isBlockedUser: { value: true }, memberActionsAvailable: { value: true },
      isAvatarProfileSettled: { value: true }, isAccountReactivationPending: { value: false }
    });
    const items = home.homeHeaderMenuItems();
    expect(items).toMatchObject([{ id: 'home-chat', label: 'app.support', disabled: false }]);
    home.onHomeHeaderMenuSelect(items[0]);
    await vi.waitFor(() => expect(actions.openEventChat).toHaveBeenCalledOnce());
    expect(home.chatsService.queryChatById).toHaveBeenCalledWith(chat.id);
    expect(actions.openEventChat.mock.calls[0][0].chatId).toBe(chat.id);
  });

  it('keeps the profile asset total through HTTP login and updates it when a category changes', () => {
    const http = Object.create(WorkspaceHttpUsersService.prototype);
    const counters = http.buildInitialMenuCounterOverrides(member, {
      asset: { all: 6, cars: 1, accommodation: 2, supplies: 3, tickets: 4 }
    });
    const activity = TestBed.inject(ActivityStore);
    activity.patchUserCounterOverrides(member.id, counters);
    expect(profile.activityMenuCounts().assets).toBe(6);
    activity.signalUserAssetBucketCount(member.id, 'Supplies', 1);
    expect(profile.activityMenuCounts().assets).toBe(4);
    activity.signalUserTicketBucketCount(member.id, 9);
    expect(profile.activityMenuCounts().assets).toBe(4);
  });

  it('counts assets, tickets and events once without Home shortcuts in the local adapter', () => {
    const counters = (WorkspaceLocalUsersService.prototype as any).buildInitialMenuCounterOverrides({ id: member.id, activities: {
      cars: 1, accommodation: 2, supplies: 3, tickets: 4, game: 2, chats: 5, chat: { event: 4 }, event: { all: 3 }, invitations: 2, notifications: 9, contactRequestsPending: 3
    } }, null);
    expect(counters.asset.all).toBe(6);
    expect(counters.menuCounters.datingAdvanced).toBe(13);
    expect(counters.chat.event).toBe(4);
    expect(counters.contactRequestsPending).toBe(3);
  });

  it.each([true, false])('uses the visible profile and chat guide targets with Lite=%s', lite => {
    const ids = (screen: 'profile.editor' | 'profile.view' | 'contacts' | 'chats') =>
      datingGuideFields(guideFields[screen], lite).map(field => field.id);
    expect(ids('profile.editor')).toContain('profile-visibility');
    expect(ids('profile.editor')).not.toContain('profile-status:trigger');
    expect(ids('profile.view')).toContain('report-user');
    expect(ids('contacts')).not.toContain('contacts-buckets:trigger');
    expect(ids('chats')).toEqual(expect.arrayContaining(['chat-requests', 'chat-requests-list', 'chat-blocked']));
    for (const id of ['profile-calendar-export', 'profile-api-integration']) {
      expect(ids('profile.editor').includes(id)).toBe(!lite);
    }
  });

  it('adapts guide text and adds the new controls without mutating the Advanced guide', () => {
    const fields = ['header', 'home-filter'].map((key, order) => ({
      screenKey: 'home.game', group: 'menus', order, id: key, i18nKey: 'guide.home.game.' + key
    }));
    expect(datingGuideFields(fields, true).map(field => field.i18nKey))
      .toEqual(['guide.dating.lite.home', 'guide.home.game.home-filter', 'guide.dating.lite.chat']);
    expect(datingGuideFields(fields, false).map(field => field.id)).toEqual(['header', 'home-filter', 'home-chat']);
    expect(fields).toHaveLength(2);
    const menu = ['navigation-profile', 'navigation-workspace'].map(id => ({
      ...fields[0], screenKey: 'navigation.menu', id
    }));
    expect(datingGuideFields(menu, true, false).map(field => field.id)).toEqual(['navigation-profile']);
    expect(datingGuideFields(menu, true).map(field => field.id)).toEqual(['navigation-profile', 'interface-mode']);
    expect(datingGuideFields(menu, false).map(field => field.id))
      .toEqual(['navigation-profile', 'interface-mode', 'navigation-workspace']);
  });
});
