import { UiDateUtils, type InfoCardData, type SmartListCalendarBadgeColors, type UiListConverter } from '@fssrepository/myscoutee-components';
import { contentModerationBadge } from '../content/content-moderation-badge';
import { AppUtils } from '@fssrepository/myscoutee-base/app/shared/core/base/app-utils';
import type {
  ActivityEventDTO,
  ActivityMemberOwnerRef,
  ActivityMembersSummaryDto
} from '../../../core/contracts/common/activity.interface';
import type {
  EventVisibility
} from '../../../core/common/workspace-constants';

export interface ActivityEventInfoCardConverterOptions {
  activeUserId?: string | null;
  groupLabel?: string | null;
  trashView?: boolean;
  state?: InfoCardData['state'];
  translateParams?: (
    key: string,
    values: Record<string, string | number>,
    fallback?: string | null
  ) => string;
}

export interface ActivityEventInfoCardSummaryOptions {
  capacityByRowId?: Readonly<Record<string, string | null | undefined>>;
  pendingMembersByRowId?: Readonly<Record<string, number | null | undefined>>;
  capacityTotal?: number | null;
}

export interface ActivityEventInfoCard extends InfoCardData {
  endAtIso?: string;
}

export class ActivityEventInfoCardConverter {
  static readonly calendarColors: Readonly<Record<string, SmartListCalendarBadgeColors>> = Object.fromEntries([
    ...(['review', 'blocked', 'deleted', 'inactive', 'orange', 'teal', 'purple', 'danger', 'full'] as const)
      .map(badgeTone => [`badge:${badgeTone}`, {badgeTone}]),
    ...(['draft', 'system', 'pending', 'published', 'series'] as const)
      .map(surfaceTone => [surfaceTone, {surfaceTone}])
  ]);
  static calendarColorKey(card: InfoCardData): string | null {
    const badgeKey = `badge:${card.mediaEnd?.tone}`;
    if (this.calendarColors[badgeKey]) return badgeKey;
    return card.surfaceTone && this.calendarColors[card.surfaceTone] ? card.surfaceTone : null;
  }
  static convert(
    dto: ActivityEventDTO,
    options: ActivityEventInfoCardConverterOptions = {}
  ): ActivityEventInfoCard {
    const activeUserId = options.activeUserId?.trim() ?? '';
    const status = this.statusCode(dto.status);
    const invited = this.includesUserId(dto.invitedMemberUserIds, activeUserId);
    const pendingRequest = this.hasPendingRequest(dto, activeUserId);
    const pending = status === 'UR' || status === 'B' || pendingRequest;
    const statusBadgeLabelKey = this.statusBadgeLabelKey(status, dto, activeUserId, pendingRequest);
    const moderation = contentModerationBadge(dto.moderationStatus);
    const surfaceStatus = status === 'B' && moderation ? 'A' : status;
    const trashView = options.trashView === true;
    const title = dto.title;
    const profileUserId = this.profileUserId(dto);

    return {
      id: dto.id,
      smartListKey: this.smartListKey(dto),
      dateIso: dto.startAtIso,
      endAtIso: dto.endAtIso,
      distanceMetersExact: this.distanceMeters(dto),
      status,
      ownerId: profileUserId,
      ownerUserId: profileUserId,
      groupLabel: options.groupLabel ?? null,
      title,
      surfaceTone: trashView ? 'deleted' : this.surfaceTone(surfaceStatus, dto, activeUserId, invited || pendingRequest),
      imageUrl: dto.imageUrl?.trim() || null,
      placeholderLabel: dto.imageUrl?.trim() ? null : title,
      metaRows: [
        ...this.currentStageMetaRows(dto, options),
        UiDateUtils.dateTimeRangeLabel(dto.startAtIso, dto.endAtIso, dto.timeframe || 'Date unavailable'),
        ...this.locationMetaRows(dto)
      ],
      description: invited
        ? null
        : dto.eventType === 'slot'
          ? `Slot occurrence${dto.subtitle ? ' · ' + dto.subtitle : ''}`
          : dto.subtitle,
      footerChips: this.footerChips(dto, pending),
      descriptionLines: 2,
      leadingIcon: {
        icon: this.leadingIcon(dto, status, pending, invited)
      },
      mediaStart: this.mediaStart(dto, profileUserId),
      mediaEnd: dto.cancelled ? {
        variant: 'badge', tone: 'orange', icon: 'event_busy',
        label: dto.cancellationRefundsPending ? 'event.cancellation.processing' : 'event.cancelled',
        ariaLabel: 'event.cancelled', interactive: false
      } : moderation ?? {
        variant: 'badge',
        tone: trashView ? 'deleted' : this.mediaEndTone(status, dto, invited),
        label: statusBadgeLabelKey || this.capacityLabel(dto),
        ariaLabel: statusBadgeLabelKey || 'open.members',
        interactive: !statusBadgeLabelKey,
        pendingCount: statusBadgeLabelKey ? 0 : this.pendingMemberCount(dto)
      },
      hasMenuOptions: status === 'T' || !!dto.id,
      menuBadgeCount: Math.max(0, Math.trunc(Number(dto.activity) || 0)),
      clickable: false,
      state: options.state ?? 'default'
    };
  }

