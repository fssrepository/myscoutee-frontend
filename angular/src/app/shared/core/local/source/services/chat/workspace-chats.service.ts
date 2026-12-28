import { LocalConversation } from '@fssrepository/myscoutee-base/app/shared/core/local/source/services/chat/chats.service';
import { workspaceChatCounters } from '../../../../common/workspace-chat-counters';
import { type ListQuery } from '@fssrepository/myscoutee-components';
import { LocalCommunityAnnouncementsRepository } from '../../repositories/community/community-announcements.repository';
import { LocalCommunityAccessService } from '../community/community-access.service';
import { WorkspaceNotificationsRepository } from '../../repositories/notifications/workspace-notifications.repository';
import { LocalCampaignsRepository } from '../../repositories/campaigns/campaigns.repository';
import { LocalCommunityCasesRepository } from '../../repositories/community/community-cases.repository';
import { caseChatParticipantIds, caseOfferChatParticipantIds } from '../../entity/community/community-case.entity';
import { COMMUNITY_BASE_GROUP_ID } from '../../../../contracts/groups/group-type';
import { Injectable, inject } from '@angular/core';

import type * as ContractTypes from '../../../../contracts';
import { AppUtils } from '@fssrepository/myscoutee-base/app/shared/core/base/app-utils';
import * as AppConstants from '../../../../common/workspace-constants';
import type { AssetType } from '../../../../common/workspace-constants';

import type { ChatFeedFilters } from '../../../../contracts';
import type {
  ActivitiesChatPageResultDTO,
  ChatDTO,
  ChatHeaderSyncResponseDTO,
  ChatMemberSummaryDto,
  ChatMessagesPageResultDTO
} from '@fssrepository/myscoutee-base/app/shared/core/contracts/chat/chat.interface';
import { chatMemberOwnerType, type ChatMetricBucketDTO, type ChatMetricsDTO, type ChatServiceEnsureInput } from '../../../../contracts/chat/event-chat.interface';
import type { IChatsService } from '../../../../contracts/common/activity.interface';
import { ActivityResourceBuilder } from '../../../../base/builders';
import { WorkspaceChatsRepository } from '../../repositories/chat/workspace-chats.repository';
import { WorkspaceUsersRepository } from '../../repositories/accounts/workspace-users.repository';
import { LocalAssetsRepository } from '../../repositories/assets/assets.repository';
import { LocalActivityMembersRepository } from '../../repositories/events/activity-members.repository';
import { LocalActivityResourcesRepository } from '../../repositories/events/activity-resources.repository';
import { LocalActivitySubEventStageRuntimeRepository } from '../../repositories/events/activity-sub-event-stage-runtime.repository';
import { LocalEventsRepository } from '../../repositories/events/events.repository';
import { EventChatThreadMapper } from '../../mappers';
import { WorkspaceUserProfileStore } from '../../../../../ui/context/stores/profile/workspace-user-profile.store';
import type { ChatThreadRecord } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/chat/chat.entity';
import type { ActivityMemberRecord, ActivitySubEventResourceRecord } from '../../entity/common/activity.entity';

import type * as ActivityContracts from '../../../../contracts/common/activity.interface';
import type { UserDto } from '../../../../contracts/accounts/workspace-user.interface';

@Injectable({
  providedIn: 'root'
})
export class WorkspaceLocalChatsService extends LocalConversation implements IChatsService {
  private static readonly CHAT_ROUTE = '/activities/chats';

  protected readonly chatsRepository = inject(WorkspaceChatsRepository);
  private readonly usersRepository = inject(WorkspaceUsersRepository);
  private readonly assetsRepository = inject(LocalAssetsRepository);
  private readonly userProfileStore = inject(WorkspaceUserProfileStore);
  private readonly activityMembersRepository = inject(LocalActivityMembersRepository);
  private readonly activityResourcesRepository = inject(LocalActivityResourcesRepository);
  private readonly activitySubEventStageRuntimeRepository = inject(LocalActivitySubEventStageRuntimeRepository);
  private readonly eventsRepository = inject(LocalEventsRepository);
  private readonly campaigns = inject(LocalCampaignsRepository);
  private readonly cases = inject(LocalCommunityCasesRepository);
  protected readonly notifications = inject(WorkspaceNotificationsRepository);

  async ensureContactChat(targetUserId: string): Promise<ChatDTO> {
    const userId = this.userProfileStore.activeUserId().trim();
    await this.waitForRouteDelay(WorkspaceLocalChatsService.CHAT_ROUTE);
    if (this.userProfileStore.activeUserId().trim() !== userId) throw new Error('Chat session changed');
    const chat = this.chatsRepository.ensureContactChat(userId, targetUserId);
    await this.chatsRepository.flushToIndexedDb();
    return this.chatDtosWithMetrics([chat])[0];
  }

