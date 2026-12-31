import { describe, expect, it } from 'vitest';

import type { SubEventDTO } from '../../../core/contracts/events/event.interface';
import { EventSubeventRuntimeMenuConverter } from './event-subevent-runtime-menu.converter';

describe('EventSubeventRuntimeMenuConverter casual members', () => {
  it('shows member management and its pending badge only for optional subevents', () => {
    const optional = subEvent({ optional: true, membersPending: 2 });
    const mandatory = subEvent({ optional: false, membersPending: 2 });

    expect(EventSubeventRuntimeMenuConverter.convert(optional).map(item => item.id)).toContain('members');
    expect(EventSubeventRuntimeMenuConverter.runtimeBadgeCount(optional)).toBe(5);

    expect(EventSubeventRuntimeMenuConverter.convert(mandatory).map(item => item.id)).not.toContain('members');
    expect(EventSubeventRuntimeMenuConverter.runtimeBadgeCount(mandatory)).toBe(3);
  });

  it('shows the persisted transport range and its pending red counter before opening resources', () => {
    const optional = subEvent({
      carsAccepted: 2,
      carsPending: 2,
      carsCapacityMin: 0,
      carsCapacityMax: 24,
      accommodationPending: 0,
      suppliesPending: 0
    });

    const transport = EventSubeventRuntimeMenuConverter.convert(optional)
      .find(item => item.id === 'transport');

    expect(transport?.description).toBe('2 / 0 - 24');
    expect(transport?.counter).toEqual({ value: 2, max: 99 });
  });

  it('bubbles pending changes inside tournament groups instead of the group count', () => {
    const stage = subEvent({
      optional: false,
      groupsCount: 4,
      groupsPending: 3,
      membersPending: 45
    });

    expect(EventSubeventRuntimeMenuConverter.runtimeBadgeCount(stage, {
      mode: 'Tournament'
    })).toBe(3);

    expect(EventSubeventRuntimeMenuConverter.convert(stage, {
      mode: 'Tournament'
    }).find(item => item.id === 'groups')?.counter).toEqual({ value: 3, max: 99 });
  });
});

function subEvent(overrides: Partial<SubEventDTO>): SubEventDTO {
  return {
    id: 'subevent-1',
    name: 'Kickoff',
    description: '',
    startAt: '2026-07-23T13:30:00Z',
    endAt: '2026-07-23T14:15:00Z',
    location: 'Seattle',
    optional: true,
    capacityMin: 6,
    capacityMax: 12,
    membersAccepted: 1,
    membersPending: 0,
    carsPending: 1,
    accommodationPending: 1,
    suppliesPending: 1,
    ...overrides
  } as SubEventDTO;
}

it.each([
  ['ROUND', 'mingle-pause'], ['PAUSED', 'mingle-resume'], ['BREAK', 'mingle-next']
])('keeps main-event controls available in round two during %s', (status, action) => {
  const items = EventSubeventRuntimeMenuConverter.convert(subEvent({ runtimeKind: 'MAIN_EVENT' }), {
    event: { id: 'meeting', mode: 'Mingle' }, canManageTournament: true, stageNumber: 1,
    mingleState: { eventId: 'meeting', status, roundNumber: 2, plannedRounds: 3, canManage: true, revision: 4 }
  });
  expect(items.map(item => item.id)).toContain(action);
});

describe('runtime menu state', () => {
  const menu = EventSubeventRuntimeMenuConverter;
  const organizer = { sourceId: 'owner', canManageTournament: true };

  it('keeps the original icons and colors for all four resource actions', () => {
    expect(menu.convert(subEvent({})).filter(entry => entry.icon)
      .map(entry => [entry.id, entry.icon, entry.palette])).toEqual([
        ['members', 'groups', 'blue'], ['transport', 'directions_car', 'sky'],
        ['accommodation', 'apartment', 'green'], ['supplies', 'inventory_2', 'brown']
      ]);
  });

  it.each([
    ['S', 0, 'resume-tournament', 'A'], ['S', Date.UTC(2027, 0), 'resume-tournament', 'SR'],
    ['SR', 0, 'finalize-stage', 'F'], ['F', 0, 'reopen-scores', 'SR']
  ] as const)('maps %s at %s to %s and %s', (stageStatus, nowMs, action, nextStatus) => {
    const items = menu.convert(subEvent({ stageStatus, name: '', id: '' }), { ...organizer, nowMs });
    expect(items[0]).toMatchObject({ id: action, context: { nextStatus, subEventId: null } });
  });

  it('disables timed actions for an undated tournament with missing status and metadata', () => {
    const items = menu.convert(subEvent({
      name: undefined, id: undefined, startAt: undefined, endAt: undefined
    }), { ...organizer, mode: 'Tournament' });
    expect(items.map(entry => entry.id)).toEqual(['groups']);
  });

  it('shows only the group counter outside the manageable round', () => {
    const item = subEvent({ groupsPending: 2 });
    expect(menu.convert(item, { mode: 'Mingle' })).toMatchObject([{ id: 'groups', counter: { value: 2 } }]);
    const options = { ...organizer, mode: 'Mingle' as const, stageNumber: 3 };
    expect(menu.convert(item, options)).toMatchObject([{ id: 'groups' }]);
    const state = { eventId: 'owner', roundNumber: 1, plannedRounds: 4, status: 'ROUND' as const, canManage: true };
    expect(menu.convert(item, { ...options, mingleState: state })).toMatchObject([{ id: 'groups' }]);
    expect(menu.convert(item, { ...options, stageNumber: 1, mingleState: { ...state, canManage: false } }))
      .toMatchObject([{ id: 'groups' }]);
  });

  it.each([
    ['ROUND', 1, 'mingle-pause'], ['PAUSED', 1, 'mingle-resume'], ['BREAK', 2, 'mingle-next'],
    ['COMPLETED', 2, 'mingle-start']
  ] as const)('maps the %s round to %s with an optional revision', (status, stageNumber, action) => {
    const items = menu.convert(subEvent({}), {
      ...organizer, parentEventId: 'parent', mode: 'Mingle', stageNumber,
      mingleState: { eventId: 'parent', status, roundNumber: 1, plannedRounds: 2, canManage: true }
    });
    expect(items[0]).toMatchObject({ id: action, context: { expectedRevision: 0, parentEventId: 'parent' } });
  });
});
