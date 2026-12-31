import { signal } from '@angular/core';
import { ComponentFixtureAutoDetect, TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppMenuDispatcher, DialogStore } from '@fssrepository/myscoutee-components';
import { ChatCallService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/chat/chat-call.service';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { AppRuntimeStore } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/app/app-runtime.store';
import { ActivityResourcesService, AdminWorkspaceDataService, AttachmentService, ChatVoiceClipsService,
  EventChatsService, EventsService, I18nService, MediaService, ShareTokensService,
  WorkspaceDeploymentConfigurationService } from '../../../shared/core';
import { ActivitiesPopupStore } from '../../../shared/ui/context/stores/activity/activities-popup.store';
import { ActivityStore } from '../../../shared/ui/context/stores/activity/activity.store';
import { ActivityInvitePopupStore } from '../../../shared/ui/context/stores/activity/activity-invite-popup.store';
import { AdminMenuStore } from '../../../shared/ui/context/stores/admin/admin-menu.store';
import { AdminWorkspaceStore } from '../../../shared/ui/context/stores/admin/admin-workspace.store';
import { MemberMenuStore } from '../../../shared/ui/context/stores/app/member-menu.store';
import { ChatShareStore } from '../../../shared/ui/context/stores/chat/chat-share.store';
import { CommunityCasesStore } from '../../../shared/ui/context/stores/community/community-cases.store';
import { EventSubeventsPopupStore } from '../../../shared/ui/context/stores/event/event-subevents-popup.store';
import { SubEventResourcePopupStore } from '../../../shared/ui/context/stores/event/sub-event-resource-popup.store';
import { WorkspaceProfileStore } from '../../../shared/ui/context/stores/profile/workspace-profile.store';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';
import { parsePollState } from './chat-message-content';
import { EventChatPopupComponent } from './event-chat-popup.component';

const key = 'room:opened';
const at = (seconds: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, seconds)).toISOString();
const message = (id: string, seconds = 0, mine = true) => ({
  id, mine, sentAtIso: at(seconds), text: 'Hello', sender: mine ? 'You' : 'Bob',
  senderAvatar: { id: mine ? 'alice' : 'bob', initials: mine ? 'AL' : 'BO' }
});

function thread() {
  const api = {
    updateChatMessage: vi.fn().mockResolvedValue(true),
    sendChatMessageWithAttachments: vi.fn().mockResolvedValue(null),
    markChatRead: vi.fn().mockResolvedValue(null),
    sendChatTyping: vi.fn(),
    watchChatEvents: vi.fn(),
    loadChatMessagesResult: vi.fn(),
    ensureServiceChat: vi.fn()
  };
  const emit = vi.fn();
  const openInfo = vi.fn();
  const profile = { activeUserId: () => 'alice', activeUserProfile: () => ({ id: 'alice', name: 'Alice Lane' }) };
  TestBed.configureTestingModule({ providers: [
    { provide: ComponentFixtureAutoDetect, useValue: false },
    { provide: EventChatsService, useValue: api },
    { provide: ActivitiesPopupStore, useValue: { emitEventChatRowPatch: emit, eventChatSession: () => null, eventChatHeader: () => null } },
    { provide: WorkspaceUserProfileStore, useValue: profile },
    { provide: AppMenuDispatcher, useValue: { mobile: signal(false) } },
    { provide: ChatCallService, useValue: { bindChat: vi.fn() } },
    { provide: ChatShareStore, useValue: { cancelForChat: vi.fn() } },
    { provide: DialogStore, useValue: { openInfo } },
    { provide: I18nService, useValue: { revision: signal(0), translate: (value: string) => value } },
    ...[ActivityStore, ActivityInvitePopupStore, AdminMenuStore, AdminWorkspaceStore, AdminWorkspaceDataService,
      AppRuntimeStore, MemberMenuStore, CommunityCasesStore, EventSubeventsPopupStore, SubEventResourcePopupStore,
      ActivityResourcesService, EventsService, ChatVoiceClipsService, MediaService, AttachmentService,
      ShareTokensService, WorkspaceProfileStore, WorkspaceDeploymentConfigurationService, ExplanationGuideService]
      .map(provide => ({ provide, useValue: {} }))
  ] });
  // Drive the real component signals and timers without mounting a scrolling list.
  const fixture = TestBed.createComponent(EventChatPopupComponent);
  const view = fixture.componentInstance as any;
  view.chatSession = { request: { chatId: 'room', targetMessageId: 'target' }, openedAtIso: 'opened' };
  view.chatHeader = { chatId: 'room', channelType: 'contact', memberIds: ['alice', 'bob'], unread: 4 };
  view.loadedSessionKey = key;
  const chat = view.session().item;
  const live = (event: unknown) => view.handleLiveChatEvent(chat, event);
  return { view, chat, api, emit, live, openInfo, fixture };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(at(60)));
});
afterEach(() => {
  TestBed.resetTestingModule();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('Chat history and live updates', () => {
  it('forwards a read receipt to the store when the chat is opened directly', () => {
    const { view, chat } = thread();
    view.chatSession = null;
    const setUnread = vi.fn();
    view.activitiesStore.setEventChatUnread = setUnread;
    view.applyOwnReadReceiptToActivityRow(chat, { userId: 'alice', unread: 2 });
    expect(setUnread).toHaveBeenCalledWith('room', 2);
  });

  it('updates just the unread field and leaves unrelated or repeated receipts out of the header signal', () => {
    const { view, chat } = thread();
    const initial = view.hostedHeaderRef();
    const read = { userId: 'alice', unread: 2 };
    view.applyOwnReadReceiptToActivityRow(chat, read);
    const updated = view.hostedHeaderRef();
    expect(initial.unread).toBe(4);
    expect(updated.unread).toBe(2);
    expect(updated.memberIds).toBe(initial.memberIds);
    view.applyOwnReadReceiptToActivityRow(chat, read);
    expect(view.hostedHeaderRef()).toBe(updated);
    view.applyOwnReadReceiptToActivityRow({ ...chat, id: 'other' }, { ...read, unread: 0 });
    expect(view.hostedHeaderRef()).toBe(updated);
  });

  it('merges overlapping pages by client ID and preserves the confirmed row, reactions and all readers', async () => {
    const { view, api } = thread();
    const saved = { ...message('saved', 10), clientId: 'c', readBy: [{ id: 'bob' }] };
    const pending = { ...message('pending:c', 9), clientId: 'c', deliveryState: 'timed-out',
      readBy: [{ id: 'sam' }], reactions: [{ userId: 'sam', emoji: '👍' }] };
    for (const [first, second] of [[saved, pending], [pending, saved]]) {
      view.applyChatThreadMessagesPage({ items: [first, message('recent', 20)], total: 15 }, { replace: true });
      api.loadChatMessagesResult.mockResolvedValueOnce({ items: [message('old'), second], total: 3, nextCursor: 'old' });
      const page = await firstValueFrom(view.chatThreadLoadPage({ page: 1, filters: { sessionKey: key } }));
      expect(page).toMatchObject({ total: 15, nextCursor: 'old' });
      expect(view.messages()).toMatchObject([{ id: 'recent' }, { id: 'saved', reactions: pending.reactions }, { id: 'old' }]);
      expect(view.visibleReadReceiptsByMessageId.saved).toEqual(expect.arrayContaining([
        expect.objectContaining({ id: 'bob' }), expect.objectContaining({ id: 'sam' })
      ]));
    }
  });

  it('discards late pages on room changes and preserves the existing list on request errors', async () => {
    const { view, api } = thread();
    const load = (sessionKey?: string) => firstValueFrom(view.chatThreadLoadPage({ page: 2, filters: { sessionKey } }));
    view.applyChatThreadMessagesPage({ items: [message('existing')], total: 3 });
    const empty = { items: [], total: 3, nextCursor: null };
    expect(await load()).toMatchObject(empty);
    expect(await load('other')).toMatchObject(empty);
    expect(api.loadChatMessagesResult).not.toHaveBeenCalled();
    api.loadChatMessagesResult.mockRejectedValueOnce(new Error('offline'));
    expect(await load(key)).toMatchObject(empty);
    api.loadChatMessagesResult.mockResolvedValueOnce({ items: [message('stale')], total: 4 });
    const pending = load(key);
    view.loadedSessionKey = 'another';
    expect(await pending).toMatchObject(empty);
    expect(view.messages()).toMatchObject([{ id: 'existing' }]);
  });

  it('uses stable generated identifiers and keeps different attachments sent at the same time', () => {
    const { view } = thread();
    const photo = { id: 'pic', type: 'image', title: 'Photo' };
    const first = { ...message('', 1, false), attachments: [photo] };
    const second = { ...first, attachments: [{ ...photo, id: 'different' }] };
    view.applyChatThreadMessagesPage({ items: [first, second, first] });
    expect(view.messages()).toHaveLength(2);
    expect(view.messages()[0].id).toMatch(/^chat-message:/);
    expect(view.messages()[0].id).not.toBe(view.messages()[1].id);
  });

  it('replaces an echoed message and keeps the original read receipts without duplicating a row', async () => {
    const { view, chat, api, live, emit } = thread();
    const incoming = message('bob-1', 3, false);
    api.markChatRead.mockResolvedValueOnce({ userId: 'alice', unread: 1.8 }).mockRejectedValueOnce(new Error('offline'));
    live({ type: 'message', message: { ...incoming, readBy: [{ id: 'sam' }] } });
    expect(api.markChatRead).toHaveBeenCalledWith(chat, ['bob-1']);
    expect(view.freshMessageIds.has('bob-1')).toBe(true);
    await vi.advanceTimersByTimeAsync(1);
    expect(emit).toHaveBeenCalledWith(expect.objectContaining({ unreadDelta: -3, unread: 1 }));
    expect(view.session().item.unread).toBe(1);
    live({ type: 'message', message: { ...incoming, text: 'Updated' } });
    expect(view.messages()).toMatchObject([{ id: 'bob-1', text: 'Updated', readBy: [{ id: 'sam' }] }]);
    expect(emit).toHaveBeenCalledWith(expect.objectContaining({ lastMessage: 'Updated', lastSenderId: 'bob' }));
    await vi.advanceTimersByTimeAsync(1600);
    expect(view.freshMessageIds.size).toBe(0);
  });


  it('keeps the newest preview when an older message arrives late, is edited or is confirmed', async () => {
    const { view, live, emit, api } = thread();
    const newest = { ...message('newest', 10, false), text: 'Current preview' };
    live({ type: 'message', message: newest });
    expect(emit).toHaveBeenLastCalledWith(expect.objectContaining({ lastMessage: 'Current preview' }));
    emit.mockClear();
    const older = message('older', 1, false);
    api.markChatRead.mockResolvedValueOnce({ userId: 'alice', unread: 2 });
    live({ type: 'message', message: older });
    await vi.advanceTimersByTimeAsync(0);
    expect(emit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ unreadDelta: -2 }));
    emit.mockClear();
    live({ type: 'message', message: { ...older, text: 'Earlier edit' } });
    view.messages.set([newest, { ...message('pending', 3), clientId: 'pending', deliveryState: 'pending' }]);
    live({ type: 'ack', message: { ...message('stored', 3), clientId: 'pending' } });
    expect(view.messages()[1].id).toBe('stored');
    expect(emit).not.toHaveBeenCalled();
    live({ type: 'message', message: { ...newest, text: 'Newest edit' } });
    expect(emit).toHaveBeenLastCalledWith(expect.objectContaining({ lastMessage: 'Newest edit' }));
  });

  it('updates the underlying chat counter only from my own receipts with a known unread count', async () => {
    const { view, chat, api, emit } = thread();
    view.chatSession = null;
    const setUnread = view.activitiesStore.setEventChatUnread = vi.fn();
    const page = (readReceipt: unknown) => view.applyLoadedChatReadReceipt(chat, { context: { readReceipt } });
    page({ userId: 'bob', unread: 2 });
    page({ userId: 'alice' });
    page({ userId: 'alice', unread: null });
    expect(emit).not.toHaveBeenCalled();
    page({ userId: 'alice', unread: 1 });
    expect(setUnread).toHaveBeenCalledWith('room', 1);
    expect(emit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ unreadDelta: -3 }));
    api.markChatRead.mockResolvedValueOnce({ userId: 'alice', unread: 'invalid' });
    await view.markChatMessagesAsRead({ unread: 2 }, ['old']);
    expect(emit).toHaveBeenLastCalledWith(expect.objectContaining({ unread: 0, unreadDelta: -2, channelType: null }));
  });

  it('omits empty activity patches and uses attachment labels for previews', () => {
    const { view, emit } = thread();
    view.syncEventChatSummaryFromLatestMessage();
    view.chatHeader = { chatId: 'room' };
    view.messages.set([{ id: 'empty' }]);
    view.syncEventChatSummaryFromLatestMessage();
    expect(emit).not.toHaveBeenCalled();
    view.messages.set([{ id: 'empty', sentAtIso: at(1) }]);
    view.syncEventChatSummaryFromLatestMessage();
    expect(emit).toHaveBeenLastCalledWith(expect.objectContaining({
      channelType: null, lastMessage: undefined, lastSenderId: undefined, dateIso: at(1)
    }));
    expect(view.chatAttachmentSummary({ attachments: [{ type: 'link' }] })).toBe('Shared a link');
    view.messages.set([{ id: 'image', attachments: [{ type: 'image' }] }]);
    view.syncEventChatSummaryFromLatestMessage();
    expect(emit).toHaveBeenLastCalledWith(expect.objectContaining({ lastMessage: 'Sent an image', dateIso: undefined }));
    view.chatHeader = null;
    view.syncEventChatSummaryFromLatestMessage();
    expect(emit).toHaveBeenCalledTimes(2);
  });

  it('normalizes missing avatars and retains profile initials and the first usable photo', () => {
    const { view } = thread();
    view.userProfileStore.activeUserProfile = () => null;
    const lookup = view.userProfileStore.getUserProfile = vi.fn().mockReturnValueOnce({
      id: 'alice', initials: ' AL ', images: [' ', ' https://example.org/a.jpg '], gender: 'woman'
    });
    const mine = view.normalizeChatMessage({ id: 'm', mine: true });
    expect(lookup).toHaveBeenCalledWith('alice');
    expect(mine.senderAvatar).toMatchObject({ id: 'alice', initials: 'AL', gender: 'woman' });
    expect(mine.senderAvatar.imageUrl).toContain('example.org');
    view.userProfileStore.activeUserId = () => '';
    expect(view.resolveOptimisticSenderPresentation('').senderAvatar.id).toBe('self');
    expect(view.resolveChatMessageSenderId(mine, 'previous')).toBe('previous');
    const pending = view.buildOptimisticChatMessage('Hi');
    expect(pending.clientId).toMatch(/^pending:self:/);
    view.messages.set([pending]);
    view.toggleReaction(pending, '👍');
    expect(view.messages()[0].reactions[0].userId).toBe('self');
    view.togglePinMessage(mine);
    view.unsendMessage(mine);
  });

  it('handles incomplete live events without adding phantom rows or avatars', () => {
    const { view, live, api } = thread();
    live({ type: 'disconnected' });
    live({ type: 'ack' });
    live({ type: 'error' });
    live({ type: 'read', read: { userId: 'sam' } });
    expect(view.messages()).toEqual([]);
    const row = { ...message('one'), readBy: [{ id: '' }, { id: 'sam' }] };
    live({ type: 'message', message: row });
    expect(view.visibleReadReceiptsByMessageId.one).toEqual([{ id: 'sam' }]);
    expect(api.markChatRead).not.toHaveBeenCalled();
    view.chatHeader = null;
    view.togglePinMessage(row);
    expect(api.updateChatMessage).not.toHaveBeenCalled();
  });
  it('reuses positions for read batches and never visits unrelated messages again', () => {
    const { view } = thread();
    const rows = Array.from({ length: 300 }, (_, id) => message(String(id), 300 - id));
    view.messages.set(rows);
    const index = view.messagesById();
    const rebuild = vi.spyOn(view, 'rebuildVisibleReadReceipts');
    const read = (messageIds: string[]) => view.applyReadReceipt({ userId: 'bob', messageIds });
    read(['299', '299']);
    read(['298']);
    read(['297', '0']);
    read(['150']);
    const after = view.messages();
    read(['299', '0', 'missing']);
    expect(view.messages()).toBe(after);
    expect(view.messagesById()).toBe(index);
    expect(rebuild).not.toHaveBeenCalled();
    expect(index.get('299').readBy).toEqual([expect.objectContaining({ id: 'bob' })]);
    expect(view.visibleReadReceiptsByMessageId).toEqual({ '0': [expect.objectContaining({ id: 'bob' })] });
    expect(after[151]).toBe(rows[151]);
    expect(after[150].readBy[0].id).toBe('bob');
    expect(rows[299]).not.toHaveProperty('readBy');
  });

  it('uses a single history index when merging a 300 message reconnect', () => {
    const { view } = thread();
    const rows = Array.from({ length: 300 }, (_, id) => ({
      ...message(String(id), id, false), text: String(id), readBy: [{ id: 'alice' }]
    }));
    view.messages.set(rows);
    const page = rows.map(row => ({ ...row, readBy: [] })).reverse();
    const visits = vi.spyOn(rows, 'find');
    const merged = view.mergeServerSnapshotWithPendingMessages(page);
    expect(visits).not.toHaveBeenCalled();
    expect(merged).toHaveLength(300);
    expect(merged[0]).toMatchObject({ id: '299', readBy: [{ id: 'alice' }] });
    expect(merged[299]).toMatchObject({ id: '0', readBy: [{ id: 'alice' }] });
  });

  it('shows each reader only at the newest matching outgoing message and ignores duplicate or foreign receipts', () => {
    const { view, live } = thread();
    view.messages.set([message('new', 2), message('other', 1, false), message('old')]);
    const read = (userId: string, ...messageIds: string[]) =>
      live({ type: 'read', read: { userId, messageIds, userInitials: 'BO', userGender: 'man' } });
    read('alice', 'new');
    read('bob', 'missing');
    read('bob', 'other');
    expect(view.visibleReadReceiptsByMessageId).toEqual({});
    read('bob', 'old');
    read('sam', 'old');
    read('bob', 'old', 'new');
    read('bob', 'new');
    expect(view.visibleReadReceiptsByMessageId).toMatchObject({ old: [{ id: 'sam' }], new: [{ id: 'bob' }] });
    expect(view.freshReadKeys.has('new:bob')).toBe(true);
    vi.advanceTimersByTime(1600);
    expect(view.freshReadKeys.size).toBe(0);
    view.resetVisibleReadReceipts();
    expect(view.visibleReadReceiptsByMessageId).toEqual({});
    expect(view.latestVisibleReadMessageIdByReaderId).toEqual({});
  });

  it('extends remote typing until idle, and clears all indicators on reconnect', async () => {
    const { view, api, live } = thread();
    const typing = (userId: string, typing = true) =>
      live({ type: 'typing', typing: { userId, userInitials: 'BO', typing } });
    typing('alice');
    typing('');
    expect(view.typingIndicatorLabel()).toBe('');
    typing('bob');
    expect(view.typingIndicatorLabel()).toBe('BO is typing');
    vi.advanceTimersByTime(2000);
    typing('bob');
    typing('sam');
    expect(view.typingIndicatorLabel()).toBe('Several people are typing');
    typing('sam', false);
    vi.advanceTimersByTime(1500);
    expect(view.typingIndicators()).toHaveLength(1);
    vi.advanceTimersByTime(1700);
    expect(view.typingIndicators()).toEqual([]);
    typing('sam');
    api.loadChatMessagesResult.mockResolvedValueOnce({ items: [message('restored')] });
    live({ type: 'reconnected' });
    await vi.advanceTimersByTimeAsync(0);
    expect(view.typingIndicators()).toEqual([]);
    expect(view.messages()).toMatchObject([{ id: 'restored' }]);
  });

  it('merges confirmed and unresolved sends on reconnect and discards stale or failed snapshots', async () => {
    const { view, api, chat } = thread();
    const pending = { ...message('draft', 3), clientId: 'c', deliveryState: 'pending', readBy: [{ id: 'bob' }] };
    const expired = { ...message('expired', 8), text: 'Keep', deliveryState: 'timed-out' };
    view.messages.set([pending, expired]);
    api.loadChatMessagesResult.mockResolvedValueOnce({ items: [
      { ...message('saved', 4), clientId: 'c' }, message('other', 2, false)
    ] });
    await view.resyncChatThreadFromServer(chat);
    expect(view.messages()).toMatchObject([expired, { id: 'saved', readBy: [{ id: 'bob' }] }, { id: 'other' }]);
    const rows = view.messages();
    api.loadChatMessagesResult.mockRejectedValueOnce(new Error('network'));
    await view.resyncChatThreadFromServer(chat);
    api.loadChatMessagesResult.mockResolvedValueOnce({ items: [] });
    const late = view.resyncChatThreadFromServer(chat);
    view.loadedSessionKey = null;
    await late;
    expect(view.messages()).toBe(rows);
    await view.resyncChatThreadFromServer(chat);
    expect(api.loadChatMessagesResult).toHaveBeenCalledTimes(3);
  });

  it('binds a single live listener and ignores events after moving to another room', async () => {
    const { view, chat, api } = thread();
    const unsubscribe = vi.fn();
    api.watchChatEvents.mockResolvedValue(unsubscribe);
    await view.startLiveChatUpdates(chat, 'old');
    await view.startLiveChatUpdates(chat, key);
    await view.startLiveChatUpdates(chat, key);
    expect(api.watchChatEvents).toHaveBeenCalledOnce();
    const notify = api.watchChatEvents.mock.calls[0][1];
    notify({ type: 'ack', message: message('stored') });
    view.loadedSessionKey = 'another';
    notify({ type: 'message', message: message('late', 2, false) });
    expect(view.messages()).toMatchObject([{ id: 'stored' }]);
    view.teardownLiveChatUpdates();
    expect(unsubscribe).toHaveBeenCalledOnce();
  });
});

