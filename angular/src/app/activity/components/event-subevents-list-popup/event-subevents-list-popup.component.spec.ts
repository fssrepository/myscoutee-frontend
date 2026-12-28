import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DialogStore } from '@fssrepository/myscoutee-components';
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

function popup() {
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
    { provide: I18nService, useValue: { revision: signal(0), translate: (key: string) => key, translateParams: (key: string) => key } },
    { provide: ExplanationGuideService, useValue: { registerContext: register } },
    { provide: DialogStore, useValue: { open: confirm } },
    { provide: WorkspaceUserProfileStore, useValue: { activeUserProfile: profile, activeUserId: () => profile()?.id ?? '', getActiveUserId: () => '' } },
    { provide: ActivityStore, useValue: activity },
    { provide: ActivitiesPopupStore, useValue: { activityEventSave: saved, ensureEventMembersPopupLoaded: ensureMembers } },
    { provide: MemberMenuStore, useValue: { requestActivitiesNavigation: navigation } },
    { provide: MingleStore, useValue: mingle },
    { provide: SubEventResourcePopupStore, useValue: resources }
  ] });
  TestBed.overrideComponent(EventSubeventsListPopupComponent, { set: { imports: [], template: '' } });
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
    expect(item).toMatchObject({ stageStatus: 'A', stageStatusReason: 'started', stageResultRevision: 4, stageStatusUpdatedAt: start });
    expect(view.event().autoInviter).toBe(true);
    expect(view.slotSections()).not.toBe(before);
    expect(section.items[0]).toBe(item);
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
  const parent = { syncVisibleItems: vi.fn(), reload: vi.fn() };
  const children = sections.map(() => ({ syncVisibleItems: vi.fn() }));
  ui.view.subeventsSmartList = parent;
  ui.view.slotSectionSmartLists = { toArray: () => children };
  const eventSync = ui.activity.emitActivityEventRuntimeSync;
  const patch = (change: object, revision = 1) => {
    ui.resources.subEventResourceMetricsUpdate.set({ ownerId: 'am', subEventId: 'walk', revision, ...change });
    ui.tick();
  };
  return { ...ui, sections, parent, children, item, sibling, patch, eventSync };
}

describe('subevent list synchronization', () => {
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
    expect(parent.syncVisibleItems).toHaveBeenCalledOnce();
    expect(children[0].syncVisibleItems).toHaveBeenCalledOnce();
    expect(children[1].syncVisibleItems).not.toHaveBeenCalled();
    expect(untouched).toBe(sections[1]);
  });

  it('keeps list identities and suppresses redundant member updates', async () => {
    const { activity, eventSync, tick, sections, view, parent } = await slots();
    for (const [index, id] of ['', 'other', 'am:walk'].entries()) {
      activity.activityMembersSync.set({ id, updatedMs: index + 1, acceptedMembers: 4, pendingMembers: 2 });
      tick();
    }
    expect(view.slotSections()).toBe(sections);
    expect(parent.syncVisibleItems).not.toHaveBeenCalled();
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
  const { activity, tick, parent } = await slots();
  activity.activityMembersSync.set({ id: 'am:walk', updatedMs: 1, acceptedMembers: 6, pendingMembers: 0 });
  tick();
  const [sections, options] = parent.syncVisibleItems.mock.calls[0];
  expect(options).toMatchObject({ total: 24, nextCursor: 'second' });
  expect(options.equals(sections[0], sections[0])).toBe(true);
  expect(options.trackBy(1, sections[1])).toBe('pm');
});
