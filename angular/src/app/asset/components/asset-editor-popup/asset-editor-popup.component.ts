import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import {
  type RouteInputConfig,
  UiDateUtils,
  AppMenuComponent,
  type LocationInputConfig,
  IndicatorComponent,
  type AppMenuItem,
  type AppMenuItemSelectEvent,
  type AppMenuPalette,
  type AppMenuTrigger,
  FormFlowComponent,
  type FormFlowModel,
  type FormFlowTone,
  PopupComponent,
  type PopupControl,
  type PopupModel,
  type DateInputRangeValue
} from '@fssrepository/myscoutee-components';

import { PaymentRefundPolicyComponent } from '../../../shared/ui/components/payment-refund-policy/payment-refund-policy.component';
import {
  CommonModule
} from '@angular/common';
import {
  computed,
  Component,
  OnDestroy,
  effect,
  inject,
  ChangeDetectionStrategy
} from '@angular/core';
import {
  FormsModule
} from '@angular/forms';

import {
  APP_STATIC_DATA
} from '../../../shared/core/common/app-static-data';
import {
  AssetCardBuilder,
  AssetDefaultsBuilder,
  PricingBuilder
} from '../../../shared/core/base/builders';

import { AssetsService, I18nService } from '../../../shared/core';
import {
  AssetStore,
  type AssetEditorCheckoutState,
  type AssetEditorRuntimeAssignmentState,
  type AssetEditorRuntimeRouteState,
  type AssetFormState
} from '../../../shared/ui/context/stores/asset/asset.store';

import { type PoliciesInputConfig, type PricingEditorConfig } from '../../../shared/ui';

import {
  EventBasketInputComponent,
  type EventBasketInputConfig,
  type EventBasketInputItem,
  type EventBasketInputPricingSummaryRow
} from '../../../activity/components/event-editor-popup/event-basket-input';
import {
  EventPaymentInputComponent,
  type EventPaymentInputConfig
} from '../../../activity/components/event-editor-popup/event-payment-input';
import {
  AppUtils
} from '@fssrepository/myscoutee-base/app/shared/core/base/app-utils';
import { environment } from '../../../../environments/environment';

import * as AppConstants from '../../../shared/core/common/workspace-constants';
import type * as AppDTOs from '../../../shared/core/contracts';
import { ActivityStore } from '../../../shared/ui/context/stores/activity/activity.store';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';
type AssetEditorMenuContext =
  | { menu: 'visibility'; visibility: AppConstants.EventVisibility }
  | { menu: 'category'; category: AppConstants.AssetCategory }
  | { menu: 'save' }
  | { menu: 'runtime-route-save' };
type AssetEditorFlowValue = AssetFormState & {
  imageUrls: string[];
  routeLocation: string;
  runtimeRoutes: string[];
  checkoutDateRange?: DateInputRangeValue | null;
};

@Component({
  selector: 'app-asset-editor-popup',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    AppMenuComponent,
    EventBasketInputComponent,
    EventPaymentInputComponent,
    PaymentRefundPolicyComponent,
    IndicatorComponent,
    FormFlowComponent,
    PopupComponent
  ],
  templateUrl: './asset-editor-popup.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './asset-editor-popup.component.scss'
})
export class AssetEditorPopupComponent implements OnDestroy {
  protected readonly environment = environment;
  private static readonly RUNTIME_ROUTE_SAVE_MINIMUM_MS = 520;

  private readonly userProfileStore = inject(WorkspaceUserProfileStore);
  private readonly activityStore = inject(ActivityStore);
  private readonly assetsService = inject(AssetsService);
  private readonly explanationGuide = inject(ExplanationGuideService);
  private readonly i18n = inject(I18nService);
  protected readonly assetStore = inject(AssetStore);
  private unregisterAssetEditorExplanationContext: (() => void) | null = null;
  private assetEditorExplanationContextKey: string | null = null;
  protected readonly assetVisibilityOptions = APP_STATIC_DATA.eventVisibilityOptions;
  private assetImageUrlsCacheKey = '';
  private assetImageUrlsCache: string[] = [];
  private assetEditorFlowValueCacheKey = '';
  private assetEditorFlowValueCache: AssetEditorFlowValue | null = null;
  protected readonly assetPricingEditorConfig: PricingEditorConfig = {
    context: 'asset',
    presentation: 'popup-summary',
    allowSlotFeatures: false,
    showAudienceSection: false,
    runtimePreview: () => this.assetCheckout()?.pricingPreview ?? null
  };
  protected readonly checkoutPaymentBasketConfig: EventBasketInputConfig = {
    title: 'event.editor.basket.title',
    subtitle: 'event.editor.basket.payment.subtitle',
    readOnly: true,
    showAdd: false,
    showItemMenu: false,
    showPricingSummary: true
  };
  protected readonly checkoutPaymentInputConfig: EventPaymentInputConfig = {
    title: 'event.editor.payment.title',
    subtitle: 'asset.borrow.payment.subtitle',
    paymentIntegrationEnabled: environment.paymentIntegrationEnabled
  };
  protected readonly assetLocationInputConfig: LocationInputConfig = {
    label: 'location',
    placeholder: 'accommodation.address',
    required: true,
    routeStops: () => this.assetFormRouteStops(),
    mapMode: 'search',
    mapAriaLabel: 'route.location.map.aria'
  };
  protected readonly assetPoliciesInputConfig: PoliciesInputConfig = {
    title: 'lending.policies',
    subtitle: 'asset.lending.policies.description',
    toggleable: true,
    openLabel: 'event.editor.policies.setup.open',
    viewLabel: 'event.editor.policies.view',
    emptyLabel: 'asset.lending.policies.empty',
    readOnlyEmptyLabel: 'asset.view.policy.empty.description',
    popupSubtitle: 'asset.lending.policies.popup.subtitle',
    editorSubtitle: 'asset.lending.policies.editor.subtitle',
    requiredApprovalLabel: 'required',
    optionalPolicyLabel: 'optional',
    requiredPreview: 'asset.lending.policy.required.preview',
    optionalPreview: 'asset.lending.policy.optional.preview',
    requiredCheckboxLabel: 'asset.lending.policy.approval.label',
    approval: {
      enabled: () => this.assetCheckout()?.phase === 'review',
      acceptedPolicyIds: () => this.assetCheckout()?.acceptedPolicyIds ?? [],
      disabled: () => this.assetCheckout()?.busy === true,
      onToggle: policyId => this.toggleCheckoutPolicy(policyId)
    }
  };

