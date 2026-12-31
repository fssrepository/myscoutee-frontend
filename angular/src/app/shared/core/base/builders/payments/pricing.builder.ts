import { clonePricingConfig } from '../../../contracts/payments/pricing.interface';
import type { EventCheckoutBasket, EventCheckoutBasketItem, EventCheckoutPricingSummaryRow } from '../../../contracts/common/activity.interface';
import { UiDateUtils } from '@fssrepository/myscoutee-components';
import type * as ContractTypes from '../../../contracts';

import type * as AppConstants from '../../../common/workspace-constants';

export interface AssetBorrowPricingPreview {
  amount: number;
  currency: string;
  rows: readonly AssetBorrowPricingSummaryRow[];
}

export interface AssetBorrowPricingSummaryRow {
  key: string;
  label: string;
  detail?: string | null;
  amount: number;
  currency: string;
  multiplier?: number | null;
}

export interface AssetBorrowPricingOptions {
  pricing: ContractTypes.PricingConfig | null | undefined;
  totalQuantity: number;
  requestedQuantity: number;
  startAtIso: string;
  endAtIso: string;
  requests?: readonly ContractTypes.AssetMemberRequestDTO[];
  excludeRequestId?: string | null;
}

type SlotCatalog = ReadonlyMap<string, ContractTypes.PricingSlotReference>;

export class PricingBuilder {
  static selectedOptionsInOrder<T>(
    options: ReadonlyMap<string, { option: T; order: number }>,
    ids: ReadonlySet<string> | undefined
  ): T[] {
    if (!ids?.size) return [];
    const selected: Array<{ option: T; order: number }> = [];
    ids.forEach(id => {
      const match = options.get(id);
      if (match) selected.push(match);
    });
    return selected.sort((a, b) => a.order - b.order).map(entry => entry.option);
  }


  static checkoutSummary(
    items: readonly Pick<EventCheckoutBasketItem,
      'id' | 'kind' | 'label' | 'detail' | 'amount' | 'currency' | 'quantity' | 'expiresAtIso' | 'pricingSummaryRows'>[],
    fallbackCurrency: string | null | undefined,
    keySeparator: ':' | '::'
  ): Required<Pick<EventCheckoutBasket, 'lineItems' | 'totalAmount' | 'currency' | 'expiresAtIso' | 'pricingSummaryRows'>> {
    let currency = '';
    let total = 0;
    let expiresAtIso: string | null = null;
    const lineItems = items.map(item => {
      const amount = this.roundMoney((Number(item.amount) || 0) * Math.max(1, Math.trunc(Number(item.quantity) || 1)));
      total += amount;
      currency ||= item.currency;
      expiresAtIso ||= item.expiresAtIso || null;
      return { id: item.id, kind: item.kind, label: item.label, detail: item.detail, amount, currency: item.currency };
    });
    currency ||= fallbackCurrency ?? 'USD';

    // Legacy picker and review payloads use different summary key separators.
    const grouped = new Map<string, EventCheckoutPricingSummaryRow>();
    items.forEach(item => item.pricingSummaryRows?.forEach(row => {
      const label = row.label?.trim();
      if (!label) return;
      const detail = row.detail?.trim() ?? '';
      const amount = Number.isFinite(row.amount) ? Number(row.amount) : null;
      const rowCurrency = (row.currency ?? currency).trim() || 'USD';
      const key = [row.key || label, detail, amount ?? 'none', rowCurrency].join(keySeparator);
      this.appendPricingSummaryRow(grouped, row, key, label, detail, amount, rowCurrency);
    }));
    return { lineItems, totalAmount: this.roundMoney(total), currency, expiresAtIso, pricingSummaryRows: [...grouped.values()] };
  }

  static appendPricingSummaryRow(grouped: Map<string, EventCheckoutPricingSummaryRow>, row: EventCheckoutPricingSummaryRow, key: string, label: string, detail: string, amount: number | null, currency: string): void {
    const multiplier = Math.max(1, Math.trunc(Number(row.multiplier) || 1));
    const existing = grouped.get(key);
    if (existing) {
      const nextMultiplier = Math.max(1, Math.trunc(Number(existing.multiplier) || 1)) + multiplier;
      grouped.set(key, {
        ...existing,
        multiplier: nextMultiplier,
        amount: existing.amount !== null && amount !== null
          ? Math.round((Number(existing.amount) + (amount * multiplier)) * 100) / 100
          : existing.amount ?? amount
      });
      return;
    }
    grouped.set(key, {
      key,
      label,
      detail: detail || null,
      amount: amount === null ? null : Math.round(amount * multiplier * 100) / 100,
      currency,
      multiplier
    });
  }

