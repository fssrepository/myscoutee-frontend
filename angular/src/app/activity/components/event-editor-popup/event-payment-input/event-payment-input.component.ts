import { PricingBuilder } from '../../../../shared/core/base/builders/payments/pricing.builder';
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, EventEmitter, Input, Output, computed, input, inject } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { WorkspaceDeploymentConfigurationService } from '../../../../shared/core/base/services/platform/workspace-deployment-configuration.service';
import type { SavedPaymentMethodDto } from '../../../../shared/core/contracts/payments/payment-method.interface';
import { PaymentCardComponent, type PaymentCardData, I18nPipe } from '@fssrepository/myscoutee-components';
import type {
  EventEditorCheckoutSurfaceTone,
  EventPaymentStatusTone
} from '../../../../shared/ui/context/stores/event/event-editor-popup.store';
import { PaymentMethodsPopupStore } from '../../../../shared/ui/context/stores/payment/payment-methods-popup.store';

export interface EventPaymentInputConfig {
  title?: string;
  subtitle?: string;
  paymentIntegrationEnabled?: boolean;
}

@Component({
  selector: 'app-event-payment-input',
  standalone: true,
  imports: [
    CommonModule,
    MatIconModule,
    PaymentCardComponent,
    I18nPipe
  ],
  templateUrl: './event-payment-input.component.html',
  styleUrl: './event-payment-input.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class EventPaymentInputComponent {
  private readonly paymentMethodsPopupStore = inject(PaymentMethodsPopupStore);
  private readonly destroyRef = inject(DestroyRef);
  private readonly deploymentConfiguration = inject(WorkspaceDeploymentConfigurationService);

  readonly config = input<EventPaymentInputConfig>({});
  readonly totalAmount = input(0);
  readonly currency = input('USD');
  @Input() tone: EventEditorCheckoutSurfaceTone = 'payment';
  readonly provider = input('');
  readonly providerLabel = input('');
  readonly statusLabel = input('');
  readonly statusTone = input<EventPaymentStatusTone>('neutral');
  readonly note = input('');
  readonly paymentMethod = input<SavedPaymentMethodDto | null>(null);
  @Input() paymentMethodSelectionDisabled = false;
  readonly paymentMethodReadOnly = input(false);
  @Output() readonly paymentMethodChange = new EventEmitter<SavedPaymentMethodDto>();

  protected readonly amount = computed(() => PricingBuilder.formatMoney(this.totalAmount(), this.currency()));

  protected readonly paymentCard = computed<PaymentCardData | null>(() => {
    const method = this.paymentMethod();
    return method ? {
      id: method.id,
      provider: method.provider,
      brand: method.brand,
      last4: method.last4,
      expiryMonth: method.expiryMonth,
      expiryYear: method.expiryYear,
      cardholderName: method.cardholderName,
      artworkUrl: method.artworkUrl,
      selected: false,
      disabled: this.paymentMethodReadOnly(),
      updateNeeded: this.paymentMethodUpdateNeeded(method)
    } : null;
  });

  protected openPaymentMethodPicker(event: Event): void {
    event.preventDefault();
    event.stopPropagation();
    if (this.paymentMethodReadOnly() || this.paymentMethodSelectionDisabled) return;
    void this.paymentMethodsPopupStore.openPicker({
      selectedPaymentMethodId: this.paymentMethod()?.id ?? null,
      onSelect: paymentMethod => {
        if (this.destroyRef.destroyed || this.paymentMethodReadOnly() || this.paymentMethodSelectionDisabled) return;
        this.paymentMethodChange.emit(paymentMethod);
      }
    });
  }

  protected readonly presentation = computed(() => {
    const config = this.config();
    const provider = this.paymentProvider();
    const label = this.providerLabel().trim();
    const cashOnly = !provider && !label;
    const status = this.statusLabel().trim() || (cashOnly
      ? 'event.editor.payment.cash.status'
      : config.paymentIntegrationEnabled
        ? 'event.editor.payment.ready.redirect'
        : 'event.editor.payment.review.before.confirm');
    const note = this.note().trim() || (cashOnly
      ? ''
      : config.paymentIntegrationEnabled
        ? 'event.editor.payment.gateway.note'
        : 'event.editor.payment.demo.note');
    return {
      title: config.title ?? 'event.editor.payment.title',
      subtitle: config.subtitle ?? 'event.editor.payment.subtitle',
      providerLabel: provider ? provider.charAt(0).toUpperCase() + provider.slice(1) : label || 'event.editor.payment.cash.only',
      providerLogo: provider ? `assets/payment-providers/${provider}.svg` : null,
      providerIcon: label ? 'verified' : 'payments',
      status: this.statusTone() === 'success' ? status : note || status,
      showMethod: !!this.paymentMethod() || !cashOnly
    };
  });

  private readonly paymentProvider = computed<'stripe' | 'barion' | null>(() => {
    const explicitProvider = this.provider().trim().toLowerCase();
    if (explicitProvider === 'stripe' || explicitProvider === 'barion') {
      return explicitProvider;
    }
    if (this.providerLabel().trim()) {
      return null;
    }
    const provider = `${this.deploymentConfiguration.paymentProviderId() ?? ''}`
      .trim()
      .toLowerCase();
    return provider === 'stripe' || provider === 'barion' ? provider : null;
  });

  private paymentMethodUpdateNeeded(method: SavedPaymentMethodDto): boolean {
    if (this.paymentMethodReadOnly()) {
      return false;
    }
    const tokenProvider = `${method.provider ?? ''}`.trim().toLowerCase();
    const currentProvider = this.paymentProvider();
    return Boolean(tokenProvider && tokenProvider !== (currentProvider ?? 'cash-only'));
  }
}
