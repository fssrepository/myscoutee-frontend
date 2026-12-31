import { TestBed } from '@angular/core/testing';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import type { AdminAffinityGraphDto, AdminStatsDashboardDto } from '../../../../contracts/administration/admin.interface';
import { AdminStatsSeedBuilder } from '../../../seed/builders/admin/admin-stats-seed.builder';
import { LocalAdminStatsRepository } from './admin-stats.repository';

describe('LocalAdminStatsRepository', () => {
  const today = '2026-10-05T00:00:00Z';
  const date = (offset: number) => new Date(Date.parse(today) + offset * 86400000).toISOString();
  const user = (id: string, profileStatus = 'public') => ({ id, name: id, profileStatus, city: 'York', gender: 'man' });
  const graph = (edges: AdminAffinityGraphDto['edges']): AdminAffinityGraphDto => ({ edges, nodes: [], generatedAtIso: today, source: 'demo' });
  const table = () => ({ byId: {} as Record<string, unknown> });
  const setup = () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(today));
    const state = {
      users: table(), events: table(), assets: table(), userRates: table(), chatMessages: table(), activityMembers: table()
    };
    const template: AdminStatsDashboardDto = AdminStatsSeedBuilder.buildSeedDemoStatsSnapshot();
    const readIndexedDbTableEntry = vi.fn();
    const updateIndexedDbTableEntry = vi.fn();
    TestBed.configureTestingModule({ providers: [{ provide: WorkspaceLocalMemoryDb, useValue: {
      read: () => state, whenReady: async () => {}, readIndexedDbTableEntry, updateIndexedDbTableEntry
    } }] });
    return { state, template, repo: TestBed.inject(LocalAdminStatsRepository), readIndexedDbTableEntry, updateIndexedDbTableEntry };
  };
  afterEach(() => vi.useRealTimers());

  it('counts unique messages, events and active owners within the selected group and date', () => {
    const { state, template, repo } = setup();
    state.users.byId = {
      a: { ...user('a'), gender: 'woman', completion: 80 }, b: user('b', 'friends only'), c: user('c', 'onboarding'),
      d: user('d', 'inactive'), e: user('e', 'deleted'), admin: { ...user('admin'), admin: true },
      operator: { ...user('operator'), operator: true }, work: { ...user('work'), workspaceGroupId: 'work' }
    };
    const event = { id: 'event', creatorUserId: 'a', status: 'A', topics: ['Music', ''], startAtIso: today };
    state.events.byId = {
      copy: { ...event, startAtIso: date(-1) }, event, other: { ...event, creatorUserId: 'work' },
      old: { ...event, id: 'old', mode: 'Sport', status: 'C', startAtIso: date(-14) },
      legacy: { id: 'legacy', creatorUserId: 'b', startAtIso: date(-14) }
    };
    state.assets.byId = { a: { ownerUserId: 'a', createdAtIso: date(-13) }, b: { ownerUserId: 'b', createdAtIso: date(1) } };
    const message = { messageId: 'one', ownerUserId: 'a', sentAtIso: today };
    state.chatMessages.byId = {
      a: message, b: { ...message, ownerUserId: 'b' }, c: { ...message, messageId: 'old', sentAtIso: date(-15) },
      d: { ...message, ownerUserId: 'work', messageId: 'other' }
    };
    const rate = { fromUserId: 'a', toUserId: 'b', ownerUserId: 'a', rate: 3, scoreGiven: 6, scoreReceived: 4, createdAtIso: today };
    state.userRates.byId = {
      first: rate, second: { ...rate, scoreGiven: 8, updatedAtIso: today },
      old: { ...rate, ownerUserId: 'b', updatedAtIso: date(-20), scoreGiven: 0 },
      other: { ...rate, toUserId: 'work' }, missing: { ...rate, ownerUserId: null }
    };
    const result = repo.projectGroupSnapshot(template, null);
    expect(repo.groupForAdmin()).toBeNull();
    expect(result.kpis.find(k => k.key === 'active-profiles')?.value).toBe(2);
    expect(result.kpis.find(k => k.key === 'active-users')?.value).toBe(1);
    expect(result.topCities).toMatchObject([{ label: 'York', value: 5 }]);
    expect(result.topTopics).toMatchObject([{ label: 'Music', value: 2 }]);
    expect(result.eventTypes.map(type => type.label)).toEqual(['Casual', 'Sport']);
    expect(result.timeline).toHaveLength(14);
    expect(result.timeline[0]).toMatchObject({ dateKey: date(-13).slice(0, 10), assets: 1 });
    expect(result.timeline.at(-1)).toMatchObject({ dateKey: '2026-10-05', messages: 1, ratings: 2, activeUsers: 1, events: 1 });
    expect(result.graph.metrics.find(m => m.key === 'gender-female-to-male')?.valueLabel).toBe('7.0');
    expect(result.graph.timeline.at(-1)).toMatchObject({ activeEdges: 1, newEdges: 0, recurringEdges: 1 });
  });

  it('places edges on UTC days, keeping the inclusive 30-day window and excluding future events', () => {
    const { state, template, repo } = setup();
    state.users.byId = { a: user('a'), b: user('b'), c: user('c'), d: user('d') };
    const result = repo.projectGroupSnapshot(template, null, graph([
      { id: 'one', source: 'a', target: 'b', weight: 2, updatedDate: date(-30) },
      { id: 'two', source: 'b', target: 'c', weight: 4, updatedDate: date(-31) },
      { id: 'three', source: 'c', target: 'd', weight: 8, updatedDate: '2026-10-04T22:00:00-02:00' },
      { id: 'future', source: 'a', target: 'c', weight: 5, updatedDate: date(1) },
      { id: 'unknown', source: 'b', target: 'd', weight: 5 },
      { id: 'outside', source: 'd', target: 'other', weight: 5, updatedDate: today }
    ]));
    expect(result.graph.timeline.at(-2)).toMatchObject({ activeEdges: 2, newEdges: 0, weakTies: 1, networkQuality: 30 });
    expect(result.graph.timeline.at(-1)).toMatchObject({ activeEdges: 2, newEdges: 1, weakTies: 1, networkQuality: 50 });
  });

  it('rejects a missing snapshot and keeps completed graph days on refresh', async () => {
    const { repo, template, readIndexedDbTableEntry, updateIndexedDbTableEntry } = setup();
    await repo.whenReady();
    await expect(repo.refreshGroup('missing', null)).rejects.toThrow('not bootstrapped');
    const saved = { ...template.graph.timeline[0], dateKey: date(-1).slice(0, 10), activeEdges: 42 };
    const snapshot = { ...template, projectionSource: 'local-records-v1', graph: { ...template.graph, timeline: [saved] } };
    readIndexedDbTableEntry.mockResolvedValue(snapshot);
    updateIndexedDbTableEntry.mockImplementation(async (_key, update) => update(snapshot));
    await repo.refreshGroup(null, null);
    const result = await updateIndexedDbTableEntry.mock.results[0].value;
    expect(result.graph.timeline.at(-2)).toEqual(saved);
    expect(result.graph.timeline.at(-1).activeEdges).toBe(0);
  });

  it('handles encounters, invited members and custom graph counters without mixing group profiles', () => {
    const { state, template, repo } = setup();
    state.users.byId = {
      a: user('a'), b: user('b'), c: user('c'), d: { id: 'd' }, x: { ...user('x'), workspaceGroupId: 'work' }
    };
    const rate = { fromUserId: 'b', toUserId: 'a', ownerUserId: 'a', rate: 1, updatedAtIso: today };
    state.userRates.byId = {
      met: { ...rate, displayDirection: 'met', bridgeCount: 2 },
      outside: { ...rate, fromUserId: 'c', socialContext: 'separated-friends', bridgeUserId: 'b' },
      friends: { ...rate, fromUserId: 'd', socialContext: 'friends-in-common' },
      plain: { ...rate, toUserId: 'c' }
    };
    const member = { ownerType: 'event', ownerId: 'match', userId: 'a', status: 'accepted' };
    state.activityMembers.byId = {
      a: { ...member, metAtIso: today }, b: { ...member, userId: 'b', actionAtIso: date(-1), invitedByUserId: 'c' },
      c: { ...member, userId: 'c', invitedByUserId: 'd', metAtIso: today },
      d: { ...member, userId: 'd', status: 'pending', invitedByUserId: 'a', updatedAtIso: today },
      outside: { ...member, userId: 'x' }, ignored: { ...member, ownerType: 'asset' }
    };
    for (const key of ['custom', 'gender-missing']) template.graph.metrics.push({ ...template.graph.metrics[0], key });
    template.graph.signals.push({ ...template.graph.signals[0], key: 'custom' });
    const result = repo.projectGroupSnapshot(template, null);
    expect(result.graph.metrics.find(m => m.key === 'graph-users')?.value).toBe(4);
    expect(result.graph.metrics.slice(-2).map(m => m.valueLabel)).toEqual(['0', '0.0']);
    expect(result.graph.signals.at(-1)?.value).toBe(0);
    expect(result.graph.timeline.at(-1)?.activeEdges).toBe(5);
  });

  it('limits event pair generation to the first 60 accepted members', () => {
    const { state, template, repo } = setup();
    for (let i = 0; i < 61; i++) {
      const id = String(i);
      state.users.byId[id] = user(id);
      state.activityMembers.byId[id] = { userId: id, ownerId: 'e', ownerType: 'event', status: 'accepted' };
    }
    const result = repo.projectGroupSnapshot(template, null);
    expect(result.graph.insightKey).toBe('stats.graph.insight.cliques');
    expect(result.graph.metrics.find(m => m.key === 'graph-edges')?.value).toBe(60 * 59 / 2);
    expect(result.graph.timeline.at(-1)?.activeEdges).toBe(0);
  });

  it('distinguishes disconnected pairs, strong and weak stars, and connected communities', () => {
    const { state, template, repo } = setup();
    const nodes = Array.from({ length: 10 }, (_, i) => String(i));
    for (const id of nodes) state.users.byId[id] = user(id);
    const link = (a: number, b: number, weight: number) => ({
      id: a + '-' + b, source: nodes[a], target: nodes[b], weight, updatedDate: today
    });
    const stats = (edges: AdminAffinityGraphDto['edges']) => repo.projectGroupSnapshot(template, null, graph(edges)).graph;
    const pairs = [0, 2, 4, 6, 8].map(i => link(i, i + 1, 5));
    const star = nodes.slice(1).map((_, i) => link(0, i + 1, 8));
    expect(stats(pairs).insightKey).toBe('stats.graph.insight.fragmented');
    expect(stats(star).insightKey).toBe('stats.graph.insight.closed');
    expect(stats(star.map(edge => ({ ...edge, weight: 2 }))).insightKey).toBe('stats.graph.insight.bridge-risk');
    const dense = stats([...pairs, ...star.map(edge => ({ ...edge, weight: 1 }))]);
    expect(dense.insightKey).toBe('stats.graph.insight.cliques');
    state.users.byId['0'] = { id: '0' };
    const connected = stats([
      link(0, 1, 8), link(0, 2, 8), link(0, 3, 8), link(0, 4, 2),
      link(5, 6, 8), link(5, 7, 8), link(5, 8, 8), link(5, 9, 2), link(0, 5, 1)
    ]);
    expect(connected.bridgeUsers.length).toBeGreaterThan(1);
    expect(connected.insightKey).toBe('stats.graph.insight.healthy');
    expect(connected.bridgeUsers.map(user => user.label)).toContain('0');
    const network = [...star, link(1, 2, 2), link(3, 4, 2)];
    expect(stats([...network, ...network, ...network]).healthLabelKey).toBe('stats.graph.health.good');
    expect(stats(network).healthLabelKey).toBe('stats.graph.health.watch');
  });
});
