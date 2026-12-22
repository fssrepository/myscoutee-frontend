import { PricingBuilder } from '../../../../shared/core/base/builders/payments/pricing.builder';
import { AssetPolicyListComponent } from '../../../../shared/ui/components/asset-policy-list/asset-policy-list.component';
import {
  UiDateUtils,
  DateInputComponent,
  type DateInputModel,
  type DateInputRangeValue,
  type DateInputValue,
  I18nPipe,
  PopupComponent,
  type PopupModel,
  AppMenuComponent,
  type AppMenuItem,
  type AppMenuItemSelectEvent
} from '@fssrepository/myscoutee-components';
import { PaymentRefundPolicyComponent } from '../../../../shared/ui/components/payment-refund-policy/payment-refund-policy.component';
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, ViewEncapsulation, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';

import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';

import type * as ActivityContracts from '../../../../shared/core/contracts/common/activity.interface';
import type * as ContractTypes from '../../../../shared/core/contracts';
import { SubEventResourcePopupStore } from '../../../../shared/ui/context/stores/event/sub-event-resource-popup.store';

type BorrowDialogActionId = 'borrow-back' | 'borrow-cancel' | 'borrow-confirm';

export interface AssetExploreBorrowDialogViewState {
  title: string;
  subtitle: string;
  timeframe: string;
  quantity: number;
  availableQuantity: number;
  dateRange: DateInputRangeValue;
  lineItems: ActivityContracts.EventCheckoutLineItem[];
  totalAmount: number;
  currency: string;
  bookingStartAtIso: string;
  cancellationPolicy: ContractTypes.PricingCancellationPolicy | null;
  policies: ContractTypes.EventPolicyDTO[];
  acceptedPolicyIds: string[];
  payable: boolean;
  paymentStep: boolean;
  submitLabel: string;
  busyLabel: string;
  busy: boolean;
  error: string | null;
}

@Component({
  selector: 'app-event-resource-asset-explore-borrow-dialog',
  standalone: true,
  imports: [AssetPolicyListComponent,
    CommonModule,
    FormsModule,
    DateInputComponent,
    PopupComponent,
    AppMenuComponent,
    I18nPipe,
    PaymentRefundPolicyComponent
  ],
  templateUrl: './event-resource-asset-explore-borrow-dialog.component.html',
  styleUrl: './event-resource-asset-explore-borrow-dialog.component.scss',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class EventResourceAssetExploreBorrowDialogComponent {
  readonly dialog = input<AssetExploreBorrowDialogViewState | null>(null);
  readonly canSubmit = input(false);
  readonly parentZIndex = input(2600);

  private readonly resourcePopupStore = inject(SubEventResourcePopupStore);
  private readonly i18n = inject(I18nService);

  protected readonly borrowDateRangeInputModel = computed<DateInputModel>(() => {
    this.i18n.revision();
    return {
      mode: 'range',
      precision: 'minute',
      range: {
        start: { label: this.i18n.translate('asset.borrow.start') },
        end: { label: this.i18n.translate('asset.borrow.end') }
      }
    };
  });

  protected readonly display = computed(() => {
    const dialog = this.dialog();
    if (!dialog) return null;
    this.i18n.revision();
    return {
      dialog,
      popup: this.borrowPopupModel(dialog),
      actions: this.borrowFooterMenuItems(dialog),
      available: this.availabilityLabel(dialog.availableQuantity),
      amount: PricingBuilder.formatMoney(dialog.totalAmount, dialog.currency),
      lines: dialog.lineItems.map(item => ({
        ...item, amountLabel: item.amount > 0 ? PricingBuilder.formatMoney(item.amount, item.currency) : ''
      }))
    };
  });

  private borrowPopupModel(dialog: AssetExploreBorrowDialogViewState): PopupModel {
    return {
      title: dialog.title,
      subtitle: dialog.subtitle,
      ariaLabel: dialog.title,
      closeAriaLabel: this.i18n.translate('asset.borrow.close.aria'),
      closeOnBackdrop: true,
      size: 'wide',
      height: 'full',
      headerTone: 'accent',
      bodyLayout: 'fill',
      backdropTone: 'dim',
      onClose: event => this.close(event)
    };
  }

  protected readonly zIndex = computed(() => this.parentZIndex() + 100);

  private borrowFooterMenuItems(
    dialog: AssetExploreBorrowDialogViewState
  ): readonly AppMenuItem<BorrowDialogActionId>[] {
    const hasError = !dialog.busy && !!dialog.error;
    const submitLabel = dialog.busy ? dialog.busyLabel : dialog.submitLabel;
    return [
      {
        id: dialog.paymentStep ? 'borrow-back' : 'borrow-cancel',
        label: dialog.paymentStep ? this.i18n.translate('back') : this.i18n.translate('cancel'),
        layout: 'action',
        palette: 'neutral',
        disabled: dialog.busy,
        ariaLabel: dialog.paymentStep ? this.i18n.translate('back') : this.i18n.translate('cancel')
      },
      {
        id: 'borrow-confirm',
        label: submitLabel,
        layout: 'action',
        palette: hasError ? 'danger' : 'blue',
        disabled: !this.canSubmit() || dialog.busy,
        ariaLabel: submitLabel,
        progress: dialog.busy || hasError
          ? {
              state: dialog.busy ? 'loading' : 'error',
              shape: 'button'
            }
          : null
      }
    ];
  }

  protected onBorrowActionMenuSelect(event: AppMenuItemSelectEvent<BorrowDialogActionId>): void {
    if (event.id === 'borrow-back') {
      this.back(event.sourceEvent);
      return;
    }
    if (event.id === 'borrow-cancel') {
      this.close(event.sourceEvent);
      return;
    }
    this.confirm(event.sourceEvent);
  }

  private availabilityLabel(availableQuantity: number): string {
    const count = Math.max(0, Math.trunc(Number(availableQuantity) || 0));
    return this.i18n.translateParams(
      count === 1 ? 'asset.borrow.available.one' : 'asset.borrow.available.many',
      { count }
    );
  }

  protected close(event?: Event): void {
    event?.stopPropagation();
    this.resourcePopupStore.requestBorrowDialogClose(event);
  }

  protected back(event?: Event): void {
    event?.stopPropagation();
    this.resourcePopupStore.requestBorrowDialogBack(event);
  }

  protected confirm(event?: Event): void {
    event?.stopPropagation();
    this.resourcePopupStore.requestBorrowConfirm(event);
  }

  protected changeDateInputRange(value: DateInputValue): void {
    if (!this.isDateInputRangeValue(value)) {
      return;
    }
    this.changeDateRange(
      UiDateUtils.isoLocalDateTimeToDate(value.startAt),
      UiDateUtils.isoLocalDateTimeToDate(value.endAt)
    );
  }

  protected changeDateRange(start: Date | null, end: Date | null): void {
    this.resourcePopupStore.requestBorrowDateRangeChange(start, end);
  }

  protected changeQuantity(value: number | string): void {
    this.resourcePopupStore.requestBorrowQuantityChange(value);
  }

  protected blurQuantity(value: number | string): void {
    this.resourcePopupStore.requestBorrowQuantityBlur(value);
  }

  private isDateInputRangeValue(value: DateInputValue): value is DateInputRangeValue {
    return !!value
      && typeof value === 'object'
      && 'startAt' in value
      && 'endAt' in value;
  }

  protected togglePolicy(policyId: string): void {
    this.resourcePopupStore.requestBorrowPolicyToggle(policyId);
  }
}
