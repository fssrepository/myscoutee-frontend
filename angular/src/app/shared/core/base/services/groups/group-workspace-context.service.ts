import { Injectable, computed, signal } from '@angular/core';
import type { GroupWorkspace } from '../../../contracts/groups/community-group.interface';
import { GROUP_TYPES, groupType, type GroupType } from '../../../contracts/groups/group-type';

/** Account authentication stays unchanged when the active profile changes. */
@Injectable({ providedIn: 'root' })
export class GroupWorkspaceContextService {
  readonly enabledTypes = signal<readonly GroupType[]>(GROUP_TYPES);
  resolveType(requested: GroupType): GroupType {
    const types = this.enabledTypes();
    return types.includes(requested) ? requested : types[0];
  }
  readonly interfaceModeSwitchEnabled = signal(true);
  readonly accountUserId = signal('');
  readonly active = signal<GroupWorkspace | null>(null);
  readonly groupType = computed(() => groupType(this.active()?.groupType));
  readonly isWork = computed(() => this.groupType() === 'work');
  readonly isCommunity = computed(() => this.groupType() === 'community');
  readonly switching = signal(false);
  readonly revision = signal(0);
  accountId(profileId: string): string {
    return this.active()?.profileId === profileId ? this.accountUserId() : profileId;
  }
}
