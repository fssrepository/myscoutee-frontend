import { signal } from '@angular/core';
import { describe, expect, it, vi } from 'vitest';
import type { EventCheckoutSelection } from '../../../../../shared/core/contracts/common/activity.interface';
import { EventCheckoutDialogStore } from '../../../../../shared/ui/context/stores/event/event-checkout-dialog.store';
import { ActivitiesEventsController } from './activities-event-template.component';

const row = { id: 'trip', title: 'Weekend', smartListKey: 'invitations:trip', ownerUserId: 'host' };
const selection = (overrides = {}) => ({ bookingConfirmed: true, ...overrides }) as EventCheckoutSelection;
const invite = (invitedByUserId: string) => ({
  userId: 'alice', status: 'pending', requestKind: 'invite', invitedByUserId
});
const source = {
  ...row, type: 'invitations', creatorUserId: 'host', creatorName: 'Host', creatorInitials: 'H', status: 'A',
  title: 'Weekend trip', timeframe: 'Friday', subtitle: 'A hike', distanceKm: 2, visibility: 'Public',
  startAtIso: '2030-07-12T10:00:00Z', endAtIso: '2030-07-12T12:00:00Z',
  acceptedMemberUserIds: [' host ', 'host'], pendingMemberUserIds: ['alice', 'bob', ''],
  invitedMemberUserIds: ['alice', 'eve'], pendingRequestMemberUserIds: ['bob'],
  acceptedMembers: 1, pendingMembers: 2, capacityTotal: 7
};

function checkout() {
  const account = { id: 'alice', activities: {} };
  const dialog = new EventCheckoutDialogStore();
  const confirm = vi.fn();
  const info = vi.fn();
  const changed = vi.fn();
  const counters = vi.fn();
  const removed = vi.fn();
  const members = vi.fn().mockReturnValue([]);
  const draft = vi.fn();
  const api = {
    queryKnownRecordById: vi.fn().mockResolvedValue(source),
    loadInvitationContext: vi.fn().mockResolvedValue({ record: source, members: [invite('host')] }),
    requestJoin: vi.fn().mockResolvedValue({
      membershipStatus: 'accepted', acceptedMembers: 2, pendingMembers: 1,
      capacityTotal: 6, counterDelta: { invitations: -1 }
    }),
    peekKnownItemById: vi.fn()
  };
  const host = {
    activeUser: account, activitiesEventScope: signal('invitations'), activitiesStore: { emitActivityEventSync: changed },
    eventsService: api, activityMembersService: { peekMembersByOwner: members },
    activityEventDTOForRow: vi.fn().mockReturnValue(source), activityRowIdentity: () => row.smartListKey,
    activityStore: { patchUserCounterDeltas: counters }, eventCheckoutDialogStore: dialog, eventCheckoutDraftStore: { read: draft },
    activitiesSmartList: { removeVisibleItemByIdentity: removed, sourceItemSnapshot: vi.fn() },
    i18nService: { translate: (key: string) => key },
    dialogStore: { open: confirm, openInfo: info }, cdr: { markForCheck: vi.fn() },
    chatCountValue: (value: number) => value ?? 0
  };
  const view = new ActivitiesEventsController(host);
  const open = async (mode: 'invitation' | 'join' | 'summary') => {
    if (mode === 'invitation') view.runActivityItemApproveAction(row);
    else view.runActivityItemCheckoutAction(row, mode === 'summary');
    await Promise.resolve();
  };
  return { view, host, account, dialog, api, open, members, draft, confirm, info, changed, counters, removed };
}

