import { Injectable, inject } from '@angular/core';

import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';

@Injectable({
  providedIn: 'root'
})
export class SeedCleanupService {
  private readonly memoryDb = inject(WorkspaceLocalMemoryDb);

  async resetDemoStorage(): Promise<void> {
    await this.memoryDb.resetStorage();
  }

  async resetDemoStoragePreservingTables(tableNames: readonly string[]): Promise<void> {
    await this.memoryDb.resetStoragePreservingTables(tableNames);
  }
}
