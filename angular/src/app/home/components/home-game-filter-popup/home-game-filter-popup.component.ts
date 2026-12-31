import { PanelScrollDirective } from '../../../shared/ui/panel-scroll.directive';
import { GameTypeInputComponent } from '../game-type-input/game-type-input.component';
import { ActivityInvitePopupStore } from '../../../shared/ui/context/stores/activity/activity-invite-popup.store';
import { WorkspaceProfileStore } from '../../../shared/ui/context/stores/profile/workspace-profile.store';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import {
  scheduleAfterPaint,
  AppMenuComponent,
  FORM_FLOW_CONTROLS,
  FormFlowComponent,
  type FormFlowControls,
  I18nPipe,
  PopupComponent,
  type FormFlowMenuControlConfig,
  type FormFlowModel,
  type AppMenuGroup,
  type AppMenuItem,
  type AppMenuItemSelectEvent,
  type AppMenuModel,
  type AppMenuTrigger,
  type PopupControl,
  type PopupModel
} from '@fssrepository/myscoutee-components';
import { resolveSideMenuPresentation } from '../../../shared/ui/components/side-menu/side-menu-presenters';
import { APP_STATIC_DATA } from '../../../shared/core/common/app-static-data';
import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  HostListener,
  Input,
  OnChanges,
  AfterViewInit,
  OnDestroy,
  inject,
  signal,
  input,
  computed,
  Output,
  SimpleChanges
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatSliderModule } from '@angular/material/slider';
import { CAMPAIGN_KINDS, CAMPAIGN_CATEGORIES } from '../../../shared/core/contracts/campaigns/campaign.interface';
import { CAMPAIGN_KIND_STYLE, CAMPAIGN_CATEGORY_STYLE } from '../../../shared/ui/converters/activity/campaign.converter';
import { ProfileFormFlowConverter } from '../../../shared/ui/converters/profile/profile-form-flow.converter';

import {
  GameFilterForm,
  cloneGameFilter,
  normalizeGameFilter,
  GAME_FILTER_AGE_MAX,
  GAME_FILTER_AGE_MIN,
  GAME_FILTER_HEIGHT_MAX_CM,
  GAME_FILTER_HEIGHT_MIN_CM
} from '../../shared/home-game-filter.shared';
import type {
  GameFilterMenuKind,
  GameType,
  GameFilterResult,
  HomeGameFilterPopupContext
} from '../../shared/home-game-filter.shared';

type GameFilterMenuId = string;
type CampaignField = 'campaignKind' | 'campaignCategory';
type FilterKind = GameFilterMenuKind | CampaignField;
interface FilterColumn {
  id: string;
  sections: readonly { id: string; kinds: readonly FilterKind[] }[];
}

const campaignOptions: Record<CampaignField, AppMenuItem[]> = {
  campaignKind: CAMPAIGN_KINDS.map(id => ({ id, label: 'campaign.kind.' + id, ...CAMPAIGN_KIND_STYLE[id] })),
  campaignCategory: [
    { id: 'all', label: 'groups.category.all', icon: 'category', palette: 'teal' },
    ...CAMPAIGN_CATEGORIES.map(id => ({ id, label: 'campaign.category.' + id, ...CAMPAIGN_CATEGORY_STYLE[id] }))
  ]
};

type GameFilterMenuContext =
  | { kind: FilterKind; value: string }
  | { kind: 'apply' };

interface FilterMenu {
  title: string;
  searchable: boolean;
  trigger: AppMenuTrigger;
  model: AppMenuModel<GameFilterMenuId, GameFilterMenuContext>;
}

@Component({
  selector: 'app-home-game-filter-popup',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [{
    provide: FORM_FLOW_CONTROLS,
    useValue: {
      renderers: { 'game-type': { load: async () => GameTypeInputComponent } }
    } satisfies FormFlowControls
  }],
  imports: [
    PanelScrollDirective,
    AppMenuComponent,
    FormFlowComponent,
    FormsModule,
    I18nPipe,
    MatSliderModule,
    PopupComponent
  ],
  templateUrl: './home-game-filter-popup.component.html',
  styleUrl: './home-game-filter-popup.component.scss'
})
export class HomeGameFilterPopupComponent implements OnChanges, AfterViewInit, OnDestroy {
  @Input() context: HomeGameFilterPopupContext | null = null;
  readonly saving = input(false);

  @Output() readonly closed = new EventEmitter<GameFilterResult | null>();

  private readonly picker = inject(ActivityInvitePopupStore);
  private readonly profiles = inject(WorkspaceProfileStore);
  protected typeDraft?: { gameType: GameType };
  protected readonly typeFlow: FormFlowModel = {
    title: '', layout: 'grouped', header: false, deferPreparation: false, allowMenuOverflow: true,
    steps: [{ id: 'game-type', title: '', chrome: 'none', controls: [
      { id: 'gameType', kind: 'game-type', bind: 'gameType', layout: 'wide', guideFieldId: 'home-mode' }
    ] }]
  };

