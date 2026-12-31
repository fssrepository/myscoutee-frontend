import { signal } from '@angular/core';
import { APP_STATIC_DATA } from '../../../shared/core/common/app-static-data';
import { ActivitiesChatTemplateComponent } from './templates/chat/activities-chat-template.component';
import { EventCheckoutPopupComponent } from '../event-checkout-popup';
import { PaymentAuthorizationService } from '../../../shared/core/base/services/payments/payment-authorization.service';
import { WorkspaceDeploymentConfigurationService } from '../../../shared/core/base/services/platform/workspace-deployment-configuration.service';
import { EventCheckoutSlotPickerStore } from '../../../shared/ui/context/stores/event/event-checkout-slot-picker.store';
import { ComponentFixtureAutoDetect, DeferBlockState, TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ContactChatAccessStore } from '../../../shared/ui/context/stores/chat/contact-chat-access.store';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { DialogStore, UiLinkUtils } from '@fssrepository/myscoutee-components';
import { CampaignsStore } from '../../../shared/ui/context/stores/activity/campaigns.store';
import { GroupWorkspaceContextService } from '../../../shared/core/base/services/groups/group-workspace-context.service';
import { ActivityInvitePopupStore } from '../../../shared/ui/context/stores/activity/activity-invite-popup.store';
import { FollowingService } from '../../../shared/core/base/services/accounts/following.service';
import { FollowingStore } from '../../../shared/ui/context/stores/activity/following.store';
import { ActivitiesPopupStore } from '../../../shared/ui/context/stores/activity/activities-popup.store';
import { EventEditorPopupStore } from '../../../shared/ui/context/stores/event/event-editor-popup.store';
import { AssetStore } from '../../../shared/ui/context/stores/asset/asset.store';
import { EventCheckoutDraftStore } from '../../../shared/ui/context/stores/event/event-checkout-draft.store';
import { EventCheckoutDialogStore } from '../../../shared/ui/context/stores/event/event-checkout-dialog.store';
import { WorkspaceProfileStore } from '../../../shared/ui/context/stores/profile/workspace-profile.store';
import { POPUP_ADAPTERS } from '../../../shared/ui/context/popup-adapter-loaders';
import { ActivitiesService, ActivityInviteCandidatesService, ActivityMembersService, EventChatsService, EventsService, RatesService, WorkspaceUsersService } from '../../../shared/core';
import { I18nService } from '../../../shared/core';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';
import { AppRuntimeStore } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/app/app-runtime.store';
import { ActivityStore } from '../../../shared/ui/context/stores/activity/activity.store';
import { MemberMenuStore } from '../../../shared/ui/context/stores/app/member-menu.store';
import { EventSubeventsPopupStore } from '../../../shared/ui/context/stores/event/event-subevents-popup.store';
import { ActivitiesPopupComponent } from './activities-popup.component';

const alice = {
  id: 'alice', name: 'Alice', initials: 'A', gender: 'woman', profileStatus: 'public', images: [],
  activities: {
    invitations: 3, hosting: 4, events: 6, chats: 8, game: 5,
    event: { all: 12, pending: 2, drafts: 1, watchlist: 7, trash: 0 },
    chat: { all: 8, contacts: 3, event: 3, service: 2 }
  }
};

async function activities(renderPopup = false) {
  const work = signal(false);
  const community = signal(false);
  const workspace = { isWork: work, isCommunity: community, accountId: (id: string) => id };
  const profile = {
    activeUserId: signal('alice'), activeUserProfile: signal<typeof alice | null>(alice),
    datingLite: signal(false), liteChatCount: signal<number | null>(null),
    liteChatContexts: signal<string[] | null>(null), getUserProfile: vi.fn(() => alice),
    activityMenuCounts: signal({ events: 6, chats: 8, rates: 0 }), patchUserActivityCounters: vi.fn()
  };
  const profileStore = { openContactsPopup: vi.fn(), openProfileView: vi.fn() };
  const chatAccess = {
    requestsOpen: signal(false), blockedOpen: signal(false), chatRequestCount: signal(2),
    incomingControl: () => ({ id: 'chat-requests' }), blockedControl: () => ({ id: 'chat-blocked' }),
    accountUserId: signal('alice'), confirmChannelAction: vi.fn(), change: vi.fn()
  };
  const dialogs = { dialog: signal<object | null>(null), open: vi.fn() };
  const editor = { isOpen: signal(false) };
  const runtime = { isDataSourceAvailable: signal(true) };
  const campaigns = { activityCampaign: signal<any>(null), open: vi.fn(), ask: vi.fn(), openHistory: vi.fn() };
  const checkout = { drafts: signal({}), read: vi.fn() };
  const subevents = { eventSubeventsListPopup: signal<object | null>(null), ensureEventSubeventsListPopupLoaded: vi.fn() };
  const unregister = vi.fn();
  const guide = { popupOpen: signal(false), registerContext: vi.fn((_context: string) => unregister) };
  const api = { loadActivityChats: vi.fn(), loadActivityRates: vi.fn() };
  const events = { loadActivityEvents: vi.fn(), peekKnownItemById: vi.fn(), peekKnownRecordById: vi.fn(), unwatchEvent: vi.fn() };
  const rates = { peekRateCounters: vi.fn(() => ({ regular: {}, social: {} })), peekRateItem: vi.fn(), peekRateItemsByUser: vi.fn(() => []), recordActivityRate: vi.fn() };
  const chats = { addContactChatMembers: vi.fn(), updateSupportCase: vi.fn() };
  const users = { peekCachedUserById: vi.fn(), patchLocalUserActivityCounterDeltas: vi.fn() };
  const assets = { assetListRevision: signal(0), assetCards: signal([]) };
  const invites = { openActivityInvitePopup: vi.fn() };
  const members = { inviteEventMembers: vi.fn(), peekCountsByOwner: vi.fn() };
  const candidates = { applyInvites: vi.fn() };
  const menu = { requestActivitiesNavigation: vi.fn(), openNavigatorAssetRequest: vi.fn() };
  const adapters = { prepare: vi.fn(), load: vi.fn().mockResolvedValue({}) };
  TestBed.configureTestingModule({ imports: [ActivitiesPopupComponent], providers: [
    { provide: ComponentFixtureAutoDetect, useValue: false },
    ActivitiesPopupStore, ActivityStore,
    { provide: POPUP_ADAPTERS, useValue: adapters },
    { provide: WorkspaceUserProfileStore, useValue: profile },
    { provide: WorkspaceProfileStore, useValue: profileStore },
    { provide: ContactChatAccessStore, useValue: chatAccess },
    { provide: DialogStore, useValue: dialogs },
    { provide: EventEditorPopupStore, useValue: editor },
    { provide: GroupWorkspaceContextService, useValue: workspace },
    { provide: AppRuntimeStore, useValue: runtime },
    { provide: CampaignsStore, useValue: campaigns },
    { provide: EventCheckoutDraftStore, useValue: checkout },
    { provide: EventCheckoutDialogStore, useValue: {} },
    { provide: EventSubeventsPopupStore, useValue: subevents },
    { provide: ExplanationGuideService, useValue: guide },
    { provide: ActivitiesService, useValue: api },
    { provide: EventsService, useValue: events },
    { provide: EventChatsService, useValue: chats },
    { provide: RatesService, useValue: rates },
    { provide: WorkspaceUsersService, useValue: users },
    { provide: AssetStore, useValue: assets },
    { provide: ActivityInvitePopupStore, useValue: invites },
    { provide: MemberMenuStore, useValue: menu },
    { provide: I18nService, useValue: { revision: signal(0), translate: (key: string) => key,
      translateParams: (key: string) => key } },
    FollowingStore, { provide: FollowingService, useValue: {} },
    { provide: ActivityInviteCandidatesService, useValue: candidates },
    { provide: ActivityMembersService, useValue: members }
  ] });
  if (renderPopup) {
    TestBed.overrideComponent(EventCheckoutPopupComponent, { set: { imports: [], template: '', providers: [
      { provide: EventCheckoutDialogStore, useValue: dialogs },
      { provide: EventCheckoutSlotPickerStore, useValue: {} },
      { provide: PaymentAuthorizationService, useValue: {} },
      { provide: WorkspaceDeploymentConfigurationService, useValue: {} }
    ] } });
  } else {
    TestBed.overrideComponent(ActivitiesPopupComponent, { set: { imports: [], template: '' } });
  }
  await TestBed.compileComponents();
  const fixture = TestBed.createComponent(ActivitiesPopupComponent);
  const view = fixture.componentInstance as any;
  const store = TestBed.inject(ActivitiesPopupStore);
  const activity = TestBed.inject(ActivityStore);
  const open = (...args: Parameters<ActivitiesPopupStore['openActivities']>) => {
    store.openActivities(...args);
    fixture.detectChanges();
    return view.activitiesPopupModel();
  };
  const action = (id: string) => view.activitiesPopupModel().onAction({ action: { id }, sourceEvent: new Event('click') });
  const select = (menu: string, value: string) => view.activitiesPopupModel().onMenuSelect({
    itemSelect: { context: { menu, value }, sourceEvent: new Event('click') }
  });
  return { fixture, view, open, action, select, store, activity, profile, profileStore, work, community, chatAccess, dialogs,
    editor, runtime, campaigns, checkout, subevents, guide, unregister, api, events, rates, chats, users, assets,
    invites, members, candidates, menu, adapters };
}

afterEach(() => {
  TestBed.resetTestingModule();
  vi.restoreAllMocks();
});

describe('activities popup lifecycle', () => {
  it('loads deferred contact drawers without opening either one on the initial chat list', async () => {
    const { open, fixture, api, store, view } = await activities(true);
    api.loadActivityChats.mockResolvedValue({ items: [], total: 0 });
    open('chats');
    const resize = vi.spyOn(view, 'onViewportResize');
    window.dispatchEvent(new Event('resize'));
    expect(resize).toHaveBeenCalledOnce();
    const drawers = await fixture.getDeferBlocks();
    expect(drawers).toHaveLength(2);
    for (const drawer of drawers) await drawer.render(DeferBlockState.Complete);
    expect(fixture.nativeElement.querySelector('app-smart-list')).toBeTruthy();
    expect(fixture.nativeElement.querySelector('app-chat-requests-popup, app-blocked-contacts-popup')).toBeNull();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(store.activitiesOpen()).toBe(false);
  });

  it('resets the loaded rows on reopening but not on unrelated changes within an open section', async () => {
    const { view, open, store, fixture } = await activities();
    open('chats');
    const { list } = visibleChat(view);
    store.setActivitiesStickyValue('Today');
    fixture.detectChanges();
    expect(list.replaceVisibleItems).not.toHaveBeenCalled();
    open('chats');
    expect(list.replaceVisibleItems).toHaveBeenCalledExactlyOnceWith([], { total: 0 });
    store.closeActivities();
    fixture.detectChanges();
    expect(list.replaceVisibleItems).toHaveBeenCalledOnce();
  });

  it('switches guides on section changes and releases the active one on destroy', async () => {
    const { fixture, open, store, guide, unregister } = await activities();
    fixture.detectChanges();
    expect(guide.registerContext).not.toHaveBeenCalled();
    open('chats');
    open('chats');
    expect(guide.registerContext).toHaveBeenCalledOnce();
    store.setActivitiesPrimaryFilter('events');
    fixture.detectChanges();
    store.setActivitiesPrimaryFilter('rates');
    fixture.detectChanges();
    expect(guide.registerContext.mock.calls.map(args => args[0])).toEqual(['chats', 'events', 'activities.rates']);
    expect(unregister).toHaveBeenCalledTimes(2);
    fixture.destroy();
    expect(unregister).toHaveBeenCalledTimes(3);
  });

  it('opens contacts and resets the two chat drawers when closing', async () => {
    const { open, action, profileStore, chatAccess, fixture, view, store } = await activities();
    const model = open('chats');
    expect(model.headerControls).toContainEqual(expect.objectContaining({ id: 'contacts', counter: 2, disabled: false }));
    expect(model.toolbarControls).toContainEqual(expect.objectContaining({ id: 'request-chat' }));
    action('contacts');
    expect(profileStore.openContactsPopup).toHaveBeenCalledOnce();
    action('chat-requests');
    action('chat-blocked');
    fixture.detectChanges();
    expect(view.requestsOpen).toBe(true);
    expect(view.blockedOpen).toBe(true);
    model.onClose();
    expect(chatAccess.requestsOpen()).toBe(false);
    expect(chatAccess.blockedOpen()).toBe(false);
    expect(store.activitiesOpen()).toBe(false);
  });

  it('keeps contacts disabled offline or for a blocked viewer', async () => {
    const { open, view, runtime, profile } = await activities();
    runtime.isDataSourceAvailable.set(false);
    const disabled = expect.objectContaining({ id: 'contacts', disabled: true });
    expect(open('chats').headerControls).toContainEqual(disabled);
    runtime.isDataSourceAvailable.set(true);
    profile.activeUserProfile.set({ ...alice, profileStatus: 'blocked' });
    expect(view.activitiesPopupModel().headerControls).toContainEqual(disabled);
  });

  it('leaves escape to the topmost dialog or editor and only polls a visible list', async () => {
    const { open, view, store, editor, dialogs } = await activities();
    const escape = () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    window.dispatchEvent(new Event('resize'));
    escape();
    expect(view.activitiesSmartListPollIntervalMs()).toBe(0);
    open('events');
    expect(view.activitiesSmartListPollIntervalMs()).toBe(30000);
    dialogs.dialog.set({});
    escape();
    expect(view.activitiesSmartListPollIntervalMs()).toBe(0);
    expect(store.activitiesOpen()).toBe(true);
    dialogs.dialog.set(null);
    editor.isOpen.set(true);
    escape();
    expect(store.activitiesOpen()).toBe(true);
    editor.isOpen.set(false);
    store.setActivitiesView('month');
    expect(view.activitiesSmartListPollIntervalMs()).toBe(0);
    const handled = new KeyboardEvent('keydown', { cancelable: true });
    handled.preventDefault();
    view.onEscapePressed(handled);
    expect(store.activitiesOpen()).toBe(true);
    escape();
    expect(store.activitiesOpen()).toBe(false);
  });

  it('loads subevents only while the activities host is visible', async () => {
    const { open, fixture, subevents } = await activities();
    subevents.eventSubeventsListPopup.set({ host: 'activities' });
    fixture.detectChanges();
    expect(subevents.ensureEventSubeventsListPopupLoaded).not.toHaveBeenCalled();
    open('events');
    subevents.eventSubeventsListPopup.set({ host: 'editor' });
    fixture.detectChanges();
    expect(subevents.ensureEventSubeventsListPopupLoaded).toHaveBeenCalledOnce();
  });
});

