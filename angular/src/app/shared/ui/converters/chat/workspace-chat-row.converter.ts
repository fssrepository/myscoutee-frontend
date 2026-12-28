import { UiDateUtils, type SingleRowData, type UiListConverter } from '@fssrepository/myscoutee-components';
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
    const systemSender = this.isSystemGeneratedRoomSender(dto);
    const systemAvatarUrl = systemSender ? this.systemAvatarUrl(dto.avatar) : null;
    const lastSender = systemSender ? null : this.resolveLastSender(dto, options);
    const row = this.chatRow(dto, options, lastSender);
    const distanceMetersExact = Number.isFinite(Number(dto.distanceMetersExact))
      ? Math.max(0, Math.trunc(Number(dto.distanceMetersExact)))
      : undefined;
    const supportStatus = this.supportStatus(dto.supportCase?.status);
    const supportAssigneeName = dto.supportCase?.assignee?.name ?? null;
    const showSupportControls = options.adminServiceMode === true && Boolean(supportStatus);
    const channelType = supportStatus ? 'supportCase' : this.normalizeChannelType(dto);
    const eventUnderReview = dto.ownerStatus === 'DR';
    const ownerId = `${dto.ownerId ?? ''}`.trim();
    const groupChannelLabel = channelType === 'groupSubEvent' ? this.groupChannelLabel(dto) : '';
    const groupParentLabel = channelType === 'groupSubEvent' ? this.groupParentLabel(dto) : '';
    const title = systemSender ? options.translate?.('chat.system.sender.label') ?? 'MyScoutee System' : row.title;

    return {
      ...row,
      chatRevision: Math.max(1, Math.trunc(Number(dto.revision) || 1)),
      chatOwnerStatus: dto.ownerStatus ?? null,
      ownerId: ownerId || null,
      smartListKey: this.smartListKeyForIdentity(channelType, ownerId, dto.id),
      status: supportStatus ?? channelType,
      dateIso: dto.dateIso ?? '2026-02-21T09:00:00',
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
      toneClass: this.toneClass(dto),
      palette: channelType === 'case' ? 'gold' : row.palette,
      surfaceTone: showSupportControls
        ? this.supportCaseSurfaceTone(supportStatus)
        : this.chatSurfaceTone(dto),
      badges: showSupportControls
        ? [{
          label: this.supportCaseBadgeLabel(supportStatus, supportAssigneeName, options.translate),
          title: this.supportCaseBadgeLabel(supportStatus, supportAssigneeName, options.translate),
          tone: this.supportCaseBadgeTone(supportStatus),
          position: 'top-right'
        }]
        : eventUnderReview
          ? [{
            label: options.translate?.('activities.chat.event.status.underReview') ?? 'Under review',
            title: options.translate?.('activities.chat.event.status.underReview') ?? 'Under review',
            tone: 'warning',
            position: 'inline',
            className: 'event-chat-owner-status-badge'
          }]
          : [],
      menuActions: showSupportControls
        ? this.supportCaseMenuActionIds(supportStatus)
        : dto.channelType === 'contact' && dto.memberIds.includes(options.activeUser.id)
          ? ['inviteMembers', ...row.menuActions]
          : ownerId && chatMemberOwnerType(dto.channelType) && dto.memberIds.includes(options.activeUser.id)
            ? ['inviteMembers', ...(row.blockTarget ? ['blockUser'] : []), ...(dto.canLeave ? ['leaveResource'] : [])]
            : row.menuActions
    };
  }

  static smartListKeyForIdentity(
    channelType: ChatChannelType | null | undefined,
    ownerId: string | null | undefined,
    fallbackId: string | null | undefined
  ): string {
    const normalizedOwnerId = `${ownerId ?? ''}`.trim();
    const normalizedFallbackId = `${fallbackId ?? ''}`.trim();
    const normalizedChannelType = this.normalizeSmartListChannelType(channelType);
    const usesOwnerIdentity = normalizedChannelType === 'mainEvent'
      || normalizedChannelType === 'optionalSubEvent'
      || normalizedChannelType === 'groupSubEvent';
    const identity = usesOwnerIdentity
      ? normalizedOwnerId || normalizedFallbackId
      : normalizedFallbackId || normalizedOwnerId;
    const rowIdentity = identity ? `${normalizedChannelType}:${identity}` : '';
    return `chats:${rowIdentity || normalizedFallbackId}`;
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
    return parts.filter((part, index) => (
      parts.findIndex(candidate => candidate.toLocaleLowerCase('en-US') === part.toLocaleLowerCase('en-US')) === index
    )).join(' · ');
  }

  private static supportStatus(status: string | null | undefined): SupportCaseStatus | null {
    if (status === 'pending' || status === 'warned' || status === 'picked' || status === 'solved' || status === 'blocked') {
      return status;
    }
    return null;
  }

  private static supportCaseLabelKey(status: string | null | undefined): string {
    if (status === 'picked') {
      return 'activities.support.case.status.picked';
    }
    if (status === 'warned') {
      return 'activities.support.case.status.warned';
    }
    if (status === 'solved') {
      return 'activities.support.case.status.solved';
    }
    if (status === 'blocked') {
      return 'activities.support.case.status.blocked';
    }
    return 'activities.support.case.status.pending';
  }

  private static supportCaseBadgeLabel(
    status: SupportCaseStatus | null,
    assigneeName: string | null | undefined,
    translate: ((key: string) => string) | undefined
  ): string {
    const resolvedAssigneeName = `${assigneeName ?? ''}`.trim();
    const t = translate ?? ((key: string) => key);
    if (resolvedAssigneeName) {
      return `${t('activities.support.case.assignee.by')} ${resolvedAssigneeName}`.trim();
    }
    return t(this.supportCaseLabelKey(status));
  }

  private static supportCaseBadgeTone(status: SupportCaseStatus | null): NonNullable<SingleRowData['surfaceTone']> {
    switch (status) {
      case 'warned':
        return 'warning';
      case 'picked':
        return 'info';
      case 'solved':
        return 'success';
      case 'blocked':
        return 'danger';
      default:
        return 'warning';
    }
  }

  private static supportCaseSurfaceTone(status: SupportCaseStatus | null): SingleRowData['surfaceTone'] {
    return this.supportCaseBadgeTone(status);
  }

  private static supportCaseMenuActionIds(status: SupportCaseStatus | null): readonly string[] {
    if (status === 'solved' || status === 'blocked') {
      return ['supportReopen'];
    }
    if (status === 'picked' || status === 'warned') {
      return ['supportUnpick', 'supportSolve', 'supportBlock'];
    }
    return ['supportPick', 'supportSolve', 'supportBlock'];
  }

  private static chatSurfaceTone(dto: ChatDTO): SingleRowData['surfaceTone'] {
    const toneClass = this.toneClass(dto);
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

  private static normalizeChannelType(dto: Pick<ChatDTO, 'channelType'>): ChatChannelType {
    if (
      dto.channelType === 'mainEvent'
      || dto.channelType === 'optionalSubEvent'
      || dto.channelType === 'groupSubEvent'
      || dto.channelType === 'serviceEvent'
      || dto.channelType === 'campaign' || dto.channelType === 'case'
      || dto.channelType === 'contact'
      || dto.channelType === 'groupSupport'
      || dto.channelType === 'appSupport'
    ) {
      return dto.channelType;
    }
    return 'general';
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

  private static toneClass(dto: ChatDTO): string {
    const channelType = this.normalizeChannelType(dto);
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
    return this.normalizeChannelType(dto) === 'mainEvent'
      && eventId.startsWith('random-room:')
      && !`${dto.lastSenderId ?? ''}`.trim();
  }

  private static systemAvatarUrl(value: string | null | undefined): string | null {
    const normalized = `${value ?? ''}`.trim();
    return /^(?:https?:\/\/|\/|data:image\/)/i.test(normalized) ? normalized : null;
  }
}

export const workspaceChatRowConverter =
  WorkspaceChatRowConverter satisfies UiListConverter<ChatDTO, ActivityChatSingleRowData, WorkspaceChatRowOptions>;
