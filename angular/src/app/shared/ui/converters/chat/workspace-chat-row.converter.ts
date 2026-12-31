import { UiDateUtils, type SingleRowData } from '@fssrepository/myscoutee-components';
import type { ChatChannelType, ChatDTO, SupportCaseStatus } from '@fssrepository/myscoutee-base/app/shared/core/contracts/chat/chat.interface';
import { chatMemberOwnerType } from '../../../core/contracts/chat/event-chat.interface';
import {
  ActivityChatSingleRowConverter,
  type ActivityChatSingleRowConverterOptions
} from '@fssrepository/myscoutee-base/app/shared/ui/converters/chat/activity-chat-single-row.converter';

export interface ActivityChatSingleRowData extends SingleRowData {
  chatRevision: number;
  chatOwnerStatus?: import('../../../core/contracts/common/activity.interface').ActivityEventStatus | null;
}

export interface WorkspaceChatRowOptions extends ActivityChatSingleRowConverterOptions {
  adminServiceMode?: boolean;
  translate?: (key: string) => string;
}

export class WorkspaceChatRowConverter extends ActivityChatSingleRowConverter {
  static override convertList(dtos: readonly ChatDTO[], options: WorkspaceChatRowOptions): ActivityChatSingleRowData[] {
    return dtos.map(dto => this.convert(dto, options));
  }

  static override convert(dto: ChatDTO, options: WorkspaceChatRowOptions): ActivityChatSingleRowData {
    const channel = dto.channelType === 'supportCase' ? 'general' : this.normalizeSmartListChannelType(dto.channelType);
    const systemSender = channel === 'mainEvent' && this.isSystemGeneratedRoomSender(dto);
    const systemAvatarUrl = systemSender ? this.systemAvatarUrl(dto.avatar) : null;
    const lastSender = systemSender ? null : this.resolveLastSender(dto, options);
    const row = this.chatRow(dto, options, lastSender);
    const distanceMetersExact = Number.isFinite(Number(dto.distanceMetersExact))
      ? Math.max(0, Math.trunc(Number(dto.distanceMetersExact)))
      : undefined;
    const status = dto.supportCase?.status;
    const supportStatus = status && Object.hasOwn(this.supportCases, status) ? status : null;
    const supportAssigneeName = dto.supportCase?.assignee?.name ?? null;
    const showSupportControls = options.adminServiceMode === true && supportStatus !== null;
    const channelType = supportStatus ? 'supportCase' : channel;
    const toneClass = this.toneClass(dto, channel);
    const supportTone = showSupportControls ? this.supportCases[supportStatus].tone : null;
    const eventUnderReview = dto.ownerStatus === 'DR';
    const badgeLabel = showSupportControls
      ? this.supportCaseBadgeLabel(supportStatus, supportAssigneeName, options.translate)
      : eventUnderReview ? options.translate?.('activities.chat.event.status.underReview') ?? 'Under review' : '';
    const ownerId = `${dto.ownerId ?? ''}`.trim();
    const groupChannelLabel = channelType === 'groupSubEvent' ? this.groupChannelLabel(dto) : '';
    const groupParentLabel = channelType === 'groupSubEvent' ? this.groupParentLabel(dto) : '';
    const title = systemSender ? options.translate?.('chat.system.sender.label') ?? 'MyScoutee System' : row.title;

    return {
      ...row,
      chatRevision: Math.max(1, Math.trunc(Number(dto.revision) || 1)),
      chatOwnerStatus: dto.ownerStatus ?? null,
      ownerId: ownerId || null,
      smartListKey: this.rowKey(channelType, ownerId, dto.id),
      status: supportStatus ?? channelType,
      distanceMetersExact,
      title,
      subtitle: groupChannelLabel || row.subtitle,
      detail: groupParentLabel || row.detail,
      metaRows: groupParentLabel && row.detail ? [row.detail] : [],
      avatarUrl: systemSender ? systemAvatarUrl : row.avatarUrl,
      avatarInitials: systemSender ? null : row.avatarInitials,
      avatarToneClass: systemSender && !systemAvatarUrl ? 'notification-system-avatar' : row.avatarToneClass,
      avatarAriaLabel: title,
      icon: systemSender && !systemAvatarUrl ? 'auto_awesome' : null,
      memberCount: showSupportControls ? 0 : row.memberCount,
      toneClass,
      palette: channelType === 'case' ? 'gold' : row.palette,
      surfaceTone: supportTone ?? this.chatSurfaceTone(toneClass),
      badges: supportTone
        ? [{
          label: badgeLabel,
          title: badgeLabel,
          tone: supportTone,
          position: 'top-right'
        }]
        : eventUnderReview
          ? [{
            label: badgeLabel,
            title: badgeLabel,
            tone: 'warning',
            position: 'inline',
            className: 'event-chat-owner-status-badge'
          }]
          : [],
      menuActions: showSupportControls
        ? this.supportCaseMenuActionIds(supportStatus)
        : dto.channelType === 'contact' && row.menuActions.length > 0
          ? ['inviteMembers', ...row.menuActions]
          : ownerId && chatMemberOwnerType(dto.channelType) && dto.memberIds.includes(options.activeUser.id)
            ? ['inviteMembers', ...(row.blockTarget ? ['blockUser'] : []), ...(dto.canLeave ? ['leaveResource'] : [])]
            : row.menuActions
    };
  }

  static usesOwnerIdentity(channel: ChatChannelType | null | undefined): boolean {
    return chatMemberOwnerType(channel) !== null;
  }

  static smartListKeyForIdentity(
    channelType: ChatChannelType | null | undefined,
    ownerId: string | null | undefined,
    fallbackId: string | null | undefined
  ): string {
    return this.rowKey(this.normalizeSmartListChannelType(channelType), ownerId?.trim() ?? '', fallbackId);
  }

