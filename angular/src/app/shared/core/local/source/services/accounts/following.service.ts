import { LocalRouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/local/source/services/platform/route-delay.service';
import { Injectable, effect, inject } from '@angular/core';
import { WorkspaceUsersRepository } from '../../repositories/accounts/workspace-users.repository';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import { USERS_TABLE_NAME, personalBlockBetween } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/accounts/user.entity';
import type { FollowingChangeResult, IFollowingService } from '../../../../contracts/accounts/following.interface';
import type { ActivityMemberDTO } from '../../../../contracts/common/activity.interface';
@Injectable({ providedIn: 'root' })
export class LocalFollowingService extends LocalRouteDelayService implements IFollowingService {
  private readonly users = inject(WorkspaceUsersRepository);
  private readonly db = inject(WorkspaceLocalMemoryDb);
  constructor() {
    super();
    effect(onCleanup => {
      const users = this.db.read()[USERS_TABLE_NAME].byId;
      let earliest = Infinity;
      for (const id in users) {
        const deadline = users[id].following?.nextExpiryAtIso;
        if (!deadline) continue;
        const expiry = Date.parse(deadline);
        if (expiry < earliest) earliest = expiry;
      }
      if (!Number.isFinite(earliest)) return;
      const timer = setTimeout(() => this.db.write(state => state),
        Math.min(2147483647, Math.max(1, earliest - Date.now() + 1)));
      onCleanup(() => clearTimeout(timer));
    });
  }
  async change(userId: string, organizerId: string, followed: boolean): Promise<FollowingChangeResult> {
    return this.withRouteDelay('/activities/events', async (): Promise<FollowingChangeResult> => {
      await this.db.whenReady();
      const users = this.db.read()[USERS_TABLE_NAME];
      if (userId === organizerId || !users.byId[userId] || (followed && (!users.byId[organizerId] || personalBlockBetween(users.byId[userId], users.byId[organizerId])))) throw new Error('Invalid organizer');
      const previousCount = users.byId[userId].following?.eventCount ?? 0;
      this.db.write(state => {
        const table = state[USERS_TABLE_NAME];
        const user = table.byId[userId];
        const ids = new Set(user.following?.organizerIds ?? []);
        if (followed) ids.add(organizerId); else ids.delete(organizerId);
        return { ...state, [USERS_TABLE_NAME]: { ...table, byId: { ...table.byId,
          [userId]: { ...user, following: { organizerIds: [...ids], eventCount: 0 } } } } };
      });
      const following = this.db.read()[USERS_TABLE_NAME].byId[userId].following!;
      return { ...following, organizerIds: following.organizerIds.filter(id =>
        !users.byId[id] || !personalBlockBetween(users.byId[userId], users.byId[id])), eventCountDelta: following.eventCount - previousCount };
    });
  }
  async members(userId: string): Promise<ActivityMemberDTO[]> {
    return this.withRouteDelay('/activities/events', async () => {
      await this.db.whenReady();
      return this.users.followedMembers(userId);
    });
  }
}
