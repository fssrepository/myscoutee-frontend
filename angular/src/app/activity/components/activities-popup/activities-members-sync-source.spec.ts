import { signal } from '@angular/core';
import { describe, expect, it, vi } from 'vitest';

import type { ActivityEventDTO } from '../../../shared/core/contracts/common/activity.interface';
import type { InfoCardData } from '@fssrepository/myscoutee-components';

import { ActivitiesPopupComponent } from './activities-popup.component';

describe('Activity calendar uses stored Event intervals', () => {
  function component(interval?: {startIso: string; endIso: string}) {
    return Object.assign(Object.create(ActivitiesPopupComponent.prototype), {
      activitiesPrimaryFilter: () => 'events', activityDateTimeRangeById: interval ? {'event-a': interval} : {}
    });
  }
  it.each(['week', 'month'])('uses the full duration on the first %s page before receiving syncs', view => {
    const popup = Object.assign(component(), {
      userProfileStore: { activeUserProfile: signal({ id: 'casey' }) },
      activitiesEventScope: () => 'all',
      i18nService: { translateParams: (key: string) => key }
    });
    const first = activityEvent({ endAtIso: '2026-09-21T18:37:00Z' });
    const second = activityEvent({ id: 'event-b', endAtIso: '2026-09-22T00:10:00Z' });
    const query = { view, filters: { primaryFilter: 'events', eventScopeFilter: 'all' } };
    const cards = popup.convertActivitySmartListItems([first, second], query);
    expect(cards.map((card: InfoCardData) => popup.activityCalendarDateRange(card))).toEqual([
      { start: new Date(first.startAtIso), end: new Date(first.endAtIso!) },
      { start: new Date(second.startAtIso), end: new Date(second.endAtIso!) }
    ]);
  });

  it('keeps the refreshed card interval even when an older interval was cached', () => {
    const popup = Object.assign(component({ startIso: '2025-01-01T10:00:00Z', endIso: '2025-01-01T11:00:00Z' }), {
      userProfileStore: { activeUserProfile: signal({ id: 'casey' }) },
      activitiesEventScope: () => 'all',
      i18nService: { translateParams: (key: string) => key }
    });
    const event = activityEvent({ endAtIso: '2026-09-21T18:55:00Z' });
    const card = popup.convertActivitySmartListItem(event, { view: 'month' });
    expect(popup.activityCalendarDateRange(card)).toEqual({
      start: new Date(event.startAtIso), end: new Date(event.endAtIso!)
    });
  });

  it('uses the supplied duration exactly', () => {
    const interval = {startIso: '2099-03-10T12:00:00Z', endIso: '2099-03-10T12:37:00Z'};
    expect(component(interval).activityCalendarDateRange({id: 'event-a'})).toEqual({
      start: new Date(interval.startIso), end: new Date(interval.endIso)
    });
  });
  it.each([undefined,
    {startIso: '2099-03-10T12:00:00Z', endIso: ''},
    {startIso: '2099-03-10T12:00:00Z', endIso: '2099-03-10T11:00:00Z'},
    {startIso: 'invalid', endIso: '2099-03-10T12:00:00Z'}
  ])('does not manufacture a calendar interval from the card timestamp', interval => {
    expect(component(interval).activityCalendarDateRange({id: 'event-a', dateIso: '2099-03-10T12:00:00Z'})).toBeNull();
  });
});

describe('ActivitiesPopupComponent member sync source', () => {
  const row = {
    id: 'event-a',
    smartListKey: 'hosting:event-a',
    mediaEnd: {
      variant: 'badge',
      label: '2 / 3',
      interactive: true,
      pendingCount: 1
    }
  } as InfoCardData;
  const source = activityEvent({
    id: row.id,
    acceptedMembers: 2,
    pendingMembers: 1,
    capacityTotal: 3,
    capacityMax: 3,
    acceptedMemberUserIds: ['casey', 'nova'],
    pendingMemberUserIds: ['riley'],
    invitedMemberUserIds: ['riley'],
    pendingRequestMemberUserIds: []
  });

  it('resolves a server-backed event from the Smart List source when the event cache misses', () => {
    const component = Object.create(ActivitiesPopupComponent.prototype) as any;
    const peekKnownItemById = vi.fn(() => null);
    component.activitiesSmartList = {
      sourceItemSnapshot: vi.fn(() => source),
      sourceItemsSnapshot: vi.fn(() => [source])
    };
    component.eventsService = { peekKnownItemById };

    expect(component.activityEventDTOForRow(row)).toBe(source);
    expect(peekKnownItemById).not.toHaveBeenCalled();
  });

  it('patches the converted row from that source and preserves its known capacity', () => {
    const component = Object.create(ActivitiesPopupComponent.prototype) as any;
    const patchConvertedVisibleItem = vi.fn(() => true);
    component.activitiesSmartList = {
      sourceItemSnapshot: vi.fn(() => source),
      sourceItemsSnapshot: vi.fn(() => [source]),
      patchConvertedVisibleItem,
      patchVisibleItem: vi.fn()
    };
    component.eventsService = { peekKnownItemById: vi.fn(() => null) };
    component.activitiesStore = { clearActivityEventSave: vi.fn() };
    component.activityCapacityById = {};
    component.activityPendingMembersById = {};
    component.activitiesEventCardRevision = signal(0);
    component.eventRevisions = new Map();

    component.applyActivityMembersSyncState({
      updatedMs: 1,
      id: row.id,
      acceptedMembers: 2,
      pendingMembers: 0,
      capacityTotal: 2
    });

    expect(component.activityCapacityById[row.id]).toBe('2 / 3');
    expect(component.activityPendingMembersById[row.id]).toBe(0);
    expect(patchConvertedVisibleItem).toHaveBeenCalledWith(
      expect.objectContaining({
        id: row.id,
        acceptedMembers: 2,
        pendingMembers: 0,
        capacityTotal: 3
      }),
      expect.objectContaining({ predicate: expect.any(Function) })
    );
  });
});

function activityEvent(overrides: Partial<ActivityEventDTO>): ActivityEventDTO {
  return {
    id: 'event-a',
    userId: 'casey',
    type: 'hosting',
    adminIds: ['casey'],
    title: 'Event A',
    subtitle: '',
    timeframe: '',
    inviter: null,
    activity: 0,
    creatorUserId: 'casey',
    creatorName: 'Casey',
    creatorInitials: 'CA',
    creatorCity: 'Seattle',
    visibility: 'Public',
    startAtIso: '2026-09-21T18:00:00Z',
    endAtIso: '2026-09-21T21:00:00Z',
    distanceKm: 0,
    imageUrl: '',
    location: 'Seattle',
    capacityTotal: 0,
    acceptedMembers: 0,
    pendingMembers: 0,
    boost: 0,
    ...overrides
  };
}
