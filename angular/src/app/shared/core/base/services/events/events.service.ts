import { EventMembershipRemovalOptions } from '../../../contracts/common/activity.interface';
import { EventJoinOptions } from '../../../contracts/common/activity.interface';
import { TRANSPORT_ADAPTERS, HTTP_ADAPTER, LOCAL_ADAPTER, type AdapterInstance } from '../../product-adapters';
import { UiDateUtils, type ListQuery, type PageResult } from '@fssrepository/myscoutee-components';
import {
  Injectable,
  inject
} from '@angular/core';

import type {
  EventTournamentGroupDeleteRequestDTO,
  EventTournamentGroupsQueryDTO,
  EventTournamentGroupsStateDTO,
  EventTournamentGroupDTO,
  EventTournamentGroupUpsertRequestDTO,
  EventTournamentStageGroupsQueryDTO,
  EventTournamentStageSnapshotDTO,
  MingleStateDTO,
  SubEventLeaderboardEntryUpsertRequestDTO,
  SubEventLeaderboardState
} from '../../../contracts/events/event.interface';

import type { ActivitiesFeedFilters } from '../../../contracts';
import type { UserEventCountersDto } from '../../../contracts/accounts/workspace-user.interface';
import type { EventCheckoutBasket, EventCheckoutPaymentAudit, EventCheckoutPromoCodeValidationRequest, EventCheckoutPromoCodeValidationResult, EventCheckoutRequest, EventCheckoutStateChangeRequest, EventCheckoutSession, EventCheckoutSlotsQuery, EventCheckoutSlotsResult, EventParticipationActionResultDTO, EventWatchActionResultDTO } from '../../../contracts/common/activity.interface';

