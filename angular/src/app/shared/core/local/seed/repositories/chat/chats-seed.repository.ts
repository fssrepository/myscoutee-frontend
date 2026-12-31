import { CHAT_MESSAGES_TABLE_NAME, CHATS_TABLE_NAME } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/chat/chat.entity';
import type { ChatMessageAvatarRecord, ChatMessageRecord, ChatRecord, ChatThreadRecord } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/chat/chat.entity';
import { USERS_TABLE_NAME } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/accounts/user.entity';
import { type UserChatCountersRecord } from '../../../source/entity/accounts/workspace-user.entity';
import { Injectable, inject } from '@angular/core';

import { AppUtils } from '@fssrepository/myscoutee-base/app/shared/core/base/app-utils';
import type { WorkspaceMemorySchema } from '../../../common/workspace-memory.schema';
import { EventChatMessageMapper, EventChatThreadMapper } from '../../../source/mappers';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import type { ChatMessageDto } from '@fssrepository/myscoutee-base/app/shared/core/contracts/chat/chat.interface';

import type { ActivityEventRecord } from '../../../../contracts/common/activity.interface';

import { SeedChatsBuilder } from '../../builders';
import type { SeedChatRecordCollection } from '../../builders/chat/chats-seed.builder';

@Injectable({
  providedIn: 'root'
})
export class SeedChatsRepository {
  private readonly memoryDb = inject(WorkspaceLocalMemoryDb);
  private initialized = false;
  // Admin moderation uses the original transcript even after the demo user edits the live conversation.
  private seedRecords: SeedChatRecordCollection | null = null;

  seedDefaults(): void {
    if (this.initialized) {
      return;
    }
    const records = SeedChatsBuilder.buildSeedRecordCollection();
    this.seedRecords = records;
    const missing = this.onlyMissingThreads(records);
    if (missing.chats.ids.length) this.writeThreads(missing);
    this.initialized = true;
  }

  seedContextualRecordsForUser(userId: string, eventRecords: readonly ActivityEventRecord[]): boolean {
    this.seedDefaults();
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return false;
    }
    const seeded = SeedChatsBuilder.buildContextualRecordCollectionForUser(
      normalizedUserId, eventRecords, this.memoryDb.read()[CHATS_TABLE_NAME].byId
    );
    if (seeded.chats.ids.length === 0) {
      return false;
    }
    this.mergeSeedRecords(seeded);
    this.writeThreads(seeded);
    return true;
  }

  seedChatMessages(chat: ChatRecord & { ownerUserId?: string }, messages: readonly ChatMessageDto[]): void {
    const ownerUserId = `${chat.ownerUserId ?? ''}`.trim();
    const chatId = `${chat.id ?? ''}`.trim();
    if (!ownerUserId || !chatId || messages.length === 0) {
      return;
    }
    const messageRecords = messages.map(message => EventChatMessageMapper.toRecord(ownerUserId, chatId, message));
    const ordered = [...messageRecords].sort(EventChatMessageMapper.compareMessageRecordsAsc);
    const unread = SeedChatsBuilder.applySeedUnreadState(ordered, chat.unread, this.seedReader(ownerUserId, messageRecords));
    const latest = ordered[ordered.length - 1];
    const messageIds = messageRecords.map(message => message.recordId);
    const recordKey = EventChatThreadMapper.buildRecordKey(ownerUserId, chatId);
    const chatRecord: ChatThreadRecord = {
      ...chat,
      id: chatId,
      memberIds: [...(chat.memberIds ?? [])],
      unread,
      lastMessage: latest.bodyText || EventChatMessageMapper.attachmentSummary(EventChatMessageMapper.toDto(latest)) || chat.lastMessage,
      lastSenderId: latest.senderAvatar.userId,
      dateIso: latest.sentAtIso,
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
        ids: messageIds,
        idsByChatKey: {
          [EventChatMessageMapper.chatKey(ownerUserId, chatId)]: messageIds
        }
      }
    };
    this.mergeSeedRecords(records);
    this.writeThreads(records);
  }

  private writeThreads(records: SeedChatRecordCollection): void {
    this.memoryDb.write(currentState => ({
      ...currentState,
      [CHATS_TABLE_NAME]: this.mergeChatTable(currentState[CHATS_TABLE_NAME], records.chats),
      [CHAT_MESSAGES_TABLE_NAME]: this.mergeChatMessagesTable(currentState[CHAT_MESSAGES_TABLE_NAME], records.chatMessages)
    }));
  }

  private seedReader(ownerUserId: string, messages: readonly ChatMessageRecord[]): ChatMessageAvatarRecord {
    let avatar: ChatMessageAvatarRecord | undefined;
    for (const message of messages) {
      if (message.senderAvatar.userId === ownerUserId) {
        avatar = message.senderAvatar;
        break;
      }
      avatar ??= message.readBy.find(reader => reader.userId === ownerUserId);
    }
    return {
      userId: ownerUserId,
      initials: avatar?.initials || AppUtils.initialsFromText(ownerUserId),
      gender: avatar?.gender ?? 'man',
      imageUrl: avatar?.imageUrl ?? null
    };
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

  queryChatMessagesPage(chat: ChatRecord & { ownerUserId?: string }, page: number, pageSize: number): ChatMessageDto[] {
    const ownerUserId = chat.ownerUserId?.trim();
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
    const end = Math.max(0, orderedIds.length - start);
    const pageRecords = orderedIds
      .slice(Math.max(0, end - normalizedPageSize), end)
      .reverse()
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
      if (!byId[id]) ids.push(id);
      byId[id] = EventChatThreadMapper.cloneRecord(record);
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
      if (counters) this.addChatUnread(counters, chat);
    }
    const users = state[USERS_TABLE_NAME];
    let byId = users.byId;
    for (const [id, counters] of byUser) {
      const user = users.byId[id];
      if (!user || (user.activities.chats === counters.all
        && Object.entries(counters).every(([key, value]) =>
          user.activities.chat?.[key as keyof UserChatCountersRecord] === value))) continue;
      if (byId === users.byId) byId = { ...users.byId };
      byId[id] = { ...user, activities: { ...user.activities, chats: counters.all, chat: { ...user.activities.chat, ...counters } } };
    }
    const changed = byId !== users.byId;
    if (changed) this.memoryDb.write(current => ({ ...current, [USERS_TABLE_NAME]: { ...users, byId } }));
    return changed;
  }

  private addChatUnread(
    counters: Required<Omit<UserChatCountersRecord, 'supportCases'>>,
    chat: ChatThreadRecord
  ): void {
    const delta = Math.max(0, Math.trunc(Number(chat.unread) || 0));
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
    if (!incoming.ids.length) return current;
    const byId = { ...current.byId };
    const ids = [...current.ids];
    const idsByChatKey = { ...current.idsByChatKey };
    for (const id of incoming.ids) {
      if (!byId[id]) ids.push(id);
      byId[id] = incoming.byId[id];
    }
    for (const [key, additions] of Object.entries(incoming.idsByChatKey)) {
      const merged = new Set(idsByChatKey[key]);
      additions.forEach(id => merged.add(id));
      idsByChatKey[key] = Array.from(merged).sort((a, b) => EventChatMessageMapper.compareMessageRecordsAsc(byId[a], byId[b]));
    }
    return { byId, ids, idsByChatKey };
  }
}
