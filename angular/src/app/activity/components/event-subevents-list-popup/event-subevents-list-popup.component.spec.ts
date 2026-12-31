import { RowViewPipe } from '../../../shared/ui/converters/row-view.pipe';
import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DialogStore, SmartListComponent, UI_TRANSLATIONS } from '@fssrepository/myscoutee-components';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EventsService, I18nService } from '../../../shared/core';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';
import { ActivityStore } from '../../../shared/ui/context/stores/activity/activity.store';
import { ActivitiesPopupStore } from '../../../shared/ui/context/stores/activity/activities-popup.store';
import { MingleStore } from '../../../shared/ui/context/stores/activity/mingle.store';
import { MemberMenuStore } from '../../../shared/ui/context/stores/app/member-menu.store';
import { EventSubeventsPopupStore } from '../../../shared/ui/context/stores/event/event-subevents-popup.store';
import { SubEventResourcePopupStore } from '../../../shared/ui/context/stores/event/sub-event-resource-popup.store';
import { EventSubeventsListPopupComponent } from './event-subevents-list-popup.component';

const start = '2030-07-12T10:00:00';
const end = '2030-07-12T12:00:00';
const trip = { eventId: 'trip', title: 'Weekend', startAtIso: start, endAtIso: end, pendingMembers: 1, acceptedMembers: 4, capacityTotal: 7 };
const hike = { id: 'walk', name: 'Walk', startAt: start, endAt: end, acceptedMembers: 2, pendingMembers: 1, capacityMax: 7 };
const slot = (id: string, subEventItems = [hike]) => ({
  id, parentEventId: 'trip', slotSourceId: id, title: id, startAt: start, endAt: end, subEventItems
});
const result = (id: string) => ({ slots: [slot(id)], mode: 'Casual', canAccessResources: true });
const empty = { items: [], total: 0, nextCursor: null };
const day = { view: 'day', page: 0, pageSize: 12 };

function deferred() {
  let finish!: (value: object) => void;
  const promise = new Promise<object>(resolve => { finish = resolve; });
  return { promise, finish };
}

function popup(renderTemplate = false) {
  const profile = signal<{ id: string } | null>({ id: 'alice' });
  const api = { loadSubEventsById: vi.fn().mockResolvedValue(result('first')), applyStageAction: vi.fn() };
  const navigation = vi.fn();
  const confirm = vi.fn();
  const unregister = vi.fn();
  const register = vi.fn(() => unregister);
  const activity = {
    emitActivityEventRuntimeSync: vi.fn(), activityMembersSync: signal<unknown>(null), activityResourceMemberDeltaSync: signal<unknown>(null),
    activityMembersSyncByOwnerId: signal<Record<string, unknown>>({})
  };
  const mingle = { observeRuntimeEvent: vi.fn(), state: signal(null), applyAction: vi.fn() };
  const saved = signal<unknown>(null);
  const ensureMembers = vi.fn();
  const resources = {
    subEventResourcePopupRequest: signal<unknown>(null), popupContextRef: signal<unknown>(null),
    assetExplorePopupRef: signal<unknown>(null), assetExploreOnlyRef: signal(false), supplyPopupRef: signal<unknown>(null),
    subEventResourceMetricsUpdate: signal<unknown>(null), ensureEventResourcePopupLoaded: vi.fn(),
    ensureEventResourceAssetExploreLoaded: vi.fn(), ensureEventSupplyContributionsPopupLoaded: vi.fn(),
    consumeSubEventResourceActivityDelta: vi.fn(() => true), requestSubEventResourcePopup: vi.fn()
  };
  TestBed.configureTestingModule({ providers: [
    { provide: EventsService, useValue: api },
    { provide: UI_TRANSLATIONS, useExisting: I18nService },
    { provide: I18nService, useValue: { revision: signal(0), translate: (key: string) => key, translateParams: (key: string) => key } },
    { provide: ExplanationGuideService, useValue: { registerContext: register, popupOpen: () => false } },
    { provide: DialogStore, useValue: { open: confirm } },
    { provide: WorkspaceUserProfileStore, useValue: { activeUserProfile: profile, activeUserId: () => profile()?.id ?? '', getActiveUserId: () => '' } },
    { provide: ActivityStore, useValue: activity },
    { provide: ActivitiesPopupStore, useValue: { activityEventSave: saved, ensureEventMembersPopupLoaded: ensureMembers } },
    { provide: MemberMenuStore, useValue: { requestActivitiesNavigation: navigation } },
    { provide: MingleStore, useValue: mingle },
    { provide: SubEventResourcePopupStore, useValue: resources }
  ] });
  if (!renderTemplate) TestBed.overrideComponent(EventSubeventsListPopupComponent, { set: { imports: [], template: '' } });
  const fixture = TestBed.createComponent(EventSubeventsListPopupComponent);
  const view = fixture.componentInstance as any;
  const store = TestBed.inject(EventSubeventsPopupStore);
  const tick = () => fixture.detectChanges();
  const open = (overrides = {}) => {
    store.openEventSubeventsListPopup({ ...trip, ...overrides });
    tick();
  };
  const load = (query = {}) => new Promise<any>((next, error) =>
    view.loadSubEventsPage({ ...day, ...query }).subscribe({ next, error }));
  const select = (context: object | null) => view.popupModel().onMenuSelect({ itemSelect: { context } });
  tick();
  return { fixture, view, store, profile, ensureMembers, api, activity, resources, saved, mingle, navigation, confirm, register, unregister, tick, open, load, select };
}

afterEach(() => {
  TestBed.resetTestingModule();
  vi.restoreAllMocks();
});

describe('subevent list requests', () => {
  it('does not mount an inner list before the popup opens', () => {
    const { fixture } = popup(true);
    window.dispatchEvent(new Event('resize'));
    expect(fixture.nativeElement.querySelector('app-smart-list')).toBeNull();
  });

  it('scopes the guide and the runtime subscription to the open popup', async () => {
    const { fixture, view, open, register, load, tick, unregister, mingle, api } = popup();
    expect(view.isOpen()).toBe(false);
    expect(await load()).toEqual(empty);
    expect(view.popupModel()).toMatchObject({ title: 'event', subtitle: 'event.editor.subevents.title' });
    open();
    expect(view.isOpen()).toBe(true);
    expect(register).toHaveBeenCalledWith('event.subevents');
    expect(view.popupModel().title).toEqual('Weekend');
    api.loadSubEventsById.mockResolvedValue({ ...result('s'), mode: 'Mingle' });
    await load();
    expect(mingle.observeRuntimeEvent).toHaveBeenLastCalledWith('trip');
    view.popupModel().onClose();
    tick();
    expect(unregister).toHaveBeenCalledOnce();
    expect(mingle.observeRuntimeEvent).toHaveBeenLastCalledWith(null);
    expect(view.event()).toBeNull();
    expect(view.slotSections()).toEqual([]);
    open();
    fixture.destroy();
    expect(unregister).toHaveBeenCalledTimes(2);
  });

  it('coalesces an identical request, preserves server pagination and reuses a completed page', async () => {
    const { open, load, api, view } = popup();
    open();
    api.loadSubEventsById.mockResolvedValue({ ...result('one'), total: 22, nextCursor: 'second' });
    const [a, b] = await Promise.all([load(), load()]);
    expect(a).toEqual(b);
    expect(a).toMatchObject({ items: [{ id: 'one' }], total: 22, nextCursor: 'second' });
    expect(await load()).toEqual(a);
    expect(api.loadSubEventsById).toHaveBeenCalledOnce();
    expect(view.isLoading).toBe(false);
    expect(view.items()).toEqual([hike]);
    expect(view.event()).toMatchObject({ id: 'trip', canAccessResources: true, mode: 'Casual' });
    await load({ page: 1, cursor: 'second' });
    expect(api.loadSubEventsById).toHaveBeenLastCalledWith('alice', 'trip', expect.objectContaining({
      userId: 'alice', eventId: 'trip', view: 'day', page: 1, pageSize: 12, cursor: 'second', participantOnly: false
    }));
  });

  it('paginates a full slot collection locally and lets a failed request retry', async () => {
    const { open, load, api, view } = popup();
    open();
    api.loadSubEventsById.mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ slots: [slot('first'), slot('second')] });
    await expect(load()).rejects.toThrow('offline');
    expect(view.isLoading).toBe(false);
    expect(await load({ pageSize: 1 })).toMatchObject({ total: 2, nextCursor: '1' });
    expect(await load({ pageSize: 1, page: 1 })).toMatchObject({ total: 2, nextCursor: null });
    expect(await load({ pageSize: 1, page: 2 })).toEqual({ items: [], total: 2, nextCursor: null });
  });

  it('never returns the next event page to an earlier caller', async () => {
    const { open, load, api, view } = popup();
    open();
    const old = deferred();
    api.loadSubEventsById.mockReturnValueOnce(old.promise);
    const previous = load();
    open({ eventId: 'next' });
    await load();
    old.finish(result('stale'));
    expect(await previous).toEqual(empty);
    expect(view.slotSections()[0].id).toBe('first');
  });

  it('invalidates cached and pending pages on account change', async () => {
    const { open, load, api, profile, view, tick } = popup();
    open();
    await load();
    profile.set({ id: 'bob' });
    tick();
    expect(view.items()).toEqual([]);
    await load();
    expect(api.loadSubEventsById).toHaveBeenLastCalledWith('bob', 'trip', expect.objectContaining({ userId: 'bob' }));
    const old = deferred();
    api.loadSubEventsById.mockReturnValueOnce(old.promise);
    const pending = load({ page: 1 });
    profile.set(null);
    old.finish({ ...result('stale'), mode: 'Mingle' });
    expect(await pending).toEqual(empty);
    expect(await load()).toEqual(empty);
    expect(view.event()).toBeNull();
  });

  it('does not overwrite a new filter with a slow response to the same event', async () => {
    const { open, load, api, view, select } = popup();
    open();
    const old = deferred();
    api.loadSubEventsById.mockReturnValueOnce(old.promise);
    const pending = load();
    select({ menu: 'context', action: 'participantFilter' });
    await load();
    expect(api.loadSubEventsById.mock.lastCall![2].participantOnly).toBe(true);
    old.finish(result('stale'));
    expect(await pending).toEqual(empty);
    expect(view.slotSections()[0].id).toBe('first');
    expect((await load()).items[0].id).toBe('first');
    expect(api.loadSubEventsById).toHaveBeenCalledTimes(2);
  });

  it('drops a response after closing and reopening the same event', async () => {
    const { open, load, api, view, tick } = popup();
    open();
    const old = deferred();
    api.loadSubEventsById.mockReturnValueOnce(old.promise);
    const previous = load();
    view.close();
    tick();
    expect(view.isLoading).toBe(false);
    open();
    await load();
    old.finish(result('stale'));
    expect(await previous).toEqual(empty);
    expect(view.slotSections()[0].id).toBe('first');
  });
});

