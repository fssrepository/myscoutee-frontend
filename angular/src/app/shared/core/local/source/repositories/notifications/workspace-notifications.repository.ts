import { Injectable, inject } from '@angular/core';
import { NotificationRepository } from '@fssrepository/myscoutee-base/app/shared/core/local/source/repositories/notifications/notifications.repository';
import type { NotificationRecord } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/notifications/notification.entity';
import type { WorkspaceMemorySchema } from '../../../common/workspace-memory.schema';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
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
    const deltas = new Map<string, number>();
    for (const record of records) if (record.sourceType === 'community' && record.payload?.['communityAttention'] === 'members') {
      const key = JSON.stringify([record.sourceId, record.recipientUserId]);
      deltas.set(key, (deltas.get(key) ?? 0) + delta);
    }
    if (!deltas.size) return state;
    const members = state[ACTIVITY_MEMBERS_TABLE_NAME];
    const byId = { ...members.byId };
    for (const member of Object.values(byId)) {
      if (member.ownerType !== 'community') continue;
      const change = deltas.get(JSON.stringify([member.ownerId, member.userId]));
      if (change) byId[member.id] = { ...member, communityUpdates: Math.max(0, (member.communityUpdates ?? 0) + change) };
    }
    return { ...state, [ACTIVITY_MEMBERS_TABLE_NAME]: { ...members, byId } };
  }
}
