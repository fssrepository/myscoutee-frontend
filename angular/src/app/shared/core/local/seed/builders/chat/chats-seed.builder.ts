import chatCatalog from './chats-seed.catalog.json';
import { UiDateUtils } from '@fssrepository/myscoutee-components';
import type {
  ChatMessageAvatarRecord,
  ChatMessageRecord,
  ChatMessageRecordCollection,
  ChatThreadRecord,
  ChatThreadRecordCollection
} from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/chat/chat.entity';
import { environment } from '../../../../../../../environments/environment';
import { AppUtils } from '@fssrepository/myscoutee-base/app/shared/core/base/app-utils';
import type { ChatSupportCase } from '@fssrepository/myscoutee-base/app/shared/core/contracts/chat/chat.interface';
import type { ChatRecord } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/chat/chat.entity';
import type { UserDto } from '../../../../contracts/accounts/workspace-user.interface';

import type { ActivityEventRecord } from '../../../../contracts/common/activity.interface';
import { EventChatThreadMapper } from '../../../source/mappers/chat/event-chat-thread.mapper';
import { EventChatMessageMapper } from '../../../source/mappers/chat/event-chat-message.mapper';
import { SeedEventBuilder } from '../events/event-seed.builder';
import { DEMO_MEMBERS, DEMO_MEMBERS_BY_ID } from '../accounts/demo-members';
import { SEED_SCHEDULE_REFERENCE_DATE } from '../../seed-constants';

type ChatSeedUser = Pick<UserDto, 'id' | 'name' | 'initials' | 'gender' | 'images'>;
export interface SeedChatRecordCollection {
  chats: ChatThreadRecordCollection;
  chatMessages: ChatMessageRecordCollection;
}
type ChatSeedSubEvent = NonNullable<ActivityEventRecord['subEvents']>[number];

const SEED_CHAT_ITEMS_BY_USER: Record<string, ChatRecord[]> = chatCatalog as Record<string, ChatRecord[]>;

export class SeedChatsBuilder {
  private static readonly FALLBACK_TIME = '2026-02-21T09:00:00';
  private static readonly ADMIN_USERS_BY_ID = new Map<string, ChatSeedUser>([
    ['admin-demo-ava', { id: 'admin-demo-ava', name: 'Ava', initials: 'AV', gender: 'woman', images: ['https://randomuser.me/api/portraits/women/65.jpg'] }],
    ['admin-demo-noel', { id: 'admin-demo-noel', name: 'Noel', initials: 'NO', gender: 'man', images: ['https://randomuser.me/api/portraits/men/32.jpg'] }]
  ]);

  static buildSeedRecordCollection(): SeedChatRecordCollection {
    return this.buildRecordCollection(SEED_CHAT_ITEMS_BY_USER);
  }

  static buildContextualRecordCollectionForUser(
    ownerUserId: string,
    eventRecords: readonly ActivityEventRecord[],
    existing?: ChatThreadRecordCollection['byId']
  ): SeedChatRecordCollection {
    const owner = ownerUserId.trim();
    return this.buildRecordCollection({
      [owner]: this.buildContextualChatItemsForUser(owner, eventRecords)
    }, existing);
  }