  protected filterDraft!: GameFilterForm;
  protected readonly preparing = signal(true);
  private cancelPreparation: (() => void) | null = null;
  private readonly explanationGuide = inject(ExplanationGuideService);
  private unregisterExplanationContext: (() => void) | null = null;
  private cachedProfileFieldMenus: Map<string, FormFlowMenuControlConfig> | null = null;
  protected readonly menus = {} as Record<FilterKind, FilterMenu>;

  private get profileFieldMenus(): Map<string, FormFlowMenuControlConfig> {
    return this.cachedProfileFieldMenus ??= new Map(
      ProfileFormFlowConverter.convert(null, { imageEditor: 'external', showHeader: false, showSave: false })
        .steps.flatMap(step => step.controls)
        .filter(control => control.kind === 'menu')
        .map(control => [control.id, control.config as FormFlowMenuControlConfig])
    );
  }

  ngAfterViewInit(): void {
    this.cancelPreparation = scheduleAfterPaint(() => {
      if (this.context) this.prepareMenus();
      this.preparing.set(false);
      this.cancelPreparation = null;
    });
  }

  ngOnDestroy(): void {
    this.cancelPreparation?.();
    this.unregisterExplanationContext?.();
    this.unregisterExplanationContext = null;
  }

  private readonly profileFieldIds: Partial<Record<GameFilterMenuKind, string>> = {
    interests: 'interests', values: 'values', physiques: 'physique', languages: 'languages',
    genders: 'gender', smoking: 'smoking', drinking: 'drinking', workout: 'workout', pets: 'pets',
    familyPlans: 'familyPlans', children: 'children', loveStyles: 'loveStyle',
    communicationStyles: 'communicationStyle', sexualOrientations: 'sexualOrientation', religions: 'religion'
  };
  private readonly profileColumns: FilterColumn[] = [
    { id: 'basics', sections: [
      { id: 'basics', kinds: ['horoscopes', 'languages'] },
      { id: 'beliefs', kinds: ['values', 'religions'] }
    ] },
    { id: 'lifestyle', sections: [
      { id: 'lifestyle', kinds: ['interests', 'physiques', 'smoking', 'drinking', 'workout', 'pets'] }
    ] },
    { id: 'relationships', sections: [
      { id: 'relationships', kinds: [
        'genders', 'traitLabels', 'familyPlans', 'children', 'loveStyles', 'communicationStyles', 'sexualOrientations'
      ] }
    ] }
  ];

  protected columns = this.profileColumns;

  ngOnChanges(changes: SimpleChanges): void {
    if (!changes['context']) {
      return;
    }
    if (this.context) {
      this.unregisterExplanationContext ??= this.explanationGuide.registerContext('home.filters');
    } else {
      this.unregisterExplanationContext?.();
      this.unregisterExplanationContext = null;
    }
    if (!this.context) return;
    this.typeDraft = this.context.gameType ? { gameType: this.context.gameType } : undefined;
    this.filterDraft = cloneGameFilter(this.context.filter);
    this.columns = this.context.work
      ? [{ id: 'campaign', sections: [{ id: 'campaign.title', kinds: ['campaignKind', 'campaignCategory'] }] }]
      : this.profileColumns;
    if (!this.preparing()) this.prepareMenus();
  }

  @HostListener('window:keydown.escape', ['$event'])
  protected onEscapePressed(event: Event): void {
    if (event.defaultPrevented || this.picker.activityInvitePopup() || this.profiles.profileViewOpen()) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    this.requestClose();
  }

  protected readonly minAgeBound = GAME_FILTER_AGE_MIN;
  protected readonly maxAgeBound = GAME_FILTER_AGE_MAX;
  protected readonly minHeightBoundCm = GAME_FILTER_HEIGHT_MIN_CM;
  protected readonly maxHeightBoundCm = GAME_FILTER_HEIGHT_MAX_CM;

  protected readonly gameFilterPopupModel = computed<PopupModel<GameFilterMenuContext>>(() => {
    const work = this.context?.work;
    return {
      title: work ? 'home.filters' : 'game.filters',
      ariaLabel: work ? 'home.filters' : 'home.filters.aria',
      closeAriaLabel: 'close.filter.popup',
      size: work ? 'default' : 'wide',
      height: work ? 'auto' : 'full',
      headerTone: 'accent',
      bodyLayout: work ? 'overflow' : 'fill',
      backdropTone: 'dim',
      closeOnBackdrop: !this.saving(),
      headerControls: this.gameFilterPopupHeaderControls(),
      onClose: event => this.requestClose(event),
      onMenuSelect: event => this.onGameFilterMenuSelect(event.itemSelect)
    };
  });

