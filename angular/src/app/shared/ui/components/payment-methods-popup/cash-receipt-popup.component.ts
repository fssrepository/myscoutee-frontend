import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { Component, OnInit, OnDestroy, EventEmitter, Input, Output, inject, signal, computed, ChangeDetectionStrategy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivityInvitePopupStore } from '../../context/stores/activity/activity-invite-popup.store';
import { PaymentMethodsService } from '../../../core/base/services/payments/payment-methods.service';
import { WorkspaceDeploymentConfigurationService } from '../../../core/base/services/platform/workspace-deployment-configuration.service';
import {
  PopupComponent,
  type PopupModel,
  FormFlowComponent,
  type FormFlowActionEvent,
  type FormFlowModel
} from '@fssrepository/myscoutee-components';
import type { ActivityMemberDTO } from '../../../core/contracts/common/activity.interface';
import type { CashReceiptRequestDto, PaymentHistoryMutationDto } from '../../../core/contracts/payments/payment-method.interface';

@Component({
  selector: 'app-cash-receipt-popup', standalone: true,
  imports: [FormsModule, PopupComponent, FormFlowComponent],
  styleUrl: './payment-feedback.scss',
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <app-popup [model]="popupModel()" [zIndex]="22600">
      <app-form-flow [model]="formModel()" [ngModel]="form()" (ngModelChange)="form.set($event)" [loading]="loading()"
        [disabled]="busy()" (action)="selectMember($event)"></app-form-flow>
    </app-popup>
  `
})
export class CashReceiptPopupComponent implements OnInit, OnDestroy {
  @Input({ required: true }) userId = '';
  @Input() currency = 'EUR';
  @Output() readonly recorded = new EventEmitter<PaymentHistoryMutationDto>();
  @Output() readonly closed = new EventEmitter<void>();
  private readonly memberPicker = inject(ActivityInvitePopupStore);
  private readonly payments = inject(PaymentMethodsService);
  private readonly deployment = inject(WorkspaceDeploymentConfigurationService);
  private readonly explanationGuide = inject(ExplanationGuideService);
  private unregisterExplanationContext: (() => void) | null = null;
  protected readonly payer = signal<ActivityMemberDTO | null>(null);
  protected readonly loading = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly form = signal<Omit<CashReceiptRequestDto, 'payerUserId'>>({ requestId: crypto.randomUUID(), method:'cash', amount: 0, currency: 'EUR', note: '' });

  ngOnInit(): void {
    this.form.update(form => ({ ...form, currency: this.currency }));
    this.unregisterExplanationContext = this.explanationGuide.registerContext('payment.cash.receipt');
  }

  ngOnDestroy(): void {
    this.unregisterExplanationContext?.();
    this.unregisterExplanationContext = null;
  }

  protected readonly popupModel = computed<PopupModel>(() => {
    const form = this.form();
    return { errorMessage: this.error(), title: 'payment.cash.record', size: 'default', backdropTone: 'dim',
      onClose: () => { if (!this.busy()) this.closed.emit(); },
      headerControls: [{ id: 'cash-save', kind: 'menu', menuKind: 'inline', items: [{
        id: 'cash-save', icon: 'done', palette: this.error() ? 'danger' : 'success',
        ariaLabel: 'payment.cash.save', disabled: this.busy() || this.loading() || !this.payer()?.userId
          || !Number.isFinite(form.amount) || form.amount <= 0 || !/^[A-Z]{3}$/i.test(form.currency.trim()),
        progress: this.busy() ? { state: 'loading', shape: 'circle' } : null
      }] }], onMenuSelect: () => { void this.save(); } };
  });

  protected readonly formModel = computed<FormFlowModel>(() => {
    const selected = this.payer();
    const form = this.form(), method = form.method ?? 'cash';
    return { errorMessage: this.error(), title: 'payment.cash.record', header: false, layout: 'grouped', deferPreparation: false,
      save: null, summary: { enabled: false }, allowMenuOverflow: true, steps: [{ id: 'receipt', title: '', palette: 'green', controls: [
        {id:'method',bind:'method',kind:'menu',label:'payment.manual.method',config:{kind:'select',trigger:{label:`payment.manual.method.${method}`,icon:method==='bank-transfer'?'account_balance':'payments',palette:method==='bank-transfer'?'blue':'green',layout:'pill'},items:['cash','bank-transfer'].map(id=>({id,value:id,label:`payment.manual.method.${id}`,icon:id==='bank-transfer'?'account_balance':'payments',palette:id==='bank-transfer'?'blue':'green',surface:'tinted',kind:'radio',active:id===method,checked:id===method}))}},
        { id: 'payer', kind: 'menu', label: 'payment.cash.from', required: true, config: {
          kind: 'select', trigger: { id: 'select-payer', action: 'custom', label: selected?.name || 'payment.cash.select.member',
            ariaLabel: selected?.name || 'payment.cash.select.member',
            icon: 'person', imageUrl: selected?.avatarUrl, imageFallback: selected?.initials,
            imageShape: 'circle', layout: 'pill', palette: 'blue', trailingIcon: 'chevron_right' }, items: [] } },
        { id: 'amount', bind: 'amount', kind: 'number', label: 'payment.cash.amount', required: true, min: 0.01, max: 1_000_000_000, step: 0.01, layout: 'half' },
        { id: 'currency', bind: 'currency', kind: 'menu', label: 'payment.cash.currency', required: true, layout: 'half',
          config: { kind: 'select', trigger: { label: form.currency, icon: 'payments', palette: 'blue' },
            items: this.deployment.paymentCurrencies().map(currency => ({ id: currency, value: currency, label: currency,
              kind: 'radio', checked: form.currency === currency, palette: 'blue' })) } },
        { id: 'note', bind: 'note', kind: 'textarea', label: 'payment.cash.note', maxLength: 1000, rows: 3 }
      ] }] };
  });

  protected selectMember(event: FormFlowActionEvent): void {
    if (event.control.id !== 'payer' || this.busy()) return;
    this.memberPicker.openActivityInvitePopup({
      ownerId: this.userId, ownerType: 'asset', purpose:'payment', headerTitle: 'payment.cash.select.member', selectionLimit: 1,
      initialSelection: this.payer() ? [this.payer()!] : [],
      parentZIndex: 22600, closeOwnerPopupOnClose: false,
      onApply: selected => {
        const member = selected[0];
        if (member?.userId === this.userId) return;
        this.payer.set(member ?? null);
      }
    });
    void this.memberPicker.ensureAssetMemberPickerPopupLoaded();
  }

  private async save(): Promise<void> {
    const form = this.form();
    const payerUserId = this.payer()?.userId;
    if (this.busy() || this.loading() || !payerUserId) return;
    this.busy.set(true); this.error.set('');
    try {
      const mutation = await this.payments.recordCashReceipt(this.userId, { ...form, payerUserId, currency: form.currency.trim().toUpperCase() });
      this.recorded.emit(mutation);
      this.closed.emit();
    } catch { this.error.set('payment.cash.failed'); }
    finally { this.busy.set(false); }
  }
}
