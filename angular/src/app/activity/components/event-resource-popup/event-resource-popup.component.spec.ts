import { signal } from '@angular/core';
import { ComponentFixtureAutoDetect, TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { DialogStore } from '@fssrepository/myscoutee-components';
import { ActivityInvitePopupStore } from '../../../shared/ui/context/stores/activity/activity-invite-popup.store';
import { ActivityResourcesService } from '../../../shared/core/base/services/events/activity-resources.service';
import { EventChatsService } from '../../../shared/core/base/services/chat/event-chats.service';
import { AssetsService as SharedAssetsService } from '../../../shared/core/base/services/assets/assets.service';
import { EventsService } from '../../../shared/core/base/services/events/events.service';
import { WorkspaceDeploymentConfigurationService } from '../../../shared/core/base/services/platform/workspace-deployment-configuration.service';
import { PaymentAuthorizationService } from '../../../shared/core/base/services/payments/payment-authorization.service';
import { WorkspaceUsersService } from '../../../shared/core/base/services/accounts/workspace-users.service';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import { AssetStore } from '../../../shared/ui/context/stores/asset/asset.store';
import { AssetPopupStore } from '../../../shared/ui/context/stores/asset/asset-popup.store';
import { WorkspaceProfileStore } from '../../../shared/ui/context/stores/profile/workspace-profile.store';
import { ActivitiesPopupStore } from '../../../shared/ui/context/stores/activity/activities-popup.store';
import { ActivityStore } from '../../../shared/ui/context/stores/activity/activity.store';
import { SubEventResourcePopupStore } from '../../../shared/ui/context/stores/event/sub-event-resource-popup.store';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';
import { MemberMenuStore } from '../../../shared/ui/context/stores/app/member-menu.store';
import { POPUP_ADAPTERS } from '../../../shared/ui/context/popup-adapter-loaders';
import { EventResourcePopupComponent } from './event-resource-popup.component';

const start = '2030-07-12T12:00:00';
const end = '2030-07-12T14:00:00';
const subEvent = { id: 'hike', name: 'Hiking', startAt: start, endAt: end };
const alice = { id: 'alice', name: 'Alice', initials: 'A', gender: 'woman' };
const bob = { id: 'bob', name: 'Bob', initials: 'B', gender: 'man' };

function asset(overrides: object = {}) {
  return {
    id: 'car', title: 'Van', subtitle: 'Blue', type: 'Transport', ownerUserId: 'bob',
    capacityTotal: 4, quantity: 2, city: 'Paris', imageUrl: '', description: 'Seats', routes: ['A', 'B'],
    requests: [], policies: [], ...overrides
  };
}

function request(overrides: object = {}) {
  return {
    id: 'booking', requestKind: 'borrow', status: 'accepted', userId: 'alice', name: 'Alice',
    requestedAtIso: start, booking: { eventId: 'trip', subEventId: 'hike', startAtIso: start, endAtIso: end, quantity: 1 },
    ...overrides
  };
}

function state(card = asset(), settings: object = {}, overrides: object = {}) {
  return {
    ownerId: 'trip', subEventId: 'hike', assetOwnerUserId: 'alice',
    assetAssignmentIds: { [card.type]: [card.id] },
    assetSettingsByType: { [card.type]: { [card.id]: { capacityMin: 1, capacityMax: 4, quantity: 1,
      addedByUserId: 'bob', routes: ['A', 'B'], routeEnabled: true, ...settings } } },
    fallbackAssetCardsByType: { [card.type]: [card] }, supplyContributionEntriesByAssetId: {}, ...overrides
  };
}

function popup() {
  const owner = signal('alice');
  const cards = signal<ReturnType<typeof asset>[]>([]);
  const checkout = signal<any>(null);
  const assets = {
    deletedAssetEvent: signal<{ cardId: string } | null>(null), activeOwnerUserIdRef: owner,
    setActiveOwnerUserId: vi.fn(owner.set), assetCards: cards, applyAssetCards: vi.fn(cards.set),
    closeAssetPopup: vi.fn(), openAssetPopup: vi.fn(), openAssetEditorEdit: vi.fn(options => {
      checkout.set(options.checkout ?? null);
      return 3;
    }),
    isCurrentAssetEditorLoad: vi.fn().mockReturnValue(true), applyAssetEditorForm: vi.fn(),
    assetFormLoadGeneration: signal(0), assetFormCheckout: checkout, setAssetEditorCheckoutPending: vi.fn(),
    setAssetEditorCheckoutState: vi.fn(checkout.set), setAssetEditorLoading: vi.fn(), setAssetEditorRuntimeAssignmentState: vi.fn(), closeAssetEditor: vi.fn(() => checkout.set(null))
  };
  const editor = { basketVisibleRef: signal(false), primaryVisibleRef: signal(false), stackedVisibleRef: signal(false),
    ensureAssetPopupLoaded: vi.fn(), resetTicketState: vi.fn() };
  const catalog = {
    peekOwnedAssetsByUser: vi.fn(() => cards()), queryOwnedAssetsByUser: vi.fn(async () => cards()),
    loadOwnedAssetDetailById: vi.fn().mockResolvedValue(null), saveOwnedAsset: vi.fn(), applyMemberStatusChange: vi.fn()
  };
  const resources = {
    querySubEventResourceScope: vi.fn().mockResolvedValue(null),
    replaceSubEventResourceState: vi.fn(), removeSubEventResourceAssignment: vi.fn()
  };
  const events = { peekKnownRecordById: vi.fn(), loadCheckoutPaymentAudit: vi.fn(),
    saveCheckoutBasket: vi.fn(), authorizeCheckout: vi.fn(), updateCheckoutBasketState: vi.fn() };
  const payment = { openProviderWindow: vi.fn(), completeCustomerAction: vi.fn(), closeProviderWindow: vi.fn() };
  const provider = { paymentProviderId: signal('stripe') };
  const navigation = signal<object | null>(null);
  const menu = { activitiesNavigationRequest: navigation, clearActivitiesNavigationRequest: () => navigation.set(null),
    requestActivitiesNavigation: vi.fn(navigation.set) };
  const profile = { activeUserId: signal('alice'), activeUserProfile: signal<typeof alice | null>(alice),
    patchActiveUserProfile: vi.fn(), reportTargetName: vi.fn() };
  const users = { peekCachedUsers: vi.fn(() => [alice, bob]), peekCachedUserById: vi.fn(), warmCachedUsers: vi.fn() };
  const activity = {
    activityMembersSyncByOwnerId: signal<Record<string, object>>({}), cacheActivityMemberStatusChange: vi.fn(),
    emitActivityMembersSync: vi.fn(), emitActivityResourceMemberDeltaSync: vi.fn()
  };
  const dialogs = { open: vi.fn() };
  const invites = { openExternalInvitePopup: vi.fn() };
  const reports = { openReportUserPopup: vi.fn() };
  const activities = { ensureEventMembersPopupLoaded: vi.fn(), eventMembersPopupComponent: signal(null),
    ensureEventChatPopupLoaded: vi.fn(), openStackedEventChat: vi.fn() };
  const unregister = vi.fn();
  const guide = { registerContext: vi.fn(() => unregister) };
  TestBed.configureTestingModule({ providers: [
    { provide: ComponentFixtureAutoDetect, useValue: false },
    SubEventResourcePopupStore,
    { provide: POPUP_ADAPTERS, useValue: { load: vi.fn().mockResolvedValue({}) } },
    { provide: MemberMenuStore, useValue: menu },
    { provide: WorkspaceUserProfileStore, useValue: profile },
    { provide: WorkspaceUsersService, useValue: users },
    { provide: ActivityStore, useValue: activity },
    { provide: ActivityInvitePopupStore, useValue: invites },
    { provide: WorkspaceProfileStore, useValue: reports },
    { provide: ActivitiesPopupStore, useValue: activities },
    { provide: AssetStore, useValue: assets },
    { provide: AssetPopupStore, useValue: editor },
    { provide: SharedAssetsService, useValue: catalog },
    { provide: ActivityResourcesService, useValue: resources },
    { provide: EventsService, useValue: events },
    { provide: DialogStore, useValue: dialogs },
    { provide: ExplanationGuideService, useValue: guide },
    { provide: I18nService, useValue: { translate: (key: string) => key, translateParams: (key: string) => key } },
    { provide: EventChatsService, useValue: {} },
    { provide: WorkspaceDeploymentConfigurationService, useValue: provider },
    { provide: PaymentAuthorizationService, useValue: payment }
  ] });
  TestBed.overrideComponent(EventResourcePopupComponent, { set: { imports: [], template: '' } });
  const fixture = TestBed.createComponent(EventResourcePopupComponent);
  const view = fixture.componentInstance as any;
  const store = TestBed.inject(SubEventResourcePopupStore);
  const open = async (viewerState = state(), config: object = {}, visibleStates: object[] = []) => {
    resources.querySubEventResourceScope.mockResolvedValueOnce({ viewerState, visibleStates });
    await view.openFromSubEventResourceRequest({
      ownerId: 'trip', type: 'Transport', subEventId: 'hike', parentTitle: 'Trip',
      subEventHeader: { title: 'Hiking', startAt: start, endAt: end }, ...config
    }, 0);
    return view.resourceCards()[0];
  };
  const navigate = (action: object) => {
    navigation.set(action);
    fixture.detectChanges();
  };
  return { view, store, checkout, payment, provider, fixture, open, navigate, navigation, menu, assets, catalog, editor, resources, events,
    profile, users, activity, dialogs, invites, reports, activities, guide, unregister };
}

afterEach(() => {
  TestBed.resetTestingModule();
  vi.restoreAllMocks();
});

describe('resource navigation', () => {
  it('hydrates a scoped request before publishing cards and releases its guide on close', async () => {
    const { store, view, fixture, resources, guide, unregister } = popup();
    expect(view.resourceListModel()).toMatchObject({ metricIdentity: '', items: [] });
    expect(view.popupSummary()).toBeNull();
    resources.querySubEventResourceScope.mockResolvedValueOnce({ viewerState: state(), visibleStates: [] });
    store.requestSubEventResourcePopup({ type: 'Transport', ownerId: ' trip ', subEventId: ' hike ',
      subEventHeader: { name: ' Hiking ' }, popupHeader: { title: ' Trip ', subtitle: ' Day one ' }, viewOnly: true });
    fixture.detectChanges();
    await vi.waitFor(() => expect(store.subEventResourcePopupRequest()).toBeNull());
    fixture.detectChanges();
    expect(resources.querySubEventResourceScope).toHaveBeenCalledWith('trip', 'hike', 'alice');
    expect(store.subEventResourcePopupRequest()).toBeNull();
    expect(view.resourcePopupModel()).toMatchObject({ title: 'Trip', subtitle: 'Day one', showHeader: true });
    expect(view.resourceListModel()).toMatchObject({ canAssign: false, items: [{ card: { title: 'Van' } }] });
    expect(guide.registerContext).toHaveBeenCalledWith('event.resources');
    view.resourcePopupModel().onClose();
    fixture.detectChanges();
    expect(unregister).toHaveBeenCalledOnce();
    expect(store.popupContextRef()).toBeNull();
    expect(view.resourceCards()).toEqual([]);
  });

  it.each([['Transport', 'cars'], ['Accommodation', 'accommodation'], ['Supplies', 'supplies']])(
    'applies %s group counts without modifying the source', (type, prefix) => {
      const { navigate, navigation, store } = popup();
      navigate({ type: 'chatResource', item: { ownerId: 'trip', title: '' }, resourceType: type, subEvent,
        group: { id: ' red ', groupLabel: ' Red ', pending: -1, capacityMin: 2.8, capacityMax: 8 } });
      expect(navigation()).toBeNull();
      expect(store.popupContextRef()).toMatchObject({ groupId: 'red', groupName: 'Red', parentTitle: 'Event',
        subEvent: { [prefix + 'Pending']: 0, [prefix + 'CapacityMin']: 2, [prefix + 'CapacityMax']: 8 } });
      expect(subEvent).not.toHaveProperty(prefix + 'Pending');
    });

  it('opens the group member list from chat using the live metrics', () => {
    const { navigate, menu, activities, store } = popup();
    navigate({ type: 'chatResource', item: { id: 'room', ownerId: 'trip:hike:red', channelType: 'groupSubEvent',
      metrics: { members: { accepted: 4, pending: -1, capacityMax: 9.5 } } }, resourceType: 'Members', subEvent,
      group: { id: 'red', groupLabel: 'Red', accepted: 1 } });
    expect(menu.requestActivitiesNavigation).toHaveBeenCalledWith(expect.objectContaining({
      type: 'members', ownerType: 'group', viewOnly: true, acceptedMembers: 4, pendingMembers: 0,
      capacityTotal: 9, subtitle: 'Red', canManage: false
    }));
    expect(activities.ensureEventMembersPopupLoaded).toHaveBeenCalled();
    expect(store.popupContextRef()).toBeNull();
  });

  it('forwards the managed group callback and skips asset hydration', async () => {
    const { view, menu, resources } = popup();
    const onMembersChanged = vi.fn();
    await view.openFromSubEventResourceRequest({ type: 'Members', ownerId: 'trip', subEventId: 'hike',
      group: { id: 'red', groupLabel: ' Red ', canManage: true, accepted: 3, pending: 2, capacityMax: 6, onMembersChanged } }, 0);
    expect(menu.requestActivitiesNavigation).toHaveBeenCalledWith(expect.objectContaining({
      type: 'members', subtitle: 'Red', viewOnly: false, acceptedMembers: 3, pendingMembers: 2, capacityTotal: 6, onMembersChanged
    }));
    expect(resources.querySubEventResourceScope).not.toHaveBeenCalled();
  });

  it('keeps the most recent request when scope loads complete out of order', async () => {
    const { store, fixture, resources } = popup();
    let finish!: (value: object) => void;
    resources.querySubEventResourceScope.mockReturnValueOnce(new Promise(resolve => finish = resolve));
    store.requestSubEventResourcePopup({ type: 'Transport', ownerId: 'trip', subEventId: 'hike' });
    fixture.detectChanges();
    store.requestSubEventResourcePopup({ type: 'Supplies', ownerId: 'trip', subEventId: 'camp' });
    fixture.detectChanges();
    await fixture.whenStable();
    finish({ viewerState: state(), visibleStates: [] });
    await Promise.resolve();
    expect(store.popupContextRef()?.subEvent.id).toBe('camp');
    expect(store.resourceFilterRef()).toBe('Supplies');
  });

  it('discards late results after destruction and ignores an empty subevent', async () => {
    const { view, store, fixture, resources } = popup();
    await view.openFromSubEventResourceRequest({ type: 'Transport', subEventId: ' ' }, 0);
    expect(resources.querySubEventResourceScope).not.toHaveBeenCalled();
    const opening = view.openFromSubEventResourceRequest({ type: 'Transport', ownerId: 'trip', subEventId: 'hike' }, 0);
    fixture.destroy();
    await opening;
    expect(store.popupContextRef()).toBeNull();
  });

  it('filters duplicate and missing ids when opening the explorer from chat', () => {
    const { navigate, store, view } = popup();
    navigate({ type: 'chatResource', ownerId: 'trip', resourceType: 'Transport', item: { title: 'Trip' }, subEvent,
      assetAssignmentIds: { Transport: ['car', 'unknown', 'car'] }, assetCardsByType: { Transport: [asset()] },
      openExplore: true, assetViewId: ' car ' });
    expect(store.assetExplorePopupRef()).toMatchObject({ type: 'Transport', category: '', loading: true });
    expect(view.resourcePopupModel().showHeader).toBe(false);
    expect(view.resourceAssetViewOutletInputs()).toMatchObject({ view: { source: { id: 'car' } }, parentZIndex: 2600 });
    expect(view.resourceCards()).toHaveLength(1);
    view.selectResourceFilter('Members');
    expect(store.resourceAssetViewIdRef()).toBe('car');
    view.selectResourceFilter('Supplies');
    expect(view.resourceAssetView()).toBeNull();
    expect(store.assetExplorePopupRef()).toBeNull();
  });

  it.each(['Accommodation', 'Supplies', undefined])('starts standalone %s exploration without loading scopes', assetType => {
    const { navigate, store, resources } = popup();
    navigate({ type: 'assetExplore', assetType, startAtIso: start, endAtIso: end, fallbackAsset: asset() });
    expect(store.assetExplorePopupRef()).toMatchObject({ subEventId: 'asset-explore-alice', type: assetType ?? 'Transport',
      startAtIso: start, endAtIso: end, cards: [] });
    expect(resources.querySubEventResourceScope).not.toHaveBeenCalled();
  });
});

describe('assigned resource cards', () => {
  it('numbers individual bookings chronologically and keeps their quantities and statuses separate', async () => {
    const { view, open, activity, menu } = popup();
    const card = asset({ requests: [
      request({ status: 'pending', id: 'later', requestedAtIso: end }),
      request({ id: 'first', booking: { ...request().booking, quantity: 2 } }),
      request({ id: 'other', booking: { ...request().booking, subEventId: 'other' } }),
      request({ id: 'denied', status: 'rejected' })
    ] });
    await open(state(card, { addedByUserId: 'alice' }));
    activity.activityMembersSyncByOwnerId.set({ car: { eventId: 'trip', subEventId: 'hike', acceptedMembers: 9 } });
    expect(view.resourceCards()).toMatchObject([
      { title: 'Van #1', sourceRequestId: 'first', capacityTotal: 8, accepted: 1, pending: 0 },
      { title: 'Van #2', sourceRequestId: 'later', capacityTotal: 4, accepted: 0, pending: 1 }
    ]);
    expect(view.popupSummary()).toBe('1 members · 1 pending');
    const second = view.resourceListModel().items[1].card;
    await view.openAssetMembersPopup(second);
    expect(menu.requestActivitiesNavigation).toHaveBeenCalledWith(expect.objectContaining({
      assetRequestId: 'later', members: [expect.objectContaining({ id: 'later' })], pendingMembers: 1, acceptedMembers: 0
    }));
  });

  it('only uses member and removal updates from this event and subevent', async () => {
    const { open, activity, view } = popup();
    await open(state(asset(), { routeEnabled: false, quantity: 2 }));
    const sync = { eventId: 'trip', subEventId: 'hike', acceptedMembers: 3, pendingMembers: 2 };
    activity.activityMembersSyncByOwnerId.set({ car: { ...sync, subEventId: 'other' } });
    expect(view.resourceListModel().items[0].card).toMatchObject({ accepted: 1, pending: 0, routes: [], capacityTotal: 8 });
    expect(view.popupSummary()).toBe('1 members');
    activity.activityMembersSyncByOwnerId.set({ car: sync });
    expect(view.resourceListModel().items[0].card).toMatchObject({ accepted: 3, pending: 2 });
    expect(view.popupSummary()).toBe('3 members · 2 pending');
    activity.activityMembersSyncByOwnerId.set({ car: { ...sync, resourceAssignmentRemoved: true } });
    expect(view.resourceListModel().items).toEqual([]);
  });

  it('aggregates supplies across visible owners only and persists just the viewer contribution', async () => {
    const { view, open, store, resources } = popup();
    const supply = asset({ id: 'water', type: 'Supplies', title: 'Water' });
    const contribution = (userId: string, quantity: number) => state(supply, { capacityMin: 2 }, {
      assetOwnerUserId: userId, supplyContributionEntriesByAssetId: {
        water: [{ id: 'entry-' + userId, userId, quantity, addedAtIso: start }]
      }
    });
    const viewer = contribution('alice', 2);
    const card = await open(viewer, { type: 'Supplies' }, [viewer, contribution('bob', 1),
      { ...contribution('other', 20), subEventId: 'camp' }]);
    expect(view.resourceCards()).toHaveLength(1);
    expect(card.accepted).toBe(3);
    view.openResourceBadgeDetails(card, new Event('click'));
    expect(store.supplyPopupRef()).toMatchObject({ subEventId: 'hike', assetId: 'water', accepted: 3, capacityMin: 2 });
    view.persistPopupResourceState();
    expect(resources.replaceSubEventResourceState.mock.calls[0][0]).toMatchObject({
      assetAssignmentIds: { Supplies: ['water'] },
      supplyContributionEntriesByAssetId: { water: [{ quantity: 2, userId: 'alice' }] }
    });
  });

  it('hydrates member roles and distinguishes pending invites from pending joins', async () => {
    const { view, open, menu, activity, resources } = popup();
    const card = await open(state(asset({ requests: [
      request({ id: 'invite', requestKind: 'manual', status: 'pending', note: 'Invited' }),
      request({ id: 'join', userId: 'c', name: 'Carol', requestKind: 'join', status: 'pending', note: 'Join request' })
    ] })));
    view.openResourceBadgeDetails(card);
    const params = menu.requestActivitiesNavigation.mock.calls[0][0] as any;
    expect(params).toMatchObject({ ownerId: 'car', ownerType: 'asset', subEventId: 'hike', canManage: false,
      acceptedMembers: 1, pendingMembers: 2, capacityTotal: 4 });
    expect(params.members).toEqual(expect.arrayContaining([
      expect.objectContaining({ role: 'Manager', userId: 'bob' }),
      expect.objectContaining({ id: 'invite', requestKind: 'invite', pendingSource: 'admin' }),
      expect.objectContaining({ id: 'join', requestKind: 'join', pendingSource: 'member' })
    ]));
    params.onMembersChanged([{ status: 'accepted' }, { status: 'pending' }]);
    params.onMembersChanged([], { status: 'accepted' });
    expect(activity.emitActivityMembersSync).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      id: 'car', acceptedMembers: 1, pendingMembers: 1
    }));
    expect(resources.querySubEventResourceScope).toHaveBeenCalledTimes(3);
  });

  it('routes sharing, reporting and service chat to the asset owner', async () => {
    const { open, view, invites, reports, activities } = popup();
    const card = await open(state(asset({ ownerName: 'Bob' })));
    for (const actionId of ['shareAsset', 'reportManager', 'askAssetOwner']) {
      view.onResourceCardMenuAction(card, { actionId });
    }
    await Promise.resolve();
    expect(invites.openExternalInvitePopup).toHaveBeenCalledWith('asset', 'car', 'Van', 'alice', 'Transport');
    expect(reports.openReportUserPopup).toHaveBeenCalledWith(expect.objectContaining({
      ownerType: 'asset', targetName: 'Bob', targetUserId: 'bob', eventTitle: 'Van'
    }));
    expect(activities.openStackedEventChat).toHaveBeenCalledWith(
      expect.objectContaining({ ownerId: 'car', parentZIndex: 2600 }),
      expect.objectContaining({ serviceContext: 'asset', memberIds: ['alice', 'bob'] })
    );
  });

  it('falls back to the event organizer for contacts with no source and skips self reports', async () => {
    const { open, view, users, events, reports, activities } = popup();
    await open();
    const card = { type: 'Members', title: 'Members' };
    events.peekKnownRecordById.mockReturnValue({ creatorName: 'Bob', creatorUserId: 'bob' });
    users.peekCachedUserById.mockReturnValue(bob);
    view.onResourceCardMenuAction(card, { actionId: 'reportOrganizer' });
    await view.openResourceServiceChat(card, new Event('click'));
    expect(users.warmCachedUsers).toHaveBeenCalledWith(['bob']);
    expect(activities.openStackedEventChat).toHaveBeenCalledWith(expect.objectContaining({ ownerId: 'trip' }),
      expect.objectContaining({ serviceContext: 'event' }));
    events.peekKnownRecordById.mockReturnValue({ creatorUserId: 'alice' });
    view.onResourceCardMenuAction(card, { actionId: 'reportOrganizer' });
    view.onResourceCardMenuAction(card, { actionId: 'askOrganizer' });
    expect(activities.openStackedEventChat).toHaveBeenCalledOnce();
    expect(reports.openReportUserPopup).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      ownerType: 'event', targetUserId: 'bob', eventTitle: 'Trip'
    }));
  });

  it('blocks changes and sharing in read-only mode while still showing asset details', async () => {
    const { view, open, assets, resources, invites, dialogs, catalog } = popup();
    const card = await open(state(), { viewOnly: true });
    for (const actionId of ['editAsset', 'shareAsset', 'leaveResource', 'joinResource', 'delete', 'viewAsset']) {
      view.onResourceCardMenuAction(card, { actionId });
    }
    view.persistPopupResourceState();
    expect(resources.replaceSubEventResourceState).not.toHaveBeenCalled();
    expect(invites.openExternalInvitePopup).not.toHaveBeenCalled();
    expect(dialogs.open).not.toHaveBeenCalled();
    expect(assets.openAssetEditorEdit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      readOnly: true, cardId: 'car', parentZIndex: 2600
    }));
    expect(catalog.loadOwnedAssetDetailById).toHaveBeenCalledWith('bob', 'car');
  });
});

