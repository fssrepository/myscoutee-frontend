import { chartTone, timelineChart, timelinePointer } from '../../../shared/ui/converters/timeline-chart';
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
  AdminStatsService,
  I18nService,
  type AdminStatsBreakdownItemDto,
  type AdminStatsDashboardDto,
  type AdminStatsGraphDto,
  type AdminStatsGraphTimelinePointDto,
  type AdminStatsMetricDto,
  type AdminStatsSegmentDto,
  type AdminStatsTimelinePointDto
} from '../../../shared/core';
import {
  I18nPipe,
  IndicatorComponent,
  PopupComponent,
  type PopupActionEvent,
  type PopupModel
} from '@fssrepository/myscoutee-components';

import {
  AdminMenuStore
} from '../../../shared/ui/context/stores/admin/admin-menu.store';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';

type AdminStatsTimelineMetric = 'activeUsers' | 'registrations' | 'ratings' | 'activity' | 'messages' | 'moderation';
type AdminStatsGraphTimelineMetric = 'activeEdges' | 'newEdges' | 'recurringEdges' | 'weakTies' | 'networkQuality' | 'clusterQuality';
type AdminStatsGraphFocus = { label?: string; labelKey?: string; value: string };
type AdminStatsGraphAction = { key: string; labelKey: string; icon: string; tone: string };

@Component({
  selector: 'app-admin-stats-popup',
  standalone: true,
  imports: [CommonModule, MatIconModule, IndicatorComponent, I18nPipe, PopupComponent],
  templateUrl: './admin-stats-popup.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './admin-stats-popup.component.scss'
})
export class AdminStatsPopupComponent {
  protected readonly admin = inject(AdminMenuStore);
  protected readonly statsService = inject(AdminStatsService);
  private readonly i18n = inject(I18nService);
  private readonly userProfileStore = inject(WorkspaceUserProfileStore);
  protected readonly loading = signal(false);
  protected readonly error = signal('');
  protected readonly stats = signal<AdminStatsDashboardDto | null>(null);
  protected readonly selectedTimeline = signal<AdminStatsTimelinePointDto | null>(null);
  protected readonly selectedGraphTimeline = signal<AdminStatsGraphTimelinePointDto | null>(null);
  protected readonly selectedGraphFocus = signal<AdminStatsGraphFocus | null>(null);
  protected readonly graphHelpOpen = signal(false);
  protected readonly timelineDragging = signal(false);
  protected readonly graphTimelineDragging = signal(false);
  protected readonly dashboard = computed(() => {
    const data = this.stats();
    if (!data) return null;
    const chart = timelineChart(data.timeline, this.timelineMetrics, (point, key) => key === 'activity'
      ? Math.max(0, Number(point.events) || 0) + Math.max(0, Number(point.assets) || 0)
      : point[key], 'activeUsers', 'per-series');
    return {
      ...data, ...chart,
      ring: this.healthRingStyle(data.healthScore),
      kpis: data.kpis.map(metric => ({
        ...metric, toneClass: chartTone(metric), percent: this.metricPercent(metric)
      })),
      segments: data.segments.map(segment => ({
        ...segment, percent: this.segmentPercent(segment), items: this.breakdown(segment.items)
      })),
      topCities: this.breakdown(data.topCities),
      topTopics: this.breakdown(data.topTopics),
      eventTypes: this.breakdown(data.eventTypes)
    };
  });

  protected readonly graph = computed(() => {
    const data = this.stats()?.graph;
    if (!data) return null;
    const communities = this.breakdown(data.communities);
    const bridgeUsers = this.breakdown(data.bridgeUsers);
    const positions = [[26, 28], [70, 30], [30, 72], [72, 70], [50, 18]];
    const bridges = [[50, 50], [49, 32], [50, 68], [39, 51], [62, 52]];
    const nodes = communities.slice(0, positions.length).map((item, index) => ({
      ...item, x: positions[index][0], y: positions[index][1],
      radius: this.clamp(9 + item.percent / 7, 10, 16), compact: this.compactGraphValue(item.value)
    }));
    const links = bridgeUsers.slice(0, bridges.length).map((item, index) => ({
      ...item, x: bridges[index][0], y: bridges[index][1],
      radius: this.clamp(5 + item.percent / 18, 6, 10), compact: this.compactGraphValue(item.value),
      from: positions[index % Math.max(1, nodes.length)],
      to: positions[(index + 1) % Math.max(1, nodes.length)]
    }));
    return {
      ...data, ...timelineChart(data.timeline, this.graphTimelineMetrics, (point, key) => point[key], 'activeEdges', 'per-series'),
      communities, bridgeUsers, nodes, links,
      metrics: data.metrics.map(metric => ({ ...metric, toneClass: chartTone(metric) })),
      signals: this.breakdown(data.signals),
      actions: this.graphAdminActions(data).map(action => ({ ...action, toneClass: chartTone(action) }))
    };
  });

