import { TestBed } from '@angular/core/testing';
import { SessionService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/session.service';
import { TRANSPORT_ADAPTERS, LOCAL_ADAPTER, HTTP_ADAPTER } from '../../product-adapters';
import { environment as devEnvironment } from '../../../../../../environments/environment.dev';
import { environment as e2eEnvironment } from '../../../../../../environments/environment.e2e';
import { environment as githubEnvironment } from '../../../../../../environments/environment.github';
import { environment as localEnvironment } from '../../../../../../environments/environment';
import { environment as productionEnvironment } from '../../../../../../environments/environment.production';
import { resolveRouteConfig } from '@fssrepository/myscoutee-base/app/shared/core/base/config';
import { OperatorRegistryService, resolveOperatorRegistryRouteMode } from './operator-registry.service';

describe('resolveOperatorRegistryRouteMode', () => {
  it.each(['local', 'http'] as const)('uses only the selected %s adapter for operator actions', async mode => {
    const original = localEnvironment.operatorRegistryDataSource;
    const signal = new AbortController().signal;
    const page = { page: 1, pageSize: 10 };
    const progress = vi.fn();
    const calls = {
      loadStatus: [true],
      register: [{ registryBaseUrl: 'https://registry.example.test' }],
      disconnect: [],
      synchronizeMeasurements: [],
      measurementReportPage: [page, signal],
      requeueMeasurementReport: ['measurement'],
      leaderboardPage: [page, signal],
      leaderboardDeploymentPage: ['group', page, signal],
      loadClaimStatus: [],
      claimShare: [{ legalName: 'Demo Operator' }],
      issueGroupingToken: [],
      linkOperatorGroup: ['client-token'],
      loadDeploymentUpdate: [],
      applyDeploymentUpdate: [progress],
      rollbackDeploymentUpdate: [progress],
      loadConfiguration: [],
      saveConfiguration: [{ adminEmails: [] }],
      testConfiguration: [{ kind: 'FIREBASE_AUTHENTICATION' }],
      activateFirebase: [],
      loadTlsConfiguration: [],
      saveTlsConfiguration: [{ enabled: false }],
      testTlsConfiguration: [{ kind: 'DOMAIN' }],
      loadRevenue: [],
      synchronizeRevenue: [],
      revenueReportPage: [page, signal],
      requeueRevenueReport: ['revenue'],
      settlementPage: [page, signal],
      loadCommunityStatus: []
    } satisfies Partial<Record<keyof OperatorRegistryService, unknown[]>>;
    const adapter = Object.fromEntries(Object.keys(calls).map(name => [name, vi.fn().mockResolvedValue(name)]));
    const key = mode === 'local' ? LOCAL_ADAPTER.OPERATOR_REGISTRY : HTTP_ADAPTER.OPERATOR_REGISTRY;
    localEnvironment.operatorRegistryDataSource = mode;
    try {
      TestBed.configureTestingModule({ providers: [
        { provide: SessionService, useValue: {} },
        { provide: TRANSPORT_ADAPTERS, useValue: { reference: (id: string) => id === key ? adapter : {} } }
      ] });
      const service = TestBed.inject(OperatorRegistryService);
      for (const [name, args] of Object.entries(calls)) {
        const response = await Reflect.apply(service[name as keyof typeof calls], service, args);
        expect(response).toBe(name);
        expect(adapter[name]).toHaveBeenCalledExactlyOnceWith(
          ...(name === 'linkOperatorGroup' ? [{ clientToken: 'client-token' }] : args)
        );
      }
      await service.loadStatus();
      expect(adapter['loadStatus'].mock.calls).toEqual([[true], [false]]);
    } finally {
      localEnvironment.operatorRegistryDataSource = original;
      TestBed.resetTestingModule();
    }
  });

  it('routes a production Explore session through the isolated Java demo path', () => {
    expect(resolveOperatorRegistryRouteMode('session')).toBe('http');
  });

  it('routes a Firebase operator session through Java', () => {
    expect(resolveOperatorRegistryRouteMode('session')).toBe('http');
  });

  it('keeps a development demo session on Java when HTTP is explicit', () => {
    expect(resolveOperatorRegistryRouteMode('http')).toBe('http');
  });

  it('keeps a local build local regardless of session kind', () => {
    expect(resolveOperatorRegistryRouteMode('local')).toBe('local');
  });

  it('keeps the build matrix backend-connected except for explicit local and GitHub builds', () => {
    expect([
      devEnvironment.operatorRegistryDataSource,
      e2eEnvironment.operatorRegistryDataSource,
      productionEnvironment.operatorRegistryDataSource
    ].map(dataSource => resolveOperatorRegistryRouteMode(dataSource)))
      .toEqual(['http', 'http', 'http']);
    expect([
      localEnvironment.operatorRegistryDataSource,
      githubEnvironment.operatorRegistryDataSource
    ].map(dataSource => resolveOperatorRegistryRouteMode(dataSource)))
      .toEqual(['local', 'local']);
  });

  it('uses the centralized 30 second timeout for Java registry operations', () => {
    expect(resolveRouteConfig('/operator/registry/register').requestTimeoutMs).toBe(30_000);
    expect(resolveRouteConfig('/operator/registry').demoDelayMs).toBe(0);
    expect(resolveRouteConfig('/operator/leaderboard').demoDelayMs).toBe(0);
    expect(resolveRouteConfig('/operator/revenue').requestTimeoutMs).toBe(30_000);
    expect(resolveRouteConfig('/operator/measurements').requestTimeoutMs).toBe(30_000);
  });
});
