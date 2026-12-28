import { impressionScores } from '../../../source/repositories/feedback/impression-score';
import { mergeSeedUsers } from '@fssrepository/myscoutee-base/app/shared/core/local/seed/repositories/accounts/seed-users';
import { copyIdCollection } from '../../../common/record-collection';
import { appendOwnerIds } from '../../../common/record-collection';
import { copyOwnerIdIndex } from '../../../common/record-collection';
import { AssetCardBuilder } from '../../../../base/builders/assets/asset-card.builder';
import { EVENTS_TABLE_NAME } from '../../../source/entity/events/event.entity';
import { FEEDBACK_STATES_TABLE_NAME } from '../../../source/entity/feedback/feedback.entity';
import { EVENT_TICKETS_TABLE_NAME } from '../../../source/entity/events/event-ticket.entity';
import { USER_FILTER_PREFERENCES_TABLE_NAME, USER_RATES_OUTBOX_TABLE_NAME, USER_RATES_TABLE_NAME } from '../../../source/entity/affinity/rate.entity';
import { USERS_TABLE_NAME } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/accounts/user.entity';
import type { WorkspaceUserRecord, UsersRecordCollection } from '../../../source/entity/accounts/workspace-user.entity';
import { Injectable, inject } from '@angular/core';

import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import * as AppConstants from '../../../../common/workspace-constants';
import { ASSETS_TABLE_NAME, type AssetRecord, type AssetsRecordCollection } from '../../../source/entity/assets/asset.entity';


import {
  defaultUserGameFilterPreferences,
  type ActivityEventRecord
} from '../../../../contracts/common/activity.interface';

import { UserProfileState } from '../../../../common/user-profile-state';
import { LocalUserFilterPreferencesMapper } from '../../../source/mappers';
import { SeedUserBuilder, SeedUserImpressionsBuilder } from '../../builders';

interface SeededActivityCountSources {
  invitationItems?: ReadonlyArray<{ unread: number }>;
  eventsCount?: number;
  hostingItems?: ReadonlyArray<{ activity: number; status: ActivityEventRecord['status'] }>;
  rateItems?: readonly unknown[];
  carsCount?: number;
  accommodationCount?: number;
  suppliesCount?: number;
  carsPending?: number;
  accommodationPending?: number;
  suppliesPending?: number;
  ticketsCount?: number;
  contactsCount?: number;
  feedbackCount?: number;
  feedbackOwnEventsCount?: number;
}

@Injectable({
  providedIn: 'root'
})
export class SeedUsersRepository {
  private static readonly DEFAULT_DEMO_USERS_COUNT = 50;
  private static readonly INITIAL_FEEDBACK_UNLOCK_DELAY_MS = 2 * 60 * 60 * 1000;

  private readonly memoryDb = inject(WorkspaceLocalMemoryDb);
  private initialized = false;

  async whenReady(): Promise<void> {
    await this.memoryDb.whenReady();
  }

  queryUserById(userId: string): WorkspaceUserRecord | null {
    const normalizedUserId = `${userId ?? ''}`.trim();
    if (!normalizedUserId) {
      return null;
    }
    const user = this.memoryDb.read()[USERS_TABLE_NAME].byId[normalizedUserId];
    return user ?? null;
  }

  upsertUser(user: WorkspaceUserRecord): WorkspaceUserRecord {
    const userId = `${user.id ?? ''}`.trim();
    if (!userId) {
      return user;
    }
    const saved = user.id === userId ? user : { ...user, id: userId };
    this.memoryDb.write(currentState => {
      const usersTable = currentState[USERS_TABLE_NAME];
      return {
        ...currentState,
        [USERS_TABLE_NAME]: {
          byId: {
            ...usersTable.byId,
            [userId]: saved
          },
          ids: usersTable.ids.includes(userId)
            ? [...usersTable.ids]
            : [...usersTable.ids, userId]
        }
      };
    });
    return saved;
  }