describe('activities badges and context', () => {
  it('distinguishes all event scopes and keeps the selected colour on the trigger', async () => {
    const { open, view, store } = await activities();
    open('events');
    const items = view.activitiesEventScopeMenuItems();
    const palettes = Object.fromEntries(items.map((item: {context: {value: string}, palette: string}) =>
      [item.context.value, item.palette]));
    expect(new Set(Object.values(palettes)).size).toBe(8);
    expect(palettes).toMatchObject({ 'active-events': 'teal', pending: 'amber', watchlist: 'blue' });
    for (const item of items) {
      store.setActivitiesEventScope(item.context.value);
      expect(view.activitiesEventScopeMenuTrigger()).toMatchObject({ palette: item.palette, icon: item.icon });
      expect(view.activitiesEventScopeMenuItems().find((option: {active: boolean}) => option.active)?.id).toBe(item.id);
    }
  });

  it('combines profile and realtime event counts and normalizes unusable values', async () => {
    const { open, view, activity, profile } = await activities();
    open('events');
    expect(view.activitiesToolbarEventScopeCounts()).toEqual({
      all: 12, 'active-events': 6, pending: 2, invitations: 3, 'my-events': 4, drafts: 1, watchlist: 7, trash: 0
    });
    activity.patchUserCounterOverrides('alice', { events: 0, hosting: 9 });
    expect(view.activitiesEventScopeCount('active-events')).toBe(0);
    expect(view.activitiesEventScopeCount('my-events')).toBe(9);
    profile.activeUserProfile.set({ ...alice, activities: { ...alice.activities, game: -5, invitations: Infinity } });
    expect(view.activitiesEventScopeCount('invitations')).toBe(0);
    profile.activeUserProfile.set(null);
    expect(view.activeUser).toMatchObject({ name: 'Demo User', id: 'alice' });
    expect(view.activitiesEventScopeCount('my-events')).toBe(0);
    expect(view.activitiesEventScopeCount('drafts')).toBe(0);
  });

  it('shows Cases only for Community and localizes the review badge on initial and updated chat cards', async () => {
    const { view, open, community } = await activities();
    open('chats');
    const cases = () => view.activitiesChatContextMenuItems().find((item: any) => item.context.value === 'cases');
    expect(cases()).toBeUndefined();
    community.set(true);
    expect(cases().palette).toBe('gold');
    const { converter } = view.activitiesSmartListConfig;
    const source = { ...chat, ownerStatus: 'DR' };
    const single = converter.convert(source, {});
    expect(converter.convertList([source], {})).toEqual([single]);
    expect(single.badges).toContainEqual(expect.objectContaining({ label: 'activities.chat.event.status.underReview' }));
  });

  it('keeps default captions when a restored choice no longer appears in the menu', async () => {
    const { view, open, store } = await activities();
    open('events');
    store.setActivitiesEventScope('obsolete' as never);
    store.setActivitiesSecondaryFilter('obsolete' as never);
    store.setActivitiesView('obsolete' as never);
    expect(view.activitiesEventScopeIcon()).toBe('event');
    expect(view.activitiesSecondaryFilterLabel()).toBe('relevant');
    expect(view.activitiesSecondaryFilterIcon()).toBe('schedule');
    expect(view.activitiesViewMenuTrigger()).toMatchObject({ label: 'view', icon: 'view_agenda' });
    open('chats');
    store.setActivitiesChatContextFilter('obsolete' as never);
    expect(view.activitiesChatContextMenuTrigger()).toMatchObject({ label: 'all', icon: 'forum' });
    expect(view.supportCaseFilterLabelKey('obsolete')).toBe('activities.support.case.filter.all');
    expect(view.supportCaseFilterIcon('obsolete')).toBe('list');
    open('rates');
    store.setActivitiesRateFilter('individual-obsolete' as never);
    expect(view.activitiesRateMenuTrigger()).toMatchObject({ icon: 'star', label: 'activity.rates.group.preferences · given' });
  });

  it('narrows the chat query to Lite contexts and resets a hidden selection', async () => {
    const { profile, open, store, view, fixture } = await activities();
    open('chats');
    expect(view.activitiesChatContextFilterCount('all')).toBe(8);
    expect(view.activitiesChatContextFilterCount('event')).toBe(3);
    expect(view.activitiesChatContextFilterCount('contacts')).toBe(3);
    store.setActivitiesChatContextFilter('event');
    expect(view.chatPageContextFilter()).toBe('event');
    profile.datingLite.set(true);
    profile.liteChatContexts.set(['contacts', 'service']);
    const primary = view.activitiesPopupModel().toolbarControls[0];
    expect(primary.items.map((item: { id: string }) => item.id)).toEqual(['primary:rates', 'primary:chats']);
    profile.liteChatCount.set(5);
    fixture.detectChanges();
    expect(store.activitiesChatContextFilter()).toBe('all');
    expect(view.chatPageContextFilter()).toEqual(['contacts', 'service']);
    expect(view.activitiesChatContextFilterCount('all')).toBe(5);
    expect(view.activitiesChatContextMenuTrigger().counter.value).toBe(5);
    expect(view.activitiesChatContextFilterCount('event')).toBe(0);
  });

  it('restricts admin service mode to the case filters', async () => {
    const { open, store, view } = await activities();
    const model = open('rates', undefined, undefined, { adminServiceOnly: true });
    expect(store.activitiesPrimaryFilter()).toBe('chats');
    expect(view.chatPageContextFilter()).toBe('service');
    expect(model.headerControls).toContainEqual(expect.objectContaining({ id: 'support-case' }));
    expect(model.headerControls).not.toContainEqual(expect.objectContaining({ id: 'contacts' }));
    expect(model.toolbarControls).not.toContainEqual(expect.objectContaining({ id: 'request-chat' }));
  });
});

describe('activities menu navigation', () => {
  it('keeps the active Work campaign on the event header and clears it from the picker', async () => {
    const { open, work, view, campaigns, action } = await activities();
    work.set(true);
    const header = () => view.activitiesPopupModel().headerControls;
    open('events');
    expect(header()).toContainEqual(expect.objectContaining({ id: 'campaign-filter', counter: 0, active: false }));
    action('campaign-filter');
    const campaign = { id: 'spring', title: 'Spring' };
    campaigns.open.mock.calls[0][0](campaign);
    expect(view.activitiesPopupModel()).toMatchObject({ subtitle: 'Spring', secondarySubtitle: 'all' });
    expect(header()).toContainEqual(expect.objectContaining({ id: 'campaign-filter', counter: 1, active: true }));
    action('campaign-filter');
    expect(campaigns.open.mock.lastCall![1]).toBe('spring');
    campaigns.open.mock.lastCall![0](null);
    expect(view.activitiesPopupModel().subtitle).toBe('all');
  });

  it('normalizes relevance when returning to events and retains past order in a calendar', async () => {
    const { view, open, store, select, fixture } = await activities();
    open('rates');
    select('secondary', 'relevant');
    expect(store.activitiesSecondaryFilter()).toBe('relevant');
    select('primary', 'events');
    expect(store.activitiesSecondaryFilter()).toBe('recent');
    store.setActivitiesSecondaryFilter('relevant');
    expect(view.effectiveActivitiesSecondaryFilter()).toBe('recent');
    fixture.detectChanges();
    expect(store.activitiesSecondaryFilter()).toBe('recent');
    select('secondary', 'past');
    select('view', 'week');
    select('event-scope', 'pending');
    expect(store.activitiesSecondaryFilter()).toBe('past');
    expect(view.activitiesPopupModel().subtitle).toContain('events · ');
    expect(view.activitiesEmptyLabel).toContain('pending');
    select('view', 'distance');
    expect(store.activitiesView()).toBe('distance');
  });

  it('switches sections, resets the sticky label and exits activities for assets', async () => {
    const { open, select, store, menu } = await activities();
    open('events');
    store.setActivitiesStickyValue('Today');
    select('primary', 'events');
    expect(store.activitiesStickyValue()).toBe('Today');
    select('primary', 'chats');
    expect(store.activitiesStickyValue()).toBe('');
    select('chat-context', 'contacts');
    select('chat-context', 'contacts');
    expect(store.activitiesChatContextFilter()).toBe('contacts');
    select('primary', 'assets');
    expect(store.activitiesOpen()).toBe(false);
    expect(menu.openNavigatorAssetRequest).toHaveBeenCalledWith('Transport');
  });

  it('sends creation from drafts to hosting, and creation from all events to events', async () => {
    const { open, select, store, action, menu } = await activities();
    open('events');
    action('event-explore');
    expect(menu.requestActivitiesNavigation).toHaveBeenCalledWith({ type: 'eventExplore' });
    select('event-scope', 'drafts');
    select('event-scope', 'drafts');
    expect(store.activitiesHostingPublicationFilter()).toBe('drafts');
    select('quick-action', 'create');
    expect(menu.requestActivitiesNavigation).toHaveBeenLastCalledWith({ type: 'eventEditorCreate', target: 'hosting' });
    select('event-scope', 'all');
    select('quick-action', 'create');
    expect(menu.requestActivitiesNavigation).toHaveBeenLastCalledWith({ type: 'eventEditorCreate', target: 'events' });
    select('quick-action', 'explore');
    expect(menu.requestActivitiesNavigation).toHaveBeenLastCalledWith({ type: 'eventExplore' });
  });

  it('keeps sorting out of calendar headers and restores it in list mode', async () => {
    const { view, open, select, store } = await activities();
    open('events');
    select('view', 'week');
    select('view', 'week');
    expect(view.activitiesPopupModel().headerControls).not.toContainEqual(expect.objectContaining({ id: 'secondary' }));
    expect(store.activitiesView()).toBe('week');
    select('view', 'day');
    expect(view.activitiesPopupModel().headerControls).toContainEqual(expect.objectContaining({ id: 'secondary' }));
    select('secondary', 'relevant');
    expect(store.activitiesSecondaryFilter()).toBe('recent');
  });

  it('retains the first rating option if a menu arrives without its initial group heading', async () => {
    const { view, open } = await activities();
    open('rates');
    const entries = APP_STATIC_DATA.rateFilterEntries;
    const first = entries.shift()!;
    try {
      const group = view.activitiesRateMenuModel().groups[0];
      expect(group).toMatchObject({ label: 'rate.type', icon: 'list' });
      expect(group.items[0].id).toBe('rate:individual-given');
    } finally {
      entries.unshift(first);
    }
  });

  it('uses the given rating caption when the selected translation is empty', async () => {
    const { view, open } = await activities();
    open('rates', undefined, 'individual-received');
    vi.spyOn(view.i18nService, 'translate').mockImplementation((key: unknown) => key === 'received' ? '' : key);
    expect(view.activitiesRateMenuTrigger().label).toBe('activity.rates.group.preferences · given');
  });

  it('shows social and regular ratings together in both groups', async () => {
    const { open, select, store, view } = await activities();
    open('rates');
    const model = view.activitiesRateMenuModel();
    expect(model.groups.length).toBeGreaterThan(1);
    expect(model.headerActions).toBeUndefined();
    expect(view.activitiesSmartListQuery().filters.rateSocialBadgeEnabled).toBeUndefined();
    const option = model.groups[1].items[0].context.value;
    select('rate', option);
    select('rate', option);
    expect(store.activitiesRateFilter()).toBe(option);
    expect(view.activitiesSmartListQuery().filters.rateSocialBadgeEnabled).toBeUndefined();
  });

  it.each(['work', 'lite'])('hides pair ratings and the social action in %s mode', async mode => {
    const { open, profile, work, view } = await activities();
    work.set(mode === 'work');
    profile.datingLite.set(mode === 'lite');
    open('rates', undefined, 'pair-given');
    expect(view.activitiesRateFilter()).toBe('individual-given');
    expect(view.activitiesRateMenuModel().groups).toHaveLength(1);
    expect(view.activitiesRateMenuModel().headerActions).toBeUndefined();
    expect(view.activitiesSmartListQuery().filters.rateSocialBadgeEnabled).toBe(false);
  });
});

const chat = {
  id: 'room', ownerId: 'trip', channelType: 'mainEvent' as const, title: 'Weekend', memberIds: ['alice', 'bob'],
  lastMessage: 'Hello', lastSenderId: 'bob', unread: 2, dateIso: '2030-07-12T10:00:00Z'
};

function visibleChat(view: any, source: object | null = chat) {
  const row = { id: 'room', ownerId: 'trip', status: 'mainEvent', title: 'Bob', unread: 2, badgeCount: 2,
    memberCount: 2, badges: [{ className: 'member' }] };
  const list = {
    itemsSnapshot: vi.fn(() => [row]), sourceItemSnapshot: vi.fn(() => source),
    visibleItemByKey: vi.fn((key: string) => key === 'chats:mainEvent:trip' ? row : undefined),
    visibleItemByLookupKey: vi.fn((id: string) => id === row.id ? { ...row, smartListKey: 'chats:mainEvent:trip' } : undefined),
    patchVisibleItemByKey: vi.fn(),
    findVisibleItem: vi.fn((match: (item: typeof row) => boolean) => match(row) ? row : null), patchConvertedVisibleItem: vi.fn(),
    patchVisibleItem: vi.fn(), upsertConvertedVisibleItem: vi.fn(), refreshVisibleItems: vi.fn().mockResolvedValue(true),
    clearHostedLoading: vi.fn(), replaceVisibleItems: vi.fn()
  };
  view.activitiesSmartList = list;
  return { row, list };
}

