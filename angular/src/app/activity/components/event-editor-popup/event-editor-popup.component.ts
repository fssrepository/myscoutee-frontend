import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { SLOTS_INPUT_LABELS } from '../../../shared/ui/components/core/form/flow/slots-input-labels';
import {
  normalizeScheduleFrequency,
  normalizeSlotOverrideDate,
  SlotsInputComponent,
  type SlotsInputConfig,
  type SlotOverrideRequest,
  UiDateUtils,
  DialogStore,
  AppMenuComponent,
  buildTabbedMenuModel,
  type AppMenuItem,
  type AppMenuItemSelectEvent,
  type AppMenuModel,
  type AppMenuPalette,
  type AppMenuTrigger,
  DateInputComponent,
  type DateInputModel,
  ImageGalleryComponent,
  LinkInputComponent,
  LocationInputComponent,
  type LocationInputConfig,
  IndicatorComponent,
  I18nPipe,
  PopupComponent,
  type PopupActionEvent,
  type PopupControl,
  type PopupMenuSelectEvent,
  type PopupModel
} from '@fssrepository/myscoutee-components';

import { groupPriorityEnabled } from '../../../shared/core/contracts/groups/group-type';
import { CampaignsStore } from '../../../shared/ui/context/stores/activity/campaigns.store';
import { GroupWorkspaceContextService } from '../../../shared/core/base/services/groups/group-workspace-context.service';
import { ImageDetailsMap, normalizeImageDetails } from '../../../shared/core/contracts/media/image-gallery.interface';
import {
  untracked,
  computed,
  ChangeDetectionStrategy,
  Component,
  inject,
  OnInit,
  OnDestroy,
  HostListener,
  effect,
  signal
} from '@angular/core';
import {
  CommonModule
} from '@angular/common';
import {
  FormsModule
} from '@angular/forms';
import {
  MatButtonModule
} from '@angular/material/button';
import {
  MatIconModule
} from '@angular/material/icon';
import {
  MatFormFieldModule
} from '@angular/material/form-field';
import {
  MatInputModule
} from '@angular/material/input';
import {
  Subscription
} from 'rxjs';
import {
  ActivitiesPopupStore
} from '../../../shared/ui/context/stores/activity/activities-popup.store';
import {
  EventEditorPopupStore,
  type EventEditorCheckoutSurfaceTone,
  type EventPaymentStatusTone
} from '../../../shared/ui/context/stores/event/event-editor-popup.store';
import {
  EventCheckoutDraftStore,
  type EventCheckoutDraft
} from '../../../shared/ui/context/stores/event/event-checkout-draft.store';

import {
  APP_STATIC_DATA
} from '../../../shared/core/common/app-static-data';
import { environment } from '../../../../environments/environment';
import {
  AppUtils
} from '@fssrepository/myscoutee-base/app/shared/core/base/app-utils';
import {
  PricingBuilder
} from '../../../shared/core/base/builders';
import type * as ContractTypes from '../../../shared/core/contracts';

import { ActivityMembersService, EventsService, RouteDelayService } from '../../../shared/core';
import {
  ActivityEventDetailDTO
} from '../../../shared/core/contracts/common/activity.interface';

import { PricingEditorInputComponent, PoliciesInputComponent, type PoliciesInputConfig, type PricingEditorConfig, type PricingEditorRuntimePreview } from '../../../shared/ui';
import {
  EventBasketInputComponent,
  type EventBasketInputConfig,
  type EventBasketInputItem,
  type EventBasketInputItemMenuEvent,
  type EventBasketInputPricingSummaryRow
} from './event-basket-input';
import {
  EventPaymentInputComponent,
  type EventPaymentInputConfig
} from './event-payment-input';
import {
  EventSubeventDefinitionsPanelComponent
} from '../event-subevent-definitions-panel';
import type * as ActivityContracts from '../../../shared/core/contracts/common/activity.interface';
import type * as AppConstants from '../../../shared/core/common/workspace-constants';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';
import {
  ActivityStore
} from '../../../shared/ui/context/stores/activity/activity.store';
import { MemberMenuStore } from '../../../shared/ui/context/stores/app/member-menu.store';
import { EventSubeventsPopupStore } from '../../../shared/ui/context/stores/event/event-subevents-popup.store';
type EventEditorMenuContext =
  | { menu: 'visibility'; visibility: AppConstants.EventVisibility }
  | { menu: 'event-intel'; action: 'toggle-blind-mode' | 'toggle-auto-inviter' | 'toggle-ticketing' | 'toggle-approval-required' }
  | { menu: 'topics'; topic: string }
  | { menu: 'checkout-draft'; sourceId: string }
  | { menu: 'checkout-review-action'; actionId: string }
  | { menu: 'save' };

interface SlotOverrideEditorState {
  slot: ContractTypes.EventSlotTemplateDTO;
  slotIndex: number;
  selectedStartAt: string;
  definitions: ActivityContracts.SubEventDefinitionDTO[];
  page: number;
}

@Component({
  selector: 'app-event-editor-popup',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CommonModule,
    FormsModule,
    MatButtonModule,
    MatIconModule,
    MatFormFieldModule,
    MatInputModule,
    AppMenuComponent,
    DateInputComponent,
    EventBasketInputComponent,
    EventPaymentInputComponent,
    ImageGalleryComponent,
    PoliciesInputComponent,
    SlotsInputComponent,
    LinkInputComponent,
    LocationInputComponent,
    EventSubeventDefinitionsPanelComponent,
    PricingEditorInputComponent,
    IndicatorComponent,
    I18nPipe,
    PopupComponent
  ],
  templateUrl: './event-editor-popup.component.html',
  styleUrls: ['./event-editor-popup.component.scss']
})
export class EventEditorPopupComponent implements OnInit, OnDestroy {
  private static readonly EVENTS_ROUTE = '/activities/events';
  protected readonly eventEditorStore = inject(EventEditorPopupStore);
  private readonly activitiesStore = inject(ActivitiesPopupStore);
  private readonly eventsService = inject(EventsService);
  private readonly activityMembersService = inject(ActivityMembersService);
  private readonly eventCheckoutDraftStore = inject(EventCheckoutDraftStore);
  private readonly userProfileStore = inject(WorkspaceUserProfileStore);
  private readonly activityStore = inject(ActivityStore);
  private readonly memberMenuStore = inject(MemberMenuStore);
  private readonly eventSubeventsStore = inject(EventSubeventsPopupStore);
  private readonly dialogStore = inject(DialogStore);
  private readonly explanationGuide = inject(ExplanationGuideService);
  private readonly routeDelay = inject(RouteDelayService);
  protected readonly interestOptionGroups = APP_STATIC_DATA.interestOptionGroups;

  protected readonly campaigns = inject(CampaignsStore);
  private readonly workspace = inject(GroupWorkspaceContextService);
  private openSubscription?: Subscription;
  private closeSubscription?: Subscription;
  private editorTarget: ContractTypes.EventEditorTarget = 'events';
  protected readonly editingEventId = signal<string | null>(null);
  private readonly draftEventId = signal<string | null>(null);
  private readonly currentSourcePublished = signal(false);
  private readonly publishedCapacityOccupancyFloor = signal(0);
  private currentMemberSummary: ActivityContracts.ActivityMembersSummaryDto | null = null;
  private lastHandledActivityMembersSyncMs = 0;
  private eventEditorExplanationContextKey: string | null = null;
  private unregisterEventEditorExplanationContext: (() => void) | null = null;
  private eventDetailLoadSequence = 0;
  private previewedSubEventDefinitionsEventId: string | null = null;
  protected readonly isLoadingEventData = signal(false);
  protected readonly eventVisibilityReady = signal(false);
  protected readonly eventPublicationReady = signal(false);
  protected readonly minimumMinglePlannedRounds = signal(1);

  constructor() {
    effect(() => {
      const request = this.memberMenuStore.activitiesNavigationRequest();
      if (!request || (request.type !== 'eventEditorCreate' && request.type !== 'eventEditor')) {
        return;
      }
      this.memberMenuStore.clearActivitiesNavigationRequest();
      if (request.type === 'eventEditorCreate') {
        this.openCreateRequest(request.target);
        return;
      }
      void this.openEditRequest(request.eventId, request.target, request.readOnly);
    });

    effect(() => {
      const sourceEvent: any = this.eventEditorStore.sourceEvent();
      const isOpen = this.eventEditorStore.isOpen();
      const mode = this.eventEditorStore.mode();
      this.setEventEditorExplanationContext(isOpen
        ? this.checkoutReviewMode() ? 'event.checkout' : 'event.editor'
        : null);

      if (!isOpen) {
        this.slotOverrideEditor.set(null);
        return;
      }

      if (sourceEvent) {
        untracked(() => this.populateFormFromSourceEvent(sourceEvent));
        return;
      }

      if (mode === 'create' && untracked(() => this.draftEventId() && this.draft().id === this.draftEventId() && this.draft().dateRange.startAt)) {
        return;
      }

      if (mode === 'edit') {
        return;
      }

      untracked(() => this.resetForm(this.editorTarget));
    });

    effect(() => {
      const sync = this.activityStore.activityMembersSync();
      const isOpen = this.eventEditorStore.isOpen();
      if (!isOpen || !sync || sync.updatedMs <= this.lastHandledActivityMembersSyncMs) {
        return;
      }
      this.lastHandledActivityMembersSyncMs = sync.updatedMs;
      const eventId = untracked(() => this.currentEventIdentity());
      if (!eventId || sync.id !== eventId) {
        return;
      }
      const summary = this.activityMembersService.peekSummaryByOwnerId(sync.id);
      this.currentMemberSummary = summary ?? {
        ownerType: 'event',
        ownerId: sync.id,
        acceptedMembers: Math.max(0, Math.trunc(Number(sync.acceptedMembers) || 0)),
        pendingMembers: Math.max(0, Math.trunc(Number(sync.pendingMembers) || 0)),
        capacityTotal: Math.max(
          Math.max(0, Math.trunc(Number(sync.acceptedMembers) || 0)),
          Math.max(0, Math.trunc(Number(sync.capacityTotal) || 0))
        ),
        acceptedMemberUserIds: [],
        pendingMemberUserIds: []
      };
    });

  }

  ngOnInit(): void {
    this.openSubscription = this.eventEditorStore.onOpen$.subscribe(() => {
      this.slotOverrideEditor.set(null);
      const campaignId = this.draft().campaignId;
      if (campaignId) void this.campaigns.loadReference(campaignId);
    });

    this.closeSubscription = this.eventEditorStore.onClose$.subscribe(() => {
      this.discardSubEventDefinitionsDraftPreview();
      this.slotOverrideEditor.set(null);
      this.eventDetailLoadSequence += 1;
      this.isLoadingEventData.set(false);
      this.resetEditorContext();
    });
  }

  ngOnDestroy(): void {
    this.openSubscription?.unsubscribe();
    this.closeSubscription?.unsubscribe();
    this.clearEventEditorExplanationContext();
  }

  protected readonly draft = signal(this.createEmptyEventDetailDTO());

  protected patchDraft(values: Partial<ActivityEventDetailDTO>): void {
    this.draft.update(current => Object.assign(new ActivityEventDetailDTO(), current, values));
  }

  protected readonly slotOverrideEditor = signal<SlotOverrideEditorState | null>(null);
  readonly isSavePending = signal(false);

  readonly visibilityOptions: AppConstants.EventVisibility[] = ['Public', 'Friends only', 'Invitation only'];
  readonly eventFrequencyOptions = ['One-time', 'Daily', 'Weekly', 'Bi-weekly', 'Monthly', 'Yearly'];
  readonly slotFrequencyOptions = ['Custom', 'Daily', 'Weekly', 'Bi-weekly', 'Monthly', 'Yearly'];

  protected readonly eventPricingEditorConfig: PricingEditorConfig = {
    context: 'event',
    presentation: 'popup-summary',
    slotCatalog: () => this.pricingSlotCatalog(),
    visible: () => this.checkoutPricingPanelVisibility(),
    runtimePreview: () => this.checkoutPricingRuntimePreview()
  };

  protected readonly checkoutPaymentBasketConfig: EventBasketInputConfig = {
    title: 'event.editor.basket.title',
    subtitle: 'event.editor.basket.payment.subtitle',
    readOnly: true,
    showAdd: false,
    showItemMenu: false
  };

  protected readonly checkoutSelectionBasketConfig: EventBasketInputConfig = {
    title: 'event.editor.basket.title',
    subtitle: 'event.editor.basket.selected.slot.subtitle',
    showItemMenu: false
  };

