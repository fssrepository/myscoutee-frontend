import { EventMembershipRemovalOptions } from '../../../../contracts/common/activity.interface';
import { EventJoinOptions } from '../../../../contracts/common/activity.interface';
import { secureRandomUuid } from '@fssrepository/myscoutee-base/app/shared/core/common/secure-random';
import { baseGroupId, groupType, isBaseGroupId, groupPriorityEnabled } from '../../../../contracts/groups/group-type';
import { LocalCommunityGroupsRepository } from '../../repositories/groups/community-groups.repository';
import { LocalCampaignsService } from '../campaigns/campaigns.service';
import { PartnerIntegrationRepository } from '../../repositories/integrations/partner-integration.repository';
import { LocalAssetsRepository } from '../../repositories/assets/assets.repository';
import { renderCalendarExport } from '../../../../common/calendar-export';
import { LocalMingleRepository } from '../../repositories/events/mingle.repository';
import { Injectable, inject } from '@angular/core';

import { AppUtils } from '@fssrepository/myscoutee-base/app/shared/core/base/app-utils';
import type { ActivityPendingReason } from '../../../../common/workspace-constants';
import { UserProfileState } from '../../../../common/user-profile-state';
import type {
  EventTournamentGroupDeleteRequestDTO,
  EventTournamentGroupsQueryDTO,
  EventTournamentGroupsStateDTO,
  EventTournamentGroupDTO,
  EventTournamentGroupUpsertRequestDTO,
  EventSlotOccurrenceDTO,
  EventTournamentStageGroupsQueryDTO,
  EventTournamentStageSnapshotDTO,
  MingleStateDTO,
  SubEventLeaderboardEntryUpsertRequestDTO,
  SubEventLeaderboardState
} from '../../../../contracts/events/event.interface';
import type { EventCheckoutAssetSelection, EventCheckoutBasket, EventCheckoutBasketItem, EventCheckoutLineItem, EventCheckoutPaymentAudit, EventCheckoutOptionalSubEvent, EventCheckoutPricingSummaryRow, EventCheckoutPromoCodeValidationRequest, EventCheckoutPromoCodeValidationResult, EventCheckoutRequest, EventCheckoutStateChangeRequest, EventCheckoutSession, EventCheckoutSlot, EventCheckoutSlotDay, EventCheckoutSlotsQuery, EventCheckoutSlotsResult, EventParticipationActionResultDTO, EventWatchActionResultDTO } from '../../../../contracts/common/activity.interface';
import type { FeedbackQueryDto, FeedbackReceivedEventDto, FeedbackNoteRequestDto, FeedbackPageQueryDto, FeedbackStatDto, FeedbackStatQueryDto, FeedbackStateDto } from '../../../../contracts/feedback/feedback.interface';
import { UiDateUtils, type ListQuery } from '@fssrepository/myscoutee-components';
import type { ActivitiesFeedFilters } from '../../../../contracts';
import type { UserMenuCounterDeltasDto } from '../../../../contracts/accounts/workspace-user.interface';
import { PricingBuilder } from '../../../../base/builders';
import { ActivityEventDetailDTO, EVENT_CHECKOUT_PROMO_CODE_INVALID_MESSAGE_KEY } from '../../../../contracts/common/activity.interface';
import { FeedbackDetailDto, FeedbackPageResultDto } from '../../../../contracts/feedback/feedback.interface';
import { LocalRouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/local/source/services/platform/route-delay.service';
import { LocalActivityMembersRepository } from '../../repositories/events/activity-members.repository';
import { LocalEventsRepository } from '../../repositories/events/events.repository';
import { workspaceChatCounters } from '../../../../common/workspace-chat-counters';
import { WorkspaceChatsRepository } from '../../repositories/chat/workspace-chats.repository';
import { LocalActivityResourcesRepository } from '../../repositories/events/activity-resources.repository';
import { LocalActivitySubEventStageRuntimeRepository } from '../../repositories/events/activity-sub-event-stage-runtime.repository';
import { LocalEventCheckoutBasketsRepository } from '../../repositories/events/event-checkout-baskets.repository';
import { WorkspaceNotificationsRepository } from '../../repositories/notifications/workspace-notifications.repository';
import { LocalAssetTicketsRepository } from '../../repositories/assets/asset-tickets.repository';
import type { NotificationRecord } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/notifications/notification.entity';
import { WorkspaceUsersRepository } from '../../repositories/accounts/workspace-users.repository';
import { WorkspaceLocalUsersService } from '../accounts/workspace-users.service';
import {
  LocalActivityEventDetailsMapper,
  LocalActivitySubEventStageRuntimeMapper,
  LocalActivityResourcesMapper,
  LocalActivityEventsMapper,
  LocalEventCheckoutBasketsMapper,
  type LocalEventCheckoutBasketItemRecord,
  LocalFeedbackMapper,
  LocalEventParticipationActionMapper,
  WorkspaceUsersMapper
} from '../../mappers';
import type {
  ActivityEventDTO,
  ActivityEventStageActionRequestDTO,
  ActivityEventStageActionResultDTO,
  ActivityEventPageResultDTO,
  ActivityEventExploreQuery,
  ActivityEventExploreQueryResult,
  ActivityEventRecord,
  EventInvitationContextDTO,
  ActivityEventSubEventsQueryDTO,
  ActivityEventSubEventsResultDTO,
  ActivitySubEventStageRuntimeStateDTO,
  ActivitySubEventResourceStateDTO,
  SubEventDefinitionDTO
} from '../../../../contracts/common/activity.interface';
import type { IEventsService } from '../../../../contracts/common/activity.interface';
import { LocalActivityMembersService } from './activity-members.service';

type LocalEventCounterSnapshot = ReturnType<LocalEventsRepository['queryUserEventCounterSnapshot']>;

@Injectable({
  providedIn: 'root'
})
export class LocalEventsService extends LocalRouteDelayService implements IEventsService {

  private memberNotificationContext(
    event: ActivityEventRecord, userId: string, audience: 'admins' | 'members' | 'invitees'
  ) {
    const memberUserId = userId.trim();
    const eventId = event.id?.trim();
    if (!memberUserId || !eventId) return null;
    const recipients = new Set<string>();
    const add = (id: string) => {
      const recipient = id?.trim();
      if (recipient && recipient !== memberUserId) recipients.add(recipient);
    };
    add(event.creatorUserId);
    event.adminIds?.forEach(add);
    if (audience !== 'admins' && event.blindMode !== 'Blind Event') {
      event.acceptedMemberUserIds?.forEach(add);
      if (audience === 'invitees') {
        event.pendingMemberUserIds?.forEach(add);
        event.invitedMemberUserIds?.forEach(add);
      }
    }
    if (!recipients.size) return null;
    const member = this.usersRepository.queryUserById(memberUserId);
    const memberName = member?.name?.trim() || memberUserId;
    const eventTitle = event.title?.trim() || eventId;
    return { memberUserId, eventId, member, memberName, eventTitle, recipientUserIds: [...recipients] };
  }

  private localJoinContext(normalizedUserId: string, normalizedSourceId: string) {
    const beforeCounters = this.localEventCounterSnapshot(normalizedUserId);
    const resolvingInvitation = this.isEventInvitation(normalizedUserId, normalizedSourceId);
    const eventBeforeJoin = this.eventsRepository.queryEventRecordById(normalizedUserId, normalizedSourceId);
    if (eventBeforeJoin?.cancelled)
      throw new Error('event.cancelled');
    const isViewer = (id: string) => id.trim() === normalizedUserId;
    const alreadyAccepted = eventBeforeJoin?.acceptedMemberUserIds?.some(isViewer) === true;
    const joinRequestAlreadyPending = eventBeforeJoin?.pendingMemberUserIds?.some(isViewer)
      || eventBeforeJoin?.pendingRequestMemberUserIds?.some(isViewer) === true;
    return { beforeCounters, resolvingInvitation, eventBeforeJoin, alreadyAccepted, joinRequestAlreadyPending };
  }

  private async closedTournamentJoinResult(eventBeforeJoin: ActivityEventRecord | null, normalizedUserId: string, normalizedSourceId: string, beforeCounters: ReturnType<LocalEventsService['localEventCounterSnapshot']>, slotSourceId?: string | null, paymentSessionId?: string | null): Promise<EventParticipationActionResultDTO | null> {
    const acceptedMembers = Math.max(0, Math.trunc(Number(eventBeforeJoin?.acceptedMembers) || 0));
    const pendingMembers = Math.max(0, Math.trunc(Number(eventBeforeJoin?.pendingMembers) || 0));
    const capacityTotal = Math.max(acceptedMembers, Math.trunc(Number(eventBeforeJoin?.capacityTotal) || 0));
    const result = await this.withLocalMutationCounterDelta({
      sourceId: normalizedSourceId,
      slotSourceId: slotSourceId?.trim() || null,
      action: 'join',
      membershipStatus: 'unchanged',
      pendingReason: null,
      acceptedMembers,
      pendingMembers,
      capacityTotal,
      full: eventBeforeJoin?.full === true || (capacityTotal > 0 && acceptedMembers >= capacityTotal),
      paymentSessionId: paymentSessionId?.trim() || null,
      changed: false,
      reason: 'tournament-registration-closed'
    }, normalizedUserId, beforeCounters);
    return result;
  }

  private async finishLocalJoin(normalizedUserId: string, normalizedSourceId: string, beforeCounters: ReturnType<LocalEventsService['localEventCounterSnapshot']>, resolvingInvitation: boolean, alreadyAccepted: boolean, joinRequestAlreadyPending: boolean, record: ActivityEventRecord | null, result: EventParticipationActionResultDTO | null): Promise<EventParticipationActionResultDTO | null> {
    if (!alreadyAccepted && result?.membershipStatus === 'accepted' && record) {
      this.chatsRepository.syncPublishedMainEventChat(record);
      this.chatsRepository.appendEventSystemMessage(
        record.id, normalizedUserId, 'joined the event.', 'member-joined', new Date().toISOString()
      );
    }
    if (resolvingInvitation && result) {
      this.markEventInvitationNotificationRead(normalizedUserId, normalizedSourceId);
      if (result.membershipStatus === 'accepted' && record) {
        this.appendInvitationAcceptedNotifications(record, normalizedUserId);
      }
    }
    if (!resolvingInvitation && !alreadyAccepted && result?.membershipStatus === 'accepted' && record) {
      this.appendMemberJoinedNotifications(record, normalizedUserId);
    }
    if (result?.membershipStatus === 'pending' && !joinRequestAlreadyPending && record) {
      this.appendJoinRequestAdminNotifications(record, normalizedUserId, false);
    }
    const resultWithCounterDelta = await this.withLocalMutationCounterDelta(result, normalizedUserId, beforeCounters);
    await this.eventsRepository.flushToIndexedDb();
    return resultWithCounterDelta;
  }

  private appendNotificationsAndSyncCounts(records: NotificationRecord[]): void {
    const appended = this.notificationsRepository.append(records);
    [...new Set(appended.map(record => record.recipientUserId))].forEach(recipientUserId => {
      this.usersService.syncRealtimeNotificationCount(recipientUserId, this.notificationsRepository.unreadCount(recipientUserId));
    });
  }

  private stageNotificationContext(event: ActivityEventRecord, result: ActivityEventStageActionResultDTO, actorUserId: string) {
    const eventId = `${event.id ?? ''}`.trim();
    const actorId = actorUserId.trim();
    const stages = event.subEvents ?? [];
    const stage = stages[result.subEventIndex] ?? null;
    if (!eventId || !stage) {
      return null;
    }
    const stageTitle = `${stage.name ?? 'Tournament stage'}`.trim() || 'Tournament stage';
    const eventTitle = `${event.title ?? eventId}`.trim() || eventId;
    const actor = this.usersRepository.queryUserById(actorId);
    const stageId = stage.id?.trim() ?? '';
    const assigned = this.eventsRepository.queryAcceptedTournamentStageMemberUserIds(result.sourceId, stage);
    const participants = new Set(assigned ?? (result.sourceId === eventId
      ? [event.creatorUserId, ...(event.adminIds ?? []), ...(event.acceptedMemberUserIds ?? [])]
          .map(id => id?.trim()).filter(Boolean)
      : this.activityMembersRepository.peekSummaryByOwner({
          ownerType: 'event', ownerId: result.sourceId
        })?.acceptedMemberUserIds));
    const sender = {
      senderUserId: actorId || null,
      senderName: String(actor?.name ?? actorId).trim() || null,
      senderAvatarUrl: actor?.images?.[0] ?? null
    };
    return { eventId, actorId, stages, stageId, stageTitle, eventTitle, sender, participants };
  }

  private readonly campaigns = inject(LocalCampaignsService);
  private static readonly EVENTS_ROUTE = '/activities/events';
  private static readonly EVENTS_EXPLORE_ROUTE = '/activities/events/explore';
  private static readonly EVENTS_CHECKOUT_ROUTE = '/activities/events/checkout';
  private static readonly PROMO_CODE_VALIDATION_ROUTE = '/activities/events/checkout/promo-code/validate';
  private readonly activityMembersRepository = inject(LocalActivityMembersRepository);
  private readonly affiliateRepository = inject(PartnerIntegrationRepository);
  private readonly assetsRepository = inject(LocalAssetsRepository);
  private readonly mingleRepository = inject(LocalMingleRepository);
  private readonly eventsRepository = inject(LocalEventsRepository);
  private readonly chatsRepository = inject(WorkspaceChatsRepository);
  private readonly activityResourcesRepository = inject(LocalActivityResourcesRepository);
  private readonly activitySubEventStageRuntimeRepository = inject(LocalActivitySubEventStageRuntimeRepository);
  private readonly eventCheckoutBasketsRepository = inject(LocalEventCheckoutBasketsRepository);
  private readonly usersRepository = inject(WorkspaceUsersRepository);
  private readonly jobGroups = inject(LocalCommunityGroupsRepository);
  private readonly notificationsRepository = inject(WorkspaceNotificationsRepository);
  private readonly assetTicketsRepository = inject(LocalAssetTicketsRepository);
  private readonly activityMembersService = inject(LocalActivityMembersService);
  private readonly usersService = inject(WorkspaceLocalUsersService);

  async exportCalendar(userId: string): Promise<string> {
    const [, response] = await Promise.all([
      this.waitForRouteDelay(LocalEventsService.EVENTS_ROUTE),
      (async (): Promise<string> => {
        const records = this.eventsRepository.queryCalendarItemsByUser(userId).map(record => ({
          ...LocalActivityEventsMapper.toDto(record),
          currentUserMembershipStatus: record.currentUserMembershipStatus
        }));
        return renderCalendarExport(userId, records);
      })()
    ]);
    return response;
  }

  async queryActivitiesEventDTOPage(
    userId: string,
    query: ListQuery<ActivitiesFeedFilters>,
    signal?: AbortSignal
  ): Promise<ActivityEventPageResultDTO> {
    const page = await this.withRouteDelay(LocalEventsService.EVENTS_ROUTE, async () => {
      const viewer = this.resolveDemoActivityUserId(userId);
      const result = LocalActivityEventsMapper.toDtoPage(this.eventsRepository.queryActivitiesEventRecordPage(viewer, query));
      const ids = result.items.map(item => {
        const creator = this.usersRepository.queryUserById(item.organizerUserId?.trim() || item.creatorUserId);
        item.creatorAvatarUrl = AppUtils.firstImageUrl(creator?.images);
        return item.id;
      });
      if (viewer && ids.length) {
        const baskets = await this.eventCheckoutBasketsRepository.loadBasketsByEvents(viewer, ids);
        for (const item of result.items) {
          item.checkoutResultState = ActivityEventDetailDTO.checkoutBasketResultState(baskets.get(item.id));
        }
      }
      const counters = this.usersRepository.queryUserById(viewer)?.activities?.event;
      if (counters) result.eventCounters = { ...counters };
      return result;
    }, signal);
    signal?.throwIfAborted();
    return page;
  }

  async loadEventDetailById(userId: string, eventId: string): Promise<ActivityEventDetailDTO | null> {
    const [, response] = await Promise.all([
      this.waitForRouteDelay(LocalEventsService.EVENTS_ROUTE),
      this.readEventDetailById(userId, eventId)
    ]);
    return response;
  }

  // Aggregate service calls reuse this projection without a second route delay.
  async readEventDetailById(userId: string, eventId: string): Promise<ActivityEventDetailDTO | null> {
    const normalizedUserId = userId.trim();
    const normalizedEventId = eventId.trim();
    if (!normalizedUserId || !normalizedEventId) {
      return null;
    }

    const record = this.eventsRepository.queryEventRecordById(normalizedUserId, normalizedEventId);
    return record ? LocalActivityEventDetailsMapper.toDto(record) : null;
  }

  async loadInvitationContext(userId: string, eventId: string): Promise<EventInvitationContextDTO | null> {
    const normalizedUserId = userId.trim();
    const normalizedEventId = eventId.trim();
    if (!normalizedUserId || !normalizedEventId) {
      return null;
    }
    const [, response] = await Promise.all([
      this.waitForRouteDelay(LocalEventsService.EVENTS_ROUTE),
      (async (): Promise<EventInvitationContextDTO | null> => {
        const [record, members, checkoutBasketRecord] = await Promise.all([
          Promise.resolve(this.eventsRepository.queryEventRecordById(normalizedUserId, normalizedEventId)),
          this.activityMembersService.loadMembersByOwner({ ownerType: 'event', ownerId: normalizedEventId }),
          this.eventCheckoutBasketsRepository.loadBasketByEvent(normalizedUserId, normalizedEventId)
        ]);
        const membership = this.activityMembersRepository.eventMembership(normalizedEventId, normalizedUserId);
        const offered = membership?.eventVipOfferedPricing;
        const vipEligible = membership?.eventVipInvitation === true
          && (membership.status === 'pending' || membership.status === 'accepted')
          && (Boolean(membership.eventVipAcceptedAtIso)
            || (membership.status === 'pending' && membership.requestKind === 'invite'))
          && offered?.enabled !== false && offered?.audience.enabled === true
          && offered.audience.vipPrice !== null;
        return {
          record,
          members,
          vipPricingOffer: vipEligible ? structuredClone(offered) : null,
          checkoutBasket: LocalEventCheckoutBasketsMapper.toDto(checkoutBasketRecord)
        };
      })()
    ]);
    return response;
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
    const [, response] = await Promise.all([
      this.waitForRouteDelay(LocalEventsService.EVENTS_ROUTE),
      (async (): Promise<ActivityEventSubEventsResultDTO | null> => {
        const result = this.eventsRepository.querySubEventsByEventId(normalizedUserId, normalizedEventId, query);
        if (!result) {
          return null;
        }
        const mode = result.parentRecord.mode;
        if (mode !== 'Casual' && mode !== 'Tournament' && mode !== 'Mingle') {
          return null;
        }
        const visibleSlots = this.eventsRepository.filterSubEventsSlotsForParticipant(
          normalizedUserId,
          LocalActivityEventsMapper.toSubEventsSlots(result.parentEventId, result.parentRecord, query),
          query?.participantOnly === true
        );
        const calendar = LocalActivityEventsMapper.compactCalendarSlots(visibleSlots, query);
        const baseSlots = calendar.slots;
        const { resourceLookups, stageRuntimeLookups } = LocalActivityEventsMapper.subEventStateLookups(baseSlots, normalizedUserId);
        const resourceStates = this.activityResourcesRepository.querySubEventResourceRecordsByRefs(resourceLookups)
          .map(record => LocalActivityResourcesMapper.toState(record))
          .filter((state): state is ActivitySubEventResourceStateDTO => Boolean(state));
        const resourceStatesByKey = new Map(
          resourceStates.map(state => [
            LocalActivityEventsMapper.subEventResourceRecordKey(state),
            state
          ])
        );
        const stageRuntimeStates = this.activitySubEventStageRuntimeRepository.queryRecordsByRefs(stageRuntimeLookups)
          .map((record): ActivitySubEventStageRuntimeStateDTO | null =>
            LocalActivitySubEventStageRuntimeMapper.toState(record, normalizedUserId))
          .filter((state): state is ActivitySubEventStageRuntimeStateDTO => Boolean(state));
        const stageRuntimeByKey = new Map(
          stageRuntimeStates.map(state => [
            LocalActivityEventsMapper.subEventStageRuntimeRecordKey(state),
            state
          ])
        );
        return {
          mode,
          calendarCells: calendar.cells,
          slots: LocalActivityEventsMapper.withSubEventStates(
            baseSlots,
            resourceStatesByKey,
            stageRuntimeByKey,
            normalizedUserId
          ),
          canAccessResources: this.eventsRepository.queryAcceptedEventOwnerIdsByUser(
            [result.parentEventId], normalizedUserId
          ).has(result.parentEventId)
        };
      })()
    ]);
    return response;
  }

  async loadCheckoutSlots(query: EventCheckoutSlotsQuery): Promise<EventCheckoutSlotsResult | null> {
    const normalizedUserId = query.userId?.trim();
    const normalizedEventId = query.eventId?.trim();
    if (!normalizedUserId || !normalizedEventId) {
      return null;
    }
    const [, response] = await Promise.all([
      this.waitForRouteDelay(LocalEventsService.EVENTS_CHECKOUT_ROUTE),
      (async (): Promise<EventCheckoutSlotsResult | null> => {
        const selectedRecord = this.eventsRepository.queryEventRecordById(normalizedUserId, normalizedEventId);
        const parentEventId = selectedRecord?.parentEventId?.trim() || selectedRecord?.id || normalizedEventId;
        const record = parentEventId === normalizedEventId ? selectedRecord
          : this.eventsRepository.queryEventRecordById(normalizedUserId, parentEventId) ?? selectedRecord;
        if (!record) {
          return null;
        }
        const { basket, reservations } = await this.eventCheckoutBasketsRepository.loadSlotReservations(normalizedUserId, record.id);
        const checkoutBasket = LocalEventCheckoutBasketsMapper.toDto(basket);
        const { slotReservations, optionalReservations } = this.checkoutReservationCounts(reservations);
        const direction = query.order === 'past' ? -1 : 1;
        const allSlots = this.checkoutOccurrences(record.upcomingSlots ?? [], query, direction);
        const bookedSlotIds = this.eventsRepository.queryAcceptedEventOwnerIdsByUser(
          allSlots.map(slot => slot.id),
          normalizedUserId
        );
        const pricing = this.prepareCheckoutSlotPricing(record);
        const allSlotDtos = allSlots
          .map(slot => this.toCheckoutSlot(
            record,
            slot,
            slotReservations.get(slot.id) ?? 0,
            bookedSlotIds.has(slot.id),
            pricing
          ));
        const days = this.checkoutSlotDays(allSlotDtos);
        const pageSource = query.view === 'basket'
          ? this.checkoutBasketSlots(record, checkoutBasket?.items ?? [], allSlotDtos, direction)
          : allSlotDtos;
        const offset = this.checkoutCursorOffset(query.cursor);
        const limit = Math.max(1, Math.min(60, Math.trunc(Number(query.limit) || 15)));
        const page = pageSource.slice(offset, offset + limit);
        const currency = pageSource[0]?.currency ?? allSlotDtos[0]?.currency ?? record.pricing?.currency ?? 'USD';
        return {
          eventId: record.id,
          mode: record.mode,
          days,
          slots: page,
          total: pageSource.length,
          nextCursor: offset + limit < pageSource.length ? `${offset + limit}` : null,
          currency,
          optionalSubEvents: this.checkoutOptionalSubEvents(record, optionalReservations),
          checkoutBasket
        };
      })()
    ]);
    return response;
  }

  async loadCheckoutBasketByEvent(userId: string, sourceId: string): Promise<EventCheckoutBasket | null> {
    const normalizedUserId = userId.trim();
    const normalizedSourceId = sourceId.trim();
    if (!normalizedUserId || !normalizedSourceId) {
      return null;
    }
    const [, response] = await Promise.all([
      this.waitForRouteDelay(LocalEventsService.EVENTS_CHECKOUT_ROUTE),
      (async (): Promise<EventCheckoutBasket | null> => {
        return LocalEventCheckoutBasketsMapper.toDto(
          await this.eventCheckoutBasketsRepository.loadBasketByEvent(normalizedUserId, normalizedSourceId)
        );
      })()
    ]);
    return response;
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
    const basket = await this.loadCheckoutBasketByEvent(normalizedUserId, normalizedSourceId);
    if (!basket || basket.checkoutSessionId?.trim() !== normalizedPaymentSessionId) {
      return null;
    }
    return {
      id: normalizedPaymentSessionId,
      userId: normalizedUserId,
      sourceId: normalizedSourceId,
      checkoutSessionId: normalizedPaymentSessionId,
      provider: 'dummy',
      status: 'approved',
      // loadBasketByEvent returns only active bookings.
      bookingStatus: 'joined',
      auditKind: basket.status === 'pay' ? 'booking_price_revision' : 'payment',
      revisionNumber: basket.status === 'pay' ? 1 : 0,
      adjustmentAmount: null,
      bookingQuantity: basket.items.find(item => item.sourceId === normalizedSourceId)?.quantity ?? null,
      supersedesPaymentId: null,
      amount: Math.max(0, Number(basket.totalAmount) || 0),
      currency: basket.currency,
      basketItems: basket.items.map(item => ({ ...item })),
      pricingSummaryRows: basket.pricingSummaryRows.map(row => ({ ...row })),
      lineItems: basket.lineItems.map(item => ({ ...item })),
      joinedAtIso: null,
      createdAtIso: null
    };
  }

  async validateCheckoutPromoCode(
    request: EventCheckoutPromoCodeValidationRequest
  ): Promise<EventCheckoutPromoCodeValidationResult | null> {
    const sourceId = request.sourceId?.trim();
    const code = `${request.code ?? ''}`.trim().toUpperCase();
    if (!sourceId) {
      return null;
    }
    const [, response] = await Promise.all([
      this.waitForRouteDelay(LocalEventsService.PROMO_CODE_VALIDATION_ROUTE),
      (async (): Promise<EventCheckoutPromoCodeValidationResult | null> => {
        const selectedRecord = this.eventsRepository.queryEventRecordById('', sourceId);
        const parentEventId = selectedRecord?.parentEventId?.trim();
        const record = parentEventId
          ? this.eventsRepository.queryEventRecordById('', parentEventId) ?? selectedRecord
          : selectedRecord;
        const pricing = record?.pricing;
        const promoCodesEnabled = pricing != null
          && pricing.enabled !== false
          && pricing.audience?.enabled === true;
        const promoCode = promoCodesEnabled
          ? (pricing.audience.promoCodes ?? []).find(item => `${item?.code ?? ''}`.trim().toUpperCase() === code) ?? null
          : null;
        if (!code || !promoCode) {
          return this.invalidPromoCodeValidationResult(code);
        }
        const canonicalPromoCode = {
          id: `${promoCode.id ?? ''}`.trim(),
          code,
          action: {
            kind: promoCode.action.kind,
            value: Number(promoCode.action.value) || 0
          }
        };
        return {
          valid: true,
          code,
          promoCode: canonicalPromoCode,
          effect: PricingBuilder.describeCheckoutAction(canonicalPromoCode.action),
          messageKey: null,
          message: null
        };
      })()
    ]);
    return response;
  }

  async saveCheckoutBasket(request: EventCheckoutRequest): Promise<EventCheckoutBasket | null> {
    return this.withRouteDelay(LocalEventsService.EVENTS_CHECKOUT_ROUTE, () => this.saveCheckoutBasketRecord(request));
  }

  async updateCheckoutBasketState(request: EventCheckoutStateChangeRequest): Promise<EventCheckoutBasket | null> {
    return this.withRouteDelay(LocalEventsService.EVENTS_CHECKOUT_ROUTE, () => this.updateCheckoutBasketStateRecord(request));
  }

  async purgeExpiredCheckoutBaskets(now = Date.now(), groupId: string | null = null): Promise<number> {
    const count = await this.eventCheckoutBasketsRepository.purgeExpiredReservations((userId, sourceId) => {
      const member = this.activityMembersRepository.eventMembership(sourceId, userId);
      if (member?.status === 'pending') {
        this.eventsRepository.leaveEvent(userId, sourceId, { removeMembershipOnly: true });
        this.assetTicketsRepository.synchronizeForMemberChange(sourceId, userId);
      }
    }, now, userId => {
      const workspace = this.usersRepository.queryUserById(userId)?.workspaceGroupId;
      const base = isBaseGroupId(workspace) ? workspace : baseGroupId(groupType(workspace ? this.jobGroups.find(workspace)?.groupType : null));
      return base === groupId;
    });
    if (count) await this.eventsRepository.flushToIndexedDb();
    return count;
  }

  private checkoutDeadline(userId: string, sourceId: string, slotIds: readonly (string | null | undefined)[]): string {
    const selected = this.eventsRepository.queryEventRecordById(userId, sourceId);
    const parent = selected?.parentEventId
      ? this.eventsRepository.queryEventRecordById(userId, selected.parentEventId) : selected;
    if (!parent) throw new Error('Checkout event was not found.');
    const remaining = new Set<string>();
    let includeParent = !slotIds.length;
    for (const id of slotIds) {
      if (id) remaining.add(id);
      else includeParent = true;
    }
    let earliest = Number.POSITIVE_INFINITY;
    if (remaining.size) {
      for (const slot of parent.upcomingSlots ?? []) {
        if (!remaining.delete(slot.id)) continue;
        earliest = Math.min(earliest, Date.parse(slot.startAtIso ?? parent.startAtIso ?? ''));
        if (!remaining.size) break;
      }
    }
    if (remaining.size || includeParent) {
      earliest = Math.min(earliest, Date.parse(parent.startAtIso ?? ''));
    }
    if (!Number.isFinite(earliest)) throw new Error('Checkout event start time is required.');
    const leadHours = parent.pricing && parent.pricing.enabled !== false && parent.paymentDeadlineEnabled !== false
      ? Math.max(0, parent.paymentDeadlineHours ?? 4) : 0;
    return new Date(earliest - leadHours * 3600000).toISOString();
  }

  private async saveCheckoutBasketRecord(request: EventCheckoutRequest): Promise<EventCheckoutBasket | null> {
    const record = LocalEventCheckoutBasketsMapper.toRecordFromRequest(request);
    if (!record) {
      return null;
    }
    if (record.items.some(item => item.kind === 'event' || item.kind === 'sub_event')) {
      const deadline = this.checkoutDeadline(record.userId, record.sourceId,
        record.items.map(item => item.slotSourceId ?? record.slotSourceId));
      if (Date.parse(deadline) <= Date.now() && record.status !== 'pay') {
        throw new Error('event.checkout.payment.deadline.passed');
      }
      for (const item of record.items) item.expiresAtIso = deadline;
      record.expiresAtIso = deadline;
    }
    return LocalEventCheckoutBasketsMapper.toDto(
      await this.eventCheckoutBasketsRepository.saveBasket(record)
    );
  }

  private async updateCheckoutBasketStateRecord(
    request: EventCheckoutStateChangeRequest
  ): Promise<EventCheckoutBasket | null> {
    const record = LocalEventCheckoutBasketsMapper.toStatePatchRecord(request);
    if (!record) {
      return null;
    }
    return LocalEventCheckoutBasketsMapper.toDto(
      await this.eventCheckoutBasketsRepository.updateBasketState(record)
    );
  }

  private matchesPaidItems(
    stored: readonly LocalEventCheckoutBasketItemRecord[],
    requested?: readonly EventCheckoutBasketItem[]
  ): boolean {
    if (!requested) return stored.every(item => item.status === 'pay');
    const byId = new Map(stored.map(item => [item.id, item]));
    return requested.every(item => {
      const paid = byId.get(item.id);
      return paid?.status === 'pay' && paid.amount === item.amount
        && paid.currency === item.currency && paid.quantity === item.quantity;
    });
  }

  async payEventCheckout(request: EventCheckoutStateChangeRequest, _provider?: string | null): Promise<EventParticipationActionResultDTO | null> {
    return this.withRouteDelay(LocalEventsService.EVENTS_CHECKOUT_ROUTE, async (): Promise<EventParticipationActionResultDTO | null> => {
      const normalizedUserId = request.userId?.trim();
      const normalizedSourceId = request.sourceId?.trim();
      if (!normalizedUserId || !normalizedSourceId) {
        return null;
      }
      const { beforeCounters, resolvingInvitation, eventBeforeJoin, alreadyAccepted, joinRequestAlreadyPending } = this.localJoinContext(normalizedUserId, normalizedSourceId);
      if (!alreadyAccepted && this.eventsRepository.isTournamentAdmissionLocked(normalizedSourceId)) {
        return this.closedTournamentJoinResult(eventBeforeJoin, normalizedUserId, normalizedSourceId, beforeCounters, request.slotSourceId, request.checkoutSessionId);
      }
      const requested = request.checkoutRequest?.basketItems;
      const previousBasket = alreadyAccepted || !requested
        ? await this.eventCheckoutBasketsRepository.loadBasketByEvent(normalizedUserId, normalizedSourceId)
        : null;
      const requestedItems = requested ?? previousBasket?.items ?? [];
      const alreadyPaid = alreadyAccepted && previousBasket && requestedItems.length > 0
        && this.matchesPaidItems(previousBasket.items, requested);
      if (alreadyPaid && eventBeforeJoin) {
        return this.withLocalMutationCounterDelta(LocalEventParticipationActionMapper.toResult(eventBeforeJoin, normalizedUserId, {
          slotSourceId: previousBasket.slotSourceId ?? null,
          paymentSessionId: previousBasket.checkoutSessionId ?? null,
          pendingReason: null
        }), normalizedUserId, beforeCounters);
      }
      const deadline = this.checkoutDeadline(normalizedUserId, normalizedSourceId, requestedItems.map(item => item.slotSourceId ?? request.slotSourceId));
      if (Date.parse(deadline) <= Date.now())
        throw new Error('event.checkout.payment.deadline.passed');
      const basket = request.checkoutRequest
        ? await this.saveCheckoutBasketRecord({
            ...request.checkoutRequest,
            userId: normalizedUserId,
            sourceId: normalizedSourceId,
            slotSourceId: request.checkoutRequest.slotSourceId ?? request.slotSourceId ?? null,
            checkoutState: 'confirmed',
            pendingReason: null
          })
        : previousBasket;
      if (!basket) {
        return null;
      }
      const slotSourceId = basket.slotSourceId ?? request.slotSourceId ?? null;
      const paymentAmount = Math.round(basket.items.filter(item => item.status !== 'pay')
        .reduce((total, item) => total + item.amount * Math.max(1, Math.trunc(item.quantity || 1)), 0) * 100) / 100;
      const checkoutSessionId = `checkout-${Date.now()}`;
      const acceptedMembership = this.existingCheckoutMembershipRecord(normalizedUserId, normalizedSourceId, slotSourceId, true);
      const record = acceptedMembership ?? this.eventsRepository.requestJoin(normalizedUserId, normalizedSourceId, slotSourceId, true, false, false);
      const result = record
        ? LocalEventParticipationActionMapper.toResult(record, this.resolveDemoActivityUserId(normalizedUserId), {
          slotSourceId,
          paymentSessionId: checkoutSessionId,
          pendingReason: null
        })
        : null;
      if (result?.membershipStatus === 'accepted' && record) {
        this.assetTicketsRepository.synchronizeForMemberChange(record.id, normalizedUserId);
      }
      await this.updateCheckoutBasketStateRecord({
        userId: normalizedUserId,
        sourceId: normalizedSourceId,
        checkoutState: result?.membershipStatus === 'accepted'
          ? 'pay'
          : result?.pendingReason === 'waitlist'
            ? 'waiting'
            : 'approval-pending',
        resultState: result?.membershipStatus === 'accepted' ? 'succeeded' : null,
        checkoutSessionId
      });
      if (result?.membershipStatus === 'accepted' && paymentAmount > 0) {
        this.affiliateRepository.recordPayment(normalizedUserId, checkoutSessionId, basket.currency, paymentAmount, 0, true, normalizedSourceId, eventBeforeJoin?.creatorUserId, eventBeforeJoin?.startAtIso, eventBeforeJoin?.pricing?.cancellationPolicy, _provider ?? undefined);
      }
      return this.finishLocalJoin(normalizedUserId, normalizedSourceId, beforeCounters, resolvingInvitation, alreadyAccepted, joinRequestAlreadyPending, record, result);
    });
  }

  peekKnownRecordById(userId: string, itemId: string): ActivityEventRecord | null {
    return this.eventsRepository.peekKnownItemById(userId, itemId);
  }

  peekKnownItemById(userId: string, itemId: string): ActivityEventDTO | null {
    const record = this.peekKnownRecordById(userId, itemId);
    return record ? LocalActivityEventsMapper.toDto(record) : null;
  }

  async queryEventExplorePage(query: ActivityEventExploreQuery): Promise<ActivityEventExploreQueryResult> {
    const [, response] = await Promise.all([
      this.waitForRouteDelay(LocalEventsService.EVENTS_EXPLORE_ROUTE),
      (async (): Promise<ActivityEventExploreQueryResult> => {
        const normalizedUserId = this.resolveDemoActivityUserId(query.userId);
        const page = this.eventsRepository.queryEventExplorePage({
          ...query,
          userId: normalizedUserId
        });
        const basketsBySourceId = await this.eventCheckoutBasketsRepository.loadBasketsByEvents(
          normalizedUserId,
          page.records.map(record => record.id)
        );
        const records = page.records.map(record => {
          const basket = LocalEventCheckoutBasketsMapper.toDto(basketsBySourceId.get(record.id) ?? null);
          const checkoutResultState = ActivityEventDetailDTO.checkoutBasketResultState(basket);
          return {
            ...record,
            topics: [...(record.topics ?? [])],
            checkoutResultState,
            checkoutBasket: checkoutResultState === 'pending' || checkoutResultState === 'failed' ? basket : null
          };
        });
        return { ...page, records };
      })()
    ]);
    return response;
  }

  private paidEventTermsSignature(record: ActivityEventRecord): string {
    const fields = ['title', 'subtitle', 'timeframe', 'startAtIso', 'endAtIso', 'location', 'locationCoordinates',
      'imageUrl', 'imageUrls', 'sourceLink', 'capacityMin', 'capacityMax', 'frequency', 'pricing', 'policiesEnabled',
      'policies', 'slotsEnabled', 'slotTemplates', 'subEventsEnabled', 'subEventDefinitions', 'mode',
      'mingleConfiguration', 'visibility', 'blindMode', 'topics', 'approvalRequired'] as const;
    return JSON.stringify([fields.map(field => record[field] ?? null), record.paymentDeadlineHours ?? 4,
      record.paymentDeadlineEnabled ?? true]);
  }

  async saveActivityEvent(payload: ActivityEventDetailDTO): Promise<ActivityEventDTO | null> {
    await this.waitForRouteDelay(LocalEventsService.EVENTS_ROUTE);
    const record = LocalActivityEventDetailsMapper.toRecord(payload.toPersistencePayload());
    const workspace = this.usersRepository.queryUserById(record.creatorUserId || record.userId)?.workspaceGroupId;
    if (workspace && !groupPriorityEnabled(this.jobGroups.find(workspace))) record.autoInviter = false;
    const existingRecord = this.eventsRepository.queryEventRecordById(record.userId, record.id);
    if (record.campaignId && record.campaignId !== existingRecord?.campaignId) {
      await this.campaigns.validateEventCampaign(record.userId, record.campaignId);
    }
    if (existingRecord && existingRecord.status !== 'DR') {
      record.imageUrl = existingRecord.imageUrl;
      record.imageUrls = [...(existingRecord.imageUrls ?? (existingRecord.imageUrl ? [existingRecord.imageUrl] : []))];
      record.imageDetails = { ...(existingRecord.imageDetails ?? {}) };
    }
    record.watchingUserIds = existingRecord?.watchingUserIds;
    record.cancelled = existingRecord?.cancelled;
    record.cancellationRefundsPending = existingRecord?.cancellationRefundsPending;
    record.canCancelForFullRefund = existingRecord?.canCancelForFullRefund;
    const savedRecord = this.eventsRepository.saveEventSnapshot(record);
    if (savedRecord) {
      this.assetTicketsRepository.synchronizeForEvent(savedRecord.id);
    }
    const snapshot = savedRecord ?? record;
    const runtimeChanged = this.markDeletedRuntimeStateForRemovedDefinitions(existingRecord, snapshot);
    if (savedRecord) {
      this.appendWatchlistDefinitionUpdateNotifications(record.creatorUserId, existingRecord, savedRecord);
      this.appendWatchlistAvailabilityNotifications(existingRecord, savedRecord);
    }
    if (existingRecord?.status === 'DR' && this.paidEventTermsSignature(existingRecord) !== this.paidEventTermsSignature(snapshot)) {
      const affected = this.affiliateRepository.markEventTermsChanged(record.id);
      this.appendEventLifecycleNotifications(record.userId, record.id,
        { ...record, acceptedMemberUserIds: affected, pendingMemberUserIds: [], invitedMemberUserIds: [] },
        'event-paid-terms-changed', record.title, 'Event details changed.', 'warning',
        'notification.kind.event-paid-terms-changed.message');
      await this.affiliateRepository.flushToIndexedDb();
    }
    await this.eventsRepository.flushToIndexedDb();
    if (runtimeChanged) {
      await this.activityResourcesRepository.flushToIndexedDb();
      await this.activitySubEventStageRuntimeRepository.flushToIndexedDb();
    }
    return savedRecord ? LocalActivityEventsMapper.toDto(savedRecord) : null;
  }

  private markDeletedRuntimeStateForRemovedDefinitions(
    previous: ActivityEventRecord | null,
    next: ActivityEventRecord
  ): boolean {
    const parentEventId = next.id.trim();
    if (!parentEventId || !previous) return false;
    const removedSubEventIds = this.removedSubEventDefinitionIds(previous, next);
    if (removedSubEventIds.length === 0) {
      return false;
    }
    const resourceChanges = this.activityResourcesRepository.markRecordsDeletedByParentSubEventIds(
      parentEventId,
      removedSubEventIds
    );
    const stageRuntimeChanges = this.activitySubEventStageRuntimeRepository.markRecordsDeletedByParentSubEventIds(
      parentEventId,
      removedSubEventIds
    );
    const groupChanges = this.eventsRepository.markTournamentGroupsDeletedByParentSubEventIds(
      parentEventId,
      removedSubEventIds
    );
    return resourceChanges > 0 || stageRuntimeChanges > 0 || groupChanges > 0;
  }

  private removedSubEventDefinitionIds(previous: ActivityEventRecord, next: ActivityEventRecord): string[] {
    const removed = new Set<string>();
    this.visitSubEventDefinitions(previous, id => removed.add(id));
    if (removed.size) this.visitSubEventDefinitions(next, id => removed.delete(id));
    return [...removed];
  }

  private visitSubEventDefinitions(
    record: ActivityEventRecord,
    visit: (id: string, item: SubEventDefinitionDTO) => void
  ): void {
    const collect = (item: SubEventDefinitionDTO, index: number) => {
      const id = item?.id?.trim() || LocalActivityEventsMapper.fallbackSubEventId(index);
      visit(id, item);
    };
    record.subEventDefinitions?.forEach(collect);
    record.slotTemplates?.forEach(template => template.subEventDefinitions?.forEach(collect));
  }

  async cancelItem(userId: string, sourceId: string): Promise<EventParticipationActionResultDTO | null> {
    return this.withRouteDelay(LocalEventsService.EVENTS_ROUTE, async (): Promise<EventParticipationActionResultDTO | null> => {
      const record = this.eventsRepository.peekKnownItemById(userId, sourceId);
      if (!record) return null;
      const organizer = record.creatorUserId === userId || (record.adminIds ?? []).includes(userId);
      if (!organizer && !record.canCancelForFullRefund) throw new Error('No changed-terms cancellation is available.');
      const requested = this.affiliateRepository.cancelEventPayments(sourceId, organizer ? undefined : userId);
      if (requested.length) {
        this.notificationsRepository.append(requested.map(item => ({
          id: `payment-refund-requested:${item.id}`, recipientUserId: item.recipientUserId,
          kind: 'payment-refund-requested', category: 'event' as const, title: 'Refund requested',
          message: 'A participant requested a refund.', createdAtIso: item.createdAtIso, readAtIso: null,
          senderUserId: userId, sourceType: 'payment', sourceId: item.id, actionPath: '/game',
          payload: { paymentId: item.id, notification_title_key: 'notification.kind.payment-refund-requested.title',
            notification_message_key: 'notification.kind.payment-refund-requested.message' }
        })));
      }
      if (organizer) {
        this.eventsRepository.cancelItem(userId, sourceId);
        this.assetTicketsRepository.synchronizeForEvent(sourceId);
        if (!record.cancelled) this.appendEventLifecycleNotifications(userId, sourceId, record,
          'event-cancelled', record.title, 'Event cancelled.', 'warning', 'notification.kind.event-cancelled.message');
      }
      else await this.leaveWithinRequest(userId, sourceId, { removeMembershipOnly: true });
      await this.affiliateRepository.flushToIndexedDb();
      await this.eventsRepository.flushToIndexedDb();
      return this.localLifecycleResult(sourceId, 'cancel', this.eventsRepository.peekKnownItemById(userId, sourceId), true);
    });
  }

  async trashItem(userId: string, sourceId: string): Promise<EventParticipationActionResultDTO | null> {
    const [, result] = await Promise.all([
      this.waitForRouteDelay(LocalEventsService.EVENTS_ROUTE),
      this.trashWithinRequest(userId, sourceId)
    ]);
    return result;
  }

  private async trashWithinRequest(userId: string, sourceId: string): Promise<EventParticipationActionResultDTO | null> {
    const beforeCounters = this.localEventCounterSnapshot(userId);
    const beforeRecord = this.eventsRepository.peekKnownItemById(userId, sourceId);
    const resolvingInvitation = this.isEventInvitation(userId, sourceId);
    if (beforeRecord && (beforeRecord.creatorUserId === userId || (beforeRecord.adminIds ?? []).includes(userId))) {
      this.affiliateRepository.cancelEventPayments(sourceId);
      await this.affiliateRepository.flushToIndexedDb();
    }
    this.eventsRepository.trashItem(userId, sourceId);
    this.assetTicketsRepository.synchronizeForEvent(sourceId);
    if (resolvingInvitation) {
      this.markEventInvitationNotificationRead(userId, sourceId);
    }
    const result = await this.withLocalMutationCounterDelta(
      this.localLifecycleResult(sourceId, 'trash', this.eventsRepository.peekKnownItemById(userId, sourceId),
        !!beforeRecord && this.localEventStatus(beforeRecord) !== 'T'),
      userId,
      beforeCounters
    );
    await this.eventsRepository.flushToIndexedDb();
    return result;
  }

  async publishItem(userId: string, sourceId: string): Promise<EventParticipationActionResultDTO | null> {
    return this.withRouteDelay(LocalEventsService.EVENTS_ROUTE, async (): Promise<EventParticipationActionResultDTO | null> => {
      const beforeCounters = this.localEventCounterSnapshot(userId);
      const beforeRecord = this.eventsRepository.peekKnownItemById(userId, sourceId);
      if (beforeRecord?.cancelled) {
        if (this.localEventStatus(beforeRecord) !== 'DR' || beforeRecord.cancellationRefundsPending) throw new Error('event.cancelled');
        const previousMembers = this.activityMembersRepository.peekRecordsByOwner({ ownerType: 'event', ownerId: sourceId });
        for (const member of previousMembers) {
          if (member.role !== 'Admin') {
            this.eventsRepository.leaveEvent(member.userId, sourceId, { removeMembershipOnly: true });
            await this.eventCheckoutBasketsRepository.updateBasketState({ userId: member.userId, sourceId,
              checkoutState: 'draft', resultState: 'deleted' });
          }
        }
      }
      this.eventsRepository.publishItem(userId, sourceId);
      const published = this.eventsRepository.peekKnownItemById(userId, sourceId);
      if (published) {
        this.assetTicketsRepository.synchronizeForEvent(published.id);
      }
      const changed = !!beforeRecord && this.localEventStatus(beforeRecord) !== 'A';
      const eventChatAdded = changed && published
        ? this.chatsRepository.syncPublishedMainEventChat(published, userId)
        : false;
      if (changed && published) {
        this.chatsRepository.updateEventChatOwnerStatus(sourceId, 'A');
        if (eventChatAdded) {
          this.appendEventLifecycleNotifications(
            userId,
            sourceId,
            published,
            'event-invite',
            published.title,
            'Event invitation',
            'info',
            null,
            true
          );
        } else {
          this.appendEventLifecycleNotifications(
            userId,
            sourceId,
            published,
            'event-modified',
            published.title,
            'notification.event.available.again.message',
            'success',
            'notification.event.available.again.message'
          );
        }
        this.appendWatchlistUpdateNotifications(userId, published, ['modified']);
      }
      const result = await this.withLocalMutationCounterDelta(
        this.localLifecycleResult(sourceId, 'publish', published, changed),
        userId,
        beforeCounters
      );
      await this.eventsRepository.flushToIndexedDb();
      return result;
    });
  }

  async unpublishItem(userId: string, sourceId: string): Promise<EventParticipationActionResultDTO | null> {
    return this.withRouteDelay(LocalEventsService.EVENTS_ROUTE, async (): Promise<EventParticipationActionResultDTO | null> => {
      const beforeCounters = this.localEventCounterSnapshot(userId);
      const beforeRecord = this.eventsRepository.peekKnownItemById(userId, sourceId);
      this.eventsRepository.unpublishItem(userId, sourceId);
      this.assetTicketsRepository.synchronizeForEvent(sourceId);
      const changed = !!beforeRecord && this.localEventStatus(beforeRecord) !== 'DR';
      if (changed && beforeRecord) {
        this.chatsRepository.updateEventChatOwnerStatus(sourceId, 'DR');
        this.appendEventLifecycleNotifications(
          userId,
          sourceId,
          beforeRecord,
          'event-under-review',
          beforeRecord.title,
          'notification.event.under.review.message',
          'warning',
          'notification.event.under.review.message'
        );
      }
      const result = await this.withLocalMutationCounterDelta(
        this.localLifecycleResult(
          sourceId,
          'unpublish',
          this.eventsRepository.peekKnownItemById(userId, sourceId),
          changed
        ),
        userId,
        beforeCounters
      );
      await this.eventsRepository.flushToIndexedDb();
      return result;
    });
  }

  async restoreItem(userId: string, sourceId: string): Promise<EventParticipationActionResultDTO | null> {
    return this.withRouteDelay(LocalEventsService.EVENTS_ROUTE, async (): Promise<EventParticipationActionResultDTO | null> => {
      const beforeCounters = this.localEventCounterSnapshot(userId);
      const beforeRecord = this.eventsRepository.peekKnownItemById(userId, sourceId);
      const childRooms = this.eventsRepository.restoreItem(userId, sourceId);
      const restored = childRooms === null ? null : this.eventsRepository.peekKnownItemById(userId, sourceId);
      if (restored && childRooms) {
        this.chatsRepository.syncExistingEventChat(restored);
        this.chatsRepository.joinActivityRooms(childRooms, userId);
      }
      if (restored) {
        this.assetTicketsRepository.synchronizeForEvent(restored.id);
      }
      if (!restored) {
        const unavailable = await this.withLocalMutationCounterDelta({
          sourceId,
          slotSourceId: null,
          action: 'restore',
          membershipStatus: 'unchanged',
          pendingReason: null,
          acceptedMembers: 0,
          pendingMembers: 0,
          capacityTotal: 0,
          full: false,
          paymentSessionId: null,
          changed: false,
          reason: 'restore-unavailable'
        }, userId, beforeCounters);
        await this.eventsRepository.flushToIndexedDb();
        return unavailable;
      }
      const acceptedMembers = Math.max(0, Math.trunc(Number(restored.acceptedMembers) || 0));
      const pendingMembers = Math.max(0, Math.trunc(Number(restored.pendingMembers) || 0));
      const capacityTotal = Math.max(acceptedMembers, Math.trunc(Number(restored.capacityTotal) || 0));
      const result = await this.withLocalMutationCounterDelta({
        sourceId,
        slotSourceId: null,
        action: 'restore',
        membershipStatus: 'restored',
        pendingReason: null,
        acceptedMembers,
        pendingMembers,
        capacityTotal,
        full: capacityTotal > 0 && acceptedMembers >= capacityTotal,
        paymentSessionId: null,
        changed: !!beforeRecord && this.localEventStatus(beforeRecord) === 'T',
        reason: null
      }, userId, beforeCounters);
      await this.eventsRepository.flushToIndexedDb();
      return result;
    });
  }

  async watchEvent(userId: string, sourceId: string): Promise<EventWatchActionResultDTO | null> {
    return this.setLocalEventWatchState(userId, sourceId, true);
  }

  async unwatchEvent(userId: string, sourceId: string): Promise<EventWatchActionResultDTO | null> {
    return this.setLocalEventWatchState(userId, sourceId, false);
  }

  private async setLocalEventWatchState(
    userId: string,
    sourceId: string,
    watched: boolean
  ): Promise<EventWatchActionResultDTO | null> {
    return this.withRouteDelay(LocalEventsService.EVENTS_ROUTE, async (): Promise<EventWatchActionResultDTO | null> => {
      const normalizedUserId = userId.trim();
      const normalizedSourceId = sourceId.trim();
      const record = this.eventsRepository.peekKnownItemById(normalizedUserId, normalizedSourceId);
      if (!normalizedUserId || !normalizedSourceId || !record) {
        return null;
      }
      const nextWatched = watched && !this.isAcceptedEventMember(record, normalizedUserId);
      if (nextWatched && !this.localEventIsVisibleToWatcher(record, normalizedUserId)) {
        return null;
      }
      const changed = record.watched !== nextWatched;
      if (changed) {
        if (nextWatched) {
          this.eventsRepository.watchEvent(normalizedUserId, normalizedSourceId);
        } else {
          this.eventsRepository.unwatchEvent(normalizedUserId, normalizedSourceId);
        }
        await this.eventsRepository.flushToIndexedDb();
      }
      return {
        sourceId: normalizedSourceId,
        watched: nextWatched,
        changed,
        eventCounters: this.localEventCounterSnapshot(normalizedUserId).event
      };
    });
  }

  private isAcceptedEventMember(record: ActivityEventRecord, userId: string): boolean {
    const normalizedUserId = userId.trim();
    return !!normalizedUserId && (
      record.creatorUserId.trim() === normalizedUserId
      || record.currentUserMembershipStatus === 'accepted'
      || (record.acceptedMemberUserIds ?? []).some(memberUserId => memberUserId.trim() === normalizedUserId)
    );
  }

  async takeOverItem(userId: string, sourceId: string): Promise<void> {
    return this.withRouteDelay(LocalEventsService.EVENTS_ROUTE, async (): Promise<void> => {
      this.eventsRepository.takeOverItem(userId, sourceId);
    });
  }

  async applyStageAction(request: ActivityEventStageActionRequestDTO): Promise<ActivityEventStageActionResultDTO | null> {
    return this.withRouteDelay(LocalEventsService.EVENTS_ROUTE, async (): Promise<ActivityEventStageActionResultDTO | null> => {
      const change = this.eventsRepository.applyStageAction(request);
      if (!change) return null;
      const { appliedEvent: event, ...result } = change;
      if (!event) return result;
      if (result.subEventId) {
        const existing = this.activitySubEventStageRuntimeRepository.peekRecord({
          ownerId: result.sourceId,
          subEventId: result.subEventId
        });
        this.activitySubEventStageRuntimeRepository.replaceRecord(LocalActivitySubEventStageRuntimeMapper.toRecord({
          ownerId: result.sourceId,
          subEventId: result.subEventId,
          stageStatus: result.stageStatus,
          stageStatusReason: result.stageStatusReason ?? null,
          stageStatusUpdatedAt: result.stageStatusUpdatedAt ?? null,
          stageFinalizedAt: result.stageFinalizedAt ?? null,
          stageFinalizedByUserId: result.stageFinalizedByUserId ?? null,
          stageResultRevision: result.stageResultRevision ?? null
        }, existing));
      }
      if (result.action === 'finalize-stage' && result.stageStatus === 'F') {
        this.appendLocalStageFinalizedNotifications(event, result, request.userId);
      }
      if ((result.action === 'start-tournament' && result.stageStatus === 'A')
          || (result.action === 'reopen-scores' && result.stageStatus === 'SR')) {
        this.appendLocalStageStatusNotifications(event, result, request.userId);
      }
      await this.eventsRepository.flushToIndexedDb();
      await this.activitySubEventStageRuntimeRepository.flushToIndexedDb();
      return result;
    });
  }

  private appendLocalStageFinalizedNotifications(event: ActivityEventRecord, result: ActivityEventStageActionResultDTO, actorUserId: string): void {
    const context = this.stageNotificationContext(event, result, actorUserId);
    if (!context)
      return;
    const { eventId, actorId, stages, stageId, stageTitle, eventTitle, sender, participants } = context;
    const finalizedAtMs = Date.now();
    const nextStage = stages[result.subEventIndex + 1] ?? null;
    const closedAt = new Date(finalizedAtMs).toISOString();
    const outcomeAt = new Date(finalizedAtMs + 1).toISOString();
    const resultRevision = Math.max(1, Math.trunc(Number(result.stageResultRevision) || 0));
    const resultRevisionIdentity = resultRevision > 1
      ? `${result.sourceId}:result-revision:${resultRevision}`
      : result.sourceId;
    const stagePayload = this.localTournamentStagePayload(stages, result.subEventIndex);
    const commonRecord = {
      category: 'event' as const,
      readAtIso: null,
      actionPath: '/game',
      sourceType: 'event',
      sourceId: eventId
    };
    const manualRecipients = [...participants].filter(id => id !== actorId);
    const records: NotificationRecord[] = manualRecipients.map(recipientUserId => ({
      ...commonRecord,
      id: this.localNotificationId('event-stage-finalized', resultRevisionIdentity, recipientUserId),
      recipientUserId,
      kind: 'event-stage-finalized',
      title: `${stageTitle} finalized`,
      message: `${stageTitle} has been finalized.`,
      createdAtIso: closedAt,
      ...sender,
      payload: {
        ...stagePayload,
        eventId,
        eventTitle,
        eventScope: 'event-stage-participants',
        stageTitle,
        stageAction: result.action,
        notification_title_key: 'notification.event.stage.finalized.title',
        notification_message_key: 'notification.event.stage.finalized.message',
        notification_tone: 'info',
        ...(resultRevision > 1 ? { stageResultRevision: `${resultRevision}` } : {})
      }
    }));
    // Outcomes use this stage's roster, independent of later root-event membership changes.
    const groups = this.eventsRepository.querySubEventLeaderboard(result.sourceId, stageId)?.groups ?? [];
    const advancing = new Set(groups.flatMap(group => group.advancingMemberIds ?? [])
      .map(id => id?.trim()).filter(Boolean));
    const currentStagePayload = this.localTournamentSystemStagePayload(stages, result.subEventIndex);
    const outcomeRecord = (recipientUserId: string, won: boolean): NotificationRecord => ({
      ...commonRecord,
      id: (won ? this.localNotificationId('event-tournament-won', resultRevisionIdentity, recipientUserId) : this.localNotificationId('event-tournament-not-won', resultRevisionIdentity, recipientUserId)),
      recipientUserId,
      kind: (won ? 'event-tournament-won' : 'event-tournament-not-won'),
      title: (won ? 'Won the tournament' : 'Did not win the tournament'),
      message: (won ? `You won in ${stageTitle}.` : `You did not win in ${stageTitle}.`),
      createdAtIso: outcomeAt,
      senderUserId: null,
      senderName: 'MyScoutee System',
      senderAvatarUrl: '/media/public?key=images/system/tournament-room/v1/large.webp',
      payload: {
        ...currentStagePayload,
        eventId,
        eventTitle,
        eventScope: 'tournament-outcome',
        stageTitle,
        notification_title_key: (won ? 'notification.event.tournament.won.title' : 'notification.event.tournament.not-won.title'),
        notification_message_key: (won ? 'notification.event.tournament.won.message' : 'notification.event.tournament.not-won.message'),
        notification_tone: (won ? 'success' : 'warning'),
        tournamentComplete: 'true',
        ...(resultRevision > 1 ? { stageResultRevision: `${resultRevision}` } : {})
      }
    });
    if (!nextStage) {
      const winners = [...advancing].filter(id => participants.has(id));
      if (winners.length) {
        records.push(...winners.map(id => outcomeRecord(id, true)));
        participants.forEach(id => {
          if (!advancing.has(id)) records.push(outcomeRecord(id, false));
        });
      }
      this.appendNotificationsAndSyncCounts(records);
      return;
    }
    const nextStageTitle = nextStage.name?.trim() || 'the next stage';
    if (advancing.size) {
      const nextStagePayload = this.localTournamentSystemStagePayload(stages, result.subEventIndex + 1);
      records.push(...[...advancing].map(recipientUserId => ({
        ...commonRecord,
        id: this.localNotificationId('event-stage-advanced', resultRevisionIdentity, recipientUserId),
        recipientUserId,
        kind: 'event-stage-advanced',
        title: `Advanced to ${nextStageTitle}`,
        message: `You advanced from ${stageTitle} to ${nextStageTitle}.`,
        createdAtIso: outcomeAt,
        senderUserId: null,
        senderName: 'MyScoutee System',
        senderAvatarUrl: '/media/public?key=images/system/tournament-room/v1/large.webp',
        payload: {
          ...nextStagePayload,
          eventId,
          eventTitle,
          eventScope: 'tournament-advancement',
          stageTitle,
          nextStageTitle,
          notification_title_key: 'notification.event.stage.advanced.title',
          notification_message_key: 'notification.event.stage.advanced.message',
          notification_tone: 'success',
          ...(resultRevision > 1 ? { stageResultRevision: `${resultRevision}` } : {})
        }
      })));
    }
    const notAdvancingUserIds = new Set(groups.flatMap(group => group.members ?? [])
      .map(member => member?.id?.trim()).filter(id => id && !advancing.has(id)));
    if (notAdvancingUserIds.size) {
      records.push(...[...notAdvancingUserIds].map(recipientUserId => ({
        ...commonRecord,
        id: this.localNotificationId('event-stage-not-advanced', resultRevisionIdentity, recipientUserId),
        recipientUserId,
        kind: 'event-stage-not-advanced',
        title: `Did not advance from ${stageTitle}`,
        message: `You did not advance from ${stageTitle} to ${nextStageTitle}.`,
        createdAtIso: outcomeAt,
        senderUserId: null,
        senderName: 'MyScoutee System',
        senderAvatarUrl: '/media/public?key=images/system/tournament-room/v1/large.webp',
        payload: {
          ...currentStagePayload,
          eventId,
          eventTitle,
          eventScope: 'tournament-advancement',
          stageTitle,
          nextStageTitle,
          notification_title_key: 'notification.event.stage.not-advanced.title',
          notification_message_key: 'notification.event.stage.not-advanced.message',
          notification_tone: 'warning',
          ...(resultRevision > 1 ? { stageResultRevision: `${resultRevision}` } : {})
        }
      })));
    }
    this.appendNotificationsAndSyncCounts(records);
  }

  private appendLocalStageStatusNotifications(
    event: ActivityEventRecord, result: ActivityEventStageActionResultDTO, actorUserId: string
  ): void {
    const context = this.stageNotificationContext(event, result, actorUserId);
    if (!context) return;
    const { eventId, actorId, stages, stageTitle, eventTitle, sender, participants } = context;
    participants.delete(actorId);
    const started = result.action === 'start-tournament';
    const revision = Math.max(1, Math.trunc(Number(result.stageResultRevision) || 0));
    const identity = started ? result.sourceId : `${result.sourceId}:result-revision:${revision}`;
    const kind = started ? 'event-tournament-started' : 'event-stage-scores-under-review';
    const createdAtIso = new Date().toISOString();
    const stagePayload = started
      ? this.localTournamentSystemStagePayload(stages, result.subEventIndex)
      : this.localTournamentStagePayload(stages, result.subEventIndex);
    const records: NotificationRecord[] = [...participants].map(recipientUserId => ({
      id: this.localNotificationId(kind, identity, recipientUserId),
      recipientUserId,
      kind,
      category: 'event',
      title: started ? `${stageTitle} started` : `${stageTitle} scores under review`,
      message: started ? `${stageTitle} has started. Groups are ready.` : `${stageTitle} scores were reopened and are under review.`,
      createdAtIso,
      readAtIso: null,
      ...sender,
      actionPath: '/game',
      sourceType: 'event',
      sourceId: eventId,
      payload: {
        ...stagePayload,
        eventId,
        eventTitle,
        eventScope: started ? 'event-participants' : 'event-stage-participants',
        stageTitle,
        stageAction: result.action,
        notification_title_key: started ? 'notification.event.stage.started.title' : 'notification.event.stage.scores-under-review.title',
        notification_message_key: started ? 'notification.event.stage.started.message' : 'notification.event.stage.scores-under-review.message',
        ...(!started && { notification_tone: 'info' }),
        ...(!started && revision > 1 && { stageResultRevision: String(revision) })
      }
    }));
    this.appendNotificationsAndSyncCounts(records);
  }

  private localTournamentStagePayload(
    stages: readonly { id?: string | null }[],
    stageIndex: number
  ): Record<string, string> {
    const normalizedTotal = Math.max(1, stages.length);
    const normalizedIndex = Math.min(
      normalizedTotal,
      Math.max(1, Math.trunc(Number(stageIndex) || 0) + 1)
    );
    return {
      stageIndex: `${normalizedIndex}`,
      stageTotal: `${normalizedTotal}`
    };
  }

  private localTournamentSystemStagePayload(
    stages: readonly { id?: string | null }[],
    stageIndex: number
  ): Record<string, string> {
    return {
      ...this.localTournamentStagePayload(stages, stageIndex),
      notification_avatar_tone: 'stage',
      notification_avatar_icon: 'emoji_events'
    };
  }

  async querySubEventLeaderboard(eventId: string, subEventId: string): Promise<SubEventLeaderboardState | null> {
    const [, response] = await Promise.all([
      this.waitForRouteDelay(LocalEventsService.EVENTS_ROUTE),
      (async (): Promise<SubEventLeaderboardState | null> => {
        return this.eventsRepository.querySubEventLeaderboard(eventId, subEventId);
      })()
    ]);
    return response;
  }

  async queryTournamentGroups(query: EventTournamentGroupsQueryDTO): Promise<EventTournamentGroupsStateDTO | null> {
    const [, response] = await Promise.all([
      this.waitForRouteDelay(LocalEventsService.EVENTS_ROUTE),
      (async (): Promise<EventTournamentGroupsStateDTO | null> => {
        return this.eventsRepository.queryTournamentGroups(query);
      })()
    ]);
    return response;
  }

  async queryTournamentStageGroups(query: EventTournamentStageGroupsQueryDTO): Promise<EventTournamentGroupDTO[]> {
    const [, response] = await Promise.all([
      this.waitForRouteDelay(LocalEventsService.EVENTS_ROUTE),
      (async (): Promise<EventTournamentGroupDTO[]> => {
        return this.eventsRepository.queryTournamentStageGroups(query);
      })()
    ]);
    return response;
  }

  async queryTournamentStageSnapshot(
    query: EventTournamentStageGroupsQueryDTO
  ): Promise<EventTournamentStageSnapshotDTO> {
    const [, response] = await Promise.all([
      this.waitForRouteDelay(LocalEventsService.EVENTS_ROUTE),
      (async (): Promise<EventTournamentStageSnapshotDTO> => {
        return this.eventsRepository.queryTournamentStageSnapshot(query);
      })()
    ]);
    return response;
  }

  async queryMingleState(userId: string, eventId?: string | null, roundNumber?: number | null): Promise<MingleStateDTO | null> {
    const [, response] = await Promise.all([
      this.waitForRouteDelay(LocalEventsService.EVENTS_ROUTE),
      (async (): Promise<MingleStateDTO | null> => {
        const state = this.mingleRepository.query(userId, eventId, roundNumber);
        await this.mingleRepository.flushToIndexedDb();
        return state;
      })()
    ]);
    return response;
  }

  async applyMingleAction(eventId: string, actorUserId: string, action: string, expectedRevision?: number): Promise<MingleStateDTO | null> {
    return this.withRouteDelay(LocalEventsService.EVENTS_ROUTE, async (): Promise<MingleStateDTO | null> => {
      const state = this.mingleRepository.apply(eventId, actorUserId, action, expectedRevision);
      await this.mingleRepository.flushToIndexedDb();
      return state;
    });
  }

  async saveTournamentGroup(request: EventTournamentGroupUpsertRequestDTO): Promise<EventTournamentGroupsStateDTO | null> {
    return this.withRouteDelay(LocalEventsService.EVENTS_ROUTE, async (): Promise<EventTournamentGroupsStateDTO | null> => {
      const state = this.eventsRepository.saveTournamentGroup(request);
      await this.eventsRepository.flushToIndexedDb();
      return state;
    });
  }

  async deleteTournamentGroup(request: EventTournamentGroupDeleteRequestDTO): Promise<EventTournamentGroupsStateDTO | null> {
    return this.withRouteDelay(LocalEventsService.EVENTS_ROUTE, async (): Promise<EventTournamentGroupsStateDTO | null> => {
      const state = this.eventsRepository.deleteTournamentGroup(request);
      await this.eventsRepository.flushToIndexedDb();
      return state;
    });
  }

  async upsertSubEventLeaderboardEntry(request: SubEventLeaderboardEntryUpsertRequestDTO): Promise<SubEventLeaderboardState | null> {
    return this.withRouteDelay(LocalEventsService.EVENTS_ROUTE, async (): Promise<SubEventLeaderboardState | null> => {
      return this.eventsRepository.upsertSubEventLeaderboardEntry(request);
    });
  }

  async requestJoin(userId: string, sourceId: string, options: EventJoinOptions = {}): Promise<EventParticipationActionResultDTO | null> {
    return this.withRouteDelay(options.skipLocalRouteDelay === true ? null : LocalEventsService.EVENTS_ROUTE, async (): Promise<EventParticipationActionResultDTO | null> => {
      const normalizedUserId = userId.trim();
      const normalizedSourceId = sourceId.trim();
      if (!normalizedUserId || !normalizedSourceId) {
        return null;
      }
      const { beforeCounters, resolvingInvitation, eventBeforeJoin, alreadyAccepted, joinRequestAlreadyPending } = this.localJoinContext(normalizedUserId, normalizedSourceId);
      if (!alreadyAccepted && this.eventsRepository.isTournamentAdmissionLocked(normalizedSourceId)) {
        return this.closedTournamentJoinResult(eventBeforeJoin, normalizedUserId, normalizedSourceId, beforeCounters, options.slotSourceId, options.paymentSessionId);
      }
      let checkoutPayloadSaved = false;
      if (options.checkoutState) {
        if (options.basketItems?.length) {
          await this.saveCheckoutBasketRecord({
            userId: normalizedUserId,
            sourceId: normalizedSourceId,
            slotSourceId: options.slotSourceId ?? null,
            optionalSubEventIds: options.optionalSubEventIds ?? [],
            assetSelections: options.assetSelections ?? [],
            acceptedPolicyIds: options.acceptedPolicyIds ?? [],
            appliedPromoCodes: options.appliedPromoCodes ?? [],
            basketItems: options.basketItems,
            pricingSummaryRows: options.pricingSummaryRows ?? [],
            checkoutState: options.checkoutState,
            lineItems: options.lineItems ?? [],
            totalAmount: Number(options.totalAmount) || 0,
            currency: options.currency?.trim() || 'USD',
            pendingReason: options.pendingReason
          });
          checkoutPayloadSaved = true;
        }
        else {
          await this.updateCheckoutBasketStateRecord({
            userId: normalizedUserId,
            sourceId: normalizedSourceId,
            checkoutState: options.checkoutState,
            resultState: null,
            checkoutSessionId: options.paymentSessionId ?? null
          });
        }
      }
      const existingCheckoutMembership = checkoutPayloadSaved && !resolvingInvitation
        ? this.existingCheckoutMembershipRecord(normalizedUserId, normalizedSourceId, options.slotSourceId ?? null)
        : null;
      if (existingCheckoutMembership) {
        const result = this.withLocalEventFull(LocalEventParticipationActionMapper.toResult(existingCheckoutMembership, this.resolveDemoActivityUserId(normalizedUserId), options), normalizedUserId, normalizedSourceId);
        if (result.membershipStatus === 'accepted' && options.checkoutState) {
          await this.updateCheckoutBasketStateRecord({
            userId: normalizedUserId,
            sourceId: normalizedSourceId,
            checkoutState: options.checkoutState,
            resultState: 'succeeded',
            checkoutSessionId: options.paymentSessionId ?? null
          });
        }
        const resultWithCounterDelta = await this.withLocalMutationCounterDelta(result, normalizedUserId, beforeCounters);
        await this.eventsRepository.flushToIndexedDb();
        return resultWithCounterDelta;
      }
      const record = this.eventsRepository.requestJoin(normalizedUserId, normalizedSourceId, options.slotSourceId ?? null, options.bookingConfirmed === true && options.pendingReason !== 'approval' && options.pendingReason !== 'waitlist', options.pendingReason === 'waitlist', options.pendingReason === 'approval');
      const result = record
        ? this.withLocalEventFull(LocalEventParticipationActionMapper.toResult(record, this.resolveDemoActivityUserId(normalizedUserId), options), normalizedUserId, normalizedSourceId)
        : null;
      if (result?.membershipStatus === 'accepted' && record) {
        this.assetTicketsRepository.synchronizeForMemberChange(record.id, normalizedUserId);
      }
      if (result?.membershipStatus === 'accepted' && options.checkoutState) {
        await this.updateCheckoutBasketStateRecord({
          userId: normalizedUserId,
          sourceId: normalizedSourceId,
          checkoutState: options.checkoutState,
          resultState: 'succeeded',
          checkoutSessionId: options.paymentSessionId ?? null
        });
      }
      return this.finishLocalJoin(normalizedUserId, normalizedSourceId, beforeCounters, resolvingInvitation, alreadyAccepted, joinRequestAlreadyPending, record, result);
    });
  }

  private withLocalEventFull(
    result: EventParticipationActionResultDTO,
    userId: string,
    sourceId: string
  ): EventParticipationActionResultDTO {
    const eventRecord = this.eventsRepository.queryEventRecordById(userId, sourceId);
    return eventRecord
      ? { ...result, full: eventRecord.full === true }
      : result;
  }

  private isEventInvitation(userId: string, sourceId: string): boolean {
    const normalizedUserId = userId.trim();
    const normalizedSourceId = sourceId.trim();
    return !!normalizedUserId
      && !!normalizedSourceId
      && this.eventsRepository.queryInvitationItemsByUser(normalizedUserId, normalizedSourceId).length > 0;
  }

  private markEventInvitationNotificationRead(userId: string, sourceId: string): void {
    const changed = this.notificationsRepository.markUnreadBySource(
      userId,
      'event-invite',
      'event',
      sourceId
    );
    if (changed > 0) {
      this.usersService.syncRealtimeNotificationCount(
        userId,
        this.notificationsRepository.unreadCount(userId)
      );
    }
  }

  private existingCheckoutMembershipRecord(
    userId: string,
    sourceId: string,
    slotSourceId: string | null,
    acceptedOnly = false
  ): ActivityEventRecord | null {
    const membership = (id: string) => {
      const record = this.eventsRepository.queryEventRecordById(userId, id);
      if (record?.acceptedMemberUserIds?.some(member => member.trim() === userId)) return record;
      if (!acceptedOnly && (record?.pendingMemberUserIds?.some(member => member.trim() === userId)
        || record?.pendingRequestMemberUserIds?.some(member => member.trim() === userId))) return record;
      return null;
    };
    const slot = slotSourceId?.trim();
    return (slot && slot !== sourceId ? membership(slot) : null) ?? membership(sourceId);
  }

  async leaveEvent(
    userId: string,
    sourceId: string,
    options: EventMembershipRemovalOptions = {}
  ): Promise<EventParticipationActionResultDTO | null> {
    const [, response] = await Promise.all([
      this.waitForRouteDelay(LocalEventsService.EVENTS_ROUTE),
      this.leaveWithinRequest(userId, sourceId, options)
    ]);
    return response;
  }

  /** Undelayed owner operation for an aggregate local request. */
  async leaveWithinRequest(
    userId: string,
    sourceId: string,
    options: EventMembershipRemovalOptions = {}
  ): Promise<EventParticipationActionResultDTO | null> {
    const normalizedUserId = userId.trim();
    const normalizedSourceId = sourceId.trim();
    if (!normalizedUserId || !normalizedSourceId) {
      return null;
    }
    const beforeCounters = this.localEventCounterSnapshot(normalizedUserId);
    const resolvingInvitation = this.isEventInvitation(normalizedUserId, normalizedSourceId);
    const eventBeforeLeave = this.eventsRepository.queryEventRecordById(normalizedUserId, normalizedSourceId);
    const cancellingJoinRequest = [
      ...(eventBeforeLeave?.pendingMemberUserIds ?? []),
      ...(eventBeforeLeave?.pendingRequestMemberUserIds ?? [])
    ].some(memberUserId => memberUserId.trim() === normalizedUserId);
    if (options.checkoutState) {
      await this.updateCheckoutBasketStateRecord({
        userId: normalizedUserId,
        sourceId: normalizedSourceId,
        checkoutState: options.checkoutState,
        resultState: options.checkoutResultState ?? null,
        checkoutSessionId: options.checkoutSessionId ?? null
      });
    }
    const removal = this.eventsRepository.leaveEvent(userId, sourceId, {
      slotSourceId: options.slotSourceId ?? null,
      removeMembershipOnly: options.removeMembershipOnly === true
    });
    const record = removal?.record ?? null;
    if (removal && record && options.removeMembershipOnly && eventBeforeLeave?.acceptedMemberUserIds?.includes(normalizedUserId)
      && !record.acceptedMemberUserIds?.includes(normalizedUserId) && !record.adminIds?.includes(normalizedUserId)) {
      const now = new Date().toISOString();
      for (const owner of removal.childRooms) {
        this.chatsRepository.leaveActivityRoom(owner, normalizedUserId, now);
      }
      for (const room of removal.rooms) {
        this.chatsRepository.syncExistingEventChat(room);
        this.chatsRepository.appendEventSystemMessage(
          room.id, normalizedUserId, 'was removed from the tournament group.', 'member-removed', now
        );
      }
      this.chatsRepository.syncExistingEventChat(record);
      this.chatsRepository.appendEventSystemMessage(
        record.id, normalizedUserId, 'left the event.', 'member-left', now
      );
    }
    const eventAfterLeave = this.eventsRepository.queryEventRecordById(normalizedUserId, normalizedSourceId);
    this.appendWatchlistAvailabilityNotifications(eventBeforeLeave, eventAfterLeave);
    if (resolvingInvitation && record) {
      this.markEventInvitationNotificationRead(normalizedUserId, normalizedSourceId);
    }
    if (record && cancellingJoinRequest && eventBeforeLeave) {
      this.appendJoinRequestAdminNotifications(eventBeforeLeave, normalizedUserId, true);
    }
    const result = await this.withLocalMutationCounterDelta(
      record ? this.leftEventResult(record) : null,
      normalizedUserId,
      beforeCounters
    );
    if (result && options.removeMembershipOnly) {
      const activities = this.usersRepository.queryUserById(normalizedUserId)?.activities;
      if (activities) {
        result.chats = activities.chats;
        result.chatCounters = workspaceChatCounters(activities.chat);
      }
    }
    await this.eventsRepository.flushToIndexedDb();

    return result;
  }

  private leftEventResult(record: ActivityEventRecord): EventParticipationActionResultDTO {
    const acceptedMembers = Math.max(0, Math.trunc(Number(record.acceptedMembers) || 0));
    const pendingMembers = Math.max(0, Math.trunc(Number(record.pendingMembers) || 0));
    const capacityTotal = Math.max(acceptedMembers, Math.trunc(Number(record.capacityTotal) || 0));
    return {
      sourceId: record.id,
      slotSourceId: null,
      action: 'leave',
      membershipStatus: 'trashed',
      pendingReason: null,
      acceptedMembers,
      pendingMembers,
      capacityTotal,
      full: record.full === true || (capacityTotal > 0 && acceptedMembers >= capacityTotal),
      paymentSessionId: null
    };
  }

  private toCheckoutSlot(
    record: ActivityEventRecord,
    slot: EventSlotOccurrenceDTO,
    reservedCount: number,
    bookedByViewer: boolean,
    prepared: ReturnType<typeof PricingBuilder.prepareEventPricing>
  ): EventCheckoutSlot {
    const pricing = this.resolveCheckoutSlotPricing(record, slot, prepared);
    const capacityTotal = Math.max(0, Math.trunc(Number(slot.capacityTotal) || 0));
    const acceptedMembers = Math.max(0, Math.trunc(Number(slot.acceptedMembers) || 0));
    const pendingMembers = Math.max(0, Math.trunc(Number(slot.pendingMembers) || 0));
    const activeReservations = Math.max(0, Math.trunc(Number(reservedCount) || 0));
    return {
      id: slot.id,
      parentEventId: slot.parentEventId || record.id,
      slotSourceId: slot.id,
      slotTemplateId: slot.slotTemplateId ?? null,
      title: slot.title || record.title,
      timeframe: slot.timeframe || this.formatCheckoutSlotTimeframe(slot),
      startAtIso: slot.startAtIso,
      endAtIso: slot.endAtIso,
      capacityTotal,
      acceptedMembers,
      pendingMembers,
      availableSlots: Math.max(0, capacityTotal - acceptedMembers - pendingMembers - activeReservations),
      bookedByViewer,
      amount: pricing.amount,
      currency: pricing.currency,
      pricingSummaryRows: pricing.rows
    };
  }

  private checkoutSlotFromBasketItem(
    record: ActivityEventRecord,
    item: EventCheckoutBasketItem,
    slotId: string
  ): EventCheckoutSlot {
    const selectedDateKey = item.selectedDateKey?.trim() || '';
    const quantity = item.quantity;
    return {
      id: slotId,
      parentEventId: record.id,
      slotSourceId: slotId,
      slotTemplateId: item.slotTemplateId ?? null,
      title: record.title,
      timeframe: item.detail || record.timeframe || 'Selected slot',
      startAtIso: selectedDateKey ? `${selectedDateKey}T00:00:00.000Z` : record.startAtIso,
      endAtIso: selectedDateKey ? `${selectedDateKey}T23:59:59.000Z` : record.endAtIso,
      capacityTotal: quantity,
      acceptedMembers: 0,
      pendingMembers: 0,
      availableSlots: quantity,
      bookedByViewer: item.resultState === 'succeeded',
      amount: Math.max(0, Number(item.amount) || 0),
      currency: item.currency,
      pricingSummaryRows: item.pricingSummaryRows
    };
  }

  private checkoutReservationCounts(items: readonly Pick<EventCheckoutBasketItem,
    'kind' | 'slotSourceId' | 'subEventId' | 'quantity'>[]) {
    const slotReservations = new Map<string, number>();
    const optionalReservations = new Map<string, number>();
    items.forEach(item => {
      const event = item.kind === 'event';
      const key = event ? item.slotSourceId?.trim() : item.kind === 'sub_event' ? item.subEventId?.trim() : null;
      if (!key) return;
      const counts = event ? slotReservations : optionalReservations;
      counts.set(key, (counts.get(key) ?? 0) + Math.max(1, Math.trunc(Number(item.quantity) || 1)));
    });
    return { slotReservations, optionalReservations };
  }

  private isActiveCheckoutItem(item: EventCheckoutBasketItem): boolean {
    return item.resultState !== 'deleted' && LocalEventCheckoutBasketsMapper.isActiveStatus(item.status);
  }

  private checkoutOptionalSubEvents(
    record: ActivityEventRecord,
    reservedCounts: ReadonlyMap<string, number>
  ): EventCheckoutOptionalSubEvent[] {
    if (record.subEventsEnabled === false) {
      return [];
    }
    const definitionsById = new Map<string, SubEventDefinitionDTO>();
    this.visitSubEventDefinitions(record, (id, item) => {
      if (item && !definitionsById.has(id)) definitionsById.set(id, { ...item, id });
    });
    return [...definitionsById.values()]
      .filter(item => item.optional === true)
      .map(item => this.toCheckoutOptionalSubEvent(item, reservedCounts.get(item.id) ?? 0));
  }

  private toCheckoutOptionalSubEvent(
    definition: SubEventDefinitionDTO,
    reservedCount: number
  ): EventCheckoutOptionalSubEvent {
    const pricing = this.resolveCheckoutOptionalSubEventPricing(definition);
    const capacityTotal = Math.max(0, Math.trunc(Number(definition.capacityMax) || 0));
    const normalizedReservedCount = Math.max(0, Math.trunc(Number(reservedCount) || 0));
    return {
      id: definition.id,
      name: definition.name || definition.id,
      description: definition.description || null,
      startAt: null,
      endAt: null,
      capacityTotal,
      reservedCount: normalizedReservedCount,
      availableCount: Math.max(0, capacityTotal - normalizedReservedCount),
      amount: pricing.amount,
      currency: pricing.currency,
      pricingSummaryRows: pricing.rows
    };
  }

  private checkoutSlotDays(slots: readonly EventCheckoutSlot[]): EventCheckoutSlotDay[] {
    const grouped = new Map<string, EventCheckoutSlotDay>();
    for (const slot of slots) {
      const dateKey = this.checkoutDateKey(slot.startAtIso);
      if (!dateKey) {
        continue;
      }
      let day = grouped.get(dateKey);
      if (!day) {
        day = { dateKey, slotCount: 0, availableSlots: 0, bookedByViewer: false, lowestAmount: 0, currency: slot.currency };
        grouped.set(dateKey, day);
      }
      if (slot.availableSlots > 0) {
        const amount = Math.max(0, slot.amount);
        day.lowestAmount = day.availableSlots ? Math.min(day.lowestAmount, amount) : amount;
      }
      day.availableSlots += slot.availableSlots;
      day.slotCount++;
      day.bookedByViewer ||= slot.bookedByViewer === true;
      day.currency = slot.currency;
    }
    return [...grouped.values()];
  }

  prepareCheckoutSlotPricing(record: Pick<ActivityEventRecord, 'pricing' | 'slotTemplates'>) {
    return PricingBuilder.prepareEventPricing(record.pricing,
      PricingBuilder.slotCatalogFromEventSlotTemplates(record.slotTemplates ?? []));
  }

  resolveCheckoutSlotPricing(
    record: Pick<ActivityEventRecord, 'pricing' | 'slotTemplates'>,
    slot: EventSlotOccurrenceDTO,
    prepared = this.prepareCheckoutSlotPricing(record)
  ) {
    const quote = PricingBuilder.eventSlotPrice(prepared, slot.slotTemplateId ?? null, slot.startAtIso, slot);
    const { enabled, minPrice, maxPrice } = prepared.normalized;
    if (!enabled) return quote;
    if (minPrice !== null) quote.amount = Math.max(minPrice, quote.amount);
    if (maxPrice !== null) quote.amount = Math.min(maxPrice, quote.amount);
    quote.amount = PricingBuilder.roundMoney(quote.amount);
    return quote;
  }

  private resolveCheckoutOptionalSubEventPricing(
    definition: SubEventDefinitionDTO
  ): { amount: number; currency: string; rows: EventCheckoutPricingSummaryRow[] } {
    const normalized = PricingBuilder.compactPricingConfig(definition.pricing, {
      context: 'subevent',
      allowSlotFeatures: false
    });
    const currency = normalized.currency;
    if (!normalized.enabled) {
      return { amount: 0, currency, rows: [] };
    }
    const amount = Math.max(0, Number(normalized.basePrice) || 0);
    return {
      amount,
      currency,
      rows: [{
        key: `subevent:${definition.id}:base`,
        label: definition.name || 'Optional sub event',
        detail: null,
        amount,
        currency,
        multiplier: 1
      }]
    };
  }

  private invalidPromoCodeValidationResult(code: string): EventCheckoutPromoCodeValidationResult {
    return {
      valid: false,
      code,
      promoCode: null,
      effect: null,
      messageKey: EVENT_CHECKOUT_PROMO_CODE_INVALID_MESSAGE_KEY,
      message: null
    };
  }

  private checkoutOccurrences(
    slots: readonly EventSlotOccurrenceDTO[], query: EventCheckoutSlotsQuery, direction: number
  ): EventSlotOccurrenceDTO[] {
    const from = this.dateOnlyMs((query.rangeStart || query.anchorDate || '').slice(0, 10));
    const to = this.dateOnlyMs((query.rangeEnd || '').slice(0, 10));
    const upcoming = from === to && query.view === 'day' && direction > 0;
    const now = Date.now();
    const matches: Array<{ slot: EventSlotOccurrenceDTO; start: number }> = [];
    slots.forEach(slot => {
      const end = this.sortableDateMs(slot.endAtIso || slot.startAtIso);
      if (!end || (end <= now) !== (direction < 0)) return;
      const start = this.sortableDateMs(slot.startAtIso);
      if (query.view !== 'basket' && ((from && end < from) || (to && !upcoming && start >= to + 86_400_000))) return;
      matches.push({ slot, start });
    });
    return matches.sort((a, b) => direction * (a.start - b.start)).map(entry => entry.slot);
  }

  private checkoutBasketSlots(
    record: ActivityEventRecord, items: readonly EventCheckoutBasketItem[], slots: readonly EventCheckoutSlot[], direction: number
  ): EventCheckoutSlot[] {
    if (!items.length) return [];
    const byId = new Map(slots.map(slot => [slot.id, slot]));
    const matches: Array<{ slot: EventCheckoutSlot; start: number }> = [];
    items.forEach(item => {
      const id = item.slotSourceId?.trim();
      if (!id || item.kind !== 'event' || !this.isActiveCheckoutItem(item)) return;
      const slot = item.resultState === 'succeeded' ? undefined : byId.get(id);
      const row = slot ?? this.checkoutSlotFromBasketItem(record, item, id);
      matches.push({ slot: row, start: this.sortableDateMs(row.startAtIso) });
    });
    return matches.sort((a, b) => direction * (a.start - b.start)).map(entry => entry.slot);
  }

  private checkoutCursorOffset(cursor: string | null | undefined): number {
    return Math.max(0, Math.trunc(Number(cursor) || 0));
  }

  private checkoutDateKey(value: string | null | undefined): string {
    const ms = this.sortableDateMs(value);
    return ms ? new Date(ms).toISOString().slice(0, 10) : '';
  }

  private dateOnlyMs(value: string): number {
    if (!value) {
      return 0;
    }
    const ms = Date.parse(`${value}T00:00:00.000Z`);
    return Number.isFinite(ms) ? ms : 0;
  }

  private sortableDateMs(value: string | null | undefined): number {
    const ms = Date.parse(`${value ?? ''}`.trim());
    return Number.isFinite(ms) ? ms : 0;
  }

  private formatCheckoutSlotTimeframe(slot: EventSlotOccurrenceDTO): string {
    const start = this.sortableDateMs(slot.startAtIso);
    const end = this.sortableDateMs(slot.endAtIso);
    if (!start || !end) {
      return slot.timeframe || '';
    }
    const from = new Date(start);
    return `${from.toLocaleDateString('en-US')} · ${UiDateUtils.clockTimeLabel(from)} - ${UiDateUtils.clockTimeLabel(new Date(end))}`;
  }

  private localEventCounterSnapshot(userId: string): LocalEventCounterSnapshot {
    return this.eventsRepository.queryUserEventCounterSnapshot(userId);
  }

  private localEventStatus(record: ActivityEventRecord | null | undefined): string {
    return `${record?.status ?? ''}`.trim().toUpperCase();
  }

  private appendEventLifecycleNotifications(
    actorUserId: string,
    sourceId: string,
    event: ActivityEventRecord,
    kind: string,
    title: string,
    message: string,
    tone: 'info' | 'success' | 'warning',
    messageKey: string | null = null,
    invitationOnly = false
  ): void {
    const actorId = actorUserId.trim();
    const pending = event.pendingMemberUserIds ?? [];
    const invited = event.invitedMemberUserIds ?? [];
    const recipients = new Set<string>();
    if (invitationOnly) {
      const pendingIds = new Set(pending.map(id => id.trim()));
      invited.forEach(id => {
        const userId = id.trim();
        if (pendingIds.has(userId)) recipients.add(userId);
      });
    } else {
      const add = (id: string) => recipients.add(id.trim());
      event.acceptedMemberUserIds?.forEach(add);
      pending.forEach(add);
      invited.forEach(add);
    }
    recipients.delete('');
    recipients.delete(actorId);
    const actor = this.usersRepository.queryUserById(actorId);
    const createdAtIso = new Date().toISOString();
    const records: NotificationRecord[] = [...recipients].map(recipientUserId => ({
      id: this.localNotificationId(kind, sourceId, recipientUserId),
      recipientUserId,
      kind,
      category: 'event',
      title,
      message,
      createdAtIso,
      readAtIso: null,
      senderUserId: actorId || null,
      senderName: actor?.name ?? null,
      senderAvatarUrl: actor?.images?.[0] ?? null,
      actionPath: '/game',
      sourceType: 'event',
      sourceId,
      payload: {
        eventId: sourceId,
        eventScope: invitationOnly ? 'invitations' : 'lifecycle',
        notification_tone: tone,
        ...(messageKey ? { notification_message_key: messageKey } : {})
      }
    }));
    this.notificationsRepository.append(records);
  }

  private appendWatchlistAvailabilityNotifications(
    before: ActivityEventRecord | null,
    after: ActivityEventRecord | null
  ): void {
    const watchers = after?.watchingUserIds ?? before?.watchingUserIds;
    if (!before || !after || !watchers?.length || this.eventAvailableCapacity(after) <= this.eventAvailableCapacity(before)) {
      return;
    }
    const eventId = after.id?.trim() ?? before.id?.trim();
    if (!eventId) {
      return;
    }
    const eventTitle = (after.title ?? before.title)?.trim() || eventId;
    const createdAtIso = new Date().toISOString();
    const recipientUserIds = this.localWatchers(after, watchers, after.creatorUserId);
    if (!recipientUserIds.length) return;
    const records: NotificationRecord[] = recipientUserIds.map(recipientUserId => ({
      id: this.localNotificationId('event-watchlist-available', eventId, recipientUserId),
      recipientUserId,
      kind: 'event-watchlist-available',
      category: 'event',
      title: eventTitle,
      message: 'A new spot is available. Open the event to book it.',
      createdAtIso,
      readAtIso: null,
      senderUserId: null,
      senderName: null,
      senderAvatarUrl: null,
      actionPath: '/game',
      sourceType: 'event',
      sourceId: eventId,
      payload: {
        eventId,
        eventTitle,
        eventScope: 'watchlist',
        notification_title_key: 'notification.event.watchlist.available.title',
        notification_message_key: 'notification.event.watchlist.available.message',
        notification_tone: 'success',
        notification_avatar_icon: 'visibility'
      }
    }));
    this.notificationsRepository.append(records);
  }

  private appendWatchlistDefinitionUpdateNotifications(
    actorUserId: string,
    before: ActivityEventRecord | null,
    after: ActivityEventRecord
  ): void {
    if (!before || !after.watchingUserIds?.length) {
      return;
    }
    const reasons: string[] = [];
    if (`${before.title ?? ''}`.trim() !== `${after.title ?? ''}`.trim()
        || `${before.location ?? ''}`.trim() !== `${after.location ?? ''}`.trim()) {
      reasons.push('details');
    }
    if (`${before.startAtIso ?? ''}`.trim() !== `${after.startAtIso ?? ''}`.trim()
        || `${before.endAtIso ?? ''}`.trim() !== `${after.endAtIso ?? ''}`.trim()
        || `${before.timeframe ?? ''}`.trim() !== `${after.timeframe ?? ''}`.trim()
        || `${before.frequency ?? ''}`.trim() !== `${after.frequency ?? ''}`.trim()) {
      reasons.push('schedule');
    }
    if (JSON.stringify(before.subEventDefinitions ?? []) !== JSON.stringify(after.subEventDefinitions ?? [])
        || JSON.stringify(before.slotTemplates ?? []) !== JSON.stringify(after.slotTemplates ?? [])
        || before.slotsEnabled !== after.slotsEnabled
        || before.subEventsEnabled !== after.subEventsEnabled) {
      reasons.push('sub-events');
    }
    if (reasons.length === 0) {
      return;
    }
    this.appendWatchlistUpdateNotifications(actorUserId, after, reasons);
  }

  private localWatchers(
    event: ActivityEventRecord,
    watchers: readonly string[],
    excludedUserId: string,
    excludePending = false
  ): string[] {
    const recipients = new Set(watchers.map(id => id?.trim()).filter(Boolean));
    recipients.delete(excludedUserId.trim());
    const exclude = (id: string) => recipients.delete(id?.trim());
    event.acceptedMemberUserIds?.forEach(exclude);
    if (excludePending) {
      event.pendingMemberUserIds?.forEach(exclude);
      event.invitedMemberUserIds?.forEach(exclude);
      event.pendingRequestMemberUserIds?.forEach(exclude);
    }
    return [...recipients].filter(id => this.localEventIsVisibleToWatcher(event, id));
  }

  private appendWatchlistUpdateNotifications(
    actorUserId: string,
    event: ActivityEventRecord,
    reasons: string[]
  ): void {
    if (!event.watchingUserIds?.length) return;
    const actorId = actorUserId.trim();
    const recipientUserIds = this.localWatchers(event, event.watchingUserIds, actorId, true);
    if (recipientUserIds.length === 0) {
      return;
    }
    const createdAtIso = new Date().toISOString();
    const republished = reasons.includes('modified');
    const message = republished
      ? 'notification.event.available.again.message'
      : reasons.includes('schedule')
        ? 'The event schedule changed. Open the event for details.'
        : reasons.includes('sub-events')
          ? 'The event program changed. Open the event for details.'
          : 'The event was updated. Open the event for details.';
    const kind = republished ? 'event-modified' : 'event-details-changed';
    this.notificationsRepository.append(recipientUserIds.map(recipientUserId => ({
      id: this.localNotificationId(kind, event.id, recipientUserId),
      recipientUserId,
      kind,
      category: 'event',
      title: event.title,
      message,
      createdAtIso,
      readAtIso: null,
      senderUserId: actorId || null,
      senderName: null,
      senderAvatarUrl: null,
      actionPath: '/game',
      sourceType: 'event',
      sourceId: event.id,
      payload: {
        eventId: event.id,
        eventTitle: event.title,
        eventScope: 'watchlist',
        changeReasons: reasons.join(','),
        notification_tone: republished ? 'success' : 'info',
        notification_avatar_icon: 'visibility',
        notification_recipient_scope: 'event-watchers',
        ...(republished ? { notification_message_key: 'notification.event.available.again.message' } : {})
      }
    })));
  }

  private localEventIsVisibleToWatcher(event: ActivityEventRecord, watcherUserId: string): boolean {
    if (this.localEventStatus(event) !== 'A'
        || event.visibility === 'Invitation only') {
      return false;
    }
    return event.visibility !== 'Friends only'
      || UserProfileState.isFriendOfActiveUser(event.creatorUserId, watcherUserId);
  }

  private eventAvailableCapacity(event: ActivityEventRecord): number {
    if (event.slotsEnabled === true) {
      return (event.upcomingSlots ?? []).reduce((total, slot) => {
        const capacity = Math.max(0, Math.trunc(Number(slot.capacityTotal) || 0));
        const accepted = Math.max(0, Math.trunc(Number(slot.acceptedMembers) || 0));
        return total + (capacity > 0 ? Math.max(0, capacity - accepted) : 0);
      }, 0);
    }
    if (event.full === true) {
      return 0;
    }
    const capacity = Math.max(0, Math.trunc(Number(event.capacityTotal) || 0));
    const accepted = Math.max(0, Math.trunc(Number(event.acceptedMembers) || 0));
    return capacity > 0 ? Math.max(0, capacity - accepted) : 0;
  }

  private appendMemberJoinedNotifications(event: ActivityEventRecord, joinedUserId: string): void {
    const context = this.memberNotificationContext(event, joinedUserId, 'members');
    if (!context) return;
    const { memberUserId, eventId, member, memberName, eventTitle, recipientUserIds } = context;
    const createdAtIso = new Date().toISOString();
    const occurrenceId = secureRandomUuid();
    const records: NotificationRecord[] = recipientUserIds.map(recipientUserId => ({
      id: `event-member-joined:${eventId}:${memberUserId}:${occurrenceId}:${recipientUserId}`,
      recipientUserId,
      kind: 'event-member-joined',
      category: 'event',
      title: eventTitle,
      message: `${memberName} joined ${eventTitle}.`,
      createdAtIso,
      readAtIso: null,
      senderUserId: memberUserId,
      senderName: memberName,
      senderAvatarUrl: member?.images?.[0] ?? null,
      actionPath: '/game',
      sourceType: 'event',
      sourceId: eventId,
      payload: {
        eventId,
        eventTitle,
        eventScope: 'members',
        memberUserId,
        memberName,
        membershipAction: 'joined',
        joinedAtIso: createdAtIso,
        joinOccurrenceId: occurrenceId,
        notification_tone: 'accent'
      }
    }));
    this.notificationsRepository.append(records);
  }

  private appendInvitationAcceptedNotifications(event: ActivityEventRecord, acceptedUserId: string): void {
    const context = this.memberNotificationContext(event, acceptedUserId, 'invitees');
    if (!context) return;
    const { memberUserId, eventId, member, memberName, eventTitle, recipientUserIds } = context;
    const createdAtIso = new Date().toISOString();
    const records: NotificationRecord[] = recipientUserIds.map(recipientUserId => ({
      id: this.localNotificationId('event-invitation-accepted', eventId, recipientUserId),
      recipientUserId,
      kind: 'event-invitation-accepted',
      category: 'event',
      title: 'Event invitation accepted',
      message: `${memberName} accepted the invitation to ${eventTitle}.`,
      createdAtIso,
      readAtIso: null,
      senderUserId: memberUserId,
      senderName: memberName,
      senderAvatarUrl: member?.images?.[0] ?? null,
      actionPath: '/game',
      sourceType: 'event',
      sourceId: eventId,
      payload: {
        eventId,
        eventTitle,
        eventScope: 'members',
        memberUserId,
        memberName,
        membershipAction: 'accepted',
        acceptedAtIso: createdAtIso,
        notification_tone: 'accent'
      }
    }));
    this.notificationsRepository.append(records);
  }

  private appendJoinRequestAdminNotifications(
    event: ActivityEventRecord,
    memberUserId: string,
    cancelled: boolean
  ): void {
    const context = this.memberNotificationContext(event, memberUserId, 'admins');
    if (!context) return;
    const { memberUserId: normalizedMemberUserId, eventId, member, memberName, eventTitle, recipientUserIds } = context;
    const createdAtIso = new Date().toISOString();
    const kind = cancelled
      ? 'event-admin-join-request-cancelled'
      : 'event-admin-join-request';
    const action = cancelled ? 'cancelled' : 'requested';
    const tone = cancelled ? 'warning' : 'accent';
    const messageKey = cancelled
      ? 'notification.event.join.cancelled.message'
      : 'notification.event.join.requested.message';
    const badgeKey = cancelled
      ? 'notification.event.join.cancelled.badge'
      : 'notification.event.join.pending.badge';
    const badgeFallback = cancelled ? 'Cancelled' : 'Pending';
    const records: NotificationRecord[] = recipientUserIds.map(recipientUserId => ({
      id: this.localNotificationId(kind, eventId, recipientUserId),
      recipientUserId,
      kind,
      category: 'event-admin',
      title: eventTitle,
      message: cancelled ? 'Join request cancelled.' : 'Join request received.',
      createdAtIso,
      readAtIso: null,
      senderUserId: normalizedMemberUserId,
      senderName: memberName,
      senderAvatarUrl: member?.images?.[0] ?? null,
      actionPath: '/game',
      sourceType: 'event',
      sourceId: eventId,
      payload: {
        eventId,
        eventTitle,
        eventScope: 'members',
        memberUserId: normalizedMemberUserId,
        memberName,
        membershipAction: action,
        notification_tone: tone,
        notification_message_key: messageKey,
        notification_status_badge_key: badgeKey,
        notification_status_badge_fallback: badgeFallback,
        notification_status_badge_tone: tone,
        [cancelled ? 'cancelledAtIso' : 'requestedAtIso']: createdAtIso
      }
    }));
    this.notificationsRepository.append(records);
  }

  private localNotificationId(kind: string, sourceId: string, recipientUserId: string): string {
    const occurrenceId = secureRandomUuid();
    return `${kind}:${sourceId}:${recipientUserId}:${occurrenceId}`;
  }

  private async withLocalMutationCounterDelta(
    result: EventParticipationActionResultDTO | null,
    userId: string,
    beforeCounters: LocalEventCounterSnapshot
  ): Promise<EventParticipationActionResultDTO | null> {
    if (!result) {
      return null;
    }
    const eventDelta = this.localEventCounterDelta(beforeCounters, this.localEventCounterSnapshot(userId));
    if (eventDelta) {
      await this.usersService.patchUserActivityCounterDeltas(userId, eventDelta);
    }
    return { ...result, counterDelta: eventDelta };
  }

  private localEventCounterDelta(
    before: LocalEventCounterSnapshot,
    after: LocalEventCounterSnapshot
  ): UserMenuCounterDeltasDto | null {
    const delta: UserMenuCounterDeltasDto = {};
    for (const key of ['events', 'invitations', 'hosting'] as const) {
      const value = Math.sign(after[key] - before[key]);
      if (value !== 0) {
        delta[key] = value;
      }
    }
    const event = this.localNestedCounterDelta(before.event, after.event, [
      'all', 'active', 'pending', 'invitations', 'hosting', 'drafts', 'watchlist', 'trash'
    ]);
    if (event) {
      delta.event = event;
    }
    return Object.keys(delta).length > 0 ? delta : null;
  }

  private localNestedCounterDelta(
    before: object | null | undefined,
    after: object | null | undefined,
    keys: readonly string[]
  ): Record<string, number> | null {
    const beforeValues = before as Partial<Record<string, unknown>> | null | undefined;
    const afterValues = after as Partial<Record<string, unknown>> | null | undefined;
    const delta: Record<string, number> = {};
    for (const key of keys) {
      const value = this.localCounterDirection(beforeValues?.[key], afterValues?.[key]);
      if (value !== 0) {
        delta[key] = value;
      }
    }
    return Object.keys(delta).length > 0 ? delta : null;
  }

  private localCounterValue(value: unknown): number {
    return Math.max(0, Math.trunc(Number(value) || 0));
  }

  private localCounterDirection(before: unknown, after: unknown): -1 | 0 | 1 {
    return Math.sign(this.localCounterValue(after) - this.localCounterValue(before)) as -1 | 0 | 1;
  }

  private localLifecycleResult(
    sourceId: string,
    action: string,
    record: ActivityEventRecord | null,
    changed: boolean
  ): EventParticipationActionResultDTO {
    const acceptedMembers = this.localCounterValue(record?.acceptedMembers);
    const pendingMembers = this.localCounterValue(record?.pendingMembers);
    const capacityTotal = Math.max(acceptedMembers, this.localCounterValue(record?.capacityTotal));
    return {
      sourceId: sourceId.trim(),
      slotSourceId: null,
      action,
      membershipStatus: record ? this.localEventStatus(record).toLowerCase() : 'unchanged',
      pendingReason: null,
      acceptedMembers,
      pendingMembers,
      capacityTotal,
      full: record?.full === true || (capacityTotal > 0 && acceptedMembers >= capacityTotal),
      paymentSessionId: null,
      changed,
      reason: record ? null : 'event-unavailable'
    };
  }

  async authorizeCheckout(request: EventCheckoutRequest): Promise<EventCheckoutSession | null> {
    return this.withRouteDelay(LocalEventsService.EVENTS_CHECKOUT_ROUTE, async (): Promise<EventCheckoutSession | null> => {
      if (this.eventsRepository.peekKnownItemById(request.userId, request.sourceId)?.cancelled) throw new Error('event.cancelled');
      const session: EventCheckoutSession = {
        id: `payment-${Date.now()}`,
        provider: 'dummy',
        mode: 'dummy',
        status: 'approved',
        amount: Math.max(0, Number(request.totalAmount) || 0),
        currency: request.currency?.trim() || 'USD',
        paymentUrl: null
      };
      await this.saveCheckoutBasketRecord({
        ...request,
        checkoutState: 'pay',
        basketItems: request.basketItems?.map(item => ({
          ...item, status: 'pay', checkoutSessionId: item.checkoutSessionId?.trim() || session.id
        }))
      });
      this.affiliateRepository.recordPayment(request.userId, session.id, session.currency, session.amount, 0, false, request.sourceId,
        this.eventsRepository.peekKnownItemById(request.userId, request.sourceId)?.creatorUserId
          ?? this.assetsRepository.peekAssetById(request.sourceId)?.ownerUserId);
      await this.affiliateRepository.flushToIndexedDb();
      return session;
    });
  }

  private resolveDemoActivityUserId(userId: string): string {
    return userId.trim() || this.usersRepository.firstDemoUserId();
  }
}
