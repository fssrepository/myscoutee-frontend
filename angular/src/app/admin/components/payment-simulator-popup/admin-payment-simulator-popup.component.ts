import { GroupWorkspaceContextService } from '../../../shared/core/base/services/groups/group-workspace-context.service';
import { CommonModule } from '@angular/common';
import { Component, DestroyRef, ElementRef, HostListener, computed, effect, inject, signal, viewChild, ChangeDetectionStrategy } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';

import { HttpPaymentSimulatorAdminService } from '../../../shared/core/http/services/payments/payment-simulator-admin.service';
import { WorkspaceDeploymentConfigurationService } from '../../../shared/core/base/services/platform/workspace-deployment-configuration.service';
import { IndicatorComponent, PopupComponent, type PopupModel, I18nPipe } from '@fssrepository/myscoutee-components';

import { AdminMenuStore } from '../../../shared/ui/context/stores/admin/admin-menu.store';

@Component({
  selector: 'app-admin-payment-simulator-popup',
  standalone: true,
  imports: [CommonModule, MatIconModule, IndicatorComponent, I18nPipe, PopupComponent],
  templateUrl: './admin-payment-simulator-popup.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './admin-payment-simulator-popup.component.scss'
})
export class AdminPaymentSimulatorPopupComponent {
  protected readonly admin = inject(AdminMenuStore);
  private readonly workspace = inject(GroupWorkspaceContextService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly frame = viewChild<ElementRef<HTMLIFrameElement>>('simulatorFrame');
  private readonly profileId = computed(() => this.workspace.active()?.profileId ?? this.workspace.accountUserId());
  private activeProfile = '';
  private readonly simulator = inject(HttpPaymentSimulatorAdminService);
  private readonly deploymentConfiguration = inject(WorkspaceDeploymentConfigurationService);
  private readonly sanitizer = inject(DomSanitizer);
  protected readonly sourceUrl = signal<SafeResourceUrl | null>(null);
  protected readonly loading = signal(false);
  protected readonly errorKey = signal('');
  protected readonly frameVisible = computed(() => this.sourceUrl() !== null && !this.errorKey());
  protected readonly authorizationSurface = computed(
    () => this.admin.activePopup() === 'payment-authorizations'
  );
  protected readonly titleKey = computed(() => this.authorizationSurface()
    ? 'admin.payment.simulator.authorization'
    : 'admin.payment.simulator');
  protected readonly loadingKey = computed(() => this.authorizationSurface()
    ? 'admin.payment.simulator.authorization.loading'
    : 'admin.payment.simulator.loading');
  private activeSurface: 'payment-simulator' | 'payment-authorizations' | null = null;
  private requestGeneration = 0;
  private simulatorOrigin = '';

  constructor() {
    effect(() => {
      const activePopup = this.admin.activePopup();
      const surface = activePopup === 'payment-simulator' || activePopup === 'payment-authorizations'
        ? activePopup
        : null;
      const profile = this.profileId();
      if (surface === this.activeSurface && profile === this.activeProfile) {
        return;
      }
      this.activeProfile = profile;
      this.activeSurface = surface;
      const generation = ++this.requestGeneration;
      this.sourceUrl.set(null);
      this.simulatorOrigin = '';
      this.loading.set(false);
      this.errorKey.set('');
      if (surface) {
        queueMicrotask(() => void this.loadConfiguration(generation));
      }
    });
  }

  protected readonly popupModel = computed<PopupModel>(() => {
    const authorizationSurface = this.authorizationSurface();
    return {
      title: this.titleKey(),
      subtitle: authorizationSurface
        ? 'admin.payment.simulator.authorization.subtitle'
        : 'admin.payment.simulator.subtitle',
      ariaLabel: this.titleKey(),
      closeAriaLabel: 'close',
      size: 'wide',
      height: 'full',
      headerTone: 'accent',
      bodyLayout: 'flush',
      onClose: () => this.close()
    };
  });

  protected close(): void {
    this.admin.closePopup();
  }

  protected retry(): void {
    void this.loadConfiguration(++this.requestGeneration);
  }

  protected frameLoaded(): void {
    this.loading.set(false);
  }

  @HostListener('window:message', ['$event'])
  protected onSimulatorMessage(event: MessageEvent): void {
    if (
      this.admin.activePopup() !== 'payment-simulator'
      || !this.simulatorOrigin
      || event.origin !== this.simulatorOrigin
      || event.source !== this.frame()?.nativeElement.contentWindow
      || this.activeProfile !== this.profileId()
    ) {
      return;
    }
    const payload = event.data as {
      source?: string;
      type?: string;
      provider?: string;
    } | null;
    const provider = `${payload?.provider ?? ''}`.trim().toLowerCase();
    if (
      payload?.source !== 'myscoutee-payment-simulator'
      || payload.type !== 'configuration'
      || !['none', 'stripe', 'barion'].includes(provider)
    ) {
      return;
    }
    this.deploymentConfiguration.applyPaymentProviderId(
      provider === 'none' ? null : provider
    );
  }

  private async loadConfiguration(generation: number): Promise<void> {
    const current = () => generation === this.requestGeneration && !this.destroyRef.destroyed
      && this.activeSurface === this.admin.activePopup() && this.activeProfile === this.profileId();
    if (!this.activeSurface || !current()) return;
    this.simulatorOrigin = '';
    const authorizationSurface = this.authorizationSurface();
    this.loading.set(true);
    this.errorKey.set('');
    this.sourceUrl.set(null);
    try {
      const access = authorizationSurface
        ? await this.simulator.createAuthorizationAccess()
        : await this.simulator.createConfigurationAccess();
      if (!current()) return;
      this.simulatorOrigin = new URL(access.url).origin;
      this.sourceUrl.set(this.sanitizer.bypassSecurityTrustResourceUrl(access.url)); // NOSONAR S6268: authenticated admin access URL, HTTP(S)-validated by HttpPaymentSimulatorAdminService.
    } catch (error) {
      if (!current()) return;
      const message = error instanceof Error ? error.message.trim() : '';
      this.errorKey.set(message.startsWith('admin.payment.simulator.')
        ? message
        : authorizationSurface
          ? 'admin.payment.simulator.authorization.unavailable'
          : 'admin.payment.simulator.unavailable');
      this.loading.set(false);
    }
  }
}