  protected readonly marker = computed(() => {
    const chart = this.dashboard();
    return chart?.byDate.get(this.selectedTimeline()?.dateKey ?? '') ?? chart?.timeline.at(-1);
  });

  protected readonly graphMarker = computed(() => {
    const chart = this.graph();
    return chart?.byDate.get(this.selectedGraphTimeline()?.dateKey ?? '') ?? chart?.timeline.at(-1);
  });

  private loadGeneration = 0;
  private popupOpen = false;
  protected readonly timelineMetrics: { key: AdminStatsTimelineMetric; labelKey: string; tone: string }[] = [
    { key: 'activeUsers', labelKey: 'stats.timeline.active.users', tone: 'blue' },
    { key: 'registrations', labelKey: 'stats.timeline.registrations', tone: 'green' },
    { key: 'ratings', labelKey: 'stats.timeline.ratings', tone: 'purple' },
    { key: 'activity', labelKey: 'stats.timeline.activity', tone: 'gold' },
    { key: 'messages', labelKey: 'stats.timeline.messages', tone: 'slate' },
    { key: 'moderation', labelKey: 'stats.timeline.moderation', tone: 'red' }
  ];
  protected readonly graphTimelineMetrics: { key: AdminStatsGraphTimelineMetric; labelKey: string; tone: string }[] = [
    { key: 'activeEdges', labelKey: 'stats.graph.timeline.active.edges', tone: 'blue' },
    { key: 'newEdges', labelKey: 'stats.graph.timeline.new.edges', tone: 'green' },
    { key: 'recurringEdges', labelKey: 'stats.graph.timeline.recurring.edges', tone: 'gold' },
    { key: 'weakTies', labelKey: 'stats.graph.timeline.weak.ties', tone: 'purple' },
    { key: 'networkQuality', labelKey: 'stats.graph.timeline.network.quality', tone: 'slate' },
    { key: 'clusterQuality', labelKey: 'stats.graph.timeline.cluster.quality', tone: 'red' }
  ];
  constructor() {
    effect(() => {
      const isOpen = this.admin.activePopup() === 'stats';
      if (isOpen && !this.popupOpen) {
        this.popupOpen = true;
        this.resetForOpen();
        queueMicrotask(() => void this.load());
        return;
      }
      if (!isOpen && this.popupOpen) {
        this.popupOpen = false;
        this.cancelActiveLoad();
      }
    });
  }

  protected close(): void {
    this.admin.closePopup();
  }

  protected readonly statsPopupModel = computed<PopupModel>(() => {
    this.i18n.revision();
    return {
      title: 'stats',
      subtitle: this.statsSubtitle(),
      ariaLabel: 'stats',
      closeAriaLabel: 'close',
      size: 'wide',
      height: 'full',
      headerTone: 'accent',
      bodyLayout: 'fill',
      headerActions: [
        {
          id: 'stats-refresh',
          icon: 'refresh',
          ariaLabel: 'refresh.stats',
          palette: 'blue',
          disabled: this.loading(),
          compactOnMobile: true
        }
      ],
      onClose: () => this.close(),
      onAction: event => this.onStatsPopupAction(event)
    };
  });

  protected readonly graphHelpPopupModel: PopupModel = {
      title: 'stats.graph.help.title',
      subtitle: 'stats.graph.help.intro',
      ariaLabel: 'stats.graph.help.title',
      closeAriaLabel: 'close',
      size: 'default',
      height: 'auto',
      headerTone: 'accent',
      backdropTone: 'dim',
      onClose: () => this.closeGraphHelp()
    };

  private onStatsPopupAction(event: PopupActionEvent): void {
    if (event.action.id === 'stats-refresh') {
      void this.refresh();
    }
  }

  private statsSubtitle(): string {
    const label = this.i18n.translate('stats.snapshot.subtitle');
    const date = this.formatDate(this.stats()?.generatedAtIso);
    return date ? `${label}: ${date}` : label;
  }

