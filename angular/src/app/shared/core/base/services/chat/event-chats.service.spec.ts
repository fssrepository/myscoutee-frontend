import { TestBed } from '@angular/core/testing';
import { RouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/route-delay.service';
import { SessionService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/session.service';
import { describe, expect, it, vi } from 'vitest';
import { LOCAL_ADAPTER, TRANSPORT_ADAPTERS } from '../../product-adapters';
import { EventChatsService } from './event-chats.service';

describe('Workspace chat routing', () => {
  const room = { id: 'room', title: 'Weekend', avatar: '', lastMessage: '', lastSenderId: '', memberIds: [], unread: 0 };
  const query = { page: 0, pageSize: 10 };

  function setup(mode: 'local' | 'http' = 'http') {
    const adapter = {
      queryChatMembersPage: vi.fn(), queryChatMessagesPage: vi.fn(), queryActivitiesChatPage: vi.fn(),
      ensureContactChat: vi.fn(), addContactChatMembers: vi.fn(), queryChatSharedMessages: vi.fn(),
      syncChatHeader: vi.fn(), updateSupportCase: vi.fn(), ensureServiceChat: vi.fn()
    };
    const delay = { resolveIntervalMs: vi.fn(() => 1234), withRequestTimeout: vi.fn((_route, result) => result) };
    TestBed.configureTestingModule({ providers: [
      { provide: SessionService, useValue: {} },
      { provide: RouteDelayService, useValue: delay },
      { provide: TRANSPORT_ADAPTERS, useValue: {
        reference: (id: string) => (id === LOCAL_ADAPTER.CHATS) === (mode === 'local') ? adapter : {}
      } }
    ] });
    const service = TestBed.inject(EventChatsService);
    Object.assign(service, { resolveRouteMode: () => mode });
    return { service, adapter, delay };
  }

  it.each(['local', 'http'] as const)('loads only the requested member page in %s mode', async mode => {
    const { service, adapter } = setup(mode);
    const page = { items: [{ id: 'me' }], total: 40, nextCursor: '1' };
    adapter.queryChatMembersPage.mockResolvedValue(page);
    expect(await service.queryChatMemberEntriesPage(null!, query)).toEqual({ items: [], total: 0, nextCursor: null });
    expect(await service.queryChatMemberEntriesPage(' room ', query)).toBe(page);
    expect(adapter.queryChatMembersPage).toHaveBeenCalledExactlyOnceWith('room', query);
  });

  it('distinguishes a read receipt, zero unread and absent context on consecutive pages', async () => {
    const { service, adapter, delay } = setup();
    const page = { items: [], total: 0 };
    const readReceipt = { userId: 'me' };
    adapter.queryChatMessagesPage.mockResolvedValueOnce({ ...page, readReceipt, nextCursor: 'next' })
      .mockResolvedValueOnce({ ...page, notificationUnread: 0 }).mockResolvedValueOnce(page);
    expect(await service.loadChatMessagesResult(room, query)).toEqual({
      ...page, nextCursor: 'next', context: { readReceipt, notificationUnread: null }
    });
    expect(await service.loadChatMessagesResult(room)).toEqual({
      ...page, nextCursor: null, context: { readReceipt: null, notificationUnread: 0 }
    });
    expect((await service.loadChatMessagesResult(room, query)).context).toBeUndefined();
    expect(adapter.queryChatMessagesPage).toHaveBeenNthCalledWith(2, room, { page: 0, pageSize: Number.MAX_SAFE_INTEGER });
    expect(delay.withRequestTimeout).toHaveBeenCalledTimes(3);
  });

  it('carries list counters and cancellation through a single request per page', async () => {
    const { service, adapter, delay } = setup();
    const signal = new AbortController().signal;
    const context = { chats: 3, chatCounters: { contacts: 3 } };
    adapter.queryActivitiesChatPage.mockResolvedValueOnce({ ...context, items: [room], total: 2, nextCursor: 'more' })
      .mockResolvedValueOnce({ items: [], total: 0 });
    expect(await service.queryActivitiesChatPage('me', query, signal)).toEqual({ items: [room], total: 2, nextCursor: 'more', context });
    expect(adapter.queryActivitiesChatPage).toHaveBeenCalledExactlyOnceWith('me', query, signal);
    expect((await service.queryActivitiesChatPage('me', query)).nextCursor).toBeNull();
    await service.syncChatHeader('room', 7, signal);
    expect(adapter.syncChatHeader).toHaveBeenCalledExactlyOnceWith('room', 7, signal);
    expect(service.pollIntervalMs()).toBe(1234);
    expect(delay.resolveIntervalMs).toHaveBeenCalledWith('/activities/chats', 30000);
  });

  it('keeps chat commands on the selected adapter without reading the full chat list', async () => {
    const { service, adapter, delay } = setup('local');
    await service.ensureContactChat('bob');
    await service.addContactChatMembers('room', ['bob']);
    await service.queryChatSharedMessages(room, 'asset');
    await service.updateSupportCase(room, 'solve');
    const input = { serviceContext: 'groupSupport' as const, title: 'Help', lastMessage: '', targetUserId: '' };
    adapter.ensureServiceChat.mockResolvedValue(room);
    expect(await service.ensureServiceChat(input)).toBe(room);
    expect(adapter.ensureServiceChat).toHaveBeenCalledExactlyOnceWith(input);
    expect(delay.withRequestTimeout).toHaveBeenCalledOnce();
    expect(adapter.ensureContactChat).toHaveBeenCalledExactlyOnceWith('bob');
    expect(adapter.addContactChatMembers).toHaveBeenCalledExactlyOnceWith('room', ['bob']);
    expect(adapter.queryChatSharedMessages).toHaveBeenCalledExactlyOnceWith(room, 'asset');
    expect(adapter.updateSupportCase).toHaveBeenCalledExactlyOnceWith(room, 'solve');
    expect(adapter.queryActivitiesChatPage).not.toHaveBeenCalled();
  });

  it('builds the organizer preview without querying the roster or creating a chat', () => {
    const { service, adapter } = setup();
    const input = { eventId: 'trip', title: 'Hike', ownerId: 'bob', activeUserId: 'me', notification: false, actionLabel: '' };
    expect(service.buildActivityServiceChat(input)).toMatchObject({
      memberIds: ['me', 'bob'], lastSenderId: 'bob', title: 'Contact Organizer · Hike', serviceContext: 'event'
    });
    expect(service.buildActivityServiceChat({ ...input, ownerId: 'me', notification: true, actionLabel: 'Notify', creatorName: 'Ana' }))
      .toMatchObject({ memberIds: ['me'], title: 'Notify · Hike', serviceContext: 'notification' });
    expect(adapter.queryChatMembersPage).not.toHaveBeenCalled();
    expect(adapter.ensureServiceChat).not.toHaveBeenCalled();
  });
});
