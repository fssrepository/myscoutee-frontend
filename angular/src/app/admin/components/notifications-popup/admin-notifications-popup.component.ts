import { AdminConfigurationBuilder } from '../../../shared/core/base/builders/administration/admin-configuration.builder';
import { AppUtils } from '@fssrepository/myscoutee-base/app/shared/core/base/app-utils';
import {
  CommonModule
} from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  OnDestroy,
  Pipe,
  type PipeTransform,
  ViewChild,
  computed,
  effect,
  inject,
  signal
} from '@angular/core';
import {
  FormsModule
} from '@angular/forms';
import {
  MatIconModule
} from '@angular/material/icon';
import { from } from 'rxjs';

import {
  AdminNotificationsService,
  I18nService
} from '../../../shared/core';
import type {
  AdminNotificationCenterState,
  AdminNotificationProcessFilter,
  AdminNotificationRule,
  AdminNotificationRuleLiveEvent,
  AdminNotificationRuleParameter,
  AdminNotificationRunHistoryEntry,
  AdminNotificationScheduleSlot,
  AdminNotificationIntervalUnit
} from '../../../shared/core';
import {
  type ListQuery,
  type PageResult,
  I18nPipe,
  type AppMenuItem,
  type AppMenuItemSelectEvent,
  type AppMenuModel,
  FormFlowComponent,
  type FormFlowModel,
  PopupComponent,
  type PopupActionEvent,
  type PopupMenuSelectEvent,
  type PopupModel,
  IndicatorComponent,
  SmartListComponent,
  type SmartListConfig,
  type SmartListLoadPage,
  type SmartListStateChange
} from '@fssrepository/myscoutee-components';

import {
  AdminMenuStore
} from '../../../shared/ui/context/stores/admin/admin-menu.store';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';

const PROCESS_LIST_FILTER = {
  all: 'all',
  active: 'active',
  suspended: 'suspended',
  running: 'running',
  failed: 'failed'
} as const;
type ProcessListFilter = AdminNotificationProcessFilter;
type ProcessFilterMenuItemId = 'process-filter-menu' | `process-filter:${ProcessListFilter}`;

interface ProcessFilterMenuContext {
  filter: ProcessListFilter;
}

interface ProcessListFilters {
  filter: ProcessListFilter;
}

const PROCESS_STATUS_KIND = {
  running: 'running',
  failed: 'failed',
  missed: 'missed',
  suspended: 'suspended',
  ready: 'ready'
} as const;
type ProcessStatusKind = typeof PROCESS_STATUS_KIND[keyof typeof PROCESS_STATUS_KIND];

const PROCESS_TOGGLE_KIND = {
  enabled: 'enabled',
  suspended: 'suspended'
} as const;
type ProcessToggleKind = typeof PROCESS_TOGGLE_KIND[keyof typeof PROCESS_TOGGLE_KIND];

const PROCESS_RUNTIME_STATUS = {
  idle: 'idle',
  running: 'running',
  suspended: 'suspended',
  completed: 'completed',
  failed: 'failed',
  error: 'error',
  missed: 'missed',
  skipped: 'skipped'
} as const;

const PROCESS_TRIGGER_KIND = {
  scheduledProcess: 'scheduled_process'
} as const;

const ADMIN_POPUP_KEY = 'notifications';

const TIMING_MODE = {
  interval: 'interval'
} as const;

const PROCESS_RUN_TRIGGER = {
  manual: 'manual'
} as const;

const PROCESS_ROW_ACTION = {
  suspend: 'suspend',
  run: 'run'
} as const;

const OBSOLETE_NOTIFICATION_RULE_PARAMETER_KEYS = new Set([
  'jobs.process.randomGroups.historyPenalty'
]);

const SCHEDULE_FREQUENCY = {
  daily: 'daily',
  weekly: 'weekly',
  biWeekly: 'bi-weekly',
  monthly: 'monthly',
  yearly: 'yearly',
  oneTime: 'one-time'
} as const;

const INTERVAL_UNIT = {
  seconds: 'seconds',
  minutes: 'minutes',
  hours: 'hours',
  days: 'days',
  weeks: 'weeks',
  months: 'months',
  years: 'years'
} as const;
type IntervalUnit = AdminNotificationIntervalUnit;

interface ScheduleEditorFormValue {
  startTime: string;
  intervalAmount: number;
  intervalUnit: IntervalUnit;
}

interface ScheduleEditorBaseline {
  ruleKey: string;
  timing: AdminNotificationRule['timing'];
  scheduleSlots?: AdminNotificationScheduleSlot[];
}

const INTERVAL_UNIT_SECONDS: Record<IntervalUnit, number> = {
  [INTERVAL_UNIT.seconds]: 1,
  [INTERVAL_UNIT.minutes]: 60,
  [INTERVAL_UNIT.hours]: 3600,
  [INTERVAL_UNIT.days]: 86400,
  [INTERVAL_UNIT.weeks]: 604800,
  [INTERVAL_UNIT.months]: 2592000,
  [INTERVAL_UNIT.years]: 31536000
};

const INTERVAL_UNIT_OPTIONS: Array<{ value: IntervalUnit; labelKey: string }> = [
  { value: INTERVAL_UNIT.seconds, labelKey: 'admin.jobs.interval.seconds' },
  { value: INTERVAL_UNIT.minutes, labelKey: 'admin.jobs.interval.minutes' },
  { value: INTERVAL_UNIT.hours, labelKey: 'admin.jobs.interval.hours' },
  { value: INTERVAL_UNIT.days, labelKey: 'admin.jobs.interval.days' },
  { value: INTERVAL_UNIT.weeks, labelKey: 'admin.jobs.interval.weeks' },
  { value: INTERVAL_UNIT.months, labelKey: 'admin.jobs.interval.months' },
  { value: INTERVAL_UNIT.years, labelKey: 'admin.jobs.interval.years' }
];

const SCHEDULE_INTERVAL_UNIT_ITEMS: readonly AppMenuItem<string, unknown>[] = INTERVAL_UNIT_OPTIONS.map(option => {
  const presentationByUnit: Record<IntervalUnit, Pick<AppMenuItem<string, unknown>, 'icon' | 'palette'>> = {
    [INTERVAL_UNIT.seconds]: { icon: 'timer', palette: 'orange' },
    [INTERVAL_UNIT.minutes]: { icon: 'schedule', palette: 'blue' },
    [INTERVAL_UNIT.hours]: { icon: 'access_time', palette: 'teal' },
    [INTERVAL_UNIT.days]: { icon: 'today', palette: 'green' },
    [INTERVAL_UNIT.weeks]: { icon: 'calendar_view_week', palette: 'cyan' },
    [INTERVAL_UNIT.months]: { icon: 'calendar_month', palette: 'amber' },
    [INTERVAL_UNIT.years]: { icon: 'event_available', palette: 'gold' }
  };
  return {
    id: `schedule-interval-unit:${option.value}`,
    value: option.value,
    kind: 'radio',
    label: option.labelKey,
    ...presentationByUnit[option.value],
    surface: 'tinted'
  };
});

const SCHEDULE_EDITOR_FLOW_MODEL: FormFlowModel = {
  title: 'admin.jobs.timing',
  layout: 'grouped',
  tone: 'blue',
  header: false,
  allowMenuOverflow: true,
  summary: { enabled: false },
  completion: { controls: 'none' },
  steps: [{
    id: 'job-timing',
    title: 'admin.jobs.timing.rule',
    chrome: 'none',
    controls: [
      {
        id: 'start-time',
        bind: 'startTime',
        kind: 'date',
        layout: 'wide',
        label: 'admin.jobs.start.at',
        required: true,
        config: { model: { mode: 'time' } }
      },
      {
        id: 'interval-amount',
        bind: 'intervalAmount',
        kind: 'number',
        layout: 'half',
        label: 'admin.jobs.interval.every',
        required: true,
        min: 1,
        step: 1
      },
      {
        id: 'interval-unit',
        bind: 'intervalUnit',
        kind: 'menu',
        layout: 'half',
        label: 'admin.jobs.interval.unit',
        required: true,
        config: {
          kind: 'select',
          layout: 'row',
          panelMode: 'auto',
          closeOnSelect: true,
          trigger: {
            id: 'schedule-interval-unit',
            label: 'admin.jobs.interval.unit',
            icon: 'event_repeat',
            trailingIcon: 'expand_more',
            layout: 'field'
          },
          items: SCHEDULE_INTERVAL_UNIT_ITEMS
        }
      }
    ]
  }]
};

