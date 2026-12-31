import { I18nPipe } from '@fssrepository/myscoutee-components';
import {
  CommonModule,
  DOCUMENT
} from '@angular/common';
import {
  Component,
  computed,
  effect,
  inject,
  signal,
  ChangeDetectionStrategy
} from '@angular/core';
import {
  DomSanitizer,
  SafeResourceUrl
} from '@angular/platform-browser';

import {
  AdminMenuStore
} from '../../../shared/ui/context/stores/admin/admin-menu.store';
import {
  AdminAffinityGraphService
} from '../../../shared/core';
import { LazyBgImageDirective, IndicatorComponent, PopupComponent, type PopupModel } from '@fssrepository/myscoutee-components';

import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';
import { AppRuntimeStore } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/app/app-runtime.store';

@Component({
  selector: 'app-admin-affinity-graph-popup',
  standalone: true,
  imports: [CommonModule, IndicatorComponent, PopupComponent, I18nPipe],
  templateUrl: './admin-affinity-graph-popup.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './admin-affinity-graph-popup.component.scss'
})
export class AdminAffinityGraphPopupComponent {
  protected readonly admin = inject(AdminMenuStore);
  private readonly userProfileStore = inject(WorkspaceUserProfileStore);
  private readonly runtimeStore = inject(AppRuntimeStore);
  protected readonly graphUrl = signal<SafeResourceUrl | null>(null);
  protected readonly popupKey = 'affinity-graph';
  private readonly document = inject(DOCUMENT);
  private readonly affinityGraph = inject(AdminAffinityGraphService);
  private readonly sanitizer = inject(DomSanitizer);
  protected readonly graphZoomProgress = signal(0);
  protected readonly graphFrameLoaded = signal(false);
  private readonly graphStaticShellVisible = signal(false);
  protected readonly graphStaticChromeVisible = computed(() =>
    this.admin.activePopup() === this.popupKey && this.graphStaticShellVisible()
  );
  protected readonly graphProgressVisible = computed(() => this.admin.activePopup() === this.popupKey);
  protected readonly graphDataLoading = signal(false);
  private graphStaticShellHideTimer: ReturnType<typeof setTimeout> | null = null;
  private graphLoadingCounter = 0;
  private readonly graphRequests = new Map<string, { controller: AbortController; loading: boolean }>();

  constructor() {
    effect(onCleanup => {
      if (this.admin.activePopup() !== this.popupKey) return;
      const adminId = this.userProfileStore.activeUserId().trim();
      const body = this.document.body;
      const html = this.document.documentElement;
      const bodyOverflow = body.style.overflow;
      const htmlOverflow = html.style.overflow;
      body.style.overflow = html.style.overflow = 'hidden';
      this.prepareGraphFrame();
      const handle = (event: MessageEvent) => this.handleGraphMessage(event, adminId);
      this.document.defaultView?.addEventListener('message', handle);
      onCleanup(() => {
        this.document.defaultView?.removeEventListener('message', handle);
        this.clearGraphStaticShellHideTimer();
        for (const request of this.graphRequests.values()) request.controller.abort();
        this.graphRequests.clear();
        this.graphLoadingCounter = 0;
        this.graphDataLoading.set(false);
        this.graphZoomProgress.set(0);
        this.graphFrameLoaded.set(false);
        this.graphStaticShellVisible.set(false);
        this.graphUrl.set(null);
        body.style.overflow = bodyOverflow;
        html.style.overflow = htmlOverflow;
      });
    });
  }

  protected readonly affinityGraphPopupModel: PopupModel = {
    ariaLabel: 'admin.affinity.graph.view',
    closeAriaLabel: 'admin.affinity.graph.close.aria',
    showHeader: false,
    showClose: true,
    size: 'fullscreen',
    bodyLayout: 'flush',
    backdropTone: 'dim',
    onClose: () => this.admin.closePopup()
  };

  protected onGraphFrameLoad(): void {
    this.graphFrameLoaded.set(true);
    this.clearGraphStaticShellHideTimer();
    this.graphStaticShellHideTimer = setTimeout(() => {
      this.graphStaticShellVisible.set(false);
      this.graphStaticShellHideTimer = null;
    }, 220);
  }

  private prepareGraphFrame(): void {
    this.graphStaticShellVisible.set(true);
    const params = new URLSearchParams({
      v: Date.now().toString()
    });
    this.graphUrl.set(this.sanitizer.bypassSecurityTrustResourceUrl( // NOSONAR S6268: fixed bundled asset path; the only parameter is a URL-encoded timestamp.
      `assets/admin/affinity-graph/index.html?${params.toString()}`
    ));
  }