describe('Chat delivery and reactions', () => {
  it('sends a trimmed reply, preserves the client key on confirmation and ignores the matching live echo', async () => {
    const { view, chat, api, live, emit } = thread();
    const source = message('source', 1, false);
    view.messages.set([source]);
    view.setReplyTarget(source);
    view.onDraftMessageChange('  Reply  ');
    const saved = { ...message('confirmed', 60), text: 'Reply' };
    api.sendChatMessageWithAttachments.mockResolvedValueOnce(saved);
    await view.sendMessage();
    const pending = view.messages()[0];
    expect(pending).toMatchObject({ deliveryState: 'pending', text: 'Reply', sender: 'You',
      replyTo: { id: 'source', sender: 'Bob', text: 'Hello' } });
    expect(pending.clientId).toBe(pending.id);
    expect(view.replyTarget).toBeNull();
    expect(view.draftMessage).toBe('');
    expect(api.sendChatTyping).toHaveBeenLastCalledWith(chat, false);
    await vi.advanceTimersByTimeAsync(0);
    expect(api.sendChatMessageWithAttachments).toHaveBeenCalledWith(chat, 'Reply', [], pending.id, pending.replyTo);
    expect(view.messages()).toMatchObject([{ id: 'confirmed', clientId: pending.id }, source]);
    expect(emit).toHaveBeenCalledWith(expect.objectContaining({ lastSenderId: 'alice', lastMessage: 'Reply' }));
    live({ type: 'ack', message: { ...saved, clientId: pending.id } });
    vi.advanceTimersByTime(3100);
    expect(view.messages()).toHaveLength(2);
    expect(view.messages()[0].deliveryState).toBeUndefined();
    expect(api.markChatRead).not.toHaveBeenCalled();
  });

  it('times out a failed send and retries with the original client identifier, attachment and reply', async () => {
    const { view, chat, api } = thread();
    const image = { id: 'photo', type: 'image', title: 'Photo' };
    view.draftMessage = ' Caption ';
    view.replyTarget = { id: 'earlier', sender: 'Sam', text: 'Look' };
    api.sendChatMessageWithAttachments.mockRejectedValueOnce(new Error('offline'));
    view.sendLocalAttachmentMessage(image);
    const pending = view.messages()[0];
    expect(pending).toMatchObject({ text: 'Caption', attachments: [image], deliveryState: 'pending' });
    view.resendMessage(pending);
    await vi.advanceTimersByTimeAsync(3000);
    const failed = view.messages()[0];
    expect(failed.deliveryState).toBe('timed-out');
    expect(api.sendChatMessageWithAttachments).toHaveBeenCalledOnce();
    view.resendMessage({ ...failed, mine: false });
    view.resendMessage({ ...failed, clientId: ' ' });
    api.sendChatMessageWithAttachments.mockResolvedValueOnce({ ...message('stored', 63), attachments: [image] });
    view.onDispatchedChatMenuSelect({ context: { menu: 'message-action', action: 'resend', message: failed } });
    expect(view.messages()[0]).toMatchObject({ deliveryState: 'pending', sentAtIso: at(63), readBy: [] });
    await vi.advanceTimersByTimeAsync(0);
    expect(api.sendChatMessageWithAttachments).toHaveBeenCalledTimes(2);
    expect(api.sendChatMessageWithAttachments).toHaveBeenLastCalledWith(chat, 'Caption', [image], pending.id, pending.replyTo);
    expect(view.messages()).toMatchObject([{ id: 'stored', clientId: pending.id }]);
    expect(view.pendingMessageTimeouts.size).toBe(0);
  });


  it('confirms one send without re-reading the other 299 messages or rebuilding the receipts', () => {
    const { view } = thread();
    const pending = { ...message('pending:c', 300), clientId: 'pending:c', deliveryState: 'pending' };
    const rows = [pending, ...Array.from({ length: 299 }, (_, i) => message(String(i), 299 - i))];
    view.messages.set(rows);
    const index = view.messagesById();
    const receipts = vi.spyOn(view, 'rebuildVisibleReadReceipts');
    const read = vi.fn(() => '150');
    Object.defineProperty(rows[151], 'id', { get: read });
    view.confirmPendingChatMessage('pending:c', message('saved', 301));
    expect(view.messagesById()).toBe(index);
    expect(index.get('saved')).toMatchObject({ clientId: pending.id });
    expect(index.get(pending.id)).toBeUndefined();
    expect(index.matchPending(pending)).toBeUndefined();
    expect(rows[0]).toBe(pending);
    expect(read).not.toHaveBeenCalled();
    expect(receipts).not.toHaveBeenCalled();
  });

  it('discards unsent reactions when closing a conversation', () => {
    const { view } = thread();
    const pending = view.buildOptimisticChatMessage('hello');
    view.messages.set([pending]);
    view.toggleReaction(pending, '👍');
    expect(view.queuedReactionByPendingMessageId.size).toBe(1);
    view.close();
    expect(view.queuedReactionByPendingMessageId.size).toBe(0);
  });

  it('reorders a revised timestamp and reconciles a late confirmation between two messages', () => {
    const { view } = thread();
    const draft = { ...message('draft', 4), deliveryState: 'pending' };
    view.messages.set([draft, message('previous', 2)]);
    view.confirmPendingChatMessage('draft', message('saved', 1));
    expect(view.messages().map((row: any) => row.id)).toEqual(['previous', 'saved']);
    view.replaceExistingChatMessage(message('saved', 5));
    expect(view.messages().map((row: any) => row.id)).toEqual(['saved', 'previous']);
  });

  it('retains the server presentation for incomplete drafts and restores a visible read receipt', () => {
    const { view } = thread();
    const draft = { id: 'p', text: 'Hello', mine: true, sentAtIso: at(1), deliveryState: 'pending' };
    view.messages.set([draft]);
    view.confirmPendingChatMessage('p', { ...message('saved', 2), readBy: [{ id: 'bob' }] });
    expect(view.messages()[0].senderAvatar.id).toBe('alice');
    expect(view.visibleReadReceiptsByMessageId.saved).toMatchObject([{ id: 'bob' }]);
    view.messages.set([draft]);
    view.confirmPendingChatMessage('p', message('peer', 2, false));
    expect(view.messages()[0]).toMatchObject({ mine: false, sender: 'Bob' });
  });
  it('retains the last queued reaction until a pending send has a server ID', async () => {
    const { view, chat, api, live } = thread();
    view.draftMessage = 'Hello';
    await view.sendMessage();
    const pending = view.messages()[0];
    view.toggleReaction(pending, '👍');
    view.toggleReaction(pending, '❤️');
    expect(api.updateChatMessage).not.toHaveBeenCalled();
    live({ type: 'ack', message: { ...message('server', 62), clientId: pending.clientId } });
    expect(api.updateChatMessage).toHaveBeenCalledExactlyOnceWith(chat, 'server', { reactionEmoji: '❤️' });
    expect(view.queuedReactionByPendingMessageId.size).toBe(0);
    expect(view.messages()).toMatchObject([{ id: 'server', deliveryState: 'pending',
      reactions: [{ userId: 'alice', emoji: '❤️', userInitials: 'AL' }] }]);
    await vi.advanceTimersByTimeAsync(3001);
    expect(view.messages()[0].deliveryState).toBeUndefined();
  });

  it('removes just my reaction and ignores a late acknowledgement of the previous choice', async () => {
    const { view, api, chat } = thread();
    const peer = { userId: 'other', userName: 'Sam', emoji: '👍' };
    const original = { ...message('m'), reactions: [peer, { userName: ' You ', emoji: '😮' }] };
    view.messages.set([original]);
    let confirm!: (value: boolean) => void;
    api.updateChatMessage.mockReturnValueOnce(new Promise<boolean>(resolve => { confirm = resolve; }))
      .mockRejectedValueOnce(new Error('offline'));
    view.onEmojiPickerMenuSelect(original, { context: { emoji: '👍' } });
    view.openReactionDetails(view.messages()[0]);
    expect(view.reactionDetailsRows()).toHaveLength(2);
    view.reactionDetailsFilter.set('😮');
    expect(view.reactionDetailsRows()).toEqual([]);
    view.closeReactionDetails();
    view.onEmojiPickerMenuSelect(original, { value: ' 👍 ' });
    expect(api.updateChatMessage).toHaveBeenLastCalledWith(chat, 'm', { reactionEmoji: null });
    expect(view.messages()[0].reactions).toEqual([peer]);
    confirm(true);
    await vi.advanceTimersByTimeAsync(3000);
    expect(view.messages()[0].deliveryState).toBe('timed-out');
    expect(view.reactionDetailsMessage()).toBeNull();
  });


  it.each(['edit', 'delete', 'reaction', 'pin'])('does not let a late %s clear a newer pin timeout', async kind => {
    const { view, api } = thread();
    const row = message('shared');
    view.messages.set([row]);
    let finish!: (value: boolean) => void;
    api.updateChatMessage.mockReturnValueOnce(new Promise<boolean>(resolve => { finish = resolve; }))
      .mockResolvedValueOnce(null);
    if (kind === 'edit') {
      view.beginEditMessage(row);
      view.commitEditMessage('Updated');
    } else if (kind === 'reaction') {
      view.toggleReaction(row, '👍');
    } else if (kind === 'delete') {
      view.unsendMessage(row);
      view.clearPendingMessageTimers();
      view.messages.set([row]);
    } else {
      view.togglePinMessage(row);
    }
    view.togglePinMessage(view.messages()[0]);
    finish(true);
    await vi.advanceTimersByTimeAsync(3001);
    expect(view.messages()[0].deliveryState).toBe('timed-out');
  });


  it('recognizes the chat owner, active profile and legacy aliases without rereading the profile per reaction', () => {
    const { view, api } = thread();
    view.chatHeader = { chatId: 'room', ownerUserId: 'owner' };
    const profile = view.userProfileStore.activeUserProfile = vi.fn().mockReturnValue({ id: 'alice', name: 'Alice' });
    const row = {
      ...message('shared', 0, false),
      reactions: [' bob ', 'self', 'me', ' alice ', 'owner'].map(userId => ({ userId, emoji: '👍' }))
    };
    view.messages.set([row]);
    view.toggleReaction(row, '👍');
    expect(api.updateChatMessage).toHaveBeenCalledWith(expect.anything(), 'shared', { reactionEmoji: null });
    expect(view.messages()[0].reactions).toEqual([{ userId: ' bob ', emoji: '👍' }]);
    expect(profile).toHaveBeenCalledOnce();
  });
  it('does not acknowledge a third reaction with a late first response', async () => {
    const { view, api } = thread();
    const row = message('one', 5, false);
    view.messages.set([row]);
    let finish!: (value: boolean) => void;
    api.updateChatMessage.mockReturnValueOnce(new Promise<boolean>(resolve => { finish = resolve; }))
      .mockResolvedValueOnce(true).mockReturnValueOnce(new Promise(() => {}));
    view.toggleReaction(row, '👍');
    view.toggleReaction(row, '❤️');
    await vi.advanceTimersByTimeAsync(0);
    view.toggleReaction(row, '😮');
    finish(true);
    await vi.advanceTimersByTimeAsync(3001);
    expect(view.messages()[0]).toMatchObject({ deliveryState: 'timed-out', reactions: [{ emoji: '😮' }] });
  });
  it('matches an acknowledgement to the closest pending send within the time window', () => {
    const { view, live } = thread();
    const draft = (id: string, seconds: number) => ({ ...message(id, seconds), deliveryState: 'pending' });
    view.messages.set([draft('far', 1), draft('near', 59), draft('earlier', 48), message('other', 56, false)]);
    live({ type: 'ack', message: message('stored', 60) });
    expect(view.messages().map(({ id }: { id: string }) => id)).toEqual(['stored', 'other', 'earlier', 'far']);
    live({ type: 'error', clientId: 'earlier' });
    expect(view.messages()[2].deliveryState).toBe('timed-out');
    live({ type: 'ack', message: message('different', 120) });
    expect(view.messages()).toHaveLength(5);
    live({ type: 'error', messageId: 'missing' });
    expect(view.messages()[0].deliveryState).toBeUndefined();
  });

  it('coalesces stored and pending copies when the confirmation arrived before the request finished', () => {
    const { view } = thread();
    const pending = { ...message('pending:c'), clientId: 'pending:c', deliveryState: 'pending', readBy: [{ id: 'bob' }] };
    view.messages.set([pending, { ...message('stored'), readBy: [{ id: 'sam' }] }]);
    view.confirmPendingChatMessage('pending:c', message('stored'));
    expect(view.messages()).toHaveLength(1);
    expect(view.messages()[0].readBy.map(({ id }: { id: string }) => id).sort()).toEqual(['bob', 'sam']);
    view.confirmPendingChatMessage('pending:c', message('stored'));
    expect(view.messages()).toHaveLength(1);
  });

  it('ignores a completed request after switching rooms', async () => {
    const { view, api } = thread();
    api.sendChatMessageWithAttachments.mockResolvedValueOnce(message('late'));
    view.draftMessage = 'Hello';
    await view.sendMessage();
    view.loadedSessionKey = 'other';
    view.messages.set([]);
    view.clearPendingMessageTimers();
    await vi.advanceTimersByTimeAsync(3100);
    expect(view.messages()).toEqual([]);
  });

  it.each(['event', 'asset'])('creates the %s service conversation before the first outgoing message', async serviceContext => {
    const { view, chat, api } = thread();
    const context = { ...chat, serviceContext, eventId: 'e', subEventId: 'sub', assetId: 'a' };
    api.ensureServiceChat.mockResolvedValueOnce({ ...chat, id: 'persisted' });
    await view.sendPersistedChatMessageWithAttachments(context, 'Hi', [], 'client');
    expect(api.ensureServiceChat).toHaveBeenCalledWith(expect.objectContaining({
      serviceContext, eventId: 'e', targetUserId: 'bob', subEventId: 'sub', assetId: 'a'
    }));
    expect(api.sendChatMessageWithAttachments).toHaveBeenCalledWith(expect.objectContaining({
      id: 'persisted', eventId: 'e', serviceContext
    }), 'Hi', [], 'client', undefined);
    await expect(view.ensureServiceChatBeforeFirstMessage({ ...context, memberIds: ['alice'] }))
      .rejects.toThrow('Service chat context is incomplete');
    await expect(view.ensureServiceChatBeforeFirstMessage(context)).rejects.toThrow('could not be created');
  });
});

describe('Chat composer and message actions', () => {
  it('only broadcasts typing on transitions, resets idle time and stops on clearing the draft', () => {
    const { view, api, chat } = thread();
    view.chatInitialLoadPending = true;
    view.onDraftMessageChange('wait');
    expect(api.sendChatTyping).not.toHaveBeenCalled();
    view.chatInitialLoadPending = false;
    view.onDraftMessageChange('A');
    vi.advanceTimersByTime(1700);
    view.onDraftMessageChange('AB');
    vi.advanceTimersByTime(1700);
    expect(api.sendChatTyping).toHaveBeenCalledExactlyOnceWith(chat, true);
    vi.advanceTimersByTime(100);
    expect(api.sendChatTyping).toHaveBeenLastCalledWith(chat, false);
    view.onDraftMessageChange('C');
    view.onDraftMessageChange('  ');
    vi.advanceTimersByTime(1800);
    expect(api.sendChatTyping.mock.calls.map(([, state]) => state)).toEqual([true, false, true, false]);
  });


  it('handles quick emoji actions against the current row only', () => {
    const { view, api } = thread();
    const row = message('emoji', 0, false);
    view.messages.set([row]);
    view.toggleQuickReactions(row);
    const action = { context: { menu: 'emoji-reaction', emoji: '👍' } };
    view.onDispatchedChatMenuSelect(action);
    expect(api.updateChatMessage).toHaveBeenCalledWith(expect.anything(), 'emoji', { reactionEmoji: '👍' });
    view.toggleQuickReactions(row);
    view.messages.set([]);
    view.onDispatchedChatMenuSelect(action);
    view.onDispatchedChatMenuSelect({});
    expect(view.quickReactionMessageId).toBe('');
    expect(api.updateChatMessage).toHaveBeenCalledOnce();
  });

  it('clears unavailable reaction details and ignores deleted replies and missing references', () => {
    const { view, api } = thread();
    const row = { ...message('one'), reactions: [{ userId: 'bob', emoji: '👍' }] };
    view.messages.set([row]);
    view.openReactionDetails(row);
    view.messages.set([message('one')]);
    expect(view.reactionDetailsRows()).toEqual([]);
    view.openReactionDetails({ reactions: row.reactions });
    expect(view.reactionDetailsMessage()).toBeNull();
    view.openReactionDetails(message('two'));
    view.setReplyTarget({ ...row, deletedAtIso: at(1) });
    expect(view.replyTarget).toBeNull();
    view.jumpToReplySource(row);
    expect(view.replyPreviewParts(null)).toEqual({ title: 'Message', meta: '' });
    expect(view.replyPreviewParts({ text: 'Sent an image' })).toEqual({ title: 'Image', meta: '' });
    view.selectMessage({});
    view.startMessageLongPress({});
    view.toggleQuickReactions({});
    view.toggleReaction({}, '👍');
    view.onEmojiPickerMenuSelect(row, {});
    expect(api.updateChatMessage).not.toHaveBeenCalled();
  });

  it('retains the original message ID for retry when an older message has no client ID', async () => {
    const { view, api, chat } = thread();
    const row = { ...message('old'), deliveryState: 'timed-out' };
    view.messages.set([row]);
    view.resendMessage({ ...row, id: null });
    view.resendMessage(row);
    await vi.advanceTimersByTimeAsync(0);
    expect(api.sendChatMessageWithAttachments).toHaveBeenCalledExactlyOnceWith(chat, 'Hello', [], 'old', undefined);
    view.chatHeader = null;
    view.resendMessage(row);
    expect(api.sendChatMessageWithAttachments).toHaveBeenCalledOnce();
  });

  it('handles rejected desktop Enter through the existing error handler', async () => {
    const { view } = thread();
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    const handler = vi.spyOn(view.actionErrors, 'handleError').mockImplementation(() => undefined);
    const error = new Error('share lookup failed');
    vi.spyOn(view, 'sendMessage').mockRejectedValueOnce(error);
    view.onComposerKeydown(new KeyboardEvent('keydown', { key: 'Enter' }));
    await vi.advanceTimersByTimeAsync(0);
    expect(handler).toHaveBeenCalledWith(error);
  });

  it('keeps the original draft when an edit has no target or its message was removed', () => {
    const { view, api } = thread();
    view.draftMessage = 'keep this';
    view.commitEditMessage('orphan');
    view.editingMessageId = 'removed';
    view.commitEditMessage('updated');
    expect(api.updateChatMessage).not.toHaveBeenCalled();
    expect(view.draftMessage).toBe('keep this');
    view.openVoiceComposer();
    view.closeTransientMessageUi();
    expect(view.voiceComposerOpen).toBe(false);
    view.pollOptionDrafts = [];
    view.openPollComposer();
    expect(view.pollOptionDrafts).toEqual(['', '']);
    view.closeTransientMessageUi();
    expect(view.pollComposerOpen).toBe(false);
  });

  it('handles attachment and support actions and a missing composer line height', () => {
    const { view } = thread();
    const click = vi.fn();
    view.imageAttachmentInput = { nativeElement: { click } };
    view.openImageAttachmentPicker(new Event('click'));
    expect(click).toHaveBeenCalledOnce();
    const share = vi.spyOn(view, 'shareCurrentWorkspaceWithSupport').mockResolvedValue(undefined);
    view.openSelectedChatMenuControl({ id: 'app-support-share-workspace' });
    expect(share).toHaveBeenCalledOnce();
    const textarea = document.createElement('textarea');
    Object.defineProperty(textarea, 'scrollHeight', { value: 300 });
    view.messageTextarea = { nativeElement: textarea };
    view.resizeComposerTextarea();
    expect(textarea.style.height).toBe('120px');
    const blur = vi.spyOn(textarea, 'blur');
    view.blurEventTarget({ currentTarget: textarea });
    view.blurEventTarget({ target: textarea });
    expect(blur).toHaveBeenCalledTimes(2);
  });
  it('limits composer height to six lines, replaces an emoji token and keeps focus', () => {
    const { view } = thread();
    const textarea = document.createElement('textarea');
    Object.defineProperty(textarea, 'scrollHeight', { value: 300 });
    textarea.style.lineHeight = '24px';
    const focus = vi.spyOn(textarea, 'focus');
    view.messageTextarea = { nativeElement: textarea };
    view.onDraftMessageChange('Hi :)');
    expect(textarea.style.height).toBe('144px');
    const event = new Event('click', { cancelable: true });
    view.applyComposerEmojiSuggestion({ emoji: '🙂' }, event);
    vi.advanceTimersByTime(0);
    expect(view.draftMessage.trim()).toBe('Hi 🙂');
    expect(event.defaultPrevented).toBe(true);
    expect(focus).toHaveBeenCalledOnce();
  });

  it('sends on desktop Enter and keeps mobile and Shift+Enter available for new lines', async () => {
    const { view, api } = thread();
    const press = (key: string, shiftKey = false) => {
      const event = new KeyboardEvent('keydown', { key, shiftKey, cancelable: true });
      view.onComposerKeydown(event);
      return event.defaultPrevented;
    };
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    view.draftMessage = 'Hello';
    expect(press('Enter')).toBe(false);
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    expect(press('Enter', true)).toBe(false);
    expect(press('Escape')).toBe(false);
    expect(press('Enter')).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(api.sendChatMessageWithAttachments).toHaveBeenCalledOnce();
    await view.sendMessage();
    expect(api.sendChatMessageWithAttachments).toHaveBeenCalledOnce();
  });

  it('restricts editing to own visible messages and commits a changed draft without adding a row', async () => {
    const { view, chat, api } = thread();
    const mine = message('edit', 3);
    const other = message('other', 2, false);
    view.messages.set([mine, other]);
    view.beginEditMessage(other);
    view.beginEditMessage({ ...mine, deletedAtIso: at(4) });
    expect(view.draftMessage).toBe('');
    view.onDispatchedChatMenuSelect({ context: { menu: 'message-action', action: 'edit', message: mine } });
    expect(view.draftMessage).toBe(mine.text);
    view.cancelEditing();
    expect(view.draftMessage).toBe('');
    view.beginEditMessage(mine);
    view.draftMessage = '  Revised  ';
    await view.sendMessage();
    expect(api.updateChatMessage).toHaveBeenCalledExactlyOnceWith(chat, 'edit', { text: 'Revised' });
    expect(api.sendChatMessageWithAttachments).not.toHaveBeenCalled();
    expect(view.messages()).toMatchObject([{ id: 'edit', text: 'Revised', editedAtIso: at(60) }, other]);
    expect(view.messages()[0].deliveryState).toBeUndefined();
    expect(view.editingMessageId).toBe('');
  });

  it('hides the contents of a removed outgoing message and leaves other senders alone', async () => {
    const { view, api, chat } = thread();
    const mine = { ...message('remove', 3), pinnedAtIso: at(4), replyTo: { id: 'other' },
      reactions: [{ userId: 'bob' }], attachments: [{ type: 'image' }] };
    const other = message('other', 1, false);
    view.messages.set([mine, other]);
    view.unsendMessage(other);
    view.onDispatchedChatMenuSelect({ context: { menu: 'message-action', action: 'unsend', message: mine } });
    expect(api.updateChatMessage).toHaveBeenCalledExactlyOnceWith(chat, 'remove', { deleted: true });
    expect(view.messages()).toMatchObject([{ deletedByUserId: 'alice', text: '', reactions: [], attachments: [],
      pinnedAtIso: null, replyTo: null, deliveryState: 'pending' }, other]);
    await vi.advanceTimersByTimeAsync(3001);
    expect(view.messages()[0].deliveryState).toBeUndefined();
  });

  it('sorts pins by pin time and keeps a more recent highlight when an old one expires', async () => {
    const { view, api, chat } = thread();
    const old = { ...message('old'), pinnedAtIso: at(1) };
    const recent = message('recent', 5);
    view.messages.set([old, recent]);
    view.onDispatchedChatMenuSelect({ context: { menu: 'message-action', action: 'pin', message: recent } });
    await vi.advanceTimersByTimeAsync(0);
    view.openPinnedMessagesDialog();
    expect(view.pinnedRows()).toMatchObject([{ message: { id: 'recent' } }, { message: { id: 'old' } }]);
    view.selectPinnedMessage(old);
    expect(view.pinnedDialogOpen).toBe(false);
    vi.advanceTimersByTime(800);
    view.selectPinnedMessage(recent);
    vi.advanceTimersByTime(400);
    expect(view.highlightedMessageId).toBe('recent');
    vi.advanceTimersByTime(800);
    expect(view.highlightedMessageId).toBe('');
    view.togglePinMessage(view.pinnedMessages()[0]);
    expect(api.updateChatMessage).toHaveBeenLastCalledWith(chat, 'recent', { pinned: false });
    expect(view.pinnedMessages()).toMatchObject([old]);
  });

  it('cancels a long press on release, dismisses tools on scroll and closes the emoji picker on a second click', () => {
    const { view } = thread();
    const row = message('m');
    const scroll = document.createElement('div');
    const button = document.createElement('button');
    const blur = vi.spyOn(button, 'blur');
    const event = { stopPropagation: vi.fn(), target: button };
    view.chatThreadSmartList = { scrollElement: () => scroll, closeMenu: vi.fn(), menuOpen: () => false };
    view.startMessageLongPress(row);
    view.clearMessageLongPress();
    vi.advanceTimersByTime(420);
    expect(view.selectedMessageId()).toBe('');
    view.startMessageLongPress(row);
    vi.advanceTimersByTime(420);
    expect(view.selectedMessageId()).toBe('m');
    view.selectMessage(row, event);
    expect(view.selectedMessageId()).toBe('');
    view.selectMessage(row, event);
    expect(view.selectedMessageToolsDown).toBe(true);
    view.toggleQuickReactions(row, event);
    expect(view.quickReactionOpenDown).toBe(true);
    view.toggleQuickReactions(row, event);
    expect(blur).toHaveBeenCalledOnce();
    scroll.dispatchEvent(new Event('scroll'));
    expect(view.selectedMessageId()).toBe('');
    view.selectMessage({ ...row, deletedAtIso: at(5) });
    view.startMessageLongPress({ ...row, deletedAtIso: at(5) });
    vi.advanceTimersByTime(420);
    expect(view.selectedMessageId()).toBe('');
  });

  it.each([
    ['event', 'Event · Market · Friday'], ['asset', 'Asset · Market · Friday'], ['image', 'Image'],
    ['voice', 'Sent a voice clip'], ['poll', 'Created a poll'], ['link', 'Market']
  ])('builds a %s reply preview and expands the list to the source', (type, expected) => {
    const { view } = thread();
    const source = { ...message('source'), text: '', attachments: [{ type, title: 'Market', subtitle: 'Friday' }] };
    view.onDispatchedChatMenuSelect({ context: { menu: 'message-action', action: 'reply', message: source } });
    expect(view.replyTarget).toEqual({ id: 'source', sender: 'yourself', text: expected });
    const reply = { ...message('reply', 1), replyTo: view.replyTarget };
    view.messages.set([reply, source]);
    const preview = view.replyPreviewParts(reply.replyTo);
    expect([preview.title, preview.meta].filter(Boolean).join(' · ')).toBe(expected);
    const replaceVisibleItems = vi.fn();
    view.chatThreadSmartList = { itemsSnapshot: () => [reply], closeMenu: vi.fn(), scrollElement: () => null, replaceVisibleItems };
    view.jumpToReplySource({ replyTo: { id: 'missing' } });
    expect(replaceVisibleItems).not.toHaveBeenCalled();
    view.jumpToReplySource(reply);
    expect(replaceVisibleItems).toHaveBeenCalledWith([reply, source], { total: 2 });
    expect(view.highlightedMessageId).toBe('source');
    vi.advanceTimersByTime(1200);
    expect(view.highlightedMessageId).toBe('');
    view.clearReplyTarget();
    expect(view.replyTarget).toBeNull();
  });
});

