import { LocalConversation } from '@fssrepository/myscoutee-base/app/shared/core/local/source/services/chat/chats.service';
import { workspaceChatCounters } from '../../../../common/workspace-chat-counters';
import { type ListQuery } from '@fssrepository/myscoutee-components';
import { LocalCommunityAnnouncementsRepository } from '../../repositories/community/community-announcements.repository';
import { LocalCommunityAccessService } from '../community/community-access.service';
import { WorkspaceNotificationsRepository } from '../../repositories/notifications/workspace-notifications.repository';
import { LocalCampaignsRepository } from '../../repositories/campaigns/campaigns.repository';
import { LocalCommunityCasesRepository } from '../../repositories/community/community-cases.repository';
import { canAccessCaseChat } from '../../entity/community/community-case.entity';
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
    this.assertChatSession(userId);
    const chat = this.chatsRepository.ensureContactChat(userId, targetUserId);
    await this.chatsRepository.flushToIndexedDb();
    return this.chatDto(chat);
  }

  async addContactChatMembers(chatId: string, userIds: readonly string[]): Promise<ChatDTO> {
    const userId = this.userProfileStore.activeUserId().trim();
    await this.waitForRouteDelay(WorkspaceLocalChatsService.CHAT_ROUTE);
    this.assertChatSession(userId);
    const chat = this.chatsRepository.addContactChatMembers(userId, chatId, userIds);
    await this.chatsRepository.flushToIndexedDb();
    return this.chatDto(chat);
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
    return this.withRouteDelay(WorkspaceLocalChatsService.CHAT_ROUTE, () => this.readChatById(chatId));
  }

  // Aggregate service calls reuse this projection without a second route delay.
  private async readChatById(chatId: string): Promise<ChatDTO | null> {
    const userId = this.resolveDemoActivityUserId(this.userProfileStore.activeUserId().trim());
    const record = this.chatsRepository.queryChatItemById(userId, chatId);
    return record ? this.chatDto(record) : null;
  }

  async queryActivitiesChatPage(
    userId: string,
    query: ListQuery<ChatFeedFilters>,
    signal?: AbortSignal
  ): Promise<ActivitiesChatPageResultDTO> {
    const response = await this.withRouteDelay(WorkspaceLocalChatsService.CHAT_ROUTE, async (): Promise<ActivitiesChatPageResultDTO> => {
      const ownerUserId = this.resolveDemoActivityUserId(userId);
      const page = EventChatThreadMapper.toDtoPage(this.chatsRepository.queryActivitiesChatPage(ownerUserId, query));
      this.populateChats(page.items);
      const activities = this.usersRepository.queryUserById(ownerUserId)?.activities;
      return {
        ...page,
        chats: this.countValue(activities?.chats),
        chatCounters: workspaceChatCounters(activities?.chat)
      };
    }, signal);
    signal?.throwIfAborted();
    return response;
  }

  async queryChatSharedMessages(chat: ChatDTO, kind: 'event' | 'asset'): Promise<ContractTypes.ChatMessageDto[]> {
    return this.withRouteDelay(WorkspaceLocalChatsService.CHAT_ROUTE, async (): Promise<ContractTypes.ChatMessageDto[]> => {
      const record = this.localChatForActiveUser(chat.id);
      if (!record) throw new Error('Chat unavailable');
      return this.chatsRepository.queryChatSharedMessages(record, kind);
    });
  }

  async queryChatMessagesPage(
    chat: ChatDTO,
    query: ListQuery
  ): Promise<ChatMessagesPageResultDTO> {
    return this.withRouteDelay(WorkspaceLocalChatsService.CHAT_ROUTE, async (): Promise<ChatMessagesPageResultDTO> => {
      const actor = this.userProfileStore.activeUserId();
      const record = this.localChatForActiveUser(chat.id, true);
      if (!record) throw new Error('Chat unavailable');
      const page = this.chatsRepository.queryChatMessagesPage(record, query);
      const targetMessageId = `${(query.filters as { targetMessageId?: string } | undefined)?.targetMessageId ?? ''}`.trim();
      const readReceipt = record.archivedAtIso ? null : await this.markLoadedChatMessagesRead(
        record, targetMessageId ? page.items.filter(message => message.id === targetMessageId) : page.items,
        !targetMessageId && !query.cursor && query.page === 0);
      return {
        ...page,
        readReceipt, notificationUnread: this.notifications.unreadCount(actor)
      };
    });
  }

  async syncChatHeader(
    chatId: string,
    knownRevision: number,
    signal?: AbortSignal
  ): Promise<ChatHeaderSyncResponseDTO> {
    const response = await this.withRouteDelay(WorkspaceLocalChatsService.CHAT_ROUTE, async (): Promise<ChatHeaderSyncResponseDTO> => {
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
    }, signal);
    signal?.throwIfAborted();
    return response;
  }

  private readonly communityAnnouncements = inject(LocalCommunityAnnouncementsRepository);
  private readonly communityAccess = inject(LocalCommunityAccessService);
  async ensureServiceChat(input: ChatServiceEnsureInput): Promise<ChatDTO | null> {
    const userId = this.userProfileStore.activeUserId().trim();
    await this.waitForRouteDelay(WorkspaceLocalChatsService.CHAT_ROUTE);
    this.assertChatSession(userId);
    const activeUserId = this.resolveDemoActivityUserId(userId);
    if (input.serviceContext === 'campaign' || input.serviceContext === 'case') {
      const profile = this.usersRepository.queryUserById(activeUserId);
      if (!profile) throw new Error('Chat unavailable');
      let chat: ChatDTO;
      if (input.serviceContext === 'campaign') {
        const campaign = this.campaigns.find(input.campaignId ?? '');
        if (!campaign || campaign.status !== 'published' || campaign.workspaceGroupId !== profile.workspaceGroupId
          || campaign.ownerUserId === activeUserId) throw new Error('Campaign unavailable');
        const rating = this.campaigns.ratingEvidenceByCampaign(activeUserId).get(campaign.id);
        if ((rating?.scoreGiven ?? rating?.rate ?? 0) <= 0) throw new Error('Rate the campaign before asking its organizer.');
        chat = { id: LocalCampaignsRepository.chatId(campaign.id, activeUserId), channelType: 'campaign', serviceContext: 'campaign',
          ownerId: campaign.id, title: campaign.title, avatar: 'W', memberIds: [activeUserId, campaign.ownerUserId],
          unread: 0, lastMessage: '', lastSenderId: '', ownerUserId: activeUserId };
      } else {
        const c = this.cases.findCase(input.caseId ?? '');
        if (!c || profile.workspaceGroupId !== COMMUNITY_BASE_GROUP_ID
          || !canAccessCaseChat(c, profile.accountUserId ?? profile.id, input.caseOfferId)) throw new Error('Case unavailable');
        this.chatsRepository.syncCaseChat(c);
        await this.chatsRepository.flushToIndexedDb();
        this.assertChatSession(userId);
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
    if (input.serviceContext === 'asset' && (!assetId || !subEventId)) {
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

  async queryChatMembersPage(
    chatId: string,
    query: ListQuery
  ): Promise<ActivityContracts.ActivityMembersPageResultDTO> {
    return this.withRouteDelay(WorkspaceLocalChatsService.CHAT_ROUTE, async (): Promise<ActivityContracts.ActivityMembersPageResultDTO> => {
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
    });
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
    this.assertChatSession(userId);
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
    this.assertChatSession(userId);
    const normalizedMutation = this.normalizeMutation(mutation);
    const record = this.localChatForActiveUser(chat.id);
    if (!record) throw new Error('Chat unavailable');
    return this.saveMutation(record, messageId, normalizedMutation);
  }

  async markChatRead(chat: ChatDTO, messageIds: readonly string[]): Promise<ContractTypes.ChatReadReceipt | null> {
    const userId = this.userProfileStore.activeUserId().trim();
    await this.waitForRouteDelay(WorkspaceLocalChatsService.CHAT_ROUTE);
    this.assertChatSession(userId);
    const record = this.localChatForActiveUser(chat.id);
    return record ? this.markReadInRepository(record, record.ownerUserId, messageIds) : null;
  }

  private markLoadedChatMessagesRead(
    record: ChatThreadRecord,
    messages: readonly ContractTypes.ChatMessageDto[],
    wholeChannel: boolean
  ): Promise<ContractTypes.ChatReadReceipt | null> {
    const messageIds: string[] = [];
    for (const message of messages) {
      const id = message.id?.trim();
      if (id && !message.mine && !message.readBy?.some(reader => reader.id?.trim() === record.ownerUserId)) {
        messageIds.push(id);
      }
    }
    return this.markReadInRepository(record, record.ownerUserId, messageIds, wholeChannel);
  }

  async updateSupportCase(chat: ChatDTO, action: ContractTypes.SupportCaseAction): Promise<ChatDTO | null> {
    return this.withRouteDelay(WorkspaceLocalChatsService.CHAT_ROUTE, async (): Promise<ChatDTO | null> => {
      const record = this.chatsRepository.updateSupportCase(chat, action);
      return record ? this.chatDto(record) : null;
    });
  }

  private chatDto(record: ChatThreadRecord): ChatDTO {
    const dto = EventChatThreadMapper.toDto(record);
    this.populateChats([dto]);
    return dto;
  }

  private populateChats(chats: ChatDTO[]): void {
    const owners = new Map<string, ActivityContracts.ActivityMemberOwnerRef>();
    const resourceIds = new Set<string>();
    const rooms = [];
    for (const chat of chats) {
      this.populateChatMembers(chat, this.usersRepository);
      const owner = this.chatMemberOwner(chat);
      if (!owner) continue;
      const { ownerId, ownerType } = owner;
      const key = `${ownerType}:${ownerId}`;
      owners.set(key, owner);
      const parts = ownerType === 'event' ? [] : this.splitOwnerId(ownerId);
      const eventId = parts[0];
      const subEventId = ownerType === 'group' ? parts[1] : parts.slice(1).join(':');
      if (subEventId) {
        resourceIds.add(eventId);
        resourceIds.add(ownerId);
      }
      rooms.push({ chat, key, ownerId, ownerType, eventId, subEventId });
    }
    if (!rooms.length) return;
    const membersByOwnerKey = this.activityMembersRepository.queryRecordsByOwners([...owners.values()]);
    const ids = [...resourceIds];
    const resourcesByMetricKey = this.resourceRecordsByMetricKey(
      ids.length ? this.activityResourcesRepository.queryRecordsByOwnerIds(ids) : []
    );
    const stageRuntimeByMetricKey = new Map(
      ids.length ? this.activitySubEventStageRuntimeRepository.queryRecordsByOwnerIds(ids)
        .map(record => [`${record.ownerId}:${record.subEventId}`, record] as const) : []
    );
    for (const { chat, key, ownerId, ownerType, eventId, subEventId } of rooms) {
      const viewerUserId = chat.ownerUserId?.trim() ?? '';
      const { members, viewer } = this.rosterMetrics(membersByOwnerKey.get(key) ?? [], viewerUserId);
      const metrics: ChatMetricsDTO = {
        members, pendingTotal: members.pending, transport: null, accommodation: null, supplies: null, groupsCount: null
      };
      if (subEventId) {
        const resourceRecords = this.metricResourceRecords(resourcesByMetricKey, viewerUserId, eventId, ownerId, subEventId);
        metrics.transport = this.assetBucket(resourceRecords, AppConstants.ASSET_TYPE_TRANSPORT);
        metrics.accommodation = this.assetBucket(resourceRecords, AppConstants.ASSET_TYPE_ACCOMMODATION);
        metrics.supplies = this.assetBucket(resourceRecords, AppConstants.ASSET_TYPE_SUPPLIES);
        metrics.groupsCount = this.countValue(
          stageRuntimeByMetricKey.get(`${eventId}:${subEventId}`)?.groupsCount
            ?? stageRuntimeByMetricKey.get(`${ownerId}:${subEventId}`)?.groupsCount
        );
        metrics.pendingTotal += metrics.transport.pending + metrics.accommodation.pending + metrics.supplies.pending;
      }
      chat.canLeave = !!viewer && viewer.role !== 'Admin' && (ownerType === 'event' || viewer.role !== 'Manager');
      const inviter = viewer?.invitedByUserId;
      chat.invitedByUserId = inviter && !this.chatsRepository.isHiddenPeer(viewerUserId, inviter) ? inviter : undefined;
      chat.metrics = metrics;
    }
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
    const keys = [`${viewerUserId}:${eventId}:${subEventId}`, `${viewerUserId}:${ownerId}:${subEventId}`];
    for (const key of keys) {
      for (const record of recordsByKey.get(key) ?? []) {
        byId.set(record.id, record);
      }
    }
    return [...byId.values()];
  }

  private rosterMetrics(records: readonly ActivityMemberRecord[], viewerId: string) {
    const members = { accepted: 0, pending: 0, capacityMin: 0, capacityMax: 0 };
    const viewer = records.reduce<ActivityMemberRecord | undefined>((current, member) => {
      if ((member.status === 'accepted' || member.status === 'pending')
        && !this.chatsRepository.isHiddenPeer(viewerId, member.userId)) {
        members[member.status]++;
        members.capacityMax++;
      }
      return current ?? (member.userId === viewerId && member.status === 'accepted' ? member : undefined);
    }, undefined);
    return { members, viewer };
  }

  private assetBucket(records: readonly ActivitySubEventResourceRecord[], type: AssetType): ChatMetricBucketDTO {
    let accepted = 0;
    let pending = 0;
    let capacityMin = 0;
    let capacityMax = 0;
    for (const record of records) {
      const assignedIds = record.assetAssignmentIds[type] ?? [];
      const settings = record.assetSettingsByType[type] ?? {};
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
        for (const request of asset?.requests ?? []) {
          if (!ActivityResourceBuilder.isSubEventScopedAssetRequest(request, record.subEventId)) continue;
          if (request.status === 'accepted') accepted++;
          if (request.status === 'pending') pending++;
        }
      }
    }
    return { accepted, pending, capacityMin, capacityMax: Math.max(capacityMin, capacityMax, accepted + pending) };
  }

  private assertChatSession(userId: string): void {
    if (this.userProfileStore.activeUserId().trim() !== userId) throw new Error('Chat session changed');
  }

  private localChatForActiveUser(chatId: string, includeArchived = false): ChatThreadRecord | null {
    const activeUserId = this.resolveDemoActivityUserId(this.userProfileStore.activeUserId().trim());
    return this.chatsRepository.queryChatItemById(activeUserId, chatId, includeArchived);
  }

  private chatMemberOwner(chat: Pick<ChatDTO, 'ownerId' | 'channelType'>): ActivityContracts.ActivityMemberOwnerRef | null {
    const ownerId = chat.ownerId?.trim();
    if (!ownerId) return null;
    if (chat.channelType && chat.channelType !== 'general') {
      const ownerType = chatMemberOwnerType(chat.channelType);
      return ownerType ? { ownerType, ownerId } : null;
    }
    const length = this.splitOwnerId(ownerId).length;
    if (!length) return null;
    return { ownerId, ownerType: length >= 3 ? 'group' : length === 2 ? 'subEvent' : 'event' };
  }

  private splitOwnerId(ownerId: string): string[] {
    return ownerId.split(':').map(part => part.trim()).filter(Boolean);
  }

  private countValue(value: unknown): number {
    return Math.max(0, Math.trunc(Number(value) || 0));
  }

  private resolveDemoActivityUserId(userId: string): string {
    return userId.trim() || this.usersRepository.firstDemoUserId();
  }
}