  protected openGraphHelp(): void {
    this.graphHelpOpen.set(true);
  }

  protected closeGraphHelp(): void {
    this.graphHelpOpen.set(false);
  }

  protected async refresh(): Promise<void> {
    await this.load();
  }

  private healthRingStyle(score: number | null | undefined): Record<string, string> {
    const value = this.clamp(score ?? 0, 0, 100);
    return {
      background: `conic-gradient(#2f8f5b ${value * 3.6}deg, rgba(42, 81, 129, 0.14) 0deg)`
    };
  }

  private itemPercent(item: AdminStatsBreakdownItemDto): number {
    const total = Math.max(1, Math.trunc(Number(item.total) || 0));
    return this.clamp(Math.round((Math.trunc(Number(item.value) || 0) * 100) / total), 0, 100);
  }

  private metricPercent(metric: AdminStatsMetricDto): number {
    return this.clamp(Math.trunc(Number(metric.percent) || 0), 0, 100);
  }

  private segmentPercent(segment: AdminStatsSegmentDto): number {
    return this.clamp(Math.trunc(Number(segment.healthPercent) || 0), 0, 100);
  }

  protected selectTimelinePoint(point: AdminStatsTimelinePointDto): void {
    this.selectedTimeline.set(point);
  }

  protected startTimelineDrag(event: PointerEvent, points: AdminStatsTimelinePointDto[]): void {
    if (!points.length) {
      return;
    }
    this.timelineDragging.set(true);
    const point = timelinePointer(event, points);
    if (point) this.selectedTimeline.set(point);
    const target = event.currentTarget as SVGSVGElement | null;
    target?.setPointerCapture?.(event.pointerId);
    event.preventDefault();
  }

  protected moveTimelineDrag(event: PointerEvent, points: AdminStatsTimelinePointDto[]): void {
    const point = timelinePointer(event, points);
    if (point) this.selectedTimeline.set(point);
    if (this.timelineDragging()) {
      event.preventDefault();
    }
  }

  protected endTimelineDrag(event?: PointerEvent): void {
    if (!this.timelineDragging()) {
      return;
    }
    this.timelineDragging.set(false);
    const target = event?.currentTarget as SVGSVGElement | null;
    if (event && target?.hasPointerCapture?.(event.pointerId)) {
      target.releasePointerCapture(event.pointerId);
    }
  }

  protected selectGraphTimelinePoint(point: AdminStatsGraphTimelinePointDto): void {
    this.selectedGraphTimeline.set(point);
  }

  protected startGraphTimelineDrag(event: PointerEvent, points: AdminStatsGraphTimelinePointDto[]): void {
    if (!points.length) {
      return;
    }
    this.graphTimelineDragging.set(true);
    const point = timelinePointer(event, points);
    if (point) this.selectedGraphTimeline.set(point);
    const target = event.currentTarget as SVGSVGElement | null;
    target?.setPointerCapture?.(event.pointerId);
    event.preventDefault();
  }

  protected moveGraphTimelineDrag(event: PointerEvent, points: AdminStatsGraphTimelinePointDto[]): void {
    const point = timelinePointer(event, points);
    if (point) this.selectedGraphTimeline.set(point);
    if (this.graphTimelineDragging()) {
      event.preventDefault();
    }
  }

  protected endGraphTimelineDrag(event?: PointerEvent): void {
    if (!this.graphTimelineDragging()) {
      return;
    }
    this.graphTimelineDragging.set(false);
    const target = event?.currentTarget as SVGSVGElement | null;
    if (event && target?.hasPointerCapture?.(event.pointerId)) {
      target.releasePointerCapture(event.pointerId);
    }
  }

  protected selectGraphFocus(label: string | null | undefined, value: string | number, labelKey = ''): void {
    this.selectedGraphFocus.set({
      label: `${label ?? ''}`.trim(),
      labelKey: `${labelKey ?? ''}`.trim(),
      value: `${value ?? ''}`.trim()
    });
  }

  private breakdown(items: AdminStatsBreakdownItemDto[]) {
    return items.map(item => ({
      ...item, toneClass: chartTone(item), percent: this.itemPercent(item),
      displayLabel: item.label?.trim() || item.key?.trim() || ''
    }));
  }

  private compactGraphValue(value: number | string | null | undefined): string {
    const numericValue = Math.max(0, Math.trunc(Number(value) || 0));
    if (numericValue >= 1000) {
      return `${Math.round(numericValue / 100) / 10}k`;
    }
    return `${numericValue}`;
  }

