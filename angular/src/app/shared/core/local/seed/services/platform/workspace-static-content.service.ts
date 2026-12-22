import { Injectable, inject } from '@angular/core';

import { WorkspaceHelpSeedRepository } from '../../repositories/help/workspace-help-center-seed.repository';
import { SeedIdeaPostsRepository } from '../../repositories/content/idea-posts-seed.repository';
import { StaticContentSeed } from '@fssrepository/myscoutee-base/app/shared/core/local/seed/services/platform/static-content.service';

@Injectable({ providedIn: 'root' })
export class WorkspaceStaticContentSeed extends StaticContentSeed {
  protected readonly helpCenter = inject(WorkspaceHelpSeedRepository);
  private readonly ideaPosts = inject(SeedIdeaPostsRepository);

  override async ensureReady(): Promise<void> {
    await super.ensureReady();
    await this.ideaPosts.seedDefaults();
  }
}
