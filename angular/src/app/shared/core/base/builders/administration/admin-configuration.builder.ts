import { AppUtils } from '@fssrepository/myscoutee-base/app/shared/core/base/app-utils';
import type { AdminNotificationCenterState, AdminParamFieldDto, AdminParamOptionDto, AdminParamValueType, AdminNotificationIntervalUnit } from '../../../contracts/administration/admin.interface';

export const INTERVAL_UNIT = {
  seconds: 'seconds',
  minutes: 'minutes',
  hours: 'hours',
  days: 'days',
  weeks: 'weeks',
  months: 'months',
  years: 'years'
} as const satisfies Record<string, AdminNotificationIntervalUnit>;
export const INTERVAL_UNIT_SECONDS: Record<AdminNotificationIntervalUnit, number> = {
  seconds: 1,
  minutes: 60,
  hours: 3600,
  days: 86400,
  weeks: 604800,
  months: 2592000,
  years: 31536000
};

export function isAdminFailure(value: string | null | undefined): boolean {
  return /failed|error|missed|timeout|hiany|hiba/i.test(value ?? '');
}

export function failedAdminJobCount(state: AdminNotificationCenterState | null | undefined): number {
  let count = 0;
  for (const rule of state?.rules ?? []) {
    if (isAdminFailure(rule.runState?.currentStatus) || isAdminFailure(rule.runState?.lastRunStatus)) count++;
  }
  return count;
}

export function compactAdminNumber(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}k`;
  return String(value);
}

export class AdminConfigurationBuilder {
  static notificationTime(value: string | undefined): string {
    const time = value?.trim() ?? '';
    return /^\d{2}:\d{2}$/.test(time) ? time : '09:00';
  }

  static intervalExpression(amount: number, unit: AdminNotificationIntervalUnit, time: string): string {
    const [hour, minute] = time.split(':').map(Number);
    switch (unit) {
      case 'seconds': return `0/${amount} * * * * ?`;
      case 'minutes': return `0 0/${amount} * * * ?`;
      case 'hours': return `0 ${minute} 0/${amount} * * ?`;
      case 'days': return `0 ${minute} ${hour} 1/${amount} * ?`;
      default: return `@every ${amount} ${unit} @ ${time}`;
    }
  }

  static fieldsByGroup(fields: readonly AdminParamFieldDto[]): { group: string; groupKey: string; fields: AdminParamFieldDto[] }[] {
    const groups = new Map<string, { group: string; groupKey: string; fields: AdminParamFieldDto[] }>();
    for (const field of fields) {
      const group = field.group?.trim() || 'General';
      const current = groups.get(group);
      if (current) current.fields.push(field);
      else groups.set(group, { group, groupKey: field.groupKey?.trim() ?? '', fields: [field] });
    }
    return [...groups.values()];
  }

  private static paramsI18nSegment(value: string | null | undefined): string {
    return AppUtils.trimCharacters(`${value ?? ''}`
      .trim()
      .replace(/([a-z0-9])([A-Z])/g, '$1.$2')
      .replace(/[^a-zA-Z0-9]+/g, '.'), ".")
      .toLocaleLowerCase('en-US');
  }

  static fixedNotificationIntervalUnit(seconds: number): AdminNotificationIntervalUnit {
    const value = Math.max(1, Math.trunc(Number(seconds) || 1));
    return (['years', 'months', 'weeks', 'days', 'hours', 'minutes'] as const).find(unit => value % INTERVAL_UNIT_SECONDS[unit] === 0) ?? 'seconds';
  }

  static normalizeParamField(field: AdminParamFieldDto): AdminParamFieldDto {
    const valueType: AdminParamValueType = field.valueType === 'text' ? 'text' : 'number';
    const numberValue = valueType === 'number'
      ? (Number.isFinite(Number(field.numberValue)) ? Number(field.numberValue) : 0)
      : null;
    return {
      key: `${field.key ?? ''}`.trim(),
      label: `${field.label ?? ''}`.trim() || `${field.key ?? ''}`.trim(),
      labelKey: `${field.labelKey ?? ''}`.trim() || this.paramFieldLabelKey(field.key),
      group: `${field.group ?? ''}`.trim() || 'General',
      groupKey: `${field.groupKey ?? ''}`.trim() || this.paramGroupLabelKey(field.group),
      valueType,
      numberValue,
      textValue: valueType === 'text' ? `${field.textValue ?? ''}`.trim() : null,
      unit: `${field.unit ?? ''}`.trim(),
      options: (field.options ?? []).map(option => this.normalizeParamOption(option)),
      strategy: `${field.strategy ?? ''}`.trim(),
      strategyKey: `${field.strategyKey ?? ''}`.trim() || this.paramStrategyLabelKey(field.strategy),
      readOnly: field.readOnly === true
    };
  }

  static normalizeParamOption(option: AdminParamOptionDto): AdminParamOptionDto {
    const value = `${option.value ?? ''}`.trim();
    return {
      value,
      label: `${option.label ?? ''}`.trim() || value,
      labelKey: `${option.labelKey ?? ''}`.trim() || this.paramStrategyLabelKey(value)
    };
  }

  static paramStrategyLabelKey(strategy: string | null | undefined): string {
    const normalized = `${strategy ?? ''}`.trim();
    return normalized ? `admin.params.strategy.${normalized}` : '';
  }

  static paramGroupLabelKey(group: string | null | undefined): string {
    const normalized = this.paramsI18nSegment(group);
    return normalized ? `admin.params.group.${normalized}` : 'admin.params.group.general';
  }

  static paramFieldLabelKey(fieldKey: string | null | undefined): string {
    const normalized = `${fieldKey ?? ''}`.trim();
    return normalized ? `admin.params.field.${normalized}` : '';
  }

  static paramSummaryKey(summary: string | null | undefined, sectionKey: string | null | undefined): string {
    const normalizedSummary = `${summary ?? ''}`.trim();
    const normalizedSection = `${sectionKey ?? ''}`.trim();
    if (!normalizedSummary || !normalizedSection) {
      return '';
    }
    if (/^Updated .+ parameters\.$/i.test(normalizedSummary.replace(/\s+/g, ' '))) {
      return `admin.params.summary.updated.${normalizedSection}`;
    }
    return '';
  }

  static paramSectionLabelKey(sectionKey: string | null | undefined): string {
    const normalized = `${sectionKey ?? ''}`.trim();
    return normalized ? `admin.params.section.${normalized}` : 'admin.params.platform';
  }
}
