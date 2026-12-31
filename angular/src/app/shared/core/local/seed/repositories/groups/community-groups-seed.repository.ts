import { LocalActivityMembersRepository } from '../../../source/repositories/events/activity-members.repository';
import { Injectable, inject } from '@angular/core';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import { COMMUNITY_GROUPS_TABLE_NAME } from '../../../source/entity/groups/community-group.entity';
import { ACTIVITY_MEMBERS_TABLE_NAME } from '../../../source/entity/common/activity.entity';
import { USERS_TABLE_NAME } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/accounts/user.entity';
import { type WorkspaceUserRecord } from '../../../source/entity/accounts/workspace-user.entity';
import { SeedCommunityGroupsBuilder } from '../../builders/groups/community-groups-seed.builder';

@Injectable({ providedIn: 'root' })
export class SeedCommunityGroupsRepository {
  private readonly memoryDb = inject(WorkspaceLocalMemoryDb);

  refreshCounters(): void { this.memoryDb.write(state => LocalActivityMembersRepository.withGroupCounterWrite(state)); }

  seedDefaults(users: readonly WorkspaceUserRecord[]): boolean {
    const state = this.memoryDb.read();
    // Skip existing graphs before cloning profiles. Members may have left or changed role.
    const { groups, members, profiles } = SeedCommunityGroupsBuilder.build(users, state[COMMUNITY_GROUPS_TABLE_NAME].byId);
    if (!groups.length) return false;
    this.memoryDb.write(current => {
      const groupsTable = current[COMMUNITY_GROUPS_TABLE_NAME];
      const membersTable = current[ACTIVITY_MEMBERS_TABLE_NAME];
      const usersTable = current[USERS_TABLE_NAME];
      const idsByOwnerKey = { ...membersTable.idsByOwnerKey };
      for (const member of members) {
        if (idsByOwnerKey[member.ownerKey] === membersTable.idsByOwnerKey[member.ownerKey]) {
          idsByOwnerKey[member.ownerKey] = [...(membersTable.idsByOwnerKey[member.ownerKey] ?? [])];
        }
        idsByOwnerKey[member.ownerKey].push(member.id);
      }
      return { ...current,
        [COMMUNITY_GROUPS_TABLE_NAME]: {
          byId: { ...groupsTable.byId, ...Object.fromEntries(groups.map(group => [group.id, group])) },
          ids: [...groupsTable.ids, ...groups.map(group => group.id)]
        },
        [ACTIVITY_MEMBERS_TABLE_NAME]: {
          byId: { ...membersTable.byId, ...Object.fromEntries(members.map(member => [member.id, member])) },
          ids: [...new Set([...membersTable.ids, ...members.map(member => member.id)])], idsByOwnerKey
        },
        [USERS_TABLE_NAME]: {
          byId: { ...usersTable.byId, ...Object.fromEntries(profiles.filter(profile => !usersTable.byId[profile.id]).map(profile => [profile.id, profile])) },
          ids: [...new Set([...usersTable.ids, ...profiles.map(profile => profile.id)])]
        }
      };
    });
    return true;
  }
}
