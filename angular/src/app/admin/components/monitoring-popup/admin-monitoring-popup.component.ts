import {
  CommonModule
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
  MatIconModule
} from '@angular/material/icon';

import {
  AdminMonitoringService,
  I18nService,
  type AdminMonitoringStateDto,
  AdminMonitoringCategoryDto,
  AdminMonitoringMetricDto
} from '../../../shared/core';
import {
  I18nPipe,
  type AppMenuModel,
  IndicatorComponent,
  PopupComponent,
  type PopupMenuSelectEvent,
  type PopupModel
} from '@fssrepository/myscoutee-components';

import {
  AdminMenuStore
} from '../../../shared/ui/context/stores/admin/admin-menu.store';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';

const MONITORING_POPUP_KEY = 'monitoring';

const MONITORING_FILTERS = {
  all: { labelKey: 'admin.monitoring.filter.all', icon: 'schema', palette: 'blue' },
  watch: { labelKey: 'admin.monitoring.filter.watch', icon: 'error_outline', palette: 'warning' },
  domains: { labelKey: 'admin.monitoring.filter.domains', icon: 'dashboard', palette: 'teal' },
  delivery: { labelKey: 'admin.monitoring.filter.delivery', icon: 'outbox', palette: 'purple' },
  workers: { labelKey: 'admin.monitoring.filter.workers', icon: 'precision_manufacturing', palette: 'slate' }
} as const;
type MonitoringFilter = keyof typeof MONITORING_FILTERS;
const FILTER_KEYS = Object.keys(MONITORING_FILTERS) as MonitoringFilter[];
type MonitoringFilterMenuItemId = 'filter-menu' | `filter:${MonitoringFilter}`;

interface MonitoringFilterMenuContext {
  filter: MonitoringFilter;
}
@Component({
  selector: 'app-admin-monitoring-popup',
  standalone: true,
  imports: [CommonModule, MatIconModule, IndicatorComponent, I18nPipe, PopupComponent],
  templateUrl: './admin-monitoring-popup.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './admin-monitoring-popup.component.scss'
})
export class AdminMonitoringPopupComponent {
  protected readonly admin = inject(AdminMenuStore);
  protected readonly monitoringService = inject(AdminMonitoringService);
  private readonly i18n = inject(I18nService);
  private readonly userProfileStore = inject(WorkspaceUserProfileStore);
  protected readonly popupKey = MONITORING_POPUP_KEY;
  protected readonly progressWindowMs = computed(() => this.monitoringService.monitoringLoadProgressWindowMs());
  protected readonly loading = signal(false);
  protected readonly error = signal('');
  protected readonly state = signal<AdminMonitoringStateDto | null>(null);
  protected readonly filter = signal<MonitoringFilter>('all');
  private loadGeneration = 0;

  protected readonly filteredCategories = computed(() => {
    if (this.error()) return [];
    return (this.state()?.categories ?? []).map(category => {
      let worst = 100, sum = 0, count = 0;
      const nodes = category.nodes.map(node => ({
        ...node,
        metrics: node.metrics.map(metric => {
          const score = this.metricHealthScore(metric);
          worst = Math.min(worst, score);
          sum += score;
          count++;
          return { ...metric, chipStyle: this.healthChipStyle(score) };
        })
      }));
      const score = this.categoryHealthScore(category.health, worst, sum, count);
      return { ...category, nodes, healthStyle: this.healthChipStyle(score) };
    });
  });

  constructor() {
    effect(onCleanup => {
      if (this.admin.activePopup() !== this.popupKey) return;
      const adminId = this.userProfileStore.activeUserId().trim();
      this.state.set(null);
      this.error.set('');
      this.loading.set(true);
      const generation = ++this.loadGeneration;
      onCleanup(() => {
        this.loadGeneration++;
        this.loading.set(false);
      });
      queueMicrotask(() => {
        if (generation === this.loadGeneration) void this.load(adminId);
      });
    });
  }

