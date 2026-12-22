import { Injectable, inject } from '@angular/core';
import { NotificationSeeder } from '@fssrepository/myscoutee-base/app/shared/core/local/seed/repositories/notifications/notifications-seed.repository';
import type { NotificationRecord } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/notifications/notification.entity';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import type { WorkspaceMemorySchema } from '../../../common/workspace-memory.schema';
import type { WorkspaceUserRecord, UsersRecordCollection } from '../../../source/entity/accounts/workspace-user.entity';
import { SeedNotificationsBuilder } from '../../builders';

@Injectable({ providedIn: 'root' })
export class WorkspaceNotificationsSeedRepository extends NotificationSeeder<WorkspaceMemorySchema> {
  protected readonly memoryDb = inject(WorkspaceLocalMemoryDb);

  protected version(userId: string, table: UsersRecordCollection): string {
    const recipient = table.byId[userId];
    return recipient.operator || recipient.admin ? 'notification-roles-v1' : 'notification-center-v4';
  }

  protected records(userId: string, table: UsersRecordCollection): NotificationRecord[] {
    const users = table.ids.map(id => table.byId[id]).filter((user): user is WorkspaceUserRecord => Boolean(user));
    return SeedNotificationsBuilder.buildForUser(userId, users);
  }
}