describe('parallel subevent pages', () => {
  it('resolves overlapping calendar requests to their own sections without rolling back the active view', async () => {
    const { open, load, api, view } = popup();
    open();
    const old = deferred();
    api.loadSubEventsById.mockReturnValueOnce(old.promise);
    const previous = load({ view: 'month', anchorDate: '2030-07-01' });
    const recent = await load({ view: 'month', anchorDate: '2030-08-01' });
    old.finish(result('previous'));
    expect(await previous).toMatchObject({ items: [{ id: 'previous' }] });
    expect(recent.items[0].id).toBe('first');
    expect(view.slotSections()[0].id).toBe('first');
  });

  it('keeps the stage of a preloaded month after the visible month replaces its index', async () => {
    const { open, load, api, view } = popup();
    open();
    const stage = { ...hike, stageStatus: 'F', optional: false, tournamentLeaderboardType: 'Score' };
    const previous = deferred();
    api.loadSubEventsById.mockReturnValueOnce(previous.promise).mockResolvedValueOnce({
      mode: 'Tournament', slots: [slot('later')]
    });
    const first = load({ view: 'month', anchorDate: '2030-07-01' });
    await load({ view: 'month', anchorDate: '2030-08-01' });
    previous.finish({ mode: 'Tournament', slots: [{
      ...slot('earlier'), subEventItems: [{ ...hike, id: 'optional', optional: true }, stage],
      currentStage: { ...hike, stageNumber: 1, totalStages: 1 }
    }] });
    const [section] = (await first).items;
    expect(view.smartListConfig.calendar.badgeColors.resolveKey(section)).toBe('stage-finalized');
    expect(view.slotSections()[0].id).toBe('later');
  });

  it('keeps the active page loading when another request finishes first', async () => {
    const { open, load, api, view } = popup();
    open();
    const old = deferred();
    const current = deferred();
    api.loadSubEventsById.mockReturnValueOnce(old.promise).mockReturnValueOnce(current.promise);
    const previous = load();
    const latest = load({ page: 1 });
    old.finish(result('old'));
    await previous;
    expect(view.isLoading).toBe(true);
    current.finish({ ...result('current'), total: 13 });
    expect(await latest).toMatchObject({ items: [{ id: 'current' }] });
    expect(view.isLoading).toBe(false);
  });

  it('ignores a late response even before the next account change detection runs', async () => {
    const { open, load, profile, view } = popup();
    open();
    const pending = load();
    profile.set({ id: 'bob' });
    expect(await pending).toEqual(empty);
    expect(view.items()).toEqual([]);
  });

  it('does not repopulate the list after destruction', async () => {
    const { open, load, fixture, view } = popup();
    open();
    const pending = load();
    fixture.destroy();
    expect(await pending).toEqual(empty);
    expect(view.items()).toEqual([]);
  });
});

describe('subevent calendar and navigation', () => {
  it.each([['month', 5], ['week', 1]] as const)('loads %s cells with their local hour and visible count', async (mode, limit) => {
    const { api, load, open, select, view, store } = popup();
    open();
    api.loadSubEventsById.mockResolvedValue({
      total: 40, nextCursor: 'more', slots: [slot('first')], calendarCells: [{ startAt: start, endAt: end, count: 8 }]
    });
    select({ menu: 'view', view: mode });
    expect(view.query.view).toBe(mode);
    expect(view.viewTrigger().label).toBe(mode);
    const range = { anchorDate: '2030-07-12', rangeStart: '2030-07-01', rangeEnd: '2030-08-01' };
    const page = await load({ ...range, view: mode });
    expect(api.loadSubEventsById.mock.lastCall![2]).toMatchObject({
      view: mode, calendarCellLimit: limit, calendarTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, ...range
    });
    expect(page).toMatchObject({ total: 2, nextCursor: null });
    const calendar = view.smartListConfig.calendar;
    const [, cell] = page.items;
    const group = { items: page.items };
    expect(calendar.badgeLabel(cell)).toBe(cell.title);
    expect(calendar.dayCounter(group)).toEqual({ label: '8', ariaLabel: '8 slots', colorKey: cell.tone });
    expect(calendar.hourCounter(group, 10)).toEqual(calendar.dayCounter(group));
    expect(calendar.hourCounter(group, 11)).toBeNull();
    expect(calendar.badgeColors.resolveKey(cell)).toBe(cell.tone);
    expect(calendar.resolveDateRange(cell)).toEqual({ start: new Date(start), end: new Date(new Date(end).getTime() - 1) });
    expect(view.smartListConfig.groupBy(cell, { view: mode })).toContain('2030');
    expect(view.smartListConfig.trackBy(0, cell)).toBe(cell.id);
    view.onCalendarItemSelect({ currentViewMode: mode, item: cell });
    expect(store.calendarSelection()).toMatchObject({ view: 'day', dateRange: { startAt: '2030-07-12', endAt: '2030-07-12' } });
    expect(view.popupModel().toolbarControls[0]).toMatchObject({ kind: 'date-input', id: 'calendar-date-range' });
  });

  it('only reloads a complete, changed date range and sends it with the day query', async () => {
    const { view, api, load, open, store } = popup();
    open();
    const change = (value: unknown, id = 'calendar-date-range') => view.popupModel().onDateInputChange({ control: { id }, value });
    const before = view.query;
    const range = { startAt: '2030-07-10', endAt: '2030-07-12' };
    change(range, 'another-input');
    for (const invalid of [null, '2029', {}, { startAt: start }, { ...range, startAt: 'bad' },
      { ...range, endAt: 'bad' }, { ...range, endAt: '2030-07-09' }]) change(invalid);
    expect(view.query).toBe(before);
    change(range);
    const selected = view.query;
    expect(selected).not.toBe(before);
    change(range);
    expect(view.query).toBe(selected);
    await load();
    expect(api.loadSubEventsById.mock.lastCall![2]).toMatchObject({ rangeStart: range.startAt, rangeEnd: range.endAt });
    change({ ...range, endAt: '2030-07-13' });
    expect(store.calendarSelection().dateRange?.endAt).toBe('2030-07-13');
    expect(view.query).not.toBe(selected);
  });

  it('ignores a non-calendar click and respects the explicit day of a spanning item', () => {
    const { view, open, store } = popup();
    open();
    view.onCalendarItemSelect({ currentViewMode: 'day', item: hike });
    view.onCalendarItemSelect({ currentViewMode: 'week', item: {} });
    expect(store.calendarSelection().dateRange).toBeNull();
    view.onCalendarItemSelect({ currentViewMode: 'month', calendarDate: new Date(start), calendarDateIso: '2030-07-13', item: hike });
    expect(store.calendarSelection().dateRange?.startAt).toBe('2030-07-13');
  });

  it('handles incomplete, reversed and missing ranges without negative durations', () => {
    const { view } = popup();
    const config = view.smartListConfig;
    expect(config.calendar.initialAnchor()).toBeNull();
    expect(config.calendar.resolveDateRange({})).toBeNull();
    expect(config.calendar.resolveDateRange({ startAt: start })).toEqual({ start: new Date(start), end: new Date(start) });
    expect(config.calendar.resolveDateRange({ startAt: end, endAt: start })).toEqual({ start: new Date(end), end: new Date(end) });
    expect(config.groupBy({}, day)).toBe('Date unavailable');
    expect(config.groupBy(hike, day)).toBeTruthy();
  });

  it('keeps the anchor within the event for both orders and changes the empty description', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const { view, open, select } = popup();
      open();
      const config = view.smartListConfig;
      expect(config.emptyDescription()).toContain('upcoming');
      for (const order of ['upcoming', 'past']) {
        select({ menu: 'order', order });
        expect(view.orderTrigger().label).toBe(order);
        expect(view.query.direction).toBe(order === 'past' ? 'desc' : 'asc');
        expect(config.emptyDescription()).toContain(order);
        vi.setSystemTime(new Date('2030-07-10T12:00:00'));
        expect(config.calendar.initialAnchor()).toEqual(new Date(start));
        vi.setSystemTime(new Date('2030-07-15T12:00:00'));
        expect(config.calendar.initialAnchor()).toEqual(new Date(end));
      }
      open({ eventId: 'ongoing', startAtIso: '2030-07-10T10:00:00', endAtIso: '2030-07-20T10:00:00' });
      expect(config.calendar.initialAnchor()).toEqual(new Date(2030, 6, 15));
      select({ menu: 'order', order: 'upcoming' });
      expect(config.calendar.initialAnchor()).toEqual(new Date(2030, 6, 15));
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps editor permissions and gives live member counts priority over initial values', () => {
    const { open, activity, navigation, select, view } = popup();
    select(null);
    select({ menu: 'context', action: 'members' });
    select({ menu: 'context', action: 'view' });
    expect(navigation).not.toHaveBeenCalled();
    open();
    select({ menu: 'context', action: 'members' });
    expect(navigation).toHaveBeenLastCalledWith({
      type: 'members', ownerId: 'trip', ownerType: 'event', subtitle: 'Weekend',
      canManage: false, acceptedMembers: 4, pendingMembers: 1, capacityTotal: 7
    });
    select({ menu: 'context', action: 'view' });
    expect(navigation).toHaveBeenLastCalledWith({ type: 'eventEditor', eventId: 'trip', target: 'events', readOnly: true });
    open({ eventId: 'org', editorAction: 'manage', target: 'hosting' });
    activity.activityMembersSyncByOwnerId.set({ org: { pendingMembers: 2, acceptedMembers: 5, capacityTotal: 8 } });
    expect(view.eventPendingMembersCount()).toBe(2);
    select({ menu: 'context', action: 'members' });
    expect(navigation).toHaveBeenLastCalledWith(expect.objectContaining({
      canManage: true, ownerId: 'org', pendingMembers: 2, acceptedMembers: 5, capacityTotal: 8
    }));
    select({ menu: 'context', action: 'manage' });
    expect(navigation).toHaveBeenLastCalledWith({ type: 'eventEditor', eventId: 'org', target: 'hosting', readOnly: false });
  });

  it('updates editor actions on the active organizer event only', () => {
    const { open, store, saved, tick } = popup();
    open({ canEdit: true });
    saved.set({ id: 'other', status: 'A' });
    tick();
    expect(store.eventSubeventsListPopup()?.editorAction).toEqual('edit');
    for (const [status, action] of [['A', 'manage'], ['T', 'manage'], ['DR', 'edit']]) {
      saved.set({ id: 'trip', status });
      tick();
      expect(store.eventSubeventsListPopup()?.editorAction).toBe(action);
    }
    open({ eventId: 'viewer' });
    saved.set({ id: 'viewer', status: 'A' });
    tick();
    expect(store.eventSubeventsListPopup()?.editorAction).toBe('view');
  });
});

