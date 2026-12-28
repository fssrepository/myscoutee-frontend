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
import type { EventCheckoutAssetSelection, EventCheckoutBasket, EventCheckoutBasketItem, EventCheckoutLineItem, EventCheckoutPaymentAudit, EventCheckoutOptionalSubEvent, EventCheckoutPricingSummaryRow, EventCheckoutPromoCodeValidationRequest, EventCheckoutPromoCodeValidationResult, EventCheckoutRequest, EventCheckoutResultState, EventCheckoutState, EventCheckoutStateChangeRequest, EventCheckoutSession, EventCheckoutSlot, EventCheckoutSlotDay, EventCheckoutSlotsQuery, EventCheckoutSlotsResult, EventParticipationActionResultDTO, EventWatchActionResultDTO } from '../../../../contracts/common/activity.interface';
import type { FeedbackQueryDto, FeedbackReceivedEventDto, FeedbackNoteRequestDto, FeedbackPageQueryDto, FeedbackStatDto, FeedbackStatQueryDto, FeedbackStateDto } from '../../../../contracts/feedback/feedback.interface';
import type { ListQuery } from '@fssrepository/myscoutee-components';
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

interface LocalEventCounterSnapshot {
  events: number;
  invitations: number;
  hosting: number;
  event: {
    all: number;
    active: number;
    pending: number;
    invitations: number;
    hosting: number;
    drafts: number;
    watchlist: number;
    trash: number;
  };
}

@Injectable({
  providedIn: 'root'
})
export class LocalEventsService extends LocalRouteDelayService implements IEventsService {

  private memberNotificationContext(event: ActivityEventRecord, userId: string) {
    const memberUserId = userId.trim();
    const eventId = `${event.id ?? ''}`.trim();
    if (!memberUserId || !eventId) {
      return null;
    }
    const member = this.usersRepository.queryUserById(memberUserId);
    const memberName = `${member?.name ?? memberUserId}`.trim() || memberUserId;
    const eventTitle = `${event.title ?? eventId}`.trim() || eventId;
    const memberListOpen = event.blindMode !== 'Blind Event';
    return { memberUserId, eventId, member, memberName, eventTitle, memberListOpen };
  }

