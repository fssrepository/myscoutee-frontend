import type * as AppConstants from '../../common/workspace-constants';

export interface PricingAction {
  kind: AppConstants.PricingRuleActionKind;
  value: number;
}

export interface PricingSlotReference {
  id: string;
  label: string;
  startAt?: string | null;
  endAt?: string | null;
}

export interface PricingSlotOverride {
  id: string;
  slotId?: string | null;
  label: string;
  startAt?: string | null;
  endAt?: string | null;
  price: number | null;
  currency?: string | null;
}

export interface PricingQuantityRule {
  id: string;
  minQuantity: number;
  action: PricingAction;
}

export interface PricingDemandRule {
  id: string;
  operator: AppConstants.PricingDemandOperator;
  capacityFilledPercent: number;
  action: PricingAction;
  appliesTo: AppConstants.PricingRuleScope;
  slotIds: string[];
}

export interface PricingTimeRule {
  id: string;
  trigger: AppConstants.PricingTimeRuleTrigger;
  offsetValue: number | null;
  specificDateStart?: string | null;
  specificDateEnd?: string | null;
  action: PricingAction;
  appliesTo: AppConstants.PricingRuleScope;
  slotIds: string[];
}

export interface PricingPromoCode {
  id: string;
  code: string;
  action: PricingAction;
}

export interface PricingCancellationRule {
  id: string;
  offsetUnit: AppConstants.PricingCancellationUnit;
  offsetValue: number | null;
  refundKind: AppConstants.PricingCancellationRefundKind;
  refundValue: number | null;
}

// Payments without an explicit zone use UTC. Equal cutoffs keep the first rule.
export function cancellationRefund(
  rules: readonly PricingCancellationRule[], bookingStart: string, paid: number, now = Date.now()
) {
  const text = bookingStart.trim();
  const start = new Date(/(?:Z|[+-]\d{2}:\d{2})$/.test(text) ? text : `${text}Z`);
  let deadline = Infinity;
  let index = -1;
  rules.forEach((rule, position) => {
    const offset = Math.max(0, Math.trunc(Number(rule.offsetValue) || 0));
    const date = new Date(start.getTime());
    if (rule.offsetUnit === 'months') {
      const day = date.getUTCDate();
      date.setUTCMonth(date.getUTCMonth() - offset, 1);
      const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
      date.setUTCDate(Math.min(day, last));
    } else if (rule.offsetUnit === 'hours') {
      date.setUTCHours(date.getUTCHours() - offset);
    } else {
      date.setUTCDate(date.getUTCDate() - offset * (rule.offsetUnit === 'weeks' ? 7 : 1));
    }
    const due = date.getTime();
    if (due >= now && due < deadline) {
      deadline = due;
      index = position;
    }
  });
  const rule = index < 0 ? undefined : rules[index];
  if (!rule || rule.refundKind === 'none') return { rule, deadline, amount: 0 };
  const total = Math.max(0, paid);
  const value = Math.max(0, Number(rule.refundValue) || 0);
  const amount = rule.refundKind === 'full' ? total
    : rule.refundKind === 'fixed_amount' ? Math.min(total, value)
    : total * Math.min(100, value) / 100;
  return { rule, deadline, amount: Math.round(amount * 100) / 100 };
}

export interface PricingCancellationPolicy {
  enabled: boolean;
  rules: PricingCancellationRule[];
}

export interface PricingAudienceSettings {
  enabled: boolean;
  memberPrice: number | null;
  vipPrice: number | null;
  inviteOnlyDiscountPercent: number | null;
  promoCodes: PricingPromoCode[];
  soldOutLabel: string;
}

export interface PricingConfig {
  enabled: boolean;
  mode: AppConstants.PricingMode;
  basePrice: number;
  currency: string;
  taxMode: AppConstants.PricingTaxMode;
  chargeType: AppConstants.PricingChargeType;
  quantityRulesEnabled: boolean;
  quantityRules: PricingQuantityRule[];
  minPrice: number | null;
  maxPrice: number | null;
  rounding: AppConstants.PricingRoundingMode;
  demandRulesEnabled: boolean;
  demandRules: PricingDemandRule[];
  timeRulesEnabled: boolean;
  timeRules: PricingTimeRule[];
  cancellationPolicy: PricingCancellationPolicy;
  slotPricingEnabled: boolean;
  slotOverrides: PricingSlotOverride[];
  audience: PricingAudienceSettings;
}

// A draft owns its nested rules, including their actions and slot selections.
export function clonePricingConfig(normalized: PricingConfig): PricingConfig {
  return {
    ...normalized,
    quantityRules: (normalized.quantityRules ?? []).map(rule => ({
      ...rule,
      action: { ...rule.action }
    })),
    demandRules: (normalized.demandRules ?? []).map(rule => ({
      ...rule,
      action: { ...rule.action },
      slotIds: [...(rule.slotIds ?? [])]
    })),
    timeRules: (normalized.timeRules ?? []).map(rule => ({
      ...rule,
      action: { ...rule.action },
      slotIds: [...(rule.slotIds ?? [])]
    })),
    cancellationPolicy: {
      ...normalized.cancellationPolicy,
      enabled: normalized.cancellationPolicy?.enabled === true,
      rules: (normalized.cancellationPolicy?.rules ?? []).map(rule => ({
        ...rule
      }))
    },
    slotOverrides: (normalized.slotOverrides ?? []).map(item => ({ ...item })),
    audience: {
      ...normalized.audience,
      promoCodes: (normalized.audience?.promoCodes ?? []).map(code => ({
        ...code,
        action: { ...code.action }
      }))
    }
  };
}

export interface PricingPreviewContext {
  capacityFilledPercent?: number | null;
  hoursUntilStart?: number | null;
  activeSlotId?: string | null;
}