  static convertList(
    dtos: readonly ActivityEventDTO[],
    options: ActivityEventInfoCardConverterOptions = {}
  ): ActivityEventInfoCard[] {
    return dtos.map(dto => this.convert(dto, options));
  }

  static toActivityMembersOwner(card: Pick<InfoCardData, 'id'>): ActivityMemberOwnerRef {
    return {
      ownerType: 'event',
      ownerId: card.id
    };
  }

  static toActivityMembersSummary(
    card: InfoCardData,
    options: ActivityEventInfoCardSummaryOptions = {}
  ): ActivityMembersSummaryDto | null {
    const capacity = this.parseCapacityLabel(
      options.capacityByRowId?.[card.id] ?? card.mediaEnd?.label
    );
    const acceptedMembers = capacity?.acceptedMembers ?? 0;
    const pendingMembers = this.summaryPendingMembers(card, options);
    const capacityTotal = Math.max(
      acceptedMembers,
      capacity?.capacityTotal ?? this.normalizeCount(options.capacityTotal) ?? acceptedMembers
    );
    if (acceptedMembers <= 0 && pendingMembers <= 0 && capacityTotal <= 0) {
      return null;
    }
    return {
      ...this.toActivityMembersOwner(card),
      acceptedMembers,
      pendingMembers,
      capacityTotal,
      acceptedMemberUserIds: [],
      pendingMemberUserIds: []
    };
  }

  private static locationMetaRows(dto: ActivityEventDTO): string[] {
    const location = `${dto.location ?? dto.creatorCity ?? ''}`.trim();
    const distanceLabel = this.distanceLabel(dto);
    const line = location && distanceLabel
      ? `${location} · ${distanceLabel}`
      : location || distanceLabel;
    return line ? [line] : [];
  }

  private static currentStageMetaRows(
    dto: ActivityEventDTO,
    options: ActivityEventInfoCardConverterOptions
  ): string[] {
    const stage = dto.currentStage;
    const stageName = `${stage?.name ?? ''}`.trim();
    if (!stageName) {
      return [];
    }
    const current = Math.max(1, Math.trunc(Number(stage?.stageNumber) || 1));
    const total = Math.max(current, Math.trunc(Number(stage?.totalStages) || current));
    const values = { stage: stageName, current, total };
    const fallback = `Current stage: ${stageName} · ${current}/${total}`;
    return [options.translateParams?.('event.tournament.current.stage', values, fallback) ?? fallback];
  }

  private static distanceLabel(dto: ActivityEventDTO): string {
    const distanceKm = Number(dto.distanceKm);
    if (!Number.isFinite(distanceKm)) {
      return '';
    }
    return `${distanceKm} km`;
  }

