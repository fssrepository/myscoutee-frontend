import { eventIndex } from '../../repositories/events/event-record-index';
import { baseGroupId, groupType } from '../../../../contracts/groups/group-type';
import type { WorkspaceMemorySchema } from '../../../common/workspace-memory.schema';
import { moderationHasBeenPublic, type ContentModerationItem, type ModerationCategory } from '../../../../contracts/content/content-moderation.interface';
import { CONTENT_MODERATION_TABLE_NAME, contentModerationSnapshot, type ContentModerationTable } from '../../entity/content/content-moderation.entity';
import { ASSETS_TABLE_NAME } from '../../entity/assets/asset.entity';
import { EVENTS_TABLE_NAME } from '../../entity/events/event.entity';
import { PHOTO_FEED_TABLE_NAME } from '../../entity/content/photo-feed.entity';
import { USERS_TABLE_NAME } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/accounts/user.entity';
import { COMMUNITY_GROUPS_TABLE_NAME } from '../../entity/groups/community-group.entity';
import { MODERATION_STATUSES } from '../../../../contracts/content/content-moderation.interface';

export function changeModerationItem(table: ContentModerationTable, item: ContentModerationItem): ContentModerationTable {
  return { ...table, decisions: [item] };
}

function applyItem(table: ContentModerationTable, item: ContentModerationItem, original: ContentModerationTable): ContentModerationTable {
  const previous = table.items[item.id];
  item = { ...item, publiclyVisibleOnce: moderationHasBeenPublic(item) || (!!previous && moderationHasBeenPublic(previous)) };
  const scope = contentModerationSnapshot(table, item.workspaceGroupId);
  const counts = { ...scope.counts, [item.category]: { ...(scope.counts[item.category] ?? {}) } };
  if (previous && !previous.deleted) counts[item.category][previous.status] = Math.max(0, (counts[item.category][previous.status] ?? 0) - 1);
  if (!item.deleted) counts[item.category][item.status] = (counts[item.category][item.status] ?? 0) + 1;
  const updated = { ...scope, revision: scope.revision + 1, counts,
    pendingCount: scope.pendingCount + Number(!item.deleted && item.status === 'under-review') - Number(!!previous && !previous.deleted && previous.status === 'under-review') };
  const items = table.items === original.items ? { ...table.items } : table.items;
  items[item.id] = item;
  return { ...table, ...(item.workspaceGroupId ? { scopes: { ...table.scopes, [item.workspaceGroupId]: updated } } : updated),
    items };
}

