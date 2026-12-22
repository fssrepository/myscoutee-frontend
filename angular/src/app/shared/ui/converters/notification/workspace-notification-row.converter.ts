import type { NotificationDto } from '@fssrepository/myscoutee-base/app/shared/core/contracts/notifications/notification.interface';
import { NotificationSingleRowConverter } from '@fssrepository/myscoutee-base/app/shared/ui/converters/notification/notification-single-row.converter';
import * as AppConstants from '../../../core/common/workspace-constants';
import { ActivityUtils } from '../../../core/base/activity-utils';
import { EventModeMenuConverter } from '../event/event-mode-menu.converter';

export class WorkspaceNotificationRowConverter extends NotificationSingleRowConverter {
  protected override readonly systemName = 'MyScoutee';

  protected override avatar(notification: NotificationDto, senderName: string, securityAlert: boolean) {
    const sender = super.avatar(notification, senderName, securityAlert);
    const systemRandomRoom = this.isSystemGeneratedRoom(notification);
    const feedbackEvaluation = notification.sourceType === 'feedback-evaluation';
    const mingle = notification.payload?.['mingle'] === 'true';
    const minglePresentation = mingle ? EventModeMenuConverter.trigger('Mingle') : null;
    const palette = feedbackEvaluation ? 'gold' as const : mingle ? 'rose' as const : null;
    const contextualIcon = feedbackEvaluation ? 'home_repair_service'
      : typeof minglePresentation?.icon === 'string' ? minglePresentation.icon : null;
    const systemAvatar = securityAlert || systemRandomRoom || Boolean(contextualIcon);
    const stageAvatar = this.hasStageAvatar(notification);
    const tournamentRoom = `${notification.payload?.['eventScope'] ?? ''}`.trim() === 'tournament-room';
    return {
      avatarUrl: systemAvatar || stageAvatar ? null : sender.avatarUrl,
      avatarInitials: systemAvatar || stageAvatar ? null : sender.avatarInitials,
      avatarToneClass: stageAvatar
        ? this.stageAvatarToneClass(notification)
        : contextualIcon ? 'ui-single-row__avatar--contextual' : systemAvatar ? 'notification-system-avatar' : null,
      accentHue: stageAvatar ? this.stageAccentHue(notification) : null,
      icon: contextualIcon || (securityAlert ? 'warning_amber' : stageAvatar
        ? `${notification.payload?.['notification_avatar_icon'] ?? ''}`.trim() || 'emoji_events'
        : systemRandomRoom
        ? tournamentRoom ? 'emoji_events' : 'auto_awesome'
        : sender.icon),
      palette
    };
  }

  override targetActionId(notification: NotificationDto): string | null {
    const shared = super.targetActionId(notification);
    if (shared) return shared;
    if (notification.sourceType === 'payment') return 'openNotificationPayments';
    if (notification.sourceType === 'feedback-evaluation') return 'openNotificationFeedback';
    if (notification.sourceType === 'announcement' && notification.sourceId && !['announcement-unpublish', 'announcement-trash'].includes(notification.kind)) return 'openNotificationAnnouncement';
    if (notification.sourceType === 'case' && notification.sourceId) return 'openNotificationCase';
    if (notification.kind === 'user-rated') return 'openNotificationRatings';
    if (notification.sourceType === 'community' && notification.sourceId) return 'openNotificationGroup';
    if (notification.kind.startsWith('contact-chat-')) return 'openNotificationContacts';
    const eventId = this.eventId(notification);
    if (!eventId) {
      return null;
    }
    const payload = notification.payload;
    const ownerId = `${payload?.['ownerId'] ?? ''}`.trim();
    const subEventId = `${payload?.['subEventId'] ?? ''}`.trim();
    if (ownerId && subEventId) {
      switch (`${payload?.['resourceType'] ?? ''}`.trim()) {
        case AppConstants.ASSET_TYPE_TRANSPORT:
          return 'openNotificationTransport';
        case AppConstants.ASSET_TYPE_ACCOMMODATION:
          return 'openNotificationAccommodation';
        case AppConstants.ASSET_TYPE_SUPPLIES:
          return 'openNotificationSupplies';
      }
    }
    return notification.kind === 'event-invite'
      ? 'openNotificationInvitation'
      : 'openNotificationEvent';
  }

  override roleTargetPath(notification: NotificationDto): string | null {
    if (notification.sourceType === 'security' && notification.kind === 'security-login'
      && notification.actionPath === '/admin') return '/admin';
    const target = notification.payload?.['roleTarget'];
    if (notification.sourceType === 'app-admin' && ['reports', 'feedback', 'stats'].includes(target ?? '')) {
      return `/admin?notificationTarget=${target}`;
    }
    return super.roleTargetPath(notification);
  }

  eventId(notification: NotificationDto): string {
    return `${notification.payload?.['eventId'] ?? ''}`.trim();
  }

  protected override notificationMessageKey(notification: NotificationDto): string {
    const key = super.notificationMessageKey(notification);
    return notification.kind === 'event-invite'
      && `${notification.payload?.['location'] ?? ''}`.trim()
      ? `${key}.location`
      : key;
  }

  private isSystemGeneratedRoom(notification: NotificationDto): boolean {
    return notification.kind === 'event-random-groups'
      || ['random-room', 'tournament-room'].includes(
        `${notification.payload?.['eventScope'] ?? ''}`.trim()
      );
  }

  private hasStageAvatar(notification: NotificationDto): boolean {
    return `${notification.payload?.['notification_avatar_tone'] ?? ''}`.trim() === 'stage';
  }

  private stageAvatarToneClass(notification: NotificationDto): string {
    switch (`${notification.kind ?? ''}`.trim()) {
      case 'event-stage-advanced':
      case 'event-tournament-won':
        return 'notification-stage-avatar notification-stage-avatar--positive';
      case 'event-stage-not-advanced':
      case 'event-tournament-not-won':
        return 'notification-stage-avatar notification-stage-avatar--negative';
      default:
        return 'notification-stage-avatar';
    }
  }

  private stageAccentHue(notification: NotificationDto): number {
    return ActivityUtils.tournamentStageAccentHue(
      Number(notification.payload?.['stageIndex']),
      Number(notification.payload?.['stageTotal'])
    );
  }
}

export const workspaceNotificationRowConverter = new WorkspaceNotificationRowConverter();