describe('Voice messages', () => {
  function microphone(format = 'audio/webm') {
    const stopTrack = vi.fn();
    const stream = { getTracks: () => [{ stop: stopTrack }] };
    const getUserMedia = vi.fn().mockResolvedValue(stream);
    const start = vi.fn();
    class Recorder {
      static isTypeSupported = vi.fn((type: string) => type === 'audio/webm');
      state = 'inactive';
      mimeType = format;
      onstop: (() => void) | null = null;
      ondataavailable: ((event: { data: Blob }) => void) | null = null;
      start() { start(); this.state = 'recording'; }
      stop() {
        this.state = 'inactive';
        this.ondataavailable?.({ data: new Blob(['voice']) });
        this.onstop?.();
      }
    }
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
    vi.stubGlobal('MediaRecorder', Recorder);
    return { getUserMedia, stream, stopTrack, start };
  }


  it('handles a recorder with no format and no audio in its first chunk', async () => {
    const { view } = thread();
    microphone('');
    await view.startVoiceRecording();
    view.voiceRecorder.ondataavailable({ data: new Blob() });
    expect(view.voiceRecorderChunks).toEqual([]);
    expect(view.voiceClipMimeType).toBe('audio/webm');
    view.discardVoiceRecording();
  });
  it.each(['discard', 'stop', 'destroy'])('releases delayed microphone access after %s without starting the recorder', async action => {
    const { view } = thread();
    const { start, stopTrack } = microphone();
    const opening = view.startVoiceRecording();
    if (action === 'destroy') TestBed.resetTestingModule();
    else if (action === 'stop') view.stopVoiceRecording();
    else view.discardVoiceRecording();
    await opening;
    expect(stopTrack).toHaveBeenCalledOnce();
    expect(start).not.toHaveBeenCalled();
    expect(view.voiceRecordingState).toBe('idle');
  });

  it('ignores a late permission denial from a cancelled request during a new recording', async () => {
    const { view } = thread();
    const { getUserMedia, stopTrack } = microphone();
    let deny!: (error: Error) => void;
    getUserMedia.mockReturnValueOnce(new Promise((_, reject) => { deny = reject; }));
    const first = view.startVoiceRecording();
    view.discardVoiceRecording();
    await view.startVoiceRecording();
    deny(new Error('Permission denied'));
    await first;
    expect(view.voiceRecordingState).toBe('recording');
    expect(view.voiceRecorderError).toBe('');
    expect(stopTrack).not.toHaveBeenCalled();
    view.discardVoiceRecording();
    expect(stopTrack).toHaveBeenCalledOnce();
  });

  it('releases an acquired track if recorder construction fails', async () => {
    const { view } = thread();
    const { stopTrack } = microphone();
    vi.stubGlobal('MediaRecorder', class { constructor() { throw new Error('Unsupported codec'); } });
    await view.startVoiceRecording();
    expect(stopTrack).toHaveBeenCalledOnce();
    expect(view.voiceRecordingState).toBe('idle');
    expect(view.voiceComposerOpen).toBe(true);
  });

  it('does not restore a discarded clip when the audio reader completes later', async () => {
    const { view } = thread();
    microphone();
    let finish!: (url: string) => void;
    vi.spyOn(view, 'blobToDataUrl').mockReturnValue(new Promise<string>(resolve => { finish = resolve; }));
    await view.startVoiceRecording();
    view.stopVoiceRecording();
    view.discardVoiceRecording();
    finish('data:audio/webm;base64,QQ==');
    await vi.advanceTimersByTimeAsync(0);
    expect(view.voiceRecordingState).toBe('idle');
    expect(view.canSendVoiceClip()).toBe(false);
  });

  it('keeps the recorded clip for retry and reuses the saved local audio source after upload', async () => {
    const { view, api } = thread();
    const { start, getUserMedia, stopTrack } = microphone();
    const dataUrl = 'data:audio/webm;base64,QQ==';
    vi.spyOn(view, 'blobToDataUrl').mockResolvedValue(dataUrl);
    const upload = vi.fn().mockResolvedValueOnce({ uploaded: false })
      .mockResolvedValueOnce({ uploaded: true, audioUrl: 'indexeddb:clip' });
    view.attachmentsService.uploadAudio = upload;
    view.chatVoiceClipsService.isVoiceClipUrl = (url: string) => url.startsWith('indexeddb:');
    view.openVoiceComposer();
    await view.sendVoiceClip();
    expect(upload).not.toHaveBeenCalled();
    await view.startVoiceRecording();
    await view.startVoiceRecording();
    expect(getUserMedia).toHaveBeenCalledExactlyOnceWith({ audio: true });
    expect(start).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(62000);
    expect(view.voiceDuration()).toBe('1:02');
    view.stopVoiceRecording();
    await vi.advanceTimersByTimeAsync(0);
    expect(stopTrack).toHaveBeenCalledOnce();
    expect(view.canSendVoiceClip()).toBe(true);
    await view.sendVoiceClip();
    expect(view.voiceRecorderError).toBe('Voice upload failed.');
    expect(view.canSendVoiceClip()).toBe(true);
    await view.sendVoiceClip();
    await vi.advanceTimersByTimeAsync(0);
    expect(upload).toHaveBeenLastCalledWith('room', expect.stringMatching(/^voice:alice:/),
      expect.objectContaining({ type: 'audio/webm', name: expect.stringMatching(/\.webm$/) }),
      { dataUrl, durationSeconds: 62, sizeBytes: 5 });
    expect(api.sendChatMessageWithAttachments.mock.calls[0][2]).toMatchObject([
      { type: 'voice', subtitle: '1:02', url: 'indexeddb:clip', sizeBytes: 5 }
    ]);
    expect(await firstValueFrom(view.voiceSources.get('indexeddb:clip'))).toBe(dataUrl);
    expect(view.voiceComposerOpen).toBe(false);
    expect(view.voiceDuration()).toBe('0:00');
  });


  it.each(['voice', 'token', 'event'])('drops %s results after the profile changes under an owned chat', async kind => {
    const { view, api, openInfo } = thread();
    const profile = view.userProfileStore.activeUserId = signal('alice');
    view.chatHeader = { chatId: 'room', ownerUserId: 'alice', channelType: 'contact' };
    view.voiceClipDataUrl = 'data:audio/webm;base64,QQ==';
    view.voiceRecordingState = 'recorded';
    view.attachmentsService.uploadAudio = vi.fn().mockResolvedValue({ uploaded: true, audioUrl: 'remote' });
    view.chatVoiceClipsService.isVoiceClipUrl = () => false;
    view.eventsService.queryKnownRecordById = vi.fn().mockResolvedValue({ id: 'trip' });
    const navigate = view.memberMenuStore.requestActivitiesNavigation = vi.fn();
    view.shareTokensService.resolveToken = vi.fn().mockResolvedValue({ kind: 'asset', entityId: 'car' });
    view.draftMessage = 'myscoutee:token:one';
    const action = kind === 'voice' ? view.sendVoiceClip()
      : kind === 'token' ? view.sendMessage() : view.openChatAttachment({ type: 'event', entityId: 'trip' });
    profile.set('sam');
    await action;
    await vi.advanceTimersByTimeAsync(0);
    expect(api.sendChatMessageWithAttachments).not.toHaveBeenCalled();
    expect(view.messages()).toEqual([]);
    expect(navigate).not.toHaveBeenCalled();
    expect(openInfo).not.toHaveBeenCalled();
    if (kind === 'voice') expect(view.voiceRecordingState).toBe('idle');
  });
  it('does not deliver an earlier room’s recording when an upload finishes after closing the composer', async () => {
    const { view, api } = thread();
    view.voiceClipDataUrl = 'data:audio/ogg;base64,QQ==';
    view.voiceClipMimeType = 'audio/ogg';
    view.voiceRecordingState = 'recorded';
    view.attachmentsService.uploadAudio = vi.fn().mockResolvedValue({ uploaded: true, audioUrl: 'indexeddb:clip' });
    const sending = view.sendVoiceClip();
    view.discardVoiceRecording();
    view.chatSession = { request: { chatId: 'other' }, openedAtIso: 'later' };
    view.chatHeader = { chatId: 'other' };
    await sending;
    expect(api.sendChatMessageWithAttachments).not.toHaveBeenCalled();
    expect(view.voiceSources.size).toBe(0);
    expect(view.messages()).toEqual([]);
  });


  it('uses the browser reader for both images and audio and reports read failures', async () => {
    const { view } = thread();
    vi.useRealTimers();
    const data = await view.blobToDataUrl(new Blob(['A'], { type: 'audio/webm' }));
    expect(data).toBe('data:audio/webm;base64,QQ==');
    vi.stubGlobal('FileReader', class {
      error: Error | null = null;
      onerror!: () => void;
      onload!: () => void;
      readAsDataURL(blob: Blob) {
        if (!blob.size) return this.onload();
        if (blob.size > 1) this.error = new Error('device error');
        this.onerror();
      }
    });
    expect(await view.blobToDataUrl(new Blob())).toBe('');
    await expect(view.blobToDataUrl(new Blob(['BB']))).rejects.toThrow('device error');
    const handler = vi.spyOn(view.actionErrors, 'handleError').mockImplementation(() => undefined);
    view.onImageAttachmentSelected({ target: { files: [new File(['A'], 'a.png', { type: 'image/png' })] } });
    await vi.waitFor(() => expect(handler).toHaveBeenCalledWith(expect.objectContaining({
      message: 'Unable to read chat attachment.'
    })));
  });

  it('sends a remote voice recording using the default format and clears empty captures', async () => {
    const { view, api } = thread();
    view.voiceClipMimeType = '';
    view.voiceRecorderChunks = [];
    await view.finalizeVoiceRecording();
    expect(view.voiceRecorderError).toBe('No audio was recorded.');
    view.voiceClipDataUrl = 'data:audio/webm;base64,QQ==';
    view.voiceRecordingState = 'recorded';
    view.attachmentsService.uploadAudio = vi.fn().mockResolvedValue({ uploaded: true, audioUrl: 'remote' });
    view.chatVoiceClipsService.isVoiceClipUrl = () => false;
    await view.sendVoiceClip();
    await vi.advanceTimersByTimeAsync(0);
    expect(api.sendChatMessageWithAttachments.mock.calls[0][2]).toMatchObject([
      { type: 'voice', url: 'remote', sizeBytes: null, mimeType: null }
    ]);
    expect(view.voiceSources.size).toBe(0);
    expect(view.dataUrlToFile('data:', 'empty', 'audio/webm')).toMatchObject({ type: 'audio/webm', size: 0 });
  });
  it('returns to review on network failure and resets a clip that cannot be read', async () => {
    const { view } = thread();
    view.voiceClipDataUrl = 'data:audio/mp4;base64,QQ==';
    view.voiceClipMimeType = 'audio/mp4';
    view.voiceRecordingState = 'recorded';
    view.attachmentsService.uploadAudio = vi.fn().mockRejectedValue(new Error('offline'));
    await view.sendVoiceClip();
    expect(view.canSendVoiceClip()).toBe(true);
    expect(view.voiceRecorderError).toBe('Voice upload failed.');
    microphone();
    vi.spyOn(view, 'blobToDataUrl').mockRejectedValue(new Error('read failed'));
    await view.startVoiceRecording();
    view.stopVoiceRecording();
    await vi.advanceTimersByTimeAsync(0);
    expect(view.voiceRecordingState).toBe('idle');
    expect(view.voiceRecorderError).toBe('No audio was recorded.');
  });

  it('handles unavailable devices and permission failures without sending a message', async () => {
    const { view, api } = thread();
    vi.stubGlobal('MediaRecorder', undefined);
    await view.startVoiceRecording();
    expect(view.voiceRecorderError).toContain('not available');
    const { getUserMedia } = microphone();
    getUserMedia.mockRejectedValueOnce(new Error('denied'));
    await view.startVoiceRecording();
    expect(view.voiceRecorderError).toContain('blocked');
    expect(view.voiceRecordingState).toBe('idle');
    expect(api.sendChatMessageWithAttachments).not.toHaveBeenCalled();
  });
});