/** Canonical write hook: applies deltas for submissions and the saved decision to the underlying item. */
export function maintainContentModeration(previous: WorkspaceMemorySchema, next: WorkspaceMemorySchema): WorkspaceMemorySchema {
  const original = next[CONTENT_MODERATION_TABLE_NAME];
  let moderation = original;
  const changed = new Map<ModerationCategory, string[]>();
  if (original.decisions) {
    const { decisions, ...table } = original;
    moderation = table;
    for (const item of decisions) {
      moderation = applyItem(moderation, item, original);
      const keys = changed.get(item.category) ?? [];
      if (item.category === 'event') keys.push(...eventIndex(next[EVENTS_TABLE_NAME]).byEvent.get(item.sourceId) ?? []);
      else keys.push(item.sourceId);
      changed.set(item.category, keys);
    }
  }
  const mappings = [[ASSETS_TABLE_NAME, 'asset'], [EVENTS_TABLE_NAME, 'event'], [PHOTO_FEED_TABLE_NAME, 'feed'], [COMMUNITY_GROUPS_TABLE_NAME, 'group']] as const;
  let result = next;
  for (const [tableKey, category] of mappings) {
    const keys = changed.get(category);
    if (!keys && previous[tableKey] === next[tableKey]) continue;
    const table = next[tableKey];
    const records = table.byId as unknown as Record<string, Record<string, unknown>>;
    const old = previous[tableKey].byId as unknown as Record<string, Record<string, unknown>>;
    let updated = records;
    for (const key of keys ?? Object.keys(records)) {
      const value = records[key];
      if (!value || (!keys && old[key] === value)) continue;
      if (category === 'event' && (value['generated'] || value['parentEventId'] || value['status'] === 'DR')) continue;
      const sourceId = String(value['id'] ?? key);
      const id = `${category}:${sourceId}`;
      let item = moderation.items[id];
      if (!item && old[key] !== value && !['T', 'D', 'I'].includes(String(value['status'] ?? 'A'))) {
        const ownerUserId = String(value['creatorUserId'] ?? value['ownerUserId'] ?? value['userId'] ?? '');
        const workspaceGroupId = category === 'group' ? baseGroupId(groupType(value['groupType'])) : next[USERS_TABLE_NAME].byId[ownerUserId]?.workspaceGroupId ?? null;
        const settings = contentModerationSnapshot(moderation, workspaceGroupId).settings;
        const status = !settings.enabled || (settings.autoApprove && settings.delayMinutes === 0 && settings.categories.includes(category))
          ? 'accepted' : 'under-review';
        const images = value['imageUrls'] as string[] | undefined;
        item = { id, category, sourceId, ownerUserId, workspaceGroupId,
          title: String(value['title'] ?? value['name'] ?? value['creatorName'] ?? ''), imageUrl: String(value['imageUrl'] ?? images?.[0] ?? ''),
          submittedAtIso: new Date().toISOString(), status, version: 1, commandId: `submit:${id}`, reviewedBy: '', reviewedAtIso: '' };
        moderation = applyItem(moderation, item, original);
      }
      if (!item) continue;
      if (category === 'group' && value['moderationStatus'] === item.status) continue;
      const patch: Record<string, unknown> = { ...value, moderationStatus: item.status };
      if (category === 'group') patch['version'] = Number(value['version'] ?? 0) + 1;
      if (category === 'feed') patch['deleted'] = !!item.deleted;
      if (category !== 'feed' && category !== 'group') {
        if (item.status === 'accepted') {
          if (value['moderationPreviousStatus']) {
            if (value['status'] === 'B') patch['status'] = value['moderationPreviousStatus'];
            delete patch['moderationPreviousStatus'];
          }
        } else if (!['DR', 'T', 'D'].includes(String(value['status']))) {
          patch['moderationPreviousStatus'] = value['moderationPreviousStatus'] ?? value['status'] ?? 'A';
          patch['status'] = 'B';
        }
      }
      if (updated === records) updated = { ...records };
      updated[key] = patch;
    }
    if (updated !== records) result = { ...result, [tableKey]: { ...table, byId: updated } } as WorkspaceMemorySchema;
  }
  const scopes = moderation.scopes;
  const changedScopes = scopes !== previous[CONTENT_MODERATION_TABLE_NAME].scopes ? scopes : undefined;
  for (const [groupId, scope] of Object.entries(changedScopes ?? {})) {
    if (scope === previous[CONTENT_MODERATION_TABLE_NAME].scopes?.[groupId]) continue;
    const table = result[COMMUNITY_GROUPS_TABLE_NAME], group = table.byId[groupId];
    if (!group || (group.moderationQueueRevision ?? -1) >= scope.revision) continue;
    // Persist the committed counter in the same memory write as the decision/submission.
    result = { ...result, [COMMUNITY_GROUPS_TABLE_NAME]: { ...table, byId: { ...table.byId,
      [groupId]: { ...group, moderationPending: scope.pendingCount, moderationQueueRevision: scope.revision, version: group.version + 1 }
    } } };
  }
  if (previous[PHOTO_FEED_TABLE_NAME] !== result[PHOTO_FEED_TABLE_NAME]) {
    const oldRows = previous[PHOTO_FEED_TABLE_NAME].byId;
    const rows = result[PHOTO_FEED_TABLE_NAME].byId;
    const users = result[USERS_TABLE_NAME];
    let byId = users.byId;
    const countsByOwner = new Map<string, Record<string, number>>();
    const rebuild = new Set<string>();
    const adjust = (row: typeof rows[string], delta: number) => {
      if (!row || row.deleted || !row.moderationStatus) return;
      const owner = row.creatorUserId;
      const existing = users.byId[owner]?.feedCounters?.counts;
      if (delta < 0 && !existing) rebuild.add(owner);
      const counts = countsByOwner.get(owner) ?? { accepted: 0, rejected: 0, blocked: 0, 'under-review': 0, ...existing };
      const status = row.moderationStatus;
      counts[status] += delta;
      countsByOwner.set(owner, counts);
    };
    const ids = changed.get('feed') ?? new Set([...Object.keys(oldRows), ...Object.keys(rows)]);
    for (const id of ids) {
      if (oldRows[id] === rows[id]) continue;
      adjust(oldRows[id], -1);
      adjust(rows[id], 1);
    }
    if (rebuild.size) {
      // Older local profiles can predate feed counters. Recover all missing owners in one pass.
      for (const owner of rebuild) countsByOwner.delete(owner);
      for (const row of Object.values(rows)) if (rebuild.has(row.creatorUserId)) adjust(row, 1);
    }
    for (const [owner, counts] of countsByOwner) {
      const user = users.byId[owner];
      if (!user || MODERATION_STATUSES.every(status => (user.feedCounters?.counts[status] ?? 0) === counts[status])) continue;
      if (byId === users.byId) byId = { ...users.byId };
      byId[owner] = { ...user, feedCounters: { revision: (user.feedCounters?.revision ?? 0) + 1, counts } };
    }
    if (byId !== users.byId) result = { ...result, [USERS_TABLE_NAME]: { ...users, byId } };
  }
  return moderation === result[CONTENT_MODERATION_TABLE_NAME] ? result : { ...result, [CONTENT_MODERATION_TABLE_NAME]: moderation };
}