  constructor() {
    effect(() => {
      const open = this.assetStore.showAssetForm();
      const checkout = this.assetStore.assetFormCheckout();
      if (open) {
        const contextKey = checkout ? 'assets.checkout' : 'assets';
        if (this.assetEditorExplanationContextKey !== contextKey) {
          this.clearAssetEditorExplanationContext();
          this.assetEditorExplanationContextKey = contextKey;
          this.unregisterAssetEditorExplanationContext = this.explanationGuide.registerContext(contextKey);
        }
      } else {
        this.clearAssetEditorExplanationContext();
      }
    });
  }

  ngOnDestroy(): void {
    this.clearAssetEditorExplanationContext();
  }

  private clearAssetEditorExplanationContext(): void {
    this.unregisterAssetEditorExplanationContext?.();
    this.unregisterAssetEditorExplanationContext = null;
    this.assetEditorExplanationContextKey = null;
  }

  protected get assetForm(): AssetFormState {
    return this.assetStore.assetForm();
  }

  private readonly formType = computed(() => this.assetForm.type);
  private readonly formCategory = computed(() => this.assetForm.category);

  protected get title(): string {
    const checkoutTitle = this.assetCheckout()?.title.trim();
    if (checkoutTitle) {
      return checkoutTitle;
    }
    const mode = this.assetEditorReadOnly()
      ? 'View'
      : this.assetStore.editingAssetId()
        ? 'edit'
        : 'add';
    const assetType = AssetDefaultsBuilder.assetTypeLabel(this.formType());
    return `${this.i18n.translate(mode.toLowerCase())} ${this.i18n.translate(assetType.toLowerCase(), assetType)}`;
  }

  protected readonly assetEditorPopupModel = computed<PopupModel<AssetEditorMenuContext>>(() => {
    this.i18n.revision();
    return {
      title: this.title,
      subtitle: this.assetCheckout()?.subtitle ?? null,
      ariaLabel: this.title,
      closeAriaLabel: this.assetCheckout()
        ? this.i18n.translate('asset.borrow.close.aria')
        : 'asset.editor.close.aria',
      size: 'wide',
      height: 'full',
      headerTone: 'accent',
      bodyLayout: 'fill',
      headerControls: this.assetEditorPopupHeaderControls(),
      onClose: () => this.requestClose(),
      onMenuSelect: event => this.onAssetEditorMenuSelect(event.itemSelect)
    };
  });

  protected readonly assetEditorPopupZIndex = computed<number>(() => {
    const parentZIndex = this.assetStore.assetFormParentZIndex();
    return parentZIndex ? parentZIndex + 100 : 4200;
  });

  protected readonly assetEditorFlowModel = computed<FormFlowModel>(() => {
    this.i18n.revision();
    const disabled = this.assetEditorReadOnly() || this.isLoading;
    const runtimeRoute = this.assetStore.assetFormRuntimeRoute();
    const runtimeAssignment = this.assetStore.assetFormRuntimeAssignment();
    const checkout = this.assetCheckout();
    const assetDefinitionDisabled = disabled || runtimeRoute !== null || runtimeAssignment !== null;
    const steps: FormFlowModel['steps'] = [
      ...this.assetCheckoutFlowSteps(checkout),
      {
        id: 'basics',
        title: 'basics',
        icon: this.assetCategoryIcon(this.formCategory()),
        palette: this.assetCategoryPalette(this.formCategory()),
        presentation: 'media',
        controls: [
          {
            id: 'imageUrls',
            bind: 'imageUrls',
            kind: 'image-carousel',
            layout: 'wide',
            rowSpan: 3,
            disabled,
            config: {
              slotCount: 1,
              presentation: 'compact',
              ariaLabel: 'asset.image',
              uploadOwnerId: this.assetImageUploadOwnerId,
              uploadEntityId: this.assetImageUploadEntity()
            },
            summary: {
              hidden: true
            }
          },
          {
            id: 'title',
            bind: 'title',
            kind: 'text',
            label: 'title',
            required: true,
            disabled
          },
          {
            id: 'subtitle',
            bind: 'subtitle',
            kind: 'text',
            label: 'subtitle',
            disabled
          },
          {
            id: 'capacityTotal',
            bind: 'capacityTotal',
            kind: 'number',
            label: 'total.capacity',
            required: true,
            min: 1,
            step: 1,
            layout: 'half',
            disabled
          },
          {
            id: 'quantity',
            bind: 'quantity',
            kind: 'number',
            label: runtimeAssignment?.quantityLabel ?? 'quantity',
            description: runtimeAssignment?.quantityDescription,
            required: true,
            min: 1,
            max: runtimeAssignment?.quantityMax,
            step: 1,
            layout: 'half',
            disabled: runtimeAssignment ? this.assetRuntimeAssignmentControlDisabled() : disabled
          }
        ]
      },
      {
        id: 'details',
        title: 'details',
        icon: 'notes',
        controls: [
          {
            id: 'sourceLink',
            bind: 'sourceLink',
            kind: 'link',
            label: 'source.link',
            placeholder: 'https://...',
            disabled
          },
          {
            id: 'category',
            bind: 'category',
            kind: 'menu',
            label: 'category',
            disabled,
            config: {
              kind: 'select',
              trigger: this.assetCategoryMenuTrigger(),
              items: this.assetCategoryMenuItems(),
              closeOnSelect: true
            }
          },
          {
            id: 'details',
            bind: 'details',
            kind: 'textarea',
            label: 'details',
            rows: 4,
            layout: 'wide',
            disabled
          },
          ...this.assetLocationFlowControls(disabled)
        ]
      },
      ...this.assetRuntimeRouteFlowSteps(),
      {
        id: 'pricing',
        title: '',
        chrome: 'none',
        controls: [
          {
            id: 'pricing',
            bind: 'pricing',
            kind: 'pricing',
            layout: 'wide',
            disabled: assetDefinitionDisabled,
            config: {
              model: this.assetPricingEditorConfig
            }
          }
        ]
      },
      {
        id: 'policies',
        title: '',
        chrome: 'none',
        controls: [
          {
            id: 'policies',
            bind: 'policies',
            kind: 'policies',
            layout: 'wide',
            enabledBind: 'policiesEnabled',
            disabled: assetDefinitionDisabled,
            config: {
              model: this.assetPoliciesInputConfig
            }
          }
        ]
      }
    ];
    return {
      title: this.title,
      layout: 'grouped',
      tone: this.assetEditorFlowTone(),
      header: false,
      completion: {
        controls: 'required'
      },
      steps
    };
  });