  protected readonly checkoutPaymentInputConfig: EventPaymentInputConfig = {
    title: 'event.editor.payment.title',
    subtitle: 'event.editor.payment.subtitle',
    paymentIntegrationEnabled: environment.paymentIntegrationEnabled
  };

  protected readonly eventPoliciesInputConfig: PoliciesInputConfig = {
    approval: {
      enabled: () => this.checkoutReviewMode()
        && !this.checkoutPaymentPhase()
        && typeof this.eventEditorStore.presentation().onPolicyToggle === 'function',
      acceptedPolicyIds: () => this.resolvePresentationValue<readonly string[]>(
        this.eventEditorStore.presentation().acceptedPolicyIds,
        [] as readonly string[]
      ),
      disabled: () => this.resolvePresentationValue(
        this.eventEditorStore.presentation().policyApprovalDisabled,
        false
      ) === true,
      onToggle: policyId => {
        void this.eventEditorStore.presentation().onPolicyToggle?.(policyId);
      }
    }
  };

  protected readonly slotsInputConfig: SlotsInputConfig = {
    labels: SLOTS_INPUT_LABELS,
    normalizeTemplates: items => ActivityEventDetailDTO.normalizeSlotTemplates(items),
    frequencyLabel: frequency => 'schedule.frequency.' + (frequency === 'Bi-weekly' ? 'bi.weekly' : frequency === 'One-time' ? 'custom' : frequency.toLowerCase()),

    startAtIso: () => this.draft().dateRange.startAt,
    endAtIso: () => this.draft().dateRange.endAt,
    frequency: () => this.draft().frequency,
    frequencyOptions: () => this.slotFrequencyOptions,
    frequencyChange: frequency => this.onEventFrequencyChange(frequency),
    enabled: () => this.draft().slotsEnabled,
    enabledChange: enabled => this.onEventSlotsEnabledChange(enabled),
    generated: () => this.isGeneratedSlotInstance()
  };

  protected readonly eventDateInputModel = computed<DateInputModel>(() => {
    return {
      mode: 'range',
      precision: 'minute',
      range: {
        start: { label: 'start' },
        end: { label: 'end' },
        allowEndBeforeStart: true
      },
      readOnly: this.eventStructureReadOnly()
    };
  });

  protected readonly eventLocationInputConfig: LocationInputConfig = {
    label: 'location',
    placeholder: 'event.editor.location.placeholder',
    routeStops: () => this.eventLocationRouteStops(),
    mapMode: 'auto',
    mapAriaLabel: 'event.editor.location.map.aria'
  };

  close(): void {
    this.isSavePending.set(false);
    this.eventDetailLoadSequence += 1;
    this.isLoadingEventData.set(false);
    this.eventVisibilityReady.set(false);
    this.clearEventEditorExplanationContext();
    const checkoutReviewClose = this.checkoutReviewMode()
      ? this.eventEditorStore.presentation().onClose
      : null;
    this.eventEditorStore.close();
    checkoutReviewClose?.();
  }

  getPopupTitle(): string {
    const presentationTitle = `${this.eventEditorStore.presentation().title ?? ''}`.trim();
    if (presentationTitle) {
      return presentationTitle;
    }
    const mode = this.eventEditorStore.mode();
    const readOnly = this.eventEditorStore.readOnly();

    if (mode === 'create') {
      return 'event.editor.create';
    }
    if (readOnly) {
      return 'view.event';
    }
    if (this.isPublishedManageMode()) {
      return 'manage.event';
    }
    return 'edit.event';
  }

  private readonly eventId = computed(() => this.draft().id.trim());
  protected readonly eventEditorPopupModel = computed<PopupModel<EventEditorMenuContext>>(() => {
    const title = this.getPopupTitle();
    return {
      title,
      subtitle: this.eventEditorPopupSubtitle(),
      ariaLabel: title,
      closeAriaLabel: 'close',
      size: 'wide',
      height: 'full',
      headerTone: 'accent',
      bodyLayout: 'fill',
      headerControls: this.eventEditorPopupHeaderControls(),
      toolbarMobileAlign: 'end',
      toolbarControls: this.eventEditorPopupToolbarControls(),
      onClose: () => this.close(),
      onAction: event => this.onEventEditorPopupAction(event),
      onMenuSelect: event => this.onEventEditorMenuSelect(event.itemSelect)
    };
  });

  protected readonly eventEditorPopupZIndex = computed<number>(() => this.checkoutReviewMode() ? 4700 : 2500);

  private eventEditorPopupSubtitle(): string | null {
    const presentationSubtitle = `${this.eventEditorStore.presentation().subtitle ?? ''}`.trim();
    if (presentationSubtitle) {
      return presentationSubtitle;
    }
    return this.eventStructureReadOnly() ? this.draft().title || null : null;
  }

  private eventEditorPopupHeaderControls(): readonly PopupControl<EventEditorMenuContext>[] {
    const controls: PopupControl<EventEditorMenuContext>[] = [];
    if (this.eventVisibilityReady() && !this.eventEditorBodyLoading()) {
      controls.push({
        kind: 'menu',
        id: 'event-editor-visibility',
        menuKind: 'select',
        trigger: this.eventVisibilityMenuTrigger(),
        items: this.eventVisibilityMenuItems(),
      });
    }
    const checkoutDraft = this.eventEditorCheckoutDraft();
    if (this.checkoutReviewMode()) {
      return controls;
    }
    if (this.showEventEditorSaveAction()) {
      controls.push({
        kind: 'menu',
        id: 'event-editor-save',
        menuKind: 'inline',
        items: this.eventEditorSaveMenuItems(),
        closeOnSelect: false
      });
    }
    if (checkoutDraft) {
      controls.push({
        kind: 'menu',
        id: 'event-editor-checkout-status',
        menuKind: 'inline',
        items: this.eventEditorCheckoutStatusMenuItems(checkoutDraft)
      });
    }
    return controls;
  }

  private eventEditorPopupToolbarControls(): readonly PopupControl<EventEditorMenuContext>[] {
    if (!this.showEventPublicationAction()) {
      return [];
    }
    return [{
      id: 'event-editor-publication',
      align: 'end',
      label: this.currentSourcePublished() ? 'unpublish' : 'publish',
      icon: this.currentSourcePublished() ? 'visibility_off' : 'campaign',
      ariaLabel: this.currentSourcePublished() ? 'unpublish' : 'publish',
      palette: this.currentSourcePublished() ? 'amber' : 'green',
      disabled: this.eventEditorBodyLoading()
        || (!this.currentSourcePublished() && (!this.canSaveEventDetailDTO() || this.isSavePending()))
    }];
  }

  private onEventEditorPopupAction(event: PopupActionEvent): void {
    if (event.action.id !== 'event-editor-publication') {
      return;
    }
    this.requestEventPublicationChange(
      this.currentSourcePublished() ? 'unpublish' : 'publish',
      event.sourceEvent
    );
  }

  protected readonly isPublishedManageMode = computed<boolean>(() => {
    return this.eventEditorStore.mode() === 'edit'
      && !this.eventEditorStore.readOnly()
      && this.currentSourcePublished();
  });

  protected readonly eventStructureReadOnly = computed<boolean>(() => this.eventEditorStore.readOnly() || this.isPublishedManageMode());

  protected readonly checkoutReviewMode = computed<boolean>(() => this.eventEditorStore.presentation().mode === 'checkout-review');

  protected readonly checkoutPaymentPhase = computed<boolean>(() => this.checkoutReviewMode() && this.eventEditorStore.presentation().checkoutPhase === 'payment');

  protected readonly showCheckoutPaymentPanel = computed<boolean>(() => this.checkoutPaymentPhase() && this.eventEditorStore.presentation().hidePaymentPanel !== true);

  protected readonly eventEditorBodyLoading = computed<boolean>(() => {
    return this.isLoadingEventData()
      || this.resolvePresentationValue(this.eventEditorStore.presentation().loading, false) === true;
  });

  protected readonly showSubEventDefinitionsPanel = computed<boolean>(() => this.eventEditorStore.presentation().hideSubEventsPanel !== true);

  protected readonly showSlotsInput = computed<boolean>(() => this.eventEditorStore.presentation().hideSlotsPanel !== true);

  protected readonly showCheckoutBasketInput = computed<boolean>(() => {
    if (!this.checkoutReviewMode()) {
      return false;
    }
    const configured = this.resolvePresentationValue(this.eventEditorStore.presentation().showBasketPanel, null);
    if (configured !== null && configured !== undefined) {
      return configured === true;
    }
    return this.draft().slotsEnabled === true;
  });

  protected readonly checkoutPricingPanelVisibility = computed<boolean | null>(() => {
    if (!this.checkoutReviewMode()) {
      return null;
    }
    const configured = this.resolvePresentationValue(this.eventEditorStore.presentation().showPricingPanel, null);
    return configured === null || configured === undefined ? null : configured === true;
  });

  protected readonly checkoutBasketInputItems = computed<readonly EventBasketInputItem[]>(() => {
    const items = this.resolvePresentationValue(this.eventEditorStore.presentation().basketItems, []);
    return (items ?? []).map(item => ({
      id: item.id,
      title: item.title,
      meta: item.meta,
      detail: item.detail ?? null,
      amount: Number(item.amount) || 0,
      currency: item.currency || this.checkoutBasketCurrency(),
      quantity: item.quantity ?? 1,
      status: item.status ?? null,
      pricingSummaryRows: (item.pricingSummaryRows ?? []).map(row => ({ ...row }))
    }));
  });

  protected readonly checkoutBasketTone = computed<EventEditorCheckoutSurfaceTone>(() => {
    const configured = this.resolvePresentationValue(this.eventEditorStore.presentation().basketTone, null);
    return configured ?? 'neutral';
  });

  protected readonly checkoutPaymentTone = computed<EventEditorCheckoutSurfaceTone>(() => {
    const configured = this.resolvePresentationValue(this.eventEditorStore.presentation().paymentTone, null);
    return configured ?? 'payment';
  });

  protected readonly checkoutPaymentEventTimeframe = computed<string>(() => {
    return `${this.draft().timeframe ?? ''}`.trim()
      || this.formatCheckoutDateRange(this.draft().dateRange.startAt, this.draft().dateRange.endAt);
  });

  protected readonly checkoutPaymentMethod = computed<ContractTypes.SavedPaymentMethodDto | null>(() => {
    return this.resolvePresentationValue<ContractTypes.SavedPaymentMethodDto | null>(
      this.eventEditorStore.presentation().paymentMethod,
      null
    );
  });

  protected readonly checkoutPaymentMethodReadOnly = computed<boolean>(() => {
    return this.resolvePresentationValue(
      this.eventEditorStore.presentation().paymentMethodReadOnly,
      false
    ) === true;
  });

  protected readonly checkoutPaymentProvider = computed<string>(() => this.resolvePresentationValue(this.eventEditorStore.presentation().paymentProvider, '') ?? '');

  protected readonly checkoutPaymentStatusLabel = computed<string>(() => this.resolvePresentationValue(this.eventEditorStore.presentation().paymentStatusLabel, '') ?? '');

  protected readonly checkoutPaymentStatusTone = computed<EventPaymentStatusTone>(() => {
    return this.resolvePresentationValue(
      this.eventEditorStore.presentation().paymentStatusTone,
      'neutral'
    ) ?? 'neutral';
  });

  protected readonly checkoutPaymentNote = computed<string>(() => this.resolvePresentationValue(this.eventEditorStore.presentation().paymentNote, '') ?? '');

  protected onCheckoutPaymentMethodChange(paymentMethod: ContractTypes.SavedPaymentMethodDto): void {
    void this.eventEditorStore.presentation().onPaymentMethodChange?.(paymentMethod);
  }

