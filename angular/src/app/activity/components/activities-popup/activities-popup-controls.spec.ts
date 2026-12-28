import { signal } from '@angular/core';
import { ComponentFixtureAutoDetect, TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ContactChatAccessStore } from '../../../shared/ui/context/stores/chat/contact-chat-access.store';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { DialogStore, UiPollCoordinator } from '@fssrepository/myscoutee-components';
import { CampaignsStore } from '../../../shared/ui/context/stores/activity/campaigns.store';
import { GroupWorkspaceContextService } from '../../../shared/core/base/services/groups/group-workspace-context.service';
import { ActivityInvitePopupStore } from '../../../shared/ui/context/stores/activity/activity-invite-popup.store';
import { FollowingStore } from '../../../shared/ui/context/stores/activity/following.store';
import { ActivitiesPopupStore } from '../../../shared/ui/context/stores/activity/activities-popup.store';
import { EventEditorPopupStore } from '../../../shared/ui/context/stores/event/event-editor-popup.store';
import { AssetStore } from '../../../shared/ui/context/stores/asset/asset.store';
import { EventCheckoutDraftStore } from '../../../shared/ui/context/stores/event/event-checkout-draft.store';
import { EventCheckoutDialogStore } from '../../../shared/ui/context/stores/event/event-checkout-dialog.store';
import { WorkspaceProfileStore } from '../../../shared/ui/context/stores/profile/workspace-profile.store';
import { POPUP_ADAPTERS } from '../../../shared/ui/context/popup-adapter-loaders';
import { ActivitiesService, ActivityInviteCandidatesService, ActivityMembersService, ActivityResourcesService, EventChatsService, EventsService, RatesService, WorkspaceUsersService } from '../../../shared/core';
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

async function activities() {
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
  const guide = { registerContext: vi.fn((_context: string) => unregister) };
  const api = { loadActivityChats: vi.fn(), loadActivityRates: vi.fn() };
  const events = { loadActivityEvents: vi.fn(), peekKnownItemById: vi.fn(), peekKnownRecordById: vi.fn(), unwatchEvent: vi.fn() };
  const rates = { peekRateItemsByUser: vi.fn(() => []), recordActivityRate: vi.fn() };
  const chats = { addContactChatMembers: vi.fn(), updateSupportCase: vi.fn() };
  const users = { peekCachedUserById: vi.fn(), patchLocalUserActivityCounterDeltas: vi.fn() };
  const assets = { assetListRevision: signal(0), assetCards: signal([]) };
  const invites = { openActivityInvitePopup: vi.fn() };
  const members = { inviteEventMembers: vi.fn() };
  const candidates = { applyInvites: vi.fn() };
  const menu = { requestActivitiesNavigation: vi.fn(), openNavigatorAssetRequest: vi.fn() };
  const poll = { register: vi.fn() };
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
    { provide: UiPollCoordinator, useValue: poll },
    { provide: I18nService, useValue: { revision: signal(0), translate: (key: string) => key,
      translateParams: (key: string) => key } },
    { provide: FollowingStore, useValue: { state: signal({ organizerIds: [] }), change: vi.fn() } },
    { provide: ActivityInviteCandidatesService, useValue: candidates },
    { provide: ActivityMembersService, useValue: members },
    { provide: ActivityResourcesService, useValue: {} }
  ] });
  TestBed.overrideComponent(ActivitiesPopupComponent, { set: { imports: [], template: '' } });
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
    invites, members, candidates, menu, poll, adapters };
}

afterEach(() => {
  TestBed.resetTestingModule();
  vi.restoreAllMocks();
});