  private assetLocationFlowControls(disabled: boolean): FormFlowModel['steps'][number]['controls'] {
    if (!this.isAccommodationAssetForm()) {
      return [];
    }
    return [{
      id: 'routeLocation',
      bind: 'routeLocation',
      kind: 'location',
      label: 'location',
      required: true,
      layout: 'wide',
      disabled,
      config: {
        model: this.assetLocationInputConfig
      }
    }];
  }

  private assetCheckoutFlowSteps(
    checkout: AssetEditorCheckoutState | null
  ): FormFlowModel['steps'] {
    if (!checkout) {
      return [];
    }
    return [{
      id: 'checkout-window',
      title: this.i18n.translate('date'),
      icon: 'date_range',
      controls: [
        {
          id: 'checkoutDateRange',
          bind: 'checkoutDateRange',
          kind: 'date',
          layout: 'wide',
          required: true,
          disabled: checkout.phase !== 'review' || checkout.busy || !checkout.onDateRangeChange,
          config: {
            model: checkout.dateRangeModel
          }
        }
      ]
    }];
  }

  private assetRuntimeRouteFlowSteps(): FormFlowModel['steps'] {
    const runtimeRoute = this.assetStore.assetFormRuntimeRoute();
    if (!runtimeRoute || this.formType() !== AppConstants.ASSET_TYPE_TRANSPORT) {
      return [];
    }
    return [{
      id: 'runtime-route',
      title: '',
      chrome: 'none',
      controls: [
        {
          id: 'runtimeRoutes',
          bind: 'runtimeRoutes',
          kind: 'route',
          layout: 'wide',
          disabled: this.assetRuntimeRouteControlDisabled(),
          config: {
            model: this.assetRuntimeRouteInputConfig()
          }
        }
      ]
    }];
  }

  private assetRuntimeRouteInputConfig(): RouteInputConfig {
    const runtimeRoute = this.assetStore.assetFormRuntimeRoute();
    return {
      title: runtimeRoute?.title ?? 'route',
      mapAriaLabel: 'asset.assignment.route.map.aria',
      stopCountLabel: count => this.i18n.translateParams(count === 1 ? 'asset.assignment.route.stop.one' : 'asset.assignment.route.stop.many', { count }),
      subtitle: runtimeRoute?.subtitle ?? 'asset.assignment.route.subtitle',
      openLabel: runtimeRoute?.openLabel ?? 'asset.assignment.route.open',
      emptyLabel: runtimeRoute?.emptyLabel ?? 'asset.assignment.route.empty',
      readOnlyEmptyLabel: runtimeRoute?.readOnlyEmptyLabel ?? 'asset.assignment.route.empty',
      popupTitle: runtimeRoute?.popupTitle ?? 'Route Setup',
      popupSubtitle: runtimeRoute?.popupSubtitle ?? 'Set the runtime route for this event asset.',
      enabled: () => this.assetStore.assetFormRuntimeRoute()?.routeEnabled === true,
      editable: () => runtimeRoute?.editable === true,
      parentZIndex: () => this.assetEditorPopupZIndex(),
      onEnabledChange: enabled => this.assetStore.setAssetEditorRuntimeRouteState({ routeEnabled: enabled })
    };
  }

  private assetRuntimeRouteControlDisabled(): boolean {
    const runtimeRoute = this.assetStore.assetFormRuntimeRoute();
    return this.isLoading || this.isSavePending || runtimeRoute?.editable !== true;
  }

  private assetRuntimeAssignmentControlDisabled(): boolean {
    const runtimeAssignment = this.assetStore.assetFormRuntimeAssignment();
    return this.isLoading || this.isSavePending || runtimeAssignment?.editable !== true
      || runtimeAssignment.quantityReadOnly === true;
  }

