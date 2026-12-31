import { LocalShareTokensRepository } from '../../../source/repositories/content/share-tokens.repository';
import { Injectable, inject } from '@angular/core';

import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';

@Injectable({
  providedIn: 'root'
})
export class SeedShareTokensRepository {
  private readonly memoryDb = inject(WorkspaceLocalMemoryDb);

  ensureAdminHelpToken(request: {
    adminId: string;
    userId: string;
    targetKey: string;
    targetUrl: string;
  }): string {
    return LocalShareTokensRepository.ensureAdminHelpTokenIn(this.memoryDb, request);
  }
}
