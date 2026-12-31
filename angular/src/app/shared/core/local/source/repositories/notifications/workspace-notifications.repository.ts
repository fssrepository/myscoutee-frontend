import { Injectable, inject } from '@angular/core';
import { NotificationRepository } from '@fssrepository/myscoutee-base/app/shared/core/local/source/repositories/notifications/notifications.repository';
import type { NotificationRecord } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/notifications/notification.entity';
import type { WorkspaceMemorySchema } from '../../../common/workspace-memory.schema';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import { communityMemberId } from '../../entity/groups/community-group.entity';
import { ACTIVITY_MEMBERS_TABLE_NAME } from '../../entity/common/activity.entity';
import { USERS_TABLE_NAME } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/accounts/user.entity';

@Injectable({ providedIn: 'root' })
export class WorkspaceNotificationsRepository extends NotificationRepository<WorkspaceMemorySchema> {
  protected readonly memoryDb = inject(WorkspaceLocalMemoryDb);

  protected override accountId(userId: string): string {
    const id = userId.trim();
    return this.memoryDb.read()[USERS_TABLE_NAME].byId[id]?.accountUserId ?? id;
  }

  protected override accountNotification(record: NotificationRecord): NotificationRecord {
    const profile = this.memoryDb.read()[USERS_TABLE_NAME].byId[record.recipientUserId];
    const copy = super.accountNotification(record);
    if (!profile?.accountUserId) return copy;
    return { ...copy, recipientUserId: profile.accountUserId,
      payload: { ...copy.payload, workspaceGroupId: profile.workspaceGroupId!,
        workspaceGroupName: this.memoryDb.read().communityGroups.byId[profile.workspaceGroupId!]?.name ?? profile.workspaceGroupId! } };
  }

  protected override withCounterUpdates(state: WorkspaceMemorySchema,
    records: readonly NotificationRecord[], delta: number): WorkspaceMemorySchema {
    const members = state[ACTIVITY_MEMBERS_TABLE_NAME];
    let byId = members.byId;
    for (const record of records) {
      if (record.sourceType !== 'community' || !record.sourceId || record.payload?.['communityAttention'] !== 'members') continue;
      const id = communityMemberId(record.sourceId, record.recipientUserId);
      const member = byId[id];
      if (member?.ownerId !== record.sourceId || member.userId !== record.recipientUserId) continue;
      if (byId === members.byId) byId = { ...byId };
      byId[id] = { ...member, communityUpdates: Math.max(0, (member.communityUpdates ?? 0) + delta) };
    }
    return byId === members.byId ? state : { ...state, [ACTIVITY_MEMBERS_TABLE_NAME]: { ...members, byId } };
  }
}
