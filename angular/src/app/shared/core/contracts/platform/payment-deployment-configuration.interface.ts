import {
  DEFAULT_DEPLOYMENT_CONFIGURATION, type DeploymentConfigurationDto
} from '@fssrepository/myscoutee-base/app/shared/core/contracts/platform/deployment-configuration.interface';

export interface PaymentDeploymentConfigurationDto extends DeploymentConfigurationDto {
  paymentProviderId: string | null;
  defaultWorkspaceType?: string;
  availableWorkspaceTypes?: readonly string[];
  interfaceModeSwitchEnabled?: boolean;
}

export const DEFAULT_PAYMENT_DEPLOYMENT: Readonly<PaymentDeploymentConfigurationDto> = {
  ...DEFAULT_DEPLOYMENT_CONFIGURATION,
  paymentProviderId: null
};
