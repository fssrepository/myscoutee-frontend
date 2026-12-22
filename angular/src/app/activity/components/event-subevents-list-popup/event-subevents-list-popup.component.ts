import { RowViewPipe } from '../../../shared/ui/converters/row-view.pipe';
import { isMobileViewport } from '@fssrepository/myscoutee-components/foundation';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import {
  UiDateUtils,
  InfoCardComponent,
  PopupComponent,
  SmartListComponent,
  type AppMenuItem,
  type AppMenuItemSelectEvent,
  type AppMenuModel,
  type AppMenuTrigger,
  type InfoCardData,
  type ListQuery,
  type PageResult,
  type PopupControl,
  type PopupMenuSelectEvent,
  type PopupModel,
  type SmartListConfig,
  type SmartListItemSelectEvent,
  type SmartListCalendarDay,
  type SmartListCalendarCounter,
  type DateInputModel,
  type PopupDateInputChangeEvent,
  type SmartListLoadPage,
  DialogStore
} from '@fssrepository/myscoutee-components';
import {
  CommonModule
} from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import {
  signal,
  DoCheck,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  DestroyRef,
  HostListener,
  QueryList,
  ViewChild,
  ViewChildren,
  effect,
  computed,
  inject,
  untracked
} from '@angular/core';
import {
  from,
  of
} from 'rxjs';

import {
  ActivityUtils
} from '../../../shared/core/base/activity-utils';
import {
  ActivityEventDetailDTO,
  type ActivityEventSubEventsResultDTO,
  type ActivityEventStageActionResultDTO,
  type ActivityEventSubEventsQueryDTO,
  type SubEventsSlotDTO
} from '../../../shared/core/contracts/common/activity.interface';
import type { EventMode, EventSlotTemplateDTO, EventTournamentStageDTO, SubEventDTO } from '../../../shared/core/contracts/events/event.interface';

import {
  WorkspaceChatRowConverter,
  EventSubeventRuntimeInfoCardConverter,
  EventSubeventRuntimeMenuConverter,
  EventSubeventsListContextMenuConverter,
  EventSubeventsSlotConverter,
  type EventSubeventsListContextAction,
  type EventSubeventsSlotModel,
  type EventSubeventRuntimeMenuContext,
  type EventSubeventRuntimeMenuItemId
} from '../../../shared/ui/converters';

import { EventsService, I18nService } from '../../../shared/core';
import { tournamentCurrentStageFromSubEvents } from '../../../shared/core/common/tournament-group-count';
import * as AppConstants from '../../../shared/core/common/workspace-constants';

import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';
import {
  ActivityStore,
  type ActivityMembersSyncState,
  type ActivityResourceMemberDeltaSyncState
} from '../../../shared/ui/context/stores/activity/activity.store';
import { ActivitiesPopupStore } from '../../../shared/ui/context/stores/activity/activities-popup.store';
import { MemberMenuStore } from '../../../shared/ui/context/stores/app/member-menu.store';
import {
  EventSubeventsPopupStore,
  type EventSubeventsDefinitionDraftUpdate
} from '../../../shared/ui/context/stores/event/event-subevents-popup.store';
import { MingleStore } from '../../../shared/ui/context/stores/activity/mingle.store';
import {
  SubEventResourcePopupStore,
  type SubEventResourceMetricsUpdate
} from '../../../shared/ui/context/stores/event/sub-event-resource-popup.store';

type EventSubeventsListView = 'day' | 'week' | 'month';
type EventSubeventsListOrder = 'upcoming' | 'past';
type EventSubeventsListPopupMenuContext =
  | { menu: 'order'; order: EventSubeventsListOrder }
  | { menu: 'view'; view: EventSubeventsListView }
  | { menu: 'context'; action: EventSubeventsListContextAction };

interface EventSubeventsListFilters {
  revision: number;
}

const MINGLE_ACTION_ERROR_I18N_KEYS: Readonly<Record<string, string>> = {
  MINGLE_ACTION_FAILED: 'mingle.error.action.failed',
  MINGLE_STATE_CHANGED: 'mingle.error.state.changed',
  MINGLE_ACTION_UNSUPPORTED: 'mingle.error.action.unsupported',
  MINGLE_ROUND_LIMIT_REACHED: 'mingle.error.round.limit.reached',
  MINGLE_STATE_CANNOT_ADVANCE: 'mingle.error.state.cannot.advance',
  MINGLE_MEMBERS_INSUFFICIENT: 'mingle.error.members.insufficient',
  MINGLE_TABLE_ASSIGNMENT_UNAVAILABLE: 'mingle.error.table.assignment.unavailable',
  MINGLE_TABLE_ASSIGNMENT_UNAVAILABLE_GENDER_BALANCE: 'mingle.error.table.assignment.unavailable.gender.balance',
  MINGLE_EVENT_NOT_FOUND: 'mingle.error.event.not.found',
  MINGLE_MANAGE_FORBIDDEN: 'mingle.error.manage.forbidden',
  MINGLE_SESSION_NOT_STARTED: 'mingle.error.session.not.started',
  MINGLE_CONFIGURATION_REQUIRED: 'mingle.error.configuration.required'
};

interface EventSubeventsParentContext {
  id: string;
  canAccessResources?: boolean;
  title: string | null;
  timeframe?: string | null;
  startAtIso?: string | null;
  endAtIso?: string | null;
  location?: string | null;
  acceptedMembers?: number;
  pendingMembers?: number;
  capacityTotal?: number;
  creatorUserId?: string | null;
  userId?: string | null;
  adminIds?: string[];
  autoInviter?: boolean;
  frequency?: string | null;
  mode?: EventMode | null;
  slotTemplates?: EventSlotTemplateDTO[];
}