  async addContactChatMembers(chatId: string, userIds: readonly string[]): Promise<ChatDTO> {
    const userId = this.userProfileStore.activeUserId().trim();
    await this.waitForRouteDelay(WorkspaceLocalChatsService.CHAT_ROUTE);
    if (this.userProfileStore.activeUserId().trim() !== userId) throw new Error('Chat session changed');
    const chat = this.chatsRepository.addContactChatMembers(userId, chatId, userIds);
    await this.chatsRepository.flushToIndexedDb();
    return this.chatDtosWithMetrics([chat])[0];
  }

  async leaveChat(chatId: string) {
    const userId = this.userProfileStore.activeUserId().trim();
    await this.waitForRouteDelay(WorkspaceLocalChatsService.CHAT_ROUTE);
    if (!userId || this.userProfileStore.activeUserId().trim() !== userId) throw new Error('Chat session changed');
    const activities = this.chatsRepository.leaveChat(this.usersRepository.accountId(userId), chatId);
    await this.chatsRepository.flushToIndexedDb();
    return { chats: this.countValue(activities.chats), chatCounters: workspaceChatCounters(activities.chat) };
  }

  async queryChatById(chatId: string): Promise<ChatDTO | null> {
    const [, response] = await Promise.all([
      this.waitForRouteDelay(WorkspaceLocalChatsService.CHAT_ROUTE),
      this.readChatById(chatId)
    ]);
    return response;
  }

  // Aggregate service calls reuse this projection without a second route delay.
  async readChatById(chatId: string): Promise<ChatDTO | null> {
    const userId = this.resolveDemoActivityUserId(this.userProfileStore.activeUserId().trim());
    const record = this.chatsRepository.queryChatItemById(userId, chatId);
    return record ? this.chatDtosWithMetrics([record])[0] : null;
  }

  async queryActivitiesChatPage(
    userId: string,
    query: ListQuery<ChatFeedFilters>,
    signal?: AbortSignal
  ): Promise<ActivitiesChatPageResultDTO> {
    signal?.throwIfAborted();
    const [, response] = await Promise.all([
      this.waitForRouteDelay(WorkspaceLocalChatsService.CHAT_ROUTE, signal),
      (async (): Promise<ActivitiesChatPageResultDTO> => {
        const ownerUserId = this.resolveDemoActivityUserId(userId);
        const page = this.chatsRepository.queryActivitiesChatPage(ownerUserId, query);
        const activities = this.usersRepository.queryUserById(ownerUserId)?.activities;
        return {
          ...EventChatThreadMapper.toDtoPage(page),
          items: this.chatDtosWithMetrics(page.items),
          chats: this.countValue(activities?.chats),
          chatCounters: workspaceChatCounters(activities?.chat)
        };
      })()
    ]);
    signal?.throwIfAborted();
    return response;
  }

  async queryChatSharedMessages(chat: ChatDTO, kind: 'event' | 'asset'): Promise<ContractTypes.ChatMessageDto[]> {
    const [, response] = await Promise.all([
      this.waitForRouteDelay(WorkspaceLocalChatsService.CHAT_ROUTE),
      (async (): Promise<ContractTypes.ChatMessageDto[]> => {
        const record = this.localChatForActiveUser(chat.id);
        if (!record) throw new Error('Chat unavailable');
        return this.chatsRepository.queryChatSharedMessages(record, kind);
      })()
    ]);
    return response;
  }

  async queryChatMessagesPage(
    chat: ChatDTO,
    query: ListQuery
  ): Promise<ChatMessagesPageResultDTO> {
    const [, response] = await Promise.all([
      this.waitForRouteDelay(WorkspaceLocalChatsService.CHAT_ROUTE),
      (async (): Promise<ChatMessagesPageResultDTO> => {
        const record = this.localChatForActiveUser(chat.id, true);
        if (!record) throw new Error('Chat unavailable');
        const page = this.chatsRepository.queryChatMessagesPage(record, query);
        const targetMessageId = `${(query.filters as { targetMessageId?: string } | undefined)?.targetMessageId ?? ''}`.trim();
        const readReceipt = record.archivedAtIso ? null : await this.markLoadedChatMessagesRead(
          chat, targetMessageId ? page.items.filter(message => message.id === targetMessageId) : page.items,
          !targetMessageId && !query.cursor && query.page === 0);
        return {
          ...page,
          readReceipt, notificationUnread: this.notifications.unreadCount(this.userProfileStore.activeUserId())
        };
      })()
    ]);
    return response;
  }

