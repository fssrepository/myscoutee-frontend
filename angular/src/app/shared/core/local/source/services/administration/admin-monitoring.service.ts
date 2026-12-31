import { Injectable, inject } from '@angular/core';

import type { AdminMonitoringStateDto } from '../../../../contracts/administration/admin.interface';
import { LocalAdminMonitoringRepository } from '../../repositories/administration/admin-monitoring.repository';
import { LocalRouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/local/source/services/platform/route-delay.service';

const ADMIN_MONITORING_LOAD_ROUTE = '/admin/monitoring';
const MONITORING_FILTER_ALL = 'all';
const MONITORING_FILTER_WATCH = 'watch';
const MONITORING_FILTER_DOMAINS = 'domains';
const MONITORING_FILTER_DELIVERY = 'delivery';
const MONITORING_FILTER_WORKERS = 'workers';
const MONITORING_GROUPS = new Map<string, 'domains' | 'delivery' | 'workers'>([
  ['users', 'domains'], ['events', 'domains'], ['members', 'domains'], ['assets', 'domains'], ['chat', 'domains'],
  ['notifications', 'delivery'], ['matching', 'workers'], ['jobs', 'workers']
]);

@Injectable({
  providedIn: 'root'
})
export class LocalAdminMonitoringService extends LocalRouteDelayService {
  private readonly repository = inject(LocalAdminMonitoringRepository);

  async loadMonitoringState(filter?: string | null, adminUserId?: string | null): Promise<AdminMonitoringStateDto> {
    const delay = this.waitForRouteDelay(ADMIN_MONITORING_LOAD_ROUTE);
    try {
      const [state] = await Promise.all([
        this.readMonitoringState(adminUserId),
        delay
      ]);
      return this.applyMonitoringFilter(state, filter);
    } catch (error) {
      await delay.catch(() => undefined);
      throw error;
    }
  }

  private async readMonitoringState(adminUserId?: string | null): Promise<AdminMonitoringStateDto> {
    await this.repository.whenReady();
    const existing = await this.repository.readStore<AdminMonitoringStateDto>(adminUserId);
    if (!existing?.categories?.length) {
      throw new Error('Demo monitoring state is not bootstrapped.');
    }
    return existing;
  }

  private applyMonitoringFilter(state: AdminMonitoringStateDto, filter: string | null | undefined): AdminMonitoringStateDto {
    const categories = state.categories;
    const selected = this.normalizeFilter(filter);
    const counts = { all: categories.length, watch: 0, domains: 0, delivery: 0, workers: 0 };
    const filtered: AdminMonitoringStateDto['categories'] = [];
    for (const category of categories) {
      const group = MONITORING_GROUPS.get(category.key);
      const watched = category.health !== 'ok';
      if (group) counts[group]++;
      if (watched) counts.watch++;
      if (selected === group || (selected === MONITORING_FILTER_WATCH && watched)) filtered.push(category);
    }
    return { ...state, filterCounts: counts, categories: selected === MONITORING_FILTER_ALL ? categories : filtered };
  }

  private normalizeFilter(filter: string | null | undefined): string {
    const normalized = `${filter ?? ''}`.trim();
    return [
      MONITORING_FILTER_WATCH,
      MONITORING_FILTER_DOMAINS,
      MONITORING_FILTER_DELIVERY,
      MONITORING_FILTER_WORKERS
    ].includes(normalized)
      ? normalized
      : MONITORING_FILTER_ALL;
  }
}
