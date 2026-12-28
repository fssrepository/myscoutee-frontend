import type { ChatDTO } from '@fssrepository/myscoutee-base/app/shared/core/contracts/chat/chat.interface';
import { signal } from '@angular/core';
import { describe, expect, it, vi } from 'vitest';
import type { CardMenuActionEvent, InfoCardData } from '@fssrepository/myscoutee-components';
import { ActivitiesEventsController } from './activities-event-template.component';

const row = { id: 'trip', title: 'Weekend', smartListKey: 'hosting:trip' };
const success = { changed: true, sourceId: row.id, membershipStatus: 'removed', acceptedMembers: 3,
  pendingMembers: 1, capacityTotal: 7, counterDelta: { events: -1 } };

function commands(asHost = true) {
  const request = () => vi.fn().mockResolvedValue(success);
  const api = {
    cancelItem: request(), trashItem: request(), leaveEvent: request(), restoreItem: request(),
    publishItem: request(), unpublishItem: request(), peekKnownItemById: vi.fn()
  };
  const draft = { clear: vi.fn() };
  const sync = { emitActivityEventSync: vi.fn(), emitActivityEventRemoval: vi.fn() };
  const counters = { emitActivityMembersSync: vi.fn(), patchUserCounterDeltas: vi.fn(), signalUserChatCounterSnapshot: vi.fn() };
  const source = { ...row, status: 'A', creatorUserId: asHost ? 'alice' : 'bob', type: asHost ? 'hosting' : 'events' };
  const list = { sourceItemSnapshot: vi.fn<() => object | null>(() => source), patchVisibleItem: vi.fn(),
    removeVisibleItemByIdentity: vi.fn() };
  const navigation = vi.fn();
  const open = vi.fn();
  const host = {
    activeUser: { id: 'alice', activities: {} }, eventsService: api, activitiesSmartList: list, dialogStore: { open },
    activityRowIdentity: (item: InfoCardData) => item.smartListKey ?? item.id,
    activitiesEventScope: signal('all'), hostingPublicationFilter: signal('all'), activitiesStore: sync,
    activityStore: counters, eventCheckoutDraftStore: draft, activeHostingIds: new Set<string>(),
    memberMenuStore: { requestActivitiesNavigation: navigation }, refreshSectionBadges: vi.fn(),
    i18nService: { translate: (key: string) => key }, cdr: { markForCheck: vi.fn() },
    eventSubeventsStore: { openEventSubeventsListPopup: vi.fn() },
    profileStore: { openReportUserPopup: vi.fn() }, externalInvites: { openExternalInvitePopup: vi.fn() },
    chatsService: { buildActivityServiceChat: vi.fn().mockReturnValue({ id: 'help' }) }, openActivityChat: vi.fn(),
    activityMembersService: { applyMemberAction: vi.fn().mockResolvedValue([]) },
    chatCountValue: (value: number) => value ?? 0, trashedActivityKeys: new Set<string>()
  };
  const controller = new ActivitiesEventsController(host);
  const dispatch = (id: string, tone = 'warning') => controller.onActivityEventCardMenuAction(row, {
    actionId: id, action: { id, tone }, card: row, id: row.id
  } as CardMenuActionEvent<InfoCardData>);
  const dialog = (id: string, tone?: string) => {
    dispatch(id, tone);
    return open.mock.lastCall![0];
  };
  return { host, api, list, sync, counters, navigation, draft, source, controller, dispatch, dialog };
}

