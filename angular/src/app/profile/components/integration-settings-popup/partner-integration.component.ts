import { ChangeDetectionStrategy, Component, Input, computed, effect, inject, output, signal, untracked, viewChild } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { AppMenuComponent, CopyLinkComponent, I18nPipe, PopupComponent, type AppMenuItem, type AppMenuModel, type PopupModel } from '@fssrepository/myscoutee-components';
import { IntegrationSettingsPopupComponent } from '@fssrepository/myscoutee-base/app/profile/components/integration-settings-popup/integration-settings-popup.component';
import { IntegrationService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/integrations/integration.service';
import { SummaryCurrencyPopupComponent } from '../../../shared/ui/components/summary-currency-popup/summary-currency-popup.component';
import { PaymentMethodsService } from '../../../shared/core/base/services/payments/payment-methods.service';

@Component({
  selector: 'app-partner-integration',
  imports: [IntegrationSettingsPopupComponent, AppMenuComponent, CopyLinkComponent, I18nPipe,
    PopupComponent, DecimalPipe, SummaryCurrencyPopupComponent],
  templateUrl: './partner-integration.component.html',
  styleUrl: './partner-integration.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class PartnerIntegrationComponent {
  @Input() adminMode = false;
  @Input() roleReadOnly = false;
  readonly closed = output<void>();
  private readonly popup = viewChild(IntegrationSettingsPopupComponent);
  private readonly integrationService = inject(IntegrationService);
  protected readonly settings = computed(() => this.popup()?.store.settings());

  private readonly paymentMethods = inject(PaymentMethodsService);
  protected readonly currencyPickerOpen = signal(false);
  private readonly currencyRefresh = effect(() => {
    const revision = this.paymentMethods.summaryCurrencyRevision();
    if (revision > 0 && !this.adminMode) untracked(() => void this.popup()?.store.reload());
  });
  protected readonly revenueOpen = signal(false);
  protected readonly revenue = computed(() => this.settings()?.affiliate?.revenue ?? {
    currencies: {}, purchases: 0, eventBookings: 0, euroSummary: null
  });
  protected readonly revenuePopupModel = computed<PopupModel>(() => {
    const summary = this.revenue().euroSummary;
    return {
      title: 'affiliate.revenue.title', size: 'small', height: 'auto',
      mobilePresentation: 'fullscreen', backdropTone: 'dim', closeAriaLabel: 'close',
      headerControls: summary ? [{ kind: 'menu', id: 'currency', model: { density: 'compact' },
        trigger: { id: 'currency', label: summary.currency, trailingIcon: 'chevron_right', ariaLabel: 'payment.currency.title',
          palette: 'blue', layout: 'pill', action: 'custom' } }] : [],
      onMenuSelect: () => this.currencyPickerOpen.set(true),
      onClose: () => this.revenueOpen.set(false)
    };
  });

  protected readonly affiliateUrl = computed(() =>
    this.integrationService.absoluteBaseUrl(this.settings()?.affiliate?.url ?? ''));
  protected readonly actionMenuModel: AppMenuModel = { actionSizing: 'content' };
  protected get integrationDocumentationUrl() { return this.adminMode
    ? 'https://github.com/fssrepository/myscoutee-client-admin#documentation'
    : 'https://github.com/fssrepository/myscoutee-backend#documentation-pdfs'; }
  protected readonly clientDownloadActions: readonly AppMenuItem[] = [{
    id: 'admin-client-download',
    icon: 'install_desktop',
    label: 'admin.api.client.download',
    ariaLabel: 'admin.api.client.download',
    layout: 'pill',
    palette: 'blue',
    surface: 'tinted',
    href: () => this.integrationDocumentationUrl,
    target: '_blank',
    rel: 'noopener noreferrer'
  }];

  protected readonly heading = computed<Pick<PopupModel, 'title' | 'subtitle' | 'ariaLabel' | 'headerControls' | 'onMenuSelect'>>(() => ({
      title: this.adminMode || this.roleReadOnly ? 'integration.roles.title' : 'affiliate.title',
      subtitle: this.adminMode || this.roleReadOnly ? 'integration.roles.summary' : 'affiliate.subtitle',
      ariaLabel: this.adminMode ? 'admin.api.title' : 'affiliate.open',
      headerControls: this.adminMode || !this.settings() ? [] : [{
        kind: 'menu', id: 'affiliate-revenue', model: { density: 'compact' },
        trigger: { id: 'affiliate-revenue', label: 'affiliate.revenue.button', icon: 'account_balance_wallet', collapsible: true,
          ariaLabel: 'affiliate.revenue.open', palette: 'green', layout: 'pill', action: 'custom' }
      }],
      onMenuSelect: () => { if (!this.adminMode) this.revenueOpen.set(true); }
  }));
}
