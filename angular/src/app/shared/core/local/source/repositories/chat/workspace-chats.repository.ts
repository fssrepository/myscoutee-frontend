import { ChatHistory } from '@fssrepository/myscoutee-base/app/shared/core/local/source/repositories/chat/chats.repository';
import { WORKSPACE_CHAT_CHANNELS } from '../../../../common/workspace-chat-counters';
import { UiDateUtils, type ListQuery } from '@fssrepository/myscoutee-components';
import {
  caseOfferChatParticipantIds,
  caseChatParticipantIds,
  COMMUNITY_CASES_TABLE_NAME,
  type CommunityCaseRecord
} from '../../entity/community/community-case.entity';
import { COMMUNITY_BASE_GROUP_ID } from '../../../../contracts/groups/group-type';
import { WorkspaceUsersRepository } from '../accounts/workspace-users.repository';
import { WorkspaceContactsRepository } from '../accounts/workspace-contacts.repository';
import { CHAT_MESSAGES_TABLE_NAME, CHATS_TABLE_NAME } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/chat/chat.entity';
import type { ChatMessageRecord } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/chat/chat.entity';
import type { ChatRecord, ChatThreadRecord } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/chat/chat.entity';
import { USERS_TABLE_NAME } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/accounts/user.entity';
import { Injectable, inject } from '@angular/core';

import type * as ContractTypes from '../../../../contracts';
import { AppUtils } from '@fssrepository/myscoutee-base/app/shared/core/base/app-utils';
import type { WorkspaceMemorySchema } from '../../../common/workspace-memory.schema';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import { UserProfileState } from '../../../../common/user-profile-state';
import { EventChatMessageMapper, EventChatThreadMapper } from '../../mappers';
import type * as ActivityContracts from '../../../../contracts/common/activity.interface';

@Injectable({
  providedIn: 'root'
})
export class WorkspaceChatsRepository extends ChatHistory<WorkspaceMemorySchema> {
  protected override get messageMapper() { return EventChatMessageMapper; }

  protected override archivedNotice(text: string): string {
    return text.replace(/^.+ (joined the event|left the event|was (?:removed from|disqualified from|reinstated to) the (?:event|tournament group))\.$/, 'A member $1.');
  }

  protected override supportGroupId(userId: string): string | null {
    return this.memoryDb.read().users.byId[userId]?.workspaceGroupId ?? null;
  }

  protected override channelCounters(current: ContractTypes.UserChatCountersDto, key: string | null, delta: number) {
    const next: ContractTypes.UserChatCountersDto = super.channelCounters(current, key, delta);
    for (const channel of WORKSPACE_CHAT_CHANNELS) {
      next[channel] = this.normalizeCounter((current[channel] ?? 0) + (key === channel ? delta : 0));
    }
    return next;
  }

  protected readonly memoryDb = inject(WorkspaceLocalMemoryDb);
  protected readonly contacts = inject(WorkspaceContactsRepository);
  private readonly users = inject(WorkspaceUsersRepository);

  override setPersonalBlock(actor: string, target: string, block: boolean): void {
    super.setPersonalBlock(actor, target, block);
    this.contacts.refreshContactCounts(actor, target);
  }

  queryChatItemById(userId: string, chatId: string, includeArchived = false): ChatThreadRecord | null {
    const normalizedUserId = `${userId ?? ''}`.trim();
    const normalizedChatId = `${chatId ?? ''}`.trim();
    if (!normalizedUserId || !normalizedChatId) {
      return null;
    }
    const table = this.memoryDb.read()[CHATS_TABLE_NAME];
    const accountId = this.users.accountId(normalizedUserId);
    const contact = accountId !== normalizedUserId
      ? table.byId[EventChatThreadMapper.buildRecordKey(accountId, normalizedChatId)] : null;
    const record = contact?.channelType === 'contact' && contact.memberIds.includes(accountId)
      ? contact : table.byId[EventChatThreadMapper.buildRecordKey(normalizedUserId, normalizedChatId)];
    return record && !this.isHiddenChat(record, includeArchived) && this.hasCaseChatAccess(record, normalizedUserId) ? this.visibleChat(record) : null;
  }

  queryChatMessage(chat: ChatThreadRecord, messageId: string): ChatMessageRecord | null {
    const record = this.resolveChatRecord(chat, { createServiceChat: false });
    return record ? this.findMessageRecord(this.memoryDb.read()[CHAT_MESSAGES_TABLE_NAME], record, messageId) : null;
  }

  syncCaseChat(c: CommunityCaseRecord): void {
    const threads = [{ id: `c-case-${c.id}`, caseOfferId: undefined as string | undefined, title: c.title, accounts: caseChatParticipantIds(c) },
      ...c.offers.map(offer => ({ id: `c-case-offer-${c.id}-${offer.id}`, caseOfferId: offer.id,
        title: `${c.title} · ${offer.amount} ${offer.currency}`, accounts: caseOfferChatParticipantIds(c, offer.id) }))];
    for (const thread of threads) {
      const members = thread.accounts.map(id => `group:${COMMUNITY_BASE_GROUP_ID}:${id}`).filter(id => !!this.users.queryUserById(id));
      this.writeContactChat(thread.id, members, { id: thread.id, channelType: 'case', serviceContext: 'case',
        caseOfferId: thread.caseOfferId, title: thread.title, avatar: 'C', ownerId: c.id, memberIds: members, unread: 0, lastMessage: '', lastSenderId: '' });
    }
  }

