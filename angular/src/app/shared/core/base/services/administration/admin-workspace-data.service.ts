import { TRANSPORT_ADAPTERS, HTTP_ADAPTER, LOCAL_ADAPTER } from '../../product-adapters';
import { Injectable, inject } from '@angular/core';

import { isFirebaseLoginEnabled } from '@fssrepository/myscoutee-base/app/shared/core/common/firebase-login-mode';

import type {
  AdminBootstrapProcessState,
  AdminDashboardDto,
  AdminFeedbackDto,
  AdminReportedUserDto
} from '../../../contracts/administration/admin.interface';
import type { ShareTokenResolvedItem } from '../../../contracts/content/share.interface';
import { BaseRouteModeService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/base-route-mode.service';
import { ShareTokensService } from '../content/share-tokens.service';
import { WorkspaceUsersService } from '../accounts/workspace-users.service';

const ADMIN_WORKSPACE_ROUTE = '/admin';
const ADMIN_REPORTS_ROUTE = '/admin/reports';
const ADMIN_BLOCKED_USERS_ROUTE = '/admin/reports/blocked-users';
const ADMIN_FEEDBACK_ROUTE = '/admin/feedback';

export type AdminReviewStatusFilter = 'unresolved' | 'resolved';

export interface AdminWorkspaceMenuCounters {
  adminJobs: number;
  adminMetrics: number;
}

@Injectable({
  providedIn: 'root'
})
export class AdminWorkspaceDataService extends BaseRouteModeService {
  private readonly transportAdapters = inject(TRANSPORT_ADAPTERS);
  private readonly httpService = this.transportAdapters.reference(HTTP_ADAPTER.ADMIN_WORKSPACE);
  private readonly localService = this.transportAdapters.reference(LOCAL_ADAPTER.ADMIN_WORKSPACE);
  private readonly shareTokens = inject(ShareTokensService);
  private readonly usersService = inject(WorkspaceUsersService);

  get isFirebaseAdminMode(): boolean {
    return isFirebaseLoginEnabled();
  }

  get shouldUseLocalAdminHelpSession(): boolean {
    return this.isLocalAdminWorkspace();
  }

  async resolveAdminHelpToken(token: string): Promise<ShareTokenResolvedItem | null> {
    try {
      return await this.shareTokens.resolveToken(token, '');
    } catch {
      return null;
    }
  }

  async loadDashboard(
    adminUserId?: string,
    _onProgress?: (state: AdminBootstrapProcessState) => void
  ): Promise<AdminDashboardDto> {
    return this.isLocalAdminWorkspace()
      ? await this.localService.loadDashboard(adminUserId)
      : await this.httpService.loadDashboard(adminUserId);
  }

  async loadReportedUsers(adminUserId?: string, status?: AdminReviewStatusFilter): Promise<AdminReportedUserDto[]> {
    const service = this.resolveRouteService(ADMIN_REPORTS_ROUTE, this.localService, this.httpService);
    return await service.loadReportedUsers(adminUserId, status);
  }

  async loadReportedUsersDashboard(adminUserId?: string, status?: AdminReviewStatusFilter): Promise<AdminDashboardDto> {
    const service = this.resolveRouteService(ADMIN_REPORTS_ROUTE, this.localService, this.httpService);
    return await service.loadDashboard(adminUserId, { reportsStatus: status });
  }

  async loadBlockedUsers(adminUserId?: string): Promise<AdminReportedUserDto[]> {
    const service = this.resolveRouteService(ADMIN_BLOCKED_USERS_ROUTE, this.localService, this.httpService);
    return await service.loadBlockedUsers(adminUserId);
  }

  async loadFeedback(adminUserId?: string, status?: AdminReviewStatusFilter): Promise<AdminFeedbackDto[]> {
    const service = this.resolveRouteService(ADMIN_FEEDBACK_ROUTE, this.localService, this.httpService);
    return await service.loadFeedback(adminUserId, status);
  }

  async loadFeedbackDashboard(adminUserId?: string, status?: AdminReviewStatusFilter): Promise<AdminDashboardDto> {
    const service = this.resolveRouteService(ADMIN_FEEDBACK_ROUTE, this.localService, this.httpService);
    return await service.loadDashboard(adminUserId, { feedbackStatus: status });
  }

  async setReportResolved(reportId: string, resolved: boolean, adminUserId?: string): Promise<AdminDashboardDto> {
    const service = this.resolveRouteService(ADMIN_REPORTS_ROUTE, this.localService, this.httpService);
    return await service.setReportResolved(reportId, resolved, adminUserId);
  }

  async setFeedbackResolved(feedbackId: string, resolved: boolean, adminUserId?: string): Promise<AdminDashboardDto> {
    const service = this.resolveRouteService(ADMIN_FEEDBACK_ROUTE, this.localService, this.httpService);
    return await service.setFeedbackResolved(feedbackId, resolved, adminUserId);
  }

  async loadDashboardMenuCounters(adminUserId: string): Promise<AdminWorkspaceMenuCounters | null> {
    if (this.isLocalAdminWorkspace()) {
      return null;
    }
    const normalizedAdminUserId = `${adminUserId ?? ''}`.trim();
    if (!normalizedAdminUserId) {
      return null;
    }
    const snapshot = await this.usersService.pollUserRealtimeSnapshot(normalizedAdminUserId, null);
    return {
      adminJobs: Math.max(0, Math.trunc(Number(snapshot?.counters?.adminJobs) || 0)),
      adminMetrics: Math.max(0, Math.trunc(Number(snapshot?.counters?.adminMetrics) || 0))
    };
  }

  private isLocalAdminWorkspace(): boolean {
    return this.isLocalRouteEnabled(ADMIN_WORKSPACE_ROUTE);
  }
}
