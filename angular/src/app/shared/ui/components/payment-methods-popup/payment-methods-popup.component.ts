import { patchVisibleRowById } from '../../smart-list-row';
import { RowViewPipe } from '../../converters/row-view.pipe';
import { PricingBuilder } from '../../../core/base/builders/payments/pricing.builder';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { CashReceiptPopupComponent } from './cash-receipt-popup.component';
import { SummaryCurrencyPopupComponent } from '../summary-currency-popup/summary-currency-popup.component';
import { DoCheck, ChangeDetectionStrategy, Component, HostListener, OnDestroy, viewChild, computed, effect, untracked, inject, signal } from '@angular/core';
import { DomSanitizer, type SafeResourceUrl } from '@angular/platform-browser';
import { from } from 'rxjs';

import {
  UiLinkUtils,
  type ListQuery,
  DialogStore,
  type AppMenuItem,
  type AppMenuItemSelectEvent,
  type AppMenuTrigger,
  PopupComponent,
  type PopupControl,
  type PopupMenuSelectEvent,
  type PopupModel,
  SmartListComponent,
  type SmartListConfig,
  type SmartListItemMenuContext,
  type SmartListLoadPage,
  PaymentCardComponent,
  SingleRowComponent,
  type PaymentCardData,
  type SingleRowData,
  I18nPipe
} from '@fssrepository/myscoutee-components';
import { AssetCardBuilder, AssetsService, WorkspaceDeploymentConfigurationService, EventsService, I18nService, PaymentMethodsService, WorkspaceUsersService } from '../../../core';
import type * as AppDTOs from '../../../core/contracts';

import type {
  PaymentHistoryDirection,
  PaymentHistoryItemDto,
  PaymentMethodRegistrationDto,
  PaymentProvider,
  SavedPaymentMethodDto
} from '../../../core/contracts/payments/payment-method.interface';
import { WorkspaceUserProfileStore } from '../../context/stores/profile/workspace-user-profile.store';
import { PaymentMethodsPopupStore } from '../../context/stores/payment/payment-methods-popup.store';
import {
  ActivitiesPopupStore,
  eventChatHeaderStateFromChat,
  eventChatPopupRequestFromChat
} from '../../context/stores/activity/activities-popup.store';
import { EventCheckoutDialogStore } from '../../context/stores/event/event-checkout-dialog.store';
import { AssetStore } from '../../context/stores/asset/asset.store';
import { AssetPopupStore } from '../../context/stores/asset/asset-popup.store';

import { ChatPopupHeaderContextConverter } from '../../converters/chat/chat-popup-header-context.converter';

interface PaymentListFilters { counterpartyUserId?:string; revision: number; direction?: PaymentHistoryDirection; }
const HISTORY_FILTERS = {
  all: { label: 'payment.history.filter.all', icon: 'swap_vert', palette: 'blue' },
  expenses: { label: 'payment.history.filter.expenses', icon: 'north_east', palette: 'red' },
  income: { label: 'payment.history.filter.income', icon: 'south_west', palette: 'green' }
} as const;

interface PaymentPopupMenuContext {
  action: 'counterparty' | 'summary-currency' | 'record-cash' | 'open-cards' | 'add-card' | 'confirm-card' | 'set-history-direction';
  direction?: PaymentHistoryDirection;
}

