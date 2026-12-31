import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import {
  type RatingSnapshot,
  type AppMenuItemSelectEvent,
  type AppMenuItem,
  type CardMenuRequestEvent,
  PairCardComponent,
  type CardProfileViewData,
  type AppMenuRateConfig,
  SingleCardComponent,
  type CardBadgeConfig,
  type ImageCardData,
  type PairCardData,
  type SmartListItemMenuRequest,
  type SingleCardData
} from '@fssrepository/myscoutee-components';
import { ratingCriteriaFor } from '../../../../../shared/core/contracts/affinity/rating-snapshot';

import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  SimpleChanges,
  ViewEncapsulation, inject
} from '@angular/core';

import type { ActivityRateDTO } from '../../../../../shared/core/contracts/common/activity.interface';
import type * as ContractTypes from '../../../../../shared/core/contracts';

import {
  ActivityRatePairCardConverter,
  ActivityRateSingleCardConverter,
  ActivityRateMenuConverter,
  ActivityRateMenuSelectionConverter,
  isActivityRatePairCardRow
} from '../../../../../shared/ui/converters';
import { ActivitiesRateEditorPresenter } from './activities-rate-editor.presenter';
import { ActivitiesRateBlink } from './activities-rate-blink.presenter';
import {
  animateActivitiesRateEditorScrollTo
} from './activities-rate-motion.presenter';
import {
  activitiesRateHasOwnRating,
  activitiesRateOwnRatingValue,
  matchesActivitiesRateFilter,
  normalizeActivitiesRateScore,
  pendingActivitiesRateDirectionAfterRating
} from './activities-rate-state.presenter';
export interface ActivitiesRateTemplateContext {
  getActiveUserGender: () => 'woman' | 'man';
  getRateItem: (row: ImageCardData) => ActivityRateDTO | null;
  getDisplayedDirection: (item: ActivityRateDTO) => ActivityRateDTO['direction'];
  isSelectedActivityRateRow: (row: ImageCardData) => boolean;
  isActivityRateBlinking: (row: ImageCardData) => boolean;
  normalizeRateScore: (value: number) => number;
  hasOwnRating: (item: ActivityRateDTO) => boolean;
  getActivityRateMenuItems: (row: ImageCardData) => readonly AppMenuItem<string, unknown>[];
  isFullscreenPaginationAnimating: () => boolean;
}