  protected readonly monitoringPopupModel = computed<PopupModel<MonitoringFilterMenuContext>>(() => {
    this.i18n.revision();
    return {
      title: this.i18n.translate('monitoring'),
      subtitle: `${this.i18n.translate('metrics')} · ${this.i18n.translate('admin.monitoring.subtitle')}`,
      ariaLabel: this.i18n.translate('monitoring'),
      closeAriaLabel: this.i18n.translate('close'),
      size: 'wide',
      height: 'full',
      headerTone: 'accent',
      bodyLayout: 'fill',
      headerControls: this.loading()
        ? []
        : [
            {
              kind: 'menu',
              id: 'monitoring-filter',
              menuKind: 'inline',
              model: this.filterMenuModel(),
              panelAlign: 'end'
            }
          ],
      onClose: () => this.admin.closePopup(),
      onMenuSelect: event => this.onMonitoringPopupMenuSelect(event)
    };
  });

  private filterMenuModel(): AppMenuModel<MonitoringFilterMenuItemId, MonitoringFilterMenuContext> {
    const current = this.filter();
    const counts = this.state()?.filterCounts;
    const { labelKey, icon, palette } = MONITORING_FILTERS[current];
    return {
      groups: [
        {
          id: 'monitoring-filter-root',
          items: [
            {
              id: 'filter-menu',
              kind: 'select-trigger',
              label: labelKey, icon, palette,
              counter: this.countValue(counts?.[current]),
              ariaLabel: 'admin.monitoring.filter.aria',
              items: FILTER_KEYS.map(key => ({
                id: `filter:${key}`,
                kind: 'radio',
                label: MONITORING_FILTERS[key].labelKey,
                icon: MONITORING_FILTERS[key].icon,
                palette: MONITORING_FILTERS[key].palette,
                surface: 'tinted',
                checked: current === key,
                counter: this.countValue(counts?.[key]),
                context: { filter: key }
              }))
            }
          ]
        }
      ]
    };
  }

  private onMonitoringPopupMenuSelect(event: PopupMenuSelectEvent<MonitoringFilterMenuContext>): void {
    const nextFilter = event.itemSelect.context?.filter;
    if (!nextFilter) {
      return;
    }
    void this.selectFilter(nextFilter, event.itemSelect.sourceEvent);
  }

  protected async selectFilter(filter: MonitoringFilter, event?: Event): Promise<void> {
    event?.stopPropagation();
    if (this.loading() || (this.filter() === filter && this.state() && !this.error())) {
      return;
    }
    this.filter.set(filter);
    await this.load(this.userProfileStore.activeUserId().trim());
  }

  private async load(adminId: string): Promise<void> {
    const generation = ++this.loadGeneration;
    this.loading.set(true);
    this.error.set('');
    try {
      const state = await this.monitoringService.loadMonitoringState(
        adminId, this.filter()
      );
      if (generation === this.loadGeneration) {
        this.state.set(state);
      }
    } catch {
      if (generation === this.loadGeneration) {
        this.error.set('admin.monitoring.error.load');
      }
    } finally {
      if (generation === this.loadGeneration) {
        this.loading.set(false);
      }
    }
  }

  private countValue(value: number | null | undefined): number {
    const parsed = Math.trunc(Number(value));
    return Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
  }

  private categoryHealthScore(health: AdminMonitoringCategoryDto['health'], worst: number, sum: number, count: number): number {
    if (!count) return health === 'alert' ? 12 : health === 'watch' ? 48 : 92;
    const average = sum / count;
    if (health === 'alert') {
      return Math.min(22, worst);
    }
    if (health === 'watch') {
      return Math.min(72, Math.round(worst * 0.72 + average * 0.28));
    }
    return Math.max(82, Math.round(worst * 0.5 + average * 0.5));
  }

  private metricHealthScore(metric: AdminMonitoringMetricDto): number {
    const value = Math.max(0, Math.trunc(Number(metric.value) || 0));
    const load = Math.min(1, Math.log10(value + 1) / 2);
    if (metric.status === 'alert') {
      return value > 0 ? Math.max(0, Math.round(18 - load * 18)) : 92;
    }
    if (metric.status === 'watch') {
      return value > 0 ? Math.max(12, Math.round(56 - load * 44)) : 76;
    }
    return 92;
  }

  private healthChipStyle(score: number): Record<string, string> {
    const step = Math.max(0, Math.min(255, Math.round((Math.max(0, Math.min(100, score)) / 100) * 255)));
    const hue = (step / 255) * 120;
    return {
      color: `hsl(${hue}deg 62% 26%)`,
      background: `hsl(${hue}deg 78% 92%)`,
      'border-color': `hsl(${hue}deg 58% 74%)`
    };
  }
}
