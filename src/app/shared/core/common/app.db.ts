import { appendOwnerIds } from '../local/common/record-collection';
import { copyOwnerIdIndex } from '../local/common/record-collection';
import { FEEDBACK_EVALUATIONS_TABLE_NAME } from '../local/source/entity/feedback/feedback.entity';
import { SERVICE_OFFERINGS_TABLE_NAME, SERVICE_PROVIDER_CALENDARS_TABLE_NAME } from '../local/source/entity/community/service-offering.entity';
import { COMMUNITY_ANNOUNCEMENTS_TABLE_NAME } from '../local/source/entity/community/community-announcement.entity';
import { COMMUNITY_CASES_TABLE_NAME, COMMUNITY_TASKS_TABLE_NAME } from '../local/source/entity/community/community-case.entity';
import { CAMPAIGNS_TABLE_NAME } from '../local/source/entity/campaigns/campaign.entity';
import { projectPairRateRecords } from '../base/pair-rate-aggregation';
import { projectCampaignRateRecords } from '../base/campaign-rate-aggregation';
import { COMMUNITY_GROUPS_TABLE_NAME } from '../local/source/entity/groups/community-group.entity';
import { CONTENT_MODERATION_TABLE_NAME, emptyContentModeration } from '../local/source/entity/content/content-moderation.entity';
import { maintainContentModeration } from '../local/source/builders/content/content-moderation.builder';
import { PHOTO_FEED_TABLE_NAME } from '../local/source/entity/content/photo-feed.entity';
import { maintainFollowingState } from '../local/source/builders/accounts/following-state.builder';
import { MINGLE_SESSIONS_TABLE_NAME } from '../local/source/entity/events/mingle.entity';
import { CHAT_MESSAGES_TABLE_NAME, CHATS_TABLE_NAME } from '../local/source/entity/chat/chat.entity';
import { EVENTS_TABLE_NAME } from '../local/source/entity/events/event.entity';
import { FEEDBACK_STATES_TABLE_NAME } from '../local/source/entity/feedback/feedback.entity';
import { EVENT_TICKETS_TABLE_NAME } from '../local/source/entity/events/event-ticket.entity';
import { HELP_CENTER_TABLE_NAME, IDEA_POSTS_TABLE_NAME } from '../local/source/entity/content/content.entity';
import { NOTIFICATIONS_TABLE_NAME } from '../local/source/entity/notifications/notification.entity';
import { CONTACTS_TABLE_NAME, PROFILE_EXPERIENCES_TABLE_NAME } from '../local/source/entity/accounts/profile.entity';
import { SHARE_TOKENS_TABLE_NAME } from '../local/source/entity/content/sharing.entity';
import {
  USER_FILTER_PREFERENCES_TABLE_NAME,
  USER_RATES_TABLE_NAME,
  USER_RATES_OUTBOX_TABLE_NAME,
  type ActivityRateRecordQuery,
  type ActivityRateRecordQueryResult,
  type UserRateOutboxRecord,
  type UserRateRecord
} from '../local/source/entity/affinity/rate.entity';
import { USERS_TABLE_NAME } from '../local/source/entity/accounts/user.entity';
import { ASSET_REQUESTS_TABLE_NAME, ASSETS_TABLE_NAME } from '../local/source/entity/assets/asset.entity';
import {
  ACTIVITY_MEMBERS_TABLE_NAME,
  ACTIVITY_RESOURCES_TABLE_NAME,
  ACTIVITY_SUB_EVENT_GROUPS_TABLE_NAME,
  ACTIVITY_SUB_EVENT_STAGE_RUNTIME_TABLE_NAME
} from '../local/source/entity/common/activity.entity';
import type { AppMemorySchema } from '../local/common/memory.schema';
import { Injectable, signal } from '@angular/core';

import type { ContactMethodDraft, ContactMethodType, StoredContact } from '../contracts/accounts/contact.interface';
import { type AppStorageScope, APP_STORAGE_SCOPE, APP_SCOPED_INDEXED_DB_VERSION, APP_I18N_BUNDLES_STORE, APP_TABLES_STORE, appMemoryDbStorageKey, appScopedIndexedDbName, createAppScopedObjectStores, removeScopedStorageEntries } from './storage-scope';

interface ActivityRateCursorPayload {
  id: string;
  happenedAtMs: number;
  distanceMeters: number;
  relevanceScore: number;
}

interface NormalizedActivityRateRecordQuery {
  ownerUserId: string;
  mode: 'single' | 'pair';
  displayDirection: 'given' | 'received' | 'mutual' | 'met';
  sort: 'happenedAt' | 'distance' | 'relevance';
  sortDirection: 'asc' | 'desc';
  cursor: ActivityRateCursorPayload | null;
  limit: number;
  rangeStartMs: number | null;
  rangeEndMs: number | null;
}

@Injectable({
  providedIn: 'root'
})
export class AppMemoryDb {
  private normalizeOwnerIndex<T extends { ownerKey?: string }>(rawIndex: unknown, normalizedById: Record<string, T>, normalizedIds: readonly string[]): Record<string, string[]> {
    const index = copyOwnerIdIndex(rawIndex, key => key.trim() ? key : null, id => Boolean(normalizedById[id]));
    return appendOwnerIds(normalizedById, normalizedIds, index, record => typeof record?.ownerKey === 'string' ? record.ownerKey.trim() : '');
  }

  private static readonly SCHEMA_TABLE_KEYS = [
    FEEDBACK_EVALUATIONS_TABLE_NAME,
    SERVICE_PROVIDER_CALENDARS_TABLE_NAME,
    SERVICE_OFFERINGS_TABLE_NAME,
    COMMUNITY_ANNOUNCEMENTS_TABLE_NAME,
    COMMUNITY_CASES_TABLE_NAME,
    COMMUNITY_TASKS_TABLE_NAME,
    CAMPAIGNS_TABLE_NAME,
    COMMUNITY_GROUPS_TABLE_NAME,
    USERS_TABLE_NAME,
    ASSETS_TABLE_NAME,
    ACTIVITY_MEMBERS_TABLE_NAME,
    ACTIVITY_RESOURCES_TABLE_NAME,
    ACTIVITY_SUB_EVENT_GROUPS_TABLE_NAME,
    ACTIVITY_SUB_EVENT_STAGE_RUNTIME_TABLE_NAME,
    ASSET_REQUESTS_TABLE_NAME,
    USER_RATES_TABLE_NAME,
    USER_RATES_OUTBOX_TABLE_NAME,
    USER_FILTER_PREFERENCES_TABLE_NAME,
    CHATS_TABLE_NAME,
    CHAT_MESSAGES_TABLE_NAME,
    EVENT_TICKETS_TABLE_NAME,
    FEEDBACK_STATES_TABLE_NAME,
    MINGLE_SESSIONS_TABLE_NAME,
    HELP_CENTER_TABLE_NAME,
    IDEA_POSTS_TABLE_NAME,
    PHOTO_FEED_TABLE_NAME,
    CONTENT_MODERATION_TABLE_NAME,
    NOTIFICATIONS_TABLE_NAME,
    CONTACTS_TABLE_NAME,
    PROFILE_EXPERIENCES_TABLE_NAME,
    SHARE_TOKENS_TABLE_NAME,
    EVENTS_TABLE_NAME
  ] as const;
  private readonly _tables = signal<AppMemorySchema>(this.loadInitialState());
  private pendingPersistState: AppMemorySchema | null = null;
  private persistTimerId: ReturnType<typeof setTimeout> | null = null;
  private resetStoragePromise: Promise<void> | null = null;
  private storageResetComplete = false;
  private hydrationComplete = false;
  private readonly hydrationReady: Promise<void>;

  protected get storageScope(): AppStorageScope {
    return APP_STORAGE_SCOPE;
  }

  protected get storageEnabled(): boolean {
    return this.storageScope === APP_STORAGE_SCOPE;
  }

  readonly tables = this._tables.asReadonly();

  constructor() {
    this.hydrationReady = this.storageEnabled // NOSONAR S7059: eager hydration is retained in hydrationReady and awaited by whenReady().
      ? this.hydrateFromIndexedDb()
      : this.completeInactiveHydration();
  }

  read(): AppMemorySchema {
    return this._tables();
  }

  async whenReady(): Promise<void> {
    try {
      await this.hydrationReady;
    } catch {
      // Keep callers unblocked if IndexedDB hydration fails.
    }
  }

  write(updater: (current: AppMemorySchema) => AppMemorySchema): void {
    const previous = this._tables();
    const updated = maintainFollowingState(previous, maintainContentModeration(previous, updater(previous)));
    const ratesChanged = updated[USER_RATES_TABLE_NAME] !== previous[USER_RATES_TABLE_NAME]
      || updated[USER_RATES_OUTBOX_TABLE_NAME] !== previous[USER_RATES_OUTBOX_TABLE_NAME]
      || updated[ACTIVITY_MEMBERS_TABLE_NAME] !== previous[ACTIVITY_MEMBERS_TABLE_NAME];
    const next = this.normalizeState(updated, undefined, ratesChanged);
    this._tables.set(next);
    if (!this.hydrationComplete || !this.storageEnabled) {
      return;
    }
    this.schedulePersist(next);
  }

  async flushToIndexedDb(): Promise<void> {
    await this.whenReady();
    if (this.persistTimerId !== null) {
      clearTimeout(this.persistTimerId);
      this.persistTimerId = null;
    }
    const pendingState = this.pendingPersistState ?? this._tables();
    this.pendingPersistState = null;
    if (this.storageEnabled) {
      this.persist(pendingState);
    }
    await this.persistToIndexedDb(pendingState, true);
  }

  async resetStorage(): Promise<void> {
    await this.resetStoragePreservingTables([]);
  }