  seedDefaults(): WorkspaceUserRecord[] {
    if (this.initialized) {
      this.synchronizeSeededTicketCounts();
      return this.queryUsersFromTable();
    }
    const state = this.memoryDb.read();
    const usersTable = state[USERS_TABLE_NAME];
    const seededUsers = SeedUserBuilder.buildExpandedDemoUsers(
      SeedUsersRepository.DEFAULT_DEMO_USERS_COUNT
    );
    const current = usersTable.ids.length ? usersTable : { ids: [], byId: {} };
    const merged = mergeSeedUsers(current, seededUsers, (existing, seed) => this.migrateUser(existing, seed));
    if (merged !== usersTable) {
      this.memoryDb.write(state => ({ ...state, [USERS_TABLE_NAME]: merged }));
    }
    this.initialized = true;
    this.synchronizeSeededTicketCounts();

    return this.queryUsersFromTable();
  }

  private synchronizeSeededTicketCounts(): void {
    const usersTable = this.memoryDb.read()[USERS_TABLE_NAME];
    let changed = false;
    const byId: UsersRecordCollection['byId'] = { ...usersTable.byId };
    for (const userId of usersTable.ids) {
      const user = usersTable.byId[userId];
      if (!user) {
        continue;
      }
      const tickets = this.countTicketItemsByUser(userId);
      if (user.activities.tickets === tickets && user.activities.asset?.tickets === tickets) {
        continue;
      }
      byId[userId] = {
        ...user,
        activities: {
          ...user.activities,
          tickets,
          asset: {
            ...user.activities.asset,
            tickets
          }
        }
      };
      changed = true;
    }
    if (!changed) {
      return;
    }
    this.memoryDb.write(currentState => ({
      ...currentState,
      [USERS_TABLE_NAME]: {
        byId,
        ids: [...usersTable.ids]
      }
    }));
  }

  seedDefaultUserFilterPreferencesForUsers(userIds: readonly string[]): boolean {
    const state = this.memoryDb.read();
    const filterTable = state[USER_FILTER_PREFERENCES_TABLE_NAME];
    const missingUsers = [...new Set(userIds.map(id => id.trim()))]
      .filter(id => id && !Object.prototype.hasOwnProperty.call(filterTable.byId, id))
      .map(id => state[USERS_TABLE_NAME].byId[id])
      .filter((user): user is WorkspaceUserRecord => !!user);
    if (missingUsers.length === 0) {
      return false;
    }
    this.memoryDb.write(current => ({
      ...current,
      [USER_FILTER_PREFERENCES_TABLE_NAME]: {
        byId: {
          ...filterTable.byId,
          ...Object.fromEntries(missingUsers.map(user => [user.id,
            LocalUserFilterPreferencesMapper.toRecord(defaultUserGameFilterPreferences(user.gender))
          ]))
        },
        ids: [...filterTable.ids, ...missingUsers.map(user => user.id)]
      }
    }));
    return true;
  }

  stampSeededActivityCountsForUser(userId: string): boolean {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return false;
    }
    const table = this.memoryDb.read()[USERS_TABLE_NAME];
    const user = table.byId[normalizedUserId];
    if (!user) {
      return false;
    }
    const stampedUser = this.applySeededActivityCounts(user);
    if (this.sameActivityCounts(user, stampedUser)) {
      return false;
    }

