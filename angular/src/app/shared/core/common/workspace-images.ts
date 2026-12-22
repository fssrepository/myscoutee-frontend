import { environment } from '../../../../environments/environment';
import { demoFailoverEnabled } from '@fssrepository/myscoutee-base/app/shared/core/common/demo-failover';
import { MYSCOUTEE_IMAGE_URLS } from '@fssrepository/myscoutee-base/app/shared/core/common/image-urls';
import type { UiImageUrls } from '@fssrepository/myscoutee-components';

export const ARTICLE_FALLBACK_IMAGE_URL = 'assets/idea/article-fallback.svg';

export const WORKSPACE_IMAGE_URLS: UiImageUrls = {
  ...MYSCOUTEE_IMAGE_URLS,
  cardFallbackUrl: 'assets/logo/cards_no_edges.webp',
  resolveSourceUrl(url) {
    // HTTP builds omit the standalone illustrations even when using local demo data.
    // Older service records also store root-relative paths, which bypass the Pages base.
    if (/^\/?assets\/articles\/[a-z0-9-]+\.webp$/.test(url)) {
      return demoFailoverEnabled() && environment.activitiesDataSource === 'local'
        ? ARTICLE_FALLBACK_IMAGE_URL
        : url.replace(/^\//, '');
    }
    if (url === '/assets/services/fitness-coaching.webp') return url.slice(1);
    return MYSCOUTEE_IMAGE_URLS.resolveSourceUrl(url);
  }
};