describe('event action ownership', () => {
  const actions = [
    ['cancelEvent', 'cancelItem'], ['cancelBooking', 'cancelItem'], ['restore', 'restoreItem'],
    ['deleteEvent', 'trashItem'], ['leaveEvent', 'leaveEvent'], ['rejectInvitation', 'leaveEvent']
  ] as const;

  it.each(actions)('does not send %s for a different account', async (action, endpoint) => {
    const { host, api, dialog } = commands(endpoint !== 'leaveEvent');
    const confirmation = dialog(action);
    host.activeUser.id = 'bob';
    await confirmation.onConfirm();
    expect(api[endpoint]).not.toHaveBeenCalled();
    expect(api.trashItem).not.toHaveBeenCalled();
    expect(api.leaveEvent).not.toHaveBeenCalled();
  });

  it('does not turn a leave confirmation into a delete when the viewer becomes the organizer', async () => {
    const { source, dialog, api } = commands(false);
    const confirmation = dialog('leaveEvent');
    source.creatorUserId = 'alice';
    await confirmation.onConfirm();
    expect(api.trashItem).not.toHaveBeenCalled();
    expect(api.leaveEvent).not.toHaveBeenCalled();
  });

  it.each(actions)('isolates a late %s result from the next account', async (action, endpoint) => {
    const { host, sync, counters, draft, dialog, api } = commands(endpoint !== 'leaveEvent');
    const pending = dialog(action).onConfirm();
    host.activeUser.id = 'bob';
    await pending;
    expect(api[endpoint]).toHaveBeenCalledOnce();
    expect(sync.emitActivityEventRemoval).not.toHaveBeenCalled();
    expect(sync.emitActivityEventSync).not.toHaveBeenCalled();
    expect(counters.patchUserCounterDeltas).not.toHaveBeenCalled();
    expect(counters.emitActivityMembersSync).not.toHaveBeenCalled();
    expect(draft.clear).not.toHaveBeenCalled();
  });

  it('marks organizer refunds as processing without removing the event', async () => {
    const { source, sync, dialog } = commands();
    const confirmation = dialog('cancelEvent');
    expect(confirmation).toMatchObject({ confirmPalette: 'pink', confirmLabel: 'cancel.event' });
    await confirmation.onConfirm();
    expect(sync.emitActivityEventSync).toHaveBeenCalledWith({ ...source, cancelled: true, cancellationRefundsPending: true });
    expect(sync.emitActivityEventRemoval).not.toHaveBeenCalled();
  });

  it.each(['cancelBooking', 'restore', 'deleteEvent'])('removes the row and adjusts the actor counters on %s', async action => {
    const { sync, counters, dialog } = commands();
    await dialog(action).onConfirm();
    expect(sync.emitActivityEventRemoval).toHaveBeenCalledWith('trip');
    expect(counters.patchUserCounterDeltas).toHaveBeenCalledWith('alice', { events: -1 }, {});
  });

  it.each(['rejectInvitation', 'leaveEvent'])('notifies the members popup and clears the corresponding draft on %s', async action => {
    const { api, counters, draft, dialog } = commands(false);
    const confirmation = dialog(action, 'destructive');
    expect(confirmation.confirmLabel).toBe(action === 'leaveEvent' ? 'leave.resource' : 'reject.invitation');
    expect(confirmation.confirmPalette).toBe('danger');
    await confirmation.onConfirm();
    expect(api.leaveEvent).toHaveBeenCalledWith('alice', row.id, {
      removeMembershipOnly: true, checkoutState: 'cancelled', checkoutResultState: 'deleted'
    });
    expect(counters.emitActivityMembersSync).toHaveBeenCalledWith({
      id: 'trip', acceptedMembers: 3, pendingMembers: 1, capacityTotal: 7, viewerMembershipRemoved: true
    });
    expect(draft.clear).toHaveBeenCalledWith('alice', 'trip');
  });

  it.each([
    ['deleteEvent', 'trashItem', 'delete'], ['restore', 'restoreItem', 'restore'],
    ['publish', 'publishItem', 'publish'], ['unpublish', 'unpublishItem', 'unpublish']
  ] as const)('leaves the list untouched on forbidden or failed %s', async (action, endpoint, label) => {
    const { api, sync, counters, dialog } = commands();
    api[endpoint].mockResolvedValueOnce({ changed: false, reason: 'forbidden' }).mockResolvedValueOnce(null);
    await expect(dialog(action).onConfirm()).rejects.toThrow('not allowed to ' + label);
    await expect(dialog(action).onConfirm()).rejects.toThrow('Unable to ' + label);
    expect(sync.emitActivityEventRemoval).not.toHaveBeenCalled();
    expect(sync.emitActivityEventSync).not.toHaveBeenCalled();
    expect(counters.patchUserCounterDeltas).not.toHaveBeenCalled();
  });

  it('does not issue a removal after a failed cancellation or an unchanged restoration', async () => {
    const { api, sync, dialog } = commands();
    api.cancelItem.mockResolvedValueOnce(null);
    api.restoreItem.mockResolvedValueOnce({ membershipStatus: 'unchanged' });
    await expect(dialog('cancelBooking').onConfirm()).rejects.toThrow('event.cancel.failed');
    await expect(dialog('restore', 'review').onConfirm()).rejects.toThrow('Unable to restore');
    expect(sync.emitActivityEventRemoval).not.toHaveBeenCalled();
  });

  it('patches just the matching card when the publication source is no longer cached', async () => {
    const { list, dialog } = commands();
    list.sourceItemSnapshot.mockReturnValue(null);
    for (const [action, status, tone] of [['publish', 'A', 'published'], ['unpublish', 'DR', 'draft']]) {
      const confirmation = dialog(action, 'share');
      expect(confirmation.confirmPalette).toBe('teal');
      await confirmation.onConfirm();
      const [matches, patch] = list.patchVisibleItem.mock.lastCall!;
      expect(matches(row)).toBe(true);
      expect(matches({ ...row, smartListKey: 'hosting:other' })).toBe(false);
      expect(patch(row)).toMatchObject({ status, surfaceTone: tone });
      expect(patch({ ...row, mediaEnd: { tone: 'default' } }).mediaEnd.tone).toBe(status === 'DR' ? 'inactive' : 'default');
    }
  });
});

