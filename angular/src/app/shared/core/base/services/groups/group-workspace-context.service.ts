import { Injectable, computed, signal } from '@angular/core';
import { emptyWorkspaceSnapshot, type GroupCounters, type GroupWorkspace } from '../../../contracts/groups/community-group.interface';
import { GROUP_TYPES, groupPriorityEnabled, groupType, type GroupType } from '../../../contracts/groups/group-type';

/** Account authentication stays unchanged when the active profile changes. */
@Injectable({ providedIn: 'root' })
export class GroupWorkspaceContextService {
  readonly enabledTypes = signal<readonly GroupType[]>(GROUP_TYPES);
  readonly defaultType = signal<GroupType>('dating');
  resolveType(requested: GroupType | null): GroupType {
    const types = this.enabledTypes();
    if (requested && types.includes(requested)) return requested;
    const fallback = this.defaultType();
    return types.includes(fallback) ? fallback : types[0];
  }
  readonly interfaceModeSwitchEnabled = signal(true);
  readonly accountUserId = signal('');
  readonly membershipTotals = signal<GroupCounters>(emptyWorkspaceSnapshot());
  readonly active = signal<GroupWorkspace | null>(null);
  readonly groupType = computed(() => groupType(this.active()?.groupType));
  readonly isWork = computed(() => this.groupType() === 'work');
  readonly isCommunity = computed(() => this.groupType() === 'community');
  readonly votingHome = computed(() => {
    const group = this.active();
    return !!group && !groupPriorityEnabled({ id: group.groupId, groupType: group.groupType, policy: group.policy });
  });
  readonly switching = signal(false);
  readonly revision = signal(0);
  accountId(profileId: string): string {
    return this.active()?.profileId === profileId ? this.accountUserId() : profileId;
  }
}
