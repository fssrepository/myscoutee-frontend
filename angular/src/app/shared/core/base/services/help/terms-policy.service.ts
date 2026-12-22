import type { HelpCenterRevisionDto } from '@fssrepository/myscoutee-base/app/shared/core/contracts/content/content.interface';
import { Injectable, computed, inject, signal } from '@angular/core';


import type { HelpCenterStateDto } from '../../../contracts';
import { HelpCenterService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/help-center.service';

export interface TermsPolicyOpenOptions {
  lazy?: boolean;
}

@Injectable({
  providedIn: 'root'
})
export class TermsPolicyService {
  private readonly helpCenter = inject(HelpCenterService);
  private readonly loadingRef = signal(false);

  readonly loading = this.loadingRef.asReadonly();
  readonly state = this.helpCenter.termsState;
  readonly activeRevision = computed<HelpCenterRevisionDto | null>(() => this.helpCenter.activeTermsRevision());
  readonly hasActiveRevision = computed(() => Boolean(this.activeRevision()));
  readonly activeVersionLabel = this.helpCenter.activeTermsVersionLabel;

  async prepareOpen(options: TermsPolicyOpenOptions = {}): Promise<HelpCenterRevisionDto | null> {
    const lazy = options.lazy !== false;
    const current = this.activeRevision();
    if (current || !lazy) {
      return current;
    }
    this.loadingRef.set(true);
    try {
      await this.helpCenter.preload('terms');
      return this.activeRevision();
    } finally {
      this.loadingRef.set(false);
    }
  }

  applyState(state: HelpCenterStateDto): void {
    this.helpCenter.applyState('terms', state);
  }
}
