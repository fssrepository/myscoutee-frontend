import { HttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { EMPTY, NEVER, of } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SessionService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/session.service';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import { RouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/route-delay.service';
import type { AdminAffinityGraphDto } from '../../../contracts/administration/admin.interface';
import { LocalAdminAffinityGraphRepository } from '../../../local/source/repositories/affinity/admin-affinity-graph.repository';
import { AdminAffinityGraphService } from './admin-affinity-graph.service';

const generatedAtIso = '2026-03-01T10:00:00Z';
const node = (id: string) => ({ id, name: id.toUpperCase(), initials: id });
const edge = (source: string, target: string, weight: number) => ({ id: '', source, target, weight });
const snapshot: AdminAffinityGraphDto = {
  source: 'demo', generatedAtIso,
  nodes: ['a', 'b', 'c', 'd', 'e'].map(node),
  edges: [edge('b', 'a', 0.8), edge('b', 'c', 0.4), edge('d', 'c', 0.2)]
};

function graph(local = true) {
  const read = vi.fn().mockResolvedValue(snapshot);
  const delay = vi.fn().mockResolvedValue(undefined);
  const get = vi.fn();
  TestBed.configureTestingModule({ providers: [
    { provide: SessionService, useValue: {} },
    { provide: I18nService, useValue: { translate: (key: string) => 'translated-' + key } },
    { provide: LocalAdminAffinityGraphRepository, useValue: { readGraphSnapshot: read } },
    { provide: RouteDelayService, useValue: { waitForRouteDelay: delay } },
    { provide: HttpClient, useValue: { get } }
  ] });
  const service = TestBed.inject(AdminAffinityGraphService);
  service['isLocalRouteEnabled'] = () => local;
  return { service, get, read, delay };
}

afterEach(() => TestBed.resetTestingModule());

describe('Local affinity graph', () => {
  it('keeps unique members, valid links, localized labels and a single simulated delay', async () => {
    const { service, read, delay } = graph();
    read.mockResolvedValueOnce({ ...snapshot,
      nodes: [{ id: ' a ', name: ' Ada ', initials: 'abcd', images: [' ', ' ada.jpg '], age: 24.7 },
        node('a'), node(' '), node('b')],
      edges: [edge('b', 'a', 2), edge('a', 'b', 0), edge('a', 'missing', 1),
        edge('a', 'a', 1), edge('a', '', 1), edge('', 'b', 1)]
    });
    const data = await service.loadInitialGraph('admin');
    expect(data).toMatchObject({
      memberCount: 2, linkCount: 1, source: 'demo', layoutVersion: 'demo-' + generatedAtIso,
      labels: { graphView: 'translated-admin.affinity.graph.view' },
      nodes: [{ id: 'a', name: 'Ada', initials: 'ABC', image: 'ada.jpg', images: ['ada.jpg'], age: 24 }, { id: 'b' }],
      edges: [{ id: 'a:b', weight: 1, affinityScore: 1 }]
    });
    expect(read).toHaveBeenCalledExactlyOnceWith('admin');
    expect(delay).toHaveBeenCalledExactlyOnceWith('/admin/affinity-graph', undefined);
  });

  it('recomputes components, isolation and representatives inside the selected weight range', async () => {
    const { service } = graph();
    const range = { minWeight: 1.1, maxWeight: 0.4 };
    const page = await service.loadForests('admin', { ...range, limit: 1, offset: -1 });
    expect(page).toMatchObject({ forestCount: 3, offset: 0, forests: [{
      memberCount: 3, edgeCount: 2, representativeUserId: 'b', weightedDegree: 1.2
    }] });
    const rest = await service.loadForests('admin', { ...range, offset: 1 });
    expect(await service.loadForests()).toMatchObject({ forestCount: 2, forests: [{ edgeCount: 3 }, { memberCount: 1 }] });
    expect(rest.forests.map(row => row.representativeUserId)).toEqual(['d', 'e']);
  });

  it('breaks equal weighted degrees by name then id, including closed cycles', async () => {
    const { service, read } = graph();
    read.mockResolvedValue({
      nodes: [node('c'), { ...node('b'), name: 'A' }, node('a')],
      edges: [edge('b', 'c', 0.4), edge('a', 'b', 0.4), edge('c', 'a', 0.4)]
    });
    expect(await service.loadForests()).toMatchObject({ forestCount: 1, forests: [{
      representativeUserId: 'a', memberCount: 3, edgeCount: 3, weightedDegree: 1.2
    }] });
  });

  it('handles incomplete snapshots and empty forest pages', async () => {
    const { service, read } = graph();
    read.mockResolvedValue({});
    expect(await service.loadTile()).toMatchObject({
      source: 'demo', layoutVersion: expect.stringMatching(/^demo-/), nodeCount: 0, edgeCount: 0, x: 0, y: 0, z: 0
    });
    expect(await service.loadForests()).toMatchObject({ limit: 1, forestCount: 0, maxForestLevel: 0, forests: [] });
    expect(await service.loadNeighborhood(null!)).toMatchObject({ centerUserId: '', nodes: [], edges: [] });
  });

  it('preserves unknown age and coordinates and normalizes partial links and forest summaries', async () => {
    const { service, read } = graph();
    read.mockResolvedValue({
      nodes: [null, { id: 'm', age: null, images: [null], x: 'bad', y: null }, {
        ...node('n'), x: -1, y: 0, z: 1, degree: 2.8, weightedDegree: 1.9, centrality: 0.3,
        forestMemberCount: 3.1, forestEdgeCount: 2
      }],
      edges: [null, { source: 'm', target: 'n' }, { source: 'm', target: 'n', weight: NaN },
        { source: 'm', target: 'n', affinityScore: 0.6 }],
      forests: [null, { componentId: 'first' }, { componentId: 'next', representativeUserId: 'n',
        representativeInitials: 'n', weightedDegree: 1.9, x: 1, y: 2, z: -1, radius: 5 }]
    });
    expect(await service.loadInitialGraph()).toMatchObject({
      nodes: [{ id: 'm', age: null, x: null, y: null, z: null, images: [], name: 'm', initials: 'M' },
        { x: -1, y: 0, z: 1, degree: 2, weightedDegree: 1.9, centrality: 0.3, forestMemberCount: 3, forestEdgeCount: 2 }],
      edges: [{ id: 'm:n', weight: 0.6, affinityScore: 0.6 }],
      forests: [{ representativeName: 'first', memberCount: 0, edgeCount: 0 },
        { representativeName: 'n', representativeInitials: 'N', weightedDegree: 1.9, x: 1, y: 2, z: -1, radius: 5 }]
    });
  });

  it('pages isolated members by forest level and bounds the last offset', async () => {
    const { service, read } = graph();
    read.mockResolvedValue({ ...snapshot, nodes: Array.from({ length: 33 }, (_, i) => node(String(i))), edges: [] });
    expect(await service.loadForests()).toMatchObject({ limit: 16, forestLevel: 0, maxForestLevel: 2 });
    expect(await service.loadForests(null, { forestLevel: 1 })).toMatchObject({ limit: 32, forestCount: 33 });
    expect(await service.loadForests(null, { forestLevel: 4, offset: 40 }))
      .toMatchObject({ limit: 33, offset: 33, forestLevel: 2, forests: [] });
  });

  it('returns only reachable edges within one to three hops and keeps isolated centers', async () => {
    const { service } = graph();
    const first = await service.loadNeighborhood(' a ', 0);
    expect(first).toMatchObject({ centerUserId: 'a', depth: 1, edges: [{ id: 'a:b' }] });
    expect(first.nodes.map(row => row.id)).toEqual(['a', 'b']);
    const all = await service.loadNeighborhood('a', 12);
    expect(all.depth).toBe(3);
    expect(all.nodes.map(row => row.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(await service.loadNeighborhood('e')).toMatchObject({ nodes: [{ id: 'e' }], edges: [] });
    expect(await service.loadNeighborhood('unknown')).toMatchObject({ nodes: [], edges: [] });
    expect(await service.loadTile(null, { z: 2.9, x: -1, y: 1, minWeight: 0.6 }))
      .toMatchObject({ z: 2, x: 0, y: 1, nodeCount: 5, edgeCount: 1, truncated: false });
  });

  it('distinguishes an absent snapshot, a failed read and cancellation while waiting', async () => {
    const { service, read, delay } = graph();
    delay.mockRejectedValueOnce(new Error('delay failed'));
    await expect(service.loadInitialGraph()).rejects.toThrow('delay failed');
    read.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('read failed'));
    await expect(service.loadInitialGraph()).rejects.toThrow('not bootstrapped');
    await expect(service.loadTile()).rejects.toThrow('read failed');
    const controller = new AbortController();
    const pending = service.loadInitialGraph(null, controller.signal);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    await expect(service.loadTile(null, {}, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect(read).toHaveBeenCalledTimes(4);
  });
});

describe('HTTP affinity graph', () => {
  it('loads one bounded graph view instead of fetching three independent versions', async () => {
    const { service, get, read } = graph(false);
    get.mockReturnValueOnce(of({ generatedAtIso, layoutVersion: 'layout', source: 'materialized', memberCount: 500, linkCount: 120,
      forestCount: 6, forests: [{ componentId: 'c', representativeName: 'Ada B', memberCount: 4, edgeCount: 3 }, { componentId: '' }],
      nodes: [node('a'), node('b'), { ...node('b'), name: 'Latest' }], edges: [edge('a', 'b', 0.4)] }));
    const data = await service.loadInitialGraph(' admin ');
    expect(get).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledWith(expect.stringMatching(/\/affinity-graph\/meta$/),
      { params: { adminUserId: 'admin', view: 'initial', limit: '20' } });
    expect(data).toMatchObject({ source: 'http', memberCount: 500, linkCount: 120, forestCount: 6,
      nodes: [{ id: 'a' }, { id: 'b', name: 'Latest' }],
      forests: [{ componentId: 'c', representativeInitials: 'AB', radius: 11 }] });
    expect(read).not.toHaveBeenCalled();
  });

  it('encodes member ids, omits empty filters', async () => {
    const { service, get } = graph(false);
    get.mockReturnValue(of(snapshot));
    expect(await service.loadForests()).toEqual(snapshot);
    await service.loadNeighborhood(' a/b ', 2, 'admin', { minWeight: 0, maxWeight: null });
    expect(get).toHaveBeenCalledWith(expect.stringMatching(/members\/a%2Fb\/neighborhood$/),
      { params: { adminUserId: 'admin', depth: '2', minWeight: '0' } });
    await service.loadTile(null, { x: 0, componentId: '  ', layoutVersion: ' v2 ' });
    expect(get).toHaveBeenLastCalledWith(expect.stringMatching(/\/tiles$/), { params: { x: '0', layoutVersion: 'v2' } });
  });

  it('rejects missing data and cancels in-flight reads', async () => {
    const { service, get } = graph(false);
    get.mockReturnValue(of(null));
    await expect(service.loadNeighborhood(null!)).rejects.toThrow('member id is required');
    expect(get).not.toHaveBeenCalled();
    await expect(service.loadInitialGraph()).rejects.toThrow('graph is unavailable');
    await expect(service.loadNeighborhood('a')).rejects.toThrow('neighborhood is unavailable');
    await expect(service.loadTile()).rejects.toThrow('tile is unavailable');
    await expect(service.loadForests()).rejects.toThrow('forests are unavailable');
    get.mockReturnValueOnce(EMPTY);
    await expect(service.loadTile()).rejects.toThrow('tile is unavailable');
    get.mockReturnValue(NEVER);
    const controller = new AbortController();
    const pending = service.loadTile(null, {}, controller.signal);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  });
});
