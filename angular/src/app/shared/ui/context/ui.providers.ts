import { INTERACTION_PROVIDERS } from '@fssrepository/myscoutee-base/app/shared/ui/context/interaction.providers';
import { AppLocationService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/app-location.service';
import { UserProfileStore } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/profile/user-profile.store';
import { WorkspaceLocationService } from '../../core/base/services/accounts/workspace-location.service';
import type { PaymentDeploymentConfigurationDto } from '../../core/contracts/platform/payment-deployment-configuration.interface';
import { DeploymentConfigurationService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/deployment-configuration.service';
import { DEMO_SELECTOR, type DemoSelectorServices } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/app/demo-bootstrap-selector.store';
import { WorkspaceUsersService } from '../../core/base/services/accounts/workspace-users.service';
import { UserProfileState } from '../../core/common/user-profile-state';
import { POPUP_ADAPTER, POPUP_ADAPTERS } from './popup-adapter-loaders';
import { ProfileStore } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/profile/profile.store';
import { WorkspaceProfileStore } from './stores/profile/workspace-profile.store';
import { WorkspaceHelpCenterService } from '../../core/base/services/help/workspace-help-center.service';
import { NotificationCenterStore } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/notification/notification-center.store';
import { WorkspaceNotificationStore } from './stores/notification/workspace-notification.store';
import { TRANSPORT_ADAPTERS } from '../../core/base/product-adapters';
import { LANDING_EXPLANATION_GUIDE } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/landing-explanation-guide';
import { SESSION_KEYS, LOCAL_DEPLOYMENT_READER, DEVICE_DATABASE, ROUTE_ADAPTERS, CALL_TRANSPORT } from '@fssrepository/myscoutee-base/app/shared/core/base/application-services';
import { OfflineCacheService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/offline-cache.service';
import { TicketOfflineCacheService } from '../../core/base/services/platform/ticket-offline-cache.service';
import { WorkspaceMemoryDb, WorkspaceLocalMemoryDb } from '../../core/common/workspace.db';
import { EventChatsService } from '../../core/base/services/chat/event-chats.service';
import { EXPLANATION_GUIDE_OPTIONS } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { MYSCOUTEE_FORM_FLOW_CONTROLS } from '../components/core/form/flow/form-flow-controls';
import { WorkspaceDeploymentConfigurationService } from '../../core/base/services/platform/workspace-deployment-configuration.service';
import { MYSCOUTEE_IMAGE_DETAILS } from '../components/photo-feed-popup/image-details';
import { inject, Injector } from '@angular/core';
import { FORM_FLOW_CONTROLS, UI_IMAGE_DETAILS, UI_IMAGE_URLS, UI_LIST_DEFAULTS } from '@fssrepository/myscoutee-components';
import { HelpCenterService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/help-center.service';
import { APP_STORAGE_KEYS } from '@fssrepository/myscoutee-base/app/shared/core/common/storage-scope';
import { WorkspaceUserProfileStore } from './stores/profile/workspace-user-profile.store';
import { EXPLAINABLE_SURFACES } from '../../core/common/help-center-options';
import { createPublicGuide } from '../../core/base/services/help/public-guide';
import { myScouteeGuideOptions } from '@fssrepository/myscoutee-base/app/shared/ui/components/explanation-popup/guide-options';
import { datingGuideFields } from '../components/explanation-popup/dating-guide-fields';
import { WORKSPACE_IMAGE_URLS } from '../../core/common/workspace-images';
import { ROUTE_CONFIG } from '@fssrepository/myscoutee-base/app/shared/core/base/config';

/** Bind the shared UI to the application's existing translation state. */
export const MYSCOUTEE_UI_PROVIDERS = [
  { provide: AppLocationService, useExisting: WorkspaceLocationService },
  { provide: UserProfileStore, useExisting: WorkspaceUserProfileStore },
  { provide: ProfileStore, useExisting: WorkspaceProfileStore },
  { provide: HelpCenterService, useExisting: WorkspaceHelpCenterService },
  { provide: DEMO_SELECTOR, useFactory: (): DemoSelectorServices => {
    const injector = inject(Injector);
    const popups = inject(POPUP_ADAPTERS);
    return {
      users: inject(WorkspaceUsersService),
      isNewProfile: user => UserProfileState.isEmptyOnboardingProfile(user),
      async loadComponent() {
        const module = await popups.load(POPUP_ADAPTER.DEMO_BOOTSTRAP_SELECTOR);
        return module.DemoBootstrapSelectorComponent;
      },
      async seed() {
        const { SeedDemoBootstrapService } = await import('../../core/local/seed/services/platform/demo-bootstrap.service');
        return injector.get(SeedDemoBootstrapService);
      }
    };
  } },
  { provide: LOCAL_DEPLOYMENT_READER, useFactory: () => {
    const injector = inject(Injector);
    return async (): Promise<PaymentDeploymentConfigurationDto> => {
      const { LocalOperatorRegistryRepository } = await import('../../core/local/source/repositories/operator/operator-registry.repository');
      return injector.get(LocalOperatorRegistryRepository).readPublicConfiguration();
    };
  } },
  { provide: SESSION_KEYS, useExisting: WorkspaceMemoryDb },
  { provide: DEVICE_DATABASE, useExisting: WorkspaceLocalMemoryDb },
  { provide: ROUTE_ADAPTERS, useExisting: TRANSPORT_ADAPTERS },
  { provide: DeploymentConfigurationService, useExisting: WorkspaceDeploymentConfigurationService },
  { provide: NotificationCenterStore, useClass: WorkspaceNotificationStore },
  { provide: CALL_TRANSPORT, useExisting: EventChatsService },
  { provide: OfflineCacheService, useExisting: TicketOfflineCacheService },
  ...INTERACTION_PROVIDERS,
  { provide: LANDING_EXPLANATION_GUIDE, useFactory: createPublicGuide },
  { provide: FORM_FLOW_CONTROLS, useValue: MYSCOUTEE_FORM_FLOW_CONTROLS },
  { provide: UI_IMAGE_DETAILS, useValue: MYSCOUTEE_IMAGE_DETAILS },
  { provide: UI_IMAGE_URLS, useValue: WORKSPACE_IMAGE_URLS },
  { provide: UI_LIST_DEFAULTS, useFactory: () => ({loadingWindowMs: ROUTE_CONFIG.defaultRequestTimeoutMs}) },
  {
    provide: EXPLANATION_GUIDE_OPTIONS,
    useFactory: () => {
      const help = inject(HelpCenterService);
      const profile = inject(WorkspaceUserProfileStore);
      return myScouteeGuideOptions({
        adaptFields: fields => profile.datingModeAvailable() || profile.datingLite()
          ? datingGuideFields(fields, profile.datingLite(), profile.datingModeAvailable()) : fields,
        storageKey: APP_STORAGE_KEYS.explanationGuideEnabled,
        loadState: (context, language) => help.loadExplanationState(context, language)
      }, EXPLAINABLE_SURFACES);
    }
  }
];

export default MYSCOUTEE_UI_PROVIDERS;
