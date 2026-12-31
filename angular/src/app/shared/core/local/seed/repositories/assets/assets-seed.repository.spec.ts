import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import { ASSET_REQUESTS_TABLE_NAME, ASSETS_TABLE_NAME, assetRequestOwnerKey } from '../../../source/entity/assets/asset.entity';
import { SeedAssetBuilder } from '../../builders/assets/asset-seed.builder';
import { DEMO_MEMBERS } from '../../builders/accounts/demo-members';
import { SeedAssetsRepository } from './assets-seed.repository';

describe('Local demo assets', () => {
  let db: WorkspaceLocalMemoryDb;
  let seed: SeedAssetsRepository;

  beforeEach(async () => {
    db = TestBed.inject(WorkspaceLocalMemoryDb);
    await db.resetStorage();
    seed = TestBed.inject(SeedAssetsRepository);
  });
  afterEach(() => { vi.restoreAllMocks(); TestBed.resetTestingModule(); });

  it('only seeds requests with available people during partial initialization', () => {
    seed.seedDefaults(['u1'], DEMO_MEMBERS.slice(0, 2));
    const requests = db.read()[ASSET_REQUESTS_TABLE_NAME];
    expect(requests.ids.length).toBeGreaterThan(0);
    for (const id of requests.ids) expect(requests.byId[id].userId).toBe('u2');
  });

  it('does not replace stored requests when the same seed runs a second time', () => {
    seed.seedDefaults(['u1'], DEMO_MEMBERS);
    const write = vi.spyOn(db, 'write');
    seed.seedDefaults(['u1'], DEMO_MEMBERS);
    expect(write).not.toHaveBeenCalled();
  });

  it('does not lose an owner when their user arrives later', () => {
    expect(seed.seedDefaults(['u1'], []).get('u1')).toEqual([]);
    seed.seedDefaults(['u1'], DEMO_MEMBERS);
    expect(db.read()[ASSETS_TABLE_NAME].ids).toEqual(['u1:asset-sup-1']);
  });

  it('prepares the full fixture set in newest-first order with indexed requests', () => {
    const owned = seed.seedDefaults(undefined, DEMO_MEMBERS);
    const assets = db.read()[ASSETS_TABLE_NAME];
    const requests = db.read()[ASSET_REQUESTS_TABLE_NAME];
    expect(assets.ids).toHaveLength(50);
    expect(new Set(assets.ids).size).toBe(50);
    expect(owned.get('u9')).toEqual([]);
    expect(owned.get('u3')?.map(asset => asset.id)).toEqual(['u3:asset-transport-2', 'u3:asset-sup-4']);
    expect(requests.ids.length).toBeGreaterThan(0);
    for (const id of requests.ids) {
      const row = requests.byId[id];
      expect(requests.idsByOwnerKey[assetRequestOwnerKey(row.assetId)]).toContain(id);
      expect(row.ownerUserId).toBe(assets.byId[row.assetId].ownerUserId);
      expect(row.userId).not.toBe(row.ownerUserId);
      expect(row.assetCapacity).toBe(assets.byId[row.assetId].capacityTotal);
    }
    const before = structuredClone(requests);
    seed.seedDefaults(['u1', 'u3'], DEMO_MEMBERS);
    const updated = db.read()[ASSET_REQUESTS_TABLE_NAME];
    expect(updated.byId).toEqual(before.byId);
    expect(updated.idsByOwnerKey).toEqual(before.idsByOwnerKey);
    expect([...updated.ids].sort()).toEqual([...before.ids].sort());
  });

  it('removes obsolete fixture assets and requests only for the selected owner', () => {
    seed.seedDefaults(['u1', 'u4'], DEMO_MEMBERS);
    const original = db.read();
    const assets = original[ASSETS_TABLE_NAME];
    const requests = original[ASSET_REQUESTS_TABLE_NAME];
    const first = assets.byId['u1:asset-sup-1'];
    const stale = 'u1:asset-transport-3';
    const extra = ['personal', 'u1:custom', stale];
    const records = extra.map(id => ({ ...first, id }));
    const oldRequest = { ...requests.byId[requests.ids[0]], id: 'old', assetId: stale, ownerUserId: 'u1',
      ownerKey: assetRequestOwnerKey(stale) };
    db.write(state => ({ ...state,
      [ASSETS_TABLE_NAME]: { ...assets, ids: [...assets.ids, ...extra],
        byId: { ...assets.byId, ...Object.fromEntries(records.map(row => [row.id, row])),
          [first.id]: { ...first, title: 'old title' } } },
      [ASSET_REQUESTS_TABLE_NAME]: { ...requests, ids: [...requests.ids, 'old'],
        byId: { ...requests.byId, old: oldRequest } }
    }));
    seed.seedDefaults([' u1 ', 'u1'], DEMO_MEMBERS);
    const current = db.read()[ASSETS_TABLE_NAME];
    expect(current.byId[first.id]).toEqual(first);
    expect(current.byId[stale]).toBeUndefined();
    expect(current.idsByOwnerUserId['u1']).toEqual([first.id, 'personal', 'u1:custom']);
    expect(current.byId['u4:asset-transport-3']).toBe(assets.byId['u4:asset-transport-3']);
    expect(db.read()[ASSET_REQUESTS_TABLE_NAME].byId['old']).toBeUndefined();
    expect(assets.byId[first.id]).toEqual(first);
  });

  it('leaves unassigned owners empty and supports a single user without borrowers', () => {
    expect(seed.seedDefaults()).toEqual(new Map());
    expect(seed.seedDefaults([' ', null!])).toEqual(new Map());
    const [user] = DEMO_MEMBERS;
    const owner = { ...user, city: '', affinity: undefined };
    seed.seedDefaults([owner.id], [owner]);
    expect(db.read()[ASSET_REQUESTS_TABLE_NAME].ids).toEqual([]);
    expect(db.read()[ASSETS_TABLE_NAME].byId['u1:asset-sup-1']).toMatchObject({ city: 'Austin', affinity: 0 });
    expect(seed.seedDefaults(['u9'], DEMO_MEMBERS).get('u9')).toEqual([]);
  });

  it('keeps unsuppressed personal assets without a status in the owner bucket', () => {
    seed.seedDefaults(['u1'], DEMO_MEMBERS);
    const table = db.read()[ASSETS_TABLE_NAME];
    const asset = table.byId[table.ids[0]];
    const personal = { ...asset, id: 'personal', status: undefined };
    const byId = { ...table.byId, personal, hidden: { ...asset, id: 'hidden', status: ' B ' } };
    expect(SeedAssetBuilder.ownedAssets({ ...table, byId,
      idsByOwnerUserId: { u1: ['personal', 'missing', 'hidden'] } }, 'u1')).toEqual([personal]);
  });

  it('uses available backup members for small vehicle groups', () => {
    const users = [DEMO_MEMBERS[3], DEMO_MEMBERS[25], DEMO_MEMBERS[1]];
    seed.seedDefaults(undefined, users);
    const requests = db.read()[ASSET_REQUESTS_TABLE_NAME].byId;
    expect(requests['u4:asset-transport-3:van-borrow-1'].userId).toBe('u26');
    expect(requests['u4:asset-transport-3:van-pending-1'].userId).toBe('u2');
    expect(requests['u26:asset-transport-4:summit-borrow-1'].userId).toBe('u2');
  });

  it('isolates optional policies, topics and actions on unpriced templates', () => {
    const [card] = SeedAssetBuilder.buildSampleAssetCards([]).filter(item => item.id === 'asset-sup-1');
    const template = { ...card, pricing: null, policies: [{ id: 'policy', title: 'Return', description: 'Clean', required: true }],
      topics: ['trip'], menuActions: ['edit'] };
    vi.spyOn(SeedAssetBuilder, 'buildSampleAssetCards').mockReturnValueOnce([template]);
    seed.seedDefaults(['u1'], DEMO_MEMBERS);
    const asset = db.read()[ASSETS_TABLE_NAME].byId['u1:asset-sup-1'];
    expect(asset.pricing).toBeUndefined();
    expect(asset.policies?.[0]).toEqual(template.policies[0]);
    expect(asset.policies?.[0]).not.toBe(template.policies[0]);
    expect(asset.topics).not.toBe(template.topics);
    expect(asset.menuActions).not.toBe(template.menuActions);
  });
});
