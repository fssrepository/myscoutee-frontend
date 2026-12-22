import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivitiesPopupComponent } from '../../../activity/components/activities-popup/activities-popup.component';
import { EventChatPopupComponent } from '../../../activity/components/event-chat-popup/event-chat-popup.component';
import { WorkspaceUsersService } from '../../../shared/core/base/services/accounts/workspace-users.service';
import { GroupWorkspaceContextService } from '../../../shared/core/base/services/groups/group-workspace-context.service';
import { ProfileExtDto, UserDto } from '../../../shared/core/contracts/accounts/workspace-user.interface';
import type { GroupWorkspace } from '../../../shared/core/contracts/groups/community-group.interface';
import { WorkspaceLocalUsersService } from '../../../shared/core/local/source/services/accounts/workspace-users.service';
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

  it('places Contacts after Chat on Lite Home and opens event conversations without the toolbar', () => {
    const activitiesStore = TestBed.inject(ActivitiesPopupStore);
    const home = {
      userProfileStore: profile, activitiesStore, activeUserId: () => member.id,
      activityStore: { getUserCounterOverrides: () => ({
        chats: 9, chat: { event: 3 }, contacts: 7, contactRequestsPending: 2
      }) },
      profileStore: { openContactsPopup: vi.fn() },
      avatarLoadedUser: { activities: { contactRequestsPending: 4 } },
      memberActionsAvailable: true, isBlockedUser: false, homeHeaderControlsReady: true,
      selectedHomeMode: () => 'single', homeSmartListQueryReady: () => true, isGameVisibilityPaused: false, isAvatarProfileSettled: true,
      selectedHomeModeIcon: () => '', selectedHomeModeLabel: () => '', homeModePalette: () => '', homeModeOptions: []
    };
    const header = HomeComponent.prototype as any;
    const items = header.homeHeaderMenuItems.call(home);
    expect(items.map((item: { id: string }) => item.id)).toEqual(['home-filter', 'home-chat', 'home-contacts']);
    expect(items[1].counter.value).toBe(3);
    expect(items[2].counter.value).toBe(2);
    header.onHomeHeaderMenuSelect.call(home, items[2]);
    header.onHomeHeaderMenuSelect.call({ ...home, homeHeaderControlsReady: false }, items[2]);
    expect(home.profileStore.openContactsPopup).toHaveBeenCalledTimes(1);
    const cleared = { ...home, activityStore: { getUserCounterOverrides: () => ({ contactRequestsPending: 0 }) } };
    expect(header.homeHeaderMenuItems.call(cleared)[2].counter).toBeNull();
    const paused = { ...home, isGameVisibilityPaused: true, homeSmartListQueryReady: () => false };
    const ready = Object.getOwnPropertyDescriptor(HomeComponent.prototype, 'homeHeaderControlsReady')!.get!;
    expect(ready.call(paused)).toBe(true);
    expect(header.homeHeaderMenuItems.call(paused).map((item: { id: string }) => item.id)).toEqual(['home-chat', 'home-contacts']);
    header.onHomeHeaderMenuSelect.call(home, items[1]);
    expect(activitiesStore.activitiesOpen()).toBe(true);
    expect(activitiesStore.activitiesChatContextFilter()).toBe('event');
    const popup = (ActivitiesPopupComponent.prototype as any).activitiesPopupModel.call({
      activitiesStore, activitiesChatContextFilterLabel: () => 'Events', activitiesHeaderLineTwo: () => ''
    });
    expect(popup.headerControls).toEqual([]);
    expect(popup.toolbarControls).toEqual([]);
    const chat = Object.assign(Object.create(EventChatPopupComponent.prototype), {
      userProfileStore: profile, session: () => null, isAdminRoleActive: () => false, isAppSupportChat: () => false
    });
    expect(chat.chatPopupHeaderControls()).toEqual([]);
    const actions = () => chat.buildComposerMenuItems().map((item: { id: string }) => item.id);
    expect(actions()).toEqual(['chat-composer-image', 'chat-composer-voice', 'chat-composer-poll']);
    profile.patchProfilePreference(member.id, { interfaceMode: 'advanced' });
    expect(actions()).toContain('chat-composer-asset');
    expect(actions()).toContain('chat-composer-event');
    expect(activitiesStore.activitiesChatContextFilter()).toBe('all');
    expect(header.homeHeaderMenuItems.call(home).map((item: { id: string }) => item.id))
      .toEqual(['home-mode', 'home-filter', 'home-history']);
  });

  it('excludes event chats and contact requests and counts invitations once in the local adapter', () => {
    const counters = (WorkspaceLocalUsersService.prototype as any).buildInitialMenuCounterOverrides.call({
      usersRepository: { queryUserById: () => member }
    }, { id: member.id, activities: {
      game: 2, chats: 5, chat: { event: 4 }, event: { all: 3 }, invitations: 2, notifications: 9, contactRequestsPending: 3
    } });
    expect(counters.menuCounters.datingAdvanced).toBe(6);
    expect(counters.chat.event).toBe(4);
    expect(counters.contactRequestsPending).toBe(3);
  });

  it('skips only Calendar and Affiliate in the Lite profile guide', () => {
    const fields = ['profile-photo', 'profile-calendar-export', 'profile-api-integration', 'profile-status', 'full-name']
      .map((id, order) => ({ id, order, screenKey: 'profile.editor', group: 'menus', i18nKey: id }));
    expect(datingGuideFields(fields, true).map(field => field.id))
      .toEqual(['profile-photo', 'profile-status', 'full-name']);
    expect(datingGuideFields(fields, false)).toEqual(fields);
  });

  it('adapts guide text and adds the new controls without mutating the Advanced guide', () => {
    const fields = ['header', 'home-filter'].map((key, order) => ({
      screenKey: 'home.game', group: 'menus', order, id: key, i18nKey: 'guide.home.game.' + key
    }));
    expect(datingGuideFields(fields, true).map(field => field.i18nKey))
      .toEqual(['guide.dating.lite.home', 'guide.home.game.home-filter', 'guide.dating.lite.chat', 'guide.navigation.menu.contacts']);
    expect(datingGuideFields(fields, false)).toEqual(fields);
    const menu = ['navigation-profile', 'navigation-workspace'].map(id => ({
      ...fields[0], screenKey: 'navigation.menu', id
    }));
    expect(datingGuideFields(menu, true).map(field => field.id)).toEqual(['navigation-profile', 'interface-mode']);
    expect(datingGuideFields(menu, false).map(field => field.id))
      .toEqual(['navigation-profile', 'interface-mode', 'navigation-workspace']);
  });
});
