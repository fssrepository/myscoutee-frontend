import { ChangeDetectorRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivityMembersService, ActivitiesService, EventsService, ShareTokensService, WorkspaceUsersService } from '../../../shared/core';
import { DialogStore, UiLinkUtils } from '@fssrepository/myscoutee-components';
import { ActivitiesPopupStore } from '../../../shared/ui/context/stores/activity/activities-popup.store';
import { WorkspaceProfileStore } from '../../../shared/ui/context/stores/profile/workspace-profile.store';

import { EventCheckoutDraftStore } from '../../../shared/ui/context/stores/event/event-checkout-draft.store';
import { EventCheckoutDialogStore } from '../../../shared/ui/context/stores/event/event-checkout-dialog.store';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';
import { AppRuntimeStore } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/app/app-runtime.store';
import { ActivityStore } from '../../../shared/ui/context/stores/activity/activity.store';
import { MemberMenuStore } from '../../../shared/ui/context/stores/app/member-menu.store';
import { EventSubeventsPopupStore } from '../../../shared/ui/context/stores/event/event-subevents-popup.store';
import { EventExploreInfoCardConverter } from '../../../shared/ui/converters/event/event-explore-info-card.converter';
import { EventExplorePopupComponent } from './event-explore-popup.component';

const defaults = { friendsOnly: false, openSpotsOnly: false, topic: '', mode: '' as const };
const saved = { friendsOnly: true, openSpotsOnly: true, topic: '#Music', mode: 'Tournament' as const };
const query = { page: 0, pageSize: 20, filters: { userId: 'user', order: 'upcoming', view: 'day', ...defaults } };
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
function popup() {
  const pending = deferred<typeof saved>();
  const component = Object.create(EventExplorePopupComponent.prototype);
  Object.assign(component, {
    i18n: { translate: (key: string) => key },
    isOpen: false, activeUserId: signal('user'), visibleRecords: signal([]), exploreOpenRevision: 0, preferencesRequest: null,
    eventExploreFilters: signal({ ...defaults }), preferencesReady: signal(false), filterPopup: null,
    eventExploreOrder: signal('upcoming'), eventExploreView: signal('day'), eventExploreSortKeys: new Map(),
    usersService: { loadPageFilterPreferences: vi.fn().mockReturnValue(pending.promise) },
    activitiesService: { loadExplore: vi.fn().mockResolvedValue({ items: [], total: 0 }) },
    eventCheckoutDraftStore: { reconcileExpiredEventDrafts: vi.fn() },
    explanationGuide: { registerContext: vi.fn().mockReturnValue(() => undefined) },
    chatShare: { controls: () => [] },
    cdr: { markForCheck: vi.fn() }, dialogStore: { open: vi.fn() },
    prewarmEventEditorPopup: vi.fn(),
    reloadEventExploreSmartList: vi.fn()
  });
  return { component, pending };
}

describe('Explore nonblocking preference loading', () => {
  it('uses the preference response for the filter popup and sends only ids to Explore and storage', async () => {
    const {component, pending} = popup();
    const filters = {...saved, followedOnly:true, followedOrganizers:[{userId:'a', name:'Alex'}]};
    component.openEventExplore();
    const load = component.loadEventExplorePage(query);
    component.openFilters();
    expect(component.filterPopup).toBeNull();
    pending.resolve(filters);
    await load;
    component.openFilters();
    expect(component.filterPopup).toEqual(filters);
    expect(component.usersService.loadPageFilterPreferences).toHaveBeenCalledTimes(1);
    const check = { ...saved, followedOnly: true, followedOrganizerIds: ['a'] };
    expect(component.activitiesService.loadExplore.mock.calls[0][0].filters).toEqual({...query.filters,...check,topic:'music'});
    component.usersService.savePageFilterPreferences = vi.fn();
    await component.closeFilters({...filters,followedOrganizers:[{userId:'b'}]});
    expect(component.usersService.savePageFilterPreferences).toHaveBeenCalledWith('user','event-explore',{...check,followedOrganizerIds:['b']});
    expect(component.eventExploreSmartListQuery.filters.followedOrganizerIds).toEqual(['b']);
    expect(component.filterPopup).toBeNull();
  });

  it('opens immediately and lets the list lazily load saved filters before requesting any events', async () => {
    const { component, pending } = popup();
    component.openEventExplore();
    expect(component.isOpen).toBe(true);
    expect(component.usersService.loadPageFilterPreferences).not.toHaveBeenCalled();
    const load = component.loadEventExplorePage(query);
    expect(component.activitiesService.loadExplore).not.toHaveBeenCalled();
    pending.resolve(saved);
    await load;
    expect(component.eventExploreFilters()).toEqual(saved);
    expect(component.preferencesReady()).toBe(true);
    expect(component.activitiesService.loadExplore).toHaveBeenCalledExactlyOnceWith({ ...query,
      filters: { ...query.filters, ...saved, followedOnly: false, topic: 'music' } });
    expect(component.reloadEventExploreSmartList).not.toHaveBeenCalled();
    await component.loadEventExplorePage({ ...query, page: 1, cursor: 'next' });
    expect(component.usersService.loadPageFilterPreferences).toHaveBeenCalledTimes(1);
    expect(component.activitiesService.loadExplore).toHaveBeenLastCalledWith(expect.objectContaining({ cursor: 'next',
      filters: expect.objectContaining({ mode: 'Tournament', friendsOnly: true }) }));
  });

  it('shares preference loading when a sort change cancels the first list request', async () => {
    const { component, pending } = popup();
    component.openEventExplore();
    const controller = new AbortController();
    const first = component.loadEventExplorePage(query, controller.signal);
    const cancelled = expect(first).rejects.toMatchObject({ name: 'AbortError' });
    controller.abort();
    const second = component.loadEventExplorePage({ ...query, filters: { ...query.filters, order: 'most-relevant' } });
    pending.resolve(saved);
    await cancelled;
    await second;
    expect(component.usersService.loadPageFilterPreferences).toHaveBeenCalledTimes(1);
    expect(component.activitiesService.loadExplore).toHaveBeenCalledTimes(1);
    expect(component.activitiesService.loadExplore).toHaveBeenCalledWith(expect.objectContaining({
      filters: expect.objectContaining({ order: 'most-relevant', mode: 'Tournament' }) }));
  });

  for (const change of ['close', 'user change', 'reopen']) {
    it(`ignores late preferences after ${change}`, async () => {
      const { component, pending } = popup();
      component.openEventExplore();
      const load = component.loadEventExplorePage(query);
      const cancelled = expect(load).rejects.toMatchObject({ name: 'AbortError' });
      if (change === 'user change') component.activeUserId.set('other');
      else { component.isOpen = false; component.exploreOpenRevision++; }
      if (change === 'reopen') component.openEventExplore();
      pending.resolve(saved);
      await cancelled;
      expect(component.eventExploreFilters()).toEqual(defaults);
      expect(component.activitiesService.loadExplore).not.toHaveBeenCalled();
      expect(component.dialogStore.open).not.toHaveBeenCalled();
    });
  }

  it('keeps the popup open on preference failure and retries without loading unfiltered events', async () => {
    const { component, pending } = popup();
    component.openEventExplore();
    const load = component.loadEventExplorePage(query);
    const failed = expect(load).rejects.toThrow('Explore preferences unavailable');
    pending.reject(new Error('offline'));
    await failed;
    expect(component.isOpen).toBe(true);
    expect(component.activitiesService.loadExplore).not.toHaveBeenCalled();
    expect(component.preferencesRequest).toBeNull();
    component.usersService.loadPageFilterPreferences.mockResolvedValue(saved);
    component.dialogStore.open.mock.calls[0][0].onConfirm();
    expect(component.reloadEventExploreSmartList).toHaveBeenCalledTimes(1);
    await component.loadEventExplorePage(query);
    expect(component.preferencesReady()).toBe(true);
    expect(component.activitiesService.loadExplore).toHaveBeenCalledTimes(1);
  });

  it('puts Filters before Order and View and uses mobile-collapsible menu triggers', () => {
    const { component } = popup();
    Object.assign(component, { filterCount: () => 0,
      eventExploreHeaderTitle: () => 'Explore', eventExploreOrderOptions: [], eventExploreViewOptions: [] });
    const model = component.eventExplorePopupModel();
    expect(model.headerControls.map((control: { id: string }) => control.id)).toEqual([
      'event-explore-filters', 'event-explore-order', 'event-explore-view'
    ]);
    expect(model.headerControls[0].compactOnMobile).toBe(true);
    expect(model.headerControls[1].trigger.collapsible).toBe(true);
    expect(model.headerControls[2].trigger.collapsible).toBe(true);
  });
});