describe('Chat links and attachments', () => {
  const bike = { id: 'ref', type: 'asset', entityId: 'bike', title: 'Bike', assetType: 'Transport',
    ownerUserId: 'sam', subtitle: 'Transport - Mountain bike - Leeds', previewUrl: 'bike.jpeg' };


  it('only offers a service invitation for the current case and attachment', () => {
    const { view } = thread();
    const context = view.communityCases.chatContext = signal({ id: 'case-1' });
    const invite = view.communityCases.inviteRecommendation = vi.fn();
    const check = view.communityCases.canInviteRecommendation = vi.fn((a: any) => a.type === 'service');
    const offering = { type: 'service', entityId: 'repairs', ownerUserId: 'provider', title: 'Repairs' };
    view.chatHeader = { chatId: 'room', channelType: 'case', ownerId: 'case-1' };
    const row = { ...message('one'), attachments: [bike, offering] };
    view.messages.set([row]);
    view.selectMessage(row);
    const menu = view.selectedMessageMenu();
    expect(menu.trigger.palette).toBe('blue');
    const inviteItem = menu.items[0];
    expect(inviteItem.id).toBe('chat-invite-provider-one');
    view.onDispatchedChatMenuSelect(inviteItem);
    expect(invite).toHaveBeenCalledExactlyOnceWith(offering);
    context.set({ id: 'case-2' });
    view.onDispatchedChatMenuSelect(inviteItem);
    expect(invite).toHaveBeenCalledOnce();
    expect(check).toHaveBeenCalledTimes(2);
    expect(view.selectedMessageMenu().items[0].id).toBe('chat-message-view-one');
    view.chatHeader = { chatId: 'room', channelType: 'case', ownerId: 'case-2' };
    view.onDispatchedChatMenuSelect(inviteItem);
    expect(invite).toHaveBeenCalledOnce();
    view.messages.set([message('one')]);
    expect(view.selectedMessageMenu().items[0].id).not.toContain('invite-provider');
  });

  it('opens the referenced service and the event belonging to the current room', () => {
    const { view } = thread();
    const openReference = vi.fn();
    view.communityCases.offerings = { openReference };
    view.openChatAttachment({ type: 'service', entityId: 'repairs' });
    view.openChatAttachment({ type: 'service' });
    expect(openReference.mock.calls).toEqual([['repairs'], ['']]);
    view.chatHeader = { chatId: 'room', channelType: 'mainEvent', ownerId: 'trip' };
    const open = vi.spyOn(view, 'openSelectedChatEvent').mockImplementation(() => undefined);
    view.openChatAttachment({ type: 'event', entityId: 'trip' });
    expect(open).toHaveBeenCalledOnce();
    view.viewSharedMessage(message('no-attachment'));
    view.openChatTextLink(undefined);
  });

  it('reports an event attachment with the event details and handles incomplete sender data', () => {
    const { view } = thread();
    const report = view.profileStore.openReportUserPopup = vi.fn();
    view.chatHeader = { chatId: 'room', channelType: 'mainEvent', ownerId: 'trip', title: 'Walk', dateIso: at(0) };
    const row = { ...message('post', 1, false), sender: '  ', attachments: [{ id: 'bike', type: 'asset' }] };
    view.reportMessage(row);
    expect(report).toHaveBeenCalledWith(expect.objectContaining({
      assetId: 'bike', assetType: null, targetName: 'Chat member', eventId: 'trip', eventTitle: 'Walk',
      eventTimeframe: at(0), ownerType: 'event', sourceText: 'Hello'
    }));
    view.reportMessage({ ...row, senderAvatar: null });
    view.chatHeader = { chatId: 'room', channelType: 'case' };
    view.reportMessage(row);
    view.chatHeader = null;
    view.reportMessage(row);
    expect(report).toHaveBeenCalledOnce();
  });
  it('uses the read-only asset view and preserves the owner and display details for a shared card', () => {
    const { view } = thread();
    const navigate = view.memberMenuStore.requestActivitiesNavigation = vi.fn();
    const row = { ...message('shared', 0, false), attachments: [bike] };
    view.messages.set([row]);
    view.selectMessage(row);
    const menu = view.selectedMessageMenu();
    expect(menu.items.map(({ id }: { id: string }) => id)).toContain('chat-message-report-shared');
    const viewAction = menu.items.find(({ id }: { id: string }) => id === 'chat-message-view-shared');
    view.onDispatchedChatMenuSelect(viewAction);
    expect(view.selectedMessageMenu()).toBeNull();
    expect(navigate).toHaveBeenCalledWith({
      type: 'assetExplore', assetType: 'Transport', assetId: 'bike', viewOnly: true,
      fallbackAsset: expect.objectContaining({ title: 'Bike', subtitle: 'Mountain bike - Leeds',
        city: 'Leeds', ownerUserId: 'sam', imageUrl: 'bike.jpeg' })
    });
    view.openChatAttachment({ type: 'asset' });
    expect(navigate).toHaveBeenLastCalledWith(expect.objectContaining({ fallbackAsset: undefined, assetType: 'Transport' }));
  });

  it('excludes unavailable items and deleted messages from the view action and explains missing assets', () => {
    const { view, openInfo } = thread();
    const unavailable = { ...bike, status: 'unavailable', unavailableReason: ' Trashed ' };
    expect(view.messageHasViewableAttachment({ attachments: [unavailable] })).toBe(false);
    expect(view.messageHasViewableAttachment({ deletedAtIso: at(1), attachments: [bike] })).toBe(false);
    view.openChatAttachment(unavailable);
    expect(openInfo).toHaveBeenCalledWith('Asset deleted', { title: 'Bike' });
    view.openChatAttachment({ ...unavailable, title: '', unavailableReason: 'archived' });
    expect(openInfo).toHaveBeenLastCalledWith('Asset unavailable', { title: 'asset' });
    view.openChatAttachment({ type: 'link' });
    expect(openInfo).toHaveBeenLastCalledWith(expect.stringContaining('not available'), { title: 'Shared item' });
  });


  it('keeps link and input handlers inert outside the browser', () => {
    const { view } = thread();
    const dialog = view.dialogStore.open = vi.fn();
    view.deploymentConfiguration.branding = () => ({ productName: 'Demo' });
    view.i18n.translateParams = () => 'Demo';
    try {
      vi.stubGlobal('window', undefined);
      vi.stubGlobal('document', undefined);
      expect(view.isMobileInputMode()).toBe(false);
      expect(view.isInternalHelpUrl(undefined)).toBe(false);
      view.openExternalAttachmentUrl({ url: '/admin/help/test' });
      expect(dialog).not.toHaveBeenCalled();
      view.openChatTextLink('https://example.test');
      dialog.mock.calls[0][0].onConfirm();
    } finally {
      vi.unstubAllGlobals();
    }
    view.chatSession = null;
    view.eventsService.queryKnownRecordById = vi.fn();
    view.openChatAttachment({ type: 'event', entityId: 'trip' });
    expect(view.eventsService.queryKnownRecordById).not.toHaveBeenCalled();
  });
  it('opens internal help directly, but asks before leaving the application', () => {
    const { view } = thread();
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const dialog = view.dialogStore.open = vi.fn();
    view.deploymentConfiguration.branding = () => ({ productName: 'Demo' });
    view.i18n.translateParams = (_key: string, params: { productName: string }) => params.productName;
    for (const url of ['/admin/help/one', location.origin + '/admin/help/two']) {
      view.openChatAttachment({ type: 'link', url });
      expect(open).toHaveBeenLastCalledWith(url, '_blank', 'noopener,noreferrer');
    }
    expect(dialog).not.toHaveBeenCalled();
    const foreign = 'https://example.test/admin/help/one';
    view.openChatAttachment({ type: 'link', url: foreign });
    expect(dialog).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ message: 'Demo' }));
    expect(open).toHaveBeenCalledTimes(2);
    dialog.mock.calls[0][0].onConfirm();
    expect(open).toHaveBeenLastCalledWith(foreign, '_blank', 'noopener,noreferrer');
    view.openChatTextLink('   ');
    const event = new Event('click', { cancelable: true });
    view.openChatTextLink(' https://example.test/ ', event);
    expect(event.defaultPrevented).toBe(true);
    expect(dialog).toHaveBeenCalledTimes(2);
    expect(view.isInternalHelpUrl('https://[')).toBe(false);
  });

  it('opens the current event in context and looks up other events before navigating', async () => {
    const { view, openInfo } = thread();
    const current = vi.spyOn(view, 'openSelectedChatEvent').mockImplementation(() => undefined);
    const load = view.eventsService.queryKnownRecordById = vi.fn();
    const navigate = view.memberMenuStore.requestActivitiesNavigation = vi.fn();
    view.selectedChatNavigationState.set({ eventId: 'here' });
    view.openChatAttachment({ type: 'event', entityId: 'here' });
    view.openChatAttachment({ type: 'event' });
    expect(current).toHaveBeenCalledTimes(2);
    expect(load).not.toHaveBeenCalled();
    load.mockResolvedValueOnce(null);
    view.openChatAttachment({ type: 'event', entityId: 'missing' });
    await vi.advanceTimersByTimeAsync(0);
    expect(openInfo).toHaveBeenCalledWith(expect.stringContaining('not available'), { title: 'Shared event' });
    for (const [record, target] of [
      [{ type: 'hosting' }, 'hosting'], [{ creatorUserId: 'alice' }, 'hosting'],
      [{ adminIds: ['alice'] }, 'hosting'], [{ creatorUserId: 'bob' }, 'events']
    ] as const) {
      load.mockResolvedValueOnce({ id: 'other', ...record });
      view.openChatAttachment({ type: 'event', entityId: 'other' });
      await vi.advanceTimersByTimeAsync(0);
      expect(navigate).toHaveBeenLastCalledWith({ type: 'eventEditor', eventId: 'other', target, readOnly: true });
    }
  });

  it('reports the sender and referenced asset from the selected contact message only', () => {
    const { view } = thread();
    const report = view.profileStore.openReportUserPopup = vi.fn();
    const row = { ...message('flag', 2, false), text: '', attachments: [bike] };
    view.onDispatchedChatMenuSelect({ context: { menu: 'message-action', action: 'report', message: row } });
    expect(report).toHaveBeenCalledWith(expect.objectContaining({
      targetUserId: 'bob', targetName: 'Bob', sourceType: 'chat', sourceId: 'flag', chatId: 'room',
      assetId: 'bike', assetType: 'Transport', sourceText: 'Asset · Bike · Transport - Mountain bike - Leeds'
    }));
    view.reportMessage({ ...row, mine: true });
    view.reportMessage({ ...row, senderAvatar: { id: 'alice' } });
    view.userProfileStore.activeUserProfile = () => ({ hostTier: 'Admin' });
    view.reportMessage(row);
    expect(report).toHaveBeenCalledOnce();
  });

  it('resolves plain share tokens, keeps ordinary text untouched and reports expired tokens', async () => {
    const { view, openInfo, api } = thread();
    const resolve = view.shareTokensService.resolveToken = vi.fn();
    const token = 'myscoutee:token:one-2';
    expect(await view.resolveShareAttachmentFromText('Text ' + token)).toBeNull();
    expect(resolve).not.toHaveBeenCalled();
    resolve.mockResolvedValueOnce(null);
    expect(await view.resolveShareAttachmentFromText(token)).toBeNull();
    expect(openInfo).toHaveBeenCalledWith(expect.stringContaining('expired'), expect.anything());
    resolve.mockResolvedValueOnce({ kind: 'adminHelp' });
    expect(await view.resolveShareAttachmentFromText(token)).toMatchObject({
      type: 'link', entityId: token, url: expect.stringContaining('/admin/help/myscoutee%3Atoken%3Aone-2')
    });
    resolve.mockResolvedValueOnce({ ...bike, kind: 'asset', imageUrl: bike.previewUrl });
    view.draftMessage = token;
    await view.sendMessage();
    await vi.advanceTimersByTimeAsync(0);
    expect(resolve).toHaveBeenLastCalledWith(token, 'alice');
    expect(api.sendChatMessageWithAttachments.mock.calls[0][1]).toBe('');
    expect(api.sendChatMessageWithAttachments.mock.calls[0][2]).toMatchObject([
      { type: 'asset', entityId: 'bike', assetType: 'Transport', ownerUserId: 'sam', previewUrl: 'bike.jpeg' }
    ]);
  });

  it('uses image previews while uploading and sends the full and medium variants with the original caption', async () => {
    const { view, api } = thread();
    vi.spyOn(view, 'blobToDataUrl').mockResolvedValue('data:image/png;base64,QQ==');
    const upload = view.mediaService.uploadImage = vi.fn().mockResolvedValue({
      uploaded: true, imageUrl: 'original', imageSet: { largeUrl: 'large', mediumUrl: 'medium' }
    });
    const photo = new File(['A'], 'photo.png', { type: 'image/png' });
    const input = { files: [new File(['A'], 'note.txt', { type: 'text/plain' })], value: 'note.txt' };
    view.onImageAttachmentSelected({ target: input });
    expect(input.value).toBe('');
    expect(upload).not.toHaveBeenCalled();
    view.draftMessage = ' Caption ';
    view.replyTarget = { id: 'previous', sender: 'Bob', text: 'Show me' };
    const sending = view.sendLocalImageAttachment(photo);
    await Promise.resolve();
    expect(view.messages()).toMatchObject([{ text: 'Caption', attachments: [{ previewUrl: 'data:image/png;base64,QQ==' }] }]);
    await sending;
    expect(upload).toHaveBeenCalledWith('alice', expect.stringMatching(/^room-/), photo);
    expect(api.sendChatMessageWithAttachments.mock.calls[0]).toMatchObject([
      expect.objectContaining({ id: 'room' }), 'Caption',
      [{ title: 'photo.png', url: 'large', previewUrl: 'medium', sizeBytes: 1 }],
      expect.stringMatching(/^pending:image:alice:/), { id: 'previous' }
    ]);
    expect(view.replyTarget).toBeNull();
    expect(view.draftMessage).toBe('');
  });


  it.each(['upload', 'delivery', 'timeout'])('retries the image after %s failed without sending a data URL', async stage => {
    const { view, api } = thread();
    vi.spyOn(view, 'blobToDataUrl').mockResolvedValue('data:image/png;base64,QQ==');
    const upload = view.mediaService.uploadImage = vi.fn().mockResolvedValue({ uploaded: true, imageUrl: 'stored.png' });
    if (stage === 'upload') upload.mockResolvedValueOnce({ uploaded: false });
    if (stage === 'delivery') api.sendChatMessageWithAttachments.mockRejectedValueOnce(new Error('offline'));
    view.draftMessage = 'Caption';
    await view.sendLocalImageAttachment(new File(['A'], 'photo.png', { type: 'image/png' }));
    if (stage === 'timeout') await vi.advanceTimersByTimeAsync(3000);
    const failed = view.messages()[0];
    expect(failed.deliveryState).toBe('timed-out');
    api.sendChatMessageWithAttachments.mockResolvedValueOnce(message('saved'));
    view.resendMessage(failed);
    await vi.advanceTimersByTimeAsync(0);
    expect(upload).toHaveBeenCalledTimes(stage === 'upload' ? 2 : 1);
    expect(upload.mock.lastCall?.[2]).toMatchObject({ name: 'photo.png', size: 1, type: 'image/png' });
    expect(api.sendChatMessageWithAttachments).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: 'room' }), 'Caption',
      [expect.objectContaining({ url: 'stored.png', previewUrl: 'stored.png' })], failed.clientId, null
    );
    expect(view.messages()).toMatchObject([{ id: 'saved' }]);
  });


  it.each(['resolve', 'reject'])('ignores a late upload %s after retrying the image', async result => {
    const { view, api } = thread();
    vi.spyOn(view, 'blobToDataUrl').mockResolvedValue('data:image/png;base64,QQ==');
    let complete!: () => void;
    view.mediaService.uploadImage = vi.fn()
      .mockReturnValueOnce(new Promise((resolve, reject) => {
        complete = () => result === 'resolve'
          ? resolve({ uploaded: true, imageUrl: 'obsolete.png' }) : reject(new Error('offline'));
      }))
      .mockResolvedValueOnce({ uploaded: true, imageUrl: 'current.png' });
    const sending = view.sendLocalImageAttachment(new File(['A'], 'photo.png'));
    await vi.advanceTimersByTimeAsync(3000);
    view.resendMessage(view.messages()[0]);
    await vi.advanceTimersByTimeAsync(0);
    complete();
    await sending;
    expect(api.sendChatMessageWithAttachments).toHaveBeenCalledOnce();
    expect(view.messages()).toMatchObject([{ deliveryState: 'pending', attachments: [{ url: 'current.png' }] }]);
  });

  it('ignores an upload failure after switching rooms', async () => {
    const { view } = thread();
    vi.spyOn(view, 'blobToDataUrl').mockResolvedValue('data:image/png;base64,QQ==');
    view.mediaService.uploadImage = vi.fn().mockImplementationOnce(async () => {
      view.loadedSessionKey = 'other';
      throw new Error('offline');
    });
    const mark = vi.spyOn(view, 'markPendingMessageTimedOut');
    await view.sendLocalImageAttachment(new File([], 'photo.png'));
    expect(mark).not.toHaveBeenCalled();
  });
  it('does not send an uploaded image as a new profile', async () => {
    const { view, api } = thread();
    const profile = view.userProfileStore.activeUserId = signal('alice');
    view.chatHeader = { chatId: 'room', ownerUserId: 'alice' };
    vi.spyOn(view, 'blobToDataUrl').mockResolvedValue('data:image/png;base64,QQ==');
    view.mediaService.uploadImage = vi.fn().mockImplementationOnce(async () => {
      profile.set('sam');
      return { uploaded: true, imageUrl: 'photo.png' };
    });
    await view.sendLocalImageAttachment(new File(['A'], 'photo.png', { type: 'image/png' }));
    expect(api.sendChatMessageWithAttachments).not.toHaveBeenCalled();
  });

  it('keeps new attachments out of an unloaded conversation', async () => {
    const { view, api } = thread();
    view.chatInitialLoadPending = true;
    const input = { files: [new File(['A'], 'photo.png', { type: 'image/png' })], value: 'photo.png' };
    view.onImageAttachmentSelected({ target: input });
    view.sendLocalAttachmentMessage({ type: 'event', id: 'trip' });
    await vi.advanceTimersByTimeAsync(0);
    expect(input.value).toBe('');
    expect(view.messages()).toEqual([]);
    expect(api.sendChatMessageWithAttachments).not.toHaveBeenCalled();
  });
  it('marks a rejected image as timed out and does not send its temporary preview', async () => {
    const { view, api } = thread();
    vi.spyOn(view, 'blobToDataUrl').mockResolvedValue('data:image/png;base64,QQ==');
    view.mediaService.uploadImage = vi.fn().mockResolvedValue({ uploaded: false });
    await view.sendLocalImageAttachment(new File([], '', { type: 'image/png' }));
    expect(view.messages()).toMatchObject([{ deliveryState: 'timed-out', attachments: [{ title: 'Image' }] }]);
    expect(api.sendChatMessageWithAttachments).not.toHaveBeenCalled();
  });
});

describe('Chat header and membership', () => {
  const members = { id: 'members', summary: 'Participants', badge: { value: 120 },
    visual: { kind: 'thumbStack', maxVisible: 1, thumbs: [{ id: 'bob', initials: 'BO' }, { id: 'sam', initials: 'S' }] } };

  it('limits the member stack and updates the pinned menu with the current messages', () => {
    const { view } = thread();
    view.chatHeaderContext.set({ controls: [members] });
    const [group, pins] = view.chatHeaderActionMenuItems(view.chatHeaderMembersControl());
    expect(group).toMatchObject({ layout: 'image-stack', counter: '+99+', ariaLabel: 'Participants',
      imageStack: [{ id: 'bob', imageAlt: 'BO', imageFallback: 'BO' }] });
    expect(pins.active).toBe(false);
    view.messages.set([{ ...message('one'), pinnedAtIso: at(1) }]);
    expect(view.chatHeaderActionMenuItems(null)).toMatchObject([{ active: true, palette: 'blue' }]);
    view.onInlineChatMenuSelect(pins);
    expect(view.pinnedDialogOpen).toBe(true);
    const icon = { id: 'members', visual: { kind: 'icon', icon: 'people' }, badge: { value: 2.9 } };
    expect(view.chatHeaderActionMenuItems(icon)[0]).toMatchObject({
      layout: 'action', icon: 'people', counter: '+2', label: 'members', imageStack: []
    });
    expect(view.chatHeaderActionMenuItems({ id: 'members', label: 'Room' })[0]).toMatchObject({
      icon: 'groups', counter: null, ariaLabel: 'Room'
    });
  });

  it('refreshes contacts, counters and header revision without losing the parent popup level', async () => {
    const { view, chat, api, emit } = thread();
    const counts = view.activityStore.signalUserChatCounterSnapshot = vi.fn();
    const sync = view.memberMenuStore.syncChatMembers = vi.fn();
    vi.spyOn(view, 'syncSelectedChatHeader').mockImplementation(() => undefined);
    view.chatHeader = { chatId: 'room', channelType: 'contact', parentZIndex: 300, memberIds: ['alice'] };
    view.chatsService.syncChatHeader = vi.fn().mockResolvedValue({
      changed: true, revision: 3, unread: 2, lastMessage: 'Updated', lastSenderId: 'bob',
      chats: 4, chatCounters: { contacts: 2 }, dateIso: at(40)
    });
    view.chatsService.queryChatById = vi.fn().mockResolvedValue({ ...chat, memberIds: ['alice', 'bob', 'bob'],
      members: [{ id: 'bob', name: 'Bob King' }, { id: 'sam', name: 'Sam', gender: 'woman', initials: 'S' }] });
    await view.pollChatHeader({ chatId: 'room', sessionKey: key, revision: 2 });
    expect(counts).toHaveBeenCalledWith('alice', 4, { contacts: 2 });
    expect(emit).toHaveBeenCalledWith(expect.objectContaining({ headerRevision: 3, unread: 2, lastMessage: 'Updated' }));
    expect(view.hostedHeaderRef()).toMatchObject({ parentZIndex: 300, revision: 3 });
    expect(sync.mock.calls[0][2]).toMatchObject([
      { userId: 'alice' }, { userId: 'bob', initials: 'BK' }, { userId: 'sam', initials: 'S', gender: 'woman' }
    ]);
    expect(api.markChatRead).not.toHaveBeenCalled();
  });

  it('skips missing or expired poll requests and keeps unchanged headers out of the membership refresh', async () => {
    const { view, emit } = thread();
    const state = { chatId: 'room', sessionKey: key, revision: 2 };
    const counts = view.activityStore.signalUserChatCounterSnapshot = vi.fn();
    const load = view.chatsService.syncChatHeader = vi.fn().mockResolvedValue({ changed: false });
    await view.pollChatHeader({ ...state, chatId: '' });
    await view.pollChatHeader({ ...state, sessionKey: '' });
    expect(load).not.toHaveBeenCalled();
    await view.pollChatHeader({ ...state, sessionKey: 'old' });
    await view.pollChatHeader(state, AbortSignal.abort());
    expect(counts).not.toHaveBeenCalled();
    await view.pollChatHeader(state);
    expect(counts).toHaveBeenCalledOnce();
    load.mockResolvedValueOnce({ changed: true });
    const controller = new AbortController();
    view.chatsService.queryChatById = async () => { controller.abort(); return null; };
    await view.pollChatHeader(state, controller.signal);
    expect(emit).not.toHaveBeenCalled();
  });


  it('only reports a failed contact picker to the profile that opened it', async () => {
    const { view, openInfo } = thread();
    view.contactInviteStore.openActivityInvitePopup = vi.fn();
    view.contactInviteStore.ensureAssetMemberPickerPopupLoaded = vi.fn().mockRejectedValue(new Error('offline'));
    view.chatHeader = { chatId: 'room', channelType: 'contact', ownerUserId: 'alice' };
    await view.openContactChatInvite();
    expect(openInfo).toHaveBeenCalledExactlyOnceWith('chat.contacts.error');
    const next = view.openContactChatInvite();
    view.userProfileStore.activeUserId = () => 'sam';
    await next;
    expect(openInfo).toHaveBeenCalledOnce();
    expect(view.contactInviteLoading).toBe(false);
  });
  it('applies contact invitations once and refuses results from a different session', async () => {
    const { view, chat } = thread();
    const picker = view.contactInviteStore.openActivityInvitePopup = vi.fn();
    view.contactInviteStore.ensureAssetMemberPickerPopupLoaded = vi.fn().mockResolvedValue(undefined);
    const add = view.chatsService.addContactChatMembers = vi.fn().mockResolvedValue({ ...chat, memberIds: ['alice', 'bob', 'sam'] });
    const sync = view.memberMenuStore.syncChatMembers = vi.fn();
    vi.spyOn(view, 'syncSelectedChatHeader').mockImplementation(() => undefined);
    await Promise.all([view.openContactChatInvite(), view.openContactChatInvite()]);
    expect(picker).toHaveBeenCalledOnce();
    const { onApply } = picker.mock.calls[0][0];
    await onApply([{ userId: 'sam' }]);
    expect(add).toHaveBeenCalledWith('room', ['sam']);
    expect(sync).toHaveBeenCalledOnce();
    expect(view.session().item.memberIds).toEqual(['alice', 'bob', 'sam']);
    const pending = onApply([{ userId: 'late' }]);
    view.chatSession = { openedAtIso: 'later', request: { chatId: 'room' } };
    await pending;
    await expect(onApply([])).rejects.toThrow('Chat unavailable');
    expect(sync).toHaveBeenCalledOnce();
    expect(add).toHaveBeenCalledTimes(2);
  });

  it('uses the cached moderation history, then loads missing users and handles dashboard failure', async () => {
    const { view, openInfo } = thread();
    const target = { userId: 'bob', reportCount: 3 };
    const reports = view.adminMenuStore.openReports = vi.fn();
    const lookup = view.adminWorkspaceStore.reportedUser = vi.fn().mockReturnValue(target);
    const load = view.adminWorkspaceData.loadDashboard = vi.fn().mockResolvedValue({ reportedUsers: [target] });
    view.adminWorkspaceStore.applyDashboard = () => lookup.mockReturnValue(target);
    view.userProfileStore.activeAdminUser = () => ({ id: 'admin' });
    expect(view.chatHeaderHistoryControl().items[0]).toMatchObject({ counter: { value: 3 }, disabled: false });
    await view.openSupportUserHistory();
    expect(reports).toHaveBeenCalledWith(target);
    expect(load).not.toHaveBeenCalled();
    lookup.mockReturnValue(undefined);
    expect(view.chatHeaderHistoryControl().items[0]).toMatchObject({ counter: null, disabled: true });
    await view.openSupportUserHistory();
    expect(load).toHaveBeenCalledWith('admin');
    expect(reports).toHaveBeenCalledTimes(2);
    lookup.mockReturnValue(undefined);
    load.mockRejectedValueOnce(new Error('offline'));
    await view.openSupportUserHistory();
    expect(openInfo).toHaveBeenCalledWith(expect.stringContaining('could not be loaded'), expect.anything());
    view.userProfileStore.activeAdminUser = () => null;
    await view.openSupportUserHistory();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('closes the hosted popup, cancels sharing and releases live subscriptions and retry timers', async () => {
    const { view, api, chat } = thread();
    const close = view.closeHostedChat = vi.fn();
    const unsubscribe = vi.fn();
    api.watchChatEvents.mockResolvedValueOnce(unsubscribe);
    await view.startLiveChatUpdates(chat, key);
    view.schedulePendingMessageTimeout('pending');
    view.close();
    expect(close).toHaveBeenCalledOnce();
    expect(unsubscribe).toHaveBeenCalledOnce();
    expect(view.chatShare.cancelForChat).toHaveBeenCalledWith('room');
    expect(view.loadedSessionKey).toBeNull();
    expect(view.pendingMessageTimeouts.size).toBe(0);
    expect(view.chatThreadQuery).toEqual({});
  });
});

describe('Chat sharing', () => {
  function sharing() {
    const current = thread();
    const { view, chat } = current;
    const share = Object.assign(view.chatShare, {
      busy: vi.fn().mockReturnValue(false), open: vi.fn(), session: vi.fn().mockReturnValue({ id: 'selection' }),
      added: vi.fn(), removed: vi.fn(), finish: vi.fn()
    });
    const create = view.shareTokensService.createToken = vi.fn().mockResolvedValue('myscoutee:token:one');
    const resolve = view.shareTokensService.resolveToken = vi.fn().mockResolvedValue({ kind: 'event', entityId: 'trip', title: 'Trip' });
    const navigate = view.memberMenuStore.requestActivitiesNavigation = vi.fn();
    const request = { id: 'selection', chat, additions: [{ kind: 'event', entityId: 'trip' }], removals: new Map([['old', false]]) };
    return { ...current, request, create, resolve, share, navigate };
  }


  it.each(['switch', 'profile', 'failure', 'current'] as const)(
    'limits service chat results to their original picker on %s', async reason => {
      const { view, chat, api, share, openInfo, navigate } = sharing();
      const profile = view.userProfileStore.activeUserId = signal('alice');
      view.chatHeader = {
        chatId: 'room', ownerId: 'trip', ownerUserId: 'alice', title: 'Preview',
        memberIds: ['alice', ' bob '], serviceContext: 'event', parentZIndex: 300
      };
      api.ensureServiceChat.mockResolvedValueOnce(reason === 'failure' ? null : { ...chat, title: 'Resolved' });
      const opening = view.openChatSharePicker('event');
      if (reason === 'switch' || reason === 'failure') {
        view.chatHeader = { chatId: 'other', title: 'Other' };
        view.chatSession = { openedAtIso: 'opened', request: { chatId: 'other' } };
      }
      if (reason === 'profile') profile.set('sam');
      await opening;
      expect(api.ensureServiceChat).toHaveBeenCalledWith(expect.objectContaining({
        targetUserId: 'bob', eventId: 'trip', subEventId: null, assetId: null
      }));
      expect(openInfo).not.toHaveBeenCalled();
      if (reason === 'current') {
        expect(view.hostedHeaderRef()).toMatchObject({ title: 'Resolved', parentZIndex: 300 });
        expect(share.open).toHaveBeenCalledOnce();
      } else {
        expect(view.session().item.title).toBe(reason === 'profile' ? 'Preview' : 'Other');
        expect(share.open).not.toHaveBeenCalled();
        expect(navigate).not.toHaveBeenCalled();
      }
    }
  );

  it('reports an incomplete service context only to the current picker', async () => {
    const { view, openInfo, api } = sharing();
    view.chatHeader = { chatId: 'room', serviceContext: 'asset', memberIds: ['alice', 'bob'] };
    await view.openChatSharePicker('asset');
    expect(api.ensureServiceChat).not.toHaveBeenCalled();
    expect(openInfo).toHaveBeenCalledWith('chat.share.failed', { title: 'chat.share.title' });
  });

  it('does not deliver an asset message through a different profile after service setup', async () => {
    const { view, api, chat } = sharing();
    const profile = view.userProfileStore.activeUserId = signal('alice');
    view.chatHeader = {
      chatId: 'room', serviceContext: 'asset', ownerId: 'bike', eventId: 'trip',
      subEventId: 'stage', memberIds: ['alice', 'bob'], ownerUserId: 'alice'
    };
    api.ensureServiceChat.mockResolvedValueOnce(chat);
    view.sendLocalAttachmentMessage({ id: 'one', type: 'event', title: 'Trip' });
    profile.set('sam');
    await vi.advanceTimersByTimeAsync(0);
    expect(api.ensureServiceChat).toHaveBeenCalledWith(expect.objectContaining({ assetId: 'bike' }));
    expect(api.sendChatMessageWithAttachments).not.toHaveBeenCalled();
  });

  it('opens the stage resource picker when sharing from a stage chat', async () => {
    const { view, share, navigate } = sharing();
    const open = vi.spyOn(view, 'openSelectedChatSubEventResource').mockImplementation(() => undefined);
    view.selectedChatNavigationState.set({ subEvent: { id: 'walk' }, assetCardsByType: { Supplies: [{}] } });
    await view.openChatSharePicker('asset');
    expect(share.open).toHaveBeenCalledOnce();
    expect(open).toHaveBeenCalledWith('Supplies', undefined, true);
    expect(navigate).not.toHaveBeenCalled();
  });
  it('prepares event and asset pickers with the current popup level and ignores duplicate requests', async () => {
    const { view, share, chat, navigate } = sharing();
    view.onInlineChatMenuSelect({ context: { menu: 'composer', action: 'event' } });
    await vi.advanceTimersByTimeAsync(0);
    expect(share.open).toHaveBeenCalledWith(chat, 'event', 2360);
    expect(navigate).toHaveBeenCalledWith({ type: 'eventExplore', stacked: true });
    view.onInlineChatMenuSelect({ context: { menu: 'composer', action: 'asset' } });
    await vi.advanceTimersByTimeAsync(0);
    expect(navigate).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'assetExplore', assetType: 'Transport' }));
    share.busy.mockReturnValue(true);
    await view.openChatSharePicker('event');
    expect(navigate).toHaveBeenCalledTimes(2);
  });


  it.each(['remove', 'token', 'deliver'])('drops the late %s result after a profile switch', async step => {
    const { view, api, share, request, create, resolve } = sharing();
    const profile = view.userProfileStore.activeUserId = signal('alice');
    view.chatHeader = { chatId: 'room', ownerUserId: 'alice', channelType: 'contact' };
    view.messages.set([message('old')]);
    const switchProfile = () => profile.set('sam');
    api.updateChatMessage.mockImplementationOnce(async () => {
      if (step === 'remove') switchProfile();
      return { ...message('old'), deletedAtIso: at(1) };
    });
    if (step === 'token') create.mockImplementationOnce(async () => {
      switchProfile();
      return 'myscoutee:token:one';
    });
    api.sendChatMessageWithAttachments.mockImplementationOnce(async () => {
      switchProfile();
      return message('new');
    });
    await view.applyChatShares(request);
    if (step === 'remove') expect(share.removed).not.toHaveBeenCalled();
    if (step === 'token') expect(resolve).not.toHaveBeenCalled();
    expect(share.added).not.toHaveBeenCalled();
    expect(share.finish).toHaveBeenCalledWith(request, false);
    expect(view.messages()).toHaveLength(1);
  });
  it('records each successful removal and addition with a stable delivery ID', async () => {
    const { view, request, share, chat, api, create } = sharing();
    const stored = message('stored');
    view.messages.set([message('old')]);
    api.updateChatMessage.mockResolvedValueOnce({ ...message('old'), deletedAtIso: at(1) });
    api.sendChatMessageWithAttachments.mockResolvedValueOnce(stored);
    await view.applyChatShares(request);
    expect(share.removed).toHaveBeenCalledWith(request, 'old');
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ kind: 'event', entityId: 'trip' }));
    expect(api.sendChatMessageWithAttachments).toHaveBeenCalledWith(chat, '',
      [expect.objectContaining({ entityId: 'trip', type: 'event' })], 'share:selection:event:trip', undefined);
    expect(share.added).toHaveBeenCalledWith(request, request.additions[0], stored);
    expect(share.finish).toHaveBeenCalledExactlyOnceWith(request, true);
    expect(view.messages().find((row: { id: string }) => row.id === 'old').text).toBe('');
  });

  it.each(['removal', 'resolve', 'send', 'switch'])('does not confirm a share after a failed %s', async failure => {
    const { view, request, share, api, resolve } = sharing();
    api.updateChatMessage.mockResolvedValueOnce(failure === 'removal' ? null : message('old'));
    if (failure === 'resolve') resolve.mockResolvedValueOnce(null);
    if (failure === 'switch') resolve.mockImplementationOnce(async () => {
      share.session.mockReturnValue(null);
      return { kind: 'event', entityId: 'trip' };
    });
    await view.applyChatShares(request);
    expect(api.sendChatMessageWithAttachments).toHaveBeenCalledTimes(failure === 'send' ? 1 : 0);
    expect(share.added).not.toHaveBeenCalled();
    expect(share.finish).toHaveBeenCalledExactlyOnceWith(request, false);
  });

  it('shares the current workspace with app support only for regular users and handles a missing token', async () => {
    const { view, api, create, openInfo } = sharing();
    await view.shareCurrentWorkspaceWithSupport();
    expect(create).not.toHaveBeenCalled();
    view.chatHeader = { chatId: 'room', channelType: 'appSupport' };
    view.userProfileStore.activeUserIsAdmin = () => true;
    await view.shareCurrentWorkspaceWithSupport();
    expect(create).not.toHaveBeenCalled();
    view.userProfileStore.activeUserIsAdmin = () => false;
    create.mockResolvedValueOnce(null);
    await view.shareCurrentWorkspaceWithSupport();
    expect(openInfo).toHaveBeenCalledWith('event.chat.support.token.unavailable', { title: 'app.support' });
    await view.shareCurrentWorkspaceWithSupport();
    await vi.advanceTimersByTimeAsync(0);
    expect(create).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'adminHelp', ownerUserId: 'alice' }));
    expect(api.sendChatMessageWithAttachments.mock.calls[0][2]).toMatchObject([
      { type: 'link', url: expect.stringContaining('/admin/help/'), ownerUserId: 'alice' }
    ]);
  });
});

