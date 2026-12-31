import { BootstrapProcessService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/bootstrap.service';
import { EVENTS_TABLE_NAME } from '../../../source/entity/events/event.entity';
import { FEEDBACK_STATES_TABLE_NAME } from '../../../source/entity/feedback/feedback.entity';
import { EVENT_TICKETS_TABLE_NAME } from '../../../source/entity/events/event-ticket.entity';
import { CHATS_TABLE_NAME } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/chat/chat.entity';
import { CONTACTS_TABLE_NAME } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/accounts/profile.entity';
import { PROFILE_EXPERIENCES_TABLE_NAME } from '../../../source/entity/accounts/workspace-profile.entity';
import { HELP_CENTER_TABLE_NAME } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/content/content.entity';
import { IDEA_POSTS_TABLE_NAME } from '../../../source/entity/content/idea-posts.entity';
import { SHARE_TOKENS_TABLE_NAME } from '../../../source/entity/content/sharing.entity';
import { USER_FILTER_PREFERENCES_TABLE_NAME, USER_RATES_TABLE_NAME } from '../../../source/entity/affinity/rate.entity';
import { NOTIFICATIONS_TABLE_NAME } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/notifications/notification.entity';
import { USERS_TABLE_NAME } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/accounts/user.entity';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';

import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import { appMemoryDbStorageKey, demoActiveUserStorageKey, scopedSessionStorageKey } from '@fssrepository/myscoutee-base/app/shared/core/common/storage-scope';
import { APP_INDEXED_DB_KEYS } from '../../../../common/product-storage';
import type { IdeaPostDto } from '../../../../contracts/content/publishing.interface';
import type { ActivityEventRecord } from '../../../../contracts/common/activity.interface';
import { ACTIVITY_MEMBERS_TABLE_NAME, ACTIVITY_RESOURCES_TABLE_NAME } from '../../../source/entity/common/activity.entity';
import { ASSETS_TABLE_NAME } from '../../../source/entity/assets/asset.entity';

import {
  SeedAdminBootstrapRepository,
  SeedDemoBootstrapService,
  SeedEventsRepository,
  SeedOperatorRegistryRepository,
  SeedUsersRatingsRepository,
  SeedUsersRepository
} from '../..';
import { LocalAdminAffinityGraphRepository } from '../../../source/repositories/affinity/admin-affinity-graph.repository';
import { WorkspaceHelpSeedRepository } from '../../repositories/help/workspace-help-center-seed.repository';
import { SeedActivityMembersRepository } from '../../repositories/events/activity-members-seed.repository';
import { SeedOperatorRegistryBuilder } from '../../builders/operator/operator-registry-seed.builder';
import { LocalOperatorRegistryMapper } from '../../../source/mappers/operator/operator-registry.mapper';
import { LocalOperatorRegistryRepository } from '../../../source/repositories/operator/operator-registry.repository';
import { LocalOperatorRegistryService } from '../../../source/services/operator/operator-registry.service';
import { WorkspaceNotificationsRepository } from '../../../source/repositories/notifications/workspace-notifications.repository';
import { LocalLandingContentService } from '../../../source/services/content/landing-content.service';

describe('Demo bootstrap seeding', () => {
  let memoryDb: WorkspaceLocalMemoryDb;

  beforeEach(async () => {
    TestBed.configureTestingModule({});
    // These tests verify seeded state/progress, not browser animation timing.
    vi.spyOn(TestBed.inject(BootstrapProcessService), 'waitForUiYield').mockResolvedValue();
    memoryDb = TestBed.inject(WorkspaceLocalMemoryDb);
    await memoryDb.resetStorage();
    const persisted=new Map<string,unknown>();
    vi.spyOn(memoryDb,'readIndexedDbTableEntry').mockImplementation(async <T>(key:string)=>structuredClone(persisted.get(key)??null) as T|null);
    vi.spyOn(memoryDb,'writeIndexedDbTableEntry').mockImplementation(async (key,value)=>{persisted.set(key,structuredClone(value));});
    vi.spyOn(memoryDb,'deleteIndexedDbTableEntry').mockImplementation(async key=>{persisted.delete(key);});
    vi.spyOn(memoryDb, 'flushToIndexedDb').mockImplementation(async () => {
      for (const [key, value] of Object.entries(memoryDb.read())) {
        persisted.set(key, structuredClone(value));
      }
    });
    vi.spyOn(memoryDb,'updateIndexedDbTableEntry').mockImplementation(async <T>(key:string,update:(value:T|null)=>T)=>{
      const next=update(await memoryDb.readIndexedDbTableEntry<T>(key));await memoryDb.writeIndexedDbTableEntry(key,next);return next;
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.removeItem(scopedSessionStorageKey('http'));
    TestBed.resetTestingModule();
  });

  it('seeds background job configuration for a member and preserves it when admin opens', async () => {
    const entries = new Map<string, unknown>();
    vi.spyOn(memoryDb, 'readIndexedDbTableEntry').mockImplementation(async <T>(key: string) =>
      structuredClone(entries.get(key) ?? null) as T | null);
    vi.spyOn(memoryDb, 'writeIndexedDbTableEntry').mockImplementation(async (key, value) => {
      entries.set(key, structuredClone(value));
    });
    const bootstrap = TestBed.inject(SeedDemoBootstrapService);
    await bootstrap.ensureDemoSelectorReady('member');
    const state: any = await memoryDb.readIndexedDbTableEntry(APP_INDEXED_DB_KEYS.adminNotificationRules);
    expect(state.rules.some((rule: any) => rule.ruleKey === 'event-checkout-basket-purge')).toBe(true);
    const purge = state.rules.find((rule: any) => rule.ruleKey === 'event-checkout-basket-purge');
    purge.enabled = false;
    purge.runState.lastRunCount = 7;
    await memoryDb.writeIndexedDbTableEntry(APP_INDEXED_DB_KEYS.adminNotificationRules, state);
    await TestBed.inject(SeedAdminBootstrapRepository).seedDemoAdminStores();
    const retained: any = await memoryDb.readIndexedDbTableEntry(APP_INDEXED_DB_KEYS.adminNotificationRules);
    expect(retained).toEqual(state);
  });

  it('keeps bulk event handoffs equivalent to per-user event queries', () => {
    const usersSeed = TestBed.inject(SeedUsersRepository);
    const eventsSeed = TestBed.inject(SeedEventsRepository);
    const userIds = usersSeed.seedDefaults()
      .map(user => user.id)
      .filter(Boolean)
      .slice(0, 8);
    eventsSeed.seedDefaults();

    const itemsByUserId = eventsSeed.queryItemsByUsers(userIds);

    for (const userId of userIds) {
      expect(signatures(itemsByUserId.get(userId) ?? [])).toEqual(
        signatures(eventsSeed.queryItemsByUser(userId))
      );
    }
  });

  it('flushes member bootstrap tables per step without a broad IndexedDB flush', async () => {
    const bootstrap = TestBed.inject(SeedDemoBootstrapService);
    const tableWriteSpy = vi.spyOn(memoryDb, 'writeIndexedDbTableEntry');
    const broadFlushSpy = vi.spyOn(memoryDb, 'flushToIndexedDb');

    await bootstrap.ensureDemoSelectorReady('member');

    const flushedTables = tableWriteSpy.mock.calls.map(([tableName]: [string, unknown]) => tableName);
    expect(broadFlushSpy).not.toHaveBeenCalled();
    expect(flushedTables).not.toContain(HELP_CENTER_TABLE_NAME);
    expect(flushedTables).not.toContain(IDEA_POSTS_TABLE_NAME);
    expect(flushedTables).toContain(CHATS_TABLE_NAME);
    expect(flushedTables).toContain(USERS_TABLE_NAME);
    expect(flushedTables).toContain(CONTACTS_TABLE_NAME);
    expect(flushedTables).toContain(PROFILE_EXPERIENCES_TABLE_NAME);
    expect(flushedTables).not.toContain(FEEDBACK_STATES_TABLE_NAME);
    expect(flushedTables).toContain(USER_RATES_TABLE_NAME);
    expect(flushedTables).toContain(ACTIVITY_MEMBERS_TABLE_NAME);
    expect(flushedTables).toContain(EVENTS_TABLE_NAME);
    expect(flushedTables).toContain(EVENT_TICKETS_TABLE_NAME);
    expect(flushedTables).toContain(ACTIVITY_RESOURCES_TABLE_NAME);
    expect(flushedTables).toContain(ASSETS_TABLE_NAME);
    expect(flushedTables.filter(tableName => tableName === EVENTS_TABLE_NAME).length).toBe(3);
    expect(flushedTables.lastIndexOf(EVENTS_TABLE_NAME)).toBeGreaterThan(flushedTables.indexOf(ACTIVITY_MEMBERS_TABLE_NAME));
    expect(flushedTables.filter(tableName => tableName === ASSETS_TABLE_NAME).length).toBe(1);
    expect(flushedTables.indexOf(ASSETS_TABLE_NAME)).toBeGreaterThan(flushedTables.indexOf(ACTIVITY_RESOURCES_TABLE_NAME));
  });

  it('finishes empty sessions without preparing a selector or writing a user', async () => {
    const bootstrap = TestBed.inject(SeedDemoBootstrapService);
    const report = vi.fn();
    await bootstrap.ensureUserReady(' ', 'admin', report);
    await bootstrap.ensureUserSessionReady('', report);
    expect(report).toHaveBeenCalledTimes(2);
    expect(report).toHaveBeenLastCalledWith(expect.objectContaining({ percent: 100 }));
    expect(memoryDb.writeIndexedDbTableEntry).not.toHaveBeenCalled();
  });

  it('persists new filter preferences on direct session preparation without a feedback roster', async () => {
    const bootstrap = TestBed.inject(SeedDemoBootstrapService);
    const users = TestBed.inject(SeedUsersRepository);
    const [user] = users.seedDefaults();
    vi.spyOn(users, 'seedDefaults').mockReturnValue([]);
    await bootstrap.ensureUserSessionReady(user.id);
    expect(await memoryDb.readIndexedDbTableEntry(USER_FILTER_PREFERENCES_TABLE_NAME))
      .toMatchObject({ byId: { [user.id]: expect.any(Object) } });
    expect(memoryDb.writeIndexedDbTableEntry).not.toHaveBeenCalledWith(FEEDBACK_STATES_TABLE_NAME, expect.anything());
  });

  it('does not rewrite unchanged collections or pass empty owner filters when no user is seeded', async () => {
    const bootstrap = TestBed.inject(SeedDemoBootstrapService);
    vi.spyOn(bootstrap['usersSeed'], 'seedDefaults').mockReturnValue([]);
    vi.spyOn(bootstrap['eventsSeed'], 'seedDefaults').mockReturnValue(false);
    vi.spyOn(bootstrap['eventTicketsSeed'], 'seedDefaults').mockReturnValue(false);
    vi.spyOn(bootstrap['communityGroupsSeed'], 'seedDefaults').mockReturnValue(false);
    vi.spyOn(bootstrap['campaignsSeed'], 'seedDefaults').mockReturnValue(false);
    vi.spyOn(bootstrap['serviceOfferingsSeed'], 'seedDefaults').mockReturnValue(false);
    vi.spyOn(bootstrap['communityCasesSeed'], 'seedDefaults').mockReturnValue(false);
    vi.spyOn(bootstrap['communityAnnouncementsSeed'], 'seedDefaults').mockReturnValue(false);
    // Payment fixtures require the account and asset records intentionally omitted in this test.
    vi.spyOn(bootstrap['paymentsSeed'], 'seedDefaults').mockImplementation(() => {});
    const assets = vi.spyOn(bootstrap['assetsSeed'], 'seedDefaults').mockReturnValue(new Map());
    await bootstrap.ensureDemoSelectorReady();
    expect(assets).toHaveBeenCalledExactlyOnceWith(undefined, []);
    expect(memoryDb.writeIndexedDbTableEntry).not.toHaveBeenCalledWith(EVENT_TICKETS_TABLE_NAME, expect.anything());
    expect(memoryDb.writeIndexedDbTableEntry).not.toHaveBeenCalledWith('communityAnnouncements', expect.anything());
  });

  it('seeds feedback state for a selected demo session without rewriting events', async () => {
    const bootstrap = TestBed.inject(SeedDemoBootstrapService);
    const tableWriteSpy = vi.spyOn(memoryDb, 'writeIndexedDbTableEntry');

    await bootstrap.ensureDemoSelectorReady('member');
    const eventsBefore = memoryDb.read()[EVENTS_TABLE_NAME];
    const eventIdsBefore = [...eventsBefore.ids];
    const eventRecordsBefore = JSON.stringify(eventsBefore.byId);
    tableWriteSpy.mockClear();

    await bootstrap.ensureUserReady('u3', 'member');

    const state = memoryDb.read();
    const flushedTables = tableWriteSpy.mock.calls.map(([tableName]: [string, unknown]) => tableName);
    expect(flushedTables).toContain(FEEDBACK_STATES_TABLE_NAME);
    expect(flushedTables).toContain(NOTIFICATIONS_TABLE_NAME);
    expect(flushedTables).toContain(USERS_TABLE_NAME);
    expect(flushedTables).not.toContain(EVENTS_TABLE_NAME);
    expect(state[FEEDBACK_STATES_TABLE_NAME].ids.length).toBeGreaterThan(0);
    expect(state[NOTIFICATIONS_TABLE_NAME].idsByRecipientUserId['u3']?.length).toBe(33);
    expect(state[USERS_TABLE_NAME].byId['u3']?.activities.notifications).toBe(25);
    const owned = Object.values(state[ASSETS_TABLE_NAME].byId).filter(asset => asset.ownerUserId === 'u3');
    const pending = owned.flatMap(asset => asset.requests).filter(request =>
      request.recordStatus !== 'D' && request.status === 'pending' && request.requestKind !== 'manual');
    const counts = state[USERS_TABLE_NAME].byId['u3'].activities.asset!;
    expect(counts.cars! + counts.accommodation! + counts.supplies!).toBe(owned.length);
    expect(counts.carsPending! + counts.accommodationPending! + counts.suppliesPending!).toBe(pending.length);
    expect(state[EVENTS_TABLE_NAME].ids).toEqual(eventIdsBefore);
    expect(JSON.stringify(state[EVENTS_TABLE_NAME].byId)).toBe(eventRecordsBefore);
  });

  it('keeps the local member badge in sync when reopening a partially read demo inbox', async () => {
    const bootstrap = TestBed.inject(SeedDemoBootstrapService);
    const inbox = TestBed.inject(WorkspaceNotificationsRepository);
    await bootstrap.ensureDemoSelectorReady('member');
    await bootstrap.ensureUserReady('u3', 'member');
    const before = inbox.unreadCount('u3');
    const ids = memoryDb.read()[NOTIFICATIONS_TABLE_NAME].idsByRecipientUserId['u3'];
    const unread = ids.find(id => inbox.isUnread('u3', id));
    expect(unread).toBeDefined();
    inbox.markRead('u3', unread!);

    await bootstrap.ensureUserReady('u3', 'member');
    expect(inbox.unreadCount('u3')).toBe(before - 1);
    expect(memoryDb.read()[USERS_TABLE_NAME].byId['u3'].activities.notifications).toBe(before - 1);
  });

  it('seeds common collections and admin users for the admin selector without workspace data', async () => {
    const bootstrap = TestBed.inject(SeedDemoBootstrapService);

    await bootstrap.ensureDemoSelectorReady('admin');

    const state = memoryDb.tables();
    expect(state[USERS_TABLE_NAME].ids).toContain('u1');
    expect(state[USERS_TABLE_NAME].ids).toContain('admin-demo-ava');
    expect(state[USERS_TABLE_NAME].ids).not.toContain('operator-demo-dev');
    expect(state[USERS_TABLE_NAME].byId['u1']?.admin).not.toBe(true);
    expect(state[USERS_TABLE_NAME].byId['admin-demo-ava']?.admin).toBe(true);
    expect(state[CHATS_TABLE_NAME].ids).toContain('u1:c1');
    expect(state[CHATS_TABLE_NAME].ids).not.toContain('admin-demo-ava:c-admin-service-help-u1');
    expect(state[EVENTS_TABLE_NAME].ids.length).toBeGreaterThan(0);
    expect(state[EVENT_TICKETS_TABLE_NAME].ids.length).toBeGreaterThan(0);
    for (const ticketId of state[EVENT_TICKETS_TABLE_NAME].ids) {
      const ticket = state[EVENT_TICKETS_TABLE_NAME].byId[ticketId];
      const event = Object.values(state[EVENTS_TABLE_NAME].byId)
        .find(record => record.id === ticket.eventId);
      expect(ticket.status).toBe('A');
      expect(ticket.code).toMatch(/^DEMO-[0-9a-f]{32}$/);
      expect(ticket.holderUserId).not.toBe(event?.creatorUserId);
      expect(event?.adminIds ?? []).not.toContain(ticket.holderUserId);
      const holder = state[USERS_TABLE_NAME].byId[ticket.holderUserId];
      const holderTicketCount = state[EVENT_TICKETS_TABLE_NAME].ids
        .map(id => state[EVENT_TICKETS_TABLE_NAME].byId[id])
        .filter(item => item.status === 'A' && item.holderUserId === ticket.holderUserId)
        .length;
      expect(holder?.activities.tickets).toBe(holderTicketCount);
      expect(holder?.activities.asset?.tickets).toBe(holderTicketCount);
    }
    const seededAssets = state[ASSETS_TABLE_NAME].ids
      .map(id => state[ASSETS_TABLE_NAME].byId[id])
      .filter(Boolean);
    const assetCountsByDemoOwner = Array.from({ length: 50 }, (_, index) => `u${index + 1}`)
      .map(userId => seededAssets.filter(asset => asset.ownerUserId === userId).length);
    expect(seededAssets).toHaveLength(50);
    expect(new Set(seededAssets.map(asset => asset.imageUrl)).size).toBe(50);
    expect(seededAssets.every(asset => asset.imageUrl.startsWith('https://picsum.photos/id/'))).toBe(true);
    expect(Object.fromEntries(
      [0, 1, 2, 3].map(count => [count, assetCountsByDemoOwner.filter(value => value === count).length])
    )).toEqual({ 0: 15, 1: 23, 2: 9, 3: 3 });
    expect(Math.max(...assetCountsByDemoOwner)).toBe(3);
    expect(state[ASSETS_TABLE_NAME].byId['u4:asset-transport-3']?.title).toBe('Family Road-Trip Minivan');
    expect(Object.values(state[ACTIVITY_RESOURCES_TABLE_NAME].byId).some(resource =>
      Object.values(resource.assetAssignmentIds ?? {}).some(assetIds =>
        assetIds.includes('u4:asset-transport-3')
      )
    )).toBe(true);
    expect(state[ACTIVITY_RESOURCES_TABLE_NAME].ids.length).toBeGreaterThan(0);
    expect(state[HELP_CENTER_TABLE_NAME].revisionIds.length).toBe(0);
    expect(state[IDEA_POSTS_TABLE_NAME].ids.length).toBe(0);
  });

  it('hydrates the operator seed once and flushes both steps sequentially', async () => {
    const bootstrap = TestBed.inject(SeedDemoBootstrapService);
    const operatorSeed = TestBed.inject(SeedOperatorRegistryRepository);
    const runtimeRepository = TestBed.inject(LocalOperatorRegistryRepository);
    const adminSeed = TestBed.inject(SeedAdminBootstrapRepository);
    const usersSeed = TestBed.inject(SeedUsersRepository);
    const whenReadySpy = vi.spyOn(memoryDb, 'whenReady');
    const memoryReadSpy = vi.spyOn(memoryDb, 'read');
    const memoryWriteSpy = vi.spyOn(memoryDb, 'write');
    const registryReadSpy = vi.spyOn(memoryDb, 'readIndexedDbTableEntry');
    const tableWriteSpy = vi.spyOn(memoryDb, 'writeIndexedDbTableEntry');
    const broadFlushSpy = vi.spyOn(memoryDb, 'flushToIndexedDb');
    const bootstrapBuilderSpy = vi.spyOn(SeedOperatorRegistryBuilder, 'buildBootstrapMemory');
    const seedMapperSpy = vi.spyOn(LocalOperatorRegistryMapper, 'toSeedRecord');
    const adminSeedSpy = vi.spyOn(adminSeed, 'seedDemoAdminUsers');
    const memberSeedSpy = vi.spyOn(usersSeed, 'seedDefaults');
    const runtimeRepositoryReadSpy = vi.spyOn(LocalOperatorRegistryRepository.prototype, 'read');
    const runtimeRepositoryWriteSpy = vi.spyOn(LocalOperatorRegistryRepository.prototype, 'write');
    const runtimeServiceLoadSpy = vi.spyOn(LocalOperatorRegistryService.prototype, 'loadStatus');
    const prepareOperatorSeedSpy = vi.spyOn(operatorSeed, 'prepareBootstrap');
    const seedOperatorUsersSpy = vi.spyOn(operatorSeed, 'seedUsers');
    const seedOperatorRegistrySpy = vi.spyOn(operatorSeed, 'seedRegistry');

    await bootstrap.ensureDemoSelectorReady('operator');
    await bootstrap.ensureDemoSelectorReady('operator');
    await runtimeRepository.read();
    await runtimeRepository.read();

    const state = memoryDb.tables();
    const operator = state[USERS_TABLE_NAME].byId['operator-demo-dev'];
    const registryWrites = tableWriteSpy.mock.calls.filter(
      ([key]: [string, unknown]) => key === APP_INDEXED_DB_KEYS.operatorRegistry
    );
    const userWrites = tableWriteSpy.mock.calls.filter(
      ([key]: [string, unknown]) => key === USERS_TABLE_NAME
    );

    expect(operator?.operator).toBe(true);
    expect(operator?.admin).not.toBe(true);
    expect(operator?.hostTier).toBe('Operator');
    expect(state[USERS_TABLE_NAME].ids).toEqual(['operator-demo-dev']);
    expect(state[EVENTS_TABLE_NAME].ids).toEqual([]);
    expect(state[CHATS_TABLE_NAME].ids).toEqual([]);

    expect(whenReadySpy).toHaveBeenCalledTimes(1);
    expect(memoryReadSpy).toHaveBeenCalledTimes(1);
    expect(memoryWriteSpy).toHaveBeenCalledTimes(1);
    expect(registryReadSpy).toHaveBeenCalledTimes(1);
    expect(registryReadSpy).toHaveBeenCalledWith(APP_INDEXED_DB_KEYS.operatorRegistry);
    expect(registryReadSpy.mock.invocationCallOrder[0]!).toBeLessThan(
      tableWriteSpy.mock.invocationCallOrder[0]!
    );
    expect(registryWrites).toHaveLength(1);
    expect(userWrites).toHaveLength(1);
    expect(broadFlushSpy).not.toHaveBeenCalled();

    expect(bootstrapBuilderSpy).toHaveBeenCalledTimes(1);
    expect(prepareOperatorSeedSpy).toHaveBeenCalledTimes(1);
    expect(seedOperatorUsersSpy).toHaveBeenCalledTimes(1);
    expect(seedOperatorRegistrySpy).toHaveBeenCalledTimes(1);
    expect(seedOperatorUsersSpy.mock.calls[0]?.[0]).toBe(
      seedOperatorRegistrySpy.mock.calls[0]?.[0]
    );
    expect(seedOperatorUsersSpy.mock.invocationCallOrder[0]!).toBeLessThan(
      seedOperatorRegistrySpy.mock.invocationCallOrder[0]!
    );
    expect(seedMapperSpy).toHaveBeenCalledTimes(1);
    expect(seedMapperSpy.mock.calls[0]?.[0].registryRecord).toBe(bootstrapBuilderSpy.mock.calls[0]?.[0].registryRecord);
    expect(bootstrapBuilderSpy.mock.invocationCallOrder[0]!).toBeLessThan(
      memoryWriteSpy.mock.invocationCallOrder[0]!
    );
    expect(bootstrapBuilderSpy.mock.invocationCallOrder[0]!).toBeLessThan(
      tableWriteSpy.mock.invocationCallOrder[0]!
    );
    expect(userWrites[0] && registryWrites[0]).toBeTruthy();
    expect(
      tableWriteSpy.mock.invocationCallOrder[
        tableWriteSpy.mock.calls.findIndex(([key]) => key === USERS_TABLE_NAME)
      ]!
    ).toBeLessThan(
      tableWriteSpy.mock.invocationCallOrder[
        tableWriteSpy.mock.calls.findIndex(
          ([key]) => key === APP_INDEXED_DB_KEYS.operatorRegistry
        )
      ]!
    );

    expect(adminSeedSpy).not.toHaveBeenCalled();
    expect(memberSeedSpy).not.toHaveBeenCalled();
    expect(runtimeRepositoryReadSpy).toHaveBeenCalledTimes(3);
    expect(runtimeRepositoryWriteSpy).toHaveBeenCalledTimes(1);
    expect(runtimeServiceLoadSpy).not.toHaveBeenCalled();

    const registryRecord = registryWrites[0]?.[1] as {
      status?: { lifecycle?: string; simulation?: boolean };
      ledger?: Array<{
        id: string;
        active?: boolean;
        claimed: boolean;
        verifiedWeight: number;
      }>;
      leaderboard?: Array<{
        id: string;
        claimed: boolean;
        verifiedWeight: number;
        group: string;
        operatorGroupId?: string | null;
        deploymentCount?: number;
      }>;
      auditHistory?: Array<{ kind: string }>;
      community?: {
        providers?: Array<{
          id: string;
          purpose: string;
          configured: boolean;
          available: boolean;
        }>;
        announcements?: Array<{
          kind: string;
          status: string;
          update?: {
            version?: string;
            artifact?: {
              downloadUrl?: string;
              downloadUrlVerified?: boolean;
            };
          } | null;
        }>;
      };
    };
    expect(registryRecord.status?.lifecycle).toBe('UNCONFIGURED');
    expect(registryRecord.status?.simulation).toBe(true);
    expect(registryRecord.auditHistory?.some(item => item.kind === 'SEED')).toBe(true);
    expect(registryRecord.leaderboard).toHaveLength(6);
    for (const ledgerEntry of (registryRecord.ledger ?? []).filter(
      item => item.active !== false && (item.id === 'founder' || !item.claimed)
    )) {
      expect(registryRecord.leaderboard?.find(item => item.id === ledgerEntry.id)).toEqual(
        expect.objectContaining({
          claimed: ledgerEntry.claimed,
          verifiedWeight: ledgerEntry.verifiedWeight
        })
      );
    }
    expect(registryRecord.leaderboard?.find(
      item => item.operatorGroupId === 'operator-group-campus'
    )).toEqual(expect.objectContaining({
      claimed: true,
      verifiedWeight: 65_000,
      deploymentCount: 2
    }));
    expect(registryRecord.community?.providers).toEqual([
      expect.objectContaining({
        id: 'discord',
        purpose: 'operator.community.provider.discord.purpose',
        configured: false,
        available: true
      }),
      expect.objectContaining({
        id: 'discourse',
        purpose: 'operator.community.provider.discourse.purpose',
        configured: false,
        available: true
      })
    ]);
    expect(registryRecord.community?.announcements).toEqual(expect.arrayContaining([
      expect.objectContaining({
        kind: 'UPDATE',
        status: 'PUBLISHED',
        update: expect.objectContaining({
          version: '1.1.0',
          artifact: expect.objectContaining({
            downloadUrl: 'https://github.com/fssrepository/myscoutee-frontend/releases/download/v1.1.0/myscoutee_1.1.0_amd64.deb',
            downloadUrlVerified: true
          })
        })
      }),
      expect.objectContaining({
        kind: 'MAINTENANCE',
        status: 'PUBLISHED'
      })
    ]));
  });

  it('flushes unchanged operator seed steps without reading persisted state again', async () => {
    const operatorSeed = TestBed.inject(SeedOperatorRegistryRepository);
    const runtimeRepository = TestBed.inject(LocalOperatorRegistryRepository);
    const registryReadSpy = vi.spyOn(memoryDb, 'readIndexedDbTableEntry');
    const memoryReadSpy = vi.spyOn(memoryDb, 'read');
    const runtimeRepositoryReadSpy = vi.spyOn(runtimeRepository, 'read');
    const tableWriteSpy = vi.spyOn(memoryDb, 'writeIndexedDbTableEntry');
    const broadFlushSpy = vi.spyOn(memoryDb, 'flushToIndexedDb');

    const initialContext = await operatorSeed.prepareBootstrap();
    await operatorSeed.seedUsers(initialContext);
    await operatorSeed.seedRegistry(initialContext);

    const unchangedContext = await operatorSeed.prepareBootstrap();
    expect(unchangedContext.result.usersChanged).toBe(false);
    expect(unchangedContext.result.registryRecord).toEqual(unchangedContext.memory.registryRecord);
    expect(unchangedContext.result.registryChanged).toBe(false);

    const persistedReadCount = registryReadSpy.mock.calls.length;
    const memoryReadCount = memoryReadSpy.mock.calls.length;
    const repositoryReadCount = runtimeRepositoryReadSpy.mock.calls.length;
    tableWriteSpy.mockClear();

    await operatorSeed.seedUsers(unchangedContext);
    await operatorSeed.seedRegistry(unchangedContext);

    const flushedTableNames = tableWriteSpy.mock.calls.map(
      ([tableName]: [string, unknown]) => tableName
    );
    expect(flushedTableNames).toEqual([
      USERS_TABLE_NAME,
      APP_INDEXED_DB_KEYS.operatorRegistry
    ]);
    expect(registryReadSpy).toHaveBeenCalledTimes(persistedReadCount);
    expect(memoryReadSpy).toHaveBeenCalledTimes(memoryReadCount);
    expect(runtimeRepositoryReadSpy).toHaveBeenCalledTimes(repositoryReadCount);
    expect(broadFlushSpy).not.toHaveBeenCalled();
  });

  it('migrates a v2 payment catalog with one prepare read and targeted current-version writes', async () => {
    const staleRecord = SeedOperatorRegistryBuilder.buildInitialRecord(
      new Date('2026-07-28T18:00:00.000Z')
    );
    const currentPayment = structuredClone(staleRecord.configuration.payment);
    staleRecord.seedVersion = 'operator-workspace-v2';
    staleRecord.configuration = {
      ...staleRecord.configuration,
      payment: {
        availableProviders: [
          {
            id: 'paypal',
            label: 'PayPal',
            logoUrl: null,
            logoAlt: null,
            palette: 'slate'
          },
          {
            id: 'adyen',
            label: 'Adyen',
            logoUrl: null,
            logoAlt: null,
            palette: 'slate'
          }
        ],
        providerId: 'paypal',
        publicBaseUrl: 'https://legacy.example.test',
        merchantAccount: null,
        credentialConfigured: true,
        credentialMask: '••••live'
      }
    };
    await memoryDb.writeIndexedDbTableEntry(
      APP_INDEXED_DB_KEYS.operatorRegistry,
      staleRecord
    );

    const registryReadSpy = vi.spyOn(memoryDb, 'readIndexedDbTableEntry');
    const tableWriteSpy = vi.spyOn(memoryDb, 'writeIndexedDbTableEntry');
    tableWriteSpy.mockClear();
    const broadFlushSpy = vi.spyOn(memoryDb, 'flushToIndexedDb');
    const operatorSeed = TestBed.inject(SeedOperatorRegistryRepository);
    const runtimeRepository = TestBed.inject(LocalOperatorRegistryRepository);

    const context = await operatorSeed.prepareBootstrap();
    await operatorSeed.seedUsers(context);
    await operatorSeed.seedRegistry(context);
    const migrated = await runtimeRepository.read();
    await runtimeRepository.read();

    expect(context.result.registryChanged).toBe(true);
    expect(migrated?.seedVersion).toBe(SeedOperatorRegistryBuilder.SEED_VERSION);
    // An unsupported legacy provider must not silently activate a different live provider.
    expect(migrated?.configuration.payment).toEqual({...currentPayment,providerId:null,publicBaseUrl:null,merchantAccount:null,credentialConfigured:false,credentialMask:null});
    expect(registryReadSpy).toHaveBeenCalledTimes(1);
    expect(tableWriteSpy.mock.calls.map(
      ([tableName]: [string, unknown]) => tableName
    )).toEqual([
      USERS_TABLE_NAME,
      APP_INDEXED_DB_KEYS.operatorRegistry
    ]);
    expect(broadFlushSpy).not.toHaveBeenCalled();
  });

  it('reuses the completed admin and operator selectors when the union is requested', async () => {
    const bootstrap = TestBed.inject(SeedDemoBootstrapService);
    await bootstrap.ensureDemoSelectorReady('admin');
    await bootstrap.ensureDemoSelectorReady('operator');
    const before = vi.mocked(memoryDb.writeIndexedDbTableEntry).mock.calls.length;
    await bootstrap.ensureDemoSelectorReady('union');
    expect(memoryDb.writeIndexedDbTableEntry).toHaveBeenCalledTimes(before);
  });

  it('includes the operator user and registry state in the union selector bootstrap', async () => {
    const bootstrap = TestBed.inject(SeedDemoBootstrapService);
    const registryReadSpy = vi.spyOn(memoryDb, 'readIndexedDbTableEntry');
    const tableWriteSpy = vi.spyOn(memoryDb, 'writeIndexedDbTableEntry');

    const progress: number[] = [];
    await bootstrap.ensureDemoSelectorReady('union', state => progress.push(state.percent));
    await bootstrap.ensureDemoSelectorReady('union');
    await bootstrap.ensureDemoSelectorReady('operator');

    expect(progress[0]).toBe(0);
    expect(progress.at(-1)).toBe(100);
    expect(progress.every((percent, index) => index === 0 || percent >= progress[index - 1]!)).toBe(true);

    const state = memoryDb.read();
    const registryWriteIndex = tableWriteSpy.mock.calls.findIndex(
      ([key]: [string, unknown]) => key === APP_INDEXED_DB_KEYS.operatorRegistry
    );
    const lastUsersWriteIndex = tableWriteSpy.mock.calls.reduce(
      (result, [key], index) => key === USERS_TABLE_NAME ? index : result,
      -1
    );
    expect(state[USERS_TABLE_NAME].ids).toContain('u1');
    expect(state[USERS_TABLE_NAME].ids).toContain('admin-demo-ava');
    expect(state[USERS_TABLE_NAME].ids).toContain('operator-demo-dev');
    expect(state[USERS_TABLE_NAME].byId['operator-demo-dev']?.operator).toBe(true);
    expect(tableWriteSpy.mock.calls.filter(
      ([key]: [string, unknown]) => key === APP_INDEXED_DB_KEYS.operatorRegistry
    )).toHaveLength(1);
    expect(registryReadSpy.mock.calls.filter(([key]) => key === APP_INDEXED_DB_KEYS.operatorRegistry)).toHaveLength(1);
    expect(registryReadSpy.mock.invocationCallOrder[0]!).toBeLessThan(
      tableWriteSpy.mock.invocationCallOrder[0]!
    );
    expect(lastUsersWriteIndex).toBeGreaterThanOrEqual(0);
    expect(registryWriteIndex).toBeGreaterThan(lastUsersWriteIndex);
  });

  it('adds admin selector users after member common collections without reseeding common tables', async () => {
    const bootstrap = TestBed.inject(SeedDemoBootstrapService);
    const tableWriteSpy = vi.spyOn(memoryDb, 'writeIndexedDbTableEntry');

    await bootstrap.ensureDemoSelectorReady('member');
    tableWriteSpy.mockClear();

    await bootstrap.ensureDemoSelectorReady('admin');

    const state = memoryDb.read();
    const flushedTables = tableWriteSpy.mock.calls.map(([tableName]: [string, unknown]) => tableName);
    expect(state[USERS_TABLE_NAME].ids).toContain('u1');
    expect(state[USERS_TABLE_NAME].ids).toContain('admin-demo-ava');
    expect(state[USERS_TABLE_NAME].byId['u1']?.admin).not.toBe(true);
    expect(state[USERS_TABLE_NAME].byId['admin-demo-ava']?.admin).toBe(true);
    expect(state[CHATS_TABLE_NAME].ids).toContain('u1:c1');
    expect(state[CHATS_TABLE_NAME].ids).not.toContain('admin-demo-ava:c-admin-service-help-u1');
    expect(flushedTables).not.toContain(EVENTS_TABLE_NAME);
    expect(flushedTables).not.toContain(ACTIVITY_RESOURCES_TABLE_NAME);
    expect(flushedTables).toContain(USERS_TABLE_NAME);
    expect(flushedTables).not.toContain(CHATS_TABLE_NAME);
  });

  function useEnglishHelpFixture(): void {
    // Bootstrap needs real help records. The help repository specs cover all languages.
    const help = TestBed.inject(WorkspaceHelpSeedRepository);
    const seed = help.seedDefaults.bind(help);
    vi.spyOn(help, 'seedDefaults').mockImplementation(language => seed(language ?? 'en'));
  }

  describe.each([
    ['operator-demo-dev', 'operator', 3],
    ['admin-demo-ava', 'admin', 4]
  ] as const)('Selected %s demo session', (userId, mode, count) => {
    beforeEach(async () => {
      if (mode === 'admin') useEnglishHelpFixture();
      await TestBed.inject(SeedDemoBootstrapService).ensureDemoSelectorReady(mode);
    });

    it('seeds notifications and persists the matching unread count', async () => {
      const bootstrap = TestBed.inject(SeedDemoBootstrapService);
      await bootstrap.ensureUserReady(userId, mode);
      const table = memoryDb.read()[NOTIFICATIONS_TABLE_NAME];
      const ids = table.idsByRecipientUserId[userId] ?? [];
      expect(ids).toHaveLength(count);
      expect(ids.filter(id => !table.byId[id].readAtIso)).toHaveLength(count);
      expect(memoryDb.read()[USERS_TABLE_NAME].byId[userId].activities.notifications).toBe(count);
      const persisted = await memoryDb.readIndexedDbTableEntry<any>(USERS_TABLE_NAME);
      expect(persisted.byId[userId].activities.notifications).toBe(count);
      await bootstrap.ensureUserReady(userId, mode);
      expect(memoryDb.read()[NOTIFICATIONS_TABLE_NAME].idsByRecipientUserId[userId]).toEqual(ids);
    });
  });

  describe('Admin workspace bootstrap', () => {
    beforeEach(async () => {
      useEnglishHelpFixture();
      await TestBed.inject(SeedDemoBootstrapService).ensureDemoSelectorReady('union');
    });

    it('runs when an admin demo user is selected', async () => {
      const bootstrap = TestBed.inject(SeedDemoBootstrapService);
      const tableWriteSpy = vi.spyOn(memoryDb, 'writeIndexedDbTableEntry');
      tableWriteSpy.mockClear();

      const report = vi.fn();
      await bootstrap.ensureUserReady('admin-demo-ava', 'admin', report);
      expect(report).toHaveBeenLastCalledWith(expect.objectContaining({ percent: 100 }));

      const state = memoryDb.read();
      const flushedTables = tableWriteSpy.mock.calls.map(([tableName]: [string, unknown]) => tableName);
      expect(state[CHATS_TABLE_NAME].ids).toContain('admin-demo-ava:c-admin-service-help-u1');
      expect(state[HELP_CENTER_TABLE_NAME].revisionIds.length).toBeGreaterThan(0);
      expect(state[HELP_CENTER_TABLE_NAME].activeRevisionIdsByKind?.['privacy:en']).toBeTruthy();
      expect(state[IDEA_POSTS_TABLE_NAME].ids.length).toBeGreaterThan(0);
      expect(state[SHARE_TOKENS_TABLE_NAME].tokens.length).toBeGreaterThan(0);
      expect(flushedTables).toContain(HELP_CENTER_TABLE_NAME);
      expect(flushedTables).toContain(IDEA_POSTS_TABLE_NAME);
      expect(flushedTables).toContain(USERS_TABLE_NAME);
      expect(flushedTables).toContain(CHATS_TABLE_NAME);
      expect(flushedTables).toContain(SHARE_TOKENS_TABLE_NAME);
      expect(flushedTables).not.toContain(EVENTS_TABLE_NAME);
      expect(flushedTables).not.toContain(ACTIVITY_RESOURCES_TABLE_NAME);
    });
  });

  it('the local landing service prepares public content without clearing unrelated demo tables', async () => {
    memoryDb.write(state => ({
      ...state,
      [USERS_TABLE_NAME]: {
        byId: {},
        ids: ['stale-user']
      },
      [IDEA_POSTS_TABLE_NAME]: {
        seeded: true,
        byId: {
          stale: staleIdeaPost()
        },
        ids: ['stale']
      }
    }));

    const landingContent = TestBed.inject(LocalLandingContentService);
    const content = await landingContent.loadContent();
    const table = memoryDb.read()[IDEA_POSTS_TABLE_NAME];

    expect(memoryDb.read()[USERS_TABLE_NAME].ids).toEqual(['stale-user']);
    expect(table.ids).toContain('stale');
    expect(content.ideas.some(post => post.id === 'stale')).toBe(false);
    expect(content.ideas.every(post => post.featured === true)).toBe(true);
    expect(content.ideas.length).toBeLessThanOrEqual(8);
    expect(content.ideasTotal).toBe(table.ids
      .map(id => table.byId[id])
      .filter(post => post?.published === true && post.trashed !== true && post.lang === 'en' && !post.workspaceGroupId)
      .length);
    expect(content.privacy.activeRevision?.documentKind).toBe('privacy');
    expect(content.terms.activeRevision?.documentKind).toBe('terms');
  });

  it('builds two rated clusters while excluding blocked and deleted demo profiles', async () => {
    const usersSeed = TestBed.inject(SeedUsersRepository);
    const usersRatingsSeed = TestBed.inject(SeedUsersRatingsRepository);
    const affinityGraphRepository = TestBed.inject(LocalAdminAffinityGraphRepository);

    const seededUsers = usersSeed.seedDefaults();
    usersRatingsSeed.seedDefaults(seededUsers);
    const snapshot = await affinityGraphRepository.buildGraphSnapshot();

    const inactiveIds = seededUsers
      .filter(user => user.profileStatus === 'blocked' || user.profileStatus === 'deleted')
      .map(user => user.id);
    expect(seededUsers).toHaveLength(50);
    expect(inactiveIds).toHaveLength(2);
    expect(snapshot.nodes).toHaveLength(48);
    expect(snapshot.nodes.some(node => inactiveIds.includes(node.id))).toBe(false);
    expect(componentSizes(snapshot.nodes.map(node => node.id), snapshot.edges)).toEqual([32, 16]);
  });

  it('seeds member rows for event cards that advertise accepted members', async () => {
    const bootstrap = TestBed.inject(SeedDemoBootstrapService);

    await bootstrap.ensureDemoSelectorReady('member');

    const state = memoryDb.read();
    const brunchRotation = Object.values(state[EVENTS_TABLE_NAME].byId)
      .find(record => record?.id === 'e9' && record.acceptedMembers > 0);
    expect(brunchRotation).toBeTruthy();

    const ownerKey = `event:${brunchRotation!.id}`;
    const memberIds = state[ACTIVITY_MEMBERS_TABLE_NAME].idsByOwnerKey[ownerKey] ?? [];
    const members = memberIds
      .map(id => state[ACTIVITY_MEMBERS_TABLE_NAME].byId[id])
      .filter(Boolean);

    expect(members.filter(member => member.status === 'accepted').length).toBe(brunchRotation!.acceptedMembers);
    expect(members.filter(member => member.status === 'pending').length).toBe(brunchRotation!.pendingMembers);
  });

  it('preserves saved event membership and deliberate empty lists when bootstrap runs again', async () => {
    await TestBed.inject(SeedDemoBootstrapService).ensureDemoSelectorReady('member');
    const state = memoryDb.read();
    const sample = Object.values(state[EVENTS_TABLE_NAME].byId).find(record => record.type === 'events')!;
    const sampleMember = Object.values(state[ACTIVITY_MEMBERS_TABLE_NAME].byId)[0];
    const ownerKey = 'event:created-after-bootstrap';
    const memberId = 'created-after-bootstrap:paid-member';
    const member = { ...sampleMember, id: memberId, ownerId: 'created-after-bootstrap', ownerKey,
      userId: 'u42', status: 'accepted' as const, role: 'Member' as const };
    memoryDb.write(current => ({ ...current,
      [EVENTS_TABLE_NAME]: { ...current[EVENTS_TABLE_NAME],
        ids: [...current[EVENTS_TABLE_NAME].ids, 'created-after-bootstrap'],
        byId: { ...current[EVENTS_TABLE_NAME].byId, 'created-after-bootstrap': {
          ...sample, id: 'created-after-bootstrap', acceptedMembers: 1, pendingMembers: 0,
          acceptedMemberUserIds: undefined, pendingMemberUserIds: undefined
        } } },
      [ACTIVITY_MEMBERS_TABLE_NAME]: { ...current[ACTIVITY_MEMBERS_TABLE_NAME],
        ids: [...current[ACTIVITY_MEMBERS_TABLE_NAME].ids, memberId],
        byId: { ...current[ACTIVITY_MEMBERS_TABLE_NAME].byId, [memberId]: member },
        idsByOwnerKey: { ...current[ACTIVITY_MEMBERS_TABLE_NAME].idsByOwnerKey, [ownerKey]: [memberId] } }
    }));
    const reseed = () => TestBed.runInInjectionContext(() => new SeedActivityMembersRepository()).seedDefaults();
    reseed();
    expect(memoryDb.read()[ACTIVITY_MEMBERS_TABLE_NAME].byId[memberId]).toEqual(member);
    expect(memoryDb.read()[ACTIVITY_MEMBERS_TABLE_NAME].idsByOwnerKey[ownerKey]).toEqual([memberId]);
    memoryDb.write(current => {
      const table = current[ACTIVITY_MEMBERS_TABLE_NAME];
      const byId = { ...table.byId };
      delete byId[memberId];
      return { ...current, [ACTIVITY_MEMBERS_TABLE_NAME]: {
        byId, ids: table.ids.filter(id => id !== memberId),
        idsByOwnerKey: { ...table.idsByOwnerKey, [ownerKey]: [] }
      } };
    });
    reseed();
    expect(memoryDb.read()[ACTIVITY_MEMBERS_TABLE_NAME].idsByOwnerKey[ownerKey]).toEqual([]);
    expect(memoryDb.read()[EVENTS_TABLE_NAME].byId['created-after-bootstrap'].acceptedMembers).toBe(0);
  });

  it('distributes accepted parent members across seeded tournament groups', async () => {
    const bootstrap = TestBed.inject(SeedDemoBootstrapService);

    await bootstrap.ensureDemoSelectorReady('member');

    const state = memoryDb.read();
    const tournamentEvent = Object.values(state[EVENTS_TABLE_NAME].byId)
      .find(record => record?.subEvents?.some(subEvent =>
        subEvent.optional !== true && Math.trunc(Number(subEvent.groupsCount) || 0) > 1
      ));
    const tournamentStage = tournamentEvent?.subEvents?.find(subEvent =>
      subEvent.optional !== true && Math.trunc(Number(subEvent.groupsCount) || 0) > 1
    );
    expect(tournamentEvent).toBeTruthy();
    expect(tournamentStage).toBeTruthy();

    const parentOwnerKey = `event:${tournamentEvent!.id}`;
    const acceptedParentUserIds = (state[ACTIVITY_MEMBERS_TABLE_NAME].idsByOwnerKey[parentOwnerKey] ?? [])
      .map(id => state[ACTIVITY_MEMBERS_TABLE_NAME].byId[id])
      .filter(member => member?.status === 'accepted')
      .map(member => member!.userId);
    const groupsCount = Math.trunc(Number(tournamentStage!.groupsCount) || 0);
    const groupUserIds = Array.from({ length: groupsCount }, (_, groupIndex) => {
      const groupId = `${tournamentStage!.id}-group-${groupIndex + 1}`;
      const ownerKey = `group:${tournamentEvent!.id}:${tournamentStage!.id}:${groupId}`;
      return (state[ACTIVITY_MEMBERS_TABLE_NAME].idsByOwnerKey[ownerKey] ?? [])
        .map(id => state[ACTIVITY_MEMBERS_TABLE_NAME].byId[id])
        .filter(member => member?.status === 'accepted')
        .map(member => member!.userId);
    });

    expect(groupUserIds.some(userIds => userIds.length > 0)).toBe(true);
    expect(groupUserIds.flat().sort()).toEqual([...acceptedParentUserIds].sort());
  });

  it('resets demo bootstrap tables without touching http-scoped storage', async () => {
    localStorage.setItem(appMemoryDbStorageKey('demo'), 'stale-demo-memory');
    localStorage.setItem(scopedSessionStorageKey('http'), 'keep-http-session');
    memoryDb.write(state => ({
      ...state,
      [USERS_TABLE_NAME]: {
        byId: {},
        ids: ['stale-user']
      },
      [IDEA_POSTS_TABLE_NAME]: {
        seeded: true,
        byId: {
          landing: staleIdeaPost('landing')
        },
        ids: ['landing']
      }
    }));

    await memoryDb.resetStoragePreservingTables([IDEA_POSTS_TABLE_NAME]);

    expect(memoryDb.read()[USERS_TABLE_NAME].ids).toEqual([]);
    expect(memoryDb.read()[IDEA_POSTS_TABLE_NAME].ids).toEqual(['landing']);
    expect(localStorage.getItem(appMemoryDbStorageKey('demo'))).toBeNull();
    expect(localStorage.getItem(scopedSessionStorageKey('http'))).toBe('keep-http-session');
  });

  it('full demo reset clears demo-scoped browser keys without touching http-scoped storage', async () => {
    localStorage.setItem(scopedSessionStorageKey('demo'), 'drop-demo-session');
    localStorage.setItem(scopedSessionStorageKey('http'), 'keep-http-session');
    sessionStorage.setItem(demoActiveUserStorageKey('demo'), 'drop-demo-active-user');

    await memoryDb.resetStorage();

    expect(localStorage.getItem(scopedSessionStorageKey('demo'))).toBeNull();
    expect(sessionStorage.getItem(demoActiveUserStorageKey('demo'))).toBeNull();
    expect(localStorage.getItem(scopedSessionStorageKey('http'))).toBe('keep-http-session');
  });
});

function signatures(records: readonly ActivityEventRecord[]): string[] {
  return records.map(record => [
    record.userId,
    record.type,
    record.id,
    record.adminIds?.join(',') ?? '',
    record.inviter ? 'invitation' : 'direct',
    record.pendingReason ?? ''
  ].join('|'));
}

function staleIdeaPost(id = 'stale'): IdeaPostDto {
  return {
    id,
    contentKey: id,
    lang: 'en',
    languageLabel: 'English',
    title: 'Stale article',
    excerpt: 'Should be cleared before demo landing bootstrap.',
    contentHtml: '<p>Should be cleared before demo landing bootstrap.</p>',
    imageUrl: '',
    imageUrls: [],
    featured: false,
    published: true,
    trashed: false,
    trashedAtIso: '',
    trashedByUserId: '',
    submittedAtIso: '2026-01-01T00:00:00.000Z',
    createdAtIso: '2026-01-01T00:00:00.000Z',
    createdByUserId: 'test',
    updatedAtIso: '2026-01-01T00:00:00.000Z',
    updatedByUserId: 'test'
  };
}

function componentSizes(nodes: readonly string[], edges: readonly { source: string; target: string }[]): number[] {
  const parent = new Map(nodes.map(nodeId => [nodeId, nodeId]));
  const find = (nodeId: string): string => {
    const parentId = parent.get(nodeId) ?? nodeId;
    if (parentId === nodeId) {
      return nodeId;
    }
    const rootId = find(parentId);
    parent.set(nodeId, rootId);
    return rootId;
  };
  const union = (left: string, right: string): void => {
    const leftRoot = find(left);
    const rightRoot = find(right);
    if (leftRoot !== rightRoot) {
      parent.set(rightRoot, leftRoot);
    }
  };
  const nodeIds = new Set(nodes);
  for (const edge of edges) {
    if (nodeIds.has(edge.source) && nodeIds.has(edge.target)) {
      union(edge.source, edge.target);
    }
  }
  const counts = new Map<string, number>();
  for (const nodeId of nodes) {
    const rootId = find(nodeId);
    counts.set(rootId, (counts.get(rootId) ?? 0) + 1);
  }
  return [...counts.values()].sort((left, right) => right - left);
}
