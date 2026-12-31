import { signal } from '@angular/core';
import { By } from '@angular/platform-browser';
import { EventSubeventGroupFormPopupComponent } from '../event-subevent-group-form-popup/event-subevent-group-form-popup.component';
import { ComponentFixtureAutoDetect, TestBed } from '@angular/core/testing';
import { DialogStore, UI_TRANSLATIONS } from '@fssrepository/myscoutee-components';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import { ActivityResourcesService, EventsService } from '../../../shared/core';
import type { EventTournamentGroupDTO, SubEventLeaderboardState } from '../../../shared/core/contracts/events/event.interface';
import { POPUP_ADAPTERS } from '../../../shared/ui/context/popup-adapter-loaders';
import { ActivitiesPopupStore } from '../../../shared/ui/context/stores/activity/activities-popup.store';
import { ActivityStore } from '../../../shared/ui/context/stores/activity/activity.store';
import { MemberMenuStore } from '../../../shared/ui/context/stores/app/member-menu.store';
import { EventSubeventsPopupStore } from '../../../shared/ui/context/stores/event/event-subevents-popup.store';
import { SubEventResourcePopupStore } from '../../../shared/ui/context/stores/event/sub-event-resource-popup.store';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';
import { EventTournamentGroupsPopupConverter } from '../../../shared/ui/converters/event/event-tournament-groups-popup.converter';
import { EventTournamentGroupsPopupComponent } from './event-tournament-groups-popup.component';

const stage = { subEventId: 'round', title: 'Round', description: '', location: '',
  startAt: '2026-03-04T10:00:00', endAt: '2026-03-04T11:00:00', stageNumber: 1,
  leaderboardType: 'Score', advancePerGroup: 1, groups: [] };
const group = (i: number): EventTournamentGroupDTO => ({
  id: 'group:' + i, memberOwnerId: 'owner-' + i, name: 'Group ' + i,
  source: 'manual', capacityMin: 1, capacityMax: 10, membersAccepted: 2, membersPending: 0,
  resourceMetricsByType: { Transport: { accepted: 0, pending: 0, capacityMin: 0, capacityMax: 5 } }
});

function menuEvent<T>(id: string, context?: T) {
  return { id, context, item: { id, label: id, context }, sourceEvent: new Event('click') };
}

const addGroup = () => menuEvent('add-group', { action: 'add-group' as const });
const groupAction = (action: string, groupId = 'group:0') => menuEvent(action, { action, groupId, stageId: 'round' });

function leaderboard(mode: 'Score' | 'Fifa'): SubEventLeaderboardState {
  const turn = { groupId: 'group:0', stageId: 'round', note: '' };
  const entry = { ...turn, memberId: 'a', createdAtMs: 1 };
  const match = { ...turn, homeMemberId: 'a', awayMemberId: 'b', homeScore: 2, awayScore: 1 };
  const rank = { memberId: 'a', memberName: 'Anna', positionLabel: '1', participantState: 'A' as const };
  return {
    eventId: 'slot', subEventId: 'round', title: 'Board', leaderboardType: mode,
    groups: [{
      groupId: turn.groupId, title: 'Group 0', memberCount: 2, advancePerGroup: 1,
      advancingMemberIds: [' a ', 'former'],
      members: [{ id: 'a', name: 'Anna' }, { id: 'b', name: 'Ben' }],
      scoreEntries: [
        { ...entry, id: 'one', value: -1 }, { ...entry, id: 'two', value: 3, createdAtMs: 3 },
        { ...entry, id: 'three', memberId: 'b', value: 1, createdAtMs: 2 }
      ],
      fifaMatches: [
        { ...match, id: 'one', createdAtMs: 2 },
        { ...match, id: 'two', createdAtMs: 3, homeMemberId: 'former', awayMemberId: 'a' },
        { ...match, id: 'three', createdAtMs: 1, homeMemberId: 'b', awayMemberId: 'former' }
      ],
      scoreRows: [
        { ...rank, total: 2, updates: 2 },
        { ...rank, memberId: 'former', participantState: 'DQ', total: 0, updates: 0 }
      ],
      fifaRows: [{ ...rank, wins: 1, losses: 0, played: 1, draws: 0, points: 3, goalsFor: 2, goalsAgainst: 1, goalDiff: 1 }]
    }]
  };
}

function setup(render = false) {
  const events = {
    queryTournamentStageSnapshot: vi.fn().mockResolvedValue({ groups: [group(0), group(1)], leaderboard: null }),
    querySubEventLeaderboard: vi.fn().mockResolvedValue(null),
    saveTournamentGroup: vi.fn(), deleteTournamentGroup: vi.fn(), upsertSubEventLeaderboardEntry: vi.fn()
  };
  const activity = {
    activityMembersSync: signal<unknown>(null), activityResourceSync: signal<unknown>(null),
    activityResourceMemberDeltaSync: signal<unknown>(null)
  };
  const profile = {
    activeUserProfile: signal<{ id: string } | null>({ id: 'alice' }),
    activeUserId: signal(''), getActiveUserId: vi.fn(() => 'last-user')
  };
  const dialog = { open: vi.fn() };
  const activities = { ensureEventMembersPopupLoaded: vi.fn() };
  const navigation = { requestActivitiesNavigation: vi.fn() };
  const cache = { activeAssetOwnerUserId: vi.fn(() => 'alice'), peekSubEventResourceState: vi.fn() };
  TestBed.configureTestingModule({ providers: [
    { provide: ComponentFixtureAutoDetect, useValue: false },
    { provide: UI_TRANSLATIONS, useExisting: I18nService },
    { provide: I18nService, useValue: { revision: signal(0), translate: (key: string) => key, translateParams: (key: string) => key } },
    { provide: ExplanationGuideService, useValue: { registerContext: () => vi.fn(), popupOpen: () => false } },
    { provide: EventsService, useValue: events },
    { provide: POPUP_ADAPTERS, useValue: {} },
    { provide: ActivityStore, useValue: activity },
    { provide: WorkspaceUserProfileStore, useValue: profile },
    { provide: ActivityResourcesService, useValue: cache },
    { provide: ActivitiesPopupStore, useValue: activities },
    { provide: MemberMenuStore, useValue: navigation },
    { provide: DialogStore, useValue: dialog },
    EventSubeventsPopupStore, SubEventResourcePopupStore
  ] });
  if (!render) {
    TestBed.overrideComponent(EventTournamentGroupsPopupComponent, { set: { imports: [], template: '' } });
  }
  const store = TestBed.inject(EventSubeventsPopupStore);
  const fixture = TestBed.createComponent(EventTournamentGroupsPopupComponent);
  const view = fixture.componentInstance;
  const tick = () => fixture.detectChanges();
  const open = async (overrides = {}) => {
    store.openEventTournamentGroupsPopup({ eventId: 'event', slotId: 'slot', stages: [stage], canManage: true, ...overrides });
    tick();
    await Promise.resolve();
    tick();
  };
  const resources = TestBed.inject(SubEventResourcePopupStore);
  return { store, events, profile, dialog, activity, fixture, view, open, tick, resources, activities, navigation, cache };
}

