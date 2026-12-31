import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { RouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/route-delay.service';
import { LOCAL_ADAPTER, TRANSPORT_ADAPTERS } from '../../product-adapters';
import { HttpAdminMonitoringService } from '../../../http/services/administration/admin-monitoring.service';
import { LocalAdminMonitoringService } from '../../../local/source/services/administration/admin-monitoring.service';
import { AdminMonitoringSeedBuilder } from '../../../local/seed/builders/admin/admin-monitoring-seed.builder';
import { WorkspaceLocalMemoryDb } from '../../../common/workspace.db';
import { AdminMonitoringService } from './admin-monitoring.service';

describe('AdminMonitoringService', () => {
  function setup(mode: 'local' | 'http') {
    const readIndexedDbTableEntry = vi.fn().mockResolvedValue(AdminMonitoringSeedBuilder.buildScopedMonitoringState());
    const waitForRouteDelay = vi.fn().mockResolvedValue(undefined);
    TestBed.configureTestingModule({ providers: [
      provideHttpClient(), provideHttpClientTesting(),
      { provide: WorkspaceLocalMemoryDb, useValue: {
        whenReady: async () => {}, readIndexedDbTableEntry, read: () => ({ users: { byId: {
          work: { workspaceGroupId: 'myscoutee-work' }, other: { workspaceGroupId: 'unknown' }
        } } })
      } },
      { provide: RouteDelayService, useValue: {
        withRequestTimeout: (_route: string, load: Promise<unknown>) => load, waitForRouteDelay, resolveRequestTimeoutMs: () => 2048
      } },
      { provide: TRANSPORT_ADAPTERS, useFactory: () => {
        const local = TestBed.inject(LocalAdminMonitoringService);
        const http = TestBed.inject(HttpAdminMonitoringService);
        return { reference: (id: string) => id === LOCAL_ADAPTER.ADMIN_MONITORING ? local : http };
      } }
    ] });
    const service = TestBed.inject(AdminMonitoringService);
    Object.assign(service, { resolveRouteMode: () => mode });
    return { service, http: TestBed.inject(HttpTestingController), readIndexedDbTableEntry, waitForRouteDelay };
  }

  it('keeps global counts when filtering a single workspace and does not issue HTTP requests for demo data', async () => {
    const { service, http, readIndexedDbTableEntry } = setup('local');
    expect(service.monitoringLoadProgressWindowMs()).toBe(2048);
    const all = await service.loadMonitoringState();
    expect(all.filterCounts).toEqual({ all: 8, domains: 5, watch: 7, delivery: 1, workers: 2 });
    expect(all.categories).toHaveLength(8);
    const groups = {
      domains: ['users', 'events', 'members', 'assets', 'chat'],
      watch: ['users', 'events', 'members', 'assets', 'matching', 'chat', 'notifications'],
      workers: ['matching', 'jobs'],
      delivery: ['notifications']
    };
    for (const [key, expected] of Object.entries(groups)) {
      const result = await service.loadMonitoringState('dating', ' ' + key + ' ');
      expect(result.categories.map(category => category.key)).toEqual(expected);
      expect(result.filterCounts).toEqual(all.filterCounts);
    }
    const work = await service.loadMonitoringState('work', 'watch');
    expect(work.categories).toEqual([]);
    expect(work.filterCounts?.['watch']).toBe(0);
    expect(readIndexedDbTableEntry).toHaveBeenCalledTimes(6);
    readIndexedDbTableEntry.mockResolvedValueOnce({ categories: [{ key: 'other', health: 'watch' }] });
    const extra = await service.loadMonitoringState(null, 'unknown');
    expect(extra.filterCounts).toEqual({ all: 1, watch: 1, domains: 0, delivery: 0, workers: 0 });
    http.verify();
  });

  it('propagates unavailable and interrupted reads without falling back to another group', async () => {
    const { service, readIndexedDbTableEntry, waitForRouteDelay } = setup('local');
    await expect(service.loadMonitoringState('other')).rejects.toThrow('not bootstrapped');
    readIndexedDbTableEntry.mockResolvedValueOnce(null);
    await expect(service.loadMonitoringState()).rejects.toThrow('not bootstrapped');
    waitForRouteDelay.mockRejectedValueOnce(new Error('interrupted'));
    await expect(service.loadMonitoringState()).rejects.toThrow('interrupted');
  });

  it('normalizes partial HTTP responses and rejects missing dashboards', async () => {
    const { service, http, readIndexedDbTableEntry } = setup('http');
    const pending = service.loadMonitoringState();
    const request = http.expectOne(req => req.method === 'GET' && req.url.endsWith('/admin/monitoring'));
    expect(request.request.params.get('adminUserId')).toBe('');
    expect(request.request.params.get('filter')).toBe('');
    request.flush({});
    expect(await pending).toMatchObject({ categories: [], health: 'ok', source: 'http' });
    const empty = service.loadMonitoringState();
    http.expectOne(req => req.method === 'GET').flush(null);
    await expect(empty).rejects.toThrow('unavailable');
    expect(readIndexedDbTableEntry).not.toHaveBeenCalled();
    http.verify();
  });

  it('prioritizes alerts over watched queues and preserves explicit labels and filter totals', async () => {
    const { service, http } = setup('http');
    const pending = service.loadMonitoringState(' operator ', ' watch ');
    const request = http.expectOne(req => req.params.get('adminUserId') === 'operator' && req.params.get('filter') === 'watch');
    const metric = (key: string, value: number) => ({ key, value, status: 'ok' });
    request.flush({
      source: 'unknown', generatedAtIso: ' now ', filterCounts: { all: 11 },
      categories: [
        {},
        { nodes: [{}, { metrics: [{ detailRows: [{}] }, metric('pending', 0), metric('error', 0), metric('failed', 0)] }], edges: [{}] },
        { nodes: [{ metrics: ['pending', 'borrower-updates', 'deleted', 'suppression', 'status-propagation', 'purge-signals'].map(key => metric(key, 1)) }] },
        { nodes: [{ metrics: [metric('failed', 1000000), metric('error', 1599), metric('workers', 2)] }] }
      ]
    });
    const result = await pending;
    expect(result).toMatchObject({ source: 'http', generatedAtIso: 'now', filterCounts: { all: 11 } });
    expect(result.categories.map(category => category.health)).toEqual(['ok', 'ok', 'watch', 'alert']);
    expect(result.categories[1].nodes[0]).toMatchObject({ icon: 'radio_button_checked', kind: 'source', tone: 'slate' });
    expect(result.categories[1].edges[0]).toMatchObject({ volume: 0, from: '', to: '' });
    expect(result.categories[2].nodes[0].metrics.map(item => item.status)).toEqual(Array(6).fill('watch'));
    expect(result.categories[3].nodes[0].metrics.map(item => item.valueLabel)).toEqual(['1.0M', '1.6k', '2']);
    http.verify();
  });
});