describe('chat list synchronization', () => {
  it('keeps both consecutive chat metric updates in the same millisecond', async () => {
    const { view, open, activity, fixture } = await activities();
    open('chats');
    const { list } = visibleChat(view);
    const identity = 'chats:mainEvent:trip';
    let source: any = { ...chat, members: [{ id: 'alice' }] };
    list.sourceItemSnapshot.mockImplementation(() => source);
    list.patchConvertedVisibleItem.mockImplementation(next => { source = next; });
    const clock = vi.spyOn(Date, 'now').mockReturnValue(2000);
    const bucket = { accepted: 2, pending: 3, capacityMin: 1, capacityMax: 4 };
    try {
      activity.emitActivityChatMetricBucketPatch({ identity, bucketType: 'members', bucket });
      fixture.detectChanges();
      const original = source;
      expect(original.metrics.pendingTotal).toBe(3);
      activity.emitActivityChatMetricBucketPatch({ identity, bucketType: 'transport', bucket });
      fixture.detectChanges();
      expect(source.metrics.pendingTotal).toBe(6);
      expect(original.metrics.transport).toBeNull();
      expect(list.sourceItemSnapshot).toHaveBeenCalledWith(identity);
      expect(list.itemsSnapshot).not.toHaveBeenCalled();
    } finally {
      clock.mockRestore();
    }
  });

  it('ignores a late chat patch if the owner key has been reused by a different room', async () => {
    const { view, open, store, fixture } = await activities();
    open('chats');
    const { list, row } = visibleChat(view, { ...chat, id: 'replacement' });
    Object.assign(list, { visibleItemByKey: vi.fn(() => row) });
    store.emitEventChatRowPatch({ chatId: 'room', ownerId: 'trip', channelType: 'mainEvent', unread: 11 });
    fixture.detectChanges();
    expect(list.patchConvertedVisibleItem).not.toHaveBeenCalled();
    expect(list.findVisibleItem).not.toHaveBeenCalled();
    expect(list.sourceItemSnapshot).toHaveBeenCalledOnce();
  });

  it('clears only the requested fields of a group chat by owner without scanning the list', async () => {
    const { view, open, store, fixture } = await activities();
    open('chats');
    const key = 'chats:groupSubEvent:trip';
    const source = { ...chat, channelType: 'groupSubEvent', members: [{ id: 'alice' }] };
    const { list, row } = visibleChat(view, source);
    list.visibleItemByKey.mockImplementation(id => id === key ? { ...row, smartListKey: key } : undefined);
    store.emitEventChatRowPatch({ chatId: '', ownerId: 'trip', lastMessage: null, lastSenderId: null,
      dateIso: null, headerRevision: null });
    fixture.detectChanges();
    expect(list.sourceItemSnapshot).toHaveBeenCalledExactlyOnceWith(key);
    const updated = list.patchConvertedVisibleItem.mock.calls[0][0];
    expect(updated).toMatchObject({ lastMessage: '', lastSenderId: '', revision: 1, dateIso: undefined, unread: 2 });
    expect(updated.members).toBe(source.members);
    expect(source.lastMessage).toBe('Hello');
    expect(list.visibleItemByKey).toHaveBeenCalledTimes(3);
    expect(list.findVisibleItem).not.toHaveBeenCalled();
    view.applyEventChatRowPatch({ ownerId: 'trip', channelType: 'contact', unread: 11 });
    view.applyEventChatRowPatch({ ownerId: 'other', channelType: 'mainEvent' });
    view.applyEventChatRowPatch({});
    expect(list.patchConvertedVisibleItem).toHaveBeenCalledOnce();
  });

  it('ignores missing chat metrics and removes only a room outside the selected context', async () => {
    const { view, open, store, activity, fixture } = await activities();
    const identity = 'chats:mainEvent:trip';
    const refresh = () => {
      activity.emitActivityChatMetricBucketPatch({ identity, bucketType: 'transport',
        bucket: { accepted: 0, pending: 1, capacityMin: 0, capacityMax: 1 } });
      fixture.detectChanges();
    };
    open('chats');
    const { list } = visibleChat(view);
    const remove = vi.fn();
    Object.assign(list, { removeVisibleItemByIdentity: remove });
    store.setActivitiesChatContextFilter('contacts');
    list.sourceItemSnapshot.mockReturnValueOnce(null);
    refresh();
    expect(remove).not.toHaveBeenCalled();
    refresh();
    expect(remove).toHaveBeenCalledExactlyOnceWith(identity);
    store.setActivitiesPrimaryFilter('events');
    refresh();
    expect(list.sourceItemSnapshot).toHaveBeenCalledTimes(2);
    expect(list.patchConvertedVisibleItem).not.toHaveBeenCalled();
  });

  it('retains a projected title on a cleared or unknown sender and defaults missing badge fields', async () => {
    const { view, open } = await activities();
    open('chats');
    const base = { id: 'room', title: 'Weekend' };
    const update = view.patchActivityChatRow(base, {
      unread: 2, headerRevision: 4, lastSenderId: null, lastMessage: null, dateIso: null
    });
    expect(update).toMatchObject({ title: 'Weekend', sortScore: 20, badgeCount: 2, chatRevision: 4, chatOwnerStatus: null, badges: [] });
    expect(view.patchActivityChatRow({ ...base, unread: 0 }, { unread: 0, lastSenderId: 'missing' }))
      .toEqual({ ...base, unread: 0 });
    expect(view.patchActivityChatRow({ ...update, chatOwnerStatus: 'A' }, { headerRevision: 5 }))
      .toMatchObject({ chatOwnerStatus: 'A', chatRevision: 5 });
  });

  it('uses the confirmed chat identity for removal and refreshes only on a block that requires it', async () => {
    const { view, open, activity, chatAccess } = await activities();
    open('chats');
    const { list } = visibleChat(view);
    const remove = vi.fn();
    Object.assign(list, { removeVisibleItemByIdentity: remove });
    view.onActivityMenuSelect({ id: 'blockUser', context: { menu: 'activity-chat' } });
    const [, , , confirmed, refresh] = chatAccess.confirmChannelAction.mock.calls[0];
    confirmed({});
    expect(remove).not.toHaveBeenCalled();
    confirmed({ smartListKey: 'chats:contact:room' }, { chats: 3, chatCounters: { contacts: 3 } });
    expect(activity.getUserCounterOverrides('alice')).toMatchObject({ chats: 3, chat: { contacts: 3 } });
    expect(remove).toHaveBeenCalledExactlyOnceWith('chats:contact:room');
    list.refreshVisibleItems.mockRejectedValueOnce(new Error('offline'));
    refresh();
    expect(list.refreshVisibleItems).toHaveBeenCalledOnce();
  });

  it('keeps event invites inside the current membership and resolves the parent from navigation', async () => {
    const { view, open, invites } = await activities();
    open('chats');
    const invite = (sourceItem: unknown) => view.onActivityMenuSelect({ id: 'inviteMembers',
      context: { menu: 'activity-chat', sourceItem } });
    invite(null);
    invite({ ...chat, channelType: 'serviceEvent' });
    invite({ ...chat, ownerId: ' ' });
    invite({ ...chat, memberIds: ['bob'] });
    expect(invites.openActivityInvitePopup).not.toHaveBeenCalled();
    invite({ ...chat, channelType: 'optionalSubEvent', members: [{ id: 'alice' }], navigationContext: { eventId: 'parent' } });
    expect(invites.openActivityInvitePopup).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      ownerType: 'subEvent', ownerId: 'trip', parentOwner: { ownerType: 'event', ownerId: 'parent' }
    }));
  });

  it('drops delayed contact additions and chat requests after the requesting account changes', async () => {
    const { view, open, action, invites, chatAccess, chats, dialogs } = await activities();
    open('chats');
    const { list } = visibleChat(view);
    const user = chatAccess.accountUserId;
    user.set('');
    action('request-chat');
    expect(invites.openActivityInvitePopup).not.toHaveBeenCalled();
    user.set('alice');
    view.onActivityMenuSelect({ id: 'inviteMembers', context: { menu: 'activity-chat', sourceItem: { ...chat, channelType: 'contact' } } });
    chats.addContactChatMembers.mockResolvedValue(chat);
    const selected = [{ userId: 'bob', name: 'Bob' }];
    const addition = invites.openActivityInvitePopup.mock.lastCall![0].onApply(selected);
    user.set('carol');
    await addition;
    expect(list.upsertConvertedVisibleItem).not.toHaveBeenCalled();
    action('request-chat');
    await invites.openActivityInvitePopup.mock.lastCall![0].onApply(selected);
    chatAccess.change.mockResolvedValue(chat);
    const request = dialogs.open.mock.lastCall![0].onConfirm('Hi');
    user.set('alice');
    await request;
    expect(list.upsertConvertedVisibleItem).not.toHaveBeenCalled();
  });

  it('updates the stored source and unread counters without mutating the original record', async () => {
    const { open, store, view, profile } = await activities();
    open('chats');
    const { row, list } = visibleChat(view);
    store.emitEventChatRowPatch({ chatId: 'room', ownerId: 'trip', channelType: 'mainEvent', unread: 0, unreadDelta: -2,
      lastMessage: 'Welcome', lastSenderId: ' alice ', dateIso: '2030-07-12T11:00:00Z', ownerStatus: 'DR', headerRevision: 3 });
    view.applyEventChatRowPatch(store.eventChatRowPatch());
    expect(list.sourceItemSnapshot).toHaveBeenCalledWith('chats:mainEvent:trip');
    expect(list.itemsSnapshot).not.toHaveBeenCalled();
    const [updated] = list.patchConvertedVisibleItem.mock.calls[0];
    expect(updated).toMatchObject({ unread: 0, lastMessage: 'Welcome', lastSenderId: 'alice', ownerStatus: 'DR', revision: 3 });
    expect(view.activitiesSmartListConfig.trackBy(0, { ...row, smartListKey: 'chats:mainEvent:trip' })).toBe('chats:mainEvent:trip');
    expect(chat.unread).toBe(2);
    expect(view.activitiesChatContextFilterCount('all')).toBe(6);
    expect(profile.patchUserActivityCounters).toHaveBeenCalledWith('alice', expect.objectContaining({
      chats: 6, chat: expect.objectContaining({ all: 6, event: 1, contacts: 3 })
    }));
  });

  it('still matches a chat id without the owner and ignores an unrelated conversation', async () => {
    const { view, open } = await activities();
    open('chats');
    const { list } = visibleChat(view);
    view.applyEventChatRowPatch({ chatId: 'room', unread: 1 });
    expect(list.visibleItemByLookupKey).toHaveBeenCalledExactlyOnceWith('room');
    expect(list.sourceItemSnapshot).toHaveBeenCalledExactlyOnceWith('chats:mainEvent:trip');
    expect(list.patchConvertedVisibleItem).toHaveBeenCalledWith(expect.objectContaining({ id: 'room', unread: 1 }));
    view.applyEventChatRowPatch({ chatId: 'other', ownerId: 'trip', channelType: 'mainEvent', unread: 3 });
    expect(list.patchConvertedVisibleItem).toHaveBeenCalledOnce();
  });

  it('uses the indexed chat ID when a late update has no channel or owner', async () => {
    const { view, open } = await activities();
    open('chats');
    const { list, row } = visibleChat(view, null);
    const keyed = { ...row, smartListKey: 'chats:mainEvent:trip' };
    const lookup = view.activitiesSmartListConfig.lookupKey;
    expect(lookup({ ...row, smartListKey: 'events:trip' })).toBeUndefined();
    expect(lookup(row)).toBeUndefined();
    expect(lookup(keyed)).toBe('room');
    const visibleItemByLookupKey = vi.fn((id: string) => id === lookup(keyed) ? keyed : undefined);
    const patchVisibleItemByKey = vi.fn();
    Object.assign(list, { visibleItemByLookupKey, patchVisibleItemByKey });
    view.applyEventChatRowPatch({ chatId: ' room ', unread: 5 });
    view.applyEventChatRowPatch({ chatId: 'gone', unread: 1 });
    expect(patchVisibleItemByKey).toHaveBeenCalledExactlyOnceWith(keyed.smartListKey, expect.any(Function));
    expect(patchVisibleItemByKey.mock.calls[0][1](row).unread).toBe(5);
    expect(list.findVisibleItem).not.toHaveBeenCalled();
    expect(list.patchVisibleItem).not.toHaveBeenCalled();
  });

  it('uses the chat ID alone for a contact channel and does not search for an absent ID', async () => {
    const { view, open } = await activities();
    open('chats');
    const { list, row } = visibleChat(view, null);
    const visibleItemByKey = vi.fn().mockReturnValueOnce({ ...row, status: 'contact' });
    const patchVisibleItemByKey = vi.fn();
    Object.assign(list, { visibleItemByKey, patchVisibleItemByKey });
    view.applyEventChatRowPatch({ channelType: 'contact', chatId: 'room', unread: 2 });
    view.applyEventChatRowPatch({ channelType: 'contact', chatId: 'gone', unread: 1 });
    expect(patchVisibleItemByKey).toHaveBeenCalledExactlyOnceWith('chats:contact:room', expect.any(Function));
    expect(list.findVisibleItem).not.toHaveBeenCalled();
    expect(list.patchVisibleItem).not.toHaveBeenCalled();
  });

  it('never retries a complete chat key against other owners after an async update', async () => {
    const { view, open } = await activities();
    open('chats');
    const { row, list } = visibleChat(view, null);
    const visibleItemByKey = vi.fn().mockReturnValueOnce(row).mockReturnValueOnce(row);
    const patchVisibleItemByKey = vi.fn();
    Object.assign(list, { visibleItemByKey, patchVisibleItemByKey });
    const patch = { chatId: 'room', ownerId: 'trip', channelType: 'mainEvent', unread: 4 };
    view.applyEventChatRowPatch(patch);
    view.applyEventChatRowPatch({ ...patch, chatId: 'stale' });
    view.applyEventChatRowPatch({ ...patch, ownerId: 'gone' });
    expect(patchVisibleItemByKey).toHaveBeenCalledExactlyOnceWith('chats:mainEvent:trip', expect.any(Function));
    expect(patchVisibleItemByKey.mock.calls[0][1](row).unread).toBe(4);
    expect(list.findVisibleItem).not.toHaveBeenCalled();
    expect(list.itemsSnapshot).not.toHaveBeenCalled();
    expect(list.patchVisibleItem).not.toHaveBeenCalled();
  });

  it('updates a projected row by owner and channel and preserves unrelated badges', async () => {
    const { view, open, users } = await activities();
    open('chats');
    const { row, list } = visibleChat(view, null);
    view.applyEventChatRowPatch({ ownerId: 'trip', channelType: 'mainEvent', lastMessage: ' Hi ', lastSenderId: 'alice',
      unread: 3, ownerStatus: 'DR', headerRevision: 0, dateIso: chat.dateIso });
    const [key, patch] = list.patchVisibleItemByKey.mock.calls[0];
    expect(key).toBe('chats:mainEvent:trip');
    expect(list.findVisibleItem).not.toHaveBeenCalled();
    const updated = patch(row);
    expect(updated).toMatchObject({ detail: 'Hi', title: 'Alice', sortScore: 32, unread: 3, badgeCount: 3,
      chatRevision: 1, dateIso: chat.dateIso, badges: [{ className: 'member' }, { className: 'event-chat-owner-status-badge' }] });
    expect(row.badges).toHaveLength(1);
    expect(patch(updated)).toBe(updated);
    users.peekCachedUserById.mockReturnValue({ name: 'Bob' });
    expect(view.patchActivityChatRow(updated, { ownerStatus: null, lastSenderId: 'bob', dateIso: '' }))
      .toMatchObject({ badges: row.badges, title: 'Bob', dateIso: undefined });
  });

  it('refreshes for unknown contacts and inserts matching chat records only', async () => {
    const { open, view, store, profile } = await activities();
    open('chats');
    const { list } = visibleChat(view);
    list.refreshVisibleItems.mockRejectedValueOnce(new Error('offline'));
    view.onChatAvailable(undefined);
    store.setActivitiesChatContextFilter('event');
    view.onChatAvailable(undefined);
    view.onChatAvailable(chat);
    view.onChatAvailable({ ...chat, channelType: 'contact' });
    expect(list.refreshVisibleItems).toHaveBeenCalledOnce();
    expect(list.upsertConvertedVisibleItem).toHaveBeenCalledWith(chat, { loadedRange: 'before-or-within' });
    profile.liteChatContexts.set(['contacts']);
    view.onChatAvailable(chat);
    store.setActivitiesPrimaryFilter('events');
    view.onChatAvailable(chat);
    expect(list.upsertConvertedVisibleItem).toHaveBeenCalledOnce();
  });
});

