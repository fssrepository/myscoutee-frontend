import { UserProfileState } from '../../../../common/user-profile-state';
import { LocalContentModerationRepository } from '../content/content-moderation.repository';
import { LocalAssetRequestsRepository } from '../assets/asset-requests.repository';
import { LocalAssetsService } from '../../services/assets/assets.service';
import { LocalActivityMembersRepository } from '../events/activity-members.repository';
import { TestBed } from '@angular/core/testing';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import type { ActivityEventRecord } from '../../../../contracts/common/activity.interface';
import type { UserDto } from '../../../../contracts/accounts/workspace-user.interface';
import { ASSETS_TABLE_NAME, ASSET_REQUESTS_TABLE_NAME, type AssetRecord } from '../../entity/assets/asset.entity';
import { ACTIVITY_MEMBERS_TABLE_NAME, type ActivityMemberRecord } from '../../entity/common/activity.entity';
import { WorkspaceUsersRepository } from '../accounts/workspace-users.repository';
import { EVENTS_TABLE_NAME } from '../../entity/events/event.entity';
import { USERS_TABLE_NAME } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/accounts/user.entity';
import { type WorkspaceUserRecord } from '../../entity/accounts/workspace-user.entity';
import { LocalAssetsRepository } from '../assets/assets.repository';
import { LocalEventsRepository } from '../events/events.repository';

