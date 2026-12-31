import { input, computed, ChangeDetectionStrategy, Component, EventEmitter, OnInit, Output, inject, signal } from '@angular/core';
import { PaymentMethodsService } from '../../../core/base/services/payments/payment-methods.service';
import { PaymentEuroSummaryDto } from '../../../core/contracts/payments/payment-method.interface';
import { WorkspaceUserProfileStore } from '../../context/stores/profile/workspace-user-profile.store';
import { PopupComponent, PopupModel, AppMenuComponent, AppMenuItem, AppMenuTrigger } from '@fssrepository/myscoutee-components';

@Component({
  selector: 'app-summary-currency-popup', standalone: true,
  imports: [PopupComponent, AppMenuComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<app-popup [model]="model()" [zIndex]="24000">
    <div class="currency-picker">
      <app-menu data-guide-control="summary-currency" kind="select" layout="row" panelMode="auto" [trigger]="trigger()" [items]="items()" [closeOnSelect]="true"
        (itemSelect)="draft.set($event.item.id)"></app-menu>
    </div>
  </app-popup>`,
  styles: [`.currency-picker { padding: 1rem; min-width: 0; }`]
})
export class SummaryCurrencyPopupComponent implements OnInit {
  readonly summary = input.required<PaymentEuroSummaryDto>();
  @Output() closed = new EventEmitter<void>();
  private readonly payments = inject(PaymentMethodsService);
  private readonly profile = inject(WorkspaceUserProfileStore);
  private readonly ownerId = this.profile.activeUserId();
  private readonly isCurrentUser = () => this.ownerId === this.profile.activeUserId();
  protected readonly draft = signal('EUR');
  protected readonly saving = signal(false);
  protected readonly error = signal(false);
  ngOnInit(): void { this.draft.set(this.summary().currency ?? 'EUR'); }
  protected readonly trigger = computed<AppMenuTrigger>(() => ({ label: this.draft(), icon: 'payments', palette: 'blue' }));
  protected readonly items = computed<AppMenuItem[]>(() => {
    return (this.summary().currencies ?? ['EUR']).map(currency => ({ id: currency, label: currency,
      kind: 'radio', checked: this.draft() === currency, palette: 'blue', disabled: this.saving() }));
  });
  protected readonly model = computed<PopupModel>(() => {
    return { errorMessage: this.error() ? 'payment.currency.save.error' : null, title: 'payment.currency.title', size: 'small', height: 'auto', mobilePresentation: 'compact', bodyLayout: 'overflow', backdropTone: 'dim',
      headerControls: [{ kind: 'menu', id: 'save', guideFieldId: 'summary-currency-save', menuKind: 'inline', items: [{ id: 'save', icon: 'check',
        palette: 'green', ariaLabel: 'save', disabled: this.saving() }] }],
      onClose: () => { if (!this.saving()) this.closed.emit(); }, onMenuSelect: () => void this.save() };
  });
  private async save(): Promise<void> {
    if (this.saving() || !this.isCurrentUser()) return;
    this.saving.set(true); this.error.set(false);
    try {
      await this.payments.selectSummaryCurrency(this.ownerId, this.draft(), this.isCurrentUser);
      if (this.isCurrentUser()) this.closed.emit();
    } catch { if (this.isCurrentUser()) this.error.set(true); }
    finally { this.saving.set(false); }
  }
}
