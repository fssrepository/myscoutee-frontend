import { describe, expect, it } from 'vitest';

import type { EventTournamentGroupsStateDTO } from '../../../core/contracts/events/event.interface';
import { EventTournamentGroupsPopupConverter } from './event-tournament-groups-popup.converter';

describe('EventTournamentGroupsPopupConverter metrics', () => {
  const converter = EventTournamentGroupsPopupConverter;

  it('gives empty stages and rounds distinct labels before the first snapshot', () => {
    const input = { state: null, selectedStageId: null, openGroupIds: [] };
    expect(new EventTournamentGroupsPopupConverter().convert(input)).toMatchObject({
      title: 'groups.title', subtitle: 'event.tournament.groups.title', selectedStage: null,
      stageTrigger: { label: 'Stage', palette: 'blue', counter: null }, stageItems: [],
      accordion: { items: [], emptyTitle: 'No tournament stage', emptyDescription: 'event.tournament.stage.select.description' }
    });
    expect(converter.convert({ ...input, mode: 'Mingle' })).toMatchObject({
      title: 'mingle.tables', subtitle: 'Mingle tables',
      stageTrigger: { label: 'event.editor.mingle.round', palette: 'pink' },
      accordion: { emptyTitle: 'No Mingle round', emptyDescription: 'event.mingle.round.select.description' }
    });
    const state = { ...tournamentState(), title: '  ', stages: [], subtitle: '  Waiting  ' };
    expect(converter.convert({ ...input, state }).subtitle).toBe('Waiting');
    expect(converter.groupPendingTotal(null)).toBe(0);
  });

  it('falls back to the first stage and separates manager and guest actions', () => {
    const state = tournamentState();
    const stage = state.stages[0];
    stage.leaderboardType = 'Fifa';
    const group = stage.groups[0];
    group.name = '';
    group.membersAccepted = 1;
    group.capacityMin = 2;
    group.capacityMax = 0;
    const input = { state, selectedStageId: 'stale', openGroupIds: [' ' + group.id + ' '] };
    const model = converter.convert(input);
    expect(model.selectedStage).toBe(stage);
    expect(model.stageItems[0].active).toBe(true);
    const item = model.accordion.items[0];
    expect(item).toMatchObject({ title: 'Group A', subtitle: '1 member · 4 pending', open: true });
    expect(item.badges?.[0].title).toBe('Capacity 2 - 2');
    expect(item.actionMenu?.model?.groups?.[0].items?.[0]).toMatchObject({
      id: 'add-entry', label: 'event.tournament.match.add.action', icon: 'add_circle'
    });
    const guest = converter.convert({ ...input, mode: 'Mingle', state: { ...state, canManage: false } });
    const table = guest.accordion.items[0];
    expect(table.title).toBe('Table 1');
    expect(table.actionMenu?.model?.groups?.map(menu => menu.id)).toEqual(['members']);
    expect(table.actionMenu?.model?.groups?.[0].items?.[0].icon).toBe('groups');
    const empty = converter.groupAccordionItem(stage, { ...group, membersAccepted: 0 }, 1, false, false, 'Tournament');
    expect(empty.subtitle).toContain('0 members');
  });

  it('keeps the first duplicate identity and updates only the selected stage and group', () => {
    const state = tournamentState();
    const stage = state.stages[0];
    const group = stage.groups[0];
    group.memberOwnerId = ' team ';
    stage.groups.push({ ...group, name: 'Repeated' });
    const other = { ...stage, subEventId: 'stage-2', groups: [] };
    state.stages.push(other);
    expect(converter.groupPosition(stage, group.id)).toBe(0);
    expect(converter.groupPosition(stage, 'removed')).toBe(-1);
    expect(converter.memberGroup(stage, 'team', 'owner:')).toBe(group);
    expect(converter.memberGroup(stage, 'owner:removed', 'owner:')).toBeUndefined();
    expect(converter.memberGroup(stage, 'absent', 'owner:')).toBeUndefined();
    const patch = () => ({ membersPending: 5 });
    expect(converter.updateGroupMetrics(null, 'stage-1', group.id, patch)).toBeNull();
    expect(converter.updateGroupMetrics(state, 'old', group.id, patch)).toBe(state);
    const next = converter.updateGroupMetrics(state, 'stage-1', group.id, patch)!;
    expect(next.stages[0].groups[1]).toBe(stage.groups[1]);
    expect(next.stages[1]).toBe(other);
    expect(converter.stagePendingTotal(next.stages[0])).toBe(12);
    expect(converter.stagePendingTotal(stage)).toBe(8);
    expect(converter.stagePendingTotal(next.stages[0], 'Mingle')).toBe(6);
  });

  it('ignores incomplete resource changes and applies a capacity-only adjustment', () => {
    const state = tournamentState();
    const id = state.stages[0].groups[0].id;
    const delta = { pending: 1 };
    expect(converter.withResourceMetricDeltas(null, 'stage-1', id, 'Transport', delta)).toBeNull();
    expect(converter.withResourceMetricDeltas(state, undefined, id, 'Transport', delta)).toBe(state);
    expect(converter.withResourceMetricDeltas(state, 'stage-1', null, 'Transport', delta)).toBe(state);
    expect(converter.withResourceMetricDeltas(state, ' ', id, 'Transport', delta)).toBe(state);
    expect(converter.withResourceMetricDeltas(state, 'stage-1', '', 'Transport', delta)).toBe(state);
    expect(converter.withResourceMetricDeltas(state, 'stage-1', id, 'Transport', {})).toBe(state);
    const next = converter.withResourceMetricDeltas(state, ' stage-1 ', id, 'Transport', { capacityMin: 2 });
    expect(next?.stages[0].groups[0].resourceMetricsByType['Transport']).toEqual({
      accepted: 2, pending: 3, capacityMin: 2, capacityMax: 5
    });
  });

  it('cycles the palette and falls back safely for invalid numbers', () => {
    expect(converter.stagePalette(0)).toBe('blue');
    expect(converter.stagePalette(8)).toBe('green');
    expect(converter.stagePalette(Infinity)).toBe('blue');
    expect(converter.groupPalette(6)).toBe('mint');
    expect(converter.groupPalette(Infinity)).toBe('amber');
  });

  it('aggregates group pending changes into stage, accordion trigger, and menu counters', () => {
    const model = EventTournamentGroupsPopupConverter.convert({
      state: tournamentState(),
      selectedStageId: 'stage-1',
      openGroupIds: []
    });
    const group = model.accordion.items[0];
    const actionGroups = group?.actionMenu?.model?.groups ?? [];
    const menuItems = actionGroups.flatMap(node => node.items ?? []);

    expect(model.stageTrigger.counter).toEqual({
      value: 4,
      max: 99,
      ariaLabel: '4 pending changes'
    });
    expect(model.stageItems[0]?.counter).toEqual({
      value: 4,
      max: 99,
      ariaLabel: '4 pending changes'
    });
    expect(model.stageItems[0]?.counterTone).toBe('alert');
    expect(group?.subtitle).toBe('2 members · 4 pending');
    expect(group?.badges?.map(badge => badge.label)).toEqual(['2 / 0 - 5']);
    expect(group?.actionMenu?.trigger?.counter).toEqual({
      value: 4,
      max: 99,
      ariaLabel: '4 pending changes'
    });
    expect(menuItems.find(item => item.id === 'members')?.counter).toEqual({
      value: 1,
      max: 99,
      ariaLabel: '1 pending'
    });
    expect(menuItems.find(item => item.id === 'transport')?.counter).toEqual({
      value: 3,
      max: 99,
      ariaLabel: '3 pending'
    });
    expect(menuItems.find(item => item.id === 'members')?.counterTone).toBe('alert');
    expect(menuItems.find(item => item.id === 'transport')?.counterTone).toBe('alert');
  });

  it('uses the Mingle pink palette for the round selector and its menu items', () => {
    const model = EventTournamentGroupsPopupConverter.convert({
      state: tournamentState(),
      mode: 'Mingle',
      selectedStageId: 'stage-1',
      openGroupIds: []
    });

    expect(model.stageTrigger.palette).toBe('pink');
    expect(model.stageItems.every(item => item.palette === 'pink')).toBe(true);
  });

  it('applies a scoped resource-member delta only to the matching group and resource type', () => {
    const state = tournamentState();
    const next = EventTournamentGroupsPopupConverter.withResourcePendingDelta(
      state,
      'stage-1',
      'stage-1:group:1',
      'Transport',
      1
    );

    expect(next).not.toBe(state);
    expect(next?.stages[0]?.groups[0]?.resourceMetricsByType?.['Transport']).toEqual({
      accepted: 2,
      pending: 4,
      capacityMin: 0,
      capacityMax: 5
    });
    expect(EventTournamentGroupsPopupConverter.stagePendingTotal(next?.stages[0])).toBe(5);
  });

  it('removes accepted, pending and capacity metrics from the matching menu scope together', () => {
    const state = tournamentState();
    const next = EventTournamentGroupsPopupConverter.withResourceMetricDeltas(
      state,
      'stage-1',
      'stage-1:group:1',
      'Transport',
      { accepted: -2, pending: -3, capacityMin: 0, capacityMax: -5 }
    );

    expect(next?.stages[0]?.groups[0]?.resourceMetricsByType?.['Transport']).toEqual({
      accepted: 0,
      pending: 0,
      capacityMin: 0,
      capacityMax: 0
    });
    expect(EventTournamentGroupsPopupConverter.stagePendingTotal(next?.stages[0])).toBe(1);
  });

  it('ignores a scoped resource-member delta for another group', () => {
    const state = tournamentState();

    expect(EventTournamentGroupsPopupConverter.withResourcePendingDelta(
      state,
      'stage-1',
      'another-group',
      'Transport',
      1
    )).toBe(state);
  });

  it('does not synthesize a zero-capacity resource metric from a delta alone', () => {
    const state = tournamentState();
    state.stages[0]!.groups[0]!.resourceMetricsByType = {};

    expect(EventTournamentGroupsPopupConverter.withResourcePendingDelta(
      state,
      'stage-1',
      'stage-1:group:1',
      'Transport',
      -1
    )).toBe(state);
    expect(state.stages[0]?.groups[0]?.resourceMetricsByType?.['Transport']).toBeUndefined();
  });

  it('creates the resource metric when the first assignment arrives as deltas', () => {
    const state = tournamentState();
    state.stages[0]!.groups[0]!.resourceMetricsByType = {};

    const next = EventTournamentGroupsPopupConverter.withResourceMetricDeltas(
      state,
      'stage-1',
      'stage-1:group:1',
      'Transport',
      { accepted: 0, pending: 1, capacityMin: 0, capacityMax: 4 }
    );

    expect(next?.stages[0]?.groups[0]?.resourceMetricsByType?.['Transport']).toEqual({
      accepted: 0,
      pending: 1,
      capacityMin: 0,
      capacityMax: 4
    });
  });
});

function tournamentState(): EventTournamentGroupsStateDTO {
  return {
    eventId: 'event-1',
    title: 'Seattle Wildflower Meetup',
    subtitle: '',
    canManage: true,
    stages: [{
      subEventId: 'stage-1',
      title: 'Kickoff',
      description: '',
      location: '',
      startAt: '2026-07-23T13:30:00Z',
      endAt: '2026-07-23T14:15:00Z',
      stageNumber: 1,
      stageStatus: 'SR',
      leaderboardType: 'Score',
      advancePerGroup: 1,
      groups: [{
        id: 'stage-1:group:1',
        name: 'Group A',
        source: 'generated',
        capacityMin: 0,
        capacityMax: 5,
        membersAccepted: 2,
        membersPending: 1,
        resourceMetricsByType: {
          Transport: {
            accepted: 2,
            pending: 3,
            capacityMin: 0,
            capacityMax: 5
          }
        }
      }]
    }]
  };
}
