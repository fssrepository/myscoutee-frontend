import { AppUtils } from '@fssrepository/myscoutee-base/app/shared/core/base/app-utils';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import {
  UiLinkUtils,
  UiDateUtils,
  DialogStore,
  type AppMenuItem,
  type AppMenuItemSelectEvent,
  type AppMenuPalette
} from '@fssrepository/myscoutee-components';

import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { computed, Component, HostListener, effect, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatNativeDateModule } from '@angular/material/core';

import { environment } from '../../../../environments/environment';
import { cancellationRefund } from '../../../shared/core/contracts/payments/pricing.interface';
import { PricingBuilder } from '../../../shared/core/base/builders';
import type * as ContractTypes from '../../../shared/core/contracts';
import type * as ActivityContracts from '../../../shared/core/contracts/common/activity.interface';
import type { UserMenuCounterDeltasDto } from '../../../shared/core/contracts/accounts/workspace-user.interface';
import { EventsService } from '../../../shared/core/base/services/events/events.service';
import { WorkspaceDeploymentConfigurationService } from '../../../shared/core/base/services/platform/workspace-deployment-configuration.service';
import { PaymentAuthorizationService } from '../../../shared/core/base/services/payments/payment-authorization.service';
import { ActivityEventDetailDTO, type ActivityEventRecord } from '../../../shared/core/contracts/common/activity.interface';
import { EventCheckoutDraftStore, type EventCheckoutDraft } from '../../../shared/ui/context/stores/event/event-checkout-draft.store';
import { EventCheckoutDialogStore, type EventCheckoutDialogState } from '../../../shared/ui/context/stores/event/event-checkout-dialog.store';
import { EventCheckoutSlotPickerStore, formatCheckoutSlotDate } from '../../../shared/ui/context/stores/event/event-checkout-slot-picker.store';
import { ActivitiesPopupStore } from '../../../shared/ui/context/stores/activity/activities-popup.store';

import {
  EventEditorPopupStore,
  type EventEditorBasketPresentationItem,
  type EventEditorCheckoutSurfaceTone,
  type EventEditorPresentationOptions
} from '../../../shared/ui/context/stores/event/event-editor-popup.store';
import { ActivityStore } from '../../../shared/ui/context/stores/activity/activity.store';

import { EventPromoCodePopupComponent } from './event-promo-code-popup';

import type * as AppConstants from '../../../shared/core/common/workspace-constants';
type BasketChange = Pick<EventCheckoutDraft, 'checkoutState' | 'pendingReason'>;

type CheckoutSelectionSignature = { basket: string; selection: string };

type CheckoutBasketIndex = {
  signature?: { fallbackCurrency: string; value: string };
  source?: readonly ActivityContracts.EventCheckoutBasketItem[];
  readOnly: boolean;
  visible: ActivityContracts.EventCheckoutBasketItem[];
  items: ActivityContracts.EventCheckoutBasketItem[];
  byId: Map<string, ActivityContracts.EventCheckoutBasketItem>;
  statuses: Set<ActivityContracts.EventCheckoutState>;
  slotSourceId: string | null;
  selectedDateKey: string | null;
  expiresAtIso: string | null;
  hasId: boolean;
  hasPayableItem: boolean;
};

type PreparedPricing = ReturnType<typeof PricingBuilder.prepareEventPricing> & {
  promos: ReadonlyMap<string, ContractTypes.PricingPromoCode>;
  vipAudience: boolean;
};

type PricingSnapshot = {
  amount: number;
  currency: string;
  rows: ActivityContracts.EventCheckoutPricingSummaryRow[];
};

type CancellationPreview = {
  refundAmount: number;
  refundLabel: string;
  note: string;
};

type CheckoutFooterDecisionState = {
  dialog: EventCheckoutDialogState | null;
  targetUnavailable: boolean;
  updateStepActive: boolean;
  paymentReviewStarted: boolean;
  pendingReason: AppConstants.ActivityPendingReason;
  selectionChanged: boolean;
  totalAmount: number;
};

@Component({
  selector: 'app-event-checkout-popup',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    MatButtonModule,
    MatDatepickerModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatNativeDateModule,
    EventPromoCodePopupComponent
  ],
  templateUrl: './event-checkout-popup.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './event-checkout-popup.component.scss'
})
export class EventCheckoutPopupComponent {
  private readonly i18n = inject(I18nService);

  private static readonly MAX_VISIBLE_SLOTS = 10;
  protected readonly environment = environment;
  protected readonly dialogStore = inject(EventCheckoutDialogStore);
  protected readonly eventCheckoutSlotPickerStore = inject(EventCheckoutSlotPickerStore);
  private readonly eventEditorStore = inject(EventEditorPopupStore);
  private readonly eventsService = inject(EventsService);
  private readonly deploymentConfiguration = inject(WorkspaceDeploymentConfigurationService);
  private readonly paymentAuthorization = inject(PaymentAuthorizationService);
  private readonly checkoutDraftStore = inject(EventCheckoutDraftStore);
  private readonly activitiesStore = inject(ActivitiesPopupStore);
  private readonly confirmationDialogStore = inject(DialogStore);
  private readonly activityStore = inject(ActivityStore);

  protected selectedSlotSourceId: string | null = null;
  protected selectedSlotDateValue: Date | null = null;
  protected slotPageIndex = 0;
  protected selectedOptionalSubEventIds = new Set<string>();
  protected acceptedPolicyIds = new Set<string>();
  protected appliedPromoCodes: string[] = [];
  protected paymentStep = false;
  private readonly pricingContextFailed = signal(false);
  private readonly vipPricingOffer = signal<ContractTypes.PricingConfig | null>(null);
  private readonly selectedPaymentMethodRef = signal<ContractTypes.SavedPaymentMethodDto | null>(null);
  protected busy = false;
  protected errorMessage = '';
  protected readonly promoCodePopupOpen = signal(false);
  private readonly validatedPromoCodeDefinitions = signal<ReadonlyMap<string, ContractTypes.PricingPromoCode>>(new Map());

  private renderedDialogId = 0;
  private renderedDialogLoading = false;
  private checkoutReviewDialogId = 0;
  private checkoutReviewLoadSequence = 0;
  private checkoutReviewSourceRecord: ActivityEventRecord | null = null;
  private readonly checkoutReviewBodyLoading = signal(false);
  private checkoutBusyActionId: string | null = null;
  private checkoutSessionId: string | null = null;
  private checkoutBasket: ActivityContracts.EventCheckoutBasket | null = null;
  private readonly preloadedBasket = computed(() =>
    ActivityEventDetailDTO.cloneCheckoutBasket(this.dialog()?.preloadedCheckoutBasket)
  );
  private checkoutBaselineSignature: CheckoutSelectionSignature | null = null;
  private checkoutBaselinePendingReason: AppConstants.ActivityPendingReason = null;
  private availableSlotsCache: ContractTypes.EventSlotOccurrenceDTO[] = [];
  private availableSlotsById = new Map<string, ContractTypes.EventSlotOccurrenceDTO>();
  private availableSlotDateEntriesCache: Array<{ key: string; value: Date; label: string; count: number }> = [];
  private readonly slotsByDay = new Map<string, { value: Date; slots: ContractTypes.EventSlotOccurrenceDTO[] }>();

  constructor() {
    effect(() => {
      const dialog = this.dialogStore.dialog();
      if (!dialog) {
        this.closeCheckoutReviewEditor();
        this.resetDialogState();
        return;
      }
      const dialogChanged = dialog.id !== this.renderedDialogId;
      const loadingResolved = !dialogChanged && this.renderedDialogLoading && !dialog.loading;
      if (!dialogChanged && !loadingResolved) {
        return;
      }
      if (dialogChanged) {
        this.closePromoCodePopup();
        this.vipPricingOffer.set(null);
        this.pricingContextFailed.set(false);
        this.validatedPromoCodeDefinitions.set(new Map());
      }
      this.renderedDialogId = dialog.id;
      this.renderedDialogLoading = dialog.loading;
      this.initializeDialogState(dialog);
      void this.openCheckoutReviewEditor(dialog);
    });
  }

  @HostListener('window:keydown.escape', ['$event'])
  protected onEscapePressed(event: Event): void {
    const keyboardEvent = event as KeyboardEvent;
    const dialog = this.dialog();
    if (!dialog || keyboardEvent.defaultPrevented || !dialog.allowEscapeClose || this.busy) {
      return;
    }
    keyboardEvent.preventDefault();
    keyboardEvent.stopPropagation();
    if (this.paymentStep) this.backToDetails();
    else this.close();
  }

  protected dialog(): EventCheckoutDialogState | null {
    return this.dialogStore.dialog();
  }

  protected close(event?: Event): void {
    event?.stopPropagation();
    if (this.busy) {
      return;
    }
    this.closeCheckoutDialog();
  }

  private async openCheckoutReviewEditor(dialog: EventCheckoutDialogState): Promise<void> {
    const dialogId = dialog.id;
    const loadSequence = ++this.checkoutReviewLoadSequence;
    this.checkoutReviewDialogId = dialogId;
    this.checkoutReviewBodyLoading.set(true);
    this.openCheckoutReviewEditorShell(dialog);
    await this.eventEditorStore.ensureEventEditorPopupLoaded();
    if (this.dialogStore.dialog()?.id !== dialogId || loadSequence !== this.checkoutReviewLoadSequence) {
      return;
    }
    this.openCheckoutReviewEditorShell(dialog);
    if (dialog.loading) {
      return;
    }
    let queriedBasket: ActivityContracts.EventCheckoutBasket | null = dialog.hasPreloadedCheckoutBasket
      ? this.preloadedBasket() : null;
    if (!dialog.readOnlySummary) {
      try {
        const context = dialog.invitationContext ?? await this.eventsService.loadInvitationContext(dialog.userId, dialog.record.id);
        if (this.dialogStore.dialog()?.id !== dialogId || loadSequence !== this.checkoutReviewLoadSequence) {
          return;
        }
        if (!context) {
          throw new Error('Unable to load event pricing.');
        }
        this.vipPricingOffer.set(context.vipPricingOffer ?? null);
        if (!dialog.hasPreloadedCheckoutBasket) {
          queriedBasket = context.checkoutBasket;
        }
      } catch {
        if (this.dialogStore.dialog()?.id !== dialogId || loadSequence !== this.checkoutReviewLoadSequence) {
          return;
        }
        this.pricingContextFailed.set(true);
        this.checkoutReviewBodyLoading.set(false);
        this.setCheckoutErrorMessage(dialog, null, 'Unable to load event pricing. Close and reopen checkout.');
        return;
      }
    } else if (!dialog.hasPreloadedCheckoutBasket) {
      try {
        queriedBasket = await this.eventsService.loadCheckoutBasketByEvent(dialog.userId, dialog.record.id);
      } catch {
        queriedBasket = null;
      }
    }
    if (this.dialogStore.dialog()?.id !== dialogId || loadSequence !== this.checkoutReviewLoadSequence) {
      return;
    }
    this.applyRuntimeCheckoutBasket(dialog, queriedBasket);
    this.checkoutReviewBodyLoading.set(false);
    this.openCheckoutReviewEditorShell(dialog);
  }

  private openCheckoutReviewEditorShell(dialog: EventCheckoutDialogState): void {
    const checkoutLoading = this.checkoutReviewBodyLoading();
    const basketItems = this.checkoutBasketPresentationItems();
    const current = () => this.dialogStore.isCurrent(dialog.id);
    const whenCurrent = <T extends unknown[]>(callback: (...args: T) => void | Promise<void>) =>
      (...args: T) => current() ? callback(...args) : undefined;
    const presentation: EventEditorPresentationOptions = {
      title: this.sectionTitle(),
      subtitle: dialog.record.title,
      checkoutPhase: this.checkoutEditorPhase(),
      hideSubEventsPanel: !this.showCheckoutSubEventDefinitionsPanel(dialog),
      hideSlotsPanel: true,
      hidePaymentPanel: false,
      loading: checkoutLoading,
      showBasketPanel: this.showCheckoutBasketPanel(dialog, basketItems.length),
      showPricingPanel: this.showCheckoutPricingPanel(),
      basketTone: this.checkoutBasketSurfaceTone(),
      paymentTone: this.checkoutPaymentSurfaceTone(),
      paymentMethod: () => current() ? this.selectedPaymentMethodRef() : null,
      paymentMethodReadOnly: this.isReadOnlyCheckoutSummary(),
      paymentProvider: this.isReadOnlyCheckoutSummary()
        ? dialog.paymentProvider
        : () => this.paymentProviderId(),
      paymentStatusLabel: dialog.paymentStatusLabel,
      paymentStatusTone: dialog.paymentStatusTone,
      paymentNote: dialog.paymentNote,
      basketItems,
      basketPricingSummaryRows: this.checkoutBasketPricingSummaryRows(),
      basketTotalAmount: this.totalAmount(),
      basketCurrency: this.currency(),
      basketAddDisabled: this.checkoutBasketAddDisabled(),
      showPromoCodeAction: this.checkoutPromoCodeEntryEnabled(),
      appliedPromoCodeCount: this.appliedPromoCodes.length,
      acceptedPolicyIds: () => current() ? [...this.acceptedPolicyIds] : [],
      policyApprovalDisabled: () => !current() || this.checkoutPolicyApprovalDisabled(),
      onPromoCodeAction: whenCurrent(() => this.openPromoCodePopup()),
      onPolicyToggle: whenCurrent(policyId => this.togglePolicy(policyId)),
      onPaymentMethodChange: whenCurrent(paymentMethod => this.selectPaymentMethod(paymentMethod)),
      onBasketAdd: whenCurrent(event => this.addCheckoutBasketSlot(event)),
      onBasketItemMenuSelect: whenCurrent((item, event) => this.onCheckoutBasketItemMenuSelect(item, event)),
      footerItems: this.isReadOnlyCheckoutSummary() || checkoutLoading ? [] : this.checkoutFooterMenuItems(),
      onFooterItemSelect: whenCurrent(event => this.onCheckoutActionMenuSelect(event)),
      onClose: whenCurrent(() => this.requestCheckoutClose())
    };
    if (
      this.checkoutReviewSourceRecord === dialog.record
      && this.eventEditorStore.isOpen()
      && this.eventEditorStore.presentation().mode === 'checkout-review'
    ) {
      this.eventEditorStore.updateCheckoutReviewPresentation(presentation);
      return;
    }
    this.checkoutReviewSourceRecord = dialog.record;
    this.eventEditorStore.openCheckoutReview({
      ...dialog.record,
      checkoutBasket: this.checkoutBasket
    }, presentation);
  }

  private switchCheckoutReviewPhase(): void {
    if (!this.eventEditorStore.isOpen() || this.eventEditorStore.presentation().mode !== 'checkout-review') {
      return;
    }
    this.eventEditorStore.updateCheckoutReviewPhase(
      this.checkoutEditorPhase(),
      this.isReadOnlyCheckoutSummary() ? [] : this.checkoutFooterMenuItems()
    );
  }

  private showCheckoutSubEventDefinitionsPanel(dialog: EventCheckoutDialogState): boolean {
    return dialog.record.subEventsEnabled !== false
      && (dialog.record.subEventDefinitions ?? []).length > 0;
  }

  private setCheckoutErrorMessage(
    dialog: EventCheckoutDialogState | null | undefined,
    error: unknown,
    fallbackMessage: string
  ): void {
    if (!dialog || !this.dialogStore.isCurrent(dialog.id)) return;
    this.errorMessage = this.resolveErrorMessage(error, fallbackMessage);
    queueMicrotask(() => {
      if (this.dialog()?.id !== dialog.id || this.checkoutReviewDialogId !== dialog.id) {
        return;
      }
      this.openCheckoutReviewEditorShell(dialog);
    });
  }

  private applyCheckoutPaymentProviderChange(error: unknown): boolean {
    if (!(error instanceof HttpErrorResponse)
        || !this.deploymentConfiguration.applyPaymentProviderChangeResponse(error.error)) {
      return false;
    }
    const provider = this.paymentProviderId();
    this.errorMessage = provider
      ? `Payment provider changed to ${provider === 'barion' ? 'Barion' : provider === 'stripe' ? 'Stripe' : provider}. Select a compatible card and confirm again.`
      : 'Payment provider changed to Cash only. Confirm the payment again.';
    this.confirmationDialogStore.clearWarningMessage();
    return true;
  }