describe('event card navigation', () => {
  it.each([true, false])('opens the dedicated members popup with organizer permissions %s', organizer => {
    const { controller, navigation } = commands(organizer);
    const event = new Event('click');
    controller.openActivityMembers(row, event);
    expect(event.cancelBubble).toBe(true);
    expect(navigation).toHaveBeenCalledWith({
      type: 'members', ownerId: row.id, ownerType: 'event', subtitle: row.title, canManage: organizer
    });
  });

  it.each([true, false])('routes a click and an edit to the correct editor for organizer %s', organizer => {
    const { controller, dispatch, navigation } = commands(organizer);
    controller.onActivityRowClick(row);
    dispatch('editEvent');
    const config = { type: 'eventEditor', eventId: row.id, target: organizer ? 'hosting' : 'events' };
    expect(navigation.mock.calls).toEqual([[{ ...config, readOnly: true }], [{ ...config, readOnly: false }]]);
    expect(controller.isExitActivityRow(row)).toBe(!organizer);
  });

  it('preserves invitation read-only mode on the editor and opens the invitation in the event list', () => {
    const { controller, host, list, dispatch, navigation, source } = commands(false);
    list.sourceItemSnapshot.mockReturnValue({ ...source, invitedMemberUserIds: ['alice'], timeframe: ' Weekend ' });
    dispatch('editEvent');
    expect(navigation).toHaveBeenCalledWith(expect.objectContaining({ readOnly: true }));
    expect(controller.isExitActivityRow(row)).toBe(false);
    dispatch('viewInvitation');
    expect(host.eventSubeventsStore.openEventSubeventsListPopup).toHaveBeenCalledWith(expect.objectContaining({
      target: 'events', eventId: row.id, editorAction: 'view', timeframe: 'Weekend', resourceOwnerUserId: 'bob'
    }));
  });

  it('distinguishes archived statuses and local trash entries from live events', () => {
    const { controller, host, source } = commands();
    expect(controller.isActivityRowTrashed(row)).toBe(false);
    host.trashedActivityKeys.add(row.smartListKey);
    expect(controller.isActivityRowTrashed(row)).toBe(true);
    host.trashedActivityKeys.clear();
    for (const status of ['T', 'D', 'I']) {
      source.status = status;
      expect(controller.isActivityRowTrashed(row)).toBe(true);
    }
  });

  it('shares the card id and reports only a different organizer', () => {
    const { host, source, dispatch, controller } = commands();
    dispatch('shareEvent');
    dispatch('reportOrganizer');
    expect(host.externalInvites.openExternalInvitePopup).toHaveBeenCalledWith('event', row.id, row.title, 'alice');
    expect(host.profileStore.openReportUserPopup).not.toHaveBeenCalled();
    source.creatorUserId = 'bob';
    controller.runActivityItemReportAction(row, { ...row, id: ' original ' });
    expect(host.profileStore.openReportUserPopup).toHaveBeenCalledWith(expect.objectContaining({
      targetUserId: 'bob', targetName: 'Organizer', eventId: 'original', ownerType: 'event', eventTitle: row.title
    }));
  });

  it('can open an uncached organizer from an older invitation card', () => {
    const { controller, list, host } = commands(false);
    list.sourceItemSnapshot.mockReturnValue(null);
    const card = { ...row, ownerId: 'eve', description: 'Eve', dateIso: '2030-07-12', distanceMetersExact: 1000 };
    controller.runActivityItemReportAction(card);
    expect(host.profileStore.openReportUserPopup).toHaveBeenCalledWith(expect.objectContaining({
      targetUserId: 'eve', targetName: 'Eve', eventId: row.id, eventStartAtIso: card.dateIso
    }));
  });

  it.each([true, false])('sends service messages in the correct direction for organizer %s', organizer => {
    const { host, dispatch, source } = commands(organizer);
    dispatch(organizer ? 'notifyParticipants' : 'askOrganizer');
    expect(host.chatsService.buildActivityServiceChat).toHaveBeenCalledWith(expect.objectContaining({
      hosting: organizer, notification: organizer, activeUserId: 'alice', eventId: row.id, ownerId: source.creatorUserId,
      actionLabel: organizer ? 'notify.participants' : 'ask.organizer'
    }));
    expect(host.openActivityChat).toHaveBeenCalledWith(expect.objectContaining({ id: 'help', members: expect.any(Array) }));
  });

  it('does not open a chat or report without an organizer, or share a blank id', () => {
    const { host, dispatch, source, controller } = commands(false);
    source.creatorUserId = '';
    dispatch('askOrganizer');
    dispatch('reportOrganizer');
    controller.runActivityItemShareAction({ ...row, id: '  ' });
    host.activeUser.id = '';
    dispatch('notifyParticipants');
    expect(host.openActivityChat).not.toHaveBeenCalled();
    expect(host.profileStore.openReportUserPopup).not.toHaveBeenCalled();
    expect(host.externalInvites.openExternalInvitePopup).not.toHaveBeenCalled();
  });
});