const JOB_I18N = {
  filter: {
    all: 'admin.jobs.filter.all',
    active: 'admin.jobs.filter.active',
    suspended: 'admin.jobs.filter.suspended',
    running: 'admin.jobs.filter.running',
    failed: 'admin.jobs.filter.failed'
  },
  status: {
    running: 'admin.jobs.status.running',
    failed: 'admin.jobs.status.failed',
    missed: 'admin.jobs.status.missed',
    suspended: 'admin.jobs.status.suspended',
    ready: 'admin.jobs.status.ready'
  },
  progress: {
    ready: 'admin.jobs.progress.ready',
    suspendedByAdmin: 'admin.jobs.progress.suspended.by.admin',
    manualRunStarted: 'admin.jobs.progress.manual.run.started'
  },
  interval: {
    title: 'admin.jobs.interval',
    description: 'admin.jobs.interval.description',
    every: 'admin.jobs.interval.every',
    second: 'admin.jobs.interval.second',
    seconds: 'admin.jobs.interval.seconds',
    minute: 'admin.jobs.interval.minute',
    hour: 'admin.jobs.interval.hour',
    hours: 'admin.jobs.interval.hours',
    day: 'admin.jobs.interval.day',
    days: 'admin.jobs.interval.days',
    minutes: 'admin.jobs.interval.minutes',
    week: 'admin.jobs.interval.week',
    weeks: 'admin.jobs.interval.weeks',
    month: 'admin.jobs.interval.month',
    months: 'admin.jobs.interval.months',
    year: 'admin.jobs.interval.year',
    years: 'admin.jobs.interval.years'
  },
  error: {
    load: 'admin.jobs.error.load',
    save: 'admin.jobs.error.save',
    run: 'admin.jobs.error.run'
  },
  process: {
    titleDefault: 'admin.jobs.process',
    descriptionDefault: 'admin.jobs.process.description.default'
  },
  action: {
    run: 'admin.jobs.run',
    none: 'admin.jobs.action.none',
    noneDescription: 'admin.jobs.action.none.description'
  },
  lastRun: {
    notRunYet: 'admin.jobs.not.run.yet',
    affected: 'admin.jobs.affected'
  },
  pending: {
    title: 'admin.jobs.pending.impact',
    notCalculated: 'admin.jobs.pending.not.calculated'
  },
  runWindow: {
    none: 'admin.jobs.run.window.none',
    oneTimeDate: 'admin.jobs.run.window.one.time.date',
    at: 'admin.jobs.run.window.at',
    onDay: 'admin.jobs.run.window.on.day'
  },
  never: 'admin.jobs.never'
} as const;

const PROCESS_FILTER_OPTIONS: Array<{ key: ProcessListFilter; labelKey: string; icon: string }> = [
  { key: PROCESS_LIST_FILTER.all, labelKey: JOB_I18N.filter.all, icon: 'list' },
  { key: PROCESS_LIST_FILTER.active, labelKey: JOB_I18N.filter.active, icon: 'play_circle' },
  { key: PROCESS_LIST_FILTER.suspended, labelKey: JOB_I18N.filter.suspended, icon: 'pause_circle' },
  { key: PROCESS_LIST_FILTER.running, labelKey: JOB_I18N.filter.running, icon: 'sync' },
  { key: PROCESS_LIST_FILTER.failed, labelKey: JOB_I18N.filter.failed, icon: 'error_outline' }
];

const PROCESS_STATUS_LABEL_KEYS: Record<ProcessStatusKind, string> = {
  [PROCESS_STATUS_KIND.running]: JOB_I18N.status.running,
  [PROCESS_STATUS_KIND.failed]: JOB_I18N.status.failed,
  [PROCESS_STATUS_KIND.missed]: JOB_I18N.status.missed,
  [PROCESS_STATUS_KIND.suspended]: JOB_I18N.status.suspended,
  [PROCESS_STATUS_KIND.ready]: JOB_I18N.status.ready
};

const PROCESS_STATUS_KIND_BY_RUNTIME_STATUS: Record<string, ProcessStatusKind> = {
  [PROCESS_RUNTIME_STATUS.failed]: PROCESS_STATUS_KIND.failed,
  [PROCESS_RUNTIME_STATUS.error]: PROCESS_STATUS_KIND.failed,
  [PROCESS_RUNTIME_STATUS.missed]: PROCESS_STATUS_KIND.missed,
  [PROCESS_RUNTIME_STATUS.skipped]: PROCESS_STATUS_KIND.missed
};

const PROCESS_TOGGLE_STATES: Record<ProcessToggleKind, { currentStatus: string; progressDetailKey: string }> = {
  [PROCESS_TOGGLE_KIND.enabled]: {
    currentStatus: PROCESS_RUNTIME_STATUS.idle,
    progressDetailKey: JOB_I18N.progress.ready
  },
  [PROCESS_TOGGLE_KIND.suspended]: {
    currentStatus: PROCESS_RUNTIME_STATUS.suspended,
    progressDetailKey: JOB_I18N.progress.suspendedByAdmin
  }
};

const PROCESS_ICON = {
  running: 'sync',
  suspended: 'pause_circle',
  manual: 'play_circle',
  manageable: 'tune',
  default: 'settings_suggest',
  filterFallback: 'list'
} as const;

const PROCESS_RULE_ICONS: Record<string, string> = {
  'event-random-groups': 'hub',
  'event-met-groups': 'handshake',
  'event-auto-inviter': 'person_add',
  'event-tournament-review': 'emoji_events',
  'event-counter-expiry': 'event_available',
  'event-checkout-basket-purge': 'shopping_basket',
  'notification-outbox': 'notifications_active',
  'affinity-recompute': 'sync_alt',
  'affinity-graph-layout': 'account_tree',
  'scheduled-messages': 'schedule_send',
  'account-purge': 'delete_sweep'
};

const PROCESS_RULE_PALETTES: Record<string, string> = {
  'event-random-groups': 'blue',
  'event-met-groups': 'green',
  'event-auto-inviter': 'purple',
  'event-tournament-review': 'gold',
  'event-counter-expiry': 'blue',
  'event-checkout-basket-purge': 'green',
  'notification-outbox': 'violet',
  'affinity-recompute': 'violet',
  'affinity-graph-layout': 'violet',
  'scheduled-messages': 'blue',
  'payment-method-expiry': 'green',
  'account-purge': 'slate'
};

const PROCESS_NEXT_RUN_SORT_FILTERS = new Set<ProcessListFilter>([
  PROCESS_LIST_FILTER.active,
  PROCESS_LIST_FILTER.running
]);
const PROCESS_LIST_POLL_INTERVAL_MS = 5_000;
const PROCESS_FAILED_SORT_FILTERS = new Set<ProcessListFilter>([
  PROCESS_LIST_FILTER.failed
]);
const PROCESS_PROBLEM_RUNTIME_STATUSES = new Set<string>([
  PROCESS_RUNTIME_STATUS.failed,
  PROCESS_RUNTIME_STATUS.error,
  PROCESS_RUNTIME_STATUS.missed,
  PROCESS_RUNTIME_STATUS.skipped
]);
const PROCESS_FINISHED_RUNTIME_STATUSES = new Set<string>([
  PROCESS_RUNTIME_STATUS.completed,
  PROCESS_RUNTIME_STATUS.failed,
  PROCESS_RUNTIME_STATUS.error,
  PROCESS_RUNTIME_STATUS.missed,
  PROCESS_RUNTIME_STATUS.skipped
]);

const DEFAULT_RUN_WINDOW = {
  frequency: SCHEDULE_FREQUENCY.daily,
  dayOfWeek: 1,
  time: '09:00',
  timezone: 'UTC',
  actionKey: '',
  enabled: true
} as const;
const DEFAULT_PRIMARY_TIMING = {
  mode: TIMING_MODE.interval,
  intervalMinutes: 1440
} as const;

const STATUS_CLASS_PREFIX = 'is-';

function isRuntimeStatus(value: string | null | undefined, expected: string): boolean {
  return `${value || ''}`.trim().toLowerCase() === expected;
}

function hasFinishedCurrentRun(rule: AdminNotificationRule): boolean {
  const startedAt = Date.parse(rule.runState.startedAtIso || '');
  const finishedAt = Date.parse(rule.runState.finishedAtIso || rule.runState.lastRunAtIso || '');
  const lastStatus = `${rule.runState.lastRunStatus || ''}`.trim().toLowerCase();
  return Number.isFinite(finishedAt)
    && (!Number.isFinite(startedAt) || finishedAt >= startedAt)
    && PROCESS_FINISHED_RUNTIME_STATUSES.has(lastStatus);
}

function canManageProcess(rule: AdminNotificationRule): boolean {
  return rule.adminManageable === true;
}

function hasJobParameters(rule: AdminNotificationRule): boolean {
  return (rule.parameters ?? []).some(field => `${field.key ?? ''}`.trim());
}

function processTitle(rule: AdminNotificationRule): string {
  return rule.label || rule.ruleKey || JOB_I18N.process.titleDefault;
}

