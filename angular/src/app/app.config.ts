import { SETUP_LAUNCHER } from '@fssrepository/myscoutee-base/app/shared/ui/components/explanation-popup/guide-dialog-options';
import { AppSetupStore } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/app/app-setup.store';
import { ErrorHandler, inject } from '@angular/core';
import { LandingContentService } from './shared/core/base/services/content/landing-content.service';
import { LazyBgImageDirective } from '@fssrepository/myscoutee-components';
import { isLandingPage } from '@fssrepository/myscoutee-base/app/shared/core/common/demo-failover';
import { LandingDebugErrorHandler } from '@fssrepository/myscoutee-base/app/shared/core/common/landing-debug';
import { routes } from './app.routes';
import { MYSCOUTEE_UI_PROVIDERS } from './shared/ui/context/ui.providers';
import { paymentProviderSyncInterceptor } from './shared/core/http/interceptors/payments/payment-provider-sync.interceptor';
import { environment } from '../environments/environment';
import { preloadAdapterMode } from './shared/core/base/product-adapters';
import { createApplicationConfig } from '@fssrepository/myscoutee-base/app/application-config';
import { SHELL_EXTENSIONS } from '@fssrepository/myscoutee-base/app/app';
import { WorkspaceOverlays } from './workspace-overlays';

export const { appConfig, initializeApplication, loadAppConfig } = createApplicationConfig({
  routes,
  preloadAdapterMode,
  providers: [
    ...MYSCOUTEE_UI_PROVIDERS,
    { provide: SETUP_LAUNCHER, useExisting: AppSetupStore },
    { provide: ErrorHandler, useClass: LandingDebugErrorHandler },
    { provide: SHELL_EXTENSIONS, useValue: {
      overlays: WorkspaceOverlays,
      loadSideMenu: () => import('./shared/ui/components/side-menu/side-menu.component')
        .then(module => module.SideMenuComponent)
    } }
  ],
  interceptors: [paymentProviderSyncInterceptor],
  warmup(session) {
    if (environment.activitiesDataSource === 'http'
      && isLandingPage()
      && !session.currentSession()) {
      // Reuse the landing's pending request/cache while translations are loading.
      // Rendering still waits for the selected language; no state is applied here.
      void inject(LandingContentService).loadOnce().then(state =>
        LazyBgImageDirective.preloadImageUrl(state.slides?.[0]?.imageUrl, { fetchPriority: 'high' })
      ).catch(() => {
        // The routed landing retries a failed request and displays its normal error.
      });
    }
  }
});
