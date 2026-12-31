import { INTERVAL_UNIT_SECONDS } from '../../../../base/builders/administration/admin-configuration.builder';
import { LocalFeedbackService } from '../feedback/feedback.service';
import { LocalCommunityAnnouncementsService } from '../community/community-announcements.service';
import { LocalCommunityCasesService } from '../community/community-cases.service';
import { COMMUNITY_BASE_GROUP_ID } from '../../../../contracts/groups/group-type';
import { LocalContentModerationRepository } from '../../repositories/content/content-moderation.repository';
import { Injectable, inject } from '@angular/core';

import type {
  AdminNotificationCenterState,
  AdminNotificationProcessFilter,
  AdminNotificationRule,
  AdminNotificationRuleLiveEvent,
  AdminNotificationRunHistoryEntry,
  AdminNotificationRunResult
} from '../../../../contracts/administration/admin.interface';
import { LocalAdminNotificationsRepository } from '../../repositories/administration/admin-notifications.repository';
import { LocalRouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/local/source/services/platform/route-delay.service';
import { LocalEventsService } from '../events/events.service';
import { LocalAdminAffinityGraphRepository } from '../../repositories/affinity/admin-affinity-graph.repository';
import { LocalAdminStatsRepository } from '../../repositories/administration/admin-stats.repository';

const ADMIN_NOTIFICATION_LOAD_ROUTE = '/admin/notifications';
const ADMIN_NOTIFICATION_SAVE_ROUTE = '/admin/notifications/save';
const ADMIN_NOTIFICATION_RUN_ROUTE = '/admin/notifications/run';
const PROCESS_FILTER_ALL = 'all';
const PROCESS_FILTER_ACTIVE = 'active';
const PROCESS_FILTER_SUSPENDED = 'suspended';
const PROCESS_FILTER_RUNNING = 'running';
const PROCESS_FILTER_FAILED = 'failed';
const PROCESS_PROBLEM_STATUSES = new Set(['failed', 'error', 'missed', 'skipped']);
export interface LocalAdminNotificationDelayOptions {
  skipDemoDelay?: boolean;
  filter?: AdminNotificationProcessFilter | null;
}

@Injectable({
  providedIn: 'root'
})
export class LocalAdminNotificationsService extends LocalRouteDelayService {
  private readonly feedbackEvaluation = inject(LocalFeedbackService);
  private readonly repository = inject(LocalAdminNotificationsRepository);
  private readonly moderation = inject(LocalContentModerationRepository);
  private readonly moderationRunning = new Set<string | null>();
  private readonly checkoutPurgeRunning = new Set<string | null>();
  private readonly events = inject(LocalEventsService);
  private readonly graph = inject(LocalAdminAffinityGraphRepository);
  private readonly announcements = inject(LocalCommunityAnnouncementsService);
  private readonly communityCases = inject(LocalCommunityCasesService);
  private readonly stats = inject(LocalAdminStatsRepository);
  private readonly projectionRunning = new Set<string>();

  async runStatsTick(): Promise<void> {
    for (const groupId of await this.repository.groupIds()) {
      for (const key of ['affinity-graph-layout', 'admin-telemetry']) {
        const state = await this.readNotificationCenter(groupId);
        const rule = state.rules.find(item => item.ruleKey === key);
        if (!rule?.enabled || rule.timing?.mode !== 'interval' || Date.parse(this.nextRunAtIso(rule)) > Date.now()) continue;
        await this.runProjection(rule, key, 'scheduled', groupId);
      }
    }
  }

  async runCommunityTasksTick(): Promise<void> {
    await this.feedbackEvaluation.drain();
    await this.announcements.expireVoteCounters();
    if (!(await this.repository.groupIds()).includes(COMMUNITY_BASE_GROUP_ID)) return;
    const state = await this.readNotificationCenter(COMMUNITY_BASE_GROUP_ID);
    for (const rule of state.rules.filter(item => ['community-scheduled-cases', 'community-voting-close'].includes(item.ruleKey))) {
      if (!rule.enabled || rule.timing?.mode !== 'interval' || Date.parse(this.nextRunAtIso(rule)) > Date.now()) continue;
      await this.runProjection(rule, rule.ruleKey, 'scheduled', COMMUNITY_BASE_GROUP_ID);
    }
  }

  private async runProjection(rule: AdminNotificationRule, runnerUser: string, trigger: 'manual' | 'scheduled', groupId: string | null): Promise<AdminNotificationRunResult> {
    const key = `${groupId ?? 'dating'}:${rule.ruleKey}`;
    if (this.projectionRunning.has(key)) return { ruleKey: rule.ruleKey, label: rule.label, affectedCount: 0,
      status: 'skipped', detail: '', ranAtIso: new Date().toISOString() };
    this.projectionRunning.add(key);
    const start = Date.now(), startedAtIso = new Date(start).toISOString();
    let count = 0, status = 'completed', detail = '';
    try {
      try {
        if (rule.ruleKey === 'affinity-graph-layout') count = (await this.graph.buildAndWriteGraphSnapshot(groupId)).nodes.length;
        else if (rule.ruleKey === 'community-voting-close') count = await this.announcements.closeDue(groupId);
        else if (rule.ruleKey === 'community-scheduled-cases') count = await this.communityCases.createScheduledCases(groupId);
        else await this.stats.refreshGroup(groupId, await this.graph.readGroupSnapshot(groupId));
      } catch (error) { status = 'failed'; detail = error instanceof Error ? error.message : String(error); }
      const finishedAtIso = new Date().toISOString(), durationMillis = Date.now() - start;
      return await this.recordRun(rule, groupId, {
        id: crypto.randomUUID(), trigger, runnerUser, startedAtIso, finishedAtIso, durationMillis,
        processedCount: count, status, detail
      });
    } finally { this.projectionRunning.delete(key); }
  }

  async runContentApprovalTick(): Promise<void> {
    for (const groupId of await this.repository.groupIds()) await this.runContentApprovalForGroup(groupId);
  }

  private async runContentApprovalForGroup(groupId: string | null): Promise<void> {
    if (this.moderationRunning.has(groupId)) return;
    this.moderationRunning.add(groupId);
    try {
      const state = await this.readNotificationCenter(groupId);
      const rule = state.rules.find(item => item.ruleKey === 'content-auto-approve');
      if (!rule?.enabled || rule.timing?.mode !== 'interval') return;
      const now = Date.now();
      const last = Date.parse(rule.runState.lastRunAtIso || '');
      const interval = Math.max(1, Number(rule.timing.intervalSeconds) || Number(rule.timing.intervalMinutes) * 60 || 60) * 1000;
      if (Number.isFinite(last) && last + interval > now) return;
      let count = 0, status = 'completed', detail = 'admin.jobs.rule.content.autoApprove.completed';
      try { count = await this.moderation.approveDue(now, groupId); }
      catch { status = 'failed'; detail = 'moderation.failed'; }
      const finishedAtIso = new Date().toISOString(), startedAtIso = new Date(now).toISOString();
      await this.recordRun(rule, groupId, {
        id: crypto.randomUUID(), trigger: 'scheduled', runnerUser: 'content-auto-approve',
        startedAtIso, finishedAtIso, durationMillis: Date.now() - now, processedCount: count, status, detail
      });
    } finally { this.moderationRunning.delete(groupId); }
  }

  async runCheckoutPurgeTick(): Promise<void> {
    for (const groupId of await this.repository.groupIds()) await this.runCheckoutPurgeForGroup(groupId);
  }

  private async runCheckoutPurgeForGroup(groupId: string | null): Promise<void> {
    if (this.checkoutPurgeRunning.has(groupId)) return;
    const state = await this.readNotificationCenter(groupId);
    const rule = state.rules.find(item => item.ruleKey === 'event-checkout-basket-purge');
    if (!rule?.enabled || rule.timing?.mode !== 'interval') return;
    const last = Date.parse(rule.runState.lastRunAtIso || '');
    const interval = Math.max(1, Number(rule.timing.intervalSeconds) || Number(rule.timing.intervalMinutes) * 60 || 60) * 1000;
    if (Number.isFinite(last) && last + interval > Date.now()) return;
    await this.runCheckoutPurge(rule, 'checkout-basket-purge', 'scheduled', groupId);
  }

  private async runCheckoutPurge(
    rule: AdminNotificationRule, runnerUser: string, trigger: 'manual' | 'scheduled', groupId: string | null
  ): Promise<AdminNotificationRunResult> {
    if (this.checkoutPurgeRunning.has(groupId)) return { ruleKey: rule.ruleKey, label: rule.label,
      affectedCount: 0, status: 'skipped', detail: '', ranAtIso: new Date().toISOString() };
    this.checkoutPurgeRunning.add(groupId);
    const started = Date.now(), startedAtIso = new Date(started).toISOString();
    let count = 0, status = 'completed', detail = '';
    try {
      try { count = await this.events.purgeExpiredCheckoutBaskets(started, groupId); }
      catch (error) { status = 'failed'; detail = error instanceof Error ? error.message : String(error); }
      const finishedAtIso = new Date().toISOString(), durationMillis = Date.now() - started;
      return await this.recordRun(rule, groupId, {
        id: crypto.randomUUID(), trigger, runnerUser, startedAtIso, finishedAtIso, durationMillis,
        processedCount: count, status, detail
      });
    } finally { this.checkoutPurgeRunning.delete(groupId); }
  }

  async loadNotificationCenter(options?: LocalAdminNotificationDelayOptions, adminUserId?: string | null): Promise<AdminNotificationCenterState> {
    const groupId = this.repository.groupForAdmin(adminUserId);
    const state = await this.withAdminNotificationDelay(
      this.readNotificationCenter(groupId),
      ADMIN_NOTIFICATION_LOAD_ROUTE,
      options
    );
    return this.applyProcessFilter(state, options?.filter);
  }

  async saveNotificationCenter(
    rules: readonly AdminNotificationRule[],
    adminUserId?: string | null,
    options?: LocalAdminNotificationDelayOptions
  ): Promise<AdminNotificationCenterState> {
    const groupId = this.repository.groupForAdmin(adminUserId);
    const existing = await this.readNotificationCenter(groupId);
    const incomingByKey = new Map(rules.map(rule => [rule.ruleKey, rule]));
    const mergedRules = existing.rules.map(rule => {
      const incoming = incomingByKey.get(rule.ruleKey);
      if (!incoming) return rule;
      incomingByKey.delete(rule.ruleKey);
      return this.withDerivedRuntime(incoming);
    });
    if (incomingByKey.size) throw new Error('Job is not seeded for this group.');
    const next: AdminNotificationCenterState = {
      rules: mergedRules,
      emailTemplates: existing.emailTemplates,
      filterCounts: this.processFilterCounts(mergedRules),
      updatedDate: new Date().toISOString()
    };
    await this.repository.writeStore(next, groupId);
    await this.waitForAdminNotificationDelay(ADMIN_NOTIFICATION_SAVE_ROUTE, options);
    return this.applyProcessFilter(next, options?.filter, next.filterCounts);
  }

  async runNotificationRule(
    ruleKey: string,
    adminUserId?: string | null
  ): Promise<AdminNotificationRunResult> {
    const normalizedRuleKey = `${ruleKey ?? ''}`.trim();
    const groupId = this.repository.groupForAdmin(adminUserId);
    const state = await this.readNotificationCenter(groupId);
    const selected = state.rules.find(rule => rule.ruleKey === normalizedRuleKey);
    const nowIso = new Date().toISOString();
    const runnerUser = adminUserId?.trim() || 'demo-admin';
    if (!selected || !selected.enabled || !selected.manualRunEnabled) return {
      ruleKey: normalizedRuleKey, label: selected?.label ?? normalizedRuleKey, affectedCount: 0,
      status: 'skipped', detail: 'admin.jobs.demo.action.driven', ranAtIso: nowIso
    };
    if (['affinity-graph-layout', 'admin-telemetry', 'community-scheduled-cases', 'community-voting-close'].includes(normalizedRuleKey)) return this.runProjection(selected, runnerUser, 'manual', groupId);
    const result = normalizedRuleKey === 'event-checkout-basket-purge'
      ? await this.runCheckoutPurge(selected, runnerUser, 'manual', groupId)
      : await this.recordRun(selected, groupId, {
          id: `run-${Date.now()}`, trigger: 'manual', runnerUser,
          startedAtIso: new Date(Date.now() - 1150).toISOString(), finishedAtIso: nowIso, durationMillis: 1150,
          processedCount: selected.triggerKind === 'scheduled_process' ? this.demoScheduledRunCount(normalizedRuleKey) : 0,
          status: 'completed', detail: 'admin.jobs.demo.run.recorded'
        }, { updatedDate: nowIso, updatedUser: runnerUser });
    await this.waitForRouteDelay(ADMIN_NOTIFICATION_RUN_ROUTE);
    return result;
  }

  private async recordRun(
    rule: AdminNotificationRule,
    groupId: string | null,
    entry: AdminNotificationRunHistoryEntry,
    audit?: Pick<AdminNotificationRule, 'updatedDate' | 'updatedUser'>
  ): Promise<AdminNotificationRunResult> {
    const { status, detail, startedAtIso, finishedAtIso, durationMillis, processedCount, runnerUser } = entry;
    await this.repository.updateRule(rule.ruleKey, item => ({
      ...item,
      ...audit,
      runState: {
        ...item.runState, currentStatus: status, progressPercent: 100, progressDetail: detail,
        startedAtIso, finishedAtIso, durationMillis, lastRunAtIso: finishedAtIso,
        lastRunStatus: status, lastRunDetail: detail, lastRunCount: processedCount, lastRunUser: runnerUser
      },
      runHistory: [entry, ...(item.runHistory ?? [])].slice(0, 12)
    }), groupId);
    return { ruleKey: rule.ruleKey, label: rule.label, affectedCount: processedCount, status, detail, ranAtIso: finishedAtIso };
  }

  async loadNotificationRuleRuntime(ruleKey: string, adminUserId?: string | null): Promise<AdminNotificationRule | null> {
    const groupId = this.repository.groupForAdmin(adminUserId);
    const normalizedRuleKey = `${ruleKey ?? ''}`.trim();
    if (!normalizedRuleKey) {
      return null;
    }
    const state = await this.readNotificationCenter(groupId);
    return state.rules.find(rule => rule.ruleKey === normalizedRuleKey) ?? null;
  }

  subscribeNotificationRuleUpdates(
    _adminUserId: string | null | undefined,
    _onEvent: (event: AdminNotificationRuleLiveEvent) => void
  ): () => void {
    return () => {};
  }

  private async readNotificationCenter(groupId: string | null = null): Promise<AdminNotificationCenterState> {
    await this.repository.whenReady();
    const existing = await this.repository.readStore(groupId);
    if (!existing?.rules?.length) {
      throw new Error('Demo notification center is not bootstrapped.');
    }
    return {
      ...existing,
      rules: existing.rules.map(rule => this.withDerivedRuntime(rule))
    };
  }

  private withDerivedRuntime(rule: AdminNotificationRule): AdminNotificationRule {
    return {
      ...rule,
      runState: {
        ...rule.runState,
        nextRunAtIso: this.nextRunAtIso(rule)
      }
    };
  }

  private nextRunAtIso(rule: AdminNotificationRule): string {
    if (!rule.enabled || rule.timing?.mode !== 'interval' || rule.scheduleSlots?.length) {
      return '';
    }
    const amount = Math.max(1, Math.trunc(Number(rule.timing.intervalAmount) || 1));
    const unit = rule.timing.intervalUnit;
    const seconds = (unit && INTERVAL_UNIT_SECONDS[unit]) || Math.max(1, Math.trunc(Number(rule.timing.intervalSeconds) || 60));
    const lastRunAt = Date.parse(rule.runState?.lastRunAtIso || '');
    if (!Number.isFinite(lastRunAt)) return new Date().toISOString();
    let base = lastRunAt;
    if (unit === 'minutes') base -= base % 60_000;
    return new Date(base + amount * seconds * 1000).toISOString();
  }

  private applyProcessFilter(
    state: AdminNotificationCenterState,
    filter: AdminNotificationProcessFilter | null | undefined,
    filterCounts = this.processFilterCounts(state.rules)
  ): AdminNotificationCenterState {
    const rules = state.rules;
    const normalizedFilter = this.normalizeProcessFilter(filter);
    return {
      ...state,
      filterCounts,
      rules: normalizedFilter === PROCESS_FILTER_ALL
        ? rules
        : rules.filter(rule => this.matchesProcessFilter(rule, normalizedFilter))
    };
  }

  private processFilterCounts(rules: readonly AdminNotificationRule[]): Record<string, number> {
    const counts = { all: 0, active: 0, suspended: 0, running: 0, failed: 0 };
    for (const rule of rules) {
      if (rule.triggerKind !== 'scheduled_process') continue;
      counts.all++;
      const status = this.processStatusKind(rule);
      if (rule.enabled && status !== PROCESS_FILTER_FAILED) counts.active++;
      if (status !== 'ready') counts[status]++;
    }
    return counts;
  }

  private matchesProcessFilter(rule: AdminNotificationRule, filter: AdminNotificationProcessFilter): boolean {
    if (rule.triggerKind !== 'scheduled_process') return false;
    const status = this.processStatusKind(rule);
    return filter === PROCESS_FILTER_ACTIVE ? rule.enabled && status !== PROCESS_FILTER_FAILED : status === filter;
  }

  private processStatusKind(rule: AdminNotificationRule): 'suspended' | 'running' | 'failed' | 'ready' {
    const currentStatus = `${rule.runState?.currentStatus ?? ''}`.trim().toLowerCase();
    if (currentStatus === PROCESS_FILTER_RUNNING) {
      return PROCESS_FILTER_RUNNING;
    }
    const lastStatus = `${rule.runState?.lastRunStatus || currentStatus}`.trim().toLowerCase();
    if (PROCESS_PROBLEM_STATUSES.has(lastStatus)) {
      return PROCESS_FILTER_FAILED;
    }
    if (!rule.enabled || currentStatus === PROCESS_FILTER_SUSPENDED) {
      return PROCESS_FILTER_SUSPENDED;
    }
    return 'ready';
  }

  private normalizeProcessFilter(
    filter: AdminNotificationProcessFilter | null | undefined
  ): AdminNotificationProcessFilter {
    return [
      PROCESS_FILTER_ACTIVE,
      PROCESS_FILTER_SUSPENDED,
      PROCESS_FILTER_RUNNING,
      PROCESS_FILTER_FAILED
    ].includes(filter as AdminNotificationProcessFilter)
      ? filter as AdminNotificationProcessFilter
      : PROCESS_FILTER_ALL;
  }

  private async withAdminNotificationDelay<T>(
    work: Promise<T>,
    route: string,
    options?: LocalAdminNotificationDelayOptions
  ): Promise<T> {
    if (options?.skipDemoDelay === true) {
      return await work;
    }
    const delay = this.waitForRouteDelay(route);
    try {
      const [result] = await Promise.all([work, delay]);
      return result;
    } catch (error) {
      await delay.catch(() => undefined);
      throw error;
    }
  }

  private async waitForAdminNotificationDelay(
    route: string,
    options?: LocalAdminNotificationDelayOptions
  ): Promise<void> {
    if (options?.skipDemoDelay === true) {
      return;
    }
    await this.waitForRouteDelay(route);
  }

  private demoScheduledRunCount(ruleKey: string): number {
    switch (ruleKey) {
      case 'event-random-groups':
      case 'event-met-groups':
        return 1;
      case 'event-auto-inviter':
        return 3;
      case 'event-tournament-review':
        return 2;
      case 'event-counter-expiry':
        return 6;
      case 'notification-outbox':
        return 12;
      case 'affinity-recompute':
        return 8;
      case 'scheduled-messages':
        return 4;
      case 'account-purge':
        return 1;
      default:
        return 0;
    }
  }
}
