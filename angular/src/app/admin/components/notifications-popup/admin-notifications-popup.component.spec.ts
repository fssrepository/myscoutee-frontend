import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { TestBed } from '@angular/core/testing';
import { AdminNotificationsService, I18nService } from '../../../shared/core';
import type { AdminNotificationScheduleSlot } from '../../../shared/core';
import { AdminMenuStore } from '../../../shared/ui/context/stores/admin/admin-menu.store';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';
import { signal, type WritableSignal } from '@angular/core';

import type {
  AdminNotificationCenterState,
  AdminNotificationRule
} from '../../../shared/core';
import {
  UI_TRANSLATIONS,
  type ListQuery,
  type PageResult,
  type SmartListComponent,
  type SmartListStateChange
} from '@fssrepository/myscoutee-components';
import { AdminNotificationsSeedBuilder } from '../../../shared/core/local/seed/builders/admin/admin-notifications-seed.builder';

import { AdminNotificationsPopupComponent, ProcessRowPipe } from './admin-notifications-popup.component';

type ProcessListFilter = 'all' | 'active' | 'suspended' | 'running' | 'failed';

interface ProcessListFilters {
  filter: ProcessListFilter;
}

interface NotificationServiceStub {
  loadNotificationCenter: ReturnType<typeof vi.fn>;
}

interface TestSubject {
  scheduleEditorDraft: WritableSignal<unknown>;
  updateScheduleEditorDraft(rule: AdminNotificationRule, value: unknown): void;
  state: WritableSignal<AdminNotificationCenterState | null>;
  error: WritableSignal<string>;
  detailOpen: WritableSignal<boolean>;
  selectedRuleKey: WritableSignal<string>;
  detailRule: WritableSignal<AdminNotificationRule | null>;
  timingDirtyKeys: WritableSignal<ReadonlySet<string>>;
  parameterDirtyKeys: WritableSignal<ReadonlySet<string>>;
  processFilter: WritableSignal<ProcessListFilter>;
  processListLoadedOnce: boolean;
  processBaselinesCaptured: boolean;
  latestProcessCenterState: AdminNotificationCenterState | null;
  timingBaselineSignatures: Map<string, string>;
  parameterBaselineSignatures: Map<string, string>;
  processSmartList?: Pick<SmartListComponent<AdminNotificationRule, ProcessListFilters>, 'patchVisibleItem'> & {
    visibleItemByKey?: (key: string) => AdminNotificationRule | undefined;
    patchVisibleItemByKey?: (key: string, patch: (rule: AdminNotificationRule) => AdminNotificationRule) => boolean;
  };
  userProfileStore: { activeUserId: () => string };
  notificationsService: NotificationServiceStub;
  loadProcessListPage: (
    query: ListQuery<ProcessListFilters>,
    signal?: AbortSignal
  ) => Promise<PageResult<AdminNotificationRule>>;
  onProcessListStateChange: (
    change: SmartListStateChange<AdminNotificationRule, ProcessListFilters>
  ) => void;
  reconcileProcessListState: (
    rules: readonly AdminNotificationRule[],
    state: AdminNotificationCenterState
  ) => void;
  sameProcessRule: (current: AdminNotificationRule, next: AdminNotificationRule) => boolean;
  patchRule: (
    ruleKey: string,
    update: (rule: AdminNotificationRule) => AdminNotificationRule
  ) => void;
}

describe('AdminNotificationsPopupComponent SmartList refresh', () => {
  it('provides the SmartList loader with initial and background load semantics', async () => {
    const rule = scheduledRule();
    const state = centerState(rule);
    const subject = createSubject(null);
    subject.notificationsService.loadNotificationCenter.mockResolvedValue(clone(state));

    const initial = await subject.loadProcessListPage(listQuery('all'));
    const background = await subject.loadProcessListPage(listQuery('failed'));

    expect(subject.notificationsService.loadNotificationCenter).toHaveBeenNthCalledWith(1, 'admin-1', {
      skipDemoDelay: false,
      filter: 'all'
    });
    expect(subject.notificationsService.loadNotificationCenter).toHaveBeenNthCalledWith(2, 'admin-1', {
      skipDemoDelay: true,
      filter: 'failed'
    });
    expect(initial).toEqual({ items: expect.any(Array), total: 1, nextCursor: null });
    expect(background.total).toBe(1);
    expect(subject.latestProcessCenterState?.rules[0].ruleKey).toBe(rule.ruleKey);
  });

  it('recognizes an unchanged row so SmartList can preserve its reference', () => {
    const rule = scheduledRule();
    const subject = createSubject(centerState(rule));

    expect(subject.sameProcessRule(rule, clone(rule))).toBe(true);

    const changed = clone(rule);
    changed.runState.pendingCount += 1;
    expect(subject.sameProcessRule(rule, changed)).toBe(false);
  });

  it('commits only SmartList row deltas and preserves unchanged row references', () => {
    const [changedBefore, control] = scheduledRules(2);
    const state = centerState(changedBefore, control);
    const subject = createSubject(state);
    const changedAfter = clone(changedBefore);
    changedAfter.runState.pendingCount += 1;
    const incomingState = centerState(changedAfter, clone(control));
    subject.latestProcessCenterState = incomingState;

    subject.onProcessListStateChange(smartListState([changedAfter, control]));

    expect(subject.state()).not.toBe(state);
    expect(subject.state()?.rules[0]).toBe(changedAfter);
    expect(subject.state()?.rules[1]).toBe(control);
  });

  it('sends only the selected changed row to the Job Detail signal', () => {
    const [selectedBefore, control] = scheduledRules(2);
    const state = centerState(selectedBefore, control);
    const subject = createSubject(state);
    subject.detailOpen.set(true);
    subject.selectedRuleKey.set(selectedBefore.ruleKey);
    subject.detailRule.set(selectedBefore);
    const selectedAfter = clone(selectedBefore);
    selectedAfter.runState.progressPercent = 35;
    const incomingState = centerState(selectedAfter, clone(control));
    subject.latestProcessCenterState = incomingState;

    subject.onProcessListStateChange(smartListState([selectedAfter, control]));

    expect(subject.detailRule()).toBe(selectedAfter);
    expect(subject.detailRule()?.runState.progressPercent).toBe(35);
    expect(subject.state()?.rules[1]).toBe(control);
  });

  it('does not touch Job Detail when SmartList changes another row', () => {
    const [selected, controlBefore] = scheduledRules(2);
    const state = centerState(selected, controlBefore);
    const subject = createSubject(state);
    subject.detailOpen.set(true);
    subject.selectedRuleKey.set(selected.ruleKey);
    subject.detailRule.set(selected);
    const controlAfter = clone(controlBefore);
    controlAfter.runState.pendingCount += 1;
    const incomingState = centerState(clone(selected), controlAfter);
    subject.latestProcessCenterState = incomingState;

    subject.onProcessListStateChange(smartListState([selected, controlAfter]));

    expect(subject.detailRule()).toBe(selected);
    expect(subject.state()?.rules[0]).toBe(selected);
    expect(subject.state()?.rules[1]).toBe(controlAfter);
  });

  it('updates the live rule and its open detail by key, and ignores a late update for a missing rule', () => {
    const [control, rule] = scheduledRules(2);
    const state = centerState(control, rule);
    const subject = createSubject(state);
    subject.selectedRuleKey.set(rule.ruleKey);
    subject.detailOpen.set(true);
    subject.detailRule.set(rule);
    const patchVisibleItem = vi.fn();
    const patchVisibleItemByKey = vi.fn((key: string, patch: (r: AdminNotificationRule) => AdminNotificationRule) => {
      expect(key).toBe(rule.ruleKey);
      current = patch(current);
      subject.onProcessListStateChange(smartListState([current, control]));
      return true;
    });
    let current = rule;
    subject.processSmartList = {
      visibleItemByKey: key => key === current.ruleKey ? current : undefined,
      patchVisibleItemByKey, patchVisibleItem
    };
    const update = vi.fn((row: AdminNotificationRule) => ({ ...row, label: 'Updated' }));
    subject.patchRule(rule.ruleKey, update);
    subject.patchRule('gone', update);
    expect(subject.detailRule()).toBe(current);
    expect(subject.state()?.rules).toEqual([current, control]);
    expect(state.rules[1]).toBe(rule);
    expect(update).toHaveBeenCalledOnce();
    expect(patchVisibleItemByKey).toHaveBeenCalledOnce();
    expect(patchVisibleItem).not.toHaveBeenCalled();
  });

  it('routes local runtime updates through SmartList patching', () => {
    const rule = scheduledRule();
    const state = centerState(rule);
    const subject = createSubject(state);
    const patchVisibleItem = vi.fn((
      predicate: (item: AdminNotificationRule, index: number) => boolean,
      patch: Partial<AdminNotificationRule> | ((item: AdminNotificationRule, index: number) => AdminNotificationRule)
    ) => {
      expect(predicate(rule, 0)).toBe(true);
      const updated = typeof patch === 'function' ? patch(rule, 0) : { ...rule, ...patch };
      subject.onProcessListStateChange(smartListState([updated]));
      return true;
    });
    subject.processSmartList = { patchVisibleItem };

    subject.patchRule(rule.ruleKey, current => ({
      ...current,
      runState: { ...current.runState, progressPercent: 42 }
    }));

    expect(patchVisibleItem).toHaveBeenCalledOnce();
    expect(subject.state()?.rules[0].runState.progressPercent).toBe(42);
  });
});

