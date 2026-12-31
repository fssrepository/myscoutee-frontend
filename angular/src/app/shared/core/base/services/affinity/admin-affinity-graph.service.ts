import { TRANSPORT_ADAPTERS, HTTP_ADAPTER, LOCAL_ADAPTER } from '../../product-adapters';
import { Injectable, inject } from '@angular/core';

import {
  type AdminAffinityGraphDto,
  type AdminAffinityGraphEdgeDto,
  type AdminAffinityGraphForestDto,
  type AdminAffinityGraphForestsDto,
  type AdminAffinityGraphNeighborhoodDto,
  type AdminAffinityGraphNodeDto,
  type AdminAffinityGraphTileDto
} from '../../../contracts/administration/admin.interface';
import { BaseRouteModeService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/base-route-mode.service';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';

import { type AdminAffinityGraphRangeParams, type AdminAffinityGraphTileParams } from '../../../http/services/affinity/admin-affinity-graph.service';

export type { AdminAffinityGraphRangeParams, AdminAffinityGraphTileParams };

const ADMIN_AFFINITY_GRAPH_ROUTE = '/admin/affinity-graph';
const AFFINITY_GRAPH_FOREST_BASE_BUDGET = 16;
const AFFINITY_GRAPH_LABEL_KEYS = {
  graphView: 'admin.affinity.graph.view',
  clusterDetail: 'admin.affinity.graph.cluster.detail',
  clusterEyebrow: 'admin.affinity.graph.cluster.eyebrow',
  clusterViewLabel: 'admin.affinity.graph.cluster.view.label',
  clusterTitle: 'admin.affinity.graph.cluster.title',
  clusterIsolatedTitle: 'admin.affinity.graph.cluster.isolated.title',
  clusterExpandedKicker: 'admin.affinity.graph.cluster.expanded.kicker',
  clusterIsolatedKicker: 'admin.affinity.graph.cluster.isolated.kicker',
  clusterSummary: 'admin.affinity.graph.cluster.summary'
} as const;

@Injectable({
  providedIn: 'root'
})
export class AdminAffinityGraphService extends BaseRouteModeService {
  private readonly transportAdapters = inject(TRANSPORT_ADAPTERS);
  private readonly localService = this.transportAdapters.reference(LOCAL_ADAPTER.ADMIN_AFFINITY_GRAPH);
  private readonly httpService = this.transportAdapters.reference(HTTP_ADAPTER.ADMIN_AFFINITY_GRAPH);
  private readonly i18n = inject(I18nService);

  async loadInitialGraph(adminUserId?: string | null, signal?: AbortSignal): Promise<AdminAffinityGraphDto> {
    if (this.isLocalAffinityGraph()) {
      return this.demoSnapshot(undefined, signal, adminUserId);
    }
    const graph = await this.httpService.loadInitialGraph(adminUserId, AFFINITY_GRAPH_FOREST_BASE_BUDGET + 4, signal);
    return this.normalizeSnapshot({ ...graph, source: 'http' }, 'http');
  }

  async loadForests(adminUserId?: string | null, range?: AdminAffinityGraphRangeParams, signal?: AbortSignal): Promise<AdminAffinityGraphForestsDto> {
    if (!this.isLocalAffinityGraph()) {
      return await this.httpService.loadForests(adminUserId, range, signal);
    }
    const snapshot = await this.demoSnapshot(range, signal, adminUserId);
    const components = this.components(snapshot.nodes, snapshot.edges);
    const forests = components.map((component, index) => this.forestFromComponent(component, index));
    const page = this.forestPage(forests, range);
    return {
      generatedAtIso: snapshot.generatedAtIso,
      source: snapshot.source,
      layoutVersion: snapshot.layoutVersion,
      forestCount: forests.length,
      forestLevel: page.forestLevel,
      maxForestLevel: page.maxForestLevel,
      limit: page.limit,
      offset: page.offset,
      forests: page.forests
    };
  }

  async loadTile(adminUserId?: string | null, tile?: AdminAffinityGraphTileParams, signal?: AbortSignal): Promise<AdminAffinityGraphTileDto> {
    if (!this.isLocalAffinityGraph()) {
      return await this.httpService.loadTile(adminUserId, tile, signal);
    }
    const snapshot = await this.demoSnapshot(tile, signal, adminUserId);
    return {
      generatedAtIso: snapshot.generatedAtIso,
      source: snapshot.source,
      layoutVersion: snapshot.layoutVersion,
      z: Math.max(0, Math.trunc(Number(tile?.z ?? 0))),
      x: Math.max(0, Math.trunc(Number(tile?.x ?? 0))),
      y: Math.max(0, Math.trunc(Number(tile?.y ?? 0))),
      nodeCount: snapshot.nodes.length,
      edgeCount: snapshot.edges.length,
      truncated: false,
      nodes: snapshot.nodes,
      edges: snapshot.edges
    };
  }

  async loadNeighborhood(
    userId: string,
    depth?: number | null,
    adminUserId?: string | null,
    range?: AdminAffinityGraphRangeParams,
    signal?: AbortSignal
  ): Promise<AdminAffinityGraphNeighborhoodDto> {
    if (!this.isLocalAffinityGraph()) {
      return await this.httpService.loadNeighborhood(userId, depth, adminUserId, range, signal);
    }
    const snapshot = await this.demoSnapshot(range, signal, adminUserId);
    const normalizedUserId = `${userId ?? ''}`.trim();
    const boundedDepth = Math.max(1, Math.min(3, Math.trunc(Number(depth ?? 1))));
    const selectedIds = this.neighborhoodIds(snapshot.edges, normalizedUserId, boundedDepth);
    return {
      generatedAtIso: snapshot.generatedAtIso,
      source: snapshot.source,
      layoutVersion: snapshot.layoutVersion,
      centerUserId: normalizedUserId,
      depth: boundedDepth,
      nodes: snapshot.nodes.filter(node => selectedIds.has(node.id)),
      edges: snapshot.edges.filter(edge => selectedIds.has(edge.source) && selectedIds.has(edge.target))
    };
  }

  private isLocalAffinityGraph(): boolean {
    return this.isLocalRouteEnabled(ADMIN_AFFINITY_GRAPH_ROUTE);
  }

  private async demoSnapshot(
    range?: AdminAffinityGraphRangeParams | null,
    signal?: AbortSignal,
    adminUserId?: string | null
  ): Promise<AdminAffinityGraphDto> {
    const snapshot = await this.localService.readGraphSnapshot(adminUserId, signal);
    if (!snapshot) {
      throw new Error('Demo affinity graph snapshot is not bootstrapped.');
    }
    const graph = this.normalizeSnapshot(snapshot, 'demo');
    if (range) graph.edges = this.filterEdges(graph.edges, range);
    return graph;
  }

  private components(nodes: AdminAffinityGraphNodeDto[], edges: AdminAffinityGraphEdgeDto[]): AffinityGraphComponentGroup[] {
    const parent = new Map(nodes.map(node => [node.id, node.id]));
    const weights = new Map(nodes.map(node => [node.id, 0]));
    // Normalization has removed every link with an unknown endpoint.
    const find = (id: string): string => {
      while (parent.get(id) !== id) {
        const next = parent.get(parent.get(id)!)!;
        parent.set(id, next);
        id = next;
      }
      return id;
    };
    for (const { source, target, weight } of edges) {
      parent.set(find(target), find(source));
      weights.set(source, weights.get(source)! + weight);
      weights.set(target, weights.get(target)! + weight);
    }
    const groups = new Map<string, AffinityGraphComponentGroup>();
    for (const node of nodes) {
      const root = find(node.id);
      const group = groups.get(root);
      if (!group) {
        groups.set(root, { id: `c${groups.size}`, representative: node, memberCount: 1, edgeCount: 0, weightedDegree: 0 });
        continue;
      }
      group.memberCount++;
      const current = group.representative;
      const order = weights.get(current.id)! - weights.get(node.id)!
        || node.name.localeCompare(current.name) || node.id.localeCompare(current.id);
      if (order < 0) group.representative = node;
    }
    for (const edge of edges) {
      const group = groups.get(find(edge.source))!;
      group.edgeCount++;
      group.weightedDegree += edge.weight;
    }
    return [...groups.values()].sort((left, right) => right.memberCount - left.memberCount || left.id.localeCompare(right.id));
  }

  private forestFromComponent(component: AffinityGraphComponentGroup, index: number): AdminAffinityGraphForestDto {
    const { representative, memberCount } = component;
    const angle = index * 2.399963229728653;
    const distance = index === 0 ? 0 : 70 + Math.sqrt(index) * 42;
    return {
      componentId: component.id,
      representativeUserId: representative.id,
      representativeName: representative.name,
      representativeInitials: representative.initials,
      gender: representative.gender,
      memberCount,
      edgeCount: component.edgeCount,
      weightedDegree: this.round(component.weightedDegree),
      x: this.round(Math.cos(angle) * distance),
      y: this.round((index % 3 - 1) * 10),
      z: this.round(Math.sin(angle) * distance),
      radius: this.round(Math.max(3, Math.sqrt(memberCount) * 5.5))
    };
  }

  private forestPage(
    forests: AdminAffinityGraphForestDto[],
    params?: AdminAffinityGraphRangeParams | null
  ): {
    forests: AdminAffinityGraphForestDto[];
    forestLevel: number;
    maxForestLevel: number;
    limit: number;
    offset: number;
  } {
    const total = forests.length;
    const maxForestLevel = this.maxForestLevel(total);
    const forestLevel = Math.max(0, Math.min(maxForestLevel, Math.trunc(Number(params?.forestLevel ?? 0))));
    const levelLimit = Math.min(total, Math.max(1, AFFINITY_GRAPH_FOREST_BASE_BUDGET * (2 ** forestLevel)));
    const limit = Math.max(1, Math.min(total || 1, Math.trunc(Number(params?.limit ?? levelLimit))));
    const offset = Math.max(0, Math.min(total, Math.trunc(Number(params?.offset ?? 0))));
    return {
      forests: forests.slice(offset, offset + limit),
      forestLevel,
      maxForestLevel,
      limit,
      offset
    };
  }

  private maxForestLevel(totalCount: number): number {
    const total = Math.max(1, Math.trunc(Number(totalCount) || 1));
    return Math.max(0, Math.ceil(Math.log2(total / AFFINITY_GRAPH_FOREST_BASE_BUDGET)));
  }

  private neighborhoodIds(edges: AdminAffinityGraphEdgeDto[], userId: string, depth: number): Set<string> {
    const adjacency = new Map<string, string[]>();
    const connect = (from: string, to: string) => {
      const neighbors = adjacency.get(from);
      if (neighbors) neighbors.push(to);
      else adjacency.set(from, [to]);
    };
    for (const edge of edges) {
      connect(edge.source, edge.target);
      connect(edge.target, edge.source);
    }
    const selected = new Set([userId]);
    const queue = [userId];
    let head = 0;
    for (let level = 0; level < depth; level++) {
      const end = queue.length;
      while (head < end) {
        for (const id of adjacency.get(queue[head++]) ?? []) {
          if (selected.has(id)) continue;
          selected.add(id);
          queue.push(id);
        }
      }
    }
    return selected;
  }

  private filterEdges(edges: AdminAffinityGraphEdgeDto[], range?: AdminAffinityGraphRangeParams | null): AdminAffinityGraphEdgeDto[] {
    const minWeight = this.clamp(Number(range?.minWeight ?? 0), 0, 1);
    const maxWeight = this.clamp(Number(range?.maxWeight ?? 1), 0, 1);
    const min = Math.min(minWeight, maxWeight);
    const max = Math.max(minWeight, maxWeight);
    return edges.filter(edge => edge.weight >= min && edge.weight <= max);
  }

  private edgeKey(source: string, target: string): string {
    return source.localeCompare(target) <= 0 ? `${source}:${target}` : `${target}:${source}`;
  }

  private normalizeSnapshot(
    snapshot: AdminAffinityGraphDto | null | undefined,
    fallbackSource: 'demo' | 'http'
  ): AdminAffinityGraphDto {
    const nodes = Array.isArray(snapshot?.nodes) ? snapshot.nodes : [];
    const nodesById = new Map<string, AdminAffinityGraphNodeDto>();
    nodes.forEach(raw => {
      const node = this.normalizeNode(raw);
      if (node && (fallbackSource === 'http' || !nodesById.has(node.id))) nodesById.set(node.id, node);
    });
    const normalizedEdges = (Array.isArray(snapshot?.edges) ? snapshot.edges : [])
      .map(edge => this.normalizeEdge(edge))
      .filter((edge): edge is AdminAffinityGraphEdgeDto =>
        Boolean(edge && nodesById.has(edge.source) && nodesById.has(edge.target))
      );
    const normalizedForests = (Array.isArray(snapshot?.forests) ? snapshot.forests : [])
      .map(forest => this.normalizeForest(forest))
      .filter((forest): forest is AdminAffinityGraphForestDto => Boolean(forest));
    return {
      generatedAtIso: snapshot?.generatedAtIso ?? new Date().toISOString(),
      source: snapshot?.source ?? fallbackSource,
      layoutVersion: snapshot?.layoutVersion ?? `${fallbackSource}-${snapshot?.generatedAtIso ?? Date.now()}`,
      memberCount: this.positiveInteger(snapshot?.memberCount, nodesById.size),
      linkCount: this.positiveInteger(snapshot?.linkCount, normalizedEdges.length),
      componentCount: this.positiveInteger(snapshot?.componentCount ?? snapshot?.forestCount, normalizedForests.length),
      isolatedCount: this.positiveInteger(snapshot?.isolatedCount, 0),
      forestCount: this.positiveInteger(snapshot?.forestCount ?? snapshot?.componentCount, normalizedForests.length),
      forestLevel: this.positiveInteger(snapshot?.forestLevel, 0),
      maxForestLevel: this.positiveInteger(snapshot?.maxForestLevel, 0),
      maxZoom: this.positiveInteger(snapshot?.maxZoom, 0),
      labels: this.affinityGraphLabels(),
      nodes: [...nodesById.values()],
      edges: normalizedEdges,
      forests: normalizedForests
    };
  }

  private affinityGraphLabels(): Record<string, string> {
    return Object.fromEntries(
      Object.entries(AFFINITY_GRAPH_LABEL_KEYS).map(([labelKey, i18nKey]) => [
        labelKey,
        this.i18n.translate(i18nKey)
      ])
    );
  }

  private nodeNumber(value: number | null | undefined, integer = false): number | null {
    if (value == null) return null;
    const number = Number(value);
    if (!Number.isFinite(number)) return null;
    return integer ? Math.trunc(number) : number;
  }

  private normalizeNode(node: AdminAffinityGraphNodeDto | null | undefined): AdminAffinityGraphNodeDto | null {
    const id = `${node?.id ?? ''}`.trim();
    if (!id) {
      return null;
    }
    const images = (node?.images ?? []).map(image => `${image ?? ''}`.trim()).filter(Boolean);
    const image = `${node?.image ?? images[0] ?? ''}`.trim();
    return {
      ...node,
      id,
      name: `${node?.name ?? ''}`.trim() || id,
      initials: `${node?.initials ?? ''}`.trim().slice(0, 3).toUpperCase() || 'M',
      gender: node?.gender ?? null,
      city: node?.city ?? null,
      age: this.nodeNumber(node?.age, true),
      headline: node?.headline ?? null,
      traitLabel: node?.traitLabel ?? null,
      statusText: node?.statusText ?? null,
      profileStatus: node?.profileStatus ?? null,
      image: image || null,
      images,
      componentId: node?.componentId ?? null,
      x: this.nodeNumber(node?.x),
      y: this.nodeNumber(node?.y),
      z: this.nodeNumber(node?.z),
      degree: this.nodeNumber(node?.degree, true),
      weightedDegree: this.nodeNumber(node?.weightedDegree),
      centrality: this.nodeNumber(node?.centrality),
      forestMemberCount: this.nodeNumber(node?.forestMemberCount, true),
      forestEdgeCount: this.nodeNumber(node?.forestEdgeCount, true)
    };
  }

  private normalizeEdge(edge: AdminAffinityGraphEdgeDto | null | undefined): AdminAffinityGraphEdgeDto | null {
    const source = `${edge?.source ?? ''}`.trim();
    const target = `${edge?.target ?? ''}`.trim();
    if (!source || !target || source === target) {
      return null;
    }
    const weight = this.clamp(Number(edge?.weight ?? edge?.affinityScore ?? 0), 0, 1);
    if (weight <= 0) {
      return null;
    }
    return {
      id: `${edge?.id ?? this.edgeKey(source, target)}`.trim() || this.edgeKey(source, target),
      source,
      target,
      weight,
      affinityScore: Number.isFinite(Number(edge?.affinityScore)) ? Number(edge?.affinityScore) : weight,
      updatedDate: edge?.updatedDate ?? null
    };
  }

  private normalizeForest(forest: AdminAffinityGraphForestDto | null | undefined): AdminAffinityGraphForestDto | null {
    const componentId = `${forest?.componentId ?? ''}`.trim();
    if (!componentId) {
      return null;
    }
    const representativeUserId = `${forest?.representativeUserId ?? ''}`.trim();
    const representativeName = `${forest?.representativeName ?? ''}`.trim() || representativeUserId || componentId;
    const memberCount = Number.isFinite(Number(forest?.memberCount)) ? Math.max(0, Math.trunc(Number(forest?.memberCount))) : 0;
    const edgeCount = Number.isFinite(Number(forest?.edgeCount)) ? Math.max(0, Math.trunc(Number(forest?.edgeCount))) : 0;
    return {
      componentId,
      representativeUserId,
      representativeName,
      representativeInitials: `${forest?.representativeInitials ?? ''}`.trim().slice(0, 3).toUpperCase()
        || representativeName.split(/\s+/).map(part => part[0]).join('').slice(0, 3).toUpperCase(),
      gender: forest?.gender ?? null,
      memberCount,
      edgeCount,
      weightedDegree: Number.isFinite(Number(forest?.weightedDegree)) ? Number(forest?.weightedDegree) : 0,
      x: Number.isFinite(Number(forest?.x)) ? Number(forest?.x) : 0,
      y: Number.isFinite(Number(forest?.y)) ? Number(forest?.y) : 0,
      z: Number.isFinite(Number(forest?.z)) ? Number(forest?.z) : 0,
      radius: Number.isFinite(Number(forest?.radius)) ? Math.max(0, Number(forest?.radius)) : Math.max(3, Math.sqrt(memberCount) * 5.5)
    };
  }

  private clamp(value: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));
  }

  private positiveInteger(value: unknown, fallback: number): number {
    const numberValue = Number(value);
    if (!Number.isFinite(numberValue) || numberValue < 0) {
      return fallback;
    }
    return Math.trunc(numberValue);
  }

  private round(value: number): number {
    return Math.round(value * 1000) / 1000;
  }
}

interface AffinityGraphComponentGroup {
  id: string;
  representative: AdminAffinityGraphNodeDto;
  memberCount: number;
  edgeCount: number;
  weightedDegree: number;
}
