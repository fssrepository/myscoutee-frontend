import { TRANSPORT_ADAPTERS, HTTP_ADAPTER, LOCAL_ADAPTER, type AdapterInstance } from '../../product-adapters';
import { type RatingSnapshot, type ListQuery } from '@fssrepository/myscoutee-components';
import { Injectable, inject } from '@angular/core';

import type { ActivitiesFeedFilters } from '../../../contracts';
import type { ActivityRateCounters, ActivityRateDTO, ActivityRatePageResultDTO } from '../../../contracts/common/activity.interface';
import type { IRatesService } from '../../../contracts/common/activity.interface';

import { BaseRouteModeService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/base-route-mode.service';
import { GameService } from '../accounts/game.service';
import { RateOutboxService } from './rate-outbox.service';

@Injectable({
  providedIn: 'root'
})
export class RatesService extends BaseRouteModeService implements IRatesService {
  private readonly transportAdapters = inject(TRANSPORT_ADAPTERS);
  private readonly localRatesService = this.transportAdapters.reference(LOCAL_ADAPTER.RATES);
  private readonly httpRatesService = this.transportAdapters.reference(HTTP_ADAPTER.RATES);
  private readonly gameService = inject(GameService);
  private readonly rateOutboxService = inject(RateOutboxService);

  private get ratesService(): AdapterInstance<typeof LOCAL_ADAPTER.RATES> | AdapterInstance<typeof HTTP_ADAPTER.RATES> {
    return this.resolveRouteService('/activities/rates', this.localRatesService, this.httpRatesService);
  }

  recordActivityRate(
    ownerUserId: string,
    item: ActivityRateDTO,
    rating: number,
    direction?: ActivityRateDTO['direction'] | null,
    ratingSnapshot?: RatingSnapshot
  ): void {
    if (!this.rateOutboxService.enqueueActivityRateOutbox(ownerUserId, item, rating, direction, ratingSnapshot)) return;
    this.gameService.resetUserGameCardsStack(ownerUserId);
    this.gameService.kickUserRatesOutboxSync();
  }

  peekRateCounters(userId: string, campaignId?: string | null): ActivityRateCounters {
    return this.ratesService.peekRateCounters(userId, campaignId);
  }

  peekRateItem(userId: string, id: string, campaignId?: string | null, suggestedPeerId?: string): ActivityRateDTO | null {
    return this.ratesService.peekRateItem(userId, id, campaignId, suggestedPeerId);
  }

  peekRateItemsByUser(userId: string, campaignId?: string | null): ActivityRateDTO[] {
    return this.ratesService.peekRateItemsByUser(userId, campaignId);
  }

  async queryRateItemsByUser(userId: string): Promise<ActivityRateDTO[]> {
    return this.ratesService.queryRateItemsByUser(userId);
  }

  async queryActivitiesRatePage(
    userId: string,
    query: ListQuery<ActivitiesFeedFilters>,
    signal?: AbortSignal
  ): Promise<ActivityRatePageResultDTO> {
    return this.ratesService.queryActivitiesRatePage(userId, query, signal);
  }
}