  private hasCaseChatAccess(chat: ChatRecord, profileId: string): boolean {
    if (chat.channelType !== 'case') return true;
    const state = this.memoryDb.read(), profile = state[USERS_TABLE_NAME].byId[profileId];
    const c = state[COMMUNITY_CASES_TABLE_NAME].byId[chat.ownerId ?? ''];
    return !!c && profile?.workspaceGroupId === COMMUNITY_BASE_GROUP_ID
      && (chat.caseOfferId ? caseOfferChatParticipantIds(c, chat.caseOfferId) : caseChatParticipantIds(c)).includes(profile.accountUserId ?? profile.id);
  }

  ensureContactChat(actorId: string, targetUserId: string): ChatThreadRecord {
    actorId = this.users.accountId(actorId);
    const targetId = targetUserId.trim();
    const id = this.contacts.ensureApprovedChat(actorId, targetId);
    return this.queryChatItemById(actorId, id)!;
  }

  addContactChatMembers(actorId: string, chatId: string, userIds: readonly string[]): ChatThreadRecord {
    actorId = this.users.accountId(actorId);
    const chat = this.queryChatItemById(actorId, chatId);
    if (!chat || chat.channelType !== 'contact' || !chat.memberIds.includes(actorId)) throw new Error('Chat unavailable');
    const added = [...new Set(userIds.map(id => id.trim()))]
      .filter(id => !chat.memberIds.includes(id) && !chat.pendingMemberIds?.includes(id));
    if (!added.length) return chat;
    this.contacts.requestRoomMembers(actorId, chat.id, added);
    return this.queryChatItemById(actorId, chat.id)!;
  }

  private writeContactChat(id: string, memberIds: string[], resource?: ChatRecord): void {
    this.memoryDb.write(state => {
      const table = state[CHATS_TABLE_NAME];
      const byId = { ...table.byId }; const ids = new Set(table.ids);
      let messages = state[CHAT_MESSAGES_TABLE_NAME];
      const existing = table.ids.map(key => table.byId[key]).find(chat => chat.id === id);
      const participants = [...new Set(resource ? memberIds : [...(existing?.memberIds ?? []), ...memberIds])];
      let users = state[USERS_TABLE_NAME];
      if (resource) for (const key of table.ids) {
        const prior = byId[key];
        if (prior.id === id && !participants.includes(prior.ownerUserId)) {
          const context = EventChatThreadMapper.counterKey(prior.channelType);
          if (context) users = this.applyStoredChatCounterDelta(users, prior.ownerUserId, context, -this.normalizeCounter(prior.unread));
          delete byId[key]; ids.delete(key);
        }
      }
      for (const ownerUserId of participants) {
        const key = EventChatThreadMapper.buildRecordKey(ownerUserId, id);
        const current = byId[key];
        const otherNames = participants.filter(userId => userId !== ownerUserId)
          .map(userId => state[USERS_TABLE_NAME].byId[userId]?.name ?? '').filter(Boolean).join(', ');
        byId[key] = {
          ...(current ?? { id, ownerUserId, avatar: AppUtils.initialsFromText(otherNames), title: otherNames,
            lastMessage: existing?.lastMessage ?? '', lastSenderId: existing?.lastSenderId ?? '', unread: 0,
            dateIso: existing?.dateIso ?? new Date().toISOString(), channelType: 'contact' as const }),
          ...(resource ? { channelType: resource.channelType, serviceContext: resource.serviceContext, ownerId: resource.ownerId, caseOfferId: resource.caseOfferId, title: resource.title, avatar: resource.avatar } : {}),
          memberIds: participants,
          revision: current && participants.length !== current.memberIds.length ? this.nextChatRevision(current.revision) : current?.revision ?? 1
        };
        if (!current && existing) {
          messages = EventChatMessageMapper.copyHistory(messages, existing.ownerUserId, ownerUserId, id);
        }
        ids.add(key);
      }
      return { ...state, [CHATS_TABLE_NAME]: { ...table, ids: [...ids], byId }, [CHAT_MESSAGES_TABLE_NAME]: messages, [USERS_TABLE_NAME]: users };
    });
  }

  ensureServiceChat(chat: ChatRecord & { ownerUserId?: string | null }): ChatThreadRecord | null {
    if (chat.channelType === 'campaign' || chat.channelType === 'case' || chat.channelType === 'groupSupport') {
      this.writeContactChat(chat.id, chat.memberIds, chat);
      return this.queryChatItemById(chat.ownerUserId ?? chat.memberIds[0], chat.id);
    }
    const record = this.resolveChatRecord(chat);
    if (!record) {
      return null;
    }
    const contextStartAtIso = `${chat.contextStartAtIso ?? ''}`.trim() || null;
    const contextEndAtIso = `${chat.contextEndAtIso ?? ''}`.trim() || null;
    if (
      (record.contextStartAtIso ?? null) === contextStartAtIso
      && (record.contextEndAtIso ?? null) === contextEndAtIso
    ) {
      return EventChatThreadMapper.cloneRecord(record);
    }
    const next: ChatThreadRecord = {
      ...record,
      contextStartAtIso,
      contextEndAtIso,
      revision: this.nextChatRevision(record.revision)
    };
    const recordKey = EventChatThreadMapper.buildRecordKey(record.ownerUserId, record.id);
    this.memoryDb.write(currentState => ({
      ...currentState,
      [CHATS_TABLE_NAME]: {
        ...currentState[CHATS_TABLE_NAME],
        byId: {
          ...currentState[CHATS_TABLE_NAME].byId,
          [recordKey]: next
        }
      }
    }));
    return EventChatThreadMapper.cloneRecord(next);
  }