  private static readonly moneyAmount = new Intl.NumberFormat(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });

  static formatMoney(amount: number, currency: string | null | undefined, sign: '' | '+' | '−' = ''): string {
    const code = this.normalizeCurrency(currency);
    const numeric = Number(amount) || 0;
    const value = sign + this.moneyAmount.format(sign ? Math.abs(numeric) : numeric);
    return code ? `${code} ${value}` : value;
  }

  static createDefaultPricingConfig(
    context: 'event' | 'asset' | 'subevent' = 'event'
  ): ContractTypes.PricingConfig {
    return {
      enabled: false,
      mode: 'fixed',
      basePrice: 0,
      currency: 'USD',
      taxMode: 'excluded',
      chargeType: 'per_attendee',
      quantityRulesEnabled: false,
      quantityRules: [],
      minPrice: null,
      maxPrice: null,
      rounding: 'none',
      demandRulesEnabled: false,
      demandRules: [],
      timeRulesEnabled: false,
      timeRules: [],
      cancellationPolicy: {
        enabled: false,
        rules: []
      },
      slotPricingEnabled: false,
      slotOverrides: [],
      audience: {
        enabled: false,
        memberPrice: null,
        vipPrice: null,
        inviteOnlyDiscountPercent: null,
        promoCodes: [],
        soldOutLabel: 'Show "Sold Out"'
      }
    };
  }

  static clonePricingConfig(
    pricing: ContractTypes.PricingConfig | null | undefined
  ): ContractTypes.PricingConfig {
    return clonePricingConfig(pricing ?? this.createDefaultPricingConfig());
  }

  static normalizePricingConfig(
    value: unknown,
    options: {
      context?: 'event' | 'asset' | 'subevent';
      slotCatalog?: readonly ContractTypes.PricingSlotReference[];
      allowSlotFeatures?: boolean;
      allowedChargeTypes?: readonly AppConstants.PricingChargeType[];
      preserveEmptyPromoCodes?: boolean;
      preservePriceBounds?: boolean;
      onPricedSlot?: (slot: ContractTypes.PricingSlotOverride) => void;
    } = {}
  ): ContractTypes.PricingConfig {
    const context = options.context ?? 'event';
    const allowSlotFeatures = options.allowSlotFeatures ?? context === 'event';
    const catalogById = this.indexSlots(allowSlotFeatures ? options.slotCatalog : undefined);
    const fallback = this.createDefaultPricingConfig(context);
    const source = (typeof value === 'object' && value !== null)
      ? value as Record<string, unknown>
      : {};
    const audienceSource = (typeof source['audience'] === 'object' && source['audience'] !== null)
      ? source['audience'] as Record<string, unknown>
      : {};

    const normalized: ContractTypes.PricingConfig = {
      enabled: this.normalizeBoolean(
        source['enabled'],
        this.hasMeaningfulPricingContent(source)
      ),
      mode: this.normalizeMode(source['mode']),
      basePrice: this.normalizeMoney(source['basePrice'] ?? source['amount']) ?? fallback.basePrice,
      currency: this.normalizeCurrency(source['currency']) || fallback.currency,
      taxMode: this.normalizeTaxMode(source['taxMode']) ?? fallback.taxMode,
      chargeType: this.normalizeChargeType(source['chargeType']) ?? fallback.chargeType,
      quantityRulesEnabled: this.normalizeBoolean(
        source['quantityRulesEnabled'],
        Array.isArray(source['quantityRules']) && source['quantityRules'].length > 0
      ),
      quantityRules: this.normalizeQuantityRules(source['quantityRules']),
      minPrice: this.normalizeMoney(source['minPrice']),
      maxPrice: this.normalizeMoney(source['maxPrice']),
      rounding: this.normalizeRounding(source['rounding']) ?? fallback.rounding,
      demandRulesEnabled: this.normalizeBoolean(
        source['demandRulesEnabled'],
        Array.isArray(source['demandRules']) && source['demandRules'].length > 0
      ),
      demandRules: this.normalizeDemandRules(source['demandRules'], catalogById),
      timeRulesEnabled: this.normalizeBoolean(
        source['timeRulesEnabled'],
        Array.isArray(source['timeRules']) && source['timeRules'].length > 0
      ),
      timeRules: this.normalizeTimeRules(source['timeRules'], catalogById),
      cancellationPolicy: this.normalizeCancellationPolicy(source['cancellationPolicy']),
      slotPricingEnabled: this.normalizeBoolean(
        source['slotPricingEnabled'],
        Array.isArray(source['slotOverrides']) && source['slotOverrides'].length > 0
      ),
      slotOverrides: this.normalizeSlotOverrides(source['slotOverrides']),
      audience: {
        enabled: this.normalizeBoolean(
          audienceSource['enabled'],
          Array.isArray(audienceSource['promoCodes']) && audienceSource['promoCodes'].length > 0
        ),
        memberPrice: this.normalizeMoney(audienceSource['memberPrice']),
        vipPrice: this.normalizeMoney(audienceSource['vipPrice']),
        inviteOnlyDiscountPercent: this.normalizePercent(audienceSource['inviteOnlyDiscountPercent']),
        promoCodes: this.normalizePromoCodes(
          audienceSource['promoCodes'],
          options.preserveEmptyPromoCodes === true
        ),
        soldOutLabel: this.normalizeText(audienceSource['soldOutLabel']) || fallback.audience.soldOutLabel
      }
    };

    const allowedChargeTypes = this.allowedChargeTypesForContext(
      context,
      allowSlotFeatures,
      options.allowedChargeTypes
    );
    normalized.chargeType = allowedChargeTypes.includes(normalized.chargeType)
      ? normalized.chargeType
      : allowedChargeTypes[0] ?? fallback.chargeType;

    if (!catalogById.size) {
      normalized.slotPricingEnabled = false;
      normalized.slotOverrides = [];
    }

    if (!options.preservePriceBounds
        && normalized.maxPrice !== null && normalized.minPrice !== null && normalized.maxPrice < normalized.minPrice) {
      normalized.maxPrice = normalized.minPrice;
    }

    return this.applySlotOverrides(normalized, catalogById, options.onPricedSlot);
  }

  static compactPricingConfig(
    pricing: ContractTypes.PricingConfig | null | undefined,
    options: {
      context?: 'event' | 'asset' | 'subevent';
      slotCatalog?: readonly ContractTypes.PricingSlotReference[];
      allowSlotFeatures?: boolean;
      allowedChargeTypes?: readonly AppConstants.PricingChargeType[];
      onPricedSlot?: (slot: ContractTypes.PricingSlotOverride) => void;
    } = {}
  ): ContractTypes.PricingConfig {
    return this.normalizePricingConfig(pricing, {
      ...options,
      preserveEmptyPromoCodes: false
    });
  }

  static syncSlotOverrides(
    pricing: ContractTypes.PricingConfig | null | undefined,
    slotCatalog: readonly ContractTypes.PricingSlotReference[] = []
  ): ContractTypes.PricingConfig {
    return this.applySlotOverrides(this.clonePricingConfig(pricing), this.indexSlots(slotCatalog));
  }

  private static indexSlots(slots?: readonly ContractTypes.PricingSlotReference[]) {
    const byId = new Map<string, ContractTypes.PricingSlotReference>();
    slots?.forEach(slot => {
      const id = this.normalizeText(slot.id);
      if (id) byId.set(id, slot);
    });
    return byId;
  }

  private static applySlotOverrides(
    next: ContractTypes.PricingConfig,
    catalogById: SlotCatalog,
    onPricedSlot?: (slot: ContractTypes.PricingSlotOverride) => void
  ): ContractTypes.PricingConfig {
    const seen = new Set<string>();
    next.slotOverrides = next.slotOverrides.reduce<ContractTypes.PricingSlotOverride[]>((overrides, item, index) => {
      const id = this.normalizeText(item.id) || `slot-override-${index + 1}`;
      if (seen.has(id)) return overrides;
      seen.add(id);
      const slotId = this.normalizeText(item.slotId);
      const linked = slotId ? catalogById.get(slotId) ?? null : null;
      const label = linked?.label?.trim() || this.normalizeText(item.label) || `Slot ${index + 1}`;
      const slot = {
        ...item,
        id,
        slotId: slotId || null,
        label,
        startAt: linked?.startAt ?? item.startAt ?? null,
        endAt: linked?.endAt ?? item.endAt ?? null,
        currency: this.normalizeCurrency(item.currency) || next.currency,
        price: this.normalizeMoney(item.price)
      };
      overrides.push(slot);
      if (next.slotPricingEnabled && slot.price !== null) onPricedSlot?.(slot);
      return overrides;
    }, []);

    return next;
  }

  static assetPaymentRows(
    audit: ContractTypes.EventCheckoutPaymentAudit | null,
    fallback: AssetBorrowPricingSummaryRow,
    lineKeyPrefix: string
  ): EventCheckoutPricingSummaryRow[] {
    if (audit?.pricingSummaryRows?.length) {
      return audit.pricingSummaryRows.map(row => ({ ...row }));
    }
    if (!audit?.lineItems?.length) return [fallback];
    return audit.lineItems.map((line, index) => ({
      key: `${lineKeyPrefix}-${line.id || index}`,
      label: line.label,
      detail: line.detail || fallback.detail,
      amount: Number(line.amount) || 0,
      currency: line.currency?.trim() || fallback.currency,
      multiplier: null
    }));
  }

  static resolveAssetBorrowPricing(options: AssetBorrowPricingOptions): AssetBorrowPricingPreview {
    const normalized = this.compactPricingConfig(options.pricing, {
      context: 'asset',
      allowSlotFeatures: false
    });
    const currency = normalized.currency;
    if (!normalized.enabled) {
      return {
        amount: 0,
        currency,
        rows: []
      };
    }

    const requestedQuantity = Math.max(1, Math.trunc(Number(options.requestedQuantity) || 1));
    const billableDays = this.resolveAssetBorrowBillableDays(options.startAtIso, options.endAtIso);
    const rows: AssetBorrowPricingSummaryRow[] = [{
      key: 'base',
      label: 'pricing.asset.daily.rate',
      detail: null,
      amount: normalized.basePrice,
      currency,
      multiplier: 1
    }];

    let nextPrice = normalized.basePrice;
    if (normalized.quantityRulesEnabled) {
      for (const rule of normalized.quantityRules) {
        if (requestedQuantity < rule.minQuantity) {
          continue;
        }
        const previousPrice = nextPrice;
        nextPrice = this.applyPricingAction(nextPrice, rule.action);
        rows.push({
          key: `quantity-rule:${rule.id}`,
          label: 'pricing.quantity.adjustment',
          detail: `${rule.minQuantity}+ · ${this.describePricingAction(rule.action)}`,
          amount: this.roundMoney(nextPrice - previousPrice),
          currency,
          multiplier: 1
        });
      }
    }
    if ((normalized.mode === 'demand-based' || normalized.mode === 'hybrid')
      && normalized.demandRulesEnabled && normalized.demandRules.length) {
      const totalQuantity = Math.max(1, Math.trunc(Number(options.totalQuantity) || 1));
      const available = this.availableAssetQuantity(
        totalQuantity, options.requests, options.startAtIso, options.endAtIso,
        { excludeRequestId: options.excludeRequestId }
      );
      const capacityFilledPercent = Math.round(
        (Math.min(totalQuantity, totalQuantity - available + requestedQuantity) / totalQuantity) * 100
      );
      for (const rule of normalized.demandRules) {
        if (this.matchesPricingDemandRule(rule, capacityFilledPercent)) {
          const previousPrice = nextPrice;
          nextPrice = this.applyPricingAction(nextPrice, rule.action);
          rows.push({
            key: `demand:${rule.id}`,
            label: 'pricing.demand.adjustment',
            detail: `${capacityFilledPercent}% · ${this.describePricingAction(rule.action)}`,
            amount: this.roundMoney(nextPrice - previousPrice),
            currency,
            multiplier: 1
          });
        }
      }
    }
    if ((normalized.mode === 'time-based' || normalized.mode === 'hybrid') && normalized.timeRulesEnabled) {
      const hoursUntilStart = this.resolveHoursUntilStart(options.startAtIso);
      for (const rule of normalized.timeRules) {
        if (this.matchesPricingTimeRule(rule, hoursUntilStart, options.startAtIso)) {
          const previousPrice = nextPrice;
          nextPrice = this.applyPricingAction(nextPrice, rule.action);
          rows.push({
            key: `time:${rule.id}`,
            label: 'pricing.time.adjustment',
            detail: `${this.describePricingTimeCondition(rule)} · ${this.describePricingAction(rule.action)}`,
            amount: this.roundMoney(nextPrice - previousPrice),
            currency,
            multiplier: 1
          });
        }
      }
    }

    if (normalized.minPrice !== null) {
      const previousPrice = nextPrice;
      nextPrice = Math.max(normalized.minPrice, nextPrice);
      if (nextPrice !== previousPrice) {
        rows.push({
          key: 'min-price',
          label: 'pricing.minimum',
          detail: null,
          amount: this.roundMoney(nextPrice - previousPrice),
          currency,
          multiplier: 1
        });
      }
    }
    if (normalized.maxPrice !== null) {
      const previousPrice = nextPrice;
      nextPrice = Math.min(normalized.maxPrice, nextPrice);
      if (nextPrice !== previousPrice) {
        rows.push({
          key: 'max-price',
          label: 'pricing.maximum',
          detail: null,
          amount: this.roundMoney(nextPrice - previousPrice),
          currency,
          multiplier: 1
        });
      }
    }

    const roundedUnitPrice = this.applyPricingRounding(nextPrice, normalized.rounding);
    if (roundedUnitPrice !== nextPrice) {
      rows.push({
        key: 'rounding',
        label: 'pricing.rounding',
        detail: null,
        amount: this.roundMoney(roundedUnitPrice - nextPrice),
        currency,
        multiplier: 1
      });
    }
    const durationPrice = this.roundMoney(roundedUnitPrice * billableDays);
    if (billableDays > 1) {
      rows.push({
        key: 'duration',
        label: 'pricing.asset.billed.duration',
        detail: null,
        amount: this.roundMoney(roundedUnitPrice * (billableDays - 1)),
        currency,
        multiplier: billableDays
      });
    }
    const quantityMultiplier = normalized.chargeType === 'per_attendee'
      ? requestedQuantity
      : 1;
    if (quantityMultiplier > 1) {
      rows.push({
        key: 'quantity',
        label: 'pricing.asset.items',
        detail: null,
        amount: this.roundMoney(durationPrice * (quantityMultiplier - 1)),
        currency,
        multiplier: quantityMultiplier
      });
    }
    return {
      amount: this.roundMoney(durationPrice * quantityMultiplier),
      currency,
      rows
    };
  }

  static prepareEventPricing(
    pricing: ContractTypes.PricingConfig | null | undefined,
    slotCatalog: readonly ContractTypes.PricingSlotReference[]
  ) {
    const pricesBySlot = new Map<string, number>();
    const normalized = this.compactPricingConfig(pricing, {
      context: 'event', slotCatalog, allowSlotFeatures: slotCatalog.length > 0,
      onPricedSlot: slot => {
        if (slot.slotId && !pricesBySlot.has(slot.slotId)) pricesBySlot.set(slot.slotId, slot.price!);
      }
    });
    const scoped = <T extends ContractTypes.PricingDemandRule | ContractTypes.PricingTimeRule>(rule: T) => ({
      rule, slots: rule.appliesTo === 'selected_slots' ? new Set(rule.slotIds) : null
    });
    const demand = normalized.demandRulesEnabled && (normalized.mode === 'demand-based' || normalized.mode === 'hybrid')
      ? normalized.demandRules.map(scoped) : [];
    const time = normalized.timeRulesEnabled && (normalized.mode === 'time-based' || normalized.mode === 'hybrid')
      ? normalized.timeRules.map(scoped) : [];
    return { normalized, pricesBySlot, demand, time };
  }

  // Slot preview and checkout share the price before audience discounts, bounds and rounding.
  static eventSlotPrice(
    prepared: ReturnType<typeof PricingBuilder.prepareEventPricing>,
    template: string | null,
    startAtIso: string,
    occupancy: { capacityTotal: number; acceptedMembers: number },
    vipAudience = false
  ) {
    const { normalized, pricesBySlot, demand, time } = prepared;
    const currency = normalized.currency;
    const rows: EventCheckoutPricingSummaryRow[] = [];
    if (!normalized.enabled) return { amount: 0, currency, rows };
    const vipPrice = vipAudience ? normalized.audience.vipPrice : null;
    const pricedSlot = normalized.slotPricingEnabled && template;
    let amount = vipPrice ?? (pricedSlot ? pricesBySlot.get(pricedSlot) ?? normalized.basePrice : normalized.basePrice);
    rows.push({
      key: pricedSlot ? `base:${pricedSlot}` : 'base',
      label: vipPrice !== null ? 'VIP price' : pricedSlot ? 'Slot base price' : 'Base price',
      detail: null, amount, currency, multiplier: 1
    });
    if (vipAudience) return { amount, currency, rows };
    const apply = (kind: 'demand' | 'time', rule: ContractTypes.PricingDemandRule | ContractTypes.PricingTimeRule) => {
      const previous = amount;
      amount = this.applyPricingAction(amount, rule.action);
      rows.push({
        key: `${kind}:${rule.id}`, label: kind === 'demand' ? 'Demand pricing' : 'Time pricing',
        detail: this.describeCheckoutAction(rule.action), amount: this.roundMoney(amount - previous), currency, multiplier: 1
      });
    };
    if (demand.length) {
      const capacity = Math.trunc(occupancy.capacityTotal);
      const filled = capacity > 0 ? Math.round(Math.max(0, Math.trunc(occupancy.acceptedMembers)) / capacity * 100) : 0;
      demand.forEach(({ rule, slots }) => {
        if ((!slots || slots.has(template ?? '')) && this.matchesPricingDemandRule(rule, filled)) apply('demand', rule);
      });
    }
    if (time.length) {
      const hours = this.resolveHoursUntilStart(startAtIso);
      time.forEach(({ rule, slots }) => {
        if ((!slots || slots.has(template ?? '')) && this.matchesPricingTimeRule(rule, hours, startAtIso)) apply('time', rule);
      });
    }
    return { amount, currency, rows };
  }

  static describeCheckoutAction(action: ContractTypes.PricingAction): string {
    return action.kind === 'set_exact_price' ? `Set to ${action.value}` : this.describePricingAction(action);
  }

  private static matchesPricingDemandRule(
    rule: ContractTypes.PricingDemandRule,
    capacityFilledPercent: number
  ): boolean {
    if (rule.operator === 'lte') {
      return capacityFilledPercent <= rule.capacityFilledPercent;
    }
    return capacityFilledPercent >= rule.capacityFilledPercent;
  }

  private static matchesPricingTimeRule(
    rule: ContractTypes.PricingTimeRule,
    hoursUntilStart: number,
    comparisonIso: string
  ): boolean {
    if (rule.trigger === 'specific_date') {
      const start = `${rule.specificDateStart ?? ''}`.trim();
      const end = `${rule.specificDateEnd ?? ''}`.trim();
      if (!start || !end || !comparisonIso) {
        return false;
      }
      const comparisonDate = comparisonIso.slice(0, 10);
      return comparisonDate >= start && comparisonDate <= end;
    }
    if (rule.trigger === 'hours_before_start') {
      return hoursUntilStart <= Math.max(0, Number(rule.offsetValue) || 0);
    }
    const dayWindowHours = Math.max(0, Number(rule.offsetValue) || 0) * 24;
    return hoursUntilStart <= dayWindowHours;
  }

  static applyPricingAction(currentPrice: number, action: ContractTypes.PricingAction): number {
    const value = Number(action.value) || 0;
    if (action.kind === 'set_exact_price') {
      return Math.max(0, value);
    }
    if (action.kind === 'increase_amount') {
      return Math.max(0, currentPrice + value);
    }
    if (action.kind === 'decrease_amount') {
      return Math.max(0, currentPrice - value);
    }
    const percent = value / 100;
    if (action.kind === 'decrease_percent') {
      return Math.max(0, currentPrice * (1 - percent));
    }
    return Math.max(0, currentPrice * (1 + percent));
  }

  private static describePricingAction(action: ContractTypes.PricingAction): string {
    const value = Math.max(0, Number(action.value) || 0);
    switch (action.kind) {
      case 'set_exact_price':
        return `= ${value}`;
      case 'increase_amount':
        return `+${value}`;
      case 'decrease_amount':
        return `-${value}`;
      case 'decrease_percent':
        return `-${value}%`;
      default:
        return `+${value}%`;
    }
  }

  private static describePricingTimeCondition(rule: ContractTypes.PricingTimeRule): string {
    if (rule.trigger === 'specific_date') {
      // A specific date matches only when both normalized endpoints are present.
      return `${rule.specificDateStart} – ${rule.specificDateEnd}`;
    }
    const value = Math.max(0, Number(rule.offsetValue) || 0);
    return rule.trigger === 'hours_before_start' ? `≤ ${value}h` : `≤ ${value}d`;
  }

  static roundMoney(value: number): number {
    return Math.round(value * 100) / 100;
  }

  static applyPricingRounding(price: number, rounding: AppConstants.PricingRoundingMode): number {
    if (rounding === 'whole') {
      return Math.round(price);
    }
    if (rounding === 'half') {
      return Math.round(price * 2) / 2;
    }
    return Math.round(price * 100) / 100;
  }

  private static resolveHoursUntilStart(startAtIso: string): number {
    const start = UiDateUtils.isoLocalDateTimeToDate(startAtIso);
    if (!start) {
      return 0;
    }
    return Math.max(0, Math.round((start.getTime() - Date.now()) / (60 * 60 * 1000)));
  }

  private static resolveAssetBorrowBillableDays(startAtIso: string, endAtIso: string): number {
    const start = UiDateUtils.isoLocalDateTimeToDate(startAtIso);
    const end = UiDateUtils.isoLocalDateTimeToDate(endAtIso);
    if (!start || !end || end.getTime() <= start.getTime()) {
      return 1;
    }
    return Math.max(
      1,
      Math.ceil((end.getTime() - start.getTime()) / (24 * 60 * 60 * 1000))
    );
  }

  static availableAssetQuantity<T extends ContractTypes.AssetMemberRequestDTO>(
    total: number,
    requests: readonly T[] | undefined,
    startAtIso: string,
    endAtIso: string,
    options: {
      excludeRequestId?: string | null;
      allowUnspecifiedWindow?: boolean;
      include?: (request: T) => boolean;
    } = {}
  ): number {
    if (total <= 0 || !requests?.length) return Math.max(0, total);
    const excluded = options.excludeRequestId?.trim();
    const windowStart = this.parseLocalDateMs(startAtIso);
    const windowEnd = this.parseLocalDateMs(endAtIso);
    let targetWindow: string | undefined;
    const overlaps = (booking: T['booking']) => {
      const start = this.parseLocalDateMs(booking?.startAtIso);
      const end = this.parseLocalDateMs(booking?.endAtIso);
      if (start !== null && end !== null && windowStart !== null && windowEnd !== null) {
        return start < windowEnd && windowStart < end;
      }
      const requestWindow = [booking?.eventId, booking?.subEventId, booking?.slotKey, booking?.timeframe]
        .map(value => `${value ?? ''}`.trim()).filter(Boolean).join('|');
      targetWindow ??= [startAtIso.trim(), endAtIso.trim()].filter(Boolean).join('|');
      return requestWindow && targetWindow ? requestWindow === targetWindow : options.allowUnspecifiedWindow !== false;
    };

    let available = total;
    // Once stock is exhausted, later reservations cannot increase availability.
    requests.some(request => {
      if ((excluded && request.id === excluded) || options.include?.(request) === false
        || request.booking?.inventoryApplied === true) return false;
      const committed = request.status === 'accepted' || request.requestKind === 'manual'
        || (request.status === 'pending' && request.requestKind === 'borrow');
      if (!committed || !overlaps(request.booking)) return false;
      available -= Math.max(1, Math.trunc(Number(request.booking?.quantity) || 1));
      return available <= 0;
    });
    return Math.max(0, available);
  }

  private static parseLocalDateMs(value: string | null | undefined): number | null {
    const parsed = UiDateUtils.isoLocalDateTimeToDate(`${value ?? ''}`.trim());
    return parsed ? parsed.getTime() : null;
  }

  private static hasMeaningfulPricingContent(
    source: Readonly<Record<string, unknown>>
  ): boolean {
    const basePrice = this.normalizeMoney(source['basePrice'] ?? source['amount']) ?? 0;
    const quantityRules = Array.isArray(source['quantityRules']) ? source['quantityRules'].length : 0;
    const demandRules = Array.isArray(source['demandRules']) ? source['demandRules'].length : 0;
    const timeRules = Array.isArray(source['timeRules']) ? source['timeRules'].length : 0;
    const slotOverrides = Array.isArray(source['slotOverrides']) ? source['slotOverrides'].length : 0;
    const cancellationPolicySource = (typeof source['cancellationPolicy'] === 'object' && source['cancellationPolicy'] !== null)
      ? source['cancellationPolicy'] as Record<string, unknown>
      : {};
    const cancellationRules = Array.isArray(cancellationPolicySource['rules']) ? cancellationPolicySource['rules'].length : 0;
    const audienceSource = (typeof source['audience'] === 'object' && source['audience'] !== null)
      ? source['audience'] as Record<string, unknown>
      : {};
    const promoCodes = Array.isArray(audienceSource['promoCodes']) ? audienceSource['promoCodes'].length : 0;
    const memberPrice = this.normalizeMoney(audienceSource['memberPrice']);
    const vipPrice = this.normalizeMoney(audienceSource['vipPrice']);
    const inviteOnlyDiscount = this.normalizePercent(audienceSource['inviteOnlyDiscountPercent']);

    return basePrice > 0
      || demandRules > 0
      || quantityRules > 0
      || timeRules > 0
      || cancellationRules > 0
      || slotOverrides > 0
      || promoCodes > 0
      || memberPrice !== null
      || vipPrice !== null
      || inviteOnlyDiscount !== null;
  }

  static slotOverrideFromReference(
    reference: ContractTypes.PricingSlotReference,
    price: number | null = null,
    currency = 'USD'
  ): ContractTypes.PricingSlotOverride {
    return {
      id: `slot-override-${reference.id}`,
      slotId: reference.id,
      label: reference.label,
      startAt: reference.startAt ?? null,
      endAt: reference.endAt ?? null,
      price,
      currency
    };
  }

  static slotCatalogFromEventSlotTemplates(
    slots: readonly Pick<ContractTypes.EventSlotTemplateDTO, 'id' | 'startAt'>[]
  ): ContractTypes.PricingSlotReference[] {
    return slots.map((slot, index) => ({
      id: `${slot.id ?? `slot-${index + 1}`}`.trim() || `slot-${index + 1}`,
      label: `Slot ${index + 1}`,
      startAt: `${slot.startAt ?? ''}`.trim() || null,
      endAt: null
    }));
  }

  private static allowedChargeTypesForContext(
    context: 'event' | 'asset' | 'subevent',
    allowSlotFeatures: boolean,
    override?: readonly AppConstants.PricingChargeType[]
  ): readonly AppConstants.PricingChargeType[] {
    const normalizedOverride = (override ?? []).filter((value, index, source) =>
      (value === 'per_attendee' || value === 'per_booking' || value === 'per_slot')
      && source.indexOf(value) === index
    );
    if (normalizedOverride.length > 0) {
      return allowSlotFeatures
        ? normalizedOverride
        : normalizedOverride.filter(value => value !== 'per_slot');
    }

    const defaults: AppConstants.PricingChargeType[] = context === 'asset'
      ? ['per_booking', 'per_attendee']
      : ['per_attendee', 'per_booking'];
    if (allowSlotFeatures) {
      defaults.push('per_slot');
    }
    return defaults;
  }

  private static normalizeRuleScope(
    source: Record<string, unknown>, catalogById: SlotCatalog
  ): Pick<ContractTypes.PricingDemandRule, 'appliesTo' | 'slotIds'> {
    const scope = this.normalizeText(source['appliesTo']).toLowerCase();
    const ids = source['slotIds'];
    if (catalogById.size && (scope === 'selected_slots' || scope === 'selected') && Array.isArray(ids)) {
      const selected = new Set<string>();
      ids.forEach(raw => {
        const id = this.normalizeText(raw);
        if (catalogById.has(id)) selected.add(id);
      });
      if (selected.size) return { appliesTo: 'selected_slots', slotIds: [...selected] };
    }
    return { appliesTo: 'all_slots', slotIds: [] };
  }

  private static normalizeDemandRules(value: unknown, catalogById: SlotCatalog): ContractTypes.PricingDemandRule[] {
    if (!Array.isArray(value)) {
      return [];
    }
    return value.map((entry, index) => {
      const source = (typeof entry === 'object' && entry !== null) ? entry as Record<string, unknown> : {};
      return {
        id: this.normalizeText(source['id']) || `demand-rule-${index + 1}`,
        operator: this.normalizeDemandOperator(source['operator']) ?? 'gte',
        capacityFilledPercent: this.normalizePercent(source['capacityFilledPercent']) ?? 50,
        action: this.normalizeAction(source['action'], source['actionKind'], source['value']),
        ...this.normalizeRuleScope(source, catalogById)
      };
    });
  }

  private static normalizeQuantityRules(value: unknown): ContractTypes.PricingQuantityRule[] {
    if (!Array.isArray(value)) {
      return [];
    }
    return value.map((entry, index) => {
      const source = (typeof entry === 'object' && entry !== null) ? entry as Record<string, unknown> : {};
      return {
        id: this.normalizeText(source['id']) || `quantity-rule-${index + 1}`,
        minQuantity: this.normalizePositiveInteger(source['minQuantity'] ?? source['quantity']) ?? 2,
        action: this.normalizeAction(source['action'], source['actionKind'], source['value'])
      };
    });
  }

  private static normalizeTimeRules(value: unknown, catalogById: SlotCatalog): ContractTypes.PricingTimeRule[] {
    if (!Array.isArray(value)) {
      return [];
    }
    return value.map((entry, index) => {
      const source = (typeof entry === 'object' && entry !== null) ? entry as Record<string, unknown> : {};
      return {
        ...this.normalizeTimeRuleDateRange({
          id: this.normalizeText(source['id']) || `time-rule-${index + 1}`,
          trigger: this.normalizeTimeTrigger(source['trigger']) ?? 'days_before_start',
          offsetValue: this.normalizeOffset(source['offsetValue']),
          specificDateStart: this.normalizeDate(source['specificDateStart']),
          specificDateEnd: this.normalizeDate(source['specificDateEnd']),
          action: this.normalizeAction(source['action'], source['actionKind'], source['value']),
          ...this.normalizeRuleScope(source, catalogById)
        })
      };
    });
  }

  static normalizeCancellationPolicy(value: unknown): ContractTypes.PricingCancellationPolicy {
    const source = (typeof value === 'object' && value !== null) ? value as Record<string, unknown> : {};
    const rules = this.normalizeCancellationRules(source['rules']);
    return {
      enabled: this.normalizeBoolean(source['enabled'], rules.length > 0),
      rules
    };
  }

  private static normalizeCancellationRules(value: unknown): ContractTypes.PricingCancellationRule[] {
    if (!Array.isArray(value)) {
      return [];
    }
    return value.map((entry, index) => {
      const source = (typeof entry === 'object' && entry !== null) ? entry as Record<string, unknown> : {};
      const refundKind = this.normalizeCancellationRefundKind(source['refundKind']) ?? 'percent';
      return {
        id: this.normalizeText(source['id']) || `cancellation-rule-${index + 1}`,
        offsetUnit: this.normalizeCancellationUnit(source['offsetUnit']) ?? 'days',
        offsetValue: this.normalizeOffset(source['offsetValue']),
        refundKind,
        refundValue: refundKind === 'percent'
          ? this.normalizePercent(source['refundValue'])
          : refundKind === 'fixed_amount'
            ? this.normalizeMoney(source['refundValue'])
            : null
      };
    });
  }

  private static normalizeSlotOverrides(value: unknown): ContractTypes.PricingSlotOverride[] {
    if (!Array.isArray(value)) {
      return [];
    }
    return value.map((entry, index) => {
      const source = (typeof entry === 'object' && entry !== null) ? entry as Record<string, unknown> : {};
      return {
        id: this.normalizeText(source['id']) || `slot-override-${index + 1}`,
        slotId: this.normalizeText(source['slotId']) || null,
        label: this.normalizeText(source['label']) || `Slot ${index + 1}`,
        startAt: this.normalizeText(source['startAt']) || null,
        endAt: this.normalizeText(source['endAt']) || null,
        price: this.normalizeMoney(source['price']),
        currency: this.normalizeCurrency(source['currency']) || null
      };
    });
  }

  private static normalizePromoCodes(
    value: unknown,
    preserveEmpty = false
  ): ContractTypes.PricingPromoCode[] {
    if (!Array.isArray(value)) {
      return [];
    }
    return value.map((entry, index) => {
      const source = (typeof entry === 'object' && entry !== null) ? entry as Record<string, unknown> : {};
      return {
        id: this.normalizeText(source['id']) || `promo-code-${index + 1}`,
        code: this.normalizeText(source['code']).toUpperCase(),
        action: this.normalizeAction(source['action'], source['actionKind'], source['value'])
      };
    }).filter(item => preserveEmpty || item.code.length > 0);
  }

  private static normalizeAction(
    actionValue: unknown,
    actionKindValue: unknown,
    rawValue: unknown
  ): ContractTypes.PricingAction {
    const source = (typeof actionValue === 'object' && actionValue !== null) ? actionValue as Record<string, unknown> : {};
    return {
      kind: this.normalizeActionKind(source['kind'] ?? actionKindValue) ?? 'increase_percent',
      value: this.normalizeMoney(source['value'] ?? rawValue) ?? 0
    };
  }

  private static normalizeBoolean(value: unknown, fallback = false): boolean {
    if (typeof value === 'boolean') {
      return value;
    }
    if (typeof value === 'string') {
      const normalized = value.trim().toLowerCase();
      if (normalized === 'true' || normalized === 'on' || normalized === 'enabled') {
        return true;
      }
      if (normalized === 'false' || normalized === 'off' || normalized === 'disabled') {
        return false;
      }
    }
    return fallback;
  }

  private static normalizeText(value: unknown): string {
    return typeof value === 'string' ? value.trim() : '';
  }

  static parsePriceInput(value: number | string): number | null {
    const parsed = this.normalizeMoney(value);
    return parsed === null ? null : Math.max(0, parsed);
  }

  private static normalizeMoney(value: unknown): number | null {
    if (value === null || value === undefined || value === '') {
      return null;
    }
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) {
      return null;
    }
    return Math.round(parsed * 100) / 100;
  }

  private static normalizePercent(value: unknown): number | null {
    const parsed = this.normalizeMoney(value);
    if (parsed === null) {
      return null;
    }
    return Math.max(0, Math.min(100, parsed));
  }

  private static normalizePositiveInteger(value: unknown): number | null {
    const parsed = this.normalizeMoney(value);
    if (parsed === null) {
      return null;
    }
    return Math.max(1, Math.trunc(parsed));
  }

  private static normalizeOffset(value: unknown): number | null {
    const parsed = this.normalizeMoney(value);
    if (parsed === null) {
      return null;
    }
    return Math.max(0, parsed);
  }

  private static normalizeCurrency(value: unknown): string {
    return this.normalizeText(value).toUpperCase().slice(0, 8);
  }

  private static normalizeCancellationUnit(value: unknown): AppConstants.PricingCancellationUnit | null {
    const normalized = this.normalizeText(value);
    return normalized === 'hours' || normalized === 'days' || normalized === 'weeks' || normalized === 'months'
      ? normalized
      : null;
  }

  private static normalizeCancellationRefundKind(value: unknown): AppConstants.PricingCancellationRefundKind | null {
    const normalized = this.normalizeText(value);
    return normalized === 'percent'
      || normalized === 'fixed_amount'
      || normalized === 'full'
      || normalized === 'none'
      ? normalized
      : null;
  }

  private static normalizeDate(value: unknown): string | null {
    const normalized = this.normalizeText(value);
    return normalized.length > 0 ? normalized : null;
  }

  private static normalizeTimeRuleDateRange(rule: ContractTypes.PricingTimeRule): ContractTypes.PricingTimeRule {
    const start = rule.specificDateStart;
    const end = rule.specificDateEnd;
    if (!start || !end) {
      const date = start ?? end;
      return { ...rule, specificDateStart: date, specificDateEnd: date };
    }
    if (start > end) {
      return {
        ...rule,
        specificDateStart: end,
        specificDateEnd: start
      };
    }
    return rule;
  }

  private static normalizeMode(value: unknown): AppConstants.PricingMode {
    const normalized = this.normalizeText(value).toLowerCase();
    if (normalized === 'demand-based' || normalized === 'demand') {
      return 'demand-based';
    }
    if (normalized === 'time-based' || normalized === 'time') {
      return 'time-based';
    }
    if (normalized === 'hybrid') {
      return 'hybrid';
    }
    return 'fixed';
  }

  private static normalizeTaxMode(value: unknown): AppConstants.PricingTaxMode | null {
    const normalized = this.normalizeText(value).toLowerCase();
    if (normalized === 'included') {
      return 'included';
    }
    if (normalized === 'excluded') {
      return 'excluded';
    }
    return null;
  }

  private static normalizeChargeType(value: unknown): AppConstants.PricingChargeType | null {
    const normalized = this.normalizeText(value).toLowerCase();
    if (normalized === 'per_booking' || normalized === 'booking') {
      return 'per_booking';
    }
    if (normalized === 'per_slot' || normalized === 'slot') {
      return 'per_slot';
    }
    if (normalized === 'per_attendee' || normalized === 'attendee' || normalized === 'person') {
      return 'per_attendee';
    }
    return null;
  }

  private static normalizeRounding(value: unknown): AppConstants.PricingRoundingMode | null {
    const normalized = this.normalizeText(value).toLowerCase();
    if (normalized === 'whole' || normalized === 'whole_number') {
      return 'whole';
    }
    if (normalized === 'half' || normalized === '0.5') {
      return 'half';
    }
    if (normalized === 'none' || normalized === 'no_rounding') {
      return 'none';
    }
    return null;
  }

  private static normalizeActionKind(value: unknown): AppConstants.PricingRuleActionKind | null {
    const normalized = this.normalizeText(value).toLowerCase();
    if (normalized === 'set_exact_price' || normalized === 'exact_price') {
      return 'set_exact_price';
    }
    if (normalized === 'decrease_percent' || normalized === 'discount') {
      return 'decrease_percent';
    }
    if (normalized === 'decrease_amount' || normalized === 'discount_amount' || normalized === 'fixed_discount') {
      return 'decrease_amount';
    }
    if (normalized === 'increase_amount' || normalized === 'surcharge_amount' || normalized === 'fixed_increase') {
      return 'increase_amount';
    }
    if (normalized === 'increase_percent' || normalized === 'increase') {
      return 'increase_percent';
    }
    return null;
  }

  private static normalizeDemandOperator(value: unknown): AppConstants.PricingDemandOperator | null {
    const normalized = this.normalizeText(value).toLowerCase();
    if (normalized === 'lte' || normalized === '<=' || normalized === 'lt') {
      return 'lte';
    }
    if (normalized === 'gte' || normalized === '>=' || normalized === 'gt') {
      return 'gte';
    }
    return null;
  }

  private static normalizeTimeTrigger(value: unknown): AppConstants.PricingTimeRuleTrigger | null {
    const normalized = this.normalizeText(value).toLowerCase();
    if (normalized === 'hours_before_start' || normalized === 'hours') {
      return 'hours_before_start';
    }
    if (normalized === 'specific_date' || normalized === 'date') {
      return 'specific_date';
    }
    if (normalized === 'days_before_start' || normalized === 'days') {
      return 'days_before_start';
    }
    return null;
  }
}
