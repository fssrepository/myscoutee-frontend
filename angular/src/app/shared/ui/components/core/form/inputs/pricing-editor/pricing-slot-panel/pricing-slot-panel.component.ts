import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, OnChanges, Output, SimpleChanges, ChangeDetectionStrategy, ChangeDetectorRef } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';

import { PricingBuilder } from '../../../../../../../core/base/builders';
import type * as ContractTypes from '../../../../../../../core/contracts';
import { I18nPipe, AppMenuTriggerComponent, type AppMenuItem, type AppMenuTrigger } from '@fssrepository/myscoutee-components';

interface PricingSlotMenuContext {
  select: () => void;
}

@Component({
  selector: 'app-pricing-slot-panel',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    AppMenuTriggerComponent,
    MatIconModule,
    I18nPipe,
  ],
  templateUrl: './pricing-slot-panel.component.html',
  styleUrl: './pricing-slot-panel.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class PricingSlotPanelComponent implements OnChanges {
  @Input() enabled = false;
  @Output() readonly enabledChange = new EventEmitter<boolean>();

  @Input() overrides: readonly ContractTypes.PricingSlotOverride[] = [];
  @Output() readonly overridesChange = new EventEmitter<ContractTypes.PricingSlotOverride[]>();

  @Input() slotCatalog: readonly ContractTypes.PricingSlotReference[] = [];
  @Input() currency = 'USD';
  @Input() readOnly = false;
  @Input() title = 'pricing.slot.customize.title';
  @Input() description = 'pricing.slot.customize.subtitle';

  private workingOverrides: ContractTypes.PricingSlotOverride[] = [];
  protected rows: ReturnType<PricingSlotPanelComponent['slotRow']>[] = [];
  protected remaining: ContractTypes.PricingSlotReference[] = [];

  constructor(private readonly cdr: ChangeDetectorRef) {}

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['overrides'] || changes['slotCatalog'] || changes['currency']) {
      this.syncWorkingOverrides();
    } else if (changes['readOnly']) {
      this.prepareRows();
    }
  }

  protected toggleEnabled(): void {
    if (this.readOnly) {
      return;
    }
    const nextValue = !this.enabled;
    this.enabled = nextValue;
    this.enabledChange.emit(nextValue);
    if (nextValue && this.workingOverrides.length === 0) {
      this.addOverride();
    }
  }

  protected addOverride(): void {
    if (this.readOnly) {
      return;
    }
    const availableSlot = this.remaining[0] ?? null;
    if (!availableSlot) {
      return;
    }
    this.workingOverrides = [
      ...this.workingOverrides,
      PricingBuilder.slotOverrideFromReference(availableSlot, null, this.currency)
    ];
    this.emitOverrides();
  }

  protected removeOverride(index: number): void {
    if (this.readOnly || index < 0 || index >= this.workingOverrides.length) {
      return;
    }
    this.workingOverrides = this.workingOverrides.filter((_, itemIndex) => itemIndex !== index);
    this.emitOverrides();
  }

  protected onSlotIdChange(index: number, slotId: string | null | undefined): void {
    if (this.readOnly) {
      return;
    }
    const normalizedSlotId = `${slotId ?? ''}`.trim();
    const slot = this.slotCatalog.find(item => item.id === normalizedSlotId) ?? null;
    if (!slot || index < 0 || index >= this.workingOverrides.length) {
      return;
    }
    this.workingOverrides = this.workingOverrides.map((override, itemIndex) => itemIndex === index
      ? {
          ...override,
          id: `slot-override-${slot.id}`,
          slotId: slot.id,
          label: slot.label,
          startAt: slot.startAt ?? null,
          endAt: slot.endAt ?? null,
          currency: this.currency
        }
      : override);
    this.emitOverrides();
  }

  private prepareRows(): void {
    const selected = new Set(this.workingOverrides.map(item => item.slotId?.trim() || ''));
    this.remaining = this.slotCatalog.filter(slot => !selected.has(slot.id));
    const descriptions = new Map(this.slotCatalog.map(slot => [slot.id, this.windowLabel(slot, 'pricing.slot.time.follows')]));
    this.rows = this.workingOverrides.map((override, index) => this.slotRow(override, index, selected, descriptions));
  }

  private slotRow(
    override: ContractTypes.PricingSlotOverride, index: number,
    selected: ReadonlySet<string>, descriptions: ReadonlyMap<string, string>
  ) {
    const id = `pricing-slot-override-${override.id}`;
    const trigger: AppMenuTrigger = {
      id,
      label: override.label || 'pricing.slot.select',
      icon: 'calendar_month',
      trailingIcon: 'expand_more',
      openTrailingIcon: 'expand_less',
      palette: 'blue',
      layout: 'field',
      disabled: this.readOnly
    };
    const items: AppMenuItem<string, PricingSlotMenuContext>[] = [];
    for (const slot of this.slotCatalog) {
      if (slot.id !== override.slotId && selected.has(slot.id)) continue;
      items.push({
        id: `${id}-${slot.id}`,
        label: slot.label,
        description: descriptions.get(slot.id),
        icon: 'event',
        kind: 'radio',
        palette: 'blue',
        surface: 'tinted',
        checked: slot.id === override.slotId,
        context: { select: () => this.onSlotIdChange(index, slot.id) }
      });
    }
    return { override, id, trigger, items, window: this.windowLabel(override, 'pricing.slot.time.window.follows') };
  }

  protected onPriceChange(index: number, value: number | string): void {
    if (this.readOnly || index < 0 || index >= this.workingOverrides.length) {
      return;
    }
    this.workingOverrides = this.workingOverrides.map((override, itemIndex) => itemIndex === index
      ? {
          ...override,
          currency: this.currency,
          price: this.parseNullableMoney(value)
        }
      : override);
    this.emitOverrides();
  }

  private windowLabel(slot: Pick<ContractTypes.PricingSlotReference, 'startAt' | 'endAt'>, fallback: string): string {
    const start = this.formatDateTime(slot.startAt);
    const end = this.formatDateTime(slot.endAt);
    if (!start && !end) {
      return fallback;
    }
    if (!start) {
      return `Ends ${end}`;
    }
    if (!end) {
      return `Starts ${start}`;
    }
    return `${start} - ${end}`;
  }

  private syncWorkingOverrides(overrides = this.overrides): void {
    const normalized = PricingBuilder.syncSlotOverrides({
      ...PricingBuilder.createDefaultPricingConfig('event'),
      currency: this.currency,
      slotOverrides: (overrides ?? []).map(item => ({ ...item }))
    }, this.slotCatalog);
    this.workingOverrides = normalized.slotOverrides.map(item => ({ ...item }));
    this.prepareRows();
  }

  private emitOverrides(): void {
    this.syncWorkingOverrides(this.workingOverrides);
    this.overridesChange.emit(this.workingOverrides.map(item => ({ ...item })));
    this.cdr.markForCheck();
  }

  private parseNullableMoney(value: number | string): number | null {
    if (value === '' || value === null || value === undefined) {
      return null;
    }
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) {
      return null;
    }
    return Math.max(0, Math.round(parsed * 100) / 100);
  }

  private formatDateTime(value: string | null | undefined): string {
    const raw = `${value ?? ''}`.trim();
    if (!raw) {
      return '';
    }
    const parsed = new Date(raw);
    if (Number.isNaN(parsed.getTime())) {
      return raw;
    }
    return parsed.toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit'
    });
  }
}
