import { describe, expect, it } from 'vitest';

import type { ActivityEventDTO } from '../../../core/contracts/common/activity.interface';
import { ActivityEventInfoCardConverter } from './activity-event-info-card.converter';

describe('ActivityEventInfoCardConverter activity badge', () => {
  it.each([
    [{status: 'A', cancelled: true}, 'orange'],
    [{status: 'UR'}, 'review'], [{status: 'B'}, 'blocked'], [{status: 'T'}, 'deleted'],
    [{status: 'I'}, 'inactive'], [{status: 'A', moderationStatus: 'under-review'}, 'teal'],
    [{status: 'A', moderationStatus: 'rejected'}, 'purple'], [{status: 'A', moderationStatus: 'blocked'}, 'danger'],
    [{status: 'A', full: true}, 'full']
  ] as const)('calendar respects the displayed status badge %j', (state, tone) => {
    const card = ActivityEventInfoCardConverter.convert({id: 'event', title: 'Event', ...state} as ActivityEventDTO);
    const key = ActivityEventInfoCardConverter.calendarColorKey(card);
    expect(ActivityEventInfoCardConverter.calendarColors[key!]).toEqual({badgeTone: tone});
    expect(card.mediaEnd?.tone).toBe(tone);
  });
  it('keeps configured draft colors and allows the existing random fallback when no palette applies', () => {
    const card = ActivityEventInfoCardConverter.convert({id: 'event', title: 'Event', status: 'DR'} as ActivityEventDTO);
    expect(ActivityEventInfoCardConverter.calendarColorKey(card)).toBe('draft');
    expect(ActivityEventInfoCardConverter.calendarColorKey({id: 'unknown', title: 'Unknown', surfaceTone: 'default'})).toBeNull();
  });
  it('projects pending event activity onto the three-dot menu badge', () => {
    const card = ActivityEventInfoCardConverter.convert({
      id: 'event-1',
      title: 'Seattle Wildflower Meetup',
      activity: 3
    } as ActivityEventDTO);

    expect(card.menuBadgeCount).toBe(3);
  });

  it('keeps pending members on the dedicated media badge instead of the menu badge', () => {
    const card = ActivityEventInfoCardConverter.convert({
      id: 'event-1',
      title: 'Seattle Wildflower Meetup',
      activity: 0,
      pendingMembers: 2
    } as ActivityEventDTO);

    expect(card.menuBadgeCount).toBe(0);
    expect(card.mediaEnd?.pendingCount).toBe(2);
  });

  it('uses the existing light monogram badge for the organizer profile', () => {
    const card = ActivityEventInfoCardConverter.convert({
      id: 'event-1',
      title: 'Seattle Wildflower Meetup',
      creatorUserId: 'organizer-1',
      creatorName: 'Kai Morgan',
      creatorInitials: 'KM',
      creatorAvatarUrl: '/media/kai.webp'
    } as ActivityEventDTO);

    expect(card.mediaStart).toMatchObject({
      variant: 'badge',
      layout: 'avatar-metric',
      tone: 'cool',
      leadingAccessory: { label: 'KM' },
      interactive: true
    });
    expect(card.mediaStart?.imageUrl).toBeUndefined();
    expect(card.mediaStart?.detailIcon).toBeUndefined();
    expect(card.mediaStart?.detailLabel).toBeUndefined();
  });

  it.each(['DR', 'A'] as const)('keeps the Multislot badge in %s status', status => {
    const card = ActivityEventInfoCardConverter.convert({
      id: 'event-1',
      title: 'Weekly Tournament',
      status,
      slotsEnabled: true,
      eventType: 'main',
      acceptedMembers: 2,
      capacityTotal: 8
    } as ActivityEventDTO);

    expect(card.mediaEnd?.label).toBe('Multislot');
  });

  it('renders a random room as a system-owned event rather than a user-owned event', () => {
    const card = ActivityEventInfoCardConverter.convert({
      id: 'random-room:event-1:stage-1:room-1',
      title: 'Random Room R1',
      eventType: 'random-room',
      creatorName: 'MyScoutee System',
      creatorAvatarUrl: '/unexpected-user-avatar.webp',
      imageUrl: '/media/public?key=images/system/random-room-default.webp',
      status: 'A'
    } as ActivityEventDTO);

    expect(card.surfaceTone).toBe('system');
    expect(card.leadingIcon?.icon).toBe('auto_awesome');
    expect(card.mediaStart).toMatchObject({
      variant: 'badge',
      icon: 'auto_awesome',
      label: '',
      interactive: false
    });
  });

  it('uses the same clickable organizer monogram over the tournament card image', () => {
    const imageUrl = '/media/public?key=images/system/tournament-room/v1/large.webp';
    const card = ActivityEventInfoCardConverter.convert({
      id: 'random-room:event-1:stage-1:room-1',
      title: 'Tournament Group R1',
      eventType: 'tournament-room',
      creatorUserId: '',
      organizerUserId: 'casey',
      creatorName: 'Casey Bridge',
      creatorInitials: 'CB',
      creatorAvatarUrl: '/media/casey.webp',
      imageUrl,
      status: 'A'
    } as ActivityEventDTO);

    expect(card.imageUrl).toBe(imageUrl);
    expect(card.ownerUserId).toBe('casey');
    expect(card.surfaceTone).toBe('system');
    expect(card.leadingIcon?.icon).toBe('emoji_events');
    expect(card.mediaStart).toMatchObject({
      variant: 'badge',
      layout: 'avatar-metric',
      leadingAccessory: { label: 'CB' },
      interactive: true
    });
  });

  it('renders the persisted tournament stage as a separate card row', () => {
    const card = ActivityEventInfoCardConverter.convert({
      id: 'event-1',
      title: 'Tournament',
      startAtIso: '2026-08-16T12:00:00Z',
      endAtIso: '2026-08-16T18:00:00Z',
      currentStage: {
        id: 'final',
        name: 'Final',
        stageNumber: 2,
        totalStages: 2,
        status: 'A'
      }
    } as ActivityEventDTO, {
      translateParams: (_key, values) => `Current stage: ${values['stage']} · ${values['current']}/${values['total']}`
    });

    expect(card.metaRows?.[0]).toBe('Current stage: Final · 2/2');
  });
});