  private static footerChips(dto: ActivityEventDTO, pending: boolean): NonNullable<InfoCardData['footerChips']> {
    if (!pending) {
      return [];
    }
    if (dto.pendingReason === 'payment') {
      return [{ label: 'event.member.payment.pending' }];
    }
    if (dto.pendingReason === 'waitlist') {
      return [{ label: 'waiting.list' }];
    }
    return [{ label: 'waiting.for.approval' }];
  }

  private static mediaStart(dto: ActivityEventDTO, profileUserId: string): InfoCardData['mediaStart'] {
    if (dto.eventType === 'random-room') {
      return {
        variant: 'badge',
        shape: 'circle',
        tone: 'selected',
        icon: 'auto_awesome',
        label: '',
        ariaLabel: 'event.room.system.aria',
        interactive: false
      };
    }
    return {
      variant: 'badge',
      layout: 'avatar-metric',
      tone: 'cool',
      leadingAccessory: {
        label: AppUtils.initialsFromText(dto.creatorInitials ?? dto.creatorName ?? dto.inviter ?? dto.title),
        tone: 'default'
      },
      ariaLabel: `View ${dto.creatorName || 'organizer'} profile`,
      interactive: Boolean(profileUserId)
    };
  }

  private static profileUserId(dto: ActivityEventDTO): string {
    return `${dto.organizerUserId ?? ''}`.trim() || `${dto.creatorUserId ?? ''}`.trim();
  }

  static distanceMeters(dto: ActivityEventDTO): number {
    return Math.max(0, Math.round((Number(dto.distanceKm) || 0) * 1000));
  }

  static smartListKey(dto: ActivityEventDTO): string {
    const type = dto.type === 'hosting' || dto.type === 'invitations' ? dto.type : 'events';
    return `${type}:${dto.id}`;
  }

  private static hasPendingRequest(dto: ActivityEventDTO, userId: string): boolean {
    if (!userId) {
      return false;
    }
    return this.includesUserId(dto.pendingRequestMemberUserIds, userId)
      || dto.pendingReason === 'approval'
      || dto.pendingReason === 'payment'
      || dto.pendingReason === 'waitlist';
  }

  private static isFull(dto: ActivityEventDTO, status: string): boolean {
    return status === 'A'
      && (dto.full === true || (dto.capacityTotal > 0 && dto.acceptedMembers >= dto.capacityTotal));
  }

  private static capacityLabel(dto: ActivityEventDTO): string {
    if (dto.slotsEnabled === true && dto.eventType !== 'slot') {
      return 'Multislot';
    }
    return `${Math.max(0, dto.acceptedMembers)} / ${Math.max(dto.acceptedMembers, dto.capacityTotal)}`;
  }

  private static pendingMemberCount(dto: ActivityEventDTO): number {
    return Math.max(0, Math.trunc(Number(dto.pendingMembers) || 0));
  }

  private static summaryPendingMembers(
    card: InfoCardData,
    options: ActivityEventInfoCardSummaryOptions
  ): number {
    return this.normalizeCount(options.pendingMembersByRowId?.[card.id])
      ?? this.normalizeCount(card.mediaEnd?.pendingCount)
      ?? 0;
  }

  private static parseCapacityLabel(
    label: string | number | null | undefined
  ): { acceptedMembers: number; capacityTotal: number } | null {
    const normalizedLabel = `${label ?? ''}`.trim();
    if (!normalizedLabel.includes('/')) {
      return null;
    }
    const parts = normalizedLabel.split('/').map(part => Number.parseInt(part.trim(), 10));
    if (!Number.isFinite(parts[0]) || !Number.isFinite(parts[1])) {
      return null;
    }
    const acceptedMembers = Math.max(0, Math.trunc(parts[0]));
    return {
      acceptedMembers,
      capacityTotal: Math.max(acceptedMembers, Math.trunc(parts[1]))
    };
  }

  private static normalizeCount(value: unknown): number | null {
    const count = Number(value);
    return Number.isFinite(count)
      ? Math.max(0, Math.trunc(count))
      : null;
  }

