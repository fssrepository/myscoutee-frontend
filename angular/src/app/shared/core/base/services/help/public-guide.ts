import { EXPLAINABLE_SURFACES } from '../../../common/help-center-options';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { inject } from '@angular/core';

import { myScouteeGuideOptions } from '@fssrepository/myscoutee-base/app/shared/ui/components/explanation-popup/guide-options';
import { LandingContentService } from '../content/landing-content.service';
import { backendUnavailable } from '@fssrepository/myscoutee-base/app/shared/core/common/backend-connectivity';
import { environment } from '../../../../../../environments/environment';

// A separate instance of the shared engine: never calls authenticated help routes.
export function createPublicGuide(): ExplanationGuideService {
  const content = inject(LandingContentService);
  return new ExplanationGuideService(myScouteeGuideOptions({
    dismissalScope: 'visit',
    loadState: (context, language) => {
      if (environment.activitiesDataSource === 'http' && backendUnavailable()) {
        return Promise.reject(new Error('Backend unavailable'));
      }
      return content.loadExplanationState(context, language);
    }
  }, EXPLAINABLE_SURFACES));
}