  static buildContextualChatItemsForUser(
    ownerUserId: string,
    eventRecords: readonly ActivityEventRecord[]
  ): ChatRecord[] {
    const normalizedOwnerUserId = ownerUserId.trim();
    if (!normalizedOwnerUserId) {
      return [];
    }
    const items: ChatRecord[] = [];
    for (const record of eventRecords) {
      if ((record.type !== 'events' && record.type !== 'hosting') || record.status === 'T') continue;
      items.push(this.buildServiceContextChat(normalizedOwnerUserId, record));
      const roster = AppUtils.uniqueTrimmedStrings([...(record.acceptedMemberUserIds ?? []), ...(record.adminIds ?? [])]);
      const position = roster.indexOf(normalizedOwnerUserId);
      if (position < 0) continue;

      // Main and optional channels put the viewer first. Tournament groups use the original draw order.
      const members = position === 0 ? roster : [normalizedOwnerUserId, ...roster.slice(0, position), ...roster.slice(position + 1)];
      items.push(this.buildMainContextChat(normalizedOwnerUserId, record, members));
      for (const [index, stage] of this.contextSubEvents(record).entries()) {
        const target = this.contextChatMemberTarget(record, stage);
        const label = `Stage ${index + 1}`;
        if (stage.optional) {
          items.push(this.buildOptionalContextChat(normalizedOwnerUserId, record, stage, label, members.slice(0, target)));
        } else if (position < target && this.hasTournamentGroupContext(stage)) {
          const count = Math.max(1, this.countValue(stage.groupsCount));
          const capacity = Math.max(this.countValue(stage.tournamentGroupCapacityMax), this.countValue(stage.tournamentGroupCapacityMin), 4);
          const groupIndex = position % count;
          const limit = Math.min(roster.length, target, groupIndex + capacity * count);
          if (position >= limit) continue;
          const team = [];
          for (let i = groupIndex; i < limit; i += count) team.push(roster[i]);
          items.push(this.buildGroupContextChat(normalizedOwnerUserId, record, stage, label, groupIndex, team));
        }
      }
    }
    return items;
  }

  static buildRecordCollection(
    itemsByUser: Record<string, readonly ChatRecord[]>,
    existing?: ChatThreadRecordCollection['byId']
  ): SeedChatRecordCollection {
    const byId: Record<string, ChatThreadRecord> = {};
    const ids: string[] = [];
    const messageById: Record<string, ChatMessageRecord> = {};
    const messageIds: string[] = [];
    const messageIdsByChatKey: Record<string, string[]> = {};
    for (const [ownerUserId, items] of Object.entries(itemsByUser)) {
      const owner = this.resolveUser(ownerUserId);
      for (const item of items) {
        const recordKey = EventChatThreadMapper.buildRecordKey(ownerUserId, item.id);
        if (existing?.[recordKey]) continue;
        const dateIso = this.buildDateIso(ownerUserId, item);
        const messageRecords = owner ? this.buildMessageRecords(owner, item, dateIso) : [];
        byId[recordKey] = {
          ...item,
          supportCase: this.rebaseSupportCase(item.supportCase),
          memberIds: [...item.memberIds],
          unread: owner ? this.applySeedUnreadState(messageRecords, item.unread, this.avatar(owner)) : 0,
          ownerUserId,
          dateIso
        };
        ids.push(recordKey);
        const chatKey = EventChatMessageMapper.chatKey(ownerUserId, item.id);
        for (const message of messageRecords) {
          messageById[message.recordId] = message;
          messageIds.push(message.recordId);
          (messageIdsByChatKey[chatKey] ??= []).push(message.recordId);
        }
      }
    }
    return {
      chats: { byId, ids },
      chatMessages: {
        byId: messageById,
        ids: messageIds,
        idsByChatKey: messageIdsByChatKey
      }
    };
  }

  private static buildMainContextChat(ownerUserId: string, record: ActivityEventRecord, memberIds: string[]): ChatRecord {
    const eventTitle = record.title.trim() || 'Event';
    return this.createContextChatItem({
      id: `c-context-main-${record.id}`,
      title: `${eventTitle} · Main Event`,
      lastMessage: `Main event channel for ${eventTitle}.`,
      ownerId: record.id,
      eventId: record.id,
      ownerStatus: record.status,
      channelType: 'mainEvent',
      memberIds,
      dateIso: record.startAtIso,
      contextStartAtIso: record.startAtIso,
      contextEndAtIso: record.endAtIso,
      unread: Math.max(0, Math.trunc(Number(record.pendingMembers) || 0))
    }, ownerUserId);
  }

