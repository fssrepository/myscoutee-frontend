import {
  type DateRangeDto as SharedDateRangeDto,
  UiDateUtils,
  AppMenuComponent,
  DateInputComponent,
  type DateInputModel,
  LocationInputComponent,
  type LocationInputConfig,
  type AppMenuItem,
  type AppMenuItemSelectEvent,
  type AppMenuPalette,
  type AppMenuTrigger,
  PopupComponent,
  type PopupControl,
  type PopupMenuSelectEvent,
  type PopupModel,
  I18nPipe
} from '@fssrepository/myscoutee-components';

import { CommonModule } from '@angular/common';
import { computed, input, signal, Component, ElementRef, EventEmitter, Input, OnChanges, Output, ViewChild, ChangeDetectionStrategy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { PricingBuilder } from '../../../shared/core/base/builders';
import type * as ContractTypes from '../../../shared/core/contracts';

import { PricingEditorInputComponent, type PricingEditorConfig } from '../../../shared/ui';

export type EventSubeventStageFormModeClass = 'subevent-mode-mandatory' | 'subevent-mode-optional';
export type EventSubeventStageInsertPlacement = 'before' | 'during' | 'after';
export type EventSubeventTournamentLeaderboardType = 'Score' | 'Fifa';
export type EventSubeventStageTimingInputMode = 'range' | 'duration';

export interface EventSubeventStageInsertOption {
  id: string;
  label: string;
  description: string;
  icon: string;
  palette: AppMenuPalette;
}

type EventSubeventStageFormMenuContext =
  | { menu: 'optional'; optional: boolean }
  | { menu: 'insert-placement'; placement: EventSubeventStageInsertPlacement }
  | { menu: 'insert-target'; targetId: string | null }
  | { menu: 'leaderboard-type'; leaderboardType: EventSubeventTournamentLeaderboardType }
  | { menu: 'save' };

export interface EventSubeventStageFormPopupView {
  open: boolean;
  parentTitle: string;
  title: string;
  readOnly: boolean;
  canSave: boolean;
  invalidName: boolean;
  invalidDescription: boolean;
  showOptionalToggle: boolean;
  modeClass: EventSubeventStageFormModeClass;
  modeIcon: string;
  slotBoundTiming: boolean;
  timingSummaryTitle: string;
  timingSummaryText: string;
  timingSummaryMeta: string;
  timingInputMode?: EventSubeventStageTimingInputMode;
  dateInput?: DateInputModel;
  showInsertControls: boolean;
  showDuringInsertPlacement: boolean;
  insertPlacement: EventSubeventStageInsertPlacement;
  insertTargetId: string | null;
  insertOptions: ReadonlyArray<EventSubeventStageInsertOption>;
  showTournamentFields: boolean;
  tournamentLeaderboardTypeOptions: readonly EventSubeventTournamentLeaderboardType[];
  tournamentLeaderboardTypeValue: EventSubeventTournamentLeaderboardType;
  tournamentLeaderboardTypeClass: string;
  tournamentLeaderboardTypeIcon: string;
  tournamentEstimatedGroupCountLabel: string;
}

export interface EventSubeventStageFormModel {
  name: string;
  description: string;
  location: string;
  dateRange?: SharedDateRangeDto;
  offsetMinutes?: number;
  durationMinutes?: number;
  optional: boolean;
  pricing?: ContractTypes.PricingConfig | null;
  capacityMin: number;
  capacityMax: number;
  tournamentGroupCapacityMin?: number;
  tournamentGroupCapacityMax?: number;
  tournamentLeaderboardType?: EventSubeventTournamentLeaderboardType;
  tournamentAdvancePerGroup?: number;
}

export interface EventSubeventStageFormSubmit {
  sourceEvent: Event;
  model: EventSubeventStageFormModel;
  insertPlacement: EventSubeventStageInsertPlacement;
  insertTargetId: string | null;
}

@Component({
  selector: 'app-event-subevent-stage-form-popup',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    MatIconModule,
    MatFormFieldModule,
    MatInputModule,
    AppMenuComponent,
    PopupComponent,
    DateInputComponent,
    LocationInputComponent,
    PricingEditorInputComponent,
    I18nPipe
  ],
  templateUrl: './event-subevent-stage-form-popup.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./event-subevent-stage-form-popup.component.scss']
})
export class EventSubeventStageFormPopupComponent implements OnChanges {
  readonly view = input<EventSubeventStageFormPopupView>(this.defaultView());
  @Input() model: EventSubeventStageFormModel = {
    name: '',
    description: '',
    location: '',
    dateRange: { startAt: '', endAt: '', precision: 'minute' },
    offsetMinutes: 0,
    durationMinutes: 60,
    optional: false,
    pricing: null,
    capacityMin: 0,
    capacityMax: 0
  };