async function runtime(mode = 'Tournament', overrides = {}) {
  const ui = popup();
  const item = {
    ...hike, stageStatus: 'RS', startAt: '2021-01-01T10:00:00', endAt: '2021-01-01T11:00:00',
    optional: true, location: 'Park', membersAccepted: 4, membersPending: 2, capacityMax: 5, ...overrides
  };
  ui.api.loadSubEventsById.mockResolvedValue({
    mode, slots: [slot('morning', [item])], canAccessResources: true
  });
  ui.open({ mode, canEdit: true });
  const page = await ui.load();
  const menu = () => ui.view.subEventMenuItems(item);
  const context = (scope: string, action?: string) =>
    menu().find((entry: any) => entry.context?.scope === scope && (!action || entry.context.action === action))?.context;
  const choose = (payload: unknown) => {
    const sourceEvent = new Event('click');
    ui.view.onSubEventMenuSelect({ context: payload, sourceEvent });
    return sourceEvent;
  };
  const confirmation = () => {
    choose(mode === 'Mingle' ? context('mingle-runtime') : context('stage-status', 'start-tournament'));
    return ui.confirm.mock.lastCall![0].onConfirm;
  };
  return { ...ui, item, section: page.items[0], menu, context, choose, confirmation };
}

describe('subevent actions', () => {
  it.each(['Mingle', 'Tournament'])('does not confirm a %s action after a viewer switch', async mode => {
    const { api, profile, mingle, confirmation } = await runtime(mode);
    const apply = confirmation();
    profile.set({ id: 'bob' });
    await apply();
    expect(api.applyStageAction).not.toHaveBeenCalled();
    expect(mingle.applyAction).not.toHaveBeenCalled();
  });

  it.each(['Mingle', 'Tournament'])('discards an old %s confirmation on close or navigation', async mode => {
    const { api, view, open, mingle, confirmation, tick } = await runtime(mode);
    const apply = confirmation();
    view.close();
    tick();
    await apply();
    open({ eventId: 'other', canEdit: true });
    await apply();
    expect(api.applyStageAction).not.toHaveBeenCalled();
    expect(mingle.applyAction).not.toHaveBeenCalled();
  });

  it.each([true, false])('keeps the activity stage scoped to the parent event (generated slot %s)', async generated => {
    const { api, load, open, view, confirm, activity } = popup();
    const stage = { ...hike, stageStatus: 'RS', optional: false, tournamentLeaderboardType: 'Score',
      startAt: '2021-01-01T10:00:00', endAt: '2021-01-01T11:00:00' };
    const slots = generated
      ? [slot('am', [stage]), slot('pm', [{ ...stage }])]
      : [{ id: 'trip', parentEventId: 'trip', subEventItems: [stage] }];
    api.loadSubEventsById.mockResolvedValue({ mode: 'Tournament', slots, canAccessResources: true });
    api.applyStageAction.mockResolvedValue({ stageStatus: 'A', subEventId: 'walk' });
    open({ mode: 'Tournament', canEdit: true });
    await load();
    const target = generated ? 1 : 0;
    const command = view.subEventMenuItems(view.items()[target])
      .find((entry: any) => entry.context?.action === 'start-tournament');
    view.onSubEventMenuSelect({ context: command.context, sourceEvent: new Event('click') });
    await confirm.mock.lastCall![0].onConfirm();
    const current = view.slotSections()[target].slot.currentStage;
    expect(current).toMatchObject({ status: 'A', totalStages: 1 });
    expect(activity.emitActivityEventRuntimeSync.mock.lastCall![0].currentStage)
      .toEqual(generated ? undefined : current);
  });

  it('uses the server stage id for a missing selection id and ignores a missing result id', async () => {
    const { view, activity } = await runtime();
    const context = { sourceId: 'morning', subEventId: null, subEventIndex: 0, nextStatus: 'A' };
    view.patchSubEventStageActionResult(context, {});
    expect(activity.emitActivityEventRuntimeSync).not.toHaveBeenCalled();
    view.patchSubEventStageActionResult(context, { subEventId: 'walk' });
    expect(view.items()[0].stageStatus).toBe('A');
  });

  it('updates stage metadata, header and runtime counters only for the confirmed event', async () => {
    const { confirmation, api, item, activity, view, section } = await runtime();
    api.applyStageAction.mockResolvedValue({
      stageStatus: 'A', subEventId: 'walk', stageStatusReason: ' started ', stageStatusUpdatedAt: start, stageResultRevision: 4.9, autoInviter: true
    });
    const before = view.slotSections();
    await confirmation()();
    expect(api.applyStageAction).toHaveBeenCalledWith({
      userId: 'alice', sourceId: 'trip', slotSourceId: 'morning', subEventId: 'walk',
      subEventIndex: 0, action: 'start-tournament', reason: 'tournament-started'
    });
    expect(item.stageStatus).toBe('RS');
    expect(view.items()[0]).toMatchObject({ stageStatus: 'A', stageStatusReason: 'started', stageResultRevision: 4, stageStatusUpdatedAt: start });
    expect(view.event().autoInviter).toBe(true);
    expect(view.slotSections()).not.toBe(before);
    expect(section.items[0]).toBe(item);
    expect(view.slotSections()[0].items[0]).toBe(view.items()[0]);
    expect(activity.emitActivityEventRuntimeSync).toHaveBeenCalledWith(expect.objectContaining({
      eventId: 'trip', subEventId: 'walk', activityDelta: 0, source: 'stage'
    }));
  });

  it.each(['event', 'viewer'])('never applies a late stage response after the %s changed', async change => {
    const { confirmation, api, item, activity, view, open, profile } = await runtime();
    const write = deferred();
    api.applyStageAction.mockReturnValue(write.promise);
    const pending = confirmation()();
    expect(api.applyStageAction).toHaveBeenCalledOnce();
    if (change === 'event') open({ eventId: 'other' });
    else profile.set({ id: 'bob' });
    write.finish({ stageStatus: 'A', subEventId: 'walk', autoInviter: true });
    await pending;
    expect(item.stageStatus).toBe('RS');
    expect(view.event()?.autoInviter).not.toBe(true);
    expect(activity.emitActivityEventRuntimeSync).not.toHaveBeenCalled();
  });

  it.each([null, { stageStatus: 'E' }])('reports a rejected transition for %j', async response => {
    const { confirmation, api, item, activity } = await runtime();
    api.applyStageAction.mockResolvedValue(response);
    await expect(confirmation()()).rejects.toThrow('Stage action was not applied.');
    expect(item.stageStatus).toBe('RS');
    expect(activity.emitActivityEventRuntimeSync).not.toHaveBeenCalled();
  });

  it.each([{ subEventId: 'other' }, { subEventIndex: 1 }])('ignores a stage result for another target %j', async response => {
    const { confirmation, api, item, activity } = await runtime();
    api.applyStageAction.mockResolvedValue({ ...response, stageStatus: 'A' });
    await confirmation()();
    expect(item.stageStatus).toBe('RS');
    expect(activity.emitActivityEventRuntimeSync).not.toHaveBeenCalled();
  });

  it('uses the action and expected revision from the real Mingle menu', async () => {
    const { mingle, confirmation, context } = await runtime('Mingle');
    const startAction = context('mingle-runtime');
    mingle.applyAction.mockResolvedValue({ status: 'ROUND' });
    await confirmation()();
    expect(mingle.applyAction).toHaveBeenCalledWith('trip', 'alice', startAction.backendAction, 0);
  });

  it.each([
    [new HttpErrorResponse({ status: 0 }), 'mingle.error.service.unavailable'],
    [new HttpErrorResponse({ status: 502 }), 'mingle.error.service.unavailable'],
    [new HttpErrorResponse({ status: 503 }), 'mingle.error.service.unavailable'],
    [new HttpErrorResponse({ status: 504 }), 'mingle.error.service.unavailable'],
    [new HttpErrorResponse({ status: 409, error: { code: 'MINGLE_STATE_CHANGED' } }), 'mingle.error.state.changed'],
    [{ code: 'MINGLE_MEMBERS_INSUFFICIENT', parameters: { count: 2, name: 'Team', unused: null } }, 'mingle.error.members.insufficient'],
    [null, 'mingle.error.action.failed'], [{}, 'mingle.error.action.failed']
  ] as const)('maps Mingle failure %# to the localized label', async (failure, message) => {
    const { mingle, confirmation } = await runtime('Mingle');
    mingle.applyAction.mockRejectedValue(failure);
    await expect(confirmation()()).rejects.toThrow(message);
  });
});

