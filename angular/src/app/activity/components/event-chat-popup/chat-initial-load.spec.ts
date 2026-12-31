import { signal } from '@angular/core';
import { EventChatPopupComponent } from './event-chat-popup.component';

describe('Shared chat lazy initial load', () => {
  const chat = { id: 'chat', memberIds: [] };
  const request = { chatId: 'chat', serviceChat: { serviceContext: 'groupSupport', announcementId: 'announcement' } };
  let view: any;
  beforeEach(() => {
    view = Object.assign(Object.create(EventChatPopupComponent.prototype), {
      session: () => ({ request, item: chat }), loadedSessionKey: 'session', destroyed: false,
      chatLoadError: signal(null), cdr: { markForCheck: vi.fn() },
      chatsService: { ensureServiceChat: vi.fn().mockResolvedValue(chat), loadChatMessagesResult: vi.fn().mockResolvedValue({ items: [], total: 0 }) },
      patchCurrentEventChatHeader: vi.fn(), applyChatThreadMessagesPage: vi.fn(page => page),
      rebuildVisibleReadReceipts: vi.fn(), syncEventChatSummaryFromLatestMessage: vi.fn(),
      applyLoadedChatReadReceipt: vi.fn(), startLiveChatUpdates: vi.fn(), emptyChatThreadPage: () => ({ items: [], total: 0 })
    });
  });
  it.each([
    ['mainEvent', 'event', 'event'],
    ['optionalSubEvent', 'subEvent', 'event:stage'],
    ['groupSubEvent', 'group', 'event:stage:group']
  ])('opens the existing scoped member actions from the %s header', (channelType, ownerType, ownerId) => {
    const navigate = vi.fn();
    Object.assign(view, {
      memberMenuStore: { requestActivitiesNavigation: navigate }, currentChatPopupZIndex: () => 400,
      activeUserId: () => 'admin', selectedChatEventRecord: () => ({ id: 'event', adminIds: ['admin'], status: 'A' }),
      selectedChatNavigationState: () => ({ channelType, eventId: 'event', eventTitle: 'Event',
        metrics: { members: { accepted: 4, pending: 2, capacityMax: 10 } } }),
      selectedChatGroupDisplayLabel: () => 'Group', session: () => ({ item: { ...chat, channelType, ownerId } })
    });
    view.openChatHeaderControl({ id: 'members', lookup: { type: 'chat', id: 'chat' } });
    expect(navigate).toHaveBeenCalledTimes(1);
    const [target] = navigate.mock.calls[0];
    expect(target).toMatchObject({ type: 'members', ownerId, ownerType, canManage: true,
      parentZIndex: 400, acceptedMembers: 4, pendingMembers: 2, capacityTotal: 10 });
    expect(target.lookup).toBeUndefined();
    expect(target.viewOnly).not.toBe(true);
    expect(target.parentOwnerId).toBe(ownerType === 'event' ? undefined : 'event');
    view.activeUserId = () => 'guest';
    view.openChatHeaderControl({ id: 'members', lookup: { type: 'chat', id: 'chat' } });
    expect(navigate.mock.calls[1][0].canManage).toBe(false);
  });

  it('keeps the chat lookup for a private room', () => {
    const navigate = vi.fn();
    Object.assign(view, {
      memberMenuStore: { requestActivitiesNavigation: navigate }, currentChatPopupZIndex: () => 400,
      session: () => ({ item: { ...chat, channelType: 'contact', ownerId: 'private' } }),
      chatHeaderContext: () => null, chatMemberEntries: () => [],
      selectedChatNavigationState: () => ({ channelType: 'contact' })
    });
    const lookup = { type: 'chat', id: 'chat' };
    view.openChatHeaderControl({ id: 'members', lookup });
    expect(navigate).toHaveBeenCalledWith(expect.objectContaining({ lookup, viewOnly: true, onInvite: expect.any(Function) }));
  });

  it('opens the room’s Met picker without loading an address book or private approvals', async () => {
    view.userProfileStore = { activeUserId: () => 'actor' };
    view.session = () => ({ openedAtIso: 'opened', item: {
      ...chat, title: 'create.contact', channelType: 'contact', memberIds: ['actor', 'member']
    } });
    view.currentChatPopupZIndex = () => 2300;
    view.contactInviteStore = {
      openActivityInvitePopup: vi.fn(), ensureAssetMemberPickerPopupLoaded: vi.fn()
    };
    await view.openContactChatInvite();
    const [picker] = view.contactInviteStore.openActivityInvitePopup.mock.calls[0];
    expect(picker.title).toBe('create.contact');
    expect(picker).toMatchObject({ ownerId: 'chat', ownerType: 'chat', initialSelection: [] });
    expect(picker.initialCandidates).toBeUndefined();
  });
  it('resolves the service chat inside the lazy loader before loading messages', async () => {
    await view.loadInitialChatThreadPage({ page: 0 }, 'session');
    expect(view.chatsService.ensureServiceChat).toHaveBeenCalledWith(request.serviceChat);
    expect(view.chatsService.loadChatMessagesResult).toHaveBeenCalledWith(chat, { page: 0 });
    expect(view.patchCurrentEventChatHeader).toHaveBeenCalledOnce();
    expect(view.chatLoadError()).toBeNull();
  });
  it('loads known chats without an ensure request', async () => {
    view.session = () => ({ request: { chatId: 'chat' }, item: chat });
    await view.loadInitialChatThreadPage({ page: 0 }, 'session');
    expect(view.chatsService.ensureServiceChat).not.toHaveBeenCalled();
    expect(view.chatsService.loadChatMessagesResult).toHaveBeenCalledOnce();
  });
  it.each(['ensure', 'messages'])('shows %s failures in the shared list without starting live updates', async failure => {
    if (failure === 'ensure') view.chatsService.ensureServiceChat.mockResolvedValue(null);
    else view.chatsService.loadChatMessagesResult.mockRejectedValue(new Error('Unavailable'));
    await expect(view.loadInitialChatThreadPage({ page: 0 }, 'session')).rejects.toThrow();
    expect(view.chatLoadError()).toBe('chat.load.failed');
    expect(view.startLiveChatUpdates).not.toHaveBeenCalled();
    expect(view.chatInitialLoadPending).toBe(false);
  });
  it('ignores a delayed resolution after closing the popup', async () => {
    let finish!: (value: unknown) => void;
    view.chatsService.ensureServiceChat.mockReturnValue(new Promise(resolve => { finish = resolve; }));
    const loading = view.loadInitialChatThreadPage({ page: 0 }, 'session');
    view.loadedSessionKey = null;
    finish(chat);
    await loading;
    expect(view.patchCurrentEventChatHeader).not.toHaveBeenCalled();
    expect(view.chatsService.loadChatMessagesResult).not.toHaveBeenCalled();
  });
});
