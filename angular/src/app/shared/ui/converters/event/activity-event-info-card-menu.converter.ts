import type { ActivityEventDTO } from '../../../core/contracts/common/activity.interface';
import type { InfoCardData } from '@fssrepository/myscoutee-components';
import {
  UiLinkUtils,
  type AppMenuItem,
  type AppMenuPalette,
  CARD_MENU_ACTIONS,
  type CardMenuAction,
  type UiConverter
} from '@fssrepository/myscoutee-components';

import { ActivityEventInfoCardConverter } from './activity-event-info-card.converter';
import type { EventCheckoutState } from '../../../core/contracts/common/activity.interface';

export type ActivityEventInfoCardMenuSubject = Record<string, unknown> & {
  smartListKey?: InfoCardData['smartListKey'];
  menu: 'activity-event-card';
  id: string;
  status?: string | null;
  ownerUserId?: string | null;
  adminIds?: readonly string[];
  acceptedMemberUserIds?: readonly string[];
  pendingMemberUserIds?: readonly string[];
  invitedMemberUserIds?: readonly string[];
  pendingRequestMemberUserIds?: readonly string[];
  activity?: number | null;
  eventScope?: string | null;
  checkoutMenuAction?: 'continueBooking' | 'paymentSummary' | null;
  checkoutState?: EventCheckoutState | null;
  watched?: boolean;
  sourceLink?: string | null;
  organizerFollowed?: boolean;
  cancelled?: boolean;
  cancellationRefundsPending?: boolean;
  canCancelForFullRefund?: boolean;
};

export interface ActivityEventInfoCardMenuContext {
  menu: 'activity-event-card';
  subject: ActivityEventInfoCardMenuSubject;
  action: CardMenuAction;
}

export interface ActivityEventInfoCardMenuConverterOptions {
  activeUserId?: string | null;
  availableActions?: readonly string[];
  hiddenActions?: readonly string[];
}

export type ActivityEventEditorAction = 'edit' | 'manage' | 'view';

export class ActivityEventInfoCardMenuConverter {

  static eventSubject(row: Pick<InfoCardData, 'id' | 'status' | 'ownerUserId' | 'ownerId' | 'menuBadgeCount'>, dto: ActivityEventDTO | null | undefined) {
    return {
      menu: 'activity-event-card' as const,
      id: row.id,
      status: dto?.status ?? row.status ?? null,
      ownerUserId: dto?.creatorUserId ?? row.ownerUserId ?? row.ownerId ?? null,
      adminIds: [...(dto?.adminIds ?? [])],
      acceptedMemberUserIds: [...(dto?.acceptedMemberUserIds ?? [])],
      pendingMemberUserIds: [...(dto?.pendingMemberUserIds ?? [])],
      invitedMemberUserIds: [...(dto?.invitedMemberUserIds ?? [])],
      pendingRequestMemberUserIds: [...(dto?.pendingRequestMemberUserIds ?? [])],
      activity: dto?.activity ?? row.menuBadgeCount ?? 0
    };
  }

  private static readonly availableActions: readonly string[] = [
    'restore',
    'removeWatchlist',
    'takeOver',
    'publish',
    'manageEvent',
    'viewInvitation',
    'view',
    'paymentSummary',
    'continueBooking',
    'notifyParticipants',
    'askOrganizer',
    'shareEvent',
    'externalInfo',
    'followOrganizer',
    'unfollowOrganizer',
    'unpublish',
    'reportOrganizer',
    'accept',
    'leaveEvent',
    'cancelEvent',
    'cancelBooking',
    'deleteEvent',
    'rejectInvitation'
  ];

  static convert(
    subject: ActivityEventInfoCardMenuSubject | null | undefined,
    options: ActivityEventInfoCardMenuConverterOptions = {}
  ): readonly AppMenuItem<string, ActivityEventInfoCardMenuContext>[] {
    if (!subject) {
      return [];
    }
    const availableActions = options.availableActions ?? this.availableActions;
    const hidden = options.hiddenActions?.map(id => id.trim());
    const visible = this.actionFilter(subject, options.activeUserId?.trim() ?? '');
    const items: AppMenuItem<string, ActivityEventInfoCardMenuContext>[] = [];
    for (const id of availableActions) {
      const config = CARD_MENU_ACTIONS[id];
      if (!config || hidden?.includes(id) || !visible(id)) continue;
      const entry = id === 'manageEvent' || id === 'view';
      const count = entry ? Number(subject.activity) : 0;
      items.push({
        id,
        label: config.label,
        icon: config.icon,
        palette: this.actionPalette(id, config.tone),
        surface: 'tinted',
        counter: Number.isFinite(count) && count >= 1 ? { value: Math.trunc(count), max: 99 } : null,
        counterTone: entry ? 'alert' : 'default',
        context: { menu: 'activity-event-card', subject, action: { id, ...config } }
      });
    }
    return items;
  }

  static canEditEvent(
    subject: ActivityEventInfoCardMenuSubject | null | undefined,
    options: Pick<ActivityEventInfoCardMenuConverterOptions, 'activeUserId'> = {}
  ): boolean {
    return this.eventEditorAction(subject, options) !== 'view';
  }

