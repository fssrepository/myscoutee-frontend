import { secureRandomUuid } from '@fssrepository/myscoutee-base/app/shared/core/common/secure-random';
import { Injectable, inject } from '@angular/core';

import type {
  ExperienceImportProgressCallback,
  UserExperienceImportDraft,
  UserExperiencesPersistenceService
} from '../../../contracts/accounts/profile.interface';
import type { ExperienceEntry } from '../../../contracts/accounts/profile.interface';
import { BaseRouteModeService, type RouteModeConfig } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/base-route-mode.service';
import { ProfileExperiencesMapper } from '../../mappers/accounts/profile-experiences.mapper';
import { ExperienceDocumentImportService } from './experience-document-import.service';
import { TRANSPORT_ADAPTERS, HTTP_ADAPTER, LOCAL_ADAPTER } from '../../product-adapters';

export type UserExperiencesRouteConfig = RouteModeConfig;

@Injectable({
  providedIn: 'root'
})
export class UserExperiencesService extends BaseRouteModeService {
  private readonly adapters = inject(TRANSPORT_ADAPTERS);
  private readonly parser = inject(ExperienceDocumentImportService);

  private persistenceService(config: UserExperiencesRouteConfig | null = null): Promise<UserExperiencesPersistenceService> {
    const key = this.resolveRouteService('/auth/me/experiences',
      LOCAL_ADAPTER.USER_EXPERIENCES, HTTP_ADAPTER.USER_EXPERIENCES, config);
    return this.adapters.get(key);
  }

  async loadUserExperiences(userId: string, config: UserExperiencesRouteConfig | null = null): Promise<ExperienceEntry[]> {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return [];
    }
    const persistence = await this.persistenceService(config);
    return persistence.queryUserExperiences(normalizedUserId);
  }

  async saveUserExperiences(
    userId: string,
    entries: readonly ExperienceEntry[],
    config: UserExperiencesRouteConfig | null = null
  ): Promise<ExperienceEntry[]> {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return [];
    }
    const normalizedEntries = ProfileExperiencesMapper.toEntries(entries);
    const persistence = await this.persistenceService(config);
    return persistence.saveUserExperiences(normalizedUserId, normalizedEntries);
  }

  async prepareUserExperienceImport(
    file: File,
    existingEntries: readonly ExperienceEntry[],
    onProgress?: ExperienceImportProgressCallback
  ): Promise<UserExperienceImportDraft> {
    const parsed = await this.parser.parseFile(file, onProgress);
    const nextEntries = ProfileExperiencesMapper.cloneEntries(existingEntries);
    const existingSignatures = new Set(nextEntries.map(ProfileExperiencesMapper.signature));
    const importedIds: string[] = [];
    const importedEntries: ExperienceEntry[] = [];
    let duplicateCount = 0;
    const countsByType: Record<ExperienceEntry['type'], number> = {
      Workspace: 0,
      School: 0,
      'Online Session': 0,
      'Additional Project': 0
    };

    for (const entry of parsed.entries) {
      countsByType[entry.type] += 1;
      const normalized = ProfileExperiencesMapper.toEntry({ ...entry, id: this.createExperienceId() })!;
      const signature = ProfileExperiencesMapper.signature(normalized);
      if (existingSignatures.has(signature)) {
        duplicateCount += 1;
        continue;
      }
      existingSignatures.add(signature);
      nextEntries.push(normalized);
      importedEntries.push(normalized);
      importedIds.push(normalized.id);
    }

    return {
      nextEntries,
      importedEntries: ProfileExperiencesMapper.cloneEntries(importedEntries),
      importedIds,
      warnings: importedIds.length === 0
        ? [...parsed.warnings, 'The upload did not add any new experience cards.']
        : [...parsed.warnings],
      statistics: {
        detectedCount: parsed.entries.length,
        importedCount: importedIds.length,
        duplicateCount,
        countsByType
      }
    };
  }

  createExperienceId(): string {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `exp-${crypto.randomUUID()}`;
    }
    return `exp-${Date.now()}-${secureRandomUuid()}`;
  }
}