  private closeCheckoutDialog(): void {
    this.dialogStore.close();
    this.closeCheckoutReviewEditor();
  }

  private closeCheckoutReviewEditor(): void {
    this.checkoutReviewLoadSequence += 1;
    this.checkoutReviewSourceRecord = null;
    if (!this.checkoutReviewDialogId) {
      return;
    }
    this.checkoutReviewDialogId = 0;
    this.checkoutReviewBodyLoading.set(false);
    if (this.eventEditorStore.presentation().mode === 'checkout-review') {
      this.eventEditorStore.close();
    }
  }

  protected sectionTitle(): string {
    const dialog = this.dialog();
    if (!dialog) {
      return this.i18n.translate('checkout');
    }
    if (dialog.mode === 'invitation') {
      return this.totalAmount() > 0 ? this.i18n.translate('accept.invitation.and.pay') : this.i18n.translate('accept.invitation');
    }
    if (dialog.readOnlySummary) {
      return 'event.checkout.payment.summary';
    }
    if (this.isWaitingListSelection()) {
      return this.i18n.translate('join.waiting.list');
    }
    if (this.shouldAwaitApprovalBeforePayment()) {
      return this.i18n.translate('review.join.request');
    }
    return this.totalAmount() > 0 ? this.i18n.translate('review.booking.and.pay') : this.i18n.translate('join.event');
  }

  protected availableSlots(): readonly ContractTypes.EventSlotOccurrenceDTO[] {
    return this.availableSlotsCache;
  }

  protected selectedSlot(): ContractTypes.EventSlotOccurrenceDTO | null {
    if (!this.selectedSlotSourceId) {
      return null;
    }
    return this.availableSlotsById.get(this.selectedSlotSourceId) ?? null;
  }

  protected requiresSlotSelection(): boolean {
    return this.availableSlots().length > 0;
  }

  private readonly optionalCatalog = computed(() => {
    const record = this.dialog()?.record;
    const runtime = (record?.subEvents ?? []).filter(item => item.optional);
    const runtimeById = new Map(runtime.map(item => [item.id, item]));
    const defaults = record?.subEventDefinitions ?? [];
    const templates = new Map<string, typeof defaults>();
    record?.slotTemplates?.forEach(template => {
      if (!templates.has(template.id)) {
        templates.set(template.id, template.subEventDefinitions?.length ? template.subEventDefinitions : defaults);
      }
    });
    const catalogs = new Map<typeof defaults, {
      items: ContractTypes.SubEventDTO[];
      byId: Map<string, { option: ContractTypes.SubEventDTO; order: number }>;
    }>();
    return (templateId?: string | null) => {
      const definitions = templates.get(templateId?.trim() ?? '') ?? defaults;
      let catalog = catalogs.get(definitions);
      if (!catalog) {
        const items = definitions.length ? this.mergeOptions(definitions, runtimeById) : runtime;
        const byId = new Map<string, { option: ContractTypes.SubEventDTO; order: number }>();
        items.forEach((option, order) => byId.set(option.id, { option, order }));
        catalog = { items, byId };
        catalogs.set(definitions, catalog);
      }
      return catalog;
    };
  });

  protected optionalSubEvents(): ContractTypes.SubEventDTO[] {
    return this.optionalCatalog()(this.selectedSlot()?.slotTemplateId).items;
  }

  private selectedOptions(): ContractTypes.SubEventDTO[] {
    const { byId } = this.optionalCatalog()(this.selectedSlot()?.slotTemplateId);
    return PricingBuilder.selectedOptionsInOrder(byId, this.selectedOptionalSubEventIds);
  }

  private mergeOptions(
    definitions: NonNullable<ActivityEventRecord['subEventDefinitions']>,
    runtimeById: ReadonlyMap<string, ContractTypes.SubEventDTO>
  ): ContractTypes.SubEventDTO[] {
    return definitions.filter(item => item.optional).map(item => {
      const runtime = runtimeById.get(item.id);
      return {
        ...runtime,
        id: item.id,
        name: item.name,
        description: item.description,
        startAt: runtime?.startAt ?? '',
        endAt: runtime?.endAt ?? '',
        location: item.location ?? runtime?.location ?? '',
        optional: true,
        pricing: item.pricing ?? runtime?.pricing ?? null,
        capacityMin: item.capacityMin,
        capacityMax: item.capacityMax,
        membersAccepted: runtime?.membersAccepted ?? 0,
        membersPending: runtime?.membersPending ?? 0,
        carsPending: runtime?.carsPending ?? 0,
        accommodationPending: runtime?.accommodationPending ?? 0,
        suppliesPending: runtime?.suppliesPending ?? 0
      };
    });
  }

  protected slotCalendarFilter = (value: Date | null): boolean => {
    if (!value) {
      return false;
    }
    return this.slotsByDay.has(this.slotDateKeyFromDate(value));
  };

  protected availableSlotDateEntries(): Array<{ key: string; value: Date; label: string; count: number }> {
    if (!this.availableSlotDateEntriesCache.length) {
      this.availableSlotDateEntriesCache = Array.from(this.slotsByDay, ([key, day]) => ({
        key, value: day.value, label: formatCheckoutSlotDate(day.value), count: day.slots.length
      }));
    }
    return this.availableSlotDateEntriesCache;
  }

  protected filteredSlots(): readonly ContractTypes.EventSlotOccurrenceDTO[] {
    const key = this.selectedSlotDateKey();
    return key ? this.slotsByDay.get(key)?.slots ?? [] : this.availableSlots();
  }

  protected pagedSlots(): ContractTypes.EventSlotOccurrenceDTO[] {
    const offset = this.slotPageIndex * EventCheckoutPopupComponent.MAX_VISIBLE_SLOTS;
    return this.filteredSlots().slice(offset, offset + EventCheckoutPopupComponent.MAX_VISIBLE_SLOTS);
  }

  protected slotPageCount(): number {
    return Math.max(1, Math.ceil(this.filteredSlots().length / EventCheckoutPopupComponent.MAX_VISIBLE_SLOTS));
  }

  protected canGoToPreviousSlotPage(): boolean {
    return this.slotPageIndex > 0;
  }

  protected canGoToNextSlotPage(): boolean {
    return this.slotPageIndex < this.slotPageCount() - 1;
  }

  protected previousSlotPage(): void {
    if (!this.canGoToPreviousSlotPage()) {
      return;
    }
    this.slotPageIndex -= 1;
  }

  protected nextSlotPage(): void {
    if (!this.canGoToNextSlotPage()) {
      return;
    }
    this.slotPageIndex += 1;
  }

  protected slotPageSummary(): string {
    const filtered = this.filteredSlots();
    if (filtered.length === 0) {
      return 'No slots';
    }
    const from = (this.slotPageIndex * EventCheckoutPopupComponent.MAX_VISIBLE_SLOTS) + 1;
    const to = Math.min(filtered.length, from + EventCheckoutPopupComponent.MAX_VISIBLE_SLOTS - 1);
    return `${from}-${to} of ${filtered.length}`;
  }

  protected selectedSlotDateLabel(): string {
    const date = this.selectedSlotDateValue ?? this.slotsByDay.values().next().value?.value;
    return date ? formatCheckoutSlotDate(date) : 'All dates';
  }

  protected selectedSlotBadgeLabel(): string {
    const slot = this.selectedSlot();
    if (!slot) {
      const dateLabel = this.selectedSlotDateLabel();
      return dateLabel === 'All dates' ? 'Choose a slot' : `${dateLabel} · choose a slot`;
    }
    const start = UiDateUtils.isoLocalDateTimeToDate(slot.startAtIso);
    const end = UiDateUtils.isoLocalDateTimeToDate(slot.endAtIso);
    if (!start || !end) {
      return slot.timeframe || 'Choose a slot';
    }
    return `${formatCheckoutSlotDate(start)} · ${UiDateUtils.clockTimeLabel(start)} - ${UiDateUtils.clockTimeLabel(end)}`;
  }

  protected onSlotDateChange(value: Date | null): void {
    const normalized = value
      ? new Date(value.getFullYear(), value.getMonth(), value.getDate())
      : null;
    if (normalized && !this.slotCalendarFilter(normalized)) {
      return;
    }
    this.selectedSlotDateValue = normalized;
    this.slotPageIndex = 0;
    this.invalidateCheckoutDraft();
  }

  protected policies(): ContractTypes.EventPolicyDTO[] {
    const record = this.dialog()?.record ?? null;
    return record?.policiesEnabled === true ? record.policies ?? [] : [];
  }

  protected toggleSlot(slotId: string): void {
    this.selectedSlotSourceId = this.selectedSlotSourceId === slotId ? null : slotId;
    this.invalidateCheckoutDraft();
  }

  protected isSelectedOptionalSubEvent(id: string): boolean {
    return this.selectedOptionalSubEventIds.has(id);
  }

  protected toggleOptionalSubEvent(id: string): void {
    if (this.selectedOptionalSubEventIds.has(id)) {
      this.selectedOptionalSubEventIds.delete(id);
    } else {
      this.selectedOptionalSubEventIds.add(id);
    }
    this.invalidateCheckoutDraft();
  }

  protected isAcceptedPolicy(id: string): boolean {
    return this.acceptedPolicyIds.has(id);
  }

  protected togglePolicy(id: string): void {
    const normalizedPolicyId = id.trim();
    const policy = this.policies().find(item => item.id.trim() === normalizedPolicyId);
    if (!policy || policy.required !== false || this.checkoutPolicyApprovalDisabled()) {
      return;
    }
    if (this.acceptedPolicyIds.has(normalizedPolicyId)) {
      this.acceptedPolicyIds.delete(normalizedPolicyId);
    } else {
      this.acceptedPolicyIds.add(normalizedPolicyId);
    }
    this.switchCheckoutReviewPhase();
  }

  private checkoutPolicyApprovalDisabled(): boolean {
    return this.isReadOnlyCheckoutSummary()
      || this.paymentStep
      || this.busy
      || this.dialog()?.loading === true
      || this.checkoutReviewBodyLoading()
      || this.pricingContextFailed();
  }

  private readonly pricingSlots = computed(() =>
    PricingBuilder.slotCatalogFromEventSlotTemplates(this.dialog()?.record.slotTemplates ?? [])
  );

  private readonly eventPricing = computed(() => {
    const dialog = this.dialog();
    if (!dialog) return null;
    const slotCatalog = this.pricingSlots();
    return PricingBuilder.compactPricingConfig(dialog.record.pricing, {
      context: 'event', slotCatalog, allowSlotFeatures: slotCatalog.length > 0
    });
  });

  protected readonly promoCodesByCode = computed(() => {
    const pricing = this.eventPricing();
    const definitions = new Map<string, ContractTypes.PricingPromoCode>();
    if (!pricing?.enabled || !pricing.audience.enabled) return definitions;
    // compactPricingConfig already uppercases codes and removes blank entries.
    pricing.audience.promoCodes.forEach(item => definitions.set(item.code, item));
    for (const [code, definition] of this.validatedPromoCodeDefinitions()) {
      definitions.set(code, {
        ...definition,
        code,
        action: { ...definition.action }
      });
    }
    return definitions;
  });

  protected closePromoCodePopup(): void {
    this.promoCodePopupOpen.set(false);
  }

  protected readonly validateCheckoutPromoCode = async (
    code: string
  ): Promise<ContractTypes.EventCheckoutPromoCodeValidationResult | null> => {
    const dialog = this.dialog();
    const normalized = this.normalizePromoCode(code);
    if (!dialog || !normalized) {
      return null;
    }
    const result = await this.eventsService.validateCheckoutPromoCode({
      sourceId: dialog.record.id,
      code: normalized
    });
    return this.dialogStore.isCurrent(dialog.id) ? result : null;
  };

  protected addPromoCode(result: ContractTypes.EventCheckoutPromoCodeValidationResult): void {
    const normalized = this.normalizePromoCode(result?.code);
    if (!result?.valid || !normalized || this.appliedPromoCodes.includes(normalized)) {
      return;
    }
    const definition = result.promoCode;
    if (definition?.action) {
      this.validatedPromoCodeDefinitions.update(current => new Map(current).set(normalized, {
        ...definition,
        code: normalized,
        action: { ...definition.action }
      }));
    }
    this.updateAppliedPromoCodes([...this.appliedPromoCodes, normalized]);
  }

  protected removePromoCode(code: string): void {
    const normalized = this.normalizePromoCode(code);
    if (!normalized || !this.appliedPromoCodes.includes(normalized)) {
      return;
    }
    this.updateAppliedPromoCodes(this.appliedPromoCodes.filter(item => item !== normalized));
  }

  private openPromoCodePopup(): void {
    if (!this.checkoutPromoCodeEntryEnabled() || this.busy) {
      return;
    }
    this.promoCodePopupOpen.set(true);
  }

  private checkoutPromoCodeEntryEnabled(): boolean {
    return !this.isReadOnlyCheckoutSummary()
      && this.promoCodesByCode().size > 0;
  }

  private updateAppliedPromoCodes(codes: readonly string[]): void {
    const nextCodes = this.validAppliedPromoCodes(codes);
    if (nextCodes.join('|') === this.appliedPromoCodes.join('|')) {
      return;
    }
    const dialog = this.dialog();
    if (!dialog) {
      return;
    }

    this.errorMessage = '';
    const currentItems = this.basketIndex().items;
    this.resetCheckoutSubmissionForEdit();
    this.appliedPromoCodes = nextCodes;
    this.checkoutBasket = this.repriceCheckoutBasketItems(currentItems);
    this.openCheckoutReviewEditorShell(dialog);
  }

  private repriceCheckoutBasketItems(
    items: readonly ActivityContracts.EventCheckoutBasketItem[]
  ): ActivityContracts.EventCheckoutBasket | null {
    const dialog = this.dialog();
    if (!dialog) {
      return null;
    }
    if (!items.length) return null;
    const catalog = this.optionalCatalog();
    const slotCatalog = this.pricingSlots();
    const prepared = new Map<ContractTypes.SubEventDTO | undefined | 'event', PreparedPricing>();
    const nowIso = new Date().toISOString();
    const repricedItems = items.map(item => {
      const slot = item.slotSourceId ? this.availableSlotsById.get(item.slotSourceId) ?? null : null;
      const isEvent = item.kind === 'event';
      if (!isEvent && item.kind !== 'sub_event') {
        return { ...item, updatedAtIso: nowIso };
      }
      const subEventId = item.subEventId ?? '';
      const key = isEvent ? 'event' : catalog(this.itemTemplateId(item)).byId.get(subEventId)?.option;
      let rules = prepared.get(key);
      if (!rules) {
        rules = this.preparePricing(
          key === 'event' ? dialog.record.pricing : key?.pricing,
          slotCatalog,
          isEvent ? this.appliedPromoCodes : [],
          isEvent ? this.vipPricingOffer() : null
        );
        prepared.set(key, rules);
      }
      const slotTemplateId = isEvent ? item.slotTemplateId ?? slot?.slotTemplateId ?? null : null;
      const pricing = this.calculatePricing(rules, dialog.record, slotTemplateId, slot);
      return {
        ...item,
        amount: pricing.amount,
        currency: pricing.currency,
        pricingSummaryRows: pricing.rows,
        updatedAtIso: nowIso
      };
    });
    return this.buildRuntimeBasketFromItems(repricedItems);
  }

  private validAppliedPromoCodes(codes: readonly string[]): string[] {
    const available = this.promoCodesByCode();
    return this.normalizeAppliedPromoCodes(codes).filter(code => available.has(code));
  }

  private normalizeAppliedPromoCodes(codes: readonly string[] | null | undefined): string[] {
    return [...new Set((codes ?? [])
      .map(code => this.normalizePromoCode(code))
      .filter(Boolean))];
  }

  private normalizePromoCode(code: string | null | undefined): string {
    return `${code ?? ''}`.trim().toUpperCase();
  }