afterEach(() => {
  TestBed.resetTestingModule();
  vi.restoreAllMocks();
});

describe('Tournament group list', () => {
  it('renders actual SmartList rows and updates the open group without reloading the page', async () => {
    const { view, open, fixture, tick, events } = setup(true);
    await open();
    await fixture.whenStable();
    tick();
    await vi.waitFor(() => {
      tick();
      expect(view['groupsList']?.itemsSnapshot().length).toBe(2);
      expect(fixture.nativeElement.textContent).toContain('Group 0');
    });
    const list = view['groupsList']!;
    const original = list.itemsSnapshot();
    const item = original[0].accordion.items[0];
    view['onAccordionToggle']({ item, id: item.id, open: true } as Parameters<typeof view['onAccordionToggle']>[0]);
    tick();
    expect(view['expandedGroup']()?.itemId).toBe('group:0');
    expect(list.itemsSnapshot()[0].accordion.items[0].open).toBe(true);
    expect(list.itemsSnapshot()[1]).toBe(original[1]);
    expect(events.queryTournamentStageSnapshot).toHaveBeenCalledOnce();
  });

  it('projects only the requested page, then updates a single row by its member owner', async () => {
    const { open, view, events, store, activity, tick } = setup();
    events.queryTournamentStageSnapshot.mockResolvedValueOnce({
      groups: Array.from({ length: 300 }, (_, i) => group(i)), leaderboard: null
    });
    const project = vi.spyOn(EventTournamentGroupsPopupConverter, 'groupAccordionItem');
    await open();
    expect(project).not.toHaveBeenCalled();
    const query = { page: 29, pageSize: 10 } as Parameters<typeof view['loadGroupsPage']>[0];
    let page: any;
    view['loadGroupsPage'](query).subscribe(value => { page = value; });
    expect(page.total).toBe(300);
    expect(page.items[9].id).toBe('group:299');
    expect(project).toHaveBeenCalledTimes(10);
    const previous = view['state']()!.stages[0].groups;
    const visited = vi.fn(() => 'group:0');
    Object.defineProperty(previous[0], 'id', { get: visited });
    const patch = vi.fn((_key, update) => { page.items[9] = update(page.items[9]); return true; });
    Object.assign(view, { groupsList: { patchVisibleItemByKey: patch } });
    activity.activityMembersSync.set({ id: 'owner-299', acceptedMembers: 4, pendingMembers: 3, updatedMs: 1 });
    tick();
    expect(visited).not.toHaveBeenCalled();
    expect(patch).toHaveBeenCalledExactlyOnceWith('group:299', expect.any(Function));
    expect(project).toHaveBeenCalledTimes(11);
    expect(view['state']()!.stages[0].groups[298]).toBe(previous[298]);
    expect(previous[299].membersPending).toBe(0);
    expect(store.eventTournamentGroupsUpdate()).toMatchObject({
      eventId: 'event', slotId: 'slot', stageId: 'round', groupsCount: 300, groupsPending: 3, groupsPendingDelta: 3
    });
    expect(view['viewModel']().stageTrigger.counter).toMatchObject({ value: 3 });
  });

  it.each(['Tournament', 'Mingle'])('forwards only the actual pending change in %s mode', async mode => {
    const { open, view, store } = setup();
    await open({ mode });
    const delta = { updatedMs: 1, ownerId: 'slot:round:group:1', subEventId: 'round',
      resourceType: 'Transport' as const, assetId: 'car', pendingMemberDelta: 2 };
    const count = mode === 'Mingle' ? 0 : 2;
    view['applyResourceMemberDeltaSync'](delta);
    expect(store.eventTournamentGroupsUpdate()).toMatchObject({ groupsPending: count, groupsPendingDelta: count });
    view['applyResourceMemberDeltaSync']({ ...delta, pendingMemberDelta: -5 });
    expect(store.eventTournamentGroupsUpdate()?.groupsPendingDelta).toBe(count ? -count : 0);
    expect(view['viewModel']().stageTrigger.counter).toBeNull();
    view['applyResourceMemberDeltaSync']({ ...delta, pendingMemberDelta: -1 });
    expect(store.eventTournamentGroupsUpdate()?.groupsPendingDelta).toBe(0);
    view['syncGroupMemberSummaryFromSignal']('slot:round:group:1', 1, 4);
    expect(store.eventTournamentGroupsUpdate()?.groupsPendingDelta).toBe(4);
  });

  it.each(['Score', 'Fifa'])('preserves member identity and rejects a late %s result', async leaderboardType => {
    const { open, view, events } = setup();
    const current = { ...stage, leaderboardType, stageStatus: 'SR' };
    await open({ stages: [current] });
    view['openEntryForm'](current, group(0));
    const [first, second] = view['entryMembers']().members;
    const previous = view['entryMembers']();
    view['onEntryFormFlowChange']({ memberId: second.id, scoreValue: '17', homeMemberId: first.id,
      awayMemberId: first.id, homeScore: 2, awayScore: 0, note: 'Result' });
    expect(view['entryMembers']()).toBe(previous);
    expect(view['entryForm']()).toMatchObject({ memberId: second.id, awayMemberId: second.id });
    expect(view['entryMemberTrigger']('score').label).toBe(second.name);
    expect(view['entryMemberFlowItems']('score')[1]).toMatchObject({ active: true, palette: 'green' });
    expect(view['canSubmitEntry']()).toBe(true);
    let resolve!: (value: object) => void;
    events.upsertSubEventLeaderboardEntry.mockReturnValueOnce(new Promise(done => { resolve = done; }));
    const save = view['saveEntryForm'](new Event('click'));
    await open({ eventId: 'new' });
    resolve({ groups: [] });
    await save;
    expect(view['leaderboardState']()).toBeNull();
    expect(view['isMutating']()).toBe(false);
  });

  it('keeps the active stage and counters when an earlier load fails', async () => {
    const { open, view, events, store } = setup();
    let fail!: (reason: Error) => void;
    events.queryTournamentStageSnapshot.mockReturnValueOnce(new Promise((_, reject) => { fail = reject; }));
    await open({ stages: [stage, { ...stage, subEventId: 'final' }] });
    view['onStageSelect']({ id: 'final' } as Parameters<typeof view['onStageSelect']>[0]);
    await Promise.resolve();
    fail(new Error('late'));
    await Promise.resolve();
    expect(view['loadError']).toBe('');
    expect(view['isLoading']).toBe(false);
    expect(store.eventTournamentGroupsUpdate()?.stageId).toBe('final');
  });

  it('does not open management dialogs for a guest or an obsolete group', async () => {
    const { view, events, dialog, open, store } = setup();
    view['onEscape'](new Event('keydown'));
    expect(view['isOpen']()).toBe(false);
    await open({ canManage: false, mode: 'Mingle' });
    expect(view['tournamentGroupsPopupModel']()).toMatchObject({
      closeAriaLabel: 'mingle.tables.close.aria', toolbarControls: []
    });
    view['onHeaderActionSelect'](addGroup());
    view['onGroupActionSelect'](menuEvent('none'));
    view['onGroupActionSelect'](groupAction('edit-group', 'stale'));
    view['onGroupActionSelect'](groupAction('edit-group'));
    view['onGroupActionSelect'](groupAction('delete-group'));
    view['onGroupActionSelect'](groupAction('add-entry'));
    expect(view['showGroupForm']).toBe(false);
    expect(view['showEntryForm']).toBe(false);
    expect(dialog.open).not.toHaveBeenCalled();
    await view['saveGroupForm'](new Event('click'));
    expect(events.saveTournamentGroup).not.toHaveBeenCalled();
    view['onEscape'](new Event('keydown'));
    expect(store.eventTournamentGroupsPopup()).toBeNull();
  });

  it('creates a group with validated capacity and opens the returned group in the same slot', async () => {
    const { view, events, open, fixture, tick } = setup(true);
    await open();
    const popup = view['tournamentGroupsPopupModel']();
    expect(popup.toolbarControls?.[0].id).toBe('tournament-actions');
    view['onHeaderActionSelect'](menuEvent('no-action'));
    expect(view['showGroupForm']).toBe(false);
    popup.onMenuSelect!({ control: popup.toolbarControls![0], itemSelect: addGroup() } as Parameters<NonNullable<typeof popup.onMenuSelect>>[0]);
    expect(view['groupFormTitle']()).toBe('Create Group');
    expect(view['groupFormStageTitle']()).toBe('Round');
    expect(view['groupForm']()).toEqual({ name: 'Group C', capacityMin: 1, capacityMax: 10 });
    tick();
    const flow = fixture.debugElement.query(By.css('app-event-subevent-group-form-popup app-form-flow'));
    flow.triggerEventHandler('ngModelChange', { name: ' ', capacityMin: -2, capacityMax: 0 });
    expect(view['groupFieldInvalid']()).toBe(true);
    await view['saveGroupForm'](new Event('click'));
    expect(events.saveTournamentGroup).not.toHaveBeenCalled();
    flow.triggerEventHandler('ngModelChange', { name: 'New', capacityMin: 4.8, capacityMax: 2 });
    const groups = [group(0), group(1), { ...group(2), name: 'New' }];
    events.saveTournamentGroup.mockResolvedValue({ stages: [{ ...stage, groups }] });
    events.queryTournamentStageSnapshot.mockResolvedValue({ groups, leaderboard: null });
    const save = view['saveGroupForm'](new Event('click'));
    expect(view['headerActionItems']()[0].disabled).toBe(true);
    expect(view['canSaveGroupForm']()).toBe(false);
    await save;
    expect(events.saveTournamentGroup).toHaveBeenCalledWith({
      actorUserId: 'alice', eventId: 'event', slotId: 'slot', subEventId: 'round',
      groupId: null, name: 'New', capacityMin: 4, capacityMax: 4
    });
    expect(view['showGroupForm']).toBe(false);
    expect(view['groupFormStageTitle']()).toBe('');
    expect(view['openGroupIds']()).toEqual(['group:2']);
    expect(view['isMutating']()).toBe(false);
  });

  it('keeps edits on request failure, accepts a retry and lets Escape close only the nested form', async () => {
    const { view, events, open } = setup();
    await open({ slotId: null });
    view['onGroupActionSelect'](groupAction('edit-group'));
    expect(view['groupFormTitle']()).toBe('Edit Group');
    expect(view['groupForm']().name).toBe('Group 0');
    view['onEscape'](new Event('keydown'));
    expect(view['showGroupForm']).toBe(false);
    expect(view['isOpen']()).toBe(true);
    view['onGroupActionSelect'](groupAction('edit-group'));
    const edit = { name: 'Changed', capacityMin: 2, capacityMax: 6 };
    view['groupForm'].set(edit);
    events.saveTournamentGroup.mockRejectedValueOnce(new Error('offline'));
    await expect(view['saveGroupForm'](new Event('click'))).rejects.toThrow('offline');
    expect(view['isMutating']()).toBe(false);
    expect(view['groupForm']()).toEqual(edit);
    const groups = [{ ...group(0), ...edit }];
    events.saveTournamentGroup.mockResolvedValue({ stages: [{ ...stage, groups }] });
    events.queryTournamentStageSnapshot.mockResolvedValue({ groups, leaderboard: null });
    await view['saveGroupForm'](new Event('click'));
    expect(events.saveTournamentGroup).toHaveBeenLastCalledWith(expect.objectContaining({
      groupId: 'group:0', slotId: null, ...edit
    }));
    expect(view['openGroupIds']()).toEqual(['group:0']);
    expect(view['state']()?.stages[0].groups[0].name).toBe('Changed');
  });

  it.each([true, false])('selects only a remaining group on confirmed deletion (remaining=%s)', async remaining => {
    const { view, open, events, dialog } = setup();
    await open();
    view['onGroupActionSelect'](groupAction('delete-group'));
    const confirm = dialog.open.mock.calls[0][0];
    expect(confirm).toMatchObject({ message: 'Delete Group 0?', confirmTone: 'danger' });
    expect(events.deleteTournamentGroup).not.toHaveBeenCalled();
    const groups = remaining ? [group(1)] : [];
    events.deleteTournamentGroup.mockResolvedValue({ stages: [{ ...stage, groups }] });
    events.queryTournamentStageSnapshot.mockResolvedValue({ groups, leaderboard: null });
    await confirm.onConfirm();
    expect(events.deleteTournamentGroup).toHaveBeenCalledWith({
      actorUserId: 'alice', eventId: 'event', slotId: 'slot', subEventId: 'round', groupId: 'group:0'
    });
    expect(view['openGroupIds']()).toEqual(remaining ? ['group:1'] : []);
    expect(view['isMutating']()).toBe(false);
  });

  it('orders score history newest first, filters by member and excludes a disqualified qualifier', async () => {
    const { view, events, open } = setup();
    const board = leaderboard('Score');
    events.queryTournamentStageSnapshot.mockResolvedValue({ groups: [group(0)], leaderboard: board });
    await open({ selectedGroupId: 'group:0', selectedStageId: 'round' });
    const details = view['expandedGroup'];
    expect(details()?.scoreRows.map(row => row.advances)).toEqual([true, false]);
    view['openMemberHistory']('group:0', '');
    expect(details()?.tab).toBe('standings');
    view['selectTab']('group:0', 'history', new Event('click'));
    expect(details()?.memberName).toBe('All updates');
    expect(details()?.scoreHistory.map(row => row.label)).toEqual(['+3', '+1', '-1']);
    expect(board.groups[0].scoreEntries[0].id).toBe('one');
    view['openMemberHistory']('group:0', 'a', new Event('click'));
    expect(details()?.memberName).toBe('Anna');
    expect(details()?.scoreHistory.map(row => row.label)).toEqual(['+3', '-1']);
    view['openMemberHistory']('group:0', 'former');
    expect(details()?.memberName).toBe('Member');
    expect(details()?.scoreHistory).toEqual([]);
  });

  it('shows both sides of a match in a player’s history, including former opponents', async () => {
    const { view, events, open } = setup();
    events.queryTournamentStageSnapshot.mockResolvedValue({ groups: [group(0)], leaderboard: leaderboard('Fifa') });
    await open({ selectedGroupId: 'group:0', stages: [{ ...stage, leaderboardType: 'Fifa' }] });
    const details = view['expandedGroup'];
    expect(details()?.fifaRows).toMatchObject([{ memberId: 'a', advances: true }]);
    view['selectTab']('group:0', 'history');
    expect(details()?.fifaHistory.map(row => [row.home, row.away])).toEqual([
      ['Member', 'Anna'], ['Anna', 'Ben'], ['Ben', 'Member']
    ]);
    view['openMemberHistory']('group:0', 'a');
    expect(details()?.fifaHistory.map(row => row.id)).toEqual(['two', 'one']);
    view['leaderboardState'].set(null);
    expect(details()?.fifaHistory).toEqual([]);
    view['selectTab']('group:0', 'standings');
    expect(details()?.fifaRows).toEqual([]);
  });

  it('renders only real names and avatars at a Mingle table, leaving unassigned seats blank', async () => {
    const { view, events, open } = setup();
    const board = leaderboard('Score');
    board.groups[0].members = [
      { id: 'a', name: ' Anna Moss ', avatarUrl: ' photo ' },
      { id: 'b', name: 'Ben', initials: ' BB ' },
      { id: 'c', name: '-----' },
      { id: 'group:0-member-4', name: 'Member 4' },
      { id: 'e', name: ' ' }
    ];
    events.queryTournamentStageSnapshot.mockResolvedValue({ groups: [group(0)], leaderboard: board });
    await open({ selectedGroupId: 'group:0', mode: 'Mingle' });
    const details = view['expandedGroup'];
    expect(details()?.seats).toMatchObject([
      { name: 'Anna Moss', initials: 'AM', avatarUrl: 'photo', isEmpty: false },
      { name: 'Ben', initials: 'BB', avatarUrl: null, isEmpty: false },
      { name: '', initials: '', isEmpty: true },
      { name: '', initials: '', isEmpty: true },
      { name: '', initials: '', isEmpty: true }
    ]);
    expect(details()?.scoreRows).toEqual([]);
    view['leaderboardState'].set(null);
    expect(details()?.seats).toHaveLength(10);
    expect(details()?.seats.every(seat => seat.isEmpty)).toBe(true);
  });

  it('rejects invalid scores and submits a signed adjustment for the selected member', async () => {
    const { view, events, open } = setup();
    const board = leaderboard('Score');
    events.queryTournamentStageSnapshot.mockResolvedValue({ groups: [group(0)], leaderboard: board });
    await open({ stages: [{ ...stage, stageStatus: 'SR' }] });
    view['onGroupActionSelect'](groupAction('add-entry'));
    expect(view['showEntryForm']).toBe(true);
    const popup = view['tournamentEntryPopupModel']();
    expect(popup).toMatchObject({ title: 'Group 0', subtitle: 'Score update' });
    expect(view['entryFormFlowModel']().steps[0].controls.map(control => control.id)).toEqual(['memberId', 'scoreValue', 'note']);
    expect(view['entryMemberTrigger']('score').label).toBe('Anna');
    expect(view['entrySaveMenuItems']()[0]).toMatchObject({ disabled: true, palette: 'danger' });
    for (const raw of [null, [], { scoreValue: '' }, { scoreValue: 'invalid' }, { scoreValue: null }]) {
      view['onEntryFormFlowChange'](raw);
      expect(view['canSubmitEntry']()).toBe(false);
    }
    await view['saveEntryForm'](new Event('click'));
    expect(events.upsertSubEventLeaderboardEntry).not.toHaveBeenCalled();
    view['onEntryFormFlowChange']({ memberId: ' b ', scoreValue: '-3', note: 'correction' });
    expect(view['entryMemberTrigger']('score').label).toBe('Ben');
    expect(view['entrySaveMenuItems']()[0].disabled).toBe(false);
    const updated = leaderboard('Score');
    events.upsertSubEventLeaderboardEntry.mockResolvedValue(updated);
    const save = view['saveEntryForm'](new Event('click'));
    expect(view['entrySaveMenuItems']()[0]).toMatchObject({ disabled: true, progress: { state: 'loading' } });
    await save;
    expect(events.upsertSubEventLeaderboardEntry).toHaveBeenCalledWith(expect.objectContaining({
      actorUserId: 'alice', eventId: 'slot', subEventId: 'round', groupId: 'group:0',
      mode: 'Score', memberId: 'b', scoreValue: -3, note: 'correction'
    }));
    expect(view['leaderboardState']()).toBe(updated);
    expect(view['showEntryForm']).toBe(false);
    expect(view['entryGroupLabel']()).toBe('group');
    expect(view['entryMemberTrigger']('score').label).toBe('Select member');
  });

  it('keeps opponents distinct and waits for both scores including zero', async () => {
    const { view, events, open } = setup();
    const board = leaderboard('Fifa');
    events.queryTournamentStageSnapshot.mockResolvedValue({ groups: [group(0)], leaderboard: board });
    await open({ stages: [{ ...stage, stageStatus: 'SR', leaderboardType: 'Fifa' }] });
    view['onGroupActionSelect'](groupAction('add-entry'));
    expect(view['entryFormFlowModel']().steps[0].controls.map(control => control.id)).toEqual([
      'homeMemberId', 'awayMemberId', 'homeScore', 'awayScore', 'note'
    ]);
    expect(view['entryFormSubtitle']()).toBe('Match result');
    view['onEntryFormFlowChange']({ homeMemberId: 'a', awayMemberId: 'a', homeScore: 1 });
    expect(view['entryMemberTrigger']('away').label).toBe('Ben');
    expect(view['canSubmitEntry']()).toBe(false);
    view['onEntryFormFlowChange']({ homeMemberId: 'b', awayMemberId: 'b', homeScore: '2', awayScore: 0 });
    expect(view['entryMemberTrigger']('home').label).toBe('Ben');
    expect(view['entryMemberTrigger']('away').label).toBe('Anna');
    expect(view['canSubmitEntry']()).toBe(true);
    events.upsertSubEventLeaderboardEntry.mockResolvedValue(null);
    const popup = view['tournamentEntryPopupModel']();
    const select = (id: string) => popup.onMenuSelect!({
      control: popup.headerControls![0], itemSelect: menuEvent(id)
    } as Parameters<NonNullable<typeof popup.onMenuSelect>>[0]);
    select('other');
    expect(events.upsertSubEventLeaderboardEntry).not.toHaveBeenCalled();
    select('save-entry');
    await Promise.resolve();
    expect(events.upsertSubEventLeaderboardEntry).toHaveBeenCalledWith(expect.objectContaining({
      mode: 'Fifa', homeMemberId: 'b', awayMemberId: 'a', homeScore: 2, awayScore: 0
    }));
    expect(view['showEntryForm']).toBe(false);
    expect(view['leaderboardState']()).toBe(board);
    view['onGroupActionSelect'](groupAction('add-entry'));
    view['onEscape'](new Event('keydown'));
    expect(view['showEntryForm']).toBe(false);
    expect(view['isOpen']()).toBe(true);
  });

  it.each([
    ['transport', 'Transport', true],
    ['accommodation', 'Accommodation', false],
    ['supplies', 'Supplies', true]
  ] as const)('opens the %s request with the right permissions and scoped owner', async (action, type, accepted) => {
    const { view, events, open, resources } = setup();
    events.queryTournamentStageSnapshot.mockResolvedValue({
      groups: [{ ...group(0), viewerAccepted: accepted }], leaderboard: null
    });
    await open({ title: 'Season' });
    view['onGroupActionSelect'](groupAction(action));
    const request = resources.subEventResourcePopupRequest();
    expect(request).toMatchObject({
      type, ownerId: 'slot:round:group:0', parentTitle: 'Season', subEventId: 'round', viewOnly: !accepted,
      subEventHeader: { title: 'Round', name: 'Round' },
      group: { id: 'group:0', memberOwnerId: 'owner-0', canManage: accepted, capacityMax: 10 }
    });
    expect(request?.popupHeader?.title).toMatch(/Season.*Round.*Group 0/);
  });

  it('forwards a membership change to the parent once and ignores an earlier popup callback and leaderboard', async () => {
    const { view, open, store, events, activities, navigation } = setup();
    await open();
    view['onGroupActionSelect'](groupAction('members'));
    const request = navigation.requestActivitiesNavigation.mock.calls[0][0];
    expect(activities.ensureEventMembersPopupLoaded).toHaveBeenCalledOnce();
    expect(request).toMatchObject({
      ownerId: 'owner-0', ownerType: 'group', parentOwnerId: 'slot', eventId: 'slot', subEventId: 'round',
      canManage: true, viewOnly: false, acceptedMembers: 2, pendingMembers: 0, capacityTotal: 10, subtitle: 'Group 0'
    });
    let finish!: (board: SubEventLeaderboardState) => void;
    events.querySubEventLeaderboard.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    request.onMembersChanged([{ status: 'accepted' }, { status: 'pending' }, { status: 'deleted' }]);
    expect(view['state']()?.stages[0].groups[0]).toMatchObject({ membersAccepted: 1, membersPending: 1 });
    expect(store.eventTournamentGroupsUpdate()).toMatchObject({ groupsPending: 1, groupsPendingDelta: 1 });
    expect(events.querySubEventLeaderboard).toHaveBeenCalledWith('slot', 'round');
    expect(view['leaderboardLoading']).toBe(true);
    await open({ eventId: 'new', slotId: 'new-slot' });
    request.onMembersChanged([{ status: 'pending' }]);
    finish(leaderboard('Score'));
    await Promise.resolve();
    await Promise.resolve();
    expect(view['leaderboardLoading']).toBe(false);
    expect(view['leaderboardState']()).toBeNull();
    expect(events.querySubEventLeaderboard).toHaveBeenCalledOnce();
    expect(store.eventTournamentGroupsUpdate()).toMatchObject({ eventId: 'new', groupsPending: 0 });
  });

  it('uses the group scope when no member owner is supplied and never invites into an event-owned room', async () => {
    const { view, open, events, navigation } = setup();
    events.queryTournamentStageSnapshot.mockResolvedValue({
      groups: [{ ...group(0), memberOwnerType: 'event', memberOwnerId: '', name: '' }], leaderboard: null
    });
    await open({ slotId: null });
    view['onGroupActionSelect'](groupAction('members'));
    const request = navigation.requestActivitiesNavigation.mock.calls[0][0];
    expect(request).toMatchObject({
      ownerId: 'event:round:group:0', ownerType: 'event', subtitle: 'Round', canManage: false, viewOnly: true
    });
    const board = leaderboard('Score');
    events.querySubEventLeaderboard.mockResolvedValueOnce(board);
    request.onMembersChanged([]);
    await vi.waitFor(() => expect(view['leaderboardState']()).toBe(board));
    events.querySubEventLeaderboard.mockRejectedValueOnce(new Error('offline'));
    request.onMembersChanged([]);
    await vi.waitFor(() => expect(view['leaderboardLoading']).toBe(false));
    expect(view['leaderboardState']()).toBeNull();
  });

  it('keeps the active owner’s counters on unrelated, missing and stale resource updates', async () => {
    const { view, open, activity, store, tick, cache } = setup();
    await open();
    const update = (updatedMs: number, overrides = {}) => {
      activity.activityResourceSync.set({ ownerId: 'slot:round:group:0', subEventId: 'round', updatedMs, ...overrides });
      tick();
    };
    update(1, { ownerId: 'other:round:group:0' });
    update(2, { subEventId: '' });
    expect(cache.peekSubEventResourceState).not.toHaveBeenCalled();
    update(3);
    expect(cache.peekSubEventResourceState).toHaveBeenCalledWith('slot:round:group:0', 'round', 'alice');
    cache.peekSubEventResourceState.mockReturnValue({
      resourceMetricsByType: { Transport: { accepted: 2, pending: 3, capacityMin: 1, capacityMax: 6 } }
    });
    update(4, { assetOwnerUserId: 'previous' });
    expect(view['viewModel']().stageTrigger.counter).toBeNull();
    update(5, { assetOwnerUserId: 'alice' });
    expect(store.eventTournamentGroupsUpdate()).toMatchObject({ groupsPending: 3, groupsPendingDelta: 3 });
    expect(view['state']()?.stages[0].groups[0].resourceMetricsByType['Transport']).toEqual({
      accepted: 2, pending: 3, capacityMin: 1, capacityMax: 6
    });
    cache.activeAssetOwnerUserId.mockReturnValue('');
    update(6);
    expect(cache.peekSubEventResourceState).toHaveBeenCalledTimes(3);
    expect(view['viewModel']().stageTrigger.counter).toMatchObject({ value: 3 });
  });

  it('replaces counters from the asset popup and applies only new resource deltas while visible', async () => {
    const { view, open, store, resources, activity, tick } = setup();
    const ownerId = 'slot:round:group:0';
    const publish = (owner: string, values = {}) => {
      resources.publishSubEventResourceMetrics({
        ownerId: owner, subEvent: { id: 'round', ...values }
      } as Parameters<typeof resources.publishSubEventResourceMetrics>[0]);
      tick();
    };
    const delta = { ownerId, subEventId: 'round', resourceType: 'Transport', pendingMemberDelta: 2 };
    activity.activityResourceMemberDeltaSync.set({ ...delta, updatedMs: 1 });
    activity.activityResourceSync.set({ ...delta, updatedMs: 1 });
    activity.activityMembersSync.set({ id: 'owner-0', pendingMembers: 10, updatedMs: 1 });
    publish(ownerId);
    await open();
    publish('other');
    expect(view['viewModel']().stageTrigger.counter).toBeNull();
    publish(ownerId, {
      carsAccepted: 1, carsPending: 2, carsCapacityMin: 1, carsCapacityMax: 4,
      accommodationAccepted: 2, accommodationPending: 3, accommodationCapacityMin: 1, accommodationCapacityMax: 8,
      suppliesAccepted: 3, suppliesPending: 1, suppliesCapacityMin: 1, suppliesCapacityMax: 5
    });
    expect(store.eventTournamentGroupsUpdate()).toMatchObject({ groupsPending: 6, groupsPendingDelta: 6 });
    activity.activityResourceMemberDeltaSync.set({ ...delta, updatedMs: 2 });
    tick();
    expect(store.eventTournamentGroupsUpdate()).toMatchObject({ groupsPending: 8, groupsPendingDelta: 2 });
    activity.activityResourceMemberDeltaSync.set({ ...delta, updatedMs: 2 });
    tick();
    expect(view['viewModel']().stageTrigger.counter).toMatchObject({ value: 8 });
    publish(ownerId);
    expect(store.eventTournamentGroupsUpdate()).toMatchObject({ groupsPending: 0, groupsPendingDelta: -8 });
    expect(view['viewModel']().stageTrigger.counter).toBeNull();
  });

  it('presents the empty list before any stage loads and cleans up on close', async () => {
    const { view, events, open, tick } = setup();
    await open({ stages: [] });
    expect(events.queryTournamentStageSnapshot).not.toHaveBeenCalled();
    expect(view['expandedGroup']()).toBeNull();
    const config = view['groupsSmartListConfig'];
    const read = (value: unknown) => typeof value === 'function' ? value() : value;
    expect(read(config.showGroupMarker)).toBe(false);
    expect(read(config.emptyLabel)).toBe('No tournament stage');
    expect(read(config.emptyDescription)).toBe('event.tournament.stage.select.description');
    const page = vi.fn();
    view['loadGroupsPage']({ page: 0, pageSize: 0 } as Parameters<typeof view['loadGroupsPage']>[0]).subscribe(page);
    expect(page).toHaveBeenCalledWith({ items: [], total: 0 });
    view['onHeaderActionSelect'](addGroup());
    await view['saveGroupForm'](new Event('click'));
    expect(view['showGroupForm']).toBe(false);
    expect(view['canSubmitEntry']()).toBe(false);
    await view['saveEntryForm'](new Event('click'));
    expect(events.upsertSubEventLeaderboardEntry).not.toHaveBeenCalled();
    const popup = view['tournamentGroupsPopupModel']();
    popup.onClose!(new Event('click'));
    tick();
    expect(view['state']()).toBeNull();
    expect(view['eventId']()).toBe('');
    expect(view['requestEventId']()).toBe('');
    expect(view['groupMemberOwnerId']('round', 'group:0')).toBe('group:0');
    await view['loadGroupsForStage']('round');
    await view['loadLeaderboardForStage']('round');
    expect(events.querySubEventLeaderboard).not.toHaveBeenCalled();
  });

  it('normalizes missing legacy labels and recovers after a failed initial request', async () => {
    const { view, events, open, profile } = setup();
    profile.activeUserProfile.set(null);
    profile.activeUserId.set(' bob ');
    events.queryTournamentStageSnapshot.mockRejectedValueOnce(new Error('offline'));
    await open({ stages: [{}], selectedStageId: 'stale' });
    expect(events.queryTournamentStageSnapshot).toHaveBeenCalledWith(expect.objectContaining({
      stageId: 'stage-1', userId: 'bob'
    }));
    expect(view['loadError']).toBe('Groups are not available right now.');
    expect(view['isLoading']).toBe(false);
    expect(view['viewModel']().selectedStage).toMatchObject({
      subEventId: 'stage-1', title: 'Stage 1', description: '', location: '',
      stageNumber: 1, startAt: '', endAt: '', advancePerGroup: 0
    });
    profile.activeUserId.set('');
    view['selectedStageId'].set(null);
    await view['loadSelectedStageData']();
    expect(events.queryTournamentStageSnapshot).toHaveBeenLastCalledWith(expect.objectContaining({ userId: 'last-user' }));
    expect(view['selectedStageId']()).toBe('stage-1');
    expect(view['isLoading']).toBe(false);
    expect(view['loadError']).toBe('');
    expect(view['state']()?.stages[0].groups).toHaveLength(2);
  });

  it('switches stages through the popup menu and ignores an obsolete success', async () => {
    const { view, open, events } = setup();
    let finish!: (value: object) => void;
    events.queryTournamentStageSnapshot.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    await open({ stages: [stage, { ...stage, subEventId: 'final' }] });
    const popup = view['tournamentGroupsPopupModel']();
    const select = (id: string, controlId: string) => popup.onMenuSelect!({
      control: { ...popup.headerControls![0], id: controlId },
      itemSelect: menuEvent(id, { stageId: id })
    } as Parameters<NonNullable<typeof popup.onMenuSelect>>[0]);
    select('final', 'unknown');
    select('round', 'tournament-stage');
    expect(events.queryTournamentStageSnapshot).toHaveBeenCalledOnce();
    select('final', 'tournament-stage');
    await Promise.resolve();
    finish({ groups: [group(5)] });
    await Promise.resolve();
    expect(view['selectedStageId']()).toBe('final');
    expect(view['state']()?.stages[0].groups).toEqual([]);
    expect(view['state']()?.stages[1].groups).toHaveLength(2);
    expect(view['isLoading']).toBe(false);
  });

  it('does not apply a delete response to a replacement event or close its editor', async () => {
    const { view, open, events, dialog } = setup();
    await open();
    view['onGroupActionSelect'](groupAction('delete-group'));
    let finish!: (value: object) => void;
    events.deleteTournamentGroup.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    const deletion = dialog.open.mock.calls[0][0].onConfirm();
    await open({ eventId: 'other' });
    view['onGroupActionSelect'](groupAction('edit-group'));
    const current = view['state']();
    finish({ stages: [stage] });
    await deletion;
    expect(view['state']()).toBe(current);
    expect(view['showGroupForm']).toBe(true);
    await open({ eventId: 'third' });
    expect(view['groupFormGroupId']()).toBeNull();
    expect(view['groupForm']().name).toBe('');
  });

  it('discards a reload after save if the popup is replaced during that reload', async () => {
    const { view, open, events } = setup();
    await open();
    view['onHeaderActionSelect'](addGroup());
    events.saveTournamentGroup.mockResolvedValueOnce({ stages: [] });
    let finish!: (value: object) => void;
    events.queryTournamentStageSnapshot.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    const saving = view['saveGroupForm'](new Event('click'));
    await Promise.resolve();
    await open({ eventId: 'other' });
    view['onGroupActionSelect'](groupAction('edit-group'));
    finish({ groups: [] });
    await saving;
    expect(view['showGroupForm']).toBe(true);
    expect(view['groupForm']().name).toBe('Group 0');
    expect(view['isMutating']()).toBe(false);
  });

  it('handles a missing save or delete result without replacing the snapshot', async () => {
    const { view, open, events, dialog } = setup();
    await open();
    const initial = view['state']();
    view['onHeaderActionSelect'](addGroup());
    view['groupForm'].set({ name: 'Group C', capacityMin: 0, capacityMax: 1 });
    events.saveTournamentGroup.mockResolvedValue(null);
    await view['saveGroupForm'](new Event('click'));
    view['onGroupActionSelect'](groupAction('delete-group'));
    events.deleteTournamentGroup.mockResolvedValue(null);
    await dialog.open.mock.calls[0][0].onConfirm();
    expect(view['state']()).toBe(initial);
    expect(events.queryTournamentStageSnapshot).toHaveBeenCalledOnce();
    expect(view['isMutating']()).toBe(false);
  });

  it('ignores updates for obsolete owners or deltas without a matching metric', async () => {
    const { view, open, store } = setup();
    await open();
    const previous = store.eventTournamentGroupsUpdate();
    const delta = { updatedMs: 1, ownerId: 'slot:round:group:1', subEventId: 'round',
      resourceType: 'Supplies' as const, assetId: 'pack' };
    view['applyResourceMemberDeltaSync']({ ...delta, pendingMemberDelta: 0 });
    view['applyResourceMemberDeltaSync']({ ...delta, pendingMemberDelta: -1 });
    view['applyResourceMemberDeltaSync']({ ...delta, ownerId: 'other', pendingMemberDelta: 2 });
    view['syncGroupMemberSummaryFromSignal']('old', 4, 4);
    expect(store.eventTournamentGroupsUpdate()).toBe(previous);
    view['syncGroupMemberSummaryFromSignal']('owner-0', 0, 0);
    expect(view['state']()?.stages[0].groups[0].membersAccepted).toBe(0);
  });

  it('collapses the earlier row when the next group is selected and clears an obsolete history', async () => {
    const { view, open } = setup();
    await open();
    const patch = vi.fn();
    Object.assign(view, { groupsList: { patchVisibleItemByKey: patch } });
    view['patchGroupRow']('unloaded');
    expect(patch).not.toHaveBeenCalled();
    const toggle = (id: string, expanded: boolean) => view['onAccordionToggle']({
      id, open: expanded
    } as Parameters<typeof view['onAccordionToggle']>[0]);
    toggle('group:0', true);
    toggle('group:1', true);
    expect(patch.mock.calls.map(call => call[0])).toEqual(['group:0', 'group:0', 'group:1']);
    view['selectTab']('group:1', 'history');
    expect(view['expandedGroup']()?.scoreHistory).toEqual([]);
    toggle('group:1', false);
    expect(view['expandedGroup']()).toBeNull();
  });

  it('preserves groups across partial responses and ignores an update after a stage disappears', async () => {
    const { view, store, open } = setup();
    await open({ canManage: false, stages: [stage, { ...stage, subEventId: 'next' }] });
    const base = view['state']()!;
    const incoming = { ...base, canManage: true, stages: [{ ...stage, groups: [group(4)] }] };
    expect(view['mergeGroupsState'](null, incoming)).toBe(incoming);
    expect(view['mergeGroupsState'](base, null)).toBe(base);
    const merged = view['mergeGroupsState'](base, incoming)!;
    expect(merged.canManage).toBe(true);
    expect(merged.stages[0].groups).toEqual([group(4)]);
    expect(merged.stages[1].groups).toBe(base.stages[1].groups);
    const before = store.eventTournamentGroupsUpdate();
    view['emitGroupsUpdate']('gone');
    expect(store.eventTournamentGroupsUpdate()).toBe(before);
    expect(view['stateWithStageGroups'](null, 'round', [group(2)])).toBeNull();
    expect(view['updateGroupResourceMetrics'](null, 'round', 'group:0', {})).toBeNull();
  });

  it('chooses the first matching roster and prevents a single player from playing against themselves', async () => {
    const { view, open, events } = setup();
    const board = leaderboard('Fifa');
    const original = board.groups[0];
    board.groups.push({ ...original, members: [] });
    original.members = [original.members[0]];
    events.queryTournamentStageSnapshot.mockResolvedValue({ groups: [group(0)], leaderboard: board });
    await open({ stages: [{ ...stage, stageStatus: 'SR', leaderboardType: 'Fifa' }] });
    view['onGroupActionSelect'](groupAction('add-entry'));
    view['onEntryFormFlowChange']({ homeScore: 0, awayScore: 0 });
    expect(view['entryMemberTrigger']('home').label).toBe('Anna');
    expect(view['canSubmitEntry']()).toBe(false);
    view['tournamentEntryPopupModel']().onClose!(new Event('click'));
    expect(view['showEntryForm']).toBe(false);
    const repeated = { ...original, members: [original.members[0], { id: 'a', name: 'Alias' }] };
    view['leaderboardState'].set({ ...board, groups: [repeated] });
    view['onGroupActionSelect'](groupAction('add-entry'));
    expect(view['entryMemberTrigger']('home').label).toBe('Anna');
    expect(view['entryMembers']().byId.size).toBe(1);
    view['leaderboardState'].set({ ...board, groups: [{ ...original, members: [], memberCount: 0 }] });
    expect(view['entryMembers']().members).toHaveLength(2);
  });

  it('handles incomplete legacy roster names and falls back to the event title for members', async () => {
    const { view, events, navigation, open, resources } = setup();
    const board = leaderboard('Score');
    Reflect.deleteProperty(board.groups[0].members[0], 'name');
    const unnamed = group(0);
    Reflect.deleteProperty(unnamed, 'name');
    delete unnamed.memberOwnerId;
    events.queryTournamentStageSnapshot.mockResolvedValue({ groups: [unnamed], leaderboard: board });
    await open({ mode: 'Mingle', selectedGroupId: 'group:0', title: 'Season' });
    expect(view['expandedGroup']()?.seats[0].isEmpty).toBe(true);
    const untitled = { ...stage, title: '', startAt: '', endAt: '' };
    view['openResourcePopup']('Members', untitled, unnamed);
    expect(navigation.requestActivitiesNavigation.mock.calls[0][0].subtitle).toBe('Season');
    const legacy = { ...view['state']()! };
    Reflect.deleteProperty(legacy, 'title');
    view['state'].set(legacy);
    view['openResourcePopup']('Members', untitled, unnamed);
    expect(navigation.requestActivitiesNavigation.mock.calls[1][0].subtitle).toBe('Members');
    view['openResourcePopup']('Transport', untitled, unnamed);
    expect(resources.subEventResourcePopupRequest()?.popupHeader).toMatchObject({ title: 'event', subtitle: null });
  });

  it('keeps form submission disabled after the name control is removed', async () => {
    const { view, open, fixture, tick } = setup(true);
    await open();
    view['onHeaderActionSelect'](addGroup());
    tick();
    const model = { name: 'Team', capacityMin: 1, capacityMax: 10 };
    Reflect.deleteProperty(model, 'name');
    fixture.debugElement.query(By.css('app-event-subevent-group-form-popup app-form-flow')).triggerEventHandler('ngModelChange',model);
    expect(view['canSaveGroupForm']()).toBe(false);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(view['showGroupForm']).toBe(false);
    expect(view['isOpen']()).toBe(true);
  });

  it('supplies SmartList defaults when an accordion omits optional empty messages', async () => {
    const { view, open } = setup();
    const original = EventTournamentGroupsPopupConverter.convert.bind(EventTournamentGroupsPopupConverter);
    vi.spyOn(EventTournamentGroupsPopupConverter, 'convert').mockImplementation(input => ({
      ...original(input), accordion: { items: [] }
    }));
    await open({ stages: [] });
    const config = view['groupsSmartListConfig'];
    const read = (value: unknown) => typeof value === 'function' ? value() : value;
    expect(read(config.emptyLabel)).toBe('Nothing here yet');
    expect(read(config.emptyDescription)).toBe('');
  });

  it('ignores a previous save and delete confirmation when the next event has the same stage ID', async () => {
    const { open, view, events, store, dialog } = setup();
    await open();
    view['confirmDeleteGroup'](stage, group(0));
    let finish!: (state: object) => void;
    events.saveTournamentGroup.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    view['openCreateGroupForm'](stage);
    const save = view['saveGroupForm'](new Event('click'));
    expect(events.saveTournamentGroup).toHaveBeenCalledOnce();
    await open({ eventId: 'other' });
    const previous = view['state']();
    finish({ stages: [stage] });
    await save;
    await dialog.open.mock.calls[0][0].onConfirm();
    expect(events.deleteTournamentGroup).not.toHaveBeenCalled();
    expect(view['state']()).toBe(previous);
    expect(store.eventTournamentGroupsUpdate()?.eventId).toBe('other');
    expect(events.queryTournamentStageSnapshot).toHaveBeenCalledTimes(2);
  });

  it('updates capacity bounds and emits only an enabled save from the group popup', () => {
    setup();
    const child = TestBed.createComponent(EventSubeventGroupFormPopupComponent);
    const editor = child.componentInstance;
    const save = vi.fn(),
      cancel = vi.fn();
    editor.save.subscribe(save);
    editor.cancelled.subscribe(cancel);
    const popup = () => editor['groupPopupModel']();
    const click = new MouseEvent('click');
    const select = (id: string) =>
      popup().onMenuSelect!({ itemSelect: { id, sourceEvent: click } } as never);
    editor.model.set({ name:'', capacityMin:NaN, capacityMax:0 });
    expect(editor['flowModel']().steps[0].controls[2]).toMatchObject({min:0});
    expect(popup().subtitle).toBeNull();
    expect(popup().headerControls?.[0]).toMatchObject({ items: [{ disabled: true, palette: 'danger' }] });
    select('save-group');
    expect(save).not.toHaveBeenCalled();
    for (const invalid of [null, [], 42]) {
      editor['onFlowValueChange'](invalid);
      expect(editor.model()).toEqual({ name: '', capacityMin: 0, capacityMax: 0 });
    }
    editor['onFlowValueChange']({ name: 'Team', capacityMin: 3.9, capacityMax: 8.1 });
    expect(editor['flowModel']().steps[0].controls[2]).toMatchObject({ min: 3 });
    child.componentRef.setInput('canSave', true);
    select('other');
    select('save-group');
    expect(save).toHaveBeenCalledExactlyOnceWith(click);
    child.componentRef.setInput('saving', true);
    expect(popup().headerControls?.[0]).toMatchObject({
      items: [{ disabled: true, progress: { state: 'loading' } }]
    });
    select('save-group');
    expect(save).toHaveBeenCalledOnce();
    popup().onClose!(click);
    expect(cancel).toHaveBeenCalledWith(click);
  });

  it('selects the newly created group even when another group already has that name', async () => {
    const { view, events, open } = setup();
    await open();
    view['onHeaderActionSelect'](addGroup());
    view['groupForm'].set({ name: 'Group 0', capacityMin: 1, capacityMax: 10 });
    const groups = [group(0), group(1), { ...group(2), name: 'Group 0' }];
    events.saveTournamentGroup.mockResolvedValue({ stages: [{ ...stage, groups }] });
    events.queryTournamentStageSnapshot.mockResolvedValue({ groups, leaderboard: null });
    await view['saveGroupForm'](new Event('click'));
    expect(view['openGroupIds']()).toEqual(['group:2']);
  });
});