  static eventEditorAction(
    subject: ActivityEventInfoCardMenuSubject | null | undefined,
    options: Pick<ActivityEventInfoCardMenuConverterOptions, 'activeUserId'> = {}
  ): ActivityEventEditorAction {
    if (!subject) return 'view';
    const status = ActivityEventInfoCardConverter.statusCode(subject.status);
    const userId = options.activeUserId?.trim() ?? '';
    return status !== 'T' && !this.isPendingReview(status) && this.isAdmin(subject, userId) ? 'manage' : 'view';
  }

  private static isAdmin(subject: ActivityEventInfoCardMenuSubject, userId: string): boolean {
    return !!userId && (subject.ownerUserId?.trim() === userId
      || ActivityEventInfoCardConverter.includesUserId(subject.adminIds, userId));
  }

  private static isPendingReview(status: string): boolean {
    return status === 'UR' || status === 'B';
  }

  private static actionFilter(subject: ActivityEventInfoCardMenuSubject, userId: string): (id: string) => boolean {
    const status = ActivityEventInfoCardConverter.statusCode(subject.status);
    const admin = this.isAdmin(subject, userId);
    if (status === 'T') {
      const contact = admin ? 'notifyParticipants' : 'askOrganizer';
      return id => id === 'restore' || id === 'view' || id === contact;
    }
    const reviewing = this.isPendingReview(status);
    const canManage = admin && !reviewing;
    const owner = subject.ownerUserId?.trim();
    const otherOrganizer = !!owner && owner !== userId;
    const invited = ActivityEventInfoCardConverter.includesUserId(subject.invitedMemberUserIds, userId);
    const accepted = ActivityEventInfoCardConverter.includesUserId(subject.acceptedMemberUserIds, userId);
    const pending = ActivityEventInfoCardConverter.includesUserId(subject.pendingRequestMemberUserIds, userId)
      || (!invited && ActivityEventInfoCardConverter.includesUserId(subject.pendingMemberUserIds, userId));
    const invitation = invited && !accepted && !pending;
    const joinStarted = subject.checkoutState === 'approved'
      || subject.checkoutState === 'confirmed'
      || subject.checkoutState === 'pay';
    const activeMember = accepted || subject.checkoutMenuAction === 'paymentSummary'
      || (subject.eventScope === 'active-events' && !pending);

    return id => {
      switch (id) {
        case 'removeWatchlist':
          return subject.eventScope === 'watchlist' && subject.watched === true;
        case 'takeOver':
          return status === 'UR' && admin;
        case 'publish':
          return admin && status === 'DR' && !(subject.cancelled && subject.cancellationRefundsPending);
        case 'manageEvent':
        case 'deleteEvent':
          return canManage;
        case 'viewInvitation':
          return invitation && !reviewing;
        case 'view':
          return !admin && !invitation;
        case 'paymentSummary':
          return !admin && subject.checkoutMenuAction === 'paymentSummary';
        case 'continueBooking':
          return !admin && !subject.cancelled && subject.checkoutMenuAction === 'continueBooking';
        case 'notifyParticipants':
          return admin;
        case 'askOrganizer':
          return !admin;
        case 'shareEvent':
          return true;
        case 'externalInfo':
          return !!UiLinkUtils.normalizeHttpUrl(subject.sourceLink);
        case 'followOrganizer':
        case 'unfollowOrganizer':
          return !!userId && otherOrganizer && (id === 'unfollowOrganizer') === (subject.organizerFollowed === true);
        case 'unpublish':
          return canManage && status !== 'DR';
        case 'reportOrganizer':
          return otherOrganizer;
        case 'accept':
          return invitation && !joinStarted && !subject.cancelled;
        case 'leaveEvent':
          return !admin && activeMember && !invitation;
        case 'cancelEvent':
          return admin && !subject.cancelled;
        case 'cancelBooking':
          return !admin && subject.canCancelForFullRefund === true && !subject.cancelled;
        case 'rejectInvitation':
          return invitation && !joinStarted && !reviewing;
        default:
          return false;
      }
    };
  }

  static actionPalette(actionId: string, tone: CardMenuAction['tone']): AppMenuPalette {
    if (actionId === 'publish' || actionId === 'restore' || actionId === 'accept') {
      return 'green';
    }
    if (actionId === 'leaveEvent') {
      return 'danger';
    }
    if (actionId === 'cancelEvent' || actionId === 'cancelBooking') {
      return 'pink';
    }
    if (actionId === 'followOrganizer' || actionId === 'unfollowOrganizer') {
      return 'cyan';
    }
    if (actionId === 'askOrganizer') {
      return 'violet';
    }
    if (actionId === 'reportOrganizer') {
      return 'orange';
    }
    if (actionId === 'shareEvent') {
      return 'green';
    }
    if (actionId === 'addWatchlist' || actionId === 'removeWatchlist') {
      return 'blue';
    }
    if (actionId === 'paymentSummary') {
      return 'teal';
    }
    switch (tone) {
      case 'positive':
        return 'green';
      case 'accent':
        return 'blue';
      case 'warning':
        return 'gold';
      case 'share':
        return 'teal';
      case 'review':
        return 'orange';
      case 'destructive':
        return 'danger';
      default:
        return 'blue';
    }
  }
}

export const activityEventInfoCardMenuConverter =
  ActivityEventInfoCardMenuConverter satisfies UiConverter<
    ActivityEventInfoCardMenuSubject | null | undefined,
    readonly AppMenuItem<string, ActivityEventInfoCardMenuContext>[],
    ActivityEventInfoCardMenuConverterOptions | undefined
  >;
