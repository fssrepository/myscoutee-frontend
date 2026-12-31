import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';

import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import { ACTIVITY_RESOURCES_TABLE_NAME, type ActivitySubEventResourceRecord } from '../../entity/common/activity.entity';
import { LocalActivityResourcesMapper as Resources } from '../../mappers/common/activity.mapper';
import { LocalActivityResourcesRepository } from './activity-resources.repository';

describe('LocalActivityResourcesRepository', () => {
  const ref = { ownerId: 'trip', subEventId: 'hike', assetOwnerUserId: 'driver' };
  let db: WorkspaceLocalMemoryDb;
  let repo: LocalActivityResourcesRepository;

  beforeEach(async () => {
    TestBed.configureTestingModule({});
    db = TestBed.inject(WorkspaceLocalMemoryDb);
    await db.resetStorage();
    repo = TestBed.inject(LocalActivityResourcesRepository);
  });

  afterEach(() => { TestBed.resetTestingModule(); });

  function resource(id: string, changes: Partial<typeof ref> = {}, updatedMs = 1): ActivitySubEventResourceRecord {
    const state = Resources.normalizeState(null, { ...ref, ...changes })!;
    state.assetAssignmentIds.Transport = [id];
    return { ...Resources.toRecord(state), id, updatedMs };
  }

  function seed(rows: ActivitySubEventResourceRecord[]) {
    db.write(state => ({ ...state, [ACTIVITY_RESOURCES_TABLE_NAME]: {
      ids: rows.map(row => row.id), byId: Object.fromEntries(rows.map(row => [row.id, row])), idsByOwnerKey: {}
    } }));
    return db.read()[ACTIVITY_RESOURCES_TABLE_NAME];
  }

  it('selects the newest active generation and keeps table order on a tie without reading unrelated events', () => {
    const others = Array.from({ length: 300 }, (_, i) => resource('other' + i, { ownerId: 'other' + i }));
    const current = resource('current', {}, 3);
    const table = seed([...others, resource('old'), current, { ...resource('deleted', {}, 10), status: 'D' },
      resource('tie', {}, 3), resource('evening', { subEventId: 'dinner' }, 5),
      resource('bus', { assetOwnerUserId: 'second' }, 6)]);
    const read = vi.fn();
    Object.defineProperty(table.byId, 'other299', { enumerable: true, get: read });
    const row = repo.peekSubEventResourceRecord({ ...ref, ownerId: ' trip ' })!;
    expect(row.id).toBe('current');
    row.assetAssignmentIds.Transport?.push('new');
    expect(repo.peekSubEventResourceRecord(ref)).toEqual(current);
    expect(repo.querySubEventResourceRecordsByRefs([ref, ref, { ...ref, subEventId: ' ' }])
      .map(item => item.id)).toEqual(['old', 'current', 'tie']);
    expect(read).not.toHaveBeenCalled();
  });

  it('selects the requested owners and stages across asset providers and refreshes the index on writes', async () => {
    const slot = 'trip:slot:morning';
    const rows = [resource('car'), resource('other', { ownerId: 'trip2' }),
      resource('van', { assetOwnerUserId: 'second' }), resource('later', { subEventId: 'dinner' }),
      resource('shuttle', { ownerId: slot }), { ...resource('removed'), status: 'D' }];
    seed(rows);
    expect(repo.peekSubEventResourceRecords(' trip ', 'hike').map(row => row.id)).toEqual(['car', 'van']);
    expect(repo.queryRecordsByOwnerIds(['trip', ' trip ', 'missing']).map(row => row.id)).toEqual(['car', 'van', 'later']);
    expect(repo.peekActiveRecordsByEventScope(' trip ').map(row => row.id)).toEqual(['car', 'van', 'later', 'shuttle']);
    const added = resource('new', {}, 4);
    const response = await repo.replaceSubEventResourceRecord(added);
    response!.assetAssignmentIds.Transport?.pop();
    added.assetAssignmentIds.Transport?.push('detached');
    expect(repo.peekSubEventResourceRecord(ref)?.assetAssignmentIds.Transport).toEqual(['new']);
    expect(repo.peekSubEventResourceRecords('trip', 'hike')).toHaveLength(3);
    expect(repo.markRecordsDeletedByParentSubEventIds('trip', ['hike'])).toBe(4);
    expect(repo.markRecordsDeletedByParentSubEventIds('trip', ['hike'])).toBe(0);
    expect(repo.peekActiveRecordsByEventScope('trip').map(row => row.id)).toEqual(['later']);
    expect(repo.peekActiveRecordsByEventScope('trip2').map(row => row.id)).toEqual(['other']);
    expect(repo.peekSubEventResourceRecord(ref)).toBeNull();
  });

  it('keeps the provider index across unrelated writes and follows table order across owners', () => {
    const table = seed([resource('tram', { ownerId: 'trip:slot:one' }), resource('car'),
      resource('taxi', { ownerId: 'trip:slot:one:group' }), resource('bus', { ownerId: 'trip:slot:two' }),
      resource('plane', { ownerId: 'abroad' })]);
    expect(repo.queryRecordsByOwnerIds(['trip', 'trip:slot:one']).map(row => row.id)).toEqual(['tram', 'car']);
    db.write(state => ({ ...state }));
    expect(db.read()[ACTIVITY_RESOURCES_TABLE_NAME]).toBe(table);
    const unrelated = vi.fn();
    Object.defineProperty(table.byId, 'plane', { enumerable: true, get: unrelated });
    expect(repo.peekActiveRecordsByEventScope('trip:slot:one').map(row => row.id)).toEqual(['tram', 'taxi']);
    expect(repo.peekActiveRecordsByEventScope('unknown')).toEqual([]);
    expect(repo.peekSubEventResourceRecords('trip', 'hike').map(row => row.id)).toEqual(['car']);
    expect(repo.peekSubEventResourceRecords('missing', 'hike')).toEqual([]);
    expect(repo.queryRecordsByOwnerIds(['trip']).map(row => row.id)).toEqual(['car']);
    expect(unrelated).not.toHaveBeenCalled();
  });

  it('paginates contributions across providers, newest first, from memory and persisted storage', async () => {
    const car = resource('car');
    const van = resource('van', { assetOwnerUserId: 'second' });
    const contribution = (id: string, day: number) => ({
      id, userId: 'guest', quantity: day, addedAtIso: '2030-01-0' + day + 'T09:00:00Z'
    });
    car.supplyContributionEntriesByAssetId['water'] = [contribution('first', 1), contribution('third', 3)];
    van.supplyContributionEntriesByAssetId['water'] = [contribution('second', 2)];
    seed([car, van, resource('empty'), { ...car, id: 'deleted', status: 'D' },
      resource('other', { ownerId: 'trip2' }), resource('late', { subEventId: 'dinner' })]);
    const stored = vi.spyOn(db, 'readIndexedDbTableEntry').mockResolvedValueOnce(null);
    const page = await repo.querySupplyContributionPage(ref, ' water ', -1, 2);
    expect(page).toEqual({ items: [contribution('third', 3), contribution('second', 2)], total: 3, page: 0, pageSize: 2 });
    page.items[0].quantity = 10;
    await repo.flushToIndexedDb();
    stored.mockResolvedValue(db.read()[ACTIVITY_RESOURCES_TABLE_NAME]);
    expect((await repo.querySupplyContributionPage(ref, 'water', 0, 0)).items[0].quantity).toBe(3);
    expect((await repo.querySupplyContributionPage(ref, 'water', 1, 2)).items).toEqual([contribution('first', 1)]);
    stored.mockResolvedValue({ byId: {}, ids: [], idsByOwnerKey: {} });
    expect((await repo.querySupplyContributionPage(ref, 'water', 0, 1)).total).toBe(0);
    stored.mockRestore();
  });

  it('ignores dangling and duplicate resource IDs from a stored owner index', () => {
    const table = seed([resource('one')]);
    table.ids.push('missing', 'one');
    expect(repo.peekSubEventResourceRecords('trip', 'hike').map(row => row.id)).toEqual(['one']);
    expect(repo.peekSubEventResourceRecord({ ...ref, assetOwnerUserId: 'other' })).toBeNull();
  });

  it('returns empty selections for incomplete references and rejects invalid replacements', async () => {
    const invalid = { ...ref, assetOwnerUserId: '' };
    expect(repo.peekSubEventResourceRecord(invalid)).toBeNull();
    expect(repo.peekSubEventResourceRecords('', 'hike')).toEqual([]);
    expect(repo.peekSubEventResourceRecords('trip', ' ')).toEqual([]);
    expect(repo.querySubEventResourceRecordsByRefs([])).toEqual([]);
    expect(repo.querySubEventResourceRecordsByRefs([ref])).toEqual([]);
    expect(repo.querySubEventResourceRecordsByRefs(null!)).toEqual([]);
    expect(repo.queryRecordsByOwnerIds(null!)).toEqual([]);
    expect(repo.queryRecordsByOwnerIds([null!])).toEqual([]);
    expect(repo.peekActiveRecordsByEventScope(null!)).toEqual([]);
    expect(repo.queryRecordsByOwnerIds([' '])).toEqual([]);
    expect(repo.peekActiveRecordsByEventScope('')).toEqual([]);
    expect(repo.markRecordsDeletedByParentSubEventIds('trip', [])).toBe(0);
    expect(await repo.replaceSubEventResourceRecord({ ...resource('bad'), ownerId: '' })).toBeNull();
    expect(await repo.querySupplyContributionPage(invalid, 'water', 0, 2)).toEqual({ items: [], total: 0, page: 0, pageSize: 2 });
    expect((await repo.querySupplyContributionPage(ref, '', 0, 1)).items).toEqual([]);
  });
});
