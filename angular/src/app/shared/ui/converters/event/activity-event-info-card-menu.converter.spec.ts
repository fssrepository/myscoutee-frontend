import '@angular/compiler';

import { describe, expect, it } from 'vitest';

import {
  ActivityEventInfoCardMenuConverter,
  type ActivityEventInfoCardMenuSubject
} from './activity-event-info-card-menu.converter';

describe('ActivityEventInfoCardMenuConverter', () => {
  it('routes a draft admin through Manage Event only', () => {
    const subject: ActivityEventInfoCardMenuSubject = {
      menu: 'activity-event-card',
      id: 'event-1',
      status: 'DR',
      ownerUserId: 'organizer',
      adminIds: ['organizer'],
      activity: 1
    };

    const actionIds = ActivityEventInfoCardMenuConverter.convert(subject, {
      activeUserId: 'organizer'
    }).map(item => item.id);

    expect(actionIds).toContain('manageEvent');
    expect(actionIds).not.toContain('editEvent');
    expect(actionIds).not.toContain('view');
    expect(ActivityEventInfoCardMenuConverter.convert(subject, {
      activeUserId: 'organizer'
    }).find(item => item.id === 'manageEvent')?.counter).toEqual({ value: 1, max: 99 });
    expect(ActivityEventInfoCardMenuConverter.eventEditorAction(subject, {
      activeUserId: 'organizer'
    })).toBe('manage');
  });

  it('routes a participant through View Event only', () => {
    const subject: ActivityEventInfoCardMenuSubject = {
      menu: 'activity-event-card',
      id: 'event-1',
      status: 'A',
      ownerUserId: 'organizer',
      acceptedMemberUserIds: ['viewer']
    };

    const actionIds = ActivityEventInfoCardMenuConverter.convert(subject, {
      activeUserId: 'viewer'
    }).map(item => item.id);

    expect(actionIds).toContain('view');
    expect(actionIds).not.toContain('manageEvent');
    expect(actionIds).not.toContain('editEvent');
    expect(ActivityEventInfoCardMenuConverter.eventEditorAction(subject, {
      activeUserId: 'viewer'
    })).toBe('view');
  });

  it('shows the pending counter on the view-event menu item', () => {
    const subject: ActivityEventInfoCardMenuSubject = {
      menu: 'activity-event-card',
      id: 'event-1',
      status: 'A',
      ownerUserId: 'organizer',
      acceptedMemberUserIds: ['viewer'],
      activity: 3,
      pendingMemberUserIds: Array.from({ length: 45 }, (_, index) => `pending-${index}`)
    };

    const viewItem = ActivityEventInfoCardMenuConverter.convert(subject, {
      activeUserId: 'viewer'
    }).find(item => item.id === 'view');

    expect(viewItem?.counter).toEqual({ value: 3, max: 99 });
    expect(viewItem?.counterTone).toBe('alert');
  });

  it('offers restore for a trashed participant event', () => {
    const subject: ActivityEventInfoCardMenuSubject = {
      menu: 'activity-event-card',
      id: 'event-1',
      status: 'T',
      ownerUserId: 'organizer'
    };

    const actionIds = ActivityEventInfoCardMenuConverter.convert(subject, {
      activeUserId: 'viewer'
    }).map(item => item.id);

    expect(actionIds).toContain('restore');
  });

  it('offers restore for a trashed hosted event', () => {
    const subject: ActivityEventInfoCardMenuSubject = {
      menu: 'activity-event-card',
      id: 'event-1',
      status: 'T',
      ownerUserId: 'organizer'
    };

    const actionIds = ActivityEventInfoCardMenuConverter.convert(subject, {
      activeUserId: 'organizer'
    }).map(item => item.id);

    expect(actionIds).toContain('restore');
  });
});