describe('runtime confirmation lifecycle', () => {
  it('does not report a Mingle result after the viewer leaves', async () => {
    const { view, confirmation, mingle } = await runtime('Mingle');
    mingle.applyAction.mockResolvedValue(null);
    const apply = confirmation();
    await expect(apply()).rejects.toThrow('mingle.error.action.failed');
    const pending = apply();
    view.close();
    await pending;
  });

  it.each(['Mingle', 'Tournament'])('suppresses a late %s error for another popup', async mode => {
    const { confirmation, mingle, api, open } = await runtime(mode);
    const method = mode === 'Mingle' ? mingle.applyAction : api.applyStageAction;
    method.mockRejectedValue(new Error('offline'));
    const pending = confirmation()();
    open({ eventId: 'other' });
    await pending;
    expect(method).toHaveBeenCalledOnce();
  });

  it('refuses management actions after the right to edit is removed', async () => {
    const { context, store, choose, confirm } = await runtime();
    const action = context('stage-status', 'start-tournament');
    store.updateEventSubeventsEditorAction('trip', 'view');
    choose(action);
    expect(confirm).not.toHaveBeenCalled();
  });
});

async function slots() {
  const ui = popup();
  const item = { ...hike, optional: true, membersAccepted: 4, membersPending: 2, groupsPending: 1, carsPending: 1 };
  const sibling = { ...item, id: 'later', startAt: end };
  ui.api.loadSubEventsById.mockResolvedValue({
    mode: 'Casual', slots: [slot('am', [item, sibling]), slot('pm', [{ ...item }])], canAccessResources: true,
    total: 24, nextCursor: 'second'
  });
  ui.open();
  await ui.load();
  const sections = ui.view.slotSections();
  const parent = {
    syncVisibleItems: vi.fn(), reload: vi.fn(), patchVisibleItem: vi.fn(),
    sourceItemSnapshot: vi.fn((id: string) => id === 'am' ? sections[0] : sections[1])
  };
  const children = sections.map((section: any) => ({
    syncVisibleItems: vi.fn(), patchVisibleItem: vi.fn(), sourceItemSnapshot: vi.fn(() => section.items[0])
  }));
  ui.view.subeventsSmartList = parent;
  ui.view.slotSectionSmartLists = { get: (index: number) => children[index], toArray: () => children };
  const eventSync = ui.activity.emitActivityEventRuntimeSync;
  const patch = (change: object, revision = 1) => {
    ui.resources.subEventResourceMetricsUpdate.set({ ownerId: 'am', subEventId: 'walk', revision, ...change });
    ui.tick();
  };
  return { ...ui, sections, parent, children, item, sibling, patch, eventSync };
}

