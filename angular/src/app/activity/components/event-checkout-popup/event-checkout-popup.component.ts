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
import { EventCheckoutSlotPickerStore } from '../../../shared/ui/context/stores/event/event-checkout-slot-picker.store';
import { ActivitiesPopupStore } from '../../../shared/ui/context/stores/activity/activities-popup.store';

import {
  EventEditorPopupStore,
  type EventEditorCheckoutSurfaceTone,
  type EventEditorPresentationOptions
} from '../../../shared/ui/context/stores/event/event-editor-popup.store';
import { ActivityStore } from '../../../shared/ui/context/stores/activity/activity.store';

import { EventPromoCodePopupComponent } from './event-promo-code-popup';

import type * as AppConstants from '../../../shared/core/common/workspace-constants';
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
  private readonly validatedPromoCodeDefinitions = new Map<string, ContractTypes.PricingPromoCode>();

  private renderedDialogId = 0;
  private renderedDialogLoading = false;
  private checkoutReviewDialogId = 0;
  private checkoutReviewLoadSequence = 0;
  private checkoutReviewSourceRecord: ActivityEventRecord | null = null;
  private readonly checkoutReviewBodyLoading = signal(false);
  private checkoutBusyActionId: string | null = null;
  private checkoutSessionId: string | null = null;
  private checkoutBasket: ActivityContracts.EventCheckoutBasket | null = null;
  private checkoutBaselineSignature = '';
  private checkoutBaselinePendingReason: AppConstants.ActivityPendingReason = null;
  private availableSlotsCache: ContractTypes.EventSlotOccurrenceDTO[] = [];
  private availableSlotDateEntriesCache: Array<{ key: string; value: Date; label: string; count: number }> = [];
  private availableSlotDateKeySet = new Set<string>();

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
        this.vipPricingOffer.set(null);
        this.pricingContextFailed.set(false);
        this.validatedPromoCodeDefinitions.clear();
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
    if (this.paymentStep) {
      this.paymentStep = false;
      return;
    }
    this.close();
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
    let queriedBasket = dialog.hasPreloadedCheckoutBasket
      ? ActivityEventDetailDTO.cloneCheckoutBasket(dialog.preloadedCheckoutBasket)
      : null;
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
    const presentation: EventEditorPresentationOptions = {
      title: this.sectionTitle(),
      subtitle: dialog.record.title,
      checkoutPhase: this.checkoutEditorPhase(),
      hideSubEventsPanel: !this.showCheckoutSubEventDefinitionsPanel(dialog),
      hideSlotsPanel: true,
      hidePaymentPanel: false,
      loading: checkoutLoading,
      showBasketPanel: this.showCheckoutBasketPanel(dialog),
      showPricingPanel: this.showCheckoutPricingPanel(),
      basketTone: this.checkoutBasketSurfaceTone(),
      paymentTone: this.checkoutPaymentSurfaceTone(),
      paymentMethod: () => this.selectedPaymentMethodRef(),
      paymentMethodReadOnly: this.isReadOnlyCheckoutSummary(),
      paymentProvider: this.isReadOnlyCheckoutSummary()
        ? dialog.paymentProvider
        : () => `${this.deploymentConfiguration.paymentProviderId() ?? ''}`.trim().toLowerCase(),
      paymentStatusLabel: dialog.paymentStatusLabel,
      paymentStatusTone: dialog.paymentStatusTone,
      paymentNote: dialog.paymentNote,
      basketItems: this.checkoutBasketPresentationItems(),
      basketPricingSummaryRows: this.checkoutBasketPricingSummaryRows(),
      basketTotalAmount: this.totalAmount(),
      basketCurrency: this.currency(),
      basketAddDisabled: this.checkoutBasketAddDisabled(),
      showPromoCodeAction: this.checkoutPromoCodeEntryEnabled(),
      appliedPromoCodeCount: this.appliedPromoCodes.length,
      acceptedPolicyIds: () => [...this.acceptedPolicyIds],
      policyApprovalDisabled: () => this.checkoutPolicyApprovalDisabled(),
      onPromoCodeAction: () => this.openPromoCodePopup(),
      onPolicyToggle: policyId => this.togglePolicy(policyId),
      onPaymentMethodChange: paymentMethod => this.selectPaymentMethod(paymentMethod),
      onBasketAdd: event => this.addCheckoutBasketSlot(event),
      onBasketItemMenuSelect: (item, event) => this.onCheckoutBasketItemMenuSelect(item, event),
      footerItems: this.isReadOnlyCheckoutSummary() || checkoutLoading ? [] : this.checkoutFooterMenuItems(),
      onFooterItemSelect: event => this.onCheckoutActionMenuSelect(event),
      onClose: () => this.onCheckoutReviewEditorClose()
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
    this.errorMessage = this.resolveErrorMessage(error, fallbackMessage);
    queueMicrotask(() => {
      if (!dialog || this.dialog()?.id !== dialog.id || this.checkoutReviewDialogId !== dialog.id) {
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
    const provider = `${this.deploymentConfiguration.paymentProviderId() ?? ''}`.trim().toLowerCase();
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

  private onCheckoutReviewEditorClose(): void {
    if (!this.checkoutReviewDialogId) {
      return;
    }
    this.requestCheckoutClose();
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
    return this.availableSlots().find(item => item.id === this.selectedSlotSourceId) ?? null;
  }

  protected requiresSlotSelection(): boolean {
    return this.availableSlots().length > 0;
  }

  protected optionalSubEvents(): ContractTypes.SubEventDTO[] {
    const record = this.dialog()?.record;
    const runtimeItems = (record?.subEvents ?? []).filter(item => item.optional);
    const runtimeById = new Map(runtimeItems.map(item => [item.id, item] as const));
    const selectedTemplateId = this.selectedSlot()?.slotTemplateId?.trim() ?? '';
    const templateDefinitions = selectedTemplateId
      ? record?.slotTemplates?.find(item => item.id === selectedTemplateId)?.subEventDefinitions ?? []
      : [];
    const definitions = templateDefinitions.length > 0
      ? templateDefinitions
      : record?.subEventDefinitions ?? [];
    if (definitions.length === 0) {
      return runtimeItems;
    }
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
    return this.availableSlotDateKeySet.has(this.slotDateKeyFromDate(value));
  };

  protected availableSlotDateEntries(): Array<{ key: string; value: Date; label: string; count: number }> {
    return this.availableSlotDateEntriesCache;
  }

  protected filteredSlots(): ContractTypes.EventSlotOccurrenceDTO[] {
    const selectedDateKey = this.selectedSlotDateKey();
    const all = [...this.availableSlots()];
    if (!selectedDateKey) {
      return all;
    }
    return all.filter(slot => this.slotDateKeyFromIso(slot.startAtIso) === selectedDateKey);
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
    const key = this.selectedSlotDateKey();
    if (!key) {
      return 'All dates';
    }
    const parsed = this.selectedSlotDateValue ?? this.availableSlotDateEntries().find(item => item.key === key)?.value ?? null;
    if (!parsed) {
      return key;
    }
    return parsed.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    });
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
    const dateLabel = start.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    });
    const startTime = start.toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit'
    });
    const endTime = end.toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit'
    });
    return `${dateLabel} · ${startTime} - ${endTime}`;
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

  protected readonly availableCheckoutPromoCodes = computed<ContractTypes.PricingPromoCode[]>(() => {
    const dialog = this.dialog();
    if (!dialog) {
      return [];
    }
    const pricing = PricingBuilder.compactPricingConfig(dialog.record.pricing, {
      context: 'event',
      slotCatalog: PricingBuilder.slotCatalogFromEventSlotTemplates(dialog.record.slotTemplates ?? []),
      allowSlotFeatures: (dialog.record.slotTemplates?.length ?? 0) > 0
    });
    if (!pricing.enabled || !pricing.audience.enabled) {
      return [];
    }
    const definitions = new Map<string, ContractTypes.PricingPromoCode>();
    for (const item of pricing.audience.promoCodes ?? []) {
      const definition = {
        ...item,
        code: this.normalizePromoCode(item.code),
        action: { ...item.action }
      };
      if (definition.code) {
        definitions.set(definition.code, definition);
      }
    }
    for (const [code, definition] of this.validatedPromoCodeDefinitions) {
      definitions.set(code, {
        ...definition,
        code,
        action: { ...definition.action }
      });
    }
    return [...definitions.values()];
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
    return this.eventsService.validateCheckoutPromoCode({
      sourceId: dialog.record.id,
      code: normalized
    });
  };

  protected addPromoCode(result: ContractTypes.EventCheckoutPromoCodeValidationResult): void {
    const normalized = this.normalizePromoCode(result?.code);
    if (!result?.valid || !normalized || this.appliedPromoCodes.includes(normalized)) {
      return;
    }
    const definition = result.promoCode;
    if (definition?.action) {
      this.validatedPromoCodeDefinitions.set(normalized, {
        ...definition,
        code: normalized,
        action: { ...definition.action }
      });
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
      && this.availableCheckoutPromoCodes().length > 0;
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
    const currentItems = this.activeCheckoutBasketItems();
    this.resetCheckoutSubmissionForEdit();
    this.appliedPromoCodes = nextCodes;
    this.checkoutBasket = currentItems.length > 0
      ? this.repriceCheckoutBasketItems(currentItems)
      : null;
    this.openCheckoutReviewEditorShell(dialog);
  }

  private repriceCheckoutBasketItems(
    items: readonly ActivityContracts.EventCheckoutBasketItem[]
  ): ActivityContracts.EventCheckoutBasket | null {
    const dialog = this.dialog();
    if (!dialog) {
      return null;
    }
    const optionalSubEventsById = new Map(this.optionalSubEvents().map(item => [item.id, item] as const));
    const nowIso = new Date().toISOString();
    const repricedItems = items.map(item => {
      const slot = (item.slotSourceId
        ? this.availableSlots().find(candidate => candidate.id === item.slotSourceId)
        : null) ?? null;
      const slotTemplateId = item.slotTemplateId ?? slot?.slotTemplateId ?? null;
      const pricing = item.kind === 'event'
        ? this.resolvePricing(
            dialog.record.pricing,
            dialog.record,
            slotTemplateId,
            slot,
            this.appliedPromoCodes,
            true
          )
        : item.kind === 'sub_event'
          ? this.resolvePricing(
              optionalSubEventsById.get(item.subEventId ?? '')?.pricing,
              dialog.record,
              null,
              slot
            )
          : null;
      if (!pricing) {
        return { ...item, updatedAtIso: nowIso };
      }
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
    const available = new Set(this.availableCheckoutPromoCodes().map(item => item.code));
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

    for (const subEvent of this.optionalSubEvents()) {
      if (!this.selectedOptionalSubEventIds.has(subEvent.id)) {
        continue;
      }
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

  private checkoutBasketItems(
    statusOverride?: ActivityContracts.EventCheckoutState,
    resultStateOverride?: ActivityContracts.EventCheckoutResultState
  ): ActivityContracts.EventCheckoutBasketItem[] {
    const snapshot = this.checkoutBasketSnapshot();
    const sourceItems = this.isReadOnlyCheckoutSummary()
      ? (snapshot?.items ?? []).filter(item => item.resultState !== 'deleted')
      : (snapshot?.items ?? []).filter(item => !this.isInactiveCheckoutResultState(item.resultState));
    return sourceItems.map(item => ({
      ...item,
      status: statusOverride ?? item.status,
      resultState: resultStateOverride ?? item.resultState ?? 'pending',
      pricingSummaryRows: [...(item.pricingSummaryRows ?? [])]
    }));
  }

  private activeCheckoutBasketItems(): ActivityContracts.EventCheckoutBasketItem[] {
    const activeItems = (this.checkoutBasket?.items ?? [])
      .filter(item => !this.isInactiveCheckoutResultState(item.resultState));
    return activeItems.map(item => ({ ...item, pricingSummaryRows: [...(item.pricingSummaryRows ?? [])] }));
  }

  private checkoutSelectionSignature(pendingReasonOverride?: AppConstants.ActivityPendingReason): string {
    const fallbackCurrency = this.dialog()?.record.pricing?.currency?.trim() || 'USD';
    const items = this.checkoutBasketItems();
    const itemParts = items
      .map(item => {
        const itemCurrency = item.currency?.trim() || fallbackCurrency;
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
    const totalAmount = items
      .reduce((sum, item) => sum + ((Number(item.amount) || 0) * Math.max(1, Math.trunc(Number(item.quantity) || 1))), 0);
    const currency = items.find(item => item.currency?.trim())?.currency?.trim() || fallbackCurrency;
    const optionalIds = [...this.selectedOptionalSubEventIds].map(item => item.trim()).filter(Boolean).sort(AppUtils.compareCodeUnits);
    const policyIds = [...this.acceptedPolicyIds].map(item => item.trim()).filter(Boolean).sort(AppUtils.compareCodeUnits);
    return JSON.stringify({
      pendingReason: pendingReasonOverride === undefined ? this.checkoutActionPendingReason() : pendingReasonOverride,
      slotSourceId: this.selectedSlotSourceId?.trim() || null,
      selectedDateKey: this.selectedSlotDateValue ? this.slotDateKeyFromDate(this.selectedSlotDateValue) : null,
      optionalIds,
      policyIds,
      promoCodes: [...this.appliedPromoCodes],
      itemParts,
      totalAmount: Math.round(totalAmount * 100) / 100,
      currency
    });
  }

  private checkoutBasketSnapshot(): ActivityContracts.EventCheckoutBasket | null {
    if (
      this.isReadOnlyCheckoutSummary()
      && this.checkoutBasket?.items?.some(item => item.resultState !== 'deleted')
    ) {
      return this.checkoutBasket;
    }
    if (this.checkoutBasket?.items?.some(item => !this.isInactiveCheckoutResultState(item.resultState))) {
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
    const expiresAtIso = new Date(Date.parse(slot?.startAtIso ?? dialog.record.startAtIso) - (dialog.record.pricing?.enabled && dialog.record.paymentDeadlineEnabled !== false ? (dialog.record.paymentDeadlineHours ?? 4) * 60 * 60 * 1000 : 0)).toISOString();
    const eventPricing = this.resolvePricing(
      dialog.record.pricing,
      dialog.record,
      slotId,
      slot,
      this.appliedPromoCodes,
      true
    );
    const selectedOptionalSubEvents = this.optionalSubEvents()
      .filter(subEvent => this.selectedOptionalSubEventIds.has(subEvent.id))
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

  private checkoutBasketPresentationItems(): readonly {
    id: string;
    title: string;
    meta: string;
    detail: string | null;
    amount: number;
    currency: string;
    quantity: number;
    status: string;
    pricingSummaryRows: readonly ActivityContracts.EventCheckoutPricingSummaryRow[];
  }[] {
    const groups = new Map<string, {
      order: number;
      slot: ActivityContracts.EventCheckoutBasketItem | null;
      optionals: ActivityContracts.EventCheckoutBasketItem[];
    }>();
    const standalone: Array<{
      order: number;
      item: ActivityContracts.EventCheckoutBasketItem;
    }> = [];
    const items = this.checkoutBasketItems();
    items.forEach((item, index) => {
      const groupKey = this.checkoutBasketPresentationGroupKey(item);
      if (item.kind === 'sub_event' && groupKey) {
        const group = groups.get(groupKey) ?? { order: index, slot: null, optionals: [] };
        group.order = Math.min(group.order, index);
        group.optionals.push(item);
        groups.set(groupKey, group);
        return;
      }
      if (item.kind === 'event' && groupKey) {
        const group = groups.get(groupKey) ?? { order: index, slot: null, optionals: [] };
        group.order = Math.min(group.order, index);
        group.slot = item;
        groups.set(groupKey, group);
        return;
      }
      standalone.push({ order: index, item });
    });
    const groupedItems = [...groups.values()]
      .sort((left, right) => left.order - right.order)
      .flatMap(group => this.checkoutBasketGroupedPresentationItems(group.slot, group.optionals));
    const standaloneItems = standalone
      .sort((left, right) => left.order - right.order)
      .map(entry => this.checkoutBasketPresentationItem(entry.item, []));
    return [...groupedItems, ...standaloneItems];
  }

  private checkoutBasketGroupedPresentationItems(
    slot: ActivityContracts.EventCheckoutBasketItem | null,
    optionals: readonly ActivityContracts.EventCheckoutBasketItem[]
  ): Array<{
    id: string;
    title: string;
    meta: string;
    detail: string | null;
    amount: number;
    currency: string;
    quantity: number;
    status: string;
    pricingSummaryRows: readonly ActivityContracts.EventCheckoutPricingSummaryRow[];
  }> {
    if (!slot) {
      return optionals.map(item => this.checkoutBasketPresentationItem(item, []));
    }
    return [this.checkoutBasketPresentationItem(slot, optionals)];
  }

  private checkoutBasketPresentationItem(
    item: ActivityContracts.EventCheckoutBasketItem,
    optionals: readonly ActivityContracts.EventCheckoutBasketItem[]
  ): {
    id: string;
    title: string;
    meta: string;
    detail: string | null;
    amount: number;
    currency: string;
    quantity: number;
    status: string;
    pricingSummaryRows: readonly ActivityContracts.EventCheckoutPricingSummaryRow[];
  } {
    const optionalLabels = optionals.map(optional => optional.label.trim()).filter(Boolean);
    const optionalDetail = optionalLabels.length > 0 ? `Optional: ${optionalLabels.join(', ')}` : null;
    const amount = [item, ...optionals]
      .reduce((sum, current) => sum + ((Number(current.amount) || 0) * Math.max(1, Math.trunc(Number(current.quantity) || 1))), 0);
    return {
      id: item.id,
      title: item.label,
      meta: item.detail,
      detail: optionalDetail,
      amount: Math.round(amount * 100) / 100,
      currency: item.currency || optionals.find(optional => optional.currency)?.currency || this.currency(),
      quantity: 1,
      status: item.status,
      pricingSummaryRows: [item, ...optionals].flatMap(current => current.pricingSummaryRows ?? [])
    };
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
    if (this.paymentStep || this.checkoutSessionId || this.activeCheckoutBasketItems().some(item => item.status === 'pay')) {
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

  private checkoutBasketPricingSummaryRows(): ActivityContracts.EventCheckoutPricingSummaryRow[] {
    return (this.checkoutBasketSnapshot()?.pricingSummaryRows ?? []).map(row => ({ ...row }));
  }

  private showCheckoutPricingPanel(): boolean {
    const dialog = this.dialog();
    if (!dialog) {
      return false;
    }
    return this.checkoutRecordPricingEnabled(dialog.record) || this.checkoutBasketHasPayableItems();
  }

  private showCheckoutBasketPanel(dialog: EventCheckoutDialogState): boolean {
    if (this.isReadOnlyCheckoutSummary()) {
      return this.checkoutBasketPresentationItems().length > 0;
    }
    return dialog.record.slotsEnabled === true
      || this.availableSlots().length > 0
      || this.optionalSubEvents().length > 0;
  }

  private checkoutRecordPricingEnabled(record: ActivityEventRecord): boolean {
    const slotCatalog = PricingBuilder.slotCatalogFromEventSlotTemplates(record.slotTemplates ?? []);
    return PricingBuilder.compactPricingConfig(record.pricing, {
      context: 'event',
      slotCatalog,
      allowSlotFeatures: slotCatalog.length > 0
    }).enabled === true;
  }

  private checkoutBasketHasPayableItems(): boolean {
    const basket = this.checkoutBasketSnapshot();
    if (Number(basket?.totalAmount) > 0) {
      return true;
    }
    if (this.checkoutBasketItems().some(item =>
      (Number(item.amount) || 0) * Math.max(1, Math.trunc(Number(item.quantity) || 1)) > 0
    )) {
      return true;
    }
    return this.checkoutBasketPricingSummaryRows().some(row => Number(row.amount) > 0);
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
    this.eventCheckoutSlotPickerStore.open({
      userId: dialog.userId,
      record: dialog.record,
      checkoutBasket: this.checkoutBasketSnapshot(),
      checkoutSessionId: this.checkoutSessionId,
      selectedDateKey: this.checkoutSlotPickerSelectedDateKey(),
      onSave: (basket, items) => this.applyCheckoutSlotPickerSave(basket, items, basketChangeContext)
    });
  }

  private checkoutBasketChangeContext(): {
    checkoutState: ActivityContracts.EventCheckoutState;
    pendingReason: AppConstants.ActivityPendingReason;
  } | null {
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

  private checkoutRecordAcceptedByCurrentUser(): boolean {
    const dialog = this.dialog();
    const userId = dialog?.userId.trim() ?? '';
    if (!userId) {
      return false;
    }
    return (dialog?.record.acceptedMemberUserIds ?? [])
      .some(memberUserId => memberUserId.trim() === userId);
  }

  private checkoutSlotPickerSelectedDateKey(): string | null {
    const activeItems = this.activeCheckoutBasketItems();
    const activeDateKey = this.checkoutBasket?.selectedDateKey?.slice(0, 10)
      ?? activeItems.find(item => item.selectedDateKey?.trim())?.selectedDateKey?.slice(0, 10)
      ?? null;
    if (activeItems.length > 0 && activeDateKey) {
      return activeDateKey;
    }
    const selectedDateKey = this.selectedSlotDateValue
      ? this.slotDateKeyFromDate(this.selectedSlotDateValue)
      : null;
    if (selectedDateKey && this.availableSlotDateKeySet.has(selectedDateKey)) {
      return selectedDateKey;
    }
    return this.availableSlotDateKeys()[0] ?? null;
  }

  private applyCheckoutSlotPickerSave(
    basket: ActivityContracts.EventCheckoutBasket | null,
    items: readonly ActivityContracts.EventCheckoutBasketItem[],
    basketChangeContext: {
      checkoutState: ActivityContracts.EventCheckoutState;
      pendingReason: AppConstants.ActivityPendingReason;
    } | null = null
  ): void {
    this.paymentStep = false;
    this.checkoutSessionId = null;
    this.checkoutBasket = basket ?? this.buildRuntimeBasketFromItems(items);
    this.appliedPromoCodes = this.validAppliedPromoCodes(
      this.checkoutBasket?.appliedPromoCodes ?? this.appliedPromoCodes
    );
    const activeItems = this.activeCheckoutBasketItems();
    this.selectedSlotSourceId = this.checkoutBasket?.slotSourceId
      ?? activeItems.find(item => item.slotSourceId?.trim())?.slotSourceId?.trim()
      ?? null;
    const selectedDateKey = this.checkoutBasket?.selectedDateKey
      ?? activeItems.find(item => item.selectedDateKey?.trim())?.selectedDateKey?.trim()
      ?? null;
    this.selectedSlotDateValue = selectedDateKey
      ? this.slotDateValueFromKey(selectedDateKey) ?? this.selectedSlotDateValue
      : null;
    const validOptionalIds = new Set(this.optionalSubEvents().map(item => item.id));
    this.selectedOptionalSubEventIds = new Set(
      activeItems
        .map(item => item.subEventId?.trim() ?? '')
        .filter(id => Boolean(id) && validOptionalIds.has(id))
    );
    this.checkoutBasket = this.repriceCheckoutBasketItems(activeItems) ?? this.checkoutBasket;
    if (basketChangeContext) {
      this.markCheckoutDraftBasketChanged(basketChangeContext.checkoutState, basketChangeContext.pendingReason);
    }
    this.errorMessage = '';
    const dialog = this.dialog();
    if (dialog) {
      this.openCheckoutReviewEditorShell(dialog);
      void this.persistCheckoutDraft(
        false,
        basketChangeContext?.pendingReason ?? null,
        basketChangeContext?.checkoutState ?? 'draft',
        basketChangeContext !== null
      ).catch(error => {
        this.setCheckoutErrorMessage(dialog, error, 'Unable to update checkout pricing.');
      });
    }
  }

  private markCheckoutDraftBasketChanged(
    checkoutState: ActivityContracts.EventCheckoutState,
    pendingReason: AppConstants.ActivityPendingReason
  ): void {
    const dialog = this.dialog();
    if (!dialog) {
      return;
    }
    const draft = this.checkoutDraftStore.read(dialog.userId, dialog.record.id);
    if (!draft) {
      return;
    }
    this.checkoutDraftStore.save({
      ...draft,
      checkoutState,
      pendingReason,
      basketChanged: true,
      updatedAtMs: Date.now()
    });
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
    const item = this.activeCheckoutBasketItems().find(current => current.id === normalizedItemId);
    if (!item) {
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
      onConfirm: async () => this.removeCheckoutBasketItem(normalizedItemId)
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

  private async removeCheckoutBasketItem(itemId: string): Promise<void> {
    const normalizedItemId = itemId.trim();
    const dialog = this.dialog();
    if (!dialog || !normalizedItemId) {
      return;
    }
    const activeItems = this.activeCheckoutBasketItems();
    const previousSelectedDateKey = this.checkoutBasket?.selectedDateKey
      ?? activeItems.find(item => item.selectedDateKey?.trim())?.selectedDateKey?.trim()
      ?? null;
    const previousExpiresAtIso = this.checkoutBasket?.expiresAtIso
      ?? activeItems.find(item => item.expiresAtIso?.trim())?.expiresAtIso?.trim()
      ?? null;
    const item = activeItems.find(current => current.id === normalizedItemId);
    const removedGroupKey = item ? this.checkoutBasketPresentationGroupKey(item) : '';
    const remainingItems = activeItems
      .filter(item => item.id !== normalizedItemId)
      .filter(item => !removedGroupKey || this.checkoutBasketPresentationGroupKey(item) !== removedGroupKey);
    const basketChangeContext = this.checkoutBasketChangeContext();
    this.resetCheckoutSubmissionForEdit();
    this.checkoutBasket = this.buildRuntimeBasketFromItems(remainingItems);
    this.selectedSlotSourceId = remainingItems[0]?.slotSourceId ?? null;
    const savedBasket = await this.eventsService.saveCheckoutBasket(this.buildCheckoutRequest({
      checkoutState: 'draft',
      pendingReason: null
    }));
    this.checkoutBasket = savedBasket ?? this.checkoutBasket;
    if (remainingItems.length === 0) {
      this.selectedSlotSourceId = null;
      this.selectedOptionalSubEventIds = new Set<string>();
      this.checkoutBasket = null;
      this.saveEmptyCheckoutDraft(dialog, previousSelectedDateKey, previousExpiresAtIso);
      if (basketChangeContext) {
        this.markCheckoutDraftBasketChanged(basketChangeContext.checkoutState, basketChangeContext.pendingReason);
      }
      this.openCheckoutReviewEditorShell(dialog);
      return;
    }
    await this.persistCheckoutDraft(false, null, 'draft');
    if (basketChangeContext) {
      this.markCheckoutDraftBasketChanged(basketChangeContext.checkoutState, basketChangeContext.pendingReason);
    }
  }

  private saveEmptyCheckoutDraft(
    dialog: EventCheckoutDialogState,
    selectedDateKey: string | null,
    expiresAtIso: string | null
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
      checkoutState: 'draft',
      lineItems: [],
      totalAmount: 0,
      currency: dialog.record.pricing?.currency?.trim() || 'USD',
      checkoutSessionId: null,
      expiresAtIso,
      pendingReason: null,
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
    const lineItems = this.lineItemsFromBasketItems(items);
    const totalAmount = this.totalAmountFromLineItems(lineItems);
    const currency = items.find(item => item.currency)?.currency ?? dialog.record.pricing?.currency ?? 'USD';
    const state = this.currentCheckoutState(totalAmount);
    return {
      userId: dialog.userId,
      sourceId: dialog.record.id,
      status: state,
      items: items.map(item => ({ ...item, status: state })),
      pricingSummaryRows: this.aggregatePricingSummaryRows(items.flatMap(item => item.pricingSummaryRows ?? []), currency),
      lineItems,
      totalAmount,
      currency,
      slotSourceId: items[0]?.slotSourceId ?? null,
      selectedDateKey: items[0]?.selectedDateKey ?? null,
      checkoutSessionId: this.checkoutSessionId,
      expiresAtIso: items.find(item => item.expiresAtIso)?.expiresAtIso ?? null,
      appliedPromoCodes: [...this.appliedPromoCodes]
    };
  }

  private lineItemsFromBasketItems(
    items: readonly ActivityContracts.EventCheckoutBasketItem[]
  ): ActivityContracts.EventCheckoutLineItem[] {
    return items.map(item => ({
      id: item.id,
      kind: item.kind,
      label: item.label,
      detail: item.detail,
      amount: Math.round((Number(item.amount) || 0) * Math.max(1, Math.trunc(Number(item.quantity) || 1)) * 100) / 100,
      currency: item.currency
    }));
  }

  private totalAmountFromLineItems(items: readonly ActivityContracts.EventCheckoutLineItem[]): number {
    return Math.round(items.reduce((sum, item) => sum + (Number(item.amount) || 0), 0) * 100) / 100;
  }

  private aggregatePricingSummaryRows(rows: readonly ActivityContracts.EventCheckoutPricingSummaryRow[], fallbackCurrency: string): ActivityContracts.EventCheckoutPricingSummaryRow[] {
    const grouped = new Map<string, ActivityContracts.EventCheckoutPricingSummaryRow>();
    for (const row of rows) {
      const label = `${row.label ?? ''}`.trim();
      if (!label) {
        continue;
      }
      const detail = `${row.detail ?? ''}`.trim();
      const amount = Number.isFinite(row.amount) ? Number(row.amount) : null;
      const currency = `${row.currency ?? fallbackCurrency ?? 'USD'}`.trim() || 'USD';
      const key = `${row.key || label}::${detail}::${amount ?? 'none'}::${currency}`;
      PricingBuilder.appendPricingSummaryRow(grouped, row, key, label, detail, amount, currency);
    }
    return [...grouped.values()];
  }

  protected totalAmount(): number {
    return this.checkoutBasketSnapshot()?.totalAmount
      ?? Math.round(this.lineItems().reduce((sum, item) => sum + (Number(item.amount) || 0), 0) * 100) / 100;
  }

  protected showCancellationPolicyCard(): boolean {
    if (this.totalAmount() <= 0) {
      return false;
    }
    const dialog = this.dialog();
    if (!dialog) {
      return false;
    }
    const policy = PricingBuilder.compactPricingConfig(dialog.record.pricing, {
      context: 'event',
      slotCatalog: PricingBuilder.slotCatalogFromEventSlotTemplates(dialog.record.slotTemplates ?? []),
      allowSlotFeatures: (dialog.record.slotTemplates?.length ?? 0) > 0
    }).cancellationPolicy;
    return policy.enabled && policy.rules.length > 0;
  }

  protected cancellationPreview(): CancellationPreview | null {
    const dialog = this.dialog();
    if (!dialog || this.totalAmount() <= 0) {
      return null;
    }
    const policy = PricingBuilder.compactPricingConfig(dialog.record.pricing, {
      context: 'event',
      slotCatalog: PricingBuilder.slotCatalogFromEventSlotTemplates(dialog.record.slotTemplates ?? []),
      allowSlotFeatures: (dialog.record.slotTemplates?.length ?? 0) > 0
    }).cancellationPolicy;
    if (!policy.enabled || policy.rules.length === 0) {
      return null;
    }

    const startAtIso = this.selectedSlot()?.startAtIso ?? dialog.record.startAtIso;
    if (!startAtIso) {
      return null;
    }
    const applicableRule = this.resolveApplicableCancellationRule(policy.rules, startAtIso);
    if (!applicableRule) {
      return {
        refundAmount: 0,
        refundLabel: 'no.refund.right.now',
        note: 'The selected booking is already inside the last reimbursement window.'
      };
    }

    const refundAmount = this.calculateCancellationRefundAmount(applicableRule, this.totalAmount());
    return {
      refundAmount,
      refundLabel: refundAmount > 0
        ? `${PricingBuilder.formatMoney(refundAmount, this.currency())} refundable right now`
        : 'no.refund.right.now',
      note: this.describeCancellationRule(applicableRule)
    };
  }

  protected cancellationRules(): ContractTypes.PricingCancellationRule[] {
    const dialog = this.dialog();
    if (!dialog) {
      return [];
    }
    const policy = PricingBuilder.compactPricingConfig(dialog.record.pricing, {
      context: 'event',
      slotCatalog: PricingBuilder.slotCatalogFromEventSlotTemplates(dialog.record.slotTemplates ?? []),
      allowSlotFeatures: (dialog.record.slotTemplates?.length ?? 0) > 0
    }).cancellationPolicy;
    return policy.rules;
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
    return this.checkoutBasketSnapshot()?.currency
      ?? this.lineItems().find(item => item.currency)?.currency
      ?? this.dialog()?.record.pricing?.currency
      ?? 'USD';
  }

  protected continueLabel(): string {
    const dialog = this.dialog();
    if (!dialog) {
      return 'continue';
    }
    if (this.checkoutTargetUnavailable()) {
      return 'status.unavailable';
    }
    if (this.checkoutUpdateStepActive()) {
      return 'update';
    }
    if (this.paymentStep) {
      return this.cashOnly()
        ? 'event.editor.payment.cash.confirm'
        : 'payment';
    }
    if (this.checkoutPaymentReviewStarted()) {
      return this.hasCheckoutSelectionChanges() ? 'update' : 'continue';
    }
    const pendingReason = this.checkoutActionPendingReason();
    if (pendingReason) {
      if (this.hasCheckoutSelectionChanges()) {
        return 'update';
      }
      return pendingReason === 'waitlist' ? 'waiting.list' : 'event.editor.checkout.waiting.approval';
    }
    return 'join.resource';
  }

  protected busyLabel(): string {
    const dialog = this.dialog();
    if (!dialog) {
      return 'working';
    }
    if (this.checkoutUpdateStepActive()) {
      return 'updating';
    }
    if (this.paymentStep) {
      return this.cashOnly()
        ? 'event.editor.payment.cash.confirming'
        : 'event.checkout.paying';
    }
    if (this.checkoutPaymentReviewStarted()) {
      return this.hasCheckoutSelectionChanges() ? 'updating' : 'continuing';
    }
    const pendingReason = this.checkoutActionPendingReason();
    if (pendingReason) {
      return this.hasCheckoutSelectionChanges() ? 'updating' : 'continuing';
    }
    if (this.shouldAwaitApprovalBeforePayment() || this.isWaitingListSelection()) {
      return dialog.busyConfirmLabel;
    }
    if (this.totalAmount() > 0) {
      return 'Join...';
    }
    return dialog.busyConfirmLabel;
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
      : this.checkoutContinueLabel(footerState);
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
    const selectionChanged = Boolean(dialog) && (
      updateStepActive
      || this.checkoutSelectionSignature(pendingReason) !== this.checkoutBaselineSignature
    );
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

  private checkoutContinueLabel(state: CheckoutFooterDecisionState): string {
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
    if (!state.dialog) {
      return this.i18n.translate('working');
    }
    if (state.updateStepActive) {
      return this.i18n.translate('updating');
    }
    if (this.paymentStep) {
      return this.cashOnly()
        ? 'event.editor.payment.cash.confirming'
        : 'event.checkout.paying';
    }
    if (state.paymentReviewStarted) {
      return state.selectionChanged ? 'updating' : 'continuing';
    }
    if (state.pendingReason) {
      return state.selectionChanged ? this.i18n.translate('updating') : this.i18n.translate('continuing');
    }
    if (this.shouldAwaitApprovalBeforePaymentForAmount(state.totalAmount) || this.isWaitingListSelection()) {
      return state.dialog.busyConfirmLabel;
    }
    if (state.totalAmount > 0) {
      return 'Join...';
    }
    return state.dialog.busyConfirmLabel;
  }

  private checkoutConfirmPalette(state?: CheckoutFooterDecisionState): AppMenuPalette {
    const footerState = state ?? this.checkoutFooterDecisionState();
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
    if (this.activeCheckoutBasketItems().some(item => item.status === 'pay')) {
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
      || this.activeCheckoutBasketItems().some(item => lifecycleStates.includes(item.status));
  }

  private checkoutDraftHasStarted(): boolean {
    return this.currentCheckoutDraft() !== null;
  }

  private checkoutPaymentReviewStarted(): boolean {
    if (this.checkoutUpdateStepActive()) {
      return false;
    }
    if (this.paymentStep || this.totalAmount() <= 0) {
      return false;
    }
    if (!this.checkoutPaymentReviewStateActive() && this.checkoutActionPendingReason()) {
      return false;
    }
    return this.checkoutPaymentReviewStateActive();
  }

  private checkoutPaymentReviewStateActive(): boolean {
    const draft = this.currentCheckoutDraft();
    const checkoutStates: ActivityContracts.EventCheckoutState[] = ['confirmed', 'approved', 'pay'];
    return Boolean(draft?.checkoutState && checkoutStates.includes(draft.checkoutState))
      || Boolean(this.checkoutBasket?.status && checkoutStates.includes(this.checkoutBasket.status))
      || this.activeCheckoutBasketItems().some(item => checkoutStates.includes(item.status))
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
    if (this.busy || !this.showCheckoutLifecycleCancel()) {
      return;
    }
    this.confirmationDialogStore.open({
      title: `${this.checkoutLifecycleCancelLabel()}?`,
      message: this.dialog()?.record.title ?? 'checkout',
      warningMessage: this.checkoutLifecycleCancelWarning(),
      cancelLabel: 'back',
      confirmLabel: this.checkoutLifecycleCancelLabel(),
      busyConfirmLabel: 'Cancelling...',
      confirmTone: 'danger',
      confirmPalette: 'danger',
      failureMessage: 'checkout.cancel.error',
      onConfirm: async () => this.cancelCheckoutLifecycle()
    });
  }

  private async cancelCheckoutLifecycle(): Promise<void> {
    const dialog = this.dialog();
    if (!dialog || this.activeCheckoutBasketItems().some(item => item.status === 'pay')) {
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
    this.checkoutDraftStore.clear(dialog.userId, dialog.record.id);
    this.paymentStep = false;
    this.checkoutSessionId = null;
    this.checkoutBasket = null;
    this.selectedSlotSourceId = null;
    this.selectedOptionalSubEventIds = new Set<string>();
    this.closeCheckoutDialog();
  }

  private async persistCheckoutLifecycleState(
    checkoutState: ActivityContracts.EventCheckoutState,
    resultState: ActivityContracts.EventCheckoutResultState,
    pendingReason: AppConstants.ActivityPendingReason = null
  ): Promise<void> {
    const basket = this.checkoutBasketSnapshot();
    if (!basket?.items?.length) {
      return;
    }
    if (this.runtimeCheckoutBasketExists()) {
      await this.eventsService.updateCheckoutBasketState(this.buildCheckoutStateChangeRequest(
        checkoutState,
        resultState,
        pendingReason,
        this.checkoutSessionId
      ));
      return;
    }
    await this.eventsService.saveCheckoutBasket(this.buildCheckoutRequest({
      checkoutState,
      resultState,
      pendingReason
    }));
  }

  private async markCheckoutFailed(): Promise<void> {
    try {
      await this.persistCheckoutLifecycleState(
        this.currentCheckoutState(this.totalAmount()),
        'failed',
        this.checkoutDecisionPendingReason()
      );
    } catch {
      // Keep the local draft visible; the next successful sync can repair the runtime state.
    }
  }

  private successfulCheckoutLifecycleState(paymentSessionId: string | null): ActivityContracts.EventCheckoutState {
    if (paymentSessionId || this.checkoutSessionId || this.totalAmount() > 0) {
      return 'pay';
    }
    if (this.isApprovedAfterOwnerReview()) {
      return 'approved';
    }
    return 'confirmed';
  }

  private resetCheckoutSubmissionForEdit(): void {
    const dialog = this.dialog();
    if (this.activeCheckoutBasketItems().some(item => item.status === 'pay')) {
      return;
    }
    this.paymentStep = false;
    this.checkoutSessionId = null;
    if (dialog) {
      this.checkoutDraftStore.clear(dialog.userId, dialog.record.id);
    }
    if (!this.checkoutBasket) {
      return;
    }
    this.checkoutBasket = {
      ...this.checkoutBasket,
      status: 'draft',
      checkoutSessionId: null,
      items: this.checkoutBasket.items.map(item => this.isInactiveCheckoutResultState(item.resultState)
        ? item
        : {
            ...item,
            status: 'draft',
            resultState: 'pending',
            checkoutSessionId: null
          })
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
    if (!this.canContinue()) {
      return;
    }
    if (this.checkoutPaymentReviewStarted()) {
      void this.continuePaymentReviewCheckout();
      return;
    }
    if (this.isUnchangedPendingCheckout()) {
      this.closeCheckoutDialog();
      return;
    }
    const label = this.continueLabel();
    this.confirmationDialogStore.open({
      title: this.paymentStep
        ? 'event.checkout.payment.confirm.title'
        : label === 'join.resource' ? 'event.checkout.join.confirm.title'
        : label === 'update' ? 'event.checkout.update.confirm.title'
        : this.checkoutActionPendingReason() === 'waitlist' ? 'event.checkout.waitlist.confirm.title'
        : this.checkoutActionPendingReason() === 'approval' ? 'event.checkout.request.confirm.title'
        : 'event.checkout.continue.confirm.title',
      message: this.dialog()?.record.title ?? 'checkout',
      warningMessage: this.checkoutConfirmWarningMessage(),
      cancelLabel: 'back',
      confirmLabel: label,
      busyConfirmLabel: this.busyLabel(),
      confirmTone: 'accent',
      confirmPalette: this.checkoutConfirmPalette(),
      showClose: true,
      failureMessage: this.dialog()?.failureMessage ?? 'Unable to continue checkout.',
      onConfirm: async () => this.submit()
    });
  }

  private async continuePaymentReviewCheckout(): Promise<void> {
    const dialog = this.dialog();
    if (!dialog || this.busy || !this.checkoutPaymentReviewStarted()) {
      return;
    }
    if (!this.hasCheckoutSelectionChanges()) {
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
      await dialog.onSubmit(this.buildSelection(null, true, {
        checkoutState: 'confirmed',
        pendingReason: null,
        includeBasketPayload: true
      }));
      await this.persistCheckoutDraft(false, null, 'confirmed');
      this.refreshCheckoutBaseline();
    } catch (error) {
      this.paymentStep = false;
      this.setCheckoutErrorMessage(dialog, error, dialog.failureMessage);
    } finally {
      this.busy = false;
      this.checkoutBusyActionId = null;
      this.switchCheckoutReviewPhase();
    }
  }

  private checkoutConfirmWarningMessage(): string {
    if (this.checkoutUpdateStepActive()) {
      return 'The updated basket will be saved before continuing.';
    }
    if (this.checkoutPaymentReviewStarted() && this.hasCheckoutSelectionChanges()) {
      return 'The updated basket will be saved before returning to payment.';
    }
    if (this.checkoutActionPendingReason() && this.hasCheckoutSelectionChanges()) {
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
    if (footerState.pendingReason && !footerState.selectionChanged) {
      return false;
    }
    if (footerState.targetUnavailable) {
      return false;
    }
    if (this.requiresSlotSelection() && this.checkoutBasketItems().length === 0) {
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
    this.selectedPaymentMethodRef.set({ ...paymentMethod });
    const dialog = this.dialog();
    if (dialog) this.openCheckoutReviewEditorShell(dialog);
  }

  private selectedPaymentMethodReconnectRequired(): boolean {
    const selectedProvider = `${this.selectedPaymentMethodRef()?.provider ?? ''}`.trim().toLowerCase();
    const activeProvider = `${this.deploymentConfiguration.paymentProviderId() ?? ''}`.trim().toLowerCase();
    return Boolean(selectedProvider && activeProvider && selectedProvider !== activeProvider);
  }

  private currentCheckoutState(
    _totalAmount?: number,
    pendingReasonOverride?: AppConstants.ActivityPendingReason
  ): ActivityContracts.EventCheckoutState {
    if (this.activeCheckoutBasketItems().some(item => item.status === 'pay')) {
      return 'pay';
    }
    if (this.activeCheckoutBasketItems().some(item => item.status === 'waiting')) {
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
    return this.shouldAwaitApprovalBeforePaymentForAmount(this.totalAmount());
  }

  private shouldAwaitApprovalBeforePaymentForAmount(_totalAmount: number): boolean {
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

  private isUnchangedPendingCheckout(): boolean {
    return this.checkoutActionPendingReason() !== null && !this.hasCheckoutSelectionChanges();
  }

  private checkoutUpdateStepActive(): boolean {
    return this.checkoutDraftBasketChanged();
  }

  private checkoutEditorPhase(): 'review' | 'payment' {
    return this.isReadOnlyCheckoutSummary() || (this.paymentStep && !this.checkoutUpdateStepActive())
      ? 'payment'
      : 'review';
  }

  private hasCheckoutSelectionChanges(): boolean {
    return this.checkoutDraftBasketChanged()
      || this.checkoutSelectionSignature() !== this.checkoutBaselineSignature;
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
    return this.activeCheckoutBasketItems().some(item => pendingStates.includes(item.status));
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
    if (this.checkoutSessionId || this.activeCheckoutBasketItems().some(item => item.status === 'pay')) {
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
    const activeUserId = dialog.userId.trim();
    const slot = this.checkoutActivityEventSlot(dialog, result);
    const startAtIso = slot?.startAtIso ?? record.startAtIso;
    const endAtIso = slot?.endAtIso ?? record.endAtIso ?? startAtIso;
    const acceptedMemberUserIds = this.uniqueCheckoutUserIds([
      ...(record.acceptedMemberUserIds ?? []),
      activeUserId
    ]);
    const pendingMemberUserIds = this.uniqueCheckoutUserIds(record.pendingMemberUserIds ?? [])
      .filter(userId => userId !== activeUserId);
    const invitedMemberUserIds = this.uniqueCheckoutUserIds(record.invitedMemberUserIds ?? [])
      .filter(userId => userId !== activeUserId);
    const pendingRequestMemberUserIds = this.uniqueCheckoutUserIds(record.pendingRequestMemberUserIds ?? [])
      .filter(userId => userId !== activeUserId);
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
      userId: activeUserId || record.userId,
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
      || this.activeCheckoutBasketItems().find(item => item.slotSourceId?.trim())?.slotSourceId?.trim()
      || '';
    const slots = [
      ...this.availableSlotsCache,
      ...(dialog.record.upcomingSlots ?? []),
      ...(dialog.record.nextSlot ? [dialog.record.nextSlot] : [])
    ];
    if (slotSourceId) {
      const direct = slots.find(slot => slot.id === slotSourceId);
      if (direct) {
        return direct;
      }
    }
    const selectedDateKey = this.checkoutSlotPickerSelectedDateKey();
    return selectedDateKey
      ? slots.find(slot => this.slotDateKeyFromIso(slot.startAtIso) === selectedDateKey) ?? null
      : null;
  }

  private uniqueCheckoutUserIds(userIds: readonly string[]): string[] {
    return [...new Set(userIds.map(userId => userId.trim()).filter(Boolean))];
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
      || (Math.max(0, Math.trunc(Number(capacityTotal) || 0)) > 0
        && Math.max(0, Math.trunc(Number(acceptedMembers) || 0)) >= Math.max(0, Math.trunc(Number(capacityTotal) || 0)));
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
    const dialog = this.dialog();
    if (!dialog || !this.canContinue()) {
      return;
    }
    if (this.checkoutTargetUnavailable()) {
      this.errorMessage = 'checkout.availability.error';
      throw new Error(this.errorMessage);
    }
    const pendingActionReason = this.checkoutActionPendingReason();
    const selectionChanged = this.hasCheckoutSelectionChanges();
    if (pendingActionReason && !selectionChanged) {
      this.closeCheckoutDialog();
      return;
    }
    if (this.checkoutUpdateStepActive()) {
      this.busy = true;
      this.checkoutBusyActionId = 'checkout-confirm';
      this.errorMessage = '';
      try {
        const draft = this.currentCheckoutDraft();
        const pendingReason = draft?.pendingReason ?? this.checkoutDecisionPendingReason();
        const checkoutState = draft?.checkoutState ?? this.currentCheckoutState(this.totalAmount(), pendingReason);
        this.checkoutSessionId = null;
        await this.syncRuntimeCheckoutBasket(checkoutState, pendingReason, true);
        await this.persistCheckoutDraft(false, pendingReason, checkoutState, false);
        this.refreshCheckoutBaseline();
        this.paymentStep = false;
        this.openCheckoutReviewEditorShell(dialog);
      } catch (error) {
        this.setCheckoutErrorMessage(dialog, error, dialog.failureMessage);
        throw new Error(this.errorMessage);
      } finally {
        this.busy = false;
        this.checkoutBusyActionId = null;
      }
      return;
    }
    let keepCheckoutReviewOpen = false;
    if (!this.paymentStep && (pendingActionReason || this.shouldAwaitApprovalBeforePayment() || this.isWaitingListSelection())) {
      this.busy = true;
      this.checkoutBusyActionId = 'checkout-confirm';
      this.errorMessage = '';
      try {
        const pendingReason = pendingActionReason ?? this.pendingReasonForJoinRequest();
        const checkoutState: ActivityContracts.EventCheckoutState = pendingReason === 'approval'
          ? 'approval-pending'
          : pendingReason === 'waitlist'
            ? 'waiting'
          : 'confirmed';
        await dialog.onSubmit(this.buildSelection(null, false, {
          checkoutState,
          pendingReason,
          // The join write is the authoritative persistence boundary. A basket
          // assembled in this popup may only exist in the local draft store, so
          // its presence must not suppress the physical basket payload.
          includeBasketPayload: true
        }));
        await this.persistCheckoutDraft(false, pendingReason, checkoutState);
        this.refreshCheckoutBaseline();
        keepCheckoutReviewOpen = pendingReason === 'waitlist';
        if (!keepCheckoutReviewOpen) {
          this.closeCheckoutDialog();
        }
      } catch (error) {
        this.setCheckoutErrorMessage(dialog, error, dialog.failureMessage);
        throw new Error(this.errorMessage);
      } finally {
        this.busy = false;
        this.checkoutBusyActionId = null;
        if (keepCheckoutReviewOpen && this.dialog()?.id === dialog.id) {
          this.paymentStep = false;
          this.openCheckoutReviewEditorShell(dialog);
        }
      }
      return;
    }
    if (!this.paymentStep && this.totalAmount() > 0) {
      this.busy = true;
      this.checkoutBusyActionId = 'checkout-confirm';
      this.errorMessage = '';
      this.paymentStep = true;
      this.switchCheckoutReviewPhase();
      try {
        this.checkoutSessionId = null;
        await this.persistCheckoutDraft(true, null, 'confirmed', false, {
          submitPendingMembership: true
        });
        this.refreshCheckoutBaseline();
      } catch (error) {
        this.paymentStep = false;
        this.setCheckoutErrorMessage(dialog, error, dialog.failureMessage);
        throw new Error(this.errorMessage);
      } finally {
        this.busy = false;
        this.checkoutBusyActionId = null;
        this.switchCheckoutReviewPhase();
      }
      return;
    }

    if (this.cashOnly()) {
      this.busy = true;
      this.checkoutBusyActionId = 'checkout-confirm';
      this.errorMessage = '';
      try {
        await dialog.onSubmit(this.buildSelection(null, true, {
          checkoutState: 'confirmed',
          pendingReason: null,
          includeBasketPayload: true
        }));
        this.clearCheckoutDraft();
        this.closeCheckoutDialog();
      } catch (error) {
        this.setCheckoutErrorMessage(dialog, error, dialog.failureMessage);
        this.applyCheckoutPaymentProviderChange(error);
        throw new Error(this.errorMessage);
      } finally {
        this.busy = false;
        this.checkoutBusyActionId = null;
      }
      return;
    }

    this.busy = true;
    this.checkoutBusyActionId = 'checkout-confirm';
    this.errorMessage = '';
    let providerWindow: Window | null = null;
    try {
      const memberDelta = this.checkoutSuccessMemberDelta();
      const paymentRequest = this.buildCheckoutStateChangeRequest(
        'pay',
        'succeeded',
        null,
        null
      );
      const expectedProvider = `${this.deploymentConfiguration.paymentProviderId() ?? ''}`.trim().toLowerCase();
      let joinResult = await this.eventsService.payEventCheckout(paymentRequest, expectedProvider);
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
        joinResult = await this.eventsService.payEventCheckout(
          {
            ...paymentRequest,
            checkoutSessionId: this.checkoutSessionId
          },
          expectedProvider
        );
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
    } catch (error) {
      this.setCheckoutErrorMessage(dialog, error, dialog.failureMessage);
      this.applyCheckoutPaymentProviderChange(error);
      throw new Error(this.errorMessage);
    } finally {
      this.paymentAuthorization.closeProviderWindow(providerWindow);
      this.busy = false;
      this.checkoutBusyActionId = null;
    }
  }

  private cashOnly(): boolean {
    return !`${this.deploymentConfiguration.paymentProviderId() ?? ''}`.trim();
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

  protected trackLineItem(_index: number, item: ActivityContracts.EventCheckoutLineItem): string {
    return item.id;
  }

  protected trackPolicy(_index: number, item: ContractTypes.EventPolicyDTO): string {
    return item.id;
  }

  protected trackOptionalSubEvent(_index: number, item: ContractTypes.SubEventDTO): string {
    return item.id;
  }

  protected trackSlot(_index: number, item: ContractTypes.EventSlotOccurrenceDTO): string {
    return item.id;
  }

  private initializeDialogState(dialog: EventCheckoutDialogState): void {
    this.selectedPaymentMethodRef.set(dialog.paymentMethod ? { ...dialog.paymentMethod } : null);
    this.rebuildSlotCaches(dialog.record.upcomingSlots ?? []);
    const firstSlot = dialog.record.upcomingSlots?.[0] ?? null;
    const draft = this.checkoutDraftStore.read(dialog.userId, dialog.record.id);
    const validOptionalIds = new Set(this.optionalSubEvents().map(item => item.id));
    const policies = this.policies();
    const validPolicyIds = new Set(policies.map(item => item.id));
    const requiredPolicyIds = policies
      .filter(item => item.required !== false)
      .map(item => item.id)
      .filter(Boolean);
    const validSlotIds = new Set(this.availableSlots().map(item => item.id));
    this.selectedSlotSourceId = draft?.slotSourceId && validSlotIds.has(draft.slotSourceId)
      ? draft.slotSourceId
      : null;
    const selectedSlot = this.selectedSlotSourceId
      ? this.availableSlots().find(item => item.id === this.selectedSlotSourceId) ?? null
      : null;
    this.selectedSlotDateValue = selectedSlot
      ? this.slotDateValueFromIso(selectedSlot.startAtIso)
      : (draft?.selectedDateKey ? this.slotDateValueFromKey(draft.selectedDateKey) : null)
        ?? (firstSlot ? this.slotDateValueFromIso(firstSlot.startAtIso) : null);
    this.slotPageIndex = 0;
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
    if (dialog.hasPreloadedCheckoutBasket && this.hasVisibleCheckoutItems(dialog.preloadedCheckoutBasket?.items)) {
      this.checkoutBasket = ActivityEventDetailDTO.cloneCheckoutBasket(dialog.preloadedCheckoutBasket);
      this.appliedPromoCodes = this.validAppliedPromoCodes(this.checkoutBasket?.appliedPromoCodes ?? []);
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
    const firstSlotSourceId = basket.items.find(item => item.slotSourceId?.trim())?.slotSourceId?.trim() ?? null;
    const validSlotIds = new Set(this.availableSlots().map(item => item.id));
    this.selectedSlotSourceId = firstSlotSourceId && validSlotIds.has(firstSlotSourceId)
      ? firstSlotSourceId
      : this.selectedSlotSourceId;
    const validOptionalIds = new Set(this.optionalSubEvents().map(item => item.id));
    this.selectedOptionalSubEventIds = new Set(
      basket.items
        .map(item => item.subEventId?.trim() ?? '')
        .filter(id => Boolean(id) && validOptionalIds.has(id))
    );
    this.checkoutBasket = dialog.readOnlySummary ? basket : this.repriceCheckoutBasketItems(basket.items) ?? basket;
    const selectedDateKey = basket.selectedDateKey
      ?? basket.items.find(item => item.selectedDateKey?.trim())?.selectedDateKey
      ?? null;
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
    const activeItems = (items ?? []).filter(item => !this.isInactiveCheckoutResultState(item.resultState));
    return activeItems.length > 0 && activeItems.every(item => this.isImplicitMainEventBasketItem(dialog, item));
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
    this.availableSlotDateEntriesCache = [];
    this.availableSlotDateKeySet = new Set<string>();
    this.selectedSlotSourceId = null;
    this.selectedSlotDateValue = null;
    this.slotPageIndex = 0;
    this.selectedOptionalSubEventIds = new Set<string>();
    this.acceptedPolicyIds = new Set<string>();
    this.appliedPromoCodes = [];
    this.validatedPromoCodeDefinitions.clear();
    this.promoCodePopupOpen.set(false);
    this.paymentStep = false;
    this.checkoutSessionId = null;
    this.checkoutBasket = null;
    this.checkoutBaselineSignature = '';
    this.checkoutBaselinePendingReason = null;
    this.busy = false;
    this.checkoutBusyActionId = null;
    this.errorMessage = '';
  }

  private buildSelection(
    paymentSessionId: string | null,
    bookingConfirmed = true,
    options: {
      checkoutState?: ActivityContracts.EventCheckoutState;
      resultState?: ActivityContracts.EventCheckoutResultState;
      pendingReason?: AppConstants.ActivityPendingReason;
      includeBasketPayload?: boolean;
    } = {}
  ): ActivityContracts.EventCheckoutSelection {
    const dialog = this.dialog();
    if (!dialog) {
      throw new Error('Checkout session is not available.');
    }
    const pendingReason = options.pendingReason === undefined
      ? (bookingConfirmed === false ? this.pendingReasonForJoinRequest() : null)
      : options.pendingReason;
    const checkoutState = options.checkoutState
      ?? this.currentCheckoutState(this.totalAmount(), pendingReason);
    const includeBasketPayload = options.includeBasketPayload !== false;
    return {
      sourceId: dialog.record.id,
      slotSourceId: this.selectedSlotSourceId,
      optionalSubEventIds: [...this.selectedOptionalSubEventIds],
      assetSelections: [],
      acceptedPolicyIds: [...this.acceptedPolicyIds],
      appliedPromoCodes: [...this.appliedPromoCodes],
      ...(includeBasketPayload ? {
        basketItems: this.checkoutBasketItems(checkoutState, options.resultState),
        pricingSummaryRows: this.checkoutBasketPricingSummaryRows()
      } : {}),
      checkoutState,
      lineItems: this.lineItems(),
      totalAmount: this.totalAmount(),
      currency: this.currency(),
      paymentSessionId,
      bookingConfirmed,
      pendingReason
    };
  }

  private buildCheckoutRequest(options: {
    checkoutState?: ActivityContracts.EventCheckoutState;
    resultState?: ActivityContracts.EventCheckoutResultState;
    pendingReason?: AppConstants.ActivityPendingReason;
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
    return {
      userId: dialog.userId,
      sourceId: dialog.record.id,
      slotSourceId: this.selectedSlotSourceId,
      optionalSubEventIds: [...this.selectedOptionalSubEventIds],
      assetSelections: [],
      acceptedPolicyIds: [...this.acceptedPolicyIds],
      appliedPromoCodes: [...this.appliedPromoCodes],
      basketItems: this.checkoutBasketItems(checkoutState, options.resultState),
      pricingSummaryRows: this.checkoutBasketPricingSummaryRows(),
      checkoutState,
      lineItems: this.lineItems(),
      totalAmount: this.totalAmount(),
      currency: this.currency(),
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
    const slotCatalog = PricingBuilder.slotCatalogFromEventSlotTemplates(record.slotTemplates ?? []);
    const vipOffer = useVipOffer ? this.vipPricingOffer() : null;
    const normalized = PricingBuilder.compactPricingConfig(vipOffer ?? pricing, {
      context: 'event',
      slotCatalog,
      allowSlotFeatures: slotCatalog.length > 0
    });
    if (!normalized.enabled) {
      return {
        amount: 0,
        currency: normalized.currency || 'USD',
        rows: []
      };
    }

    const currency = normalized.currency || 'USD';
    const vipAudience = normalized.audience.enabled && vipOffer !== null;
    const vipPrice = vipAudience ? normalized.audience.vipPrice : null;
    const previewBase = vipPrice ?? (normalized.slotPricingEnabled && slotId
      ? normalized.slotOverrides.find(item => item.slotId === slotId)?.price ?? normalized.basePrice
      : normalized.basePrice);
    const rows: ActivityContracts.EventCheckoutPricingSummaryRow[] = [{
      key: normalized.slotPricingEnabled && slotId ? `base:${slotId}` : 'base',
      label: vipPrice !== null ? 'VIP price' : normalized.slotPricingEnabled && slotId ? 'Slot base price' : 'Base price',
      detail: null,
      amount: previewBase,
      currency,
      multiplier: 1
    }];
    const capacityFilledPercent = record.capacityTotal > 0
      ? Math.round((record.acceptedMembers / record.capacityTotal) * 100)
      : 0;
    const hoursUntilStart = this.resolveHoursUntilStart(slot?.startAtIso ?? record.startAtIso);

    let nextPrice = previewBase;
    if (!vipAudience && (normalized.mode === 'demand-based' || normalized.mode === 'hybrid') && normalized.demandRulesEnabled) {
      for (const rule of normalized.demandRules) {
        if (!this.matchesDemandRule(rule, capacityFilledPercent, slotId)) {
          continue;
        }
        const previousPrice = nextPrice;
        nextPrice = this.applyPricingAction(nextPrice, rule.action);
        rows.push({
          key: `demand:${rule.id}`,
          label: 'Demand pricing',
          detail: this.describePricingAction(rule.action),
          amount: Math.round((nextPrice - previousPrice) * 100) / 100,
          currency,
          multiplier: 1
        });
      }
    }
    if (!vipAudience && (normalized.mode === 'time-based' || normalized.mode === 'hybrid') && normalized.timeRulesEnabled) {
      for (const rule of normalized.timeRules) {
        if (!this.matchesTimeRule(rule, hoursUntilStart, slotId, slot?.startAtIso ?? record.startAtIso)) {
          continue;
        }
        const previousPrice = nextPrice;
        nextPrice = this.applyPricingAction(nextPrice, rule.action);
        rows.push({
          key: `time:${rule.id}`,
          label: 'Time pricing',
          detail: this.describePricingAction(rule.action),
          amount: Math.round((nextPrice - previousPrice) * 100) / 100,
          currency,
          multiplier: 1
        });
      }
    }

    if (vipAudience && normalized.audience.inviteOnlyDiscountPercent !== null) {
      const percent = normalized.audience.inviteOnlyDiscountPercent;
      const previousPrice = nextPrice;
      nextPrice *= 1 - percent / 100;
      if (percent > 0) {
        rows.push({ key: 'invitation', label: 'Invitation discount', detail: `-${percent}%`,
          amount: Math.round((nextPrice - previousPrice) * 100) / 100, currency, multiplier: 1 });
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
          amount: Math.round((nextPrice - previousPrice) * 100) / 100,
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
          amount: Math.round((nextPrice - previousPrice) * 100) / 100,
          currency,
          multiplier: 1
        });
      }
    }

    const promoPricing = PricingBuilder.compactPricingConfig(pricing, { context: 'event' });
    if (promoPricing.audience.enabled && (appliedPromoCodes?.length ?? 0) > 0) {
      const configuredPromoCodes = new Map(
        (promoPricing.audience.promoCodes ?? [])
          .map(item => [this.normalizePromoCode(item.code), item] as const)
          .filter(([code]) => Boolean(code))
      );
      for (const [code, definition] of this.validatedPromoCodeDefinitions) {
        configuredPromoCodes.set(code, definition);
      }
      for (const code of this.normalizeAppliedPromoCodes(appliedPromoCodes)) {
        const promo = configuredPromoCodes.get(code);
        if (!promo) {
          continue;
        }
        const previousPrice = nextPrice;
        nextPrice = this.applyPricingAction(nextPrice, promo.action);
        rows.push({
          key: `promo:${promo.id || code}`,
          label: `Promo code ${code}`,
          detail: this.describePricingAction(promo.action),
          amount: Math.round((nextPrice - previousPrice) * 100) / 100,
          currency,
          multiplier: 1
        });
      }
    }

    const roundedPrice = this.applyRounding(nextPrice, normalized.rounding);
    if (roundedPrice !== nextPrice) {
      rows.push({
        key: 'rounding',
        label: 'Rounding',
        detail: null,
        amount: Math.round((roundedPrice - nextPrice) * 100) / 100,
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

  private matchesDemandRule(
    rule: ContractTypes.PricingDemandRule,
    capacityFilledPercent: number,
    slotId: string | null
  ): boolean {
    if (rule.appliesTo === 'selected_slots' && (!slotId || !(rule.slotIds ?? []).includes(slotId))) {
      return false;
    }
    if (rule.operator === 'lte') {
      return capacityFilledPercent <= rule.capacityFilledPercent;
    }
    return capacityFilledPercent >= rule.capacityFilledPercent;
  }

  private matchesTimeRule(
    rule: ContractTypes.PricingTimeRule,
    hoursUntilStart: number,
    slotId: string | null,
    comparisonIso: string
  ): boolean {
    if (rule.appliesTo === 'selected_slots' && (!slotId || !(rule.slotIds ?? []).includes(slotId))) {
      return false;
    }
    if (rule.trigger === 'specific_date') {
      const start = (rule.specificDateStart ?? '').trim();
      const end = (rule.specificDateEnd ?? '').trim();
      if (!start || !end || !comparisonIso) {
        return false;
      }
      const comparisonDate = comparisonIso.slice(0, 10);
      return comparisonDate >= start && comparisonDate <= end;
    }
    if (rule.trigger === 'hours_before_start') {
      return hoursUntilStart <= Math.max(0, Number(rule.offsetValue) || 0);
    }
    const dayWindowHours = Math.max(0, Number(rule.offsetValue) || 0) * 24;
    return hoursUntilStart <= dayWindowHours;
  }

  private applyPricingAction(currentPrice: number, action: ContractTypes.PricingAction): number { return PricingBuilder.applyPricingAction(currentPrice, action); }

  private describePricingAction(action: ContractTypes.PricingAction): string {
    const value = Number(action.value) || 0;
    switch (action.kind) {
      case 'set_exact_price':
        return `Set to ${value}`;
      case 'increase_amount':
        return `+${value}`;
      case 'decrease_amount':
        return `-${value}`;
      case 'decrease_percent':
        return `-${value}%`;
      default:
        return `+${value}%`;
    }
  }

  private applyRounding(price: number, rounding: AppConstants.PricingRoundingMode): number {
    if (rounding === 'whole') {
      return Math.round(price);
    }
    if (rounding === 'half') {
      return Math.round(price * 2) / 2;
    }
    return Math.round(price * 100) / 100;
  }

  private resolveHoursUntilStart(startAtIso: string): number {
    const start = UiDateUtils.isoLocalDateTimeToDate(startAtIso);
    if (!start) {
      return 0;
    }
    return Math.max(0, Math.round((start.getTime() - Date.now()) / (60 * 60 * 1000)));
  }

  private resolveApplicableCancellationRule(
    rules: readonly ContractTypes.PricingCancellationRule[],
    startAtIso: string
  ): ContractTypes.PricingCancellationRule | null {
    const start = UiDateUtils.isoLocalDateTimeToDate(startAtIso);
    if (!start) {
      return null;
    }

    const now = Date.now();
    let bestRule: ContractTypes.PricingCancellationRule | null = null;
    let bestDeadlineMs = Number.POSITIVE_INFINITY;
    for (const rule of rules) {
      const deadline = this.cancellationRuleDeadlineMs(rule, start);
      if (deadline === null || now > deadline) {
        continue;
      }
      if (deadline < bestDeadlineMs) {
        bestRule = rule;
        bestDeadlineMs = deadline;
      }
    }
    return bestRule;
  }

  private cancellationRuleDeadlineMs(
    rule: ContractTypes.PricingCancellationRule,
    start: Date
  ): number | null {
    const value = Math.max(0, Math.trunc(Number(rule.offsetValue) || 0));
    const next = new Date(start.getTime());
    if (rule.offsetUnit === 'hours') {
      next.setHours(next.getHours() - value);
      return next.getTime();
    }
    if (rule.offsetUnit === 'weeks') {
      next.setDate(next.getDate() - (value * 7));
      return next.getTime();
    }
    if (rule.offsetUnit === 'months') {
      next.setMonth(next.getMonth() - value);
      return next.getTime();
    }
    next.setDate(next.getDate() - value);
    return next.getTime();
  }

  private calculateCancellationRefundAmount(
    rule: ContractTypes.PricingCancellationRule,
    totalAmount: number
  ): number {
    const amount = Math.max(0, totalAmount);
    if (rule.refundKind === 'full') {
      return amount;
    }
    if (rule.refundKind === 'none') {
      return 0;
    }
    if (rule.refundKind === 'fixed_amount') {
      return Math.min(amount, Math.round((Number(rule.refundValue) || 0) * 100) / 100);
    }
    return Math.round(amount * ((Math.max(0, Math.min(100, Number(rule.refundValue) || 0))) / 100) * 100) / 100;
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

  private async recoverStalePaymentSession(error: unknown): Promise<boolean> {
    if (!this.isPaymentSessionConflict(error) || this.totalAmount() <= 0) {
      return false;
    }
    this.clearCheckoutDraft();
    try {
      const session = await this.eventsService.createCheckoutSession(this.buildCheckoutRequest());
      if (!session?.id) {
        this.errorMessage = 'checkout.changed.restart.notice';
        return true;
      }
      this.checkoutSessionId = session.id;
      this.paymentStep = true;
      await this.persistCheckoutDraft(false);
      this.errorMessage = 'checkout.changed.ready.notice';
      return true;
    } catch (recoveryError) {
      this.errorMessage = this.resolveErrorMessage(recoveryError, 'checkout.changed.restart.notice');
      return true;
    }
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

  private availableSlotDateKeys(): string[] {
    return this.availableSlotDateEntries().map(item => item.key);
  }

  private selectedSlotDateKey(): string {
    return this.selectedSlotDateValue
      ? this.slotDateKeyFromDate(this.selectedSlotDateValue)
      : (this.availableSlotDateKeys()[0] ?? '');
  }

  private slotDateValueFromIso(value: string): Date | null {
    const parsed = UiDateUtils.isoLocalDateTimeToDate(value);
    if (!parsed) {
      return null;
    }
    return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
  }

  private slotDateValueFromKey(value: string): Date | null {
    const [yearText, monthText, dayText] = value.split('-');
    const year = Number(yearText);
    const month = Number(monthText);
    const day = Number(dayText);
    if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
      return null;
    }
    return new Date(year, month - 1, day);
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
    options: { submitPendingMembership?: boolean } = {}
  ): Promise<void> {
    const dialog = this.dialog();
    const updateStepActive = this.checkoutUpdateStepActive();
    const pendingReason = pendingReasonOverride === undefined
      ? this.checkoutDecisionPendingReason()
      : pendingReasonOverride;
    const checkoutState = checkoutStateOverride ?? this.currentCheckoutState(this.totalAmount(), pendingReason);
    const basketItems = this.checkoutBasketItems(checkoutState);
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
      await dialog.onSubmit(this.buildSelection(null, false, {
        checkoutState,
        pendingReason,
        includeBasketPayload: true
      }));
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
    const basketItems = this.checkoutBasketItems();
    if (!dialog || basketItems.length === 0) {
      return;
    }
    try {
      const shouldMutateStoredBasket = this.runtimeCheckoutBasketExists()
        && checkoutStateOverride != null
        && checkoutStateOverride !== 'draft'
        && !forceBasketPayload;
      const basket = shouldMutateStoredBasket
        ? await this.eventsService.updateCheckoutBasketState(this.buildCheckoutStateChangeRequest(
            checkoutStateOverride,
            null,
            pendingReasonOverride === undefined ? null : pendingReasonOverride,
            this.checkoutSessionId
          ))
        : await this.eventsService.saveCheckoutBasket(this.buildCheckoutRequest({
            checkoutState: checkoutStateOverride,
            pendingReason: pendingReasonOverride
          }));
      if (basket) {
        this.checkoutBasket = basket;
      }
    } catch {
      // Local draft remains the immediate source of truth if runtime basket sync fails.
    }
  }

  private runtimeCheckoutBasketExists(): boolean {
    return (this.checkoutBasket?.items ?? []).some(item =>
      item.resultState !== 'deleted'
      && item.resultState !== 'succeeded'
      && Boolean(item.id?.trim())
    );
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
    const paidItems = this.activeCheckoutBasketItems().some(item => item.status === 'pay');
    if (paidItems) {
      return;
    }
    const hadSession = this.paymentStep || Boolean(this.checkoutSessionId);
    this.paymentStep = false;
    this.checkoutSessionId = null;
    if (!hadSession || !this.checkoutBasket) {
      return;
    }
    const nextStatus = this.currentCheckoutState(this.checkoutBasket.totalAmount);
    this.checkoutBasket = {
      ...this.checkoutBasket,
      status: nextStatus,
      checkoutSessionId: null,
      items: this.checkoutBasket.items.map(item => ({
        ...item,
        status: nextStatus,
        checkoutSessionId: null
      }))
    };
  }

  private invalidateCheckoutDraft(): void {
    this.checkoutBasket = null;
    if (!this.checkoutSessionId) {
      return;
    }
    this.clearCheckoutDraft();
  }

  private rebuildSlotCaches(slots: readonly ContractTypes.EventSlotOccurrenceDTO[]): void {
    this.availableSlotsCache = [...slots].sort((left, right) => {
      const leftMs = UiDateUtils.isoLocalDateTimeToDate(left.startAtIso)?.getTime() ?? 0;
      const rightMs = UiDateUtils.isoLocalDateTimeToDate(right.startAtIso)?.getTime() ?? 0;
      return leftMs - rightMs;
    });

    const grouped = new Map<string, { value: Date; count: number }>();
    for (const slot of this.availableSlotsCache) {
      const parsed = UiDateUtils.isoLocalDateTimeToDate(slot.startAtIso);
      if (!parsed) {
        continue;
      }
      const key = this.slotDateKeyFromDate(parsed);
      if (!grouped.has(key)) {
        grouped.set(key, {
          value: new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate()),
          count: 0
        });
      }
      grouped.get(key)!.count += 1;
    }

    this.availableSlotDateEntriesCache = [...grouped.entries()].map(([key, item]) => ({
      key,
      value: item.value,
      label: item.value.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric'
      }),
      count: item.count
    }));
    this.availableSlotDateKeySet = new Set(this.availableSlotDateEntriesCache.map(item => item.key));
  }

  private isRecordFull(record: ActivityEventRecord): boolean {
    return record.full === true;
  }

  private checkoutTargetUnavailable(): boolean {
    const dialog = this.dialog();
    if (!dialog || this.isWaitingListSelection()) {
      return false;
    }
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

  private isSlotFull(slot: ContractTypes.EventSlotOccurrenceDTO): boolean {
    return Math.max(0, Math.trunc(Number(slot.capacityTotal) || 0)) > 0
      && Math.max(0, Math.trunc(Number(slot.acceptedMembers) || 0)) >= Math.max(0, Math.trunc(Number(slot.capacityTotal) || 0));
  }
}