describe('Workspace explore boundaries', () => {
  let db: WorkspaceLocalMemoryDb;
  beforeEach(async () => {
    TestBed.configureTestingModule({});
    db = TestBed.inject(WorkspaceLocalMemoryDb);
    await db.resetStorage();
    const users: WorkspaceUserRecord[] = [
      user('viewer', 'Viewer'),
      {...user('viewer-a', 'Viewer A'), accountUserId: 'viewer', workspaceGroupId: 'group-a'},
      {...user('viewer-b', 'Viewer B'), accountUserId: 'viewer', workspaceGroupId: 'group-b'},
      user('owner', 'Owner'),
      {...user('host-a', 'Host A'), accountUserId: 'owner', workspaceGroupId: 'group-a'},
      {...user('host-b', 'Host B'), accountUserId: 'owner', workspaceGroupId: 'group-b'},
      {...user('host-private', 'Private Host'), accountUserId: 'owner', workspaceGroupId: 'unjoined-group'}
    ];
    const events = ['owner', 'host-a', 'host-b', 'host-private'].map(creatorUserId => ({
      ...eventRecord(), id: `event-${creatorUserId}`, creatorUserId, userId: creatorUserId,
      acceptedMemberUserIds: [], acceptedMembers: 0
    }));
    const assets: AssetRecord[] = ['public', 'private', 'mine'].map(id => ({
      id, type: 'Supplies', title: id, subtitle: '', city: 'Budapest', capacityTotal: 5,
      quantity: 5, details: '', imageUrl: '', sourceLink: '', ownerUserId: id === 'mine' ? 'viewer' : 'owner',
      visibility: id === 'private' ? 'Invitation only' : 'Public', status: 'A',
      requests: id === 'public' ? [{id: 'booking', userId: 'host-private', name: 'Private Host', initials: 'PH',
        gender: 'woman', status: 'accepted', note: '', booking: {eventId: 'event-host-private', quantity: 1}}] : [],
      createdMs: 0, updatedMs: 0, createdAtIso: '2030-01-01T00:00:00Z', updatedAtIso: '2030-01-01T00:00:00Z'
    }));
    db.write(state => ({...state,
      [USERS_TABLE_NAME]: {ids: users.map(u => u.id), byId: Object.fromEntries(users.map(u => [u.id, u]))},
      [EVENTS_TABLE_NAME]: {ids: events.map(e => e.id), byId: Object.fromEntries(events.map(e => [e.id, e]))},
      [ASSETS_TABLE_NAME]: {ids: assets.map(a => a.id), byId: Object.fromEntries(assets.map(a => [a.id, a])),
        idsByOwnerUserId: {owner: ['public', 'private'], viewer: ['mine']}}
    }));
  });
  afterEach(() => TestBed.resetTestingModule());

  it('keeps asset discovery and ownership unchanged across profiles, including bookings in an unjoined group', async () => {
    const assets = TestBed.inject(LocalAssetsRepository);
    for (const userId of ['viewer', 'viewer-a', 'viewer-b']) {
      expect((await assets.queryVisibleAssets({userId, type: 'Supplies'})).map(a => a.id)).toEqual(['public']);
      const page = assets.queryVisibleAssetsPage({userId, type: 'Supplies', page: 0, pageSize: 20});
      expect(page.items.map(a => a.id)).toEqual(['public']);
      expect(page.total).toBe(1);
      expect(assets.peekOwnedAssetsByUser(userId).map(a => a.id)).toEqual(['mine']);
    }
  });

  it('uses direct card and request keys without projecting other assets or rebuilding indexes', () => {
    const assets = TestBed.inject(LocalAssetsRepository);
    const state = db.read();
    const rebuild = vi.spyOn(state[ASSETS_TABLE_NAME].ids, 'map');
    const requests = vi.spyOn(state[ASSET_REQUESTS_TABLE_NAME].ids, 'map');
    const project = vi.spyOn(assets as any, 'readVisibleAssetRecords');
    const visible = vi.spyOn(assets as any, 'visibleToViewer');
    expect(assets.peekVisibleAssetById('viewer-a', 'Supplies', ' public ')?.id).toBe('public');
    expect(visible).toHaveBeenCalledOnce();
    expect(assets.peekVisibleAssetById('viewer', 'Transport', 'public')).toBeNull();
    expect(assets.peekVisibleAssetById('viewer', 'Supplies', 'private')).toBeNull();
    expect(assets.peekVisibleAssetById('viewer', 'Supplies', 'mine')).toBeNull();
    expect(assets.peekAssetById('public')?.id).toBe('public');
    expect(assets.peekAssetForMembershipById('public')?.id).toBe('public');
    expect(assets.peekAssetDetailForMembershipById('public')?.id).toBe('public');
    expect(assets.peekOwnedAssetsByUsers([' viewer-a ', 'viewer-b']).get('viewer-a')?.map(card => card.id)).toEqual(['mine']);
    for (const id of ['', 'none']) {
      expect(assets.peekVisibleAssetById('viewer', 'Supplies', id)).toBeNull();
      expect(assets.peekAssetById(id)).toBeNull();
      expect(assets.peekAssetForMembershipById(id)).toBeNull();
      expect(assets.peekAssetDetailForMembershipById(id)).toBeNull();
    }
    expect(rebuild).not.toHaveBeenCalled();
    expect(requests).not.toHaveBeenCalled();
    expect(project).not.toHaveBeenCalled();
  });

  it('limits explore to eligible owners and sorts a page once even with stale and repeated index entries', async () => {
    const assets = TestBed.inject(LocalAssetsRepository);
    const table = db.read()[ASSETS_TABLE_NAME];
    const byId = { ...table.byId };
    const ids = [...table.ids];
    const hiddenIds = Array.from({ length: 300 }, (_, i) => 'else-' + i);
    hiddenIds.forEach(id => {
      byId[id] = { ...byId['public'], ownerUserId: 'other', id };
      ids.push(id);
    });
    byId['van'] = { ...byId['public'], id: 'van', type: 'Transport' };
    byId['extra'] = { ...byId['public'], id: 'extra', quantity: 10, title: 'Extra' };
    ids.push('van', 'extra');
    db.write(state => ({ ...state, [ASSETS_TABLE_NAME]: { byId, ids,
      idsByOwnerUserId: { owner: ['public', 'public', 'mine', 'missing'], viewer: ['mine', 'private'], other: hiddenIds }
    } }));
    const affinity = vi.spyOn(assets as any, 'queryUserAffinity');
    const visible = vi.spyOn(assets as any, 'visibleToViewer');
    const query = { userId: 'viewer', type: 'Supplies' as const, pageSize: 1 };
    const page = assets.queryVisibleAssetsPage(query);
    expect(page.items.map(row => row.id)).toEqual(['extra']);
    expect(page.total).toBe(2);
    expect(visible).toHaveBeenCalledTimes(3);
    expect(assets.queryVisibleAssetsPage({ ...query, cursor: page.nextCursor }).items.map(row => row.id)).toEqual(['public']);
    expect(assets.queryVisibleAssetsPage({ ...query, page: 1 }).items.map(row => row.id)).toEqual(['public']);
    expect(assets.queryVisibleAssetsPage({ ...query, page: 1, cursor: '0' }).items.map(row => row.id)).toEqual(['extra']);
    expect(affinity).not.toHaveBeenCalled();
    expect((await assets.queryVisibleAssets(query)).map(row => row.id).sort()).toEqual(['extra', 'public']);
    expect(assets.peekOwnedAssetsByUsers(['viewer']).get('viewer')?.map(row => row.id)).toEqual(['mine']);
  });

  it('refreshes manager access after each write and transfers released inventory only to eligible accounts', async () => {
    const assets = TestBed.inject(LocalAssetsRepository);
    const all = vi.spyOn(TestBed.inject(WorkspaceUsersRepository), 'queryAllUsers');
    const members = () => db.read()[ACTIVITY_MEMBERS_TABLE_NAME];
    const id = 'public:manager:viewer';
    expect(await assets.makeAssetManager('viewer', 'public', 'owner')).toBeNull();
    expect(await assets.makeAssetManager('host-a', 'public', 'viewer')).toBeTruthy();
    expect(members().byId[id]).toMatchObject({role: 'Manager', status: 'accepted', managerGrantedByUserId: 'owner'});
    expect(await assets.makeAssetManager('owner', 'public', 'viewer')).toBeNull();
    expect(await assets.revokeAssetManager('owner', 'public', 'viewer')).toBeTruthy();
    expect(members().byId[id].role).toBe('Member');
    expect(await assets.revokeAssetManager('owner', 'public', 'viewer')).toBeNull();
    expect(await assets.makeAssetManager('owner', 'public', 'viewer')).toBeTruthy();
    expect(members().idsByOwnerKey['asset:public']).toEqual([id]);
    expect(await assets.takeOverOwnedAsset('viewer', 'public')).toBeNull();
    expect(await assets.leaveOwnedAsset('owner', 'public')).toBeTruthy();
    expect(await assets.leaveOwnedAsset('owner', 'public')).toBeNull();
    expect(assets.peekOwnedAssetsByUser('viewer-a').map(card => card.id)).toContain('public');
    expect(await assets.takeOverOwnedAsset('viewer-b', 'public')).toBeTruthy();
    expect(db.read()[ASSETS_TABLE_NAME].idsByOwnerUserId['owner']).toEqual(['private']);
    expect(db.read()[ASSETS_TABLE_NAME].idsByOwnerUserId['viewer']).toEqual(['public', 'mine']);
    expect(db.read()[ASSETS_TABLE_NAME].byId['public']).toMatchObject({ownerUserId: 'viewer', status: 'A'});
    expect(all).not.toHaveBeenCalled();
  });

  it('indexes only the requested member bucket and reuses it across profile and menu checks', async () => {
    const assets = TestBed.inject(LocalAssetsRepository);
    const ids = Array.from({length: 300}, (_, i) => 'm' + i);
    const rows = ids.map((id, i) => ({
      id, ownerKey: 'asset:public', userId: i === 299 ? 'viewer' : id,
      status: 'accepted', role: i === 299 ? 'Admin' : 'Member'
    } as ActivityMemberRecord));
    db.write(state => ({...state, [ACTIVITY_MEMBERS_TABLE_NAME]: {
      ids, byId: Object.fromEntries(rows.map(row => [row.id, row])), idsByOwnerKey: {'asset:public': ids}
    }}));
    const bucket = db.read()[ACTIVITY_MEMBERS_TABLE_NAME].idsByOwnerKey['asset:public'];
    const reads = vi.spyOn(bucket, 'forEach');
    expect(assets.peekOwnedAssetDetailById('viewer', 'public')).toBeTruthy();
    expect(assets.peekOwnedAssetDetailById('viewer-a', 'public')).toBeTruthy();
    expect(reads).toHaveBeenCalledTimes(1);
    expect(await assets.revokeAssetManager('owner', 'public', 'viewer')).toBeTruthy();
    expect(db.read()[ACTIVITY_MEMBERS_TABLE_NAME].byId['m299'].role).toBe('Member');
  });

  it('handles duplicate member rows without granting access through another asset or an inactive manager', async () => {
    const assets = TestBed.inject(LocalAssetsRepository);
    const row = (id: string, userId: string, role: string, status = 'accepted', ownerKey = 'asset:public') =>
      ({id, userId, role, ownerKey, status} as ActivityMemberRecord);
    const rows = [
      row('former', 'owner', 'Manager'), row('former2', 'owner', 'Member'),
      row('v1', 'viewer', 'Admin', 'pending'), row('v2', 'viewer', 'Member'), row('v3', 'viewer', 'Member'),
      row('other', 'viewer', 'Manager', 'accepted', 'asset:private'), row('m', 'helper', 'Manager')
    ];
    const ids = rows.map(r => r.id);
    db.write(state => ({...state, [ACTIVITY_MEMBERS_TABLE_NAME]: {
      ids, byId: Object.fromEntries(rows.map(r => [r.id, r])), idsByOwnerKey: {'asset:public': ids}
    }}));
    expect(await assets.revokeAssetManager('owner', 'public', 'viewer')).toBeNull();
    expect(await assets.leaveOwnedAsset('owner', 'public')).toBeTruthy();
    expect(db.read()[ACTIVITY_MEMBERS_TABLE_NAME].ids).toEqual(['v1', 'v2', 'v3', 'other', 'm']);
    expect(await assets.takeOverOwnedAsset('owner', 'public')).toBeNull();
    expect(await assets.takeOverOwnedAsset('viewer', 'public')).toBeNull();
    db.write(state => {
      const table = state[USERS_TABLE_NAME];
      return {...state, [USERS_TABLE_NAME]: {...table, ids: [...table.ids, 'helper'],
        byId: {...table.byId, helper: {...user('helper', 'Helper'), status: 'B'}}}};
    });
    expect(await assets.takeOverOwnedAsset('viewer', 'public')).toBeTruthy();
  });

  it('checks the exact booking scope before resolving legacy identities', () => {
    const assets = TestBed.inject(LocalAssetsRepository);
    const all = vi.spyOn(TestBed.inject(WorkspaceUsersRepository), 'queryAllUsers');
    const booking = db.read()[ASSETS_TABLE_NAME].byId['public'].requests[0];
    const write = (userId: string) => db.write(state => {
      const table = state[ASSETS_TABLE_NAME];
      const request = {...booking, userId, status: 'pending' as const, booking: {...booking.booking, subEventId: 'stage'}};
      return {...state, [ASSETS_TABLE_NAME]: {...table, byId: {...table.byId,
        public: {...table.byId['public'], requests: [request]}}}};
    });
    const apply = (action: 'accept' | 'remove', stage = 'stage') =>
      assets.applyScopedAssetMemberAction('public', ['event-host-private'], stage, 'host-private', 'booking', action);
    write('host-private');
    expect(apply('accept')).toBe(true);
    expect(apply('accept')).toBe(false);
    expect(apply('remove')).toBe(true);
    expect(db.read()[ASSETS_TABLE_NAME].byId['public'].requests).toEqual([]);
    write('');
    expect(apply('accept', 'other')).toBe(false);
    expect(all).not.toHaveBeenCalled();
    expect(apply('accept')).toBe(true);
    expect(all).toHaveBeenCalledTimes(1);
  });

  it('only deducts active overlapping local reservations from explore stock', () => {
    const assets = TestBed.inject(LocalAssetsRepository);
    const startAtIso = '2030-07-12T10:00:00';
    const endAtIso = '2030-07-12T11:00:00';
    const page = () => assets.queryVisibleAssetRecordsPage({
      userId: 'viewer', type: 'Supplies', page: 0, pageSize: 10, startAtIso, endAtIso
    });
    const seed = db.read()[ASSETS_TABLE_NAME].byId['public'];
    const request = seed.requests[0];
    const replace = (quantity: number) => db.write(state => {
      const table = state[ASSETS_TABLE_NAME];
      const record: AssetRecord = { ...seed, requests: [
        { ...request, id: 'deleted', recordStatus: 'D', booking: { startAtIso, endAtIso, quantity: 5 } },
        { ...request, id: 'unknown', booking: { quantity: 5 } },
        { ...request, id: 'reserved', booking: { startAtIso, endAtIso, quantity } }
      ] };
      return { ...state, [ASSETS_TABLE_NAME]: { ...table, byId: { ...table.byId, public: record } } };
    });
    replace(4);
    expect(page().items.map(item => item.id)).toEqual(['public']);
    replace(5);
    expect(page().total).toBe(0);
  });

  it('checks one visible asset by ID with a single local delay and no full asset projections', async () => {
    const assets = TestBed.inject(LocalAssetsRepository);
    const waitForRouteDelay = vi.fn().mockResolvedValue(undefined);
    const service: LocalAssetsService = Object.assign(Object.create(LocalAssetsService.prototype), {
      assetsRepository: assets, waitForRouteDelay
    });
    const ownerList = vi.spyOn(assets, 'peekOwnedAssetsByUser');
    const explore = vi.spyOn(assets as any, 'readVisibleAssetRecords');
    expect(service.peekOwnedAssetById('viewer-a', 'public')).toBeNull();
    expect(service.peekOwnedAssetById('viewer-a', 'mine')?.id).toBe('mine');
    expect((await service.loadOwnedAssetDetailById('viewer-a', 'public'))?.id).toBe('public');
    expect(waitForRouteDelay).toHaveBeenCalledOnce();
    expect(assets.peekOwnedAssetDetailById('viewer-a', 'private')).toBeNull();
    expect(ownerList).not.toHaveBeenCalled();
    expect(explore).not.toHaveBeenCalled();
  });

  it('keeps public assets independent of Game and enforces blocks before paging and on direct access', async () => {
    const assets = TestBed.inject(LocalAssetsRepository);
    const query = { userId: 'viewer-a', type: 'Supplies' as const };
    db.write(state => ({ ...state, users: { ...state.users, byId: { ...state.users.byId,
      owner: { ...state.users.byId['owner'], gameSettings: { enabled: false, newContacts: false, met: false, excludeAfterSecondMeeting: false } }
    } } }));
    expect((await assets.queryVisibleAssets(query)).map(a => a.id)).toEqual(['public']);
    for (const outgoing of [true, false]) {
      db.write(state => ({ ...state, users: { ...state.users, byId: { ...state.users.byId,
        viewer: { ...state.users.byId['viewer'], blockedUserIds: outgoing ? ['owner'] : [] },
        owner: { ...state.users.byId['owner'], blockedUserIds: outgoing ? [] : ['viewer'] }
      } } }));
      expect(await assets.queryVisibleAssets(query)).toEqual([]);
      expect(assets.queryVisibleAssetsPage({ ...query, page: 0, pageSize: 1 }).total).toBe(0);
      expect(assets.peekOwnedAssetDetailById('viewer', 'public')).toBeNull();
      expect(assets.peekVisibleAssetById('viewer-a', 'Supplies', 'public')).toBeNull();
      expect(assets.peekOwnedAssetById('owner', 'public')?.id).toBe('public');
    }
  });

  it('stores a new asset on the base profile even when it is created while a group is selected', async () => {
    const assets = TestBed.inject(LocalAssetsRepository);
    const template = db.read()[ASSETS_TABLE_NAME].byId['public'];
    const saved = await assets.saveOwnedAsset('viewer-a', {...template, id: 'new-asset', requests: []});
    expect(saved.ownerUserId).toBe('viewer');
    expect(db.read()[ASSETS_TABLE_NAME].idsByOwnerUserId['viewer']).toContain('new-asset');
    expect(db.read()[ASSETS_TABLE_NAME].idsByOwnerUserId['viewer-a']).toBeUndefined();
    expect(assets.peekOwnedAssetsByUser('viewer-b').map(a => a.id)).toContain('new-asset');
  });

  it('opens a borrow window only for the event group participant, while inventory remains account-wide', async () => {
    const eventId = 'event-host-a';
    db.write(state => ({...state, [EVENTS_TABLE_NAME]: {...state[EVENTS_TABLE_NAME], byId: {
      ...state[EVENTS_TABLE_NAME].byId, [eventId]: {...state[EVENTS_TABLE_NAME].byId[eventId],
        subEvents: [{id: 'sub-1', startAt: '2035-04-18T19:00:00Z', endAt: '2035-04-18T22:00:00Z'}] as any}
    }}}));
    const assets = TestBed.inject(LocalAssetsRepository);
    const events = TestBed.inject(LocalEventsRepository);
    const service: LocalAssetsService = Object.assign(Object.create(LocalAssetsService.prototype), {
      assetsRepository: assets, eventsRepository: events, waitForRouteDelay: async () => {}
    });
    const scope = {eventId, subEventId: 'sub-1'};
    expect(await service.loadOwnedAssetDetailById('viewer-a', 'public', scope)).toBeNull();
    TestBed.inject(LocalActivityMembersRepository).replaceRecordsByOwner({ownerType: 'event', ownerId: eventId}, [{
      id: 'member-a', userId: 'viewer-a', role: 'Member', status: 'accepted', name: 'Viewer A',
      initials: 'VA', gender: 'man', ownerType: 'event', ownerId: eventId,
      metAtIso: '2035-04-18T18:00:00Z', actionAtIso: '2035-04-18T18:00:00Z'
    } as any]);
    expect((await service.loadOwnedAssetDetailById('viewer-a', 'public', scope))?.borrowWindow?.eventId).toBe(eventId);
    expect(await service.loadOwnedAssetDetailById('viewer-b', 'public', scope)).toBeNull();
    expect(await service.loadOwnedAssetDetailById('viewer', 'public', scope)).toBeNull();
    expect(await service.loadOwnedAssetDetailById('viewer-b', 'public')).not.toBeNull();
  });

  it('limits event discovery to the selected profile and never includes the unjoined group', () => {
    const events = TestBed.inject(LocalEventsRepository);
    for (const [viewer, host] of [['viewer', 'owner'], ['viewer-a', 'host-a'], ['viewer-b', 'host-b']]) {
      expect(events.queryExploreItems(viewer).map(e => e.id)).toEqual([`event-${host}`]);
      expect(events.queryEventRecordById(viewer, `event-${host}`)?.id).toBe(`event-${host}`);
      expect(events.queryEventRecordById(viewer, 'event-host-private')).toBeNull();
    }
  });
  it('labels occupancy rows with the workspace of their event creator', () => {
    const requests = TestBed.inject(LocalAssetRequestsRepository);
    const page = {total: 4, nextCursor: null,
      items: ['event-host-a', 'event-owner', 'missing', undefined].map((eventId, i) => ({
        id: String(i), eventId, assetId: 'public', ownerUserId: 'owner', dateIso: '', title: 'Book',
        gender: 'woman' as const, status: 'accepted' as const, requestKind: 'borrow' as const,
        quantity: 1, occupied: 1, capacity: 3, remaining: 2, pendingCount: 0, pendingQuantity: 0
      }))};
    expect(requests.withWorkspaceLabels(page).items.map(row => row.workspaceGroupId))
      .toEqual(['group-a', undefined, undefined, undefined]);
  });
  it('updates the pending badge, manager state and booking index in the same write', async () => {
    const assets = TestBed.inject(LocalAssetsRepository);
    const requests = TestBed.inject(LocalAssetRequestsRepository);
    const booking = {id: 'hold', userId: 'viewer', name: 'Viewer', initials: 'V', note: '',
      gender: 'woman' as const, status: 'pending' as const, requestKind: 'borrow' as const,
      booking: {startAtIso: '2040-01-08T10:00', endAtIso: '2040-01-08T17:00', quantity: 2}};
    await assets.saveOwnedAssetRequests('owner', 'public', [booking]);
    const pending = () => db.read()[USERS_TABLE_NAME].byId['owner'].activities.asset?.suppliesPending;
    const rows = () => requests.queryRecordsByOwner('owner', 'public');
    expect(rows()).toMatchObject([{requestId: 'hold', status: 'pending'}]);
    expect(pending()).toBe(1);
    expect(await assets.makeAssetManager('owner', 'public', 'viewer')).toBeTruthy();
    expect(pending()).toBe(0);
    expect(rows()).toMatchObject([{requestId: 'hold', status: 'accepted', menuActions: ['revokeManager']}]);
    expect(await assets.revokeAssetManager('owner', 'public', 'viewer')).toBeTruthy();
    expect(rows()).toMatchObject([{requestId: 'hold', status: 'accepted', menuActions: ['makeManager']}]);
  });

  it('moves availability to the new account when a released asset changes owners', async () => {
    const assets = TestBed.inject(LocalAssetsRepository);
    const requests = TestBed.inject(LocalAssetRequestsRepository);
    await assets.makeAssetManager('owner', 'public', 'viewer');
    await assets.leaveOwnedAsset('owner', 'public');
    const before = requests.queryRecordsByOwner('owner', 'public');
    expect(before.length).toBeGreaterThan(0);
    expect(await assets.takeOverOwnedAsset('viewer', 'public')).toBeTruthy();
    expect(requests.queryRecordsByOwner('viewer', 'public').map(row => row.id)).toEqual(before.map(row => row.id));
    expect(requests.queryRecordsByOwner('owner', 'public')).toEqual([]);
  });
  it('removes a card even if the imported owner index is missing', async () => {
    const assets = TestBed.inject(LocalAssetsRepository);
    db.write(state => ({ ...state, [ASSETS_TABLE_NAME]: { ...state[ASSETS_TABLE_NAME], idsByOwnerUserId: {} } }));
    await assets.deleteOwnedAsset('owner', 'public');
    expect(db.read()[ASSETS_TABLE_NAME].idsByOwnerUserId['owner']).toEqual(['private']);
    expect(assets.peekAssetById('public')).toBeNull();
  });

  it('updates one asset in a 300-card catalog and removes only its own request when deleted', async () => {
    const assets = TestBed.inject(LocalAssetsRepository);
    const seed = db.read()[ASSETS_TABLE_NAME].byId['public'];
    const cards = Array.from({length: 300}, (_, i) => ({...seed, id: 'card' + i, requests: []}));
    const owner = cards.map(card => card.id);
    db.write(state => ({...state, [ASSETS_TABLE_NAME]: {
      ids: [...owner, 'mine'],
      byId: { ...Object.fromEntries(cards.map(card => [card.id, card])), mine: state[ASSETS_TABLE_NAME].byId['mine'] },
      idsByOwnerUserId: { owner, viewer: ['mine'] }
    }}));
    const hold = {...seed.requests[0], status: 'pending' as const, id: 'hold'};
    await assets.saveOwnedAssetRequests('owner', 'card0', [hold]);
    const snapshot = db.read();
    const update = vi.spyOn(assets as any, 'updateAssetCollections');
    const affinity = vi.spyOn(assets as any, 'queryUserAffinity');
    await assets.saveOwnedAssetRequests('owner', 'card299', [hold]);
    expect(update).toHaveBeenCalledOnce();
    expect(affinity).toHaveBeenCalledOnce();
    const changed = db.read();
    expect(changed[ASSETS_TABLE_NAME].byId['card0']).toBe(snapshot[ASSETS_TABLE_NAME].byId['card0']);
    expect(changed[ASSETS_TABLE_NAME].byId['card299'].requests).toHaveLength(1);
    expect(snapshot[ASSETS_TABLE_NAME].byId['card299'].requests).toHaveLength(0);
    expect(changed[USERS_TABLE_NAME].byId['owner'].activities.asset?.suppliesPending).toBe(2);
    await assets.deleteOwnedAsset('viewer', 'card299');
    expect(assets.peekAssetById('card299')).toBeTruthy();
    await assets.deleteOwnedAsset('owner', 'card299');
    const reduced = db.read();
    expect(reduced[ASSETS_TABLE_NAME].idsByOwnerUserId['owner']).toEqual(owner.slice(0, -1));
    expect(reduced[ASSETS_TABLE_NAME].idsByOwnerUserId['viewer']).toEqual(['mine']);
    expect(reduced[ASSET_REQUESTS_TABLE_NAME].ids).toEqual(['card0:request:hold']);
    expect(reduced[ASSET_REQUESTS_TABLE_NAME].byId['card299:request:hold']).toBeUndefined();
    expect(changed[ASSET_REQUESTS_TABLE_NAME].ids).toHaveLength(2);
    expect(reduced[USERS_TABLE_NAME].byId['owner'].activities.asset?.suppliesPending).toBe(1);
  });

  it('clears only assignments for the selected owner, event aliases and stage', async () => {
    const assets = TestBed.inject(LocalAssetsRepository);
    const requests = TestBed.inject(LocalAssetRequestsRepository);
    const items = ['trip', 'alias', 'unrelated', 'other-stage'].map(id => ({
      id, gender: 'woman' as const, status: 'pending' as const, name: 'Guest', note: '', initials: 'G',
      booking: {eventId: id === 'other-stage' ? 'trip' : id, subEventId: id === 'other-stage' ? 'other' : 'hike'}
    }));
    await assets.saveOwnedAssetRequests('owner', 'public', items);
    await assets.saveOwnedAssetRequests('owner', 'private', items);
    const apply = () => assets.statusDeleteAssignmentScopeRequests(
      'owner', ['public', ' private ', 'mine', 'missing', 'public'], 'trip', 'alias', 'hike');
    const update = vi.spyOn(assets as any, 'updateAssetCollections');
    apply();
    apply();
    assets.statusDeleteAssignmentScopeRequests('owner', ['public'], 'missing', 'missing', 'stage');
    assets.statusDeleteAssignmentScopeRequests('owner', ['public'], 'trip', '', 'missing');
    expect(update).toHaveBeenCalledOnce();
    expect(requests.queryRecordsByOwner('owner', 'public').map(row => row.requestId)).toEqual(['unrelated', 'other-stage']);
    expect(requests.queryRecordsByOwner('owner', 'private').map(row => row.requestId)).toEqual(['unrelated', 'other-stage']);
    expect(db.read()[USERS_TABLE_NAME].byId['owner'].activities.asset?.suppliesPending).toBe(4);
  });
  describe('event-scoped bookings', () => {
    const scope = {assetId: 'public', eventId: 'trip', subEventId: 'hike', actorUserId: 'viewer'};
    const booking = {eventId: 'trip', subEventId: 'hike', startAtIso: '2040-01-03T10:00', quantity: 1};
    const request = {id: 'hold', userId: 'viewer', status: 'pending' as const, requestKind: 'borrow' as const,
      name: 'Viewer', initials: 'V', note: '', gender: 'woman' as const, booking};
    const join = {...scope, action: 'join' as const, request};
    const leave = {...scope, action: 'leave' as const};
    const takeOver = {...scope, action: 'take-over' as const, previousManagerUserId: 'host-a'};
    const pending = () => db.read()[USERS_TABLE_NAME].byId['owner'].activities.asset?.suppliesPending;
    const rows = () => TestBed.inject(LocalAssetRequestsRepository).queryRecordsByOwner('owner', 'public');
    const assets = () => TestBed.inject(LocalAssetsRepository);

    it('applies pending and accepted deltas once and leaves other events untouched', async () => {
      const repository = assets();
      expect(await repository.applyMemberStatusChange(leave)).toBeNull();
      expect(await repository.applyMemberStatusChange(join)).toMatchObject({
        previousStatus: null, status: 'pending', pendingMemberDelta: 1, acceptedMemberDelta: 0
      });
      expect(pending()).toBe(1);
      expect(await repository.applyMemberStatusChange(join)).toMatchObject({previousStatus: 'pending', pendingMemberDelta: 0});
      expect(await repository.applyMemberStatusChange({...leave, eventId: 'other'})).toBeNull();
      expect(await repository.applyMemberStatusChange(leave)).toMatchObject({status: 'deleted', pendingMemberDelta: -1});
      expect(pending()).toBe(0);
      expect(await repository.applyMemberStatusChange(leave)).toBeNull();
      await repository.applyMemberStatusChange({...join, request: {...request, id: 'second'}});
      expect(repository.applyScopedAssetMemberAction('public', ['trip'], 'hike', 'viewer', 'second', 'accept')).toBe(true);
      expect(await repository.applyMemberStatusChange(leave)).toMatchObject({previousStatus: 'accepted', acceptedMemberDelta: -1});
      expect(rows().map(row => row.requestId)).toEqual(['booking']);
    });

    it('rejects a reused id even when the competing booking belongs to another event', async () => {
      const repository = assets();
      expect(await repository.applyMemberStatusChange({...join, request: {...request, id: ' booking '}})).toBeNull();
      expect(db.read()[ASSETS_TABLE_NAME].byId['public'].requests).toHaveLength(1);
      expect(await repository.applyMemberStatusChange({...join, request: {...request, id: ' '}})).toBeNull();
    });

    it('requires the correct participant and booking scope and respects hidden peers', async () => {
      const repository = assets();
      const invalid = [
        {...join, assetId: ''}, {...join, assetId: 'missing'}, {...join, eventId: ''},
        {...join, subEventId: ''}, {...join, actorUserId: ''}, {...join, request: null},
        {...join, request: {...request, userId: undefined}}, {...join, request: {...request, userId: 'other'}}, {...join, request: {...request, requestKind: 'manual' as const}},
        {...join, request: {...request, status: 'accepted' as const}}, {...join, request: {...request, booking: null}},
        {...join, request: {...request, booking: {eventId: 'trip'}}}
      ];
      const responses = await Promise.all(invalid.map(input => repository.applyMemberStatusChange(input)));
      expect(responses).toEqual(invalid.map(() => null));
      vi.spyOn(TestBed.inject(WorkspaceUsersRepository), 'isHiddenPeer').mockReturnValue(true);
      expect(await repository.applyMemberStatusChange(join)).toBeNull();
      expect(await repository.applyMemberStatusChange(takeOver)).toBeNull();
    });

    it('carries forward the departed manager price only in the selected scope and checks required policies', async () => {
      const repository = assets();
      const detail = repository.peekOwnedAssetDetailById('owner', 'public')!;
      const accepted = {...request, status: 'accepted' as const};
      await repository.saveOwnedAsset('owner', {...detail, policiesEnabled: true,
        policies: [{id: 'p', title: 'Rules', description: 'Policy', required: true},
          {id: 'extra', title: 'Optional', description: '', required: false}],
        requests: [accepted, {...accepted, id: 'departed', userId: 'host-a', booking: {...booking, totalAmount: 34, currency: 'EUR'}},
          {...accepted, id: 'other', booking: {...booking, subEventId: 'away', totalAmount: 12}}]});
      expect(await repository.applyMemberStatusChange({...leave, actorUserId: 'host-a'})).toMatchObject({acceptedMemberDelta: -1});
      repository.markScopedAssetTakeOverAmount('public', 'trip', 'hike', 'host-a');
      expect(rows().map(row => row.booking?.previousTotalAmount)).toEqual([34, undefined]);
      expect(await repository.applyMemberStatusChange(takeOver)).toBeNull();
      const paid = {...takeOver, paymentSessionId: ' paid ', acceptedPolicyIds: ['p', ' p ', '']};
      expect(await repository.applyMemberStatusChange({...paid, previousManagerUserId: ''})).toBeNull();
      expect(await repository.applyMemberStatusChange({...paid, previousManagerUserId: 'viewer'})).toBeNull();
      expect(await repository.applyMemberStatusChange({...paid, previousManagerUserId: 'missing'})).toBeNull();
      expect(await repository.applyMemberStatusChange(paid)).toMatchObject({
        previousStatus: 'accepted', status: 'accepted', pendingMemberDelta: 0, acceptedMemberDelta: 0
      });
      expect(rows()[0].booking).toMatchObject({totalAmount: 34, currency: 'EUR', previousTotalAmount: null,
        paymentSessionId: 'paid', acceptedPolicyIds: ['p']});
      expect(rows()[1].booking?.totalAmount).toBe(12);
    });
  });
  it('handles missing ids without updating assets, assignments or owners', async () => {
    const assets = TestBed.inject(LocalAssetsRepository);
    const detail = assets.peekOwnedAssetDetailById('owner', 'public')!;
    const before = db.read()[ASSETS_TABLE_NAME].byId['public'];
    expect(assets.peekOwnedAssetsByUser('')).toEqual([]);
    expect(assets.peekOwnedAssetsByUsers([' ']).size).toBe(0);
    expect(assets.peekOwnedAssetsByUsers(['none']).get('none')).toEqual([]);
    expect(assets.peekOwnedAssetById('', 'public')).toBeNull();
    expect(assets.peekOwnedAssetById('owner', '')).toBeNull();
    expect(await assets.queryOwnedAssetsByUser('')).toEqual([]);
    expect(await assets.queryOwnedAssetsByUser('owner')).toHaveLength(2);
    expect(await assets.loadOwnedAssetDetailById('owner', 'missing')).toBeNull();
    expect(assets.peekOwnedAssetDetailById('owner', '')).toBeNull();
    expect(assets.peekOwnedAssetDetailById('', 'public')).toBeNull();
    expect(await assets.queryVisibleAssets({userId: '', type: 'Transport'})).toEqual([]);
    expect(assets.queryVisibleAssetsPage({userId: '', type: 'Transport', pageSize: 1}))
      .toEqual({items: [], total: 0, nextCursor: null});
    expect(await assets.saveOwnedAsset('', detail)).toMatchObject({id: 'public'});
    expect(await assets.saveOwnedAsset('owner', {...detail, id: ''})).toMatchObject({id: ''});
    await expect(assets.saveOwnedAssetRequests('owner', 'missing', [])).rejects.toThrow('asset details');
    expect(assets.applyScopedAssetMemberAction('missing', ['e'], 's', 'u', 'id', 'remove')).toBe(false);
    expect(assets.applyScopedAssetMemberAction('public', [], 's', 'u', 'id', 'remove')).toBe(false);
    assets.statusDeleteAssignmentScopeRequests('owner', [], 'e', 'event', 's');
    assets.markScopedAssetTakeOverAmount('', 'e', 's', 'u');
    assets.markScopedAssetTakeOverAmount('missing', 'e', 's', 'u');
    assets.markScopedAssetTakeOverAmount('public', 'e', 's', 'u');
    await assets.deleteOwnedAsset('owner', ' ');
    expect(await assets.leaveOwnedAsset('owner', ' ')).toBeNull();
    expect(await assets.takeOverOwnedAsset('', 'public')).toBeNull();
    expect(await assets.makeAssetManager('owner', 'public', '')).toBeNull();
    expect(await assets.revokeAssetManager('owner', 'public', '')).toBeNull();
    expect(await assets.revokeAssetManager('owner', 'missing', 'viewer')).toBeNull();
    expect(await assets.revokeAssetManager('viewer', 'public', 'owner')).toBeNull();
    expect(await assets.takeOverOwnedAsset('', '')).toBeNull();
    expect(db.read()[ASSETS_TABLE_NAME].byId['public']).toEqual(before);
  });

  it('keeps detail-only fields on request updates and reports pending totals by asset type', async () => {
    const assets = TestBed.inject(LocalAssetsRepository);
    const detail = assets.peekOwnedAssetDetailById('owner', 'public')!;
    const request = {...detail.requests[0], status: 'pending' as const};
    await assets.saveOwnedAsset('owner', {...detail, sourceLink: 'https://example.org/item', details: 'Keep',
      policiesEnabled: true, policies: [{id: 'r', title: 'Rules', description: 'Read', required: true}],
      topics: ['First'], routes: ['Route'], requests: [request]});
    await assets.saveOwnedAssetRequests('owner', 'public', [request]);
    await assets.saveOwnedAsset('owner', {...detail, requests: [request], id: 'car', type: 'Transport'});
    await assets.saveOwnedAsset('owner', {...detail, requests: [request], id: 'room', type: 'Accommodation'});
    await assets.saveOwnedAsset('owner', {...detail, requests: [request], id: 'suppressed', status: 'T'});
    expect(await assets.loadOwnedAssetDetailById('owner', 'public')).toMatchObject({
      details: 'Keep', sourceLink: 'https://example.org/item', routes: ['Route'], topics: ['First'],
      policies: [{id: 'r'}], policiesEnabled: true
    });
    expect(db.read()[USERS_TABLE_NAME].byId['owner'].activities.asset)
      .toMatchObject({carsPending: 1, accommodationPending: 1, suppliesPending: 1});
    expect(assets.peekOwnedAssetsByUsers(['host-a']).get('host-a')).toHaveLength(4);
  });

  it('orders public inventory deterministically by price, policy count and available stock', async () => {
    const assets = TestBed.inject(LocalAssetsRepository);
    const seed = db.read()[ASSETS_TABLE_NAME].byId['public'];
    const policy = {id: 'p', title: 'Rules', description: '', required: true};
    const make = (id: string, price: number, quantity: number, ownerName?: string) => ({
      ...seed, id, ownerName, title: 'Card', requests: [], quantity, capacityTotal: quantity, affinity: 10, boost: 1,
      policiesEnabled: true, policies: id === 'cheap' ? [policy] : undefined,
      pricing: {basePrice: price} as AssetRecord['pricing']
    });
    const records = [make('cheap', 1, 1), make('b', 5, 3), make('a', 5, 3), make('c', 5, 3, 'C'), make('full', 9, 6)];
    db.write(state => ({...state, [ASSETS_TABLE_NAME]: {byId: Object.fromEntries(records.map(row => [row.id, row])),
      ids: records.map(row => row.id), idsByOwnerUserId: {owner: records.map(row => row.id)}},
      [USERS_TABLE_NAME]: {...state[USERS_TABLE_NAME], byId: {...state[USERS_TABLE_NAME].byId,
        viewer: {...state[USERS_TABLE_NAME].byId['viewer'], affinity: 1}}}
    }));
    const query = {userId: 'viewer', type: 'Supplies' as const, pageSize: 10};
    const sorted = (order: 'availability' | 'lowest-price' | 'fewest-policies') =>
      assets.queryVisibleAssetRecordsPage({...query, order}).items.map(row => row.id);
    expect(sorted('lowest-price')).toEqual(['cheap', 'a', 'b', 'c', 'full']);
    expect(sorted('fewest-policies')).toEqual(['full', 'a', 'b', 'c', 'cheap']);
    expect(sorted('availability')).toEqual(['full', 'a', 'b', 'c', 'cheap']);
    expect((await assets.queryVisibleAssets(query)).map(row => row.id)).toEqual(['a', 'b', 'c', 'cheap', 'full']);
  });
  it('keeps moderated assets visible only to their owner and requires release before takeover', async () => {
    const assets = TestBed.inject(LocalAssetsRepository);
    const original = db.read()[ASSETS_TABLE_NAME].byId['public'];
    const set = (values: Partial<AssetRecord>) => db.write(state => {
      const table = state[ASSETS_TABLE_NAME];
      return {...state, [ASSETS_TABLE_NAME]: {...table, byId: {...table.byId, public: {...original, ...values}}}};
    });
    const moderation = TestBed.inject(LocalContentModerationRepository);
    await moderation.saveSettings({enabled: true, autoApprove: false, delayMinutes: 0, categories: ['asset']},
      moderation.snapshot().revision);
    await moderation.decide('asset:public', {
      adminUserId: 'admin', commandId: 'review', message: '', expectedVersion: 1, status: 'under-review'
    });
    expect(assets.peekOwnedAssetById('owner', 'public')?.id).toBe('public');
    expect(assets.peekOwnedAssetDetailById('owner', 'public')?.id).toBe('public');
    expect(assets.peekOwnedAssetDetailById('viewer', 'public')).toBeNull();
    await moderation.decide('asset:public', {
      adminUserId: 'admin', commandId: 'accept', message: '', expectedVersion: 2, status: 'accepted'
    });
    set({status: 'B'});
    expect(assets.peekOwnedAssetById('owner', 'public')).toBeNull();
    set({status: 'T'});
    expect(await assets.makeAssetManager('owner', 'public', 'viewer')).toBeNull();
    set({status: 'UR'});
    expect(await assets.takeOverOwnedAsset('viewer', 'public')).toBeNull();
    set({status: 'UR', ownerReleasedAtIso: '2030-03-01T10:00',
      requests: [{...original.requests[0], userId: 'viewer', status: 'accepted'}]});
    expect(await assets.takeOverOwnedAsset('host-a', 'public')).toBeNull();
    expect(await assets.takeOverOwnedAsset('viewer', 'public')).toMatchObject({status: 'A', ownerUserId: 'viewer'});
  });

  it('looks up an unseeded demo profile once for the manager role and its matching booking', async () => {
    const assets = TestBed.inject(LocalAssetsRepository);
    const users = TestBed.inject(WorkspaceUsersRepository);
    const all = vi.spyOn(users, 'queryAllUsers').mockReturnValue([]);
    const card = await assets.makeAssetManager('owner', 'public', 'demo');
    expect(card?.requests).toContainEqual(expect.objectContaining({userId: 'demo', name: 'demo', requestKind: 'manual'}));
    expect(all).toHaveBeenCalledOnce();
    expect(db.read()[ACTIVITY_MEMBERS_TABLE_NAME].byId['public:manager:demo'])
      .toMatchObject({name: 'demo', role: 'Manager', city: 'Budapest'});
  });

  it('handles stale and duplicate scope records and reuses the index until the next write', async () => {
    const assets = TestBed.inject(LocalAssetsRepository);
    const original = db.read()[ASSETS_TABLE_NAME].byId['public'];
    const request = {...original.requests[0], userId: 'viewer', requestKind: 'borrow' as const,
      booking: {eventId: 'trip', subEventId: 'hike', currency: 'HUF'}};
    const departed = {...request, recordStatus: 'D' as const, id: 'old', userId: 'former'};
    const requests = [request, {...request, id: 'duplicate'}, departed, {...departed, id: 'old2'},
      {...request, id: 'manual', requestKind: 'manual' as const}, {...request, id: 'other', booking: null},
      {...request, id: 'other', booking: {eventId: 'other', subEventId: 'stage'}}];
    db.write(state => {
      const table = state[ASSETS_TABLE_NAME];
      return {...state, [ASSETS_TABLE_NAME]: {...table, byId: {...table.byId, public: {...original, requests}}}};
    });
    const data = db.read()[ASSETS_TABLE_NAME].byId['public'].requests;
    const build = vi.spyOn(data, 'forEach');
    const scope = {assetId: 'public', eventId: 'trip', subEventId: 'hike', actorUserId: 'viewer'};
    expect(assets.applyScopedAssetMemberAction('public', ['trip'], 'hike', 'viewer', 'other', 'remove')).toBe(false);
    expect(await assets.applyMemberStatusChange({...scope, action: 'take-over'})).toBeNull();
    expect(await assets.applyMemberStatusChange({...scope, action: 'join'})).toMatchObject({status: 'accepted'});
    expect(build).toHaveBeenCalledOnce();
    build.mockRestore();
    assets.markScopedAssetTakeOverAmount('public', 'trip', 'hike', 'viewer');
    expect(db.read()[ASSETS_TABLE_NAME].byId['public'].requests[0].booking?.previousTotalAmount).toBeUndefined();
    assets.markScopedAssetTakeOverAmount('public', 'trip', 'hike', 'former');
    expect(db.read()[ASSETS_TABLE_NAME].byId['public'].requests[0].booking)
      .toMatchObject({previousTotalAmount: 0, currency: 'HUF'});
    expect(await assets.applyMemberStatusChange({...scope, action: 'take-over', previousManagerUserId: 'former'}))
      .toMatchObject({status: 'accepted', acceptedMemberDelta: 0});
    expect(db.read()[ASSETS_TABLE_NAME].byId['public'].requests[0].booking)
      .toMatchObject({totalAmount: 0, paymentSessionId: null, acceptedPolicyIds: []});
  });
  it('handles local inventory for an account whose profile is missing', async () => {
    const assets = TestBed.inject(LocalAssetsRepository);
    const card = assets.peekOwnedAssetDetailById('owner', 'public')!;
    const record = {...card, id: 'guest-card', ownerUserId: 'unknown', ownerName: undefined};
    expect(await assets.saveOwnedAsset('unknown', record)).toMatchObject({id: 'guest-card'});
    expect(await assets.loadOwnedAssetDetailById('unknown', 'guest-card')).toBeTruthy();
    const detail = assets.peekOwnedAssetDetailById('unknown', 'guest-card')!;
    await assets.saveOwnedAsset('unknown', {...detail, quantity: 0, capacityTotal: 0});
    expect(assets.peekOwnedAssetById('unknown', 'guest-card')?.quantity).toBe(0);
    expect(await assets.leaveOwnedAsset('unknown', 'guest-card')).toBeTruthy();
  });

  it('breaks ties between visible owners and filters categories before projecting inventory', () => {
    const assets = TestBed.inject(LocalAssetsRepository);
    const users = TestBed.inject(WorkspaceUsersRepository);
    const others = [user('z', 'Z'), user('a', 'A'), user('owner', 'Owner')];
    vi.spyOn(users, 'queryVisibleUsers').mockReturnValue([...others, {...user('admin', 'Admin'), operator: true}]);
    const rank = vi.spyOn(UserProfileState, 'friendUsersForActiveUser').mockReturnValue([]);
    const query = {userId: 'viewer', type: 'Supplies' as const, pageSize: 1};
    expect(assets.queryVisibleAssetsPage(query).total).toBe(1);
    expect(rank).toHaveBeenCalledWith(others, 'viewer', 8, undefined);
    expect(assets.queryVisibleAssetsPage({...query, category: 'unrelated'}).items).toEqual([]);
  });
  it('returns a detached summary if a submitted asset cannot be read back', async () => {
    const assets = TestBed.inject(LocalAssetsRepository);
    const draft = {...assets.peekOwnedAssetDetailById('owner', 'public')!, id: 'temporary'};
    vi.spyOn(db, 'write').mockImplementationOnce(() => undefined);
    const result = await assets.saveOwnedAsset('owner', draft);
    expect(result.id).toBe('temporary');
    expect(result.requests).not.toBe(draft.requests);
    expect(assets.peekAssetById('temporary')).toBeNull();
  });

  it('keeps ownerless records read-only and ignores missing booking identifiers during legacy writes', async () => {
    const assets = TestBed.inject(LocalAssetsRepository);
    const original = db.read()[ASSETS_TABLE_NAME].byId['public'];
    const orphan = {...original, id: 'orphan', ownerUserId: ''};
    const noId = {...original.requests[0], id: '', userId: undefined};
    const missing = {...noId, id: undefined} as unknown as typeof noId;
    db.write(state => {
      const table = state[ASSETS_TABLE_NAME];
      const users = state[USERS_TABLE_NAME];
      const account = users.byId['owner'];
      return {...state, [ASSETS_TABLE_NAME]: {...table, ids: [...table.ids, 'orphan'],
        byId: {...table.byId, orphan, public: {...original, capacityTotal: 0, requests: [noId, missing]}}},
        [USERS_TABLE_NAME]: {...users, byId: {...users.byId, owner: {...account,
          activities: {...account.activities, asset: undefined} as typeof account.activities}}}};
    });
    expect(assets.peekAssetById('orphan')?.menuActions).toEqual([]);
    expect(assets.applyScopedAssetMemberAction('public', ['event-host-private'], 'hike', 'viewer', 'missing', 'accept')).toBe(false);
    expect(await assets.makeAssetManager('owner', 'public', 'viewer')).toBeTruthy();
    const rows = TestBed.inject(LocalAssetRequestsRepository).queryRecordsByOwner('owner', 'public');
    expect(rows).toMatchObject([{assetCapacity: 0, userId: 'viewer'}]);
    expect(db.read()[USERS_TABLE_NAME].byId['owner'].activities.asset?.suppliesPending).toBe(0);
    expect(await assets.leaveOwnedAsset('owner', 'public')).toBeTruthy();
  });

  it('distinguishes a manager grant from grants made by other managers', async () => {
    const assets = TestBed.inject(LocalAssetsRepository);
    const users = db.read()[USERS_TABLE_NAME];
    const other = {...user('helper', 'Helper'), city: 'Prague'};
    db.write(state => ({...state, [USERS_TABLE_NAME]: {...users, ids: [...users.ids, 'helper'],
      byId: {...users.byId, helper: other}}}));
    expect(await assets.makeAssetManager('owner', 'public', 'viewer')).toBeTruthy();
    expect(await assets.makeAssetManager('owner', 'public', 'helper')).toBeTruthy();
    expect(await assets.revokeAssetManager('viewer', 'public', 'helper')).toBeNull();
    expect(await assets.revokeAssetManager('owner', 'public', 'helper')).toBeTruthy();
    expect(await assets.makeAssetManager('viewer', 'public', 'helper')).toBeTruthy();
    expect(await assets.revokeAssetManager('viewer', 'public', 'helper')).toBeTruthy();
  });
  it('uses the predecessor booking total when a transfer has not yet been quoted', async () => {
    const assets = TestBed.inject(LocalAssetsRepository);
    const base = db.read()[ASSETS_TABLE_NAME].byId['public'].requests[0];
    const booking = {eventId: 'trip', subEventId: 'stage', currency: 'EUR'};
    const active = {...base, id: 'guest', userId: 'viewer', requestKind: 'borrow' as const, booking};
    const former = {...active, id: 'prior', userId: 'former', recordStatus: 'D' as const,
      booking: {eventId: 'trip', subEventId: 'stage', totalAmount: 12}};
    const table = db.read()[ASSETS_TABLE_NAME];
    db.write(state => ({...state, [ASSETS_TABLE_NAME]: {...table, byId: {...table.byId,
      public: {...table.byId['public'], requests: [active, former]}}}}));
    const result = await assets.applyMemberStatusChange({
      assetId: 'public', eventId: 'trip', subEventId: 'stage', action: 'take-over',
      actorUserId: 'viewer', previousManagerUserId: 'former'
    });
    expect(result?.acceptedMemberDelta).toBe(0);
    const current = () => db.read()[ASSETS_TABLE_NAME].byId['public'].requests[0].booking;
    expect(current()?.totalAmount).toBe(12);
    assets.markScopedAssetTakeOverAmount('public', 'trip', 'stage', 'former');
    expect(current()?.currency).toBe('EUR');
  });

  it('keeps friends-only visibility and legacy blocked records separate', () => {
    const assets = TestBed.inject(LocalAssetsRepository);
    const original = db.read();
    const table = original[ASSETS_TABLE_NAME];
    const card = table.byId['public'];
    const read = vi.spyOn(db, 'read').mockReturnValue({...original, [ASSETS_TABLE_NAME]: {...table, byId: {
      ...table.byId, public: {...card, visibility: 'Friends only'},
      private: {...card, id: 'private', status: 'B', moderationStatus: null}
    }}});
    const friend = vi.spyOn(UserProfileState, 'isFriendOfActiveUser').mockReturnValue(false);
    try {
      expect(assets.peekVisibleAssetById('viewer', 'Supplies', 'public')).toBeNull();
      friend.mockReturnValue(true);
      expect(assets.peekVisibleAssetById('viewer', 'Supplies', 'public')?.id).toBe('public');
      expect(assets.peekOwnedAssetById('owner', 'private')).toBeNull();
    } finally {
      friend.mockRestore();
      read.mockRestore();
    }
  });

  it('falls back to the asset city and stored name for incomplete local profiles', async () => {
    const assets = TestBed.inject(LocalAssetsRepository);
    const table = db.read()[ASSETS_TABLE_NAME];
    const users = db.read()[USERS_TABLE_NAME];
    const profile = {...users.byId['viewer'], city: ''};
    db.write(state => ({...state, [USERS_TABLE_NAME]: {...users, byId: {...users.byId, viewer: profile}},
      [ASSETS_TABLE_NAME]: {...table, byId: {...table.byId,
        private: {...table.byId['private'], status: 'UR', ownerReleasedAtIso: '2035-01-02T10:00', ownerName: 'Host',
          requests: [{...table.byId['public'].requests[0], userId: 'remote'}]}}}}));
    expect(await assets.makeAssetManager('owner', 'public', 'viewer')).toBeTruthy();
    expect(db.read()[ACTIVITY_MEMBERS_TABLE_NAME].byId['public:manager:viewer'].city).toBe('Budapest');
    expect(await assets.takeOverOwnedAsset('remote', 'private')).toMatchObject({ownerUserId: 'remote', ownerName: 'Host'});
  });
});