describe('activities page ownership', () => {
  function listFor(view: any) {
    const list = { convertItems: vi.fn(items => items), clearHostedLoading: vi.fn(), replaceVisibleItems: vi.fn() };
    view.activitiesSmartList = list;
    return list;
  }

  it.each(['events', 'rates', 'chats'] as const)('discards %s data before conversion after account changes', async filter => {
    const { open, view, profile, events, api, activity } = await activities();
    open(filter);
    const list = listFor(view);
    const request = filter === 'events' ? events.loadActivityEvents
      : filter === 'rates' ? api.loadActivityRates : api.loadActivityChats;
    request.mockResolvedValue({
      items: [{ id: 'alice-only' }], total: 17, nextCursor: 'alice-page',
      context: { gameCounter: 17, chats: 17, chatCounters: { all: 17 }, eventCounters: { active: 17, all: 17 } }
    });
    const page = view.loadActivitiesSmartListPage({ ...view.activitiesSmartListQuery(), page: 0 });
    profile.activeUserProfile.set({ ...alice, id: 'bob' });
    profile.activeUserId.set('bob');
    const result = await page;
    expect(activity.getUserCounterOverrides('bob')).toEqual({});
    expect(activity.getUserCounterOverrides('alice')).toEqual({});
    expect(list.convertItems).not.toHaveBeenCalled();
    expect(result).toEqual({ items: [], total: 0, nextCursor: null });
  });

  it('refreshes query identity without running a queued page for the previous viewer', async () => {
    const { open, view, profile, api, adapters } = await activities();
    open('chats');
    const previous = view.activitiesSmartListQuery();
    profile.activeUserProfile.set({ ...alice, activities: { ...alice.activities, chats: 1 } });
    expect(view.activitiesSmartListQuery()).toBe(previous);
    profile.activeUserProfile.set({ ...alice, id: 'bob' });
    profile.activeUserId.set('bob');
    expect(view.activitiesSmartListQuery().filters.viewerId).toBe('bob');
    expect(await view.loadActivitiesSmartListPage({ ...previous, page: 0 }))
      .toEqual({ items: [], total: 0, nextCursor: null });
    expect(api.loadActivityChats).not.toHaveBeenCalled();
    expect(adapters.prepare).not.toHaveBeenCalled();
  });

  it('discards a delayed event total when another account opens the same scope', async () => {
    const { open, view, profile, events, activity } = await activities();
    open('events', 'pending');
    events.loadActivityEvents.mockResolvedValue({ items: [], total: 44 });
    const page = view.loadActivitiesSmartListPage({ ...view.activitiesSmartListQuery(), page: 1 });
    profile.activeUserProfile.set({ ...alice, id: 'bob' });
    await page;
    expect(activity.getUserCounterOverrides('bob').event).toBeUndefined();
  });

  it.each(['abort', 'scope', 'section', 'week', 'month', 'current'] as const)(
    'applies event totals only to an active non-calendar bucket (%s)', async state => {
      const { view, open, store, events, adapters } = await activities();
      open('events', 'pending');
      const list = listFor(view);
      const controller = new AbortController();
      events.loadActivityEvents.mockResolvedValue({ items: [{ id: 'trip' }], total: 14 });
      const query = { ...view.activitiesSmartListQuery(), page: 0 };
      if (state === 'week' || state === 'month') query.view = state;
      const page = view.loadActivitiesSmartListPage(query, { signal: controller.signal });
      if (state === 'abort') controller.abort();
      if (state === 'scope') store.setActivitiesEventScope('trash');
      if (state === 'section') store.setActivitiesPrimaryFilter('chats');
      const result = await page;
      expect(view.activitiesEventScopeCount('pending')).toBe(state === 'current' ? 14 : 2);
      expect(adapters.prepare).toHaveBeenCalledOnce();
      if (state === 'current') {
        expect(list.convertItems).toHaveBeenCalledWith([{ id: 'trip' }]);
        expect(result).toEqual({ items: [{ id: 'trip' }], total: 14, nextCursor: null });
      }
    }
  );

  it('loads one SmartList page and applies the supplied counters even if the list has detached', async () => {
    const { open, view, events } = await activities();
    open('events', 'pending');
    const controller = new AbortController();
    const query = { page: 0, pageSize: 10 };
    events.loadActivityEvents.mockResolvedValue({
      items: [{ id: 'trip' }], total: 15, nextCursor: 'next', context: { eventCounters: { pending: 4, all: 8 } }
    });
    const page = await view.activitiesSmartListLoadPage(query, { signal: controller.signal }).toPromise();
    expect(events.loadActivityEvents).toHaveBeenCalledExactlyOnceWith(query, { signal: controller.signal });
    expect(page).toEqual({ items: [], total: 15, nextCursor: 'next' });
    expect(view.activitiesEventScopeCount('pending')).toBe(4);
    expect(view.activitiesEventScopeCount('all')).toBe(8);
  });

  it('keeps the rating cursor but ignores counter updates after cancellation', async () => {
    const { open, view, api, activity } = await activities();
    open('rates');
    const controller = new AbortController();
    api.loadActivityRates.mockResolvedValue({ items: [], total: 4, nextCursor: 'next', context: { gameCounter: 1 } });
    const result = view.loadActivitiesSmartListPage({ page: 0 }, { signal: controller.signal });
    controller.abort();
    expect(await result).toEqual({ items: [], total: 4, nextCursor: 'next' });
    expect(activity.getUserCounterOverrides('alice').game).toBeUndefined();
  });

  it('selects and scores only the keyed rating without reading the whole list', async () => {
    const { view, open, rates } = await activities();
    open('rates');
    const row = { id: 'one', mode: 'individual', direction: 'given', userId: 'b' };
    const list = { scrollElement: () => null, itemsSnapshot: vi.fn(), visibleItemByKey: vi.fn().mockReturnValue(row), clearHostedLoading: vi.fn() };
    view.activitiesSmartList = list;
    rates.peekRateItemsByUser.mockClear();
    view.activitiesRateMenuModel();
    expect(rates.peekRateCounters).toHaveBeenCalledTimes(1);
    view.selectedActivityRateId = 'one';
    expect(view.activitiesRates.selectedRow()).toBe(row);
    expect(list.visibleItemByKey).toHaveBeenCalledWith('rates:one');
    rates.peekRateItem.mockReturnValue(null);
    view.activitiesRates.setOwnRatingForRowId(' one ', 8);
    expect(rates.peekRateItem).toHaveBeenCalledWith('alice', 'one', undefined, undefined);
    expect(rates.recordActivityRate).not.toHaveBeenCalled();
    list.visibleItemByKey.mockReturnValue(null);
    expect(view.activitiesRates.selectedRow()).toBe(row);
    view.selectedActivityRateId = 'other';
    expect(view.activitiesRates.selectedRow()).toBeNull();
    expect(list.itemsSnapshot).not.toHaveBeenCalled();
    expect(rates.peekRateItemsByUser).not.toHaveBeenCalled();
    view.selectedActivityRateId = null;
    expect(view.activitiesRates.selectedRow()).toBeNull();
  });

  it('stores the first page counter snapshot without requiring a campaign', async () => {
    const { open, view, api } = await activities();
    open('rates');
    const rateCounters = { regular: { 'individual-given': 4 }, social: {} };
    api.loadActivityRates.mockResolvedValue({ items: [], total: 4, context: { rateCounters } });
    await view.loadActivitiesSmartListPage({ page: 0 });
    expect(view.rateCounterSnapshot()).toMatchObject({ userId: 'alice', campaignId: null, counters: rateCounters });
  });

  it('keeps the first page rate counters for later pages of the same campaign', async () => {
    const { view, open, campaigns, api } = await activities();
    campaigns.activityCampaign.set({ id: 'weekend', title: 'Weekend' });
    open('rates');
    const list = listFor(view);
    const rateCounters = { regular: { 'individual-given': 3 }, social: { 'individual-given': 2, 'pair-given': 5 } };
    api.loadActivityRates.mockResolvedValueOnce({ items: ['row'], total: 3, nextCursor: 'next',
      context: { rateCounters, users: [alice], gameCounter: 7 } });
    const query = view.activitiesSmartListQuery();
    const first = await view.loadActivitiesSmartListPage({ ...query, page: 0 });
    expect(list.convertItems).toHaveBeenCalledWith(['row'], { rateUsers: [alice] });
    expect(view.rateFilterCount('individual-given')).toBe(5);
    expect(view.activityStore.getUserCounterOverrides('alice').game).toBe(7);
    expect(view.rateFilterCount('pair-given')).toBe(5);
    api.loadActivityRates.mockResolvedValueOnce({ items: [], total: 3 });
    await view.loadActivitiesSmartListPage({ ...query, page: 1, cursor: first.nextCursor });
    expect(view.rateFilterCount('individual-given')).toBe(5);
    campaigns.activityCampaign.set(null);
    expect(view.rateFilterCount('individual-given')).toBe(0);
  });
});

describe('activities list presentation', () => {
  it('switches empty labels and group markers with the primary menu after browsing drafts', async () => {
    const { view, open, select } = await activities();
    open('chats');
    const config = view.activitiesSmartListConfig;
    const chatLabel = config.emptyLabel();
    select('primary', 'events');
    expect(config.emptyLabel()).toBe('activity.events.empty.description');
    expect(config.emptyStickyLabel()).toBe('no.items');
    expect(config.showGroupMarker({ groupIndex: 0 })).toBe(true);
    select('event-scope', 'trash');
    expect(config.emptyLabel()).toBe('list.trash.empty.description');
    select('event-scope', 'drafts');
    expect(config.emptyLabel()).toBe('activity.events.drafts.empty.description');
    select('primary', 'chats');
    expect(config.emptyLabel()).toBe(chatLabel);
    expect(config.showGroupMarker({ groupIndex: 0 })).toBe(false);
    expect(config.showGroupMarker({ groupIndex: 1 })).toBe(true);
    select('primary', 'rates');
    expect(config.emptyLabel()).toBe('activity.rates.empty.description');
    expect(config.emptyStickyLabel()).toBe('0 km');
  });

  it('dismisses the rate editor only on clicks outside its controls, pagination and filters', async () => {
    const { view, open } = await activities();
    open('rates');
    const active = vi.spyOn(view.activitiesRates, 'isEditorOpen').mockReturnValue(true);
    const clear = vi.spyOn(view.activitiesRates, 'clearEditorState').mockImplementation(() => {});
    const pagination = document.createElement('button');
    view.activitiesSmartList = { clearHostedLoading: vi.fn(), isPaginationMenuTarget: (target: Element) => target === pagination };
    const click = (target: EventTarget | null) => view.onActivitiesPopupSurfaceClick({ target });
    click(null);
    click(pagination);
    for (const className of ['popup-filter-picker', 'activities-rate-score-badge', 'activities-rate-profile-card is-rate-editor-selected']) {
      const parent = document.createElement('div');
      parent.className = className;
      click(parent.appendChild(document.createElement('span')));
    }
    active.mockReturnValueOnce(false);
    click(document.body);
    expect(clear).not.toHaveBeenCalled();
    click(document.body);
    expect(clear).toHaveBeenCalledTimes(1);
  });
});

describe('event membership updates', () => {
  function listFor(view: any) {
    const list = {
      sourceItemSnapshot: vi.fn(), sourceItemsSnapshot: vi.fn(() => []), patchVisibleItem: vi.fn(), patchConvertedVisibleItem: vi.fn(),
      removeVisibleItems: vi.fn(), clearHostedLoading: vi.fn()
    };
    view.activitiesSmartList = list;
    return list;
  }

  it('uses the post-checkout totals when there is no previous local count to apply a delta to', async () => {
    const { view, open, activity, fixture } = await activities();
    open('events');
    const sync = { id: 'trip', acceptedMembers: 3, pendingMembers: 1, capacityTotal: 7,
      acceptedMemberDelta: 1, pendingMemberDelta: -1 };
    activity.emitActivityMembersSync(sync);
    fixture.detectChanges();
    expect(view.activityCapacityById.trip).toBe('3 / 7');
    expect(view.activityPendingMembersById.trip).toBe(1);
    activity.emitActivityMembersSync({ ...sync, acceptedMembers: 4, pendingMembers: 0 });
    fixture.detectChanges();
    expect(view.activityCapacityById.trip).toBe('4 / 7');
    expect(view.activityPendingMembersById.trip).toBe(0);
  });

  it('updates the last known totals independently and preserves capacity on a partial update', async () => {
    const { view, open } = await activities();
    open('events');
    const list = listFor(view);
    view.activityCapacityById.trip = '4 / 8';
    view.applyActivityMembersSyncState({ id: 'trip', acceptedMembers: 2, pendingMembers: 1, capacityTotal: 3,
      acceptedMemberDelta: -1, pendingMemberDelta: 1 });
    expect(view.activityCapacityById.trip).toBe('3 / 8');
    expect(view.activityPendingMembersById.trip).toBe(1);
    const [matches, patch] = list.patchVisibleItem.mock.calls[0];
    const row = { id: 'trip', mediaEnd: { interactive: true, label: '4 / 8' } };
    expect(matches(row)).toBe(true);
    expect(matches({ id: 'other' })).toBe(false);
    expect(patch(row).mediaEnd).toMatchObject({ label: '3 / 8', pendingCount: 1 });
    expect(row.mediaEnd.label).toBe('4 / 8');
    const status = { id: 'trip', mediaEnd: { interactive: false, label: 'under.review' } };
    expect(patch(status)).toBe(status);
    expect(patch({ id: 'trip' })).toEqual({ id: 'trip' });
  });

  it('uses the visible membership key when a service snapshot has another scope and stops at a miss', async () => {
    const { view, open, events } = await activities();
    open('events');
    const list = listFor(view);
    const row = { id: 'trip', smartListKey: 'hosting:trip', mediaEnd: { interactive: true } };
    const visibleItemByKey = vi.fn((key: string) => key === row.smartListKey ? row : undefined);
    const patchVisibleItemByKey = vi.fn();
    Object.assign(list, { visibleItemByKey, patchVisibleItemByKey });
    events.peekKnownItemById.mockReturnValue({ id: 'trip', type: 'events', capacityMax: 8 });
    const update = { id: 'trip', acceptedMembers: 3, pendingMembers: 1, capacityTotal: 7 };
    view.applyActivityMembersSyncState(update);
    expect(patchVisibleItemByKey).toHaveBeenCalledWith(row.smartListKey, expect.any(Function));
    expect(patchVisibleItemByKey.mock.calls[0][1](row).mediaEnd.label).toBe('3 / 8');
    list.sourceItemSnapshot.mockReturnValue({ id: 'trip', type: 'hosting' });
    list.patchConvertedVisibleItem.mockReturnValue(true);
    view.applyActivityMembersSyncState(update);
    visibleItemByKey.mockReturnValue(undefined);
    view.applyActivityMembersSyncState(update);
    expect(list.patchConvertedVisibleItem).toHaveBeenCalledOnce();
    expect(patchVisibleItemByKey).toHaveBeenCalledOnce();
    expect(list.patchVisibleItem).not.toHaveBeenCalled();
  });

  it('uses a matching source for the converted row and falls back when the row is unavailable', async () => {
    const { view, open, events } = await activities();
    open('events');
    const list = listFor(view);
    const source = { id: 'trip', acceptedMembers: 2, capacityMax: 10 };
    events.peekKnownItemById.mockReturnValue(source);
    list.patchConvertedVisibleItem.mockReturnValueOnce(false);
    view.applyActivityMembersSyncState({ id: 'trip', acceptedMembers: 5, pendingMembers: 2, capacityTotal: 3 });
    const [event, options] = list.patchConvertedVisibleItem.mock.calls[0];
    expect(event).toMatchObject({ id: 'trip', acceptedMembers: 5, pendingMembers: 2, capacityTotal: 10 });
    expect(options.predicate({ id: 'trip' })).toBe(true);
    expect(options.predicate({ id: 'other' })).toBe(false);
    expect(source.acceptedMembers).toBe(2);
    expect(list.patchVisibleItem).toHaveBeenCalledOnce();
  });

  it('removes membership rows from joined scopes but preserves the watchlist and trash', async () => {
    const { view, open, store } = await activities();
    open('events');
    const list = listFor(view);
    list.removeVisibleItems.mockReturnValue(true);
    const update = { id: 'trip', viewerMembershipRemoved: true, acceptedMembers: 1, pendingMembers: 0, capacityTotal: 5 };
    for (const scope of ['all', 'active-events', 'invitations', 'pending', 'my-events', 'drafts'] as const) {
      store.setActivitiesEventScope(scope);
      view.applyActivityMembersSyncState(update);
    }
    expect(list.removeVisibleItems).toHaveBeenCalledTimes(6);
    const [matches, options] = list.removeVisibleItems.mock.calls[0];
    expect(options).toEqual({ totalDelta: -1 });
    expect(matches({ id: 'trip' })).toBe(true);
    expect(matches({ id: 'other', smartListKey: 'hosting:trip' })).toBe(true);
    expect(matches({ id: 'other', smartListKey: 'hosting:other' })).toBe(false);
    for (const scope of ['watchlist', 'trash'] as const) {
      store.setActivitiesEventScope(scope);
      view.applyActivityMembersSyncState(update);
    }
    store.setActivitiesPrimaryFilter('chats');
    view.applyActivityMembersSyncState(update);
    expect(list.removeVisibleItems).toHaveBeenCalledTimes(6);
    expect(list.patchVisibleItem).toHaveBeenCalledTimes(3);
  });
});

describe('local activity ordering', () => {
  const row = { id: 'trip', smartListKey: 'hosting:trip', distanceMetersExact: 600, dateIso: '2030-07-12T10:00:00Z' };

  it('uses one event lookup per key for the day, reverse day and distance views', async () => {
    const { view, open, store, events } = await activities();
    open('events');
    const key = view.activitiesSmartListConfig.sortable.sortKey;
    const startAtIso = '2030-07-14T14:00:00Z';
    const day = new Date(startAtIso).setHours(0, 0, 0, 0);
    const start = Date.parse(startAtIso);
    events.peekKnownItemById.mockReturnValue({ startAtIso });
    expect(key(row)).toEqual([day, start, 'hosting:trip']);
    expect(events.peekKnownItemById).toHaveBeenCalledOnce();
    store.setActivitiesSecondaryFilter('past');
    expect(key(row)).toEqual([-day, -start, 'hosting:trip']);
    store.setActivitiesView('distance');
    expect(key(row)).toEqual([600, -start, 'hosting:trip']);
    expect(events.peekKnownItemById).toHaveBeenCalledTimes(3);
    events.peekKnownItemById.mockReturnValue({ startAtIso, creatorUserId: 'alice' });
    expect(key({ id: 'trip' })).toEqual([0, -start, 'hosting:trip']);
    expect(events.peekKnownItemById).toHaveBeenCalledTimes(4);
  });

  it('keeps event relevance on recent dates and honors a supplied calendar key', async () => {
    const { view, open, store } = await activities();
    open('events');
    const key = view.activitiesSmartListConfig.sortable.sortKey;
    store.setActivitiesSecondaryFilter('relevant');
    expect(key(row)).toEqual([new Date(row.dateIso).setHours(0, 0, 0, 0), Date.parse(row.dateIso), row.smartListKey]);
    expect(key({ id: 'unknown' })).toEqual([0, Number.POSITIVE_INFINITY, 'events:unknown']);
    store.setActivitiesView('distance');
    expect(key({ ...row, distanceMetersExact: undefined })[0]).toBe(0);
    store.setActivitiesView('month');
    expect(key(row)).toEqual([row.smartListKey]);
    expect(key({ ...row, localSortKey: [123] })).toEqual([123]);
    store.setActivitiesPrimaryFilter('rates');
    expect(key({ id: 'rating' })).toEqual(['rates:rating']);
  });

  it('ranks chats by their explicit score or unread and member counters when relevance is selected', async () => {
    const { view, open, store } = await activities();
    open('chats');
    const key = view.activitiesSmartListConfig.sortable.sortKey;
    const time = Date.parse(chat.dateIso);
    expect(key(chat)).toEqual([-time, 'chats:room']);
    store.setActivitiesSecondaryFilter('relevant');
    expect(key({ ...chat, memberCount: 3 })).toEqual([-23, -time, 'chats:room']);
    expect(key({ ...chat, sortScore: 5 })).toEqual([-5, -time, 'chats:room']);
    expect(key({ id: 'empty' })[0]).toBe(-0);
  });
});

