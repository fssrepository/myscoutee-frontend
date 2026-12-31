import { Injectable, inject } from '@angular/core';

import type { AdminAffinityGraphDto } from '../../../../contracts/administration/admin.interface';
import { RouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/route-delay.service';
import { LocalAdminAffinityGraphRepository } from '../../repositories/affinity/admin-affinity-graph.repository';

const ADMIN_AFFINITY_GRAPH_ROUTE = '/admin/affinity-graph';

@Injectable({
  providedIn: 'root'
})
export class LocalAdminAffinityGraphService {
  private readonly repository = inject(LocalAdminAffinityGraphRepository);
  private readonly routeDelay = inject(RouteDelayService);

  async readGraphSnapshot(adminUserId?: string | null, signal?: AbortSignal): Promise<AdminAffinityGraphDto | null> {
    signal?.throwIfAborted();
    const delay = this.routeDelay.waitForRouteDelay(ADMIN_AFFINITY_GRAPH_ROUTE, signal);
    try {
      const [snapshot] = await Promise.all([this.repository.readGraphSnapshot(adminUserId), delay]);
      signal?.throwIfAborted();
      return snapshot;
    } catch (error) {
      await delay.catch(() => undefined);
      throw error;
    }
  }
}
