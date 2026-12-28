import { EventMembershipRemovalOptions } from '../../../contracts/common/activity.interface';
import { EventJoinOptions } from '../../../contracts/common/activity.interface';
import { requestWithAbort } from '@fssrepository/myscoutee-base/app/shared/core/http/request-lifecycle';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { environment } from '../../../../../../environments/environment';
import { PricingBuilder } from '../../../base/builders';
import { RouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/route-delay.service';
import type { ActivityPendingReason } from '../../../common/workspace-constants';
import type {
  EventTournamentGroupDeleteRequestDTO,
  EventTournamentGroupsQueryDTO,
  EventTournamentGroupsStateDTO,
  EventTournamentGroupDTO,
  EventTournamentGroupUpsertRequestDTO,
  EventTournamentStageGroupsQueryDTO,
  EventTournamentStageSnapshotDTO,
  EventTournamentStageDTO,
  MingleStateDTO,
  SubEventLeaderboardEntryUpsertRequestDTO,
  SubEventLeaderboardState
} from '../../../contracts/events/event.interface';
import { ActivityEventDetailDTO, EVENT_CHECKOUT_PROMO_CODE_INVALID_MESSAGE_KEY, type ActivityEventDTO } from '../../../contracts/common/activity.interface';
import { FeedbackDetailDto, FeedbackPageResultDto } from '../../../contracts/feedback/feedback.interface';
import type { ListQuery } from '@fssrepository/myscoutee-components';
import type { ActivitiesFeedFilters } from '../../../contracts';
import type { UserEventCountersDto } from '../../../contracts/accounts/workspace-user.interface';
import type { EventCheckoutAssetSelection, EventCheckoutBasket, EventCheckoutBasketItem, EventCheckoutLineItem, EventCheckoutPaymentAudit, EventCheckoutOptionalSubEvent, EventCheckoutPricingSummaryRow, EventCheckoutPromoCodeValidationRequest, EventCheckoutPromoCodeValidationResult, EventCheckoutRequest, EventCheckoutResultState, EventCheckoutState, EventCheckoutStateChangeRequest, EventCheckoutSession, EventCheckoutSlot, EventCheckoutSlotDay, EventCheckoutSlotsQuery, EventCheckoutSlotsResult, EventParticipationActionResultDTO, EventWatchActionResultDTO } from '../../../contracts/common/activity.interface';
import type { FeedbackQueryDto, FeedbackReceivedEventDto, FeedbackNoteRequestDto, FeedbackPageQueryDto, FeedbackStatDto, FeedbackStatQueryDto, FeedbackStateDto } from '../../../contracts/feedback/feedback.interface';
import type {
  ActivityEventStageActionRequestDTO,
  ActivityEventStageActionResultDTO,
  ActivityEventPageResultDTO,
  ActivityEventExploreQuery,
  ActivityEventExploreQueryResult,
  ActivityEventRecord,
  ActivityCurrentUserMembershipStatus,
  ActivityMemberDTO,
  EventInvitationContextDTO,
  ActivityEventSubEventsQueryDTO,
  SubEventsSlotDTO,
  ActivityEventSubEventsResultDTO,
  ActivityEventScopeFilter
} from '../../../contracts/common/activity.interface';
import type { IEventsService } from '../../../contracts/common/activity.interface';

interface HttpEventsFilterRequest {
  campaignId?: string | null;
  userId: string;
  filter: ActivityEventScopeFilter;
  hostingPublicationFilter: 'all' | 'drafts';
  secondaryFilter?: 'recent' | 'relevant' | 'past';
  sort?: 'date' | 'distance' | 'relevance';
  view?: 'month' | 'week' | 'day' | 'distance';
  limit?: number;
  cursor?: string | null;
  anchorDate?: string;
  rangeStart?: string;
  rangeEnd?: string;
}

type HttpActivityEventPageResponse = ActivityEventDTO[] | {
  items?: ActivityEventDTO[] | null;
  records?: ActivityEventDTO[] | null;
  total?: number | null;
  nextCursor?: string | null;
  eventCounters?: UserEventCountersDto | null;
} | null;

@Injectable({
  providedIn: 'root'
})
export class HttpEventsService implements IEventsService {
  private static readonly PROMO_CODE_VALIDATION_ROUTE = '/activities/events/checkout/promo-code/validate';
  private static readonly PAYMENT_AUTHORIZATION_ROUTE = '/activities/events/checkout/authorize';
  private static readonly EVENT_PAYMENT_ROUTE = '/activities/events/checkout/pay';
  private readonly http = inject(HttpClient);
  private readonly routeDelay = inject(RouteDelayService);
  private readonly apiBaseUrl = environment.apiBaseUrl ?? '/api';

  exportCalendar(signal?: AbortSignal): Promise<string> {
    return this.requestWithAbort(this.http.get(`${this.apiBaseUrl}/activities/events/calendar/export`, {
      responseType: 'text'
    }), signal);
  }

  async queryItemsByUser(userId: string): Promise<ActivityEventRecord[]> {
    return this.getRecords('/activities/events', userId);
  }

  peekItemsByUser(_userId: string): ActivityEventRecord[] {
    return [];
  }

  async queryInvitationItemsByUser(userId: string): Promise<ActivityEventRecord[]> {
    return this.getRecords('/activities/events/invitations', userId);
  }

  async queryEventItemsByUser(userId: string): Promise<ActivityEventRecord[]> {
    return this.getRecords('/activities/events/attending', userId);
  }

  async queryTrashedItemsByUser(userId: string): Promise<ActivityEventRecord[]> {
    return this.getRecords('/activities/events/trash', userId);
  }

  async queryActivitiesEventDTOPage(
    userId: string,
    query: ListQuery<ActivitiesFeedFilters>,
    signal?: AbortSignal
  ): Promise<ActivityEventPageResultDTO> {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return {
        items: [],
        total: 0,
        nextCursor: null
      };
    }
    try {
      const response = await this.requestWithAbort(
        this.http.post<HttpActivityEventPageResponse>(
          `${this.apiBaseUrl}/activities/events/filter`,
          this.toHttpEventsFilterRequest(normalizedUserId, query)
        ),
        signal
      );
      if (Array.isArray(response)) {
        const items = this.cloneDTOs(response);
        return {
          items,
          total: items.length,
          nextCursor: null
        };
      }
      const responseItems = Array.isArray(response?.items)
        ? response.items
        : Array.isArray(response?.records)
          ? response.records
          : [];
      const items = this.cloneDTOs(responseItems);
      const eventCounters = this.normalizeEventCounterSnapshot(response?.eventCounters);
      return {
        items,
        total: Number.isFinite(response?.total) ? Math.max(0, Math.trunc(Number(response?.total))) : items.length,
        nextCursor: typeof response?.nextCursor === 'string' ? response.nextCursor : null,
        ...(eventCounters ? { eventCounters } : {})
      };
    } catch (error) {
      if (this.isAbortError(error)) {
        throw error;
      }
      // A transport/server failure is not an authoritative empty page. Let
      // SmartList's poll scheduler retain its last successful snapshot and
      // retry on the next interval.
      throw error;
    }
  }

  private normalizeEventCounterSnapshot(
    value: UserEventCountersDto | null | undefined
  ): UserEventCountersDto | null {
    if (!value) {
      return null;
    }
    const count = (candidate: unknown): number => Number.isFinite(candidate)
      ? Math.max(0, Math.trunc(Number(candidate)))
      : 0;
    return {
      all: count(value.all),
      active: count(value.active),
      pending: count(value.pending),
      invitations: count(value.invitations),
      hosting: count(value.hosting),
      drafts: count(value.drafts),
      watchlist: count(value.watchlist),
      trash: count(value.trash)
    };
  }

  private toHttpEventsFilterRequest(
    userId: string,
    query: ListQuery<ActivitiesFeedFilters>
  ): HttpEventsFilterRequest {
    const view = this.activitiesView(query);
    const secondaryFilter = this.activitiesSecondaryFilter(query);
    return {
      userId,
      filter: this.activitiesEventScopeFilter(query),
      campaignId: query.filters?.campaignId,
      hostingPublicationFilter: this.activitiesHostingPublicationFilter(query),
      secondaryFilter,
      sort: this.activitiesSort(query, view, secondaryFilter),
      view,
      limit: Math.max(1, Math.trunc(Number(query.pageSize) || 10)),
      cursor: query.cursor ?? null,
      anchorDate: query.anchorDate,
      rangeStart: query.rangeStart,
      rangeEnd: query.rangeEnd
    };
  }

  private activitiesEventScopeFilter(query: ListQuery<ActivitiesFeedFilters>): ActivityEventScopeFilter {
    const value = query.filters?.eventScopeFilter;
    if (
      value === 'all'
      || value === 'active-events'
      || value === 'pending'
      || value === 'invitations'
      || value === 'my-events'
      || value === 'drafts'
      || value === 'watchlist'
      || value === 'trash'
    ) {
      return value;
    }
    return 'active-events';
  }

  private activitiesHostingPublicationFilter(query: ListQuery<ActivitiesFeedFilters>): HttpEventsFilterRequest['hostingPublicationFilter'] {
    return query.filters?.hostingPublicationFilter === 'drafts' ? 'drafts' : 'all';
  }

  private activitiesSecondaryFilter(query: ListQuery<ActivitiesFeedFilters>): HttpEventsFilterRequest['secondaryFilter'] {
    const value = query.filters?.secondaryFilter;
    return value === 'relevant' || value === 'past' ? value : 'recent';
  }

  private activitiesView(query: ListQuery<ActivitiesFeedFilters>): HttpEventsFilterRequest['view'] {
    const value = query.view;
    return value === 'month' || value === 'week' || value === 'distance' ? value : 'day';
  }

  private activitiesSort(
    query: ListQuery<ActivitiesFeedFilters>,
    view: HttpEventsFilterRequest['view'],
    secondaryFilter: HttpEventsFilterRequest['secondaryFilter']
  ): HttpEventsFilterRequest['sort'] {
    const value = query.sort;
    if (value === 'date' || value === 'distance' || value === 'relevance') {
      return value;
    }
    if (view === 'distance') {
      return 'distance';
    }
    return secondaryFilter === 'relevant' ? 'relevance' : 'date';
  }

  async loadEventDetailById(userId: string, eventId: string): Promise<ActivityEventDetailDTO | null> {
    const normalizedUserId = userId.trim();
    const normalizedEventId = eventId.trim();
    if (!normalizedUserId || !normalizedEventId) {
      return null;
    }
    try {
      const response = await this.http
        .get<Partial<ActivityEventDetailDTO> | null>(`${this.apiBaseUrl}/activities/events/detail`, {
          params: new HttpParams()
            .set('userId', normalizedUserId)
            .set('eventId', normalizedEventId)
        })
        .toPromise();
      return response ? new ActivityEventDetailDTO().apply(response) : null;
    } catch {
      return null;
    }
  }

  async loadInvitationContext(userId: string, eventId: string): Promise<EventInvitationContextDTO | null> {
    const normalizedUserId = userId.trim();
    const normalizedEventId = eventId.trim();
    if (!normalizedUserId || !normalizedEventId) {
      return null;
    }
    try {
      const response = await this.http
        .get<{
          record?: ActivityEventRecord | null;
          members?: ActivityMemberDTO[] | null;
          checkoutBasket?: EventCheckoutBasket | null;
          vipPricingOffer?: EventInvitationContextDTO['vipPricingOffer'];
        } | null>(`${this.apiBaseUrl}/activities/events/invitation-context`, {
          params: new HttpParams()
            .set('userId', normalizedUserId)
            .set('eventId', normalizedEventId)
        })
        .toPromise();
      return response ? {
        record: this.cloneRecords(response.record ? [response.record] : [])[0] ?? null,
        members: (response.members ?? []).map(member => ({
          ...member,
          profile: member.profile ? { ...member.profile } : member.profile,
          involvements: (member.involvements ?? []).map(item => ({ ...item }))
        })),
        checkoutBasket: ActivityEventDetailDTO.cloneCheckoutBasket(response.checkoutBasket),
        vipPricingOffer: response.vipPricingOffer ? structuredClone(response.vipPricingOffer) : null
      } : null;
    } catch {
      return null;
    }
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
    try {
      const response = await this.http
        .post<{
          mode?: string | null;
          slots?: SubEventsSlotDTO[] | null;
          calendarCells?: ActivityEventSubEventsResultDTO['calendarCells'];
          canAccessResources?: boolean;
          total?: number | null;
          nextCursor?: string | null;
        } | null>(
          `${this.apiBaseUrl}/activities/events/sub-events`,
          {
            ...(query ?? {}),
            userId: normalizedUserId,
            eventId: normalizedEventId
          }
        )
        .toPromise();
      const mode = response?.mode;
      if (mode !== 'Casual' && mode !== 'Tournament' && mode !== 'Mingle') {
        return null;
      }
      return {
        mode,
        slots: response?.slots ?? [],
        calendarCells: response?.calendarCells ?? [],
        canAccessResources: response?.canAccessResources === true,
        total: Number.isFinite(response?.total) ? Math.max(0, Math.trunc(Number(response?.total))) : null,
        nextCursor: typeof response?.nextCursor === 'string' ? response.nextCursor : null
      };
    } catch {
      return null;
    }
  }

  private requestWithAbort<T>(request$: Observable<T>, signal?: AbortSignal): Promise<T> {
    return requestWithAbort(request$, signal);
  }

  private createAbortError(): Error {
    const error = new Error('Request aborted.');
    error.name = 'AbortError';
    return error;
  }

  private isAbortError(error: unknown): boolean {
    return error instanceof Error && error.name === 'AbortError';
  }

  async queryExploreItems(userId: string): Promise<ActivityEventRecord[]> {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return [];
    }
    try {
      const response = await this.http
        .post<ActivityEventRecord[] | null>(`${this.apiBaseUrl}/activities/events/explore`, {
          userId: normalizedUserId
        })
        .toPromise();
      return this.cloneRecords(response);
    } catch {
      return [];
    }
  }

  peekExploreItems(_userId: string): ActivityEventRecord[] {
    return [];
  }

  peekKnownItemById(_userId: string, _itemId: string): ActivityEventDTO | null {
    return null;
  }

  async loadCheckoutSlots(query: EventCheckoutSlotsQuery): Promise<EventCheckoutSlotsResult | null> {
    const normalizedUserId = query.userId?.trim();
    const normalizedEventId = query.eventId?.trim();
    if (!normalizedUserId || !normalizedEventId) {
      return null;
    }
    try {
      const response = await this.http
        .post<EventCheckoutSlotsResult | null>(
          `${this.apiBaseUrl}/activities/events/checkout/slots`,
          {
            ...query,
            userId: normalizedUserId,
            eventId: normalizedEventId
          }
        )
        .toPromise();
      return this.cloneCheckoutSlotsResult(response);
    } catch {
      return null;
    }
  }

  async loadCheckoutBasketByEvent(userId: string, sourceId: string): Promise<EventCheckoutBasket | null> {
    const normalizedUserId = userId.trim();
    const normalizedSourceId = sourceId.trim();
    if (!normalizedUserId || !normalizedSourceId) {
      return null;
    }
    try {
      const response = await this.http
        .get<EventCheckoutBasket | null>(
          `${this.apiBaseUrl}/activities/events/checkout/basket`,
          {
            params: new HttpParams()
              .set('userId', normalizedUserId)
              .set('sourceId', normalizedSourceId)
          }
        )
        .toPromise();
      return ActivityEventDetailDTO.cloneCheckoutBasket(response);
    } catch {
      return null;
    }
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
    try {
      const response = await this.http
        .get<EventCheckoutPaymentAudit | null>(
          `${this.apiBaseUrl}/activities/events/checkout/payment-audit`,
          {
            params: new HttpParams()
              .set('userId', normalizedUserId)
              .set('sourceId', normalizedSourceId)
              .set('paymentSessionId', normalizedPaymentSessionId)
          }
        )
        .toPromise();
      return this.normalizeCheckoutPaymentAudit(response);
    } catch {
      return null;
    }
  }

  async validateCheckoutPromoCode(
    request: EventCheckoutPromoCodeValidationRequest
  ): Promise<EventCheckoutPromoCodeValidationResult | null> {
    const sourceId = request.sourceId?.trim();
    const code = `${request.code ?? ''}`.trim().toUpperCase();
    if (!sourceId) {
      return null;
    }
    try {
      const response = await this.routeDelay.withRequestTimeout(
        HttpEventsService.PROMO_CODE_VALIDATION_ROUTE,
        this.http
          .post<EventCheckoutPromoCodeValidationResult | null>(
            `${this.apiBaseUrl}${HttpEventsService.PROMO_CODE_VALIDATION_ROUTE}`,
            { sourceId, code }
          )
          .toPromise(),
        'Promo code validation timed out.'
      );
      return this.normalizePromoCodeValidationResult(response, code);
    } catch {
      return null;
    }
  }

  async saveCheckoutBasket(request: EventCheckoutRequest): Promise<EventCheckoutBasket | null> {
    const normalizedUserId = request.userId?.trim();
    const normalizedSourceId = request.sourceId?.trim();
    if (!normalizedUserId || !normalizedSourceId) {
      return null;
    }
    try {
      const response = await this.http
        .post<EventCheckoutBasket | null>(
          `${this.apiBaseUrl}/activities/events/checkout/basket`,
          {
            ...request,
            userId: normalizedUserId,
            sourceId: normalizedSourceId
          }
        )
        .toPromise();
      return ActivityEventDetailDTO.cloneCheckoutBasket(response);
    } catch {
      return null;
    }
  }

  async updateCheckoutBasketState(request: EventCheckoutStateChangeRequest): Promise<EventCheckoutBasket | null> {
    const normalizedUserId = request.userId?.trim();
    const normalizedSourceId = request.sourceId?.trim();
    if (!normalizedUserId || !normalizedSourceId) {
      return null;
    }
    const response = await this.http
      .post<EventCheckoutBasket | null>(
        `${this.apiBaseUrl}/activities/events/checkout/state`,
        {
          ...request,
          userId: normalizedUserId,
          sourceId: normalizedSourceId
        }
      )
      .toPromise();
    return ActivityEventDetailDTO.cloneCheckoutBasket(response);
  }

  async payEventCheckout(
    request: EventCheckoutStateChangeRequest,
    provider?: string | null
  ): Promise<EventParticipationActionResultDTO | null> {
    const normalizedUserId = request.userId?.trim();
    const normalizedSourceId = request.sourceId?.trim();
    if (!normalizedUserId || !normalizedSourceId) {
      return null;
    }
    const normalizedProvider = `${provider ?? ''}`.trim().toLowerCase();
    const options = normalizedProvider
      ? { params: new HttpParams().set('provider', normalizedProvider) }
      : {};
    const response = await this.routeDelay.withRequestTimeout(
      HttpEventsService.EVENT_PAYMENT_ROUTE,
      this.http.post<EventParticipationActionResultDTO | null>(
        `${this.apiBaseUrl}${HttpEventsService.EVENT_PAYMENT_ROUTE}`,
        {
          ...request,
          userId: normalizedUserId,
          sourceId: normalizedSourceId,
          checkoutState: 'pay',
          resultState: 'succeeded',
          pendingReason: null
        },
        options
      ).toPromise(),
      'Payment provider request timed out.',
      120000
    );
    return this.normalizeParticipationActionResult(response);
  }

  async queryEventExplorePage(query: ActivityEventExploreQuery): Promise<ActivityEventExploreQueryResult> {
    const normalizedUserId = query.userId.trim();
    if (!normalizedUserId) {
      return {
        records: [],
        total: 0,
        nextCursor: null
      };
    }
    try {
      const response = await this.http
        .post<ActivityEventRecord[] | ActivityEventExploreQueryResult | null>(
          `${this.apiBaseUrl}/activities/events/explore`,
          {
            ...query,
            userId: normalizedUserId,
            excludedSourceIds: this.normalizeSourceIds(query.excludedSourceIds)
          }
        )
        .toPromise();
      if (Array.isArray(response)) {
        const records = this.cloneRecords(response);
        return {
          records,
          total: records.length,
          nextCursor: null
        };
      }
      const records = this.cloneRecords(response?.records).map(record => ({
        ...record,
        exploreSortKey: response?.sortKeys?.[record.id]
      }));
      return {
        records,
        total: Number.isFinite(response?.total) ? Math.max(0, Math.trunc(Number(response?.total))) : records.length,
        nextCursor: typeof response?.nextCursor === 'string' ? response.nextCursor : null
      };
    } catch (error) {
      // Preserve the distinction between a successful empty Explore page and
      // an unavailable backend so a background poll cannot erase good data.
      throw error;
    }
  }

  peekEventExplorePage(_query: ActivityEventExploreQuery): ActivityEventExploreQueryResult {
    return {
      records: [],
      total: 0,
      nextCursor: null
    };
  }

  async cancelItem(userId: string, sourceId: string): Promise<EventParticipationActionResultDTO | null> {
    const response = await this.http.post<EventParticipationActionResultDTO | null>(
      `${this.apiBaseUrl}/activities/events/cancel`, { userId: userId.trim(), sourceId: sourceId.trim() }
    ).toPromise();
    return this.normalizeParticipationActionResult(response);
  }

  async trashItem(userId: string, sourceId: string): Promise<EventParticipationActionResultDTO | null> {
    const response = await this.http
      .post<EventParticipationActionResultDTO | null>(
        `${this.apiBaseUrl}/activities/events/trash`,
        { userId: userId.trim(), sourceId: sourceId.trim() }
      )
      .toPromise();
    return this.normalizeParticipationActionResult(response);
  }

  async publishItem(userId: string, sourceId: string): Promise<EventParticipationActionResultDTO | null> {
    const response = await this.http
      .post<EventParticipationActionResultDTO | null>(
        `${this.apiBaseUrl}/activities/events/publish`,
        { userId: userId.trim(), sourceId: sourceId.trim() }
      )
      .toPromise();
    return this.normalizeParticipationActionResult(response);
  }

  async unpublishItem(userId: string, sourceId: string): Promise<EventParticipationActionResultDTO | null> {
    const response = await this.http
      .post<EventParticipationActionResultDTO | null>(
        `${this.apiBaseUrl}/activities/events/unpublish`,
        { userId: userId.trim(), sourceId: sourceId.trim() }
      )
      .toPromise();
    return this.normalizeParticipationActionResult(response);
  }

  async restoreItem(userId: string, sourceId: string): Promise<EventParticipationActionResultDTO | null> {
    const response = await this.http
      .post<EventParticipationActionResultDTO | null>(
        `${this.apiBaseUrl}/activities/events/restore`,
        { userId: userId.trim(), sourceId: sourceId.trim() }
      )
      .toPromise();
    return this.normalizeParticipationActionResult(response);
  }

  async watchEvent(userId: string, sourceId: string): Promise<EventWatchActionResultDTO | null> {
    return this.setEventWatchState(userId, sourceId, true);
  }

  async unwatchEvent(userId: string, sourceId: string): Promise<EventWatchActionResultDTO | null> {
    return this.setEventWatchState(userId, sourceId, false);
  }

  private async setEventWatchState(
    userId: string,
    sourceId: string,
    watched: boolean
  ): Promise<EventWatchActionResultDTO | null> {
    const normalizedUserId = userId.trim();
    const normalizedSourceId = sourceId.trim();
    if (!normalizedUserId || !normalizedSourceId) {
      return null;
    }
    const response = await this.http
      .post<EventWatchActionResultDTO | null>(
        `${this.apiBaseUrl}/activities/events/${watched ? 'watch' : 'unwatch'}`,
        { userId: normalizedUserId, sourceId: normalizedSourceId }
      )
      .toPromise();
    if (!response) {
      return null;
    }
    return {
      sourceId: `${response.sourceId ?? normalizedSourceId}`.trim() || normalizedSourceId,
      watched: response.watched === true,
      changed: response.changed === true,
      eventCounters: this.normalizeEventCounterSnapshot(response.eventCounters)
    };
  }

  async takeOverItem(userId: string, sourceId: string): Promise<void> {
    await this.postVoid('/activities/events/take-over', { userId: userId.trim(), sourceId: sourceId.trim() });
  }

  waitForEventMutationDelay(): Promise<void> {
    return Promise.resolve();
  }

  async applyStageAction(request: ActivityEventStageActionRequestDTO): Promise<ActivityEventStageActionResultDTO | null> {
    const rawSubEventIndex = Number(request.subEventIndex);
    const response = await this.http
      .post<ActivityEventStageActionResultDTO | null>(`${this.apiBaseUrl}/activities/events/stage-action`, {
        userId: request.userId.trim(),
        sourceId: request.sourceId.trim(),
        slotSourceId: request.slotSourceId?.trim() || null,
        subEventId: request.subEventId?.trim() || null,
        subEventIndex: Number.isFinite(rawSubEventIndex)
          ? Math.max(0, Math.trunc(rawSubEventIndex))
          : null,
        action: request.action.trim(),
        reason: request.reason?.trim() || null
      })
      .toPromise();
    return response ?? null;
  }

  async querySubEventLeaderboard(eventId: string, subEventId: string): Promise<SubEventLeaderboardState | null> {
    const normalizedEventId = eventId.trim();
    const normalizedSubEventId = subEventId.trim();
    if (!normalizedEventId || !normalizedSubEventId) {
      return null;
    }
    const response = await this.http
      .get<SubEventLeaderboardState | null>(`${this.apiBaseUrl}/activities/events/leaderboard`, {
        params: new HttpParams()
          .set('eventId', normalizedEventId)
          .set('subEventId', normalizedSubEventId)
      })
      .toPromise();
    return this.normalizeLeaderboardState(response, normalizedEventId, normalizedSubEventId);
  }

  async queryTournamentGroups(query: EventTournamentGroupsQueryDTO): Promise<EventTournamentGroupsStateDTO | null> {
    const normalizedUserId = query.userId.trim();
    const normalizedEventId = query.eventId.trim();
    if (!normalizedUserId || !normalizedEventId) {
      return null;
    }
    const response = await this.http
      .get<EventTournamentGroupsStateDTO | null>(`${this.apiBaseUrl}/activities/events/tournament-groups`, {
        params: new HttpParams()
          .set('userId', normalizedUserId)
          .set('eventId', normalizedEventId)
      })
      .toPromise();
    return this.normalizeTournamentGroupsState(response, normalizedEventId);
  }

  async queryTournamentStageGroups(query: EventTournamentStageGroupsQueryDTO): Promise<EventTournamentGroupDTO[]> {
    const normalizedEventId = query.eventId.trim();
    const normalizedSlotId = `${query.slotId ?? ''}`.trim();
    const normalizedStageId = query.stageId.trim();
    if (!normalizedEventId || !normalizedStageId) {
      return [];
    }
    let params = new HttpParams()
      .set('eventId', normalizedEventId)
      .set('stageId', normalizedStageId);
    const normalizedUserId = `${query.userId ?? ''}`.trim();
    if (normalizedSlotId) {
      params = params.set('slotId', normalizedSlotId);
    }
    if (normalizedUserId) {
      params = params.set('userId', normalizedUserId);
    }
    const response = await this.http
      .get<EventTournamentGroupDTO[] | null>(`${this.apiBaseUrl}/activities/events/tournament-groups/stage-groups`, {
        params
      })
      .toPromise();
    return this.normalizeTournamentGroupList(response, normalizedStageId);
  }

  async queryTournamentStageSnapshot(
    query: EventTournamentStageGroupsQueryDTO
  ): Promise<EventTournamentStageSnapshotDTO> {
    const normalizedEventId = query.eventId.trim();
    const normalizedSlotId = `${query.slotId ?? ''}`.trim();
    const normalizedStageId = query.stageId.trim();
    if (!normalizedEventId || !normalizedStageId) {
      return { groups: [], leaderboard: null };
    }
    const leaderboardOwnerId = normalizedSlotId || normalizedEventId;
    const [groups, leaderboard] = await Promise.all([
      this.queryTournamentStageGroups(query),
      this.querySubEventLeaderboard(leaderboardOwnerId, normalizedStageId).catch(() => null)
    ]);
    return { groups, leaderboard };
  }

  async queryMingleState(
    userId: string,
    eventId?: string | null,
    roundNumber?: number | null
  ): Promise<MingleStateDTO | null> {
    const normalizedUserId = `${userId ?? ''}`.trim();
    if (!normalizedUserId) {
      return null;
    }
    let params = new HttpParams().set('userId', normalizedUserId);
    const normalizedEventId = `${eventId ?? ''}`.trim();
    if (normalizedEventId) {
      params = params.set('eventId', normalizedEventId);
    }
    const normalizedRoundNumber = Math.max(0, Math.trunc(Number(roundNumber) || 0));
    if (normalizedRoundNumber > 0) {
      params = params.set('roundNumber', normalizedRoundNumber);
    }
    const response = await this.http
      .get<MingleStateDTO | null>(`${this.apiBaseUrl}/activities/events/mingle/state`, { params })
      .toPromise();
    if (!response?.eventId) {
      return null;
    }
    return {
      ...response,
      roundNumber: Math.max(0, Math.trunc(Number(response.roundNumber) || 0)),
      plannedRounds: Math.max(0, Math.trunc(Number(response.plannedRounds) || 0)),
      remainingSeconds: Math.max(0, Math.trunc(Number(response.remainingSeconds) || 0)),
      tableNumber: response.tableNumber == null
        ? null
        : Math.max(1, Math.trunc(Number(response.tableNumber) || 1)),
      tables: (response.tables ?? []).map(table => ({
        tableNumber: Math.max(1, Math.trunc(Number(table.tableNumber) || 1)),
        subEventId: `${table.subEventId ?? ''}`.trim(),
        memberOwnerId: `${table.memberOwnerId ?? ''}`.trim(),
        participants: (table.participants ?? []).map(participant => ({
          userId: `${participant.userId ?? ''}`.trim(),
          name: `${participant.name ?? ''}`.trim(),
          initials: `${participant.initials ?? ''}`.trim(),
          avatarUrl: `${participant.avatarUrl ?? ''}`.trim() || null
        })).filter(participant => Boolean(participant.userId))
      })),
      canManage: response.canManage === true,
      waitingForTable: response.waitingForTable === true,
      revision: Math.max(0, Math.trunc(Number(response.revision) || 0))
    };
  }

  async applyMingleAction(
    eventId: string,
    actorUserId: string,
    action: string,
    expectedRevision?: number
  ): Promise<MingleStateDTO | null> {
    const normalizedEventId = `${eventId ?? ''}`.trim();
    const normalizedActorUserId = `${actorUserId ?? ''}`.trim();
    const normalizedAction = `${action ?? ''}`.trim().toLowerCase();
    if (!normalizedEventId || !normalizedActorUserId || !normalizedAction) {
      return null;
    }
    return await this.http.post<MingleStateDTO | null>(
      `${this.apiBaseUrl}/activities/events/mingle/action`,
      {
        eventId: normalizedEventId,
        actorUserId: normalizedActorUserId,
        action: normalizedAction,
        expectedRevision
      }
    ).toPromise() ?? null;
  }

  async saveTournamentGroup(request: EventTournamentGroupUpsertRequestDTO): Promise<EventTournamentGroupsStateDTO | null> {
    const response = await this.http
      .post<EventTournamentGroupsStateDTO | null>(`${this.apiBaseUrl}/activities/events/tournament-groups/group`, {
        actorUserId: request.actorUserId.trim(),
        eventId: request.eventId.trim(),
        slotId: request.slotId?.trim() || null,
        subEventId: request.subEventId.trim(),
        groupId: request.groupId?.trim() || null,
        name: request.name.trim(),
        capacityMin: Math.max(0, Math.trunc(Number(request.capacityMin) || 0)),
        capacityMax: Math.max(0, Math.trunc(Number(request.capacityMax) || 0))
      })
      .toPromise();
    return this.normalizeTournamentGroupsState(response, request.slotId?.trim() || request.eventId);
  }

  async deleteTournamentGroup(request: EventTournamentGroupDeleteRequestDTO): Promise<EventTournamentGroupsStateDTO | null> {
    const response = await this.http
      .post<EventTournamentGroupsStateDTO | null>(`${this.apiBaseUrl}/activities/events/tournament-groups/group/delete`, {
        actorUserId: request.actorUserId.trim(),
        eventId: request.eventId.trim(),
        slotId: request.slotId?.trim() || null,
        subEventId: request.subEventId.trim(),
        groupId: request.groupId.trim()
      })
      .toPromise();
    return this.normalizeTournamentGroupsState(response, request.slotId?.trim() || request.eventId);
  }

  async upsertSubEventLeaderboardEntry(request: SubEventLeaderboardEntryUpsertRequestDTO): Promise<SubEventLeaderboardState | null> {
    const normalizedEventId = request.eventId.trim();
    const normalizedSubEventId = request.subEventId.trim();
    if (!normalizedEventId || !normalizedSubEventId || !request.groupId.trim()) {
      return null;
    }
    const response = await this.http
      .post<SubEventLeaderboardState | null>(`${this.apiBaseUrl}/activities/events/leaderboard/entry`, {
        actorUserId: request.actorUserId.trim(),
        eventId: normalizedEventId,
        subEventId: normalizedSubEventId,
        groupId: request.groupId.trim(),
        mode: request.mode === 'Fifa' ? 'Fifa' : 'Score',
        memberId: request.memberId?.trim() || null,
        scoreValue: request.scoreValue === null || request.scoreValue === undefined
          ? null
          : Math.trunc(Number(request.scoreValue) || 0),
        note: request.note?.trim() || '',
        homeMemberId: request.homeMemberId?.trim() || null,
        awayMemberId: request.awayMemberId?.trim() || null,
        homeScore: request.homeScore === null || request.homeScore === undefined
          ? null
          : Math.max(0, Math.trunc(Number(request.homeScore) || 0)),
        awayScore: request.awayScore === null || request.awayScore === undefined
          ? null
          : Math.max(0, Math.trunc(Number(request.awayScore) || 0))
      })
      .toPromise();
    return this.normalizeLeaderboardState(response, normalizedEventId, normalizedSubEventId);
  }

  async requestJoin(
    userId: string,
    sourceId: string,
    options: EventJoinOptions = {}
  ): Promise<EventParticipationActionResultDTO | null> {
    const normalizedUserId = userId.trim();
    const normalizedSourceId = sourceId.trim();
    if (!normalizedUserId || !normalizedSourceId) {
      return null;
    }
    const response = await this.http
      .post<EventParticipationActionResultDTO | null>(`${this.apiBaseUrl}/activities/events/join`, {
        userId: normalizedUserId,
        type: 'events',
        sourceId: normalizedSourceId,
        slotSourceId: options.slotSourceId?.trim() || null,
        optionalSubEventIds: [...(options.optionalSubEventIds ?? [])],
        assetSelections: [...(options.assetSelections ?? [])],
        acceptedPolicyIds: [...(options.acceptedPolicyIds ?? [])],
        appliedPromoCodes: [...(options.appliedPromoCodes ?? [])],
        paymentSessionId: options.paymentSessionId?.trim() || null,
        bookingConfirmed: options.bookingConfirmed === true,
        pendingReason: options.pendingReason === 'waitlist'
          ? 'waitlist'
          : (options.pendingReason === 'approval' ? 'approval' : null),
        checkoutState: options.checkoutState ?? null,
        basketItems: options.basketItems?.length ? [...options.basketItems] : undefined,
        pricingSummaryRows: options.basketItems?.length ? [...(options.pricingSummaryRows ?? [])] : undefined,
        lineItems: options.basketItems?.length ? [...(options.lineItems ?? [])] : undefined,
        totalAmount: options.basketItems?.length ? (Number(options.totalAmount) || 0) : undefined,
        currency: options.basketItems?.length ? (options.currency?.trim() || 'USD') : undefined
      })
      .toPromise();
    return this.normalizeParticipationActionResult(response);
  }

  async leaveEvent(
    userId: string,
    sourceId: string,
    options: EventMembershipRemovalOptions = {}
  ): Promise<EventParticipationActionResultDTO | null> {
    const normalizedUserId = userId.trim();
    const normalizedSourceId = sourceId.trim();
    if (!normalizedUserId || !normalizedSourceId) {
      return null;
    }
    const response = await this.http
      .post<EventParticipationActionResultDTO | null>(
        `${this.apiBaseUrl}/activities/events/trash`,
        {
          userId: normalizedUserId,
          type: 'events',
          sourceId: normalizedSourceId,
          slotSourceId: options.slotSourceId?.trim() || null,
          removeMembershipOnly: options.removeMembershipOnly === true,
          checkoutState: options.checkoutState ?? null,
          checkoutResultState: options.checkoutResultState ?? null,
          checkoutSessionId: options.checkoutSessionId?.trim() || null
        }
      )
      .toPromise();
    return this.normalizeParticipationActionResult(response);
  }

  async createCheckoutSession(request: EventCheckoutRequest): Promise<EventCheckoutSession | null> {
    return await this.http
      .post<EventCheckoutSession | null>(
        `${this.apiBaseUrl}/activities/events/checkout`,
        request
      )
      .toPromise() ?? null;
  }

  async authorizeCheckout(request: EventCheckoutRequest): Promise<EventCheckoutSession | null> {
    return await this.routeDelay.withRequestTimeout(
      HttpEventsService.PAYMENT_AUTHORIZATION_ROUTE,
      this.http.post<EventCheckoutSession | null>(
        `${this.apiBaseUrl}${HttpEventsService.PAYMENT_AUTHORIZATION_ROUTE}`,
        request
      ).toPromise(),
      'Payment provider request timed out.',
      120000
    ) ?? null;
  }

  async payCheckoutSession(
    request: EventCheckoutRequest,
    paymentSessionId: string
  ): Promise<EventCheckoutSession | null> {
    const normalizedPaymentSessionId = paymentSessionId.trim();
    if (!normalizedPaymentSessionId) {
      return this.createCheckoutSession(request);
    }
    return await this.http
      .post<EventCheckoutSession | null>(
        `${this.apiBaseUrl}/activities/events/pay`,
        request,
        {
          params: {
            paymentSessionId: normalizedPaymentSessionId
          }
        }
      )
      .toPromise() ?? null;
  }

  async syncEventSnapshot(payload: ActivityEventDetailDTO): Promise<ActivityEventRecord | null> {
    try {
      const persistencePayload = payload.toPersistencePayload();
      const response = await this.http
        .post<ActivityEventRecord | null>(`${this.apiBaseUrl}/activities/events/sync`, persistencePayload)
        .toPromise();
      const detail = await this.loadSavedEventDetail(payload, response);
      return detail
        ? this.cloneRecords([detail as ActivityEventRecord])[0] ?? null
        : this.cloneRecords(response ? [response] : [])[0] ?? null;
    } catch {
      return null;
    }
  }

  async saveActivityEvent(payload: ActivityEventDetailDTO): Promise<ActivityEventDTO | null> {
    try {
      const persistencePayload = payload.toPersistencePayload();
      const response = await this.http
        .post<ActivityEventDTO | null>(`${this.apiBaseUrl}/activities/events/sync`, persistencePayload)
        .toPromise();
      return response
        ? persistencePayload.clone().apply(response as Partial<ActivityEventDetailDTO>)
        : null;
    } catch {
      return null;
    }
  }

  /**
   * Snapshot callers require a canonical stored detail record. Interactive
   * editor saves merge the compact response into their complete submitted DTO
   * instead, avoiding a redundant read on the save-critical path.
   */
  private async loadSavedEventDetail(
    payload: ActivityEventDetailDTO,
    response: Pick<ActivityEventDTO, 'id'> | null | undefined
  ): Promise<ActivityEventDetailDTO | null> {
    const userId = payload.userId?.trim() || payload.creatorUserId?.trim();
    const eventId = response?.id?.trim() || payload.id?.trim();
    return userId && eventId ? this.loadEventDetailById(userId, eventId) : null;
  }

  private async getRecords(route: string, userId: string): Promise<ActivityEventRecord[]> {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return [];
    }
    const response = await this.http
      .get<ActivityEventRecord[] | null>(`${this.apiBaseUrl}${route}`, {
        params: new HttpParams().set('userId', normalizedUserId)
      })
      .toPromise();
    return this.cloneRecords(response);
  }

  private async postVoid(route: string, payload: unknown): Promise<void> {
    try {
      await this.http.post<void>(`${this.apiBaseUrl}${route}`, payload).toPromise();
    } catch {
      // Keep UI optimistic until concrete backend endpoints land.
    }
  }

  private normalizeLeaderboardState(
    state: SubEventLeaderboardState | null | undefined,
    fallbackEventId: string,
    fallbackSubEventId: string
  ): SubEventLeaderboardState | null {
    if (!state) {
      return null;
    }
    const eventId = `${state.eventId ?? fallbackEventId}`.trim() || fallbackEventId;
    const subEventId = `${state.subEventId ?? fallbackSubEventId}`.trim() || fallbackSubEventId;
    return {
      eventId,
      subEventId,
      title: `${state.title ?? ''}`.trim(),
      leaderboardType: state.leaderboardType === 'Fifa' ? 'Fifa' : 'Score',
      groups: (state.groups ?? []).map((group, index) => {
        const groupId = `${group.groupId ?? `group-${index + 1}`}`.trim() || `group-${index + 1}`;
        return {
          groupId,
          title: `${group.title ?? `Group ${index + 1}`}`.trim() || `Group ${index + 1}`,
          memberCount: Math.max(0, Math.trunc(Number(group.memberCount) || 0)),
          advancePerGroup: Math.max(0, Math.trunc(Number(group.advancePerGroup) || 0)),
          advancingMemberIds: (group.advancingMemberIds ?? []).map(value => `${value ?? ''}`.trim()).filter(Boolean),
          members: (group.members ?? []).map(member => {
            const rawMember = member as {
              id?: string;
              name?: string;
              memberId?: string;
              memberName?: string;
              initials?: string | null;
              avatarUrl?: string | null;
            };
            return {
              id: `${rawMember.id ?? rawMember.memberId ?? ''}`.trim(),
              name: `${rawMember.name ?? rawMember.memberName ?? 'Member'}`.trim() || 'Member',
              initials: `${rawMember.initials ?? ''}`.trim() || null,
              avatarUrl: `${rawMember.avatarUrl ?? ''}`.trim() || null
            };
          }).filter(member => member.id),
          scoreEntries: (group.scoreEntries ?? []).map(entry => ({
            id: `${entry.id ?? ''}`.trim(),
            stageId: subEventId,
            groupId,
            memberId: `${entry.memberId ?? ''}`.trim(),
            value: Math.trunc(Number(entry.value) || 0),
            note: `${entry.note ?? ''}`.trim(),
            createdAtMs: Math.max(0, Math.trunc(Number(entry.createdAtMs) || 0))
          })).filter(entry => entry.id && entry.memberId),
          fifaMatches: (group.fifaMatches ?? []).map(match => ({
            id: `${match.id ?? ''}`.trim(),
            stageId: subEventId,
            groupId,
            homeMemberId: `${match.homeMemberId ?? ''}`.trim(),
            awayMemberId: `${match.awayMemberId ?? ''}`.trim(),
            homeScore: Math.max(0, Math.trunc(Number(match.homeScore) || 0)),
            awayScore: Math.max(0, Math.trunc(Number(match.awayScore) || 0)),
            note: `${match.note ?? ''}`.trim(),
            createdAtMs: Math.max(0, Math.trunc(Number(match.createdAtMs) || 0))
          })).filter(match => match.id && match.homeMemberId && match.awayMemberId),
          scoreRows: (group.scoreRows ?? []).map(row => ({
            memberId: `${row.memberId ?? ''}`.trim(),
            memberName: `${row.memberName ?? 'Member'}`.trim() || 'Member',
            total: Math.trunc(Number(row.total) || 0),
            updates: Math.max(0, Math.trunc(Number(row.updates) || 0)),
            positionLabel: `${row.positionLabel ?? ''}`.trim(),
            participantState: (row.participantState === 'DQ' || row.participantState === 'R' || row.participantState === 'V'
              ? row.participantState
              : 'A') as 'A' | 'DQ' | 'R' | 'V'
          })).filter(row => row.memberId),
          fifaRows: (group.fifaRows ?? []).map(row => ({
            memberId: `${row.memberId ?? ''}`.trim(),
            memberName: `${row.memberName ?? 'Member'}`.trim() || 'Member',
            points: Math.trunc(Number(row.points) || 0),
            played: Math.max(0, Math.trunc(Number(row.played) || 0)),
            wins: Math.max(0, Math.trunc(Number(row.wins) || 0)),
            draws: Math.max(0, Math.trunc(Number(row.draws) || 0)),
            losses: Math.max(0, Math.trunc(Number(row.losses) || 0)),
            goalsFor: Math.trunc(Number(row.goalsFor) || 0),
            goalsAgainst: Math.trunc(Number(row.goalsAgainst) || 0),
            goalDiff: Math.trunc(Number(row.goalDiff) || 0),
            positionLabel: `${row.positionLabel ?? ''}`.trim(),
            participantState: (row.participantState === 'DQ' || row.participantState === 'R' || row.participantState === 'V'
              ? row.participantState
              : 'A') as 'A' | 'DQ' | 'R' | 'V'
          })).filter(row => row.memberId)
        };
      })
    };
  }

  private normalizeTournamentGroupsState(
    state: EventTournamentGroupsStateDTO | null | undefined,
    fallbackEventId: string
  ): EventTournamentGroupsStateDTO | null {
    if (!state) {
      return null;
    }
    const eventId = `${state.eventId ?? fallbackEventId}`.trim() || fallbackEventId.trim();
    return {
      eventId,
      title: `${state.title ?? ''}`.trim(),
      subtitle: `${state.subtitle ?? ''}`.trim(),
      canManage: state.canManage === true,
      stages: (state.stages ?? []).map((stage, index) => this.normalizeTournamentStage(stage, index))
        .filter(stage => stage.subEventId)
    };
  }

  private normalizeTournamentStage(
    stage: Partial<EventTournamentStageDTO> | null | undefined,
    index: number
  ): EventTournamentStageDTO {
    const subEventId = `${stage?.subEventId ?? ''}`.trim();
    const stageNumber = Math.max(1, Math.trunc(Number(stage?.stageNumber) || index + 1));
    return {
      subEventId,
      title: `${stage?.title ?? `Stage ${stageNumber}`}`.trim() || `Stage ${stageNumber}`,
      description: `${stage?.description ?? ''}`.trim(),
      location: `${stage?.location ?? ''}`.trim(),
      startAt: `${stage?.startAt ?? ''}`.trim(),
      endAt: `${stage?.endAt ?? ''}`.trim(),
      stageNumber,
      stageStatus: `${stage?.stageStatus ?? ''}`.trim(),
      leaderboardType: stage?.leaderboardType === 'Fifa' ? 'Fifa' : 'Score',
      advancePerGroup: Math.max(0, Math.trunc(Number(stage?.advancePerGroup) || 0)),
      groups: this.normalizeTournamentGroupList(stage?.groups, subEventId || 'stage')
    };
  }

  private normalizeTournamentGroupList(
    groups: readonly Partial<EventTournamentGroupDTO>[] | null | undefined,
    fallbackStageId: string
  ): EventTournamentGroupDTO[] {
    return (groups ?? [])
      .map((group, groupIndex) => this.normalizeTournamentGroup(group, groupIndex, fallbackStageId))
      .filter(group => group.id);
  }

  private normalizeTournamentGroup(
    group: Partial<EventTournamentGroupDTO> | null | undefined,
    groupIndex: number,
    fallbackStageId: string
  ): EventTournamentGroupDTO {
    const capacityMin = Math.max(0, Math.trunc(Number(group?.capacityMin) || 0));
    const capacityMax = Math.max(capacityMin, Math.trunc(Number(group?.capacityMax) || capacityMin));
    return {
      id: `${group?.id ?? `${fallbackStageId || 'stage'}-group-${groupIndex + 1}`}`.trim(),
      name: `${group?.name ?? `Group ${groupIndex + 1}`}`.trim() || `Group ${groupIndex + 1}`,
      source: `${group?.source ?? 'generated'}`.trim() || 'generated',
      capacityMin,
      capacityMax,
      membersAccepted: Math.max(0, Math.trunc(Number(group?.membersAccepted) || 0)),
      membersPending: Math.max(0, Math.trunc(Number(group?.membersPending) || 0)),
      memberOwnerType: group?.memberOwnerType === 'event' ? 'event' : 'group',
      memberOwnerId: `${group?.memberOwnerId ?? ''}`.trim(),
      viewerAccepted: group?.viewerAccepted === true,
      resourceMetricsByType: Object.fromEntries(Object.entries(group?.resourceMetricsByType ?? {}).map(
        ([type, metric]) => [type, {
          accepted: Math.max(0, Math.trunc(Number(metric?.accepted) || 0)),
          pending: Math.max(0, Math.trunc(Number(metric?.pending) || 0)),
          capacityMin: Math.max(0, Math.trunc(Number(metric?.capacityMin) || 0)),
          capacityMax: Math.max(0, Math.trunc(Number(metric?.capacityMax) || 0))
        }]
      ))
    };
  }

  private normalizeParticipationActionResult(
    result: EventParticipationActionResultDTO | null | undefined
  ): EventParticipationActionResultDTO | null {
    if (!result) {
      return null;
    }
    const sourceId = `${result.sourceId ?? ''}`.trim();
    if (!sourceId) {
      return null;
    }
    const acceptedMembers = Math.max(0, Math.trunc(Number(result.acceptedMembers) || 0));
    const pendingMembers = Math.max(0, Math.trunc(Number(result.pendingMembers) || 0));
    const capacityTotal = Math.max(acceptedMembers, Math.trunc(Number(result.capacityTotal) || 0));
    const pendingReason: ActivityPendingReason = result.pendingReason === 'waitlist'
      ? 'waitlist'
      : result.pendingReason === 'approval'
        ? 'approval'
        : null;
    const membershipStatus = `${result.membershipStatus ?? ''}`.trim() || (pendingReason ? 'pending' : 'accepted');
    return {
      sourceId,
      slotSourceId: `${result.slotSourceId ?? ''}`.trim() || null,
      action: `${result.action ?? ''}`.trim() || 'join',
      membershipStatus,
      pendingReason,
      acceptedMembers,
      pendingMembers,
      capacityTotal,
      full: result.full === true || (capacityTotal > 0 && acceptedMembers >= capacityTotal),
      paymentSessionId: `${result.paymentSessionId ?? ''}`.trim() || null,
      changed: result.changed !== false && membershipStatus !== 'unchanged',
      reason: `${result.reason ?? ''}`.trim() || null,
      counterDelta: result.counterDelta ?? null,
      chats: result.chats,
      chatCounters: result.chatCounters,
      paymentStatus: `${result.paymentStatus ?? ''}`.trim() || null,
      paymentUrl: `${result.paymentUrl ?? ''}`.trim() || null
    };
  }

  private cloneCheckoutSlotsResult(value: EventCheckoutSlotsResult | null | undefined): EventCheckoutSlotsResult | null {
    if (!value) {
      return null;
    }
    return {
      eventId: `${value.eventId ?? ''}`.trim(),
      mode: value.mode ?? null,
      days: (value.days ?? []).map(day => this.cloneCheckoutSlotDay(day)),
      slots: (value.slots ?? []).map(slot => this.cloneCheckoutSlot(slot)),
      total: Math.max(0, Math.trunc(Number(value.total) || 0)),
      nextCursor: `${value.nextCursor ?? ''}`.trim() || null,
      currency: `${value.currency ?? 'USD'}`.trim() || 'USD',
      optionalSubEvents: (value.optionalSubEvents ?? []).map(item => this.cloneCheckoutOptionalSubEvent(item)),
      checkoutBasket: ActivityEventDetailDTO.cloneCheckoutBasket(value.checkoutBasket)
    };
  }

  private normalizePromoCodeValidationResult(
    value: EventCheckoutPromoCodeValidationResult | null | undefined,
    fallbackCode: string
  ): EventCheckoutPromoCodeValidationResult | null {
    if (!value) {
      return null;
    }
    const code = `${value.code ?? fallbackCode}`.trim().toUpperCase();
    const promoCode = value.promoCode
      ? {
          id: `${value.promoCode.id ?? ''}`.trim(),
          code: `${value.promoCode.code ?? code}`.trim().toUpperCase(),
          action: {
            kind: value.promoCode.action.kind,
            value: Number(value.promoCode.action.value) || 0
          }
        }
      : null;
    const valid = value.valid === true && promoCode !== null;
    const message = `${value.message ?? ''}`.trim() || null;
    return {
      valid,
      code,
      promoCode,
      effect: `${value.effect ?? ''}`.trim() || null,
      messageKey: this.normalizePromoCodeValidationMessageKey(value.messageKey, message, valid),
      message
    };
  }

  private normalizePromoCodeValidationMessageKey(
    value: string | null | undefined,
    message: string | null,
    valid: boolean
  ): string | null {
    const messageKey = `${value ?? ''}`.trim();
    if (messageKey) {
      return messageKey;
    }
    if (!valid && (!message || message === 'A promo code is invalid or no longer active.')) {
      return EVENT_CHECKOUT_PROMO_CODE_INVALID_MESSAGE_KEY;
    }
    return null;
  }

  private cloneCheckoutOptionalSubEvent(value: EventCheckoutOptionalSubEvent): EventCheckoutOptionalSubEvent {
    return {
      id: `${value.id ?? ''}`.trim(),
      name: `${value.name ?? ''}`.trim(),
      description: `${value.description ?? ''}`.trim() || null,
      startAt: `${value.startAt ?? ''}`.trim() || null,
      endAt: `${value.endAt ?? ''}`.trim() || null,
      capacityTotal: Math.max(0, Math.trunc(Number(value.capacityTotal) || 0)),
      reservedCount: Math.max(0, Math.trunc(Number(value.reservedCount) || 0)),
      availableCount: Math.max(0, Math.trunc(Number(value.availableCount) || 0)),
      amount: Math.max(0, Number(value.amount) || 0),
      currency: `${value.currency ?? 'USD'}`.trim() || 'USD',
      pricingSummaryRows: (value.pricingSummaryRows ?? []).map(row => ({ ...row }))
    };
  }

  private cloneCheckoutSlotDay(value: EventCheckoutSlotDay): EventCheckoutSlotDay {
    return {
      dateKey: `${value.dateKey ?? ''}`.trim(),
      slotCount: Math.max(0, Math.trunc(Number(value.slotCount) || 0)),
      availableSlots: Math.max(0, Math.trunc(Number(value.availableSlots) || 0)),
      bookedByViewer: value.bookedByViewer === true,
      lowestAmount: Math.max(0, Number(value.lowestAmount) || 0),
      currency: `${value.currency ?? 'USD'}`.trim() || 'USD'
    };
  }

  private cloneCheckoutSlot(value: EventCheckoutSlot): EventCheckoutSlot {
    return {
      id: `${value.id ?? ''}`.trim(),
      parentEventId: `${value.parentEventId ?? ''}`.trim(),
      slotSourceId: `${value.slotSourceId ?? value.id ?? ''}`.trim() || null,
      slotTemplateId: `${value.slotTemplateId ?? ''}`.trim() || null,
      title: `${value.title ?? ''}`.trim() || null,
      timeframe: `${value.timeframe ?? ''}`.trim() || null,
      startAtIso: `${value.startAtIso ?? ''}`.trim(),
      endAtIso: `${value.endAtIso ?? ''}`.trim(),
      capacityTotal: Math.max(0, Math.trunc(Number(value.capacityTotal) || 0)),
      acceptedMembers: Math.max(0, Math.trunc(Number(value.acceptedMembers) || 0)),
      pendingMembers: Math.max(0, Math.trunc(Number(value.pendingMembers) || 0)),
      availableSlots: Math.max(0, Math.trunc(Number(value.availableSlots) || 0)),
      bookedByViewer: value.bookedByViewer === true,
      amount: Math.max(0, Number(value.amount) || 0),
      currency: `${value.currency ?? 'USD'}`.trim() || 'USD',
      pricingSummaryRows: (value.pricingSummaryRows ?? []).map(row => ({ ...row }))
    };
  }

  private normalizeCheckoutPaymentAudit(
    value: EventCheckoutPaymentAudit | null | undefined
  ): EventCheckoutPaymentAudit | null {
    if (!value) {
      return null;
    }
    const currency = `${value.currency ?? 'USD'}`.trim() || 'USD';
    return {
      bookingStartAtIso: value.bookingStartAtIso ?? null,
      bookingEndAtIso: value.bookingEndAtIso ?? null,
      cancellationPolicy: value.cancellationPolicy ? structuredClone(value.cancellationPolicy) : null,
      refundPreview: value.refundPreview ? { ...value.refundPreview } : null,
      id: `${value.id ?? ''}`.trim(),
      userId: `${value.userId ?? ''}`.trim(),
      sourceId: `${value.sourceId ?? ''}`.trim(),
      checkoutSessionId: `${value.checkoutSessionId ?? ''}`.trim(),
      provider: `${value.provider ?? ''}`.trim(),
      status: `${value.status ?? ''}`.trim(),
      bookingStatus: `${value.bookingStatus ?? ''}`.trim(),
      auditKind: `${value.auditKind ?? 'payment'}`.trim() || 'payment',
      revisionNumber: Math.max(0, Math.trunc(Number(value.revisionNumber) || 0)),
      adjustmentAmount: Number.isFinite(value.adjustmentAmount)
        ? Number(value.adjustmentAmount)
        : null,
      bookingQuantity: Number.isFinite(value.bookingQuantity)
        ? Math.max(1, Math.trunc(Number(value.bookingQuantity)))
        : null,
      supersedesPaymentId: `${value.supersedesPaymentId ?? ''}`.trim() || null,
      amount: Math.max(0, Number(value.amount) || 0),
      currency,
      basketItems: (value.basketItems ?? [])
        .map(item => ActivityEventDetailDTO.cloneCheckoutBasketItem(item))
        .filter((item): item is EventCheckoutBasketItem => Boolean(item)),
      pricingSummaryRows: (value.pricingSummaryRows ?? []).map(row => ({
        key: `${row.key ?? row.label ?? ''}`.trim() || 'pricing',
        label: `${row.label ?? ''}`.trim() || 'Pricing',
        detail: `${row.detail ?? ''}`.trim() || null,
        amount: Number.isFinite(row.amount) ? Number(row.amount) : null,
        currency: `${row.currency ?? currency}`.trim() || currency,
        multiplier: Number.isFinite(row.multiplier)
          ? Math.max(1, Math.trunc(Number(row.multiplier)))
          : null
      })),
      lineItems: (value.lineItems ?? []).map(item => ({
        id: `${item.id ?? ''}`.trim(),
        kind: item.kind,
        label: `${item.label ?? ''}`.trim(),
        detail: `${item.detail ?? ''}`.trim(),
        amount: Math.max(0, Number(item.amount) || 0),
        currency: `${item.currency ?? currency}`.trim() || currency
      })).filter(item => item.id && item.label),
      joinedAtIso: `${value.joinedAtIso ?? ''}`.trim() || null,
      createdAtIso: `${value.createdAtIso ?? ''}`.trim() || null
    };
  }

  private cloneRecords(records: ActivityEventRecord[] | null | undefined): ActivityEventRecord[] {
    if (!Array.isArray(records)) {
      return [];
    }
    return records.map(record => {
      const normalizedRecord = {
        id: `${record.id ?? ''}`.trim(),
        userId: `${record.userId ?? ''}`.trim(),
        type: record.type ?? 'events',
        status: record.status,
        moderationStatus: record.moderationStatus,
        cancelled: record.cancelled,
        cancellationRefundsPending: record.cancellationRefundsPending,
        canCancelForFullRefund: record.canCancelForFullRefund,
        adminIds: [...(record.adminIds ?? [])],
        avatar: `${record.avatar ?? ''}`.trim(),
        title: `${record.title ?? ''}`.trim(),
        subtitle: `${record.subtitle ?? ''}`.trim(),
        timeframe: `${record.timeframe ?? ''}`.trim(),
        inviter: record.inviter ?? null,
        unread: Math.max(0, Math.trunc(Number(record.unread) || 0)),
        activity: Math.max(0, Math.trunc(Number(record.activity) || 0)),
        trashedAtIso: record.trashedAtIso ?? null,
        creatorUserId: `${record.creatorUserId ?? ''}`.trim(),
        creatorName: `${record.creatorName ?? ''}`.trim(),
        creatorInitials: `${record.creatorInitials ?? ''}`.trim(),
        creatorAvatarUrl: `${record.creatorAvatarUrl ?? ''}`.trim() || null,
        creatorGender: record.creatorGender === 'woman' ? 'woman' : 'man',
        creatorCity: `${record.creatorCity ?? ''}`.trim(),
        organizerUserId: `${record.organizerUserId ?? ''}`.trim() || null,
        visibility: record.visibility ?? 'Public',
        blindMode: record.blindMode ?? 'Open Event',
        startAtIso: `${record.startAtIso ?? ''}`.trim(),
        endAtIso: `${record.endAtIso ?? ''}`.trim(),
        distanceKm: Math.max(0, Number(record.distanceKm) || 0),
        imageUrl: `${record.imageUrl ?? ''}`.trim(),
        imageUrls: record.imageUrls ? [...record.imageUrls] : undefined,
        imageDetails: record.imageDetails,
        campaignId: record.campaignId ?? null,
        sourceLink: `${record.sourceLink ?? ''}`.trim(),
        location: `${record.location ?? ''}`.trim(),
        locationCoordinates: record.locationCoordinates ?? null,
        capacityMin: record.capacityMin ?? null,
        capacityMax: record.capacityMax ?? null,
        capacityTotal: Math.max(0, Math.trunc(Number(record.capacityTotal) || 0)),
        full: record.full === true || (
          Math.max(0, Math.trunc(Number(record.capacityTotal) || 0)) > 0
          && Math.max(0, Math.trunc(Number(record.acceptedMembers) || 0)) >= Math.max(0, Math.trunc(Number(record.capacityTotal) || 0))
        ),
        autoInviter: record.autoInviter === true,
        frequency: record.frequency ?? '',
        ticketing: record.ticketing === true,
        approvalRequired: record.approvalRequired === true,
      paymentDeadlineHours: record.paymentDeadlineHours ?? 4,
      paymentDeadlineEnabled: record.paymentDeadlineEnabled ?? true,
        pricing: record.pricing ? PricingBuilder.clonePricingConfig(record.pricing) : undefined,
        policiesEnabled: record.policiesEnabled === true,
        policies: (record.policies ?? []).map(item => ({ ...item })),
        slotsEnabled: record.slotsEnabled === true,
        slotTemplates: (record.slotTemplates ?? []).map(item => ({ ...item })),
        parentEventId: record.parentEventId ?? null,
        slotTemplateId: record.slotTemplateId ?? null,
        generated: record.generated === true,
        eventType: record.eventType ?? 'main',
        nextSlot: record.nextSlot ? { ...record.nextSlot } : null,
        upcomingSlots: (record.upcomingSlots ?? []).map(item => ({ ...item })),
        checkoutBasket: ActivityEventDetailDTO.cloneCheckoutBasket(record.checkoutBasket),
        acceptedMembers: Math.max(0, Math.trunc(Number(record.acceptedMembers) || 0)),
        pendingMembers: Math.max(0, Math.trunc(Number(record.pendingMembers) || 0)),
        acceptedMemberUserIds: [...(record.acceptedMemberUserIds ?? [])],
        pendingMemberUserIds: [...(record.pendingMemberUserIds ?? [])],
        invitedMemberUserIds: [...(record.invitedMemberUserIds ?? [])],
        pendingRequestMemberUserIds: [...(record.pendingRequestMemberUserIds ?? [])],
        pendingReason: record.pendingReason ?? null,
        currentUserMembershipStatus: this.normalizeCurrentUserMembershipStatus(record.currentUserMembershipStatus),
        checkoutResultState: this.normalizeCheckoutResultState(record.checkoutResultState),
        watched: record.watched === true,
        topics: [...(record.topics ?? [])],
        subEvents: (record.subEvents ?? []).map(item => ({
          ...item,
          pricing: item.pricing ? PricingBuilder.clonePricingConfig(item.pricing) : undefined
        })),
        subEventsEnabled: record.subEventsEnabled !== false,
        subEventDefinitions: (record.subEventDefinitions ?? []).map(item => ({
          ...item,
          pricing: item.pricing ? PricingBuilder.clonePricingConfig(item.pricing) : undefined
        })),
        mode: ActivityEventDetailDTO.normalizeMode(record.mode),
        rating: Math.max(0, Number(record.rating) || 0),
        boost: Math.max(0, Number(record.boost) || 0),
        affinity: Math.max(0, Number(record.affinity) || 0)
      } satisfies ActivityEventRecord;
      return normalizedRecord;
    });
  }

  private cloneDTOs(items: readonly ActivityEventDTO[] | null | undefined): ActivityEventDTO[] {
    if (!Array.isArray(items)) {
      return [];
    }
    return items.map(item => ({
      ...item,
      adminIds: [...(item.adminIds ?? [])],
      full: item.full === true || (
        Math.max(0, Math.trunc(Number(item.capacityTotal) || 0)) > 0
        && Math.max(0, Math.trunc(Number(item.acceptedMembers) || 0)) >= Math.max(0, Math.trunc(Number(item.capacityTotal) || 0))
      ),
      acceptedMemberUserIds: [...(item.acceptedMemberUserIds ?? [])],
      pendingMemberUserIds: [...(item.pendingMemberUserIds ?? [])],
      invitedMemberUserIds: [...(item.invitedMemberUserIds ?? [])],
      pendingRequestMemberUserIds: [...(item.pendingRequestMemberUserIds ?? [])],
      currentUserMembershipStatus: this.normalizeCurrentUserMembershipStatus(item.currentUserMembershipStatus),
      checkoutResultState: this.normalizeCheckoutResultState(item.checkoutResultState),
      watched: item.watched === true
    }));
  }

  private normalizeCurrentUserMembershipStatus(
    value: unknown
  ): ActivityCurrentUserMembershipStatus {
    return value === 'accepted'
      || value === 'pending'
      || value === 'invited'
      || value === 'trashed'
      || value === 'suppressed'
      || value === 'deleted'
      || value === 'unchanged'
      ? value
      : 'none';
  }

  private normalizeCheckoutResultState(value: unknown): EventCheckoutResultState | null {
    if (value === 'pending' || value === 'deleted' || value === 'succeeded' || value === 'failed') {
      return value;
    }
    return null;
  }

  private normalizeSourceIds(sourceIds: readonly string[] | null | undefined): string[] {
    if (!Array.isArray(sourceIds)) {
      return [];
    }
    return [...new Set(sourceIds
      .map(sourceId => `${sourceId ?? ''}`.trim())
      .filter(sourceId => sourceId.length > 0))];
  }
}
