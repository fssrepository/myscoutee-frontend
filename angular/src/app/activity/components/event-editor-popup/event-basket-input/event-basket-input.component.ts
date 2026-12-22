import { PricingBuilder } from '../../../../shared/core/base/builders/payments/pricing.builder';
import {
  UiDateUtils,
  AppMenuDispatcher,
  AppMenuOutletComponent,
  AppMenuComponent,
  type AppMenuItem,
  type AppMenuItemSelectEvent,
  type CardMenuConfig,
  TextCardComponent,
  type TextCardTone,
  I18nPipe
} from '@fssrepository/myscoutee-components';
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, EventEmitter, Input, OnChanges, Output, SimpleChanges } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';

import type { EventEditorCheckoutSurfaceTone } from '../../../../shared/ui/context/stores/event/event-editor-popup.store';

export interface EventBasketInputPricingSummaryRow {
  key: string;
  label: string;
  detail?: string | null;
  amount?: number | null;
  currency?: string | null;
  multiplier?: number | null;
}

export interface EventBasketInputItem {
  id: string;
  title: string;
  meta: string;
  detail?: string | null;
  amount: number;
  currency: string;
  quantity?: number | null;
  status?: string | null;
  pricingSummaryRows?: readonly EventBasketInputPricingSummaryRow[] | null;
}

export interface EventBasketInputItemMenuEvent {
  item: EventBasketInputItem;
  menuEvent: AppMenuItemSelectEvent<string, unknown>;
}

export interface EventBasketInputConfig {
  title?: string;
  subtitle?: string;
  readOnly?: boolean;
  showAdd?: boolean;
  showItemMenu?: boolean;
  showPricingSummary?: boolean;
  addIcon?: string;
  addAriaLabel?: string;
  emptyLabel?: string;
}