function membership(status: string, overrides: object = {}) {
  return { assetId: 'car', eventId: 'trip', subEventId: 'hike', userId: 'alice', status,
    acceptedMemberDelta: 0, pendingMemberDelta: 0, ...overrides };
}

const policies = [
  { id: 'required', title: 'Conditions', required: true },
  { id: 'optional', title: 'Updates', required: false }
];

describe('resource participation', () => {
  it.each([['per_booking', 10], ['per_attendee', 20]] as const)(
    'submits the %s amount displayed for the owner and the joining member', async (chargeType, totalAmount) => {
      const { view, open, checkout, catalog, activity, store } = popup();
      const card = await open(state(asset({ pricing: { enabled: true, mode: 'fixed', basePrice: 20, currency: 'EUR', chargeType },
        policiesEnabled: true, policies })));
      expect(view.canSubmitAssignedAssetJoin()).toBe(false);
      view.onResourceCardMenuAction(card, { actionId: 'joinResource' });
      expect(checkout()).toMatchObject({ mode: 'join', pricingPreview: { totalAmount, currency: 'EUR' },
        acceptedPolicyIds: ['required'] });
      for (const id of [' ', 'unknown', 'required', 'optional', 'optional', 'optional']) checkout().onPolicyToggle(id);
      expect(checkout().acceptedPolicyIds).toEqual(['required', 'optional']);
      activity.cacheActivityMemberStatusChange.mockReturnValue({ id: 'car', pendingMembers: 1, updatedMs: 111 });
      catalog.applyMemberStatusChange.mockResolvedValue(membership('pending', { pendingMemberDelta: 1 }));
      const joining = view.confirmAssignedAssetJoin();
      expect(view.canSubmitAssignedAssetJoin()).toBe(false);
      await view.confirmAssignedAssetJoin();
      await joining;
      expect(catalog.applyMemberStatusChange).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
        actorUserId: 'alice', assetId: 'car', action: 'join', request: expect.objectContaining({
          booking: expect.objectContaining({ totalAmount, currency: 'EUR', acceptedPolicyIds: ['required', 'optional'] })
        })
      }));
      expect(store.assignedAssetJoinDialogRef()).toBeNull();
      expect(activity.emitActivityMembersSync).toHaveBeenCalledWith({ id: 'car', pendingMembers: 1 });
      expect(activity.emitActivityResourceMemberDeltaSync).toHaveBeenCalledWith(expect.objectContaining({
        ownerId: 'trip', pendingMemberDelta: 1, capacityMaxDelta: 0
      }));
    });

  it('keeps only current policies on retry and closes the matching editor via Escape', async () => {
    const { view, open, checkout, store, assets, catalog } = popup();
    const card = await open(state(asset({ policies, policiesEnabled: true, requests: [
      request({ booking: { ...request().booking, acceptedPolicyIds: ['optional', 'expired'] } })
    ] })));
    view.join(card, new Event('click'));
    expect(checkout().acceptedPolicyIds).toEqual(['required', 'optional']);
    catalog.applyMemberStatusChange.mockResolvedValueOnce(null);
    await view.confirmAssignedAssetJoin();
    expect(checkout().error).toContain('Unable to save');
    expect(checkout().footerItems[1].progress.state).toBe('error');
    expect(catalog.applyMemberStatusChange.mock.calls[0][0].request.id).toBe('booking');
    const escape = new KeyboardEvent('keydown', { cancelable: true });
    escape.preventDefault();
    view.onEscapePressed(escape);
    expect(store.assignedAssetJoinDialogRef()).not.toBeNull();
    view.onEscapePressed(new KeyboardEvent('keydown'));
    expect(store.assignedAssetJoinDialogRef()).toBeNull();
    expect(assets.closeAssetEditor).toHaveBeenCalledOnce();
  });

  it.each(['pending', 'accepted'])('confirms leaving a %s membership and publishes removed capacity', async status => {
    const { view, open, activity, dialogs, catalog, resources } = popup();
    const card = await open(state(asset({ requests: [request({ status })] })));
    view.onResourceCardMenuAction(card, { actionId: 'leaveResource' });
    const dialog = dialogs.open.mock.calls[0][0];
    expect(dialog.message).toBe(status === 'pending'
      ? 'asset.request.withdraw.confirmation.description' : 'asset.member.leave.confirmation.description');
    catalog.applyMemberStatusChange.mockResolvedValueOnce(membership(status));
    await expect(dialog.onConfirm()).rejects.toThrow('not removed');
    catalog.applyMemberStatusChange.mockResolvedValueOnce(membership('deleted', { resourceAssignmentRemoved: true }));
    activity.cacheActivityMemberStatusChange.mockReturnValue({ id: 'car', acceptedMembers: 0 });
    await dialog.onConfirm();
    expect(catalog.applyMemberStatusChange).toHaveBeenCalledWith({
      assetId: 'car', eventId: 'trip', subEventId: 'hike', actorUserId: 'alice', action: 'leave'
    });
    expect(activity.emitActivityResourceMemberDeltaSync).toHaveBeenCalledWith(expect.objectContaining({
      resourceAssignmentRemoved: true, capacityMaxDelta: -4, capacityMinDelta: -1,
      acceptedMemberDelta: -card.accepted, pendingMemberDelta: -card.pending
    }));
    expect(resources.querySubEventResourceScope).toHaveBeenCalledTimes(2);
  });

  it('only offers withdrawal for the current member and scope', async () => {
    const { activity, view, dialogs, open } = popup();
    const card = await open();
    for (const change of [{ userId: 'bob' }, { assetId: 'truck' }, { eventId: 'other' }, { subEventId: 'other' }, {}]) {
      activity.activityMembersSyncByOwnerId.set({ car: { memberStatusChange: membership('pending', change) } });
      view.leave(card, new Event('click'));
    }
    expect(dialogs.open).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      message: 'asset.request.withdraw.confirmation.description'
    }));
  });

  it.each(['pending', 'failed'])('does not replace a reopened checkout after a late %s result', async status => {
    const { open, view, store, checkout, catalog } = popup();
    const card = await open();
    view.join(card, new Event('click'));
    catalog.applyMemberStatusChange.mockResolvedValueOnce(membership(status));
    const joining = view.confirmAssignedAssetJoin();
    view.closeAssignedAssetJoinDialog();
    view.join(card, new Event('click'));
    const next = store.assignedAssetJoinDialogRef();
    await joining;
    expect(store.assignedAssetJoinDialogRef()).toBe(next);
    expect(checkout().error).toBeNull();
  });

  it('does not reopen the popup after closing during scope lookup', async () => {
    const { view, store } = popup();
    const opening = view.openFromSubEventResourceRequest({ type: 'Transport', ownerId: 'trip', subEventId: 'hike' }, 0);
    view.closeResourcePopup();
    await opening;
    expect(store.popupContextRef()).toBeNull();
  });
});

