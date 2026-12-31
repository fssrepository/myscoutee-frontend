import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import { DEMO_MEMBERS } from '../../builders/accounts/demo-members';
import { ACTIVITY_MEMBERS_TABLE_NAME, ACTIVITY_RESOURCES_TABLE_NAME, type ActivityMemberRecord } from '../../../source/entity/common/activity.entity';
import { ASSET_REQUESTS_TABLE_NAME, ASSETS_TABLE_NAME } from '../../../source/entity/assets/asset.entity';
import type { ActivityEventRecord } from '../../../../contracts/common/activity.interface';
import { EVENTS_TABLE_NAME } from '../../../source/entity/events/event.entity';
import { SeedAssetsRepository } from '../assets/assets-seed.repository';
import { SeedEventsRepository } from './events-seed.repository';
import { SeedActivityResourcesRepository } from './activity-resources-seed.repository';

describe('Local resource assignments', () => {
  let db: WorkspaceLocalMemoryDb;
  let seed: SeedActivityResourcesRepository;

  beforeEach(async () => {
    db = TestBed.inject(WorkspaceLocalMemoryDb);
    await db.resetStorage();
    seed = TestBed.inject(SeedActivityResourcesRepository);
  });
  afterEach(() => { vi.restoreAllMocks(); TestBed.resetTestingModule(); });

  it('can restore manual supply bookings with missing timestamps', () => {
    TestBed.inject(SeedAssetsRepository).seedDefaults(['u1'], DEMO_MEMBERS);
    const table = db.read()[ASSET_REQUESTS_TABLE_NAME];
    const id = 'u1:asset-sup-1:camp-assigned-1';
    const original = table.byId[id];
    expect(original.requestKind).toBe('manual');
    db.write(state => ({ ...state, [ASSET_REQUESTS_TABLE_NAME]: { ...table, byId: { ...table.byId,
      [id]: { ...original, createdMs: 0, updatedMs: 0, createdAtIso: '', updatedAtIso: '' }
    } } }));
    seed.seedDefaults(['u1']);
    const resources = db.read()[ACTIVITY_RESOURCES_TABLE_NAME];
    const resource = resources.byId[resources.ids[0]];
    expect(Date.parse(resource.createdAtIso)).toBe(resource.createdMs);
    expect(Date.parse(resource.updatedAtIso)).toBe(resource.updatedMs);
    expect(resource.supplyContributionEntriesByAssetId[original.assetId]).toMatchObject([{ quantity: 1 }]);
  });

  it('ignores deleted manual bookings when rebuilding resources', () => {
    TestBed.inject(SeedAssetsRepository).seedDefaults(['u1'], DEMO_MEMBERS);
    const table = db.read()[ASSET_REQUESTS_TABLE_NAME];
    const id = 'u1:asset-sup-1:camp-assigned-1';
    db.write(state => ({ ...state, [ASSET_REQUESTS_TABLE_NAME]: { ...table, byId: { ...table.byId,
      [id]: { ...table.byId[id], recordStatus: 'D' }
    } } }));
    seed.seedDefaults(['u1']);
    expect(db.read()[ACTIVITY_RESOURCES_TABLE_NAME].ids).toEqual([]);
  });

  it('ignores empty selections and never reads unrelated assets for missing users', () => {
    const write = vi.spyOn(db, 'write');
    seed.seedDefaults();
    seed.seedDefaults(['', null!]);
    seed.seedDefaults(['unknown']);
    seed.seedDefaults(['unknown']);
    expect(write).not.toHaveBeenCalled();
  });

  function eventFixture() {
    TestBed.inject(SeedEventsRepository).seedDefaults();
    const events = db.read()[EVENTS_TABLE_NAME];
    return { ...events.byId[events.ids[0]], id: 'trip', generated: true, status: 'A', creatorUserId: 'u1',
      subEventDefinitions: [{ id: 'stage' }] } as ActivityEventRecord;
  }

  it('selects the published copy before comparing activity and keeps each stage once', () => {
    const event = eventFixture();
    const records = [
      { ...event, status: 'P', activity: 100 }, { ...event, status: null, activity: 2 },
      { ...event, activity: 5, subEventDefinitions: [{ id: 'chosen' }, { id: 'chosen' }, { id: '' }] },
      { ...event, activity: 4, adminIds: undefined },
      { ...event, id: 'trash', status: 'T' }, { ...event, id: 'foreign', creatorUserId: 'u4', adminIds: [] }
    ] as ActivityEventRecord[];
    const ids = records.map((_, i) => String(i));
    db.write(state => ({ ...state, [EVENTS_TABLE_NAME]: { ids,
      byId: Object.fromEntries(records.map((row, i) => [ids[i], row])) } }));
    seed.seedDefaults([' u1 ', 'u1'], new Map([['u1', [event, { ...event, id: 'empty', subEventDefinitions: [] }]]]));
    const table = db.read()[ACTIVITY_RESOURCES_TABLE_NAME];
    expect(table.ids).toEqual(['u1:trip:chosen', 'u1:trip:subevent-3']);
    const write = vi.spyOn(db, 'write');
    seed.seedDefaults(['u1']);
    expect(write).not.toHaveBeenCalled();
  });

  it('bounds contributors, keeps creators first and ignores pending members', () => {
    const event = eventFixture();
    const users = DEMO_MEMBERS.slice(0, 20).map(user => user.id);
    const records = Array.from({ length: 300 }, (_, i) => ({
      ...event, id: 'trip-' + i, adminIds: users, creatorUserId: i % 2 ? 'u1' : null!
    }));
    const rows = users.map((userId, index) => ({
      id: userId, userId, status: index === 19 ? 'pending' : 'accepted'
    } as ActivityMemberRecord));
    db.write(state => ({ ...state,
      [EVENTS_TABLE_NAME]: { ids: records.map(row => row.id), byId: Object.fromEntries(records.map(row => [row.id, row])) },
      [ACTIVITY_MEMBERS_TABLE_NAME]: {
        ids: [], byId: Object.fromEntries(rows.map(row => [row.id, row])),
        idsByOwnerKey: Object.fromEntries(records.map((row, i) => ['event:' + row.id, i < 50 ? users.slice(0, 2) : users]))
      }
    }));
    seed.seedDefaults(users);
    const assignments = Object.values(db.read()[ACTIVITY_RESOURCES_TABLE_NAME].byId);
    const creators = new Set(assignments.filter(row => row.assetOwnerUserId === 'u1').map(row => row.ownerId));
    expect(assignments.some(row => row.assetOwnerUserId === 'u20')).toBe(false);
    expect(records.filter((_, i) => i % 2).every(row => creators.has(row.id))).toBe(true);
    expect(assignments.length).toBeGreaterThan(records.length);
    expect(assignments.length).toBeLessThanOrEqual(records.length * 13);
  });

  it('replaces only obsolete managed resources and preserves matching and other owners', () => {
    const event = eventFixture();
    db.write(state => ({ ...state, [EVENTS_TABLE_NAME]: { ids: [], byId: {} } }));
    const source = new Map([['u1', [event]]]);
    seed.seedDefaults(['u1'], source);
    const table = db.read()[ACTIVITY_RESOURCES_TABLE_NAME];
    const record = table.byId[table.ids[0]];
    const foreign = { ...record, id: 'foreign', assetOwnerUserId: 'u2', ownerKey: 'u2:trip',
      assetSettingsByType: { Supplies: { ' ': null! } } };
    const stale = { ...record, id: 'stale' };
    db.write(state => ({ ...state, [ACTIVITY_RESOURCES_TABLE_NAME]: {
      ...table, ids: [record.id, record.id, 'stale', 'foreign', 'missing'],
      byId: { ...table.byId, stale, foreign }
    } }));
    seed.seedDefaults(['u1'], source);
    const result = db.read()[ACTIVITY_RESOURCES_TABLE_NAME];
    expect(result.ids).toEqual([record.id, 'foreign']);
    expect(result.byId['foreign'].assetSettingsByType).toEqual({});
    expect(result.byId[record.id]).toEqual(record);
  });

  it('updates existing assignments in place and appends new ones without modifying the saved snapshot', () => {
    const event = eventFixture();
    TestBed.inject(SeedAssetsRepository).seedDefaults(['u1', 'u4'], DEMO_MEMBERS);
    const state = db.read();
    const assets = state[ASSETS_TABLE_NAME];
    const original = assets.byId['u1:asset-sup-1'];
    const requests = state[ASSET_REQUESTS_TABLE_NAME];
    const request = requests.byId['u1:asset-sup-1:camp-assigned-1'];
    const booking = { ...request.booking!, eventId: 'trip:round:1', subEventId: 'stage' };
    const manual = { ...request, id: 'existing', booking: { ...booking, quantity: 1 } };
    const card = { ...original, routes: [' City ', 'City', null!],
      requests: [{ ...manual, requestKind: 'borrow' as const }, { ...manual, booking: null },
        { ...manual, booking: { ...booking, eventId: '' } }, manual] };
    const rows = [
      { ...request, id: 'one', booking, createdMs: 0, updatedMs: 0 },
      { ...request, id: 'two', booking, updatedMs: 1 },
      { ...request, id: 'another', booking: { ...booking, eventId: 'trip' } },
      { ...request, id: 'bad', booking: null },
      { ...request, id: 'missing', assetId: 'missing' },
      { ...request, id: 'other', ownerUserId: 'u4' },
      { ...request, id: 'invalid', booking: { ...booking, subEventId: 'invalid' } }
    ];
    db.write(current => ({ ...current,
      [EVENTS_TABLE_NAME]: { ids: ['nested', 'parent', 'copy'], byId: {
        nested: { ...event, id: 'trip:round' }, parent: event, copy: { ...event, id: 'trip:round', startAtIso: '2026-03-02T10:00:00Z' }
      } },
      [ASSETS_TABLE_NAME]: { ...assets, byId: { ...assets.byId, [card.id]: card } },
      [ASSET_REQUESTS_TABLE_NAME]: { ...requests, ids: [...rows.map(row => row.id), 'one'],
        byId: Object.fromEntries(rows.map(row => [row.id, row])) }
    }));
    seed.seedDefaults(['u1']);
    const saved = db.read()[ASSETS_TABLE_NAME].byId[card.id];
    expect(saved.requests).toHaveLength(5);
    expect(saved.requests[3]).toMatchObject({ id: 'existing', booking: { quantity: 2, startAtIso: '2026-03-02T10:00:00Z' } });
    expect(saved.requests[4].booking?.eventId).toBe('trip');
    expect(card.requests).toHaveLength(4);
    expect(card.requests[3].booking?.quantity).toBe(1);
    const resource = db.read()[ACTIVITY_RESOURCES_TABLE_NAME].byId['u1:trip:round:1:stage'];
    expect(resource.assetSettingsByType.Supplies?.[card.id].routes).toEqual(['City']);
    expect(resource.assetAssignmentIds.Supplies).toEqual([card.id]);
    expect(resource.supplyContributionEntriesByAssetId[card.id]).toHaveLength(2);
  });

  it('handles a matching booking, missing asset and sparse legacy settings when another resource is added', () => {
    const event = eventFixture();
    TestBed.inject(SeedAssetsRepository).seedDefaults(['u1'], DEMO_MEMBERS);
    const state = db.read();
    const card = state[ASSETS_TABLE_NAME].byId['u1:asset-sup-1'];
    const request = state[ASSET_REQUESTS_TABLE_NAME].byId['u1:asset-sup-1:camp-assigned-1'];
    const manual = { ...request, id: 'existing', booking: {
      ...request.booking!, eventId: event.id, subEventId: 'stage', quantity: 1
    }, userId: 'u2' };
    const saved = { ...card, requests: [manual, { ...manual, id: 'duplicate' }] };
    const existing = {
      id: 'u2:trip:stage', ownerId: event.id, subEventId: 'stage', ownerKey: 'u2:trip', assetOwnerUserId: 'u2',
      assetAssignmentIds: { Supplies: [card.id, 'missing'] }, assetSettingsByType: {
        Supplies: { old: { capacityMin: 0, capacityMax: 0, quantity: 0, routeEnabled: false, routes: [], addedByUserId: null! } }
      }, supplyContributionEntriesByAssetId: {}, createdMs: 1, updatedMs: 1,
      createdAtIso: new Date(1).toISOString(), updatedAtIso: new Date(1).toISOString(),
      fallbackAssetCardsByType: { Supplies: [{ ...card, requests: undefined!, menuActions: undefined }, { ...card, requests: [manual] }] }
    };
    db.write(current => ({ ...current,
      [EVENTS_TABLE_NAME]: { ids: ['parent', 'camp'], byId: {
        parent: event, camp: { ...event, id: request.booking!.eventId!, subEventDefinitions: undefined }
      } },
      [ASSETS_TABLE_NAME]: { ...state[ASSETS_TABLE_NAME], byId: { [card.id]: saved } },
      [ACTIVITY_RESOURCES_TABLE_NAME]: { ids: [existing.id], byId: { [existing.id]: existing }, idsByOwnerKey: {} }
    }));
    seed.seedDefaults(['u1', 'u9'], undefined, new Map([['u1', [saved]]]));
    const after = db.read();
    expect(after[ASSETS_TABLE_NAME].byId[card.id].requests).toEqual(saved.requests);
    const stored = after[ACTIVITY_RESOURCES_TABLE_NAME].byId[existing.id];
    expect(stored.assetSettingsByType.Supplies?.['old']).toMatchObject({ addedByUserId: '', quantity: 1 });
    const copy = stored.fallbackAssetCardsByType?.Supplies;
    expect(copy?.[0].requests).toEqual([]);
    expect(copy?.[1].requests[0].booking).not.toBe(manual.booking);
  });

  it('supports a showcase vehicle without a route or an event without a stage', () => {
    const event = eventFixture();
    const assets = TestBed.inject(SeedAssetsRepository).seedDefaults(['u4'], DEMO_MEMBERS);
    const asset = { ...assets.get('u4')![0], routes: undefined };
    const id = 'asset-join-demo-nagy-eszter';
    const subEventId = id + '-transport-pickup';
    const showcase = { ...event, id, creatorUserId: 'u3', subEventDefinitions: [{ id: subEventId }] } as ActivityEventRecord;
    db.write(state => ({ ...state, [EVENTS_TABLE_NAME]: { ids: ['trip'], byId: { trip: { ...event, subEventDefinitions: undefined } } } }));
    seed.seedDefaults(['u3'], new Map([['u3', [showcase]]]), new Map([['u4', [asset]]]));
    const row = db.read()[ACTIVITY_RESOURCES_TABLE_NAME].byId['u3:' + id + ':' + subEventId];
    expect(row.assetSettingsByType.Transport?.[asset.id]).toMatchObject({ routeEnabled: false, routes: [] });
    expect(row.fallbackAssetCardsByType?.Transport?.[0].id).toBe(asset.id);
  });
});
