import { describe, expect, it, vi } from 'vitest';
import {
  appendOwnerIds, copyIdCollection, copyOwnerIdIndex, normalizeOwnerCollection, lastBeforeTime, pageBounds, subEventDeletionSelection,
  updateCollectionRecords, upsertOwnerCollection
} from './record-collection';

describe('local record collections', () => {
  it('finds the last point strictly before the boundary even when timestamps repeat', () => {
    const points = [1, 3, 3, 5].map(time => ({time}));
    expect(lastBeforeTime([], 1)).toBeUndefined();
    expect(lastBeforeTime(points, 1)).toBeUndefined();
    expect(lastBeforeTime(points, 3)).toBe(points[0]);
    expect(lastBeforeTime(points, 4)).toBe(points[2]);
    expect(lastBeforeTime(points, 6)).toBe(points[3]);
  });

  it('extends an ordered owner index without searching the growing bucket for each row', () => {
    const ids = Array.from({ length: 300 }, (_, i) => String(i));
    const byId = Object.fromEntries(ids.map(id => [id, { ownerKey: 'trip' }]));
    const index = { trip: ['299', '0'] };
    const includes = vi.spyOn(index['trip'], 'includes');
    const result = appendOwnerIds(byId, [...ids, 'missing', '2'], index, row => row?.ownerKey ?? '');
    expect(result['trip']).toEqual(['299', ...ids.slice(0, -1)]);
    expect(includes).not.toHaveBeenCalled();
  });

  it('repairs owner keys and missing ids only when rebuilding a legacy index', () => {
    const source = { ids: [' a ', 'b', 'gone', null],
      byId: { a: { ownerKey: ' trip ' }, b: { ownerId: 'trip' } }, idsByOwnerKey: { old: [1], invalid: null } };
    expect(normalizeOwnerCollection(source, true)).toMatchObject({ ids: ['a', 'b'], idsByOwnerKey: { trip: ['a', 'b'] } });
    expect(normalizeOwnerCollection(source)).toMatchObject({ idsByOwnerKey: { old: ['1'], invalid: [] } });
    expect(normalizeOwnerCollection({ byId: source.byId }).idsByOwnerKey).toEqual({ trip: ['a'] });
    expect(normalizeOwnerCollection({ byId: { c: {} } }, true).idsByOwnerKey).toEqual({});
    expect(normalizeOwnerCollection(null)).toEqual({ byId: {}, ids: [], idsByOwnerKey: {} });
    expect(copyOwnerIdIndex('invalid')).toEqual({});
    expect(copyOwnerIdIndex({ skip: [1], missing: false, ids: [1, 2] }, key => key === 'skip' ? null : key,
      id => id !== '2')).toEqual({ ids: ['1'] });
    expect(copyIdCollection(null, true)).toEqual({ byId: {}, ids: [] });
    expect(copyIdCollection({ byId: source.byId }).ids).toEqual(['a', 'b']);
    expect(copyIdCollection({ ids: [1] }).ids).toEqual(['1']);
  });

  it('preserves snapshots during insert, replacement and scoped bulk changes', () => {
    const first = { id: 'a', ownerKey: 'trip' };
    const table = upsertOwnerCollection({ byId: {}, ids: [], idsByOwnerKey: {} }, first);
    expect(table.byId['a']).toBe(first);
    const same = upsertOwnerCollection(table, first);
    expect(same.idsByOwnerKey['trip']).toBe(table.idsByOwnerKey['trip']);
    const copy = upsertOwnerCollection(table, { ...first, ownerKey: ' trip ' }, true);
    expect(copy.byId['a']).not.toBe(first);
    expect(copy.idsByOwnerKey['trip']).not.toBe(table.idsByOwnerKey['trip']);
    expect(copy.idsByOwnerKey['trip']).toEqual(['a']);
    const second = upsertOwnerCollection(copy, { id: 'b', ownerKey: ' ' }, true);
    expect(second.idsByOwnerKey).toEqual({ trip: ['a'] });
    const updated = updateCollectionRecords({ ...second, ids: [...second.ids, 'missing'] },
      row => row.id === 'a', row => ({ ...row, ownerKey: 'other' }));
    expect(updated.changedCount).toBe(1);
    expect(updated.byId['a'].ownerKey).toBe('other');
    expect(updated.byId['b']).toBe(second.byId['b']);
    expect(second.byId['a'].ownerKey).toBe(' trip ');
  });

  it('normalizes deletion targets without broadening an empty selection', () => {
    expect(subEventDeletionSelection(' ', ['a'])).toBeNull();
    expect(subEventDeletionSelection('trip', [])).toBeNull();
    expect(subEventDeletionSelection(null!, null!)).toBeNull();
    const result = subEventDeletionSelection(' trip ', [' a ', 'a', '', null!]);
    expect(result?.normalizedParentEventId).toBe('trip');
    expect(result?.normalizedSubEventIds).toEqual(new Set(['a']));
    expect(result?.nowIso).toBe(new Date(result!.nowMs).toISOString());
  });

  it('uses valid offsets including zero and falls back to page for absent or malformed cursors', () => {
    const bounds = (cursor?: string | null) => pageBounds(13, { page: 1, pageSize: 5, cursor }, 10);
    expect(bounds('0')).toEqual({start: 0, end: 5, nextCursor: '5'});
    expect(bounds(' +10 ')).toEqual({start: 10, end: 13, nextCursor: null});
    expect(bounds('100')).toEqual({start: 13, end: 13, nextCursor: null});
    [undefined, null, '', '  ', '1.2', '1e1', '-1', '2147483648'].forEach(cursor => {
      expect(bounds(cursor)).toEqual({start: 5, end: 10, nextCursor: '10'});
    });
    expect(pageBounds(30, {pageSize: 5}, 10)).toEqual({start: 0, end: 5, nextCursor: '5'});
    expect(pageBounds(30, {page: -2, pageSize: 0}, 10)).toEqual({start: 0, end: 10, nextCursor: '10'});
  });
});
