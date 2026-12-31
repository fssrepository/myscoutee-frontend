import { TestBed } from '@angular/core/testing';
import { RouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/route-delay.service';
import { TRANSPORT_ADAPTERS, LOCAL_ADAPTER } from '../../product-adapters';
import { RouteIntervalSchedulerService } from '../platform/route-interval-scheduler.service';
import { AdminNotificationsService } from './admin-notifications.service';
import { LocalAdminNotificationsService } from '../../../local/source/services/administration/admin-notifications.service';

describe('Admin notification adapter call compatibility', () => {
  function fixture(mode: 'local' | 'http') {
    const local = Object.assign(Object.create(LocalAdminNotificationsService.prototype), {
      loadNotificationCenter: vi.fn().mockResolvedValue({ id: 'local' }),
      saveNotificationCenter: vi.fn().mockResolvedValue({ id: 'local' })
    });
    const http = {
      loadNotificationCenter: vi.fn().mockResolvedValue({ id: 'http' }),
      saveNotificationCenter: vi.fn().mockResolvedValue({ id: 'http' })
    };
    const service = Object.assign(Object.create(AdminNotificationsService.prototype), {
      localService: local, httpService: http,
      resolveRouteService: (_route: string, localSource: unknown, httpSource: unknown) =>
        mode === 'local' ? localSource : httpSource,
      normalizeNotificationCenter: (value: unknown) => value
    });
    return { service, local, http };
  }

  it.each(['local', 'http'] as const)('retains the %s load argument order', async mode => {
    const { service, local, http } = fixture(mode);
    const options = { skipDemoDelay: true, filter: 'all' };
    expect(await service.loadNotificationCenter('admin', options)).toEqual({ id: mode });
    if (mode === 'local') {
      expect(local.loadNotificationCenter).toHaveBeenCalledExactlyOnceWith(options, 'admin');
      expect(http.loadNotificationCenter).not.toHaveBeenCalled();
    } else {
      expect(http.loadNotificationCenter).toHaveBeenCalledExactlyOnceWith('admin', 'all');
      expect(local.loadNotificationCenter).not.toHaveBeenCalled();
    }
  });

  it.each(['local', 'http'] as const)('retains the %s save argument order', async mode => {
    const { service, local, http } = fixture(mode);
    const options = { skipDemoDelay: true, filter: 'all' };
    expect(await service.saveNotificationCenter([], 'admin', options)).toEqual({ id: mode });
    if (mode === 'local') {
      expect(local.saveNotificationCenter).toHaveBeenCalledExactlyOnceWith([], 'admin', options);
      expect(http.saveNotificationCenter).not.toHaveBeenCalled();
    } else {
      expect(http.saveNotificationCenter).toHaveBeenCalledExactlyOnceWith([], 'admin', 'all');
      expect(local.saveNotificationCenter).not.toHaveBeenCalled();
    }
  });
});

describe('Admin job schedules and runtime updates', () => {
  function setup() {
    const stop = vi.fn(), startInterval = vi.fn().mockReturnValue(stop), unsubscribe = vi.fn();
    const local = { runCheckoutPurgeTick: vi.fn(), runStatsTick: vi.fn(), runCommunityTasksTick: vi.fn() };
    const http = {
      loadNotificationCenter: vi.fn(), saveNotificationCenter: vi.fn(async rules => ({ rules })),
      runNotificationRule: vi.fn(), loadNotificationRuleRuntime: vi.fn(),
      subscribeNotificationRuleUpdates: vi.fn().mockReturnValue(unsubscribe)
    };
    TestBed.configureTestingModule({ providers: [
      { provide: TRANSPORT_ADAPTERS, useValue: { reference: (id: string) => id === LOCAL_ADAPTER.ADMIN_NOTIFICATIONS ? local : http } },
      { provide: RouteIntervalSchedulerService, useValue: { startInterval } },
      { provide: RouteDelayService, useValue: { resolveRequestTimeoutMs: () => 4321 } }
    ] });
    const service = TestBed.inject(AdminNotificationsService);
    const mode = vi.fn().mockReturnValue('http');
    Object.assign(service, { resolveRouteMode: mode });
    return { service, mode, local, http, stop, startInterval, unsubscribe };
  }

  it('runs one local worker and releases it on mode changes and destroy', async () => {
    const { service, mode, local, stop, startInterval } = setup();
    expect(service.notificationCenterLoadProgressWindowMs()).toBe(4321);
    service.setWorkerActive(false);
    service.setWorkerActive(true);
    expect(startInterval).not.toHaveBeenCalled();
    mode.mockReturnValue('local');
    service.setWorkerActive(true);
    service.setWorkerActive(true);
    expect(startInterval).toHaveBeenCalledExactlyOnceWith('/admin/notifications', expect.any(Function), { fallbackIntervalMs: 60000 });
    await startInterval.mock.calls[0][1]();
    expect(local.runCheckoutPurgeTick).toHaveBeenCalledOnce();
    expect(local.runStatsTick).toHaveBeenCalledOnce();
    expect(local.runCommunityTasksTick).toHaveBeenCalledOnce();
    mode.mockReturnValue('http');
    service.setWorkerActive(true);
    expect(stop).toHaveBeenCalledOnce();
    mode.mockReturnValue('local');
    service.setWorkerActive(true);
    TestBed.resetTestingModule();
    expect(stop).toHaveBeenCalledTimes(2);
  });

  it('reads legacy run windows through the same normalization used when saving', async () => {
    const { service, http } = setup();
    const slot = { id: ' morning ', date: '2026-03-19', dayOfWeek: 7, time: '07:35', timezone: 'Europe/Rome', actionKey: ' now ' };
    const scheduleSlots = [
      ...['daily', 'weekly', 'bi-weekly', 'monthly', 'yearly', 'one-time'].map(frequency => ({ ...slot, frequency })),
      { frequency: 'weekly', time: '00:00', dayOfWeek: 0 },
      { frequency: 'one-time', date: '', time: 'bad' },
      { frequency: 'one-time', date: '2027-00-00', time: '' },
      { frequency: 'yearly', date: '2027-00-00', time: '07:35' },
      { frequency: 'monthly', date: 'bad' }, { frequency: 'yearly' },
      { cronExpression: ' custom ', enabled: false }
    ];
    http.loadNotificationCenter.mockResolvedValue({ rules: [{ ruleKey: 'job', scheduleSlots }] });
    const state = await service.loadNotificationCenter();
    const slots = state.rules[0].scheduleSlots!;
    expect(slots.map(item => item.cronExpression)).toEqual([
      '0 35 7 * * ?', '0 35 7 ? * 1', '0 35 7 ? * 1', '0 35 7 19 * ?', '0 35 7 19 3 ?', '0 35 7 19 3 ?',
      '0 0 0 ? * 2', '0 0 9 * * ?', '0 0 9 1 1 ?', '0 35 7 1 1 ?', '0 0 9 1 * ?', '0 0 9 1 1 ?', 'custom'
    ]);
    expect(slots[0]).toMatchObject({ id: 'morning', timezone: 'Europe/Rome', enabled: true, actionKey: 'now' });
    expect(slots.at(-1)).toMatchObject({ id: 'run-window-13', frequency: 'daily', time: '09:00', timezone: 'UTC', enabled: false });
    expect((await service.saveNotificationCenter(state.rules)).rules[0].scheduleSlots).toEqual(slots);
  });

  it('normalizes sparse jobs, keeps explicit counts, sorts priorities and skips blank templates', async () => {
    const { service, http } = setup();
    http.loadNotificationCenter.mockResolvedValueOnce({}).mockResolvedValueOnce({
      rules: [
        { ruleKey: ' z ', triggerKind: 'scheduled_process', timing: { intervalSeconds: 120 } },
        { ruleKey: 'a', triggerKind: 'timed', timing: { intervalMinutes: 75, mode: 'delay' }, enabled: true },
        { priority: 2, timing: { mode: 'manual', intervalUnit: 'unknown', intervalAmount: 2 } }
      ],
      emailTemplates: [{}, { templateKey: ' hello ', name: ' T ', category: ' Notice ', description: ' Intro ' }]
    }).mockResolvedValueOnce({ rules: [{ triggerKind: 'scheduled_process' }], filterCounts: { all: 0 }, updatedDate: ' old ' });
    expect(await service.loadNotificationCenter()).toMatchObject({ rules: [], emailTemplates: [], filterCounts: { all: 0 } });
    const result = await service.loadNotificationCenter();
    expect(result.rules.map(rule => rule.ruleKey)).toEqual(['', 'a', 'z']);
    expect(result.rules[0]).toMatchObject({ triggerKind: 'action', timing: { mode: 'manual' }, runState: { currentStatus: 'suspended' } });
    expect(result.rules[1]).toMatchObject({ timing: { mode: 'delay', intervalAmount: 75 }, runState: { currentStatus: 'idle' } });
    expect(result.rules[2].timing).toMatchObject({ mode: 'interval', intervalAmount: 2, intervalUnit: 'minutes' });
    expect(result.emailTemplates).toEqual([{ templateKey: 'hello', name: 'T', category: 'Notice', description: 'Intro' }]);
    expect(result.filterCounts).toEqual({ all: 1 });
    expect(await service.loadNotificationCenter()).toMatchObject({ filterCounts: { all: 0 }, updatedDate: 'old' });
  });

  const runState = {
    currentStatus: ' running ', progressPercent: 123, progressDetail: ' task ', startedAtIso: '2026-01-03',
    finishedAtIso: '2026-01-04', durationMillis: 10, lastRunAtIso: '2026-01-02', nextRunAtIso: '2026-01-05',
    lastRunStatus: 'ok', lastRunDetail: 'done', lastRunCount: 2, lastRunUser: ' Jo ', pendingCount: 4,
    pendingCountUnit: 'jobs', pendingCountUpdatedAtIso: '2026-01-03'
  };
  const entry = { id: 'a', trigger: 'manual', runnerUser: ' Jo ', startedAtIso: '2026-01-01', finishedAtIso: '2026-01-02',
    durationMillis: 5, processedCount: 3, status: 'failed', detail: 'Details' };

  it('limits saved history to the newest twelve jobs and preserves channel settings and task metadata', async () => {
    const { http, service } = setup();
    const job = {
      id: ' id ', ruleKey: ' notice ', label: ' Notice ', category: ' Action ', description: ' test ', actionKey: ' send ',
      enabled: true, manualRunEnabled: true, adminManageable: true, priority: 3,
      channels: { pushEnabled: true, emailEnabled: true, inAppEnabled: true, supportChatEnabled: true },
      timing: { mode: 'yearly', intervalUnit: 'weeks', intervalAmount: 2, time: '07:35', month: 18, dayOfMonth: 0,
        delayMinutes: 5, timezone: 'Europe/Rome' },
      parameters: [{ key: ' retry ', numberValue: 3 }, { key: '' }],
      message: { pushTitle: 'Title', pushBody: 'Body', emailTemplateKey: 'hello', emailSubject: 'Hello', emailBody: 'mail', ctaPath: '/news' },
      runState, runHistory: [entry, { startedAtIso: '2026-01-05' }, { ...entry, finishedAtIso: '2026-01-03' },
        ...Array.from({ length: 11 }, (_, i) => ({ startedAtIso: '2025-01-01', id: 'old' + i }))],
      taskResults: [{ taskKey: ' test ', lastRunAtIso: 'yesterday', status: 'ok', detail: ' now ', affectedCount: 4, nextDueAtIso: 'soon' }, {}],
      updatedUser: ' Ava ', updatedDate: ' today '
    };
    http.loadNotificationRuleRuntime.mockResolvedValue(job);
    const rule = await service.loadNotificationRuleRuntime(' notice ', 'admin');
    expect(http.loadNotificationRuleRuntime).toHaveBeenCalledExactlyOnceWith('notice', 'admin');
    expect(rule).toMatchObject({
      id: 'id', adminManageable: true, manualRunEnabled: true, channels: job.channels, message: job.message,
      timing: { mode: 'yearly', month: 12, dayOfMonth: 1, cronExpression: '@every 2 weeks @ 07:35' },
      parameters: [{ key: 'retry', numberValue: 3 }], updatedUser: 'Ava',
      runState: { currentStatus: 'running', progressPercent: 100, pendingCount: 4, lastRunUser: 'Jo' },
      taskResults: [{ taskKey: 'test', affectedCount: 4 }, { taskKey: '', affectedCount: 0 }]
    });
    expect(rule!.runHistory).toHaveLength(12);
    expect(rule!.runHistory[0]).toMatchObject({ id: 'run-1', trigger: 'manual', status: 'completed' });
    expect(rule!.runHistory[1]).toMatchObject({ runnerUser: 'Jo', status: 'failed' });
    http.loadNotificationRuleRuntime.mockResolvedValue(null);
    expect(await service.loadNotificationRuleRuntime('missing')).toBeNull();
    expect(await service.loadNotificationRuleRuntime(null!)).toBeNull();
    expect(http.loadNotificationRuleRuntime).toHaveBeenCalledTimes(2);
  });

  it('trims event data but preserves live update order and scheduled defaults', () => {
    const { http, service, unsubscribe } = setup();
    const listener = vi.fn();
    const stop = service.subscribeNotificationRuleUpdates('admin', listener);
    const emit = http.subscribeNotificationRuleUpdates.mock.calls[0][1];
    emit({});
    expect(listener).toHaveBeenCalledWith(expect.objectContaining({ ruleKey: '', runHistory: [], runState: expect.objectContaining({ currentStatus: '' }) }));
    emit({ ruleKey: ' job ', runState, runHistory: [entry, {}], updatedUser: ' A ', updatedDate: ' today ' });
    expect(listener.mock.calls[1][0]).toMatchObject({
      type: 'rule-runtime', ruleKey: 'job', updatedUser: 'A', updatedDate: 'today',
      runState: { progressPercent: 100 }, runHistory: [{ id: 'a' }, { trigger: 'scheduled' }]
    });
    stop();
    expect(unsubscribe).toHaveBeenCalledOnce();
  });

  it('skips missing keys and normalizes manual run responses', async () => {
    const { http, service } = setup();
    expect((await service.runNotificationRule(null!)).status).toBe('skipped');
    expect(http.runNotificationRule).not.toHaveBeenCalled();
    http.runNotificationRule.mockResolvedValueOnce(null).mockResolvedValueOnce({
      ruleKey: ' actual ', label: ' Real ', affectedCount: 4.5, status: ' failed ', detail: ' details ', ranAtIso: ' yesterday '
    });
    expect(await service.runNotificationRule(' job ')).toMatchObject({ ruleKey: 'job', label: 'job', status: 'completed', affectedCount: 0 });
    expect(await service.runNotificationRule('key')).toEqual({
      ruleKey: 'actual', label: 'Real', status: 'failed', detail: 'details', affectedCount: 4, ranAtIso: 'yesterday'
    });
  });
});
