import { impressionScores } from '../../../source/repositories/feedback/impression-score';
import { mergeSeedUsers } from '@fssrepository/myscoutee-base/app/shared/core/local/seed/repositories/accounts/seed-users';
import { isGeneratedSlotRecord } from '../../../source/repositories/events/event-record-index';
import { AssetCardBuilder } from '../../../../base/builders/assets/asset-card.builder';
import { EVENTS_TABLE_NAME } from '../../../source/entity/events/event.entity';
import { FEEDBACK_STATES_TABLE_NAME } from '../../../source/entity/feedback/feedback.entity';
import { EVENT_TICKETS_TABLE_NAME } from '../../../source/entity/events/event-ticket.entity';
import { USER_FILTER_PREFERENCES_TABLE_NAME, USER_RATES_OUTBOX_TABLE_NAME, USER_RATES_TABLE_NAME } from '../../../source/entity/affinity/rate.entity';
import { USERS_TABLE_NAME } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/accounts/user.entity';
import type { WorkspaceUserRecord } from '../../../source/entity/accounts/workspace-user.entity';
import { Injectable, inject } from '@angular/core';

import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import * as AppConstants from '../../../../common/workspace-constants';
import { ASSETS_TABLE_NAME } from '../../../source/entity/assets/asset.entity';


import {
  defaultUserGameFilterPreferences,
  type ActivityEventRecord
} from '../../../../contracts/common/activity.interface';

