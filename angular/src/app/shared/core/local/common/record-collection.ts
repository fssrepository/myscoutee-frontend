export interface OwnerRecordCollection<T> {
  byId: Record<string, T>;
  ids: string[];
  idsByOwnerKey: Record<string, string[]>;
}

export function copyOwnerIdIndex(
  raw: unknown,
  normalizeKey: (key: string) => string | null = key => key,
  acceptId: (id: string) => boolean = () => true,
  keepInvalidBuckets = false
): Record<string, string[]> {
  const index: Record<string, string[]> = {};
  if (!raw || typeof raw !== 'object') return index;
  for (const [rawKey, ids] of Object.entries(raw)) {
    const key = normalizeKey(rawKey);
    if (key === null) continue;
    if (!Array.isArray(ids)) {
      if (keepInvalidBuckets) index[key] = [];
      continue;
    }
    index[key] = ids.map(id => String(id)).filter(acceptId);
  }
  return index;
}

export function appendOwnerIds<T>(
  byId: Record<string, T>, ids: readonly string[], index: Record<string, string[]>,
  ownerKey: (record: T | undefined) => string
): Record<string, string[]> {
  const known = new Map<string, Set<string>>();
  ids.forEach(id => {
    const key = ownerKey(byId[id]);
    if (!key) return;
    const bucket = index[key] ??= [];
    let seen = known.get(key);
    if (!seen) {
      seen = new Set(bucket);
      known.set(key, seen);
    }
    if (!seen.has(id)) {
      bucket.push(id);
      seen.add(id);
    }
  });
  return index;
}

export function normalizeOwnerCollection<T extends { ownerKey: string; ownerId?: string }>(
  value: unknown, rebuildIndex = false
): OwnerRecordCollection<T> {
  const source = value as Partial<OwnerRecordCollection<T>> | null | undefined;
  const byId = source?.byId && typeof source.byId === 'object' ? { ...source.byId } : {};
  const ids = Array.isArray(source?.ids)
    ? rebuildIndex ? source.ids.map(id => `${id ?? ''}`.trim()).filter(id => Boolean(byId[id])) : source.ids.map(id => `${id}`)
    : Object.keys(byId);
  const index = rebuildIndex ? {} : copyOwnerIdIndex(source?.idsByOwnerKey, undefined, undefined, true);
  const idsByOwnerKey = appendOwnerIds(byId, ids, index, record =>
    `${record?.ownerKey ?? (rebuildIndex ? record?.ownerId : '') ?? ''}`.trim());
  return { byId, ids, idsByOwnerKey };
}

export function upsertOwnerCollection<T extends { id: string; ownerKey: string }>(
  table: OwnerRecordCollection<T>, record: T, copyRecord = false
): OwnerRecordCollection<T> {
  const byId = { ...table.byId, [record.id]: copyRecord ? { ...record } : record };
  const ids = table.ids.includes(record.id) ? [...table.ids] : [...table.ids, record.id];
  const idsByOwnerKey = { ...table.idsByOwnerKey };
  const ownerKey = copyRecord ? record.ownerKey.trim() : record.ownerKey;
  if (!copyRecord || ownerKey) {
    const bucket = idsByOwnerKey[ownerKey] ?? [];
    const included = bucket.includes(record.id);
    if (!included) idsByOwnerKey[ownerKey] = [...bucket, record.id];
    else if (copyRecord) idsByOwnerKey[ownerKey] = [...bucket];
  }
  return { byId, ids, idsByOwnerKey };
}

export function copyIdCollection<T>(source: Partial<{ byId: Record<string, T>; ids: unknown[] }> | null | undefined, missingIdsAsEmpty = false): { byId: Record<string, T>; ids: string[] } {
  const byId = source?.byId && typeof source.byId === 'object' ? { ...source.byId } : {};
  const ids = Array.isArray(source?.ids) ? source.ids.map(id => String(id)) : missingIdsAsEmpty ? [] : Object.keys(byId);
  return { byId, ids };
}

export function subEventDeletionSelection(parentEventId: string, subEventIds: readonly string[]) {
 const normalizedParentEventId = String(parentEventId ?? '').trim();const normalizedSubEventIds = new Set((subEventIds ?? []).map(id => String(id ?? '').trim()).filter(Boolean));
 if (!normalizedParentEventId || normalizedSubEventIds.size === 0) return null;
 const nowMs = Date.now();return {normalizedParentEventId, normalizedSubEventIds, nowMs, nowIso: new Date(nowMs).toISOString()};
}
export function updateCollectionRecords<T>(table: {byId: Record<string, T>;ids: string[]}, matches: (record: T) => boolean, update: (record: T) => T) {
 const byId = {...table.byId};let changedCount = 0;
 for (const id of table.ids) {const record = byId[id];if (!record || !matches(record)) continue;byId[id] = update(record);changedCount += 1;}
 return {byId, changedCount};
}

// The predicate must hold for a prefix of the sorted rows.
export function partitionPoint<T>(rows: readonly T[], inPrefix: (row: T) => boolean): number {
  let low = 0;
  let high = rows.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (inPrefix(rows[mid])) low = mid + 1;
    else high = mid;
  }
  return low;
}

// The input is sorted by ascending time. An equal timestamp is outside the open upper bound.
export function lastBeforeTime<T extends {time: number}>(points: readonly T[], time: number): T | undefined {
  return points[partitionPoint(points, point => point.time < time) - 1];
}

export function pageBounds(
  total: number,
  query: { page?: number | null; pageSize: number; cursor?: string | null },
  defaultSize: number
) {
  const size = Math.max(1, Math.trunc(Number(query.pageSize) || defaultSize));
  const cursor = query.cursor?.trim() ?? '';
  const offset = /^\+?\d+$/.test(cursor) ? Number(cursor) : Number.NaN;
  const page = Math.max(0, Math.trunc(Number(query.page) || 0));
  const start = Math.min(total, offset <= 2_147_483_647 ? offset : page * size);
  const end = Math.min(total, start + size);
  return { start, end, nextCursor: end < total ? String(end) : null };
}