describe('activities popup lifecycle', () => {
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
    const escape = () => view.onEscapePressed(new KeyboardEvent('keydown'));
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
  it('combines profile and realtime event counts and normalizes unusable values', async () => {
    const { open, view, activity, profile } = await activities();
    open('events');
    expect(view.activitiesToolbarEventScopeCounts()).toEqual({
      all: 12, 'active-events': 6, pending: 2, invitations: 3, 'my-events': 4, drafts: 1, watchlist: 7, trash: 0
    });
    activity.patchUserCounterOverrides('alice', { events: 0, hosting: 9 });
    expect(view.eventsBadge).toBe(0);
    expect(view.hostingBadge).toBe(9);
    expect(view.gameBadge).toBe(5);
    profile.activeUserProfile.set({ ...alice, activities: { ...alice.activities, game: -5, invitations: Infinity } });
    expect(view.gameBadge).toBe(0);
    expect(view.invitationsBadge).toBe(0);
    profile.activeUserProfile.set(null);
    expect(view.activeUser).toMatchObject({ name: 'Demo User', id: 'alice' });
    expect(view.hostingBadge).toBe(0);
    expect(view.draftsBadge).toBe(0);
  });

  it('narrows the chat query to Lite contexts and resets a hidden selection', async () => {
    const { profile, open, store, view, fixture } = await activities();
    open('chats');
    expect(view.chatBadge).toBe(8);
    expect(view.activitiesToolbarChatContextCounts()).toMatchObject({ all: 8, event: 3, contacts: 3 });
    store.setActivitiesChatContextFilter('event');
    expect(view.chatPageContextFilter()).toBe('event');
    profile.liteChatContexts.set(['contacts', 'service']);
    profile.liteChatCount.set(5);
    fixture.detectChanges();
    expect(store.activitiesChatContextFilter()).toBe('all');
    expect(view.chatPageContextFilter()).toEqual(['contacts', 'service']);
    expect(view.chatBadge).toBe(5);
    expect(view.activitiesToolbarChatContextCounts().all).toBe(5);
    expect(view.activitiesChatContextFilterCount('event')).toBe(0);
  });

  it('restricts admin service mode to the case filters', async () => {
    const { open, store, view } = await activities();
    const model = open('rates', undefined, undefined, false, { adminServiceOnly: true });
    expect(store.activitiesPrimaryFilter()).toBe('chats');
    expect(view.chatPageContextFilter()).toBe('service');
    expect(model.headerControls).toContainEqual(expect.objectContaining({ id: 'support-case' }));
    expect(model.headerControls).not.toContainEqual(expect.objectContaining({ id: 'contacts' }));
    expect(model.toolbarControls).not.toContainEqual(expect.objectContaining({ id: 'request-chat' }));
  });
});