describe('leaving a chat from activities', () => {
  const room = {
    id: 'room', ownerId: ' trip ', eventId: 'event', subEventId: 'sub', channelType: 'mainEvent',
    title: 'Weekend', memberIds: ['alice', 'bob']
  } as ChatDTO;

  it('ignores a room without ownership, membership or a supported channel', () => {
    const { host, controller } = commands(false);
    for (const change of [{ ownerId: '' }, { memberIds: [] }, { channelType: undefined }]) {
      controller.leaveEventFromChat({ ...room, ...change }, 'card');
    }
    expect(host.dialogStore.open).not.toHaveBeenCalled();
  });

  it('reuses the event leave action and refreshes the chat counters', async () => {
    const { api, controller, host, counters, list } = commands(false);
    api.leaveEvent.mockResolvedValue({ ...success, chatCounters: { events: 3 }, chats: 4 });
    controller.leaveEventFromChat(room, 'card');
    await host.dialogStore.open.mock.calls[0][0].onConfirm();
    expect(api.leaveEvent).toHaveBeenCalledWith('alice', 'trip', expect.objectContaining({ removeMembershipOnly: true }));
    expect(counters.signalUserChatCounterSnapshot).toHaveBeenCalledWith('alice', 4, { events: 3 });
    expect(list.removeVisibleItemByIdentity).toHaveBeenCalledWith('card');
  });

  it.each([['optionalSubEvent', 'subEvent'], ['groupSubEvent', 'group']] as const)(
    'removes membership only from the %s owner', async (channelType, ownerType) => {
      const { controller, host, api, list } = commands(false);
      controller.leaveEventFromChat({ ...room, channelType }, 7);
      const confirm = host.dialogStore.open.mock.calls[0][0];
      expect(confirm.title).toBe(`confirmation.leave.${ownerType}.chat`);
      await confirm.onConfirm();
      expect(host.activityMembersService.applyMemberAction).toHaveBeenCalledWith(
        { ownerType, ownerId: 'trip' }, 'alice', 'remove', null, { eventId: 'event', subEventId: 'sub' }
      );
      expect(api.leaveEvent).not.toHaveBeenCalled();
      expect(list.removeVisibleItemByIdentity).toHaveBeenCalledWith(7);
    }
  );

  it('keeps the chat if still accepted or the viewer switches before or during a request', async () => {
    const { controller, host, list } = commands(false);
    const remove = host.activityMembersService.applyMemberAction;
    remove.mockResolvedValueOnce([{ userId: 'alice', status: 'accepted' }]);
    controller.leaveEventFromChat({ ...room, channelType: 'groupSubEvent' }, 7);
    const confirm = host.dialogStore.open.mock.calls[0][0].onConfirm;
    await expect(confirm()).rejects.toThrow('Unable to leave activity.');
    const pending = confirm();
    host.activeUser.id = 'bob';
    await pending;
    await confirm();
    expect(remove).toHaveBeenCalledTimes(2);
    expect(list.removeVisibleItemByIdentity).not.toHaveBeenCalled();
  });
});