  protected lineItems(): ActivityContracts.EventCheckoutLineItem[] {
    const basket = this.checkoutBasketSnapshot();
    if (basket) {
      return basket.lineItems.map(item => ({ ...item }));
    }
    const dialog = this.dialog();
    if (!dialog) {
      return [];
    }
    if (this.requiresSlotSelection()) {
      return [];
    }
    const slot = this.selectedSlot();
    const slotId = slot?.slotTemplateId ?? null;
    const eventPricing = this.resolvePricing(
      dialog.record.pricing,
      dialog.record,
      slotId,
      slot,
      this.appliedPromoCodes,
      true
    );
    const items: ActivityContracts.EventCheckoutLineItem[] = [
      {
        id: `event:${dialog.record.id}`,
        kind: 'event',
        label: dialog.record.title,
        detail: slot?.timeframe || dialog.record.timeframe || 'Main event',
        amount: eventPricing.amount,
        currency: eventPricing.currency
      }
    ];

    for (const subEvent of this.selectedOptions()) {
      const pricing = this.resolvePricing(subEvent.pricing, dialog.record, null, slot);
      items.push({
        id: `subevent:${subEvent.id}`,
        kind: 'sub_event',
        label: subEvent.name,
        detail: subEvent.description || 'Optional sub event',
        amount: pricing.amount,
        currency: pricing.currency
      });
    }

    return items;
  }

  private checkoutBasketRows(): readonly ActivityContracts.EventCheckoutBasketItem[] {
    return this.checkoutBasketSnapshot() ? this.basketIndex().visible : [];
  }

  private checkoutBasketItems(
    statusOverride?: ActivityContracts.EventCheckoutState,
    resultStateOverride?: ActivityContracts.EventCheckoutResultState,
    sourceItems = this.checkoutBasketRows()
  ): ActivityContracts.EventCheckoutBasketItem[] {
    return sourceItems.map(item => ({
      ...item,
      status: statusOverride ?? item.status,
      resultState: resultStateOverride ?? item.resultState ?? 'pending',
      pricingSummaryRows: [...(item.pricingSummaryRows ?? [])]
    }));
  }

  // Basket edits replace the items array. Consult the same index until that snapshot changes.
  private basketIndexCache?: CheckoutBasketIndex;

  private basketIndex() {
    const source = this.checkoutBasket?.items;
    const readOnly = this.isReadOnlyCheckoutSummary();
    if (!this.basketIndexCache || this.basketIndexCache.source !== source || this.basketIndexCache.readOnly !== readOnly) {
      this.basketIndexCache = this.indexBasket(source, readOnly);
    }
    return this.basketIndexCache;
  }

  private indexBasket(
    source: readonly ActivityContracts.EventCheckoutBasketItem[] | undefined,
    readOnly: boolean
  ): CheckoutBasketIndex {
    const items: ActivityContracts.EventCheckoutBasketItem[] = [];
    const index: CheckoutBasketIndex = {
      source, readOnly, items, visible: readOnly ? [] : items, byId: new Map(), statuses: new Set(), slotSourceId: null,
      selectedDateKey: null, expiresAtIso: null, hasId: false, hasPayableItem: false
    };
    source?.forEach(item => {
      if (item.resultState === 'deleted' || (!readOnly && item.resultState === 'succeeded')) return;
      index.hasPayableItem ||= Number(item.amount) > 0;
      index.slotSourceId ||= item.slotSourceId?.trim() || null;
      index.selectedDateKey ||= item.selectedDateKey?.trim() || null;
      if (readOnly) {
        index.visible.push(item);
        if (item.resultState === 'succeeded') return;
      }
      items.push(item);
      if (!index.byId.has(item.id)) index.byId.set(item.id, item);
      index.statuses.add(item.status);
      index.hasId ||= Boolean(item.id?.trim());
      index.expiresAtIso ||= item.expiresAtIso?.trim() || null;
    });
    return index;
  }

  private checkoutBasketSignature(): string {
    const fallbackCurrency = this.dialog()?.record.pricing?.currency?.trim() || 'USD';
    const items = this.checkoutBasketRows();
    const index = this.basketIndex();
    if (index.signature?.fallbackCurrency === fallbackCurrency) return index.signature.value;

    let totalAmount = 0;
    let currency = '';
    const itemParts = items
      .map(item => {
        const explicitCurrency = item.currency?.trim();
        currency ||= explicitCurrency || '';
        totalAmount += this.basketItemAmount(item);
        const itemCurrency = explicitCurrency || fallbackCurrency;
        const pricingRows = (item.pricingSummaryRows ?? [])
          .map(row => [
            `${row.key ?? ''}`.trim(),
            `${row.label ?? ''}`.trim(),
            `${row.detail ?? ''}`.trim(),
            Number.isFinite(row.amount) ? `${Math.round(Number(row.amount) * 100) / 100}` : '',
            `${row.currency ?? itemCurrency}`.trim(),
            Number.isFinite(row.multiplier) ? `${Math.max(1, Math.trunc(Number(row.multiplier)))}` : ''
          ].join('~'))
          .sort(AppUtils.compareCodeUnits)
          .join(',');
        return [
          `${item.id ?? ''}`.trim(),
          `${item.kind ?? ''}`.trim(),
          `${item.sourceId ?? ''}`.trim(),
          `${item.slotSourceId ?? ''}`.trim(),
          `${item.slotTemplateId ?? ''}`.trim(),
          `${item.selectedDateKey ?? ''}`.trim(),
          `${item.subEventId ?? ''}`.trim(),
          `${item.resourceType ?? ''}`.trim(),
          `${item.label ?? ''}`.trim(),
          `${item.detail ?? ''}`.trim(),
          `${Math.round((Number(item.amount) || 0) * 100) / 100}`,
          itemCurrency,
          `${Math.max(1, Math.trunc(Number(item.quantity) || 1))}`,
          pricingRows
        ].join('|');
      })
      .sort(AppUtils.compareCodeUnits);
    const value = JSON.stringify({ itemParts, totalAmount: Math.round(totalAmount * 100) / 100, currency: currency || fallbackCurrency });
    index.signature = { fallbackCurrency, value };
    return value;
  }

  private checkoutSelectionSignature(pendingReasonOverride?: AppConstants.ActivityPendingReason): CheckoutSelectionSignature {
    const basket = this.checkoutBasketSignature();
    const optionalIds = [...this.selectedOptionalSubEventIds].map(item => item.trim()).filter(Boolean).sort(AppUtils.compareCodeUnits);
    const policyIds = [...this.acceptedPolicyIds].map(item => item.trim()).filter(Boolean).sort(AppUtils.compareCodeUnits);
    const selection = JSON.stringify({
      pendingReason: pendingReasonOverride === undefined ? this.checkoutActionPendingReason() : pendingReasonOverride,
      slotSourceId: this.selectedSlotSourceId?.trim() || null,
      selectedDateKey: this.selectedSlotDateValue ? this.slotDateKeyFromDate(this.selectedSlotDateValue) : null,
      optionalIds,
      policyIds,
      promoCodes: this.appliedPromoCodes
    });
    return { basket, selection };
  }

  private checkoutBasketSnapshot(): ActivityContracts.EventCheckoutBasket | null {
    if (this.basketIndex().visible.length) {
      return this.checkoutBasket;
    }
    if (this.shouldSuppressImplicitWaitlistBasket()) {
      return null;
    }
    if (this.requiresSlotSelection()) {
      return null;
    }
    const basket = this.buildRuntimeBasketFromCurrentSelection();
    this.checkoutBasket = basket;
    return basket;
  }

  private isInactiveCheckoutResultState(resultState: ActivityContracts.EventCheckoutResultState | string | null | undefined): boolean {
    return resultState === 'deleted' || resultState === 'succeeded';
  }

  private checkoutDeadlineMs(record: ActivityEventRecord, slot: ContractTypes.EventSlotOccurrenceDTO | null): number | null {
    const start = Date.parse(slot?.startAtIso ?? record.startAtIso);
    if (!(start > 0)) return null;
    const lead = record.pricing?.enabled && record.paymentDeadlineEnabled !== false
      ? Math.max(0, Math.trunc(record.paymentDeadlineHours ?? 4)) : 0;
    const expiry = start - lead * 3_600_000;
    return Math.abs(expiry) <= 8.64e15 ? expiry : null;
  }

  private buildBasketItemsFromCurrentSelection(): ActivityContracts.EventCheckoutBasketItem[] {
    const dialog = this.dialog();
    if (!dialog || dialog.loading) {
      return [];
    }
    const slot = this.selectedSlot();
    if (this.requiresSlotSelection() && !slot) {
      return [];
    }
    const slotId = slot?.slotTemplateId ?? null;
    const selectedDateKey = slot?.startAtIso ? this.slotDateKeyFromIso(slot.startAtIso) : this.selectedSlotDateKey() || null;
    const nowIso = new Date().toISOString();
    const deadline = this.checkoutDeadlineMs(dialog.record, slot);
    if (deadline === null) return [];
    const expiresAtIso = new Date(deadline).toISOString();
    const eventPricing = this.resolvePricing(
      dialog.record.pricing,
      dialog.record,
      slotId,
      slot,
      this.appliedPromoCodes,
      true
    );
    const selectedOptionalSubEvents = this.selectedOptions()
      .map(subEvent => ({
        subEvent,
        pricing: this.resolvePricing(subEvent.pricing, dialog.record, null, slot)
      }));
    const totalAmount = Math.round((
      eventPricing.amount
      + selectedOptionalSubEvents.reduce((sum, item) => sum + item.pricing.amount, 0)
    ) * 100) / 100;
    const state = this.currentCheckoutState(totalAmount);
    const items: ActivityContracts.EventCheckoutBasketItem[] = [
      {
        id: `event:${dialog.record.id}:${slot?.id ?? 'main'}`,
        kind: 'event',
        sourceId: dialog.record.id,
        slotSourceId: slot?.id ?? null,
        slotTemplateId: slot?.slotTemplateId ?? null,
        selectedDateKey,
        subEventId: null,
        resourceType: null,
        label: dialog.record.title,
        detail: slot?.timeframe || dialog.record.timeframe || 'Main event',
        amount: eventPricing.amount,
        currency: eventPricing.currency,
        quantity: 1,
        status: state,
        resultState: 'pending',
        pricingSummaryRows: eventPricing.rows,
        checkoutSessionId: this.checkoutSessionId,
        createdAtIso: nowIso,
        updatedAtIso: nowIso,
        expiresAtIso
      }
    ];

    for (const { subEvent, pricing } of selectedOptionalSubEvents) {
      items.push({
        id: `subevent:${subEvent.id}:${slot?.id ?? 'main'}`,
        kind: 'sub_event',
        sourceId: dialog.record.id,
        slotSourceId: slot?.id ?? null,
        slotTemplateId: slot?.slotTemplateId ?? null,
        selectedDateKey,
        subEventId: subEvent.id,
        resourceType: null,
        label: subEvent.name,
        detail: subEvent.description || 'Optional sub event',
        amount: pricing.amount,
        currency: pricing.currency,
        quantity: 1,
        status: state,
        resultState: 'pending',
        pricingSummaryRows: pricing.rows,
        checkoutSessionId: this.checkoutSessionId,
        createdAtIso: nowIso,
        updatedAtIso: nowIso,
        expiresAtIso
      });
    }
    return items;
  }

  private checkoutBasketPresentationItems(): EventEditorBasketPresentationItem[] {
    const groups = new Map<string, {
      slot: ActivityContracts.EventCheckoutBasketItem | null;
      optionals: ActivityContracts.EventCheckoutBasketItem[];
    }>();
    const standalone: ActivityContracts.EventCheckoutBasketItem[] = [];
    this.checkoutBasketRows().forEach(item => {
      const key = this.checkoutBasketPresentationGroupKey(item);
      if (!key || item.kind === 'resource') {
        standalone.push(item);
        return;
      }
      let group = groups.get(key);
      if (!group) {
        group = { slot: null, optionals: [] };
        groups.set(key, group);
      }
      if (item.kind === 'event') group.slot = item;
      else group.optionals.push(item);
    });

    // Map keeps first occurrence order, including add-ons received before their slot.
    const rows: EventEditorBasketPresentationItem[] = [];
    groups.forEach(({ slot, optionals }) => {
      if (slot) rows.push(this.checkoutBasketPresentationItem(slot, optionals));
      else optionals.forEach(item => rows.push(this.checkoutBasketPresentationItem(item)));
    });
    standalone.forEach(item => rows.push(this.checkoutBasketPresentationItem(item)));
    return rows;
  }

  private checkoutBasketPresentationItem(
    item: ActivityContracts.EventCheckoutBasketItem,
    optionals: readonly ActivityContracts.EventCheckoutBasketItem[] = []
  ): EventEditorBasketPresentationItem {
    const labels: string[] = [];
    const pricingSummaryRows = [...(item.pricingSummaryRows ?? [])];
    let amount = this.basketItemAmount(item);
    let currency = item.currency;
    optionals.forEach(optional => {
      const label = optional.label.trim();
      if (label) labels.push(label);
      amount += this.basketItemAmount(optional);
      currency ||= optional.currency;
      pricingSummaryRows.push(...(optional.pricingSummaryRows ?? []));
    });
    return {
      id: item.id,
      title: item.label,
      meta: item.detail,
      detail: labels.length ? `Optional: ${labels.join(', ')}` : null,
      amount: Math.round(amount * 100) / 100,
      currency: currency || this.currency(),
      quantity: 1,
      status: item.status,
      pricingSummaryRows
    };
  }

  private basketItemAmount(item: ActivityContracts.EventCheckoutBasketItem): number {
    return (Number(item.amount) || 0) * Math.max(1, Math.trunc(Number(item.quantity) || 1));
  }

  private checkoutBasketPresentationGroupKey(item: ActivityContracts.EventCheckoutBasketItem): string {
    const slotSourceId = `${item.slotSourceId ?? ''}`.trim();
    if (slotSourceId) {
      return slotSourceId;
    }
    const id = `${item.id ?? ''}`.trim();
    if (item.kind === 'event' && id.startsWith('event:')) {
      return id.split(':').slice(2).join(':') || 'main';
    }
    if (item.kind === 'sub_event' && id.startsWith('subevent:')) {
      return id.split(':').slice(2).join(':') || 'main';
    }
    return '';
  }

  private checkoutBasketSurfaceTone(): EventEditorCheckoutSurfaceTone {
    if (this.checkoutDraftBasketChanged()) {
      return 'changed';
    }
    const pendingReason = this.checkoutDecisionPendingReason();
    if (pendingReason === 'waitlist') {
      return 'waiting';
    }
    if (pendingReason === 'approval') {
      return 'approval';
    }
    if (this.paymentStep || this.checkoutSessionId || this.basketIndex().statuses.has('pay')) {
      return 'payment';
    }
    return this.totalAmount() > 0 ? 'ready' : 'neutral';
  }

  private checkoutPaymentSurfaceTone(): EventEditorCheckoutSurfaceTone {
    const pendingReason = this.checkoutDecisionPendingReason();
    if (pendingReason === 'waitlist') {
      return 'waiting';
    }
    if (pendingReason === 'approval') {
      return 'approval';
    }
    return this.paymentStep || this.checkoutSessionId ? 'payment' : 'ready';
  }

  private checkoutBasketPricingSummaryRows(snapshot = this.checkoutBasketSnapshot()): ActivityContracts.EventCheckoutPricingSummaryRow[] {
    return (snapshot?.pricingSummaryRows ?? []).map(row => ({ ...row }));
  }

  private showCheckoutPricingPanel(): boolean {
    const dialog = this.dialog();
    if (!dialog) {
      return false;
    }
    return this.eventPricing()?.enabled === true || this.checkoutBasketHasPayableItems();
  }

  private showCheckoutBasketPanel(dialog: EventCheckoutDialogState, itemCount: number): boolean {
    if (this.isReadOnlyCheckoutSummary()) {
      return itemCount > 0;
    }
    return dialog.record.slotsEnabled === true
      || this.availableSlots().length > 0
      || this.optionalSubEvents().length > 0;
  }

  private checkoutBasketHasPayableItems(): boolean {
    const basket = this.checkoutBasketSnapshot();
    return Number(basket?.totalAmount) > 0 || this.basketIndex().hasPayableItem
      || basket?.pricingSummaryRows?.some(row => Number(row.amount) > 0) === true;
  }

  private checkoutBasketAddDisabled(): boolean {
    return this.busy
      || this.checkoutReviewBodyLoading()
      || this.pricingContextFailed();
  }