  async syncChatHeader(
    chatId: string,
    knownRevision: number,
    signal?: AbortSignal
  ): Promise<ChatHeaderSyncResponseDTO> {
    if (signal?.aborted) {
      throw this.abortError();
    }
    signal?.throwIfAborted();
    const [, response] = await Promise.all([
      this.waitForRouteDelay(WorkspaceLocalChatsService.CHAT_ROUTE),
      (async (): Promise<ChatHeaderSyncResponseDTO> => {
        if (signal?.aborted) {
          throw this.abortError();
        }
        const chat = this.localChatForActiveUser(chatId);
        const ownerUserId = this.resolveDemoActivityUserId(this.userProfileStore.activeUserId().trim());
        const activities = this.usersRepository.queryUserById(ownerUserId)?.activities;
        const revision = Math.max(1, Math.trunc(Number(chat?.revision) || 1));
        const changed = Boolean(chat) && revision !== Math.max(1, Math.trunc(Number(knownRevision) || 1));
        return {
          revision,
          changed,
          ownerStatus: chat?.ownerStatus ?? null,
          unread: Math.max(0, Math.trunc(Number(chat?.unread) || 0)),
          lastMessage: `${chat?.lastMessage ?? ''}`,
          lastSenderId: `${chat?.lastSenderId ?? ''}`.trim() || null,
          dateIso: `${chat?.dateIso ?? ''}`.trim() || null,
          contextStartAtIso: `${chat?.contextStartAtIso ?? ''}`.trim() || null,
          contextEndAtIso: `${chat?.contextEndAtIso ?? ''}`.trim() || null,
          chats: this.countValue(activities?.chats),
          chatCounters: workspaceChatCounters(activities?.chat)
        };
      })()
    ]);
    signal?.throwIfAborted();
    return response;
  }

  private readonly communityAnnouncements = inject(LocalCommunityAnnouncementsRepository);
  private readonly communityAccess = inject(LocalCommunityAccessService);
  async ensureServiceChat(input: ChatServiceEnsureInput): Promise<ChatDTO | null> {
    await this.waitForRouteDelay(WorkspaceLocalChatsService.CHAT_ROUTE);
    const activeUserId = this.resolveDemoActivityUserId(this.userProfileStore.activeUserId().trim());
    if (input.serviceContext === 'campaign' || input.serviceContext === 'case') {
      const profile = this.usersRepository.queryUserById(activeUserId);
      if (!profile) throw new Error('Chat unavailable');
      let chat: ChatDTO;
      if (input.serviceContext === 'campaign') {
        const campaign = this.campaigns.find(input.campaignId ?? '');
        if (!campaign || campaign.status !== 'published' || campaign.workspaceGroupId !== profile.workspaceGroupId
          || campaign.ownerUserId === activeUserId) throw new Error('Campaign unavailable');
        if ((this.campaigns.ratingsByCampaign(activeUserId).get(campaign.id) ?? 0) <= 0) throw new Error('Rate the campaign before asking its organizer.');
        chat = { id: `c-campaign-${campaign.id}-${activeUserId}`, channelType: 'campaign', serviceContext: 'campaign',
          ownerId: campaign.id, title: campaign.title, avatar: 'W', memberIds: [activeUserId, campaign.ownerUserId],
          unread: 0, lastMessage: '', lastSenderId: '', ownerUserId: activeUserId };
      } else {
        const c = this.cases.findCase(input.caseId ?? '');
        if (!c || profile.workspaceGroupId !== COMMUNITY_BASE_GROUP_ID
          || !(input.caseOfferId ? caseOfferChatParticipantIds(c, input.caseOfferId) : caseChatParticipantIds(c)).includes(profile.accountUserId ?? profile.id)) throw new Error('Case unavailable');
        this.chatsRepository.syncCaseChat(c);
        await this.chatsRepository.flushToIndexedDb();
        return this.readChatById(input.caseOfferId ? `c-case-offer-${c.id}-${input.caseOfferId}` : `c-case-${c.id}`);
      }
      const record = this.chatsRepository.ensureServiceChat(chat);
      await this.chatsRepository.flushToIndexedDb();
      return record ? EventChatThreadMapper.toDto(record) : null;
    }
    if (input.serviceContext === 'groupSupport') {
      const a = this.communityAnnouncements.find(input.announcementId ?? ''), profile = this.usersRepository.queryUserById(activeUserId);
      if (!a || a.status !== 'published' || profile?.workspaceGroupId !== a.communityId) throw new Error('Announcement unavailable');
      const group = this.communityAccess.requireMember(a.communityId, profile.accountUserId ?? profile.id);
      const admin = `group:${a.communityId}:${group.ownerUserId}`;
      if (admin === activeUserId || !this.usersRepository.queryUserById(admin) || !this.communityAccess.admin(a.communityId, group.ownerUserId)) throw new Error('Group manager unavailable');
      const chat = this.chatsRepository.ensureServiceChat({ id: `c-moderation-group-${activeUserId}`, channelType: 'groupSupport',
        title: group.name, avatar: 'C', ownerUserId: activeUserId, memberIds: [activeUserId, admin], unread: 0, lastMessage: '', lastSenderId: '' });
      await this.chatsRepository.flushToIndexedDb(); return chat ? EventChatThreadMapper.toDto(chat) : null;
    }
    const targetUserId = `${input.targetUserId ?? ''}`.trim();
    const eventId = `${input.eventId ?? ''}`.trim();
    const subEventId = `${input.subEventId ?? ''}`.trim();
    const assetId = `${input.assetId ?? ''}`.trim();
    if (!activeUserId || !targetUserId || targetUserId === activeUserId || !eventId) {
      return null;
    }
    const chatId = input.serviceContext === 'asset'
      ? `c-service-asset-${assetId}-${subEventId}-${activeUserId}`
      : `c-service-event-${eventId}-${activeUserId}`;
    if (
      !chatId
      || (input.serviceContext === 'asset' && (!assetId || !subEventId))
    ) {
      return null;
    }
    const event = this.eventsRepository.queryEventRecordById(activeUserId, eventId);
    const subEvent = subEventId
      ? event?.subEvents?.find(item => item.id === subEventId) ?? null
      : null;
    const chat: ChatDTO = {
      id: chatId,
      avatar: AppUtils.initialsFromText(`${input.avatarSource ?? ''}`.trim() || input.title),
      title: `${input.title ?? ''}`.trim(),
      lastMessage: `${input.lastMessage ?? ''}`.trim(),
      lastSenderId: targetUserId,
      memberIds: [activeUserId, targetUserId],
      unread: 0,
      dateIso: new Date().toISOString(),
      contextStartAtIso: subEvent?.startAt || event?.startAtIso || null,
      contextEndAtIso: subEvent?.endAt || event?.endAtIso || null,
      channelType: 'serviceEvent',
      serviceContext: input.serviceContext,
      ownerId: eventId,
      eventId,
      ownerStatus: 'A',
      subEventId: subEventId || undefined,
      ownerUserId: activeUserId
    };
    const record = this.chatsRepository.ensureServiceChat(chat);
    if (!record) {
      return null;
    }
    await this.chatsRepository.flushToIndexedDb();
    return EventChatThreadMapper.toDto(record);
  }

