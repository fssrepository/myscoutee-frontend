import { PricingBuilder } from '../../../../shared/core/base/builders/payments/pricing.builder';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import { I18nPipe } from '@fssrepository/myscoutee-components';
import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  input,
  computed,
  OnChanges,
  SimpleChanges,
  ViewEncapsulation,
  inject
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';

import { APP_STATIC_DATA } from '../../../../shared/core/common/app-static-data';
import { AssetCardBuilder } from '../../../../shared/core/base/builders';
import { AssetDefaultsBuilder } from '../../../../shared/core/base/builders/assets/asset-defaults.builder';
import * as AppConstants from '../../../../shared/core/common/workspace-constants';
import type * as ContractTypes from '../../../../shared/core/contracts';
import {
  SubEventResourcePopupStore,
  type ResourceAssetViewState
} from '../../../../shared/ui/context/stores/event/sub-event-resource-popup.store';
import { PopupComponent, type PopupAction, type PopupActionEvent, type PopupModel } from '@fssrepository/myscoutee-components';

export type EventResourceAssetViewModel = ResourceAssetViewState;

@Component({
  selector: 'app-event-resource-asset-view',
  standalone: true,
  imports: [CommonModule, FormsModule, MatIconModule, PopupComponent, I18nPipe],
  templateUrl: './event-resource-asset-view.component.html',
  styleUrl: './event-resource-asset-view.component.scss',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class EventResourceAssetViewComponent implements OnChanges {
  private readonly i18n = inject(I18nService);

  readonly view = input<EventResourceAssetViewModel | null>(null);
  readonly parentZIndex = input(2600);

  private readonly resourcePopupStore = inject(SubEventResourcePopupStore);

  protected readonly assetTypeTransport = AppConstants.ASSET_TYPE_TRANSPORT;
  protected showPoliciesPopup = false;

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['view']) {
      this.showPoliciesPopup = false;
    }
  }

  protected close(event?: Event): void {
    event?.stopPropagation();
    this.resourcePopupStore.requestResourceAssetViewClose(event);
  }

  protected requestMembers(view: EventResourceAssetViewModel, event: Event): void {
    event.stopPropagation();
    this.resourcePopupStore.requestResourceAssetViewMembers(view, event);
  }

  protected canRequestMembers(): boolean {
    return this.resourcePopupStore.assetViewOutletContext() === 'resourcePopup';
  }

  protected openPoliciesPopup(event: Event): void {
    event.stopPropagation();
    this.showPoliciesPopup = true;
  }

  protected closePoliciesPopup(event?: Event): void {
    event?.stopPropagation();
    this.showPoliciesPopup = false;
  }

  private assetViewPopupModel(view: EventResourceAssetViewModel): PopupModel {
    const title = this.i18n.translate(view.mode === 'edit' ? 'edit.asset' : 'view.asset');
    return {
      title,
      subtitle: view.card.title,
      ariaLabel: title,
      closeAriaLabel: 'asset.view.close.aria',
      closeOnBackdrop: true,
      size: 'wide',
      height: 'full',
      headerTone: 'accent',
      bodyLayout: 'fill',
      backdropTone: 'dim',
      headerActions: this.assetViewHeaderActions(view),
      onClose: event => this.close(event),
      onAction: event => this.onAssetViewPopupAction(view, event)
    };
  }

  protected readonly zIndex = computed(() => this.parentZIndex() + 100);

  private assetViewHeaderActions(view: EventResourceAssetViewModel): readonly PopupAction[] {
    if (!this.canRequestMembers()) {
      return [];
    }
    const pending = Math.max(0, Math.trunc(Number(view.card.pending) || 0));
    return [{
      id: 'members',
      icon: 'groups',
      label: pending > 0 ? `Members ${pending}` : 'members',
      ariaLabel: 'open.asset.members',
      palette: 'blue'
    }];
  }

  private onAssetViewPopupAction(
    view: EventResourceAssetViewModel,
    event: PopupActionEvent
  ): void {
    if (event.action.id === 'members') {
      this.requestMembers(view, event.sourceEvent);
    }
  }

  protected readonly display = computed(() => {
    const view = this.view();
    if (!view) return null;
    this.i18n.revision();
    const { card, source } = view;
    const type = card.type;
    const stops = type === this.assetTypeTransport ? card.routes.map(stop => stop.trim()).filter(Boolean) : [];
    const policies = (AssetCardBuilder.assetPoliciesEnabled(source) ? source?.policies ?? [] : []).map(policy => ({
      id: policy.id, title: policy.title, preview: this.policyPreview(policy),
      required: policy.required !== false,
      label: policy.required === false ? 'event.editor.policy.optional' : 'event.editor.policy.required'
    }));
    const required = policies.filter(policy => policy.required).length;
    const pricing = source?.pricing;
    return {
      view, popup: this.assetViewPopupModel(view),
      resourceTypeClass: AssetDefaultsBuilder.assetTypeClass(type === 'Members' ? AppConstants.ASSET_TYPE_TRANSPORT : type),
      resourceTypeIcon: type === 'Members' ? 'groups' : AssetDefaultsBuilder.assetTypeIcon(type),
      resourceTypeLabel: APP_STATIC_DATA.subEventResourceFilterLabels[type],
      categoryLabel: AssetDefaultsBuilder.assetCategoryLabel(source?.category),
      categoryClass: AssetDefaultsBuilder.assetCategoryClass(source?.category),
      categoryIcon: AssetDefaultsBuilder.assetCategoryIcon(source?.category),
      totalCapacity: Math.max(1, Number(source?.capacityTotal ?? card.capacityTotal) || 1),
      quantity: Math.max(1, Number(source?.quantity ?? 1) || 1),
      sourceLink: `${source?.sourceLink ?? card.sourceLink ?? ''}`.trim(),
      imageUrl: `${source?.imageUrl ?? card.imageUrl ?? ''}`.trim(),
      policies, required, optional: policies.length - required,
      hasRoute: stops.length > 0,
      routeSummaryTitle: `${stops.length} ${stops.length === 1 ? 'stop' : 'stops'}`,
      routeSummaryMeta: stops.length > 1 ? `${stops[0]} · ${stops[stops.length - 1]}` : stops[0],
      pricingEnabled: Boolean(pricing?.enabled),
      pricingBaseLabel: pricing?.enabled ? PricingBuilder.formatMoney(Number(pricing.basePrice) || 0, pricing.currency || 'USD') : '',
      pricingModeLabel: pricing?.enabled ? this.pricingModeLabel(view) : '',
      pricingChargeLabel: pricing?.enabled ? this.pricingChargeLabel(view) : '',
      pricingWhyLabel: this.pricingWhyLabel(view)
    };
  });

  private policyPreview(policy: ContractTypes.EventPolicyDTO): string {
    const description = policy.description.trim();
    if (description.length > 0) {
      return description;
    }
    return policy.required === false
      ? 'Borrowers can review this policy before sending the request.'
      : 'Borrowers must approve this lending policy before sending the request.';
  }

  private pricingModeLabel(view: EventResourceAssetViewModel): string {
    const mode = view.source?.pricing?.mode ?? 'fixed';
    return mode
      .split('-')
      .map(part => part.length > 0 ? `${part[0].toUpperCase()}${part.slice(1)}` : part)
      .join(' ');
  }

  private pricingChargeLabel(view: EventResourceAssetViewModel): string {
    switch (view.source?.pricing?.chargeType) {
      case 'per_attendee':
        return 'per attendee';
      case 'per_slot':
        return 'per slot';
      case 'per_booking':
      default:
        return 'per booking';
    }
  }

  private pricingWhyLabel(view: EventResourceAssetViewModel): string {
    const pricing = view.source?.pricing;
    if (!pricing?.enabled) {
      return 'Pricing is currently disabled for this asset.';
    }
    if (pricing.mode === 'fixed') {
      return 'Pricing Mode is set to Fixed, so demand and time rules are not changing the amount yet.';
    }
    const activeRules = [
      pricing.demandRulesEnabled ? 'demand rules' : '',
      pricing.timeRulesEnabled ? 'time rules' : ''
    ].filter(Boolean);
    return activeRules.length > 0
      ? `This preview uses the base price and can be adjusted by ${activeRules.join(' and ')}.`
      : 'This preview is currently showing the base price.';
  }
}