  private graphAdminActions(graph: AdminStatsGraphDto): AdminStatsGraphAction[] {
    const signalValue = (key: string): number => {
      const signal = graph.signals.find(item => item.key === key);
      return Math.trunc(Number(signal?.value) || 0);
    };
    const metricValue = (key: string): number => {
      const metric = graph.metrics.find(item => item.key === key);
      return Math.trunc(Number(metric?.value) || 0);
    };
    const actions: AdminStatsGraphAction[] = [];
    const add = (key: string, labelKey: string, icon: string, tone: string): void => {
      if (actions.some(action => action.key === key)) {
        return;
      }
      actions.push({ key, labelKey, icon, tone });
    };

    if (graph.healthScore < 42 || metricValue('graph-edges') < 24) {
      add('collect-evidence', 'stats.graph.action.collect.evidence', 'add_chart', 'blue');
    }
    if (signalValue('reachability-2-hop') < 58) {
      add('increase-reach', 'stats.graph.action.increase.reach', 'share', 'blue');
    }
    if (signalValue('bridge-coverage') < 22 || metricValue('graph-bridges') < 3) {
      add('activate-bridges', 'stats.graph.action.activate.bridges', 'conversion_path', 'red');
    }
    if (signalValue('weak-tie-ratio') < 30) {
      add('open-discovery', 'stats.graph.action.open.discovery', 'travel_explore', 'purple');
    }
    if (signalValue('clustering') > 68 || signalValue('largest-community') > 52) {
      add('break-cliques', 'stats.graph.action.break.cliques', 'hub', 'gold');
    }
    if (signalValue('recurring-edge-ratio') < 28) {
      add('grow-recurring', 'stats.graph.action.grow.recurring', 'repeat', 'green');
    }
    if (signalValue('network-quality') < 48) {
      add('improve-quality', 'stats.graph.action.improve.quality', 'ssid_chart', 'slate');
    }
    if (signalValue('cluster-quality') < 48) {
      add('balance-clusters', 'stats.graph.action.balance.clusters', 'bubble_chart', 'green');
    }

    return actions.length > 0
      ? actions.slice(0, 4)
      : [{ key: 'keep-balance', labelKey: 'stats.graph.action.keep.balance', icon: 'check_circle', tone: 'green' }];
  }

  private formatDate(value: string | null | undefined): string {
    const date = new Date(`${value ?? ''}`);
    if (Number.isNaN(date.getTime())) {
      return `${value ?? ''}`.trim();
    }
    return date.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit'
    });
  }

  private async load(): Promise<void> {
    const generation = ++this.loadGeneration;
    this.loading.set(true);
    this.error.set('');
    try {
      const dashboard = await this.statsService.loadStatsDashboard(this.activeAdminId());
      if (generation !== this.loadGeneration) {
        return;
      }
      this.stats.set(dashboard);
      this.selectedTimeline.set(dashboard.timeline.at(-1) ?? null);
      this.selectedGraphTimeline.set(dashboard.graph.timeline.at(-1) ?? null);
      this.selectedGraphFocus.set({
        labelKey: 'stats.graph.metric.health',
        value: `${dashboard.graph.healthScore}`
      });
    } catch (error) {
      if (generation === this.loadGeneration) {
        this.error.set(error instanceof Error ? error.message : 'Unable to load stats.');
      }
    } finally {
      if (generation === this.loadGeneration) {
        this.loading.set(false);
      }
    }
  }

  private resetForOpen(): void {
    this.loadGeneration += 1;
    this.error.set('');
    this.stats.set(null);
    this.selectedTimeline.set(null);
    this.selectedGraphTimeline.set(null);
    this.selectedGraphFocus.set(null);
    this.graphHelpOpen.set(false);
    this.timelineDragging.set(false);
    this.graphTimelineDragging.set(false);
    this.loading.set(true);
  }

  private cancelActiveLoad(): void {
    this.loadGeneration += 1;
    this.loading.set(false);
    this.graphHelpOpen.set(false);
    this.timelineDragging.set(false);
    this.graphTimelineDragging.set(false);
  }

  private clamp(value: number, min: number, max: number): number {
    return Math.max(min, Math.min(max, value));
  }

  private activeAdminId(): string {
    return this.userProfileStore.activeUserId().trim();
  }
}
