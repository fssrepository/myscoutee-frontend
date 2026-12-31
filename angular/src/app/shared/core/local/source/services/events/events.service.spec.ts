import { TestBed } from '@angular/core/testing';
import { PricingBuilder } from '../../../../base/builders/payments/pricing.builder';

import { RouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/route-delay.service';
import { ActivityEventDetailDTO, type ActivityEventRecord, type EventCheckoutRequest } from '../../../../contracts/common/activity.interface';
import type { PricingConfig } from '../../../../contracts/payments/pricing.interface';
import { LocalActivityMembersRepository } from '../../repositories/events/activity-members.repository';
import { LocalMingleRepository } from '../../repositories/events/mingle.repository';
import { LocalActivityResourcesRepository } from '../../repositories/events/activity-resources.repository';
import { LocalActivitySubEventStageRuntimeRepository } from '../../repositories/events/activity-sub-event-stage-runtime.repository';
import { LocalEventCheckoutBasketsRepository } from '../../repositories/events/event-checkout-baskets.repository';
import { LocalFeedbackRepository } from '../../repositories/feedback/feedback.repository';
import { UserProfileState } from '../../../../common/user-profile-state';
import { LocalCommunityGroupsRepository } from '../../repositories/groups/community-groups.repository';
import { LocalEventsRepository } from '../../repositories/events/events.repository';
import { WorkspaceChatsRepository } from '../../repositories/chat/workspace-chats.repository';
import { WorkspaceNotificationsRepository } from '../../repositories/notifications/workspace-notifications.repository';
import { WorkspaceUsersRepository } from '../../repositories/accounts/workspace-users.repository';
import { LocalAssetTicketsRepository } from '../../repositories/assets/asset-tickets.repository';
import { PartnerIntegrationRepository } from '../../repositories/integrations/partner-integration.repository';
import { LocalActivityMembersService } from './activity-members.service';
import { LocalEventsService } from './events.service';
import { WorkspaceLocalUsersService } from '../accounts/workspace-users.service';

describe('LocalEventsService', () => {
  const waitForRouteDelay = vi.fn();
  const queryEventRecordById = vi.fn();
  const applyStageAction = vi.fn();
  const querySubEventLeaderboard = vi.fn();
  const queryAcceptedTournamentStageMemberUserIds = vi.fn();
  const saveEventSnapshot = vi.fn();
  const queryInvitationItemsByUser = vi.fn();
  const requestJoin = vi.fn();
  const trashItem = vi.fn();
  const publishItem = vi.fn();
  const unpublishItem = vi.fn();
  const peekKnownItemById = vi.fn();
  const queryUserById = vi.fn();
  const patchUserActivityCounterDeltas = vi.fn();
  const flushEvents = vi.fn();
  const markUnreadBySource = vi.fn();
  const appendNotifications = vi.fn();
  const unreadCount = vi.fn();
  const syncPublishedMainEventChat = vi.fn();
  const appendEventSystemMessage = vi.fn();
  const syncExistingEventChat = vi.fn();
  const leaveEvent = vi.fn();
  const updateEventChatOwnerStatus = vi.fn();
  const syncRealtimeNotificationCount = vi.fn();
  const peekStageRuntimeRecord = vi.fn();
  const replaceStageRuntimeRecord = vi.fn();
  const flushStageRuntime = vi.fn();
  const synchronizeTicketsForEvent = vi.fn();
  const synchronizeTicketForMemberChange = vi.fn();

  beforeEach(() => {
    waitForRouteDelay.mockReset().mockResolvedValue(undefined);
    queryEventRecordById.mockReset();
    applyStageAction.mockReset();
    querySubEventLeaderboard.mockReset();
    queryAcceptedTournamentStageMemberUserIds.mockReset().mockReturnValue(null);
    saveEventSnapshot.mockReset();
    queryInvitationItemsByUser.mockReset().mockReturnValue([]);
    requestJoin.mockReset();
    trashItem.mockReset();
    publishItem.mockReset();
    unpublishItem.mockReset();
    peekKnownItemById.mockReset().mockReturnValue(null);
    queryUserById.mockReset().mockReturnValue(null);
    patchUserActivityCounterDeltas.mockReset().mockResolvedValue(undefined);
    flushEvents.mockReset().mockResolvedValue(undefined);
    markUnreadBySource.mockReset().mockReturnValue(0);
    appendNotifications.mockReset().mockReturnValue([]);
    unreadCount.mockReset().mockReturnValue(0);
    syncPublishedMainEventChat.mockReset().mockReturnValue(false);
    appendEventSystemMessage.mockReset();
    syncExistingEventChat.mockReset();
    leaveEvent.mockReset();
    updateEventChatOwnerStatus.mockReset().mockReturnValue(0);
    syncRealtimeNotificationCount.mockReset();
    peekStageRuntimeRecord.mockReset().mockReturnValue(null);
    replaceStageRuntimeRecord.mockReset();
    flushStageRuntime.mockReset().mockResolvedValue(undefined);
    synchronizeTicketsForEvent.mockReset();
    synchronizeTicketForMemberChange.mockReset();
    TestBed.configureTestingModule({
      providers: [
        LocalEventsService,
        { provide: RouteDelayService, useValue: { waitForRouteDelay } },
        {
          provide: LocalEventsRepository,
          useValue: {
            queryEventRecordById,
            isTournamentAdmissionLocked: () => false,
            queryUserEventCounterSnapshot: () => ({ events: 0, invitations: 0, hosting: 0, event: { all: 0, active: 0, pending: 0, invitations: 0, hosting: 0, drafts: 0, watchlist: 0, trash: 0 } }),
            applyStageAction,
            querySubEventLeaderboard,
            queryAcceptedTournamentStageMemberUserIds,
            saveEventSnapshot,
            queryInvitationItemsByUser,
            requestJoin,
            leaveEvent,
            trashItem,
            publishItem,
            unpublishItem,
            peekKnownItemById,
            flushToIndexedDb: flushEvents
          }
        },
        {
          provide: WorkspaceChatsRepository,
          useValue: {
            syncPublishedMainEventChat,
            appendEventSystemMessage,
            syncExistingEventChat,
            updateEventChatOwnerStatus
          }
        },
        { provide: LocalActivityResourcesRepository, useValue: {} },
        {
          provide: LocalActivitySubEventStageRuntimeRepository,
          useValue: {
            peekRecord: peekStageRuntimeRecord,
            replaceRecord: replaceStageRuntimeRecord,
            flushToIndexedDb: flushStageRuntime
          }
        },
        { provide: LocalEventCheckoutBasketsRepository, useValue: {} },
        { provide: LocalFeedbackRepository, useValue: {} },
        { provide: WorkspaceUsersRepository, useValue: { queryUserById } },
        {
          provide: LocalAssetTicketsRepository,
          useValue: {
            synchronizeForEvent: synchronizeTicketsForEvent,
            synchronizeForMemberChange: synchronizeTicketForMemberChange
          }
        },
        {
          provide: WorkspaceNotificationsRepository,
          useValue: { markUnreadBySource, append: appendNotifications, unreadCount }
        },
        { provide: LocalActivityMembersService, useValue: {} },
        {
          provide: WorkspaceLocalUsersService,
          useValue: { syncRealtimeNotificationCount, patchUserActivityCounterDeltas }
        }
      ]
    });
  });

  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('attaches restorable baskets from one page lookup only', async () => {
    const ids = ['pending', 'failed', 'deleted', 'succeeded', 'none'];
    const topics = ['music'];
    Object.assign(TestBed.inject(LocalEventsRepository), {
      queryEventExplorePage: () => ({ records: ids.map((id, i) => i ? { id } : { id, topics }), total: ids.length })
    });
    const loadBasketsByEvents = vi.fn(async (userId: string) => new Map(ids.slice(0, 4).map(sourceId => [sourceId, {
      userId, sourceId, status: 'waiting', items: [{ id: sourceId, sourceId, label: 'Ticket', kind: 'event', resultState: sourceId }],
      pricingSummaryRows: [], lineItems: [], totalAmount: 2, currency: 'USD'
    }])));
    Object.assign(TestBed.inject(LocalEventCheckoutBasketsRepository), { loadBasketsByEvents });
    const page = await TestBed.inject(LocalEventsService).queryEventExplorePage({
      userId: 'user-1', view: 'day', order: 'upcoming', friendsOnly: false, openSpotsOnly: false,
      topic: '', limit: 20, excludedSourceIds: []
    });
    expect(page.records[0].topics).toEqual(topics);
    expect(page.records[0].topics).not.toBe(topics);
    expect(page.records[1].topics).toEqual([]);
    expect(loadBasketsByEvents).toHaveBeenCalledTimes(1);
    expect(loadBasketsByEvents).toHaveBeenCalledWith(expect.any(String), ids);
    expect(page.records.map(row => row.checkoutBasket?.sourceId)).toEqual(['pending', 'failed', undefined, undefined, undefined]);
  });

  it('uses only newly created refund requests when a member cancels and retries', async () => {
    const refund = { id: 'refund:paid:3000', recipientUserId: 'host', createdAtIso: '2032-03-01T10:00:00Z' };
    const cancelEventPayments = vi.fn().mockReturnValueOnce([refund]).mockReturnValue([]);
    TestBed.overrideProvider(PartnerIntegrationRepository, {
      useValue: { cancelEventPayments, flushToIndexedDb: vi.fn() }
    });
    const service = TestBed.inject(LocalEventsService);
    const leave = vi.spyOn(service, 'leaveWithinRequest').mockResolvedValue(null);
    peekKnownItemById.mockReturnValue({ id: 'event', creatorUserId: 'host', canCancelForFullRefund: true });
    await service.cancelItem('guest', 'event');
    await service.cancelItem('guest', 'event');
    expect(cancelEventPayments).toHaveBeenCalledWith('event', 'guest');
    expect(leave).toHaveBeenCalledWith('guest', 'event', { removeMembershipOnly: true });
    expect(appendNotifications).toHaveBeenCalledExactlyOnceWith([expect.objectContaining({
      recipientUserId: 'host', sourceId: refund.id, createdAtIso: refund.createdAtIso, senderUserId: 'guest'
    })]);
  });

  it('waits for the route and validates against the bootstrapped repository record', async () => {
    queryEventRecordById.mockReturnValue(eventWithPromoCodes('i5'));

    const result = await TestBed.inject(LocalEventsService).validateCheckoutPromoCode({
      sourceId: 'i5',
      code: ' vipPhoto20 '
    });

    expect(waitForRouteDelay).toHaveBeenCalledWith(
      '/activities/events/checkout/promo-code/validate',
      undefined,
      'Request aborted.'
    );
    expect(queryEventRecordById).toHaveBeenCalledWith('', 'i5');
    expect(waitForRouteDelay.mock.invocationCallOrder[0])
      .toBeLessThan(queryEventRecordById.mock.invocationCallOrder[0]);
    expect(result).toEqual({
      valid: true,
      code: 'VIPPHOTO20',
      promoCode: {
        id: 'urban-photo-vip-percent',
        code: 'VIPPHOTO20',
        action: { kind: 'decrease_percent', value: 20 }
      },
      effect: '-20%',
      messageKey: null,
      message: null
    });
  });

  it('resolves generated slots to their already stored parent pricing', async () => {
    queryEventRecordById.mockImplementation((_userId: string, sourceId: string) => sourceId === 'slot-1'
      ? { id: 'slot-1', parentEventId: 'event-1' } as ActivityEventRecord
      : eventWithPromoCodes('event-1'));

    const result = await TestBed.inject(LocalEventsService).validateCheckoutPromoCode({
      sourceId: 'slot-1',
      code: 'VIPPHOTO20'
    });

    expect(queryEventRecordById).toHaveBeenNthCalledWith(1, '', 'slot-1');
    expect(queryEventRecordById).toHaveBeenNthCalledWith(2, '', 'event-1');
    expect(result?.valid).toBe(true);
  });

  it('returns a normal invalid result without mutating repository state', async () => {
    queryEventRecordById.mockReturnValue(eventWithPromoCodes('i5'));

    const result = await TestBed.inject(LocalEventsService).validateCheckoutPromoCode({
      sourceId: 'i5',
      code: 'unknown'
    });

    expect(result).toEqual({
      valid: false,
      code: 'UNKNOWN',
      promoCode: null,
      effect: null,
      messageKey: 'event.checkout.promo.invalid',
      message: null
    });
  });

  it('syncs affected tournament rooms within the parent leave request', async () => {
    const record = { id: 'parent', acceptedMemberUserIds: ['host'] };
    const room = { ...record, id: 'child', parentEventId: 'parent' };
    queryEventRecordById.mockReturnValueOnce({ ...record, acceptedMemberUserIds: ['guest', 'host'] }).mockReturnValue(record);
    leaveEvent.mockReturnValue({ record, rooms: [room], childRooms: [] });
    await TestBed.inject(LocalEventsService).leaveWithinRequest('guest', 'parent', { removeMembershipOnly: true });
    expect(syncExistingEventChat.mock.calls).toEqual([[room], [record]]);
    expect(appendEventSystemMessage).toHaveBeenCalledWith(
      'child', 'guest', 'was removed from the tournament group.', 'member-removed', expect.any(String)
    );
    expect(waitForRouteDelay).not.toHaveBeenCalled();
  });

  it('syncs the existing chat once on voluntary departure without an extra route delay', async () => {
    const before = { id: 'event-1', acceptedMemberUserIds: ['host', 'guest'], adminIds: ['host'] };
    const after = { ...before, acceptedMemberUserIds: ['host'] };
    queryEventRecordById.mockReturnValueOnce(before).mockReturnValue(after);
    leaveEvent.mockReturnValue({ record: after, rooms: [], childRooms: [] });
    const service = TestBed.inject(LocalEventsService);
    queryUserById.mockReturnValue({ activities: { chats: 2, chat: { event: 0, contacts: 2 } } });
    const result = await service.leaveEvent('guest', 'event-1', { removeMembershipOnly: true });
    expect(result).toMatchObject({ chats: 2, chatCounters: { event: 0, contacts: 2 } });
    expect(waitForRouteDelay).toHaveBeenCalledOnce();
    await service.leaveWithinRequest('guest', 'event-1', { removeMembershipOnly: true });
    expect(waitForRouteDelay).toHaveBeenCalledOnce();
    expect(syncExistingEventChat).toHaveBeenCalledExactlyOnceWith(after);
    expect(syncExistingEventChat.mock.invocationCallOrder[0]).toBeLessThan(appendEventSystemMessage.mock.invocationCallOrder[0]);
    expect(appendEventSystemMessage).toHaveBeenCalledExactlyOnceWith(
      'event-1', 'guest', 'left the event.', 'member-left', expect.any(String)
    );
    expect(syncPublishedMainEventChat).not.toHaveBeenCalled();
  });

  it('synchronizes the event chat before flushing an accepted invitation and marks it read', async () => {
    queryInvitationItemsByUser.mockReturnValue([{ id: 'event-1' }]);
    queryUserById.mockReturnValue({
      id: 'user-1',
      name: 'Riley Outside',
      images: ['riley.webp']
    });
    requestJoin.mockReturnValue({
      id: 'event-1',
      title: 'Manual QA Event',
      creatorUserId: 'host',
      adminIds: ['host'],
      acceptedMembers: 1,
      pendingMembers: 0,
      capacityTotal: 10,
      acceptedMemberUserIds: ['user-1']
    } as ActivityEventRecord);
    markUnreadBySource.mockReturnValue(1);
    unreadCount.mockReturnValue(4);

    await TestBed.inject(LocalEventsService).requestJoin('user-1', 'event-1', {
      bookingConfirmed: true
    });

    expect(syncPublishedMainEventChat).toHaveBeenCalledExactlyOnceWith(requestJoin.mock.results[0].value);
    expect(appendEventSystemMessage).toHaveBeenCalledExactlyOnceWith(
      'event-1', 'user-1', 'joined the event.', 'member-joined', expect.any(String)
    );
    expect(syncPublishedMainEventChat.mock.invocationCallOrder[0]).toBeLessThan(flushEvents.mock.invocationCallOrder[0]);
    expect(markUnreadBySource).toHaveBeenCalledWith(
      'user-1',
      'event-invite',
      'event',
      'event-1'
    );
    expect(requestJoin.mock.invocationCallOrder[0])
      .toBeLessThan(markUnreadBySource.mock.invocationCallOrder[0]);
    expect(syncRealtimeNotificationCount).toHaveBeenCalledWith('user-1', 4);
    expect(appendNotifications).toHaveBeenCalledOnce();
    const acceptanceRecords = appendNotifications.mock.calls[0]?.[0];
    expect(acceptanceRecords.map((record: { recipientUserId: string }) => record.recipientUserId))
      .toEqual(['host']);
    expect(acceptanceRecords[0]).toMatchObject({
      kind: 'event-invitation-accepted',
      title: 'Event invitation accepted',
      message: 'Riley Outside accepted the invitation to Manual QA Event.',
      payload: {
        memberUserId: 'user-1',
        membershipAction: 'accepted',
        notification_tone: 'accent'
      }
    });
  });

  it('adds a paying guest only on acceptance and skips an already accepted membership', async () => {
    const basket = { currency: 'EUR', items: [{ id: 'ticket', quantity: 1, amount: 10 }] };
    TestBed.overrideProvider(LocalEventCheckoutBasketsRepository, {
      useValue: { loadBasketByEvent: vi.fn().mockResolvedValue(basket), updateBasketState: vi.fn().mockResolvedValue(null) }
    });
    TestBed.overrideProvider(PartnerIntegrationRepository, { useValue: { recordPayment: vi.fn() } });
    const service = TestBed.inject(LocalEventsService);
    const pending = {
      ...lifecycleEvent('A'), startAtIso: new Date(Date.now() + 86400000).toISOString(),
      pendingMemberUserIds: ['guest'], pendingReason: 'payment'
    };
    queryEventRecordById.mockReturnValue(pending);
    requestJoin.mockReturnValue(pending);
    const result = await service.requestJoin('guest', 'event-1', { pendingReason: 'payment' });
    expect(result?.membershipStatus).toBe('pending');
    expect(syncPublishedMainEventChat).not.toHaveBeenCalled();

    const joined = { ...pending, pendingReason: null, pendingMemberUserIds: [], acceptedMemberUserIds: ['host', 'guest'] };
    requestJoin.mockReturnValue(joined);
    const paid = await service.payEventCheckout({ userId: 'guest', sourceId: 'event-1', checkoutState: 'pay' });
    expect(paid?.membershipStatus).toBe('accepted');
    expect(TestBed.inject(LocalEventCheckoutBasketsRepository).loadBasketByEvent).toHaveBeenCalledOnce();
    expect(queryInvitationItemsByUser).toHaveBeenLastCalledWith('guest', 'event-1');
    expect(syncPublishedMainEventChat).toHaveBeenCalledExactlyOnceWith(joined);

    queryEventRecordById.mockReturnValue(joined);
    await service.requestJoin('guest', 'event-1', { bookingConfirmed: true });
    expect(syncPublishedMainEventChat).toHaveBeenCalledOnce();
  });

  it('notifies visible pending members when an invitation is accepted in an open event', async () => {
    queryInvitationItemsByUser.mockReturnValue([{ id: 'event-1' }]);
    queryUserById.mockReturnValue({ id: 'user-1', name: 'Riley Outside', images: [] });
    requestJoin.mockReturnValue({
      id: 'event-1',
      title: 'Open Event',
      creatorUserId: 'host',
      adminIds: ['host'],
      blindMode: 'Open Event',
      acceptedMemberUserIds: ['host', 'user-1'],
      pendingMemberUserIds: ['nova'],
      invitedMemberUserIds: ['nova'],
      acceptedMembers: 2,
      pendingMembers: 1,
      capacityTotal: 8
    } as ActivityEventRecord);

    await TestBed.inject(LocalEventsService).requestJoin('user-1', 'event-1', {
      bookingConfirmed: true
    });

    const records = appendNotifications.mock.calls[0]?.[0];
    expect(records.map((record: { recipientUserId: string }) => record.recipientUserId))
      .toEqual(['host', 'nova']);
  });

  it('does not notify hidden ordinary members when an invitation is accepted in a blind event', async () => {
    queryInvitationItemsByUser.mockReturnValue([{ id: 'event-1' }]);
    queryUserById.mockReturnValue({ id: 'user-1', name: 'Riley Outside', images: [] });
    requestJoin.mockReturnValue({
      id: 'event-1',
      title: 'Blind Event',
      creatorUserId: 'host',
      adminIds: ['host'],
      blindMode: 'Blind Event',
      acceptedMemberUserIds: ['host', 'accepted-member', 'user-1'],
      pendingMemberUserIds: ['nova'],
      invitedMemberUserIds: ['nova'],
      acceptedMembers: 3,
      pendingMembers: 1,
      capacityTotal: 8
    } as ActivityEventRecord);

    await TestBed.inject(LocalEventsService).requestJoin('user-1', 'event-1', {
      bookingConfirmed: true
    });

    const records = appendNotifications.mock.calls[0]?.[0];
    expect(records.map((record: { recipientUserId: string }) => record.recipientUserId))
      .toEqual(['host']);
  });

  it('creates first-publish invite notifications only for pending invitees', async () => {
    const draft = lifecycleEvent('DR');
    const published = { ...lifecycleEvent('A'), invitedMemberUserIds: ['pending-invitee', 'already-accepted'] };
    peekKnownItemById.mockReturnValueOnce(draft).mockReturnValue(published);
    syncPublishedMainEventChat.mockReturnValue(true);

    await TestBed.inject(LocalEventsService).publishItem('host', 'event-1');

    expect(synchronizeTicketsForEvent).toHaveBeenCalledOnce();
    expect(synchronizeTicketsForEvent).toHaveBeenCalledWith('event-1');

    expect(appendNotifications).toHaveBeenCalledOnce();
    const records = appendNotifications.mock.calls[0]?.[0];
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      recipientUserId: 'pending-invitee',
      kind: 'event-invite',
      payload: {
        notification_tone: 'info'
      }
    });
  });

  it('uses warning for under-review and info for republish without notifying the actor', async () => {
    const active = lifecycleEvent('A');
    const draft = lifecycleEvent('DR');
    peekKnownItemById.mockReturnValueOnce(active).mockReturnValue(draft);

    await TestBed.inject(LocalEventsService).unpublishItem('host', 'event-1');

    expect(updateEventChatOwnerStatus).toHaveBeenCalledWith('event-1', 'DR');

    let records = appendNotifications.mock.calls[0]?.[0];
    expect(records.map((record: { recipientUserId: string }) => record.recipientUserId))
      .toEqual(['accepted-member', 'pending-invitee']);
    expect(records[0]).toMatchObject({
      kind: 'event-under-review',
      payload: { notification_tone: 'warning' }
    });

    appendNotifications.mockClear();
    peekKnownItemById.mockReturnValueOnce(draft).mockReturnValue(active);
    syncPublishedMainEventChat.mockReturnValue(false);

    await TestBed.inject(LocalEventsService).publishItem('host', 'event-1');

    expect(updateEventChatOwnerStatus).toHaveBeenCalledWith('event-1', 'A');

    records = appendNotifications.mock.calls[0]?.[0];
    expect(records.map((record: { recipientUserId: string }) => record.recipientUserId))
      .toEqual(['accepted-member', 'pending-invitee']);
    expect(records[0]).toMatchObject({
      kind: 'event-modified',
      payload: {
        notification_message_key: 'notification.event.available.again.message',
        notification_tone: 'success'
      }
    });
  });

  it('notifies only outside watchers when a public event is republished', async () => {
    const draft = {
      ...lifecycleEvent('DR'),
      visibility: 'Public',
      watchingUserIds: ['outside-watcher', 'accepted-member']
    } as ActivityEventRecord;
    const active = {
      ...lifecycleEvent('A'),
      visibility: 'Public',
      watchingUserIds: ['outside-watcher', 'accepted-member']
    } as ActivityEventRecord;
    peekKnownItemById.mockReturnValueOnce(draft).mockReturnValue(active);
    syncPublishedMainEventChat.mockReturnValue(false);

    await TestBed.inject(LocalEventsService).publishItem('host', 'event-1');

    expect(appendNotifications).toHaveBeenCalledTimes(2);
    const watcherRecords = appendNotifications.mock.calls[1]?.[0];
    expect(watcherRecords).toHaveLength(1);
    expect(watcherRecords[0]).toMatchObject({
      recipientUserId: 'outside-watcher',
      kind: 'event-modified',
      message: 'notification.event.available.again.message',
      payload: {
        eventScope: 'watchlist',
        notification_tone: 'success',
        notification_message_key: 'notification.event.available.again.message',
        notification_recipient_scope: 'event-watchers'
      }
    });
  });

  it('does not create a local Watchlist subscription for a hidden event', async () => {
    peekKnownItemById.mockReturnValue({
      ...lifecycleEvent('A'),
      creatorUserId: 'host',
      visibility: 'Invitation only',
      watched: false
    } as ActivityEventRecord);

    const result = await TestBed.inject(LocalEventsService).watchEvent('outside-watcher', 'event-1');

    expect(result).toBeNull();
  });

  it('marks the related notification read after rejecting an invitation', async () => {
    queryInvitationItemsByUser.mockReturnValue([{ id: 'event-1' }]);
    markUnreadBySource.mockReturnValue(1);
    unreadCount.mockReturnValue(3);

    await TestBed.inject(LocalEventsService).trashItem('user-1', 'event-1');
    expect(syncPublishedMainEventChat).not.toHaveBeenCalled();

    expect(markUnreadBySource).toHaveBeenCalledWith(
      'user-1',
      'event-invite',
      'event',
      'event-1'
    );
    expect(trashItem.mock.invocationCallOrder[0])
      .toBeLessThan(markUnreadBySource.mock.invocationCallOrder[0]);
    expect(syncRealtimeNotificationCount).toHaveBeenCalledWith('user-1', 3);
  });

  it('emits finalized and later advancement notifications with backend-compatible i18n keys', async () => {
    const appliedEvent = {
      id: 'event-1',
      title: 'Manual QA Tournament',
      creatorUserId: 'host',
      adminIds: ['host'],
      acceptedMemberUserIds: ['host', 'nova', 'riley'],
      subEvents: [
        { id: 'qualifiers', name: 'Qualifiers' },
        { id: 'final', name: 'Final' }
      ]
    };
    queryUserById.mockReturnValue({ id: 'host', name: 'Casey Bridge', images: ['/casey.webp'] });
    applyStageAction.mockReturnValue({
      appliedEvent,
      sourceId: 'event-1',
      subEventId: 'qualifiers',
      subEventIndex: 0,
      action: 'finalize-stage',
      stageStatus: 'F'
    });
    querySubEventLeaderboard.mockReturnValue({
      eventId: 'event-1',
      subEventId: 'qualifiers',
      title: 'Qualifiers',
      leaderboardType: 'Score',
      groups: [{
        advancingMemberIds: ['host', 'riley'],
        members: [
          { id: 'host', name: 'Casey Bridge' },
          { id: 'nova', name: 'Nova Social' },
          { id: 'riley', name: 'Riley Outside' }
        ]
      }]
    });
    appendNotifications.mockImplementation(records => records);
    unreadCount.mockImplementation(userId => userId === 'host' ? 1 : 2);

    await TestBed.inject(LocalEventsService).applyStageAction({
      userId: 'host',
      sourceId: 'event-1',
      subEventId: 'qualifiers',
      subEventIndex: 0,
      action: 'finalize-stage'
    });

    const records = appendNotifications.mock.calls[0]?.[0];
    expect(records.map((record: { recipientUserId: string; kind: string }) =>
      `${record.recipientUserId}:${record.kind}`))
      .toEqual([
        'nova:event-stage-finalized',
        'riley:event-stage-finalized',
        'host:event-stage-advanced',
        'riley:event-stage-advanced',
        'nova:event-stage-not-advanced'
      ]);
    expect(records[0]).toMatchObject({
      payload: {
        notification_title_key: 'notification.event.stage.finalized.title',
        notification_message_key: 'notification.event.stage.finalized.message',
        stageIndex: '1',
        stageTotal: '2'
      }
    });
    expect(records[0].payload).not.toHaveProperty('notification_avatar_tone');
    expect(records[0].payload).not.toHaveProperty('notification_avatar_icon');
    expect(records[2]).toMatchObject({
      recipientUserId: 'host',
      payload: {
        stageTitle: 'Qualifiers',
        nextStageTitle: 'Final',
        notification_title_key: 'notification.event.stage.advanced.title',
        notification_message_key: 'notification.event.stage.advanced.message',
        notification_tone: 'success',
        notification_avatar_tone: 'stage',
        stageIndex: '2',
        stageTotal: '2'
      }
    });
    expect(records[4]).toMatchObject({
      recipientUserId: 'nova',
      payload: {
        stageTitle: 'Qualifiers',
        nextStageTitle: 'Final',
        notification_title_key: 'notification.event.stage.not-advanced.title',
        notification_message_key: 'notification.event.stage.not-advanced.message',
        notification_tone: 'warning',
        notification_avatar_tone: 'stage',
        stageIndex: '1',
        stageTotal: '2'
      }
    });
    expect(syncRealtimeNotificationCount).toHaveBeenCalledWith('host', 1);
    expect(syncRealtimeNotificationCount).toHaveBeenCalledWith('nova', 2);
    expect(syncRealtimeNotificationCount).toHaveBeenCalledWith('riley', 2);
  });

  it('notifies other stage participants when scores are reopened for review', async () => {
    const appliedEvent = {
      id: 'event-1',
      title: 'Manual QA Tournament',
      creatorUserId: 'host',
      adminIds: ['host'],
      acceptedMemberUserIds: ['host', 'nova', 'riley'],
      subEvents: [
        { id: 'qualifiers', name: 'Qualifiers' },
        { id: 'final', name: 'Final' }
      ]
    };
    queryAcceptedTournamentStageMemberUserIds.mockReturnValue(['host', 'nova', 'riley']);
    queryUserById.mockReturnValue({ id: 'host', name: 'Casey Bridge', images: ['/casey.webp'] });
    applyStageAction.mockReturnValue({
      appliedEvent,
      sourceId: 'event-1',
      subEventId: 'qualifiers',
      subEventIndex: 0,
      action: 'reopen-scores',
      stageStatus: 'SR',
      stageResultRevision: 1
    });
    appendNotifications.mockImplementation(records => records);
    unreadCount.mockReturnValue(1);

    await TestBed.inject(LocalEventsService).applyStageAction({
      userId: 'host',
      sourceId: 'event-1',
      subEventId: 'qualifiers',
      subEventIndex: 0,
      action: 'reopen-scores'
    });

    const records = appendNotifications.mock.calls[0]?.[0];
    expect(records.map((record: { recipientUserId: string }) => record.recipientUserId))
      .toEqual(['nova', 'riley']);
    expect(records[0]).toMatchObject({
      kind: 'event-stage-scores-under-review',
      title: 'Qualifiers scores under review',
      message: 'Qualifiers scores were reopened and are under review.',
      senderUserId: 'host',
      senderName: 'Casey Bridge',
      payload: {
        stageTitle: 'Qualifiers',
        notification_title_key: 'notification.event.stage.scores-under-review.title',
        notification_message_key: 'notification.event.stage.scores-under-review.message',
        notification_tone: 'info',
        stageIndex: '1',
        stageTotal: '2'
      }
    });
    expect(records[0].payload).not.toHaveProperty('notification_avatar_tone');
    expect(records[0].payload).not.toHaveProperty('notification_avatar_icon');
    expect(syncRealtimeNotificationCount).toHaveBeenCalledWith('nova', 1);
    expect(syncRealtimeNotificationCount).toHaveBeenCalledWith('riley', 1);
  });

  it('keeps manual Final closure separate from short system winner results', async () => {
    const appliedEvent = {
      id: 'event-1',
      title: 'Manual QA Tournament',
      creatorUserId: 'host',
      adminIds: ['host'],
      acceptedMemberUserIds: ['host', 'nova', 'riley'],
      subEvents: [{ id: 'final', name: 'Final' }]
    };
    queryAcceptedTournamentStageMemberUserIds.mockReturnValue(['host', 'riley']);
    queryUserById.mockReturnValue({ id: 'host', name: 'Casey Bridge', images: ['/casey.webp'] });
    applyStageAction.mockReturnValue({
      appliedEvent,
      sourceId: 'event-1',
      subEventId: 'final',
      subEventIndex: 0,
      action: 'finalize-stage',
      stageStatus: 'F'
    });
    querySubEventLeaderboard.mockReturnValue({
      eventId: 'event-1',
      subEventId: 'final',
      title: 'Final',
      leaderboardType: 'Score',
      groups: [{
        advancingMemberIds: ['riley'],
        members: [
          { id: 'host', name: 'Casey Bridge' },
          { id: 'riley', name: 'Riley Outside' }
        ]
      }]
    });
    appendNotifications.mockImplementation(records => records);

    await TestBed.inject(LocalEventsService).applyStageAction({
      userId: 'host',
      sourceId: 'event-1',
      subEventId: 'final',
      subEventIndex: 0,
      action: 'finalize-stage'
    });

    const records = appendNotifications.mock.calls[0]?.[0];
    expect(records.map((record: { recipientUserId: string; kind: string }) =>
      `${record.recipientUserId}:${record.kind}`))
      .toEqual([
        'riley:event-stage-finalized',
        'riley:event-tournament-won',
        'host:event-tournament-not-won'
      ]);
    expect(records[0]).toMatchObject({
      senderUserId: 'host',
      senderName: 'Casey Bridge',
      payload: {
        notification_title_key: 'notification.event.stage.finalized.title',
        notification_message_key: 'notification.event.stage.finalized.message'
      }
    });
    expect(records[0].payload).not.toHaveProperty('notification_avatar_tone');
    expect(records[1]).toMatchObject({
      senderUserId: null,
      senderName: 'MyScoutee System',
      payload: {
        notification_title_key: 'notification.event.tournament.won.title',
        notification_message_key: 'notification.event.tournament.won.message',
        notification_tone: 'success',
        notification_avatar_tone: 'stage',
        notification_avatar_icon: 'emoji_events',
        stageTitle: 'Final',
        stageIndex: '1',
        stageTotal: '1'
      }
    });
    expect(records[2]).toMatchObject({
      senderUserId: null,
      senderName: 'MyScoutee System',
      payload: {
        notification_title_key: 'notification.event.tournament.not-won.title',
        notification_message_key: 'notification.event.tournament.not-won.message',
        notification_tone: 'warning',
        notification_avatar_tone: 'stage',
        notification_avatar_icon: 'emoji_events'
      }
    });
  });

  it('creates a stage-named local Start notification only for assigned stage members', async () => {
    const appliedEvent = {
      id: 'event-1',
      title: 'Manual QA Tournament',
      creatorUserId: 'host',
      adminIds: ['host'],
      acceptedMemberUserIds: ['host', 'nova', 'riley'],
      subEvents: [
        { id: 'qualifiers', name: 'Qualifiers' },
        { id: 'final', name: 'Final' }
      ]
    };
    queryUserById.mockReturnValue({ id: 'host', name: 'Casey Bridge', images: ['/casey.webp'] });
    applyStageAction.mockReturnValue({
      appliedEvent,
      sourceId: 'event-1',
      subEventId: 'final',
      subEventIndex: 1,
      action: 'start-tournament',
      stageStatus: 'A'
    });
    queryAcceptedTournamentStageMemberUserIds.mockReturnValue(['host', 'riley']);
    appendNotifications.mockImplementation(records => records);
    unreadCount.mockReturnValue(1);

    await TestBed.inject(LocalEventsService).applyStageAction({
      userId: 'host',
      sourceId: 'event-1',
      subEventId: 'final',
      subEventIndex: 1,
      action: 'start-tournament'
    });

    const records = appendNotifications.mock.calls[0]?.[0];
    expect(records.map((record: { recipientUserId: string }) => record.recipientUserId))
      .toEqual(['riley']);
    expect(records[0]).toMatchObject({
      kind: 'event-tournament-started',
      title: 'Final started',
      message: 'Final has started. Groups are ready.',
      payload: {
        stageTitle: 'Final',
        notification_title_key: 'notification.event.stage.started.title',
        notification_message_key: 'notification.event.stage.started.message',
        notification_avatar_tone: 'stage',
        notification_avatar_icon: 'emoji_events',
        stageIndex: '2',
        stageTotal: '2'
      }
    });
  });

  it('preserves published gallery images and metadata in local mode', async () => {
    const previous = { ...lifecycleEvent('A'), imageUrl: 'original', imageUrls: ['original', 'second'],
      imageDetails: { original: { location: 'Park', caption: 'Original' } } };
    queryEventRecordById.mockReturnValue(previous);
    saveEventSnapshot.mockImplementation(record => record);
    await TestBed.inject(LocalEventsService).saveActivityEvent(new ActivityEventDetailDTO().apply({
      id: previous.id, userId: previous.userId, imageUrls: ['replacement']
    }));
    expect(saveEventSnapshot.mock.calls[0][0]).toMatchObject({ imageUrl: 'original', imageUrls: previous.imageUrls, imageDetails: previous.imageDetails });
  });

  it('stores event editor local wall times as UTC instants', async () => {
    queryEventRecordById.mockReturnValue(null);
    saveEventSnapshot.mockImplementation(record => record);
    const payload = new ActivityEventDetailDTO().apply({
      id: 'event-1',
      userId: 'host-1',
      creatorUserId: 'host-1',
      dateRange: {
        startAt: '2026-08-06T18:00',
        endAt: '2026-08-06T20:00',
        precision: 'minute'
      }
    });

    await TestBed.inject(LocalEventsService).saveActivityEvent(payload);

    const record = saveEventSnapshot.mock.calls[0]?.[0] as ActivityEventRecord;
    expect(record.startAtIso).toBe(new Date('2026-08-06T18:00').toISOString());
    expect(record.endAtIso).toBe(new Date('2026-08-06T20:00').toISOString());
    expect(payload.startAtIso).toBe('2026-08-06T18:00');
    expect(payload.endAtIso).toBe('2026-08-06T20:00');
  });

  it('prepares the catalog once for 300 occurrences and uses each slot occupancy and rule scope', async () => {
    const start = '2035-09-11T12:00:00Z';
    const templates = Array.from({ length: 300 }, (_, i) => ({ id: 'template-' + i, startAt: start }));
    const slots = templates.map((template, i) => ({
      id: 'slot-' + i, slotTemplateId: template.id, parentEventId: 'trip', title: 'Weekend', timeframe: 'Tuesday',
      startAtIso: start, endAtIso: '2035-09-11T13:00:00Z', capacityTotal: 10,
      acceptedMembers: i === 298 ? 1 : 8, pendingMembers: 0
    }));
    const scope = { appliesTo: 'selected_slots', slotIds: templates.slice(1).map(template => template.id) };
    const pricing = { enabled: true, mode: 'hybrid', basePrice: 25, currency: 'EUR', slotPricingEnabled: true,
      slotOverrides: templates.map(t => ({ slotId: t.id, price: 19 })),
      demandRules: [{ ...scope, id: 'busy', operator: 'gte', capacityFilledPercent: 70, action: { kind: 'increase_amount', value: 9 } }],
      timeRules: [{ ...scope, id: 'autumn', trigger: 'specific_date', specificDateStart: '2035-09-01', specificDateEnd: '2035-09-30',
        action: { kind: 'decrease_amount', value: 2 } }] };
    const trip = { id: 'trip', pricing, slotTemplates: templates, upcomingSlots: slots } as unknown as ActivityEventRecord;
    queryEventRecordById.mockReturnValue(trip);
    const repo = TestBed.inject(LocalEventCheckoutBasketsRepository);
    Object.assign(repo, { loadSlotReservations: async () => ({ basket: null, reservations: [] }) });
    Object.assign(TestBed.inject(LocalEventsRepository), { queryAcceptedEventOwnerIdsByUser: () => new Set(['slot-299']) });
    const service = TestBed.inject(LocalEventsService);
    const prepare = vi.spyOn(PricingBuilder, 'compactPricingConfig');
    try {
      const result = await service.loadCheckoutSlots({ userId: 'alice', eventId: 'trip', cursor: '298', limit: 2 });
      expect(result?.days).toMatchObject([{ slotCount: 300, lowestAmount: 17 }]);
      expect(result?.slots).toMatchObject([
        { id: 'slot-298', amount: 17, bookedByViewer: false },
        { id: 'slot-299', amount: 26, bookedByViewer: true, pricingSummaryRows: [
          { key: 'base:template-299', amount: 19 }, { key: 'demand:busy', amount: 9 }, { key: 'time:autumn', amount: -2 }
        ] }
      ]);
      expect(prepare.mock.calls.filter(([value]) => value === pricing)).toHaveLength(1);
      expect(service.resolveCheckoutSlotPricing(trip, slots[0]).amount).toBe(19);
    } finally {
      prepare.mockRestore();
    }
  });

  it('uses day boundaries, active reservations and stored prices for completed basket rows', async () => {
    const eventId = 'trip';
    const makeSlot = (id: string, day: string) => ({
      id, startAtIso: day + 'T09:00:00Z', endAtIso: day + 'T10:00:00Z',
      capacityTotal: 4, acceptedMembers: 1, pendingMembers: 0
    });
    const first = makeSlot('first', '2035-09-11');
    const second = makeSlot('second', '2035-09-12');
    const trip = {
      id: eventId, title: 'Weekend', pricing: { enabled: true, basePrice: 40, minPrice: 10, maxPrice: 30, currency: 'EUR' },
      subEventDefinitions: [{ id: 'walk', optional: true, name: 'Walk', capacityMax: 3 }],
      upcomingSlots: [second, first, makeSlot('older', '2019-09-12'), makeSlot('invalid', 'bad'),
        makeSlot('early', '2035-09-10'), makeSlot('after', '2035-09-13')]
    };
    queryEventRecordById.mockReturnValue(trip);
    const item = { id: 'entry', kind: 'event', slotSourceId: 'first', sourceId: eventId, amount: 25,
      currency: 'EUR', status: 'confirmed', label: 'Weekend', quantity: 2, resultState: 'pending', pricingSummaryRows: [] };
    const walk = { ...item, id: 'walk', kind: 'sub_event', subEventId: 'walk' };
    const deleted = { ...item, id: 'gone', slotSourceId: 'after', resultState: 'deleted' };
    const paid = { ...item, id: 'paid', slotSourceId: 'second', selectedDateKey: '2035-09-12', resultState: 'succeeded' };
    Object.assign(TestBed.inject(LocalEventCheckoutBasketsRepository), {
      loadSlotReservations: async () => ({
        basket: { sourceId: eventId, userId: 'alice', currency: 'EUR', status: 'confirmed',
          items: [paid, walk, deleted, item, { ...item, id: 'no-slot', slotSourceId: null }] },
        reservations: [item, walk, { ...item, kind: 'resource', id: 'r' }]
      })
    });
    Object.assign(TestBed.inject(LocalEventsRepository), { queryAcceptedEventOwnerIdsByUser: () => new Set() });
    const service = TestBed.inject(LocalEventsService);
    const query = { userId: 'alice', eventId, view: 'day', rangeStart: '2035-09-11', rangeEnd: '2035-09-12' };
    const day = await service.loadCheckoutSlots({ ...query, limit: 1 });
    expect(day).toMatchObject({
      total: 2, nextCursor: '1', slots: [{ id: 'first', availableSlots: 1, amount: 30 }],
      optionalSubEvents: [{ id: 'walk', reservedCount: 2, availableCount: 1 }]
    });
    const basket = await service.loadCheckoutSlots({ ...query, view: 'basket', rangeStart: '2035-09-20' });
    expect(basket?.slots).toMatchObject([
      { id: 'first', amount: 30 }, { id: 'second', amount: 25, bookedByViewer: true }
    ]);
    const upcoming = await service.loadCheckoutSlots({ ...query, rangeEnd: query.rangeStart });
    expect(upcoming?.slots.map(slot => slot.id)).toEqual(['first', 'second', 'after']);
    const past = await service.loadCheckoutSlots({ eventId, userId: 'alice', order: 'past' });
    expect(past?.slots.map(slot => slot.id)).toEqual(['older']);
    expect(await service.loadCheckoutSlots({ ...query, userId: ' ' })).toBeNull();
    queryEventRecordById.mockReturnValue(null);
    expect(await service.loadCheckoutSlots(query)).toBeNull();
  });

  it('hydrates one Activities page in a single basket read, keeping avatars, counters and order', async () => {
    const records = Array.from({ length: 20 }, (_, i) => ({
      id: 'event-' + i, creatorUserId: 'owner', organizerUserId: i ? 'host' : ' '
    }));
    const repo = TestBed.inject(LocalEventsRepository);
    Object.assign(repo, { queryActivitiesEventRecordPage: () => ({ records, total: 25, nextCursor: '20' }) });
    const loadBasketsByEvents = vi.fn(async () => new Map([
      ['event-0', { items: [{ resultState: 'pending' }, { resultState: 'failed' }] }],
      ['event-12', { items: [{ resultState: 'succeeded' }] }]
    ]));
    const loadBasketByEvent = vi.fn(async () => null);
    Object.assign(TestBed.inject(LocalEventCheckoutBasketsRepository), { loadBasketsByEvents, loadBasketByEvent });
    const event = { all: 25 };
    queryUserById.mockImplementation(id => id === 'viewer' ? { activities: { event } } : { images: [id + '.png'] });
    const service = TestBed.inject(LocalEventsService);
    const page = await service.queryActivitiesEventDTOPage(' viewer ', { page: 0, pageSize: 20 });
    expect(loadBasketByEvent).not.toHaveBeenCalled();
    expect(loadBasketsByEvents).toHaveBeenCalledExactlyOnceWith('viewer', records.map(row => row.id));
    expect(page).toMatchObject({ total: 25, nextCursor: '20', eventCounters: event });
    expect(page.eventCounters).not.toBe(event);
    expect(page.items[0]).toMatchObject({ creatorAvatarUrl: 'owner.png', checkoutResultState: 'failed' });
    expect(page.items[12]).toMatchObject({ creatorAvatarUrl: 'host.png', checkoutResultState: 'succeeded' });
    expect(page.items[19].checkoutResultState).toBeNull();
    expect(records[0]).not.toHaveProperty('checkoutResultState');
    records.length = 0;
    queryUserById.mockReturnValue(null);
    const empty = await service.queryActivitiesEventDTOPage('viewer', { page: 2, pageSize: 20 });
    expect(empty.items).toEqual([]);
    expect(empty.eventCounters).toBeUndefined();
    expect(loadBasketsByEvents).toHaveBeenCalledOnce();
  });

  it('rejects a cancelled Activities page before querying or after the store completes', async () => {
    const queryActivitiesEventRecordPage = vi.fn(() => ({ records: [{ id: 'e' }], total: 1 }));
    Object.assign(TestBed.inject(LocalEventsRepository), { queryActivitiesEventRecordPage });
    const service = TestBed.inject(LocalEventsService);
    const controller = new AbortController();
    const read = () => service.queryActivitiesEventDTOPage('viewer', { page: 0, pageSize: 1 }, controller.signal);
    Object.assign(TestBed.inject(LocalEventCheckoutBasketsRepository), {
      loadBasketsByEvents: async () => { controller.abort(); return new Map(); }
    });
    await expect(read()).rejects.toMatchObject({ name: 'AbortError' });
    await expect(read()).rejects.toMatchObject({ name: 'AbortError' });
    expect(queryActivitiesEventRecordPage).toHaveBeenCalledOnce();
  });

  it('exports accepted calendar entries and reuses the event projection without a nested route delay', async () => {
    const row = { ...lifecycleEvent('A'), startAtIso: '2099-04-02T13:00:00Z', endAtIso: '2099-04-02T14:00:00Z',
      location: 'Park', currentUserMembershipStatus: 'accepted' };
    Object.assign(TestBed.inject(LocalEventsRepository), {
      queryCalendarItemsByUser: () => [row, { ...row, id: 'hidden', currentUserMembershipStatus: 'none' }]
    });
    const service = TestBed.inject(LocalEventsService);
    expect((await service.exportCalendar('viewer')).match(/BEGIN:VEVENT/g)).toHaveLength(1);
    expect(await service.readEventDetailById(' ', row.id)).toBeNull();
    expect(await service.readEventDetailById('viewer', '')).toBeNull();
    expect(await service.readEventDetailById('viewer', 'unknown')).toBeNull();
    expect(waitForRouteDelay).toHaveBeenCalledOnce();
    queryEventRecordById.mockReturnValue(row);
    expect(await service.loadEventDetailById(' viewer ', ' event-1 ')).toMatchObject({ title: row.title });
    expect(queryEventRecordById).toHaveBeenLastCalledWith('viewer', 'event-1');
    expect(waitForRouteDelay).toHaveBeenCalledTimes(2);
  });

  const booking = (): EventCheckoutRequest => ({
    userId: 'guest', sourceId: 'event-1', currency: 'EUR', totalAmount: 12, optionalSubEventIds: [],
    assetSelections: [], acceptedPolicyIds: [], appliedPromoCodes: [], lineItems: [],
    basketItems: [{ id: 'seat', kind: 'event', sourceId: 'event-1', amount: 12, label: 'Seat', detail: '',
      currency: 'EUR', status: 'confirmed', quantity: 1, pricingSummaryRows: [] }]
  });

  it('refuses invalid payments and locked tournament registrations before changing the roster', async () => {
    Object.assign(TestBed.inject(LocalEventsRepository), { isTournamentAdmissionLocked: () => true });
    const service = TestBed.inject(LocalEventsService);
    const payment = { userId: 'guest', sourceId: 'event-1', checkoutState: 'pay' as const };
    expect(await service.payEventCheckout({ ...payment, userId: ' ' })).toBeNull();
    expect(await service.payEventCheckout({ ...payment, sourceId: '' })).toBeNull();
    expect(await service.requestJoin('', 'event-1')).toBeNull();
    expect(await service.requestJoin('guest', ' ')).toBeNull();
    expect(await service.requestJoin('guest', 'event-1', { skipLocalRouteDelay: true })).toMatchObject({
      reason: 'tournament-registration-closed', acceptedMembers: 0, pendingMembers: 0, full: false, changed: false
    });
    queryEventRecordById.mockReturnValue({ ...lifecycleEvent('A'), capacityTotal: 2 });
    expect(await service.payEventCheckout({ ...payment, slotSourceId: ' slot ', checkoutSessionId: ' paid ' }))
      .toMatchObject({ reason: 'tournament-registration-closed', full: true, paymentSessionId: 'paid', slotSourceId: 'slot' });
    queryEventRecordById.mockReturnValue({ cancelled: true });
    await expect(service.payEventCheckout(payment)).rejects.toThrow('event.cancelled');
    expect(requestJoin).not.toHaveBeenCalled();
    expect(flushEvents).not.toHaveBeenCalled();
  });

  it('replays a paid order without booking or charging again and checks changed items before the deadline', async () => {
    const source = booking();
    const item = source.basketItems![0];
    const record = { ...lifecycleEvent('A'), startAtIso: '2020-01-01T10:00:00Z', acceptedMemberUserIds: ['guest'] };
    queryEventRecordById.mockReturnValue(record);
    const paid = { items: [{ ...item, status: 'pay' }], checkoutSessionId: 'paid', slotSourceId: 'morning' };
    const loadBasketByEvent = vi.fn().mockResolvedValue(paid);
    Object.assign(TestBed.inject(LocalEventCheckoutBasketsRepository), { loadBasketByEvent });
    const service = TestBed.inject(LocalEventsService);
    const payment = { userId: 'guest', sourceId: record.id, checkoutState: 'pay' as const };
    expect(await service.payEventCheckout(payment)).toMatchObject({
      membershipStatus: 'accepted', slotSourceId: 'morning', paymentSessionId: 'paid'
    });
    loadBasketByEvent.mockResolvedValueOnce({ items: paid.items });
    expect(await service.payEventCheckout({ ...payment, checkoutRequest: source }))
      .toMatchObject({ membershipStatus: 'accepted', paymentSessionId: null, slotSourceId: null });
    for (const change of [{ id: 'new' }, { amount: 17 }, { currency: 'USD' }, { quantity: 2 }]) {
      await expect(service.payEventCheckout({ ...payment,
        checkoutRequest: { ...source, basketItems: [{ ...item, ...change }] } }))
        .rejects.toThrow('event.checkout.payment.deadline.passed');
    }
    loadBasketByEvent.mockResolvedValueOnce(null);
    await expect(service.payEventCheckout(payment)).rejects.toThrow('event.checkout.payment.deadline.passed');
    expect(requestJoin).not.toHaveBeenCalled();
    expect(syncPublishedMainEventChat).not.toHaveBeenCalled();
  });

  it('uses the saved selection without another read and distinguishes waiting from approval', async () => {
    const source = booking();
    const payment = { userId: 'guest', sourceId: source.sourceId, checkoutState: 'pay' as const };
    const before = { ...lifecycleEvent('A'), startAtIso: '2099-12-01T10:00:00Z', pendingRequestMemberUserIds: ['guest'] };
    queryEventRecordById.mockReturnValue(before);
    const loadBasketByEvent = vi.fn().mockResolvedValue(null);
    const saveBasket = vi.fn(async value => value);
    const updateBasketState = vi.fn();
    Object.assign(TestBed.inject(LocalEventCheckoutBasketsRepository), { loadBasketByEvent, saveBasket, updateBasketState });
    const service = TestBed.inject(LocalEventsService);
    for (const pendingReason of ['waitlist', 'approval'] as const) {
      requestJoin.mockReturnValue({ ...before, pendingReason });
      expect(await service.payEventCheckout({ ...payment, checkoutRequest: source }))
        .toMatchObject({ membershipStatus: 'pending', pendingReason });
      expect(updateBasketState).toHaveBeenLastCalledWith(expect.objectContaining({
        checkoutState: pendingReason === 'waitlist' ? 'waiting' : 'approval-pending', resultState: null
      }));
    }
    expect(loadBasketByEvent).not.toHaveBeenCalled();
    expect(saveBasket).toHaveBeenCalledTimes(2);
    expect(await service.payEventCheckout(payment)).toBeNull();
    loadBasketByEvent.mockResolvedValueOnce({ items: [{ quantity: 0, amount: 1 }] });
    requestJoin.mockReturnValue(null);
    expect(await service.payEventCheckout(payment)).toBeNull();
    expect(synchronizeTicketForMemberChange).not.toHaveBeenCalled();
  });

  it('updates existing slot members without duplicating chat, invites or ticket changes', async () => {
    const source = booking();
    const updateBasketState = vi.fn();
    const saveBasket = vi.fn(async row => row);
    Object.assign(TestBed.inject(LocalEventCheckoutBasketsRepository), { updateBasketState, saveBasket });
    const service = TestBed.inject(LocalEventsService);
    const parent = { ...lifecycleEvent('A'), startAtIso: '2099-12-01T10:00:00Z', full: true };
    const accepted = { ...parent, id: 'slot', acceptedMemberUserIds: ['guest'] };
    queryEventRecordById.mockImplementation((_id, sourceId) => sourceId === 'slot' ? accepted : parent);
    const options = { checkoutState: 'confirmed' as const, basketItems: source.basketItems };
    expect(await service.requestJoin('guest', parent.id, { ...options, slotSourceId: 'slot' }))
      .toMatchObject({ sourceId: 'slot', full: true, membershipStatus: 'accepted' });
    expect(updateBasketState).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ resultState: 'succeeded' }));
    for (const membership of [{ pendingMemberUserIds: ['guest'] }, { pendingRequestMemberUserIds: ['guest'] }]) {
      queryEventRecordById.mockReturnValue({ ...parent, ...membership });
      expect((await service.requestJoin('guest', parent.id, { ...source, ...options }))?.membershipStatus).toBe('pending');
    }
    expect(requestJoin).not.toHaveBeenCalled();
    expect(synchronizeTicketForMemberChange).not.toHaveBeenCalled();
    expect(syncPublishedMainEventChat).not.toHaveBeenCalled();
    expect(markUnreadBySource).not.toHaveBeenCalled();
    expect(flushEvents).toHaveBeenCalledTimes(3);
  });

  it('synchronizes checkout when a new join succeeds, with or without a supplied basket', async () => {
    const source = booking();
    const updateBasketState = vi.fn();
    const saveBasket = vi.fn(async row => row);
    Object.assign(TestBed.inject(LocalEventCheckoutBasketsRepository), { updateBasketState, saveBasket });
    const service = TestBed.inject(LocalEventsService);
    const parent = { ...lifecycleEvent('A'), startAtIso: '2099-12-01T10:00:00Z' };
    queryEventRecordById.mockReturnValue(parent);
    requestJoin.mockReturnValue({ ...parent, acceptedMemberUserIds: ['guest'] });
    expect((await service.requestJoin('guest', parent.id, { checkoutState: 'confirmed' }))?.membershipStatus).toBe('accepted');
    expect(updateBasketState).toHaveBeenCalledTimes(2);
    expect(saveBasket).not.toHaveBeenCalled();
    await service.requestJoin('guest', parent.id, { checkoutState: 'confirmed', basketItems: source.basketItems, paymentSessionId: 'p' });
    expect(saveBasket).toHaveBeenCalledOnce();
    expect(updateBasketState).toHaveBeenLastCalledWith(expect.objectContaining({ resultState: 'succeeded', checkoutSessionId: 'p' }));
    expect(synchronizeTicketForMemberChange).toHaveBeenCalledTimes(2);
    requestJoin.mockReturnValue(null);
    expect(await service.requestJoin('guest', parent.id)).toBeNull();
  });

  it('only exposes an eligible viewer’s VIP offer and detaches it from the stored invitation', async () => {
    const eventMembership = vi.fn();
    const loadMembersByOwner = vi.fn(async () => [{ userId: 'viewer' }]);
    TestBed.overrideProvider(LocalActivityMembersRepository, { useValue: { eventMembership } });
    TestBed.overrideProvider(LocalActivityMembersService, { useValue: { loadMembersByOwner } });
    Object.assign(TestBed.inject(LocalEventCheckoutBasketsRepository), { loadBasketByEvent: async () => null });
    queryEventRecordById.mockReturnValue(lifecycleEvent('A'));
    const service = TestBed.inject(LocalEventsService);
    const open = () => service.loadInvitationContext(' viewer ', ' event-1 ');
    expect(await service.loadInvitationContext('', 'id')).toBeNull();
    expect(await service.loadInvitationContext('viewer', '')).toBeNull();
    const offer = { enabled: true, audience: { enabled: true, vipPrice: 0 } };
    const invite = { status: 'pending', requestKind: 'invite', eventVipInvitation: true, eventVipOfferedPricing: offer };
    eventMembership.mockReturnValue(invite);
    const context = await open();
    expect(eventMembership).toHaveBeenCalledExactlyOnceWith('event-1', 'viewer');
    expect(loadMembersByOwner).toHaveBeenCalledExactlyOnceWith({ ownerType: 'event', ownerId: 'event-1' });
    expect(context).toMatchObject({ vipPricingOffer: offer, members: [{ userId: 'viewer' }], checkoutBasket: null });
    expect(context?.vipPricingOffer?.audience).not.toBe(offer.audience);
    eventMembership.mockReturnValue({ ...invite, status: 'accepted', eventVipAcceptedAtIso: '2026-03-01' });
    expect((await open())?.vipPricingOffer).toEqual(offer);
    for (const change of [{ status: 'accepted' }, { status: 'disqualified' }, { requestKind: 'join' },
      { eventVipOfferedPricing: { enabled: false } }, { eventVipOfferedPricing: { audience: { enabled: true, vipPrice: null } } },
      { eventVipOfferedPricing: null }, { eventVipInvitation: false }]) {
      eventMembership.mockReturnValue({ ...invite, ...change });
      expect((await open())?.vipPricingOffer).toBeNull();
    }
  });

  it('loads one aggregate stage snapshot and persists group and round changes before returning', async () => {
    const groups = [{ id: 'group' }];
    const leaderboard = { entries: [{ scoreValue: 3 }] };
    const snapshot = { groups, leaderboard };
    const queryTournamentStageSnapshot = vi.fn(() => snapshot);
    const queryTournamentStageGroups = vi.fn(() => groups);
    querySubEventLeaderboard.mockReturnValue(leaderboard);
    Object.assign(TestBed.inject(LocalEventsRepository), {
      queryTournamentStageSnapshot, queryTournamentStageGroups,
      queryTournamentGroups: () => ({ groups }),
      saveTournamentGroup: () => ({ groups }),
      deleteTournamentGroup: () => ({ groups: [] }),
      upsertSubEventLeaderboardEntry: () => leaderboard
    });
    const query = vi.fn(() => ({ revision: 1 }));
    const apply = vi.fn(() => ({ revision: 2 }));
    const flushToIndexedDb = vi.fn(async () => {});
    Object.assign(TestBed.inject(LocalMingleRepository), { query, apply, flushToIndexedDb });
    const service = TestBed.inject(LocalEventsService);
    const stage = { eventId: 'event', stageId: 'round', userId: 'guest' };
    const edit = { actorUserId: 'host', eventId: stage.eventId, subEventId: stage.stageId, groupId: 'group' };
    expect(await service.queryTournamentStageSnapshot(stage)).toBe(snapshot);
    expect(queryTournamentStageSnapshot).toHaveBeenCalledExactlyOnceWith(stage);
    expect(queryTournamentStageGroups).not.toHaveBeenCalled();
    expect(querySubEventLeaderboard).not.toHaveBeenCalled();
    expect(await service.queryTournamentStageGroups(stage)).toBe(groups);
    expect(await service.querySubEventLeaderboard(stage.eventId, stage.stageId)).toBe(leaderboard);
    expect(await service.queryTournamentGroups(stage)).toEqual({ groups });
    expect(await service.saveTournamentGroup({ ...edit, name: 'Team', capacityMin: 1, capacityMax: 3 })).toEqual({ groups });
    expect(await service.deleteTournamentGroup(edit)).toEqual({ groups: [] });
    expect(flushEvents).toHaveBeenCalledTimes(2);
    expect(await service.upsertSubEventLeaderboardEntry({ ...edit, mode: 'score', scoreValue: 3 })).toBe(leaderboard);
    expect(await service.queryMingleState('guest', 'event', 3)).toEqual({ revision: 1 });
    expect(query).toHaveBeenCalledExactlyOnceWith('guest', 'event', 3);
    expect(await service.applyMingleAction('event', 'guest', 'start', 1)).toEqual({ revision: 2 });
    expect(apply).toHaveBeenCalledExactlyOnceWith('event', 'guest', 'start', 1);
    expect(flushToIndexedDb).toHaveBeenCalledTimes(2);
  });

  it('hydrates only participant slots with the matching resource and live stage state', async () => {
    const querySubEventsByEventId = vi.fn();
    const ref = { ownerId: 'slot', subEventId: 'stage' };
    const filtered = [{ id: 'slot', subEventItems: [{ id: 'stage' }] }];
    const filterSubEventsSlotsForParticipant = vi.fn(() => filtered);
    Object.assign(TestBed.inject(LocalEventsRepository), {
      querySubEventsByEventId, filterSubEventsSlotsForParticipant,
      queryAcceptedEventOwnerIdsByUser: () => new Set(['root'])
    });
    const asset = { ...ref, assetOwnerUserId: 'viewer' };
    const querySubEventResourceRecordsByRefs = vi.fn(() => [asset, { ...asset, status: 'D' }]);
    const queryRecordsByRefs = vi.fn(() => [{ ...ref, stageStatus: 'F', groupsCount: 2 }, { ...ref, status: 'D' }]);
    Object.assign(TestBed.inject(LocalActivityResourcesRepository), { querySubEventResourceRecordsByRefs });
    Object.assign(TestBed.inject(LocalActivitySubEventStageRuntimeRepository), { queryRecordsByRefs });
    const service = TestBed.inject(LocalEventsService);
    expect(await service.loadSubEventsById('', 'event')).toBeNull();
    expect(await service.loadSubEventsById('viewer', ' ')).toBeNull();
    expect(await service.loadSubEventsById('viewer', 'missing')).toBeNull();
    const query = { userId: 'viewer', eventId: 'event', participantOnly: true };
    const load = (mode: string) => {
      querySubEventsByEventId.mockReturnValue({ parentEventId: 'root', parentRecord: { id: 'root', mode } });
      return service.loadSubEventsById(' viewer ', ' event ', query);
    };
    expect(await load('other')).toBeNull();
    expect(await load('Tournament')).toMatchObject({
      mode: 'Tournament', canAccessResources: true,
      slots: [{ id: 'slot', subEventItems: [{ stageStatus: 'F', groupsCount: 2 }] }]
    });
    expect(filterSubEventsSlotsForParticipant).toHaveBeenCalledExactlyOnceWith('viewer', expect.any(Array), true);
    expect(querySubEventResourceRecordsByRefs).toHaveBeenCalledExactlyOnceWith([asset]);
    expect(queryRecordsByRefs).toHaveBeenCalledExactlyOnceWith([ref]);
    expect((await load('Mingle'))?.mode).toBe('Mingle');
    expect((await load('Casual'))?.mode).toBe('Casual');
  });

  it('uses the parent currency or the selected fallback for an empty basket of slots', async () => {
    const child = { id: 'slot', parentEventId: 'root' };
    queryEventRecordById.mockReturnValueOnce(child).mockReturnValueOnce({ id: 'root', pricing: { currency: 'EUR' } })
      .mockReturnValueOnce(child).mockReturnValueOnce(null);
    const loadSlotReservations = vi.fn(async () => ({ basket: null, reservations: [] }));
    Object.assign(TestBed.inject(LocalEventCheckoutBasketsRepository), { loadSlotReservations });
    Object.assign(TestBed.inject(LocalEventsRepository), { queryAcceptedEventOwnerIdsByUser: () => new Set() });
    const service = TestBed.inject(LocalEventsService);
    const load = () => service.loadCheckoutSlots({ userId: 'viewer', eventId: child.id, view: 'basket' });
    expect(await load()).toMatchObject({ eventId: 'root', currency: 'EUR', slots: [] });
    expect(await load()).toMatchObject({ eventId: 'slot', currency: 'USD', slots: [] });
    expect(loadSlotReservations.mock.calls).toEqual([['viewer', 'root'], ['viewer', 'slot']]);
  });

  it('normalizes legacy promotional records, falling back to the slot if its parent is missing', async () => {
    const service = TestBed.inject(LocalEventsService);
    expect(await service.validateCheckoutPromoCode({ sourceId: ' ', code: 'ignored' })).toBeNull();
    const validate = (code: string) => service.validateCheckoutPromoCode({ sourceId: 'slot', code });
    const audience = { enabled: true };
    queryEventRecordById.mockReturnValueOnce({ pricing: { audience } });
    expect((await validate('unknown'))?.valid).toBe(false);
    queryEventRecordById.mockReturnValueOnce({ parentEventId: 'missing', pricing: {
      audience: { ...audience, promoCodes: [{}, { code: 'legacy', action: { kind: 'decrease_percent' } }] }
    } }).mockReturnValue(null);
    expect(await validate('legacy')).toMatchObject({ valid: true, promoCode: { id: '', action: { value: 0 } } });
    expect((await validate(null!))?.valid).toBe(false);
  });

  it('keeps unavailable days at zero and ignores sold-out prices when quoting a mixed day', async () => {
    const start = '2099-03-26T14:00:00Z';
    const end = '2099-03-26T15:00:00Z';
    const selected = { id: 'open', startAtIso: start, endAtIso: end, capacityTotal: 4, acceptedMembers: 1, pendingMembers: 1 };
    const trip = {
      id: 'trip', title: 'Weekend', pricing: { enabled: false },
      upcomingSlots: [
        { id: 'invalid-start', startAtIso: null, endAtIso: end },
        { ...selected, id: 'sold', capacityTotal: 2 },
        selected,
        { ...selected, id: 'full', capacityTotal: 1 },
        { id: 'empty', startAtIso: '2099-03-27T14:00:00Z', capacityTotal: 0 }
      ]
    };
    queryEventRecordById.mockReturnValue(trip);
    const loadSlotReservations = vi.fn(async () => ({
      basket: null, reservations: [{ kind: 'resource' }, { kind: 'event', slotSourceId: 'open', quantity: 0 }]
    }));
    Object.assign(TestBed.inject(LocalEventCheckoutBasketsRepository), { loadSlotReservations });
    Object.assign(TestBed.inject(LocalEventsRepository), { queryAcceptedEventOwnerIdsByUser: () => new Set(['open']) });
    const service = TestBed.inject(LocalEventsService);
    const result = await service.loadCheckoutSlots({ userId: 'guest', eventId: 'trip', rangeStart: 'invalid' });
    expect(result?.days).toMatchObject([
      { dateKey: '2099-03-26', slotCount: 3, availableSlots: 1, bookedByViewer: true, lowestAmount: 0 },
      { dateKey: '2099-03-27', slotCount: 1, availableSlots: 0, bookedByViewer: false, lowestAmount: 0 }
    ]);
    const time = (iso: string) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    expect(result?.slots.find(row => row.id === 'open')?.timeframe)
      .toBe(new Date(start).toLocaleDateString('en-US') + ' · ' + time(start) + ' - ' + time(end));
    expect(result?.slots.find(row => row.id === 'empty')?.timeframe).toBe('');
    expect(result?.slots[0].timeframe).toBe('');
  });

  it('merges optional definitions in source order, applies reservations and retains a detached booking', async () => {
    const source = booking();
    const definition = { id: 'walk', optional: true, name: 'Walk', description: 'Bring boots', capacityMax: 3,
      pricing: { enabled: true, basePrice: 3, currency: 'EUR' } };
    const event = { id: 'event-1', title: 'Weekend', startAtIso: '2099-07-14T16:00:00Z', endAtIso: '2099-07-14T17:00:00Z',
      subEventsEnabled: true, subEventDefinitions: [definition, null, { optional: true, pricing: { enabled: true } }],
      slotTemplates: [{ id: 'sat', subEventDefinitions: [{ ...definition, name: 'Duplicate' }, { id: 'required' }] }]
    };
    queryEventRecordById.mockReturnValue(event);
    const detached = { ...source.basketItems![0], slotSourceId: 'removed', amount: 0, pricingSummaryRows: [] };
    const loadSlotReservations = vi.fn(async () => ({
      basket: { ...source, status: 'confirmed', items: [detached] },
      reservations: [{ kind: 'sub_event', subEventId: 'walk', quantity: 4 }]
    }));
    Object.assign(TestBed.inject(LocalEventCheckoutBasketsRepository), { loadSlotReservations });
    Object.assign(TestBed.inject(LocalEventsRepository), { queryAcceptedEventOwnerIdsByUser: () => new Set() });
    const service = TestBed.inject(LocalEventsService);
    const load = () => service.loadCheckoutSlots({ userId: 'guest', eventId: event.id, view: 'basket' });
    const result = await load();
    expect(result?.optionalSubEvents).toMatchObject([
      { id: 'walk', name: 'Walk', description: 'Bring boots', amount: 3, currency: 'EUR', availableCount: 0,
        reservedCount: 4, pricingSummaryRows: [{ amount: 3, label: 'Walk' }] },
      { id: 'subevent-3', name: 'subevent-3', reservedCount: 0, pricingSummaryRows: [{ label: 'Optional sub event' }] }
    ]);
    expect(result?.slots).toMatchObject([{ id: 'removed', startAtIso: event.startAtIso, endAtIso: event.endAtIso,
      timeframe: 'Selected slot', amount: 0, currency: 'EUR' }]);
    event.subEventsEnabled = false;
    expect((await load())?.optionalSubEvents).toEqual([]);
  });

  it('restores rooms, tickets and the exact menu directions after a suppressed membership returns', async () => {
    const restored = { ...lifecycleEvent('A'), capacityTotal: 2 };
    const rooms = [{ ownerType: 'event', ownerId: 'child' }];
    const joinActivityRooms = vi.fn();
    Object.assign(TestBed.inject(WorkspaceChatsRepository), { joinActivityRooms });
    const repo = TestBed.inject(LocalEventsRepository);
    const before = repo.queryUserEventCounterSnapshot('viewer');
    before.event.trash = 3;
    const after = { ...before, events: 3, event: { ...before.event, all: 3, active: 3, trash: 0 } };
    Object.assign(repo, { restoreItem: () => rooms,
      queryUserEventCounterSnapshot: vi.fn().mockReturnValueOnce(before).mockReturnValue(after) });
    peekKnownItemById.mockReturnValueOnce({ ...restored, status: 'T' }).mockReturnValue(restored);
    const result = await TestBed.inject(LocalEventsService).restoreItem('viewer', 'event-1');
    const counterDelta = { events: 1, event: { all: 1, active: 1, trash: -1 } };
    expect(result).toMatchObject({ action: 'restore', membershipStatus: 'restored', counterDelta,
      full: true, changed: true, acceptedMembers: 2, pendingMembers: 1, capacityTotal: 2 });
    expect(patchUserActivityCounterDeltas).toHaveBeenCalledExactlyOnceWith('viewer', counterDelta);
    expect(syncExistingEventChat).toHaveBeenCalledExactlyOnceWith(restored);
    expect(joinActivityRooms).toHaveBeenCalledExactlyOnceWith(rooms, 'viewer');
    expect(synchronizeTicketsForEvent).toHaveBeenCalledExactlyOnceWith('event-1');
    expect(flushEvents).toHaveBeenCalledOnce();
  });

  it('distinguishes a refused restore from an unchanged item without child rooms', async () => {
    const restoreItem = vi.fn().mockReturnValueOnce(null).mockReturnValue(undefined);
    Object.assign(TestBed.inject(LocalEventsRepository), { restoreItem });
    const service = TestBed.inject(LocalEventsService);
    peekKnownItemById.mockReturnValueOnce({ status: 'T' }).mockReturnValueOnce(null).mockReturnValue({ id: 'existing' });
    expect(await service.restoreItem('viewer', 'full')).toMatchObject({
      changed: false, membershipStatus: 'unchanged', reason: 'restore-unavailable', counterDelta: null
    });
    expect(synchronizeTicketsForEvent).not.toHaveBeenCalled();
    expect(await service.restoreItem('viewer', 'existing')).toMatchObject({
      changed: false, membershipStatus: 'restored', full: false, capacityTotal: 0, acceptedMembers: 0, pendingMembers: 0
    });
    expect(syncExistingEventChat).not.toHaveBeenCalled();
    expect(synchronizeTicketsForEvent).toHaveBeenCalledExactlyOnceWith('existing');
    expect(patchUserActivityCounterDeltas).not.toHaveBeenCalled();
  });

  it('only persists eligible watch changes, including clearing a redundant watch after admission', async () => {
    const watchEvent = vi.fn();
    const unwatchEvent = vi.fn();
    const takeOverItem = vi.fn();
    Object.assign(TestBed.inject(LocalEventsRepository), { watchEvent, unwatchEvent, takeOverItem });
    const service = TestBed.inject(LocalEventsService);
    expect(await service.watchEvent('', 'event-1')).toBeNull();
    expect(await service.watchEvent('viewer', ' ')).toBeNull();
    expect(await service.watchEvent('viewer', 'missing')).toBeNull();
    const event = { id: 'event-1', status: 'A', creatorUserId: 'host', visibility: 'Public', watched: false };
    peekKnownItemById.mockReturnValue(event);
    expect(await service.watchEvent(' viewer ', ' event-1 ')).toMatchObject({
      watched: true, changed: true, eventCounters: { watchlist: 0 }
    });
    expect(watchEvent).toHaveBeenCalledExactlyOnceWith('viewer', 'event-1');
    expect(await service.unwatchEvent('viewer', 'event-1')).toMatchObject({ changed: false });
    expect(await service.watchEvent('host', 'event-1')).toMatchObject({ watched: false, changed: false });
    peekKnownItemById.mockReturnValue({ ...event, currentUserMembershipStatus: 'accepted', watched: true });
    expect(await service.watchEvent('viewer', 'event-1')).toMatchObject({ watched: false, changed: true });
    expect(unwatchEvent).toHaveBeenCalledExactlyOnceWith('viewer', 'event-1');
    expect(flushEvents).toHaveBeenCalledTimes(2);
    await service.takeOverItem('viewer', 'event-1');
    expect(takeOverItem).toHaveBeenCalledExactlyOnceWith('viewer', 'event-1');
  });

  it('checks each watcher against the event roster even when the editor is an accepted participant', async () => {
    const before = { ...lifecycleEvent('A'), creatorUserId: 'host', full: true, visibility: 'Public' };
    const after = { ...before, full: false, currentUserMembershipStatus: 'accepted',
      watchingUserIds: ['host', 'accepted-member', ' visitor ', 'visitor', ''] };
    queryEventRecordById.mockReturnValue(before);
    saveEventSnapshot.mockReturnValue(after);
    await TestBed.inject(LocalEventsService).saveActivityEvent(new ActivityEventDetailDTO().apply({
      id: before.id, userId: 'host', creatorUserId: 'host'
    }));
    expect(appendNotifications).toHaveBeenCalledExactlyOnceWith([
      expect.objectContaining({ recipientUserId: 'visitor', kind: 'event-watchlist-available' })
    ]);
  });

  it('retains existing subscriptions on an editor save and tells outside watchers about a new schedule', async () => {
    const before = { ...lifecycleEvent('A'), creatorUserId: 'host', userId: 'host', visibility: 'Public',
      watchingUserIds: ['accepted-member', 'pending-invitee', 'visitor'], startAtIso: '2027-01-05T12:00:00Z' };
    queryEventRecordById.mockReturnValue(before);
    saveEventSnapshot.mockImplementation(record => ({ ...before, watchingUserIds: record.watchingUserIds, startAtIso: record.startAtIso }));
    await TestBed.inject(LocalEventsService).saveActivityEvent(new ActivityEventDetailDTO().apply({
      id: before.id, userId: 'host', creatorUserId: 'host', dateRange: {
        startAt: '2027-01-06T12:00', endAt: '2027-01-06T13:00', precision: 'minute'
      }
    }));
    expect(saveEventSnapshot.mock.calls[0][0].watchingUserIds).toEqual(before.watchingUserIds);
    expect(appendNotifications).toHaveBeenCalledExactlyOnceWith([expect.objectContaining({
      kind: 'event-details-changed', recipientUserId: 'visitor', payload: expect.objectContaining({ changeReasons: 'schedule' })
    })]);
  });

  it('only cancels for organizers or members with changed terms, without repeating cancellation notices', async () => {
    const cancelEventPayments = vi.fn().mockReturnValue([]);
    const flushToIndexedDb = vi.fn();
    TestBed.overrideProvider(PartnerIntegrationRepository, { useValue: { cancelEventPayments, flushToIndexedDb } });
    const cancelItem = vi.fn();
    Object.assign(TestBed.inject(LocalEventsRepository), { cancelItem });
    const service = TestBed.inject(LocalEventsService);
    expect(await service.cancelItem('host', 'gone')).toBeNull();
    const event = { ...lifecycleEvent('A'), creatorUserId: 'host' };
    peekKnownItemById.mockReturnValue(event);
    await expect(service.cancelItem('guest', 'event-1')).rejects.toThrow('No changed-terms');
    expect(cancelEventPayments).not.toHaveBeenCalled();
    expect(await service.cancelItem('host', 'event-1')).toMatchObject({ action: 'cancel', changed: true });
    expect(cancelEventPayments).toHaveBeenCalledExactlyOnceWith('event-1', undefined);
    expect(cancelItem).toHaveBeenCalledExactlyOnceWith('host', 'event-1');
    peekKnownItemById.mockReturnValue({ ...event, cancelled: true, adminIds: ['admin'] });
    await service.cancelItem('admin', 'event-1');
    expect(appendNotifications).toHaveBeenCalledExactlyOnceWith([
      expect.objectContaining({ kind: 'event-cancelled', recipientUserId: 'accepted-member' }),
      expect.objectContaining({ kind: 'event-cancelled', recipientUserId: 'pending-invitee' })
    ]);
    expect(synchronizeTicketsForEvent).toHaveBeenCalledTimes(2);
    expect(flushToIndexedDb).toHaveBeenCalledTimes(2);
  });

  it('settles organizer payments before trashing and leaves other members’ payments untouched', async () => {
    const cancelEventPayments = vi.fn();
    const flushToIndexedDb = vi.fn();
    TestBed.overrideProvider(PartnerIntegrationRepository, { useValue: { cancelEventPayments, flushToIndexedDb } });
    const service = TestBed.inject(LocalEventsService);
    const event = { ...lifecycleEvent('A'), creatorUserId: 'host', full: true };
    peekKnownItemById.mockReturnValue(event);
    expect(await service.trashItem('member', event.id)).toMatchObject({ full: true, changed: true });
    expect(cancelEventPayments).not.toHaveBeenCalled();
    peekKnownItemById.mockReturnValue({ ...event, adminIds: ['admin'] });
    await service.trashItem('admin', event.id);
    expect(cancelEventPayments).toHaveBeenCalledExactlyOnceWith(event.id);
    expect(flushToIndexedDb.mock.invocationCallOrder[0]).toBeLessThan(trashItem.mock.invocationCallOrder[1]);
  });

  it('blocks cancelled publications until the draft has settled, then clears only ordinary memberships', async () => {
    const updateBasketState = vi.fn();
    const peekRecordsByOwner = vi.fn().mockReturnValue([
      { userId: 'host', role: 'Admin' }, { userId: 'guest', role: 'Member' }
    ]);
    TestBed.overrideProvider(LocalActivityMembersRepository, { useValue: { peekRecordsByOwner } });
    Object.assign(TestBed.inject(LocalEventCheckoutBasketsRepository), { updateBasketState });
    const service = TestBed.inject(LocalEventsService);
    const cancelled = { ...lifecycleEvent('DR'), cancelled: true };
    peekKnownItemById.mockReturnValueOnce({ ...cancelled, status: 'A' })
      .mockReturnValueOnce({ ...cancelled, cancellationRefundsPending: true })
      .mockReturnValueOnce(cancelled).mockReturnValue(lifecycleEvent('A'));
    await expect(service.publishItem('host', 'event-1')).rejects.toThrow('event.cancelled');
    await expect(service.publishItem('host', 'event-1')).rejects.toThrow('event.cancelled');
    expect(peekRecordsByOwner).not.toHaveBeenCalled();
    expect(publishItem).not.toHaveBeenCalled();
    await service.publishItem('host', 'event-1');
    expect(leaveEvent).toHaveBeenCalledExactlyOnceWith('guest', 'event-1', { removeMembershipOnly: true });
    expect(updateBasketState).toHaveBeenCalledExactlyOnceWith({
      userId: 'guest', sourceId: 'event-1', checkoutState: 'draft', resultState: 'deleted'
    });
    expect(publishItem).toHaveBeenCalledOnce();
  });

  it('keeps publication retries and unavailable drafts from duplicating chat or invitations', async () => {
    const service = TestBed.inject(LocalEventsService);
    expect(await service.publishItem('host', 'gone')).toMatchObject({ changed: false, reason: 'event-unavailable' });
    expect(await service.unpublishItem('host', 'gone')).toMatchObject({ changed: false, reason: 'event-unavailable' });
    peekKnownItemById.mockReturnValue(lifecycleEvent('A'));
    expect(await service.publishItem('host', 'event-1')).toMatchObject({ changed: false });
    peekKnownItemById.mockReturnValue(lifecycleEvent('DR'));
    expect(await service.unpublishItem('host', 'event-1')).toMatchObject({ changed: false });
    expect(syncPublishedMainEventChat).not.toHaveBeenCalled();
    expect(appendNotifications).not.toHaveBeenCalled();
  });

  it('notifies distinct organizers on request and cancellation, keeps invitation and chat counters in sync', async () => {
    const service = TestBed.inject(LocalEventsService);
    const before = { ...lifecycleEvent('A'), creatorUserId: 'host', adminIds: [' host ', 'co-host', 'viewer'],
      title: ' ', pendingMemberUserIds: [], invitedMemberUserIds: [] };
    const pending = { ...before, pendingMemberUserIds: ['viewer'], pendingReason: 'approval' };
    queryEventRecordById.mockReturnValueOnce(before).mockReturnValue(pending);
    queryUserById.mockReturnValue({ name: ' ', images: ['image'], activities: { chats: 3, chat: { all: 3 } } });
    requestJoin.mockReturnValue(pending);
    expect(await service.requestJoin('viewer', 'event-1', { pendingReason: 'approval' }))
      .toMatchObject({ membershipStatus: 'pending' });
    expect(appendNotifications.mock.calls[0][0]).toEqual(['host', 'co-host'].map(recipientUserId =>
      expect.objectContaining({ recipientUserId, senderName: 'viewer', senderAvatarUrl: 'image',
        kind: 'event-admin-join-request', payload: expect.objectContaining({ membershipAction: 'requested',
          eventTitle: 'event-1', notification_status_badge_fallback: 'Pending' }) })));
    await service.requestJoin('viewer', 'event-1', { pendingReason: 'approval' });
    expect(appendNotifications).toHaveBeenCalledOnce();
    queryInvitationItemsByUser.mockReturnValue([pending]);
    markUnreadBySource.mockReturnValue(1);
    unreadCount.mockReturnValue(2);
    leaveEvent.mockReturnValue({ record: before, rooms: [], childRooms: [] });
    const updateBasketState = vi.fn().mockResolvedValue(null);
    Object.assign(TestBed.inject(LocalEventCheckoutBasketsRepository), { updateBasketState });
    const result = await service.leaveEvent('viewer', 'event-1', { removeMembershipOnly: true, checkoutState: 'cancelled' });
    expect(result).toMatchObject({ action: 'leave', chats: 3 });
    expect(updateBasketState).toHaveBeenCalledExactlyOnceWith({ userId: 'viewer', sourceId: 'event-1',
      checkoutState: 'cancelled', resultState: null, checkoutSessionId: null });
    expect(syncRealtimeNotificationCount).toHaveBeenCalledExactlyOnceWith('viewer', 2);
    expect(appendNotifications.mock.calls[1][0]).toEqual(['host', 'co-host'].map(recipientUserId =>
      expect.objectContaining({ recipientUserId, kind: 'event-admin-join-request-cancelled',
        payload: expect.objectContaining({ membershipAction: 'cancelled', notification_status_badge_tone: 'warning' }) })));
  });

  it('detaches child chats, records the cancelled session and only alerts visible watchers of freed slots', async () => {
    const service = TestBed.inject(LocalEventsService);
    expect(await service.leaveEvent('', 'event-1')).toBeNull();
    expect(await service.leaveEvent('viewer', ' ')).toBeNull();
    expect(leaveEvent).not.toHaveBeenCalled();
    const owner = { ownerType: 'event', ownerId: 'slot' };
    const leaveActivityRoom = vi.fn();
    const updateBasketState = vi.fn().mockResolvedValue(null);
    Object.assign(TestBed.inject(WorkspaceChatsRepository), { leaveActivityRoom });
    Object.assign(TestBed.inject(LocalEventCheckoutBasketsRepository), { updateBasketState });
    const before = { ...lifecycleEvent('A'), creatorUserId: 'host', slotsEnabled: true, watchingUserIds: ['visitor'],
      acceptedMemberUserIds: ['host', 'viewer'], upcomingSlots: [{ capacityTotal: 2, acceptedMembers: 2 }] };
    const after = { ...before, title: undefined, watchingUserIds: undefined, acceptedMemberUserIds: ['host'],
      upcomingSlots: [{ capacityTotal: 2, acceptedMembers: 1 }, {}] };
    queryEventRecordById.mockReturnValueOnce(before).mockReturnValue(after);
    leaveEvent.mockReturnValue({ record: after, rooms: [], childRooms: [owner] });
    await service.leaveEvent('viewer', 'event-1', { removeMembershipOnly: true, checkoutState: 'cancelled',
      checkoutSessionId: 'ref', checkoutResultState: 'deleted' });
    expect(updateBasketState).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      checkoutSessionId: 'ref', resultState: 'deleted'
    }));
    expect(leaveActivityRoom).toHaveBeenCalledExactlyOnceWith(owner, 'viewer', expect.any(String));
    expect(appendNotifications).toHaveBeenCalledExactlyOnceWith([expect.objectContaining({
      recipientUserId: 'visitor', kind: 'event-watchlist-available', title: before.title
    })]);
  });

  it('does not send a cancellation to the departing user or create alerts for an unknown event', async () => {
    const service = TestBed.inject(LocalEventsService);
    const departing = { id: 'event-1', creatorUserId: 'guest', pendingRequestMemberUserIds: ['guest'] };
    leaveEvent.mockReturnValue({ record: { id: 'event-1', full: true } });
    queryEventRecordById.mockReturnValue(departing);
    await service.leaveEvent('guest', 'event-1');
    queryEventRecordById.mockReturnValue({ ...departing, id: null });
    await service.leaveEvent('guest', 'event-1');
    leaveEvent.mockReturnValue(null);
    expect(await service.leaveEvent('guest', 'event-1')).toBeNull();
    expect(appendNotifications).not.toHaveBeenCalled();
  });

  it('keeps 300 finalists in stage order, skips outsiders and never scans group members for final outcomes', async () => {
    const ids = Array.from({ length: 300 }, (_, i) => 'm' + i);
    const winners = ids.filter((_, i) => i % 2 === 0).reverse();
    const readMembers = vi.fn(() => []);
    const appliedEvent = { id: 'cup', title: ' ', subEvents: [{ id: 'last', name: ' ' }] };
    queryAcceptedTournamentStageMemberUserIds.mockReturnValue([...ids, 'm2']);
    applyStageAction.mockReturnValue({ appliedEvent, sourceId: 'cup', subEventId: 'last', subEventIndex: 0,
      action: 'finalize-stage', stageStatus: 'F', stageResultRevision: 3 });
    querySubEventLeaderboard.mockReturnValue({ groups: [
      { advancingMemberIds: [...winners, 'outsider', 'm2'], get members() { return readMembers(); } }
    ] });
    await TestBed.inject(LocalEventsService).applyStageAction({ sourceId: 'cup', userId: 'm0', action: 'finalize-stage' });
    const records = appendNotifications.mock.calls[0][0];
    expect(records.map((row: { recipientUserId: string }) => row.recipientUserId))
      .toEqual([...ids.slice(1), ...winners, ...ids.filter((_, i) => i % 2 !== 0)]);
    expect(records[0]).toMatchObject({ senderName: 'm0', senderAvatarUrl: null,
      payload: { eventTitle: 'cup', stageTitle: 'Tournament stage', stageResultRevision: '3' } });
    expect(records[299].kind).toBe('event-tournament-won');
    expect(records.at(-1).kind).toBe('event-tournament-not-won');
    expect(readMembers).not.toHaveBeenCalled();
  });

  it('uses the assigned roster for advancement and handles an unnamed next stage and revised scores', async () => {
    const appliedEvent = { id: 'cup', subEvents: [{}, {}] };
    queryAcceptedTournamentStageMemberUserIds.mockReturnValue(['one', 'two']);
    applyStageAction.mockReturnValue({ appliedEvent, sourceId: 'cup', subEventIndex: 0,
      action: 'finalize-stage', stageStatus: 'F', stageResultRevision: 2 });
    querySubEventLeaderboard.mockReturnValue({ groups: [
      { advancingMemberIds: ['one', ' ', 'one'], members: [{ id: 'two' }, { id: 'one' }, { id: 'two' }] }, {}
    ] });
    const service = TestBed.inject(LocalEventsService);
    await service.applyStageAction({ sourceId: 'cup', userId: '', action: 'finalize-stage' });
    expect(replaceStageRuntimeRecord).not.toHaveBeenCalled();
    const records = appendNotifications.mock.calls[0][0];
    expect(records).toHaveLength(4);
    expect(records[0]).toMatchObject({ senderUserId: null, senderName: null });
    expect(records[2]).toMatchObject({ recipientUserId: 'one', kind: 'event-stage-advanced',
      payload: { stageResultRevision: '2', stageIndex: '2', nextStageTitle: 'the next stage' } });
    expect(records[3]).toMatchObject({ recipientUserId: 'two', kind: 'event-stage-not-advanced',
      payload: { stageResultRevision: '2', stageIndex: '1' } });
    querySubEventLeaderboard.mockReturnValue(null);
    await service.applyStageAction({ sourceId: 'cup', userId: 'one', action: 'finalize-stage' });
    expect(appendNotifications.mock.calls[1][0]).toHaveLength(1);
    appliedEvent.subEvents.pop();
    await service.applyStageAction({ sourceId: 'cup', userId: 'one', action: 'finalize-stage' });
    expect(appendNotifications.mock.calls[2][0]).toHaveLength(1);
  });

  it('omits missing stages and only broadcasts actual status transitions', async () => {
    const service = TestBed.inject(LocalEventsService);
    const request = { sourceId: 'cup', userId: 'owner', action: 'start-tournament' };
    applyStageAction.mockReturnValueOnce(null).mockReturnValueOnce({ appliedEvent: { id: 'cup' }, sourceId: 'cup', action: 'start-tournament', stageStatus: 'A' })
      .mockReturnValueOnce({ appliedEvent: { id: 'cup' }, sourceId: 'cup', action: 'finalize-stage', stageStatus: 'F', subEventIndex: 4 });
    expect(await service.applyStageAction(request)).toBeNull();
    await service.applyStageAction(request);
    await service.applyStageAction({ ...request, action: 'finalize-stage' });
    expect(appendNotifications).not.toHaveBeenCalled();
    const reopened = { sourceId: 'cup', action: 'reopen-scores', stageStatus: 'SR', subEventIndex: 0 };
    applyStageAction.mockReturnValue({ ...reopened, appliedEvent: { id: 'cup', creatorUserId: 'owner', subEvents: [{}] } });
    await service.applyStageAction({ ...request, action: 'reopen-scores' });
    expect(appendNotifications).toHaveBeenCalledExactlyOnceWith([]);
    applyStageAction.mockReturnValue({ ...reopened, appliedEvent: { id: 'cup', adminIds: [' a '], acceptedMemberUserIds: ['a', 'b'], subEvents: [{}] } });
    await service.applyStageAction({ ...request, action: 'reopen-scores' });
    expect(appendNotifications.mock.calls[1][0]).toEqual(['a', 'b'].map(recipientUserId =>
      expect.objectContaining({ recipientUserId, kind: 'event-stage-scores-under-review', senderName: 'owner' })));
  });

  it('only removes runtime data for definitions gone from both the main event and its slot templates', async () => {
    const service = TestBed.inject(LocalEventsService);
    const previous = { ...lifecycleEvent('A'), imageUrl: 'legacy', subEventDefinitions: [{ id: 'walk' }, { id: '' }],
      slotTemplates: [{ subEventDefinitions: [{ id: 'swim' }, { id: 'walk' }, { id: 'talk' }] }] };
    const next = { ...lifecycleEvent('A'), slotTemplates: [{ subEventDefinitions: [{ id: 'swim' }] }] };
    const resources = vi.fn().mockReturnValueOnce(1).mockReturnValue(0);
    const runtime = vi.fn().mockReturnValueOnce(0).mockReturnValueOnce(1).mockReturnValue(0);
    const groups = vi.fn().mockReturnValueOnce(0).mockReturnValueOnce(0).mockReturnValueOnce(1).mockReturnValue(0);
    const flush = vi.fn();
    Object.assign(TestBed.inject(LocalActivityResourcesRepository), {
      markRecordsDeletedByParentSubEventIds: resources, flushToIndexedDb: flush
    });
    Object.assign(TestBed.inject(LocalActivitySubEventStageRuntimeRepository), { markRecordsDeletedByParentSubEventIds: runtime });
    Object.assign(TestBed.inject(LocalEventsRepository), { markTournamentGroupsDeletedByParentSubEventIds: groups });
    queryEventRecordById.mockReturnValue(previous);
    saveEventSnapshot.mockReturnValue(next);
    const payload = new ActivityEventDetailDTO().apply({ id: previous.id, creatorUserId: 'host', userId: 'host' });
    for (let attempt = 0; attempt < 4; attempt++) await service.saveActivityEvent(payload);
    expect(saveEventSnapshot.mock.calls[0][0].imageUrls).toEqual(['legacy']);
    for (const mark of [resources, runtime, groups]) {
      expect(mark).toHaveBeenCalledTimes(4);
      expect(mark).toHaveBeenCalledWith(previous.id, ['walk', 'subevent-2', 'talk']);
    }
    expect(flush).toHaveBeenCalledTimes(3);
    expect(flushStageRuntime).toHaveBeenCalledTimes(3);
    expect(flushEvents).toHaveBeenCalledTimes(4);
  });

  it('alerts affected payers only on actual changes to the draft terms and respects community priorities', async () => {
    const markEventTermsChanged = vi.fn().mockReturnValue(['paid', 'paid', 'host']);
    const flushToIndexedDb = vi.fn();
    TestBed.overrideProvider(PartnerIntegrationRepository, { useValue: { markEventTermsChanged, flushToIndexedDb } });
    TestBed.overrideProvider(LocalCommunityGroupsRepository, { useValue: { find: () => ({ id: 'court', groupType: 'community' }) } });
    const service = TestBed.inject(LocalEventsService);
    queryUserById.mockReturnValue({ workspaceGroupId: 'court' });
    const previous = { ...lifecycleEvent('DR'), paymentDeadlineEnabled: false, paymentDeadlineHours: 9 };
    queryEventRecordById.mockReturnValue(previous);
    saveEventSnapshot.mockReturnValueOnce({ ...previous }).mockReturnValue({ ...previous, paymentDeadlineHours: 4 });
    const draft = new ActivityEventDetailDTO().apply({ id: previous.id, creatorUserId: 'host', userId: 'host', autoInviter: true });
    await service.saveActivityEvent(draft);
    expect(markEventTermsChanged).not.toHaveBeenCalled();
    expect(saveEventSnapshot.mock.calls[0][0].autoInviter).toBe(false);
    await service.saveActivityEvent(draft);
    expect(markEventTermsChanged).toHaveBeenCalledExactlyOnceWith(previous.id);
    expect(appendNotifications).toHaveBeenCalledExactlyOnceWith([
      expect.objectContaining({ recipientUserId: 'paid', kind: 'event-paid-terms-changed' })
    ]);
    expect(flushToIndexedDb).toHaveBeenCalledOnce();
  });

  it('keeps new score revisions on reopened stages and ignores unaddressed stages', async () => {
    const service = TestBed.inject(LocalEventsService);
    const command = { userId: 'host', sourceId: 'cup', action: 'reopen-scores' };
    const result = { ...command, subEventIndex: 0, stageStatus: 'SR', stageResultRevision: 4 };
    applyStageAction.mockReturnValueOnce({ ...result, appliedEvent: { subEvents: [{}] } })
      .mockReturnValue({ ...result, appliedEvent: {
        id: 'cup', creatorUserId: 'host', acceptedMemberUserIds: ['guest'], subEvents: [{}]
      } });
    await service.applyStageAction(command);
    expect(appendNotifications).not.toHaveBeenCalled();
    await service.applyStageAction(command);
    expect(appendNotifications).toHaveBeenCalledExactlyOnceWith([expect.objectContaining({
      recipientUserId: 'guest', payload: expect.objectContaining({ stageResultRevision: '4' })
    })]);
  });

  it('keeps an anonymous Explore request on the same demo profile for both page and basket lookup', async () => {
    const queryEventExplorePage = vi.fn().mockReturnValue({ records: [{ id: 'trip' }], total: 1 });
    const loadBasketsByEvents = vi.fn().mockResolvedValue(new Map());
    Object.assign(TestBed.inject(WorkspaceUsersRepository), { firstDemoUserId: () => 'demo' });
    Object.assign(TestBed.inject(LocalEventsRepository), { queryEventExplorePage });
    Object.assign(TestBed.inject(LocalEventCheckoutBasketsRepository), { loadBasketsByEvents });
    await TestBed.inject(LocalEventsService).queryEventExplorePage({
      userId: ' ', view: 'day', order: 'upcoming', friendsOnly: false, openSpotsOnly: false, topic: '', limit: 3
    });
    expect(queryEventExplorePage).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ userId: 'demo' }));
    expect(loadBasketsByEvents).toHaveBeenCalledExactlyOnceWith('demo', ['trip']);
  });

  it('keeps acceptance private when the only eligible recipient is the member', async () => {
    const service = TestBed.inject(LocalEventsService);
    const joined = { id: 'event-1', title: 'Private', creatorUserId: 'host', adminIds: ['host', ' '],
      acceptedMemberUserIds: ['host', 'guest'], blindMode: 'Blind Event' };
    requestJoin.mockReturnValue(joined);
    await service.requestJoin('host', 'event-1', { bookingConfirmed: true });
    queryInvitationItemsByUser.mockReturnValue([joined]);
    await service.requestJoin('host', 'event-1', { bookingConfirmed: true });
    expect(appendNotifications).not.toHaveBeenCalled();
    expect(markUnreadBySource).toHaveBeenCalledExactlyOnceWith('host', 'event-invite', 'event', 'event-1');
  });

  it('marks a pending invitation read without announcing membership before approval', async () => {
    const service = TestBed.inject(LocalEventsService);
    const pending = { id: 'event-1', pendingMemberUserIds: ['guest'], pendingReason: 'approval' };
    queryInvitationItemsByUser.mockReturnValue([pending]);
    queryEventRecordById.mockReturnValue(pending);
    requestJoin.mockReturnValue(pending);
    const result = await service.requestJoin('guest', 'event-1', { pendingReason: 'approval' });
    expect(result?.membershipStatus).toBe('pending');
    expect(markUnreadBySource).toHaveBeenCalledOnce();
    expect(appendNotifications).not.toHaveBeenCalled();
    expect(syncPublishedMainEventChat).not.toHaveBeenCalled();
  });

  it('keeps anonymous admin requests addressed to organizers only when a legacy profile is missing', async () => {
    const service = TestBed.inject(LocalEventsService);
    const pending = { id: 'event-1', adminIds: ['host', 'host'], pendingMemberUserIds: ['guest'], pendingReason: 'approval' };
    requestJoin.mockReturnValue(pending);
    await service.requestJoin('guest', 'event-1', { pendingReason: 'approval' });
    expect(appendNotifications).toHaveBeenCalledExactlyOnceWith([expect.objectContaining({
      recipientUserId: 'host', senderName: 'guest', senderAvatarUrl: null, title: 'event-1'
    })]);
  });

  it('notifies a watcher of detail and program changes, but never reveals a private event', async () => {
    const service = TestBed.inject(LocalEventsService);
    const before = { id: 'event-1', status: 'A', creatorUserId: 'host', watchingUserIds: ['viewer'],
      visibility: 'Public', capacityTotal: 0 };
    const draft = new ActivityEventDetailDTO().apply({ id: before.id, userId: 'host', creatorUserId: 'host' });
    queryEventRecordById.mockReturnValue(before);
    saveEventSnapshot.mockReturnValueOnce({ ...before, title: 'New name' })
      .mockReturnValueOnce({ ...before, slotTemplates: [{ id: 'weekend' }] })
      .mockReturnValueOnce({ ...before, visibility: 'Invitation only', slotsEnabled: true, location: 'Park' })
      .mockReturnValueOnce({ ...before, status: 'DR', location: 'Park' });
    await service.saveActivityEvent(draft);
    await service.saveActivityEvent(draft);
    await service.saveActivityEvent(draft);
    await service.saveActivityEvent(draft);
    expect(appendNotifications).toHaveBeenCalledTimes(2);
    expect(appendNotifications.mock.calls[0][0][0]).toMatchObject({
      recipientUserId: 'viewer', message: 'The event was updated. Open the event for details.',
      payload: { changeReasons: 'details' }
    });
    expect(appendNotifications.mock.calls[1][0][0]).toMatchObject({
      recipientUserId: 'viewer', message: 'The event program changed. Open the event for details.',
      payload: { changeReasons: 'sub-events' }
    });
  });

  it('keeps capacity notices scoped to visible, addressed events even for incomplete older projections', async () => {
    const service = TestBed.inject(LocalEventsService);
    const before = { status: 'A', creatorUserId: 'host', watchingUserIds: ['guest'], full: true };
    const available = { ...before, capacityTotal: 2, full: false };
    queryEventRecordById.mockReturnValueOnce(before).mockReturnValueOnce(available)
      .mockReturnValueOnce({ ...before, id: 'event-1' }).mockReturnValueOnce({ ...available, visibility: 'Invitation only' })
      .mockReturnValueOnce({ ...before, id: 'event-1' }).mockReturnValueOnce(available);
    leaveEvent.mockReturnValue(null);
    await service.leaveEvent('member', 'event-1');
    await service.leaveEvent('member', 'event-1');
    expect(appendNotifications).not.toHaveBeenCalled();
    await service.leaveEvent('member', 'event-1');
    expect(appendNotifications).toHaveBeenCalledExactlyOnceWith([
      expect.objectContaining({ recipientUserId: 'guest', title: 'event-1' })
    ]);
  });

  it('keeps the previous draft terms when the saved projection is unavailable and the price is unchanged', async () => {
    const markEventTermsChanged = vi.fn().mockReturnValue(['paid']);
    TestBed.overrideProvider(PartnerIntegrationRepository, { useValue: { markEventTermsChanged, flushToIndexedDb: vi.fn() } });
    const service = TestBed.inject(LocalEventsService);
    const draft = new ActivityEventDetailDTO().apply({ id: 'event-1', userId: 'host', creatorUserId: 'host', title: 'Dinner' });
    saveEventSnapshot.mockImplementationOnce(record => record).mockReturnValue(null);
    await service.saveActivityEvent(draft);
    const previous = { ...saveEventSnapshot.mock.calls[0][0], status: 'DR', paymentDeadlineHours: undefined,
      paymentDeadlineEnabled: undefined };
    queryEventRecordById.mockReturnValue(previous);
    expect(await service.saveActivityEvent(draft)).toBeNull();
    expect(markEventTermsChanged).not.toHaveBeenCalled();
    draft.title = 'New terms';
    expect(await service.saveActivityEvent(draft)).toBeNull();
    expect(markEventTermsChanged).toHaveBeenCalledExactlyOnceWith('event-1');
  });

  it('filters friends-only updates by each watcher and preserves absent sender data on legacy events', async () => {
    const friendship = vi.spyOn(UserProfileState, 'isFriendOfActiveUser').mockImplementation((_, id) => id === 'friend');
    const before = { id: 'legacy', status: 'DR' };
    const published = { id: 'legacy', status: 'A', creatorUserId: 'owner', visibility: 'Friends only',
      acceptedMemberUserIds: ['member'], watchingUserIds: ['visitor', 'friend'] };
    peekKnownItemById.mockReturnValueOnce(before).mockReturnValue(published);
    await TestBed.inject(LocalEventsService).publishItem(' ', 'legacy');
    expect(friendship.mock.calls).toEqual([['owner', 'visitor'], ['owner', 'friend']]);
    expect(appendNotifications.mock.calls.map(([records]) => records)).toEqual([
      [expect.objectContaining({ recipientUserId: 'member', senderUserId: null })],
      [expect.objectContaining({ recipientUserId: 'friend', senderUserId: null })]
    ]);
    friendship.mockRestore();
  });

  it('does not delete resources or publish tickets when a new draft has no event ID', async () => {
    const service = TestBed.inject(LocalEventsService);
    const remove = vi.fn();
    Object.assign(TestBed.inject(LocalActivityResourcesRepository), { markRecordsDeletedByParentSubEventIds: remove });
    saveEventSnapshot.mockReturnValue(null);
    const empty = new ActivityEventDetailDTO().apply({ id: '', creatorUserId: 'host' });
    expect(await service.saveActivityEvent(empty)).toBeNull();
    expect(remove).not.toHaveBeenCalled();
    expect(synchronizeTicketsForEvent).not.toHaveBeenCalled();
    expect(appendNotifications).not.toHaveBeenCalled();
  });
});

function eventWithPromoCodes(id: string): ActivityEventRecord {
  return {
    id,
    pricing: {
      enabled: true,
      audience: {
        enabled: true,
        promoCodes: [{
          id: 'urban-photo-vip-percent',
          code: 'VIPPHOTO20',
          action: { kind: 'decrease_percent', value: 20 }
        }]
      }
    } as PricingConfig
  } as ActivityEventRecord;
}

function lifecycleEvent(status: 'A' | 'DR'): ActivityEventRecord {
  return {
    id: 'event-1',
    status,
    title: 'Manual QA Event',
    acceptedMemberUserIds: ['host', 'accepted-member'],
    pendingMemberUserIds: ['pending-invitee'],
    invitedMemberUserIds: ['pending-invitee'],
    acceptedMembers: 2,
    pendingMembers: 1,
    capacityTotal: 8
  } as ActivityEventRecord;
}