describe('live event rows', () => {
  const trip = {
    id: 'trip', title: 'Weekend', type: 'events', creatorUserId: 'bob', imageUrl: '', status: 'A',
    acceptedMemberUserIds: ['alice'], pendingMemberUserIds: [], invitedMemberUserIds: [],
    pendingRequestMemberUserIds: [], acceptedMembers: 2, pendingMembers: 1, capacityTotal: 7,
    startAtIso: '2030-07-12T10:00:00Z', endAtIso: '2030-07-12T12:00:00Z'
  };
  const row = { id: 'trip', smartListKey: 'events:trip' };

  function liveList(view: any) {
    const list = {
      removeVisibleItems: vi.fn(() => false), upsertConvertedVisibleItem: vi.fn(), clearHostedLoading: vi.fn(),
      sourceItemSnapshot: vi.fn((_key?: string): typeof trip | undefined => trip), sourceItemsSnapshot: vi.fn(() => [trip]), patchConvertedVisibleItem: vi.fn()
    };
    view.activitiesSmartList = list;
    return list;
  }

  it('consumes event updates and removals once, even when the editor closes above the list', async () => {
    const { view, open, store, fixture } = await activities();
    open('events');
    const list = liveList(view);
    const remove = vi.fn(() => true);
    Object.assign(list, { visibleItemByKey: (key: string) => key === row.smartListKey ? { ...row, dateIso: trip.startAtIso } : undefined,
      removeVisibleItemByIdentity: remove });
    store.emitActivityEventSaveResult({ ...trip, title: 'New title' } as any);
    fixture.detectChanges();
    expect(store.activityEventSync()).toBeNull();
    expect(list.patchConvertedVisibleItem).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ title: 'New title' }));
    store.emitActivityEventRemoval('trip');
    fixture.detectChanges();
    expect(store.activityEventSync()).toBeNull();
    expect(remove).toHaveBeenCalledOnce();
    expect(view.activitiesSmartListConfig.pollIntervalMs()).toBe(30000);
    const config = view.activitiesSmartListConfig;
    const draft = config.converter.convert({ ...trip, status: 'DR' }, { filters: { primaryFilter: 'events' } });
    expect(config.calendar.badgeColors.resolveKey(draft)).toBe('draft');
  });

  it('updates and clears the current stage without changing the source record', async () => {
    const { view, open, activity, fixture } = await activities();
    const stage = { name: 'Final', id: 'walk' };
    const sync = { eventId: 'trip', subEventId: 'walk', source: 'stage' as const, activityDelta: 0 };
    activity.emitActivityEventRuntimeSync(sync);
    fixture.detectChanges();
    open('events');
    activity.emitActivityEventRuntimeSync(sync);
    fixture.detectChanges();
    const list = liveList(view);
    activity.emitActivityEventRuntimeSync({ ...sync, currentStage: stage as any });
    fixture.detectChanges();
    const item = list.patchConvertedVisibleItem.mock.lastCall![0];
    expect(item.currentStage).toEqual(stage);
    expect(item.currentStage).not.toBe(stage);
    expect(item.activity).toBe(0);
    activity.emitActivityEventRuntimeSync({ ...sync, currentStage: null });
    fixture.detectChanges();
    expect(list.patchConvertedVisibleItem.mock.lastCall![0].currentStage).toBeNull();
    expect(trip).not.toHaveProperty('currentStage');
  });

  it('handles sparse event updates and uses the visible scope when an older card has no key', async () => {
    const { view, open, store, events } = await activities();
    open('events', 'invitations');
    const bare = { id: 'legacy', title: 'Preview' };
    expect(view.activityRowIdentity(bare)).toBe('invitations:legacy');
    store.setActivitiesEventScope('drafts');
    expect(view.activityRowIdentity(bare)).toBe('hosting:legacy');
    store.setActivitiesEventScope('all');
    expect(view.activityRowIdentity(bare)).toBe('events:legacy');
    expect(view.activityRowIdentity(bare, { ...bare, type: 'hosting' })).toBe('hosting:legacy');
    view.applyActivityEventSync({ ...bare, startAtIso: trip.startAtIso });
    expect(view.activityCapacityById.legacy).toBeUndefined();
    expect(view.activityDateTimeRangeById.legacy.endIso).toBe(trip.startAtIso);
    events.peekKnownItemById.mockReturnValue(bare);
    view.applyActivityEventSync({ ...bare, startAtIso: trip.endAtIso });
    expect(view.activityCapacityById.legacy).toBe('0 / 0');
    expect(view.activityDateTimeRangeById.legacy.endIso).toBe(trip.endAtIso);
    const list = liveList(view);
    const remove = vi.fn(() => true);
    Object.assign(list, { visibleItemByKey: (key: string) => key === bare.id ? bare : undefined,
      patchVisibleItemByKey: vi.fn(), removeVisibleItemByIdentity: remove });
    view.applyActivityMembersSyncState({ id: bare.id, acceptedMembers: 3, pendingMembers: 1, capacityTotal: 7 });
    expect(view.removeVisibleActivityEventRow(bare.id)).toBe(true);
    expect(remove).toHaveBeenCalledWith(bare.id, { totalDelta: -1 });
    list.sourceItemSnapshot.mockReturnValue({} as any);
    expect(view.visibleActivityEventDTO(bare.id)).toBeNull();
    const converted = view.activitiesSmartListConfig.converter.convert({ ...trip, currentStage: { name: 'Final' } }, {});
    expect(converted.metaRows).toContain('event.tournament.current.stage');
  });

  it('ignores a removal before mounting the list and rejects unrelated fallback identities', async () => {
    const { view, open, store, fixture } = await activities();
    open('events');
    store.emitActivityEventRemoval('trip');
    fixture.detectChanges();
    expect(store.activityEventSync()).toBeNull();
    expect(view.activityEventSyncMatchesVisibleRow(row, ' ')).toBe(false);
    store.setActivitiesPrimaryFilter('chats');
    expect(view.activityEventSyncMatchesVisibleRow(chat, 'room')).toBe(false);
  });

  it('does not infer membership from a sparse event and keeps the checkout preview counts nonnegative', async () => {
    const { view, open, store } = await activities();
    open('events');
    expect(view.activityEventSyncMatchesCurrentScope({ id: 'trip' }, 'A', false)).toBe(false);
    store.setActivitiesEventScope('my-events');
    expect(view.activityRowIdentity({ id: 'trip' }, null)).toBe('hosting:trip');
    const record = view.activitiesEvents.buildCheckoutLoadingRecord(
      { ...row, title: 'Weekend', badgeCount: 2 }, 'alice', { acceptedMembers: 3.8, capacityTotal: 7 }, 'events');
    expect(record).toMatchObject({ acceptedMembers: 3, pendingMembers: 0, capacityTotal: 7 });
  });

  it('keeps the visible invitation title but checks current management rights', async () => {
    const { view, open, members, menu, events } = await activities();
    open('events');
    const list = liveList(view);
    const invitation = { ...trip, type: 'invitations', adminIds: ['alice'] };
    list.sourceItemSnapshot.mockImplementation(key => key === 'invitations:trip' ? invitation : trip);
    events.peekKnownItemById.mockReturnValue(trip);
    members.peekCountsByOwner.mockReturnValue({ acceptedMembers: 4, pendingMembers: 0, capacityTotal: 9 });
    const click = new Event('click');
    const stop = vi.spyOn(click, 'stopPropagation');
    view.openActivityMembers({ ...row, smartListKey: 'invitations:trip', title: 'Old' }, click);
    expect(stop).toHaveBeenCalledOnce();
    expect(list.sourceItemSnapshot).toHaveBeenCalledExactlyOnceWith('invitations:trip');
    expect(list.sourceItemsSnapshot).not.toHaveBeenCalled();
    expect(events.peekKnownItemById).toHaveBeenCalledExactlyOnceWith('alice', 'trip');
    expect(members.peekCountsByOwner).toHaveBeenCalledExactlyOnceWith({ ownerType: 'event', ownerId: 'trip' });
    expect(menu.requestActivitiesNavigation).toHaveBeenCalledExactlyOnceWith({
      type: 'members', ownerType: 'event', ownerId: 'trip', subtitle: 'Weekend', canManage: false,
      acceptedMembers: 4, pendingMembers: 0, capacityTotal: 9
    });
  });

  it('does not grant management from an old invitation when the event is no longer known', async () => {
    const { view, open, menu, events } = await activities();
    open('events');
    const invitation = { ...trip, type: 'invitations', adminIds: ['alice'] };
    liveList(view).sourceItemSnapshot.mockReturnValue(invitation);
    events.peekKnownItemById.mockReturnValue(null);
    view.openActivityMembers({ ...row, smartListKey: 'invitations:trip' });
    expect(menu.requestActivitiesNavigation).toHaveBeenCalledWith(expect.objectContaining({ canManage: false }));
  });

  it('keeps current counts when a title update arrives before the visible card catches up', async () => {
    const { view, open, events } = await activities();
    open('events');
    const list = liveList(view);
    events.peekKnownItemById.mockReturnValue({ ...trip, acceptedMembers: 4, pendingMembers: 0 });
    view.applyActivityEventSync({ id: trip.id, type: 'events', title: 'Updated', status: 'A' });
    expect(list.upsertConvertedVisibleItem.mock.calls[0][0]).toMatchObject({
      title: 'Updated', acceptedMembers: 4, pendingMembers: 0
    });
    expect(list.sourceItemsSnapshot).not.toHaveBeenCalled();
  });

  it('opens a former invitation as a normal event and ignores unrelated chat rows', async () => {
    const { view, open, menu, members } = await activities();
    open('events');
    liveList(view);
    const regular = vi.spyOn(view.activitiesEvents, 'openActivityMembers').mockImplementation(() => {});
    view.openActivityMembers({ ...row, smartListKey: 'invitations:trip' });
    expect(regular).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ smartListKey: 'events:trip' }), undefined);
    view.openActivityMembers(row);
    expect(regular).toHaveBeenLastCalledWith(row, undefined);
    view.activitiesSmartList = undefined;
    open('chats');
    view.openActivityMembers({ id: 'room' });
    expect(regular).toHaveBeenCalledTimes(2);
    expect(members.peekCountsByOwner).not.toHaveBeenCalled();
    expect(menu.requestActivitiesNavigation).not.toHaveBeenCalled();
  });

  it.each([[null, 0], [5, 5], [0, 0], [-1, 8], [NaN, 8]])(
    'keeps live invitation counts when the maximum is %s', async (capacityMax, capacityTotal) => {
      const { view, open, menu, events } = await activities();
      open('events');
      const list = liveList(view);
      const invitation = { ...trip, type: 'invitations', capacityMax, capacityTotal: 8 };
      list.sourceItemSnapshot.mockReturnValue(invitation);
      events.peekKnownItemById.mockReturnValue(invitation);
      view.activityCapacityById.trip = 'Waiting';
      view.activityPendingMembersById.trip = 3;
      view.openActivityMembers({ ...row, smartListKey: 'invitations:trip' });
      expect(menu.requestActivitiesNavigation).toHaveBeenCalledWith(expect.objectContaining({
        pendingMembers: 3, acceptedMembers: 0, capacityTotal, canManage: false
      }));
    }
  );

  it('ignores a blank event ID before reading a list or the repository', async () => {
    const { view, open, events } = await activities();
    open('events');
    const list = liveList(view);
    expect(view.activityEventDTOForRow({ ...row, id: '  ' })).toBeNull();
    expect(list.sourceItemSnapshot).not.toHaveBeenCalled();
    expect(events.peekKnownItemById).not.toHaveBeenCalled();
  });

  it('checks the new SmartList key when an invitation moves and falls back only after eviction', async () => {
    const { view, open, events } = await activities();
    open('events');
    const list = liveList(view);
    const old = { ...row, smartListKey: 'invitations:trip' };
    list.sourceItemSnapshot.mockImplementation(key => key === 'hosting:trip' ? { ...trip, type: 'hosting' } : undefined);
    expect(view.activityEventDTOForRow(old).type).toBe('hosting');
    expect(events.peekKnownItemById).not.toHaveBeenCalled();
    list.sourceItemSnapshot.mockReturnValue(undefined);
    events.peekKnownItemById.mockReturnValue(trip);
    expect(view.activityEventDTOForRow(old)).toBe(trip);
    expect(events.peekKnownItemById).toHaveBeenCalledExactlyOnceWith('alice', 'trip');
    expect(list.sourceItemsSnapshot).not.toHaveBeenCalled();
  });

  it('uses the original invitation when there is no longer a matching source', async () => {
    const { view, open, menu } = await activities();
    open('events');
    const card = { ...row, smartListKey: 'invitations:trip', title: 'Invited' };
    view.openActivityMembers(card);
    expect(menu.requestActivitiesNavigation).toHaveBeenCalledWith({
      ownerId: 'trip', ownerType: 'event', type: 'members', canManage: false, subtitle: 'Invited',
      acceptedMembers: undefined, pendingMembers: undefined, capacityTotal: undefined
    });
    view.activityCapacityById.trip = '1 / 4';
    view.openActivityMembers(card);
    expect(menu.requestActivitiesNavigation).toHaveBeenLastCalledWith(expect.objectContaining({
      acceptedMembers: 1, capacityTotal: 4
    }));
  });

  it.each(['events', 'hosting', 'invitations'])('keeps the underlying %s badge in sync by key', async type => {
    const { view, open, activity, fixture, subevents } = await activities();
    open('events');
    subevents.eventSubeventsListPopup.set({ host: 'activities', eventId: trip.id });
    const list = liveList(view);
    const stage = { id: 'walk' };
    let source = { ...trip, type, activity: 2, currentStage: stage };
    list.sourceItemSnapshot.mockImplementation((key?: string) => key === type + ':trip' ? source : undefined);
    list.sourceItemsSnapshot.mockImplementation(() => [source]);
    list.patchConvertedVisibleItem.mockImplementation(next => { source = next; return true; });
    const sync = (kind: 'groups' | 'members' | 'resources', activityDelta: number, eventId = 'trip') => {
      activity.emitActivityEventRuntimeSync({ eventId, subEventId: 'walk', source: kind, activityDelta });
      fixture.detectChanges();
    };
    sync('groups', 3);
    expect(source.activity).toBe(5);
    const config = view.activitiesSmartListConfig;
    const card = config.converter.convert(source, { filters: { primaryFilter: 'events' } });
    expect(card.menuBadgeCount).toBe(5);
    expect(config.trackBy(0, card)).toBe(type + ':trip');
    expect(source.currentStage).toBe(stage);
    sync('members', -1);
    expect(source.activity).toBe(4);
    sync('resources', 1);
    expect(source.activity).toBe(5);
    sync('groups', 1, 'other');
    fixture.detectChanges();
    expect(list.patchConvertedVisibleItem).toHaveBeenCalledTimes(3);
    sync('members', -8);
    expect(source.activity).toBe(0);
    expect(list.sourceItemsSnapshot).not.toHaveBeenCalled();
  });

  it('patches a full event snapshot in place, preserving totals through scope and ordering changes', async () => {
    const { view, open, store } = await activities();
    open('events');
    const list = liveList(view);
    const card = { ...row, dateIso: trip.startAtIso, distanceMetersExact: 1000 };
    const visible = new Map([[row.smartListKey, card]]);
    const visibleItemByKey = vi.fn((key: string) => visible.get(key));
    const removeVisibleItemByIdentity = vi.fn((key: string) => visible.delete(key));
    Object.assign(list, { visibleItemByKey, removeVisibleItemByIdentity });
    view.applyActivityEventSync({ ...trip, title: 'Updated' });
    expect(list.patchConvertedVisibleItem).toHaveBeenCalledWith(expect.objectContaining({ title: 'Updated' }));
    expect(list.removeVisibleItems).not.toHaveBeenCalled();
    expect(removeVisibleItemByIdentity).not.toHaveBeenCalled();
    expect(list.upsertConvertedVisibleItem).not.toHaveBeenCalled();
    expect(visibleItemByKey).toHaveBeenCalledTimes(4);
    expect(view.activityEventRowFromMenuSubject({ id: trip.id })).toBe(card);
    store.setActivitiesView('distance');
    view.applyActivityEventSync({ ...trip, distanceKm: 1 });
    expect(list.patchConvertedVisibleItem).toHaveBeenCalledTimes(2);
    view.applyActivityEventSync({ ...trip, distanceKm: 2 });
    expect(removeVisibleItemByIdentity).toHaveBeenCalledWith(row.smartListKey, { totalDelta: 0 });
    expect(list.upsertConvertedVisibleItem).toHaveBeenLastCalledWith(expect.anything(), {
      predicate: undefined, totalDelta: 0, loadedRange: 'before-or-within'
    });
    view.applyActivityEventSync(trip);
    expect(list.upsertConvertedVisibleItem).toHaveBeenLastCalledWith(expect.anything(),
      expect.objectContaining({ totalDelta: 1 }));
    visible.set('hosting:trip', { ...card, smartListKey: 'hosting:trip' });
    view.applyActivityEventSync({ ...trip, status: 'T' });
    expect(removeVisibleItemByIdentity).toHaveBeenLastCalledWith('hosting:trip', { totalDelta: -1 });
    view.applyActivityEventSyncMessage({ kind: 'remove', sourceId: trip.id });
    expect(removeVisibleItemByIdentity).toHaveBeenCalledTimes(2);
    expect(list.removeVisibleItems).not.toHaveBeenCalled();
    expect(list.sourceItemsSnapshot).not.toHaveBeenCalled();
  });

  it('removes simultaneous invitation and hosting aliases as a single logical event', async () => {
    const { view, open } = await activities();
    open('events');
    const list = liveList(view);
    Object.assign(list, { visibleItemByKey: (key: string) =>
      key === 'hosting:trip' || key === 'invitations:trip' ? { ...row, smartListKey: key } : undefined });
    view.applyActivityEventSyncMessage({ kind: 'remove', sourceId: trip.id });
    expect(list.removeVisibleItems).toHaveBeenCalledExactlyOnceWith(expect.any(Function), { totalDelta: -1 });
  });

  it('updates the visible source once and keeps dates, capacities and membership caches consistent', async () => {
    const { view, open, events } = await activities();
    open('events');
    const list = liveList(view);
    events.peekKnownItemById.mockReturnValue(trip);
    const updates = { ...trip, acceptedMembers: 4, pendingMembers: 0, capacityTotal: 3 };
    view.applyActivityEventSync(updates);
    expect(events.peekKnownItemById).toHaveBeenCalledExactlyOnceWith('alice', 'trip');
    const [item, options] = list.upsertConvertedVisibleItem.mock.calls[0];
    expect(item).toMatchObject({ acceptedMembers: 4, pendingMembers: 0, capacityTotal: 4 });
    expect(item.acceptedMemberUserIds).not.toBe(trip.acceptedMemberUserIds);
    expect(options).toMatchObject({ totalDelta: 1, loadedRange: 'before-or-within' });
    expect(options.predicate(row)).toBe(true);
    expect(options.predicate({ id: 'other', smartListKey: 'hosting:trip' })).toBe(true);
    expect(options.predicate({ id: 'other', smartListKey: 'invitations:trip' })).toBe(true);
    expect(options.predicate({ id: 'other', smartListKey: 'events:trip' })).toBe(true);
    expect(options.predicate({ id: 'other', smartListKey: 'trip' })).toBe(true);
    expect(options.predicate({ id: 'other' })).toBe(false);
    expect(view.activityCapacityById.trip).toBe('4 / 4');
    expect(view.activityPendingMembersById.trip).toBe(0);
    expect(view.activitiesSmartListConfig.calendar.resolveDateRange(row)).toEqual({
      start: new Date(trip.startAtIso), end: new Date(trip.endAtIso)
    });
    expect(view.eventRevisions.get('events:trip')()).toBe(1);
    expect(view.eventRevisions.get('invitations:trip')()).toBe(1);
  });

  it('keeps totals stable for replacements and updates the trash state on restore', async () => {
    const { view, open, store } = await activities();
    open('events', 'trash');
    const list = liveList(view);
    list.removeVisibleItems.mockReturnValue(true);
    view.applyActivityEventSync({ ...trip, status: 'T', type: 'invitations' });
    expect(view.activitiesEvents.isActivityIdentityTrashed('invitations', 'trip')).toBe(true);
    expect(list.upsertConvertedVisibleItem).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'T' }), expect.objectContaining({ totalDelta: 0 }));
    view.applyActivityEventSync(trip);
    expect(view.activitiesEvents.isActivityIdentityTrashed('invitations', 'trip')).toBe(false);
    expect(list.removeVisibleItems).toHaveBeenLastCalledWith(expect.any(Function), { totalDelta: -1 });
    store.setActivitiesEventScope('all');
    view.applyActivityEventSync({ ...trip, status: 'T' });
    expect(list.upsertConvertedVisibleItem).toHaveBeenCalledOnce();
  });

  it('stops treating the previous host as an organizer on reassignment', async () => {
    const { view, open } = await activities();
    open('events', 'my-events');
    const list = liveList(view);
    view.applyActivityEventSync({ ...trip, adminIds: ['alice'] });
    expect(view.activeHostingIds.has('trip')).toBe(true);
    view.applyActivityEventSync(trip);
    expect(view.activeHostingIds.has('trip')).toBe(false);
    expect(list.upsertConvertedVisibleItem).toHaveBeenCalledOnce();
    view.applyActivityEventSync({ ...trip, creatorUserId: 'alice', status: 'DR' });
    expect(view.activeHostingIds.has('trip')).toBe(false);
  });

  it('keeps the active scope on incoming invitations, drafts, reviews and watched events', async () => {
    const { view, open, store } = await activities();
    open('events');
    const list = liveList(view);
    const invited = { invitedMemberUserIds: ['alice'] };
    const pending = { pendingRequestMemberUserIds: ['alice'] };
    const mine = { creatorUserId: 'alice' };
    const cases = [
      ['all', { acceptedMemberUserIds: [], ...invited }, true],
      ['all', { acceptedMemberUserIds: [], ...pending }, true],
      ['all', { acceptedMemberUserIds: [] }, false],
      ['pending', { ...mine, status: 'UR' }, true],
      ['pending', { ...mine, status: 'B' }, true],
      ['pending', mine, false],
      ['pending', pending, true],
      ['invitations', invited, true],
      ['invitations', {}, false],
      ['drafts', { ...mine, status: 'DR' }, true],
      ['drafts', { status: 'DR' }, false],
      ['watchlist', { watched: true }, true],
      ['watchlist', {}, false],
      ['active-events', {}, true],
      ['active-events', mine, false],
      ['active-events', invited, false],
      ['active-events', { status: 'UR' }, false],
      ['my-events', { ...mine, status: 'I' }, true],
      ['my-events', { ...mine, status: 'D' }, true]
    ] as const;
    for (const [scope, update, visible] of cases) {
      store.setActivitiesEventScope(scope);
      list.upsertConvertedVisibleItem.mockClear();
      view.applyActivityEventSync({ ...trip, ...update });
      expect(list.upsertConvertedVisibleItem, JSON.stringify([scope, update])).toHaveBeenCalledTimes(visible ? 1 : 0);
    }
  });

  it('keeps calendar data up to date without inserting list rows and handles a subsequent removal', async () => {
    const { view, open, store } = await activities();
    open('events');
    const list = liveList(view);
    for (const layout of ['week', 'month'] as const) {
      store.setActivitiesView(layout);
      view.applyActivityEventSync(trip);
    }
    expect(view.activityCapacityById.trip).toBe('2 / 7');
    expect(list.removeVisibleItems).not.toHaveBeenCalled();
    expect(list.upsertConvertedVisibleItem).not.toHaveBeenCalled();
    view.applyActivityEventSyncMessage({ kind: 'remove', sourceId: trip.id });
    expect(list.removeVisibleItems).toHaveBeenCalledWith(expect.any(Function), { totalDelta: -1 });
  });

  it('merges a watch change into the most recent row and never restores a missing item', async () => {
    const { view, open, events, store } = await activities();
    open('events');
    const list = liveList(view);
    events.unwatchEvent.mockResolvedValue({ watched: false });
    const removing = view.removeActivityEventFromWatchlist(row);
    list.sourceItemSnapshot.mockReturnValue({ ...trip, title: 'Updated' });
    await removing;
    expect(list.upsertConvertedVisibleItem).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Updated', watched: false }), expect.anything());
    list.sourceItemSnapshot.mockReturnValue({ ...trip, id: 'other' });
    await view.removeActivityEventFromWatchlist(row);
    expect(list.upsertConvertedVisibleItem).toHaveBeenCalledOnce();
    store.setActivitiesEventScope('watchlist');
    const pending = view.removeActivityEventFromWatchlist(row);
    store.setActivitiesPrimaryFilter('chats');
    await pending;
    expect(list.removeVisibleItems).toHaveBeenCalledOnce();
  });

  it('ignores a previous viewer’s unwatch result for the visible list', async () => {
    const { view, open, profile, events } = await activities();
    open('events', 'watchlist');
    const list = liveList(view);
    events.unwatchEvent.mockResolvedValue({ watched: false, eventCounters: { watchlist: 0 } });
    const removing = view.removeActivityEventFromWatchlist(row);
    profile.activeUserProfile.set({ ...alice, id: 'bob' });
    profile.activeUserId.set('bob');
    await removing;
    expect(events.unwatchEvent).toHaveBeenCalledWith('alice', 'trip');
    expect(list.removeVisibleItems).not.toHaveBeenCalled();
    expect(list.upsertConvertedVisibleItem).not.toHaveBeenCalled();
  });

  it('removes an unwatched item only after a successful response and updates counts', async () => {
    const { view, open, events, activity } = await activities();
    open('events', 'watchlist');
    const list = liveList(view);
    events.unwatchEvent.mockResolvedValueOnce(null).mockResolvedValueOnce({ watched: false, eventCounters: { watchlist: 3 } });
    await view.removeActivityEventFromWatchlist(row);
    expect(list.removeVisibleItems).not.toHaveBeenCalled();
    await view.removeActivityEventFromWatchlist(row);
    expect(list.removeVisibleItems).toHaveBeenCalledOnce();
    expect(activity.getUserCounterOverrides('alice').event?.watchlist).toBe(3);
  });
});

