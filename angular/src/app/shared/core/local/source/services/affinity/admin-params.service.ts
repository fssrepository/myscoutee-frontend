import { AdminConfigurationBuilder } from '../../../../base/builders/administration/admin-configuration.builder';
import { Injectable, inject } from '@angular/core';

import type {
  AdminParamFieldDto,
  AdminParamsDemoStore,
  AdminParamsHistoryDto,
  AdminParamsStateDto
} from '../../../../contracts/administration/admin.interface';
import { LocalAdminParamsRepository } from '../../repositories/affinity/admin-params.repository';
import { LocalRouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/local/source/services/platform/route-delay.service';

const ADMIN_PARAMS_LOAD_ROUTE = '/admin/params';
const ADMIN_PARAMS_SAVE_ROUTE = '/admin/params/save';
const ADMIN_PARAMS_HISTORY_ROUTE = '/admin/params/history';
const ADMIN_PARAMS_REVERT_ROUTE = '/admin/params/revert';

export interface LocalAdminParamsDelayOptions {
  skipDemoDelay?: boolean;
}

@Injectable({
  providedIn: 'root'
})
export class LocalAdminParamsService extends LocalRouteDelayService {
  private readonly repository = inject(LocalAdminParamsRepository);

  async loadParamsState(options?: LocalAdminParamsDelayOptions, adminUserId?: string | null): Promise<AdminParamsStateDto> {
    return await this.withAdminParamsDelay(this.repository.readStore(adminUserId), ADMIN_PARAMS_LOAD_ROUTE, options);
  }

  async saveParamsSection(
    sectionKey: string,
    fields: readonly AdminParamFieldDto[],
    summary: string,
    adminUserId?: string | null,
    options?: LocalAdminParamsDelayOptions
  ): Promise<AdminParamsStateDto> {
    return await this.withAdminParamsDelay(
      this.repository.updateStore(adminUserId, store =>
        this.saveParamsSectionSnapshot(store, sectionKey.trim(), fields, summary, adminUserId)),
      ADMIN_PARAMS_SAVE_ROUTE,
      options
    );
  }

  async loadParamsHistory(
    sectionKey: string,
    options?: LocalAdminParamsDelayOptions,
    adminUserId?: string | null
  ): Promise<AdminParamsHistoryDto> {
    return await this.withAdminParamsDelay(
      this.loadParamsHistorySnapshot(sectionKey, adminUserId),
      ADMIN_PARAMS_HISTORY_ROUTE,
      options
    );
  }

  async revertParamsSection(
    sectionKey: string,
    version: number,
    adminUserId?: string | null
  ): Promise<AdminParamsStateDto> {
    return await this.withAdminParamsDelay(
      this.repository.updateStore(adminUserId, store => {
        const key = sectionKey.trim();
        const target = Math.max(1, Math.trunc(Number(version) || 0));
        const selected = store.historyBySection[key]?.find(item => item.version === target);
        if (!selected) return store;
        return this.saveParamsSectionSnapshot(store, key, selected.fields, '', adminUserId, target);
      }),
      ADMIN_PARAMS_REVERT_ROUTE
    );
  }

  private saveParamsSectionSnapshot(
    store: AdminParamsDemoStore,
    key: string,
    fields: readonly AdminParamFieldDto[],
    summary: string,
    adminUserId?: string | null,
    revertedVersion?: number
  ): AdminParamsDemoStore {
    const index = store.sections.findIndex(section => section.key === key);
    if (index < 0) return store;
    const section = store.sections[index];
    const changedDate = new Date().toISOString();
    const version = this.nextParamsVersion(store);
    const description = revertedVersion
      ? `Reverted ${section.label} parameters to version ${revertedVersion}.`
      : summary.trim() || `Updated ${section.label} parameters.`;
    const change = {
      version, changedDate, changedBy: adminUserId?.trim() || 'demo-admin',
      summary: description, summaryKey: AdminConfigurationBuilder.paramSummaryKey(description, key)
    };
    const sections = store.sections.slice();
    sections[index] = { ...section, ...change, fields: fields.map(field => ({ ...field })) };
    const previous = store.historyBySection[key] ?? [];
    const entry = {
      ...change, configId: `demo-params-v${version}`, active: true, fields: fields.map(field => ({ ...field }))
    };
    return {
      sections, updatedDate: changedDate,
      historyBySection: {
        ...store.historyBySection,
        [key]: [entry, ...previous.map(item => item.active ? { ...item, active: false } : item)]
      }
    };
  }

  private async loadParamsHistorySnapshot(sectionKey: string, adminUserId?: string | null): Promise<AdminParamsHistoryDto> {
    const normalizedSectionKey = sectionKey.trim();
    const store = await this.repository.readStore(adminUserId);
    const section = store.sections.find(item => item.key === normalizedSectionKey);
    return {
      sectionKey: normalizedSectionKey,
      label: section?.label ?? normalizedSectionKey,
      labelKey: section?.labelKey ?? AdminConfigurationBuilder.paramSectionLabelKey(normalizedSectionKey),
      versions: store.historyBySection[normalizedSectionKey] ?? []
    };
  }

  private async withAdminParamsDelay<T>(
    work: Promise<T>,
    route: string,
    options?: LocalAdminParamsDelayOptions
  ): Promise<T> {
    if (options?.skipDemoDelay === true) {
      return await work;
    }
    const delay = this.waitForRouteDelay(route);
    try {
      const [result] = await Promise.all([work, delay]);
      return result;
    } catch (error) {
      await delay.catch(() => undefined);
      throw error;
    }
  }

  private nextParamsVersion(store: AdminParamsDemoStore): number {
    // Both the seed and a revert put the newest version on the section itself.
    return store.sections.reduce((latest, section) => Math.max(latest, section.version), 1) + 1;
  }
}