    this.memoryDb.write(currentState => ({
      ...currentState,
      [USERS_TABLE_NAME]: {
        byId: {
          ...currentState[USERS_TABLE_NAME].byId,
          [normalizedUserId]: stampedUser
        },
        ids: [...currentState[USERS_TABLE_NAME].ids]
      }
    }));
    return true;
  }

  stampSeededImpressionsForUser(userId: string): boolean {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return false;
    }
    const table = this.memoryDb.read()[USERS_TABLE_NAME];
    const user = table.byId[normalizedUserId];
    if (!user) {
      return false;
    }
    const stampedUser = SeedUserImpressionsBuilder.withSeededImpressions(user) as WorkspaceUserRecord;
    const score = impressionScores(this.memoryDb.read(), [normalizedUserId]).get(normalizedUserId) ?? 0;
    stampedUser.impressions = { ...stampedUser.impressions, score };
    if (this.sameImpressions(user, stampedUser)) {
      return false;
    }

    this.memoryDb.write(currentState => ({
      ...currentState,
      [USERS_TABLE_NAME]: {
        byId: {
          ...currentState[USERS_TABLE_NAME].byId,
          [normalizedUserId]: stampedUser
        },
        ids: [...currentState[USERS_TABLE_NAME].ids]
      }
    }));
    return true;
  }

  private migrateUser(existing: WorkspaceUserRecord, seed: WorkspaceUserRecord): WorkspaceUserRecord {
    const patch: Partial<WorkspaceUserRecord> = {};
    if (this.shouldStampCurrentProfileFormVersion(existing, seed)) patch.profileFormVersion = seed.profileFormVersion;
    if (existing.locationCoordinates == null && seed.locationCoordinates) {
      patch.locationCoordinates = { ...seed.locationCoordinates };
    }
    if (!existing.partitionKey && seed.partitionKey) patch.partitionKey = seed.partitionKey;
    if (existing.profileDetails == null && seed.profileDetails) patch.profileDetails = structuredClone(seed.profileDetails);
    if (!existing.paymentTotals && seed.paymentTotals) {
      patch.paymentTotals = {
        outgoing: { ...seed.paymentTotals.outgoing },
        incoming: { ...seed.paymentTotals.incoming },
        all: { ...seed.paymentTotals.all }
      };
    }
    return Object.keys(patch).length ? { ...existing, ...patch } : existing;
  }

  private shouldStampCurrentProfileFormVersion(existing: WorkspaceUserRecord, seeded: WorkspaceUserRecord): boolean {
    const existingVersion = Math.trunc(Number(existing.profileFormVersion) || 0);
    const seededVersion = Math.trunc(Number(seeded.profileFormVersion) || 0);
    return existingVersion <= 0
      && seededVersion > 0
      && this.hasRequiredProfileFields(existing);
  }

  private hasRequiredProfileFields(user: WorkspaceUserRecord): boolean {
    return Boolean(
      user.name?.trim()
      && user.birthday?.trim()
      && user.city?.trim()
      && user.height?.trim()
      && user.physique?.trim()
      && (user.languages ?? []).some(language => language.trim().length > 0)
    );
  }

  private queryUsersFromTable(): WorkspaceUserRecord[] {
    const users = this.memoryDb.read()[USERS_TABLE_NAME];
    return users.ids
      .map(id => users.byId[id])
      .filter((user): user is WorkspaceUserRecord => Boolean(user) && !user.workspaceGroupId);
  }

  private applySeededActivityCounts(user: WorkspaceUserRecord): WorkspaceUserRecord {
    if (UserProfileState.isEmptyOnboardingProfile(user)) {
      return {
        ...user,
        activities: {
          game: 0,
          chats: 0,
          invitations: 0,
          events: 0,
          hosting: 0,
          cars: 0,
          accommodation: 0,
          supplies: 0,
          tickets: 0,
          contacts: 0,
          feedback: 0,
          notifications: user.activities?.notifications ?? 0,
          chat: {
            all: 0,
            event: 0,
            subEvent: 0,
            group: 0,
            service: 0,
            appSupport: 0,
            contacts: 0,
            campaign: 0,
            cases: 0,
            groupSupport: 0,
          },
          event: {
            all: 0,
            active: 0,
            pending: 0,
            invitations: 0,
            hosting: 0,
            drafts: 0,
            watchlist: 0,
            trash: 0,
          },
          asset: {
            cars: 0,
            accommodation: 0,
            supplies: 0,
            tickets: 0,
          },
          feedbackCounts: {
            ownEvents: 0,
            pending: 0,
            feedbacked: 0,
            removed: 0,
          },
          adminJobs: user.activities?.adminJobs ?? 0,
          adminMetrics: user.activities?.adminMetrics ?? 0
        }
      };
    }
    return this.applyDerivedActivityCounts(user, {
      invitationItems: this.queryInvitationItemsByUser(user.id),
      eventsCount: this.countUpcomingActiveEventItemsByUser(user.id),
      hostingItems: this.queryHostingItemsByUser(user.id),
      rateItems: this.queryActivityRateItemsByUserId(user.id),
      ...this.countOwnedAssetsByType(user.id),
      ticketsCount: this.countTicketItemsByUser(user.id),
      contactsCount: user.activities?.contacts ?? 0,
      feedbackCount: this.countPendingFeedbackByUser(
        user.id,
        SeedUsersRepository.INITIAL_FEEDBACK_UNLOCK_DELAY_MS
      ),
      feedbackOwnEventsCount: this.countSubmittedFeedbackForOwnedEventsByUser(user.id)
    });
  }

  private applyDerivedActivityCounts(
    user: WorkspaceUserRecord,
    sources: SeededActivityCountSources
  ): WorkspaceUserRecord {
    const normalizeCounter = (value: unknown): number => {
      const count = Number(value);
      return Number.isFinite(count) ? Math.max(0, Math.trunc(count)) : 0;
    };

    const activities = user.activities;
    const chats = normalizeCounter(activities.chats);
    const chat = {
      all: normalizeCounter(activities.chat?.all ?? chats),
      event: normalizeCounter(activities.chat?.event),
      subEvent: normalizeCounter(activities.chat?.subEvent),
      group: normalizeCounter(activities.chat?.group),
      service: normalizeCounter(activities.chat?.service),
      appSupport: normalizeCounter(activities.chat?.appSupport),
      contacts: normalizeCounter(activities.chat?.contacts),
      campaign: normalizeCounter(activities.chat?.campaign),
      cases: normalizeCounter(activities.chat?.cases),
      groupSupport: normalizeCounter(activities.chat?.groupSupport)
    };
    const invitations = sources.invitationItems ? sources.invitationItems.length : activities.invitations;
    const events = Number.isFinite(sources.eventsCount)
      ? normalizeCounter(sources.eventsCount)
      : activities.events;
    const hosting = sources.hostingItems ? sources.hostingItems.length : activities.hosting;
    const game = sources.rateItems ? sources.rateItems.length : activities.game;
    const cars = Number.isFinite(sources.carsCount) ? normalizeCounter(sources.carsCount) : activities.cars;
    const accommodation = Number.isFinite(sources.accommodationCount) ? normalizeCounter(sources.accommodationCount) : activities.accommodation;
    const supplies = Number.isFinite(sources.suppliesCount) ? normalizeCounter(sources.suppliesCount) : activities.supplies;
    const tickets = Number.isFinite(sources.ticketsCount) ? normalizeCounter(sources.ticketsCount) : activities.tickets;
    const contacts = Number.isFinite(sources.contactsCount) ? normalizeCounter(sources.contactsCount) : activities.contacts;
    const fallbackFeedback = Number.isFinite(sources.feedbackCount)
      ? normalizeCounter(sources.feedbackCount)
      : normalizeCounter(activities.feedback);
    const event = activities.event;
    const asset = activities.asset;
    const feedbackCounts = activities.feedbackCounts;
    const hasEventSources = Boolean(sources.invitationItems)
      || Number.isFinite(sources.eventsCount)
      || Boolean(sources.hostingItems);
    const eventPending = normalizeCounter(event?.pending);
    const eventDrafts = sources.hostingItems
      ? sources.hostingItems.filter(item => this.isDraftEventStatus(item.status)).length
      : normalizeCounter(event?.drafts);
    const eventWatchlist = normalizeCounter(event?.watchlist);
    const eventTrash = normalizeCounter(event?.trash);
    const eventActive = hasEventSources ? events : normalizeCounter(event?.active ?? events);
    const eventInvitations = hasEventSources ? invitations : normalizeCounter(event?.invitations ?? invitations);
    const eventHosting = hasEventSources ? hosting : normalizeCounter(event?.hosting ?? hosting);
    const eventAll = hasEventSources
      ? eventActive + eventPending + eventInvitations + eventHosting
      : normalizeCounter(event?.all ?? events + invitations + hosting);
    const assetCars = Number.isFinite(sources.carsCount) ? cars : normalizeCounter(asset?.cars ?? cars);
    const assetAccommodation = Number.isFinite(sources.accommodationCount)
      ? accommodation
      : normalizeCounter(asset?.accommodation ?? accommodation);
    const assetSupplies = Number.isFinite(sources.suppliesCount) ? supplies : normalizeCounter(asset?.supplies ?? supplies);
    const assetTickets = Number.isFinite(sources.ticketsCount) ? tickets : normalizeCounter(asset?.tickets ?? tickets);
    const feedbackPending = Number.isFinite(sources.feedbackCount)
      ? fallbackFeedback
      : normalizeCounter(feedbackCounts?.pending ?? fallbackFeedback);
    const feedbackOwnEvents = Number.isFinite(sources.feedbackOwnEventsCount)
      ? normalizeCounter(sources.feedbackOwnEventsCount)
      : normalizeCounter(feedbackCounts?.ownEvents);
    const feedback = feedbackPending + feedbackOwnEvents;

    return {
      ...user,
      activities: {
        ...activities,
        chats,
        chat,
        invitations,
        events,
        hosting,
        game,
        cars,
        accommodation,
        supplies,
        tickets,
        contacts,
        feedback,
        event: {
          all: eventAll,
          active: eventActive,
          pending: eventPending,
          invitations: eventInvitations,
          hosting: eventHosting,
          drafts: eventDrafts,
          watchlist: eventWatchlist,
          trash: eventTrash,
        },
        asset: {
          cars: assetCars,
          accommodation: assetAccommodation,
          supplies: assetSupplies,
          tickets: assetTickets,
          carsPending: normalizeCounter(sources.carsPending ?? asset?.carsPending),
          accommodationPending: normalizeCounter(sources.accommodationPending ?? asset?.accommodationPending),
          suppliesPending: normalizeCounter(sources.suppliesPending ?? asset?.suppliesPending),
        },
        feedbackCounts: {
          ownEvents: feedbackOwnEvents,
          pending: feedbackPending,
          feedbacked: normalizeCounter(feedbackCounts?.feedbacked),
          removed: normalizeCounter(feedbackCounts?.removed),
        }
      }
    };
  }

  private queryInvitationItemsByUser(userId: string): ReadonlyArray<{ unread: number }> {
    return this.queryUserEventRecords(userId)
      .filter(record => this.eventInvitedMemberUserIds(record).includes(userId.trim()))
      .filter(record => record.status !== 'T')
      .map(record => ({ unread: Math.max(0, Math.trunc(Number(record.unread) || 0)) }));
  }

  private queryHostingItemsByUser(userId: string): ReadonlyArray<{ activity: number; status: ActivityEventRecord['status'] }> {
    return this.queryUserEventRecords(userId)
      .filter(record => this.isEventAdminRecord(record, userId))
      .filter(record => record.status !== 'T')
      .map(record => ({
        activity: Math.max(0, Math.trunc(Number(record.activity) || 0)),
        status: record.status
      }));
  }

  private countUpcomingActiveEventItemsByUser(userId: string): number {
    return this.queryUserEventRecords(userId)
      .filter(record => !this.isEventAdminRecord(record, userId))
      .filter(record => !this.eventInvitedMemberUserIds(record).includes(userId.trim()))
      .filter(record => record.status !== 'T')
      .filter(record => this.isPublishedEventStatus(record.status))
      .length;
  }

  private isPublishedEventStatus(status: ActivityEventRecord['status'] | null | undefined): boolean {
    return `${status ?? 'A'}`.trim() === 'A';
  }

  private isDraftEventStatus(status: ActivityEventRecord['status'] | null | undefined): boolean {
    return `${status ?? ''}`.trim() === 'DR';
  }

  private countTicketItemsByUser(userId: string): number {
    const normalizedUserId = userId.trim();
    const table = this.memoryDb.read()[EVENT_TICKETS_TABLE_NAME];
    return table.ids
      .map(id => table.byId[id])
      .filter(ticket => ticket?.holderUserId === normalizedUserId && ticket.status === 'A')
      .length;
  }

  private countPendingFeedbackByUser(userId: string, feedbackUnlockDelayMs: number): number {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return 0;
    }
    const feedbackTable = this.memoryDb.read()[FEEDBACK_STATES_TABLE_NAME];
    const nowMs = Date.now();
    return this.queryUserEventRecords(normalizedUserId).filter(item => {
      if (
        this.isEventAdminRecord(item, normalizedUserId)
        || this.eventInvitedMemberUserIds(item).includes(normalizedUserId)
        || !this.eventAcceptedMemberUserIds(item).includes(normalizedUserId)
        || item.status === 'T'
      ) {
        return false;
      }
      const endMs = new Date(item.endAtIso ?? '').getTime();
      if (!Number.isFinite(endMs) || nowMs < endMs + feedbackUnlockDelayMs) {
        return false;
      }
      const feedbackRecord = feedbackTable.byId[`${normalizedUserId}::${item.id}`];
      if (!feedbackRecord) {
        return true;
      }
      if (feedbackRecord.removed) {
        return false;
      }
      return !(feedbackRecord.submittedAtIso?.trim());
    }).length;
  }

  private countSubmittedFeedbackForOwnedEventsByUser(userId: string): number {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return 0;
    }
    const ownedEventIds = new Set(
      this.queryUserEventRecords(normalizedUserId)
        .filter(item => this.isEventAdminRecord(item, normalizedUserId) && item.status !== 'T')
        .map(item => item.id.trim())
        .filter(Boolean)
    );
    const feedbackTable = this.memoryDb.read()[FEEDBACK_STATES_TABLE_NAME];
    return feedbackTable.ids.filter(id => {
      const record = feedbackTable.byId[id];
      return Boolean(
        record
        && ownedEventIds.has(record.eventId.trim())
        && record.submittedAtIso?.trim()
        && !record.removed
      );
    }).length;
  }

  private queryActivityRateItemsByUserId(userId: string): readonly unknown[] {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return [];
    }
    const state = this.memoryDb.read();
    const ratesTable = state[USER_RATES_TABLE_NAME];
    const outboxTable = state[USER_RATES_OUTBOX_TABLE_NAME];
    const ids = new Set(ratesTable.idsByRelevantUserId[normalizedUserId] ?? []);
    for (const id of outboxTable.ids) {
      const record = outboxTable.byId[id];
      if (record?.payload?.fromUserId === normalizedUserId || record?.payload?.toUserId === normalizedUserId) {
        ids.add(record.payload.id);
      }
    }
    return [...ids];
  }

  private queryUserEventRecords(userId: string): ActivityEventRecord[] {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return [];
    }
    const table = this.memoryDb.read()[EVENTS_TABLE_NAME];
    const records = table.ids
      .map(id => table.byId[id])
      .filter((record): record is ActivityEventRecord => Boolean(record))
      .filter(record => !this.isGeneratedSlotRecord(record))
      .filter(record =>
        this.isEventAdminRecord(record, normalizedUserId)
        || this.eventAcceptedMemberUserIds(record).includes(normalizedUserId)
        || this.eventPendingRequestMemberUserIds(record).includes(normalizedUserId)
        || this.eventInvitedMemberUserIds(record).includes(normalizedUserId)
      );
    return this.aggregateUserEventRecords(records, normalizedUserId);
  }

  private aggregateUserEventRecords(
    records: readonly ActivityEventRecord[],
    userId: string
  ): ActivityEventRecord[] {
    const byEventId = new Map<string, ActivityEventRecord>();
    for (const record of records) {
      const eventId = `${record.id ?? ''}`.trim();
      if (!eventId) {
        continue;
      }
      const existing = byEventId.get(eventId);
      if (!existing || this.eventRecordPreference(record, userId) > this.eventRecordPreference(existing, userId)) {
        byEventId.set(eventId, record);
      }
    }
    return [...byEventId.values()];
  }

  private eventRecordPreference(record: ActivityEventRecord, userId: string): number {
    return (this.isEventAdminRecord(record, userId) ? 40 : 0)
      + (this.eventInvitedMemberUserIds(record).includes(userId) ? 30 : 0)
      + (this.eventPendingRequestMemberUserIds(record).includes(userId) ? 20 : 0)
      + (this.eventAcceptedMemberUserIds(record).includes(userId) ? 10 : 0)
      + (this.isPublishedEventStatus(record.status) ? 1 : 0);
  }

  private isGeneratedSlotRecord(record: ActivityEventRecord | null | undefined): boolean {
    return Boolean(record?.generated) || record?.eventType === 'slot' || Boolean(record?.parentEventId);
  }

  private isEventAdminRecord(record: ActivityEventRecord, userId: string): boolean {
    const normalizedUserId = `${userId ?? ''}`.trim();
    if (!normalizedUserId) {
      return false;
    }
    return this.normalizeUserIds([record.creatorUserId, ...(record.adminIds ?? [])]).includes(normalizedUserId);
  }

  private eventAcceptedMemberUserIds(record: ActivityEventRecord): string[] {
    return this.normalizeUserIds(record.acceptedMemberUserIds);
  }

  private eventInvitedMemberUserIds(record: ActivityEventRecord): string[] {
    return this.normalizeUserIds(record.invitedMemberUserIds);
  }

  private eventPendingRequestMemberUserIds(record: ActivityEventRecord): string[] {
    return this.normalizeUserIds(record.pendingRequestMemberUserIds);
  }

  private normalizeUserIds(userIds: readonly string[] | undefined): string[] {
    return Array.from(new Set((userIds ?? [])
      .map(userId => `${userId ?? ''}`.trim())
      .filter(userId => userId.length > 0)));
  }

  private countOwnedAssetsByType(userId: string): {
    carsCount: number;
    accommodationCount: number;
    suppliesCount: number;
    carsPending: number;
    accommodationPending: number;
    suppliesPending: number;
  } {
    const normalizedUserId = userId.trim();
    const table = this.normalizeAssetsCollection(this.memoryDb.read()[ASSETS_TABLE_NAME]);
    const counts = {
      carsCount: 0,
      accommodationCount: 0,
      suppliesCount: 0,
      carsPending: 0, accommodationPending: 0, suppliesPending: 0
    };
    if (!normalizedUserId) {
      return counts;
    }
    for (const id of table.idsByOwnerUserId[normalizedUserId] ?? []) {
      const record = table.byId[id];
      if (!record || this.isSuppressedAssetStatus(record.status)) {
        continue;
      }
      const pending = record.requests.filter(request =>
        request.recordStatus !== 'D' && request.status === 'pending' && request.requestKind !== 'manual'
      ).length;
      if (record.type === AppConstants.ASSET_TYPE_TRANSPORT) {
        counts.carsCount += 1;
        counts.carsPending += pending;
      } else if (record.type === AppConstants.ASSET_TYPE_ACCOMMODATION) {
        counts.accommodationCount += 1;
        counts.accommodationPending += pending;
      } else if (record.type === AppConstants.ASSET_TYPE_SUPPLIES) {
        counts.suppliesCount += 1;
        counts.suppliesPending += pending;
      }
    }
    return counts;
  }

  private isSuppressedAssetStatus(status: string | null | undefined): boolean {
    const normalized = this.normalizeAssetStatus(status);
    return normalized === 'UR' || normalized === 'B' || normalized === 'D' || normalized === 'I' || normalized === 'T';
  }

  private normalizeAssetStatus(status: string | null | undefined): string { return AssetCardBuilder.normalizeAssetStatus(status); }

  private normalizeAssetsCollection(value: unknown): AssetsRecordCollection {
    const source = value as Partial<AssetsRecordCollection> | null | undefined;
    const { byId, ids } = copyIdCollection(source, true);
    const index = copyOwnerIdIndex(source?.idsByOwnerUserId, key => key.trim() || null, id => Boolean(byId[id]));
    const idsByOwnerUserId = appendOwnerIds(byId, ids, index, record => `${record?.ownerUserId ?? ''}`.trim());
    return { byId, ids, idsByOwnerUserId };
  }

  private sameActivityCounts(left: WorkspaceUserRecord, right: WorkspaceUserRecord): boolean {
    const normalizeCounter = (value: number | undefined | null): number => {
      return Number.isFinite(Math.trunc(Number(value))) ? Math.trunc(Number(value)) : 0;
    };
    const leftEvent = left.activities.event;
    const rightEvent = right.activities.event;
    const leftChat = left.activities.chat;
    const rightChat = right.activities.chat;
    const leftAsset = left.activities.asset;
    const rightAsset = right.activities.asset;
    const leftFeedback = left.activities.feedbackCounts;
    const rightFeedback = right.activities.feedbackCounts;

    return left.activities.game === right.activities.game
      && left.activities.chats === right.activities.chats
      && left.activities.invitations === right.activities.invitations
      && left.activities.events === right.activities.events
      && left.activities.hosting === right.activities.hosting
      && (left.activities.cars ?? 0) === (right.activities.cars ?? 0)
      && (left.activities.accommodation ?? 0) === (right.activities.accommodation ?? 0)
      && (left.activities.supplies ?? 0) === (right.activities.supplies ?? 0)
      && (left.activities.tickets ?? 0) === (right.activities.tickets ?? 0)
      && (left.activities.contacts ?? 0) === (right.activities.contacts ?? 0)
      && (left.activities.feedback ?? 0) === (right.activities.feedback ?? 0)
      && (left.activities.notifications ?? 0) === (right.activities.notifications ?? 0)
      && Boolean(left.activities.chat) === Boolean(right.activities.chat)
      && normalizeCounter(leftChat?.all) === normalizeCounter(rightChat?.all)
      && normalizeCounter(leftChat?.event) === normalizeCounter(rightChat?.event)
      && normalizeCounter(leftChat?.subEvent) === normalizeCounter(rightChat?.subEvent)
      && normalizeCounter(leftChat?.group) === normalizeCounter(rightChat?.group)
      && normalizeCounter(leftChat?.service) === normalizeCounter(rightChat?.service)
      && normalizeCounter(leftChat?.appSupport) === normalizeCounter(rightChat?.appSupport)
      && normalizeCounter(leftChat?.contacts) === normalizeCounter(rightChat?.contacts)
      && normalizeCounter(leftChat?.groupSupport) === normalizeCounter(rightChat?.groupSupport)
      && Boolean(left.activities.event) === Boolean(right.activities.event)
      && normalizeCounter(leftEvent?.all) === normalizeCounter(rightEvent?.all)
      && normalizeCounter(leftEvent?.active) === normalizeCounter(rightEvent?.active)
      && normalizeCounter(leftEvent?.pending) === normalizeCounter(rightEvent?.pending)
      && normalizeCounter(leftEvent?.invitations) === normalizeCounter(rightEvent?.invitations)
      && normalizeCounter(leftEvent?.hosting) === normalizeCounter(rightEvent?.hosting)
      && normalizeCounter(leftEvent?.drafts) === normalizeCounter(rightEvent?.drafts)
      && normalizeCounter(leftEvent?.trash) === normalizeCounter(rightEvent?.trash)
      && Boolean(left.activities.asset) === Boolean(right.activities.asset)
      && normalizeCounter(leftAsset?.cars) === normalizeCounter(rightAsset?.cars)
      && normalizeCounter(leftAsset?.accommodation) === normalizeCounter(rightAsset?.accommodation)
      && normalizeCounter(leftAsset?.supplies) === normalizeCounter(rightAsset?.supplies)
      && normalizeCounter(leftAsset?.tickets) === normalizeCounter(rightAsset?.tickets)
      && normalizeCounter(leftAsset?.carsPending) === normalizeCounter(rightAsset?.carsPending)
      && normalizeCounter(leftAsset?.accommodationPending) === normalizeCounter(rightAsset?.accommodationPending)
      && normalizeCounter(leftAsset?.suppliesPending) === normalizeCounter(rightAsset?.suppliesPending)
      && Boolean(left.activities.feedbackCounts) === Boolean(right.activities.feedbackCounts)
      && normalizeCounter(leftFeedback?.ownEvents) === normalizeCounter(rightFeedback?.ownEvents)
      && normalizeCounter(leftFeedback?.pending) === normalizeCounter(rightFeedback?.pending)
      && normalizeCounter(leftFeedback?.feedbacked) === normalizeCounter(rightFeedback?.feedbacked)
      && normalizeCounter(leftFeedback?.removed) === normalizeCounter(rightFeedback?.removed)
      && normalizeCounter(left.activities.adminJobs) === normalizeCounter(right.activities.adminJobs)
      && normalizeCounter(left.activities.adminMetrics) === normalizeCounter(right.activities.adminMetrics);
  }

  private sameImpressions(left: WorkspaceUserRecord, right: WorkspaceUserRecord): boolean {
    return JSON.stringify(left.impressions ?? null) === JSON.stringify(right.impressions ?? null);
  }
}
