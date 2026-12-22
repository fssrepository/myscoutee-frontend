import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  DoCheck,
  ElementRef,
  HostListener,
  Input,
  OnChanges,
  OnDestroy,
  SimpleChanges,
  Type,
  ViewChild,
  computed,
  effect,
  forwardRef,
  inject,
  signal,
  untracked
} from '@angular/core';
import { ControlValueAccessor, FormsModule, NG_VALUE_ACCESSOR } from '@angular/forms';
import { MatNativeDateModule } from '@angular/material/core';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';

import { WorkspaceDeploymentConfigurationService } from '../../../../../../core/base/services/platform/workspace-deployment-configuration.service';
import { PricingBuilder } from '../../../../../../core/base/builders';
import { I18nService } from '../../../../../../core';
import {
  I18nPipe,
  PopupComponent,
  type PopupAction,
  type PopupActionEvent,
  type PopupModel,
  AppMenuDispatcher,
  AppMenuOutletComponent,
  AppMenuTriggerComponent,
  type AppMenuDispatchState,
  type AppMenuItem,
  type AppMenuItemSelectEvent,
  type AppMenuTrigger
} from '@fssrepository/myscoutee-components';
import type * as ContractTypes from '../../../../../../core/contracts';
import { PricingSlotPanelComponent } from './pricing-slot-panel';

import {
  FormFlowPopupStore,
  type FormFlowPricingEditorPopupActionRequest,
  type FormFlowPricingEditorPopupState
} from '../../flow/form-flow-popup.store';

import type * as AppConstants from '../../../../../../core/common/workspace-constants';
interface PricingSummaryItem {
  id: string;
  label: string;
  value: string;
  detail?: string;
}

export interface PricingEditorRuntimePreviewRow {
  key: string;
  label: string;
  detail?: string | null;
  amount?: number | null;
  currency?: string | null;
  multiplier?: number | null;
}

export interface PricingEditorRuntimePreview {
  rows: readonly PricingEditorRuntimePreviewRow[];
  totalAmount: number;
  currency: string;
  emptyLabel?: string | null;
}

type PricingScopedRule = ContractTypes.PricingDemandRule | ContractTypes.PricingTimeRule;

interface RuleScopePickerState {
  kind: 'demand' | 'time';
  ruleId: string;
  appliesTo: AppConstants.PricingRuleScope;
  slotIds: string[];
}

interface RuleScopeMenuContext {
  action: 'select-scope' | 'toggle-slot' | 'apply';
  kind: 'demand' | 'time';
  ruleId: string;
  scope?: AppConstants.PricingRuleScope;
  slotId?: string;
}

export type PricingEditorContext = 'event' | 'asset' | 'subevent';
export type PricingEditorPresentation = 'inline' | 'popup-summary';
export type PricingEditorSubtitleKey = 'none' | 'event-enabled' | 'event-disabled' | 'asset' | 'subevent';
export type PricingEditorConfigValue<TValue> = TValue | (() => TValue);

export interface PricingEditorConfig {
  context?: PricingEditorConfigValue<PricingEditorContext>;
  presentation?: PricingEditorConfigValue<PricingEditorPresentation>;
  slotCatalog?: PricingEditorConfigValue<readonly ContractTypes.PricingSlotReference[]>;
  showAudienceSection?: PricingEditorConfigValue<boolean | null>;
  showPreview?: PricingEditorConfigValue<boolean | null>;
  allowSlotFeatures?: PricingEditorConfigValue<boolean | null>;
  embedded?: PricingEditorConfigValue<boolean | null>;
  visible?: PricingEditorConfigValue<boolean | null>;
  runtimePreview?: PricingEditorConfigValue<PricingEditorRuntimePreview | null>;
}

interface ResolvedPricingEditorConfig {
  context: PricingEditorContext;
  presentation: PricingEditorPresentation;
  slotCatalog: readonly ContractTypes.PricingSlotReference[];
  showAudienceSection: boolean;
  showPreview: boolean;
  allowSlotFeatures: boolean;
  embedded: boolean;
  chargeTypeOptions: readonly AppConstants.PricingChargeType[];
}

@Component({
  selector: 'app-pricing-editor-input',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    MatDatepickerModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatNativeDateModule,
    MatSelectModule,
    AppMenuOutletComponent,
    AppMenuTriggerComponent,
    PricingSlotPanelComponent,
    PopupComponent,
    I18nPipe
  ],
  templateUrl: './pricing-editor.component.html',
  styleUrl: './pricing-editor.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => PricingEditorInputComponent),
      multi: true
    },
    AppMenuDispatcher
  ]
})
export class PricingEditorInputComponent implements OnChanges, DoCheck, OnDestroy, ControlValueAccessor {
  private static ownerSequence = 0;
  protected readonly popupPresentation: boolean = false;
  @Input() popup: FormFlowPricingEditorPopupState | null = null;
  protected draftValue: ContractTypes.PricingConfig = PricingBuilder.createDefaultPricingConfig('event');
  protected showPricingInfoPanel = true;
  private locallyDirty = false;
  private originalValue: ContractTypes.PricingConfig = PricingBuilder.createDefaultPricingConfig('event');

  @Input() config: PricingEditorConfig = {};
  @Input() readOnly = false;
  @Input() disabled = false;

  protected workingPricing: ContractTypes.PricingConfig = PricingBuilder.createDefaultPricingConfig('event');
  protected priceBoundsInvalid = false;
  @ViewChild('pricingMaximumInput') private pricingMaximumInput?: ElementRef<HTMLInputElement>;

  private readonly deployment = inject(WorkspaceDeploymentConfigurationService);
  private readonly selectedCurrency = signal(this.workingPricing.currency);
  protected readonly currencyOptions = computed(() => {
    const options = this.deployment.paymentCurrencies();
    const current = this.selectedCurrency();
    // Keep a saved price selectable even while the latest rates are loading.
    return options.includes(current) ? options : [current, ...options];
  });
  protected readonly taxModeOptions: readonly AppConstants.PricingTaxMode[] = ['excluded', 'included'];
  protected readonly roundingOptions: readonly AppConstants.PricingRoundingMode[] = ['none', 'whole', 'half'];
  protected readonly demandOperatorOptions: readonly AppConstants.PricingDemandOperator[] = ['gte', 'lte'];
  protected readonly actionKindOptions: readonly AppConstants.PricingRuleActionKind[] = [
    'increase_percent',
    'decrease_percent',
    'increase_amount',
    'decrease_amount',
    'set_exact_price'
  ];
  protected readonly ruleScopeOptions: readonly AppConstants.PricingRuleScope[] = ['all_slots', 'selected_slots'];
  protected readonly timeTriggerOptions: readonly AppConstants.PricingTimeRuleTrigger[] = ['days_before_start', 'hours_before_start', 'specific_date'];
  protected readonly cancellationUnitOptions: readonly AppConstants.PricingCancellationUnit[] = ['hours', 'days', 'weeks', 'months'];
  protected readonly cancellationRefundKindOptions: readonly AppConstants.PricingCancellationRefundKind[] = ['percent', 'fixed_amount', 'full', 'none'];
  protected readonly soldOutLabelOptions = ['Show "Sold Out"', 'Hide from list', 'Show "Waitlist"'];
  protected resolvedConfig: ResolvedPricingEditorConfig = this.resolveConfig();
  protected wizardOpen = false;
  private readonly formFlowPopupStore = inject(FormFlowPopupStore);
  private readonly i18n = inject(I18nService);
  private readonly ownerId = this.nextOwnerId();
  protected readonly pricingEditorPopupOutletInputs = computed(() => {
    const popup = this.formFlowPopupStore.pricingEditorPopupRef();
    return {
      popup: popup?.ownerId === this.ownerId ? popup : null
    };
  });

  private idSequence = 0;
  private readonly scopeDraft = signal<RuleScopePickerState | null>(null);
  private ruleScopeMenuSession: AppMenuDispatchState | null = null;
  private readonly ruleScopeMenuDispatcher = inject(AppMenuDispatcher);
  private pricingValue: ContractTypes.PricingConfig | null | undefined = null;
  private pricingPopupDraft: ContractTypes.PricingConfig | null = null;
  private onModelChange: (value: ContractTypes.PricingConfig) => void = () => {};
  private onModelTouched: () => void = () => {};
  private lastPricingEditorPopupActionRequestId = 0;
  private readonly destroyEffects: Array<{ destroy: () => void }> = [];

  protected currentPreview!: ReturnType<PricingEditorInputComponent['calculatePreviewState']>;
  protected popupModel!: PopupModel;
  protected panelVisible = true;
  protected contentVisible = false;
  protected locked = false;
  protected summary: PricingSummaryItem[] = [];
  protected fields = this.fieldLabels();
  protected sections = this.visibleSections();
  protected runtime: ReturnType<PricingEditorInputComponent['runtimeDisplay']> = null;
  private previousPreview: PricingEditorRuntimePreview | null = null;
  private languageRevision = -1;
  protected demandMenus: ReturnType<PricingEditorInputComponent['scopeMenu']>[] = [];
  protected timeRows: ReturnType<PricingEditorInputComponent['timeRow']>[] = [];
  protected cancellationSuffixes: string[] = [];