describe('activity card menus', () => {
  const row = { id: 'trip', smartListKey: 'events:trip', ownerUserId: 'host', title: 'Weekend' };

  it('resolves payment and booking actions from the draft, basket, event and pending member data in order', async () => {
    const { view, open, checkout, events } = await activities();
    open('events');
    const actions = (event: object, record: object = {}, draft?: object) => {
      events.peekKnownItemById.mockReturnValue(event);
      events.peekKnownRecordById.mockReturnValue(record);
      checkout.read.mockReturnValue(draft);
      return view.activityEventRow(row).menuIds.split('\n').filter((id: string) =>
        id === 'paymentSummary' || id === 'continueBooking');
    };
    const paid = { checkoutBasket: { status: 'confirmed', items: [{ resultState: 'succeeded' }] } };
    expect(actions({}, {}, { basketItems: [{ resultState: 'succeeded' }] })).toEqual(['paymentSummary']);
    expect(actions({}, paid, { basketItems: [{ resultState: 'failed' }] })).toEqual(['continueBooking']);
    expect(actions({}, paid, { basketItems: [{ resultState: 'deleted' }] })).toEqual(['paymentSummary']);
    expect(actions({ checkoutResultState: 'succeeded' })).toEqual(['paymentSummary']);
    expect(actions({ checkoutResultState: 'pending' })).toEqual(['continueBooking']);
    expect(actions({ checkoutResultState: 'deleted' })).toEqual([]);
    expect(actions({ pendingRequestMemberUserIds: [' alice '], invitedMemberUserIds: ['alice'] })).toEqual(['continueBooking']);
    expect(actions({}, { pendingRequestMemberUserIds: ['alice'] })).toEqual(['continueBooking']);
    expect(actions({ invitedMemberUserIds: ['alice'] }, { pendingMemberUserIds: ['alice'] })).toEqual([]);
    expect(actions({ pendingReason: 'approval' }, { invitedMemberUserIds: ['alice'] })).toEqual([]);
    expect(actions({ pendingReason: 'approval' })).toEqual(['continueBooking']);
    expect(actions({}, { pendingReason: 'waitlist' })).toEqual(['continueBooking']);
    expect(actions({ pendingMemberUserIds: ['alice'] })).toEqual(['continueBooking']);
    expect(actions({}, { pendingMemberUserIds: [' alice '] })).toEqual(['continueBooking']);
    expect(actions({}, { pendingMemberUserIds: ['bob'] })).toEqual([]);
  });

  it('keeps a paid event summary without an invitation and gives a checkout draft precedence', async () => {
    const { view, open, events, checkout } = await activities();
    open('events');
    const source = { id: 'trip', type: 'events', creatorUserId: 'host', invitedMemberUserIds: [] as string[] };
    view.activitiesSmartList = { sourceItemSnapshot: () => source, clearHostedLoading: vi.fn() };
    events.peekKnownRecordById.mockReturnValue({ checkoutBasket: { status: 'confirmed', items: [{ resultState: 'succeeded' }] } });
    expect(view.activityEventMenuSubjectFromRow(row).checkoutMenuAction).toBe('paymentSummary');
    source.invitedMemberUserIds = ['alice'];
    events.peekKnownRecordById.mockReturnValue({ checkoutBasket: { status: 'approved', items: [] } });
    expect(view.activityEventMenuSubjectFromRow(row).checkoutState).toBe('approved');
    checkout.read.mockReturnValue({ checkoutState: 'pay', basketItems: [] });
    expect(view.activityEventMenuSubjectFromRow(row).checkoutState).toBe('pay');
    expect(events.peekKnownItemById).not.toHaveBeenCalled();
  });

  it('resolves a menu against the same visible event scope after a server change', async () => {
    const { view, open } = await activities();
    open('events');
    const current = { ...row, smartListKey: 'hosting:trip', title: 'Updated' };
    const visibleItemByKey = vi.fn().mockReturnValueOnce(current);
    view.activitiesSmartList = { visibleItemByKey, sourceItemSnapshot: () => undefined, clearHostedLoading: vi.fn() };
    const subject = view.activityEventMenuSubjectFromRow(current);
    expect(view.activityEventRowFromMenuSubject(subject)).toBe(current);
    expect(visibleItemByKey).toHaveBeenCalledWith('hosting:trip');
    expect(view.activityEventRowFromMenuSubject(subject)).toBeNull();
  });

  it('uses the visible source for organizer actions, and confirms a follow before applying it', async () => {
    const { view, open, dialogs } = await activities();
    open('events');
    vi.spyOn(view.followingStore, 'change').mockResolvedValue(undefined);
    const source = { id: 'trip', creatorUserId: 'bob', creatorName: 'Bob', status: 'A', activity: 3 };
    const list = {
      closeMenu: vi.fn(), clearHostedLoading: vi.fn(), sourceItemSnapshot: vi.fn(() => source),
      findVisibleItem: vi.fn(predicate => [row].find(predicate))
    };
    view.activitiesSmartList = list;
    const items = view.activitiesSmartListConfig.menuItems({ item: row, menu: { items: [] } });
    expect(items.find((item: any) => item.id === 'view').counter?.value).toBe(3);
    const follow = items.find((item: any) => item.id === 'followOrganizer');
    view.onActivityMenuSelect(follow);
    expect(list.closeMenu).toHaveBeenCalledOnce();
    const dialog = dialogs.open.mock.calls[0][0];
    expect(dialog).toMatchObject({ title: 'event.following.follow.question', message: 'Bob', confirmLabel: 'event.following.follow' });
    expect(view.followingStore.change).not.toHaveBeenCalled();
    await dialog.onConfirm();
    expect(view.followingStore.change).toHaveBeenCalledWith('bob', true);
    view.onActivityEventCardMenuAction(row, { actionId: 'unfollowOrganizer' });
    await dialogs.open.mock.calls[1][0].onConfirm();
    expect(view.followingStore.change).toHaveBeenLastCalledWith('bob', false);
    list.findVisibleItem.mockReturnValue(undefined);
    view.onActivityMenuSelect(follow);
    expect(dialogs.open).toHaveBeenCalledTimes(2);
  });

  it('opens the current external link and leaves unrelated or incomplete menu actions alone', async () => {
    const { view, open, events, dialogs, profile, checkout } = await activities();
    const external = vi.spyOn(UiLinkUtils, 'openExternalUrl').mockImplementation(() => undefined);
    open('chats');
    view.onActivityEventCardMenuAction(row, { actionId: 'externalInfo' });
    expect(external).not.toHaveBeenCalled();
    open('events');
    events.peekKnownRecordById.mockReturnValue({ sourceLink: 'https://example.org/trip' });
    const bare = { id: 'trip', title: 'Trip' };
    view.onActivityEventCardMenuAction(bare, { actionId: 'externalInfo' });
    expect(external).toHaveBeenCalledWith(expect.stringContaining('example.org/trip'));
    view.onActivityEventCardMenuAction(bare, { actionId: 'followOrganizer' });
    expect(dialogs.open).not.toHaveBeenCalled();
    view.onActivityEventCardMenuAction({ ...bare, id: ' ' }, { actionId: 'removeWatchlist' });
    expect(events.unwatchEvent).not.toHaveBeenCalled();
    profile.activeUserId.set('');
    profile.activeUserProfile.set({ ...alice, id: '' });
    checkout.read.mockClear();
    expect(view.activityEventMenuItems(bare)).toBeDefined();
    expect(checkout.read).not.toHaveBeenCalled();
  });

  it('allows the follow confirmation to use an empty display name after eviction', async () => {
    const { view, open, events } = await activities();
    open('events');
    events.peekKnownItemById.mockReturnValue({ id: 'trip', type: 'events', creatorUserId: 'host' });
    const confirm = vi.spyOn(view.followingStore, 'confirmChange').mockImplementation(() => undefined);
    view.onActivityEventCardMenuAction({ ...row, ownerUserId: 'host' }, { actionId: 'followOrganizer' });
    expect(confirm).toHaveBeenCalledWith('host', '', true, expect.any(Function));
  });

  it('routes menu choices and invitations through the event controller', async () => {
    const { view, open, campaigns } = await activities();
    open('events');
    const controller = view.activitiesEvents;
    const approve = vi.spyOn(controller, 'runActivityItemApproveAction').mockImplementation(() => {});
    const reject = vi.spyOn(controller, 'runActivityItemSecondaryAction').mockImplementation(() => {});
    const action = vi.spyOn(controller, 'onActivityEventCardMenuAction').mockImplementation(() => {});
    view.onInvitationDecision({ eventId: row.id, title: row.title, accept: true });
    view.onInvitationDecision({ eventId: row.id, title: row.title, accept: false });
    expect(approve).toHaveBeenCalledWith({ id: 'trip', title: 'Weekend', smartListKey: 'invitations:trip' });
    expect(reject).toHaveBeenCalledWith(approve.mock.calls[0][0]);
    view.onActivityEventCardMenuAction(row, { actionId: 'view' });
    expect(action).toHaveBeenCalledWith(row, { actionId: 'view' });
    view.onActivityMenuSelect({ id: 'ask-campaign' });
    expect(campaigns.ask).not.toHaveBeenCalled();
    campaigns.activityCampaign.set({ id: 'summer' });
    view.onActivityMenuSelect({ id: 'ask-campaign' });
    expect(campaigns.ask).toHaveBeenCalledWith({ id: 'summer' });
    view.onActivityMenuSelect({ id: 'unknown' });
    expect(action).toHaveBeenCalledOnce();
  });

  it('uses the supplied fallback outside event lists', async () => {
    const { view, open } = await activities();
    open('chats');
    const items = [{ id: 'rooms' }];
    expect(view.activitiesSmartListConfig.menuItems({ item: row, menu: { items } })).toBe(items);
    expect(view.activityEventMenuItems(null)).toEqual([]);
  });
});