  syncPublishedMainEventChat(
    event: ActivityContracts.ActivityEventRecord,
    viewerUserId?: string | null
  ): boolean {
    return this.syncMainEventChat(event, true, viewerUserId);
  }

  leaveActivityRoom(owner: ActivityContracts.ActivityMemberOwnerRef, userId: string, now: string): void {
    const type = owner.ownerType;
    if (type !== 'group' && type !== 'subEvent') return;
    const table = this.memoryDb.read()[CHATS_TABLE_NAME];
    const channel = type === 'group' ? 'groupSubEvent' : 'optionalSubEvent';
    const key = table.ids.find(id => {
      const row = table.byId[id];
      return row.ownerUserId === userId && row.ownerId === owner.ownerId && row.channelType === channel && !row.archivedAtIso;
    });
    if (!key) return;
    const room = table.byId[key];
    this.memoryDb.write(state => ({
      ...state,
      [CHATS_TABLE_NAME]: this.departMember(table, room, now),
      [USERS_TABLE_NAME]: this.applyStoredChatCounterDelta(state[USERS_TABLE_NAME], userId, type, -room.unread)
    }));
  }

  joinActivityRooms(owners: readonly ActivityContracts.ActivityMemberOwnerRef[], userId: string): void {
    if (!owners.length) return;
    const keys = new Set(owners.map(owner =>
      `${owner.ownerType === 'group' ? 'groupSubEvent' : 'optionalSubEvent'}:${owner.ownerId}`));
    this.memoryDb.write(state => {
      const table = state[CHATS_TABLE_NAME];
      const byId = { ...table.byId };
      let messages = state[CHAT_MESSAGES_TABLE_NAME];
      const active = new Map<string, ChatThreadRecord[]>();
      const joining = new Set<string>();
      const ids = [...table.ids];
      for (const key of table.ids) {
        const row = table.byId[key];
        if (!keys.has(`${row.channelType}:${row.ownerId}`)) continue;
        if (row.ownerUserId === userId || !row.archivedAtIso) joining.add(row.id);
        if (!row.archivedAtIso) {
          if (!active.has(row.id)) active.set(row.id, []);
          active.get(row.id)!.push(row);
        }
      }
      for (const id of joining) {
        const key = EventChatThreadMapper.buildRecordKey(userId, id);
        const existing = table.byId[key];
        if (existing && !existing.archivedAtIso) continue;
        const peers = active.get(id) ?? [];
        const memberIds = [...peers.map(row => row.ownerUserId), userId];
        const latest = peers.reduce((a, b) => (a.dateIso ?? '') > (b.dateIso ?? '') ? a : b, peers[0]);
        if (!existing) ids.push(key);
        const room: ChatThreadRecord = existing ?? {
          id, ownerUserId: userId, unread: 0, memberIds, title: latest.title, avatar: latest.avatar,
          ownerId: latest.ownerId, channelType: latest.channelType, ownerStatus: latest.ownerStatus,
          eventId: latest.eventId, subEventId: latest.subEventId,
          contextStartAtIso: latest.contextStartAtIso, contextEndAtIso: latest.contextEndAtIso,
          ...this.restoredPreview(latest)
        };
        if (latest) messages = EventChatMessageMapper.copyHistory(messages, latest.ownerUserId, userId, room.id);
        for (const row of [...peers, room]) {
          byId[EventChatThreadMapper.buildRecordKey(row.ownerUserId, row.id)] = {
            ...row, memberIds, archivedAtIso: undefined, revision: this.nextChatRevision(row.revision),
            ...(row === room && latest ? this.restoredPreview(latest) : {})
          };
        }
      }
      return { ...state, [CHATS_TABLE_NAME]: { ids, byId }, [CHAT_MESSAGES_TABLE_NAME]: messages };
    });
  }

  private restoredPreview(latest: ChatThreadRecord) {
    return {
      lastMessage: latest.lastMessage, lastSenderId: latest.lastSenderId,
      lastSubjectUserId: latest.lastSubjectUserId, dateIso: latest.dateIso
    };
  }

  syncExistingEventChat(event: ActivityContracts.ActivityEventRecord): void {
    this.syncMainEventChat(event, false);
  }

