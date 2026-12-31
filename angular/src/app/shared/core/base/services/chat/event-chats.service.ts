import { TRANSPORT_ADAPTERS, HTTP_ADAPTER, LOCAL_ADAPTER, type AdapterInstance } from '../../product-adapters';
import { Injectable, inject } from '@angular/core';

import type * as ContractTypes from '../../../contracts';
import { AppUtils } from '@fssrepository/myscoutee-base/app/shared/core/base/app-utils';
import type { ListQuery, PageResult } from '@fssrepository/myscoutee-components';
import type { ChatFeedFilters } from '../../../contracts';
import type { ChatDTO, ChatHeaderSyncResponseDTO } from '@fssrepository/myscoutee-base/app/shared/core/contracts/chat/chat.interface';
import type { ChatServiceEnsureInput } from '../../../contracts/chat/event-chat.interface';
import type { IChatsService } from '../../../contracts/common/activity.interface';

import { ChatTransport } from '@fssrepository/myscoutee-base/app/shared/core/base/services/chat/chats.service';
import type * as ActivityContracts from '../../../contracts/common/activity.interface';
type ChatMessagesLoadContext = {
  readReceipt?: ContractTypes.ChatReadReceipt | null;
  notificationUnread?: number | null;
};

@Injectable({
  providedIn: 'root'
})
export class EventChatsService extends ChatTransport implements IChatsService {
  private readonly transportAdapters = inject(TRANSPORT_ADAPTERS);
  private readonly localChatsService = this.transportAdapters.reference(LOCAL_ADAPTER.CHATS);
  private readonly httpChatsService = this.transportAdapters.reference(HTTP_ADAPTER.CHATS);

  protected get chatsService(): AdapterInstance<typeof LOCAL_ADAPTER.CHATS> | AdapterInstance<typeof HTTP_ADAPTER.CHATS> {
    return this.resolveRouteService(EventChatsService.CHAT_ROUTE, this.localChatsService, this.httpChatsService);
  }

  async ensureContactChat(targetUserId: string): Promise<ChatDTO> {
    return this.chatsService.ensureContactChat(targetUserId);
  }

  async addContactChatMembers(chatId: string, userIds: readonly string[]): Promise<ChatDTO> {
    return this.chatsService.addContactChatMembers(chatId, userIds);
  }

  async loadChatMessagesResult(
    chat: ChatDTO,
    query?: ListQuery
  ): Promise<PageResult<ContractTypes.ChatMessageDto, ChatMessagesLoadContext>> {
    query ??= { page: 0, pageSize: Number.MAX_SAFE_INTEGER };
    const page = await this.queryChatMessagesPage(chat, query);
    return {
      items: page.items,
      total: page.total,
      nextCursor: page.nextCursor ?? null,
      context: page.readReceipt || Number.isFinite(page.notificationUnread)
        ? {
            readReceipt: page.readReceipt ?? null,
            notificationUnread: page.notificationUnread ?? null
          }
        : undefined
    };
  }

  async queryChatSharedMessages(chat: ChatDTO, kind: 'event' | 'asset'): Promise<ContractTypes.ChatMessageDto[]> {
    return this.chatsService.queryChatSharedMessages(chat, kind);
  }

  async syncChatHeader(
    chatId: string,
    knownRevision: number,
    signal?: AbortSignal
  ): Promise<ChatHeaderSyncResponseDTO> {
    return this.chatsService.syncChatHeader(chatId, knownRevision, signal);
  }

  pollIntervalMs(): number {
    return this.routeDelay.resolveIntervalMs(EventChatsService.CHAT_ROUTE, 30_000);
  }

  async queryChatMemberEntriesPage(
    chatId: string,
    query: ListQuery
  ): Promise<ActivityContracts.ActivityMembersPageResultDTO> {
    const normalizedChatId = `${chatId ?? ''}`.trim();
    if (!normalizedChatId) {
      return { items: [], total: 0, nextCursor: null };
    }
    return this.chatsService.queryChatMembersPage(normalizedChatId, query);
  }

  async updateSupportCase(chat: ChatDTO, action: ContractTypes.SupportCaseAction): Promise<ChatDTO | null> {
    return this.chatsService.updateSupportCase(chat, action);
  }

  async ensureServiceChat(input: ChatServiceEnsureInput): Promise<ChatDTO | null> {
    return this.routeDelay.withRequestTimeout(
      EventChatsService.CHAT_ROUTE, this.chatsService.ensureServiceChat(input)
    );
  }

  buildActivityServiceChat(input: {
    activeUserId: string;
    eventId: string;
    ownerId: string;
    title: string;
    actionLabel: string;
    creatorName?: string | null;
    notification: boolean;
  }): ChatDTO {
    const creatorName = `${input.creatorName ?? ''}`.trim();

    return {
      id: `c-service-event-${input.eventId}-${input.activeUserId}`,
      avatar: AppUtils.initialsFromText(creatorName || input.title),
      title: `${input.actionLabel.trim() || 'Contact Organizer'} · ${input.title}`,
      lastMessage: input.notification
        ? 'Notification channel for cancellations, postponements, and urgent event updates.'
        : `Service chat with the organizer for ${input.title}.`,
      lastSenderId: input.ownerId,
      memberIds: input.activeUserId === input.ownerId ? [input.activeUserId] : [input.activeUserId, input.ownerId],
      unread: 0,
      dateIso: new Date().toISOString(),
      channelType: 'serviceEvent',
      serviceContext: input.notification ? 'notification' : 'event',
      ownerId: input.eventId,
      ownerUserId: input.activeUserId
    };
  }

  async queryActivitiesChatPage(
    userId: string,
    query: ListQuery<ChatFeedFilters>,
    signal?: AbortSignal
  ): Promise<PageResult<ChatDTO, {
    chats?: number;
    chatCounters?: ContractTypes.UserChatCountersDto;
  }>> {
    const page = await this.chatsService.queryActivitiesChatPage(userId, query, signal);
    return {
      items: page.items,
      total: page.total,
      nextCursor: page.nextCursor ?? null,
      context: {
        chats: page.chats,
        chatCounters: page.chatCounters
      }
    };
  }
}