  async queryChatMembers(chatId: string): Promise<ActivityContracts.ActivityMemberDTO[]> {
    const [, response] = await Promise.all([
      this.waitForRouteDelay(WorkspaceLocalChatsService.CHAT_ROUTE),
      (async (): Promise<ActivityContracts.ActivityMemberDTO[]> => {
        const chat = this.localChatForActiveUser(chatId);
        return chat ? this.chatsRepository.queryChatMembers(chat) : [];
      })()
    ]);
    return response;
  }

  async queryChatMembersPage(
    chatId: string,
    query: ListQuery
  ): Promise<ActivityContracts.ActivityMembersPageResultDTO> {
    const [, response] = await Promise.all([
      this.waitForRouteDelay(WorkspaceLocalChatsService.CHAT_ROUTE),
      (async (): Promise<ActivityContracts.ActivityMembersPageResultDTO> => {
        const chat = this.localChatForActiveUser(chatId);
        const empty = { items: [], total: 0, nextCursor: null };
        if (!chat) return empty;
        const pendingOnly = (query.filters as { pendingOnly?: boolean } | undefined)?.pendingOnly === true;
        if (!pendingOnly) return this.chatsRepository.queryChatMembersPage(chat, query);
        const owner = this.chatMemberOwner(chat);
        if (!owner) return empty;
        const records = this.activityMembersRepository.peekRecordsByOwner(owner)
          .filter(record => record.status === 'pending' && !this.chatsRepository.isHiddenPeer(chat.ownerUserId, record.userId))
          .sort((left, right) => left.userId.localeCompare(right.userId));
        const pageSize = Math.max(1, Math.trunc(Number(query.pageSize) || 16));
        const cursorOffset = Number.parseInt(`${query.cursor ?? ''}`, 10);
        const startIndex = Number.isFinite(cursorOffset)
          ? Math.max(0, cursorOffset)
          : Math.max(0, Math.trunc(Number(query.page) || 0)) * pageSize;
        const endIndex = Math.min(records.length, startIndex + pageSize);
        return {
          items: records.slice(startIndex, endIndex).map(record => ({ ...record })),
          total: records.length,
          nextCursor: endIndex < records.length ? `${endIndex}` : null
        };
      })()
    ]);
    return response;
  }