  private syncMainEventChat(
    event: ActivityContracts.ActivityEventRecord,
    create: boolean,
    viewerUserId?: string | null
  ): boolean {
    const eventId = `${event?.id ?? ''}`.trim();
    const normalizedViewerUserId = `${viewerUserId ?? ''}`.trim();
    const participantUserIds = [...new Set([
      ...(event?.acceptedMemberUserIds ?? []),
      ...(event?.adminIds ?? [])
    ].map(userId => `${userId ?? ''}`.trim()).filter(Boolean))].sort(AppUtils.compareCodeUnits);
    if (!eventId) {
      throw new Error('A published local event chat requires an event id.');
    }

    const nowIso = new Date().toISOString();
    let viewerChatAdded = false;
    this.memoryDb.write(currentState => {
      const currentTable = currentState[CHATS_TABLE_NAME];
      const active: ChatThreadRecord[] = [];
      let latest: ChatThreadRecord | undefined;
      let existingChatId: string | undefined;
      for (const key of currentTable.ids) {
        const row = currentTable.byId[key];
        if (row?.channelType !== 'mainEvent' || row.ownerId !== eventId) continue;
        existingChatId = row.id;
        if (row.archivedAtIso) continue;
        active.push(row);
        if (!latest || (row.dateIso ?? '') > (latest.dateIso ?? '')) latest = row;
      }
      if (!create && !existingChatId) return currentState;
      const chatId = existingChatId ?? `c-context-main-${eventId}`;
      const nextById = { ...currentTable.byId };
      const nextIds = [...currentTable.ids];
      const members = new Set(participantUserIds);
      let messages = currentState[CHAT_MESSAGES_TABLE_NAME];
      let nextUsersTable = currentState[USERS_TABLE_NAME];
      for (const ownerUserId of participantUserIds) {
        const recordKey = EventChatThreadMapper.buildRecordKey(ownerUserId, chatId);
        const current = currentTable.byId[recordKey] ?? null;
        const returning = !!current?.archivedAtIso;
        if (latest && (!current || returning)) {
          messages = EventChatMessageMapper.copyHistory(messages, latest.ownerUserId, ownerUserId, chatId);
        }
        const contextWindowChanged = current != null && (
          (current.contextStartAtIso ?? null) !== (event.startAtIso || null)
          || (current.contextEndAtIso ?? null) !== (event.endAtIso || null)
        );
        const nextRecord: ChatThreadRecord = {
          ...(current ?? {
            id: chatId,
            ownerUserId,
            avatar: AppUtils.initialsFromText(event.title || 'Event'),
            title: event.title?.trim() || 'Event',
            lastMessage: '',
            lastSenderId: null,
            unread: 0
          }),
          id: chatId,
          ownerUserId,
          title: event.title?.trim() || current?.title || 'Event',
          memberIds: [...participantUserIds],
          archivedAtIso: undefined,
          unread: this.normalizeCounter(current?.unread ?? 0),
          dateIso: current?.dateIso ?? nowIso,
          ...(returning && latest ? this.restoredPreview(latest) : {}),
          contextStartAtIso: event.startAtIso || null,
          contextEndAtIso: event.endAtIso || null,
          channelType: 'mainEvent',
          ownerId: eventId,
          eventId,
          ownerStatus: 'A',
          revision: contextWindowChanged || returning
            ? this.nextChatRevision(current?.revision)
            : Math.max(1, Math.trunc(Number(current?.revision) || 1))
        };
        nextById[recordKey] = nextRecord;
        if (!current) nextIds.push(recordKey);
        if ((!current || returning) && ownerUserId === normalizedViewerUserId) viewerChatAdded = true;
      }
      for (const current of active) {
        const ownerUserId = current.ownerUserId;
        if (members.has(ownerUserId)) continue;
        const recordKey = EventChatThreadMapper.buildRecordKey(ownerUserId, chatId);
        const unreadDelta = -this.normalizeCounter(current.unread);
        nextById[recordKey] = this.archiveMember(current, nowIso);
        if (ownerUserId && unreadDelta !== 0) {
          nextUsersTable = this.applyStoredChatCounterDelta(
            nextUsersTable,
            ownerUserId,
            'event',
            unreadDelta
          );
        }
      }
      return {
        ...currentState,
        [CHATS_TABLE_NAME]: {
          byId: nextById,
          ids: nextIds
        },
        [CHAT_MESSAGES_TABLE_NAME]: messages,
        [USERS_TABLE_NAME]: nextUsersTable
      };
    });
    return viewerChatAdded;
  }

