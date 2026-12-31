import { waitForDemoSelectorClose } from '../demo-selector-close';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { ErrorHandler, ChangeDetectionStrategy } from '@angular/core';
import { I18nPipe } from '@fssrepository/myscoutee-components';
import { POPUP_ADAPTERS, POPUP_ADAPTER } from '../../../shared/ui/context/popup-adapter-loaders';
import { DeploymentBrandComponent } from '@fssrepository/myscoutee-components';
import { DestroyRef } from '@angular/core';
import { WorkspaceUserProfileStore } from "../../../shared/ui/context/stores/profile/workspace-user-profile.store";
import {
  CommonModule,
  DOCUMENT
} from '@angular/common';
import {
  Component,
  HostListener,
  OnDestroy,
  OnInit,
  Type,
  effect,
  inject,
  signal
} from '@angular/core';
import {
  Router
} from '@angular/router';
import {
  MatIconModule
} from '@angular/material/icon';
import {
  MatRippleModule
} from '@angular/material/core';

import {
  AdminWorkspaceDataService
} from '../../../shared/core/base/services/administration/admin-workspace-data.service';
import {
  HelpCenterService
} from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/help-center.service';
import {
  SessionService
} from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/session.service';
import {
  WorkspaceDeploymentConfigurationService
} from '../../../shared/core/base/services/platform/workspace-deployment-configuration.service';
import type { AdminDashboardDto } from '../../../shared/core/contracts/administration/admin.interface';

import {
  AdminMenuStore
} from '../../../shared/ui/context/stores/admin/admin-menu.store';
import {
  AdminWorkspaceStore
} from '../../../shared/ui/context/stores/admin/admin-workspace.store';
import {
  DemoBootstrapSelectorStore
} from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/app/demo-bootstrap-selector.store';

@Component({
  selector: 'app-admin-page',
  standalone: true,
  imports: [
    CommonModule,
    DeploymentBrandComponent,
    MatIconModule,
    MatRippleModule, I18nPipe

  ],
  templateUrl: './admin-page.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './admin-page.component.scss'
})
export class AdminPageComponent implements OnInit, OnDestroy {
  private readonly initializationErrors = inject(ErrorHandler);
  private readonly popupAdapters = inject(POPUP_ADAPTERS);
  protected readonly deploymentBranding =
    inject(WorkspaceDeploymentConfigurationService).branding;
  protected readonly workspace = inject(AdminWorkspaceStore);
  protected readonly adminMenu = inject(AdminMenuStore);
  protected readonly sessionService = inject(SessionService);
  private readonly userProfiles = inject(WorkspaceUserProfileStore);
  private readonly workspaceData = inject(AdminWorkspaceDataService);
  private readonly helpCenter = inject(HelpCenterService);
  private readonly document = inject(DOCUMENT);
  private readonly router = inject(Router);
  private readonly demoBootstrapSelectorStore = inject(DemoBootstrapSelectorStore);
  private readonly moderationPopupComponentRef = signal<Type<unknown> | null>(null);
  protected readonly moderationPopupComponent = this.moderationPopupComponentRef.asReadonly();
  private readonly reportsPopupComponentRef = signal<Type<unknown> | null>(null);
  private readonly feedbackPopupComponentRef = signal<Type<unknown> | null>(null);
  private readonly helpEditorPopupComponentRef = signal<Type<unknown> | null>(null);
  private readonly ideaEditorPopupComponentRef = signal<Type<unknown> | null>(null);
  private readonly notificationsPopupComponentRef = signal<Type<unknown> | null>(null);
  private readonly paramsPopupComponentRef = signal<Type<unknown> | null>(null);
  private readonly statsPopupComponentRef = signal<Type<unknown> | null>(null);
  private readonly affinityGraphPopupComponentRef = signal<Type<unknown> | null>(null);
  private readonly paymentSimulatorPopupComponentRef = signal<Type<unknown> | null>(null);
  private readonly monitoringPopupComponentRef = signal<Type<unknown> | null>(null);

