import { ErrorHandler, signal } from '@angular/core';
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
import { GroupWorkspaceContextService } from '../../../shared/core/base/services/groups/group-workspace-context.service';
import { AssetStore } from '../../../shared/ui/context/stores/asset/asset.store';
import { AssetPopupStore } from '../../../shared/ui/context/stores/asset/asset-popup.store';
import { WorkspaceProfileStore } from '../../../shared/ui/context/stores/profile/workspace-profile.store';
import { ActivitiesPopupStore } from '../../../shared/ui/context/stores/activity/activities-popup.store';
import { ActivityStore } from '../../../shared/ui/context/stores/activity/activity.store';
import { SubEventResourcePopupStore } from '../../../shared/ui/context/stores/event/sub-event-resource-popup.store';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';
import { MemberMenuStore } from '../../../shared/ui/context/stores/app/member-menu.store';
import { POPUP_ADAPTERS } from '../../../shared/ui/context/popup-adapter-loaders';
import { EventSupplyContributionsPopupComponent } from '../event-supply-contributions-popup/event-supply-contributions-popup.component';
import { AssetCardBuilder } from '../../../shared/core/base/builders/assets/asset-card.builder';
import { PricingBuilder } from '../../../shared/core/base/builders/payments/pricing.builder';
import { EventResourcePopupComponent } from './event-resource-popup.component';

const start = '2030-07-12T12:00:00';
const end = '2030-07-12T14:00:00';
const subEvent = { id: 'hike', name: 'Hiking', startAt: start, endAt: end };
const alice = { id: 'alice', name: 'Alice', initials: 'A', gender: 'woman' };
const bob = { id: 'bob', name: 'Bob', initials: 'B', gender: 'man' };

