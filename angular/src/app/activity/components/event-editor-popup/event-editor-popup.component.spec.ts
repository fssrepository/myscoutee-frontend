import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { By } from '@angular/platform-browser';
import { AppMenuComponent } from '@fssrepository/myscoutee-components';
import { MYSCOUTEE_UI_PROVIDERS } from '../../../shared/ui/context/ui.providers';
import { EventEditorPopupStore } from '../../../shared/ui/context/stores/event/event-editor-popup.store';
import { ActivityEventDetailDTO } from '../../../shared/core/contracts/common/activity.interface';
import { EventEditorPopupComponent } from './event-editor-popup.component';

describe('Event visibility field', () => {
  it('keeps the selector above the image, reflects edits and locks the selection in preview', () => {
    TestBed.configureTestingModule({ providers: [...MYSCOUTEE_UI_PROVIDERS, provideRouter([]), provideHttpClient()] });
    const store = TestBed.inject(EventEditorPopupStore);
    const fixture = TestBed.createComponent(EventEditorPopupComponent);
    store.open('create');
    fixture.detectChanges();
    const host = fixture.debugElement;
    const field = () => host.query(By.css('[data-guide-control="event-editor-visibility"]'));
    expect(host.query(By.css('.ui-popup__header [data-guide-control="event-editor-visibility"]'))).toBeNull();
    const menu = field().injector.get(AppMenuComponent);
    const gallery = host.query(By.css('[data-guide-field="event-images"]'));
    expect(field().nativeElement.compareDocumentPosition(gallery.nativeElement) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(menu.trigger).toMatchObject({ label: 'public', disabled: false });
    const items = menu.items;
    fixture.detectChanges();
    expect(field().injector.get(AppMenuComponent).items).toBe(items);
    const choose = (index: number) => field().triggerEventHandler('itemSelect', {
      context: items[index].context, sourceEvent: new Event('click')
    });
    choose(1);
    fixture.detectChanges();
    expect(menu.trigger).toMatchObject({ label: 'friends.only', palette: 'blue' });
    expect(menu.items.map(item => item.checked)).toEqual([false, true, false]);
    store.openView(new ActivityEventDetailDTO().apply({ id: 'preview', visibility: 'Invitation only' }));
    fixture.detectChanges();
    expect(menu.trigger).toMatchObject({ label: 'invitation.only', disabled: true });
    choose(0);
    fixture.detectChanges();
    expect(menu.trigger?.label).toBe('invitation.only');
    expect(host.query(By.css('[data-guide-control="event-editor-publication"]'))).toBeNull();
  });

  it('places publish and unpublish beside the save action only when editing', () => {
    TestBed.configureTestingModule({ providers: [...MYSCOUTEE_UI_PROVIDERS, provideRouter([]), provideHttpClient()] });
    const store = TestBed.inject(EventEditorPopupStore);
    const fixture = TestBed.createComponent(EventEditorPopupComponent);
    const publication = () => fixture.debugElement.query(
      By.css('.ui-popup__header [data-guide-control="event-editor-publication"]')
    );
    store.open('create');
    fixture.detectChanges();
    expect(publication()).toBeNull();
    store.openEdit(new ActivityEventDetailDTO().apply({
      id: 'draft', status: 'D', title: 'Hike', subtitle: 'A day in the hills', capacityMin: 1, capacityMax: 4,
      startAtIso: '2027-01-03T09:00:00Z', endAtIso: '2027-01-03T15:00:00Z', blindMode: 'Blind Event'
    }));
    fixture.detectChanges();
    expect(publication().nativeElement.textContent).toContain('campaign');
    expect(publication().classes['ui-popup__action--compact-mobile']).toBe(true);
    expect(publication().nativeElement.disabled).toBe(false);
    fixture.componentInstance.isSavePending.set(true);
    fixture.detectChanges();
    expect(publication().nativeElement.disabled).toBe(true);
    fixture.componentInstance.isSavePending.set(false);
    store.openEdit(new ActivityEventDetailDTO().apply({ id: 'published', status: 'A' }));
    fixture.detectChanges();
    expect(publication().nativeElement.textContent).toContain('visibility_off');
    store.openCheckoutReview(new ActivityEventDetailDTO().apply({ id: 'checkout' }));
    fixture.detectChanges();
    expect(publication()).toBeNull();
  });
});

describe('Event editor mode isolation', () => {
  function editor(mode: 'Casual' | 'Tournament' | 'Mingle') {
    const detail = new ActivityEventDetailDTO().apply({ id: 'event', mode });
    const component = Object.create(EventEditorPopupComponent.prototype);
    Object.assign(component, {
      eventDetailLoadSequence: 0, editingEventId: signal('event'), editorTarget: 'hosting',
      activeUserId: () => 'owner', resetEditorContext: vi.fn(),
      draft: signal(detail), eventEditorStore: { isOpen: () => true, open: vi.fn(), openEdit: vi.fn() },
      routeDelay: { withRequestTimeout: (_route: string, request: Promise<unknown>) => request },
      eventsService: { loadEventDetailById: vi.fn().mockResolvedValue(detail),
        queryMingleState: vi.fn().mockResolvedValue({ eventId: 'event', roundNumber: 3 }) },
      isLoadingEventData: signal(false), eventVisibilityReady: signal(false), minimumMinglePlannedRounds: signal(1),
      eventDetailDTOBelongsToActiveAdmin: () => true
    });
    return { component, detail };
  }

  for (const mode of ['Casual', 'Tournament', 'Mingle'] as const) {
    for (const operation of ['open', 'publication reload']) {
      it(`${operation} keeps ${mode} independent of unrelated runtime endpoints`, async () => {
        const { component, detail } = editor(mode);
        if (operation === 'open') await component.openEditRequest('event', 'hosting', false);
        else await component.reloadEventEditorAfterPublication('event', 'A');
        expect(component.eventEditorStore.openEdit).toHaveBeenCalledWith(detail);
        expect(component.eventsService.queryMingleState).toHaveBeenCalledTimes(mode === 'Mingle' ? 1 : 0);
        expect(component.minimumMinglePlannedRounds()).toBe(mode === 'Mingle' ? 3 : 1);
      });
    }
  }

  it('does not query live rounds for an editor request that was replaced while loading', async () => {
    const { component } = editor('Mingle');
    component.eventsService.loadEventDetailById.mockImplementation(async () => {
      component.editingEventId.set('another-event');
      return new ActivityEventDetailDTO().apply({ id: 'event', mode: 'Mingle' });
    });
    await component.openEditRequest('event', 'hosting', false);
    expect(component.eventsService.queryMingleState).not.toHaveBeenCalled();
    expect(component.eventEditorStore.openEdit).not.toHaveBeenCalled();
  });
});

describe('event editor location changes', () => {
  function stage(id: string, startAt: string, location: string) {
    return { id, startAt, location, name: id, description: '', endAt: '', optional: false, capacityMin: 1,
      capacityMax: 10, membersAccepted: 0, membersPending: 2, carsPending: 0, accommodationPending: 0, suppliesPending: 1 };
  }

  function editor(stages: ActivityEventDetailDTO['subEvents']) {
    const draft = signal(new ActivityEventDetailDTO().apply({location: 'Start', subEvents: stages}));
    const component = Object.assign(Object.create(EventEditorPopupComponent.prototype), {
      draft, eventStructureReadOnly: signal(false), isPublishedManageMode: signal(false)
    });
    return {draft, component};
  }

  it('reuses the chronology across edits and recalculates it when the source changes', () => {
    const {draft, component} = editor(Array.from({length: 300}, (_, i) =>
      stage(String(i), i === 299 ? '2026-03-01' : '2026-03-02', i === 299 ? 'First' : 'Next')));
    const original = draft().subEvents;
    const order = vi.spyOn(ActivityEventDetailDTO, 'subEventRoute');
    try {
      const initial = component.eventLocationRouteStops();
      expect(initial).toEqual(['Start', 'First', 'Next']);
      expect(component.eventLocationRouteStops()).toBe(initial);
      component.onEventLocationChange(' Changed ');
      expect(component.eventLocationRouteStops()).toEqual(['Changed', 'Next']);
      expect(draft().subEvents[299]).toMatchObject({ location: 'Changed', membersPending: 2, suppliesPending: 1 });
      expect(draft().subEvents[0]).toBe(original[0]);
      expect(original[299].location).toBe('First');
      const changed = draft().subEvents;
      component.onEventLocationChange('Changed');
      expect(draft().subEvents).toBe(changed);
      component.onEventLocationChange('');
      expect(component.eventLocationRouteStops()).toEqual(['Next']);
      expect(order).toHaveBeenCalledTimes(1);

      draft.set(new ActivityEventDetailDTO().apply({ subEvents: [stage('new', '2026-02-01', 'Original')] }));
      component.onEventLocationChange('Park');
      expect(draft().subEvents[0].location).toBe('Park');
      expect(component.eventLocationRouteStops()).toEqual(['Park']);
      expect(order).toHaveBeenCalledTimes(2);
    } finally {
      order.mockRestore();
    }
  });

  it('keeps stable ties, aliases and published locations', () => {
    const {draft, component} = editor([stage('unknown', 'bad', 'Last'), stage('first', '2026-01-01', 'Old'),
      stage('other', '2026-01-01', 'Other'), stage('first', '', 'Alias')]);
    component.onEventLocationChange('Hall');
    expect(draft().subEvents.map(item => item.location)).toEqual(['Last', 'Hall', 'Other', 'Hall']);
    expect(component.eventLocationRouteStops()).toEqual(['Hall', 'Other', 'Last']);
    component.isPublishedManageMode.set(true);
    component.onEventLocationChange('New');
    expect(component.eventLocationRouteStops()).toEqual(['New', 'Hall', 'Other', 'Last']);
    component.eventStructureReadOnly.set(true);
    component.onEventLocationChange('Blocked');
    expect(draft().location).toBe('New');
  });

  it('accepts empty schedules and does not change the first location for missing IDs', () => {
    const {draft, component} = editor([]);
    component.onEventLocationChange('Home');
    expect(component.eventLocationRouteStops()).toEqual(['Home']);
    draft().subEvents = [stage('', '', '')];
    expect(draft().syncFirstSubEventLocation('New').subEvents[0].location).toBe('');
  });
});

describe('Event editor membership and checkout', () => {
  function editor() {
    TestBed.configureTestingModule({ providers: [...MYSCOUTEE_UI_PROVIDERS, provideRouter([]), provideHttpClient()] });
    const fixture = TestBed.createComponent(EventEditorPopupComponent);
    const component = fixture.componentInstance as any;
    const store = TestBed.inject(EventEditorPopupStore);
    vi.spyOn(component, 'activeUserId').mockReturnValue('guest');
    const members = component.activityMembersService;
    const roster = vi.spyOn(members, 'peekMembersByOwner').mockReturnValue([]);
    const query = vi.spyOn(members, 'queryMembersByOwner').mockResolvedValue([]);
    const counts = vi.spyOn(members, 'peekCountsByOwner').mockReturnValue(null);
    const detail = new ActivityEventDetailDTO().apply({
      id: 'trip', acceptedMemberUserIds: ['guest'], acceptedMembers: 1, pendingMembers: 3, capacityTotal: 7
    });
    const load = vi.spyOn(component.eventsService, 'loadEventDetailById').mockResolvedValue(detail);
    const save = vi.spyOn(component.eventsService, 'saveActivityEvent').mockResolvedValue(detail);
    fixture.detectChanges();
    return { component, fixture, store, detail, load, save, query, counts, roster };
  }

  it('uses the event response without fetching a parallel roster or requesting members for a new draft', async () => {
    const { component, fixture, store, query, load } = editor();
    component.openCreateRequest('hosting');
    expect(store.mode()).toBe('create');
    expect(query).not.toHaveBeenCalled();
    await component.openEditRequest('trip', 'events', true);
    fixture.detectChanges();
    expect(load).toHaveBeenCalledExactlyOnceWith('guest', 'trip');
    expect(store.readOnly()).toBe(true);
    expect(component.draft().pendingMembers).toBe(3);
    expect(query).not.toHaveBeenCalled();
  });

  it('uses the accepted viewer in the loaded detail even before a roster has been opened', () => {
    const { component, fixture, store, detail, roster } = editor();
    store.openView(detail);
    fixture.detectChanges();
    const [item] = component.eventEditorCheckoutStatusMenuItems({
      sourceId: 'trip', eventTitle: 'Park', pendingReason: 'approval'
    });
    expect(item).toMatchObject({ label: 'continue', icon: 'event_available', disabled: false, palette: 'red',
      ariaLabel: 'Continue checkout for Park' });
    expect(roster).not.toHaveBeenCalled();
  });

  it.each([
    ['waitlist', 'waiting.place', 'hourglass_empty', 'amber'],
    ['approval', 'waiting.approval', 'pending_actions', 'orange']
  ])('displays the %s status without projecting the roster for each label', (pendingReason, suffix, icon, palette) => {
    const { component, fixture, store, detail, roster } = editor();
    store.openView(detail.apply({ acceptedMemberUserIds: ['another'] }));
    fixture.detectChanges();
    const draft = { pendingReason, sourceId: 'trip' };
    const [item] = component.eventEditorCheckoutStatusMenuItems(draft);
    expect(item).toMatchObject({ label: 'event.editor.checkout.' + suffix, icon, disabled: true, palette });
    expect(roster).not.toHaveBeenCalled();
    expect(component.eventEditorCheckoutStatusMenuItems({ ...draft, checkoutSessionId: ' session ' })[0].disabled).toBe(false);
    expect(component.eventEditorCheckoutStatusMenuItems({ sourceId: 'trip' })[0].disabled).toBe(false);
  });

  function editable(id = 'trip') {
    return new ActivityEventDetailDTO().apply({
      id, status: 'DR', title: 'Hike', subtitle: 'A day in the hills', capacityMin: 1, capacityMax: 4,
      startAtIso: '2027-01-03T09:00:00Z', endAtIso: '2027-01-03T15:00:00Z', acceptedMembers: 2,
      pendingMembers: 1, capacityTotal: 7
    });
  }

  it('updates checkout eligibility for the current viewer on acceptance and removal', () => {
    const { component, fixture, store, detail } = editor();
    store.openView(detail);
    fixture.detectChanges();
    const draft = { pendingReason: 'waitlist', sourceId: 'trip' };
    const sync = (changes: object) => {
      component.activityStore.emitActivityMembersSync({ id: 'trip', acceptedMembers: 3, pendingMembers: 2, capacityTotal: 5, ...changes });
      fixture.detectChanges();
    };
    sync({ id: 'other', viewerMembershipRemoved: true });
    expect(component.eventEditorCanContinueCheckoutDraft(draft)).toBe(true);
    sync({ viewerMembershipRemoved: true });
    expect(component.eventEditorCanContinueCheckoutDraft(draft)).toBe(false);
    sync({ currentUserMembershipStatus: 'pending' });
    expect(component.eventEditorCanContinueCheckoutDraft(draft)).toBe(false);
    sync({ currentUserMembershipStatus: 'accepted' });
    expect(component.eventEditorCanContinueCheckoutDraft(draft)).toBe(true);
    expect(component.eventEditorCanContinueCheckoutDraft({ ...draft, sourceId: 'other' })).toBe(false);
    component.activeUserId.mockReturnValue('different');
    expect(component.eventEditorCanContinueCheckoutDraft(draft)).toBe(false);
  });

  it('saves with the latest counts without copying or querying the roster', async () => {
    const { component, fixture, store, save, query, counts, roster } = editor();
    store.openEdit(editable());
    fixture.detectChanges();
    await component.persistEventDetailDTO();
    expect(save.mock.calls[0][0]).toMatchObject({ acceptedMembers: 2, pendingMembers: 1, capacityTotal: 7 });
    component.activityStore.emitActivityMembersSync({ id: 'trip', acceptedMembers: 9, pendingMembers: 2, capacityTotal: 4 });
    fixture.detectChanges();
    await component.persistEventDetailDTO();
    expect(save.mock.calls[1][0]).toMatchObject({ acceptedMembers: 9, pendingMembers: 2, capacityTotal: 9 });
    counts.mockReturnValue({ acceptedMembers: 1, pendingMembers: 5, capacityTotal: 3 });
    await component.persistEventDetailDTO();
    expect(save.mock.calls[2][0]).toMatchObject({ acceptedMembers: 1, pendingMembers: 5, capacityTotal: 4 });
    expect(query).not.toHaveBeenCalled();
    expect(roster).not.toHaveBeenCalled();
  });

  it('does not close or rename the next draft when an earlier save returns', async () => {
    const { component, fixture, store, save } = editor();
    store.openEdit(editable());
    fixture.detectChanges();
    let finish!: (value: ActivityEventDetailDTO) => void;
    save.mockReturnValue(new Promise(resolve => { finish = resolve; }));
    const first = component.runImmediateSave();
    expect(component.isSavePending()).toBe(true);
    component.close();
    store.openEdit(editable('other'));
    fixture.detectChanges();
    finish(editable('server'));
    await first;
    expect(store.isOpen()).toBe(true);
    expect(component.draft().id).toBe('other');
    expect(component.isSavePending()).toBe(false);
  });

  it('does not show a previous editable draft after a missing event response', async () => {
    const { component, fixture, store, load } = editor();
    store.openEdit(editable());
    fixture.detectChanges();
    component.close();
    load.mockResolvedValue(null);
    await component.openEditRequest('gone', 'events', false);
    fixture.detectChanges();
    expect(component.isLoadingEventData()).toBe(false);
    expect(component.draft().id).not.toBe('trip');
    expect(component.canSaveEventDetailDTO()).toBe(false);
  });

  it('keeps partially overlapping stages inside the range without rebuilding their timeline on each edit', () => {
    const { component: c, fixture, store } = editor();
    store.openEdit(editable());
    fixture.detectChanges();
    const timeline = vi.spyOn(ActivityEventDetailDTO, 'subEventDefinitionTimeline');
    try {
      c.onSubEventDefinitionsChange([
        { id: 'opening', durationMinutes: 60 },
        { id: 'tour', timing: 'During', offsetMinutes: 15, durationMinutes: 20 },
        { id: 'lunch', timing: 'After', offsetMinutes: 5, durationMinutes: 40 }
      ]);
      expect(c.subEventDefinitionsMinimumDurationMs()).toBe(80 * 60000);
      c.onEventDateRangeChange({ startAt: '2027-01-04T10:00', endAt: '2027-01-04T10:20' });
      expect(c.draft().dateRange.endAt).toContain('11:20');
      c.onEventDateRangeChange({ endAt: '2027-01-04T10:50' });
      expect(c.draft().dateRange.startAt).toContain('09:30');
      c.onEventDateRangeChange(null);
      expect(timeline).toHaveBeenCalledTimes(1);
      c.onSubEventDefinitionsChange(undefined);
      expect(c.subEventDefinitionsMinimumDurationMs()).toBe(0);
      expect(timeline).toHaveBeenCalledTimes(2);
    } finally {
      timeline.mockRestore();
    }
  });

  it('normalizes capacity input, allows clearing either limit and enforces the published occupancy floor', () => {
    const { component: c, fixture, store } = editor();
    store.openEdit(editable());
    fixture.detectChanges();
    const target = document.createElement('input');
    target.value = '00038';
    c.onEventCapacityInput({ target });
    c.onEventCapacityInput({ target });
    c.onEventCapacityInput({ target: null });
    expect(target.value).toBe('38');
    c.onEventCapacityMinChange('7.8');
    expect(c.draft()).toMatchObject({ capacityMin: 7, capacityMax: 7 });
    c.onEventCapacityMinChange('');
    expect(c.invalidCapacityMin()).toBe(true);
    c.onEventCapacityMaxChange('not a number');
    c.onEventCapacityMaxBlur();
    expect(c.invalidCapacityMax()).toBe(true);
    c.onEventCapacityMinChange(-1);
    expect(c.draft()).toMatchObject({ capacityMin: 0, capacityMax: null });
    c.onEventCapacityMinChange(null);
    c.onEventCapacityMinChange(undefined);
    expect(c.canSaveEventDetailDTO()).toBe(false);
    store.openEdit(editable().apply({ status: 'A', acceptedMemberUserIds: ['one', 'two', 'one', 'three', ' '] }));
    fixture.detectChanges();
    c.onEventCapacityMaxChange(1);
    c.onEventCapacityMaxBlur();
    expect(c.draft().capacityMax).toBe(3);
    expect(c.getPopupTitle()).toBe('manage.event');
  });

  it('keeps payment deadline edits local until a valid save and retains hours while disabled', () => {
    const { component: c, store, fixture } = editor();
    store.openEdit(editable().apply({ paymentDeadlineEnabled: false, paymentDeadlineHours: 3 }));
    fixture.detectChanges();
    const save = () => c.paymentDeadlineSettingsModel().onMenuSelect();
    const disabled = () => c.paymentDeadlineSettingsModel().headerControls[0].items[0].disabled;
    expect(disabled()).toBe(true);
    save();
    c.changeDeadline({ enabled: true });
    expect(c.paymentDeadlineDraft()).toBeNull();
    c.openPaymentDeadlineSettings();
    c.changeDeadline({ enabled: true, hours: -1 });
    expect(c.paymentDeadlineToggleItems()[0].checked).toBe(true);
    expect(disabled()).toBe(true);
    save();
    expect(c.draft().paymentDeadlineEnabled).toBe(false);
    c.changeDeadline({ hours: 2.5 });
    expect(disabled()).toBe(true);
    c.changeDeadline({ hours: 0 });
    expect(disabled()).toBe(false);
    save();
    expect(c.paymentDeadlineMenuItems()[0].palette).toBe('blue');
    expect(c.draft()).toMatchObject({ paymentDeadlineEnabled: true, paymentDeadlineHours: 0 });
    c.openPaymentDeadlineSettings();
    c.changeDeadline({ enabled: false, hours: NaN });
    save();
    expect(c.draft()).toMatchObject({ paymentDeadlineEnabled: false, paymentDeadlineHours: 0 });
    expect(c.paymentDeadlineMenuItems()[0].palette).toBe('slate');
    c.openPaymentDeadlineSettings();
    c.paymentDeadlineSettingsModel().onClose();
    expect(c.paymentDeadlineDraft()).toBeNull();
  });

  it('routes editor toggles through the menu and restricts topics to five unique values', () => {
    const { component: c, store, fixture } = editor();
    store.openEdit(editable().apply({ blindMode: 'Open Event', ticketing: false, approvalRequired: false }));
    fixture.detectChanges();
    const select = (context?: object, action?: string) =>
      c.onEventEditorMenuSelect({ context, action, sourceEvent: new Event('click', { cancelable: true }) });
    const toggle = (action: string) => select({ menu: 'event-intel', action });
    select();
    toggle('toggle-blind-mode');
    expect(c.draft().blindMode).toBe('Blind Event');
    toggle('toggle-blind-mode');
    toggle('toggle-ticketing');
    toggle('toggle-approval-required');
    vi.spyOn(c.workspace, 'active').mockReturnValue(null);
    toggle('toggle-auto-inviter');
    expect(c.draft()).toMatchObject({ blindMode: 'Open Event', ticketing: true, approvalRequired: true, autoInviter: true });
    expect(c.eventIntelMenuItems()).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'event-ticketing', palette: 'gold' }),
      expect.objectContaining({ id: 'event-approval-required', palette: 'orange' })
    ]));
    c.workspace.active.mockReturnValue({ groupType: 'community', groupId: 'private' });
    toggle('toggle-auto-inviter');
    expect(c.draft().autoInviter).toBe(true);
    const topic = (name: string, action?: string) => select({ menu: 'topics', topic: name }, action);
    topic(' ');
    topic('missing', 'remove');
    expect(c.draft().topics).toEqual([]);
    for (const name of ['walk', 'run', 'bike', 'city', 'park', 'six']) topic(name);
    expect(c.draft().topics).toHaveLength(5);
    topic('walk');
    topic('park', 'remove');
    expect(c.draft().topics).toHaveLength(3);
  });

  it('keeps the first unique gallery image as the cover and clears old details', () => {
    const { component: c } = editor();
    c.patchDraft({ imageUrl: 'old', imageUrls: undefined });
    expect(c.eventImageUrls()).toEqual(['old']);
    c.onEventImageUrlsChange([' first ', 'second', 'first', ' ']);
    c.onEventImageDetailsChange({});
    expect(c.eventImageUrls()).toEqual(['first', 'second']);
    expect(c.normalizedEventImageUrl()).toBe('first');
    c.onEventImageUrlsChange(null);
    expect(c.normalizedEventImageUrl()).toBe('');
    c.patchDraft({ imageUrls: undefined, imageUrl: undefined });
    expect(c.eventImageUrls()).toEqual([]);
    expect(c.normalizedEventImageUrl()).toBe('');
  });

  it('keeps all structural fields unchanged when viewing another event', async () => {
    const { component: c, fixture, store, save } = editor();
    store.openView(editable());
    fixture.detectChanges();
    const before = c.draft();
    const click = new Event('click');
    c.onEventDateRangeChange(null);
    c.onSubEventDefinitionsChange([]);
    c.onEventModeChange('Tournament');
    c.onMingleConfigurationChange({});
    c.onEventFrequencyChange('Daily');
    c.onEventSlotsEnabledChange(true);
    c.onSubEventsEnabledChange(true);
    c.openSlotOverrideEditor({});
    c.onEventImageUrlsChange(['other']);
    c.onEventImageDetailsChange({});
    c.onEventCapacityMinChange(8);
    c.onEventCapacityMaxChange(2);
    c.onEventCapacityMaxBlur();
    c.toggleEventApprovalRequired(click);
    c.toggleEventAutoInviter(click);
    c.toggleEventTicketing(click);
    c.toggleEventBlindMode(click);
    c.toggleEventTopic('city', 'remove');
    c.openPaymentDeadlineSettings();
    c.onEventLocationChange('other');
    c.saveEventDetailDTO();
    expect(await c.persistEventDetailDTO()).toBeNull();
    expect(c.draft()).toBe(before);
    expect(c.paymentDeadlineDraft()).toBeNull();
    expect(c.slotOverrideEditor()).toBeNull();
    expect(save).not.toHaveBeenCalled();
  });

  it('uses the same month ends as the runtime and preserves the slot anchor across pages', () => {
    const { component: c } = editor();
    c.patchDraft({ frequency: 'Monthly', dateRange: { startAt: '2027-01-01T00:00', endAt: '2027-08-31T23:59' } });
    c.openSlotOverrideEditor({ slot: { id: 'walk', startAt: '2027-01-31T10:00' }, slotIndex: 2 });
    const dates = () => c.slotOverrideOccurrenceMenuItems().map((item: any) => item.id.slice(0, 10));
    const select = (control: string, id: string) => c.slotOverridePopupModel().onMenuSelect({
      control: { id: 'slot-override-' + control }, itemSelect: { id, sourceEvent: new Event('click') }
    });
    expect(c.slotOverridePopupModel().title).toBe('Override Slot 3');
    expect(dates()).toEqual(['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30', '2027-05-31']);
    expect(c.slotOverridePrevPagerItems()[0].disabled).toBe(true);
    select('occurrence', 'bad-date');
    expect(c.slotOverrideOccurrenceMenuItems()[0].checked).toBe(true);
    select('occurrence', '2027-02-28T10:00');
    expect(c.slotOverrideOccurrenceMenuItems()[1].checked).toBe(true);
    c.onSlotOverrideDefinitionsChange([{ id: 'tea', name: 'Tea', durationMinutes: 45 }]);
    c.onSlotOverrideDefinitionsChange([{ id: 'tea', name: 'Tea', durationMinutes: 30 }]);
    expect(c.draft().slotTemplates).toMatchObject([{ id: 'walk-override-2027-02-28', overrideDate: '2027-02-28' }]);
    select('next', 'next');
    expect(dates()).toEqual(['2027-06-30', '2027-07-31', '2027-08-31']);
    expect(c.slotOverrideNextPagerItems()[0].disabled).toBe(true);
    select('prev', 'prev');
    select('occurrence', '2027-02-28T10:00');
    expect(c.slotOverrideEditor().definitions[0].durationMinutes).toBe(30);
    c.slotOverridePopupModel().onClose(new Event('click'));
    expect(c.slotOverrideEditor()).toBeNull();
  });

  it('starts on the event horizon even when the daily template is several years old', () => {
    const { component: c } = editor();
    c.patchDraft({ frequency: 'Daily', dateRange: { startAt: '2031-02-01T12:00', endAt: '2031-02-03T12:00' } });
    c.openSlotOverrideEditor({ slot: { id: 'walk', startAt: '2025-01-01T10:00' }, slotIndex: 0 });
    expect(c.slotOverrideOccurrenceMenuItems().map((item: any) => item.id.slice(0, 10)))
      .toEqual(['2031-02-02', '2031-02-03']);
  });

  function publication(published = false) {
    const setup = editor();
    const { component: c, fixture, store } = setup;
    const source = editable();
    if (published) source.status = 'A';
    store.openEdit(source);
    fixture.detectChanges();
    const send = vi.spyOn(c.eventsService, published ? 'unpublishItem' : 'publishItem')
      .mockResolvedValue({ changed: true, counterDelta: { events: 1 } });
    const delta = vi.spyOn(c.activityStore, 'patchUserCounterDeltas').mockImplementation(() => {});
    const sync = vi.spyOn(c.activitiesStore, 'emitActivityEventSaveResult');
    const reload = vi.spyOn(c.eventSubeventsStore, 'requestEventSubeventsReload');
    const action = (id: string) => c.eventEditorPopupModel().onAction({ action: { id }, sourceEvent: new Event('click') });
    action('other');
    expect(c.dialogStore.dialog()).toBeNull();
    action('event-editor-publication');
    expect(c.dialogStore.dialog()).toMatchObject({ message: 'Hike', confirmPalette: published ? 'orange' : 'green' });
    return { ...setup, c, send, delta, sync, reload };
  }

  it.each([true, false])('keeps publication status and counters in sync for a published=%s event', async published => {
    const { c, fixture, load, send, delta, sync, reload } = publication(published);
    await c.dialogStore.confirm();
    fixture.detectChanges();
    expect(send).toHaveBeenCalledExactlyOnceWith('guest', 'trip');
    expect(sync).toHaveBeenCalledWith(expect.objectContaining({ id: 'trip', status: published ? 'DR' : 'A' }));
    expect(delta).toHaveBeenCalledExactlyOnceWith('guest', { events: 1 }, null);
    expect(reload).toHaveBeenCalledExactlyOnceWith('trip');
    expect(load).toHaveBeenCalledExactlyOnceWith('guest', 'trip');
    expect(c.currentSourcePublished()).toBe(!published);
    expect(c.dialogStore.dialog()).toBeNull();
  });

  it.each(['account', 'event', 'reopened'])('ignores a publication confirmation after changing the %s', async change => {
    const { c, store, fixture, send } = publication();
    if (change === 'account') c.activeUserId.mockReturnValue('different');
    else store.openEdit(editable(change === 'event' ? 'other' : 'trip'));
    fixture.detectChanges();
    await c.dialogStore.confirm();
    expect(send).not.toHaveBeenCalled();
  });

  it('updates the original event and counters without changing the new draft or dismissing its dialog', async () => {
    const { c, store, fixture, load, send, delta, sync } = publication();
    let finish!: (value: object) => void;
    send.mockReturnValue(new Promise(resolve => { finish = resolve; }));
    const first = c.dialogStore.confirm();
    store.openEdit(editable('other'));
    fixture.detectChanges();
    c.dialogStore.openInfo('Another event');
    finish({ changed: true });
    await first;
    expect(sync).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 'trip', status: 'A' }));
    expect(delta).toHaveBeenCalledExactlyOnceWith('guest', {}, null);
    expect(c.currentSourcePublished()).toBe(false);
    expect(c.draft()).toMatchObject({ id: 'other', status: 'DR' });
    expect(load).not.toHaveBeenCalled();
    expect(c.dialogStore.dialog().message).toBe('Another event');
  });

  it('does not request the campaign of the previous draft while opening another event', () => {
    const { component: c, store, fixture } = editor();
    const reference = vi.spyOn(c.campaigns, 'loadReference').mockResolvedValue(undefined);
    store.openEdit(editable().apply({ campaignId: 'trip-campaign' }));
    fixture.detectChanges();
    store.openEdit(editable('other'));
    fixture.detectChanges();
    expect(reference).toHaveBeenCalledExactlyOnceWith('trip-campaign');
  });

  it('does not send a late publication result to a different signed-in user', async () => {
    const { c, send, sync, delta, load } = publication(true);
    send.mockImplementation(async () => {
      c.activeUserId.mockReturnValue('another');
      return { changed: true };
    });
    await c.dialogStore.confirm();
    expect(sync).not.toHaveBeenCalled();
    expect(delta).not.toHaveBeenCalled();
    expect(load).not.toHaveBeenCalled();
  });

  it.each([null, { changed: false, reason: 'In use' }])('keeps publication retryable when the server declines %j', async result => {
    const { c, send, sync, load } = publication();
    send.mockResolvedValue(result);
    await c.dialogStore.confirm();
    expect(c.dialogStore.dialog().errorMessage).toBe(result?.reason ?? 'Event publication state did not change.');
    expect(c.currentSourcePublished()).toBe(false);
    expect(sync).not.toHaveBeenCalled();
    expect(load).not.toHaveBeenCalled();
  });

  it('uses the checkout presentation directly for selection, policies, promo actions and payment', () => {
    const { component: c, fixture, store } = editor();
    const items = [{ id: 'a', title: 'Seat', meta: 'Park', amount: 12, currency: 'EUR', quantity: 2 },
      { id: 'b', title: 'Tour', meta: '', amount: 0, currency: '' }];
    const rows = [{ key: 'base', label: 'Seats', amount: 24 }];
    const onBasketAdd = vi.fn(), onBasketItemMenuSelect = vi.fn(), onPolicyToggle = vi.fn();
    const onFooterItemSelect = vi.fn(), onPaymentMethodChange = vi.fn(), onPromoCodeAction = vi.fn(), onClose = vi.fn();
    const footerItems = [{ id: 'pay', label: 'Pay' }];
    store.openCheckoutReview(editable(), {
      title: 'Order', subtitle: 'Park', showBasketPanel: true, showPricingPanel: () => false,
      basketItems: () => items, basketPricingSummaryRows: () => rows, basketCurrency: 'EUR',
      onBasketAdd, onBasketItemMenuSelect, onPolicyToggle, onFooterItemSelect, onPaymentMethodChange,
      showPromoCodeAction: true, appliedPromoCodeCount: () => 2, onPromoCodeAction, onClose,
      acceptedPolicyIds: () => ['entry'], policyApprovalDisabled: true, footerItems, footerMessage: () => ' Pay now ',
      paymentProvider: 'card', paymentMethodReadOnly: true, paymentNote: 'OK', paymentStatusLabel: 'Paid',
      paymentStatusTone: 'success', paymentTone: 'ready', basketTone: 'waiting'
    });
    fixture.detectChanges();
    const popup = c.eventEditorPopupModel();
    expect(popup).toMatchObject({ title: 'Order', subtitle: 'Park', headerControls: [] });
    expect(c.checkoutPricingPanelVisibility()).toBe(false);
    expect(c.checkoutBasketInputItems()).toBe(items);
    expect(c.checkoutBasketPricingSummaryRows()).toBe(rows);
    expect(c.checkoutPricingRuntimePreview()).toEqual({ rows, totalAmount: 24, currency: 'EUR', emptyLabel: null });
    expect(c.checkoutReviewFooterMessage()).toBe('Pay now');
    const approval = c.eventPoliciesInputConfig.approval;
    expect(approval.enabled()).toBe(true);
    expect(approval.disabled()).toBe(true);
    expect(approval.acceptedPolicyIds()).toEqual(['entry']);
    approval.onToggle('entry');
    expect(onPolicyToggle).toHaveBeenCalledWith('entry');
    const sourceEvent = new Event('click', { cancelable: true });
    const menuEvent = { id: 'remove', sourceEvent };
    c.onCheckoutBasketAdd(sourceEvent);
    c.onCheckoutBasketItemMenuSelect({ item: items[0], menuEvent });
    expect(onBasketAdd).toHaveBeenCalledWith(sourceEvent);
    expect(onBasketItemMenuSelect).toHaveBeenCalledWith(items[0], menuEvent);
    expect(c.checkoutPromoCodeMenuItems()[0].counter.value).toBe(2);
    c.onCheckoutPromoCodeMenuSelect(menuEvent);
    c.onCheckoutPromoCodeMenuSelect({ id: 'checkout-promo-codes', sourceEvent });
    expect(onPromoCodeAction).toHaveBeenCalledExactlyOnceWith(sourceEvent);
    const itemSelect = { ...c.checkoutReviewFooterMenuItems()[0], sourceEvent };
    popup.onMenuSelect({ itemSelect });
    expect(onFooterItemSelect).toHaveBeenCalledWith(itemSelect);
    store.updateCheckoutReviewPhase('payment', footerItems);
    fixture.detectChanges();
    expect(approval.enabled()).toBe(false);
    expect(c.showCheckoutPaymentPanel()).toBe(true);
    expect(c.checkoutPaymentMethodReadOnly()).toBe(true);
    expect(c.checkoutPaymentTone()).toBe('ready');
    expect(c.checkoutBasketTone()).toBe('waiting');
    expect(c.checkoutPaymentStatusTone()).toBe('success');
    expect(c.checkoutPaymentStatusLabel()).toBe('Paid');
    expect(c.checkoutPaymentNote()).toBe('OK');
    expect(c.checkoutPaymentProvider()).toBe('card');
    c.onCheckoutPaymentMethodChange({ id: 'visa' });
    expect(onPaymentMethodChange).toHaveBeenCalledWith({ id: 'visa' });
    popup.onClose();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('falls back to empty checkout panels and honors totals supplied by the payment step', () => {
    const { component: c, fixture, store, detail } = editor();
    store.openCheckoutReview(detail, {
      basketItems: () => undefined, basketPricingSummaryRows: () => null, basketCurrency: ' ',
      checkoutPhase: 'payment', basketTotalAmount: 13
    });
    fixture.detectChanges();
    expect(c.checkoutBasketTotalAmount()).toBe(13);
    expect(c.checkoutPricingRuntimePreview()).toEqual({ rows: [], totalAmount: 0, currency: 'USD',
      emptyLabel: 'event.editor.basket.no.selected.items' });
    expect(c.checkoutBasketTone()).toBe('neutral');
    expect(c.checkoutPaymentTone()).toBe('payment');
    expect(c.checkoutPromoCodeMenuItems()[0].counter).toBeNull();
    expect(c.checkoutReviewFooterMessage()).toBe('');
    expect(c.checkoutPaymentMethod()).toBeNull();
    expect(c.checkoutPaymentStatusTone()).toBe('neutral');
    store.updateCheckoutReviewPresentation({ hidePaymentPanel: true, checkoutPhase: 'payment', footerMessage: 'OK' });
    expect(c.showCheckoutPaymentPanel()).toBe(false);
    expect(c.checkoutReviewFooterMessage()).toBe('OK');
    expect(c.showCheckoutBasketInput()).toBe(false);
    expect(c.eventPoliciesInputConfig.approval.enabled()).toBe(false);
    expect(c.formatCheckoutDateRange(undefined, null)).toBe('');
    const start = '2027-01-03T09:00';
    expect(c.formatCheckoutDateRange(start, null)).toContain('Jan 3, 2027 ·');
    expect(c.formatCheckoutDateRange('', start)).toBe(c.formatCheckoutDateRange(start, null));
    expect(c.formatCheckoutDateRange(start, '2027-01-03T12:00')).toContain(' · ');
    for (const end of ['2028-01-03T09:00', '2027-02-03T09:00', '2027-01-04T09:00']) {
      expect(c.formatCheckoutDateRange(start, end)).toContain(' - ');
      expect(c.formatCheckoutDateRange(start, end)).not.toContain(' · ');
    }
  });

  it('handles create and edit requests, leaving unrelated requests and previously handled Escape keys alone', async () => {
    const { component: c, fixture, store, load } = editor();
    const nav = c.memberMenuStore;
    const escape = () => new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    const outside = escape();
    c.onEscapePressed(outside);
    expect(outside.defaultPrevented).toBe(false);
    nav.requestActivitiesNavigation({ type: 'eventEditorMembers', ownerId: 'trip' });
    fixture.detectChanges();
    expect(store.isOpen()).toBe(false);
    nav.requestActivitiesNavigation({ type: 'eventEditorCreate', target: 'events' });
    fixture.detectChanges();
    expect(c.draft().id).toMatch(/^e\d+$/);
    expect(store.mode()).toBe('create');
    expect(nav.activitiesNavigationRequest()).toBeNull();
    const handled = escape();
    handled.preventDefault();
    c.onEscapePressed(handled);
    expect(store.isOpen()).toBe(true);
    const close = escape();
    window.dispatchEvent(close);
    fixture.detectChanges();
    expect(close.defaultPrevented).toBe(true);
    expect(store.isOpen()).toBe(false);
    nav.requestActivitiesNavigation({ type: 'eventEditor', target: 'events', eventId: 'trip', readOnly: true });
    fixture.detectChanges();
    await fixture.whenStable();
    expect(load).toHaveBeenCalledExactlyOnceWith('guest', 'trip');
    expect(store.readOnly()).toBe(true);
  });

  it('accepts a work campaign once and ignores a selection returned for the previous editor', () => {
    const { component: c, fixture, store } = editor();
    vi.spyOn(c.workspace, 'isWork').mockReturnValue(true);
    const open = vi.spyOn(c.campaigns, 'open').mockResolvedValue(undefined);
    store.openEdit(editable());
    fixture.detectChanges();
    const menu = () => c.eventIntelMenuItems()[0];
    const choose = () => c.onEventEditorMenuSelect({ id: 'event-campaign' });
    expect(menu().detail).toBe('campaign.select');
    choose();
    const select = open.mock.calls[0][0] as (value: object | null) => void;
    select({ id: 'open', title: 'Weekend' });
    expect(menu().detail).toBe('Weekend');
    select(null);
    expect(c.draft().campaignId).toBeNull();
    c.patchDraft({ campaignId: 'missing' });
    expect(menu().detail).toBe('campaign.select');
    store.openView(editable('other'));
    fixture.detectChanges();
    choose();
    expect(open).toHaveBeenCalledTimes(1);
    select({ id: 'old' });
    expect(c.draft().campaignId).toBeFalsy();
  });

  it('discards unsaved stage previews for the same event and respects the live Mingle round floor', () => {
    const { component: c, store, fixture } = editor();
    const stages = c.eventSubeventsStore;
    vi.spyOn(stages, 'eventSubeventsListPopup').mockReturnValue({ eventId: 'trip' });
    const preview = vi.spyOn(stages, 'emitEventSubeventsDefinitionDraftPreview');
    const discard = vi.spyOn(stages, 'discardEventSubeventsDefinitionDraft');
    store.openEdit(editable());
    fixture.detectChanges();
    c.onEventModeChange('Tournament');
    c.onSubEventsEnabledChange(false);
    expect(preview).toHaveBeenLastCalledWith(expect.objectContaining({ eventId: 'trip', mode: 'Tournament', definitions: [] }));
    c.onEventModeChange('Mingle');
    c.onMingleConfigurationChange({ plannedRounds: 6, groupSize: 5 });
    expect(c.draft()).toMatchObject({ subEventsEnabled: true, mingleConfiguration: { plannedRounds: 6, groupSize: 5 } });
    c.close();
    expect(discard).toHaveBeenCalledExactlyOnceWith('trip');
    const live = editable().apply({ status: 'A', mode: 'Mingle',
      mingleConfiguration: ActivityEventDetailDTO.normalizeMingleConfiguration({ groupSize: 7 }) });
    store.openEdit(live);
    fixture.detectChanges();
    c.minimumMinglePlannedRounds.set(3);
    c.onMingleConfigurationChange({ groupSize: 8, plannedRounds: 1 });
    expect(c.draft().mingleConfiguration).toMatchObject({ groupSize: 7, plannedRounds: 3 });
    expect(c.resolveMinimumMinglePlannedRounds(live, { eventId: 'trip', roundNumber: 0 })).toBe(1);
    expect(c.resolveMinimumMinglePlannedRounds(live, { eventId: 'trip', roundNumber: 160 })).toBe(100);
    expect(c.resolveMinimumMinglePlannedRounds({ mode: 'Mingle' }, {})).toBe(1);
    expect(c.resolveMinimumMinglePlannedRounds(live, {})).toBe(1);
  });

  it('updates slot controls from the existing schedule configuration and guards unavailable pages', () => {
    const { component: c, fixture, store } = editor();
    store.openEdit(editable());
    fixture.detectChanges();
    const config = c.slotsInputConfig;
    expect(config.frequencyLabel('Bi-weekly')).toBe('schedule.frequency.bi.weekly');
    expect(config.frequencyLabel('One-time')).toBe('schedule.frequency.custom');
    expect(config.frequencyLabel('Daily')).toBe('schedule.frequency.daily');
    config.enabledChange(true);
    expect(config.frequency()).toBe('Custom');
    c.patchDraft({ dateRange: { startAt: '2027-01-01T00:00', endAt: '2028-07-01T23:59' } });
    const slot = { id: 'walk', startAt: '2027-01-03T11:00' };
    const next = { id: 'next', sourceEvent: new Event('click') };
    expect(c.slotOverridePopupTitle()).toBe('event.editor.slot.override.title');
    expect(c.slotOverridePopupSubtitle()).toBe('');
    expect(c.slotOverrideOccurrenceMenuItems()).toEqual([]);
    expect(c.slotOverridePrevPagerItems()).toEqual([]);
    expect(c.slotOverrideNextPagerItems()).toEqual([]);
    expect(c.slotOverrideOccurrenceMenuTrigger().disabled).toBe(true);
    c.onSlotOverrideOccurrenceSelect({ id: slot.startAt });
    c.onSlotOverridePagerSelect(next);
    c.onSlotOverrideDefinitionsChange([]);
    c.openSlotOverrideEditor({ slot: { startAt: 'missing' } });
    expect(c.slotOverrideEditor()).toBeNull();
    for (const [frequency, rule] of [
      ['Custom', 'Custom at'], ['Yearly', 'Every year on'], ['Bi-weekly', 'Every second Sunday'],
      ['Weekly', 'Every Sunday'], ['Daily', 'Every day']
    ]) {
      config.frequencyChange(frequency);
      c.openSlotOverrideEditor({ slot, slotIndex: 0 });
      expect(c.slotOverridePopupSubtitle()).toContain(rule);
      c.onSlotOverridePagerSelect({ ...next, id: 'prev' });
      c.onSlotOverridePagerSelect({ ...next, id: 'unrelated' });
      c.onSlotOverridePopupMenuSelect({ control: { id: 'other' } });
      expect(c.slotOverrideEditor().selectedStartAt).toBe(slot.startAt);
    }
    const first = c.slotOverrideEditor();
    c.patchDraft({ dateRange: { startAt: slot.startAt, endAt: slot.startAt } });
    c.onSlotOverridePagerSelect(next);
    expect(c.slotOverrideEditor()).toBe(first);
    c.closeSlotOverrideEditor();
    config.enabledChange(true);
    expect(config.frequency()).toBe('Daily');
    config.enabledChange(false);
    expect(c.draft()).toMatchObject({ slotsEnabled: false, slotTemplates: [], frequency: 'One-time' });
  });

  it('only resumes an available checkout from the read-only header', () => {
    const { component: c, fixture, store, detail } = editor();
    const draft = { sourceId: 'trip', eventTitle: 'Hike', pendingReason: 'waitlist' };
    const read = vi.spyOn(c.eventCheckoutDraftStore, 'read').mockReturnValue(draft);
    const navigate = vi.spyOn(c.memberMenuStore, 'requestActivitiesNavigation').mockImplementation(() => {});
    store.openView(detail);
    fixture.detectChanges();
    const popup = c.eventEditorPopupModel();
    const [menu] = popup.headerControls;
    expect(menu.id).toBe('event-editor-checkout-status');
    const resume = () => popup.onMenuSelect({ itemSelect: {
      context: menu.items[0].context, sourceEvent: new Event('click')
    } });
    resume();
    read.mockReturnValue(null);
    resume();
    read.mockReturnValue(draft);
    c.acceptedViewerId.set('');
    resume();
    expect(navigate).toHaveBeenCalledExactlyOnceWith({ type: 'eventCheckoutDraft', sourceId: 'trip' });
  });

  it('keeps unsaved input for retry, commits a successful save once and clears the stage preview', async () => {
    const { component: c, fixture, store, save } = editor();
    const stages = c.eventSubeventsStore;
    const clear = vi.spyOn(stages, 'clearEventSubeventsDefinitionDraft');
    vi.spyOn(stages, 'eventSubeventsListPopup').mockReturnValue({ eventId: 'trip' });
    store.openEdit(editable());
    fixture.detectChanges();
    c.onSubEventsEnabledChange(true);
    c.patchDraft({ title: '' });
    await c.runImmediateSave();
    expect(save).not.toHaveBeenCalled();
    c.patchDraft({ title: 'Retry' });
    save.mockResolvedValueOnce(null);
    const submit = vi.spyOn(c, 'runImmediateSave');
    const select = () => c.onEventEditorMenuSelect({ context: { menu: 'save' } });
    select();
    select();
    await submit.mock.results[0].value;
    expect(save).toHaveBeenCalledTimes(1);
    expect(store.isOpen()).toBe(true);
    expect(c.draft().title).toBe('Retry');
    expect(clear).not.toHaveBeenCalled();
    select();
    await submit.mock.results[1].value;
    expect(clear).toHaveBeenCalledExactlyOnceWith('trip');
    expect(store.isOpen()).toBe(false);
  });

  it('handles incomplete review data and invalid deadlines without allowing an invalid publication', async () => {
    const { component: c, fixture, store, load } = editor();
    expect(c.currentEventIdentity()).toBe('');
    expect(c.checkoutReviewFooterMenuItems()).toEqual([]);
    c.requestEventPublicationChange('publish');
    await c.reloadEventEditorAfterPublication('trip', 'A');
    expect(load).not.toHaveBeenCalled();
    store.openEdit(editable());
    fixture.detectChanges();
    c.requestEventPublicationChange('unpublish');
    c.onEventEditorMenuSelect({ context: { menu: 'unknown' } });
    c.patchDraft({ pricing: { enabled: true }, paymentDeadlineEnabled: true, paymentDeadlineHours: -1 });
    c.requestEventPublicationChange('publish');
    expect(c.dialogStore.dialog()).toBeNull();
    c.patchDraft({ paymentDeadlineHours: 1.2 });
    expect(c.canSaveEventDetailDTO()).toBe(false);
    c.patchDraft({ paymentDeadlineHours: 0 });
    expect(c.canSaveEventDetailDTO()).toBe(true);
    c.patchDraft({ capacityMin: null, timeframe: null, dateRange: {} });
    expect(c.eventCapacityMaxMinimum()).toBe(0);
    expect(c.checkoutPaymentEventTimeframe()).toBe('');
    c.onEventDateRangeChange(null);
    const range = c.eventDateRangeWithMinimum({ startAt: '', endAt: '' }, 'start');
    expect(new Date(range.endAt).getTime() - new Date(range.startAt).getTime()).toBe(3600000);
    c.applyEventMembership({ acceptedMemberUserIds: [null, 'guest', ' guest '] });
    expect(c.publishedCapacityOccupancyFloor()).toBe(1);
    c.applyEventMembership({});
    expect(c.publishedCapacityOccupancyFloor()).toBe(0);
    expect(c.eventDetailDTOBelongsToActiveAdmin({})).toBe(false);
  });

  it.each([false, true])('shows an error when no viewer is available for publication, published=%s', async published => {
    const { component: c, fixture, store, load } = editor();
    store.openEdit(editable().apply({ status: published ? 'A' : 'DR' }));
    fixture.detectChanges();
    c.activeUserId.mockReturnValue('');
    c.requestEventPublicationChange(published ? 'unpublish' : 'publish');
    await c.dialogStore.confirm();
    expect(c.dialogStore.dialog()).toMatchObject({ confirmTone: 'danger', cancelLabel: null });
    await c.openEditRequest('trip', 'hosting', false);
    expect(load).not.toHaveBeenCalled();
  });

  it('does not close a newer dialog when publication succeeds in the same editor', async () => {
    const { c, send, load } = publication();
    send.mockImplementation(async () => {
      c.dialogStore.openInfo('Next');
      return { sourceId: 'trip' };
    });
    await c.dialogStore.confirm();
    expect(load).toHaveBeenCalledExactlyOnceWith('guest', 'trip');
    expect(c.dialogStore.dialog().message).toBe('Next');
  });

  it('keeps the existing creator or falls back to the signed-in profile when the server omits the avatar', () => {
    const { component: c } = editor();
    const profile = vi.spyOn(c.userProfileStore, 'getUserProfile').mockReturnValue(null);
    vi.spyOn(c.userProfileStore, 'activeUserProfile').mockReturnValue({ images: ['guest.jpg'] });
    expect(c.enrichEventDisplaySync({})).toMatchObject({ creatorAvatarUrl: null, organizerUserId: null });
    expect(c.enrichEventDisplaySync({ userId: 'host' }).creatorAvatarUrl).toBeNull();
    expect(c.enrichEventDisplaySync({ userId: 'guest' }).creatorAvatarUrl).toBe('guest.jpg');
    profile.mockReturnValue({ images: ['host.jpg'] });
    expect(c.enrichEventDisplaySync({ creatorUserId: 'host' }).creatorAvatarUrl).toBe('host.jpg');
  });

  it('keeps a generated ID through creation, ignores a late save after an account switch and accepts a server ID', async () => {
    const { component: c, fixture, store, save } = editor();
    const emit = vi.spyOn(c.activitiesStore, 'emitActivityEventSaveResult');
    c.openCreateRequest('hosting');
    fixture.detectChanges();
    const id = c.draftEventId();
    c.patchDraft({ id: '', title: 'Weekend', subtitle: 'Park', capacityMin: 2, capacityMax: 3 });
    expect(c.currentEventIdentity()).toBe(id);
    save.mockResolvedValueOnce(editable('server'));
    await c.persistEventDetailDTO();
    expect(c.draftEventId()).toBe('server');
    expect(c.currentEventIdentity()).toBe('server');
    store.openEdit(editable());
    fixture.detectChanges();
    c.patchDraft({ id: '' });
    save.mockImplementationOnce(async () => {
      c.activeUserId.mockReturnValue('switched');
      return editable();
    });
    expect(await c.persistEventDetailDTO()).toBeNull();
    expect(emit).toHaveBeenCalledTimes(1);
    c.close();
    store.openCreate();
    fixture.detectChanges();
    c.patchDraft({ id: '', title: 'Walk', subtitle: 'Hill', capacityMin: 1, capacityMax: 2 });
    save.mockResolvedValueOnce({ title: 'Walk' });
    await c.persistEventDetailDTO();
    expect(c.currentEventIdentity()).toMatch(/^e\d+$/);
  });

  it('handles missing Mingle runtime and never applies a late round to another event', async () => {
    const { component: c, fixture, store, load } = editor();
    const mingle = editable().apply({ mode: 'Mingle' });
    load.mockResolvedValue(mingle);
    const rounds = vi.spyOn(c.eventsService, 'queryMingleState').mockRejectedValueOnce(new Error('offline'));
    await c.openEditRequest('trip', 'events', false);
    fixture.detectChanges();
    expect(c.draft().id).toBe('trip');
    expect(c.minimumMinglePlannedRounds()).toBe(1);
    rounds.mockImplementationOnce(async () => {
      store.openEdit(editable('new'));
      return { eventId: 'trip', roundNumber: 8 };
    });
    await c.openEditRequest('trip', 'events', false);
    fixture.detectChanges();
    expect(c.minimumMinglePlannedRounds()).toBe(1);
    expect(c.draft().id).toBe('new');
  });

  it('updates legacy and named overrides for the same day without rebuilding unrelated stage definitions', () => {
    const { component: c } = editor();
    const startAt = '2027-01-03T11:00';
    const day = '2027-01-03';
    const slot = { id: 'walk', startAt };
    const [base, other, legacy, duplicate] = ActivityEventDetailDTO.normalizeSlotTemplates([
      slot, { id: 'meal', startAt, overrideDate: day },
      { ...slot, overrideDate: day, subEventDefinitions: [{ durationMinutes: 45 } as any] },
      { ...slot, id: 'walk-override-' + day, overrideDate: day }
    ]);
    c.patchDraft({ frequency: 'Daily', dateRange: { startAt, endAt: '2027-01-07T10:00' },
      slotTemplates: [base, other, legacy, duplicate] });
    c.openSlotOverrideEditor({ slot, slotIndex: 0 });
    expect(c.slotOverrideEditor().definitions[0].durationMinutes).toBe(45);
    c.onSlotOverrideDefinitionsChange([{ durationMinutes: 60 }]);
    expect(c.draft().slotTemplates.map((entry: any) => entry.id)).toEqual(['walk', 'meal', duplicate.id]);
    expect(c.draft().slotTemplates[0]).toBe(base);
    expect(c.draft().slotTemplates[1]).toBe(other);
    c.onSlotOverrideOccurrenceSelect({ id: '2027-01-04T11:00' });
    c.onSlotOverrideOccurrenceSelect({ id: startAt });
    expect(c.slotOverrideEditor().definitions[0].durationMinutes).toBe(60);
  });

  it('normalizes imported schedules and ignores incompatible source events', () => {
    const { component: c, fixture, store } = editor();
    store.openEdit(editable());
    fixture.detectChanges();
    store.openEdit({ id: 'wrong' });
    fixture.detectChanges();
    expect(c.currentEventIdentity()).toBe('');
    expect(c.canSaveEventDetailDTO()).toBe(false);
    store.openEdit({ ...editable(), frequency: 'Weekly', slotsEnabled: false });
    fixture.detectChanges();
    expect(c.draft().frequency).toBe('One-time');
    store.openEdit({ ...editable(''), frequency: 'Unknown', slotsEnabled: true });
    fixture.detectChanges();
    expect(c.draft().frequency).toBe('Custom');
    expect(c.currentEventIdentity()).toBe('');
    store.close();
    fixture.detectChanges();
    expect(c.eventEditorExplanationContextKey).toBeNull();
  });

  it('preserves duplicate order for imported days and handles incomplete slot labels', () => {
    const { component: c } = editor();
    expect(c.slotOverrideSummaryLabel('')).toBe('event.editor.slot.date.pending');
    expect(c.slotOverrideRuleBadgeLabel({ slot: { startAt: 'bad' } })).toBe('event.editor.slot.rule.pending');
    const startAt = '2027-01-03T11:00';
    const day = '2027-01-03';
    const slot = { id: '', startAt };
    const repeated = { id: 'slot-override-' + day, startAt, overrideDate: day };
    c.patchDraft({ frequency: 'Custom', dateRange: { startAt, endAt: '2027-01-07T10:00' },
      slotTemplates: [repeated, repeated] });
    c.openSlotOverrideEditor({ slot, slotIndex: 0 });
    c.onSlotOverrideDefinitionsChange([]);
    expect(c.draft().slotTemplates).toEqual([{ ...repeated, subEventDefinitions: [], closed: false }]);
  });

  it('resolves the selected day again if the parent reorders slots while the override is open', () => {
    const { component: c } = editor();
    const startAt = '2027-01-03T11:00';
    const slot = { id: 'walk', startAt };
    const other = { id: 'meal', startAt };
    const exception = { id: 'walk-override-2027-01-03', startAt, overrideDate: '2027-01-03' };
    c.patchDraft({ frequency: 'Custom', dateRange: { startAt, endAt: '2027-01-04T10:00' },
      slotTemplates: [slot, exception, other] });
    c.openSlotOverrideEditor({ slot, slotIndex: 0 });
    c.patchDraft({ slotTemplates: [slot, other, exception] });
    c.onSlotOverrideDefinitionsChange([{ durationMinutes: 45 }]);
    expect(c.draft().slotTemplates.map((entry: any) => entry.id)).toEqual(['walk', 'meal', exception.id]);
    expect(c.draft().slotTemplates[1]).toBe(other);
  });
});