  async resetStoragePreservingTables(preservedTableNames: readonly string[]): Promise<void> {
    await this.whenReady();
    const preservedTableNameSet = new Set(preservedTableNames.map(tableName => tableName.trim()).filter(Boolean));
    const fullReset = preservedTableNameSet.size === 0;
    const currentState = this._tables();
    const nextState = this.createEmptyState();
    for (const tableName of AppMemoryDb.SCHEMA_TABLE_KEYS) {
      if (preservedTableNameSet.has(tableName)) {
        (nextState as Record<string, unknown>)[tableName] = (currentState as Record<string, unknown>)[tableName];
      }
    }

    if (this.persistTimerId !== null) {
      clearTimeout(this.persistTimerId);
      this.persistTimerId = null;
    }
    this.pendingPersistState = null;
    this._tables.set(nextState);

    if (typeof localStorage !== 'undefined') {
      try {
        if (fullReset) {
          removeScopedStorageEntries(localStorage, this.storageScope);
        } else {
          localStorage.removeItem(this.storageKey);
        }
      } catch {
        // A blocked localStorage should not break demo bootstrap.
      }
    }
    if (fullReset && typeof sessionStorage !== 'undefined') {
      try {
        removeScopedStorageEntries(sessionStorage, this.storageScope);
      } catch {
        // A blocked sessionStorage should not break demo bootstrap.
      }
    }

    const db = await this.openIndexedDb(true);
    if (!db) {
      return;
    }
    await new Promise<void>(resolve => {
      const tx = db.transaction(APP_TABLES_STORE, 'readwrite');
      tx.objectStore(APP_TABLES_STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
    if (fullReset && db.objectStoreNames.contains(APP_I18N_BUNDLES_STORE)) {
      await new Promise<void>(resolve => {
        const tx = db.transaction(APP_I18N_BUNDLES_STORE, 'readwrite');
        tx.objectStore(APP_I18N_BUNDLES_STORE).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      });
    }
  }

  async resetStorageOnce(): Promise<void> {
    if (this.storageResetComplete) {
      return;
    }
    if (!this.resetStoragePromise) {
      this.resetStoragePromise = this.resetStorage()
        .finally(() => {
          this.storageResetComplete = true;
          this.resetStoragePromise = null;
        });
    }
    await this.resetStoragePromise;
  }

  async readIndexedDbTableEntry<T = unknown>(key: string): Promise<T | null> {
    const normalizedKey = key.trim();
    if (!normalizedKey) {
      return null;
    }
    const db = await this.openIndexedDb(true);
    if (!db) {
      return null;
    }
    return await this.readIndexedDbEntry(db, normalizedKey) as T | null;
  }

  async writeIndexedDbTableEntry(key: string, value: unknown): Promise<void> {
    const normalizedKey = key.trim();
    if (!normalizedKey) {
      return;
    }
    const db = await this.openIndexedDb(true);
    if (!db) {
      return;
    }
    await this.putIndexedDbEntry(db, normalizedKey, this.indexedDbEntryForPersistence(normalizedKey, value));
  }
  /** Atomic, small-entry update without serializing the application memory snapshot. */
  async updateIndexedDbTableEntry<T>(key: string, update: (value: T | null) => T): Promise<T> {
    const db = await this.openIndexedDb(true);
    if (!db) throw new Error('IndexedDB unavailable');
    return new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(APP_TABLES_STORE, 'readwrite');
      const table = transaction.objectStore(APP_TABLES_STORE);
      const request = table.get(key);
      let next: T;
      request.onsuccess = () => {
        try { next = update((request.result ?? null) as T | null); table.put(next, key); }
        catch (error) { transaction.abort(); reject(error); }
      };
      transaction.oncomplete = () => resolve(next!);
      transaction.onerror = () => reject(transaction.error ?? new Error('IndexedDB transaction failed'));
      transaction.onabort = () => reject(transaction.error ?? new Error('IndexedDB transaction aborted'));
    });
  }

  async deleteIndexedDbTableEntry(key: string): Promise<void> {
    const normalizedKey = key.trim();
    if (!normalizedKey) {
      return;
    }
    const db = await this.openIndexedDb(true);
    if (!db) {
      return;
    }
    await new Promise<void>(resolve => {
      const tx = db.transaction(APP_TABLES_STORE, 'readwrite');
      tx.objectStore(APP_TABLES_STORE).delete(normalizedKey);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
  }

  async queryActivityRateRecords(query: ActivityRateRecordQuery): Promise<ActivityRateRecordQueryResult> {
    const normalizedQuery = this.normalizeActivityRateRecordQuery(query);
    if (!normalizedQuery) {
      return {
        records: [],
        total: 0
      };
    }
    return this.queryActivityRateRecordsFromMemory(normalizedQuery);
  }

  private createEmptyState(): AppMemorySchema {
    return {
      [ASSETS_TABLE_NAME]: {
        byId: {},
        ids: [],
        idsByOwnerUserId: {}
      },
      [ASSET_REQUESTS_TABLE_NAME]: {
        byId: {},
        ids: [],
        idsByOwnerKey: {}
      },
      [ACTIVITY_MEMBERS_TABLE_NAME]: {
        byId: {},
        ids: [],
        idsByOwnerKey: {}
      },
      [ACTIVITY_RESOURCES_TABLE_NAME]: {
        byId: {},
        ids: [],
        idsByOwnerKey: {}
      },
      [ACTIVITY_SUB_EVENT_GROUPS_TABLE_NAME]: {
        byId: {},
        ids: [],
        idsByOwnerKey: {}
      },
      [ACTIVITY_SUB_EVENT_STAGE_RUNTIME_TABLE_NAME]: {
        byId: {},
        ids: [],
        idsByOwnerKey: {}
      },
      [USERS_TABLE_NAME]: {
        byId: {},
        ids: []
      },
      [USER_RATES_TABLE_NAME]: {
        campaignProjection: {},
        byId: {},
        ids: [],
        idsByRelevantUserId: {}
      },
      [USER_RATES_OUTBOX_TABLE_NAME]: {
        byId: {},
        ids: []
      },
      [USER_FILTER_PREFERENCES_TABLE_NAME]: {
        byId: {},
        ids: []
      },
      [CHATS_TABLE_NAME]: {
        byId: {},
        ids: []
      },
      [CHAT_MESSAGES_TABLE_NAME]: {
        byId: {},
        ids: [],
        idsByChatKey: {}
      },
      [MINGLE_SESSIONS_TABLE_NAME]: { byId: {}, ids: [] },
      [FEEDBACK_STATES_TABLE_NAME]: {
        byId: {},
        ids: []
      },
      [EVENT_TICKETS_TABLE_NAME]: {
        byId: {},
        ids: []
      },
      [HELP_CENTER_TABLE_NAME]: {
        seeded: false,
        activeRevisionId: null,
        seededKinds: {},
        activeRevisionIdsByKind: {},
        revisionsById: {},
        revisionIds: [],
        auditById: {},
        auditIds: [],
        guideFieldsById: {},
        guideFieldIds: [],
        privacyConsentsById: {},
        privacyConsentIds: []
      },
      [CONTENT_MODERATION_TABLE_NAME]: emptyContentModeration(),
      [PHOTO_FEED_TABLE_NAME]: { byId: {}, ids: [] },
      [SERVICE_PROVIDER_CALENDARS_TABLE_NAME]: {byId:{},ids:[]},
      [SERVICE_OFFERINGS_TABLE_NAME]: { byId: {}, ids: [] },
      [COMMUNITY_ANNOUNCEMENTS_TABLE_NAME]: { byId: {}, ids: [] },
      [FEEDBACK_EVALUATIONS_TABLE_NAME]: { byId: {}, ids: [] },
      [COMMUNITY_CASES_TABLE_NAME]: { byId: {}, ids: [] },
      [COMMUNITY_TASKS_TABLE_NAME]: { byId: {}, ids: [] },
      [CAMPAIGNS_TABLE_NAME]: { byId: {}, ids: [] },
      [COMMUNITY_GROUPS_TABLE_NAME]: { byId: {}, ids: [] },
      [IDEA_POSTS_TABLE_NAME]: {
        seeded: false,
        byId: {},
        ids: []
      },
      [NOTIFICATIONS_TABLE_NAME]: {
        byId: {},
        ids: [],
        idsByRecipientUserId: {},
        mutedByUserId: {},
        seededUserIds: []
      },
      [CONTACTS_TABLE_NAME]: {
        chatAccessById: {},
        byOwnerUserId: {},
        ownerUserIds: []
      },
      [PROFILE_EXPERIENCES_TABLE_NAME]: {
        byUserId: {},
        userIds: []
      },
      [SHARE_TOKENS_TABLE_NAME]: {
        byToken: {},
        tokens: []
      },
      [EVENTS_TABLE_NAME]: {
        byId: {},
        ids: []
      }
    };
  }

  private loadInitialState(): AppMemorySchema {
    const fallback = this.createEmptyState();
    if (!this.canUseStorage()) {
      return fallback;
    }
    try {
      const raw = localStorage.getItem(this.storageKey);
      if (!raw) {
        return fallback;
      }
      const parsed = JSON.parse(raw) as unknown;
      return this.initializeCommunityCounters(this.normalizeState(parsed, fallback, true));
    } catch {
      return fallback;
    }
  }

  private persist(state: AppMemorySchema): void {
    if (!this.canUseStorage()) {
      return;
    }
    try {
      localStorage.setItem(this.storageKey, JSON.stringify(this.stateForLocalStoragePersistence(state)));
    } catch {
      // Ignore quota/private-mode write failures in demo mode.
    }
  }

  private schedulePersist(state: AppMemorySchema): void {
    this.pendingPersistState = state;
    if (this.persistTimerId !== null) {
      clearTimeout(this.persistTimerId);
    }
    this.persistTimerId = setTimeout(() => {
      this.persistTimerId = null;
      const pendingState = this.pendingPersistState;
      this.pendingPersistState = null;
      if (!pendingState) {
        return;
      }
      this.persist(pendingState);
      void this.persistToIndexedDb(pendingState);
    }, 32);
  }

  private async completeInactiveHydration(): Promise<void> {
    this.hydrationComplete = true;
  }

  private async hydrateFromIndexedDb(): Promise<void> {
    try {
      const snapshot = await this.readFromIndexedDb();
      if (!snapshot) {
        return;
      }
      const normalized = this.mergeHydratedStateWithCurrent(this.normalizeState(snapshot, this.createEmptyState(), true), this._tables());
      const current = this._tables();
      const currentHasUsers = current[USERS_TABLE_NAME].ids.length > 0;
      const incomingHasUsers = normalized[USERS_TABLE_NAME].ids.length > 0;
      if (currentHasUsers && !incomingHasUsers) {
        return;
      }
      this._tables.set(normalized);
    } finally {
      if (this.persistTimerId !== null) {
        clearTimeout(this.persistTimerId);
        this.persistTimerId = null;
      }
      this.pendingPersistState = null;
      this.hydrationComplete = true;
    }
  }

  private mergeHydratedStateWithCurrent(incoming: AppMemorySchema, current: AppMemorySchema): AppMemorySchema {
    const currentHelpCenter = current[HELP_CENTER_TABLE_NAME];
    const incomingHelpCenter = incoming[HELP_CENTER_TABLE_NAME];
    const currentPrivacyConsentsById = currentHelpCenter.privacyConsentsById ?? {};
    const incomingPrivacyConsentsById = incomingHelpCenter.privacyConsentsById ?? {};
    const mergedPrivacyConsentsById = {
      ...currentPrivacyConsentsById,
      ...incomingPrivacyConsentsById
    };
    const mergedPrivacyConsentIds = [
      ...(currentHelpCenter.privacyConsentIds ?? []),
      ...(incomingHelpCenter.privacyConsentIds ?? [])
    ];
    return {
      ...incoming,
      [HELP_CENTER_TABLE_NAME]: {
        ...incomingHelpCenter,
        privacyConsentsById: mergedPrivacyConsentsById,
        privacyConsentIds: [...new Set([
          ...mergedPrivacyConsentIds,
          ...Object.keys(mergedPrivacyConsentsById)
        ])],
        guideFieldsById: {
          ...(currentHelpCenter.guideFieldsById ?? {}),
          ...(incomingHelpCenter.guideFieldsById ?? {})
        },
        guideFieldIds: [...new Set([
          ...(currentHelpCenter.guideFieldIds ?? []),
          ...(incomingHelpCenter.guideFieldIds ?? [])
        ])]
      }
    };
  }

  private async readFromIndexedDb(): Promise<AppMemorySchema | null> {
    const primaryDb = await this.openIndexedDb();
    if (primaryDb) {
      const primarySnapshot = await this.readStateFromIndexedDb(primaryDb);
      if (primarySnapshot) {
        return primarySnapshot;
      }
    }
    return null;
  }

  private async readStateFromIndexedDb(db: IDBDatabase): Promise<AppMemorySchema | null> {
    const partialState: Record<string, unknown> = {};
    let hasStoredTable = false;
    await Promise.all(AppMemoryDb.SCHEMA_TABLE_KEYS.map(async key => {
      const entry = await this.readIndexedDbEntry(db, key);
      if (entry === null) {
        return;
      }
      partialState[key] = entry;
      hasStoredTable = true;
    }));

    if (!hasStoredTable) {
      return null;
    }

    return this.initializeCommunityCounters(this.normalizeState(partialState, this.createEmptyState(), true));
  }

  private async persistToIndexedDb(state: AppMemorySchema, force = false): Promise<void> {
    const db = await this.openIndexedDb(force);
    if (!db) {
      return;
    }
    const persistedState = this.stateForIndexedDbPersistence(state);
    await Promise.all(AppMemoryDb.SCHEMA_TABLE_KEYS.map(key => {
      const value = this.indexedDbEntryForPersistence(key, persistedState[key]);
      return this.shouldPersistIndexedDbTable(key, value)
        ? this.putIndexedDbEntry(db, key, value)
        : this.deleteIndexedDbEntry(db, key);
    }));
  }

  private indexedDbEntryForPersistence(key: string, value: unknown): unknown {
    const entry = key === EVENTS_TABLE_NAME
      ? this.eventsTableForPersistence(value as AppMemorySchema[typeof EVENTS_TABLE_NAME])
      : value;
    return this.indexedDbPlainValue(entry);
  }

  private indexedDbPlainValue(value: unknown): unknown {
    return this.toIndexedDbPlainValue(value, new WeakSet<object>());
  }

  private shouldPersistIndexedDbTable(key: string, value: unknown): boolean {
    if (!value || typeof value !== 'object') {
      return false;
    }
    const table = value as Record<string, unknown>;
    if (key === HELP_CENTER_TABLE_NAME) {
      return Boolean(
        `${table['activeRevisionId'] ?? ''}`.trim()
        || this.hasEntries(table['revisionIds'])
        || this.hasEntries(table['auditIds'])
        || this.hasEntries(table['privacyConsentIds'])
      );
    }
    if (key === CONTACTS_TABLE_NAME) {
      return this.hasEntries(table['ownerUserIds']) || Object.keys((table['chatAccessById'] ?? {}) as object).length > 0;
    }
    if (key === PROFILE_EXPERIENCES_TABLE_NAME) {
      return this.hasEntries(table['userIds']);
    }
    if (key === SHARE_TOKENS_TABLE_NAME) {
      return this.hasEntries(table['tokens']);
    }
    if ('ids' in table) {
      return this.hasEntries(table['ids']);
    }
    return Object.keys(table).length > 0;
  }

  private hasEntries(value: unknown): boolean {
    return Array.isArray(value) && value.length > 0;
  }

  private toIndexedDbPlainValue(value: unknown, seen: WeakSet<object>): unknown {
    if (
      value === null
      || typeof value === 'string'
      || typeof value === 'number'
      || typeof value === 'boolean'
    ) {
      return value;
    }
    if (value === undefined || typeof value === 'function' || typeof value === 'symbol') {
      return null;
    }
    if (typeof value === 'bigint') {
      return value.toString();
    }
    if (value instanceof Date) {
      return value.toISOString();
    }
    if (typeof Blob !== 'undefined' && value instanceof Blob) {
      return value;
    }
    if (Array.isArray(value)) {
      return value.map(item => this.toIndexedDbPlainValue(item, seen));
    }
    if (typeof value !== 'object') {
      return null;
    }
    if (seen.has(value)) {
      return null;
    }
    seen.add(value);
    const next: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (entry === undefined || typeof entry === 'function' || typeof entry === 'symbol') {
        continue;
      }
      next[key] = this.toIndexedDbPlainValue(entry, seen);
    }
    seen.delete(value);
    return next;
  }

  private stateForIndexedDbPersistence(state: AppMemorySchema): AppMemorySchema {
    return state;
  }

  private stateForLocalStoragePersistence(state: AppMemorySchema): Partial<AppMemorySchema> {
    return {
      [USER_RATES_OUTBOX_TABLE_NAME]: state[USER_RATES_OUTBOX_TABLE_NAME]
    };
  }

  private eventsTableForPersistence(
    table: AppMemorySchema[typeof EVENTS_TABLE_NAME]
  ): AppMemorySchema[typeof EVENTS_TABLE_NAME] {
    const byId: AppMemorySchema[typeof EVENTS_TABLE_NAME]['byId'] = {};
    for (const [id, record] of Object.entries(table?.byId ?? {})) {
      const next = { ...(record as unknown as Record<string, unknown>) };
      delete next['acceptedMemberUserIds'];
      delete next['pendingMemberUserIds'];
      byId[id] = next as unknown as AppMemorySchema[typeof EVENTS_TABLE_NAME]['byId'][string];
    }
    return {
      byId,
      ids: Array.isArray(table?.ids) ? [...table.ids] : []
    };
  }

  private readIndexedDbEntry(db: IDBDatabase, key: string): Promise<unknown | null> {
    return new Promise<unknown | null>(resolve => {
      const tx = db.transaction(APP_TABLES_STORE, 'readonly');
      const store = tx.objectStore(APP_TABLES_STORE);
      const request = store.get(key);
      request.onsuccess = () => resolve(request.result ?? null);
      request.onerror = () => resolve(null);
    });
  }

  private putIndexedDbEntry(db: IDBDatabase, key: string, value: unknown): Promise<void> {
    return new Promise<void>(resolve => {
      const tx = db.transaction(APP_TABLES_STORE, 'readwrite');
      tx.objectStore(APP_TABLES_STORE).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
  }

  private deleteIndexedDbEntry(db: IDBDatabase, key: string): Promise<void> {
    return new Promise<void>(resolve => {
      const tx = db.transaction(APP_TABLES_STORE, 'readwrite');
      tx.objectStore(APP_TABLES_STORE).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
  }

  private openIndexedDb(force = false): Promise<IDBDatabase | null> {
    if ((!force && !this.storageEnabled) || typeof indexedDB === 'undefined') {
      return Promise.resolve(null);
    }
    return new Promise<IDBDatabase | null>(resolve => {
      const request = indexedDB.open(this.indexedDbName, APP_SCOPED_INDEXED_DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        createAppScopedObjectStores(db);
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    });
  }

  private queryActivityRateRecordsFromMemory(query: NormalizedActivityRateRecordQuery): ActivityRateRecordQueryResult {
    const ratesTable = this._tables()[USER_RATES_TABLE_NAME];
    const filtered = ratesTable.ids
      .map(id => ratesTable.byId[id])
      .filter((record): record is UserRateRecord => Boolean(record))
      .filter(record => (record.ownerUserId?.trim() ?? '') === query.ownerUserId)
      .filter(record => record.mode === query.mode)
      .filter(record => (record.displayDirection ?? '') === query.displayDirection)
      .filter(record => this.matchesActivityRateRange(record, query.rangeStartMs, query.rangeEndMs))
      .sort((left, right) => this.compareActivityRates(left, right, query));
    const startIndex = query.cursor
      ? Math.max(0, filtered.findIndex(record => record.id === query.cursor?.id) + 1)
      : 0;
    const pageRecords = filtered
      .slice(startIndex, startIndex + query.limit)
      .map(record => ({ ...record }));

    return {
      records: pageRecords,
      total: filtered.length,
      nextCursor: filtered.length > startIndex + pageRecords.length && pageRecords.length > 0
        ? this.serializeActivityRateCursor(pageRecords[pageRecords.length - 1])
        : null
    };
  }

  private normalizeActivityRateRecordQuery(query: ActivityRateRecordQuery): NormalizedActivityRateRecordQuery | null {
    const ownerUserId = query.ownerUserId.trim();
    if (!ownerUserId) {
      return null;
    }

    const limit = Math.max(1, Math.trunc(Number(query.limit) || 50));
    const sort = query.sort;
    const sortDirection = query.sortDirection === 'asc' || query.sortDirection === 'desc'
      ? query.sortDirection
      : (sort === 'distance' ? 'asc' : 'desc');
    const rangeStartMs = this.parseSortableTimestamp(query.rangeStartIso);
    const rangeEndMs = this.parseSortableTimestamp(query.rangeEndIso);
    const cursor = this.parseActivityRateCursor(query.cursor);

    if (
      rangeStartMs !== null
      && rangeEndMs !== null
      && rangeStartMs > rangeEndMs
    ) {
      return null;
    }

    return {
      ownerUserId,
      mode: query.mode,
      displayDirection: query.displayDirection,
      sort,
      sortDirection,
      cursor,
      limit,
      rangeStartMs,
      rangeEndMs
    };
  }

  private matchesActivityRateRange(
    record: UserRateRecord,
    rangeStartMs: number | null,
    rangeEndMs: number | null
  ): boolean {
    if (rangeStartMs === null && rangeEndMs === null) {
      return true;
    }
    const happenedAtMs = this.userRateSortValue(record);
    if (rangeStartMs !== null && happenedAtMs < rangeStartMs) {
      return false;
    }
    if (rangeEndMs !== null && happenedAtMs > rangeEndMs) {
      return false;
    }
    return true;
  }

  private compareActivityRates(
    left: UserRateRecord,
    right: UserRateRecord,
    query: NormalizedActivityRateRecordQuery
  ): number {
    if (query.sort === 'distance') {
      const distanceDelta = this.userRateDistanceValue(left) - this.userRateDistanceValue(right);
      if (distanceDelta !== 0) {
        return distanceDelta;
      }
      return left.id.localeCompare(right.id);
    }

    if (query.sort === 'relevance') {
      const relevanceDelta = this.userRateRelevanceScore(right) - this.userRateRelevanceScore(left);
      if (relevanceDelta !== 0) {
        return relevanceDelta;
      }
      return right.id.localeCompare(left.id);
    }

    const happenedAtDelta = query.sortDirection === 'asc'
      ? this.userRateSortValue(left) - this.userRateSortValue(right)
      : this.userRateSortValue(right) - this.userRateSortValue(left);
    if (happenedAtDelta !== 0) {
      return happenedAtDelta;
    }
    return query.sortDirection === 'asc'
      ? left.id.localeCompare(right.id)
      : right.id.localeCompare(left.id);
  }

  private parseSortableTimestamp(value: string | undefined): number | null {
    if (!value) {
      return null;
    }
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
  }

  private parseActivityRateCursor(value: string | null | undefined): ActivityRateCursorPayload | null {
    if (!value) {
      return null;
    }
    try {
      const parsed = JSON.parse(value) as Partial<ActivityRateCursorPayload>;
      const id = typeof parsed.id === 'string' ? parsed.id.trim() : '';
      if (!id) {
        return null;
      }
      return {
        id,
        happenedAtMs: Number.isFinite(parsed.happenedAtMs) ? Math.max(0, Math.trunc(Number(parsed.happenedAtMs))) : 0,
        distanceMeters: Number.isFinite(parsed.distanceMeters) ? Math.max(0, Math.trunc(Number(parsed.distanceMeters))) : 0,
        relevanceScore: Number.isFinite(parsed.relevanceScore) ? Math.max(0, Number(parsed.relevanceScore)) : 0
      };
    } catch {
      return null;
    }
  }

  private serializeActivityRateCursor(record: UserRateRecord): string {
    return JSON.stringify({
      id: record.id,
      happenedAtMs: this.userRateSortValue(record),
      distanceMeters: this.userRateDistanceValue(record),
      relevanceScore: this.userRateRelevanceScore(record)
    } satisfies ActivityRateCursorPayload);
  }

  /** Storage upgrade only. Ordinary writes maintain these counters in the member repository. */
  private initializeCommunityCounters(state: AppMemorySchema): AppMemorySchema {
    const missing = state.communityGroups.ids.filter(id => state.communityGroups.byId[id].pendingMembers === undefined);
    if (!missing.length) return state;
    const pending = new Map(missing.map(id => [id, 0]));
    for (const member of Object.values(state[ACTIVITY_MEMBERS_TABLE_NAME].byId))
      if (member.ownerType === 'community' && member.status === 'pending' && pending.has(member.ownerId))
        pending.set(member.ownerId, pending.get(member.ownerId)! + 1);
    const byId = { ...state.communityGroups.byId };
    for (const id of missing) byId[id] = { ...byId[id], pendingMembers: pending.get(id)! };
    return { ...state, communityGroups: { ...state.communityGroups, byId } };
  }

  private normalizeState(value: unknown, fallback = this.createEmptyState(), rebuildProjections = false): AppMemorySchema {
    const source = (value && typeof value === 'object') ? value as Partial<AppMemorySchema> : {};
    const usersSource = source[USERS_TABLE_NAME] as Partial<AppMemorySchema[typeof USERS_TABLE_NAME]> | undefined;
    const assetsSource = source[ASSETS_TABLE_NAME] as Partial<AppMemorySchema[typeof ASSETS_TABLE_NAME]> | undefined;
    const assetRequestsSource = source[ASSET_REQUESTS_TABLE_NAME] as Partial<AppMemorySchema[typeof ASSET_REQUESTS_TABLE_NAME]> | undefined;
    const activityMembersSource = source[ACTIVITY_MEMBERS_TABLE_NAME] as Partial<AppMemorySchema[typeof ACTIVITY_MEMBERS_TABLE_NAME]> | undefined;
    const activityResourcesSource = source[ACTIVITY_RESOURCES_TABLE_NAME] as Partial<AppMemorySchema[typeof ACTIVITY_RESOURCES_TABLE_NAME]> | undefined;
    const activitySubEventGroupsSource = source[ACTIVITY_SUB_EVENT_GROUPS_TABLE_NAME] as Partial<AppMemorySchema[typeof ACTIVITY_SUB_EVENT_GROUPS_TABLE_NAME]> | undefined;
    const activitySubEventStageRuntimeSource = source[ACTIVITY_SUB_EVENT_STAGE_RUNTIME_TABLE_NAME] as Partial<AppMemorySchema[typeof ACTIVITY_SUB_EVENT_STAGE_RUNTIME_TABLE_NAME]> | undefined;
    const ratesSource = source[USER_RATES_TABLE_NAME] as Partial<AppMemorySchema[typeof USER_RATES_TABLE_NAME]> | undefined;
    const outboxSource = source[USER_RATES_OUTBOX_TABLE_NAME] as Partial<AppMemorySchema[typeof USER_RATES_OUTBOX_TABLE_NAME]> | undefined;
    const filterPreferencesSource = source[USER_FILTER_PREFERENCES_TABLE_NAME] as Partial<AppMemorySchema[typeof USER_FILTER_PREFERENCES_TABLE_NAME]> | undefined;
    const chatsSource = source[CHATS_TABLE_NAME] as Partial<AppMemorySchema[typeof CHATS_TABLE_NAME]> | undefined;
    const chatMessagesSource = source[CHAT_MESSAGES_TABLE_NAME] as Partial<AppMemorySchema[typeof CHAT_MESSAGES_TABLE_NAME]> | undefined;
    const mingleSource = source[MINGLE_SESSIONS_TABLE_NAME] as Partial<AppMemorySchema[typeof MINGLE_SESSIONS_TABLE_NAME]> | undefined;
    const feedbackSource = source[FEEDBACK_STATES_TABLE_NAME] as Partial<AppMemorySchema[typeof FEEDBACK_STATES_TABLE_NAME]> | undefined;
    const eventTicketsSource = source[EVENT_TICKETS_TABLE_NAME] as Partial<AppMemorySchema[typeof EVENT_TICKETS_TABLE_NAME]> | undefined;
    const helpCenterSource = source[HELP_CENTER_TABLE_NAME] as Partial<AppMemorySchema[typeof HELP_CENTER_TABLE_NAME]> | undefined;
    const calendarsSource = source[SERVICE_PROVIDER_CALENDARS_TABLE_NAME] as AppMemorySchema[typeof SERVICE_PROVIDER_CALENDARS_TABLE_NAME] | undefined;
    const servicesSource = source[SERVICE_OFFERINGS_TABLE_NAME] as AppMemorySchema[typeof SERVICE_OFFERINGS_TABLE_NAME] | undefined;
    const announcementsSource = source[COMMUNITY_ANNOUNCEMENTS_TABLE_NAME] as AppMemorySchema[typeof COMMUNITY_ANNOUNCEMENTS_TABLE_NAME] | undefined;
    const casesSource = source[COMMUNITY_CASES_TABLE_NAME] as AppMemorySchema[typeof COMMUNITY_CASES_TABLE_NAME] | undefined;
    const evaluationSource = source[FEEDBACK_EVALUATIONS_TABLE_NAME] as AppMemorySchema[typeof FEEDBACK_EVALUATIONS_TABLE_NAME] | undefined;
    const evaluationById = { ...(evaluationSource?.byId ?? {}) };
    const caseById = { ...(casesSource?.byId ?? {}) };
    const tasksSource = source[COMMUNITY_TASKS_TABLE_NAME] as AppMemorySchema[typeof COMMUNITY_TASKS_TABLE_NAME] | undefined;
    const campaignsSource = source[CAMPAIGNS_TABLE_NAME] as AppMemorySchema[typeof CAMPAIGNS_TABLE_NAME] | undefined;
    const communityGroupsSource = source[COMMUNITY_GROUPS_TABLE_NAME] as AppMemorySchema[typeof COMMUNITY_GROUPS_TABLE_NAME] | undefined;
    const photoFeedSource = source[PHOTO_FEED_TABLE_NAME] as Partial<AppMemorySchema[typeof PHOTO_FEED_TABLE_NAME]> | undefined;
    const ideaPostsSource = source[IDEA_POSTS_TABLE_NAME] as Partial<AppMemorySchema[typeof IDEA_POSTS_TABLE_NAME]> | undefined;
    const notificationsSource = source[NOTIFICATIONS_TABLE_NAME] as Partial<AppMemorySchema[typeof NOTIFICATIONS_TABLE_NAME]> | undefined;
    const contactsSource = source[CONTACTS_TABLE_NAME] as Partial<AppMemorySchema[typeof CONTACTS_TABLE_NAME]> | undefined;
    const profileExperiencesSource = source[PROFILE_EXPERIENCES_TABLE_NAME] as Partial<AppMemorySchema[typeof PROFILE_EXPERIENCES_TABLE_NAME]> | undefined;
    const shareTokensSource = source[SHARE_TOKENS_TABLE_NAME] as Partial<AppMemorySchema[typeof SHARE_TOKENS_TABLE_NAME]> | undefined;
    const eventsSource = source[EVENTS_TABLE_NAME] as Partial<AppMemorySchema[typeof EVENTS_TABLE_NAME]> | undefined;
    const userRatesOutboxById = this.normalizeUserRatesOutboxById(
      outboxSource?.byId,
      fallback[USER_RATES_OUTBOX_TABLE_NAME].byId
    );
    const byId = this.normalizeUserRatesById(ratesSource?.byId, fallback[USER_RATES_TABLE_NAME].byId);
    let ids = this.normalizeIdList(ratesSource?.ids, fallback[USER_RATES_TABLE_NAME].ids);
    let campaignProjection = ratesSource?.campaignProjection;
    if (rebuildProjections || !campaignProjection) {
      ids = ids.filter(id => !byId[id]?.aggregated);
      for (const [id, row] of Object.entries(byId)) if (row.aggregated) delete byId[id];
      const records = Object.values({
        ...byId,
        ...Object.fromEntries(Object.values(userRatesOutboxById).filter(row => row.status === 'pending').map(row => [row.payload.id, row.payload]))
      });
      campaignProjection = projectCampaignRateRecords(records);
      for (const summary of projectPairRateRecords(records, Object.values(activityMembersSource?.byId ?? {}))) {
        byId[summary.id] = summary;
        ids.push(summary.id);
      }
    }
    const contactsByOwnerUserId = this.normalizeContactsByOwnerUserId(
      contactsSource?.byOwnerUserId,
      fallback[CONTACTS_TABLE_NAME].byOwnerUserId
    );
    const chatsById = chatsSource?.byId && typeof chatsSource.byId === 'object'
      ? { ...chatsSource.byId }
      : { ...fallback[CHATS_TABLE_NAME].byId };
    const chatMessagesById = chatMessagesSource?.byId && typeof chatMessagesSource.byId === 'object'
      ? { ...chatMessagesSource.byId }
      : { ...fallback[CHAT_MESSAGES_TABLE_NAME].byId };
    const chatMessageIds = Array.isArray(chatMessagesSource?.ids)
      ? chatMessagesSource.ids.map(id => String(id))
      : [...fallback[CHAT_MESSAGES_TABLE_NAME].ids];
    const chatMessageIdsByChatKey = chatMessagesSource?.idsByChatKey && typeof chatMessagesSource.idsByChatKey === 'object'
      ? Object.fromEntries(
          Object.entries(chatMessagesSource.idsByChatKey)
            .filter((entry): entry is [string, string[]] => Array.isArray(entry[1]))
            .map(([chatKey, ids]) => [chatKey, ids.map(id => String(id))])
        )
      : { ...fallback[CHAT_MESSAGES_TABLE_NAME].idsByChatKey };
    return {
      [ASSETS_TABLE_NAME]: {
        byId: this.normalizeAssetsById(assetsSource?.byId, fallback[ASSETS_TABLE_NAME].byId),
        ids: this.normalizeIdList(assetsSource?.ids, fallback[ASSETS_TABLE_NAME].ids),
        idsByOwnerUserId: this.normalizeAssetsIdsByOwnerUserId(assetsSource)
      },
      [ASSET_REQUESTS_TABLE_NAME]: {
        byId: this.normalizeAssetRequestsById(assetRequestsSource?.byId, fallback[ASSET_REQUESTS_TABLE_NAME].byId),
        ids: this.normalizeIdList(assetRequestsSource?.ids, fallback[ASSET_REQUESTS_TABLE_NAME].ids),
        idsByOwnerKey: this.normalizeAssetRequestsIdsByOwnerKey(assetRequestsSource)
      },
      [ACTIVITY_MEMBERS_TABLE_NAME]: {
        byId: this.normalizeActivityMembersById(activityMembersSource?.byId, fallback[ACTIVITY_MEMBERS_TABLE_NAME].byId),
        ids: this.normalizeIdList(activityMembersSource?.ids, fallback[ACTIVITY_MEMBERS_TABLE_NAME].ids),
        idsByOwnerKey: this.normalizeActivityMembersIdsByOwnerKey(activityMembersSource)
      },
      [ACTIVITY_RESOURCES_TABLE_NAME]: {
        byId: this.normalizeActivityResourcesById(activityResourcesSource?.byId, fallback[ACTIVITY_RESOURCES_TABLE_NAME].byId),
        ids: this.normalizeIdList(activityResourcesSource?.ids, fallback[ACTIVITY_RESOURCES_TABLE_NAME].ids),
        idsByOwnerKey: this.normalizeActivityResourcesIdsByOwnerKey(activityResourcesSource)
      },
      [ACTIVITY_SUB_EVENT_GROUPS_TABLE_NAME]: {
        byId: this.normalizeActivitySubEventGroupsById(
          activitySubEventGroupsSource?.byId,
          fallback[ACTIVITY_SUB_EVENT_GROUPS_TABLE_NAME].byId
        ),
        ids: this.normalizeIdList(
          activitySubEventGroupsSource?.ids,
          fallback[ACTIVITY_SUB_EVENT_GROUPS_TABLE_NAME].ids
        ),
        idsByOwnerKey: this.normalizeActivitySubEventGroupsIdsByOwnerKey(activitySubEventGroupsSource)
      },
      [ACTIVITY_SUB_EVENT_STAGE_RUNTIME_TABLE_NAME]: {
        byId: this.normalizeActivitySubEventStageRuntimeById(
          activitySubEventStageRuntimeSource?.byId,
          fallback[ACTIVITY_SUB_EVENT_STAGE_RUNTIME_TABLE_NAME].byId
        ),
        ids: this.normalizeIdList(
          activitySubEventStageRuntimeSource?.ids,
          fallback[ACTIVITY_SUB_EVENT_STAGE_RUNTIME_TABLE_NAME].ids
        ),
        idsByOwnerKey: this.normalizeActivitySubEventStageRuntimeIdsByOwnerKey(activitySubEventStageRuntimeSource)
      },
      [USERS_TABLE_NAME]: {
        byId: usersSource?.byId && typeof usersSource.byId === 'object'
          ? { ...usersSource.byId }
          : { ...fallback[USERS_TABLE_NAME].byId },
        ids: Array.isArray(usersSource?.ids)
          ? usersSource.ids.map(id => String(id))
          : [...fallback[USERS_TABLE_NAME].ids]
      },
      [USER_RATES_TABLE_NAME]: {
        campaignProjection, byId, ids,
        idsByRelevantUserId: this.normalizeUserRatesIdsByRelevantUserId(byId, ids)
      },
      [USER_RATES_OUTBOX_TABLE_NAME]: {
        byId: userRatesOutboxById,
        ids: Array.isArray(outboxSource?.ids)
          ? outboxSource.ids.map(id => String(id)).filter(id => Boolean(userRatesOutboxById[id]))
          : fallback[USER_RATES_OUTBOX_TABLE_NAME].ids.filter(id => Boolean(userRatesOutboxById[id]))
      },
      [USER_FILTER_PREFERENCES_TABLE_NAME]: {
        byId: filterPreferencesSource?.byId && typeof filterPreferencesSource.byId === 'object'
          ? { ...filterPreferencesSource.byId }
          : { ...fallback[USER_FILTER_PREFERENCES_TABLE_NAME].byId },
        ids: Array.isArray(filterPreferencesSource?.ids)
          ? filterPreferencesSource.ids.map(id => String(id))
          : [...fallback[USER_FILTER_PREFERENCES_TABLE_NAME].ids]
      },
      [CHATS_TABLE_NAME]: {
        byId: chatsById,
        ids: Array.isArray(chatsSource?.ids)
          ? chatsSource.ids.map(id => String(id))
          : [...fallback[CHATS_TABLE_NAME].ids]
      },
      [CHAT_MESSAGES_TABLE_NAME]: {
        byId: chatMessagesById,
        ids: chatMessageIds,
        idsByChatKey: chatMessageIdsByChatKey
      },
      [MINGLE_SESSIONS_TABLE_NAME]: {
        byId: mingleSource?.byId && typeof mingleSource.byId === 'object' ? { ...mingleSource.byId } : {},
        ids: Array.isArray(mingleSource?.ids) ? mingleSource.ids.map(String) : []
      },
      [FEEDBACK_STATES_TABLE_NAME]: {
        byId: feedbackSource?.byId && typeof feedbackSource.byId === 'object'
          ? { ...feedbackSource.byId }
          : { ...fallback[FEEDBACK_STATES_TABLE_NAME].byId },
        ids: Array.isArray(feedbackSource?.ids)
          ? feedbackSource.ids.map(id => String(id))
          : [...fallback[FEEDBACK_STATES_TABLE_NAME].ids]
      },
      [EVENT_TICKETS_TABLE_NAME]: {
        byId: eventTicketsSource?.byId && typeof eventTicketsSource.byId === 'object'
          ? { ...eventTicketsSource.byId }
          : { ...fallback[EVENT_TICKETS_TABLE_NAME].byId },
        ids: Array.isArray(eventTicketsSource?.ids)
          ? eventTicketsSource.ids.map(id => String(id))
          : [...fallback[EVENT_TICKETS_TABLE_NAME].ids]
      },
      [HELP_CENTER_TABLE_NAME]: {
        baseGroups: helpCenterSource?.baseGroups ?? {},
        seeded: helpCenterSource?.seeded === true || fallback[HELP_CENTER_TABLE_NAME].seeded === true,
        activeRevisionId: typeof helpCenterSource?.activeRevisionId === 'string'
          ? helpCenterSource.activeRevisionId
          : fallback[HELP_CENTER_TABLE_NAME].activeRevisionId,
        seededKinds: helpCenterSource?.seededKinds && typeof helpCenterSource.seededKinds === 'object'
          ? { ...helpCenterSource.seededKinds }
          : { ...(fallback[HELP_CENTER_TABLE_NAME].seededKinds ?? {}) },
        activeRevisionIdsByKind: helpCenterSource?.activeRevisionIdsByKind && typeof helpCenterSource.activeRevisionIdsByKind === 'object'
          ? { ...helpCenterSource.activeRevisionIdsByKind }
          : { ...(fallback[HELP_CENTER_TABLE_NAME].activeRevisionIdsByKind ?? {}) },
        revisionsById: helpCenterSource?.revisionsById && typeof helpCenterSource.revisionsById === 'object'
          ? { ...helpCenterSource.revisionsById }
          : { ...fallback[HELP_CENTER_TABLE_NAME].revisionsById },
        revisionIds: Array.isArray(helpCenterSource?.revisionIds)
          ? helpCenterSource.revisionIds.map(id => String(id))
          : [...fallback[HELP_CENTER_TABLE_NAME].revisionIds],
        auditById: helpCenterSource?.auditById && typeof helpCenterSource.auditById === 'object'
          ? { ...helpCenterSource.auditById }
          : { ...fallback[HELP_CENTER_TABLE_NAME].auditById },
        auditIds: Array.isArray(helpCenterSource?.auditIds)
          ? helpCenterSource.auditIds.map(id => String(id))
          : [...fallback[HELP_CENTER_TABLE_NAME].auditIds],
        guideFieldsById: helpCenterSource?.guideFieldsById && typeof helpCenterSource.guideFieldsById === 'object'
          ? { ...helpCenterSource.guideFieldsById }
          : { ...(fallback[HELP_CENTER_TABLE_NAME].guideFieldsById ?? {}) },
        guideFieldIds: Array.isArray(helpCenterSource?.guideFieldIds)
          ? helpCenterSource.guideFieldIds.map(id => String(id))
          : [...(fallback[HELP_CENTER_TABLE_NAME].guideFieldIds ?? [])],
        privacyConsentsById: helpCenterSource?.privacyConsentsById && typeof helpCenterSource.privacyConsentsById === 'object'
          ? { ...helpCenterSource.privacyConsentsById }
          : { ...(fallback[HELP_CENTER_TABLE_NAME].privacyConsentsById ?? {}) },
        privacyConsentIds: Array.isArray(helpCenterSource?.privacyConsentIds)
          ? helpCenterSource.privacyConsentIds.map(id => String(id))
          : [...(fallback[HELP_CENTER_TABLE_NAME].privacyConsentIds ?? [])]
      },
      [CONTENT_MODERATION_TABLE_NAME]: source[CONTENT_MODERATION_TABLE_NAME] ?? fallback[CONTENT_MODERATION_TABLE_NAME],
      [SERVICE_PROVIDER_CALENDARS_TABLE_NAME]: {byId:{...(calendarsSource?.byId??{})},ids:[...(calendarsSource?.ids??[])]},
      [SERVICE_OFFERINGS_TABLE_NAME]: { byId: { ...(servicesSource?.byId ?? {}) }, ids: [...(servicesSource?.ids ?? [])] },
      [COMMUNITY_ANNOUNCEMENTS_TABLE_NAME]: { byId: { ...(announcementsSource?.byId ?? {}) }, ids: [...(announcementsSource?.ids ?? [])] },
      [FEEDBACK_EVALUATIONS_TABLE_NAME]: { byId: evaluationById, ids: Object.keys(evaluationById) },
      [COMMUNITY_CASES_TABLE_NAME]: { byId: caseById, ids: [...(casesSource?.ids ?? [])] },
      [COMMUNITY_TASKS_TABLE_NAME]: { byId: { ...(tasksSource?.byId ?? {}) }, ids: [...(tasksSource?.ids ?? [])] },
      [CAMPAIGNS_TABLE_NAME]: { byId: { ...(campaignsSource?.byId ?? {}) }, ids: [...(campaignsSource?.ids ?? [])] },
      [COMMUNITY_GROUPS_TABLE_NAME]: { byId: { ...(communityGroupsSource?.byId ?? {}) }, ids: [...(communityGroupsSource?.ids ?? [])] },
      [PHOTO_FEED_TABLE_NAME]: {
        byId: { ...(photoFeedSource?.byId ?? fallback[PHOTO_FEED_TABLE_NAME].byId) },
        ids: [...(photoFeedSource?.ids ?? fallback[PHOTO_FEED_TABLE_NAME].ids)]
      },
      [IDEA_POSTS_TABLE_NAME]: {
        seeded: ideaPostsSource?.seeded === true || fallback[IDEA_POSTS_TABLE_NAME].seeded === true,
        byId: ideaPostsSource?.byId && typeof ideaPostsSource.byId === 'object'
          ? { ...ideaPostsSource.byId }
          : { ...fallback[IDEA_POSTS_TABLE_NAME].byId },
        ids: Array.isArray(ideaPostsSource?.ids)
          ? ideaPostsSource.ids.map(id => String(id))
          : [...fallback[IDEA_POSTS_TABLE_NAME].ids]
      },
      [NOTIFICATIONS_TABLE_NAME]: {
        byId: notificationsSource?.byId && typeof notificationsSource.byId === 'object'
          ? { ...notificationsSource.byId }
          : { ...fallback[NOTIFICATIONS_TABLE_NAME].byId },
        ids: Array.isArray(notificationsSource?.ids)
          ? notificationsSource.ids.map(id => String(id))
          : [...fallback[NOTIFICATIONS_TABLE_NAME].ids],
        idsByRecipientUserId: notificationsSource?.idsByRecipientUserId
          && typeof notificationsSource.idsByRecipientUserId === 'object'
          ? Object.fromEntries(
              Object.entries(notificationsSource.idsByRecipientUserId)
                .filter((entry): entry is [string, string[]] => Array.isArray(entry[1]))
                .map(([userId, ids]) => [userId, ids.map(id => String(id))])
            )
          : { ...fallback[NOTIFICATIONS_TABLE_NAME].idsByRecipientUserId },
        mutedByUserId: notificationsSource?.mutedByUserId
          && typeof notificationsSource.mutedByUserId === 'object'
          ? Object.fromEntries(
              Object.entries(notificationsSource.mutedByUserId)
                .map(([userId, muted]) => [userId, muted === true])
            )
          : { ...fallback[NOTIFICATIONS_TABLE_NAME].mutedByUserId },
        seededUserIds: Array.isArray(notificationsSource?.seededUserIds)
          ? notificationsSource.seededUserIds.map(userId => String(userId))
          : [...fallback[NOTIFICATIONS_TABLE_NAME].seededUserIds]
      },
      [CONTACTS_TABLE_NAME]: {
        chatAccessById: { ...(contactsSource?.chatAccessById ?? {}) },
        byOwnerUserId: contactsByOwnerUserId,
        ownerUserIds: Object.keys(contactsByOwnerUserId)
      },
      [PROFILE_EXPERIENCES_TABLE_NAME]: {
        byUserId: this.normalizeProfileExperiencesByUserId(profileExperiencesSource?.byUserId, fallback[PROFILE_EXPERIENCES_TABLE_NAME].byUserId),
        userIds: Array.isArray(profileExperiencesSource?.userIds)
          ? profileExperiencesSource.userIds.map(id => String(id))
          : [...fallback[PROFILE_EXPERIENCES_TABLE_NAME].userIds]
      },
      [SHARE_TOKENS_TABLE_NAME]: {
        byToken: shareTokensSource?.byToken && typeof shareTokensSource.byToken === 'object'
          ? { ...shareTokensSource.byToken }
          : { ...fallback[SHARE_TOKENS_TABLE_NAME].byToken },
        tokens: Array.isArray(shareTokensSource?.tokens)
          ? shareTokensSource.tokens.map(token => String(token))
          : [...fallback[SHARE_TOKENS_TABLE_NAME].tokens]
      },
      [EVENTS_TABLE_NAME]: {
        byId: eventsSource?.byId && typeof eventsSource.byId === 'object'
          ? { ...eventsSource.byId }
          : { ...fallback[EVENTS_TABLE_NAME].byId },
        ids: Array.isArray(eventsSource?.ids)
          ? eventsSource.ids.map(id => String(id))
          : [...fallback[EVENTS_TABLE_NAME].ids]
      }
    };
  }

  private canUseStorage(): boolean {
    return this.storageEnabled && typeof localStorage !== 'undefined';
  }

  private get storageKey(): string {
    return appMemoryDbStorageKey(this.storageScope);
  }

  private get indexedDbName(): string {
    return appScopedIndexedDbName(this.storageScope);
  }

  private normalizeActivityMembersById(
    value: unknown,
    fallback: AppMemorySchema[typeof ACTIVITY_MEMBERS_TABLE_NAME]['byId']
  ): AppMemorySchema[typeof ACTIVITY_MEMBERS_TABLE_NAME]['byId'] {
    return value && typeof value === 'object'
      ? { ...(value as AppMemorySchema[typeof ACTIVITY_MEMBERS_TABLE_NAME]['byId']) }
      : { ...fallback };
  }

  private normalizeActivityResourcesById(
    value: unknown,
    fallback: AppMemorySchema[typeof ACTIVITY_RESOURCES_TABLE_NAME]['byId']
  ): AppMemorySchema[typeof ACTIVITY_RESOURCES_TABLE_NAME]['byId'] {
    return value && typeof value === 'object'
      ? { ...(value as AppMemorySchema[typeof ACTIVITY_RESOURCES_TABLE_NAME]['byId']) }
      : { ...fallback };
  }

  private normalizeActivitySubEventGroupsById(
    value: unknown,
    fallback: AppMemorySchema[typeof ACTIVITY_SUB_EVENT_GROUPS_TABLE_NAME]['byId']
  ): AppMemorySchema[typeof ACTIVITY_SUB_EVENT_GROUPS_TABLE_NAME]['byId'] {
    return value && typeof value === 'object'
      ? { ...(value as AppMemorySchema[typeof ACTIVITY_SUB_EVENT_GROUPS_TABLE_NAME]['byId']) }
      : { ...fallback };
  }

  private normalizeActivitySubEventStageRuntimeById(
    value: unknown,
    fallback: AppMemorySchema[typeof ACTIVITY_SUB_EVENT_STAGE_RUNTIME_TABLE_NAME]['byId']
  ): AppMemorySchema[typeof ACTIVITY_SUB_EVENT_STAGE_RUNTIME_TABLE_NAME]['byId'] {
    return value && typeof value === 'object'
      ? { ...(value as AppMemorySchema[typeof ACTIVITY_SUB_EVENT_STAGE_RUNTIME_TABLE_NAME]['byId']) }
      : { ...fallback };
  }

  private normalizeAssetsById(
    value: unknown,
    fallback: AppMemorySchema[typeof ASSETS_TABLE_NAME]['byId']
  ): AppMemorySchema[typeof ASSETS_TABLE_NAME]['byId'] {
    return value && typeof value === 'object'
      ? { ...(value as AppMemorySchema[typeof ASSETS_TABLE_NAME]['byId']) }
      : { ...fallback };
  }

  private normalizeAssetRequestsById(
    value: unknown,
    fallback: AppMemorySchema[typeof ASSET_REQUESTS_TABLE_NAME]['byId']
  ): AppMemorySchema[typeof ASSET_REQUESTS_TABLE_NAME]['byId'] {
    return value && typeof value === 'object'
      ? { ...(value as AppMemorySchema[typeof ASSET_REQUESTS_TABLE_NAME]['byId']) }
      : { ...fallback };
  }

  private normalizeUserRatesById(
    value: unknown,
    fallback: AppMemorySchema[typeof USER_RATES_TABLE_NAME]['byId']
  ): AppMemorySchema[typeof USER_RATES_TABLE_NAME]['byId'] {
    const source = value && typeof value === 'object'
      ? value as Record<string, unknown>
      : fallback as Record<string, unknown>;
    const next: AppMemorySchema[typeof USER_RATES_TABLE_NAME]['byId'] = {};
    for (const [id, record] of Object.entries(source)) {
      const normalized = this.normalizeUserRateRecord(record);
      if (normalized) {
        next[id] = normalized;
      }
    }
    return next;
  }

  private normalizeUserRatesOutboxById(
    value: unknown,
    fallback: AppMemorySchema[typeof USER_RATES_OUTBOX_TABLE_NAME]['byId']
  ): AppMemorySchema[typeof USER_RATES_OUTBOX_TABLE_NAME]['byId'] {
    const source = value && typeof value === 'object'
      ? value as Record<string, unknown>
      : fallback as Record<string, unknown>;
    const next: AppMemorySchema[typeof USER_RATES_OUTBOX_TABLE_NAME]['byId'] = {};
    for (const [id, record] of Object.entries(source)) {
      if (!record || typeof record !== 'object') {
        continue;
      }
      const outboxRecord = record as UserRateOutboxRecord;
      const payload = this.normalizeUserRateRecord(outboxRecord.payload);
      if (!payload) {
        continue;
      }
      next[id] = {
        ...outboxRecord,
        payload
      };
    }
    return next;
  }

  private normalizeUserRateRecord(value: unknown): UserRateRecord | null {
    if (!value || typeof value !== 'object') {
      return null;
    }
    const source = value as Partial<UserRateRecord>;
    const normalized: UserRateRecord = {
      campaignId: typeof source.campaignId === 'string' ? source.campaignId.trim() || null : null,
      id: this.normalizeRateText(source.id),
      fromUserId: this.normalizeRateText(source.fromUserId),
      toUserId: this.normalizeRateText(source.toUserId),
      rate: this.normalizeRateNumber(source.rate),
      mode: source.mode === 'pair' ? 'pair' : 'single',
      createdAtIso: this.normalizeRateText(source.createdAtIso),
      updatedAtIso: this.normalizeRateText(source.updatedAtIso)
    };
    const ownerUserId = this.normalizeRateText(source.ownerUserId);
    if (ownerUserId) {
      normalized.ownerUserId = ownerUserId;
    }
    const displayId = this.normalizeRateText(source.displayId);
    if (displayId) {
      normalized.displayId = displayId;
    }
    if (
      source.displayDirection === 'given'
      || source.displayDirection === 'received'
      || source.displayDirection === 'mutual'
      || source.displayDirection === 'met'
    ) {
      normalized.displayDirection = source.displayDirection;
    }
    if (source.socialContext === 'separated-friends' || source.socialContext === 'friends-in-common') {
      normalized.socialContext = source.socialContext;
    }
    const bridgeUserId = this.normalizeRateText(source.bridgeUserId);
    if (bridgeUserId) {
      normalized.bridgeUserId = bridgeUserId;
    }
    if (Number.isFinite(Number(source.bridgeCount))) {
      normalized.bridgeCount = Math.max(0, Math.trunc(Number(source.bridgeCount)));
    }
    if (Number.isFinite(Number(source.scoreGiven))) {
      normalized.scoreGiven = this.normalizeRateNumber(source.scoreGiven);
    }
    if (Number.isFinite(Number(source.scoreReceived))) {
      normalized.scoreReceived = this.normalizeRateNumber(source.scoreReceived);
    }
    const eventName = this.normalizeRateText(source.eventName);
    if (eventName) {
      normalized.eventName = eventName;
    }
    const happenedAtIso = this.normalizeRateText(source.happenedAtIso);
    if (happenedAtIso) {
      normalized.happenedAtIso = happenedAtIso;
    }
    if (Number.isFinite(Number(source.distanceMetersExact))) {
      normalized.distanceMetersExact = Math.max(0, Math.trunc(Number(source.distanceMetersExact)));
    } else {
      normalized.distanceMetersExact = 0;
    }
    if (source.met === true) {
      normalized.met = true;
    }
    if (source.aggregated === true) {
      normalized.aggregated = true;
      normalized.ratedUserIds = this.normalizeIdList(source.ratedUserIds, []);
      normalized.voteCount = source.voteCount;
      normalized.detailedVoteCount = source.detailedVoteCount;
    }
    if (source.ratingSnapshot) normalized.ratingSnapshot = source.ratingSnapshot;
    if (source.ratingSnapshots) normalized.ratingSnapshots = source.ratingSnapshots;
    return normalized;
  }

  private normalizeRateText(value: unknown): string {
    return `${value ?? ''}`.trim();
  }

  private normalizeRateNumber(value: unknown): number {
    if (!Number.isFinite(Number(value))) {
      return 0;
    }
    return Number(value);
  }

  private normalizeProfileExperiencesByUserId(
    value: unknown,
    fallback: AppMemorySchema[typeof PROFILE_EXPERIENCES_TABLE_NAME]['byUserId']
  ): AppMemorySchema[typeof PROFILE_EXPERIENCES_TABLE_NAME]['byUserId'] {
    if (!value || typeof value !== 'object') {
      return { ...fallback };
    }

    const next: AppMemorySchema[typeof PROFILE_EXPERIENCES_TABLE_NAME]['byUserId'] = {};
    for (const [userId, entries] of Object.entries(value as Record<string, unknown>)) {
      if (!userId.trim() || !Array.isArray(entries)) {
        continue;
      }
      next[userId] = entries
        .filter((entry): entry is Record<string, unknown> => !!entry && typeof entry === 'object')
        .map(entry => ({
          id: `${entry['id'] ?? ''}`.trim(),
          type: `${entry['type'] ?? 'Workspace'}`.trim() as AppMemorySchema[typeof PROFILE_EXPERIENCES_TABLE_NAME]['byUserId'][string][number]['type'],
          title: `${entry['title'] ?? ''}`.trim(),
          org: `${entry['org'] ?? ''}`.trim(),
          city: `${entry['city'] ?? ''}`.trim(),
          dateFrom: `${entry['dateFrom'] ?? ''}`.trim(),
          dateTo: `${entry['dateTo'] ?? ''}`.trim(),
          description: `${entry['description'] ?? ''}`.trim()
        }))
        .filter(entry => entry.id.length > 0);
    }
    return next;
  }

  private normalizeContactsByOwnerUserId(
    value: unknown,
    fallback: AppMemorySchema[typeof CONTACTS_TABLE_NAME]['byOwnerUserId']
  ): AppMemorySchema[typeof CONTACTS_TABLE_NAME]['byOwnerUserId'] {
    if (!value || typeof value !== 'object') {
      return { ...fallback };
    }

    const next: AppMemorySchema[typeof CONTACTS_TABLE_NAME]['byOwnerUserId'] = {};
    for (const [ownerUserId, contacts] of Object.entries(value as Record<string, unknown>)) {
      const normalizedOwnerUserId = ownerUserId.trim();
      if (!normalizedOwnerUserId || !Array.isArray(contacts)) {
        continue;
      }
      const normalizedContacts = contacts
        .filter((contact): contact is Record<string, unknown> => !!contact && typeof contact === 'object')
        .map(contact => this.normalizeContact(contact))
        .filter((contact): contact is StoredContact => Boolean(contact));
      if (normalizedContacts.length > 0) {
        next[normalizedOwnerUserId] = normalizedContacts;
      }
    }
    return next;
  }

  private normalizeContact(value: Record<string, unknown>): StoredContact | null {
    const id = `${value['id'] ?? ''}`.trim();
    const userId = `${value['userId'] ?? ''}`.trim();
    if (!id && !userId) {
      return null;
    }
    return {
      id: id || userId,
      userId,
      name: `${value['name'] ?? ''}`.trim() || 'Contact',
      initials: `${value['initials'] ?? ''}`.trim(),
      gender: value['gender'] === 'woman' ? 'woman' : 'man',
      city: `${value['city'] ?? ''}`.trim(),
      avatarUrl: `${value['avatarUrl'] ?? ''}`.trim(),
      headline: `${value['headline'] ?? ''}`.trim(),
      createdAtIso: `${value['createdAtIso'] ?? ''}`.trim(),
      updatedAtIso: `${value['updatedAtIso'] ?? ''}`.trim(),
      methods: (Array.isArray(value['methods']) ? value['methods'] : [])
        .filter((method): method is Record<string, unknown> => !!method && typeof method === 'object')
        .map(method => this.normalizeContactMethod(method))
        .filter((method): method is ContactMethodDraft => Boolean(method))
    };
  }

  private normalizeContactMethod(value: Record<string, unknown>): ContactMethodDraft | null {
    const type = `${value['type'] ?? ''}`.trim() as ContactMethodType;
    const methodType: ContactMethodType = [
      'phone',
      'sms',
      'whatsapp',
      'email',
      'facebook',
      'instagram',
      'telegram',
      'linkedin',
      'website'
    ].includes(type) ? type : 'phone';
    const methodValue = `${value['value'] ?? ''}`.trim();
    if (!methodValue) {
      return null;
    }
    return {
      id: `${value['id'] ?? ''}`.trim(),
      type: methodType,
      value: methodValue
    };
  }

  private normalizeIdList(value: unknown, fallback: readonly string[]): string[] {
    return Array.isArray(value)
      ? value.map(id => String(id))
      : [...fallback];
  }

  private normalizeActivityMembersIdsByOwnerKey(
    source: Partial<AppMemorySchema[typeof ACTIVITY_MEMBERS_TABLE_NAME]> | undefined
  ): Record<string, string[]> {
    const normalizedById = this.normalizeActivityMembersById(source?.byId, {});
    const normalizedIds = this.normalizeIdList(source?.ids, []);
    return this.normalizeOwnerIndex(source?.idsByOwnerKey, normalizedById, normalizedIds);
  }

  private normalizeAssetRequestsIdsByOwnerKey(
    source: Partial<AppMemorySchema[typeof ASSET_REQUESTS_TABLE_NAME]> | undefined
  ): Record<string, string[]> {
    const normalizedById = this.normalizeAssetRequestsById(source?.byId, {});
    const normalizedIds = this.normalizeIdList(source?.ids, []);
    return this.normalizeOwnerIndex(source?.idsByOwnerKey, normalizedById, normalizedIds);
  }

  private normalizeActivityResourcesIdsByOwnerKey(
    source: Partial<AppMemorySchema[typeof ACTIVITY_RESOURCES_TABLE_NAME]> | undefined
  ): Record<string, string[]> {
    const normalizedById = this.normalizeActivityResourcesById(source?.byId, {});
    const normalizedIds = this.normalizeIdList(source?.ids, []);
    return this.normalizeOwnerIndex(source?.idsByOwnerKey, normalizedById, normalizedIds);
  }

  private normalizeActivitySubEventStageRuntimeIdsByOwnerKey(
    source: Partial<AppMemorySchema[typeof ACTIVITY_SUB_EVENT_STAGE_RUNTIME_TABLE_NAME]> | undefined
  ): Record<string, string[]> {
    const normalizedById = this.normalizeActivitySubEventStageRuntimeById(source?.byId, {});
    const normalizedIds = this.normalizeIdList(source?.ids, []);
    return this.normalizeOwnerIndex(source?.idsByOwnerKey, normalizedById, normalizedIds);
  }

  private normalizeActivitySubEventGroupsIdsByOwnerKey(
    source: Partial<AppMemorySchema[typeof ACTIVITY_SUB_EVENT_GROUPS_TABLE_NAME]> | undefined
  ): Record<string, string[]> {
    const normalizedById = this.normalizeActivitySubEventGroupsById(source?.byId, {});
    const normalizedIds = this.normalizeIdList(source?.ids, []);
    return this.normalizeOwnerIndex(source?.idsByOwnerKey, normalizedById, normalizedIds);
  }

  private normalizeAssetsIdsByOwnerUserId(
    source: Partial<AppMemorySchema[typeof ASSETS_TABLE_NAME]> | undefined
  ): Record<string, string[]> {
    const normalizedById = this.normalizeAssetsById(source?.byId, {});
    const normalizedIds = this.normalizeIdList(source?.ids, []);
    const next: Record<string, string[]> = {};

    const rawIndex = source?.idsByOwnerUserId;
    if (rawIndex && typeof rawIndex === 'object') {
      for (const [ownerUserId, ids] of Object.entries(rawIndex)) {
        if (!Array.isArray(ids) || !ownerUserId.trim()) {
          continue;
        }
        next[ownerUserId] = ids
          .map(id => String(id))
          .filter(id => Boolean(normalizedById[id]));
      }
    }

    for (const id of normalizedIds) {
      const record = normalizedById[id];
      const ownerUserId = typeof record?.ownerUserId === 'string' ? record.ownerUserId.trim() : '';
      if (!ownerUserId) {
        continue;
      }
      const bucket = next[ownerUserId] ?? [];
      if (!bucket.includes(id)) {
        bucket.push(id);
      }
      next[ownerUserId] = bucket;
    }

    return next;
  }

  private normalizeUserRatesIdsByRelevantUserId(
    normalizedById: Record<string, UserRateRecord>, normalizedIds: string[]
  ): Record<string, string[]> {
    const next: Record<string, string[]> = {};
    for (const id of normalizedIds) {
      const record = normalizedById[id];
      if (!record) {
        continue;
      }
      const relevantUserIds = new Set(
        [record.ownerUserId, record.fromUserId, record.toUserId]
          .map(value => typeof value === 'string' ? value.trim() : '')
          .filter(Boolean)
      );

      for (const userId of relevantUserIds) {
        if (record.aggregated && record.ratedUserIds?.includes(userId)) continue;
        (next[userId] ??= []).push(id);
      }
    }

    for (const ids of Object.values(next)) {
      ids.sort((leftId, rightId) => {
        const left = normalizedById[leftId];
        const right = normalizedById[rightId];
        return this.userRateSortValue(right) - this.userRateSortValue(left);
      });
    }

    return next;
  }

  private userRateSortValue(record: { happenedAtIso?: string; updatedAtIso?: string; createdAtIso?: string } | null | undefined): number {
    const value = record?.happenedAtIso ?? record?.updatedAtIso ?? record?.createdAtIso ?? '';
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  private userRateDistanceValue(record: { distanceMetersExact?: number } | null | undefined): number {
    if (Number.isFinite(record?.distanceMetersExact)) {
      return Math.max(0, Math.trunc(Number(record?.distanceMetersExact)));
    }
    return 0;
  }

  private userRateRelevanceScore(record: UserRateRecord | null | undefined): number {
    const scoreGiven = Number.isFinite(record?.scoreGiven)
      ? Math.max(0, Number(record?.scoreGiven))
      : (Number.isFinite(record?.rate) ? Math.max(0, Number(record?.rate)) : 0);
    const scoreReceived = Number.isFinite(record?.scoreReceived)
      ? Math.max(0, Number(record?.scoreReceived))
      : 0;

    if (record?.displayDirection === 'mutual') {
      return scoreGiven + scoreReceived;
    }

    return scoreGiven > 0 ? scoreGiven : 5;
  }
}

@Injectable({
  providedIn: 'root'
})
export class LocalMemoryDb extends AppMemoryDb {
  protected override get storageScope(): AppStorageScope {
    return 'demo';
  }
}

@Injectable({
  providedIn: 'root'
})
export class HttpMemoryDb extends AppMemoryDb {
  protected override get storageScope(): AppStorageScope {
    return 'http';
  }
}
