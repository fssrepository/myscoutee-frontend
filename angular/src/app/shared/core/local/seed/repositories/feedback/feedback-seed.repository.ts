import { ActivityMembersBuilder } from '../../../../base/builders/events/activity-members.builder';
import { FEEDBACK_STATES_TABLE_NAME } from '../../../source/entity/feedback/feedback.entity';
import type { FeedbackStateRecord } from '../../../source/entity/feedback/feedback.entity';
import { Injectable, inject } from '@angular/core';

import { APP_STATIC_DATA } from '../../../../common/app-static-data';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import { ACTIVITY_MEMBERS_TABLE_NAME } from '../../../source/entity/common/activity.entity';
import type { WorkspaceUserRecord } from '../../../source/entity/accounts/workspace-user.entity';
import type { ActivityEventRecord } from '../../../../contracts/common/activity.interface';
import { SeedFeedbackBuilder } from '../../builders';

interface EventMemberIds {
  acceptedMemberUserIds: string[];
  pendingMemberUserIds: string[];
}

@Injectable({
  providedIn: 'root'
})
export class SeedFeedbackRepository {
  private static readonly FEEDBACK_UNLOCK_DELAY_MS = 2 * 60 * 60 * 1000;
  private static readonly ORGANIZER_FEEDBACK_SHOWCASE_TARGET_COUNT = 3;

  private static readonly feedbackOptions = {
    feedbackUnlockDelayMs: SeedFeedbackRepository.FEEDBACK_UNLOCK_DELAY_MS,
    eventOverallOptions: APP_STATIC_DATA.feedbackEventOverallOptions,
    hostImproveOptions: APP_STATIC_DATA.feedbackHostImproveOptions,
    attendeeCollabOptions: APP_STATIC_DATA.feedbackAttendeeCollabOptions,
    attendeeRejoinOptions: APP_STATIC_DATA.feedbackAttendeeRejoinOptions,
    personalityTraitOptions: APP_STATIC_DATA.feedbackPersonalityTraitOptions
  };

  private readonly memoryDb = inject(WorkspaceLocalMemoryDb);

  seedDefaults(
    seedUsers: readonly WorkspaceUserRecord[],
    itemsByUserId: ReadonlyMap<string, readonly ActivityEventRecord[]>
  ): boolean {
    if (seedUsers.length === 0) {
      return false;
    }

    const usersById = new Map(seedUsers.map(user => [user.id, user]));
    const currentTable = this.memoryDb.read()[FEEDBACK_STATES_TABLE_NAME];
    const nextById = { ...currentTable.byId };
    const nextIds = [...currentTable.ids];
    let changed = false;

    for (const activeUser of seedUsers) {
      const eventRecords = itemsByUserId.get(activeUser.id)?.filter(record => record.type === 'events') ?? [];
      if (eventRecords.length === 0) {
        continue;
      }
      const seededRecords = SeedFeedbackBuilder.buildSeededPersistedStates({
        eventRecords,
        users: usersById,
        activeUser,
        ...SeedFeedbackRepository.feedbackOptions
      });

      for (const record of seededRecords) {
        if (nextById[record.id]) {
          continue;
        }
        nextById[record.id] = record;
        nextIds.push(record.id);
        changed = true;
      }
    }

    if (this.seedOrganizerFeedbackShowcaseRecords(usersById, nextById, nextIds, itemsByUserId)) {
      changed = true;
    }

    if (!changed) {
      return false;
    }

    this.memoryDb.write(state => ({
      ...state,
      [FEEDBACK_STATES_TABLE_NAME]: {
        byId: nextById,
        ids: nextIds
      }
    }));
    return true;
  }