  appendEventSystemMessage(
    eventId: string,
    subjectUserId: string,
    text: string,
    messageKind: string,
    sentAtIso: string
  ): number {
    const normalizedEventId = eventId.trim();
    const normalizedText = text.trim();
    const normalizedKind = messageKind.trim();
    const normalizedSentAtIso = sentAtIso.trim();
    if (!normalizedEventId || !normalizedText || !normalizedKind || !normalizedSentAtIso) {
      return 0;
    }
    const messageId = `${normalizedKind}:${normalizedEventId}:${normalizedSentAtIso}`;
    const sentAt = new Date(normalizedSentAtIso);
    const time = Number.isFinite(sentAt.getTime())
      ? sentAt.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
      : '';
    let appended = 0;
    this.memoryDb.write(currentState => {
      const currentChatsTable = currentState[CHATS_TABLE_NAME];
      const nextChatsById = { ...currentChatsTable.byId };
      let nextMessagesTable = currentState[CHAT_MESSAGES_TABLE_NAME];
      let nextUsersTable = currentState[USERS_TABLE_NAME];
      for (const recordKey of currentChatsTable.ids) {
        const current = currentChatsTable.byId[recordKey];
        if (
          current?.channelType !== 'mainEvent' || current.archivedAtIso
          || `${current.ownerId ?? ''}`.trim() !== normalizedEventId
        ) {
          continue;
        }
        const chatKey = EventChatMessageMapper.chatKey(current.ownerUserId, current.id);
        const alreadyStored = (nextMessagesTable.idsByChatKey[chatKey] ?? [])
          .some(id => nextMessagesTable.byId[id]?.messageId === messageId);
        if (alreadyStored) {
          continue;
        }
        const storedMessage = this.withAppendTimeline({
          id: messageId,
          sender: 'System',
          senderAvatar: {
            id: 'system',
            initials: 'SYS',
            gender: 'system'
          },
          text: normalizedText,
          time,
          sentAtIso: normalizedSentAtIso,
          mine: false,
          readBy: []
        }, current, nextMessagesTable);
        const messageRecord = EventChatMessageMapper.toRecord(
          current.ownerUserId,
          current.id,
          storedMessage
        );
        messageRecord.subjectUserId = subjectUserId;
        nextMessagesTable = EventChatMessageMapper.upsertMessageRecord(nextMessagesTable, messageRecord);
        nextChatsById[recordKey] = {
          ...current,
          lastSubjectUserId: subjectUserId,
          lastMessage: storedMessage.text,
          lastSenderId: storedMessage.senderAvatar.id,
          dateIso: storedMessage.sentAtIso,
          unread: this.normalizeCounter(current.unread) + 1,
          revision: this.nextChatRevision(current.revision)
        };
        nextUsersTable = this.applyStoredChatCounterDelta(
          nextUsersTable,
          current.ownerUserId,
          'event',
          1
        );
        appended += 1;
      }
      return appended === 0
        ? currentState
        : {
            ...currentState,
            [CHATS_TABLE_NAME]: {
              ...currentChatsTable,
              byId: nextChatsById
            },
            [CHAT_MESSAGES_TABLE_NAME]: nextMessagesTable,
            [USERS_TABLE_NAME]: nextUsersTable
          };
    });
    return appended;
  }

  updateEventChatOwnerStatus(
    eventId: string,
    ownerStatus: ActivityContracts.ActivityEventStatus
  ): number {
    const normalizedEventId = `${eventId ?? ''}`.trim();
    if (!normalizedEventId) {
      return 0;
    }
    let changed = 0;
    this.memoryDb.write(currentState => {
      const currentTable = currentState[CHATS_TABLE_NAME];
      const nextById = { ...currentTable.byId };
      for (const recordKey of currentTable.ids) {
        const current = currentTable.byId[recordKey];
        if (`${current?.eventId ?? ''}`.trim() !== normalizedEventId || current.archivedAtIso || current.ownerStatus === ownerStatus) {
          continue;
        }
        nextById[recordKey] = {
          ...current,
          memberIds: [...(current.memberIds ?? [])],
          ownerStatus,
          revision: this.nextChatRevision(current.revision)
        };
        changed += 1;
      }
      return changed === 0
        ? currentState
        : {
            ...currentState,
            [CHATS_TABLE_NAME]: {
              ...currentTable,
              byId: nextById
            }
          };
    });
    return changed;
  }

  queryChatMembers(chat: ChatThreadRecord): ActivityContracts.ActivityMemberDTO[] {
    return [...new Set(chat.memberIds)].map((userId, index) => this.toChatMemberEntry(chat.id, userId, index));
  }

  queryChatMembersPage(
    chat: ChatThreadRecord,
    query: ListQuery
  ): ActivityContracts.ActivityMembersPageResultDTO {
    const userIds = [...new Set(chat.memberIds)].sort((left, right) => left.localeCompare(right));
    const pageSize = Math.max(1, Math.trunc(Number(query.pageSize) || 16));
    const cursorOffset = Number.parseInt(`${query.cursor ?? ''}`, 10);
    const startIndex = Number.isFinite(cursorOffset)
      ? Math.max(0, cursorOffset)
      : Math.max(0, Math.trunc(Number(query.page) || 0)) * pageSize;
    const endIndex = Math.min(userIds.length, startIndex + pageSize);
    return {
      items: userIds
        .slice(startIndex, endIndex)
        .map((userId, index) => this.toChatMemberEntry(chat.id, userId, startIndex + index)),
      total: userIds.length,
      nextCursor: endIndex < userIds.length ? `${endIndex}` : null
    };
  }

  private withSupportCaseCounters(state: WorkspaceMemorySchema): WorkspaceMemorySchema {
    const byBase = new Map<string, Map<string, ContractTypes.SupportCaseStatus>>();
    for (const chat of Object.values(state.chats.byId)) {
      if (!this.isSupportCaseRecord(chat) || !chat.supportCase) continue;
      const base = chat.supportBaseGroupId ?? '';
      const cases = byBase.get(base) ?? new Map<string, ContractTypes.SupportCaseStatus>();
      cases.set(chat.id, chat.supportCase.status); byBase.set(base, cases);
    }
    const byId = { ...state.users.byId };
    for (const user of Object.values(byId)) {
      if (!user.admin) continue;
      const counters = { pending: 0, warned: 0, picked: 0, solved: 0, blocked: 0, all: 0 };
      for (const status of byBase.get(user.workspaceGroupId ?? '')?.values() ?? []) {
        counters[status]++; counters.all++;
      }
      byId[user.id] = { ...user, activities: { ...user.activities, chat: { ...user.activities?.chat, supportCases: counters } } };
    }
    return { ...state, users: { ...state.users, byId } };
  }