@Component({
  selector: 'app-event-subevents-list-popup',
  standalone: true,
  imports: [
    RowViewPipe,
    CommonModule,
    PopupComponent,
    SmartListComponent,
    InfoCardComponent
  ],
  templateUrl: './event-subevents-list-popup.component.html',
  styleUrl: './event-subevents-list-popup.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class EventSubeventsListPopupComponent implements DoCheck {
  @ViewChild('subeventsSmartList')
  private subeventsSmartList?: SmartListComponent<EventSubeventsSlotModel, EventSubeventsListFilters>;

  @ViewChildren('slotSectionSmartList')
  private slotSectionSmartLists?: QueryList<SmartListComponent<SubEventDTO, EventSubeventsListFilters>>;

  private readonly eventsService = inject(EventsService);
  private readonly i18n = inject(I18nService);
  private readonly dialogStore = inject(DialogStore);
  private readonly userProfileStore = inject(WorkspaceUserProfileStore);
  private readonly activityStore = inject(ActivityStore);
  private readonly activitiesStore = inject(ActivitiesPopupStore);
  private readonly memberMenuStore = inject(MemberMenuStore);
  protected readonly resourcePopupStore = inject(SubEventResourcePopupStore);
  protected readonly eventSubeventsStore = inject(EventSubeventsPopupStore);
  private readonly mingleStore = inject(MingleStore);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly explanationGuide = inject(ExplanationGuideService);
  private readonly destroyRef = inject(DestroyRef);
  private unregisterExplanationContext: (() => void) | null = null;

  protected isLoading = false;
  protected readonly event = signal<EventSubeventsParentContext | null>(null);
  protected readonly items = signal<SubEventDTO[]>([]);
  protected readonly slotSections = signal<EventSubeventsSlotModel[]>([]);
  protected get view(): EventSubeventsListView { return this.eventSubeventsStore.calendarSelection().view; }
  private readonly calendarDateModel: DateInputModel = {mode: 'range', precision: 'date', valueFormat: 'iso-date',
    range: {layout: 'compact', start: {placeholder: 'start.date'}, end: {placeholder: 'end.date'}}};
  private readonly calendarDateControls = computed<PopupControl<EventSubeventsListPopupMenuContext>[]>(() => {
    const selection = this.eventSubeventsStore.calendarSelection();
    return selection.view === 'day' && selection.dateRange
      ? [{kind: 'date-input', id: 'calendar-date-range', model: this.calendarDateModel, value: selection.dateRange}] : [];
  });
  protected readonly order = signal<EventSubeventsListOrder>('upcoming');
  protected readonly participantOnly = signal(false);
  protected readonly isMobileView = signal(false);
  protected query: Partial<ListQuery<EventSubeventsListFilters>> = {
    view: 'day',
    filters: { revision: 0 }
  };
  protected slotSectionQuery: Partial<ListQuery<EventSubeventsListFilters>> = {
    filters: { revision: 0 }
  };

  private revision = 0;
  private lastLoadedEventId = '';
  private loadedEventId = '';
  private loadingEventId = '';
  private loadedQueryKey = '';
  private loadingQueryKey = '';
  private loadingPromise: Promise<void> | null = null;
  private loadedPageTotal: number | null = null;
  private loadedPageNextCursor: string | null = null;
  private handledGroupsUpdateMs = 0;
  private handledDefinitionDraftUpdateMs = 0;
  private handledReloadRequestRevision = 0;
  private handledMembersSyncMs = 0;
  private handledResourceMetricsRevision = 0;
  private handledResourceMemberDeltaSyncMs = 0;
  private activeDefinitionDraftUpdate: EventSubeventsDefinitionDraftUpdate | null = null;
  private readonly compactToolbarMenuModel: AppMenuModel<string, EventSubeventsListPopupMenuContext> = {
    density: 'compact',
    actionSizing: 'content'
  };

  private readonly slotSectionLoaders = new Map<string, SmartListLoadPage<SubEventDTO, EventSubeventsListFilters>>();

  protected readonly smartListConfig: SmartListConfig<EventSubeventsSlotModel, EventSubeventsListFilters> = {
    pageSize: { list: 12, week: 240, month: 240 },
    defaultView: 'day',
    calendar: {
      anchorRadius: 2,
      initialAnchor: () => this.calendarInitialAnchor(),
      resolveDateRange: section => this.slotSectionCalendarRange(section),
      badgeLabel: section => section.title,
      density: {monthMaxBadges: 5, weekMaxBadgesPerHour: 1},
      dayCounter: day => this.calendarCellCounter(day),
      hourCounter: (day, hour) => this.calendarCellCounter(day, hour),
      badgeColors: {palette: EventSubeventsSlotConverter.calendarColors, resolveKey: section => this.calendarColorKey(section)}
    },
    showStickyHeader: true,
    emptyLabel: 'event.subevents.empty.label',
    emptyDescription: () => this.subEventsEmptyDescription(),
    listLayout: 'card-grid',
    desktopColumns: 1,
    snapMode: 'mandatory',
    scrollPaddingTop: '2.6rem',
    headerProgress: { enabled: true, placement: 'inline', tone: 'accent' },
    groupBy: (section, query) => this.groupLabel(section.startAt, query.view as EventSubeventsListView),
    trackBy: (_index, section) => section.id
  };

  private readonly baseSlotSectionSmartListConfig: SmartListConfig<SubEventDTO, EventSubeventsListFilters> = {
    pageSize: 120,
    defaultView: 'list',
    showStickyHeader: true,
    showGroupMarker: () => false,
    emptyLabel: 'event.subevents.empty.slot.label',
    emptyDescription: () => this.subEventsEmptyDescription(),
    listLayout: 'card-grid',
    orientation: 'horizontal',
    desktopColumns: 3,
    snapMode: 'mandatory',
    mobileStepper: true,
    cacheable: {
      identity: (item, index) => this.subEventItemKey(item, index)
    },
    stickyHeaderClass: 'smart-list__sticky--slot-section',
    pagination: {
      mode: 'arrows',
      step: 'page',
      headerControls: true
    },
    groupBy: item => this.slotHeaderLabel(item),
    menuItems: context => context.item
      ? this.subEventMenuItems(context.item) as readonly AppMenuItem<string, unknown>[]
      : [],
    trackBy: (index, item) => this.subEventItemKey(item, index)
  };

  private readonly flatSubEventsSmartListConfig: SmartListConfig<SubEventDTO, EventSubeventsListFilters> = {
    pageSize: 120,
    defaultView: 'list',
    showStickyHeader: false,
    showGroupMarker: () => false,
    emptyLabel: 'event.subevents.empty.event.label',
    emptyDescription: () => this.subEventsEmptyDescription(),
    listLayout: 'card-grid',
    desktopColumns: 3,
    snapMode: 'proximity',
    cacheable: {
      identity: (item, index) => this.subEventItemKey(item, index)
    },
    menuItems: context => context.item
      ? this.subEventMenuItems(context.item) as readonly AppMenuItem<string, unknown>[]
      : [],
    trackBy: (index, item) => this.subEventItemKey(item, index)
  };

  protected readonly loadSubEventsPage: SmartListLoadPage<EventSubeventsSlotModel, EventSubeventsListFilters> = query => {
    return from(this.loadSubEventsPageResult(query));
  };

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.unregisterExplanationContext?.();
      this.unregisterExplanationContext = null;
    });
    this.syncMobileViewFromViewport();
    effect(() => {
      const request = this.eventSubeventsStore.eventSubeventsListPopup();
      if (request) {
        this.unregisterExplanationContext ??= this.explanationGuide.registerContext('event.subevents');
      } else {
        this.unregisterExplanationContext?.();
        this.unregisterExplanationContext = null;
      }
      if (!request) {
        this.lastLoadedEventId = '';
        this.loadedEventId = '';
        this.loadingEventId = '';
        this.loadedQueryKey = '';
        this.loadingQueryKey = '';
        this.loadingPromise = null;
        this.loadedPageTotal = null;
        this.loadedPageNextCursor = null;
        this.event.set(null);
        this.mingleStore.observeRuntimeEvent(null);
        this.items.set([]);
        this.slotSections.set([]);
        this.participantOnly.set(false);
        this.slotSectionLoaders.clear();
        this.activeDefinitionDraftUpdate = null;
        return;
      }
      if (request.eventId === this.lastLoadedEventId) {
        return;
      }
      this.lastLoadedEventId = request.eventId;
      this.loadedEventId = '';
      this.loadingEventId = '';
      this.loadedQueryKey = '';
      this.loadingQueryKey = '';
      this.loadingPromise = null;
      this.loadedPageTotal = null;
      this.loadedPageNextCursor = null;
      this.event.set(this.parentContextFromRequest(request.eventId));
      this.items.set([]);
      this.slotSections.set([]);
      this.participantOnly.set(false);
      this.slotSectionLoaders.clear();
      this.bumpQuery();
    });

    effect(() => {
      const request = this.eventSubeventsStore.eventTournamentGroupsPopup();
      if (!request || !this.isOpen()) {
        return;
      }
      void this.eventSubeventsStore.ensureEventTournamentGroupsPopupLoaded();
    });

    effect(() => {
      const update = this.eventSubeventsStore.eventTournamentGroupsUpdate();
      if (!update || update.updatedMs === this.handledGroupsUpdateMs) {
        return;
      }
      this.handledGroupsUpdateMs = update.updatedMs;
      untracked(() => this.applyTournamentGroupsUpdate(update));
    });

    effect(() => {
      const update = this.eventSubeventsStore.eventSubeventsDefinitionDraftUpdate();
      const request = this.eventSubeventsStore.eventSubeventsListPopup();
      if (!update) {
        this.activeDefinitionDraftUpdate = null;
        return;
      }
      if (!request || !this.isOpen() || update.eventId !== request.eventId) {
        return;
      }
      this.activeDefinitionDraftUpdate = update.action === 'preview' ? update : null;
      if (update.updatedMs === this.handledDefinitionDraftUpdateMs) {
        return;
      }
      this.handledDefinitionDraftUpdateMs = update.updatedMs;
      if (update.action === 'discard') {
        this.invalidateLoadedRuntime();
        return;
      }
      untracked(() => this.applySubEventDefinitionsDraftPreview(update));
    });

    effect(() => {
      const reload = this.eventSubeventsStore.eventSubeventsReloadRequest();
      const request = this.eventSubeventsStore.eventSubeventsListPopup();
      if (
        !reload
        || reload.revision <= this.handledReloadRequestRevision
        || !request
        || !this.isOpen()
        || reload.eventId !== request.eventId
      ) {
        return;
      }
      this.handledReloadRequestRevision = reload.revision;
      this.activeDefinitionDraftUpdate = null;
      untracked(() => this.reloadSavedSubEventsFromServer());
    });

    effect(() => {
      const request = this.resourcePopupStore.subEventResourcePopupRequest();
      if (!request || !this.isOpen()) {
        return;
      }
      void this.resourcePopupStore.ensureEventResourcePopupLoaded();
    });

    effect(() => {
      if (!this.shouldHostResourcePopup()) {
        return;
      }
      void this.resourcePopupStore.ensureEventResourcePopupLoaded();
    });

    effect(() => {
      if (!this.shouldHostResourcePopup() || !this.resourcePopupStore.assetExplorePopupRef()) {
        return;
      }
      void this.resourcePopupStore.ensureEventResourceAssetExploreLoaded();
    });

    effect(() => {
      if (!this.shouldHostResourcePopup()
        || this.resourcePopupStore.assetExploreOnlyRef()
        || !this.resourcePopupStore.supplyPopupRef()) {
        return;
      }
      void this.resourcePopupStore.ensureEventSupplyContributionsPopupLoaded();
    });

    effect(() => {
      const update = this.resourcePopupStore.subEventResourceMetricsUpdate();
      if (
        !update
        || !this.isOpen()
        || update.revision <= this.handledResourceMetricsRevision
      ) {
        return;
      }
      this.handledResourceMetricsRevision = update.revision;
      untracked(() => this.applySubEventResourceMetricsUpdate(update));
    });

    effect(() => {
      const sync = this.activityStore.activityMembersSync();
      if (!sync || !this.isOpen() || sync.updatedMs === this.handledMembersSyncMs) {
        return;
      }
      this.handledMembersSyncMs = sync.updatedMs;
      untracked(() => this.applySubEventMembersSync(sync));
    });

    effect(() => {
      const sync = this.activityStore.activityResourceMemberDeltaSync();
      if (!sync || sync.updatedMs <= this.handledResourceMemberDeltaSyncMs) {
        return;
      }
      this.handledResourceMemberDeltaSyncMs = sync.updatedMs;
      if (!this.isOpen()) {
        return;
      }
      untracked(() => this.applyResourceMemberDeltaSync(sync));
    });

    effect(() => {
      const sync = this.activitiesStore.activityEventSave();
      const request = this.eventSubeventsStore.eventSubeventsListPopup();
      if (!sync || !request || !this.isOpen()) {
        return;
      }
      const savedEventId = `${sync.id ?? ''}`.trim();
      const openEventId = `${request.eventId ?? ''}`.trim();
      if (!savedEventId || savedEventId !== openEventId) {
        return;
      }
      if (request.canEdit) {
        if (sync.status === 'DR') {
          this.eventSubeventsStore.updateEventSubeventsEditorAction(openEventId, 'edit');
        } else if (sync.status === 'A') {
          this.eventSubeventsStore.updateEventSubeventsEditorAction(openEventId, 'manage');
        }
      }
      this.activeDefinitionDraftUpdate = null;
    });
  }

  @HostListener('window:resize')
  protected onWindowResize(): void {
    this.syncMobileViewFromViewport();
  }

  protected readonly isOpen = computed<boolean>(() => Boolean(this.eventSubeventsStore.eventSubeventsListPopup()));

  protected readonly shouldHostResourcePopup = computed<boolean>(() => {
    return this.isOpen()
      && (this.resourcePopupStore.subEventResourcePopupRequest() !== null
        || this.resourcePopupStore.popupContextRef()?.origin === 'subEventResource');
  });

  protected readonly shouldHostSupplyContributionsPopup = computed<boolean>(() => {
    return this.shouldHostResourcePopup()
      && !this.resourcePopupStore.assetExploreOnlyRef()
      && this.resourcePopupStore.supplyPopupRef() !== null;
  });

  protected close(): void {
    this.eventSubeventsStore.closeEventSubeventsListPopup();
  }

  protected readonly popupModel = computed<PopupModel<EventSubeventsListPopupMenuContext>>(() => {
    this.i18n.revision();
    return {
      title: this.popupSubtitle(),
      subtitle: this.popupHeaderSubtitle(),
      ariaLabel: this.popupSubtitle(),
      closeAriaLabel: 'close',
      size: 'wide',
      height: 'full',
      headerTone: 'accent',
      bodyLayout: 'fill',
      headerControls: this.popupHeaderControls(),
      toolbarControls: this.popupToolbarControls(),
      toolbarMobileAlign: 'end',
      onClose: () => this.close(),
      onDateInputChange: event => this.onCalendarDateChange(event),
      onMenuSelect: event => this.onPopupMenuSelect(event)
    };
  });

  protected popupTitle(): string {
    return this.i18n.translate('event.editor.subevents.title');
  }

  protected popupSubtitle(): string {
    const requestTitle = this.eventSubeventsStore.eventSubeventsListPopup()?.title ?? '';
    return this.event()?.title || requestTitle || this.i18n.translate('event');
  }

  private subEventsEmptyDescription(): string {
    return this.order() === 'past'
      ? 'event.subevents.empty.past.description'
      : 'event.subevents.empty.upcoming.description';
  }

  protected popupHeaderSubtitle(): string {
    return this.eventRangeLabel() || this.popupTitle();
  }

  protected eventRangeLabel(): string {
    const event = this.event();
    if (!event) {
      return '';
    }
    return UiDateUtils.dateTimeRangeLabel(event.startAtIso, event.endAtIso, event.timeframe || '');
  }

  private popupHeaderControls(): PopupControl<EventSubeventsListPopupMenuContext>[] {
    return [
      {
        kind: 'menu',
        id: 'order',
        trigger: this.orderTrigger(),
        items: this.orderMenuItems()
      },
      {
        kind: 'menu',
        id: 'view',
        trigger: this.viewTrigger(),
        items: this.viewMenuItems()
      }
    ];
  }

  private popupToolbarControls(): PopupControl<EventSubeventsListPopupMenuContext>[] {
    return [
      ...this.calendarDateControls(),
      {
        kind: 'menu',
        id: 'context',
        align: 'end',
        menuKind: 'inline',
        model: this.compactToolbarMenuModel,
        items: this.contextMenuItems()
      }
    ];
  }

  private onPopupMenuSelect(event: PopupMenuSelectEvent<EventSubeventsListPopupMenuContext>): void {
    const context = event.itemSelect.context;
    if (!context) {
      return;
    }
    switch (context.menu) {
      case 'order':
        this.selectOrder(context.order);
        return;
      case 'view':
        this.selectView(context.view);
        return;
      case 'context':
        this.selectContextAction(context.action);
        return;
    }
  }

  protected orderTrigger(): AppMenuTrigger {
    const item = this.orderMenuItems().find(option => option.id === this.order());
    return {
      icon: item?.icon ?? 'schedule',
      label: (item?.label as string | null | undefined) ?? 'upcoming',
      palette: item?.palette ?? 'blue',
      layout: 'pill',
      hideLabel: this.isMobileView()
    };
  }

  protected orderMenuItems(): readonly AppMenuItem<string, EventSubeventsListPopupMenuContext>[] {
    return [
      {
        id: 'upcoming',
        label: 'upcoming',
        icon: 'schedule',
        palette: 'blue',
        surface: 'tinted',
        context: { menu: 'order', order: 'upcoming' }
      },
      {
        id: 'past',
        label: 'past',
        icon: 'history',
        palette: 'slate',
        surface: 'tinted',
        context: { menu: 'order', order: 'past' }
      }
    ];
  }

  private selectOrder(order: EventSubeventsListOrder): void {
    this.order.set(order);
    this.bumpQuery();
  }

  protected viewTrigger(): AppMenuTrigger {
    const item = this.viewMenuItems().find(option => option.id === this.view);
    return {
      icon: item?.icon ?? 'today',
      label: (item?.label as string | null | undefined) ?? 'day',
      palette: item?.palette ?? 'blue',
      layout: 'pill',
      hideLabel: this.isMobileView()
    };
  }

  protected viewMenuItems(): readonly AppMenuItem<string, EventSubeventsListPopupMenuContext>[] {
    return [
      {
        id: 'month',
        label: 'month',
        icon: 'calendar_month',
        palette: 'gold',
        surface: 'tinted',
        context: { menu: 'view', view: 'month' }
      },
      {
        id: 'week',
        label: 'week',
        icon: 'date_range',
        palette: 'green',
        surface: 'tinted',
        context: { menu: 'view', view: 'week' }
      },
      {
        id: 'day',
        label: 'day',
        icon: 'today',
        palette: 'blue',
        surface: 'tinted',
        context: { menu: 'view', view: 'day' }
      }
    ];
  }

  protected onCalendarItemSelect(event: SmartListItemSelectEvent<EventSubeventsSlotModel, EventSubeventsListFilters>): void {
    if (event.currentViewMode !== 'month' && event.currentViewMode !== 'week') return;
    const date = event.calendarDate ?? UiDateUtils.parseDate(event.item.startAt);
    if (!date) return;
    const key = event.calendarDateIso ?? UiDateUtils.toIsoDate(date);
    this.eventSubeventsStore.selectCalendarRange(key);
    this.bumpQuery();
  }

  private onCalendarDateChange(event: PopupDateInputChangeEvent<EventSubeventsListPopupMenuContext>): void {
    if (event.control.id !== 'calendar-date-range' || !event.value || typeof event.value !== 'object'
      || !('startAt' in event.value) || !('endAt' in event.value)) return;
    const start = UiDateUtils.parseDateOnlyLocal(event.value.startAt), end = UiDateUtils.parseDateOnlyLocal(event.value.endAt);
    if (!start || !end || end < start) return;
    const startAt = UiDateUtils.toIsoDate(start), endAt = UiDateUtils.toIsoDate(end);
    const current = this.eventSubeventsStore.calendarSelection().dateRange;
    if (current?.startAt === startAt && current.endAt === endAt) return;
    this.eventSubeventsStore.selectCalendarRange(startAt, endAt);
    this.bumpQuery();
  }

  private calendarCellCounter(day: SmartListCalendarDay<EventSubeventsSlotModel>, hour?: number): SmartListCalendarCounter | null {
    const section = day.items.find(item => item.calendarCount != null && (hour == null
      || UiDateUtils.parseDate(item.startAt)?.getHours() === hour));
    return section ? {label: `${section.calendarCount}`, ariaLabel: `${section.calendarCount} slots`, colorKey: section.tone} : null;
  }

  private calendarColorKey(section: EventSubeventsSlotModel): string {
    return EventSubeventsSlotConverter.calendarColorKey(section, {
      event: this.event(), mode: this.event()?.mode, mingleState: this.mingleStore.state()
    });
  }

  private selectView(view: EventSubeventsListView): void {
    this.eventSubeventsStore.selectListView(view);
    this.bumpQuery();
  }

  protected contextMenuItems(): readonly AppMenuItem<string, EventSubeventsListPopupMenuContext>[] {
    const editorAction = this.eventSubeventsStore.eventSubeventsListPopup()?.editorAction ?? 'view';
    return EventSubeventsListContextMenuConverter.convert({
      participantOnly: this.participantOnly(),
      editorAction,
      pendingMembers: this.eventPendingMembersCount(),
      membersDisabled: this.membersDisabled(),
      compactOnMobile: this.calendarDateControls().length > 0
    });
  }

  private selectContextAction(action: EventSubeventsListContextAction): void {
    if (action === 'participantFilter') {
      this.toggleParticipantFilter();
      return;
    }
    if (action === 'members') {
      this.openMembers();
      return;
    }
    this.openEventEditor();
  }

  private toggleParticipantFilter(): void {
    this.participantOnly.set(!this.participantOnly());
    this.invalidateLoadedRuntime();
  }

  protected openEventEditor(): void {
    const request = this.eventSubeventsStore.eventSubeventsListPopup();
    if (!request) {
      return;
    }
    this.memberMenuStore.requestActivitiesNavigation({
      type: 'eventEditor',
      eventId: request.eventId,
      target: request.target ?? 'events',
      readOnly: request.editorAction === 'view'
    });
  }

  protected openMembers(): void {
    const event = this.event();
    if (!event || this.membersDisabled()) {
      return;
    }
    const sync = this.activityStore.activityMembersSyncByOwnerId()[event.id] ?? null;
    this.memberMenuStore.requestActivitiesNavigation({
      type: 'members',
      ownerId: event.id,
      ownerType: 'event',
      subtitle: event.title ?? '',
      canManage: this.eventSubeventsStore.eventSubeventsListPopup()?.canEdit === true,
      acceptedMembers: Math.max(0, Math.trunc(Number(sync?.acceptedMembers ?? event.acceptedMembers) || 0)),
      pendingMembers: Math.max(0, Math.trunc(Number(sync?.pendingMembers ?? event.pendingMembers) || 0)),
      capacityTotal: Math.max(0, Math.trunc(Number(sync?.capacityTotal ?? event.capacityTotal) || 0))
    });
  }

  protected membersDisabled(): boolean {
    return !`${this.event()?.id ?? ''}`.trim();
  }

  protected eventPendingMembersCount(): number {
    const event = this.event();
    if (!event) {
      return 0;
    }
    const eventId = `${event.id ?? ''}`.trim();
    const sync = this.activityStore.activityMembersSyncByOwnerId()[eventId] ?? null;
    const pendingRaw = sync
      ? sync.pendingMembers
      : (event as any).pendingMembersCount
        ?? (event as any).pendingCount
        ?? event.pendingMembers
        ?? (event as any).pending
        ?? (event as any).pendingInvites
        ?? 0;
    const pendingCount = Number(pendingRaw);
    if (!Number.isFinite(pendingCount) || pendingCount <= 0) {
      return 0;
    }
    return Math.floor(pendingCount);
  }

  private cardFor(item: SubEventDTO, groupLabel: string | null): InfoCardData {
    const section = this.slotSectionForItem(item);
    const sequence = this.subEventSequence(item);
    return EventSubeventRuntimeInfoCardConverter.convert(item, {
      event: this.event(),
      mode: this.event()?.mode,
      cardId: this.subEventItemKey(item),
      slotTimeframe: section?.slot.timeframe ?? null,
      groupLabel,
      sequenceNumber: sequence.number,
      sequenceTotal: sequence.total,
      mingleState: this.mingleStore.state(),
      hasMenuOptions: this.event()?.canAccessResources === true,
      menuBadgeCount: this.event()?.canAccessResources === true ? this.runtimeBadgeCount(item) : 0,
      menuTitle: item.name,
      translateParams: (key, values, fallback) => this.i18n.translateParams(key, values, fallback)
    });
  }

  private readonly stageTime = signal(Date.now());
  private readonly nextStageBoundary = computed(() => {
    const time = this.stageTime();
    let boundary = Infinity;
    for (const item of this.items()) {
      const start = Date.parse(item.startAt ?? '');
      const end = Date.parse(item.endAt ?? '');
      if (start > time) boundary = Math.min(boundary, start);
      if (end >= time) boundary = Math.min(boundary, end === time ? end + 1 : end);
    }
    return boundary;
  });

  ngDoCheck(): void {
    const now = Date.now();
    if (now >= this.nextStageBoundary()) this.stageTime.set(now);
  }

  protected readonly subEventRow = (item: SubEventDTO, groupLabel: string | null) => {
    this.i18n.revision();
    this.stageTime();
    return {
      card: this.cardFor(item, groupLabel),
      menuIds: this.subEventMenuItems(item).map(action => action.id).join('\n')
    };
  };

  protected subEventMenuItems(
    item: SubEventDTO
  ): readonly AppMenuItem<EventSubeventRuntimeMenuItemId, EventSubeventRuntimeMenuContext>[] {
    if (this.event()?.canAccessResources !== true) {
      return [];
    }
    const section = this.slotSectionForItem(item);
    const sequence = this.subEventSequence(item);
    return EventSubeventRuntimeMenuConverter.convert(item, {
      event: this.event(),
      mode: this.event()?.mode,
      canManageTournament: this.canManageRuntimeActions(),
      parentEventId: section?.slot.parentEventId ?? this.event()?.id ?? null,
      slotId: section?.slot.slotSourceId ?? null,
      sourceId: this.subEventOwnerId(item),
      subEventIndex: this.subEventIndex(item),
      stageNumber: sequence.number,
      siblingItems: this.subEventSiblings(item),
      mingleState: this.mingleStore.state(),
      nowMs: Date.now()
    });
  }

  protected onSubEventMenuSelect(event: AppMenuItemSelectEvent<string, unknown>): void {
    const menuEvent = event as AppMenuItemSelectEvent<EventSubeventRuntimeMenuItemId, EventSubeventRuntimeMenuContext>;
    const context = menuEvent.context;
    if (!context || this.event()?.canAccessResources !== true) {
      return;
    }
    menuEvent.sourceEvent.stopPropagation();
    switch (context.scope) {
      case 'stage-status':
        this.requestStageStatusAction(context);
        return;
      case 'mingle-runtime':
        this.requestMingleRuntimeAction(context);
        return;
      case 'stage-dashboard':
        this.openTournamentGroupsPopup(context, menuEvent.sourceEvent);
        return;
      case 'resource':
        this.openSubEventResourcePopup(context, menuEvent.sourceEvent);
        return;
      default:
        return;
    }
  }

  private requestMingleRuntimeAction(
    context: Extract<EventSubeventRuntimeMenuContext, { scope: 'mingle-runtime' }>
  ): void {
    const actorUserId = this.userProfileStore.activeUserId().trim();
    if (!this.canManageRuntimeActions() || !actorUserId) {
      return;
    }
    const failureMessage = this.i18n.translate('mingle.error.action.failed');
    this.dialogStore.open({
      title: context.title,
      message: context.description,
      cancelLabel: 'cancel',
      confirmLabel: context.confirmLabel,
      busyConfirmLabel: context.busyLabel,
      confirmTone: context.destructive ? 'danger' : 'accent',
      confirmPalette: context.confirmPalette,
      failureMessage,
      onConfirm: async () => {
        try {
          const next = await this.mingleStore.applyAction(
            context.parentEventId,
            actorUserId,
            context.backendAction,
            context.expectedRevision
          );
          if (!next) {
            throw new Error(failureMessage);
          }
          this.cdr.markForCheck();
        } catch (error) {
          throw new Error(this.mingleActionFailureMessage(error));
        }
      }
    });
  }

  private mingleActionFailureMessage(error: unknown): string {
    if (error instanceof HttpErrorResponse) {
      if (error.status === 0 || error.status === 502 || error.status === 503 || error.status === 504) {
        return this.i18n.translate('mingle.error.service.unavailable');
      }
    }
    const payload = error instanceof HttpErrorResponse ? error.error : error;
    if (typeof payload === 'object' && payload !== null) {
        const response = payload as { code?: unknown; parameters?: unknown };
        const code = `${response.code ?? ''}`.trim();
        const key = MINGLE_ACTION_ERROR_I18N_KEYS[code];
        if (key) {
          const parameters = typeof response.parameters === 'object' && response.parameters !== null
            ? Object.fromEntries(Object.entries(response.parameters as Record<string, unknown>)
              .filter((entry): entry is [string, string | number] => (
                typeof entry[1] === 'string' || typeof entry[1] === 'number'
              )))
            : {};
          return this.i18n.translateParams(key, parameters);
        }
    }
    return this.i18n.translate('mingle.error.action.failed');
  }

  private requestStageStatusAction(context: Extract<EventSubeventRuntimeMenuContext, { scope: 'stage-status' }>): void {
    if (!this.canManageRuntimeActions()) {
      return;
    }
    this.dialogStore.open({
      title: context.title,
      message: context.description,
      cancelLabel: 'cancel',
      confirmLabel: context.confirmLabel,
      busyConfirmLabel: context.busyLabel,
      confirmTone: context.destructive ? 'danger' : 'accent',
      confirmPalette: context.confirmPalette,
      failureMessage: 'event.stage.action.error',
      onConfirm: async () => {
        await this.applyStageStatusAction(context);
      }
    });
  }

  private async applyStageStatusAction(context: Extract<EventSubeventRuntimeMenuContext, { scope: 'stage-status' }>): Promise<void> {
    const userId = this.activeUserId();
    const section = this.slotSectionForItem(context.item);
    const sourceId = `${context.parentEventId ?? section?.slot.parentEventId ?? this.event()?.id ?? context.sourceId ?? ''}`.trim();
    const slotSourceId = `${context.slotId ?? section?.slot.slotSourceId ?? ''}`.trim() || null;
    const action = `${context.action ?? ''}`.trim();
    if (!userId || !sourceId || !action) {
      throw new Error('Missing stage action target.');
    }
    const result = await this.eventsService.applyStageAction({
      userId,
      sourceId,
      slotSourceId,
      subEventId: context.subEventId,
      subEventIndex: context.subEventIndex,
      action,
      reason: context.reason
    });
    if (!result) {
      throw new Error('Stage action was not applied.');
    }
    if (`${result.stageStatus ?? ''}`.trim() !== context.nextStatus) {
      throw new Error('Stage action was not applied.');
    }
    this.patchSubEventStageActionResult(context.item, result);
  }

  private patchSubEventStageActionResult(
    item: SubEventDTO,
    result: ActivityEventStageActionResultDTO
  ): void {
    const resultId = `${result.subEventId ?? ''}`.trim();
    const itemId = `${item.id ?? ''}`.trim();
    const index = this.subEventIndex(item);
    if (resultId && itemId && resultId !== itemId) {
      return;
    }
    if (!resultId && Number.isFinite(Number(result.subEventIndex)) && Math.trunc(Number(result.subEventIndex)) !== index) {
      return;
    }
    item.stageStatus = `${result.stageStatus ?? ''}`.trim() || item.stageStatus;
    item.stageStatusReason = `${result.stageStatusReason ?? ''}`.trim() || null;
    item.stageStatusUpdatedAt = `${result.stageStatusUpdatedAt ?? ''}`.trim() || null;
    item.stageFinalizedAt = `${result.stageFinalizedAt ?? ''}`.trim() || null;
    item.stageFinalizedByUserId = `${result.stageFinalizedByUserId ?? ''}`.trim() || null;
    item.stageResultRevision = Math.max(0, Math.trunc(Number(result.stageResultRevision) || 0));
    const section = this.slotSectionForItem(item);
    if (section) {
      section.slot.currentStage = tournamentCurrentStageFromSubEvents(section.items);
      Object.assign(section, EventSubeventsSlotConverter.convert(section.slot, 0, {event: this.event(), order: this.order()}));
      this.slotSections.set([...this.slotSections()]);
    }
    const event = this.event();
    if (event && result.autoInviter !== undefined && result.autoInviter !== null) {
      this.event.set({ ...event, autoInviter: result.autoInviter === true });
    }
    const eventId = `${this.event()?.id ?? result.sourceId ?? ''}`.trim();
    if (eventId) {
      this.activityStore.emitActivityEventRuntimeSync({
        eventId,
        subEventId: resultId || itemId,
        activityDelta: 0,
        currentStage: tournamentCurrentStageFromSubEvents(this.items()),
        source: 'stage'
      });
    }
    this.cdr.markForCheck();
  }

  private openSubEventResourcePopup(
    context: Extract<EventSubeventRuntimeMenuContext, { scope: 'resource' }>,
    event: Event
  ): void {
    event.stopPropagation();
    if (context.resourceType === 'Members') {
      this.openSubEventMembersPopup(context);
      return;
    }
    const ownerId = `${context.sourceId ?? ''}`.trim();
    const item = context.item;
    if (!ownerId) {
      return;
    }
    const parentTitle = this.popupSubtitle();
    const itemTitle = `${item.name ?? ''}`.trim();
    const timeframe = UiDateUtils.dateTimeRangeLabel(item.startAt, item.endAt, '');
    this.resourcePopupStore.requestSubEventResourcePopup({
      type: context.resourceType,
      ownerId,
      runtimeKind: item.runtimeKind,
      eventId: `${item.eventId ?? this.event()?.id ?? ownerId}`.trim() || ownerId,
      assetOwnerUserId: this.event()?.creatorUserId ?? null,
      parentTitle: this.popupSubtitle(),
      subEventId: `${item.id ?? ''}`.trim(),
      subEventIndex: context.subEventIndex,
      popupHeader: {
        title: this.joinDistinctResourcePopupHeaderLabels([parentTitle, itemTitle]) || parentTitle || itemTitle || 'Event',
        subtitle: timeframe || null
      },
      subEventHeader: {
        name: item.name,
        description: item.description,
        location: item.location,
        startAt: item.startAt,
        endAt: item.endAt
      }
    });
  }

  private openSubEventMembersPopup(
    context: Extract<EventSubeventRuntimeMenuContext, { scope: 'resource' }>
  ): void {
    const ownerId = `${context.sourceId ?? ''}`.trim();
    const item = context.item;
    const subEventId = `${item.id ?? ''}`.trim();
    const memberOwnerId = this.memberOwnerIdFromParts(ownerId, subEventId);
    if (!memberOwnerId) {
      return;
    }
    const acceptedMembers = this.nonNegativeInteger(item.membersAccepted);
    const pendingMembers = this.nonNegativeInteger(item.membersPending);
    const capacityTotal = Math.max(
      acceptedMembers,
      pendingMembers + acceptedMembers,
      this.nonNegativeInteger(item.capacityMax)
    );
    void this.activitiesStore.ensureEventMembersPopupLoaded();
    this.memberMenuStore.requestActivitiesNavigation({
      type: 'members',
      ownerId: memberOwnerId,
      ownerType: 'subEvent',
      parentOwnerId: ownerId,
      parentOwnerType: 'event',
      eventId: ownerId,
      subEventId,
      subtitle: `${item.name ?? ''}`.trim() || this.popupSubtitle(),
      canManage: this.eventSubeventsStore.eventSubeventsListPopup()?.canEdit === true,
      acceptedMembers,
      pendingMembers,
      capacityTotal,
      metricIdentity: this.chatMetricIdentityFromParts(ownerId, subEventId)
    });
  }

  private memberOwnerIdFromParts(
    ownerIdValue: string | null | undefined,
    subEventIdValue: string | null | undefined
  ): string {
    const ownerId = `${ownerIdValue ?? ''}`.trim();
    const subEventId = `${subEventIdValue ?? ''}`.trim();
    if (ownerId && subEventId) {
      return `${ownerId}:${subEventId}`;
    }
    return subEventId || ownerId;
  }

  private chatMetricIdentityFromParts(
    ownerIdValue: string | null | undefined,
    subEventIdValue: string | null | undefined
  ): string {
    const ownerId = `${ownerIdValue ?? ''}`.trim();
    const subEventId = `${subEventIdValue ?? ''}`.trim();
    if (!ownerId || !subEventId) {
      return '';
    }
    const chatOwnerId = `${ownerId}:${subEventId}`;
    return WorkspaceChatRowConverter.smartListKeyForIdentity('optionalSubEvent', chatOwnerId, chatOwnerId);
  }

  private nonNegativeInteger(value: unknown): number {
    if (!Number.isFinite(Number(value))) {
      return 0;
    }
    return Math.max(0, Math.trunc(Number(value)));
  }

  private joinDistinctResourcePopupHeaderLabels(parts: readonly string[]): string { return ActivityUtils.joinDistinctResourcePopupHeaderLabels(parts); }

  private openTournamentGroupsPopup(
    context: Extract<EventSubeventRuntimeMenuContext, { scope: 'stage-dashboard' }>,
    event: Event
  ): void {
    event.stopPropagation();
    const eventId = `${context.parentEventId ?? this.event()?.id ?? ''}`.trim();
    if (!eventId) {
      return;
    }
    this.eventSubeventsStore.openEventTournamentGroupsPopup({
      eventId,
      slotId: context.slotId,
      title: this.popupSubtitle(),
      mode: this.event()?.mode,
      canManage: this.canManageRuntimeActions(),
      stages: this.subEventSiblings(context.item).map((stage, index) => this.subEventTournamentStage(stage, index)),
      selectedStageId: `${context.item.id ?? ''}`.trim() || null
    });
  }

  private subEventTournamentStage(item: SubEventDTO, index: number): EventTournamentStageDTO {
    const stageNumber = Math.max(1, index + 1);
    return {
      subEventId: `${item.id ?? `stage-${stageNumber}`}`.trim() || `stage-${stageNumber}`,
      title: `${item.name ?? `Stage ${stageNumber}`}`.trim() || `Stage ${stageNumber}`,
      description: `${item.description ?? ''}`.trim(),
      location: `${item.location ?? ''}`.trim(),
      startAt: `${item.startAt ?? ''}`.trim(),
      endAt: `${item.endAt ?? ''}`.trim(),
      stageNumber,
      stageStatus: `${item.stageStatus ?? ''}`.trim(),
      leaderboardType: item.tournamentLeaderboardType === 'Fifa' ? 'Fifa' : 'Score',
      advancePerGroup: Math.max(0, Math.trunc(Number(item.tournamentAdvancePerGroup) || 0)),
      groups: []
    };
  }

  private subEventOwnerId(item: SubEventDTO): string {
    const section = this.slotSectionForItem(item);
    return section
      ? EventSubeventsSlotConverter.slotOwnerId(section)
      : `${this.event()?.id ?? ''}`.trim();
  }

  private applyTournamentGroupsUpdate(update: {
    eventId: string;
    slotId: string | null;
    stageId: string;
    groupsCount: number;
    groupsPending: number;
    groupsPendingDelta: number;
  }): void {
    const openEventId = `${this.eventSubeventsStore.eventSubeventsListPopup()?.eventId ?? ''}`.trim();
    const eventId = `${update.eventId ?? ''}`.trim();
    const ownerId = `${update.slotId ?? eventId}`.trim();
    const stageId = `${update.stageId ?? ''}`.trim();
    if (!eventId || eventId !== openEventId || !ownerId || !stageId) {
      return;
    }
    let changed = false;
    const patchItem = (item: SubEventDTO): SubEventDTO => {
      if (this.subEventOwnerId(item) !== ownerId || `${item.id ?? ''}`.trim() !== stageId) {
        return item;
      }
      changed = true;
      return {
        ...item,
        groupsCount: Math.max(0, Math.trunc(Number(update.groupsCount) || 0)),
        groupsPending: Math.max(0, Math.trunc(Number(update.groupsPending) || 0))
      };
    };
    const nextSections = this.slotSections().map(section => {
      const nextItems = section.items.map(patchItem);
      return {
        ...section,
        items: nextItems,
        slot: {
          ...section.slot,
          subEventItems: nextItems
        }
      };
    });
    const nextItems = nextSections.length > 0
      ? nextSections.flatMap(section => section.items)
      : this.items().map(patchItem);
    const mingleRuntimeStage = ActivityEventDetailDTO.normalizeMode(this.event()?.mode) === 'Mingle'
      && stageId.startsWith('mingle-round-');
    if (!changed && !mingleRuntimeStage) {
      return;
    }
    if (changed) {
      this.slotSections.set(nextSections);
      this.items.set(nextItems);
      this.syncSubEventSmartListCaches(nextSections);
    }
    this.activityStore.emitActivityEventRuntimeSync({
      eventId,
      subEventId: stageId,
      activityDelta: update.groupsPendingDelta,
      source: 'groups'
    });
    this.cdr.markForCheck();
  }

  private applySubEventDefinitionsDraftPreview(update: EventSubeventsDefinitionDraftUpdate): void {
    if (update.action !== 'preview' || update.slotsEnabled) {
      return;
    }
    const eventId = `${update.eventId ?? ''}`.trim();
    const openEventId = `${this.eventSubeventsStore.eventSubeventsListPopup()?.eventId ?? ''}`.trim();
    if (!eventId || eventId !== openEventId) {
      return;
    }

    const definitions = ActivityEventDetailDTO.normalizeSubEventDefinitions(update.definitions ?? []);
    const existingItemsById = new Map(this.items().map(item => [`${item.id ?? ''}`.trim(), item]));
    const anchor = UiDateUtils.parseDate(update.startAtIso ?? this.event()?.startAtIso);
    let previousStartOffsetMinutes = 0;
    let previousEndOffsetMinutes = 0;
    let hasPrevious = false;
    const items = definitions.map((definition, index): SubEventDTO => {
      const durationMinutes = Math.max(0, Math.trunc(Number(definition.durationMinutes) || 0));
      const offsetMinutes = Math.max(0, Math.trunc(Number(definition.offsetMinutes) || 0));
      const timing = ActivityEventDetailDTO.normalizeSubEventDefinitionTiming(definition.timing);
      const startOffsetMinutes = !hasPrevious
        ? offsetMinutes
        : timing === 'During'
          ? previousStartOffsetMinutes + offsetMinutes
          : previousEndOffsetMinutes + offsetMinutes;
      previousStartOffsetMinutes = startOffsetMinutes;
      previousEndOffsetMinutes = startOffsetMinutes + durationMinutes;
      hasPrevious = true;

      const id = `${definition.id ?? ''}`.trim() || `subevent-${index + 1}`;
      const existing = existingItemsById.get(id);
      const start = anchor
        ? new Date(anchor.getTime() + (startOffsetMinutes * 60 * 1000))
        : UiDateUtils.parseDate(existing?.startAt);
      const end = start
        ? new Date(start.getTime() + (durationMinutes * 60 * 1000))
        : UiDateUtils.parseDate(existing?.endAt);
      const tournamentMode = update.mode === 'Tournament';
      return {
        ...existing,
        id,
        name: `${definition.name ?? `Sub Event ${index + 1}`}`.trim() || `Sub Event ${index + 1}`,
        description: `${definition.description ?? ''}`.trim(),
        startAt: start?.toISOString() ?? '',
        endAt: end?.toISOString() ?? '',
        location: `${definition.location ?? ''}`.trim(),
        tournamentGroupCapacityMin: definition.tournamentGroupCapacityMin,
        tournamentGroupCapacityMax: definition.tournamentGroupCapacityMax,
        tournamentLeaderboardType: definition.tournamentLeaderboardType,
        tournamentAdvancePerGroup: definition.tournamentAdvancePerGroup,
        optional: tournamentMode ? false : definition.optional,
        pricing: definition.pricing,
        capacityMin: definition.capacityMin,
        capacityMax: definition.capacityMax,
        membersAccepted: existing?.membersAccepted ?? 0,
        membersPending: existing?.membersPending ?? 0,
        groupsCount: existing?.groupsCount ?? 0,
        groupsPending: existing?.groupsPending ?? 0,
        carsPending: existing?.carsPending ?? 0,
        accommodationPending: existing?.accommodationPending ?? 0,
        suppliesPending: existing?.suppliesPending ?? 0,
        slotStartOffsetMinutes: startOffsetMinutes,
        slotDurationMinutes: durationMinutes,
        stageStatus: tournamentMode ? existing?.stageStatus ?? 'RS' : undefined,
        stageStatusReason: tournamentMode
          ? existing?.stageStatusReason ?? 'awaiting-tournament-start'
          : undefined
      };
    });

    const nextEvent: EventSubeventsParentContext = {
      ...(this.event() ?? this.parentContextFromRequest(eventId)),
      id: eventId,
      mode: update.mode,
      startAtIso: update.startAtIso,
      endAtIso: update.endAtIso
    };
    const existingFlatSection = this.slotSections().find(section => !section.isSlot) ?? null;
    const slots: SubEventsSlotDTO[] = items.length === 0
      ? []
      : [{
          ...(existingFlatSection?.slot ?? {}),
          id: existingFlatSection?.slot.id || eventId,
          parentEventId: eventId,
          title: nextEvent.title,
          timeframe: nextEvent.timeframe,
          startAt: update.startAtIso,
          endAt: update.endAtIso,
          subEventItems: items
        }];
    const nextSections = EventSubeventsSlotConverter.convertList(slots, {
      event: nextEvent,
      order: this.order()
    });
    this.event.set(nextEvent);
    this.slotSections.set(nextSections);
    this.items.set(items);
    this.loadedPageTotal = nextSections.length;
    this.loadedPageNextCursor = null;
    this.syncSubEventSmartListCaches(nextSections);
    this.cdr.markForCheck();
  }

  private syncSubEventSmartListCaches(sections: readonly EventSubeventsSlotModel[]): void {
    this.subeventsSmartList?.syncVisibleItems(sections, {
      total: sections.length,
      trackBy: (_index, section) => section.id,
      equals: (current, next) => current === next
    });
    const sectionLists = this.slotSectionSmartLists?.toArray() ?? [];
    sections.forEach((section, index) => {
      sectionLists[index]?.syncVisibleItems(section.items, {
        total: section.items.length,
        trackBy: (itemIndex, item) => this.subEventItemKey(item, itemIndex),
        equals: (current, next) => current === next
      });
    });
  }

  private applySubEventResourceMetricsUpdate(update: SubEventResourceMetricsUpdate): void {
    const ownerId = `${update.ownerId ?? ''}`.trim();
    const subEventId = `${update.subEventId ?? ''}`.trim();
    if (!ownerId || !subEventId) {
      return;
    }

    let matched = false;
    let changed = false;
    let inferredActivityDelta = 0;
    const patchItem = (item: SubEventDTO): SubEventDTO => {
      const itemOwnerId = this.subEventOwnerId(item);
      const itemId = `${item.id ?? ''}`.trim();
      if (itemOwnerId !== ownerId || itemId !== subEventId) {
        return item;
      }
      matched = true;
      const metricsUnchanged = item.carsAccepted === update.subEvent.carsAccepted
        && item.carsPending === update.subEvent.carsPending
        && item.carsCapacityMin === update.subEvent.carsCapacityMin
        && item.carsCapacityMax === update.subEvent.carsCapacityMax
        && item.accommodationAccepted === update.subEvent.accommodationAccepted
        && item.accommodationPending === update.subEvent.accommodationPending
        && item.accommodationCapacityMin === update.subEvent.accommodationCapacityMin
        && item.accommodationCapacityMax === update.subEvent.accommodationCapacityMax
        && item.suppliesAccepted === update.subEvent.suppliesAccepted
        && item.suppliesPending === update.subEvent.suppliesPending
        && item.suppliesCapacityMin === update.subEvent.suppliesCapacityMin
        && item.suppliesCapacityMax === update.subEvent.suppliesCapacityMax;
      if (metricsUnchanged) {
        return item;
      }
      const nextItem = {
        ...item,
        carsAccepted: update.subEvent.carsAccepted,
        carsPending: update.subEvent.carsPending,
        carsCapacityMin: update.subEvent.carsCapacityMin,
        carsCapacityMax: update.subEvent.carsCapacityMax,
        accommodationAccepted: update.subEvent.accommodationAccepted,
        accommodationPending: update.subEvent.accommodationPending,
        accommodationCapacityMin: update.subEvent.accommodationCapacityMin,
        accommodationCapacityMax: update.subEvent.accommodationCapacityMax,
        suppliesAccepted: update.subEvent.suppliesAccepted,
        suppliesPending: update.subEvent.suppliesPending,
        suppliesCapacityMin: update.subEvent.suppliesCapacityMin,
        suppliesCapacityMax: update.subEvent.suppliesCapacityMax
      };
      changed = true;
      inferredActivityDelta += this.runtimeBadgeCount(nextItem) - this.runtimeBadgeCount(item);
      return nextItem;
    };

    const nextSlotSections = this.slotSections().map(section => {
      const nextItems = section.items.map(patchItem);
      return {
        ...section,
        items: nextItems,
        slot: {
          ...section.slot,
          subEventItems: nextItems
        }
      };
    });
    const nextItems = nextSlotSections.length > 0
      ? nextSlotSections.flatMap(section => section.items)
      : this.items().map(patchItem);
    const activityDelta = update.activityDelta === undefined
      ? inferredActivityDelta
      : matched && this.resourcePopupStore.consumeSubEventResourceActivityDelta(update.revision)
        ? Math.trunc(Number(update.activityDelta) || 0)
        : 0;
    if (!changed && activityDelta === 0) {
      return;
    }
    if (changed) {
      this.slotSections.set(nextSlotSections);
      this.items.set(nextItems);
      this.syncSubEventSmartListCaches(nextSlotSections);
    }
    if (activityDelta !== 0) {
      this.activityStore.emitActivityEventRuntimeSync({
        eventId: `${this.event()?.id ?? ''}`.trim(),
        subEventId,
        activityDelta,
        source: 'resources'
      });
    }
    if (changed) {
      this.cdr.markForCheck();
    }
  }

  private applySubEventMembersSync(sync: ActivityMembersSyncState): void {
    const memberOwnerId = `${sync.id ?? ''}`.trim();
    if (!memberOwnerId) {
      return;
    }

    let changed = false;
    let activityDelta = 0;
    let changedSubEventId = '';
    const patchItem = (item: SubEventDTO): SubEventDTO => {
      const itemMemberOwnerId = this.memberOwnerIdFromParts(
        this.subEventOwnerId(item),
        `${item.id ?? ''}`.trim()
      );
      if (itemMemberOwnerId !== memberOwnerId) {
        return item;
      }
      const nextItem = {
        ...item,
        membersAccepted: Math.max(0, Math.trunc(Number(sync.acceptedMembers) || 0)),
        membersPending: Math.max(0, Math.trunc(Number(sync.pendingMembers) || 0))
      };
      changed = true;
      changedSubEventId = `${item.id ?? ''}`.trim();
      activityDelta += this.runtimeBadgeCount(nextItem) - this.runtimeBadgeCount(item);
      return nextItem;
    };

    const nextSlotSections = this.slotSections().map(section => {
      const nextItems = section.items.map(patchItem);
      return {
        ...section,
        items: nextItems,
        slot: {
          ...section.slot,
          subEventItems: nextItems
        }
      };
    });
    const nextItems = nextSlotSections.length > 0
      ? nextSlotSections.flatMap(section => section.items)
      : this.items().map(patchItem);
    if (!changed) {
      return;
    }
    this.slotSections.set(nextSlotSections);
    this.items.set(nextItems);
    this.syncSubEventSmartListCaches(nextSlotSections);
    this.activityStore.emitActivityEventRuntimeSync({
      eventId: `${this.event()?.id ?? ''}`.trim(),
      subEventId: changedSubEventId,
      activityDelta,
      source: 'members'
    });
    this.cdr.markForCheck();
  }

  private applyResourceMemberDeltaSync(sync: ActivityResourceMemberDeltaSyncState): void {
    const ownerId = `${sync.ownerId ?? ''}`.trim();
    const subEventId = `${sync.subEventId ?? ''}`.trim();
    const acceptedMemberDelta = Math.trunc(Number(sync.acceptedMemberDelta) || 0);
    const pendingMemberDelta = Math.trunc(Number(sync.pendingMemberDelta) || 0);
    const capacityMinDelta = Math.trunc(Number(sync.capacityMinDelta) || 0);
    const capacityMaxDelta = Math.trunc(Number(sync.capacityMaxDelta) || 0);
    if (
      !ownerId
      || !subEventId
      || (
        acceptedMemberDelta === 0
        && pendingMemberDelta === 0
        && capacityMinDelta === 0
        && capacityMaxDelta === 0
      )
    ) {
      return;
    }

    let changed = false;
    const patchItem = (item: SubEventDTO): SubEventDTO => {
      if (changed || this.subEventOwnerId(item) !== ownerId || `${item.id ?? ''}`.trim() !== subEventId) {
        return item;
      }
      changed = true;
      switch (sync.resourceType) {
        case AppConstants.ASSET_TYPE_TRANSPORT:
          return {
            ...item,
            carsAccepted: Math.max(0, Math.trunc(Number(item.carsAccepted) || 0) + acceptedMemberDelta),
            carsPending: Math.max(0, Math.trunc(Number(item.carsPending) || 0) + pendingMemberDelta),
            carsCapacityMin: Math.max(0, Math.trunc(Number(item.carsCapacityMin) || 0) + capacityMinDelta),
            carsCapacityMax: Math.max(0, Math.trunc(Number(item.carsCapacityMax) || 0) + capacityMaxDelta)
          };
        case AppConstants.ASSET_TYPE_ACCOMMODATION:
          return {
            ...item,
            accommodationAccepted: Math.max(0, Math.trunc(Number(item.accommodationAccepted) || 0) + acceptedMemberDelta),
            accommodationPending: Math.max(0, Math.trunc(Number(item.accommodationPending) || 0) + pendingMemberDelta),
            accommodationCapacityMin: Math.max(0, Math.trunc(Number(item.accommodationCapacityMin) || 0) + capacityMinDelta),
            accommodationCapacityMax: Math.max(0, Math.trunc(Number(item.accommodationCapacityMax) || 0) + capacityMaxDelta)
          };
        case AppConstants.ASSET_TYPE_SUPPLIES:
          return {
            ...item,
            suppliesAccepted: Math.max(0, Math.trunc(Number(item.suppliesAccepted) || 0) + acceptedMemberDelta),
            suppliesPending: Math.max(0, Math.trunc(Number(item.suppliesPending) || 0) + pendingMemberDelta),
            suppliesCapacityMin: Math.max(0, Math.trunc(Number(item.suppliesCapacityMin) || 0) + capacityMinDelta),
            suppliesCapacityMax: Math.max(0, Math.trunc(Number(item.suppliesCapacityMax) || 0) + capacityMaxDelta)
          };
      }
      return item;
    };

    const nextSlotSections = this.slotSections().map(section => {
      const nextItems = section.items.map(patchItem);
      return nextItems.some((item, index) => item !== section.items[index])
        ? {
            ...section,
            items: nextItems,
            slot: {
              ...section.slot,
              subEventItems: nextItems
            }
          }
        : section;
    });
    const nextItems = nextSlotSections.length > 0
      ? nextSlotSections.flatMap(section => section.items)
      : this.items().map(patchItem);
    if (!changed) {
      return;
    }
    this.slotSections.set(nextSlotSections);
    this.items.set(nextItems);
    this.syncSubEventSmartListCaches(nextSlotSections);
    this.activityStore.emitActivityEventRuntimeSync({
      eventId: `${this.event()?.id ?? ''}`.trim(),
      subEventId,
      activityDelta: pendingMemberDelta,
      source: 'resources'
    });
    this.cdr.markForCheck();
  }

  private runtimeBadgeCount(item: SubEventDTO): number {
    return EventSubeventRuntimeMenuConverter.runtimeBadgeCount(item, {
      event: this.event(),
      mode: this.event()?.mode
    });
  }

  private subEventIndex(item: SubEventDTO): number {
    const siblings = this.subEventSiblings(item);
    const index = siblings.findIndex(candidate => candidate === item);
    return index >= 0 ? index : 0;
  }

  private subEventSiblings(item: SubEventDTO): readonly SubEventDTO[] {
    const position = this.slotIndex().get(item);
    if (position) return position.siblings;
    const sourceId = this.subEventOwnerId(item);
    return this.byStartTime(this.items().filter(candidate => this.subEventOwnerId(candidate) === sourceId));
  }

  private canManageRuntimeActions(): boolean {
    if (this.eventSubeventsStore.eventSubeventsListPopup()?.canEdit === true) {
      return true;
    }
    const event = this.event();
    const activeUserId = this.activeUserId();
    if (!event || !activeUserId) {
      return false;
    }
    const creatorId = `${event.creatorUserId ?? event.userId ?? ''}`.trim();
    const ownerId = `${event.userId ?? ''}`.trim();
    const adminIds = Array.isArray(event.adminIds) ? event.adminIds.map(id => `${id}`.trim()) : [];
    return activeUserId === creatorId || activeUserId === ownerId || adminIds.includes(activeUserId);
  }

  private activeUserId(): string {
    return this.userProfileStore.activeUserProfile()?.id?.trim() || this.userProfileStore.activeUserId().trim() || this.userProfileStore.getActiveUserId().trim();
  }

  protected trackBySubEventItem(index: number, item: SubEventDTO): string {
    return this.subEventItemKey(item, index);
  }

  private slotSectionLoadPage(section: EventSubeventsSlotModel): SmartListLoadPage<SubEventDTO, EventSubeventsListFilters> {
    const sectionId = section.id;
    const existing = this.slotSectionLoaders.get(sectionId);
    if (existing) {
      return existing;
    }
    const loader: SmartListLoadPage<SubEventDTO, EventSubeventsListFilters> = query =>
      of(this.slotSectionPageResult(sectionId, query));
    this.slotSectionLoaders.set(sectionId, loader);
    return loader;
  }

  private readonly stagesConfig: SmartListConfig<SubEventDTO, EventSubeventsListFilters> = {
    ...this.flatSubEventsSmartListConfig,
    showStickyHeader: true,
    groupBy: item => this.slotHeaderLabel(item)
  };

  protected readonly sectionView = (section: EventSubeventsSlotModel) => ({
    loadPage: this.slotSectionLoadPage(section),
    config: section.isSlot ? this.baseSlotSectionSmartListConfig
      : section.slot.currentStage ? this.stagesConfig : this.flatSubEventsSmartListConfig,
    toneClass: {
      [`event-subevents-slot-section--${section.tone}`]: true,
      'event-subevents-slot-section--flat': !section.isSlot
    }
  });

  private async loadSubEventsPageResult(
    query: ListQuery<EventSubeventsListFilters>
  ): Promise<PageResult<EventSubeventsSlotModel>> {
    const eventId = this.eventSubeventsStore.eventSubeventsListPopup()?.eventId.trim() ?? '';
    if (!eventId) {
      return { items: [], total: 0, nextCursor: null };
    }
    await this.ensureSubEventsLoaded(eventId, query);
    if (query.view === 'week' || query.view === 'month') {
      return {items: this.slotSections(), total: this.slotSections().length, nextCursor: null};
    }
    if (this.loadedPageTotal !== null) {
      return {
        items: this.slotSections(),
        total: this.loadedPageTotal,
        nextCursor: this.loadedPageNextCursor
      };
    }
    const sorted = this.slotSections();
    const page = Math.max(0, Math.trunc(Number(query.page) || 0));
    const pageSize = Math.max(1, Math.trunc(Number(query.pageSize) || 12));
    const start = page * pageSize;
    return {
      items: sorted.slice(start, start + pageSize),
      total: sorted.length,
      nextCursor: start + pageSize < sorted.length ? `${page + 1}` : null
    };
  }

  private async ensureSubEventsLoaded(
    eventId: string,
    query: ListQuery<EventSubeventsListFilters>
  ): Promise<void> {
    const queryKey = this.subEventsLoadQueryKey(eventId, query);
    if (this.loadedEventId === eventId && this.loadedQueryKey === queryKey) {
      return;
    }
    if (this.loadingEventId === eventId && this.loadingQueryKey === queryKey && this.loadingPromise) {
      return this.loadingPromise;
    }
    const userId = this.userProfileStore.activeUserProfile()?.id?.trim() ?? '';
    if (!userId) {
      this.event.set(null);
      this.items.set([]);
      this.slotSections.set([]);
      this.loadedPageTotal = null;
      this.loadedPageNextCursor = null;
      this.loadedEventId = eventId;
      this.loadedQueryKey = queryKey;
      return;
    }
    this.loadingEventId = eventId;
    this.loadingQueryKey = queryKey;
    this.isLoading = true;
    this.cdr.markForCheck();
    this.loadingPromise = (async () => {
      const result = await this.eventsService.loadSubEventsById(userId, eventId, this.subEventsLoadQuery(eventId, query));
      if (this.eventSubeventsStore.eventSubeventsListPopup()?.eventId !== eventId) {
        return;
      }
      this.applyLoadedSubEventsSlots(eventId, result, query);
    })().finally(() => {
      if (this.loadingEventId === eventId && this.loadingQueryKey === queryKey) {
        this.loadingEventId = '';
        this.loadingQueryKey = '';
        this.loadingPromise = null;
        this.isLoading = false;
        this.cdr.markForCheck();
      }
    });
    return this.loadingPromise;
  }

  private applyLoadedSubEventsSlots(
    eventId: string,
    result: ActivityEventSubEventsResultDTO | null,
    query: ListQuery<EventSubeventsListFilters>
  ): void {
    const requestEvent = this.parentContextFromRequest(eventId);
    const event = {
      ...requestEvent,
      canAccessResources: result?.canAccessResources === true,
      mode: result?.mode ?? null
    };
    const slots = result?.slots ?? [];
    this.event.set(event);
    this.mingleStore.observeRuntimeEvent(event.mode === 'Mingle' ? eventId : null);
    const sections = EventSubeventsSlotConverter.convertList(slots, {
      event,
      order: this.order()
    });
    for (const cell of result?.calendarCells ?? []) {
      const section = EventSubeventsSlotConverter.convert({id: `calendar:${cell.startAt}`, parentEventId: eventId,
        startAt: cell.startAt, endAt: cell.endAt, subEventItems: []}, 0, {event});
      sections.push({...section, calendarCount: cell.count});
    }
    this.slotSections.set(sections);
    this.items.set(sections.flatMap(section => section.items));
    this.loadedPageTotal = Number.isFinite(result?.total)
      ? Math.max(0, Math.trunc(Number(result?.total)))
      : null;
    this.loadedPageNextCursor = typeof result?.nextCursor === 'string' && result.nextCursor.trim().length > 0
      ? result.nextCursor
      : null;
    this.loadedEventId = eventId;
    this.loadedQueryKey = this.subEventsLoadQueryKey(eventId, query);
    const activeDraft = this.activeDefinitionDraftUpdate;
    if (activeDraft?.eventId === eventId) {
      this.applySubEventDefinitionsDraftPreview(activeDraft);
    }
    this.cdr.markForCheck();
  }

  private parentContextFromRequest(eventId: string): EventSubeventsParentContext {
    const request = this.eventSubeventsStore.eventSubeventsListPopup();
    return {
      id: eventId,
      title: request?.title ?? null,
      timeframe: request?.timeframe ?? null,
      startAtIso: request?.startAtIso ?? null,
      endAtIso: request?.endAtIso ?? null,
      mode: request?.mode ?? null,
      acceptedMembers: request?.acceptedMembers ?? 0,
      pendingMembers: request?.pendingMembers ?? 0,
      capacityTotal: request?.capacityTotal ?? 0,
      creatorUserId: request?.resourceOwnerUserId ?? null
    };
  }

  private slotSectionPageResult(
    sectionId: string,
    query: ListQuery<EventSubeventsListFilters>
  ): PageResult<SubEventDTO> {
    const section = this.slotSections().find(candidate => candidate.id === sectionId) ?? null;
    const items = section?.items ?? [];
    const page = Math.max(0, Math.trunc(Number(query.page) || 0));
    const pageSize = Math.max(1, Math.trunc(Number(query.pageSize) || 120));
    const start = page * pageSize;
    return {
      items: items.slice(start, start + pageSize),
      total: items.length,
      nextCursor: start + pageSize < items.length ? `${page + 1}` : null
    };
  }

  // The card, menu and sticky header share the same position for a given DTO.
  private readonly slotIndex = computed(() => {
    const positions = new Map<SubEventDTO, {
      section: EventSubeventsSlotModel;
      index: number;
      header: string;
      siblings: SubEventDTO[];
    }>();
    for (const section of this.slotSections()) {
      const header = EventSubeventsSlotConverter.headerLabel(section);
      const siblings = this.byStartTime(section.items);
      section.items.forEach((item, index) => {
        if (!positions.has(item)) positions.set(item, { section, index, header, siblings });
      });
    }
    return positions;
  });

  private byStartTime(items: readonly SubEventDTO[]): SubEventDTO[] {
    return [...items].sort((left, right) => this.dateMs(left.startAt) - this.dateMs(right.startAt));
  }

  private subEventSequence(item: SubEventDTO): { number: number; total: number } {
    const position = this.slotIndex().get(item);
    const index = position?.index ?? this.items().indexOf(item);
    return { number: Math.max(0, index) + 1, total: Math.max(position?.section.items.length ?? this.items().length, 1) };
  }

  private slotSectionForItem(item: SubEventDTO): EventSubeventsSlotModel | null {
    return this.slotIndex().get(item)?.section ?? null;
  }

  private subEventItemKey(item: SubEventDTO, fallbackIndex = 0): string {
    const position = this.slotIndex().get(item);
    return position
      ? EventSubeventsSlotConverter.itemKey(position.section, item, position.index)
      : `${item.id ?? ''}`.trim() || `subevent-${fallbackIndex + 1}`;
  }

  private slotHeaderLabel(item: SubEventDTO): string {
    return this.slotIndex().get(item)?.header ?? 'Sub events';
  }

  private syncMobileViewFromViewport(): void {
    const next = isMobileViewport();
    if (next === this.isMobileView()) {
      return;
    }
    this.isMobileView.set(next);
    this.cdr.markForCheck();
  }

  private groupLabel(value: string | null | undefined, view: EventSubeventsListView): string {
    const date = UiDateUtils.parseDate(value);
    if (!date) {
      return 'Date unavailable';
    }
    if (view === 'month') {
      return date.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    }
    if (view === 'week') {
      const start = UiDateUtils.startOfWeekMonday(date);
      const end = new Date(start);
      end.setDate(start.getDate() + 6);
      return `${UiDateUtils.shortMonthDayLabel(start)} - ${end.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`;
    }
    return UiDateUtils.smartListDayLabel(date);
  }

  private dateMs(value: string | null | undefined): number {
    return UiDateUtils.parseDate(value)?.getTime() ?? Number.POSITIVE_INFINITY;
  }

  private slotSectionCalendarRange(section: EventSubeventsSlotModel) {
    const start = UiDateUtils.parseDate(section.startAt);
    const end = UiDateUtils.parseDate(section.endAt) ?? start;
    if (!start || !end) {
      return null;
    }
    return {
      start,
      end: end.getTime() > start.getTime() ? new Date(end.getTime() - 1) : start
    };
  }

  private calendarInitialAnchor(): string | Date | null {
    const event = this.event();
    if (!event) {
      return null;
    }
    const today = UiDateUtils.dateOnly(new Date());
    const start = UiDateUtils.parseDate(event.startAtIso);
    const end = UiDateUtils.parseDate(event.endAtIso);
    if (this.order() === 'past') {
      if (end && end.getTime() < today.getTime()) {
        return end;
      }
      return start && start.getTime() > today.getTime() ? start : today;
    }
    if (start && start.getTime() > today.getTime()) {
      return start;
    }
    return end && end.getTime() < today.getTime() ? end : today;
  }

  private subEventsLoadQueryKey(eventId: string, query: ListQuery<EventSubeventsListFilters>): string {
    const loadQuery = this.subEventsLoadQuery(eventId, query);
    return [
      loadQuery.eventId,
      loadQuery.order ?? '',
      loadQuery.view ?? '',
      loadQuery.anchorDate ?? '',
      loadQuery.rangeStart ?? '',
      loadQuery.rangeEnd ?? '',
      loadQuery.participantOnly === true ? 'participantOnly' : 'allParts',
      loadQuery.page ?? 0,
      loadQuery.pageSize ?? 12,
      loadQuery.cursor ?? ''
    ].join('|');
  }

  private subEventsLoadQuery(
    eventId: string,
    query: ListQuery<EventSubeventsListFilters>
  ): ActivityEventSubEventsQueryDTO {
    return {
      userId: this.userProfileStore.activeUserProfile()?.id?.trim() ?? '',
      eventId,
      order: this.order(),
      view: (query.view as EventSubeventsListView | undefined) ?? this.view,
      anchorDate: query.anchorDate ?? null,
      rangeStart: (query.view ?? this.view) === 'day' ? this.eventSubeventsStore.calendarSelection().dateRange?.startAt ?? null : query.rangeStart ?? null,
      rangeEnd: (query.view ?? this.view) === 'day' ? this.eventSubeventsStore.calendarSelection().dateRange?.endAt ?? null : query.rangeEnd ?? null,
      calendarCellLimit: query.view === 'month' ? 5 : query.view === 'week' ? 1 : null,
      calendarTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      participantOnly: this.participantOnly(),
      page: query.page,
      pageSize: query.pageSize,
      cursor: query.cursor ?? null
    };
  }

  private invalidateLoadedRuntime(): void {
    this.loadedEventId = '';
    this.loadedQueryKey = '';
    this.loadingEventId = '';
    this.loadingQueryKey = '';
    this.loadingPromise = null;
    this.loadedPageTotal = null;
    this.loadedPageNextCursor = null;
    this.bumpQuery();
    this.cdr.markForCheck();
  }

  private reloadSavedSubEventsFromServer(): void {
    this.loadedEventId = '';
    this.loadedQueryKey = '';
    this.loadingEventId = '';
    this.loadingQueryKey = '';
    this.loadingPromise = null;
    this.loadedPageTotal = null;
    this.loadedPageNextCursor = null;
    if (this.subeventsSmartList) {
      this.subeventsSmartList.reload();
    } else {
      this.bumpQuery();
    }
    this.cdr.markForCheck();
  }

  private bumpQuery(): void {
    this.revision += 1;
    const revisionFilter = { revision: this.revision };
    this.query = {
      ...this.query,
      view: untracked(() => this.view),
      direction: this.order() === 'past' ? 'desc' : 'asc',
      filters: revisionFilter
    };
    this.slotSectionQuery = {
      filters: revisionFilter
    };
  }
}
