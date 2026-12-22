import { I18nPipe } from '@fssrepository/myscoutee-components';
import {
  CommonModule,
  DOCUMENT
} from '@angular/common';
import {
  Component,
  OnDestroy,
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
export class AdminAffinityGraphPopupComponent implements OnDestroy {
  protected readonly admin = inject(AdminMenuStore);
  private readonly userProfileStore = inject(WorkspaceUserProfileStore);
  private readonly runtimeStore = inject(AppRuntimeStore);
  protected readonly graphUrl = signal<SafeResourceUrl | null>(null);
  protected readonly popupKey = 'affinity-graph';
  private readonly document = inject(DOCUMENT);
  private readonly affinityGraph = inject(AdminAffinityGraphService);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly originalBodyOverflow = this.document.body.style.overflow;
  private readonly originalHtmlOverflow = this.document.documentElement.style.overflow;
  private readonly graphMessageHandler = (event: MessageEvent) => this.handleGraphMessage(event);
  protected readonly graphZoomProgress = signal(0);
  protected readonly graphFrameLoaded = signal(false);
  private readonly graphStaticShellVisible = signal(false);
  protected readonly graphStaticChromeVisible = computed(() =>
    this.admin.activePopup() === this.popupKey && this.graphStaticShellVisible()
  );
  protected readonly graphProgressVisible = computed(() => this.admin.activePopup() === this.popupKey);
  protected readonly graphDataLoading = signal(false);
  private graphStaticShellHideTimer: ReturnType<typeof setTimeout> | null = null;
  private graphOpenRequestId = 0;
  private graphLoadingCounter = 0;
  private readonly graphRequestControllers = new Map<string, AbortController>();

  constructor() {
    this.document.defaultView?.addEventListener('message', this.graphMessageHandler);
    effect(() => {
      const shouldLockScroll = this.admin.activePopup() === this.popupKey;
      this.document.body.style.overflow = shouldLockScroll ? 'hidden' : this.originalBodyOverflow;
      this.document.documentElement.style.overflow = shouldLockScroll ? 'hidden' : this.originalHtmlOverflow;
      if (shouldLockScroll) {
        queueMicrotask(() => this.prepareGraphFrame());
      } else {
        this.graphOpenRequestId += 1;
        this.abortGraphRequests();
        this.graphZoomProgress.set(0);
        this.graphFrameLoaded.set(false);
        this.graphStaticShellVisible.set(false);
        this.clearGraphStaticShellHideTimer();
        queueMicrotask(() => this.graphUrl.set(null));
      }
    });
  }

  ngOnDestroy(): void {
    this.clearGraphStaticShellHideTimer();
    this.abortGraphRequests();
    this.document.defaultView?.removeEventListener('message', this.graphMessageHandler);
    this.document.body.style.overflow = this.originalBodyOverflow;
    this.document.documentElement.style.overflow = this.originalHtmlOverflow;
  }

  protected close(): void {
    this.admin.closePopup();
  }

  protected readonly affinityGraphPopupModel: PopupModel = {
      ariaLabel: 'admin.affinity.graph.view',
      closeAriaLabel: 'admin.affinity.graph.close.aria',
      showHeader: false,
      showClose: true,
      size: 'fullscreen',
      bodyLayout: 'flush',
      backdropTone: 'dim',
      onClose: () => this.close()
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
    if (this.admin.activePopup() !== this.popupKey) {
      return;
    }
    this.graphOpenRequestId += 1;
    this.clearGraphStaticShellHideTimer();
    this.graphFrameLoaded.set(false);
    this.graphStaticShellVisible.set(true);
    this.graphUrl.set(null);
    const params = new URLSearchParams({
      v: Date.now().toString()
    });
    this.graphUrl.set(this.sanitizer.bypassSecurityTrustResourceUrl( // NOSONAR S6268: fixed bundled asset path; the only parameter is a URL-encoded timestamp.
      `assets/admin/affinity-graph/index.html?${params.toString()}`
    ));
  }

  private handleGraphMessage(event: MessageEvent): void {
    const win = this.document.defaultView;
    if (!win || event.origin !== win.location.origin || this.admin.activePopup() !== this.popupKey) {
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
      this.cancelGraphRequest(data.requestId);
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
    const controller = new AbortController();
    this.graphRequestControllers.set(requestId, controller);
    void this.resolveGraphRequest(data.method, data.params ?? {}, controller.signal)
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
      .finally(() => this.graphRequestControllers.delete(requestId));
  }

  private resolveGraphRequest(method: string, params: Record<string, unknown>, signal?: AbortSignal): Promise<unknown> {
    const adminUserId = this.userProfileStore.activeUserId().trim();
    switch (method) {
      case 'initialGraph':
        return this.withGraphDataLoading(() => this.affinityGraph.loadInitialGraph(adminUserId, signal));
      case 'meta':
        return this.withGraphDataLoading(() => this.affinityGraph.loadMeta(adminUserId, this.rangeParams(params), signal));
      case 'forests':
        return this.withGraphDataLoading(() => this.affinityGraph.loadForests(adminUserId, this.forestParams(params), signal));
      case 'tile':
        return this.withGraphDataLoading(() => this.affinityGraph.loadTile(adminUserId, {
          ...this.rangeParams(params),
          layoutVersion: this.optionalString(params['layoutVersion']),
          componentId: this.optionalString(params['componentId']),
          z: this.optionalNumber(params['z']),
          x: this.optionalNumber(params['x']),
          y: this.optionalNumber(params['y'])
        }, signal));
      case 'neighborhood':
        return this.withGraphDataLoading(() => this.affinityGraph.loadNeighborhood(
          this.optionalString(params['userId']) ?? '',
          this.optionalNumber(params['depth']),
          adminUserId,
          this.rangeParams(params),
          signal
        ));
      case 'lazyImage':
        return this.loadLazyImage(params, signal);
      default:
        return Promise.reject(new Error(`Unsupported affinity graph request: ${method}`));
    }
  }

  private async loadLazyImage(params: Record<string, unknown>, signal?: AbortSignal): Promise<{ imageUrl: string; loaded: boolean }> {
    this.throwIfAborted(signal);
    const imageUrl = this.optionalString(params['imageUrl']) ?? '';
    const loaded = await LazyBgImageDirective.preloadImageUrl(imageUrl);
    this.throwIfAborted(signal);
    return {
      imageUrl,
      loaded
    };
  }

  private async withGraphDataLoading<T>(work: () => Promise<T>): Promise<T> {
    this.beginGraphDataLoading();
    try {
      return await work();
    } finally {
      this.endGraphDataLoading();
    }
  }

  protected readonly graphAvailable = computed(() => this.runtimeStore.isDataSourceAvailable());

  private beginGraphDataLoading(): void {
    this.graphLoadingCounter += 1;
    this.graphDataLoading.set(true);
  }

  private endGraphDataLoading(): void {
    this.graphLoadingCounter = Math.max(0, this.graphLoadingCounter - 1);
    if (this.graphLoadingCounter === 0) {
      this.graphDataLoading.set(false);
    }
  }

  private cancelGraphRequest(requestId: string): void {
    const controller = this.graphRequestControllers.get(requestId);
    if (!controller) {
      return;
    }
    controller.abort();
    this.graphRequestControllers.delete(requestId);
  }

  private abortGraphRequests(): void {
    for (const controller of this.graphRequestControllers.values()) {
      controller.abort();
    }
    this.graphRequestControllers.clear();
  }

  private throwIfAborted(signal?: AbortSignal): void {
    if (signal?.aborted) {
      const error = new Error('Affinity graph request aborted.');
      error.name = 'AbortError';
      throw error;
    }
  }

  private isAbortError(error: unknown): boolean {
    return error instanceof Error && error.name === 'AbortError';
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
