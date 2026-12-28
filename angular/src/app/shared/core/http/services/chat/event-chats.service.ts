import { workspaceChatCounters } from '../../../common/workspace-chat-counters';
import { HttpParams } from '@angular/common/http';
import { Injectable } from '@angular/core';
import type { ListQuery } from '@fssrepository/myscoutee-components';
import { AppUtils } from '@fssrepository/myscoutee-base/app/shared/core/base/app-utils';
import { HttpChatsService, type HttpChatDto, type HttpChatMessageDto, type HttpChatMessageAttachmentDto } from '@fssrepository/myscoutee-base/app/shared/core/http/services/chat/chats.service';
import type { ChatDTO } from '@fssrepository/myscoutee-base/app/shared/core/contracts/chat/chat.interface';
import type * as ContractTypes from '../../../contracts';
import type { ChatMetricsDTO, ChatServiceEnsureInput } from '../../../contracts/chat/event-chat.interface';
import type * as ActivityContracts from '../../../contracts/common/activity.interface';
import { isAssetType, type AssetType } from '../../../common/workspace-constants';

interface EventChatResponse extends HttpChatDto {
  canLeave?: boolean;
  metrics?: ChatMetricsDTO | null;
  navigationContext?: ContractTypes.ChatNavigationContextDTO | null;
}

interface EventAttachmentResponse extends HttpChatMessageAttachmentDto {
  assetType?: AssetType | null;
}

interface HttpChatMemberDto {
  userId?: string | null;
  id?: string | null;
  name?: string | null;
  initials?: string | null;
  imageUrl?: string | null;
  avatarUrl?: string | null;
  gender?: string | null;
  city?: string | null;
  statusText?: string | null;
  role?: string | null;
  status?: string | null;
  pendingSource?: string | null;
  requestKind?: string | null;
  invitedByActiveUser?: boolean | null;
  invitedByUserId?: string | null;
  metAtIso?: string | null;
  actionAtIso?: string | null;
  metWhere?: string | null;
  profile?: ActivityContracts.ActivityMemberDTO['profile'];
}

interface HttpChatMembersPageResponseDto {
  items?: HttpChatMemberDto[] | null;
  total?: number | null;
  nextCursor?: string | null;
}

@Injectable({ providedIn: 'root' })
export class EventHttpChatsService extends HttpChatsService implements ActivityContracts.IChatsService {
  async queryChatSharedMessages(chat: ChatDTO, kind: 'event' | 'asset'): Promise<ContractTypes.ChatMessageDto[]> {
    const response = await this.http.get<HttpChatMessageDto[]>(
      `${this.apiBaseUrl}/activities/chats/${encodeURIComponent(chat.id)}/shared-messages`,
      { params: this.activeUserParams().set('kind', kind) }
    ).toPromise();
    return (response ?? []).map((message, index) => this.mapChatMessage(message, chat.id, index));
  }

  async queryChatMembers(chatId: string): Promise<ActivityContracts.ActivityMemberDTO[]> {
    const normalizedChatId = `${chatId ?? ''}`.trim();
    if (!normalizedChatId) {
      return [];
    }
    try {
      const response = await this.http
        .get<HttpChatMemberDto[] | null>(
          `${this.apiBaseUrl}/activities/chats/${encodeURIComponent(normalizedChatId)}/members`,
          { params: this.activeUserParams() }
        )
        .toPromise();
      return Array.isArray(response)
        ? response.map((member, index) => this.mapChatMember(member, normalizedChatId, index))
        : [];
    } catch {
      return [];
    }
  }

