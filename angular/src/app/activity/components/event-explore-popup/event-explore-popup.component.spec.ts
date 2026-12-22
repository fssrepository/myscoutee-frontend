import { ChangeDetectorRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivityMembersService, ActivitiesService, EventsService, GameService, ShareTokensService, WorkspaceUsersService } from '../../../shared/core';
import { DialogStore } from '@fssrepository/myscoutee-components';
import { ActivitiesPopupStore } from '../../../shared/ui/context/stores/activity/activities-popup.store';
import { WorkspaceProfileStore } from '../../../shared/ui/context/stores/profile/workspace-profile.store';

import { EventCheckoutDraftStore } from '../../../shared/ui/context/stores/event/event-checkout-draft.store';
import { EventCheckoutDialogStore } from '../../../shared/ui/context/stores/event/event-checkout-dialog.store';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';
import { AppRuntimeStore } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/app/app-runtime.store';
import { ActivityStore } from '../../../shared/ui/context/stores/activity/activity.store';
import { MemberMenuStore } from '../../../shared/ui/context/stores/app/member-menu.store';
import { EventSubeventsPopupStore } from '../../../shared/ui/context/stores/event/event-subevents-popup.store';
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
    eventExploreFilters: signal({ ...defaults }), preferencesReady: signal(false),
    eventExploreOrder: signal('upcoming'), eventExploreView: signal('day'), eventExploreSortKeys: new Map(),
    usersService: { loadPageFilterPreferences: vi.fn().mockReturnValue(pending.promise) },
    activitiesService: { loadExplore: vi.fn().mockResolvedValue({ items: [], total: 0 }) },
    eventCheckoutDraftStore: { reconcileExpiredEventDrafts: vi.fn() },
    explanationGuide: { registerContext: vi.fn().mockReturnValue(() => undefined) },
    chatShare: { controls: () => [] },
    cdr: { markForCheck: vi.fn() }, dialogStore: { open: vi.fn() },
    prewarmEventEditorPopup: vi.fn(), refreshUsersDirectory: vi.fn(), closeMembersPopup: vi.fn(),
    restoreServerCheckoutDrafts: vi.fn().mockResolvedValue(undefined), reloadEventExploreSmartList: vi.fn()
  });
  return { component, pending };
}

describe('Explore nonblocking preference loading', () => {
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
  it('keeps the first pending Explore request open when the lazy component initializes its user', () => {
    const userId = signal('user');
    const request = signal<unknown>({ type: 'eventExplore', updatedMs: 1 });
    TestBed.configureTestingModule({ providers: [
      ...[ActivityMembersService, ActivitiesService, EventsService, ShareTokensService, WorkspaceUsersService,
        WorkspaceProfileStore, DialogStore, EventCheckoutDialogStore].map(provide => ({ provide, useValue: {} })),
      { provide: ChangeDetectorRef, useValue: { markForCheck: vi.fn() } },
      { provide: GameService, useValue: { getGameCardsUsersSnapshot: () => [] } },
      { provide: WorkspaceUserProfileStore, useValue: { activeUserId: userId, activeUserProfile: () => null } },
      { provide: AppRuntimeStore, useValue: { isDataSourceAvailable: () => true } },
      { provide: ActivityStore, useValue: { activityMembersSync: signal(null), activityEventRuntimeSync: signal(null) } },
      { provide: MemberMenuStore, useValue: { activitiesNavigationRequest: request,
        clearActivitiesNavigationRequest: () => request.set(null) } },
      { provide: ActivitiesPopupStore, useValue: { activityEventSave: signal(null) } },
      { provide: EventSubeventsPopupStore, useValue: { eventSubeventsListPopup: signal(null) } },
      { provide: EventCheckoutDraftStore, useValue: { drafts: signal([]) } }
    ] });
    vi.spyOn(EventExplorePopupComponent.prototype as unknown as { prewarmEventEditorPopup(): void },
      'prewarmEventEditorPopup').mockImplementation(() => undefined);
    const component = TestBed.runInInjectionContext(() => new EventExplorePopupComponent());
    const view = component as unknown as { isOpen: boolean; activeUserId: () => string };
    TestBed.tick();
    expect(request()).toBeNull();
    expect(view.activeUserId()).toBe('user');
    expect(view.isOpen).toBe(true);
    userId.set('other-user');
    TestBed.tick();
    expect(view.isOpen).toBe(false);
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
    const draft = { sourceId: 'event', pendingReason: 'approval', checkoutState: 'approval-pending',
      totalAmount: 100, basketItems: [{ resultState: 'pending' }] };
    return { component, record, draft };
  }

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
    await component.continueCheckoutDraft({ draft, record });
    expect(component.openEventExploreCheckout).toHaveBeenCalledWith(record,
      { approvalGranted: true, pendingReason: null });
  });

  it('does not resurrect acceptance from a stale member cache after removal', () => {
    const { component, record, draft } = approvalPopup('none', 'accepted');
    expect(component.canContinueCheckoutDraft({ draft, record })).toBe(false);
  });
});
