import { GUIDE_CONTEXT, DIALOG_TEXT } from '@fssrepository/myscoutee-components';
import { ExplanationGuideService } from '../../core/base/services/help/explanation-guide.service';
import { EXPLANATION_GUIDE_OPTIONS } from '../../core/base/services/help/explanation-guide.service';
import { MYSCOUTEE_FORM_FLOW_CONTROLS } from '../components/core/form/flow/form-flow-controls';
import { MediaService } from '../../core/base/services/media/media.service';
import { DeploymentConfigurationService } from '../../core/base/services/platform/deployment-configuration.service';
import { MYSCOUTEE_IMAGE_DETAILS } from '../components/photo-feed-popup/image-details';
import { inject, provideEnvironmentInitializer } from '@angular/core';
import { OverlayNavigationStore, FORM_FLOW_CONTROLS, UI_BRANDING, UI_IMAGE_DETAILS, UI_IMAGE_UPLOAD, UI_IMAGE_URLS, UI_LIST_DEFAULTS, provideUiTranslations } from '@fssrepository/myscoutee-components';
import { I18nService } from '../../core/base/services/localization/i18n.service';
import { HelpCenterService } from '../../core/base/services/help/help-center.service';
import { APP_STORAGE_KEYS } from '../../core/common/storage-scope';
import { UserProfileStore } from './stores/profile/user-profile.store';
import { datingGuideFields, myScouteeGuideOptions } from '../components/explanation-popup/guide-options';
import { MYSCOUTEE_IMAGE_URLS } from '../../core/common/image-urls';
import { ROUTE_CONFIG } from '../../core/base/config';

/** Bind the shared UI to the application's existing translation state. */
export const MYSCOUTEE_UI_PROVIDERS = [
  // Register same-route popup history before Router's window popstate listener.
  provideEnvironmentInitializer(() => { inject(OverlayNavigationStore); }),
  provideUiTranslations(I18nService),
  { provide: GUIDE_CONTEXT, useExisting: ExplanationGuideService },
  { provide: DIALOG_TEXT, useFactory: () => {
    const i18n = inject(I18nService);
    return (value: string) => { i18n.revision(); return i18n.translate(value); };
  } },
  { provide: FORM_FLOW_CONTROLS, useValue: MYSCOUTEE_FORM_FLOW_CONTROLS },
  { provide: UI_IMAGE_UPLOAD, useExisting: MediaService },
  { provide: UI_IMAGE_DETAILS, useValue: MYSCOUTEE_IMAGE_DETAILS },
  { provide: UI_BRANDING, useFactory: () => inject(DeploymentConfigurationService).branding },
  { provide: UI_IMAGE_URLS, useValue: MYSCOUTEE_IMAGE_URLS },
  { provide: UI_LIST_DEFAULTS, useFactory: () => ({loadingWindowMs: ROUTE_CONFIG.defaultRequestTimeoutMs}) },
  {
    provide: EXPLANATION_GUIDE_OPTIONS,
    useFactory: () => {
      const help = inject(HelpCenterService);
      const profile = inject(UserProfileStore);
      return myScouteeGuideOptions({
        adaptFields: fields => profile.datingModeAvailable() ? datingGuideFields(fields, profile.datingLite()) : fields,
        storageKey: APP_STORAGE_KEYS.explanationGuideEnabled,
        loadState: (context, language) => help.loadExplanationState(context, language)
      });
    }
  }
];

export default MYSCOUTEE_UI_PROVIDERS;