  async queryChatMembersPage(
    chatId: string,
    query: ListQuery
  ): Promise<ActivityContracts.ActivityMembersPageResultDTO> {
    const normalizedChatId = `${chatId ?? ''}`.trim();
    if (!normalizedChatId) {
      return { items: [], total: 0, nextCursor: null };
    }
    let params = this.activeUserParams().set('limit', `${Math.max(1, Math.trunc(Number(query.pageSize) || 16))}`);
    const cursor = `${query.cursor ?? ''}`.trim();
    if (cursor) {
      params = params.set('cursor', cursor);
    }
    if ((query.filters as { pendingOnly?: boolean } | undefined)?.pendingOnly === true) {
      params = params.set('pendingOnly', 'true');
    }
    try {
      const response = await this.http
        .get<HttpChatMembersPageResponseDto | null>(
          `${this.apiBaseUrl}/activities/chats/${encodeURIComponent(normalizedChatId)}/members/page`,
          { params }
        )
        .toPromise();
      const items = Array.isArray(response?.items)
        ? response.items.map((member, index) => this.mapChatMember(member, normalizedChatId, index))
        : [];
      return {
        items,
        total: Number.isFinite(response?.total) ? Math.max(0, Math.trunc(Number(response?.total))) : items.length,
        nextCursor: typeof response?.nextCursor === 'string' && response.nextCursor.trim()
          ? response.nextCursor.trim()
          : null
      };
    } catch {
      return { items: [], total: 0, nextCursor: null };
    }
  }

  async updateSupportCase(chat: ChatDTO, action: ContractTypes.SupportCaseAction): Promise<ChatDTO | null> {
    const normalizedChatId = `${chat.id ?? ''}`.trim();
    const userId = this.activeUserId();
    if (!normalizedChatId || !userId) {
      return null;
    }
    try {
      const response = await this.http
        .post<EventChatResponse | null>(
          `${this.apiBaseUrl}/activities/chats/${encodeURIComponent(normalizedChatId)}/support-case`,
          { userId, action },
          { params: this.withUserId(new HttpParams(), userId) }
        )
        .toPromise();
      return response ? this.cloneChatDTO(this.mapChatDTO(response, userId)) : null;
    } catch {
      return null;
    }
  }

  async ensureServiceChat(input: ChatServiceEnsureInput): Promise<ChatDTO | null> {
    const userId = this.activeUserId();
    const eventId = `${input.eventId ?? ''}`.trim();
    const targetUserId = `${input.targetUserId ?? ''}`.trim();
    if (!userId || (!['campaign', 'case', 'groupSupport'].includes(input.serviceContext) && (!eventId || !targetUserId || targetUserId === userId))) {
      return null;
    }
    try {
      const response = await this.http
        .post<EventChatResponse | null>(
          `${this.apiBaseUrl}/activities/chats/service`,
          {
            serviceContext: input.serviceContext,
            campaignId: input.campaignId ?? null,
            caseId: input.caseId ?? null,
            caseOfferId: input.caseOfferId ?? null,
            announcementId: input.announcementId ?? null,
            eventId,
            subEventId: `${input.subEventId ?? ''}`.trim() || null,
            assetId: `${input.assetId ?? ''}`.trim() || null,
            targetUserId,
            title: `${input.title ?? ''}`.trim(),
            lastMessage: `${input.lastMessage ?? ''}`.trim()
          },
          { params: this.withUserId(new HttpParams(), userId) }
        )
        .toPromise();
      if (!response) {
        return null;
      }
      return this.cloneChatDTO({
        ...this.mapChatDTO(response, userId),
        serviceContext: input.serviceContext === 'groupSupport' ? undefined : input.serviceContext
      });
    } catch {
      return null;
    }
  }

  protected override mapChatDTO(item: EventChatResponse, ownerUserId: string): ChatDTO {
    return { ...super.mapChatDTO(item, ownerUserId), ...this.eventFields(item) };
  }

  protected override cloneChatDTO(item: ChatDTO): ChatDTO {
    return { ...super.cloneChatDTO(item), ...this.eventFields(item) };
  }

  private eventFields(item: Pick<ChatDTO, 'metrics' | 'navigationContext' | 'canLeave'>) {
    return {
      canLeave: item.canLeave === true,
      metrics: this.cloneMetrics(item.metrics),
      navigationContext: this.cloneNavigationContext(item.navigationContext)
    };
  }