  private static surfaceTone(
    status: string,
    dto: ActivityEventDTO,
    activeUserId: string,
    pending: boolean
  ): InfoCardData['surfaceTone'] {
    switch (status) {
      case 'UR':
        return 'review';
      case 'B':
        return 'blocked';
      case 'D':
      case 'T':
        return 'deleted';
      case 'I':
        return 'inactive';
      case 'DR':
        return 'draft';
      default:
        if (dto.eventType === 'random-room' || dto.eventType === 'tournament-room') {
          return 'system';
        }
        if (pending) return 'pending';
        return this.isOwnedByActiveUser(dto, activeUserId) ? 'published' : 'series';
    }
  }

  private static mediaEndTone(
    status: string,
    dto: ActivityEventDTO,
    invited: boolean
  ): NonNullable<InfoCardData['mediaEnd']>['tone'] {
    switch (status) {
      case 'UR':
        return 'review';
      case 'B':
        return 'blocked';
      case 'D':
      case 'T':
        return 'deleted';
      case 'I':
        return 'inactive';
      default:
        if (invited) {
          return 'invitation';
        }
        return this.isFull(dto, status) ? 'full' : 'default';
    }
  }

  private static leadingIcon(
    dto: ActivityEventDTO,
    status: string,
    pending: boolean,
    invited: boolean
  ): string {
    if (status === 'UR') {
      return 'pending_actions';
    }
    if (status === 'B') {
      return 'block';
    }
    if (status === 'D' || status === 'T') {
      return 'delete';
    }
    if (status === 'I') {
      return 'visibility_off';
    }
    if (pending) {
      return 'pending_actions';
    }
    if (invited) {
      return 'mail';
    }
    if (dto.eventType === 'tournament-room') {
      return 'emoji_events';
    }
    if (dto.eventType === 'random-room') {
      return 'auto_awesome';
    }
    return this.visibilityIcon(dto.visibility);
  }

  private static visibilityIcon(option: EventVisibility): string {
    switch (option) {
      case 'Public':
        return 'public';
      case 'Friends only':
        return 'groups';
      default:
        return 'mail_lock';
    }
  }

  private static isOwnedByActiveUser(dto: ActivityEventDTO, activeUserId: string): boolean {
    return !activeUserId || `${dto.creatorUserId ?? ''}`.trim() === activeUserId;
  }

  static includesUserId(userIds: readonly string[] | null | undefined, activeUserId: string): boolean {
    return !!activeUserId && (userIds ?? []).some(candidate => `${candidate ?? ''}`.trim() === activeUserId);
  }

  private static statusBadgeLabelKey(
    status: string,
    dto: ActivityEventDTO,
    activeUserId: string,
    pendingRequest: boolean
  ): string {
    switch (status) {
      case 'UR':
        return 'under.review';
      case 'B':
        return 'blocked.user';
      case 'T':
        return this.trashedBadgeLabelKey(dto, activeUserId, pendingRequest);
      case 'D':
        return 'deleted.user';
      case 'I':
        return 'inactive.user';
      default:
        return '';
    }
  }

  private static trashedBadgeLabelKey(dto: ActivityEventDTO, activeUserId: string, pendingRequest: boolean): string {
    if (dto.type === 'invitations') {
      return 'trash.invitation';
    }
    if (dto.type === 'hosting') {
      return this.statusCode(dto.statusBeforeSuppression) === 'DR'
        ? 'trash.draft'
        : 'trash.own.event';
    }
    if (pendingRequest) {
      return 'trash.pending.event';
    }
    if (this.includesUserId(dto.acceptedMemberUserIds, activeUserId)) {
      return 'trash.joined.event';
    }
    return 'trash.event';
  }

  static statusCode(statusValue: string | null | undefined): NonNullable<ActivityEventDTO['status']> {
    const status = `${statusValue ?? ''}`.trim();
    switch (status) {
      case 'DR':
      case 'T':
      case 'UR':
      case 'B':
      case 'D':
      case 'I':
        return status;
      default:
        return 'A';
    }
  }
}

export const activityEventInfoCardConverter =
  ActivityEventInfoCardConverter satisfies UiListConverter<
    ActivityEventDTO,
    InfoCardData,
    ActivityEventInfoCardConverterOptions | undefined
  >;
