import { TRANSPORT_ADAPTERS, HTTP_ADAPTER, LOCAL_ADAPTER } from '../../product-adapters';
import type { RatingSnapshot } from '@fssrepository/myscoutee-components';
import { Injectable, inject } from '@angular/core';

import type { UserGameMode, UserRatesSyncResult } from '../../../contracts/common/activity.interface';
import type { ActivityRateDTO } from '../../../contracts/common/activity.interface';
import type { UserRateOutboxRecord } from '../../../local/source/entity/affinity/rate.entity';

import { LocalRatesRepository } from '../../../local/source/repositories/affinity/rates.repository';
import {
  BaseUserRatesMapper,
  type UserRateRecordDTO,
  type UserRateGameCardPairRecordDTO,
  type UserRateGameCardRecordDTO
} from '../../mappers/affinity/rate.mapper';
import { RateOutboxRepository } from '../../repositories/affinity/rate-outbox.repository';
import { BaseRouteModeService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/base-route-mode.service';

@Injectable({
  providedIn: 'root'
})
export class RateOutboxService extends BaseRouteModeService {
  private readonly transportAdapters = inject(TRANSPORT_ADAPTERS);
  private readonly rateOutboxRepository = inject(RateOutboxRepository);
  private readonly localRatesRepository = inject(LocalRatesRepository);
  private readonly httpRatesService = this.transportAdapters.reference(HTTP_ADAPTER.RATES);

  private enqueueRating(input: UserRateRecordDTO): boolean {
    const nextRecord = BaseUserRatesMapper.toRecord(input);
    if (!nextRecord) return false;
    this.rateOutboxRepository.enqueueUserRateOutbox(nextRecord);
    return true;
  }

  enqueueGameCardRatingOutbox(input: UserRateGameCardRecordDTO): boolean {
    return this.enqueueRating(input);
  }

  enqueueGameCardPairRatingOutbox(input: UserRateGameCardPairRecordDTO): boolean {
    return this.enqueueRating(input);
  }

  enqueueActivityRateOutbox(
    ownerUserId: string,
    item: ActivityRateDTO,
    rating: number,
    direction?: ActivityRateDTO['direction'] | null,
    ratingSnapshot?: RatingSnapshot
  ): boolean {
    return this.enqueueRating({
      kind: 'activity-rate',
      ownerUserId,
      item,
      rating,
      direction,
      ratingSnapshot
    });
  }

  queryPendingRatedGameCardUserIds(raterUserId: string, mode: UserGameMode = 'single'): string[] {
    return BaseUserRatesMapper.pendingRatedGameCardUserIds(this.rateOutboxRepository.queryPendingUserRateRecords(), raterUserId, mode);
  }

  queryPendingRatedGameCardPairKeys(ownerUserId: string): string[] {
    const normalizedOwnerUserId = ownerUserId.trim();
    if (!normalizedOwnerUserId) {
      return [];
    }
    return [...BaseUserRatesMapper.pendingRatedGameCardPairKeys(
      this.rateOutboxRepository.queryPendingUserRateRecords(), normalizedOwnerUserId
    )];
  }

  queryPendingUserRatesOutbox(limit = 50): UserRateOutboxRecord[] {
    return this.rateOutboxRepository.queryPendingUserRatesOutbox(limit);
  }

  async flushPendingUserRatesOutboxBatch(limit = 50): Promise<void> {
    if (this.isLocalRouteEnabled('/activities/rates')) {
      await this.localRatesRepository.flushPendingUserRatesOutboxBatch(limit);
      return;
    }
    await this.httpRatesService.flushPendingUserRatesOutboxBatch(limit);
  }

  applyUserRatesSyncResult(batch: readonly UserRateOutboxRecord[], result: UserRatesSyncResult): void {
    this.rateOutboxRepository.applyUserRatesSyncResult(batch, result);
  }

  mergePendingOutboxRateItems(userId: string, items: readonly ActivityRateDTO[]): ActivityRateDTO[] {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return [];
    }
    const itemsById = new Map<string, ActivityRateDTO>();
    for (const item of items) {
      const normalizedId = item.id.trim();
      if (!normalizedId) {
        continue;
      }
      itemsById.set(normalizedId, { ...item });
    }
    for (const record of this.rateOutboxRepository.queryPendingUserRateRecords()) {
      if (record.ownerUserId?.trim() !== normalizedUserId) {
        continue;
      }
      const item = BaseUserRatesMapper.toDto(record);
      if (!item?.id?.trim()) {
        continue;
      }
      itemsById.set(item.id.trim(), { ...item });
    }
    return [...itemsById.values()]
      .sort((left, right) => right.happenedAt.localeCompare(left.happenedAt) || left.id.localeCompare(right.id));
  }
}