describe('invitation acceptance', () => {
  it.each([
    ['event creator', [invite('host')], false],
    ['accepted admin', [invite('admin'), { userId: 'admin', role: 'Admin', status: 'accepted' }], false],
    ['regular member', [invite('bob'), { userId: 'bob', role: 'Member', status: 'accepted' }], true],
    ['pending admin', [invite('admin'), { userId: 'admin', role: 'Admin', status: 'pending' }], true],
    ['unknown inviter', [invite('missing')], true],
    ['no inviter', [], false]
  ] as const)('uses the original approval rule for %s without checkout', async (_, members, approval) => {
    const { api, open, confirm, dialog, removed, counters } = checkout();
    api.loadInvitationContext.mockResolvedValue({ record: source, members });
    await open('invitation');
    expect(dialog.dialog()).toBeNull();
    expect(api.requestJoin).not.toHaveBeenCalled();
    await confirm.mock.calls[0][0].onConfirm();
    expect(api.loadInvitationContext).toHaveBeenCalledOnce();
    expect(api.requestJoin).toHaveBeenCalledWith('alice', 'trip', expect.objectContaining({
      pendingReason: approval ? 'approval' : null, bookingConfirmed: !approval, paymentSessionId: null
    }));
    expect(removed).toHaveBeenCalledWith(row.smartListKey);
    expect(counters).toHaveBeenCalledWith('alice', { invitations: -1 }, {});
  });

  it.each([
    { pricing: { enabled: true, basePrice: 6 } }, { upcomingSlots: [{ id: 'morning' }] },
    { policiesEnabled: true, policies: [{ id: 'terms' }] }, { subEvents: [{ optional: true }] }
  ])('keeps the selection for an invitation with %j', async patch => {
    const { api, open, dialog, changed, confirm } = checkout();
    api.loadInvitationContext.mockResolvedValue({ record: { ...source, ...patch }, members: [invite('member')] });
    const opening = open('invitation');
    expect(dialog.dialog()).toMatchObject({ loading: true, userId: 'alice', record: { id: 'trip', title: source.title } });
    await opening;
    expect(confirm).not.toHaveBeenCalled();
    expect(dialog.dialog()).toMatchObject({ loading: false, mode: 'invitation', requiresApprovalBeforePayment: true });
    const basket = {
      slotSourceId: 'morning', optionalSubEventIds: ['hike'], acceptedPolicyIds: ['terms'],
      appliedPromoCodes: ['early'], assetSelections: [{ assetId: 'tent' }], paymentSessionId: 'paid',
      basketItems: [{ id: 'ticket' }], lineItems: [{ amount: 10 }], totalAmount: 10, currency: 'EUR'
    };
    await dialog.dialog()!.onSubmit(selection({ ...basket, pendingReason: 'waitlist' }));
    expect(api.requestJoin).toHaveBeenCalledWith('alice', 'trip', expect.objectContaining({
      ...basket, pendingReason: 'waitlist', bookingConfirmed: false, skipLocalRouteDelay: true, pricingSummaryRows: []
    }));
    expect(changed).toHaveBeenCalledWith(expect.objectContaining({
      acceptedMemberUserIds: ['host', 'alice'], pendingMemberUserIds: ['bob'], pendingRequestMemberUserIds: ['bob'],
      invitedMemberUserIds: ['eve'], acceptedMembers: 2, pendingMembers: 1, capacityTotal: 7, checkoutResultState: 'succeeded'
    }));
  });

  it.each([true, false])('keeps the booking flag %s for a paid invitation without a pending membership', async bookingConfirmed => {
    const { api, open, dialog } = checkout();
    api.loadInvitationContext.mockResolvedValue({ record: { ...source, upcomingSlots: [{}] }, members: [invite('host')] });
    await open('invitation');
    await dialog.dialog()!.onSubmit(selection({ pendingReason: 'payment', paymentSessionId: 'session', bookingConfirmed }));
    expect(api.requestJoin).toHaveBeenCalledWith('alice', 'trip', expect.objectContaining({
      pendingReason: null, paymentSessionId: 'session', bookingConfirmed
    }));
  });

  it('respects explicit approval and keeps pending invites out of the accepted count', async () => {
    const { api, open, dialog, changed } = checkout();
    api.loadInvitationContext.mockResolvedValue({ record: { ...source, upcomingSlots: [{}] }, members: [] });
    api.requestJoin.mockResolvedValue({ membershipStatus: 'pending' });
    await open('invitation');
    await dialog.dialog()!.onSubmit(selection({ pendingReason: 'approval' }));
    expect(api.requestJoin).toHaveBeenCalledWith('alice', 'trip', expect.objectContaining({
      pendingReason: 'approval', bookingConfirmed: false
    }));
    expect(changed).not.toHaveBeenCalled();
  });

  it('does not consume an invitation if the tournament closes or membership stays unchanged', async () => {
    const { api, open, confirm, removed, counters } = checkout();
    api.requestJoin.mockResolvedValueOnce({ reason: 'tournament-registration-closed' }).mockResolvedValueOnce({ membershipStatus: 'unchanged' });
    await open('invitation');
    const accept = confirm.mock.calls[0][0].onConfirm;
    await expect(accept()).rejects.toThrow('event.tournament.registration.closed.message');
    await expect(accept()).rejects.toThrow('Unable to accept invitation.');
    expect(removed).not.toHaveBeenCalled();
    expect(counters).not.toHaveBeenCalled();
  });
});

