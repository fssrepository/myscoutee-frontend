import { TestBed } from '@angular/core/testing';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import { APP_INDEXED_DB_KEYS } from '../../../../common/product-storage';
import { LocalAdminAffinityGraphRepository } from '../../../source/repositories/affinity/admin-affinity-graph.repository';
import { SeedUsersRepository } from '../accounts/users-seed.repository';
import { SeedAdminBootstrapRepository } from './admin-bootstrap-seed.repository';
import { AdminProfileSeedBuilder, AdminMonitoringSeedBuilder, AdminNotificationsSeedBuilder } from '../../builders/admin';

describe('SeedAdminBootstrapRepository', () => {
  function setup() {
    const users = new Map<string, Record<string, unknown>>();
    const upsertUser = vi.fn(async user => users.set(user.id, user));
    const entries = new Map<string, unknown>();
    const readIndexedDbTableEntry = vi.fn(async (key: string) => entries.get(key));
    const writeIndexedDbTableEntry = vi.fn(async (key: string, value: unknown) => entries.set(key, value));
    const memory = {
      events: { byId: {} }, assets: { byId: {} }, chatMessages: { byId: {} }, activityMembers: { byId: {} },
      users: { ids: [] as string[], byId: {} as Record<string, unknown> },
      userRates: { ids: [] as string[], byId: {} as Record<string, unknown> }
    };
    TestBed.configureTestingModule({ providers: [
      { provide: SeedUsersRepository, useValue: { queryUserById: (id: string) => users.get(id), upsertUser } },
      { provide: WorkspaceLocalMemoryDb, useValue: {
        readIndexedDbTableEntry, writeIndexedDbTableEntry,
        updateIndexedDbTableEntry: async (key: string, update: (value: unknown) => unknown) => {
          const next = update(entries.get(key));
          entries.set(key, next);
          return next;
        },
        read: () => memory, whenReady: async () => {}
      } }
    ] });
    return { users, upsertUser, memory, entries, readIndexedDbTableEntry, writeIndexedDbTableEntry,
      seed: TestBed.inject(SeedAdminBootstrapRepository), graph: TestBed.inject(LocalAdminAffinityGraphRepository) };
  }

  it('preserves supplied images and never treats absent photos as legacy links', () => {
    const images = ['custom.jpg'];
    const user = AdminProfileSeedBuilder.buildDemoAdminUser({ id: 'admin', name: 'Admin', initials: 'A', images });
    expect(user.images).toEqual(images);
    expect(user.images).not.toBe(images);
    const fallback = AdminProfileSeedBuilder.buildDemoAdminUser({ id: 'admin-noel', name: 'Noel', initials: 'N' });
    expect(fallback.images).toEqual(AdminProfileSeedBuilder.demoAdminImages('admin-noel'));
    expect(AdminProfileSeedBuilder.isLegacyDemoAdminImage(null)).toBe(false);
  });

  it('repairs missing and legacy admin fields and preserves custom profile photos', async () => {
    const { users, upsertUser, seed } = setup();
    users.set('admin-demo-ava', { id: 'admin-demo-ava', admin: true, hostTier: 'Admin' });
    users.set('admin-demo-noel', { id: 'admin-demo-noel', admin: true, city: 'York', images: ['custom.jpg'] });
    await seed.seedDemoAdminUsers();
    const ava = users.get('admin-demo-ava')!;
    const noel = users.get('admin-demo-noel')!;
    expect(ava['images']).toHaveLength(1);
    expect(ava['city']).toBeTruthy();
    expect(noel).toMatchObject({ hostTier: 'Admin', city: 'York', images: ['custom.jpg'] });
    upsertUser.mockClear();
    await seed.seedDemoAdminUsers();
    expect(upsertUser).not.toHaveBeenCalled();
    ava['images'] = ['https://picsum.photos/seed/admin-ava-moderation'];
    noel['admin'] = false;
    await seed.seedDemoAdminUsers();
    expect(upsertUser).toHaveBeenCalledTimes(2);
    expect(users.get('admin-demo-ava')!['images']).not.toEqual(ava['images']);
    expect(users.get('admin-demo-noel')).toMatchObject({ admin: true, images: ['custom.jpg'] });
  });

  it('counts failures once per rule, keeps existing badges and skips absent admins', async () => {
    const { users, upsertUser, seed } = setup();
    users.set('admin-demo-ava', { id: 'admin-demo-ava' });
    const notificationCenter = AdminNotificationsSeedBuilder.buildDefaultNotificationCenter();
    const monitoring = AdminMonitoringSeedBuilder.buildDefaultMonitoringState();
    const [first, second, third] = notificationCenter.rules;
    first.runState.currentStatus = 'FAILED';
    first.runState.lastRunStatus = 'error';
    second.runState.lastRunStatus = 'missed';
    Reflect.deleteProperty(third, 'runState');
    notificationCenter.rules = [first, second, third];
    const [category] = monitoring.categories;
    const [node] = category.nodes;
    const [metric] = node.metrics;
    node.metrics = [
      { ...metric, key: 'jobs', value: 3, status: 'alert' },
      { ...metric, key: 'errors', value: 2, status: 'ok' },
      { ...metric, key: 'failed', value: 0, status: 'ok' },
      { ...metric, key: 'backlog', labelKey: 'hibak', value: -1, status: 'ok' },
      { ...metric, key: 'active', labelKey: 'active', value: 28, status: 'ok' }
    ];
    category.nodes = [node, { ...node, metrics: [] }];
    Reflect.deleteProperty(category.nodes[1], 'metrics');
    monitoring.categories = [category, { ...category }];
    Reflect.deleteProperty(monitoring.categories[1], 'nodes');
    await seed.seedDemoAdminMenuCounters({ notificationCenter, monitoring });
    expect(users.get('admin-demo-ava')).toMatchObject({ activities: { adminJobs: 2, adminMetrics: 5, chats: 0 } });
    await seed.seedDemoAdminMenuCounters({ notificationCenter, monitoring });
    expect(upsertUser).toHaveBeenCalledOnce();
    Reflect.deleteProperty(notificationCenter, 'rules');
    Reflect.deleteProperty(monitoring, 'categories');
    await seed.seedDemoAdminMenuCounters({ notificationCenter, monitoring });
    expect(users.get('admin-demo-ava')).toMatchObject({ activities: { adminJobs: 0, adminMetrics: 0 } });
    await seed.seedDemoAdminSupport();
    expect(upsertUser).toHaveBeenCalledTimes(2);
  });

  it('backfills missing product snapshots without replacing existing settings or rereading graphs', async () => {
    const { seed, entries, readIndexedDbTableEntry, users } = setup();
    users.set('u1', { id: 'u1', images: [' ', 'avatar.jpg'] });
    const existing = AdminNotificationsSeedBuilder.buildDefaultNotificationCenter();
    existing.rules[0].enabled = false;
    entries.set(APP_INDEXED_DB_KEYS.adminNotificationRules, existing);
    entries.set(APP_INDEXED_DB_KEYS.adminMonitoring, { generatedAtIso: 'retained' });
    const result = await seed.seedDemoAdminStores();
    expect(result.notificationCenter.rules[0].enabled).toBe(false);
    expect(result.notificationCenter).toHaveProperty('baseGroups.myscoutee-community.rules');
    expect(result.monitoring).toMatchObject({ generatedAtIso: 'retained' });
    expect(result.monitoring).toHaveProperty('baseGroups.myscoutee-work.categories');
    await seed.buildAndWriteAffinityGraphSnapshot();
    expect(readIndexedDbTableEntry).not.toHaveBeenCalledWith(APP_INDEXED_DB_KEYS.adminAffinityGraph);
    expect(entries.get(APP_INDEXED_DB_KEYS.adminStats)).toHaveProperty('baseGroups.myscoutee-work.graph.timeline');
  });

  it('builds scoped graphs with the strongest pair rating, including incomplete legacy profiles', async () => {
    const { memory, graph } = setup();
    memory.users.byId = {
      a: { id: 'a', name: 'Alex Turner', profileStatus: 'public', images: [null, ' photo '] },
      b: { id: 'b', initials: 'bob', profileStatus: 'friends only' },
      c: { id: 'c', profileStatus: 'public' },
      admin: { id: 'admin-demo-legacy', profileStatus: 'public' },
      invalid: { id: 'invalid' },
      other: { id: 'other', workspaceGroupId: 'other' }
    };
    memory.users.ids = [...Object.keys(memory.users.byId), 'missing'];
    const pair = { fromUserId: 'a', toUserId: 'b', rate: 3 };
    memory.userRates.byId = {
      empty: {}, incomplete: { fromUserId: 'a' }, same: { ...pair, toUserId: 'a' },
      excluded: { ...pair, rate: 10, aggregated: true }, zero: { ...pair, rate: 0 },
      original: { ...pair, createdAtIso: 'created' }, weaker: { ...pair, rate: 1 },
      reverse: { fromUserId: 'b', toUserId: 'a', scoreGiven: 9, happenedAtIso: 'met' },
      unknown: { ...pair, toUserId: 'c' }
    };
    memory.userRates.ids = [...Object.keys(memory.userRates.byId), 'missing'];
    expect(await graph.readGraphSnapshot()).toBeNull();
    expect(await graph.readGraphSnapshot('other')).toBeNull();
    const snapshot = await graph.buildAndWriteGraphSnapshot();
    expect(snapshot.nodes).toMatchObject([
      { id: 'a', name: 'Alex Turner', initials: 'AT', image: 'photo', age: null },
      { id: 'b', name: 'bob', initials: 'BOB' }, { id: 'c', name: 'c', initials: 'M' }
    ]);
    expect(snapshot.edges).toMatchObject([
      { id: 'a:b', weight: 0.9, updatedDate: 'met' },
      { id: 'a:c', weight: 0.3, updatedDate: null }
    ]);
    expect(await graph.readGraphSnapshot('a')).toEqual(snapshot);
    expect(await graph.readGraphSnapshot('other')).toBeNull();
  });
});