describe('taking over an assigned resource', () => {
  async function takeover(amount = 12) {
    const harness = popup();
    const { open, menu, view, catalog } = harness;
    const source = asset({ requests: [request({ booking: { ...request().booking,
      previousTotalAmount: amount, currency: 'EUR', acceptedPolicyIds: ['optional', 'old'] } })],
      policies, policiesEnabled: true });
    const card = await open(state(source));
    await view.openAssetMembersPopup(card);
    const members = menu.requestActivitiesNavigation.mock.calls[0][0] as any;
    expect(members.canTakeOverAsset).toBe(true);
    members.onTakeOverAsset();
    expect(catalog.loadOwnedAssetDetailById).not.toHaveBeenCalled();
    return { ...harness, source, startAgain: members.onTakeOverAsset, confirm: () => view.confirmScopedAssetTakeOver(source) };
  }

  it.each(['cash', 'stripe', 'free'])('uses the %s path and refreshes the counters after success', async mode => {
    const amount = mode === 'free' ? 0 : 12;
    const { checkout, confirm, provider, payment, catalog, events, resources, profile, store } = await takeover(amount);
    provider.paymentProviderId.set(mode === 'cash' ? '' : 'stripe');
    const totals = { outgoing: { count: 3 }, incoming: { count: 1 }, all: { count: 4 } };
    catalog.applyMemberStatusChange.mockResolvedValue(membership('accepted', { paymentTotals: totals }));
    expect(checkout()).toMatchObject({ mode: 'takeover', phase: 'review', acceptedPolicyIds: ['required', 'optional'],
      pricingPreview: { totalAmount: amount, currency: 'EUR' } });
    if (amount) {
      await confirm();
      expect(events.saveCheckoutBasket).toHaveBeenCalledWith(expect.objectContaining({
        userId: 'alice', sourceId: 'car', paymentMethodId: null, totalAmount: amount, currency: 'EUR',
        basketItems: [expect.objectContaining({ quantity: 1, subEventId: 'hike', amount })]
      }));
      expect(checkout().phase).toBe('payment');
      expect(checkout().footerItems[1].disabled).toBe(mode === 'stripe');
      if (mode === 'stripe') {
        await confirm();
        expect(events.authorizeCheckout).not.toHaveBeenCalled();
        checkout().onPaymentMethodChange({ id: 'method' });
        events.authorizeCheckout.mockResolvedValue({ id: 'session' });
        payment.openProviderWindow.mockReturnValue('window');
      }
    }
    await confirm();
    if (mode === 'stripe') {
      expect(events.authorizeCheckout).toHaveBeenCalledWith(expect.objectContaining({ paymentMethodId: 'method' }));
      expect(payment.completeCustomerAction).toHaveBeenCalledWith({ id: 'session' }, 'alice', 'car', 'window');
      expect(payment.closeProviderWindow).toHaveBeenCalledWith('window');
    } else {
      expect(payment.openProviderWindow).not.toHaveBeenCalled();
      expect(events.authorizeCheckout).not.toHaveBeenCalled();
    }
    expect(catalog.applyMemberStatusChange).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      action: 'take-over', previousManagerUserId: 'bob', paymentSessionId: mode === 'stripe' ? 'session' : null,
      acceptedPolicyIds: ['required', 'optional']
    }));
    if (amount) {
      expect(events.updateCheckoutBasketState).toHaveBeenCalledWith(expect.objectContaining({
        resultState: 'succeeded', checkoutState: mode === 'stripe' ? 'pay' : 'confirmed'
      }));
    } else {
      expect(events.saveCheckoutBasket).not.toHaveBeenCalled();
      expect(events.updateCheckoutBasketState).not.toHaveBeenCalled();
    }
    expect(profile.patchActiveUserProfile).toHaveBeenCalledWith({ paymentTotals: totals });
    expect(store.assignedAssetJoinDialogRef()).toBeNull();
    expect(resources.querySubEventResourceScope).toHaveBeenCalledTimes(2);
  });

  it('recovers from basket and authorization failures without submitting membership', async () => {
    const { events, confirm, checkout, catalog, payment } = await takeover();
    events.saveCheckoutBasket.mockRejectedValueOnce('timeout');
    await confirm();
    expect(checkout().error).toContain('Unable to prepare');
    await confirm();
    checkout().onPaymentMethodChange({ id: 'method' });
    await confirm();
    expect(checkout().error).toContain('Unable to authorize');
    expect(events.updateCheckoutBasketState).toHaveBeenCalledWith(expect.objectContaining({ resultState: 'failed' }));
    expect(catalog.applyMemberStatusChange).not.toHaveBeenCalled();
    expect(payment.closeProviderWindow).toHaveBeenCalledOnce();
  });

  it.each([true, false])('keeps new checkout on late basket completion (success %s)', async success => {
    const { view, confirm, startAgain, store, events, checkout } = await takeover();
    if (!success) events.saveCheckoutBasket.mockRejectedValueOnce(new Error('timeout'));
    const preparing = confirm();
    view.closeAssignedAssetJoinDialog();
    startAgain();
    const current = store.assignedAssetJoinDialogRef();
    await preparing;
    expect(store.assignedAssetJoinDialogRef()).toBe(current);
    expect(checkout()).toMatchObject({ phase: 'review', error: null });
  });

  it.each(['accepted', 'pending'])('keeps a second review when a previous transfer returns %s', async status => {
    const { view, confirm, startAgain, catalog, checkout, store } = await takeover(0);
    catalog.applyMemberStatusChange.mockResolvedValueOnce(membership(status));
    const transferring = confirm();
    view.closeAssignedAssetJoinDialog();
    startAgain();
    const current = store.assignedAssetJoinDialogRef();
    await transferring;
    expect(store.assignedAssetJoinDialogRef()).toBe(current);
    expect(checkout().error).toBeNull();
  });
});