function eventRecord(): ActivityEventRecord {
  return {
    id: 'event-1',
    userId: 'owner-1',
    type: 'hosting',
    status: 'A',
    adminIds: [],
    avatar: 'EO',
    title: 'Ticketed Event',
    subtitle: 'Main hall',
    timeframe: 'Apr 18 · 7:00 PM - 10:00 PM',
    inviter: null,
    unread: 0,
    activity: 0,
    trashedAtIso: null,
    creatorUserId: 'owner-1',
    creatorName: 'Event Owner',
    creatorInitials: 'EO',
    creatorGender: 'woman',
    creatorCity: 'Budapest',
    visibility: 'Public',
    blindMode: 'Open Event',
    startAtIso: '2035-04-18T19:00:00.000Z',
    endAtIso: '2035-04-18T22:00:00.000Z',
    distanceKm: 0,
    imageUrl: '',
    sourceLink: '',
    location: 'Budapest',
    locationCoordinates: null,
    capacityMin: null,
    capacityMax: null,
    capacityTotal: 50,
    frequency: 'One-time',
    ticketing: true,
    approvalRequired: false,
    policiesEnabled: false,
    slotsEnabled: false,
    eventType: 'main',
    nextSlot: null,
    upcomingSlots: [],
    acceptedMembers: 1,
    pendingMembers: 0,
    acceptedMemberUserIds: ['holder-1'],
    pendingMemberUserIds: [],
    invitedMemberUserIds: [],
    pendingRequestMemberUserIds: [],
    pendingReason: null,
    topics: [],
    subEventsEnabled: false,
    subEventDefinitions: [],
    subEvents: [],
    mode: 'Casual',
    rating: 0,
    boost: 0,
    affinity: 0
  };
}

function user(id: string, name: string): UserDto {
  return {
    id,
    name,
    age: 30,
    birthday: '',
    city: 'Budapest',
    height: '',
    physique: '',
    languages: [],
    horoscope: '',
    initials: name
      .split(/\s+/)
      .map(part => part[0] ?? '')
      .join('')
      .slice(0, 2)
      .toUpperCase(),
    gender: 'woman',
    statusText: '',
    hostTier: '',
    traitLabel: '',
    completion: 100,
    profileFormVersion: 1,
    headline: '',
    about: '',
    affinity: 0,
    images: [],
    profileStatus: 'public',
    activities: {
      game: 0,
      chats: 0,
      invitations: 0,
      events: 0,
      hosting: 0,
      tickets: 0,
      asset: { tickets: 0 }
    }
  };
}