  protected readonly restoringWorkspace = signal(this.currentRouteIsAdminShell());
  protected readonly reportsPopupComponent = this.reportsPopupComponentRef.asReadonly();
  protected readonly feedbackPopupComponent = this.feedbackPopupComponentRef.asReadonly();
  protected readonly helpEditorPopupComponent = this.helpEditorPopupComponentRef.asReadonly();
  protected readonly ideaEditorPopupComponent = this.ideaEditorPopupComponentRef.asReadonly();
  protected readonly notificationsPopupComponent = this.notificationsPopupComponentRef.asReadonly();
  protected readonly paramsPopupComponent = this.paramsPopupComponentRef.asReadonly();
  protected readonly statsPopupComponent = this.statsPopupComponentRef.asReadonly();
  protected readonly affinityGraphPopupComponent = this.affinityGraphPopupComponentRef.asReadonly();
  protected readonly paymentSimulatorPopupComponent = this.paymentSimulatorPopupComponentRef.asReadonly();
  protected readonly monitoringPopupComponent = this.monitoringPopupComponentRef.asReadonly();

  constructor() {
    const releaseGuide = inject(ExplanationGuideService).registerContext('admin.home');
    inject(DestroyRef).onDestroy(releaseGuide);
    this.document.documentElement.classList.add('admin-document-no-scroll');
    this.document.body.classList.add('admin-document-no-scroll');

    effect(() => {
      switch (this.adminMenu.activePopup()) {
        case 'content-moderation':
          void this.ensureModerationPopupLoaded();
          break;
        case 'reports':
          void this.ensureReportsPopupLoaded();
          break;
        case 'feedback':
          void this.ensureFeedbackPopupLoaded();
          break;
        case 'help-editor':
          void this.ensureHelpEditorPopupLoaded();
          break;
        case 'idea-editor':
          void this.ensureIdeaEditorPopupLoaded();
          break;
        case 'notifications':
          void this.ensureNotificationsPopupLoaded();
          break;
        case 'params':
          void this.ensureParamsPopupLoaded();
          break;
        case 'stats':
          void this.ensureStatsPopupLoaded();
          break;
        case 'affinity-graph':
          void this.ensureAffinityGraphPopupLoaded();
          break;
        case 'payment-simulator':
        case 'payment-authorizations':
          void this.ensurePaymentSimulatorPopupLoaded();
          break;
        case 'monitoring':
          void this.ensureMonitoringPopupLoaded();
          break;
      }
    });
  }

  ngOnInit(): void {
    void this.initializeWorkspace().catch(error => this.initializationErrors.handleError(error));
  }

  private async initializeWorkspace(): Promise<void> {
    const session = this.workspace.dashboard() ? null : await this.sessionService.ensureSession();
    const identity = this.sessionService.identity();
    if (session) {
      this.restoringWorkspace.set(true);
      const dashboard = await this.bootstrapAdmin(
        this.userProfiles.activeUserProfile()?.admin ? this.userProfiles.activeUserId() : session.kind === 'demo' ? session.userId : undefined
      );
      this.restoringWorkspace.set(false);
      if (dashboard || identity !== this.sessionService.identity()) return;
    }
    if (!this.currentRouteIsAdminShell() || this.workspace.dashboard()) {
      this.restoringWorkspace.set(false);
      return;
    }
    this.restoringWorkspace.set(true);
    const restored = await this.restoreAdminSession();
    this.restoringWorkspace.set(false);
    if (!restored && identity === this.sessionService.identity()) {
      if (session?.kind === 'demo') {
        // The entry guard would otherwise send the failed demo back to this dashboard.
        this.workspace.clearAdminSessionState();
        await this.sessionService.logout();
        if (this.sessionService.currentSession()) return;
      }
      await this.router.navigate(['/entry'], {
        queryParams: { redirect: this.router.url },
        replaceUrl: true
      });
    }
  }

  ngOnDestroy(): void {
    this.document.documentElement.classList.remove('admin-document-no-scroll');
    this.document.body.classList.remove('admin-document-no-scroll');
  }

  protected async requestAdminLogin(): Promise<void> {
    if (!this.isFirebaseAdminMode) {
      this.openAdminSelector();
      return;
    }
    const session = await this.sessionService.startAuthSession();
    if (!session) {
      return;
    }
    const dashboard = await this.bootstrapAdmin();
    if (dashboard || this.workspace.accessDenied()) {
      await this.router.navigateByUrl('/admin', { replaceUrl: true });
    }
  }