function createSubject(state: AdminNotificationCenterState | null): TestSubject {
  const subject = Object.create(AdminNotificationsPopupComponent.prototype) as TestSubject;
  subject.state = signal<AdminNotificationCenterState | null>(state);
  subject.scheduleEditorDraft = signal<unknown>(null);
  subject.error = signal('');
  subject.detailOpen = signal(false);
  subject.selectedRuleKey = signal('');
  subject.detailRule = signal<AdminNotificationRule | null>(null);
  subject.timingDirtyKeys = signal<ReadonlySet<string>>(new Set());
  subject.parameterDirtyKeys = signal<ReadonlySet<string>>(new Set());
  subject.processFilter = signal<ProcessListFilter>('all');
  subject.processListLoadedOnce = false;
  subject.processBaselinesCaptured = true;
  subject.latestProcessCenterState = state;
  subject.timingBaselineSignatures = new Map();
  subject.parameterBaselineSignatures = new Map();
  subject.userProfileStore = { activeUserId: () => 'admin-1' };
  subject.notificationsService = {
    loadNotificationCenter: vi.fn()
  };
  return subject;
}

function scheduledRule(): AdminNotificationRule {
  return scheduledRules(1)[0];
}

function scheduledRules(count: number): AdminNotificationRule[] {
  const rules = AdminNotificationsSeedBuilder.buildDefaultNotificationCenter().rules
    .filter(item => item.triggerKind === 'scheduled_process')
    .slice(0, count);
  if (rules.length !== count) {
    throw new Error(`The notification seed must contain ${count} scheduled processes.`);
  }
  return clone(rules);
}

function centerState(rule: AdminNotificationRule, ...additionalRules: AdminNotificationRule[]): AdminNotificationCenterState {
  const rules = [rule, ...additionalRules];
  return {
    rules,
    emailTemplates: [],
    filterCounts: {
      all: rules.length,
      active: rules.length,
      suspended: 0,
      running: 0,
      failed: 0
    },
    updatedDate: '2026-08-04T09:00:00.000Z'
  };
}

function listQuery(filter: ProcessListFilter): ListQuery<ProcessListFilters> {
  return {
    page: 0,
    pageSize: 100,
    sort: 'runtime',
    direction: 'asc',
    filters: { filter }
  };
}

