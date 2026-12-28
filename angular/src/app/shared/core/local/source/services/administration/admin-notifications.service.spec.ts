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

  beforeEach(() => {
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
        { provide: LocalEventsService, useValue: { purgeExpiredCheckoutBaskets } },
        {
          provide: LocalAdminNotificationsRepository,
          useValue: { whenReady, readStore, writeStore, updateRule: async (key: string, update: (rule: AdminNotificationRule) => AdminNotificationRule) => {
            stored = { ...stored, rules: stored.rules.map(rule => rule.ruleKey === key ? update(rule) : rule) };
          }, groupForAdmin: () => null, groupIds: async () => [null] }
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
      expect(rule.parameters?.find(p => p.key.endsWith('.requireGenderBalance'))?.textValue).toBe('true');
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