  private static buildServiceContextChat(ownerUserId: string, record: ActivityEventRecord): ChatRecord {
    const eventTitle = record.title.trim() || 'Event';
    const organizerUserId = `${record.creatorUserId ?? ''}`.trim();
    const memberIds = AppUtils.uniqueTrimmedStrings([
      ownerUserId,
      organizerUserId,
      ...(record.type === 'hosting'
        ? this.seedEventMemberIds(ownerUserId, record, Math.max(record.acceptedMembers + record.pendingMembers, 1))
        : [])
    ]);
    return {
      ...this.createContextChatItem({
        id: `c-service-event-${record.id}-${ownerUserId}`,
        title: `${record.type === 'hosting' ? 'Notify Participants' : 'Contact Organizer'} · ${eventTitle}`,
        lastMessage: record.type === 'hosting'
          ? 'Notification channel for cancellations, postponements, and urgent event updates.'
          : `Service chat with the organizer for ${eventTitle}.`,
        ownerId: record.id,
        eventId: record.id,
        ownerStatus: record.status,
        channelType: 'serviceEvent',
        memberIds,
        dateIso: record.startAtIso,
        contextStartAtIso: record.startAtIso,
        contextEndAtIso: record.endAtIso,
        unread: 0
      }, ownerUserId),
      serviceContext: record.type === 'hosting' ? 'notification' : 'event'
    };
  }

  private static buildOptionalContextChat(
    ownerUserId: string,
    record: ActivityEventRecord,
    subEvent: ChatSeedSubEvent,
    stageLabel: string,
    memberIds: string[]
  ): ChatRecord {
    const eventTitle = record.title.trim() || 'Event';
    return this.createContextChatItem({
      id: `c-context-optional-${record.id}-${subEvent.id}`,
      title: `${subEvent.name} · Optional`,
      lastMessage: `${stageLabel} optional channel in ${eventTitle}.`,
      ownerId: this.subEventOwnerId(record.id, subEvent.id),
      eventId: record.id,
      ownerStatus: record.status,
      channelType: 'optionalSubEvent',
      memberIds,
      dateIso: subEvent.startAt,
      contextStartAtIso: subEvent.startAt,
      contextEndAtIso: subEvent.endAt,
      unread: this.sumSubEventPending(subEvent)
    }, ownerUserId);
  }

  private static buildGroupContextChat(
    ownerUserId: string,
    record: ActivityEventRecord,
    subEvent: ChatSeedSubEvent,
    stageLabel: string,
    groupIndex: number,
    memberIds: string[]
  ): ChatRecord {
    const eventTitle = record.title.trim() || 'Event';
    const groupId = `${subEvent.id}-group-${groupIndex + 1}`;
    const groupName = `Group ${String.fromCharCode(65 + (groupIndex % 26))}`;
    return this.createContextChatItem({
      id: `c-context-group-${record.id}-${subEvent.id}-${groupId}`,
      title: `${groupName} · ${subEvent.name}`,
      lastMessage: `${stageLabel} group channel in ${eventTitle}.`,
      ownerId: this.groupOwnerId(record.id, subEvent.id, groupId),
      eventId: record.id,
      ownerStatus: record.status,
      channelType: 'groupSubEvent',
      memberIds,
      dateIso: subEvent.startAt,
      contextStartAtIso: subEvent.startAt,
      contextEndAtIso: subEvent.endAt,
      unread: this.sumSubEventPending(subEvent)
    }, ownerUserId);
  }

  private static createContextChatItem(input: {
    id: string;
    title: string;
    lastMessage: string;
    ownerId: string;
    eventId: string;
    ownerStatus: ActivityEventRecord['status'];
    channelType: 'mainEvent' | 'optionalSubEvent' | 'groupSubEvent' | 'serviceEvent';
    memberIds: string[];
    dateIso: string;
    contextStartAtIso: string;
    contextEndAtIso: string;
    unread: number;
  }, ownerUserId: string): ChatRecord {
    const { memberIds } = input;
    const lastSenderId = memberIds[0] === ownerUserId ? memberIds[1] ?? ownerUserId : memberIds[0];
    return { ...input, avatar: AppUtils.initialsFromText(input.title), lastSenderId };
  }

  private static seedEventMemberIds(ownerUserId: string, record: ActivityEventRecord, targetCount: number): string[] {
    const explicit = AppUtils.uniqueTrimmedStrings([
      ownerUserId,
      ...(record.acceptedMemberUserIds ?? [])
    ]);
    if (explicit.length >= Math.max(1, targetCount)) {
      return explicit.slice(0, Math.max(1, targetCount));
    }
    return AppUtils.uniqueTrimmedStrings([
      ...explicit,
      ...SeedEventBuilder.seededEventMemberIds(
        record.id,
        Math.max(Math.max(4, targetCount), explicit.length),
        DEMO_MEMBERS,
        ownerUserId
      )
    ]);
  }