describe('event publication in the active popup', () => {
  const row = { id: 'trip', smartListKey: 'hosting:trip', title: 'Weekend' };

  async function publication() {
    const current = await activities();
    const { view, open, events, dialogs } = current;
    open('events', 'drafts');
    const list = {
      clearHostedLoading: vi.fn(), removeVisibleItemByIdentity: vi.fn(), patchVisibleItem: vi.fn(),
      sourceItemSnapshot: vi.fn(() => ({ ...row, type: 'hosting', creatorUserId: 'alice', status: 'DR' })),
      sourceItemsSnapshot: vi.fn(() => [])
    };
    view.activitiesSmartList = list;
    const publishItem = vi.fn().mockResolvedValue({ changed: true });
    const unpublishItem = vi.fn().mockResolvedValue({ changed: true });
    const takeOverItem = vi.fn().mockResolvedValue(undefined);
    Object.assign(events, { publishItem, unpublishItem, takeOverItem });
    const confirm = (actionId: string) => {
      view.onActivityEventCardMenuAction(row, { actionId, action: { id: actionId, tone: 'accent' } });
      return dialogs.open.mock.lastCall![0].onConfirm;
    };
    return { ...current, list, publishItem, unpublishItem, takeOverItem, confirm };
  }

  it.each(['drafts', 'my-events'] as const)('removes a published event from a draft-only %s list', async scope => {
    const { store, confirm, publishItem, list, view } = await publication();
    store.setActivitiesEventScope(scope);
    store.setActivitiesHostingPublicationFilter('drafts');
    await confirm('publish')();
    expect(publishItem).toHaveBeenCalledWith('alice', 'trip');
    expect(list.removeVisibleItemByIdentity).toHaveBeenCalledWith('hosting:trip');
    expect(view.activeHostingIds.has('trip')).toBe(true);
    expect(store.activityEventSync()).toBeNull();
  });

  it('applies takeover and publication actions to their original key without a predicate retry', async () => {
    const { store, confirm, list } = await publication();
    store.setActivitiesEventScope('all');
    const patchVisibleItemByKey = vi.fn(() => false);
    Object.assign(list, { patchVisibleItemByKey });
    await confirm('takeOver')();
    expect(patchVisibleItemByKey).toHaveBeenCalledWith('hosting:trip', { status: 'A' });
    Object.assign(list, { sourceItemSnapshot: vi.fn() });
    await confirm('unpublish')();
    expect(patchVisibleItemByKey).toHaveBeenCalledWith('hosting:trip', expect.any(Function));
    expect(list.patchVisibleItem).not.toHaveBeenCalled();
  });

  it('keeps the pending card and counters intact when the server refuses takeover', async () => {
    const { store, confirm, takeOverItem, list, users, activity } = await publication();
    const patchCounters = vi.spyOn(activity, 'patchUserCounterDeltas');
    store.setActivitiesEventScope('pending');
    takeOverItem.mockRejectedValueOnce(new Error('Forbidden'));
    await expect(confirm('takeOver')()).rejects.toThrow('Forbidden');
    expect(list.removeVisibleItemByIdentity).not.toHaveBeenCalled();
    expect(list.patchVisibleItem).not.toHaveBeenCalled();
    expect(patchCounters).not.toHaveBeenCalled();
    expect(users.patchLocalUserActivityCounterDeltas).not.toHaveBeenCalled();
  });

  it('removes a takeover from pending and patches it in a normal list', async () => {
    const { store, confirm, takeOverItem, list, users, activity } = await publication();
    const patchCounters = vi.spyOn(activity, 'patchUserCounterDeltas');
    store.setActivitiesEventScope('pending');
    await confirm('takeOver')();
    expect(takeOverItem).toHaveBeenCalledWith('alice', 'trip');
    const delta = { event: { pending: -1 } };
    expect(patchCounters).toHaveBeenCalledWith('alice', delta, expect.anything());
    expect(users.patchLocalUserActivityCounterDeltas).toHaveBeenCalledWith('alice', delta);
    expect(list.removeVisibleItemByIdentity).toHaveBeenCalledWith('hosting:trip');
    expect(list.patchVisibleItem).not.toHaveBeenCalled();
    store.setActivitiesEventScope('all');
    await confirm('takeOver')();
    const [matches, patch] = list.patchVisibleItem.mock.calls[0];
    expect(matches(row)).toBe(true);
    expect(matches({ id: 'other' })).toBe(false);
    expect(patch).toEqual({ status: 'A' });
  });

  it.each(['publish', 'unpublish', 'takeOver'])('ignores a delayed %s after changing viewers', async action => {
    const { store, confirm, profile, list, view } = await publication();
    const pending = confirm(action)();
    profile.activeUserProfile.set({ ...alice, id: 'bob' });
    profile.activeUserId.set('bob');
    await pending;
    expect(store.activityEventSync()).toBeNull();
    expect(list.removeVisibleItemByIdentity).not.toHaveBeenCalled();
    expect(list.patchVisibleItem).not.toHaveBeenCalled();
    expect(view.activeHostingIds.size).toBe(0);
  });

  it.each(['publish', 'unpublish', 'takeOver'])('does not confirm %s as a different viewer', async action => {
    const { confirm, profile, publishItem, unpublishItem, takeOverItem } = await publication();
    const onConfirm = confirm(action);
    profile.activeUserProfile.set({ ...alice, id: 'bob' });
    profile.activeUserId.set('bob');
    await onConfirm();
    expect(publishItem).not.toHaveBeenCalled();
    expect(unpublishItem).not.toHaveBeenCalled();
    expect(takeOverItem).not.toHaveBeenCalled();
  });

  it('opens the current event in the calendar using one snapshot of its details', async () => {
    const { view, list, store, subevents } = await publication();
    const show = vi.fn();
    Object.assign(subevents, { openEventSubeventsListPopup: show });
    store.setActivitiesEventScope('my-events');
    store.setActivitiesView('week');
    const item = { ...row, dateIso: '2030-07-12T12:00:00Z', metaRows: ['Friday'], mediaEnd: { label: '2 / 4' } };
    view.onActivityRowClick({ item, sourceEvent: new Event('click') });
    expect(show).toHaveBeenCalledWith(expect.objectContaining({
      target: 'hosting', editorAction: 'manage', eventId: 'trip', timeframe: 'Friday',
      startAtIso: item.dateIso, endAtIso: item.dateIso, capacityTotal: 4, acceptedMembers: 2
    }));
    expect(list.sourceItemSnapshot).toHaveBeenCalledOnce();
  });
});

describe('support case confirmation', () => {
  const support = { ...chat, id: 'help', channelType: 'supportCase', supportCase: { status: 'pending' } };
  const context = { menu: 'activity-chat', sourceItem: support };
  const updated = { ...support, supportCase: { status: 'picked' } };
  async function admin() {
    const current = await activities();
    current.open('chats', undefined, undefined, { adminServiceOnly: true });
    const { list } = visibleChat(current.view, support);
    const remove = vi.fn();
    Object.assign(list, { removeVisibleItemByIdentity: remove });
    const submit = (id = 'supportPick') => {
      current.view.onActivityMenuSelect({ id, context });
      return current.dialogs.open.mock.lastCall![0];
    };
    return { ...current, submit, remove, list };
  }

  it.each([
    ['supportPick', 'pick', 'accent'], ['supportUnpick', 'unpick', 'neutral'],
    ['supportSolve', 'solve', 'accent'], ['supportBlock', 'block', 'danger'],
    ['supportReopen', 'reopen', 'accent']
  ])('confirms %s with its own text and tone', async (id, action, tone) => {
    const { submit, chats, list, remove } = await admin();
    const dialog = submit(id);
    expect(dialog).toMatchObject({
      title: `activities.support.case.confirm.${action}.title`, message: `activities.support.case.confirm.${action}.message`,
      confirmLabel: `activities.support.case.action.${action}`, busyConfirmLabel: `activities.support.case.action.${action}.busy`,
      confirmTone: tone, cancelLabel: 'cancel', failureMessage: 'activities.support.case.error.update'
    });
    expect(chats.updateSupportCase).not.toHaveBeenCalled();
    chats.updateSupportCase.mockResolvedValueOnce(updated);
    await dialog.onConfirm();
    expect(chats.updateSupportCase).toHaveBeenCalledWith(expect.objectContaining({ id: 'help' }), action);
    expect(list.patchConvertedVisibleItem).toHaveBeenCalledWith(expect.objectContaining(updated));
    expect(remove).not.toHaveBeenCalled();
    expect(list.itemsSnapshot).not.toHaveBeenCalled();
  });

  it('removes a converted contact from a pending case filter without deleting the former case key', async () => {
    const { view, select, remove, chats, submit, store } = await admin();
    select('support-case', 'pending');
    chats.updateSupportCase.mockResolvedValue({ ...chat, channelType: 'contact' });
    await submit().onConfirm();
    expect(remove).toHaveBeenCalledExactlyOnceWith('chats:contact:room');
    const pending = submit().onConfirm();
    store.setActivitiesView('month');
    expect(view.isCalendarLayoutView()).toBe(true);
    await pending;
    expect(remove).toHaveBeenCalledOnce();
  });

  it('moves a pending case to picked once and preserves totals on a filter change', async () => {
    const { submit, select, store, chats, activity, list, remove, view } = await admin();
    activity.signalUserChatCounterSnapshot('alice', 4, {
      supportCases: { all: 4, pending: 3, warned: 0, picked: 1, solved: 0, blocked: 0 }
    });
    const dialog = submit();
    select('support-case', 'pending');
    select('support-case', 'pending');
    expect(store.activitiesSupportCaseFilter()).toBe('pending');
    chats.updateSupportCase.mockResolvedValueOnce(updated);
    await dialog.onConfirm();
    expect(remove).toHaveBeenCalledWith('chats:supportCase:help');
    expect(list.patchConvertedVisibleItem).not.toHaveBeenCalled();
    expect(activity.getUserCounterOverrides('alice').chat?.supportCases).toMatchObject({ all: 4, pending: 2, picked: 2 });
    expect(view.supportCaseFilterCount('picked')).toBe(2);
    expect(view.supportCaseFilterCount('pending')).toBe(2);
  });

  it('does not send an action after switching viewers or exiting the admin inbox', async () => {
    const { submit, profile, chats, open, select, store } = await admin();
    const dialog = submit();
    profile.activeUserProfile.set({ ...alice, id: 'bob' });
    await dialog.onConfirm();
    profile.activeUserProfile.set(alice);
    open('chats');
    await dialog.onConfirm();
    select('support-case', 'picked');
    expect(store.activitiesSupportCaseFilter()).toBe('all');
    expect(chats.updateSupportCase).not.toHaveBeenCalled();
  });

  it('leaves the next viewer’s badges and rows untouched when a response arrives late', async () => {
    const { submit, chats, profile, activity, list, remove } = await admin();
    chats.updateSupportCase.mockResolvedValueOnce(updated);
    const request = submit().onConfirm();
    profile.activeUserProfile.set({ ...alice, id: 'bob' });
    await request;
    expect(chats.updateSupportCase).toHaveBeenCalledOnce();
    expect(list.patchConvertedVisibleItem).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
    expect(activity.getUserCounterOverrides('bob').chat).toBeUndefined();
  });

  it('ignores unrelated menus and failed confirmations without editing any case', async () => {
    const { view, submit, dialogs, open, chats, list } = await admin();
    view.onActivityMenuSelect({ id: 'supportPick', context: { ...context, sourceItem: chat } });
    view.onActivityMenuSelect({ id: 'other', context });
    expect(dialogs.open).not.toHaveBeenCalled();
    chats.updateSupportCase.mockResolvedValueOnce(null);
    await expect(submit().onConfirm()).rejects.toThrow('could not be updated');
    expect(list.patchConvertedVisibleItem).not.toHaveBeenCalled();
    open('chats');
    view.onActivityMenuSelect({ id: 'supportPick', context });
    expect(dialogs.open).toHaveBeenCalledOnce();
  });
});

