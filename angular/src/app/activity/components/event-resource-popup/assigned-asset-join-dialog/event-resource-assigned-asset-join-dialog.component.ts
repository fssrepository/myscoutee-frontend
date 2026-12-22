import { PricingBuilder } from '../../../../shared/core/base/builders/payments/pricing.builder';
import { AssetPolicyListComponent } from '../../../../shared/ui/components/asset-policy-list/asset-policy-list.component';
import { I18nPipe } from '@fssrepository/myscoutee-components';
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, ViewEncapsulation, inject } from '@angular/core';

import type * as ActivityContracts from '../../../../shared/core/contracts/common/activity.interface';
import type * as ContractTypes from '../../../../shared/core/contracts';
import { SubEventResourcePopupStore } from '../../../../shared/ui/context/stores/event/sub-event-resource-popup.store';
import {
  AppMenuComponent,
  type AppMenuItem,
  type AppMenuItemSelectEvent,
  PopupComponent,
  type PopupModel
} from '@fssrepository/myscoutee-components';

type AssignedAssetJoinActionId = 'join-cancel' | 'join-confirm';

export interface AssignedAssetJoinDialogViewState {
  title: string;
  subtitle: string;
  timeframe: string;
  pathLabel: string;
  memberSummary: string;
  lineItems: ActivityContracts.EventCheckoutLineItem[];
  totalAmount: number;
  shareAmount: number;
  shareMemberCount: number;
  currency: string;
  shareLabel: string;
  shareHint: string;
  policies: ContractTypes.EventPolicyDTO[];
  acceptedPolicyIds: string[];
  submitLabel: string;
  busyLabel: string;
  busy: boolean;
  error: string | null;
}

@Component({
  selector: 'app-event-resource-assigned-asset-join-dialog',
  standalone: true,
  imports: [AssetPolicyListComponent, CommonModule, PopupComponent, AppMenuComponent, I18nPipe],
  templateUrl: './event-resource-assigned-asset-join-dialog.component.html',
  styleUrl: './event-resource-assigned-asset-join-dialog.component.scss',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class EventResourceAssignedAssetJoinDialogComponent {
  readonly dialog = input<AssignedAssetJoinDialogViewState | null>(null);
  readonly parentZIndex = input(2600);

  private readonly resourcePopupStore = inject(SubEventResourcePopupStore);

  protected readonly display = computed(() => {
    const dialog = this.dialog();
    if (!dialog) return null;
    return {
      dialog,
      popup: this.joinPopupModel(dialog),
      actions: this.joinFooterMenuItems(dialog),
      total: PricingBuilder.formatMoney(dialog.totalAmount, dialog.currency),
      amount: PricingBuilder.formatMoney(dialog.shareAmount, dialog.currency),
      lines: dialog.lineItems.map(item => ({
        ...item, amountLabel: item.amount > 0 ? PricingBuilder.formatMoney(item.amount, item.currency) : ''
      }))
    };
  });

  private joinPopupModel(dialog: AssignedAssetJoinDialogViewState): PopupModel {
    return {
      title: dialog.title,
      subtitle: dialog.subtitle,
      ariaLabel: dialog.title,
      closeAriaLabel: 'asset.join.close.aria',
      closeOnBackdrop: !dialog.busy,
      size: 'wide',
      height: 'full',
      headerTone: 'accent',
      bodyLayout: 'fill',
      backdropTone: 'dim',
      onClose: event => this.close(event)
    };
  }

  protected readonly zIndex = computed(() => this.parentZIndex() + 100);

  private joinFooterMenuItems(
    dialog: AssignedAssetJoinDialogViewState
  ): readonly AppMenuItem<AssignedAssetJoinActionId>[] {
    const hasError = !dialog.busy && !!dialog.error;
    const submitLabel = dialog.busy ? dialog.busyLabel : dialog.submitLabel;
    return [
      {
        id: 'join-cancel',
        label: 'cancel',
        layout: 'action',
        palette: 'neutral',
        disabled: dialog.busy,
        ariaLabel: 'cancel'
      },
      {
        id: 'join-confirm',
        label: submitLabel,
        layout: 'action',
        palette: hasError ? 'danger' : 'blue',
        disabled: !this.canSubmit(dialog),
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

  protected onJoinActionMenuSelect(event: AppMenuItemSelectEvent<AssignedAssetJoinActionId>): void {
    if (event.id === 'join-cancel') {
      this.close(event.sourceEvent);
      return;
    }
    this.confirm(event.sourceEvent);
  }

  protected canSubmit(dialog: AssignedAssetJoinDialogViewState): boolean {
    if (dialog.busy) {
      return false;
    }
    const acceptedPolicyIds = new Set(dialog.acceptedPolicyIds.map(item => item.trim()).filter(Boolean));
    return !dialog.policies.some(policy => policy.required !== false && !acceptedPolicyIds.has(policy.id));
  }

  protected close(event?: Event): void {
    event?.stopPropagation();
    this.resourcePopupStore.requestAssignedAssetJoinClose(event);
  }

  protected confirm(event?: Event): void {
    event?.stopPropagation();
    this.resourcePopupStore.requestAssignedAssetJoinConfirm(event);
  }

  protected togglePolicy(policyId: string): void {
    this.resourcePopupStore.requestAssignedAssetJoinPolicyToggle(policyId);
  }
}
