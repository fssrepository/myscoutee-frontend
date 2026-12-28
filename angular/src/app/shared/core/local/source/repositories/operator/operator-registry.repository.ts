import { Injectable, inject } from '@angular/core';

import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import { APP_INDEXED_DB_KEYS } from '../../../../common/product-storage';
import type { OperatorRegistryStateRecord } from '../../entity/operator/operator.entity';
import type { PaymentDeploymentConfigurationDto } from '../../../../contracts/platform/payment-deployment-configuration.interface';
import { DeploymentStore } from '@fssrepository/myscoutee-base/app/shared/core/local/source/repositories/platform/deployment-store';

@Injectable({ providedIn: 'root' })
export class LocalOperatorRegistryRepository extends DeploymentStore<OperatorRegistryStateRecord, PaymentDeploymentConfigurationDto> {
  protected readonly memoryDb = inject(WorkspaceLocalMemoryDb);
  protected readonly tableKey = APP_INDEXED_DB_KEYS.operatorRegistry;

  protected async defaultConfiguration() {
    return (await import('../../../seed/data/deployment-configuration.json')).default;
  }

  protected project(configuration: OperatorRegistryStateRecord['configuration']) {
    return { ...this.branding(configuration), enabledWorkspaceTypes: configuration.enabledWorkspaceTypes,
      paymentProviderId: configuration.payment.providerId };
  }
}