  private async addCheckoutBasketSlot(event?: Event): Promise<void> {
    event?.preventDefault();
    event?.stopPropagation();
    if (this.checkoutBasketAddDisabled()) {
      return;
    }
    const dialog = this.dialog();
    if (!dialog) {
      return;
    }
    const basketChangeContext = this.checkoutBasketChangeContext();
    await this.eventCheckoutSlotPickerStore.ensureSlotPickerPopupLoaded();
    if (this.dialog()?.id !== dialog.id) return;
    this.eventCheckoutSlotPickerStore.open({
      userId: dialog.userId,
      record: dialog.record,
      checkoutBasket: this.checkoutBasketSnapshot(),
      checkoutSessionId: this.checkoutSessionId,
      selectedDateKey: this.checkoutSlotPickerSelectedDateKey(),
      onSave: (basket, items) => {
        if (this.dialog()?.id === dialog.id) this.applyCheckoutSlotPickerSave(basket, items, basketChangeContext);
      }
    });
  }

  private checkoutBasketChangeContext(): BasketChange | null {
    const pendingReason = this.checkoutActionPendingReason();
    if (pendingReason) {
      return {
        checkoutState: pendingReason === 'waitlist' ? 'waiting' : 'approval-pending',
        pendingReason
      };
    }
    const draft = this.currentCheckoutDraft();
    if (draft?.pendingReason === 'waitlist' || draft?.checkoutState === 'waiting') {
      return {
        checkoutState: 'waiting',
        pendingReason: 'waitlist'
      };
    }
    if (draft?.pendingReason === 'approval' || draft?.checkoutState === 'approval-pending') {
      return {
        checkoutState: 'approval-pending',
        pendingReason: 'approval'
      };
    }
    const basketState = this.checkoutBasket?.status ?? null;
    if (basketState === 'waiting') {
      return {
        checkoutState: 'waiting',
        pendingReason: 'waitlist'
      };
    }
    if (basketState === 'approval-pending') {
      return {
        checkoutState: 'approval-pending',
        pendingReason: 'approval'
      };
    }
    if (
      this.paymentStep
      || this.checkoutPaymentReviewStarted()
      || Boolean(this.checkoutSessionId)
      || this.dialog()?.approvalGranted === true
      || this.checkoutRecordAcceptedByCurrentUser()
      || draft?.checkoutState === 'confirmed'
      || draft?.checkoutState === 'pay'
      || basketState === 'confirmed'
      || basketState === 'pay'
    ) {
      return {
        checkoutState: 'confirmed',
        pendingReason: null
      };
    }
    return null;
  }

  private readonly checkoutRecordAcceptedByCurrentUser = computed(() => {
    const dialog = this.dialog();
    const userId = dialog?.userId.trim() ?? '';
    if (!userId) {
      return false;
    }
    return (dialog?.record.acceptedMemberUserIds ?? [])
      .some(memberUserId => memberUserId.trim() === userId);
  });

  private checkoutSlotPickerSelectedDateKey(): string | null {
    const activeItems = this.basketIndex().items;
    const activeDateKey = this.checkoutBasket?.selectedDateKey?.slice(0, 10)
      ?? this.basketIndex().selectedDateKey?.slice(0, 10)
      ?? null;
    if (activeItems.length > 0 && activeDateKey) {
      return activeDateKey;
    }
    const selectedDateKey = this.selectedSlotDateValue
      ? this.slotDateKeyFromDate(this.selectedSlotDateValue)
      : null;
    if (selectedDateKey && this.slotsByDay.has(selectedDateKey)) {
      return selectedDateKey;
    }
    return this.slotsByDay.keys().next().value ?? null;
  }

  private applyCheckoutSlotPickerSave(
    basket: ActivityContracts.EventCheckoutBasket | null,
    items: readonly ActivityContracts.EventCheckoutBasketItem[],
    basketChangeContext: BasketChange | null = null
  ): void {
    this.paymentStep = false;
    this.checkoutSessionId = null;
    this.checkoutBasket = basket ?? this.buildRuntimeBasketFromItems(items);
    this.appliedPromoCodes = this.validAppliedPromoCodes(
      this.checkoutBasket?.appliedPromoCodes ?? this.appliedPromoCodes
    );
    const activeItems = this.basketIndex().items;
    this.selectedSlotSourceId = this.checkoutBasket?.slotSourceId
      ?? this.basketIndex().slotSourceId;
    const selectedDateKey = this.checkoutBasket?.selectedDateKey
      ?? this.basketIndex().selectedDateKey;
    this.selectedSlotDateValue = selectedDateKey
      ? this.slotDateValueFromKey(selectedDateKey) ?? this.selectedSlotDateValue
      : null;
    this.selectedOptionalSubEventIds = this.optionalSelection(activeItems);
    this.checkoutBasket = this.repriceCheckoutBasketItems(activeItems) ?? this.checkoutBasket;
    this.errorMessage = '';
    const dialog = this.dialog();
    if (dialog) {
      void this.persistCheckoutDraft(
        false,
        basketChangeContext?.pendingReason ?? null,
        basketChangeContext?.checkoutState ?? 'draft',
        basketChangeContext !== null
      ).catch(error => {
        this.setCheckoutErrorMessage(dialog, error, 'Unable to update checkout pricing.');
      });
      this.openCheckoutReviewEditorShell(dialog);
    }
  }

  private onCheckoutBasketItemMenuSelect(
    item: { id: string },
    event: AppMenuItemSelectEvent<string>
  ): void {
    event.sourceEvent.preventDefault();
    event.sourceEvent.stopPropagation();
    if (event.id === 'remove') {
      this.requestRemoveCheckoutBasketItem(item.id);
    }
  }

  private requestRemoveCheckoutBasketItem(itemId: string): void {
    const normalizedItemId = itemId.trim();
    if (!normalizedItemId) {
      return;
    }
    const dialog = this.dialog();
    const basket = this.checkoutBasket;
    const item = this.basketIndex().byId.get(normalizedItemId);
    if (!dialog || !item) {
      return;
    }
    this.confirmationDialogStore.open({
      title: this.checkoutRemoveItemTitle(item.status),
      message: item.label,
      warningMessage: this.checkoutRemoveItemWarning(item.status),
      cancelLabel: 'cancel',
      confirmLabel: this.checkoutRemoveItemLabel(item.status),
      busyConfirmLabel: `${this.checkoutRemoveItemLabel(item.status)}...`,
      confirmTone: 'danger',
      confirmPalette: this.checkoutRemoveItemPalette(item.status),
      failureMessage: 'checkout.basket.item.remove.error',
      onConfirm: async () => {
        if (this.dialog()?.id === dialog.id && this.checkoutBasket === basket) {
          await this.removeCheckoutBasketItem(normalizedItemId);
        }
      }
    });
  }

  private checkoutRemoveItemTitle(status: string | null | undefined): string {
    if (status === 'waiting') {
      return this.i18n.translate('confirmation.leave.waitlist');
    }
    if (status === 'approval-pending' || status === 'approved') {
      return this.i18n.translate('confirmation.cancel.request');
    }
    if (status === 'pay') {
      return this.i18n.translate('confirmation.cancel.payment.item');
    }
    return this.i18n.translate('confirmation.remove.checkout.item');
  }

  private checkoutRemoveItemWarning(status: string | null | undefined): string {
    if (status === 'waiting') {
      return 'The waitlist item will be removed from the basket.';
    }
    if (status === 'approval-pending' || status === 'approved') {
      return 'The pending request item will be removed from the basket.';
    }
    if (status === 'pay') {
      return 'The payment item will be removed from the basket.';
    }
    return 'The item will be removed from the basket and from the runtime price summary.';
  }

  private checkoutRemoveItemLabel(status: string | null | undefined): string {
    if (status === 'waiting') {
      return 'Leave waitlist';
    }
    if (status === 'approval-pending' || status === 'approved') {
      return 'Cancel request';
    }
    if (status === 'pay') {
      return 'Cancel payment';
    }
    return 'remove';
  }

  private checkoutRemoveItemPalette(status: string | null | undefined): AppMenuPalette {
    if (status === 'waiting') {
      return 'amber';
    }
    if (status === 'approval-pending' || status === 'approved') {
      return 'orange';
    }
    return 'danger';
  }

  private itemTemplateId(item: ActivityContracts.EventCheckoutBasketItem): string | null | undefined {
    return item.slotTemplateId ?? (item.slotSourceId ? this.availableSlotsById.get(item.slotSourceId)?.slotTemplateId : this.selectedSlot()?.slotTemplateId);
  }

  private optionalSelection(items: readonly ActivityContracts.EventCheckoutBasketItem[]): Set<string> {
    const catalog = this.optionalCatalog();
    const selected = new Set<string>();
    for (const item of items) {
      const id = item.subEventId?.trim();
      if (id && catalog(this.itemTemplateId(item)).byId.has(id)) selected.add(id);
    }
    return selected;
  }

  private async removeCheckoutBasketItem(itemId: string): Promise<void> {
    const normalizedItemId = itemId.trim();
    const dialog = this.dialog();
    if (!dialog || !normalizedItemId) {
      return;
    }
    const previous = this.checkoutBasket;
    const index = this.basketIndex();
    const removed = index.byId.get(normalizedItemId);
    if (!removed) return;
    const previousSelectedDateKey = previous?.selectedDateKey ?? index.selectedDateKey;
    const previousExpiresAtIso = previous?.expiresAtIso ?? index.expiresAtIso;
    const group = this.checkoutBasketPresentationGroupKey(removed);
    const remainingItems = index.items.filter(item => item.id !== normalizedItemId
      && (!group || this.checkoutBasketPresentationGroupKey(item) !== group));
    const basketChangeContext = this.checkoutBasketChangeContext();
    const basket = this.buildRuntimeBasketFromItems(remainingItems);
    const optionalIds = this.optionalSelection(remainingItems);
    const savedBasket = await this.eventsService.saveCheckoutBasket(this.buildCheckoutRequest({
      checkoutState: 'draft',
      pendingReason: null,
      replacement: { basket, optionalIds }
    }));
    if (this.dialog()?.id !== dialog.id || this.checkoutBasket !== previous) return;
    if (!index.statuses.has('pay')) {
      this.paymentStep = false;
      this.checkoutSessionId = null;
    }
    this.checkoutBasket = savedBasket ?? basket;
    this.selectedSlotSourceId = basket?.slotSourceId ?? null;
    if (basket?.selectedDateKey) this.selectedSlotDateValue = this.slotDateValueFromKey(basket.selectedDateKey);
    this.selectedOptionalSubEventIds = optionalIds;
    if (remainingItems.length === 0) {
      this.checkoutBasket = null;
      this.saveEmptyCheckoutDraft(dialog, previousSelectedDateKey, previousExpiresAtIso, basketChangeContext);
    } else {
      await this.persistCheckoutDraft(false, basketChangeContext?.pendingReason ?? null,
        basketChangeContext?.checkoutState ?? 'draft', basketChangeContext !== null, { itemState: 'draft' });
      if (this.dialog()?.id !== dialog.id) return;
    }
    this.openCheckoutReviewEditorShell(dialog);
  }

  private saveEmptyCheckoutDraft(
    dialog: EventCheckoutDialogState,
    selectedDateKey: string | null,
    expiresAtIso: string | null,
    change: BasketChange | null
  ): void {
    this.checkoutDraftStore.save({
      userId: dialog.userId,
      sourceId: dialog.record.id,
      eventTitle: dialog.record.title,
      eventTimeframe: dialog.record.timeframe,
      slotSourceId: null,
      selectedDateKey,
      optionalSubEventIds: [],
      acceptedPolicyIds: [...this.acceptedPolicyIds],
      appliedPromoCodes: [],
      basketItems: [],
      pricingSummaryRows: [],
      checkoutState: change?.checkoutState ?? 'draft',
      lineItems: [],
      totalAmount: 0,
      currency: dialog.record.pricing?.currency?.trim() || 'USD',
      checkoutSessionId: null,
      expiresAtIso,
      pendingReason: change?.pendingReason ?? null,
      basketChanged: change !== null,
      updatedAtMs: Date.now()
    });
  }

  private buildRuntimeBasketFromCurrentSelection(): ActivityContracts.EventCheckoutBasket | null {
    if (!this.dialog())
      return null;
    return this.buildRuntimeBasketFromItems(this.buildBasketItemsFromCurrentSelection());
  }

  private buildRuntimeBasketFromItems(
    items: readonly ActivityContracts.EventCheckoutBasketItem[]
  ): ActivityContracts.EventCheckoutBasket | null {
    const dialog = this.dialog();
    if (!dialog || items.length === 0) {
      return null;
    }
    const summary = PricingBuilder.checkoutSummary(items, dialog.record.pricing?.currency, '::');
    const state = this.currentCheckoutState(summary.totalAmount);
    return {
      userId: dialog.userId,
      sourceId: dialog.record.id,
      status: state,
      items: items.map(item => ({ ...item, status: state })),
      ...summary,
      slotSourceId: items[0]?.slotSourceId ?? null,
      selectedDateKey: items[0]?.selectedDateKey ?? null,
      checkoutSessionId: this.checkoutSessionId,
      appliedPromoCodes: [...this.appliedPromoCodes]
    };
  }

  protected totalAmount(): number {
    return this.checkoutBasketSnapshot()?.totalAmount
      ?? Math.round(this.lineItems().reduce((sum, item) => sum + (Number(item.amount) || 0), 0) * 100) / 100;
  }

  private readonly cancellationPolicy = computed(() =>
    PricingBuilder.normalizeCancellationPolicy(this.dialog()?.record.pricing?.cancellationPolicy)
  );

  protected showCancellationPolicyCard(): boolean {
    const policy = this.cancellationPolicy();
    return this.totalAmount() > 0 && policy.enabled && policy.rules.length > 0;
  }

  protected cancellationPreview(): CancellationPreview | null {
    const dialog = this.dialog();
    if (!dialog || !this.showCancellationPolicyCard()) return null;
    const startAtIso = this.selectedSlot()?.startAtIso ?? dialog.record.startAtIso;
    if (!startAtIso) {
      return null;
    }
    const { rule: applicableRule, amount: refundAmount } = cancellationRefund(
      this.cancellationRules(), startAtIso, this.totalAmount()
    );
    if (!applicableRule) {
      return {
        refundAmount: 0,
        refundLabel: 'no.refund.right.now',
        note: 'The selected booking is already inside the last reimbursement window.'
      };
    }

    return {
      refundAmount,
      refundLabel: refundAmount > 0
        ? `${PricingBuilder.formatMoney(refundAmount, this.currency())} refundable right now`
        : 'no.refund.right.now',
      note: this.describeCancellationRule(applicableRule)
    };
  }

  protected cancellationRules(): ContractTypes.PricingCancellationRule[] {
    return this.cancellationPolicy().rules;
  }

  protected cancellationRuleWindowLabel(rule: ContractTypes.PricingCancellationRule): string {
    const value = Math.max(0, Number(rule.offsetValue) || 0);
    const unit = rule.offsetUnit === 'hours'
      ? (value === 1 ? 'hour' : 'hours')
      : rule.offsetUnit === 'weeks'
        ? (value === 1 ? 'week' : 'weeks')
        : rule.offsetUnit === 'months'
          ? (value === 1 ? 'month' : 'months')
          : (value === 1 ? 'day' : 'days');
    return `${value} ${unit} before start`;
  }

  protected cancellationRuleRefundLabel(rule: ContractTypes.PricingCancellationRule): string {
    if (rule.refundKind === 'full') {
      return this.i18n.translate('full.refund');
    }
    if (rule.refundKind === 'none') {
      return this.i18n.translate('no.refund');
    }
    if (rule.refundKind === 'fixed_amount') {
      return PricingBuilder.formatMoney(Number(rule.refundValue) || 0, this.currency());
    }
    return `${Math.max(0, Number(rule.refundValue) || 0)}% refund`;
  }

  protected currency(): string {
    const basket = this.checkoutBasketSnapshot();
    // With no basket the first quote is always the main event.
    return (basket ? basket.currency : this.lineItems()[0]?.currency)
      ?? this.dialog()?.record.pricing?.currency
      ?? 'USD';
  }

