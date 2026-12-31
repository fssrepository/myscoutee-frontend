import { describe, expect, it, vi } from 'vitest';
import { type KeyedSmartList, patchVisibleRow, patchVisibleRowById } from './smart-list-row';

interface Row { id: string; count: number }
type List = KeyedSmartList<Row, object>;
const row = { id: 'key', count: 2 };
const increment = (item: Row) => ({ ...item, count: item.count + 1 });

describe('SmartList live updates across snapshots', () => {
  it('passes the current row through the keyed API and leaves missing keys alone', () => {
    const patchVisibleItem = vi.fn();
    const patchVisibleItemByKey = vi.fn((id: string, patch: (item: Row) => Row) =>
      id === row.id && patch(row).count === 3);
    const list = { patchVisibleItem, patchVisibleItemByKey } as unknown as List;
    expect(patchVisibleRowById(list, 'key', increment)).toBe(true);
    expect(patchVisibleRowById(list, 'missing', increment)).toBe(false);
    patchVisibleRow(list, 'key', row, increment(row));
    expect(patchVisibleItemByKey).toHaveBeenCalledTimes(3);
    expect(patchVisibleItem).not.toHaveBeenCalled();
  });

  it('handles an absent list and resolves the pinned snapshot by ID or original row', () => {
    const patchVisibleItem = vi.fn((match: (item: Row) => boolean, patch: (item: Row) => Row) =>
      match(row) && patch(row).count === 3);
    const list = { patchVisibleItem, sourceItemSnapshot: () => row } as unknown as List;
    expect(patchVisibleRowById(undefined, 'key', increment)).toBe(false);
    patchVisibleRow(undefined, 'key', row, increment(row));
    expect(patchVisibleRowById(list, 'key', increment)).toBe(true);
    expect(patchVisibleRowById(list, 'missing', increment)).toBe(false);
    patchVisibleRow(list, 'key', { ...row }, increment(row));
    expect(patchVisibleItem).toHaveLastReturnedWith(true);
    const direct = { patchVisibleItem, sourceItemSnapshot: () => undefined } as unknown as List;
    patchVisibleRow(direct, row.id, row, increment(row));
    expect(patchVisibleItem).toHaveLastReturnedWith(true);
  });
});