describe('Chat composer while preparing a message', () => {
  it.each(['image', 'token', 'support', 'text'])('keeps a late %s out of the next conversation', async kind => {
    const { view, api } = thread();
    const upload = view.mediaService.uploadImage = vi.fn().mockResolvedValue({ uploaded: true, imageUrl: 'photo' });
    vi.spyOn(view, 'blobToDataUrl').mockResolvedValue('data:image/png;base64,QQ==');
    view.shareTokensService.resolveToken = vi.fn().mockResolvedValue({ kind: 'event', entityId: 'trip' });
    view.shareTokensService.createToken = vi.fn().mockResolvedValue('support-token');
    view.userProfileStore.activeUserIsAdmin = () => false;
    if (kind === 'support') view.chatHeader = { chatId: 'room', channelType: 'appSupport' };
    view.draftMessage = kind === 'token' ? 'myscoutee:token:one' : 'Original draft';
    const sending = kind === 'image' ? view.sendLocalImageAttachment(new File([], 'photo.png'))
      : kind === 'support' ? view.shareCurrentWorkspaceWithSupport() : view.sendMessage();
    view.chatSession = { request: { chatId: 'next' }, openedAtIso: 'opened' };
    view.chatHeader = { chatId: 'next', channelType: 'contact' };
    view.loadedSessionKey = 'next:opened';
    view.draftMessage = 'Private draft';
    view.replyTarget = { id: 'private' };
    await sending;
    await vi.advanceTimersByTimeAsync(0);
    expect(upload).not.toHaveBeenCalled();
    expect(api.sendChatMessageWithAttachments).not.toHaveBeenCalled();
    expect(view.messages()).toEqual([]);
    expect(view.draftMessage).toBe('Private draft');
    expect(view.replyTarget).toEqual({ id: 'private' });
  });

  it.each(['reopened', 'owner', 'closed', 'destroyed'])('drops the pending token when the chat is %s', async reason => {
    const { view, api } = thread();
    view.shareTokensService.resolveToken = vi.fn().mockResolvedValue({ kind: 'event', entityId: 'trip' });
    view.draftMessage = 'myscoutee:token:one';
    const sending = view.sendMessage();
    if (reason === 'reopened') view.chatSession = { request: { chatId: 'room' }, openedAtIso: 'new' };
    if (reason === 'owner') view.userProfileStore.activeUserId = () => 'sam';
    if (reason === 'closed') view.chatSession = null;
    if (reason === 'destroyed') view.ngOnDestroy();
    await sending;
    await vi.advanceTimersByTimeAsync(0);
    expect(api.sendChatMessageWithAttachments).not.toHaveBeenCalled();
    expect(view.messages()).toEqual([]);
  });
});