  queryChatSharedMessages(chat: ChatRecord, kind: 'event' | 'asset'): ContractTypes.ChatMessageDto[] {
    const record = this.resolveChatRecord(chat, { createServiceChat: false });
    if (!record) return [];
    const snapshot = this.memoryDb.read()[CHAT_MESSAGES_TABLE_NAME];
    const key = EventChatMessageMapper.chatKey(record.ownerUserId, record.id);
    const records = (snapshot.idsByChatKey[key] ?? []).map(id => snapshot.byId[id])
      .filter((message): message is ChatMessageRecord => Boolean(message)
        && (message.senderAvatar.userId === record.ownerUserId || message.mine && message.senderAvatar.userId === 'self') && !message.deletedAtIso
        && message.attachments?.some(attachment => attachment.type === kind) === true);
    return EventChatMessageMapper.toDtoList(records);
  }

  upsertSupportChatMessage(chat: ChatThreadRecord, message: ContractTypes.ChatMessageDto, unreadForOwner: boolean): void {
    const sourceId = `${chat.id ?? ''}`.trim();
    const ownerUserId = `${chat.ownerUserId ?? ''}`.trim();
    if (!sourceId || !ownerUserId) {
      return;
    }
    const recordKey = EventChatThreadMapper.buildRecordKey(ownerUserId, sourceId);
    const messageRecord = EventChatMessageMapper.toRecord(ownerUserId, sourceId, message);
    this.memoryDb.write(currentState => {
      const currentTable = currentState[CHATS_TABLE_NAME];
      const currentMessagesTable = currentState[CHAT_MESSAGES_TABLE_NAME];
      if (currentMessagesTable.byId[messageRecord.recordId]) return currentState;
      const existing = currentTable.byId[recordKey];
      if (existing?.archivedAtIso) return currentState;
      const nextRecord: ChatThreadRecord = {
        ...(existing ?? chat),
        ...chat,
        unread: unreadForOwner ? Math.max(1, (existing?.unread ?? 0) + 1) : 0,
        revision: this.nextChatRevision(existing?.revision ?? chat.revision)
      };
      const unreadDelta = this.normalizeCounter(nextRecord.unread) - this.normalizeCounter(existing?.unread);
      const currentUsersTable = currentState[USERS_TABLE_NAME];
      const currentUser = currentUsersTable.byId[ownerUserId] ?? null;
      const currentChatCounters = currentUser?.activities?.chat ?? {};
      const chatCounterKey = EventChatThreadMapper.counterKey(chat.channelType);
      const nextUsersTable = currentUser && unreadDelta !== 0
        ? {
            ...currentUsersTable,
            byId: {
              ...currentUsersTable.byId,
              [ownerUserId]: {
                ...currentUser,
                activities: {
                  ...currentUser.activities,
                  chats: this.normalizeCounter((currentUser.activities?.chats ?? 0) + unreadDelta),
                  chat: {
                    ...currentChatCounters,
                    all: this.normalizeCounter((currentChatCounters.all ?? currentUser.activities?.chats ?? 0) + unreadDelta),
                    event: this.normalizeCounter((currentChatCounters.event ?? 0) + (chatCounterKey === 'event' ? unreadDelta : 0)),
                    subEvent: this.normalizeCounter((currentChatCounters.subEvent ?? 0) + (chatCounterKey === 'subEvent' ? unreadDelta : 0)),
                    group: this.normalizeCounter((currentChatCounters.group ?? 0) + (chatCounterKey === 'group' ? unreadDelta : 0)),
                    service: this.normalizeCounter((currentChatCounters.service ?? 0) + (chatCounterKey === 'service' ? unreadDelta : 0)),
                    appSupport: this.normalizeCounter((currentChatCounters.appSupport ?? 0) + (chatCounterKey === 'appSupport' ? unreadDelta : 0)),
                    contacts: this.normalizeCounter((currentChatCounters.contacts ?? 0) + (chatCounterKey === 'contacts' ? unreadDelta : 0)),
                    campaign: this.normalizeCounter((currentChatCounters.campaign ?? 0) + (chatCounterKey === 'campaign' ? unreadDelta : 0)),
                    cases: this.normalizeCounter((currentChatCounters.cases ?? 0) + (chatCounterKey === 'cases' ? unreadDelta : 0)),
                    groupSupport: this.normalizeCounter((currentChatCounters.groupSupport ?? 0) + (chatCounterKey === 'groupSupport' ? unreadDelta : 0))
                  }
                }
              }
            }
          }
        : currentUsersTable;
      return this.withSupportCaseCounters({
        ...currentState,
        [CHATS_TABLE_NAME]: {
          byId: {
            ...currentTable.byId,
            [recordKey]: nextRecord
          },
          ids: currentTable.ids.includes(recordKey)
            ? [...currentTable.ids]
            : [...currentTable.ids, recordKey]
        },
        [CHAT_MESSAGES_TABLE_NAME]: EventChatMessageMapper.upsertMessageRecord(currentMessagesTable, messageRecord),
        [USERS_TABLE_NAME]: nextUsersTable
      });
    });
  }