describe('subevent list synchronization', () => {
  it.each([
    [{ stageStatus: 'RS' }, true], [{ stageStatus: 'A' }, true],
    [{ stageStatus: 'A', stageStatusUpdatedAt: start }, false],
    [{ stageStatus: 'A', stageFinalizedAt: end }, false],
    [{ stageStatus: 'F' }, false], [{ stageStatus: 'S' }, false], [{}, true]
  ] as const)('checks later stages in chronological order for %o', async (later, allowed) => {
    const { api, load, open, view } = popup();
    const first = { ...hike, stageStatus: 'F' };
    const second = { ...hike, id: 'later', startAt: end, ...later };
    api.loadSubEventsById.mockResolvedValue({
      mode: 'Tournament', slots: [slot('am', [second, first])], canAccessResources: true
    });
    open({ mode: 'Tournament', canEdit: true });
    await load();
    const card = new RowViewPipe().transform(first, view.subEventRow, null) as () => { menuIds: string };
    expect(card().menuIds.includes('reopen-scores')).toBe(allowed);
    const changed = allowed ? 'S' : 'RS';
    view.patchSubEventStageActionResult({
      sourceId: 'am', subEventId: 'later', subEventIndex: 1, nextStatus: changed
    }, { subEventId: 'later' });
    expect(card().menuIds.includes('reopen-scores')).toBe(!allowed);
  });

  it('patches the loaded reference when a direct page has no converted source', async () => {
    const { parent, children, activity, tick, item, sections } = await slots();
    parent.sourceItemSnapshot.mockReturnValue(undefined);
    children[0].sourceItemSnapshot.mockReturnValue(undefined);
    activity.activityMembersSync.set({ id: 'am:walk', updatedMs: 1, acceptedMembers: 8, pendingMembers: 0 });
    tick();
    const [match, patch] = children[0].patchVisibleItem.mock.calls[0];
    expect(parent.patchVisibleItem.mock.calls[0][0](sections[0])).toBe(true);
    expect(match(item)).toBe(true);
    expect(match(sections[1].items[0])).toBe(false);
    expect(patch(item)).toMatchObject({ membersAccepted: 8, membersPending: 0 });
  });

  it('keeps projected rows and chronological menu positions when only one counter changes', async () => {
    const { view, activity, tick, sibling, sections } = await slots();
    const pipe = new RowViewPipe();
    const sameSlot = pipe.transform(sibling, view.subEventRow, null);
    const otherSlot = pipe.transform(sections[1].items[0], view.subEventRow, null);
    const before = [sameSlot(), otherSlot()];
    activity.activityMembersSync.set({ id: 'am:walk', updatedMs: 1, acceptedMembers: 5, pendingMembers: 3 });
    tick();
    const updated = view.slotSections()[0].items[0];
    expect(view.subEventMenuItems(updated).at(-1).context.subEventIndex).toBe(0);
    expect(view.subEventMenuItems(sibling).at(-1).context.subEventIndex).toBe(1);
    expect(sameSlot()).toBe(before[0]);
    expect(otherSlot()).toBe(before[1]);
  });

  it('updates only the selected member list, sharing untouched sections and sibling cards', async () => {
    const { view, activity, tick, item, sibling, sections, parent, children, eventSync } = await slots();
    activity.activityMembersSync.set({ id: 'am:walk', updatedMs: 1, acceptedMembers: 5, pendingMembers: 1 });
    tick();
    const [changed, untouched] = view.slotSections();
    expect(changed.items[0]).toMatchObject({ membersAccepted: 5, membersPending: 1 });
    expect(item.membersAccepted).toBe(4);
    expect(changed.items[1]).toBe(sibling);
    expect(changed.slot.subEventItems).toBe(changed.items);
    expect(view.items()[0]).toBe(changed.items[0]);
    expect(eventSync).toHaveBeenCalledWith({ eventId: 'trip', subEventId: 'walk', activityDelta: -1, source: 'members' });
    expect(parent.sourceItemSnapshot).toHaveBeenCalledWith('am');
    expect(parent.patchVisibleItem).toHaveBeenCalledOnce();
    expect(children[0].sourceItemSnapshot).toHaveBeenCalledWith('am:walk');
    expect(children[0].patchVisibleItem).toHaveBeenCalledOnce();
    expect(children[1].sourceItemSnapshot).not.toHaveBeenCalled();
    expect(children[1].patchVisibleItem).not.toHaveBeenCalled();
    expect(untouched).toBe(sections[1]);
  });

  it('forwards a single keyed update to each SmartList without invoking predicate lookup', async () => {
    const { activity, view, sections, tick } = await slots();
    const parent = { patchVisibleItemByKey: vi.fn() };
    const child = { patchVisibleItemByKey: vi.fn() };
    view.subeventsSmartList = parent;
    view.slotSectionSmartLists = { get: vi.fn((index: number) => index === 1 ? child : null) };
    activity.activityMembersSync.set({ id: 'pm:walk', updatedMs: 1, acceptedMembers: 8, pendingMembers: 2 });
    tick();
    expect(parent.patchVisibleItemByKey).toHaveBeenCalledExactlyOnceWith('pm', expect.any(Function));
    expect(child.patchVisibleItemByKey).toHaveBeenCalledExactlyOnceWith('pm:walk', expect.any(Function));
    expect(parent.patchVisibleItemByKey.mock.calls[0][1]()).toBe(view.slotSections()[1]);
    expect(child.patchVisibleItemByKey.mock.calls[0][1]()).toBe(view.items()[2]);
    expect(view.slotSections()[0]).toBe(sections[0]);
    expect(view.items()[2].membersAccepted).toBe(8);
  });

  it('keeps list identities and suppresses redundant member updates', async () => {
    const { activity, eventSync, tick, sections, view, parent } = await slots();
    for (const [index, id] of ['', 'other', 'am:walk'].entries()) {
      activity.activityMembersSync.set({ id, updatedMs: index + 1, acceptedMembers: 4, pendingMembers: 2 });
      tick();
    }
    expect(view.slotSections()).toBe(sections);
    expect(parent.syncVisibleItems).not.toHaveBeenCalled();
    expect(parent.patchVisibleItem).not.toHaveBeenCalled();
    expect(eventSync).not.toHaveBeenCalled();
  });

  it('keeps unrelated tournament sections intact and reports the supplied group delta', async () => {
    const { store, tick, view, sections, eventSync } = await slots();
    const update = { eventId: 'trip', slotId: 'am', stageId: 'walk', groupsCount: 6, groupsPending: 4, groupsPendingDelta: 3 };
    store.emitEventTournamentGroupsUpdate({ ...update, eventId: 'old' });
    tick();
    store.emitEventTournamentGroupsUpdate({ ...update, stageId: 'unknown' });
    tick();
    expect(view.slotSections()).toBe(sections);
    store.emitEventTournamentGroupsUpdate(update);
    tick();
    expect(view.items()[0]).toMatchObject({ groupsCount: 6, groupsPending: 4 });
    expect(eventSync).toHaveBeenCalledWith({ eventId: 'trip', subEventId: 'walk', activityDelta: 3, source: 'groups' });
    expect(view.slotSections()[1]).toBe(sections[1]);
    const before = view.slotSections();
    store.emitEventTournamentGroupsUpdate({ ...update, groupsPendingDelta: 1 });
    tick();
    expect(view.slotSections()).toBe(before);
    expect(eventSync).toHaveBeenLastCalledWith({ eventId: 'trip', subEventId: 'walk', activityDelta: 1, source: 'groups' });
  });

  it('forwards a Mingle round update even when the stage is outside the current list', async () => {
    const { store, view, activity, tick } = await runtime('Mingle');
    const before = view.slotSections();
    store.emitEventTournamentGroupsUpdate({
      eventId: 'trip', stageId: 'mingle-round-4', groupsCount: 1, groupsPending: 3, groupsPendingDelta: 1
    });
    tick();
    expect(view.slotSections()).toBe(before);
    expect(activity.emitActivityEventRuntimeSync).toHaveBeenCalledWith(expect.objectContaining({
      source: 'groups', subEventId: 'mingle-round-4', activityDelta: 1
    }));
  });

  it('infers resource activity from pending totals while retaining sibling references', async () => {
    const { item, sibling, sections, view, eventSync, patch } = await slots();
    const metrics = {
      carsPending: 2, carsAccepted: 4, carsCapacityMin: 1, carsCapacityMax: 7,
      suppliesPending: 3, suppliesAccepted: 1, suppliesCapacityMin: 0, suppliesCapacityMax: 4,
      accommodationPending: 1, accommodationAccepted: 0, accommodationCapacityMin: 2, accommodationCapacityMax: 6
    };
    patch({ subEvent: metrics });
    expect(view.items()[0]).toMatchObject(metrics);
    expect(item.carsPending).toBe(1);
    expect(view.items()[1]).toBe(sibling);
    expect(eventSync).toHaveBeenCalledWith({ eventId: 'trip', subEventId: 'walk', activityDelta: 5, source: 'resources' });
    expect(view.slotSections()[1]).toBe(sections[1]);
    const before = view.slotSections();
    patch({ subEvent: metrics }, 2);
    expect(view.slotSections()).toBe(before);
    expect(eventSync).toHaveBeenCalledOnce();
  });

  it('consumes an explicit resource delta only once and only for a matching resource', async () => {
    const { resources, item, eventSync, patch, view, sections } = await slots();
    const consume = resources.consumeSubEventResourceActivityDelta;
    for (const [index, change] of [{ ownerId: '' }, { subEventId: '' }, { ownerId: 'other' }].entries()) {
      patch({ ...change, activityDelta: 2, subEvent: item }, index + 1);
    }
    expect(consume).not.toHaveBeenCalled();
    patch({ activityDelta: 2, subEvent: item }, 4);
    patch({ activityDelta: 2, subEvent: item }, 4);
    expect(consume).toHaveBeenCalledExactlyOnceWith(4);
    consume.mockReturnValue(false);
    patch({ activityDelta: 2, subEvent: item }, 5);
    expect(eventSync).toHaveBeenCalledExactlyOnceWith({ eventId: 'trip', subEventId: 'walk', activityDelta: 2, source: 'resources' });
    expect(view.slotSections()).toBe(sections);
  });

  it('starts a new transport counter at zero and consumes a zero delta without forwarding it', async () => {
    const { activity, eventSync, patch, tick, view, item } = await slots();
    patch({ activityDelta: 0, subEvent: { ...item, carsPending: undefined } });
    expect(eventSync).not.toHaveBeenCalled();
    activity.activityResourceMemberDeltaSync.set({
      ownerId: 'am', subEventId: 'walk', resourceType: 'Transport', pendingMemberDelta: 1, updatedMs: 1
    });
    tick();
    expect(view.items()[0].carsPending).toBe(1);
    expect(eventSync).toHaveBeenCalledExactlyOnceWith({
      eventId: 'trip', subEventId: 'walk', activityDelta: 1, source: 'resources'
    });
  });

  it('ignores an unknown resource type without changing either badge', async () => {
    const { view, activity, tick, sections, eventSync } = await slots();
    activity.activityResourceMemberDeltaSync.set({
      ownerId: 'am', subEventId: 'walk', resourceType: 'unknown', pendingMemberDelta: 1, updatedMs: 1
    });
    tick();
    expect(view.slotSections()).toBe(sections);
    expect(eventSync).not.toHaveBeenCalled();
  });

  it.each([['Transport', 'cars'], ['Accommodation', 'accommodation'], ['Supplies', 'supplies']])(
    'applies %s member deltas with nonnegative counts and stable unrelated slots', async (resourceType, field) => {
      const { view, activity, tick, sections, eventSync } = await slots();
      const change = {
        ownerId: 'am', subEventId: 'walk', resourceType, acceptedMemberDelta: 3, pendingMemberDelta: 2,
        capacityMinDelta: -1, capacityMaxDelta: 4, updatedMs: 1
      };
      activity.activityResourceMemberDeltaSync.set(change);
      tick();
      expect(view.items()[0]).toMatchObject({
        [field + 'Accepted']: 3, [field + 'Pending']: field === 'cars' ? 3 : 2,
        [field + 'CapacityMin']: 0, [field + 'CapacityMax']: 4
      });
      expect(eventSync).toHaveBeenCalledWith({ eventId: 'trip', subEventId: 'walk', activityDelta: 2, source: 'resources' });
      expect(view.slotSections()[1]).toBe(sections[1]);
      activity.activityResourceMemberDeltaSync.set({ ...change, updatedMs: 2, acceptedMemberDelta: -5, pendingMemberDelta: -1 });
      tick();
      expect(view.items()[0][field + 'Accepted']).toBe(0);
    }
  );

  it('ignores incomplete and empty resource member deltas and does not apply closed updates on reopen', async () => {
    const { view, activity, tick, sections, open, eventSync } = await slots();
    for (const [index, change] of [{}, { ownerId: 'am' }, { ownerId: 'am', subEventId: 'walk' },
      { ownerId: 'other', subEventId: 'walk', capacityMaxDelta: 1 }].entries()) {
      activity.activityResourceMemberDeltaSync.set({ ...change, resourceType: 'Transport', updatedMs: index + 1 });
      tick();
    }
    expect(view.slotSections()).toBe(sections);
    view.close();
    tick();
    activity.activityResourceMemberDeltaSync.set({
      ownerId: 'am', subEventId: 'walk', acceptedMemberDelta: 1, resourceType: 'Transport', updatedMs: 5
    });
    tick();
    open();
    expect(eventSync).not.toHaveBeenCalled();
  });
});

it('preserves server pagination when live changes affect only a loaded subset of slots', async () => {
  const { activity, tick, parent, load, sections } = await slots();
  const other = sections[1].items[0];
  const readId = vi.fn(() => 'walk');
  const readTime = vi.fn(() => start);
  Object.defineProperties(other, {
    id: { get: readId }, startAt: { get: readTime }
  });
  tick();
  readId.mockClear();
  readTime.mockClear();
  activity.activityMembersSync.set({ id: 'am:walk', updatedMs: 1, acceptedMembers: 6, pendingMembers: 0 });
  tick();
  expect(parent.syncVisibleItems).not.toHaveBeenCalled();
  expect(parent.patchVisibleItem).toHaveBeenCalledOnce();
  expect(readId).not.toHaveBeenCalled();
  expect(readTime).not.toHaveBeenCalled();
  expect(await load()).toMatchObject({ total: 24, nextCursor: 'second' });
});