@Component({
  selector: 'app-event-basket-input',
  standalone: true,
  providers: [AppMenuDispatcher],
  imports: [
    AppMenuOutletComponent,
    CommonModule,
    MatIconModule,
    AppMenuComponent,
    TextCardComponent,
    I18nPipe
  ],
  templateUrl: './event-basket-input.component.html',
  styleUrl: './event-basket-input.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class EventBasketInputComponent implements OnChanges {
  @Input() config: EventBasketInputConfig = {};
  @Input() contextTitle = '';
  @Input() contextMeta = '';
  @Input() contextDetail = '';
  @Input() contextAmount: number | null = null;
  @Input() items: readonly EventBasketInputItem[] = [];
  @Input() pricingSummaryRows: readonly EventBasketInputPricingSummaryRow[] = [];
  @Input() totalAmount = 0;
  @Input() currency = 'USD';
  @Input() addDisabled = false;
  @Input() tone: EventEditorCheckoutSurfaceTone = 'neutral';

  @Output() readonly addSelect = new EventEmitter<Event>();
  @Output() readonly itemMenuSelect = new EventEmitter<EventBasketInputItemMenuEvent>();

  protected title = 'event.editor.basket.title';
  protected subtitle = 'event.editor.basket.selected.items.subtitle';
  protected emptyLabel = 'event.editor.basket.empty';
  protected addMenuItems: readonly AppMenuItem<string, unknown>[] = [];
  protected hasContext = false;
  protected contextMetaLabel = '';
  protected contextDetailLabel = '';
  protected contextAmountLabel = '';
  protected hasPricingSummary = false;
  protected summaryRows: (EventBasketInputPricingSummaryRow & { amountLabel: string })[] = [];
  protected totalLabel = '';

  private buildAddMenu(): readonly AppMenuItem<string, unknown>[] {
    return [{
      id: 'add',
      icon: this.config.addIcon ?? 'edit',
      ariaLabel: this.config.addAriaLabel ?? 'event.editor.basket.edit.aria',
      palette: 'amber',
      layout: 'action',
      disabled: this.addDisabled
    }];
  }

  protected onAddSelect(event: AppMenuItemSelectEvent<string, unknown>): void {
    event.sourceEvent.preventDefault();
    event.sourceEvent.stopPropagation();
    if (event.id !== 'add' || this.config.readOnly || this.addDisabled) {
      return;
    }
    this.addSelect.emit(event.sourceEvent);
  }

  protected rows: {
    item: EventBasketInputItem;
    tone: TextCardTone;
    menu: CardMenuConfig | null;
    subtitle: string;
    detail: string;
    meta: string;
    amountLabel: string;
  }[] = [];
  private readonly itemMenuItems: readonly AppMenuItem[] = [
    { id: 'view', label: 'view', icon: 'visibility', palette: 'teal', surface: 'tinted' },
    { id: 'remove', label: 'remove', icon: 'delete', palette: 'danger', surface: 'tinted' }
  ];

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['config']) {
      this.title = this.config.title ?? 'event.editor.basket.title';
      this.subtitle = this.config.subtitle ?? 'event.editor.basket.selected.items.subtitle';
      this.emptyLabel = this.config.emptyLabel ?? 'event.editor.basket.empty';
    }
    if (changes['config'] || changes['addDisabled']) this.addMenuItems = this.buildAddMenu();
    if (changes['contextTitle'] || changes['contextMeta'] || changes['contextDetail']) {
      this.hasContext = Boolean(this.contextTitle.trim() || this.contextMeta.trim() || this.contextDetail.trim());
      this.contextMetaLabel = UiDateUtils.normalizeDateTimeRangeText(this.contextMeta, '');
      this.contextDetailLabel = UiDateUtils.normalizeDateTimeRangeText(this.contextDetail, '');
    }
    if (changes['contextAmount'] || changes['currency']) {
      this.contextAmountLabel = Number.isFinite(this.contextAmount)
        ? PricingBuilder.formatMoney(Number(this.contextAmount), this.currency) : '';
    }
    if (changes['items'] || changes['pricingSummaryRows'] || changes['currency'] || changes['config']) {
      this.summaryRows = this.config.showPricingSummary
        ? this.visiblePricingSummaryRows().map(row => ({ ...row, amountLabel: this.pricingSummaryAmountLabel(row) }))
        : [];
    }
    this.hasPricingSummary = this.config.showPricingSummary === true
      && (this.summaryRows.length > 0 || this.items.length > 0 || Number(this.totalAmount) > 0);
    if (this.hasPricingSummary && (changes['totalAmount'] || changes['currency'] || !this.totalLabel)) {
      this.totalLabel = PricingBuilder.formatMoney(this.totalAmount, this.currency);
    } else if (!this.hasPricingSummary) {
      this.totalLabel = '';
    }
    if (!changes['config'] && !changes['items'] && !changes['currency']) return;
    const showMenu = !this.config.readOnly && this.config.showItemMenu !== false;
    const previous = new Map(this.rows.map(row => [row.item, row]));
    this.rows = this.items.map(item => {
      const existing = previous.get(item);
      if (existing && !!existing.menu === showMenu && !changes['currency']) return existing;
      const quantity = Math.max(1, Math.trunc(Number(item.quantity) || 1));
      const amount = (Number(item.amount) || 0) * quantity;
      const tone = item.status === 'pay' ? 'violet' : item.status === 'waiting' ? 'amber' : 'slot';
      return {
        item, tone,
        subtitle: this.itemSubtitle(item, quantity),
        detail: UiDateUtils.normalizeDateTimeRangeText(item.detail, ''),
        meta: UiDateUtils.normalizeDateTimeRangeText(item.meta, ''),
        amountLabel: amount > 0 ? PricingBuilder.formatMoney(amount, item.currency || this.currency) : 'included',
        menu: showMenu ? {
          items: this.itemMenuItems, trigger: { palette: tone === 'slot' ? 'blue' : tone }, context: item.id
        } : null
      };
    });
  }

  protected onItemMenuSelect(menuEvent: AppMenuItemSelectEvent<string, unknown>): void {
    if (this.config.readOnly || this.config.showItemMenu === false) {
      return;
    }
    const item = this.items.find(entry => entry.id === menuEvent.context);
    if (item) this.itemMenuSelect.emit({ item, menuEvent });
  }

  private itemSubtitle(item: EventBasketInputItem, quantity: number): string {
    const status = item.status === 'pay'
      ? 'paid'
      : item.status === 'waiting'
        ? 'waiting.list'
      : item.status === 'confirmed'
        ? 'confirmed'
        : '';
    if (!status) {
      return quantity > 1 ? `${quantity} items` : '';
    }
    return quantity > 1 ? `${status} · ${quantity} items` : status;
  }

  private visiblePricingSummaryRows(): EventBasketInputPricingSummaryRow[] {
    const rows = this.pricingSummaryRows.length > 0
      ? this.pricingSummaryRows
      : this.items.flatMap(item => item.pricingSummaryRows ?? []);
    return rows
      .map(row => ({
        key: `${row.key ?? row.label ?? ''}`.trim() || 'pricing',
        label: `${row.label ?? ''}`.trim() || 'Pricing',
        detail: `${row.detail ?? ''}`.trim() || null,
        amount: Number.isFinite(row.amount) ? Number(row.amount) : null,
        currency: `${row.currency ?? this.currency ?? 'USD'}`.trim() || 'USD',
        multiplier: Number.isFinite(row.multiplier) ? Math.max(1, Math.trunc(Number(row.multiplier))) : null
      }))
      .filter(row => row.label);
  }

  private pricingSummaryAmountLabel(row: EventBasketInputPricingSummaryRow): string {
    if (row.amount === null || row.amount === undefined) {
      return '';
    }
    const amount = Number(row.amount) || 0;
    const sign = amount < 0 ? '-' : amount > 0 && !`${row.key ?? ''}`.startsWith('base') ? '+' : '';
    return `${sign}${PricingBuilder.formatMoney(Math.abs(amount), row.currency || this.currency)}`;
  }
}
