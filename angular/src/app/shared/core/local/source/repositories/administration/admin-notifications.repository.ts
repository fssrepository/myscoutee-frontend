import { failedAdminJobCount } from '../../../../base/builders/administration/admin-configuration.builder';
import type { AdminNotificationCenterState, AdminNotificationRule } from '../../../../contracts/administration/admin.interface';
import { Injectable, inject } from '@angular/core';

import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import { APP_INDEXED_DB_KEYS } from '../../../../common/product-storage';

type NotificationStore = AdminNotificationCenterState & {
  baseGroups?: Record<string, AdminNotificationCenterState>;
};

@Injectable({
  providedIn: 'root'
})
export class LocalAdminNotificationsRepository {
  private readonly memoryDb = inject(WorkspaceLocalMemoryDb);

  async whenReady(): Promise<void> {
    await this.memoryDb.whenReady();
  }

  groupForAdmin(adminUserId?: string | null): string | null {
    return this.memoryDb.read().users.byId[adminUserId ?? '']?.workspaceGroupId ?? null;
  }

  async groupIds(): Promise<(string | null)[]> {
    const store = await this.memoryDb.readIndexedDbTableEntry<{ baseGroups?: Record<string, unknown> }>(APP_INDEXED_DB_KEYS.adminNotificationRules);
    return store ? [null, ...Object.keys(store.baseGroups ?? {})] : [];
  }

  async readStore(groupId: string | null = null): Promise<AdminNotificationCenterState | null> {
    const store = await this.memoryDb.readIndexedDbTableEntry<NotificationStore>(APP_INDEXED_DB_KEYS.adminNotificationRules);
    if (groupId) return store?.baseGroups?.[groupId] ?? null;
    if (!store) return null;
    const { baseGroups: _groups, ...base } = store;
    return base;
  }

  async writeStore(store: AdminNotificationCenterState, groupId: string | null = null): Promise<void> {
    await this.memoryDb.updateIndexedDbTableEntry<NotificationStore>(APP_INDEXED_DB_KEYS.adminNotificationRules, current => {
      if (!current) throw new Error('Demo notification center is not bootstrapped.');
      return groupId ? { ...current, baseGroups: { ...current.baseGroups, [groupId]: store } }
        : { ...store, baseGroups: current.baseGroups };
    });
    await this.refreshJobCounter(groupId, store);
  }

  async updateRule(key: string, update: (rule: AdminNotificationRule) => AdminNotificationRule, groupId: string | null): Promise<void> {
    const saved = await this.memoryDb.updateIndexedDbTableEntry<NotificationStore>(APP_INDEXED_DB_KEYS.adminNotificationRules, root => {
      const current = groupId ? root?.baseGroups?.[groupId] : root;
      if (!current) throw new Error('Job is not seeded for this group.');
      const index = current.rules.findIndex(rule => rule.ruleKey === key);
      if (index < 0) throw new Error('Job is not seeded for this group.');
      const rules = current.rules.slice();
      rules[index] = update(rules[index]);
      const next = { ...current, rules, updatedDate: new Date().toISOString() };
      return groupId ? { ...root!, baseGroups: { ...root!.baseGroups, [groupId]: next } } : next;
    });
    await this.refreshJobCounter(groupId, groupId ? saved.baseGroups![groupId] : saved);
  }

  private async refreshJobCounter(groupId: string | null, store: AdminNotificationCenterState): Promise<void> {
    const count = failedAdminJobCount(store);
    const users = this.memoryDb.read().users;
    let byId: typeof users.byId | undefined;
    for (const id of users.ids) {
      const user = users.byId[id];
      if (!user?.admin || (user.workspaceGroupId ?? null) !== groupId || user.activities.adminJobs === count) continue;
      byId ??= { ...users.byId };
      byId[id] = { ...user, activities: { ...user.activities, adminJobs: count } };
    }
    if (!byId) return;
    this.memoryDb.write(state => ({ ...state, users: { ...users, byId } }));
    await this.memoryDb.flushToIndexedDb();
  }
}