  @Output() readonly save = new EventEmitter<EventSubeventStageFormSubmit>();
  @Output() readonly cancelled = new EventEmitter<Event>();

  @ViewChild('nameInput') private nameInput?: ElementRef<HTMLInputElement>;
  @ViewChild('descriptionInput') private descriptionInput?: ElementRef<HTMLTextAreaElement>;

  protected readonly draftModel = signal<EventSubeventStageFormModel>(this.cloneModel(this.model));
  protected readonly draftInsertPlacement = signal<EventSubeventStageInsertPlacement>('after');
  protected readonly draftInsertTargetId = signal<string | null>(null);
  private lastModelInput: EventSubeventStageFormModel | null = null;
  private lastOpen = false;

  protected readonly subeventPricingEditorConfig: PricingEditorConfig = {
    context: 'subevent',
    presentation: 'popup-summary',
    allowSlotFeatures: false,
    showAudienceSection: false
  };
  protected readonly subeventLocationInputConfig: LocationInputConfig = {
    label: 'location',
    placeholder: 'event.editor.subevents.location.placeholder',
    mapMode: 'search',
    mapAriaLabel: 'event.editor.subevents.location.map.aria'
  };
  ngOnChanges(): void {
    this.syncDraftFromInputs();
  }

  private readonly optional = computed(() => this.draftModel().optional);
  protected readonly stagePopupModel = computed<PopupModel<EventSubeventStageFormMenuContext>>(() => {
    return {
      title: this.view().title,
      subtitle: this.view().parentTitle || null,
      ariaLabel: this.view().title,
      closeAriaLabel: 'event.editor.subevents.form.close.aria',
      closeOnBackdrop: true,
      size: 'wide',
      height: 'full',
      headerTone: 'accent',
      bodyLayout: 'fill',
      backdropTone: 'dim',
      headerControls: this.stagePopupHeaderControls(),
      onClose: event => this.cancelled.emit(event),
      onMenuSelect: event => this.onStagePopupMenuSelect(event)
    };
  });

  private stagePopupHeaderControls(): readonly PopupControl<EventSubeventStageFormMenuContext>[] {
    const controls: PopupControl<EventSubeventStageFormMenuContext>[] = [{
      kind: 'menu',
      id: 'subevent-mode',
      menuKind: 'select',
      trigger: this.stageModeTrigger(),
      items: this.view().showOptionalToggle ? this.optionalMenuItems() : [],
      panelAlign: 'end'
    }];
    if (!this.view().readOnly) {
      controls.push({
        kind: 'menu',
        id: 'subevent-save',
        guideFieldId: 'subevent-save',
        menuKind: 'inline',
        items: this.stageSaveMenuItems(),
        closeOnSelect: false
      });
    }
    return controls;
  }

  private stageModeTrigger(): AppMenuTrigger {
    if (this.view().showOptionalToggle) {
      return this.optionalMenuTrigger();
    }
    return {
      label: 'mandatory',
      icon: 'lock',
      palette: 'red',
      ariaLabel: 'event.editor.subevents.mandatory.aria',
      layout: 'pill',
      trailingIcon: '',
      disabled: true
    };
  }

  private stageSaveMenuItems(): readonly AppMenuItem<string, EventSubeventStageFormMenuContext>[] {
    const canSave = this.canSaveCurrentModel();
    return [{
      id: 'subevent-save',
      icon: 'done',
      kind: 'action',
      palette: canSave ? 'green' : 'danger',
      disabled: false,
      ariaLabel: 'event.editor.subevents.save.aria',
      context: { menu: 'save' }
    }];
  }

  private onStagePopupMenuSelect(event: PopupMenuSelectEvent<EventSubeventStageFormMenuContext>): void {
    if (event.itemSelect.context?.menu === 'save') {
      this.syncTextDraftFromElements();
      if (!this.canSaveCurrentModel()) {
        return;
      }
      this.save.emit({
        sourceEvent: event.itemSelect.sourceEvent,
        model: this.normalizedDraftModel(),
        insertPlacement: this.draftInsertPlacement(),
        insertTargetId: this.draftInsertTargetId()
      });
      return;
    }
    this.onStageFormMenuSelect(event.itemSelect);
  }

