import {
  clampNumber,
  UiDateUtils,
  type DateRangeDto,
  CARD_MENU_ACTIONS,
  InfoCardComponent,
  AppMenuComponent,
  TextCardComponent,
  I18nPipe,
  type AppMenuItem,
  type AppMenuPalette,
  SmartListComponent,
  type AppMenuItemSelectEvent,
  type AppMenuTrigger,
  type CardMenuActionEvent,
  type InfoCardData,
  type ListQuery,
  type CardMenuConfig,
  type SmartListConfig,
  type SmartListLoadPage,
  DialogStore
} from '@fssrepository/myscoutee-components';

import { EventModeMenuConverter } from '../../../shared/ui/converters/event/event-mode-menu.converter';
import { CommonModule } from '@angular/common';
import { model, input, ChangeDetectionStrategy, ChangeDetectorRef, Component, EventEmitter, computed, forwardRef, Input, Output, inject, signal } from '@angular/core';
import { ControlValueAccessor, FormsModule, NG_VALUE_ACCESSOR } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { of } from 'rxjs';

import { I18nService } from '../../../shared/core';
import { PricingBuilder } from '../../../shared/core/base/builders';
import {
  ActivityEventDetailDTO,
  type MingleConfigurationDTO,
  type SubEventDefinitionDTO
} from '../../../shared/core/contracts/common/activity.interface';

import type * as EventContracts from '../../../shared/core/contracts/events/event.interface';

import { EventMingleConfigurationPopupComponent } from '../event-mingle-configuration-popup/event-mingle-configuration-popup.component';
import {
  EventSubeventStageFormPopupComponent,
  type EventSubeventStageFormModel,
  type EventSubeventStageFormPopupView,
  type EventSubeventStageFormSubmit,
  type EventSubeventStageInsertOption,
  type EventSubeventStageInsertPlacement,
  type EventSubeventTournamentLeaderboardType
} from '../event-subevent-stage-form-popup/event-subevent-stage-form-popup.component';

interface SubEventDefinitionsPanelFilters {
  revision: number;
}

interface SubEventDefinitionPalette {
  accentHue: number;
  menuPalette: AppMenuPalette;
}

type TimelineCard = Pick<TextCardComponent, 'tone' | 'icon' | 'accentHue' | 'badge' | 'statusBadge'> & {
  menu: CardMenuConfig | null;
};

type SubEventDefinitionSmartListView = 'timeline' | 'list';

interface SubEventDefinitionFormState {
  index: number | null;
  id: string;
  icon: string | null;
  model: EventSubeventStageFormModel;
  insertPlacement: EventSubeventStageInsertPlacement;
  insertTargetId: string | null;
}