describe('Chat popup navigation and resource counters', () => {
  const subEvent = { id: 'walk', name: 'Walk', membersAccepted: 4, membersPending: 2, capacityMin: 3, capacityMax: 10 };
  const group = { id: 'group-27', name: 'North', source: 'manual', accepted: 2, pending: 1, capacityMin: 1, capacityMax: 4 };
  const navigationContext = { eventId: 'trip', eventTitle: 'Trip', subEvent, group };
  const groupChat = { channelType: 'groupSubEvent', ownerId: 'trip:walk:group-27', navigationContext };
  const bucket = { accepted: 2, pending: 3, capacityMin: 1, capacityMax: 4 };

  function navigation() {
    const { view } = thread();
    const peek = view.eventsService.peekKnownRecordById = vi.fn().mockReturnValue(null);
    const resources = view.activityResourcesService.peekSubEventResourceState = vi.fn().mockReturnValue(null);
    const show = vi.fn();
    Object.assign(view.calls, { available: () => true, supported: () => true, show });
    view.userProfileStore.datingLite = () => false;
    view.userProfileStore.activeUserIsAdmin = () => false;
    const open = (header: object) => {
      view.chatHeader = { chatId: 'room', title: 'Walk', ...header };
      view.syncSelectedChatHeader(view.session().item);
      return view.chatPopupModel();
    };
    return { view, peek, resources, open, show };
  }





  it('resolves incomplete group titles and legacy owner keys without showing the raw key', () => {
    const { view } = navigation();
    const group = { channelType: 'groupSubEvent', ownerId: '::' };
    expect(view.chatOwnerParts(group)).toMatchObject({ eventId: '', subEventId: '' });
    expect(view.chatOwnerParts({ ...group, channelType: 'optionalSubEvent' }).eventId).toBe('');
    expect(view.selectedChatGroupDisplayLabel(group, null)).toBe('Group');
    expect(view.groupLabelFromChatTitle('Walk · Walk', 'Walk')).toBe('Walk');
    expect(view.groupLabelFromChatTitle('North', null)).toBe('North');
    expect(view.selectedChatParentDisplayLabel(group, group)).toBe('');
    const navigationContext = { eventTitle: 'Trip', subEvent: { name: 'Walk' } };
    expect(view.selectedChatParentDisplayLabel({ ...group, navigationContext }, group)).toBe('Trip · Walk');
    expect(view.buildSelectedChatNavigationState(group).eventTitle).toBeNull();
    expect(view.buildSelectedChatContextControl(group, null)).toMatchObject({ label: 'Group', menu: null });
    view.selectedChatNavigationState.set({ assetCardsByType: {} });
    expect(view.firstAvailableAssetType()).toBeNull();
    expect(view.popupControlResourceType({ lookup: { type: 'chatResource' } })).toBeNull();
    const state = view.buildSelectedChatNavigationState(groupChat);
    expect(view.buildSelectedChatControlMenu(state, { label: '' }).title).toBe('Walk');
  });
  it('uses the owner keys for an older stage and ignores missing or invalid targets', () => {
    const { view, open } = navigation();
    const resource = view.resourcePopupStore.requestSubEventResourcePopup = vi.fn();
    const navigate = view.memberMenuStore.requestActivitiesNavigation = vi.fn();
    open(groupChat);
    const state = view.selectedChatNavigationState();
    view.selectedChatNavigationState.set({
      ...state, eventId: null, eventTitle: null,
      subEvent: { ...subEvent, name: 'walk', eventId: '  ' }, group: { id: 'group-27', label: 'North' }
    });
    view.openSelectedChatSubEventResource('Transport');
    expect(resource).toHaveBeenCalledWith(expect.objectContaining({
      ownerId: 'trip', eventId: 'trip', subEventId: 'walk', popupHeader: { title: 'Walk', subtitle: null },
      group: expect.objectContaining({ source: null })
    }));
    view.openSelectedChatSubEventResource('Members');
    expect(navigate).toHaveBeenCalledWith(expect.objectContaining({
      acceptedMembers: 4, pendingMembers: 2, capacityTotal: 10, parentOwnerId: undefined
    }));
    view.selectedChatNavigationState.set({ ...state, subEvent: {} });
    view.openSelectedChatSubEventResource('Transport');
    expect(resource).toHaveBeenCalledOnce();
    view.selectedChatNavigationState.set({ ...state, eventId: null, eventTitle: ' ', subEvent });
    view.openSelectedChatSubEventResource('Transport');
    expect(resource).toHaveBeenLastCalledWith(expect.objectContaining({ eventId: 'trip', parentTitle: 'Walk' }));
    view.chatHeader = { chatId: 'room', channelType: 'groupSubEvent' };
    view.openSelectedChatSubEventResource('Members');
    expect(navigate).toHaveBeenCalledOnce();
    expect(view.isSelectedChatResourceTarget(null, null)).toBe(false);
    view.selectedChatNavigationState.set(state);
    expect(view.isSelectedChatResourceTarget('trip', null)).toBe(false);
    expect(view.isSelectedChatResourceTarget(null, 'walk')).toBe(false);
  });

  it('retains the participant fallback for a legacy event without a navigation record', () => {
    const { view, open } = navigation();
    const navigate = view.memberMenuStore.requestActivitiesNavigation = vi.fn();
    const show = view.eventSubeventsStore.openEventSubeventsListPopup = vi.fn();
    open({ ownerId: 'trip', channelType: 'mainEvent' });
    view.selectedChatNavigationState.set(null);
    view.openSelectedChatEvent();
    expect(show).toHaveBeenCalledWith(expect.objectContaining({
      eventId: 'trip', title: 'Walk', target: 'events', editorAction: 'view'
    }));
    view.selectedChatNavigationState.set({ channelType: 'optionalSubEvent', eventId: 'trip', subEvent: { id: 'walk' } });
    view.openSelectedChatSubEventResource('Members');
    expect(navigate).toHaveBeenCalledWith(expect.objectContaining({ subtitle: 'Walk', ownerType: 'subEvent' }));
    view.selectedChatNavigationState.set({ channelType: 'optionalSubEvent', eventTitle: ' ', subEvent: { id: 'walk' } });
    view.openSelectedChatSubEventResource('Members');
    expect(navigate).toHaveBeenLastCalledWith(expect.objectContaining({ subtitle: 'members' }));
    view.openSelectedChatSubEventResource('Transport', undefined, true);
    expect(navigate).toHaveBeenLastCalledWith(expect.objectContaining({
      ownerId: 'trip', popupHeader: { title: 'Event', subtitle: null }
    }));
    view.chatSession = null;
    view.openSelectedChatEvent();
    view.selectedChatNavigationState.set({ eventId: 'trip' });
    view.openSelectedChatEvent();
    expect(show).toHaveBeenCalledOnce();
  });
  it('derives editor permissions without copying the event membership lists', () => {
    const { view, open, peek } = navigation();
    const show = view.eventSubeventsStore.openEventSubeventsListPopup = vi.fn();
    const navigate = view.memberMenuStore.requestActivitiesNavigation = vi.fn();
    open(groupChat);
    const members = vi.fn(() => Array.from({ length: 300 }, (_, id) => String(id)));
    const record = {
      id: 'trip', title: 'Walk', status: 'A', adminIds: ['alice'],
      get acceptedMemberUserIds() { return members(); },
      get pendingMemberUserIds() { return members(); },
      get invitedMemberUserIds() { return members(); },
      get pendingRequestMemberUserIds() { return members(); }
    };
    peek.mockReturnValue(record);
    view.openSelectedChatGroup();
    view.openSelectedChatSubEventResource('Members');
    expect(show).toHaveBeenCalledWith(expect.objectContaining({ eventId: 'trip', editorAction: 'manage' }));
    expect(navigate).toHaveBeenCalledWith(expect.objectContaining({ viewOnly: false, canManage: true }));
    expect(members).not.toHaveBeenCalled();
    record.status = 'T';
    view.openSelectedChatSubEventResource('Members');
    expect(navigate).toHaveBeenLastCalledWith(expect.objectContaining({ viewOnly: true, canManage: false }));
  });
  it('reads the stage once for all asset counters, preserving assignments, aliases and live badge updates', () => {
    const { view, resources, open } = navigation();
    const card = {
      id: 'car',
      type: 'Transport',
      sourceAssetId: 'source',
      capacityTotal: 6,
      requests: [
        { id: 'one', status: 'accepted', booking: { eventId: 'trip', subEventId: 'walk' } },
        { id: 'two', status: 'pending', booking: { eventId: 'trip', subEventId: 'walk' } },
        { id: 'wrong', status: 'pending', booking: { eventId: 'trip', subEventId: 'other' } }
      ]
    };
    resources.mockReturnValue({
      ownerId: 'trip',
      subEventId: 'walk',
      assetOwnerUserId: 'alice',
      assetAssignmentIds: { Transport: ['car'] },
      assetSettingsByType: { Transport: { car: { capacityMax: 5 } } },
      supplyContributionEntriesByAssetId: {},
      fallbackAssetCardsByType: { Transport: [card] }
    });
    const model = open(groupChat);
    const controls = model.headerControls[0].model.groups[2].items;
    expect(controls[0]).toMatchObject({ description: '1 / 0 - 5', counter: 1 });
    expect(resources).toHaveBeenCalledTimes(1);
    const navigate = (view.memberMenuStore.requestActivitiesNavigation = vi.fn());
    for (const entityId of ['source', 'car']) {
      view.openSharedAssetAttachment({ type: 'asset', entityId });
      expect(navigate).toHaveBeenLastCalledWith(
        expect.objectContaining({ type: 'chatResource', resourceType: 'Transport', assetViewId: entityId })
      );
    }
    view.applySelectedChatMetricBucketPatch({
      identity: 'chats:groupSubEvent:trip:walk:group-27',
      bucketType: 'transport',
      bucket
    });
    expect(view.selectedChatContextMenuGroupsModel()[2].items[0]).toMatchObject({
      description: '2 / 1 - 5',
      counter: 3
    });
    expect(resources).toHaveBeenCalledTimes(1);
    view.openSharedAssetAttachment({ entityId: 'missing' });
    expect(navigate).toHaveBeenLastCalledWith(
      expect.objectContaining({ type: 'assetExplore', assetId: 'missing' })
    );
    expect(view.firstAvailableAssetType()).toBe('Transport');
    expect(card.requests).toHaveLength(3);
  });

  it('uses the group title, distinct parent names and current membership counts in the popup', () => {
    const { view, open, show, peek, resources } = navigation();
    const model = open(groupChat);
    expect(model.title).toBe('North');
    expect(model.subtitle).toBe('Trip · Walk');
    expect(model.toolbarControls[0]).toMatchObject({ icon: 'call', disabled: false });
    model.onAction({ action: { id: 'unknown' } });
    model.onAction({ action: { id: 'chat-call' } });
    expect(show).toHaveBeenCalledOnce();
    expect(peek).toHaveBeenCalledWith('alice', 'trip');
    expect(resources).toHaveBeenCalledWith('trip', 'walk');
    expect(view.selectedChatNavigationState().group).toMatchObject({ label: 'North', accepted: 2, pending: 1 });
    expect(model.headerControls[0]).toMatchObject({ title: 'North', trigger: { icon: 'groups', palette: 'green', counter: 2 } });
    const [primary, members, assets] = model.headerControls[0].model.groups;
    expect(primary.items[0].context.control.lookup).toEqual({ type: 'chatPrimary', id: 'trip' });
    expect(members.items[0]).toMatchObject({ description: '4 / 3 - 10', palette: 'violet', icon: 'groups', counter: 2 });
    expect(assets.items).toEqual(expect.arrayContaining([
      expect.objectContaining({ palette: 'blue', icon: 'directions_car' }),
      expect.objectContaining({ palette: 'green', icon: 'apartment' }),
      expect.objectContaining({ palette: 'brown', icon: 'inventory_2' })
    ]));
    expect(open({ ...groupChat, navigationContext: { ...navigationContext, eventTitle: 'WALK' } }).subtitle).toBe('WALK');
  });

  it('updates just the matching resource bucket and recomputes pending counts without editing prior state', () => {
    const { view, open } = navigation();
    open(groupChat);
    const identity = 'chats:groupSubEvent:trip:walk:group-27';
    const patch = { identity, bucketType: 'members', bucket };
    const previous = view.selectedChatNavigationState();
    view.applySelectedChatMetricBucketPatch({ ...patch, identity: 'other' });
    expect(view.selectedChatNavigationState()).toBe(previous);
    view.applySelectedChatMetricBucketPatch(patch);
    expect(view.selectedChatNavigationState().group).toMatchObject(bucket);
    expect(previous.group.pending).toBe(1);
    expect(view.session().item.metrics.pendingTotal).toBe(3);
    for (const bucketType of ['transport', 'accommodation', 'supplies']) {
      view.applySelectedChatMetricBucketPatch({ ...patch, bucketType });
    }
    const state = view.selectedChatNavigationState();
    expect(state.subEvent).toMatchObject({
      membersPending: 3, carsPending: 3, accommodationPending: 3, suppliesPending: 3,
      membersAccepted: 2, carsAccepted: 2, accommodationAccepted: 2, suppliesAccepted: 2
    });
    expect(view.session().item.metrics.pendingTotal).toBe(12);
    expect(view.selectedChatHeaderActionBadgeCount()).toBe(12);
    const [, members, assets] = view.selectedChatContextMenuGroupsModel();
    for (const item of [...members.items, ...assets.items]) {
      expect(item).toMatchObject({ description: '2 / 1 - 5', counter: 3, layout: 'pill', surface: 'tinted' });
    }
    view.applySelectedChatMetricBucketPatch({ ...patch, bucket: { ...bucket, pending: 0 } });
    expect(state.metrics.members.pending).toBe(3);
    expect(view.session().item.metrics.pendingTotal).toBe(9);
    expect(view.selectedChatContextMenuGroupsModel()[1].items[0].counter).toBeNull();
    view.syncSelectedChatHeader(null);
    view.applySelectedChatMetricBucketPatch(patch);
    expect(view.selectedChatNavigationState()).toBeNull();
    expect(view.chatHeaderContext()).toBeNull();
  });

  it('prefers a matching event record over navigation hints and aggregates sub-event requests', () => {
    const { view, open, peek } = navigation();
    const event = { id: 'trip', title: 'Weekend', pendingMembers: 3, subEvents: [subEvent, { ...subEvent, id: 'run' }] };
    for (const role of [{ type: 'hosting' }, { creatorUserId: 'alice' }, { adminIds: ['alice'] }, {}]) {
      peek.mockReturnValue({ ...event, ...role });
      const model = open({ ownerId: 'trip' });
      expect(view.selectedChatNavigationState()).toMatchObject({
        eventTitle: 'Weekend', eventTarget: Object.keys(role).length ? 'hosting' : 'events', channelType: 'mainEvent'
      });
      expect(model.headerControls[0].trigger).toMatchObject({ icon: 'event', palette: 'blue', counter: 7 });
    }
    const optional = open({ ownerId: 'trip:run', navigationContext });
    expect(optional.headerControls[0].trigger).toMatchObject({ icon: 'event_available', palette: 'violet', counter: 2 });
    expect(view.selectedChatNavigationState().subEvent.id).toBe('run');
    expect(open({ ownerId: 'trip', metrics: { pendingTotal: 8 } }).headerControls[0].trigger.counter).toBe(8);
  });

  it('derives group names from titles or numeric group IDs when the context lacks a friendly name', () => {
    const { open } = navigation();
    for (const [title, name, expected] of [
      ['Walk · West', 'group-27', 'West'], ['East - Walk', 'data:123', 'East'],
      ['Walk', 'id-alpha-123', 'Group AA'], ['North-West', '', 'North-West']
    ]) {
      const model = open({ ...groupChat, title, navigationContext: { ...navigationContext, group: { ...group, name } } });
      expect(model.title).toBe(expected);
    }
    expect(open({ ownerId: 'trip:walk:group-0', navigationContext }).title).toBe('Group A');
    expect(open({ ownerId: 'trip:walk:unassigned', navigationContext }).title).toBe('unassigned');
    expect(open({ ownerId: 'trip:walk:area:group-26', navigationContext }).title).toBe('Group Z');
  });

  it('respects explicit nested IDs and falls back to an event when no sub-event matches', () => {
    const { view, open } = navigation();
    open({ ...groupChat, ownerId: 'other', eventId: 'trip', subEventId: 'walk', groupId: 'group-27' });
    expect(view.selectedChatNavigationState()).toMatchObject({ eventId: 'trip', subEvent, group: { label: 'North' } });
    const optional = open({ channelType: 'optionalSubEvent', ownerId: 'trip:walk:late', navigationContext });
    expect(view.selectedChatNavigationState().subEvent).toBeNull();
    expect(optional.headerControls[0].trigger.label).toBe('Sub-event');
    expect(view.selectedChatHasSubEventMenu()).toBe(false);
    expect(view.selectedChatContextMenuGroupsModel()).toEqual([]);
  });

  it('hides event controls outside event chats and disables unavailable or blocked calls', () => {
    const { view, open } = navigation();
    for (const channelType of ['contact', 'groupSupport', 'campaign', 'serviceEvent', 'supportCase']) {
      expect(open({ channelType }).headerControls).toEqual([]);
    }
    expect(view.selectedChatHeaderActionIcon()).toBe('support_agent');
    expect(view.selectedChatHeaderActionLabel()).toBe('service');
    const blocked = open({ supportCase: { status: 'blocked' } });
    expect(blocked.headerControls).toEqual([]);
    expect(blocked.toolbarControls[0].disabled).toBe(true);
    view.calls.available = () => false;
    view.userProfileStore.datingLite = () => true;
    const lite = open(groupChat);
    expect(lite.headerControls).toEqual([]);
    expect(lite.toolbarControls[0]).toMatchObject({ disabled: true, icon: 'phone_disabled', mirrorIcon: true });
    view.chatSession = null;
    expect(view.chatPopupModel()).toBeNull();
  });

  it('opens the group, members and asset panels with the same event identity as the menu', () => {
    const { view, open } = navigation();
    const show = view.eventSubeventsStore.openEventSubeventsListPopup = vi.fn();
    const navigate = view.memberMenuStore.requestActivitiesNavigation = vi.fn();
    const resource = view.resourcePopupStore.requestSubEventResourcePopup = vi.fn();
    const model = open(groupChat);
    const close = vi.spyOn(view, 'close').mockImplementation(() => undefined);
    model.onClose();
    expect(close).toHaveBeenCalledOnce();
    const [primary, members, assets] = model.headerControls[0].model.groups;
    for (const itemSelect of [primary.items[0], members.items[0], ...assets.items]) {
      model.onMenuSelect({ itemSelect });
    }
    expect(show).toHaveBeenCalledWith(expect.objectContaining({
      eventId: 'trip', title: 'Trip', host: 'chat', target: 'events'
    }));
    expect(navigate).toHaveBeenCalledWith(expect.objectContaining({
      type: 'members', ownerId: groupChat.ownerId, ownerType: 'group', parentOwnerId: 'trip',
      subEventId: 'walk', subtitle: 'North · Walk', acceptedMembers: 2, pendingMembers: 1, capacityTotal: 4,
      metricIdentity: 'chats:groupSubEvent:trip:walk:group-27'
    }));
    expect(resource).toHaveBeenCalledTimes(3);
    expect(resource).toHaveBeenCalledWith(expect.objectContaining({
      ownerId: 'trip', eventId: 'trip', subEventId: 'walk', type: 'Transport',
      popupHeader: { title: 'Trip - Walk', subtitle: null },
      group: expect.objectContaining({ id: 'group-27', groupLabel: 'North', pending: 1 })
    }));
    view.openSelectedChatSubEventResource('Transport', undefined, true);
    expect(navigate).toHaveBeenLastCalledWith(expect.objectContaining({
      type: 'chatResource', openExplore: true, resourceType: 'Transport', ownerId: 'trip',
      group: { id: 'group-27', groupLabel: 'North' }
    }));
  });

  it('passes the current event record and membership metrics to the sub-event list', () => {
    const { view, open, peek } = navigation();
    const show = view.eventSubeventsStore.openEventSubeventsListPopup = vi.fn();
    const resource = view.resourcePopupStore.requestSubEventResourcePopup = vi.fn();
    const navigate = view.memberMenuStore.requestActivitiesNavigation = vi.fn();
    peek.mockReturnValue({ id: 'trip', creatorUserId: 'alice', title: 'Walk', subEvents: [subEvent],
      timeframe: 'Morning', mode: 'Casual', acceptedMembers: 20, capacityTotal: 30, pendingMembers: 2 });
    open({ ownerId: 'trip:walk', metrics: { members: bucket } });
    view.openSelectedChatPrimaryContext();
    expect(show).toHaveBeenCalledWith(expect.objectContaining({
      eventId: 'trip', target: 'hosting', title: 'Walk', timeframe: 'Morning',
      acceptedMembers: 2, pendingMembers: 3, capacityTotal: 4, resourceOwnerUserId: 'alice'
    }));
    view.openSelectedChatSubEventResource('Members');
    expect(navigate).toHaveBeenCalledWith(expect.objectContaining({
      ownerType: 'subEvent', ownerId: 'trip:walk', subtitle: 'Walk', acceptedMembers: 2, pendingMembers: 3
    }));
    view.openSelectedChatSubEventResource('Transport');
    expect(resource).toHaveBeenCalledWith(expect.objectContaining({ group: null, popupHeader: { title: 'Walk', subtitle: null } }));
    view.openSelectedChatSubEventResource('Transport', undefined, false, 'bike');
    expect(navigate).toHaveBeenLastCalledWith(expect.objectContaining({ group: null, assetViewId: 'bike', openExplore: false }));
    open({ ownerId: 'trip' });
    view.openSelectedChatPrimaryContext();
    expect(show).toHaveBeenLastCalledWith(expect.objectContaining({ acceptedMembers: 20, pendingMembers: 2, capacityTotal: 30 }));
    view.openSelectedChatSubEventResource('Transport');
    expect(resource).toHaveBeenCalledOnce();
  });

  it('routes cases directly to the board and skips event navigation for service chats', () => {
    const { view, open } = navigation();
    const board = view.communityCases.openReference = vi.fn();
    view.communityCases.chatContext = () => null;
    const show = view.eventSubeventsStore.openEventSubeventsListPopup = vi.fn();
    open({ channelType: 'case', ownerId: 'board' });
    view.openSelectedChatPrimaryContext();
    expect(board).toHaveBeenCalledWith('board', false);
    for (const serviceContext of ['event', 'asset', 'notification']) {
      open({ serviceContext, ownerId: 'trip' });
      expect(view.selectedChatNavigationState().channelType).toBe('serviceEvent');
    }
    open({ channelType: 'serviceEvent', ownerId: 'trip' });
    view.openSelectedChatPrimaryContext();
    open({ channelType: 'general' });
    view.openSelectedChatPrimaryContext();
    expect(show).not.toHaveBeenCalled();
  });

  it('shows a matching case board count and ignores another case', () => {
    const { view, open } = navigation();
    view.communityCases.chatContext = () => ({ id: 'case-1', boardTasks: [{}, {}] });
    for (const ownerId of ['case-1', 'case-2']) {
      expect(open({ channelType: 'case', ownerId }).headerControls[0].trigger).toMatchObject({
        icon: 'view_kanban', counter: ownerId === 'case-1' ? 2 : 0
      });
    }
  });

  it('offers workspace sharing to users and moderation history to admins in app support', async () => {
    const { view, open } = navigation();
    const header = { channelType: 'appSupport', memberIds: ['alice', 'bob'] };
    const menu = open(header).headerControls[0];
    expect(menu.model.groups[0].items[0].context.control.lookup).toEqual({ type: 'adminHelp', id: 'current' });
    view.userProfileStore.activeUserIsAdmin = () => true;
    view.userProfileStore.activeUserProfile = () => ({ hostTier: 'Admin' });
    const user = { userId: 'bob', reportCount: 6 };
    const reports = view.adminMenuStore.openReports = vi.fn();
    const lookup = view.adminWorkspaceStore.reportedUser = vi.fn().mockReturnValue(user);
    const history = open(header).headerControls[0];
    expect(history.items[0]).toMatchObject({ disabled: false, counter: { value: 6, max: 99 } });
    await view.openSupportUserHistory();
    expect(reports).toHaveBeenCalledWith(user);
    lookup.mockReturnValue(undefined);
    expect(open(header).headerControls[0].items[0].disabled).toBe(true);
    view.userProfileStore.activeAdminUser = () => ({ id: 'admin' });
    view.adminWorkspaceData.loadDashboard = vi.fn().mockResolvedValueOnce({ reportedUsers: [user] }).mockRejectedValueOnce(new Error());
    view.adminWorkspaceStore.applyDashboard = () => lookup.mockReturnValueOnce(user);
    await view.openSupportUserHistory();
    await view.openSupportUserHistory();
    expect(reports).toHaveBeenCalledTimes(2);
    expect(view.dialogStore.openInfo).toHaveBeenCalledWith(expect.stringContaining('could not be loaded'), expect.anything());
  });
});

function chatShell() {
  const current = thread();
  const { view, fixture } = current;
  const register = view.explanationGuide.registerContext = vi.fn(() => vi.fn());
  const context = view.communityCases.chatContext = signal<{ id: string; boardTasks: object[] } | null>(null);
  const loadCase = view.communityCases.loadChatContext = vi.fn();
  const patch = view.activityStore.activityChatMetricBucketPatch = signal<{
    identity: string; bucketType: string; updatedMs: number; bucket: { pending: number }
  } | null>(null);
  const share = view.chatShare.applyRequest = signal<{
    id: string; chat: { id: string }; additions: object[]; removals: Map<string, boolean>
  } | null>(null);
  view.chatShare.takeRequest = vi.fn();
  view.eventSubeventsStore.eventSubeventsListPopup = signal(null);
  view.eventSubeventsStore.ensureEventSubeventsListPopupLoaded = vi.fn();
  view.memberMenuStore.activitiesNavigationRequest = signal(null);
  Object.assign(view.resourcePopupStore, {
    assetExplorePopupRef: signal(null), assetExploreOnlyRef: signal(false), supplyPopupRef: signal(null),
    popupContextRef: signal(null), subEventResourcePopupRequest: signal(null), closeResourcePopup: vi.fn(),
    ensureEventResourcePopupLoaded: vi.fn(), ensureEventResourceAssetExploreLoaded: vi.fn(),
    ensureEventSupplyContributionsPopupLoaded: vi.fn()
  });
  view.chatsService.pollIntervalMs = () => 1000;
  view.chatsService.syncChatHeader = vi.fn().mockResolvedValue({ changed: false });
  view.activityStore.signalUserChatCounterSnapshot = vi.fn();
  view.eventsService.peekKnownRecordById = () => null;
  view.activityResourcesService.peekSubEventResourceState = () => null;
  view.loadedSessionKey = null;
  const render = () => fixture.detectChanges();
  return { ...current, render, register, context, loadCase, share, patch };
}

it('renders the original template with no popup when the chat is closed', () => {
  const { view, render, fixture } = chatShell();
  view.chatSession = null;
  render();
  expect(fixture.nativeElement.querySelector('app-popup')).toBeNull();
  expect(view.chatThreadSmartList).toBeUndefined();
  expect(view.chatComposeDetachedSpace).toBe(72);
});

describe('Chat shell lifecycle', () => {
  beforeEach(async () => {
    TestBed.overrideComponent(EventChatPopupComponent, { set: { imports: [], template: '<div #chatComposeBox></div>' } });
    await TestBed.compileComponents();
  });


  it('handles a case without an owner and clears typing when its header closes', () => {
    const { view, api, loadCase, render } = chatShell();
    view.userProfileStore.datingLite = () => false;
    const fromChat = view.communityCases.fromChat = vi.fn();
    const reference = view.communityCases.openReference = vi.fn();
    view.chatHeader = { chatId: 'room', channelType: 'case' };
    render();
    expect(loadCase).toHaveBeenCalledWith('');
    view.openSelectedChatPrimaryContext();
    expect(reference).toHaveBeenCalledWith('', false);
    view.onInlineChatMenuSelect(view.composerMenuItems()[0]);
    expect(fromChat).toHaveBeenCalledWith('', 'recommend', expect.any(Function));
    view.localTypingActive = true;
    view.chatHeader = null;
    view.stopLocalTyping();
    expect(view.localTypingActive).toBe(false);
    expect(api.sendChatTyping).not.toHaveBeenCalled();
  });
  it('switches calls and guides, keeps drafts on header refresh and resets them on a new session', async () => {
    const { view, render, register, context, loadCase } = chatShell();
    render();
    expect(view.chatThreadQuery.filters).toMatchObject({ sessionKey: key, targetMessageId: 'target' });
    expect(view.chatInitialLoadPending).toBe(true);
    expect(register).toHaveBeenCalledWith('chats');
    expect(view.calls.bindChat).toHaveBeenCalledWith(expect.objectContaining({ id: 'room' }));
    view.draftMessage = 'keep this';
    view.chatHeader = { chatId: 'room', channelType: 'contact', title: 'Updated', revision: 3 };
    render();
    expect(view.draftMessage).toBe('keep this');
    expect(view.calls.bindChat).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1000);
    expect(view.chatsService.syncChatHeader).toHaveBeenCalledWith('room', 3, expect.anything());
    view.chatSession = { request: { chatId: 'next' }, openedAtIso: 'second' };
    view.chatHeader = { chatId: 'next', channelType: 'mainEvent', ownerId: 'trip' };
    render();
    expect(register.mock.results[0].value).toHaveBeenCalledOnce();
    expect(register).toHaveBeenLastCalledWith('event.chat');
    expect(view.draftMessage).toBe('');
    expect(view.chatThreadQuery.filters.sessionKey).toBe('next:second');
    view.chatHeader = { chatId: 'next', channelType: 'case', ownerId: 'case-1' };
    render();
    expect(loadCase).toHaveBeenCalledExactlyOnceWith('case-1');
    context.set({ id: 'case-1', boardTasks: [{}] });
    render();
    expect(view.selectedChatHeaderActionBadgeCount()).toBe(1);
    view.chatSession = null;
    render();
    expect(view.chatThreadQuery).toEqual({});
    expect(view.chatInitialLoadPending).toBe(false);
    expect(view.calls.bindChat).toHaveBeenLastCalledWith(null);
    await vi.advanceTimersByTimeAsync(5000);
    expect(view.chatsService.syncChatHeader).toHaveBeenCalledOnce();
  });

  it('takes pending shares for this chat once and ignores old resource patches', () => {
    const { view, chat, render, share, patch } = chatShell();
    render();
    const request = { id: 'share', chat, additions: [], removals: new Map<string, boolean>() };
    view.chatShare.takeRequest.mockReturnValueOnce(request);
    view.chatShare.finish = vi.fn();
    share.set({ ...request, chat: { id: 'other' } });
    render();
    expect(view.chatShare.takeRequest).not.toHaveBeenCalled();
    share.set(request);
    render();
    expect(view.chatShare.finish).toHaveBeenCalledWith(request, true);
    expect(view.chatShare.takeRequest).toHaveBeenCalledExactlyOnceWith('room');
    const update = { identity: 'chats:contact:room', bucketType: 'members', updatedMs: 2, bucket: { pending: 2 } };
    patch.set(update);
    render();
    expect(view.selectedChatNavigationState().metrics.pendingTotal).toBe(2);
    patch.set({ ...update, updatedMs: 1, bucket: { pending: 4 } });
    render();
    expect(view.selectedChatNavigationState().metrics.pendingTotal).toBe(2);
  });

  it('loads dependent popups only for a matching resource owner and delegates when the sub-event list opens', () => {
    const { view, render } = chatShell();
    const resources = view.resourcePopupStore;
    const list = view.eventSubeventsStore;
    const store = view.activitiesStore;
    view.chatSession = null;
    store.eventChatSession = () => ({ request: { chatId: 'room' }, openedAtIso: 'opened' });
    store.eventChatHeader = () => ({ chatId: 'room', ownerId: 'e:s', channelType: 'optionalSubEvent' });
    resources.subEventResourcePopupRequest.set({ ownerId: 'e', subEventId: 'other' });
    render();
    expect(view.shouldHostChatResourcePopup()).toBe(false);
    resources.subEventResourcePopupRequest.set({ ownerId: 'e', subEventId: 's' });
    resources.assetExplorePopupRef.set({});
    resources.supplyPopupRef.set({});
    render();
    expect(resources.ensureEventResourcePopupLoaded).toHaveBeenCalledOnce();
    expect(resources.ensureEventResourceAssetExploreLoaded).toHaveBeenCalledOnce();
    expect(resources.ensureEventSupplyContributionsPopupLoaded).toHaveBeenCalledOnce();
    resources.assetExploreOnlyRef.set(true);
    render();
    expect(view.shouldHostChatSupplyContributionsPopup()).toBe(false);
    list.eventSubeventsListPopup.set({ host: 'chat' });
    render();
    expect(list.ensureEventSubeventsListPopupLoaded).toHaveBeenCalledOnce();
    expect(view.shouldHostChatResourcePopup()).toBe(false);
    list.eventSubeventsListPopup.set(null);
    resources.subEventResourcePopupRequest.set(null);
    resources.popupContextRef.set({ origin: 'subEventResource', ownerId: 'e', subEvent: { id: 's' } });
    render();
    expect(view.shouldHostChatResourcePopup()).toBe(true);
    expect(view.resourcePopupOutletInputs()).toEqual(view.assetExplorePopupOutletInputs());
  });

  it.each([true, false])('closes the right owner of an unhosted chat when blocked is %s', blocked => {
    const { view, render } = chatShell();
    const store = view.activitiesStore;
    view.chatSession = null;
    store.eventChatSession = () => ({ request: { chatId: 'room' }, openedAtIso: 'opened' });
    store.eventChatHeader = () => ({ chatId: 'room', supportCase: blocked ? { status: 'blocked' } : null });
    store.closeActivities = vi.fn();
    store.closeEventChat = vi.fn();
    render();
    view.close();
    expect(view.resourcePopupStore.closeResourcePopup).toHaveBeenCalledOnce();
    expect(store.closeActivities).toHaveBeenCalledTimes(blocked ? 1 : 0);
    expect(store.closeEventChat).toHaveBeenCalledTimes(blocked ? 0 : 1);
  });

  it('reserves the measured composer height and disconnects observation on teardown', () => {
    const observe = vi.fn();
    const disconnect = vi.fn();
    let resize!: () => void;
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: () => void) { resize = callback; }
      observe = observe;
      disconnect = disconnect;
    });
    const { view, render, fixture } = chatShell();
    render();
    expect(view.chatComposeDetachedSpace).toBe(72);
    const element = observe.mock.calls[0][0];
    element.getBoundingClientRect = () => ({ height: 100.2 });
    resize();
    expect(view.chatComposeDetachedSpace).toBe(117);
    resize();
    fixture.destroy();
    expect(disconnect).toHaveBeenCalledOnce();
  });

  it('groups messages by local calendar day and hides empty hints while loading', () => {
    const { view } = thread();
    const config = view.chatThreadSmartListConfig;
    const row = message('row');
    expect(config.trackBy(1, row)).toBe('row');
    vi.setSystemTime(new Date(2026, 0, 3, 12));
    const label = (day: number) => config.groupBy({ sentAtIso: new Date(2026, 0, day, 12).toISOString() });
    expect([label(3), label(2), label(1)]).toEqual(['Today', 'Yesterday', 'Thu, Jan 1, 2026']);
    expect(config.groupBy({ sentAtIso: 'invalid' })).toBe('Unknown day');
    view.runtimeStore.isDataSourceAvailable = () => false;
    expect(config.headerProgress.state()).toBe('inactive');
    expect([config.emptyLabel(), config.emptyDescription()]).toEqual(['No messages yet', 'Start the conversation.']);
    view.runtimeStore.isDataSourceAvailable = () => true;
    view.chatInitialLoadPending = true;
    expect(config.headerProgress.state()).toBe('active');
    expect([config.emptyLabel(), config.emptyDescription()]).toEqual(['', '']);
  });
});

