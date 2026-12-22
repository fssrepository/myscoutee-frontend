import { Injectable, inject } from '@angular/core';
import type { NotificationReadResponseDto } from '@fssrepository/myscoutee-base/app/shared/core/contracts/notifications/notification.interface';
import { NotificationCenterStore } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/notification/notification-center.store';
import { CommunityGroupChangesStore } from '../community/community-group-changes.store';
import { ActivityStore } from '../activity/activity.store';

@Injectable()
export class WorkspaceNotificationStore extends NotificationCenterStore {
  private readonly activityStore = inject(ActivityStore);
  private readonly groupChanges = inject(CommunityGroupChangesStore);

  protected override patchUserCounter(userId: string, count: number): void {
    this.activityStore.setUserCounterOverride(userId, 'notifications', count);
    super.patchUserCounter(userId, count);
  }

  protected override applyReadResult(userId: string, result: NotificationReadResponseDto): void {
    super.applyReadResult(userId, result);
    if (result.communityActivityDelta && result.notification.sourceId) {
      this.groupChanges.signalAttentionDelta(userId, result.notification.sourceId, result.communityActivityDelta);
    }
  }
}
