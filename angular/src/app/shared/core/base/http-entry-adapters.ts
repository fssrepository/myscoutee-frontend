import type { PaymentDeploymentConfigurationDto } from '../contracts/platform/payment-deployment-configuration.interface';
import { HttpDeploymentConfigurationService } from '@fssrepository/myscoutee-base/app/shared/core/http/services/platform/deployment-configuration.service';
import { WorkspaceHttpHelpService } from '../http/services/help/workspace-help-center.service';
import { HttpIdeaPostsService } from '../http/services/content/idea-posts.service';
import { HttpLandingContentService } from '../http/services/content/landing-content.service';
import { WorkspaceHttpMediaService } from '../http/services/media/workspace-media.service';

// Public entry surfaces: landing, documents, articles, authentication and media.
// Workspace constructors remain in the existing shared workspace load.
export const HTTP_ENTRY_ADAPTER_TYPES = {
  HttpDeploymentConfigurationService: HttpDeploymentConfigurationService<PaymentDeploymentConfigurationDto>,
  HttpHelpCenterService: WorkspaceHttpHelpService,
  HttpIdeaPostsService,
  HttpLandingContentService,
  HttpMediaService: WorkspaceHttpMediaService
};