describe('event card source selection', () => {
  it.each(['askOrganizer', 'reportOrganizer', 'editEvent'])('uses a single list snapshot for %s', action => {
    const { dispatch, list } = commands(false);
    dispatch(action);
    expect(list.sourceItemSnapshot).toHaveBeenCalledOnce();
  });

  it('uses draft ownership without a matching creator and honors the source of a hosted invitation', () => {
    const { controller, dispatch, host, list, source, navigation } = commands(false);
    host.activitiesEventScope.set('drafts');
    controller.openActivityMembers(row);
    expect(navigation).toHaveBeenCalledWith(expect.objectContaining({ canManage: true }));
    dispatch('editEvent');
    expect(navigation).toHaveBeenCalledWith(expect.objectContaining({ target: 'hosting', readOnly: false }));
    host.activitiesEventScope.set('all');
    Object.assign(host, { activityEventListTypeForRow: () => 'invitations' });
    dispatch('editEvent');
    expect(navigation.mock.lastCall![0]).toMatchObject({ target: 'events', readOnly: true });
    list.sourceItemSnapshot.mockReturnValue({ ...source, adminIds: ['alice'] });
    dispatch('editEvent');
    expect(navigation.mock.lastCall![0]).toMatchObject({ target: 'hosting', readOnly: false });
  });

  it('treats a pending invite as a rejection and handles an already applied departure only once', async () => {
    const { list, api, source, counters, dialog, draft } = commands(false);
    list.sourceItemSnapshot.mockReturnValue({ ...source, invitedMemberUserIds: ['alice'] });
    api.leaveEvent.mockResolvedValue({ ...success, changed: false, reason: 'already-applied', sourceId: null });
    const confirm = dialog('leaveEvent');
    expect(confirm.confirmLabel).toBe('reject.invitation');
    await confirm.onConfirm();
    expect(counters.patchUserCounterDeltas).not.toHaveBeenCalled();
    expect(counters.emitActivityMembersSync).toHaveBeenCalledWith(expect.objectContaining({ id: 'trip' }));
    expect(draft.clear).toHaveBeenCalledWith('alice', row.id);
  });
});