  private static rowKey(channel: ChatChannelType, owner: string, fallbackId: string | null | undefined): string {
    const fallback = fallbackId?.trim() ?? '';
    const id = this.usesOwnerIdentity(channel) ? owner || fallback : fallback || owner;
    return id ? `chats:${channel}:${id}` : 'chats:';
  }

  private static groupChannelLabel(dto: ChatDTO): string {
    const configured = `${dto.navigationContext?.group?.name ?? ''}`.trim();
    if (configured) {
      return configured;
    }
    const title = `${dto.title ?? ''}`.trim();
    return title
      .replace(/[·-]\s*group channel$/i, '')
      .trim() || 'Group';
  }

  private static groupParentLabel(dto: ChatDTO): string {
    const navigation = dto.navigationContext;
    if (!navigation) {
      return '';
    }
    const timeframe = UiDateUtils.dateTimeRangeLabel(
      navigation.subEvent?.startAt,
      navigation.subEvent?.endAt,
      ''
    );
    const parts = [
      `${navigation.eventTitle ?? ''}`.trim(),
      `${navigation.subEvent?.name ?? ''}`.trim(),
      timeframe
    ].filter(Boolean);
    const seen = new Set<string>();
    return parts.filter(part => {
      const key = part.toLocaleLowerCase('en-US');
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }).join(' · ');
  }

  private static readonly supportCases = {
    pending: { key: 'activities.support.case.status.pending', tone: 'warning' },
    picked: { key: 'activities.support.case.status.picked', tone: 'info' },
    warned: { key: 'activities.support.case.status.warned', tone: 'warning' },
    solved: { key: 'activities.support.case.status.solved', tone: 'success' },
    blocked: { key: 'activities.support.case.status.blocked', tone: 'danger' }
  } as const;

  private static supportCaseBadgeLabel(
    status: SupportCaseStatus,
    assigneeName: string | null | undefined,
    translate: ((key: string) => string) | undefined
  ): string {
    const resolvedAssigneeName = `${assigneeName ?? ''}`.trim();
    const t = translate ?? ((key: string) => key);
    if (resolvedAssigneeName) {
      return `${t('activities.support.case.assignee.by')} ${resolvedAssigneeName}`.trim();
    }
    return t(this.supportCases[status].key);
  }

  private static supportCaseMenuActionIds(status: SupportCaseStatus): readonly string[] {
    if (status === 'solved' || status === 'blocked') {
      return ['supportReopen'];
    }
    if (status === 'picked' || status === 'warned') {
      return ['supportUnpick', 'supportSolve', 'supportBlock'];
    }
    return ['supportPick', 'supportSolve', 'supportBlock'];
  }

  private static chatSurfaceTone(toneClass: string): SingleRowData['surfaceTone'] {
    if (toneClass.includes('activities-card-chat-group-sub-event')) {
      return 'success';
    }
    if (toneClass.includes('activities-card-chat-optional-sub-event')) {
      return 'warning';
    }
    if (toneClass.includes('activities-card-chat-service-notification')) {
      return 'danger';
    }
    if (
      toneClass.includes('activities-card-chat-service-event')
      || toneClass.includes('activities-card-chat-service-asset')
    ) {
      return 'neutral';
    }
    if (toneClass.includes('activities-card-chat-main-event')) {
      return 'info';
    }
    return 'default';
  }

  private static normalizeSmartListChannelType(channelType: ChatChannelType | null | undefined): ChatChannelType {
    if (
      channelType === 'mainEvent'
      || channelType === 'optionalSubEvent'
      || channelType === 'groupSubEvent'
      || channelType === 'serviceEvent'
      || channelType === 'campaign' || channelType === 'case'
      || channelType === 'contact'
      || channelType === 'groupSupport'
      || channelType === 'appSupport'
      || channelType === 'supportCase'
      || channelType === 'general'
    ) {
      return channelType;
    }
    return 'general';
  }

  private static toneClass(dto: ChatDTO, channelType: ChatChannelType): string {
    if (channelType === 'mainEvent') {
      return 'activities-card-chat-main-event';
    }
    if (channelType === 'optionalSubEvent') {
      return 'activities-card-chat-optional-sub-event';
    }
    if (channelType === 'groupSubEvent') {
      return 'activities-card-chat-group-sub-event';
    }
    if (channelType === 'serviceEvent') {
      return this.serviceChatToneClass(dto);
    }
    if (channelType === 'groupSupport') return 'activities-card-chat-group-sub-event';
    if (channelType === 'appSupport') {
      return 'activities-card-chat-service-notification';
    }
    return '';
  }

  private static serviceChatToneClass(dto: ChatDTO): string {
    if (
      dto.serviceContext === 'notification'
      || dto.title.startsWith('Notify Participants')
      || dto.lastMessage.toLowerCase().includes('notification channel')
    ) {
      return 'activities-card-chat-service-notification';
    }
    if (dto.serviceContext === 'asset' || dto.id.startsWith('c-service-asset-') || dto.title.startsWith('Asset Service')) {
      return 'activities-card-chat-service-asset';
    }
    return 'activities-card-chat-service-event';
  }

  private static isSystemGeneratedRoomSender(dto: ChatDTO): boolean {
    const eventId = `${dto.eventId ?? dto.ownerId ?? ''}`.trim();
    return eventId.startsWith('random-room:')
      && !`${dto.lastSenderId ?? ''}`.trim();
  }

  private static systemAvatarUrl(value: string | null | undefined): string | null {
    const normalized = `${value ?? ''}`.trim();
    return /^(?:https?:\/\/|\/|data:image\/)/i.test(normalized) ? normalized : null;
  }
}
