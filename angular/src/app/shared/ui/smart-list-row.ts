import type { SmartListComponent } from '@fssrepository/myscoutee-components';

// Keep the first marker in the scrollable content. SmartList aligns it under
// the sticky header and omits it automatically when the list cannot scroll.
export const GROUPED_LIST_SCROLL = {
  showStickyHeader: true,
  snapMode: 'mandatory',
  scrollPaddingTop: '2.6rem',
  initialScrollAnchor: 'first-item'
} as const;

// Older snapshots only support predicates. Keep the compatibility path in one place.
export type KeyedSmartList<T, F extends object> = SmartListComponent<T, F> & {
  visibleItemByKey?: (key: string) => T | undefined;
  patchVisibleItemByKey?: (key: string, patch: Partial<T> | ((item: T) => T)) => boolean;
};

export function patchVisibleRow<T, F extends object>(
  list: KeyedSmartList<T, F> | undefined, key: string, previous: T, next: T
): void {
  if (!list) return;
  if (list.patchVisibleItemByKey) {
    list.patchVisibleItemByKey(key, () => next);
    return;
  }
  const visible = list.sourceItemSnapshot(key) ?? previous;
  list.patchVisibleItem(row => row === visible, () => next);
}

// A missing key on a new snapshot means the row has gone. Never retry by scanning.
export function patchVisibleRowByKey<T, F extends object>(
  list: KeyedSmartList<T, F> | undefined, key: string, match: (row: T) => boolean,
  patch: Partial<T> | ((row: T) => T)
): boolean {
  if (!list) return false;
  return list.patchVisibleItemByKey
    ? list.patchVisibleItemByKey(key, patch)
    : list.patchVisibleItem(match, patch);
}

// Only for lists configured with trackBy: (_, row) => row.id.
export function patchVisibleRowById<T extends { id: string }, F extends object>(
  list: KeyedSmartList<T, F> | undefined, id: string, patch: Partial<T> | ((row: T) => T)
): boolean {
  return patchVisibleRowByKey(list, id, row => row.id === id, patch);
}
