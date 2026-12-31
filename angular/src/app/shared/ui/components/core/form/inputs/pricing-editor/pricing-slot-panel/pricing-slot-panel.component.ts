import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, OnChanges, Output, SimpleChanges, ChangeDetectionStrategy, ChangeDetectorRef } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';

import { PricingBuilder } from '../../../../../../../core/base/builders';
import type * as ContractTypes from '../../../../../../../core/contracts';
import { I18nPipe, AppMenuComponent, AppMenuTriggerComponent, type AppMenuItem, type AppMenuTrigger } from '@fssrepository/myscoutee-components';

interface PricingSlotMenuContext {
  select: () => void;
}

@Component({
  selector: 'app-pricing-slot-panel',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    AppMenuComponent,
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

  private static readonly slotTime = new Intl.DateTimeFormat('en-US', {
    month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'
  });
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

  private prepareRows(): void {
    const selected = new Set(this.workingOverrides.map(item => item.slotId?.trim() || ''));
    this.remaining = this.slotCatalog.filter(slot => !selected.has(slot.id));
    this.rows = this.workingOverrides.map((override, index) => this.slotRow(override, index, selected));
  }

  private slotRow(
    override: ContractTypes.PricingSlotOverride, index: number, selected: ReadonlySet<string>
  ) {
    const id = `pricing-slot-override-${override.id}`;
    const trigger: AppMenuTrigger = {
      id,
      label: override.label,
      icon: 'calendar_month',
      trailingIcon: 'expand_more',
      openTrailingIcon: 'expand_less',
      palette: 'blue',
      layout: 'field',
      disabled: this.readOnly
    };
    const context = {
      pricingItems: () => this.slotItems(id, index, override, selected)
    };
    return { override, id, trigger, context, window: this.windowLabel(override, 'pricing.slot.time.window.follows') };
  }

  private slotItems(
    id: string, index: number, override: ContractTypes.PricingSlotOverride, selected: ReadonlySet<string>
  ): AppMenuItem<string, PricingSlotMenuContext>[] {
    const items: AppMenuItem<string, PricingSlotMenuContext>[] = [];
    this.slotCatalog.forEach(slot => {
      if (slot.id !== override.slotId && selected.has(slot.id)) return;
      items.push({
        id: `${id}-${slot.id}`,
        label: slot.label,
        description: this.windowLabel(slot, 'pricing.slot.time.follows'),
        icon: 'event',
        kind: 'radio',
        palette: 'blue',
        surface: 'tinted',
        checked: slot.id === override.slotId,
        context: { select: () => {
          // A menu can outlive its row when another edit removes a slot.
          if (this.readOnly || this.workingOverrides[index] !== override) return;
          this.workingOverrides[index] = {
            ...override,
            ...PricingBuilder.slotOverrideFromReference(slot, override.price, this.currency)
          };
          this.emitOverrides();
        } }
      });
    });
    return items;
  }

  protected onPriceChange(index: number, value: number | string): void {
    if (this.readOnly || index < 0 || index >= this.workingOverrides.length) {
      return;
    }
    // Rows reference the panel's private draft. Changing a price keeps the
    // slot selection and all other menu triggers intact.
    const override = this.workingOverrides[index];
    override.currency = this.currency;
    override.price = PricingBuilder.parsePriceInput(value);
    this.publishOverrides();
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
      slotOverrides: [...overrides]
    }, this.slotCatalog);
    this.workingOverrides = normalized.slotOverrides;
    this.prepareRows();
  }

  private emitOverrides(): void {
    this.syncWorkingOverrides(this.workingOverrides);
    this.publishOverrides();
  }

  private publishOverrides(): void {
    this.overridesChange.emit(this.workingOverrides.map(item => ({ ...item })));
    this.cdr.markForCheck();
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
    return PricingSlotPanelComponent.slotTime.format(parsed);
  }
}