  protected trackByInsertOption(_: number, option: { id: string }): string {
    return option.id;
  }

  protected readonly canSaveCurrentModel = computed<boolean>(() => {
    return !this.view().readOnly
      && !this.invalidName()
      && !this.invalidDescription()
      && (this.usesDurationInput()
        ? this.positiveInteger(this.draftModel().durationMinutes) > 0
        : this.hasText(this.draftModel().dateRange?.startAt) && this.hasText(this.draftModel().dateRange?.endAt));
  });

  protected readonly invalidName = computed(() => !this.hasText(this.draftModel().name));
  protected readonly invalidDescription = computed(() => !this.hasText(this.draftModel().description));

  protected optionalMenuTrigger(): AppMenuTrigger {
    return {
      label: this.optional() ? 'optional' : 'mandatory',
      icon: this.draftModeIcon(),
      palette: this.optional() ? 'blue' : 'red',
      ariaLabel: 'event.editor.subevents.optional.mode.aria',
      layout: 'pill'
    };
  }

  protected optionalMenuItems(): readonly AppMenuItem<string, EventSubeventStageFormMenuContext>[] {
    return [
      {
        id: 'subevent-optional-mandatory',
        label: 'mandatory',
        icon: 'lock',
        kind: 'radio',
        palette: 'red',
        surface: 'tinted',
        active: !this.optional(),
        context: { menu: 'optional', optional: false }
      },
      {
        id: 'subevent-optional-optional',
        label: 'optional',
        icon: 'toggle_on',
        kind: 'radio',
        palette: 'blue',
        surface: 'tinted',
        active: this.optional(),
        context: { menu: 'optional', optional: true }
      }
    ];
  }

  protected readonly insertPlacementMenuTrigger = computed<AppMenuTrigger>(() => {
    const placement = this.draftInsertPlacement();
    return {
      label: this.insertPlacementLabel(placement),
      icon: this.insertPlacementIcon(placement),
      palette: this.insertPlacementPalette(placement),
      ariaLabel: 'position',
      layout: 'field'
    };
  });

  protected readonly insertPlacementMenuItems = computed<readonly AppMenuItem<string, EventSubeventStageFormMenuContext>[]>(() => {
    return this.insertPlacementOptions().map(placement => ({
      id: `subevent-insert-placement-${placement}`,
      label: this.insertPlacementLabel(placement),
      icon: this.insertPlacementIcon(placement),
      kind: 'radio',
      palette: this.insertPlacementPalette(placement),
      surface: 'tinted',
      active: placement === this.draftInsertPlacement(),
      context: { menu: 'insert-placement', placement }
    }));
  });

  protected readonly insertTargetMenuTrigger = computed<AppMenuTrigger>(() => {
    const selected = this.insertTargetOption();
    return {
      label: this.insertTargetLabel(),
      icon: selected?.icon ?? 'route',
      palette: selected?.palette ?? 'blue',
      ariaLabel: 'event.anchor',
      layout: 'field'
    };
  });

  protected readonly insertTargetMenuItems = computed<readonly AppMenuItem<string, EventSubeventStageFormMenuContext>[]>(() => {
    return this.view().insertOptions.map(option => ({
      id: `subevent-insert-target-${option.id}`,
      label: option.label,
      description: option.description,
      icon: option.icon,
      kind: 'radio',
      palette: option.palette,
      surface: 'tinted',
      active: option.id === this.draftInsertTargetId(),
      context: { menu: 'insert-target', targetId: option.id }
    }));
  });

  protected readonly tournamentLeaderboardMenuTrigger = computed<AppMenuTrigger>(() => {
    const value = this.draftTournamentLeaderboardType();
    return {
      label: value,
      icon: this.tournamentLeaderboardIcon(value),
      palette: this.tournamentLeaderboardPalette(value),
      ariaLabel: 'event.editor.subevents.leaderboard.type',
      layout: 'field'
    };
  });

  protected readonly tournamentLeaderboardMenuItems = computed<readonly AppMenuItem<string, EventSubeventStageFormMenuContext>[]>(() => {
    return this.view().tournamentLeaderboardTypeOptions.map(option => ({
      id: `subevent-leaderboard-type-${option.toLowerCase()}`,
      label: option,
      icon: this.tournamentLeaderboardIcon(option),
      kind: 'radio',
      palette: this.tournamentLeaderboardPalette(option),
      surface: 'tinted',
      active: option === this.draftTournamentLeaderboardType(),
      context: { menu: 'leaderboard-type', leaderboardType: option }
    }));
  });