  async sendChatMessageWithAttachments(
    chat: ChatDTO,
    text: string,
    attachments: readonly ContractTypes.ChatMessageAttachment[] = [],
    clientId?: string,
    replyTo?: ContractTypes.ChatMessageDto['replyTo']
  ): Promise<ContractTypes.ChatMessageDto | null> {
    const userId = this.userProfileStore.activeUserId().trim();
    await this.waitForRouteDelay(WorkspaceLocalChatsService.CHAT_ROUTE);
    if (this.userProfileStore.activeUserId().trim() !== userId) throw new Error('Chat session changed');
    const trimmedText = AppUtils.convertAsciiEmojis(text.trim());
    if (!trimmedText && attachments.length === 0) {
      return null;
    }
    const record = this.localChatForActiveUser(chat.id);
    const user = record ? this.usersRepository.queryUserById(record.ownerUserId) : null;
    if (!record || !user) throw new Error('Chat unavailable');
    const draft = this.outgoingMessage(user, user.id, trimmedText, attachments, clientId, replyTo);
    const message = this.chatsRepository.appendChatMessage(record, {
      ...draft, id: `${draft.id}`, clientId: `${clientId ?? ''}`.trim() || undefined
    });
    if (message && (record.channelType === 'campaign' || record.channelType === 'case' || record.channelType === 'groupSupport')) {
      this.notifications.append(record.memberIds.filter(id => id !== user.id).map(recipient => ({
        id: `chat-message:${record.id}:${message.id}:${recipient}`, recipientUserId: recipient,
        kind: 'chat-message', category: 'chat', title: record.title, message: `${user.name}: ${message.text}`,
        senderUserId: user.id, senderName: user.name, senderAvatarUrl: user.images?.[0],
        sourceType: 'chat', sourceId: record.id, createdAtIso: message.sentAtIso,
        actionPath: `/game?chatId=${encodeURIComponent(record.id)}&messageId=${encodeURIComponent(message.id)}&workspaceGroupId=${encodeURIComponent(user.workspaceGroupId ?? '')}`,
        payload: { chatId: record.id, messageId: message.id, senderId: user.id, senderName: user.name, chatTitle: record.title, text: message.text }
      })));
    }
    await this.chatsRepository.flushToIndexedDb();
    return message;
  }

  async updateChatMessage(
    chat: ChatDTO,
    messageId: string,
    mutation: ContractTypes.ChatMessageMutation
  ): Promise<ContractTypes.ChatMessageDto | null> {
    const userId = this.userProfileStore.activeUserId().trim();
    await this.waitForRouteDelay(WorkspaceLocalChatsService.CHAT_ROUTE);
    if (this.userProfileStore.activeUserId().trim() !== userId) throw new Error('Chat session changed');
    const normalizedMutation = this.normalizeMutation(mutation);
    const record = this.localChatForActiveUser(chat.id);
    if (!record) throw new Error('Chat unavailable');
    return this.saveMutation(record, messageId, normalizedMutation);
  }

  async watchChatMessages(
    _chat: ChatDTO,
    _onMessage: (message: ContractTypes.ChatMessageDto) => void
  ): Promise<() => void> {
    return () => {};
  }

  async markChatRead(chat: ChatDTO, messageIds: readonly string[]): Promise<ContractTypes.ChatReadReceipt | null> {
    await this.waitForRouteDelay(WorkspaceLocalChatsService.CHAT_ROUTE);
    return this.markChatReadInRepository(chat, messageIds);
  }

  private async markLoadedChatMessagesRead(
    chat: ChatDTO,
    messages: readonly ContractTypes.ChatMessageDto[],
    wholeChannel: boolean
  ): Promise<ContractTypes.ChatReadReceipt | null> {
    const activeUserId = this.localChatForActiveUser(chat.id)?.ownerUserId;
    const messageIds = messages
      .filter(message =>
        !message.mine
        && `${message.id ?? ''}`.trim().length > 0
        && !(message.readBy ?? []).some(reader => `${reader.id ?? ''}`.trim() === activeUserId)
      )
      .map(message => `${message.id ?? ''}`.trim());
    return this.markChatReadInRepository(chat, messageIds, wholeChannel);
  }

  private async markChatReadInRepository(
    chat: ChatDTO,
    messageIds: readonly string[],
    wholeChannel = false
  ): Promise<ContractTypes.ChatReadReceipt | null> {
    const ownerUserId = this.localChatForActiveUser(chat.id)?.ownerUserId;
    const chatId = `${chat.id ?? ''}`.trim();
    const ownerId = `${chat.ownerId ?? ''}`.trim();
    if (!ownerUserId || (!chatId && !ownerId)) {
      return null;
    }
    return this.markReadInRepository(chat, ownerUserId, messageIds, wholeChannel, chatId);
  }

  async updateSupportCase(chat: ChatDTO, action: ContractTypes.SupportCaseAction): Promise<ChatDTO | null> {
    return this.withRouteDelay(WorkspaceLocalChatsService.CHAT_ROUTE, async (): Promise<ChatDTO | null> => {
      const record = this.chatsRepository.updateSupportCase(chat, action);
      return record ? (this.chatDtosWithMetrics([record])[0] ?? EventChatThreadMapper.toDto(record)) : null;
    });
  }