import { UserProfileState } from '../../../../common/user-profile-state';
import { LocalUserFilterPreferencesMapper } from '../../../source/mappers';
import { SeedUserBuilder, SeedUserImpressionsBuilder } from '../../builders';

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
          ids: Object.hasOwn(usersTable.byId, userId)
            ? usersTable.ids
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
    const ticketsByHolder = this.ticketCounts();
    let byId = usersTable.byId;
    for (const userId of usersTable.ids) {
      const user = usersTable.byId[userId];
      if (!user) {
        continue;
      }
      const tickets = ticketsByHolder.get(userId) ?? 0;
      if (user.activities.tickets === tickets && user.activities.asset?.tickets === tickets) {
        continue;
      }
      if (byId === usersTable.byId) byId = { ...usersTable.byId };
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
    }
    if (byId === usersTable.byId) {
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
    const user = this.queryUserById(userId);
    if (!user) return false;
    const updated = this.applySeededActivityCounts(user);
    if (this.sameActivityCounts(user, updated)) return false;
    this.upsertUser(updated);
    return true;
  }

  stampSeededImpressionsForUser(userId: string): boolean {
    const user = this.queryUserById(userId);
    if (!user) return false;
    const updated = SeedUserImpressionsBuilder.withSeededImpressions(user) as WorkspaceUserRecord;
    const score = impressionScores(this.memoryDb.read(), [user.id]).get(user.id)!;
    updated.impressions = { ...updated.impressions, score };
    if (JSON.stringify(user.impressions) === JSON.stringify(updated.impressions)) return false;
    this.upsertUser(updated);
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
    const seededVersion = Math.trunc(Number(seeded.profileFormVersion));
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
    const userId = user.id.trim();
    const { invitations, events, hosting, drafts, feedbackPending, feedbackOwnEvents } = this.eventCounts(userId);
    const game = this.activityRateCount(userId);
    const { carsCount: cars, accommodationCount: accommodation, suppliesCount: supplies,
      carsPending, accommodationPending, suppliesPending } = this.countOwnedAssetsByType(userId);
    const tickets = this.ticketCounts().get(userId) ?? 0;
    const normalizeCounter = (value: unknown): number => {
      const count = Number(value);
      return Number.isFinite(count) ? Math.max(0, Math.trunc(count)) : 0;
    };

    const activities = user.activities;
    const { chats, chat } = SeedUserBuilder.chatTotals(activities);
    const contacts = normalizeCounter(activities.contacts);
    const event = activities.event;
    const eventPending = normalizeCounter(event?.pending);
    const feedbackCounts = activities.feedbackCounts;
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
          all: events + eventPending + invitations + hosting,
          active: events,
          pending: eventPending,
          invitations,
          hosting,
          drafts,
          watchlist: normalizeCounter(event?.watchlist),
          trash: normalizeCounter(event?.trash)
        },
        asset: { cars, accommodation, supplies, tickets, carsPending, accommodationPending, suppliesPending },
        feedbackCounts: {
          ownEvents: feedbackOwnEvents,
          pending: feedbackPending,
          feedbacked: normalizeCounter(feedbackCounts?.feedbacked),
          removed: normalizeCounter(feedbackCounts?.removed),
        }
      }
    };
  }

  private ticketCounts(): Map<string, number> {
    const table = this.memoryDb.read()[EVENT_TICKETS_TABLE_NAME];
    const totals = new Map<string, number>();
    for (const id of table.ids) {
      const ticket = table.byId[id];
      if (ticket?.status !== 'A') continue;
      const holder = ticket.holderUserId;
      totals.set(holder, (totals.get(holder) ?? 0) + 1);
    }
    return totals;
  }

  private eventCounts(userId: string) {
    const state = this.memoryDb.read();
    const table = state[EVENTS_TABLE_NAME];
    const feedback = state[FEEDBACK_STATES_TABLE_NAME];
    const includes = (ids?: readonly string[]) => ids?.some(id => id?.trim() === userId) ?? false;
    const selected = new Map<string, {
      record: ActivityEventRecord; admin: boolean; invited: boolean; accepted: boolean; active: boolean; priority: number;
    }>();
    // Keep the first copy on ties, including the original role priority for demo records.
    for (const key of table.ids) {
      const record = table.byId[key];
      const id = record?.id?.trim();
      if (!id || isGeneratedSlotRecord(record)) continue;
      const admin = record.creatorUserId?.trim() === userId || includes(record.adminIds);
      const invited = includes(record.invitedMemberUserIds);
      const pending = includes(record.pendingRequestMemberUserIds);
      const accepted = includes(record.acceptedMemberUserIds);
      if (!admin && !invited && !pending && !accepted) continue;
      const active = (record.status ?? 'A').trim() === 'A';
      const priority = (admin ? 40 : 0) + (invited ? 30 : 0) + (pending ? 20 : 0)
        + (accepted ? 10 : 0) + (active ? 1 : 0);
      if (priority > (selected.get(id)?.priority ?? 0)) {
        selected.set(id, { record, admin, invited, accepted, active, priority });
      }
    }

    const cutoff = Date.now() - SeedUsersRepository.INITIAL_FEEDBACK_UNLOCK_DELAY_MS;
    const owned = new Set<string>();
    let events = 0, invitations = 0, drafts = 0, feedbackPending = 0, feedbackOwnEvents = 0;
    for (const [id, { record, admin, invited, accepted, active }] of selected) {
      if (record.status === 'T') continue;
      if (invited) invitations++;
      if (admin) {
        owned.add(id);
        if (record.status?.trim() === 'DR') drafts++;
      } else if (!invited) {
        if (active) events++;
        if (accepted && Date.parse(record.endAtIso) <= cutoff) {
          const entry = feedback.byId[`${userId}::${record.id}`];
          if (!entry?.removed && !entry?.submittedAtIso?.trim()) feedbackPending++;
        }
      }
    }
    if (owned.size) {
      for (const key of feedback.ids) {
        const entry = feedback.byId[key];
        if (entry && owned.has(entry.eventId.trim()) && !entry.removed && entry.submittedAtIso?.trim()) feedbackOwnEvents++;
      }
    }
    return { events, invitations, hosting: owned.size, drafts, feedbackPending, feedbackOwnEvents };
  }

  private activityRateCount(normalizedUserId: string): number {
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
    return ids.size;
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
    const table = this.memoryDb.read()[ASSETS_TABLE_NAME];
    const counts = {
      carsCount: 0,
      accommodationCount: 0,
      suppliesCount: 0,
      carsPending: 0, accommodationPending: 0, suppliesPending: 0
    };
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
    const normalized = AssetCardBuilder.normalizeAssetStatus(status);
    return normalized === 'UR' || normalized === 'B' || normalized === 'D' || normalized === 'I' || normalized === 'T';
  }

  private sameActivityCounts(left: WorkspaceUserRecord, right: WorkspaceUserRecord): boolean {
    const previous = left.activities;
    const updated = right.activities;
    const sameSection = (section: 'chat' | 'event' | 'asset' | 'feedbackCounts') => {
      const current = previous[section];
      const next = updated[section]!;
      if (!current) return false;
      return Object.entries(next).every(([key, value]) => {
        const stored = current[key as keyof typeof current];
        return (Math.trunc(Number(stored)) || 0) === value;
      });
    };
    return previous.game === updated.game && previous.chats === updated.chats
      && previous.invitations === updated.invitations && previous.events === updated.events
      && previous.hosting === updated.hosting
      && (['cars', 'accommodation', 'supplies', 'tickets', 'contacts', 'feedback', 'notifications',
        'adminJobs', 'adminMetrics'] as const).every(key => (previous[key] ?? 0) === (updated[key] ?? 0))
      && sameSection('chat') && sameSection('event') && sameSection('asset') && sameSection('feedbackCounts');
  }
}
