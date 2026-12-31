import { describe, expect, it, vi } from 'vitest';
import { COMMUNITY_BASE_GROUP_ID } from '../../../../contracts/groups/group-type';
import { cloneChatMetrics } from '../../../../contracts/chat/event-chat.interface';
import { EventChatThreadMapper } from '../../mappers/chat/event-chat-thread.mapper';
import { WorkspaceLocalChatsService } from './workspace-chats.service';

describe('Linked chat membership in local mode', () => {
  it('projects independent bucket values and keeps missing metrics null on local chat records', () => {
    const source = { ownerUserId: 'me', id: 'room', title: 'Weekend', avatar: '', lastMessage: '',
      lastSenderId: '', memberIds: ['me'], unread: 2 };
    const room = EventChatThreadMapper.toDto(source);
    expect(room.metrics).toBeNull();
    const bucket = { accepted: 1, pending: 2, capacityMax: 3, capacityMin: 1 };
    const metrics = cloneChatMetrics({
      members: bucket, transport: bucket, accommodation: bucket, supplies: bucket, groupsCount: 0, pendingTotal: 8.7
    });
    expect(room.memberIds).not.toBe(source.memberIds);
    expect(metrics).toMatchObject({ groupsCount: 0, pendingTotal: 8 });
    bucket.pending = 0;
    expect(metrics?.members?.pending).toBe(2);
    expect(metrics?.transport?.pending).toBe(2);
    expect(metrics?.accommodation?.pending).toBe(2);
    expect(metrics?.supplies?.pending).toBe(2);
  });

  it('counts visible members and finds the first accepted viewer in one pass over the roster', () => {
    const isHiddenPeer = vi.fn((_viewer, id) => id === '4');
    const service = Object.assign(Object.create(WorkspaceLocalChatsService.prototype), {
      chatsRepository: { isHiddenPeer }
    });
    const roster = Array.from({ length: 300 }, (_, i) => ({
      userId: String(i), status: i === 298 ? 'pending' : 'accepted'
    }));
    expect(service.rosterMetrics(roster, '299')).toEqual({
      members: { accepted: 298, pending: 1, capacityMin: 0, capacityMax: 299 }, viewer: roster[299]
    });
    expect(isHiddenPeer).toHaveBeenCalledTimes(300);
    expect(service.rosterMetrics(roster, '298').viewer).toBeUndefined();
  });

  it('reads the viewer’s inviter from the existing batch and hides a blocked inviter', async () => {
    const { service, chats, owners } = local();
    owners.mockReturnValue(new Map([['event:e', [
      { userId: 'other', status: 'accepted', invitedByUserId: 'other-inviter' },
      { userId: 'me', role: 'Member', status: 'accepted', invitedByUserId: 'host' }
    ]]]));
    chats.queryChatItemById.mockReturnValue({ ...room, ownerId: 'e', channelType: 'mainEvent' });
    expect(await service.queryChatById('chat')).toMatchObject({ invitedByUserId: 'host', canLeave: true });
    expect(owners).toHaveBeenCalledOnce();
    chats.isHiddenPeer.mockReturnValue(true);
    expect(await service.queryChatById('chat')).toHaveProperty('invitedByUserId', undefined);
  });

  const room = { id: 'chat', ownerUserId: 'me', memberIds: ['me', 'peer'], title: 'Meeting', unread: 2,
    channelType: 'contact', avatar: '', lastMessage: 'Hi', lastSenderId: 'peer' };
  const page = { page: 0, pageSize: 10 };
  function local() {
    const users = new Map<string, object>([
      ['me', { id: 'me', name: 'Alex Turner', gender: 'man', activities: { chats: 3, chat: { event: 2 } } }],
      ['peer', { id: 'peer', name: ' Kim ', initials: ' K ', gender: 'Woman', images: ['img'] }]
    ]);
    const activeUserId = vi.fn(() => 'me');
    const queryUserById = vi.fn(id => users.get(id));
    const queryAllUsers = vi.fn(() => [...users.values()]);
    const chats = {
      queryChatItemById: vi.fn().mockReturnValue(room), queryActivitiesChatPage: vi.fn(),
      isHiddenPeer: vi.fn(() => false), flushToIndexedDb: vi.fn(), ensureServiceChat: vi.fn(chat => chat),
      markChatRead: vi.fn(), queryChatMessagesPage: vi.fn()
    };
    const owners = vi.fn().mockReturnValue(new Map());
    const resources = vi.fn().mockReturnValue([]);
    const stages = vi.fn().mockReturnValue([]);
    const service = Object.assign(Object.create(WorkspaceLocalChatsService.prototype), {
      userProfileStore: { activeUserId }, waitForRouteDelay: vi.fn().mockResolvedValue(undefined),
      usersRepository: { queryUserById, queryAllUsers, firstDemoUserId: () => 'me', accountId: () => 'account' },
      activityMembersRepository: { queryRecordsByOwners: owners },
      activityResourcesRepository: { queryRecordsByOwnerIds: resources },
      activitySubEventStageRuntimeRepository: { queryRecordsByOwnerIds: stages },
      chatsRepository: chats, eventsRepository: { queryEventRecordById: vi.fn() },
      notifications: { unreadCount: vi.fn(() => 4), markUnreadBySource: vi.fn(), append: vi.fn() }
    });
    return { service, users, activeUserId, queryUserById, queryAllUsers, chats, owners, resources, stages };
  }

  it('uses the user index for just the members of a contact room without loading event data', async () => {
    const { service, chats, users, queryUserById, queryAllUsers, owners, resources, stages } = local();
    users.set('bot', { id: 'bot', gender: 'System' });
    chats.queryChatItemById.mockReturnValue({ ...room, memberIds: ['me', 'peer', ' peer ', null, 'bot', 'missing'] });
    const chat = await service.queryChatById('chat');
    expect(chat.members).toMatchObject([
      { id: 'me', name: 'Alex Turner', initials: 'AT', gender: 'man' },
      { id: 'peer', name: 'Kim', initials: 'K', gender: 'woman', imageUrl: 'img' },
      { id: 'bot', name: 'bot', gender: 'system' }
    ]);
    expect(queryAllUsers).not.toHaveBeenCalled();
    expect(queryUserById.mock.calls.flat()).toEqual(['me', 'peer', 'bot', 'missing']);
    for (const lookup of [owners, resources, stages]) expect(lookup).not.toHaveBeenCalled();
  });

  it('keeps room identities separate when two results share a membership owner', async () => {
    const { service, chats, owners } = local();
    const event = { ...room, ownerId: 'event', channelType: 'mainEvent' };
    chats.queryActivitiesChatPage.mockReturnValue({ items: [event, { ...event, id: 'other', unread: 1 }], total: 3, nextCursor: '2' });
    const result = await service.queryActivitiesChatPage('me', page);
    expect(result).toMatchObject({ items: [{ id: 'chat', unread: 2 }, { id: 'other', unread: 1 }],
      total: 3, nextCursor: '2', chats: 3, chatCounters: { event: 2 } });
    expect(owners).toHaveBeenCalledWith([{ ownerType: 'event', ownerId: 'event' }]);
    expect(result.items[0].metrics).not.toBe(result.items[1].metrics);
  });

  it.each(['ensureServiceChat', 'markChatRead'])('stops %s when switching profiles during transport', async method => {
    const { service, activeUserId, chats } = local();
    const pending = method === 'ensureServiceChat'
      ? service.ensureServiceChat({ serviceContext: 'event', eventId: 'event', targetUserId: 'peer', title: 'Event' })
      : service.markChatRead(room, ['message']);
    activeUserId.mockReturnValue('switched');
    await expect(pending).rejects.toThrow('Chat session changed');
    expect(chats.ensureServiceChat).not.toHaveBeenCalled();
    expect(chats.markChatRead).not.toHaveBeenCalled();
  });

  it('only reads the target in a deep link and reuses the loaded account room for its receipt', async () => {
    const { service, chats } = local();
    const accountRoom = { ...room, ownerUserId: 'account' };
    chats.queryChatItemById.mockReturnValue(accountRoom);
    chats.queryChatMessagesPage.mockReturnValue({ items: [
      { id: 'm1' }, { id: 'm2', readBy: [{ id: 'other' }] }, { id: 'mine', mine: true },
      { id: 'seen', readBy: [{ id: ' account ' }] }, { id: ' ' }, {}
    ] });
    chats.markChatRead.mockReturnValue({ reader: { id: 'account' }, messageIds: ['m2'], unread: 1 });
    const result = await service.queryChatMessagesPage(room, { ...page, filters: { targetMessageId: ' m2 ' } });
    expect(result).toMatchObject({ readReceipt: { userId: 'account', unread: 1 }, notificationUnread: 4 });
    expect(chats.queryChatItemById).toHaveBeenCalledOnce();
    expect(chats.markChatRead).toHaveBeenCalledWith(accountRoom, 'account', ['m2'], false);
    await service.queryChatMessagesPage(room, page);
    expect(chats.markChatRead).toHaveBeenLastCalledWith(accountRoom, 'account', ['m1', 'm2'], true);
    await service.queryChatMessagesPage(room, { ...page, cursor: 'older' });
    expect(chats.markChatRead).toHaveBeenLastCalledWith(accountRoom, 'account', ['m1', 'm2'], false);
    chats.queryChatItemById.mockReturnValueOnce({ ...accountRoom, archivedAtIso: '2026-01-01' });
    expect((await service.queryChatMessagesPage(room, page)).readReceipt).toBeNull();
    expect(chats.markChatRead).toHaveBeenCalledTimes(3);
    await service.markChatRead(room, ['manual']);
    expect(chats.markChatRead).toHaveBeenLastCalledWith(accountRoom, 'account', ['manual'], false);
  });

  it('returns missing-room defaults, rejects unavailable content and honours abort signals', async () => {
    const { service, chats, activeUserId, users, queryAllUsers } = local();
    const controller = new AbortController();
    controller.abort();
    await expect(service.syncChatHeader('chat', 1, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
    await expect(service.queryActivitiesChatPage('me', page, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect(chats.queryChatItemById).not.toHaveBeenCalled();
    activeUserId.mockReturnValue('');
    chats.queryChatItemById.mockReturnValue(null);
    users.clear();
    expect(await service.queryChatById('gone')).toBeNull();
    expect(await service.syncChatHeader('gone', 0)).toMatchObject({ changed: false, revision: 1, unread: 0,
      lastMessage: '', lastSenderId: null, ownerStatus: null, contextStartAtIso: null, contextEndAtIso: null, chats: 0 });
    expect(chats.queryChatItemById).toHaveBeenCalledWith('me', 'gone', false);
    expect(await service.markChatRead(room, [])).toBeNull();
    expect(await service.queryChatMembersPage(room.id, page)).toEqual({ items: [], total: 0, nextCursor: null });
    await expect(service.queryChatMessagesPage(room, page)).rejects.toThrow('Chat unavailable');
    await expect(service.queryChatSharedMessages(room, 'event')).rejects.toThrow('Chat unavailable');
    await expect(service.sendChatMessage(room, 'Text')).rejects.toThrow('Chat unavailable');
    await expect(service.updateChatMessage(room, '1', {})).rejects.toThrow('Chat unavailable');
    chats.queryActivitiesChatPage.mockReturnValue({ items: [], total: 0 });
    expect(await service.queryActivitiesChatPage('', page)).toMatchObject({ chats: 0, items: [] });
    expect(queryAllUsers).not.toHaveBeenCalled();
  });

  it('uses the existing account projection for leaving a contact chat and returns the revised header', async () => {
    const { service, chats } = local();
    const leaveChat = vi.fn(() => ({ chats: 3, chat: { contacts: 2 } }));
    Object.assign(chats, { leaveChat, ensureContactChat: () => room, addContactChatMembers: () => room,
      queryChatSharedMessages: () => [{ id: 'shared' }], updateSupportCase: vi.fn().mockReturnValueOnce(room) });
    expect((await service.ensureContactChat('peer')).members).toHaveLength(2);
    expect((await service.addContactChatMembers('chat', ['peer'])).memberIds).toEqual(room.memberIds);
    expect(await service.leaveChat('chat')).toMatchObject({ chats: 3, chatCounters: { contacts: 2 } });
    expect(leaveChat).toHaveBeenCalledWith('account', 'chat');
    expect(chats.flushToIndexedDb).toHaveBeenCalledTimes(3);
    expect(await service.queryChatSharedMessages(room, 'asset')).toEqual([{ id: 'shared' }]);
    expect(await service.updateSupportCase(room, 'pick')).toMatchObject({ id: room.id });
    expect(await service.updateSupportCase(room, 'solve')).toBeNull();
    const context = { revision: 4, contextStartAtIso: 'from', contextEndAtIso: 'to', dateIso: 'now', ownerStatus: 'A' };
    chats.queryChatItemById.mockReturnValue({ ...room, ...context });
    expect(await service.syncChatHeader('chat', 0)).toMatchObject({ ...context, changed: true, unread: 2, chats: 3,
      lastMessage: 'Hi', lastSenderId: 'peer' });
    expect((await service.syncChatHeader('chat', 4)).changed).toBe(false);
  });

  it.each(['ensureContactChat', 'leaveChat', 'addContactChatMembers', 'sendChatMessage', 'updateChatMessage'])(
    'rejects %s if the profile changed before the mutation', async method => {
      const { service, activeUserId, chats } = local();
      const pending = service[method](room, 'text', {});
      activeUserId.mockReturnValue('different');
      await expect(pending).rejects.toThrow('Chat session changed');
      expect(chats.flushToIndexedDb).not.toHaveBeenCalled();
    });

  it('handles invitations, pending-only pages and the standard roster without exposing hidden peers', async () => {
    const { service, chats } = local();
    const pending = { filters: { pendingOnly: true } };
    Object.assign(chats, { queryChatMembersPage: vi.fn().mockReturnValue({ total: 3 }),
      isHiddenPeer: (_: string, id: string) => id === 'blocked' });
    expect(await service.queryChatMembersPage(room.id, page)).toEqual({ total: 3 });
    expect((await service.queryChatMembersPage(room.id, pending)).total).toBe(0);
    chats.queryChatItemById.mockReturnValue({ ...room, channelType: 'mainEvent', ownerId: 'trip' });
    const data = ['z', 'a', 'blocked'].map(userId => ({ userId, status: 'pending' }));
    service.activityMembersRepository.peekRecordsByOwner = vi.fn(() => [...data, { userId: 'guest', status: 'accepted' }]);
    expect(await service.queryChatMembersPage(room.id, pending)).toEqual({ total: 2, items: [data[1], data[0]], nextCursor: null });
    expect(await service.queryChatMembersPage(room.id, { ...pending, pageSize: 1, page: 0 }))
      .toEqual({ total: 2, items: [data[1]], nextCursor: '1' });
    expect(await service.queryChatMembersPage(room.id, { ...pending, pageSize: 1, cursor: '1' }))
      .toEqual({ total: 2, items: [data[0]], nextCursor: null });
    expect((await service.queryChatMembersPage(room.id, { ...pending, pageSize: 1, page: 1 })).items).toEqual([data[0]]);
  });

  it('persists sends and edits and notifies only other participants for campaign, case and support', async () => {
    const { service, chats, users } = local();
    const save = vi.fn((_room, message) => message);
    Object.assign(chats, { appendChatMessage: save, updateChatMessage: vi.fn().mockReturnValue({ text: 'edited' }) });
    expect(await service.sendChatMessage(room, '   ')).toBeNull();
    expect(await service.sendChatMessage(room, ' Hi ')).toMatchObject({ text: 'Hi', clientId: undefined });
    expect(service.notifications.append).not.toHaveBeenCalled();
    for (const channelType of ['case', 'campaign', 'groupSupport']) {
      chats.queryChatItemById.mockReturnValue({ ...room, channelType });
      const sent = await service.sendChatMessageWithAttachments(room, ' ', [{ id: 'a' }], 'client');
      expect(sent).toMatchObject({ id: 'client', clientId: 'client', attachments: [{ id: 'a' }] });
      expect(service.notifications.append).toHaveBeenLastCalledWith([expect.objectContaining({
        recipientUserId: 'peer', actionPath: '/game?chatId=chat&messageId=client&workspaceGroupId='
      })]);
    }
    expect(await service.updateChatMessage(room, 'client', { text: ' edited ' })).toEqual({ text: 'edited' });
    expect(chats.flushToIndexedDb).toHaveBeenCalledTimes(5);
    users.clear();
    await expect(service.sendChatMessage(room, 'unavailable')).rejects.toThrow('Chat unavailable');
  });

  it('requires event and asset identifiers and preserves sub-event times and fallback dates', async () => {
    const { service, chats } = local();
    const event = { serviceContext: 'event', targetUserId: 'peer', eventId: 'trip', title: ' Trip ', lastMessage: ' Hello ' };
    const asset = { ...event, serviceContext: 'asset', subEventId: 'stage', assetId: 'car', avatarSource: 'Blue Car' };
    for (const invalid of [{}, { ...event, eventId: '' }, { ...event, targetUserId: 'me' },
      { ...asset, subEventId: '' }, { ...asset, assetId: '' }]) {
      expect(await service.ensureServiceChat(invalid)).toBeNull();
    }
    expect(chats.ensureServiceChat).not.toHaveBeenCalled();
    service.eventsRepository.queryEventRecordById.mockReturnValue({
      startAtIso: 'from', endAtIso: 'to', subEvents: [{ id: 'stage', startAt: 'slot-from', endAt: 'slot-to' }]
    });
    expect(await service.ensureServiceChat(event)).toMatchObject({ id: 'c-service-event-trip-me',
      title: 'Trip', lastMessage: 'Hello', contextStartAtIso: 'from', contextEndAtIso: 'to' });
    expect(await service.ensureServiceChat(asset)).toMatchObject({ id: 'c-service-asset-car-stage-me',
      avatar: 'BC', contextStartAtIso: 'slot-from', contextEndAtIso: 'slot-to' });
    service.eventsRepository.queryEventRecordById.mockReturnValue(null);
    expect(await service.ensureServiceChat({ ...asset, title: undefined, lastMessage: undefined }))
      .toMatchObject({ contextStartAtIso: null, contextEndAtIso: null, title: '', lastMessage: '' });
    chats.ensureServiceChat.mockReturnValueOnce(null);
    expect(await service.ensureServiceChat(event)).toBeNull();
    expect(chats.flushToIndexedDb).toHaveBeenCalledTimes(3);
  });

  it('guards campaign ownership, unavailable rooms, quotation scope and support managers', async () => {
    const { service, users, chats } = local();
    const profile = { id: 'me', workspaceGroupId: COMMUNITY_BASE_GROUP_ID };
    const campaign = { id: 'ad', status: 'published', ownerUserId: 'peer', workspaceGroupId: COMMUNITY_BASE_GROUP_ID };
    const ad = { serviceContext: 'campaign' };
    service.campaigns = { find: vi.fn().mockReturnValueOnce(null).mockReturnValueOnce({ ...campaign, ownerUserId: 'me' })
      .mockReturnValue(campaign), ratingEvidenceByCampaign: () => new Map([['ad', { rate: 4 }]]) };
    users.set('me', profile);
    await expect(service.ensureServiceChat(ad)).rejects.toThrow('Campaign unavailable');
    await expect(service.ensureServiceChat(ad)).rejects.toThrow('Campaign unavailable');
    chats.ensureServiceChat.mockReturnValueOnce(null);
    expect(await service.ensureServiceChat(ad)).toBeNull();
    service.cases = { findCase: vi.fn().mockReturnValueOnce(null).mockReturnValue({
      id: 'water', offers: [{ id: 'bid' }], support: [], participantAccountIds: ['me'] }) };
    service.chatsRepository.syncCaseChat = vi.fn();
    const offer = { serviceContext: 'case', caseOfferId: 'bid' };
    await expect(service.ensureServiceChat(offer)).rejects.toThrow('Case unavailable');
    await service.ensureServiceChat(offer);
    expect(chats.queryChatItemById).toHaveBeenCalledWith('me', 'c-case-offer-water-bid');
    service.communityAnnouncements = { find: vi.fn().mockReturnValueOnce(null)
      .mockReturnValue({ status: 'published', communityId: COMMUNITY_BASE_GROUP_ID }) };
    service.communityAccess = { requireMember: () => ({ ownerUserId: 'host' }), admin: () => true };
    const support = { serviceContext: 'groupSupport' };
    await expect(service.ensureServiceChat(support)).rejects.toThrow('Announcement unavailable');
    await expect(service.ensureServiceChat(support)).rejects.toThrow('Group manager unavailable');
    users.set(`group:${COMMUNITY_BASE_GROUP_ID}:host`, { id: 'host' });
    chats.ensureServiceChat.mockReturnValueOnce(null);
    expect(await service.ensureServiceChat(support)).toBeNull();
    chats.ensureServiceChat.mockReturnValueOnce({ ...room, channelType: 'groupSupport' });
    expect(await service.ensureServiceChat(support)).toMatchObject({ channelType: 'groupSupport' });
    await service.ensureServiceChat({ serviceContext: 'case', caseId: 'water' });
    expect(chats.queryChatItemById).toHaveBeenCalledWith('me', 'c-case-water');
    users.clear();
    await expect(service.ensureServiceChat(ad)).rejects.toThrow('Chat unavailable');
  });

  it('combines resource and group data once per page and counts requests only for this stage', async () => {
    const { service, chats, owners, resources, stages } = local();
    const stage = { ...room, channelType: 'optionalSubEvent', ownerId: 'trip:day' };
    const group = { ...stage, id: 'group', ownerId: 'trip:day:red', channelType: 'groupSubEvent' };
    const legacy = { ...room, channelType: 'general' };
    chats.queryActivitiesChatPage.mockReturnValue({ total: 7, items: [stage, group, { ...legacy, ownerId: 'trip' },
      { ...legacy, ownerId: 'e:s' }, { ...legacy, ownerId: 'e:s:g', ownerUserId: null },
      { ...legacy, ownerId: ' : ' }, { ...room, ownerId: 'contact' }] });
    const manager = { userId: 'me', role: 'Manager', status: 'accepted' };
    owners.mockReturnValue(new Map([
      ['event:trip', [manager]], ['group:trip:day:red', [manager]],
      ['subEvent:trip:day', [{ ...manager, role: 'Admin' }, { userId: 'a', status: 'pending' }, { status: 'left' }]]
    ]));
    const resource = { id: 'car', ownerId: 'trip', subEventId: 'day', assetOwnerUserId: 'me',
      assetAssignmentIds: { Transport: ['car', 'unknown'], Accommodation: ['flat'] },
      assetSettingsByType: { Transport: { car: { capacityMin: 1 } }, Accommodation: { flat: { capacityMax: 3 } },
        Supplies: { food: { capacityMin: 4, capacityMax: 5 } } },
      supplyContributionEntriesByAssetId: { food: [{ quantity: 3 }, { quantity: 4 }], deleted: null } };
    resources.mockReturnValue([resource, { ...resource, ownerId: 'trip:day' }, { ...resource, id: 'extra',
      assetAssignmentIds: {}, assetSettingsByType: {}, supplyContributionEntriesByAssetId: undefined }]);
    stages.mockReturnValue([{ ownerId: 'trip', subEventId: 'day', groupsCount: 2 },
      { ownerId: 'e:s', subEventId: 's', groupsCount: 1 }]);
    service.assetsRepository = { peekOwnedAssetById: (_: string, id: string) => id === 'flat' ? {} :
      id === 'car' ? { capacityTotal: 5, requests: [
        { status: 'accepted', booking: { subEventId: 'day' } }, { status: 'pending', booking: { subEventId: 'day' } },
        { status: 'accepted', booking: { subEventId: 'other' } }, { status: 'left', booking: { subEventId: 'day' } }
      ] } : null };
    const { items } = await service.queryActivitiesChatPage('me', page);
    expect(items[0]).toMatchObject({ canLeave: false, metrics: { groupsCount: 2, pendingTotal: 2,
      members: { accepted: 1, pending: 1 }, transport: { accepted: 1, pending: 1, capacityMin: 1, capacityMax: 5 },
      accommodation: { capacityMax: 3 }, supplies: { accepted: 7, pending: 0, capacityMin: 4, capacityMax: 7 } } });
    expect(items[1]).toMatchObject({ canLeave: false, metrics: { groupsCount: 2, pendingTotal: 1 } });
    expect(items[2].canLeave).toBe(true);
    expect(items[3].metrics.groupsCount).toBe(1);
    expect(items[4].metrics.groupsCount).toBe(0);
    expect(items[5].metrics).toBeNull();
    expect(items[6].metrics).toBeNull();
    for (const lookup of [owners, resources, stages]) expect(lookup).toHaveBeenCalledOnce();
    expect(stages.mock.calls).toEqual(resources.mock.calls);
  });

  it('does not reopen the quotation in the next profile after persisting the previous one', async () => {
    const { service, users, chats, activeUserId } = local();
    users.set('me', { id: 'me', workspaceGroupId: COMMUNITY_BASE_GROUP_ID });
    service.cases = { findCase: () => ({ id: 'water', offers: [{ id: 'bid' }], support: [], participantAccountIds: ['me'] }) };
    service.chatsRepository.syncCaseChat = vi.fn();
    chats.flushToIndexedDb.mockImplementation(() => activeUserId.mockReturnValue('switched'));
    await expect(service.ensureServiceChat({ serviceContext: 'case', caseOfferId: 'bid' })).rejects.toThrow('Chat session changed');
    expect(chats.queryChatItemById).not.toHaveBeenCalled();
  });
});