describe('subevent actions and nested lists', () => {
  it('routes the optional member menu to its slot with capacity including pending members', async () => {
    const { choose, menu, ensureMembers, navigation, resources } = await runtime('Casual');
    choose(menu().find((action: any) => action.id === 'members').context);
    expect(ensureMembers).toHaveBeenCalledOnce();
    expect(navigation).toHaveBeenCalledWith(expect.objectContaining({
      type: 'members', ownerId: 'morning:walk', ownerType: 'subEvent', parentOwnerId: 'morning',
      eventId: 'morning', subEventId: 'walk', subtitle: 'Walk', canManage: true,
      acceptedMembers: 4, pendingMembers: 2, capacityTotal: 6, metricIdentity: expect.stringContaining('morning:walk')
    }));
    expect(resources.requestSubEventResourcePopup).not.toHaveBeenCalled();
  });

  it('handles incomplete member routes without opening an ownerless list', async () => {
    const { choose, context, navigation } = await runtime('Casual', {
      membersAccepted: -1, membersPending: NaN, capacityMax: 3, name: ' '
    });
    const member = context('resource');
    choose({ ...member, sourceId: null, item: {} });
    expect(navigation).not.toHaveBeenCalled();
    choose({ ...member, item: { id: 'walk' } });
    expect(navigation).toHaveBeenCalledWith(expect.objectContaining({ subtitle: 'Weekend' }));
    choose({ ...member, sourceId: null });
    expect(navigation).toHaveBeenCalledWith(expect.objectContaining({
      ownerId: 'walk', metricIdentity: '', acceptedMembers: 0, pendingMembers: 0, capacityTotal: 3, subtitle: 'Weekend'
    }));
  });

  it.each(['Transport', 'Accommodation', 'Supplies'])('opens %s for the selected subevent only', async type => {
    const { menu, choose, resources, item, navigation } = await runtime('Casual', { eventId: 'occurrence' });
    const context = menu().find((action: any) => action.id === type.toLowerCase()).context;
    choose({ ...context, sourceId: ' ' });
    expect(resources.requestSubEventResourcePopup).not.toHaveBeenCalled();
    choose(context);
    expect(resources.requestSubEventResourcePopup).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      type, ownerId: 'morning', eventId: 'occurrence', subEventId: 'walk', subEventIndex: 0,
      parentTitle: 'Weekend', popupHeader: expect.objectContaining({ title: expect.stringMatching(/Weekend.*Walk/), subtitle: expect.any(String) }),
      subEventHeader: expect.objectContaining({ name: 'Walk', location: 'Park', startAt: item.startAt, endAt: item.endAt })
    }));
    expect(navigation).not.toHaveBeenCalled();
  });

  it('loads one resource host per opening, with nested dialogs gated by their own state', () => {
    const { resources, open, view, tick } = popup();
    resources.subEventResourcePopupRequest.set({ ownerId: 'am' });
    resources.assetExplorePopupRef.set({});
    resources.assetExploreOnlyRef.set(true);
    resources.supplyPopupRef.set({});
    tick();
    expect(resources.ensureEventResourcePopupLoaded).not.toHaveBeenCalled();
    open();
    expect(resources.ensureEventResourcePopupLoaded).toHaveBeenCalledOnce();
    expect(resources.ensureEventResourceAssetExploreLoaded).toHaveBeenCalledOnce();
    expect(resources.ensureEventSupplyContributionsPopupLoaded).not.toHaveBeenCalled();
    expect(view.shouldHostSupplyContributionsPopup()).toBe(false);
    resources.popupContextRef.set({ origin: 'subEventResource' });
    resources.subEventResourcePopupRequest.set(null);
    resources.assetExploreOnlyRef.set(false);
    tick();
    expect(view.shouldHostSupplyContributionsPopup()).toBe(true);
    expect(resources.ensureEventSupplyContributionsPopupLoaded).toHaveBeenCalledOnce();
    expect(resources.ensureEventResourcePopupLoaded).toHaveBeenCalledOnce();
    resources.popupContextRef.set({ origin: 'other' });
    tick();
    expect(view.shouldHostResourcePopup()).toBe(false);
    resources.popupContextRef.set({ origin: 'subEventResource' });
    tick();
    expect(resources.ensureEventResourcePopupLoaded).toHaveBeenCalledTimes(2);
  });

  it('uses the parent event for resources when the activity has no explicit event id', async () => {
    const { menu, choose, resources } = await runtime('Casual');
    choose(menu().find((action: any) => action.id === 'supplies').context);
    expect(resources.requestSubEventResourcePopup).toHaveBeenCalledWith(expect.objectContaining({
      eventId: 'trip', ownerId: 'morning', subEventId: 'walk'
    }));
  });

  it('opens a resource without an individual date or name using the event header', async () => {
    const { menu, choose, resources } = await runtime('Casual', {
      eventId: ' ', id: undefined, name: undefined, startAt: undefined, endAt: undefined
    });
    const target = menu().find((action: any) => action.id === 'supplies').context;
    choose({ ...target, sourceId: null });
    expect(resources.requestSubEventResourcePopup).not.toHaveBeenCalled();
    choose(target);
    expect(resources.requestSubEventResourcePopup).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      type: 'Supplies', ownerId: 'morning', eventId: 'morning', subEventId: '',
      popupHeader: { title: 'Weekend', subtitle: null }
    }));
  });

  it('provides chronological dashboard defaults for unnamed and undated stages', async () => {
    const { api, load, open, view, store } = popup();
    const stage = { id: ' ', name: ' ', startAt: start };
    api.loadSubEventsById.mockResolvedValue({
      mode: 'Tournament', slots: [{ ...slot('am'), subEventItems: [{}, stage] }], canAccessResources: true
    });
    open({ canEdit: true });
    await load();
    view.ngDoCheck();
    vi.spyOn(store, 'ensureEventTournamentGroupsPopupLoaded').mockResolvedValue();
    const context = view.subEventMenuItems(stage).at(-1).context;
    view.onSubEventMenuSelect({ context: { ...context, parentEventId: undefined }, sourceEvent: new Event('click') });
    const dashboard = store.eventTournamentGroupsPopup();
    expect(dashboard?.selectedStageId).toBeNull();
    expect(dashboard?.stages).toMatchObject([
      { subEventId: 'stage-1', title: 'Stage 1', startAt: start, endAt: '', advancePerGroup: 0 },
      { subEventId: 'stage-2', title: 'Stage 2', description: '', location: '', startAt: '', endAt: '',
        stageStatus: '', leaderboardType: 'Score', advancePerGroup: 0 }
    ]);
  });

  it('passes the chosen tournament stage and its slot to the group dashboard', async () => {
    const { store, tick, context, choose } = await runtime('Tournament', {
      description: ' Opening ', tournamentAdvancePerGroup: 2.8, tournamentLeaderboardType: 'Fifa'
    });
    const ensure = vi.spyOn(store, 'ensureEventTournamentGroupsPopupLoaded').mockResolvedValue();
    const dashboard = context('stage-dashboard');
    choose({ ...dashboard, parentEventId: ' ' });
    expect(store.eventTournamentGroupsPopup()).toBeNull();
    choose({ ...dashboard, item: {} });
    expect(store.eventTournamentGroupsPopup()?.stages).toEqual([]);
    choose(dashboard);
    tick();
    expect(ensure).toHaveBeenCalledOnce();
    expect(store.eventTournamentGroupsPopup()).toMatchObject({
      eventId: 'trip', slotId: 'morning', title: 'Weekend', mode: 'Tournament', canManage: true, selectedStageId: 'walk',
      stages: [{ subEventId: 'walk', title: 'Walk', stageNumber: 1, description: 'Opening', location: 'Park',
        stageStatus: 'RS', leaderboardType: 'Fifa', advancePerGroup: 2, groups: [] }]
    });
  });

  it('uses the same menu and slot identity for cards, cache keys and row actions', async () => {
    const { view, section, item, menu } = await runtime('Casual');
    const { config, toneClass, loadPage } = view.sectionView(section);
    expect(view.sectionView(section).loadPage).toBe(loadPage);
    expect(toneClass['event-subevents-slot-section--flat']).toBe(false);
    expect(config.showGroupMarker()).toBe(false);
    expect(config.emptyDescription()).toContain('upcoming');
    expect(config.groupBy(item)).toContain(section.title);
    expect(config.groupBy({})).toBe('Sub events');
    expect(config.menuItems({})).toEqual([]);
    expect(config.menuItems({ item })).toEqual(menu());
    expect(config.trackBy(0, item)).toBe('morning:walk');
    expect(config.cacheable.identity(item, 0)).toBe('morning:walk');
    expect(view.trackBySubEventItem(2, {})).toBe('subevent-3');
    const row = view.subEventRow(item, 'First');
    expect(row.menuIds.split('\n')).toEqual(menu().map((entry: any) => entry.id));
    expect(row.card).toMatchObject({ id: 'morning:walk', title: 'Walk', menuBadgeCount: 2 });
  });

  it('reads the latest cards through an existing paged section loader and drops closed slots', async () => {
    const { view, sections, activity, tick, item, sibling } = await slots();
    const loader = view.sectionView(sections[0]).loadPage;
    const page = (query: object) => new Promise<any>((next, error) => loader(query).subscribe({ next, error }));
    expect(await page({ pageSize: 1 })).toEqual({ items: [item], total: 2, nextCursor: '1' });
    expect(await page({ pageSize: 1, page: 1 })).toEqual({ items: [sibling], total: 2, nextCursor: null });
    activity.activityMembersSync.set({ id: 'am:walk', updatedMs: 1, acceptedMembers: 8, pendingMembers: 0 });
    tick();
    expect((await page({})).items[0].membersAccepted).toBe(8);
    view.close();
    tick();
    expect(await page({})).toEqual(empty);
    expect(view.sectionView(sections[0]).loadPage).toBeDefined();
  });

  it('resolves the current calendar stage by owner and id even with a preceding optional item', async () => {
    const { api, load, open, view } = popup();
    const stage = { ...hike, stageStatus: 'F', optional: false, tournamentLeaderboardType: 'Score' };
    const source = (id: string, status: string) => ({
      ...slot(id), currentStage: { ...hike, stageNumber: 1, totalStages: 1 },
      subEventItems: [{ ...hike, optional: true, id: 'optional' }, { ...stage, stageStatus: status }]
    });
    api.loadSubEventsById.mockResolvedValue({
      slots: [source('first', 'F'), source('second', 'S'), { ...source('third', 'F'), subEventItems: [] }],
      mode: 'Tournament'
    });
    open();
    const { items } = await load();
    const key = view.smartListConfig.calendar.badgeColors.resolveKey;
    expect(key(items[0])).toBe('stage-finalized');
    expect(key(items[1])).toBe('stage-suspended');
    expect(key(items[2])).toBe(items[2].tone);
  });

  it.each([true, false])('renders a flat list with a sticky header only for the current stage (%s)', async current => {
    const { api, load, open, view } = popup();
    api.loadSubEventsById.mockResolvedValue({
      slots: [{ id: 'trip', parentEventId: 'trip', currentStage: current ? { ...hike, stageNumber: 1, totalStages: 1 } : null,
        subEventItems: [hike] }], canAccessResources: false
    });
    open();
    const { items: [section] } = await load();
    const { config, toneClass } = view.sectionView(section);
    expect(toneClass['event-subevents-slot-section--flat']).toBe(true);
    expect(config.showStickyHeader).toBe(current);
    if (current) expect(config.groupBy(hike)).toContain('Walk');
    expect(config.showGroupMarker()).toBe(false);
    expect(config.emptyDescription()).toContain('upcoming');
    expect(config.menuItems({})).toEqual([]);
    expect(config.menuItems({ item: hike })).toEqual([]);
    expect(config.trackBy(0, hike)).toBe('trip:walk');
    expect(config.cacheable.identity(hike, 0)).toBe('trip:walk');
    expect(view.subEventRow(hike, null)).toMatchObject({ menuIds: '', card: { title: 'Walk', menuBadgeCount: null } });
  });
});

