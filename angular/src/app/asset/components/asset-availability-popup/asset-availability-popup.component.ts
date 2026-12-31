import { patchVisibleRowByKey } from '../../../shared/ui/smart-list-row';
import { RowViewPipe } from '../../../shared/ui/converters/row-view.pipe';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { ActivityUtils } from '../../../shared/core/base/activity-utils';
import {
  UiDateUtils,
  PopupComponent,
  SingleRowComponent,
  SmartListComponent,
  type AppMenuItem,
  type AppMenuItemSelectEvent,
  type AppMenuPalette,
  type AppMenuTrigger,
  type DateInputModel,
  type DateInputRangeValue,
  type DateInputValue,
  type ListQuery,
  type PageResult,
  type PopupControl,
  type PopupDateInputChangeEvent,
  type PopupMenuSelectEvent,
  type PopupModel,
  type SingleRowData,
  type SmartListCalendarCounter,
  type SmartListCalendarDateRange,
  type SmartListCalendarDay,
  type SmartListConfig,
  type SmartListItemSelectEvent,
  type SmartListLoadContext,
  type SmartListLoadPage,
  DialogStore
} from '@fssrepository/myscoutee-components';

import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ViewChild,
  computed,
  effect,
  inject,
  signal,
  untracked
} from '@angular/core';
import { from, map } from 'rxjs';

import { APP_STATIC_DATA } from '../../../shared/core/common/app-static-data';
import { AssetCardBuilder } from '../../../shared/core/base/builders';
import {
  ActivityResourceBuilder,
  AssetsService,
  I18nService
} from '../../../shared/core';
import * as AppConstants from '../../../shared/core/common/workspace-constants';
import type * as AppDTOs from '../../../shared/core/contracts';

import {
  AssetAvailabilitySingleRowConverter
} from '../../../shared/ui/converters';
import {
  AssetAvailabilityPopupStore,
  type AssetAvailabilityHeaderState,
  type AssetAvailabilityPopupRequest
} from '../../../shared/ui/context/stores/asset/asset-availability-popup.store';

import {
  AssetStore
} from '../../../shared/ui/context/stores/asset/asset.store';
import { ActivityStore } from '../../../shared/ui/context/stores/activity/activity.store';
import { cloneAssetCounters } from '../../../shared/ui/context/stores/app/workspace-profile.utils';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';
import {
  SubEventResourcePopupStore,
  type SubEventResourceMetricsUpdate
} from '../../../shared/ui/context/stores/event/sub-event-resource-popup.store';

type AssetAvailabilityListItem = AppDTOs.AssetOccupancyStatDTO | AppDTOs.AssetOccupancyRowDTO;

interface AssetAvailabilityListFilters {
  revision: number;
  filter: AppDTOs.AssetAvailabilityFilter;
  order?: AppDTOs.AssetAvailabilityOrder;
  dateIso?: string | null;
  rangeStart?: string | null;
  rangeEnd?: string | null;
}

type AssetAvailabilityPopupMenuContext =
  | { menu: 'order'; order: AppDTOs.AssetAvailabilityOrder }
  | { menu: 'view'; view: AppDTOs.AssetAvailabilityView }
  | { menu: 'filter'; target: 'availability' | 'day-list'; filter: AppDTOs.AssetAvailabilityFilter };

interface AssetAvailabilityScopedOverride<T> {
  requestIdentity: string;
  value: T;
}

