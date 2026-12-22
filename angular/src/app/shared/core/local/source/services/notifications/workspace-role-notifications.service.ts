import { Injectable, inject } from '@angular/core';
import { RoleNotificationPublisher } from '@fssrepository/myscoutee-base/app/shared/core/local/source/services/notifications/role-notifications.service';
import type { UserDto } from '../../../../contracts/accounts/workspace-user.interface';
import templates from '../../../seed/data/role-notifications.json';
import { WorkspaceNotificationsRepository } from '../../repositories/notifications/workspace-notifications.repository';
import { WorkspaceUsersRepository } from '../../repositories/accounts/workspace-users.repository';

@Injectable({ providedIn: 'root' })
export class WorkspaceRoleNotificationsService extends RoleNotificationPublisher {
  protected readonly templates = templates;
  protected readonly users = inject(WorkspaceUsersRepository);
  protected readonly notifications = inject(WorkspaceNotificationsRepository);

  async memberJoined(previous: { profileStatus?: string | null } | null, user: UserDto): Promise<void> {
    const record = this.users.queryUserById(user.id);
    if ((!previous || previous.profileStatus === 'onboarding') && user.profileStatus !== 'onboarding'
      && !user.admin && !user.operator && !record?.workspaceGroupId && !record?.accountUserId) {
      await this.publish('node-member-joined', user.id);
    }
  }
}