describe('assignment editing', () => {
  it('initializes the selection, opens explore and resets the basket on close', async () => {
    const { open, view, assets, store, editor } = popup();
    await open();
    view.openAssignPopup(new Event('click'));
    expect(store.selectedAssignAssetIdsRef()).toEqual(['car']);
    expect(editor.basketVisibleRef()).toBe(true);
    expect(assets.openAssetPopup).toHaveBeenCalledWith('Transport');
    view.openExplorePopup();
    expect(store.assetExplorePopupRef()).toMatchObject({ type: 'Transport', subEventId: 'hike' });
    view.closeResourcePopup();
    expect(store.selectedAssignAssetIdsRef()).toEqual([]);
    expect(editor.basketVisibleRef()).toBe(false);
    expect(store.assignContextRef()).toBeNull();
  });

  it('saves normalized stops and clamps the quantity while preserving unrelated reservations', async () => {
    const { view, open, assets, resources, catalog, store } = popup();
    const unrelated = request({ id: 'later', booking: { ...request().booking, startAtIso: end,
      endAtIso: '2030-07-12T16:00:00', subEventId: 'camp' } });
    const motor = asset({ ownerUserId: 'alice', requests: [unrelated] });
    assets.assetCards.set([motor]);
    catalog.loadOwnedAssetDetailById.mockResolvedValue(motor);
    resources.replaceSubEventResourceState.mockImplementation(async next => next);
    const card = await open(state(motor, { addedByUserId: 'alice' }));
    view.onResourceCardMenuAction(card, { actionId: 'route' });
    const { runtimeAssignment, runtimeRoute } = assets.openAssetEditorEdit.mock.calls[0][0];
    expect(runtimeRoute).toMatchObject({ editable: true, routes: ['A', 'B'] });
    expect(runtimeAssignment).toMatchObject({ quantity: 1, quantityMax: 2, editable: true });
    runtimeAssignment.onChange(2);
    expect(assets.setAssetEditorRuntimeAssignmentState).toHaveBeenCalledOnce();
    const change = { quantity: 5, routeEnabled: true, routes: [' A ', '', 'A', 'C'] };
    await expect(runtimeAssignment.onSave(change)).resolves.toEqual({ quantity: 2, routeEnabled: true, routes: ['A', 'C'] });
    expect(view.resourceCards()[0]).toMatchObject({ capacityTotal: 8, routes: ['A', 'C'] });
    expect(store.subEventResourceMetricsUpdate()?.assignmentQuantityUpdates).toEqual([
      { assetId: 'car', subEventId: 'hike', type: 'Transport', quantity: 2 }
    ]);
    const saved = catalog.saveOwnedAsset.mock.calls[0][1].requests;
    expect(saved).toMatchObject([{ requestKind: 'manual', booking: { quantity: 2 } }, { id: 'later' }]);
    await runtimeAssignment.onSave(change);
    expect(catalog.saveOwnedAsset).toHaveBeenCalledOnce();
    view.closeResourcePopup();
    await expect(runtimeAssignment.onSave(change)).rejects.toThrow('Unable to save');
  });

  it('reserves overlapping inventory only once for a selected borrowing', async () => {
    const { open, assets, view } = popup();
    const source = asset({ quantity: 4, requests: [
      request({ booking: { ...request().booking, quantity: 2, inventoryApplied: true } }),
      request({ id: 'other', userId: 'bob', status: 'pending' }),
      request({ id: 'manual', requestKind: 'manual', booking: { eventId: 'trip', subEventId: 'hike' } }),
      request({ id: 'later', booking: { ...request().booking, startAtIso: end, endAtIso: '2030-07-12T16:00:00' } }),
      request({ id: 'cancelled', status: 'rejected' })
    ] });
    const card = await open(state(source, { addedByUserId: 'alice' }));
    view.onResourceCardMenuAction(card, { actionId: 'viewAsset' });
    const options = assets.openAssetEditorEdit.mock.calls[0][0];
    expect(options.runtimeAssignment).toMatchObject({ quantity: 2, quantityMax: 4, editable: false });
    expect(options.runtimeRoute.editable).toBe(false);
  });

  it('persists supply contributions as a single manual reservation without route details', async () => {
    const { open, view, assets, catalog, resources } = popup();
    const supply = asset({ id: 'water', type: 'Supplies', ownerUserId: 'alice', quantity: 6 });
    assets.assetCards.set([supply]);
    catalog.loadOwnedAssetDetailById.mockResolvedValue(supply);
    resources.replaceSubEventResourceState.mockImplementation(async next => next);
    const card = await open(state(supply, { addedByUserId: 'alice' }, {
      supplyContributionEntriesByAssetId: { water: [{ id: 'entry', userId: 'alice', quantity: 3, addedAtIso: start }] }
    }), { type: 'Supplies' });
    view.onResourceCardMenuAction(card, { actionId: 'editAsset' });
    const { runtimeAssignment, runtimeRoute } = assets.openAssetEditorEdit.mock.calls[0][0];
    expect(runtimeRoute).toBeNull();
    await expect(runtimeAssignment.onSave({ quantity: 5, routeEnabled: true, routes: ['Stop'] }))
      .resolves.toEqual({ quantity: 5, routeEnabled: false, routes: [] });
    expect(catalog.saveOwnedAsset.mock.calls[0][1].requests).toMatchObject([
      { requestKind: 'manual', status: 'accepted', booking: { quantity: 3 } }
    ]);
  });

  it('prevents the owner from editing runtime fields through a view-only popup', async () => {
    const { view, open, assets, store } = popup();
    const card = await open(state(asset({ ownerUserId: 'alice' }), { addedByUserId: 'alice' }), { viewOnly: true });
    view.openAssignPopup();
    view.openExplorePopup();
    expect(store.assignContextRef()).toBeNull();
    expect(store.assetExplorePopupRef()).toBeNull();
    view.openResourceAssetView(card, 'view');
    const options = assets.openAssetEditorEdit.mock.calls[0][0];
    expect(options.runtimeRoute.editable).toBe(false);
    expect(options.runtimeAssignment.onSave).toBeUndefined();
  });

  it('removes just this assignment and retires only its own reservations', async () => {
    const { view, open, resources, dialogs, assets } = popup();
    const car = asset({ ownerUserId: 'alice', requests: [
      request(), request({ id: 'outside', booking: { ...request().booking, subEventId: 'other' } })
    ] });
    assets.assetCards.set([car, asset({ id: 'bike' })]);
    const card = await open(state(car, { addedByUserId: 'alice' }));
    view.onResourceCardMenuAction(card, { actionId: 'removeAssignment' });
    const { onConfirm } = dialogs.open.mock.calls[0][0];
    resources.removeSubEventResourceAssignment.mockResolvedValueOnce(null);
    await expect(onConfirm()).rejects.toThrow('Unable to remove');
    resources.removeSubEventResourceAssignment.mockResolvedValueOnce(state(car, {}, { assetAssignmentIds: {},
      assetSettingsByType: {}, fallbackAssetCardsByType: {} }));
    await onConfirm();
    expect(resources.removeSubEventResourceAssignment).toHaveBeenCalledWith({
      ownerId: 'trip', subEventId: 'hike', assetId: 'car', assetOwnerUserId: 'alice', userId: 'alice'
    });
    expect(assets.assetCards()).toMatchObject([{ requests: [{ id: 'outside' }] }, { id: 'bike' }]);
    expect(view.resourceCards()).toEqual([]);
  });

  it('does not apply an old removal confirmation to a different event', async () => {
    const { view, open, dialogs, resources, navigate } = popup();
    const card = await open(state(asset(), { addedByUserId: 'alice' }));
    view.onResourceCardMenuAction(card, { actionId: 'delete' });
    navigate({ type: 'chatResource', item: { title: 'Camp', ownerId: 'other' }, subEvent, resourceType: 'Transport' });
    await expect(dialogs.open.mock.calls[0][0].onConfirm()).rejects.toThrow('Unable to remove');
    expect(resources.removeSubEventResourceAssignment).not.toHaveBeenCalled();
  });

  it('clears deleted supplies from the visible list, assignments and contribution popup', async () => {
    const { open, assets, store, fixture, view } = popup();
    const supply = asset({ id: 'water', ownerUserId: 'alice', type: 'Supplies' });
    const card = await open(state(supply, { addedByUserId: 'alice' }, {
      supplyContributionEntriesByAssetId: { water: [{ id: 'entry', userId: 'alice', quantity: 2, addedAtIso: start }] }
    }), { type: 'Supplies' });
    view.openResourceBadgeDetails(card);
    assets.deletedAssetEvent.set({ cardId: 'water' });
    fixture.detectChanges();
    expect(store.supplyPopupRef()).toBeNull();
    expect(store.assignedAssetIdsByKey['hike:Supplies']).toEqual([]);
    expect(store.supplyContributionEntriesByAssignmentKey['hike:water']).toBeUndefined();
    expect(view.resourceListModel().items).toEqual([]);
  });

  it('builds a directions link for transport and a search for the first accommodation address', () => {
    const { view } = popup();
    const link = vi.spyOn(window, 'open').mockReturnValue(null);
    const routes = ['New York', 'B', 'C'];
    for (const type of ['Transport', 'Accommodation', 'Supplies']) view.openResourceMap({ type, routes });
    expect(link.mock.calls.map(args => args[0])).toEqual([
      expect.stringContaining('origin=New%20York&destination=C&waypoints=B'),
      expect.stringContaining('search/?api=1&query=New%20York')
    ]);
  });
});