  updateSupportCase(chat: ChatRecord, action: ContractTypes.SupportCaseAction): ChatThreadRecord | null {
    const sourceId = `${chat.id ?? ''}`.trim();
    if (!sourceId) {
      return null;
    }
    const actor = this.resolveDemoAdminActor(
      typeof (chat as { ownerUserId?: unknown }).ownerUserId === 'string'
        ? `${(chat as { ownerUserId?: string }).ownerUserId ?? ''}`.trim()
        : ''
    );
    const selectedId = (chat as ChatThreadRecord).ownerUserId;
    if (!this.isDemoAdminUser(selectedId)) return null;
    const actorGroupId = this.memoryDb.read().users.byId[selectedId]?.workspaceGroupId ?? null;
    const state = this.nextSupportCaseState(action, actor);
    if (!state) {
      return null;
    }
    let updated: ChatThreadRecord | null = null;
    this.memoryDb.write(currentState => {
      const currentTable = currentState[CHATS_TABLE_NAME];
      const nextById = { ...currentTable.byId };
      let changed = false;
      for (const id of currentTable.ids) {
        const record = currentTable.byId[id];
        if (!record || record.id !== sourceId || !this.isSupportCaseRecord(record) || (record.supportBaseGroupId ?? null) !== actorGroupId) {
          continue;
        }
        const nextRecord: ChatThreadRecord = {
          ...record,
          channelType: 'supportCase',
          ownerId: `${record.ownerId ?? record.id ?? ''}`.trim(),
          supportCase: {
            status: state.status,
            assignee: state.assigneeUserId
              ? {
                  userId: state.assigneeUserId,
                  name: state.assigneeName ?? '',
                  initials: state.assigneeInitials ?? ''
                }
              : null,
            updatedAtIso: state.updatedAtIso
          }
        };
        nextById[id] = nextRecord;
        updated = record.ownerUserId === actor.id ? nextRecord : (updated ?? nextRecord);
        changed = true;
      }
      if (!changed) {
        return currentState;
      }
      return this.withSupportCaseCounters({
        ...currentState,
        [CHATS_TABLE_NAME]: {
          ...currentTable,
          byId: nextById
        }
      });
    });
    return updated ? EventChatThreadMapper.cloneRecord(updated) : null;
  }