  private static sumSubEventPending(
    subEvent: ChatSeedSubEvent
  ): number {
    return this.countValue(subEvent.membersPending)
      + this.countValue(subEvent.carsPending)
      + this.countValue(subEvent.accommodationPending)
      + this.countValue(subEvent.suppliesPending);
  }

  private static contextChatMemberTarget(
    record: ActivityEventRecord,
    subEvent: ChatSeedSubEvent
  ): number {
    return Math.max(
      1,
      this.countValue(subEvent.membersAccepted),
      Math.min(
        Math.max(1, this.countValue(subEvent.capacityMax)),
        Math.max(1, this.countValue(record.acceptedMembers))
      )
    );
  }

  private static hasTournamentGroupContext(subEvent: ChatSeedSubEvent): boolean {
    return this.countValue(subEvent.tournamentGroupCapacityMin) > 0
      || this.countValue(subEvent.tournamentGroupCapacityMax) > 0
      || this.countValue(subEvent.groupsCount) > 0;
  }

  private static countValue(value: unknown): number {
    return Math.max(0, Math.trunc(Number(value) || 0));
  }

  private static contextSubEvents(record: ActivityEventRecord): ChatSeedSubEvent[] {
    return (record.subEvents ?? []).map((item, index) => {
      const startAt = item.startAt?.trim() || record.startAtIso;
      return {
        ...item,
        id: item.id?.trim() || `subevent-${index + 1}`,
        name: item.name?.trim() || `Sub Event ${index + 1}`,
        startAt,
        endAt: item.endAt?.trim() || record.endAtIso,
        capacityMax: item.capacityMax ?? item.tournamentGroupCapacityMax ?? 0,
        time: UiDateUtils.toSortableDate(startAt)
      };
    }).sort((a, b) => a.time - b.time);
  }

  private static buildDateIso(ownerUserId: string, item: ChatRecord): string {
    const seed = AppUtils.hashText(`chat-date:${ownerUserId}:${item.id}:${item.title}`);
    const value = UiDateUtils.shiftDate(
      new Date(this.FALLBACK_TIME),
      SEED_SCHEDULE_REFERENCE_DATE,
      environment.bootstrapOffsetInDays
    );
    value.setDate(value.getDate() + (seed % 9));
    value.setHours(8 + (seed % 11), (seed % 4) * 15, 0, 0);
    return UiDateUtils.toIsoDateTime(value);
  }