  private formatCheckoutDateRange(startAtIso: string | null | undefined, endAtIso: string | null | undefined): string {
    const start = UiDateUtils.isoLocalDateTimeToDate(`${startAtIso ?? ''}`.trim());
    const end = UiDateUtils.isoLocalDateTimeToDate(`${endAtIso ?? ''}`.trim());
    if (!start && !end) {
      return '';
    }
    const dateFormatter = new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    });
    const timeFormatter = new Intl.DateTimeFormat('en-US', {
      hour: 'numeric',
      minute: '2-digit'
    });
    if (start && end) {
      const sameDate = start.getFullYear() === end.getFullYear()
        && start.getMonth() === end.getMonth()
        && start.getDate() === end.getDate();
      return sameDate
        ? `${dateFormatter.format(start)} · ${timeFormatter.format(start)} - ${timeFormatter.format(end)}`
        : `${dateFormatter.format(start)}, ${timeFormatter.format(start)} - ${dateFormatter.format(end)}, ${timeFormatter.format(end)}`;
    }
    const value = start ?? end;
    return value ? `${dateFormatter.format(value)} · ${timeFormatter.format(value)}` : '';
  }

  protected readonly checkoutBasketPricingSummaryRows = computed<readonly EventBasketInputPricingSummaryRow[]>(() => {
    const rows = this.resolvePresentationValue(this.eventEditorStore.presentation().basketPricingSummaryRows, []);
    return (rows ?? []).map(row => ({ ...row }));
  });

  protected readonly checkoutBasketTotalAmount = computed<number>(() => {
    const configured = this.resolvePresentationValue(this.eventEditorStore.presentation().basketTotalAmount, null);
    if (Number.isFinite(configured)) {
      return Number(configured);
    }
    return this.checkoutBasketInputItems()
      .reduce((sum, item) => sum + ((Number(item.amount) || 0) * Math.max(1, Math.trunc(Number(item.quantity) || 1))), 0);
  });

  protected readonly checkoutBasketCurrency = computed<string>(() => {
    const configured = this.resolvePresentationValue(this.eventEditorStore.presentation().basketCurrency, null);
    return `${configured ?? this.draft().pricing?.currency ?? 'USD'}`.trim() || 'USD';
  });

  protected readonly checkoutPricingRuntimePreview = computed<PricingEditorRuntimePreview | null>(() => {
    if (!this.checkoutReviewMode()) {
      return null;
    }
    const items = this.checkoutBasketInputItems();
    return {
      rows: this.checkoutBasketPricingSummaryRows(),
      totalAmount: items.length > 0 ? this.checkoutBasketTotalAmount() : 0,
      currency: this.checkoutBasketCurrency(),
      emptyLabel: items.length === 0 ? 'event.editor.basket.no.selected.items' : null
    };
  });

  protected readonly checkoutBasketAddDisabled = computed<boolean>(() => this.resolvePresentationValue(this.eventEditorStore.presentation().basketAddDisabled, false) === true);

  protected readonly showCheckoutPromoCodeAction = computed<boolean>(() => {
    if (!this.checkoutReviewMode()) {
      return false;
    }
    return this.resolvePresentationValue(
      this.eventEditorStore.presentation().showPromoCodeAction,
      false
    ) === true;
  });

  protected readonly checkoutPromoCodeMenuItems = computed<readonly AppMenuItem<string>[]>(() => {
    const count = Math.max(0, Math.trunc(Number(this.resolvePresentationValue(
      this.eventEditorStore.presentation().appliedPromoCodeCount,
      0
    )) || 0));
    return [{
      id: 'checkout-promo-codes',
      icon: 'redeem',
      kind: 'action',
      layout: 'action',
      palette: 'amber',
      counter: count > 0
        ? {
            value: count,
            max: 99,
            ariaLabel: 'event.checkout.promo.action.counter.aria'
          }
        : null,
      ariaLabel: 'event.checkout.promo.action.aria'
    }];
  });

  protected onCheckoutPromoCodeMenuSelect(event: AppMenuItemSelectEvent<string>): void {
    event.sourceEvent.preventDefault();
    event.sourceEvent.stopPropagation();
    if (event.id !== 'checkout-promo-codes') {
      return;
    }
    void this.eventEditorStore.presentation().onPromoCodeAction?.(event.sourceEvent);
  }

  protected onCheckoutBasketAdd(event?: Event): void {
    event?.preventDefault();
    event?.stopPropagation();
    void this.eventEditorStore.presentation().onBasketAdd?.(event);
  }

  protected onCheckoutBasketItemMenuSelect(event: EventBasketInputItemMenuEvent): void {
    const presentationItem = this.checkoutBasketInputItems().find(item => item.id === event.item.id) ?? event.item;
    void this.eventEditorStore.presentation().onBasketItemMenuSelect?.(
      presentationItem,
      event.menuEvent as AppMenuItemSelectEvent<string>
    );
  }

  protected readonly checkoutReviewFooterMenuItems = computed<readonly AppMenuItem<string, EventEditorMenuContext>[]>(() => {
    const footerItems = this.eventEditorStore.presentation().footerItems ?? [];
    return footerItems.map(item => ({
      ...item,
      context: { menu: 'checkout-review-action', actionId: item.id }
    })) as readonly AppMenuItem<string, EventEditorMenuContext>[];
  });

  protected readonly checkoutReviewFooterMessage = computed<string>(() => {
    const message = this.eventEditorStore.presentation().footerMessage;
    const resolved = typeof message === 'function' ? message() : message;
    return `${resolved ?? ''}`.trim();
  });

  private resolvePresentationValue<TValue>(
    value: TValue | (() => TValue | null | undefined) | null | undefined,
    fallback: TValue
  ): TValue {
    if (typeof value === 'function') {
      return (value as () => TValue | null | undefined)() ?? fallback;
    }
    return value ?? fallback;
  }

  protected readonly eventCapacityMaxReadOnly = this.eventEditorStore.readOnly;

  protected showEventEditorSaveAction(): boolean {
    return !this.isLoadingEventData() && !this.eventEditorStore.readOnly();
  }

  protected showEventPublicationAction(): boolean {
    return this.eventEditorStore.mode() === 'edit'
      && !this.eventEditorStore.readOnly()
      && this.eventPublicationReady()
      && !this.isGeneratedSlotInstance()
      && Boolean(this.currentEventIdentity());
  }

  protected readonly eventCapacityMaxMinimum = computed<number>(() => {
    const capacityMin = this.draft().capacityMin ?? 0;
    const publishedFloor = this.isPublishedManageMode() ? this.publishedCapacityOccupancyFloor() : 0;
    return Math.max(0, capacityMin, publishedFloor);
  });

  private acceptedCapacityFloor(dto: ActivityEventDetailDTO): number {
    const acceptedUserIds = new Set(
      (dto.acceptedMemberUserIds ?? [])
        .map(userId => `${userId ?? ''}`.trim())
        .filter(Boolean)
    );
    return Math.max(0, Number(dto.acceptedMembers ?? 0) || 0, acceptedUserIds.size);
  }

  private readonly slotTemplates = computed(() => this.draft().slotTemplates);
  protected readonly pricingSlotCatalog = computed(() => PricingBuilder.slotCatalogFromEventSlotTemplates(
    ActivityEventDetailDTO.normalizeSlotTemplates(this.slotTemplates())
  ));

  private createEmptyEventDetailDTO(): ActivityEventDetailDTO {
    return new ActivityEventDetailDTO().apply({
      id: '',
      userId: '',
      type: 'events',
      status: 'DR',
      statusBeforeSuppression: null,
      adminIds: [],
      avatar: '',
      title: '',
      subtitle: '',
      timeframe: '',
      inviter: null,
      unread: 0,
      activity: 0,
      trashedAtIso: null,
      creatorUserId: '',
      creatorName: '',
      creatorInitials: '',
      creatorCity: '',
      visibility: 'Public',
      blindMode: 'Open Event',
      dateRange: { startAt: '', endAt: '', precision: 'minute' },
      distanceKm: 0,
      imageUrl: '',
      sourceLink: '',
      location: '',
      locationCoordinates: null,
      capacityMin: 0,
      capacityMax: 0,
      capacityTotal: 0,
      autoInviter: false,
      frequency: 'One-time',
      ticketing: false,
      approvalRequired: false,
      pricing: PricingBuilder.createDefaultPricingConfig('event'),
      policiesEnabled: false,
      policies: [],
      slotsEnabled: false,
      slotTemplates: [],
      parentEventId: null,
      slotTemplateId: null,
      generated: false,
      eventType: 'main',
      nextSlot: null,
      upcomingSlots: [],
      acceptedMembers: 0,
      pendingMembers: 0,
      acceptedMemberUserIds: [],
      pendingMemberUserIds: [],
      invitedMemberUserIds: [],
      pendingRequestMemberUserIds: [],
      topics: [],
      subEventsEnabled: false,
      subEventDefinitions: [],
      subEvents: [],
      mode: 'Casual',
      rating: 0,
      boost: 0,
      affinity: 0,
      paymentSessionId: null
    });
  }

  private parseEventEditorDateValue(value: unknown): Date | null {
    return UiDateUtils.parseDate(value);
  }

  protected onEventDateRangeChange(value: {
    startAt?: string | null;
    endAt?: string | null;
    precision?: 'date' | 'minute' | null;
  } | null | undefined): void {
    if (this.eventStructureReadOnly()) {
      return;
    }
    const previous = this.draft().dateRange;
    const normalized = ActivityEventDetailDTO.normalizeDateRange({
      startAt: `${value?.startAt ?? previous.startAt ?? ''}`.trim(),
      endAt: `${value?.endAt ?? previous.endAt ?? ''}`.trim(),
      precision: value?.precision ?? previous.precision ?? 'minute'
    });
    const anchor = normalized.endAt !== previous.endAt && normalized.startAt === previous.startAt
      ? 'end'
      : 'start';
    this.applyEventDateRange(this.eventDateRangeWithMinimum(normalized, anchor));
  }

  protected onSubEventDefinitionsChange(value: readonly ActivityContracts.SubEventDefinitionDTO[] | null | undefined): void {
    if (this.eventStructureReadOnly()) {
      return;
    }
    this.patchDraft({ subEventDefinitions: ActivityEventDetailDTO.normalizeSubEventDefinitions(value ?? []) });
    this.normalizeEventDateRange('start');
    this.emitSubEventDefinitionsDraftPreview();
  }

  protected onEventModeChange(mode: ContractTypes.EventMode): void {
    if (this.eventStructureReadOnly()) {
      return;
    }
    const normalized = ActivityEventDetailDTO.normalizeMode(mode);
    this.patchDraft({ mode: normalized, subEventsEnabled: normalized === 'Mingle' || this.draft().subEventsEnabled });
    this.emitSubEventDefinitionsDraftPreview();
  }

  protected onMingleConfigurationChange(value: ActivityContracts.MingleConfigurationDTO): void {
    if (this.eventEditorStore.readOnly()) {
      return;
    }
    const next = ActivityEventDetailDTO.normalizeMingleConfiguration(value);
    const current = this.draft().mingleConfiguration;
    this.patchDraft({ mingleConfiguration: this.isPublishedManageMode() && current !== null
      ? {
          ...ActivityEventDetailDTO.normalizeMingleConfiguration(current),
          plannedRounds: Math.max(this.minimumMinglePlannedRounds(), next.plannedRounds)
        }
      : next });
    this.emitSubEventDefinitionsDraftPreview();
  }

  private toNonNegativeIntegerOrNull(value: unknown): number | null {
    if (value === null || value === undefined || value === '') {
      return null;
    }
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) {
      return null;
    }
    return Math.max(0, Math.trunc(parsed));
  }

  protected readonly invalidTitle = computed(() => !this.draft().title.trim());
  protected readonly invalidSubtitle = computed(() => !this.draft().subtitle.trim());
  protected readonly invalidCapacityMin = computed(() => this.draft().capacityMin === null);
  protected readonly invalidCapacityMax = computed(() => this.draft().capacityMax === null);

  protected readonly canSaveEventDetailDTO = computed<boolean>(() => {
    const draft = this.draft();
    if (this.eventEditorStore.readOnly()) {
      return false;
    }
    return Boolean(
      !this.invalidTitle()
      && !this.invalidSubtitle()
      && !this.invalidCapacityMin()
      && !this.invalidCapacityMax()
      && draft.dateRange.startAt
      && draft.dateRange.endAt
      && (!draft.pricing?.enabled || !draft.paymentDeadlineEnabled
        || (Number.isInteger(draft.paymentDeadlineHours) && draft.paymentDeadlineHours >= 0))
    );
  });

  protected canConfigureSlotsSeries(): boolean {
    return !this.eventStructureReadOnly() && !this.isGeneratedSlotInstance();
  }

  protected isGeneratedSlotInstance(): boolean {
    return Boolean(this.draft().generated) || this.draft().eventType === 'slot';
  }

  saveEventDetailDTO(): void {
    if (!this.canSaveEventDetailDTO() || this.isSavePending()) {
      return;
    }
    void this.runImmediateSave();
  }

  protected eventEditorSaveMenuItems(): readonly AppMenuItem<string, EventEditorMenuContext>[] {
    const canSave = this.canSaveEventDetailDTO();
    return [{
      id: 'event-editor-save',
      icon: 'done',
      kind: 'action',
      palette: canSave || this.isSavePending() ? 'success' : 'danger',
      disabled: !canSave || this.isSavePending(),
      ariaLabel: 'event.editor.save.aria',
      progress: this.isSavePending()
        ? {
            state: 'loading',
            shape: 'circle'
          }
        : null,
      context: { menu: 'save' }
    }];
  }

  selectVisibility(option: AppConstants.EventVisibility, event?: Event): void {
    event?.stopPropagation();
    if (this.eventStructureReadOnly()) {
      return;
    }
    this.patchDraft({ visibility: ActivityEventDetailDTO.normalizeVisibility(option) });
  }

  private readonly visibility = computed(() => this.draft().visibility);
  protected eventVisibilityMenuTrigger(): AppMenuTrigger {
    return {
      label: this.visibility(),
      icon: this.getVisibilityIcon(this.visibility()),
      ariaLabel: 'event.editor.visibility.open.aria',
      palette: this.eventVisibilityPalette(this.visibility()),
      disabled: this.eventStructureReadOnly(),
      layout: 'pill'
    };
  }

  protected eventVisibilityMenuItems(): readonly AppMenuItem<string, EventEditorMenuContext>[] {
    return this.visibilityOptions.map(option => ({
      id: `visibility-${option}`,
      label: option,
      icon: this.getVisibilityIcon(option),
      kind: 'radio',
      active: ActivityEventDetailDTO.normalizeVisibility(this.visibility()) === option,
      checked: ActivityEventDetailDTO.normalizeVisibility(this.visibility()) === option,
      palette: this.eventVisibilityPalette(option),
      surface: 'tinted',
      context: { menu: 'visibility', visibility: option }
    }));
  }

  private priorityEnabled(): boolean {
    const active = this.workspace.active();
    return groupPriorityEnabled(active ? { id: active.groupId, groupType: active.groupType } : null);
  }

  private readonly intel = computed(() => {
    const { campaignId, topics, blindMode, autoInviter, ticketing, approvalRequired } = this.draft();
    return { campaignId, topics, blindMode, autoInviter, ticketing, approvalRequired };
  }, {
    equal: (a, b) => a.campaignId === b.campaignId && a.topics === b.topics && a.blindMode === b.blindMode
      && a.autoInviter === b.autoInviter && a.ticketing === b.ticketing && a.approvalRequired === b.approvalRequired
  });
  protected readonly eventIntelMenuItems = computed<readonly AppMenuItem<string, EventEditorMenuContext>[]>(() => {
    const draft = this.intel();
    const blind = ActivityEventDetailDTO.normalizeBlindMode(draft.blindMode) === 'Blind Event';
    const items: AppMenuItem<string, EventEditorMenuContext>[] = [
      ...(this.workspace.isWork() ? [{ id: 'event-campaign', label: 'event.editor.campaign',
        detail: draft.campaignId
          ? this.campaigns.known()[draft.campaignId]?.title ?? 'campaign.select' : 'campaign.select',
        icon: 'campaign', kind: 'select-trigger' as const, layout: 'big' as const, palette: 'blue' as const,
        trailingIcon: 'chevron_right', ariaLabel: 'campaign.select',
        disabled: this.eventStructureReadOnly(), active: !!draft.campaignId }] : []),
      {
        id: 'event-blind-mode',
        label: draft.blindMode,
        detail: this.eventBlindModeDescription(draft.blindMode),
        icon: this.eventBlindModeIcon(draft.blindMode),
        kind: 'toggle',
        layout: 'big',
        active: blind,
        checked: blind,
        palette: blind ? 'red' : 'green',
        disabled: this.eventStructureReadOnly(),
        closeOnSelect: false,
        context: { menu: 'event-intel', action: 'toggle-blind-mode' }
      },
      {
        id: 'event-topics',
        label: 'topics',
        icon: 'sell',
        kind: 'select-trigger',
        layout: 'big',
        active: draft.topics.length > 0,
        checked: draft.topics.length > 0,
        palette: 'violet',
        disabled: this.eventStructureReadOnly(),
        closeOnSelect: false,
        filterable: true,
        ariaLabel: 'event.editor.topics.open.aria',
        model: this.eventTopicsMenuModel()
      },
      {
        id: 'event-auto-inviter',
        label: this.eventAutoInviterLabel(draft.autoInviter),
        detail: this.eventAutoInviterDescription(draft.autoInviter),
        icon: this.eventAutoInviterIcon(draft.autoInviter),
        kind: 'toggle',
        layout: 'big',
        active: draft.autoInviter,
        checked: draft.autoInviter,
        palette: draft.autoInviter ? 'cyan' : 'slate',
        disabled: this.eventStructureReadOnly(),
        closeOnSelect: false,
        context: { menu: 'event-intel', action: 'toggle-auto-inviter' }
      },
      {
        id: 'event-ticketing',
        label: this.eventTicketingLabel(draft.ticketing),
        detail: this.eventTicketingDescription(draft.ticketing),
        icon: this.eventTicketingIcon(draft.ticketing),
        kind: 'toggle',
        layout: 'big',
        active: draft.ticketing,
        checked: draft.ticketing,
        palette: draft.ticketing ? 'gold' : 'blue',
        disabled: this.eventStructureReadOnly(),
        closeOnSelect: false,
        context: { menu: 'event-intel', action: 'toggle-ticketing' }
      },
      {
        id: 'event-approval-required',
        label: this.eventApprovalRequiredLabel(draft.approvalRequired),
        detail: this.eventApprovalRequiredDescription(draft.approvalRequired),
        icon: this.eventApprovalRequiredIcon(draft.approvalRequired),
        kind: 'toggle',
        checked: !draft.approvalRequired,
        layout: 'big',
        active: draft.approvalRequired,
        palette: draft.approvalRequired ? 'orange' : 'green',
        disabled: this.eventStructureReadOnly(),
        closeOnSelect: false,
        context: { menu: 'event-intel', action: 'toggle-approval-required' }
      }
    ];
    return items.filter(item => item.id !== 'event-auto-inviter' || this.priorityEnabled());
  });

  private readonly selectedTopics = computed(() => this.draft().topics);

  private readonly eventTopicsMenuModel = computed<AppMenuModel<string, EventEditorMenuContext>>(() => {
    return buildTabbedMenuModel<string, EventEditorMenuContext>({
      idPrefix: 'event-topic',
      groups: this.interestOptionGroups,
      selected: this.selectedTopics(),
      maxSelected: 5,
      context: topic => ({ menu: 'topics', topic }),
      normalize: topic => ActivityEventDetailDTO.normalizeTopicToken(topic),
      itemLabel: topic => this.eventTopicLabel(topic),
      removeAriaLabel: topic => `Remove ${this.eventTopicLabel(topic)}`,
      summary: {
        emptyLabel: 'event.editor.topics.select',
        maxLabels: 2,
        counter: 'overflow'
      }
    });
  });

  getVisibilityIcon(visibility: string): string {
    switch (ActivityEventDetailDTO.normalizeVisibility(visibility)) {
      case 'Friends only':
        return 'groups';
      case 'Invitation only':
        return 'mail_lock';
      default:
        return 'public';
    }
  }

  protected readonly eventVisibilityClass = computed<string>(() => {
    switch (ActivityEventDetailDTO.normalizeVisibility(this.visibility())) {
      case 'Friends only':
        return 'event-visibility-friends';
      case 'Invitation only':
        return 'event-visibility-invitation';
      default:
        return 'event-visibility-public';
    }
  });

  private eventVisibilityPalette(visibility: string): AppMenuPalette {
    switch (ActivityEventDetailDTO.normalizeVisibility(visibility)) {
      case 'Friends only':
        return 'blue';
      case 'Invitation only':
        return 'amber';
      default:
        return 'green';
    }
  }

  eventBlindModeIcon(mode: string): string {
    return ActivityEventDetailDTO.normalizeBlindMode(mode) === 'Blind Event' ? 'visibility_off' : 'visibility';
  }

  eventBlindModeDescription(mode: string): string {
    return ActivityEventDetailDTO.normalizeBlindMode(mode) === 'Blind Event'
      ? 'event.editor.blind.enabled.description'
      : 'event.editor.blind.disabled.description';
  }

  eventAutoInviterIcon(enabled: boolean): string {
    return enabled ? 'group_add' : 'person_off';
  }

  eventAutoInviterLabel(enabled: boolean): string {
    return enabled ? 'event.editor.auto.inviter.on' : 'event.editor.auto.inviter.off';
  }

  eventAutoInviterDescription(enabled: boolean): string {
    return enabled
      ? 'event.editor.auto.inviter.enabled.description'
      : 'event.editor.auto.inviter.disabled.description';
  }

  eventTicketingIcon(enabled: boolean): string {
    return enabled ? 'qr_code_scanner' : 'qr_code_2';
  }

  eventTicketingLabel(enabled: boolean): string {
    return enabled ? 'event.editor.ticketing.on' : 'event.editor.ticketing.off';
  }

  eventTicketingDescription(enabled: boolean): string {
    return enabled
      ? 'event.editor.ticketing.enabled.description'
      : 'event.editor.ticketing.disabled.description';
  }

  eventApprovalRequiredIcon(enabled: boolean): string {
    return enabled ? 'pending_actions' : 'event_available';
  }

  eventApprovalRequiredLabel(enabled: boolean): string {
    return enabled ? 'event.editor.auto.approve.off' : 'event.editor.auto.approve.on';
  }

  eventApprovalRequiredDescription(enabled: boolean): string {
    return enabled
      ? 'event.editor.approval.required.description'
      : 'event.editor.approval.automatic.description';
  }

  protected eventEditorCheckoutDraft(): EventCheckoutDraft | null {
    this.eventCheckoutDraftStore.drafts();
    if (!this.eventEditorStore.readOnly()) {
      return null;
    }
    const eventId = this.currentEventIdentity();
    const activeUserId = this.activeUserId();
    if (!eventId || !activeUserId) {
      return null;
    }
    return this.eventCheckoutDraftStore.read(activeUserId, eventId);
  }

  protected eventEditorCheckoutStatusMenuItems(draft: EventCheckoutDraft): readonly AppMenuItem<string, EventEditorMenuContext>[] {
    const canContinue = this.eventEditorCanContinueCheckoutDraft(draft);
    return [{
      id: `checkout-draft-${draft.sourceId}`,
      label: this.eventEditorCheckoutStatusLabel(draft),
      icon: this.eventEditorCheckoutStatusIcon(draft),
      kind: 'action',
      layout: 'pill',
      active: true,
      disabled: !canContinue,
      palette: this.eventEditorCheckoutStatusPalette(draft),
      ariaLabel: canContinue
        ? `Continue checkout for ${draft.eventTitle}`
        : this.eventEditorCheckoutStatusLabel(draft),
      context: { menu: 'checkout-draft', sourceId: draft.sourceId }
    }];
  }

  protected onEventEditorMenuSelect(event: AppMenuItemSelectEvent<string, EventEditorMenuContext>): void {
    if (event.id === 'event-campaign' && !this.eventStructureReadOnly()) {
      const draft = this.draft();
      const request = this.eventDetailLoadSequence;
      void this.campaigns.open(campaign => {
        if (request !== this.eventDetailLoadSequence || draft.id !== this.draft().id) return;
        this.patchDraft({ campaignId: campaign?.id ?? null });
        if (campaign) {
          this.campaigns.known.update(known => ({ ...known, [campaign.id]: campaign }));

        }
      }, draft.campaignId, 'own');
      return;
    }
    if (!event.context) {
      return;
    }
    if (event.context.menu === 'visibility') {
      this.selectVisibility(event.context.visibility, event.sourceEvent);
      return;
    }
    if (event.context.menu === 'checkout-draft') {
      this.continueEventEditorCheckoutDraft(event.context.sourceId, event.sourceEvent);
      return;
    }
    if (event.context.menu === 'checkout-review-action') {
      void this.eventEditorStore.presentation().onFooterItemSelect?.(
        event as unknown as AppMenuItemSelectEvent<string>
      );
      return;
    }
    if (event.context.menu === 'save') {
      this.saveEventDetailDTO();
      return;
    }
    if (event.context.menu === 'event-intel') {
      if (event.context.action === 'toggle-blind-mode') {
        this.toggleEventBlindMode(event.sourceEvent);
        return;
      }
      if (event.context.action === 'toggle-auto-inviter') {
        this.toggleEventAutoInviter(event.sourceEvent);
        return;
      }
      if (event.context.action === 'toggle-approval-required') {
        this.toggleEventApprovalRequired(event.sourceEvent);
        return;
      }
      this.toggleEventTicketing(event.sourceEvent);
      return;
    }
    if (event.context.menu === 'topics') {
      this.toggleEventTopic(event.context.topic, event.action);
    }
  }

  private requestEventPublicationChange(
    action: 'publish' | 'unpublish',
    event?: Event
  ): void {
    event?.preventDefault();
    event?.stopPropagation();
    const publishing = action === 'publish';
    if (!this.showEventPublicationAction()
      || publishing === this.currentSourcePublished()
      || (publishing && !this.canSaveEventDetailDTO())) {
      return;
    }
    this.dialogStore.open({
      title: publishing
        ? 'event.editor.publish.question'
        : 'event.editor.unpublish.question',
      message: this.draft().title,
      warningMessage: publishing
        ? 'event.editor.publish.warning'
        : 'event.editor.unpublish.warning',
      cancelLabel: 'cancel',
      confirmLabel: publishing ? 'publish' : 'unpublish',
      busyConfirmLabel: publishing ? 'publishing' : 'unpublishing',
      confirmTone: publishing ? 'accent' : 'warning',
      confirmPalette: publishing ? 'green' : 'orange',
      failureMessage: publishing
        ? 'event.editor.publish.failure'
        : 'event.editor.unpublish.failure',
      onConfirm: () => this.confirmEventPublicationChange(publishing)
    });
  }

  private async confirmEventPublicationChange(publishing: boolean): Promise<void> {
    const activeUserId = this.activeUserId();
    const eventId = this.currentEventIdentity();
    if (!activeUserId || !eventId) {
      this.showEventPublicationFailure(publishing);
      return;
    }

    const result = publishing
      ? await this.eventsService.publishItem(activeUserId, eventId)
      : await this.eventsService.unpublishItem(activeUserId, eventId);
    if (!result || result.changed === false) {
      throw new Error(result?.reason ?? 'Event publication state did not change.');
    }

    const status: ActivityContracts.ActivityEventStatus = publishing ? 'A' : 'DR';
    this.currentSourcePublished.set(publishing);
    this.publishedCapacityOccupancyFloor.set(publishing
      ? this.acceptedCapacityFloor(this.draft())
      : 0);
    this.patchDraft({ status });
    this.activitiesStore.emitActivityEventSaveResult(this.eventPublicationSync(status));
    this.eventSubeventsStore.requestEventSubeventsReload(eventId);
    this.activityStore.patchUserCounterDeltas(
      activeUserId,
      result.counterDelta ?? {},
      null
    );
    this.dialogStore.close();
    await this.reloadEventEditorAfterPublication(eventId, status);
  }

  private showEventPublicationFailure(publishing: boolean): void {
    const failureMessage = publishing
      ? 'event.editor.publish.failure'
      : 'event.editor.unpublish.failure';
    this.dialogStore.openInfo(failureMessage, {
      title: 'error',
      confirmLabel: 'OK',
      confirmTone: 'danger',
      confirmPalette: 'danger'
    });
  }

  private async reloadEventEditorAfterPublication(
    eventId: string,
    status: ActivityContracts.ActivityEventStatus
  ): Promise<void> {
    const activeUserId = this.activeUserId();
    if (!activeUserId || !eventId || !this.eventEditorStore.isOpen()) {
      return;
    }
    const loadSequence = ++this.eventDetailLoadSequence;
    this.isLoadingEventData.set(true);
    this.eventVisibilityReady.set(false);
    try {
      const eventDetailDTO = await this.routeDelay.withRequestTimeout(
        EventEditorPopupComponent.EVENTS_ROUTE,
        this.eventsService.loadEventDetailById(activeUserId, eventId),
        'Event editor reload timed out.'
      );
      const mingleState = eventDetailDTO?.mode === 'Mingle'
          && this.isCurrentEventDetailLoad(loadSequence, eventId)
        ? await this.eventsService.queryMingleState(activeUserId, eventId).catch(() => null)
        : null;
      if (!this.isCurrentEventDetailLoad(loadSequence, eventId)) {
        return;
      }
      if (!eventDetailDTO) {
        this.isLoadingEventData.set(false);
        this.eventVisibilityReady.set(true);
        return;
      }
      eventDetailDTO.status = status;
      this.minimumMinglePlannedRounds.set(this.resolveMinimumMinglePlannedRounds(eventDetailDTO, mingleState));
      this.editorTarget = this.eventDetailDTOBelongsToActiveAdmin(eventDetailDTO)
        ? 'hosting'
        : this.editorTarget;
      this.editingEventId.set(eventDetailDTO.id);
      this.openEventDetailDTO(eventDetailDTO, false, this.editorTarget);
      this.isLoadingEventData.set(false);
    } catch {
      if (this.isCurrentEventDetailLoad(loadSequence, eventId)) {
        this.isLoadingEventData.set(false);
        this.eventVisibilityReady.set(true);
      }
    }
  }

  private eventPublicationSync(status: ActivityContracts.ActivityEventStatus): ActivityContracts.ActivityEventDTO {
    const dto = this.draft();
    return this.enrichEventDisplaySync({
      ...dto,
      id: this.currentEventIdentity(),
      status,
      adminIds: [...dto.adminIds],
      acceptedMemberUserIds: [...dto.acceptedMemberUserIds],
      pendingMemberUserIds: [...dto.pendingMemberUserIds],
      invitedMemberUserIds: [...dto.invitedMemberUserIds],
      pendingRequestMemberUserIds: [...dto.pendingRequestMemberUserIds],
      subEventDefinitions: ActivityEventDetailDTO.normalizeSubEventDefinitions(dto.subEventDefinitions)
    });
  }

  private enrichEventDisplaySync(
    sync: ActivityContracts.ActivityEventDTO
  ): ActivityContracts.ActivityEventDTO {
    const creatorUserId = `${sync.creatorUserId ?? sync.userId ?? ''}`.trim();
    const creator = creatorUserId
      ? this.userProfileStore.getUserProfile(creatorUserId)
        ?? (creatorUserId === this.activeUserId() ? this.userProfileStore.activeUserProfile() : null)
      : null;
    return {
      ...sync,
      organizerUserId: `${sync.organizerUserId ?? creatorUserId}`.trim() || null,
      creatorAvatarUrl: `${sync.creatorAvatarUrl ?? ''}`.trim()
        || AppUtils.firstImageUrl(creator?.images)
        || null
    };
  }

  private toggleEventTopic(topic: string, action: AppMenuItemSelectEvent<string, EventEditorMenuContext>['action']): void {
    if (this.eventStructureReadOnly()) {
      return;
    }
    const normalizedTopics = ActivityEventDetailDTO.normalizeTopics(this.draft().topics);
    const normalizedTopic = ActivityEventDetailDTO.normalizeTopicToken(topic);
    if (!normalizedTopic) {
      return;
    }
    const existingIndex = normalizedTopics.findIndex(item =>
      ActivityEventDetailDTO.normalizeTopicToken(item) === normalizedTopic
    );
    if (action === 'remove') {
      if (existingIndex < 0) {
        return;
      }
      this.patchDraft({ topics: normalizedTopics.filter((_, index) => index !== existingIndex) });
      return;
    }
    if (existingIndex >= 0) {
      this.patchDraft({ topics: normalizedTopics.filter((_, index) => index !== existingIndex) });
      return;
    }
    if (normalizedTopics.length >= 5) {
      return;
    }
    this.patchDraft({ topics: ActivityEventDetailDTO.normalizeTopics([...normalizedTopics, topic]) });
  }

  private eventEditorCanContinueCheckoutDraft(draft: EventCheckoutDraft): boolean {
    if (draft.checkoutSessionId?.trim()) {
      return true;
    }
    if (draft.pendingReason !== 'approval' && draft.pendingReason !== 'waitlist') {
      return true;
    }
    return this.resolveEventEditorCheckoutMemberStatus(draft.sourceId) === 'accepted';
  }

  private eventEditorCheckoutStatusLabel(draft: EventCheckoutDraft): string {
    if (this.eventEditorCanContinueCheckoutDraft(draft)) {
      return 'continue';
    }
    return draft.pendingReason === 'waitlist'
      ? 'event.editor.checkout.waiting.place'
      : 'event.editor.checkout.waiting.approval';
  }

  private eventEditorCheckoutStatusIcon(draft: EventCheckoutDraft): string {
    if (this.eventEditorCanContinueCheckoutDraft(draft)) {
      return 'event_available';
    }
    return draft.pendingReason === 'waitlist'
      ? 'hourglass_empty'
      : 'pending_actions';
  }

  private eventEditorCheckoutStatusPalette(draft: EventCheckoutDraft): AppMenuPalette {
    if (this.eventEditorCanContinueCheckoutDraft(draft)) {
      return 'red';
    }
    return draft.pendingReason === 'waitlist' ? 'amber' : 'orange';
  }

  private resolveEventEditorCheckoutMemberStatus(sourceId: string): 'accepted' | 'pending' | 'none' {
    const activeUserId = this.activeUserId();
    const ownerId = sourceId.trim();
    if (!activeUserId || !ownerId) {
      return 'none';
    }
    const member = this.activityMembersService.peekMembersByOwner({
      ownerType: 'event',
      ownerId
    }).find(item => item.userId === activeUserId);
    return member?.status === 'accepted'
      ? 'accepted'
      : member?.status === 'pending'
        ? 'pending'
        : 'none';
  }

  private continueEventEditorCheckoutDraft(sourceId: string, event?: Event): void {
    event?.preventDefault();
    event?.stopPropagation();
    const draft = this.eventCheckoutDraftStore.read(this.activeUserId(), sourceId);
    if (!draft || !this.eventEditorCanContinueCheckoutDraft(draft)) {
      return;
    }
    this.memberMenuStore.requestActivitiesNavigation({
      type: 'eventCheckoutDraft',
      sourceId: draft.sourceId
    });
  }

  protected onEventFrequencyChange(value: string): void {
    if (this.eventStructureReadOnly()) {
      return;
    }
    this.patchDraft({ frequency: normalizeScheduleFrequency(value), slotsEnabled: true });
    this.normalizeEventSlotTemplates();
  }

  protected onEventSlotsEnabledChange(enabled: boolean): void {
    if (this.eventStructureReadOnly()) {
      return;
    }
    this.patchDraft({ slotsEnabled: enabled });
    if (!enabled) {
      this.patchDraft({ frequency: 'One-time', slotTemplates: [] });
      return;
    }
    if (normalizeScheduleFrequency(this.draft().frequency) === 'One-time') {
      this.patchDraft({ frequency: 'Custom' });
    }
    this.normalizeEventSlotTemplates();
  }

  protected openSlotOverrideEditor(request: SlotOverrideRequest): void {
    if (this.eventStructureReadOnly()) {
      return;
    }
    const candidates = this.slotOverrideOccurrenceCandidates(request.slot);
    const selected = candidates[0] ?? this.parseEventEditorDateValue(request.slot.startAt);
    if (!selected) {
      return;
    }
    const selectedStartAt = UiDateUtils.toIsoDateTimeLocal(selected);
    this.slotOverrideEditor.set({
      slot: { ...request.slot },
      slotIndex: request.slotIndex,
      selectedStartAt,
      definitions: this.slotOverrideDefinitionsForStart(request.slot, selectedStartAt),
      page: 0
    });
  }

  protected closeSlotOverrideEditor(event?: Event): void {
    event?.preventDefault();
    event?.stopPropagation();
    this.slotOverrideEditor.set(null);
  }

  protected readonly slotOverridePopupModel = computed<PopupModel<unknown>>(() => {
    const title = this.slotOverridePopupTitle();
    return {
      title,
      subtitle: this.slotOverridePopupSubtitle(),
      ariaLabel: title,
      closeAriaLabel: 'event.editor.slot.override.close.aria',
      closeOnBackdrop: true,
      size: 'wide',
      height: 'full',
      headerTone: 'accent',
      bodyLayout: 'fill',
      backdropTone: 'dim',
      toolbarMobileAlign: 'center',
      toolbarControls: this.slotOverrideToolbarControls(),
      onClose: event => this.closeSlotOverrideEditor(event),
      onMenuSelect: event => this.onSlotOverridePopupMenuSelect(event)
    };
  });

  private slotOverrideToolbarControls(): readonly PopupControl<unknown>[] {
    return [
      {
        kind: 'menu',
        id: 'slot-override-prev',
        align: 'end',
        menuKind: 'inline',
        items: this.slotOverridePrevPagerItems(),
        closeOnSelect: false
      },
      {
        kind: 'menu',
        id: 'slot-override-occurrence',
        align: 'end',
        menuKind: 'select',
        trigger: this.slotOverrideOccurrenceMenuTrigger(),
        items: this.slotOverrideOccurrenceMenuItems(),
        panelAlign: 'end'
      },
      {
        kind: 'menu',
        id: 'slot-override-next',
        align: 'end',
        menuKind: 'inline',
        items: this.slotOverrideNextPagerItems(),
        closeOnSelect: false
      }
    ];
  }

  private onSlotOverridePopupMenuSelect(event: PopupMenuSelectEvent<unknown>): void {
    if (event.control.id === 'slot-override-occurrence') {
      this.onSlotOverrideOccurrenceSelect(event.itemSelect);
      return;
    }
    if (event.control.id === 'slot-override-prev' || event.control.id === 'slot-override-next') {
      this.onSlotOverridePagerSelect(event.itemSelect);
    }
  }

  protected slotOverridePopupTitle(): string {
    const editor = this.slotOverrideEditor();
    return editor ? `Override ${this.slotOverrideSlotLabel(editor)}` : 'event.editor.slot.override.title';
  }

  protected slotOverridePopupSubtitle(): string {
    const editor = this.slotOverrideEditor();
    if (!editor) {
      return '';
    }
    return this.slotOverrideRuleBadgeLabel(editor);
  }

  protected slotOverrideOccurrenceMenuItems(): readonly AppMenuItem<string, unknown>[] {
    const editor = this.slotOverrideEditor();
    if (!editor) {
      return [];
    }
    return this.slotOverrideVisibleCandidates(editor).map(startAt => {
      const startAtIso = UiDateUtils.toIsoDateTimeLocal(startAt);
      return {
        id: startAtIso,
        label: this.slotOverrideSummaryLabel(startAtIso),
        icon: 'event_available',
        kind: 'radio',
        palette: startAtIso === editor.selectedStartAt ? 'violet' : 'blue',
        surface: 'tinted',
        active: startAtIso === editor.selectedStartAt,
        checked: startAtIso === editor.selectedStartAt
      };
    });
  }

  protected slotOverrideOccurrenceMenuTrigger(): AppMenuTrigger {
    const editor = this.slotOverrideEditor();
    return {
      label: editor ? this.slotOverrideSummaryLabel(editor.selectedStartAt) : 'event.editor.slot.select.date',
      icon: 'event_available',
      palette: 'violet',
      layout: 'field',
      disabled: !editor
    };
  }

  protected onSlotOverrideOccurrenceSelect(event: AppMenuItemSelectEvent<string, unknown>): void {
    const editor = this.slotOverrideEditor();
    if (!editor) {
      return;
    }
    const selected = this.parseEventEditorDateValue(event.id);
    if (!selected) {
      return;
    }
    const selectedStartAt = UiDateUtils.toIsoDateTimeLocal(selected);
    this.slotOverrideEditor.set({
      ...editor,
      selectedStartAt,
      definitions: this.slotOverrideDefinitionsForStart(editor.slot, selectedStartAt)
    });
  }

  protected slotOverridePrevPagerItems(): readonly AppMenuItem<string, unknown>[] {
    const editor = this.slotOverrideEditor();
    if (!editor) {
      return [];
    }
    return [
      {
        id: 'prev',
        icon: 'chevron_left',
        ariaLabel: 'event.editor.slot.previous.dates.aria',
        palette: 'blue',
        disabled: editor.page <= 0
      }
    ];
  }

  protected slotOverrideNextPagerItems(): readonly AppMenuItem<string, unknown>[] {
    const editor = this.slotOverrideEditor();
    if (!editor) {
      return [];
    }
    const pageCount = this.slotOverridePageCount(editor);
    return [
      {
        id: 'next',
        icon: 'chevron_right',
        ariaLabel: 'event.editor.slot.next.dates.aria',
        palette: 'blue',
        disabled: editor.page >= pageCount - 1
      }
    ];
  }

  protected onSlotOverridePagerSelect(event: AppMenuItemSelectEvent<string, unknown>): void {
    const editor = this.slotOverrideEditor();
    if (!editor) {
      return;
    }
    event.sourceEvent.preventDefault();
    event.sourceEvent.stopPropagation();
    const pageCount = this.slotOverridePageCount(editor);
    const delta = event.id === 'prev' ? -1 : event.id === 'next' ? 1 : 0;
    if (delta === 0) {
      return;
    }
    const page = Math.min(Math.max(editor.page + delta, 0), Math.max(pageCount - 1, 0));
    const pageEditor = { ...editor, page };
    const selected = this.slotOverrideVisibleCandidates(pageEditor)[0];
    const selectedStartAt = selected
      ? UiDateUtils.toIsoDateTimeLocal(selected)
      : editor.selectedStartAt;
    this.slotOverrideEditor.set({
      ...editor,
      page,
      selectedStartAt,
      definitions: this.slotOverrideDefinitionsForStart(editor.slot, selectedStartAt)
    });
  }

  protected onSlotOverrideDefinitionsChange(value: readonly ActivityContracts.SubEventDefinitionDTO[]): void {
    const editor = this.slotOverrideEditor();
    if (!editor || this.eventStructureReadOnly()) {
      return;
    }
    const definitions = ActivityEventDetailDTO.normalizeSubEventDefinitions(value);
    this.slotOverrideEditor.set({ ...editor, definitions });
    this.upsertSlotOverrideTemplate(editor, definitions);
  }

  protected onSubEventsEnabledChange(enabled: boolean): void {
    if (this.eventStructureReadOnly()) {
      return;
    }
    this.patchDraft({ subEventsEnabled: enabled });
    this.emitSubEventDefinitionsDraftPreview();
  }

  protected eventFrequencyUsesSlots(): boolean {
    return this.draft().slotsEnabled === true;
  }

  private slotOverrideSlotLabel(editor: SlotOverrideEditorState): string {
    return `Slot ${editor.slotIndex + 1}`;
  }

  private slotOverrideSummaryLabel(startAtIso: string): string {
    const startAt = this.parseEventEditorDateValue(startAtIso);
    if (!startAt) {
      return 'event.editor.slot.date.pending';
    }
    return startAt.toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit'
    });
  }

  private slotOverrideRuleBadgeLabel(editor: SlotOverrideEditorState): string {
    const startAt = this.parseEventEditorDateValue(editor.slot.startAt);
    if (!startAt) {
      return 'event.editor.slot.rule.pending';
    }
    const time = startAt.toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit'
    });
    const fromDate = startAt.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    });
    switch (normalizeScheduleFrequency(this.draft().frequency)) {
      case 'Daily':
        return `Every day at ${time} from ${fromDate}`;
      case 'Weekly':
        return `Every ${this.slotOverrideWeekdayLabel(startAt)} at ${time} from ${fromDate}`;
      case 'Bi-weekly':
        return `Every second ${this.slotOverrideWeekdayLabel(startAt)} at ${time} from ${fromDate}`;
      case 'Monthly':
        return `Every month on day ${startAt.getDate()} at ${time} from ${fromDate}`;
      case 'Yearly':
        return `Every year on ${startAt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} at ${time} from ${fromDate}`;
      default:
        return `Custom at ${this.slotOverrideSummaryLabel(editor.slot.startAt)}`;
    }
  }

  private slotOverrideWeekdayLabel(value: Date): string {
    return value.toLocaleDateString('en-US', { weekday: 'long' });
  }

  private slotOverrideVisibleCandidates(editor: SlotOverrideEditorState): Date[] {
    const pageSize = 5;
    const start = Math.max(0, editor.page) * pageSize;
    return this.slotOverrideOccurrenceCandidates(editor.slot).slice(start, start + pageSize);
  }

  private slotOverridePageCount(editor: SlotOverrideEditorState): number {
    return Math.max(1, Math.ceil(this.slotOverrideOccurrenceCandidates(editor.slot).length / 5));
  }

  private slotOverrideOccurrenceCandidates(slot: ContractTypes.EventSlotTemplateDTO): Date[] {
    const parentStart = this.parseEventEditorDateValue(this.draft().dateRange.startAt);
    const parentEnd = this.parseEventEditorDateValue(this.draft().dateRange.endAt);
    const templateStart = this.parseEventEditorDateValue(slot.startAt);
    if (!parentStart || !parentEnd || !templateStart) {
      return [];
    }
    const frequency = normalizeScheduleFrequency(this.draft().frequency);
    if (frequency === 'One-time' || frequency === 'Custom') {
      return templateStart.getTime() >= parentStart.getTime() && templateStart.getTime() <= parentEnd.getTime()
        ? [templateStart]
        : [];
    }

    const candidates: Date[] = [];
    let cursor = new Date(templateStart);
    let guard = 0;
    while (cursor.getTime() < parentStart.getTime() && guard < 500) {
      cursor = this.nextSlotOverrideOccurrenceDate(cursor, frequency);
      guard += 1;
    }
    while (cursor.getTime() <= parentEnd.getTime() && guard < 1000) {
      candidates.push(new Date(cursor));
      cursor = this.nextSlotOverrideOccurrenceDate(cursor, frequency);
      guard += 1;
    }
    return candidates;
  }

  private nextSlotOverrideOccurrenceDate(value: Date, frequency: string): Date {
    const next = new Date(value);
    switch (frequency) {
      case 'Daily':
        next.setDate(next.getDate() + 1);
        break;
      case 'Weekly':
        next.setDate(next.getDate() + 7);
        break;
      case 'Bi-weekly':
        next.setDate(next.getDate() + 14);
        break;
      case 'Monthly':
        next.setMonth(next.getMonth() + 1);
        break;
      case 'Yearly':
        next.setFullYear(next.getFullYear() + 1);
        break;
      default:
        next.setDate(next.getDate() + 1);
        break;
    }
    return next;
  }

  private slotOverrideDefinitionsForStart(
    slot: ContractTypes.EventSlotTemplateDTO,
    selectedStartAt: string
  ): ActivityContracts.SubEventDefinitionDTO[] {
    const existing = this.findSlotOverrideTemplate(slot, selectedStartAt);
    const source = existing?.subEventDefinitions?.length
      ? existing.subEventDefinitions
      : this.draft().subEventDefinitions;
    return ActivityEventDetailDTO.normalizeSubEventDefinitions(source ?? []);
  }

  private findSlotOverrideTemplate(
    slot: ContractTypes.EventSlotTemplateDTO,
    selectedStartAt: string
  ): ContractTypes.EventSlotTemplateDTO | null {
    const selectedDateKey = this.slotOverrideDateKey(selectedStartAt);
    if (!selectedDateKey) {
      return null;
    }
    const expectedId = this.slotOverrideTemplateId(slot, selectedDateKey);
    return this.draft().slotTemplates.find(item =>
      normalizeSlotOverrideDate(item.overrideDate) === selectedDateKey
      && (`${item.id ?? ''}`.trim() === expectedId || `${item.id ?? ''}`.trim() === `${slot.id ?? ''}`.trim())
    ) ?? null;
  }

  private upsertSlotOverrideTemplate(
    editor: SlotOverrideEditorState,
    definitions: readonly ActivityContracts.SubEventDefinitionDTO[]
  ): void {
    const selectedDateKey = this.slotOverrideDateKey(editor.selectedStartAt);
    if (!selectedDateKey) {
      return;
    }
    const selectedStart = this.parseEventEditorDateValue(editor.selectedStartAt);
    if (!selectedStart) {
      return;
    }
    const normalizedDefinitions = ActivityEventDetailDTO.normalizeSubEventDefinitions(definitions);
    const overrideId = this.slotOverrideTemplateId(editor.slot, selectedDateKey);
    const overrideTemplate: ContractTypes.EventSlotTemplateDTO = {
      id: overrideId,
      startAt: UiDateUtils.toIsoDateTimeLocal(selectedStart),
      overrideDate: selectedDateKey,
      closed: false,
      subEventDefinitions: normalizedDefinitions
    };
    const slotId = `${editor.slot.id ?? ''}`.trim();
    this.patchDraft({ slotTemplates: ActivityEventDetailDTO.normalizeSlotTemplates([
      ...this.draft().slotTemplates.filter(item => {
        const itemDateKey = normalizeSlotOverrideDate(item.overrideDate);
        const itemId = `${item.id ?? ''}`.trim();
        return !(itemDateKey === selectedDateKey && (itemId === overrideId || itemId === slotId));
      }),
      overrideTemplate
    ]) });
  }

  private slotOverrideTemplateId(slot: ContractTypes.EventSlotTemplateDTO, selectedDateKey: string): string {
    const slotId = `${slot.id ?? ''}`.trim() || 'slot';
    return `${slotId}-override-${selectedDateKey}`;
  }

  private slotOverrideDateKey(value: string): string {
    const parsed = this.parseEventEditorDateValue(value);
    if (!parsed) {
      return '';
    }
    const year = parsed.getFullYear();
    const month = `${parsed.getMonth() + 1}`.padStart(2, '0');
    const day = `${parsed.getDate()}`.padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  eventTopicLabel(topic: string): string {
    return `#${topic.replace(/^#+/, '')}`;
  }

  protected readonly eventImageUrls = computed(() => {
    const { imageUrl, imageUrls } = this.draft();
    return imageUrls ?? (imageUrl ? [imageUrl] : []);
  });

  protected onEventImageUrlsChange(imageUrls: readonly string[] | null | undefined): void {
    if (this.eventStructureReadOnly()) return;
    const images = [...new Set((imageUrls ?? []).map(url => url.trim()).filter(Boolean))];
    this.patchDraft({
      imageUrls: images, imageUrl: images[0] ?? '',
      imageDetails: normalizeImageDetails(this.draft().imageDetails, images)
    });
  }

  protected onEventImageDetailsChange(details: ImageDetailsMap): void {
    if (!this.eventStructureReadOnly()) this.patchDraft({ imageDetails: normalizeImageDetails(details, this.eventImageUrls()) });
  }

  protected readonly eventImageUploadOwnerId = computed<string>(() => this.activeUserId());

  protected readonly eventImageUploadEntityId = computed<string>(() => {
    return this.eventId()
      || this.editingEventId()
      || this.draftEventId()
      || 'event-draft';
  });

  onEventCapacityMinChange(value: number | string): void {
    if (this.eventStructureReadOnly()) {
      return;
    }
    const capacityMin = this.toNonNegativeIntegerOrNull(value);
    const { capacityMax } = this.draft();
    this.patchDraft({
      capacityMin,
      capacityMax: capacityMin === null || capacityMax === null ? capacityMax : Math.max(capacityMax, capacityMin)
    });
  }

  onEventCapacityInput(event: Event): void {
    const input = event.target;
    if (!(input instanceof HTMLInputElement)) {
      return;
    }
    const canonicalValue = input.value.replace(/^0+(?=\d)/, '');
    if (canonicalValue !== input.value) {
      input.value = canonicalValue;
    }
  }

  onEventCapacityMaxChange(value: number | string): void {
    if (this.eventCapacityMaxReadOnly()) {
      return;
    }
    this.patchDraft({ capacityMax: this.toNonNegativeIntegerOrNull(value) });
  }

  onEventCapacityMaxBlur(): void {
    if (this.eventCapacityMaxReadOnly()) {
      return;
    }
    const { capacityMax } = this.draft();
    if (capacityMax !== null) {
      this.patchDraft({ capacityMax: Math.max(capacityMax, this.eventCapacityMaxMinimum()) });
    }
  }

  toggleEventBlindMode(event: Event): void {
    event.preventDefault();
    if (this.eventStructureReadOnly()) {
      return;
    }
    this.patchDraft({ blindMode: this.draft().blindMode === 'Blind Event' ? 'Open Event' : 'Blind Event' });
  }

  toggleEventAutoInviter(event: Event): void {
    event.preventDefault();
    if (this.eventStructureReadOnly() || !this.priorityEnabled()) {
      return;
    }
    this.patchDraft({ autoInviter: !this.draft().autoInviter });
  }

  toggleEventTicketing(event: Event): void {
    event.preventDefault();
    if (this.eventStructureReadOnly()) {
      return;
    }
    this.patchDraft({ ticketing: !this.draft().ticketing });
  }

  protected readonly paymentDeadlineDraft = signal<{ enabled: boolean; hours: number } | null>(null);

  private readonly deadlineEnabled = computed(() => this.draft().paymentDeadlineEnabled);
  protected readonly paymentDeadlineMenuItems = computed<readonly AppMenuItem[]>(() => {
    return [{ id: 'payment-deadline', icon: 'schedule', ariaLabel: 'event.payment.deadline.title',
      palette: this.deadlineEnabled() ? 'blue' : 'slate',
      disabled: this.eventStructureReadOnly() }];
  });

  protected openPaymentDeadlineSettings(): void {
    if (this.eventStructureReadOnly()) return;
    this.paymentDeadlineDraft.set({ enabled: this.draft().paymentDeadlineEnabled,
      hours: this.draft().paymentDeadlineHours });
  }

  protected changeDeadline(change: Partial<{ enabled: boolean; hours: number }>): void {
    this.paymentDeadlineDraft.update(draft => draft && { ...draft, ...change });
  }

  protected readonly paymentDeadlineToggleItems = computed<readonly AppMenuItem[]>(() => {
    return [{ id: 'enabled', label: 'event.payment.deadline.title', icon: 'schedule',
      palette: 'blue', kind: 'toggle', layout: 'pill', showToggleIndicator: true,
      closeOnSelect: false, checked: this.paymentDeadlineDraft()?.enabled }];
  });

  protected readonly paymentDeadlineSettingsModel = computed<PopupModel>(() => {
    const draft = this.paymentDeadlineDraft();
    const validHours = !!draft && Number.isInteger(draft.hours) && draft.hours >= 0;
    const invalid = !draft || (draft.enabled && !validHours);
    return { title: 'event.payment.deadline.title', size: 'small', height: 'auto', mobilePresentation: 'compact',
      headerControls: [{ kind: 'menu', id: 'save', menuKind: 'inline', items: [
        { id: 'save', icon: 'check', palette: 'green', ariaLabel: 'save', disabled: invalid }
      ] }],
      onClose: () => { this.paymentDeadlineDraft.set(null); },
      onMenuSelect: () => {
        if (!draft || invalid) return;
        this.patchDraft({
          paymentDeadlineEnabled: draft.enabled,
          paymentDeadlineHours: validHours ? draft.hours : this.draft().paymentDeadlineHours
        });
        this.paymentDeadlineDraft.set(null);
      }
    };
  });

  toggleEventApprovalRequired(event: Event): void {
    event.preventDefault();
    if (this.eventStructureReadOnly()) return;
    this.patchDraft({ approvalRequired: !this.draft().approvalRequired });
  }

  onEventLocationChange(value: string): void {
    if (this.eventStructureReadOnly()) {
      return;
    }
    this.patchDraft({ location: ActivityEventDetailDTO.normalizeLocation(value) });
    this.syncFirstSubEventLocationFromMainEvent();
  }

  @HostListener('window:keydown.escape', ['$event'])
  protected onEscapePressed(event: Event): void {
    const keyboardEvent = event as KeyboardEvent;
    if (!this.eventEditorStore.isOpen() || keyboardEvent.defaultPrevented) {
      return;
    }
    keyboardEvent.preventDefault();
    keyboardEvent.stopPropagation();
    this.close();
  }

  private openCreateRequest(target: ContractTypes.EventEditorTarget): void {
    this.resetEditorContext();
    this.editorTarget = target;
    const draftId = this.buildCreatedEventEditorId(target);
    this.draftEventId.set(draftId);
    this.currentMemberSummary = this.activityMembersService.peekSummaryByOwnerId(draftId);
    this.resetForm(target);
    this.eventVisibilityReady.set(true);
    this.eventEditorStore.openCreate();
    void this.refreshCurrentMemberSummary(draftId);
  }

  private async openEditRequest(eventId: string, target: ContractTypes.EventEditorTarget, readOnly: boolean): Promise<void> {
    this.resetEditorContext();
    this.eventVisibilityReady.set(false);
    const loadSequence = ++this.eventDetailLoadSequence;
    const activeUserId = this.activeUserId();
    if (activeUserId) {
      this.isLoadingEventData.set(true);
    }

    this.editorTarget = target;
    this.editingEventId.set(eventId);
    this.currentMemberSummary = this.activityMembersService.peekSummaryByOwnerId(eventId);
    this.eventEditorStore.open('edit', undefined, readOnly);
    void this.refreshCurrentMemberSummary(eventId);

    if (!activeUserId) {
      return;
    }

    try {
      const eventDetailDTO = await this.routeDelay.withRequestTimeout(
        EventEditorPopupComponent.EVENTS_ROUTE,
        this.eventsService.loadEventDetailById(activeUserId, eventId),
        'Event editor load timed out.'
      );
      const mingleState = eventDetailDTO?.mode === 'Mingle'
          && this.isCurrentEventDetailLoad(loadSequence, eventId)
        ? await this.eventsService.queryMingleState(activeUserId, eventId).catch(() => null)
        : null;

      if (!this.isCurrentEventDetailLoad(loadSequence, eventId)) {
        return;
      }
      this.isLoadingEventData.set(false);
      if (!eventDetailDTO) {
        return;
      }

      this.minimumMinglePlannedRounds.set(this.resolveMinimumMinglePlannedRounds(eventDetailDTO, mingleState));
      this.editorTarget = this.eventDetailDTOBelongsToActiveAdmin(eventDetailDTO) ? 'hosting' : target;
      this.editingEventId.set(eventDetailDTO.id);
      this.openEventDetailDTO(eventDetailDTO, readOnly, this.editorTarget);
    } catch {
      if (this.isCurrentEventDetailLoad(loadSequence, eventId)) {
        this.isLoadingEventData.set(false);
      }
    }
  }

  private isCurrentEventDetailLoad(sequence: number, eventId: string): boolean {
    return this.eventDetailLoadSequence === sequence
      && this.eventEditorStore.isOpen()
      && this.editingEventId() === eventId;
  }

  private openEventDetailDTO(eventDetailDTO: ActivityEventDetailDTO, readOnly: boolean, _target: ContractTypes.EventEditorTarget): void {
    if (readOnly) {
      this.eventEditorStore.openView(eventDetailDTO);
      return;
    }
    this.eventEditorStore.openEdit(eventDetailDTO);
  }

  private async persistEventDetailDTO(): Promise<ActivityContracts.ActivityEventDTO | null> {
    if (this.eventEditorStore.readOnly()) {
      return null;
    }

    this.normalizeEventDateRange('start');
    this.normalizeEventSlotTemplates();
    this.syncFirstSubEventLocationFromMainEvent();
    const normalized = Object.assign(new ActivityEventDetailDTO(), this.draft());
    const normalizedCapacity = normalized.normalizeCapacityRange();
    this.draft.set(normalized);
    if (!this.canSaveEventDetailDTO()) {
      return null;
    }

    const eventId = this.draft().id.trim()
      || this.editingEventId()
      || this.draftEventId()
      || this.buildCreatedEventEditorId(this.editorTarget);
    this.patchDraft({ id: eventId, imageUrl: this.normalizedEventImageUrl() });
    const memberSummary = await this.resolveCurrentEventMembersSummary(eventId, normalizedCapacity);
    this.currentMemberSummary = memberSummary;
    this.draft.update(current => Object.assign(new ActivityEventDetailDTO(), current).apply({
      id: eventId,
      acceptedMembers: memberSummary.acceptedMembers,
      pendingMembers: memberSummary.pendingMembers,
      capacityTotal: Math.max(memberSummary.acceptedMembers, memberSummary.capacityTotal)
    }));

    const savedDisplaySync = await this.eventsService.saveActivityEvent(this.draft());
    if (!savedDisplaySync) {
      throw new Error('Event sync did not return an event DTO.');
    }
    const displaySync = this.enrichEventDisplaySync(savedDisplaySync);
    const syncedEventId = `${displaySync.id ?? ''}`.trim();
    if (syncedEventId) {
      this.patchDraft({ id: syncedEventId });
      if (this.draftEventId() === eventId) {
        this.draftEventId.set(syncedEventId);
      }
    }
    this.clearSubEventDefinitionsDraftPreview(eventId);
    this.eventSubeventsStore.requestEventSubeventsReload(eventId);
    this.activitiesStore.emitActivityEventSaveResult(displaySync);
    return displaySync;
  }

  private buildCreatedEventEditorId(target: ContractTypes.EventEditorTarget, timestampMs = Date.now()): string {
    return target === 'hosting' ? `h${timestampMs}` : `e${timestampMs}`;
  }

  private async runImmediateSave(): Promise<void> {
    this.isSavePending.set(true);
    try {
      const saved = await this.persistEventDetailDTO();
      if (!saved) {
        this.isSavePending.set(false);
        return;
      }
      this.isSavePending.set(false);
      this.eventEditorStore.close();
    } catch {
      this.isSavePending.set(false);
    }
  }

  private resetEditorContext(): void {
    this.paymentDeadlineDraft.set(null);
    this.editorTarget = 'events';
    this.editingEventId.set(null);
    this.draftEventId.set(null);
    this.currentSourcePublished.set(false);
    this.publishedCapacityOccupancyFloor.set(0);
    this.currentMemberSummary = null;
    this.lastHandledActivityMembersSyncMs = 0;
    this.minimumMinglePlannedRounds.set(1);
    this.eventVisibilityReady.set(false);
    this.eventPublicationReady.set(false);
  }

  private setEventEditorExplanationContext(contextKey: string | null): void {
    if (this.eventEditorExplanationContextKey === contextKey) {
      return;
    }
    this.clearEventEditorExplanationContext();
    if (!contextKey) {
      return;
    }
    this.eventEditorExplanationContextKey = contextKey;
    this.unregisterEventEditorExplanationContext = this.explanationGuide.registerContext(contextKey);
  }

  private clearEventEditorExplanationContext(): void {
    this.unregisterEventEditorExplanationContext?.();
    this.unregisterEventEditorExplanationContext = null;
    this.eventEditorExplanationContextKey = null;
  }

  private activeUserId(): string {
    return this.userProfileStore.activeUserId().trim() || this.userProfileStore.getActiveUserId().trim();
  }

  private eventDetailDTOBelongsToActiveAdmin(eventDetailDTO: ActivityEventDetailDTO): boolean {
    const activeUserId = this.activeUserId();
    return !!activeUserId && (eventDetailDTO.adminIds ?? []).includes(activeUserId);
  }

  private currentEventIdentity(): string {
    return this.eventId() || this.editingEventId() || this.draftEventId() || '';
  }

  private resolveMinimumMinglePlannedRounds(
    eventDetailDTO: ActivityEventDetailDTO | null,
    mingleState: ContractTypes.MingleStateDTO | null
  ): number {
    if (eventDetailDTO?.mode !== 'Mingle'
        || !mingleState
        || `${mingleState.eventId ?? ''}`.trim() !== `${eventDetailDTO.id ?? ''}`.trim()) {
      return 1;
    }
    return Math.min(100, Math.max(1, Math.trunc(Number(mingleState.roundNumber) || 1)));
  }

  private emitSubEventDefinitionsDraftPreview(): void {
    const eventId = this.currentEventIdentity();
    const openEventId = `${this.eventSubeventsStore.eventSubeventsListPopup()?.eventId ?? ''}`.trim();
    if (!eventId || eventId !== openEventId) {
      return;
    }
    this.eventSubeventsStore.emitEventSubeventsDefinitionDraftPreview({
      eventId,
      mode: this.draft().mode,
      startAtIso: this.draft().dateRange.startAt,
      endAtIso: this.draft().dateRange.endAt,
      slotsEnabled: this.draft().slotsEnabled,
      definitions: this.draft().subEventsEnabled
        ? this.draft().subEventDefinitions
        : []
    });
    this.previewedSubEventDefinitionsEventId = eventId;
  }

  private discardSubEventDefinitionsDraftPreview(): void {
    const eventId = this.previewedSubEventDefinitionsEventId;
    this.previewedSubEventDefinitionsEventId = null;
    if (eventId) {
      this.eventSubeventsStore.discardEventSubeventsDefinitionDraft(eventId);
    }
  }

  private clearSubEventDefinitionsDraftPreview(eventId: string): void {
    if (this.previewedSubEventDefinitionsEventId !== eventId) {
      return;
    }
    this.previewedSubEventDefinitionsEventId = null;
    this.eventSubeventsStore.clearEventSubeventsDefinitionDraft(eventId);
  }

  private async refreshCurrentMemberSummary(ownerId: string | null | undefined): Promise<void> {
    const normalizedOwnerId = `${ownerId ?? ''}`.trim();
    if (!normalizedOwnerId) {
      return;
    }
    const summary = await this.activityMembersService.querySummaryByOwnerId(normalizedOwnerId);
    if (this.currentEventIdentity() !== normalizedOwnerId || !this.eventEditorStore.isOpen()) {
      return;
    }
    this.currentMemberSummary = summary;
  }

  private async resolveCurrentEventMembersSummary(
    eventId: string,
    normalizedCapacity: ContractTypes.EventCapacityRange
  ): Promise<ActivityContracts.ActivityMembersSummaryDto> {
    const queriedSummary = eventId ? await this.activityMembersService.querySummaryByOwnerId(eventId) : null;
    const summary = queriedSummary ?? this.currentMemberSummary;
    const acceptedMembers = summary?.acceptedMembers ?? 0;
    const pendingMembers = summary?.pendingMembers ?? 0;
    const capacityFloor = Math.max(0, normalizedCapacity.max ?? normalizedCapacity.min ?? 0);
    const capacityTotal = Math.max(
      acceptedMembers,
      capacityFloor,
      summary?.capacityTotal ?? 0
    );
    return {
      ownerType: 'event',
      ownerId: eventId,
      acceptedMembers,
      pendingMembers,
      capacityTotal,
      acceptedMemberUserIds: [...(summary?.acceptedMemberUserIds ?? [])],
      pendingMemberUserIds: [...(summary?.pendingMemberUserIds ?? [])]
    };
  }

  private populateFormFromSourceEvent(sourceEvent: ActivityEventDetailDTO | Record<string, unknown>): void {
    if (!this.isActivityEventDetailDTO(sourceEvent)) {
      return;
    }
    const dto = sourceEvent instanceof ActivityEventDetailDTO
      ? sourceEvent.clone()
      : new ActivityEventDetailDTO().apply(sourceEvent as Partial<ActivityEventDetailDTO>);
    this.currentMemberSummary = {
      ownerType: 'event',
      ownerId: dto.id,
      acceptedMembers: dto.acceptedMembers,
      pendingMembers: dto.pendingMembers,
      capacityTotal: dto.capacityTotal,
      acceptedMemberUserIds: [...(dto.acceptedMemberUserIds ?? [])],
      pendingMemberUserIds: [...(dto.pendingMemberUserIds ?? [])]
    };
    this.editingEventId.set(dto.id.trim() || this.editingEventId());
    this.currentSourcePublished.set(this.eventEditorStore.mode() === 'edit' && dto.status === 'A');
    this.publishedCapacityOccupancyFloor.set(this.acceptedCapacityFloor(dto));
    dto.mode ??= 'Casual';
    this.draft.set(dto);
    if (dto.campaignId) void this.campaigns.loadReference(dto.campaignId);
    this.normalizeEventDateRange('start');
    this.eventVisibilityReady.set(true);
    this.eventPublicationReady.set(true);
  }

  private isActivityEventDetailDTO(sourceEvent: ActivityEventDetailDTO | Record<string, unknown>): sourceEvent is ActivityEventDetailDTO {
    return typeof sourceEvent['startAtIso'] === 'string'
      && typeof sourceEvent['endAtIso'] === 'string'
      && typeof sourceEvent['timeframe'] === 'string';
  }

  private resetForm(target: ContractTypes.EventEditorTarget = this.editorTarget): void {
    const start = new Date();
    const end = new Date(start.getTime() + (60 * 60 * 1000));
    const activeUserId = this.activeUserId();
    const activeUserProfile = activeUserId ? this.userProfileStore.getUserProfile(activeUserId) : null;

    this.currentSourcePublished.set(false);
    this.publishedCapacityOccupancyFloor.set(0);
    this.draft.set(this.createEmptyEventDetailDTO().apply({
      id: this.draftEventId() ?? '',
      userId: activeUserId,
      type: target,
      adminIds: activeUserId ? [activeUserId] : [],
      creatorUserId: activeUserId,
      creatorName: activeUserProfile?.name ?? '',
      creatorInitials: activeUserProfile?.initials ?? '',
      creatorGender: activeUserProfile?.gender,
      creatorCity: activeUserProfile?.city ?? '',
      visibility: target === 'hosting' ? 'Invitation only' : 'Public',
      dateRange: {
        startAt: UiDateUtils.toIsoDateTimeLocal(start),
        endAt: UiDateUtils.toIsoDateTimeLocal(end),
        precision: 'minute'
      }
    }));

    this.patchDraft({ mode: 'Casual' });
    this.eventVisibilityReady.set(true);
  }

  private normalizeEventDateRange(anchor: 'start' | 'end' = 'start'): void {
    const start = UiDateUtils.isoLocalDateTimeToDate(this.draft().dateRange.startAt);
    let end = UiDateUtils.isoLocalDateTimeToDate(this.draft().dateRange.endAt);
    if (!start || !end) {
      return;
    }

    if (!this.draft().slotsEnabled && this.draft().frequency !== 'One-time') {
      this.patchDraft({ frequency: 'One-time' });
    }
    if (this.draft().slotsEnabled && !this.slotFrequencyOptions.includes(this.draft().frequency)) {
      this.patchDraft({ frequency: this.slotFrequencyOptions[0] ?? 'Custom' });
    }

    this.applyEventDateRange(this.eventDateRangeWithMinimum({
      startAt: UiDateUtils.toIsoDateTimeLocal(start),
      endAt: UiDateUtils.toIsoDateTimeLocal(end),
      precision: 'minute'
    }, anchor));
    this.normalizeEventSlotTemplates();
  }

  private eventDateRangeWithMinimum(
    range: { startAt: string; endAt: string; precision?: 'date' | 'minute' },
    anchor: 'start' | 'end'
  ): { startAt: string; endAt: string; precision: 'minute' } {
    let start = UiDateUtils.isoLocalDateTimeToDate(range.startAt) ?? new Date();
    let end = UiDateUtils.isoLocalDateTimeToDate(range.endAt) ?? new Date(start.getTime() + (60 * 60 * 1000));
    const minimumDurationMs = this.subEventDefinitionsMinimumDurationMs();
    if (end.getTime() - start.getTime() < minimumDurationMs) {
      if (anchor === 'end') {
        start = new Date(end.getTime() - minimumDurationMs);
      } else {
        end = new Date(start.getTime() + minimumDurationMs);
      }
    }
    return {
      startAt: UiDateUtils.toIsoDateTimeLocal(start),
      endAt: UiDateUtils.toIsoDateTimeLocal(end),
      precision: 'minute'
    };
  }

  private applyEventDateRange(range: { startAt: string; endAt: string; precision?: 'date' | 'minute' }): void {
    this.patchDraft({
      dateRange: { startAt: range.startAt, endAt: range.endAt, precision: 'minute' },
      startAtIso: range.startAt, endAtIso: range.endAt
    });
  }

  private subEventDefinitionsMinimumDurationMs(): number {
    let previousStartOffsetMinutes = 0;
    let previousEndOffsetMinutes = 0;
    let hasPrevious = false;
    let maxEndOffsetMinutes = 0;
    for (const item of ActivityEventDetailDTO.normalizeSubEventDefinitions(this.draft().subEventDefinitions)) {
      const durationMinutes = Math.max(0, Math.trunc(Number(item.durationMinutes) || 0));
      const offsetMinutes = Math.max(0, Math.trunc(Number(item.offsetMinutes) || 0));
      const timing = ActivityEventDetailDTO.normalizeSubEventDefinitionTiming(item.timing);
      const startOffsetMinutes = !hasPrevious
        ? offsetMinutes
        : timing === 'During'
          ? previousStartOffsetMinutes + offsetMinutes
          : previousEndOffsetMinutes + offsetMinutes;
      previousStartOffsetMinutes = startOffsetMinutes;
      previousEndOffsetMinutes = startOffsetMinutes + durationMinutes;
      maxEndOffsetMinutes = Math.max(maxEndOffsetMinutes, previousEndOffsetMinutes);
      hasPrevious = true;
    }
    return maxEndOffsetMinutes * 60 * 1000;
  }

  private normalizeEventSlotTemplates(): void {
    if (!this.draft().slotsEnabled) {
      this.patchDraft({ slotsEnabled: false, slotTemplates: [] });
      return;
    }
    this.patchDraft({ slotsEnabled: true, slotTemplates: ActivityEventDetailDTO.normalizeSlotTemplates(this.draft().slotTemplates) });
  }

  private syncFirstSubEventLocationFromMainEvent(): void {
    if (this.isPublishedManageMode() || this.draft().subEvents.length === 0) {
      return;
    }
    this.draft.update(current => Object.assign(new ActivityEventDetailDTO(), current).syncFirstSubEventLocation(current.location));
  }

  private eventLocationRouteStops(): string[] {
    const mainLocation = ActivityEventDetailDTO.normalizeLocation(this.draft().location).trim();
    const subEventStops = ActivityEventDetailDTO.sortSubEventsByStartAsc(this.draft().subEvents)
      .map(item => ActivityEventDetailDTO.normalizeLocation(item.location).trim())
      .filter(stop => stop.length > 0);
    const ordered = [mainLocation, ...subEventStops].filter(stop => stop.length > 0);
    return Array.from(new Set(ordered));
  }

  private normalizedEventImageUrl(): string {
    return `${this.draft().imageUrl ?? ''}`.trim();
  }

}