@Component({
  selector: 'app-activities-rate-template',
  standalone: true,
  imports: [SingleCardComponent, PairCardComponent],
  templateUrl: './activities-rate-template.component.html',
  styleUrl: './activities-rate-template.component.scss',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ActivitiesRateTemplateComponent implements OnChanges {
  private readonly i18n = inject(I18nService);


  @Input() row: ImageCardData | null = null;
  @Input() groupLabel: string | null = null;
  @Input() presentation: SingleCardData['presentation'] | PairCardData['presentation'] = 'list';
  @Input() state: SingleCardData['state'] | PairCardData['state'] = 'default';
  @Input() context: ActivitiesRateTemplateContext | null = null;
  @Input() openMenu: ((request: SmartListItemMenuRequest) => void) | null = null;
  @Input() cardRevision: string | number = 0;
  @Input() imagesEnabled = true;

  @Output() readonly detailClick = new EventEmitter<CardProfileViewData>();

  protected pairCard: PairCardData | null = null;
  protected singleCard: SingleCardData | null = null;

  protected showSplitHandle = true;

  ngOnChanges(changes: SimpleChanges): void {
    if (
      changes['row']
      || changes['groupLabel']
      || changes['presentation']
      || changes['state']
      || changes['context']
      || changes['cardRevision']
    ) {
      this.rebuildCards();
    }
  }

  protected onMenuRequest(event: CardMenuRequestEvent<SingleCardData | PairCardData>): void {
    const row = this.row;
    const context = this.context;
    if (!row || !context || !this.openMenu) {
      return;
    }
    const items = context.getActivityRateMenuItems(row);
    if (items.length === 0) {
      return;
    }
    this.openMenu({
      id: row.id,
      items,
      triggerElement: event.triggerElement,
      panelMode: 'dock'
    });
  }

  protected onDetailClick(event: CardProfileViewData): void {
    this.detailClick.emit(event);
  }

  private rebuildCards(): void {
    const row = this.row;
    const context = this.context;
    if (!row || !context) {
      this.pairCard = null;
      this.singleCard = null;
      return;
    }

    // One current DTO snapshot per card; badge helpers must not repeatedly
    // clone/project the entire user rating collection.
    const item = context.getRateItem(row);
    const pair = isActivityRatePairCardRow(row);
    this.showSplitHandle = !pair || !context.isFullscreenPaginationAnimating();
    const options = {
      groupLabel: this.groupLabel,
      presentation: this.presentation,
      state: this.state,
      displayedDirection: this.displayedDirectionForRow(row, context, item),
      activeUserGender: context.getActiveUserGender(),
      badge: this.activityRateBadgeConfig(row, context, item, pair)
    };

    this.pairCard = pair ? ActivityRatePairCardConverter.convert(row, options) : null;
    this.singleCard = pair ? null : ActivityRateSingleCardConverter.convert(row, options);
  }

  private activityRateBadgeConfig(
    row: ImageCardData,
    context: ActivitiesRateTemplateContext,
    item: ActivityRateDTO | null,
    pair: boolean
  ): CardBadgeConfig {
    const fullscreen = this.presentation === 'fullscreen';
    const pending = !!item && !context.hasOwnRating(item);
    const value = item ? activitiesRateOwnRatingValue(item)
      : Number.isFinite(row.scoreGiven) && Number(row.scoreGiven) > 0 ? context.normalizeRateScore(Number(row.scoreGiven)) : 0;
    const label = value > 0 ? String(Math.round(value * 100) / 100) : '';
    const rate = this.i18n.translate('profile.impressions.rate.label');
    return {
      label: pending && label ? `${rate} ${label}` : label || rate,
      ariaLabel: this.i18n.translate(pending ? 'rating.add' : 'rating.edit'),
      active: fullscreen || context.isSelectedActivityRateRow(row),
      pending,
      blink: context.isActivityRateBlinking(row),
      action: fullscreen ? 'none' : 'menu',
      layout: pair ? (fullscreen ? 'pair-overlap' : 'between') : 'floating'
    };
  }

  private displayedDirectionForRow(
    row: ImageCardData,
    context: ActivitiesRateTemplateContext,
    item: ActivityRateDTO | null
  ): ActivityRateDTO['direction'] {
    if (item) {
      return context.getDisplayedDirection(item);
    }
    if (row.displayedDirection === 'received' || row.displayedDirection === 'mutual' || row.displayedDirection === 'met') {
      return row.displayedDirection;
    }
    if (row.direction === 'received' || row.direction === 'mutual' || row.direction === 'met') {
      return row.direction;
    }
    return 'given';
  }
}

interface ActivitiesRatesControllerDeps {
  isWork?: () => boolean;
  campaignMenuItems?: (row: ActivityRateDTO | null) => readonly AppMenuItem<string, unknown>[];
  getActiveUserGender: () => 'woman' | 'man';
  getActivitiesPrimaryFilter: () => ContractTypes.ActivitiesPrimaryFilter;
  preferencesOnly: () => boolean;
  getRateRowById: (id: string) => ImageCardData | null;
  getRateItem: (id: string, suggestedPeerId?: string) => ActivityRateDTO | null;
  getSmartListCursorItem: () => ImageCardData | null;
  getActivitiesListScrollElement: () => HTMLElement | null;
  getPaginationMenuHeight: () => number;
  isPaginationMenuTarget: (target: EventTarget | null | undefined) => boolean;
  isMobileView: () => boolean;
  shouldShowFullscreenToggle: () => boolean;
  isFullscreenPaginationAnimating: () => boolean;
  getRatingScale: () => readonly number[];
  getSelectedRateId: () => string | null;
  setSelectedRateId: (value: string | null) => void;
  getFullscreenMode: () => boolean;
  setFullscreenMode: (value: boolean) => void;
  setSelectedRateIdInContext: (value: string | null) => void;
  recordActivityRate: (item: ActivityRateDTO, score: number, direction: ActivityRateDTO['direction'], snapshot?: RatingSnapshot) => void;
  syncVisibleRateItem: (item: ActivityRateDTO) => void;
  refreshRateCards: (rowId: string) => void;
  markForCheck: () => void;
  runAfterNextPaint: (task: () => void) => void;
}

export class ActivitiesRatesController {
  private static readonly SCORE_SELECTION_DOCK_GUARD_MS = 220;
  private static readonly SLIDE_MS = 180;
  private closeTimer: ReturnType<typeof setTimeout> | null = null;
  private liftFrame: number | null = null;
  private restoreSnap: (() => void) | null = null;
  private readonly blink = new ActivitiesRateBlink(task => this.deps.runAfterNextPaint(task), id => this.deps.refreshRateCards(id));
  private destroyed = false;

  readonly templateContext: ActivitiesRateTemplateContext = {
    getActiveUserGender: () => this.deps.getActiveUserGender(),
    getRateItem: row => this.rateItemForRow(row),
    getDisplayedDirection: item => this.displayedDirection(item),
    isSelectedActivityRateRow: row => this.isSelectedRow(row),
    isActivityRateBlinking: row => this.isBlinking(row),
    normalizeRateScore: value => this.normalizeScore(value),
    hasOwnRating: item => this.hasOwnRating(item),
    getActivityRateMenuItems: row => this.activityRateMenuItems(row),
    isFullscreenPaginationAnimating: () => this.deps.isFullscreenPaginationAnimating()
  };

  private readonly rateEditorPresenter: ActivitiesRateEditorPresenter;
  private selectedListRateRow: ImageCardData | null = null;
  private suppressDockCloseUntilMs = 0;
  constructor(private readonly deps: ActivitiesRatesControllerDeps) {
    this.rateEditorPresenter = new ActivitiesRateEditorPresenter({
      getRatingLabel: () => this.deps.isWork?.() ? 'campaign.interest' : 'affinity',
      getFocusedRow: () => this.isFullscreenModeActive()
        ? this.currentFullscreenRow()
        : this.selectedRow(),
      isFullscreenModeActive: () => this.isFullscreenModeActive(),
      isEditorClosing: () => this.isEditorClosing(),
      isEditorOpen: () => this.isEditorOpen(),
      getRatingScale: () => this.deps.getRatingScale(),
      getOwnRatingValue: row => this.ownRatingValue(row)
    });
  }

  ratingBarConfig(): AppMenuRateConfig {
    const row = this.isFullscreenModeActive() ? this.currentFullscreenRow() : this.selectedRow();
    return {
      subjectKey: row?.id,
      criteriaDefinition: ratingCriteriaFor(row?.ratingDomain),
      ratingSnapshot: row ? this.rateItemForRow(row)?.ratingSnapshot : undefined,
      ...this.rateEditorPresenter.barConfig(),
      blinkOnSelect: false,
      animation: this.blink.barActive ? 'blink' : 'default'
    };
  }

  private ratingMenuConfig(row: ImageCardData, item: ActivityRateDTO | null): AppMenuRateConfig {
    return {
      subjectKey: row.id,
      criteriaDefinition: ratingCriteriaFor(row?.ratingDomain),
      ratingSnapshot: item?.ratingSnapshot,
      scale: this.deps.getRatingScale(),
      guideFields: { slider: 'rating-input', action: 'rating-save' },
      readonly: false,
      label: this.deps.isWork?.() ? 'campaign.interest' : 'affinity',
      actionLabel: 'save',
      blinkOnSelect: false,
      animation: this.blink.barActive ? 'blink' : 'default',
      dock: null
    };
  }

  activityRateMenuItems(row: ImageCardData): readonly AppMenuItem<string, unknown>[] {
    const item = this.rateItemForRow(row);
    return [...ActivityRateMenuConverter.convert({
      menu: 'activity-rate-card',
      id: row.id,
      value: activitiesRateOwnRatingValue(item),
      ratingBarConfig: this.ratingMenuConfig(row, item)
    }), ...(this.deps.campaignMenuItems?.(item) ?? [])];
  }

  handleMenuSelect(event: AppMenuItemSelectEvent<string, unknown>): boolean {
    const selection = ActivityRateMenuSelectionConverter.convert(event);
    if (!selection) {
      return false;
    }
    this.setOwnRatingForRowId(selection.rowId, selection.value, selection.ratingSnapshot);
    return true;
  }

  ratingBarValue(): number {
    return this.rateEditorPresenter.selectedValue();
  }

  openEditor(row: ImageCardData, event?: Event): void {
    event?.stopPropagation();
    if (this.selectedRateId() === row.id && !this.isEditorClosing()) {
      this.clearEditorState();
      return;
    }
    this.cancelEditorCloseTransition();
    const target = event?.target;
    const frame = target instanceof Element ? target.closest<HTMLElement>('[data-activity-rate-row-id]') : null;
    this.selectedListRateRow = row;
    this.setSelectedRateId(row.id);
    this.cancelEditorLiftAnimation();
    this.deps.runAfterNextPaint(() => {
      if (this.destroyed || !this.isEditorOpen() || this.selectedRateId() !== row.id) {
        return;
      }
      this.smoothRevealSelectedRateRowWhenNeeded(row.id, frame);
    });
  }

  closeEditorFromUserScroll(event?: Event): void {
    const target = event?.target;
    if (this.deps.isPaginationMenuTarget(target)) {
      return;
    }
    if (!this.isEditorOpen()) {
      return;
    }
    this.clearEditorState();
  }

  isEditorOpen(): boolean {
    if (this.isFullscreenModeActive()) {
      return true;
    }
    return this.deps.getActivitiesPrimaryFilter() === 'rates'
      && !!this.selectedRateId()
      && !this.isEditorClosing();
  }

  isEditorClosing(): boolean {
    return this.closeTimer !== null;
  }

  isSelectedRow(row: ImageCardData): boolean {
    return this.isEditorOpen() && this.selectedRateId() === row.id;
  }

  setSelectedOwnRating(score: number, snapshot?: RatingSnapshot): void {
    const row = this.isFullscreenModeActive()
      ? this.currentFullscreenRow()
      : this.selectedRow();
    if (!row) {
      return;
    }
    this.recordOwnRatingForRow(row, score, true, snapshot);
  }

  setOwnRatingForRowId(rowId: string, score: number, snapshot?: RatingSnapshot): void {
    const normalizedRowId = rowId.trim();
    if (!normalizedRowId) {
      return;
    }
    const row = this.deps.getRateRowById(normalizedRowId)
      ?? (this.selectedListRateRow?.id === normalizedRowId ? this.selectedListRateRow : null);
    if (!row) {
      return;
    }
    this.recordOwnRatingForRow(row, score, false, snapshot);
  }

  private recordOwnRatingForRow(
    row: ImageCardData,
    score: number,
    syncSelectedEditor: boolean,
    snapshot?: RatingSnapshot
  ): void {
    if (!Number.isFinite(score)) return;
    const rateItem = this.rateItemForRow(row);
    if (!rateItem) {
      return;
    }
    const normalized = this.normalizeScore(score);
    if (syncSelectedEditor) {
      this.holdDockOpenForScoreSelection();
      this.setSelectedRateId(row.id);
    }
    const direction = pendingActivitiesRateDirectionAfterRating(rateItem) ?? rateItem.direction;
    this.deps.recordActivityRate(
      rateItem,
      normalized,
      direction,
      snapshot
    );
    // Keep the suggestion's visible card and cursor until the next query. Its badge now reads the single vote.
    if (row.mode !== 'pair' || row.direction !== 'received') {
      this.deps.syncVisibleRateItem(this.rateItemForRow(row) ?? {
        ...rateItem,
        direction,
        scoreGiven: normalized,
        ratingSnapshot: snapshot
      });
    }
    this.blink.trigger(row.id);
    if (syncSelectedEditor) {
      this.closeEditorAfterScoreCommit();
    }
  }

  clearEditorState(): void {
    const selected = this.selectedRateId();
    if (!selected || this.isFullscreenModeActive() || this.isSuppressingDockClose() || this.isEditorClosing()) return;
    this.cancelEditorLiftAnimation();
    this.closeTimer = setTimeout(() => {
      this.closeTimer = null;
      if (this.selectedRateId() === selected) this.setSelectedRateId(null);
    }, ActivitiesRatesController.SLIDE_MS);
  }

  destroy(): void {
    this.destroyed = true;
    this.cancelEditorCloseTransition();
    this.cancelEditorLiftAnimation();
    this.blink.destroy();
  }

  isBlinking(row: ImageCardData): boolean {
    return this.blink.active(row.id);
  }

  currentFullscreenRow(): ImageCardData | null {
    if (!this.isFullscreenModeActive()) {
      return null;
    }
    return this.deps.getSmartListCursorItem();
  }

  toggleFullscreenMode(event: Event): void {
    event.stopPropagation();
    if (!this.deps.shouldShowFullscreenToggle()) {
      return;
    }
    if (this.deps.getFullscreenMode()) {
      this.disableFullscreenMode();
      return;
    }
    this.resetEditorStateForFullscreenEntry();
    this.deps.setFullscreenMode(true);
    // Initialize the bar with the view. SmartList's stateChange synchronizes any
    // subsequent cursor adjustment to the first visible list row.
    this.syncFullscreenSelection();
    this.deps.markForCheck();
  }

  disableFullscreenMode(): void {
    if (!this.deps.getFullscreenMode()) {
      return;
    }
    this.deps.setFullscreenMode(false);
    this.deps.setSelectedRateIdInContext(this.selectedRateId());
    this.deps.markForCheck();
    // The list remains mounted at its own scroll position. Switching views
    // must not launch a second scroll/reveal animation after the first paint.
  }

  syncFullscreenSelection(): void {
    if (!this.deps.getFullscreenMode()) {
      return;
    }
    const currentRow = this.currentFullscreenRow();
    if (!currentRow) {
      this.selectedListRateRow = null;
      this.setSelectedRateId(null);
      return;
    }
    this.selectedListRateRow = currentRow;
    this.setSelectedRateId(currentRow.id);
  }

  matchesFilter(item: ActivityRateDTO, filter: ContractTypes.RateFilterKey): boolean {
    return matchesActivitiesRateFilter(item, filter, this.deps.preferencesOnly());
  }

  displayedDirection(item: ActivityRateDTO): ActivityRateDTO['direction'] {
    return item.direction;
  }

  selectedRow(): ImageCardData | null {
    const selectedRateId = this.selectedRateId();
    const fromVisibleRows = selectedRateId ? this.deps.getRateRowById(selectedRateId) : null;
    if (fromVisibleRows) {
      this.selectedListRateRow = fromVisibleRows;
      return fromVisibleRows;
    }
    return this.selectedListRateRow && this.selectedListRateRow.id === selectedRateId
      ? this.selectedListRateRow
      : null;
  }

  normalizeScore(value: number): number {
    return normalizeActivitiesRateScore(value);
  }

  hasOwnRating(item: ActivityRateDTO): boolean {
    return activitiesRateHasOwnRating(item);
  }

  ownRatingValue(row: ImageCardData): number {
    return activitiesRateOwnRatingValue(this.rateItemForRow(row));
  }

  isFullscreenModeActive(): boolean {
    return this.deps.shouldShowFullscreenToggle() && this.deps.getFullscreenMode();
  }

  private cancelEditorCloseTransition(): void {
    if (this.closeTimer !== null) clearTimeout(this.closeTimer);
    this.closeTimer = null;
  }

  private holdDockOpenForScoreSelection(): void {
    this.suppressDockCloseUntilMs = Date.now() + ActivitiesRatesController.SCORE_SELECTION_DOCK_GUARD_MS;
    this.cancelEditorCloseTransition();
  }

  private isSuppressingDockClose(): boolean {
    return Date.now() < this.suppressDockCloseUntilMs;
  }

  private closeEditorAfterScoreCommit(): void {
    if (this.isFullscreenModeActive()) {
      return;
    }
    this.suppressDockCloseUntilMs = 0;
    this.clearEditorState();
  }

  private cancelEditorLiftAnimation(): void {
    if (this.liftFrame !== null) globalThis.cancelAnimationFrame(this.liftFrame);
    this.liftFrame = null;
    this.restoreSnap?.();
    this.restoreSnap = null;
  }

  private smoothRevealSelectedRateRowWhenNeeded(rowId: string, frame: HTMLElement | null): void {
    const scroll = this.deps.getActivitiesListScrollElement();
    if (!scroll) return;
    const card = frame?.dataset['activityRateRowId'] === rowId && scroll.contains(frame)
      ? frame : scroll.querySelector<HTMLElement>(`[data-activity-rate-row-id="${CSS.escape(rowId)}"]`);
    if (!card) return;
    // SmartList stretches the grid shell to the tallest card in the row.
    const shell = card.closest<HTMLElement>('[data-smart-list-index]') ?? card;
    const dock = Math.max(72, this.deps.getPaginationMenuHeight());
    const limit = scroll.getBoundingClientRect().bottom - dock - (this.deps.isMobileView() ? 6 : 8);
    const delta = shell.getBoundingClientRect().bottom - limit;
    if (delta <= 0.5) return;
    const snap = scroll.style.scrollSnapType;
    scroll.style.scrollSnapType = 'none';
    this.restoreSnap = () => { scroll.style.scrollSnapType = snap; };
    animateActivitiesRateEditorScrollTo(scroll, scroll.scrollTop + delta, ActivitiesRatesController.SLIDE_MS,
      frameId => { this.liftFrame = frameId; }, () => this.cancelEditorLiftAnimation());
  }

  private resetEditorStateForFullscreenEntry(): void {
    this.cancelEditorCloseTransition();
    this.cancelEditorLiftAnimation();
    // Both views share the existing selection; clearing and reselecting it
    // would rebuild the selected card solely because presentation changed.
  }

  private selectedRateId(): string | null {
    return this.deps.getSelectedRateId();
  }

  private setSelectedRateId(value: string | null): void {
    const previousValue = this.deps.getSelectedRateId();
    if (!value) {
      this.selectedListRateRow = null;
    }
    if (previousValue === value) {
      return;
    }
    this.deps.setSelectedRateId(value);
    this.deps.setSelectedRateIdInContext(value);
    // Selection only changes the old and new row's active badge. Keep the
    // retained list cards intact when switching presentation or cursor.
    if (previousValue) this.deps.refreshRateCards(previousValue);
    if (value) this.deps.refreshRateCards(value);
  }

  private rateItemForRow(row: ImageCardData): ActivityRateDTO | null {
    const peer = row.mode === 'pair' && row.direction === 'received' ? row.userId : undefined;
    return this.deps.getRateItem(row.id, peer ?? undefined);
  }
}