  protected readonly gameFilterPopupZIndex: number = 10020;

  private gameFilterPopupHeaderControls(): PopupControl<GameFilterMenuContext>[] {
    return [{
      kind: 'menu',
      id: 'game-filter-actions',
      menuKind: 'inline',
      items: this.gameFilterPopupActionItems(),
      panelAlign: 'end',
      closeOnSelect: false
    }];
  }

  private gameFilterPopupActionItems(): readonly AppMenuItem<GameFilterMenuId, GameFilterMenuContext>[] {
    return [{
      id: 'game-filter-apply',
      icon: 'check',
      kind: 'action',
      palette: 'green',
      disabled: this.saving() || this.preparing(),
      ariaLabel: this.saving() ? 'saving.filters' : 'apply.filters',
      progress: this.saving()
        ? {
            state: 'loading',
            shape: 'circle'
          }
        : null,
      context: { kind: 'apply' }
    }];
  }

  private readonly titles: Record<FilterKind, string> = {
    campaignKind: 'guide.work.home.work-kind.label',
    campaignCategory: 'category',
    interests: 'interest',
    values: 'values',
    physiques: 'physique',
    languages: 'profile.languages',
    genders: 'gender',
    horoscopes: 'profile.horoscope',
    traitLabels: 'top.trait',
    smoking: 'smoking',
    drinking: 'drinking',
    workout: 'workout',
    pets: 'pets',
    familyPlans: 'family.plans',
    children: 'children',
    loveStyles: 'love.style',
    communicationStyles: 'communication.style',
    sexualOrientations: 'sexual.orientation',
    religions: 'religion'
  };

  private prepareMenus(): void {
    const fields = this.columns.flatMap(column => column.sections.flatMap(section => section.kinds));
    for (const kind of fields) {
      if (kind === 'campaignKind' || kind === 'campaignCategory') {
        this.menus[kind] = this.campaignMenu(kind);
        continue;
      }
      const field = this.profileFieldIds[kind];
      const title = this.titles[kind];
      this.menus[kind] = {
        title,
        searchable: kind === 'languages' || kind === 'interests' || kind === 'values',
        trigger: {
          ...(field && this.profileFieldMenus.get(field)?.trigger),
          label: undefined,
          ...(kind === 'horoscopes' ? { icon: 'brightness_5', palette: 'gold' as const } : {}),
          ...(kind === 'traitLabels' ? { icon: 'stars', palette: 'pink' as const } : {}),
          layout: 'field',
          ariaLabel: title
        },
        model: this.filterMenuModel(kind)
      };
    }
  }

  private campaignMenu(kind: CampaignField): FilterMenu {
    const title = this.titles[kind];
    const selected = this.filterDraft[kind] ?? (kind === 'campaignKind' ? 'both' : 'all');
    const trigger: AppMenuTrigger = { layout: 'field', ariaLabel: title };
    const items = campaignOptions[kind].map(({ id, label, icon, palette }) => {
      const checked = id === selected;
      if (checked) {
        trigger.icon = icon;
        trigger.palette = palette;
      }
      return { id, label, icon, palette, value: id, kind: 'radio' as const, surface: 'tinted' as const,
        showCheck: true, checked, active: checked, context: { kind, value: id } };
    });
    return { title, searchable: false, trigger, model: { summary: { maxLabels: 1 }, groups: [{ id: kind, items }] } };
  }

