import { Injectable, inject } from '@angular/core';
import type { NotificationReadResponseDto } from '@fssrepository/myscoutee-base/app/shared/core/contracts/notifications/notification.interface';
import { NotificationRequests } from '@fssrepository/myscoutee-base/app/shared/core/local/source/services/notifications/notifications.service';
import { WorkspaceNotificationsRepository } from '../../repositories/notifications/workspace-notifications.repository';
import { WorkspaceLocalUsersService } from '../accounts/workspace-users.service';

@Injectable({ providedIn: 'root' })
export class WorkspaceNotificationsService extends NotificationRequests {
  protected readonly repository = inject(WorkspaceNotificationsRepository);
  private readonly users = inject(WorkspaceLocalUsersService);

  protected override readNotification(userId: string, notificationId: string): NotificationReadResponseDto {
    const wasUnread = this.repository.isUnread(userId, notificationId);
    const result = super.readNotification(userId, notificationId);
    this.users.syncRealtimeNotificationCount(userId, result.unreadCount);
    const notice = result.notification;
    const memberUpdate = notice.sourceType === 'community' && notice.payload?.['communityAttention'] === 'members';
    return { ...result, communityActivityDelta: wasUnread && memberUpdate ? -1 : 0 };
  }
}