  protected get isFirebaseAdminMode(): boolean {
    return this.workspaceData.isFirebaseAdminMode;
  }

  private async restoreAdminSession(): Promise<boolean> {
    const adminId = this.workspace.readStoredAdminId();
    if (!adminId) {
      return false;
    }
    const identity = this.sessionService.identity();
    try {
      const session = await this.sessionService.ensureSession();
      if (identity !== this.sessionService.identity()) return false;
      if (!session) {
        this.workspace.clearAdminSessionState();
        return false;
      }
      if (session.kind === 'demo' && session.userId.trim() !== adminId) {
        this.workspace.clearAdminSessionState();
        return false;
      }
      this.workspace.prepareSelectedAdminSession(adminId);
      return Boolean(await this.bootstrapAdmin(
        this.userProfiles.activeUserProfile()?.admin ? this.userProfiles.activeUserId() : session.kind === 'demo' ? session.userId : undefined
      ));
    } catch {
      if (identity === this.sessionService.identity()) this.workspace.clearAdminSessionState();
      return false;
    }
  }

  private async bootstrapAdmin(adminUserId?: string): Promise<AdminDashboardDto | null> {
    if (this.workspace.busy()) {
      return this.workspace.dashboard();
    }
    const identity = this.sessionService.identity();
    this.workspace.setBusy(true);
    this.workspace.clearError();
    this.workspace.setAccessDenied(false);
    try {
      const response = await this.workspaceData.loadDashboard(adminUserId);
      if (identity !== this.sessionService.identity()) return null;
      const dashboard = this.workspace.applyDashboard(response);
      // The periodic poll supplies the counters if the initial read fails.
      const id = dashboard.activeAdmin.id;
      const counters = await this.workspaceData.loadDashboardMenuCounters(id).catch(() => null);
      if (identity !== this.sessionService.identity()) return null;
      if (counters) this.workspace.applyAdminMenuCounters(id, counters);
      void this.helpCenter.preloadAll();
      this.workspace.persistAdminSession(dashboard.activeAdmin.id);
      return dashboard;
    } catch (error) {
      if (identity !== this.sessionService.identity()) return null;
      if (this.workspace.isAdminAccessDenied(error)) {
        this.handleAdminAccessDenied();
        return null;
      }
      this.workspace.setError(this.workspace.adminErrorMessage(error));
      return null;
    } finally {
      this.workspace.setBusy(false);
    }
  }

  private handleAdminAccessDenied(): void {
    const session = this.sessionService.currentSession();
    this.workspace.handleAdminAccessDeniedState(session?.kind === 'authenticated' ? session.profile.id.trim() : '');
  }

  private openAdminSelector(): void {
    this.demoBootstrapSelectorStore.openDemoBootstrapSelector({
      mode: 'admin',
      title: 'select.admin.user',
      subtitle: 'demo.admin.selector.subtitle',
      onSelect: adminUserId => this.openSelectedAdmin(adminUserId)
    });
  }

  private async openSelectedAdmin(adminUserId: string): Promise<boolean> {
    const normalizedAdminUserId = adminUserId.trim();
    if (!normalizedAdminUserId) {
      return false;
    }
    this.workspace.prepareSelectedAdminSession(normalizedAdminUserId);
    const session = this.workspaceData.shouldUseLocalAdminHelpSession
      ? this.sessionService.startDemoSession(normalizedAdminUserId)
      : await this.sessionService.startTrackedDemoSession(normalizedAdminUserId);
    if (session) {
      void this.navigateToAdminAfterSelectorClose();
      return true;
    } else {
      return false;
    }
  }

  private async navigateToAdminAfterSelectorClose(): Promise<void> {
    await waitForDemoSelectorClose();
    await this.router.navigateByUrl('/admin', { replaceUrl: true });
  }

  @HostListener('window:adminLogoutRequested')
  protected onAdminLogoutRequested(): void {
    this.workspace.clearAdminSessionState();
  }

  @HostListener('window:adminAccessDenied')
  protected onAdminAccessDenied(): void {
    this.handleAdminAccessDenied();
    if (this.router.url.split('?')[0].startsWith('/admin')) {
      void this.router.navigateByUrl('/admin', { replaceUrl: true });
    }
  }