  private filterMenuModel(kind: GameFilterMenuKind): AppMenuModel<GameFilterMenuId, GameFilterMenuContext> {
    const config = this.profileFieldMenus.get(this.profileFieldIds[kind] ?? '');
    let groups: readonly AppMenuGroup[] = config?.model?.groups ?? [{
      id: `game-filter-${kind}`, label: this.titles[kind], items: config?.items ?? []
    }];
    if (kind === 'horoscopes') {
      groups = [{ id: 'horoscopes', items: Object.entries(APP_STATIC_DATA.profileHoroscopeMetaBySign)
        .map(([value, meta]) => ({ id: value, value, ...meta, iconKind: 'text', surface: 'tinted' })) }];
    } else if (kind === 'traitLabels') {
      groups = [{ id: 'traits', items: APP_STATIC_DATA.personalityTraitCatalog.map(trait => ({
        id: trait.id, value: trait.label, label: trait.labelKey, icon: trait.icon, surface: 'tinted',
        palette: resolveSideMenuPresentation('trait', trait.label).menuPalette
      })) }];
    }
    if (kind === 'languages') {
      const items = groups.flatMap(group => group.items ?? []);
      groups = [{ id: 'languages-a-h', label: 'A–H' }, { id: 'languages-i-z', label: 'I–Z' }]
        .map((group, index) => ({ ...group, icon: 'language', palette: config?.trigger?.palette,
          items: items.filter(item => (`${item.value}`.toLowerCase() < 'i') === (index === 0))
            .sort((left, right) => `${left.value}`.localeCompare(`${right.value}`)) }));
    }
    const selected = new Set(this.filterDraft[kind].map(value => value.trim().toLowerCase()));
    const known = new Set<string>();
    const adapt = (item: AppMenuItem): AppMenuItem<GameFilterMenuId, GameFilterMenuContext> => {
      const value = `${item.value ?? item.id}`;
      const key = value.trim().toLowerCase();
      known.add(key);
      const active = selected.has(key);
      return { label: item.label, icon: item.icon, iconKind: item.iconKind, palette: item.palette,
        surface: item.surface, togglePalette: item.togglePalette, id: `game-filter-${kind}-${item.id}`, value,
        kind: 'checkbox', checked: active, active, removable: active,
        disabled: false, closeOnSelect: false, context: { kind, value } };
    };
    const adapted = groups.map(group => ({ ...group, headerActions: undefined,
      items: (group.items ?? []).map(adapt) }));
    // A saved custom value must remain removable even if it is outside the current editor catalog.
    for (const value of this.filterDraft[kind]) {
      if (!known.has(value.trim().toLowerCase())) {
        adapted[0].items.push(adapt({ id: value, value, label: value }));
      }
    }
    return { layout: 'tabs', maxSelected: null, groups: adapted,
      summary: { emptyLabel: 'any', maxLabels: 2, counter: 'overflow' } };
  }

  protected onGameFilterMenuSelect(
    event: AppMenuItemSelectEvent<GameFilterMenuId, GameFilterMenuContext>
  ): void {
    const context = event.context;
    if (!context) {
      return;
    }
    if (context.kind === 'apply') {
      this.apply();
      return;
    }
    const value = `${event.value ?? context.value}`.trim();
    if (!value) {
      return;
    }
    if (context.kind === 'campaignKind' || context.kind === 'campaignCategory') {
      this.filterDraft = { ...this.filterDraft, [context.kind]: value };
      this.menus[context.kind] = this.campaignMenu(context.kind);
      return;
    }
    if (event.action === 'remove') {
      this.removeFilterMenuValue(context.kind, value, event.sourceEvent);
      return;
    }
    this.toggleGameFilterMenuValue(context.kind, value);
  }

  protected requestClose(event?: Event): void {
    event?.stopPropagation();
    if (this.saving()) {
      return;
    }
    this.closed.emit(null);
  }

  protected apply(): void {
    if (this.saving() || this.preparing()) {
      return;
    }
    this.closed.emit({ ...normalizeGameFilter(this.filterDraft), ...this.typeDraft });
  }

  private updateSelection(kind: GameFilterMenuKind, selected: string[]): void {
    this.filterDraft[kind] = selected;
    this.menus[kind].model = this.filterMenuModel(kind);
  }

  private toggleGameFilterMenuValue(kind: GameFilterMenuKind, value: string): void {
    this.updateSelection(kind, this.toggleArraySelection(this.filterDraft[kind], value));
  }

  protected removeFilterMenuValue(kind: GameFilterMenuKind, value: string, event?: Event): void {
    event?.stopPropagation();
    this.updateSelection(kind, this.filterDraft[kind].filter(item => item.trim().toLowerCase() !== value.trim().toLowerCase()));
  }

  protected onAgeMinChange(value: number): void {
    this.filterDraft.ageMin = Number(value);
    if (this.filterDraft.ageMin > this.filterDraft.ageMax) {
      this.filterDraft.ageMax = this.filterDraft.ageMin;
    }
  }

  protected onAgeMaxChange(value: number): void {
    this.filterDraft.ageMax = Number(value);
    if (this.filterDraft.ageMax < this.filterDraft.ageMin) {
      this.filterDraft.ageMin = this.filterDraft.ageMax;
    }
  }

  protected onHeightMinChange(value: number): void {
    this.filterDraft.heightMinCm = Number(value);
    if (this.filterDraft.heightMinCm > this.filterDraft.heightMaxCm) {
      this.filterDraft.heightMaxCm = this.filterDraft.heightMinCm;
    }
  }

  protected onHeightMaxChange(value: number): void {
    this.filterDraft.heightMaxCm = Number(value);
    if (this.filterDraft.heightMaxCm < this.filterDraft.heightMinCm) {
      this.filterDraft.heightMinCm = this.filterDraft.heightMaxCm;
    }
  }

  private toggleArraySelection<T extends string>(values: T[], target: T): T[] {
    const key = target.trim().toLowerCase();
    const hasTarget = values.some(item => item.trim().toLowerCase() === key);
    return hasTarget ? values.filter(item => item.trim().toLowerCase() !== key) : [...values, target];
  }

}