  protected override mapChatAttachment(attachment: EventAttachmentResponse): ContractTypes.ChatMessageAttachment {
    return { ...super.mapChatAttachment(attachment), assetType: isAssetType(attachment.assetType) ? attachment.assetType : null };
  }

  protected override toHttpChatAttachment(attachment: ContractTypes.ChatMessageAttachment): EventAttachmentResponse {
    return { ...super.toHttpChatAttachment(attachment), assetType: attachment.assetType ?? null };
  }

  protected override normalizeChatCounters(
    counters: ContractTypes.UserChatCountersDto | null | undefined
  ): ContractTypes.UserChatCountersDto {
    return workspaceChatCounters(counters);
  }

  private cloneNavigationContext(
    context: ContractTypes.ChatNavigationContextDTO | null | undefined
  ): ContractTypes.ChatNavigationContextDTO | null | undefined {
    if (!context) {
      return context;
    }
    return {
      ...context,
      subEvent: context.subEvent ? { ...context.subEvent } : context.subEvent,
      group: context.group ? { ...context.group } : context.group
    };
  }

  private cloneMetrics(metrics: ChatMetricsDTO | null | undefined): ChatMetricsDTO | null {
    return metrics
      ? {
          members: metrics.members ? { ...metrics.members } : null,
          transport: metrics.transport ? { ...metrics.transport } : null,
          accommodation: metrics.accommodation ? { ...metrics.accommodation } : null,
          supplies: metrics.supplies ? { ...metrics.supplies } : null,
          groupsCount: metrics.groupsCount ?? null,
          pendingTotal: Math.max(0, Math.trunc(Number(metrics.pendingTotal) || 0))
        }
      : null;
  }

  private mapChatMember(
    member: HttpChatMemberDto,
    chatId: string,
    index: number
  ): ActivityContracts.ActivityMemberDTO {
    const userId = this.normalizeHttpText(member.userId) || this.normalizeHttpText(member.id) || `chat-member-${index + 1}`;
    const name = this.normalizeHttpText(member.name) || userId;
    const initials = this.normalizeHttpText(member.initials) || AppUtils.initialsFromText(name);
    const gender = member.gender === 'woman' || member.gender === 'man' ? member.gender : 'man';
    const status = member.status === 'pending' || member.status === 'disqualified' ? member.status : 'accepted';
    const pendingSource = member.pendingSource === 'admin' || member.pendingSource === 'member' ? member.pendingSource : null;
    const requestKind = member.requestKind === 'invite'
      || member.requestKind === 'join'
      || member.requestKind === 'waitlist'
      || member.requestKind === 'waitlist-invite'
      ? member.requestKind
      : null;
    const avatarUrl = this.normalizeHttpMediaUrl(member.avatarUrl ?? member.imageUrl, 'small') ?? '';
    const nowIso = this.normalizeHttpText(member.actionAtIso)
      || this.normalizeHttpText(member.metAtIso)
      || new Date().toISOString();
    return {
      id: this.normalizeHttpText(member.id) || `chat:${chatId}:${userId}`,
      userId,
      name,
      initials,
      gender,
      city: this.normalizeHttpText(member.city),
      statusText: this.normalizeHttpText(member.statusText) || 'Chat member',
      role: member.role === 'Admin' || member.role === 'Manager' ? member.role : 'Member',
      status,
      pendingSource,
      requestKind,
      invitedByActiveUser: member.invitedByActiveUser === true,
      invitedByUserId: this.normalizeHttpText(member.invitedByUserId) || null,
      metAtIso: this.normalizeHttpText(member.metAtIso) || nowIso,
      actionAtIso: nowIso,
      metWhere: this.normalizeHttpText(member.metWhere) || 'Chat',
      avatarUrl,
      profile: member.profile ?? null
    };
  }
}