  protected onStageFormMenuSelect(event: AppMenuItemSelectEvent<string, EventSubeventStageFormMenuContext>): void {
    const context = event.context;
    if (!context) {
      return;
    }

    switch (context.menu) {
      case 'optional':
        this.changeField('optional', this.view().showTournamentFields ? false : context.optional);
        break;
      case 'insert-placement':
        if (this.view().showTournamentFields && context.placement === 'during') {
          return;
        }
        this.draftInsertPlacement.set(context.placement);
        break;
      case 'insert-target':
        this.draftInsertTargetId.set(context.targetId);
        break;
      case 'leaderboard-type':
        this.changeField('tournamentLeaderboardType', context.leaderboardType);
        break;
    }
  }

  private insertPlacementOptions(): readonly EventSubeventStageInsertPlacement[] {
    return this.view().showDuringInsertPlacement
      ? ['before', 'during', 'after']
      : ['before', 'after'];
  }

  private insertPlacementLabel(placement: EventSubeventStageInsertPlacement): string {
    if (placement === 'before') {
      return 'before';
    }
    if (placement === 'during') {
      return 'during';
    }
    return 'after';
  }

  private insertPlacementIcon(placement: EventSubeventStageInsertPlacement): string {
    if (placement === 'before') {
      return 'keyboard_double_arrow_up';
    }
    if (placement === 'during') {
      return 'merge_type';
    }
    return 'keyboard_double_arrow_down';
  }

  private insertPlacementPalette(placement: EventSubeventStageInsertPlacement): AppMenuPalette {
    if (placement === 'before') {
      return 'orange';
    }
    if (placement === 'during') {
      return 'blue';
    }
    return 'green';
  }

  private insertTargetLabel(): string {
    const selected = this.insertTargetOption();
    return selected?.label ?? this.view().insertOptions[0]?.label ?? 'event.editor.subevents.stage.select';
  }

  private insertTargetOption(): EventSubeventStageInsertOption | null {
    return this.view().insertOptions.find(option => option.id === this.draftInsertTargetId()) ?? null;
  }

  private tournamentLeaderboardIcon(option: EventSubeventTournamentLeaderboardType): string {
    return option === 'Fifa' ? 'sports_soccer' : 'leaderboard';
  }

  private tournamentLeaderboardPalette(option: EventSubeventTournamentLeaderboardType): AppMenuPalette {
    return option === 'Fifa' ? 'orange' : 'blue';
  }

  protected readonly usesDurationInput = computed<boolean>(() => {
    return this.view().timingInputMode === 'duration';
  });

  protected syncDraftTextInput(field: 'name' | 'description', event: Event): void {
    const target = event.target as HTMLInputElement | HTMLTextAreaElement | null;
    this.changeField(field, target?.value ?? '');
  }

  protected changeField<K extends keyof EventSubeventStageFormModel>(field: K, value: EventSubeventStageFormModel[K]): void {
    this.draftModel.update(draft => draft[field] === value ? draft : { ...draft, [field]: value });
  }

  protected readonly draftModeClass = computed<EventSubeventStageFormModeClass>(() => {
    return this.optional() && !this.view().showTournamentFields
      ? 'subevent-mode-optional'
      : 'subevent-mode-mandatory';
  });

  protected draftModeIcon(): string {
    return this.optional() && !this.view().showTournamentFields ? 'toggle_on' : 'lock';
  }

  protected readonly positionPanelClass = computed<string>(() => {
    if (this.view().showTournamentFields) {
      return 'subevent-position-panel--tournament';
    }
    return this.optional()
      ? 'subevent-position-panel--optional'
      : 'subevent-position-panel--mandatory';
  });

  protected readonly draftTournamentEstimatedGroupCountLabel = computed<string>(() => {
    const groupMin = Math.max(1, this.positiveInteger(this.draftModel().tournamentGroupCapacityMin ?? 0) || 1);
    const groupMax = Math.max(groupMin, this.positiveInteger(this.draftModel().tournamentGroupCapacityMax ?? groupMin));
    const stageMin = this.positiveInteger(this.draftModel().capacityMin);
    const stageMax = Math.max(stageMin, this.positiveInteger(this.draftModel().capacityMax));
    const estimateMin = Math.max(1, Math.ceil(stageMin / groupMax));
    const estimateMax = Math.max(estimateMin, Math.ceil(stageMax / groupMin));
    return `${estimateMin} - ${estimateMax}`;
  });