describe('event card fallbacks', () => {
  it('ignores unknown action ids and signed-out lookups', () => {
    const { dispatch, host, controller, list, api, navigation } = commands(false);
    dispatch('unsupported');
    expect(navigation).not.toHaveBeenCalled();
    list.sourceItemSnapshot.mockReturnValue(null);
    Reflect.deleteProperty(host.activeUser, 'id');
    expect(controller.isActivityRowTrashed({ ...row, status: 'D' })).toBe(true);
    expect(api.peekKnownItemById).not.toHaveBeenCalled();
  });

  it('does not expose an obsolete cancellation or emit a membership patch without a target', async () => {
    const { list, api, counters, dialog, sync } = commands(false);
    list.sourceItemSnapshot.mockReturnValue(null);
    await dialog('cancelEvent').onConfirm();
    expect(sync.emitActivityEventSync).not.toHaveBeenCalled();
    api.leaveEvent.mockResolvedValue({ ...success, sourceId: '  ' });
    await dialog('leaveEvent').onConfirm();
    expect(counters.emitActivityMembersSync).not.toHaveBeenCalled();
  });

  it('uses the owner and title on an uncached row for reports and direct messages', () => {
    const { list, host, controller } = commands(false);
    list.sourceItemSnapshot.mockReturnValue(null);
    const card = { ...row, ownerUserId: 'eve' };
    controller.runActivityItemReportAction(card);
    controller.runActivityItemServiceChatAction(card);
    expect(host.profileStore.openReportUserPopup).toHaveBeenCalledWith(expect.objectContaining({
      targetUserId: 'eve', targetName: row.title
    }));
    expect(host.chatsService.buildActivityServiceChat).toHaveBeenCalledWith(expect.objectContaining({
      ownerId: 'eve', eventId: row.id, creatorName: row.title
    }));
    controller.runActivityItemServiceChatAction({ ...card, description: 'Eve', title: '' });
    expect(host.chatsService.buildActivityServiceChat.mock.lastCall![0]).toMatchObject({ title: 'Event', creatorName: 'Eve' });
    controller.runActivityItemReportAction(row);
    expect(host.profileStore.openReportUserPopup).toHaveBeenCalledOnce();
  });

  it('can recover the organizer from the menu card when the list source is incomplete', () => {
    const { controller, list, host } = commands();
    const blank = { ...row, title: '' };
    const menuCard = { ...row, ownerId: 'eve' };
    list.sourceItemSnapshot.mockReturnValue({ id: row.id, title: 'Day trip' });
    controller.runActivityItemServiceChatAction(blank, menuCard);
    expect(host.chatsService.buildActivityServiceChat.mock.lastCall![0]).toMatchObject({ ownerId: 'eve', title: 'Day trip' });
    list.sourceItemSnapshot.mockReturnValue({ id: row.id });
    controller.runActivityItemServiceChatAction(blank, menuCard);
    expect(host.chatsService.buildActivityServiceChat.mock.lastCall![0]).toMatchObject({ title: row.title });
  });
});

describe('event view menu aliases', () => {
  it.each(['manageEvent', 'view'])('opens %s from a card when a placeholder occupies the source slot', action => {
    const { host, list, dispatch, api } = commands(false);
    list.sourceItemSnapshot.mockReturnValue({ title: 'Loading' });
    dispatch(action);
    expect(api.peekKnownItemById).toHaveBeenCalledWith('alice', row.id);
    expect(host.eventSubeventsStore.openEventSubeventsListPopup).toHaveBeenCalledWith(expect.objectContaining({
      eventId: row.id, target: 'events', title: row.title, resourceOwnerUserId: null
    }));
  });

  it('uses the inviter label when the invitation omits the organizer name', () => {
    const { host, source, dispatch, list } = commands(false);
    list.sourceItemSnapshot.mockReturnValue({ ...source, invitedMemberUserIds: ['alice'], inviter: ' Bob ' });
    dispatch('reportOrganizer');
    expect(host.profileStore.openReportUserPopup).toHaveBeenCalledWith(expect.objectContaining({
      targetName: 'Bob', targetUserId: 'bob', eventId: row.id
    }));
  });
});