  private currentRouteIsAdminShell(): boolean {
    const route = this.router.url.split('?')[0];
    return route === '/admin' || route === '/admin/workspace';
  }

  private async ensureModerationPopupLoaded(): Promise<void> {
    if (this.moderationPopupComponentRef()) return;
    const module = await this.popupAdapters.load(POPUP_ADAPTER.CONTENT_MODERATION_POPUP);
    this.moderationPopupComponentRef.set(module.ContentModerationPopupComponent);
  }

  private async ensureReportsPopupLoaded(): Promise<void> {
    if (this.reportsPopupComponentRef()) {
      return;
    }
    const module = await this.popupAdapters.load(POPUP_ADAPTER.ADMIN_REPORTS_POPUP);
    this.reportsPopupComponentRef.set(module.AdminReportsPopupComponent);
  }

  private async ensureFeedbackPopupLoaded(): Promise<void> {
    if (this.feedbackPopupComponentRef()) {
      return;
    }
    const module = await this.popupAdapters.load(POPUP_ADAPTER.ADMIN_FEEDBACK_POPUP);
    this.feedbackPopupComponentRef.set(module.AdminFeedbackPopupComponent);
  }

  private async ensureHelpEditorPopupLoaded(): Promise<void> {
    if (this.helpEditorPopupComponentRef()) {
      return;
    }
    const module = await this.popupAdapters.load(POPUP_ADAPTER.ADMIN_HELP_EDITOR_POPUP);
    this.helpEditorPopupComponentRef.set(module.AdminHelpEditorPopupComponent);
  }

  private async ensureIdeaEditorPopupLoaded(): Promise<void> {
    if (this.ideaEditorPopupComponentRef()) {
      return;
    }
    const module = await this.popupAdapters.load(POPUP_ADAPTER.ADMIN_IDEA_EDITOR_POPUP);
    this.ideaEditorPopupComponentRef.set(module.AdminIdeaEditorPopupComponent);
  }

  private async ensureNotificationsPopupLoaded(): Promise<void> {
    if (this.notificationsPopupComponentRef()) {
      return;
    }
    const module = await this.popupAdapters.load(POPUP_ADAPTER.ADMIN_NOTIFICATIONS_POPUP);
    this.notificationsPopupComponentRef.set(module.AdminNotificationsPopupComponent);
  }

  private async ensureParamsPopupLoaded(): Promise<void> {
    if (this.paramsPopupComponentRef()) {
      return;
    }
    const module = await this.popupAdapters.load(POPUP_ADAPTER.ADMIN_PARAMS_POPUP);
    this.paramsPopupComponentRef.set(module.AdminParamsPopupComponent);
  }

  private async ensureStatsPopupLoaded(): Promise<void> {
    if (this.statsPopupComponentRef()) {
      return;
    }
    const module = await this.popupAdapters.load(POPUP_ADAPTER.ADMIN_STATS_POPUP);
    this.statsPopupComponentRef.set(module.AdminStatsPopupComponent);
  }

  private async ensureAffinityGraphPopupLoaded(): Promise<void> {
    if (this.affinityGraphPopupComponentRef()) {
      return;
    }
    const module = await this.popupAdapters.load(POPUP_ADAPTER.ADMIN_AFFINITY_GRAPH_POPUP);
    this.affinityGraphPopupComponentRef.set(module.AdminAffinityGraphPopupComponent);
  }

  private async ensurePaymentSimulatorPopupLoaded(): Promise<void> {
    if (this.paymentSimulatorPopupComponentRef()) {
      return;
    }
    const module = await this.popupAdapters.load(POPUP_ADAPTER.ADMIN_PAYMENT_SIMULATOR_POPUP);
    this.paymentSimulatorPopupComponentRef.set(module.AdminPaymentSimulatorPopupComponent);
  }

  private async ensureMonitoringPopupLoaded(): Promise<void> {
    if (this.monitoringPopupComponentRef()) {
      return;
    }
    const module = await this.popupAdapters.load(POPUP_ADAPTER.ADMIN_MONITORING_POPUP);
    this.monitoringPopupComponentRef.set(module.AdminMonitoringPopupComponent);
  }

}