function shortDate(value: string): string {
  const parsed = Date.parse(value || '');
  if (!Number.isFinite(parsed)) {
    return value || JOB_I18N.never;
  }
  return new Date(parsed).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function resolveIntervalAmount(rule: AdminNotificationRule): number {
  const explicitAmount = Math.trunc(Number(rule.timing?.intervalAmount) || 0);
  if (explicitAmount > 0 && isIntervalUnit(rule.timing?.intervalUnit)) {
    return explicitAmount;
  }
  const slotAmount = runWindowIntervalAmount(rule);
  if (slotAmount > 0) {
    return slotAmount;
  }
  const explicitSeconds = Math.trunc(Number(rule.timing?.intervalSeconds) || 0);
  if (explicitSeconds > 0) {
    const unit = fixedIntervalUnitForSeconds(explicitSeconds);
    return Math.max(1, Math.trunc(explicitSeconds / INTERVAL_UNIT_SECONDS[unit]));
  }
  const minutes = Math.max(1, Math.trunc(Number(rule.timing?.intervalMinutes) || 1));
  const unit = fixedIntervalUnitForSeconds(minutes * INTERVAL_UNIT_SECONDS.minutes);
  return Math.max(1, Math.trunc((minutes * INTERVAL_UNIT_SECONDS.minutes) / INTERVAL_UNIT_SECONDS[unit]));
}

function resolveIntervalUnit(rule: AdminNotificationRule): IntervalUnit {
  if (isIntervalUnit(rule.timing?.intervalUnit)) {
    return rule.timing.intervalUnit;
  }
  const slotUnit = runWindowIntervalUnit(rule);
  if (slotUnit) {
    return slotUnit;
  }
  const explicitSeconds = Math.trunc(Number(rule.timing?.intervalSeconds) || 0);
  if (explicitSeconds > 0) {
    return fixedIntervalUnitForSeconds(explicitSeconds);
  }
  return fixedIntervalUnitForSeconds(Math.max(1, Math.trunc(Number(rule.timing?.intervalMinutes) || 1)) * INTERVAL_UNIT_SECONDS.minutes);
}

function runWindows(rule: AdminNotificationRule): AdminNotificationScheduleSlot[] {
  return rule.scheduleSlots ?? [];
}

function runWindowIntervalAmount(rule: AdminNotificationRule): number {
  const first = runWindows(rule)[0];
  if (!first) {
    return 0;
  }
  if (first.frequency === SCHEDULE_FREQUENCY.biWeekly) {
    return 2;
  }
  return 1;
}

function runWindowIntervalUnit(rule: AdminNotificationRule): IntervalUnit | null {
  const first = runWindows(rule)[0];
  if (!first) {
    return null;
  }
  if (first.frequency === SCHEDULE_FREQUENCY.weekly || first.frequency === SCHEDULE_FREQUENCY.biWeekly) {
    return INTERVAL_UNIT.weeks;
  }
  if (first.frequency === SCHEDULE_FREQUENCY.monthly) {
    return INTERVAL_UNIT.months;
  }
  if (first.frequency === SCHEDULE_FREQUENCY.yearly) {
    return INTERVAL_UNIT.years;
  }
  return INTERVAL_UNIT.days;
}

function fixedIntervalUnitForSeconds(seconds: number): IntervalUnit {
  const value = Math.max(1, Math.trunc(Number(seconds) || 1));
  if (value % INTERVAL_UNIT_SECONDS.years === 0) {
    return INTERVAL_UNIT.years;
  }
  if (value % INTERVAL_UNIT_SECONDS.months === 0) {
    return INTERVAL_UNIT.months;
  }
  if (value % INTERVAL_UNIT_SECONDS.weeks === 0) {
    return INTERVAL_UNIT.weeks;
  }
  if (value % INTERVAL_UNIT_SECONDS.days === 0) {
    return INTERVAL_UNIT.days;
  }
  if (value % INTERVAL_UNIT_SECONDS.hours === 0) {
    return INTERVAL_UNIT.hours;
  }
  if (value % INTERVAL_UNIT_SECONDS.minutes === 0) {
    return INTERVAL_UNIT.minutes;
  }
  return INTERVAL_UNIT.seconds;
}

function intervalUnitLabelKey(unit: IntervalUnit, amount: number): string {
  const plural = Math.max(1, Math.trunc(Number(amount) || 1)) !== 1;
  switch (unit) {
    case INTERVAL_UNIT.seconds:
      return plural ? JOB_I18N.interval.seconds : JOB_I18N.interval.second;
    case INTERVAL_UNIT.minutes:
      return plural ? JOB_I18N.interval.minutes : JOB_I18N.interval.minute;
    case INTERVAL_UNIT.hours:
      return plural ? JOB_I18N.interval.hours : JOB_I18N.interval.hour;
    case INTERVAL_UNIT.days:
      return plural ? JOB_I18N.interval.days : JOB_I18N.interval.day;
    case INTERVAL_UNIT.weeks:
      return plural ? JOB_I18N.interval.weeks : JOB_I18N.interval.week;
    case INTERVAL_UNIT.months:
      return plural ? JOB_I18N.interval.months : JOB_I18N.interval.month;
    case INTERVAL_UNIT.years:
      return plural ? JOB_I18N.interval.years : JOB_I18N.interval.year;
    default:
      return JOB_I18N.interval.minutes;
  }
}

function isIntervalUnit(value: unknown): value is IntervalUnit {
  return Object.values(INTERVAL_UNIT).includes(value as IntervalUnit);
}


function processInterval(rule: AdminNotificationRule) {
  const value = resolveIntervalAmount(rule);
  return { value, unitKey: intervalUnitLabelKey(resolveIntervalUnit(rule), value) };
}

function processStatus(rule: AdminNotificationRule, localRun: boolean) {
  const state = rule.runState;
  const current = state.currentStatus?.trim().toLowerCase();
  const last = state.lastRunStatus?.trim().toLowerCase();
  const running = (localRun || current === PROCESS_RUNTIME_STATUS.running) && !hasFinishedCurrentRun(rule);
  const suspended = !rule.enabled || current === PROCESS_RUNTIME_STATUS.suspended;
  const fallback = suspended ? PROCESS_STATUS_KIND.suspended : PROCESS_STATUS_KIND.ready;
  const kind = running ? PROCESS_STATUS_KIND.running
    : PROCESS_STATUS_KIND_BY_RUNTIME_STATUS[last || current || ''] ?? fallback;
  const label = running ? JOB_I18N.status.running : suspended ? JOB_I18N.status.suspended
    : last ? PROCESS_STATUS_LABEL_KEYS[PROCESS_STATUS_KIND_BY_RUNTIME_STATUS[last] ?? PROCESS_STATUS_KIND.ready]
      : JOB_I18N.lastRun.notRunYet;
  const progress = Math.max(0, Math.min(running ? 99 : 100, state.progressPercent || 0));
  const icon = running ? PROCESS_ICON.running : suspended ? PROCESS_ICON.suspended
    : PROCESS_RULE_ICONS[rule.ruleKey] ?? (rule.manualRunEnabled ? PROCESS_ICON.manual : PROCESS_ICON.default);
  return { kind, label, icon, running, progress, complete: progress === 100, statusClass: STATUS_CLASS_PREFIX + kind };
}

@Pipe({ name: 'processRow', standalone: true })
export class ProcessRowPipe implements PipeTransform {
  transform(rule: AdminNotificationRule, localRun: boolean, action: string) {
    return {
      ...processStatus(rule, localRun),
      palette: PROCESS_RULE_PALETTES[rule.ruleKey] ?? 'slate',
      title: processTitle(rule),
      description: rule.description || JOB_I18N.process.descriptionDefault,
      action: rule.actionKey?.trim() || JOB_I18N.action.none,
      lastRun: shortDate(rule.runState.lastRunAtIso),
      manageable: canManageProcess(rule),
      parameters: hasJobParameters(rule),
      interval: processInterval(rule),
      suspending: action === `${rule.ruleKey}:${PROCESS_ROW_ACTION.suspend}`,
      starting: action === `${rule.ruleKey}:${PROCESS_ROW_ACTION.run}`
    };
  }
}

@Component({
  selector: 'app-admin-notifications-popup',
  standalone: true,
  imports: [
    ProcessRowPipe,
    CommonModule,
    FormsModule,
    MatIconModule,
    IndicatorComponent,
    I18nPipe,
    FormFlowComponent,
    PopupComponent,
    SmartListComponent
  ],
  templateUrl: './admin-notifications-popup.component.html',
  styleUrl: './admin-notifications-popup.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class AdminNotificationsPopupComponent implements OnDestroy {
  @ViewChild('processSmartList')
  private processSmartList?: SmartListComponent<AdminNotificationRule, ProcessListFilters>;

  protected readonly admin = inject(AdminMenuStore);
  protected readonly notificationsService = inject(AdminNotificationsService);
  private readonly i18n = inject(I18nService);
  private readonly userProfileStore = inject(WorkspaceUserProfileStore);
  protected readonly popupKey = ADMIN_POPUP_KEY;
  protected readonly jobI18n = JOB_I18N;
  protected readonly defaultRunWindow = DEFAULT_RUN_WINDOW;

  protected readonly loading = signal(false);
  protected readonly saving = signal(false);
  protected readonly runningRuleKey = signal('');
  protected readonly rowActionKey = signal('');
  protected readonly error = signal('');
  protected readonly state = signal<AdminNotificationCenterState | null>(null);
  protected readonly selectedRuleKey = signal('');
  protected readonly detailOpen = signal(false);
  protected readonly detailRule = signal<AdminNotificationRule | null>(null);
  protected readonly scheduleEditorOpen = signal(false);
  protected readonly scheduleEditorDraft = signal<ScheduleEditorFormValue | null>(null);
  protected readonly parameterDraft = signal<{ ruleKey: string; fields: AdminNotificationRuleParameter[] } | null>(null);
  protected readonly timingDirtyKeys = signal<ReadonlySet<string>>(new Set());
  protected readonly parameterDirtyKeys = signal<ReadonlySet<string>>(new Set());
  protected readonly processFilter = signal<ProcessListFilter>(PROCESS_LIST_FILTER.all);
  private processListLoadedOnce = false;
  private processBaselinesCaptured = false;
  private latestProcessCenterState: AdminNotificationCenterState | null = null;
  private unsubscribeRuntimeUpdates: (() => void) | null = null;
  private readonly timingBaselineSignatures = new Map<string, string>();
  private readonly parameterBaselineSignatures = new Map<string, string>();
  private scheduleEditorBaseline: ScheduleEditorBaseline | null = null;
  protected readonly processListQuery = computed<Partial<ListQuery<ProcessListFilters>>>(() => ({
    page: 0,
    pageSize: 100,
    sort: 'runtime',
    direction: 'asc',
    filters: { filter: this.processFilter() }
  }));
  protected readonly processListConfig: SmartListConfig<AdminNotificationRule, ProcessListFilters> = {
    pageSize: 100,
    initialPageSize: 100,
    defaultView: 'list',
    defaultSort: 'runtime',
    defaultDirection: 'asc',
    defaultFilters: { filter: PROCESS_LIST_FILTER.all },
    emptyLabel: () => this.uiText('admin.jobs.empty.filter'),
    showStickyHeader: false,
    showBackgroundLoadingProgress: false,
    pollIntervalMs: PROCESS_LIST_POLL_INTERVAL_MS,
    cacheable: {
      identity: rule => rule.ruleKey,
      equals: (current, next) => this.sameProcessRule(current, next)
    },
    sortable: {
      sortKey: (rule, _index, query) => this.processListSortKey(
        rule,
        query.filters?.filter ?? PROCESS_LIST_FILTER.all
      )
    },
    headerProgress: {
      enabled: true,
      placement: 'inline',
      tone: 'accent'
    },
    trackBy: (_index, rule) => rule.ruleKey
  };
  protected readonly processListLoadPage: SmartListLoadPage<AdminNotificationRule, ProcessListFilters> = (
    query,
    context
  ) => from(this.loadProcessListPage(query, context?.signal));

  protected readonly processFilterOptions = PROCESS_FILTER_OPTIONS;
  protected readonly processStatusLabelKeys = PROCESS_STATUS_LABEL_KEYS;
  protected readonly dirtyRules = computed(() => {
    const dirty: Record<string, 'timing' | 'parameters'> = Object.create(null);
    for (const key of this.timingDirtyKeys()) dirty[key] = 'timing';
    for (const key of this.parameterDirtyKeys()) dirty[key] = 'parameters';
    return dirty;
  });
  protected readonly scheduleEditorFlowModel = SCHEDULE_EDITOR_FLOW_MODEL;

  constructor() {
    effect(() => {
      if (this.admin.activePopup() !== ADMIN_POPUP_KEY) {
        this.error.set('');
        this.detailOpen.set(false);
        this.detailRule.set(null);
        this.scheduleEditorOpen.set(false);
        this.scheduleEditorDraft.set(null);
        this.timingDirtyKeys.set(new Set());
        this.parameterDirtyKeys.set(new Set());
        this.processListLoadedOnce = false;
        this.processBaselinesCaptured = false;
        this.latestProcessCenterState = null;
        this.stopRuntimeUpdates();
        return;
      }
      this.startRuntimeUpdates();
    });
  }

  ngOnDestroy(): void {
    this.stopRuntimeUpdates();
  }

  protected onProcessListStateChange(
    change: SmartListStateChange<AdminNotificationRule, ProcessListFilters>
  ): void {
    const centerState = this.latestProcessCenterState;
    if (!centerState || change.initialLoading) {
      return;
    }
    this.reconcileProcessListState(change.items, centerState);
  }

  private async loadProcessListPage(
    query: ListQuery<ProcessListFilters>,
    signal?: AbortSignal
  ): Promise<PageResult<AdminNotificationRule>> {
    try {
      const centerState = await this.notificationsService.loadNotificationCenter(
        this.activeAdminId(),
        {
          skipDemoDelay: this.processListLoadedOnce,
          filter: query.filters?.filter ?? PROCESS_LIST_FILTER.all
        }
      );
      if (signal?.aborted) {
        return { items: [], total: 0, nextCursor: null };
      }
      const normalizedState = this.ensureProcessRules(centerState);
      this.processListLoadedOnce = true;
      this.latestProcessCenterState = normalizedState;
      this.reconcileProcessListMetadata(normalizedState);
      this.error.set('');
      return {
        items: normalizedState.rules,
        total: normalizedState.rules.length,
        nextCursor: null
      };
    } catch (error) {
      if (!signal?.aborted) {
        this.error.set(JOB_I18N.error.load);
      }
      throw error;
    }
  }

  protected async save(rulesToSave: readonly AdminNotificationRule[] = this.processRules()): Promise<boolean> {
    const state = this.state();
    if (!state || this.saving()) {
      return false;
    }
    this.saving.set(true);
    this.error.set('');
    try {
      const savedState = await this.notificationsService.saveNotificationCenter(rulesToSave, this.activeAdminId(), {
        filter: this.processFilter()
      });
      const normalizedState = this.ensureProcessRules(savedState);
      this.applyProcessCenterState(normalizedState);
      this.captureTimingBaselines(normalizedState.rules);
      this.captureParameterBaselines(normalizedState.rules);
      this.timingDirtyKeys.set(new Set());
      this.parameterDirtyKeys.set(new Set());
      return true;
    } catch {
      this.error.set(JOB_I18N.error.save);
      return false;
    } finally {
      this.saving.set(false);
    }
  }

  protected async saveAndCloseDetail(): Promise<void> {
    const rule = this.selectedRule();
    if (rule && !canManageProcess(rule)) {
      this.closeDetail();
      return;
    }
    const saved = await this.save();
    if (saved) {
      this.closeDetail();
    }
  }

  protected async toggleSuspended(rule: AdminNotificationRule): Promise<void> {
    if (!canManageProcess(rule) || this.rowActionKey()) {
      return;
    }
    this.rowActionKey.set(`${rule.ruleKey}:${PROCESS_ROW_ACTION.suspend}`);
    try {
      const nextEnabled = !rule.enabled;
      const nextToggleState = PROCESS_TOGGLE_STATES[nextEnabled ? PROCESS_TOGGLE_KIND.enabled : PROCESS_TOGGLE_KIND.suspended];
      const rulesToSave = this.processRules().map(current => current.ruleKey === rule.ruleKey
        ? {
          ...current,
          enabled: nextEnabled,
          runState: {
            ...current.runState,
            currentStatus: nextToggleState.currentStatus,
            progressDetail: nextToggleState.progressDetailKey
          },
          updatedDate: new Date().toISOString(),
          updatedUser: this.activeAdminId(current.updatedUser)
        }
        : current);
      const saved = await this.save(rulesToSave);
      if (saved) {
        this.patchRule(rule.ruleKey, current => ({
          ...current,
          enabled: nextEnabled,
          runState: {
            ...current.runState,
            currentStatus: nextToggleState.currentStatus,
            progressPercent: 0,
            progressDetail: nextToggleState.progressDetailKey,
            finishedAtIso: nextEnabled ? current.runState.finishedAtIso : '',
            durationMillis: nextEnabled ? current.runState.durationMillis : 0
          }
        }));
      }
    } finally {
      this.rowActionKey.set('');
    }
  }

  protected async run(rule: AdminNotificationRule): Promise<void> {
    if (!rule.manualRunEnabled || this.runningRuleKey() || this.rowActionKey()) {
      return;
    }
    this.runningRuleKey.set(rule.ruleKey);
    this.rowActionKey.set(`${rule.ruleKey}:${PROCESS_ROW_ACTION.run}`);
    this.error.set('');
    const requestStartedAtIso = new Date().toISOString();
    this.patchRule(rule.ruleKey, current => ({
      ...current,
      runState: {
        ...current.runState,
        currentStatus: PROCESS_RUNTIME_STATUS.running,
        progressPercent: 0,
        progressDetail: JOB_I18N.progress.manualRunStarted,
        startedAtIso: requestStartedAtIso,
        finishedAtIso: '',
        durationMillis: 0
      }
    }));
    try {
      const result = await this.notificationsService.runNotificationRule(rule.ruleKey, this.activeAdminId());
      const finishedAtIso = result.ranAtIso || new Date().toISOString();
      this.patchRule(rule.ruleKey, current => {
        const isRunningResponse = isRuntimeStatus(result.status, PROCESS_RUNTIME_STATUS.running);
        const startedAtIso = isRunningResponse
          ? (current.runState.startedAtIso || result.ranAtIso || requestStartedAtIso)
          : (current.runState.startedAtIso || finishedAtIso);
        const durationMillis = this.durationBetween(startedAtIso, finishedAtIso);
        if (isRunningResponse && this.hasNewerFinishedRun(current, requestStartedAtIso)) {
          return current;
        }
        const runningProgressPercent = Math.max(0, Math.min(99, current.runState.progressPercent || 0));
        const entry: AdminNotificationRunHistoryEntry | null = isRunningResponse ? null : {
          id: `run-${Date.now()}`,
          trigger: PROCESS_RUN_TRIGGER.manual,
          runnerUser: this.activeAdminId(current.runState.lastRunUser),
          startedAtIso,
          finishedAtIso,
          durationMillis,
          processedCount: result.affectedCount,
          status: result.status,
          detail: result.detail
        };
        return {
          ...current,
          runState: {
            ...current.runState,
            currentStatus: result.status,
            progressPercent: isRunningResponse ? runningProgressPercent : 100,
            progressDetail: isRunningResponse ? (current.runState.progressDetail || result.detail) : result.detail,
            startedAtIso,
            finishedAtIso: isRunningResponse ? (current.runState.finishedAtIso || '') : finishedAtIso,
            durationMillis: isRunningResponse ? Math.max(0, current.runState.durationMillis || 0) : durationMillis,
            lastRunAtIso: isRunningResponse ? current.runState.lastRunAtIso : finishedAtIso,
            lastRunStatus: isRunningResponse ? current.runState.lastRunStatus : result.status,
            lastRunDetail: isRunningResponse ? current.runState.lastRunDetail : result.detail,
            lastRunCount: isRunningResponse ? current.runState.lastRunCount : result.affectedCount,
            lastRunUser: this.activeAdminId(current.runState.lastRunUser)
          },
          runHistory: entry ? [entry, ...(current.runHistory ?? [])].slice(0, 12) : current.runHistory,
          updatedDate: finishedAtIso,
          updatedUser: this.activeAdminId(current.updatedUser)
        };
      });
    } catch {
      this.error.set(JOB_I18N.error.run);
    } finally {
      this.runningRuleKey.set('');
      this.rowActionKey.set('');
    }
  }

  protected close(): void {
    this.admin.closePopup();
  }

  protected readonly notificationsPopupModel = computed<PopupModel<ProcessFilterMenuContext>>(() => {
    this.i18n.revision();
    return {
      title: this.uiText('jobs'),
      subtitle: `${this.processRules().length} ${this.uiText('admin.jobs.background.processes')}`,
      ariaLabel: this.uiText('jobs'),
      closeAriaLabel: this.uiText('close'),
      size: 'wide',
      height: 'full',
      headerTone: 'accent',
      bodyLayout: 'fill',
      headerControls: this.loading() || this.detailOpen()
        ? []
        : [
            {
              kind: 'menu',
              id: 'process-filter',
              menuKind: 'inline',
              model: this.processFilterMenuModel(),
              panelAlign: 'end'
            }
          ],
      onClose: () => this.close(),
      onMenuSelect: event => this.onNotificationsPopupMenuSelect(event)
    };
  });

  protected readonly detail = computed(() => {
    const rule = this.selectedRule();
    if (!rule || !this.detailOpen()) return null;
    this.i18n.revision();
    return {
      rule,
      popup: this.processDetailPopupModel(rule),
      nextRun: shortDate(rule.runState.nextRunAtIso),
      duration: this.durationLabel(rule.runState.durationMillis),
      history: this.history(rule).map(entry => ({
        ...entry, date: shortDate(entry.finishedAtIso || entry.startedAtIso),
        duration: this.durationLabel(entry.durationMillis), icon: this.historyStatusIcon(entry.status)
      })),
      tasks: (rule.taskResults ?? []).map(task => ({
        ...task, lastRun: shortDate(task.lastRunAtIso), nextDue: task.nextDueAtIso ? shortDate(task.nextDueAtIso) : '',
        icon: this.historyStatusIcon(task.status)
      }))
    };
  });

  protected readonly schedule = computed(() => {
    const rule = this.selectedRule();
    return rule && this.scheduleEditorOpen()
      ? { rule, cron: this.intervalExpression(rule), start: this.startTime(rule), interval: processInterval(rule) }
      : null;
  });

  protected readonly parameterGroups = computed(() => {
    const draft = this.parameterDraft();
    return draft ? AdminConfigurationBuilder.fieldsByGroup(draft.fields) : [];
  });

  private processDetailPopupModel(rule: AdminNotificationRule): PopupModel {
    const dirty = this.isTimingDirty(rule) || this.isParameterDirty(rule);
    return {
      title: processTitle(rule),
      subtitle: this.processDetailSubtitle(rule),
      ariaLabel: this.uiText(processTitle(rule)),
      closeAriaLabel: this.uiText('admin.jobs.close.detail'),
      size: 'wide',
      height: 'full',
      headerTone: 'accent',
      bodyLayout: 'fill',
      backdropTone: 'dim',
      showClose: false,
      headerActions: [
        {
          id: 'process-detail-save',
          icon: 'check',
          ariaLabel: this.uiText('admin.jobs.save.process'),
          palette: dirty ? 'danger' : 'success',
          active: dirty,
          disabled: this.loading() || this.saving() || !this.state() || !canManageProcess(rule)
        },
        {
          id: 'process-detail-close',
          guideFieldId: 'close',
          icon: 'close',
          ariaLabel: this.uiText('admin.jobs.close.detail'),
          palette: 'neutral'
        }
      ],
      onClose: () => this.closeDetail(),
      onAction: event => void this.onProcessDetailPopupAction(event)
    };
  }

  protected readonly scheduleEditorPopupModel = computed<PopupModel>(() => {
    this.i18n.revision();
    return {
      title: 'admin.jobs.timing',
      subtitle: 'admin.jobs.timing.description',
      ariaLabel: this.uiText('admin.jobs.timing'),
      closeAriaLabel: this.uiText('admin.jobs.close.run.window.editor'),
      size: 'default',
      height: 'auto',
      headerTone: 'accent',
      bodyLayout: 'overflow',
      backdropTone: 'dim',
      showClose: false,
      headerActions: [
        {
          id: 'schedule-save',
          icon: 'check',
          ariaLabel: this.uiText('done'),
          palette: 'success',
          disabled: this.saving()
        },
        {
          id: 'schedule-close',
          guideFieldId: 'close',
          icon: 'close',
          ariaLabel: this.uiText('admin.jobs.close.run.window.editor'),
          palette: 'neutral',
          disabled: this.saving()
        }
      ],
      onClose: () => this.closeScheduleEditor(),
      onAction: event => void this.onScheduleEditorPopupAction(event)
    };
  });

  protected readonly parameterEditorPopupModel = computed<PopupModel>(() => {
    this.i18n.revision();
    return {
      title: 'admin.jobs.parameters',
      subtitle: 'admin.jobs.parameters.description',
      ariaLabel: this.uiText('admin.jobs.parameters'),
      closeAriaLabel: this.uiText('cancel'),
      size: 'default',
      height: 'auto',
      headerTone: 'accent',
      backdropTone: 'dim',
      showClose: false,
      headerActions: [
        {
          id: 'parameter-save',
          icon: 'check',
          ariaLabel: this.uiText('done'),
          palette: 'success',
          disabled: this.saving()
        },
        {
          id: 'parameter-close',
          guideFieldId: 'close',
          icon: 'close',
          ariaLabel: this.uiText('cancel'),
          palette: 'neutral',
          disabled: this.saving()
        }
      ],
      onClose: () => this.closeParameterEditor(),
      onAction: event => void this.onParameterEditorPopupAction(event)
    };
  });

  protected openDetail(rule: AdminNotificationRule): void {
    this.selectedRuleKey.set(rule.ruleKey);
    this.detailRule.set(rule);
    this.detailOpen.set(true);
  }

  protected closeDetail(): void {
    this.detailOpen.set(false);
    this.detailRule.set(null);
    this.scheduleEditorOpen.set(false);
    this.scheduleEditorDraft.set(null);
    this.parameterDraft.set(null);
  }

  protected selectRule(ruleKey: string): void {
    this.selectedRuleKey.set(ruleKey);
    this.scheduleEditorOpen.set(false);
    this.scheduleEditorDraft.set(null);
    this.parameterDraft.set(null);
  }

  protected readonly selectedRule = computed<AdminNotificationRule | null>(() => {
    const detailRule = this.detailRule();
    if (this.detailOpen() && detailRule?.ruleKey === this.selectedRuleKey()) {
      return detailRule;
    }
    return this.processRules().find(rule => rule.ruleKey === this.selectedRuleKey())
      ?? this.processRules()[0]
      ?? null;
  });

  protected processRules(): AdminNotificationRule[] {
    const rules = this.state()?.rules ?? [];
    return this.sortProcessRules(rules.filter(rule => this.isScheduledProcess(rule)));
  }

  protected processFilterLabel(filter: ProcessListFilter = this.processFilter()): string {
    return this.processFilterOptions.find(option => option.key === filter)?.labelKey ?? JOB_I18N.filter.all;
  }

  protected processFilterIcon(filter: ProcessListFilter = this.processFilter()): string {
    return this.processFilterOptions.find(option => option.key === filter)?.icon ?? PROCESS_ICON.filterFallback;
  }

  protected processFilterCount(filter: ProcessListFilter = this.processFilter()): number {
    const count = Number(this.state()?.filterCounts?.[filter]);
    if (Number.isFinite(count)) {
      return Math.max(0, Math.trunc(count));
    }
    return filter === this.processFilter() || filter === PROCESS_LIST_FILTER.all
      ? this.processRules().length
      : 0;
  }

  protected processFilterMenuModel(): AppMenuModel<ProcessFilterMenuItemId, ProcessFilterMenuContext> {
    return {
      groups: [
        {
          id: 'process-filter-root',
          items: [
            {
              id: 'process-filter-menu',
              kind: 'select-trigger',
              label: this.processFilterLabel(),
              icon: this.processFilterIcon(),
              counter: this.processFilterCount(),
              ariaLabel: 'admin.jobs.filter.aria',
              items: this.processFilterOptions.map(option => ({
                id: `process-filter:${option.key}`,
                kind: 'radio',
                label: option.labelKey,
                icon: option.icon,
                checked: this.processFilter() === option.key,
                counter: this.processFilterCount(option.key),
                context: { filter: option.key }
              }))
            }
          ]
        }
      ]
    };
  }

  protected onProcessFilterMenuSelect(event: AppMenuItemSelectEvent<string, ProcessFilterMenuContext>): void {
    const nextFilter = event.context?.filter;
    if (!nextFilter) {
      return;
    }
    this.selectProcessFilter(nextFilter, event.sourceEvent);
  }

  private onNotificationsPopupMenuSelect(event: PopupMenuSelectEvent<ProcessFilterMenuContext>): void {
    this.onProcessFilterMenuSelect(event.itemSelect);
  }

  private async onProcessDetailPopupAction(event: PopupActionEvent): Promise<void> {
    event.sourceEvent.preventDefault();
    event.sourceEvent.stopPropagation();
    if (event.action.id === 'process-detail-save') {
      await this.saveAndCloseDetail();
      return;
    }
    if (event.action.id === 'process-detail-close') {
      this.closeDetail();
    }
  }

  private async onScheduleEditorPopupAction(event: PopupActionEvent): Promise<void> {
    event.sourceEvent.preventDefault();
    event.sourceEvent.stopPropagation();
    if (event.action.id === 'schedule-save') {
      await this.saveScheduleEditor();
      return;
    }
    if (event.action.id === 'schedule-close') {
      this.closeScheduleEditor();
    }
  }

  private async onParameterEditorPopupAction(event: PopupActionEvent): Promise<void> {
    event.sourceEvent.preventDefault();
    event.sourceEvent.stopPropagation();
    if (event.action.id === 'parameter-save') {
      await this.saveParameterEditor();
      return;
    }
    if (event.action.id === 'parameter-close') {
      this.closeParameterEditor();
    }
  }

  private processDetailSubtitle(rule: AdminNotificationRule): string {
    return `${this.uiText('admin.jobs.scheduled.process')} · `
      + `${this.uiText(this.processStatusLabelKeys[processStatus(rule, this.runningRuleKey() === rule.ruleKey).kind])} · `
      + `${this.uiText('admin.jobs.last.changed')} ${this.uiText(shortDate(rule.updatedDate || ''))}`;
  }

  private uiText(value: string, fallback = ''): string {
    return this.i18n.translate(value, fallback);
  }

  protected selectProcessFilter(filter: ProcessListFilter, event?: Event): void {
    event?.preventDefault();
    event?.stopPropagation();
    if (filter === this.processFilter()) {
      return;
    }
    this.processFilter.set(filter);
    this.latestProcessCenterState = null;
  }

  protected isTimingDirty(rule: AdminNotificationRule): boolean {
    return this.timingDirtyKeys().has(rule.ruleKey);
  }

  protected isParameterDirty(rule: AdminNotificationRule): boolean {
    return this.parameterDirtyKeys().has(rule.ruleKey);
  }

  private refreshTimingDirty(rule: AdminNotificationRule): void {
    const baseline = this.timingBaselineSignatures.get(rule.ruleKey);
    const current = this.timingSignature(rule);
    const next = new Set(this.timingDirtyKeys());
    if (baseline && baseline !== current) {
      next.add(rule.ruleKey);
    } else {
      next.delete(rule.ruleKey);
    }
    this.timingDirtyKeys.set(next);
  }

  private refreshParameterDirty(ruleKey: string, signature: string): void {
    const baseline = this.parameterBaselineSignatures.get(ruleKey);
    const next = new Set(this.parameterDirtyKeys());
    if (baseline && baseline !== signature) {
      next.add(ruleKey);
    } else {
      next.delete(ruleKey);
    }
    this.parameterDirtyKeys.set(next);
  }

  protected hasEditableRunWindows(rule: AdminNotificationRule): boolean {
    return canManageProcess(rule) && runWindows(rule).length > 0;
  }

  protected intervalMinutes(rule: AdminNotificationRule): number {
    return Math.max(1, Math.ceil(this.intervalSeconds(rule) / 60));
  }

  protected intervalSeconds(rule: AdminNotificationRule): number {
    const amount = resolveIntervalAmount(rule);
    const unit = resolveIntervalUnit(rule);
    const unitSeconds = INTERVAL_UNIT_SECONDS[unit] || INTERVAL_UNIT_SECONDS.minutes;
    return Math.max(1, amount * unitSeconds);
  }

  protected startTime(rule: AdminNotificationRule): string {
    return this.normalizeTime(runWindows(rule)[0]?.time || rule.timing?.time || DEFAULT_RUN_WINDOW.time);
  }

  protected openScheduleEditor(): void {
    const rule = this.selectedRule();
    if (!rule || !canManageProcess(rule)) {
      return;
    }
    this.parameterDraft.set(null);
    this.scheduleEditorBaseline = {
      ruleKey: rule.ruleKey,
      timing: { ...rule.timing },
      scheduleSlots: rule.scheduleSlots?.map(slot => ({ ...slot }))
    };
    this.scheduleEditorDraft.set({
      startTime: this.startTime(rule),
      intervalAmount: resolveIntervalAmount(rule),
      intervalUnit: resolveIntervalUnit(rule)
    });
    this.scheduleEditorOpen.set(true);
  }

  protected closeScheduleEditor(): void {
    const baseline = this.scheduleEditorBaseline;
    const rule = baseline && this.selectedRule()?.ruleKey === baseline.ruleKey
      ? this.selectedRule()
      : null;
    if (baseline && rule && this.isTimingDirty(rule)) {
      const restoredRule: AdminNotificationRule = {
        ...rule,
        timing: { ...baseline.timing },
        scheduleSlots: baseline.scheduleSlots?.map(slot => ({ ...slot }))
      };
      this.patchRule(rule.ruleKey, () => restoredRule);
      this.refreshTimingDirty(restoredRule);
    }
    this.scheduleEditorBaseline = null;
    this.scheduleEditorOpen.set(false);
    this.scheduleEditorDraft.set(null);
  }

  protected openParameterEditor(rule: AdminNotificationRule): void {
    if (!canManageProcess(rule) || !hasJobParameters(rule) || this.saving()) {
      return;
    }
    this.selectedRuleKey.set(rule.ruleKey);
    this.scheduleEditorOpen.set(false);
    this.scheduleEditorDraft.set(null);
    this.parameterDraft.set({
      ruleKey: rule.ruleKey,
      fields: (rule.parameters ?? []).map(field => ({ ...field, options: [...(field.options ?? [])] }))
    });
  }

  protected closeParameterEditor(): void {
    if (this.saving()) {
      return;
    }
    this.parameterDraft.set(null);
  }

  protected async saveParameterEditor(): Promise<void> {
    const draft = this.parameterDraft();
    if (!draft || this.saving()) {
      return;
    }
    const nextFields = draft.fields.map(field => ({ ...field, options: [...(field.options ?? [])] }));
    const nextSignature = this.parameterSignatureFromFields(nextFields);
    const currentRule = this.processRules().find(rule => rule.ruleKey === draft.ruleKey);
    if (!currentRule || nextSignature !== this.parameterSignature(currentRule)) {
      this.patchRule(draft.ruleKey, rule => ({
        ...rule,
        parameters: nextFields,
        updatedDate: new Date().toISOString(),
        updatedUser: this.activeAdminId(rule.updatedUser)
      }));
    }
    this.refreshParameterDirty(draft.ruleKey, nextSignature);
    const saved = await this.save();
    if (saved) {
      this.parameterDraft.set(null);
    }
  }

  protected async saveScheduleEditor(): Promise<void> {
    const rule = this.selectedRule();
    if (!rule) {
      return;
    }
    this.syncPrimaryTiming(rule);
    this.refreshTimingDirty(rule);
    const saved = await this.save([rule]);
    if (saved) {
      this.scheduleEditorBaseline = null;
      this.closeScheduleEditor();
    }
  }

  protected updateScheduleEditorDraft(rule: AdminNotificationRule, value: unknown): void {
    const input = value && typeof value === 'object'
      ? value as Partial<ScheduleEditorFormValue>
      : {};
    const next: ScheduleEditorFormValue = {
      startTime: this.normalizeTime(`${input.startTime ?? this.startTime(rule)}`),
      intervalAmount: Math.max(1, Math.trunc(Number(input.intervalAmount) || 1)),
      intervalUnit: isIntervalUnit(input.intervalUnit)
        ? input.intervalUnit
        : resolveIntervalUnit(rule)
    };
    this.scheduleEditorDraft.set(next);
    this.patchRule(rule.ruleKey, current => {
      const updated = { ...current, timing: { ...current.timing, time: next.startTime } };
      this.updateIntervalRule(updated, next.intervalAmount, next.intervalUnit);
      return updated;
    });
  }

  private updateIntervalRule(rule: AdminNotificationRule, amount: number, unit: IntervalUnit): void {
    const intervalAmount = Math.max(1, Math.trunc(Number(amount) || 1));
    const intervalUnit = isIntervalUnit(unit) ? unit : INTERVAL_UNIT.minutes;
    const intervalSeconds = intervalAmount * INTERVAL_UNIT_SECONDS[intervalUnit];
    const minutes = Math.max(1, Math.ceil(intervalSeconds / 60));
    rule.timing.mode = DEFAULT_PRIMARY_TIMING.mode;
    rule.timing.intervalMinutes = minutes;
    rule.timing.intervalSeconds = intervalSeconds;
    rule.timing.intervalAmount = intervalAmount;
    rule.timing.intervalUnit = intervalUnit;
    rule.timing.time = this.normalizeTime(rule.timing.time);
    rule.timing.timezone = rule.timing.timezone || DEFAULT_RUN_WINDOW.timezone;
    rule.timing.cronExpression = this.intervalExpression(rule);
    rule.scheduleSlots = [];
    this.refreshTimingDirty(rule);
  }

  protected activeRunWindows(rule: AdminNotificationRule): AdminNotificationScheduleSlot[] {
    return runWindows(rule).filter(slot => slot.enabled !== false);
  }

  protected cronForSlot(slot: AdminNotificationScheduleSlot): string {
    const [hour, minute] = this.normalizeTime(slot.time).split(':').map(value => Math.max(0, Math.trunc(Number(value) || 0)));
    if (slot.frequency === SCHEDULE_FREQUENCY.weekly) {
      const quartzDay = (Math.max(1, Math.min(7, Math.trunc(Number(slot.dayOfWeek) || 1))) % 7) + 1;
      return `0 ${minute} ${hour} ? * ${quartzDay}`;
    }
    if (slot.frequency === SCHEDULE_FREQUENCY.biWeekly) {
      const quartzDay = (Math.max(1, Math.min(7, Math.trunc(Number(slot.dayOfWeek) || 1))) % 7) + 1;
      return `0 ${minute} ${hour} ? * ${quartzDay}`;
    }
    if (slot.frequency === SCHEDULE_FREQUENCY.monthly) {
      return `0 ${minute} ${hour} ${this.dayOfMonth(slot.date)} * ?`;
    }
    if (slot.frequency === SCHEDULE_FREQUENCY.yearly) {
      const parsed = this.monthDayParts(slot.date);
      return `0 ${minute} ${hour} ${parsed.day} ${parsed.month} ?`;
    }
    if (slot.frequency === SCHEDULE_FREQUENCY.oneTime && /^\d{4}-\d{2}-\d{2}$/.test(slot.date || '')) {
      const [, month, day] = slot.date.split('-').map(value => Math.max(1, Math.trunc(Number(value) || 1)));
      return `0 ${minute} ${hour} ${day} ${month} ?`;
    }
    return `0 ${minute} ${hour} * * ?`;
  }

  private intervalExpression(rule: AdminNotificationRule): string {
    const amount = resolveIntervalAmount(rule);
    const unit = resolveIntervalUnit(rule);
    const [hour, minute] = this.startTime(rule).split(':').map(value => Math.max(0, Math.trunc(Number(value) || 0)));
    if (unit === INTERVAL_UNIT.seconds) {
      return `0/${amount} * * * * ?`;
    }
    if (unit === INTERVAL_UNIT.minutes) {
      return `0 0/${amount} * * * ?`;
    }
    if (unit === INTERVAL_UNIT.hours) {
      return `0 ${minute} 0/${amount} * * ?`;
    }
    if (unit === INTERVAL_UNIT.days) {
      return `0 ${minute} ${hour} 1/${amount} * ?`;
    }
    return `@every ${amount} ${unit} @ ${this.startTime(rule)}`;
  }

  protected readonly expandedHistoryKey = signal<string | null>(null);

  protected historyStatusIcon(status: string): string {
    switch (status) {
      case 'completed': return 'check_circle';
      case 'scheduled': return 'schedule';
      case 'running': return 'autorenew';
      case 'failed':
      case 'error': return 'error';
      case 'skipped': return 'skip_next';
      case 'suspended': return 'pause_circle';
      default: return 'help_outline';
    }
  }

  protected history(rule: AdminNotificationRule): AdminNotificationRunHistoryEntry[] {
    return [...(rule.runHistory ?? [])].sort((left, right) =>
      Date.parse(right.finishedAtIso || right.startedAtIso) - Date.parse(left.finishedAtIso || left.startedAtIso)
    );
  }

  protected durationLabel(ms: number): string {
    const value = Math.max(0, Math.trunc(Number(ms) || 0));
    if (value < 1000) {
      return `${value}ms`;
    }
    return `${(value / 1000).toFixed(value < 10000 ? 1 : 0)}s`;
  }

  protected actionDescription(actionKey: string): string {
    const normalized = `${actionKey || ''}`.trim();
    return normalized ? `${normalized}.description` : JOB_I18N.action.noneDescription;
  }

  protected parameterValueLabel(field: AdminNotificationRuleParameter): string {
    if (field.valueType === 'text') {
      const value = `${field.textValue ?? ''}`.trim();
      return (field.options ?? []).find(option => option.value === value)?.label ?? value;
    }
    const value = Number(field.numberValue);
    const formatted = Number.isInteger(value) ? `${value}` : Number(value.toFixed(2)).toString();
    return [formatted, `${field.unit ?? ''}`.trim()].filter(Boolean).join(' ');
  }

  protected updateParameterNumber(field: AdminNotificationRuleParameter, value: string): void {
    field.numberValue = Number.isFinite(Number(value)) ? Number(value) : 0;
  }

  protected updateParameterText(field: AdminNotificationRuleParameter, value: string): void {
    field.textValue = `${value ?? ''}`.trim();
  }

  private startRuntimeUpdates(): void {
    if (this.unsubscribeRuntimeUpdates) {
      return;
    }
    this.unsubscribeRuntimeUpdates = this.notificationsService.subscribeNotificationRuleUpdates(
      this.activeAdminId(),
      event => this.applyRuntimeEvent(event)
    );
  }

  private stopRuntimeUpdates(): void {
    if (!this.unsubscribeRuntimeUpdates) {
      return;
    }
    this.unsubscribeRuntimeUpdates();
    this.unsubscribeRuntimeUpdates = null;
  }

  private applyRuntimeEvent(event: AdminNotificationRuleLiveEvent): void {
    const ruleKey = `${event.ruleKey ?? ''}`.trim();
    if (!ruleKey) {
      return;
    }
    this.patchRule(ruleKey, current => this.mergeRuleRuntime(current, event));
  }

  private ensureProcessRules(state: AdminNotificationCenterState): AdminNotificationCenterState {
    const existing = state.rules ?? [];
    const processRules = this.processRulesFrom(existing);
    return {
      ...state,
      rules: processRules,
      updatedDate: state.updatedDate || new Date().toISOString()
    };
  }

  private captureTimingBaselines(rules: readonly AdminNotificationRule[]): void {
    this.timingBaselineSignatures.clear();
    for (const rule of rules) {
      this.timingBaselineSignatures.set(rule.ruleKey, this.timingSignature(rule));
    }
  }

  private timingSignature(rule: AdminNotificationRule): string {
    return [
      this.startTime(rule),
      resolveIntervalAmount(rule),
      resolveIntervalUnit(rule)
    ].join('|');
  }

  private captureParameterBaselines(rules: readonly AdminNotificationRule[]): void {
    this.parameterBaselineSignatures.clear();
    for (const rule of rules) {
      this.parameterBaselineSignatures.set(rule.ruleKey, this.parameterSignature(rule));
    }
  }

  private parameterSignature(rule: AdminNotificationRule): string {
    return this.parameterSignatureFromFields(rule.parameters ?? []);
  }

  private parameterSignatureFromFields(fields: readonly AdminNotificationRuleParameter[]): string {
    return fields
      .filter(field => `${field.key ?? ''}`.trim())
      .filter(field => !OBSOLETE_NOTIFICATION_RULE_PARAMETER_KEYS.has(`${field.key ?? ''}`.trim()))
      .map(field => {
        const key = `${field.key ?? ''}`.trim();
        const valueType = field.valueType === 'text' ? 'text' : 'number';
        const value = valueType === 'text'
          ? `${field.textValue ?? ''}`.trim()
          : `${Number.isFinite(Number(field.numberValue)) ? Number(field.numberValue) : 0}`;
        return `${key}:${valueType}:${value}`;
      })
      .sort(AppUtils.compareCodeUnits)
      .join('|');
  }

  private processRulesFrom(rules: readonly AdminNotificationRule[]): AdminNotificationRule[] {
    return this.sortProcessRules(rules.filter(rule => this.isScheduledProcess(rule)));
  }

  private sortProcessRules(rules: AdminNotificationRule[]): AdminNotificationRule[] {
    return rules.sort((left, right) =>
      (left.priority || 1000) - (right.priority || 1000)
      || left.label.localeCompare(right.label)
      || left.ruleKey.localeCompare(right.ruleKey)
    );
  }

  private processListSortKey(
    rule: AdminNotificationRule,
    filter: ProcessListFilter
  ): readonly (string | number)[] {
    const stableKey = [
      rule.priority || 1000,
      rule.label,
      rule.ruleKey
    ] as const;
    if (PROCESS_NEXT_RUN_SORT_FILTERS.has(filter)) {
      return [this.nextRunSortValue(rule), ...stableKey];
    }
    if (PROCESS_FAILED_SORT_FILTERS.has(filter)) {
      return [-this.lastFailedSortValue(rule), ...stableKey];
    }
    return [-this.lastUpdatedSortValue(rule), ...stableKey];
  }

  private sameProcessRule(current: AdminNotificationRule, next: AdminNotificationRule): boolean {
    return current === next || JSON.stringify(current) === JSON.stringify(next);
  }

  private lastUpdatedSortValue(rule: AdminNotificationRule): number {
    return this.parseDateSortValue(rule.updatedDate)
      || this.parseDateSortValue(rule.runState.lastRunAtIso)
      || 0;
  }

  private lastFailedSortValue(rule: AdminNotificationRule): number {
    const historyValue = Math.max(0, ...this.history(rule)
      .filter(entry => PROCESS_PROBLEM_RUNTIME_STATUSES.has(`${entry.status || ''}`.trim().toLowerCase()))
      .map(entry => this.parseDateSortValue(entry.finishedAtIso || entry.startedAtIso)));
    if (historyValue > 0) {
      return historyValue;
    }
    const lastStatus = `${rule.runState.lastRunStatus || rule.runState.currentStatus || ''}`.trim().toLowerCase();
    return PROCESS_PROBLEM_RUNTIME_STATUSES.has(lastStatus)
      ? this.parseDateSortValue(rule.runState.lastRunAtIso || rule.runState.finishedAtIso)
      : 0;
  }

  private parseDateSortValue(value: string | null | undefined): number {
    const parsed = Date.parse(`${value || ''}`);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  private nextRunSortValue(rule: AdminNotificationRule): number {
    return this.parseDateSortValue(rule.runState.nextRunAtIso) || Number.MAX_SAFE_INTEGER;
  }

  private applyProcessCenterState(centerState: AdminNotificationCenterState): void {
    const normalizedState = this.ensureProcessRules(centerState);
    this.latestProcessCenterState = normalizedState;
    const smartList = this.processSmartList;
    if (!smartList) {
      this.reconcileProcessListState(normalizedState.rules, normalizedState);
      return;
    }
    const changed = smartList.syncVisibleItems(normalizedState.rules, {
      total: normalizedState.rules.length,
      hasMore: false,
      nextCursor: null,
      equals: (current, next) => this.sameProcessRule(current, next),
      trackBy: (_index, rule) => rule.ruleKey
    });
    if (!changed) {
      this.reconcileProcessListState(this.state()?.rules ?? normalizedState.rules, normalizedState);
    }
  }

  private reconcileProcessListMetadata(centerState: AdminNotificationCenterState): void {
    const currentState = this.state();
    if (!currentState) {
      return;
    }
    const filterCounts = centerState.filterCounts ?? currentState.filterCounts;
    const emailTemplates = centerState.emailTemplates ?? currentState.emailTemplates;
    if (
      this.sameFlatRecord(currentState.filterCounts ?? {}, filterCounts ?? {})
      && this.sameFlatRecordArray(currentState.emailTemplates ?? [], emailTemplates ?? [])
    ) {
      return;
    }
    this.state.set({
      ...currentState,
      filterCounts,
      emailTemplates,
      updatedDate: centerState.updatedDate || currentState.updatedDate
    });
  }

  private reconcileProcessListState(
    visibleRules: readonly AdminNotificationRule[],
    centerState: AdminNotificationCenterState
  ): void {
    const rules = [...visibleRules];
    const currentState = this.state();
    const rulesChanged = !currentState
      || currentState.rules.length !== rules.length
      || currentState.rules.some((rule, index) => rule !== rules[index]);
    const filterCounts = centerState.filterCounts ?? currentState?.filterCounts ?? {};
    const emailTemplates = centerState.emailTemplates ?? currentState?.emailTemplates ?? [];
    const metadataChanged = !currentState
      || !this.sameFlatRecord(currentState.filterCounts ?? {}, filterCounts)
      || !this.sameFlatRecordArray(currentState.emailTemplates ?? [], emailTemplates);
    if (rulesChanged || metadataChanged) {
      this.state.set({
        ...centerState,
        rules,
        filterCounts,
        emailTemplates
      });
    }

    if (!this.processBaselinesCaptured) {
      this.captureTimingBaselines(rules);
      this.captureParameterBaselines(rules);
      this.timingDirtyKeys.set(new Set());
      this.parameterDirtyKeys.set(new Set());
      this.processBaselinesCaptured = true;
    }

    const selectedKey = this.selectedRuleKey();
    const selectedRule = rules.find(rule => rule.ruleKey === selectedKey);
    if (this.detailOpen()) {
      if (selectedRule && this.detailRule() !== selectedRule) {
        this.detailRule.set(selectedRule);
      }
      return;
    }
    if (!selectedRule) {
      this.selectedRuleKey.set(rules[0]?.ruleKey ?? '');
    }
  }

  private mergeRuleRuntime(
    current: AdminNotificationRule,
    incoming: Pick<AdminNotificationRule, 'runState' | 'runHistory' | 'updatedDate' | 'updatedUser'>
  ): AdminNotificationRule {
    if (!this.shouldApplyRuntimeState(current, incoming.runState)) {
      return current;
    }
    const runHistory = incoming.runHistory ?? [];
    const updatedDate = incoming.updatedDate || current.updatedDate;
    const updatedUser = incoming.updatedUser || current.updatedUser;
    if (
      this.sameFlatRecord(current.runState, incoming.runState)
      && this.sameFlatRecordArray(current.runHistory ?? [], runHistory)
      && current.updatedDate === updatedDate
      && current.updatedUser === updatedUser
    ) {
      return current;
    }
    return {
      ...current,
      runState: {
        ...incoming.runState,
        nextRunAtIso: incoming.runState.nextRunAtIso || current.runState.nextRunAtIso
      },
      runHistory,
      updatedDate,
      updatedUser
    };
  }

  private sameFlatRecord(left: object, right: object): boolean {
    if (left === right) {
      return true;
    }
    const leftRecord = left as Record<string, unknown>;
    const rightRecord = right as Record<string, unknown>;
    const leftKeys = Object.keys(leftRecord);
    return leftKeys.length === Object.keys(rightRecord).length
      && leftKeys.every(key => Object.is(leftRecord[key], rightRecord[key]));
  }

  private sameFlatRecordArray(left: readonly object[], right: readonly object[]): boolean {
    return left === right
      || (left.length === right.length
        && left.every((item, index) => this.sameFlatRecord(item, right[index])));
  }

  private shouldApplyRuntimeState(
    current: AdminNotificationRule,
    incoming: AdminNotificationRule['runState']
  ): boolean {
    const currentStartedAt = this.parseDateSortValue(current.runState.startedAtIso);
    const incomingStartedAt = this.parseDateSortValue(incoming.startedAtIso);
    if (currentStartedAt > 0 && incomingStartedAt > 0 && incomingStartedAt < currentStartedAt) {
      return false;
    }
    if (
      isRuntimeStatus(incoming.currentStatus, PROCESS_RUNTIME_STATUS.running)
      && this.hasNewerFinishedRun(current, incoming.startedAtIso)
    ) {
      return false;
    }
    const currentFinishedAt = this.parseDateSortValue(
      current.runState.finishedAtIso || current.runState.lastRunAtIso
    );
    const incomingFinishedAt = this.parseDateSortValue(
      incoming.finishedAtIso || incoming.lastRunAtIso
    );
    return incomingFinishedAt <= 0 || currentFinishedAt <= incomingFinishedAt;
  }

  private patchRule(ruleKey: string, update: (rule: AdminNotificationRule) => AdminNotificationRule): void {
    const state = this.state();
    const detailRule = this.detailRule();
    const currentRule = state?.rules.find(rule => rule.ruleKey === ruleKey)
      ?? (detailRule?.ruleKey === ruleKey ? detailRule : null);
    if (!currentRule) {
      return;
    }
    const updatedRule = update(currentRule);
    if (updatedRule === currentRule) {
      return;
    }
    const centerState = this.latestProcessCenterState ?? state;
    if (centerState) {
      this.latestProcessCenterState = {
        ...centerState,
        rules: centerState.rules.map(rule => rule.ruleKey === ruleKey ? updatedRule : rule),
        updatedDate: new Date().toISOString()
      };
    }
    if (this.processSmartList?.patchVisibleItem(
      rule => rule.ruleKey === ruleKey,
      () => updatedRule
    )) {
      return;
    }
    if (state?.rules.some(rule => rule.ruleKey === ruleKey)) {
      this.state.set({
        ...state,
        rules: state.rules.map(rule => rule.ruleKey === ruleKey ? updatedRule : rule),
        updatedDate: new Date().toISOString()
      });
    }
    if (this.detailOpen() && this.selectedRuleKey() === ruleKey && this.detailRule() !== updatedRule) {
      this.detailRule.set(updatedRule);
    }
  }

  private isScheduledProcess(rule: AdminNotificationRule): boolean {
    return rule.triggerKind === PROCESS_TRIGGER_KIND.scheduledProcess;
  }

  private durationBetween(startedAtIso: string, finishedAtIso: string): number {
    const started = Date.parse(startedAtIso || '');
    const finished = Date.parse(finishedAtIso || '');
    return Number.isFinite(started) && Number.isFinite(finished) ? Math.max(0, finished - started) : 0;
  }

  private hasNewerFinishedRun(rule: AdminNotificationRule, requestStartedAtIso: string): boolean {
    const lastRunAt = Date.parse(rule.runState.lastRunAtIso || rule.runState.finishedAtIso || '');
    const requestStartedAt = Date.parse(requestStartedAtIso || '');
    const status = `${rule.runState.lastRunStatus || rule.runState.currentStatus || ''}`.trim().toLowerCase();
    return Number.isFinite(lastRunAt)
      && Number.isFinite(requestStartedAt)
      && lastRunAt >= requestStartedAt
      && status !== PROCESS_RUNTIME_STATUS.running;
  }

  private activeAdminId(fallback?: string | null): string {
    return this.userProfileStore.activeUserId().trim() || `${fallback ?? ''}`.trim();
  }

  private syncPrimaryTiming(rule: AdminNotificationRule): void {
    const intervalAmount = resolveIntervalAmount(rule);
    const intervalUnit = resolveIntervalUnit(rule);
    const intervalSeconds = intervalAmount * INTERVAL_UNIT_SECONDS[intervalUnit];
    const intervalMinutes = Math.max(1, Math.ceil(intervalSeconds / 60));
    rule.timing.mode = DEFAULT_PRIMARY_TIMING.mode;
    rule.timing.time = this.startTime(rule);
    rule.timing.timezone = rule.timing.timezone || DEFAULT_RUN_WINDOW.timezone;
    rule.timing.cronExpression = this.intervalExpression(rule);
    rule.timing.intervalMinutes = intervalMinutes;
    rule.timing.intervalSeconds = intervalSeconds;
    rule.timing.intervalAmount = intervalAmount;
    rule.timing.intervalUnit = intervalUnit;
    rule.scheduleSlots = [];
  }

  protected dayOfMonth(value: string): number {
    return this.monthDayParts(value).day;
  }

  protected monthDayLabel(value: string): string {
    const { month, day } = this.monthDayParts(value);
    return new Date(Date.UTC(2026, month - 1, day)).toLocaleString([], { month: 'short', day: 'numeric', timeZone: 'UTC' });
  }

  private monthDayParts(value: string): { month: number; day: number } {
    const match = `${value || ''}`.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const month = match ? Math.max(1, Math.min(12, Math.trunc(Number(match[2]) || 1))) : 1;
    const day = match ? Math.max(1, Math.min(31, Math.trunc(Number(match[3]) || 1))) : 1;
    return { month, day };
  }

  private normalizeTime(value: string): string {
    const normalized = `${value || ''}`.trim();
    return /^\d{2}:\d{2}$/.test(normalized) ? normalized : DEFAULT_RUN_WINDOW.time;
  }

}