  constructor(private readonly cdr: ChangeDetectorRef) {
    this.destroyEffects.push(
      effect(() => {
        if (this.pricingEditorPopupIsOpen()) {
          void this.formFlowPopupStore.ensurePricingEditorPopupLoaded();
        }
      }),
      effect(() => {
        const request = this.formFlowPopupStore.pricingEditorPopupActionRequest();
        if (!request || request.requestId <= this.lastPricingEditorPopupActionRequestId) {
          return;
        }
        this.lastPricingEditorPopupActionRequestId = request.requestId;
        untracked(() => this.handlePricingEditorPopupActionRequest(request));
      })
    );
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['popup'] && this.popup) {
      this.config = this.popupEditorConfig(this.popup);
      this.readOnly = this.popup.readOnly;
      this.disabled = this.popup.readOnly;
      this.syncResolvedConfig();
      this.cdr.markForCheck();
      this.writeValue(PricingBuilder.clonePricingConfig(this.popup.value as ContractTypes.PricingConfig));
      this.originalValue = PricingBuilder.clonePricingConfig(this.workingPricing);
      this.draftValue = PricingBuilder.clonePricingConfig(this.workingPricing);
      this.locallyDirty = false;
      this.popupModel = this.pricingPopupModel(this.popup);
      return;
    }
    if (changes['readOnly'] || changes['disabled']) this.prepareEditor();
    if (changes['config']) {
      this.syncResolvedConfig();
      this.cdr.markForCheck();
    }
  }

  ngDoCheck(): void {
    this.syncResolvedConfig();
    const revision = this.i18n.revision();
    if (revision !== this.languageRevision) {
      this.languageRevision = revision;
      this.prepareEditor();
    }
    const visible = this.resolveConfigValue(this.config.visible, null);
    this.panelVisible = visible ?? (!this.locked || this.workingPricing.enabled);
    this.contentVisible = visible === true || this.workingPricing.enabled;
    const source = this.resolveConfigValue(this.config.runtimePreview, null);
    if (this.previousPreview !== source) {
      this.previousPreview = source;
      this.runtime = this.runtimeDisplay(source);
    }
  }

  ngOnDestroy(): void {
    this.destroyEffects.forEach(item => item.destroy());
    if (this.pricingEditorPopupIsOpen()) {
      this.formFlowPopupStore.closePricingEditorPopup(this.ownerId);
    }
  }

  writeValue(value: ContractTypes.PricingConfig | null | undefined): void {
    this.pricingValue = value;
    this.syncWorkingPricing();
    this.cdr.markForCheck();
  }

  registerOnChange(fn: (value: ContractTypes.PricingConfig) => void): void {
    this.onModelChange = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.onModelTouched = fn;
  }

  setDisabledState(isDisabled: boolean): void {
    this.disabled = isDisabled;
    this.prepareEditor();
    this.cdr.markForCheck();
  }

  protected readonly taxModeChoices = this.taxModeOptions.map(value => ({ value, label: this.taxModeLabel(value) }));
  protected readonly roundingChoices = this.roundingOptions.map(value => ({ value, label: this.roundingLabel(value) }));
  protected readonly demandOperatorChoices = this.demandOperatorOptions.map(value => ({ value, label: this.operatorLabel(value) }));
  protected readonly timeTriggerChoices = this.timeTriggerOptions.map(value => ({ value, label: this.timeTriggerLabel(value) }));
  protected readonly cancellationUnitChoices = this.cancellationUnitOptions.map(value => ({ value, label: this.cancellationUnitLabel(value) }));
  protected readonly cancellationRefundKindChoices = this.cancellationRefundKindOptions.map(value => ({ value, label: this.cancellationRefundKindLabel(value) }));
  protected readonly actionKindChoices = this.actionKindOptions.map(value => ({ value, label: this.actionLabel(value) }));

  private fieldLabels() {
    return {
      basePriceFieldLabel: this.basePriceFieldLabel(),
      minimumPriceFieldLabel: this.minimumPriceFieldLabel(),
      maximumPriceFieldLabel: this.maximumPriceFieldLabel(),
      pricingBaseSummaryLabel: this.pricingBaseSummaryLabel(),
      chargeTypeFieldLabel: this.chargeTypeFieldLabel(),
      quantityThresholdLabel: this.quantityThresholdLabel(),
      quantityDisabledHint: this.quantityDisabledHint(),
      chargeTypes: this.resolvedConfig.chargeTypeOptions.map(value => ({ value, label: this.chargeTypeLabel(value) }))
    };
  }

  private visibleSections() {
    return {
      showDemandSection: this.showDemandSection(),
      showTimeSection: this.showTimeSection(),
      showSlotSection: this.showSlotSection(),
      showQuantitySection: this.showQuantitySection(),
      showCancellationSection: this.showCancellationSection(),
      showAudienceSection: this.showAudienceSection(),
      subtitleKey: this.subtitleKey()
    };
  }

  private prepareEditor(): void {
    this.locked = this.editorLocked();
    this.sections = this.visibleSections();
    this.selectedCurrency.set(this.workingPricing.currency);
    this.currentPreview = this.calculatePreviewState();
    this.summary = this.resolvedConfig.showPreview ? this.pricingSummaryItems() : [];
    this.runtime = this.runtimeDisplay(this.previousPreview);
    this.demandMenus = this.workingPricing.demandRules.map(rule => this.scopeMenu('demand', rule));
    this.timeRows = this.workingPricing.timeRules.map(rule => this.timeRow(rule));
    this.cancellationSuffixes = this.workingPricing.cancellationPolicy.rules.map(rule => this.cancellationRuleValueSuffix(rule));
  }

  private scopeMenu(kind: 'demand' | 'time', rule: PricingScopedRule) {
    return {
      id: this.ruleScopeMenuId(kind, rule), title: this.ruleScopeMenuTitle(kind),
      trigger: this.ruleScopeMenuTrigger(kind, rule),
      items: this.resolvedConfig.allowSlotFeatures ? this.ruleScopeMenuItems(kind, rule) : []
    };
  }

  private timeRow(rule: ContractTypes.PricingTimeRule) {
    return {
      menu: this.scopeMenu('time', rule),
      start: this.isoDateToDate(rule.specificDateStart), end: this.isoDateToDate(rule.specificDateEnd)
    };
  }

  private actionLabel(action: AppConstants.PricingRuleActionKind): string {
    switch (action) {
      case 'decrease_percent':
        return 'pricing.action.decrease.percent';
      case 'increase_amount':
        return 'pricing.action.increase.amount';
      case 'decrease_amount':
        return 'pricing.action.decrease.amount';
      case 'set_exact_price':
        return 'pricing.action.set.exact';
      default:
        return 'pricing.action.increase.percent';
    }
  }

  protected chargeTypeLabel(chargeType: AppConstants.PricingChargeType): string {
    switch (chargeType) {
      case 'per_booking':
        return this.resolvedConfig.context === 'asset'
          ? 'pricing.charge.per.booking.day'
          : 'pricing.charge.per.booking';
      case 'per_slot':
        return 'pricing.charge.per.slot';
      default:
        return this.resolvedConfig.context === 'asset'
          ? 'pricing.charge.per.item.day'
          : 'pricing.charge.per.attendee';
    }
  }

  protected basePriceFieldLabel(): string {
    return this.resolvedConfig.context === 'asset'
      ? 'pricing.asset.base.daily.rate'
      : 'pricing.base.price';
  }

  protected minimumPriceFieldLabel(): string {
    return this.resolvedConfig.context === 'asset'
      ? 'pricing.asset.minimum.daily.rate'
      : 'pricing.minimum';
  }

  protected maximumPriceFieldLabel(): string {
    return this.resolvedConfig.context === 'asset'
      ? 'pricing.asset.maximum.daily.rate'
      : 'pricing.maximum';
  }

  protected pricingBaseSummaryLabel(): string {
    return this.resolvedConfig.context === 'asset'
      ? 'pricing.asset.daily.rate'
      : 'pricing.base';
  }

  protected chargeTypeFieldLabel(): string {
    return this.resolvedConfig.context === 'asset' ? 'pricing.charge.basis' : 'pricing.charge.type';
  }

  protected quantityThresholdLabel(): string {
    return this.resolvedConfig.context === 'asset'
      ? 'pricing.asset.quantity.minimum'
      : 'pricing.event.quantity.minimum';
  }

  protected quantityDisabledHint(): string {
    return this.resolvedConfig.context === 'asset'
      ? 'pricing.asset.quantity.disabled.hint'
      : 'pricing.quantity.disabled.hint';
  }

  protected roundingLabel(rounding: AppConstants.PricingRoundingMode): string {
    switch (rounding) {
      case 'whole':
        return 'pricing.rounding.whole';
      case 'half':
        return 'pricing.rounding.half';
      default:
        return 'pricing.rounding.none';
    }
  }

  protected taxModeLabel(mode: AppConstants.PricingTaxMode): string {
    return mode === 'included' ? 'included' : 'pricing.tax.excluded';
  }

  protected operatorLabel(operator: AppConstants.PricingDemandOperator): string {
    return operator === 'lte' ? '<=' : '>=';
  }

  protected ruleScopeLabel(scope: AppConstants.PricingRuleScope): string {
    return scope === 'selected_slots' ? 'pricing.slots.selected' : 'pricing.slots.all';
  }

  protected timeTriggerLabel(trigger: AppConstants.PricingTimeRuleTrigger): string {
    switch (trigger) {
      case 'hours_before_start':
        return 'pricing.time.before.start.hours';
      case 'specific_date':
        return 'pricing.time.during.range';
      default:
        return 'pricing.time.before.start.days';
    }
  }

  protected showDemandSection(): boolean {
    return this.showToggleableSection(this.workingPricing.demandRulesEnabled);
  }

  protected showTimeSection(): boolean {
    return this.showToggleableSection(this.workingPricing.timeRulesEnabled);
  }

  protected showSlotSection(): boolean {
    return this.resolvedConfig.allowSlotFeatures
      && this.showToggleableSection(this.workingPricing.slotPricingEnabled);
  }

  protected showQuantitySection(): boolean {
    return (this.resolvedConfig.context === 'event' || this.resolvedConfig.context === 'asset')
      && this.showToggleableSection(this.workingPricing.quantityRulesEnabled);
  }

  protected showCancellationSection(): boolean {
    return (this.resolvedConfig.context === 'event' || this.resolvedConfig.context === 'asset')
      && this.showToggleableSection(this.workingPricing.cancellationPolicy.enabled);
  }

  protected showAudienceSection(): boolean {
    return this.resolvedConfig.showAudienceSection
      && this.showToggleableSection(this.workingPricing.audience.enabled);
  }

  private showToggleableSection(enabled: boolean): boolean {
    return !this.editorLocked() || enabled;
  }

  protected isPricingEnabled(): boolean {
    return this.workingPricing.enabled === true;
  }

  protected usesSummaryPopup(): boolean {
    return this.resolvedConfig.presentation === 'popup-summary';
  }

  protected editorLocked(): boolean {
    return this.readOnly || this.disabled;
  }

  protected subtitleKey(): PricingEditorSubtitleKey {
    if (this.editorLocked()) {
      return 'none';
    }
    switch (this.resolvedConfig.context) {
      case 'asset':
        return 'asset';
      case 'subevent':
        return 'subevent';
      default:
        return this.isPricingEnabled() ? 'event-enabled' : 'event-disabled';
    }
  }

  protected openWizard(): void {
    if (this.editorLocked() || !this.usesSummaryPopup()) {
      return;
    }
    this.pricingPopupDraft = PricingBuilder.clonePricingConfig(this.workingPricing);
    this.wizardOpen = true;
    this.formFlowPopupStore.openPricingEditorPopup(this.buildPricingEditorPopupState());
    this.cdr.markForCheck();
  }

  protected closeWizard(event?: Event): void {
    event?.preventDefault();
    event?.stopPropagation();
    this.wizardOpen = false;
    this.pricingPopupDraft = null;
    this.formFlowPopupStore.closePricingEditorPopup(this.ownerId);
    this.closeRuleScopePicker();
    this.cdr.markForCheck();
  }

  private pricingWizardPopupZIndex(): number {
    return 4600;
  }

  private pricingWizardTitle(): string {
    switch (this.resolvedConfig.context) {
      case 'asset':
        return 'pricing.asset.setup.title';
      case 'subevent':
        return 'pricing.optional.setup.title';
      default:
        return 'pricing.setup.title';
    }
  }

  private pricingWizardSubtitle(): string {
    return 'pricing.setup.subtitle';
  }

  private buildPricingEditorPopupState(): FormFlowPricingEditorPopupState {
    return {
      ownerId: this.ownerId,
      title: this.pricingWizardTitle(),
      subtitle: this.pricingWizardSubtitle(),
      zIndex: this.pricingWizardPopupZIndex(),
      value: PricingBuilder.clonePricingConfig(this.pricingPopupDraft ?? this.workingPricing),
      config: this.pricingPopupEditorConfig(),
      readOnly: this.editorLocked(),
      canSave: this.canSavePricingPopupDraft()
    };
  }

  private pricingPopupEditorConfig(): PricingEditorConfig {
    return {
      ...this.config,
      presentation: 'inline',
      embedded: true
    };
  }

  private updatePricingEditorPopupState(): void {
    if (!this.pricingEditorPopupIsOpen()) {
      return;
    }
    this.formFlowPopupStore.updatePricingEditorPopup(this.buildPricingEditorPopupState());
  }

  protected readonly pricingEditorPopupComponent = computed<Type<unknown> | null>(() => {
    return this.pricingEditorPopupIsOpen()
      ? this.formFlowPopupStore.pricingEditorPopupComponent()
      : null;
  });

  private pricingEditorPopupIsOpen(): boolean {
    return this.formFlowPopupStore.pricingEditorPopupRef()?.ownerId === this.ownerId;
  }

  private commitPricingPopupDraft(value: unknown, event?: Event): void {
    event?.preventDefault();
    event?.stopPropagation();
    this.pricingPopupDraft = this.normalizePricingWithCapabilities(value as ContractTypes.PricingConfig);
    if (this.hasInvalidPriceBounds(this.pricingPopupDraft)) {
      return;
    }
    if (!this.canSavePricingPopupDraft()) {
      return;
    }
    this.workingPricing = this.normalizePricingWithCapabilities(this.pricingPopupDraft ?? this.workingPricing);
    this.emitPricing();
    this.closeWizard();
  }

  private canSavePricingPopupDraft(): boolean {
    if (this.editorLocked()) {
      return false;
    }
    const draft = this.normalizePricingWithCapabilities(this.pricingPopupDraft ?? this.workingPricing);
    const current = this.normalizePricingWithCapabilities(this.pricingValue ?? this.workingPricing);
    return JSON.stringify(draft) !== JSON.stringify(current);
  }

  private handlePricingEditorPopupActionRequest(request: FormFlowPricingEditorPopupActionRequest): void {
    if (request.ownerId !== this.ownerId) {
      return;
    }
    switch (request.kind) {
      case 'close':
        this.closeWizard(request.event);
        return;
      case 'save':
        this.commitPricingPopupDraft(request.value, request.event);
        return;
    }
  }

  protected togglePricingEnabled(): void {
    if (this.editorLocked()) {
      return;
    }
    this.workingPricing.enabled = !this.workingPricing.enabled;
    if (!this.workingPricing.enabled) {
      this.closeWizard();
    }
    this.emitPricing();
  }

  protected onStringFieldChange(): void {
    this.emitPricing();
  }

  protected normalizeNumberInput(event: Event): void {
    const input = event.target;
    if (!(input instanceof HTMLInputElement) || input.type !== 'number') {
      return;
    }
    // Angular parses the number for ngModel but can leave "01" in the input.
    // Keep decimal input such as "0.05" and "1.20" intact while typing.
    const normalized = input.value.replace(/^(-?)0+(?=\d)/, '$1');
    if (normalized !== input.value) {
      input.value = normalized;
    }
  }

  protected onBasePriceChange(value: number | string): void {
    this.workingPricing.basePrice = this.parseMoney(value) ?? 0;
    this.emitPricing();
  }

  protected onNullableMoneyFieldChange(field: 'minPrice' | 'maxPrice', value: number | string): void {
    this.workingPricing[field] = this.parseMoney(value);
    this.priceBoundsInvalid = false;
    this.emitPricing();
  }

  protected validatePriceBounds(revealError = false): boolean {
    this.priceBoundsInvalid = this.hasInvalidPriceBounds(this.workingPricing);
    if (this.priceBoundsInvalid && revealError) {
      this.pricingMaximumInput?.nativeElement.scrollIntoView({ block: 'center' });
    }
    this.cdr.markForCheck();
    return !this.priceBoundsInvalid;
  }

  protected onPriceBoundsBlur(): void {
    if (this.hasInvalidPriceBounds(this.workingPricing)) {
      this.workingPricing.maxPrice = this.workingPricing.minPrice;
      this.priceBoundsInvalid = false;
      this.emitPricing();
    }
  }

  private hasInvalidPriceBounds(pricing: ContractTypes.PricingConfig): boolean {
    return pricing.minPrice !== null && pricing.maxPrice !== null && pricing.maxPrice < pricing.minPrice;
  }

  protected onAudienceMoneyFieldChange(field: 'memberPrice' | 'vipPrice', value: number | string): void {
    this.workingPricing.audience[field] = this.parseMoney(value);
    this.emitPricing();
  }

  protected onAudienceDiscountChange(value: number | string): void {
    this.workingPricing.audience.inviteOnlyDiscountPercent = this.parsePercent(value);
    this.emitPricing();
  }

  protected toggleDemandRulesEnabled(): void {
    if (this.readOnly) {
      return;
    }
    this.workingPricing.demandRulesEnabled = !this.workingPricing.demandRulesEnabled;
    if (this.workingPricing.demandRulesEnabled && this.workingPricing.demandRules.length === 0) {
      this.workingPricing.demandRules = [this.createDefaultDemandRule()];
    }
    this.emitPricing();
  }

  protected toggleQuantityRulesEnabled(): void {
    if (this.readOnly) {
      return;
    }
    this.workingPricing.quantityRulesEnabled = !this.workingPricing.quantityRulesEnabled;
    if (this.workingPricing.quantityRulesEnabled && this.workingPricing.quantityRules.length === 0) {
      this.workingPricing.quantityRules = [this.createDefaultQuantityRule()];
    }
    this.emitPricing();
  }

  protected toggleTimeRulesEnabled(): void {
    if (this.readOnly) {
      return;
    }
    this.workingPricing.timeRulesEnabled = !this.workingPricing.timeRulesEnabled;
    if (this.workingPricing.timeRulesEnabled && this.workingPricing.timeRules.length === 0) {
      this.workingPricing.timeRules = [this.createDefaultTimeRule()];
    }
    this.emitPricing();
  }

  protected toggleAudienceEnabled(): void {
    if (this.readOnly) {
      return;
    }
    this.workingPricing.audience.enabled = !this.workingPricing.audience.enabled;
    this.emitPricing();
  }

  protected toggleCancellationPolicyEnabled(): void {
    if (this.readOnly) {
      return;
    }
    this.workingPricing.cancellationPolicy.enabled = !this.workingPricing.cancellationPolicy.enabled;
    if (this.workingPricing.cancellationPolicy.enabled && this.workingPricing.cancellationPolicy.rules.length === 0) {
      this.workingPricing.cancellationPolicy.rules = [this.createDefaultCancellationRule()];
    }
    this.emitPricing();
  }

  protected addDemandRule(): void {
    if (this.readOnly) {
      return;
    }
    this.workingPricing.demandRules = [
      ...this.workingPricing.demandRules,
      this.createDefaultDemandRule()
    ];
    this.workingPricing.demandRulesEnabled = true;
    this.emitPricing();
  }

  protected removeDemandRule(index: number): void {
    if (this.readOnly || index < 0 || index >= this.workingPricing.demandRules.length) {
      return;
    }
    this.workingPricing.demandRules = this.workingPricing.demandRules.filter((_, itemIndex) => itemIndex !== index);
    this.emitPricing();
  }

  protected addQuantityRule(): void {
    if (this.readOnly) {
      return;
    }
    this.workingPricing.quantityRules = [
      ...this.workingPricing.quantityRules,
      this.createDefaultQuantityRule()
    ];
    this.workingPricing.quantityRulesEnabled = true;
    this.emitPricing();
  }

  protected removeQuantityRule(index: number): void {
    if (this.readOnly || index < 0 || index >= this.workingPricing.quantityRules.length) {
      return;
    }
    this.workingPricing.quantityRules = this.workingPricing.quantityRules.filter((_, itemIndex) => itemIndex !== index);
    this.emitPricing();
  }

  protected addTimeRule(): void {
    if (this.readOnly) {
      return;
    }
    this.workingPricing.timeRules = [
      ...this.workingPricing.timeRules,
      this.createDefaultTimeRule()
    ];
    this.workingPricing.timeRulesEnabled = true;
    this.emitPricing();
  }

  protected removeTimeRule(index: number): void {
    if (this.readOnly || index < 0 || index >= this.workingPricing.timeRules.length) {
      return;
    }
    this.workingPricing.timeRules = this.workingPricing.timeRules.filter((_, itemIndex) => itemIndex !== index);
    this.emitPricing();
  }

  protected addCancellationRule(): void {
    if (this.readOnly) {
      return;
    }
    this.workingPricing.cancellationPolicy.rules = [
      ...this.workingPricing.cancellationPolicy.rules,
      this.createDefaultCancellationRule()
    ];
    this.workingPricing.cancellationPolicy.enabled = true;
    this.emitPricing();
  }

  protected removeCancellationRule(index: number): void {
    if (this.readOnly || index < 0 || index >= this.workingPricing.cancellationPolicy.rules.length) {
      return;
    }
    this.workingPricing.cancellationPolicy.rules = this.workingPricing.cancellationPolicy.rules
      .filter((_, itemIndex) => itemIndex !== index);
    this.emitPricing();
  }

  protected addPromoCode(): void {
    if (this.readOnly) {
      return;
    }
    this.workingPricing.audience.promoCodes = [
      ...this.workingPricing.audience.promoCodes,
      {
        id: this.nextId('promo'),
        code: '',
        action: {
          kind: 'decrease_percent',
          value: 10
        }
      }
    ];
    this.workingPricing.audience.enabled = true;
    this.emitPricing();
  }

  protected removePromoCode(index: number): void {
    if (this.readOnly || index < 0 || index >= this.workingPricing.audience.promoCodes.length) {
      return;
    }
    this.workingPricing.audience.promoCodes = this.workingPricing.audience.promoCodes.filter((_, itemIndex) => itemIndex !== index);
    this.emitPricing();
  }

  protected onDemandRuleThresholdChange(rule: ContractTypes.PricingDemandRule, value: number | string): void {
    rule.capacityFilledPercent = this.parsePercent(value) ?? rule.capacityFilledPercent;
    this.emitPricing();
  }



  protected onRuleActionValueChange(
    rule: { action: ContractTypes.PricingAction },
    value: number | string
  ): void {
    rule.action.value = this.parseMoney(value) ?? 0;
    this.emitPricing();
  }

  protected onQuantityRuleMinChange(rule: ContractTypes.PricingQuantityRule, value: number | string): void {
    rule.minQuantity = this.parseInteger(value) ?? rule.minQuantity;
    rule.minQuantity = Math.max(1, rule.minQuantity);
    this.emitPricing();
  }



  protected onDemandRuleScopeChange(rule: ContractTypes.PricingDemandRule, scope: AppConstants.PricingRuleScope): void {
    rule.appliesTo = scope;
    if (scope === 'all_slots') {
      rule.slotIds = [];
    }
    this.emitPricing();
  }

  protected onDemandRuleSlotIdsChange(rule: ContractTypes.PricingDemandRule, value: string[] | null | undefined): void {
    rule.slotIds = Array.isArray(value) ? value.map(item => `${item}`.trim()).filter(item => item.length > 0) : [];
    this.emitPricing();
  }

  protected onTimeRuleOffsetChange(rule: ContractTypes.PricingTimeRule, value: number | string): void {
    rule.offsetValue = this.parseInteger(value);
    this.emitPricing();
  }

  protected onTimeRuleRangeStartChange(rule: ContractTypes.PricingTimeRule, value: Date | null): void {
    const normalized = this.dateToIsoDate(value);
    rule.specificDateStart = normalized;
    if (!normalized) {
      rule.specificDateEnd = null;
      this.emitPricing();
      return;
    }
    if (!rule.specificDateEnd || rule.specificDateEnd < normalized) {
      rule.specificDateEnd = normalized;
    }
    this.emitPricing();
  }

  protected onTimeRuleRangeEndChange(rule: ContractTypes.PricingTimeRule, value: Date | null): void {
    const normalized = this.dateToIsoDate(value);
    rule.specificDateEnd = normalized;
    if (!normalized) {
      rule.specificDateStart = null;
      this.emitPricing();
      return;
    }
    if (!rule.specificDateStart || rule.specificDateStart > normalized) {
      rule.specificDateStart = normalized;
    }
    this.emitPricing();
  }



  protected cancellationUnitLabel(unit: AppConstants.PricingCancellationUnit): string {
    switch (unit) {
      case 'hours':
        return 'pricing.hours.before.start';
      case 'weeks':
        return 'pricing.weeks.before.start';
      case 'months':
        return 'pricing.months.before.start';
      default:
        return 'pricing.days.before.start';
    }
  }

  protected cancellationRefundKindLabel(kind: AppConstants.PricingCancellationRefundKind): string {
    switch (kind) {
      case 'fixed_amount':
        return 'pricing.refund.fixed';
      case 'full':
        return 'full.refund';
      case 'none':
        return 'no.refund';
      default:
        return 'pricing.refund.percent';
    }
  }

  protected cancellationRuleValueSuffix(rule: ContractTypes.PricingCancellationRule): string {
    if (rule.refundKind === 'percent') {
      return '%';
    }
    if (rule.refundKind === 'fixed_amount') {
      return this.workingPricing.currency;
    }
    return 'Auto';
  }

  protected onCancellationRuleOffsetChange(rule: ContractTypes.PricingCancellationRule, value: number | string): void {
    rule.offsetValue = this.parseInteger(value);
    this.emitPricing();
  }

  protected onCancellationRuleRefundKindChange(
    rule: ContractTypes.PricingCancellationRule,
    value: AppConstants.PricingCancellationRefundKind
  ): void {
    rule.refundKind = value;
    if (value === 'percent') {
      rule.refundValue = rule.refundValue ?? 100;
    } else if (value === 'fixed_amount') {
      rule.refundValue = rule.refundValue ?? this.workingPricing.basePrice;
    } else {
      rule.refundValue = null;
    }
    this.emitPricing();
  }

  protected onCancellationRuleRefundValueChange(rule: ContractTypes.PricingCancellationRule, value: number | string): void {
    rule.refundValue = rule.refundKind === 'percent'
      ? this.parsePercent(value)
      : this.parseMoney(value);
    this.emitPricing();
  }

  protected onTimeRuleScopeChange(rule: ContractTypes.PricingTimeRule, scope: AppConstants.PricingRuleScope): void {
    rule.appliesTo = scope;
    if (scope === 'all_slots') {
      rule.slotIds = [];
    }
    this.emitPricing();
  }

  protected onTimeRuleSlotIdsChange(rule: ContractTypes.PricingTimeRule, value: string[] | null | undefined): void {
    rule.slotIds = Array.isArray(value) ? value.map(item => `${item}`.trim()).filter(item => item.length > 0) : [];
    this.emitPricing();
  }

  protected onPromoCodeTextChange(code: ContractTypes.PricingPromoCode, value: string | null | undefined): void {
    code.code = `${value ?? ''}`.trim().toUpperCase();
    this.emitPricing();
  }

  protected onPromoCodeActionValueChange(code: ContractTypes.PricingPromoCode, value: number | string): void {
    code.action.value = this.parseMoney(value) ?? 0;
    this.emitPricing();
  }

  protected onSlotPricingEnabledChange(value: boolean): void {
    this.workingPricing.slotPricingEnabled = value;
    this.emitPricing();
  }

  protected onSlotOverridesChange(overrides: ContractTypes.PricingSlotOverride[]): void {
    this.workingPricing.slotOverrides = overrides.map(item => ({ ...item }));
    this.emitPricing();
  }

  protected ruleScopeMenuTitle(kind: 'demand' | 'time'): string {
    return kind === 'time' ? 'pricing.time.rule.slots' : 'pricing.demand.rule.slots';
  }

  protected ruleScopeMenuId(kind: 'demand' | 'time', rule: PricingScopedRule): string {
    return `pricing-${kind}-scope-${rule.id}`;
  }

  protected ruleScopeButtonLabel(rule: PricingScopedRule): string {
    if (rule.appliesTo !== 'selected_slots') {
      return 'pricing.slots.all';
    }
    if ((rule.slotIds?.length ?? 0) === 0) {
      return 'pricing.slots.specific';
    }
    if (rule.slotIds.length === 1) {
      return this.slotLabelById(rule.slotIds[0]) || 'pricing.slots.specific';
    }
    return `${rule.slotIds.length} slots selected`;
  }

  protected ruleScopeMenuTrigger(kind: 'demand' | 'time', rule: PricingScopedRule): AppMenuTrigger {
    return {
      id: `${kind}-${rule.id}-scope`,
      label: this.ruleScopeButtonLabel(rule),
      icon: 'view_week',
      trailingIcon: 'expand_more',
      openTrailingIcon: 'expand_less',
      palette: 'mint',
      layout: 'field',
      disabled: this.readOnly
    };
  }

  protected ruleScopeMenuItems(
    kind: 'demand' | 'time',
    rule: PricingScopedRule,
    state: PricingScopedRule | RuleScopePickerState = rule
  ): readonly AppMenuItem<string, RuleScopeMenuContext>[] {
    const selectedSlots = new Set(state?.slotIds ?? []);
    const items: AppMenuItem<string, RuleScopeMenuContext>[] = [
      {
        id: `${kind}-${rule.id}-all-slots`,
        label: 'pricing.slots.all',
        icon: 'view_week',
        kind: 'radio',
        palette: 'mint',
        checked: state?.appliesTo === 'all_slots',
        closeOnSelect: false,
        context: {
          action: 'select-scope',
          kind,
          ruleId: rule.id,
          scope: 'all_slots'
        }
      },
      {
        id: `${kind}-${rule.id}-specific-slots`,
        label: 'pricing.slots.specific',
        icon: 'view_list',
        kind: 'radio',
        palette: 'teal',
        checked: state?.appliesTo === 'selected_slots',
        disabled: this.resolvedConfig.slotCatalog.length === 0,
        closeOnSelect: false,
        context: {
          action: 'select-scope',
          kind,
          ruleId: rule.id,
          scope: 'selected_slots'
        }
      }
    ];
    if (state?.appliesTo === 'selected_slots') {
      items.push({
        id: `${kind}-${rule.id}-slot-section`,
        label: 'event.editor.slots.title',
        kind: 'section'
      });
      items.push(...this.resolvedConfig.slotCatalog.map(slot => ({
        id: `${kind}-${rule.id}-slot-${slot.id}`,
        label: slot.label,
        description: this.slotScopeWindowLabel(slot),
        icon: 'event',
        kind: 'checkbox' as const,
        palette: 'blue' as const,
        checked: selectedSlots.has(slot.id),
        closeOnSelect: false,
        context: {
          action: 'toggle-slot' as const,
          kind,
          ruleId: rule.id,
          slotId: slot.id
        }
      })));
    }
    items.push(
      {
        id: `${kind}-${rule.id}-apply-divider`,
        kind: 'divider'
      },
      {
        id: `${kind}-${rule.id}-apply`,
        label: 'apply',
        icon: 'done',
        kind: 'action',
        layout: 'action',
        palette: 'green',
        disabled: !state || (state.appliesTo === 'selected_slots' && state.slotIds.length === 0),
        closeOnSelect: false,
        context: {
          action: 'apply',
          kind,
          ruleId: rule.id
        }
      }
    );
    return items;
  }

  protected readonly activeScopeItems = computed(() => {
    const activeMenu = this.ruleScopeMenuDispatcher.activeMenu();
    const state = this.scopeDraft();
    const rule = this.currentRuleScopeRule();
    return state && rule && activeMenu && this.ruleScopeMenuSession === activeMenu
      ? this.ruleScopeMenuItems(state.kind, rule, state)
      : null;
  });

  protected onRuleScopeMenuSelect(event: AppMenuItemSelectEvent<string, unknown>): void {
    const routedContext = event.context as { select?: () => void } | undefined;
    if (typeof routedContext?.select === 'function') {
      routedContext.select();
      return;
    }
    const context = event.context as RuleScopeMenuContext | undefined;
    if (!context || !this.prepareRuleScopeDraft(context)) {
      return;
    }
    if (context.action === 'select-scope' && context.scope) {
      this.selectRuleScopeDraftMode(context.scope, event.sourceEvent);
      return;
    }
    if (context.action === 'toggle-slot' && context.slotId) {
      this.toggleRuleScopeDraftSlot(context.slotId, event.sourceEvent);
      return;
    }
    if (context.action === 'apply') {
      this.applyCurrentRuleScopeDraft(event.sourceEvent);
      this.ruleScopeMenuDispatcher.close();
    }
  }

  protected selectRuleScopeDraftMode(scope: AppConstants.PricingRuleScope, event?: Event): void {
    const draft = this.scopeDraft();
    event?.stopPropagation();
    if (!draft) {
      return;
    }
    this.scopeDraft.set({
      ...draft,
      appliesTo: scope,
      slotIds: scope === 'all_slots'
        ? []
        : (draft.slotIds.length > 0 ? [...draft.slotIds] : this.defaultDraftSlotIds())
    });
    this.cdr.markForCheck();
  }

  protected toggleRuleScopeDraftSlot(slotId: string, event?: Event): void {
    const draft = this.scopeDraft();
    event?.stopPropagation();
    if (!draft || draft.appliesTo !== 'selected_slots') {
      return;
    }
    const normalizedSlotId = `${slotId}`.trim();
    if (!normalizedSlotId) {
      return;
    }
    const slotIds = new Set(draft.slotIds);
    if (slotIds.has(normalizedSlotId)) {
      slotIds.delete(normalizedSlotId);
    } else {
      slotIds.add(normalizedSlotId);
    }
    this.scopeDraft.set({
      ...draft,
      slotIds: [...slotIds]
    });
    this.cdr.markForCheck();
  }

  protected canApplyRuleScopeDraft(): boolean {
    const draft = this.scopeDraft();
    if (!draft) {
      return false;
    }
    return draft.appliesTo === 'all_slots' || draft.slotIds.length > 0;
  }

  protected applyCurrentRuleScopeDraft(event?: Event): void {
    const draft = this.scopeDraft();
    event?.stopPropagation();
    const rule = this.currentRuleScopeRule();
    if (!rule || !draft || !this.canApplyRuleScopeDraft()) {
      return;
    }
    rule.appliesTo = draft.appliesTo;
    rule.slotIds = rule.appliesTo === 'selected_slots'
      ? [...draft.slotIds]
      : [];
    this.closeRuleScopePicker();
    this.emitPricing();
  }

  protected slotScopeWindowLabel(slot: ContractTypes.PricingSlotReference): string {
    const start = this.formatSlotTime(slot.startAt);
    const end = this.formatSlotTime(slot.endAt);
    if (!start && !end) {
      return this.i18n.translate('pricing.slot.time.follows');
    }
    if (!start) {
      return `Ends ${end}`;
    }
    if (!end) {
      return `Starts ${start}`;
    }
    return `${start} - ${end}`;
  }

  @HostListener('document:keydown.escape', ['$event'])
  protected onEscape(event: Event): void {
    const keyboardEvent = event as KeyboardEvent;
    if (!this.scopeDraft() && !this.wizardOpen) {
      return;
    }
    keyboardEvent.preventDefault();
    keyboardEvent.stopPropagation();
    if (this.scopeDraft()) {
      this.closeRuleScopePicker();
      return;
    }
    if (this.wizardOpen) {
      this.closeWizard();
    }
  }

  private calculatePreviewState() {
    const normalized = this.workingPricing;
    const activeSlotOverride = normalized.slotPricingEnabled
      ? normalized.slotOverrides.find(item => item.price !== null) ?? null
      : null;
    const previewSlotId = activeSlotOverride?.slotId ?? null;
    let runningPrice = activeSlotOverride?.price ?? normalized.basePrice;
    const basePrice = runningPrice;
    let quantityLabel: string | null = null;

    if (this.showQuantitySection() && normalized.quantityRulesEnabled && normalized.quantityRules.length > 0) {
      const previewQuantity = this.previewQuantityForRules(normalized.quantityRules);
      quantityLabel = `Quantity pricing (per ${previewQuantity} ${previewQuantity === 1 ? 'item' : 'items'})`;
      for (const rule of normalized.quantityRules) {
        if (!this.matchesQuantityRule(rule, previewQuantity)) {
          continue;
        }
        runningPrice = this.applyRuleAction(runningPrice, rule.action);
      }
    }
    const priceAfterQuantity = runningPrice;

    if (this.showDemandSection() && normalized.demandRulesEnabled) {
      for (const rule of normalized.demandRules) {
        if (!this.matchesDemandRule(rule, 50, previewSlotId)) {
          continue;
        }
        runningPrice = this.applyRuleAction(runningPrice, rule.action);
      }
    }
    const priceAfterDemand = runningPrice;

    if (this.showTimeSection() && normalized.timeRulesEnabled) {
      for (const rule of normalized.timeRules) {
        if (!this.matchesTimeRule(rule, 72, previewSlotId)) {
          continue;
        }
        runningPrice = this.applyRuleAction(runningPrice, rule.action);
      }
    }

    const clamped = this.clampPrice(runningPrice);
    const quantityDelta = priceAfterQuantity - basePrice;
    const demandDelta = priceAfterDemand - priceAfterQuantity;
    const timeDelta = clamped - priceAfterDemand;
    return {
      basePrice: PricingBuilder.formatMoney(basePrice, normalized.currency),
      quantityLabel,
      quantityDelta, demandDelta, timeDelta,
      quantityAmount: this.formatAdjustment(quantityDelta, normalized.currency),
      demandAmount: this.formatAdjustment(demandDelta, normalized.currency),
      timeAmount: this.formatAdjustment(timeDelta, normalized.currency),
      finalPrice: PricingBuilder.formatMoney(this.applyRounding(clamped), normalized.currency)
    };
  }

  private formatAdjustment(amount: number, currency: string): string {
    const sign = amount > 0 ? '+' : amount < 0 ? '-' : '';
    return sign + PricingBuilder.formatMoney(Math.abs(amount), currency);
  }

  private runtimeDisplay(preview: PricingEditorRuntimePreview | null) {
    if (!preview) {
      return null;
    }
    const currency = `${preview.currency ?? this.workingPricing.currency ?? 'USD'}`.trim() || 'USD';
    const rows = (preview.rows ?? []).map(row => ({
      key: `${row.key ?? row.label ?? 'pricing'}`.trim() || 'pricing',
      label: `${row.label ?? 'Pricing'}`.trim() || 'Pricing',
      detail: `${row.detail ?? ''}`.trim() || null,
      amount: Number.isFinite(row.amount) ? Number(row.amount) : null,
      currency: `${row.currency ?? currency}`.trim() || currency,
      multiplier: Number.isFinite(row.multiplier) ? Math.max(1, Math.trunc(Number(row.multiplier))) : null
    })).filter(row => row.label);
    const normalized = { ...preview, currency, rows };
    const base = this.runtimeBaseRow(normalized);
    return {
      rows,
      baseLabel: this.i18n.translate(base?.label || this.fields.pricingBaseSummaryLabel),
      baseAmount: PricingBuilder.formatMoney(Math.max(0, Number(base?.amount) || 0), currency),
      adjustments: rows.filter(row => row.key !== base?.key).map((row, index) => ({
        id: `${row.key || row.label || 'row'}-${index}`,
        label: this.runtimeRowLabel(row),
        amount: row.amount ?? 0,
        amountLabel: this.runtimeRowAmount(row, currency)
      })),
      billing: this.runtimeAssetBillingExplanation(normalized),
      total: PricingBuilder.formatMoney(Math.max(0, Number(preview.totalAmount) || 0), currency),
      emptyLabel: preview.emptyLabel?.trim() || null
    };
  }

  protected runtimeRowLabel(row: PricingEditorRuntimePreviewRow): string {
    const multiplier = Math.max(1, Math.trunc(Number(row.multiplier) || 1));
    const translatedLabel = this.i18n.translate(row.label);
    const label = row.detail
      ? `${translatedLabel} · ${row.detail}`
      : translatedLabel;
    return multiplier > 1 ? `${label} × ${multiplier}` : label;
  }

  protected runtimeRowAmount(row: PricingEditorRuntimePreviewRow, fallbackCurrency: string): string {
    if (!Number.isFinite(row.amount)) {
      return '';
    }
    return this.formatAdjustment(Number(row.amount), row.currency || fallbackCurrency);
  }

  protected runtimeAssetBillingExplanation(preview: PricingEditorRuntimePreview): string {
    if (this.resolvedConfig.context !== 'asset' || preview.rows.length === 0) {
      return '';
    }
    const durationMultiplier = preview.rows.find(row => row.key === 'duration')?.multiplier ?? 1;
    const quantityMultiplier = preview.rows.find(row => row.key === 'quantity')?.multiplier ?? 1;
    const dailyRate = preview.rows
      .filter(row => row.key !== 'duration' && row.key !== 'quantity')
      .reduce((sum, row) => sum + (Number(row.amount) || 0), 0);
    return this.i18n.translateParams('pricing.asset.billing.explanation', {
      rate: PricingBuilder.formatMoney(Math.max(0, dailyRate), preview.currency || this.workingPricing.currency),
      days: Math.max(1, durationMultiplier),
      quantity: Math.max(1, quantityMultiplier)
    });
  }

  protected pricingSummaryItems(): PricingSummaryItem[] {
    const pricing = this.workingPricing;
    const items: PricingSummaryItem[] = [{
      id: 'charge',
      label: 'pricing.charge',
      value: this.chargeTypeLabel(pricing.chargeType),
      detail: this.priceBasisDetail(pricing)
    }];

    if (this.showQuantitySection() && pricing.quantityRulesEnabled && pricing.quantityRules.length > 0) {
      items.push({
        id: 'quantity',
        label: 'quantity',
        value: this.countLabel(pricing.quantityRules.length, 'rule'),
        detail: pricing.quantityRules.map(rule => this.quantityRuleSummary(rule)).join('; ')
      });
    }

    if (this.showDemandSection() && pricing.demandRulesEnabled && pricing.demandRules.length > 0) {
      pricing.demandRules.forEach((rule, index) => {
        items.push({
          id: `demand-${index}`,
          label: 'pricing.demand.rules',
          value: this.compactActionLabel(rule.action),
          detail: this.demandRuleSummary(rule)
        });
      });
    }
    if (this.showTimeSection() && pricing.timeRulesEnabled && pricing.timeRules.length > 0) {
      pricing.timeRules.forEach((rule, index) => {
        items.push({
          id: `time-${index}`,
          label: 'pricing.time.rules',
          value: this.compactActionLabel(rule.action),
          detail: this.timeRuleSummary(rule)
        });
      });
    }

    if (this.resolvedConfig.allowSlotFeatures && pricing.slotPricingEnabled) {
      const pricedOverrides = pricing.slotOverrides.filter(item => item.price !== null);
      if (pricedOverrides.length > 0) {
        items.push({
          id: 'slots',
          label: 'event.editor.slots.title',
          value: this.countLabel(pricedOverrides.length, 'override'),
          detail: pricedOverrides.slice(0, 2).map(item => `${item.label}: ${this.formatMoney(item.price)}`).join('; ')
        });
      }
    }

    if (this.showCancellationSection()) {
      const policy = pricing.cancellationPolicy;
      if (policy.enabled && policy.rules.length > 0) {
        policy.rules.forEach((rule, index) => {
          items.push({
            id: `cancellation-${index}`,
            label: 'pricing.cancellation',
            value: this.cancellationRefundLabel(rule),
            detail: this.cancellationWindowLabel(rule)
          });
        });
      } else {
        items.push({
          id: 'cancellation',
          label: 'pricing.cancellation',
          value: 'off',
          detail: 'pricing.no.reimbursement.schedule'
        });
      }
    }

    if (this.resolvedConfig.showAudienceSection && pricing.audience.enabled) {
      items.push({
        id: 'audience',
        label: 'pricing.audience',
        value: 'active',
        detail: this.audienceSummary(pricing.audience)
      });
    }

    return items;
  }

  private syncWorkingPricing(): void {
    this.priceBoundsInvalid = false;
    this.workingPricing = this.normalizePricingWithCapabilities(this.pricingValue);
    this.prepareEditor();
  }

  protected emitPricing(): void {
    this.syncMode();
    this.workingPricing = this.normalizePricingWithCapabilities(this.workingPricing);
    this.prepareEditor();

    const nextPricing = PricingBuilder.clonePricingConfig(this.workingPricing);
    this.pricingValue = nextPricing;
    this.onModelChange(nextPricing);
    this.onModelTouched();
    this.afterPricingChange(nextPricing);
    if (this.popup) this.popupModel = this.pricingPopupModel(this.popup);
    this.cdr.markForCheck();
  }

  protected afterPricingChange(nextPricing: ContractTypes.PricingConfig): void {
    if (this.popup) {
      this.draftValue = PricingBuilder.clonePricingConfig(nextPricing);
      this.locallyDirty = this.hasDraftChanges();
    }
  }

  private syncMode(): void {
    const hasDemand = this.workingPricing.demandRulesEnabled;
    const hasTime = this.workingPricing.timeRulesEnabled;
    if (hasDemand && hasTime) {
      this.workingPricing.mode = 'hybrid';
    } else if (hasDemand) {
      this.workingPricing.mode = 'demand-based';
    } else if (hasTime) {
      this.workingPricing.mode = 'time-based';
    } else {
      this.workingPricing.mode = 'fixed';
    }
  }

  private syncResolvedConfig(): void {
    const nextConfig = this.resolveConfig();
    const previous = this.resolvedConfig;
    if (previous.context === nextConfig.context && previous.presentation === nextConfig.presentation
      && previous.showAudienceSection === nextConfig.showAudienceSection && previous.showPreview === nextConfig.showPreview
      && previous.allowSlotFeatures === nextConfig.allowSlotFeatures && previous.embedded === nextConfig.embedded
      && previous.slotCatalog.length === nextConfig.slotCatalog.length
      && previous.slotCatalog.every((slot, index) => {
        const next = nextConfig.slotCatalog[index];
        return slot.id === next.id && slot.label === next.label && slot.startAt === next.startAt && slot.endAt === next.endAt;
      })) {
      return;
    }
    this.resolvedConfig = { ...nextConfig, slotCatalog: nextConfig.slotCatalog.map(slot => ({ ...slot })) };
    this.fields = this.fieldLabels();
    if (!this.usesSummaryPopup()) {
      this.wizardOpen = false;
    }
    this.syncWorkingPricing();
  }

  private resolveConfig(): ResolvedPricingEditorConfig {
    const context = this.resolveConfigValue(this.config.context, 'event');
    const allowSlotFeatures = this.resolveConfigValue(this.config.allowSlotFeatures, context === 'event') ?? context === 'event';
    return {
      context,
      presentation: this.resolveConfigValue(this.config.presentation, 'inline'),
      slotCatalog: this.resolveConfigValue(this.config.slotCatalog, []),
      showAudienceSection: this.resolveConfigValue(this.config.showAudienceSection, context === 'event') ?? context === 'event',
      showPreview: this.resolveConfigValue(this.config.showPreview, true) ?? true,
      allowSlotFeatures,
      embedded: this.resolveConfigValue(this.config.embedded, false) === true,
      chargeTypeOptions: this.resolvedConfig?.context === context && this.resolvedConfig.allowSlotFeatures === allowSlotFeatures
        ? this.resolvedConfig.chargeTypeOptions : this.resolveChargeTypeOptions(context, allowSlotFeatures)
    };
  }

  private resolveConfigValue<TValue>(
    value: PricingEditorConfigValue<TValue> | null | undefined,
    fallback: TValue
  ): TValue {
    if (typeof value === 'function') {
      return (value as () => TValue)() ?? fallback;
    }
    return value ?? fallback;
  }

  private resolveChargeTypeOptions(
    context: PricingEditorContext,
    allowSlotFeatures: boolean
  ): readonly AppConstants.PricingChargeType[] {
    const base: AppConstants.PricingChargeType[] = context === 'asset'
      ? ['per_booking', 'per_attendee']
      : ['per_attendee', 'per_booking'];
    if (allowSlotFeatures) {
      base.push('per_slot');
    }
    return base;
  }

  private normalizePricingWithCapabilities(
    value: ContractTypes.PricingConfig | null | undefined
  ): ContractTypes.PricingConfig {
    return PricingBuilder.normalizePricingConfig(value, {
      context: this.resolvedConfig.context,
      slotCatalog: this.resolvedConfig.allowSlotFeatures ? this.resolvedConfig.slotCatalog : [],
      allowSlotFeatures: this.resolvedConfig.allowSlotFeatures,
      allowedChargeTypes: this.resolvedConfig.chargeTypeOptions,
      preserveEmptyPromoCodes: true,
      preservePriceBounds: true
    });
  }

  private createDefaultDemandRule(): ContractTypes.PricingDemandRule {
    return {
      id: this.nextId('demand-rule'),
      operator: 'gte',
      capacityFilledPercent: 50,
      action: {
        kind: 'increase_percent',
        value: 10
      },
      appliesTo: 'all_slots',
      slotIds: []
    };
  }

  private createDefaultQuantityRule(): ContractTypes.PricingQuantityRule {
    return {
      id: this.nextId('quantity-rule'),
      minQuantity: 5,
      action: {
        kind: 'decrease_amount',
        value: 2
      }
    };
  }

  private createDefaultTimeRule(): ContractTypes.PricingTimeRule {
    return {
      id: this.nextId('time-rule'),
      trigger: 'days_before_start',
      offsetValue: 7,
      specificDateStart: null,
      specificDateEnd: null,
      action: {
        kind: 'decrease_percent',
        value: 5
      },
      appliesTo: 'all_slots',
      slotIds: []
    };
  }

  private createDefaultCancellationRule(): ContractTypes.PricingCancellationRule {
    return {
      id: this.nextId('cancellation-rule'),
      offsetUnit: 'days',
      offsetValue: 7,
      refundKind: 'percent',
      refundValue: 50
    };
  }

  private nextId(prefix: string): string {
    this.idSequence += 1;
    return `${prefix}-${Date.now()}-${this.idSequence}`;
  }

  private nextOwnerId(): string {
    PricingEditorInputComponent.ownerSequence += 1;
    return `pricing-editor-${Date.now()}-${PricingEditorInputComponent.ownerSequence}`;
  }

  protected closeRuleScopePicker(event?: Event): void {
    event?.stopPropagation();
    this.scopeDraft.set(null);
    this.ruleScopeMenuSession = null;
    this.cdr.markForCheck();
  }

  private prepareRuleScopeDraft(context: RuleScopeMenuContext): boolean {
    const draft = this.scopeDraft();
    const activeMenu = this.ruleScopeMenuDispatcher.activeMenu();
    const rule = this.ruleScopeRule(context.kind, context.ruleId);
    if (!activeMenu || !rule || activeMenu.id !== this.ruleScopeMenuId(context.kind, rule)) {
      return false;
    }
    if (
      this.ruleScopeMenuSession !== activeMenu
      || draft?.kind !== context.kind
      || draft.ruleId !== context.ruleId
    ) {
      this.scopeDraft.set({
        kind: context.kind,
        ruleId: context.ruleId,
        appliesTo: rule.appliesTo,
        slotIds: [...(rule.slotIds ?? [])]
      });
      this.ruleScopeMenuSession = activeMenu;
    }
    return true;
  }

  private currentRuleScopeRule(): PricingScopedRule | null {
    const state = this.scopeDraft();
    if (!state) {
      return null;
    }
    return this.ruleScopeRule(state.kind, state.ruleId);
  }

  private ruleScopeRule(kind: 'demand' | 'time', ruleId: string): PricingScopedRule | null {
    const rules = kind === 'demand'
      ? this.workingPricing.demandRules
      : this.workingPricing.timeRules;
    return rules.find(rule => rule.id === ruleId) ?? null;
  }

  private defaultDraftSlotIds(): string[] {
    const firstSlotId = `${this.resolvedConfig.slotCatalog[0]?.id ?? ''}`.trim();
    return firstSlotId ? [firstSlotId] : [];
  }

  private slotLabelById(slotId: string | null | undefined): string {
    const normalizedSlotId = `${slotId ?? ''}`.trim();
    if (!normalizedSlotId) {
      return '';
    }
    return this.resolvedConfig.slotCatalog.find(slot => slot.id === normalizedSlotId)?.label ?? '';
  }

  private formatSlotTime(value: string | null | undefined): string {
    const raw = `${value ?? ''}`.trim();
    if (!raw) {
      return '';
    }
    const parsed = new Date(raw);
    if (Number.isNaN(parsed.getTime())) {
      return raw;
    }
    return parsed.toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit'
    });
  }

  private parseMoney(value: number | string): number | null {
    if (value === '' || value === null || value === undefined) {
      return null;
    }
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) {
      return null;
    }
    return Math.max(0, Math.round(parsed * 100) / 100);
  }

  private parsePercent(value: number | string): number | null {
    const parsed = this.parseMoney(value);
    if (parsed === null) {
      return null;
    }
    return Math.max(0, Math.min(100, parsed));
  }

  private parseInteger(value: number | string): number | null {
    if (value === '' || value === null || value === undefined) {
      return null;
    }
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) {
      return null;
    }
    return Math.max(0, Math.trunc(parsed));
  }

  private matchesDemandRule(
    rule: ContractTypes.PricingDemandRule,
    capacityFilledPercent: number,
    activeSlotId: string | null
  ): boolean {
    if (rule.appliesTo === 'selected_slots') {
      if (!activeSlotId || !rule.slotIds.includes(activeSlotId)) {
        return false;
      }
    }
    if (rule.operator === 'lte') {
      return capacityFilledPercent <= rule.capacityFilledPercent;
    }
    return capacityFilledPercent >= rule.capacityFilledPercent;
  }

  private matchesQuantityRule(rule: ContractTypes.PricingQuantityRule, quantity: number): boolean {
    return Math.max(1, Math.trunc(Number(quantity) || 1)) >= Math.max(1, Math.trunc(Number(rule.minQuantity) || 1));
  }

  private matchesTimeRule(
    rule: ContractTypes.PricingTimeRule,
    hoursUntilStart: number,
    activeSlotId: string | null
  ): boolean {
    if (rule.appliesTo === 'selected_slots') {
      if (!activeSlotId || !rule.slotIds.includes(activeSlotId)) {
        return false;
      }
    }
    if (rule.trigger === 'specific_date') {
      const start = `${rule.specificDateStart ?? ''}`.trim();
      const end = `${rule.specificDateEnd ?? ''}`.trim();
      if (!start || !end) {
        return false;
      }
      const today = new Date();
      const normalizedToday = `${today.getFullYear()}-${`${today.getMonth() + 1}`.padStart(2, '0')}-${`${today.getDate()}`.padStart(2, '0')}`;
      return normalizedToday >= start && normalizedToday <= end;
    }
    const offset = Math.max(0, Math.trunc(Number(rule.offsetValue) || 0));
    if (rule.trigger === 'hours_before_start') {
      return hoursUntilStart <= offset;
    }
    return hoursUntilStart <= (offset * 24);
  }

  private applyRuleAction(price: number, action: ContractTypes.PricingAction): number {
    const value = Math.max(0, Number(action.value) || 0);
    switch (action.kind) {
      case 'decrease_percent':
        return Math.max(0, price - ((price * value) / 100));
      case 'increase_amount':
        return price + value;
      case 'decrease_amount':
        return Math.max(0, price - value);
      case 'set_exact_price':
        return value;
      default:
        return price + ((price * value) / 100);
    }
  }

  private clampPrice(price: number): number {
    const min = this.workingPricing.minPrice;
    const max = this.workingPricing.maxPrice;
    let nextPrice = price;
    if (min !== null) {
      nextPrice = Math.max(min, nextPrice);
    }
    if (max !== null) {
      nextPrice = Math.min(max, nextPrice);
    }
    return Math.max(0, nextPrice);
  }

  private applyRounding(price: number): number {
    switch (this.workingPricing.rounding) {
      case 'whole':
        return Math.round(price);
      case 'half':
        return Math.round(price * 2) / 2;
      default:
        return Math.round(price * 100) / 100;
    }
  }

  private formatMoney(value: number | null | undefined): string {
    return PricingBuilder.formatMoney(Math.max(0, Number(value) || 0), this.workingPricing.currency);
  }

  private runtimeBaseRow(preview: PricingEditorRuntimePreview): PricingEditorRuntimePreviewRow | null {
    return preview.rows.find(row => {
      const key = `${row.key ?? ''}`.trim().toLowerCase();
      const label = `${row.label ?? ''}`.trim().toLowerCase();
      return key.startsWith('base') || label.includes('base');
    }) ?? null;
  }

  private previewQuantityForRules(rules: readonly ContractTypes.PricingQuantityRule[]): number {
    const quantities = rules
      .map(rule => Math.max(1, Math.trunc(Number(rule.minQuantity) || 1)))
      .filter(quantity => quantity > 1);
    return quantities.length > 0 ? Math.min(...quantities) : 5;
  }

  private priceBasisDetail(pricing: ContractTypes.PricingConfig): string {
    const parts = [
      this.i18n.translate(
        pricing.taxMode === 'included'
          ? 'pricing.tax.included.summary'
          : 'pricing.tax.excluded.summary'
      ),
      this.i18n.translate(this.roundingLabel(pricing.rounding))
    ];
    if (pricing.minPrice !== null || pricing.maxPrice !== null) {
      parts.push([
        pricing.minPrice !== null ? `min ${this.formatMoney(pricing.minPrice)}` : '',
        pricing.maxPrice !== null ? `max ${this.formatMoney(pricing.maxPrice)}` : ''
      ].filter(Boolean).join(' · '));
    }
    return parts.filter(Boolean).join(' · ');
  }

  private quantityRuleSummary(rule: ContractTypes.PricingQuantityRule): string {
    const quantity = Math.max(1, Math.trunc(Number(rule.minQuantity) || 1));
    return `${quantity}+ items: ${this.compactActionLabel(rule.action)} each`;
  }

  private demandRuleSummary(rule: ContractTypes.PricingDemandRule): string {
    return this.i18n.translateParams('pricing.summary.demand.rule', {
      operator: this.operatorLabel(rule.operator),
      value: Math.max(0, Number(rule.capacityFilledPercent) || 0)
    });
  }

  private timeRuleSummary(rule: ContractTypes.PricingTimeRule): string {
    if (rule.trigger === 'specific_date') {
      return this.i18n.translateParams('pricing.summary.time.date.rule', {
        start: rule.specificDateStart || '—',
        end: rule.specificDateEnd || '—'
      });
    }
    const value = Math.max(0, Math.trunc(Number(rule.offsetValue) || 0));
    return this.i18n.translateParams(
      rule.trigger === 'hours_before_start'
        ? 'pricing.summary.time.hours.rule'
        : 'pricing.summary.time.days.rule',
      { value }
    );
  }

  private compactActionLabel(action: ContractTypes.PricingAction): string {
    const value = Math.max(0, Number(action.value) || 0);
    switch (action.kind) {
      case 'decrease_percent':
        return `-${value}%`;
      case 'increase_amount':
        return `+${this.formatMoney(value)}`;
      case 'decrease_amount':
        return `-${this.formatMoney(value)}`;
      case 'set_exact_price':
        return this.formatMoney(value);
      default:
        return `+${value}%`;
    }
  }

  private cancellationWindowLabel(rule: ContractTypes.PricingCancellationRule): string {
    const value = Math.max(0, Math.trunc(Number(rule.offsetValue) || 0));
    const unitKey = rule.offsetUnit === 'hours'
      ? (value === 1 ? 'asset.borrow.unit.hour' : 'asset.borrow.unit.hours')
      : rule.offsetUnit === 'weeks'
        ? (value === 1 ? 'asset.borrow.unit.week' : 'asset.borrow.unit.weeks')
        : rule.offsetUnit === 'months'
          ? (value === 1 ? 'asset.borrow.unit.month' : 'asset.borrow.unit.months')
          : (value === 1 ? 'asset.borrow.unit.day' : 'asset.borrow.unit.days');
    return this.i18n.translateParams('asset.borrow.cancellation.window', {
      value,
      unit: this.i18n.translate(unitKey)
    });
  }

  private cancellationRefundLabel(rule: ContractTypes.PricingCancellationRule): string {
    if (rule.refundKind === 'full') {
      return this.i18n.translate('full.refund');
    }
    if (rule.refundKind === 'none') {
      return this.i18n.translate('no.refund');
    }
    if (rule.refundKind === 'fixed_amount') {
      return this.i18n.translateParams('pricing.summary.refund.fixed', {
        amount: this.formatMoney(rule.refundValue)
      });
    }
    return this.i18n.translateParams('asset.borrow.refund.percent', {
      percent: Math.max(0, Number(rule.refundValue) || 0)
    });
  }

  private audienceSummary(audience: ContractTypes.PricingAudienceSettings): string {
    const parts = [
      audience.memberPrice !== null
        ? this.i18n.translateParams('pricing.audience.member.summary', { price: this.formatMoney(audience.memberPrice) })
        : '',
      audience.vipPrice !== null
        ? this.i18n.translateParams('pricing.audience.vip.summary', { price: this.formatMoney(audience.vipPrice) })
        : '',
      audience.inviteOnlyDiscountPercent !== null
        ? this.i18n.translateParams('pricing.audience.invite.summary', { percent: audience.inviteOnlyDiscountPercent })
        : '',
      audience.promoCodes.length > 0 ? this.countLabel(audience.promoCodes.length, 'promo') : ''
    ].filter(Boolean);
    return parts.length > 0 ? parts.join(' · ') : audience.soldOutLabel;
  }

  private countLabel(count: number, singular: string): string {
    const normalized = Math.max(0, Math.trunc(Number(count) || 0));
    return this.i18n.translateParams(
      `pricing.summary.${singular}.${normalized === 1 ? 'one' : 'many'}`,
      { count: normalized }
    );
  }

  private isoDateToDate(value: string | null | undefined): Date | null {
    const normalized = `${value ?? ''}`.trim();
    if (!normalized) {
      return null;
    }
    const parsed = new Date(`${normalized}T00:00:00`);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  private dateToIsoDate(value: Date | null | undefined): string | null {
    if (!(value instanceof Date) || Number.isNaN(value.getTime())) {
      return null;
    }
    const year = value.getFullYear();
    const month = `${value.getMonth() + 1}`.padStart(2, '0');
    const day = `${value.getDate()}`.padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  protected pricingPopupModel(popup: FormFlowPricingEditorPopupState): PopupModel {
    return {
      title: popup.title,
      subtitle: popup.subtitle,
      ariaLabel: 'pricing.setup.wizard.aria',
      closeAriaLabel: 'pricing.setup.close.aria',
      size: 'wide',
      height: 'full',
      headerTone: 'accent',
      bodyLayout: 'fill',
      backdropTone: 'dim',
      headerActions: this.pricingPopupHeaderActions(popup),
      onClose: event => this.close(popup, event),
      onAction: event => this.onPricingPopupAction(popup, event)
    };
  }

  private close(popup: FormFlowPricingEditorPopupState, event?: Event): void {
    event?.preventDefault();
    event?.stopPropagation();
    this.formFlowPopupStore.requestPricingEditorPopupClose(popup.ownerId, event);
  }

  private onPricingPopupAction(popup: FormFlowPricingEditorPopupState, event: PopupActionEvent): void {
    if (event.action.id === 'pricing-info-toggle') {
      event.sourceEvent.preventDefault();
      event.sourceEvent.stopPropagation();
      this.showPricingInfoPanel = !this.showPricingInfoPanel;
      this.popupModel = this.pricingPopupModel(popup);
      return;
    }
    if (event.action.id !== 'pricing-save') {
      return;
    }
    if (!this.validatePriceBounds(true)) {
      return;
    }
    this.formFlowPopupStore.requestPricingEditorPopupSave(popup.ownerId, this.draftValue, event.sourceEvent);
  }

  private pricingPopupHeaderActions(popup: FormFlowPricingEditorPopupState): readonly PopupAction[] {
    const actions: PopupAction[] = [{
      id: 'pricing-info-toggle',
      icon: 'query_stats',
      ariaLabel: this.showPricingInfoPanel ? 'pricing.summary.hide.aria' : 'pricing.summary.show.aria',
      palette: 'blue',
      active: this.showPricingInfoPanel,
      compactOnMobile: true
    }];
    if (popup.readOnly) {
      return actions;
    }
    const canSave = this.canSubmit(popup);
    actions.push({
      id: 'pricing-save',
      icon: 'done',
      ariaLabel: 'pricing.draft.apply.aria',
      palette: canSave ? 'success' : 'danger',
      disabled: !canSave
    });
    return actions;
  }

  private canSubmit(popup: FormFlowPricingEditorPopupState): boolean {
    return !popup.readOnly && (popup.canSave || this.locallyDirty || this.hasDraftChanges());
  }

  private hasDraftChanges(): boolean {
    return JSON.stringify(this.draftValue) !== JSON.stringify(this.originalValue);
  }

  private popupEditorConfig(popup: FormFlowPricingEditorPopupState): PricingEditorConfig {
    return popup.config as PricingEditorConfig;
  }
}
