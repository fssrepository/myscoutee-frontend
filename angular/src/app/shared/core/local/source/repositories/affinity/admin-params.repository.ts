import { Injectable, inject } from '@angular/core';

import type { AdminParamsDemoStore } from '../../../../contracts/administration/admin.interface';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import { APP_INDEXED_DB_KEYS } from '../../../../common/product-storage';

type ParamsStore = AdminParamsDemoStore & { baseGroups?: Record<string, AdminParamsDemoStore> };

@Injectable({
  providedIn: 'root'
})
export class LocalAdminParamsRepository {
  private readonly memoryDb = inject(WorkspaceLocalMemoryDb);

  async readStore(adminUserId?: string | null): Promise<AdminParamsDemoStore> {
    await this.memoryDb.whenReady();
    const group = this.groupForAdmin(adminUserId);
    const store = await this.memoryDb.readIndexedDbTableEntry<ParamsStore>(APP_INDEXED_DB_KEYS.adminParams);
    return this.scopedStore(store, group);
  }

  async updateStore(
    adminUserId: string | null | undefined,
    update: (store: AdminParamsDemoStore) => AdminParamsDemoStore
  ): Promise<AdminParamsDemoStore> {
    await this.memoryDb.whenReady();
    const group = this.groupForAdmin(adminUserId);
    const saved = await this.memoryDb.updateIndexedDbTableEntry<ParamsStore>(APP_INDEXED_DB_KEYS.adminParams, root => {
      const next = update(this.scopedStore(root, group));
      return group ? { ...root!, baseGroups: { ...root!.baseGroups, [group]: next } }
        : { ...next, baseGroups: root!.baseGroups };
    });
    return this.scopedStore(saved, group);
  }

  private groupForAdmin(adminUserId?: string | null): string | null | undefined {
    return this.memoryDb.read().users.byId[adminUserId ?? '']?.workspaceGroupId;
  }

  private scopedStore(root: ParamsStore | null, group: string | null | undefined): AdminParamsDemoStore {
    const current = group ? root?.baseGroups?.[group] : root;
    if (!current?.sections?.length) throw new Error('Demo params store is not bootstrapped.');
    const { sections, updatedDate, historyBySection } = current;
    return { sections, updatedDate, historyBySection: historyBySection ?? {} };
  }
}