  protected busyLabel(state = this.checkoutFooterDecisionState()): string {
    if (!state.dialog) return 'working';
    if (state.updateStepActive) return 'updating';
    if (this.paymentStep) {
      return this.cashOnly() ? 'event.editor.payment.cash.confirming' : 'event.checkout.paying';
    }
    if (state.paymentReviewStarted || state.pendingReason) {
      return state.selectionChanged ? 'updating' : 'continuing';
    }
    if (this.shouldAwaitApprovalBeforePayment() || this.isWaitingListSelection()) {
      return state.dialog.busyConfirmLabel;
    }
    return state.totalAmount > 0 ? 'Join...' : state.dialog.busyConfirmLabel;
  }

  private checkoutActionsDisabled(): boolean {
    return this.isReadOnlyCheckoutSummary()
      || this.busy
      || this.dialog()?.loading === true
      || this.checkoutReviewBodyLoading()
      || this.pricingContextFailed();
  }

  private checkoutActionProgressState(actionId: string): 'loading' | null {
    return this.checkoutBusyActionId === actionId ? 'loading' : null;
  }

  protected checkoutFooterMenuItems(): readonly AppMenuItem<string>[] {
    const footerState = this.checkoutFooterDecisionState();
    const actionsDisabled = this.checkoutActionsDisabled();
    const items: AppMenuItem<string>[] = [];
    if (this.paymentStep) {
      items.push({
        id: 'checkout-secondary',
        label: 'Vissza',
        layout: 'action',
        palette: 'neutral',
        disabled: actionsDisabled,
        ariaLabel: 'Vissza'
      });
    }
    if (this.showCheckoutLifecycleCancel()) {
      const cancelLabel = this.checkoutLifecycleCancelLabel();
      items.push({
        id: 'checkout-cancel-lifecycle',
        label: cancelLabel,
        layout: 'action',
        palette: 'danger',
        disabled: actionsDisabled,
        ariaLabel: cancelLabel,
        progress: {
          state: this.checkoutActionProgressState('checkout-cancel-lifecycle'),
          shape: 'button'
        }
      });
    }
    const confirmBusy = this.checkoutBusyActionId === 'checkout-confirm';
    const confirmLabel = confirmBusy
      ? this.checkoutBusyLabel(footerState)
      : this.continueLabel(footerState);
    items.push(
      {
        id: 'checkout-confirm',
        label: confirmLabel,
        layout: 'action',
        palette: this.checkoutConfirmPalette(footerState),
        disabled: !this.canContinue(footerState) || actionsDisabled,
        ariaLabel: confirmLabel,
        progress: {
          state: confirmBusy ? 'loading' : (!this.busy && this.errorMessage ? 'error' : null),
          shape: 'button'
        }
      }
    );
    return items;
  }

  private checkoutFooterDecisionState(): CheckoutFooterDecisionState {
    const dialog = this.dialog();
    const targetUnavailable = this.checkoutTargetUnavailable();
    const updateStepActive = this.checkoutUpdateStepActive();
    const totalAmount = dialog ? this.totalAmount() : 0;
    const paymentReviewStateActive = dialog ? this.checkoutPaymentReviewStateActive() : false;
    const pendingReason = !dialog || dialog.approvalGranted || this.paymentStep || paymentReviewStateActive
      ? null
      : this.checkoutDecisionPendingReason() ?? this.checkoutBaselinePendingReason;
    const paymentReviewStarted = !updateStepActive
      && !this.paymentStep
      && totalAmount > 0
      && paymentReviewStateActive;
    let selectionChanged = updateStepActive;
    if (!updateStepActive && (paymentReviewStarted || pendingReason)) {
      const current = this.checkoutSelectionSignature(pendingReason);
      selectionChanged = current.selection !== this.checkoutBaselineSignature?.selection
        || current.basket !== this.checkoutBaselineSignature.basket;
    }
    return {
      dialog,
      targetUnavailable,
      updateStepActive,
      paymentReviewStarted,
      pendingReason,
      selectionChanged,
      totalAmount
    };
  }

  protected continueLabel(state = this.checkoutFooterDecisionState()): string {
    if (!state.dialog) {
      return 'continue';
    }
    if (state.targetUnavailable) {
      return 'status.unavailable';
    }
    if (state.updateStepActive) {
      return 'update';
    }
    if (this.paymentStep) {
      return this.cashOnly()
        ? 'event.editor.payment.cash.confirm'
        : 'payment';
    }
    if (state.paymentReviewStarted) {
      return state.selectionChanged ? 'update' : 'continue';
    }
    if (state.pendingReason) {
      if (state.selectionChanged) {
        return 'update';
      }
      return state.pendingReason === 'waitlist' ? 'waiting.list' : 'event.editor.checkout.waiting.approval';
    }
    return 'join.resource';
  }

  private checkoutBusyLabel(state: CheckoutFooterDecisionState): string {
    const label = this.busyLabel(state);
    return !state.dialog || state.updateStepActive || state.pendingReason ? this.i18n.translate(label) : label;
  }

  private checkoutConfirmPalette(footerState: CheckoutFooterDecisionState): AppMenuPalette {
    if (footerState.targetUnavailable) {
      return 'neutral';
    }
    if (footerState.updateStepActive) {
      return 'orange';
    }
    if (footerState.paymentReviewStarted) {
      return footerState.selectionChanged ? 'orange' : 'success';
    }
    if (footerState.pendingReason) {
      if (footerState.selectionChanged) {
        return 'orange';
      }
      return footerState.pendingReason === 'waitlist' ? 'amber' : 'orange';
    }
    return 'blue';
  }

  private showCheckoutLifecycleCancel(): boolean {
    if (this.basketIndex().statuses.has('pay')) {
      return false;
    }
    return Boolean(this.checkoutSessionId)
      || this.checkoutDecisionPending()
      || this.checkoutLifecycleHasStarted()
      || this.checkoutDraftHasStarted();
  }

  private checkoutLifecycleHasStarted(): boolean {
    const lifecycleStates: ActivityContracts.EventCheckoutState[] = [
      'confirmed',
      'approval-pending',
      'approved',
      'waiting'
    ];
    return Boolean(this.checkoutBasket?.status && lifecycleStates.includes(this.checkoutBasket.status))
      || lifecycleStates.some(status => this.basketIndex().statuses.has(status));
  }

  private checkoutDraftHasStarted(): boolean {
    return this.currentCheckoutDraft() !== null;
  }

  private checkoutPaymentReviewStarted(): boolean {
    return !this.checkoutUpdateStepActive() && !this.paymentStep
      && this.totalAmount() > 0 && this.checkoutPaymentReviewStateActive();
  }

  private checkoutPaymentReviewStateActive(): boolean {
    const draft = this.currentCheckoutDraft();
    const checkoutStates: ActivityContracts.EventCheckoutState[] = ['confirmed', 'approved', 'pay'];
    return Boolean(draft?.checkoutState && checkoutStates.includes(draft.checkoutState))
      || Boolean(this.checkoutBasket?.status && checkoutStates.includes(this.checkoutBasket.status))
      || checkoutStates.some(status => this.basketIndex().statuses.has(status))
      || Boolean(this.checkoutSessionId);
  }

  private isDraftOnlyCheckout(): boolean {
    return this.checkoutDraftHasStarted()
      && !this.checkoutDecisionPending()
      && !this.checkoutLifecycleHasStarted()
      && !this.paymentStep
      && !this.checkoutSessionId;
  }

  private checkoutLifecycleCancelLabel(): string {
    if (this.checkoutDecisionPendingReason() === 'approval') {
      return 'Cancel request';
    }
    if (this.checkoutDecisionPendingReason() === 'waitlist') {
      return 'Leave waitlist';
    }
    if (this.paymentStep || this.checkoutSessionId) {
      return 'Cancel payment';
    }
    return 'Cancel checkout';
  }

  private checkoutLifecycleCancelWarning(): string {
    return this.isDraftOnlyCheckout()
      ? 'The draft checkout basket will be cancelled and removed.'
      : 'The current checkout lifecycle will be closed and kept as a cancelled audit record.';
  }

  private requestCancelCheckoutLifecycle(event?: Event): void {
    event?.preventDefault();
    event?.stopPropagation();
    const dialog = this.dialog();
    if (!dialog || this.busy || !this.showCheckoutLifecycleCancel()) return;
    const label = this.checkoutLifecycleCancelLabel();
    this.confirmationDialogStore.open({
      title: `${label}?`,
      message: dialog.record.title,
      warningMessage: this.checkoutLifecycleCancelWarning(),
      cancelLabel: 'back',
      confirmLabel: label,
      busyConfirmLabel: 'Cancelling...',
      confirmTone: 'danger',
      confirmPalette: 'danger',
      failureMessage: 'checkout.cancel.error',
      onConfirm: async () => {
        if (!this.dialogStore.isCurrent(dialog.id) || this.busy) return;
        this.busy = true;
        this.checkoutBusyActionId = 'checkout-cancel-lifecycle';
        try {
          await this.cancelCheckoutLifecycle();
        } finally {
          if (this.dialogStore.isCurrent(dialog.id) || !this.dialog()) {
            this.busy = false;
            this.checkoutBusyActionId = null;
          }
        }
      }
    });
  }

  private async cancelCheckoutLifecycle(): Promise<void> {
    const dialog = this.dialog();
    if (!dialog || this.basketIndex().statuses.has('pay')) {
      return;
    }
    if (this.isDraftOnlyCheckout()) {
      await this.cancelDraftCheckout(dialog);
      return;
    }
    const memberDelta = this.checkoutCancelMemberDelta();
    const leaveResult = await this.eventsService.leaveEvent(dialog.userId, dialog.record.id, {
      slotSourceId: this.selectedSlotSourceId,
      removeMembershipOnly: true,
      checkoutState: 'cancelled',
      checkoutResultState: 'deleted',
      checkoutSessionId: this.checkoutSessionId
    });
    if (!this.dialogStore.isCurrent(dialog.id)) return;
    if (!leaveResult
        || (leaveResult.changed === false && leaveResult.reason !== 'already-applied')
        || leaveResult.membershipStatus === 'unchanged') {
      throw new Error('Unable to leave event.');
    }
    if (leaveResult.changed !== false) {
      this.signalCheckoutCounterDelta(leaveResult.counterDelta ?? null);
    }
    this.emitCheckoutMembershipSync(dialog.record.id, leaveResult, memberDelta, true);
    this.emitCheckoutMembershipSync(this.selectedSlotSourceId, leaveResult, memberDelta, true);
    this.activitiesStore.emitActivityEventRemoval(dialog.record.id);
    this.checkoutDraftStore.clear(dialog.userId, dialog.record.id);
    this.paymentStep = false;
    this.checkoutSessionId = null;
    this.checkoutBasket = null;
    this.closeCheckoutDialog();
  }

  private async cancelDraftCheckout(dialog: EventCheckoutDialogState): Promise<void> {
    await this.eventsService.saveCheckoutBasket(this.buildCheckoutRequest({
      checkoutState: 'cancelled',
      resultState: 'deleted',
      pendingReason: null
    }));
    if (!this.dialogStore.isCurrent(dialog.id)) return;
    this.checkoutDraftStore.clear(dialog.userId, dialog.record.id);
    this.paymentStep = false;
    this.checkoutSessionId = null;
    this.checkoutBasket = null;
    this.selectedSlotSourceId = null;
    this.selectedOptionalSubEventIds = new Set<string>();
    this.closeCheckoutDialog();
  }

  private resetCheckoutSubmissionForEdit(): void {
    const dialog = this.dialog();
    if (this.basketIndex().statuses.has('pay')) {
      return;
    }
    this.paymentStep = false;
    this.checkoutSessionId = null;
    if (dialog) {
      this.checkoutDraftStore.clear(dialog.userId, dialog.record.id);
    }
    this.clearBasketPaymentSession('draft', 'pending');
  }

  private clearBasketPaymentSession(
    status: ActivityContracts.EventCheckoutState,
    resultState?: ActivityContracts.EventCheckoutResultState
  ): void {
    if (!this.checkoutBasket) return;
    this.checkoutBasket = {
      ...this.checkoutBasket,
      status,
      checkoutSessionId: null,
      items: this.checkoutBasket.items.map(item => this.isInactiveCheckoutResultState(item.resultState)
        ? item
        : { ...item, status, resultState: resultState ?? item.resultState, checkoutSessionId: null })
    };
  }

  protected onCheckoutActionMenuSelect(event: AppMenuItemSelectEvent<string>): void {
    if (event.id === 'checkout-secondary') {
      if (this.paymentStep) {
        this.requestCheckoutBackToDetails(event.sourceEvent);
      } else {
        this.requestCheckoutClose(event.sourceEvent);
      }
      return;
    }
    if (event.id === 'checkout-cancel-lifecycle') {
      this.requestCancelCheckoutLifecycle(event.sourceEvent);
      return;
    }
    if (event.id === 'checkout-confirm') {
      this.requestCheckoutConfirm(event.sourceEvent);
    }
  }

  private requestCheckoutClose(event?: Event): void {
    event?.preventDefault();
    event?.stopPropagation();
    if (this.busy) {
      return;
    }
    this.closeCheckoutDialog();
  }

  private requestCheckoutBackToDetails(event?: Event): void {
    event?.preventDefault();
    event?.stopPropagation();
    if (this.busy || !this.paymentStep) {
      return;
    }
    this.backToDetails(event);
  }

  private requestCheckoutConfirm(event?: Event): void {
    event?.preventDefault();
    event?.stopPropagation();
    const state = this.checkoutFooterDecisionState();
    const dialog = state.dialog;
    if (!dialog || !this.canContinue(state)) return;
    if (state.paymentReviewStarted) {
      void this.continuePaymentReviewCheckout(state);
      return;
    }
    const label = this.continueLabel(state);
    this.confirmationDialogStore.open({
      title: this.paymentStep
        ? 'event.checkout.payment.confirm.title'
        : label === 'update' ? 'event.checkout.update.confirm.title' : 'event.checkout.join.confirm.title',
      message: dialog.record.title,
      warningMessage: this.checkoutConfirmWarningMessage(state),
      cancelLabel: 'back',
      confirmLabel: label,
      busyConfirmLabel: this.busyLabel(state),
      confirmTone: 'accent',
      confirmPalette: this.checkoutConfirmPalette(state),
      showClose: true,
      failureMessage: dialog.failureMessage,
      onConfirm: async () => {
        if (this.dialogStore.isCurrent(dialog.id)) await this.submit();
      }
    });
  }

  private async continuePaymentReviewCheckout(state = this.checkoutFooterDecisionState()): Promise<void> {
    const dialog = state.dialog;
    if (!dialog || this.busy || !state.paymentReviewStarted) {
      return;
    }
    if (!state.selectionChanged) {
      this.paymentStep = true;
      this.switchCheckoutReviewPhase();
      return;
    }
    this.busy = true;
    this.checkoutBusyActionId = 'checkout-confirm';
    this.errorMessage = '';
    this.paymentStep = true;
    this.switchCheckoutReviewPhase();
    try {
      this.checkoutSessionId = null;
      await dialog.onSubmit(this.buildSelection(true, 'confirmed', null));
      if (!this.dialogStore.isCurrent(dialog.id)) return;
      await this.persistCheckoutDraft(false, null, 'confirmed');
      if (this.dialogStore.isCurrent(dialog.id)) this.refreshCheckoutBaseline();
    } catch (error) {
      if (!this.dialogStore.isCurrent(dialog.id)) return;
      this.paymentStep = false;
      this.setCheckoutErrorMessage(dialog, error, dialog.failureMessage);
    } finally {
      if (this.dialogStore.isCurrent(dialog.id)) {
        this.busy = false;
        this.checkoutBusyActionId = null;
        this.switchCheckoutReviewPhase();
      }
    }
  }

  private checkoutConfirmWarningMessage(state: CheckoutFooterDecisionState): string {
    if (state.updateStepActive) {
      return 'The updated basket will be saved before continuing.';
    }
    if (state.pendingReason && state.selectionChanged) {
      return 'The updated basket will be sent to the organizer for review.';
    }
    if (this.isWaitingListSelection()) {
      return 'The basket will join the waitlist and stay visible until it is cancelled or promoted.';
    }
    if (this.shouldAwaitApprovalBeforePayment()) {
      return 'The basket will be submitted for approval and stay visible until it is cancelled or approved.';
    }
    if (!this.paymentStep && this.totalAmount() > 0) {
      return 'The basket will be confirmed before opening payment.';
    }
    if (this.paymentStep || this.checkoutSessionId) {
      if (this.cashOnly()) {
        return 'event.editor.payment.cash.confirm.warning';
      }
      return 'event.checkout.payment.confirm.message';
    }
    return 'The selected basket item will be joined.';
  }