  private chatDtosWithMetrics(records: readonly ChatThreadRecord[]): ChatDTO[] {
    const metricRecords = records.filter(record => this.metricChatRecord(record));
    const dtoByOwnerId = EventChatThreadMapper.toMap(metricRecords);
    this.patchChatDtosWithMetrics(metricRecords, dtoByOwnerId);
    const usersById = new Map(this.usersRepository.queryAllUsers().map(user => [user.id, user]));
    return EventChatThreadMapper.toDtoList(records).map(dto => {
      const ownerId = `${dto.ownerId ?? ''}`.trim();
      const metricsDto = ownerId && this.supportsChatMetrics(this.chatChannelType(dto))
        ? dtoByOwnerId.get(ownerId) ?? dto
        : dto;
      return {
        ...metricsDto,
        memberIds: [...(metricsDto.memberIds ?? [])],
        members: this.chatMemberSummaries(metricsDto.memberIds, usersById)
      };
    });
  }

  private chatMemberSummaries(
    memberIds: readonly string[],
    usersById: ReadonlyMap<string, UserDto>
  ): ChatMemberSummaryDto[] {
    return [...new Set((memberIds ?? []).map(memberId => `${memberId ?? ''}`.trim()).filter(Boolean))]
      .flatMap(memberId => {
        const user = usersById.get(memberId);
        if (!user) {
          return [];
        }
        const label = `${user.name ?? ''}`.trim() || memberId;
        return [{
          id: memberId,
          name: label,
          initials: `${user.initials ?? ''}`.trim() || AppUtils.initialsFromText(label),
          gender: this.normalizeChatUserGender(user.gender),
          imageUrl: AppUtils.firstImageUrl(user.images)
        }];
      });
  }

  private normalizeChatUserGender(value: unknown): ContractTypes.ChatUserGender {
    const normalized = `${value ?? ''}`.trim().toLowerCase();
    if (normalized === 'system') {
      return 'system';
    }
    return normalized === 'woman' ? 'woman' : 'man';
  }

  private patchChatDtosWithMetrics(records: readonly ChatThreadRecord[], dtoByOwnerId: Map<string, ChatDTO>): void {
    const lookupByOwnerId = new Map<string, {
      channelType: ContractTypes.ChatChannelType;
      ownerId: string;
      viewerUserId: string;
      parts: { eventId: string; subEventId: string; groupId: string };
    }>();
    const memberOwnersByKey = new Map<string, ActivityContracts.ActivityMemberOwnerRef>();
    const resourceOwnerIds = new Set<string>();
    const stageRuntimeOwnerIds = new Set<string>();
    for (const record of records) {
      const channelType = this.chatChannelType(record);
      const ownerId = `${record.ownerId ?? ''}`.trim();
      if (!ownerId || !dtoByOwnerId.has(ownerId) || !this.supportsChatMetrics(channelType)) {
        continue;
      }
      const parts = this.chatOwnerParts(record);
      lookupByOwnerId.set(ownerId, {
        channelType,
        ownerId,
        viewerUserId: `${record.ownerUserId ?? ''}`.trim(),
        parts
      });
      const memberOwnerType = chatMemberOwnerType(channelType);
      if (memberOwnerType) {
        memberOwnersByKey.set(`${memberOwnerType}:${ownerId}`, { ownerType: memberOwnerType, ownerId });
      }
      if ((channelType === 'optionalSubEvent' || channelType === 'groupSubEvent') && parts.subEventId) {
        if (parts.eventId) {
          resourceOwnerIds.add(parts.eventId);
          stageRuntimeOwnerIds.add(parts.eventId);
        }
        resourceOwnerIds.add(ownerId);
        stageRuntimeOwnerIds.add(ownerId);
      }
    }

    const membersByOwnerKey = this.activityMembersRepository.queryRecordsByOwners([...memberOwnersByKey.values()]);
    const resourcesByMetricKey = this.resourceRecordsByMetricKey(
      this.activityResourcesRepository.queryRecordsByOwnerIds([...resourceOwnerIds])
    );
    const stageRuntimeByMetricKey = new Map(
      this.activitySubEventStageRuntimeRepository.queryRecordsByOwnerIds([...stageRuntimeOwnerIds])
        .map(record => [`${record.ownerId}:${record.subEventId}`, record] as const)
    );

    for (const [ownerIdKey, lookup] of lookupByOwnerId.entries()) {
      const { channelType, ownerId, viewerUserId, parts } = lookup;
      const memberOwnerType = chatMemberOwnerType(channelType);
      const roster = membersByOwnerKey.get(`${memberOwnerType}:${ownerId}`) ?? [];
      const members = memberOwnerType
        ? this.memberBucket(roster.filter(member => !this.chatsRepository.isHiddenPeer(viewerUserId, member.userId)))
        : null;
      const metrics: ChatMetricsDTO = {
        members,
        pendingTotal: members?.pending ?? 0
      };
      if ((channelType === 'optionalSubEvent' || channelType === 'groupSubEvent') && parts.subEventId) {
        const resourceRecords = this.metricResourceRecords(
          resourcesByMetricKey,
          viewerUserId,
          parts.eventId,
          ownerId,
          parts.subEventId
        );
        metrics.transport = this.assetBucket(resourceRecords, AppConstants.ASSET_TYPE_TRANSPORT);
        metrics.accommodation = this.assetBucket(resourceRecords, AppConstants.ASSET_TYPE_ACCOMMODATION);
        metrics.supplies = this.assetBucket(resourceRecords, AppConstants.ASSET_TYPE_SUPPLIES);
        metrics.groupsCount = this.countValue(
          stageRuntimeByMetricKey.get(`${parts.eventId}:${parts.subEventId}`)?.groupsCount
            ?? stageRuntimeByMetricKey.get(`${ownerId}:${parts.subEventId}`)?.groupsCount
        );
        metrics.pendingTotal = this.countValue(metrics.members?.pending)
          + this.countValue(metrics.transport?.pending)
          + this.countValue(metrics.accommodation?.pending)
          + this.countValue(metrics.supplies?.pending);
      }
      const dto = dtoByOwnerId.get(ownerIdKey);
      if (dto) {
        const viewer = roster.find(member => member.userId === viewerUserId && member.status === 'accepted');
        const canLeave = !!viewer && viewer.role !== 'Admin' && (channelType === 'mainEvent' || viewer.role !== 'Manager');
        const inviter = viewer?.invitedByUserId;
        const invitedByUserId = inviter && !this.chatsRepository.isHiddenPeer(viewerUserId, inviter) ? inviter : undefined;
        dtoByOwnerId.set(ownerIdKey, EventChatThreadMapper.withMetrics({ ...dto, canLeave, invitedByUserId }, metrics));
      }
    }
  }

