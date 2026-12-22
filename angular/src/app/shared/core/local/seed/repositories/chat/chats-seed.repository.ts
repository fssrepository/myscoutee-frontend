import { UiDateUtils } from '@fssrepository/myscoutee-components';
import { CHAT_MESSAGES_TABLE_NAME, CHATS_TABLE_NAME } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/chat/chat.entity';
import type { ChatMessageRecord, ChatRecord, ChatThreadRecord } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/chat/chat.entity';
import { USERS_TABLE_NAME } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/accounts/user.entity';
import { type UserChatCountersRecord } from '../../../source/entity/accounts/workspace-user.entity';
import { Injectable, inject } from '@angular/core';

import { AppUtils } from '@fssrepository/myscoutee-base/app/shared/core/base/app-utils';
import type { WorkspaceMemorySchema } from '../../../common/workspace-memory.schema';
import { EventChatMessageMapper, EventChatThreadMapper } from '../../../source/mappers';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import type { ChatMessageDto, ChatReadAvatar } from '@fssrepository/myscoutee-base/app/shared/core/contracts/chat/chat.interface';

import type { ActivityEventRecord } from '../../../../contracts/common/activity.interface';

import { SeedChatsBuilder } from '../../builders';
import type { SeedChatRecordCollection } from '../../builders/chat/chats-seed.builder';

@Injectable({
  providedIn: 'root'
})
export class SeedChatsRepository {
  private readonly memoryDb = inject(WorkspaceLocalMemoryDb);
  private initialized = false;
  private seedRecords: SeedChatRecordCollection | null = null;

  seedDefaults(): void {
    if (this.initialized) {
      return;
    }
    const records = SeedChatsBuilder.buildSeedRecordCollection();
    this.seedRecords = this.cloneSeedRecords(records);
    const missing = this.onlyMissingThreads(records);
    this.memoryDb.write(currentState => ({
      ...currentState,
      [CHATS_TABLE_NAME]: this.mergeChatTable(currentState[CHATS_TABLE_NAME], missing.chats),
      [CHAT_MESSAGES_TABLE_NAME]: this.mergeChatMessagesTable(currentState[CHAT_MESSAGES_TABLE_NAME], missing.chatMessages)
    }));
    this.initialized = true;
  }

