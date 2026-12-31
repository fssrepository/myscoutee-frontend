import { Injectable, inject } from '@angular/core';

import type { UserExperiencesPersistenceService } from '../../../../contracts/accounts/profile.interface';
import type { ExperienceEntry } from '../../../../contracts/accounts/profile.interface';
import { LocalProfileExperiencesMapper } from '../../mappers';
import { LocalProfileExperiencesRepository } from '../../repositories/accounts/profile-experiences.repository';
import { LocalRouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/local/source/services/platform/route-delay.service';

@Injectable({
  providedIn: 'root'
})
export class LocalUserExperiencesService extends LocalRouteDelayService implements UserExperiencesPersistenceService {
  private static readonly EXPERIENCES_ROUTE = '/auth/me/experiences';
  private readonly repository = inject(LocalProfileExperiencesRepository);

  async queryUserExperiences(userId: string): Promise<ExperienceEntry[]> {
    return this.withRouteDelay(LocalUserExperiencesService.EXPERIENCES_ROUTE, async () =>
      this.repository.queryUserExperienceRecords(userId)
    );
  }

  async saveUserExperiences(userId: string, entries: readonly ExperienceEntry[]): Promise<ExperienceEntry[]> {
    return this.withRouteDelay(LocalUserExperiencesService.EXPERIENCES_ROUTE, async () =>
      this.repository.replaceUserExperienceRecords(userId, LocalProfileExperiencesMapper.toEntries(entries))
    );
  }
}