  private static buildMessageRecords(me: ChatSeedUser, item: ChatRecord, anchorIso: string): ChatMessageRecord[] {
    const ownerUserId = me.id;
    const members = this.resolveMembers(item, me);
    const sender = this.resolveUser(item.lastSenderId) ?? members[0];
    const anchor = new Date(anchorIso);
    const at = (minutesBefore: number): Date => new Date(anchor.getTime() - (minutesBefore * 60 * 1000));
    const mk = (
      id: string,
      author: ChatSeedUser,
      text: string,
      sentAt: Date,
      readBy: readonly ChatSeedUser[]
    ): ChatMessageRecord => ({
      recordId: EventChatMessageMapper.recordKey(ownerUserId, item.id, id),
      ownerUserId,
      chatId: item.id,
      messageId: id,
      senderName: author.name,
      senderAvatar: this.avatar(author),
      bodyText: text,
      timeLabel: UiDateUtils.clockTimeLabel(sentAt),
      sentAtIso: UiDateUtils.toIsoDateTime(sentAt),
      mine: author.id === me.id,
      readBy: readBy.map(user => this.avatar(user)),
      reactions: [],
      attachments: []
    });

    const memberA = members[0];
    const memberB = members[1] ?? sender;
    const memberC = members[2] ?? me;
    const chatTopic = item.title.trim() || 'Event';
    const lastLine = item.lastMessage.trim() || `Update shared in ${chatTopic}.`;

    if (this.isSupportCaseChat(item)) {
      return this.buildSupportCaseMessages(item, me, members, sender, anchor, mk);
    }

    const seed = AppUtils.hashText(`${ownerUserId}:${item.id}:${chatTopic}`);
    const olderPool = [
      'Shared updated ETA for everyone.',
      'Pinned the checklist in this room.',
      'Confirmed who can bring supplies.',
      'Noted backup plan if weather changes.',
      'Added the new member to transport.',
      'Assigned table and seat groups.',
      'Synced on arrival windows.',
      'Collected final confirmations.'
    ];
    const olderMessages: ChatMessageRecord[] = [];
    const olderCount = 9;
    const olderBaseStart = new Date(anchor.getTime() - ((olderCount + 12) * 40 * 60 * 1000));
    for (let index = olderCount - 1; index >= 0; index -= 1) {
      const senderCycle = index % 3;
      const author = senderCycle === 0 ? memberA : (senderCycle === 1 ? me : memberB);
      const baseText = olderPool[(seed + index) % olderPool.length];
      const sequenceFromOldest = (olderCount - 1) - index;
      const sentAt = new Date(olderBaseStart.getTime() + (sequenceFromOldest * 40 * 60 * 1000));
      const readers = author.id === me.id ? [memberA, memberB] : [me, memberC];
      olderMessages.push(mk(`${item.id}-older-${index}`, author, baseText, sentAt, readers));
    }

    const recentMessages: ChatMessageRecord[] = [
      mk(`${item.id}-1`, memberA, `Let us align the plan for ${chatTopic}.`, at(180), [memberB, memberC]),
      mk(`${item.id}-2`, memberB, 'I can bring two more people.', at(140), [memberA, memberC]),
      mk(`${item.id}-3`, memberC, 'Route and timing look good on my side.', at(95), [memberA, memberB]),
      mk(`${item.id}-4`, me, 'Perfect, locking this in.', at(48), [memberA, memberB, memberC]),
      mk(`${item.id}-5`, sender, lastLine, at(12), [memberA, memberB])
    ];

    return [...olderMessages, ...recentMessages];
  }

  // Seed records are freshly allocated and ordered oldest first. Count only incoming messages.
  static applySeedUnreadState(messages: readonly ChatMessageRecord[], target: number, owner: ChatMessageAvatarRecord): number {
    const limit = this.countValue(target);
    let unread = 0;
    for (let index = messages.length - 1; index >= 0; index--) {
      const message = messages[index];
      if (message.mine || message.senderAvatar.userId === owner.userId) continue;
      if (unread < limit) {
        unread++;
        message.readBy = message.readBy.filter(reader => reader.userId !== owner.userId);
      } else if (!message.readBy.some(reader => reader.userId === owner.userId)) {
        message.readBy.push({ ...owner });
      }
    }
    return unread;
  }

  private static rebaseOptionalDateIso(value: string | null | undefined): string | undefined {
    const normalizedValue = `${value ?? ''}`.trim();
    if (!normalizedValue) {
      return undefined;
    }
    return this.rebaseDateIso(normalizedValue);
  }

  private static rebaseDateIso(value: string): string {
    return UiDateUtils.rebaseDateTime(value, SEED_SCHEDULE_REFERENCE_DATE, environment.bootstrapOffsetInDays) ?? value;
  }

  private static rebaseSupportCase(supportCase: ChatSupportCase | null | undefined): ChatSupportCase | null | undefined {
    if (!supportCase) {
      return supportCase;
    }
    return {
      ...supportCase,
      assignee: supportCase.assignee ? { ...supportCase.assignee } : supportCase.assignee,
      updatedAtIso: this.rebaseOptionalDateIso(supportCase.updatedAtIso)
    };
  }

  private static subEventOwnerId(eventId: string, subEventId: string): string {
    return `${eventId}:${subEventId}`;
  }

  private static groupOwnerId(eventId: string, subEventId: string, groupId: string): string {
    return `${eventId}:${subEventId}:${groupId}`;
  }

