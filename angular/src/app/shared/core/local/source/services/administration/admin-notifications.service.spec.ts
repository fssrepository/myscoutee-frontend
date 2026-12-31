import { LocalFeedbackService } from '../feedback/feedback.service';
import { LocalCommunityAnnouncementsService } from '../community/community-announcements.service';
import { LocalCommunityCasesService } from '../community/community-cases.service';
import { COMMUNITY_BASE_GROUP_ID } from '../../../../contracts/groups/group-type';
import { LocalContentModerationRepository } from '../../repositories/content/content-moderation.repository';
import { LocalAdminAffinityGraphRepository } from '../../repositories/affinity/admin-affinity-graph.repository';
import { LocalAdminStatsRepository } from '../../repositories/administration/admin-stats.repository';
import { TestBed } from '@angular/core/testing';

import { RouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/route-delay.service';
import type { AdminNotificationCenterState, AdminNotificationRule } from '../../../../contracts/administration/admin.interface';
import { AdminNotificationsSeedBuilder } from '../../../seed/builders/admin/admin-notifications-seed.builder';
import { LocalAdminNotificationsRepository } from '../../repositories/administration/admin-notifications.repository';
import { LocalAdminNotificationsService } from './admin-notifications.service';
import { LocalEventsService } from '../events/events.service';

describe('LocalAdminNotificationsService', () => {
  const whenReady = vi.fn();
  const readStore = vi.fn();
  const writeStore = vi.fn();
  const waitForRouteDelay = vi.fn();
  let stored: AdminNotificationCenterState;
  const purgeExpiredCheckoutBaskets = vi.fn();

  const drain = vi.fn();
  const closeDue = vi.fn();
  const expireVoteCounters = vi.fn();
  const createScheduledCases = vi.fn();
  const approveDue = vi.fn();
  const buildAndWriteGraphSnapshot = vi.fn();
  const readGroupSnapshot = vi.fn();
  const refreshGroup = vi.fn();
  const groupIds = vi.fn();
  const job = (key: string) => stored.rules.find(item => item.ruleKey === key)!;

  beforeEach(() => {
    groupIds.mockReset().mockResolvedValue([null]);
    drain.mockReset();
    expireVoteCounters.mockReset();
    closeDue.mockReset().mockResolvedValue(4);
    createScheduledCases.mockReset().mockResolvedValue(2);
    approveDue.mockReset().mockResolvedValue(7);
    buildAndWriteGraphSnapshot.mockReset().mockResolvedValue({ nodes: [1, 2, 3] });
    readGroupSnapshot.mockReset().mockResolvedValue({ nodes: [1] });
    refreshGroup.mockReset();
    stored = AdminNotificationsSeedBuilder.buildDefaultNotificationCenter();
    purgeExpiredCheckoutBaskets.mockReset().mockResolvedValue(3);
    whenReady.mockReset().mockResolvedValue(undefined);
    readStore.mockReset().mockImplementation(async () => stored);
    writeStore.mockReset().mockImplementation(async (next: AdminNotificationCenterState) => {
      stored = next;
    });
    waitForRouteDelay.mockReset().mockResolvedValue(undefined);
    TestBed.configureTestingModule({
      providers: [
        LocalAdminNotificationsService,
        { provide: LocalFeedbackService, useValue: { drain } },
        { provide: LocalCommunityAnnouncementsService, useValue: { expireVoteCounters, closeDue } },
        { provide: LocalCommunityCasesService, useValue: { createScheduledCases } },
        { provide: LocalContentModerationRepository, useValue: { approveDue } },
        { provide: LocalAdminAffinityGraphRepository, useValue: { buildAndWriteGraphSnapshot, readGroupSnapshot } },
        { provide: LocalAdminStatsRepository, useValue: { refreshGroup } },
        { provide: LocalEventsService, useValue: { purgeExpiredCheckoutBaskets } },
        {
          provide: LocalAdminNotificationsRepository,
          useValue: { whenReady, readStore, writeStore, updateRule: async (key: string, update: (rule: AdminNotificationRule) => AdminNotificationRule) => {
            stored = { ...stored, rules: stored.rules.map(rule => rule.ruleKey === key ? update(rule) : rule) };
          }, groupForAdmin: () => null, groupIds }
        },
        {
          provide: RouteDelayService,
          useValue: { waitForRouteDelay }
        }
      ]
    });
  });

  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('runs the actual checkout purge and records its count rather than a demo count', async () => {
    const service = TestBed.inject(LocalAdminNotificationsService);
    stored.rules.find(rule => rule.ruleKey === 'event-checkout-basket-purge')!.manualRunEnabled = true;
    const result = await service.runNotificationRule('event-checkout-basket-purge', 'admin');
    expect(purgeExpiredCheckoutBaskets).toHaveBeenCalledOnce();
    expect(result.affectedCount).toBe(3);
    expect(result.status).toBe('completed');
    expect(stored.rules.find(rule => rule.ruleKey === result.ruleKey)?.runHistory?.[0].processedCount).toBe(3);
  });

  it('honors the saved purge schedule and does not report failures as success', async () => {
    const service = TestBed.inject(LocalAdminNotificationsService);
    const rule = stored.rules.find(item => item.ruleKey === 'event-checkout-basket-purge')!;
    rule.enabled = true;
    rule.scheduleSlots = [];
    rule.timing = { ...rule.timing, mode: 'interval', intervalSeconds: 60 };
    rule.runState.lastRunAtIso = new Date().toISOString();
    await service.runCheckoutPurgeTick();
    expect(purgeExpiredCheckoutBaskets).not.toHaveBeenCalled();
    rule.runState.lastRunAtIso = '2000-01-01T00:00:00Z';
    purgeExpiredCheckoutBaskets.mockRejectedValueOnce(new Error('Storage failed'));
    await service.runCheckoutPurgeTick();
    const saved = stored.rules.find(item => item.ruleKey === rule.ruleKey)!;
    expect(saved.runState.lastRunStatus).toBe('failed');
    expect(saved.runHistory?.[0].trigger).toBe('scheduled');
  });

  it('offers independent weekly rooms with the same Wednesday slot', () => {
    const rules = stored.rules.filter(rule => ['event-random-groups', 'event-met-groups'].includes(rule.ruleKey));
    expect(rules).toHaveLength(2);
    for (const rule of rules) {
      expect(rule.scheduleSlots).toMatchObject([{ frequency: 'weekly', time: '03:00', dayOfWeek: 3, timezone: 'UTC' }]);
      expect(rule.parameters?.find(p => p.key.endsWith('.minRoomSize'))?.numberValue).toBe(6);
      expect(rule.parameters?.find(p => p.key.endsWith('.maxRoomSize'))?.numberValue).toBe(6);
      expect(rule.parameters?.find(p => p.key.endsWith('.requireGenderBalance'))).toMatchObject({ textValue: 'true', readOnly: true });
      expect(rule.parameters?.some(p => p.key.endsWith('.excludeAfterSecondMeeting'))).toBe(rule.ruleKey === 'event-met-groups');
    }
  });

  it('returns local bucket results and counts through the same contract as HTTP', async () => {
    stored.rules.find(rule => rule.ruleKey === 'event-random-groups')!.enabled = false;
    const state = await TestBed.inject(LocalAdminNotificationsService)
      .loadNotificationCenter({ filter: 'suspended', skipDemoDelay: true });

    expect(state.rules.map(rule => rule.ruleKey)).toEqual(['event-random-groups']);
    expect(state.filterCounts).toEqual({
      all: 24,
      active: 23,
      suspended: 1,
      running: 0,
      failed: 0
    });
  });

  it('merges a filtered save into the full store and reloads every nested value', async () => {
    const service = TestBed.inject(LocalAdminNotificationsService);
    const original = stored.rules.find(rule => rule.ruleKey === 'event-random-groups');
    expect(original).toBeDefined();
    const updated = completeRule(original!);

    const filtered = await service.saveNotificationCenter(
      [updated],
      'admin-1',
      { filter: 'suspended', skipDemoDelay: true }
    );
    const reloaded = await service.loadNotificationCenter({ filter: 'all', skipDemoDelay: true });

    expect(filtered.rules).toEqual([updated]);
    expect(reloaded.rules).toHaveLength(24);
    expect(reloaded.rules.find(rule => rule.ruleKey === updated.ruleKey)).toEqual(updated);
    expect(stored.rules).toHaveLength(24);
    expect(writeStore).toHaveBeenCalledOnce();
  });

  it('loads saved daily interval state by rule key for polling fallback', async () => {
    const rule = stored.rules.find(item => item.ruleKey === 'event-random-groups')!;
    rule.enabled = true;
    rule.scheduleSlots = [];
    rule.timing = { ...rule.timing, mode: 'interval', intervalAmount: 1, intervalUnit: 'days' };
    rule.runState = {
      ...rule.runState,
      currentStatus: 'completed',
      progressPercent: 100,
      finishedAtIso: '2026-07-25T00:40:32.000Z',
      lastRunAtIso: '2026-07-25T00:40:32.000Z',
      lastRunStatus: 'completed'
    };

    const runtime = await TestBed.inject(LocalAdminNotificationsService)
      .loadNotificationRuleRuntime(rule.ruleKey);

    expect(runtime?.runState).toEqual({
      ...rule.runState,
      nextRunAtIso: '2026-07-26T00:40:32.000Z'
    });
  });

  it('leaves weekly rooms on their schedule without adding a daily interval', async () => {
    const rule = stored.rules.find(item => item.ruleKey === 'event-random-groups')!;
    rule.enabled = true;
    rule.runState.lastRunAtIso = '2026-07-25T00:40:32.000Z';
    const runtime = await TestBed.inject(LocalAdminNotificationsService).loadNotificationRuleRuntime(rule.ruleKey);
    expect(runtime?.runState).toEqual({ ...rule.runState, nextRunAtIso: '' });
  });

  it('projects the next interval run in the local service layer', async () => {
    const rule = stored.rules.find(item => item.ruleKey === 'event-random-groups')!;
    rule.enabled = true;
    rule.scheduleSlots = [];
    rule.timing = {
      ...rule.timing,
      mode: 'interval',
      intervalAmount: 1,
      intervalUnit: 'minutes',
      intervalSeconds: 60,
      intervalMinutes: 1
    };
    rule.runState = {
      ...rule.runState,
      lastRunAtIso: '2026-09-02T06:49:51.458Z'
    };

    const runtime = await TestBed.inject(LocalAdminNotificationsService)
      .loadNotificationRuleRuntime(rule.ruleKey);

    expect(runtime?.runState.nextRunAtIso).toBe('2026-09-02T06:50:00.000Z');
  });
  it('records a manual run without undoing a concurrent change to another job', async () => {
    const service = TestBed.inject(LocalAdminNotificationsService);
    const target = stored.rules.find(item => item.ruleKey === 'event-met-groups')!;
    const other = stored.rules.find(item => item.ruleKey === 'admin-telemetry')!;
    readStore.mockImplementationOnce(async () => {
      const snapshot = stored;
      stored = { ...stored, rules: stored.rules.map(rule => rule === other ? { ...rule, enabled: false } : rule) };
      return snapshot;
    });

    expect(await service.runNotificationRule(target.ruleKey)).toMatchObject({ status: 'completed', affectedCount: 1 });
    expect(stored.rules.find(item => item.ruleKey === other.ruleKey)?.enabled).toBe(false);
    expect(stored.rules.find(item => item.ruleKey === target.ruleKey)?.runHistory?.[0])
      .toMatchObject({ trigger: 'manual', runnerUser: 'demo-admin', processedCount: 1 });
  });

  it('only closes and schedules due community jobs in the community group', async () => {
    const service = TestBed.inject(LocalAdminNotificationsService);
    await service.runCommunityTasksTick();
    expect(drain).toHaveBeenCalledOnce();
    expect(expireVoteCounters).toHaveBeenCalledOnce();
    expect(readStore).not.toHaveBeenCalled();

    groupIds.mockResolvedValue([null, COMMUNITY_BASE_GROUP_ID]);
    stored = AdminNotificationsSeedBuilder.buildScopedNotificationCenter().baseGroups[COMMUNITY_BASE_GROUP_ID];
    const cases = job('community-scheduled-cases');
    cases.enabled = false;
    await service.runCommunityTasksTick();
    expect(closeDue).toHaveBeenCalledWith(COMMUNITY_BASE_GROUP_ID);
    expect(createScheduledCases).not.toHaveBeenCalled();
    expect(job('community-voting-close').runHistory[0]).toMatchObject({ trigger: 'scheduled', processedCount: 4 });
    cases.enabled = true;
    cases.timing.mode = 'manual';
    job('community-voting-close').runState.lastRunAtIso = '2100-01-01T00:00:00Z';
    await service.runCommunityTasksTick();
    expect(createScheduledCases).not.toHaveBeenCalled();
    cases.timing.mode = 'interval';
    await service.runCommunityTasksTick();
    expect(createScheduledCases).toHaveBeenCalledWith(COMMUNITY_BASE_GROUP_ID);
    expect(job(cases.ruleKey).runState.lastRunCount).toBe(2);
    expect(closeDue).toHaveBeenCalledOnce();
  });

  it('skips duplicate projections, records failures and releases the job for retry', async () => {
    const service = TestBed.inject(LocalAdminNotificationsService);
    const key = 'affinity-graph-layout';
    job(key).manualRunEnabled = true;
    buildAndWriteGraphSnapshot.mockImplementationOnce(async () => {
      expect((await service.runNotificationRule(key)).status).toBe('skipped');
      throw new Error('graph failed');
    }).mockRejectedValueOnce('offline');
    expect(await service.runNotificationRule(key)).toMatchObject({ status: 'failed', detail: 'graph failed' });
    expect(await service.runNotificationRule(key)).toMatchObject({ status: 'failed', detail: 'offline' });
    expect(await service.runNotificationRule(key)).toMatchObject({ status: 'completed', affectedCount: 3 });
    expect(buildAndWriteGraphSnapshot).toHaveBeenCalledTimes(3);
    expect(job(key).runHistory.slice(0, 3).map(entry => entry.detail)).toEqual(['', 'offline', 'graph failed']);
  });

  it('refreshes telemetry from the current snapshot and honors the next due time', async () => {
    const service = TestBed.inject(LocalAdminNotificationsService);
    const rule = job('admin-telemetry');
    const graph = job('affinity-graph-layout');
    graph.timing.mode = 'manual';
    rule.runState.lastRunAtIso = '';
    await service.runStatsTick();
    expect(refreshGroup).toHaveBeenCalledWith(null, { nodes: [1] });
    job(rule.ruleKey).runState.lastRunAtIso = '2100-01-01T00:00:00Z';
    await service.runStatsTick();
    expect(refreshGroup).toHaveBeenCalledOnce();
    expect(buildAndWriteGraphSnapshot).not.toHaveBeenCalled();
  });

  it('guards approval until the interval elapses, including while a previous tick is running', async () => {
    const service = TestBed.inject(LocalAdminNotificationsService);
    const rule = job('content-auto-approve');
    rule.enabled = false;
    await service.runContentApprovalTick();
    rule.enabled = true;
    rule.timing.mode = 'manual';
    await service.runContentApprovalTick();
    rule.timing = { ...rule.timing, mode: 'interval', intervalSeconds: null, intervalMinutes: 5 };
    rule.runState.lastRunAtIso = new Date().toISOString();
    await service.runContentApprovalTick();
    expect(approveDue).not.toHaveBeenCalled();
    rule.runState.lastRunAtIso = '';
    rule.timing.intervalMinutes = 0;
    approveDue.mockImplementationOnce(async () => {
      await service.runContentApprovalTick();
      return 7;
    });
    await service.runContentApprovalTick();
    expect(approveDue).toHaveBeenCalledOnce();
    expect(job(rule.ruleKey).runHistory[0]).toMatchObject({ status: 'completed', processedCount: 7 });
    job(rule.ruleKey).runState.lastRunAtIso = 'invalid';
    job(rule.ruleKey).timing.intervalSeconds = 30;
    approveDue.mockRejectedValueOnce(new Error('offline'));
    await service.runContentApprovalTick();
    expect(job(rule.ruleKey).runState).toMatchObject({ lastRunStatus: 'failed', lastRunDetail: 'moderation.failed' });
  });

  it('skips disabled, manual and concurrent purge ticks and handles legacy intervals', async () => {
    const service = TestBed.inject(LocalAdminNotificationsService);
    const rule = job('event-checkout-basket-purge');
    rule.enabled = false;
    await service.runCheckoutPurgeTick();
    rule.enabled = true;
    rule.timing.mode = 'manual';
    await service.runCheckoutPurgeTick();
    rule.timing = { ...rule.timing, mode: 'interval', intervalSeconds: null, intervalMinutes: 3 };
    rule.runState.lastRunAtIso = new Date().toISOString();
    await service.runCheckoutPurgeTick();
    expect(purgeExpiredCheckoutBaskets).not.toHaveBeenCalled();
    rule.manualRunEnabled = true;
    rule.timing.intervalMinutes = 0;
    rule.runState.lastRunAtIso = '';
    purgeExpiredCheckoutBaskets.mockImplementationOnce(async () => {
      await service.runCheckoutPurgeTick();
      expect((await service.runNotificationRule(rule.ruleKey)).status).toBe('skipped');
      throw 'purge interrupted';
    });
    await service.runCheckoutPurgeTick();
    expect(purgeExpiredCheckoutBaskets).toHaveBeenCalledOnce();
    expect(job(rule.ruleKey).runHistory[0]).toMatchObject({ status: 'failed', detail: 'purge interrupted' });
  });

  it('filters scheduled jobs by runtime status, counts running jobs as active and keeps actions under All', async () => {
    const service = TestBed.inject(LocalAdminNotificationsService);
    const [running, failed, disabled, action, ready] = stored.rules;
    running.runState.currentStatus = ' RUNNING ';
    failed.runState.lastRunStatus = 'Missed';
    disabled.enabled = false;
    action.triggerKind = 'action';
    Reflect.deleteProperty(ready.runState, 'currentStatus');
    stored.rules = [running, failed, disabled, action, ready];
    const state = await service.loadNotificationCenter();
    expect(state.rules).toHaveLength(5);
    expect(state.filterCounts).toEqual({ all: 4, active: 2, suspended: 1, running: 1, failed: 1 });
    expect(waitForRouteDelay).toHaveBeenCalledWith('/admin/notifications', undefined, expect.any(String));
    for (const filter of ['running', 'active', 'failed'] as const) {
      const expected = { running: [running], active: [running, ready], failed: [failed] };
      const result = await service.loadNotificationCenter({ filter, skipDemoDelay: true });
      expect(result.rules.map(rule => rule.ruleKey)).toEqual(expected[filter].map(rule => rule.ruleKey));
    }
  });

  it('propagates unavailable storage and failed route delays', async () => {
    const service = TestBed.inject(LocalAdminNotificationsService);
    readStore.mockResolvedValueOnce(null);
    await expect(service.loadNotificationCenter()).rejects.toThrow('not bootstrapped');
    waitForRouteDelay.mockRejectedValueOnce(new Error('interrupted'));
    await expect(service.loadNotificationCenter()).rejects.toThrow('interrupted');
  });

  it('keeps polling local, handles missing keys and skips disabled or automatic jobs', async () => {
    const service = TestBed.inject(LocalAdminNotificationsService);
    const listener = vi.fn();
    const unsubscribe = service.subscribeNotificationRuleUpdates(null, listener);
    const empty = null as unknown as string;
    expect(await service.loadNotificationRuleRuntime(empty)).toBeNull();
    expect(readStore).not.toHaveBeenCalled();
    expect(await service.loadNotificationRuleRuntime('removed')).toBeNull();
    expect(await service.runNotificationRule(empty)).toMatchObject({ label: '', status: 'skipped' });
    const automatic = job('admin-telemetry');
    expect(await service.runNotificationRule(automatic.ruleKey)).toMatchObject({ label: automatic.label, status: 'skipped' });
    const room = job('event-met-groups');
    room.enabled = false;
    expect((await service.runNotificationRule(room.ruleKey)).status).toBe('skipped');
    unsubscribe();
    expect(listener).not.toHaveBeenCalled();
    expect(writeStore).not.toHaveBeenCalled();
  });

  it('honors seconds-only schedules and uses one minute when the interval is missing', async () => {
    const service = TestBed.inject(LocalAdminNotificationsService);
    const rule = job('admin-telemetry');
    rule.timing = { ...rule.timing, mode: 'interval', intervalAmount: null, intervalUnit: null, intervalSeconds: 30 };
    rule.runState.lastRunAtIso = '2026-07-25T00:01:05.000Z';
    expect((await service.loadNotificationRuleRuntime(rule.ruleKey))?.runState.nextRunAtIso).toBe('2026-07-25T00:01:35.000Z');
    rule.timing.intervalSeconds = null;
    expect((await service.loadNotificationRuleRuntime(rule.ruleKey))?.runState.nextRunAtIso).toBe('2026-07-25T00:02:05.000Z');
  });

  it.each([
    ['event-random-groups', 1], ['event-auto-inviter', 3], ['event-tournament-review', 2],
    ['event-counter-expiry', 6], ['notification-outbox', 12], ['affinity-recompute', 8],
    ['scheduled-messages', 4], ['account-purge', 1], ['payment-exchange-rates', 0]
  ] as const)('records the configured demo count for %s when manually enabled', async (key, count) => {
    const service = TestBed.inject(LocalAdminNotificationsService);
    job(key).manualRunEnabled = true;
    const result = await service.runNotificationRule(key, ' operator ');
    expect(result).toMatchObject({ status: 'completed', affectedCount: count, label: job(key).label });
    expect(job(key).runState).toMatchObject({ lastRunCount: count, lastRunUser: 'operator' });
    expect(job(key).updatedUser).toBe('operator');
    expect(readStore).toHaveBeenCalledOnce();
  });

  it('starts a missing history on an action and retains only the twelve latest runs', async () => {
    const service = TestBed.inject(LocalAdminNotificationsService);
    const rule = job('event-met-groups');
    rule.triggerKind = 'action';
    Reflect.deleteProperty(rule, 'runHistory');
    for (let i = 0; i < 13; i++) await service.runNotificationRule(rule.ruleKey, 'operator-' + i);
    const history = job(rule.ruleKey).runHistory;
    expect(history).toHaveLength(12);
    expect(history[0]).toMatchObject({ processedCount: 0, runnerUser: 'operator-12' });
    expect(history.at(-1)?.runnerUser).toBe('operator-1');
  });

});

function completeRule(base: AdminNotificationRule): AdminNotificationRule {
  return {
    ...base,
    enabled: false,
    channels: {
      pushEnabled: true,
      emailEnabled: true,
      inAppEnabled: true,
      supportChatEnabled: true
    },
    timing: {
      mode: 'interval',
      delayMinutes: 7,
      intervalMinutes: 20160,
      intervalSeconds: 1209600,
      intervalAmount: 2,
      intervalUnit: 'weeks',
      month: 11,
      dayOfMonth: 23,
      time: '14:35',
      timezone: 'Europe/Bratislava',
      cronExpression: '@every 2 weeks @ 14:35'
    },
    scheduleSlots: [{
      id: 'slot-complete',
      frequency: 'bi-weekly',
      date: '2026-07-20',
      dayOfWeek: 4,
      time: '14:35',
      timezone: 'Europe/Bratislava',
      cronExpression: '0 35 14 ? * 5',
      actionKey: 'event.scheduler.random-groups',
      enabled: true
    }],
    parameters: [
      {
        key: 'jobs.process.randomGroups.minRoomSize',
        label: 'Min room size',
        labelKey: 'admin.params.field.jobs.process.randomGroups.minRoomSize',
        group: 'Matched rooms',
        groupKey: 'admin.params.group.matched.rooms',
        valueType: 'number',
        numberValue: 3.5,
        textValue: null,
        unit: 'users',
        options: [],
        strategy: 'balanced',
        strategyKey: 'admin.params.strategy.balanced',
        readOnly: false
      },
      {
        key: 'jobs.process.randomGroups.strategy',
        label: 'Strategy',
        labelKey: 'admin.params.field.jobs.process.randomGroups.strategy',
        group: 'Matched rooms',
        groupKey: 'admin.params.group.matched.rooms',
        valueType: 'text',
        numberValue: null,
        textValue: 'affinity',
        unit: '',
        options: [{
          value: 'affinity',
          label: 'Affinity',
          labelKey: 'admin.params.strategy.affinity'
        }],
        strategy: 'affinity',
        strategyKey: 'admin.params.strategy.affinity',
        readOnly: false
      }
    ],
    message: {
      pushTitle: 'Push title',
      pushBody: 'Push body',
      emailTemplateKey: 'job-complete',
      emailSubject: 'Email subject',
      emailBody: 'Email body',
      ctaPath: '/admin/jobs'
    }
  };
}
