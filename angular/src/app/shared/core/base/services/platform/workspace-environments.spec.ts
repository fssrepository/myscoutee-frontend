import { environment } from '../../../../../../environments/environment';
import { environment as devEnvironment } from '../../../../../../environments/environment.dev';
import { environment as e2eEnvironment } from '../../../../../../environments/environment.e2e';
import { environment as githubEnvironment } from '../../../../../../environments/environment.github';
import { environment as productionEnvironment } from '../../../../../../environments/environment.production';
import { resolveDataSourceRouteMode } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/base-route-mode.service';

describe('Workspace environments', () => {
  it('keeps dev, e2e, and production HTTP while local and GitHub remain explicit offline builds', () => {
    expect([
      devEnvironment.activitiesDataSource,
      e2eEnvironment.activitiesDataSource,
      productionEnvironment.activitiesDataSource
    ].map(resolveDataSourceRouteMode)).toEqual(['http', 'http', 'http']);
    expect([
      environment.activitiesDataSource,
      githubEnvironment.activitiesDataSource
    ].map(resolveDataSourceRouteMode)).toEqual(['local', 'local']);
  });
});

describe('product route configuration', () => {
  it('extends the shared route table without repeating prefixes or replacing shared auth timing', async () => {
    const { ROUTE_CONFIG, resolveRouteConfig } = await import('@fssrepository/myscoutee-base/app/shared/core/base/config');
    const prefixes = ROUTE_CONFIG.entries.map(entry => entry.routePrefix);
    expect(new Set(prefixes).size).toBe(prefixes.length);
    expect(resolveRouteConfig('/auth/me/realtime/long-poll')).toMatchObject({ intervalMs: 30000, demoIntervalMs: 10000 });
    expect(resolveRouteConfig('/activities/events/checkout/pay?order=1').requestTimeoutMs).toBe(120000);
    expect(resolveRouteConfig('/operator/registry').requestTimeoutMs).toBe(30000);
  });
});