function smartListState(
  items: readonly AdminNotificationRule[]
): SmartListStateChange<AdminNotificationRule, ProcessListFilters> {
  return {
    items,
    groups: [],
    query: listQuery('all'),
    total: items.length,
    currentView: 'list',
    hasMore: false,
    loading: false,
    initialLoading: false,
    progress: 1,
    loadingProgress: 1,
    loadingOverdue: false,
    scrollable: false,
    stickyLabel: '',
    cursorIndex: 0,
    cursorTotal: items.length,
    cursorProgress: items.length > 0 ? 1 / items.length : 0,
    cursorCanPrev: false,
    cursorCanNext: items.length > 1
  };
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

it('replaces just the scheduled rule on a timing edit and keeps the selected detail in sync', () => {
  const [first, second] = scheduledRules(2);
  const subject = createSubject(centerState(first, second));
  subject.detailOpen.set(true);
  subject.selectedRuleKey.set(first.ruleKey);
  subject.detailRule.set(first);
  subject.updateScheduleEditorDraft(first, { startTime: '15:20', intervalAmount: 7, intervalUnit: 'hours' });
  const result = subject.state()!.rules;
  expect(result[0]).not.toBe(first);
  expect(result[0].timing).not.toBe(first.timing);
  expect(result[0].timing).toMatchObject({ time: '15:20', intervalAmount: 7, intervalUnit: 'hours' });
  expect(subject.detailRule()).toBe(result[0]);
  expect(result[1]).toBe(second);
});

it('caps an active job at 99% and displays completion even before a local run clears', () => {
  const pipe = new ProcessRowPipe();
  const rule = scheduledRule();
  rule.runState = { ...rule.runState, currentStatus: 'running', progressPercent: 100,
    startedAtIso: '2026-01-03T10:00:00Z', lastRunAtIso: '', finishedAtIso: '' };
  expect(pipe.transform(rule, true, rule.ruleKey + ':run')).toMatchObject({
    starting: true, running: true, progress: 99, complete: false
  });
  const finished = { ...rule, runState: { ...rule.runState, lastRunStatus: 'completed', finishedAtIso: '2026-01-03T10:02:00Z' } };
  expect(pipe.transform(finished, true, '')).toMatchObject({
    starting: false, running: false, progress: 100, complete: true
  });
});

function slot(frequency: AdminNotificationScheduleSlot['frequency'] = 'weekly'): AdminNotificationScheduleSlot {
  return { id: 'morning', frequency, date: '2026-03-19', dayOfWeek: 7, time: '07:35',
    timezone: 'UTC', enabled: true, cronExpression: '', actionKey: '' };
}

function job(): AdminNotificationRule {
  const rule = scheduledRule();
  return {
    ...rule, enabled: true, manualRunEnabled: true, adminManageable: true, scheduleSlots: [],
    timing: { ...rule.timing, time: '09:00', intervalSeconds: 60, intervalMinutes: 1, intervalAmount: 1, intervalUnit: 'minutes' },
    runState: { ...rule.runState, currentStatus: 'idle', lastRunStatus: '', startedAtIso: '', finishedAtIso: '',
      lastRunAtIso: '', progressPercent: 0, progressDetail: 'Ready', durationMillis: 0 },
    runHistory: []
  };
}

function configureJobs(rule: AdminNotificationRule, ...other: AdminNotificationRule[]) {
  const activePopup = signal('notifications');
  const closePopup = vi.fn(() => activePopup.set(''));
  const unsubscribe = vi.fn();
  const api = {
    subscribeNotificationRuleUpdates: vi.fn((_user: string, _onUpdate: (event: AdminNotificationRule) => void) => unsubscribe),
    loadNotificationCenter: vi.fn().mockResolvedValue(centerState(rule, ...other)),
    saveNotificationCenter: vi.fn(async (rules: AdminNotificationRule[]) => ({ ...centerState(rule), rules })),
    runNotificationRule: vi.fn()
  };
  const activeUserId = signal(' admin ');
  TestBed.configureTestingModule({ providers: [
    { provide: ExplanationGuideService, useValue: { registerContext: () => vi.fn(), popupOpen: () => false } },
    { provide: UI_TRANSLATIONS, useValue: { revision: signal(0), translate: (key: string) => key } },
    { provide: AdminNotificationsService, useValue: api },
    { provide: AdminMenuStore, useValue: { activePopup, closePopup } },
    { provide: WorkspaceUserProfileStore, useValue: { activeUserId } },
    { provide: I18nService, useValue: { revision: () => 0, translate: (key: string) => key } }
  ] });
  return { api, activePopup, closePopup, activeUserId, unsubscribe };
}

function jobs(rule = job(), ...other: AdminNotificationRule[]) {
  const mocks = configureJobs(rule, ...other);
  const popup = TestBed.runInInjectionContext(() => new AdminNotificationsPopupComponent());
  TestBed.tick();
  popup['applyProcessCenterState'](centerState(rule, ...other));
  const emit = mocks.api.subscribeNotificationRuleUpdates.mock.calls[0][1];
  return { popup, rule, emit, ...mocks };
}

describe('Scheduled job editor', () => {
  afterEach(() => {
    vi.useRealTimers();
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  it('restores the previous state when the manual run fails before a runtime event', async () => {
    const { popup, api, rule } = jobs();
    api.runNotificationRule.mockRejectedValue(new Error('unavailable'));
    const attempt = popup['run'](rule);
    expect(popup['selectedRule']()?.runState.currentStatus).toBe('running');
    await attempt;
    expect(popup['error']()).toBe('admin.jobs.error.run');
    expect(popup['runningRuleKey']()).toBe('');
    expect(popup['rowActionKey']()).toBe('');
    expect(popup['selectedRule']()?.runState).toEqual(rule.runState);
  });

  it('uses the edited time for the interval when converting an existing weekly window', () => {
    const rule = { ...job(), scheduleSlots: [slot()] };
    const { popup } = jobs(rule);
    popup['openDetail'](rule);
    popup['openScheduleEditor']();
    popup['updateScheduleEditorDraft'](rule, { startTime: '15:20', intervalAmount: 2, intervalUnit: 'days' });
    expect(popup['schedule']()).toMatchObject({ start: '15:20', cron: '0 20 15 1/2 * ?' });
    expect(popup['selectedRule']()?.timing.cronExpression).toBe('0 20 15 1/2 * ?');
    expect(rule.scheduleSlots[0].time).toBe('07:35');
    expect(popup['dirtyRules']()[rule.ruleKey]).toBe('timing');
    popup['closeScheduleEditor']();
    expect(popup['selectedRule']()).toEqual(rule);
    expect(popup['schedule']()).toBeNull();
    expect(popup['dirtyRules']()).toEqual({});
  });

  it('preserves a completed job when the start request fails after the live response', async () => {
    const { popup, api, rule, emit } = jobs();
    const finished = { ...rule.runState, currentStatus: 'completed', lastRunStatus: 'completed',
      progressPercent: 100, lastRunAtIso: '2031-02-01T10:01:00Z' };
    api.runNotificationRule.mockImplementation(async () => {
      emit({ ...rule, runState: finished });
      throw new Error('connection lost');
    });
    await popup['run'](rule);
    expect(popup['selectedRule']()?.runState).toEqual(finished);
  });

  it('keeps the original timing on a rejected save and commits the interval on retry', async () => {
    const rule = { ...job(), scheduleSlots: [slot('monthly')] };
    rule.timing.timezone = '';
    rule.timing.intervalAmount = null;
    rule.timing.intervalUnit = null;
    const original = clone(rule);
    const { popup, api } = jobs(rule);
    popup['openDetail'](rule);
    popup['openScheduleEditor']();
    api.saveNotificationCenter.mockRejectedValueOnce(new Error('offline'));
    await popup['saveScheduleEditor']();
    expect(popup['scheduleEditorOpen']()).toBe(true);
    expect(popup['error']()).toBe('admin.jobs.error.save');
    expect(rule).toEqual(original);
    await popup['saveScheduleEditor']();
    expect(popup['scheduleEditorOpen']()).toBe(false);
    expect(popup['selectedRule']()?.timing).toMatchObject({
      time: '07:35', intervalAmount: 1, intervalUnit: 'months', intervalSeconds: 2592000,
      intervalMinutes: 43200, timezone: 'UTC', cronExpression: '@every 1 months @ 07:35'
    });
    expect(popup['selectedRule']()?.scheduleSlots).toEqual([]);
    expect(popup['error']()).toBe('');
    expect(rule).toEqual(original);
  });

  it.each([
    ['seconds', 1, '0/2 * * * * ?'], ['minutes', 60, '0 0/2 * * * ?'],
    ['hours', 3600, '0 35 0/2 * * ?'], ['days', 86400, '0 35 7 1/2 * ?'],
    ['weeks', 604800, '@every 2 weeks @ 07:35'], ['months', 2592000, '@every 2 months @ 07:35'],
    ['years', 31536000, '@every 2 years @ 07:35']
  ] as const)('converts %s and renders its singular and plural units', (unit, seconds, cron) => {
    const { popup, rule } = jobs();
    const pipe = new ProcessRowPipe();
    const legacy = { ...rule, timing: { ...rule.timing, intervalSeconds: seconds, intervalAmount: null, intervalUnit: null } };
    expect(pipe.transform(legacy, false, '').interval).toEqual({
      unitKey: 'admin.jobs.interval.' + unit.slice(0, -1), value: 1
    });
    popup['openScheduleEditor']();
    popup['updateScheduleEditorDraft'](rule, { startTime: '07:35', intervalUnit: unit, intervalAmount: 2.9 });
    expect(popup['schedule']()).toMatchObject({ interval: { value: 2, unitKey: 'admin.jobs.interval.' + unit }, cron });
    const updated = popup['selectedRule']()!;
    expect(popup['intervalSeconds'](updated)).toBe(seconds * 2);
    expect(popup['intervalMinutes'](updated)).toBe(Math.ceil(seconds * 2 / 60));
  });

  it.each([
    ['daily', 'days'], ['weekly', 'weeks'], ['bi-weekly', 'weeks'],
    ['monthly', 'months'], ['yearly', 'years'], ['one-time', 'days']
  ] as const)('reads a legacy %s window and omits disabled rows', (frequency, unit) => {
    const { popup, rule } = jobs();
    rule.timing.intervalUnit = null;
    rule.timing.intervalAmount = null;
    const window = slot(frequency);
    rule.scheduleSlots = [window, { ...window, id: 'later', enabled: false }];
    expect(popup['activeRunWindows'](rule)).toEqual([window]);
    expect(popup['hasEditableRunWindows'](rule)).toBe(true);
    popup['openScheduleEditor']();
    expect(popup['scheduleEditorDraft']()).toEqual({
      startTime: '07:35', intervalAmount: frequency === 'bi-weekly' ? 2 : 1, intervalUnit: unit
    });
  });

  it('distinguishes aborted requests from actual failures and retries the initial page', async () => {
    const { popup, api, rule } = jobs();
    const aborted = AbortSignal.abort();
    await expect(popup['loadProcessListPage']({ page: 1, pageSize: 10 }, aborted))
      .resolves.toEqual({ items: [], total: 0, nextCursor: null });
    const error = new Error('offline');
    api.loadNotificationCenter.mockRejectedValueOnce(error).mockRejectedValueOnce(error);
    await expect(popup['loadProcessListPage'](listQuery('all'), aborted)).rejects.toBe(error);
    expect(popup['error']()).toBe('');
    await expect(popup['loadProcessListPage'](listQuery('all'))).rejects.toBe(error);
    expect(popup['error']()).toBe('admin.jobs.error.load');
    const page = await popup['loadProcessListPage'](listQuery('active'));
    expect(api.loadNotificationCenter).toHaveBeenLastCalledWith('admin', { skipDemoDelay: false, filter: 'active' });
    expect(page.items[0].ruleKey).toBe(rule.ruleKey);
    expect(popup['error']()).toBe('');
  });

  it('blocks duplicate runs while waiting and records a single completed run', async () => {
    const { popup, api, rule } = jobs();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-03-10T12:00:00Z'));
    const ranAtIso = '2026-03-10T12:00:01.250Z';
    api.runNotificationRule.mockResolvedValue({ ranAtIso, affectedCount: 6, status: 'completed', detail: 'done' });
    await popup['run']({ ...rule, manualRunEnabled: false });
    const first = popup['run'](rule);
    const second = popup['run'](rule);
    const toggle = popup['toggleSuspended'](rule);
    await Promise.all([first, second, toggle]);
    expect(api.runNotificationRule).toHaveBeenCalledExactlyOnceWith(rule.ruleKey, 'admin');
    expect(api.saveNotificationCenter).not.toHaveBeenCalled();
    const updated = popup['selectedRule']()!;
    expect(updated.runState).toMatchObject({ currentStatus: 'completed', durationMillis: 1250,
      lastRunAtIso: ranAtIso, lastRunCount: 6, progressPercent: 100, lastRunUser: 'admin' });
    const history = popup['history'](updated);
    expect(history).toMatchObject([{ runnerUser: 'admin', processedCount: 6, status: 'completed', durationMillis: 1250 }]);
    expect(popup['durationLabel'](history[0].durationMillis)).toBe('1.3s');
    expect(popup['durationLabel'](10500)).toBe('11s');
    expect(popup['durationLabel'](-20)).toBe('0ms');
    expect(popup['rowActionKey']()).toBe('');
  });

  it('leaves history untouched when the server only acknowledges starting a job', async () => {
    const { popup, api, rule } = jobs();
    api.runNotificationRule.mockResolvedValue({ status: 'running', detail: 'accepted' });
    await popup['run'](rule);
    const updated = popup['selectedRule']()!;
    expect(updated.runState).toMatchObject({ currentStatus: 'running', progressPercent: 0, finishedAtIso: '', durationMillis: 0 });
    expect(updated.runHistory).toEqual([]);
  });

  it('ignores a delayed running acknowledgement after a live completion', async () => {
    const { popup, api, rule, emit } = jobs();
    const finishedAtIso = new Date(Date.now() + 5000).toISOString();
    api.runNotificationRule.mockImplementation(async () => {
      emit({ ...rule, runState: { ...rule.runState, currentStatus: 'completed', lastRunStatus: 'completed',
        finishedAtIso, lastRunAtIso: finishedAtIso, progressPercent: 100 } });
      return { status: 'running', detail: 'accepted' };
    });
    await popup['run'](rule);
    expect(popup['selectedRule']()?.runState.currentStatus).toBe('completed');
  });

  it('suspends and resumes only manageable jobs and recovers after a failed toggle', async () => {
    const { popup, api, rule } = jobs();
    await popup['toggleSuspended']({ ...rule, adminManageable: false });
    expect(api.saveNotificationCenter).not.toHaveBeenCalled();
    api.saveNotificationCenter.mockRejectedValueOnce(new Error('offline'));
    await popup['toggleSuspended'](rule);
    expect(popup['selectedRule']()?.enabled).toBe(true);
    expect(popup['rowActionKey']()).toBe('');
    await popup['toggleSuspended'](rule);
    const disabled = popup['selectedRule']()!;
    expect(disabled).toMatchObject({ enabled: false, runState: { currentStatus: 'suspended', progressPercent: 0 } });
    await popup['toggleSuspended'](disabled);
    expect(popup['selectedRule']()).toMatchObject({ enabled: true, runState: { currentStatus: 'idle' } });
  });

  it('keeps unsaved parameters editable after a failed save and clears the dirty flag on retry', async () => {
    const rule = job();
    rule.parameters = [
      { key: 'size', group: 'General', label: 'Size', valueType: 'number', numberValue: 1, unit: 'days' },
      { key: 'mode', group: 'General', label: 'Mode', valueType: 'text', textValue: 'all',
        options: [{ value: 'new', label: 'New' }] }
    ];
    const { popup, api } = jobs(rule);
    expect(popup['parameterGroups']()).toEqual([]);
    popup['openParameterEditor']({ ...rule, adminManageable: false });
    popup['openParameterEditor']({ ...rule, parameters: [] });
    expect(popup['parameterDraft']()).toBeNull();
    popup['openParameterEditor'](rule);
    expect(popup['parameterGroups']()).toHaveLength(1);
    const draft = popup['parameterDraft']()!;
    const [size, mode] = draft.fields;
    expect(popup['parameterValueLabel'](size)).toBe('1 days');
    expect(popup['parameterValueLabel'](mode)).toBe('all');
    popup['updateParameterNumber'](size, 'bad');
    expect(size.numberValue).toBe(0);
    popup['updateParameterNumber'](size, '2.347');
    popup['updateParameterText'](mode, ' new ');
    expect(popup['parameterValueLabel'](size)).toBe('2.35 days');
    expect(popup['parameterValueLabel'](mode)).toBe('New');
    expect(rule.parameters[0].numberValue).toBe(1);
    expect(rule.parameters[1].textValue).toBe('all');
    api.saveNotificationCenter.mockRejectedValueOnce(new Error('offline'));
    const pending = popup['saveParameterEditor']();
    popup['closeParameterEditor']();
    await popup['saveParameterEditor']();
    await pending;
    expect(popup['parameterDraft']()).toBe(draft);
    expect(popup['isParameterDirty'](rule)).toBe(true);
    await popup['saveParameterEditor']();
    expect(popup['parameterDraft']()).toBeNull();
    expect(popup['isParameterDirty'](rule)).toBe(false);
    expect(api.saveNotificationCenter).toHaveBeenCalledTimes(2);
    expect(popup['selectedRule']()?.parameters).toEqual(draft.fields);
    await popup['saveParameterEditor']();
    expect(api.saveNotificationCenter).toHaveBeenCalledTimes(2);
  });

  it('orders failures by the latest problem without sorting history or changing detail order', () => {
    const { popup, rule } = jobs();
    const older = '2026-03-10T12:00:00Z';
    const recent = '2026-03-11T12:00:00Z';
    const entry = { trigger: 'manual', runnerUser: 'admin', processedCount: 1, durationMillis: 100, detail: 'done' };
    rule.runHistory = [
      { ...entry, id: 'old', status: 'failed', startedAtIso: older, finishedAtIso: older },
      { ...entry, id: 'new', status: ' SKIPPED ', startedAtIso: recent, finishedAtIso: '' },
      { ...entry, id: 'ok', status: 'completed', startedAtIso: recent, finishedAtIso: '2026-03-12T12:00:00Z' }
    ];
    const history = vi.fn(popup['history']);
    popup['history'] = history;
    const config = popup['processListConfig'];
    const sort = config.sortable;
    if (!sort || typeof sort === 'boolean' || !sort.sortKey) throw new Error('Missing sort key');
    expect(sort.sortKey(rule, 0, listQuery('failed'))).toEqual([-Date.parse(recent), rule.priority || 1000, rule.label, rule.ruleKey]);
    expect(history).not.toHaveBeenCalled();
    expect(popup['history'](rule).map(item => item.id)).toEqual(['ok', 'new', 'old']);
    expect(rule.runHistory.map(item => item.id)).toEqual(['old', 'new', 'ok']);
    rule.runHistory = [];
    rule.runState.lastRunStatus = 'error';
    rule.runState.finishedAtIso = older;
    expect(popup['lastFailedSortValue'](rule)).toBe(Date.parse(older));
    rule.runState.lastRunStatus = 'completed';
    expect(popup['lastFailedSortValue'](rule)).toBe(0);
    rule.runState.nextRunAtIso = recent;
    expect(popup['processListSortKey'](rule, 'active')[0]).toBe(Date.parse(recent));
    rule.runState.nextRunAtIso = 'invalid';
    expect(popup['processListSortKey'](rule, 'running')[0]).toBe(Number.MAX_SAFE_INTEGER);
    rule.updatedDate = '';
    rule.runState.lastRunAtIso = recent;
    expect(sort.sortKey(rule, 0, { page: 0, pageSize: 10 })).toEqual([-Date.parse(recent), rule.priority || 1000, rule.label, rule.ruleKey]);
    rule.runState.lastRunAtIso = '';
    expect(popup['lastUpdatedSortValue'](rule)).toBe(0);
  });

  it('discards the open parameter draft on parent closure and subscribes once on reopening', () => {
    const { popup, api, rule, activePopup, unsubscribe, closePopup } = jobs();
    rule.parameters = [{ key: 'mode', group: 'General', label: 'Mode', valueType: 'text' }];
    popup['openDetail'](rule);
    popup['openParameterEditor'](rule);
    expect(popup['parameterDraft']()).not.toBeNull();
    popup['startRuntimeUpdates']();
    expect(api.subscribeNotificationRuleUpdates).toHaveBeenCalledOnce();
    popup['notificationsPopupModel']().onClose!(new Event('click'));
    TestBed.tick();
    expect(closePopup).toHaveBeenCalledOnce();
    expect(popup['parameterDraft']()).toBeNull();
    expect(popup['detail']()).toBeNull();
    expect(unsubscribe).toHaveBeenCalledOnce();
    activePopup.set('notifications');
    TestBed.tick();
    expect(api.subscribeNotificationRuleUpdates).toHaveBeenCalledTimes(2);
    popup.ngOnDestroy();
    popup.ngOnDestroy();
    expect(unsubscribe).toHaveBeenCalledTimes(2);
  });

  it('keeps the active filter selected and updates the next query from the menu', () => {
    const { popup, rule } = jobs();
    const model = popup['notificationsPopupModel']();
    const control = model.headerControls?.[0];
    if (!control || !('kind' in control) || control.kind !== 'menu') throw new Error('Missing filter menu');
    expect(popup['processFilterMenuModel']().groups?.[0].items?.[0]).toMatchObject({
      counter: 1, items: expect.arrayContaining([expect.objectContaining({ id: 'process-filter:all', checked: true })])
    });
    const sourceEvent = new Event('click', { cancelable: true });
    const itemSelect = { id: 'process-filter:failed', item: { id: 'process-filter:failed' }, sourceEvent };
    popup['onProcessFilterMenuSelect'](itemSelect);
    expect(popup['processFilter']()).toBe('all');
    popup['selectProcessFilter']('all');
    expect(popup['latestProcessCenterState']).not.toBeNull();
    model.onMenuSelect!({ control, itemSelect: { ...itemSelect, context: { filter: 'failed' } } });
    expect(sourceEvent.defaultPrevented).toBe(true);
    expect(popup['processListQuery']().filters).toEqual({ filter: 'failed' });
    expect(popup['latestProcessCenterState']).toBeNull();
    const state = centerState(rule);
    popup['state'].set({ ...state, filterCounts: undefined });
    expect(popup['processFilterCount']()).toBe(1);
    expect(popup['processFilterCount']('all')).toBe(1);
    expect(popup['processFilterCount']('running')).toBe(0);
    popup['reconcileProcessListMetadata'](state);
    expect(popup['processFilterCount']('running')).toBe(0);
    expect(popup['state']()?.filterCounts).toEqual(state.filterCounts);
    popup['openDetail'](rule);
    expect(popup['notificationsPopupModel']().headerControls).toEqual([]);
  });

  it('presents task results and recent history and closes a read-only detail without saving', async () => {
    const rule = job();
    rule.adminManageable = false;
    const time = '2027-01-02T03:04:05Z';
    const task = { taskKey: 'send', status: 'scheduled', lastRunAtIso: time, nextDueAtIso: time, detail: 'later', affectedCount: 0 };
    rule.taskResults = [task, { ...task, taskKey: 'sync', status: 'error', nextDueAtIso: '' }];
    rule.runHistory = [{ id: 'one', trigger: 'manual', runnerUser: 'admin', processedCount: 2, status: 'completed',
      startedAtIso: time, finishedAtIso: '', durationMillis: 999, detail: 'sent' }];
    const { popup, api } = jobs(rule);
    popup['openDetail'](rule);
    popup['openScheduleEditor']();
    expect(popup['schedule']()).toBeNull();
    const detail = popup['detail']()!;
    expect(detail.history).toMatchObject([{ icon: 'check_circle', duration: '999ms' }]);
    expect(detail.tasks).toMatchObject([{ icon: 'schedule', nextDue: expect.any(String) }, { icon: 'error', nextDue: '' }]);
    expect(detail.popup.headerActions?.[0]).toMatchObject({ disabled: true });
    await popup['saveAndCloseDetail']();
    expect(api.saveNotificationCenter).not.toHaveBeenCalled();
    expect(popup['detail']()).toBeNull();
    expect(['running', 'skipped', 'suspended', 'failed', 'other'].map(status => popup['historyStatusIcon'](status)))
      .toEqual(['autorenew', 'skip_next', 'pause_circle', 'error', 'help_outline']);
    expect(popup['actionDescription'](' send ')).toBe('send.description');
    expect(popup['actionDescription']('')).toBeTruthy();
  });

  it('preserves a completed run against stale start, completion and repeated events', () => {
    const rule = job();
    rule.runState = { ...rule.runState, lastRunStatus: 'completed', currentStatus: 'completed',
      startedAtIso: '2026-04-04T10:00:00Z', finishedAtIso: '2026-04-04T11:00:00Z' };
    const { popup, emit } = jobs(rule);
    const original = popup['selectedRule']();
    emit({ ...rule, ruleKey: '  ' });
    emit(clone(rule));
    emit({ ...rule, runState: { ...rule.runState, startedAtIso: '2026-04-04T09:00:00Z' } });
    emit({ ...rule, runState: { ...rule.runState, currentStatus: 'running' } });
    emit({ ...rule, runState: { ...rule.runState, finishedAtIso: '2026-04-04T10:50:00Z' } });
    expect(popup['selectedRule']()).toBe(original);
    emit({ ...rule, runState: { ...rule.runState, startedAtIso: '2026-04-04T12:00:00Z', currentStatus: 'running', finishedAtIso: '' } });
    expect(popup['selectedRule']()?.runState.currentStatus).toBe('running');
  });

  it('wires the schedule, parameter and detail popup actions to the active editor', async () => {
    const rule = job();
    rule.parameters = [{ key: 'name', group: 'General', label: 'Name', valueType: 'text' }];
    const { popup, api } = jobs(rule);
    const click = (id: string) => ({
      action: { id, icon: 'check' }, sourceEvent: new Event('click', { cancelable: true })
    });
    popup['openDetail'](rule);
    popup['openScheduleEditor']();
    popup['updateScheduleEditorDraft'](rule, { startTime: '16:00', intervalAmount: 2, intervalUnit: 'hours' });
    expect(popup['dirtyRules']()[rule.ruleKey]).toBe('timing');
    expect(popup['detail']()?.popup.headerActions?.[0]).toMatchObject({ active: true, palette: 'danger' });
    const schedule = popup['scheduleEditorPopupModel']();
    const cancel = click('schedule-close');
    schedule.onAction!(cancel);
    expect(cancel.sourceEvent.defaultPrevented).toBe(true);
    expect(popup['schedule']()).toBeNull();
    expect(popup['selectedRule']()?.timing).toEqual(rule.timing);
    expect(popup['dirtyRules']()[rule.ruleKey]).toBeUndefined();
    popup['openScheduleEditor']();
    schedule.onClose!(new Event('click'));
    expect(popup['scheduleEditorDraft']()).toBeNull();
    popup['openScheduleEditor']();
    await popup['onScheduleEditorPopupAction'](click('schedule-save'));
    expect(popup['scheduleEditorDraft']()).toBeNull();
    popup['openParameterEditor'](rule);
    const parameters = popup['parameterEditorPopupModel']();
    parameters.onAction!(click('parameter-close'));
    expect(popup['parameterDraft']()).toBeNull();
    popup['openParameterEditor'](rule);
    parameters.onClose!(new Event('click'));
    expect(popup['parameterDraft']()).toBeNull();
    popup['openParameterEditor'](rule);
    await popup['onParameterEditorPopupAction'](click('parameter-save'));
    expect(popup['parameterDraft']()).toBeNull();
    const detail = popup['detail']()!.popup;
    detail.onAction!(click('process-detail-close'));
    expect(popup['detail']()).toBeNull();
    popup['openDetail'](rule);
    detail.onClose!(new Event('click'));
    expect(popup['detail']()).toBeNull();
    popup['openDetail'](rule);
    api.saveNotificationCenter.mockRejectedValueOnce(new Error('offline'));
    await popup['onProcessDetailPopupAction'](click('process-detail-save'));
    expect(popup['detail']()?.rule.ruleKey).toBe(rule.ruleKey);
    await popup['onProcessDetailPopupAction'](click('process-detail-save'));
    expect(popup['detail']()).toBeNull();
    expect(api.saveNotificationCenter).toHaveBeenCalledTimes(4);
  });

  it('uses the SmartList identity and equality rules for unchanged saves and loading states', async () => {
    const { popup, rule } = jobs();
    const config = popup['processListConfig'];
    const cache = config.cacheable;
    if (!cache || typeof cache === 'boolean') throw new Error('Missing cache config');
    const query = listQuery('all');
    expect(config.trackBy?.(0, rule)).toBe(rule.ruleKey);
    expect(cache.identity?.(rule, 0, query)).toBe(rule.ruleKey);
    expect(cache.equals?.(rule, clone(rule), 0, query)).toBe(true);
    expect(cache.equals?.(rule, { ...rule, enabled: false }, 0, query)).toBe(false);
    if (typeof config.emptyLabel === 'function') expect(config.emptyLabel(query)).toBe('admin.jobs.empty.filter');
    const syncVisibleItems = vi.fn().mockReturnValue(false);
    Object.assign(popup, { processSmartList: { syncVisibleItems, visibleItemByKey: () => rule } });
    const state = centerState(rule);
    popup['applyProcessCenterState'](state);
    const [items, options] = syncVisibleItems.mock.calls[0];
    expect(options.equals(items[0], clone(rule))).toBe(true);
    expect(options.trackBy(0, items[0])).toBe(rule.ruleKey);
    expect(popup['selectedRule']()).toBe(rule);
    const original = popup['state']();
    popup['onProcessListStateChange']({ ...smartListState([]), initialLoading: true });
    expect(popup['state']()).toBe(original);
    popup['selectRule']('other');
    popup['state'].set(null);
    expect(await popup['save']()).toBe(false);
    popup['applyProcessCenterState'](state);
    expect(popup['state']()?.rules).toEqual([rule]);
  });

  it('does not save or open an empty schedule and falls back to the configured interval in minutes', async () => {
    const rule = job();
    rule.timing.intervalAmount = null;
    rule.timing.intervalUnit = null;
    rule.timing.intervalSeconds = 0;
    rule.timing.intervalMinutes = 180;
    const { popup, api } = jobs(rule);
    popup['openScheduleEditor']();
    expect(popup['scheduleEditorDraft']()).toMatchObject({ intervalAmount: 3, intervalUnit: 'hours' });
    popup['selectRule']('gone');
    popup['state'].set(null);
    expect(popup['selectedRule']()).toBeNull();
    popup['openScheduleEditor']();
    await popup['saveScheduleEditor']();
    expect(api.saveNotificationCenter).not.toHaveBeenCalled();
    expect(popup['scheduleEditorDraft']()).toBeNull();
  });

  it('publishes the service page through the configured loader', async () => {
    const { popup, api, rule } = jobs();
    const page = await new Promise<PageResult<AdminNotificationRule>>((resolve, reject) => {
      popup['processListLoadPage'](listQuery('all')).subscribe({ next: resolve, error: reject });
    });
    expect(page.items).toEqual([rule]);
    expect(api.loadNotificationCenter).toHaveBeenCalledOnce();
    popup['timingDirtyKeys'].set(new Set(['refresh']));
    popup['parameterDirtyKeys'].set(new Set(['notify']));
    expect(popup['dirtyRules']()).toEqual({ refresh: 'timing', notify: 'parameters' });
  });

  it('accepts equivalent copied history and replaces a changed entry without losing the next run', () => {
    const rule = job();
    rule.runState.nextRunAtIso = '2027-01-03T11:00:00Z';
    rule.runHistory = [{ id: 'one', trigger: 'manual', runnerUser: 'admin', processedCount: 1, status: 'completed',
      startedAtIso: '2027-01-03T10:00:00Z', finishedAtIso: '', durationMillis: 15, detail: 'done' }];
    const { popup } = jobs(rule);
    const incoming = clone(rule);
    expect(popup['mergeRuleRuntime'](rule, incoming)).toBe(rule);
    incoming.runHistory[0].processedCount = 3;
    expect(popup['mergeRuleRuntime'](rule, incoming).runHistory[0].processedCount).toBe(3);
    incoming.runState.nextRunAtIso = '';
    expect(popup['mergeRuleRuntime'](rule, incoming).runState.nextRunAtIso).toBe(rule.runState.nextRunAtIso);
    expect(rule.runHistory[0].processedCount).toBe(1);
  });

  it('keeps stable job order and updates only the selected entry when priorities tie', async () => {
    const first = { ...job(), ruleKey: 'a', priority: 1, label: 'Same' };
    const second = { ...job(), ruleKey: 'b', priority: 1, label: 'Same' };
    const third = { ...job(), ruleKey: 'c', priority: 1, label: 'Third' };
    const last = { ...job(), ruleKey: 'z', priority: 0, label: 'Fallback' };
    const { popup, api } = jobs(last, third, second, first);
    expect(popup['processRules']().map(item => item.ruleKey)).toEqual(['a', 'b', 'c', 'z']);
    expect(popup['processListSortKey'](last, 'all').slice(1)).toEqual([1000, 'Fallback', 'z']);
    await popup['toggleSuspended'](second);
    const saved = api.saveNotificationCenter.mock.calls[0][0];
    expect(saved[0]).toBe(first);
    expect(saved[1].enabled).toBe(false);
    expect(saved[2]).toBe(third);
    expect(saved[3]).toBe(last);
  });

  it('renders missing optional settings for an unmanaged, suspended process', () => {
    const { popup, rule, activeUserId } = jobs();
    rule.ruleKey = 'custom';
    rule.label = '';
    rule.description = '';
    rule.actionKey = ' ';
    rule.manualRunEnabled = false;
    rule.adminManageable = false;
    rule.enabled = false;
    rule.runState.currentStatus = '';
    rule.timing.time = '';
    rule.timing.intervalAmount = null;
    rule.timing.intervalUnit = null;
    rule.timing.intervalSeconds = 0;
    rule.timing.intervalMinutes = 0;
    delete rule.parameters;
    delete rule.scheduleSlots;
    const pipe = new ProcessRowPipe();
    expect(pipe.transform(rule, false, 'custom:suspend')).toMatchObject({
      kind: 'suspended', title: 'custom', interval: { value: 1, unitKey: 'admin.jobs.interval.minute' },
      parameters: false, manageable: false, suspending: true
    });
    rule.enabled = true;
    rule.ruleKey = '';
    const fallback = pipe.transform(rule, false, '');
    expect(fallback.title).toBeTruthy();
    expect(fallback.kind).toBe('ready');
    expect(popup['startTime'](rule)).toBe('09:00');
    expect(popup['parameterSignature'](rule)).toBe('');
    expect(popup['lastFailedSortValue'](rule)).toBe(0);
    expect(popup['hasNewerFinishedRun'](rule, '')).toBe(false);
    activeUserId.set(' ');
    expect(popup['activeAdminId'](' operator ')).toBe('operator');
    expect(popup['activeAdminId']()).toBe('');
  });

  it('handles invalid durations and retains midnight in the editor', () => {
    const { popup, rule } = jobs();
    expect(popup['durationBetween']('', '')).toBe(0);
    expect(popup['durationBetween']('2026-01-01', 'bad')).toBe(0);
    rule.timing.time = '00:00';
    popup['updateScheduleEditorDraft'](rule, null);
    expect(popup['scheduleEditorDraft']()).toEqual({ startTime: '00:00', intervalAmount: 1, intervalUnit: 'minutes' });
    expect(popup['intervalExpression'](rule)).toBe('0 0/1 * * * ?');
  });

  it('keeps live detail data when the list moves to a different filter', () => {
    const { popup, rule, emit } = jobs();
    popup['openDetail'](rule);
    popup['selectProcessFilter']('failed');
    popup['reconcileProcessListState']([], centerState(rule));
    emit({ ...rule, runState: { ...rule.runState, progressPercent: 70 } });
    expect(popup['state']()?.rules).toEqual([]);
    expect(popup['detail']()?.rule.runState.progressPercent).toBe(70);
    popup['closeDetail']();
    popup['reconcileProcessListState']([], centerState(rule));
    expect(popup['selectedRuleKey']()).toBe('');
    popup['state'].set(null);
    expect(popup['notificationsPopupModel']().subtitle).toMatch(/^0 /);
    expect(popup['processFilterCount']()).toBe(0);
  });

  it('handles a missing jobs payload, falls back to empty counts, and keeps metadata through a refresh', () => {
    const { popup, rule } = jobs();
    const empty = { updatedDate: '' } as AdminNotificationCenterState;
    const normalized = popup['ensureProcessRules'](empty);
    expect(normalized.rules).toEqual([]);
    expect(normalized.updatedDate).toBeTruthy();
    popup['state'].set(null);
    popup['reconcileProcessListState']([], empty);
    expect(popup['state']()).toMatchObject({ rules: [], emailTemplates: [], filterCounts: {} });
    const data = centerState(rule);
    popup['state'].set(empty);
    popup['reconcileProcessListMetadata'](empty);
    expect(popup['state']()).toBe(empty);
    popup['reconcileProcessListMetadata']({ ...data, updatedDate: '' });
    expect(popup['state']()?.updatedDate).toBe('');
    const previous = popup['state']()!;
    popup['reconcileProcessListMetadata'](empty);
    expect(popup['state']()).toBe(previous);
    popup['state'].set({ ...empty, rules: data.rules });
    popup['reconcileProcessListState'](data.rules, empty);
    expect(popup['selectedRule']()).toBe(rule);
    popup['reconcileProcessListState'](data.rules, data);
    expect(popup['processFilterCount']('active')).toBe(1);
  });

  it('allows a new server page to publish its own rows and never falls back to a scan on keyed removal', () => {
    const { popup, rule, emit } = jobs();
    const list = { syncVisibleItems: vi.fn().mockReturnValue(true), visibleItemByKey: vi.fn().mockReturnValue(rule),
      patchVisibleItemByKey: vi.fn().mockReturnValue(false), patchVisibleItem: vi.fn() };
    Object.assign(popup, { processSmartList: list });
    popup['applyProcessCenterState'](centerState(rule));
    expect(list.syncVisibleItems).toHaveBeenCalledOnce();
    popup['selectProcessFilter']('active');
    popup['openDetail'](rule);
    emit({ ...rule, runState: { ...rule.runState, progressPercent: 60 } });
    expect(list.patchVisibleItemByKey).toHaveBeenCalledExactlyOnceWith(rule.ruleKey, expect.any(Function));
    expect(list.patchVisibleItem).not.toHaveBeenCalled();
    expect(popup['state']()?.rules[0].runState.progressPercent).toBe(0);
    expect(popup['detail']()?.rule.runState.progressPercent).toBe(60);
  });

  it('accepts partial live events without adding phantom runs', async () => {
    const { popup, api, rule, emit } = jobs();
    emit({} as AdminNotificationRule);
    const legacy = { ...rule, runHistory: undefined } as unknown as AdminNotificationRule;
    expect(popup['history'](legacy)).toEqual([]);
    expect(popup['lastFailedSortValue'](legacy)).toBe(0);
    expect(popup['mergeRuleRuntime'](legacy, legacy)).toBe(legacy);
    popup['applyProcessCenterState'](centerState(legacy));
    api.runNotificationRule.mockImplementation(async () => {
      emit({ ...legacy, runState: { ...legacy.runState, currentStatus: 'running', progressDetail: '' } });
      return { status: 'running', detail: 'queued' };
    });
    await popup['run'](legacy);
    expect(popup['selectedRule']()?.runState.progressDetail).toBe('queued');
    popup['applyProcessCenterState'](centerState(legacy));
    api.runNotificationRule.mockImplementation(async () => {
      emit({ ...legacy, runState: { ...legacy.runState, startedAtIso: '', progressPercent: 90 } });
      return { status: 'completed', detail: 'ok', affectedCount: 1 };
    });
    await popup['run'](legacy);
    const saved = popup['selectedRule']()!;
    expect(saved.runHistory).toMatchObject([{ durationMillis: 0, processedCount: 1 }]);
    saved.runHistory[0].status = '';
    expect(popup['lastFailedSortValue'](saved)).toBe(0);
    expect(new ProcessRowPipe().transform(legacy, true, '').running).toBe(true);
  });

  it('compares normalized job parameters by key and ignores obsolete or incomplete settings', () => {
    const { popup, rule } = jobs();
    const field = { valueType: 'number', label: 'Size', group: 'Defaults', key: ' size ', numberValue: Number.NaN } as const;
    const text = { ...field, valueType: 'text', key: 'mode' } as const;
    const missing = { ...field, key: undefined } as unknown as typeof field;
    rule.parameters = [missing, { ...field, key: 'jobs.process.randomGroups.historyPenalty' }, field, text];
    expect(popup['parameterSignature'](rule)).toBe('mode:text:|size:number:0');
    expect(popup['parameterSignatureFromFields']([text, field])).toBe(popup['parameterSignature'](rule));
    expect(popup['parameterValueLabel'](text)).toBe('');
    expect(popup['parameterValueLabel']({ ...field, numberValue: 4 })).toBe('4');
    popup['updateParameterText'](text, null as unknown as string);
    expect(popup['parameterValueLabel'](text)).toBe('');
    popup['openParameterEditor']({ ...rule, parameters: [missing] });
    expect(popup['parameterDraft']()).toBeNull();
  });

  it('leaves editors open for unrelated actions and falls back to the default filter presentation', () => {
    const { popup, rule } = jobs();
    const unknown = 'retired' as ProcessListFilter;
    expect(popup['processFilterIcon'](unknown)).toBe('list');
    expect(popup['processFilterLabel'](unknown)).toBe(popup['processFilterLabel']('all'));
    const action = { action: { id: 'help', icon: 'help' }, sourceEvent: new Event('click') };
    popup['openDetail'](rule);
    popup['detail']()!.popup.onAction!(action);
    expect(popup['detailOpen']()).toBe(true);
    popup['openScheduleEditor']();
    popup['scheduleEditorPopupModel']().onAction!(action);
    expect(popup['scheduleEditorOpen']()).toBe(true);
    popup['openParameterEditor']({ ...rule, parameters: [
      { key: 'name', group: 'General', label: 'Name', valueType: 'text' }
    ] });
    popup['parameterEditorPopupModel']().onAction!(action);
    expect(popup['parameterDraft']()).not.toBeNull();
  });

  it('renders actual SmartList rows and disables changes on a read-only job', async () => {
    const rule = { ...job(), label: 'Weekly digest', adminManageable: false, manualRunEnabled: false };
    const { api, activePopup } = configureJobs(rule);
    const fixture = TestBed.createComponent(AdminNotificationsPopupComponent);
    fixture.detectChanges();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('.process-list-name strong')?.textContent).toContain('Weekly digest');
    });
    const row = fixture.nativeElement.querySelector('.process-list-actions');
    const [details, suspend, run] = row.querySelectorAll('button');
    expect(details.disabled).toBe(false);
    expect(suspend.disabled).toBe(true);
    expect(run.disabled).toBe(true);
    expect(api.loadNotificationCenter).toHaveBeenCalledOnce();
    activePopup.set('');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.process-list-actions')).toBeNull();
  });

  it('records an immediate completion without a previous history or server status update', async () => {
    const legacy = { ...job(), runHistory: undefined } as unknown as AdminNotificationRule;
    const { popup, api } = jobs(legacy);
    expect(popup['shouldApplyRuntimeState'](legacy, { ...legacy.runState, currentStatus: '' })).toBe(true);
    api.runNotificationRule.mockResolvedValue({ status: 'completed', affectedCount: 2, detail: 'done' });
    await popup['run'](legacy);
    expect(popup['selectedRule']()?.runHistory).toMatchObject([{ processedCount: 2, status: 'completed' }]);
  });
});