  protected paymentDisabled(): boolean {
    return !this.cashOnly()
      && this.totalAmount() > 0
      && (!this.selectedPaymentMethodRef() || this.selectedPaymentMethodReconnectRequired());
  }

  protected canContinue(state?: CheckoutFooterDecisionState): boolean {
    if (this.isReadOnlyCheckoutSummary()) {
      return false;
    }
    if (this.busy || this.dialog()?.loading || this.checkoutReviewBodyLoading() || this.pricingContextFailed()) {
      return false;
    }
    const footerState = state ?? this.checkoutFooterDecisionState();
    if (!footerState.dialog) return false;
    if (footerState.pendingReason && !footerState.selectionChanged) {
      return false;
    }
    if (footerState.targetUnavailable) {
      return false;
    }
    if (this.requiresSlotSelection() && this.checkoutBasketRows().length === 0) {
      return false;
    }
    if (
      this.paymentStep
      && !this.cashOnly()
      && this.totalAmount() > 0
      && (!this.selectedPaymentMethodRef() || this.selectedPaymentMethodReconnectRequired())
    ) {
      return false;
    }
    return true;
  }

  private selectPaymentMethod(paymentMethod: ContractTypes.SavedPaymentMethodDto): void {
    const dialog = this.dialog();
    if (!dialog) return;
    this.selectedPaymentMethodRef.set({ ...paymentMethod });
    this.openCheckoutReviewEditorShell(dialog);
  }

  private selectedPaymentMethodReconnectRequired(): boolean {
    const selectedProvider = `${this.selectedPaymentMethodRef()?.provider ?? ''}`.trim().toLowerCase();
    const activeProvider = this.paymentProviderId();
    return Boolean(selectedProvider && activeProvider && selectedProvider !== activeProvider);
  }

  private currentCheckoutState(
    _totalAmount?: number,
    pendingReasonOverride?: AppConstants.ActivityPendingReason
  ): ActivityContracts.EventCheckoutState {
    if (this.basketIndex().statuses.has('pay')) {
      return 'pay';
    }
    if (this.basketIndex().statuses.has('waiting')) {
      return 'waiting';
    }
    const pendingReason = pendingReasonOverride === undefined
      ? this.checkoutDecisionPendingReason()
      : pendingReasonOverride;
    if (pendingReason === 'approval') {
      return 'approval-pending';
    }
    if (pendingReason === 'waitlist') {
      return 'waiting';
    }
    if (this.isApprovedAfterOwnerReview()) {
      return 'approved';
    }
    if (this.paymentStep || this.checkoutSessionId) {
      return 'confirmed';
    }
    return 'draft';
  }

  private isApprovedAfterOwnerReview(): boolean {
    const dialog = this.dialog();
    if (!dialog || !(dialog.approvalGranted || this.checkoutBasket?.status === 'approved')) {
      return false;
    }
    const draft = this.checkoutDraftStore.read(dialog.userId, dialog.record.id);
    return draft?.pendingReason === 'approval'
      || draft?.checkoutState === 'approval-pending'
      || draft?.checkoutState === 'approved'
      || this.checkoutBasket?.status === 'approval-pending'
      || this.checkoutBasket?.status === 'approved';
  }

  protected shouldAwaitApprovalBeforePayment(): boolean {
    const dialog = this.dialog();
    if (!dialog) {
      return false;
    }
    return dialog.requiresApprovalBeforePayment && !dialog.approvalGranted && this.checkoutBasket?.status !== 'approved';
  }

  private checkoutDecisionPending(): boolean {
    return this.checkoutDecisionPendingReason() !== null;
  }

  private checkoutActionPendingReason(): AppConstants.ActivityPendingReason {
    const dialog = this.dialog();
    if (!dialog || dialog.approvalGranted || this.paymentStep || this.checkoutPaymentReviewStateActive()) {
      return null;
    }
    return this.checkoutDecisionPendingReason() ?? this.checkoutBaselinePendingReason;
  }

  private checkoutUpdateStepActive(): boolean {
    return this.checkoutDraftBasketChanged();
  }

  private checkoutEditorPhase(): 'review' | 'payment' {
    return this.isReadOnlyCheckoutSummary() || (this.paymentStep && !this.checkoutUpdateStepActive())
      ? 'payment'
      : 'review';
  }

  private checkoutDraftBasketChanged(): boolean {
    return this.currentCheckoutDraft()?.basketChanged === true;
  }

  private refreshCheckoutBaseline(): void {
    this.checkoutBaselinePendingReason = this.checkoutPaymentReviewStateActive()
      ? null
      : this.checkoutDecisionPendingReason();
    this.checkoutBaselineSignature = this.checkoutSelectionSignature();
  }

  private currentCheckoutDraft(): EventCheckoutDraft | null {
    const dialog = this.dialog();
    return dialog ? this.checkoutDraftStore.read(dialog.userId, dialog.record.id) : null;
  }

  private isReadOnlyCheckoutSummary(): boolean {
    return this.dialog()?.readOnlySummary === true;
  }

  private checkoutHasStoredPendingMembership(): boolean {
    const pendingStates: ActivityContracts.EventCheckoutState[] = ['waiting', 'approval-pending', 'approved'];
    const draft = this.currentCheckoutDraft();
    if (draft?.pendingReason === 'waitlist' || draft?.pendingReason === 'approval') {
      return true;
    }
    if (draft?.checkoutState && pendingStates.includes(draft.checkoutState)) {
      return true;
    }
    if (this.checkoutBasket?.status && pendingStates.includes(this.checkoutBasket.status)) {
      return true;
    }
    return pendingStates.some(status => this.basketIndex().statuses.has(status));
  }

  private checkoutSuccessMemberDelta(): { acceptedMemberDelta: number; pendingMemberDelta: number } {
    return this.checkoutHasStoredPendingMembership()
      ? { acceptedMemberDelta: 1, pendingMemberDelta: -1 }
      : { acceptedMemberDelta: 1, pendingMemberDelta: 0 };
  }

  private checkoutCancelMemberDelta(): { acceptedMemberDelta: number; pendingMemberDelta: number } | null {
    if (this.checkoutHasStoredPendingMembership()) {
      return { acceptedMemberDelta: 0, pendingMemberDelta: -1 };
    }
    if (this.checkoutSessionId || this.basketIndex().statuses.has('pay')) {
      return { acceptedMemberDelta: -1, pendingMemberDelta: 0 };
    }
    return null;
  }

  private signalCheckoutCounterDelta(delta: UserMenuCounterDeltasDto | null): void {
    const dialog = this.dialog();
    if (!dialog || !delta) {
      return;
    }
    this.activityStore.patchUserCounterDeltas(dialog.userId, delta, null);
  }

  private emitCheckoutActivityEventSync(
    dialog: EventCheckoutDialogState,
    result: ActivityContracts.EventParticipationActionResultDTO
  ): void {
    this.activitiesStore.emitActivityEventSync(this.buildCheckoutActivityEventSync(dialog, result));
  }

  private buildCheckoutActivityEventSync(
    dialog: EventCheckoutDialogState,
    result: ActivityContracts.EventParticipationActionResultDTO
  ): ActivityContracts.ActivityEventDTO {
    const record = dialog.record;
    const activeUserId = dialog.userId;
    const slot = this.checkoutActivityEventSlot(dialog, result);
    const startAtIso = slot?.startAtIso ?? record.startAtIso;
    const endAtIso = slot?.endAtIso ?? record.endAtIso ?? startAtIso;
    const acceptedMemberUserIds = this.checkoutUserIds(record.acceptedMemberUserIds, activeUserId, true);
    const pendingMemberUserIds = this.checkoutUserIds(record.pendingMemberUserIds, activeUserId);
    const invitedMemberUserIds = this.checkoutUserIds(record.invitedMemberUserIds, activeUserId);
    const pendingRequestMemberUserIds = this.checkoutUserIds(record.pendingRequestMemberUserIds, activeUserId);
    const acceptedMembers = Math.max(
      this.nonNegativeCheckoutInteger(result.acceptedMembers),
      acceptedMemberUserIds.length
    );
    const pendingMembers = Math.max(
      this.nonNegativeCheckoutInteger(result.pendingMembers),
      pendingMemberUserIds.length,
      pendingRequestMemberUserIds.length
    );
    const capacityTotal = Math.max(
      acceptedMembers,
      this.nonNegativeCheckoutInteger(result.capacityTotal),
      this.nonNegativeCheckoutInteger(slot?.capacityTotal),
      this.nonNegativeCheckoutInteger(record.capacityTotal)
    );
    return {
      id: record.id,
      userId: activeUserId,
      type: record.type,
      status: record.status ?? 'A',
      statusBeforeSuppression: record.statusBeforeSuppression ?? null,
      adminIds: [...(record.adminIds ?? [])],
      title: record.title,
      subtitle: record.subtitle,
      timeframe: slot?.timeframe ?? record.timeframe,
      inviter: record.inviter ?? null,
      activity: this.nonNegativeCheckoutInteger(record.activity),
      creatorUserId: record.creatorUserId,
      creatorName: record.creatorName,
      creatorInitials: record.creatorInitials,
      creatorCity: record.creatorCity,
      visibility: record.visibility,
      startAtIso,
      endAtIso,
      distanceKm: Number.isFinite(Number(record.distanceKm)) ? Number(record.distanceKm) : 0,
      imageUrl: record.imageUrl,
      location: record.location,
      capacityTotal,
      full: result.full === true || (capacityTotal > 0 && acceptedMembers >= capacityTotal),
      capacityMin: record.capacityMin ?? null,
      capacityMax: record.capacityMax ?? null,
      eventType: record.eventType,
      mode: record.mode,
      slotsEnabled: record.slotsEnabled === true,
      acceptedMembers,
      pendingMembers,
      acceptedMemberUserIds,
      pendingMemberUserIds,
      invitedMemberUserIds,
      pendingRequestMemberUserIds,
      pendingReason: null,
      approvalRequired: record.approvalRequired === true,
      checkoutResultState: 'succeeded',
      boost: this.nonNegativeCheckoutInteger(record.boost),
      subEventDefinitions: record.subEventDefinitions?.map(item => ({ ...item }))
    };
  }

  private checkoutActivityEventSlot(
    dialog: EventCheckoutDialogState,
    result: ActivityContracts.EventParticipationActionResultDTO
  ): ContractTypes.EventSlotOccurrenceDTO | null {
    const slotSourceId = result.slotSourceId?.trim()
      || this.selectedSlotSourceId?.trim()
      || this.checkoutBasket?.slotSourceId?.trim()
      || this.basketIndex().slotSourceId
      || '';
    const next = dialog.record.nextSlot;
    if (slotSourceId) {
      const slot = this.availableSlotsById.get(slotSourceId);
      if (slot) return slot;
      if (next?.id === slotSourceId) return next;
    }
    const selectedDateKey = this.checkoutSlotPickerSelectedDateKey();
    if (!selectedDateKey) return null;
    return this.slotsByDay.get(selectedDateKey)?.slots[0]
      ?? (next && this.slotDateKeyFromIso(next.startAtIso) === selectedDateKey ? next : null);
  }

  private checkoutUserIds(userIds: readonly string[] | undefined, active: string, accepted = false): string[] {
    const ids = new Set<string>();
    userIds?.forEach(value => {
      const id = value.trim();
      if (id) ids.add(id);
    });
    if (accepted && active) ids.add(active);
    else ids.delete(active);
    return [...ids];
  }

  private nonNegativeCheckoutInteger(value: unknown): number {
    return Math.max(0, Math.trunc(Number(value) || 0));
  }

  private emitCheckoutMembershipSync(
    sourceId: string | null | undefined,
    result: ActivityContracts.EventParticipationActionResultDTO | null,
    memberDelta: { acceptedMemberDelta?: number; pendingMemberDelta?: number } | null = null,
    viewerMembershipRemoved = false,
    checkoutResultState: ActivityContracts.EventCheckoutResultState | null = null
  ): void {
    const dialog = this.dialog();
    const normalizedSourceId = sourceId?.trim() ?? '';
    if (!dialog || !normalizedSourceId) {
      return;
    }
    const record = this.eventsService.peekKnownRecordById(dialog.userId, normalizedSourceId);
    const matchingResult = result?.sourceId === normalizedSourceId ? result : null;
    const acceptedMembers = matchingResult?.acceptedMembers ?? record?.acceptedMembers ?? null;
    const pendingMembers = matchingResult?.pendingMembers ?? record?.pendingMembers ?? null;
    const capacityTotal = matchingResult?.capacityTotal ?? record?.capacityTotal ?? null;
    if (acceptedMembers == null || pendingMembers == null || capacityTotal == null) {
      return;
    }
    const full = matchingResult?.full === true
      || record?.full === true
      || this.isSlotFull({ capacityTotal, acceptedMembers });
    this.activityStore.emitActivityMembersSync({
      id: normalizedSourceId,
      acceptedMembers,
      pendingMembers,
      capacityTotal,
      ...(full ? { full: true } : {}),
      ...(checkoutResultState ? { checkoutResultState } : {}),
      ...(viewerMembershipRemoved ? { viewerMembershipRemoved: true } : {}),
      ...(memberDelta ?? {})
    });
  }

  private pendingReasonForJoinRequest(): AppConstants.ActivityPendingReason {
    if (this.isWaitingListSelection()) {
      return 'waitlist';
    }
    return this.shouldAwaitApprovalBeforePayment() ? 'approval' : null;
  }

  private checkoutDecisionPendingReason(): AppConstants.ActivityPendingReason {
    const dialog = this.dialog();
    if (!dialog || dialog.approvalGranted || this.checkoutBasket?.status === 'approved') {
      return null;
    }
    const draft = this.checkoutDraftStore.read(dialog.userId, dialog.record.id);
    const statePendingReason = this.checkoutStatePendingReason(draft?.checkoutState)
      ?? this.checkoutStatePendingReason(this.checkoutBasket?.status);
    if (statePendingReason) {
      return statePendingReason;
    }
    if (draft?.checkoutState || this.checkoutBasket?.status) {
      return null;
    }
    if (draft?.pendingReason === 'approval' || draft?.pendingReason === 'waitlist') {
      return draft.pendingReason;
    }
    return null;
  }

  private checkoutStatePendingReason(
    checkoutState: ActivityContracts.EventCheckoutState | null | undefined
  ): AppConstants.ActivityPendingReason {
    if (checkoutState === 'waiting') {
      return 'waitlist';
    }
    if (checkoutState === 'approval-pending') {
      return 'approval';
    }
    return null;
  }

  protected isWaitingListSelection(): boolean {
    const dialog = this.dialog();
    if (!dialog || dialog.approvalGranted || this.checkoutBasket?.status === 'approved') {
      return false;
    }
    const slot = this.selectedSlot();
    if (slot) {
      return this.isSlotFull(slot);
    }
    if (this.requiresSlotSelection()) {
      return dialog.pendingReason === 'waitlist';
    }
    return this.isRecordFull(dialog.record) || dialog.pendingReason === 'waitlist';
  }

  protected pendingNoticeTitle(): string {
    return this.isWaitingListSelection() ? this.i18n.translate('waiting.list') : this.i18n.translate('approval.required');
  }

  protected pendingNoticeText(): string {
    if (this.isWaitingListSelection()) {
      return 'Send the wait request now. Payment stays locked in the basket until a spot opens and the system invites you to finish checkout.';
    }
    return 'Send the request now. Payment unlocks in the basket after the event admin approves it.';
  }

  protected slotCapacityLabel(slot: ContractTypes.EventSlotOccurrenceDTO): string {
    return this.isSlotFull(slot)
      ? `${slot.acceptedMembers} / ${slot.capacityTotal} · full`
      : `${slot.acceptedMembers} / ${slot.capacityTotal}`;
  }