  seedContextualRecordsForUser(userId: string, eventRecords: readonly ActivityEventRecord[]): boolean {
    this.seedDefaults();
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return false;
    }
    const seeded = this.onlyMissingThreads(SeedChatsBuilder.buildContextualRecordCollectionForUser(normalizedUserId, eventRecords));
    if (seeded.chats.ids.length === 0) {
      return false;
    }
    this.mergeSeedRecords(seeded);
    this.memoryDb.write(currentState => ({
      ...currentState,
      [CHATS_TABLE_NAME]: this.mergeChatTable(currentState[CHATS_TABLE_NAME], seeded.chats),
      [CHAT_MESSAGES_TABLE_NAME]: this.mergeChatMessagesTable(currentState[CHAT_MESSAGES_TABLE_NAME], seeded.chatMessages)
    }));
    return true;
  }

  seedChatMessages(chat: ChatRecord & { ownerUserId?: string }, messages: readonly ChatMessageDto[]): void {
    const ownerUserId = `${chat.ownerUserId ?? ''}`.trim();
    const chatId = `${chat.id ?? ''}`.trim();
    if (!ownerUserId || !chatId || messages.length === 0) {
      return;
    }
    const normalizedMessages = this.applySeedUnreadState(chat, ownerUserId, messages);
    const unread = this.countUnreadMessages(normalizedMessages, ownerUserId);
    const messageRecords = normalizedMessages.map(message => EventChatMessageMapper.toRecord(ownerUserId, chatId, message));
    const latest = [...normalizedMessages].sort((left, right) =>
      UiDateUtils.toSortableDate(right.sentAtIso) - UiDateUtils.toSortableDate(left.sentAtIso)
      || `${right.id ?? ''}`.localeCompare(`${left.id ?? ''}`)
    )[0] ?? null;
    const recordKey = EventChatThreadMapper.buildRecordKey(ownerUserId, chatId);
    const chatRecord: ChatThreadRecord = {
      ...chat,
      id: chatId,
      memberIds: [...(chat.memberIds ?? [])],
      unread,
      lastMessage: latest ? (latest.text || EventChatMessageMapper.attachmentSummary(latest) || chat.lastMessage) : chat.lastMessage,
      lastSenderId: latest?.senderAvatar.id ?? chat.lastSenderId,
      dateIso: latest?.sentAtIso ?? chat.dateIso,
      ownerUserId
    };
    const records: SeedChatRecordCollection = {
      chats: {
        byId: {
          [recordKey]: chatRecord
        },
        ids: [recordKey]
      },
      chatMessages: {
        byId: Object.fromEntries(messageRecords.map(message => [message.recordId, message])),
        ids: messageRecords.map(message => message.recordId),
        idsByChatKey: {
          [EventChatMessageMapper.chatKey(ownerUserId, chatId)]: messageRecords.map(message => message.recordId)
        }
      }
    };
    this.mergeSeedRecords(records);
    this.memoryDb.write(currentState => ({
      ...currentState,
      [CHATS_TABLE_NAME]: this.mergeChatTable(currentState[CHATS_TABLE_NAME], records.chats),
      [CHAT_MESSAGES_TABLE_NAME]: this.mergeChatMessagesTable(currentState[CHAT_MESSAGES_TABLE_NAME], records.chatMessages)
    }));
  }

  private applySeedUnreadState(
    chat: ChatRecord,
    ownerUserId: string,
    messages: readonly ChatMessageDto[]
  ): ChatMessageDto[] {
    const unreadTarget = Math.max(0, Math.trunc(Number(chat.unread) || 0));
    const incomingIndexes = messages
      .map((message, index) => ({ message, index }))
      .filter(entry => !entry.message.mine && `${entry.message.senderAvatar?.id ?? ''}`.trim() !== ownerUserId)
      .sort((left, right) =>
        UiDateUtils.toSortableDate(right.message.sentAtIso) - UiDateUtils.toSortableDate(left.message.sentAtIso)
        || `${right.message.id ?? ''}`.localeCompare(`${left.message.id ?? ''}`)
      )
      .map(entry => entry.index);
    const unreadIndexes = new Set(incomingIndexes.slice(0, unreadTarget));
    const reader = this.seedReader(ownerUserId, messages);
    return messages.map((message, index) => {
      if (message.mine || `${message.senderAvatar?.id ?? ''}`.trim() === ownerUserId) {
        return message;
      }
      return unreadIndexes.has(index)
        ? this.withoutMessageReader(message, ownerUserId)
        : this.withMessageReader(message, reader);
    });
  }

  private seedReader(ownerUserId: string, messages: readonly ChatMessageDto[]): ChatReadAvatar {
    const avatar = messages
      .map(message => message.senderAvatar)
      .find(candidate => `${candidate?.id ?? ''}`.trim() === ownerUserId)
      ?? messages
        .flatMap(message => message.readBy ?? [])
        .find(candidate => `${candidate?.id ?? ''}`.trim() === ownerUserId)
      ?? null;
    return {
      id: ownerUserId,
      initials: `${avatar?.initials ?? ''}`.trim() || AppUtils.initialsFromText(ownerUserId),
      gender: avatar?.gender ?? 'man',
      imageUrl: avatar?.imageUrl ?? null
    };
  }

  private withoutMessageReader(message: ChatMessageDto, ownerUserId: string): ChatMessageDto {
    const readBy = (message.readBy ?? []).filter(reader => `${reader.id ?? ''}`.trim() !== ownerUserId);
    return readBy.length === (message.readBy ?? []).length
      ? message
      : {
          ...message,
          readBy
        };
  }

  private withMessageReader(message: ChatMessageDto, reader: ChatReadAvatar): ChatMessageDto {
    if ((message.readBy ?? []).some(entry => `${entry.id ?? ''}`.trim() === reader.id)) {
      return message;
    }
    return {
      ...message,
      readBy: [...(message.readBy ?? []), reader]
    };
  }

  private countUnreadMessages(messages: readonly ChatMessageDto[], ownerUserId: string): number {
    return messages.filter(message =>
      !message.mine
      && `${message.senderAvatar?.id ?? ''}`.trim() !== ownerUserId
      && !(message.readBy ?? []).some(reader => `${reader.id ?? ''}`.trim() === ownerUserId)
    ).length;
  }

  queryChatItemById(userId: string, chatId: string): ChatThreadRecord | null {
    const normalizedUserId = `${userId ?? ''}`.trim();
    const normalizedChatId = `${chatId ?? ''}`.trim();
    if (!normalizedUserId || !normalizedChatId) {
      return null;
    }
    const record = this.seedRecords?.chats.byId[EventChatThreadMapper.buildRecordKey(normalizedUserId, normalizedChatId)];
    return record ? EventChatThreadMapper.cloneRecord(record) : null;
  }

  queryChatMessagesPage(chat: ChatRecord, page: number, pageSize: number): ChatMessageDto[] {
    const ownerUserId = typeof (chat as { ownerUserId?: unknown }).ownerUserId === 'string'
      ? `${(chat as { ownerUserId?: string }).ownerUserId ?? ''}`.trim()
      : '';
    const sourceId = `${chat.id ?? ''}`.trim();
    if (!ownerUserId || !sourceId || !this.seedRecords) {
      return [];
    }
    const record = this.seedRecords.chats.byId[EventChatThreadMapper.buildRecordKey(ownerUserId, sourceId)];
    if (!record) {
      return [];
    }
    const normalizedPage = Math.max(0, Math.trunc(Number(page) || 0));
    const normalizedPageSize = Math.max(1, Math.trunc(Number(pageSize) || 20));
    const start = normalizedPage * normalizedPageSize;
    const chatKey = EventChatMessageMapper.chatKey(ownerUserId, sourceId);
    const snapshot = this.seedRecords.chatMessages;
    const orderedIds = snapshot.idsByChatKey[chatKey] ?? [];
    const pageRecords = orderedIds
      .slice()
      .reverse()
      .slice(start, start + normalizedPageSize)
      .map(id => snapshot.byId[id])
      .filter((message): message is ChatMessageRecord => Boolean(message));
    return EventChatMessageMapper.toDtoList(pageRecords);
  }

  private mergeSeedRecords(records: SeedChatRecordCollection): void {
    const current = this.seedRecords ?? {
      chats: { byId: {}, ids: [] },
      chatMessages: { byId: {}, ids: [], idsByChatKey: {} }
    };
    this.seedRecords = {
      chats: this.mergeChatTable(current.chats, records.chats),
      chatMessages: this.mergeChatMessagesTable(current.chatMessages, records.chatMessages)
    };
  }

  private mergeChatTable(
    current: WorkspaceMemorySchema[typeof CHATS_TABLE_NAME],
    incoming: WorkspaceMemorySchema[typeof CHATS_TABLE_NAME]
  ): WorkspaceMemorySchema[typeof CHATS_TABLE_NAME] {
    const byId = { ...current.byId };
    const ids = [...current.ids];
    for (const id of incoming.ids) {
      const record = incoming.byId[id];
      if (!record) {
        continue;
      }
      byId[id] = EventChatThreadMapper.cloneRecord(record);
      if (!ids.includes(id)) {
        ids.push(id);
      }
    }
    return { byId, ids };
  }

  // Seed only absent threads. Reopening a demo must retain sent messages and read receipts.
  private onlyMissingThreads(records: SeedChatRecordCollection): SeedChatRecordCollection {
    const existing = this.memoryDb.read()[CHATS_TABLE_NAME].byId;
    const ids = records.chats.ids.filter(id => !existing[id]);
    const keys = ids.map(id => {
      const chat = records.chats.byId[id];
      return EventChatMessageMapper.chatKey(chat.ownerUserId, chat.id);
    });
    const messageIds = keys.flatMap(key => records.chatMessages.idsByChatKey[key] ?? []);
    return {
      chats: { ids, byId: Object.fromEntries(ids.map(id => [id, records.chats.byId[id]])) },
      chatMessages: {
        ids: messageIds,
        byId: Object.fromEntries(messageIds.map(id => [id, records.chatMessages.byId[id]])),
        idsByChatKey: Object.fromEntries(keys.map(key => [key, records.chatMessages.idsByChatKey[key] ?? []]))
      }
    };
  }

  // Initialize the persisted projection from the actual seeded threads, once at bootstrap.
  // Runtime send/read operations continue to update it through the existing repository deltas.
  stampStoredChatCountersForUsers(userIds: readonly string[]): boolean {
    const state = this.memoryDb.read();
    const byUser = new Map<string, Required<Omit<UserChatCountersRecord, 'supportCases'>>>(userIds.map(id => [id, {
      all: 0, event: 0, subEvent: 0, group: 0, service: 0, contacts: 0, groupSupport: 0, appSupport: 0, campaign: 0, cases: 0
    }]));
    for (const id of state[CHATS_TABLE_NAME].ids) {
      const chat = state[CHATS_TABLE_NAME].byId[id];
      const counters = chat && byUser.get(chat.ownerUserId);
      if (counters) this.addChatUnread(counters, chat, 1);
    }
    const users = state[USERS_TABLE_NAME];
    const byId = { ...users.byId };
    let changed = false;
    for (const [id, counters] of byUser) {
      const user = users.byId[id];
      if (!user || (user.activities.chats === counters.all
        && Object.entries(counters).every(([key, value]) =>
          user.activities.chat?.[key as keyof UserChatCountersRecord] === value))) continue;
      byId[id] = { ...user, activities: { ...user.activities, chats: counters.all, chat: { ...user.activities.chat, ...counters } } };
      changed = true;
    }
    if (changed) this.memoryDb.write(current => ({ ...current, [USERS_TABLE_NAME]: { ...users, byId } }));
    return changed;
  }

  private addChatUnread(
    counters: Required<Omit<UserChatCountersRecord, 'supportCases'>>,
    chat: ChatThreadRecord,
    direction: -1 | 1
  ): void {
    const delta = direction * Math.max(0, Math.trunc(Number(chat.unread) || 0));
    counters.all = Math.max(0, counters.all + delta);
    const key = EventChatThreadMapper.counterKey(chat.channelType);
    if (key) {
      counters[key] = Math.max(0, counters[key] + delta);
    }
  }

  private mergeChatMessagesTable(
    current: WorkspaceMemorySchema[typeof CHAT_MESSAGES_TABLE_NAME],
    incoming: WorkspaceMemorySchema[typeof CHAT_MESSAGES_TABLE_NAME]
  ): WorkspaceMemorySchema[typeof CHAT_MESSAGES_TABLE_NAME] {
    let next = current;
    for (const id of incoming.ids) {
      const record = incoming.byId[id];
      if (record) {
        next = EventChatMessageMapper.upsertMessageRecord(next, record);
      }
    }
    return next;
  }

  private cloneSeedRecords(records: SeedChatRecordCollection): SeedChatRecordCollection {
    return {
      chats: this.mergeChatTable({ byId: {}, ids: [] }, records.chats),
      chatMessages: this.mergeChatMessagesTable({ byId: {}, ids: [], idsByChatKey: {} }, records.chatMessages)
    };
  }
}