describe('event menu permissions', () => {
  const convert = ActivityEventInfoCardMenuConverter;
  const event: ActivityEventInfoCardMenuSubject = { id: 'trip', menu: 'activity-event-card', ownerUserId: 'host' };
  const ids = (changes: Partial<ActivityEventInfoCardMenuSubject>) =>
    convert.convert({ ...event, ...changes }, { activeUserId: ' alice ' }).map(item => item.id);

  it('handles missing rows, anonymous viewers, unknown actions and custom action ordering', () => {
    expect(convert.convert(null)).toEqual([]);
    expect(convert.eventEditorAction(null)).toBe('view');
    expect(convert.canEditEvent(event)).toBe(false);
    expect(convert.convert(event).map(item => item.id)).not.toContain('followOrganizer');
    expect(convert.convert({ ...event, ownerUserId: null }, {
      availableActions: ['shareEvent', 'unknown', 'view', 'reportOrganizer', 'askOrganizer'],
      hiddenActions: [' view ']
    }).map(item => item.id)).toEqual(['shareEvent', 'askOrganizer']);
    expect(convert.convert(event, { availableActions: ['unknown', 'view', 'addWatchlist'] }).map(item => item.id)).toEqual(['view']);
  });

  it('uses the owner or admin membership for editing and respects moderation', () => {
    const adminIds = [' alice '];
    expect(convert.canEditEvent({ ...event, adminIds }, { activeUserId: 'alice' })).toBe(true);
    for (const status of ['T', 'B', 'UR']) {
      expect(convert.eventEditorAction({ ...event, status, adminIds }, { activeUserId: 'alice' })).toBe('view');
    }
    expect(ids({ adminIds, status: 'UR' })).toContain('takeOver');
    expect(ids({ adminIds, status: 'B' })).not.toContain('manageEvent');
    expect(ids({ adminIds, status: 'T' })).toEqual(['restore', 'view', 'notifyParticipants']);
    expect(ids({ adminIds, status: 'DR', cancelled: true, cancellationRefundsPending: true })).not.toContain('publish');
    const active = ids({ ownerUserId: 'alice', status: 'A' });
    expect(active).toEqual(expect.arrayContaining(['manageEvent', 'unpublish', 'cancelEvent', 'deleteEvent']));
    expect(active).not.toContain('reportOrganizer');
  });

  it('distinguishes outstanding invitations from accepted, pending and cancelled ones', () => {
    const invitedMemberUserIds = [' alice '];
    expect(ids({ invitedMemberUserIds, pendingMemberUserIds: ['alice'] })).toContain('accept');
    expect(ids({ invitedMemberUserIds, pendingRequestMemberUserIds: ['alice'] })).not.toContain('accept');
    expect(ids({ invitedMemberUserIds, acceptedMemberUserIds: ['alice'] })).toContain('leaveEvent');
    for (const checkoutState of ['approved', 'confirmed', 'pay'] as const) {
      expect(ids({ invitedMemberUserIds, checkoutState })).not.toContain('rejectInvitation');
    }
    const cancelled = ids({ invitedMemberUserIds, cancelled: true, checkoutMenuAction: 'continueBooking' });
    expect(cancelled).not.toContain('continueBooking');
    expect(cancelled).not.toContain('accept');
  });

  it('offers refund, watchlist and booking actions only for the corresponding state', () => {
    const completed = ids({ checkoutMenuAction: 'paymentSummary', canCancelForFullRefund: true });
    expect(completed).toEqual(expect.arrayContaining(['cancelBooking', 'paymentSummary', 'leaveEvent']));
    expect(ids({ checkoutMenuAction: 'continueBooking' })).toContain('continueBooking');
    expect(ids({ eventScope: 'watchlist', watched: true })).toContain('removeWatchlist');
    expect(ids({ eventScope: 'watchlist', watched: false })).not.toContain('removeWatchlist');
    expect(ids({ eventScope: 'active-events' })).toContain('leaveEvent');
    expect(ids({ eventScope: 'active-events', pendingMemberUserIds: ['alice'] })).not.toContain('leaveEvent');
    expect(ids({ cancelled: true, canCancelForFullRefund: true })).not.toContain('cancelBooking');
  });

  it('falls back to card metadata and suppresses invalid badges', () => {
    const subject = convert.eventSubject({ id: 'trip', ownerId: 'host', menuBadgeCount: Number.NaN }, null);
    expect(subject).toMatchObject({ ownerUserId: 'host', status: null, acceptedMemberUserIds: [] });
    expect(convert.convert(subject).find(item => item.id === 'view')?.counter).toBeNull();
    expect(convert.eventSubject({ id: 'trip' }, null)).toMatchObject({ ownerUserId: null, activity: 0 });
    expect(convert.eventSubject({ id: 'trip', status: 'A', ownerUserId: 'alice' }, null))
      .toMatchObject({ ownerUserId: 'alice', status: 'A' });
  });

  it('maps shared actions and tone fallbacks to menu palettes', () => {
    expect(convert.actionPalette('addWatchlist', 'positive')).toBe('blue');
    for (const [tone, palette] of [
      ['positive', 'green'], ['accent', 'blue'], ['warning', 'gold'], ['share', 'teal'],
      ['review', 'orange'], ['destructive', 'danger']
    ] as const) {
      expect(convert.actionPalette('custom', tone)).toBe(palette);
    }
  });
});
