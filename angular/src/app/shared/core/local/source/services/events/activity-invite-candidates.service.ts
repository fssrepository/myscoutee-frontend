import { Injectable, inject } from '@angular/core';

import { inviteCandidatesRoute } from '../../../../contracts/common/activity.interface';
import type {
  ActivityInviteCandidatesPage,
  ActivityInviteCandidatesQuery,
  IActivityInviteCandidatesService
} from '../../../../contracts/common/activity.interface';
import { LocalActivityInviteCandidatesMapper } from '../../mappers';
import { LocalActivityInviteCandidatesRepository } from '../../repositories/events/activity-invite-candidates.repository';
import { LocalRouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/local/source/services/platform/route-delay.service';

@Injectable({
  providedIn: 'root'
})
export class LocalActivityInviteCandidatesService extends LocalRouteDelayService implements IActivityInviteCandidatesService {
  private readonly activityInviteCandidatesRepository = inject(LocalActivityInviteCandidatesRepository);

  async queryCandidates(query: ActivityInviteCandidatesQuery): Promise<ActivityInviteCandidatesPage> {
    const [, response] = await Promise.all([
      this.waitForRouteDelay(inviteCandidatesRoute(query.owner.ownerType)),
      (async (): Promise<ActivityInviteCandidatesPage> => {
        const result = await this.activityInviteCandidatesRepository.queryCandidateRecords(query);
        return {
          items: LocalActivityInviteCandidatesMapper.toEntries(query, result.items),
          total: result.total,
          page: result.page,
          pageSize: result.pageSize
        };
      })()
    ]);
    return response;
  }
}
