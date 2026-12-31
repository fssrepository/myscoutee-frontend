import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { RouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/route-delay.service';
import { LOCAL_ADAPTER, TRANSPORT_ADAPTERS } from '../../product-adapters';
import { HttpAdminStatsService } from '../../../http/services/administration/admin-stats.service';
import { LocalAdminStatsService } from '../../../local/source/services/administration/admin-stats.service';
import { LocalAdminStatsRepository } from '../../../local/source/repositories/administration/admin-stats.repository';
import { AdminStatsService } from './admin-stats.service';

describe('AdminStatsService', () => {
  function setup(mode: 'local' | 'http') {
    const readStore = vi.fn();
    const waitForRouteDelay = vi.fn().mockResolvedValue(undefined);
    TestBed.configureTestingModule({ providers: [
      provideHttpClient(), provideHttpClientTesting(),
      { provide: LocalAdminStatsRepository, useValue: {
        whenReady: async () => {}, groupForAdmin: (id: string) => id === 'operator' ? 'work' : null, readStore
      } },
      { provide: RouteDelayService, useValue: {
        withRequestTimeout: (_route: string, load: Promise<unknown>) => load, waitForRouteDelay
      } },
      { provide: TRANSPORT_ADAPTERS, useFactory: () => {
        const local = TestBed.inject(LocalAdminStatsService);
        const http = TestBed.inject(HttpAdminStatsService);
        return { reference: (id: string) => id === LOCAL_ADAPTER.ADMIN_STATS ? local : http };
      } }
    ] });
    const service = TestBed.inject(AdminStatsService);
    Object.assign(service, { resolveRouteMode: () => mode });
    return { service, http: TestBed.inject(HttpTestingController), readStore, waitForRouteDelay };
  }

  it('loads one scoped snapshot, trims labels and bounds stats and graph values', async () => {
    const { service, http, readStore } = setup('local');
    const item = { key: ' count ', label: ' Count ', labelKey: ' total ', icon: ' event ', tone: 'gold', value: 5.9, total: 14 };
    const metric = { ...item, valueLabel: ' 5 users ', caption: ' Users ', captionKey: ' users ', percent: 230 };
    const day = { dateKey: ' date ', label: ' Today ', registrations: 1, activeUsers: 2, ratings: 3, events: 4, assets: 5, messages: 6, moderation: 7 };
    const graphDay = { ...day, activeEdges: 1, newEdges: 2, recurringEdges: 3, weakTies: 4, bridgeUsers: 5, communities: 6, networkQuality: 7, clusterQuality: 8 };
    readStore.mockResolvedValue({
      generatedAtIso: ' now ', source: 'other', healthScore: 112, healthLabelKey: ' ready ', healthSummaryKey: ' summary ',
      kpis: [metric, {}, { value: 1234 }, { value: 1234567 }, { value: -7 }],
      segments: [{ ...item, healthPercent: -1, summaryKey: ' status ', summary: ' High ', items: [item] }, {}],
      attention: [item, {}], topCities: [item], topTopics: [item], timeline: [day, {}], eventTypes: [item], activityMix: [item],
      graph: { healthScore: 89.2, healthLabelKey: ' graph ', insightKey: ' insight ', metrics: [metric],
        bridgeUsers: [item], communities: [item], signals: [item], timeline: [graphDay, {}] }
    });
    const result = await service.loadStatsDashboard('operator');
    expect(readStore).toHaveBeenCalledExactlyOnceWith('work');
    expect(result).toMatchObject({ source: 'demo', generatedAtIso: 'now', healthScore: 100, healthLabelKey: 'ready', healthSummaryKey: 'summary' });
    expect(result.kpis.map(entry => entry.valueLabel)).toEqual(['5 users', '0', '1.2k', '1.2M', '0']);
    expect(result.kpis[0]).toMatchObject({ tone: 'gold', icon: 'event', value: 5, caption: 'Users', percent: 100 });
    expect(result.kpis[1]).toMatchObject({ tone: 'slate', icon: 'query_stats', percent: 0 });
    expect(result.segments[0]).toMatchObject({ key: 'count', healthPercent: 0, items: [{ total: 14, value: 5, label: 'Count' }] });
    expect(result.segments[1]).toMatchObject({ icon: 'dashboard', items: [] });
    expect(result.timeline[0]).toMatchObject({ label: 'Today', messages: 6, moderation: 7 });
    expect(result.graph).toMatchObject({ healthScore: 89, insightKey: 'insight', bridgeUsers: result.topCities });
    expect(result.graph.timeline[0]).toMatchObject({ dateKey: 'date', activeEdges: 1, clusterQuality: 8 });
    expect(result.graph.timeline[1]).toMatchObject({ weakTies: 0, bridgeUsers: 0, communities: 0 });
    http.verify();
  });

  it('uses only the HTTP dashboard and supplies defaults for a partial response', async () => {
    const { service, http, readStore } = setup('http');
    const request = service.loadStatsDashboard(' agent ');
    const response = http.expectOne(req => req.method === 'GET' && req.url.endsWith('/admin/stats'));
    expect(response.request.params.get('adminUserId')).toBe('agent');
    response.flush({});
    expect(await request).toMatchObject({
      source: 'http', healthScore: 0, healthLabelKey: 'stats.health.good', kpis: [], attention: [], segments: [], timeline: [],
      graph: { healthLabelKey: 'stats.graph.health.cold', metrics: [], timeline: [] }
    });
    expect(readStore).not.toHaveBeenCalled();
    const empty = service.loadStatsDashboard();
    http.expectOne(req => req.params.get('adminUserId') === '').flush(null);
    await expect(empty).rejects.toThrow('unavailable');
    http.verify();
  });

  it('reports absent demo data and transport errors', async () => {
    const { service, waitForRouteDelay, readStore } = setup('local');
    await expect(service.loadStatsDashboard()).rejects.toThrow('not bootstrapped');
    waitForRouteDelay.mockRejectedValueOnce(new Error('interrupted'));
    readStore.mockResolvedValue({});
    await expect(service.loadStatsDashboard()).rejects.toThrow('interrupted');
  });
});
