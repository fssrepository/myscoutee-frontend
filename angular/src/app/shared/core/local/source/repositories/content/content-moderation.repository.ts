import { Injectable, inject } from '@angular/core';
import { AppUtils } from '@fssrepository/myscoutee-base/app/shared/core/base/app-utils';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import { CONTENT_MODERATION_TABLE_NAME, contentModerationSnapshot, type ContentModerationTable } from '../../entity/content/content-moderation.entity';
import { changeModerationItem } from '../../builders/content/content-moderation.builder';
import type { ContentModerationItem, ContentModerationDecision, ContentModerationSettings, ContentModerationSnapshot, ModerationCategoryFilter, ModerationStatus } from '../../../../contracts/content/content-moderation.interface';
import { moderationCount, moderationDecisionAllowed } from '../../../../contracts/content/content-moderation.interface';
import type { ListQuery } from '@fssrepository/myscoutee-components';
@Injectable({ providedIn: 'root' })
export class LocalContentModerationRepository {
  private readonly db = inject(WorkspaceLocalMemoryDb);
  async whenReady() { await this.db.whenReady(); }
  state(): ContentModerationTable { return this.db.read()[CONTENT_MODERATION_TABLE_NAME]; }
  snapshot(groupId?: string | null): ContentModerationSnapshot { return contentModerationSnapshot(this.state(), groupId); }
  item(id: string) { return this.state().items[id]; }
  // The write hook replaces items on a decision. A poll or settings change keeps the same index.
  private readonly queueIndexes = new WeakMap<ContentModerationTable['items'], Map<string, Partial<Record<ModerationStatus, string[]>>>>();

  private queue(items: ContentModerationTable['items'], groupId: string | null | undefined, status: ModerationStatus) {
    let index = this.queueIndexes.get(items);
    if (!index) {
      index = new Map();
      for (const id of Object.keys(items).sort(AppUtils.compareCodeUnits)) {
        const item = items[id];
        if (item.deleted) continue;
        const scope = item.workspaceGroupId ?? '';
        let queues = index.get(scope);
        if (!queues) {
          queues = {};
          index.set(scope, queues);
        }
        (queues[item.status] ??= []).push(id);
      }
      this.queueIndexes.set(items, index);
    }
    return index.get(groupId ?? '')?.[status] ?? [];
  }

  page(category: ModerationCategoryFilter, status: ModerationStatus, query: ListQuery, groupId?: string | null) {
    const snapshot = this.snapshot(groupId);
    const total = moderationCount(snapshot, category, status);
    const records = this.state().items;
    const ids = this.queue(records, groupId, status);
    const limit = Math.max(1, Math.min(50, query.pageSize || 10));
    // IDs are category:sourceId. Use the same binary ordering for sorting and the exclusive cursor.
    const prefix = category === 'all' ? '' : category + ':';
    const cursor = query.cursor ?? '';
    let start = 0, end = ids.length;
    while (start < end) {
      const mid = Math.floor((start + end) / 2);
      if (ids[mid] <= cursor || ids[mid] < prefix) start = mid + 1;
      else end = mid;
    }
    const items: ContentModerationItem[] = [];
    while (start < ids.length && ids[start].startsWith(prefix)) {
      if (items.length === limit) return { items, total, snapshot, nextCursor: items.at(-1)!.id };
      items.push(records[ids[start++]]);
    }
    return { items, total, snapshot, nextCursor: null };
  }

  async saveSettings(settings: ContentModerationSettings, revision: number, groupId?: string | null) {
    this.db.write(state => {
      const current = state[CONTENT_MODERATION_TABLE_NAME];
      const scope = contentModerationSnapshot(current, groupId);
      if (scope.revision !== revision) throw new Error('moderation.changed');
      const updated = { ...scope, revision: revision + 1, settings: { ...settings, categories: [...settings.categories] } };
      return { ...state, [CONTENT_MODERATION_TABLE_NAME]: { ...current,
        ...(groupId ? { scopes: { ...current.scopes, [groupId]: updated } } : updated) } };
    });
    await this.db.flushToIndexedDb(); return this.snapshot(groupId);
  }
  async decide(id: string, request: ContentModerationDecision, admin?: import('../../../../contracts/administration/admin.interface').AdminUserDto) {
    this.db.write(state => {
      const current = state[CONTENT_MODERATION_TABLE_NAME], item = current.items[id];
      if (!item || item.deleted) throw new Error('moderation.changed');
      if (item.commandId === request.commandId) return state;
      if (!contentModerationSnapshot(current, item.workspaceGroupId).settings.enabled && request.status !== 'accepted') throw new Error('moderation.changed');
      if (item.version !== request.expectedVersion) throw new Error('moderation.changed');
      if (!moderationDecisionAllowed(item, request.status)) throw new Error('moderation.failed');
      const next = changeModerationItem(current, { ...item, status: request.status,
        version: item.version + 1, commandId: request.commandId, reviewedBy: request.adminUserId, reviewedAtIso: new Date().toISOString() });
      if (request.message.trim() && ['rejected', 'blocked'].includes(request.status)) {
        if (!admin) throw new Error('moderation.failed');
        next.pendingMessages = [...(current.pendingMessages ?? []), { commandId: request.commandId, ownerUserId: item.ownerUserId, message: request.message.trim(), admin }];
      }
      return { ...state, [CONTENT_MODERATION_TABLE_NAME]: next };
    });
    await this.db.flushToIndexedDb(); return this.snapshot();
  }
  async acknowledgeMessage(commandId: string) {
    this.db.write(state => ({ ...state, [CONTENT_MODERATION_TABLE_NAME]: { ...state[CONTENT_MODERATION_TABLE_NAME],
      pendingMessages: (state[CONTENT_MODERATION_TABLE_NAME].pendingMessages ?? []).filter(item => item.commandId !== commandId) } }));
    await this.db.flushToIndexedDb();
  }
  async approveDue(now = Date.now(), groupId: string | null = null): Promise<number> {
    const decisions: ContentModerationItem[] = [];
    this.db.write(state => {
      const table = state[CONTENT_MODERATION_TABLE_NAME];
      const settings = contentModerationSnapshot(table, groupId).settings;
      if (settings.enabled && (!settings.autoApprove || !settings.categories.length)) return state;
      const pending = this.queue(table.items, groupId, 'under-review');
      const candidates = settings.enabled
        ? pending.filter(id => {
            const item = table.items[id];
            return settings.categories.includes(item.category)
              && Date.parse(item.submittedAtIso) + settings.delayMinutes * 60000 <= now;
          }).sort((a, b) => table.items[a].submittedAtIso.localeCompare(table.items[b].submittedAtIso))
        : pending.concat(this.queue(table.items, groupId, 'blocked'), this.queue(table.items, groupId, 'rejected')).sort(AppUtils.compareCodeUnits);
      for (const id of candidates) {
        const item = table.items[id];
        decisions.push({ ...item, status: 'accepted', version: item.version + 1,
          commandId: `${settings.enabled ? 'auto' : 'disable'}:${item.id}:${item.version}`,
          reviewedBy: settings.enabled ? 'content-auto-approve' : 'content-moderation-disabled', reviewedAtIso: new Date(now).toISOString() });
        if (decisions.length === 100) break;
      }
      return decisions.length ? { ...state, [CONTENT_MODERATION_TABLE_NAME]: { ...table, decisions } } : state;
    });
    if (decisions.length) await this.db.flushToIndexedDb();
    return decisions.length;
  }
}