  private seedOrganizerFeedbackShowcaseRecords(
    usersById: ReadonlyMap<string, WorkspaceUserRecord>,
    nextById: Record<string, FeedbackStateRecord>,
    nextIds: string[],
    itemsByUserId: ReadonlyMap<string, readonly ActivityEventRecord[]>
  ): boolean {
    const hostedEventById = new Map<string, ActivityEventRecord>();
    let changed = false;

    for (const user of usersById.values()) {
      for (const record of itemsByUserId.get(user.id) ?? []) {
        const eventId = record.id?.trim() ?? '';
        if (!eventId || !ActivityMembersBuilder.isEventAdminRecord(record, user.id) || record.status === 'T') {
          continue;
        }
        const current = hostedEventById.get(eventId);
        if (
          !current
          || (!this.isPublishedEventStatus(current.status) && this.isPublishedEventStatus(record.status))
        ) {
          hostedEventById.set(eventId, record);
        }
      }
    }

    for (const record of hostedEventById.values()) {
      const hostUserId = record.creatorUserId?.trim() || record.userId?.trim();
      const hostUser = hostUserId ? usersById.get(hostUserId) : null;
      if (!hostUser) {
        continue;
      }

      const summary = this.activityMemberSummaryByOwner('event', record.id);
      const viewerUserIds = this.organizerFeedbackShowcaseViewerUserIds(record, hostUser.id, usersById, summary);
      if (viewerUserIds.length === 0) {
        continue;
      }

      let visibleEntryCount = viewerUserIds.filter(userId =>
        this.hasOrganizerVisibleFeedback(nextById[`${userId}::${record.id}`])
      ).length;
      if (visibleEntryCount >= SeedFeedbackRepository.ORGANIZER_FEEDBACK_SHOWCASE_TARGET_COUNT) {
        continue;
      }

      const feedbackEventSnapshot = this.toFeedbackEventSnapshotForViewers(record, viewerUserIds, summary);
      for (const viewerUserId of viewerUserIds) {
        if (visibleEntryCount >= SeedFeedbackRepository.ORGANIZER_FEEDBACK_SHOWCASE_TARGET_COUNT) {
          break;
        }
        const existingRecord = nextById[`${viewerUserId}::${record.id}`];
        if (this.hasOrganizerVisibleFeedback(existingRecord)) {
          continue;
        }
        const seededRecord = SeedFeedbackBuilder.buildSeededSubmittedState({
          eventRecord: feedbackEventSnapshot,
          users: usersById,
          activeUser: usersById.get(viewerUserId)!,
          ...SeedFeedbackRepository.feedbackOptions,
          seedKey: `organizer-showcase:${record.id}:${viewerUserId}`
        });
        if (!seededRecord) {
          continue;
        }
        nextById[seededRecord.id] = seededRecord;
        if (!existingRecord) {
          nextIds.push(seededRecord.id);
        }
        visibleEntryCount += 1;
        changed = true;
      }
    }

    return changed;
  }

  private hasOrganizerVisibleFeedback(record: FeedbackStateRecord | undefined): boolean {
    if (!record) {
      return false;
    }
    return Boolean(record.organizerNote?.trim()) || Object.keys(record.answersByCardId ?? {}).length > 0;
  }

  private organizerFeedbackShowcaseViewerUserIds(
    record: ActivityEventRecord,
    hostUserId: string,
    usersById: ReadonlyMap<string, WorkspaceUserRecord>,
    summary: EventMemberIds
  ): string[] {
    const memberUserIds = [...new Set([
      ...summary.acceptedMemberUserIds,
      ...summary.pendingMemberUserIds
    ].map(userId => `${userId}`.trim()).filter(Boolean))]
      .filter(userId => userId !== hostUserId && usersById.has(userId));
    if (memberUserIds.length > 0) {
      return memberUserIds;
    }

    const candidates = [...usersById.keys()]
      .map(id => id.trim())
      .filter(userId => userId && userId !== hostUserId);
    if (candidates.length === 0) {
      return [];
    }

    const seed = this.hashText(`organizer-feedback-viewers:${record.id}`);
    const selected: string[] = [];
    for (let index = 0; index < candidates.length && selected.length < SeedFeedbackRepository.ORGANIZER_FEEDBACK_SHOWCASE_TARGET_COUNT; index += 1) {
      const candidate = candidates[(seed + (index * 5)) % candidates.length];
      if (selected.includes(candidate)) {
        continue;
      }
      selected.push(candidate);
    }
    return selected;
  }

  private toFeedbackEventSnapshotForViewers(
    record: ActivityEventRecord, viewerUserIds: readonly string[], summary: EventMemberIds
  ): ActivityEventRecord {
    const accepted = new Set(ActivityMembersBuilder.normalizeUserIds([...summary.acceptedMemberUserIds, ...viewerUserIds]));
    const acceptedMemberUserIds = [...accepted];
    const pendingMemberUserIds = summary.pendingMemberUserIds.filter(userId => !accepted.has(userId));
    return {
      ...record,
      activity: 0,
      acceptedMembers: Math.max(record.acceptedMembers, acceptedMemberUserIds.length),
      capacityTotal: Math.max(record.capacityTotal, acceptedMemberUserIds.length),
      acceptedMemberUserIds,
      pendingMemberUserIds
    };
  }

  private activityMemberSummaryByOwner(ownerType: 'event' | 'asset', ownerId: string): EventMemberIds {
    const ownerKey = `${ownerType}:${ownerId.trim()}`;
    const table = this.memoryDb.read()[ACTIVITY_MEMBERS_TABLE_NAME];
    const summary: EventMemberIds = { acceptedMemberUserIds: [], pendingMemberUserIds: [] };
    for (const id of table.idsByOwnerKey[ownerKey] ?? []) {
      const record = table.byId[id];
      if (record?.status === 'accepted') summary.acceptedMemberUserIds.push(record.userId);
      else if (record?.status === 'pending') summary.pendingMemberUserIds.push(record.userId);
    }
    return summary;
  }

  private hashText(value: string): number {
    let hash = 0;
    for (let index = 0; index < value.length; index += 1) {
      hash = ((hash << 5) - hash) + value.charCodeAt(index);
      hash |= 0; // NOSONAR S7767: intentional signed 32-bit overflow for stable seed IDs; Math.trunc changes the hash.
    }
    return Math.abs(hash);
  }

  private isPublishedEventStatus(status: ActivityEventRecord['status'] | null | undefined): boolean {
    return `${status ?? 'A'}`.trim() === 'A';
  }
}