@Component({
  selector: 'app-asset-availability-popup',
  standalone: true,
  imports: [
    RowViewPipe,
    CommonModule,
    PopupComponent,

    SmartListComponent,
    SingleRowComponent
  ],
  templateUrl: './asset-availability-popup.component.html',
  styleUrl: './asset-availability-popup.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class AssetAvailabilityPopupComponent {
  private loadOccupancyPage(request: ReturnType<AssetAvailabilityPopupStore['availabilityPopup']>, query: ListQuery<AssetAvailabilityListFilters>, context?: SmartListLoadContext) {
    if (!request) {
        return from([this.emptyPage<AppDTOs.AssetOccupancyRowDTO>()]);
      }
    return from(this.assetsService.loadOccupancyByAssetId({
        userId: request.ownerUserId,
        assetId: request.assetId,
        dateIso: query.filters?.dateIso ?? request.initialDateIso ?? undefined,
        rangeStart: query.rangeStart ?? query.filters?.rangeStart ?? request.rangeStart ?? undefined,
        rangeEnd: query.rangeEnd ?? query.filters?.rangeEnd ?? request.rangeEnd ?? undefined,
        filter: query.filters?.filter ?? request.filter,
        order: query.filters?.order ?? this.orderFromDirection(query.direction),
        page: query.page,
        pageSize: query.pageSize,
        cursor: query.cursor ?? null
      }, { signal: context?.signal })).pipe(map(result => ({
          items: result.items,
          total: result.total,
          nextCursor: result.nextCursor ?? null
        })));
  }

  protected readonly availabilityPopupZIndex = 12100;
  protected readonly dayListPopupZIndex = 12200;
  private readonly assetsService = inject(AssetsService);
  private readonly i18n = inject(I18nService);
  private readonly assetStore = inject(AssetStore);
  private readonly activityStore = inject(ActivityStore);
  private readonly userProfileStore = inject(WorkspaceUserProfileStore);
  private readonly dialogStore = inject(DialogStore);
  protected readonly resourcePopupStore = inject(SubEventResourcePopupStore);
  protected readonly availabilityPopupStore = inject(AssetAvailabilityPopupStore);
  private readonly cdr = inject(ChangeDetectorRef);

  private readonly availabilityRevision = signal(0);
  private readonly dayListRevision = signal(0);
  private readonly availabilityViewOverride = signal<AssetAvailabilityScopedOverride<AppDTOs.AssetAvailabilityView> | null>(null);
  private readonly availabilityOrderOverride = signal<AssetAvailabilityScopedOverride<AppDTOs.AssetAvailabilityOrder> | null>(null);
  private readonly availabilityFilterOverride = signal<AssetAvailabilityScopedOverride<AppDTOs.AssetAvailabilityFilter> | null>(null);
  private readonly dayListFilterOverride = signal<AssetAvailabilityScopedOverride<AppDTOs.AssetAvailabilityFilter> | null>(null);
  @ViewChild('availabilitySmartList') private availabilitySmartList?: SmartListComponent<AssetAvailabilityListItem, AssetAvailabilityListFilters>;
  @ViewChild('dayListSmartList') private dayListSmartList?: SmartListComponent<AppDTOs.AssetOccupancyRowDTO, AssetAvailabilityListFilters>;

  protected readonly availabilityView = computed<AppDTOs.AssetAvailabilityView>(() => {
    const request = this.availabilityPopupStore.availabilityPopup();
    return this.scopedOverrideValue(
      this.availabilityViewOverride(),
      this.requestIdentity(request),
      request?.view ?? 'day'
    );
  });
  protected readonly availabilityOrder = computed<AppDTOs.AssetAvailabilityOrder>(() => {
    const request = this.availabilityPopupStore.availabilityPopup();
    return this.scopedOverrideValue(
      this.availabilityOrderOverride(),
      this.requestIdentity(request),
      'later'
    );
  });
  protected readonly availabilityFilter = computed<AppDTOs.AssetAvailabilityFilter>(() => {
    const request = this.availabilityPopupStore.availabilityPopup();
    return this.scopedOverrideValue(
      this.availabilityFilterOverride(),
      this.requestIdentity(request),
      request?.filter ?? 'all'
    );
  });
  protected readonly dayListFilter = computed<AppDTOs.AssetAvailabilityFilter>(() => {
    const request = this.availabilityPopupStore.dayListPopup();
    return this.scopedOverrideValue(
      this.dayListFilterOverride(),
      this.requestIdentity(request),
      request?.filter ?? 'all'
    );
  });
  protected readonly availabilityQuery = computed<Partial<ListQuery<AssetAvailabilityListFilters>>>(() => {
    const request = this.availabilityPopupStore.availabilityPopup();
    const view = this.availabilityView();
    return this.buildQuery(
      view,
      this.availabilityFilter(),
      request?.initialDateIso ?? null,
      request?.rangeStart ?? null,
      request?.rangeEnd ?? null,
      this.availabilityRevision(),
      this.isCalendarAvailabilityView(view) ? null : this.availabilityOrder()
    );
  });
  protected readonly dayListQuery = computed<Partial<ListQuery<AssetAvailabilityListFilters>>>(() => {
    const request = this.availabilityPopupStore.dayListPopup();
    return this.buildQuery(
      'day',
      this.dayListFilter(),
      request?.initialDateIso ?? null,
      request?.rangeStart ?? null,
      request?.rangeEnd ?? null,
      this.dayListRevision(),
      this.availabilityOrder()
    );
  });
  protected readonly availabilityHeader = computed<AssetAvailabilityHeaderState | null>(
    () => this.availabilityPopupStore.availabilityHeader()
  );
  protected readonly dayListHeader = computed<AssetAvailabilityHeaderState | null>(
    () => this.availabilityPopupStore.dayListHeader() ?? this.availabilityPopupStore.availabilityHeader()
  );
  private readonly dayListDateRangeInputModel: DateInputModel = {
    mode: 'range',
    precision: 'date',
    valueFormat: 'iso-date',
    range: {
      layout: 'compact',
      start: {
        placeholder: 'start.date'
      },
      end: {
        placeholder: 'end.date'
      }
    }
  };
  private readonly dayListDateRangeInputValue = computed<DateInputRangeValue>(() => {
    const request = this.availabilityPopupStore.dayListPopup();
    const fallback = this.dateInputDateKey(request?.initialDateIso) ?? UiDateUtils.toIsoDate(new Date());
    const startAt = this.dateInputDateKey(request?.rangeStart) ?? fallback;
    const endAt = this.dateInputDateKey(request?.rangeEnd) ?? startAt;
    return {
      startAt,
      endAt,
      precision: 'date'
    };
  });
  protected readonly resourcePopupOutletInputs = computed(() => ({
    parentZIndex: this.resourcePopupParentZIndex()
  }));
  protected readonly assetExplorePopupOutletInputs = computed(() => ({
    parentZIndex: this.resourcePopupParentZIndex()
  }));
  protected readonly rowBusyKey = signal('');

  constructor() {
    const guide = inject(ExplanationGuideService);
    effect(onCleanup => {
      if (!this.isAnyAvailabilityPopupOpen()) return;
      onCleanup(untracked(() => guide.registerContext('assets.availability')));
    });
    effect(() => {
      if (!this.shouldHostResourcePopup()) {
        return;
      }
      void untracked(() => this.resourcePopupStore.ensureEventResourcePopupLoaded());
    });

    effect(() => {
      if (!this.shouldHostResourcePopup() || !this.resourcePopupStore.assetExplorePopupRef()) {
        return;
      }
      void untracked(() => this.resourcePopupStore.ensureEventResourceAssetExploreLoaded());
    });

    effect(() => {
      if (!this.shouldHostSupplyContributionsPopup()) {
        return;
      }
      void untracked(() => this.resourcePopupStore.ensureEventSupplyContributionsPopupLoaded());
    });

    effect(() => {
      const update = this.resourcePopupStore.subEventResourceMetricsUpdate();
      if (!update || !this.isAnyAvailabilityPopupOpen()) {
        return;
      }
      this.applyResourceAssignmentQuantityUpdate(update);
    });
  }

  protected readonly availabilitySmartListConfig: SmartListConfig<AssetAvailabilityListItem, AssetAvailabilityListFilters> = {
    pageSize: { list: 20, week: 14, month: 42 },
    initialPageSize: 40,
    defaultView: 'day',
    calendarVariant: query => query.view === 'week' || query.view === 'month' ? 'counter' : 'default',
    calendar: {
      counterGranularity: 'day',
      initialAnchor: query => query.filters?.dateIso ?? null,
      resolveDateRange: item => this.availabilityDateRange(item),
      dayCounter: day => this.availabilityDayCounter(day),
      badgeColors: {
        palette: {empty: {badgeTone: 'inactive'}, occupied: {badgeTone: 'stage-scheduled'},
          full: {badgeTone: 'full'}, over: {badgeTone: 'danger'}},
        resolveKey: () => null
      }
    },
    emptyLabel: 'asset.requests.empty.availability.label',
    emptyDescription: query => this.assetAvailabilityEmptyDescription(query),
    headerProgress: {
      enabled: true,
      state: 'active'
    },
    listLayout: 'card-grid',
    desktopColumns: 1,
    snapMode: 'mandatory',
    showStickyHeader: true,
    groupBy: (item, query) => this.groupLabelForItem(item, query.view as AppDTOs.AssetAvailabilityView),
    trackBy: (_index, item) => this.availabilityItemKey(item)
  };

  protected readonly dayListSmartListConfig: SmartListConfig<AppDTOs.AssetOccupancyRowDTO, AssetAvailabilityListFilters> = {
    pageSize: 20,
    defaultView: 'day',
    emptyLabel: 'asset.requests.empty.day.label',
    emptyDescription: query => this.assetAvailabilityEmptyDescription(query),
    headerProgress: {
      enabled: true,
      state: 'active'
    },
    listLayout: 'card-grid',
    desktopColumns: 1,
    snapMode: 'proximity',
    showStickyHeader: false,
    showGroupMarker: () => false,
    groupBy: item => this.groupLabelForDate(item.dateIso, 'day'),
    trackBy: (_index, item) => this.availabilityItemKey(item)
  };

  protected readonly isAvailabilityOpen = computed<boolean>(() => this.availabilityPopupStore.availabilityPopup() !== null);

  protected readonly isDayListOpen = computed<boolean>(() => this.availabilityPopupStore.dayListPopup() !== null);

  protected readonly shouldHostResourcePopup = computed<boolean>(() => {
    return this.isAnyAvailabilityPopupOpen()
      && (this.resourcePopupStore.subEventResourcePopupRequest() !== null
        || this.resourcePopupStore.popupContextRef()?.origin === 'subEventResource');
  });

  protected readonly shouldHostSupplyContributionsPopup = computed<boolean>(() => {
    return this.shouldHostResourcePopup()
      && !this.resourcePopupStore.assetExploreOnlyRef()
      && this.resourcePopupStore.supplyPopupRef() !== null;
  });

  private isAnyAvailabilityPopupOpen(): boolean {
    return this.isAvailabilityOpen() || this.isDayListOpen();
  }

  private resourcePopupParentZIndex(): number {
    return Math.max(this.availabilityPopupZIndex, this.dayListPopupZIndex);
  }

  protected readonly availabilityPopupModel = computed<PopupModel<AssetAvailabilityPopupMenuContext>>(() => {
    const header = this.availabilityHeader();
    return {
      title: header?.title ?? 'Asset availability',
      subtitle: this.availabilitySubtitle(),
      secondarySubtitle: null,
      size: 'wide',
      height: 'full',
      bodyLayout: 'fill',
      closeAriaLabel: 'asset.availability.close.aria',
      headerControls: this.availabilityHeaderControls(),
      toolbarControls: this.availabilityToolbarControls(),
      onClose: () => this.availabilityPopupStore.closeAvailabilityPopup(),
      onMenuSelect: event => this.onPopupMenuSelect(event)
    };
  });

  protected readonly dayListPopupModel = computed<PopupModel<AssetAvailabilityPopupMenuContext>>(() => {
    const header = this.dayListHeader();
    return {
      title: header?.title ?? 'Availability items',
      subtitle: header?.subtitle ?? null,
      size: 'wide',
      height: 'full',
      bodyLayout: 'fill',
      backdropTone: 'dim',
      closeAriaLabel: 'asset.availability.day.close.aria',
      toolbarControls: this.dayListToolbarControls(),
      onClose: () => this.availabilityPopupStore.closeDayListPopup(),
      onMenuSelect: event => this.onPopupMenuSelect(event),
      onDateInputChange: event => this.onPopupDateInputChange(event)
    };
  });

  protected readonly availabilitySmartListLoadPage: SmartListLoadPage<AssetAvailabilityListItem, AssetAvailabilityListFilters> =
    (query, context): ReturnType<SmartListLoadPage<AssetAvailabilityListItem, AssetAvailabilityListFilters>> => {
      if (query.view === 'week' || query.view === 'month') {
        return this.loadStatsPage(query, context);
      }
      return this.loadRowsPage(query, context);
    };

  private readonly loadStatsPage = (
    query: ListQuery<AssetAvailabilityListFilters>,
    context?: SmartListLoadContext
  ): ReturnType<SmartListLoadPage<AssetAvailabilityListItem, AssetAvailabilityListFilters>> => {
      const request = this.availabilityPopupStore.availabilityPopup();
      if (!request) {
        return from([this.emptyPage<AssetAvailabilityListItem>()]);
      }
      return from(this.assetsService.loadStatByAssetId({
        userId: request.ownerUserId,
        assetId: request.assetId,
        rangeStart: query.rangeStart ?? query.filters?.dateIso ?? undefined,
        rangeEnd: query.rangeEnd ?? query.filters?.dateIso ?? undefined,
        filter: query.filters?.filter ?? request.filter,
        order: undefined,
        page: query.page,
        pageSize: query.pageSize,
        cursor: query.cursor ?? null
      }, { signal: context?.signal })).pipe(map(result => ({
          items: result.items,
          total: result.total,
          nextCursor: result.nextCursor ?? null
        })));
    };

  private readonly loadRowsPage = (
    query: ListQuery<AssetAvailabilityListFilters>,
    context?: SmartListLoadContext
  ): ReturnType<SmartListLoadPage<AssetAvailabilityListItem, AssetAvailabilityListFilters>> => this.loadOccupancyPage(this.availabilityPopupStore.availabilityPopup(), query, context);

  protected readonly dayListSmartListLoadPage: SmartListLoadPage<AppDTOs.AssetOccupancyRowDTO, AssetAvailabilityListFilters> =
    (query, context): ReturnType<SmartListLoadPage<AppDTOs.AssetOccupancyRowDTO, AssetAvailabilityListFilters>> => this.loadOccupancyPage(this.availabilityPopupStore.dayListPopup(), query, context);

  protected isAvailabilityRow(item: AssetAvailabilityListItem): item is AppDTOs.AssetOccupancyRowDTO {
    return 'requestKind' in item;
  }

  protected readonly availabilityRow = (
    row: AppDTOs.AssetOccupancyRowDTO,
    groupLabel: string | null | undefined
  ): SingleRowData<AppDTOs.AssetOccupancyRowDTO> => {
    this.i18n.revision();
    const converted = AssetAvailabilitySingleRowConverter.convert(row, {
      groupLabel,
      translate: (key, fallback) => this.i18n.translate(key, fallback)
    });
    return {
      ...converted,
      menuActions: this.rowMenuActions(row)
    };
  };

  private applyResourceAssignmentQuantityUpdate(update: Pick<SubEventResourceMetricsUpdate, 'assignmentQuantityUpdates'>): void {
    const updates = update.assignmentQuantityUpdates ?? [];
    if (updates.length === 0) {
      return;
    }
    let patched = false;
    for (const item of updates) {
      const assetId = `${item.assetId ?? ''}`.trim();
      const subEventId = `${item.subEventId ?? ''}`.trim();
      const quantity = Math.max(1, Math.trunc(Number(item.quantity) || 1));
      if (!assetId || !subEventId) {
        continue;
      }
      const patchRow = (row: AppDTOs.AssetOccupancyRowDTO): AppDTOs.AssetOccupancyRowDTO => {
        const previousQuantity = Math.max(1, Math.trunc(Number(row.quantity) || 1));
        const previousCapacity = Math.max(0, Math.trunc(Number(row.capacity) || 0));
        const baseCapacity = Math.max(0, Math.trunc(previousCapacity / previousQuantity));
        const capacity = baseCapacity * quantity;
        const occupied = Math.max(0, Math.trunc(Number(row.occupied) || 0));
        return {
          ...row,
          quantity,
          capacity,
          occupied,
          remaining: Math.max(0, capacity - occupied)
        };
      };
      patched = this.patchOccupancyRows(this.assignmentKey(assetId, subEventId), patchRow) || patched;
    }
    if (this.isCalendarAvailabilityView(this.availabilityView())) {
      this.availabilityRevision.update(revision => revision + 1);
    }
    if (patched) {
      this.cdr.markForCheck();
    }
  }

  protected onRowMenuSelect(event: AppMenuItemSelectEvent): void {
    const card = (event.context as { card: SingleRowData<AppDTOs.AssetOccupancyRowDTO> } | undefined)?.card;
    const row = this.rowDetail(card?.eagerDetail);
    if (!row) return;
    const action = event.id;
    if (action === 'manage') {
      this.openAvailabilityResourceManager(row);
    } else if (action === 'accept' || action === 'remove' || action === 'makeManager' || action === 'revokeManager') {
      this.openAssetRequestActionConfirmation(row, action);
    }
  }

  private openAssetRequestActionConfirmation(
    row: AppDTOs.AssetOccupancyRowDTO,
    action: Extract<AppConstants.AssetRequestAction, 'accept' | 'remove' | 'makeManager' | 'revokeManager'>
  ): void {
    const accepting = action === 'accept';
    const promoting = action === 'makeManager';
    const revoking = action === 'revokeManager';
    const requester = `${row.title ?? ''}`.trim() || this.i18n.translate('member', 'Member');
    const asset = this.availabilityHeader()?.title
      || this.dayListHeader()?.title
      || this.i18n.translate('asset', 'Asset');
    const popup = this.availabilityPopupStore.availabilityPopup();
    this.dialogStore.open({
      title: this.i18n.translate(
        accepting
          ? 'asset.requests.confirm.accept.title'
          : promoting ? 'asset.requests.promote.question' : revoking ? 'asset.requests.revoke.question' : 'asset.requests.confirm.reject.title'
      ),
      message: promoting || revoking
        ? `${this.i18n.translate(promoting ? 'asset.requests.promote.to.manager' : 'Visszavonás')} — ${requester} · ${asset}`
        : this.i18n.translateParams(
            accepting ? 'asset.requests.confirm.accept.message' : 'asset.requests.confirm.reject.message',
            { requester, asset }
          ),
      cancelLabel: this.i18n.translate('cancel', 'Cancel'),
      confirmLabel: this.i18n.translate(promoting ? 'asset.requests.promote.to.manager' : revoking ? 'Visszavonás' : accepting ? 'accept' : 'reject'),
      busyConfirmLabel: this.i18n.translate(
        promoting ? 'asset.requests.promoting' : revoking ? 'Visszavonás...' : accepting ? 'accepting' : 'asset.requests.rejecting'
      ),
      confirmTone: accepting || promoting ? 'accent' : revoking ? 'warning' : 'danger',
      failureMessage: this.i18n.translate('asset.requests.confirm.failure'),
      onConfirm: async () => {
        if (popup !== this.availabilityPopupStore.availabilityPopup()) return;
        try {
          await this.executeRowAction(row, action);
        } catch {
          throw new Error(this.i18n.translate('asset.requests.confirm.failure'));
        }
      }
    });
  }

  private async executeRowAction(
    row: AppDTOs.AssetOccupancyRowDTO,
    action: Extract<AppConstants.AssetRequestAction, 'accept' | 'remove' | 'makeManager' | 'revokeManager'>
  ): Promise<void> {
    const popup = this.availabilityPopupStore.availabilityPopup();
    const busyKey = `${row.assetId}:${row.id}:${action}`;
    if (this.rowBusyKey().startsWith(`${row.assetId}:`)) return;
    this.rowBusyKey.set(busyKey);
    this.cdr.markForCheck();
    try {
      const resolvedPending = action === 'makeManager'
        ? await this.promoteAssetRequestToManager(row)
        : action === 'revokeManager'
          ? await this.revokeAssetRequestManager(row)
          : await this.applyAssetRequestAction(row, action);
      if (popup !== this.availabilityPopupStore.availabilityPopup()) return;
      if (resolvedPending) this.patchRequestCounterDelta(action === 'remove' ? 'remove' : 'accept');
      if (action === 'makeManager' || action === 'revokeManager') {
        this.patchVisibleManagerState(row, action === 'makeManager');
      } else {
        this.reloadLists();
      }
    } finally {
      if (this.rowBusyKey() === busyKey) {
        this.rowBusyKey.set('');
      }
      this.cdr.markForCheck();
    }
  }

  protected onCalendarItemSelect(event: SmartListItemSelectEvent<AssetAvailabilityListItem, AssetAvailabilityListFilters>): void {
    const request = this.availabilityPopupStore.availabilityPopup();
    const dateIso = this.dateInputDateKey(event.calendarDateIso ?? event.calendarDate)
      ?? this.dateInputDateKey(event.item.dateIso)
      ?? `${event.item.dateIso ?? ''}`.trim();
    if (!request || !dateIso) {
      return;
    }
    const rangeStart = this.dateInputDateKey(dateIso) ?? dateIso;
    const rangeEnd = rangeStart;
    this.availabilityPopupStore.openDayListPopup(
      {
        instanceId: `asset-availability-day:${request.assetId}:${rangeStart}:${rangeEnd}`,
        assetId: request.assetId,
        ownerUserId: request.ownerUserId,
        initialDateIso: rangeStart,
        rangeStart,
        rangeEnd,
        filter: this.availabilityFilter(),
        view: 'day',
        source: 'calendar-cell'
      },
      this.availabilityHeader()
    );
    void this.availabilityPopupStore.ensureAssetAvailabilityPopupLoaded();
  }

  protected onViewChange(view: string): void {
    if (view === 'day' || view === 'week' || view === 'month') {
      this.selectAvailabilityView(view);
    }
  }

  private onPopupDateInputChange(event: PopupDateInputChangeEvent<AssetAvailabilityPopupMenuContext>): void {
    if (event.control.id !== 'day-list-date-range') {
      return;
    }
    this.selectDayListRange(event.value);
  }

  private onPopupMenuSelect(event: PopupMenuSelectEvent<AssetAvailabilityPopupMenuContext>): void {
    const context = event.itemSelect.item?.context;
    if (!context) {
      return;
    }
    if (context.menu === 'order') {
      this.selectAvailabilityOrder(context.order);
      return;
    }
    if (context.menu === 'view') {
      this.selectAvailabilityView(context.view);
      return;
    }
    if (context.menu === 'filter') {
      if (context.target === 'day-list') {
        this.selectDayListFilter(context.filter);
        return;
      }
      this.selectAvailabilityFilter(context.filter);
    }
  }

  private selectAvailabilityView(view: AppDTOs.AssetAvailabilityView): void {
    if (this.availabilityView() === view) {
      return;
    }
    const request = this.availabilityPopupStore.availabilityPopup();
    this.availabilityViewOverride.set({
      requestIdentity: this.requestIdentity(request),
      value: view
    });
    this.availabilityRevision.update(revision => revision + 1);
  }

  private selectAvailabilityOrder(order: AppDTOs.AssetAvailabilityOrder): void {
    if (this.availabilityOrder() === order) {
      return;
    }
    const request = this.availabilityPopupStore.availabilityPopup();
    this.availabilityOrderOverride.set({
      requestIdentity: this.requestIdentity(request),
      value: order
    });
    this.availabilityRevision.update(revision => revision + 1);
    this.dayListRevision.update(revision => revision + 1);
  }

  private selectAvailabilityFilter(filter: AppDTOs.AssetAvailabilityFilter): void {
    if (this.availabilityFilter() === filter) {
      return;
    }
    const request = this.availabilityPopupStore.availabilityPopup();
    this.availabilityFilterOverride.set({
      requestIdentity: this.requestIdentity(request),
      value: filter
    });
    this.availabilityRevision.update(revision => revision + 1);
  }

  private selectDayListFilter(filter: AppDTOs.AssetAvailabilityFilter): void {
    if (this.dayListFilter() === filter) {
      return;
    }
    const request = this.availabilityPopupStore.dayListPopup();
    this.dayListFilterOverride.set({
      requestIdentity: this.requestIdentity(request),
      value: filter
    });
    this.dayListRevision.update(revision => revision + 1);
  }

  private selectDayListRange(value: DateInputValue): void {
    if (!this.isDateInputRangeValue(value)) {
      return;
    }
    const startAt = this.dateInputDateKey(value.startAt) ?? this.dateInputDateKey(value.endAt);
    const endAt = this.dateInputDateKey(value.endAt) ?? startAt;
    if (!startAt || !endAt) {
      return;
    }
    const request = this.availabilityPopupStore.dayListPopup();
    if (
      this.dateInputDateKey(request?.rangeStart) === startAt
      && this.dateInputDateKey(request?.rangeEnd) === endAt
    ) {
      return;
    }
    this.availabilityPopupStore.updateDayListRange(startAt, endAt, this.dayListFilter());
  }

  private availabilityHeaderControls(): PopupControl<AssetAvailabilityPopupMenuContext>[] {
    const controls: PopupControl<AssetAvailabilityPopupMenuContext>[] = [];
    if (this.availabilityView() === 'day') {
      controls.push({
        kind: 'menu',
        id: 'order',
        trigger: this.orderMenuTrigger(),
        items: this.orderMenuItems()
      });
    }
    controls.push({
      kind: 'menu',
      id: 'view',
      trigger: this.viewMenuTrigger(),
      items: this.viewMenuItems()
    });
    return controls;
  }

  private availabilityToolbarControls(): PopupControl<AssetAvailabilityPopupMenuContext>[] {
    return [{
      kind: 'menu',
      id: 'filter',
      align: 'end',
      trigger: this.filterMenuTrigger(this.availabilityFilter(), 'availability'),
      items: this.filterMenuItems('availability')
    }];
  }

  private dayListToolbarControls(): PopupControl<AssetAvailabilityPopupMenuContext>[] {
    return [
      {
        kind: 'date-input',
        id: 'day-list-date-range',
        model: this.dayListDateRangeInputModel,
        value: this.dayListDateRangeInputValue()
      },
      {
        kind: 'menu',
        id: 'day-list-filter',
        align: 'end',
        trigger: this.filterMenuTrigger(this.dayListFilter(), 'day-list'),
        items: this.filterMenuItems('day-list')
      }
    ];
  }

  private viewMenuTrigger(): AppMenuTrigger {
    const view = this.availabilityView();
    const option = APP_STATIC_DATA.activitiesViewOptions.find(item => item.key === view);
    return this.availabilitySelectTrigger({
      label: option?.label ?? 'View',
      icon: option?.icon ?? 'view_agenda',
      palette: this.viewPalette(view),
      ariaLabel: 'open.availability.view',
      collapsible: true
    });
  }

  private orderMenuTrigger(): AppMenuTrigger {
    const order = this.availabilityOrder();
    const option = this.orderMenuOptions().find(item => item.key === order) ?? this.orderMenuOptions()[0];
    return this.availabilitySelectTrigger({
      label: option.label,
      icon: option.icon,
      palette: this.orderPalette(order),
      ariaLabel: 'asset.requests.order.open',
      collapsible: true
    });
  }

  private orderMenuItems(): readonly AppMenuItem<string, AssetAvailabilityPopupMenuContext>[] {
    const activeOrder = this.availabilityOrder();
    return this.orderMenuOptions().map(option => ({
      id: `asset-availability-order:${option.key}`,
      label: option.label,
      icon: option.icon,
      kind: 'radio',
      active: option.key === activeOrder,
      palette: this.orderPalette(option.key),
      surface: 'tinted',
      context: { menu: 'order', order: option.key }
    }));
  }

  private orderMenuOptions(): Array<{ key: AppDTOs.AssetAvailabilityOrder; label: string; icon: string }> {
    return [
      { key: 'earlier', label: 'asset.requests.order.earlier', icon: 'history' },
      { key: 'later', label: 'asset.requests.order.later', icon: 'schedule' }
    ];
  }

  private viewMenuItems(): readonly AppMenuItem<string, AssetAvailabilityPopupMenuContext>[] {
    return APP_STATIC_DATA.activitiesViewOptions
      .filter(option => option.key === 'month' || option.key === 'week' || option.key === 'day')
      .map(option => {
        const view = option.key as AppDTOs.AssetAvailabilityView;
        return {
        id: `availability-view:${option.key}`,
        label: option.label,
        icon: option.icon,
        kind: 'radio',
        active: view === this.availabilityView(),
        palette: this.viewPalette(view),
        surface: 'tinted',
        context: { menu: 'view', view }
      };
      });
  }

  private filterMenuTrigger(
    filter: AppDTOs.AssetAvailabilityFilter,
    target: 'availability' | 'day-list'
  ): AppMenuTrigger {
    const option = this.filterOptions().find(item => item.key === filter) ?? this.filterOptions()[0];
    return this.availabilitySelectTrigger({
      label: option.label,
      icon: option.icon,
      palette: this.filterPalette(filter),
      ariaLabel: 'asset.requests.filter.open',
      counter: this.filterCounter(filter, target)
    });
  }

  private filterMenuItems(
    target: 'availability' | 'day-list'
  ): readonly AppMenuItem<string, AssetAvailabilityPopupMenuContext>[] {
    const activeFilter = target === 'day-list' ? this.dayListFilter() : this.availabilityFilter();
    return this.filterOptions().map(option => ({
      id: `asset-availability-filter:${target}:${option.key}`,
      label: option.label,
      icon: option.icon,
      kind: 'radio',
      active: option.key === activeFilter,
      palette: this.filterPalette(option.key),
      surface: 'tinted',
      counter: this.menuCounter(this.filterCounter(option.key, target)),
      context: { menu: 'filter', target, filter: option.key }
    }));
  }

  private filterOptions(): Array<{ key: AppDTOs.AssetAvailabilityFilter; label: string; icon: string }> {
    return [
      { key: 'all', label: 'all', icon: 'view_list' },
      { key: 'active-items', label: 'asset.requests.filter.active.items', icon: 'inventory_2' },
      { key: 'pending-requests', label: 'asset.requests.filter.pending.requests', icon: 'pending_actions' },
      { key: 'borrowed-items', label: 'asset.requests.filter.borrowed.items', icon: 'assignment_returned' }
    ];
  }

  private availabilitySelectTrigger(options: {
    label: string;
    icon: string;
    palette: AppMenuPalette;
    counter?: number;
    layout?: AppMenuTrigger['layout'];
    hideLabel?: boolean;
    collapsible?: boolean;
    ariaLabel?: string;
  }): AppMenuTrigger {
    const counter = Math.max(0, Math.trunc(Number(options.counter) || 0));
    return {
      label: options.label,
      icon: options.icon,
      palette: options.palette,
      layout: options.layout ?? 'pill',
      hideLabel: options.hideLabel,
      collapsible: options.collapsible,
      ariaLabel: options.ariaLabel,
      counter: counter > 0 ? { value: counter, max: 99 } : null
    };
  }

  private menuCounter(count: number): AppMenuItem<string, AssetAvailabilityPopupMenuContext>['counter'] {
    const normalized = Math.max(0, Math.trunc(Number(count) || 0));
    return normalized > 0 ? { value: normalized, max: 99 } : null;
  }

  private filterCounter(
    filter: AppDTOs.AssetAvailabilityFilter,
    target: 'availability' | 'day-list'
  ): number {
    if (target !== 'availability') {
      return 0;
    }
    const metrics = this.availabilityHeader()?.metrics;
    if (!metrics) {
      return 0;
    }
    switch (filter) {
      case 'active-items':
        return this.normalizeCount(metrics.activeItems);
      case 'pending-requests':
        return this.normalizeCount(metrics.pendingItems);
      case 'borrowed-items':
        return this.normalizeCount(metrics.borrowedItems);
      case 'all':
      default:
        return this.normalizeCount(metrics.activeItems) + this.normalizeCount(metrics.pendingItems);
    }
  }

  private normalizeCount(value: unknown): number {
    const numeric = Number(value);
    return Number.isFinite(numeric) ? Math.max(0, Math.trunc(numeric)) : 0;
  }

  private viewPalette(view: string): AppMenuPalette {
    switch (view) {
      case 'month':
        return 'blue';
      case 'week':
        return 'violet';
      case 'day':
        return 'green';
      default:
        return 'default';
    }
  }

  private orderPalette(order: AppDTOs.AssetAvailabilityOrder): AppMenuPalette {
    return order === 'later' ? 'blue' : 'slate';
  }

  private assetAvailabilityEmptyDescription(query: ListQuery<AssetAvailabilityListFilters>): string {
    if (this.isCalendarAvailabilityView(query.view as AppDTOs.AssetAvailabilityView)) {
      return '';
    }
    const order = query.filters?.order ?? this.orderFromDirection(query.direction);
    return order === 'earlier'
      ? 'asset.requests.empty.earlier.description'
      : 'asset.requests.empty.later.description';
  }

  private filterPalette(filter: AppDTOs.AssetAvailabilityFilter): AppMenuPalette {
    switch (filter) {
      case 'pending-requests':
        return 'amber';
      case 'borrowed-items':
        return 'violet';
      case 'active-items':
        return 'green';
      case 'all':
      default:
        return 'blue';
    }
  }

  private availabilityDayCounter(day: SmartListCalendarDay<AssetAvailabilityListItem>): SmartListCalendarCounter | null {
    const stat = day.items.find(item => this.isAvailabilityStat(item)) ?? null;
    if (!stat) {
      return null;
    }
    const capacity = stat.capacity > 0 ? stat.capacity : (this.availabilityHeader()?.capacity ?? 0);
    return {
      label: `${stat.occupied}/${capacity}`,
      ariaLabel: `${stat.occupied} occupied of ${capacity} capacity`,
      alertLabel: stat.pendingCount > 0 ? `${stat.pendingCount}` : null,
      alertAriaLabel: stat.pendingCount > 0 ? `${stat.pendingCount} pending` : null,
      colorKey: this.counterTone(stat, capacity)
    };
  }

  private counterTone(stat: AppDTOs.AssetOccupancyStatDTO, capacity = stat.capacity): string {
    if (stat.occupied <= 0) {
      return 'empty';
    }
    if (stat.occupied > capacity) {
      return 'over';
    }
    if (capacity > 0 && stat.occupied >= capacity) {
      return 'full';
    }
    return 'occupied';
  }

  private availabilityDateRange(item: AssetAvailabilityListItem): SmartListCalendarDateRange | null {
    const start = UiDateUtils.parseDate(item.startAtIso) ?? UiDateUtils.parseDateOnlyLocal(item.dateIso);
    if (!start) {
      return null;
    }
    if (this.isAvailabilityStat(item)) {
      const day = UiDateUtils.parseDateOnlyLocal(item.dateIso) ?? UiDateUtils.dateOnly(start);
      return { start: day, end: day };
    }
    const end = UiDateUtils.parseDate(item.endAtIso) ?? UiDateUtils.addDays(start, 1);
    return { start, end };
  }

  private isAvailabilityStat(item: AssetAvailabilityListItem): item is AppDTOs.AssetOccupancyStatDTO {
    return 'itemCount' in item;
  }

  private rowMenuActions(row: AppDTOs.AssetOccupancyRowDTO): AppConstants.AssetRequestAction[] {
    const actions = row.menuActions ?? [];
    if (!this.rowBusyKey().startsWith(`${row.assetId}:${row.id}:`)) {
      return [...actions];
    }
    return [];
  }

  private openAvailabilityResourceManager(row: AppDTOs.AssetOccupancyRowDTO): void {
    const ownerId = `${row.eventId ?? ''}`.trim();
    const subEventId = `${row.subEventId ?? ''}`.trim();
    const type = this.availabilityResourceType(row);
    if (!ownerId || !subEventId || !type) {
      return;
    }
    const eventTitle = `${row.eventTitle ?? ''}`.trim() || this.availabilityHeader()?.title || 'Event';
    const subEventTitle = `${row.subEventTitle ?? ''}`.trim() || 'Sub Event';
    const startAt = `${row.subEventStartAtIso ?? row.startAtIso ?? ''}`.trim();
    const endAt = `${row.subEventEndAtIso ?? row.endAtIso ?? ''}`.trim();
    const timeframe = UiDateUtils.dateTimeRangeLabel(startAt, endAt, '');
    this.resourcePopupStore.requestSubEventResourcePopup({
      type,
      ownerId,
      parentTitle: eventTitle,
      subEventId,
      popupHeader: {
        title: ActivityUtils.joinDistinctResourcePopupHeaderLabels([eventTitle, subEventTitle]),
        subtitle: timeframe || null
      },
      subEventHeader: {
        name: subEventTitle,
        title: subEventTitle,
        startAt: startAt || null,
        endAt: endAt || null
      }
    });
  }

  private availabilityResourceType(row: AppDTOs.AssetOccupancyRowDTO): AppConstants.AssetType | null {
    const headerType = `${this.availabilityHeader()?.type ?? this.dayListHeader()?.type ?? ''}`.trim();
    if (this.isAssetResourceType(headerType)) {
      return headerType;
    }
    const assetType = this.assetStore.findAsset(row.assetId)?.type ?? '';
    return this.isAssetResourceType(assetType) ? assetType : null;
  }

  private isAssetResourceType(value: string): value is AppConstants.AssetType {
    return AppConstants.isAssetType(value);
  }

  private async applyAssetRequestAction(
    row: AppDTOs.AssetOccupancyRowDTO,
    action: Extract<AppConstants.AssetRequestAction, 'accept' | 'remove'>
  ): Promise<boolean> {
    const assetDetail = await this.assetsService.loadOwnedAssetDetailById(row.ownerUserId, row.assetId);
    if (assetDetail?.id !== row.assetId) {
      throw new Error('The asset could not be loaded.');
    }
    let nextQuantity = AssetCardBuilder.storedQuantityValue(assetDetail);
    const index = assetDetail.requests.findIndex(request => request.id === row.id);
    if (index < 0) throw new Error('The asset request could not be found.');
    const request = assetDetail.requests[index];
    const nextRequests = assetDetail.requests.slice();
    if (action === 'remove') {
      if (request.requestKind !== 'manual' && request.booking?.inventoryApplied === true) {
        const capacityTotal = Math.max(0, Math.trunc(Number(assetDetail.capacityTotal) || 0));
        const restoredQuantity = nextQuantity + ActivityResourceBuilder.assetRequestQuantity(request);
        nextQuantity = capacityTotal > 0 ? Math.min(capacityTotal, restoredQuantity) : restoredQuantity;
      }
      nextRequests.splice(index, 1);
    } else {
      nextRequests[index] = {
        ...request, status: 'accepted', note: request.requestKind === 'manual'
          ? 'Reserved and assigned by the owner.'
          : 'Borrow request approved by the owner.'
      };
    }
    const savedCard = await this.assetsService.saveOwnedAsset(row.ownerUserId, {
      ...assetDetail,
      quantity: nextQuantity,
      requests: nextRequests
    });
    const savedRequest = savedCard.requests.find(request => request.id === row.id) ?? null;
    if (savedCard.id !== row.assetId || (action === 'accept' && savedRequest?.status !== 'accepted')
      || (action === 'remove' && savedRequest !== null)) {
      throw new Error('The asset request update was not persisted.');
    }
    return this.applyRequestResult(row, savedCard, request.status === 'pending' && request.requestKind !== 'manual',
      request.booking?.eventId, request.booking?.subEventId);
  }

  private applyRequestResult(
    row: AppDTOs.AssetOccupancyRowDTO,
    savedCard: AppDTOs.AssetDTO,
    resolvedPending: boolean,
    eventId?: string | null,
    stageId?: string | null
  ): boolean {
    const visible = this.replaceAssetCardIfVisible(savedCard, row.ownerUserId);
    if (!resolvedPending) return false;
    if (visible) {
      const ownerId = eventId?.trim();
      const subEventId = stageId?.trim();
      if (ownerId && subEventId) {
        this.activityStore.emitActivityResourceMemberDeltaSync({
          ownerId, subEventId, assetId: savedCard.id, resourceType: savedCard.type, pendingMemberDelta: -1
        });
      }
      const key = savedCard.type === AppConstants.ASSET_TYPE_TRANSPORT ? 'carsPending'
        : savedCard.type === AppConstants.ASSET_TYPE_ACCOMMODATION ? 'accommodationPending' : 'suppliesPending';
      const profile = this.userProfileStore.getUserProfile(row.ownerUserId);
      this.activityStore.patchUserCounterDeltas(row.ownerUserId, { asset: { [key]: -1 } },
        { asset: cloneAssetCounters(profile?.activities?.asset) });
    }
    return true;
  }

  private async promoteAssetRequestToManager(row: AppDTOs.AssetOccupancyRowDTO): Promise<boolean> {
    let targetUserId = row.userId?.trim() || this.assetRequestById(row)?.userId?.trim();
    if (!targetUserId) {
      const detail = await this.assetsService.loadOwnedAssetDetailById(row.ownerUserId, row.assetId);
      targetUserId = detail?.requests.find(request => request.id === row.id)?.userId?.trim();
    }
    if (!targetUserId) throw new Error('The asset request could not be found.');
    const actorUserId = this.userProfileStore.getActiveUserId().trim();
    if (!actorUserId) {
      throw new Error('The active user could not be resolved.');
    }
    const savedCard = await this.assetsService.makeAssetManager(actorUserId, row.assetId, targetUserId);
    if (!savedCard) {
      throw new Error('Unable to promote this person to asset manager.');
    }
    const resolved = row.status === 'pending' && row.requestKind !== 'manual'
      && savedCard.requests.some(request => request.id === row.id && request.status === 'accepted');
    return this.applyRequestResult(row, savedCard, resolved, row.eventId, row.subEventId);
  }

  private async revokeAssetRequestManager(row: AppDTOs.AssetOccupancyRowDTO): Promise<boolean> {
    const actorUserId = this.userProfileStore.getActiveUserId().trim();
    const targetUserId = `${row.userId ?? ''}`.trim();
    const savedCard = await this.assetsService.revokeAssetManager(actorUserId, row.assetId, targetUserId);
    if (!savedCard) {
      throw new Error('Unable to revoke this asset manager.');
    }
    return this.applyRequestResult(row, savedCard, false);
  }

  private patchVisibleManagerState(row: AppDTOs.AssetOccupancyRowDTO, isManager: boolean): void {
    const patch = (item: AppDTOs.AssetOccupancyRowDTO): AppDTOs.AssetOccupancyRowDTO => ({
      ...item,
      isManager,
      menuActions: (item.menuActions ?? []).map(action =>
        action === 'makeManager' || action === 'revokeManager'
          ? (isManager ? 'revokeManager' : 'makeManager')
          : action)
    });
    this.patchOccupancyRows(this.availabilityItemKey(row), patch);
    this.cdr.markForCheck();
  }

  private patchRequestCounterDelta(action: 'accept' | 'remove'): void {
    if (action === 'remove') {
      this.availabilityPopupStore.patchRequestMetrics({ allItems: -1, pendingItems: -1 });
      return;
    }
    this.availabilityPopupStore.patchRequestMetrics({
      activeItems: 1,
      borrowedItems: 1,
      pendingItems: -1
    });
  }

  private assetRequestById(row: AppDTOs.AssetOccupancyRowDTO): AppDTOs.AssetMemberRequestDTO | null {
    const visible = this.assetStore.findAsset(row.assetId)?.requests.find(request => request.id === row.id) ?? null;
    if (visible) {
      return visible;
    }
    return null;
  }

  private replaceAssetCardIfVisible(card: AppDTOs.AssetDTO, ownerUserId: string): boolean {
    if (!this.assetStore.isActiveOwnerUser(ownerUserId)) return false;
    this.assetStore.replaceAssetCard(card, { reloadList: false, mutation: true });
    this.assetStore.touchUiState();
    return true;
  }

  private reloadLists(): void {
    this.availabilityRevision.update(revision => revision + 1);
    this.dayListRevision.update(revision => revision + 1);
  }

  private emptyPage<T>(): PageResult<T> {
    return { items: [], total: 0, nextCursor: null };
  }

  private buildQuery(
    view: AppDTOs.AssetAvailabilityView,
    filter: AppDTOs.AssetAvailabilityFilter,
    dateIso: string | null,
    rangeStart: string | null,
    rangeEnd: string | null,
    revision = 0,
    order: AppDTOs.AssetAvailabilityOrder | null = 'later'
  ): Partial<ListQuery<AssetAvailabilityListFilters>> {
    const isCalendarView = this.isCalendarAvailabilityView(view);
    const normalizedRangeStart = `${rangeStart ?? ''}`.trim() || undefined;
    const normalizedRangeEnd = `${rangeEnd ?? ''}`.trim() || undefined;
    return {
      view,
      direction: isCalendarView ? undefined : (order === 'earlier' ? 'desc' : 'asc'),
      ...(normalizedRangeStart ? { rangeStart: normalizedRangeStart } : {}),
      ...(normalizedRangeEnd ? { rangeEnd: normalizedRangeEnd } : {}),
      filters: {
        revision,
        filter,
        ...(isCalendarView || !order ? {} : { order }),
        dateIso: `${dateIso ?? ''}`.trim() || null,
        rangeStart: normalizedRangeStart ?? null,
        rangeEnd: normalizedRangeEnd ?? null
      }
    };
  }

  private isCalendarAvailabilityView(view: AppDTOs.AssetAvailabilityView): boolean {
    return view === 'week' || view === 'month';
  }

  private orderFromDirection(direction: string | null | undefined): AppDTOs.AssetAvailabilityOrder {
    return direction === 'desc' ? 'earlier' : 'later';
  }

  private isDateInputRangeValue(value: DateInputValue): value is DateInputRangeValue {
    return !!value
      && typeof value === 'object'
      && 'startAt' in value
      && 'endAt' in value;
  }

  private dateInputDateKey(value: unknown): string | null {
    const parsed = UiDateUtils.parseDateOnlyLocal(value);
    return parsed ? UiDateUtils.toIsoDate(parsed) : null;
  }

  private scopedOverrideValue<T>(
    override: AssetAvailabilityScopedOverride<T> | null,
    requestIdentity: string,
    fallback: T
  ): T {
    return override?.requestIdentity === requestIdentity ? override.value : fallback;
  }

  private requestIdentity(request: AssetAvailabilityPopupRequest | null | undefined): string {
    if (!request) {
      return '';
    }
    return [
      request.instanceId,
      request.assetId,
      request.ownerUserId,
      request.initialDateIso ?? '',
      request.rangeStart ?? '',
      request.rangeEnd ?? '',
      request.filter,
      request.view,
      request.updatedMs
    ].join(':');
  }

  private assignmentKey(assetId: string, subEventId: string): string {
    return `assignment:${assetId.length}:${assetId}:${subEventId}`;
  }

  private availabilityItemKey(item: AssetAvailabilityListItem): string {
    if (!this.isAvailabilityRow(item)) return `stat:${item.assetId}:${item.dateIso}:${item.id}`;
    const assetId = item.assetId.trim();
    const subEventId = item.subEventId?.trim();
    return item.requestKind === 'manual' && subEventId
      ? this.assignmentKey(assetId, subEventId)
      : `request:${assetId.length}:${assetId}:${item.id}`;
  }

  private patchOccupancyRows(
    key: string, patch: (row: AppDTOs.AssetOccupancyRowDTO) => AppDTOs.AssetOccupancyRowDTO
  ): boolean {
    const matches = (item: AssetAvailabilityListItem) => this.availabilityItemKey(item) === key;
    const main = patchVisibleRowByKey(this.availabilitySmartList, key, matches,
      item => this.isAvailabilityRow(item) ? patch(item) : item);
    const day = patchVisibleRowByKey(this.dayListSmartList, key, matches, patch);
    return main || day;
  }

  private availabilitySubtitle(): string | null {
    const header = this.availabilityHeader();
    if (!header) {
      return 'Time-based requests and assignments';
    }
    return header.subtitle || 'Time-based requests and assignments';
  }

  private groupLabelForItem(
    item: AssetAvailabilityListItem,
    view: AppDTOs.AssetAvailabilityView
  ): string {
    return this.groupLabelForDate(item.dateIso, view);
  }

  private groupLabelForDate(dateIso: string, view: AppDTOs.AssetAvailabilityView): string {
    const parsed = UiDateUtils.parseDateOnlyLocal(dateIso) ?? UiDateUtils.parseDate(dateIso);
    if (!parsed) {
      return 'Availability';
    }
    if (view === 'month') {
      return parsed.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
    }
    return parsed.toLocaleDateString(undefined, {
      weekday: 'short',
      month: 'short',
      day: 'numeric'
    });
  }

  private rowDetail(value: unknown): AppDTOs.AssetOccupancyRowDTO | null {
    if (!value || typeof value !== 'object') {
      return null;
    }
    return 'requestKind' in value && 'assetId' in value && 'ownerUserId' in value
      ? value as AppDTOs.AssetOccupancyRowDTO
      : null;
  }
}
