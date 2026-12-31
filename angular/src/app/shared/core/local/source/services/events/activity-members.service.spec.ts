import { UserDto } from '../../../../contracts/accounts/workspace-user.interface';
import type { ActivityMemberDTO, ActivityMemberOwnerRef } from '../../../../contracts/common/activity.interface';
import { TestBed } from '@angular/core/testing';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import { ACTIVITY_MEMBERS_TABLE_NAME, type ActivityMemberRecord } from '../../entity/common/activity.entity';
import { LocalActivityMembersRepository } from '../../repositories/events/activity-members.repository';
import { LocalActivityMembersService } from './activity-members.service';

describe('Local membership summaries', () => {
  const owner = { ownerType: 'event', ownerId: 'trip' } as const;
  const row = (id: string, userId: string, status = 'accepted', organizerOnly = false) =>
    ({ ...owner, ownerKey: 'event:trip', id, userId, status, organizerOnly } as ActivityMemberRecord);

  it('matches full summaries for duplicate accounts and follows roster changes without copying profiles', async () => {
    const db = TestBed.inject(WorkspaceLocalMemoryDb);
    await db.resetStorage();
    const repo = TestBed.inject(LocalActivityMembersRepository);
    const service = Object.assign(Object.create(LocalActivityMembersService.prototype), {
      activityMembersRepository: repo
    }) as LocalActivityMembersService;
    expect(service.peekCountsByOwner({ ...owner, ownerId: ' ' })).toBeNull();
    expect(service.peekSummaryByOwner({ ...owner, ownerId: ' ' })).toBeNull();
    expect(service.peekCountsByOwner(owner)).toEqual({ ...owner, acceptedMembers: 0, pendingMembers: 0, capacityTotal: 4 });
    repo.replaceRecordsByOwner(owner, [row('a', ' a '), row('again', 'a'), row('b', 'b', 'pending'),
      row('again-b', ' b ', 'pending'), row('org', 'c', 'accepted', true), row('old', 'd', 'removed'),
      row('gone', 'e', 'deleted'), row('blank', ' '), row('pending', ' ', 'pending')], 12);
    const summary = service.peekSummaryByOwner(owner);
    const counts = { ...owner, acceptedMembers: 1, pendingMembers: 1, capacityTotal: 12 };
    expect(summary).toEqual({ ...counts, acceptedMemberUserIds: ['a'], pendingMemberUserIds: ['b'] });
    summary!.acceptedMemberUserIds.pop();
    summary!.pendingMemberUserIds.pop();
    expect(service.peekSummaryByOwner(owner)).toEqual({ ...counts, acceptedMemberUserIds: ['a'], pendingMemberUserIds: ['b'] });
    const member = db.read()[ACTIVITY_MEMBERS_TABLE_NAME].byId['a'];
    const readProfile = vi.fn();
    Object.defineProperty(member, 'profile', { get: readProfile, configurable: true });
    const result = service.peekCountsByOwner({ ...owner, ownerId: ' trip ' })!;
    expect(result).toEqual(counts);
    result.pendingMembers = 99;
    expect(service.peekCountsByOwner(owner)).toEqual(counts);
    expect(service.peekSummaryByOwner(owner)?.acceptedMemberUserIds).toEqual(['a']);
    expect(readProfile).not.toHaveBeenCalled();
    repo.replaceRecordsByOwner(owner, [row('a', 'a'), row('b', 'b')], 7);
    expect(service.peekCountsByOwner(owner)).toEqual({ ...owner, acceptedMembers: 2, pendingMembers: 0, capacityTotal: 7 });
  });
});

