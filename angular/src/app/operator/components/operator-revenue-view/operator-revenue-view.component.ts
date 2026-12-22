import { chartTone, timelineChart, timelinePointer } from '../../../shared/ui/converters/timeline-chart';
import { revenueAmountFormatter } from '../../../shared/ui/converters/operator/revenue';
import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  Input,
  inject,
  signal
} from '@angular/core';
import { MatIconModule } from '@angular/material/icon';

import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import type {
  OperatorRevenueAssetCategoryDto,
  OperatorRevenueCurrencyDto,
  OperatorRevenueDto,
  OperatorRevenueTimelinePointDto,
  OperatorRevenueTone
} from '../../../shared/core/contracts/operator/workspace-operator.interface';
import {
  AppMenuComponent,
  type AppMenuItem,
  type AppMenuItemSelectEvent,
  type AppMenuTrigger,
  I18nPipe
} from '@fssrepository/myscoutee-components';

type OperatorRevenueTimelineMetric =
  | 'projectedEventMinor'
  | 'projectedAssetMinor'
  | 'netPaymentMinor'
  | 'estimatedCommissionMinor';

interface OperatorRevenueMetricView {
  key: string;
  labelKey: string;
  valueLabel: string;
  icon: string;
  tone: OperatorRevenueTone;
  percent: number;
}

interface OperatorRevenueCurrencyContext {
  currencyCode: string;
}

@Component({
  selector: 'app-operator-revenue-view',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    AppMenuComponent,
    CommonModule,
    I18nPipe,
    MatIconModule
  ],
  templateUrl: './operator-revenue-view.component.html',
  styleUrl: './operator-revenue-view.component.scss'
})
export class OperatorRevenueViewComponent {
  private readonly i18n = inject(I18nService);
  protected readonly revenueModel = signal<OperatorRevenueDto | null>(null);
  private readonly selectedCurrencyCode = signal('');
  protected readonly selectedTimeline = signal<OperatorRevenueTimelinePointDto | null>(null);
  protected readonly timelineDragging = signal(false);
  protected readonly timelineMetrics: readonly {
    key: OperatorRevenueTimelineMetric;
    labelKey: string;
    tone: OperatorRevenueTone;
  }[] = [
    {
      key: 'projectedEventMinor',
      labelKey: 'operator.revenue.timeline.projected.events',
      tone: 'green'
    },
    {
      key: 'projectedAssetMinor',
      labelKey: 'operator.revenue.timeline.projected.assets',
      tone: 'blue'
    },
    {
      key: 'netPaymentMinor',
      labelKey: 'operator.revenue.timeline.net.payments',
      tone: 'gold'
    },
    {
      key: 'estimatedCommissionMinor',
      labelKey: 'operator.revenue.timeline.estimated.commission',
      tone: 'purple'
    }
  ];

  @Input({ required: true })
  set revenue(value: OperatorRevenueDto | null | undefined) {
    this.revenueModel.set(value ?? null);
    const selected = this.selectedCurrency();
    this.selectedCurrencyCode.set(
      selected?.currencyCode
      ?? value?.currencies[0]?.currencyCode
      ?? ''
    );
    this.selectedTimeline.set(this.selectedCurrency()?.timeline.at(-1) ?? null);
    this.timelineDragging.set(false);
  }

  private readonly selectedCurrency = computed(() => {
    const currencies = this.revenueModel()?.currencies ?? [];
    const selectedCode = this.selectedCurrencyCode().trim().toUpperCase();
    return currencies.find(
      currency => currency.currencyCode.trim().toUpperCase() === selectedCode
    ) ?? currencies[0] ?? null;
  });

  private rulesetLabelKey(value: string | null | undefined): string {
    const rulesetVersion = `${value ?? ''}`.trim();
    return rulesetVersion
      ? `operator.revenue.ruleset.${rulesetVersion}`
      : '';
  }

  protected readonly currencyTrigger = computed<AppMenuTrigger>(() => {
    const currency = this.selectedCurrency();
    return {
      label: currency?.currencyCode || 'operator.revenue.currency.select',
      icon: 'currency_exchange',
      palette: 'green',
      layout: 'field',
      ariaLabel: 'operator.revenue.currency.select'
    };
  });

