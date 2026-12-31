import { patchVisibleRowByKey, type KeyedSmartList } from '../../../shared/ui/smart-list-row';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import {
  I18nPipe,
  UI_TRANSLATIONS,
  UiDateUtils,
  type PageResult,
  PopupComponent,
  SmartListComponent,
  TextCardComponent,
  type AppMenuItem,
  type AppMenuItemSelectEvent,
  type DateInputModel,
  type DateInputValue,
  type ListQuery,
  type PopupActionEvent,
  type PopupMenuSelectEvent,
  type PopupModel,
  type SmartListCalendarCounter,
  type SmartListCalendarDateRange,
  type SmartListCalendarDay,
  type SmartListConfig,
  type SmartListItemSelectEvent,
  type CardMenuConfig,
  type TextCardSelection
} from '@fssrepository/myscoutee-components';

import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, ChangeDetectorRef, Component, computed, effect, inject, signal, untracked, ViewChild } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { from, map } from 'rxjs';

import { PricingBuilder } from '../../../shared/core/base/builders/payments/pricing.builder';
import { EventsService, type EventCheckoutBasket, type EventCheckoutBasketItem, type EventCheckoutOptionalSubEvent, type EventCheckoutPricingSummaryRow, type EventCheckoutSlot, type EventCheckoutSlotDay, type EventCheckoutState, type EventCheckoutSlotsResult } from '../../../shared/core';

import { EventCheckoutDraftStore } from '../../../shared/ui/context/stores/event/event-checkout-draft.store';
import type { EventSlotOccurrenceDTO } from '../../../shared/core/contracts/events/event.interface';
import { EventCheckoutSlotPickerStore, formatCheckoutSlotDate, type SlotPickerRecord } from '../../../shared/ui/context/stores/event/event-checkout-slot-picker.store';
import type { EventCheckoutSlotsQuery } from '../../../shared/core/contracts/common/activity.interface';
import {
  EventBasketInputComponent,
  type EventBasketInputConfig,
  type EventBasketInputItem
} from '../event-editor-popup/event-basket-input/event-basket-input.component';

interface SlotPickerFilters {
  dateKey: string;
  view: SlotListView;
  revision: number;
}

interface SlotPickerMonthFilters {
  anchor: string;
  revision: number;
}

interface SlotPickerRow {
  slot: EventCheckoutSlot;
  card: Pick<TextCardComponent, 'tone' | 'detail' | 'disabled' | 'badge' | 'statusBadge'>;
  selection: TextCardSelection;
  menu: CardMenuConfig | null;
}

interface TimedSlot {
  slot: EventCheckoutSlot;
  time: number;
}

interface BasketPage {
  server: TimedSlot[];
  local: TimedSlot[];
  cursor: string | null;
  total: number;
}

interface SlotSelection {
  slot: EventCheckoutSlot;
  optionalSubEventIds: ReadonlySet<string>;
  occupancyCounted: boolean;
}

type SlotListView = 'day' | 'basket';