  private queryUserRecords(userId: string): ChatThreadRecord[] {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId || this.isSetupRequiredDemoProfile(normalizedUserId)) {
      return [];
    }
    const table = this.memoryDb.read()[CHATS_TABLE_NAME];
    return table.ids
      .map(id => table.byId[id])
      .filter((record): record is ChatThreadRecord => Boolean(record))
      .filter(record => record.ownerUserId === normalizedUserId)
      .map(record => EventChatThreadMapper.cloneRecord(record));
  }

  protected isDemoAdminUser(userId: string): boolean {
    return this.memoryDb.read().users.byId[userId]?.admin === true || userId === 'admin-demo-ava' || userId === 'admin-demo-noel';
  }

  protected resolveDemoAdminActor(ownerUserId: string): { id: string; name: string; initials: string } {
    const profile = this.memoryDb.read().users.byId[ownerUserId];
    if (profile?.admin) return { id: profile.id, name: profile.name, initials: profile.initials };
    if (ownerUserId === 'admin-demo-noel') {
      return {
        id: 'admin-demo-noel',
        name: 'Noel',
        initials: 'NO'
      };
    }
    return {
      id: 'admin-demo-ava',
      name: 'Ava',
      initials: 'AV'
    };
  }

  private nextSupportCaseState(
    action: ContractTypes.SupportCaseAction,
    actor: { id: string; name: string; initials: string }
  ): {
    status: ContractTypes.SupportCaseStatus;
    assigneeUserId: string | null;
    assigneeName: string | null;
    assigneeInitials: string | null;
    updatedAtIso: string;
  } | null {
    const updatedAtIso = new Date().toISOString();
    if (action === 'unpick' || action === 'reopen') {
      return {
        status: 'pending',
        assigneeUserId: null,
        assigneeName: null,
        assigneeInitials: null,
        updatedAtIso
      };
    }
    if (action === 'pick' || action === 'solve' || action === 'block') {
      return {
        status: action === 'solve' ? 'solved' : action === 'block' ? 'blocked' : 'picked',
        assigneeUserId: actor.id,
        assigneeName: actor.name,
        assigneeInitials: actor.initials,
        updatedAtIso
      };
    }
    return null;
  }

  protected isSetupRequiredDemoProfile(userId: string): boolean {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return false;
    }
    const user = this.memoryDb.read()[USERS_TABLE_NAME].byId[normalizedUserId] ?? null;
    return user ? UserProfileState.isEmptyOnboardingProfile(user) : false;
  }

  private toChatMemberEntry(
    chatId: string,
    userId: string,
    index: number,
    status: 'accepted' | 'pending' = 'accepted'
  ): ActivityContracts.ActivityMemberDTO {
    const user = this.memoryDb.read()[USERS_TABLE_NAME].byId[userId] ?? null;
    const label = user?.name?.trim() || userId;
    const when = UiDateUtils.addDays(new Date(), -Math.max(0, index));
    return {
      id: `chat:${chatId}:${userId}`,
      userId,
      name: label,
      initials: user?.initials?.trim() || AppUtils.initialsFromText(label),
      gender: user?.gender ?? 'man',
      city: user?.city ?? '',
      statusText: user?.statusText?.trim() || 'Chat member',
      role: 'Member',
      status,
      pendingSource: null,
      requestKind: null,
      invitedByActiveUser: false,
      invitedByUserId: null,
      metAtIso: UiDateUtils.toIsoDateTime(when),
      actionAtIso: UiDateUtils.toIsoDateTime(when),
      metWhere: 'Chat',
      avatarUrl: AppUtils.firstImageUrl(user?.images),
      profile: user ? { ...user, images: [...(user.images ?? [])] } : null
    };
  }

  protected resolveChatRecord(
    chat: ChatRecord,
    options: { createServiceChat?: boolean } = {}
  ): ChatThreadRecord | null {
    const sourceId = `${chat.id ?? ''}`.trim();
    if (!sourceId) {
      return null;
    }
    const table = this.memoryDb.read()[CHATS_TABLE_NAME];
    const ownerUserId = typeof (chat as { ownerUserId?: unknown }).ownerUserId === 'string'
      ? `${(chat as { ownerUserId?: string }).ownerUserId ?? ''}`.trim()
      : '';
    if (ownerUserId) {
      const record = table.byId[EventChatThreadMapper.buildRecordKey(ownerUserId, sourceId)];
      if (record) {
        return !this.isHiddenChat(record) && this.hasCaseChatAccess(record, ownerUserId) ? record : null;
      }
      if (options.createServiceChat !== false && chat.channelType === 'serviceEvent') {
        return this.createServiceChatRecord(ownerUserId, chat);
      }
      return null;
    }
    const matchId = table.ids.find(id => table.byId[id]?.id === sourceId);
    if (matchId) {
      const match = table.byId[matchId];
      return match && !this.isHiddenChat(match) ? match : null;
    }
    if (options.createServiceChat !== false && chat.channelType === 'serviceEvent') {
      const fallbackOwnerUserId = (chat.memberIds ?? [])[0]?.trim() ?? '';
      return fallbackOwnerUserId ? this.createServiceChatRecord(fallbackOwnerUserId, chat) : null;
    }
    return null;
  }

  private createServiceChatRecord(ownerUserId: string, chat: ChatRecord): ChatThreadRecord | null {
    const normalizedOwnerUserId = ownerUserId.trim();
    const sourceId = `${chat.id ?? ''}`.trim();
    if (!normalizedOwnerUserId || !sourceId) {
      return null;
    }
    const recordKey = EventChatThreadMapper.buildRecordKey(normalizedOwnerUserId, sourceId);
    const existing = this.memoryDb.read()[CHATS_TABLE_NAME].byId[recordKey];
    if (existing) {
      return existing;
    }
    const record: ChatThreadRecord = {
      ...chat,
      memberIds: [...(chat.memberIds ?? [])],
      ownerUserId: normalizedOwnerUserId,
      dateIso: chat.dateIso ?? new Date().toISOString()
    };
    const initialMessageRecords = this.buildInitialServiceMessages(chat)
      .map(message => EventChatMessageMapper.toRecord(normalizedOwnerUserId, sourceId, message));
    this.memoryDb.write(currentState => {
      const currentTable = currentState[CHATS_TABLE_NAME];
      if (currentTable.byId[recordKey]) {
        return currentState;
      }
      const nextMessagesTable = initialMessageRecords.reduce(
        (table, messageRecord) => EventChatMessageMapper.upsertMessageRecord(table, messageRecord),
        currentState[CHAT_MESSAGES_TABLE_NAME]
      );
      return {
        ...currentState,
        [CHATS_TABLE_NAME]: {
          byId: {
            ...currentTable.byId,
            [recordKey]: record
          },
          ids: [...currentTable.ids, recordKey]
        },
        [CHAT_MESSAGES_TABLE_NAME]: nextMessagesTable
      };
    });
    return record;
  }

  private buildInitialServiceMessages(chat: ChatRecord): ContractTypes.ChatMessageDto[] {
    const sourceId = `${chat.id ?? ''}`.trim();
    if (!sourceId.startsWith('c-support-blocked-')) {
      return [];
    }
    const sentAtIso = chat.dateIso ?? new Date().toISOString();
    return [{
      id: `m-${sourceId}-admin`,
      sender: 'MyScoutee Admin',
      senderAvatar: {
        id: 'myscoutee-admin',
        initials: 'MS',
        gender: 'woman'
      },
      text: 'Your account is blocked. You can reply here to contact MyScoutee support and ask for a review.',
      time: 'Now',
      sentAtIso,
      mine: false,
      readBy: []
    }];
  }
}
