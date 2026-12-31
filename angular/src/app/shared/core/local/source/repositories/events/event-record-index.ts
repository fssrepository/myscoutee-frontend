import type { ActivityEventRecord } from '../../../../contracts/common/activity.interface';
import type { ActivityEventRecordCollection } from '../../entity/events/event.entity';

// Storage keys include the owner and record type. Keep every candidate in table
// order, including ties. WorkspaceLocalMemoryDb replaces the table on write.
const eventIndexes = new WeakMap<ActivityEventRecordCollection, {
  byEvent: Map<string, string[]>;
  byParent: Map<string, string[]>;
  aliases: Map<string, string[]>;
  order: Map<string, number>;
  slotParents: Set<string>;
}>();

export function eventIndex(table: ActivityEventRecordCollection) {
  const cached = eventIndexes.get(table);
  if (cached) return cached;
  const byEvent = new Map<string, string[]>();
  const byParent = new Map<string, string[]>();
  const aliases = new Map<string, string[]>();
  const order = new Map<string, number>();
  const slotParents = new Set<string>();
  const add = (index: Map<string, string[]>, id: string, key: string) => {
    const bucket = index.get(id);
    if (bucket) bucket.push(key);
    else index.set(id, [key]);
  };
  table.ids.forEach((key, position) => {
    const record = table.byId[key];
    if (!record) return;
    if (!order.has(key)) order.set(key, position);
    add(byEvent, record.id.trim(), key);
    if (isSlotParentRecord(record)) slotParents.add(record.id);
    const parent = record.parentEventId?.trim();
    if (parent) add(byParent, parent, key);
    const alias = sourceAlias(record);
    if (alias && alias !== record.id) add(aliases, alias, key);
  });
  const index = { byEvent, byParent, aliases, order, slotParents };
  eventIndexes.set(table, index);
  return index;
}

export function sourceAlias(record: ActivityEventRecord): string {
  return `${(record as { sourceId?: string }).sourceId ?? ''}`.trim();
}

export function isGeneratedSlotRecord(record: ActivityEventRecord | null | undefined): boolean {
  return Boolean(record?.generated) || record?.eventType === 'slot' || Boolean(record?.parentEventId);
}

export function isSlotParentRecord(record: ActivityEventRecord | null | undefined): boolean {
  return Boolean(record?.slotsEnabled) && !isGeneratedSlotRecord(record) && (record?.slotTemplates?.length ?? 0) > 0;
}

// Counts and watch state leave all keys, parent links and source aliases intact.
export function retainEventIndex(previous: ActivityEventRecordCollection, next: ActivityEventRecordCollection): void {
  eventIndexes.set(next, eventIndex(previous));
}
