import type { HelpCenterRevisionDto } from '@fssrepository/myscoutee-base/app/shared/core/contracts/content/content.interface';
import { Injectable, inject, signal } from '@angular/core';


import type { HelpCenterStateDto } from '../../../contracts';
import { HelpCenterService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/help-center.service';

@Injectable({
  providedIn: 'root'
})
export class TermsPolicyService {
  private readonly helpCenter = inject(HelpCenterService);
  private readonly loadingRef = signal(false);

  readonly loading = this.loadingRef.asReadonly();
  readonly activeVersionLabel = this.helpCenter.activeTermsVersionLabel;

  async prepareOpen(): Promise<HelpCenterRevisionDto | null> {
    const current = this.helpCenter.activeTermsRevision();
    if (current) {
      return current;
    }
    this.loadingRef.set(true);
    try {
      await this.helpCenter.preload('terms');
      return this.helpCenter.activeTermsRevision();
    } finally {
      this.loadingRef.set(false);
    }
  }

  applyState(state: HelpCenterStateDto): void {
    this.helpCenter.applyState('terms', state);
  }
}