function asset(overrides: object = {}) {
  return {
    id: 'car', title: 'Van', subtitle: 'Blue', type: 'Transport' as const, ownerUserId: 'bob',
    capacityTotal: 4, quantity: 2, city: 'Paris', imageUrl: '', description: 'Seats', details: '', sourceLink: '', routes: ['A', 'B'],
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
  const cards = () => TestBed.inject(AssetStore).assetCards() as unknown as ReturnType<typeof asset>[];
  const checkout = signal<any>(null);
  const assetEditor = {
    deletedAssetEvent: signal<{ cardId: string } | null>(null), activeOwnerUserIdRef: owner,
    setActiveOwnerUserId: vi.fn(owner.set),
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
    loadOwnedAssetDetailById: vi.fn().mockResolvedValue(null), saveOwnedAsset: vi.fn(), applyMemberStatusChange: vi.fn(),
    saveOwnedAssetRequests: vi.fn(async (_user: string, id: string, requests: readonly unknown[]) =>
      ({ ...assets.findAsset(id), requests }))
  };
  const resources = {
    activeAssetOwnerUserId: owner,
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
  const activityStore = new ActivityStore(new GroupWorkspaceContextService());
  const activity = Object.assign(activityStore, {
    publish: activityStore.emitActivityMembersSync.bind(activityStore),
    cacheActivityMemberStatusChange: vi.fn(),
    emitActivityMembersSync: vi.fn(), emitActivityResourceMemberDeltaSync: vi.fn()
  });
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
    AssetStore,
    { provide: GroupWorkspaceContextService, useValue: { accountId: (id: string) => id } },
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
  TestBed.overrideComponent(EventSupplyContributionsPopupComponent, { set: { imports: [], template: '' } });
  TestBed.overrideComponent(EventResourcePopupComponent, { set: { imports: [], template: '' } });
  const assets = Object.assign(TestBed.inject(AssetStore), assetEditor);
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
  const openChat = async (viewerState = state()) => {
    resources.querySubEventResourceScope.mockResolvedValueOnce({ viewerState, visibleStates: [] });
    navigate({ type: 'chatResource', item: { title: 'Trip', ownerId: 'trip' }, resourceType: 'Transport', subEvent });
    await Promise.resolve();
  };
  return { view, store, checkout, payment, provider, fixture, open, openChat, navigate, navigation, menu, assets, catalog, editor, resources, events,
    profile, users, activity, dialogs, invites, reports, activities, guide, unregister };
}

afterEach(() => {
  TestBed.resetTestingModule();
  vi.restoreAllMocks();
});

describe('resource template', () => {
  it('mounts the resource list only while a stage is open', () => {
    const fixture = TestBed.createComponent(EventResourcePopupComponent);
    const store = TestBed.inject(SubEventResourcePopupStore);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.event-resource-popup-shell')).toBeNull();
    store.popupContextRef.set({ origin: 'subEventResource', ownerId: 'trip', parentTitle: 'Trip',
      fallbackCardsByType: {}, subEvent } as any);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-event-resource-list')).not.toBeNull();
    const escape = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    window.dispatchEvent(escape);
    expect(escape.defaultPrevented).toBe(false);
  });
});

describe('resource navigation', () => {
  it.each([{ ownerId: 'elsewhere' }, { subEventId: 'camp' }, { assetOwnerUserId: 'bob' }])(
    'rejects a mismatched scope %o before publishing cards', async mismatch => {
      const { open, store } = popup();
      await open(state(asset(), {}, mismatch));
      expect(store.popupContextRef()).toBeNull();
    });

  it('allows an explicit asset owner but rejects loads that outlive the viewer', async () => {
    const { open, store, profile, resources } = popup();
    const opening = open();
    profile.activeUserProfile.set(bob);
    await opening;
    expect(store.popupContextRef()).toBeNull();
    await open(state(), { assetOwnerUserId: 'alice' });
    expect(resources.querySubEventResourceScope).toHaveBeenLastCalledWith('trip', 'hike', 'alice');
    expect(store.popupContextRef()?.assetOwnerUserId).toBe('alice');
  });

  it('applies the newest scope when another group opens the same stage from chat', async () => {
    const { navigate, store, resources } = popup();
    const action = { type: 'chatResource', item: { title: 'Trip', ownerId: 'trip' }, resourceType: 'Transport', subEvent };
    let finish!: (value: object) => void;
    resources.querySubEventResourceScope.mockReturnValueOnce(new Promise(resolve => finish = resolve))
      .mockResolvedValueOnce({ viewerState: state(), visibleStates: [state()] });
    navigate({ ...action, group: { id: 'red' } });
    navigate({ ...action, group: { id: 'blue' } });
    await Promise.resolve();
    expect(store.assignedAssetIdsByKey['hike:Transport']).toEqual(['car']);
    finish({ viewerState: state(asset({ id: 'old' })), visibleStates: [] });
    await Promise.resolve();
    expect(store.assignedAssetIdsByKey['hike:Transport']).toEqual(['car']);
  });

  it.each([
    ['trip', 'red', 'trip:hike:red'], ['trip:hike:red', 'red', 'trip:hike:red'],
    ['trip', '', 'trip:hike'], ['', '', 'hike'], ['', 'red', 'red']
  ])('derives member ownership from %s and group %s', (ownerId, groupId, expected) => {
    const { navigate, menu } = popup();
    navigate({ type: 'chatResource', resourceType: 'Members', ownerId, subEvent,
      group: groupId ? { id: groupId, canManage: true } : undefined,
      item: { id: 'room', channelType: groupId ? 'groupSubEvent' : 'subEvent' } });
    expect(menu.requestActivitiesNavigation).toHaveBeenCalledWith(expect.objectContaining({
      type: 'members', ownerId: expected, ownerType: groupId ? 'group' : 'subEvent'
    }));
  });

  it('does not open a pending service chat after switching accounts', async () => {
    const { open, view, profile, activities } = popup();
    const card = await open();
    const opening = view.openResourceServiceChat(card, new Event('click'));
    profile.activeUserProfile.set(bob);
    await opening;
    expect(activities.ensureEventChatPopupLoaded).toHaveBeenCalledOnce();
    expect(activities.openStackedEventChat).not.toHaveBeenCalled();
  });

  it('drops organizer lookup after the resource popup closes', async () => {
    const { open, view, events, activities, users } = popup();
    const card = { type: 'Members', title: 'Members' };
    expect(view.resolveResourceReportTarget(card)).toBeNull();
    await view.openResourceServiceChat(card, new Event('click'));
    await open();
    expect(view.resolveResourceReportTarget(card)).toBeNull();
    events.peekKnownRecordById.mockReturnValue({ creatorUserId: 'bob' });
    const opening = view.openResourceServiceChat(card, new Event('click'));
    view.closeResourcePopup();
    await opening;
    expect(users.warmCachedUsers).toHaveBeenCalledOnce();
    expect(activities.ensureEventChatPopupLoaded).not.toHaveBeenCalled();
  });

  it('aggregates supplies across 300 owners with one read per contribution and no cross-event totals', async () => {
    const { view, open, store } = popup();
    const card = asset({ id: 'water', type: 'Supplies', title: 'Water' });
    await open(state(card), { type: 'Supplies' });
    const rows = Array.from({ length: 300 }, (_, i) => {
      const id = 'water-' + i;
      const owner = 'owner-' + i;
      const entry = { id: 'entry-' + i, userId: owner, quantity: 1, addedAtIso: start };
      return state(asset({ id, type: 'Supplies', ownerUserId: owner }), { capacityMin: 2 }, {
        assetOwnerUserId: owner, supplyContributionEntriesByAssetId: { [id]: [entry], water: [entry] }
      });
    });
    store.setVisibleResourceStates([state(card), ...rows, { ...rows[0], ownerId: 'elsewhere' }]);
    const other = store.visibleResourceStates()[290];
    const raw = other.supplyContributionEntriesByAssetId;
    const read = vi.fn(() => raw);
    Object.defineProperty(other, 'supplyContributionEntriesByAssetId', { get: read });
    const cards = view.resourceCards();
    expect(cards).toHaveLength(301);
    expect(cards[0]).toMatchObject({ sourceAssetId: 'water', accepted: 300 });
    expect(cards[300]).toMatchObject({ sourceAssetId: 'water-299', accepted: 1 });
    expect(read).toHaveBeenCalledOnce();
    expect(view.subEventAssetCapacityMetrics(store.popupContextRef()!.subEvent, 'Supplies')).toMatchObject({
      joined: 600, capacityMin: 601
    });
    expect(read).toHaveBeenCalledOnce();
  });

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
    expect(view.resourceListModel()).toMatchObject({ canAssign: false, items: [{ title: 'Van' }] });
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

  it('routes main-event and plain stage members without a group and ignores an empty target', async () => {
    const { view, menu, resources, activities, navigate } = popup();
    await view.openFromSubEventResourceRequest({ type: 'Members' }, 0);
    expect(menu.requestActivitiesNavigation).not.toHaveBeenCalled();
    await view.openFromSubEventResourceRequest({ type: 'Members', ownerId: 'trip', subEventId: 'main',
      runtimeKind: 'MAIN_EVENT', eventId: 'trip' }, 0);
    expect(menu.requestActivitiesNavigation).toHaveBeenLastCalledWith(expect.objectContaining({
      type: 'members', ownerType: 'event', ownerId: 'trip', subEventId: '', subtitle: 'Event',
      acceptedMembers: 0, pendingMembers: 0, capacityTotal: 0, canManage: false, viewOnly: undefined
    }));
    await view.openFromSubEventResourceRequest({ type: 'Members', ownerId: 'trip', parentTitle: ' Trip ' }, 0);
    expect(menu.requestActivitiesNavigation).toHaveBeenLastCalledWith(expect.objectContaining({
      ownerId: 'trip', subEventId: '', subtitle: 'Trip', metricIdentity: ''
    }));
    navigate({ type: 'eventEditorMembers', ownerId: 'trip' });
    expect(activities.ensureEventMembersPopupLoaded).toHaveBeenCalled();
    expect(resources.querySubEventResourceScope).not.toHaveBeenCalled();
  });

  it('resolves chat member owners with no cached channel metadata', () => {
    const { navigate, menu } = popup();
    navigate({ type: 'chatResource', item: { id: 'room' }, resourceType: 'Members', subEvent: { id: 'hike' } });
    expect(menu.requestActivitiesNavigation).toHaveBeenLastCalledWith(expect.objectContaining({
      ownerId: 'hike', ownerType: 'subEvent', subtitle: 'Members', parentOwnerId: 'hike'
    }));
    navigate({ type: 'chatResource', item: { id: 'room', title: 'Trip' }, resourceType: 'Members',
      subEvent: { id: 'hike' }, group: { id: 'red' } });
    expect(menu.requestActivitiesNavigation).toHaveBeenLastCalledWith(expect.objectContaining({
      ownerId: 'red', subtitle: 'Trip', viewOnly: true
    }));
  });

  it('skips missing chat scope ids and discards a mismatched stage reply', async () => {
    const { navigate, store, resources } = popup();
    const chat = { type: 'chatResource', item: { title: 'Trip' }, resourceType: 'Transport', subEvent };
    navigate(chat);
    navigate({ ...chat, ownerId: 'trip', subEvent: { id: '' } });
    expect(resources.querySubEventResourceScope).not.toHaveBeenCalled();
    resources.querySubEventResourceScope.mockResolvedValueOnce({ viewerState: state(asset(), {}, { ownerId: 'else' }),
      visibleStates: [state()] });
    navigate({ ...chat, ownerId: 'trip' });
    await Promise.resolve();
    expect(resources.querySubEventResourceScope).toHaveBeenCalledOnce();
    expect(store.visibleResourceStates()).toEqual([]);
    expect(store.assignedAssetIdsByKey['hike:Transport']).toBeUndefined();
  });

  it('retains the first accommodation address and skips unresolved assignment ids', async () => {
    const { open, view } = popup();
    const room = asset({ id: 'room', type: 'Accommodation', routes: [' ', ' Central ', 'Back'] });
    const card = await open(state(room, {}, { assetAssignmentIds: { Accommodation: ['missing', 'room'] } }),
      { type: 'Accommodation' });
    expect(view.resourceCards()).toHaveLength(1);
    expect(card).toMatchObject({ sourceAssetId: 'room', routes: ['Central'] });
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

  it('reuses card positions across counter updates and reads the directory only for legacy requests', () => {
    const { view, users, assets, store } = popup();
    const profiles = signal([alice, { ...bob, name: 'Alice' }]);
    users.peekCachedUsers.mockImplementation(() => profiles());
    assets.setAssetCards([asset()]);
    store.popupContextRef.set({ ownerId: 'trip', subEvent, fallbackCardsByType: {} } as any);
    const before = view.resourceInfoCardConverterOptions({});
    expect(before.assetsByIdentity.get('Transport:car')?.title).toBe('Van');
    expect(view.resourceInfoCardConverterOptions({ trip: {} }).assetsByIdentity).toBe(before.assetsByIdentity);
    expect(view.requestUserId(request())).toBe('alice');
    expect(users.peekCachedUsers).not.toHaveBeenCalled();
    const legacy = request({ userId: '', initials: 'B' });
    const batch = asset({ requests: Array.from({ length: 300 }, (_, id) => ({ ...legacy, id: String(id) })) });
    expect(view.assignedBorrowRequestsForCards(batch, 'hike', 'bob')).toHaveLength(300);
    expect(users.peekCachedUsers).toHaveBeenCalledOnce();
    profiles.set([alice, bob]);
    expect(view.assignedBorrowRequestsForCards(batch, 'hike', 'bob')).toHaveLength(0);
    expect(view.assignedBorrowRequestsForCards(batch, 'hike', 'alice')).toHaveLength(300);
    expect(view.requestUserId(legacy)).toBe('alice');
    expect(view.requestUserId({ ...legacy, name: 'unknown' })).toBe('booking');
    expect(users.peekCachedUsers).toHaveBeenCalledTimes(2);
    assets.setAssetCards([asset({ title: 'Updated' })]);
    expect(view.resourceInfoCardConverterOptions({}).assetsByIdentity.get('Transport:car')?.title).toBe('Updated');
  });

  it('resolves a whole member batch from one directory snapshot, preserving legacy name matches', () => {
    const { view, users } = popup();
    users.peekCachedUsers.mockReturnValue([alice, { ...bob, name: 'Alice' }]);
    const requests = Array.from({ length: 300 }, (_, id) => request({ id: String(id), userId: '', initials: 'B' }));
    users.peekCachedUsers.mockClear();
    const members = view.assetMemberEntries(asset({ requests }), null);
    expect(users.peekCachedUsers).toHaveBeenCalledOnce();
    expect(members[299].userId).toBe('bob');
    expect(users.warmCachedUsers).toHaveBeenCalledWith(Array(300).fill('bob'));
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
  it('uses the same request index until the server replaces the array or changes the scope', () => {
    const { view, store, users } = popup();
    const context = { ownerId: 'trip', subEvent, fallbackCardsByType: {} } as any;
    store.popupContextRef.set(context);
    const requests = Array.from({ length: 300 }, (_, id) => request({ id: String(id), userId: 'guest' + id }));
    const item = asset({ requests });
    const check = vi.spyOn(view, 'isSubEventScopedAssetRequest');
    expect(view.findAssignedAssetJoinRequest(item, 'hike', 'guest298')?.id).toBe('298');
    expect(view.findBorrowedAssetRequest(item, 'hike', 'guest299', ' 299 ')?.id).toBe('299');
    expect(view.findBorrowedAssetRequest(item, 'hike', 'guest298', '299')).toBeNull();
    expect(view.findBorrowedAssetRequest(item, 'hike', 'guest298', 'unknown')).toBeNull();
    expect(view.assignedAssetReservationRequest(item, 'hike', null, '299')?.id).toBe('299');
    expect(view.assignedAssetReservationRequest(item, 'hike', 'guest298', 'unknown')).toBeNull();
    expect(view.assetRequestsForView(item, 'hike', 'bob', 'trip', '299')).toEqual([requests[299]]);
    expect(view.assetRequestsForView(item, 'hike', null, 'trip', 'gone')).toEqual([]);
    expect(check).toHaveBeenCalledTimes(300);
    expect(users.peekCachedUsers).not.toHaveBeenCalled();
    const updated = asset({ requests: [request({ id: 'later', userId: 'guest299', status: 'pending' })] });
    expect(view.findBorrowedAssetRequest(updated, 'hike', 'guest299')?.status).toBe('pending');
    expect(view.findBorrowedAssetRequest(updated, 'elsewhere', 'guest299')).toBeNull();
    store.popupContextRef.set({ ...context, ownerId: 'other' });
    expect(view.findBorrowedAssetRequest(item, 'hike', 'guest299')).toBeNull();
  });

  it('keeps the first reservation per manager, the first non-manual join and explicit request order', () => {
    const { view, store } = popup();
    store.popupContextRef.set({ ownerId: 'trip', subEvent, fallbackCardsByType: {} } as any);
    const manual = request({ requestKind: 'manual', id: 'manual' });
    const invite = request({ requestKind: 'invite', id: 'invite' });
    const applied = request({ id: 'z', booking: { ...manual.booking, inventoryApplied: true } });
    const pending = request({ id: 'a', status: 'pending' });
    const other = request({ id: 'other', booking: { ...manual.booking, eventId: 'different' } });
    const item = asset({ requests: [other, manual, invite, applied, pending] });
    expect(view.findAssignedAssetJoinRequest(item, 'hike').id).toBe('invite');
    expect(view.findBorrowedAssetRequest(item, 'hike').id).toBe('z');
    expect(view.findBorrowedAssetRequest(item, 'hike', 'alice', 'manual')).toBeNull();
    expect(view.assignedAssetReservationRequest(item, 'hike', 'alice').id).toBe('manual');
    expect(view.assignedAssetReservationRequest(item, 'hike', 'missing').id).toBe('z');
    expect(view.assignedAssetReservationRequest(asset({ requests: [manual] }), 'hike').id).toBe('manual');
    expect(view.assignedBorrowRequestsForCards(item, 'hike', 'alice').map((r: any) => r.id)).toEqual(['a', 'z']);
    expect(view.findBorrowedAssetRequest(item, 'hike').id).toBe('z');
    expect(view.assetMemberCounts(item, 'hike', null)).toEqual({ accepted: 3, pending: 1 });
    expect(view.assignedAssetShareMemberCount(item, 'hike', 'other', null)).toBe(2);
  });

  it('keeps pending manager requests out of individual bookings and separates a synthetic manager', () => {
    const { view, store } = popup();
    store.popupContextRef.set({ ownerId: 'trip', subEvent, fallbackCardsByType: {} } as any);
    const pending = request({ userId: 'bob', status: 'pending' });
    const direct = asset({ requests: [pending] });
    expect(view.assetRequestsForView(direct, 'hike', 'bob', 'trip', pending.id)).toEqual([]);
    expect(view.assetRequestsForView(direct, 'hike', 'bob')).toMatchObject([
      { id: 'manual:hike:car', userId: 'bob', status: 'accepted' }
    ]);
    const accepted = asset({ requests: [request({ userId: 'bob' })] });
    expect(view.assetRequestsForView(accepted, 'hike', 'bob')).toMatchObject([{ id: 'booking' }]);
    expect(view.assetRequestsForView(asset({ ownerUserId: '', requests: [pending] }), 'hike', 'bob'))
      .toEqual([pending]);
    expect(view.assetRequestsForView(asset({ ...direct, ownerReleasedAtIso: start }), 'hike', 'bob'))
      .toEqual([pending]);
    expect(view.assetRequestsForView(asset({ ownerUserId: '' }), 'hike', 'bob')).toMatchObject([
      { userId: 'bob', status: 'pending' }
    ]);
  });

  it('saves the assigned quantity once and removes the reservation when the event releases it', async () => {
    const { view, assets, store, catalog } = popup();
    const car = asset();
    assets.setAssetCards([car]);
    store.popupContextRef.set({ ownerId: 'trip', parentTitle: 'Trip', subEvent } as any);
    store.assignedAssetIdsByKey['hike:Transport'] = ['car'];
    store.assignedAssetSettingsByKey['hike:Transport'] = state(car, { quantity: 2 }).assetSettingsByType.Transport;
    view.syncSubEventManualAssetRequests(subEvent, true);
    await Promise.resolve();
    const saved = assets.findAsset('car')!;
    expect(saved.requests).toMatchObject([{ id: expect.stringMatching(/^manual:hike:car:/), booking: { quantity: 2 } }]);
    expect(catalog.saveOwnedAssetRequests).toHaveBeenCalledExactlyOnceWith('alice', 'car', saved.requests);
    expect(catalog.saveOwnedAsset).not.toHaveBeenCalled();
    view.syncSubEventManualAssetRequests(subEvent, true);
    expect(assets.findAsset('car')).toBe(saved);
    expect(catalog.loadOwnedAssetDetailById).not.toHaveBeenCalled();
    store.assignedAssetIdsByKey['hike:Transport'] = [];
    view.syncSubEventManualAssetRequests(subEvent);
    expect(assets.findAsset('car')?.requests).toEqual([]);
    expect(assets.assetListReloadRevision()).toBe(2);
  });

  it('reuses card keys for chat links and membership updates until the assignments change', async () => {
    const { view, openChat, store, activity } = popup();
    const cars = Array.from({ length: 300 }, (_, id) => asset({ id: 'car-' + id }));
    await openChat(state(cars[0], {}, {
      assetAssignmentIds: { Transport: cars.map(car => car.id) },
      fallbackAssetCardsByType: { Transport: cars }
    }));
    const last = view.resourceCards()[299];
    const build = vi.spyOn(view, 'resourceCardsForType');
    const change = { assetId: 'car-299', userId: 'alice', eventId: 'trip', subEventId: 'hike' };
    store.resourceAssetViewIdRef.set('car-299');
    expect(view.resourceAssetView()?.card).toBe(last);
    store.resourceAssetViewIdRef.set(last.id);
    expect(view.resourceAssetView()?.card).toBe(last);
    view.applyAssignedAssetMemberStatusChange('Transport', { ...change, assetId: 'unknown' });
    view.applyAssignedAssetMemberStatusChange('Accommodation', change);
    view.applyAssignedAssetMemberStatusChange('Transport', { ...change, userId: 'bob' });
    expect(activity.cacheActivityMemberStatusChange).not.toHaveBeenCalled();
    view.applyAssignedAssetMemberStatusChange('Transport', change);
    expect(activity.cacheActivityMemberStatusChange).toHaveBeenCalledExactlyOnceWith(change,
      expect.objectContaining({ capacityTotal: last.capacityTotal }));
    expect(build).not.toHaveBeenCalled();
    store.setVisibleResourceStates([state(cars[0])]);
    expect(view.resourceAssetView()).toBeNull();
    expect(view.resourceCards()).toHaveLength(1);
    expect(build).toHaveBeenCalledOnce();
  });

  it('removes the previous card key when another owner supplies the same assignment', async () => {
    const { view, openChat, store } = popup();
    await openChat();
    store.setVisibleResourceStates([state(), state(asset({ title: 'Updated' }), {}, { assetOwnerUserId: 'bob' })]);
    store.resourceAssetViewIdRef.set('subevent-alice-car');
    expect(view.resourceAssetView()).toBeNull();
    store.resourceAssetViewIdRef.set('subevent-bob-car');
    expect(view.resourceAssetView().card.title).toBe('Updated');
    expect(view.resourceCards()).toHaveLength(1);
  });

  it('numbers individual bookings chronologically and keeps their quantities and statuses separate', async () => {
    const { view, openChat, activity, menu, store } = popup();
    const card = asset({ requests: [
      request({ status: 'pending', id: 'later', requestedAtIso: end }),
      request({ id: 'first', booking: { ...request().booking, quantity: 2 } }),
      request({ id: 'other', booking: { ...request().booking, subEventId: 'other' } }),
      request({ id: 'denied', status: 'rejected' })
    ] });
    await openChat(state(card, { addedByUserId: 'alice' }));
    activity.publish({ id: 'car', eventId: 'trip', subEventId: 'hike', acceptedMembers: 9, pendingMembers: 0, capacityTotal: 9 });
    expect(view.resourceCards()).toMatchObject([
      { title: 'Van #1', sourceRequestId: 'first', capacityTotal: 8, accepted: 1, pending: 0 },
      { title: 'Van #2', sourceRequestId: 'later', capacityTotal: 4, accepted: 0, pending: 1 }
    ]);
    expect(view.popupSummary()).toBe('1 members · 1 pending');
    const second = view.resourceListModel().items[1];
    store.resourceAssetViewIdRef.set('car');
    expect(view.resourceAssetView().card.sourceRequestId).toBe('first');
    store.resourceAssetViewIdRef.set(second.id);
    expect(view.resourceAssetView().card.sourceRequestId).toBe('later');
    await view.openAssetMembersPopup(second);
    expect(menu.requestActivitiesNavigation).toHaveBeenCalledWith(expect.objectContaining({
      assetRequestId: 'later', members: [expect.objectContaining({ id: 'later' })], pendingMembers: 1, acceptedMembers: 0
    }));
  });

  it('forwards a zero member delta without resolving assignment settings or incrementing the parent counter', async () => {
    const { view, open, store, activity } = popup();
    await open();
    const settings = vi.spyOn(store, 'visibleAssignmentSettings');
    const before = store.subEventResourceMetricsUpdate();
    activity.cacheActivityMemberStatusChange.mockReturnValue({ id: 'car', pendingMembers: 0, updatedMs: 1 });
    view.applyAssignedAssetMemberStatusChange('Transport', membership('accepted'));
    expect(activity.emitActivityMembersSync).toHaveBeenCalledWith({ id: 'car', pendingMembers: 0 });
    expect(activity.emitActivityResourceMemberDeltaSync).toHaveBeenCalledWith(expect.objectContaining({
      assetId: 'car', acceptedMemberDelta: 0, pendingMemberDelta: 0, capacityMinDelta: 0, capacityMaxDelta: 0
    }));
    expect(store.subEventResourceMetricsUpdate()).toBe(before);
    expect(settings).not.toHaveBeenCalled();
  });

  it('resolves totals for assignments before opening the visible stage', () => {
    const { store, view, assets } = popup();
    assets.setAssetCards([asset(), asset({ type: 'Supplies', id: 'water' })]);
    store.assignedAssetIdsByKey['hike:Transport'] = ['car'];
    store.assignedAssetIdsByKey['hike:Supplies'] = ['water'];
    store.setSupplyContributionEntries('hike', 'water', [{ quantity: 3 }] as any);
    expect(view.subEventAssetCapacityMetrics(subEvent, 'Transport')).toMatchObject({ capacityMax: 4, pending: 0 });
    expect(view.subEventAssetCapacityMetrics(subEvent, 'Supplies')).toEqual({
      joined: 3, pending: 0, capacityMin: 0, capacityMax: 4
    });
  });

  it('only uses member and removal updates from this event and subevent', async () => {
    const { open, activity, view } = popup();
    await open(state(asset(), { routeEnabled: false, quantity: 2 }));
    const sync = { id: 'car', eventId: 'trip', subEventId: 'hike', acceptedMembers: 3, pendingMembers: 2, capacityTotal: 4 };
    activity.publish({ ...sync, subEventId: 'other' });
    const list = view.resourceListModel();
    const row = list.rowView(list.items[0]);
    expect(row().card).toMatchObject({ accepted: 1, pending: 0, routes: [], capacityTotal: 8 });
    expect(view.popupSummary()).toBe('1 members');
    activity.publish(sync);
    expect(row().card).toMatchObject({ accepted: 3, pending: 2 });
    expect(view.popupSummary()).toBe('3 members · 2 pending');
    activity.publish({ ...sync, resourceAssignmentRemoved: true });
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
    const child = TestBed.createComponent(EventSupplyContributionsPopupComponent).componentInstance;
    resources.replaceSubEventResourceState.mockImplementation(async next => next);
    child['openBringDialog']();
    child['confirmBringDialog']();
    await vi.waitFor(() => expect(store.bringDialogRef()).toBeNull());
    expect(view.resourceCards()[0].accepted).toBe(4);
    expect(store.supplyPopupRef()?.accepted).toBe(4);
    expect(resources.replaceSubEventResourceState).toHaveBeenCalledOnce();
    const saved = view.buildPopupResourceState(store.popupContextRef());
    expect(saved.assetAssignmentIds.Supplies).toEqual(['water']);
    expect(saved.supplyContributionEntriesByAssetId.water).toHaveLength(2);
    expect(saved.supplyContributionEntriesByAssetId.water).toEqual(expect.arrayContaining([
      expect.objectContaining({ quantity: 2, userId: 'alice' }),
      expect.objectContaining({ quantity: 1, userId: 'alice' })
    ]));
  });

  it('ignores actions for missing assets, member cards and closed resources', async () => {
    const { view, open, store, assets, dialogs, menu, events, catalog } = popup();
    const card = await open();
    const missing = { ...card, sourceAssetId: 'missing' };
    const members = { ...card, type: 'Members' };
    for (const row of [missing, members, { ...card, sourceAssetId: '' }]) {
      view.join(row, new Event('click'));
      view.leave(row, new Event('click'));
      view.requestDeleteResourceCard(row, new Event('click'));
      view.openResourceAssetView(row, 'edit');
      view.openSupplyContributionsPopup(row);
      view.onResourceCardMenuAction(row, { actionId: 'paymentSummary' });
    }
    await view.openAssetMembersPopup(missing);
    expect(view.assignedAssetRuntimeAssignmentState('hike', members, asset())).toBeNull();
    view.closeResourcePopup();
    await view.openAssetMembersPopup(card);
    view.openInitialExplorePopup();
    view.syncSubEventManualAssetRequests(subEvent, true);
    view.syncPopupSubEventMetrics();
    view.toggleAssignedAssetJoinPolicy('optional');
    await view.confirmAssignedAssetJoin();
    expect(store.assignedAssetJoinDialogRef()).toBeNull();
    expect(store.supplyPopupRef()).toBeNull();
    expect(assets.openAssetEditorEdit).not.toHaveBeenCalled();
    expect(dialogs.open).not.toHaveBeenCalled();
    expect(events.loadCheckoutPaymentAudit).not.toHaveBeenCalled();
    expect(menu.requestActivitiesNavigation).not.toHaveBeenCalled();
    expect(catalog.saveOwnedAsset).not.toHaveBeenCalled();
  });

  it('respects released owners and legacy locally owned cards when granting management', async () => {
    const { view, open, assets } = popup();
    await open();
    const owned = asset({ ownerUserId: 'alice' });
    expect(view.canManageAssignedAssetMembers(owned, 'hike')).toBe(true);
    expect(view.canManageAssignedAssetMembers(owned, 'hike', '')).toBe(false);
    expect(view.canManageAssignedAssetMembers({ ...owned, ownerReleasedAtIso: start }, 'hike')).toBe(false);
    assets.setAssetCards([owned]);
    expect(view.isAssetOwnedByActiveUser(asset({ ownerUserId: '' }))).toBe(true);
    expect(view.isAssetOwnedByActiveUser(asset({ id: 'foreign', ownerUserId: '' }))).toBe(false);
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
    const totals = { acceptedMembers: 1, pendingMembers: 1 };
    params.onMembersChanged([{ status: 'accepted' }, { status: 'pending' }], undefined, totals);
    params.onMembersChanged([], { status: 'accepted' }, totals);
    view.closeResourcePopup();
    params.onMembersChanged([], undefined, { acceptedMembers: 0, pendingMembers: 0 });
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
  it('submits the policy choices shown by the loaded editor when summary policies changed', async () => {
    const { view, open, checkout, catalog, assets, store } = popup();
    const card = await open(state(asset({ policies, policiesEnabled: true })));
    const detail = asset({ policiesEnabled: true, policies: [
      { ...policies[0], id: 'new-terms' }, { ...policies[1], id: 'new-extra' }
    ] });
    catalog.loadOwnedAssetDetailById.mockResolvedValueOnce(detail);
    view.join(card, new Event('click'));
    await Promise.resolve();
    expect(assets.applyAssetEditorForm).toHaveBeenCalledOnce();
    expect(checkout().acceptedPolicyIds).toEqual(['new-terms']);
    checkout().onPolicyToggle('new-extra');
    checkout().onPolicyToggle('optional');
    expect(checkout().acceptedPolicyIds).toEqual(['new-terms', 'new-extra']);
    catalog.applyMemberStatusChange.mockResolvedValue(membership('pending'));
    checkout().onFooterItemSelect('join-confirm', new Event('click'));
    await vi.waitFor(() => expect(store.assignedAssetJoinDialogRef()).toBeNull());
    expect(catalog.applyMemberStatusChange.mock.calls[0][0].request.booking.acceptedPolicyIds)
      .toEqual(['new-terms', 'new-extra']);
  });

  it.each(['account', 'replacement', 'closed', 'other id', 'offline'])(
    'does not apply an unrelated or unavailable join detail after %s', async reason => {
      const { view, open, checkout, catalog, profile, assets, store } = popup();
      const card = await open(state(asset({ policies, policiesEnabled: true })));
      if (reason === 'offline') catalog.loadOwnedAssetDetailById.mockRejectedValueOnce(new Error('offline'));
      else catalog.loadOwnedAssetDetailById.mockResolvedValueOnce(asset({ id: reason === 'other id' ? 'other' : 'car' }));
      view.join(card, new Event('click'));
      if (reason === 'account') profile.activeUserProfile.set(bob);
      if (reason === 'closed') view.closeResourcePopup();
      if (reason === 'replacement') assets.isCurrentAssetEditorLoad.mockReturnValue(false);
      await Promise.resolve();
      expect(assets.applyAssetEditorForm).not.toHaveBeenCalled();
      expect(assets.setAssetEditorLoading).toHaveBeenCalledTimes(reason === 'replacement' ? 0 : 1);
      if (reason === 'account') {
        expect(view.canSubmitAssignedAssetJoin()).toBe(false);
        await view.confirmAssignedAssetJoin();
        expect(catalog.applyMemberStatusChange).not.toHaveBeenCalled();
      }
      if (reason === 'offline') {
        expect(checkout().acceptedPolicyIds).toEqual(['required']);
        checkout().onFooterItemSelect('join-cancel', new Event('click'));
        expect(store.assignedAssetJoinDialogRef()).toBeNull();
      }
    }
  );

  it('ignores a late policy refresh while the assignment is pending', async () => {
    const { view, open, catalog, store, checkout } = popup();
    const card = await open(state(asset({ policies })));
    catalog.loadOwnedAssetDetailById.mockResolvedValueOnce(asset());
    view.join(card, new Event('click'));
    const busy = { ...store.assignedAssetJoinDialogRef()!, busy: true };
    store.assignedAssetJoinDialogRef.set(busy);
    await Promise.resolve();
    expect(store.assignedAssetJoinDialogRef()).toBe(busy);
    checkout().onClose();
    expect(store.assignedAssetJoinDialogRef()).toBeNull();
  });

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

  it('retains the active viewer and checkout when confirming a delayed withdrawal', async () => {
    const { view, open, dialogs, catalog, profile, store, activity } = popup();
    const card = await open(state(asset({ requests: [request()] })));
    view.leave(card, new Event('click'));
    const { onConfirm } = dialogs.open.mock.calls[0][0];
    profile.activeUserProfile.set(bob);
    await expect(onConfirm()).rejects.toThrow('active member');
    expect(catalog.applyMemberStatusChange).not.toHaveBeenCalled();
    profile.activeUserProfile.set(alice);
    catalog.applyMemberStatusChange.mockResolvedValue(membership('deleted'));
    const leaving = onConfirm();
    profile.activeUserProfile.set(bob);
    view.join(card, new Event('click'));
    const replacement = store.assignedAssetJoinDialogRef();
    await leaving;
    expect(activity.cacheActivityMemberStatusChange).not.toHaveBeenCalled();
    expect(store.assignedAssetJoinDialogRef()).toBe(replacement);
  });

  it('closes the matching join review after the member leaves', async () => {
    const { view, open, dialogs, catalog, store, assets } = popup();
    const card = await open(state(asset({ requests: [request()] })));
    view.join(card, new Event('click'));
    view.leave(card, new Event('click'));
    catalog.applyMemberStatusChange.mockResolvedValue(membership('deleted'));
    await dialogs.open.mock.calls[0][0].onConfirm();
    expect(store.assignedAssetJoinDialogRef()).toBeNull();
    expect(assets.closeAssetEditor).toHaveBeenCalledOnce();
  });

  it('handles a missing source between displaying and submitting a join request', async () => {
    const { view, store, open, catalog, assets } = popup();
    const card = await open();
    view.join(card, new Event('click'));
    const dialog = store.assignedAssetJoinDialogRef()!;
    const changed = { ...dialog, sourceAssetId: 'missing' };
    store.assignedAssetJoinDialogRef.set(changed);
    view.toggleAssignedAssetJoinPolicy('optional');
    expect(view.canSubmitAssignedAssetJoin()).toBe(false);
    await view.confirmAssignedAssetJoin();
    expect(store.assignedAssetJoinDialogRef()?.error).toContain('no longer available');
    expect(catalog.applyMemberStatusChange).not.toHaveBeenCalled();
    view.selectAssignedAssetTakeOverPaymentMethod({ id: 'm' });
    view.openScopedAssetTakeOver(card, asset(), '');
    view.openScopedAssetTakeOver(card, asset(), 'bob');
    await view.openAssignedAssetJoinCheckoutEditor(card, asset(), dialog);
    expect(assets.openAssetEditorEdit).toHaveBeenCalledOnce();
  });

  it('only offers withdrawal for the current member and scope', async () => {
    const { activity, view, dialogs, open } = popup();
    const card = await open();
    for (const change of [{ userId: 'bob' }, { assetId: 'truck' }, { eventId: 'other' }, { subEventId: 'other' }, {}]) {
      activity.publish({ id: 'car', acceptedMembers: 0, pendingMembers: 1, capacityTotal: 4,
        memberStatusChange: { ...membership('pending', change), status: 'pending', previousStatus: null } });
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
  async function takeover(amount = 12, currency = 'EUR', pricing?: object) {
    const harness = popup();
    const { open, menu, view, catalog } = harness;
    const source = asset({ requests: [request({ booking: { ...request().booking,
      previousTotalAmount: amount, currency, acceptedPolicyIds: ['optional', 'old'] } })], pricing,
      policies, policiesEnabled: true });
    const card = await open(state(source));
    await view.openAssetMembersPopup(card);
    const members = menu.requestActivitiesNavigation.mock.calls[0][0] as any;
    expect(members.canTakeOverAsset).toBe(true);
    members.onTakeOverAsset();
    expect(catalog.loadOwnedAssetDetailById).not.toHaveBeenCalled();
    return { ...harness, source, startAgain: members.onTakeOverAsset, confirm: () => view.confirmScopedAssetTakeOver(source) };
  }

  it('uses the asset currency when the booking currency is blank and the stage is undated', async () => {
    const { view, source, store, provider, checkout, confirm, events } =
      await takeover(12, ' ', { currency: 'EUR', enabled: true, mode: 'fixed', basePrice: 12 });
    expect(checkout().pricingPreview.currency).toBe('EUR');
    const context = { ...store.popupContextRef(), subEvent: { id: 'hike' } };
    const dialog = { ...store.assignedAssetJoinDialogRef(), paymentMethod: { id: 'saved' } };
    provider.paymentProviderId.set(null as any);
    expect(view.assignedAssetJoinCheckoutState(source, dialog, context).pricingPreview.currency).toBe('EUR');
    expect(view.scopedAssetTakeOverCheckoutRequest(source, dialog, context, 'alice')).toMatchObject({
      currency: 'EUR', paymentMethodId: null, lineItems: [{ detail: 'Asset responsibility takeover' }],
      pricingSummaryRows: [{ detail: null }]
    });
    expect(view.scopedAssetTakeOverCheckoutRequest(asset(), { ...dialog, takeOverCurrency: undefined }, context, 'alice').currency).toBe('USD');
    await confirm();
    expect(events.saveCheckoutBasket).toHaveBeenCalledWith(expect.objectContaining({ currency: 'EUR' }));
  });

  it('uses the default currency only when the booking and asset provide none', async () => {
    const { checkout } = await takeover(12, '');
    expect(checkout().pricingPreview.currency).toBe('USD');
  });

  it('blocks takeover without a previous manager or a current stage', async () => {
    const { view, confirm, store, events } = await takeover();
    const dialog = { ...store.assignedAssetJoinDialogRef()!, previousManagerUserId: undefined };
    store.assignedAssetJoinDialogRef.set(dialog);
    await confirm();
    expect(events.saveCheckoutBasket).not.toHaveBeenCalled();
    store.popupContextRef.set(null);
    view.toggleAssignedAssetJoinPolicy('optional');
    expect(store.assignedAssetJoinDialogRef()).toBe(dialog);
  });

  it('ignores a stale takeover confirmation and a payment method change after the card disappears', async () => {
    const { checkout, confirm, assets, events, store, catalog } = await takeover();
    const before = checkout();
    store.setVisibleResourceStates([]);
    store.popupContextRef.set({ ...store.popupContextRef()!, fallbackCardsByType: {} });
    assets.setAssetCards([]);
    before.onPaymentMethodChange({ id: 'm' });
    expect(checkout()).toBe(before);
    await confirm();
    before.onClose();
    await confirm();
    expect(events.saveCheckoutBasket).not.toHaveBeenCalled();
    expect(catalog.applyMemberStatusChange).not.toHaveBeenCalled();
  });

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

  it('keeps an accepted transfer when only the checkout result fails to sync', async () => {
    const { provider, confirm, catalog, events, store, activity } = await takeover();
    provider.paymentProviderId.set('');
    const report = vi.spyOn(TestBed.inject(ErrorHandler), 'handleError').mockImplementation(() => {});
    const offline = new Error('offline');
    catalog.applyMemberStatusChange.mockResolvedValueOnce(membership('accepted'));
    events.updateCheckoutBasketState.mockRejectedValueOnce(offline).mockResolvedValue(null);
    await confirm();
    await confirm();
    expect(events.updateCheckoutBasketState).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      sourceId: 'car', userId: 'alice', checkoutState: 'confirmed', resultState: 'succeeded'
    }));
    expect(report).toHaveBeenCalledWith(offline);
    expect(store.assignedAssetJoinDialogRef()).toBeNull();
    expect(activity.cacheActivityMemberStatusChange).toHaveBeenCalledOnce();
    await confirm();
    expect(catalog.applyMemberStatusChange).toHaveBeenCalledOnce();
  });

  it.each(['method', 'confirm', 'cancel', 'policy', 'close'])('ignores an obsolete takeover %s callback for the same asset', async action => {
    const { view, checkout, startAgain, store, events } = await takeover();
    const previous = checkout();
    view.closeAssignedAssetJoinDialog();
    startAgain();
    const current = store.assignedAssetJoinDialogRef();
    if (action === 'method') previous.onPaymentMethodChange({ id: 'expired' });
    else if (action === 'policy') previous.onPolicyToggle('optional');
    else if (action === 'close') previous.onClose();
    else previous.onFooterItemSelect('join-' + action, new Event('click'));
    expect(store.assignedAssetJoinDialogRef()).toBe(current);
    expect(events.saveCheckoutBasket).not.toHaveBeenCalled();
  });

  it('does not reprice the entire reservation list for an agreed takeover amount', async () => {
    const { view, startAgain } = await takeover();
    view.closeAssignedAssetJoinDialog();
    const quote = vi.spyOn(PricingBuilder, 'resolveAssetBorrowPricing');
    startAgain();
    expect(quote).not.toHaveBeenCalled();
  });

  it('ignores a replaced authorization and always closes its provider window', async () => {
    const { confirm, events, checkout, payment, catalog, view, startAgain } = await takeover();
    await confirm();
    checkout().onPaymentMethodChange({ id: 'm' });
    events.authorizeCheckout.mockResolvedValue({ id: 'old' });
    payment.openProviderWindow.mockReturnValue('window');
    const authorizing = confirm();
    view.closeAssignedAssetJoinDialog();
    startAgain();
    await authorizing;
    expect(payment.completeCustomerAction).not.toHaveBeenCalled();
    expect(payment.closeProviderWindow).toHaveBeenCalledWith('window');
    expect(catalog.applyMemberStatusChange).not.toHaveBeenCalled();
    expect(checkout().phase).toBe('review');
  });

  it('stops before transferring when the viewer changes during provider interaction', async () => {
    const { confirm, events, checkout, payment, profile, catalog } = await takeover();
    await confirm();
    checkout().onPaymentMethodChange({ id: 'm' });
    events.authorizeCheckout.mockResolvedValue({ id: 'session' });
    payment.completeCustomerAction.mockImplementation(async () => profile.activeUserProfile.set(bob));
    await confirm();
    expect(catalog.applyMemberStatusChange).not.toHaveBeenCalled();
    expect(payment.closeProviderWindow).toHaveBeenCalledOnce();
  });

  it('does not apply the former manager payment totals to another profile', async () => {
    const { checkout, catalog, profile, activity, resources } = await takeover(0);
    catalog.applyMemberStatusChange.mockResolvedValue(membership('accepted', {
      paymentTotals: { incoming: { count: 7 }, outgoing: { count: 3 }, all: { count: 10 } }
    }));
    checkout().onFooterItemSelect('join-confirm', new Event('click'));
    expect(catalog.applyMemberStatusChange).toHaveBeenCalledOnce();
    profile.activeUserProfile.set(bob);
    await Promise.resolve();
    expect(profile.patchActiveUserProfile).not.toHaveBeenCalled();
    expect(activity.cacheActivityMemberStatusChange).not.toHaveBeenCalled();
    expect(resources.querySubEventResourceScope).toHaveBeenCalledOnce();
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
  it('uses the standalone explorer scope before a viewer is identified', () => {
    const { navigate, profile, store } = popup();
    profile.activeUserProfile.set({ ...alice, id: '' });
    navigate({ type: 'assetExplore' });
    expect(store.assetExplorePopupRef()?.subEventId).toBe('asset-explore-user');
  });

  it('drops stale assignments when there is no fallback catalog for that type', () => {
    const { view, store } = popup();
    view.seedAssignmentsFromRequest('hike', { Transport: ['gone'] }, {});
    expect(store.assignedAssetIdsByKey[store.assetAssignmentKey('hike', 'Transport')]).toEqual([]);
  });

  it('opens the read-only join editor for supplies without an owner or route', async () => {
    const { open, view, store, checkout, catalog, assets } = popup();
    const card = await open();
    const source = asset({ type: 'Supplies', ownerUserId: undefined });
    const dialog = { sourceAssetId: 'car', mode: 'join', busy: true, acceptedPolicyIds: [] };
    store.assignedAssetJoinDialogRef.set(dialog as any);
    await view.openAssignedAssetJoinCheckoutEditor({ ...card, type: 'Supplies' }, source, dialog);
    expect(assets.openAssetEditorEdit).toHaveBeenCalledWith(expect.objectContaining({ runtimeRoute: null, loading: false }));
    expect(checkout().footerItems[1]).toMatchObject({ label: 'asset.borrow.sending.request', disabled: true });
    expect(catalog.loadOwnedAssetDetailById).not.toHaveBeenCalled();
  });

  it.each(['alice', undefined])('requires an identified owner to remove an unclaimed asset (owner %s)', async owner => {
    const { open, view, dialogs, resources } = popup();
    const card = await open(state(asset({ ownerUserId: undefined }), { addedByUserId: 'alice' }));
    view.requestDeleteResourceCard({ ...card, assetOwnerUserId: owner }, new Event('click'));
    resources.removeSubEventResourceAssignment.mockResolvedValue(state(asset(), {}, { assetAssignmentIds: {} }));
    const { onConfirm } = dialogs.open.mock.calls[0][0];
    if (!owner) {
      await expect(onConfirm()).rejects.toThrow('Unable to remove');
      expect(resources.removeSubEventResourceAssignment).not.toHaveBeenCalled();
      return;
    }
    await onConfirm();
    expect(resources.removeSubEventResourceAssignment).toHaveBeenCalledWith(expect.objectContaining({
      assetOwnerUserId: owner
    }));
  });

  it.each(['EUR', undefined])('uses the asset currency %s for incomplete booking receipts', async currency => {
    const { open, view, checkout, events, store } = popup();
    const booking = { ...request().booking, paymentSessionId: 'live' };
    const pricing = currency ? { currency, enabled: true, mode: 'fixed', basePrice: 40 } : undefined;
    const source = asset({ requests: [request({ booking })], pricing });
    const card = await open(state(source, { addedByUserId: 'alice' }));
    // Legacy fallback cards can reach the popup before DTO normalization.
    store.setVisibleResourceStates([]);
    store.popupContextRef.set({ ...store.popupContextRef()!, fallbackCardsByType: { Transport: [source] } });
    events.loadCheckoutPaymentAudit.mockResolvedValue({ amount: NaN, currency: ' ' });
    await view.openBorrowedAssetPaymentSummary(card);
    expect(checkout()).toMatchObject({ acceptedPolicyIds: [], pricingPreview: { totalAmount: 0, currency: currency ?? 'USD' } });
  });

  it('orders bookings once per list and refreshes the share count for new bookings and managers', () => {
    const { view, store } = popup();
    store.popupContextRef.set({ ownerId: 'trip', subEvent, fallbackCardsByType: {} } as any);
    const requests = Array.from({ length: 300 }, (_, i) => request({ id: String(300 + i), userId: 'bob',
      requestedAtIso: new Date(Date.parse(start) - i * 1000).toISOString() }));
    const item = asset({ requests });
    const rows = view.assignedBorrowRequestsForCards(item, 'hike', 'bob');
    expect(rows[0]).toBe(requests[299]);
    expect(view.assignedBorrowRequestsForCards(item, 'hike', 'bob')).toBe(rows);
    expect(view.findBorrowedAssetRequest(item, 'hike', 'bob')).toBe(requests[0]);
    const read = vi.spyOn(view, 'assetRequestsForView');
    expect(view.assignedAssetShareMemberCount(item, 'hike', 'bob', null)).toBe(1);
    expect(view.assignedAssetShareMemberCount(item, 'hike', 'alice', null)).toBe(2);
    expect(read).toHaveBeenCalledOnce();
    const updated = asset({ ownerUserId: undefined, requests: [request()] });
    expect(view.assignedBorrowRequestsForCards(updated, 'hike', 'bob')).toEqual([]);
    expect(view.assignedAssetShareMemberCount(updated, 'hike', 'alice', null)).toBe(1);
    expect(view.assignedAssetShareMemberCount(updated, 'hike', 'alice', 'bob')).toBe(2);
  });

  it('resolves empty stage and owner metadata without leaking the previous member scope', () => {
    const { view, events } = popup();
    expect(view.memberOwnerIdFromParts('trip', null)).toBe('trip');
    expect(view.resourceMemberParent({ ownerId: '', subEvent: {} })).toEqual({ ownerId: '', ownerType: 'subEvent' });
    expect(view.subEventFromResourceRequest({})).toBeNull();
    expect(view.resourceInfoCardConverterOptions()).toMatchObject({ eventCreatorUserId: null, context: null });
    expect(events.peekKnownRecordById).not.toHaveBeenCalled();
    expect(view.assignedResourceCardRoutes(asset({ type: 'Supplies', routes: ['A'] }), null)).toEqual([]);
  });

  it('keeps unscoped and unrelated updates out of the parent counters and skips an identical notification', async () => {
    const { view, open, activity, store } = popup();
    await open(state(asset({ capacityTotal: 0, ownerUserId: '' }), { addedByUserId: '', capacityMin: 0 }));
    const context = store.popupContextRef()!;
    const sync = { id: 'car', acceptedMembers: 3, pendingMembers: 2, capacityTotal: 4 };
    expect(view.assignedAssetMembersSync('car', context, { car: sync })).toBeNull();
    activity.publish({ ...sync, eventId: 'other', subEventId: 'hike' });
    expect(view.subEventAssetCapacityMetrics(context.subEvent, 'Transport')).toMatchObject({ pending: 0, capacityMax: 0 });
    view.syncPopupSubEventMetrics({ syncManualAssetRequests: false });
    const first = store.subEventResourceMetricsUpdate();
    view.syncPopupSubEventMetrics({ syncManualAssetRequests: false });
    expect(store.subEventResourceMetricsUpdate()).toBe(first);
    activity.cacheActivityMemberStatusChange.mockReturnValue({ id: 'car', acceptedMembers: 0, pendingMembers: 0 });
    view.applyAssignedAssetMemberStatusChange('Transport', membership('deleted', { resourceAssignmentRemoved: true }));
    const delta = activity.emitActivityResourceMemberDeltaSync.mock.lastCall![0];
    expect(delta).toMatchObject({ assetId: 'car', resourceAssignmentRemoved: true });
    expect([delta.acceptedMemberDelta, delta.pendingMemberDelta, delta.capacityMinDelta, delta.capacityMaxDelta]
      .every(value => value === 0)).toBe(true);
  });

  it('rejects a missing source and keeps submitted route values when an older response omits settings', async () => {
    const { view, open, assets, resources, store } = popup();
    const card = await open(state(asset(), { addedByUserId: 'alice' }));
    view.openResourceAssetView(card, 'edit');
    const { onSave } = assets.openAssetEditorEdit.mock.calls[0][0].runtimeAssignment;
    const values = { quantity: 1, routeEnabled: true, routes: [' Station ', 'Station'] };
    resources.replaceSubEventResourceState.mockImplementationOnce(async next => ({ ...next, assetSettingsByType: {} }));
    await expect(onSave(values)).resolves.toEqual({ quantity: 1, routeEnabled: true, routes: ['Station'] });
    store.setVisibleResourceStates([]);
    store.popupContextRef.set({ ...store.popupContextRef()!, fallbackCardsByType: {} });
    await expect(onSave(values)).rejects.toThrow('Unable to save');
    expect(resources.replaceSubEventResourceState).toHaveBeenCalledOnce();
  });

  it('uses the owner and capacity defaults for a legacy card without assignment metadata', async () => {
    const { view, assets, store, menu } = popup();
    assets.setAssetCards([asset({ ownerUserId: undefined, capacityTotal: 0 })]);
    store.popupContextRef.set({ ownerId: 'trip', subEvent: { id: 'hike', name: '' }, fallbackCardsByType: {} } as any);
    await view.openAssetMembersPopup({ sourceAssetId: 'car', type: 'Transport' });
    expect(menu.requestActivitiesNavigation).toHaveBeenCalledWith(expect.objectContaining({
      assetOwnerUserId: '', capacityMin: 0, subtitle: 'Van · Sub Event'
    }));
  });

  it('uses the assignment index for display and snapshots the edited fallback exactly once on save', async () => {
    const { view, open, assets, store, resources } = popup();
    const card = await open(state(asset(), { addedByUserId: 'alice' }));
    view.openResourceAssetView(card, 'edit');
    const { onSave } = assets.openAssetEditorEdit.mock.calls[0][0].runtimeAssignment;
    const clone = vi.spyOn(AssetCardBuilder, 'resourceDetail');
    store.setVisibleResourceStates([]);
    expect(view.resourceCards()[0].title).toBe('Van');
    const displayCopies = clone.mock.calls.length;
    clone.mockClear();
    resources.replaceSubEventResourceState.mockImplementationOnce(async next => next);
    const saving = onSave({ quantity: 1, routeEnabled: true, routes: ['A', 'C'] });
    const savedCopies = clone.mock.calls.length;
    await saving;
    expect({ displayCopies, savedCopies }).toEqual({ displayCopies: 0, savedCopies: 1 });
    const sent = resources.replaceSubEventResourceState.mock.calls[0][0];
    expect(sent.fallbackAssetCardsByType.Transport).toMatchObject([{ id: 'car' }]);
    expect(sent.assetSettingsByType.Transport.car.routes).toEqual(['A', 'C']);
  });

  it('rejects a stale route edit if the assignment was removed in the same stage', async () => {
    const { view, open, assets, store, resources } = popup();
    const card = await open(state(asset(), { addedByUserId: 'alice' }));
    view.openResourceAssetView(card, 'edit');
    const { onSave } = assets.openAssetEditorEdit.mock.calls[0][0].runtimeAssignment;
    store.assignedAssetIdsByKey[store.assetAssignmentKey('hike', 'Transport')] = [];
    resources.replaceSubEventResourceState.mockImplementationOnce(async next => next);
    await expect(onSave({ quantity: 1, routeEnabled: true, routes: ['A'] })).rejects.toThrow('Unable to save');
    expect(resources.replaceSubEventResourceState).not.toHaveBeenCalled();
  });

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

  it('resolves each assignment list once per save and only the active type for an empty chat scope', async () => {
    const { view, open, store, assets } = popup();
    const van = asset({ capacityTotal: 4, requests: [request(), request({ id: 'outside',
      booking: { ...request().booking, subEventId: 'other' } })] });
    await open(state(van, { capacityMax: 7 }));
    const resolve = vi.spyOn(store, 'resolveAssignedAssetIds');
    const context = store.popupContextRef()!;
    const saved = view.buildPopupResourceState(context);
    expect(resolve).toHaveBeenCalledTimes(3);
    const [snapshot] = saved.fallbackAssetCardsByType.Transport;
    expect(snapshot.requests).toMatchObject([{ id: 'booking' }]);
    snapshot.requests[0].booking.quantity = 9;
    expect(context.fallbackCardsByType.Transport?.[0].requests[0].booking?.quantity).toBe(1);
    assets.setAssetCards([asset({ capacityTotal: 10 })]);
    store.setVisibleResourceStates([]);
    resolve.mockClear();
    expect(view.resourceCards()[0].sourceAssetId).toBe('car');
    expect(resolve).toHaveBeenCalledOnce();
    expect(view.buildPopupResourceState(context).assetSettingsByType.Transport.car.capacityMax).toBe(4);
    expect(view.buildPopupResourceState({ ...context, ownerId: ' ' })).toBeNull();
  });

  it('saves normalized stops and clamps the quantity while preserving unrelated reservations', async () => {
    const { view, open, assets, resources, catalog, store } = popup();
    const unrelated = request({ id: 'later', booking: { ...request().booking, startAtIso: end,
      endAtIso: '2030-07-12T16:00:00', subEventId: 'camp' } });
    const motor = asset({ ownerUserId: 'alice', requests: [unrelated] });
    assets.setAssetCards([motor]);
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
    const saved = catalog.saveOwnedAssetRequests.mock.calls[0][2];
    expect(saved).toMatchObject([{ requestKind: 'manual', booking: { quantity: 2 } }, { id: 'later' }]);
    await runtimeAssignment.onSave(change);
    expect(catalog.saveOwnedAssetRequests).toHaveBeenCalledOnce();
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
    assets.setAssetCards([supply]);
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
    expect(catalog.saveOwnedAssetRequests.mock.calls[0][2]).toMatchObject([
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
    assets.setAssetCards([car, asset({ id: 'bike' })]);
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

  it('rejects a stale confirmation when the same stage is reopened', async () => {
    const { view, open, dialogs, resources, openChat } = popup();
    const card = await open(state(asset(), { addedByUserId: 'alice' }));
    view.onResourceCardMenuAction(card, { actionId: 'delete' });
    await openChat();
    await expect(dialogs.open.mock.calls[0][0].onConfirm()).rejects.toThrow('Unable to remove');
    expect(resources.removeSubEventResourceAssignment).not.toHaveBeenCalled();
  });

  it('leaves reservations untouched on an unrelated removal response or viewer change', async () => {
    const { view, open, dialogs, resources, assets, profile } = popup();
    const retire = vi.spyOn(assets, 'retireScopedAssetRequests');
    const card = await open(state(asset(), { addedByUserId: 'alice' }));
    view.onResourceCardMenuAction(card, { actionId: 'delete' });
    const { onConfirm } = dialogs.open.mock.calls[0][0];
    resources.removeSubEventResourceAssignment.mockResolvedValueOnce(state(asset(), {}, { subEventId: 'camp' }))
      .mockResolvedValueOnce(state(asset(), {}, { assetAssignmentIds: {} }));
    await expect(onConfirm()).rejects.toThrow('Unable to remove');
    const removal = onConfirm();
    profile.activeUserProfile.set(bob);
    await removal;
    expect(retire).not.toHaveBeenCalled();
    expect(view.resourceCards()).toHaveLength(1);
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
    expect(store.supplyContributionEntries('hike', 'water')).toEqual([]);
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
    assets.setAssetCards([card]);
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

  it('keeps cached assets on failure, retries and never replaces an edit with the old catalog', async () => {
    const { view, assets, catalog, profile } = popup();
    const cached = asset({ title: 'Cached' });
    catalog.peekOwnedAssetsByUser.mockReturnValue([cached]);
    catalog.queryOwnedAssetsByUser.mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce([asset({ title: 'Old' })]).mockResolvedValueOnce([asset({ title: 'New' })]);
    profile.activeUserProfile.set({ ...alice, id: '' });
    view.hydrateOwnedAssetsForResourcePopup();
    expect(catalog.queryOwnedAssetsByUser).not.toHaveBeenCalled();
    profile.activeUserProfile.set(alice);
    view.hydrateOwnedAssetsForResourcePopup();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(assets.findAsset('car')?.title).toBe('Cached');
    view.hydrateOwnedAssetsForResourcePopup();
    assets.replaceAssetCard(asset({ title: 'Edit' }), { mutation: true });
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(assets.findAsset('car')?.title).toBe('Edit');
    view.hydrateOwnedAssetsForResourcePopup();
    view.hydrateOwnedAssetsForResourcePopup();
    await vi.waitFor(() => expect(assets.findAsset('car')?.title).toBe('New'));
    view.hydrateOwnedAssetsForResourcePopup();
    expect(catalog.queryOwnedAssetsByUser).toHaveBeenCalledTimes(3);
  });

  it('does not clone the cached catalog again while the same owner has loaded cards', async () => {
    const { open, assets, catalog, view } = popup();
    assets.setAssetCards(Array.from({ length: 300 }, (_, id) => asset({ id: String(id) })));
    await open();
    view.hydrateOwnedAssetsForResourcePopup();
    expect(catalog.peekOwnedAssetsByUser).not.toHaveBeenCalled();
    expect(catalog.queryOwnedAssetsByUser).toHaveBeenCalledOnce();
    expect(assets.assetCards()).toHaveLength(300);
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
    expect(assets.assetCards()).toMatchObject([{ id: 'cached' }]);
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

  it('rejects route edits if the asset owner scope disappears before save', async () => {
    const { view, open, assets, store, resources } = popup();
    const card = await open(state(asset(), { addedByUserId: 'alice' }));
    view.openResourceAssetView(card, 'edit');
    const { onSave } = assets.openAssetEditorEdit.mock.calls[0][0].runtimeAssignment;
    store.popupContextRef.set({ ...store.popupContextRef()!, assetOwnerUserId: ' ' });
    await expect(onSave({ quantity: 1, routeEnabled: true, routes: ['A', 'B'] })).rejects.toThrow('Unable to save');
    expect(resources.replaceSubEventResourceState).not.toHaveBeenCalled();
  });

  it('keeps route edits with their original viewer before and after the request', async () => {
    const { view, open, assets, profile, resources, store } = popup();
    const card = await open(state(asset(), { addedByUserId: 'alice' }));
    view.openResourceAssetView(card, 'edit');
    const { onSave, onChange } = assets.openAssetEditorEdit.mock.calls[0][0].runtimeAssignment;
    const change = { quantity: 2, routeEnabled: true, routes: ['A', 'C'] };
    resources.replaceSubEventResourceState.mockImplementation(async next => next);
    const saving = onSave(change);
    profile.activeUserProfile.set(bob);
    onChange(2);
    await saving;
    expect(assets.setAssetEditorRuntimeAssignmentState).not.toHaveBeenCalled();
    await expect(onSave(change)).rejects.toThrow('Unable to save');
    expect(resources.replaceSubEventResourceState).toHaveBeenCalledOnce();
    expect(store.subEventResourceMetricsUpdate()).toBeNull();
    expect(view.resourceCards()[0].routes).toEqual(['A', 'B']);
  });

  it.each([null, { ownerId: 'other' }, { subEventId: 'camp' }, { assetOwnerUserId: 'bob' }])(
    'reports a failed route save for an unexpected result %o without clearing the assignment', async response => {
      const { view, open, assets, resources, store } = popup();
      const card = await open(state(asset(), { addedByUserId: 'alice' }));
      view.openResourceAssetView(card, 'edit');
      const { onSave } = assets.openAssetEditorEdit.mock.calls[0][0].runtimeAssignment;
      resources.replaceSubEventResourceState.mockImplementation(async next => response && { ...next, ...response });
      await expect(onSave({ quantity: 2, routeEnabled: true, routes: ['New'] })).rejects.toThrow('Unable to save');
      expect(view.resourceCards()[0].routes).toEqual(['A', 'B']);
      expect(store.subEventResourceMetricsUpdate()).toBeNull();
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

  it('falls back to the stage range and price rows for a legacy booking without amount or dates', async () => {
    const { view, open, checkout, events } = popup();
    const booking = { eventId: 'trip', subEventId: 'hike', startAtIso: ' ', endAtIso: '', acceptedPolicyIds: ['terms'] };
    const pricing = { enabled: true, mode: 'fixed', basePrice: 12, currency: 'EUR' };
    const card = await open(state(asset({ pricing, requests: [request({ booking })] }), { addedByUserId: 'alice' }));
    await view.openBorrowedAssetPaymentSummary(card);
    expect(events.loadCheckoutPaymentAudit).not.toHaveBeenCalled();
    expect(checkout()).toMatchObject({
      availableQuantity: 1, dateRange: { startAt: start, endAt: end }, acceptedPolicyIds: ['terms'],
      pricingPreview: { currency: 'EUR', rows: [expect.objectContaining({ key: 'base', amount: 12 })] }
    });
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

  it.each(['closed', 'account', 'new editor'])('does not open a late payment summary after %s', async reason => {
    const { view, open, assets, profile } = popup();
    const booking = { ...request().booking, paymentSessionId: 'session' };
    const card = await open(state(asset({ requests: [request({ booking })] }), { addedByUserId: 'alice' }));
    const opening = view.openBorrowedAssetPaymentSummary(card);
    if (reason === 'closed') view.closeResourcePopup();
    if (reason === 'account') profile.activeUserProfile.set(bob);
    if (reason === 'new editor') assets.assetFormLoadGeneration.set(42);
    await opening;
    expect(assets.openAssetEditorEdit).not.toHaveBeenCalled();
  });

  it('uses the recorded quantity, dates and total without repricing a legacy audit missing both row arrays', async () => {
    const { view, open, checkout, assets, events } = popup();
    const booking = { ...request().booking, paymentSessionId: 'original', totalAmount: 25, currency: 'EUR' };
    const card = await open(state(asset({ requests: [request({ booking })] }), { addedByUserId: 'alice' }));
    const repricing = vi.spyOn(PricingBuilder, 'resolveAssetBorrowPricing');
    const range = { bookingStartAtIso: '2030-07-14T11:00:00', bookingEndAtIso: '2030-07-14T19:00:00' };
    events.loadCheckoutPaymentAudit.mockResolvedValue({ ...range, bookingQuantity: 3, amount: 0, currency: 'GBP' });
    await view.openBorrowedAssetPaymentSummary(card);
    expect(repricing).not.toHaveBeenCalled();
    expect(assets.openAssetEditorEdit.mock.calls[0][0].runtimeAssignment).toMatchObject({ quantity: 3, quantityMax: 3 });
    expect(checkout()).toMatchObject({
      dateRange: { startAt: range.bookingStartAtIso, endAt: range.bookingEndAtIso },
      availableQuantity: 3, pricingPreview: { totalAmount: 0, currency: 'GBP', rows: [{ amount: 0, currency: 'GBP' }] }
    });
  });

  it('does not reprocess 300 assignments when one pending count changes', async () => {
    const { view, open, store, activity } = popup();
    const cards = Array.from({ length: 300 }, (_, i) => asset({ id: 'car-' + i }));
    const rows = cards.map(card => state(card));
    await open(rows[0]);
    store.setVisibleResourceStates(rows);
    const list = view.resourceListModel();
    expect(list.items).toHaveLength(300);
    const settings = vi.spyOn(store, 'visibleAssignmentSettings');
    const original = list.items;
    const visible = original.slice(0, 18).map(list.rowView);
    const before = visible.map((read: () => unknown) => read());
    const changed = { id: 'car-5', eventId: 'trip', subEventId: 'hike', acceptedMembers: 3, pendingMembers: 2, capacityTotal: 4 };
    activity.publish(changed);
    const updated = view.resourceListModel();
    expect(updated.filterCounts.Transport).toBe(2);
    expect(view.popupSummary()).toBe('302 members · 2 pending');
    expect(settings).not.toHaveBeenCalled();
    expect(updated.items === list.items).toBe(true);
    visible.forEach((read: () => any, i: number) => {
      if (i === 5) expect(read().card).toMatchObject({ accepted: 3, pending: 2 });
      else expect(read()).toBe(before[i]);
    });
    activity.publish({ ...changed, pendingMembers: 1 });
    activity.publish({ ...changed, pendingMembers: 4 });
    expect(view.popupSummary()).toBe('302 members · 4 pending');
    activity.publish({ ...changed, id: 'unrelated' });
    expect(view.popupSummary()).toBe('302 members · 4 pending');
    activity.publish({ ...changed, subEventId: 'other' });
    expect(view.popupSummary()).toBe('300 members');
    expect(settings).not.toHaveBeenCalled();
    activity.publish(changed);
    activity.publish({ ...changed, id: 'car-6' });
    expect(view.popupSummary()).toBe('304 members · 4 pending');
    activity.publish({ ...changed, resourceAssignmentRemoved: true });
    expect(view.resourceCards()).toHaveLength(299);
    activity.publish(changed);
    expect(view.resourceCards()).toHaveLength(300);
  });

  it('keeps the parent stack and forwards failed outlet commands to the application error handler', async () => {
    const { view, fixture } = popup();
    expect(view.resourceSourceAssetCards().size).toBe(0);
    expect(view.membersPopupOutletInputs()).toEqual({ parentZIndex: 2600 });
    fixture.componentRef.setInput('parentZIndex', 3000);
    expect(view.membersPopupOutletInputs()).toEqual({ parentZIndex: 3100 });
    const error = new Error('unavailable');
    const report = vi.spyOn(view.actionErrors, 'handleError').mockImplementation(() => undefined);
    vi.spyOn(view, 'openAssetMembersPopup').mockRejectedValue(error);
    vi.spyOn(view, 'confirmAssignedAssetJoin').mockRejectedValue(error);
    const event = new Event('click');
    view.handleResourcePopupOutletActionRequest({ kind: 'assetViewMembers', view: { card: asset() }, event });
    view.handleResourcePopupOutletActionRequest({ kind: 'assignedAssetJoinConfirm', event });
    await Promise.resolve();
    expect(report).toHaveBeenCalledTimes(2);
    expect(report).toHaveBeenCalledWith(error);
  });

  it('keeps supply requests independent of membership badges and handles legacy empty contributions', async () => {
    const { view, open, store, activity } = popup();
    const card = await open(state(asset({ id: 'water', type: 'Supplies', routes: undefined }),
      { capacityMin: 0, routes: undefined }), { type: 'Supplies' });
    const read = view.resourceListModel().rowView(card);
    activity.publish({ id: 'water', eventId: 'trip', subEventId: 'hike', acceptedMembers: 2, pendingMembers: 9, capacityTotal: 4 });
    expect(read().card).toMatchObject({ accepted: 2, pending: card.pending });
    expect(read().infoCard.mediaEnd.pendingCount).toBe(card.pending);
    view.openResourceBadgeDetails({ ...card, assetOwnerUserId: undefined, capacityTotal: undefined });
    expect(store.supplyPopupRef()).toMatchObject({
      assetOwnerUserId: 'alice', accepted: 0, capacityMin: 0, capacityTotal: 0
    });
  });

  it('keeps legacy cards shareable without resolving a missing source as a booking or a member', async () => {
    const { view, open, assets, invites, events, dialogs, store } = popup();
    const card = { ...await open(), id: 'legacy', sourceAssetId: undefined };
    expect(view.resourceListModel().rowView(card)().card).toBe(card);
    view.onResourceCardMenuAction(card, { actionId: 'shareAsset' });
    expect(invites.openExternalInvitePopup).toHaveBeenCalledWith('asset', 'legacy', 'Van', 'alice', 'Transport');
    await view.openBorrowedAssetPaymentSummary(card);
    await view.openReadonlyResourceAssetEditor(card);
    view.onResourceCardMenuAction(card, { actionId: 'unknown' });
    view.openResourceBadgeDetails({ ...card, type: 'Members' });
    expect(events.loadCheckoutPaymentAudit).not.toHaveBeenCalled();
    expect(assets.openAssetEditorEdit).not.toHaveBeenCalled();
    expect(dialogs.open).not.toHaveBeenCalled();
    expect(store.supplyPopupRef()).toBeNull();
    events.peekKnownRecordById.mockReturnValue({ creatorUserId: 'bob' });
    expect(view.resolveResourceReportTarget(card)).toMatchObject({ userId: 'bob', ownerType: 'event' });
    expect(view.resolveResourceReportTarget({ ...card, type: 'Supplies' })).toMatchObject({ userId: 'bob' });
  });

  it('keeps duplicate request ids stable, orders undated borrowings by id and tolerates missing ownership', async () => {
    const { view, open } = popup();
    const first = request({ id: 'z', requestedAtIso: '' });
    const second = request({ id: 'a', requestedAtIso: 'bad-date' });
    const source = asset({ ownerUserId: undefined, capacityTotal: undefined, requests: [first, second] });
    await open(state(source, { addedByUserId: 'alice' }));
    expect(view.resourceCards()).toMatchObject([
      { sourceRequestId: 'a', capacityTotal: 0 }, { sourceRequestId: 'z', capacityTotal: 0 }
    ]);
    const duplicate = asset({ requests: [first, { ...first, userId: 'other' }] });
    expect(view.scopedRequestById(duplicate, 'hike', 'z')).toBe(first);
    expect(view.isAssetOwnedByActiveUser(source)).toBe(false);
  });

  it('keeps group capacity and pending fallbacks independent of unrelated resource types', () => {
    const { view } = popup();
    const original = {
      suppliesPending: 4, suppliesCapacityMin: 2, suppliesCapacityMax: 7,
      accommodationPending: 1, accommodationCapacityMin: 3, accommodationCapacityMax: 9
    };
    expect(view.applyGroupScopedAssetSnapshot(original, 'Supplies', {})).toEqual(original);
    expect(view.applyGroupScopedAssetSnapshot(original, 'Accommodation', {})).toEqual(original);
    expect(view.applyGroupScopedAssetSnapshot(original, 'Supplies', { pending: 0, capacityMax: 6 }))
      .toEqual({ ...original, suppliesPending: 0, suppliesCapacityMax: 6 });
    const pricing = { enabled: true, mode: 'fixed', currency: 'EUR', basePrice: 3 };
    const copy = view.cloneSubEvent({ pricing });
    expect(copy.pricing).not.toBe(pricing);
    expect(copy.pricing.basePrice).toBe(3);
  });

  it('resolves route defaults from the source card when the assignment has no route settings', () => {
    const { view } = popup();
    const source = asset();
    const card = { ...source, routes: [], id: 'legacy' };
    expect(view.assignedAssetRuntimeRouteState('hike', card, source)).toMatchObject({
      routeEnabled: true, routes: ['A', 'B'], editable: false
    });
    expect(view.assignedAssetRuntimeAssignmentState('hike', card, source)).toMatchObject({ editable: false });
    expect(view.assignedAssetRuntimeRouteState('hike', card, { ...source, id: undefined })).toBeNull();
    expect(view.assignedAssetRuntimeAssignmentState('hike', card, { ...source, id: undefined })).toBeNull();
    expect(view.assignedAssetRuntimeRouteState('hike', card, { ...source, routes: [] })).toMatchObject({
      routeEnabled: false, routes: []
    });
  });

  it('uses the accommodation city for a missing street and skips empty map targets', () => {
    const { view } = popup();
    const link = vi.spyOn(window, 'open').mockReturnValue(null);
    const card = { type: 'Accommodation', routes: ['  '], city: 'New York' };
    view.openResourceMap(card);
    view.openResourceMap({ ...card, city: ' ' });
    expect(link).toHaveBeenCalledOnce();
    expect(link.mock.calls[0][0]).toContain('search/?api=1&query=New%20York');
  });

  it('ignores a stale takeover command after the parent popup closes', async () => {
    const { view, open, menu, store } = popup();
    const source = asset({ requests: [request({ booking: { ...request().booking, previousTotalAmount: 12 } })] });
    const card = await open(state(source));
    await view.openAssetMembersPopup(card);
    const members = menu.requestActivitiesNavigation.mock.calls[0][0] as any;
    view.closeResourcePopup();
    members.onTakeOverAsset();
    expect(store.assignedAssetJoinDialogRef()).toBeNull();
  });

  it('handles empty rosters, missing identities and unscoped counts without requesting unnamed users', () => {
    const { view, users } = popup();
    expect(view.assetMemberEntries(asset(), null)).toEqual([]);
    expect(users.peekCachedUsers).not.toHaveBeenCalled();
    const source = asset({ requests: [
      request({ status: 'pending', id: 'guest', name: 'Unknown', userId: '' }),
      request({ status: 'accepted', id: ' ', name: '', userId: '' }),
      request({ status: 'deleted', id: 'left', userId: 'left' })
    ] });
    expect(view.assetMemberCounts(source, '', null)).toEqual({ accepted: 1, pending: 1 });
    expect(view.assetMemberEntries(source, null)[0].userId).toBe('guest');
    expect(view.assignedAssetShareMemberCount(source, 'hike', '', null)).toBe(1);
    expect(view.assignedAssetShareMemberCount(source, 'hike', 'alice', null)).toBe(2);
    expect(view.resolveAssignedAssetJoinPricing(source, { id: 'hike' }, 'alice')).toMatchObject({
      totalAmount: 0, shareAmount: 0, shareMemberCount: 2
    });
    expect(view.subEventDisplayName(null)).toBe('');
  });

  it('creates independent manual assignment ids without native randomUUID', () => {
    const { view } = popup();
    vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) });
    try {
      const first = view.newManualAssignmentRequestId('hike', 'car');
      expect(first).toMatch(/^manual:hike:car:/);
      expect(view.newManualAssignmentRequestId('hike', 'car')).not.toBe(first);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('falls back to the event and stage for reservations without dates', () => {
    const { view } = popup();
    const overlap = (left: object, right: object) => view.assignedAssetRequestWindowsOverlap(left, right);
    const legacy = request({ booking: { eventId: 'trip', subEventId: 'hike' } });
    expect(overlap(legacy, request())).toBe(true);
    expect(overlap(request(), request({ booking: { eventId: 'trip' } }))).toBe(false);
    expect(overlap(request({ booking: { subEventId: 'hike' } }), legacy)).toBe(false);
    expect(overlap(request({ booking: { eventId: 'trip' } }), request())).toBe(false);
    expect(overlap(request(), request({ booking: undefined }))).toBe(false);
  });

  it('keeps a legacy standalone card visible without reloading under a missing owner', async () => {
    const { view, assets, catalog } = popup();
    const source = asset({ ownerUserId: undefined });
    vi.spyOn(view, 'activeUser').mockReturnValue({ ...alice, id: undefined });
    await view.openReadonlyStandaloneAssetEditor(source, ' ');
    expect(assets.openAssetEditorEdit).toHaveBeenCalledWith(expect.objectContaining({
      cardId: 'car', readOnly: true, loading: false
    }));
    expect(catalog.loadOwnedAssetDetailById).not.toHaveBeenCalled();
  });

  it('shows the recorded amount of a booking with no asset owner or detail endpoint', async () => {
    const { view, open, checkout, catalog, assets } = popup();
    const booking = { ...request().booking, totalAmount: 14, acceptedPolicyIds: ['terms'] };
    const source = asset({ ownerUserId: undefined, requests: [request({ booking })] });
    const card = await open(state(source, { addedByUserId: 'alice' }));
    await view.openReadonlyResourceAssetEditor(card);
    await view.openBorrowedAssetPaymentSummary(card);
    expect(assets.openAssetEditorEdit).toHaveBeenCalledTimes(2);
    expect(catalog.loadOwnedAssetDetailById).not.toHaveBeenCalled();
    expect(checkout()).toMatchObject({ acceptedPolicyIds: ['terms'], pricingPreview: { totalAmount: 14 } });
  });
});
