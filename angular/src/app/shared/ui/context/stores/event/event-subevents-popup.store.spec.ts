import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { POPUP_ADAPTERS, POPUP_ADAPTER } from '../../popup-adapter-loaders';
import { EventSubeventsPopupStore } from './event-subevents-popup.store';

describe('Subevents calendar selection state', () => {
  it('opens immediately and keeps date-input identity stable across repeated selection', () => {
    const store = TestBed.runInInjectionContext(() => new EventSubeventsPopupStore());
    store.openEventSubeventsListPopup({eventId: 'event', title: 'Event'});
    expect(store.eventSubeventsListPopup()?.eventId).toBe('event');
    store.selectCalendarRange('2027-02-09');
    const selection = store.calendarSelection();
    expect(selection).toEqual({view: 'day', dateRange: {startAt: '2027-02-09', endAt: '2027-02-09', precision: 'date'}});
    for (let i = 0; i < 100; i++) {
      store.selectCalendarRange('2027-02-09');
      expect(store.calendarSelection()).toBe(selection);
      expect(store.calendarSelection().dateRange).toBe(selection.dateRange);
    }
  });
  it('clears the day filter on view change, close and opening another event', () => {
    const store = TestBed.runInInjectionContext(() => new EventSubeventsPopupStore());
    store.openEventSubeventsListPopup({eventId: 'first'});
    store.selectCalendarRange('2027-02-09');
    store.selectListView('week');
    expect(store.calendarSelection()).toEqual({view: 'week', dateRange: null});
    store.selectCalendarRange('2027-02-10', '2027-02-11');
    store.openEventSubeventsListPopup({eventId: 'second'});
    expect(store.calendarSelection()).toEqual({view: 'day', dateRange: null});
    store.selectCalendarRange('2027-02-12');
    store.closeEventSubeventsListPopup();
    expect(store.eventSubeventsListPopup()).toBeNull();
    expect(store.calendarSelection().dateRange).toBeNull();
  });

  it('updates editor permissions only on the matching event and normalizes counters', () => {
    const store = TestBed.inject(EventSubeventsPopupStore);
    store.openEventSubeventsListPopup({ eventId: null! });
    store.updateEventSubeventsEditorAction('event', 'manage');
    expect(store.eventSubeventsListPopup()).toBeNull();
    store.openEventSubeventsListPopup({
      eventId: ' event ',
      canEdit: true,
      acceptedMembers: 2.9,
      pendingMembers: -1,
      capacityTotal: Infinity,
      host: 'chat',
      mode: 'Mingle',
      resourceOwnerUserId: ' owner ',
      title: 'Game',
      timeframe: 'today',
      startAtIso: ' start ',
      endAtIso: ' end '
    });
    const snapshot = store.eventSubeventsListPopup();
    expect(snapshot).toMatchObject({
      eventId: 'event',
      canEdit: true,
      editorAction: 'edit',
      acceptedMembers: 2,
      pendingMembers: 0,
      capacityTotal: 0,
      resourceOwnerUserId: 'owner',
      startAtIso: 'start',
      endAtIso: 'end'
    });
    store.updateEventSubeventsEditorAction('other', 'view');
    store.updateEventSubeventsEditorAction('event', 'edit');
    expect(store.eventSubeventsListPopup()).toBe(snapshot);
    store.updateEventSubeventsEditorAction('event', 'view');
    expect(store.eventSubeventsListPopup()?.canEdit).toBe(false);
    for (const editorAction of ['view', 'edit', 'manage'] as const) {
      store.openEventSubeventsListPopup({
        eventId: 'event',
        editorAction,
        mode: editorAction === 'view' ? 'Tournament' : 'Casual'
      });
      expect(store.eventSubeventsListPopup()?.editorAction).toBe(editorAction);
    }
  });
  it('drops embedded group rows and keeps signed changes ordered for the selected slot', () => {
    const store = TestBed.inject(EventSubeventsPopupStore);
    store.openEventTournamentGroupsPopup({ eventId: null! });
    expect(store.eventTournamentGroupsPopup()).toBeNull();
    store.openEventTournamentGroupsPopup({ eventId: 'e' });
    expect(store.eventTournamentGroupsPopup()?.stages).toEqual([]);
    const stages = [{ subEventId: 'r', groups: [{ id: 'one' }] }] as never;
    store.openEventTournamentGroupsPopup({
      eventId: 'e',
      slotId: 'slot',
      title: 'Cup',
      stages,
      selectedStageId: 'r',
      selectedGroupId: 'one',
      canManage: true
    });
    expect(store.eventTournamentGroupsPopup()).toMatchObject({
      slotId: 'slot',
      stages: [{ subEventId: 'r', groups: [] }],
      selectedGroupId: 'one'
    });
    const update = {
      eventId: 'e',
      slotId: 'slot',
      stageId: 'r',
      groupsCount: 2,
      groupsPending: 1,
      groupsPendingDelta: -1
    };
    store.emitEventTournamentGroupsUpdate({ ...update, eventId: null! });
    store.emitEventTournamentGroupsUpdate({ ...update, stageId: null! });
    expect(store.eventTournamentGroupsUpdate()).toBeNull();
    store.emitEventTournamentGroupsUpdate(update);
    const first = store.eventTournamentGroupsUpdate()!;
    expect(first).toMatchObject(update);
    store.emitEventTournamentGroupsUpdate({
      eventId: 'e',
      stageId: 'r',
      groupsCount: NaN,
      groupsPending: 0
    });
    expect(store.eventTournamentGroupsUpdate()).toMatchObject({
      groupsCount: 0,
      groupsPending: 0,
      groupsPendingDelta: 0,
      slotId: null
    });
    expect(store.eventTournamentGroupsUpdate()!.updatedMs).toBeGreaterThan(first.updatedMs);
    store.closeEventTournamentGroupsPopup();
    expect(store.eventTournamentGroupsPopup()).toBeNull();
  });
  it('isolates preview definitions and preserves event-specific discard and reload revisions', () => {
    const store = TestBed.inject(EventSubeventsPopupStore);
    const preview = { eventId: 'cup', mode: 'Tournament' as const };
    store.emitEventSubeventsDefinitionDraftPreview({ ...preview, eventId: null! });
    store.discardEventSubeventsDefinitionDraft(null!);
    expect(store.eventSubeventsDefinitionDraftUpdate()).toBeNull();
    store.emitEventSubeventsDefinitionDraftPreview(preview);
    expect(store.eventSubeventsDefinitionDraftUpdate()?.definitions).toEqual([]);
    const item = { id: 'first' };
    store.emitEventSubeventsDefinitionDraftPreview({
      ...preview,
      definitions: [item as never],
      slotsEnabled: true,
      startAtIso: 'start',
      endAtIso: 'end'
    });
    const draft = store.eventSubeventsDefinitionDraftUpdate()!;
    expect(draft.definitions[0]).not.toBe(item);
    store.discardEventSubeventsDefinitionDraft(' cup ');
    expect(store.eventSubeventsDefinitionDraftUpdate()!.updatedMs).toBeGreaterThan(draft.updatedMs);
    store.clearEventSubeventsDefinitionDraft(null!);
    expect(store.eventSubeventsDefinitionDraftUpdate()?.action).toBe('discard');
    store.clearEventSubeventsDefinitionDraft('cup');
    expect(store.eventSubeventsDefinitionDraftUpdate()).toBeNull();
    store.requestEventSubeventsReload(null!);
    store.requestEventSubeventsReload('cup');
    store.requestEventSubeventsReload('cup');
    expect(store.eventSubeventsReloadRequest()).toEqual({
      eventId: 'cup',
      revision: 2,
      source: 'event-save'
    });
  });
  it('loads the list and tournament components once each on demand', async () => {
    class List {}
    class Groups {}
    const load = vi
      .fn()
      .mockResolvedValueOnce({ EventSubeventsListPopupComponent: List })
      .mockResolvedValueOnce({ EventTournamentGroupsPopupComponent: Groups });
    TestBed.configureTestingModule({ providers: [{ provide: POPUP_ADAPTERS, useValue: { load } }] });
    const store = TestBed.inject(EventSubeventsPopupStore);
    await store.ensureEventSubeventsListPopupLoaded();
    await store.ensureEventSubeventsListPopupLoaded();
    await store.ensureEventTournamentGroupsPopupLoaded();
    await store.ensureEventTournamentGroupsPopupLoaded();
    expect(load.mock.calls).toEqual([
      [POPUP_ADAPTER.EVENT_SUBEVENTS_LIST_POPUP],
      [POPUP_ADAPTER.EVENT_TOURNAMENT_GROUPS_POPUP]
    ]);
    expect(store.eventSubeventsListPopupComponent()).toBe(List);
    expect(store.eventTournamentGroupsPopupComponent()).toBe(Groups);
  });
});
