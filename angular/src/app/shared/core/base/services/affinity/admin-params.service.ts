import { AdminConfigurationBuilder } from '../../builders/administration/admin-configuration.builder';
import { TRANSPORT_ADAPTERS, HTTP_ADAPTER, LOCAL_ADAPTER, type AdapterInstance } from '../../product-adapters';
import { Injectable, inject } from '@angular/core';

import type {
  AdminParamFieldDto,
  AdminParamsHistoryDto,
  AdminParamsHistoryItemDto,
  AdminParamsSectionDto,
  AdminParamsStateDto
} from '../../../contracts/administration/admin.interface';

import { BaseRouteModeService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/base-route-mode.service';

const ADMIN_PARAMS_ROUTE = '/admin/params';

export interface AdminParamsDelayOptions {
  skipDemoDelay?: boolean;
}

@Injectable({
  providedIn: 'root'
})
export class AdminParamsService extends BaseRouteModeService {
  private readonly transportAdapters = inject(TRANSPORT_ADAPTERS);
  private readonly localService = this.transportAdapters.reference(LOCAL_ADAPTER.ADMIN_PARAMS);
  private readonly httpService = this.transportAdapters.reference(HTTP_ADAPTER.ADMIN_PARAMS);

  private get paramsService(): AdapterInstance<typeof LOCAL_ADAPTER.ADMIN_PARAMS> | AdapterInstance<typeof HTTP_ADAPTER.ADMIN_PARAMS> {
    return this.resolveRouteService(ADMIN_PARAMS_ROUTE, this.localService, this.httpService);
  }

  async loadParamsState(adminUserId?: string | null, options?: AdminParamsDelayOptions): Promise<AdminParamsStateDto> {
    const state = this.paramsService === this.localService
      ? await this.localService.loadParamsState(options, adminUserId)
      : await this.httpService.loadParamsState(adminUserId);
    return this.normalizeParamsState(state);
  }

  async saveParamsSection(
    sectionKey: string,
    fields: readonly AdminParamFieldDto[],
    summary: string,
    adminUserId?: string | null,
    options?: AdminParamsDelayOptions
  ): Promise<AdminParamsStateDto> {
    const normalizedSectionKey = sectionKey.trim();
    const normalizedFields = fields.map(field => AdminConfigurationBuilder.normalizeParamField(field));
    const state = this.paramsService === this.localService
      ? await this.localService.saveParamsSection(normalizedSectionKey, normalizedFields, summary, adminUserId, options)
      : await this.httpService.saveParamsSection(normalizedSectionKey, normalizedFields, summary, adminUserId);
    return this.normalizeParamsState(state);
  }

  async loadParamsHistory(
    sectionKey: string,
    adminUserId?: string | null,
    options?: AdminParamsDelayOptions
  ): Promise<AdminParamsHistoryDto> {
    const normalizedSectionKey = sectionKey.trim();
    const history = this.paramsService === this.localService
      ? await this.localService.loadParamsHistory(normalizedSectionKey, options, adminUserId)
      : await this.httpService.loadParamsHistory(normalizedSectionKey, adminUserId);
    return this.normalizeParamsHistory(history);
  }

  async revertParamsSection(
    sectionKey: string,
    version: number,
    adminUserId?: string | null
  ): Promise<AdminParamsStateDto> {
    const normalizedSectionKey = sectionKey.trim();
    const normalizedVersion = Math.max(1, Math.trunc(Number(version) || 0));
    const state = await this.paramsService.revertParamsSection(normalizedSectionKey, normalizedVersion, adminUserId);
    return this.normalizeParamsState(state);
  }

  private normalizeParamsState(state: AdminParamsStateDto): AdminParamsStateDto {
    return {
      sections: (state.sections ?? []).map(section => this.normalizeParamsSection(section)),
      updatedDate: `${state.updatedDate ?? ''}`.trim() || new Date().toISOString()
    };
  }

  private normalizeParamsSection(section: AdminParamsSectionDto): AdminParamsSectionDto {
    return {
      key: `${section.key ?? ''}`.trim(),
      label: `${section.label ?? ''}`.trim() || `${section.key ?? ''}`.trim(),
      labelKey: `${section.labelKey ?? ''}`.trim() || AdminConfigurationBuilder.paramSectionLabelKey(section.key),
      version: Math.max(1, Math.trunc(Number(section.version) || 1)),
      changedDate: `${section.changedDate ?? ''}`.trim() || new Date().toISOString(),
      changedBy: `${section.changedBy ?? ''}`.trim() || 'system',
      summary: `${section.summary ?? ''}`.trim(),
      summaryKey: `${section.summaryKey ?? ''}`.trim() || AdminConfigurationBuilder.paramSummaryKey(section.summary, section.key),
      fields: (section.fields ?? []).map(field => AdminConfigurationBuilder.normalizeParamField(field))
    };
  }

  private normalizeParamsHistory(history: AdminParamsHistoryDto): AdminParamsHistoryDto {
    return {
      sectionKey: `${history.sectionKey ?? ''}`.trim(),
      label: `${history.label ?? ''}`.trim() || `${history.sectionKey ?? ''}`.trim(),
      labelKey: `${history.labelKey ?? ''}`.trim() || AdminConfigurationBuilder.paramSectionLabelKey(history.sectionKey),
      versions: (history.versions ?? [])
        .map(item => this.normalizeParamsHistoryItem(item))
        .sort((left, right) => right.version - left.version)
    };
  }

  private normalizeParamsHistoryItem(item: AdminParamsHistoryItemDto): AdminParamsHistoryItemDto {
    return {
      configId: `${item.configId ?? ''}`.trim() || null,
      version: Math.max(1, Math.trunc(Number(item.version) || 1)),
      changedDate: `${item.changedDate ?? ''}`.trim() || new Date().toISOString(),
      changedBy: `${item.changedBy ?? ''}`.trim() || 'system',
      summary: `${item.summary ?? ''}`.trim(),
      summaryKey: `${item.summaryKey ?? ''}`.trim(),
      active: item.active === true,
      fields: (item.fields ?? []).map(field => AdminConfigurationBuilder.normalizeParamField(field))
    };
  }
}