  protected assetEditorFlowValue(): AssetEditorFlowValue {
    const cacheKey = `${this.assetStore.uiRevision()}:${this.assetStore.assetFormLoadGeneration()}`;
    if (this.assetEditorFlowValueCacheKey === cacheKey && this.assetEditorFlowValueCache) {
      return this.assetEditorFlowValueCache;
    }
    const value: AssetEditorFlowValue = {
      ...this.cloneAssetFormForFlow(this.assetForm),
      imageUrls: this.assetImageUrls(),
      routeLocation: this.assetFormRouteStops()[0] ?? '',
      runtimeRoutes: [...(this.assetStore.assetFormRuntimeRoute()?.routes ?? [])],
      checkoutDateRange: this.assetCheckout()?.dateRange
        ? { ...this.assetCheckout()!.dateRange }
        : null
    };
    this.assetEditorFlowValueCacheKey = cacheKey;
    this.assetEditorFlowValueCache = value;
    return value;
  }

  protected onAssetEditorFlowValueChange(value: unknown): void {
    if (this.isLoading) {
      return;
    }
    this.applyRuntimeRouteValueFromFlow(value);
    this.applyRuntimeAssignmentValueFromFlow(value);
    this.applyCheckoutValueFromFlow(value);
    if (this.assetEditorReadOnly()) {
      return;
    }
    this.assetStore.setAssetEditorForm(this.assetFormFromFlowValue(value));
    this.assetEditorFlowValueCacheKey = '';
  }

  protected get assetEditorFlowBinding(): AssetEditorFlowValue {
    return this.assetEditorFlowValue();
  }

  protected set assetEditorFlowBinding(value: unknown) {
    this.onAssetEditorFlowValueChange(value);
  }

  private assetEditorPopupHeaderControls(): readonly PopupControl<AssetEditorMenuContext>[] {
    if (this.assetCheckout()) {
      return [];
    }
    if (this.assetEditorReadOnly()) {
      return this.runtimeRouteHeaderControls();
    }
    return [
      {
        kind: 'menu',
        id: 'asset-editor-visibility',
        menuKind: 'select',
        trigger: this.visibilityMenuTrigger(),
        items: this.visibilityMenuItems(),
      },
      {
        kind: 'menu',
        id: 'asset-editor-save',
        menuKind: 'inline',
        items: this.assetEditorSaveMenuItems(),
        closeOnSelect: false
      }
    ];
  }

  private runtimeRouteHeaderControls(): readonly PopupControl<AssetEditorMenuContext>[] {
    const runtimeAssignment = this.assetStore.assetFormRuntimeAssignment();
    if (!runtimeAssignment?.editable) {
      return [];
    }
    return [{
      kind: 'menu',
      id: 'asset-editor-runtime-route-save',
      menuKind: 'inline',
      items: this.runtimeRouteSaveMenuItems(),
      closeOnSelect: false
    }];
  }

  protected get isLoading(): boolean {
    return this.assetStore.assetFormLoading();
  }

  protected get isSavePending(): boolean {
    return this.assetStore.assetFormSavePending();
  }

  protected get isCheckoutPending(): boolean {
    return this.assetStore.assetFormCheckoutPending();
  }

  protected get assetFormVisibility(): AppConstants.EventVisibility {
    return this.assetStore.assetFormVisibility();
  }

  protected get assetImageUploadOwnerId(): string {
    return this.assetStore.activeOwnerUserId().trim() || this.userProfileStore.getActiveUserId().trim();
  }

  protected requestClose(): void {
    if (this.isSavePending) {
      return;
    }
    const checkoutClose = this.assetCheckout()?.onClose;
    if (checkoutClose) {
      checkoutClose();
      return;
    }
    this.assetStore.closeAssetEditor();
  }

  protected submitForm(): void {
    if (this.isLoading || this.isSavePending || !this.canSubmitAssetEditor() || this.assetEditorReadOnly()) {
      return;
    }
    void this.saveAssetCard();
  }

  protected assetEditorSaveMenuItems(): readonly AppMenuItem<string, AssetEditorMenuContext>[] {
    const canSave = this.canSubmitAssetEditor();
    return [{
      id: 'asset-editor-save',
      icon: 'done',
      layout: 'action',
      palette: canSave || this.isSavePending ? 'success' : 'danger',
      disabled: !canSave || this.assetEditorReadOnly() || this.isLoading || this.isSavePending,
      ariaLabel: 'save.asset',
      progress: this.isSavePending
        ? {
            state: 'loading',
            shape: 'circle'
          }
        : null,
      context: { menu: 'save' }
    }];
  }

  protected runtimeRouteSaveMenuItems(): readonly AppMenuItem<string, AssetEditorMenuContext>[] {
    const canSave = this.canSaveRuntimeRoute();
    return [{
      id: 'asset-editor-runtime-route-save',
      icon: 'done',
      layout: 'action',
      palette: canSave || this.isSavePending ? 'success' : 'danger',
      disabled: !canSave || this.isLoading,
      ariaLabel: 'save.route.assignment',
      progress: this.isSavePending
        ? {
            state: 'loading',
            shape: 'circle'
          }
        : null,
      context: { menu: 'runtime-route-save' }
    }];
  }

  protected visibilityMenuTrigger(): AppMenuTrigger {
    return {
      label: this.assetFormVisibility,
      icon: this.visibilityIcon(this.assetFormVisibility),
      palette: this.visibilityPalette(this.assetFormVisibility),
      disabled: () => this.assetEditorReadOnly() || this.isLoading || this.isSavePending,
      layout: 'pill',
      ariaLabel: 'open.asset.visibility.selector'
    };
  }

