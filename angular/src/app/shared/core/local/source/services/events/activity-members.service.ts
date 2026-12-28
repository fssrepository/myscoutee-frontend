import { partitionEventInvitesByCapacity } from '../../../../base/services/events/activity-invite-capacity.policy';
import { secureRandomUuid } from '@fssrepository/myscoutee-base/app/shared/core/common/secure-random';
import { UiDateUtils } from '@fssrepository/myscoutee-components';
import { PartnerIntegrationRepository } from '../../repositories/integrations/partner-integration.repository';
import { Injectable, inject } from '@angular/core';

import { ActivityUtils } from '../../../../base/activity-utils';
import { tournamentParticipationLocked } from '../../../../common/tournament-group-count';
import { ActivityResourceBuilder } from '../../../../base/builders';
import type { UserDto } from '../../../../contracts/accounts/workspace-user.interface';
import type { ActivityMemberRecord } from '../../entity/common/activity.entity';
import type { NotificationRecord } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/notifications/notification.entity';
import { LocalRouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/local/source/services/platform/route-delay.service';
import { LocalActivityMembersRepository } from '../../repositories/events/activity-members.repository';
import { LocalAssetsRepository } from '../../repositories/assets/assets.repository';
import { LocalEventsRepository } from '../../repositories/events/events.repository';
import { LocalEventCheckoutBasketsRepository } from '../../repositories/events/event-checkout-baskets.repository';
import { WorkspaceNotificationsRepository } from '../../repositories/notifications/workspace-notifications.repository';
import { WorkspaceContactsRepository } from '../../repositories/accounts/workspace-contacts.repository';
import { WorkspaceChatsRepository } from '../../repositories/chat/workspace-chats.repository';
import { LocalAssetTicketsRepository } from '../../repositories/assets/asset-tickets.repository';
import { WorkspaceUserProfileStore } from '../../../../../ui/context/stores/profile/workspace-user-profile.store';
import { WorkspaceUsersRepository } from '../../repositories/accounts/workspace-users.repository';
import { LocalActivityResourcesService } from './activity-resources.service';
import {
  LocalActivityMembersBuilder,
  WorkspaceUsersMapper,
  type ActivityMemberProfileFallback,
  type LocalActivityMembersOwnerSnapshot
} from '../../mappers';
import { LocalUserRealtimeSnapshotBuilder } from '../../builders';
import type {
  ActivityMemberActionResultDTO,
  ActivityMemberDTO,
  ActivityMemberOwnerRef,
  ActivityMemberSyncKnownItemDTO,
  ActivityMembersQueryOptions,
  ActivityMembersSyncResultDTO,
  ActivityMembersSummaryDto
} from '../../../../contracts/common/activity.interface';

@Injectable({
  providedIn: 'root'
})
export class LocalActivityMembersService extends LocalRouteDelayService {
  private readonly userProfileStore = inject(WorkspaceUserProfileStore);
  private readonly affiliateRepository = inject(PartnerIntegrationRepository);
  private static readonly MEMBERS_ROUTE = '/activities/events/members';
  private readonly activityMembersRepository = inject(LocalActivityMembersRepository);
  private readonly assetsRepository = inject(LocalAssetsRepository);
  private readonly localUsersRepository = inject(WorkspaceUsersRepository);
  private readonly eventsRepository = inject(LocalEventsRepository);
  private readonly eventCheckoutBasketsRepository = inject(LocalEventCheckoutBasketsRepository);
  private readonly notificationsRepository = inject(WorkspaceNotificationsRepository);
  private readonly chatsRepository = inject(WorkspaceChatsRepository);
  private readonly contacts = inject(WorkspaceContactsRepository);

  async inviteChatMembers(actor: string, roomId: string, userIds: readonly string[], message?: string) {
    return this.withRouteDelay(LocalActivityMembersService.MEMBERS_ROUTE, async () => {
      const invited = this.contacts.inviteChatMembers(actor, roomId, userIds, message);
      await this.contacts.flushToIndexedDb();
      return { ...invited, members: [], rejections: [] };
    });
  }

  private readonly assetTicketsRepository = inject(LocalAssetTicketsRepository);
  private readonly activityResourcesService = inject(LocalActivityResourcesService);

  private visibleMembers(members: ActivityMemberDTO[], actor = this.userProfileStore.activeUserId()): ActivityMemberDTO[] {
    return members.filter(member => !this.localUsersRepository.isHiddenPeer(actor, member.userId));
  }

  peekMembersByOwner(owner: ActivityMemberOwnerRef): ActivityMemberDTO[] {
    return this.visibleMembers(this.entriesFromRecords(this.activityMembersRepository.peekRecordsByOwner(owner), owner));
  }

  async queryMembersByOwner(
    owner: ActivityMemberOwnerRef,
    options?: ActivityMembersQueryOptions
  ): Promise<ActivityMemberDTO[]> {
    const [, response] = await Promise.all([
      this.waitForRouteDelay(LocalActivityMembersService.MEMBERS_ROUTE),
      (async (): Promise<ActivityMemberDTO[]> => {
        return this.loadMembersByOwner(owner, options);
      })()
    ]);
    return response;
  }

  async syncMembersByOwner(
    owner: ActivityMemberOwnerRef,
    knownItems: readonly ActivityMemberSyncKnownItemDTO[],
    options?: ActivityMembersQueryOptions,
    signal?: AbortSignal
  ): Promise<ActivityMembersSyncResultDTO> {
    this.throwIfAborted(signal);
    signal?.throwIfAborted();
    const [, response] = await Promise.all([
      this.waitForRouteDelay(LocalActivityMembersService.MEMBERS_ROUTE),
      (async (): Promise<ActivityMembersSyncResultDTO> => {
        this.throwIfAborted(signal);
        const current = await this.loadMembersByOwner(owner, options);
        const currentById = new Map(current.map(member => [member.id, member] as const));
        const knownRevisionsById = new Map(knownItems
          .map(item => [`${item.id ?? ''}`.trim(), `${item.revision ?? ''}`] as const)
          .filter(([id]) => id.length > 0));
        const upserts = current.filter(member => {
          const knownRevision = knownRevisionsById.get(member.id);
          return knownRevision === undefined || knownRevision !== this.memberRevision(member);
        });
        const removedIds = [...knownRevisionsById.keys()].filter(id => !currentById.has(id));
        return {
          upserts,
          removedIds,
          total: current.length
        };
      })()
    ]);
    signal?.throwIfAborted();
    return response;
  }

  async loadMembersByOwner(
    owner: ActivityMemberOwnerRef,
    options?: ActivityMembersQueryOptions
  ): Promise<ActivityMemberDTO[]> {
    const scopedAssetMembers = this.scopedAssetMembers(owner, options);
    if (scopedAssetMembers) {
      return this.visibleMembers(LocalActivityMembersBuilder.sortEntriesForManagement(scopedAssetMembers));
    }
    return this.visibleMembers(this.entriesFromRecords(await this.activityMembersRepository.queryRecordsByOwner(owner, options), owner));
  }

  peekSummaryByOwner(owner: ActivityMemberOwnerRef): ActivityMembersSummaryDto | null {
    return this.summaryFromOwner(owner);
  }

  async querySummariesByOwners(owners: readonly ActivityMemberOwnerRef[]): Promise<ActivityMembersSummaryDto[]> {
    const [, response] = await Promise.all([
      this.waitForRouteDelay(LocalActivityMembersService.MEMBERS_ROUTE),
      (async (): Promise<ActivityMembersSummaryDto[]> => {
        return this.activityMembersRepository.normalizeOwners(owners)
          .map(owner => this.summaryFromOwner(owner))
          .filter((summary): summary is ActivityMembersSummaryDto => Boolean(summary));
      })()
    ]);
    return response;
  }

  async replaceMembersByOwner(
    owner: ActivityMemberOwnerRef,
    members: readonly ActivityMemberDTO[],
    capacityTotal?: number | null,
    actorUserId = '',
    options?: ActivityMembersQueryOptions
  ): Promise<void> {
    const [, response] = await Promise.all([
      this.waitForRouteDelay(LocalActivityMembersService.MEMBERS_ROUTE),
      this.writeMembersByOwner(owner, members, capacityTotal, actorUserId, options)
    ]);
    return response;
  }

  /** Undelayed owner operation for an aggregate local request. */
  async writeMembersByOwner(
    owner: ActivityMemberOwnerRef,
    members: readonly ActivityMemberDTO[],
    capacityTotal?: number | null,
    actorUserId = '',
    options?: ActivityMembersQueryOptions
  ): Promise<void> {
    const normalizedOwner = this.activityMembersRepository.normalizeOwnerRef(owner);
    if (!normalizedOwner) {
      return;
    }

    const previousRecords = this.activityMembersRepository.peekRecordsByOwner(normalizedOwner);
    const hidden = (userId: string) => this.localUsersRepository.isHiddenPeer(actorUserId, userId);
    if (members.some(member => hidden(member.userId))) throw new Error('Forbidden');
    const retainedHidden = previousRecords.filter(record => hidden(record.userId));
    const previousMembers = this.entriesFromRecords(previousRecords, normalizedOwner);
    if (normalizedOwner.ownerType === 'event') {
      const existing = new Set(previousRecords.map(record => record.userId));
      const additions = members.filter(member => member.status === 'pending' && member.requestKind === 'invite' && !existing.has(member.userId));
      if (additions.length) {
        const conflicts = this.activityMembersRepository.eventInviteConflict(previousRecords, additions.map(member => member.userId));
        if (additions.some(member => conflicts(member.userId))) throw new Error('Forbidden');
        if (retainedHidden.length && partitionEventInvitesByCapacity(previousMembers, additions, capacityTotal ?? 0).rejections.length) {
          throw new Error('capacity-full');
        }
      }
    }
    const existingRecordsById = new Map(previousRecords.map(record => [record.id, record] as const));
    const organizerInvitation = normalizedOwner.ownerType === 'event'
      && this.canManageOwnerMembers(normalizedOwner, previousMembers, actorUserId, options);
    const invitationEvent = normalizedOwner.ownerType === 'event'
      ? this.eventsRepository.peekKnownItemById(actorUserId, normalizedOwner.ownerId) : null;
    if (organizerInvitation) {
      const retained = new Set(members.filter(member => !['deleted', 'removed', 'suppressed'].includes(member.status)).map(member => member.userId));
      for (const member of previousMembers) {
        if (member.userId !== actorUserId && !retained.has(member.userId) && !hidden(member.userId)) {
          this.affiliateRepository.cancelEventPayments(normalizedOwner.ownerId, member.userId, true);
        }
      }
      await this.affiliateRepository.flushToIndexedDb();
    }
    const records = members.map(member => {
      const previous = existingRecordsById.get(member.id) ?? null;
      const next = LocalActivityMembersBuilder.toRecord(normalizedOwner, member, previous);
      // These audit fields are owned by the command, not by the submitted member DTO.
      next.eventVipInvitation = previous?.eventVipInvitation === true;
      next.eventVipAcceptedAtIso = previous?.eventVipAcceptedAtIso ?? null;
      next.eventVipOfferedAtIso = previous?.eventVipOfferedAtIso ?? null;
      next.eventVipOfferedPricing = previous?.eventVipOfferedPricing ?? null;
      next.eventVipPriceAudit = previous?.eventVipPriceAudit ?? [];
      if (normalizedOwner.ownerType === 'event' && member.status === 'pending'
          && member.requestKind === 'invite'
          && !(previous?.status === 'pending' && previous.requestKind === 'invite')) {
        next.eventVipInvitation = organizerInvitation;
        next.eventVipAcceptedAtIso = null;
        next.eventVipOfferedAtIso = organizerInvitation ? next.updatedAtIso : null;
        next.eventVipOfferedPricing = organizerInvitation ? structuredClone(invitationEvent?.pricing ?? null) : null;
        if (organizerInvitation) {
          next.eventVipPriceAudit = [...next.eventVipPriceAudit, {
            invitationId: `${normalizedOwner.ownerId}:${member.userId}:${next.eventVipOfferedAtIso}`,
            action: 'offered', actorUserId, atIso: next.updatedAtIso, pricing: next.eventVipOfferedPricing
          }];
        }
      }
      return next;
    });
    records.push(...retainedHidden);
    const ownerSnapshot = this.ownerSnapshotFromOwner(normalizedOwner);
    this.activityMembersRepository.replaceRecordsByOwner(
      normalizedOwner,
      records,
      capacityTotal ?? ownerSnapshot?.capacityTotal ?? null
    );
    if (normalizedOwner.ownerType === 'event') {
      this.eventsRepository.synchronizeEventMemberProjection(normalizedOwner.ownerId);
      this.synchronizeEventCountersForUsers([
        ...previousMembers.map(member => member.userId),
        ...members.map(member => member.userId),
        actorUserId
      ]);
      const previousInvites = new Set(previousMembers
        .filter(member => member.status === 'pending' && this.isInvitation(member))
        .map(member => member.userId));
      const newInvitees = records.filter(member => member.status === 'pending'
        && member.requestKind === 'invite' && member.userId !== actorUserId
        && !previousInvites.has(member.userId));
      if (invitationEvent && newInvitees.length) {
        const actor = this.localUsersRepository.queryUserById(actorUserId);
        const occurrenceId = crypto.randomUUID();
        this.notificationsRepository.append(newInvitees.map(member => ({
          id: `event-invite:${normalizedOwner.ownerId}:${member.userId}:${occurrenceId}`,
          recipientUserId: member.userId,
          kind: 'event-invite',
          category: 'event',
          title: invitationEvent.title,
          message: `You are invited to ${invitationEvent.title}.`,
          createdAtIso: member.updatedAtIso,
          readAtIso: null,
          senderUserId: actorUserId || null,
          senderName: actor?.name ?? null,
          senderAvatarUrl: actor?.images?.[0] ?? null,
          actionPath: '/game',
          sourceType: 'event',
          sourceId: normalizedOwner.ownerId,
          payload: {
            eventId: normalizedOwner.ownerId,
            eventTitle: invitationEvent.title,
            eventScope: 'invitations',
            invitationOccurrenceId: occurrenceId,
            location: invitationEvent.location ?? '',
            startAtIso: invitationEvent.startAtIso ?? '',
            notification_message_key: invitationEvent.location
              ? 'notification.kind.event-invite.message.location'
              : 'notification.kind.event-invite.message'
          }
        })));
      }
      await this.finalizeNewlyAcceptedEventReservations(normalizedOwner, previousMembers, members);
      this.assetTicketsRepository.synchronizeForEvent(normalizedOwner.ownerId);
      await this.notificationsRepository.flushToIndexedDb();
    }
    if (normalizedOwner.ownerType === 'group') {
      this.eventsRepository.syncTournamentStagePending(
        `${options?.eventId ?? ''}`.trim(),
        `${options?.subEventId ?? ''}`.trim()
      );
    }
  }

  async applyMemberAction(
    owner: ActivityMemberOwnerRef,
    actorUserId: string,
    targetUserId: string,
    action: 'restore' | 'accept' | 'remove' | 'disqualify' | 'reinstate' | 'grant-vote' | 'revoke-vote' | 'promote-admin' | 'revoke-admin' | 'take-over' | 'step-down-admin' | 'set-organizer-only' | 'set-participant',
    reason?: string | null,
    options?: ActivityMembersQueryOptions
  ): Promise<ActivityMemberActionResultDTO> {
    if (this.localUsersRepository.isHiddenPeer(actorUserId, targetUserId)) throw new Error('Forbidden');
    const members = await this.applyMemberActionEntries(
      owner,
      actorUserId,
      targetUserId,
      action,
      reason,
      options
    );
    const actor = this.localUsersRepository.queryUserById(actorUserId.trim());
    return {
      members: this.visibleMembers(members, actorUserId),
      counterOverrides: actor
        ? LocalUserRealtimeSnapshotBuilder.menuCountersForUser(WorkspaceUsersMapper.toDto(actor))
        : null
    };
  }

  private async applyMemberActionEntries(
    owner: ActivityMemberOwnerRef,
    actorUserId: string,
    targetUserId: string,
    action: 'restore' | 'accept' | 'remove' | 'disqualify' | 'reinstate' | 'grant-vote' | 'revoke-vote' | 'promote-admin' | 'revoke-admin' | 'take-over' | 'step-down-admin' | 'set-organizer-only' | 'set-participant',
    reason?: string | null,
    options?: ActivityMembersQueryOptions
  ): Promise<ActivityMemberDTO[]> {
    const [, response] = await Promise.all([
      this.waitForRouteDelay(LocalActivityMembersService.MEMBERS_ROUTE),
      (async (): Promise<ActivityMemberDTO[]> => {
        void reason;
        const normalizedOwner = this.activityMembersRepository.normalizeOwnerRef(owner);
        const normalizedTargetUserId = targetUserId.trim();
        if (!normalizedOwner || !normalizedTargetUserId) {
          return normalizedOwner ? this.peekMembersByOwner(normalizedOwner) : [];
        }
        const previousRecords = this.activityMembersRepository.peekRecordsByOwner(normalizedOwner);
        const scopedAssetMembers = this.scopedAssetMembers(normalizedOwner, options);
        const previousMembers = scopedAssetMembers
          ? LocalActivityMembersBuilder.sortEntriesForManagement(scopedAssetMembers)
          : this.entriesFromRecords(previousRecords, normalizedOwner);
        const normalizedActorUserId = actorUserId.trim();
        const normalizedTargetMemberId = `${options?.targetMemberId ?? ''}`.trim();
        const targetMember = previousMembers.find(member =>
          member.userId === normalizedTargetUserId
          && (!normalizedTargetMemberId || member.id === normalizedTargetMemberId)
        ) ?? null;
        const actorCanManage = this.canManageOwnerMembers(
          normalizedOwner,
          previousMembers,
          normalizedActorUserId,
          options
        );
        const targetIsInvitation = targetMember?.status === 'pending'
          && this.isInvitation(targetMember);
        const actorOwnsInvitation = targetIsInvitation
          && targetMember?.invitedByUserId?.trim() === normalizedActorUserId;
        const actorIsInvitee = targetIsInvitation
          && normalizedActorUserId === normalizedTargetUserId;
        const targetIsApprovalRequest = targetMember?.status === 'pending'
          && targetMember.requestKind !== 'payment'
          && !targetIsInvitation;
        const organizerParticipationAction = action === 'set-organizer-only' || action === 'set-participant';
        if (organizerParticipationAction
            && (normalizedOwner.ownerType === 'group' || normalizedOwner.ownerType === 'subEvent')) {
          const event = this.eventsRepository.peekKnownItemById(normalizedActorUserId, `${options?.eventId ?? ''}`.trim());
          const stage = event?.subEvents?.find(item => item.id === options?.subEventId);
          if (!stage || tournamentParticipationLocked(stage)) {
            return previousMembers;
          }
        }
        const organizerParticipationAllowed = organizerParticipationAction
          && normalizedActorUserId === normalizedTargetUserId
          && (actorCanManage || scopedAssetMembers != null)
          && (targetMember?.status === 'accepted' || targetMember?.status === 'pending');
        const removingOwnAcceptedMembership = action === 'remove'
          && targetMember?.status === 'accepted'
          && normalizedActorUserId === normalizedTargetUserId
          && targetMember.role !== 'Admin'
          && targetMember.role !== 'Manager';
        const withdrawingOwnApprovalRequest = action === 'remove'
          && targetIsApprovalRequest
          && normalizedActorUserId === normalizedTargetUserId;
        const actionAllowed = organizerParticipationAction
          ? organizerParticipationAllowed
          : action === 'accept'
          ? (
            (actorIsInvitee && targetIsInvitation)
            || (actorCanManage && targetIsApprovalRequest)
          )
          : action === 'remove'
            ? (
              actorIsInvitee
              || actorOwnsInvitation
              || (actorCanManage && !targetIsInvitation)
              || removingOwnAcceptedMembership
              || withdrawingOwnApprovalRequest
            )
            : actorCanManage;
        if (!targetMember || !actionAllowed) {
          return previousMembers;
        }
        if (normalizedOwner.ownerType === 'event'
            && action === 'accept'
            && targetIsApprovalRequest
            && this.eventsRepository.isTournamentAdmissionLocked(normalizedOwner.ownerId)) {
          throw new Error('event.tournament.registration.closed.message');
        }
        const nowIso = UiDateUtils.toIsoDateTime(new Date());
        const approvalBasket = normalizedOwner.ownerType === 'event' && action === 'accept' && targetIsApprovalRequest
          ? await this.eventCheckoutBasketsRepository.loadBasketByEvent(normalizedTargetUserId, normalizedOwner.ownerId)
          : null;
        const awaitingPayment = Boolean(approvalBasket && approvalBasket.totalAmount > 0 && !approvalBasket.checkoutSessionId);
        const nextMembers = previousMembers.map(member => {
          const targetExactMember = member.id === targetMember?.id;
          const targetOrganizerScope = organizerParticipationAction
            && member.userId === normalizedTargetUserId;
          if (!targetExactMember && !targetOrganizerScope) {
            return member;
          }
          const acceptingOwnManagedInvitation = action === 'accept'
            && normalizedOwner.ownerType !== 'event'
            && normalizedActorUserId === normalizedTargetUserId
            && this.isInvitation(member);
          if (acceptingOwnManagedInvitation
              && !this.canManageOwnerMembers(
                normalizedOwner,
                previousMembers,
                member.invitedByUserId?.trim() ?? '',
                options
              )) {
            return {
              ...member,
              status: 'pending' as const,
              pendingSource: 'member' as const,
              requestKind: 'approval' as const,
              invitedByActiveUser: false,
              actionAtIso: nowIso
            };
          }
          if (action === 'accept' && member.status === 'pending'
              && (
                member.requestKind === 'join'
                || member.requestKind === 'approval'
                || acceptingOwnManagedInvitation
              )) {
            return {
              ...member,
              status: awaitingPayment ? 'pending' as const : 'accepted' as const,
              pendingSource: awaitingPayment ? 'member' as const : null,
              requestKind: awaitingPayment ? 'payment' as const : null,
              invitedByUserId: null,
              invitedByActiveUser: false,
              actionAtIso: nowIso
            };
          }
          if (action === 'remove') {
            return null;
          }
          if (action === 'disqualify' && member.status === 'accepted') {
            return {
              ...member,
              status: 'disqualified' as const,
              pendingSource: null,
              requestKind: null,
              invitedByUserId: null,
              invitedByActiveUser: false,
              actionAtIso: nowIso
            };
          }
          if (action === 'reinstate' && member.status === 'disqualified') {
            return {
              ...member,
              status: 'accepted' as const,
              pendingSource: null,
              requestKind: null,
              invitedByUserId: null,
              invitedByActiveUser: false,
              actionAtIso: nowIso
            };
          }
          if (action === 'promote-admin' && member.status === 'accepted' && member.role !== 'Admin') {
            return {
              ...member,
              role: 'Admin' as const,
              actionAtIso: nowIso
            };
          }
          if (action === 'step-down-admin'
              && member.status === 'accepted'
              && (member.role === 'Admin' || member.role === 'Manager')) {
            return {
              ...member,
              role: 'Member' as const,
              actionAtIso: nowIso
            };
          }
          if (action === 'set-organizer-only' || action === 'set-participant') {
            return {
              ...member,
              organizerOnly: action === 'set-organizer-only',
              actionAtIso: nowIso
            };
          }
          return member;
        }).filter((member): member is ActivityMemberDTO => member !== null);
        const changed = nextMembers.length !== previousMembers.length
          || nextMembers.some((member, index) =>
            member.status !== previousMembers[index]?.status
            || member.role !== previousMembers[index]?.role
            || member.pendingSource !== previousMembers[index]?.pendingSource
            || member.requestKind !== previousMembers[index]?.requestKind
            || member.invitedByUserId !== previousMembers[index]?.invitedByUserId
            || member.organizerOnly !== previousMembers[index]?.organizerOnly);
        if (!changed) {
          return previousMembers;
        }
        if (scopedAssetMembers) {
          if (organizerParticipationAction) {
            const nextMember = nextMembers.find(member => member.userId === normalizedTargetUserId);
            if (!nextMember) {
              return previousMembers;
            }
            const existingTargetRecord = previousRecords.find(record => record.userId === normalizedTargetUserId) ?? null;
            const nextTargetRecord = LocalActivityMembersBuilder.toRecord(
              normalizedOwner,
              nextMember,
              existingTargetRecord
            );
            this.activityMembersRepository.replaceRecordsByOwner(
              normalizedOwner,
              [
                ...previousRecords.filter(record => record.userId !== normalizedTargetUserId),
                nextTargetRecord
              ],
              this.ownerSnapshotFromOwner(normalizedOwner)?.capacityTotal ?? null
            );
            return LocalActivityMembersBuilder.sortEntriesForManagement(
              this.scopedAssetMembers(normalizedOwner, options) ?? []
            );
          }
          if (action !== 'accept' && action !== 'remove') {
            return previousMembers;
          }
          const eventId = `${options?.eventId ?? ''}`.trim();
          const subEventId = `${options?.subEventId ?? ''}`.trim();
          const authorizationEventId = ActivityResourceBuilder.authorizationEventId(eventId, subEventId);
          const persisted = this.assetsRepository.applyScopedAssetMemberAction(
            normalizedOwner.ownerId,
            [eventId, authorizationEventId],
            subEventId,
            normalizedTargetUserId,
            targetMember.id,
            action
          );
          if (!persisted) {
            return previousMembers;
          }
          return LocalActivityMembersBuilder.sortEntriesForManagement(
            this.scopedAssetMembers(normalizedOwner, options) ?? []
          );
        }
        if (awaitingPayment) {
          await this.eventCheckoutBasketsRepository.updateBasketState({
            userId: normalizedTargetUserId, sourceId: normalizedOwner.ownerId,
            checkoutState: 'approved', resultState: 'pending'
          });
        }
        if (normalizedOwner.ownerType === 'event' && action === 'remove'
            && normalizedActorUserId !== normalizedTargetUserId) {
          this.affiliateRepository.cancelEventPayments(normalizedOwner.ownerId, normalizedTargetUserId, true);
          await this.affiliateRepository.flushToIndexedDb();
        }
        const previousRecordsById = new Map(previousRecords.map(record => [record.id, record] as const));
        const nextRecords = nextMembers.map(member => LocalActivityMembersBuilder.toRecord(
          normalizedOwner,
          member,
          previousRecordsById.get(member.id) ?? null
        ));
        const ownerSnapshot = this.ownerSnapshotFromOwner(normalizedOwner);
        this.activityMembersRepository.replaceRecordsByOwner(
          normalizedOwner,
          nextRecords,
          ownerSnapshot?.capacityTotal ?? null
        );
        if (normalizedOwner.ownerType === 'event') {
          if (action === 'remove' && targetMember.status === 'accepted') {
            this.removeGeneratedTournamentRoomParticipation(
              normalizedOwner.ownerId,
              targetMember,
              nowIso
            );
            await this.activityResourcesService.removeManagedResourcesForRemovedEventMember(
              normalizedOwner.ownerId,
              targetMember.userId,
              normalizedActorUserId
            );
          } else if (
            (action === 'disqualify' && targetMember.status === 'accepted')
            || (action === 'reinstate' && targetMember.status === 'disqualified')
          ) {
            this.updateGeneratedTournamentRoomParticipationStatus(
              normalizedOwner.ownerId,
              targetMember,
              action,
              nowIso
            );
          }
          const refreshedEvent = this.eventsRepository.synchronizeEventMemberProjection(normalizedOwner.ownerId);
          this.synchronizeEventCountersForUsers([
            ...previousMembers.map(member => member.userId),
            ...nextMembers.map(member => member.userId),
            normalizedActorUserId
          ]);
          await this.finalizeNewlyAcceptedEventReservations(normalizedOwner, previousMembers, nextMembers);
          this.assetTicketsRepository.synchronizeForMemberChange(
            normalizedOwner.ownerId,
            normalizedTargetUserId
          );
          if (action === 'accept' && targetIsApprovalRequest && actorCanManage) {
            this.appendMemberApprovedNotification(
              normalizedOwner.ownerId,
              normalizedTargetUserId,
              normalizedActorUserId,
              nowIso
            );
          }
          const systemMessage = this.eventMembershipSystemMessage(
            action,
            targetMember,
            nextMembers.find(member => member.userId === normalizedTargetUserId) ?? null,
            normalizedActorUserId
          );
          if (refreshedEvent && systemMessage) {
            if (action === 'accept') {
              this.chatsRepository.syncPublishedMainEventChat(refreshedEvent);
            } else {
              this.chatsRepository.syncExistingEventChat(refreshedEvent);
            }
            this.chatsRepository.appendEventSystemMessage(
              normalizedOwner.ownerId,
              normalizedTargetUserId,
              systemMessage.text,
              systemMessage.kind,
              nowIso
            );
          }
          if (refreshedEvent && action === 'accept' && !awaitingPayment) {
            this.appendEventMemberJoinedNotifications(
              refreshedEvent,
              nextMembers.find(member => member.userId === normalizedTargetUserId) ?? targetMember,
              nextMembers.filter(member => member.status === 'accepted'),
              nowIso
            );
          }
          if (refreshedEvent && action === 'remove' && targetMember.status === 'accepted') {
            this.appendEventMemberRemovedNotifications(
              refreshedEvent,
              targetMember,
              normalizedActorUserId,
              nextMembers.filter(member => member.status === 'accepted'),
              nowIso
            );
          } else if (
            refreshedEvent
            && (
              (action === 'disqualify' && targetMember.status === 'accepted')
              || (action === 'reinstate' && targetMember.status === 'disqualified')
            )
          ) {
            this.appendEventMemberStatusChangedNotifications(
              refreshedEvent,
              targetMember,
              action,
              normalizedActorUserId,
              nextMembers.filter(member => member.status === 'accepted'),
              nowIso
            );
          }
        }
        if (
          normalizedOwner.ownerType === 'event'
          && action === 'remove'
          && targetIsInvitation
        ) {
          this.notificationsRepository.markUnreadBySource(
            normalizedTargetUserId,
            'event-invite',
            'event',
            normalizedOwner.ownerId
          );
        }
        if (normalizedOwner.ownerType === 'group' || normalizedOwner.ownerType === 'subEvent') {
          if (action === 'remove' && targetMember.status === 'accepted') {
            this.chatsRepository.leaveActivityRoom(normalizedOwner, normalizedTargetUserId, nowIso);
            await this.chatsRepository.flushToIndexedDb();
          } else if (action === 'accept' && nextMembers.some(member =>
            member.userId === normalizedTargetUserId && member.status === 'accepted')) {
            this.chatsRepository.joinActivityRooms([normalizedOwner], normalizedTargetUserId);
            await this.chatsRepository.flushToIndexedDb();
          }
        }
        if (normalizedOwner.ownerType === 'group') {
          this.eventsRepository.syncTournamentStagePending(
            `${options?.eventId ?? ''}`.trim(),
            `${options?.subEventId ?? ''}`.trim()
          );
        }
        return this.entriesFromRecords(nextRecords, normalizedOwner);
      })()
    ]);
    return response;
  }

  private removeGeneratedTournamentRoomParticipation(
    parentEventId: string,
    removedMember: ActivityMemberDTO,
    removedAtIso: string
  ): void {
    const rooms = this.eventsRepository.queryGeneratedTournamentRoomsByParent(parentEventId);
    if (rooms.length === 0) {
      return;
    }
    const removedRoomRecords = this.activityMembersRepository.markAcceptedEventMembersRemoved(
      rooms.map(room => room.id),
      removedMember.userId,
      removedAtIso
    );
    if (removedRoomRecords.length === 0) {
      return;
    }
    const affectedRoomIds = new Set(removedRoomRecords.map(record => record.ownerId.trim()).filter(Boolean));
    for (const room of rooms.filter(candidate => affectedRoomIds.has(candidate.id))) {
      const refreshedRoom = this.eventsRepository.synchronizeEventMemberProjection(room.id) ?? room;
      this.chatsRepository.syncExistingEventChat(refreshedRoom);
      this.chatsRepository.appendEventSystemMessage(
        room.id,
        removedMember.userId,
        'was removed from the tournament group.',
        'member-removed',
        removedAtIso
      );
    }
  }

  private updateGeneratedTournamentRoomParticipationStatus(
    parentEventId: string,
    member: ActivityMemberDTO,
    action: 'disqualify' | 'reinstate',
    changedAtIso: string
  ): void {
    const rooms = this.eventsRepository.queryGeneratedTournamentRoomsByParent(parentEventId);
    if (rooms.length === 0) {
      return;
    }
    const expectedStatus = action === 'disqualify' ? 'accepted' : 'disqualified';
    const nextStatus = action === 'disqualify' ? 'disqualified' : 'accepted';
    const changedRoomRecords = this.activityMembersRepository.updateEventMemberStatus(
      rooms.map(room => room.id),
      member.userId,
      expectedStatus,
      nextStatus,
      changedAtIso
    );
    if (changedRoomRecords.length === 0) {
      return;
    }
    const affectedRoomIds = new Set(changedRoomRecords.map(record => record.ownerId.trim()).filter(Boolean));
    const actionText = action === 'disqualify' ? 'disqualified from' : 'reinstated to';
    for (const room of rooms.filter(candidate => affectedRoomIds.has(candidate.id))) {
      const refreshedRoom = this.eventsRepository.synchronizeEventMemberProjection(room.id) ?? room;
      this.chatsRepository.syncExistingEventChat(refreshedRoom);
      this.chatsRepository.appendEventSystemMessage(
        room.id,
        member.userId,
        `was ${actionText} the tournament group.`,
        `member-${action}`,
        changedAtIso
      );
    }
  }

  private appendEventMemberRemovedNotifications(
    event: { id: string; title: string },
    removedMember: ActivityMemberDTO,
    actorUserId: string,
    remainingMembers: readonly ActivityMemberDTO[],
    removedAtIso: string
  ): void {
    const removedUser = this.localUsersRepository.queryUserById(removedMember.userId);
    const actor = this.localUsersRepository.queryUserById(actorUserId);
    const memberName = `${removedUser?.name ?? removedMember.name ?? removedMember.userId}`.trim();
    const eventTitle = `${event.title ?? event.id}`.trim() || event.id;
    const voluntaryLeave = removedMember.userId === actorUserId;
    const occurrenceId = secureRandomUuid();
    const commonPayload = {
      eventId: event.id,
      parentEventId: event.id,
      eventTitle,
      eventScope: 'members',
      memberUserId: removedMember.userId,
      memberName,
      membershipAction: voluntaryLeave ? 'left' : 'removed',
      senderUserId: actorUserId,
      ...(voluntaryLeave
        ? { leftAtIso: removedAtIso, leaveOccurrenceId: occurrenceId }
        : { removedAtIso, removalOccurrenceId: occurrenceId }),
      notification_tone: 'warning'
    };
    const notifications: NotificationRecord[] = [];
    if (removedMember.userId !== actorUserId) {
      notifications.push({
        id: `event-member-removed:${event.id}:${removedMember.userId}:${occurrenceId}:target`,
        recipientUserId: removedMember.userId,
        kind: 'event-member-removed',
        category: 'event',
        title: eventTitle,
        message: `You were removed from ${eventTitle}.`,
        createdAtIso: removedAtIso,
        readAtIso: null,
        senderUserId: actorUserId || null,
        senderName: actor?.name ?? null,
        senderAvatarUrl: actor?.images?.[0] ?? null,
        actionPath: '/game',
        sourceType: 'event',
        sourceId: event.id,
        payload: { ...commonPayload, recipientRole: 'removed-member' }
      });
    }
    for (const participant of remainingMembers.filter(member =>
      member.userId !== actorUserId && member.userId !== removedMember.userId)) {
      notifications.push({
        id: `event-member-${voluntaryLeave ? 'left' : 'removed'}:${event.id}:${removedMember.userId}:${occurrenceId}:participant:${participant.userId}`,
        recipientUserId: participant.userId,
        kind: voluntaryLeave ? 'event-member-left' : 'event-member-removed',
        category: 'event',
        title: eventTitle,
        message: voluntaryLeave
          ? `${memberName} left ${eventTitle}.`
          : `${memberName} was removed from ${eventTitle}.`,
        createdAtIso: removedAtIso,
        readAtIso: null,
        senderUserId: actorUserId || null,
        senderName: actor?.name ?? null,
        senderAvatarUrl: actor?.images?.[0] ?? null,
        actionPath: '/game',
        sourceType: 'event',
        sourceId: event.id,
        payload: { ...commonPayload, recipientRole: 'event-participant' }
      });
    }
    this.notificationsRepository.append(notifications);
  }

  private appendEventMemberStatusChangedNotifications(
    event: { id: string; title: string },
    member: ActivityMemberDTO,
    action: 'disqualify' | 'reinstate',
    actorUserId: string,
    activeMembers: readonly ActivityMemberDTO[],
    changedAtIso: string
  ): void {
    const user = this.localUsersRepository.queryUserById(member.userId);
    const actor = this.localUsersRepository.queryUserById(actorUserId);
    const memberName = `${user?.name ?? member.name ?? member.userId}`.trim();
    const eventTitle = `${event.title ?? event.id}`.trim() || event.id;
    const occurrenceId = secureRandomUuid();
    const membershipAction = action === 'disqualify' ? 'disqualified' : 'reinstated';
    const actionText = action === 'disqualify' ? 'disqualified from' : 'reinstated to';
    const kind = `event-member-${membershipAction}`;
    const commonPayload = {
      eventId: event.id,
      parentEventId: event.id,
      eventTitle,
      eventScope: 'members',
      memberUserId: member.userId,
      memberName,
      membershipAction,
      senderUserId: actorUserId,
      changedAtIso,
      membershipOccurrenceId: occurrenceId,
      notification_tone: action === 'disqualify' ? 'warning' : 'success'
    };
    const notifications: NotificationRecord[] = [];
    if (member.userId !== actorUserId) {
      notifications.push({
        id: `${kind}:${event.id}:${member.userId}:${occurrenceId}:target`,
        recipientUserId: member.userId,
        kind,
        category: 'event',
        title: eventTitle,
        message: `You were ${actionText} ${eventTitle}.`,
        createdAtIso: changedAtIso,
        readAtIso: null,
        senderUserId: actorUserId || null,
        senderName: actor?.name ?? null,
        senderAvatarUrl: actor?.images?.[0] ?? null,
        actionPath: '/game',
        sourceType: 'event',
        sourceId: event.id,
        payload: { ...commonPayload, recipientRole: 'affected-member' }
      });
    }
    for (const participant of activeMembers.filter(candidate =>
      candidate.userId !== actorUserId && candidate.userId !== member.userId)) {
      notifications.push({
        id: `${kind}:${event.id}:${member.userId}:${occurrenceId}:participant:${participant.userId}`,
        recipientUserId: participant.userId,
        kind,
        category: 'event',
        title: eventTitle,
        message: `${memberName} was ${actionText} ${eventTitle}.`,
        createdAtIso: changedAtIso,
        readAtIso: null,
        senderUserId: actorUserId || null,
        senderName: actor?.name ?? null,
        senderAvatarUrl: actor?.images?.[0] ?? null,
        actionPath: '/game',
        sourceType: 'event',
        sourceId: event.id,
        payload: { ...commonPayload, recipientRole: 'event-participant' }
      });
    }
    this.notificationsRepository.append(notifications);
  }

  private synchronizeEventCountersForUsers(userIds: readonly string[]): void {
    for (const userId of [...new Set(userIds.map(id => id.trim()).filter(Boolean))]) {
      const user = this.localUsersRepository.queryUserById(userId);
      if (!user) {
        continue;
      }
      const counters = this.eventsRepository.queryUserEventCounterSnapshot(userId);
      this.localUsersRepository.upsertUser({
        ...user,
        activities: {
          ...user.activities,
          events: counters.events,
          invitations: counters.invitations,
          hosting: counters.hosting,
          event: { ...counters.event }
        }
      });
    }
  }

  private eventMembershipSystemMessage(
    action: 'restore' | 'accept' | 'remove' | 'disqualify' | 'reinstate' | 'grant-vote' | 'revoke-vote' | 'promote-admin' | 'revoke-admin' | 'take-over' | 'step-down-admin' | 'set-organizer-only' | 'set-participant',
    previousMember: ActivityMemberDTO,
    nextMember: ActivityMemberDTO | null,
    actorUserId: string
  ): { text: string; kind: string } | null {
    if (action === 'accept' && previousMember.status !== 'accepted' && nextMember?.status === 'accepted') {
      return { text: 'joined the event.', kind: 'member-joined' };
    }
    if (action === 'remove' && previousMember.status === 'accepted' && !nextMember) {
      return previousMember.userId === actorUserId
        ? { text: 'left the event.', kind: 'member-left' }
        : { text: 'was removed from the event.', kind: 'member-removed' };
    }
    if (action === 'disqualify' && previousMember.status === 'accepted' && nextMember?.status === 'disqualified') {
      return { text: 'was disqualified from the event.', kind: 'member-disqualify' };
    }
    if (action === 'reinstate' && previousMember.status === 'disqualified' && nextMember?.status === 'accepted') {
      return { text: 'was reinstated to the event.', kind: 'member-reinstate' };
    }
    return null;
  }

  private appendMemberApprovedNotification(
    eventId: string,
    memberUserId: string,
    actorUserId: string,
    approvedAtIso: string
  ): void {
    const event = this.eventsRepository.peekKnownItemById(actorUserId, eventId);
    const eventTitle = `${event?.title ?? eventId}`.trim() || eventId;
    const actor = this.localUsersRepository.queryUserById(actorUserId);
    const occurrenceId = secureRandomUuid();
    const record: NotificationRecord = {
      id: `event-member-approved:${eventId}:${memberUserId}:${occurrenceId}`,
      recipientUserId: memberUserId,
      kind: 'event-member-approved',
      category: 'event-admin',
      title: eventTitle,
      message: `Your request to join ${eventTitle} was approved.`,
      createdAtIso: approvedAtIso,
      readAtIso: null,
      senderUserId: actorUserId || null,
      senderName: actor?.name ?? null,
      senderAvatarUrl: actor?.images?.[0] ?? null,
      actionPath: '/game',
      sourceType: 'event',
      sourceId: eventId,
      payload: {
        eventId,
        eventTitle,
        eventScope: 'members',
        memberUserId,
        membershipAction: 'approved',
        senderUserId: actorUserId,
        approvedAtIso,
        notification_tone: 'success',
        notification_status_badge_fallback: 'Approved',
        notification_status_badge_tone: 'success'
      }
    };
    this.notificationsRepository.append([record]);
  }

  private appendEventMemberJoinedNotifications(
    event: { id: string; title: string; creatorUserId?: string | null; adminIds?: readonly string[]; blindMode?: string | null },
    joinedMember: ActivityMemberDTO,
    activeMembers: readonly ActivityMemberDTO[],
    joinedAtIso: string
  ): void {
    const member = this.localUsersRepository.queryUserById(joinedMember.userId);
    const memberName = `${member?.name ?? joinedMember.name ?? joinedMember.userId}`.trim();
    const eventTitle = `${event.title ?? event.id}`.trim() || event.id;
    const memberListOpen = event.blindMode !== 'Blind Event';
    const recipientUserIds = [...new Set([
      `${event.creatorUserId ?? ''}`.trim(),
      ...(event.adminIds ?? []).map(userId => `${userId ?? ''}`.trim()),
      ...(memberListOpen ? activeMembers.map(candidate => candidate.userId.trim()) : [])
    ].filter(userId => userId && userId !== joinedMember.userId))];
    const occurrenceId = secureRandomUuid();
    const records: NotificationRecord[] = recipientUserIds.map(recipientUserId => ({
      id: `event-member-joined:${event.id}:${joinedMember.userId}:${occurrenceId}:${recipientUserId}`,
      recipientUserId,
      kind: 'event-member-joined',
      category: 'event',
      title: eventTitle,
      message: `${memberName} joined ${eventTitle}.`,
      createdAtIso: joinedAtIso,
      readAtIso: null,
      senderUserId: joinedMember.userId,
      senderName: memberName,
      senderAvatarUrl: member?.images?.[0] ?? null,
      actionPath: '/game',
      sourceType: 'event',
      sourceId: event.id,
      payload: {
        eventId: event.id,
        eventTitle,
        eventScope: 'members',
        memberUserId: joinedMember.userId,
        memberName,
        membershipAction: 'joined',
        joinedAtIso,
        joinOccurrenceId: occurrenceId,
        notification_tone: 'accent'
      }
    }));
    this.notificationsRepository.append(records);
  }

  private async finalizeNewlyAcceptedEventReservations(
    owner: ActivityMemberOwnerRef,
    previousMembers: readonly ActivityMemberDTO[],
    nextMembers: readonly ActivityMemberDTO[]
  ): Promise<void> {
    if (owner.ownerType !== 'event') {
      return;
    }
    const previouslyAccepted = new Set(previousMembers
      .filter(member => member.status === 'accepted')
      .map(member => member.userId.trim())
      .filter(Boolean));
    const newlyAcceptedUserIds = [...new Set(nextMembers
      .filter(member => member.status === 'accepted')
      .map(member => member.userId.trim())
      .filter(userId => userId && !previouslyAccepted.has(userId)))];
    for (const userId of newlyAcceptedUserIds) {
      await this.eventCheckoutBasketsRepository.finalizeAcceptedReservation(userId, owner.ownerId);
    }
  }

  private canManageMembers(
    members: readonly ActivityMemberDTO[],
    userId: string
  ): boolean {
    const normalizedUserId = userId.trim();
    return normalizedUserId.length > 0 && members.some(member =>
      member.userId === normalizedUserId
      && member.status === 'accepted'
      && (member.role === 'Admin' || member.role === 'Manager')
    );
  }

  private canManageOwnerMembers(
    owner: ActivityMemberOwnerRef,
    members: readonly ActivityMemberDTO[],
    userId: string,
    options?: ActivityMembersQueryOptions
  ): boolean {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return false;
    }
    if (this.canManageMembers(members, normalizedUserId)) {
      return true;
    }
    if (owner.ownerType === 'event') {
      const event = this.eventsRepository.peekKnownItemById(normalizedUserId, owner.ownerId);
      return event?.creatorUserId === normalizedUserId
        || (event?.adminIds ?? []).includes(normalizedUserId);
    }
    if (owner.ownerType === 'asset') {
      const eventId = `${options?.eventId ?? ''}`.trim();
      const subEventId = `${options?.subEventId ?? ''}`.trim();
      if (eventId && subEventId) {
        const scopedManagerUserId = this.activityResourcesService.peekAssignedAssetManagerUserId(
          eventId,
          subEventId,
          owner.ownerId
        );
        if (scopedManagerUserId === normalizedUserId) {
          return true;
        }
      }
      const asset = this.assetsRepository.peekAssetForMembershipById(owner.ownerId);
      if (asset?.ownerUserId === normalizedUserId && !asset.ownerReleasedAtIso) {
        return true;
      }
    }
    const eventId = `${options?.eventId ?? ''}`.trim().split(':slot:')[0];
    if (!eventId) {
      return false;
    }
    const event = this.eventsRepository.peekKnownItemById(normalizedUserId, eventId);
    return event?.creatorUserId === normalizedUserId
      || (event?.adminIds ?? []).includes(normalizedUserId);
  }

  private isInvitation(member: ActivityMemberDTO): boolean {
    return member.requestKind === 'invite'
      || member.requestKind === 'waitlist-invite'
      || (member.requestKind == null && member.pendingSource === 'admin');
  }

  private entriesFromRecords(
    records: readonly ActivityMemberRecord[],
    owner?: ActivityMemberOwnerRef
  ): ActivityMemberDTO[] {
    const userIds = records.map(record => record.userId);
    const involvementRecordsByUserId = owner
      ? this.activityMembersRepository.queryInvolvementRecordsByOwnerAndUsers(owner, userIds)
      : new Map<string, ActivityMemberRecord[]>();
    return LocalActivityMembersBuilder.sortEntriesForManagement(
      records.map(record => LocalActivityMembersBuilder.toEntry(
        record,
        (userId, fallback) => this.resolveDemoUser(userId, fallback),
        involvementRecordsByUserId.get(record.userId.trim()) ?? []
      ))
    );
  }

  private summaryFromOwner(owner: ActivityMemberOwnerRef): ActivityMembersSummaryDto | null {
    const snapshot = this.ownerSnapshotFromOwner(owner);
    return snapshot ? LocalActivityMembersBuilder.ownerSnapshotToSummary(snapshot) : null;
  }

  private ownerSnapshotFromOwner(owner: ActivityMemberOwnerRef): LocalActivityMembersOwnerSnapshot | null {
    const normalizedOwner = this.activityMembersRepository.normalizeOwnerRef(owner);
    if (!normalizedOwner) {
      return null;
    }
    const records = this.activityMembersRepository.peekRecordsByOwner(normalizedOwner);
    const acceptedMembers = records
      .filter(record => record.status === 'accepted' && record.organizerOnly !== true)
      .length;
    const capacityTotal = this.activityMembersRepository.resolveOwnerCapacityTotal(normalizedOwner, acceptedMembers);
    return this.ownerSnapshotFromRecords(normalizedOwner, records, capacityTotal);
  }

  private ownerSnapshotFromRecords(
    owner: ActivityMemberOwnerRef,
    records: readonly ActivityMemberRecord[],
    capacityTotal?: number | null
  ): LocalActivityMembersOwnerSnapshot {
    return LocalActivityMembersBuilder.recordsToOwnerSnapshot(owner, records, capacityTotal);
  }

  private existingRecordsById(owner: ActivityMemberOwnerRef): ReadonlyMap<string, ActivityMemberRecord> {
    return new Map(this.activityMembersRepository.peekRecordsByOwner(owner).map(record => [record.id, record] as const));
  }

  private scopedAssetMembers(
    owner: ActivityMemberOwnerRef,
    options?: ActivityMembersQueryOptions
  ): ActivityMemberDTO[] | null {
    const eventId = `${options?.eventId ?? ''}`.trim();
    const subEventId = `${options?.subEventId ?? ''}`.trim();
    const assetRequestId = `${options?.assetRequestId ?? ''}`.trim();
    if (owner.ownerType !== 'asset' || !eventId || !subEventId) {
      return assetRequestId ? [] : null;
    }
    const asset = this.assetsRepository.peekAssetForMembershipById(owner.ownerId);
    if (!asset) {
      return [];
    }
    const nowIso = UiDateUtils.toIsoDateTime(new Date());
    const users = this.localActivityMemberUsers;
    const ownerUserId = `${asset.ownerUserId ?? ''}`.trim();
    const scopedManagerUserId = this.activityResourcesService.peekAssignedAssetManagerUserId(
      eventId,
      subEventId,
      asset.id
    );
    const storedMembersByUserId = new Map(
      this.activityMembersRepository.peekRecordsByOwner(owner)
        .map(record => [record.userId, record] as const)
    );
    const members: ActivityMemberDTO[] = [];
    if (!assetRequestId && options?.pendingOnly !== true
        && ownerUserId
        && !asset.ownerReleasedAtIso
        && scopedManagerUserId === ownerUserId) {
      const profile = this.resolveDemoUser(ownerUserId, {
        name: asset.ownerName,
        city: asset.city
      });
      const storedOwnerRecord = storedMembersByUserId.get(ownerUserId) ?? null;
      members.push({
        id: `${asset.id}:owner`,
        userId: profile.id,
        name: profile.name,
        initials: profile.initials,
        gender: profile.gender,
        city: profile.city || asset.city,
        statusText: 'Responsible manager for this asset.',
        role: 'Manager',
        status: 'accepted',
        pendingSource: null,
        requestKind: null,
        invitedByActiveUser: false,
        invitedByUserId: null,
        metAtIso: nowIso,
        actionAtIso: nowIso,
        metWhere: asset.title,
        avatarUrl: ActivityUtils.firstImageUrl(profile.images),
        organizerOnly: storedOwnerRecord?.organizerOnly === true,
        profile
      });
    }

    const authorizationEventId = ActivityResourceBuilder.authorizationEventId(eventId, subEventId);
    const acceptedEventIds = new Set([eventId, authorizationEventId].filter(Boolean));
    for (const request of asset.requests ?? []) {
      const bookingEventId = `${request.booking?.eventId ?? ''}`.trim();
      const bookingSubEventId = `${request.booking?.subEventId ?? ''}`.trim();
      if (!acceptedEventIds.has(bookingEventId) || bookingSubEventId !== subEventId
          || (assetRequestId && request.id !== assetRequestId)) {
        continue;
      }
      if (options?.pendingOnly === true && request.status !== 'pending') {
        continue;
      }
      const userId = ActivityUtils.resolveAssetRequestUserId(request, users);
      if (!userId || userId === ownerUserId) {
        continue;
      }
      const profile = this.resolveDemoUser(userId, {
        name: request.name,
        initials: request.initials,
        city: asset.city,
        gender: request.gender
      });
      const requestedAtIso = `${request.requestedAtIso ?? ''}`.trim() || nowIso;
      const pending = request.status === 'pending';
      const borrowerInitiated = request.requestKind === 'borrow';
      const storedMemberRecord = storedMembersByUserId.get(userId) ?? null;
      const managerRecord = !pending
        && storedMemberRecord?.status === 'accepted'
        && (storedMemberRecord.role === 'Manager' || storedMemberRecord.role === 'Admin')
          ? storedMemberRecord
          : null;
      members.push({
        id: request.id?.trim() || `${asset.id}:request:${userId}`,
        userId: profile.id,
        name: profile.name,
        initials: profile.initials,
        gender: profile.gender,
        city: profile.city || asset.city,
        statusText: pending
          ? (borrowerInitiated ? 'Waiting for owner approval.' : 'Invitation pending.')
          : 'Borrowing this asset.',
        role: managerRecord || userId === scopedManagerUserId ? 'Manager' : 'Member',
        status: pending ? 'pending' : 'accepted',
        pendingSource: pending ? (borrowerInitiated ? 'member' : 'admin') : null,
        requestKind: pending ? (borrowerInitiated ? 'join' : 'invite') : null,
        invitedByActiveUser: false,
        invitedByUserId: null,
        metAtIso: managerRecord?.actionAtIso ?? requestedAtIso,
        actionAtIso: managerRecord?.actionAtIso ?? requestedAtIso,
        metWhere: asset.title,
        avatarUrl: ActivityUtils.firstImageUrl(profile.images),
        revision: managerRecord?.updatedAtIso ?? requestedAtIso,
        managerGrantedByUserId: managerRecord?.managerGrantedByUserId ?? null,
        organizerOnly: storedMemberRecord?.organizerOnly === true,
        profile
      });
    }
    return members;
  }

  private resolveDemoUser(userId: string, fallback: ActivityMemberProfileFallback): UserDto {
    const normalizedUserId = userId.trim();
    const fallbackName = fallback.name?.trim() || 'Unknown User';
    const fallbackInitials = fallback.initials?.trim() || ActivityUtils.initialsFromText(fallbackName);
    const fallbackCity = fallback.city?.trim() || '';
    const fallbackGender = fallback.gender ?? 'man';
    const demoUsers = this.localActivityMemberUsers;
    const byId = demoUsers.find(user => user.id === normalizedUserId);
    if (byId) {
      return byId;
    }
    const templateSeed = ActivityUtils.hashText(`${normalizedUserId}:${fallbackName}`);
    const template = demoUsers[templateSeed % demoUsers.length];
    return {
      ...(template ?? demoUsers[0]),
      id: normalizedUserId || template?.id || 'unknown-user',
      name: fallbackName || template?.name || 'Unknown User',
      initials: fallbackInitials || template?.initials || 'UN',
      city: fallbackCity || template?.city || '',
      gender: fallbackGender || template?.gender || 'man'
    };
  }

  private get localActivityMemberUsers(): UserDto[] {
    return (this.localUsersRepository.queryAllUsers() as UserDto[])
      .filter(user => user.id.trim().length > 0);
  }

  private memberRevision(member: ActivityMemberDTO): string {
    return `${member.revision ?? member.actionAtIso ?? member.id}`;
  }

  private throwIfAborted(signal?: AbortSignal): void {
    if (!signal?.aborted) {
      return;
    }
    const error = new Error('Request aborted.');
    error.name = 'AbortError';
    throw error;
  }
}