import type {
  ActivityEventDetailDTO,
  ActivityEventDTO,
  ActivityEventStageActionRequestDTO,
  ActivityEventStageActionResultDTO,
  ActivityEventPageResultDTO,
  ActivityEventExploreQuery,
  ActivityEventExploreQueryResult,
  ActivityEventRecord,
  EventInvitationContextDTO,
  ActivityEventSubEventsQueryDTO,
  ActivityEventSubEventsResultDTO
} from '../../../contracts/common/activity.interface';
import type { IEventsService } from '../../../contracts/common/activity.interface';
import {
  BaseRouteModeService
} from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/base-route-mode.service';
import { WorkspaceUsersService } from '../accounts/workspace-users.service';
import { RouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/route-delay.service';
import { WorkspaceUserProfileStore } from '../../../../ui/context/stores/profile/workspace-user-profile.store';

@Injectable({
  providedIn: 'root'
})
export class EventsService extends BaseRouteModeService implements IEventsService {
  private readonly transportAdapters = inject(TRANSPORT_ADAPTERS);
  private static readonly EVENTS_EXPLORE_ROUTE = '/activities/events/explore';
  private readonly localEventsService = this.transportAdapters.reference(LOCAL_ADAPTER.EVENTS);
  private readonly httpEventsService = this.transportAdapters.reference(HTTP_ADAPTER.EVENTS);
  private readonly userProfileStore = inject(WorkspaceUserProfileStore);
  private readonly usersService = inject(WorkspaceUsersService);
  private readonly routeDelay = inject(RouteDelayService);

  get localModeEnabled(): boolean {
    return this.isLocalRouteEnabled('/activities/events');
  }

  exportCalendar(signal?: AbortSignal): Promise<string> {
    const actorId = this.resolveActiveUserId();
    if (!actorId) return Promise.reject(new Error('No active user'));
    return this.localModeEnabled
      ? this.localEventsService.exportCalendar(actorId)
      : this.httpEventsService.exportCalendar(signal);
  }

  private get eventsService(): AdapterInstance<typeof LOCAL_ADAPTER.EVENTS> | AdapterInstance<typeof HTTP_ADAPTER.EVENTS> {
    return this.resolveRouteService('/activities/events', this.localEventsService, this.httpEventsService);
  }

  async queryActivitiesEventDTOPage(
    userId: string,
    query: ListQuery<ActivitiesFeedFilters>,
    signal?: AbortSignal
  ): Promise<ActivityEventPageResultDTO> {
    return this.eventsService.queryActivitiesEventDTOPage(userId, query, signal);
  }

  async loadActivityEvents(
    query: ListQuery<ActivitiesFeedFilters>,
    options: { signal?: AbortSignal } = {}
  ): Promise<PageResult<ActivityEventDTO, { eventCounters?: UserEventCountersDto | null }>> {
    const activeUserId = this.resolveActiveUserId();
    const page = await this.queryActivitiesEventDTOPage(
      activeUserId,
      query,
      options.signal
    );
    if (this.isCalendarActivitiesView(query.view) && query.filters?.eventScopeFilter !== 'trash') {
      const items = UiDateUtils.filterItemsByDateOnlyRange(
        page.items,
        query.rangeStart,
        query.rangeEnd,
        item => item.startAtIso,
        item => item.endAtIso
      );
      return {
        items,
        total: items.length,
        context: { eventCounters: page.eventCounters }
      };
    }
    return {
      items: page.items,
      total: page.total,
      nextCursor: page.nextCursor,
      context: { eventCounters: page.eventCounters }
    };
  }

  async saveActivityEvent(
    payload: ActivityEventDetailDTO
  ): Promise<ActivityEventDTO | null> {
    return this.eventsService.saveActivityEvent(payload);
  }

  async queryEventExplorePage(query: ActivityEventExploreQuery): Promise<ActivityEventExploreQueryResult> {
    return this.eventsService.queryEventExplorePage(query);
  }

  explorePollIntervalMs(): number {
    return this.routeDelay.resolveIntervalMs(EventsService.EVENTS_EXPLORE_ROUTE);
  }

  peekKnownItemById(userId: string, itemId: string): ActivityEventDTO | null {
    const normalizedItemId = itemId.trim();
    if (!normalizedItemId) {
      return null;
    }
    return this.eventsService.peekKnownItemById(userId, normalizedItemId);
  }

  peekKnownRecordById(userId: string, itemId: string): ActivityEventRecord | null {
    const normalizedItemId = itemId.trim();
    if (!normalizedItemId) {
      return null;
    }
    return this.localModeEnabled ? this.localEventsService.peekKnownRecordById(userId, normalizedItemId) : null;
  }

  async queryKnownRecordById(userId: string, itemId: string): Promise<ActivityEventRecord | null> {
    const normalizedItemId = itemId.trim();
    if (!normalizedItemId) {
      return null;
    }
    if (this.localModeEnabled) {
      return this.localEventsService.peekKnownRecordById(userId, normalizedItemId);
    }
    return this.httpEventsService.queryKnownRecordById(userId, normalizedItemId);
  }

  async loadEventDetailById(userId: string, eventId: string): Promise<ActivityEventDetailDTO | null> {
    const normalizedUserId = userId.trim();
    const normalizedEventId = eventId.trim();
    if (!normalizedUserId || !normalizedEventId) {
      return null;
    }
    return this.eventsService.loadEventDetailById(normalizedUserId, normalizedEventId);
  }

  async loadInvitationContext(userId: string, eventId: string): Promise<EventInvitationContextDTO | null> {
    const normalizedUserId = userId.trim();
    const normalizedEventId = eventId.trim();
    if (!normalizedUserId || !normalizedEventId) {
      return null;
    }
    return this.eventsService.loadInvitationContext(normalizedUserId, normalizedEventId);
  }

  async loadSubEventsById(
    userId: string,
    eventId: string,
    query?: ActivityEventSubEventsQueryDTO
  ): Promise<ActivityEventSubEventsResultDTO | null> {
    const normalizedUserId = userId.trim();
    const normalizedEventId = eventId.trim();
    if (!normalizedUserId || !normalizedEventId) {
      return null;
    }
    return this.eventsService.loadSubEventsById(normalizedUserId, normalizedEventId, query);
  }

  async loadCheckoutSlots(query: EventCheckoutSlotsQuery): Promise<EventCheckoutSlotsResult | null> {
    const normalizedUserId = query.userId?.trim();
    const normalizedEventId = query.eventId?.trim();
    if (!normalizedUserId || !normalizedEventId) {
      return null;
    }
    return this.eventsService.loadCheckoutSlots({
      ...query,
      userId: normalizedUserId,
      eventId: normalizedEventId
    });
  }

  async loadCheckoutBasketByEvent(userId: string, sourceId: string): Promise<EventCheckoutBasket | null> {
    const normalizedUserId = userId.trim();
    const normalizedSourceId = sourceId.trim();
    if (!normalizedUserId || !normalizedSourceId) {
      return null;
    }
    return this.eventsService.loadCheckoutBasketByEvent(normalizedUserId, normalizedSourceId);
  }

  async loadCheckoutPaymentAudit(
    userId: string,
    sourceId: string,
    paymentSessionId: string
  ): Promise<EventCheckoutPaymentAudit | null> {
    const normalizedUserId = userId.trim();
    const normalizedSourceId = sourceId.trim();
    const normalizedPaymentSessionId = paymentSessionId.trim();
    if (!normalizedUserId || !normalizedSourceId || !normalizedPaymentSessionId) {
      return null;
    }
    return this.eventsService.loadCheckoutPaymentAudit(
      normalizedUserId,
      normalizedSourceId,
      normalizedPaymentSessionId
    );
  }

  async validateCheckoutPromoCode(
    request: EventCheckoutPromoCodeValidationRequest
  ): Promise<EventCheckoutPromoCodeValidationResult | null> {
    const normalizedSourceId = request.sourceId?.trim();
    if (!normalizedSourceId) {
      return null;
    }
    return this.eventsService.validateCheckoutPromoCode({
      sourceId: normalizedSourceId,
      code: `${request.code ?? ''}`.trim().toUpperCase()
    });
  }

  async saveCheckoutBasket(request: EventCheckoutRequest): Promise<EventCheckoutBasket | null> {
    const basket = this.normalizeCheckoutRequest(request);
    return basket ? this.eventsService.saveCheckoutBasket(basket) : null;
  }

  async updateCheckoutBasketState(request: EventCheckoutStateChangeRequest): Promise<EventCheckoutBasket | null> {
    const change = this.normalizeCheckoutRequest(request);
    return change ? this.eventsService.updateCheckoutBasketState(change) : null;
  }

  async payEventCheckout(
    request: EventCheckoutStateChangeRequest,
    provider?: string | null
  ): Promise<EventParticipationActionResultDTO | null> {
    const payment = this.normalizeCheckoutRequest(request);
    return payment ? this.eventsService.payEventCheckout(payment, provider) : null;
  }

  private normalizeCheckoutRequest<T extends EventCheckoutRequest | EventCheckoutStateChangeRequest>(request: T): T | null {
    const userId = request.userId?.trim();
    const sourceId = request.sourceId?.trim();
    return userId && sourceId ? { ...request, userId, sourceId } : null;
  }

  cancelItem(userId: string, sourceId: string): Promise<EventParticipationActionResultDTO | null> {
    return this.eventsService.cancelItem(userId, sourceId);
  }

  trashItem(userId: string, sourceId: string): Promise<EventParticipationActionResultDTO | null> {
    return this.eventsService.trashItem(userId, sourceId);
  }

  publishItem(userId: string, sourceId: string): Promise<EventParticipationActionResultDTO | null> {
    return this.eventsService.publishItem(userId, sourceId);
  }

  unpublishItem(userId: string, sourceId: string): Promise<EventParticipationActionResultDTO | null> {
    return this.eventsService.unpublishItem(userId, sourceId);
  }

  restoreItem(userId: string, sourceId: string): Promise<EventParticipationActionResultDTO | null> {
    return this.eventsService.restoreItem(userId, sourceId);
  }

  watchEvent(userId: string, sourceId: string): Promise<EventWatchActionResultDTO | null> {
    return this.eventsService.watchEvent(userId, sourceId);
  }

  unwatchEvent(userId: string, sourceId: string): Promise<EventWatchActionResultDTO | null> {
    return this.eventsService.unwatchEvent(userId, sourceId);
  }

  takeOverItem(userId: string, sourceId: string): Promise<void> {
    return this.eventsService.takeOverItem(userId, sourceId);
  }

  applyStageAction(request: ActivityEventStageActionRequestDTO): Promise<ActivityEventStageActionResultDTO | null> {
    return this.eventsService.applyStageAction(request);
  }

  querySubEventLeaderboard(eventId: string, subEventId: string): Promise<SubEventLeaderboardState | null> {
    return this.eventsService.querySubEventLeaderboard(eventId, subEventId);
  }

  queryTournamentGroups(query: EventTournamentGroupsQueryDTO): Promise<EventTournamentGroupsStateDTO | null> {
    return this.eventsService.queryTournamentGroups(query);
  }

  queryTournamentStageGroups(query: EventTournamentStageGroupsQueryDTO): Promise<EventTournamentGroupDTO[]> {
    return this.eventsService.queryTournamentStageGroups(query);
  }

  queryTournamentStageSnapshot(query: EventTournamentStageGroupsQueryDTO): Promise<EventTournamentStageSnapshotDTO> {
    return this.eventsService.queryTournamentStageSnapshot(query);
  }

  queryMingleState(
    userId: string,
    eventId?: string | null,
    roundNumber?: number | null
  ): Promise<MingleStateDTO | null> {
    return this.eventsService.queryMingleState(userId, eventId, roundNumber);
  }

  applyMingleAction(eventId: string, actorUserId: string, action: string, expectedRevision?: number): Promise<MingleStateDTO | null> {
    return this.eventsService.applyMingleAction(eventId, actorUserId, action, expectedRevision);
  }

  saveTournamentGroup(request: EventTournamentGroupUpsertRequestDTO): Promise<EventTournamentGroupsStateDTO | null> {
    return this.eventsService.saveTournamentGroup(request);
  }

  deleteTournamentGroup(request: EventTournamentGroupDeleteRequestDTO): Promise<EventTournamentGroupsStateDTO | null> {
    return this.eventsService.deleteTournamentGroup(request);
  }

  upsertSubEventLeaderboardEntry(request: SubEventLeaderboardEntryUpsertRequestDTO): Promise<SubEventLeaderboardState | null> {
    return this.eventsService.upsertSubEventLeaderboardEntry(request);
  }

  requestJoin(
    userId: string,
    sourceId: string,
    options: EventJoinOptions = {}
  ): Promise<EventParticipationActionResultDTO | null> {
    return this.eventsService.requestJoin(userId, sourceId, options);
  }

  leaveEvent(
    userId: string,
    sourceId: string,
    options: EventMembershipRemovalOptions = {}
  ): Promise<EventParticipationActionResultDTO | null> {
    return this.eventsService.leaveEvent(userId, sourceId, options);
  }

  authorizeCheckout(request: EventCheckoutRequest): Promise<EventCheckoutSession | null> {
    return this.eventsService.authorizeCheckout(request);
  }

  private resolveActiveUserId(): string {
    return this.userProfileStore.resolveActiveUserId(() => this.sessionService.currentSession(), () => this.usersService.peekCachedUsers());
  }

  private isCalendarActivitiesView(view: string | undefined): boolean {
    return view === 'week' || view === 'month';
  }
}
