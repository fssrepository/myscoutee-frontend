import {
  Injectable,
  inject
} from '@angular/core';

import {
  ActivityUtils
} from '../../activity-utils';
import type * as ContractTypes from '../../../contracts';
import type { ListQuery, PageResult } from '@fssrepository/myscoutee-components';
import type { ActivitiesFeedFilters, EventExploreFeedFilters } from '../../../contracts';
import type { ChatDTO } from '@fssrepository/myscoutee-base/app/shared/core/contracts/chat/chat.interface';
import type { UserDto } from '../../../contracts/accounts/workspace-user.interface';
import type { ActivityEventRecord, ActivityRateDTO, ActivityRateCounters } from '../../../contracts/common/activity.interface';
import {
  EventChatsService
} from '../chat/event-chats.service';
import {
  EventsService
} from '../events/events.service';
import {
  RatesService
} from '../affinity/rates.service';
import {
  BaseRouteModeService
} from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/base-route-mode.service';
import { WorkspaceUserProfileStore } from '../../../../ui/context/stores/profile/workspace-user-profile.store';

@Injectable({
  providedIn: 'root'
})
export class ActivitiesService extends BaseRouteModeService {
  private readonly eventsService = inject(EventsService);
  private readonly chatsService = inject(EventChatsService);
  private readonly ratesService = inject(RatesService);
  private readonly userProfileStore = inject(WorkspaceUserProfileStore);

  async loadExplore(query: ListQuery<EventExploreFeedFilters>): Promise<PageResult<ActivityEventRecord>> {
    const filters = this.resolveExploreFilters(query.filters);
    const result = await this.eventsService.queryEventExplorePage({
      ...filters,
      limit: this.resolveExplorePageSize(query.pageSize),
      cursor: query.cursor ?? null
    });
    return {
      items: result.records.map(record => this.cloneExploreRecord(record)),
      total: result.total,
      nextCursor: result.nextCursor
    };
  }

  explorePollIntervalMs(): number {
    return this.eventsService.explorePollIntervalMs();
  }

  async loadActivityChats(
    query: ListQuery<ActivitiesFeedFilters>,
    options: { signal?: AbortSignal } = {}
  ): Promise<PageResult<ChatDTO, { chats?: number; chatCounters?: ContractTypes.UserChatCountersDto }>> {
    const page = await this.chatsService.queryActivitiesChatPage(
      this.resolveActiveUserId(),
      query,
      options.signal
    );
    return {
      items: page.items,
      total: page.total,
      nextCursor: page.nextCursor ?? null,
      context: page.context
    };
  }

  async loadActivityRates(
    query: ListQuery<ActivitiesFeedFilters>,
    options: { signal?: AbortSignal } = {}
  ): Promise<PageResult<ActivityRateDTO, { users: UserDto[]; gameCounter?: number; rateCounters?: ActivityRateCounters | null }>> {
    const activeUserId = this.resolveActiveUserId();
    const page = await this.ratesService.queryActivitiesRatePage(activeUserId, query, options.signal);
    return {
      items: page.items.map(item => ({ ...item })),
      total: page.total,
      nextCursor: page.nextCursor ?? null,
      context: {
        users: (page.users ?? []).map(user => ({ ...user, images: [...(user.images ?? [])] })),
        gameCounter: page.gameCounter,
        rateCounters: page.rateCounters
      }
    };
  }

  private resolveActiveUserId(): string {
    return this.userProfileStore.resolveActiveUserId(() => this.sessionService.currentSession(), () => []);
  }

  private resolveExploreFilters(
    input: Partial<EventExploreFeedFilters> | null | undefined
  ): EventExploreFeedFilters {
    return {
      userId: input?.userId?.trim() || this.resolveActiveUserId(),
      order: this.normalizeEventExploreOrder(input?.order),
      view: this.normalizeEventExploreView(input?.view),
      followedOnly: input?.followedOnly === true,
      friendsOnly: input?.friendsOnly === true,
      openSpotsOnly: input?.openSpotsOnly === true,
      topic: this.normalizeEventExploreTopic(input?.topic ?? ''),
      mode: input?.mode ?? '',
      excludedSourceIds: this.normalizeEventExploreExcludedSourceIds(input?.excludedSourceIds)
    };
  }

  private normalizeEventExploreOrder(value: unknown): ContractTypes.EventExploreOrder {
    return value === 'past-events'
      || value === 'nearby'
      || value === 'most-relevant'
      || value === 'top-rated'
      ? value
      : 'upcoming';
  }

  private normalizeEventExploreView(value: unknown): ContractTypes.EventExploreView {
    return value === 'distance' ? 'distance' : 'day';
  }

  private normalizeEventExploreTopic(value: string | null | undefined): string {
    return ActivityUtils.normalizeText(`${value ?? ''}`.replace(/^#+\s*/, '').trim());
  }

  private normalizeEventExploreExcludedSourceIds(value: readonly string[] | null | undefined): string[] {
    if (!Array.isArray(value)) {
      return [];
    }
    return [...new Set(value
      .map(sourceId => `${sourceId ?? ''}`.trim())
      .filter(sourceId => sourceId.length > 0))];
  }

  private resolveExplorePageSize(value: number): number {
    if (!Number.isFinite(value)) {
      return 10;
    }
    return Math.max(1, Math.trunc(Number(value)));
  }

  private cloneExploreRecord(record: ActivityEventRecord): ActivityEventRecord {
    return {
      ...record,
      topics: [...record.topics]
    };
  }

}