describe('Chat list with partially loaded history', () => {
  function history() {
    const current = thread();
    const { view } = current;
    const source = message('old', 1, false);
    const scroll = document.createElement('div');
    scroll.scrollTo = vi.fn();
    const page = view.applyChatThreadMessagesPage({ items: [source], total: 25 }, { replace: true });
    let items = page.items;
    const replaceVisibleItems = vi.fn(rows => { items = rows; });
    view.chatThreadSmartList = {
      itemsSnapshot: () => items, scrollElement: () => scroll, replaceVisibleItems, closeMenu: vi.fn()
    };
    return { ...current, source, scroll, replaceVisibleItems };
  }



  it('keeps the scroll position while resyncing an older page', async () => {
    const { view, chat, api, scroll } = history();
    scroll.scrollTop = -300;
    api.loadChatMessagesResult.mockResolvedValueOnce({ items: [message('recent', 5)] });
    const schedule = vi.spyOn(view, 'scheduleChatThreadScroll');
    await view.resyncChatThreadFromServer(chat);
    expect(view.messages()[0].id).toBe('recent');
    expect(schedule).not.toHaveBeenCalled();
  });
  it('does not scroll a newly opened conversation with a callback from the previous one', () => {
    const { view, scroll } = history();
    vi.stubGlobal('requestAnimationFrame', undefined);
    view.scheduleChatThreadScroll();
    view.loadedSessionKey = 'another';
    vi.advanceTimersByTime(0);
    expect(scroll.scrollTo).not.toHaveBeenCalled();
  });

  it('scrolls to existing replies without reloading and keeps the newest highlight without animation frames', () => {
    const { view, scroll, replaceVisibleItems, source } = history();
    vi.stubGlobal('requestAnimationFrame', undefined);
    vi.stubGlobal('CSS', { escape: (id: string) => id });
    const target = document.createElement('span');
    target.dataset['chatMessageId'] = source.id;
    target.scrollIntoView = vi.fn();
    scroll.append(target);
    view.scheduleChatThreadScroll(' ');
    expect(view.ensureChatThreadMessageVisible(null)).toBe(false);
    view.jumpToReplySource({ replyTo: { id: source.id } });
    view.scheduleChatThreadScroll();
    vi.advanceTimersByTime(0);
    expect(replaceVisibleItems).not.toHaveBeenCalled();
    expect(target.scrollIntoView).toHaveBeenCalledOnce();
    expect(scroll.scrollTo).toHaveBeenCalledOnce();
    view.highlightedMessageId = 'newer';
    vi.advanceTimersByTime(1200);
    expect(view.highlightedMessageId).toBe('newer');
    view.chatThreadSmartList = undefined;
    expect(view.ensureChatThreadMessageVisible(source.id)).toBe(true);
  });

  it('retains the visible prefix after a refresh, including the initial window before first render', () => {
    const { view, replaceVisibleItems } = history();
    const rows = Array.from({ length: 20 }, (_, i) => message(String(i), 20 - i, false));
    view.applyChatThreadMessagesPage({ items: rows, total: 25 }, { replace: true });
    view.refreshVisibleChatThreadSurface();
    expect(replaceVisibleItems).toHaveBeenLastCalledWith([rows[0]], { total: 25 });
    view.chatThreadSmartList.itemsSnapshot = () => [];
    view.refreshVisibleChatThreadSurface();
    expect(replaceVisibleItems.mock.lastCall?.[0]).toHaveLength(15);
  });
  it('patches an edited message and its acknowledgement without rebuilding the thread', () => {
    const { view, source, replaceVisibleItems } = history();
    const patch = vi.fn();
    view.chatThreadSmartList.patchVisibleItemByKey = patch;
    view.replaceExistingChatMessage({ ...source, text: 'edited', deliveryState: 'pending' });
    view.clearPendingMessageState(source.id);
    expect(patch).toHaveBeenCalledTimes(2);
    expect(patch.mock.calls[0][0]).toBe(source.id);
    expect(patch.mock.calls[0][1]()).toMatchObject({ text: 'edited', deliveryState: 'pending' });
    expect(patch.mock.calls[1][1]()).toMatchObject({ text: 'edited', deliveryState: undefined });
    expect(replaceVisibleItems).not.toHaveBeenCalled();
  });

  it('keeps the existing index for live arrivals and inserts late deliveries in time order', () => {
    const { view, live, replaceVisibleItems } = history();
    const index = view.messagesById();
    const readId = vi.fn(() => 'old');
    Object.defineProperty(view.messages()[0], 'id', { get: readId });
    live({ type: 'message', message: message('new', 4, false) });
    live({ type: 'message', message: message('newest', 5, false) });
    expect(view.messagesById()).toBe(index);
    expect(index.position('old')).toBe(2);
    expect(index.position('new')).toBe(1);
    expect(readId).not.toHaveBeenCalled();
    live({ type: 'message', message: message('late', 2, false) });
    expect(replaceVisibleItems.mock.lastCall?.[0].map((row: { id: string }) => row.id))
      .toEqual(['newest', 'new', 'late', 'old']);
    expect(view.messagesById().position('old')).toBe(3);
    expect(view.chatThreadKnownTotal).toBe(28);
  });

  it('counts each new incoming message once even before older pages are loaded', async () => {
    const { live, source, scroll, replaceVisibleItems } = history();
    scroll.scrollTop = -200;
    const incoming = message('new', 2, false);
    live({ type: 'message', message: incoming });
    expect(replaceVisibleItems).toHaveBeenLastCalledWith([expect.objectContaining(incoming), expect.objectContaining(source)], { total: 26 });
    live({ type: 'message', message: { ...incoming, text: 'edited' } });
    expect(replaceVisibleItems).toHaveBeenLastCalledWith([
      expect.objectContaining({ id: 'new', text: 'edited' }), expect.objectContaining(source)
    ], { total: 26 });
    await vi.advanceTimersByTimeAsync(50);
    expect(scroll.scrollTo).not.toHaveBeenCalled();
  });

  it('replaces the pending row with the saved ID without counting it twice or losing the visible history', async () => {
    const { view, source, api, scroll, replaceVisibleItems } = history();
    view.draftMessage = 'My reply';
    const saved = { ...message('saved', 60), text: 'My reply' };
    api.sendChatMessageWithAttachments.mockResolvedValueOnce(saved);
    await view.sendMessage();
    await vi.advanceTimersByTimeAsync(60);
    expect(scroll.scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });
    expect(replaceVisibleItems).toHaveBeenLastCalledWith([
      expect.objectContaining({ id: 'saved', text: 'My reply', deliveryState: undefined }), expect.objectContaining(source)
    ], { total: 26 });
  });

  it('rebuilds the visible window after removing rows, replacing history or clearing it', () => {
    const { view, replaceVisibleItems } = history();
    const saved = message('replacement');
    view.messages.set([saved]);
    view.refreshVisibleChatThreadSurface();
    expect(replaceVisibleItems).toHaveBeenLastCalledWith([saved], { total: 25 });
    const latest = message('latest', 2);
    view.messages.set([latest, saved]);
    view.refreshVisibleChatThreadSurface();
    expect(replaceVisibleItems).toHaveBeenLastCalledWith([latest, saved], { total: 26 });
    view.messages.set([]);
    view.refreshVisibleChatThreadSurface();
    expect(replaceVisibleItems).toHaveBeenLastCalledWith([], { total: 0 });
  });
});

describe('Chat startup and listener ownership', () => {
  it('loads the initial page once, highlights the requested message and releases its listener', async () => {
    const { view, api } = thread();
    vi.stubGlobal('CSS', { escape: (id: string) => id });
    const unsubscribe = vi.fn();
    const target = message('target', 10, false);
    const scroll = document.createElement('div');
    const element = document.createElement('div');
    element.dataset['chatMessageId'] = 'target';
    element.scrollIntoView = vi.fn();
    scroll.append(element);
    view.chatThreadSmartList = { scrollElement: () => scroll, closeMenu: vi.fn() };
    api.loadChatMessagesResult.mockResolvedValue({ items: [target], total: 1 });
    api.watchChatEvents.mockResolvedValue(unsubscribe);
    const load = (sessionKey: string) => firstValueFrom(view.chatThreadLoadPage({ page: 0, filters: { sessionKey } }));
    expect(await load('other')).toMatchObject({ items: [] });
    expect(await load(key)).toMatchObject({ items: [target], total: 1 });
    expect(view.highlightedMessageId).toBe('target');
    await vi.advanceTimersByTimeAsync(60);
    expect(element.scrollIntoView).toHaveBeenCalledWith(expect.objectContaining({ block: 'center' }));
    await load(key);
    expect(api.watchChatEvents).toHaveBeenCalledOnce();
    view.close();
    expect(unsubscribe).toHaveBeenCalledOnce();
  });

  it.each(['resolve', 'reject'])('ignores a late initial page on %s after changing rooms', async outcome => {
    const { view, api } = thread();
    api.loadChatMessagesResult.mockImplementation(async () => {
      view.loadedSessionKey = 'other';
      if (outcome === 'reject') throw new Error('offline');
      return { items: [message('old')], total: 1 };
    });
    const page = await firstValueFrom(view.chatThreadLoadPage({ page: 0, filters: { sessionKey: key } }));
    expect(page).toMatchObject({ items: [], total: 0 });
    expect(view.chatLoadError()).toBeNull();
    expect(api.watchChatEvents).not.toHaveBeenCalled();
  });

  it('releases a subscription that finishes connecting after another chat has opened', async () => {
    const { view, chat, api } = thread();
    const old = vi.fn();
    const current = vi.fn();
    let finish!: (unsubscribe: () => void) => void;
    api.watchChatEvents.mockReturnValueOnce(new Promise(resolve => { finish = resolve; })).mockResolvedValueOnce(current);
    const connecting = view.startLiveChatUpdates(chat, key);
    view.teardownLiveChatUpdates();
    view.loadedSessionKey = 'next';
    await view.startLiveChatUpdates({ ...chat, id: 'next' }, 'next');
    finish(old);
    await connecting;
    expect(old).toHaveBeenCalledOnce();
    expect(current).not.toHaveBeenCalled();
    view.teardownLiveChatUpdates();
    expect(current).toHaveBeenCalledOnce();
    expect(old).toHaveBeenCalledOnce();
  });

  it('ignores callbacks delivered after destruction while the listener is still connecting', async () => {
    const { view, chat, api, fixture } = thread();
    const stop = vi.fn();
    api.watchChatEvents.mockResolvedValueOnce(stop);
    const connecting = view.startLiveChatUpdates(chat, key);
    fixture.destroy();
    await connecting;
    api.watchChatEvents.mock.calls[0][1]({ type: 'ack', message: message('late') });
    expect(view.messages()).toEqual([]);
    expect(stop).toHaveBeenCalledOnce();
  });

  it('ignores a failed connection after teardown without dropping the new subscription', async () => {
    const { view, chat, api } = thread();
    const stop = vi.fn();
    api.watchChatEvents.mockRejectedValueOnce(new Error('late')).mockResolvedValueOnce(stop);
    const opening = view.startLiveChatUpdates(chat, key);
    view.teardownLiveChatUpdates();
    await view.startLiveChatUpdates(chat, key);
    await opening;
    view.close();
    expect(stop).toHaveBeenCalledOnce();
  });

  it('does not open a second subscription while the first is connecting and allows a retry after failure', async () => {
    const { view, chat, api } = thread();
    const stop = vi.fn();
    api.watchChatEvents.mockRejectedValueOnce(new Error('offline')).mockResolvedValue(stop);
    const first = view.startLiveChatUpdates(chat, key);
    const second = view.startLiveChatUpdates(chat, key);
    await expect(first).rejects.toThrow('offline');
    await second;
    expect(api.watchChatEvents).toHaveBeenCalledOnce();
    await view.startLiveChatUpdates(chat, key);
    expect(api.watchChatEvents).toHaveBeenCalledTimes(2);
    view.close();
    expect(stop).toHaveBeenCalledOnce();
  });
});

describe('Chat vote and reaction state', () => {
  const vote = { id: 'poll', type: 'poll', title: 'Choose', description: JSON.stringify({
    options: [{ id: 'yes', text: 'Yes', votes: [{ userId: 'alice' }] }, { id: 'no', text: 'No' }]
  }) };
  const row = { ...message('row', 1, false), attachments: [{ type: 'image', id: 'photo' }, vote] };

  it('updates the displayed vote from live messages and clears the dialog for removed or invalid rows', () => {
    const { view } = thread();
    expect(view.pollVoteDialogContext()).toBeNull();
    view.messages.set([row]);
    view.openPollVoteDialog(row, vote);
    const dialog = view.pollVoteDialogContext();
    expect(dialog.selected).toBe('yes');
    expect(dialog.actions[1].disabled).toBe(true);
    view.selectPollOption(dialog.poll.options[1]);
    expect(view.pollVoteDialogContext()).toMatchObject({ selected: 'no', actions: [{}, { disabled: false }] });
    view.messages.set([{ ...row, attachments: [{ ...vote, type: 'image' }] }]);
    expect(view.pollVoteDialogContext()).toBeNull();
    view.messages.set([]);
    expect(view.pollVoteDialogContext()).toBeNull();
    view.submitPollVote();
    expect(view.pollVoteMessageId()).toBe('');
  });



  it('lets a first-time voter choose and prevents submission after the option disappears', () => {
    const { view, api } = thread();
    view.userProfileStore.activeUserId = () => '';
    view.messages.set([row]);
    view.openPollVoteDialog(row, vote);
    expect(view.pollVoteDialogContext().selected).toBe('');
    view.selectPollOption({ id: 'no' });
    expect(view.pollVoteDialogContext().canSubmit).toBe(true);
    const description = JSON.stringify({ options: [{ id: 'yes', text: 'Yes' }] });
    view.messages.set([{ ...row, attachments: [{ ...vote, description }] }]);
    expect(view.pollVoteDialogContext().canSubmit).toBe(false);
    view.submitPollVote();
    expect(api.updateChatMessage).not.toHaveBeenCalled();
  });
  it('uses the live poll when another voter replies before submission', () => {
    const { view, api } = thread();
    view.messages.set([row]);
    view.openPollVoteDialog(row, vote);
    view.selectPollOption({ id: 'no' });
    const updated = JSON.parse(vote.description);
    updated.options[0].votes.push({ userId: 'bob' });
    view.messages.set([{ ...row, attachments: [{ ...vote, description: JSON.stringify(updated) }] }]);
    view.submitPollVote();
    const sent = api.updateChatMessage.mock.calls[0][2].attachments;
    expect(JSON.parse(sent[0].description).options).toMatchObject([
      { votes: [{ userId: 'bob' }] }, { votes: [{ userId: 'alice' }] }
    ]);
  });

  it('discards a cancelled choice and ignores actions for removed messages', () => {
    const { view, api } = thread();
    view.messages.set([row]);
    view.openPollVoteDialog(row, vote);
    view.selectPollOption({ id: 'no' });
    view.closePollVoteDialog();
    view.openPollVoteDialog(row, vote);
    expect(view.pollVoteDialogContext().selected).toBe('yes');
    view.selectPollOption({ id: 'no' });
    view.messages.set([]);
    view.submitPollVote();
    view.toggleReaction(row, '🙂');
    expect(api.updateChatMessage).not.toHaveBeenCalled();
  });

  it('keeps an unconfirmed vote pending until the normal timeout after a failed request', async () => {
    const { view, api } = thread();
    view.messages.set([row]);
    view.openPollVoteDialog(row, vote);
    view.selectPollOption({ id: 'no' });
    api.updateChatMessage.mockRejectedValueOnce(new Error('offline'));
    view.submitPollVote();
    await vi.advanceTimersByTimeAsync(1);
    expect(view.messages()[0].deliveryState).toBe('pending');
    expect(view.pendingMessageTimeouts.has(row.id)).toBe(true);
    await vi.advanceTimersByTimeAsync(3100);
    expect(view.messages()[0].deliveryState).toBe('timed-out');
  });

  it.each(['response', 'echo'])('clears my pending reaction after an %s and keeps it on a later timeout', async path => {
    const { view, api, live } = thread();
    view.messages.set([row]);
    api.updateChatMessage.mockResolvedValueOnce(path === 'response');
    view.onEmojiPickerMenuSelect(row, { context: { emoji: '👍' } });
    expect(view.messages()[0].deliveryState).toBe('pending');
    if (path === 'echo') live({ type: 'message', message: row });
    await vi.advanceTimersByTimeAsync(3100);
    expect(view.messages()[0]).toMatchObject({ deliveryState: undefined, reactions: [{ userId: 'alice', emoji: '👍' }] });
    view.openReactionDetails(view.messages()[0]);
    expect(view.reactionDetailsMessage().id).toBe('row');
    view.openReactionDetails(row);
    expect(view.reactionDetailsMessage()).toBeNull();
  });

  it('closes actions on messages with no identifier and ignores empty emoji selections', () => {
    const { view, api } = thread();
    view.messages.set([row]);
    for (const action of ['selectMessage', 'toggleQuickReactions', 'toggleReaction']) {
      view.toggleQuickReactions(row);
      view[action]({ id: ' ' });
      expect(view.selectedMessageId()).toBe('');
      expect(view.quickReactionMessageId).toBe('');
    }
    view.onEmojiPickerMenuSelect(row, {});
    expect(api.updateChatMessage).not.toHaveBeenCalled();
  });
});