describe('SmartList rating integration', () => {
  const vote = { id: 'one', mode: 'individual', userId: 'bob', direction: 'given', scoreGiven: 6, scoreReceived: 0,
    happenedAt: '2026-03-01T10:00:00Z', eventName: 'Hike' };

  it('keeps a visible editor above the pagination controls and clears it on a list scroll', async () => {
    const { view, open, action } = await activities();
    open('rates');
    const rates = view.activitiesRates;
    const scroll = document.createElement('section');
    const card = document.createElement('button');
    card.dataset['activityRateRowId'] = vote.id;
    scroll.append(card);
    vi.spyOn(scroll, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 380, 660));
    const paginationMenuHeightPx = vi.fn(() => undefined);
    const isPaginationMenuTarget = vi.fn(() => false).mockReturnValueOnce(true);
    view.activitiesSmartList = { scrollElement: () => scroll, paginationMenuHeightPx, isPaginationMenuTarget,
      clearHostedLoading: vi.fn(), cursorItem: () => null };
    const click = new Event('click');
    card.dispatchEvent(click);
    rates.openEditor(vote, click);
    await new Promise<void>(resolve => view.runAfterActivitiesNextPaint(resolve));
    expect(paginationMenuHeightPx).toHaveBeenCalledOnce();
    rates.closeEditorFromUserScroll(click);
    expect(rates.isEditorOpen()).toBe(true);
    rates.closeEditorFromUserScroll(new Event('scroll'));
    expect(rates.isEditorOpen()).toBe(false);
    view.activitiesSmartList = undefined;
    expect(view.activitiesRateTemplateContext.isFullscreenPaginationAnimating()).toBe(false);
    rates.closeEditorFromUserScroll();
    action('rates-fullscreen-toggle');
    expect(rates.currentFullscreenRow()).toBeNull();
  });

  it('allows the queued editor paint to finish when the list is detached without animation frames', async () => {
    const { view, open } = await activities();
    open('rates');
    vi.stubGlobal('requestAnimationFrame', undefined);
    try {
      view.activitiesRates.openEditor(vote);
      await new Promise<void>(resolve => view.runAfterActivitiesNextPaint(resolve));
      expect(view.activitiesRates.isEditorOpen()).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('gives a rating a one-minute calendar range and ignores undated entries', async () => {
    const { open, view } = await activities();
    open('rates');
    const { resolveDateRange } = view.activitiesSmartListConfig.calendar;
    expect(resolveDateRange({})).toBeNull();
    expect(resolveDateRange({ dateIso: 'invalid' })).toBeNull();
    const range = resolveDateRange({ dateIso: vote.happenedAt });
    expect(range.start.toISOString()).toBe('2026-03-01T10:00:00.000Z');
    expect(range.end.getTime() - range.start.getTime()).toBe(60000);
    view.onActivitiesSmartListStateChange({ initialLoading: false, scrollable: true, stickyLabel: '' });
    expect(view.activitiesInitialLoadPending).toBe(false);
  });

  it('keeps the original profile and photos when rating a card after a different page loaded', async () => {
    const { open, view } = await activities();
    open('rates');
    const converter = view.activitiesSmartListConfig.converter;
    const query = view.activitiesSmartListQuery();
    const bob = { ...alice, id: vote.userId, name: 'Bob', images: ['bob.jpg'] };
    const [original] = converter.convertList([vote], { ...query, context: { rateUsers: [bob] } });
    const later = { ...query, context: { rateUsers: [alice] } };
    converter.convertList([{ ...vote, id: 'later', userId: 'alice' }], later);
    let visible = original;
    view.activitiesSmartList = {
      clearHostedLoading: vi.fn(),
      visibleItemByKey: (key: string) => key === 'rates:one' ? visible : undefined,
      patchConvertedVisibleItem: (item: unknown) => { visible = converter.convert(item, later); }
    };
    view.syncVisibleRateItem({ ...vote, scoreGiven: 8 });
    expect(visible.scoreGiven).toBe(8);
    expect(visible.title).toBe('Bob');
    expect(visible.singleImageUrls).toEqual(original.singleImageUrls);
    expect(visible.singleImageUrls[0]).toBe('bob.jpg');
    expect(visible.availableUsers).toBe(original.availableUsers);
    const [refreshed] = converter.convertList([vote], { ...query, context: { rateUsers: [{ ...bob, images: ['new.jpg'] }] } });
    expect(refreshed.singleImageUrls[0]).toBe('new.jpg');
  });

  it('routes a rating selection to the current row through the card menu', async () => {
    const { open, view, rates, campaigns } = await activities();
    open('rates');
    const row = view.activitiesSmartListConfig.converter.convert(vote, view.activitiesSmartListQuery());
    const list = { visibleItemByKey: vi.fn(() => row), patchConvertedVisibleItem: vi.fn() };
    view.activitiesSmartList = list;
    rates.peekRateItem.mockReturnValue(vote);
    const item = view.activitiesRateTemplateContext.getActivityRateMenuItems(row)[0];
    view.onActivityMenuSelect({ id: 'rating', value: 8, context: item.context, item, sourceEvent: new Event('click') });
    expect(rates.recordActivityRate).toHaveBeenCalledExactlyOnceWith('alice', vote, 8, 'given', undefined);
    campaigns.activityCampaign.set({ id: 'spring', ownerUserId: 'bob' });
    rates.peekRateItem.mockReturnValue({ ...vote, scoreGiven: null });
    expect(view.activitiesRateTemplateContext.getActivityRateMenuItems(row)).toHaveLength(1);
    view.activitiesSmartList = undefined;
    view.syncVisibleRateItem(vote);
    expect(list.patchConvertedVisibleItem).toHaveBeenCalledOnce();
  });

  it('keeps keyed rows, fullscreen selection and campaign actions in sync', async () => {
    const { view, open, rates, campaigns, action, store, work } = await activities();
    work.set(true);
    campaigns.activityCampaign.set({ id: 'spring', ownerUserId: 'bob', title: 'Spring' });
    open('rates', undefined, 'individual-given');
    const config = view.activitiesSmartListConfig;
    const context = view.activitiesRateTemplateContext;
    const query = view.activitiesSmartListQuery();
    const row = config.converter.convert(vote, query);
    expect(config.converter.convertList([vote], { ...query, context: { rateUsers: [] } })).toEqual([row]);
    expect(config.trackBy(0, row)).toBe('rates:one');
    expect(view.activityRowIdentity({ id: 'one' })).toBe('rates:one');
    const list = {
      visibleItemByKey: vi.fn(() => row), cursorItem: vi.fn(() => row), clearHostedLoading: vi.fn(),
      isFullscreenPaginationAnimating: vi.fn(() => false), patchConvertedVisibleItem: vi.fn(), removeVisibleItemByIdentity: vi.fn()
    };
    view.activitiesSmartList = list;
    rates.peekRateItem.mockReturnValue(vote);
    expect(context.getActiveUserGender()).toBe('woman');
    expect(context.isFullscreenPaginationAnimating()).toBe(false);
    expect(context.getActivityRateMenuItems(row).map((item: any) => item.id)).toEqual(['rating', 'ask-campaign']);
    expect(rates.peekRateItem).toHaveBeenLastCalledWith('alice', vote.id, 'spring', undefined);
    for (const other of [null, { ...vote, scoreGiven: 0 }, { ...vote, userId: 'someone' }]) {
      rates.peekRateItem.mockReturnValueOnce(other);
      expect(context.getActivityRateMenuItems(row)).toHaveLength(1);
    }
    campaigns.activityCampaign.set({ id: 'spring', ownerUserId: 'alice', title: 'Spring' });
    expect(context.getActivityRateMenuItems(row)).toHaveLength(1);
    const pagination = config.pagination;
    expect(pagination.mode()).toBe('rating-stars');
    expect(pagination.retainFullscreen()).toBe(true);
    expect(pagination.ratingBarConfig(null)).toBeNull();
    expect(view.activitiesSmartListPresentation()).toBe('list');
    const revision = view.rateRevision(row);
    action('rates-fullscreen-toggle');
    expect(view.activitiesSmartListPresentation()).toBe('fullscreen');
    expect(view.rateRevision(row)).not.toBe(revision);
    expect(pagination.ratingBarValue()).toBe(6);
    expect(pagination.ratingBarConfig(row)).toMatchObject({ subjectKey: 'one', dock: { enabled: false } });
    const change = { initialLoading: true, scrollable: false, stickyLabel: 'March' };
    view.onActivitiesSmartListStateChange(change);
    view.onActivitiesSmartListStateChange(change);
    expect(store.activitiesStickyValue()).toBe('March');
    expect(store.activitiesSelectedRateId()).toBe('one');
    rates.peekRateItem.mockReturnValueOnce(vote).mockReturnValueOnce({ ...vote, scoreGiven: 9 });
    pagination.onRatingSelect(row, 9);
    expect(rates.recordActivityRate).toHaveBeenCalledWith('alice', vote, 9, 'given', undefined);
    expect(list.patchConvertedVisibleItem).toHaveBeenCalledWith({ ...vote, scoreGiven: 9 });
    view.syncVisibleRateItem({ ...vote, mode: 'pair' });
    expect(list.removeVisibleItemByIdentity).toHaveBeenCalledWith('rates:one');
    expect(config.calendarVariant()).toBe('counter');
    action('rates-fullscreen-toggle');
    expect(store.activitiesSelectedRateId()).toBe('one');
  });

  it('uses the active layout for calendar, chat and list controls', async () => {
    const { view, open, select, runtime } = await activities();
    open('chats');
    const config = view.activitiesSmartListConfig;
    expect(config.snapMode()).toBe('none');
    expect(config.desktopColumns()).toBe(1);
    expect(config.calendarVariant()).toBe('default');
    expect(config.pagination.mode()).toBe('scroll');
    expect(config.headerProgress.state()).toBe('active');
    runtime.isDataSourceAvailable.set(false);
    expect(config.headerProgress.state()).toBe('inactive');
    expect(config.trackBy(0, chat)).toBe('room');
    const row = config.converter.convert(chat, {});
    expect(config.converter.convertList([chat], {})).toEqual([row]);
    expect(config.calendar.badgeColors.resolveKey(row)).toBeNull();
    expect(view.activityRowIdentity(chat)).toBe('chats:room');
    expect(row.unread).toBe(2);
    expect(view.activityRowIdentity(row)).toBe(row.smartListKey);
    expect(config.lookupKey(row)).toBe('room');
    select('primary', 'rates');
    expect(config.snapMode()).toBe('mandatory');
    expect(config.desktopColumns()).toBe(3);
    const item = config.converter.convertList([vote], {})[0];
    expect(config.lookupKey(item)).toBeUndefined();
    expect(config.calendar.badgeLabel(item)).toBe(item.title);
    expect(config.calendar.badgeToneClass(item)).toBe(view.calendarBadgeToneClass(item));
    expect(config.groupBy(item)).toBeDefined();
    select('view', 'week');
    expect(config.pagination.mode()).toBe('scroll');
    expect(config.pagination.retainFullscreen()).toBe(false);
  });

  it('uses the same counter snapshot for the trigger and all eight event filters until the viewer changes', async () => {
    const { view, activity, profile, open } = await activities();
    const read = vi.spyOn(activity, 'getUserCounterOverrides');
    open('events');
    const before = read.mock.calls.length;
    expect(view.activitiesEventScopeMenuItems()).toHaveLength(8);
    view.activitiesEventScopeMenuTrigger();
    expect(read.mock.calls.length - before).toBeLessThanOrEqual(1);
    activity.patchUserCounterOverrides('alice', { events: 99 });
    read.mockClear();
    expect(view.activitiesEventScopeCount('active-events')).toBe(99);
    view.activitiesEventScopeMenuItems();
    view.activitiesEventScopeMenuTrigger();
    expect(read).toHaveBeenCalledExactlyOnceWith('alice');
    profile.activeUserProfile.set({ ...alice, id: 'bob' });
    expect(view.activitiesEventScopeCount('active-events')).toBe(6);
    profile.activeUserProfile.set(null);
    expect(view.activitiesEventScopeCount('active-events')).toBe(0);
    expect(view.activitiesChatContextFilterCount('contacts')).toBe(0);
    open('chats');
    expect(view.activitiesChatContextFilterCount('all')).toBe(0);
  });

  it('renders the chat group label and clears the previous row when a virtual card is recycled', () => {
    const fixture = TestBed.createComponent(ActivitiesChatTemplateComponent);
    fixture.componentRef.setInput('row', { id: 'room', title: 'Weekend' });
    fixture.componentRef.setInput('groupLabel', 'Today');
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Weekend');
    expect(fixture.nativeElement.querySelector('single-row')).toBeTruthy();
    fixture.componentRef.setInput('row', null);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('single-row')).toBeNull();
  });

  it('delegates menu placement for read, unread and pending channels to SingleRow', () => {
    const fixture = TestBed.createComponent(ActivitiesChatTemplateComponent);
    const row = { id: 'qualifiers', title: 'Alex Turner', subtitle: 'A very long channel title '.repeat(8), menuActions: ['inviteMembers'] };
    for (const [extra, hasBadge] of [
      [{ unread: 2 }, true], [{ unread: 0 }, false],
      [{ badges: [{ position: 'top-right', label: 'Pending' }] }, true], [{}, false]
    ] as const) {
      fixture.componentRef.setInput('row', { ...row, ...extra });
      fixture.detectChanges();
      const card = fixture.nativeElement.querySelector('.ui-single-row');
      expect(card.classList.contains('ui-single-row--with-top-right')).toBe(hasBadge);
      expect(card.classList.contains('ui-single-row--with-menu-actions')).toBe(true);
      expect(card.querySelector('.ui-single-row__menu-trigger')).toBeTruthy();
    }
  });

  it('opens the selected chat with a copy of the header and ignores invalid sources', async () => {
    const { view, open, store } = await activities();
    open('chats');
    const show = vi.spyOn(store, 'openEventChat').mockImplementation(() => {});
    const click = (sourceItem: unknown) => view.onActivityRowClick({ item: { id: 'room' }, sourceItem });
    click(undefined);
    click('room');
    click({ id: 'room' });
    expect(show).not.toHaveBeenCalled();
    click(chat);
    expect(show).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ chatId: 'room', ownerId: 'trip' }),
      expect.objectContaining({ chatId: 'room', title: 'Weekend', memberIds: ['alice', 'bob'] }));
    expect(show.mock.calls[0][1].memberIds).not.toBe(chat.memberIds);
    expect(view.activitiesSmartListConfig.containerClass()).toMatchObject({ 'experience-card-list': true });
    expect(view.activitiesSmartListConfig.pagination.ratingBarConfig(null)).toBeNull();
    expect(view.activitiesSmartListConfig.emptyStickyLabel()).toBe('no.items');
  });

  it('sends a calendar selection to view, a list selection to the row handler and a rating to the editor', async () => {
    const { view, open, store, work, profileStore, campaigns } = await activities();
    open('events');
    const row = { id: 'trip' };
    const sourceEvent = new Event('click');
    const click = () => view.onActivityRowClick({ item: row, sourceEvent });
    const details = vi.spyOn(view.activitiesEvents, 'runActivityItemViewAction').mockImplementation(() => {});
    const edit = vi.spyOn(view.activitiesEvents, 'onActivityRowClick').mockImplementation(() => {});
    const rate = vi.spyOn(view.activitiesRates, 'openEditor').mockImplementation(() => {});
    click();
    expect(edit).toHaveBeenCalledWith(row, sourceEvent);
    store.setActivitiesView('month');
    click();
    store.setActivitiesView('week');
    click();
    expect(details).toHaveBeenCalledTimes(2);
    store.setActivitiesPrimaryFilter('rates');
    click();
    expect(rate).toHaveBeenCalledWith(row, sourceEvent);
    const person = { userId: 'bob' };
    view.openProfileView(person);
    expect(profileStore.openProfileView).toHaveBeenCalledWith(person);
    work.set(true);
    view.openProfileView(person);
    expect(campaigns.openHistory).toHaveBeenCalledWith(person);
    expect(profileStore.openProfileView).toHaveBeenCalledOnce();
    expect(view.rateRevision(null)).toEqual(expect.any(String));
    expect(view.rateRevision(row)).toEqual(expect.any(String));
  });

  it('updates popup captions, desktop and mobile controls, then closes the active view from its host', async () => {
    const { view, open, store, fixture, guide } = await activities();
    open('events', 'trash');
    expect(view.popupModel().title).toBe('activities');
    expect(view.activitiesEmptyLabel).toBe('list.trash.empty.description');
    store.setActivitiesEventScope('all');
    expect(view.activitiesEmptyLabel).toBe('activity.events.empty.description');
    window.dispatchEvent(new Event('resize'));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    expect(store.activitiesOpen()).toBe(false);
    expect(guide.registerContext.mock.results[0].value).toHaveBeenCalledOnce();
  });

  it('handles unknown popup controls without starting navigation and allows explicitly selected quick actions', async () => {
    const { view, action, open, select, menu } = await activities();
    open('chats');
    view.popupModel().onMenuSelect({ itemSelect: {} });
    action('unknown');
    select('unknown', 'create');
    expect(menu.requestActivitiesNavigation).not.toHaveBeenCalled();
    action('event-explore');
    expect(menu.requestActivitiesNavigation).toHaveBeenCalledWith({ type: 'eventExplore' });
    view.requestOpenEventEditor();
    expect(menu.requestActivitiesNavigation).toHaveBeenCalledWith({ type: 'eventEditorCreate', target: 'events' });
    view.selectActivitiesChatContextFilter('campaign');
    view.setActivitiesView(view.activitiesView());
    select('primary', 'assets');
    expect(menu.openNavigatorAssetRequest).toHaveBeenCalledOnce();
  });
});
