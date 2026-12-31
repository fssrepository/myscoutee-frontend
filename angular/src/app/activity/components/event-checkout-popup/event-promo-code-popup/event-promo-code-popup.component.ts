import { CommonModule } from '@angular/common';
import {
  input,
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  HostListener,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  SimpleChanges,
  Type,
  computed,
  effect,
  inject,
  untracked
} from '@angular/core';
import { MatIconModule } from '@angular/material/icon';

import type * as ContractTypes from '../../../../shared/core/contracts';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import { EVENT_CHECKOUT_PROMO_CODE_INVALID_MESSAGE_KEY } from '../../../../shared/core/contracts';
import {
  I18nPipe,
  IndicatorComponent,
  PopupComponent,
  SingleRowComponent,
  AppMenuDispatcher,
  AppMenuOutletComponent,
  type AppMenuItemSelectEvent,
  type PopupControl,
  type PopupMenuSelectEvent,
  type PopupModel,
  type SingleRowData
} from '@fssrepository/myscoutee-components';
import { EventPromoCodePopupStore } from './event-promo-code-popup.store';

type PromoCodePopupMenuContext = {
  menu: 'promo-code-setup';
  action: 'add';
};

interface PromoCodeValidationError {
  key: string;
  message: string;
}

@Component({
  selector: 'app-event-promo-code-popup',
  standalone: true,
  providers: [AppMenuDispatcher],
  imports: [
    AppMenuOutletComponent,
    CommonModule,
    MatIconModule,
    I18nPipe,
    IndicatorComponent,
    PopupComponent,
    SingleRowComponent
  ],
  templateUrl: './event-promo-code-popup.component.html',
  styleUrl: './event-promo-code-popup.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class EventPromoCodePopupComponent implements OnChanges, OnDestroy {
  private static ownerSequence = 0;

  @Input() open = false;
  readonly availablePromoCodes = input.required<ReadonlyMap<string, ContractTypes.PricingPromoCode>>();
  readonly appliedPromoCodes = input<readonly string[]>([]);
  @Input() validatePromoCode: ((code: string) => Promise<ContractTypes.EventCheckoutPromoCodeValidationResult | null>) | null = null;

  @Output() readonly closeSelect = new EventEmitter<void>();
  @Output() readonly addSelect = new EventEmitter<ContractTypes.EventCheckoutPromoCodeValidationResult>();
  @Output() readonly removeSelect = new EventEmitter<string>();

  protected readonly rowMenus = inject(AppMenuDispatcher);
  private readonly i18n = inject(I18nService);
  private readonly popupStore = inject(EventPromoCodePopupStore);
  private readonly ownerId = `event-promo-code-popup-${++EventPromoCodePopupComponent.ownerSequence}`;
  private static readonly numberFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
  private addPopupVerificationSequence = 0;

  protected readonly addPopupOutletInputs = computed(() => {
    const popup = this.popupStore.addPopup();
    return {
      popup: popup?.ownerId === this.ownerId ? popup : null
    };
  });

  constructor() {
    effect(() => {
      const request = this.popupStore.addPopupActionRequest();
      if (request?.ownerId !== this.ownerId) return;
      untracked(() => {
        const popup = this.addPopupOutletInputs().popup;
        if (!popup || popup.busy) return;
        if (request.kind === 'close') this.closeAddPopup(request.event);
        else void this.verifyAddPopupCode(request.code);
      });
    });
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['open'] && !this.open) {
      this.closeAddPopup(undefined, true);
    } else if (changes['appliedPromoCodes']) {
      const popup = this.addPopupOutletInputs().popup;
      if (popup) this.popupStore.updateAddPopup({ ...popup, appliedPromoCodes: this.appliedPromoCodes() });
    }
  }

  ngOnDestroy(): void {
    this.closeAddPopup(undefined, true);
  }

  @HostListener('document:keydown.escape', ['$event'])
  protected handleEscape(event: Event): void {
    if (!this.open || this.addPopupOutletInputs().popup?.busy) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (this.addPopupOutletInputs().popup) {
      this.closeAddPopup(event);
      return;
    }
    this.close(event);
  }

  protected readonly popupModel: PopupModel<PromoCodePopupMenuContext> = {
      title: 'event.checkout.promo.setup.title',
      subtitle: 'event.checkout.promo.setup.subtitle',
      ariaLabel: 'event.checkout.promo.setup.aria',
      closeAriaLabel: 'event.checkout.promo.setup.close.aria',
      closeOnBackdrop: true,
      size: 'wide',
      height: 'full',
      headerTone: 'accent',
      bodyLayout: 'fill',
      backdropTone: 'dim',
      headerControls: this.headerControls(),
      onClose: event => this.close(event),
      onMenuSelect: event => this.onPopupMenuSelect(event)
    };

  protected readonly popupZIndex: number = 12800;

  protected readonly addPopupLoadingModel: PopupModel<unknown> = {
    title: 'event.checkout.promo.add.title',
    subtitle: 'event.checkout.promo.add.subtitle',
    ariaLabel: 'event.checkout.promo.add.aria',
    closeAriaLabel: 'event.checkout.promo.add.close.aria',
    size: 'default',
    height: 'auto',
    headerTone: 'accent',
    backdropTone: 'dim',
    onClose: event => this.closeAddPopup(event)
  };

  protected readonly addPopupZIndex: number = 12900;

  protected readonly addPopupLoading = computed<boolean>(() => {
    return !!this.addPopupOutletInputs().popup
      && this.popupStore.addPopupLoading()
      && !this.popupStore.addPopupComponent();
  });

  protected readonly addPopupComponent = computed<Type<unknown> | null>(() => {
    return this.addPopupOutletInputs().popup
      ? this.popupStore.addPopupComponent()
      : null;
  });

  protected readonly promoCodeRows = computed<SingleRowData<ContractTypes.PricingPromoCode | null>[]>(() => {
    this.i18n.revision();
    const definitions = this.availablePromoCodes();
    const detail = this.i18n.translate('event.checkout.promo.applied.description');
    return this.appliedPromoCodes().map(code => {
      const definition = definitions.get(code) ?? null;
      return {
        id: code,
        title: code,
        detail,
        icon: 'redeem',
        avatarShape: 'circle',
        surfaceTone: 'success',
        badges: [{
          label: definition
            ? this.promoEffectLabel(definition.action)
            : this.i18n.translate('event.checkout.promo.applied'),
          tone: 'success',
          position: 'top-right'
        }],
        menuActions: ['delete'],
        eagerDetail: definition
      };
    });
  });

  protected onPromoCodeMenuSelect(event: AppMenuItemSelectEvent): void {
    if (event.id !== 'delete') return;
    const row = (event.context as { card: SingleRowData } | undefined)?.card;
    if (!row) return;
    const code = this.normalizeCode(row.id);
    if (code) this.removeSelect.emit(code);
  }

  private headerControls(): readonly PopupControl<PromoCodePopupMenuContext>[] {
    return [{
      kind: 'menu',
      id: 'promo-code-setup-actions',
      menuKind: 'inline',
      closeOnSelect: false,
      items: [{
        id: 'promo-code-add',
        icon: 'add',
        kind: 'action',
        palette: 'blue',
        disabled: false,
        closeOnSelect: false,
        ariaLabel: 'event.checkout.promo.add.aria',
        context: {
          menu: 'promo-code-setup',
          action: 'add'
        }
      }],
      panelAlign: 'end',
    }];
  }

  private onPopupMenuSelect(event: PopupMenuSelectEvent<PromoCodePopupMenuContext>): void {
    const context = event.itemSelect.context;
    if (context?.menu !== 'promo-code-setup' || context.action !== 'add') {
      return;
    }
    event.itemSelect.sourceEvent.preventDefault();
    event.itemSelect.sourceEvent.stopPropagation();
    this.openAddPopup();
  }

  private openAddPopup(): void {
    if (!this.open || this.addPopupOutletInputs().popup) {
      return;
    }
    this.addPopupVerificationSequence++;
    this.popupStore.openAddPopup({
      ownerId: this.ownerId,
      title: 'event.checkout.promo.add.title',
      subtitle: 'event.checkout.promo.add.subtitle',
      zIndex: this.addPopupZIndex,
      appliedPromoCodes: this.appliedPromoCodes(),
      busy: false,
      validationErrorKey: '',
      validationError: ''
    });
    void this.popupStore.ensureAddPopupLoaded();
  }

  private closeAddPopup(event?: Event, force = false): void {
    event?.preventDefault();
    event?.stopPropagation();
    if (!force && this.addPopupOutletInputs().popup?.busy) return;
    this.addPopupVerificationSequence++;
    this.popupStore.closeAddPopup(this.ownerId);
  }

  private close(event?: Event): void {
    if (this.addPopupOutletInputs().popup?.busy) return;
    this.closeAddPopup(event);
    this.closeSelect.emit();
  }

  private async verifyAddPopupCode(code: string): Promise<void> {
    const popup = this.addPopupOutletInputs().popup!;
    const input = this.normalizeCode(code);
    if (!input || !this.validatePromoCode) {
      this.popupStore.updateAddPopup({ ...popup, validationErrorKey: 'event.checkout.promo.verify.failed', validationError: '' });
      return;
    }
    const sequence = ++this.addPopupVerificationSequence;
    this.popupStore.updateAddPopup({ ...popup, busy: true, validationErrorKey: '', validationError: '' });

    let result: ContractTypes.EventCheckoutPromoCodeValidationResult | null = null;
    let failure: PromoCodeValidationError | undefined;
    try {
      result = await this.validatePromoCode(input);
    } catch (error) {
      failure = this.validationFailure(error);
    }

    const current = this.addPopupOutletInputs().popup;
    if (sequence !== this.addPopupVerificationSequence || !current) return;
    const canonicalCode = this.normalizeCode(result?.code);
    if (!result?.valid || !canonicalCode || !result.promoCode?.action) {
      const error = failure ?? this.normalizedValidationError(result?.messageKey, result?.message);
      this.popupStore.updateAddPopup({
        ...current, busy: false, validationError: error.message,
        validationErrorKey: failure ? error.key : error.key || EVENT_CHECKOUT_PROMO_CODE_INVALID_MESSAGE_KEY
      });
      return;
    }

    this.closeAddPopup(undefined, true);
    this.addSelect.emit({ ...result, code: canonicalCode });
  }

  private validationFailure(error: unknown): PromoCodeValidationError {
    if (error && typeof error === 'object') {
      const record = error as Record<string, unknown>;
      const nested = record['error'];
      if (nested && typeof nested === 'object') {
        const nestedRecord = nested as Record<string, unknown>;
        const validationError = this.normalizedValidationError(
          nestedRecord['messageKey'],
          nestedRecord['message']
        );
        if (validationError.key || validationError.message) {
          return validationError;
        }
      }
      const validationError = this.normalizedValidationError(record['messageKey'], record['message']);
      if (validationError.key || validationError.message) {
        return validationError;
      }
    }
    return { key: 'event.checkout.promo.verify.failed', message: '' };
  }

  private normalizedValidationError(messageKey: unknown, message: unknown): PromoCodeValidationError {
    const normalizedMessageKey = `${messageKey ?? ''}`.trim();
    const normalizedMessage = `${message ?? ''}`.trim();
    return {
      key: normalizedMessageKey || (normalizedMessage === 'A promo code is invalid or no longer active.'
        ? EVENT_CHECKOUT_PROMO_CODE_INVALID_MESSAGE_KEY
        : ''),
      message: normalizedMessage
    };
  }

  private promoEffectLabel(action: ContractTypes.PricingAction): string {
    const value = Math.max(0, Number(action?.value) || 0);
    const formattedValue = EventPromoCodePopupComponent.numberFormat.format(value);
    switch (action?.kind) {
      case 'decrease_percent':
        return `-${formattedValue}%`;
      case 'increase_percent':
        return `+${formattedValue}%`;
      case 'decrease_amount':
        return `-${formattedValue}`;
      case 'increase_amount':
        return `+${formattedValue}`;
      default:
        return `= ${formattedValue}`;
    }
  }

  private normalizeCode(value: string | null | undefined): string {
    return `${value ?? ''}`.trim().toUpperCase();
  }
}
