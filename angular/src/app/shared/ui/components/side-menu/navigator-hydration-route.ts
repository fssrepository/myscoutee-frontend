import { ActivityUtils } from '../../../core/base/activity-utils';

export function isNavigatorHydrationRoute(routeUrl: string): boolean {
  const path = ActivityUtils.normalizeRoutePath(routeUrl);
  return path !== '/'
    && !path.startsWith('/entry')
    && !path.startsWith('/admin');
}