  private readonly draftTournamentLeaderboardType = computed<EventSubeventTournamentLeaderboardType>(() => {
    return this.draftModel().tournamentLeaderboardType === 'Fifa' ? 'Fifa' : 'Score';
  });

  private normalizeDuration(target: EventSubeventStageFormModel): void {
    target.offsetMinutes = this.positiveInteger(target.offsetMinutes);
    target.durationMinutes = this.positiveInteger(target.durationMinutes) || 60;
  }

  private positiveInteger(value: unknown): number {
    const parsed = Math.trunc(Number(value));
    return Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
  }

  private normalizeDateRange(target: EventSubeventStageFormModel): void {
    const boundStart = this.parseDateTime(this.view().dateInput?.range?.bounds?.start);
    const boundEnd = this.parseDateTime(this.view().dateInput?.range?.bounds?.end);
    const defaultStart = boundStart ?? new Date();
    const defaultDurationMs = boundStart && boundEnd && boundEnd.getTime() > boundStart.getTime()
      ? Math.max(15 * 60 * 1000, Math.min(60 * 60 * 1000, boundEnd.getTime() - boundStart.getTime()))
      : (60 * 60 * 1000);

    const currentRange = target.dateRange ?? { startAt: '', endAt: '', precision: 'minute' as const };
    let start = this.parseDateTime(currentRange.startAt) ?? new Date(defaultStart.getTime());
    let safeEnd = this.parseDateTime(currentRange.endAt);
    if (!safeEnd || safeEnd.getTime() <= start.getTime()) {
      safeEnd = new Date(start.getTime() + defaultDurationMs);
    }

    if (this.view().slotBoundTiming && boundStart && boundEnd && boundEnd.getTime() > boundStart.getTime()) {
      const minMs = boundStart.getTime();
      const maxMs = boundEnd.getTime();
      const minSpanMs = Math.max(60 * 1000, Math.min(defaultDurationMs, maxMs - minMs));

      let startMs = Math.max(minMs, start.getTime());
      let endMs = Math.min(maxMs, safeEnd.getTime());

      if (startMs >= maxMs) {
        startMs = Math.max(minMs, maxMs - minSpanMs);
      }
      if (endMs <= startMs) {
        endMs = Math.min(maxMs, startMs + minSpanMs);
      }
      if (endMs <= startMs) {
        startMs = minMs;
        endMs = maxMs;
      }

      start = new Date(startMs);
      safeEnd = new Date(endMs);
    }

    target.dateRange = {
      startAt: UiDateUtils.toIsoDateTimeLocal(start),
      endAt: UiDateUtils.toIsoDateTimeLocal(safeEnd),
      precision: 'minute'
    };
  }

  private syncDraftFromInputs(): void {
    let draft = { ...this.draftModel() };
    const opening = this.view().open && !this.lastOpen;
    if (opening || this.lastModelInput !== this.model) {
      draft = this.cloneModel(this.model);
      this.draftInsertPlacement.set(this.view().showTournamentFields && this.view().insertPlacement === 'during'
        ? 'after'
        : this.view().insertPlacement);
      this.draftInsertTargetId.set(this.view().insertTargetId ?? this.view().insertOptions[this.view().insertOptions.length - 1]?.id ?? null);
      this.lastModelInput = this.model;
    }
    if (this.view().showTournamentFields) {
      draft.optional = false;
      if (this.draftInsertPlacement() === 'during') {
        this.draftInsertPlacement.set('after');
      }
    }
    if (this.usesDurationInput()) {
      this.normalizeDuration(draft);
    } else {
      this.normalizeDateRange(draft);
    }
    this.draftModel.set(draft);
    this.lastOpen = this.view().open;
  }

