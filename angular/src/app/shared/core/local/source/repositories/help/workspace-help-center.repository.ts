import { baseGroupId, groupType, isBaseGroupId } from '../../../../contracts/groups/group-type';
import { Injectable, inject } from '@angular/core';
import { HelpCenterRepository } from '@fssrepository/myscoutee-base/app/shared/core/local/source/repositories/help/help-center.repository';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import type { WorkspaceMemorySchema } from '../../../common/workspace-memory.schema';

@Injectable({ providedIn: 'root' })
export class WorkspaceHelpCenterRepository extends HelpCenterRepository<WorkspaceMemorySchema> {
  protected readonly memoryDb = inject(WorkspaceLocalMemoryDb);

  override accountForUser(userId: string): string {
    return this.memoryDb.read().users.byId[userId]?.accountUserId || userId.trim();
  }

  groupForUser(userId: string): string | null {
    const workspaceId = this.memoryDb.read().users.byId[userId]?.workspaceGroupId;
    if (!workspaceId) return null;
    const group = this.memoryDb.read().communityGroups.byId[workspaceId];
    return isBaseGroupId(workspaceId) ? workspaceId : baseGroupId(groupType(group?.groupType));
  }
}