@Component({
  selector: 'app-event-checkout-slot-picker-popup',
  standalone: true,
  imports: [
    CommonModule,
    MatIconModule,
    PopupComponent,
    SmartListComponent,
    TextCardComponent,
    EventBasketInputComponent, I18nPipe
  ],
  templateUrl: './event-checkout-slot-picker-popup.component.html',
  styleUrl: './event-checkout-slot-picker-popup.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class EventCheckoutSlotPickerPopupComponent {
  private static readonly CHECKOUT_BASKET_TTL_MS = 10 * 60 * 1000;

  private readonly store = inject(EventCheckoutSlotPickerStore);
  private readonly eventsService = inject(EventsService);
  private readonly checkoutDraftStore = inject(EventCheckoutDraftStore);
  private readonly i18n = inject(UI_TRANSLATIONS);
  private readonly cdr = inject(ChangeDetectorRef);

  protected selectedDateKey = this.todayKey();
  protected basketMode = false;
  protected monthOverlayOpen = false;
  @ViewChild('slotList') private slotList?: KeyedSmartList<SlotPickerRow, SlotPickerFilters>;
  protected readonly saving = signal(false);
  protected readonly selectionControls = computed(() => {
    this.i18n.revision();
    const disabled = this.saving();
    return {
      add: { selected: false, disabled, ariaLabel: this.i18n.translate('checkout.slot.basket.add.aria') },
      remove: { selected: true, disabled, ariaLabel: this.i18n.translate('checkout.slot.basket.remove.aria') }
    };
  });
  protected errorMessage = '';
  protected pricingSummary: ReturnType<EventCheckoutSlotPickerPopupComponent['buildPricingSummary']> | null = null;
  protected header!: PopupModel;
  protected monthAnchor = this.monthStart(this.selectedDateKey);
  protected monthListQuery: Partial<ListQuery<SlotPickerMonthFilters>> = this.buildMonthListQuery();
  private queryRevision = 0;
  private readonly slotsWithOptions = new Set<string>();
  private readonly upcomingSlotsById = new Map<string, EventSlotOccurrenceDTO>();
  private readonly originalOptionsBySlot = new Map<string, ReadonlySet<string>>();
  private readonly changedSlotIds = new Set<string>();
  private readonly optionsById = new Map<string, { option: EventCheckoutOptionalSubEvent; order: number }>();
  private readonly selectionsBySlotId = new Map<string, SlotSelection>();
  private readonly removedCountedSlotIds = new Set<string>();
  private optionalSubEvents: readonly EventCheckoutOptionalSubEvent[] = [];
  private basketPage?: BasketPage;
  private checkoutBasketHydrated = false;

  protected slotListQuery: Partial<ListQuery<SlotPickerFilters>> = this.buildSlotListQuery();

  protected readonly pricingSummaryBasketConfig: EventBasketInputConfig = {
    title: 'pricing',
    subtitle: 'checkout.pricing.review.description',
    readOnly: true,
    showAdd: false,
    showItemMenu: false,
    showPricingSummary: true
  };

  protected readonly dateInputModel: DateInputModel = {
    mode: 'single',
    precision: 'date',
    valueFormat: 'iso-date',
    field: {
      placeholder: 'YYYY/MM/DD'
    }
  };

  protected readonly slotListConfig: SmartListConfig<SlotPickerRow, SlotPickerFilters> = {
    pageSize: 15,
    initialPageSize: 15,
    defaultView: 'list',
    listLayout: 'card-grid',
    desktopColumns: 3,
    selectMode: true,
    headerProgress: {
      enabled: true
    },
    loadingDelayMs: 0,
    showBackgroundLoadingProgress: true,
    emptyLabel: () => this.basketMode
      ? 'No basket items yet.'
      : 'No available slots for this date.',
    trackBy: (_index, row) => row.slot.id,
    menuItems: ({ menu }) => {
      const context = menu.context as { menu: 'slot'; slot: EventCheckoutSlot } | undefined;
      if (context?.menu !== 'slot') return menu.items;
      const slot = this.menuSlot(context.slot);
      if (!slot) return [];
      if (this.activeSlotMenu?.slot !== slot) {
        this.activeSlotMenu = { slot, items: this.slotMenuItems(slot, this.slotPrice(slot)) };
      }
      return this.activeSlotMenu.items;
    },
    groupBy: row => this.formatDateGroup(row.slot.startAtIso),
    showGroupMarker: ({ groupIndex }) => groupIndex > 0,
    containerClass: {
      'event-checkout-slot-picker-list': true
    }
  };

  protected readonly monthListConfig: SmartListConfig<EventCheckoutSlotDay, SlotPickerMonthFilters> = {
    pageSize: 240,
    initialPageSize: 240,
    defaultView: 'month',
    calendarVariant: 'counter',
    calendar: {
      anchorRadius: 2,
      counterGranularity: 'day',
      initialAnchor: query => query.filters?.anchor ?? this.monthAnchor,
      resolveDateRange: item => this.monthDateRange(item),
      dayCounter: day => this.monthDayCounter(day),
      badgeColors: {
        palette: {available: {badgeTone: 'stage-scheduled'}, empty: {badgeTone: 'inactive'},
          unavailable: {badgeTone: 'full'}, booked: {badgeTone: 'stage-finalized'}},
        resolveKey: () => null
      }
    },
    headerProgress: {
      enabled: true
    },
    loadingDelayMs: 0,
    showBackgroundLoadingProgress: true,
    showStickyHeader: true,
    trackBy: (_index, item) => item.dateKey,
    emptyLabel: 'checkout.slots.month.empty.description'
  };

  protected readonly slotLoadPage = (query: ListQuery<SlotPickerFilters>) =>
    from(query.filters?.view === 'basket' ? this.loadBasketSlotPage(query) : this.loadSlotPage(query)).pipe(
      map(page => ({ ...page, items: page.items.map(slot => this.slotRow(slot)) }))
    );

  protected readonly monthLoadPage = (_query: ListQuery<SlotPickerMonthFilters>) =>
    from(this.loadMonthPage(_query));

  constructor() {
    effect(() => {
      this.i18n.revision();
      this.refreshSelectionControls();
    });
    const guide=inject(ExplanationGuideService);
    effect(onCleanup=>{if(this.store.popup()?.selectionAdapter)onCleanup(guide.registerContext('community.case.appointments'));});
    effect(() => {
      const state = this.store.popup();
      if (!state) {
        return;
      }
      // Header updates during save must not reinitialize the active selection.
      untracked(() => this.initializeFromState(state.record, state.checkoutBasket ?? null, state.selectedDateKey ?? null));
    });
  }

  protected readonly popupState = this.store.popup;

  private popupModel(): PopupModel {
    const state = this.popupState();
    return {
      title: state?.record.title ?? 'event.editor.slots.title',
      subtitle: this.formatRecordRange(state?.record ?? null),
      ariaLabel: 'checkout.slots.select.aria',
      closeAriaLabel: 'checkout.slots.close.aria',
      closeOnBackdrop: !this.saving(),
      showClose: true,
      size: 'wide',
      height: 'full',
      headerTone: 'accent',
      bodyLayout: 'fill',
      backdropTone: 'dim',
      headerControls: [
        {
          kind: 'menu',
          id: 'slot-picker-actions',
          align: 'end',
          menuKind: 'inline',
          items: this.headerMenuItems(),
          panelAlign: 'end',
          closeOnSelect: false
        }
      ],
      toolbarControls: [
        {
          kind: 'date-input',
          id: 'slot-picker-date',
          align: 'end',
          model: this.dateInputModel,
          value: this.selectedDateValue()
        },
        {
          id: 'slot-picker-calendar',
          align: 'end',
          icon: 'calendar_month',
          ariaLabel: 'checkout.slots.calendar.open.aria',
          palette: this.monthOverlayOpen ? 'teal' : 'neutral',
          active: this.monthOverlayOpen
        }
      ],
      onClose: event => this.close(event),
      onAction: event => this.onPopupAction(event),
      onMenuSelect: event => this.onPopupMenuSelect(event),
      onDateInputChange: event => {
        if (event.control.id === 'slot-picker-date') {
          this.onDateChange(event.value);
        }
      }
    };
  }

  protected selectedCount(): number {
    return this.selectionsBySlotId.size;
  }

  protected headerMenuItems(): readonly AppMenuItem<string, unknown>[] {
    const selectedCount = this.selectedCount();
    const hasSelectionChanges = this.hasSelectionChanges();
    return [
      {
        id: 'basket',
        icon: 'shopping_basket',
        kind: 'action',
        palette: this.basketMode ? 'blue' : 'neutral',
        counter: selectedCount,
        active: this.basketMode,
        closeOnSelect: false,
        ariaLabel: selectedCount === 1 ? 'checkout.basket.item.show.aria' : `Show ${selectedCount} selected basket items`
      },
      {
        id: 'save',
        icon: 'done',
        kind: 'action',
        palette: this.errorMessage || hasSelectionChanges ? 'danger' : 'success',
        disabled: this.saving() || !hasSelectionChanges,
        closeOnSelect: false,
        ariaLabel: 'checkout.basket.save.aria',
        progress: {
          state: () => this.saving() ? 'loading' : (this.errorMessage ? 'error' : null),
          shape: 'circle'
        }
      }
    ];
  }

  protected selectedDateValue(): string {
    return this.selectedDateKey;
  }

  protected onDateChange(value: DateInputValue): void {
    const dateKey = typeof value === 'string' ? value.slice(0, 10) : '';
    if (!UiDateUtils.isIsoDate(dateKey)) {
      return;
    }
    this.selectedDateKey = dateKey;
    this.monthAnchor = this.monthStart(dateKey);
    this.basketMode = false;
    this.monthOverlayOpen = false;
    this.refreshSlotQuery();
    this.refreshMonthQuery();
  }

  protected toggleMonthView(event?: Event): void {
    event?.preventDefault();
    event?.stopPropagation();
    this.monthOverlayOpen = !this.monthOverlayOpen;
    this.monthAnchor = this.monthStart(this.selectedDateKey);
    if (this.monthOverlayOpen && this.basketMode) {
      this.basketMode = false;
      this.refreshSlotQuery();
    }
    this.refreshMonthQuery();
  }

  protected toggleBasketView(event?: Event): void {
    event?.preventDefault();
    event?.stopPropagation();
    this.basketMode = !this.basketMode;
    if (this.basketMode) {
      this.monthOverlayOpen = false;
    }
    this.queryRevision += 1;
    this.refreshSlotQuery();
  }

  protected onMonthDaySelect(event: SmartListItemSelectEvent<EventCheckoutSlotDay, SlotPickerMonthFilters>): void {
    this.selectMonthSummaryDay(event.item, event.sourceEvent);
  }

  protected onSlotItemSelect(event: SmartListItemSelectEvent<SlotPickerRow, SlotPickerFilters>): void {
    if (!event.selectMode) {
      return;
    }
    this.toggleSlot(event.item.slot, event.sourceEvent);
  }

  protected selectMonthSummaryDay(day: EventCheckoutSlotDay | null, event?: Event): void {
    event?.preventDefault();
    event?.stopPropagation();
    if (day) this.onDateChange(day.dateKey);
  }

  protected isSelected(slot: EventCheckoutSlot): boolean {
    return this.selectionsBySlotId.has(slot.id);
  }

  protected isSlotUnavailable(slot: EventCheckoutSlot): boolean {
    return !this.isSlotBooked(slot)
      && !this.isSelected(slot)
      && !this.removedCountedSlotIds.has(slot.id)
      && this.slotAvailableCount(slot) <= 0;
  }

  protected isSlotBooked(slot: EventCheckoutSlot): boolean {
    return slot.bookedByViewer === true;
  }

  protected slotActionsDisabled(slot: EventCheckoutSlot): boolean {
    return this.isSlotBooked(slot) || this.isSlotUnavailable(slot);
  }

  private activeSlotMenu?: { slot: EventCheckoutSlot; items: readonly AppMenuItem[] };

  private menuSlot(slot: EventCheckoutSlot): EventCheckoutSlot | undefined {
    return this.slotList?.visibleItemByKey ? this.slotList.visibleItemByKey(slot.id)?.slot : slot;
  }

  private slotPrice(slot: EventCheckoutSlot, extras = this.selectedOptionalSubEvents(slot)): string {
    return PricingBuilder.formatMoney(this.slotTotalAmount(slot, extras), this.slotCurrency(slot, extras));
  }

  private slotRow(slot: EventCheckoutSlot): SlotPickerRow {
    const current = this.selectionsBySlotId.get(slot.id);
    const selected = !!current;
    const booked = this.isSlotBooked(slot);
    const capacity = this.slotCapacityTotal(slot);
    const available = this.slotAvailableCount(slot);
    const unavailable = !selected && !this.removedCountedSlotIds.has(slot.id) && available === 0;
    const disabled = !booked && unavailable;
    const showPrice = !capacity || !unavailable;
    const extras = current ? this.selectedOptionalSubEvents(slot) : [];
    const price = showPrice ? this.slotPrice(slot, extras) : '';
    return {
      slot,
      card: {
        disabled,
        tone: booked ? 'orange' : disabled ? 'muted' : 'slot',
        detail: extras.length ? `Optional: ${extras.map(item => item.name || item.id).join(', ')}` : '',
        badge: { label: price, tone: 'price', interactive: showPrice, ariaLabel: 'Show price summary for ' + slot.title },
        statusBadge: { label: this.slotCapacityBadge(slot, capacity, available), tone: booked ? 'danger' : 'muted' }
      },
      selection: { selected, readOnly: booked || disabled },
      menu: booked || disabled ? null : {
        context: { menu: 'slot', slot },
        items: [this.pricingMenuItem(slot, price)],
        trigger: { palette: 'muted' }
      }
    };
  }

  private refreshSelectionControls(): void {
    this.header = this.popupModel();
    this.cdr.markForCheck();
  }

  private refreshSlotRows(changed?: EventCheckoutSlot): void {
    if (this.pricingSummary && (!changed || changed.id === this.pricingSummary.slot.id)) {
      this.pricingSummary = this.buildPricingSummary(changed ?? this.pricingSummary.slot);
    }
    this.header = this.popupModel();
    this.activeSlotMenu = undefined;
    const patch = (id: string) =>
      patchVisibleRowByKey(this.slotList, id, row => row.slot.id === id, row => this.slotRow(row.slot));
    if (changed) patch(changed.id);
    else if (this.slotList) this.slotsWithOptions.forEach(patch);
  }

  private slotCapacityBadge(slot: EventCheckoutSlot, capacity: number, available: number): string {
    if (this.isSlotBooked(slot)) {
      return capacity > 0 && available <= 0 ? 'Fully booked' : 'Booked';
    }
    const selected = this.isSelected(slot);
    const selectedOccupancyDelta = selected && !this.selectionOccupancyCounted(slot) ? 1 : 0;
    const removedOccupancyDelta = !selected && this.removedCountedSlotIds.has(slot.id) ? -1 : 0;
    const availableIncludingSelection = available + (selected ? 1 : 0) + (removedOccupancyDelta < 0 ? 1 : 0);
    if (capacity <= 0 || availableIncludingSelection <= 0) {
      return 'Unavailable';
    }
    const used = capacity - available + selectedOccupancyDelta + removedOccupancyDelta;
    return `${Math.max(0, Math.min(capacity, used))} / ${capacity}`;
  }

  protected toggleSlot(slot: EventCheckoutSlot, event?: Event): void {
    event?.preventDefault();
    event?.stopPropagation();
    if (this.saving() || this.slotActionsDisabled(slot)) {
      return;
    }
    const existing = this.selectionsBySlotId.get(slot.id);
    if (existing) {
      this.selectionsBySlotId.delete(slot.id);
      if (existing.occupancyCounted) this.removedCountedSlotIds.add(slot.id);
      existing.optionalSubEventIds.forEach(id => this.adjustOptionalCount(id, -1));
    } else {
      this.selectionsBySlotId.set(slot.id, {
        slot, optionalSubEventIds: new Set(), occupancyCounted: this.removedCountedSlotIds.delete(slot.id)
      });
    }
    this.selectionChanged(slot);
    if (this.basketMode) {
      this.queryRevision += 1;
      this.refreshSlotQuery();
      return;
    }
    this.cdr.markForCheck();
  }

  private slotMenuItems(slot: EventCheckoutSlot, price: string): readonly AppMenuItem<string, unknown>[] {
    const selection = this.selectionsBySlotId.get(slot.id);
    const optionalItems = this.optionalSubEvents.map(subEvent => {
      const selected = selection?.optionalSubEventIds.has(subEvent.id) === true;
      const unavailable = this.isOptionalSubEventDisabled(slot, subEvent) && !selected;
      return {
        id: `optional:${subEvent.id}`,
        label: subEvent.name || subEvent.id,
        description: subEvent.description || null,
        icon: unavailable ? 'block' : selected ? 'check_box' : 'check_box_outline_blank',
        kind: 'checkbox' as const,
        checked: () => this.selectionsBySlotId.get(slot.id)?.optionalSubEventIds.has(subEvent.id) === true,
        showCheck: false,
        disabled: () => this.isOptionalSubEventDisabled(slot, subEvent),
        palette: unavailable ? 'muted' as const : 'mint' as const,
        surface: 'tinted' as const,
        headerBadge: this.optionalSubEventPriceLabel(subEvent),
        counter: unavailable ? 'Unavailable' : this.optionalSubEventCapacityBadge(subEvent),
        detail: unavailable ? null : undefined,
        closeOnSelect: false,
        context: { menu: 'slot' as const, slot }
      };
    });
    return [
      ...optionalItems,
      ...(optionalItems.length > 0 ? [{
        id: `divider:${slot.id}`,
        kind: 'divider' as const,
        context: { menu: 'slot' as const, slot }
      }] : []),
      this.pricingMenuItem(slot, price)
    ];
  }

  private pricingMenuItem(slot: EventCheckoutSlot, price: string): AppMenuItem {
    return {
      id: 'pricing', label: 'checkout.price.summary.action', icon: 'price_check',
      palette: 'gold', surface: 'tinted', headerBadge: price, context: { menu: 'slot', slot }
    };
  }

  protected onSlotMenuSelect(event: AppMenuItemSelectEvent<string, unknown>): void {
    const context = event.context as { menu: 'slot'; slot: EventCheckoutSlot } | undefined;
    if (context?.menu !== 'slot') return;
    const slot = this.menuSlot(context.slot);
    if (!slot) return;
    event.sourceEvent.preventDefault();
    event.sourceEvent.stopPropagation();
    if (event.id === 'pricing') {
      this.openPricingSummary(slot, event.sourceEvent);
      return;
    }
    if (event.id.startsWith('optional:')) {
      this.toggleOptionalSlotEvent(slot, event.id.slice('optional:'.length));
    }
  }

  private initializeFromState(
    record: SlotPickerRecord,
    basket: EventCheckoutBasket | null,
    selectedDateKey: string | null
  ): void {
    this.selectionsBySlotId.clear();
    this.removedCountedSlotIds.clear();
    this.activeSlotMenu = undefined;
    this.optionalSubEvents = [];
    this.optionalDeltas.clear();
    this.originalOptionsBySlot.clear();
    this.slotsWithOptions.clear();
    this.changedSlotIds.clear();
    this.optionsById.clear();
    this.queryRevision += 1;
    this.checkoutBasketHydrated = false;
    this.selectedDateKey = this.hydrateInitialSelection(record, basket, selectedDateKey);
    this.monthAnchor = this.monthStart(this.selectedDateKey);
    this.basketMode = false;
    this.monthOverlayOpen = false;
    this.pricingSummary = null;
    this.errorMessage = '';
    this.saving.set(false);
    this.refreshSlotQuery();
    this.refreshMonthQuery();
  }

  private loadSlots(query: EventCheckoutSlotsQuery) {
    const adapter = this.popupState()?.selectionAdapter;
    return adapter ? adapter.loadSlots(query) : this.eventsService.loadCheckoutSlots(query);
  }

  private async loadSlotPage(query: ListQuery<SlotPickerFilters>): Promise<PageResult<EventCheckoutSlot>> {
    const state = this.popupState();
    if (!state) {
      return { items: [], total: 0 };
    }
    const result = await this.loadSlots({
      userId: state.userId,
      eventId: state.record.id,
      view: 'day',
      order: 'upcoming',
      rangeStart: this.selectedDateKey,
      rangeEnd: this.selectedDateKey,
      limit: query.pageSize || 15,
      cursor: query.cursor ?? null
    });
    if (this.popupState()?.id !== state.id) return { items: [], total: 0 };
    this.applyCheckoutSlotsContext(state.record, result);
    return {
      items: result?.slots ?? [],
      total: result?.total ?? 0,
      nextCursor: result?.nextCursor ?? null
    };
  }

  private async loadBasketSlotPage(query: ListQuery<SlotPickerFilters>): Promise<PageResult<EventCheckoutSlot>> {
    const state = this.popupState();
    if (!state) return { items: [], total: 0 };
    const limit = query.pageSize || 15;
    const previous = query.cursor ? this.basketPage : undefined;
    // SmartList appends each response. Keep only the unconsumed page and unsaved picks.
    if (previous && (previous.server.length || !previous.cursor)) return this.takeBasketPage(previous, limit);
    const revision = this.queryRevision;
    const result = await this.loadSlots({
      userId: state.userId,
      eventId: state.record.id,
      view: 'basket',
      order: 'upcoming',
      limit,
      cursor: query.cursor ?? null
    });
    if (this.popupState()?.id !== state.id || revision !== this.queryRevision) return { items: [], total: 0 };
    this.applyCheckoutSlotsContext(state.record, result);
    const byId = new Map<string, EventCheckoutSlot>();
    let restored = 0;
    result?.slots?.forEach(slot => {
      if (!byId.has(slot.id) && this.originalOptionsBySlot.has(slot.id)) restored++;
      byId.set(slot.id, slot);
    });
    const server = this.orderedBasketSlots(byId.values());
    const cursor = result?.nextCursor ?? null;
    const local = previous?.local ?? this.unsavedBasketSlots(byId, !cursor && restored < this.originalOptionsBySlot.size);
    const total = previous?.total ?? (Math.max(server.length, result?.total ?? 0) + local.length);
    this.basketPage = { server, local, cursor, total };
    return this.takeBasketPage(this.basketPage, limit);
  }

  private unsavedBasketSlots(server: ReadonlyMap<string, EventCheckoutSlot>, missingDrafts: boolean): TimedSlot[] {
    const pending: EventCheckoutSlot[] = [];
    // A complete response may omit a draft which has only been restored locally.
    const add = (id: string) => {
      const selection = this.selectionsBySlotId.get(id);
      if (selection && !server.has(id)) pending.push(selection.slot);
    };
    if (missingDrafts) this.originalOptionsBySlot.forEach((_, id) => add(id));
    this.changedSlotIds.forEach(id => {
      if (!this.originalOptionsBySlot.has(id)) add(id);
    });
    return this.orderedBasketSlots(pending);
  }

  private orderedBasketSlots(slots: Iterable<EventCheckoutSlot>): TimedSlot[] {
    return Array.from(slots, slot => ({ slot, time: this.sortableDateMs(slot.startAtIso) }))
      .sort((a, b) => a.time - b.time).reverse();
  }

  private takeBasketPage(page: BasketPage, limit: number): PageResult<EventCheckoutSlot> {
    const { server, local, total, cursor } = page;
    const items: EventCheckoutSlot[] = [];
    // The next server page can precede the remaining local picks.
    while (items.length < limit && (server.length || (!cursor && local.length))) {
      const takeLocal = !server.length || (local.length && local[local.length - 1].time < server[server.length - 1].time);
      items.push((takeLocal ? local : server).pop()!.slot);
    }
    const buffered = server.length || (!cursor && local.length);
    return { items, total, nextCursor: buffered ? `buffer:${server.length}:${local.length}` : cursor };
  }

  private applyCheckoutSlotsContext(
    record: SlotPickerRecord,
    result: EventCheckoutSlotsResult | null | undefined
  ): void {
    const options = result?.optionalSubEvents;
    const changedOptions = Array.isArray(options) && options !== this.optionalSubEvents;
    let refreshRows = !this.checkoutBasketHydrated;
    if (changedOptions) {
      const previous = this.optionalSubEvents;
      this.optionalSubEvents = options;
      this.activeSlotMenu = undefined;
      this.optionsById.clear();
      // Only labels, ordering and prices are projected onto the loaded cards.
      refreshRows ||= previous.length !== options.length;
      options.forEach((option, order) => {
        const old = previous[order];
        refreshRows ||= old.id !== option.id || old.name !== option.name
          || old.amount !== option.amount || old.currency !== option.currency;
        this.optionsById.set(option.id, { option, order });
      });
      if (!refreshRows && this.pricingSummary) this.pricingSummary = this.buildPricingSummary(this.pricingSummary.slot);
    }
    if (!this.checkoutBasketHydrated) {
      this.hydrateSelectionsFromBasket(record, result?.checkoutBasket ?? null, result?.slots ?? []);
      this.checkoutBasketHydrated = true;
    }
    if (refreshRows) this.refreshSlotRows();
    this.cdr.markForCheck();
  }

  private hydrateSelectionsFromBasket(
    record: SlotPickerRecord,
    basket: EventCheckoutBasket | null,
    slots?: readonly EventCheckoutSlot[]
  ): Set<string> {
    const days = new Set<string>();
    const eventItems: EventCheckoutBasketItem[] = [];
    const optionalsBySlot = new Map<string, string[]>();
    basket?.items?.forEach(item => {
      const slotId = item.slotSourceId?.trim();
      if (!slotId || !this.isActiveBasketItem(item)) return;
      if (item.kind === 'event') {
        eventItems.push(item);
        const date = item.selectedDateKey?.slice(0, 10);
        if (date && !days.has(date) && UiDateUtils.isIsoDate(date)) days.add(date);
      } else if (item.kind === 'sub_event' && item.subEventId) {
        const ids = optionalsBySlot.get(slotId);
        if (ids) ids.push(item.subEventId);
        else optionalsBySlot.set(slotId, [item.subEventId]);
      }
    });
    if (!eventItems.length) return days;

    const slotsById = new Map(slots?.map(slot => [slot.id, slot]));
    eventItems.forEach(item => {
      const slotId = item.slotSourceId!.trim();
      if (this.changedSlotIds.has(slotId)) return;
      let slot = slotsById.get(slotId);
      if (!slot) {
        slot = this.slotFromBasketItem(record, item, slotId, this.upcomingSlotsById.get(slotId));
      }
      const ids = new Set(this.originalOptionsBySlot.get(slotId));
      optionalsBySlot.get(slotId)?.forEach(id => ids.add(id));
      this.originalOptionsBySlot.set(slotId, ids);
      if (ids.size) this.slotsWithOptions.add(slotId);
      this.selectionsBySlotId.set(slotId, { slot, optionalSubEventIds: ids, occupancyCounted: true });
    });
    return days;
  }

  private async loadMonthPage(query: ListQuery<SlotPickerMonthFilters>): Promise<PageResult<EventCheckoutSlotDay>> {
    const state = this.popupState();
    if (!state) {
      return { items: [], total: 0 };
    }
    const anchor = query.filters?.anchor ?? query.anchorDate ?? this.monthAnchor;
    const rangeStart = query.rangeStart ?? this.monthStart(anchor);
    const rangeEnd = query.rangeEnd ?? this.monthEnd(anchor);
    const result = await this.loadSlots({
      userId: state.userId,
      eventId: state.record.id,
      view: 'day',
      order: 'upcoming',
      rangeStart,
      rangeEnd,
      limit: 1
    });
    if (this.popupState()?.id !== state.id) return { items: [], total: 0 };
    this.applyCheckoutSlotsContext(state.record, result);
    return {
      items: result?.days ?? [],
      total: result?.days?.length ?? 0
    };
  }

  private monthDateRange(day: EventCheckoutSlotDay): SmartListCalendarDateRange | null {
    const date = this.parseDateKey(day.dateKey);
    if (!date) {
      return null;
    }
    return { start: date, end: date };
  }

  private monthDayCounter(day: SmartListCalendarDay<EventCheckoutSlotDay>): SmartListCalendarCounter | null {
    const summary = day.items[0] ?? null;
    if (!summary) {
      return null;
    }
    const priceLabel = PricingBuilder.formatMoney(summary.lowestAmount, summary.currency);
    const slotCount = Math.max(0, Math.trunc(Number(summary.slotCount) || 0));
    const availableSlots = Math.max(0, Math.trunc(Number(summary.availableSlots) || 0));
    if (slotCount > 0 && availableSlots <= 0) {
      const bookedByViewer = summary.bookedByViewer === true;
      const label = bookedByViewer ? 'Fully booked' : 'Unavailable';
      return {
        label,
        ariaLabel: `${label}, ${slotCount} slots`,
        alertLabel: `${slotCount}`,
        alertAriaLabel: `${slotCount} slots`,
        colorKey: bookedByViewer ? 'booked' : 'unavailable'
      };
    }
    return {
      label: priceLabel,
      ariaLabel: `${priceLabel}, ${slotCount} slots`,
      alertLabel: `${slotCount}`,
      alertAriaLabel: `${slotCount} slots`,
      colorKey: slotCount > 0 ? 'available' : 'empty'
    };
  }

  private onPopupAction(event: PopupActionEvent): void {
    event.sourceEvent.preventDefault();
    event.sourceEvent.stopPropagation();
    if (event.action.id === 'slot-picker-calendar') {
      this.toggleMonthView(event.sourceEvent);
    }
  }

  private onPopupMenuSelect(event: PopupMenuSelectEvent): void {
    event.itemSelect.sourceEvent.preventDefault();
    event.itemSelect.sourceEvent.stopPropagation();
    if (event.itemSelect.id === 'save') {
      void this.saveBasket();
      return;
    }
    if (event.itemSelect.id === 'basket') {
      this.toggleBasketView(event.itemSelect.sourceEvent);
    }
  }

  protected openPricingSummary(slot: EventCheckoutSlot, event?: Event): void {
    event?.preventDefault();
    event?.stopPropagation();
    this.pricingSummary = this.buildPricingSummary(slot);
    this.cdr.markForCheck();
  }

  private pricingSummaryPopupModel(slot: EventCheckoutSlot): PopupModel {
    return {
      title: 'checkout.price.summary.action',
      subtitle: slot.title,
      secondarySubtitle: slot.timeframe ?? null,
      ariaLabel: 'checkout.slot.price.summary.title',
      closeAriaLabel: 'checkout.price.summary.close.aria',
      closeOnBackdrop: true,
      showClose: true,
      size: 'default',
      height: 'auto',
      headerTone: 'accent',
      backdropTone: 'dim',
      onClose: event => this.closePricingSummary(event)
    };
  }

  private buildPricingSummary(slot: EventCheckoutSlot) {
    const slotRows = (slot.pricingSummaryRows ?? []).length > 0
      ? slot.pricingSummaryRows
      : [{
      key: `slot:${slot.id}:base`,
      label: 'Base price',
      detail: null,
      amount: slot.amount,
      currency: slot.currency,
      multiplier: 1
    }];
    const rows: EventCheckoutPricingSummaryRow[] = [...slotRows];
    const extras = this.selectedOptionalSubEvents(slot);
    const items: EventBasketInputItem[] = [{
      id: `event:${slot.parentEventId}:${slot.id}`,
      title: slot.title || 'Selected slot',
      meta: slot.timeframe || this.formatDateGroup(slot.startAtIso),
      detail: null,
      amount: slot.amount,
      currency: slot.currency,
      quantity: 1,
      status: this.isSelected(slot) ? 'confirmed' : 'draft',
      pricingSummaryRows: slotRows
    }];
    for (const subEvent of extras) {
      const pricing = this.resolveOptionalSubEventPricing(subEvent);
      rows.push(...pricing.rows);
      items.push({
        id: `subevent:${subEvent.id}:${slot.id}`,
        title: subEvent.name || 'event.checkout.optional.sub.event',
        meta: 'Optional add-on',
        detail: subEvent.description || null,
        amount: pricing.amount,
        currency: pricing.currency,
        quantity: 1,
        status: 'draft',
        pricingSummaryRows: pricing.rows
      });
    }
    return {
      slot, model: this.pricingSummaryPopupModel(slot), items, rows,
      total: this.slotTotalAmount(slot, extras), currency: this.slotCurrency(slot, extras)
    };
  }

  private closePricingSummary(event?: Event): void {
    event?.preventDefault();
    event?.stopPropagation();
    this.pricingSummary = null;
    this.cdr.markForCheck();
  }

  private toggleOptionalSlotEvent(slot: EventCheckoutSlot, subEventId: string): void {
    const option = this.optionsById.get(subEventId)?.option;
    if (this.saving() || !option || this.isOptionalSubEventDisabled(slot, option)) return;
    const current = this.selectionsBySlotId.get(slot.id);
    const ids = new Set(current?.optionalSubEventIds);
    const removed = ids.delete(subEventId);
    if (!removed) ids.add(subEventId);
    this.adjustOptionalCount(subEventId, removed ? -1 : 1);
    this.selectionsBySlotId.set(slot.id, {
      slot, optionalSubEventIds: ids,
      occupancyCounted: current?.occupancyCounted ?? this.removedCountedSlotIds.delete(slot.id)
    });
    this.selectionChanged(slot);
    this.cdr.markForCheck();
  }

  private slotCapacityTotal(slot: EventCheckoutSlot): number {
    return Math.max(0, Math.trunc(Number(slot.capacityTotal) || 0));
  }

  private slotAvailableCount(slot: EventCheckoutSlot): number {
    return Math.max(0, Math.trunc(Number(slot.availableSlots) || 0));
  }

  private optionalSubEventCapacityTotal(subEvent: EventCheckoutOptionalSubEvent): number {
    return Math.max(0, Math.trunc(Number(subEvent.capacityTotal) || 0));
  }

  private optionalSubEventUsedCount(subEvent: EventCheckoutOptionalSubEvent): number {
    const reserved = Math.max(0, Math.trunc(Number(subEvent.reservedCount) || 0));
    return Math.max(0, reserved + (this.optionalDeltas.get(subEvent.id) ?? 0));
  }

  private optionalSubEventAvailableCount(subEvent: EventCheckoutOptionalSubEvent): number {
    const capacity = this.optionalSubEventCapacityTotal(subEvent);
    return Math.max(0, capacity - this.optionalSubEventUsedCount(subEvent));
  }

  private optionalSubEventCapacityBadge(subEvent: EventCheckoutOptionalSubEvent): string {
    const capacity = this.optionalSubEventCapacityTotal(subEvent);
    if (capacity <= 0) {
      return 'Unavailable';
    }
    return `${Math.min(capacity, this.optionalSubEventUsedCount(subEvent))} / ${capacity}`;
  }

  private optionalSubEventPriceLabel(subEvent: EventCheckoutOptionalSubEvent): string {
    return PricingBuilder.formatMoney(subEvent.amount, subEvent.currency);
  }

  private selectedOptionalSubEvents(slot: EventCheckoutSlot): EventCheckoutOptionalSubEvent[] {
    const ids = this.selectionsBySlotId.get(slot.id)?.optionalSubEventIds;
    return PricingBuilder.selectedOptionsInOrder(this.optionsById, ids);
  }

  private slotTotalAmount(slot: EventCheckoutSlot, extras: readonly EventCheckoutOptionalSubEvent[]): number {
    const extraAmount = extras.reduce((sum, subEvent) => sum + (Number(subEvent.amount) || 0), 0);
    return PricingBuilder.roundMoney((Number(slot.amount) || 0) + extraAmount);
  }

  private slotCurrency(slot: EventCheckoutSlot, extras: readonly EventCheckoutOptionalSubEvent[]): string {
    return slot.currency || extras.find(item => item.currency)?.currency || 'USD';
  }

  // Only a changed optional allocation affects capacity on the other rows.
  private readonly optionalDeltas = new Map<string, number>();

  private adjustOptionalCount(id: string, delta: number): void {
    const next = (this.optionalDeltas.get(id) ?? 0) + delta;
    if (next) this.optionalDeltas.set(id, next);
    else this.optionalDeltas.delete(id);
  }

  private isOptionalSubEventDisabled(slot: EventCheckoutSlot, subEvent: EventCheckoutOptionalSubEvent): boolean {
    if (this.isSlotBooked(slot)) return true;
    if (this.selectionsBySlotId.get(slot.id)?.optionalSubEventIds.has(subEvent.id)) return false;
    return this.isSlotUnavailable(slot) || this.optionalSubEventAvailableCount(subEvent) <= 0;
  }

  private selectionChanged(slot: EventCheckoutSlot): void {
    const original = this.originalOptionsBySlot.get(slot.id);
    const current = this.selectionsBySlotId.get(slot.id)?.optionalSubEventIds;
    if (current?.size) this.slotsWithOptions.add(slot.id);
    else this.slotsWithOptions.delete(slot.id);
    const unchanged = original === current || (original && current && original.size === current.size
      && [...current].every(id => original.has(id)));
    if (unchanged) this.changedSlotIds.delete(slot.id);
    else this.changedSlotIds.add(slot.id);
    this.refreshSlotRows(slot);
  }

  private hasSelectionChanges(): boolean {
    return this.changedSlotIds.size > 0;
  }

  private selectionOccupancyCounted(slot: EventCheckoutSlot): boolean {
    return this.selectionsBySlotId.get(slot.id)?.occupancyCounted === true;
  }

  private isActiveBasketItem(item: EventCheckoutBasketItem): boolean {
    return this.isActiveCheckoutStatus(item.status)
      && !this.isInactiveCheckoutResultState(item.resultState)
      && !this.isExpiredBasketItem(item);
  }

  private isActiveCheckoutStatus(status: EventCheckoutBasketItem['status'] | string | null | undefined): boolean {
    return status === 'draft'
      || status === 'confirmed'
      || status === 'waiting'
      || status === 'approval-pending'
      || status === 'approved'
      || status === 'pay';
  }

  private isInactiveCheckoutResultState(resultState: EventCheckoutBasketItem['resultState'] | string | null | undefined): boolean {
    return resultState === 'deleted' || resultState === 'succeeded';
  }

  private isExpiredBasketItem(item: EventCheckoutBasketItem): boolean {
    const expiresAtMs = Date.parse(`${item.expiresAtIso ?? ''}`.trim());
    return Number.isFinite(expiresAtMs) && expiresAtMs <= Date.now();
  }

  private async saveBasket(): Promise<void> {
    const state = this.popupState();
    if (!state || this.saving() || !this.hasSelectionChanges()) {
      return;
    }
    this.saving.set(true);
    this.errorMessage = '';
    this.refreshSelectionControls();
    try {
      if (state.selectionAdapter) {
        await state.selectionAdapter.saveSlots([...this.selectionsBySlotId.keys()]);
        if (this.popupState()?.id === state.id) this.store.close();
        return;
      }
      const request = this.buildCheckoutRequest(state.userId, state.record);
      const savedBasket = await this.eventsService.saveCheckoutBasket(request);
      if (this.popupState()?.id !== state.id) return;
      this.checkoutDraftStore.save({
        userId: state.userId,
        sourceId: state.record.id,
        eventTitle: state.record.title,
        eventTimeframe: state.record.timeframe,
        slotSourceId: request.slotSourceId ?? null,
        selectedDateKey: request.basketItems[0]?.selectedDateKey ?? this.selectedDateKey,
        optionalSubEventIds: request.optionalSubEventIds,
        acceptedPolicyIds: [],
        appliedPromoCodes: [...request.appliedPromoCodes],
        basketItems: request.basketItems,
        pricingSummaryRows: request.pricingSummaryRows,
        checkoutState: request.checkoutState,
        lineItems: request.lineItems,
        totalAmount: request.totalAmount,
        currency: request.currency,
        checkoutSessionId: null,
        expiresAtIso: request.basketItems[0]?.expiresAtIso ?? null,
        pendingReason: null,
        updatedAtMs: Date.now()
      });
      await state.onSave?.(savedBasket, request.basketItems);
      if (this.popupState()?.id !== state.id) return;
      this.changedSlotIds.clear();
      this.store.close();
    } catch (error) {
      if (this.popupState()?.id !== state.id) return;
      this.errorMessage = error instanceof Error && error.message.trim()
        ? error.message.trim()
        : 'Unable to save checkout basket.';
    } finally {
      if (!this.popupState() || this.popupState()?.id === state.id) {
        this.saving.set(false);
        this.refreshSelectionControls();
      }
    }
  }

  private buildCheckoutRequest(userId: string, record: SlotPickerRecord) {
    const { items, optionalSubEventIds } = this.buildBasketItems(record);
    const { lineItems, totalAmount, currency, pricingSummaryRows } = PricingBuilder.checkoutSummary(items, record.pricing?.currency, ':');
    return {
      userId,
      sourceId: record.id,
      slotSourceId: items[0]?.slotSourceId ?? null,
      optionalSubEventIds,
      assetSelections: [],
      acceptedPolicyIds: [],
      appliedPromoCodes: [...(this.popupState()?.checkoutBasket?.appliedPromoCodes ?? [])],
      basketItems: items,
      pricingSummaryRows,
      checkoutState: 'draft' as EventCheckoutState,
      lineItems,
      totalAmount,
      currency,
      pendingReason: null
    };
  }

  private buildBasketItems(record: SlotPickerRecord) {
    const optionalSubEventIds = new Set<string>();
    const nowIso = new Date().toISOString();
    const expiresAtIso = new Date(Date.now() + EventCheckoutSlotPickerPopupComponent.CHECKOUT_BASKET_TTL_MS).toISOString();
    const items: EventCheckoutBasketItem[] = [];
    for (const selection of this.selectionsBySlotId.values()) {
      const slot = selection.slot;
      const selectedDateKey = this.checkoutDateKey(slot.startAtIso);
      items.push({
        id: `event:${record.id}:${slot.id}`,
        kind: 'event',
        sourceId: record.id,
        slotSourceId: slot.id,
        slotTemplateId: slot.slotTemplateId ?? null,
        selectedDateKey,
        subEventId: null,
        resourceType: null,
        label: record.title,
        detail: slot.timeframe || record.timeframe || 'Main event',
        amount: slot.amount,
        currency: slot.currency,
        quantity: 1,
        status: 'draft',
        resultState: 'pending',
        pricingSummaryRows: slot.pricingSummaryRows ?? [],
        checkoutSessionId: null,
        createdAtIso: nowIso,
        updatedAtIso: nowIso,
        expiresAtIso
      });
      for (const subEvent of this.selectedOptionalSubEvents(slot)) {
        optionalSubEventIds.add(subEvent.id);
        const pricing = this.resolveOptionalSubEventPricing(subEvent);
        items.push({
          id: `subevent:${subEvent.id}:${slot.id}`,
          kind: 'sub_event',
          sourceId: record.id,
          slotSourceId: slot.id,
          slotTemplateId: slot.slotTemplateId ?? null,
          selectedDateKey,
          subEventId: subEvent.id,
          resourceType: null,
          label: subEvent.name,
          detail: subEvent.description || 'Optional sub event',
          amount: pricing.amount,
          currency: pricing.currency,
          quantity: 1,
          status: 'draft',
          resultState: 'pending',
          pricingSummaryRows: pricing.rows,
          checkoutSessionId: null,
          createdAtIso: nowIso,
          updatedAtIso: nowIso,
          expiresAtIso
        });
      }
    }
    return { items, optionalSubEventIds: [...optionalSubEventIds] };
  }

  private resolveOptionalSubEventPricing(
    subEvent: EventCheckoutOptionalSubEvent
  ): { amount: number; currency: string; rows: EventCheckoutPricingSummaryRow[] } {
    const amount = Math.max(0, Number(subEvent.amount) || 0);
    const currency = subEvent.currency || 'USD';
    return {
      amount,
      currency,
      rows: subEvent.pricingSummaryRows?.length
        ? subEvent.pricingSummaryRows
        : [{
            key: `subevent:${subEvent.id}:base`,
            label: subEvent.name || 'event.checkout.optional.sub.event',
            detail: null,
            amount,
            currency,
            multiplier: 1
          }]
    };
  }

  private slotFromBasketItem(
    record: SlotPickerRecord,
    item: EventCheckoutBasketItem,
    slotId: string,
    existing: EventSlotOccurrenceDTO | undefined
  ): EventCheckoutSlot {
    if (existing) {
      return {
        id: existing.id,
        parentEventId: existing.parentEventId || record.id,
        slotSourceId: existing.id,
        slotTemplateId: existing.slotTemplateId ?? null,
        title: existing.title || record.title,
        timeframe: existing.timeframe || item.detail,
        startAtIso: existing.startAtIso,
        endAtIso: existing.endAtIso,
        capacityTotal: existing.capacityTotal,
        acceptedMembers: existing.acceptedMembers,
        pendingMembers: existing.pendingMembers,
        availableSlots: Math.max(0, existing.capacityTotal - existing.acceptedMembers - existing.pendingMembers),
        amount: item.amount,
        currency: item.currency,
        pricingSummaryRows: item.pricingSummaryRows ?? []
      };
    }
    return {
      id: slotId,
      parentEventId: record.id,
      slotSourceId: slotId,
      slotTemplateId: item.slotTemplateId ?? null,
      title: record.title,
      timeframe: item.detail,
      startAtIso: item.selectedDateKey ? `${item.selectedDateKey}T00:00:00.000Z` : record.startAtIso,
      endAtIso: item.selectedDateKey ? `${item.selectedDateKey}T23:59:59.000Z` : record.endAtIso,
      capacityTotal: 0,
      acceptedMembers: 0,
      pendingMembers: 0,
      availableSlots: 0,
      amount: item.amount,
      currency: item.currency,
      pricingSummaryRows: item.pricingSummaryRows ?? []
    };
  }

  private refreshSlotQuery(): void {
    this.basketPage = undefined;
    this.header = this.popupModel();
    this.slotListQuery = this.buildSlotListQuery();
    this.cdr.markForCheck();
  }

  private refreshMonthQuery(): void {
    this.header = this.popupModel();
    this.monthListQuery = this.buildMonthListQuery();
    this.cdr.markForCheck();
  }

  private buildSlotListQuery(): Partial<ListQuery<SlotPickerFilters>> {
    return {
      cursor: null,
      filters: {
        dateKey: this.selectedDateKey,
        view: this.basketMode ? 'basket' : 'day',
        revision: this.queryRevision
      }
    };
  }

  private hydrateInitialSelection(
    record: SlotPickerRecord,
    basket: EventCheckoutBasket | null,
    selectedDateKey: string | null
  ): string {
    this.upcomingSlotsById.clear();
    const availableDays = new Set<string>();
    let earliest = '';
    record.upcomingSlots?.forEach(slot => {
      if (!this.upcomingSlotsById.has(slot.id)) this.upcomingSlotsById.set(slot.id, slot);
      const date = this.checkoutDateKey(slot.startAtIso);
      if (date) {
        availableDays.add(date);
        if (!earliest || date < earliest) earliest = date;
      }
    });
    const selectedDays = this.hydrateSelectionsFromBasket(record, basket);
    const validDay = (key?: string | null) => {
      const day = key?.slice(0, 10);
      return day && (availableDays.has(day) || selectedDays.has(day) || (!availableDays.size && UiDateUtils.isIsoDate(day))) ? day : '';
    };
    return validDay(selectedDateKey) || validDay(basket?.selectedDateKey)
      || selectedDays.values().next().value || earliest || this.todayKey();
  }

  private buildMonthListQuery(): Partial<ListQuery<SlotPickerMonthFilters>> {
    const anchor = this.monthStart(this.selectedDateKey);
    return {
      anchorDate: anchor,
      rangeStart: this.monthStart(anchor),
      rangeEnd: this.monthEnd(anchor),
      filters: {
        anchor,
        revision: this.queryRevision
      }
    };
  }

  private close(event?: Event): void {
    event?.preventDefault();
    event?.stopPropagation();
    if (this.saving()) {
      return;
    }
    this.store.close();
  }

  private formatRecordRange(record: SlotPickerRecord | null): string {
    if (!record) {
      return '';
    }
    const timeframe = record.timeframe?.trim() || this.formatDateGroup(record.startAtIso);
    const range = this.formatRecordDateRange(record);
    return range ? `${timeframe} • ${range}` : timeframe;
  }

  private formatRecordDateRange(record: SlotPickerRecord): string {
    const start = UiDateUtils.isoLocalDateTimeToDate(record.startAtIso);
    const end = UiDateUtils.isoLocalDateTimeToDate(record.endAtIso);
    if (!start || !end) {
      return '';
    }
    if (start.toDateString() === end.toDateString()) {
      return formatCheckoutSlotDate(start);
    }
    const startLabel = start.getFullYear() === end.getFullYear() ? UiDateUtils.shortMonthDayLabel(start) : formatCheckoutSlotDate(start);
    return `${startLabel} - ${formatCheckoutSlotDate(end)}`;
  }

  private formatDateGroup(value: string): string {
    const parsed = UiDateUtils.isoLocalDateTimeToDate(value);
    return parsed
      ? formatCheckoutSlotDate(parsed)
      : value.slice(0, 10);
  }

  private monthStart(dateKey: string): string {
    const date = this.parseDateKey(dateKey) ?? new Date();
    return this.dateKey(new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1)));
  }

  private monthEnd(dateKey: string): string {
    const date = this.parseDateKey(dateKey) ?? new Date();
    return this.dateKey(new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)));
  }

  private todayKey(): string {
    return this.dateKey(new Date());
  }

  private parseDateKey(value: string): Date | null {
    return UiDateUtils.isIsoDate(value) ? new Date(value.trim() + 'T00:00:00Z') : null;
  }

  private checkoutDateKey(value: string | null | undefined): string {
    const date = UiDateUtils.parseDate(value);
    return date ? this.dateKey(date) : '';
  }

  private dateKey(value: Date): string {
    return value.toISOString().slice(0, 10);
  }

  private sortableDateMs(value: string | null | undefined): number {
    const ms = Date.parse(`${value ?? ''}`.trim());
    return Number.isFinite(ms) ? ms : 0;
  }
}
