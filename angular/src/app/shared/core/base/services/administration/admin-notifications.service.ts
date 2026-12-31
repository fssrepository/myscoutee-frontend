import { AdminConfigurationBuilder, INTERVAL_UNIT_SECONDS, INTERVAL_UNIT } from '../../builders/administration/admin-configuration.builder';
import { ActivityUtils } from '../../activity-utils';
import { TRANSPORT_ADAPTERS, HTTP_ADAPTER, LOCAL_ADAPTER, type AdapterInstance } from '../../product-adapters';
import { DestroyRef, Injectable, inject } from '@angular/core';

import type {
  AdminNotificationCenterState,
  AdminNotificationIntervalUnit,
  AdminNotificationProcessFilter,
  AdminNotificationRule,
  AdminNotificationRuleLiveEvent,
  AdminNotificationRunResult,
  AdminNotificationScheduleSlot,
  AdminNotificationTimingMode,
  AdminNotificationTriggerKind
} from '../../../contracts/administration/admin.interface';

import type { LocalAdminNotificationDelayOptions } from '../../../local/source/services/administration/admin-notifications.service';

import { BaseRouteModeService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/base-route-mode.service';
import { RouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/route-delay.service';
import { RouteIntervalSchedulerService } from '../platform/route-interval-scheduler.service';

const ADMIN_NOTIFICATION_ROUTE = '/admin/notifications';
export interface AdminNotificationDelayOptions {
  skipDemoDelay?: boolean;
  filter?: AdminNotificationProcessFilter | null;
}

@Injectable({
  providedIn: 'root'
})
export class AdminNotificationsService extends BaseRouteModeService {
  private readonly transportAdapters = inject(TRANSPORT_ADAPTERS);
  private readonly localService = this.transportAdapters.reference(LOCAL_ADAPTER.ADMIN_NOTIFICATIONS);
  private readonly httpService = this.transportAdapters.reference(HTTP_ADAPTER.ADMIN_NOTIFICATIONS);
  private readonly routeDelay = inject(RouteDelayService);
  private readonly scheduler = inject(RouteIntervalSchedulerService);
  private stopWorker?: () => void;

  constructor() {
    super();
    inject(DestroyRef).onDestroy(() => this.stopWorker?.());
  }

  setWorkerActive(active: boolean): void {
    if (!active || !this.isLocalRouteEnabled(ADMIN_NOTIFICATION_ROUTE)) {
      this.stopWorker?.(); this.stopWorker = undefined; return;
    }
    if (!this.stopWorker) this.stopWorker = this.scheduler.startInterval(ADMIN_NOTIFICATION_ROUTE,
      async () => { await this.localService.runCheckoutPurgeTick(); await this.localService.runStatsTick(); await this.localService.runCommunityTasksTick(); }, { fallbackIntervalMs: 60000 });
  }

  private get notificationService(): AdapterInstance<typeof LOCAL_ADAPTER.ADMIN_NOTIFICATIONS> | AdapterInstance<typeof HTTP_ADAPTER.ADMIN_NOTIFICATIONS> {
    return this.resolveRouteService(ADMIN_NOTIFICATION_ROUTE, this.localService, this.httpService);
  }

  notificationCenterLoadProgressWindowMs(): number {
    return this.routeDelay.resolveRequestTimeoutMs(ADMIN_NOTIFICATION_ROUTE);
  }

  async loadNotificationCenter(
    adminUserId?: string | null,
    options?: AdminNotificationDelayOptions
  ): Promise<AdminNotificationCenterState> {
    const state = this.notificationService === this.localService
      ? await this.localService.loadNotificationCenter(options, adminUserId)
      : await this.httpService.loadNotificationCenter(adminUserId, options?.filter);
    return this.normalizeNotificationCenter(state);
  }

  async saveNotificationCenter(
    rules: readonly AdminNotificationRule[],
    adminUserId?: string | null,
    options?: AdminNotificationDelayOptions
  ): Promise<AdminNotificationCenterState> {
    const normalizedRules = rules.map(rule => this.normalizeNotificationRule(rule));
    const state = this.notificationService === this.localService
      ? await this.localService.saveNotificationCenter(normalizedRules, adminUserId, options as LocalAdminNotificationDelayOptions)
      : await this.httpService.saveNotificationCenter(normalizedRules, adminUserId, options?.filter);
    return this.normalizeNotificationCenter(state);
  }

  async runNotificationRule(
    ruleKey: string,
    adminUserId?: string | null
  ): Promise<AdminNotificationRunResult> {
    const normalizedRuleKey = `${ruleKey ?? ''}`.trim();
    if (!normalizedRuleKey) {
      return {
        ruleKey: '',
        label: '',
        affectedCount: 0,
        status: 'skipped',
        detail: 'admin.jobs.error.missing.rule.key',
        ranAtIso: new Date().toISOString()
      };
    }
    const result = await this.notificationService.runNotificationRule(normalizedRuleKey, adminUserId);
    return this.normalizeNotificationRunResult(result, normalizedRuleKey);
  }

  async loadNotificationRuleRuntime(
    ruleKey: string,
    adminUserId?: string | null
  ): Promise<AdminNotificationRule | null> {
    const normalizedRuleKey = `${ruleKey ?? ''}`.trim();
    if (!normalizedRuleKey) {
      return null;
    }
    const rule = await this.notificationService.loadNotificationRuleRuntime(normalizedRuleKey, adminUserId);
    return rule ? this.normalizeNotificationRule(rule) : null;
  }

  subscribeNotificationRuleUpdates(
    adminUserId: string | null | undefined,
    onEvent: (event: AdminNotificationRuleLiveEvent) => void
  ): () => void {
    return this.notificationService.subscribeNotificationRuleUpdates(
      adminUserId,
      event => onEvent(this.normalizeNotificationRuleLiveEvent(event))
    );
  }

  private normalizeNotificationCenter(state: AdminNotificationCenterState): AdminNotificationCenterState {
    let scheduled = 0;
    const rules = (state.rules ?? []).map(rule => {
      if (rule.triggerKind === 'scheduled_process') scheduled++;
      return this.normalizeNotificationRule(rule);
    });
    return {
      rules: rules.sort((left, right) => left.priority - right.priority || left.ruleKey.localeCompare(right.ruleKey)),
      emailTemplates: (state.emailTemplates ?? []).map(template => ({
        templateKey: `${template.templateKey ?? ''}`.trim(),
        name: `${template.name ?? ''}`.trim(),
        category: `${template.category ?? ''}`.trim(),
        description: `${template.description ?? ''}`.trim()
      })).filter(template => template.templateKey.length > 0),
      filterCounts: ActivityUtils.normalizeFilterCounts(state.filterCounts, scheduled),
      updatedDate: `${state.updatedDate ?? ''}`.trim() || new Date().toISOString()
    };
  }

  private normalizeNotificationRule(rule: AdminNotificationRule): AdminNotificationRule {
    const triggerKind = this.normalizeNotificationTriggerKind(rule.triggerKind);
    const timingMode = this.normalizeNotificationTimingMode(rule.timing?.mode, triggerKind);
    const interval = this.normalizeNotificationInterval(
      rule.timing?.intervalAmount,
      rule.timing?.intervalUnit,
      rule.timing?.intervalSeconds,
      rule.timing?.intervalMinutes
    );
    const time = AdminConfigurationBuilder.notificationTime(rule.timing?.time);
    return {
      id: `${rule.id ?? ''}`.trim() || null,
      ruleKey: `${rule.ruleKey ?? ''}`.trim(),
      label: `${rule.label ?? ''}`.trim() || `${rule.ruleKey ?? ''}`.trim(),
      category: `${rule.category ?? ''}`.trim() || 'Action',
      description: `${rule.description ?? ''}`.trim(),
      actionKey: `${rule.actionKey ?? ''}`.trim(),
      triggerKind,
      enabled: rule.enabled === true,
      manualRunEnabled: rule.manualRunEnabled === true,
      adminManageable: rule.adminManageable === true,
      priority: Math.max(0, Math.trunc(Number(rule.priority) || 1000)),
      channels: {
        pushEnabled: rule.channels?.pushEnabled === true,
        emailEnabled: rule.channels?.emailEnabled === true,
        inAppEnabled: rule.channels?.inAppEnabled === true,
        supportChatEnabled: rule.channels?.supportChatEnabled === true
      },
      timing: {
        mode: timingMode,
        delayMinutes: Math.max(0, Math.trunc(Number(rule.timing?.delayMinutes) || 0)),
        intervalMinutes: interval.minutes,
        intervalSeconds: interval.seconds,
        intervalAmount: interval.amount,
        intervalUnit: interval.unit,
        month: this.clampInteger(rule.timing?.month, 1, 12, 1),
        dayOfMonth: this.clampInteger(rule.timing?.dayOfMonth, 1, 31, 1),
        time,
        timezone: `${rule.timing?.timezone ?? ''}`.trim() || 'UTC',
        cronExpression: `${rule.timing?.cronExpression ?? ''}`.trim()
          || AdminConfigurationBuilder.intervalExpression(interval.amount, interval.unit, time)
      },
      scheduleSlots: this.normalizeScheduleSlots(rule.scheduleSlots),
      parameters: (rule.parameters ?? [])
        .map(field => AdminConfigurationBuilder.normalizeParamField(field))
        .filter(field => field.key),
      message: {
        pushTitle: `${rule.message?.pushTitle ?? ''}`.trim(),
        pushBody: `${rule.message?.pushBody ?? ''}`.trim(),
        emailTemplateKey: `${rule.message?.emailTemplateKey ?? ''}`.trim(),
        emailSubject: `${rule.message?.emailSubject ?? ''}`.trim(),
        emailBody: `${rule.message?.emailBody ?? ''}`.trim(),
        ctaPath: `${rule.message?.ctaPath ?? ''}`.trim() || '/game'
      },
      runState: this.normalizeRunState(rule.runState, rule.enabled ? 'idle' : 'suspended'),
      runHistory: this.normalizeHistory(rule.runHistory, 'manual')
        .sort((left, right) => Date.parse(right.finishedAtIso || right.startedAtIso) - Date.parse(left.finishedAtIso || left.startedAtIso))
        .slice(0, 12),
      taskResults: (rule.taskResults ?? []).slice(0, 12).map(entry => ({
        taskKey: `${entry.taskKey ?? ''}`.trim(),
        lastRunAtIso: `${entry.lastRunAtIso ?? ''}`.trim(),
        status: `${entry.status ?? ''}`.trim(),
        detail: `${entry.detail ?? ''}`.trim(),
        affectedCount: Math.max(0, Math.trunc(Number(entry.affectedCount) || 0)),
        nextDueAtIso: `${entry.nextDueAtIso ?? ''}`.trim()
      })),
      updatedDate: `${rule.updatedDate ?? ''}`.trim() || null,
      updatedUser: `${rule.updatedUser ?? ''}`.trim() || null
    };
  }

  private normalizeNotificationRunResult(
    result: AdminNotificationRunResult | null | undefined,
    fallbackRuleKey: string
  ): AdminNotificationRunResult {
    return {
      ruleKey: `${result?.ruleKey ?? fallbackRuleKey}`.trim(),
      label: `${result?.label ?? fallbackRuleKey}`.trim(),
      affectedCount: Math.max(0, Math.trunc(Number(result?.affectedCount) || 0)),
      status: `${result?.status ?? 'completed'}`.trim(),
      detail: `${result?.detail ?? ''}`.trim(),
      ranAtIso: `${result?.ranAtIso ?? ''}`.trim() || new Date().toISOString()
    };
  }

  private normalizeNotificationRuleLiveEvent(event: AdminNotificationRuleLiveEvent): AdminNotificationRuleLiveEvent {
    return {
      type: 'rule-runtime',
      ruleKey: `${event.ruleKey ?? ''}`.trim(),
      runState: this.normalizeRunState(event.runState, ''),
      runHistory: this.normalizeHistory(event.runHistory, 'scheduled'),
      updatedDate: `${event.updatedDate ?? ''}`.trim(),
      updatedUser: `${event.updatedUser ?? ''}`.trim()
    };
  }

  private normalizeRunState(state: AdminNotificationRule['runState'], status: string) {
    return {
      currentStatus: `${state?.currentStatus ?? ''}`.trim() || status,
      progressPercent: this.clampInteger(state?.progressPercent, 0, 100, 0),
      progressDetail: `${state?.progressDetail ?? ''}`.trim(),
      startedAtIso: `${state?.startedAtIso ?? ''}`.trim(),
      finishedAtIso: `${state?.finishedAtIso ?? ''}`.trim(),
      durationMillis: Math.max(0, Math.trunc(Number(state?.durationMillis) || 0)),
      lastRunAtIso: `${state?.lastRunAtIso ?? ''}`.trim(),
      nextRunAtIso: `${state?.nextRunAtIso ?? ''}`.trim(),
      lastRunStatus: `${state?.lastRunStatus ?? ''}`.trim(),
      lastRunDetail: `${state?.lastRunDetail ?? ''}`.trim(),
      lastRunCount: Math.max(0, Math.trunc(Number(state?.lastRunCount) || 0)),
      lastRunUser: `${state?.lastRunUser ?? ''}`.trim(),
      pendingCount: Math.max(0, Math.trunc(Number(state?.pendingCount) || 0)),
      pendingCountUnit: `${state?.pendingCountUnit ?? ''}`.trim(),
      pendingCountUpdatedAtIso: `${state?.pendingCountUpdatedAtIso ?? ''}`.trim()
    };
  }

  private normalizeHistory(history: AdminNotificationRule['runHistory'], trigger: string) {
    return (history ?? []).map((entry, index) => ({
      id: `${entry?.id ?? ''}`.trim() || `run-${index}`,
      trigger: `${entry?.trigger ?? ''}`.trim() || trigger,
      runnerUser: `${entry?.runnerUser ?? ''}`.trim(),
      startedAtIso: `${entry?.startedAtIso ?? ''}`.trim(),
      finishedAtIso: `${entry?.finishedAtIso ?? ''}`.trim(),
      durationMillis: Math.max(0, Math.trunc(Number(entry?.durationMillis) || 0)),
      processedCount: Math.max(0, Math.trunc(Number(entry?.processedCount) || 0)),
      status: `${entry?.status ?? ''}`.trim() || 'completed',
      detail: `${entry?.detail ?? ''}`.trim()
    }));
  }

  private normalizeNotificationTriggerKind(value: string | undefined): AdminNotificationTriggerKind {
    return value === 'timed' || value === 'scheduled_process' ? value : 'action';
  }

  private normalizeNotificationTimingMode(
    value: string | undefined,
    triggerKind: AdminNotificationTriggerKind
  ): AdminNotificationTimingMode {
    if (value === 'delay' || value === 'interval' || value === 'yearly' || value === 'manual') {
      return value;
    }
    return triggerKind === 'scheduled_process' ? 'interval' : 'immediate';
  }

  private normalizeScheduleSlots(
    slots: AdminNotificationRule['scheduleSlots']
  ): NonNullable<AdminNotificationRule['scheduleSlots']> {
    return (slots ?? [])
      .map((slot, index) => {
        const frequency: AdminNotificationScheduleSlot['frequency'] =
          slot?.frequency === 'one-time'
          || slot?.frequency === 'weekly'
          || slot?.frequency === 'bi-weekly'
          || slot?.frequency === 'monthly'
          || slot?.frequency === 'yearly'
            ? slot.frequency
            : 'daily';
        const time = AdminConfigurationBuilder.notificationTime(slot?.time);
        const dayOfWeek = this.clampInteger(slot?.dayOfWeek, 1, 7, 1);
        const date = `${slot?.date ?? ''}`.trim();
        return {
          id: `${slot?.id ?? ''}`.trim() || `run-window-${index + 1}`,
          frequency,
          date,
          dayOfWeek,
          time,
          timezone: `${slot?.timezone ?? ''}`.trim() || 'UTC',
          cronExpression: `${slot?.cronExpression ?? ''}`.trim() || this.scheduleSlotCron({ frequency, date, dayOfWeek, time }),
          actionKey: `${slot?.actionKey ?? ''}`.trim(),
          enabled: slot?.enabled !== false
        };
      });
  }

  private scheduleSlotCron(input: { frequency: string; date: string; dayOfWeek: number; time: string }): string {
    const [hour, minute] = input.time.split(':').map(Number);
    if (input.frequency === 'weekly' || input.frequency === 'bi-weekly') {
      return `0 ${minute} ${hour} ? * ${input.dayOfWeek % 7 + 1}`;
    }
    if (input.frequency === 'monthly') {
      const day = this.scheduleDateParts(input.date).day;
      return `0 ${minute} ${hour} ${day} * ?`;
    }
    if (input.frequency === 'yearly') {
      const date = this.scheduleDateParts(input.date);
      return `0 ${minute} ${hour} ${date.day} ${date.month} ?`;
    }
    if (input.frequency === 'one-time' && /^\d{4}-\d{2}-\d{2}$/.test(input.date)) {
      const [, month, day] = input.date.split('-').map(value => Math.max(1, Math.trunc(Number(value) || 1)));
      return `0 ${minute} ${hour} ${day} ${month} ?`;
    }
    return `0 ${minute} ${hour} * * ?`;
  }

  private scheduleDateParts(value: string): { month: number; day: number } {
    const match = `${value || ''}`.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return {
      month: match ? this.clampInteger(Number(match[2]), 1, 12, 1) : 1,
      day: match ? this.clampInteger(Number(match[3]), 1, 31, 1) : 1
    };
  }

  private normalizeNotificationInterval(
    amountValue: number | null | undefined,
    unitValue: string | null | undefined,
    secondsValue: number | null | undefined,
    minutesValue: number | null | undefined
  ): { amount: number; unit: AdminNotificationIntervalUnit; seconds: number; minutes: number } {
    const explicitAmount = Math.trunc(Number(amountValue) || 0);
    const explicitUnit = this.normalizeNotificationIntervalUnit(unitValue);
    if (explicitAmount > 0 && explicitUnit) {
      const seconds = explicitAmount * INTERVAL_UNIT_SECONDS[explicitUnit];
      return {
        amount: explicitAmount,
        unit: explicitUnit,
        seconds,
        minutes: Math.max(1, Math.ceil(seconds / 60))
      };
    }
    const seconds = Math.max(
      1,
      Math.trunc(Number(secondsValue) || Math.max(1, Math.trunc(Number(minutesValue) || 60)) * 60)
    );
    const unit = AdminConfigurationBuilder.fixedNotificationIntervalUnit(seconds);
    return {
      amount: Math.max(1, Math.trunc(seconds / INTERVAL_UNIT_SECONDS[unit])),
      unit,
      seconds,
      minutes: Math.max(1, Math.ceil(seconds / 60))
    };
  }

  private normalizeNotificationIntervalUnit(value: string | null | undefined): AdminNotificationIntervalUnit | null {
    const normalized = `${value ?? ''}`.trim();
    return Object.values(INTERVAL_UNIT).includes(normalized as AdminNotificationIntervalUnit)
      ? normalized as AdminNotificationIntervalUnit
      : null;
  }

  private clampInteger(value: number | undefined, min: number, max: number, fallback: number): number {
    const parsed = Math.trunc(Number(value));
    if (!Number.isFinite(parsed)) {
      return fallback;
    }
    return Math.max(min, Math.min(max, parsed));
  }
}