  private metricChatRecord(record: Pick<ChatThreadRecord, 'channelType' | 'ownerId'>): boolean {
    const ownerId = `${record.ownerId ?? ''}`.trim();
    return !!ownerId && this.supportsChatMetrics(this.chatChannelType(record));
  }

  private resourceRecordsByMetricKey(records: readonly ActivitySubEventResourceRecord[]): Map<string, ActivitySubEventResourceRecord[]> {
    const result = new Map<string, ActivitySubEventResourceRecord[]>();
    for (const record of records) {
      const key = `${record.assetOwnerUserId}:${record.ownerId}:${record.subEventId}`;
      const bucket = result.get(key) ?? [];
      bucket.push(record);
      result.set(key, bucket);
    }
    return result;
  }

  private metricResourceRecords(
    recordsByKey: ReadonlyMap<string, ActivitySubEventResourceRecord[]>,
    viewerUserId: string,
    eventId: string,
    ownerId: string,
    subEventId: string
  ): ActivitySubEventResourceRecord[] {
    const byId = new Map<string, ActivitySubEventResourceRecord>();
    const keys = [
      eventId ? `${viewerUserId}:${eventId}:${subEventId}` : '',
      ownerId ? `${viewerUserId}:${ownerId}:${subEventId}` : ''
    ].filter(Boolean);
    for (const key of keys) {
      for (const record of recordsByKey.get(key) ?? []) {
        byId.set(record.id, record);
      }
    }
    return [...byId.values()];
  }

  private memberBucket(records: readonly ActivityMemberRecord[]): ChatMetricBucketDTO {
    const accepted = records.filter(record => record.status === 'accepted').length;
    const pending = records.filter(record => record.status === 'pending').length;
    return {
      accepted,
      pending,
      capacityMin: 0,
      capacityMax: Math.max(accepted, accepted + pending)
    };
  }

