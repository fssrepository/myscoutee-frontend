import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ContactChatAccessState } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/chat/contact-chat-access.store';
import { ActivitiesEventsController } from './templates/event/activities-event-template.component';
import { ActivitiesPopupComponent } from './activities-popup.component';
import type { ActivityMemberDTO } from '../../../shared/core/contracts/common/activity.interface';
import { POPUP_ADAPTERS, POPUP_WARMUP } from '../../../shared/ui/context/popup-adapter-loaders';
import { ContactChatAccessStore } from '../../../shared/ui/context/stores/chat/contact-chat-access.store';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';
import { WorkspaceProfileStore } from '../../../shared/ui/context/stores/profile/workspace-profile.store';
import { ContactsService } from '../../../shared/core/base/services/accounts/contacts.service';
import { GroupWorkspaceContextService } from '../../../shared/core/base/services/groups/group-workspace-context.service';
import { ActivityInvitePopupStore } from '../../../shared/ui/context/stores/activity/activity-invite-popup.store';
import { ActivityStore } from '../../../shared/ui/context/stores/activity/activity.store';
import { cloneChatCounters } from '../../../shared/ui/context/stores/app/workspace-profile.utils';

describe('Activity list parallel feature loading', () => {
  it.each([true, false])('uses the existing invitation action for a request (accept=%s)', accept => {
    const activitiesEvents = { runActivityItemApproveAction: vi.fn(), runActivityItemSecondaryAction: vi.fn() };
    const component = Object.assign(Object.create(ActivitiesPopupComponent.prototype), { activitiesEvents });
    component.onInvitationDecision({ eventId: 'evt', title: 'Dinner', accept });
    const { runActivityItemApproveAction: approve, runActivityItemSecondaryAction: reject } = activitiesEvents;
    expect(accept ? approve : reject).toHaveBeenCalledWith({ id: 'evt', title: 'Dinner', smartListKey: 'invitations:evt' });
    expect(accept ? reject : approve).not.toHaveBeenCalled();
  });

  it('keeps profile counters and actions available while the first chat page is pending', async () => {
    const userProfileStore = { activeUserId: () => 'me', activeUserProfile: () => ({
      id: 'me', activities: { contactRequestsPending: 2, invitations: 3, blockedCount: 1 }
    }) };
    const loadChatAccess = vi.fn();
    TestBed.configureTestingModule({ providers: [
      { provide: ContactsService, useValue: { loadChatAccess } },
      { provide: WorkspaceUserProfileStore, useValue: userProfileStore },
      { provide: WorkspaceProfileStore, useValue: { contactsPopupOpen: () => false } },
      { provide: GroupWorkspaceContextService, useValue: { accountId: (id: string) => id } }
    ] });
    const chatAccess = TestBed.inject(ContactChatAccessStore);
    const { requestsOpen, blockedOpen } = chatAccess;
    const activityStore = TestBed.inject(ActivityStore);
    let finish!: () => void;
    const page = new Promise(resolve => { finish = () => resolve({ items: [], total: 0 }); });
    const loadActivityChats = vi.fn(() => page);
    const loadActivityRates = vi.fn();
    const toolbar = [{ kind: 'menu', id: 'chat-context' }];
    const component = Object.assign(Object.create(ActivitiesPopupComponent.prototype), {
      activitiesPrimaryFilter: () => 'chats',
      activitiesStore: { activitiesPrimaryFilter: () => 'chats', activitiesAdminServiceOnly: () => false },
      activitiesPopupHeaderControls: () => [],
      isMobileView: signal(false),
      activitiesPopupToolbarControls: () => [...toolbar],
      activitiesChatContextFilterLabel: () => 'Events',
      activitiesHeaderLineOne: () => 'Chats',
      activitiesHeaderLineTwo: () => '',
      chatAccess, activityStore, userProfileStore,
      profileStore: { openContactsPopup: vi.fn() },
      runtimeStore: { isDataSourceAvailable: () => true },
      activitiesService: { loadActivityChats, loadActivityRates },
      popupAdapters: { prepare: vi.fn() },
      activitiesSmartList: { convertItems: (items: unknown[]) => items }
    });
    const pending = component.loadActivitiesSmartListPage({ page: 0, pageSize: 20 });
    const popup = component.activitiesPopupModel();
    TestBed.tick();
    expect(popup.subtitle).toBe('Chats');
    expect(loadActivityChats).toHaveBeenCalledOnce();
    expect(loadActivityRates).not.toHaveBeenCalled();
    expect(loadChatAccess).not.toHaveBeenCalled();
    const [contacts, action, blocked] = popup.headerControls;
    expect(contacts).toMatchObject({ id: 'contacts', label: 'contacts', counter: 2, disabled: false });
    popup.onAction({ action: contacts });
    expect(component.profileStore.openContactsPopup).toHaveBeenCalledOnce();
    expect(blocked).toMatchObject({ id: 'chat-blocked', label: 'contact.chat.blocked', counter: 1 });
    popup.onAction({ action: blocked });
    expect(blockedOpen()).toBe(true);
    expect(requestsOpen()).toBe(false);
    const outgoing = popup.toolbarControls.at(-1);
    expect(outgoing).toMatchObject({ id: 'request-chat', label: 'chat.request', palette: 'green', compactOnMobile: true });
    expect(action).toMatchObject({ id: 'chat-requests', label: 'contact.chat.requests', counter: 5 });
    expect(popup.toolbarControls).toEqual([...toolbar, { ...outgoing, align: 'end' }]);
    popup.onAction({ action });
    expect(requestsOpen()).toBe(true);
    expect(component.activitiesPopupModel().toolbarControls).toEqual([...toolbar, { ...outgoing, align: 'end' }]);
    component.isMobileView.set(true);
    const mobile = component.activitiesPopupModel();
    expect(mobile.headerControls).toEqual([contacts, action, blocked]);
    expect(mobile.headerControls.map((item: { compactOnMobile: boolean }) => item.compactOnMobile)).toEqual([true, true, true]);
    expect(mobile.toolbarControls).toEqual([...toolbar, { ...outgoing, align: 'end' }]);
    component.isMobileView.set(false);
    expect(component.activitiesPopupModel().headerControls).toEqual([contacts, action, blocked]);
    activityStore.setUserCounterOverride('me', 'contactRequestsPending', 0);
    expect(component.activitiesPopupModel().headerControls[1].counter).toBe(3);
    activityStore.setUserCounterOverride('me', 'invitations', 0);
    expect(component.activitiesPopupModel().headerControls[1].counter).toBeNull();
    finish();
    await pending;
    expect(component.activitiesPopupModel().headerControls[1].counter).toBeNull();
    expect(loadActivityChats).toHaveBeenCalledOnce();
  });

  it.each([['mainEvent', 'event'], ['optionalSubEvent', 'subEvent'], ['groupSubEvent', 'group']])(
    'invites multiple members to the linked %s through its existing picker', async (channelType, ownerType) => {
      TestBed.configureTestingModule({ providers: [{ provide: POPUP_ADAPTERS, useValue: {} }] });
      const externalInvites = TestBed.inject(ActivityInvitePopupStore);
      const applyInvites = vi.fn();
      const room = { id: 'chat', channelType, ownerId: ownerType === 'event' ? 'ev' : 'child', eventId: 'ev',
        subEventId: 'stage', memberIds: ['me'], lastMessage: '' };
      const component = Object.assign(Object.create(ActivitiesPopupComponent.prototype), {
        externalInvites, activityInviteCandidatesService: { applyInvites }, userProfileStore: { activeUserProfile: signal({ id: 'me' }) }
      });
      component.onActivityMenuSelect({ id: 'inviteMembers', context: { menu: 'activity-chat', sourceItem: room } });
      const picker = externalInvites.activityInvitePopup()!;
      expect(picker).toMatchObject({ ownerType, ownerId: room.ownerId });
      expect(picker.selectionLimit).toBeUndefined();
      const selected = ['one', 'two'].map(userId => ({ userId } as ActivityMemberDTO));
      await picker.onApply!(selected);
      expect(applyInvites).toHaveBeenCalledExactlyOnceWith(room.ownerId, selected, ownerType, { eventId: 'ev', subEventId: 'stage' });
    }
  );

  it('keeps chat candidates scoped to the existing room through the real popup store', async () => {
    TestBed.configureTestingModule({ providers: [{ provide: POPUP_ADAPTERS, useValue: {} }] });
    const externalInvites = TestBed.inject(ActivityInvitePopupStore);
    const room = { id: 'existing', channelType: 'contact', memberIds: ['me', 'peer'], lastMessage: '' };
    const addContactChatMembers = vi.fn().mockResolvedValue(room);
    const onChatAvailable = vi.fn();
    const component = Object.assign(Object.create(ActivitiesPopupComponent.prototype), {
      externalInvites, chatAccess: { accountUserId: signal('me') },
      chatsService: { addContactChatMembers }, onChatAvailable
    });
    component.onActivitiesPopupAction({ action: { id: 'request-chat' } });
    expect(externalInvites.activityInvitePopup()).toMatchObject({ ownerType: 'chat', ownerId: 'me' });
    component.onActivityMenuSelect({
      id: 'inviteMembers', context: { menu: 'activity-chat', sourceItem: room }
    });
    const picker = externalInvites.activityInvitePopup()!;
    expect(picker).toMatchObject({ ownerType: 'chat', ownerId: room.id, headerTitle: 'invite.members' });
    expect(picker.selectionLimit).toBeUndefined();
    await picker.onApply!(['one', 'two'].map(userId => ({ userId } as ActivityMemberDTO)));
    expect(addContactChatMembers).toHaveBeenCalledExactlyOnceWith(room.id, ['one', 'two']);
    expect(onChatAvailable).toHaveBeenCalledExactlyOnceWith(room);
  });

  it('leaves only the selected sub-event or group using the member action', async () => {
    const open = vi.fn(), removeVisibleItemByIdentity = vi.fn();
    const applyMemberAction = vi.fn().mockResolvedValue([]);
    const component = Object.assign(Object.create(ActivitiesPopupComponent.prototype), {
      activityMembersService: { applyMemberAction }, dialogStore: { open },
      userProfileStore: { activeUserProfile: signal({ id: 'guest' }) },
      activitiesSmartList: { removeVisibleItemByIdentity }
    });
    component.activitiesEvents = new ActivitiesEventsController(component);
    for (const [channelType, ownerType] of [['groupSubEvent', 'group'], ['optionalSubEvent', 'subEvent']]) {
      const ownerId = 'event:stage:' + ownerType;
      const card = { status: channelType, smartListKey: 'chats:' + channelType + ':' + ownerId };
      const sourceItem = { id: 'room', ownerId, channelType, title: 'Stage', eventId: 'event', subEventId: 'stage',
        memberIds: ['guest'], lastMessage: '', canLeave: true };
      component.onActivityMenuSelect({ id: 'leaveResource', context: { menu: 'activity-chat', card, sourceItem } });
      const dialog = open.mock.lastCall![0];
      expect(dialog.title).toBe(`confirmation.leave.${ownerType}.chat`);
      await dialog.onConfirm();
      expect(applyMemberAction).toHaveBeenLastCalledWith({ ownerType, ownerId }, 'guest', 'remove', null,
        { eventId: 'event', subEventId: 'stage' });
      expect(removeVisibleItemByIdentity).toHaveBeenLastCalledWith(card.smartListKey);
    }
    expect(applyMemberAction).toHaveBeenCalledTimes(2);
  });

  it('leaves a linked event from Chats only after confirmed membership removal', async () => {
    const open = vi.fn(), removeVisibleItemByIdentity = vi.fn(), signalUserChatCounterSnapshot = vi.fn();
    const leaveEvent = vi.fn().mockResolvedValueOnce({ changed: false, membershipStatus: 'unchanged' })
      .mockResolvedValue({ changed: true, sourceId: 'ev', chats: 0, chatCounters: { event: 0 } });
    const component = Object.assign(Object.create(ActivitiesPopupComponent.prototype), {
      eventsService: { leaveEvent }, dialogStore: { open }, eventCheckoutDraftStore: { clear: vi.fn() },
      userProfileStore: { activeUserProfile: signal({ id: 'guest' }) },
      activityStore: { signalUserChatCounterSnapshot, emitActivityMembersSync: vi.fn() },
      activitiesSmartList: { removeVisibleItemByIdentity }, cdr: { markForCheck: vi.fn() }
    });
    component.activitiesEvents = new ActivitiesEventsController(component);
    const card = { status: 'mainEvent', smartListKey: 'chats:mainEvent:ev' };
    const sourceItem = { id: 'room', ownerId: 'ev', channelType: 'mainEvent', title: 'Event',
      memberIds: ['guest'], lastMessage: '', canLeave: true };
    component.onActivityMenuSelect({ id: 'leaveResource', context: { menu: 'activity-chat', card, sourceItem } });
    expect(open).toHaveBeenCalledOnce();
    const dialog = open.mock.calls[0][0];
    expect(dialog.title).toBe('confirmation.leave.event.chat');
    expect(leaveEvent).not.toHaveBeenCalled();
    await expect(dialog.onConfirm()).rejects.toThrow('Unable to leave event');
    expect(removeVisibleItemByIdentity).not.toHaveBeenCalled();
    expect(signalUserChatCounterSnapshot).not.toHaveBeenCalled();
    leaveEvent.mockClear();
    await dialog.onConfirm();
    expect(leaveEvent).toHaveBeenCalledExactlyOnceWith('guest', 'ev', {
      removeMembershipOnly: true, checkoutState: 'cancelled', checkoutResultState: 'deleted'
    });
    expect(signalUserChatCounterSnapshot).toHaveBeenCalledExactlyOnceWith('guest', 0, { event: 0 });
    expect(removeVisibleItemByIdentity).toHaveBeenCalledExactlyOnceWith(card.smartListKey);
  });

  it('leaves the selected private chat in place and updates counters from the same response', async () => {
    const open = vi.fn(), removeVisibleItemByIdentity = vi.fn(), signalUserChatCounterSnapshot = vi.fn();
    const chatCounters = { contacts: 1, all: 2 };
    const leaveChat = vi.fn().mockResolvedValue({ chats: 2, chatCounters });
    const chatAccess = Object.assign(Object.create(ContactChatAccessState.prototype), {
      accountUserId: signal('me'), busy: signal(false)
    });
    const component = Object.assign(Object.create(ActivitiesPopupComponent.prototype), {
      chatAccess, chatsService: { leaveChat }, dialogStore: { open },
      userProfileStore: { activeUserProfile: signal({ id: 'me' }) },
      activityStore: { signalUserChatCounterSnapshot }, activitiesSmartList: { removeVisibleItemByIdentity }
    });
    const card = { id: 'room', smartListKey: 'chats:contact:room', title: 'Private', menuActions: ['leaveResource'] };
    component.onActivityMenuSelect({ id: 'leaveResource', context: { menu: 'activity-chat', card } });
    expect(leaveChat).not.toHaveBeenCalled();
    await open.mock.calls[0][0].onConfirm();
    expect(leaveChat).toHaveBeenCalledExactlyOnceWith('room');
    expect(removeVisibleItemByIdentity).toHaveBeenCalledExactlyOnceWith(card.smartListKey);
    expect(signalUserChatCounterSnapshot).toHaveBeenCalledExactlyOnceWith('me', 2, chatCounters);
  });

  it('uses chat candidates in the multi-select picker and confirms the full selection once', async () => {
    const actor = signal('me');
    const change = vi.fn();
    const chat = { id: 'group', memberIds: ['me'] };
    const onChatAvailable = vi.fn();
    const inviteEventMembers = vi.fn().mockResolvedValue({ chat });
    const open = vi.fn();
    const openActivityInvitePopup = vi.fn();
    const component = Object.assign(Object.create(ActivitiesPopupComponent.prototype), {
      chatAccess: { accountUserId: actor, change },
      onChatAvailable, activityMembersService: { inviteEventMembers },
      externalInvites: { openActivityInvitePopup },
      dialogStore: { open }
    });
    component.onActivitiesPopupAction({ action: { id: 'request-chat' } });
    const [picker] = openActivityInvitePopup.mock.calls[0];
    expect(picker).toMatchObject({
      ownerId: 'me', ownerType: 'chat', headerTitle: 'chat.request'
    });
    expect(picker.selectionLimit).toBeUndefined();
    const peer = { userId: 'peer', name: 'Alex' };
    picker.onApply([]);
    picker.onApply([{ userId: 'me' }]);
    expect(open).not.toHaveBeenCalled();
    picker.onApply([peer, { userId: 'second', name: 'Sam' }]);
    const [group] = open.mock.calls[0];
    expect(group.message).toBe('Alex, Sam');
    expect(inviteEventMembers).not.toHaveBeenCalled();
    expect(group.input).toMatchObject({ label: 'chat.request.message', maxLength: 160 });
    await group.onConfirm('Hello both');
    expect(onChatAvailable).toHaveBeenCalledExactlyOnceWith(chat);
    expect(inviteEventMembers).toHaveBeenCalledExactlyOnceWith(
      { ownerType: 'chat', ownerId: expect.any(String) }, ['peer', 'second'], 'Hello both'
    );
    expect(change).not.toHaveBeenCalled();
    open.mockClear();
    picker.onApply([peer]);
    const [dialog] = open.mock.calls[0];
    expect(dialog).toMatchObject({ title: 'chat.request.question', message: 'Alex', confirmLabel: 'chat.request', confirmPalette: 'green' });
    expect(change).not.toHaveBeenCalled();
    await dialog.onConfirm('  ');
    expect(change).toHaveBeenCalledWith(undefined, 'peer', 'request', undefined);
    actor.set('another-account');
    picker.onApply([peer]);
    await dialog.onConfirm();
    expect(change).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('refreshes only the relevant visible list on remote approval', () => {
    const refreshVisibleItems = vi.fn().mockResolvedValue(undefined);
    const filter = signal('event');
    const component = Object.assign(Object.create(ActivitiesPopupComponent.prototype), {
      activitiesPrimaryFilter: () => 'chats', activitiesChatContextFilter: filter,
      isAdminServiceChatMode: () => false, activitiesSmartList: { refreshVisibleItems }
    });
    component.onChatAvailable(undefined);
    expect(refreshVisibleItems).not.toHaveBeenCalled();
    for (const context of ['contacts', 'all']) {
      filter.set(context);
      component.onChatAvailable(undefined);
      expect(filter()).toBe(context);
    }
    expect(refreshVisibleItems).toHaveBeenCalledTimes(2);
  });

  it('inserts the approved room only when it matches the open SmartList filter', () => {
    const upsertConvertedVisibleItem = vi.fn();
    const matches = signal(false);
    const component = Object.assign(Object.create(ActivitiesPopupComponent.prototype), {
      activitiesPrimaryFilter: () => 'chats', doesChatMatchActiveContextFilter: matches,
      activitiesSmartList: { upsertConvertedVisibleItem }
    });
    const room = { id: 'group', channelType: 'contact' };
    component.onChatAvailable(room);
    expect(upsertConvertedVisibleItem).not.toHaveBeenCalled();
    matches.set(true);
    component.onChatAvailable(room);
    expect(upsertConvertedVisibleItem).toHaveBeenCalledExactlyOnceWith(room, { loadedRange: 'before-or-within' });
  });

  it.each([
    ['unchanged', 4],
    ['read', 0],
    ['switched', null],
    ['moved', 4]
  ] as const)('applies chat page counters only to the current snapshot (%s)', async (state, expected) => {
    const activityStore = TestBed.inject(ActivityStore);
    if (state === 'moved') activityStore.setUserCounterOverride('viewer', 'chats', 4);
    const profile = signal({ id: 'viewer' });
    const component = Object.assign(Object.create(ActivitiesPopupComponent.prototype), {
      activityStore,
      activitiesPrimaryFilter: () => 'chats',
      userProfileStore: { activeUserProfile: profile },
      activitiesService: { loadActivityChats: async () => ({
        items: [], total: 0, context: { chats: 4, chatCounters: { all: 4, contacts: 4 } }
      }) }
    });
    const page = component.loadActivitiesSmartListPage({ page: 1, pageSize: 20 });
    if (state === 'read' || state === 'moved') {
      const token = activityStore.captureUserCounterSyncToken('viewer');
      activityStore.applyRealtimeCounterOverrides(token, state === 'read'
        ? { chats: 0 }
        : { chats: 4, chat: { ...cloneChatCounters(null), all: 4, event: 4 } });
    }
    if (state === 'switched') profile.set({ id: 'next' });
    await page;
    expect(activityStore.getUserCounterOverride('next', 'chats')).toBeNull();
    expect(activityStore.getUserCounterOverride('viewer', 'chats')).toBe(expected);
    if (state === 'moved') expect(activityStore.getUserCounterOverrides('viewer').chat?.contacts).toBe(0);
  });

  it.each([
    ['rates', 'loadActivityRates', 'activityRates'],
    ['chats', 'loadActivityChats', 'activityChats']
  ] as const)('starts %s data without waiting for the next popup code', async (filter, method, phase) => {
    let resolveData!: (value: any) => void;
    const data = new Promise<any>(resolve => { resolveData = resolve; });
    const request = vi.fn(() => data);
    const prepare = vi.fn();
    const controller = new AbortController();
    const component = Object.assign(Object.create(ActivitiesPopupComponent.prototype), {
      activitiesPrimaryFilter: () => filter,
      rateCounterSnapshot: signal(undefined),
      activityStore: TestBed.inject(ActivityStore),
      userProfileStore: { activeUserProfile: () => ({ id: 'viewer' }) },
      popupAdapters: { prepare },
      activitiesService: { [method]: request },
      activitiesSmartList: { convertItems: (items: unknown[]) => items }
    });
    const result = component.loadActivitiesSmartListPage({ page: 0, pageSize: 20 }, { signal: controller.signal });
    expect(request).toHaveBeenCalledOnce();
    expect(prepare).toHaveBeenCalledWith(POPUP_WARMUP[phase], controller.signal);
    resolveData({ items: [{ id: 'row' }], total: 1 });
    expect(await result).toEqual({ items: [{ id: 'row' }], total: 1, nextCursor: null });
    prepare.mockClear();
    await component.loadActivitiesSmartListPage({ page: 1, pageSize: 20 });
    expect(prepare).not.toHaveBeenCalled();
  });
});