  protected readonly currencyItems = computed<readonly AppMenuItem<
    string,
    OperatorRevenueCurrencyContext
  >[]>(() => {
    this.i18n.revision();
    const selectedCode = this.selectedCurrency()?.currencyCode ?? '';
    const palettes = ['green', 'blue', 'gold', 'violet', 'teal'] as const;
    return (this.revenueModel()?.currencies ?? []).map((currency, index) => ({
      id: `operator-revenue-currency-${currency.currencyCode.toLowerCase()}`,
      label: currency.currencyCode,
      detail: revenueAmountFormatter(this.i18n.currentLanguage(), currency)(currency.netPaymentMinor),
      icon: 'payments',
      kind: 'radio',
      palette: palettes[index % palettes.length],
      active: currency.currencyCode === selectedCode,
      checked: currency.currencyCode === selectedCode,
      context: {
        currencyCode: currency.currencyCode
      }
    }));
  });

  protected onCurrencySelect(
    event: AppMenuItemSelectEvent<string, OperatorRevenueCurrencyContext>
  ): void {
    const currencyCode = event.context?.currencyCode?.trim() ?? '';
    if (!currencyCode) {
      return;
    }
    this.selectedCurrencyCode.set(currencyCode);
    this.selectedTimeline.set(this.selectedCurrency()?.timeline.at(-1) ?? null);
    this.timelineDragging.set(false);
  }

  protected readonly display = computed(() => {
    const revenue = this.revenueModel();
    const currency = this.selectedCurrency();
    if (!currency || !revenue) return null;
    this.i18n.revision();
    const money = revenueAmountFormatter(this.i18n.currentLanguage(), currency);
    const chart = timelineChart(currency.timeline, this.timelineMetrics, (point, key) => point[key], 'netPaymentMinor', 'shared');
    return {
      ...currency, ...chart, money,
      ruleset: this.rulesetLabelKey(revenue.rulesetVersion),
      commission: this.commissionRateLabel(revenue.commissionRateBasisPoints),
      metrics: this.metrics(currency, money).map(row => ({ ...row, toneClass: chartTone(row) })),
      assetCategories: currency.assetCategories.map(category => ({
        ...category, labelText: this.itemLabel(category), amount: money(category.projectedMinor),
        toneClass: chartTone(category), percent: this.categoryPercent(category, currency)
      }))
    };
  });

  protected readonly cursor = computed(() => {
    const chart = this.display();
    const point = chart?.byDate.get(this.selectedTimeline()?.dateKey ?? '') ?? chart?.timeline.at(-1);
    if (!chart || !point) return null;
    return {
      ...point,
      projectedEvent: chart.money(point.projectedEventMinor),
      projectedAsset: chart.money(point.projectedAssetMinor),
      netPayment: chart.money(point.netPaymentMinor),
      estimatedCommission: chart.money(point.estimatedCommissionMinor)
    };
  });