@Component({
  selector: 'app-event-subevent-definitions-panel',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    MatIconModule,
    AppMenuComponent,
    SmartListComponent,
    InfoCardComponent,
    TextCardComponent,
    I18nPipe,
    EventSubeventStageFormPopupComponent,
    EventMingleConfigurationPopupComponent
  ],
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => EventSubeventDefinitionsPanelComponent),
      multi: true
    }
  ],
  templateUrl: './event-subevent-definitions-panel.component.html',
  styleUrl: './event-subevent-definitions-panel.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class EventSubeventDefinitionsPanelComponent implements ControlValueAccessor {
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly dialogStore = inject(DialogStore);
  private readonly i18n = inject(I18nService);
  private onChange: (value: SubEventDefinitionDTO[]) => void = () => undefined;
  private onTouched: () => void = () => undefined;
  private readonly revision = signal(0);
  private boundsValue: DateRangeDto | null = null;
  private readonly tournamentLeaderboardTypeOptions: readonly EventSubeventTournamentLeaderboardType[] = ['Score', 'Fifa'];
  private readonly definitionTimelineStepMinutes = 60;
  private readonly definitionTimelineVisibleStepCount = 5;
  private readonly modeState = signal<EventContracts.EventMode>('Casual');
  private readonly mingleConfigurationState = signal<MingleConfigurationDTO | null>(null);
  private readonly mingleProjectedDefinitions = computed<readonly SubEventDefinitionDTO[]>(() => {
    const source = this.mingleConfigurationState();
    if (this.modeState() !== 'Mingle' || source === null) {
      return [];
    }
    this.i18n.revision();
    const configuration = ActivityEventDetailDTO.normalizeMingleConfiguration(source);
    return Array.from({ length: configuration.plannedRounds }, (_, index): SubEventDefinitionDTO => ({
      id: `mingle-round-${index + 1}`,
      name: this.mingleRoundLabel(index),
      description: this.i18n.translate('event.editor.mingle.round.description'),
      timing: 'After',
      offsetMinutes: index === 0 ? 0 : configuration.breakDurationMinutes,
      durationMinutes: configuration.roundDurationMinutes,
      location: '',
      tournamentGroupCapacityMin: configuration.groupSize,
      tournamentGroupCapacityMax: configuration.groupSize,
      optional: false,
      pricing: null,
      capacityMin: 0,
      capacityMax: 0,
      icon: 'table_restaurant'
    }));
  });
  private readonly casualDefinitionPalettes: readonly SubEventDefinitionPalette[] = [
    { accentHue: 210, menuPalette: 'blue' },
    { accentHue: 175, menuPalette: 'teal' },
    { accentHue: 275, menuPalette: 'violet' },
    { accentHue: 28, menuPalette: 'orange' },
    { accentHue: 138, menuPalette: 'green' },
    { accentHue: 330, menuPalette: 'pink' },
    { accentHue: 195, menuPalette: 'cyan' },
    { accentHue: 48, menuPalette: 'gold' }
  ];

  @Input()
  get mode(): EventContracts.EventMode {
    return this.modeState();
  }
  set mode(value: EventContracts.EventMode) {
    const next = ActivityEventDetailDTO.normalizeMode(value);
    if (this.modeState() === next) {
      return;
    }
    this.modeState.set(next);
    this.bumpList();
    this.cdr.markForCheck();
  }

  @Input()
  get mingleConfiguration(): MingleConfigurationDTO | null {
    return this.mingleConfigurationState();
  }
  set mingleConfiguration(value: MingleConfigurationDTO | null) {
    const next = value === null
      ? null
      : ActivityEventDetailDTO.normalizeMingleConfiguration(value);
    if (this.sameMingleConfiguration(this.mingleConfigurationState(), next)) {
      return;
    }
    this.mingleConfigurationState.set(next);
    this.bumpList();
    this.cdr.markForCheck();
  }
  readonly enabled = model(false);
  @Input() modeControl: 'menu' | 'badge' = 'menu';
  @Input() showEnableToggle = true;
  readonly readOnly = input(false);
  @Input() allowMingleRoundIncrease = false;
  @Input() minimumMinglePlannedRounds = 1;
  @Output() readonly modeChange = new EventEmitter<EventContracts.EventMode>();
  @Output() readonly mingleConfigurationChange = new EventEmitter<MingleConfigurationDTO>();
  @Input()
  set bounds(value: DateRangeDto | null | undefined) {
    this.boundsValue = value ? ActivityEventDetailDTO.normalizeDateRange(value) : null;
    this.refreshDefinitionFormView();
  }

  protected definitions: SubEventDefinitionDTO[] = [];
  protected readonly disabledState = signal(false);
  @Input() set disabled(value: boolean) { this.disabledState.set(value); }
  protected definitionForm: SubEventDefinitionFormState | null = null;
  protected readonly mingleConfigurationPopupOpen = signal(false);
  protected definitionFormModelValue: EventSubeventStageFormModel = this.createDefinitionFormModel(null, 1);
  protected definitionView: SubEventDefinitionSmartListView = 'timeline';
  protected smartListQuery: Partial<ListQuery<SubEventDefinitionsPanelFilters>> = {
    view: 'timeline',
    filters: { revision: 0 }
  };

  protected readonly smartListConfig: SmartListConfig<SubEventDefinitionDTO, SubEventDefinitionsPanelFilters> = {
    pageSize: 20,
    defaultView: 'timeline',
    showStickyHeader: false,
    showGroupMarker: () => false,
    emptyLabel: 'event.editor.subevents.definitions.empty',
    emptyDescription: '',
    timeline: {
      stepMinutes: this.definitionTimelineStepMinutes,
      visibleDurationMinutes: () => this.definitionTimelineVisibleDurationMinutes(),
      pageStepMinutes: () => this.definitionTimelineVisibleDurationMinutes(),
      anchorRadius: 0,
      rowCount: 1,
      rowHeightPx: 104,
      minimumLaneDurationMinutes: this.definitionTimelineStepMinutes,
      useItemTemplate: true,
      resolveRange: item => this.definitionTimelineRange(item),
      badgeLabel: item => item.name,
      badgeMeta: item => `Duration ${this.durationLabel(item.durationMinutes)}`,
      badgeToneClass: item => `calendar-badge-tone-${((this.definitionIndex(item) + 6) % 6) + 1}`,
      offsetLabel: offset => this.minutesLabel(offset)
    },
    listLayout: 'card-grid',
    orientation: 'horizontal',
    desktopColumns: 3,
    mobileStepper: true,
    pagination: {
      mode: 'arrows'
    },
    trackBy: (_index, item) => item.id
  };

  protected readonly loadDefinitionsPage: SmartListLoadPage<SubEventDefinitionDTO, SubEventDefinitionsPanelFilters> = () => {
    const items = this.displayDefinitions();
    return of({ items, total: items.length });
  };

  writeValue(value: readonly SubEventDefinitionDTO[] | null | undefined): void {
    this.definitions = ActivityEventDetailDTO.normalizeSubEventDefinitions(value ?? []);
    this.bumpList();
    this.cdr.markForCheck();
  }

  registerOnChange(fn: (value: SubEventDefinitionDTO[]) => void): void {
    this.onChange = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }

  setDisabledState(isDisabled: boolean): void {
    this.disabledState.set(isDisabled);
    this.cdr.markForCheck();
  }

  protected readonly canEdit = computed<boolean>(() => {
    return !this.readOnly() && !this.disabledState();
  });

  protected readonly shouldShowPanel = computed<boolean>(() => {
    return this.canEdit() || this.enabled();
  });

  protected readonly canConfigureDefinitions = computed<boolean>(() => {
    return this.canEdit() && this.enabled();
  });

  protected definitionFormView: EventSubeventStageFormPopupView = this.createDefinitionFormPopupView(null, this.definitionFormModelValue);

  protected readonly panelSubtitle = computed<string>(() => {
    if (this.enabled() && this.mode === 'Mingle') {
      return 'event.editor.mingle.panel.description';
    }
    return this.enabled()
      ? this.countLabel()
      : 'event.editor.subevents.disabled.description';
  });

  protected toggleSubEventsEnabled(event?: Event): void {
    event?.preventDefault();
    event?.stopPropagation();
    if (!this.canEdit()) {
      return;
    }
    this.enabled.update(value => !value);
  }

  protected modeLabel(): string {
    return this.mode;
  }

  protected readonly modeMenuTrigger = computed<AppMenuTrigger>(() => {
    return { ...EventModeMenuConverter.trigger(this.mode), layout: 'pill', disabled: !this.canConfigureDefinitions() };
  });

  protected readonly modeBadgeTrigger = computed<AppMenuTrigger>(() => {
    return {
      ...this.modeMenuTrigger(),
      trailingIcon: '',
      disabled: true
    };
  });

  protected readonly modeMenuItems = computed<readonly AppMenuItem<EventContracts.EventMode, unknown>[]>(() => {
    return EventModeMenuConverter.items(this.mode) as readonly AppMenuItem<EventContracts.EventMode, unknown>[];
  });

  protected onModeMenuSelect(event: AppMenuItemSelectEvent<EventContracts.EventMode, unknown>): void {
    if (!this.canConfigureDefinitions()) {
      return;
    }
    this.mode = event.id === 'Tournament' || event.id === 'Mingle' ? event.id : 'Casual';
    this.definitionForm = null;
    this.mingleConfigurationPopupOpen.set(false);
    this.modeChange.emit(this.mode);
  }

  protected readonly viewMenuTrigger = computed<AppMenuTrigger>(() => {
    this.revision();
    const timeline = this.definitionView === 'timeline';
    return {
      label: timeline ? 'timeline' : 'cards',
      icon: timeline ? 'timeline' : 'view_carousel',
      palette: timeline ? 'teal' : 'violet',
      layout: 'pill',
      hideLabel: true,
      disabled: !this.enabled()
    };
  });

  protected readonly viewMenuItems = computed<readonly AppMenuItem<SubEventDefinitionSmartListView, unknown>[]>(() => {
    this.revision();
    return [
      {
        id: 'timeline',
        label: 'timeline',
        icon: 'timeline',
        kind: 'radio',
        palette: 'teal',
        surface: 'tinted',
        active: this.definitionView === 'timeline',
        checked: this.definitionView === 'timeline'
      },
      {
        id: 'list',
        label: 'cards',
        icon: 'view_carousel',
        kind: 'radio',
        palette: 'violet',
        surface: 'tinted',
        active: this.definitionView === 'list',
        checked: this.definitionView === 'list'
      }
    ];
  });

  protected onViewMenuSelect(event: AppMenuItemSelectEvent<SubEventDefinitionSmartListView, unknown>): void {
    this.definitionView = event.id === 'list' ? 'list' : 'timeline';
    this.bumpList();
  }

  protected readonly addMenuItems = computed<readonly AppMenuItem<string, unknown>[]>(() => {
    const mingleConfiguration = this.mode === 'Mingle';
    if (mingleConfiguration ? !this.enabled() : !this.canConfigureDefinitions()) {
      return [];
    }
    return [{
      id: 'add',
      icon: 'add',
      ariaLabel: mingleConfiguration
        ? 'event.editor.mingle.open.aria'
        : 'event.editor.subevents.definition.add.aria',
      palette: mingleConfiguration ? 'rose' : 'amber'
    }];
  });

  protected onAddMenuSelect(event: AppMenuItemSelectEvent<string, unknown>): void {
    if (event.id !== 'add') {
      return;
    }
    if (this.mode === 'Mingle') {
      event.sourceEvent?.stopPropagation();
      if (!this.enabled()) {
        return;
      }
      this.mingleConfigurationPopupOpen.set(true);
      this.onTouched();
      return;
    }
    this.openCreateDefinitionForm(event.sourceEvent);
  }

  protected countLabel(): string {
    const count = this.displayDefinitions().length;
    return `${count} item${count === 1 ? '' : 's'}`;
  }

  private readonly displayDefinitions = computed<SubEventDefinitionDTO[]>(() => {
    this.revision();
    if (this.mode !== 'Mingle') {
      return this.definitions;
    }
    return [...this.mingleProjectedDefinitions()];
  });

  protected saveMingleConfiguration(value: MingleConfigurationDTO): void {
    const next = ActivityEventDetailDTO.normalizeMingleConfiguration(value);
    this.mingleConfiguration = next;
    this.mingleConfigurationChange.emit(next);
    this.onTouched();
    this.mingleConfigurationPopupOpen.set(false);
  }

  protected closeMingleConfiguration(_event: Event): void {
    this.mingleConfigurationPopupOpen.set(false);
  }

  protected definitionCard(item: SubEventDefinitionDTO, index: number): InfoCardData {
    const isTournament = this.mode === 'Tournament';
    const isMingle = this.mode === 'Mingle';
    const stageNumber = index + 1;
    const palette = this.definitionPalette(item, index);
    const sequenceLabel = isTournament ? `Stage ${stageNumber}` : isMingle ? this.mingleRoundLabel(index) : `Sub Event ${stageNumber}`;
    const status = this.definitionStatus(item);
    const capacityMetaRow = this.definitionCapacityMetaRow(item, isTournament);
    return {
      id: item.id,
      title: item.name,
      mediaMode: 'title',
      mediaTone: isMingle ? 'default' : 'neutral',
      mediaTitle: sequenceLabel,
      mediaSubtitle: this.mode,
      mediaIcon: item.icon || (isTournament ? 'emoji_events' : isMingle ? 'table_restaurant' : 'inventory_2'),
      metaRows: [
        this.definitionStartLabel(item, index),
        ...(capacityMetaRow ? [capacityMetaRow] : [])
      ],
      description: item.description || 'no.description',
      descriptionLines: 2,
      surfaceTone: isMingle ? 'subevent-strong' : isTournament ? 'stage' : (item.optional ? 'subevent-light' : 'subevent-strong'),
      accentHue: palette.accentHue,
      leadingIcon: {
        icon: isTournament ? 'emoji_events' : isMingle ? 'table_restaurant' : status.icon,
        tone: isMingle ? 'public' : isTournament ? 'stage' : status.leadingTone
      },
      mediaStart: isMingle ? null : {
        variant: 'avatar',
        tone: 'default',
        icon: 'location_on',
        interactive: false
      },
      mediaEnd: {
        variant: 'badge',
        layout: isTournament || isMingle ? 'default' : 'badge-with-leading-accessory',
        tone: isTournament || isMingle ? 'stage' : status.overlayTone,
        label: isTournament || isMingle ? sequenceLabel : status.label,
        icon: isTournament ? 'emoji_events' : isMingle ? 'table_restaurant' : undefined,
        interactive: false,
        leadingAccessory: isTournament || isMingle ? null : {
          icon: status.icon,
          tone: status.accessoryTone
        }
      },
      mediaBottomEnd: {
        variant: 'badge',
        tone: 'stage-review',
        icon: 'schedule',
        label: this.durationMinutesBadgeLabel(item.durationMinutes),
        ariaLabel: `Duration ${this.durationLabel(item.durationMinutes)}`,
        interactive: false
      },
      menuActions: !isMingle && this.canConfigureDefinitions() ? ['edit', 'delete'] : []
    };
  }

  private definitionCapacityMetaRow(item: SubEventDefinitionDTO, isTournament: boolean): string | null {
    if (isTournament || this.mode === 'Mingle') {
      const min = this.toNonNegativeInteger(item.tournamentGroupCapacityMin ?? 0);
      const max = Math.max(min, this.toNonNegativeInteger(item.tournamentGroupCapacityMax ?? min));
      if (this.mode === 'Mingle') {
        return max > 0
          ? this.i18n.translateParams('event.editor.mingle.table.size', { count: max })
          : null;
      }
      return min > 0 || max > 0 ? `Group capacity ${min} - ${max}` : null;
    }
    if (!item.optional) {
      return null;
    }
    const min = this.toNonNegativeInteger(item.capacityMin);
    const max = Math.max(min, this.toNonNegativeInteger(item.capacityMax));
    return min > 0 || max > 0 ? `Capacity ${min} - ${max}` : null;
  }

  private definitionStatus(item: SubEventDefinitionDTO): {
    label: string;
    icon: string;
    overlayTone: 'public' | 'blocked';
    leadingTone: 'public' | 'invitation';
    accessoryTone: 'positive' | 'negative';
  } {
    if (item.optional) {
      return {
        label: 'optional',
        icon: 'toggle_on',
        overlayTone: 'public',
        leadingTone: 'public',
        accessoryTone: 'positive'
      };
    }
    return {
      label: 'mandatory',
        icon: 'lock',
      overlayTone: 'blocked',
      leadingTone: 'invitation',
      accessoryTone: 'negative'
    };
  }

  private stageAccentHue(stageNumber: number, totalStages: number): number {
    if (totalStages <= 1) {
      return 210;
    }
    const ratio = clampNumber((stageNumber - 1) / (totalStages - 1), 0, 1);
    return Math.round(210 - (210 * ratio));
  }

  private definitionPalette(_item: SubEventDefinitionDTO, index: number, count?: number): SubEventDefinitionPalette {
    const safeIndex = Math.max(0, index);
    if (this.mode === 'Mingle') {
      const total = Math.max(count ?? this.displayDefinitions().length, 1);
      const ratio = total <= 1 ? 0 : safeIndex / (total - 1);
      const accentHue = Math.round(340 - (14 * ratio));
      return { accentHue, menuPalette: 'rose' };
    }
    if (this.mode !== 'Tournament') {
      return this.casualDefinitionPalettes[safeIndex % this.casualDefinitionPalettes.length];
    }
    const accentHue = this.stageAccentHue(safeIndex + 1, Math.max(count ?? this.displayDefinitions().length, 1));
    return {
      accentHue,
      menuPalette: this.menuPaletteForAccentHue(accentHue)
    };
  }

  private menuPaletteForAccentHue(accentHue: number): AppMenuPalette {
    if (accentHue >= 198) {
      return 'blue';
    }
    if (accentHue >= 168) {
      return 'teal';
    }
    if (accentHue >= 112) {
      return 'green';
    }
    if (accentHue >= 58) {
      return 'gold';
    }
    if (accentHue >= 36) {
      return 'amber';
    }
    if (accentHue >= 14) {
      return 'orange';
    }
    return 'red';
  }

  protected definitionMenuContext(item: SubEventDefinitionDTO): Record<string, unknown> {
    return { definitionId: item.id };
  }

  protected readonly listCards = computed(() => {
    this.revision();
    this.i18n.revision();
    const items = this.definitionView === 'list' ? this.displayDefinitions() : [];
    return new Map(items.map((item, index) => [item.id, {
      card: this.definitionCard(item, index), context: this.definitionMenuContext(item)
    }]));
  });

  protected readonly timelineCards = computed(() => {
    this.revision();
    this.i18n.revision();
    const items = this.definitionView === 'timeline' ? this.displayDefinitions() : [];
    const tournament = this.mode === 'Tournament';
    const mingle = this.mode === 'Mingle';
    const modeIcon = tournament ? 'emoji_events' : mingle ? 'table_restaurant' : null;
    const duration = this.i18n.translate('duration');
    const cards: Record<string, TimelineCard> = Object.create(null);
    items.forEach((item, index) => {
      const status = this.definitionStatus(item);
      const label = tournament ? `Stage ${index + 1}` : mingle ? this.mingleRoundLabel(index) : status.label;
      const ariaLabel = mingle
        ? this.i18n.translateParams('event.editor.mingle.projection.aria', { round: label })
        : tournament ? `${label} definition` : `${label} sub event definition`;
      const context = this.definitionMenuContext(item);
      cards[item.id] = {
        icon: item.icon || modeIcon || 'inventory_2',
        tone: tournament ? 'stage' : !mingle && item.optional ? 'subevent-light' : 'subevent-strong',
        accentHue: this.definitionPalette(item, index, items.length).accentHue,
        badge: {
          label: this.durationMinutesBadgeLabel(item.durationMinutes), icon: 'schedule',
          ariaLabel: duration + ' ' + this.durationLabel(item.durationMinutes),
          guideField: 'event-stage-duration', tone: 'warning'
        },
        statusBadge: {
          label, icon: modeIcon ?? status.icon, ariaLabel, guideField: 'event-stage-kind',
          tone: modeIcon ? 'stage' : status.overlayTone
        },
        menu: mingle ? null : {
          id: 'subevent-definition-timeline-actions-' + item.id,
          context,
          items: [
            { id: 'edit', label: CARD_MENU_ACTIONS['edit'].label, icon: CARD_MENU_ACTIONS['edit'].icon, palette: 'brown', surface: 'tinted', context },
            { id: 'delete', label: CARD_MENU_ACTIONS['delete'].label, icon: CARD_MENU_ACTIONS['delete'].icon, palette: 'danger', surface: 'tinted', context }
          ]
        }
      };
    });
    return cards;
  });

  private mingleRoundLabel(index: number): string {
    return this.i18n.translateParams('event.editor.mingle.round.number', { number: index + 1 });
  }

  protected onDefinitionMenuSelect(event: AppMenuItemSelectEvent<string, unknown>): void {
    if (!this.canConfigureDefinitions()) {
      return;
    }
    const context = event.context as { definitionId?: unknown } | undefined;
    const definitionId = `${context?.definitionId ?? ''}`.trim();
    const item = this.definitions.find(definition => definition.id === definitionId);
    if (!item) {
      return;
    }
    this.onCardMenuAction(item, {
      id: item.id,
      actionId: event.id,
      action: {
        id: event.id,
        label: `${event.item?.label ?? event.id}`,
        icon: `${event.item?.icon ?? ''}`
      },
      card: this.definitionCard(item, this.definitions.indexOf(item))
    });
  }

  protected openCreateDefinitionForm(event?: Event): void {
    event?.stopPropagation();
    if (!this.canConfigureDefinitions()) {
      return;
    }
    const nextIndex = this.definitions.length + 1;
    const model = this.createDefinitionFormModel(null, nextIndex);
    this.setDefinitionForm({
      index: null,
      id: `subevent-definition-${Date.now()}`,
      icon: null,
      model,
      insertPlacement: 'after',
      insertTargetId: this.definitions[this.definitions.length - 1]?.id ?? null
    });
    this.onTouched();
    this.cdr.markForCheck();
  }

  protected onCardMenuAction(item: SubEventDefinitionDTO, event: CardMenuActionEvent<InfoCardData>): void {
    if (!this.canConfigureDefinitions()) {
      return;
    }
    const index = this.definitions.findIndex(candidate => candidate.id === item.id);
    if (index < 0) {
      return;
    }
    if (event.actionId === 'edit') {
      this.openEditDefinitionForm(index);
      return;
    }
    if (event.actionId === 'delete') {
      this.requestDeleteDefinition(index);
    }
  }

  private createDefinitionFormPopupView(
    state: SubEventDefinitionFormState | null,
    model: EventSubeventStageFormModel
  ): EventSubeventStageFormPopupView {
    const isTournament = this.mode === 'Tournament';
    const isOptional = !isTournament && model.optional === true;
    const insertOptions = this.definitionInsertOptions();
    const leaderboardType = this.normalizedTournamentLeaderboardType(model.tournamentLeaderboardType);
    const timingBounds = this.definitionTimingBounds();
    const timingSummaryMeta = timingBounds
      ? `Main event range ${UiDateUtils.dateTimeRangeLabel(timingBounds.startAt, timingBounds.endAt, 'Date unavailable')}`
      : (isTournament ? 'event.editor.subevents.tournament.definition' : 'event.editor.subevents.casual.definition');

    const insertPlacement = state?.insertPlacement ?? 'after';
    return {
      open: Boolean(state),
      parentTitle: 'event.editor.subevents.title',
      title: this.definitionFormTitle(state),
      readOnly: !this.canConfigureDefinitions(),
      canSave: this.canSaveDefinitionForm(model),
      invalidName: !this.hasText(model.name),
      invalidDescription: !this.hasText(model.description),
      showOptionalToggle: !isTournament,
      modeClass: isOptional ? 'subevent-mode-optional' : 'subevent-mode-mandatory',
      modeIcon: isOptional ? 'toggle_on' : 'lock',
      slotBoundTiming: Boolean(timingBounds),
      timingSummaryTitle: timingBounds ? 'event.editor.subevents.main.event.range' : 'event.editor.subevents.definition',
      timingSummaryText: '',
      timingSummaryMeta,
      timingInputMode: 'duration',
      showInsertControls: state?.index === null && insertOptions.length > 0,
      showDuringInsertPlacement: !isTournament,
      insertPlacement: isTournament && insertPlacement === 'during' ? 'after' : insertPlacement,
      insertTargetId: state?.insertTargetId ?? insertOptions[insertOptions.length - 1]?.id ?? null,
      insertOptions,
      showTournamentFields: isTournament,
      tournamentLeaderboardTypeOptions: this.tournamentLeaderboardTypeOptions,
      tournamentLeaderboardTypeValue: leaderboardType,
      tournamentLeaderboardTypeClass: `tournament-leaderboard-${leaderboardType.toLowerCase()}`,
      tournamentLeaderboardTypeIcon: leaderboardType === 'Fifa' ? 'sports_soccer' : 'leaderboard',
      tournamentEstimatedGroupCountLabel: this.tournamentEstimatedGroupCountLabel(model)
    };
  }

  protected saveDefinitionForm(submit?: EventSubeventStageFormSubmit): void {
    submit?.sourceEvent.stopPropagation();
    const state = this.definitionForm;
    if (!state || !submit || !this.canConfigureDefinitions() || !this.canSaveDefinitionForm(submit.model)) {
      return;
    }

    const submittedState: SubEventDefinitionFormState = {
      ...state,
      model: submit.model,
      insertPlacement: submit.insertPlacement,
      insertTargetId: submit.insertTargetId
    };
    const definition = this.definitionFromFormState(submittedState);
    const next = [...this.definitions];
    if (submittedState.index === null) {
      next.splice(this.definitionInsertIndex(submittedState), 0, definition);
    } else {
      next[submittedState.index] = definition;
    }
    this.setDefinitionForm(null);
    this.commit(next);
  }

  protected cancelDefinitionForm(event?: Event): void {
    event?.stopPropagation();
    this.setDefinitionForm(null);
    this.onTouched();
    this.cdr.markForCheck();
  }

  private openEditDefinitionForm(index: number): void {
    const item = this.definitions[index];
    if (!item) {
      return;
    }
    this.setDefinitionForm({
      index,
      id: item.id,
      icon: item.icon ?? null,
      model: this.createDefinitionFormModel(item, index + 1),
      insertPlacement: this.insertPlacementFromDefinitionTiming(item.timing),
      insertTargetId: item.id
    });
    this.onTouched();
    this.cdr.markForCheck();
  }

  private requestDeleteDefinition(index: number): void {
    const item = this.definitions[index];
    if (!item) {
      return;
    }
    const label = this.definitionSequenceLabel(index);
    this.dialogStore.open({
      title: this.mode === 'Tournament' ? 'event.editor.subevents.stage.delete.title' : 'event.editor.subevents.definition.delete.title',
      message: `Delete ${label} - ${item.name}?`,
      cancelLabel: 'cancel',
      confirmLabel: 'delete',
      busyConfirmLabel: 'payment.cards.delete.busy',
      confirmTone: 'danger',
      failureMessage: 'event.editor.subevents.definition.delete.failure',
      onConfirm: () => {
        if (this.definitionForm?.index === index) {
          this.setDefinitionForm(null);
        }
        this.commit(this.definitions.filter((_, itemIndex) => itemIndex !== index));
      }
    });
  }

  private createDefinitionFormModel(item: SubEventDefinitionDTO | null, _fallbackIndex: number): EventSubeventStageFormModel {
    const groupCapacityMin = this.optionalNonNegativeInteger(item?.tournamentGroupCapacityMin) ?? 0;
    const groupCapacityMax = Math.max(groupCapacityMin, this.optionalNonNegativeInteger(item?.tournamentGroupCapacityMax) ?? groupCapacityMin);
    const optional = this.mode === 'Tournament' ? false : item?.optional ?? true;
    return {
      name: item?.name?.trim() ?? '',
      description: item?.description?.trim() ?? '',
      location: item?.location?.trim() ?? '',
      offsetMinutes: this.toNonNegativeInteger(item?.offsetMinutes ?? 0),
      durationMinutes: this.toPositiveInteger(item?.durationMinutes ?? 60),
      optional,
      pricing: item?.pricing ? PricingBuilder.clonePricingConfig(item.pricing) : PricingBuilder.createDefaultPricingConfig('subevent'),
      capacityMin: this.toNonNegativeInteger(item?.capacityMin ?? 0),
      capacityMax: this.toNonNegativeInteger(item?.capacityMax ?? 0),
      tournamentGroupCapacityMin: groupCapacityMin,
      tournamentGroupCapacityMax: groupCapacityMax,
      tournamentLeaderboardType: this.normalizedTournamentLeaderboardType(item?.tournamentLeaderboardType),
      tournamentAdvancePerGroup: this.optionalNonNegativeInteger(item?.tournamentAdvancePerGroup) ?? 0
    };
  }

  private definitionFromFormState(state: SubEventDefinitionFormState): SubEventDefinitionDTO {
    const model = state.model;
    const capacityMin = this.toNonNegativeInteger(model.capacityMin);
    const capacityMax = Math.max(capacityMin, this.toNonNegativeInteger(model.capacityMax));
    const groupCapacityMin = this.optionalNonNegativeInteger(model.tournamentGroupCapacityMin);
    const groupCapacityMax = this.optionalNonNegativeInteger(model.tournamentGroupCapacityMax);
    return ActivityEventDetailDTO.normalizeSubEventDefinitions([{
      id: state.id,
      name: model.name,
      description: model.description,
      timing: this.definitionTimingFromInsertPlacement(state.insertPlacement),
      offsetMinutes: this.toNonNegativeInteger(model.offsetMinutes ?? 0),
      durationMinutes: this.toPositiveInteger(model.durationMinutes),
      location: `${model.location ?? ''}`.trim(),
      tournamentGroupCapacityMin: groupCapacityMin,
      tournamentGroupCapacityMax: Math.max(groupCapacityMin ?? 0, groupCapacityMax ?? groupCapacityMin ?? 0),
      tournamentLeaderboardType: this.normalizedTournamentLeaderboardType(model.tournamentLeaderboardType),
      tournamentAdvancePerGroup: this.optionalNonNegativeInteger(model.tournamentAdvancePerGroup),
      optional: this.mode === 'Tournament' ? false : model.optional === true,
      pricing: model.pricing ? PricingBuilder.clonePricingConfig(model.pricing) : null,
      capacityMin,
      capacityMax,
      icon: state.icon
    }])[0];
  }

  private setDefinitionForm(state: SubEventDefinitionFormState | null): void {
    this.definitionForm = state;
    this.definitionFormModelValue = state?.model ?? this.createDefinitionFormModel(null, this.definitions.length + 1);
    this.definitionFormView = this.createDefinitionFormPopupView(state, this.definitionFormModelValue);
  }

  private definitionFormTitle(state: SubEventDefinitionFormState | null): string {
    const verb = !state || state.index === null ? 'Create' : 'Edit';
    return this.mode === 'Tournament'
      ? `${verb} Stage`
      : `${verb} Sub Event`;
  }

  private definitionSequenceLabel(index: number): string {
    return this.mode === 'Tournament'
      ? `Stage ${index + 1}`
      : this.mode === 'Mingle'
        ? `Round ${index + 1}`
      : `Sub Event ${index + 1}`;
  }

  private definitionTimingFromInsertPlacement(placement: EventSubeventStageInsertPlacement): SubEventDefinitionDTO['timing'] {
    if (placement === 'before') {
      return 'Before';
    }
    if (placement === 'during') {
      return this.mode === 'Tournament' ? 'After' : 'During';
    }
    return 'After';
  }

  private insertPlacementFromDefinitionTiming(value: SubEventDefinitionDTO['timing'] | null | undefined): EventSubeventStageInsertPlacement {
    if (value === 'Before') {
      return 'before';
    }
    if (value === 'During') {
      return this.mode === 'Tournament' ? 'after' : 'during';
    }
    return 'after';
  }

  private definitionInsertOptions(): ReadonlyArray<EventSubeventStageInsertOption> {
    return this.definitions.map((item, index) => {
      const palette = this.definitionPalette(item, index);
      const status = this.definitionStatus(item);
      return {
        id: item.id,
        label: this.definitionInsertOptionLabel(item, index),
        description: this.mode === 'Tournament'
          ? this.definitionSequenceLabel(index)
          : `${status.label} sub event`,
        icon: this.mode === 'Tournament' ? 'emoji_events' : status.icon,
        palette: palette.menuPalette
      };
    });
  }

  private definitionInsertOptionLabel(item: SubEventDefinitionDTO, index: number): string {
    const name = `${item.name ?? ''}`.trim();
    const staleSubEventFallback = this.mode === 'Tournament' && /^Sub Event\s+\d+$/i.test(name);
    return name && !staleSubEventFallback ? name : this.definitionSequenceLabel(index);
  }

  private definitionInsertIndex(state: SubEventDefinitionFormState): number {
    const targetIndex = this.definitions.findIndex(item => item.id === state.insertTargetId);
    if (targetIndex < 0) {
      return this.definitions.length;
    }
    return state.insertPlacement === 'before' ? targetIndex : targetIndex + 1;
  }

  private canSaveDefinitionForm(model: EventSubeventStageFormModel): boolean {
    return this.hasText(model.name)
      && this.hasText(model.description)
      && this.toPositiveInteger(model.durationMinutes) > 0;
  }

  private tournamentEstimatedGroupCountLabel(model: EventSubeventStageFormModel): string {
    const groupMin = Math.max(1, this.toNonNegativeInteger(model.tournamentGroupCapacityMin ?? 0) || 1);
    const groupMax = Math.max(groupMin, this.toNonNegativeInteger(model.tournamentGroupCapacityMax ?? groupMin));
    const stageMin = this.toNonNegativeInteger(model.capacityMin);
    const stageMax = Math.max(stageMin, this.toNonNegativeInteger(model.capacityMax));
    const estimateMin = Math.max(1, Math.ceil(stageMin / groupMax));
    const estimateMax = Math.max(estimateMin, Math.ceil(stageMax / groupMin));
    return `${estimateMin} - ${estimateMax}`;
  }

  private normalizedTournamentLeaderboardType(value: EventSubeventTournamentLeaderboardType | string | null | undefined): EventSubeventTournamentLeaderboardType {
    return `${value ?? ''}`.trim() === 'Fifa' ? 'Fifa' : 'Score';
  }

  private definitionTimingBounds(): DateRangeDto | null {
    const start = this.parseDate(this.boundsValue?.startAt);
    const end = this.parseDate(this.boundsValue?.endAt);
    if (!start || !end || end.getTime() <= start.getTime()) {
      return null;
    }
    return {
      startAt: UiDateUtils.toIsoDateTimeLocal(start),
      endAt: UiDateUtils.toIsoDateTimeLocal(end),
      precision: 'minute'
    };
  }

  private refreshDefinitionFormView(): void {
    this.definitionFormView = this.createDefinitionFormPopupView(this.definitionForm, this.definitionFormModelValue);
    this.cdr.markForCheck();
  }

  private optionalNonNegativeInteger(value: unknown): number | undefined {
    if (value === null || value === undefined || value === '') {
      return undefined;
    }
    const parsed = Math.trunc(Number(value));
    return Number.isFinite(parsed) ? Math.max(0, parsed) : undefined;
  }

  private parseDate(value: unknown): Date | null {
    const raw = `${value ?? ''}`.trim();
    if (!raw) {
      return null;
    }
    const parsed = new Date(raw.replace(/\//g, '-'));
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  private hasText(value: unknown): boolean {
    return `${value ?? ''}`.trim().length > 0;
  }

  private commit(items: readonly SubEventDefinitionDTO[]): void {
    this.definitions = ActivityEventDetailDTO.normalizeSubEventDefinitions(items);
    this.bumpList();
    this.onTouched();
    this.onChange(this.definitions.map(item => ({ ...item })));
    this.cdr.markForCheck();
  }

  private bumpList(): void {
    const revision = this.revision() + 1;
    this.revision.set(revision);
    this.smartListQuery = {
      view: this.definitionView,
      filters: { revision }
    };
  }

  private toNonNegativeInteger(value: number | string): number {
    const parsed = Math.trunc(Number(value));
    return Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
  }

  private sameMingleConfiguration(
    left: MingleConfigurationDTO | null,
    right: MingleConfigurationDTO | null
  ): boolean {
    if (left === null || right === null) {
      return left === right;
    }
    return left.groupSize === right.groupSize
      && left.plannedRounds === right.plannedRounds
      && left.roundDurationMinutes === right.roundDurationMinutes
      && left.breakDurationMinutes === right.breakDurationMinutes
      && left.requireGenderBalance === right.requireGenderBalance;
  }

  private toPositiveInteger(value: unknown): number {
    const parsed = Math.trunc(Number(value));
    return Number.isFinite(parsed) ? Math.max(1, parsed) : 60;
  }

  protected durationLabel(totalMinutes: number): string {
    const safeMinutes = this.toPositiveInteger(totalMinutes);
    return this.minutesLabel(safeMinutes);
  }

  protected durationMinutesBadgeLabel(totalMinutes: number): string {
    return `${this.toPositiveInteger(totalMinutes)}m`;
  }

  private offsetLabel(totalMinutes: number): string {
    const safeMinutes = this.toNonNegativeInteger(totalMinutes);
    return this.minutesLabel(safeMinutes);
  }

  private definitionIndex(item: SubEventDefinitionDTO): number {
    return Math.max(0, this.displayDefinitions().findIndex(candidate => candidate.id === item.id));
  }

  private definitionStartLabel(item: SubEventDefinitionDTO, index: number): string {
    const offsetMinutes = this.toNonNegativeInteger(item.offsetMinutes);
    const offsetLabel = this.offsetLabel(offsetMinutes);
    if (index <= 0) {
      return offsetMinutes > 0
        ? `Starts ${offsetLabel} after event start`
        : 'Starts at event start';
    }

    const previousLabel = this.definitionSequenceLabel(index - 1);
    if (item.timing === 'During') {
      return offsetMinutes > 0
        ? `Starts ${offsetLabel} after ${previousLabel} starts`
        : `Starts with ${previousLabel}`;
    }

    return offsetMinutes > 0
      ? `Starts ${offsetLabel} after ${previousLabel}`
      : `Starts after ${previousLabel}`;
  }

  private minutesLabel(totalMinutes: number): string {
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    if (hours <= 0) {
      return `${minutes}m`;
    }
    if (minutes <= 0) {
      return `${hours}h`;
    }
    return `${hours}h ${minutes}m`;
  }

  private definitionTimelineRange(item: SubEventDefinitionDTO): { startOffsetMinutes: number; endOffsetMinutes: number } | null {
    const entry = this.definitionTimelineEntries().find(candidate => candidate.item === item);
    if (!entry) {
      return null;
    }
    return {
      startOffsetMinutes: entry.startOffsetMinutes,
      endOffsetMinutes: entry.startOffsetMinutes + entry.durationMinutes
    };
  }

  private definitionTimelineVisibleDurationMinutes(): number {
    const minimumDuration = this.definitionTimelineStepMinutes * (this.mode === 'Mingle'
      ? 1
      : this.definitionTimelineVisibleStepCount);
    const furthestEndOffset = this.definitionTimelineEntries().reduce(
      (furthest, entry) => Math.max(furthest, entry.startOffsetMinutes + entry.durationMinutes),
      0
    );
    const renderedDuration = Math.ceil(furthestEndOffset / this.definitionTimelineStepMinutes)
      * this.definitionTimelineStepMinutes;
    return Math.max(minimumDuration, renderedDuration);
  }

  private definitionTimelineEntries(): Array<{ item: SubEventDefinitionDTO; startOffsetMinutes: number; durationMinutes: number }> {
    let previousStartOffsetMinutes = 0;
    let previousEndOffsetMinutes = 0;
    return this.displayDefinitions().map((item, index) => {
      const durationMinutes = this.toPositiveInteger(item.durationMinutes);
      const offsetMinutes = this.toNonNegativeInteger(item.offsetMinutes);
      const startOffsetMinutes = index <= 0
        ? offsetMinutes
        : item.timing === 'During'
          ? previousStartOffsetMinutes + offsetMinutes
          : previousEndOffsetMinutes + offsetMinutes;
      previousStartOffsetMinutes = startOffsetMinutes;
      previousEndOffsetMinutes = startOffsetMinutes + durationMinutes;
      return { item, startOffsetMinutes, durationMinutes };
    });
  }
}