describe('subevent editor preview', () => {
  const definition = {
    id: 'walk', name: ' Walk together ', description: ' Meet up ', location: 'Park', timing: 'During' as const,
    durationMinutes: 45, offsetMinutes: 5, optional: true, capacityMin: 1, capacityMax: 10
  };
  const draft = { eventId: 'trip', mode: 'Casual' as const, startAtIso: start, endAtIso: end, definitions: [definition] };
  const at = (minutes: number) => new Date(Date.parse(start) + minutes * 60_000).toISOString();

  it('ignores a preview for a different event even when the editor is mounted', async () => {
    const { view, sections, parent } = await slots();
    view.applySubEventDefinitionsDraftPreview({ ...draft, action: 'preview', eventId: 'other' });
    expect(view.slotSections()).toBe(sections);
    expect(parent.syncVisibleItems).not.toHaveBeenCalled();
  });

  it('positions parallel and sequential activities and keeps the existing member counts', async () => {
    const { store, tick, view, parent, children } = await slots();
    store.emitEventSubeventsDefinitionDraftPreview({ ...draft, definitions: [
      definition,
      { ...definition, id: 'second', name: 'Parallel', offsetMinutes: 10, durationMinutes: 30 },
      { ...definition, id: 'third', name: 'Next', timing: 'After', offsetMinutes: 15 }
    ] });
    tick();
    expect(view.items()).toMatchObject([
      { id: 'walk', name: 'Walk together', description: 'Meet up', startAt: at(5), endAt: at(50),
        optional: true, membersAccepted: 4, membersPending: 2, groupsPending: 1, carsPending: 1 },
      { id: 'second', startAt: at(15), endAt: at(45), membersAccepted: 0, membersPending: 0 },
      { id: 'third', startAt: at(60), endAt: at(105), slotStartOffsetMinutes: 60, slotDurationMinutes: 45 }
    ]);
    expect(view.slotSections()).toHaveLength(1);
    expect(view.slotSections()[0].items).toBe(view.items());
    expect(parent.syncVisibleItems).toHaveBeenCalledWith(view.slotSections(), expect.objectContaining({ total: 1, nextCursor: null }));
    const [sections, list] = parent.syncVisibleItems.mock.calls[0];
    expect(list.trackBy(0, sections[0])).toBe('trip');
    expect(list.equals(sections[0], view.slotSections()[0])).toBe(true);
    const [items, options] = children[0].syncVisibleItems.mock.calls[0];
    expect(options.total).toBe(3);
    expect(options.trackBy(1, items[1])).toBe('trip:second');
    expect(options.equals(items[0], items[1])).toBe(false);
  });

  it('keeps tournament stages required and retains existing status while initializing new stages', async () => {
    const { store, view, tick } = await runtime('Tournament', { stageStatus: 'F', stageStatusReason: 'finalized' });
    store.emitEventSubeventsDefinitionDraftPreview({ ...draft, mode: 'Tournament', definitions: [
      definition, { ...definition, id: 'next', name: ' ', tournamentLeaderboardType: 'Fifa' }
    ] });
    tick();
    expect(view.items()).toMatchObject([
      { optional: false, stageStatus: 'F', stageStatusReason: 'finalized' },
      { optional: false, name: 'Sub Event 2', stageStatus: 'RS', stageStatusReason: 'awaiting-tournament-start',
        tournamentLeaderboardType: 'Fifa' }
    ]);
    store.emitEventSubeventsDefinitionDraftPreview(draft);
    tick();
    expect(view.items()[0]).toMatchObject({ optional: true, stageStatus: undefined, stageStatusReason: undefined });
  });

  it('ignores a foreign draft or generated slots and clears the section if all definitions are removed', async () => {
    const { store, view, tick, sections, parent, load } = await slots();
    for (const change of [{ eventId: 'other' }, { slotsEnabled: true }]) {
      store.emitEventSubeventsDefinitionDraftPreview({ ...draft, ...change });
      tick();
      expect(view.slotSections()).toBe(sections);
    }
    store.emitEventSubeventsDefinitionDraftPreview({ ...draft, definitions: [] });
    tick();
    expect(view.items()).toEqual([]);
    expect(view.slotSections()).toEqual([]);
    expect(await load()).toEqual(empty);
    expect(parent.syncVisibleItems).toHaveBeenCalledExactlyOnceWith([], expect.objectContaining({ total: 0, nextCursor: null }));
  });

  it('reapplies the preview to a late server response and recovers the saved list after discard', async () => {
    const { store, view, api, open, load, tick } = popup();
    const response = deferred();
    api.loadSubEventsById.mockReturnValueOnce(response.promise);
    open();
    const page = load();
    store.emitEventSubeventsDefinitionDraftPreview(draft);
    tick();
    expect(view.items()[0].name).toBe('Walk together');
    response.finish(result('original'));
    expect((await page).items[0].items[0].name).toBe('Walk together');
    expect(view.items()[0].name).toBe('Walk together');
    const before = view.query;
    store.discardEventSubeventsDefinitionDraft('trip');
    tick();
    expect(view.query).not.toBe(before);
    expect((await load()).items[0].items).toEqual([hike]);
    expect(api.loadSubEventsById).toHaveBeenCalledTimes(2);
  });

  it('keeps the previous flat section identity and existing dates when a draft has no usable anchor', async () => {
    const { open, load, api, store, view, tick } = popup();
    open({ startAtIso: null });
    api.loadSubEventsById.mockResolvedValue({
      slots: [{ id: 'original', parentEventId: 'trip', subEventItems: [hike] }]
    });
    await load();
    store.emitEventSubeventsDefinitionDraftPreview({
      ...draft, startAtIso: null, definitions: [definition, { ...definition, id: 'undated' }]
    });
    tick();
    expect(view.slotSections()[0].id).toBe('original');
    expect(view.items()).toMatchObject([
      { startAt: at(0), endAt: at(45) }, { startAt: '', endAt: '' }
    ]);
  });

  it('reloads only the saved event and clears its active preview even with an attached SmartList', async () => {
    const { store, view, tick, parent, load } = await slots();
    store.emitEventSubeventsDefinitionDraftPreview(draft);
    tick();
    store.requestEventSubeventsReload('other');
    tick();
    expect(parent.reload).not.toHaveBeenCalled();
    store.requestEventSubeventsReload('trip');
    tick();
    expect(parent.reload).toHaveBeenCalledOnce();
    await load();
    expect(view.items()[0].name).toBe('Walk');
    store.clearEventSubeventsDefinitionDraft('trip');
    tick();
    expect(parent.reload).toHaveBeenCalledOnce();
  });

  it('invalidates pending pages on a save without an attached SmartList', async () => {
    const { store, open, api, tick, load, view } = popup();
    open();
    const response = deferred();
    api.loadSubEventsById.mockReturnValueOnce(response.promise);
    const page = load();
    const before = view.query;
    store.requestEventSubeventsReload('trip');
    tick();
    expect(view.query).not.toBe(before);
    response.finish(result('stale'));
    expect(await page).toEqual(empty);
    expect((await load()).items[0].id).toBe('first');
  });
});

