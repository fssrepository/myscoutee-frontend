import { inject, Injectable, signal } from '@angular/core';
import { GROUP_TYPES } from '../../../contracts/groups/group-type';
import { GroupWorkspaceContextService } from '../groups/group-workspace-context.service';
import { DeploymentConfigurationService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/deployment-configuration.service';
import type { PaymentDeploymentConfigurationDto } from '../../../contracts/platform/payment-deployment-configuration.interface';

@Injectable({ providedIn: 'root' })
export class WorkspaceDeploymentConfigurationService extends DeploymentConfigurationService {
  private readonly workspace = inject(GroupWorkspaceContextService);
  private readonly paymentProviderIdRef = signal<string | null>(null);
  private readonly paymentCardsAvailableRef = signal(false);
  private readonly paymentCurrenciesRef = signal<readonly string[]>(['EUR']);

  readonly paymentProviderId = this.paymentProviderIdRef.asReadonly();
  readonly paymentCardsAvailable = this.paymentCardsAvailableRef.asReadonly();
  readonly paymentCurrencies = this.paymentCurrenciesRef.asReadonly();
  applyPaymentCurrencies(value: readonly string[] | undefined): void {
    if (value?.length) this.paymentCurrenciesRef.set(value);
  }
  applyPaymentCardsAvailable(value: boolean | undefined): void {
    this.paymentCardsAvailableRef.set(value === true);
  }

  applyPaymentProviderId(value: string | null | undefined): string | null {
    const paymentProviderId = `${value ?? ''}`.trim().toLowerCase() || null;
    this.paymentProviderIdRef.set(paymentProviderId);
    return paymentProviderId;
  }

  applyPaymentProviderChangeResponse(value: unknown): boolean {
    if (!value || typeof value !== 'object') {
      return false;
    }
    const response = value as Record<string, unknown>;
    if (response['code'] !== 'PAYMENT_PROVIDER_CHANGED'
      || !Object.prototype.hasOwnProperty.call(response, 'currentProvider')) {
      return false;
    }
    this.applyPaymentProviderId(
      typeof response['currentProvider'] === 'string'
        ? response['currentProvider']
        : null
    );
    return true;
  }

  protected override applyConfiguration(value: PaymentDeploymentConfigurationDto) {
    const types = GROUP_TYPES.filter(type => value.availableWorkspaceTypes?.includes(type));
    const available = types.length ? types : GROUP_TYPES;
    this.workspace.enabledTypes.set(available);
    this.workspace.defaultType.set(available.find(type => type === value.defaultWorkspaceType) ?? available[0]);
    this.workspace.interfaceModeSwitchEnabled.set(value.interfaceModeSwitchEnabled !== false);
    this.applyPaymentProviderId(value.paymentProviderId);
    return super.applyConfiguration(value);
  }
}