  protected visibilityMenuItems(): readonly AppMenuItem<string, AssetEditorMenuContext>[] {
    return this.assetVisibilityOptions.map(option => ({
      id: `visibility-${option}`,
      label: option,
      icon: this.visibilityIcon(option),
      kind: 'radio',
      active: option === this.assetFormVisibility,
      palette: this.visibilityPalette(option),
      surface: 'tinted',
      disabled: () => this.assetEditorReadOnly() || this.isLoading || this.isSavePending,
      context: { menu: 'visibility', visibility: option }
    }));
  }

  protected assetCategoryMenuTrigger(): AppMenuTrigger {
    return {
      label: this.assetCategoryLabel(this.formCategory()),
      icon: this.assetCategoryIcon(this.formCategory()),
      palette: this.assetCategoryPalette(this.formCategory()),
      layout: 'field',
      disabled: () => this.assetEditorReadOnly() || this.isLoading || this.isSavePending,
      ariaLabel: 'open.asset.category'
    };
  }

  protected assetCategoryMenuItems(): readonly AppMenuItem<string, AssetEditorMenuContext>[] {
    return this.assetCategoryOptions().map(option => ({
      id: option,
      label: this.assetCategoryLabel(option),
      icon: this.assetCategoryIcon(option),
      kind: 'radio',
      active: option === this.formCategory(),
      palette: this.assetCategoryPalette(option),
      surface: 'tinted',
      disabled: () => this.assetEditorReadOnly() || this.isLoading || this.isSavePending,
      context: { menu: 'category', category: option }
    }));
  }

  protected onAssetEditorMenuSelect(event: AppMenuItemSelectEvent<string, unknown>): void {
    const context = event.context as AssetEditorMenuContext | undefined;
    if (!context) {
      return;
    }
    if (context.menu === 'runtime-route-save') {
      void this.saveRuntimeRouteAssignment();
      return;
    }
    if (context.menu === 'save') {
      this.submitForm();
      return;
    }
    if (this.isLoading || this.isSavePending || this.assetEditorReadOnly()) {
      return;
    }
    if (context.menu === 'visibility') {
      this.assetStore.setAssetEditorVisibility(context.visibility);
      return;
    }
    this.setAssetEditorCategory(context.category);
  }

  private canSaveRuntimeRoute(): boolean {
    const currentAssignment = this.assetStore.assetFormRuntimeAssignment();
    return !this.isLoading
      && !this.isSavePending
      && currentAssignment?.editable === true
      && typeof currentAssignment.onSave === 'function'
      && (
        this.runtimeAssignmentDirty(currentAssignment, this.assetStore.assetFormSavedRuntimeAssignment())
        || this.runtimeRouteDirty(this.assetStore.assetFormRuntimeRoute(), this.assetStore.assetFormSavedRuntimeRoute())
      );
  }

  private runtimeAssignmentDirty(
    current: AssetEditorRuntimeAssignmentState | null,
    saved: AssetEditorRuntimeAssignmentState | null
  ): boolean {
    if (!current || !saved) {
      return false;
    }
    return current.quantity !== saved.quantity;
  }

  private runtimeRouteDirty(
    current: AssetEditorRuntimeRouteState | null,
    saved: AssetEditorRuntimeRouteState | null
  ): boolean {
    if (!current || !saved) {
      return false;
    }
    return current.routeEnabled !== saved.routeEnabled
      || !this.stringListsEqual(current.routes, saved.routes);
  }

  private async saveRuntimeRouteAssignment(): Promise<void> {
    const currentAssignment = this.assetStore.assetFormRuntimeAssignment();
    const currentRoute = this.assetStore.assetFormRuntimeRoute();
    if (
      !this.canSaveRuntimeRoute()
      || !currentAssignment?.onSave
      || !this.assetStore.beginAssetEditorRuntimeAssignmentSave()
    ) {
      return;
    }
    try {
      const [saved] = await Promise.all([
        currentAssignment.onSave({
          quantity: currentAssignment.quantity,
          routeEnabled: currentRoute?.routeEnabled === true,
          routes: currentRoute?.routes ?? []
        }),
        this.waitForRuntimeRouteSaveIndicator()
      ]);
      this.assetStore.completeAssetEditorRuntimeAssignmentSave(saved ?? {
        quantity: currentAssignment.quantity,
        routeEnabled: currentRoute?.routeEnabled === true,
        routes: currentRoute?.routes ?? []
      });
    } catch {
      this.assetStore.failAssetEditorSave();
    }
  }