describe('subevent list transitions', () => {
  it('keeps the active preview through editor permission updates without syncing the list again', async () => {
    const { store, tick, parent, view } = await slots();
    store.emitEventSubeventsDefinitionDraftPreview({ eventId: 'trip', mode: 'Casual', definitions: [] });
    tick();
    store.updateEventSubeventsEditorAction('trip', 'manage');
    tick();
    expect(view.items()).toEqual([]);
    expect(parent.syncVisibleItems).toHaveBeenCalledOnce();
  });

  it('removes tournament actions as soon as the owner profile disappears', async () => {
    const { open, load, api, view, profile } = popup();
    const stage = { ...hike, startAt: '2021-01-01', stageStatus: 'RS' };
    api.loadSubEventsById.mockResolvedValue({
      mode: 'Tournament', slots: [slot('am', [stage])], canAccessResources: true
    });
    open({ resourceOwnerUserId: 'alice' });
    await load();
    const row = () => view.subEventRow(stage, null);
    expect(row().menuIds).toContain('start-tournament');
    profile.set(null);
    expect(row().menuIds).not.toContain('start-tournament');
  });

  it('applies an index-only stage response when it matches the selected stage', async () => {
    const { confirmation, api, view, activity } = await runtime();
    api.applyStageAction.mockResolvedValue({
      stageStatus: 'A', subEventId: null, subEventIndex: 0, stageFinalizedAt: end, stageFinalizedByUserId: 'alice'
    });
    await confirmation()();
    expect(view.items()[0]).toMatchObject({
      stageStatus: 'A', stageFinalizedAt: end, stageFinalizedByUserId: 'alice', stageResultRevision: 0
    });
    expect(activity.emitActivityEventRuntimeSync).toHaveBeenCalledWith(expect.objectContaining({ subEventId: 'walk' }));
  });

  it('publishes the new stage to the parent and nested SmartList without mutating their previous snapshots', async () => {
    const { api, view, section, confirmation } = await runtime('Tournament', {
      optional: false, tournamentLeaderboardType: 'Score'
    });
    const parent = TestBed.createComponent(SmartListComponent<typeof section>);
    const child = TestBed.createComponent(SmartListComponent<typeof hike>);
    parent.componentRef.setInput('config', view.smartListConfig);
    child.componentRef.setInput('config', view.sectionView(section).config);
    parent.detectChanges();
    child.detectChanges();
    const outer = parent.componentInstance;
    const inner = child.componentInstance;
    outer.replaceVisibleItems([section]);
    inner.replaceVisibleItems(section.items);
    view.subeventsSmartList = outer;
    view.slotSectionSmartLists = { get: () => inner };
    const previous = inner.itemsSnapshot();
    const outerChange = vi.fn();
    const innerChange = vi.fn();
    outer.stateChange.subscribe(outerChange);
    inner.stateChange.subscribe(innerChange);
    api.applyStageAction.mockResolvedValue({ stageStatus: 'A', subEventId: 'walk' });
    await confirmation()();
    expect(outerChange).toHaveBeenCalledOnce();
    expect(innerChange).toHaveBeenCalledOnce();
    expect(outer.sourceItemSnapshot('morning')).toBe(view.slotSections()[0]);
    expect(inner.sourceItemSnapshot('morning:walk')).toBe(view.items()[0]);
    expect(inner.itemsSnapshot()[0]).toMatchObject({ stageStatus: 'A' });
    expect(previous[0]).toMatchObject({ stageStatus: 'RS' });
    expect(outer.itemsSnapshot()[0].slot.currentStage.status).toBe('A');
  });

  it('updates the visible stage after a group update replaces the pending card', async () => {
    const { store, tick, api, view, confirmation, item } = await runtime();
    const response = deferred();
    api.applyStageAction.mockReturnValue(response.promise);
    const pending = confirmation()();
    store.emitEventTournamentGroupsUpdate({
      eventId: 'trip', slotId: 'morning', stageId: 'walk', groupsCount: 6, groupsPending: 2, groupsPendingDelta: 2
    });
    tick();
    expect(view.items()[0]).not.toBe(item);
    response.finish({ stageStatus: 'A', subEventId: 'walk', stageStatusUpdatedAt: start, stageResultRevision: 3 });
    await pending;
    const updated = view.items()[0];
    expect(updated).toMatchObject({ stageStatus: 'A', stageResultRevision: 3, groupsCount: 6, groupsPending: 2 });
    expect(view.slotSections()[0].items[0]).toBe(updated);
    expect(item.stageStatus).toBe('RS');
  });

  it('does not apply an old stage confirmation to the same stage ID in a different slot', async () => {
    const { store, api, tick, load, view, confirmation, item, activity } = await runtime();
    const response = deferred();
    api.applyStageAction.mockReturnValue(response.promise);
    const pending = confirmation()();
    store.requestEventSubeventsReload('trip');
    tick();
    api.loadSubEventsById.mockResolvedValue({
      mode: 'Tournament', slots: [slot('evening', [{ ...item }])], canAccessResources: true
    });
    await load();
    response.finish({ stageStatus: 'A', subEventId: 'walk', autoInviter: true });
    await pending;
    expect(view.items()[0].stageStatus).toBe('RS');
    expect(item.stageStatus).toBe('RS');
    expect(view.event().autoInviter).not.toBe(true);
    expect(activity.emitActivityEventRuntimeSync).not.toHaveBeenCalled();
  });

  it('changes the stage badge and available actions at the start and end times', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const now = new Date(start).getTime();
      vi.setSystemTime(now - 1);
      const { view, item, tick } = await runtime('Tournament', { stageStatus: 'A', startAt: start, endAt: end });
      const row = () => view.subEventRow(item, null);
      expect(row().card.mediaEnd.tone).toBe('stage-scheduled');
      vi.setSystemTime(now);
      tick();
      expect(row().card.mediaEnd.tone).toBe('stage-active');
      expect(row().menuIds).not.toContain('close-stage');
      vi.setSystemTime(new Date(end));
      tick();
      expect(row().card.mediaEnd.tone).toBe('stage-blocked');
      view.ngDoCheck();
      vi.setSystemTime(Date.parse(end) + 1);
      tick();
      expect(row().menuIds).toContain('close-stage');
      view.ngDoCheck();
      vi.setSystemTime(Date.parse(end) + 1);
      tick();
      expect(row().menuIds).toContain('close-stage');
    } finally {
      vi.useRealTimers();
    }
  });

  it('hides both menu labels only on small screens and preserves menu choices on resize', () => {
    const { view, open, select } = popup();
    open();
    select({ menu: 'view', view: 'month' });
    select({ menu: 'order', order: 'past' });
    try {
      for (const width of [393, 393, 1320]) {
        vi.stubGlobal('innerWidth', width);
        window.dispatchEvent(new Event('resize'));
        expect(view.viewTrigger()).toMatchObject({ label: 'month', hideLabel: width === 393 });
        expect(view.orderTrigger()).toMatchObject({ label: 'past', hideLabel: width === 393 });
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('does not route missing or unrelated menu events, or old actions after access is removed', async () => {
    const { choose, context, open, navigation, confirm, resources } = await runtime('Casual');
    const member = context('resource');
    choose(null);
    choose({ scope: 'unknown' });
    open({ eventId: 'other' });
    choose(member);
    expect(navigation).not.toHaveBeenCalled();
    expect(confirm).not.toHaveBeenCalled();
    expect(resources.requestSubEventResourcePopup).not.toHaveBeenCalled();
  });

  it('rejects incomplete stage actions before making a request', async () => {
    const { choose, context, api, confirm } = await runtime();
    const action = context('stage-status', 'start-tournament');
    for (const overrides of [{ action: null }, { parentEventId: ' ' }]) {
      choose({ ...action, ...overrides, destructive: true });
      const dialog = confirm.mock.lastCall![0];
      expect(dialog.confirmTone).toBe('danger');
      await expect(dialog.onConfirm()).rejects.toThrow('Missing stage action target.');
    }
    expect(api.applyStageAction).not.toHaveBeenCalled();
  });

  it('keeps event counts and empty list defaults when the request lacks optional metadata', async () => {
    const { api, load, open, view, activity, navigation, select } = popup();
    open({ title: null, startAtIso: null, endAtIso: null, pendingMembers: 0, acceptedMembers: 0, capacityTotal: 0 });
    expect(view.eventPendingMembersCount()).toBe(0);
    activity.activityMembersSyncByOwnerId.set({ trip: { pendingMembers: NaN } });
    expect(view.eventPendingMembersCount()).toBe(0);
    select({ menu: 'context', action: 'members' });
    expect(navigation).toHaveBeenCalledWith(expect.objectContaining({
      subtitle: '', acceptedMembers: 0, pendingMembers: 0, capacityTotal: 0
    }));
    api.loadSubEventsById.mockResolvedValue(null);
    expect(await load({ view: undefined, page: undefined, pageSize: undefined })).toEqual(empty);
    expect(api.loadSubEventsById.mock.lastCall![2].view).toBe('day');
  });

  it('uses chronological indices for actions but keeps card numbering and keys in display order', async () => {
    const { api, open, load, view } = popup();
    const items = [
      { ...hike, id: 'later', startAt: end }, { ...hike }, { ...hike, id: 'undated', startAt: null, endAt: null }
    ];
    api.loadSubEventsById.mockResolvedValue({
      mode: 'Casual', slots: [{ id: 'single', parentEventId: 'trip', subEventItems: items }], canAccessResources: true
    });
    open();
    await load();
    expect(items.map(item => view.subEventMenuItems(item).at(-1).context.subEventIndex)).toEqual([1, 0, 2]);
    expect(items.map(item => view.subEventRow(item, null).card.id)).toEqual(['single:later', 'single:walk', 'single:undated']);
    expect(view.subEventRow({ ...hike }, null).card.id).toBe('walk');
  });
});
