import { Injectable, inject } from '@angular/core';

import type { ListQuery } from '@fssrepository/myscoutee-components';
import type { ActivitiesFeedFilters } from '../../../../contracts';
import type { ActivityRateDTO, ActivityRatePageResultDTO } from '../../../../contracts/common/activity.interface';
import type { IRatesService } from '../../../../contracts/common/activity.interface';
import { resolveActivityRateOrder } from '../../../../base/activity-rate-order';
import type { ActivityRateRecordQuery } from '../../entity/affinity/rate.entity';
import { LocalRouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/local/source/services/platform/route-delay.service';
import { WorkspaceUsersRepository } from '../../repositories/accounts/workspace-users.repository';
import { LocalRatesRepository } from '../../repositories/affinity/rates.repository';

@Injectable({
  providedIn: 'root'
})
export class LocalRatesService extends LocalRouteDelayService implements IRatesService {
  private static readonly RATES_ROUTE = '/activities/rates';
  private readonly usersRepository = inject(WorkspaceUsersRepository);
  private readonly ratesRepository = inject(LocalRatesRepository);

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
        const usersById = new Map(this.usersRepository.queryAllUsers().map(user => [user.id, { ...user }]));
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
          users: [...userIds]
            .map(userId => usersById.get(userId) ?? null)
            .filter((user): user is NonNullable<typeof user> => Boolean(user))
        };
      })()
    ]);
    signal?.throwIfAborted();
    return response;
  }

  private resolveDemoActivityUserId(userId: string): string {
    const normalizedUserId = userId.trim();
    if (normalizedUserId) {
      return normalizedUserId;
    }
    return this.usersRepository.queryAllUsers()[0]?.id ?? '';
  }

  private toActivityRateRecordQuery(userId: string, query: ListQuery<ActivitiesFeedFilters>): ActivityRateRecordQuery {
    const [mode, displayDirection] = this.activitiesRateFilter(query).split('-') as [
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
      socialBadgeEnabled: query.filters?.rateSocialBadgeEnabled === true,
      sort: normalizedSort,
      sortDirection,
      secondaryFilter: order.secondaryFilter,
      cursor: query.cursor,
      limit: Math.max(1, Math.trunc(query.pageSize)),
      rangeStartIso: query.rangeStart,
      rangeEndIso: query.rangeEnd
    };
  }

  private activitiesRateFilter(query: ListQuery<ActivitiesFeedFilters>): NonNullable<ActivitiesFeedFilters['rateFilter']> {
    const value = query.filters?.rateFilter;
    return value === 'individual-received'
      || value === 'individual-mutual'
      || value === 'individual-met'
      || value === 'pair-given'
      || value === 'pair-received'
      ? value
      : 'individual-given';
  }
}