  private localJoinContext(normalizedUserId: string, normalizedSourceId: string) {
    const beforeCounters = this.localEventCounterSnapshot(normalizedUserId);
    const resolvingInvitation = this.isEventInvitation(normalizedUserId, normalizedSourceId);
    const eventBeforeJoin = this.eventsRepository.queryEventRecordById(normalizedUserId, normalizedSourceId);
    if (eventBeforeJoin?.cancelled)
      throw new Error('event.cancelled');
    const alreadyAccepted = (eventBeforeJoin?.acceptedMemberUserIds ?? [])
      .some(memberUserId => memberUserId.trim() === normalizedUserId);
    return { beforeCounters, resolvingInvitation, eventBeforeJoin, alreadyAccepted };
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

  private stageNotificationParticipants(event: ActivityEventRecord, eventId: string, stage: NonNullable<ActivityEventRecord['subEvents']>[number], actorId: string): string[] {
    const assignedStageUserIds = this.eventsRepository.queryAcceptedTournamentStageMemberUserIds(eventId, `${stage.id ?? ''}`.trim());
    const participants = [...new Set((assignedStageUserIds.length > 0 ? assignedStageUserIds : [
      `${event.creatorUserId ?? ''}`.trim(),
      ...(event.adminIds ?? []).map(userId => `${userId ?? ''}`.trim()),
      ...(event.acceptedMemberUserIds ?? []).map(userId => `${userId ?? ''}`.trim())
    ]).filter(userId => userId && userId !== actorId))];
    return participants;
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
    return { eventId, actorId, stages, stage, stageTitle, eventTitle, actor };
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

  async queryItemsByUser(userId: string): Promise<ActivityEventRecord[]> {
    const [, response] = await Promise.all([
      this.waitForRouteDelay(LocalEventsService.EVENTS_ROUTE),
      (async (): Promise<ActivityEventRecord[]> => {
        return this.eventsRepository.queryItemsByUser(userId);
      })()
    ]);
    return response;
  }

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

  peekItemsByUser(userId: string): ActivityEventRecord[] {
    return this.eventsRepository.queryItemsByUser(userId);
  }

  async queryInvitationItemsByUser(userId: string): Promise<ActivityEventRecord[]> {
    const [, response] = await Promise.all([
      this.waitForRouteDelay(LocalEventsService.EVENTS_ROUTE),
      (async (): Promise<ActivityEventRecord[]> => {
        return this.eventsRepository.queryInvitationItemsByUser(userId);
      })()
    ]);
    return response;
  }

  async queryEventItemsByUser(userId: string): Promise<ActivityEventRecord[]> {
    const [, response] = await Promise.all([
      this.waitForRouteDelay(LocalEventsService.EVENTS_ROUTE),
      (async (): Promise<ActivityEventRecord[]> => {
        return this.eventsRepository.queryEventItemsByUser(userId);
      })()
    ]);
    return response;
  }

  async queryHostingItemsByUser(userId: string): Promise<ActivityEventDTO[]> {
    const [, response] = await Promise.all([
      this.waitForRouteDelay(LocalEventsService.EVENTS_ROUTE),
      (async (): Promise<ActivityEventDTO[]> => {
        return LocalActivityEventsMapper.toDtoList(this.eventsRepository.queryHostingItemsByUser(userId));
      })()
    ]);
    return response;
  }

  async queryTrashedItemsByUser(userId: string): Promise<ActivityEventRecord[]> {
    const [, response] = await Promise.all([
      this.waitForRouteDelay(LocalEventsService.EVENTS_ROUTE),
      (async (): Promise<ActivityEventRecord[]> => {
        return this.eventsRepository.queryTrashedItemsByUser(userId);
      })()
    ]);
    return response;
  }

  async queryActivitiesEventDTOPage(
    userId: string,
    query: ListQuery<ActivitiesFeedFilters>,
    signal?: AbortSignal
  ): Promise<ActivityEventPageResultDTO> {
    signal?.throwIfAborted();
    const [, response] = await Promise.all([
      this.waitForRouteDelay(LocalEventsService.EVENTS_ROUTE, signal),
      (async (): Promise<ActivityEventPageResultDTO> => {
        const resolvedUserId = this.resolveDemoActivityUserId(userId);
        const page = this.eventsRepository.queryActivitiesEventRecordPage(
          resolvedUserId,
          query
        );
        const result = await this.withCheckoutResultStates(
          resolvedUserId,
          this.withCreatorAvatarUrls(LocalActivityEventsMapper.toDtoPage(page))
        );
        const eventCounters = this.usersRepository.queryUserById(resolvedUserId)?.activities?.event;
        return {
          ...result,
          ...(eventCounters ? { eventCounters: { ...eventCounters } } : {})
        };
      })()
    ]);
    signal?.throwIfAborted();
    return response;
  }

  private withCreatorAvatarUrls(page: ActivityEventPageResultDTO): ActivityEventPageResultDTO {
    return {
      ...page,
      items: page.items.map(item => {
        const creator = this.usersRepository.queryUserById(
          item.organizerUserId?.trim() || item.creatorUserId
        );
        return {
          ...item,
          creatorAvatarUrl: AppUtils.firstImageUrl(creator?.images)
        };
      })
    };
  }

  private async withCheckoutResultStates(
    userId: string,
    page: ActivityEventPageResultDTO
  ): Promise<ActivityEventPageResultDTO> {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId || !page.items.length) {
      return page;
    }
    const items = await Promise.all(page.items.map(async item => ({
      ...item,
      checkoutResultState: await this.checkoutResultStateForEvent(normalizedUserId, item.id)
    })));
    return {
      ...page,
      items
    };
  }

  private async checkoutResultStateForEvent(
    userId: string,
    sourceId: string
  ): Promise<EventCheckoutResultState | null> {
    const basket = LocalEventCheckoutBasketsMapper.toDto(
      await this.eventCheckoutBasketsRepository.loadBasketByEvent(userId, sourceId)
    );
    return this.checkoutBasketResultState(basket);
  }

  private checkoutBasketResultState(basket: Pick<EventCheckoutBasket, 'items'> | null | undefined): EventCheckoutResultState | null {
    return ActivityEventDetailDTO.checkoutBasketResultState(basket);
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
        const membership = this.activityMembersRepository.peekRecordsByOwner({
          ownerType: 'event', ownerId: normalizedEventId
        }).find(member => member.userId === normalizedUserId);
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
          vipPricingOffer: vipEligible ? structuredClone(offered ?? null) : null,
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
        const record = this.eventsRepository.queryEventRecordById(normalizedUserId, parentEventId) ?? selectedRecord;
        if (!record) {
          return null;
        }
        const checkoutBasketRecord = await this.eventCheckoutBasketsRepository.loadBasketByEvent(normalizedUserId, record.id);
        const checkoutBasket = LocalEventCheckoutBasketsMapper.toDto(checkoutBasketRecord);
        const activeReservationItems = LocalEventCheckoutBasketsMapper.itemRecordsToDtos(
          await this.eventCheckoutBasketsRepository.loadActiveItemsByEvent(record.id)
        );
        const slotReservations = this.checkoutReservationCounts(activeReservationItems, 'slot');
        const optionalReservations = this.checkoutReservationCounts(activeReservationItems, 'optional');
        const direction = query.order === 'past' ? -1 : 1;
        const basketView = query.view === 'basket';
        const allSlots = (record.upcomingSlots ?? [])
          .filter(slot => this.checkoutSlotMatchesOrder(slot, query))
          .filter(slot => basketView || this.checkoutSlotOverlapsRange(slot, query))
          .sort((left, right) => direction * (this.sortableDateMs(left.startAtIso) - this.sortableDateMs(right.startAtIso)));
        const bookedSlotIds = this.eventsRepository.queryAcceptedEventOwnerIdsByUser(
          allSlots.map(slot => slot.id),
          normalizedUserId
        );
        const allSlotDtos = allSlots
          .map(slot => this.toCheckoutSlot(
            record,
            slot,
            slotReservations.get(slot.id) ?? 0,
            bookedSlotIds.has(slot.id)
          ));
        const days = this.checkoutSlotDays(allSlotDtos);
        const allSlotsById = new Map(allSlotDtos.map(slot => [slot.id, slot]));
        const basketSlots = (checkoutBasket?.items ?? [])
          .filter(item => this.isActiveCheckoutItem(item) && item.kind === 'event' && !!item.slotSourceId?.trim())
          .map(item => item.resultState === 'succeeded'
            ? this.checkoutSlotFromBasketItem(record, item)
            : allSlotsById.get(item.slotSourceId!.trim()) ?? this.checkoutSlotFromBasketItem(record, item))
          .filter((slot): slot is EventCheckoutSlot => Boolean(slot))
          .sort((left, right) => direction * (this.sortableDateMs(left.startAtIso) - this.sortableDateMs(right.startAtIso)));
        const pageSource = basketView ? basketSlots : allSlotDtos;
        const offset = this.checkoutCursorOffset(query.cursor);
        const limit = Math.max(1, Math.min(60, Math.trunc(Number(query.limit) || 15)));
        const page = pageSource.slice(offset, offset + limit);
        const currency = pageSource.find(slot => slot.currency)?.currency
          ?? allSlotDtos.find(slot => slot.currency)?.currency
          ?? record.pricing?.currency
          ?? 'USD';
        return {
          eventId: record.id,
          mode: record.mode,
          days,
          slots: page,
          total: pageSource.length,
          nextCursor: offset + limit < pageSource.length ? `${offset + limit}` : null,
          currency,
          optionalSubEvents: this.checkoutOptionalSubEvents(record, optionalReservations, currency),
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
      bookingStatus: basket.status === 'cancelled' ? 'cancelled' : 'joined',
      auditKind: basket.status === 'pay' ? 'booking_price_revision' : 'payment',
      revisionNumber: basket.status === 'pay' ? 1 : 0,
      adjustmentAmount: null,
      bookingQuantity: basket.items.find(item => item.sourceId === normalizedSourceId)?.quantity ?? null,
      supersedesPaymentId: null,
      amount: Math.max(0, Number(basket.totalAmount) || 0),
      currency: basket.currency?.trim() || 'USD',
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
          effect: this.describePricingAction(canonicalPromoCode.action),
          messageKey: null,
          message: null
        };
      })()
    ]);
    return response;
  }

  async saveCheckoutBasket(request: EventCheckoutRequest): Promise<EventCheckoutBasket | null> {
    return this.withRouteDelay(LocalEventsService.EVENTS_CHECKOUT_ROUTE, async (): Promise<EventCheckoutBasket | null> => {
      const normalizedUserId = request.userId?.trim();
      const normalizedSourceId = request.sourceId?.trim();
      if (!normalizedUserId || !normalizedSourceId) {
        return null;
      }
      return this.saveCheckoutBasketRecord({
        ...request,
        userId: normalizedUserId,
        sourceId: normalizedSourceId
      });
    });
  }

  async updateCheckoutBasketState(request: EventCheckoutStateChangeRequest): Promise<EventCheckoutBasket | null> {
    return this.withRouteDelay(LocalEventsService.EVENTS_CHECKOUT_ROUTE, async (): Promise<EventCheckoutBasket | null> => {
      const normalizedUserId = request.userId?.trim();
      const normalizedSourceId = request.sourceId?.trim();
      if (!normalizedUserId || !normalizedSourceId) {
        return null;
      }
      return this.updateCheckoutBasketStateRecord({
        ...request,
        userId: normalizedUserId,
        sourceId: normalizedSourceId
      });
    });
  }

  async purgeExpiredCheckoutBaskets(now = Date.now(), groupId: string | null = null): Promise<number> {
    const count = await this.eventCheckoutBasketsRepository.purgeExpiredReservations((userId, sourceId) => {
      const member = this.activityMembersRepository.peekRecordsByOwner({ ownerType: 'event', ownerId: sourceId })
        .find(item => item.userId === userId);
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
    const starts = [...new Set(slotIds.length ? slotIds : [''])].map(slotId => {
      const slot = slotId ? parent.upcomingSlots?.find(item => item.id === slotId) : null;
      const start = Date.parse(slot?.startAtIso ?? parent.startAtIso ?? '');
      if (!Number.isFinite(start)) throw new Error('Checkout event start time is required.');
      return start;
    });
    const leadHours = parent.pricing && parent.pricing.enabled !== false && parent.paymentDeadlineEnabled !== false
      ? Math.max(0, parent.paymentDeadlineHours ?? 4) : 0;
    return new Date(Math.min(...starts) - leadHours * 3600000).toISOString();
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
      record.items = record.items.map(item => ({ ...item, expiresAtIso: deadline }));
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

  async payEventCheckout(request: EventCheckoutStateChangeRequest, _provider?: string | null): Promise<EventParticipationActionResultDTO | null> {
    return this.withRouteDelay(LocalEventsService.EVENTS_CHECKOUT_ROUTE, async (): Promise<EventParticipationActionResultDTO | null> => {
      const normalizedUserId = request.userId?.trim();
      const normalizedSourceId = request.sourceId?.trim();
      if (!normalizedUserId || !normalizedSourceId) {
        return null;
      }
      const { beforeCounters, resolvingInvitation, eventBeforeJoin, alreadyAccepted } = this.localJoinContext(normalizedUserId, normalizedSourceId);
      if (!alreadyAccepted && this.eventsRepository.isTournamentAdmissionLocked(normalizedSourceId)) {
        return this.closedTournamentJoinResult(eventBeforeJoin, normalizedUserId, normalizedSourceId, beforeCounters, request.slotSourceId, request.checkoutSessionId);
      }
      const joinRequestAlreadyPending = [
        ...(eventBeforeJoin?.pendingMemberUserIds ?? []),
        ...(eventBeforeJoin?.pendingRequestMemberUserIds ?? [])
      ].some(memberUserId => memberUserId.trim() === normalizedUserId);
      const previousBasket = await this.eventCheckoutBasketsRepository.loadBasketByEvent(normalizedUserId, normalizedSourceId);
      const requestedItems = request.checkoutRequest?.basketItems ?? previousBasket?.items ?? [];
      const alreadyPaid = alreadyAccepted && requestedItems.length > 0
        && requestedItems.every(item => previousBasket?.items.some(paid => paid.status === 'pay' && paid.id === item.id && paid.amount === item.amount
          && paid.currency === item.currency && paid.quantity === item.quantity));
      if (alreadyPaid && eventBeforeJoin) {
        return this.withLocalMutationCounterDelta(LocalEventParticipationActionMapper.toResult(eventBeforeJoin, normalizedUserId, {
          slotSourceId: previousBasket?.slotSourceId ?? null,
          paymentSessionId: previousBasket?.checkoutSessionId ?? null,
          pendingReason: null
        }), normalizedUserId, beforeCounters);
      }
      const deadline = this.checkoutDeadline(normalizedUserId, normalizedSourceId, requestedItems.map(item => item.slotSourceId ?? request.slotSourceId));
      if (Date.parse(deadline) <= Date.now())
        throw new Error('event.checkout.payment.deadline.passed');
      if (request.checkoutRequest) {
        await this.saveCheckoutBasketRecord({
          ...request.checkoutRequest,
          userId: normalizedUserId,
          sourceId: normalizedSourceId,
          slotSourceId: request.checkoutRequest.slotSourceId ?? request.slotSourceId ?? null,
          checkoutState: 'confirmed',
          pendingReason: null
        });
      }
      const basket = await this.eventCheckoutBasketsRepository.loadBasketByEvent(normalizedUserId, normalizedSourceId);
      if (!basket) {
        return null;
      }
      const slotSourceId = basket.slotSourceId ?? request.slotSourceId ?? null;
      const paymentAmount = Math.round(basket.items.filter(item => item.status !== 'pay')
        .reduce((total, item) => total + item.amount * Math.max(1, Math.trunc(item.quantity || 1)), 0) * 100) / 100;
      const checkoutSessionId = `checkout-${Date.now()}`;
      const acceptedMembership = this.existingAcceptedCheckoutMembershipRecord(normalizedUserId, normalizedSourceId, slotSourceId);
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

  async queryExploreItems(userId: string): Promise<ActivityEventRecord[]> {
    const [, response] = await Promise.all([
      this.waitForRouteDelay(LocalEventsService.EVENTS_EXPLORE_ROUTE),
      (async (): Promise<ActivityEventRecord[]> => {
        return this.eventsRepository.queryExploreItems(userId);
      })()
    ]);
    return response;
  }

  peekExploreItems(userId: string): ActivityEventRecord[] {
    return this.eventsRepository.queryExploreItems(userId);
  }

  peekKnownItemById(userId: string, itemId: string): ActivityEventDTO | null {
    const normalizedItemId = itemId.trim();
    if (!normalizedItemId) {
      return null;
    }
    const record = [
      ...this.peekItemsByUser(userId),
      ...this.peekExploreItems(userId)
    ].find(item => item.id === normalizedItemId);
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
        const records = page.records.map(record => ({
          ...record,
          checkoutResultState: this.checkoutBasketResultState(
            LocalEventCheckoutBasketsMapper.toDto(basketsBySourceId.get(record.id) ?? null)
          )
        }));
        return { ...page, records };
      })()
    ]);
    return response;
  }

  peekEventExplorePage(query: ActivityEventExploreQuery): ActivityEventExploreQueryResult {
    return this.eventsRepository.queryEventExplorePage({
      ...query,
      userId: this.resolveDemoActivityUserId(query.userId)
    });
  }

  async syncEventSnapshot(payload: ActivityEventDetailDTO): Promise<ActivityEventRecord | null> {
    const [, response] = await Promise.all([
      this.waitForRouteDelay(LocalEventsService.EVENTS_ROUTE),
      (async (): Promise<ActivityEventRecord | null> => {
        const record = LocalActivityEventDetailsMapper.toRecord(payload.toPersistencePayload());
        const workspace = this.usersRepository.queryUserById(record.creatorUserId || record.userId)?.workspaceGroupId;
        if (workspace && !groupPriorityEnabled(this.jobGroups.find(workspace))) record.autoInviter = false;
        const existingRecord = this.eventsRepository.queryEventRecordById(record.userId, record.id);
        if (payload.campaignId && existingRecord?.campaignId !== payload.campaignId) {
          const campaign = await this.campaigns.readDetail(payload.userId, payload.campaignId);
          if (campaign.ownerUserId !== payload.userId || campaign.status !== 'published') throw new Error('Forbidden');
        }
        const savedRecord = this.eventsRepository.saveEventSnapshot(record);
        if (savedRecord) {
          this.assetTicketsRepository.synchronizeForEvent(savedRecord.id);
        }
        const runtimeChanged = this.markDeletedRuntimeStateForRemovedDefinitions(existingRecord, savedRecord ?? record);
        await this.eventsRepository.flushToIndexedDb();
        if (runtimeChanged) {
          await this.activityResourcesRepository.flushToIndexedDb();
          await this.activitySubEventStageRuntimeRepository.flushToIndexedDb();
        }
        return savedRecord;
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
    if (existingRecord && existingRecord.status !== 'DR') {
      record.imageUrl = existingRecord.imageUrl;
      record.imageUrls = [...(existingRecord.imageUrls ?? (existingRecord.imageUrl ? [existingRecord.imageUrl] : []))];
      record.imageDetails = { ...(existingRecord.imageDetails ?? {}) };
    }
    record.cancelled = existingRecord?.cancelled;
    record.cancellationRefundsPending = existingRecord?.cancellationRefundsPending;
    record.canCancelForFullRefund = existingRecord?.canCancelForFullRefund;
    const savedRecord = this.eventsRepository.saveEventSnapshot(record);
    if (savedRecord) {
      this.assetTicketsRepository.synchronizeForEvent(savedRecord.id);
    }
    const runtimeChanged = this.markDeletedRuntimeStateForRemovedDefinitions(existingRecord, savedRecord ?? record);
    if (savedRecord) {
      this.appendWatchlistDefinitionUpdateNotifications(record.creatorUserId, existingRecord, savedRecord);
      this.appendWatchlistAvailabilityNotifications(existingRecord, savedRecord);
    }
    if (existingRecord?.status === 'DR' && this.paidEventTermsSignature(existingRecord) !== this.paidEventTermsSignature(savedRecord ?? record)) {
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
    next: ActivityEventRecord | null
  ): boolean {
    if (!previous || !next) {
      return false;
    }
    const removedSubEventIds = this.removedSubEventDefinitionIds(previous, next);
    if (removedSubEventIds.length === 0) {
      return false;
    }
    const parentEventId = `${next.id ?? previous.id ?? ''}`.trim();
    if (!parentEventId) {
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

  private removedSubEventDefinitionIds(
    previous: ActivityEventRecord,
    next: ActivityEventRecord
  ): string[] {
    const nextIds = new Set(this.subEventDefinitionIds(next));
    return this.subEventDefinitionIds(previous).filter(id => !nextIds.has(id));
  }

  private subEventDefinitionIds(record: ActivityEventRecord): string[] {
    const ids: string[] = [];
    const seen = new Set<string>();
    const addIds = (definitions: readonly SubEventDefinitionDTO[] | null | undefined): void => {
      (definitions ?? []).forEach((definition, index) => {
        const id = `${definition?.id ?? ''}`.trim() || this.fallbackSubEventId(index);
        if (id && !seen.has(id)) {
          seen.add(id);
          ids.push(id);
        }
      });
    };
    addIds(record.subEventDefinitions);
    (record.slotTemplates ?? []).forEach(template => addIds(template.subEventDefinitions));
    return ids;
  }

  private fallbackSubEventId(index: number): string {
    return `subevent-${Math.max(1, index + 1)}`;
  }

  async cancelItem(userId: string, sourceId: string): Promise<EventParticipationActionResultDTO | null> {
    return this.withRouteDelay(LocalEventsService.EVENTS_ROUTE, async (): Promise<EventParticipationActionResultDTO | null> => {
      const record = this.eventsRepository.peekKnownItemById(userId, sourceId);
      if (!record) return null;
      const organizer = record.creatorUserId === userId || (record.adminIds ?? []).includes(userId);
      if (!organizer && !record.canCancelForFullRefund) throw new Error('No changed-terms cancellation is available.');
      const previousRequests = new Set(this.affiliateRepository.paymentHistory(userId)
        .filter(item => item.refundRequestStatus === 'pending').map(item => item.id));
      this.affiliateRepository.cancelEventPayments(sourceId, organizer ? undefined : userId);
      if (!organizer) {
        const requested = this.affiliateRepository.paymentHistory(userId).filter(item => item.sourceId === sourceId
          && item.refundRequestStatus === 'pending' && !previousRequests.has(item.id));
        this.notificationsRepository.append(requested.map(item => ({
          id: `payment-refund-requested:${item.id}`, recipientUserId: item.recipientUserId!,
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
        this.appendWatchlistEventUpdatedNotifications(userId, published);
      }
      const result = await this.withLocalMutationCounterDelta(
        this.localLifecycleResult(sourceId, 'publish', published, changed),
        userId,
        beforeCounters,
        null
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

  waitForEventMutationDelay(): Promise<void> {
    return this.waitForRouteDelay(LocalEventsService.EVENTS_ROUTE);
  }

  async applyStageAction(request: ActivityEventStageActionRequestDTO): Promise<ActivityEventStageActionResultDTO | null> {
    return this.withRouteDelay(LocalEventsService.EVENTS_ROUTE, async (): Promise<ActivityEventStageActionResultDTO | null> => {
      const event = this.eventsRepository.queryEventRecordById(request.userId, request.sourceId);
      const result = this.eventsRepository.applyStageAction(request);
      if (result?.subEventId) {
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
      if (event && result?.action === 'finalize-stage' && result.stageStatus === 'F') {
        this.appendLocalStageFinalizedNotifications(event, result, request.userId);
      }
      if (event && result?.action === 'start-tournament' && result.stageStatus === 'A') {
        this.appendLocalStageStartedNotifications(event, result, request.userId);
      }
      if (event && result?.action === 'reopen-scores' && result.stageStatus === 'SR') {
        this.appendLocalStageScoresUnderReviewNotifications(event, result, request.userId);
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
    const { eventId, actorId, stages, stage, stageTitle, eventTitle, actor } = context;
    const finalizedAtMs = Date.now();
    const nextStage = stages[result.subEventIndex + 1] ?? null;
    const finalStage = !nextStage;
    const resultRevision = Math.max(1, Math.trunc(Number(result.stageResultRevision) || 0));
    const resultRevisionIdentity = resultRevision > 1
      ? `${eventId}:result-revision:${resultRevision}`
      : eventId;
    const stagePayload = this.localTournamentStagePayload(stages, result.subEventIndex);
    const commonRecord = {
      category: 'event' as const,
      readAtIso: null,
      actionPath: '/game',
      sourceType: 'event',
      sourceId: eventId
    };
    const assignedStageUserIds = this.eventsRepository.queryAcceptedTournamentStageMemberUserIds(eventId, `${stage.id ?? ''}`.trim());
    const stageParticipantUserIds = [...new Set((assignedStageUserIds.length > 0 ? assignedStageUserIds : [
      `${event.creatorUserId ?? ''}`.trim(),
      ...(event.adminIds ?? []).map(userId => `${userId ?? ''}`.trim()),
      ...(event.acceptedMemberUserIds ?? []).map(userId => `${userId ?? ''}`.trim())
    ]).filter(Boolean))];
    const manualRecipients = stageParticipantUserIds.filter(userId => userId !== actorId);
    const records: NotificationRecord[] = manualRecipients.map(recipientUserId => ({
      ...commonRecord,
      id: this.localNotificationId('event-stage-finalized', resultRevisionIdentity, recipientUserId),
      recipientUserId,
      kind: 'event-stage-finalized',
      title: `${stageTitle} finalized`,
      message: `${stageTitle} has been finalized.`,
      createdAtIso: new Date(finalizedAtMs).toISOString(),
      senderUserId: actorId || null,
      senderName: `${actor?.name ?? actorId}`.trim() || null,
      senderAvatarUrl: actor?.images?.[0] ?? null,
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
    const leaderboard = this.eventsRepository.querySubEventLeaderboard(result.sourceId, `${stage.id ?? ''}`.trim());
    const leaderboardWinnerUserIds = [...new Set((leaderboard?.groups ?? [])
      .flatMap(group => group.advancingMemberIds ?? [])
      .map(userId => `${userId ?? ''}`.trim())
      .filter(Boolean))];
    // Stage membership is scope-local. A later root-Event participation
    // change must not rewrite this stage's members or leaderboard result.
    const advancingUserIds = leaderboardWinnerUserIds;
    const notAdvancingUserIds = [...new Set((leaderboard?.groups ?? [])
      .flatMap(group => group.members ?? [])
      .map(member => `${member?.id ?? ''}`.trim())
      .filter(userId => userId
        && !advancingUserIds.includes(userId)))];
    const outcomeRecord = (recipientUserId: string, won: boolean): NotificationRecord => ({
      ...commonRecord,
      id: (won ? this.localNotificationId('event-tournament-won', resultRevisionIdentity, recipientUserId) : this.localNotificationId('event-tournament-not-won', resultRevisionIdentity, recipientUserId)),
      recipientUserId,
      kind: (won ? 'event-tournament-won' : 'event-tournament-not-won'),
      title: (won ? 'Won the tournament' : 'Did not win the tournament'),
      message: (won ? `You won in ${stageTitle}.` : `You did not win in ${stageTitle}.`),
      createdAtIso: new Date(finalizedAtMs + 1).toISOString(),
      senderUserId: null,
      senderName: 'MyScoutee System',
      senderAvatarUrl: '/media/public?key=images/system/tournament-room/v1/large.webp',
      payload: {
        ...this.localTournamentSystemStagePayload(stages, result.subEventIndex),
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
    if (finalStage) {
      const finalistUserIds = new Set(stageParticipantUserIds);
      const winnerUserIds = leaderboardWinnerUserIds.filter(userId => finalistUserIds.has(userId));
      const nonWinnerUserIds = stageParticipantUserIds.filter(userId => !winnerUserIds.includes(userId));
      if (winnerUserIds.length > 0) {
        records.push(...winnerUserIds.map(recipientUserId => outcomeRecord(recipientUserId, true)));
        records.push(...nonWinnerUserIds.map(recipientUserId => outcomeRecord(recipientUserId, false)));
      }
    }
    if (nextStage && advancingUserIds.length > 0) {
      const nextStageTitle = `${nextStage.name ?? 'the next stage'}`.trim() || 'the next stage';
      records.push(...advancingUserIds.map(recipientUserId => ({
        ...commonRecord,
        id: this.localNotificationId('event-stage-advanced', resultRevisionIdentity, recipientUserId),
        recipientUserId,
        kind: 'event-stage-advanced',
        title: `Advanced to ${nextStageTitle}`,
        message: `You advanced from ${stageTitle} to ${nextStageTitle}.`,
        createdAtIso: new Date(finalizedAtMs + 1).toISOString(),
        senderUserId: null,
        senderName: 'MyScoutee System',
        senderAvatarUrl: '/media/public?key=images/system/tournament-room/v1/large.webp',
        payload: {
          ...this.localTournamentSystemStagePayload(stages, result.subEventIndex + 1),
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
    if (nextStage && notAdvancingUserIds.length > 0) {
      const nextStageTitle = `${nextStage.name ?? 'the next stage'}`.trim() || 'the next stage';
      records.push(...notAdvancingUserIds.map(recipientUserId => ({
        ...commonRecord,
        id: this.localNotificationId('event-stage-not-advanced', resultRevisionIdentity, recipientUserId),
        recipientUserId,
        kind: 'event-stage-not-advanced',
        title: `Did not advance from ${stageTitle}`,
        message: `You did not advance from ${stageTitle} to ${nextStageTitle}.`,
        createdAtIso: new Date(finalizedAtMs + 1).toISOString(),
        senderUserId: null,
        senderName: 'MyScoutee System',
        senderAvatarUrl: '/media/public?key=images/system/tournament-room/v1/large.webp',
        payload: {
          ...this.localTournamentSystemStagePayload(stages, result.subEventIndex),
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

  private appendLocalStageStartedNotifications(event: ActivityEventRecord, result: ActivityEventStageActionResultDTO, actorUserId: string): void {
    const context = this.stageNotificationContext(event, result, actorUserId);
    if (!context)
      return;
    const { eventId, actorId, stages, stage, stageTitle, eventTitle, actor } = context;
    const participants = this.stageNotificationParticipants(event, eventId, stage, actorId);
    const stagePayload = this.localTournamentStagePayload(stages, result.subEventIndex);
    const records: NotificationRecord[] = participants.map(recipientUserId => ({
      id: this.localNotificationId('event-tournament-started', eventId, recipientUserId),
      recipientUserId,
      kind: 'event-tournament-started',
      category: 'event',
      title: `${stageTitle} started`,
      message: `${stageTitle} has started. Groups are ready.`,
      createdAtIso: new Date().toISOString(),
      readAtIso: null,
      senderUserId: actorId || null,
      senderName: `${actor?.name ?? actorId}`.trim() || null,
      senderAvatarUrl: actor?.images?.[0] ?? null,
      actionPath: '/game',
      sourceType: 'event',
      sourceId: eventId,
      payload: {
        ...stagePayload,
        eventId,
        eventTitle,
        eventScope: 'event-participants',
        stageTitle,
        stageAction: result.action,
        notification_title_key: 'notification.event.stage.started.title',
        notification_message_key: 'notification.event.stage.started.message',
        notification_avatar_tone: 'stage',
        notification_avatar_icon: 'emoji_events'
      }
    }));
    this.appendNotificationsAndSyncCounts(records);
  }

  private appendLocalStageScoresUnderReviewNotifications(event: ActivityEventRecord, result: ActivityEventStageActionResultDTO, actorUserId: string): void {
    const context = this.stageNotificationContext(event, result, actorUserId);
    if (!context)
      return;
    const { eventId, actorId, stages, stage, stageTitle, eventTitle, actor } = context;
    const participants = this.stageNotificationParticipants(event, eventId, stage, actorId);
    const resultRevision = Math.max(1, Math.trunc(Number(result.stageResultRevision) || 0));
    const resultRevisionIdentity = `${eventId}:result-revision:${resultRevision}`;
    const stagePayload = this.localTournamentStagePayload(stages, result.subEventIndex);
    const records: NotificationRecord[] = participants.map(recipientUserId => ({
      id: this.localNotificationId('event-stage-scores-under-review', resultRevisionIdentity, recipientUserId),
      recipientUserId,
      kind: 'event-stage-scores-under-review',
      category: 'event',
      title: `${stageTitle} scores under review`,
      message: `${stageTitle} scores were reopened and are under review.`,
      createdAtIso: new Date().toISOString(),
      readAtIso: null,
      senderUserId: actorId || null,
      senderName: `${actor?.name ?? actorId}`.trim() || null,
      senderAvatarUrl: actor?.images?.[0] ?? null,
      actionPath: '/game',
      sourceType: 'event',
      sourceId: eventId,
      payload: {
        ...stagePayload,
        eventId,
        eventTitle,
        eventScope: 'event-stage-participants',
        stageTitle,
        stageAction: result.action,
        notification_title_key: 'notification.event.stage.scores-under-review.title',
        notification_message_key: 'notification.event.stage.scores-under-review.message',
        notification_tone: 'info',
        ...(resultRevision > 1 ? { stageResultRevision: `${resultRevision}` } : {})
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
      const { beforeCounters, resolvingInvitation, eventBeforeJoin, alreadyAccepted } = this.localJoinContext(normalizedUserId, normalizedSourceId);
      if (!alreadyAccepted && this.eventsRepository.isTournamentAdmissionLocked(normalizedSourceId)) {
        return this.closedTournamentJoinResult(eventBeforeJoin, normalizedUserId, normalizedSourceId, beforeCounters, options.slotSourceId, options.paymentSessionId);
      }
      const joinRequestAlreadyPending = [
        ...(eventBeforeJoin?.pendingMemberUserIds ?? []),
        ...(eventBeforeJoin?.pendingRequestMemberUserIds ?? [])
      ].some(memberUserId => memberUserId.trim() === normalizedUserId);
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
        if (resolvingInvitation) {
          this.markEventInvitationNotificationRead(normalizedUserId, normalizedSourceId);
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
      && this.eventsRepository.queryInvitationItemsByUser(normalizedUserId)
        .some(record => record.id === normalizedSourceId);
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
    slotSourceId: string | null
  ): ActivityEventRecord | null {
    const normalizedUserId = userId.trim();
    const sourceRecord = this.eventsRepository.queryEventRecordById(normalizedUserId, sourceId.trim());
    const slotRecord = slotSourceId?.trim()
      ? this.eventsRepository.queryEventRecordById(normalizedUserId, slotSourceId.trim())
      : null;
    return [slotRecord, sourceRecord].find(record => this.hasExistingCheckoutMembership(record, normalizedUserId)) ?? null;
  }

  private existingAcceptedCheckoutMembershipRecord(
    userId: string,
    sourceId: string,
    slotSourceId: string | null
  ): ActivityEventRecord | null {
    const normalizedUserId = userId.trim();
    const sourceRecord = this.eventsRepository.queryEventRecordById(normalizedUserId, sourceId.trim());
    const slotRecord = slotSourceId?.trim()
      ? this.eventsRepository.queryEventRecordById(normalizedUserId, slotSourceId.trim())
      : null;
    return [slotRecord, sourceRecord].find(record =>
      (record?.acceptedMemberUserIds ?? []).some(item => item.trim() === normalizedUserId)
    ) ?? null;
  }

  private hasExistingCheckoutMembership(record: ActivityEventRecord | null, userId: string): boolean {
    const normalizedUserId = userId.trim();
    if (!record || !normalizedUserId) {
      return false;
    }
    return (record.acceptedMemberUserIds ?? []).some(item => item.trim() === normalizedUserId)
      || (record.pendingMemberUserIds ?? []).some(item => item.trim() === normalizedUserId)
      || (record.pendingRequestMemberUserIds ?? []).some(item => item.trim() === normalizedUserId);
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
    reservedCount = 0,
    bookedByViewer = false
  ): EventCheckoutSlot {
    const pricing = this.resolveCheckoutSlotPricing(record, slot);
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
    item: EventCheckoutBasketItem
  ): EventCheckoutSlot | null {
    const slotId = item.slotSourceId?.trim();
    if (!slotId) {
      return null;
    }
    const selectedDateKey = item.selectedDateKey?.trim() || '';
    const quantity = Math.max(1, Math.trunc(Number(item.quantity) || 1));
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
      currency: item.currency || record.pricing?.currency || 'USD',
      pricingSummaryRows: item.pricingSummaryRows ?? []
    };
  }

  private checkoutReservationCounts(
    items: readonly EventCheckoutBasketItem[],
    kind: 'slot' | 'optional'
  ): Map<string, number> {
    const counts = new Map<string, number>();
    for (const item of items) {
      if (!this.isActiveCheckoutItem(item)) {
        continue;
      }
      const key = kind === 'slot'
        ? (item.kind === 'event' ? item.slotSourceId?.trim() : '')
        : (item.kind === 'sub_event' ? item.subEventId?.trim() : '');
      if (!key) {
        continue;
      }
      counts.set(key, (counts.get(key) ?? 0) + Math.max(1, Math.trunc(Number(item.quantity) || 1)));
    }
    return counts;
  }

  private isActiveCheckoutItem(item: EventCheckoutBasketItem | null | undefined): item is EventCheckoutBasketItem {
    if (!item) {
      return false;
    }
    if (item.resultState === 'deleted') {
      return false;
    }
    return item.status === 'draft'
      || item.status === 'confirmed'
      || item.status === 'waiting'
      || item.status === 'approval-pending'
      || item.status === 'approved'
      || item.status === 'pay';
  }

  private checkoutOptionalSubEvents(
    record: ActivityEventRecord,
    reservedCounts: ReadonlyMap<string, number>,
    fallbackCurrency: string
  ): EventCheckoutOptionalSubEvent[] {
    if (record.subEventsEnabled === false) {
      return [];
    }
    const definitionsById = new Map<string, SubEventDefinitionDTO>();
    const addDefinitions = (items: readonly SubEventDefinitionDTO[] | null | undefined): void => {
      for (let index = 0; index < (items?.length ?? 0); index += 1) {
        const item = items?.[index];
        const id = `${item?.id ?? ''}`.trim() || this.fallbackSubEventId(index);
        if (!item || !id || definitionsById.has(id)) {
          continue;
        }
        definitionsById.set(id, { ...item, id });
      }
    };
    addDefinitions(record.subEventDefinitions);
    for (const template of record.slotTemplates ?? []) {
      addDefinitions(template.subEventDefinitions);
    }
    return [...definitionsById.values()]
      .filter(item => item.optional === true)
      .map(item => this.toCheckoutOptionalSubEvent(item, reservedCounts.get(item.id) ?? 0, fallbackCurrency));
  }

  private toCheckoutOptionalSubEvent(
    definition: SubEventDefinitionDTO,
    reservedCount: number,
    fallbackCurrency: string
  ): EventCheckoutOptionalSubEvent {
    const pricing = this.resolveCheckoutOptionalSubEventPricing(definition, fallbackCurrency);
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
      const availableSlots = Math.max(0, Math.trunc(Number(slot.availableSlots) || 0));
      const bookedByViewer = slot.bookedByViewer === true;
      const amount = Math.max(0, Number(slot.amount) || 0);
      const existing = grouped.get(dateKey);
      if (!existing) {
        grouped.set(dateKey, {
          dateKey,
          slotCount: 1,
          availableSlots,
          bookedByViewer,
          lowestAmount: availableSlots > 0 ? amount : Number.POSITIVE_INFINITY,
          currency: slot.currency || 'USD'
        });
        continue;
      }
      grouped.set(dateKey, {
        ...existing,
        slotCount: existing.slotCount + 1,
        availableSlots: existing.availableSlots + availableSlots,
        bookedByViewer: existing.bookedByViewer === true || bookedByViewer,
        lowestAmount: availableSlots > 0 ? Math.min(existing.lowestAmount, amount) : existing.lowestAmount,
        currency: slot.currency || existing.currency
      });
    }
    return [...grouped.values()].map(day => ({
      ...day,
      lowestAmount: Number.isFinite(day.lowestAmount) ? day.lowestAmount : 0
    }));
  }

  resolveCheckoutSlotPricing(
    record: Pick<ActivityEventRecord, 'pricing' | 'slotTemplates'>,
    slot: EventSlotOccurrenceDTO
  ): { amount: number; currency: string; rows: EventCheckoutPricingSummaryRow[] } {
    const normalized = PricingBuilder.compactPricingConfig(record.pricing, {
      context: 'event',
      slotCatalog: PricingBuilder.slotCatalogFromEventSlotTemplates(record.slotTemplates ?? []),
      allowSlotFeatures: (record.slotTemplates?.length ?? 0) > 0
    });
    const currency = normalized.currency || 'USD';
    if (!normalized.enabled) {
      return {
        amount: 0,
        currency,
        rows: []
      };
    }
    const slotTemplateId = slot.slotTemplateId ?? null;
    const previewBase = normalized.slotPricingEnabled && slotTemplateId
      ? normalized.slotOverrides.find(item => item.slotId === slotTemplateId)?.price ?? normalized.basePrice
      : normalized.basePrice;
    const rows: EventCheckoutPricingSummaryRow[] = [{
      key: normalized.slotPricingEnabled && slotTemplateId ? `base:${slotTemplateId}` : 'base',
      label: normalized.slotPricingEnabled && slotTemplateId ? 'Slot base price' : 'Base price',
      detail: null,
      amount: previewBase,
      currency,
      multiplier: 1
    }];
    const capacityTotal = Math.max(0, Math.trunc(Number(slot.capacityTotal) || 0));
    const capacityFilledPercent = capacityTotal > 0
      ? Math.round((Math.max(0, Math.trunc(Number(slot.acceptedMembers) || 0)) / capacityTotal) * 100)
      : 0;
    const hoursUntilStart = this.resolveHoursUntilStart(slot.startAtIso);
    let nextPrice = previewBase;
    if ((normalized.mode === 'demand-based' || normalized.mode === 'hybrid') && normalized.demandRulesEnabled) {
      for (const rule of normalized.demandRules) {
        if (!this.matchesPricingDemandRule(rule, capacityFilledPercent, slotTemplateId)) {
          continue;
        }
        const previousPrice = nextPrice;
        nextPrice = this.applyPricingAction(nextPrice, rule.action);
        rows.push({
          key: `demand:${rule.id}`,
          label: 'Demand pricing',
          detail: this.describePricingAction(rule.action),
          amount: this.roundMoney(nextPrice - previousPrice),
          currency,
          multiplier: 1
        });
      }
    }
    if ((normalized.mode === 'time-based' || normalized.mode === 'hybrid') && normalized.timeRulesEnabled) {
      for (const rule of normalized.timeRules) {
        if (!this.matchesPricingTimeRule(rule, hoursUntilStart, slotTemplateId, slot.startAtIso)) {
          continue;
        }
        const previousPrice = nextPrice;
        nextPrice = this.applyPricingAction(nextPrice, rule.action);
        rows.push({
          key: `time:${rule.id}`,
          label: 'Time pricing',
          detail: this.describePricingAction(rule.action),
          amount: this.roundMoney(nextPrice - previousPrice),
          currency,
          multiplier: 1
        });
      }
    }
    if (normalized.minPrice !== null) {
      nextPrice = Math.max(normalized.minPrice, nextPrice);
    }
    if (normalized.maxPrice !== null) {
      nextPrice = Math.min(normalized.maxPrice, nextPrice);
    }
    return {
      amount: this.roundMoney(nextPrice),
      currency,
      rows
    };
  }

  private resolveCheckoutOptionalSubEventPricing(
    definition: SubEventDefinitionDTO,
    fallbackCurrency: string
  ): { amount: number; currency: string; rows: EventCheckoutPricingSummaryRow[] } {
    const normalized = PricingBuilder.compactPricingConfig(definition.pricing, {
      context: 'subevent',
      allowSlotFeatures: false
    });
    const currency = normalized.currency || fallbackCurrency || 'USD';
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

  private matchesPricingDemandRule(
    rule: { operator: string; capacityFilledPercent: number; appliesTo: string; slotIds: string[] },
    capacityFilledPercent: number,
    slotTemplateId: string | null
  ): boolean {
    if (rule.appliesTo === 'selected_slots' && (!slotTemplateId || !(rule.slotIds ?? []).includes(slotTemplateId))) {
      return false;
    }
    return rule.operator === 'lte'
      ? capacityFilledPercent <= rule.capacityFilledPercent
      : capacityFilledPercent >= rule.capacityFilledPercent;
  }

  private matchesPricingTimeRule(
    rule: { trigger: string; offsetValue: number | null; specificDateStart?: string | null; specificDateEnd?: string | null; appliesTo: string; slotIds: string[] },
    hoursUntilStart: number,
    slotTemplateId: string | null,
    comparisonIso: string
  ): boolean {
    if (rule.appliesTo === 'selected_slots' && (!slotTemplateId || !(rule.slotIds ?? []).includes(slotTemplateId))) {
      return false;
    }
    if (rule.trigger === 'specific_date') {
      const start = (rule.specificDateStart ?? '').trim();
      const end = (rule.specificDateEnd ?? '').trim();
      const comparisonDate = comparisonIso.slice(0, 10);
      return Boolean(start && end && comparisonDate && comparisonDate >= start && comparisonDate <= end);
    }
    if (rule.trigger === 'hours_before_start') {
      return hoursUntilStart <= Math.max(0, Number(rule.offsetValue) || 0);
    }
    return hoursUntilStart <= Math.max(0, Number(rule.offsetValue) || 0) * 24;
  }

  private applyPricingAction(currentPrice: number, action: { kind: string; value: number }): number {
    const value = Number(action.value) || 0;
    if (action.kind === 'set_exact_price') {
      return Math.max(0, value);
    }
    if (action.kind === 'increase_amount') {
      return Math.max(0, currentPrice + value);
    }
    if (action.kind === 'decrease_amount') {
      return Math.max(0, currentPrice - value);
    }
    if (action.kind === 'decrease_percent') {
      return Math.max(0, currentPrice * (1 - (value / 100)));
    }
    return Math.max(0, currentPrice * (1 + (value / 100)));
  }

  private describePricingAction(action: { kind: string; value: number }): string {
    const value = Number(action.value) || 0;
    if (action.kind === 'set_exact_price') {
      return `Set to ${value}`;
    }
    if (action.kind === 'increase_amount') {
      return `+${value}`;
    }
    if (action.kind === 'decrease_amount') {
      return `-${value}`;
    }
    if (action.kind === 'decrease_percent') {
      return `-${value}%`;
    }
    return `+${value}%`;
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

  private checkoutSlotMatchesOrder(slot: EventSlotOccurrenceDTO, query: EventCheckoutSlotsQuery): boolean {
    const endMs = this.sortableDateMs(slot.endAtIso || slot.startAtIso);
    if (!endMs) {
      return false;
    }
    const past = endMs <= Date.now();
    return query.order === 'past' ? past : !past;
  }

  private checkoutSlotOverlapsRange(slot: EventSlotOccurrenceDTO, query: EventCheckoutSlotsQuery): boolean {
    const start = this.dateOnlyMs((query.rangeStart || query.anchorDate || '').slice(0, 10));
    let end = this.dateOnlyMs((query.rangeEnd || '').slice(0, 10));
    if (this.checkoutQueryIsUpcomingFromDate(query, start, end)) {
      end = 0;
    }
    if (!start && !end) {
      return true;
    }
    const slotStart = this.sortableDateMs(slot.startAtIso);
    const slotEnd = this.sortableDateMs(slot.endAtIso || slot.startAtIso) || slotStart;
    if (start && slotEnd < start) {
      return false;
    }
    if (end && slotStart > end + 86_399_999) {
      return false;
    }
    return true;
  }

  private checkoutQueryIsUpcomingFromDate(query: EventCheckoutSlotsQuery, start: number, end: number): boolean {
    return start > 0
      && end > 0
      && start === end
      && query.view === 'day'
      && query.order !== 'past';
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

  private resolveHoursUntilStart(startAtIso: string): number {
    const startMs = this.sortableDateMs(startAtIso);
    return startMs ? Math.max(0, Math.round((startMs - Date.now()) / (60 * 60 * 1000))) : 0;
  }

  private formatCheckoutSlotTimeframe(slot: EventSlotOccurrenceDTO): string {
    const start = this.sortableDateMs(slot.startAtIso);
    const end = this.sortableDateMs(slot.endAtIso);
    if (!start || !end) {
      return slot.timeframe || '';
    }
    return `${new Date(start).toLocaleDateString('en-US')} · ${new Date(start).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })} - ${new Date(end).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`;
  }

  private roundMoney(value: number): number {
    return Math.round((Number(value) || 0) * 100) / 100;
  }

  private localEventCounterSnapshot(userId: string): LocalEventCounterSnapshot {
    return this.eventsRepository.queryUserEventCounterSnapshot(`${userId ?? ''}`.trim());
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
    const pendingUserIds = new Set((event.pendingMemberUserIds ?? []).map(id => id.trim()).filter(Boolean));
    const invitedUserIds = new Set((event.invitedMemberUserIds ?? []).map(id => id.trim()).filter(Boolean));
    const recipients = invitationOnly
      ? [...invitedUserIds].filter(userId => pendingUserIds.has(userId))
      : [
          ...(event.acceptedMemberUserIds ?? []),
          ...(event.pendingMemberUserIds ?? []),
          ...(event.invitedMemberUserIds ?? [])
        ];
    const actor = this.usersRepository.queryUserById(actorId);
    const createdAtIso = new Date().toISOString();
    const uniqueRecipients = [...new Set(recipients.map(id => id.trim()).filter(id => id && id !== actorId))];
    const records: NotificationRecord[] = uniqueRecipients.map(recipientUserId => ({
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
    if (!before || !after || this.eventAvailableCapacity(after) <= this.eventAvailableCapacity(before)) {
      return;
    }
    const eventId = `${after.id ?? before.id ?? ''}`.trim();
    if (!eventId) {
      return;
    }
    const eventTitle = `${after.title ?? before.title ?? eventId}`.trim() || eventId;
    const createdAtIso = new Date().toISOString();
    const recipientUserIds = [...new Set(
      (after.watchingUserIds ?? before.watchingUserIds ?? [])
        .map(userId => `${userId ?? ''}`.trim())
        .filter(userId => !!userId
          && !this.isAcceptedEventMember(after, userId)
          && this.localEventIsVisibleToWatcher(after, userId))
    )];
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
    if (!before) {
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

  private appendWatchlistEventUpdatedNotifications(
    actorUserId: string,
    event: ActivityEventRecord
  ): void {
    this.appendWatchlistUpdateNotifications(actorUserId, event, ['modified']);
  }

  private appendWatchlistUpdateNotifications(
    actorUserId: string,
    event: ActivityEventRecord,
    reasons: string[]
  ): void {
    if (this.localEventStatus(event) !== 'A') {
      return;
    }
    const actorId = `${actorUserId ?? ''}`.trim();
    const trackedUserIds = new Set([
      ...(event.acceptedMemberUserIds ?? []),
      ...(event.pendingMemberUserIds ?? []),
      ...(event.invitedMemberUserIds ?? []),
      ...(event.pendingRequestMemberUserIds ?? []),
      actorId
    ].map(userId => `${userId ?? ''}`.trim()).filter(Boolean));
    const recipientUserIds = [...new Set((event.watchingUserIds ?? [])
      .map(userId => `${userId ?? ''}`.trim())
      .filter(userId => !!userId
        && !trackedUserIds.has(userId)
        && this.localEventIsVisibleToWatcher(event, userId)))];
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
    const context = this.memberNotificationContext(event, joinedUserId);
    if (!context)
      return;
    const { memberUserId, eventId, member, memberName, eventTitle, memberListOpen } = context;
    const recipientUserIds = [...new Set([String(event.creatorUserId ?? '').trim(), ...(event.adminIds ?? []).map(id => String(id ?? '').trim()), ...(memberListOpen ? (event.acceptedMemberUserIds ?? []).map(id => String(id ?? '').trim()) : [])].filter(id => id && id !== memberUserId))];
    if (recipientUserIds.length === 0) {
      return;
    }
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
    const context = this.memberNotificationContext(event, acceptedUserId);
    if (!context)
      return;
    const { memberUserId, eventId, member, memberName, eventTitle, memberListOpen } = context;
    const recipientUserIds = [...new Set([String(event.creatorUserId ?? '').trim(), ...(event.adminIds ?? []).map(id => String(id ?? '').trim()), ...(memberListOpen ? [...(event.acceptedMemberUserIds ?? []), ...(event.pendingMemberUserIds ?? []), ...(event.invitedMemberUserIds ?? [])].map(id => String(id ?? '').trim()) : [])].filter(id => id && id !== memberUserId))];
    if (recipientUserIds.length === 0) {
      return;
    }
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
    const normalizedMemberUserId = memberUserId.trim();
    const eventId = `${event.id ?? ''}`.trim();
    if (!normalizedMemberUserId || !eventId) {
      return;
    }
    const member = this.usersRepository.queryUserById(normalizedMemberUserId);
    const memberName = `${member?.name ?? normalizedMemberUserId}`.trim() || normalizedMemberUserId;
    const eventTitle = `${event.title ?? eventId}`.trim() || eventId;
    const recipientUserIds = [...new Set([
      `${event.creatorUserId ?? ''}`.trim(),
      ...(event.adminIds ?? []).map(userId => `${userId ?? ''}`.trim())
    ].filter(userId => userId && userId !== normalizedMemberUserId))];
    if (recipientUserIds.length === 0) {
      return;
    }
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
    beforeCounters: LocalEventCounterSnapshot,
    additionalDirections: UserMenuCounterDeltasDto | null = null
  ): Promise<EventParticipationActionResultDTO | null> {
    if (!result) {
      return null;
    }
    const eventDelta = this.localEventCounterDelta(beforeCounters, this.localEventCounterSnapshot(userId));
    if (eventDelta) {
      await this.usersService.patchUserActivityCounterDeltas(userId, eventDelta);
    }
    return {
      ...result,
      counterDelta: this.mergeLocalCounterDirections(eventDelta, additionalDirections)
    };
  }

  private mergeLocalCounterDirections(
    first: UserMenuCounterDeltasDto | null,
    second: UserMenuCounterDeltasDto | null
  ): UserMenuCounterDeltasDto | null {
    if (!first && !second) {
      return null;
    }
    const merged: UserMenuCounterDeltasDto = { ...(first ?? {}), ...(second ?? {}) };
    for (const group of ['chat', 'event', 'asset'] as const) {
      const nested = { ...(first?.[group] ?? {}), ...(second?.[group] ?? {}) };
      if (Object.keys(nested).length > 0) {
        (merged as Record<string, unknown>)[group] = nested;
      }
    }
    return merged;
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
      sourceId: `${sourceId ?? ''}`.trim(),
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

  async createCheckoutSession(request: EventCheckoutRequest): Promise<EventCheckoutSession | null> {
    return this.withRouteDelay(LocalEventsService.EVENTS_CHECKOUT_ROUTE, async (): Promise<EventCheckoutSession | null> => {
      const session: EventCheckoutSession = {
        id: `checkout-${Date.now()}`,
        provider: 'dummy',
        mode: 'dummy',
        status: 'approved',
        amount: Math.max(0, Number(request.totalAmount) || 0),
        currency: request.currency?.trim() || 'USD',
        paymentUrl: null
      };
      await this.saveCheckoutBasketRecord(
        this.withCheckoutBasketState(request, 'confirmed', session.id)
      );
      return session;
    });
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
      await this.saveCheckoutBasketRecord(this.withCheckoutBasketState(request, 'pay', session.id));
      this.affiliateRepository.recordPayment(request.userId, session.id, session.currency, session.amount, 0, false, request.sourceId,
        this.eventsRepository.peekKnownItemById(request.userId, request.sourceId)?.creatorUserId
          ?? this.assetsRepository.peekAssetById(request.sourceId)?.ownerUserId);
      await this.affiliateRepository.flushToIndexedDb();
      return session;
    });
  }

  async payCheckoutSession(
    request: EventCheckoutRequest,
    paymentSessionId: string
  ): Promise<EventCheckoutSession | null> {
    return this.withRouteDelay(LocalEventsService.EVENTS_CHECKOUT_ROUTE, async (): Promise<EventCheckoutSession | null> => {
      if (this.eventsRepository.peekKnownItemById(request.userId, request.sourceId)?.cancelled) throw new Error('event.cancelled');
      const session: EventCheckoutSession = {
        id: paymentSessionId.trim() || `checkout-${Date.now()}`,
        provider: 'dummy',
        mode: 'dummy',
        status: 'approved',
        amount: Math.max(0, Number(request.totalAmount) || 0),
        currency: request.currency?.trim() || 'USD',
        paymentUrl: null
      };
      await this.saveCheckoutBasketRecord(
        this.withCheckoutBasketState(request, 'pay', session.id)
      );
      this.affiliateRepository.recordPayment(request.userId, session.id, session.currency, session.amount, 0, true, request.sourceId,
        this.eventsRepository.peekKnownItemById(request.userId, request.sourceId)?.creatorUserId);
      await this.affiliateRepository.flushToIndexedDb();
      return session;
    });
  }

  private withCheckoutBasketState(
    request: EventCheckoutRequest,
    checkoutState: EventCheckoutState,
    checkoutSessionId: string
  ): EventCheckoutRequest {
    const normalizedSessionId = checkoutSessionId.trim();
    return {
      ...request,
      checkoutState,
      basketItems: (request.basketItems ?? []).map(item => ({
        ...item,
        status: checkoutState ?? item.status,
        checkoutSessionId: item.checkoutSessionId?.trim() || normalizedSessionId
      }))
    };
  }

  countTicketItemsByUser(userId: string): number {
    return this.eventsRepository.countTicketItemsByUser(userId);
  }

  countPendingFeedbackByUser(userId: string, feedbackUnlockDelayMs: number): number {
    return this.eventsRepository.countPendingFeedbackByUser(userId, feedbackUnlockDelayMs);
  }

  private resolveDemoActivityUserId(userId: string): string {
    const normalizedUserId = userId.trim();
    if (normalizedUserId) {
      return normalizedUserId;
    }
    return this.usersRepository.queryAllUsers()[0]?.id ?? '';
  }
}