describe('Chat header synchronization across changes', () => {
  const request = { chatId: 'room', sessionKey: key, revision: 1 };
  const result = { changed: true, revision: 2, unread: 2, lastMessage: 'Earlier', chats: 3 };
  function polling() {
    const current = thread();
    const { view } = current;
    const counters = view.activityStore.signalUserChatCounterSnapshot = vi.fn();
    const sync = view.chatsService.syncChatHeader = vi.fn().mockResolvedValue(result);
    const members = view.memberMenuStore.syncChatMembers = vi.fn();
    const contact = view.chatsService.queryChatById = vi.fn().mockResolvedValue(null);
    const profile = view.userProfileStore.activeUserId = signal('alice');
    vi.spyOn(view, 'syncSelectedChatHeader').mockImplementation(() => undefined);
    return { ...current, sync, contact, counters, members, profile };
  }

  it('ignores a contact response if a different room opened in the same millisecond', async () => {
    const { view, chat, contact, emit, members } = polling();
    contact.mockImplementation(async () => {
      view.chatHeader = { chatId: 'other', title: 'New chat' };
      view.chatSession = { openedAtIso: 'opened', request: { chatId: 'other' } };
      return chat;
    });
    await view.pollChatHeader(request);
    expect(view.session()?.item.title).toBe('New chat');
    expect(members).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it('keeps the previous profile counters out of the current profile', async () => {
    const { view, profile, counters, contact } = polling();
    view.chatHeader = { chatId: 'room', ownerUserId: 'alice', channelType: 'contact' };
    const pending = view.pollChatHeader(request);
    profile.set('bob');
    await pending;
    expect(counters).not.toHaveBeenCalled();
    expect(contact).not.toHaveBeenCalled();
  });

  it('retains a newer live revision during a contact refresh', async () => {
    const { view, contact, emit } = polling();
    contact.mockImplementation(async () => {
      view.chatHeader = { chatId: 'room', channelType: 'contact', lastMessage: 'Newer', revision: 3 };
      return null;
    });
    await view.pollChatHeader(request);
    expect(view.session().item).toMatchObject({ lastMessage: 'Newer', revision: 3 });
    expect(emit).not.toHaveBeenCalled();
  });

  it('skips detail requests for an unchanged room or a closed header', async () => {
    const { view, counters, contact, emit } = polling();
    const pending = view.pollChatHeader(request);
    view.chatHeader = null;
    await pending;
    expect(counters).not.toHaveBeenCalled();
    expect(contact).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it('applies non-contact sync through the parent store and keeps the popup level', async () => {
    const { view, contact, emit } = polling();
    view.chatSession = null;
    view.chatHeader = null;
    const header = { chatId: 'room', parentZIndex: 620, title: 'Group' };
    view.activitiesStore.eventChatSession = () => ({ request: { chatId: 'room' }, openedAtIso: 'opened' });
    view.activitiesStore.eventChatHeader = () => header;
    view.activitiesStore.patchEventChatHeader = vi.fn();
    await view.pollChatHeader(request);
    expect(contact).not.toHaveBeenCalled();
    expect(view.activitiesStore.patchEventChatHeader.mock.calls[0][0](header)).toMatchObject({
      parentZIndex: 620, lastMessage: 'Earlier', revision: 2
    });
    expect(emit).toHaveBeenCalledWith(expect.objectContaining({
      channelType: null, headerRevision: 2, dateIso: null, lastSenderId: ''
    }));
  });
});

describe('Chat popup actions and participant headers', () => {
  it('links the popup levels and releases each nested dialog through its close action', () => {
    const { view } = thread();
    view.chatSession = { request: { chatId: 'room', parentZIndex: 3500.25 }, openedAtIso: 'opened' };
    expect(view.chatZIndex()).toBe(3600);
    expect(view.chatDialogZIndex()).toBe(3610);
    expect(view.pollVoter()).toBe('alice');
    expect(view.pollMembers()).toBe(2);
    view.pollVoteMessageId.set('one');
    view.reactionDetailsMessageId.set('one');
    view.pinnedDialogOpen = true;
    view.pollComposerOpen = true;
    view.reactionDetailsPopupModel.onClose();
    view.pollVotePopupModel.onClose();
    view.pinnedMessagesPopupModel.onClose();
    view.createPollPopupModel.onClose(new Event('click'));
    expect(view.pollVoteMessageId()).toBe('');
    expect(view.reactionDetailsMessageId()).toBe('');
    expect(view.pinnedDialogOpen).toBe(false);
    expect(view.pollComposerOpen).toBe(false);
    view.chatSession = { request: { chatId: 'room', parentZIndex: 0 }, openedAtIso: 'opened' };
    expect(view.chatZIndex()).toBe(2360);
    view.chatHeader = null;
    view.closeHostedChat = null;
    expect(view.chatZIndex()).toBe(2360);
    expect(view.pollMembers()).toBe(0);
    view.close();
    expect(view.chatShare.cancelForChat).toHaveBeenCalledWith('');
  });

  it('falls back to the owner when both chat IDs are absent', () => {
    const { view } = thread();
    view.chatSession = { request: {}, openedAtIso: 'opened' };
    view.chatHeader = { ownerId: 'trip' };
    expect(view.session().item.id).toBe('trip');
    view.chatSession = null;
    view.activitiesStore.eventChatSession = () => ({ request: {}, openedAtIso: 'opened' });
    view.activitiesStore.eventChatHeader = () => ({ ownerId: 'trip' });
    expect(view.session().item.id).toBe('trip');
  });

  it('uses the media fallback keys when an older chat has no owner or sender', async () => {
    const { view } = thread();
    view.userProfileStore.activeUserId = () => '';
    view.chatSession = { request: {}, openedAtIso: 'opened' };
    view.chatHeader = {};
    view.voiceClipDataUrl = 'data:audio/webm;base64,QQ==';
    view.voiceRecordingState = 'recorded';
    const audio = view.attachmentsService.uploadAudio = vi.fn().mockResolvedValue({ uploaded: false });
    await view.sendVoiceClip();
    expect(audio).toHaveBeenCalledWith('chat', expect.stringMatching(/^voice:self:/), expect.any(File), expect.anything());
    const upload = view.mediaService.uploadImage = vi.fn().mockResolvedValue({ uploaded: true, imageUrl: 'url' });
    const file = new File(['image'], 'photo.jpg');
    await view.resolvePersistableImageAttachment(view.session().item, { type: 'image' }, file);
    expect(upload).toHaveBeenCalledWith('chat', expect.stringMatching(/^chat-/), file);
    view.onImageAttachmentSelected({});
    expect(upload).toHaveBeenCalledOnce();
  });

  it('resolves a service reference for a report without carrying over the asset fields', () => {
    const { view } = thread();
    const report = view.profileStore.openReportUserPopup = vi.fn();
    const service = { id: 'help', type: 'service' };
    const row = { ...message('post', 1, false), attachments: [service] };
    expect(view.resolveViewableMessageAttachment(row)).toBe(service);
    const link = { id: 'website', type: 'link', url: 'https://example.test' };
    expect(view.resolveViewableMessageAttachment({ attachments: [link] })).toBe(link);
    view.reportMessage(row);
    expect(report).toHaveBeenCalledWith(expect.objectContaining({ assetId: null, assetType: null }));
  });

  it('places tools on the clicked button when the original target is unavailable', () => {
    const { view } = thread();
    const button = document.createElement('button');
    expect(view.messagePlacementTarget({ currentTarget: button })).toBe(button);
    const blur = vi.spyOn(button, 'blur');
    view.blurEventTarget({});
    view.blurEventTarget({ target: button });
    expect(blur).toHaveBeenCalledOnce();
  });
  it('supports owner-only requests and stops polling after the header is removed', () => {
    const { view } = thread();
    view.chatSession = { request: { ownerId: 'owner' }, openedAtIso: 'opened' };
    view.activitiesStore.eventChatSession = () => view.hostedSessionRef();
    view.chatHeader = { ownerId: 'owner' };
    expect(view.session().item.id).toBe('owner');
    view.chatSession = null;
    view.userProfileStore.activeUserId = () => ' ';
    view.chatHeader = null;
    expect(view.pollVoter()).toBe('self');
    expect(view.chatHeaderPollScheduler.config.intervalMs()).toBe(0);
    expect(view.chatHeaderPollScheduler.config.state()).toEqual({
      sessionKey: '',
      chatId: '',
      revision: 1
    });
    expect(view.chatHeaderTitle({ item: {} })).toBe('chat');
    expect(view.chatHeaderMembersControl()).toBeNull();
    expect(view.selectedChatContextControl()).toBeNull();
  });
  it('only dismisses active transient UI during scroll', () => {
    const { view } = thread();
    const dismiss = vi.spyOn(view, 'closeTransientMessageUi');
    view.dismissMessageUiOnChatScroll();
    const open = vi.fn().mockReturnValue(false);
    view.chatThreadSmartList = { menuOpen: open, closeMenu: vi.fn() };
    view.dismissMessageUiOnChatScroll();
    expect(dismiss).not.toHaveBeenCalled();
    open.mockReturnValue(true);
    view.dismissMessageUiOnChatScroll();
    view.quickReactionMessageId = 'reaction';
    view.dismissMessageUiOnChatScroll();
    expect(dismiss).toHaveBeenCalledTimes(2);
    expect(open).toHaveBeenCalledTimes(2);
  });
  it('uses the case members view for a case and the participant snapshot for an offer', () => {
    const { view } = thread();
    const fromCase = (view.communityCases.fromChat = vi.fn());
    const navigate = (view.memberMenuStore.requestActivitiesNavigation = vi.fn());
    const control = { id: 'members', lookup: { id: 'case-1' } };
    view.chatHeader = { chatId: 'room', channelType: 'case', ownerId: 'case-1' };
    view.openChatHeaderControl({ id: 'invalid' });
    view.onInlineChatMenuSelect(view.chatHeaderActionMenuItems(control)[0]);
    expect(fromCase).toHaveBeenCalledExactlyOnceWith('case-1', 'members');
    expect(navigate).not.toHaveBeenCalled();
    view.chatHeader = {
      chatId: 'room',
      channelType: 'case',
      ownerId: 'case-1',
      caseOfferId: 'bid',
      memberIds: ['alice', 'bob']
    };
    view.openChatHeaderControl({ id: 'members' });
    expect(navigate).not.toHaveBeenCalled();
    view.openChatHeaderControl(control);
    expect(navigate).toHaveBeenCalledWith(
      expect.objectContaining({
        ownerId: 'case-1',
        acceptedMembers: 2,
        snapshotOnly: true,
        viewOnly: true
      })
    );
    view.chatHeader = { chatId: 'room', channelType: 'case' };
    view.openChatHeaderControl(control);
    expect(fromCase).toHaveBeenLastCalledWith('', 'members');
  });
  it('uses a bounded image stack and routes the invitation to the current contact chat', () => {
    const { view } = thread();
    const navigate = (view.memberMenuStore.requestActivitiesNavigation = vi.fn());
    const invite = vi.spyOn(view, 'openContactChatInvite').mockResolvedValue(undefined);
    const control = {
      id: 'members',
      lookup: { id: 'room' },
      visual: {
        kind: 'thumbStack',
        thumbs: Array.from({ length: 6 }, (_, i) => ({ id: String(i), label: 'Name ' + i, initials: 'N' }))
      }
    };
    const item = view.chatHeaderActionMenuItems(control)[0];
    expect(item.imageStack).toHaveLength(4);
    view.onInlineChatMenuSelect(item);
    navigate.mock.calls[0][0].onInvite();
    expect(invite).toHaveBeenCalledOnce();
    view.chatHeader = { chatId: 'room', channelType: 'contact' };
    view.openChatHeaderControl(control);
    expect(navigate.mock.lastCall![0]).toMatchObject({ members: undefined, acceptedMembers: 0 });
  });
  it('keeps normalized member identities, including summaries without a complete roster', () => {
    const { view } = thread();
    const rows = view.chatMemberEntries(
      {
        id: 'room',
        memberIds: [' bob ', null, ''],
        members: [{ name: 'Unknown' }, { id: 'bob', name: 'Bob' }, { id: 'sam', name: 'Sam' }]
      },
      null
    );
    expect(rows.map((row: any) => row.userId)).toEqual(['bob', 'sam']);
    expect(rows[0].actionAtIso).toBe(at(60));
    expect(view.chatMemberEntries({ id: 'room' }, '')).toEqual([]);
  });
  it('keeps event and asset replies legible without a caption or subtitle', () => {
    const { view } = thread();
    for (const type of ['event', 'asset']) {
      const row = { ...message(type), text: '', attachments: [{ type }] };
      view.setReplyTarget(row);
      expect(view.replyTarget.text).toBe(type === 'event' ? 'Event' : 'Asset');
    }
    view.setReplyTarget({ ...message('empty'), text: '' });
    expect(view.replyTarget.text).toBe('Message');
  });
  it('does not open a previous support user after a chat change during a dashboard refresh', async () => {
    const { view, openInfo } = thread();
    const apply = (view.adminWorkspaceStore.applyDashboard = vi.fn((v: unknown) => v));
    view.adminWorkspaceStore.reportedUser = vi.fn();
    const reports = (view.adminMenuStore.openReports = vi.fn());
    view.userProfileStore.activeAdminUser = () => ({ id: 'admin' });
    view.adminWorkspaceData.loadDashboard = vi
      .fn()
      .mockResolvedValue({ reportedUsers: [{ userId: 'bob' }] });
    const pending = view.openSupportUserHistory();
    view.chatSession = null;
    await pending;
    expect(apply).not.toHaveBeenCalled();
    expect(reports).not.toHaveBeenCalled();
    expect(openInfo).not.toHaveBeenCalled();
  });
  it('does not send an old case recommendation to a reopened conversation', () => {
    const { view } = thread();
    const fromChat = (view.communityCases.fromChat = vi.fn());
    view.userProfileStore.datingLite = () => false;
    const send = vi.spyOn(view, 'sendLocalAttachmentMessage').mockImplementation(() => undefined);
    view.chatHeader = { chatId: 'room', channelType: 'case', ownerId: 'case-1' };
    const recommend = view.composerMenuItems()[0];
    view.onInlineChatMenuSelect(recommend);
    const apply = fromChat.mock.calls[0][2];
    apply({ id: 'ok' });
    expect(send).toHaveBeenCalledWith({ id: 'ok' }, '');
    view.chatSession = { request: { chatId: 'room' }, openedAtIso: 'reopened' };
    apply({ id: 'old' });
    expect(send).toHaveBeenCalledOnce();
  });

  it('uses the existing moderation index for both the menu and history with no dashboard fetch', () => {
    const { view } = thread();
    const admin = TestBed.runInInjectionContext(() => new AdminWorkspaceStore());
    const report = { userId: 'bob', reportCount: 5 };
    const blocked = { ...report, reportCount: 1 };
    view.adminWorkspaceStore = admin;
    view.adminWorkspaceStore.dashboardRef.set({ reportedUsers: [report], blockedUsers: [blocked] });
    const open = (view.adminMenuStore.openReports = vi.fn());
    const lookup = vi.spyOn(admin, 'reportedUser');
    const trigger = view.chatHeaderHistoryControl().items[0];
    expect(trigger.counter.value).toBe(5);
    view.onInlineChatMenuSelect(trigger);
    expect(open).toHaveBeenCalledWith(report);
    view.adminWorkspaceStore.dashboardRef.set({ reportedUsers: [], blockedUsers: [blocked] });
    view.onInlineChatMenuSelect(trigger);
    expect(open).toHaveBeenLastCalledWith(blocked);
    expect(lookup).toHaveBeenLastCalledWith('bob');
  });
  it('discards late moderation errors after an admin switch and keeps missing histories closed', async () => {
    const { view, openInfo } = thread();
    view.adminWorkspaceStore.reportedUser = vi.fn();
    const apply = (view.adminWorkspaceStore.applyDashboard = vi.fn());
    const open = (view.adminMenuStore.openReports = vi.fn());
    const admin = (view.userProfileStore.activeAdminUser = signal({ id: 'admin' }));
    const load = (view.adminWorkspaceData.loadDashboard = vi
      .fn()
      .mockRejectedValueOnce(new Error())
      .mockResolvedValue({}));
    const pending = view.openSupportUserHistory();
    admin.set({ id: 'other' });
    await pending;
    expect(openInfo).not.toHaveBeenCalled();
    await view.openSupportUserHistory();
    expect(apply).toHaveBeenCalledOnce();
    expect(open).not.toHaveBeenCalled();
    view.chatSession = null;
    await view.openSupportUserHistory();
    expect(view.chatHeaderHistoryControl().items[0].disabled).toBe(true);
    expect(load).toHaveBeenCalledTimes(2);
  });
  it('opens the appropriate composer tools and limits Lite chat to its supported actions', () => {
    const { view } = thread();
    view.userProfileStore.datingLite = signal(false);
    const tools = [
      'openImageAttachmentPicker',
      'openVoiceComposer',
      'openPollComposer',
      'shareCurrentEvent',
      'shareFirstAvailableAsset'
    ];
    const actions = tools.map(name => vi.spyOn(view, name).mockImplementation(() => undefined));
    view.onInlineChatMenuSelect({});
    view.onInlineChatMenuSelect({ context: { menu: 'composer', action: 'recommend' } });
    view.onInlineChatMenuSelect({ context: { menu: 'message-action' } });
    for (const entry of view.composerMenuItems()) view.onInlineChatMenuSelect(entry);
    for (const action of actions) expect(action).toHaveBeenCalledOnce();
    view.userProfileStore.datingLite.set(true);
    expect(view.composerMenuItems().map((entry: any) => entry.context.action)).toEqual([
      'image',
      'voice',
      'poll'
    ]);
  });
  it('exposes safe defaults before the event details arrive', () => {
    const { view } = thread();
    expect(view.selectedChatPrimaryActionTrigger()).toMatchObject({
      label: 'view.event',
      icon: 'event',
      counter: 0
    });
    expect(view.selectedChatHeaderActionLabel()).toBe('view.event');
    expect(view.selectedChatHeaderActionIcon()).toBe('event');
    expect(view.selectedChatHeaderActionBadgeCount()).toBe(0);
    expect(view.selectedChatContextMenuTitle()).toBe('Chat');
    view.chatSession = null;
    expect(view.selectedChatContextMenuTitle()).toBe('chat');
    view.openChatHeaderControl({ id: 'members', lookup: { id: 'gone' } });
    expect(view.isSelectedChatSubEventResourceRequest({})).toBe(false);
  });
});

describe('Event chat polls', () => {
  const options = [
    { id: 'one', text: 'Today', votes: [{ userId: 'me' }, { userId: 'other', name: 'Sam' }] },
    { id: 'two', text: 'Tomorrow', votes: [] }
  ];
  const poll = {
    id: 'poll',
    type: 'poll' as const,
    title: 'When?',
    description: JSON.stringify({ question: 'When?', options })
  };
  const image = { id: 'photo', type: 'image' as const };
  const pollMessage = { ...message('message'), attachments: [poll, image] };

  function pollView() {
    const { view, api } = thread();
    view.userProfileStore.activeUserId = () => 'me';
    view.messages.set([pollMessage]);
    view.resolveOptimisticSenderPresentation = () => ({
      senderAvatar: { initials: 'AM', gender: 'female' }
    });
    vi.spyOn(view, 'resetVoiceRecorder');
    vi.spyOn(view, 'sendLocalAttachmentMessage').mockImplementation(() => {});
    vi.spyOn(view, 'replaceExistingChatMessage');
    vi.spyOn(view, 'clearPendingMessageState');
    vi.spyOn(view, 'schedulePendingMessageTimeout');
    vi.spyOn(view, 'clearPendingMessageTimeout');
    return { view, updateChatMessage: api.updateChatMessage };
  }

  it('requires a question and two options, limits the editor to six, then sends a clean draft', () => {
    const { view } = pollView();
    view.userProfileStore.activeUserId = () => '';
    view.openPollComposer();
    expect(view.resetVoiceRecorder).toHaveBeenCalledOnce();
    expect(view.pollOptionDrafts).toEqual(['', '']);
    view.pollQuestionDraft = ' When? ';
    view.pollOptionDrafts = [' Today ', 'Tomorrow'];
    view.removePollOption(1);
    expect(view.pollOptionDrafts).toEqual([' Today ', '']);
    view.sendPoll();
    expect(view.sendLocalAttachmentMessage).not.toHaveBeenCalled();
    for (let i = 0; i < 5; i++) view.addPollOption();
    expect(view.pollOptionDrafts).toHaveLength(6);
    view.pollOptionDrafts[2] = ' Tomorrow ';
    view.removePollOption(1);
    expect(view.pollOptionDrafts).toHaveLength(5);
    expect(view.validPollDraft).toBe(true);
    view.chatInitialLoadPending = true;
    view.sendPoll();
    expect(view.sendLocalAttachmentMessage).not.toHaveBeenCalled();
    view.chatInitialLoadPending = false;
    view.sendPoll();
    expect(view.sendLocalAttachmentMessage).toHaveBeenCalledOnce();
    const [sent] = view.sendLocalAttachmentMessage.mock.calls[0];
    expect(sent).toMatchObject({ id: expect.stringMatching(/^poll:self:/), type: 'poll', title: 'When?' });
    expect(parsePollState(sent)).toMatchObject({
      question: 'When?',
      options: [
        { id: sent.id + ':option:1', text: 'Today', votes: [] },
        { id: sent.id + ':option:2', text: 'Tomorrow', votes: [] }
      ]
    });
    expect(view.pollComposerOpen).toBe(false);
    expect(view.pollQuestionDraft).toBe('');
    expect(view.validPollDraft).toBe(false);
  });

  it('restores the current vote, rejects empty identifiers and cancels without sending', () => {
    const { view, updateChatMessage } = pollView();
    view.openPollVoteDialog({}, {});
    view.openPollVoteDialog(pollMessage, { ...poll, id: ' ' });
    expect(view.pollVoteMessageId()).toBe('');
    view.openPollVoteDialog(pollMessage, poll);
    expect(view.pollVoteDialogContext().selected).toBe('one');
    expect(view.pollVoteDialogContext().actions).toMatchObject([
      { id: 'poll-vote-cancel' },
      { id: 'poll-vote-submit', disabled: true }
    ]);
    view.onPollVoteActionSelect({ id: 'unknown' });
    view.selectPollOption({ id: ' ' });
    expect(view.pollVoteDialogContext().canSubmit).toBe(false);
    view.selectPollOption(options[1]);
    expect(view.pollVoteDialogContext().canSubmit).toBe(true);
    view.onPollVoteActionSelect({ id: 'poll-vote-cancel' });
    expect(view.pollVoteMessageId()).toBe('');
    expect(view.pollVoteAttachmentId()).toBe('');
    expect(updateChatMessage).not.toHaveBeenCalled();
  });

  it('moves only my vote, retains the other attachment and clears pending state on confirmation', async () => {
    const { view, updateChatMessage } = pollView();
    view.openPollVoteDialog(pollMessage, poll);
    view.selectPollOption(options[1]);
    view.onPollVoteActionSelect({ id: 'poll-vote-submit' });
    const [pending] = view.replaceExistingChatMessage.mock.calls[0];
    expect(pending.deliveryState).toBe('pending');
    expect(pending.attachments[1]).toEqual(image);
    expect(parsePollState(pending.attachments[0]).options).toMatchObject([
      { votes: [{ userId: 'other', name: 'Sam' }] },
      { votes: [{ userId: 'me', initials: 'AM' }] }
    ]);
    expect(parsePollState(poll).options[0].votes).toHaveLength(2);
    expect(updateChatMessage).toHaveBeenCalledWith(expect.objectContaining({ id: 'room' }), 'message', {
      attachments: pending.attachments
    });
    expect(view.schedulePendingMessageTimeout).toHaveBeenCalledWith('message');
    expect(view.pollVoteMessageId()).toBe('');
    await Promise.resolve();
    expect(view.clearPendingMessageTimeout).toHaveBeenCalledWith('message');
    expect(view.clearPendingMessageState).toHaveBeenCalledWith('message');
  });

  it.each(['resolve', 'reject'])(
    'ignores a stale %s while a replacement vote is pending',
    async outcome => {
      const { view, updateChatMessage } = pollView();
      let finish!: () => void;
      const earlier = new Promise<boolean>((resolve, reject) => {
        finish = () => (outcome === 'resolve' ? resolve(true) : reject(new Error('offline')));
      });
      let confirm!: (value: boolean) => void;
      const latest = new Promise<boolean>(resolve => {
        confirm = resolve;
      });
      updateChatMessage.mockReturnValueOnce(earlier).mockReturnValueOnce(latest);
      view.openPollVoteDialog(pollMessage, poll);
      view.selectPollOption(options[1]);
      view.submitPollVote();
      const [pending] = view.replaceExistingChatMessage.mock.calls[0];
      view.openPollVoteDialog(pending, pending.attachments[0]);
      view.selectPollOption(options[0]);
      view.submitPollVote();
      finish();
      await earlier.catch(() => undefined);
      expect(view.clearPendingMessageState).not.toHaveBeenCalled();
      confirm(true);
      await latest;
      expect(view.clearPendingMessageState).toHaveBeenCalledExactlyOnceWith('message');
    }
  );

  it('keeps an unconfirmed vote pending for the normal message timeout', async () => {
    const { view, updateChatMessage } = pollView();
    view.openPollVoteDialog(pollMessage, poll);
    updateChatMessage.mockResolvedValueOnce(null);
    view.submitPollVote();
    expect(updateChatMessage).not.toHaveBeenCalled();
    view.selectPollOption(options[1]);
    view.submitPollVote();
    await Promise.resolve();
    expect(view.schedulePendingMessageTimeout).toHaveBeenCalledWith('message');
    expect(view.clearPendingMessageState).not.toHaveBeenCalled();
  });
});