describe('activities menu navigation', () => {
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

  it('updates the rate menu and resets the selected editor on social mode changes', async () => {
    const { open, select, store, view } = await activities();
    open('rates');
    const model = view.activitiesRateMenuModel();
    expect(model.groups.length).toBeGreaterThan(1);
    expect(model.headerActions[0].checked()).toBe(false);
    const option = model.groups[1].items[0].context.value;
    select('rate', option);
    select('rate', option);
    expect(store.activitiesRateFilter()).toBe(option);
    store.setActivitiesSelectedRateId('abc');
    select('rate-social', 'all');
    expect(model.headerActions[0].checked()).toBe(true);
    expect(store.activitiesSelectedRateId()).toBeNull();
  });

  it.each(['work', 'lite'])('hides pair ratings and the social action in %s mode', async mode => {
    const { open, profile, work, view } = await activities();
    work.set(mode === 'work');
    profile.datingLite.set(mode === 'lite');
    open('rates', undefined, 'pair-given', true);
    expect(view.activitiesRateFilter()).toBe('individual-given');
    expect(view.activitiesRateMenuModel().groups).toHaveLength(1);
    expect(view.activitiesRateMenuModel().headerActions).toEqual([]);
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
    itemsSnapshot: vi.fn(() => [row]), sourceItemSnapshot: vi.fn(() => source), patchConvertedVisibleItem: vi.fn(),
    patchVisibleItem: vi.fn(), upsertConvertedVisibleItem: vi.fn(), refreshVisibleItems: vi.fn().mockResolvedValue(true),
    clearHostedLoading: vi.fn(), replaceVisibleItems: vi.fn()
  };
  view.activitiesSmartList = list;
  return { row, list };
}

describe('chat list synchronization', () => {
  it('updates the stored source and unread counters without mutating the original record', async () => {
    const { open, store, view, profile } = await activities();
    open('chats');
    const { row, list } = visibleChat(view);
    store.emitEventChatRowPatch({ chatId: 'room', channelType: 'mainEvent', unread: 0, unreadDelta: -2,
      lastMessage: 'Welcome', lastSenderId: ' alice ', dateIso: '2030-07-12T11:00:00Z', ownerStatus: 'DR', headerRevision: 3 });
    view.applyEventChatRowPatch(store.eventChatRowPatch());
    expect(list.sourceItemSnapshot).toHaveBeenCalledWith('chats:room');
    const [updated, options] = list.patchConvertedVisibleItem.mock.calls[0];
    expect(updated).toMatchObject({ unread: 0, lastMessage: 'Welcome', lastSenderId: 'alice', ownerStatus: 'DR', revision: 3 });
    expect(options.predicate(row)).toBe(true);
    expect(options.predicate({ ...row, id: 'other' })).toBe(false);
    expect(chat.unread).toBe(2);
    expect(view.chatBadge).toBe(6);
    expect(profile.patchUserActivityCounters).toHaveBeenCalledWith('alice', expect.objectContaining({
      chats: 6, chat: expect.objectContaining({ all: 6, event: 1, contacts: 3 })
    }));
  });

  it('updates a projected row by owner and channel and preserves unrelated badges', async () => {
    const { view, open, users } = await activities();
    open('chats');
    const { row, list } = visibleChat(view, null);
    view.applyEventChatRowPatch({ ownerId: 'trip', channelType: 'mainEvent', lastMessage: ' Hi ', lastSenderId: 'alice',
      unread: 3, ownerStatus: 'DR', headerRevision: 0, dateIso: chat.dateIso });
    const [match, patch] = list.patchVisibleItem.mock.calls[0];
    expect(match(row)).toBe(true);
    expect(match({ ...row, status: 'contact' })).toBe(false);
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
      expect(view.pendingBadge).toBe(state === 'current' ? 14 : 2);
      expect(adapters.prepare).toHaveBeenCalledOnce();
      if (state === 'current') {
        expect(list.convertItems).toHaveBeenCalledWith([{ id: 'trip' }]);
        expect(result).toEqual({ items: [{ id: 'trip' }], total: 14, nextCursor: null });
      }
    }
  );

  it('keeps the first page rate counters for later pages of the same campaign', async () => {
    const { view, open, campaigns, api, store } = await activities();
    campaigns.activityCampaign.set({ id: 'weekend', title: 'Weekend' });
    open('rates');
    const list = listFor(view);
    const rateCounters = { regular: { 'individual-given': 3 }, social: { 'individual-given': 2, 'pair-given': 5 } };
    api.loadActivityRates.mockResolvedValueOnce({ items: ['row'], total: 3, nextCursor: 'next',
      context: { rateCounters, users: [alice], gameCounter: 7 } });
    const query = view.activitiesSmartListQuery();
    const first = await view.loadActivitiesSmartListPage({ ...query, page: 0 });
    expect(list.convertItems).toHaveBeenCalledWith(['row'], { rateUsers: [alice] });
    expect(view.rateFilterCount('individual-given')).toBe(3);
    expect(view.gameBadge).toBe(7);
    expect(view.activitiesRateMenuModel().headerActions[0].counter()).toBe(7);
    api.loadActivityRates.mockResolvedValueOnce({ items: [], total: 3 });
    await view.loadActivitiesSmartListPage({ ...query, page: 1, cursor: first.nextCursor });
    store.setActivitiesRateSocialBadgeEnabledForGroup('individual', true);
    expect(view.activitiesToolbarRateFilterCounts()['individual-given']).toBe(2);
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
      sourceItemsSnapshot: vi.fn(() => []), patchVisibleItem: vi.fn(), patchConvertedVisibleItem: vi.fn(),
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
      sourceItemSnapshot: vi.fn(() => trip), sourceItemsSnapshot: vi.fn(() => [trip]), patchConvertedVisibleItem: vi.fn()
    };
    view.activitiesSmartList = list;
    return list;
  }

  it('updates the visible source once and keeps dates, capacities and membership caches consistent', async () => {
    const { view, open, events } = await activities();
    open('events');
    const list = liveList(view);
    events.peekKnownItemById.mockReturnValue(trip);
    const updates = { ...trip, acceptedMembers: 4, pendingMembers: 0, capacityTotal: 3 };
    view.applyActivityEventSync(updates);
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

  it('uses the visible source for organizer actions, and confirms a follow before applying it', async () => {
    const { view, open, dialogs } = await activities();
    open('events');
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