describe('resuming a booking', () => {
  it.each([
    ['waiting', 'waitlist', false], ['approval-pending', 'approval', false],
    ['approved', null, true], ['confirmed', null, true], ['pay', null, true]
  ])('uses the latest %s draft when the event arrives', async (checkoutState, pendingReason, approvalGranted) => {
    const { open, dialog, draft } = checkout();
    draft.mockReturnValueOnce({ pendingReason: 'approval' }).mockReturnValue({ checkoutState });
    const opening = open('join');
    expect(dialog.dialog()).toMatchObject({ loading: true, mode: 'join', readOnlySummary: false });
    await opening;
    expect(dialog.dialog()).toMatchObject({
      loading: false, title: 'event.checkout.continue.booking', approvalGranted, pendingReason
    });
  });

  it.each(['approval', 'waitlist'] as const)('restores a %s from the record unless overridden by a draft', async pendingReason => {
    const { open, dialog, api, draft } = checkout();
    api.queryKnownRecordById.mockResolvedValue({ ...source, pendingReason });
    await open('join');
    expect(dialog.dialog()).toMatchObject({ approvalGranted: false, pendingReason });
    draft.mockReturnValueOnce({ pendingReason: 'approval' });
    await open('join');
    expect(dialog.dialog()).toMatchObject({ requiresApprovalBeforePayment: true, pendingReason: 'approval' });
  });

  it.each(['accepted', 'pending'] as const)('uses the cached %s membership for approval', async status => {
    const { open, members, api, dialog } = checkout();
    api.queryKnownRecordById.mockResolvedValue({ ...source, acceptedMemberUserIds: undefined, approvalRequired: true });
    members.mockReturnValue([{ userId: 'other', status: 'accepted' }, { userId: 'alice', status }]);
    await open('join');
    expect(members).toHaveBeenCalledWith({ ownerType: 'event', ownerId: row.id });
    expect(dialog.dialog()).toMatchObject({ requiresApprovalBeforePayment: true, approvalGranted: status === 'accepted', pendingReason: null });
  });

  it('uses the accepted list before looking up local members', async () => {
    const { open, api, members, dialog, changed } = checkout();
    api.queryKnownRecordById.mockResolvedValue({ ...source, acceptedMemberUserIds: ['alice'] });
    await open('join');
    expect(dialog.dialog()!.approvalGranted).toBe(true);
    expect(members).not.toHaveBeenCalled();
    await dialog.dialog()!.onSubmit(selection());
    expect(changed).toHaveBeenCalledOnce();
  });

  it('reports an unavailable event and dismisses its loading state', async () => {
    const { open, api, info, dialog } = checkout();
    api.queryKnownRecordById.mockResolvedValue(null);
    await open('summary');
    expect(dialog.dialog()).toBeNull();
    expect(info).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ title: 'checkout.basket.unavailable.title' }));
  });

  it('rejects closed, missing and unchanged submissions', async () => {
    const { open, api, dialog, changed } = checkout();
    api.requestJoin.mockResolvedValueOnce({ reason: 'tournament-registration-closed' }).mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ membershipStatus: 'unchanged' });
    await open('join');
    const submit = dialog.dialog()!.onSubmit;
    await expect(submit(selection())).rejects.toThrow('event.tournament.registration.closed.message');
    await expect(submit(selection())).rejects.toThrow('Unable to continue booking.');
    await expect(submit(selection())).rejects.toThrow('Unable to continue booking.');
    expect(changed).not.toHaveBeenCalled();
  });
});