  private metrics(currency: OperatorRevenueCurrencyDto, money: (minor: number) => string): readonly OperatorRevenueMetricView[] {
    const amountMax = Math.max(
      1,
      currency.projectedEventMinor,
      currency.projectedAssetMinor,
      currency.capturedPaymentMinor,
      currency.refundedPaymentMinor,
      currency.netPaymentMinor,
      currency.commissionBasisMinor,
      currency.estimatedCommissionMinor
    );
    const countMax = Math.max(
      1,
      currency.payableEvents,
      currency.payableAssets,
      currency.paymentCount,
      currency.payingUsers,
      currency.eventBuyers,
      currency.assetBorrowers
    );
    const amount = (
      key: string,
      labelKey: string,
      value: number,
      icon: string,
      tone: OperatorRevenueTone
    ): OperatorRevenueMetricView => ({
      key,
      labelKey,
      valueLabel: money(value),
      icon,
      tone,
      percent: this.percent(value, amountMax)
    });
    const count = (
      key: string,
      labelKey: string,
      value: number,
      icon: string,
      tone: OperatorRevenueTone
    ): OperatorRevenueMetricView => ({
      key,
      labelKey,
      valueLabel: this.formatNumber(value),
      icon,
      tone,
      percent: this.percent(value, countMax)
    });

    return [
      count(
        'payable-events',
        'operator.revenue.metric.payable.events',
        currency.payableEvents,
        'confirmation_number',
        'green'
      ),
      amount(
        'projected-events',
        'operator.revenue.metric.projected.events',
        currency.projectedEventMinor,
        'event_available',
        'green'
      ),
      count(
        'payable-assets',
        'operator.revenue.metric.payable.assets',
        currency.payableAssets,
        'inventory_2',
        'purple'
      ),
      amount(
        'projected-assets',
        'operator.revenue.metric.projected.assets',
        currency.projectedAssetMinor,
        'category',
        'blue'
      ),
      amount(
        'captured-payments',
        'operator.revenue.metric.captured.payments',
        currency.capturedPaymentMinor,
        'paid',
        'blue'
      ),
      amount(
        'refunded-payments',
        'operator.revenue.metric.refunded.payments',
        currency.refundedPaymentMinor,
        'currency_exchange',
        'red'
      ),
      amount(
        'net-payments',
        'operator.revenue.metric.net.payments',
        currency.netPaymentMinor,
        'account_balance_wallet',
        'gold'
      ),
      amount(
        'commission-basis',
        'operator.revenue.metric.commission.basis',
        currency.commissionBasisMinor,
        'calculate',
        'slate'
      ),
      amount(
        'estimated-commission',
        'operator.revenue.metric.estimated.commission',
        currency.estimatedCommissionMinor,
        'savings',
        'purple'
      ),
      count(
        'payments',
        'operator.revenue.metric.payment.count',
        currency.paymentCount,
        'receipt_long',
        'slate'
      ),
      count(
        'paying-users',
        'operator.revenue.metric.paying.users',
        currency.payingUsers,
        'group',
        'red'
      ),
      count(
        'event-buyers',
        'operator.revenue.metric.event.buyers',
        currency.eventBuyers,
        'local_activity',
        'green'
      ),
      count(
        'asset-borrowers',
        'operator.revenue.metric.asset.borrowers',
        currency.assetBorrowers,
        'assignment_returned',
        'gold'
      )
    ];
  }

  protected selectTimelinePoint(point: OperatorRevenueTimelinePointDto): void {
    this.selectedTimeline.set(point);
  }

  protected moveTimelineSelection(event: KeyboardEvent, points: readonly OperatorRevenueTimelinePointDto[]): void {
    if (!points.length || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    const current = this.cursor()?.index ?? 0;
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? points.length - 1
      : Math.max(0, Math.min(points.length - 1, current + (event.key === 'ArrowLeft' ? -1 : 1)));
    this.selectedTimeline.set(points[next]);
    event.preventDefault();
  }

  protected startTimelineDrag(
    event: PointerEvent,
    points: readonly OperatorRevenueTimelinePointDto[]
  ): void {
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

  protected moveTimelinePointer(
    event: PointerEvent,
    points: readonly OperatorRevenueTimelinePointDto[]
  ): void {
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

  private commissionRateLabel(value: number): string {
    return new Intl.NumberFormat(this.i18n.currentLanguage(), {
      style: 'percent',
      minimumFractionDigits: value % 100 === 0 ? 0 : 2,
      maximumFractionDigits: 2
    }).format(Math.max(0, Number(value) || 0) / 10_000);
  }

  private categoryPercent(
    category: OperatorRevenueAssetCategoryDto,
    currency: OperatorRevenueCurrencyDto
  ): number {
    return this.percent(category.projectedMinor, currency.projectedAssetMinor);
  }

  private itemLabel(category: OperatorRevenueAssetCategoryDto): string {
    return category.label?.trim() || category.labelKey.trim() || category.key.trim();
  }

  private formatNumber(value: number): string {
    return new Intl.NumberFormat(this.i18n.currentLanguage(), {
      maximumFractionDigits: 0
    }).format(Math.max(0, Math.trunc(Number(value) || 0)));
  }

  private percent(value: number, total: number): number {
    return this.clamp(
      Math.round(Math.max(0, Number(value) || 0) * 100 / Math.max(1, total)),
      0,
      100
    );
  }

  private clamp(value: number, min: number, max: number): number {
    return Math.max(min, Math.min(max, value));
  }
}