describe('resource editor lifetime', () => {
  it.each(['loaded', 'stale', 'failed', 'empty'])('handles a %s standalone asset detail', async outcome => {
    const { navigate, assets, catalog, store } = popup();
    const card = asset();
    assets.assetCards.set([card]);
    assets.isCurrentAssetEditorLoad.mockReturnValue(outcome !== 'stale');
    if (outcome === 'failed') catalog.loadOwnedAssetDetailById.mockRejectedValueOnce(new Error('offline'));
    else catalog.loadOwnedAssetDetailById.mockResolvedValueOnce(outcome === 'empty' ? null : card);
    navigate({ type: 'assetExplore', assetId: ' car ', viewOnly: true });
    await Promise.resolve();
    expect(store.assetExploreOnlyRef()).toBe(true);
    expect(assets.openAssetEditorEdit).toHaveBeenCalledWith(expect.objectContaining({
      cardId: 'car', parentZIndex: 2500, readOnly: true
    }));
    expect(catalog.loadOwnedAssetDetailById).toHaveBeenCalledWith('alice', 'car');
    expect(assets.setAssetEditorLoading).toHaveBeenCalledTimes(outcome === 'stale' ? 0 : 1);
    expect(assets.applyAssetEditorForm).toHaveBeenCalledTimes(outcome === 'loaded' ? 1 : 0);
  });

  it('ignores a delayed owned asset load after switching profiles', async () => {
    const { assets, catalog, profile, navigate } = popup();
    const cached = asset({ id: 'cached' });
    assets.activeOwnerUserIdRef.set('bob');
    catalog.peekOwnedAssetsByUser.mockReturnValue([cached]);
    catalog.queryOwnedAssetsByUser.mockResolvedValue([asset()]);
    navigate({ type: 'assetExplore' });
    profile.activeUserProfile.set(bob);
    profile.activeUserId.set('bob');
    await Promise.resolve();
    expect(assets.assetCards()).toEqual([cached]);
    expect(assets.setActiveOwnerUserId).toHaveBeenCalledExactlyOnceWith('alice');
  });

  it('uses the asset outlet events to show its members and return to the underlying chat', async () => {
    const { open, fixture, view, store, menu } = popup();
    await open();
    store.resourceAssetViewIdRef.set('car');
    fixture.detectChanges();
    store.requestResourceAssetViewMembers(view.resourceAssetView(), new Event('click'));
    fixture.detectChanges();
    expect(menu.requestActivitiesNavigation).toHaveBeenCalledOnce();
    store.requestResourceAssetViewClose();
    fixture.detectChanges();
    expect(store.resourceAssetViewIdRef()).toBeNull();
    store.resourceAssetViewIdRef.set('car');
    store.resourceAssetViewReturnToChatRef.set(true);
    expect(view.resourcePopupModel().showHeader).toBe(false);
    const event = new KeyboardEvent('keydown', { cancelable: true });
    view.onEscapePressed(event);
    expect(event.defaultPrevented).toBe(true);
    expect(store.popupContextRef()).toBeNull();
  });

  it('passes policy and submit actions from the outlet to the active editor only once', async () => {
    const { open, fixture, view, store, checkout, catalog } = popup();
    const card = await open(state(asset({ policies, policiesEnabled: true })));
    view.join(card, new Event('click'));
    store.requestAssignedAssetJoinPolicyToggle('optional');
    fixture.detectChanges();
    expect(checkout().acceptedPolicyIds).toEqual(['required', 'optional']);
    catalog.applyMemberStatusChange.mockResolvedValueOnce(null);
    store.requestAssignedAssetJoinConfirm();
    fixture.detectChanges();
    await Promise.resolve();
    fixture.detectChanges();
    expect(catalog.applyMemberStatusChange).toHaveBeenCalledOnce();
    store.requestAssignedAssetJoinClose();
    fixture.detectChanges();
    expect(checkout()).toBeNull();
  });

  it('does not save an old route under a new event with the same subevent id', async () => {
    const { view, open, navigate, assets, resources } = popup();
    const card = await open(state(asset(), { addedByUserId: 'alice' }));
    view.openResourceAssetView(card, 'edit');
    const { onSave } = assets.openAssetEditorEdit.mock.calls[0][0].runtimeAssignment;
    navigate({ type: 'chatResource', item: { title: 'Camp', ownerId: 'other' }, subEvent, resourceType: 'Transport' });
    await expect(onSave({ quantity: 2, routeEnabled: true, routes: ['A', 'B'] })).rejects.toThrow('Unable to save');
    expect(resources.replaceSubEventResourceState).not.toHaveBeenCalled();
  });

  it('keeps new asset assignments when an old save finishes late', async () => {
    const { view, open, navigate, assets, resources, store } = popup();
    const card = await open(state(asset(), { addedByUserId: 'alice' }));
    view.openResourceAssetView(card, 'edit');
    const { onSave } = assets.openAssetEditorEdit.mock.calls[0][0].runtimeAssignment;
    resources.replaceSubEventResourceState.mockImplementation(async next => next);
    const saving = onSave({ quantity: 2, routeEnabled: true, routes: ['A', 'B'] });
    navigate({ type: 'chatResource', item: { title: 'Camp', ownerId: 'other' }, subEvent, resourceType: 'Transport',
      assetAssignmentIds: { Transport: ['bike'] }, assetCardsByType: { Transport: [asset({ id: 'bike' })] } });
    await saving;
    expect(view.resourceCards()).toMatchObject([{ sourceAssetId: 'bike' }]);
    expect(store.subEventResourceMetricsUpdate()).toBeNull();
  });

  it.each(['revised', 'approved', 'lines', 'empty', 'stored', 'calculated'])(
    'renders the %s payment summary for the selected booking', async mode => {
      const { view, open, checkout, events } = popup();
      const audited = mode !== 'stored' && mode !== 'calculated';
      const booking = { ...request().booking, paymentSessionId: audited ? 'session' : null,
        totalAmount: mode === 'calculated' ? undefined : 5, currency: 'EUR', inventoryApplied: true };
      const card = await open(state(asset({ requests: [request({ booking })] }), { addedByUserId: 'alice' }));
      const row = { id: 'row', label: 'Rental', amount: 12, currency: 'USD' };
      events.loadCheckoutPaymentAudit.mockResolvedValue({ amount: 12, currency: 'USD',
        auditKind: mode === 'revised' ? 'booking_price_revision' : 'charge', status: mode === 'approved' ? 'approved' : 'paid',
        pricingSummaryRows: mode === 'revised' || mode === 'approved' ? [row] : [], lineItems: mode === 'lines' ? [row] : [] });
      await view.openBorrowedAssetPaymentSummary(card);
      expect(events.loadCheckoutPaymentAudit).toHaveBeenCalledTimes(audited ? 1 : 0);
      expect(checkout()).toMatchObject({ mode: 'payment-summary', phase: 'payment', refundPolicyUnavailable: !audited,
        pricingPreview: { totalAmount: audited ? 12 : mode === 'stored' ? 5 : 0, currency: audited ? 'USD' : 'EUR' } });
      if (mode === 'revised' || mode === 'approved') expect(checkout().paymentStatusLabel).toContain(mode);
      if (mode === 'lines') expect(checkout().pricingPreview.rows[0].key).toBe('base-payment-audit-row');
      if (mode === 'empty') expect(checkout().pricingPreview.rows[0].key).toBe('base-payment-audit');
    });

  it('does not open a late payment summary after closing the popup', async () => {
    const { view, open, assets } = popup();
    const booking = { ...request().booking, paymentSessionId: 'session' };
    const card = await open(state(asset({ requests: [request({ booking })] }), { addedByUserId: 'alice' }));
    const opening = view.openBorrowedAssetPaymentSummary(card);
    view.closeResourcePopup();
    await opening;
    expect(assets.openAssetEditorEdit).not.toHaveBeenCalled();
  });
});