  protected async submit(event?: Event): Promise<void> {
    event?.stopPropagation();
    const state = this.checkoutFooterDecisionState();
    const dialog = state.dialog;
    if (!dialog || !this.canContinue(state)) return;

    this.busy = true;
    this.checkoutBusyActionId = 'checkout-confirm';
    this.errorMessage = '';
    let showWaitlist = false;
    let openingPayment = false;
    let paying = false;
    try {
      if (state.updateStepActive) {
        const draft = this.currentCheckoutDraft();
        const pendingReason = draft?.pendingReason ?? this.checkoutDecisionPendingReason();
        const checkoutState = draft?.checkoutState ?? this.currentCheckoutState(state.totalAmount, pendingReason);
        this.checkoutSessionId = null;
        await this.syncRuntimeCheckoutBasket(checkoutState, pendingReason, true);
        if (!this.dialogStore.isCurrent(dialog.id)) return;
        await this.persistCheckoutDraft(false, pendingReason, checkoutState);
        if (!this.dialogStore.isCurrent(dialog.id)) return;
        this.refreshCheckoutBaseline();
        this.paymentStep = false;
        this.openCheckoutReviewEditorShell(dialog);
        return;
      }

      const pendingReason = this.paymentStep ? null : state.pendingReason ?? this.pendingReasonForJoinRequest();
      if (pendingReason) {
        const checkoutState = pendingReason === 'approval' ? 'approval-pending' : 'waiting';
        // The basket may only exist locally until this join request.
        await dialog.onSubmit(this.buildSelection(false, checkoutState, pendingReason));
        if (!this.dialogStore.isCurrent(dialog.id)) return;
        await this.persistCheckoutDraft(false, pendingReason, checkoutState);
        if (!this.dialogStore.isCurrent(dialog.id)) return;
        this.refreshCheckoutBaseline();
        showWaitlist = pendingReason === 'waitlist';
        if (!showWaitlist) this.closeCheckoutDialog();
        return;
      }

      if (!this.paymentStep && state.totalAmount > 0) {
        openingPayment = true;
        this.paymentStep = true;
        this.switchCheckoutReviewPhase();
        this.checkoutSessionId = null;
        await this.persistCheckoutDraft(true, null, 'confirmed', false, { submitPendingMembership: true });
        if (this.dialogStore.isCurrent(dialog.id)) this.refreshCheckoutBaseline();
        return;
      }

      paying = true;
      if (this.cashOnly()) {
        await dialog.onSubmit(this.buildSelection(true, 'confirmed', null));
        if (!this.dialogStore.isCurrent(dialog.id)) return;
        this.clearCheckoutDraft();
        this.closeCheckoutDialog();
      } else {
        await this.payCheckout(dialog);
      }
    } catch (error) {
      if (!this.dialogStore.isCurrent(dialog.id)) return;
      if (openingPayment) this.paymentStep = false;
      this.setCheckoutErrorMessage(dialog, error, dialog.failureMessage);
      if (paying) this.applyCheckoutPaymentProviderChange(error);
      throw new Error(this.errorMessage);
    } finally {
      if (this.dialogStore.isCurrent(dialog.id) || !this.dialog()) {
        this.busy = false;
        this.checkoutBusyActionId = null;
        if (openingPayment) this.switchCheckoutReviewPhase();
        if (showWaitlist) {
          this.paymentStep = false;
          this.openCheckoutReviewEditorShell(dialog);
        }
      }
    }
  }

  private async payCheckout(dialog: EventCheckoutDialogState): Promise<void> {
    let providerWindow: Window | null = null;
    try {
      const memberDelta = this.checkoutSuccessMemberDelta();
      const paymentRequest = this.buildCheckoutStateChangeRequest(
        'pay',
        'succeeded',
        null,
        null
      );
      const expectedProvider = this.paymentProviderId();
      let joinResult = await this.eventsService.payEventCheckout(paymentRequest, expectedProvider);
      if (!this.dialogStore.isCurrent(dialog.id)) return;
      if (joinResult?.membershipStatus === 'payment_pending') {
        this.checkoutSessionId = joinResult.paymentSessionId ?? null;
        providerWindow = this.paymentAuthorization.openProviderWindow();
        await this.paymentAuthorization.completeCustomerAction(
          {
            id: joinResult.paymentSessionId ?? '',
            status: joinResult.paymentStatus ?? 'requires_action',
            paymentUrl: UiLinkUtils.normalizeHttpUrl(joinResult.paymentUrl)
          },
          dialog.userId,
          dialog.record.id,
          providerWindow
        );
        if (!this.dialogStore.isCurrent(dialog.id)) return;
        joinResult = await this.eventsService.payEventCheckout(
          {
            ...paymentRequest,
            checkoutSessionId: this.checkoutSessionId
          },
          expectedProvider
        );
        if (!this.dialogStore.isCurrent(dialog.id)) return;
      }
      if (!joinResult || joinResult.membershipStatus !== 'accepted') {
        throw new Error(dialog.failureMessage);
      }
      this.signalCheckoutCounterDelta(joinResult.counterDelta ?? null);
      this.emitCheckoutActivityEventSync(dialog, joinResult);
      this.emitCheckoutMembershipSync(dialog.record.id, joinResult, memberDelta, false, 'succeeded');
      this.emitCheckoutMembershipSync(this.selectedSlotSourceId, joinResult, memberDelta);
      this.checkoutSessionId = joinResult.paymentSessionId ?? null;
      this.clearCheckoutDraft();
      this.closeCheckoutDialog();
    } finally {
      this.paymentAuthorization.closeProviderWindow(providerWindow);
    }
  }

  private cashOnly(): boolean {
    return !this.paymentProviderId();
  }

  private paymentProviderId(): string {
    return (this.deploymentConfiguration.paymentProviderId() ?? '').trim().toLowerCase();
  }

  protected backToDetails(event?: Event): void {
    event?.stopPropagation();
    if (this.busy) {
      return;
    }
    this.releaseUnpaidPaymentSession();
    this.switchCheckoutReviewPhase();
    this.errorMessage = '';
  }

  private initializeDialogState(dialog: EventCheckoutDialogState): void {
    this.selectedPaymentMethodRef.set(dialog.paymentMethod ? { ...dialog.paymentMethod } : null);
    this.rebuildSlotCaches(dialog.record.upcomingSlots ?? []);
    const firstSlot = dialog.record.upcomingSlots?.[0] ?? null;
    const draft = this.checkoutDraftStore.read(dialog.userId, dialog.record.id);
    const policies = this.policies();
    const validPolicyIds = new Set(policies.map(item => item.id));
    const requiredPolicyIds = policies
      .filter(item => item.required !== false)
      .map(item => item.id)
      .filter(Boolean);
    this.selectedSlotSourceId = draft?.slotSourceId && this.availableSlotsById.has(draft.slotSourceId)
      ? draft.slotSourceId
      : null;
    const selectedSlot = this.selectedSlot();
    this.selectedSlotDateValue = selectedSlot
      ? this.slotDateValueFromIso(selectedSlot.startAtIso)
      : (draft?.selectedDateKey ? this.slotDateValueFromKey(draft.selectedDateKey) : null)
        ?? (firstSlot ? this.slotDateValueFromIso(firstSlot.startAtIso) : null);
    this.slotPageIndex = 0;
    const validOptionalIds = this.optionalCatalog()(selectedSlot?.slotTemplateId).byId;
    this.selectedOptionalSubEventIds = new Set((draft?.optionalSubEventIds ?? []).filter(item => validOptionalIds.has(item)));
    this.acceptedPolicyIds = new Set([
      ...requiredPolicyIds,
      ...(draft?.acceptedPolicyIds ?? []).filter(item => validPolicyIds.has(item))
    ]);
    this.appliedPromoCodes = this.validAppliedPromoCodes(draft?.appliedPromoCodes ?? []);
    const draftHasVisibleItems = this.hasVisibleCheckoutItems(draft?.basketItems);
    this.paymentStep = draftHasVisibleItems ? this.shouldOpenPaymentStepFromDraft(draft) : false;
    this.checkoutSessionId = draftHasVisibleItems ? draft?.checkoutSessionId ?? null : null;
    this.checkoutBasket = draftHasVisibleItems && draft?.basketItems?.length && !this.shouldSuppressStoredWaitlistBasket(dialog, draft.basketItems)
      ? {
        userId: dialog.userId,
        sourceId: dialog.record.id,
        status: draft.checkoutState,
        items: draft.basketItems,
        pricingSummaryRows: draft.pricingSummaryRows,
        lineItems: draft.lineItems,
        totalAmount: draft.totalAmount,
        currency: draft.currency,
        slotSourceId: draft.slotSourceId,
        selectedDateKey: draft.selectedDateKey,
        checkoutSessionId: draft.checkoutSessionId,
        expiresAtIso: draft.expiresAtIso,
        appliedPromoCodes: [...this.appliedPromoCodes]
      }
      : null;
    const preloaded = this.preloadedBasket();
    if (preloaded && this.hasVisibleCheckoutItems(preloaded.items)) {
      this.checkoutBasket = preloaded;
      this.appliedPromoCodes = this.validAppliedPromoCodes(preloaded.appliedPromoCodes);
    }
    this.refreshCheckoutBaseline();
    this.busy = false;
    this.checkoutBusyActionId = null;
    this.errorMessage = '';
  }

  private applyRuntimeCheckoutBasket(
    dialog: EventCheckoutDialogState,
    queriedBasket: ActivityContracts.EventCheckoutBasket | null
  ): void {
    const candidateBasket = queriedBasket ?? this.checkoutBasket;
    const basket = candidateBasket && this.shouldSuppressStoredWaitlistBasket(dialog, candidateBasket.items)
      ? null
      : candidateBasket;
    const basketHasVisibleItems = this.hasVisibleCheckoutItems(basket?.items);
    this.checkoutBasket = basketHasVisibleItems ? basket : null;
    if (!basket || !basketHasVisibleItems) {
      this.checkoutSessionId = null;
      this.paymentStep = false;
      this.refreshCheckoutBaseline();
      return;
    }
    this.appliedPromoCodes = this.validAppliedPromoCodes(basket.appliedPromoCodes ?? this.appliedPromoCodes);
    const index = this.basketIndex();
    const firstSlotSourceId = index.slotSourceId;
    this.selectedSlotSourceId = firstSlotSourceId && this.availableSlotsById.has(firstSlotSourceId)
      ? firstSlotSourceId
      : this.selectedSlotSourceId;
    this.selectedOptionalSubEventIds = this.optionalSelection(index.visible);
    if (!dialog.readOnlySummary) this.checkoutBasket = this.repriceCheckoutBasketItems(index.items);
    const selectedDateKey = basket.selectedDateKey ?? index.selectedDateKey;
    if (selectedDateKey) {
      this.selectedSlotDateValue = this.slotDateValueFromKey(selectedDateKey) ?? this.selectedSlotDateValue;
    }
    this.checkoutSessionId = basket.checkoutSessionId ?? this.checkoutSessionId;
    this.paymentStep = this.shouldOpenPaymentStepFromBasket(basket);
    this.refreshCheckoutBaseline();
  }

  private shouldOpenPaymentStepFromDraft(draft: EventCheckoutDraft | null): boolean {
    if (this.isReadOnlyCheckoutSummary()) {
      return true;
    }
    if (!draft) {
      return false;
    }
    if (draft.basketChanged === true) {
      return false;
    }
    if (!this.hasActiveCheckoutItems(draft.basketItems)) {
      return false;
    }
    if (Boolean(draft.checkoutSessionId?.trim())) {
      return true;
    }
    return (draft.checkoutState === 'confirmed' || draft.checkoutState === 'approved')
      && !draft.pendingReason
      && Math.max(0, Number(draft.totalAmount) || 0) > 0;
  }

  private shouldOpenPaymentStepFromBasket(basket: ActivityContracts.EventCheckoutBasket | null): boolean {
    if (this.isReadOnlyCheckoutSummary()) {
      return true;
    }
    if (this.checkoutDraftBasketChanged()) {
      return false;
    }
    if (!basket) {
      return this.paymentStep;
    }
    if (!this.hasActiveCheckoutItems(basket.items)) {
      return false;
    }
    if (Boolean(basket.checkoutSessionId?.trim())) {
      return true;
    }
    return (basket.status === 'confirmed' || basket.status === 'approved')
      && Math.max(0, Number(basket.totalAmount) || 0) > 0;
  }

  private shouldSuppressImplicitWaitlistBasket(): boolean {
    const dialog = this.dialog();
    return Boolean(dialog && !dialog.approvalGranted && dialog.pendingReason === 'waitlist');
  }

  private shouldSuppressStoredWaitlistBasket(
    dialog: EventCheckoutDialogState,
    items: readonly ActivityContracts.EventCheckoutBasketItem[] | null | undefined
  ): boolean {
    if (dialog.approvalGranted || dialog.pendingReason !== 'waitlist') {
      return false;
    }
    let hasActive = false;
    const implicit = items?.every(item => {
      if (this.isInactiveCheckoutResultState(item.resultState)) return true;
      hasActive = true;
      return this.isImplicitMainEventBasketItem(dialog, item);
    });
    return hasActive && implicit === true;
  }

  private hasActiveCheckoutItems(
    items: readonly ActivityContracts.EventCheckoutBasketItem[] | null | undefined
  ): boolean {
    return (items ?? []).some(item => !this.isInactiveCheckoutResultState(item.resultState));
  }

  private hasVisibleCheckoutItems(
    items: readonly ActivityContracts.EventCheckoutBasketItem[] | null | undefined
  ): boolean {
    if (this.isReadOnlyCheckoutSummary()) {
      return (items ?? []).some(item => item.resultState !== 'deleted');
    }
    return this.hasActiveCheckoutItems(items);
  }

  private isImplicitMainEventBasketItem(
    dialog: EventCheckoutDialogState,
    item: ActivityContracts.EventCheckoutBasketItem
  ): boolean {
    return item.kind === 'event'
      && (item.sourceId?.trim() ?? '') === dialog.record.id
      && !(item.slotSourceId?.trim())
      && !(item.subEventId?.trim())
      && !(item.resourceType?.trim());
  }

  private resetDialogState(): void {
    this.selectedPaymentMethodRef.set(null);
    this.renderedDialogId = 0;
    this.renderedDialogLoading = false;
    this.availableSlotsCache = [];
    this.availableSlotsById = new Map();
    this.availableSlotDateEntriesCache = [];
    this.slotsByDay.clear();
    this.selectedSlotSourceId = null;
    this.selectedSlotDateValue = null;
    this.slotPageIndex = 0;
    this.selectedOptionalSubEventIds = new Set<string>();
    this.acceptedPolicyIds = new Set<string>();
    this.appliedPromoCodes = [];
    this.validatedPromoCodeDefinitions.set(new Map());
    this.promoCodePopupOpen.set(false);
    this.paymentStep = false;
    this.checkoutSessionId = null;
    this.checkoutBasket = null;
    this.basketIndexCache = undefined;
    this.checkoutBaselineSignature = null;
    this.checkoutBaselinePendingReason = null;
    this.busy = false;
    this.checkoutBusyActionId = null;
    this.errorMessage = '';
  }

  private buildSelection(
    bookingConfirmed: boolean,
    checkoutState: ActivityContracts.EventCheckoutState,
    pendingReason: AppConstants.ActivityPendingReason
  ): ActivityContracts.EventCheckoutSelection {
    const dialog = this.dialog();
    if (!dialog) {
      throw new Error('Checkout session is not available.');
    }
    return {
      sourceId: dialog.record.id,
      slotSourceId: this.selectedSlotSourceId,
      optionalSubEventIds: [...this.selectedOptionalSubEventIds],
      assetSelections: [],
      acceptedPolicyIds: [...this.acceptedPolicyIds],
      appliedPromoCodes: [...this.appliedPromoCodes],
      basketItems: this.checkoutBasketItems(checkoutState),
      pricingSummaryRows: this.checkoutBasketPricingSummaryRows(),
      checkoutState,
      lineItems: this.lineItems(),
      totalAmount: this.totalAmount(),
      currency: this.currency(),
      paymentSessionId: null,
      bookingConfirmed,
      pendingReason
    };
  }