describe.each(['invitation', 'join'] as const)('%s ownership', mode => {
  it('does not open a dialog for a signed-out viewer', async () => {
    const { open, account, dialog } = checkout();
    account.id = ' ';
    await open(mode);
    expect(dialog.dialog()).toBeNull();
  });

  it('leaves a newer summary untouched', async () => {
    const { open, dialog, confirm } = checkout();
    await Promise.all([open(mode), open('summary')]);
    expect(dialog.dialog()).toMatchObject({
      readOnlySummary: true, title: 'event.checkout.payment.summary', approvalGranted: true, pendingReason: null
    });
    expect(confirm).not.toHaveBeenCalled();
  });

  it('drops the loading dialog when the viewer changes', async () => {
    const { open, account, dialog, confirm } = checkout();
    const opening = open(mode);
    account.id = 'bob';
    await opening;
    expect(dialog.dialog()).toBeNull();
    expect(confirm).not.toHaveBeenCalled();
  });

  it('does not transfer the basket to the next viewer', async () => {
    const { open, api, account, dialog } = checkout();
    api.loadInvitationContext.mockResolvedValue({ record: { ...source, upcomingSlots: [{}] }, members: [] });
    await open(mode);
    const submit = dialog.dialog()!.onSubmit;
    account.id = 'bob';
    await expect(submit(selection())).rejects.toThrow('Unable to resolve active user.');
    expect(api.requestJoin).not.toHaveBeenCalled();
  });

  it('does not apply a late response to the next viewer', async () => {
    const { open, account, dialog, api, confirm, changed, counters, removed } = checkout();
    await open(mode);
    let finish!: () => void;
    api.requestJoin.mockImplementation(() => new Promise(resolve => {
      finish = () => resolve({ membershipStatus: 'accepted', counterDelta: { invitations: -1 } });
    }));
    const pending = mode === 'join' ? dialog.dialog()!.onSubmit(selection()) : confirm.mock.calls[0][0].onConfirm();
    await Promise.resolve();
    expect(api.requestJoin).toHaveBeenCalledOnce();
    account.id = 'bob';
    finish();
    await expect(pending).rejects.toThrow('Unable to resolve active user.');
    expect(changed).not.toHaveBeenCalled();
    expect(counters).not.toHaveBeenCalled();
    expect(removed).not.toHaveBeenCalled();
  });
});