@Component({
  selector: 'app-payment-methods-popup',
  standalone: true,
  imports: [
    RowViewPipe,CashReceiptPopupComponent,SummaryCurrencyPopupComponent, PopupComponent, SmartListComponent, PaymentCardComponent, SingleRowComponent, I18nPipe],
  templateUrl: './payment-methods-popup.component.html',
  styleUrl: './payment-methods-popup.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class PaymentMethodsPopupComponent implements DoCheck, OnDestroy {
  protected readonly store = inject(PaymentMethodsPopupStore);
  private readonly userProfileStore = inject(WorkspaceUserProfileStore);
  private readonly users = inject(WorkspaceUsersService);
  private readonly paymentMethods = inject(PaymentMethodsService);
  private readonly deploymentConfiguration = inject(WorkspaceDeploymentConfigurationService);
  private readonly events = inject(EventsService);
  private readonly activities = inject(ActivitiesPopupStore);
  private readonly eventCheckoutDialog = inject(EventCheckoutDialogStore);
  private readonly assets = inject(AssetsService);
  private readonly assetStore = inject(AssetStore);
  private readonly assetPopup = inject(AssetPopupStore);
  private readonly dialogStore = inject(DialogStore);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly i18n = inject(I18nService);
  private readonly explanationGuide = inject(ExplanationGuideService);

  private readonly historyList = viewChild<SmartListComponent<PaymentHistoryItemDto, PaymentListFilters>>('historyList');
  private readonly revisionRef = signal(0);
  private readonly canAddRef = signal(false);
  private readonly cardsOpenRef = signal(false);
  private readonly registrationRef = signal<{
    id: string;
    origin: string;
    safeUrl: SafeResourceUrl;
    verificationHold?: PaymentMethodRegistrationDto['verificationHold'];
    provider: PaymentProvider;
    expiresAtIso: string;
    replacesPaymentMethodId: string | null;
  } | null>(null);
  private readonly registrationFrameOpenRef = signal(false);
  private readonly busyRef = signal(false);
  private readonly errorRef = signal('');
  protected readonly cashReceiptOpen = signal(false);
  protected readonly currencyPickerOpen = signal(false);
  private readonly currencyRefresh = effect(() => {
    const revision = this.paymentMethods.summaryCurrencyRevision();
    if (revision > 0) untracked(() => this.revisionRef.update(value => value + 1));
  });
  private unregisterExplanationContext: (() => void) | null = null;
  private readonly explanationContextEffect = effect(() => {
    if (this.store.isOpen() && this.store.picker() === null) {
      this.unregisterExplanationContext ??= this.explanationGuide.registerContext('payment.history');
    } else {
      this.unregisterExplanationContext?.();
      this.unregisterExplanationContext = null;
    }
  });
  protected readonly euroSummary = this.store.euroSummary;
  private readonly historyDirectionRef = signal<PaymentHistoryDirection>('all');
  private readonly viewer = computed(() => ({
    userId: this.userProfileStore.activeUserId().trim(),
    cards: new Map<string, SavedPaymentMethodDto>(),
    bookings: new WeakMap<readonly AppDTOs.AssetMemberRequestDTO[], Map<string, AppDTOs.AssetMemberRequestDTO>>()
  }));
  private historyVersion = 0;
  private popupVersion = 0;
  private readonly popupLifetime = effect(onCleanup => {
    if (!this.store.isOpen()) return;
    this.viewer();
    onCleanup(() => this.clearPopup());
  });

  private paymentContext() {
    const viewer = this.viewer();
    const version = this.popupVersion;
    return {
      userId: this.activeUserId(),
      current: () => version === this.popupVersion && viewer === this.viewer() && this.store.isOpen()
    };
  }

  private registrationPoll: ReturnType<typeof setTimeout> | null = null;
  private registrationRefreshInFlight = false;

  protected readonly cardsOpen = this.cardsOpenRef.asReadonly();
  protected readonly registration = computed(() => {
    const current = this.registrationRef();
    return current && {
      safeUrl: current.safeUrl,
      holdNotice: this.holdNotice(current.verificationHold),
      logo: `assets/payment-providers/${current.provider}.svg`,
      label: current.provider.charAt(0).toUpperCase() + current.provider.slice(1)
    };
  });
  protected readonly registrationFrameOpen = this.registrationFrameOpenRef.asReadonly();
  protected readonly busy = this.busyRef.asReadonly();
  protected readonly error = this.errorRef.asReadonly();
  protected readonly historyDirection = this.historyDirectionRef.asReadonly();
  protected readonly localMode = this.paymentMethods.localModeEnabled;
  protected readonly pickerMode = computed(() => this.store.picker() !== null);

  protected readonly query = computed<Partial<ListQuery<PaymentListFilters>>>(() => ({
    page: 0,
    pageSize: 6,
    sort: 'createdAt',
    direction: 'desc',
    filters: { revision: this.revisionRef() }
  }));

  protected readonly allHistoryQuery = computed<Partial<ListQuery<PaymentListFilters>>>(() => ({
    page: 0,
    pageSize: 20,
    sort: 'createdDate',
    direction: 'desc',
    filters: { revision: this.revisionRef(), direction: this.historyDirectionRef(), counterpartyUserId:this.store.counterparty()?.userId }
  }));

  protected readonly cardListConfig: SmartListConfig<SavedPaymentMethodDto, PaymentListFilters> = {
    pageSize: 6,
    defaultView: 'list',
    showStickyHeader: false,
    emptyLabel: 'payment.cards.empty',
    emptyDescription: this.localMode
      ? 'payment.cards.empty.local.description'
      : 'payment.cards.empty.description',
    listLayout: 'card-grid',
    desktopColumns: 2,
    mobileColumns: 1,
    headerProgress: { enabled: true, placement: 'inline', tone: 'accent' },
    trackBy: (_index, item) => item.id
  };

  protected readonly allHistoryListConfig: SmartListConfig<PaymentHistoryItemDto, PaymentListFilters> = {
    pageSize: 20,
    defaultView: 'list',
    showStickyHeader: false,
    emptyLabel: 'payment.history.empty',
    emptyDescription: 'payment.history.empty.description',
    pollIntervalMs: PaymentMethodsService.HISTORY_POLL_INTERVAL_MS,
    cacheable: true,
    sortable: { sortKey: item => [-Date.parse(item.createdAtIso), item.id] },
    groupBy: item => `${item.createdAtIso ?? ''}`.slice(0, 10),
    showFirstGroupMarker: true,
    headerProgress: { enabled: true, placement: 'inline', tone: 'accent' },
    trackBy: (_index, item) => item.id
  };

  protected readonly loadCards: SmartListLoadPage<SavedPaymentMethodDto, PaymentListFilters> = (query, context) => {
    const { userId, current } = this.paymentContext();
    return from(this.paymentMethods.queryPage(userId, query, context?.signal).then(page => {
      context?.signal?.throwIfAborted();
      if (!current()) throw new DOMException('Payment window changed', 'AbortError');
      if (page.currentProvider) {
        this.deploymentConfiguration.applyPaymentProviderId(
          page.currentProvider === 'none' ? null : page.currentProvider
        );
      }
      const orderedItems = this.orderPaymentMethods(page.items);
      const cards = this.viewer().cards;
      cards.clear();
      orderedItems.forEach(item => cards.set(item.id, { ...item }));
      this.canAddRef.set(page.canAdd === true);
      if (page.pendingRegistration?.status === 'pending') {
        this.trackRegistration(page.pendingRegistration, false);
      }
      const pending = page.pendingRegistration?.status === 'pending'
        ? this.pendingPaymentMethod(page.pendingRegistration)
        : null;
      if (!pending) return { ...page, items: orderedItems };
      const replacedId = page.pendingRegistration?.replacesPaymentMethodId?.trim() || null;
      const replaced = replacedId && cards.has(replacedId);
      const items = replaced
        ? orderedItems.map(item => item.id === replacedId ? pending : item)
        : [...orderedItems, pending];
      return { ...page, items, total: Math.min(6, page.total + (replaced ? 0 : 1)) };
    }));
  };

  protected readonly loadAllHistory: SmartListLoadPage<PaymentHistoryItemDto, PaymentListFilters> = (query, context) => {
    const { userId, current } = this.paymentContext();
    return from(this.paymentMethods.queryAllHistory(userId, query, context?.signal).then(page => {
      context?.signal?.throwIfAborted();
      if (!current()) throw new DOMException('Payment window changed', 'AbortError');
      this.store.applyHistorySummary(userId, page);
      return page;
    }));
  };

  protected readonly mainPopupModel = computed<PopupModel<PaymentPopupMenuContext>>(() => {
    const member = this.store.counterparty();
    return {
      errorMessage: this.cardsOpen() ? null : this.error(),
      title: 'payment.history.title',
      subtitle: 'payment.history.subtitle',
      showToolbar:true,
      toolbarControls:[{...this.headerActionControl({id:'counterparty',action:'custom',icon:member ? null : 'people',label:member?.name||'all',
        imageUrl:member?.avatarUrl,imageFallback:member?.initials,imageShape:'circle',counter:member?1:null,
        trailingIcon:'chevron_right',layout:'pill',palette:'blue',context:{action:'counterparty'}}),align:'start'},
        ...this.historyHeaderTotals().map(total => ({...this.headerActionControl({id:`total-${total.tone}`,action:'custom',label:total.text,
          trailingIcon:'chevron_right',layout:'pill',palette:total.tone==='expense'?'red':'green',context:{action:'summary-currency'}}),guideFieldId:'payment-history-totals',align:'end' as const}))],
      ariaLabel: 'payment.history.title',
      closeAriaLabel: 'payment.history.close',
      size: 'wide',
      height: 'full',
      bodyLayout: 'fill',
      headerTone: 'accent',
      headerPalette: 'blue',
      headerControls: [this.historyFilterControl(), this.headerActionControl({
        id: 'record-cash', icon: 'payments', label: 'payment.cash.record', ariaLabel: 'payment.cash.record',
        palette: 'green', layout: 'pill', collapsible: true, action: 'custom', context: { action: 'record-cash' }
      }), ...(this.deploymentConfiguration.paymentCardsAvailable() ? [this.headerActionControl({
        id: 'open-cards',
        collapsible: true,
        icon: 'credit_card',
        label: 'payment.cards.open',
        ariaLabel: 'payment.cards.open.aria',
        palette: 'blue',
        layout: 'pill',
        action: 'custom',
        context: { action: 'open-cards' }
      })] : [])],
      onMenuSelect: event => this.onHeaderMenuSelect(event),
      onClose: () => this.closeAll()
    };
  });

  protected readonly cardsPopupModel = computed<PopupModel<PaymentPopupMenuContext>>(() => {
    const headerControls: PopupControl<PaymentPopupMenuContext>[] = [this.headerActionControl({
      id: 'add-card',
      icon: 'add',
      label: 'payment.cards.add',
      ariaLabel: 'payment.cards.add.aria',
      disabled: this.localMode || !this.canAddRef() || this.busyRef() || this.registrationRef() !== null,
      palette: 'green',
      layout: 'pill',
      action: 'custom',
      context: { action: 'add-card' }
    })];
    if (this.pickerMode()) {
      headerControls.push(this.headerActionControl({
        id: 'confirm-card',
        icon: 'done',
        ariaLabel: 'payment.cards.select.confirm',
        disabled: !this.selectedPaymentMethod(),
        palette: 'green',
        layout: 'icon',
        action: 'custom',
        context: { action: 'confirm-card' }
      }));
    }
    return {
      errorMessage: this.error(),
      title: this.pickerMode() ? 'payment.cards.select.title' : 'payment.cards.title',
      subtitle: this.localMode ? 'payment.cards.subtitle.local' : 'payment.cards.subtitle',
      ariaLabel: this.pickerMode() ? 'payment.cards.select.aria' : 'payment.cards.manage.aria',
      closeAriaLabel: 'payment.cards.close',
      size: 'wide',
      height: 'full',
      bodyLayout: 'fill',
      headerTone: 'accent',
      headerPalette: 'blue',
      headerControls,
      onMenuSelect: event => this.onHeaderMenuSelect(event),
      onClose: () => this.closeCards()
    };
  });

  protected readonly registrationPopupModel = computed<PopupModel>(() => {
    return {
      title: 'payment.registration.title',
      subtitle: 'payment.registration.subtitle',
      ariaLabel: 'payment.registration.aria',
      closeAriaLabel: 'payment.registration.close',
      size: 'default',
      height: 'full',
      bodyLayout: 'flush',
      headerTone: 'accent',
      headerPalette: 'green',
      onClose: () => this.closeRegistration()
    };
  });

  private readonly monthStarted = signal(Date.now());
  private readonly nextMonth = computed(() => {
    const date = new Date(this.monthStarted());
    return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1);
  });

  ngDoCheck(): void {
    const now = Date.now();
    if (now >= this.nextMonth()) this.monthStarted.set(now);
  }

  protected readonly paymentCard = (method: SavedPaymentMethodDto): PaymentCardData => {
    this.monthStarted();
    const loading = method.status === 'registering';
    const expired = this.paymentMethodExpired(method);
    const requiresRetokenization = !this.localMode && !loading && !expired
      && this.paymentMethodRequiresRetokenization(method);
    const deleteAction = {
      id: 'delete-payment-card',
      label: 'payment.cards.delete',
      icon: 'delete',
      tone: 'destructive' as const
    };
    return {
      id: method.id,
      provider: method.provider,
      brand: method.brand,
      last4: method.last4,
      expiryMonth: method.expiryMonth,
      expiryYear: method.expiryYear,
      cardholderName: method.cardholderName,
      artworkUrl: method.artworkUrl,
      loading,
      loadingLabel: loading ? 'payment.registration.pending' : undefined,
      disabled: loading || expired || requiresRetokenization,
      expired,
      requiresRetokenization,
      selected: !expired && !requiresRetokenization && this.pickerMode()
        && this.store.selectedPaymentMethodId() === method.id,
      paymentMenuActions: loading
        ? []
        : expired
          ? [deleteAction]
          : requiresRetokenization
            ? [
                {
                  id: 'retokenize-payment-card',
                  label: 'payment.cards.retokenize',
                  icon: 'published_with_changes',
                  tone: 'warning' as const
                },
                deleteAction
              ]
            : this.pickerMode()
              ? []
              : [
                  {
                    id: 'replace-payment-card',
                    label: 'payment.cards.replace',
                    icon: 'published_with_changes',
                    tone: 'accent' as const
                  },
                  deleteAction
                ]
    };
  };

  protected readonly historyItem = (item: PaymentHistoryItemDto) => {
    this.i18n.revision();
    return this.historyRow(item, true);
  };

  private historyRow(item: PaymentHistoryItemDto, withMenu = false): SingleRowData<PaymentHistoryItemDto> {
    const refundAudit = item.auditKind === 'refund';
    const amount = PricingBuilder.formatMoney(
      Number(item.amount) || 0,
      item.currency,
      item.direction === 'income' ? '+' : '−'
    );
    const date = new Date(item.createdAtIso);
    const statusLabel = this.paymentStatusLabel(item.status);
    const statusTone = this.paymentStatusTone(item.status);
    const pendingStatus = ['pending', 'authorization_pending', 'customer_action_required',
      'requires_action', 'requires_capture', 'refund_requested'].includes(item.status);
    return {
      id: item.id,
      title: amount,
      surfaceTone: item.status === 'deleted' ? 'muted' : item.direction === 'income' ? 'success' : 'danger',
      subtitle: item.counterpartyName || item.sourceId || this.i18n.translate('payment'),
      detail: item.note || (Number.isNaN(date.getTime()) ? null : date.toLocaleString(undefined, {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
      })),
      icon: item.status === 'captured' ? 'check_circle' : refundAudit ? 'currency_exchange' : 'payments',
      avatarToneClass: `payment-history-avatar payment-history-avatar--${
        item.status === 'failed' ? 'failed' : item.direction
      }`,
      badges: [
        {
          label: ['cash','bank-transfer'].includes(item.provider)?this.i18n.translate(`payment.manual.method.${item.provider}.short`):item.provider,
          icon: item.provider==='bank-transfer'?'account_balance':item.provider.toLowerCase() === 'stripe' ? 'payment' : 'account_balance_wallet',
          tone: item.provider === 'cash' ? 'success' : ['stripe', 'bank-transfer'].includes(item.provider.toLowerCase()) ? 'info' : 'accent',
          position: 'inline'
        },
        {
          label: statusLabel,
          tone: statusTone === 'refund' ? 'accent'
            : statusTone !== 'neutral' ? statusTone
            : pendingStatus ? 'warning' : item.status === 'created' ? 'info' : 'muted',
          position: 'top-right'
        },
        ...(!refundAudit && item.refundRequestStatus === 'pending'
          ? [{
              label: this.i18n.translate('payment.history.refund.pending'),
              icon: 'pending_actions',
              tone: 'warning' as const,
              position: 'inline' as const
            }]
          : [])
      ],
      menuActions: withMenu ? this.paymentHistoryMenuActions(item) : [],
      eagerDetail: item
    };
  }

  protected onPaymentHistoryMenuSelect(event: AppMenuItemSelectEvent<string, unknown>): void {
    const row = (event.context as { card: SingleRowData<PaymentHistoryItemDto> } | undefined)?.card;
    const item = row?.eagerDetail;
    if (!item) return;
    if (event.id === 'delete' && item.fulfillmentKind === 'cash-receipt') {
      this.confirmCashReceiptDeletion(item);
    } else if (event.id === 'paymentSummary') {
      void this.openPaymentSummary(item);
    } else if (event.id === 'requestRefund') {
      this.confirmRefundRequest(item);
    } else if (event.id === 'approveRefund') {
      this.confirmRefundApproval(item);
    } else if (event.id === 'askAssetOwner' || event.id === 'askOrganizer') {
      void this.openPaymentServiceChat(item);
    }
  }

  protected selectCard(method: SavedPaymentMethodDto, event: Event): void {
    event.preventDefault();
    event.stopPropagation();
    if (!this.pickerMode() || method.status !== 'active' || this.paymentMethodExpired(method)
      || this.paymentMethodRequiresRetokenization(method)) return;
    this.store.togglePickerSelection(method.id);
  }

  protected onCardMenuSelect(event: AppMenuItemSelectEvent<string, unknown>): void {
    const method = (event.context as SmartListItemMenuContext<SavedPaymentMethodDto> | undefined)?.item;
    if (!method) return;
    event.sourceEvent.preventDefault();
    event.sourceEvent.stopPropagation();
    if (event.id === 'replace-payment-card' || event.id === 'retokenize-payment-card') {
      void this.beginRegistration(method.id);
    } else if (event.id === 'delete-payment-card') {
      this.confirmDelete(method);
    }
  }

  private confirmDelete(method: SavedPaymentMethodDto): void {
    const { userId, current } = this.paymentContext();
    this.dialogStore.open({
      title: 'payment.cards.delete.title',
      message: this.i18n.translateParams('payment.cards.delete.message', {
        brand: method.brand,
        last4: method.last4
      }),
      cancelLabel: 'cancel',
      confirmLabel: 'payment.cards.delete',
      busyConfirmLabel: 'payment.cards.delete.busy',
      confirmTone: 'danger',
      failureMessage: 'payment.cards.delete.error',
      onConfirm: async () => {
        if (!current()) return;
        await this.paymentMethods.deletePaymentMethod(userId, method.id);
        if (!current()) return;
        this.viewer().cards.delete(method.id);
        this.errorRef.set('');
        this.revisionRef.update(value => value + 1);
      }
    });
  }

  @HostListener('window:message', ['$event'])
  protected onProviderMessage(event: MessageEvent): void {
    const registration = this.registrationRef();
    if (!registration || event.origin !== registration.origin) return;
    const payload = event.data as { type?: string; registrationId?: string; status?: string } | null;
    if (payload?.type !== 'myscoutee:payment-method-registration' || payload.registrationId !== registration.id) return;
    if (payload.status === 'completed' || payload.status === 'cancelled' || payload.status === 'expired' || payload.status === 'failed') {
      this.registrationFrameOpenRef.set(false);
      void this.refreshRegistration();
    }
  }

  private onHeaderMenuSelect(event: PopupMenuSelectEvent<PaymentPopupMenuContext>): void {
    event.itemSelect.sourceEvent.preventDefault();
    event.itemSelect.sourceEvent.stopPropagation();
    const action = event.itemSelect.context?.action;
    if(action==='counterparty'){void this.store.chooseCounterparty();return;}
    if(action==='summary-currency'){this.currencyPickerOpen.set(true);return;}
    if (action === 'record-cash') { this.cashReceiptOpen.set(true); return; }
    if (action === 'set-history-direction') {
      const direction = event.itemSelect.context?.direction;
      if (direction && direction !== this.historyDirectionRef()) {
        this.historyDirectionRef.set(direction);
        this.revisionRef.update(value => value + 1);
      }
      return;
    }
    if (action === 'add-card') {
      void this.beginRegistration(null);
      return;
    }
    if (action === 'open-cards') {
      if (!this.deploymentConfiguration.paymentCardsAvailable()) return;
      this.errorRef.set('');
      this.cardsOpenRef.set(true);
      return;
    }
    if (action === 'confirm-card') {
      const selected = this.selectedPaymentMethod();
      if (selected) this.store.confirm(selected);
    }
  }

  private selectedPaymentMethod(): SavedPaymentMethodDto | null {
    const selectedId = this.store.selectedPaymentMethodId();
    const selected = selectedId ? this.viewer().cards.get(selectedId) ?? null : null;
    return selected?.status === 'active' && !this.paymentMethodExpired(selected)
      && !this.paymentMethodRequiresRetokenization(selected)
      ? selected
      : null;
  }

  private paymentMethodRequiresRetokenization(method: SavedPaymentMethodDto): boolean {
    const activeProvider = `${this.deploymentConfiguration.paymentProviderId() ?? ''}`.trim().toLowerCase();
    const tokenProvider = `${method.provider ?? ''}`.trim().toLowerCase();
    return Boolean(activeProvider && tokenProvider && activeProvider !== tokenProvider);
  }

  private orderPaymentMethods(methods: readonly SavedPaymentMethodDto[]): SavedPaymentMethodDto[] {
    return methods
      .map((method, index) => ({ method, index }))
      .sort((left, right) => this.paymentMethodDisplayRank(left.method)
        - this.paymentMethodDisplayRank(right.method)
        || left.index - right.index)
      .map(({ method }) => method);
  }

  private paymentMethodDisplayRank(method: SavedPaymentMethodDto): number {
    if (this.paymentMethodExpired(method)) return 2;
    return this.paymentMethodRequiresRetokenization(method) ? 1 : 0;
  }

  private paymentMethodExpired(method: SavedPaymentMethodDto): boolean {
    if (`${method.status ?? ''}`.trim().toLowerCase() === 'expired') return true;
    const year = Number(method.expiryYear);
    const month = Number(method.expiryMonth);
    if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) return true;
    return Date.now() >= Date.UTC(year, month, 1);
  }

  private async beginRegistration(replacesPaymentMethodId: string | null): Promise<void> {
    if (this.localMode || this.busyRef()) return;
    const { userId, current } = this.paymentContext();
    this.busyRef.set(true);
    this.errorRef.set('');
    try {
      const registration = await this.paymentMethods.beginRegistration(userId, {
        replacesPaymentMethodId
      });
      if (!current()) return;
      this.trackRegistration(registration, true);
      this.revisionRef.update(value => value + 1);
    } catch (error) {
      if (!current()) return;
      if (error instanceof Error && 'error' in error) {
        this.deploymentConfiguration.applyPaymentProviderChangeResponse(
          (error as Error & { error?: unknown }).error
        );
      }
      this.errorRef.set(this.errorKey(error, 'payment.registration.error.start'));
    } finally {
      if (current()) this.busyRef.set(false);
    }
  }

  private startRegistrationPolling(): void {
    this.stopRegistrationPolling();
    this.registrationPoll = setTimeout(() => void this.refreshRegistration(), 1500);
  }

  private async refreshRegistration(): Promise<void> {
    const current = this.registrationRef();
    if (!current || this.registrationRefreshInFlight) return;
    const context = this.paymentContext();
    const isCurrent = () => context.current() && this.registrationRef() === current;
    this.registrationRefreshInFlight = true;
    try {
      const registration = await this.paymentMethods.refreshRegistration(context.userId, current.id);
      if (!isCurrent()) return;
      if (registration.status === 'pending') {
        if (this.registrationExpired(current.expiresAtIso)) this.finishRegistration('expired');
        return;
      }
      if (registration.status === 'completed' && registration.paymentMethod) {
        this.viewer().cards.set(registration.paymentMethod.id, { ...registration.paymentMethod });
        if (this.pickerMode()) {
          this.store.selectPickerPaymentMethod(registration.paymentMethod.id);
        }
      }
      this.finishRegistration(registration.status);
      if (registration.status === 'completed') {
        this.errorRef.set('');
      } else if (registration.status === 'cancelled') {
        this.errorRef.set('payment.registration.error.cancelled');
      } else if (registration.status === 'expired') {
        this.errorRef.set('payment.registration.error.expired');
      } else {
        this.errorRef.set('payment.registration.error.failed');
      }
    } catch (error) {
      if (!isCurrent()) return;
      if (error instanceof Error && 'error' in error) {
        this.deploymentConfiguration.applyPaymentProviderChangeResponse(
          (error as Error & { error?: unknown }).error
        );
      }
      this.errorRef.set(this.errorKey(error, 'payment.registration.error.status'));
      if (this.registrationExpired(current.expiresAtIso)) this.finishRegistration('expired');
    } finally {
      if (context.current()) this.registrationRefreshInFlight = false;
      if (isCurrent()) this.startRegistrationPolling();
    }
  }

  private closeRegistration(): void {
    this.registrationFrameOpenRef.set(false);
  }

  private clearPopup(): void {
    this.popupVersion++;
    this.stopRegistrationPolling();
    this.registrationRefreshInFlight = false;
    this.registrationRef.set(null);
    this.busyRef.set(false);
    this.canAddRef.set(false);
    this.currencyPickerOpen.set(false);
    this.cashReceiptOpen.set(false);
    this.closeRegistration();
    this.cardsOpenRef.set(false);
    this.errorRef.set('');
  }

  private closeAll(): void {
    this.clearPopup();
    this.store.close();
  }

  private closeCards(): void {
    this.closeRegistration();
    if (this.pickerMode()) {
      this.closeAll();
    } else {
      this.cardsOpenRef.set(false);
    }
  }

  private stopRegistrationPolling(): void {
    if (this.registrationPoll !== null) {
      clearTimeout(this.registrationPoll);
      this.registrationPoll = null;
    }
  }

  private holdNotice(hold: PaymentMethodRegistrationDto['verificationHold']): string | null {
    if (!hold) return null;
    this.i18n.revision();
    return this.i18n.translateParams(
      hold.simulated ? 'payment.registration.hold.simulated' : 'payment.registration.hold',
      { amount: PricingBuilder.formatMoney(hold.amount, hold.currency, '') }
    );
  }

  private trackRegistration(registration: PaymentMethodRegistrationDto, openFrame: boolean): void {
    if (registration.status !== 'pending') {
      this.finishRegistration(registration.status);
      return;
    }
    const paymentUrl = UiLinkUtils.normalizeHttpUrl(registration.paymentUrl);
    if (!paymentUrl) throw new Error('payment.registration.error.page');
    const current = this.registrationRef();
    if (current?.id !== registration.id) {
      this.registrationRef.set({
        id: registration.id,
        origin: new URL(paymentUrl).origin,
        safeUrl: this.sanitizer.bypassSecurityTrustResourceUrl(paymentUrl), // NOSONAR S6268: authenticated registration response, normalized to HTTP(S).
        verificationHold: registration.verificationHold,
        provider: registration.provider,
        expiresAtIso: registration.expiresAtIso,
        replacesPaymentMethodId: registration.replacesPaymentMethodId?.trim() || null
      });
      this.startRegistrationPolling();
    }
    if (openFrame) this.registrationFrameOpenRef.set(true);
  }

  private finishRegistration(status: string): void {
    this.stopRegistrationPolling();
    this.registrationFrameOpenRef.set(false);
    this.registrationRef.set(null);
    this.revisionRef.update(value => value + 1);
    if (status === 'expired') {
      this.errorRef.set('payment.registration.error.expired');
    }
  }

  private registrationExpired(expiresAtIso: string): boolean {
    const expiry = Date.parse(expiresAtIso);
    return Number.isFinite(expiry) && Date.now() >= expiry;
  }

  private pendingPaymentMethod(registration: PaymentMethodRegistrationDto): SavedPaymentMethodDto {
    return {
      id: `registration:${registration.id}`,
      provider: registration.provider,
      brand: '',
      last4: '',
      expiryMonth: 1,
      expiryYear: 2000,
      cardholderName: '',
      artworkKey: '',
      artworkUrl: '',
      status: 'registering',
      createdAtIso: '',
      updatedAtIso: ''
    };
  }

  protected readonly activeUserId = computed<string>(() => {
    const userId = this.viewer().userId;
    if (!userId) throw new Error('payment.error.user.required');
    return userId;
  });

  private errorKey(error: unknown, fallback: string): string {
    const message = error instanceof Error ? error.message.trim() : '';
    return message.startsWith('payment.') ? message : fallback;
  }

  private headerActionControl(trigger: AppMenuTrigger & { id: string }): PopupControl<PaymentPopupMenuContext> {
    return { kind: 'menu', id: trigger.id, trigger };
  }

  private paymentStatusLabel(status: string): string {
    const normalized = `${status ?? ''}`.trim().toLowerCase();
    return normalized ? this.i18n.translate(`payment.status.${normalized}`, status) : '';
  }

  private paymentStatusTone(status: string): 'neutral' | 'success' | 'danger' | 'refund' {
    switch (`${status ?? ''}`.trim().toLowerCase()) {
      case 'failed':
      case 'declined':
      case 'expired':
      case 'cancelled':
      case 'deleted':
        return 'danger';
      case 'captured':
      case 'approved':
      case 'succeeded':
      case 'authorized':
        return 'success';
      case 'released':
      case 'refunded':
      case 'partially_refunded':
        return 'refund';
      default:
        return 'neutral';
    }
  }

  protected historyHeaderTotals(): ReadonlyArray<{ text: string; tone: 'expense' | 'income' }> {
    const summary = this.euroSummary();
    if (!summary) return [];
    if (summary.missingRates > 0) return [
      { text: `${summary.currency} −…`, tone: 'expense' },
      { text: `${summary.currency} +…`, tone: 'income' }
    ];
    return [
      { text: PricingBuilder.formatMoney(summary.outgoing, summary.currency, '−'), tone: 'expense' },
      { text: PricingBuilder.formatMoney(summary.incoming, summary.currency, '+'), tone: 'income' }
    ];
  }

  private historyFilterControl(): PopupControl<PaymentPopupMenuContext> {
    const direction = this.historyDirectionRef();
    const pendingRefundCount = this.store.pendingRefundCount();
    const items: AppMenuItem<string, PaymentPopupMenuContext>[] = (['all', 'expenses', 'income'] as const)
      .map(value => ({
        id: `payment-history-${value}`,
        ...HISTORY_FILTERS[value],
        kind: 'radio',
        surface: 'tinted',
        active: value === direction,
        checked: value === direction,
        counter: value === 'all' || value === 'expenses' ? pendingRefundCount || undefined : undefined,
        context: { action: 'set-history-direction', direction: value }
      }));
    const selected = HISTORY_FILTERS[direction];
    return {
      kind: 'menu',
      id: 'payment-history-filter',
      menuKind: 'select',
      title: 'payment.history.filter.title',
      trigger: {
        id: 'payment-history-filter-trigger',
        collapsible: true,
        label: selected.label,
        icon: selected.icon,
        trailingIcon: 'expand_more',
        counter: pendingRefundCount || undefined,
        palette: selected.palette,
        layout: 'pill',
        ariaLabel: 'payment.history.filter.title'
      },
      items,
      panelAlign: 'end',
      closeOnSelect: true
    };
  }

  private paymentHistoryMenuActions(item: PaymentHistoryItemDto): string[] {
    if (item.auditKind === 'refund') {
      return item.canApproveRefund === true ? ['approveRefund'] : [];
    }
    const actions = item.fulfillmentKind === 'cash-receipt'
      ? (item.direction === 'income' && item.status !== 'deleted' ? ['delete'] : [])
      : ['paymentSummary'];
    if (item.fulfillmentKind !== 'cash-receipt' && item.direction === 'expense' && `${item.recipientUserId ?? ''}`.trim()) {
      actions.push(item.serviceContext === 'asset' ? 'askAssetOwner' : 'askOrganizer');
    }
    if (item.canRequestRefund === true) actions.push('requestRefund');
    if (item.canApproveRefund === true) actions.push('approveRefund');
    return actions;
  }

  private historyConfirmation(mutate: (userId: string) => Promise<AppDTOs.PaymentHistoryMutationDto>) {
    const { userId, current } = this.paymentContext();
    return async () => {
      if (!current()) return;
      const mutation = await mutate(userId);
      if (current()) this.applyPaymentHistoryMutation(mutation);
    };
  }

  private confirmCashReceiptDeletion(item: PaymentHistoryItemDto): void {
    this.dialogStore.open({
      title: 'payment.cash.delete.title', message: 'payment.cash.delete.message',
      cancelLabel: 'cancel', confirmLabel: 'delete', confirmTone: 'danger',
      busyConfirmLabel: 'payment.cards.delete.busy', failureMessage: 'payment.cash.delete.error',
      onConfirm: this.historyConfirmation(userId => this.paymentMethods.deleteCashReceipt(userId, item.id))
    });
  }

  private confirmRefundRequest(item: PaymentHistoryItemDto): void {
    this.dialogStore.open({
      title: 'payment.history.refund.request.title',
      message: this.refundConfirmationMessage(item, item.fulfillmentKind === 'cash-receipt'
        ? 'payment.cash.refund.request.message' : 'payment.history.refund.request.message'),
      cancelLabel: 'cancel',
      confirmLabel: 'payment.history.refund.request',
      confirmTone: 'warning',
      failureMessage: 'payment.history.refund.request.error',
      onConfirm: this.historyConfirmation(userId => this.paymentMethods.requestRefund(userId, item.id))
    });
  }

  private confirmRefundApproval(item: PaymentHistoryItemDto): void {
    this.dialogStore.open({
      title: 'payment.history.refund.approve.title',
      message: this.refundConfirmationMessage(item, item.fulfillmentKind === 'cash-receipt'
        ? 'payment.cash.refund.approve.message' : 'payment.history.refund.approve.message'),
      cancelLabel: 'cancel',
      confirmLabel: 'payment.history.refund.approve',
      confirmTone: 'accent',
      failureMessage: 'payment.history.refund.approve.error',
      onConfirm: this.historyConfirmation(userId => this.paymentMethods.approveRefund(userId, item.id))
    });
  }

  private refundConfirmationMessage(item: PaymentHistoryItemDto, leadKey: string): string {
    const preview = item.refundPreview;
    if (!preview) return this.i18n.translate(leadKey);
    const currency = preview.currency || item.currency;
    return [
      this.i18n.translate(leadKey),
      this.i18n.translateParams('payment.history.refund.preview.amount', {
        amount: PricingBuilder.formatMoney(preview.refundableAmount, currency, '+')
      }),
      this.i18n.translateParams('payment.history.refund.preview.retained', {
        amount: PricingBuilder.formatMoney(preview.retainedAmount, currency, '−')
      }),
      this.refundPolicyBasis(item)
    ].filter(Boolean).join('\n');
  }

  private refundPolicyBasis(item: PaymentHistoryItemDto): string {
    const preview = item.refundPreview;
    if (preview?.ruleId === 'cash-receipt') return this.i18n.translate('payment.history.refund.preview.full');
    if (preview?.ruleId === 'event-terms-changed') return this.i18n.translate('payment.history.refund.preview.changed.terms');
    if (preview?.ruleId === 'assignment-manager-takeover') {
      return this.i18n.translate('payment.history.refund.preview.takeover');
    }
    if (!preview?.ruleId) {
      return preview?.ruleDescription || this.i18n.translate('payment.history.refund.preview.no.policy');
    }
    const currency = preview.currency || item.currency;
    const refund = preview.refundKind === 'full'
      ? this.i18n.translate('payment.history.refund.preview.full')
      : preview.refundKind === 'fixed_amount'
        ? PricingBuilder.formatMoney(Number(preview.refundValue) || 0, currency, '+')
        : preview.refundKind === 'none'
          ? this.i18n.translate('payment.history.refund.preview.none')
          : this.i18n.translateParams('payment.history.refund.preview.percent', {
              percent: Number(preview.refundValue) || 0
            });
    return this.i18n.translateParams('payment.history.refund.preview.policy', {
      refund,
      offset: Math.max(0, Number(preview.ruleOffsetValue) || 0),
      unit: this.i18n.translate(`payment.history.refund.preview.unit.${preview.ruleOffsetUnit || 'days'}`)
    });
  }

  protected applyPaymentHistoryMutation(mutation: AppDTOs.PaymentHistoryMutationDto): void {
    this.store.applyHistorySummary(this.activeUserId(), mutation);
    const list = this.historyList();
    const direction = this.historyDirectionRef();
    const member = this.store.counterparty();
    for (const item of mutation.items ?? [mutation.item]) {
      const matches = (direction === 'all' || (direction === 'expenses' ? item.direction === 'expense' : item.direction === 'income'))
        && (!member || member.userId === item.counterpartyUserId);
      if (!matches) {
        list?.removeVisibleItemByIdentity(item.id);
      } else if (!patchVisibleRowById(list, item.id, () => item)) {
        list?.reinsertVisibleItem(item, { loadedRange: 'before-or-within' });
      }
    }
  }

  private beginHistoryAction() {
    this.errorRef.set('');
    const context = this.paymentContext();
    const version = ++this.historyVersion;
    return { userId: context.userId, current: () => version === this.historyVersion && context.current() };
  }

  private paymentRequest(requests: readonly AppDTOs.AssetMemberRequestDTO[] | undefined, sessionId?: string | null) {
    if (!requests?.length) return null;
    const viewer = this.viewer();
    let sessions = viewer.bookings.get(requests);
    if (!sessions) {
      // Server updates replace the request array. Index only this viewer, retaining the first legacy match.
      const bySession = new Map<string, AppDTOs.AssetMemberRequestDTO>();
      requests.forEach(request => {
        if (request.userId?.trim() !== viewer.userId) return;
        const id = request.booking?.paymentSessionId?.trim();
        if (!bySession.has('')) bySession.set('', request);
        if (id && !bySession.has(id)) bySession.set(id, request);
      });
      viewer.bookings.set(requests, bySession);
      sessions = bySession;
    }
    return sessions.get(sessionId?.trim() || '') ?? null;
  }

  private async openPaymentServiceChat(item: PaymentHistoryItemDto): Promise<void> {
    const { userId, current } = this.beginHistoryAction();
    try {
      await this.showPaymentServiceChat(item, userId, current);
    } catch {
      if (current()) this.errorRef.set('payment.history.ask.owner.error');
    }
  }

  private async showPaymentServiceChat(item: PaymentHistoryItemDto, activeUserId: string, current: () => boolean): Promise<void> {
    const targetUserId = `${item.recipientUserId ?? ''}`.trim();
    const serviceContext = item.serviceContext === 'asset' ? 'asset' as const : 'event' as const;
    let eventId = `${item.contextEventId ?? (serviceContext === 'event' ? item.sourceId : '')}`.trim();
    let subEventId = `${item.contextSubEventId ?? ''}`.trim();
    const assetId = `${item.contextAssetId ?? (serviceContext === 'asset' ? item.sourceId : '')}`.trim();
    let title = item.sourceId;
    let assetCard: AppDTOs.AssetDTO | AppDTOs.AssetDetailDTO | null = null;
    if (serviceContext === 'asset') {
      assetCard = await this.findPaymentAsset(activeUserId, assetId);
      if (!current()) return;
      title = assetCard?.title ?? item.sourceId;
      if (!eventId || !subEventId) {
        const request = this.paymentRequest(assetCard?.requests, item.checkoutSessionId);
        eventId = `${request?.booking?.eventId ?? eventId}`.trim();
        subEventId = `${request?.booking?.subEventId ?? subEventId}`.trim();
      }
    }
    if (!targetUserId || targetUserId === activeUserId || !eventId
      || (serviceContext === 'asset' && (!assetId || !subEventId))) {
      this.errorRef.set('payment.history.ask.owner.error');
      return;
    }
    if (serviceContext === 'event') {
      await this.users.warmCachedUsers([targetUserId]);
      if (!current()) return;
    }
    const activeUser = this.userProfileStore.activeUserProfile()
      ?? this.users.peekCachedUserById(activeUserId);
    const targetUser = serviceContext === 'asset' ? null : this.users.peekCachedUserById(targetUserId);
    const chat: AppDTOs.ChatDTO = {
      id: serviceContext === 'asset'
        ? `c-service-asset-${assetId}-${subEventId}-${activeUserId}`
        : `c-service-event-${eventId}-${activeUserId}`,
      avatar: targetUserId.slice(0, 2).toUpperCase(),
      title: serviceContext === 'asset' ? `Ask Asset Owner · ${title}` : `Contact Organizer · ${title}`,
      lastMessage: serviceContext === 'asset'
        ? `Service chat with the asset owner for ${title}.`
        : `Service chat with the organizer for ${title}.`,
      lastSenderId: targetUserId,
      memberIds: [activeUserId, targetUserId],
      members: ChatPopupHeaderContextConverter.memberSummaries([
        { id: activeUserId, user: activeUser },
        {
          id: targetUserId,
          user: targetUser,
          fallbackName: serviceContext === 'asset' ? assetCard?.ownerName || 'Asset owner' : 'Organizer',
          imageUrl: serviceContext === 'asset' ? assetCard?.ownerAvatarUrl : null
        }
      ]),
      unread: 0,
      dateIso: new Date().toISOString(),
      channelType: 'serviceEvent',
      serviceContext,
      assetId: serviceContext === 'asset' ? assetId : undefined,
      ownerId: serviceContext === 'asset' ? assetId : eventId,
      ownerUserId: activeUserId,
      eventId,
      subEventId: subEventId || undefined
    };
    await this.activities.ensureEventChatPopupLoaded();
    if (!current()) return;
    this.activities.openStackedEventChat(
      { ...eventChatPopupRequestFromChat(chat), parentZIndex: 22200 },
      eventChatHeaderStateFromChat(chat)
    );
  }

  private async openPaymentSummary(item: PaymentHistoryItemDto): Promise<void> {
    const { userId, current } = this.beginHistoryAction();
    // Cash payments and deleted cards still have a valid read-only receipt.
    const paymentMethod = await this.paymentMethodForHistoryItem(userId, item, current).catch(() => null);
    if (!current()) return;
    try {
      if (item.fulfillmentKind === 'client') {
        await this.openAssetPaymentSummary(item, paymentMethod, userId, current);
        return;
      }
      await this.activities.ensureActivitiesPopupLoaded();
      if (!current()) return;
      const detail = await this.events.loadEventDetailById(userId, item.sourceId);
      if (!current()) return;
      const record = detail
        ? detail as unknown as AppDTOs.ActivityEventRecord
        : await this.events.queryKnownRecordById(userId, item.sourceId);
      if (!current()) return;
      if (!record) {
        this.errorRef.set('payment.summary.error.source.unavailable');
        return;
      }
      const preloadedCheckoutBasket = await this.paymentSummaryBasket(userId, item, record.title);
      if (!current()) return;
      this.eventCheckoutDialog.open({
        mode: 'join',
        userId,
        record,
        readOnlySummary: true,
        preloadedCheckoutBasket,
        paymentMethod,
        paymentProvider: item.provider,
        paymentStatusLabel: this.paymentStatusLabel(item.status),
        paymentStatusTone: this.paymentStatusTone(item.status),
        paymentNote: this.paymentHistoryNote(item),
        failureMessage: this.i18n.translate('payment.summary.error.open'),
        onSubmit: () => undefined
      });
    } catch {
      if (current()) this.errorRef.set('payment.summary.error.open');
    }
  }

  private async openAssetPaymentSummary(
    item: PaymentHistoryItemDto,
    paymentMethod: SavedPaymentMethodDto | null,
    userId: string,
    current: () => boolean
  ): Promise<void> {
    const card = await this.findPaymentAsset(userId, item.sourceId);
    if (!current()) return;
    if (!card) {
      this.errorRef.set('payment.summary.error.asset.unavailable');
      return;
    }
    const request = this.paymentRequest(card.requests, item.checkoutSessionId);
    const audit = item.checkoutSessionId
      ? await this.events.loadCheckoutPaymentAudit(userId, card.id, item.checkoutSessionId)
      : null;
    if (!current()) return;
    const startAtIso = `${audit?.bookingStartAtIso ?? request?.booking?.startAtIso ?? item.createdAtIso}`.trim();
    const endAtIso = `${audit?.bookingEndAtIso ?? request?.booking?.endAtIso ?? startAtIso}`.trim();
    const quantity = Math.max(1, Math.trunc(Number(audit?.bookingQuantity ?? request?.booking?.quantity) || 1));
    const currency = `${audit?.currency ?? item.currency ?? 'USD'}`.trim() || 'USD';
    const totalAmount = Number(audit?.amount ?? item.amount) || 0;
    const rows = PricingBuilder.assetPaymentRows(audit, {
      key: `payment-history-${item.id}`,
      label: card.title,
      detail: request?.booking?.timeframe ?? null,
      amount: totalAmount,
      currency,
      multiplier: null
    }, 'payment-history');
    await this.assetPopup.ensureAssetPopupLoaded();
    if (!current()) return;
    this.assetStore.openAssetEditorEdit({
      cardId: card.id,
      form: AssetCardBuilder.buildAssetFormFromCard(card),
      visibility: AssetCardBuilder.visibilityFromCard(card),
      loading: false,
      readOnly: true,
      runtimeAssignment: {
        quantity,
        quantityMax: quantity,
        quantityLabel: this.i18n.translate('quantity'),
        quantityDescription: request?.booking?.timeframe ?? undefined,
        editable: false
      },
      checkout: {
        sourceId: card.id,
        mode: 'payment-summary',
        phase: 'payment',
        cancellationPolicy: audit?.cancellationPolicy ?? null,
        refundPreview: audit?.refundPreview ?? item.refundPreview ?? null,
        refundPolicyUnavailable: !audit,
        title: this.i18n.translate('event.checkout.payment.summary'),
        subtitle: card.title,
        dateRange: { startAt: startAtIso, endAt: endAtIso, precision: 'minute' },
        dateRangeModel: {
          mode: 'range',
          precision: 'minute',
          valueFormat: 'iso-date-time',
          range: {
            start: { label: this.i18n.translate('asset.borrow.start') },
            end: { label: this.i18n.translate('asset.borrow.end') }
          }
        },
        availableQuantity: quantity,
        pricingPreview: { rows, totalAmount, currency },
        acceptedPolicyIds: [...(request?.booking?.acceptedPolicyIds ?? [])],
        footerItems: [],
        busy: false,
        error: null,
        paymentProvider: item.provider,
        paymentProviderLabel: 'event.editor.payment.recorded',
        paymentStatusLabel: audit?.auditKind === 'booking_price_revision'
          ? 'event.editor.payment.recorded.revised'
          : this.paymentStatusLabel(audit?.status ?? item.status),
        paymentStatusTone: this.paymentStatusTone(audit?.status ?? item.status),
        paymentNote: this.paymentHistoryNote(item),
        paymentMethod
      }
    });
  }

  private async paymentMethodForHistoryItem(
    userId: string,
    item: PaymentHistoryItemDto,
    current: () => boolean
  ): Promise<SavedPaymentMethodDto | null> {
    if (item.paymentMethod) {
      return { ...item.paymentMethod };
    }
    const paymentMethodId = `${item.paymentMethodId ?? ''}`.trim();
    if (!paymentMethodId) {
      return null;
    }
    const cards = this.viewer().cards;
    const cached = cards.get(paymentMethodId);
    if (cached) {
      return { ...cached };
    }
    const page = await this.paymentMethods.queryPage(userId, {
      page: 0,
      pageSize: 6,
      sort: 'createdAt',
      direction: 'desc'
    });
    if (!current()) return null;
    page.items.forEach(method => cards.set(method.id, { ...method }));
    const method = cards.get(paymentMethodId);
    return method ? { ...method } : null;
  }

  private paymentHistoryNote(item: PaymentHistoryItemDto): string {
    const failureReason = `${item.failureReason ?? ''}`.trim();
    if (item.status?.trim().toLowerCase() === 'failed' && failureReason) return failureReason;
    if (this.paymentStatusTone(item.status) !== 'refund' || !item.refundPreview) return '';
    const preview = item.refundPreview;
    return [
      this.i18n.translateParams('payment.history.refund.preview.amount', {
        amount: PricingBuilder.formatMoney(
          preview.refundableAmount,
          preview.currency || item.currency,
          '+'
        )
      }),
      this.refundPolicyBasis(item)
    ].filter(Boolean).join('\n');
  }

  private async findPaymentAsset(
    userId: string,
    sourceId: string
  ): Promise<AppDTOs.AssetDTO | AppDTOs.AssetDetailDTO | null> {
    const normalizedSourceId = sourceId.trim();
    if (!normalizedSourceId) return null;
    const cached = this.assets.peekOwnedAssetById(userId, normalizedSourceId);
    if (cached) return cached;
    // Both adapters resolve visible assets by ID and enforce access on this read.
    return this.assets.loadOwnedAssetDetailById(userId, normalizedSourceId);
  }

  private async paymentSummaryBasket(
    userId: string,
    item: PaymentHistoryItemDto,
    fallbackLabel: string
  ): Promise<AppDTOs.EventCheckoutBasket> {
    const audit = item.checkoutSessionId
      ? await this.events.loadCheckoutPaymentAudit(userId, item.sourceId, item.checkoutSessionId)
      : null;
    const currency = `${audit?.currency ?? item.currency ?? 'USD'}`.trim() || 'USD';
    const amount = Number(audit?.amount ?? item.amount) || 0;
    const items = audit?.basketItems?.length
      ? audit.basketItems.map(basketItem => ({ ...basketItem }))
      : [{
          id: `payment-history-${item.id}`,
          kind: 'event' as const,
          sourceId: item.sourceId,
          label: fallbackLabel,
          detail: '',
          amount,
          currency,
          quantity: 1,
          status: 'confirmed' as const,
          resultState: item.status === 'failed' ? 'failed' as const : 'succeeded' as const,
          pricingSummaryRows: audit?.pricingSummaryRows?.map(row => ({ ...row })) ?? [],
          checkoutSessionId: item.checkoutSessionId ?? null,
          createdAtIso: item.createdAtIso
        }];
    return {
      userId,
      sourceId: item.sourceId,
      status: 'confirmed',
      items,
      pricingSummaryRows: audit?.pricingSummaryRows?.map(row => ({ ...row })) ?? [],
      lineItems: audit?.lineItems?.map(line => ({ ...line })) ?? [],
      totalAmount: amount,
      currency,
      checkoutSessionId: item.checkoutSessionId ?? null,
      appliedPromoCodes: []
    };
  }

  ngOnDestroy(): void {
    this.unregisterExplanationContext?.();
    this.unregisterExplanationContext = null;
  }
}