describe('activity event card state', () => {
  function card(config: Partial<ActivityEventDTO>, trashView = false) {
    return ActivityEventInfoCardConverter.convert({
      id: 'trip', title: 'Weekend', type: 'events', acceptedMembers: 2, capacityTotal: 8,
      startAtIso: '2030-07-12T12:00:00Z', endAtIso: '2030-07-12T16:30:00Z', ...config
    } as ActivityEventDTO, { activeUserId: 'alice', trashView });
  }

  it.each([
    ['payment', 'event.member.payment.pending'],
    ['approval', 'waiting.for.approval'],
    ['waitlist', 'waiting.list']
  ] as const)('shows the pending reason for %s', (pendingReason, label) => {
    const row = card({ pendingReason });
    expect(row.footerChips).toEqual([{ label }]);
    expect(row.surfaceTone).toBe('pending');
    expect(row.leadingIcon?.icon).toBe('pending_actions');
  });

  it('distinguishes invitations, published cards and events from other organizers', () => {
    const invited = card({ invitedMemberUserIds: ['bob', ' alice '], type: 'invitations', subtitle: 'Private' });
    expect(invited).toMatchObject({ description: null, surfaceTone: 'pending', smartListKey: 'invitations:trip',
      mediaEnd: { tone: 'invitation' }, leadingIcon: { icon: 'mail' } });
    expect(card({ creatorUserId: 'alice', visibility: 'Friends only' })).toMatchObject({
      surfaceTone: 'published', leadingIcon: { icon: 'groups' }
    });
    expect(card({ creatorUserId: 'bob', visibility: 'Public' })).toMatchObject({
      surfaceTone: 'series', leadingIcon: { icon: 'public' }
    });
    expect(card({ pendingRequestMemberUserIds: ['alice'] }).surfaceTone).toBe('pending');
  });

  it.each([
    [{ type: 'invitations' }, 'trash.invitation'],
    [{ type: 'hosting', statusBeforeSuppression: 'DR' }, 'trash.draft'],
    [{ type: 'hosting', statusBeforeSuppression: 'A' }, 'trash.own.event'],
    [{ pendingReason: 'approval' }, 'trash.pending.event'],
    [{ acceptedMemberUserIds: ['alice'] }, 'trash.joined.event'],
    [{}, 'trash.event']
  ] satisfies [Partial<ActivityEventDTO>, string][])('selects the appropriate restoration label for %j', (state, label) => {
    const row = card({ status: 'T', ...state }, true);
    expect(row).toMatchObject({ surfaceTone: 'deleted', hasMenuOptions: true,
      mediaEnd: { label, tone: 'deleted', interactive: false } });
  });

  it('keeps list order and shows only available location details', () => {
    const event = { title: 'Weekend', timeframe: 'Saturday' };
    const rows = ActivityEventInfoCardConverter.convertList([
      { ...event, id: 'nearby', location: ' Hall ', distanceKm: 0 },
      { ...event, id: 'away', distanceKm: 1.5 },
      { ...event, id: 'city', creatorCity: 'Bratislava', distanceKm: Number.NaN },
      { ...event, id: 'online' }
    ] as ActivityEventDTO[]);
    expect(rows.map(row => [row.id, row.metaRows])).toEqual([
      ['nearby', ['Saturday', 'Hall · 0 km']],
      ['away', ['Saturday', '1.5 km']],
      ['city', ['Saturday', 'Bratislava']],
      ['online', ['Saturday']]
    ]);
  });

  it('skips missing invitation ids and compares trimmed viewer ids', () => {
    const row = ActivityEventInfoCardConverter.convert({
      id: 'trip', title: 'Weekend', invitedMemberUserIds: [null, ' alice ']
    } as ActivityEventDTO, { activeUserId: ' alice ' });
    expect(row.mediaEnd?.tone).toBe('invitation');
  });

  it('distinguishes deletion, cancellation and pending refunds', () => {
    expect(card({ status: 'D' })).toMatchObject({ surfaceTone: 'deleted', mediaEnd: { label: 'deleted.user' } });
    expect(card({ cancelled: true, cancellationRefundsPending: true }).mediaEnd).toMatchObject({
      label: 'event.cancellation.processing', interactive: false
    });
    expect(card({ status: 'B', moderationStatus: 'blocked', creatorUserId: 'alice' })).toMatchObject({
      surfaceTone: 'published', mediaEnd: { tone: 'danger' }
    });
  });

  it('uses the specific slot capacity and a stage fallback without translation', () => {
    const first = card({ slotsEnabled: true, eventType: 'slot', subtitle: 'Morning',
      currentStage: { id: 'start', name: 'Start', stageNumber: 0, totalStages: 0, status: 'A' } });
    expect(first.description).toBe('Slot occurrence · Morning');
    expect(first.mediaEnd?.label).toBe('2 / 8');
    expect(first.metaRows?.[0]).toBe('Current stage: Start · 1/1');
    expect(card({ eventType: 'slot', subtitle: '' }).description).toBe('Slot occurrence');
  });

  it('prefers synchronized counts to badges and never reports capacity below attendance', () => {
    const row = card({ pendingMembers: 2 });
    expect(ActivityEventInfoCardConverter.toActivityMembersSummary(row)).toEqual({
      ownerId: 'trip', ownerType: 'event', acceptedMembers: 2, capacityTotal: 8, pendingMembers: 2,
      acceptedMemberUserIds: [], pendingMemberUserIds: []
    });
    expect(ActivityEventInfoCardConverter.toActivityMembersSummary(row, {
      capacityByRowId: { trip: '4 / 3' }, pendingMembersByRowId: { trip: 0 }
    })).toMatchObject({ acceptedMembers: 4, capacityTotal: 4, pendingMembers: 0 });
  });

  it('uses separate numeric capacity for status badges and ignores malformed counts', () => {
    const row = { id: 'trip', title: 'Trip' };
    expect(ActivityEventInfoCardConverter.toActivityMembersSummary(row)).toBeNull();
    for (const label of ['Multislot', '? / 8', '2 / ?']) {
      expect(ActivityEventInfoCardConverter.toActivityMembersSummary(row, {
        capacityByRowId: { trip: label }, capacityTotal: 5
      })).toMatchObject({ acceptedMembers: 0, pendingMembers: 0, capacityTotal: 5 });
    }
    expect(ActivityEventInfoCardConverter.toActivityMembersSummary(row, {
      pendingMembersByRowId: { trip: 3 }
    })).toMatchObject({ acceptedMembers: 0, pendingMembers: 3, capacityTotal: 0 });
  });
});