  private assetBucket(records: readonly ActivitySubEventResourceRecord[], type: AssetType): ChatMetricBucketDTO {
    let accepted = 0;
    let pending = 0;
    let capacityMin = 0;
    let capacityMax = 0;
    for (const record of records) {
      const assignedIds = ActivityResourceBuilder.cloneAssetAssignmentIds(record.assetAssignmentIds)[type] ?? [];
      const settings = ActivityResourceBuilder.cloneAssetSettingsByType(record.assetSettingsByType)[type] ?? {};
      if (type === AppConstants.ASSET_TYPE_SUPPLIES) {
        for (const entries of Object.values(record.supplyContributionEntriesByAssetId ?? {})) {
          accepted += (entries ?? []).reduce((sum, entry) => sum + this.countValue(entry.quantity), 0);
        }
        for (const item of Object.values(settings)) {
          capacityMin += this.countValue(item.capacityMin);
          capacityMax += this.countValue(item.capacityMax);
        }
        continue;
      }
      for (const assetId of assignedIds) {
        const setting = settings[assetId];
        const asset = this.assetsRepository.peekOwnedAssetById(record.assetOwnerUserId, assetId);
        capacityMin += this.countValue(setting?.capacityMin);
        capacityMax += this.countValue(setting?.capacityMax ?? asset?.capacityTotal);
        const counts = asset
          ? this.assetRequestCountsForMetric(asset, record.subEventId)
          : { accepted: 0, pending: 0 };
        accepted += counts.accepted;
        pending += counts.pending;
      }
    }
    return {
      accepted,
      pending,
      capacityMin,
      capacityMax: Math.max(capacityMin, capacityMax, accepted + pending)
    };
  }

  private assetRequestCountsForMetric(
    asset: ContractTypes.AssetDTO,
    subEventId: string
  ): { accepted: number; pending: number } {
    const normalizedSubEventId = `${subEventId ?? ''}`.trim();
    const scopedRequests = (asset.requests ?? [])
      .filter(request => ActivityResourceBuilder.isSubEventScopedAssetRequest(request, normalizedSubEventId));
    return {
      accepted: scopedRequests.filter(request => request.status === 'accepted').length,
      pending: scopedRequests.filter(request => request.status === 'pending').length
    };
  }

  private localChatForActiveUser(chatId: string, includeArchived = false): ChatThreadRecord | null {
    const activeUserId = this.resolveDemoActivityUserId(this.userProfileStore.activeUserId().trim());
    return this.chatsRepository.queryChatItemById(activeUserId, `${chatId ?? ''}`.trim(), includeArchived);
  }

  private abortError(): Error {
    const error = new Error('Request aborted.');
    error.name = 'AbortError';
    return error;
  }

  private chatMemberOwner(chat: ChatThreadRecord): ActivityContracts.ActivityMemberOwnerRef | null {
    const ownerType = chatMemberOwnerType(this.chatChannelType(chat));
    const ownerId = `${chat.ownerId ?? ''}`.trim();
    return ownerType && ownerId ? { ownerType, ownerId } : null;
  }

  private supportsChatMetrics(channelType: ContractTypes.ChatChannelType): boolean {
    return channelType === 'mainEvent'
      || channelType === 'optionalSubEvent'
      || channelType === 'groupSubEvent';
  }

  private chatChannelType(record: Pick<ChatThreadRecord, 'channelType' | 'ownerId'>): ContractTypes.ChatChannelType {
    if (
      record.channelType === 'mainEvent'
      || record.channelType === 'optionalSubEvent'
      || record.channelType === 'groupSubEvent'
      || record.channelType === 'serviceEvent'
      || record.channelType === 'campaign' || record.channelType === 'case'
      || record.channelType === 'contact'
      || record.channelType === 'groupSupport'
      || record.channelType === 'appSupport'
      || record.channelType === 'supportCase'
    ) {
      return record.channelType;
    }
    const parts = this.splitOwnerId(record.ownerId);
    if (parts.length >= 3) {
      return 'groupSubEvent';
    }
    if (parts.length === 2) {
      return 'optionalSubEvent';
    }
    return parts.length === 1 ? 'mainEvent' : 'general';
  }

  private chatOwnerParts(record: Pick<ChatThreadRecord, 'channelType' | 'ownerId'>): { eventId: string; subEventId: string; groupId: string } {
    const channelType = this.chatChannelType(record);
    const parts = this.splitOwnerId(record.ownerId);
    if (channelType === 'groupSubEvent') {
      return { eventId: parts[0] ?? '', subEventId: parts[1] ?? '', groupId: parts.slice(2).join(':') };
    }
    if (channelType === 'optionalSubEvent') {
      return { eventId: parts[0] ?? '', subEventId: parts.slice(1).join(':'), groupId: '' };
    }
    if (channelType === 'mainEvent') {
      return { eventId: `${record.ownerId ?? ''}`.trim(), subEventId: '', groupId: '' };
    }
    return { eventId: '', subEventId: '', groupId: '' };
  }

  private splitOwnerId(ownerId: string | null | undefined): string[] {
    return `${ownerId ?? ''}`.split(':').map(part => part.trim()).filter(Boolean);
  }

  private countValue(value: unknown): number {
    return Math.max(0, Math.trunc(Number(value) || 0));
  }

  private resolveDemoActivityUserId(userId: string): string {
    const normalizedUserId = userId.trim();
    if (normalizedUserId) {
      return normalizedUserId;
    }
    return this.usersRepository.queryAllUsers()[0]?.id ?? '';
  }
}