  private handleGraphMessage(event: MessageEvent, adminId: string): void {
    const win = this.document.defaultView;
    if (!win || event.origin !== win.location.origin || this.admin.activePopup() !== this.popupKey
      || this.userProfileStore.activeUserId().trim() !== adminId) {
      return;
    }
    const data = event.data as {
      source?: string;
      type?: string;
      requestId?: string;
      method?: string;
      params?: Record<string, unknown>;
      zoomProgress?: unknown;
    } | null;
    if (data?.source !== 'admin-affinity-graph') {
      return;
    }
    if (data.type === 'state') {
      this.graphZoomProgress.set(this.clampUnit(data.zoomProgress));
      return;
    }
    if (data.type === 'cancel' && data.requestId) {
      this.finishGraphRequest(data.requestId, true);
      return;
    }
    if (data.type !== 'request' || !data.requestId || !data.method) {
      return;
    }
    const target = event.source as WindowProxy | null;
    if (!target) {
      return;
    }
    const requestId = data.requestId;
    if (this.graphRequests.has(requestId)) return;
    const controller = new AbortController();
    const loading = data.method !== 'lazyImage';
    this.graphRequests.set(requestId, { controller, loading });
    if (loading) {
      this.graphLoadingCounter++;
      this.graphDataLoading.set(true);
    }
    void this.resolveGraphRequest(data.method, data.params ?? {}, adminId, controller.signal)
      .then(result => {
        if (controller.signal.aborted) {
          return;
        }
        target.postMessage({
          source: 'admin-affinity-graph',
          type: 'response',
          requestId,
          ok: true,
          result
        }, win.location.origin);
      })
      .catch(error => {
        if (controller.signal.aborted || this.isAbortError(error)) {
          return;
        }
        target.postMessage({
          source: 'admin-affinity-graph',
          type: 'response',
          requestId,
          ok: false,
          error: error instanceof Error ? error.message : 'Affinity graph request failed.'
        }, win.location.origin);
      })
      .finally(() => {
        if (!controller.signal.aborted) this.finishGraphRequest(requestId);
      });
  }

  private async resolveGraphRequest(method: string, params: Record<string, unknown>, adminUserId: string, signal: AbortSignal): Promise<unknown> {
    switch (method) {
      case 'initialGraph':
        return this.affinityGraph.loadInitialGraph(adminUserId, signal);
      case 'forests':
        return this.affinityGraph.loadForests(adminUserId, this.forestParams(params), signal);
      case 'tile':
        return this.affinityGraph.loadTile(adminUserId, {
          ...this.rangeParams(params),
          layoutVersion: this.optionalString(params['layoutVersion']),
          componentId: this.optionalString(params['componentId']),
          z: this.optionalNumber(params['z']),
          x: this.optionalNumber(params['x']),
          y: this.optionalNumber(params['y'])
        }, signal);
      case 'neighborhood':
        return this.affinityGraph.loadNeighborhood(
          this.optionalString(params['userId']) ?? '',
          this.optionalNumber(params['depth']),
          adminUserId,
          this.rangeParams(params),
          signal
        );
      case 'lazyImage':
        return this.loadLazyImage(params);
      default:
        throw new Error(`Unsupported affinity graph request: ${method}`);
    }
  }

  private async loadLazyImage(params: Record<string, unknown>): Promise<{ imageUrl: string; loaded: boolean }> {
    const imageUrl = this.optionalString(params['imageUrl']) ?? '';
    const loaded = await LazyBgImageDirective.preloadImageUrl(imageUrl);
    return {
      imageUrl,
      loaded
    };
  }

  protected readonly graphAvailable = computed(() => this.runtimeStore.isDataSourceAvailable());

  private finishGraphRequest(requestId: string, cancel = false): void {
    const request = this.graphRequests.get(requestId);
    if (!request) return;
    this.graphRequests.delete(requestId);
    if (cancel) request.controller.abort();
    if (request.loading && --this.graphLoadingCounter === 0) this.graphDataLoading.set(false);
  }

  private isAbortError(error: unknown): boolean {
    return (error instanceof Error || error instanceof DOMException) && error.name === 'AbortError';
  }

  private rangeParams(params: Record<string, unknown>): { minWeight?: number; maxWeight?: number } {
    return {
      minWeight: this.optionalNumber(params['minWeight']),
      maxWeight: this.optionalNumber(params['maxWeight'])
    };
  }

  private forestParams(params: Record<string, unknown>): {
    minWeight?: number;
    maxWeight?: number;
    forestLevel?: number;
    limit?: number;
    offset?: number;
  } {
    return {
      ...this.rangeParams(params),
      forestLevel: this.optionalNumber(params['forestLevel']),
      limit: this.optionalNumber(params['limit']),
      offset: this.optionalNumber(params['offset'])
    };
  }

  private optionalString(value: unknown): string | undefined {
    const normalized = `${value ?? ''}`.trim();
    return normalized || undefined;
  }

  private optionalNumber(value: unknown): number | undefined {
    const numberValue = Number(value);
    return Number.isFinite(numberValue) ? numberValue : undefined;
  }

  private clampUnit(value: unknown): number {
    const numberValue = Number(value);
    if (!Number.isFinite(numberValue)) {
      return 0;
    }
    return Math.max(0, Math.min(1, numberValue));
  }

  private clearGraphStaticShellHideTimer(): void {
    if (!this.graphStaticShellHideTimer) {
      return;
    }
    clearTimeout(this.graphStaticShellHideTimer);
    this.graphStaticShellHideTimer = null;
  }
}