  private static buildSupportCaseMessages(
    item: ChatRecord,
    me: ChatSeedUser,
    members: readonly ChatSeedUser[],
    sender: ChatSeedUser,
    anchor: Date,
    mk: (
      id: string,
      author: ChatSeedUser,
      text: string,
      sentAt: Date,
      readBy: readonly ChatSeedUser[]
    ) => ChatMessageRecord
  ): ChatMessageRecord[] {
    const at = (minutesBefore: number): Date => new Date(anchor.getTime() - (minutesBefore * 60 * 1000));
    const requester = members.find(user => !this.isAdminSeedUser(user.id)) ?? sender;
    const assignedAdmin = this.resolveUser(item.supportCase?.assignee?.userId ?? '')
      ?? members.find(user => this.isAdminSeedUser(user.id) && user.id !== requester.id)
      ?? me;
    const reviewer = members.find(user => this.isAdminSeedUser(user.id) && user.id !== assignedAdmin.id)
      ?? assignedAdmin;
    const readByAdmins = assignedAdmin.id === reviewer.id ? [assignedAdmin] : [assignedAdmin, reviewer];
    const readByRequesterAndReviewer = requester.id === reviewer.id ? [requester] : [requester, reviewer];
    const lastLine = item.lastMessage.trim() || 'Please check this support case.';

    const messages: ChatMessageRecord[] = [
      mk(
        `${item.id}-support-1`,
        requester,
        this.supportCaseOpeningLine(item),
        at(160),
        readByAdmins
      ),
      mk(
        `${item.id}-support-2`,
        assignedAdmin,
        'Thanks, I can see the case. I am checking the related records now.',
        at(124),
        readByRequesterAndReviewer
      )
    ];

    if (item.supportCase?.status === 'picked') {
      messages.push(
        mk(
          `${item.id}-support-3`,
          assignedAdmin,
          'I picked this up so the rest of the admin team can see it is being handled.',
          at(82),
          readByRequesterAndReviewer
        ),
        mk(`${item.id}-support-4`, assignedAdmin, lastLine, at(42), readByRequesterAndReviewer)
      );
    } else if (item.supportCase?.status === 'solved') {
      messages.push(
        mk(
          `${item.id}-support-3`,
          requester,
          'That explains it, thanks for checking.',
          at(76),
          readByAdmins
        ),
        mk(`${item.id}-support-4`, assignedAdmin, lastLine, at(34), readByRequesterAndReviewer)
      );
    } else if (item.supportCase?.status === 'blocked') {
      messages.push(
        mk(
          `${item.id}-support-3`,
          assignedAdmin,
          'This case is blocked while moderation checks the account and linked content.',
          at(48),
          readByRequesterAndReviewer
        )
      );
    } else {
      messages.push(
        mk(`${item.id}-support-3`, requester, lastLine, at(44), readByAdmins)
      );
    }

    return messages;
  }

  private static supportCaseOpeningLine(item: ChatRecord): string {
    if (item.id === 'c-support-admin-u1') {
      return 'Hi, I shared an asset screen and something looks wrong with the visible action.';
    }
    if (item.id === 'c-support-admin-u2') {
      return 'Can you review why my event is blocked? I think the status changed after the report.';
    }
    if (item.id === 'c-support-admin-u3') {
      return 'Thanks for looking at the moderation review. I just want to know whether anything else is needed.';
    }
    return 'Hi, I need help with this support case.';
  }

  private static isSupportCaseChat(item: ChatRecord): boolean {
    return item.channelType === 'supportCase'
      || item.id.trim().startsWith('c-support-admin-')
      || Boolean(item.supportCase);
  }

  private static isAdminSeedUser(userId: string): boolean {
    return this.ADMIN_USERS_BY_ID.has(userId.trim());
  }

  private static resolveUser(userId: string): ChatSeedUser | null {
    const normalized = userId.trim();
    return DEMO_MEMBERS_BY_ID.get(normalized) ?? this.ADMIN_USERS_BY_ID.get(normalized) ?? null;
  }

  private static resolveMembers(item: ChatRecord, fallback: ChatSeedUser): ChatSeedUser[] {
    const resolved = item.memberIds
      .map(id => this.resolveUser(id))
      .filter((entry): entry is ChatSeedUser => Boolean(entry));
    if (resolved.length > 0) {
      return resolved;
    }
    return [fallback, ...DEMO_MEMBERS.slice(0, 3).filter(user => user.id !== fallback.id).slice(0, 2)];
  }

  private static avatar(user: ChatSeedUser): ChatMessageAvatarRecord {
    return { userId: user.id, initials: user.initials, gender: user.gender, imageUrl: AppUtils.firstImageUrl(user.images) || null };
  }
}