  private buildCheckoutRequest(options: {
    checkoutState?: ActivityContracts.EventCheckoutState;
    resultState?: ActivityContracts.EventCheckoutResultState;
    pendingReason?: AppConstants.ActivityPendingReason;
    replacement?: { basket: ActivityContracts.EventCheckoutBasket | null; optionalIds: Set<string> };
  } = {}): ActivityContracts.EventCheckoutRequest {
    const dialog = this.dialog();
    if (!dialog) {
      throw new Error('Checkout session is not available.');
    }
    const pendingReason = options.pendingReason === undefined
      ? this.checkoutDecisionPendingReason()
      : options.pendingReason;
    const checkoutState = options.checkoutState
      ?? this.currentCheckoutState(this.totalAmount(), pendingReason);
    const replacement = options.replacement;
    const basket = replacement ? replacement.basket : this.checkoutBasketSnapshot();
    return {
      userId: dialog.userId,
      sourceId: dialog.record.id,
      slotSourceId: replacement ? basket?.slotSourceId ?? null : this.selectedSlotSourceId,
      optionalSubEventIds: [...(replacement?.optionalIds ?? this.selectedOptionalSubEventIds)],
      assetSelections: [],
      acceptedPolicyIds: [...this.acceptedPolicyIds],
      appliedPromoCodes: [...this.appliedPromoCodes],
      basketItems: this.checkoutBasketItems(checkoutState, options.resultState, replacement ? basket?.items ?? [] : undefined),
      pricingSummaryRows: this.checkoutBasketPricingSummaryRows(basket),
      checkoutState,
      lineItems: replacement ? basket?.lineItems ?? [] : this.lineItems(),
      totalAmount: replacement ? basket?.totalAmount ?? 0 : this.totalAmount(),
      currency: replacement ? basket?.currency ?? dialog.record.pricing?.currency ?? 'USD' : this.currency(),
      pendingReason,
      paymentMethodId: this.cashOnly()
        ? null
        : this.selectedPaymentMethodRef()?.id ?? null
    };
  }

  private buildCheckoutStateChangeRequest(
    checkoutState: ActivityContracts.EventCheckoutState,
    resultState: ActivityContracts.EventCheckoutResultState | null = null,
    pendingReason: AppConstants.ActivityPendingReason = null,
    checkoutSessionId: string | null = null
  ): ActivityContracts.EventCheckoutStateChangeRequest {
    const dialog = this.dialog();
    if (!dialog) {
      throw new Error('Checkout session is not available.');
    }
    return {
      userId: dialog.userId,
      sourceId: dialog.record.id,
      slotSourceId: this.selectedSlotSourceId,
      checkoutState,
      resultState,
      pendingReason,
      checkoutSessionId,
      checkoutRequest: checkoutState === 'pay'
        ? this.buildCheckoutRequest({
            checkoutState: 'confirmed',
            pendingReason: null
          })
        : null
    };
  }

  protected resolvePricing(
    pricing: ContractTypes.PricingConfig | null | undefined,
    record: ActivityEventRecord,
    slotId: string | null,
    slot: ContractTypes.EventSlotOccurrenceDTO | null,
    appliedPromoCodes: readonly string[] = [],
    useVipOffer = false
  ): PricingSnapshot {
    const slotCatalog = record === this.dialog()?.record
      ? this.pricingSlots() : PricingBuilder.slotCatalogFromEventSlotTemplates(record.slotTemplates ?? []);
    const rules = this.preparePricing(pricing, slotCatalog, appliedPromoCodes, useVipOffer ? this.vipPricingOffer() : null);
    return this.calculatePricing(rules, record, slotId, slot);
  }

  private preparePricing(
    pricing: ContractTypes.PricingConfig | null | undefined,
    slotCatalog: readonly ContractTypes.PricingSlotReference[],
    appliedPromoCodes: readonly string[],
    vipOffer: ContractTypes.PricingConfig | null
  ): PreparedPricing {
    const prepared = PricingBuilder.prepareEventPricing(vipOffer ?? pricing, slotCatalog);
    const { normalized } = prepared;
    const promos = new Map<string, ContractTypes.PricingPromoCode>();
    if (normalized.enabled && appliedPromoCodes.length) {
      const offer = vipOffer ? PricingBuilder.compactPricingConfig(pricing, { context: 'event' }) : normalized;
      if (offer.audience.enabled) {
        const configured = new Map(offer.audience.promoCodes.map(item => [this.normalizePromoCode(item.code), item]));
        const validated = this.validatedPromoCodeDefinitions();
        this.normalizeAppliedPromoCodes(appliedPromoCodes).forEach(code => {
          const promo = validated.get(code) ?? configured.get(code);
          if (promo) promos.set(code, promo);
        });
      }
    }
    return { ...prepared, promos, vipAudience: normalized.audience.enabled && vipOffer !== null };
  }

  private calculatePricing(
    rules: PreparedPricing,
    record: ActivityEventRecord,
    slotId: string | null,
    slot: ContractTypes.EventSlotOccurrenceDTO | null
  ): PricingSnapshot {
    const { normalized, promos, vipAudience } = rules;
    const quote = PricingBuilder.eventSlotPrice(rules, slotId, slot?.startAtIso ?? record.startAtIso, slot ?? record, vipAudience);
    if (!normalized.enabled) return quote;
    const { currency, rows } = quote;
    let nextPrice = quote.amount;

    if (vipAudience && normalized.audience.inviteOnlyDiscountPercent !== null) {
      const percent = normalized.audience.inviteOnlyDiscountPercent;
      const previousPrice = nextPrice;
      nextPrice *= 1 - percent / 100;
      if (percent > 0) {
        rows.push({ key: 'invitation', label: 'Invitation discount', detail: `-${percent}%`,
          amount: PricingBuilder.roundMoney(nextPrice - previousPrice), currency, multiplier: 1 });
      }
    }
    if (normalized.minPrice !== null) {
      const previousPrice = nextPrice;
      nextPrice = Math.max(normalized.minPrice, nextPrice);
      if (nextPrice !== previousPrice) {
        rows.push({
          key: 'min-price',
          label: 'Minimum price',
          detail: null,
          amount: PricingBuilder.roundMoney(nextPrice - previousPrice),
          currency,
          multiplier: 1
        });
      }
    }
    if (normalized.maxPrice !== null) {
      const previousPrice = nextPrice;
      nextPrice = Math.min(normalized.maxPrice, nextPrice);
      if (nextPrice !== previousPrice) {
        rows.push({
          key: 'max-price',
          label: 'Maximum price',
          detail: null,
          amount: PricingBuilder.roundMoney(nextPrice - previousPrice),
          currency,
          multiplier: 1
        });
      }
    }

    for (const [code, promo] of promos) {
      const previousPrice = nextPrice;
      nextPrice = PricingBuilder.applyPricingAction(nextPrice, promo.action);
      rows.push({
        key: `promo:${promo.id || code}`,
        label: `Promo code ${code}`,
        detail: PricingBuilder.describeCheckoutAction(promo.action),
        amount: PricingBuilder.roundMoney(nextPrice - previousPrice),
        currency,
        multiplier: 1
      });
    }

    const roundedPrice = PricingBuilder.applyPricingRounding(nextPrice, normalized.rounding);
    if (roundedPrice !== nextPrice) {
      rows.push({
        key: 'rounding',
        label: 'Rounding',
        detail: null,
        amount: PricingBuilder.roundMoney(roundedPrice - nextPrice),
        currency,
        multiplier: 1
      });
    }
    return {
      amount: roundedPrice,
      currency,
      rows
    };
  }

  private describeCancellationRule(rule: ContractTypes.PricingCancellationRule): string {
    return `${this.cancellationRuleRefundLabel(rule)} when cancelled at least ${this.cancellationRuleWindowLabel(rule)}.`;
  }

  private resolveErrorMessage(error: unknown, fallback: string): string {
    if (typeof error === 'string' && error.trim().length > 0) {
      return error.trim();
    }
    if (this.isPaymentSessionConflict(error)) {
      return 'Checkout details changed. A fresh payment session is needed.';
    }
    if (error instanceof HttpErrorResponse) {
      const message = typeof error.error?.message === 'string' ? error.error.message.trim() : '';
      return message && message.toLowerCase() !== 'no message available' ? message : fallback;
    }
    if (error instanceof Error && error.message.trim().length > 0) {
      return error.message.trim();
    }
    return fallback;
  }

  private isPaymentSessionConflict(error: unknown): boolean {
    if (!(error instanceof HttpErrorResponse) || error.status !== 409) {
      return false;
    }
    const backendMessage = typeof error.error?.message === 'string'
      ? error.error.message.trim()
      : '';
    return backendMessage.startsWith('Payment session ');
  }

  private selectedSlotDateKey(): string {
    return this.selectedSlotDateValue
      ? this.slotDateKeyFromDate(this.selectedSlotDateValue)
      : (this.slotsByDay.keys().next().value ?? '');
  }

  private slotDateValueFromIso(value: string): Date | null {
    const parsed = UiDateUtils.isoLocalDateTimeToDate(value);
    if (!parsed) {
      return null;
    }
    return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
  }

  private slotDateValueFromKey(value: string): Date | null {
    return UiDateUtils.fromIsoDate(value);
  }

  private slotDateKeyFromIso(value: string): string {
    const parsed = UiDateUtils.isoLocalDateTimeToDate(value);
    return parsed ? this.slotDateKeyFromDate(parsed) : '';
  }

  private slotDateKeyFromDate(value: Date): string {
    return `${value.getFullYear()}-${UiDateUtils.pad2(value.getMonth() + 1)}-${UiDateUtils.pad2(value.getDate())}`;
  }

  private async persistCheckoutDraft(
    syncRuntimeBasket = true,
    pendingReasonOverride: AppConstants.ActivityPendingReason | undefined = undefined,
    checkoutStateOverride?: ActivityContracts.EventCheckoutState,
    basketChanged = false,
    options: { submitPendingMembership?: boolean; itemState?: ActivityContracts.EventCheckoutState } = {}
  ): Promise<void> {
    const dialog = this.dialog();
    const updateStepActive = this.checkoutUpdateStepActive();
    const pendingReason = pendingReasonOverride === undefined
      ? this.checkoutDecisionPendingReason()
      : pendingReasonOverride;
    const checkoutState = checkoutStateOverride ?? this.currentCheckoutState(this.totalAmount(), pendingReason);
    const basketItems = this.checkoutBasketItems(options.itemState ?? checkoutState);
    if (!dialog || (basketItems.length === 0 && this.totalAmount() <= 0 && !pendingReason)) {
      return;
    }
    const basket = this.checkoutBasketSnapshot();
    this.checkoutDraftStore.save({
      userId: dialog.userId,
      sourceId: dialog.record.id,
      eventTitle: dialog.record.title,
      eventTimeframe: dialog.record.timeframe,
      slotSourceId: this.selectedSlotSourceId,
      selectedDateKey: this.selectedSlotDateValue ? this.slotDateKeyFromDate(this.selectedSlotDateValue) : null,
      optionalSubEventIds: [...this.selectedOptionalSubEventIds],
      acceptedPolicyIds: [...this.acceptedPolicyIds],
      appliedPromoCodes: [...this.appliedPromoCodes],
      basketItems,
      pricingSummaryRows: this.checkoutBasketPricingSummaryRows(),
      checkoutState,
      lineItems: this.lineItems(),
      totalAmount: this.totalAmount(),
      currency: this.currency(),
      checkoutSessionId: this.checkoutSessionId,
      expiresAtIso: basket?.expiresAtIso ?? null,
      pendingReason,
      basketChanged,
      updatedAtMs: Date.now()
    });
    if (options.submitPendingMembership === true) {
      await dialog.onSubmit(this.buildSelection(false, checkoutState, pendingReason));
      return;
    }
    if (syncRuntimeBasket) {
      await this.syncRuntimeCheckoutBasket(checkoutState, pendingReason, updateStepActive);
    }
  }

  private async syncRuntimeCheckoutBasket(
    checkoutStateOverride?: ActivityContracts.EventCheckoutState,
    pendingReasonOverride: AppConstants.ActivityPendingReason | undefined = undefined,
    forceBasketPayload = false
  ): Promise<void> {
    const dialog = this.dialog();
    const basketItems = this.checkoutBasketRows();
    if (!dialog || basketItems.length === 0) {
      return;
    }
    const previous = this.checkoutBasket;
    try {
      const shouldMutateStoredBasket = this.runtimeCheckoutBasketExists()
        && checkoutStateOverride != null
        && checkoutStateOverride !== 'draft'
        && !forceBasketPayload;
      const basket = shouldMutateStoredBasket
        ? await this.eventsService.updateCheckoutBasketState(this.buildCheckoutStateChangeRequest(
            checkoutStateOverride,
            null,
            pendingReasonOverride ?? null,
            this.checkoutSessionId
          ))
        : await this.eventsService.saveCheckoutBasket(this.buildCheckoutRequest({
            checkoutState: checkoutStateOverride,
            pendingReason: pendingReasonOverride
          }));
      if (basket && this.dialog()?.id === dialog.id && this.checkoutBasket === previous) {
        this.checkoutBasket = basket;
      }
    } catch {
      // Local draft remains the immediate source of truth if runtime basket sync fails.
    }
  }

  private runtimeCheckoutBasketExists(): boolean {
    return this.basketIndex().hasId;
  }

  private clearCheckoutDraft(): void {
    const dialog = this.dialog();
    if (!dialog) {
      return;
    }
    this.checkoutDraftStore.clear(dialog.userId, dialog.record.id);
    this.checkoutSessionId = null;
    this.checkoutBasket = null;
  }

  private releaseUnpaidPaymentSession(): void {
    const paidItems = this.basketIndex().statuses.has('pay');
    if (paidItems) {
      return;
    }
    const hadSession = this.paymentStep || Boolean(this.checkoutSessionId);
    this.paymentStep = false;
    this.checkoutSessionId = null;
    if (!hadSession || !this.checkoutBasket) {
      return;
    }
    this.clearBasketPaymentSession(this.currentCheckoutState(this.checkoutBasket.totalAmount));
  }

  private invalidateCheckoutDraft(): void {
    this.checkoutBasket = null;
    if (!this.checkoutSessionId) {
      return;
    }
    this.clearCheckoutDraft();
  }

  private rebuildSlotCaches(slots: readonly ContractTypes.EventSlotOccurrenceDTO[]): void {
    this.availableSlotsById.clear();
    this.slotsByDay.clear();
    this.availableSlotDateEntriesCache = [];
    // Reuse each parsed start time for ordering and local day grouping.
    this.availableSlotsCache = slots
      .map(slot => ({ slot, start: UiDateUtils.isoLocalDateTimeToDate(slot.startAtIso) }))
      .sort((a, b) => (a.start?.getTime() ?? 0) - (b.start?.getTime() ?? 0))
      .map(({ slot, start }) => {
        if (!this.availableSlotsById.has(slot.id)) this.availableSlotsById.set(slot.id, slot);
        if (start) {
          const key = this.slotDateKeyFromDate(start);
          const day = this.slotsByDay.get(key);
          if (day) day.slots.push(slot);
          else this.slotsByDay.set(key, {
            value: new Date(start.getFullYear(), start.getMonth(), start.getDate()), slots: [slot]
          });
        }
        return slot;
      });
  }

  private isRecordFull(record: ActivityEventRecord): boolean {
    return record.full === true;
  }

  private checkoutTargetUnavailable(): boolean {
    const dialog = this.dialog();
    if (!dialog) return false;
    if (!this.basketIndex().visible.length && this.checkoutDeadlineMs(dialog.record, this.selectedSlot()) === null) return true;
    if (this.isWaitingListSelection()) return false;
    const targetSourceId = this.selectedSlotSourceId?.trim() || dialog.record.id;
    const knownRecord = targetSourceId
      ? this.eventsService.peekKnownRecordById(dialog.userId, targetSourceId)
      : null;
    if (knownRecord && this.isRecordFull(knownRecord)) {
      return true;
    }
    const slot = this.selectedSlot();
    if (slot && this.isSlotFull(slot)) {
      return true;
    }
    return !this.requiresSlotSelection() && this.isRecordFull(dialog.record);
  }

  private isSlotFull(slot: Pick<ContractTypes.EventSlotOccurrenceDTO, 'capacityTotal' | 'acceptedMembers'>): boolean {
    const capacity = this.nonNegativeCheckoutInteger(slot.capacityTotal);
    return capacity > 0 && this.nonNegativeCheckoutInteger(slot.acceptedMembers) >= capacity;
  }
}