  private normalizedDraftModel(): EventSubeventStageFormModel {
    this.syncTextDraftFromElements();
    const next = this.cloneModel(this.draftModel());
    next.name = `${next.name ?? ''}`.trim();
    next.description = `${next.description ?? ''}`.trim();
    next.location = `${next.location ?? ''}`.trim();
    next.optional = this.view().showTournamentFields ? false : next.optional === true;
    next.capacityMin = this.positiveInteger(next.capacityMin);
    next.capacityMax = this.positiveInteger(next.capacityMax);
    next.tournamentGroupCapacityMin = this.positiveInteger(next.tournamentGroupCapacityMin ?? 0);
    next.tournamentGroupCapacityMax = Math.max(
      next.tournamentGroupCapacityMin,
      this.positiveInteger(next.tournamentGroupCapacityMax ?? next.tournamentGroupCapacityMin)
    );
    next.tournamentLeaderboardType = this.draftTournamentLeaderboardType();
    next.tournamentAdvancePerGroup = this.positiveInteger(next.tournamentAdvancePerGroup ?? 0);
    if (this.usesDurationInput()) {
      this.normalizeDuration(next);
    } else {
      this.normalizeDateRange(next);
    }
    return next;
  }

  private cloneModel(value: EventSubeventStageFormModel): EventSubeventStageFormModel {
    return {
      ...value,
      dateRange: value.dateRange ? { ...value.dateRange } : undefined,
      pricing: value.pricing ? PricingBuilder.clonePricingConfig(value.pricing) : null
    };
  }

  private syncTextDraftFromElements(): void {
    if (this.nameInput) this.changeField('name', this.nameInput.nativeElement.value);
    if (this.descriptionInput) this.changeField('description', this.descriptionInput.nativeElement.value);
  }

  private defaultView(): EventSubeventStageFormPopupView {
    return {
      open: false,
      parentTitle: '',
      title: 'event.editor.subevents.stage.create',
      readOnly: false,
      canSave: false,
      invalidName: false,
      invalidDescription: false,
      showOptionalToggle: false,
      modeClass: 'subevent-mode-mandatory',
      modeIcon: 'lock',
      slotBoundTiming: false,
      timingSummaryTitle: '',
      timingSummaryText: '',
      timingSummaryMeta: '',
      timingInputMode: 'range',
      dateInput: {
        mode: 'range',
        precision: 'minute',
        range: {
          start: { label: 'start' },
          end: { label: 'end' },
          bounds: null
        }
      },
      showInsertControls: false,
      showDuringInsertPlacement: false,
      insertPlacement: 'after',
      insertTargetId: null,
      insertOptions: [],
      showTournamentFields: false,
      tournamentLeaderboardTypeOptions: ['Score', 'Fifa'],
      tournamentLeaderboardTypeValue: 'Score',
      tournamentLeaderboardTypeClass: 'tournament-leaderboard-score',
      tournamentLeaderboardTypeIcon: 'leaderboard',
      tournamentEstimatedGroupCountLabel: '0 - 0'
    };
  }

  private parseDateTime(value: unknown): Date | null {
    const raw = `${value ?? ''}`.trim();
    if (!raw) {
      return null;
    }

    const legacyPattern = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4}),?\s+(\d{1,2}):(\d{2})$/);
    if (legacyPattern) {
      const day = Number.parseInt(legacyPattern[1] ?? '', 10);
      const month = Number.parseInt(legacyPattern[2] ?? '', 10);
      const year = Number.parseInt(legacyPattern[3] ?? '', 10);
      const hours = Number.parseInt(legacyPattern[4] ?? '', 10);
      const minutes = Number.parseInt(legacyPattern[5] ?? '', 10);
      if ([day, month, year, hours, minutes].every(Number.isFinite)) {
        return new Date(year, month - 1, day, hours, minutes, 0, 0);
      }
    }

    const isoLikePattern = raw.match(/^(\d{4})[\/-](\d{1,2})[\/-](\d{1,2}),?\s+(\d{1,2}):(\d{2})$/);
    if (isoLikePattern) {
      const year = Number.parseInt(isoLikePattern[1] ?? '', 10);
      const month = Number.parseInt(isoLikePattern[2] ?? '', 10);
      const day = Number.parseInt(isoLikePattern[3] ?? '', 10);
      const hours = Number.parseInt(isoLikePattern[4] ?? '', 10);
      const minutes = Number.parseInt(isoLikePattern[5] ?? '', 10);
      if ([day, month, year, hours, minutes].every(Number.isFinite)) {
        return new Date(year, month - 1, day, hours, minutes, 0, 0);
      }
    }

    const normalized = raw.replace(/\//g, '-');
    const parsed = new Date(normalized);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  private hasText(value: unknown): boolean {
    return `${value ?? ''}`.trim().length > 0;
  }
}