describe('Explore first navigation', () => {
  afterEach(() => { TestBed.resetTestingModule(); vi.restoreAllMocks(); });
  function openExplore(activeUserProfile: unknown = null) {
    const runtime = signal<unknown>(null);
    const members = signal<unknown>(null);
    const save = signal<unknown>(null);
    const userId = signal('user');
    const request = signal<unknown>({ type: 'eventExplore', updatedMs: 1 });
    TestBed.configureTestingModule({ providers: [
      ...[ActivityMembersService, ActivitiesService, EventsService, ShareTokensService, WorkspaceUsersService,
        WorkspaceProfileStore, DialogStore, EventCheckoutDialogStore].map(provide => ({ provide, useValue: {} })),
      { provide: ChangeDetectorRef, useValue: { markForCheck: vi.fn() } },
      { provide: WorkspaceUserProfileStore, useValue: { activeUserId: userId, activeUserProfile: () => activeUserProfile } },
      { provide: AppRuntimeStore, useValue: { isDataSourceAvailable: () => true } },
      { provide: ActivityStore, useValue: { activityMembersSync: members, activityEventRuntimeSync: runtime } },
      { provide: MemberMenuStore, useValue: { activitiesNavigationRequest: request,
        clearActivitiesNavigationRequest: () => request.set(null) } },
      { provide: ActivitiesPopupStore, useValue: { activityEventSave: save } },
      { provide: EventSubeventsPopupStore, useValue: { eventSubeventsListPopup: signal(null) } },
      { provide: EventCheckoutDraftStore, useValue: { drafts: signal([]) } }
    ] });
    vi.spyOn(EventExplorePopupComponent.prototype as unknown as { prewarmEventEditorPopup(): void },
      'prewarmEventEditorPopup').mockImplementation(() => undefined);
    const component = TestBed.runInInjectionContext(() => new EventExplorePopupComponent());
    TestBed.tick();
    return { view: component as any, runtime, members, save, request, userId };
  }

  it('keeps the first pending Explore request open when the lazy component initializes its user', () => {
    const { view, request, userId } = openExplore();
    expect(request()).toBeNull();
    expect(view.activeUserId()).toBe('user');
    expect(view.isOpen).toBe(true);
    userId.set('other-user');
    TestBed.tick();
    expect(view.isOpen).toBe(false);
  });

  function liveList(view: any) {
    const rows = new Map<string, any>(Array.from({ length: 300 }, (_, id) => [`events:${id}`, {
      type: 'events', id: String(id), title: 'Original', activity: 2, acceptedMembers: 3, pendingMembers: 1, capacityTotal: 7
    }]));
    const list = {
      visibleItemByKey: vi.fn((key: string) => rows.get(key)),
      patchVisibleItemByKey: vi.fn((key: string, patch: () => unknown) => rows.set(key, patch())),
      removeVisibleItemByIdentity: vi.fn((key: string) => rows.delete(key)),
      reinsertVisibleItem: vi.fn()
    };
    view.eventExploreSmartList = list;
    return { rows, list };
  }

  function exploreAction() {
    const { view, userId } = openExplore({ id: 'user', name: 'Viewer', images: [] });
    const { rows, list } = liveList(view);
    const record = { ...rows.get('events:299'), creatorUserId: 'host', creatorName: 'Host', topics: [],
      acceptedMembers: 2, pendingMembers: 0, currentUserMembershipStatus: 'none',
      acceptedMemberUserIds: ['host', 'other'], startAtIso: '2028-01-01', endAtIso: '2028-01-02' };
    rows.set('events:299', record);
    Object.assign(view.memberMenuStore, { requestActivitiesNavigation: vi.fn() });
    Object.assign(view.eventCheckoutDraftStore, { read: vi.fn(), clear: vi.fn(), listByUser: vi.fn(() => []) });
    Object.assign(view.dialogStore, { open: vi.fn(), openInfo: vi.fn() });
    Object.assign(view.eventCheckoutDialogStore, { open: vi.fn() });
    Object.assign(view.activityMembersService, { peekSummaryByOwner: vi.fn(), peekMembersByOwner: vi.fn(() => []) });
    Object.assign(view.activitiesStore, { emitActivityEventSaveResult: vi.fn() });
    Object.assign(view.activityStore, { signalUserEventCounterSnapshot: vi.fn(), patchUserCounterDeltas: vi.fn() });
    Object.assign(view.eventsService, { requestJoin: vi.fn(), watchEvent: vi.fn(), unwatchEvent: vi.fn() });
    return { view, userId, rows, list, record };
  }

  it('submits a real join even if the viewer is the only player in the directory', async () => {
    const { view, record, rows } = exploreAction();
    view.eventsService.requestJoin.mockResolvedValue({ sourceId: '299', membershipStatus: 'pending',
      pendingReason: 'waitlist', acceptedMembers: 7, pendingMembers: 4, full: true, capacityTotal: 7 });
    await view.submitEventExploreJoinRequest(record, 'user');
    expect(view.eventsService.requestJoin).toHaveBeenCalledOnce();
    expect(rows.get('events:299')).toMatchObject({ acceptedMembers: 7, pendingMembers: 4, full: true,
      currentUserMembershipStatus: 'pending', pendingReason: 'waitlist', acceptedMemberUserIds: ['host', 'other'] });
    expect(view.activitiesStore.emitActivityEventSaveResult).toHaveBeenCalledWith(
      expect.objectContaining({ pendingMemberUserIds: ['user'], pendingRequestMemberUserIds: ['user'] }));
  });

  it('keeps the actual participants and latest activity when watching without a loaded roster', async () => {
    const { view, record, rows } = exploreAction();
    view.eventsService.watchEvent.mockResolvedValue({ watched: true, eventCounters: { events: 3 } });
    const watching = view.setEventExploreWatchState(record, true);
    rows.set('events:299', { ...record, acceptedMembers: 5, activity: 9 });
    await watching;
    expect(view.activitiesStore.emitActivityEventSaveResult).toHaveBeenCalledWith(expect.objectContaining({
      watched: true, acceptedMembers: 5, activity: 9, acceptedMemberUserIds: ['host', 'other']
    }));
    expect(view.activityStore.signalUserEventCounterSnapshot).toHaveBeenCalledWith('user', { events: 3 });
  });

  it('uses the shared read-only member popup only for open events', () => {
    const { view, record } = exploreAction();
    view.openEventExploreMembers(record);
    expect(view.memberMenuStore.requestActivitiesNavigation).not.toHaveBeenCalled();
    view.openEventExploreMembers({ ...record, blindMode: 'Open Event' });
    expect(view.memberMenuStore.requestActivitiesNavigation).toHaveBeenCalledWith({
      type: 'members', ownerId: '299', ownerType: 'event', subtitle: 'Original', canManage: false, viewOnly: true
    });
  });

  it.each(['299', 'slot'])('keeps parent counts for a slot response with source %s', async sourceId => {
    const { view, record, rows } = exploreAction();
    Object.assign(record, { currentUserMembershipStatus: 'pending', pendingMembers: 1,
      pendingMemberUserIds: ['user'], pendingRequestMemberUserIds: ['user'], upcomingSlots: [{ id: 'slot', capacityTotal: 2 }] });
    view.eventsService.requestJoin.mockResolvedValue({ sourceId, slotSourceId: 'slot', membershipStatus: 'accepted',
      acceptedMembers: 1, pendingMembers: 0, capacityTotal: 2, full: false, counterDelta: { events: 1 } });
    view.runEventExploreJoinAction(record);
    const dialog = view.eventCheckoutDialogStore.open.mock.calls[0][0];
    await dialog.onSubmit({ slotSourceId: 'slot', bookingConfirmed: true, checkoutState: 'confirmed',
      basketItems: [{ id: 'one' }], paymentSessionId: 'paid', totalAmount: 14, currency: 'EUR' });
    expect(view.eventsService.requestJoin).toHaveBeenCalledWith('user', '299',
      expect.objectContaining({ bookingConfirmed: true, slotSourceId: 'slot', totalAmount: 14, currency: 'EUR' }));
    expect(rows.get('events:299')).toMatchObject({ acceptedMembers: 3, pendingMembers: 0, capacityTotal: 7,
      acceptedMemberUserIds: ['host', 'other', 'user'], pendingMemberUserIds: [], pendingRequestMemberUserIds: [] });
    expect(view.activitiesStore.emitActivityEventSaveResult).toHaveBeenCalledWith(
      expect.objectContaining({ paymentSessionId: 'paid', currentUserMembershipStatus: 'accepted' }));
    expect(view.activityStore.patchUserCounterDeltas).toHaveBeenCalledWith('user', { events: 1 }, null);
    expect(view.activityMembersService.peekMembersByOwner).not.toHaveBeenCalled();
  });

  it('does not restore an outdated card if a join request fails', async () => {
    const { view, record, rows, list } = exploreAction();
    view.eventsService.requestJoin.mockRejectedValue(new Error('offline'));
    view.runEventExploreJoinAction(record);
    const joining = view.dialogStore.open.mock.calls[0][0].onConfirm();
    rows.set('events:299', { ...record, title: 'Updated' });
    await expect(joining).rejects.toThrow('offline');
    expect(list.patchVisibleItemByKey).not.toHaveBeenCalled();
    expect(rows.get('events:299').title).toBe('Updated');
  });

  it('rejects confirmations from a different viewer and ignores late join and unwatch results', async () => {
    const { view, record, userId, list } = exploreAction();
    view.eventsService.requestJoin.mockResolvedValue({ membershipStatus: 'accepted' });
    view.eventsService.unwatchEvent.mockResolvedValue({ watched: false });
    view.runEventExploreJoinAction(record);
    const confirm = view.dialogStore.open.mock.calls[0][0].onConfirm;
    const joining = confirm();
    const unwatching = view.setEventExploreWatchState(record, false);
    userId.set('second');
    TestBed.tick();
    await confirm();
    await joining;
    await unwatching;
    expect(view.eventsService.requestJoin).toHaveBeenCalledOnce();
    expect(view.activitiesStore.emitActivityEventSaveResult).not.toHaveBeenCalled();
    expect(view.activityStore.signalUserEventCounterSnapshot).not.toHaveBeenCalled();
    expect(list.patchVisibleItemByKey).not.toHaveBeenCalled();
  });

  function draftAction() {
    const context = exploreAction();
    const { view } = context;
    const draft = { sourceId: '299', userId: 'user', checkoutState: 'confirmed', eventTitle: 'Original',
      totalAmount: 14, currency: 'EUR', basketItems: [{ id: 'one', resultState: 'pending' }], lineItems: [] };
    Object.assign(view.eventsService, { queryKnownRecordById: vi.fn(), peekKnownRecordById: vi.fn(), leaveEvent: vi.fn() });
    Object.assign(view.activityStore, { emitActivityMembersSync: vi.fn() });
    Object.assign(view.activitiesStore, { emitActivityEventRemoval: vi.fn() });
    view.eventCheckoutDraftStore.read.mockReturnValue(draft);
    view.eventCheckoutDraftStore.listByUser.mockReturnValue([draft]);
    return { ...context, draft };
  }

  it('does not send a cancellation from the previous viewer’s dialog', async () => {
    const { view, draft, userId } = draftAction();
    view.requestClearCheckoutDraft({ draft, record: null });
    userId.set('second');
    TestBed.tick();
    await view.dialogStore.open.mock.calls[0][0].onConfirm();
    expect(view.eventsService.leaveEvent).not.toHaveBeenCalled();
    expect(view.eventCheckoutDraftStore.clear).not.toHaveBeenCalled();
  });

  it('does not clear another viewer’s basket when a lookup finishes late', async () => {
    const { view, draft, userId, rows } = draftAction();
    rows.clear();
    view.eventsService.queryKnownRecordById.mockResolvedValue(null);
    const opening = view.openCheckoutDraftForm({ draft });
    userId.set('second');
    TestBed.tick();
    await opening;
    expect(view.eventCheckoutDraftStore.clear).not.toHaveBeenCalled();
    expect(view.dialogStore.openInfo).not.toHaveBeenCalled();
  });

  it('loads a missing draft event once even if opened directly by ID', async () => {
    const { view, rows } = draftAction();
    rows.clear();
    view.eventsService.queryKnownRecordById.mockResolvedValue(null);
    await view.continueCheckoutDraftBySourceId(' 299 ');
    expect(view.eventsService.queryKnownRecordById).toHaveBeenCalledExactlyOnceWith('user', '299');
    expect(view.eventCheckoutDraftStore.clear).toHaveBeenCalledWith('user', '299');
    expect(view.dialogStore.openInfo).toHaveBeenCalledOnce();
  });

  it('uses the parent totals without decrementing membership again when cancellation was already applied', async () => {
    const { view, draft, record, rows } = draftAction();
    record.full = true;
    record.acceptedMembers = 7;
    view.eventsService.leaveEvent.mockResolvedValue({ sourceId: '299', membershipStatus: 'trashed',
      changed: false, reason: 'already-applied', acceptedMembers: 6, pendingMembers: 0, capacityTotal: 7, full: false });
    await view.clearCheckoutDraft(draft);
    const sync = view.activityStore.emitActivityMembersSync.mock.calls[0][0];
    expect(sync.acceptedMemberDelta).toBeUndefined();
    view.applyActivityMembersSyncState(sync);
    expect(rows.get('events:299')).toMatchObject({ acceptedMembers: 6, full: false, currentUserMembershipStatus: 'trashed' });
    expect(view.activityStore.patchUserCounterDeltas).not.toHaveBeenCalled();
    expect(view.eventCheckoutDraftStore.clear).toHaveBeenCalledWith('user', '299');
  });

  it('matches the cancellation prompt to the approval displayed in the basket, without a roster query', () => {
    const { view, draft, record } = draftAction();
    record.currentUserMembershipStatus = 'accepted';
    draft.checkoutState = 'waiting';
    const item = view.checkoutDraftMenuItems()[0];
    expect(item.detail).toBe('event.checkout.ready.for.payment');
    view.onEventExploreMenuSelect({ action: 'remove', item, context: item.context });
    expect(view.dialogStore.open).toHaveBeenCalledWith(expect.objectContaining({ title: 'Cancel payment?' }));
    expect(view.activityMembersService.peekMembersByOwner).not.toHaveBeenCalled();
  });

  it('keeps only the active slot groups and shows release progress once until cancellation completes', async () => {
    const { view, draft } = draftAction();
    Object.assign(draft, { checkoutSessionId: 'paid', basketItems: [
      { id: 'one' }, { slotSourceId: ' slot ' }, { slotSourceId: 'slot' },
      { kind: 'sub_event' }, { resultState: 'deleted' }, { resultState: 'succeeded' }
    ] });
    const first = view.checkoutDraftMenuItems()[0];
    expect(first.description).toContain('2 elem');
    view.eventsService.leaveEvent.mockResolvedValue({ sourceId: '299', membershipStatus: 'trashed',
      acceptedMembers: 1, pendingMembers: 0, capacityTotal: 7, full: false, counterDelta: { events: -1 } });
    const releasing = view.clearCheckoutDraft(draft);
    expect(view.checkoutDraftMenuItems()[0]).toMatchObject({ disabled: true, detail: 'Releasing...', icon: 'hourglass_empty' });
    expect(view.canContinueCheckoutDraft({ draft })).toBe(false);
    view.onEventExploreMenuSelect({ action: 'remove', item: first, context: first.context });
    expect(view.dialogStore.open).not.toHaveBeenCalled();
    await view.clearCheckoutDraft(draft);
    await releasing;
    expect(view.eventsService.leaveEvent).toHaveBeenCalledExactlyOnceWith('user', '299', {
      slotSourceId: 'slot', removeMembershipOnly: true, checkoutState: 'cancelled',
      checkoutResultState: 'deleted', checkoutSessionId: 'paid'
    });
    expect(view.activityStore.patchUserCounterDeltas).toHaveBeenCalledWith('user', { events: -1 }, null);
    expect(view.activitiesStore.emitActivityEventRemoval).toHaveBeenCalledWith('299');
    expect(view.isCheckoutDraftClearing('299')).toBe(false);
  });

  it.each([null, { sourceId: 'other' }, { sourceId: '299', changed: false, reason: 'not-allowed' }, { sourceId: '299', membershipStatus: 'unchanged' }])(
    'keeps the draft available after refusing a cancellation with %j', async result => {
      const { view, draft } = draftAction();
      view.eventsService.leaveEvent.mockResolvedValue(result);
      await expect(view.clearCheckoutDraft(draft)).rejects.toThrow('Unable to leave event.');
      expect(view.isCheckoutDraftClearing('299')).toBe(false);
      expect(view.eventCheckoutDraftStore.clear).not.toHaveBeenCalled();
    }
  );

  it('isolates a late release from another viewer opening the same event', async () => {
    const { view, draft, userId } = draftAction();
    const late = deferred<unknown>();
    view.eventsService.leaveEvent.mockReturnValue(late.promise);
    const release = view.clearCheckoutDraft(draft);
    userId.set('second');
    TestBed.tick();
    expect(view.isCheckoutDraftClearing('299')).toBe(false);
    late.resolve({ sourceId: '299', membershipStatus: 'trashed' });
    await release;
    expect(view.activityStore.emitActivityMembersSync).not.toHaveBeenCalled();
    expect(view.activitiesStore.emitActivityEventRemoval).not.toHaveBeenCalled();
  });

  it('projects per-draft menu visuals and counters from the current keyed rows', () => {
    const { view, draft, rows } = draftAction();
    const drafts = signal<object[]>([]);
    view.eventCheckoutDraftStore.listByUser.mockImplementation(drafts);
    const menu = (fields: object[]) => {
      drafts.set(fields.map((field, i) => ({
        ...draft, sourceId: String(299 - i), ...field
      })));
      return view.checkoutDraftMenuTrigger();
    };
    expect(menu([]).counter).toBe(0);
    expect(menu([{}])).toMatchObject({ counter: 1, ariaLabel: 'Open basket with 1 item' });
    expect(menu([{ basketChanged: true }, {}])).toMatchObject({ palette: 'orange', counter: 1,
      ariaLabel: 'Open basket with 1 changed item' });
    expect(menu([{ basketChanged: true }, { basketChanged: true }]).ariaLabel).toBe('Open basket with 2 changed items');
    expect(view.checkoutDraftMenuItems()[0]).toMatchObject({ headerBadge: 'Update', icon: 'edit_note' });
    rows.get('events:299').currentUserMembershipStatus = 'accepted';
    rows.get('events:291').approvalRequired = true;
    const cases = [
      { checkoutState: 'waiting', totalAmount: 0 }, { checkoutState: 'waiting' },
      { checkoutState: 'approval-pending' }, { checkoutState: 'approved', totalAmount: 0 },
      { checkoutState: 'approved' }, { checkoutState: 'pay' }, { checkoutState: 'confirmed', totalAmount: 0 },
      { checkoutState: 'draft' }, { checkoutState: 'draft' }, { checkoutState: 'cancelled' },
      { checkoutState: 'rejected' }, { basketItems: [{ resultState: 'failed' }] }
    ];
    expect(menu(cases).ariaLabel).toBe('Open basket with 12 items');
    expect(view.checkoutDraftMenuItems().map((item: { icon: string }) => item.icon)).toEqual([
      'verified', 'hourglass_empty', 'pending_actions', 'verified', 'payments', 'payments',
      'event_available', 'event_available', 'shopping_basket', 'block', 'block', 'error'
    ]);
    expect(view.eventsService.queryKnownRecordById).not.toHaveBeenCalled();
  });

  it('counts standalone add-ons, old line items and unlabelled entries without counting expired items', () => {
    const { view } = draftAction();
    const count = (basketItems?: object[]) => view.checkoutDraftBasketItemCount({ basketItems, lineItems: ['x', 'y'] });
    expect(count()).toBe(2);
    expect(count([{ kind: 'sub_event' }, { kind: 'sub_event' }])).toBe(1);
    expect(count([{ id: ' ' }, {}, { label: ' Door ' }, { label: 'Door' }])).toBe(2);
  });

  it.each([
    ['waiting', 'Leave waitlist'], ['approval-pending', 'Cancel request'],
    ['pay', 'Cancel payment'], ['rejected', 'Clear basket']
  ])('configures the shared confirmation for %s', (checkoutState, label) => {
    const { view, draft, record } = draftAction();
    view.requestClearCheckoutDraft({ draft: { ...draft, checkoutState }, record });
    expect(view.dialogStore.open).toHaveBeenCalledWith(expect.objectContaining({
      title: label + '?', confirmLabel: label, busyConfirmLabel: label + '...',
      confirmTone: checkoutState === 'rejected' ? 'danger' : 'accent'
    }));
  });

  it('distinguishes opening a draft from continuing payment when still pending', async () => {
    const { view, draft, record } = draftAction();
    draft.checkoutState = 'waiting';
    await view.continueCheckoutDraftBySourceId('299');
    expect(view.eventCheckoutDialogStore.open).not.toHaveBeenCalled();
    await view.openCheckoutDraftForm({ draft, record });
    expect(view.eventCheckoutDialogStore.open.mock.lastCall![0].pendingReason).toBe('waitlist');
    draft.checkoutState = 'approved';
    await view.continueCheckoutDraftBySourceId('299');
    expect(view.eventCheckoutDialogStore.open.mock.lastCall![0].approvalGranted).toBe(true);
    record.approvalRequired = true;
    expect(view.canContinueCheckoutDraft({ record, draft: { ...draft, checkoutState: 'pay', checkoutSessionId: 's' } })).toBe(true);
    view.eventCheckoutDraftStore.read.mockReturnValue(null);
    await view.continueCheckoutDraftBySourceId('');
    await view.continueCheckoutDraftBySourceId('missing');
    expect(view.eventCheckoutDialogStore.open).toHaveBeenCalledTimes(2);
  });

  it.each(['active', 'switch', 'close', 'reopen'])('keeps lazy organizer chat within the original Explore view on %s', async action => {
    const { view, record, userId } = exploreAction();
    const load = deferred<void>();
    const open = vi.fn();
    Object.assign(view.activitiesStore, { ensureEventChatPopupLoaded: () => load.promise, openStackedEventChat: open });
    view.onEventExploreCardMenuAction(record, { actionId: 'askOrganizer' });
    if (action === 'switch') {
      userId.set('second');
      TestBed.tick();
    }
    if (action === 'close' || action === 'reopen') view.closeEventExplore();
    if (action === 'reopen') view.openEventExplore();
    load.resolve();
    await load.promise;
    if (action === 'active') {
      expect(open).toHaveBeenCalledWith(
        { chatId: 'c-service-event-299-user', channelType: 'serviceEvent', ownerId: '299', parentZIndex: 2400 },
        expect.objectContaining({ memberIds: ['user', 'host'], ownerUserId: 'user' })
      );
    } else {
      expect(open).not.toHaveBeenCalled();
    }
  });

  it('keeps sorting and grouping on SmartList and reloads only when the query changes', () => {
    const { view, list, record } = exploreAction();
    const reload = vi.fn();
    Object.assign(list, { reload });
    const model = view.popupModel();
    const [filters, order, group] = model.headerControls;
    expect(filters.disabled).toBe(true);
    expect(order.items.filter((item: any) => item.checked)).toMatchObject([{ id: 'order-upcoming' }]);
    expect(group.items.filter((item: any) => item.checked)).toMatchObject([{ id: 'view-day' }]);
    const select = (item: any) => model.onMenuSelect({ itemSelect: { item, context: item.context, sourceEvent: new Event('click') } });
    select({ id: 'unknown' });
    select({ id: 'chat-share-unused' });
    for (const id of ['order-nearby', 'order-nearby', 'view-distance', 'view-distance']) {
      select([...order.items, ...group.items].find(item => item.id === id));
    }
    expect(reload).toHaveBeenCalledTimes(2);
    expect(view.eventExploreSmartListQuery.filters).toMatchObject({ order: 'nearby', view: 'distance' });
    expect(view.popupModel().headerControls[2].trigger.palette).toBe('teal');
    const config = view.eventExploreSmartListConfig;
    expect(config.trackBy(1, record)).toBe('events:299');
    expect(config.sortable.sortKey(record)).toEqual([Number.MAX_SAFE_INTEGER, '299']);
    expect(config.sortable.sortKey({ ...record, exploreSortKey: [4] })).toEqual([4, '299']);
    expect(config.groupBy({ ...record, distanceKm: 1 }, {})).toBeTruthy();
    expect(config.groupBy(record, query)).not.toBe('Date unavailable');
    expect(config.groupBy({ ...record, startAtIso: 'invalid' }, query)).toBe('Date unavailable');
    expect(config.headerProgress.state()).toBe('active');
    view.runtimeStore.isDataSourceAvailable = () => false;
    expect(config.headerProgress.state()).toBe('inactive');
    expect(config.pollIntervalMs()).toBe(0);
    view.preferencesReady.set(true);
    view.dialogStore.dialog = () => null;
    view.activitiesService.explorePollIntervalMs = () => 4800;
    expect(config.pollIntervalMs()).toBe(4800);
    view.dialogStore.dialog = () => ({});
    expect(config.pollIntervalMs()).toBe(0);
    view.eventExploreOrder.set('unknown');
    view.eventExploreView.set('unknown');
    expect(view.popupModel().headerControls[1].trigger.icon).toBe('event_upcoming');
    expect(view.popupModel().headerControls[2].trigger.icon).toBe('today');
  });

  it('lets the active filter or busy share handle Escape before the parent', async () => {
    const { view } = exploreAction();
    view.eventExploreFilters.set({ ...saved, followedOnly: true });
    view.preferencesReady.set(true);
    const model = view.popupModel();
    expect(model.headerControls[0].counter.value).toBe(5);
    model.onAction({ action: { id: 'other' } });
    expect(view.filterPopup).toBeNull();
    model.onAction({ action: model.headerControls[0] });
    const key = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    view.onEscapePressed(key);
    model.onClose();
    expect(view.isOpen).toBe(true);
    await view.closeFilters(null);
    view.chatShare.session.set({ kind: 'event', id: 'thread', parentZIndex: 4200 });
    expect(view.eventExplorePopupZIndex()).toBe(4300);
    view.chatShare.busy.set(true);
    view.onEscapePressed(key);
    expect(key.defaultPrevented).toBe(false);
    view.chatShare.busy.set(false);
    view.onEscapePressed(key);
    expect(key.defaultPrevented).toBe(true);
    expect(view.isOpen).toBe(false);
    view.onEscapePressed(key);
    expect(view.eventExplorePopupZIndex()).toBe(2400);
  });

  it('uses the existing organizer, report, external link and invite actions', () => {
    const { view, record, list } = exploreAction();
    const open = vi.spyOn(UiLinkUtils, 'openExternalUrl').mockImplementation(() => undefined);
    const profile = vi.fn(), report = vi.fn(), invite = vi.fn(), follow = vi.fn();
    Object.assign(view.profileStore, { openProfileView: profile, openReportUserPopup: report });
    Object.assign(view.externalInvites, { openExternalInvitePopup: invite });
    Object.assign(view.followingStore, { confirmChange: follow });
    Object.assign(list, { closeMenu: vi.fn() });
    record.sourceLink = 'example.com';
    view.openHostProfile(record);
    expect(profile).toHaveBeenCalledWith({ userId: 'host', label: 'Host' });
    view.openFollowedMembers();
    expect(view.memberMenuStore.requestActivitiesNavigation).toHaveBeenCalledWith(expect.objectContaining({
      followedOrganizers: true, ownerId: 'user', viewOnly: true
    }));
    const row = view.exploreRow(record, 'Tomorrow');
    expect(row.card).toMatchObject({ id: record.id, groupLabel: 'Tomorrow', title: 'Original' });
    const menu = view.infoCardMenuItems(record, row.card, [...row.card.menuActions, 'missing-action']);
    expect(menu.map((item: any) => item.id).join('\n')).toBe(row.menuIds);
    for (const id of ['follow-organizer', 'externalInfo', 'reportOrganizer', 'shareEvent']) {
      const item = menu.find((option: any) => option.id === id);
      view.onEventExploreMenuSelect({ item, context: item.context });
    }
    expect(follow).toHaveBeenCalledWith('host', 'Host', true, expect.any(Function));
    follow.mock.calls[0][3]();
    expect(open).toHaveBeenCalledWith('https://example.com/');
    expect(invite).toHaveBeenCalledWith('event', '299', 'Original', 'user');
    expect(report).toHaveBeenCalledWith(expect.objectContaining({ targetUserId: 'host', eventId: '299' }));
    view.onEventExploreCardMenuAction({ ...record, creatorUserId: 'user' }, { actionId: 'reportOrganizer' });
    view.onEventExploreCardMenuAction({}, { actionId: 'reportOrganizer' });
    view.onEventExploreCardMenuAction({ ...record, creatorName: '' }, { actionId: 'reportOrganizer' });
    view.onEventExploreCardMenuAction(record, { actionId: 'unknown' });
    expect(report).toHaveBeenCalledTimes(2);
    expect(report.mock.lastCall![0].targetName).toBe('Organizer');
  });

  it('opens the nested event view with the correct scope and closes only its own subevents', () => {
    const { view, record } = exploreAction();
    const open = vi.fn(), close = vi.fn(), load = vi.fn();
    Object.assign(view.eventSubeventsStore, { openEventSubeventsListPopup: open, closeEventSubeventsListPopup: close,
      ensureEventSubeventsListPopupLoaded: load });
    view.onEventExploreCardMenuAction(record, { actionId: 'view' });
    expect(open.mock.lastCall![0]).toMatchObject({ eventId: '299', target: 'events', mode: null, host: 'eventExplore' });
    view.runEventExploreViewAction({ ...record, type: 'hosting', mode: 'Mingle', slotsEnabled: true, nextSlot: { timeframe: 'Tuesday' } });
    expect(open.mock.lastCall![0]).toMatchObject({ target: 'hosting', mode: 'Mingle', timeframe: 'Tuesday' });
    view.eventSubeventsStore.eventSubeventsListPopup.set({ host: 'other' });
    TestBed.tick();
    view.closeEventExploreSubeventsPopup();
    expect(close).not.toHaveBeenCalled();
    view.eventSubeventsStore.eventSubeventsListPopup.set(open.mock.lastCall![0]);
    TestBed.tick();
    expect(load).toHaveBeenCalledOnce();
    view.closeEventExplore();
    expect(close).toHaveBeenCalledOnce();
  });

  it('uses the viewer’s local basket on the card and keeps other actions intact', async () => {
    const { view, record, draft } = draftAction();
    expect(view.withEventExploreCheckoutMenuActions({ menuActions: ['view', 'bookEvent', 'requestJoin', 'joinWaitlist'] }, record)
      .menuActions).toEqual(['view', 'continueBookingPending', 'continueBookingPending', 'continueBookingPending']);
    expect(view.withEventExploreCheckoutMenuActions({ menuActions: [] }, record).menuActions).toEqual([]);
    view.runEventExploreJoinAction(record);
    view.onEventExploreCardMenuAction(record, { actionId: 'continueBookingPending' });
    const item = view.checkoutDraftMenuItems()[0];
    view.onEventExploreMenuSelect({ item, context: item.context });
    expect(view.eventCheckoutDialogStore.open).toHaveBeenCalledTimes(3);
    view.eventCheckoutDraftStore.read.mockReturnValue(null);
    view.onEventExploreCardMenuAction(record, { actionId: 'continueBooking' });
    expect(view.eventCheckoutDialogStore.open.mock.lastCall![0].approvalGranted).toBe(false);
    view.checkoutDraftReleaseSourceIds.set(new Set(['299']));
    await view.openCheckoutDraftForm({ draft, record });
    expect(view.eventCheckoutDialogStore.open).toHaveBeenCalledTimes(4);
  });

  it('lets the owning popup handle Escape through its real window listener', () => {
    const { view } = openExplore();
    view.closeEventExplore();
    const fixture = TestBed.createComponent(EventExplorePopupComponent);
    fixture.detectChanges();
    const actual = fixture.componentInstance as any;
    expect(actual.isOpen).toBe(false);
    actual.openEventExplore();
    const key = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    window.dispatchEvent(key);
    expect(key.defaultPrevented).toBe(true);
    expect(actual.isOpen).toBe(false);
    fixture.destroy();
  });

  it.each(['resolve', 'reject'])('discards the previous filter save after switching away and back on %s', async action => {
    const { view, userId } = openExplore();
    const old = deferred<void>();
    view.usersService.savePageFilterPreferences = vi.fn(() => old.promise);
    view.preferencesReady.set(true);
    view.openFilters();
    const save = view.closeFilters(saved);
    await view.closeFilters(saved);
    expect(view.usersService.savePageFilterPreferences).toHaveBeenCalledOnce();
    userId.set('second');
    TestBed.tick();
    userId.set('user');
    TestBed.tick();
    view.openEventExplore();
    view.preferencesReady.set(true);
    view.openFilters();
    const current = view.filterPopup;
    expect(view.filterSaving).toBe(false);
    if (action === 'resolve') old.resolve();
    else old.reject(new Error('offline'));
    await save;
    expect(view.filterPopup).toBe(current);
    expect(view.filterSaveFailed).toBe(false);
    expect(view.eventExploreFilters()).toEqual(defaults);
  });

  it('keeps unsaved filters open on failure and permits a retry', async () => {
    const { view } = openExplore();
    view.usersService.savePageFilterPreferences = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(null);
    view.preferencesReady.set(true);
    view.openFilters();
    await view.closeFilters(saved);
    expect(view.filterSaveFailed).toBe(true);
    expect(view.filterPopup).toEqual(defaults);
    await view.closeFilters(saved);
    expect(view.filterSaveFailed).toBe(false);
    expect(view.filterPopup).toBeNull();
    expect(view.eventExploreFilters()).toEqual(saved);
  });

  it('honors Followed navigation, the selected organizers and the original SmartList sort keys', async () => {
    const { view, request } = openExplore();
    view.closeEventExplore();
    request.set({ type: 'other' });
    TestBed.tick();
    expect(view.isOpen).toBe(false);
    request.set({ type: 'eventExplore', followedOnly: true });
    TestBed.tick();
    const remove = vi.fn();
    const follow = (organizerIds: string[]) =>
      view.followingStore.applySnapshot('user', { organizerIds }, view.followingStore.captureRevision());
    view.eventExploreSmartList = { removeVisibleItems: remove, visibleItemByKey: vi.fn() };
    view.usersService.loadPageFilterPreferences = vi.fn().mockResolvedValue(defaults);
    view.eventCheckoutDraftStore.reconcileExpiredEventDrafts = vi.fn();
    const row = { id: 'a', creatorUserId: 'host', topics: ['#Music'], exploreSortKey: [3] };
    view.activitiesService.loadExplore = vi.fn().mockResolvedValue({ items: [row], total: 1 });
    await new Promise<void>((resolve, reject) => view.eventExploreLoadPage(query).subscribe({ complete: resolve, error: reject }));
    expect(view.activitiesService.loadExplore.mock.calls[0][0].filters.followedOnly).toBe(true);
    expect(view.eventExploreSmartListConfig.sortable.sortKey({ id: 'a' })).toEqual([3, 'a']);
    follow(['host', 'other']);
    TestBed.tick();
    const discard = remove.mock.lastCall![0];
    expect(discard(row)).toBe(false);
    expect(discard({ creatorUserId: 'absent' })).toBe(true);
    expect(view.infoCardMenuItems(row, {}, [])[0]).toMatchObject({ label: 'event.following.unfollow', icon: 'remove_circle_outline' });
    expect(view.shouldShowRestoredEventExploreRecord(row)).toBe(true);
    expect(view.shouldShowRestoredEventExploreRecord({ creatorUserId: 'absent' })).toBe(false);
    view.eventExploreFilters.set({ ...defaults, followedOnly: true, followedOrganizers: [{ userId: 'other' }] });
    expect(view.shouldShowRestoredEventExploreRecord(row)).toBe(false);
    view.eventExploreFilters.set({ ...defaults, topic: 'music' });
    expect(view.shouldShowRestoredEventExploreRecord(row)).toBe(true);
    expect(view.shouldShowRestoredEventExploreRecord({ topics: ['Other'] })).toBe(false);
    for (const filter of [{ mode: 'Mingle' }, { friendsOnly: true }, { openSpotsOnly: true }]) {
      view.eventExploreFilters.set({ ...defaults, ...filter });
      expect(view.shouldShowRestoredEventExploreRecord({ ...row, full: true })).toBe(false);
    }
    view.ngOnDestroy();
  });

  it('ignores a stale list response and late preference errors without showing a retry over another view', async () => {
    const { component, pending } = popup();
    await expect(component.loadEventExplorePage(query)).rejects.toMatchObject({ name: 'AbortError' });
    component.openEventExplore();
    const waiting = component.loadEventExplorePage(query);
    component.isOpen = false;
    pending.reject(new Error('late'));
    await expect(waiting).rejects.toMatchObject({ name: 'AbortError' });
    expect(component.dialogStore.open).not.toHaveBeenCalled();
    component.usersService.loadPageFilterPreferences.mockResolvedValue(defaults);
    component.openEventExplore();
    component.activitiesService.loadExplore.mockImplementation(async () => {
      component.exploreOpenRevision++;
      return { items: [] };
    });
    await expect(component.loadEventExplorePage(query)).rejects.toMatchObject({ name: 'AbortError' });
    expect(component.eventCheckoutDraftStore.reconcileExpiredEventDrafts).not.toHaveBeenCalled();
  });

  it('closes on completion of this share only', () => {
    const { view } = openExplore();
    view.chatShare.session.set({ kind: 'event', id: 'current', parentZIndex: 3000 });
    view.chatShare.completed.set({ kind: 'event', id: 'previous' });
    TestBed.tick();
    expect(view.isOpen).toBe(true);
    view.chatShare.completed.set({ kind: 'event', id: 'current' });
    TestBed.tick();
    expect(view.isOpen).toBe(false);
  });

  it('distinguishes the viewer, organizer and a missing viewer for each action', async () => {
    const { view, record } = exploreAction();
    view.runEventExploreJoinAction({ ...record, creatorUserId: 'user' });
    expect(view.dialogStore.openInfo).toHaveBeenCalledOnce();
    view.onEventExploreCardMenuAction(record, { actionId: 'bookEvent' });
    expect(view.dialogStore.open).toHaveBeenCalledOnce();
    record.ticketing = true;
    view.runEventExploreJoinAction(record);
    expect(view.dialogStore.open.mock.lastCall![0].confirmLabel).toBe(view.i18n.translate('continue'));
    const hostChat = view.buildEventExploreServiceChat({ id: 'legacy', title: 'Untitled' });
    expect(hostChat).toMatchObject({ lastSenderId: 'user', memberIds: ['user'] });
    view.activeUserId.set('');
    view.runEventExploreJoinAction(record);
    await view.setEventExploreWatchState(record, true);
    view.onEventExploreCardMenuAction(record, { actionId: 'notifyParticipants' });
    view.onEventExploreCardMenuAction(record, { actionId: 'continueBooking' });
    expect(view.eventCheckoutDialogStore.open).not.toHaveBeenCalled();
    expect(view.dialogStore.open).toHaveBeenCalledTimes(2);
    expect(view.eventsService.watchEvent).not.toHaveBeenCalled();
    expect(view.withEventExploreCheckoutMenuActions({ menuActions: ['view'] }, record).menuActions).toEqual(['view']);
    expect(view.eventExploreMembershipStatus(record, '')).toBe('none');
    expect(view.resolveCheckoutDraftMembershipStatus('299', record)).toBe('none');
  });

  it('does not reinsert a card removed during a watch request and ignores empty responses', async () => {
    const { view, record, rows, list } = exploreAction();
    await view.setEventExploreWatchState({ id: ' ' }, true);
    view.onEventExploreCardMenuAction(record, { actionId: 'addWatchlist' });
    await Promise.resolve();
    expect(view.activitiesStore.emitActivityEventSaveResult).not.toHaveBeenCalled();
    view.eventsService.unwatchEvent.mockResolvedValue({ watched: false, eventCounters: {} });
    view.onEventExploreCardMenuAction(record, { actionId: 'removeWatchlist' });
    rows.clear();
    await Promise.resolve();
    expect(view.eventsService.watchEvent).toHaveBeenCalledOnce();
    expect(view.eventsService.unwatchEvent).toHaveBeenCalledOnce();
    expect(list.reinsertVisibleItem).not.toHaveBeenCalled();
    expect(view.activitiesStore.emitActivityEventSaveResult).toHaveBeenCalledWith(
      expect.objectContaining({ id: '299', watched: false }));
  });

  it('uses the booking popup for approval, waitlists, slots, optional activities, policies and paid entry', () => {
    const { view, record } = exploreAction();
    const open = view.eventCheckoutDialogStore.open;
    for (const fields of [
      { approvalRequired: true }, { full: true }, { upcomingSlots: [{}] },
      { subEvents: [{ optional: true }] }, { policiesEnabled: true, policies: [{}] },
      { pricing: { enabled: true, basePrice: 1 } }, { currentUserMembershipStatus: 'invited', pendingReason: 'waitlist' },
      { currentUserMembershipStatus: 'accepted', full: true, approvalRequired: true }
    ]) view.runEventExploreJoinAction({ ...record, ...fields });
    expect(open.mock.calls.map(([options]: any[]) => options.pendingReason)).toEqual([
      'approval', 'waitlist', null, null, null, null, 'waitlist', null
    ]);
    expect(open.mock.calls[7][0].approvalGranted).toBe(true);
    expect(view.activityMembersService.peekMembersByOwner).not.toHaveBeenCalled();
    expect(view.dialogStore.open).not.toHaveBeenCalled();
    view.runEventExploreJoinAction({ ...record, policiesEnabled: true, pricing: { enabled: true }, subEvents: [{}] });
    expect(view.dialogStore.open).toHaveBeenCalledOnce();
  });

  it('honors explicit membership first, then legacy roster and participant projections', () => {
    const { view } = exploreAction();
    const status = (fields: object) => view.eventExploreMembershipStatus({ id: '299', ...fields }, 'user');
    const roster = view.activityMembersService.peekMembersByOwner;
    expect(status({ currentUserMembershipStatus: 'deleted', acceptedMemberUserIds: ['user'] })).toBe('none');
    expect(roster).not.toHaveBeenCalled();
    expect(status({})).toBe('none');
    expect(status({ acceptedMemberUserIds: ['user'] })).toBe('accepted');
    expect(status({ pendingMemberUserIds: ['user'] })).toBe('pending');
    expect(status({ pendingRequestMemberUserIds: ['user'] })).toBe('pending');
    for (const membership of ['accepted', 'pending']) {
      roster.mockReturnValue([{ userId: 'other' }, { userId: 'user', status: membership }]);
      expect(status({})).toBe(membership);
      expect(view.resolveCheckoutDraftMembershipStatus('299', null)).toBe(membership);
    }
    expect(view.resolveCheckoutDraftMembershipStatus(' ', null)).toBe('none');
  });

  it('replaces only actionable drafts and leaves completed drafts alone', () => {
    const { view } = draftAction();
    const track = (fields: object) => view.isTrackableCheckoutDraft({ basketItems: [], ...fields });
    for (const resultState of ['succeeded', 'deleted', 'failed']) {
      expect(track({ basketItems: [{ resultState }] })).toBe(resultState === 'failed');
    }
    for (const pendingReason of ['approval', 'waitlist']) expect(track({ pendingReason })).toBe(true);
    for (const checkoutState of ['waiting', 'approval-pending']) expect(track({ checkoutState })).toBe(true);
    expect(track({})).toBe(false);
  });

  it('preserves the current card and counters on a rejected or superseded join', async () => {
    const { view, record, list } = exploreAction();
    for (const [result, reason] of [
      [null, 'Unable to send request.'],
      [{ membershipStatus: 'unchanged' }, 'Unable to send request.'],
      [{ reason: 'tournament-registration-closed' }, 'event.tournament.registration.closed.message']
    ] as const) {
      view.eventsService.requestJoin.mockResolvedValue(result);
      await expect(view.submitEventExploreJoinRequest(record, 'user')).rejects.toThrow(reason);
    }
    record.currentUserMembershipStatus = 'accepted';
    await view.submitEventExploreJoinRequest(record, 'user');
    expect(view.eventsService.requestJoin).toHaveBeenCalledTimes(3);
    expect(list.patchVisibleItemByKey).not.toHaveBeenCalled();
    expect(view.activityStore.patchUserCounterDeltas).not.toHaveBeenCalled();
  });

  it('submits the selected slot once and removes the last place from the open-only list', async () => {
    const { view, record, list } = exploreAction();
    view.eventExploreFilters.set({ ...defaults, openSpotsOnly: true });
    record.upcomingSlots = [{ id: 'unknown' }, { id: 'full', acceptedMembers: 3, capacityTotal: 3 }];
    const full = (slotSourceId?: string) => view.isEventExploreSelectionFull(record, { slotSourceId });
    expect(full()).toBe(false);
    expect(full('unknown')).toBe(false);
    expect(full('absent')).toBe(false);
    expect(view.isEventExploreSelectionFull({}, { slotSourceId: 'missing' })).toBe(false);
    view.eventsService.requestJoin.mockResolvedValue({ slotSourceId: 'full', membershipStatus: 'pending', full: true });
    await view.submitEventExploreJoinRequest(record, 'user', { bookingConfirmed: true, slotSourceId: 'full' });
    expect(view.eventsService.requestJoin).toHaveBeenCalledWith('user', '299',
      expect.objectContaining({ bookingConfirmed: false, pendingReason: 'waitlist' }));
    expect(list.removeVisibleItemByIdentity).toHaveBeenCalledWith('events:299', { totalDelta: -1 });
    expect(list.reinsertVisibleItem).not.toHaveBeenCalled();
  });

  it('allows checkout updates without duplicating an existing membership or bringing back a hidden card', async () => {
    const { view, record, rows, list } = exploreAction();
    record.currentUserMembershipStatus = 'accepted';
    rows.clear();
    view.eventsService.requestJoin.mockResolvedValue({ membershipStatus: 'unchanged', full: false });
    for (const update of [
      { checkoutState: 'waiting' }, { checkoutState: 'approval-pending' }, { checkoutState: 'approved' },
      { checkoutState: 'pay' }, { pendingReason: 'waitlist' }, { pendingReason: 'approval' }, { checkoutState: 'cancelled' }
    ]) {
      await view.submitEventExploreJoinRequest(record, 'user', { ...update, basketItems: [{ id: 'ticket' }] });
    }
    expect(view.eventsService.requestJoin).toHaveBeenCalledTimes(6);
    expect(list.reinsertVisibleItem).not.toHaveBeenCalled();
    expect(view.activitiesStore.emitActivityEventSaveResult.mock.lastCall![0].acceptedMembers).toBe(2);
  });

  it('uses the first editor preload across repeated opens, clearing view state on close', async () => {
    const { view } = openExplore();
    vi.mocked(view.prewarmEventEditorPopup).mockRestore();
    view.closeEventExplore();
    view.openEventExplore();
    view.openEventExplore();
    view.closeEventExplore();
    view.openEventExplore();
    await vi.dynamicImportSettled();
    expect(view.eventEditorPrewarmStarted).toBe(true);
    expect(view.isOpen).toBe(true);
    expect(view.eventExploreStickyLabel).toBe('No items');
  });

  it('uses the stored viewer for direct draft navigation and skips a missing session', async () => {
    const { request, view, userId } = openExplore();
    const read = vi.fn();
    Object.assign(view.eventCheckoutDraftStore, { read });
    request.set({ type: 'eventCheckoutDraft', sourceId: 'trip' });
    TestBed.tick();
    expect(read).toHaveBeenCalledExactlyOnceWith('user', 'trip');
    view.activeUserId.set('');
    await view.continueCheckoutDraftBySourceId('fallback');
    expect(read).toHaveBeenCalledWith('user', 'fallback');
    userId.set('');
    TestBed.tick();
    view.userProfileStore.getActiveUserId = () => '';
    await view.continueCheckoutDraftBySourceId('none');
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('keeps keyed saves in place and reloads only when the position of a new event is unknown', () => {
    const { view, runtime, members, save } = openExplore();
    view.applyActivityEventSave({ id: 'outside' });
    expect(view.visibleEventExploreRecordById('missing')).toBeNull();
    const { rows, list } = liveList(view);
    const reload = vi.fn();
    Object.assign(list, { reload });
    const row = { ...rows.get('events:299'), title: 'Edit', imageUrl: 'pic', location: ' Room ',
      acceptedMembers: 0, pendingMembers: 0, activity: 0, capacityTotal: 9, full: true };
    save.set(row);
    TestBed.tick();
    expect(rows.get('events:299')).toMatchObject({ title: 'Edit', location: 'Room', acceptedMembers: 0, pendingMembers: 0 });
    rows.get('events:299').activity = 0;
    runtime.set({ updatedMs: 1, eventId: '299', activityDelta: 0 });
    members.set({ updatedMs: 1, id: '299', acceptedMembers: 0, pendingMembers: 0 });
    TestBed.tick();
    expect(rows.get('events:299').activity).toBe(0);
    view.eventExploreFilters.set({ ...defaults, openSpotsOnly: true });
    view.applyActivityEventSave(row);
    expect(rows.has('events:299')).toBe(false);
    view.locallyTrackedMembershipSourceIds.add('joined');
    view.checkoutDraftReleaseSourceIds.set(new Set(['leaving']));
    view.applyActivityEventSave({ id: 'joined' });
    view.applyActivityEventSave({ id: 'leaving' });
    expect(reload).not.toHaveBeenCalled();
    view.applyActivityEventSave({ id: 'unseen' });
    expect(reload).toHaveBeenCalledOnce();
    view.closeEventExplore();
    view.applyActivityEventSave({ id: 'outside' });
    runtime.set({ updatedMs: 2, eventId: '298', activityDelta: 9 });
    members.set({ updatedMs: 2, id: '298', acceptedMembers: 9 });
    TestBed.tick();
    expect(rows.get('events:298')).toMatchObject({ activity: 2, acceptedMembers: 3 });
    expect(reload).toHaveBeenCalledOnce();
  });

  it('restores a paid card within the loaded range, respecting filters and active owner', async () => {
    const { view, rows, record, list } = draftAction();
    rows.clear();
    view.eventsService.peekKnownRecordById.mockReturnValue(record);
    view.applyActivityMembersSyncState({ id: '299', checkoutResultState: 'succeeded' });
    expect(list.reinsertVisibleItem).toHaveBeenCalledExactlyOnceWith(record, { totalDelta: 1, loadedRange: 'before-or-within' });
    view.eventExploreFilters.set({ ...defaults, mode: 'Mingle' });
    await view.restorePaidCheckoutEventExploreRecord('299');
    await view.restorePaidCheckoutEventExploreRecord(' ');
    expect(view.visibleEventExploreRecordById(' ')).toBeNull();
    expect(view.eventsService.queryKnownRecordById).not.toHaveBeenCalled();
    view.closeEventExplore();
    await view.restorePaidCheckoutEventExploreRecord('299');
    expect(list.reinsertVisibleItem).toHaveBeenCalledOnce();
    expect(EventExploreInfoCardConverter.normalizeTopic(null)).toBe('');
  });

  it('projects an off-page draft only from the known event and keeps the release scoped to its owner', async () => {
    const { view, rows, draft, record } = draftAction();
    rows.clear();
    view.eventsService.peekKnownRecordById.mockReturnValue(record);
    expect(view.checkoutDraftEntries()[0].record).toBe(record);
    view.eventsService.leaveEvent.mockResolvedValue({ sourceId: '299', membershipStatus: 'trashed',
      acceptedMembers: 0, pendingMembers: 0, full: false, capacityTotal: 7 });
    await view.clearCheckoutDraft(draft);
    expect(view.activityStore.patchUserCounterDeltas).not.toHaveBeenCalled();
    expect(view.eventsService.queryKnownRecordById).not.toHaveBeenCalled();
  });

  it('keeps a ticketed direct confirmation separate from checkout updates', async () => {
    const { record, view } = exploreAction();
    record.ticketing = true;
    record.activity = 0;
    view.eventsService.requestJoin.mockResolvedValue({ membershipStatus: 'accepted', acceptedMembers: 3,
      pendingMembers: 0, capacityTotal: 7, full: false });
    view.runEventExploreJoinAction(record);
    await view.dialogStore.open.mock.calls[0][0].onConfirm();
    expect(view.eventsService.requestJoin).toHaveBeenCalledWith('user', '299',
      expect.objectContaining({ bookingConfirmed: true }));
    expect(view.activitiesStore.emitActivityEventSaveResult.mock.lastCall![0].activity).toBe(0);
    view.onEventExploreMenuSelect({ item: { id: 'unknown' }, context: { menu: 'unused' } });
  });

  it('resolves topic tones once and builds menu objects only when the user requests the menu', () => {
    const { view, record } = exploreAction();
    const build = vi.spyOn(view, 'infoCardMenuItems');
    const card = view.exploreRow({ ...record, topics: ['#Músic', '## Tech', 'local'] }, 'Friday');
    expect(card.card.footerChips).toEqual([
      { label: '#Músic', toneClass: 'section-arts' }, { label: '#Tech', toneClass: 'section-identity' },
      { label: '#local', toneClass: '' }
    ]);
    expect(build).not.toHaveBeenCalled();
    const menu = view.infoCardMenuItems(record, card.card, card.card.menuActions);
    expect(menu.map((item: any) => item.id).join('\n')).toBe(card.menuIds);
    const tones = EventExploreInfoCardConverter.topicTones([
      { options: ['#Tech', ''], toneClass: 'first' }, { options: ['tech'], toneClass: 'second' }
    ]);
    expect([...tones]).toEqual([['tech', 'first']]);
  });

  it('keeps organizer and viewer actions distinct across public, blind and series cards', () => {
    const { record } = exploreAction();
    const convert = (fields: object) => EventExploreInfoCardConverter.convert({ ...record, ...fields }, { activeUserId: 'user' });
    const cards = EventExploreInfoCardConverter.convertList([{ ...record, topics: ['#Music'], creatorName: undefined, capacityTotal: 0 }]);
    expect(cards[0].menuActions).not.toContain('addWatchlist');
    expect(cards[0].mediaEnd?.label).toBe('0 / 0');
    expect(cards[0].mediaStart?.leadingAccessory?.label).toBe('OR');
    const host = convert({ creatorUserId: 'user', creatorInitials: 'AL', blindMode: 'Open Event',
      visibility: 'Friends only', distanceKm: 3, type: 'hosting' });
    expect(host.menuActions).toEqual(['view', 'notifyParticipants']);
    expect(host.mediaEnd?.interactive).toBe(true);
    const series = convert({ slotsEnabled: true, nextSlot: { timeframe: 'Tuesday' }, full: true, checkoutResultState: 'pending',
      blindMode: 'Blind Event', visibility: 'Invitation only', pendingMembers: 1, watched: true });
    expect(series.mediaEnd).toMatchObject({ label: 'Multislot', interactive: false });
    expect(series.menuActions).toContain('removeWatchlist');
    expect(series.menuActions).not.toContain('continueBookingPending');
    expect(convert({ slotsEnabled: true, checkoutResultState: 'deleted' }).surfaceTone).toBe('series');
    expect(convert({ full: true, blindMode: 'Open Event' }).menuActions).toContain('joinWaitlist');
    expect(convert({ currentUserMembershipStatus: 'accepted' }).menuActions).not.toContain('addWatchlist');
    expect(convert({ acceptedMemberUserIds: [' user '] }).menuActions).not.toContain('addWatchlist');
    expect(convert({ checkoutResultState: 'pending' }).menuActions).toContain('continueBookingPending');
    expect(convert({ ticketing: true }).menuActions).toContain('bookEvent');
    expect(convert({ pricing: { enabled: true, basePrice: 1 } }).menuActions).toContain('bookEvent');
    expect(convert({ pricing: { enabled: true }, acceptedMemberUserIds: undefined }).menuActions).toContain('requestJoin');
  });

  it('applies async runtime, membership and save updates to the latest keyed event exactly once', () => {
    const { view, runtime, members, save } = openExplore();
    const { rows, list } = liveList(view);
    const other = rows.get('events:298');
    const event = rows.get('events:299');
    runtime.set({ updatedMs: 1, eventId: '299', activityDelta: 1 });
    rows.delete('events:299');
    rows.set('hosting:299', { ...event, type: 'hosting', activity: 6 });
    TestBed.tick();
    expect(rows.get('hosting:299').activity).toBe(7);
    runtime.set({ updatedMs: 1, eventId: '299', activityDelta: 1 });
    members.set({ updatedMs: 2, id: '299', acceptedMembers: 4, pendingMembers: 0, capacityTotal: 8,
      acceptedMemberDelta: 1, pendingMemberDelta: -1, currentUserMembershipStatus: 'accepted' });
    TestBed.tick();
    expect(rows.get('hosting:299')).toMatchObject({ activity: 7, acceptedMembers: 4, pendingMembers: 0,
      capacityTotal: 7, currentUserMembershipStatus: 'accepted' });
    save.set({ id: '299', title: 'Saved', imageUrl: ' img ', startAtIso: '2026-02-01', updatedMs: 3 });
    TestBed.tick();
    expect(rows.get('hosting:299')).toMatchObject({ title: 'Saved', imageUrl: 'img', activity: 7, acceptedMembers: 4 });
    expect(rows.get('events:298')).toBe(other);
    expect(list.patchVisibleItemByKey).toHaveBeenCalledTimes(3);
    view.eventExploreFilters.set({ ...defaults, openSpotsOnly: true });
    members.set({ updatedMs: 4, id: '299', full: true });
    TestBed.tick();
    expect(list.removeVisibleItemByIdentity).toHaveBeenCalledWith('hosting:299', { totalDelta: -1 });
    runtime.set({ updatedMs: 5, eventId: '299', activityDelta: -8 });
    TestBed.tick();
    expect(list.patchVisibleItemByKey).toHaveBeenCalledTimes(3);
  });

  it('uses the emitted visible page on the previous Components snapshot', () => {
    const { view } = openExplore();
    const row = { id: 'e', type: 'invitations', acceptedMembers: 1, pendingMembers: 3, capacityTotal: 5 };
    view.onEventExploreSmartListStateChange({ items: [row] });
    const patchVisibleItem = vi.fn();
    view.eventExploreSmartList = { sourceItemSnapshot: () => undefined, patchVisibleItem };
    expect(view.applyVisibleEventExploreMembersSync({ id: 'e', acceptedMembers: 2, pendingMembers: 2,
      viewerMembershipRemoved: true })).toBe(true);
    const [match, patch] = patchVisibleItem.mock.calls[0];
    expect(match(row)).toBe(true);
    expect(patch()).toMatchObject({ acceptedMembers: 2, pendingMembers: 2, checkoutBasket: null, pendingReason: null });
    view.onEventExploreSmartListStateChange({ items: [] });
    expect(view.applyVisibleEventExploreMembersSync({ id: 'e' })).toBe(false);
  });

  it.each(['reopen', 'switch', 'remove', 'update', 'current'])('handles late paid checkout after %s', async change => {
    const { view } = openExplore();
    const { rows, list } = liveList(view);
    const pending = deferred<unknown>();
    view.eventsService = { peekKnownRecordById: () => null, queryKnownRecordById: () => pending.promise };
    const restored = { ...rows.get('events:299'), title: 'Paid' };
    const request = view.restorePaidCheckoutEventExploreRecord('299');
    if (change === 'reopen') view.exploreOpenRevision++;
    if (change === 'switch') view.activeUserId.set('other');
    if (change === 'remove') rows.delete('events:299');
    if (change === 'update') rows.set('events:299', { ...restored, activity: 8 });
    pending.resolve(restored);
    await request;
    expect(list.patchVisibleItemByKey).toHaveBeenCalledTimes(change === 'current' ? 1 : 0);
    expect(list.reinsertVisibleItem).not.toHaveBeenCalled();
  });
});

describe('checkout continuation after owner approval', () => {
  function approvalPopup(status: string, cachedStatus: string = 'pending') {
    const { component } = popup();
    const record = { id: 'event', currentUserMembershipStatus: status, approvalRequired: true };
    Object.assign(component, {
      checkoutDraftReleaseSourceIds: signal(new Set()),
      activityMembersService: { peekMembersByOwner: () => [{ userId: 'user', status: cachedStatus }] },
      visibleEventExploreRecordById: () => record,
      eventsService: { peekKnownRecordById: () => record },
      openEventExploreCheckout: vi.fn()
    });
    const draft = { userId: 'user', sourceId: 'event', pendingReason: 'approval', checkoutState: 'approval-pending',
      totalAmount: 100, basketItems: [{ resultState: 'pending' }] };
    return { component, record, draft };
  }

  it.each([
    [[], 'pending'], [['deleted'], 'deleted'], [['succeeded', 'deleted'], 'succeeded'],
    [['pending', 'succeeded'], 'pending'], [['succeeded', undefined], 'pending'],
    [['failed', 'pending'], 'failed'], [['pending', 'failed'], 'failed']
  ] as const)('retains the checkout result priority for %j', (states, expected) => {
    const { component, draft } = approvalPopup('pending');
    expect(component.checkoutDraftResultState({ ...draft, basketItems: states.map(resultState => ({ resultState })) }))
      .toBe(expected);
  });

  it('keeps payment locked until the current membership is accepted', async () => {
    const { component, record, draft } = approvalPopup('pending', 'accepted');
    expect(component.canContinueCheckoutDraft({ draft, record })).toBe(false);
    await component.openCheckoutDraftForm({ draft, record });
    expect(component.openEventExploreCheckout).toHaveBeenCalledWith(record,
      { approvalGranted: false, pendingReason: 'approval' });
  });

  it('uses confirmed acceptance despite the old pending draft and member cache', async () => {
    const { component, record, draft } = approvalPopup('accepted');
    expect(component.checkoutDraftMenuVisual({ draft, record }).label).toBe('event.checkout.ready.for.payment');
    await component.restoreCheckoutDraft({ draft, record }, true);
    expect(component.openEventExploreCheckout).toHaveBeenCalledWith(record,
      { approvalGranted: true, pendingReason: null });
  });

  it('does not resurrect acceptance from a stale member cache after removal', () => {
    const { component, record, draft } = approvalPopup('none', 'accepted');
    expect(component.canContinueCheckoutDraft({ draft, record })).toBe(false);
  });

  it('restores only this viewer’s unmodified drafts from the page without fetching individual baskets', async () => {
    const { component } = popup();
    const store = component.eventCheckoutDraftStore;
    const pending = { checkoutState: 'approval-pending', acceptedPolicyIds: ['policy'] };
    Object.assign(store, { clear: vi.fn(), save: vi.fn(), read: vi.fn((_user, id) => ({
      changed: { ...pending, basketChanged: true }, local: { checkoutState: 'waiting' }, approval: pending
    } as Record<string, unknown>)[id]) });
    const row = (id: string, status = 'waiting', extra = {}) => ({
      id, checkoutResultState: 'pending', checkoutBasket: {
        userId: 'user', sourceId: id, status, items: [{ kind: 'event' }, { kind: 'sub_event', subEventId: ' sub ' },
          { kind: 'sub_event' }], pricingSummaryRows: [{ key: 'fee' }], lineItems: [{ id: 'line' }], ...extra
      }
    });
    const items = [row('wait'), row('approval', 'approval-pending', { slotSourceId: ' slot ', selectedDateKey: ' day ',
      checkoutSessionId: ' s ', expiresAtIso: ' time ', appliedPromoCodes: ['promo'] }),
      { ...row('failed', 'failed'), checkoutResultState: 'failed' }, row('changed'), row('local'),
      { ...row('done'), checkoutResultState: 'succeeded' }, { id: 'deleted', checkoutResultState: 'deleted' },
      row('foreign', 'waiting', { userId: 'other' }), row('wrong', 'waiting', { sourceId: 'other' }),
      row('empty', 'waiting', { items: [] }), { id: 'missing' }];
    component.isOpen = true;
    component.preferencesRequest = Promise.resolve(true);
    component.activitiesService.loadExplore.mockResolvedValue({ items });
    component.eventsService = { loadCheckoutBasketByEvent: vi.fn() };
    await component.loadEventExplorePage(query);
    expect(component.eventsService.loadCheckoutBasketByEvent).not.toHaveBeenCalled();
    expect(store.clear).toHaveBeenCalledWith('user', 'deleted');
    expect(store.save.mock.calls.map(([draft]: any[]) => draft)).toMatchObject([
      { sourceId: 'wait', pendingReason: 'waitlist', optionalSubEventIds: ['sub'], acceptedPolicyIds: [] },
      { sourceId: 'approval', pendingReason: 'approval', acceptedPolicyIds: ['policy'], slotSourceId: 'slot', appliedPromoCodes: ['promo'] },
      { sourceId: 'failed', pendingReason: null }
    ]);
    component.activeUserId.set(' ');
    await component.loadEventExplorePage(query);
    expect(store.save).toHaveBeenCalledTimes(3);
  });
});