describe('event card checkout preview', () => {
  it.each(['continueBooking', 'paymentSummary', 'accept'])('builds the %s preview from one snapshot without sharing editable arrays', async actionId => {
    const { host, view, dialog, api } = checkout();
    const snapshot = {
      ...source, nextSlot: { id: 'friday' }, upcomingSlots: [{ id: 'slot' }],
      policies: [{ id: 'terms', title: 'Terms' }], slotTemplates: [{ id: 'template', startAt: '09:00' }],
      subEvents: [{ id: 'hike', name: 'Walk' }], topics: ['travel'], adminIds: ['bob'], creatorGender: 'woman'
    };
    host.activityEventDTOForRow.mockReturnValue(snapshot);
    view.onActivityEventCardMenuAction(row, { actionId, card: row } as Parameters<typeof view.onActivityEventCardMenuAction>[1]);
    const preview = dialog.dialog()!;
    expect(preview.loading).toBe(true);
    expect(preview.record).toMatchObject({
      title: source.title, creatorGender: 'woman', nextSlot: { id: 'friday' }, upcomingSlots: [{ id: 'slot' }],
      policies: [expect.objectContaining({ id: 'terms' })], subEvents: [expect.objectContaining({ id: 'hike' })]
    });
    for (const key of ['upcomingSlots', 'policies', 'subEvents', 'slotTemplates'] as const) {
      expect(preview.record[key]).not.toBe(snapshot[key]);
      expect(preview.record[key]?.[0]).not.toBe(snapshot[key][0]);
    }
    expect(preview.record.acceptedMemberUserIds).not.toBe(source.acceptedMemberUserIds);
    expect(preview.record.adminIds).not.toBe(snapshot.adminIds);
    expect(preview.record.nextSlot).not.toBe(snapshot.nextSlot);
    expect(() => preview.onSubmit(selection())).toThrow();
    expect(api.requestJoin).not.toHaveBeenCalled();
    await Promise.resolve();
    expect(host.activityEventDTOForRow).toHaveBeenCalledOnce();
  });

  it('uses the card alone when a list snapshot is missing and skips synchronization without a source', async () => {
    const { host, view, dialog, changed } = checkout();
    host.activityEventDTOForRow.mockReturnValue(null);
    const card = { ...row, description: 'Owner', dateIso: source.startAtIso, metaRows: [' Friday '], badgeCount: 3 };
    view.runActivityItemCheckoutAction(card, false);
    expect(dialog.dialog()?.record).toMatchObject({
      id: row.id, title: row.title, timeframe: 'Friday', creatorName: 'Owner', creatorUserId: 'host',
      activity: 3, startAtIso: source.startAtIso, endAtIso: source.startAtIso, capacityTotal: 0
    });
    expect(host.activityEventDTOForRow).toHaveBeenCalledOnce();
    await Promise.resolve();
    await dialog.dialog()!.onSubmit(selection());
    expect(changed).not.toHaveBeenCalled();
  });

  it('reconciles an accepted response without cached lists or counter data', async () => {
    const { api, open, host, changed, dialog } = checkout();
    host.activityEventDTOForRow.mockReturnValue({ ...row, title: '', capacityMax: 1 });
    api.requestJoin.mockResolvedValue({ membershipStatus: 'accepted' });
    await open('join');
    await dialog.dialog()!.onSubmit(selection());
    expect(changed).toHaveBeenCalledWith(expect.objectContaining({
      status: 'A', acceptedMembers: 1, pendingMembers: 0, capacityTotal: 1, full: true,
      acceptedMemberUserIds: ['alice'], pendingMemberUserIds: [], invitedMemberUserIds: [], pendingRequestMemberUserIds: []
    }));
  });
});

describe('unavailable checkout details', () => {
  it.each([null, { record: null, members: [] }])('does not silently treat an unavailable invitation as free (%j)', async context => {
    const { api, open, dialog, confirm, info } = checkout();
    api.loadInvitationContext.mockResolvedValue(context);
    await open('invitation');
    expect(dialog.dialog()).toBeNull();
    expect(confirm).not.toHaveBeenCalled();
    expect(info).toHaveBeenCalledWith('event.invitation.accept.error');
    expect(api.requestJoin).not.toHaveBeenCalled();
  });

  it.each(['invitation', 'join'] as const)('leaves a replacement dialog alone if a %s load fails', async mode => {
    const { open, dialog, info, confirm, api } = checkout();
    api.loadInvitationContext.mockResolvedValue(null);
    if (mode === 'join') api.queryKnownRecordById.mockResolvedValueOnce(null);
    await Promise.all([open(mode), open('summary')]);
    expect(dialog.dialog()).toMatchObject({ loading: false, readOnlySummary: true });
    expect(confirm).not.toHaveBeenCalled();
    expect(info).not.toHaveBeenCalled();
  });
});