describe('Local roster operations', () => {
  const event = { ownerType: 'event', ownerId: 'trip' } as const;
  const group = { ownerType: 'group', ownerId: 'room' } as const;
  const asset = { ownerType: 'asset', ownerId: 'car' } as const;
  const scope = { eventId: 'trip', subEventId: 'leg' };
  const entry = (userId: string, patch: Partial<ActivityMemberDTO> = {}) => ({
    id: 'm-' + userId, userId, name: userId, status: 'accepted', role: 'Member',
    actionAtIso: '2026-01-02T00:00:00Z', pendingSource: null, requestKind: null, ...patch
  } as ActivityMemberDTO);
  const admin = entry('a', { role: 'Admin' });
  const guest = entry('b');
  const join = entry('b', { status: 'pending', requestKind: 'join', pendingSource: 'member' });
  const invite = { ...join, requestKind: 'invite' as const, invitedByUserId: 'a' };

  function fixture() {
    const repo = TestBed.inject(LocalActivityMembersRepository);
    const seed = (members: ActivityMemberDTO[], owner: ActivityMemberOwnerRef = event) =>
      repo.replaceRecordsByOwner(owner, members.map(m => ({ ...m, ...owner } as unknown as ActivityMemberRecord)), 12);
    const people: UserDto[] = ['a', 'b', 'c'].map(id => Object.assign(new UserDto(), {
      id, name: 'User ' + id, initials: id, images: [id + '.png'], city: 'Rome'
    }));
    const users = {
      queryUserById: vi.fn((id: string) => people.find(p => p.id === id)),
      queryAllUsers: vi.fn(() => people), isHiddenPeer: vi.fn((_actor: string, _target: string) => false),
      upsertUser: vi.fn()
    };
    const trip = { id: 'trip', title: 'Weekend', creatorUserId: 'a', adminIds: ['a'], location: 'Park' };
    const events = {
      peekKnownItemById: vi.fn().mockReturnValue(trip), isTournamentAdmissionLocked: vi.fn(),
      queryGeneratedTournamentRoomsByParent: vi.fn().mockReturnValue([]),
      synchronizeEventMemberProjection: vi.fn().mockReturnValue(trip), syncTournamentStagePending: vi.fn(),
      queryUserEventCounterSnapshot: vi.fn().mockReturnValue({ events: 3, invitations: 2, hosting: 1, event: { active: 3 } })
    };
    const contacts = { inviteChatMembers: vi.fn().mockReturnValue({ invited: 1 }), flushToIndexedDb: vi.fn() };
    const payments = { cancelEventPayments: vi.fn(), flushToIndexedDb: vi.fn() };
    const baskets = { finalizeAcceptedReservation: vi.fn(), loadBasketByEvent: vi.fn(), updateBasketState: vi.fn() };
    const tickets = { synchronizeForEvent: vi.fn(), synchronizeForMemberChange: vi.fn() };
    const notifications = { append: vi.fn(), markUnreadBySource: vi.fn(), flushToIndexedDb: vi.fn() };
    const chats = { joinActivityRooms: vi.fn(), leaveActivityRoom: vi.fn(), appendEventSystemMessage: vi.fn(),
      syncExistingEventChat: vi.fn(), syncPublishedMainEventChat: vi.fn(), flushToIndexedDb: vi.fn() };
    const resources = { peekAssignedAssetManagerUserId: vi.fn(), removeManagedResourcesForRemovedEventMember: vi.fn() };
    const assets = { peekAssetForMembershipById: vi.fn(), applyScopedAssetMemberAction: vi.fn() };
    const service: LocalActivityMembersService = Object.assign(Object.create(LocalActivityMembersService.prototype), {
      activityMembersRepository: repo, waitForRouteDelay: vi.fn(), userProfileStore: { activeUserId: () => 'a' },
      localUsersRepository: users, eventsRepository: events, contacts, affiliateRepository: payments,
      eventCheckoutBasketsRepository: baskets, assetTicketsRepository: tickets, notificationsRepository: notifications,
      chatsRepository: chats, activityResourcesService: resources, assetsRepository: assets
    });
    return { service, repo, seed, users, events, trip, contacts, payments, baskets, tickets, notifications, chats, resources, assets };
  }

  it('resolves known accounts by ID and filters hidden members without reading the directory', async () => {
    const { service, users, seed } = fixture();
    seed([guest, admin, { ...join, id: 'pending-b' }, entry('c')]);
    users.isHiddenPeer.mockImplementation((viewer, id) => viewer === 'a' && id === 'c');
    expect(service.peekMembersByOwner(event).map(m => m.profile?.id)).toEqual(['b', 'a', 'b']);
    expect(await service.queryMembersByOwner(event, { pendingOnly: true })).toMatchObject([{ userId: 'b' }]);
    expect(users.queryAllUsers).not.toHaveBeenCalled();
  });

  it('shares the fallback directory within a read and tolerates missing demo profiles', async () => {
    const { service, users, seed } = fixture();
    seed([entry('x', { name: ' Mia Fox ', city: ' Paris ' }), entry('y', { name: '', initials: 'Y', gender: 'woman' })]);
    const current = await service.loadMembersByOwner(event);
    expect(current.map(m => m.profile)).toMatchObject([
      { id: 'x', name: 'Mia Fox', city: 'Paris', initials: 'MF', gender: 'man' },
      { id: 'y', name: 'Unknown User', city: 'Rome', initials: 'Y', gender: 'woman' }
    ]);
    expect(users.queryAllUsers).toHaveBeenCalledOnce();
    users.queryAllUsers.mockReturnValue([]);
    expect(service.peekMembersByOwner(event)[1].profile?.city).toBe('');
  });

  it('returns only changed, new and removed entries and respects cancellation', async () => {
    const { service, seed } = fixture();
    seed([admin, guest, entry('c', { actionAtIso: undefined })]);
    const sync = await service.syncMembersByOwner(event, [
      { id: null!, revision: null! }, { id: ' m-a ', revision: admin.actionAtIso }, { id: 'm-b', revision: 'old' },
      { id: 'former', revision: '0' }
    ]);
    expect(sync).toMatchObject({ removedIds: ['former'], total: 3 });
    expect(sync.upserts.map(m => m.id).sort()).toEqual(['m-b', 'm-c']);
    const abort = new AbortController();
    const pending = service.syncMembersByOwner(event, [], undefined, abort.signal);
    abort.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    await expect(service.syncMembersByOwner(event, [], undefined, abort.signal)).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('flushes chat invitations before returning an empty activity list', async () => {
    const { service, contacts } = fixture();
    expect(await service.inviteChatMembers('a', 'r', ['b'], 'Hi')).toEqual({ invited: 1, members: [], rejections: [] });
    expect(contacts.inviteChatMembers).toHaveBeenCalledWith('a', 'r', ['b'], 'Hi');
    expect(contacts.flushToIndexedDb).toHaveBeenCalledOnce();
  });

  it('rejects hidden edits and conflicting invites and preserves unlisted hidden peers', async () => {
    const { service, seed, users, repo, payments } = fixture();
    seed([admin, entry('c')]);
    users.isHiddenPeer.mockImplementation((_, id) => id === 'c');
    await expect(service.writeMembersByOwner(event, [entry('c')])).rejects.toThrow('Forbidden');
    vi.spyOn(repo, 'eventInviteConflict').mockReturnValueOnce(() => true).mockReturnValue(() => false);
    await expect(service.writeMembersByOwner(event, [invite])).rejects.toThrow('Forbidden');
    await expect(service.writeMembersByOwner(event, [admin, invite], 2, 'a')).rejects.toThrow('capacity-full');
    await service.writeMembersByOwner(event, [admin, invite], undefined, 'a');
    expect(repo.peekCountsByOwner(event)?.capacityTotal).toBe(12);
    expect(repo.peekRecordsByOwner(event).map(row => row.userId)).toContain('c');
    expect(payments.cancelEventPayments).not.toHaveBeenCalled();
    await expect(service.applyMemberAction(event, 'a', 'c', 'remove')).rejects.toThrow('Forbidden');
  });

  it('records an organizer offer once and ignores client changes to its audit history', async () => {
    const { service, seed, events, trip, notifications, payments, tickets, repo, users } = fixture();
    seed([admin, entry('c')]);
    const pricing = { amount: 10 };
    events.peekKnownItemById.mockReturnValue({ ...trip, pricing });
    await service.replaceMembersByOwner(event, [admin, invite], undefined, 'a');
    expect(payments.cancelEventPayments).toHaveBeenCalledExactlyOnceWith('trip', 'c', true);
    expect(notifications.append).toHaveBeenCalledWith([expect.objectContaining({
      kind: 'event-invite', recipientUserId: 'b', senderUserId: 'a',
      payload: expect.objectContaining({ location: 'Park', notification_message_key: 'notification.kind.event-invite.message.location' })
    })]);
    pricing.amount = 99;
    const tampered = { ...invite, eventVipInvitation: false };
    await service.writeMembersByOwner(event, [admin, tampered], 8, 'a');
    expect(repo.peekRecordsByOwner(event)[1]).toMatchObject({
      eventVipInvitation: true, eventVipOfferedPricing: { amount: 10 },
      eventVipPriceAudit: [expect.objectContaining({ action: 'offered', actorUserId: 'a', pricing: { amount: 10 } })]
    });
    expect(notifications.append).toHaveBeenCalledOnce();
    expect(tickets.synchronizeForEvent).toHaveBeenCalledWith('trip');
    expect(users.upsertUser).toHaveBeenCalledWith(expect.objectContaining({
      id: 'a', activities: expect.objectContaining({ events: 3, invitations: 2, hosting: 1 })
    }));
  });

  it('sends an ordinary invitation without location and finalizes each new reservation once', async () => {
    const { service, events, notifications, repo, baskets } = fixture();
    events.peekKnownItemById.mockReturnValue({ title: 'Trip' });
    await service.replaceMembersByOwner(event, [invite]);
    expect(repo.peekRecordsByOwner(event)[0].eventVipInvitation).toBe(false);
    expect(notifications.append.mock.calls[0][0][0]).toMatchObject({ senderUserId: null, senderName: null,
      payload: { location: '', notification_message_key: 'notification.kind.event-invite.message' } });
    await service.writeMembersByOwner(event, [guest, { ...guest, id: 'second' }]);
    expect(baskets.finalizeAcceptedReservation).toHaveBeenCalledExactlyOnceWith('b', 'trip');
    await service.writeMembersByOwner(event, []);
    expect(repo.peekRecordsByOwner(event)).toEqual([]);
  });

  it('ignores malformed owners and synchronizes group stage changes', async () => {
    const { service, events, repo } = fixture();
    await service.writeMembersByOwner({ ...group, ownerId: '' }, [guest]);
    expect(events.syncTournamentStagePending).not.toHaveBeenCalled();
    await service.writeMembersByOwner(group, [guest]);
    await service.writeMembersByOwner(group, [guest], 7, 'a', scope);
    expect(events.syncTournamentStagePending.mock.calls).toEqual([['', ''], ['trip', 'leg']]);
    expect(repo.peekCountsByOwner(group)?.capacityTotal).toBe(7);
  });

  it('leaves invalid, missing, forbidden and payment requests unchanged', async () => {
    const { service, seed, events, tickets, users } = fixture();
    seed([admin, { ...join, requestKind: 'payment' }]);
    expect((await service.applyMemberAction({ ...event, ownerId: '' }, 'a', 'b', 'remove')).members).toEqual([]);
    expect((await service.applyMemberAction(event, 'a', '', 'remove')).members).toHaveLength(2);
    expect((await service.applyMemberAction(event, 'a', 'missing', 'remove')).members).toHaveLength(2);
    await service.applyMemberAction(event, 'a', 'b', 'accept');
    await service.applyMemberAction(event, 'b', 'a', 'remove');
    await service.applyMemberAction(event, 'a', 'b', 'promote-admin');
    await service.applyMemberAction(event, 'a', 'a', 'promote-admin');
    await service.applyMemberAction(event, 'a', 'a', 'reinstate');
    await service.applyMemberAction(event, 'a', 'b', 'disqualify');
    await service.applyMemberAction(event, 'a', 'b', 'step-down-admin');
    await service.applyMemberAction(event, 'a', 'a', 'set-participant');
    events.peekKnownItemById.mockReturnValue(null);
    users.queryUserById.mockReturnValue(undefined);
    expect((await service.applyMemberAction(event, 'x', 'a', 'remove')).counterOverrides).toBeNull();
    expect(tickets.synchronizeForMemberChange).not.toHaveBeenCalled();
  });

  it('blocks tournament admissions before reading the basket and queues paid approvals', async () => {
    const { service, seed, events, baskets, notifications, chats } = fixture();
    seed([admin, join]);
    events.isTournamentAdmissionLocked.mockReturnValueOnce(true);
    await expect(service.applyMemberAction(event, 'a', 'b', 'accept')).rejects.toThrow('event.tournament.registration.closed.message');
    expect(baskets.loadBasketByEvent).not.toHaveBeenCalled();
    baskets.loadBasketByEvent.mockResolvedValue({ totalAmount: 10 });
    const result = await service.applyMemberAction(event, 'a', 'b', 'accept');
    expect(result.members[0]).toMatchObject({ status: 'pending', requestKind: 'payment', pendingSource: 'member' });
    expect(baskets.updateBasketState).toHaveBeenCalledWith({
      userId: 'b', sourceId: 'trip', checkoutState: 'approved', resultState: 'pending'
    });
    expect(baskets.finalizeAcceptedReservation).not.toHaveBeenCalled();
    expect(chats.appendEventSystemMessage).not.toHaveBeenCalled();
    expect(notifications.append).toHaveBeenCalledExactlyOnceWith([expect.objectContaining({ kind: 'event-member-approved' })]);
  });

  it.each([false, true])('joins one participant and respects blind event recipients (%s)', async blind => {
    const { service, seed, events, baskets, tickets, chats, notifications, trip } = fixture();
    seed([admin, entry('c'), { ...join, requestKind: 'approval' }]);
    events.synchronizeEventMemberProjection.mockReturnValue({ ...trip, blindMode: blind ? 'Blind Event' : null,
      adminIds: ['a', 'b', 'a', null], title: ' ' });
    baskets.loadBasketByEvent.mockResolvedValue({ totalAmount: blind ? 10 : 0, checkoutSessionId: 'paid' });
    const result = await service.applyMemberAction(event, 'a', 'b', 'accept');
    expect(result.members.find(m => m.userId === 'b')).toMatchObject({ status: 'accepted', requestKind: null });
    expect(baskets.finalizeAcceptedReservation).toHaveBeenCalledWith('b', 'trip');
    expect(chats.syncPublishedMainEventChat).toHaveBeenCalledOnce();
    expect(chats.appendEventSystemMessage).toHaveBeenCalledWith('trip', 'b', 'joined the event.', 'member-joined', expect.any(String));
    expect(tickets.synchronizeForMemberChange).toHaveBeenCalledWith('trip', 'b');
    expect(notifications.append.mock.calls[1][0].map((n: { recipientUserId: string }) => n.recipientUserId))
      .toEqual(blind ? ['a'] : ['a', 'c']);
  });

  it.each(['a', 'b'])('handles invite withdrawal by %s and clears its unread notification', async actor => {
    const { service, seed, notifications, payments } = fixture();
    seed([admin, invite]);
    expect((await service.applyMemberAction(event, 'c', 'b', 'remove')).members).toHaveLength(2);
    expect((await service.applyMemberAction(event, actor, 'b', 'remove')).members).toHaveLength(1);
    expect(notifications.markUnreadBySource).toHaveBeenCalledWith('b', 'event-invite', 'event', 'trip');
    expect(payments.cancelEventPayments).toHaveBeenCalledTimes(actor === 'a' ? 1 : 0);
  });

  it.each(['a', 'b'])('distinguishes removal and voluntary leave by %s in rooms, resources and notifications', async actor => {
    const { service, seed, events, chats, resources, notifications, repo } = fixture();
    seed([admin, guest, entry('c')]);
    if (actor === 'a') {
      events.queryGeneratedTournamentRoomsByParent.mockReturnValue([{ id: 'occupied' }, { id: 'empty' }]);
      seed([{ ...guest, id: 'in-room' }], { ownerType: 'event', ownerId: 'occupied' });
      events.synchronizeEventMemberProjection.mockReturnValueOnce(null);
    }
    const result = await service.applyMemberAction(event, actor, 'b', 'remove');
    expect(result.members.map(m => m.userId)).toEqual(['a', 'c']);
    expect(resources.removeManagedResourcesForRemovedEventMember).toHaveBeenCalledWith('trip', 'b', actor);
    if (actor === 'a') {
      expect(repo.peekRecordsByOwner({ ownerType: 'event', ownerId: 'occupied' })).toEqual([]);
      expect(chats.appendEventSystemMessage.mock.calls[0][0]).toBe('occupied');
    }
    expect(chats.appendEventSystemMessage.mock.calls.at(-1)?.[3]).toBe(actor === 'a' ? 'member-removed' : 'member-left');
    expect(notifications.append.mock.calls[0][0].map((n: {recipientUserId: string}) => n.recipientUserId))
      .toEqual(actor === 'a' ? ['b', 'c'] : ['a', 'c']);
  });

  it('propagates disqualification and reinstatement only to rooms with the changed player', async () => {
    const { service, seed, events, repo, chats, notifications } = fixture();
    seed([admin, guest, entry('c')]);
    const room = { ownerType: 'event', ownerId: 'stage' } as const;
    seed([{ ...guest, id: 'in-room' }], room);
    events.queryGeneratedTournamentRoomsByParent.mockReturnValue([{ id: 'stage' }, { id: 'empty' }]);
    events.synchronizeEventMemberProjection.mockReturnValueOnce(null);
    await service.applyMemberAction(event, 'a', 'b', 'disqualify');
    expect(repo.peekRecordsByOwner(room)[0].status).toBe('disqualified');
    await service.applyMemberAction(event, 'a', 'b', 'reinstate');
    expect(repo.peekRecordsByOwner(room)[0].status).toBe('accepted');
    expect(chats.appendEventSystemMessage.mock.calls.map(args => args[3]))
      .toEqual(['member-disqualify', 'member-disqualify', 'member-reinstate', 'member-reinstate']);
    expect(notifications.append.mock.calls.map(([records]) => records[0].kind))
      .toEqual(['event-member-disqualified', 'event-member-reinstated']);
    expect(notifications.append.mock.calls[1][0][1].recipientUserId).toBe('c');
  });

  it('keeps roles and organizer participation independent of room status', async () => {
    const { service, seed, events, chats, repo } = fixture();
    seed([admin, guest]);
    await service.applyMemberAction(event, 'a', 'b', 'step-down-admin');
    await service.applyMemberAction(event, 'a', 'b', 'promote-admin');
    expect(repo.peekRecordsByOwner(event).find(r => r.userId === 'b')?.role).toBe('Admin');
    await service.applyMemberAction(event, 'b', 'b', 'set-organizer-only');
    expect(service.peekCountsByOwner(event)?.acceptedMembers).toBe(1);
    await service.applyMemberAction(event, 'b', 'b', 'set-participant');
    expect(service.peekCountsByOwner(event)?.acceptedMembers).toBe(2);
    await service.applyMemberAction(event, 'b', 'b', 'step-down-admin');
    expect(repo.peekRecordsByOwner(event).find(r => r.userId === 'b')?.role).toBe('Member');
    expect(chats.appendEventSystemMessage).not.toHaveBeenCalled();
    events.queryGeneratedTournamentRoomsByParent.mockReturnValue([{ id: 'empty' }]);
    events.synchronizeEventMemberProjection.mockReturnValue(null);
    await service.applyMemberAction(event, 'a', 'b', 'disqualify');
    await service.applyMemberAction(event, 'a', 'b', 'reinstate');
    await service.applyMemberAction(event, 'a', 'b', 'remove');
    expect(chats.appendEventSystemMessage).not.toHaveBeenCalled();
  });

  it('requires approval for an invitation by a regular member and keeps group rooms in sync', async () => {
    const { service, seed, chats, events, repo } = fixture();
    seed([admin, { ...invite, invitedByUserId: 'c' }, entry('c')], group);
    const accepted = await service.applyMemberAction(group, 'b', 'b', 'accept');
    expect(accepted.members[0]).toMatchObject({ status: 'pending', requestKind: 'approval' });
    expect(chats.joinActivityRooms).not.toHaveBeenCalled();
    await service.applyMemberAction(group, 'a', 'b', 'accept', '', scope);
    expect(chats.joinActivityRooms).toHaveBeenCalledExactlyOnceWith([group], 'b');
    await service.applyMemberAction(group, 'b', 'b', 'remove');
    expect(chats.leaveActivityRoom).toHaveBeenCalledWith(group, 'b', expect.any(String));
    expect(chats.flushToIndexedDb).toHaveBeenCalledTimes(2);
    expect(events.syncTournamentStagePending.mock.calls).toEqual([['', ''], ['trip', 'leg'], ['', '']]);
    expect(repo.peekRecordsByOwner(group)).toHaveLength(2);
  });

  it('accepts a managed waitlist invite, handles a legacy invite and withdraws a pending request', async () => {
    const { service, seed, chats } = fixture();
    const stage = { ownerType: 'subEvent', ownerId: 'leg' } as const;
    seed([entry('a', { role: 'Manager' }), { ...invite, requestKind: 'waitlist-invite' }], stage);
    await service.applyMemberAction(stage, 'b', 'b', 'accept');
    expect(chats.joinActivityRooms).toHaveBeenCalledOnce();
    seed([{ ...join, requestKind: null, pendingSource: 'admin' }], stage);
    expect((await service.applyMemberAction(stage, 'b', 'b', 'accept')).members[0].requestKind).toBe('approval');
    expect((await service.applyMemberAction(stage, 'b', 'b', 'remove')).members).toEqual([]);
    expect(chats.leaveActivityRoom).not.toHaveBeenCalled();
  });

  it('checks stage locks before changing the organizer mode and applies it to every entry of the organizer', async () => {
    const { service, events, seed, repo } = fixture();
    seed([admin, { ...admin, id: 'm-two' }, guest], group);
    const change = () => service.applyMemberAction(group, 'a', 'a', 'set-organizer-only', null, scope);
    await service.applyMemberAction(group, 'a', 'a', 'set-participant');
    events.peekKnownItemById.mockReturnValueOnce({ subEvents: [{ id: 'leg', tournamentGroupCapacityMin: 1, stageStatus: 'A' }] });
    await change();
    expect(events.syncTournamentStagePending).not.toHaveBeenCalled();
    events.peekKnownItemById.mockReturnValue({ subEvents: [{ id: 'leg' }] });
    await service.applyMemberAction(group, 'a', 'b', 'set-organizer-only', null, scope);
    await service.applyMemberAction(group, 'b', 'b', 'set-organizer-only', null, scope);
    await change();
    expect(repo.peekRecordsByOwner(group).map(m => !!m.organizerOnly)).toEqual([true, true, false]);
    expect(events.syncTournamentStagePending).toHaveBeenCalledOnce();
  });

  const booking = { id: 'req', userId: 'b', booking: scope, status: 'pending', requestKind: 'borrow' };
  const car = { id: 'car', title: 'Car', city: 'Paris', ownerUserId: 'a', requests: [booking] };

  it('limits bookings to the selected stage, request and status without querying unrelated profiles', async () => {
    const { service, assets, resources, users } = fixture();
    expect(await service.loadMembersByOwner(asset, { assetRequestId: 'req' })).toEqual([]);
    expect(await service.loadMembersByOwner(asset, scope)).toEqual([]);
    resources.peekAssignedAssetManagerUserId.mockReturnValue('a');
    assets.peekAssetForMembershipById.mockReturnValue({ ...car, requests: [
      booking, { ...booking, id: 'second', status: 'accepted' }, { ...booking, userId: 'a' },
      { ...booking, booking: { ...scope, subEventId: 'other' } }, { id: 'outside' }
    ] });
    expect(await service.loadMembersByOwner(asset, { ...scope, pendingOnly: true })).toMatchObject([
      { id: 'req', requestKind: 'join', statusText: 'Waiting for owner approval.' }
    ]);
    expect(await service.loadMembersByOwner(asset, { ...scope, assetRequestId: 'second' })).toMatchObject([
      { id: 'second', requestKind: null, statusText: 'Borrowing this asset.' }
    ]);
    expect(await service.loadMembersByOwner(asset, { ...scope, eventId: 'trip:slot:1' })).toHaveLength(3);
    expect(users.queryAllUsers).not.toHaveBeenCalled();
  });

  it('resolves legacy bookings by name once and restores the assigned manager and metadata', async () => {
    const { service, seed, users, assets, resources } = fixture();
    seed([entry('b', { role: 'Manager', organizerOnly: true, managerGrantedByUserId: 'a' }),
      entry('c', { role: 'Admin' })], asset);
    resources.peekAssignedAssetManagerUserId.mockReturnValue('a');
    assets.peekAssetForMembershipById.mockReturnValue({ ...car, requests: [
      { booking: scope, name: 'User b', status: 'accepted' },
      { booking: scope, name: 'User c', initials: 'c', status: 'accepted' },
      { booking: scope, id: '', name: 'Unknown' }, { ...booking, requestKind: 'invite', requestedAtIso: '2026-03-01' }
    ] });
    const members = await service.queryMembersByOwner(asset, scope);
    expect(members[0]).toMatchObject({ requestKind: 'invite', statusText: 'Invitation pending.', revision: '2026-03-01' });
    expect(members).toContainEqual(expect.objectContaining({ id: 'car:request:b', role: 'Manager',
      organizerOnly: true, managerGrantedByUserId: 'a' }));
    expect(members).toContainEqual(expect.objectContaining({ id: 'car:request:c', role: 'Manager' }));
    expect(users.queryAllUsers).toHaveBeenCalledOnce();
  });

  it('writes only the addressed asset request and reloads the scoped members on success', async () => {
    const { service, assets, resources } = fixture();
    resources.peekAssignedAssetManagerUserId.mockReturnValue('a');
    assets.peekAssetForMembershipById.mockReturnValue({ ...car, requests: [booking, { ...booking, id: 'second' }] });
    const options = { ...scope, targetMemberId: 'second' };
    const failed = await service.applyMemberAction(asset, 'a', 'b', 'accept', null, options);
    expect(failed.members).toHaveLength(3);
    expect(assets.applyScopedAssetMemberAction).toHaveBeenCalledWith('car', ['trip', 'trip'], 'leg', 'b', 'second', 'accept');
    assets.applyScopedAssetMemberAction.mockImplementation(() => {
      assets.peekAssetForMembershipById.mockReturnValue(car);
      return true;
    });
    const result = await service.applyMemberAction(asset, 'a', 'b', 'remove', null, options);
    expect(result.members.map(m => m.id)).toEqual(['req', 'car:owner']);
    await service.applyMemberAction(asset, 'a', 'a', 'disqualify', null, scope);
    expect(assets.applyScopedAssetMemberAction).toHaveBeenCalledTimes(2);
  });

  it('retains the owner switch and existing borrowers when the scoped manager changes participation', async () => {
    const { service, assets, resources, seed, repo } = fixture();
    seed([guest], asset);
    resources.peekAssignedAssetManagerUserId.mockReturnValue('a');
    assets.peekAssetForMembershipById.mockReturnValue(car);
    const result = await service.applyMemberAction(asset, 'a', 'a', 'set-organizer-only', null, scope);
    expect(result.members).toContainEqual(expect.objectContaining({ id: 'car:owner', organizerOnly: true }));
    await service.applyMemberAction(asset, 'a', 'a', 'set-participant', null, scope);
    expect(repo.peekRecordsByOwner(asset).map(m => m.userId)).toEqual(['b', 'a']);
    assets.peekAssetForMembershipById.mockReturnValue({ ownerReleasedAtIso: 'today', ownerUserId: 'a' });
    expect(await service.loadMembersByOwner(asset, scope)).toEqual([]);
  });

  it('creates the service through its application providers and rejects invalid summaries', () => {
    const service = TestBed.inject(LocalActivityMembersService);
    expect(service.peekSummaryByOwner({ ...event, ownerId: '  ' })).toBeNull();
  });

  it('keeps unique admin, participant and pending counts separate from the record capacity floor', () => {
    const { service, seed, repo } = fixture();
    seed([guest, { ...guest, id: 'guest-copy' }, { ...admin, organizerOnly: true },
      entry('manager', { role: 'Manager' }), entry('invited', { status: 'pending', requestKind: 'invite' }),
      entry('waiting', { status: 'pending', requestKind: 'waitlist-invite' }),
      entry('requested', { status: 'pending', requestKind: 'join' })]);
    expect(service.peekSummaryByOwner(event)).toMatchObject({
      acceptedMemberUserIds: ['b', 'manager'], pendingMemberUserIds: ['invited', 'waiting', 'requested'],
      acceptedMembers: 2, pendingMembers: 3, capacityTotal: 12
    });
    const copy = repo.peekRecordsByOwner(event)[0];
    copy.userId = 'changed';
    expect(repo.peekRecordsByOwner(event)[0].userId).toBe('b');
  });

  it('handles missing users and event titles and sends status changes only to other participants', async () => {
    const { service, users, events, notifications, seed } = fixture();
    users.queryUserById.mockReturnValue(undefined);
    events.peekKnownItemById.mockReturnValue(null);
    events.synchronizeEventMemberProjection.mockReturnValue({ id: 'trip' });
    seed([admin, { ...join, name: undefined! }, entry('c')]);
    await service.applyMemberAction(event, 'a', 'b', 'accept');
    expect(notifications.append.mock.calls[0][0][0]).toMatchObject({ title: 'trip', senderName: null });
    expect(notifications.append.mock.calls[1][0][0]).toMatchObject({ senderName: 'b', senderAvatarUrl: null });
    await service.applyMemberAction(event, 'a', 'b', 'disqualify');
    expect(notifications.append.mock.calls[2][0][0]).toMatchObject({ senderName: null, title: 'trip' });
    events.synchronizeEventMemberProjection.mockReturnValue({ id: 'trip', title: ' ' });
    await service.applyMemberAction(event, 'a', 'b', 'reinstate');
    await service.applyMemberAction(event, 'a', 'b', 'remove');
    expect(notifications.append.mock.calls.at(-1)?.[0][1].message).toContain('b was removed from trip');
    seed([admin, guest]);
    await service.applyMemberAction(event, 'a', 'a', 'disqualify');
    expect(notifications.append.mock.calls.at(-1)?.[0]).toMatchObject([{ recipientUserId: 'b' }]);
    events.synchronizeEventMemberProjection.mockReturnValue({ id: 'trip' });
    events.peekKnownItemById.mockReturnValue({ title: ' ' });
    seed([admin, join]);
    await service.applyMemberAction(event, 'a', 'b', 'accept');
    await service.applyMemberAction(event, 'a', 'b', 'remove');
    expect(notifications.append.mock.calls.at(-1)?.[0][0]).toMatchObject({ title: 'trip' });
  });

  it('accepts asset actions only for the assigned manager, unreleased owner or parent admin', async () => {
    const { service, assets, resources, events, seed } = fixture();
    seed([join], asset);
    assets.peekAssetForMembershipById.mockReturnValue({ ...car, ownerReleasedAtIso: 'today' });
    await service.applyMemberAction(asset, 'a', 'b', 'accept');
    expect(service.peekMembersByOwner(asset)[0].status).toBe('pending');
    assets.peekAssetForMembershipById.mockReturnValue(car);
    await service.applyMemberAction(asset, 'a', 'b', 'accept');
    expect(service.peekMembersByOwner(asset)[0].status).toBe('accepted');
    assets.applyScopedAssetMemberAction.mockReturnValue(false);
    resources.peekAssignedAssetManagerUserId.mockReturnValue('c');
    await service.applyMemberAction(asset, 'c', 'b', 'accept', '', scope);
    expect(assets.applyScopedAssetMemberAction).toHaveBeenCalledOnce();
    assets.peekAssetForMembershipById.mockReturnValue({ ...car, ownerUserId: undefined });
    resources.peekAssignedAssetManagerUserId.mockReturnValue(null);
    events.peekKnownItemById.mockReturnValueOnce({ adminIds: ['c'] }).mockReturnValueOnce(null);
    await service.applyMemberAction(asset, 'c', 'b', 'accept', '', { ...scope, eventId: 'trip:slot:1' });
    await service.applyMemberAction(asset, 'c', 'b', 'accept', '', scope);
    expect(assets.applyScopedAssetMemberAction).toHaveBeenCalledTimes(2);
  });

  it('uses the asset city if no profile city is available and handles empty legacy IDs', async () => {
    const { service, users, assets, resources, seed } = fixture();
    users.queryUserById.mockImplementation(id => Object.assign(new UserDto(), { id, city: '' }));
    assets.peekAssetForMembershipById.mockReturnValue(car);
    resources.peekAssignedAssetManagerUserId.mockReturnValue('a');
    expect(await service.loadMembersByOwner(asset, scope)).toMatchObject([{ city: 'Paris' }, { city: 'Paris' }]);
    users.queryUserById.mockReturnValue(undefined);
    seed([entry(' ', { id: 'legacy', actionAtIso: undefined })]);
    expect(service.peekMembersByOwner(event)[0].profile?.id).toBeTruthy();
    users.queryAllUsers.mockReturnValue([]);
    expect(service.peekMembersByOwner(event)[0].profile?.id).toBe('unknown-user');
    expect((await service.syncMembersByOwner(event, [{ id: 'legacy', revision: 'old' }])).total).toBe(1);
  });

  it('keeps earlier offer history on re-invitation and permits a pending event organizer to opt out', async () => {
    const { service, repo, seed } = fixture();
    const previous = { ...join, eventVipPriceAudit: [{ invitationId: 'earlier', action: 'offered' }] };
    seed([admin, previous]);
    await service.writeMembersByOwner(event, [admin, invite], 8, 'a');
    expect(repo.peekRecordsByOwner(event)[1].eventVipPriceAudit).toMatchObject([
      { invitationId: 'earlier' }, { actorUserId: 'a', pricing: null }
    ]);
    expect(previous.eventVipPriceAudit).toHaveLength(1);
    seed([entry('a', { status: 'pending' })]);
    const result = await service.applyMemberAction(event, 'a', 'a', 'set-organizer-only');
    expect(result.members[0]).toMatchObject({ status: 'pending', organizerOnly: true });
  });
});
