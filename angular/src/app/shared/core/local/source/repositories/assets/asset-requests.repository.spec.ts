import { vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import { ASSET_REQUESTS_TABLE_NAME, type AssetAvailabilityFilterRecord, type AssetRequestRecord } from '../../entity/assets/asset.entity';
import { LocalAssetsMapper } from '../../mappers/assets/asset.mapper';
import { LocalAssetRequestsRepository } from './asset-requests.repository';

function request(id: string, start: string, end: string, overrides: Partial<AssetRequestRecord> = {}): AssetRequestRecord {
  return {
    id, userId: 'borrower', name: 'Borrower', initials: 'B', gender: 'woman',
    assetId: 'van', ownerUserId: 'owner', ownerKey: 'asset:van', assetCapacity: 8,
    status: 'accepted', note: '', requestKind: 'borrow', requestedAtIso: start,
    booking: { startAtIso: start, endAtIso: end, quantity: 2 },
    createdMs: 1, updatedMs: 1, createdAtIso: start, updatedAtIso: start, ...overrides
  };
}

describe('asset availability pages', () => {
  const query = {userId: 'owner', assetId: 'van', pageSize: 1};
  let db: WorkspaceLocalMemoryDb;
  let repository: LocalAssetRequestsRepository;

  beforeEach(async () => {
    TestBed.configureTestingModule({});
    db = TestBed.inject(WorkspaceLocalMemoryDb);
    await db.resetStorage();
    repository = TestBed.inject(LocalAssetRequestsRepository);
  });
  afterEach(() => TestBed.resetTestingModule());

  function seed(rows: AssetRequestRecord[]) {
    db.write(state => ({...state, [ASSET_REQUESTS_TABLE_NAME]: {
      ids: rows.map(row => row.id), byId: Object.fromEntries(rows.map(row => [row.id, row])), idsByOwnerKey: {}
    }}));
  }

  it('uses the requested page without a cursor and honors an explicit zero cursor', () => {
    seed([request('a', '2040-01-01T10:00', '2040-01-01T11:00'), request('b', '2040-01-02T10:00', '2040-01-02T11:00')]);
    const page = (cursor?: string | null) => LocalAssetsMapper.toAssetAvailabilityDtoPage(
      repository.queryAssetAvailabilityRecordPage({...query, page: 1, cursor}));
    expect(page().items.map(row => row.id)).toEqual(['b']);
    expect(page(' ').items[0].id).toBe('b');
    expect(page('0').items[0].id).toBe('a');
    expect(page('-1').items[0].id).toBe('b');
    expect(page('0.5').items[0].id).toBe('b');
  });

  it('pages local calendar days through the spring transition in both directions', () => {
    const range = {...query, rangeStart: '2026-03-28', rangeEnd: '2026-03-31', page: 1, pageSize: 2};
    const later = LocalAssetsMapper.toAssetAvailabilityStatDtoPage(repository.queryAssetAvailabilityStatRecordPage(range));
    expect(later.items.map(row => row.dateIso)).toEqual(['2026-03-30', '2026-03-31']);
    expect(later.total).toBe(4);
    expect(later.nextCursor).toBeNull();
    const earlier = LocalAssetsMapper.toAssetAvailabilityStatDtoPage(
      repository.queryAssetAvailabilityStatRecordPage({...range, order: 'earlier', cursor: null}));
    expect(earlier.items.map(row => row.dateIso)).toEqual(['2026-03-29', '2026-03-28']);
  });

  it('counts overlaps across pages, excluding touching endpoints and unrelated or deleted requests', () => {
    const at = (hour: number) => '2040-01-02T' + hour + ':00';
    seed([
      request('before', at(10), at(11)), request('during', at(11), at(13)),
      request('after', at(13), at(14)), request('pending', at(11), at(12), {status: 'pending'}),
      request('manual', at(11), at(12), {requestKind: 'manual', status: 'pending'}),
      request('deleted', at(11), at(12), {recordStatus: 'D'}),
      request('private', at(11), at(12), {ownerUserId: 'other'})
    ]);
    const result = LocalAssetsMapper.toAssetAvailabilityDtoPage(
      repository.queryAssetAvailabilityRecordPage({...query, page: 1, pageSize: 2}));
    expect(result.total).toBe(5);
    expect(result.items).toMatchObject([
      {id: 'during', occupied: 3, remaining: 5, pendingCount: 1, pendingQuantity: 2},
      {id: 'manual', occupied: 3, remaining: 5, status: 'assigned'}
    ]);
    const range = { ...query, rangeStart: '2040-01-02', rangeEnd: '2040-01-02' };
    const stats = LocalAssetsMapper.toAssetAvailabilityStatDtoPage(repository.queryAssetAvailabilityStatRecordPage(range));
    expect(stats.items[0]).toMatchObject({capacity: 8, itemCount: 5, occupied: 7, pendingCount: 1, pendingQuantity: 2});
    const pending = LocalAssetsMapper.toAssetAvailabilityDtoPage(
      repository.queryAssetAvailabilityRecordPage({...range, filter: 'pending-requests'}));
    expect(pending.items[0]).toMatchObject({id: 'pending', occupied: 7, remaining: -1, pendingQuantity: 2});
  });

  it('uses slot labels for undated requests only outside a date filter', () => {
    const undated = request('no-date', '', '', {requestedAtIso: '2040-01-02T10:00', status: 'pending'});
    const dated = request('dated', '2040-01-02T11:00', '2040-01-02T12:00');
    undated.booking!.slotLabel = dated.booking!.slotLabel = 'Pickup';
    seed([undated, dated, request('other', '', '', {requestedAtIso: '2040-01-02T13:00'})]);
    const rows = (dateIso?: string) => LocalAssetsMapper.toAssetAvailabilityDtoPage(
      repository.queryAssetAvailabilityRecordPage({...query, dateIso, pageSize: 5})).items;
    expect(rows()).toMatchObject([
      {id: 'no-date', occupied: 2, pendingQuantity: 2, scheduleLabel: 'Pickup'},
      {id: 'dated', occupied: 2, pendingQuantity: 2},
      {id: 'other', occupied: 2, pendingQuantity: 0}
    ]);
    expect(rows('2040-01-02')).toMatchObject([{id: 'dated', occupied: 2, pendingQuantity: 0}]);
  });

  it('indexes 300 intervals once across a 20-row page and includes off-page overlaps', () => {
    const requests = Array.from({length: 300}, (_, i) => request(String(i), '2040-01-01T10:00', '2040-01-01T12:00'));
    const records = requests.slice(60, 80).map(request => ({request, requests, dateRange: null}));
    const parse = vi.spyOn(LocalAssetsMapper, 'assetRequestDateRange');
    try {
      const result = LocalAssetsMapper.toAssetAvailabilityDtoPage({records, total: requests.length, nextCursor: '80'});
      expect(result.items.map(item => item.occupied)).toEqual(Array(20).fill(600));
      expect(parse.mock.calls.length).toBeLessThanOrEqual(320);
    } finally {
      parse.mockRestore();
    }
  });

  it('orders equal timestamps by status then id and separates past bookings from future ones', () => {
    const past = (id: string, extra: Partial<AssetRequestRecord> = {}) =>
      request(id, '2020-03-05T10:00', '2020-03-05T11:00', extra);
    seed([past('z'), past('b'), past('a', {status: 'pending'}), past('m', {requestKind: 'manual'}),
      request('older', '2020-03-04', '2020-03-05'), request('unknown', '', '', {booking: null}),
      request('next', '2040-03-04', '2040-03-05')]);
    const range = {...query, pageSize: 10, order: 'earlier' as const};
    const ids = (filter?: AssetAvailabilityFilterRecord) =>
      repository.queryAssetAvailabilityRecordPage({...range, filter}).records.map(row => row.request.id);
    expect(ids()).toEqual(['a', 'b', 'z', 'm', 'older']);
    expect(ids('active-items')).toEqual(['b', 'z', 'm', 'older']);
    expect(ids('borrowed-items')).toEqual(['b', 'z', 'older']);
    expect(ids('pending-requests')).toEqual(['a']);
    const stats = (order: 'earlier' | 'later') => LocalAssetsMapper.toAssetAvailabilityStatDtoPage(
      repository.queryAssetAvailabilityStatRecordPage({...range, order, filter: 'active-items',
        rangeStart: '2020-03-05', rangeEnd: '2020-03-04'}));
    expect(stats('earlier').items).toMatchObject([
      {dateIso: '2020-03-05', itemCount: 3, occupied: 5}, {dateIso: '2020-03-04', itemCount: 1, occupied: 2}
    ]);
    expect(stats('later').items.map(day => day.itemCount)).toEqual([0, 0]);
  });

  it('accepts inclusive calendar dates, precise time boundaries and one-sided ranges', () => {
    seed([request('a', '2040-01-01T22:00', '2040-01-02T10:00'),
      request('b', '2040-01-02T10:00', '2040-01-02T13:00'), request('c', '2040-01-03T00:00', '2040-01-03T01:00')]);
    const ids = (rangeStart?: string, rangeEnd?: string) =>
      repository.queryAssetAvailabilityRecordPage({...query, pageSize: 10, rangeStart, rangeEnd}).records.map(r => r.request.id);
    expect(ids(undefined, '2040-01-02')).toEqual(['a', 'b']);
    expect(ids('2040-01-02')).toEqual(['a', 'b']);
    expect(ids('2040-01-02T11:00', '2040-01-02T10:00')).toEqual(['b']);
    expect(ids('2040-01-02T10:00', '2040-01-02T10:00')).toEqual(['b']);
    expect(ids('invalid')).toEqual(['a', 'b', 'c']);
  });

  it('keeps unscheduled, removed, expired and foreign requests out of the card counts', () => {
    const future = (id: string, extra: Partial<AssetRequestRecord> = {}) =>
      request(id, '2040-03-05T10:00', '2040-03-05T11:00', extra);
    seed([future('pending', {status: 'pending'}), future('manual', {requestKind: 'manual'}),
      future('accepted'), future('deleted', {recordStatus: 'D'}), future('foreign', {ownerUserId: 'other'}),
      request('expired', '2020-03-05T10:00', '2020-03-05T11:00'), request('unknown', '', '')]);
    const table = db.read()[ASSET_REQUESTS_TABLE_NAME];
    expect(LocalAssetsMapper.toAssetRequestMetrics(table, {ownerUserId: 'owner', id: 'van'})).toEqual({
      allItems: 3, activeItems: 2, borrowedItems: 1, assignedItems: 1, pendingItems: 1
    });
    expect(repository.queryRecordsByOwner('owner', ' ')).toEqual([]);
    expect(repository.queryRecordsByOwner('', 'van')).toEqual([]);
    expect(repository.queryAssetAvailabilityStatRecordPage({...query, assetId: ''}).total).toBe(0);
    expect(repository.queryAssetAvailabilityStatRecordPage({...query, userId: ' '}).total).toBe(0);
    expect(repository.queryAssetAvailabilityStatRecordPage(query).total).toBeGreaterThanOrEqual(28);
  });

  it('treats date-only boundaries as local midnight while preserving absolute timestamps', () => {
    const midnight = LocalAssetsMapper.parseAssetRequestDate('2026-03-29');
    expect(midnight).toEqual(new Date(2026, 2, 29));
    expect(LocalAssetsMapper.parseAssetRequestDate('2040-02-31')).toBeNull();
    expect(LocalAssetsMapper.parseAssetRequestDate('2026-03-29T01:00:00+01:00')?.toISOString())
      .toBe('2026-03-29T00:00:00.000Z');
  });

  it('projects manager actions, scoped bookings, original keys and human notes', () => {
    const make = (id: string, extra: Partial<AssetRequestRecord>) => request(id, '', '', extra);
    const booking = {eventId: 'trip', subEventId: 'hike', eventTitle: 'Trip', subEventTitle: 'Hike',
      startAtIso: '2040-05-01T22:00', endAtIso: '2040-05-02T03:00', quantity: 0};
    const requests = [
      make('van:request:1', {status: 'pending', menuActions: ['makeManager'], note: ' Need a lift '}),
      make('2', {booking, requestId: ' original ', status: 'pending', menuActions: ['makeManager'], note: 'Awaiting owner confirmation.'}),
      make('3', {booking, requestKind: 'manual', note: 'Reserved and assigned by the owner.'}),
      make('4', {booking, menuActions: ['makeManager'], note: 'Approved and synced with the plan.'}),
      make('5', {requestKind: 'invite', menuActions: ['makeManager'], note: 'Borrow request approved by the owner.'}),
      make('6', {booking: null, requestKind: undefined, menuActions: ['revokeManager'], note: 'Promoted to asset manager.'}),
      make('7', {booking: {eventId: 'trip', timeframe: 'Morning'}, requestKind: 'manual'})
    ];
    const records = requests.map(request => ({request, requests, dateRange: null}));
    const {items} = LocalAssetsMapper.toAssetAvailabilityDtoPage({records, total: records.length, nextCursor: null});
    expect(items).toMatchObject([
      {id: '1', menuActions: ['accept', 'makeManager', 'remove'], detail: 'Need a lift'},
      {id: 'original', menuActions: ['accept', 'remove'], quantity: 1, subtitle: 'Trip · Hike', scheduleLabel: expect.stringContaining('May 2')},
      {id: '3', menuActions: ['manage'], status: 'assigned'},
      {id: '4', menuActions: []},
      {id: '5', menuActions: ['makeManager']},
      {id: '6', menuActions: [], isManager: true, requestKind: 'borrow'},
      {id: '7', menuActions: [], scheduleLabel: 'Morning'}
    ]);
    expect(items.slice(1).every(row => !row.detail)).toBe(true);
  });

  it('uses the first positive capacity even when it comes from a filtered-out request', () => {
    seed([request('a', '2040-01-02', '2040-01-03', {assetCapacity: 0, status: 'pending'}),
      request('b', '2040-01-02', '2040-01-03', {assetCapacity: 6})]);
    const stats = repository.queryAssetAvailabilityStatRecordPage({...query, rangeStart: '2040-01-02', filter: 'pending-requests'});
    expect(stats.records[0].assetCapacity).toBe(6);
    expect(stats.records[0].requests.map(row => row.id)).toEqual(['a']);
  });

  it('handles a stale projection without an indexed booking and excludes invalid legacy statuses', () => {
    const row = {name: 'Imported', userId: 'guest', status: 'pending'} as AssetRequestRecord;
    const page = LocalAssetsMapper.toAssetAvailabilityDtoPage({
      total: 1, nextCursor: null, records: [{request: row, dateRange: null, requests: []}]
    });
    expect(page.items[0]).toMatchObject({id: '', capacity: 0, occupied: 0, pendingCount: 0, quantity: 1});
    const old = request('old', '2040-01-02', '2040-01-03');
    const invalid = {...old, status: 'removed'} as unknown as AssetRequestRecord;
    const table = {ids: ['old'], byId: {old: invalid}, idsByOwnerKey: {'asset:van': ['old']}};
    expect(LocalAssetsMapper.toAssetRequestMetrics(table, {ownerUserId: 'owner', id: 'van'}))
      .toEqual(LocalAssetsMapper.emptyAssetRequestMetrics());
  });
});