describe.each(['invitation', 'join'] as const)('loading %s details', mode => {
  it('reports a rejected request without leaving a loading dialog', async () => {
    const { api, open, dialog, confirm, info } = checkout();
    const endpoint = mode === 'join' ? api.queryKnownRecordById : api.loadInvitationContext;
    endpoint.mockRejectedValue(new Error('offline'));
    await open(mode);
    expect(info).toHaveBeenCalledOnce();
    expect(confirm).not.toHaveBeenCalled();
    expect(dialog.dialog()).toBeNull();
  });

  it('skips the network when the dialog cannot open', async () => {
    const { dialog, open, api } = checkout();
    vi.spyOn(dialog, 'open').mockReturnValue(null);
    await open(mode);
    expect(api.loadInvitationContext).not.toHaveBeenCalled();
    expect(api.queryKnownRecordById).not.toHaveBeenCalled();
  });
});

describe('checkout fallbacks', () => {
  it.each([{ policiesEnabled: true }, { pricing: { enabled: true } }])('uses a plain confirmation for incomplete free settings %j', async patch => {
    const { api, open, confirm } = checkout();
    api.loadInvitationContext.mockResolvedValue({ record: { ...row, ...patch }, members: [invite('host')] });
    await open('invitation');
    await confirm.mock.calls[0][0].onConfirm();
    expect(api.requestJoin).toHaveBeenCalledWith('alice', row.id, expect.objectContaining({ bookingConfirmed: true }));
  });

  it('falls back to the row for the creator and finite distance when no cached event is available', async () => {
    const { api, host, view, dialog, confirm } = checkout();
    host.activityEventDTOForRow.mockReturnValue(null);
    api.loadInvitationContext.mockResolvedValue({ record: row, members: [invite('host')] });
    view.runActivityItemApproveAction({ ...row, description: ' ', distanceMetersExact: 2260 });
    expect(dialog.dialog()?.record).toMatchObject({ title: row.title, creatorName: row.title, distanceKm: 2.3 });
    await Promise.resolve();
    await confirm.mock.calls[0][0].onConfirm();
    expect(api.requestJoin).toHaveBeenCalledWith('alice', row.id, expect.objectContaining({ bookingConfirmed: true }));
  });

  it('does not request a membership snapshot without a valid local owner', async () => {
    const { view, members, dialog } = checkout();
    view.runActivityItemCheckoutAction({ ...row, id: ' ' }, false);
    await Promise.resolve();
    expect(members).not.toHaveBeenCalled();
    expect(dialog.dialog()!.approvalGranted).toBe(false);
  });

  it('filters empty member ids and supports accounts without activity counters', async () => {
    const { account, open, confirm, host, changed, counters } = checkout();
    Reflect.deleteProperty(account, 'activities');
    host.activityEventDTOForRow.mockReturnValue({ ...source, acceptedMemberUserIds: [null, ' host ', '  '] });
    await open('invitation');
    await confirm.mock.calls[0][0].onConfirm();
    expect(counters).toHaveBeenCalledWith('alice', { invitations: -1 }, null);
    expect(changed).toHaveBeenCalledWith(expect.objectContaining({ acceptedMemberUserIds: ['host', 'alice'] }));
  });
});

it('does not assume the inviter is the organizer when creator details are missing', async () => {
  const { api, host, view, dialog, confirm } = checkout();
  const card = { id: 'group', title: 'Group invite' };
  host.activityEventDTOForRow.mockReturnValue(null);
  api.loadInvitationContext.mockResolvedValue({ record: card, members: [invite('guest')] });
  view.runActivityItemApproveAction(card);
  expect(dialog.dialog()?.record.creatorUserId).toBe('');
  await Promise.resolve();
  await confirm.mock.calls[0][0].onConfirm();
  expect(api.requestJoin).toHaveBeenCalledWith('alice', card.id, expect.objectContaining({
    bookingConfirmed: false, pendingReason: 'approval'
  }));
});
