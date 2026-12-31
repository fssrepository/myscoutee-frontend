import { Injectable, inject } from '@angular/core';

import type { ListQuery } from '@fssrepository/myscoutee-components';
import type { ActivitiesFeedFilters } from '../../../../contracts';
import type { ActivityRateCounters, ActivityRateDTO, ActivityRatePageResultDTO } from '../../../../contracts/common/activity.interface';
import type { IRatesService } from '../../../../contracts/common/activity.interface';
import { activityRateFilter, resolveActivityRateOrder } from '../../../../base/activity-rate-order';
import type { ActivityRateRecordQuery } from '../../entity/affinity/rate.entity';
import { LocalRouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/local/source/services/platform/route-delay.service';
import { WorkspaceUsersMapper } from '../../mappers/accounts/workspace-user.mapper';
import { WorkspaceUsersRepository } from '../../repositories/accounts/workspace-users.repository';
import { LocalRatesRepository } from '../../repositories/affinity/rates.repository';

@Injectable({
  providedIn: 'root'
})
export class LocalRatesService extends LocalRouteDelayService implements IRatesService {
  private static readonly RATES_ROUTE = '/activities/rates';
  private readonly usersRepository = inject(WorkspaceUsersRepository);
  private readonly ratesRepository = inject(LocalRatesRepository);

  peekRateCounters(userId: string, campaignId?: string | null): ActivityRateCounters {
    return this.ratesRepository.peekRateCounters(userId, campaignId);
  }

  peekRateItem(userId: string, id: string, campaignId?: string | null, suggestedPeerId?: string): ActivityRateDTO | null {
    return this.ratesRepository.peekRateItem(userId, id, campaignId, suggestedPeerId);
  }

  peekRateItemsByUser(userId: string, campaignId?: string | null): ActivityRateDTO[] {
    return this.ratesRepository.peekRateItemsByUserId(userId, campaignId);
  }

  async queryRateItemsByUser(userId: string): Promise<ActivityRateDTO[]> {
    const [, response] = await Promise.all([
      this.waitForRouteDelay(LocalRatesService.RATES_ROUTE),
      (async (): Promise<ActivityRateDTO[]> => {
        return this.ratesRepository.queryRateItemsByUserId(userId);
      })()
    ]);
    return response;
  }

  async queryActivitiesRatePage(
    userId: string,
    query: ListQuery<ActivitiesFeedFilters>,
    signal?: AbortSignal
  ): Promise<ActivityRatePageResultDTO> {
    signal?.throwIfAborted();
    const [, response] = await Promise.all([
      this.waitForRouteDelay(LocalRatesService.RATES_ROUTE, signal),
      (async (): Promise<ActivityRatePageResultDTO> => {
        const ownerUserId = this.resolveDemoActivityUserId(userId);
        const page = await this.ratesRepository.queryActivityRateItemsPage(
          this.toActivityRateRecordQuery(ownerUserId, query)
        );
        const userIds = new Set<string>();
        for (const item of page.items) {
          if (item.userId?.trim()) {
            userIds.add(item.userId.trim());
          }
          if (item.secondaryUserId?.trim()) {
            userIds.add(item.secondaryUserId.trim());
          }
          if (item.bridgeUserId?.trim()) {
            userIds.add(item.bridgeUserId.trim());
          }
        }
        return {
          ...page,
          gameCounter: Math.max(
            0,
            Math.trunc(Number(this.usersRepository.queryUserById(ownerUserId)?.activities?.game) || 0)
          ),
          users: WorkspaceUsersMapper.toDtoList([...userIds]
            .map(id => this.usersRepository.queryUserById(id))
            .filter(user => user !== null))
        };
      })()
    ]);
    signal?.throwIfAborted();
    return response;
  }

  private resolveDemoActivityUserId(userId: string): string {
    return userId.trim() || this.usersRepository.firstDemoUserId();
  }

  private toActivityRateRecordQuery(userId: string, query: ListQuery<ActivitiesFeedFilters>): ActivityRateRecordQuery {
    const [mode, displayDirection] = activityRateFilter(query).split('-') as [
      'individual' | 'pair',
      'given' | 'received' | 'mutual' | 'met'
    ];
    const order = resolveActivityRateOrder(query);
    const normalizedSort = order.sort;
    const sortDirection = query.direction === 'asc' || query.direction === 'desc'
      ? query.direction
      : (normalizedSort === 'distance' ? 'asc' : 'desc');

    return {
      ownerUserId: userId,
      campaignId: query.filters?.campaignId,
      mode: mode === 'pair' ? 'pair' : 'single',
      displayDirection,
      socialBadgeEnabled: query.filters?.rateSocialBadgeEnabled,
      sort: normalizedSort,
      sortDirection,
      secondaryFilter: order.secondaryFilter,
      cursor: query.cursor,
      limit: Math.max(1, Math.trunc(query.pageSize)),
      rangeStartIso: query.rangeStart,
      rangeEndIso: query.rangeEnd
    };
  }
}