  private waitForRuntimeRouteSaveIndicator(): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, AssetEditorPopupComponent.RUNTIME_ROUTE_SAVE_MINIMUM_MS));
  }

  protected assetFormRouteStops(): string[] {
    return AssetCardBuilder.normalizeAssetRoutes(this.formType(), this.assetForm.routes);
  }

  private assetFormFromFlowValue(value: unknown): AssetFormState {
    const current = this.assetForm;
    const source = this.isRecord(value) ? value as Partial<AssetEditorFlowValue> : {};
    const type = current.type;
    const category = AssetDefaultsBuilder.normalizeCategory(
      type,
      (source.category ?? current.category) as AppConstants.AssetCategory | undefined
    );
    const sourceImageUrls = source.imageUrls;
    const hasImageUrlsInput = Array.isArray(sourceImageUrls);
    const imageUrls = hasImageUrlsInput
      ? sourceImageUrls.map(item => `${item ?? ''}`.trim()).filter(Boolean)
      : this.assetImageUrls();
    const imageUrl = hasImageUrlsInput
      ? imageUrls[0] ?? ''
      : `${source.imageUrl ?? current.imageUrl ?? ''}`.trim();
    const routeLocation = `${source.routeLocation ?? this.assetFormRouteStops()[0] ?? ''}`.trim();
    const routes = type === AppConstants.ASSET_TYPE_ACCOMMODATION
      ? AssetCardBuilder.normalizeAssetRoutes(type, [routeLocation])
      : AssetCardBuilder.normalizeAssetRoutes(type, source.routes ?? current.routes);
    return {
      type,
      title: `${source.title ?? current.title ?? ''}`,
      subtitle: `${source.subtitle ?? current.subtitle ?? ''}`,
      category,
      city: `${source.city ?? current.city ?? ''}`,
      capacityTotal: Math.max(0, Math.trunc(Number(source.capacityTotal ?? current.capacityTotal) || 0)),
      quantity: Math.max(0, Math.trunc(Number(source.quantity ?? current.quantity) || 0)),
      details: `${source.details ?? current.details ?? ''}`,
      imageUrl,
      sourceLink: `${source.sourceLink ?? current.sourceLink ?? ''}`,
      routes,
      topics: this.cloneStringList(source.topics ?? current.topics),
      policiesEnabled: source.policiesEnabled === true,
      policies: this.cloneAssetPolicies(source.policies ?? current.policies),
      pricing: PricingBuilder.clonePricingConfig(
        source.pricing ?? current.pricing ?? PricingBuilder.createDefaultPricingConfig('asset')
      )
    };
  }

  private cloneAssetFormForFlow(form: AssetFormState): AssetFormState {
    return {
      ...form,
      routes: [...(form.routes ?? [])],
      topics: this.cloneStringList(form.topics),
      policiesEnabled: form.policiesEnabled === true,
      policies: this.cloneAssetPolicies(form.policies),
      pricing: PricingBuilder.clonePricingConfig(form.pricing ?? null)
    };
  }

  private cloneStringList(items: readonly string[] | null | undefined): string[] {
    return (items ?? []).map(item => `${item ?? ''}`);
  }

  private cloneAssetPolicies(items: readonly AppDTOs.EventPolicyItemDTO[] | null | undefined): AppDTOs.EventPolicyItemDTO[] {
    return (items ?? []).map(item => ({ ...item }));
  }

  private isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  }

  private async saveAssetCard(): Promise<void> {
    if (!this.canSubmitAssetEditor() || !this.assetStore.beginAssetEditorSave()) {
      return;
    }
    try {
      const assetForm = this.assetStore.assetFormRef();
      const ownerUserId = this.assetStore.activeOwnerUserIdRef().trim()
        || this.userProfileStore.getActiveUserId().trim();
      const ownerName = this.userProfileStore.activeUserProfile()?.name?.trim() || undefined;
      const editingAssetId = this.assetStore.editingAssetIdRef();
      const assetId = editingAssetId || this.assetStore.assetFormDraftIdRef() || `asset-${Date.now()}`;
      const payload = AssetCardBuilder.buildAssetSavePayload(assetForm, assetForm.imageUrl);
      const resolvedVisibility: AppConstants.EventVisibility = this.assetStore.assetFormVisibilityRef();

      if (editingAssetId) {
        const existing = this.assetStore.assetCards().find(card => card.id === editingAssetId);
        const nextCard: AppDTOs.AssetDetailDTO = {
          id: editingAssetId,
          ...payload,
          visibility: resolvedVisibility,
          ownerUserId: existing?.ownerUserId,
          ownerName: existing?.ownerName ?? ownerName,
          ownerAvatarUrl: existing?.ownerAvatarUrl ?? null,
          requests: existing?.requests.map(request => ({ ...request })) ?? [],
          menuActions: [...(existing?.menuActions ?? [])]
        };
        this.assetStore.applyAssetCards(this.assetStore.assetCards().map(card =>
          card.id === editingAssetId
            ? nextCard
            : card
        ), { reloadList: false, mutation: true });
        const persistPromise = ownerUserId
          ? this.assetsService.saveOwnedAsset(ownerUserId, nextCard).then(savedCard => {
              if (this.assetStore.isActiveOwnerUser(ownerUserId)) {
                this.assetStore.replaceAssetCard(savedCard, { reloadList: false });
              }
            })
          : Promise.resolve();
        await persistPromise;
      } else {
        const nextCard: AppDTOs.AssetDetailDTO = {
          id: assetId,
          ...payload,
          visibility: resolvedVisibility,
          ownerUserId,
          ownerName,
          requests: [],
          menuActions: ['share', 'edit', 'delete']
        };
        this.assetStore.applyAssetCards([nextCard, ...this.assetStore.assetCards()], {
          reloadList: false,
          mutation: true
        });
        const persistPromise = ownerUserId
          ? this.assetsService.saveOwnedAsset(ownerUserId, nextCard).then(savedCard => {
              if (this.assetStore.isActiveOwnerUser(ownerUserId)) {
                this.assetStore.replaceAssetCard(savedCard, { reloadList: false });
                this.activityStore.signalUserAssetBucketCount(
                  ownerUserId,
                  savedCard.type,
                  this.assetStore.cardsByType(savedCard.type).length,
                  this.userProfileStore.getUserProfile(ownerUserId)?.activities
                    ?? this.userProfileStore.activeUserProfile()?.activities
                );
              }
            })
          : Promise.resolve();
        await persistPromise;
      }
      this.assetStore.completeAssetEditorSave();
    } catch {
      this.assetStore.failAssetEditorSave();
    }
  }

  private setAssetEditorCategory(category: AppConstants.AssetCategory): void {
    if (this.isLoading || this.isSavePending) {
      return;
    }
    const assetForm = this.assetStore.assetFormRef();
    assetForm.category = AssetDefaultsBuilder.normalizeCategory(assetForm.type, category);
    this.assetStore.touchUiState();
  }

  private canSubmitAssetEditor(): boolean {
    if (this.isLoading) {
      return false;
    }
    const assetForm = this.assetForm;
    const title = assetForm.title.trim();
    const capacityTotal = Math.max(0, Math.trunc(Number(assetForm.capacityTotal) || 0));
    const quantity = Math.max(0, Math.trunc(Number(assetForm.quantity) || 0));
    if (!title || capacityTotal < 1 || quantity < 1) {
      return false;
    }
    if (assetForm.type !== AppConstants.ASSET_TYPE_ACCOMMODATION) {
      return true;
    }
    return AssetCardBuilder.normalizeAssetRoutes(assetForm.type, assetForm.routes)
      .some(stop => stop.trim().length > 0);
  }

  protected assetCategoryOptions(): AppConstants.AssetCategory[] {
    return AssetDefaultsBuilder.assetCategoryOptions(this.formType());
  }

  protected assetCategoryClass(category: AppConstants.AssetCategory | null | undefined): string {
    return AssetDefaultsBuilder.assetCategoryClass(category, this.formType());
  }

  protected assetCategoryIcon(category: AppConstants.AssetCategory | null | undefined): string {
    return AssetDefaultsBuilder.assetCategoryIcon(category, this.formType());
  }

  protected assetCategoryLabel(category: AppConstants.AssetCategory | null | undefined): string {
    return AssetDefaultsBuilder.assetCategoryLabel(category);
  }

  protected assetImageUrls(): string[] {
    const imageUrl = `${this.assetForm?.imageUrl ?? ''}`.trim();
    if (this.assetImageUrlsCacheKey !== imageUrl) {
      this.assetImageUrlsCacheKey = imageUrl;
      this.assetImageUrlsCache = imageUrl ? [imageUrl] : [];
    }
    return this.assetImageUrlsCache;
  }

  protected onAssetImageUrlsChange(imageUrls: readonly string[] | null | undefined): void {
    const imageUrl = `${imageUrls?.[0] ?? ''}`.trim();
    this.assetStore.setAssetEditorImageUrl(imageUrl);
    this.assetImageUrlsCacheKey = imageUrl;
    this.assetImageUrlsCache = imageUrl ? [imageUrl] : [];
  }

  protected assetImageUploadEntity(): string {
    return this.assetStore.editingAssetId()?.trim() || this.assetStore.assetFormDraftId().trim() || 'asset-draft';
  }

  protected assetEditorReadOnly(): boolean {
    return this.assetStore.assetFormReadOnly();
  }

  protected readonly assetCheckout = this.assetStore.assetFormCheckout;

  protected onCheckoutPaymentMethodChange(paymentMethod: AppDTOs.SavedPaymentMethodDto): void {
    this.assetStore.assetFormCheckout()?.onPaymentMethodChange?.(paymentMethod);
  }

  protected toggleCheckoutPolicy(policyId: string): void {
    const checkout = this.assetCheckout();
    if (!checkout || checkout.busy || this.isCheckoutPending || checkout.phase !== 'review') {
      return;
    }
    checkout.onPolicyToggle?.(policyId);
  }

  protected readonly checkoutFooterItems = computed<readonly AppMenuItem<string>[]>(() => {
    const checkout = this.assetCheckout();
    if (!checkout) {
      return [];
    }
    if (!this.isCheckoutPending) {
      return checkout.footerItems;
    }
    const pendingItemId = `${checkout.pendingFooterItemId ?? ''}`.trim();
    return checkout.footerItems.map(item => ({
      ...item,
      disabled: true,
      ...(item.id === pendingItemId
        ? {
            label: checkout.pendingFooterLabel || item.label,
            progress: {
              state: 'loading' as const,
              shape: 'button' as const
            }
          }
        : {})
    }));
  });

  protected onCheckoutFooterItemSelect(event: AppMenuItemSelectEvent<string>): void {
    const checkout = this.assetCheckout();
    if (!checkout || checkout.busy || this.isCheckoutPending) {
      return;
    }
    checkout.onFooterItemSelect?.(event.id, event.sourceEvent);
  }

  protected readonly checkoutPaymentBasketItems = computed<readonly EventBasketInputItem[]>(() => {
    this.i18n.revision();
    const checkout = this.assetCheckout();
    if (!checkout) {
      return [];
    }
    const quantity = Math.max(
      1,
      Math.trunc(Number(this.assetStore.assetFormRuntimeAssignment()?.quantity) || 1)
    );
    return [{
      id: checkout.sourceId,
      title: `${this.assetForm.title ?? ''}`.trim() || this.i18n.translate('asset'),
      meta: this.checkoutPaymentTimeframe(),
      detail: `${this.i18n.translate('quantity')}: ${quantity}`,
      amount: Math.max(0, Number(checkout.pricingPreview.totalAmount) || 0),
      currency: this.checkoutPaymentCurrency(),
      quantity: 1,
      status: 'pay',
      pricingSummaryRows: this.checkoutPaymentPricingRows()
    }];
  });

  protected readonly checkoutPaymentPricingRows = computed<readonly EventBasketInputPricingSummaryRow[]>(() => (this.assetCheckout()?.pricingPreview.rows ?? []).map(row => ({ ...row })));

  protected readonly checkoutPaymentTotal = computed<number>(() => Math.max(0, Number(this.assetCheckout()?.pricingPreview.totalAmount) || 0));

  protected readonly checkoutPaymentCurrency = computed<string>(() => `${this.assetCheckout()?.pricingPreview.currency ?? 'USD'}`.trim() || 'USD');

  protected readonly checkoutPaymentContextTitle = computed<string>(() => `${this.assetCheckout()?.subtitle ?? ''}`.trim());

  protected readonly checkoutPaymentContextMeta = computed<string>(() => {
    return `${this.assetForm.city ?? ''}`.trim();
  });

  protected readonly checkoutPaymentTimeframe = computed<string>(() => {
    const dateRange = this.assetCheckout()?.dateRange;
    return dateRange
      ? UiDateUtils.dateTimeRangeLabel(dateRange.startAt, dateRange.endAt, '')
      : '';
  });

  private applyRuntimeRouteValueFromFlow(value: unknown): void {
    const runtimeRoute = this.assetStore.assetFormRuntimeRoute();
    if (!runtimeRoute || !this.isRecord(value)) {
      return;
    }
    const sourceRoutes = (value as Partial<AssetEditorFlowValue>).runtimeRoutes;
    if (!Array.isArray(sourceRoutes)) {
      return;
    }
    const nextRoutes = sourceRoutes.map(route => `${route ?? ''}`.trim()).filter(Boolean);
    if (this.stringListsEqual(nextRoutes, runtimeRoute.routes)) {
      return;
    }
    this.assetStore.setAssetEditorRuntimeRouteState({ routes: nextRoutes });
    this.assetEditorFlowValueCacheKey = '';
  }

  private applyRuntimeAssignmentValueFromFlow(value: unknown): void {
    const runtimeAssignment = this.assetStore.assetFormRuntimeAssignment();
    if (!runtimeAssignment || runtimeAssignment.quantityReadOnly === true || !this.isRecord(value)) {
      return;
    }
    const sourceQuantity = (value as Partial<AssetEditorFlowValue>).quantity;
    if (sourceQuantity === undefined) {
      return;
    }
    const nextQuantity = this.normalizeRuntimeQuantity(sourceQuantity, runtimeAssignment.quantityMax, runtimeAssignment.quantity);
    if (nextQuantity === runtimeAssignment.quantity) {
      return;
    }
    this.assetStore.setAssetEditorRuntimeAssignmentState({ quantity: nextQuantity });
    this.assetEditorFlowValueCacheKey = '';
    this.assetStore.assetFormRuntimeAssignment()?.onChange?.(nextQuantity);
  }

  private applyCheckoutValueFromFlow(value: unknown): void {
    const checkout = this.assetCheckout();
    if (!checkout || checkout.busy || checkout.phase !== 'review' || !this.isRecord(value)) {
      return;
    }
    const dateRange = (value as Partial<AssetEditorFlowValue>).checkoutDateRange;
    if (!this.isDateInputRangeValue(dateRange) || this.dateRangesEqual(dateRange, checkout.dateRange)) {
      return;
    }
    checkout.onDateRangeChange?.({ ...dateRange });
    this.assetEditorFlowValueCacheKey = '';
  }

  private isDateInputRangeValue(value: unknown): value is DateInputRangeValue {
    return !!value
      && typeof value === 'object'
      && 'startAt' in value
      && 'endAt' in value;
  }

  private dateRangesEqual(left: DateInputRangeValue, right: DateInputRangeValue): boolean {
    return left.startAt === right.startAt
      && left.endAt === right.endAt
      && left.precision === right.precision;
  }

  private normalizeRuntimeQuantity(value: unknown, max: unknown, fallback = 1): number {
    const parsedMax = Math.trunc(Number(max));
    const limit = Number.isFinite(parsedMax) && parsedMax > 0 ? parsedMax : 1;
    const parsed = Math.trunc(Number(value));
    const fallbackValue = Math.trunc(Number(fallback));
    const resolved = Number.isFinite(parsed) && parsed > 0
      ? parsed
      : (Number.isFinite(fallbackValue) && fallbackValue > 0 ? fallbackValue : 1);
    return Math.min(limit, Math.max(1, resolved));
  }

  private stringListsEqual(left: readonly string[], right: readonly string[] | null | undefined): boolean {
    const normalizedRight = (right ?? []).map(item => `${item ?? ''}`.trim()).filter(Boolean);
    return left.length === normalizedRight.length && left.every((item, index) => item === normalizedRight[index]);
  }

  protected isAccommodationAssetForm(): boolean {
    return this.formType() === AppConstants.ASSET_TYPE_ACCOMMODATION;
  }

  protected eventVisibilityClass(option: AppConstants.EventVisibility): string {
    return AssetDefaultsBuilder.eventVisibilityClass(option);
  }

  protected visibilityIcon(option: AppConstants.EventVisibility): string {
    return AssetDefaultsBuilder.visibilityIcon(option);
  }

  private visibilityPalette(option: AppConstants.EventVisibility): AppMenuPalette {
    if (option === 'Public') {
      return 'green';
    }
    if (option === 'Friends only') {
      return 'blue';
    }
    return 'orange';
  }

  private assetEditorFlowTone(): FormFlowTone {
    if (this.assetFormVisibility === 'Public') {
      return 'green';
    }
    if (this.assetFormVisibility === 'Friends only') {
      return 'blue';
    }
    return 'orange';
  }

  private assetTypePalette(type: AppConstants.AssetFilterType): AppMenuPalette {
    if (type === AppConstants.ASSET_TYPE_ACCOMMODATION) {
      return 'green';
    }
    if (type === AppConstants.ASSET_TYPE_SUPPLIES) {
      return 'brown';
    }
    if (type === AppConstants.ASSET_FILTER_TICKET) {
      return 'sky';
    }
    return 'blue';
  }

  private assetCategoryPalette(category: AppConstants.AssetCategory | null | undefined): AppMenuPalette {
    const className = this.assetCategoryClass(category);
    if (className.includes('accommodation')) {
      return 'green';
    }
    if (className.includes('supply') || className.includes('supplies')) {
      return 'brown';
    }
    if (className.includes('transport') || className.includes('vehicle')) {
      return 'blue';
    }
    return this.assetTypePalette(this.formType());
  }

}
