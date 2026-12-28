import { CONTACTS_TABLE_NAME } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/accounts/profile.entity';
import { syncEventChatRequests } from './event-chat-requests';
import { upsertOwnerCollection } from '../../../common/record-collection';
import { normalizeOwnerCollection } from '../../../common/record-collection';
import { secureRandomUuid } from '@fssrepository/myscoutee-base/app/shared/core/common/secure-random';
import { type ListQuery as SharedListQuery, clampNumber, UiDateUtils } from '@fssrepository/myscoutee-components';

import { isCurrentFollowedEvent } from '../../builders/accounts/following-state.builder';
import { MINGLE_SESSIONS_TABLE_NAME } from '../../entity/events/mingle.entity';
import { EVENTS_TABLE_NAME } from '../../entity/events/event.entity';
import { FEEDBACK_STATES_TABLE_NAME } from '../../entity/feedback/feedback.entity';
import type { ActivityEventRecordCollection } from '../../entity/events/event.entity';
import { USERS_TABLE_NAME, personalBlockBetween } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/accounts/user.entity';
import { Injectable, inject } from '@angular/core';
import { environment } from '../../../../../../../environments/environment';

import { ActivityUtils } from '../../../../base/activity-utils';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import { LocalActivityMembersRepository } from './activity-members.repository';
import { LocalActivitySubEventStageRuntimeMapper } from '../../mappers/common/activity.mapper';
import { LocalActivityEventsMapper } from '../../mappers/events/event.mapper';

import { UserProfileState } from '../../../../common/user-profile-state';
import {
  ActivityEventDetailDTO,
  type ActivityEventExploreQuery,
  type ActivityEventExploreQueryResult,
  type ActivityEventRecord,
  type ActivityEventSubEventsQueryDTO,
  type ActivityEventScopeFilter
} from '../../../../contracts/common/activity.interface';
import {
  ACTIVITY_MEMBERS_TABLE_NAME,
  ACTIVITY_SUB_EVENT_GROUPS_TABLE_NAME,
  ACTIVITY_SUB_EVENT_STAGE_RUNTIME_TABLE_NAME,
  type ActivityMemberRecord,
  type ActivityMembersRecordCollection,
  type ActivitySubEventGroupRecord,
  type ActivitySubEventGroupsRecordCollection,
  type ActivitySubEventStageRuntimeRecord,
  type ActivitySubEventStageRuntimeRecordCollection
} from '../../entity/common/activity.entity';
import type * as ContractTypes from '../../../../contracts';

import type { LocationCoordinates, UserEventCountersDto } from '../../../../contracts/accounts/workspace-user.interface';
import type * as ActivityContracts from '../../../../contracts/common/activity.interface';

import * as AppConstants from '../../../../common/workspace-constants';
import {
  tournamentCurrentStageFromSubEvents,
  tournamentGroupCountForIncoming
} from '../../../../common/tournament-group-count';

interface SubEventParticipantSlotCandidate {
  slot: ActivityContracts.SubEventsSlotDTO;
  eventOwnerIds: Set<string>;
  subEventOwnerIdsByIndex: Map<number, Set<string>>;
  groupOwnerIds: Set<string>;
}

interface ActivityEventActivitiesCursor {
  id: string;
  distanceMeters: number;
  boost: number;
  startAtMs: number;
}

interface ActivityEventActivitiesRecordQueryResult {
  records: ActivityEventRecord[];
  total: number;
  nextCursor: string | null;
}

interface ActivityEventActivitiesPageOptions {
  secondaryFilter: ContractTypes.ActivitiesSecondaryFilter;
  sort: ContractTypes.ActivityEventActivitiesSort;
  view: ContractTypes.ActivitiesView;
}

interface LocalEventRemoval {
  childRooms: ActivityContracts.ActivityMemberOwnerRef[];
  record: ActivityEventRecord;
  rooms: ActivityEventRecord[];
}

interface ActivityEventSubEventsRecordResult {
  parentEventId: string;
  parentRecord: ActivityEventRecord;
}

type ActivityEventExploreSortTuple = readonly [number, number, number, number];

interface ActivityEventExploreCursor {
  id: string;
  tuple: ActivityEventExploreSortTuple;
}

@Injectable({
  providedIn: 'root'
})
export class LocalEventsRepository {
  private buildGeneratedSlotRecord(parent: ActivityEventRecord, table: ActivityEventRecordCollection, membersTable: ActivityMembersRecordCollection, template: ContractTypes.EventSlotTemplateDTO, startAt: Date, endAt: Date, definitions: ActivityContracts.SubEventDefinitionDTO[]): ActivityEventRecord {
    const sourceId = this.buildGeneratedSlotSourceId(parent.id, template.id, startAt);
    const existing = this.computePreferredEventRecords(table)
          .find(record => record.id === sourceId && this.isGeneratedSlotRecord(record))
          ?? null;
    const slotMembers = this.generatedSlotMembers(parent, membersTable, sourceId, existing, definitions);
    return {
          id: sourceId,
          userId: LocalEventsRepository.SLOT_READ_MODEL_USER_ID,
          type: 'events',
          status: parent.status,
          adminIds: [...slotMembers.adminUserIds],
          avatar: parent.avatar,
          title: parent.title,
          subtitle: parent.subtitle,
          timeframe: this.buildGeneratedSlotTimeframe(startAt, endAt),
          inviter: null,
          unread: 0,
          activity: 0,
          trashedAtIso: null,
          creatorUserId: LocalEventsRepository.SLOT_READ_MODEL_USER_ID,
          creatorName: parent.creatorName,
          creatorInitials: parent.creatorInitials,
          creatorGender: parent.creatorGender,
          creatorCity: parent.creatorCity,
          visibility: parent.visibility,
          blindMode: parent.blindMode,
          startAtIso: startAt.toISOString(),
          endAtIso: endAt.toISOString(),
          distanceKm: parent.distanceKm,
          imageUrl: parent.imageUrl,
          imageUrls: parent.imageUrls ? [...parent.imageUrls] : undefined,
          imageDetails: parent.imageDetails,
          sourceLink: parent.sourceLink,
          location: parent.location,
          locationCoordinates: this.normalizeLocationCoordinates(parent.locationCoordinates),
          capacityMin: parent.capacityMin,
          capacityMax: parent.capacityMax,
          capacityTotal: slotMembers.capacityTotal,
          full: this.directRecordFull(slotMembers.acceptedMembers, slotMembers.capacityTotal),
          autoInviter: parent.autoInviter,
          frequency: parent.frequency,
          ticketing: parent.ticketing,
          approvalRequired: parent.approvalRequired === true,
          paymentDeadlineHours: parent.paymentDeadlineHours ?? 4,
          paymentDeadlineEnabled: parent.paymentDeadlineEnabled ?? true,
          slotsEnabled: false,
          slotTemplates: [],
          parentEventId: parent.id,
          slotTemplateId: template.id,
          generated: true,
          eventType: 'slot',
          nextSlot: null,
          upcomingSlots: [],
          acceptedMembers: slotMembers.acceptedMembers,
          pendingMembers: slotMembers.pendingMembers,
          acceptedMemberUserIds: slotMembers.acceptedMemberUserIds,
          pendingMemberUserIds: slotMembers.pendingMemberUserIds,
          invitedMemberUserIds: slotMembers.invitedMemberUserIds,
          pendingRequestMemberUserIds: slotMembers.pendingRequestMemberUserIds,
          topics: [...parent.topics],
          subEventsEnabled: false,
          subEventDefinitions: ActivityEventDetailDTO.normalizeSubEventDefinitions(definitions),
          subEvents: [],
          mode: parent.mode,
          rating: parent.rating,
          boost: parent.boost,
          affinity: parent.affinity
        };
  }

  feedbackAdminUserIds(eventId: string): string[] {
    const table = this.memoryDb.read()[EVENTS_TABLE_NAME];
    return [...new Set(table.ids.map(id => table.byId[id]).filter(event => event?.id.trim() === eventId)
      .flatMap(event => [event.creatorUserId, ...(event.adminIds ?? [])]).map(id => id?.trim()).filter((id): id is string => !!id))];
  }

  private static readonly AFFINITY_DISTANCE_BOOST_SCALE = 10_000;
  private static readonly SLOT_READ_MODEL_USER_ID = '__slot_read_model__';
  private readonly memoryDb = inject(WorkspaceLocalMemoryDb);
  private readonly activityMembersRepository = inject(LocalActivityMembersRepository);
  private readonly localScoreEntriesByGroupKey = new Map<string, ContractTypes.SubEventLeaderboardScoreEntry[]>();
  private readonly localFifaMatchesByGroupKey = new Map<string, ContractTypes.SubEventLeaderboardFifaMatch[]>();

  async flushToIndexedDb(): Promise<void> {
    await this.memoryDb.flushToIndexedDb();
  }

  updateSubEventResourceMetrics(
    ownerId: string,
    subEventId: string,
    metricsByType: Partial<Record<AppConstants.AssetType, ContractTypes.SubEventResourceMetricDTO>>
  ): void {
    const normalizedOwnerId = ownerId.trim();
    const normalizedSubEventId = subEventId.trim();
    if (!normalizedOwnerId || !normalizedSubEventId) {
      return;
    }
    const transport = metricsByType[AppConstants.ASSET_TYPE_TRANSPORT];
    const accommodation = metricsByType[AppConstants.ASSET_TYPE_ACCOMMODATION];
    const supplies = metricsByType[AppConstants.ASSET_TYPE_SUPPLIES];
    this.memoryDb.write(state => {
      const table = state[EVENTS_TABLE_NAME] as ActivityEventRecordCollection;
      const byId = { ...table.byId };
      let changed = false;
      for (const id of table.ids) {
        const record = table.byId[id];
        const sourceId = `${(record as { sourceId?: string } | null)?.sourceId ?? ''}`.trim();
        if (!record || (record.id !== normalizedOwnerId && sourceId !== normalizedOwnerId)) {
          continue;
        }
        let matched = false;
        const subEvents = (record.subEvents ?? []).map(item => {
          if (`${item.id ?? ''}`.trim() !== normalizedSubEventId) {
            return item;
          }
          matched = true;
          return {
            ...item,
            carsAccepted: this.toNonNegativeInteger(transport?.accepted),
            carsPending: this.toNonNegativeInteger(transport?.pending),
            carsCapacityMin: this.toNonNegativeInteger(transport?.capacityMin),
            carsCapacityMax: this.toNonNegativeInteger(transport?.capacityMax),
            accommodationAccepted: this.toNonNegativeInteger(accommodation?.accepted),
            accommodationPending: this.toNonNegativeInteger(accommodation?.pending),
            accommodationCapacityMin: this.toNonNegativeInteger(accommodation?.capacityMin),
            accommodationCapacityMax: this.toNonNegativeInteger(accommodation?.capacityMax),
            suppliesAccepted: this.toNonNegativeInteger(supplies?.accepted),
            suppliesPending: this.toNonNegativeInteger(supplies?.pending),
            suppliesCapacityMin: this.toNonNegativeInteger(supplies?.capacityMin),
            suppliesCapacityMax: this.toNonNegativeInteger(supplies?.capacityMax)
          };
        });
        if (!matched) {
          continue;
        }
        byId[id] = { ...record, subEvents };
        changed = true;
      }
      return changed
        ? {
            ...state,
            [EVENTS_TABLE_NAME]: { ...table, byId }
          }
        : state;
    });
  }

  queryItemsByUser(userId: string): ActivityEventRecord[] {
    return this.queryUserRecords(userId);
  }

  queryCalendarItemsByUser(userId: string): ActivityEventRecord[] {
    const roots = this.queryUserRecords(userId);
    const preferred = this.computePreferredEventRecords(this.memoryDb.read()[EVENTS_TABLE_NAME]);
    const parents = new Map(roots.filter(record => this.isSlotParentRecord(record)).map(record => [record.id, record]));
    const storedById = new Map(preferred.map(record => [record.id, record]));
    const slots = [...parents.values()].flatMap(parent => {
      if (parent.status !== 'A' || parent.cancelled === true
        || ['under-review', 'blocked', 'rejected'].includes(parent.moderationStatus ?? '')) return [];
      return LocalActivityEventsMapper.toSubEventsSlots(parent.id, parent, {
        userId, eventId: parent.id, order: 'upcoming',
        rangeStart: UiDateUtils.toIsoDate(new Date(parent.startAtIso)),
        rangeEnd: UiDateUtils.toIsoDate(new Date(parent.endAtIso))
      })
        .filter(slot => !!slot.slotSourceId)
        .map(slot => ({
          ...(storedById.get(slot.slotSourceId!) ?? parent),
          id: slot.slotSourceId!,
          startAtIso: slot.startAt!,
          endAtIso: slot.endAt!,
          slotsEnabled: false,
          parentEventId: parent.id,
          eventType: 'slot' as const,
          organizerUserId: parent.organizerUserId ?? parent.creatorUserId
        }));
    });
    const records = [...roots.filter(record => record.slotsEnabled !== true), ...slots];
    const accepted = this.acceptedParticipantOwnerIds('event', records.map(record => record.id), userId);
    return records.map(record => ({
      ...record,
      currentUserMembershipStatus: accepted.has(record.id) ? 'accepted' : 'none'
    }));
  }

  queryInvitationItemsByUser(userId: string): ActivityEventRecord[] {
    return this.queryUserRecords(userId)
      .filter(record => !this.isTrashStatus(record))
      .filter(record => this.isInvitationRecordForUser(record, userId));
  }

  queryEventItemsByUser(userId: string): ActivityEventRecord[] {
    return this.queryUserRecords(userId)
      .filter(record => !this.isEventAdminRecord(record, userId))
      .filter(record => !this.isInvitationRecordForUser(record, userId));
  }

  queryFeedbackCandidateItemsByUser(userId: string): ActivityEventRecord[] {
    return this.queryUserRecords(userId)
      .filter(record => !this.isTrashStatus(record))
      .filter(record => !this.isInvitationRecordForUser(record, userId))
      .filter(record => this.isAcceptedEventRecord(record, userId));
  }

  queryItemsByUsers(userIds: readonly string[]): Map<string, ActivityEventRecord[]> {
    return this.queryUserRecordsByUsers(userIds, this.memoryDb.read()[EVENTS_TABLE_NAME]);
  }

  queryEventItemsByUsers(userIds: readonly string[]): Map<string, ActivityEventRecord[]> {
    const recordsByUserId = this.queryUserRecordsByUsers(userIds, this.memoryDb.read()[EVENTS_TABLE_NAME]);
    return new Map(
      [...recordsByUserId.entries()].map(([userId, records]) => [
        userId,
        records
          .filter(record => !this.isEventAdminRecord(record, userId))
          .filter(record => !this.isInvitationRecordForUser(record, userId))
      ])
    );
  }

  queryHostingItemsByUser(userId: string): ActivityEventRecord[] {
    return this.queryUserRecords(userId).filter(record => this.isEventAdminRecord(record, userId));
  }

  queryTrashedItemsByUser(userId: string): ActivityEventRecord[] {
    return this.queryTrashRecordsByUser(userId);
  }

  private queryEventRecordsByFilter(
    userId: string,
    filter: ActivityEventScopeFilter,
    hostingPublicationFilter: 'all' | 'drafts' = 'all',
    userItems: ActivityEventRecord[] = this.queryUserRecords(userId)
  ): ActivityEventRecord[] {
    const memberEventItems = userItems
      .filter(record => !this.isEventAdminRecord(record, userId))
      .filter(record => !this.isInvitationRecordForUser(record, userId))
      .filter(record => !this.isTrashStatus(record))
      .filter(record => this.isAcceptedEventRecord(record, userId) || this.isPendingEventRecord(record, userId));
    const pendingEventItems = memberEventItems
      .filter(record => this.isPendingEventRecord(record, userId) || this.isPendingReviewStatus(record));
    const activeEventItems = memberEventItems
      .filter(record => this.isAcceptedEventRecord(record, userId) && !this.isPendingReviewStatus(record));
    const invitationItems = userItems
      .filter(record => this.isInvitationRecordForUser(record, userId))
      .filter(record => !this.isTrashStatus(record));
    const myEventItems = userItems
      .filter(record => this.isEventAdminRecord(record, userId))
      .filter(record => !this.isTrashStatus(record));
    const draftItems = myEventItems.filter(record => this.isDraftStatus(record.status));
    const reviewItems = myEventItems.filter(record => this.isPendingReviewStatus(record));
    const watchlistItems = userItems
      .filter(record => record.watched === true)
      .filter(record => !this.isTrashStatus(record))
      .filter(record => this.shouldIncludeExploreRecord(record, userId));

    if (filter === 'all') {
      return [...activeEventItems, ...pendingEventItems, ...invitationItems, ...myEventItems];
    }
    if (filter === 'pending') {
      return [...pendingEventItems, ...reviewItems];
    }
    if (filter === 'invitations') {
      return invitationItems;
    }
    if (filter === 'my-events') {
      return hostingPublicationFilter === 'drafts' ? draftItems : myEventItems;
    }
    if (filter === 'drafts') {
      return draftItems;
    }
    if (filter === 'watchlist') {
      return watchlistItems;
    }
    if (filter === 'trash') {
      return this.queryTrashRecordsByUser(userId);
    }
    return activeEventItems;
  }

  private isPendingEventRecord(record: ActivityEventRecord, userId: string): boolean {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId || this.isEventAdminRecord(record, normalizedUserId)) {
      return false;
    }
    if (this.eventAcceptedMemberUserIds(record).includes(normalizedUserId)) {
      return false;
    }
    return this.eventPendingRequestMemberUserIds(record).includes(normalizedUserId);
  }

  private isPendingReviewStatus(record: ActivityEventRecord): boolean {
    const status = this.normalizeEventStatus(record.status);
    return status === 'UR' || status === 'B';
  }

  private isTrashStatus(record: ActivityEventRecord): boolean {
    const status = this.normalizeEventStatus(record.status);
    return status === 'T';
  }

  private restoredStatusForRecord(record: ActivityEventRecord): ActivityEventRecord['status'] {
    const previous = this.normalizeEventStatus(record.statusBeforeSuppression);
    if (previous && !['UR', 'B', 'D', 'I', 'T'].includes(previous)) {
      return previous as ActivityEventRecord['status'];
    }
    return 'A';
  }

  private normalizeEventStatus(status: string | null | undefined): string {
    const normalized = `${status ?? ''}`.trim();
    switch (normalized) {
      case 'A':
        return 'A';
      case 'DR':
        return 'DR';
      case 'T':
        return 'T';
      case 'UR':
        return 'UR';
      case 'B':
        return 'B';
      case 'D':
        return 'D';
      case 'I':
        return 'I';
      default:
        return 'A';
    }
  }

  private isPublishedStatus(status: string | null | undefined): boolean {
    return this.normalizeEventStatus(status) === 'A';
  }

  private isDraftStatus(status: string | null | undefined): boolean {
    return this.normalizeEventStatus(status) === 'DR';
  }

  private resolveStageActionTarget(action: string, reason?: string | null): {
    action: string;
    nextStatus: ContractTypes.TournamentStageStatus;
    reason: string;
  } | null {
    const normalizedAction = String(action ?? '').trim();
    const targets: Record<string, [
      ContractTypes.TournamentStageStatus,
      string
    ]> = {
      'start-tournament': ['A', 'tournament-started'], 'close-stage': ['SR', 'stage-closed'],
      'finalize-stage': ['F', 'stage-finalized'], 'reopen-scores': ['SR', 'scores-reopened'],
      'suspend-tournament': ['S', 'manual-suspension'], 'resume-tournament': ['SR', 'manual-resume']
    };
    const target = Object.hasOwn(targets, normalizedAction) ? targets[normalizedAction] : null;
    return target ? { action: normalizedAction, nextStatus: target[0], reason: String(reason ?? '').trim() || target[1] } : null;
  }

  private canApplyStageAction(action: string, stages: readonly ContractTypes.SubEventDTO[], stageIndex: number): boolean {
    const stage = stages[stageIndex];
    const status = this.normalizeStageStatus(stage?.stageStatus);
    switch (action) {
      case 'start-tournament':
        return status === 'RS' && this.hasStageDatePassed(stage?.startAt);
      case 'close-stage':
        return (status === 'A' || status === 'RS') && this.hasStageDatePassed(stage?.endAt);
      case 'finalize-stage':
        return status === 'SR';
      case 'reopen-scores':
        return status === 'F' && this.canReopenScores(stages, stageIndex);
      case 'suspend-tournament':
        return status === 'A' && this.isStageInScheduleWindow(stage);
      case 'resume-tournament':
        return status === 'S';
      default:
        return false;
    }
  }

  private stageActionNextStatus(
    actionTarget: {
      action: string;
      nextStatus: ContractTypes.TournamentStageStatus;
    },
    stage: ContractTypes.SubEventDTO | null | undefined
  ): ContractTypes.TournamentStageStatus {
    return actionTarget.action === 'resume-tournament' && !this.hasStageDatePassed(stage?.endAt)
      ? 'A'
      : actionTarget.nextStatus;
  }

  private canReopenScores(stages: readonly ContractTypes.SubEventDTO[], stageIndex: number): boolean {
    if (stageIndex < 0 || stageIndex >= stages.length) {
      return false;
    }
    return stages.slice(stageIndex + 1)
      .filter(stage => this.isTournamentSubEvent(stage))
      .every(stage => {
        const status = this.normalizeStageStatus(stage.stageStatus);
        const pristineActive = status === 'A'
          && !`${stage.stageStatusUpdatedAt ?? ''}`.trim()
          && !`${stage.stageFinalizedAt ?? ''}`.trim();
        return status === 'RS' || pristineActive;
      });
  }

  private nextStageResultRevision(
    stage: ContractTypes.SubEventDTO,
    nextStatus: ContractTypes.TournamentStageStatus
  ): number {
    let revision = Math.max(0, Math.trunc(Number(stage.stageResultRevision) || 0));
    if (revision === 0 && this.normalizeStageStatus(stage.stageStatus) === 'F') {
      revision = 1;
    }
    return nextStatus === 'F' && this.normalizeStageStatus(stage.stageStatus) !== 'F'
      ? revision + 1
      : revision;
  }

  private isStageInScheduleWindow(stage: ContractTypes.SubEventDTO | null | undefined): boolean {
    const startMs = Date.parse(`${stage?.startAt ?? ''}`);
    const endMs = Date.parse(`${stage?.endAt ?? ''}`);
    const nowMs = Date.now();
    return Number.isFinite(startMs)
      && Number.isFinite(endMs)
      && startMs <= nowMs
      && nowMs <= endMs;
  }

  private hasStageDatePassed(value: string | null | undefined): boolean {
    const parsed = Date.parse(`${value ?? ''}`);
    return Number.isFinite(parsed) && parsed <= Date.now();
  }

  private toStageActionResult(
    sourceId: string,
    stage: ContractTypes.SubEventDTO | null | undefined,
    stageIndex: number,
    action: string,
    autoInviter?: boolean | null
  ): ActivityContracts.ActivityEventStageActionResultDTO | null {
    if (!stage) {
      return null;
    }
    return {
      sourceId,
      subEventId: `${stage.id ?? ''}`.trim() || null,
      subEventIndex: Math.max(0, Math.trunc(Number(stageIndex) || 0)),
      action,
      stageStatus: `${stage.stageStatus ?? ''}`.trim() || 'RS',
      stageStatusReason: `${stage.stageStatusReason ?? ''}`.trim() || null,
      stageStatusUpdatedAt: `${stage.stageStatusUpdatedAt ?? ''}`.trim() || null,
      stageFinalizedAt: `${stage.stageFinalizedAt ?? ''}`.trim() || null,
      stageFinalizedByUserId: `${stage.stageFinalizedByUserId ?? ''}`.trim() || null,
      stageResultRevision: Math.max(0, Math.trunc(Number(stage.stageResultRevision) || 0)),
      autoInviter: autoInviter ?? null
    };
  }

  private resolveStageIndex(
    stages: readonly ContractTypes.SubEventDTO[],
    subEventId: string | null | undefined,
    fallbackIndex: number | null | undefined
  ): number {
    const normalizedSubEventId = `${subEventId ?? ''}`.trim();
    if (normalizedSubEventId) {
      const index = stages.findIndex(stage => `${stage?.id ?? ''}`.trim() === normalizedSubEventId);
      if (index >= 0) {
        return index;
      }
    }
    const index = Math.trunc(Number(fallbackIndex));
    return Number.isFinite(index) && index >= 0 && index < stages.length ? index : -1;
  }

  private normalizeStageStatus(status: string | null | undefined): ContractTypes.TournamentStageStatus {
    const normalized = `${status ?? ''}`.trim().toUpperCase();
    if (normalized === 'A' || normalized === 'RS' || normalized === 'SR' || normalized === 'F' || normalized === 'S') {
      return normalized;
    }
    return 'RS';
  }

  private isAcceptedEventRecord(record: ActivityEventRecord, userId: string): boolean {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId || this.isEventAdminRecord(record, normalizedUserId)) {
      return false;
    }
    return this.eventAcceptedMemberUserIds(record).includes(normalizedUserId);
  }

  queryActivitiesEventRecordPage(
    userId: string,
    query: SharedListQuery<ContractTypes.ActivitiesFeedFilters>
  ): ActivityEventActivitiesRecordQueryResult {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return {
        records: [],
        total: 0,
        nextCursor: null
      };
    }

    const secondaryFilter = this.activitiesSecondaryFilter(query);
    const view = this.activitiesView(query);
    const pageOptions: ActivityEventActivitiesPageOptions = {
      secondaryFilter,
      view,
      sort: this.activitiesSort(query, view, secondaryFilter)
    };
    const scopeFilter = this.activitiesEventScopeFilter(query);
    const filteredRecords = this.queryEventRecordsByFilter(
      normalizedUserId,
      scopeFilter,
      this.activitiesHostingPublicationFilter(query)
    );
    const viewerCoordinates = this.queryUserLocationCoordinates(normalizedUserId);
    const normalizedRecords = filteredRecords
      .filter(record => !query.filters?.campaignId || record.campaignId === query.filters.campaignId)
      .map(record => this.withResolvedDistance(record, viewerCoordinates))
      .filter(record => scopeFilter === 'trash' || this.matchesActivitiesSecondaryFilter(record, secondaryFilter))
      .sort((left, right) => this.compareActivitiesRecords(left, right, pageOptions));
    const total = normalizedRecords.length;

    if (view === 'week' || view === 'month') {
      return {
        records: normalizedRecords,
        total,
        nextCursor: null
      };
    }

    const cursor = this.parseActivitiesCursor(query.cursor);
    const remaining = cursor
      ? normalizedRecords.filter(record => this.compareRecordToCursor(record, cursor, pageOptions) > 0)
      : normalizedRecords;
    const limit = Math.max(1, Math.trunc(Number(query.pageSize) || 10));
    const records = remaining.slice(0, limit);
    const nextCursor = remaining.length > limit && records.length > 0
      ? this.serializeActivitiesCursor(this.buildActivitiesCursor(records[records.length - 1]))
      : null;

    return {
      records,
      total,
      nextCursor
    };
  }

  private activitiesEventScopeFilter(
    query: SharedListQuery<ContractTypes.ActivitiesFeedFilters>
  ): ActivityEventScopeFilter {
    const value = query.filters?.eventScopeFilter;
    if (
      value === 'all'
      || value === 'active-events'
      || value === 'pending'
      || value === 'invitations'
      || value === 'my-events'
      || value === 'drafts'
      || value === 'watchlist'
      || value === 'trash'
    ) {
      return value;
    }
    return 'active-events';
  }

  private activitiesHostingPublicationFilter(
    query: SharedListQuery<ContractTypes.ActivitiesFeedFilters>
  ): ContractTypes.HostingPublicationFilter {
    return query.filters?.hostingPublicationFilter === 'drafts' ? 'drafts' : 'all';
  }

  private activitiesSecondaryFilter(
    query: SharedListQuery<ContractTypes.ActivitiesFeedFilters>
  ): ContractTypes.ActivitiesSecondaryFilter {
    const value = query.filters?.secondaryFilter;
    return value === 'relevant' || value === 'past' ? value : 'recent';
  }

  private activitiesView(query: SharedListQuery<ContractTypes.ActivitiesFeedFilters>): ContractTypes.ActivitiesView {
    const value = query.view;
    return value === 'month' || value === 'week' || value === 'distance' ? value : 'day';
  }

  private activitiesSort(
    query: SharedListQuery<ContractTypes.ActivitiesFeedFilters>,
    view: ContractTypes.ActivitiesView,
    secondaryFilter: ContractTypes.ActivitiesSecondaryFilter
  ): ContractTypes.ActivityEventActivitiesSort {
    const value = query.sort;
    if (value === 'date' || value === 'distance' || value === 'relevance') {
      return value;
    }
    if (view === 'distance') {
      return 'distance';
    }
    return secondaryFilter === 'relevant' ? 'relevance' : 'date';
  }

  queryExploreItems(userId: string, includeTracked = false): ActivityEventRecord[] {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return [];
    }
    const table = this.memoryDb.read()[EVENTS_TABLE_NAME];
    const byEventId = new Map<string, ActivityEventRecord>();

    for (const id of table.ids) {
      const record = table.byId[id];
      if (!record || this.isGeneratedSlotRecord(record)) {
        continue;
      }
      const resolvedRecord = this.withCurrentUserMembershipStatus(
        this.withCurrentUserWatchState(this.withResolvedSlotContext(record, table), normalizedUserId),
        normalizedUserId
      );
      if (!this.shouldIncludeExploreRecord(resolvedRecord, normalizedUserId, includeTracked)) {
        continue;
      }
      const existing = byEventId.get(resolvedRecord.id);
      if (!existing || this.shouldPreferExploreRecord(resolvedRecord, existing)) {
        byEventId.set(resolvedRecord.id, resolvedRecord);
      }
    }

    return [...byEventId.values()];
  }

  queryEventRecordById(userId: string, eventId: string): ActivityEventRecord | null {
    const normalizedEventId = eventId.trim();
    if (!normalizedEventId) {
      return null;
    }
    const table = this.memoryDb.read()[EVENTS_TABLE_NAME];
    const record = this.computePreferredEventRecords(table)
      .find(item => item.id === normalizedEventId);
    if (!record) {
      return null;
    }
    if (userId.trim()) {
      const users = this.memoryDb.read()[USERS_TABLE_NAME].byId;
      const viewer = users[userId.trim()];
      if (viewer && this.organizerHidden(userId.trim(), record.creatorUserId)
        && this.withCurrentUserMembershipStatus(record, userId).currentUserMembershipStatus !== 'accepted'
        && !record.adminIds?.includes(userId.trim())) return null;
      if (!viewer || users[record.creatorUserId]?.workspaceGroupId !== viewer.workspaceGroupId) {
        return null;
      }
    }
    const viewerCoordinates = this.queryUserLocationCoordinates(userId);
    return this.withResolvedDistance(
      this.withCurrentUserWatchState(this.withResolvedSlotContext(record, table), userId),
      viewerCoordinates
    );
  }

  queryFeedEventOptions(userId: string): import('../../../../contracts/content/photo-feed.interface').PhotoFeedEventOption[] {
    const table = this.memoryDb.read()[EVENTS_TABLE_NAME];
    return this.computePreferredEventRecords(table)
      .filter(record => this.isRootActivityRecord(record) && !this.isTrashStatus(record)
        && this.isPublishedStatus(record.status)
        && (record.creatorUserId === userId || record.adminIds?.includes(userId)
          || this.hasTrackedUserParticipation(record, userId)
          || this.shouldIncludeExploreRecord(record, userId, true)))
      .sort((a, b) => (b.startAtIso ?? '').localeCompare(a.startAtIso ?? '') || a.id.localeCompare(b.id))
      .map(record => ({ event: { id: record.id, title: record.title, organizerId: record.creatorUserId,
        organizerName: record.creatorName, location: record.location ?? '' },
        imageUrl: record.imageUrl, startAtIso: record.startAtIso }));
  }

  queryGeneratedTournamentRoomsByParent(parentEventId: string): ActivityEventRecord[] {
    const normalizedParentEventId = parentEventId.trim();
    if (!normalizedParentEventId) {
      return [];
    }
    const table = this.memoryDb.read()[EVENTS_TABLE_NAME];
    return table.ids
      .map(id => table.byId[id])
      .filter((record): record is ActivityEventRecord => Boolean(record))
      .filter(record => record.parentEventId?.trim() === normalizedParentEventId)
      .filter(record => record.generated === true && record.eventType === 'tournament-room')
      .map(record => ({
        ...record,
        adminIds: [...(record.adminIds ?? [])],
        acceptedMemberUserIds: [...(record.acceptedMemberUserIds ?? [])],
        pendingMemberUserIds: [...(record.pendingMemberUserIds ?? [])],
        invitedMemberUserIds: [...(record.invitedMemberUserIds ?? [])],
        pendingRequestMemberUserIds: [...(record.pendingRequestMemberUserIds ?? [])]
      }));
  }

  isTournamentAdmissionLocked(eventId: string): boolean {
    const normalizedEventId = eventId.trim();
    if (!normalizedEventId) {
      return false;
    }
    const table = this.memoryDb.read()[EVENTS_TABLE_NAME];
    const record = this.computePreferredEventRecords(table)
      .find(item => item.id === normalizedEventId);
    const firstTournamentStage = (record?.subEvents ?? [])
      .find(stage => this.isGeneratedTournamentStage(stage));
    if (!firstTournamentStage) {
      return false;
    }
    const status = this.normalizeStageStatus(firstTournamentStage.stageStatus);
    return status === 'A' || status === 'SR' || status === 'F' || status === 'S';
  }

  querySubEventsByEventId(
    userId: string,
    eventId: string,
    _query?: ActivityEventSubEventsQueryDTO
  ): ActivityEventSubEventsRecordResult | null {
    const normalizedEventId = eventId.trim();
    if (!normalizedEventId) {
      return null;
    }
    const table = this.memoryDb.read()[EVENTS_TABLE_NAME];
    const records = table.ids
      .map(id => this.normalizePersistedEventRecord(table.byId[id]))
      .filter((record): record is ActivityEventRecord => Boolean(record));
    const selectedRecord = this.preferredSubEventsDefinitionRecord(
      records.filter(item => item.id === normalizedEventId),
      userId
    );
    if (!selectedRecord) {
      return null;
    }
    const parentEventId = this.isGeneratedSlotRecord(selectedRecord)
      ? `${selectedRecord.parentEventId ?? ''}`.trim() || selectedRecord.id
      : selectedRecord.id;
    const parentRecord = this.preferredSubEventsDefinitionRecord(
      records.filter(item => item.id === parentEventId && !this.isGeneratedSlotRecord(item)),
      userId
    ) ?? selectedRecord;
    return {
      parentEventId,
      parentRecord
    };
  }

  filterSubEventsSlotsForParticipant(
    userId: string,
    slots: readonly ActivityContracts.SubEventsSlotDTO[],
    enabled: boolean
  ): ActivityContracts.SubEventsSlotDTO[] {
    const normalizedUserId = userId.trim();
    if (!enabled) {
      return slots.map(slot => ({
        ...slot,
        subEventItems: [...(slot.subEventItems ?? [])]
      }));
    }
    if (!normalizedUserId || slots.length === 0) {
      return [];
    }
    const candidates = slots.map(slot => this.subEventParticipantSlotCandidate(slot));
    const acceptedEventOwnerIds = this.acceptedParticipantOwnerIds(
      'event',
      this.flattenCandidateOwnerIds(candidates, candidate => candidate.eventOwnerIds),
      normalizedUserId
    );
    const acceptedSubEventOwnerIds = this.acceptedParticipantOwnerIds(
      'subEvent',
      candidates.flatMap(candidate => [...candidate.subEventOwnerIdsByIndex.values()]
        .flatMap(ownerIds => [...ownerIds])),
      normalizedUserId
    );
    const acceptedGroupOwnerIds = this.acceptedParticipantOwnerIds(
      'group',
      this.flattenCandidateOwnerIds(candidates, candidate => candidate.groupOwnerIds),
      normalizedUserId
    );

    return candidates.flatMap(candidate => {
      const items = candidate.slot.subEventItems ?? [];
      const hasSlotParticipation = this.hasOwnerIntersection(candidate.eventOwnerIds, acceptedEventOwnerIds)
        || this.hasOwnerIntersection(candidate.groupOwnerIds, acceptedGroupOwnerIds)
        || items.some((item, index) => this.isTournamentSubEvent(item)
          && this.hasOwnerIntersection(candidate.subEventOwnerIdsByIndex.get(index), acceptedSubEventOwnerIds));
      if (hasSlotParticipation) {
        return [{
          ...candidate.slot,
          subEventItems: [...items]
        }];
      }
      const filteredItems = items.filter((_item, index) =>
        this.hasOwnerIntersection(candidate.subEventOwnerIdsByIndex.get(index), acceptedSubEventOwnerIds));
      return filteredItems.length > 0
        ? [{
            ...candidate.slot,
            subEventItems: filteredItems
          }]
        : [];
    });
  }

  queryAcceptedEventOwnerIdsByUser(ownerIds: readonly string[], userId: string): Set<string> {
    return this.acceptedParticipantOwnerIds('event', ownerIds, userId);
  }

  private subEventParticipantSlotCandidate(slot: ActivityContracts.SubEventsSlotDTO): SubEventParticipantSlotCandidate {
    const slotOwnerId = this.subEventParticipantSlotOwnerId(slot);
    const concreteSlot = this.isConcreteSubEventSlot(slot);
    const eventOwnerIds = new Set(this.uniqueParticipantOwnerIds(
      slotOwnerId,
      concreteSlot ? null : slot.parentEventId,
      slot.slotSourceId,
      slot.id
    ));
    const subEventOwnerIdsByIndex = new Map<number, Set<string>>();
    const groupOwnerIds = new Set<string>();
    const items = slot.subEventItems ?? [];
    items.forEach((item, index) => {
      const subEventId = this.subEventParticipantItemId(item, index);
      const itemOwnerIds = new Set(this.subEventParticipantOwnerIds(eventOwnerIds, subEventId));
      subEventOwnerIdsByIndex.set(index, itemOwnerIds);
      this.groupParticipantOwnerIds(slotOwnerId, subEventId, item)
        .forEach(ownerId => groupOwnerIds.add(ownerId));
    });
    return {
      slot,
      eventOwnerIds,
      subEventOwnerIdsByIndex,
      groupOwnerIds
    };
  }

  private acceptedParticipantOwnerIds(
    ownerType: AppConstants.ActivityMemberOwnerType,
    ownerIds: readonly string[],
    userId: string
  ): Set<string> {
    return this.activityMembersRepository.queryAcceptedOwnerIdsByUserAndOwners(
      ownerType,
      this.uniqueParticipantOwnerIds(...ownerIds),
      userId
    );
  }

  private flattenCandidateOwnerIds(
    candidates: readonly SubEventParticipantSlotCandidate[],
    selectOwnerIds: (candidate: SubEventParticipantSlotCandidate) => ReadonlySet<string>
  ): string[] {
    return this.uniqueParticipantOwnerIds(...candidates.flatMap(candidate => [...selectOwnerIds(candidate)]));
  }

  private subEventParticipantSlotOwnerId(slot: ActivityContracts.SubEventsSlotDTO): string {
    return `${slot.slotSourceId ?? ''}`.trim()
      || `${slot.parentEventId ?? ''}`.trim()
      || `${slot.id ?? ''}`.trim();
  }

  private isConcreteSubEventSlot(slot: ActivityContracts.SubEventsSlotDTO): boolean {
    const slotSourceId = `${slot.slotSourceId ?? ''}`.trim();
    const parentEventId = `${slot.parentEventId ?? ''}`.trim();
    return !!slotSourceId && slotSourceId !== parentEventId;
  }

  private subEventParticipantItemId(item: ContractTypes.SubEventDTO | null | undefined, index: number): string {
    return `${item?.id ?? ''}`.trim() || `subevent-${index + 1}`;
  }

  private subEventParticipantOwnerIds(eventOwnerIds: ReadonlySet<string>, subEventId: string): string[] {
    const normalizedSubEventId = `${subEventId ?? ''}`.trim();
    if (!normalizedSubEventId) {
      return [];
    }
    return this.uniqueParticipantOwnerIds(
      normalizedSubEventId,
      ...[...eventOwnerIds].map(ownerId => `${ownerId}:${normalizedSubEventId}`)
    );
  }

  private groupParticipantOwnerIds(
    slotOwnerId: string,
    subEventId: string,
    item: ContractTypes.SubEventDTO | null | undefined
  ): string[] {
    const normalizedSlotOwnerId = `${slotOwnerId ?? ''}`.trim();
    const normalizedSubEventId = `${subEventId ?? ''}`.trim();
    if (!normalizedSubEventId) {
      return [];
    }
    const ownerIds: string[] = [];
    const groupCount = Math.max(0, Math.trunc(Number(item?.groupsCount) || 0));
    for (let index = 1; index <= groupCount; index += 1) {
      ownerIds.push(`${normalizedSubEventId}:group:${index}`);
      ownerIds.push(`${normalizedSubEventId}-group-${index}`);
    }
    if (normalizedSlotOwnerId) {
      this.manualGroupRecords(normalizedSlotOwnerId, normalizedSubEventId)
        .forEach(group => ownerIds.push(group.groupId));
    }
    return this.uniqueParticipantOwnerIds(...ownerIds);
  }

  private hasOwnerIntersection(
    ownerIds: ReadonlySet<string> | null | undefined,
    acceptedOwnerIds: ReadonlySet<string>
  ): boolean {
    if (!ownerIds || ownerIds.size === 0 || acceptedOwnerIds.size === 0) {
      return false;
    }
    for (const ownerId of ownerIds) {
      if (acceptedOwnerIds.has(ownerId)) {
        return true;
      }
    }
    return false;
  }

  private isTournamentSubEvent(item: ContractTypes.SubEventDTO | null | undefined): boolean {
    return Math.max(0, Math.trunc(Number(item?.groupsCount) || 0)) > 0
      || `${item?.tournamentLeaderboardType ?? ''}`.trim() === 'Score'
      || `${item?.tournamentLeaderboardType ?? ''}`.trim() === 'Fifa';
  }

  private uniqueParticipantOwnerIds(...values: readonly (string | null | undefined)[]): string[] {
    return Array.from(new Set(values
      .map(value => `${value ?? ''}`.trim())
      .filter(value => value.length > 0)));
  }

  private preferredSubEventsDefinitionRecord(
    records: readonly ActivityEventRecord[],
    userId: string
  ): ActivityEventRecord | null {
    const normalizedUserId = userId.trim();
    let best: ActivityEventRecord | null = null;
    let bestScore = Number.NEGATIVE_INFINITY;
    for (const record of records) {
      const score = this.subEventsDefinitionRecordScore(record, normalizedUserId);
      if (!best || score > bestScore) {
        best = record;
        bestScore = score;
      }
    }
    return best;
  }

  private subEventsDefinitionRecordScore(record: ActivityEventRecord, userId: string): number {
    const slotTemplateCount = record.slotTemplates?.length ?? 0;
    const definitionCount = record.subEventDefinitions?.length ?? 0;
    const runtimeItemCount = record.subEvents?.length ?? 0;
    return (
      (this.isGeneratedSlotRecord(record) ? -10_000 : 0)
      + (record.userId === userId && record.type === 'hosting' ? 2_000 : 0)
      + (record.creatorUserId === userId ? 1_000 : 0)
      + (record.type === 'hosting' ? 400 : 0)
      + (record.subEventsEnabled === false ? -500 : 100)
      + (record.slotsEnabled === true ? 500 : 0)
      + (slotTemplateCount * 100)
      + (definitionCount * 40)
      + (runtimeItemCount * 10)
      + (this.normalizeEventStatus(record.status) === 'A' ? 5 : 0)
    );
  }

  peekKnownItemById(userId: string, itemId: string): ActivityEventRecord | null {
    const normalizedUserId = userId.trim();
    const normalizedItemId = itemId.trim();
    if (!normalizedUserId || !normalizedItemId) {
      return null;
    }
    const known = [
      ...this.queryItemsByUser(normalizedUserId),
      ...this.queryExploreItems(normalizedUserId)
    ];
    return known.find(record => record.id === normalizedItemId) ?? null;
  }

  synchronizeEventMemberProjection(eventId: string): ActivityEventRecord | null {
    const normalizedEventId = eventId.trim();
    if (!normalizedEventId) {
      return null;
    }
    this.memoryDb.write(state => {
      const eventTable = state[EVENTS_TABLE_NAME];
      const membersTable = this.normalizeActivityMembersCollection(state[ACTIVITY_MEMBERS_TABLE_NAME]);
      const nextById = { ...eventTable.byId };
      let changed = false;
      const affected: ActivityEventRecord[] = [];
      for (const recordKey of eventTable.ids) {
        const current = eventTable.byId[recordKey];
        if (!current || current.id !== normalizedEventId) {
          continue;
        }
        const acceptedMemberUserIds = this.eventMemberUserIdsByStatusFromTable(
          membersTable,
          normalizedEventId,
          'accepted'
        ).filter(userId => this.eventMemberParticipatesFromTable(membersTable, normalizedEventId, userId));
        const capacityOccupyingAcceptedMemberUserIds = this.eventMemberUserIdsByPredicate(
          membersTable,
          normalizedEventId,
          member => member.status === 'accepted' && member.organizerOnly !== true
        );
        const pendingMemberUserIds = this.eventMemberUserIdsByStatusFromTable(
          membersTable,
          normalizedEventId,
          'pending'
        );
        const invitedMemberUserIds = this.eventMemberUserIdsByPredicate(
          membersTable,
          normalizedEventId,
          member => member.status === 'pending' && this.isInvitationMember(member)
        );
        const pendingRequestMemberUserIds = this.eventMemberUserIdsByPredicate(
          membersTable,
          normalizedEventId,
          member => member.status === 'pending' && !this.isInvitationMember(member)
        );
        const acceptedMembers = capacityOccupyingAcceptedMemberUserIds.length;
        const capacityTotal = Math.max(acceptedMembers, current.capacityTotal);
        nextById[recordKey] = {
          ...current,
          acceptedMembers,
          pendingMembers: pendingMemberUserIds.length,
          acceptedMemberUserIds,
          pendingMemberUserIds,
          invitedMemberUserIds,
          pendingRequestMemberUserIds,
          capacityTotal,
          full: this.directRecordFull(acceptedMembers, capacityTotal)
        };
        affected.push(nextById[recordKey]);
        changed = true;
      }
      return changed
        ? {
            ...state,
            [CONTACTS_TABLE_NAME]: syncEventChatRequests(state[CONTACTS_TABLE_NAME], affected, membersTable),
            [EVENTS_TABLE_NAME]: {
              ...eventTable,
              byId: nextById
            }
          }
        : state;
    });
    this.materializeSlotRecords();
    return this.computePreferredEventRecords(this.memoryDb.read()[EVENTS_TABLE_NAME])
      .find(record => record.id === normalizedEventId)
      ?? null;
  }

  queryEventExplorePage(query: ActivityEventExploreQuery): ActivityEventExploreQueryResult {
    const normalizedUserId = query.userId.trim();
    if (!normalizedUserId) {
      return {
        records: [],
        total: 0,
        nextCursor: null
      };
    }

    const selectedTopic = this.normalizeExploreTopic(query.topic);
    const viewerCoordinates = this.queryUserLocationCoordinates(normalizedUserId);
    const viewerAffinity = this.queryUserAffinity(normalizedUserId);
    const excludedSourceIds = new Set(this.normalizeUserIds(query.excludedSourceIds));
    const followedIds = new Set(this.memoryDb.read()[USERS_TABLE_NAME].byId[normalizedUserId]?.following?.organizerIds ?? []);
    const normalizedRecords = this.queryExploreItems(normalizedUserId, query.followedOnly)
      .filter(record => !query.followedOnly || (followedIds.has(record.creatorUserId) && isCurrentFollowedEvent(record, normalizedUserId, Date.now())))
      .filter(record => !excludedSourceIds.has(record.id))
      .map(record => this.withResolvedDistance(record, viewerCoordinates))
      .filter(record => !query.mode || record.mode === query.mode)
      .filter(record => !query.friendsOnly || this.exploreHasFriendGoing(record, normalizedUserId))
      .filter(record => !query.openSpotsOnly || this.exploreHasOpenSpots(record))
      .filter(record => !selectedTopic || record.topics.some(topic => this.normalizeExploreTopic(topic) === selectedTopic))
      .sort((left, right) => this.compareExploreRecords(left, right, query, viewerAffinity));
    const total = normalizedRecords.length;
    const cursor = this.parseEventExploreCursor(query.cursor);
    const remaining = cursor
      ? normalizedRecords.filter(record => this.compareEventExploreRecordToCursor(record, cursor, query, viewerAffinity) > 0)
      : normalizedRecords;
    const limit = Math.max(1, Math.trunc(Number(query.limit) || 10));
    const records = remaining.slice(0, limit);
    const nextCursor = remaining.length > limit && records.length > 0
      ? this.serializeEventExploreCursor(this.buildEventExploreCursor(records[records.length - 1], query, viewerAffinity))
      : null;

    return {
      records: records.map(record => ({
        ...record,
        exploreSortKey: this.buildEventExploreSortTuple(record, query, viewerAffinity)
      })),
      total,
      nextCursor
    };
  }

  saveEventSnapshot(record: ActivityEventRecord): ActivityEventRecord | null {
    if (!record.id || !record.creatorUserId) {
      return null;
    }

    this.memoryDb.write(state => {
      const table = state[EVENTS_TABLE_NAME];
      const nextById = { ...table.byId };
      const nextIds = [...table.ids];
      this.upsertRecord(nextById, nextIds, record);
      this.removeResolvedInvitationRecords(nextById, nextIds, record);
      return {
        ...state,
        [EVENTS_TABLE_NAME]: {
          byId: nextById,
          ids: nextIds
        }
      };
    });
    this.materializeSlotRecords();
    this.syncStageRuntimeGroupCountsForDefinitions(record.id);
    return this.peekKnownItemById(record.creatorUserId, record.id);
  }

  watchEvent(userId: string, sourceId: string): ActivityEventRecord | null {
    return this.setEventWatchState(userId, sourceId, true);
  }

  unwatchEvent(userId: string, sourceId: string): ActivityEventRecord | null {
    return this.setEventWatchState(userId, sourceId, false);
  }

  private setEventWatchState(userId: string, sourceId: string, watched: boolean): ActivityEventRecord | null {
    const normalizedUserId = userId.trim();
    const normalizedSourceId = sourceId.trim();
    const record = this.peekKnownItemById(normalizedUserId, normalizedSourceId);
    if (!normalizedUserId || !normalizedSourceId || !record) {
      return null;
    }
    this.memoryDb.write(state => {
      const table = state[EVENTS_TABLE_NAME];
      const byId = { ...table.byId };
      let changed = false;
      for (const recordKey of table.ids) {
        const current = table.byId[recordKey];
        if (!current || current.id !== normalizedSourceId || !this.isRootActivityRecord(current)) {
          continue;
        }
        const watchingUserIds = new Set(this.normalizeUserIds(current.watchingUserIds));
        if (watched) {
          watchingUserIds.add(normalizedUserId);
        } else {
          watchingUserIds.delete(normalizedUserId);
        }
        const nextWatchingUserIds = [...watchingUserIds];
        if (JSON.stringify(nextWatchingUserIds) === JSON.stringify(current.watchingUserIds ?? [])) {
          continue;
        }
        byId[recordKey] = {
          ...current,
          watchingUserIds: nextWatchingUserIds
        };
        changed = true;
      }
      return changed
        ? { ...state, [EVENTS_TABLE_NAME]: { ...table, byId } }
        : state;
    });
    return this.peekKnownItemById(normalizedUserId, normalizedSourceId);
  }

  trashItem(userId: string, sourceId: string): void {
    const normalizedUserId = userId.trim();
    const normalizedSourceId = sourceId.trim();
    if (!normalizedUserId || !normalizedSourceId) {
      return;
    }
    const trashedAtIso = new Date().toISOString();
    this.memoryDb.write(state => {
      const table = state[EVENTS_TABLE_NAME];
      const nextById = { ...table.byId };
      const nextIds = [...table.ids];
      const recordKeys = this.resolveStateRecordKeysFromTable(table, normalizedUserId, normalizedSourceId);
      let changed = false;

      for (const recordKey of recordKeys) {
        const current = table.byId[recordKey];
        if (!current) {
          continue;
        }
        const currentStatus = this.normalizeEventStatus(current.status) as ActivityEventRecord['status'];
        nextById[recordKey] = {
          ...current,
          status: 'T',
          statusBeforeSuppression: currentStatus === 'T'
            ? current.statusBeforeSuppression ?? null
            : currentStatus,
          trashedAtIso
        };
        changed = true;
      }

      if (!changed) {
        const source = table.ids
          .map(recordKey => table.byId[recordKey])
          .find(record => !!record
            && record.id === normalizedSourceId
            && this.hasTrackedUserParticipation(record, normalizedUserId));
        if (source) {
          const sourceStatus = this.normalizeEventStatus(source.status) as ActivityEventRecord['status'];
          const directRecord: ActivityEventRecord = {
            ...source,
            userId: normalizedUserId,
            type: this.isInvitationRecordForUser(source, normalizedUserId) ? 'invitations' : 'events',
            status: 'T',
            statusBeforeSuppression: sourceStatus === 'T'
              ? source.statusBeforeSuppression ?? null
              : sourceStatus,
            trashedAtIso
          };
          this.upsertRecord(nextById, nextIds, directRecord);
          changed = true;
        }
      }

      if (!changed) {
        return state;
      }

      return {
        ...state,
        [EVENTS_TABLE_NAME]: {
          byId: nextById,
          ids: nextIds
        }
      };
    });
  }

  cancelItem(userId: string, sourceId: string): void {
    this.updateItemState(userId, sourceId, { cancelled: true, cancellationRefundsPending: false });
  }

  publishItem(userId: string, sourceId: string): void {
    this.updateItemState(userId, sourceId, {
      cancelled: false, cancellationRefundsPending: false, canCancelForFullRefund: false,
      status: 'A'
    });
  }

  unpublishItem(userId: string, sourceId: string): void {
    this.updateItemState(userId, sourceId, {
      status: 'DR'
    });
  }

  restoreItem(userId: string, sourceId: string): ActivityContracts.ActivityMemberOwnerRef[] | null | undefined {
    const state = this.memoryDb.read();
    const table = state[ACTIVITY_MEMBERS_TABLE_NAME];
    const suppressed = (table.idsByOwnerKey[`event:${sourceId}`] ?? [])
      .some(id => table.byId[id]?.userId === userId && table.byId[id].status === 'deleted'
        && table.byId[id].suppressionRootOwnerId === sourceId);
    if (suppressed) {
      const current = this.findItem(userId, sourceId);
      if (!current || current.status !== 'T' || (current.capacityTotal > 0 && current.acceptedMembers >= current.capacityTotal)) {
        return null;
      }
    }
    this.updateItemStateFromCurrent(userId, sourceId, current => ({
      status: this.restoredStatusForRecord(current),
      statusBeforeSuppression: null,
      trashedAtIso: null
    }));
    if (!suppressed) return;
    this.requestJoin(userId, sourceId, null, true);
    const childRooms: ActivityContracts.ActivityMemberOwnerRef[] = [];
    this.memoryDb.write(current => {
      const members = this.normalizeActivityMembersCollection(current[ACTIVITY_MEMBERS_TABLE_NAME]);
      for (const id of members.ids) {
        const row = members.byId[id];
        if (row.userId !== userId || row.status !== 'deleted' || row.suppressionRootOwnerId !== sourceId
            || (row.ownerType !== 'subEvent' && row.ownerType !== 'group')) continue;
        members.byId[id] = { ...row, status: 'accepted', suppressionRootOwnerId: undefined };
        childRooms.push({ ownerType: row.ownerType, ownerId: row.ownerId });
      }
      return { ...current, [ACTIVITY_MEMBERS_TABLE_NAME]: members };
    });
    return childRooms;
  }

  private updateItemState(
    userId: string,
    sourceId: string,
    updates: Partial<ActivityEventRecord>
  ): void {
    this.updateItemStateFromCurrent(userId, sourceId, () => updates);
  }

  private updateItemStateFromCurrent(
    userId: string,
    sourceId: string,
    resolveUpdates: (record: ActivityEventRecord) => Partial<ActivityEventRecord>
  ): void {
    this.memoryDb.write(state => {
      const table = state[EVENTS_TABLE_NAME];
      const nextById = { ...table.byId };
      const nextIds = [...table.ids];
      const recordKeys = this.resolveStateRecordKeysFromTable(table, userId, sourceId);
      let changed = false;

      for (const recordKey of recordKeys) {
        const current = table.byId[recordKey];
        if (!current) {
          continue;
        }
        nextById[recordKey] = {
          ...current,
          ...resolveUpdates(current)
        };
        changed = true;
      }

      if (!changed) {
        return state;
      }

      return {
        ...state,
        [EVENTS_TABLE_NAME]: {
          byId: nextById,
          ids: nextIds
        }
      };
    });
  }

  takeOverItem(_userId: string, sourceId: string): void {
    const normalizedSourceId = sourceId.trim();
    if (!normalizedSourceId) {
      return;
    }
    this.memoryDb.write(state => {
      const table = state[EVENTS_TABLE_NAME];
      const nextById = { ...table.byId };
      let changed = false;
      for (const id of table.ids) {
        const current = table.byId[id];
        if (!current || current.id !== normalizedSourceId || this.normalizeEventStatus(current.status) !== 'UR') {
          continue;
        }
        const restoredStatus = this.restoredStatusForRecord(current);
        nextById[id] = {
          ...current,
          status: restoredStatus,
          statusBeforeSuppression: null
        };
        changed = true;
      }
      if (!changed) {
        return state;
      }
      return {
        ...state,
        [EVENTS_TABLE_NAME]: {
          byId: nextById,
          ids: [...table.ids]
        }
      };
    });
  }

  applyStageAction(request: {
    userId: string;
    sourceId: string;
    slotSourceId?: string | null;
    subEventId?: string | null;
    subEventIndex?: number | null;
    action: string;
    reason?: string | null;
  }): ActivityContracts.ActivityEventStageActionResultDTO | null {
    const normalizedUserId = request.userId.trim();
    const normalizedSourceId = request.sourceId.trim();
    const normalizedSlotSourceId = `${request.slotSourceId ?? ''}`.trim();
    const runtimeOwnerId = normalizedSlotSourceId || normalizedSourceId;
    const actionTarget = this.resolveStageActionTarget(request.action, request.reason);
    if (!normalizedUserId || !normalizedSourceId || !actionTarget) {
      return null;
    }
    let result: ActivityContracts.ActivityEventStageActionResultDTO | null = null;
    this.memoryDb.write(state => {
      const table = state[EVENTS_TABLE_NAME];
      const preferred = this.computePreferredEventRecords(table)
        .find(record => record.id === normalizedSourceId);
      if (!preferred || !this.isEventAdminRecord(preferred, normalizedUserId)) {
        return state;
      }
      const preferredSubEvents = normalizedSlotSourceId
        ? this.generatedSlotSubEvents(table, normalizedSourceId, normalizedSlotSourceId)
        : (this.cloneSubEvents(preferred?.subEvents) ?? []);
      const preferredIndex = this.resolveStageIndex(preferredSubEvents, request.subEventId, request.subEventIndex);
      if (preferredIndex < 0 || !this.canApplyStageAction(actionTarget.action, preferredSubEvents, preferredIndex)) {
        if (preferredIndex >= 0) {
          result = this.toStageActionResult(
            runtimeOwnerId,
            preferredSubEvents[preferredIndex],
            preferredIndex,
            actionTarget.action,
            preferred.autoInviter
          );
        }
        return state;
      }

      const nowIso = new Date().toISOString();
      const targetStageId = `${preferredSubEvents[preferredIndex]?.id ?? ''}`.trim();
      if (normalizedSlotSourceId) {
        const nextStatus = this.stageActionNextStatus(actionTarget, preferredSubEvents[preferredIndex]);
        const stageResultRevision = this.nextStageResultRevision(preferredSubEvents[preferredIndex], nextStatus);
        const updatedStage = {
          ...preferredSubEvents[preferredIndex],
          stageStatus: nextStatus,
          stageStatusReason: actionTarget.reason,
          stageStatusUpdatedAt: nowIso,
          stageFinalizedAt: nextStatus === 'F' ? nowIso : null,
          stageFinalizedByUserId: nextStatus === 'F' ? normalizedUserId : null,
          stageResultRevision
        };
        result = this.toStageActionResult(
          runtimeOwnerId,
          updatedStage,
          preferredIndex,
          actionTarget.action,
          actionTarget.action === 'start-tournament' ? false : preferred.autoInviter
        );
        if (actionTarget.action !== 'start-tournament') {
          return state;
        }
        const nextById = { ...table.byId };
        let changed = false;
        for (const id of table.ids) {
          const current = table.byId[id];
          if (!current || current.id !== normalizedSourceId) {
            continue;
          }
          nextById[id] = {
            ...current,
            autoInviter: false
          };
          changed = true;
        }
        return changed
          ? {
              ...state,
              [EVENTS_TABLE_NAME]: {
                ...table,
                byId: nextById
              }
            }
          : state;
      }
      const nextById = { ...table.byId };
      let changed = false;
      for (const id of table.ids) {
        const current = table.byId[id];
        if (!current || current.id !== runtimeOwnerId) {
          continue;
        }
        const subEvents = this.cloneSubEvents(current.subEvents) ?? [];
        const stageIndex = this.resolveStageIndex(subEvents, targetStageId, preferredIndex);
        if (stageIndex < 0 || !subEvents[stageIndex]) {
          continue;
        }
        const nextStatus = this.stageActionNextStatus(actionTarget, subEvents[stageIndex]);
        const stageResultRevision = this.nextStageResultRevision(subEvents[stageIndex], nextStatus);
        const updatedStage = {
          ...subEvents[stageIndex],
          stageStatus: nextStatus,
          stageStatusReason: actionTarget.reason,
          stageStatusUpdatedAt: nowIso,
          stageFinalizedAt: nextStatus === 'F' ? nowIso : null,
          stageFinalizedByUserId: nextStatus === 'F' ? normalizedUserId : null,
          stageResultRevision
        };
        subEvents[stageIndex] = updatedStage;
        if (!result) {
          result = this.toStageActionResult(
            runtimeOwnerId,
            updatedStage,
            stageIndex,
            actionTarget.action,
            actionTarget.action === 'start-tournament' ? false : current.autoInviter
          );
        }
        nextById[id] = {
          ...current,
          autoInviter: actionTarget.action === 'start-tournament' ? false : current.autoInviter,
          visibility: actionTarget.action === 'start-tournament' && preferredIndex === 0
            ? 'Invitation only'
            : current.visibility,
          subEvents,
          currentStage: tournamentCurrentStageFromSubEvents(subEvents)
        };
        changed = true;
      }
      return changed
        ? {
            ...state,
            [EVENTS_TABLE_NAME]: {
              ...table,
              byId: nextById
            }
          }
        : state;
    });
    return result;
  }

  private generatedSlotSubEvents(
    table: ActivityEventRecordCollection,
    parentEventId: string,
    slotSourceId: string
  ): ContractTypes.SubEventDTO[] {
    const parentRecord = this.computePreferredEventRecords(table)
      .find(record => record.id === parentEventId) ?? null;
    const slotRecord = table.ids
      .map(id => table.byId[id])
      .find(record => record?.id === slotSourceId && record.parentEventId === parentEventId);
    if (slotRecord) {
      const persisted = this.cloneSubEvents(slotRecord.subEvents) ?? [];
      if (persisted.length > 0) {
        return this.withStageRuntimeStates(persisted, slotSourceId, parentRecord ?? slotRecord);
      }
      const generated = LocalActivityEventsMapper.toSubEventsSlots(parentEventId, slotRecord, null)[0] ?? null;
      if (generated) {
        return this.withStageRuntimeStates(this.cloneSubEvents(generated.subEventItems) ?? [], slotSourceId, parentRecord ?? slotRecord);
      }
    }
    if (!parentRecord) {
      return [];
    }
    const slotDate = this.generatedSlotDateFromSourceId(parentEventId, slotSourceId);
    const queries: ActivityEventSubEventsQueryDTO[] = slotDate
      ? [
          { userId: '', eventId: parentEventId, order: 'upcoming', view: 'day', anchorDate: slotDate, rangeStart: slotDate, rangeEnd: slotDate },
          { userId: '', eventId: parentEventId, order: 'past', view: 'day', anchorDate: slotDate, rangeStart: slotDate, rangeEnd: slotDate }
        ]
      : [
          { userId: '', eventId: parentEventId, order: 'upcoming', view: 'day', anchorDate: null, rangeStart: null, rangeEnd: null },
          { userId: '', eventId: parentEventId, order: 'past', view: 'day', anchorDate: null, rangeStart: null, rangeEnd: null }
        ];
    for (const query of queries) {
      const slot = LocalActivityEventsMapper.toSubEventsSlots(parentEventId, parentRecord, query)
        .find(candidate => candidate.slotSourceId === slotSourceId || candidate.id === slotSourceId) ?? null;
      if (slot) {
        return this.withStageRuntimeStates(this.cloneSubEvents(slot.subEventItems) ?? [], slotSourceId, parentRecord);
      }
    }
    return [];
  }

  private withStageRuntimeStates(
    items: ContractTypes.SubEventDTO[],
    ownerId: string,
    eventRecord: ActivityEventRecord | null = null
  ): ContractTypes.SubEventDTO[] {
    const normalizedOwnerId = `${ownerId ?? ''}`.trim();
    if (!normalizedOwnerId || items.length === 0) {
      return items;
    }
    const table = this.memoryDb.read()[ACTIVITY_SUB_EVENT_STAGE_RUNTIME_TABLE_NAME] as Partial<ActivitySubEventStageRuntimeRecordCollection> | undefined;
    const byId = table?.byId ?? {};
    return items.map(item => {
      const subEventId = `${item.id ?? ''}`.trim();
      if (!subEventId) {
        return item;
      }
      const record = byId[`${normalizedOwnerId}:${subEventId}`];
      const state = record ? LocalActivitySubEventStageRuntimeMapper.toState(record) : null;
      const groupsCount = this.autoTournamentGroupCount(item, items, eventRecord)
        + this.manualGroupRecords(normalizedOwnerId, subEventId).length;
      return {
        ...item,
        stageStatus: `${state?.stageStatus ?? ''}`.trim() || item.stageStatus,
        stageStatusReason: `${state?.stageStatusReason ?? ''}`.trim() || item.stageStatusReason,
        stageStatusUpdatedAt: `${state?.stageStatusUpdatedAt ?? ''}`.trim() || item.stageStatusUpdatedAt,
        stageFinalizedAt: `${state?.stageFinalizedAt ?? ''}`.trim() || item.stageFinalizedAt,
        stageFinalizedByUserId: `${state?.stageFinalizedByUserId ?? ''}`.trim() || item.stageFinalizedByUserId,
        stageResultRevision: state?.stageResultRevision ?? item.stageResultRevision,
        groupsCount
      };
    });
  }

  private generatedSlotDateFromSourceId(parentEventId: string, slotSourceId: string): string | null {
    const prefix = `${parentEventId}:slot:`;
    if (!slotSourceId.startsWith(prefix)) {
      return null;
    }
    const sourceTail = slotSourceId.slice(prefix.length);
    const dateStart = sourceTail.indexOf(':');
    if (dateStart < 0) {
      return null;
    }
    const date = UiDateUtils.parseDate(sourceTail.slice(dateStart + 1));
    return date ? date.toISOString().slice(0, 10) : null;
  }

  querySubEventLeaderboard(eventId: string, subEventId: string): ContractTypes.SubEventLeaderboardState | null {
    const normalizedEventId = eventId.trim();
    const normalizedSubEventId = subEventId.trim();
    if (!normalizedEventId || !normalizedSubEventId) {
      return null;
    }
    const table = this.memoryDb.read()[EVENTS_TABLE_NAME];
    const record = this.computePreferredEventRecords(table)
      .find(item => item.id === normalizedEventId);
    const subEvents = this.runtimeSubEvents(record);
    const stage = subEvents.find(item => `${item.id ?? ''}`.trim() === normalizedSubEventId) ?? null;
    if (!record || !stage) {
      return null;
    }
    const leaderboardType = stage.tournamentLeaderboardType === 'Fifa' ? 'Fifa' : 'Score';
    const membersTable = this.normalizeActivityMembersCollection(
      this.memoryDb.read()[ACTIVITY_MEMBERS_TABLE_NAME]
    );
    const groups = this.stageGroupsForDisplay(normalizedEventId, stage, subEvents, record).map((group, groupIndex) => {
      const groupId = `${group.id ?? `${normalizedSubEventId}-group-${groupIndex + 1}`}`.trim();
      const groupMemberRecords = this.groupMemberRecordsFromTable(
        membersTable,
        normalizedEventId,
        normalizedSubEventId,
        groupId
      );
      const persistedMembers = groupMemberRecords.filter(member => member.status === 'accepted');
      const terminalMemberStates = new Map(groupMemberRecords
        .filter(member => member.status === 'disqualified' || member.status === 'removed')
        .map(member => [member.userId, member.status === 'disqualified' ? 'DQ' : 'R'] as const));
      const terminalMemberNames = new Map(groupMemberRecords
        .filter(member => member.status === 'disqualified' || member.status === 'removed')
        .map(member => [member.userId, member.name.trim() || member.userId] as const));
      const memberCount = Math.max(
        persistedMembers.length,
        2,
        Math.trunc(Number(group.capacityMax ?? stage.tournamentGroupCapacityMax ?? stage.capacityMax) || 4)
      );
      const advancePerGroup = Math.max(1, Math.trunc(Number(stage.tournamentAdvancePerGroup) || 1));
      const members = persistedMembers.map(member => ({
        id: member.userId,
        name: member.name.trim() || '-----'
      }));
      for (let memberIndex = members.length; memberIndex < memberCount; memberIndex += 1) {
        members.push({ id: `${groupId}-member-${memberIndex + 1}`, name: '-----' });
      }
      const scoreEntries = this.localScoreEntriesByGroupKey.get(this.leaderboardGroupKey(normalizedEventId, normalizedSubEventId, groupId)) ?? [];
      const fifaMatches = this.localFifaMatchesByGroupKey.get(this.leaderboardGroupKey(normalizedEventId, normalizedSubEventId, groupId)) ?? [];
      return {
        groupId,
        title: `${group.name ?? `Group ${groupIndex + 1}`}`.trim() || `Group ${groupIndex + 1}`,
        memberCount,
        advancePerGroup,
        advancingMemberIds: this.localAdvancingMemberIds(stage, members, scoreEntries, fifaMatches).slice(0, advancePerGroup),
        members,
        scoreEntries: scoreEntries.map(entry => ({ ...entry })),
        fifaMatches: fifaMatches.map(match => ({ ...match })),
        scoreRows: this.localScoreRows(members, scoreEntries, terminalMemberStates, terminalMemberNames),
        fifaRows: this.localFifaRows(members, fifaMatches, terminalMemberStates, terminalMemberNames)
      };
    });
    return {
      eventId: normalizedEventId,
      subEventId: normalizedSubEventId,
      title: `${stage.name ?? 'Stage results'}`.trim(),
      leaderboardType,
      groups
    };
  }

  queryAcceptedTournamentStageMemberUserIds(eventId: string, subEventId: string): string[] {
    const normalizedEventId = eventId.trim();
    const normalizedSubEventId = subEventId.trim();
    if (!normalizedEventId || !normalizedSubEventId) {
      return [];
    }
    const record = this.computePreferredEventRecords(this.memoryDb.read()[EVENTS_TABLE_NAME])
      .find(item => item.id === normalizedEventId) ?? null;
    if (!record) {
      return [];
    }
    const stages = this.runtimeSubEvents(record);
    const stage = stages.find(item => `${item.id ?? ''}`.trim() === normalizedSubEventId) ?? null;
    if (!stage) {
      return [];
    }
    const membersTable = this.normalizeActivityMembersCollection(
      this.memoryDb.read()[ACTIVITY_MEMBERS_TABLE_NAME]
    );
    return this.normalizeUserIds(this.stageGroupsForDisplay(normalizedEventId, stage, stages, record)
      .flatMap(group => this.groupMemberRecordsFromTable(
        membersTable,
        normalizedEventId,
        normalizedSubEventId,
        `${group.id ?? ''}`.trim()
      ))
      .filter(member => member.status === 'accepted')
      .map(member => member.userId));
  }

  queryTournamentGroups(query: ContractTypes.EventTournamentGroupsQueryDTO): ContractTypes.EventTournamentGroupsStateDTO | null {
    const normalizedUserId = `${query.userId ?? ''}`.trim();
    const normalizedEventId = `${query.eventId ?? ''}`.trim();
    if (!normalizedUserId || !normalizedEventId) {
      return null;
    }
    const record = this.computePreferredEventRecords(this.memoryDb.read()[EVENTS_TABLE_NAME])
      .find(item => item.id === normalizedEventId) ?? null;
    return this.buildTournamentGroupsState(normalizedUserId, normalizedEventId, record);
  }

  queryTournamentStageGroups(
    query: ContractTypes.EventTournamentStageGroupsQueryDTO
  ): ContractTypes.EventTournamentGroupDTO[] {
    const normalizedEventId = `${query.eventId ?? ''}`.trim();
    const normalizedSlotId = `${query.slotId ?? ''}`.trim();
    const ownerSourceId = normalizedSlotId || normalizedEventId;
    const normalizedStageId = `${query.stageId ?? ''}`.trim();
    if (!ownerSourceId || !normalizedStageId) {
      return [];
    }
    const records = this.computePreferredEventRecords(this.memoryDb.read()[EVENTS_TABLE_NAME]);
    const record = records
      .find(item => item.id === ownerSourceId || `${(item as { sourceId?: string }).sourceId ?? ''}`.trim() === ownerSourceId)
      ?? (normalizedSlotId
        ? records.find(item => item.id === normalizedEventId || `${(item as { sourceId?: string }).sourceId ?? ''}`.trim() === normalizedEventId) ?? null
        : null);
    const stage = this.runtimeSubEvents(record)
      .find(item => `${item.id ?? ''}`.trim() === normalizedStageId) ?? null;
    if (!stage) {
      return [];
    }
    const stages = this.runtimeSubEvents(record);
    const stageRuntime = this.stageRuntimeRecord(ownerSourceId, normalizedStageId);
    const membersTable = this.normalizeActivityMembersCollection(
      this.memoryDb.read()[ACTIVITY_MEMBERS_TABLE_NAME]
    );
    return this.stageGroupsForDisplay(ownerSourceId, stage, stages, record)
      .map((group, groupIndex) => this.tournamentGroupDto(
        `${query.userId ?? ''}`.trim(),
        ownerSourceId,
        stage,
        group,
        groupIndex,
        stageRuntime,
        membersTable
      ));
  }

  queryTournamentStageSnapshot(
    query: ContractTypes.EventTournamentStageGroupsQueryDTO
  ): ContractTypes.EventTournamentStageSnapshotDTO {
    const eventId = `${query.eventId ?? ''}`.trim();
    const stageId = `${query.stageId ?? ''}`.trim();
    if (!eventId || !stageId) {
      return { groups: [], leaderboard: null };
    }
    return {
      groups: this.queryTournamentStageGroups(query),
      leaderboard: this.querySubEventLeaderboard(eventId, stageId)
    };
  }

  queryTournamentStagePending(ownerSourceId: string, stageId: string): number {
    return this.queryTournamentStageGroups({
      eventId: `${ownerSourceId ?? ''}`.trim(),
      stageId: `${stageId ?? ''}`.trim()
    }).reduce((stageTotal, group) => {
      const memberPending = Math.max(0, Math.trunc(Number(group.membersPending) || 0));
      const resourcePending = AppConstants.ASSET_TYPES.reduce(
        (groupTotal, type) => groupTotal
          + Math.max(0, Math.trunc(Number(group.resourceMetricsByType?.[type]?.pending) || 0)),
        0
      );
      return stageTotal + memberPending + resourcePending;
    }, 0);
  }

  syncTournamentStagePending(ownerSourceId: string, stageId: string): void {
    const normalizedOwnerSourceId = `${ownerSourceId ?? ''}`.trim();
    const normalizedStageId = `${stageId ?? ''}`.trim();
    if (!normalizedOwnerSourceId || !normalizedStageId) {
      return;
    }
    const slotMarker = normalizedOwnerSourceId.indexOf(':slot:');
    const parentSourceId = slotMarker > 0
      ? normalizedOwnerSourceId.slice(0, slotMarker)
      : normalizedOwnerSourceId;
    const runtimeTable = this.normalizeStageRuntimeCollection(
      this.memoryDb.read()[ACTIVITY_SUB_EVENT_STAGE_RUNTIME_TABLE_NAME]
    );
    const runtimeOwnerIds = new Set<string>([parentSourceId, normalizedOwnerSourceId]);
    for (const runtimeId of runtimeTable.ids) {
      const runtime = runtimeTable.byId[runtimeId];
      if (
        !runtime
        || `${runtime.status ?? 'A'}`.trim() === 'D'
        || `${runtime.subEventId ?? ''}`.trim() !== normalizedStageId
      ) {
        continue;
      }
      const runtimeOwnerId = `${runtime.ownerId ?? ''}`.trim();
      if (runtimeOwnerId === parentSourceId || runtimeOwnerId.startsWith(`${parentSourceId}:slot:`)) {
        runtimeOwnerIds.add(runtimeOwnerId);
      }
    }
    const groupsPending = [...runtimeOwnerIds].reduce(
      (total, runtimeOwnerId) => total + this.queryTournamentStagePending(runtimeOwnerId, normalizedStageId),
      0
    );
    this.memoryDb.write(state => {
      const table = state[EVENTS_TABLE_NAME] as ActivityEventRecordCollection;
      let changed = false;
      const byId = { ...table.byId };
      for (const id of table.ids) {
        const record = table.byId[id];
        const sourceId = `${(record as { sourceId?: string } | null)?.sourceId ?? ''}`.trim();
        if (!record || (record.id !== parentSourceId && sourceId !== parentSourceId)) {
          continue;
        }
        let stageFound = false;
        const subEvents = (record.subEvents ?? []).map(item => {
          if (`${item.id ?? ''}`.trim() !== normalizedStageId) {
            return item;
          }
          stageFound = true;
          return { ...item, groupsPending };
        });
        if (!stageFound) {
          continue;
        }
        byId[id] = {
          ...record,
          subEvents,
          activity: subEvents.reduce(
            (total, item) => total + Math.max(0, Math.trunc(Number(item.groupsPending) || 0)),
            0
          )
        };
        changed = true;
      }
      return changed
        ? {
            ...state,
            [EVENTS_TABLE_NAME]: {
              ...table,
              byId
            }
          }
        : state;
    });
  }

  saveTournamentGroup(request: ContractTypes.EventTournamentGroupUpsertRequestDTO): ContractTypes.EventTournamentGroupsStateDTO | null {
    const actorUserId = `${request.actorUserId ?? ''}`.trim();
    const eventId = `${request.eventId ?? ''}`.trim();
    const slotId = `${request.slotId ?? ''}`.trim();
    const ownerSourceId = slotId || eventId;
    const subEventId = `${request.subEventId ?? ''}`.trim();
    const name = `${request.name ?? ''}`.trim();
    if (!actorUserId || !ownerSourceId || !subEventId || !name) {
      return this.buildTournamentGroupsState(actorUserId, ownerSourceId, null);
    }

    const preferredRecords = this.computePreferredEventRecords(this.memoryDb.read()[EVENTS_TABLE_NAME]);
    const ownerRecord = preferredRecords
      .find(item => item.id === ownerSourceId || `${(item as { sourceId?: string }).sourceId ?? ''}`.trim() === ownerSourceId) ?? null;
    const parentRecord = eventId
      ? preferredRecords.find(item => item.id === eventId || `${(item as { sourceId?: string }).sourceId ?? ''}`.trim() === eventId) ?? null
      : null;
    const definitionRecord = ownerRecord ?? (slotId ? parentRecord : null);
    const permissionRecord = parentRecord ?? ownerRecord;
    if (!definitionRecord || !permissionRecord || !this.isEventAdminRecord(permissionRecord, actorUserId)) {
      return this.buildTournamentGroupsState(actorUserId, ownerSourceId, definitionRecord);
    }

    const groupId = `${request.groupId ?? ''}`.trim();
    const capacityMin = Math.max(0, Math.trunc(Number(request.capacityMin) || 0));
    const capacityMax = Math.max(capacityMin, Math.trunc(Number(request.capacityMax) || capacityMin));
    const stages = this.runtimeSubEvents(definitionRecord);
    const stage = stages
      .find(item => `${item.id ?? ''}`.trim() === subEventId) ?? null;
    this.memoryDb.write(state => {
      const groupsTable = this.normalizeSubEventGroupsCollection(state[ACTIVITY_SUB_EVENT_GROUPS_TABLE_NAME]);
      const nextGroupId = groupId || this.nextTournamentGroupId(ownerSourceId, subEventId, groupsTable);
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const groupOwnerId = this.manualGroupOwnerId(ownerSourceId, subEventId);
      const recordId = this.manualGroupRecordId(ownerSourceId, subEventId, nextGroupId);
      const existing = groupsTable.byId[recordId] ?? null;
      const record: ActivitySubEventGroupRecord = {
        id: recordId,
        status: 'A',
        ownerId: groupOwnerId,
        groupId: nextGroupId,
        name,
        capacityMin,
        capacityMax,
        ownerKey: groupOwnerId,
        createdMs: existing?.createdMs ?? nowMs,
        updatedMs: nowMs,
        createdAtIso: existing?.createdAtIso ?? nowIso,
        updatedAtIso: nowIso
      };
      const nextGroupsTable = this.upsertSubEventGroupRecordCollection(groupsTable, record);
      const nextStageRuntimeTable = this.upsertStageRuntimeGroupsCountCollection(
        state[ACTIVITY_SUB_EVENT_STAGE_RUNTIME_TABLE_NAME],
        nextGroupsTable,
        ownerSourceId,
        subEventId,
        stage,
        stages,
        definitionRecord,
        nowMs,
        nowIso
      );
      return {
        ...state,
        [ACTIVITY_SUB_EVENT_GROUPS_TABLE_NAME]: nextGroupsTable,
        [ACTIVITY_SUB_EVENT_STAGE_RUNTIME_TABLE_NAME]: nextStageRuntimeTable
      };
    });
    return this.buildTournamentGroupsState(actorUserId, ownerSourceId, definitionRecord);
  }

  deleteTournamentGroup(request: ContractTypes.EventTournamentGroupDeleteRequestDTO): ContractTypes.EventTournamentGroupsStateDTO | null {
    const actorUserId = `${request.actorUserId ?? ''}`.trim();
    const eventId = `${request.eventId ?? ''}`.trim();
    const slotId = `${request.slotId ?? ''}`.trim();
    const ownerSourceId = slotId || eventId;
    const subEventId = `${request.subEventId ?? ''}`.trim();
    const groupId = `${request.groupId ?? ''}`.trim();
    const preferredRecords = this.computePreferredEventRecords(this.memoryDb.read()[EVENTS_TABLE_NAME]);
    const ownerRecord = preferredRecords
      .find(item => item.id === ownerSourceId || `${(item as { sourceId?: string }).sourceId ?? ''}`.trim() === ownerSourceId) ?? null;
    const parentRecord = eventId
      ? preferredRecords.find(item => item.id === eventId || `${(item as { sourceId?: string }).sourceId ?? ''}`.trim() === eventId) ?? null
      : null;
    const definitionRecord = ownerRecord ?? (slotId ? parentRecord : null);
    const permissionRecord = parentRecord ?? ownerRecord;
    if (!actorUserId || !ownerSourceId || !subEventId || !groupId || !definitionRecord || !permissionRecord || !this.isEventAdminRecord(permissionRecord, actorUserId)) {
      return this.buildTournamentGroupsState(actorUserId, ownerSourceId, definitionRecord);
    }

    const stages = this.runtimeSubEvents(definitionRecord);
    const stage = stages
      .find(item => `${item.id ?? ''}`.trim() === subEventId) ?? null;
    this.memoryDb.write(state => {
      const groupsTable = this.normalizeSubEventGroupsCollection(state[ACTIVITY_SUB_EVENT_GROUPS_TABLE_NAME]);
      const recordId = this.manualGroupRecordId(ownerSourceId, subEventId, groupId);
      const existing = groupsTable.byId[recordId] ?? null;
      if (!existing) {
        return state;
      }
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const nextGroupsTable = this.upsertSubEventGroupRecordCollection(groupsTable, {
        ...existing,
        status: 'D',
        updatedMs: nowMs,
        updatedAtIso: nowIso
      });
      const nextStageRuntimeTable = this.upsertStageRuntimeGroupsCountCollection(
        state[ACTIVITY_SUB_EVENT_STAGE_RUNTIME_TABLE_NAME],
        nextGroupsTable,
        ownerSourceId,
        subEventId,
        stage,
        stages,
        definitionRecord,
        nowMs,
        nowIso
      );
      return {
        ...state,
        [ACTIVITY_SUB_EVENT_GROUPS_TABLE_NAME]: nextGroupsTable,
        [ACTIVITY_SUB_EVENT_STAGE_RUNTIME_TABLE_NAME]: nextStageRuntimeTable
      };
    });
    this.localScoreEntriesByGroupKey.delete(this.leaderboardGroupKey(ownerSourceId, subEventId, groupId));
    this.localFifaMatchesByGroupKey.delete(this.leaderboardGroupKey(ownerSourceId, subEventId, groupId));
    return this.buildTournamentGroupsState(actorUserId, ownerSourceId, definitionRecord);
  }

  markTournamentGroupsDeletedByParentSubEventIds(parentEventId: string, subEventIds: readonly string[]): number {
    const normalizedParentId = `${parentEventId ?? ''}`.trim();
    const removed = new Set((subEventIds ?? []).map(id => `${id ?? ''}`.trim()).filter(Boolean));
    if (!normalizedParentId || removed.size === 0) {
      return 0;
    }
    let changedCount = 0;
    this.memoryDb.write(state => {
      const table = this.normalizeSubEventGroupsCollection(state[ACTIVITY_SUB_EVENT_GROUPS_TABLE_NAME]);
      const runtimeTable = this.normalizeStageRuntimeCollection(state[ACTIVITY_SUB_EVENT_STAGE_RUNTIME_TABLE_NAME]);
      const runtimeGroupOwnerIds = new Set(runtimeTable.ids
        .map(id => runtimeTable.byId[id])
        .filter((record): record is ActivitySubEventStageRuntimeRecord => Boolean(record))
        .filter(record => `${record.status ?? 'A'}`.trim() !== 'D')
        .filter(record => this.isRuntimeOwnerRecord(record.ownerId, normalizedParentId))
        .filter(record => removed.has(`${record.subEventId ?? ''}`.trim()))
        .map(record => record.id));
      let nextTable = table;
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      for (const id of table.ids) {
        const record = table.byId[id];
        if (!record || `${record.status ?? 'A'}`.trim() === 'D') {
          continue;
        }
        if (!runtimeGroupOwnerIds.has(record.ownerId)) {
          continue;
        }
        nextTable = this.upsertSubEventGroupRecordCollection(nextTable, {
          ...record,
          status: 'D',
          updatedMs: nowMs,
          updatedAtIso: nowIso
        });
        changedCount += 1;
      }
      return changedCount > 0
        ? {
            ...state,
            [ACTIVITY_SUB_EVENT_GROUPS_TABLE_NAME]: nextTable
          }
        : state;
    });
    return changedCount;
  }

  private isRuntimeOwnerRecord(ownerId: string, parentEventId: string): boolean {
    const normalizedOwnerId = `${ownerId ?? ''}`.trim();
    const normalizedParentId = `${parentEventId ?? ''}`.trim();
    return Boolean(normalizedOwnerId && normalizedParentId)
      && (normalizedOwnerId === normalizedParentId || normalizedOwnerId.startsWith(`${normalizedParentId}:`));
  }

  upsertSubEventLeaderboardEntry(request: ContractTypes.SubEventLeaderboardEntryUpsertRequestDTO): ContractTypes.SubEventLeaderboardState | null {
    const eventId = `${request.eventId ?? ''}`.trim();
    const subEventId = `${request.subEventId ?? ''}`.trim();
    const groupId = `${request.groupId ?? ''}`.trim();
    if (!eventId || !subEventId || !groupId) {
      return null;
    }
    const key = this.leaderboardGroupKey(eventId, subEventId, groupId);
    if (request.mode === 'Fifa') {
      const homeMemberId = `${request.homeMemberId ?? ''}`.trim();
      const awayMemberId = `${request.awayMemberId ?? ''}`.trim();
      if (!homeMemberId || !awayMemberId || homeMemberId === awayMemberId) {
        return this.querySubEventLeaderboard(eventId, subEventId);
      }
      const pairKey = [homeMemberId, awayMemberId].sort(ActivityUtils.compareCodeUnits).join(':');
      const matches = [...(this.localFifaMatchesByGroupKey.get(key) ?? [])];
      const index = matches.findIndex(match => [match.homeMemberId, match.awayMemberId].sort(ActivityUtils.compareCodeUnits).join(':') === pairKey);
      const nextMatch: ContractTypes.SubEventLeaderboardFifaMatch = {
        id: index >= 0 ? matches[index].id : `local-fifa-${Date.now()}-${secureRandomUuid()}`,
        stageId: subEventId,
        groupId,
        homeMemberId,
        awayMemberId,
        homeScore: Math.max(0, Math.trunc(Number(request.homeScore) || 0)),
        awayScore: Math.max(0, Math.trunc(Number(request.awayScore) || 0)),
        note: `${request.note ?? ''}`.trim(),
        createdAtMs: Date.now()
      };
      if (index >= 0) {
        matches[index] = nextMatch;
      } else {
        matches.push(nextMatch);
      }
      this.localFifaMatchesByGroupKey.set(key, matches);
      return this.querySubEventLeaderboard(eventId, subEventId);
    }

    const memberId = `${request.memberId ?? ''}`.trim();
    if (!memberId || request.scoreValue === null || request.scoreValue === undefined) {
      return this.querySubEventLeaderboard(eventId, subEventId);
    }
    const scoreEntries = [...(this.localScoreEntriesByGroupKey.get(key) ?? [])];
    scoreEntries.push({
      id: `local-score-${Date.now()}-${secureRandomUuid()}`,
      stageId: subEventId,
      groupId,
      memberId,
      value: Math.trunc(Number(request.scoreValue) || 0),
      note: `${request.note ?? ''}`.trim(),
      createdAtMs: Date.now()
    });
    this.localScoreEntriesByGroupKey.set(key, scoreEntries);
    return this.querySubEventLeaderboard(eventId, subEventId);
  }

  requestJoin(
    userId: string,
    sourceId: string,
    slotSourceId: string | null = null,
    accepted = false,
    waitingList = false,
    approvalRequested = false
  ): ActivityEventRecord | null {
    const normalizedUserId = userId.trim();
    const normalizedSourceId = sourceId.trim();
    const normalizedSlotSourceId = slotSourceId?.trim() || '';
    if (!normalizedUserId || !normalizedSourceId) {
      return null;
    }

    const preferredRecord = this.computePreferredEventRecords(this.memoryDb.read()[EVENTS_TABLE_NAME])
      .find(record => record.id === normalizedSourceId);
    if (!preferredRecord || this.organizerHidden(normalizedUserId, preferredRecord.creatorUserId)) {
      return null;
    }
    const acceptedStatus = accepted && !approvalRequested;

    const idsToJoin = Array.from(new Set([
      normalizedSourceId,
      normalizedSlotSourceId
    ].filter(Boolean)));
    if (idsToJoin.length === 0) {
      return null;
    }

    this.memoryDb.write(state => {
      const eventTable = state[EVENTS_TABLE_NAME];
      const usersTable = state[USERS_TABLE_NAME];
      const nextMembersTable = this.normalizeActivityMembersCollection(state[ACTIVITY_MEMBERS_TABLE_NAME]);

      for (const joinedId of idsToJoin) {
        const current = eventTable.ids
          .map(recordKey => eventTable.byId[recordKey])
          .find(record => record?.id === joinedId);
        if (!current) {
          continue;
        }
        this.upsertEventActivityMember(
          nextMembersTable,
          current,
          normalizedUserId,
          acceptedStatus ? 'accepted' : 'pending',
          waitingList,
          approvalRequested,
          usersTable.byId[normalizedUserId] ?? null
        );
      }

      return {
        ...state,
        [ACTIVITY_MEMBERS_TABLE_NAME]: nextMembersTable
      };
    });

    this.memoryDb.write(state => {
      const table = state[EVENTS_TABLE_NAME];
      const membersTable = this.normalizeActivityMembersCollection(state[ACTIVITY_MEMBERS_TABLE_NAME]);
      const nextById = { ...table.byId };
      const nextIds = [...table.ids];

      const affected: ActivityEventRecord[] = [];
      for (const recordKey of table.ids) {
        const current = table.byId[recordKey];
        if (!current || !idsToJoin.includes(current.id)) {
          continue;
        }
        const acceptedMemberUserIds = this.eventMemberUserIdsByStatusFromTable(membersTable, current.id, 'accepted')
          .filter(userId => this.eventMemberParticipatesFromTable(membersTable, current.id, userId));
        const acceptedMembers = this.eventMemberUserIdsByPredicate(
          membersTable,
          current.id,
          member => member.status === 'accepted' && member.organizerOnly !== true
        ).length;
        const pendingMemberUserIds = this.eventMemberUserIdsByStatusFromTable(membersTable, current.id, 'pending');
        const invitedMemberUserIds = this.eventMemberUserIdsByPredicate(membersTable, current.id, member =>
          member.status === 'pending' && this.isInvitationMember(member)
        );
        const pendingRequestMemberUserIds = this.eventMemberUserIdsByPredicate(membersTable, current.id, member =>
          member.status === 'pending' && !this.isInvitationMember(member)
        );
        nextById[recordKey] = {
          ...current,
          acceptedMembers,
          pendingMembers: pendingMemberUserIds.length,
          acceptedMemberUserIds,
          pendingMemberUserIds,
          invitedMemberUserIds,
          pendingRequestMemberUserIds,
          capacityTotal: Math.max(acceptedMembers, current.capacityTotal),
          full: this.directRecordFull(acceptedMembers, Math.max(acceptedMembers, current.capacityTotal))
        };
        affected.push(nextById[recordKey]);
      }

      return {
        ...state,
        [CONTACTS_TABLE_NAME]: syncEventChatRequests(state[CONTACTS_TABLE_NAME], affected, membersTable),
        [EVENTS_TABLE_NAME]: {
          byId: nextById,
          ids: nextIds
        }
      };
    });

    this.materializeSlotRecords();
    const refreshed = this.computePreferredEventRecords(this.memoryDb.read()[EVENTS_TABLE_NAME])
      .find(record => record.id === (normalizedSlotSourceId || normalizedSourceId))
      ?? preferredRecord;
    return this.buildMembershipProjectionRecord(normalizedUserId, refreshed);
  }

  leaveEvent(
    userId: string,
    sourceId: string,
    options: {
      slotSourceId?: string | null;
      removeMembershipOnly?: boolean;
    } = {}
  ): LocalEventRemoval | null {
    const normalizedUserId = userId.trim();
    const normalizedSourceId = sourceId.trim();
    if (!normalizedUserId || !normalizedSourceId) {
      return null;
    }

    if (options.removeMembershipOnly === true) {
      return this.removeEventActivityMembership(
        normalizedUserId,
        normalizedSourceId,
        options.slotSourceId?.trim() || null
      );
    }

    this.trashItem(normalizedUserId, normalizedSourceId);
    const record = this.findItem(normalizedUserId, normalizedSourceId);
    return record ? { record, rooms: [], childRooms: [] } : null;
  }

  private removeEventActivityMembership(
    normalizedUserId: string,
    normalizedSourceId: string,
    normalizedSlotSourceId: string | null
  ): LocalEventRemoval | null {
    const preferredRecord = this.computePreferredEventRecords(this.memoryDb.read()[EVENTS_TABLE_NAME])
      .find(record => record.id === normalizedSourceId);
    if (!preferredRecord) {
      return null;
    }
    const rooms = new Map<string, ActivityEventRecord>();
    const childRooms: ActivityContracts.ActivityMemberOwnerRef[] = [];
    const joined = preferredRecord.acceptedMemberUserIds?.includes(normalizedUserId)
      && !this.isEventAdminRecord(preferredRecord, normalizedUserId);
    if (joined) this.trashItem(normalizedUserId, normalizedSourceId);
    this.memoryDb.write(state => {
      const eventTable = state[EVENTS_TABLE_NAME];
      const nextMembersTable = this.normalizeActivityMembersCollection(state[ACTIVITY_MEMBERS_TABLE_NAME]);
      const idsToLeave = this.membershipRemovalEventIds(
        eventTable,
        nextMembersTable,
        normalizedUserId,
        normalizedSourceId,
        normalizedSlotSourceId
      );
      for (const eventId of idsToLeave) {
        this.deleteEventActivityMember(nextMembersTable, eventId, normalizedUserId, joined && eventId === normalizedSourceId);
      }
      if (joined) {
        for (const id of nextMembersTable.ids) {
          const row = nextMembersTable.byId[id];
          if (row.userId !== normalizedUserId || row.status !== 'accepted'
              || (row.ownerType !== 'subEvent' && row.ownerType !== 'group')
              || !row.ownerId.startsWith(normalizedSourceId + ':')) continue;
          nextMembersTable.byId[id] = { ...row, status: 'deleted', suppressionRootOwnerId: normalizedSourceId };
          childRooms.push({ ownerType: row.ownerType, ownerId: row.ownerId });
        }
      }

      const nextById = { ...eventTable.byId };
      const affected: ActivityEventRecord[] = [];
      for (const recordKey of eventTable.ids) {
        const current = eventTable.byId[recordKey];
        if (!current || !idsToLeave.includes(current.id)) {
          continue;
        }
        const acceptedMemberUserIds = this.eventMemberUserIdsByStatusFromTable(nextMembersTable, current.id, 'accepted')
          .filter(userId => this.eventMemberParticipatesFromTable(nextMembersTable, current.id, userId));
        const acceptedMembers = this.eventMemberUserIdsByPredicate(
          nextMembersTable,
          current.id,
          member => member.status === 'accepted' && member.organizerOnly !== true
        ).length;
        const pendingMemberUserIds = this.eventMemberUserIdsByStatusFromTable(nextMembersTable, current.id, 'pending');
        const invitedMemberUserIds = this.eventMemberUserIdsByPredicate(nextMembersTable, current.id, member =>
          member.status === 'pending' && this.isInvitationMember(member)
        );
        const pendingRequestMemberUserIds = this.eventMemberUserIdsByPredicate(nextMembersTable, current.id, member =>
          member.status === 'pending' && !this.isInvitationMember(member)
        );
        nextById[recordKey] = {
          ...current,
          acceptedMembers,
          pendingMembers: pendingMemberUserIds.length,
          acceptedMemberUserIds,
          pendingMemberUserIds,
          invitedMemberUserIds,
          pendingRequestMemberUserIds,
          capacityTotal: Math.max(acceptedMembers, current.capacityTotal),
          full: this.directRecordFull(acceptedMembers, Math.max(acceptedMembers, current.capacityTotal))
        };
        affected.push(nextById[recordKey]);
        if (current.id !== normalizedSourceId && current.generated && current.eventType === 'tournament-room'
            && current.acceptedMemberUserIds?.includes(normalizedUserId) && !acceptedMemberUserIds.includes(normalizedUserId)) {
          rooms.set(current.id, nextById[recordKey]);
        }
      }

      return {
        ...state,
        [ACTIVITY_MEMBERS_TABLE_NAME]: nextMembersTable,
        [CONTACTS_TABLE_NAME]: syncEventChatRequests(state[CONTACTS_TABLE_NAME], affected, nextMembersTable),
        [EVENTS_TABLE_NAME]: {
          byId: nextById,
          ids: [...eventTable.ids]
        }
      };
    });

    this.materializeSlotRecords();
    const refreshed = this.computePreferredEventRecords(this.memoryDb.read()[EVENTS_TABLE_NAME])
      .find(record => record.id === normalizedSourceId)
      ?? preferredRecord;
    return { record: this.buildMembershipProjectionRecord(normalizedUserId, refreshed), rooms: [...rooms.values()], childRooms };
  }

  isItemTrashed(userId: string, sourceId: string): boolean {
    const record = this.findItem(userId, sourceId);
    return !!record && this.isTrashStatus(record);
  }

  countTicketItemsByUser(userId: string): number {
    return this.queryUserRecords(userId)
      .filter(record => !this.isInvitationRecordForUser(record, userId))
      .filter(record => !this.isTrashStatus(record))
      .filter(record => record.ticketing === true)
      .length;
  }

  countUpcomingActiveEventItemsByUser(userId: string): number {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return 0;
    }
    return this.queryEventRecordsByFilter(normalizedUserId, 'active-events')
      .filter(record => this.matchesActivitiesSecondaryFilter(record, 'recent'))
      .length;
  }

  queryUserEventCounterSnapshot(userId: string): {
    events: number;
    invitations: number;
    hosting: number;
    event: Required<UserEventCountersDto>;
  } {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return {
        events: 0,
        invitations: 0,
        hosting: 0,
        event: { all: 0, active: 0, pending: 0, invitations: 0, hosting: 0, drafts: 0, watchlist: 0, trash: 0 }
      };
    }
    const userItems = this.queryUserRecords(normalizedUserId);
    const now = Date.now();
    const currentItems = userItems.filter(record => this.resolveActivitiesEndTimestamp(record) > now);
    const scope = (filter: ActivityEventScopeFilter) =>
      this.queryEventRecordsByFilter(normalizedUserId, filter, 'all', currentItems);
    const invitations = scope('invitations').length;
    const hostingItems = scope('my-events');
    const pending = scope('pending').length;
    const active = scope('active-events').length;
    const hosting = hostingItems.length;
    const all = new Set(scope('all').map(record => record.id)).size;
    const watchlist = userItems
      .filter(record => record.watched === true && !this.isTrashStatus(record))
      .length;
    return {
      events: active,
      invitations,
      hosting,
      event: {
        all,
        active,
        pending,
        invitations,
        hosting,
        drafts: hostingItems.filter(record => this.normalizeEventStatus(record.status) === 'DR').length,
        watchlist,
        trash: this.queryTrashedItemsByUser(normalizedUserId).length
      }
    };
  }

  countPendingFeedbackByUser(userId: string, feedbackUnlockDelayMs: number): number {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return 0;
    }
    const eventItems = this.queryFeedbackCandidateItemsByUser(normalizedUserId);
    const feedbackTable = this.memoryDb.read()[FEEDBACK_STATES_TABLE_NAME];
    const nowMs = Date.now();
    return eventItems.filter(item => {
      if (this.isEventAdminRecord(item, normalizedUserId)) {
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

  private resolveStateRecordKeysFromTable(
    table: ActivityEventRecordCollection,
    userId: string,
    sourceId: string
  ): string[] {
    const normalizedUserId = userId.trim();
    const normalizedSourceId = sourceId.trim();
    if (!normalizedUserId || !normalizedSourceId) {
      return [];
    }
    return table.ids
      .filter((recordKey, index, recordKeys) => recordKeys.indexOf(recordKey) === index)
      .filter(recordKey => {
        const record = table.byId[recordKey];
        return !!record
          && record.id === normalizedSourceId
          && (this.isEventAdminRecord(record, normalizedUserId) || record.userId === normalizedUserId);
      });
  }

  private findItem(
    userId: string,
    sourceId: string
  ): ActivityEventRecord | null {
    const recordKey = this.resolveRecordKey(userId, sourceId);
    if (!recordKey) {
      return null;
    }
    const record = this.memoryDb.read()[EVENTS_TABLE_NAME].byId[recordKey];
    return record ? record : null;
  }

  private resolveRecordKey(
    userId: string,
    sourceId: string
  ): string | null {
    const normalizedUserId = userId.trim();
    const normalizedSourceId = sourceId.trim();
    if (!normalizedUserId || !normalizedSourceId) {
      return null;
    }
    const table = this.memoryDb.read()[EVENTS_TABLE_NAME];
    return table.ids.find(recordKey => {
      const record = table.byId[recordKey];
      return !!record
        && record.id === normalizedSourceId
        && (
          this.isEventAdminRecord(record, normalizedUserId)
          || record.userId === normalizedUserId
          || this.hasTrackedUserParticipation(record, normalizedUserId)
        );
    }) ?? null;
  }

  private queryUserRecords(userId: string): ActivityEventRecord[] {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return [];
    }
    if (this.isSetupRequiredDemoProfile(normalizedUserId)) {
      return [];
    }
    const table = this.memoryDb.read()[EVENTS_TABLE_NAME];
    const preferredRecords = this.computePreferredEventRecords(table);
    const preferredRecordByEventId = new Map(preferredRecords.map(record => [record.id, record]));
    const directRecords = table.ids
      .map(id => this.normalizePersistedEventRecord(table.byId[id]))
      .filter((record): record is ActivityEventRecord => Boolean(record))
      .filter(record => this.isRootActivityRecord(record))
      .filter(record => record.userId === normalizedUserId)
      .filter(record => this.shouldIncludeUserDirectRecord(record, normalizedUserId, preferredRecordByEventId.get(record.id)))
      .map(record => this.withCurrentUserWatchState(this.withResolvedSlotContext(record, table), normalizedUserId));
    const directIds = new Set(directRecords.map(record => record.id));
    const membershipRecords = preferredRecords
      .filter(record => record.creatorUserId !== normalizedUserId)
      .filter(record => this.isRootActivityRecord(record))
      .filter(record => !this.isTrashStatus(record))
      .filter(record => !directIds.has(record.id))
      .filter(record => this.hasTrackedUserParticipation(record, normalizedUserId))
      .map(record => this.buildMembershipProjectionRecord(
        normalizedUserId,
        this.withCurrentUserWatchState(this.withResolvedSlotContext(record, table), normalizedUserId)
      ));
    const includedIds = new Set([...directIds, ...membershipRecords.map(record => record.id)]);
    const watchlistRecords = preferredRecords
      .filter(record => this.isRootActivityRecord(record))
      .filter(record => !this.isTrashStatus(record))
      .filter(record => !includedIds.has(record.id))
      .filter(record => this.isWatchedByUser(record, normalizedUserId))
      .filter(record => this.shouldIncludeExploreRecord(record, normalizedUserId))
      .map(record => this.buildMembershipProjectionRecord(
        normalizedUserId,
        this.withCurrentUserWatchState(this.withResolvedSlotContext(record, table), normalizedUserId)
      ));
    return [...directRecords, ...membershipRecords, ...watchlistRecords];
  }

  private queryTrashRecordsByUser(userId: string): ActivityEventRecord[] {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId || this.isSetupRequiredDemoProfile(normalizedUserId)) {
      return [];
    }
    const table = this.memoryDb.read()[EVENTS_TABLE_NAME];
    const trashedDirectRecords = this.queryUserRecords(normalizedUserId)
      .filter(record => this.isTrashStatus(record));
    const trashIds = new Set(trashedDirectRecords.map(record => record.id));
    const deletedMembershipRecords = this.computePreferredEventRecords(table)
      .filter(record => record.creatorUserId !== normalizedUserId)
      .filter(record => !this.isGeneratedSlotRecord(record))
      .filter(record => !this.isTrashStatus(record))
      .filter(record => !trashIds.has(record.id))
      .filter(record => this.hasDeletedEventMembership(record, normalizedUserId))
      .map(record => this.buildMembershipProjectionRecord(normalizedUserId, this.withResolvedSlotContext(record, table)));
    return [...trashedDirectRecords, ...deletedMembershipRecords];
  }

  private queryUserRecordsByUsers(
    userIds: readonly string[],
    table: ActivityEventRecordCollection
  ): Map<string, ActivityEventRecord[]> {
    const normalizedUserIds = [...new Set(
      userIds
        .map(userId => userId.trim())
        .filter(userId => userId.length > 0)
        .filter(userId => !this.isSetupRequiredDemoProfile(userId))
    )];
    const recordsByUserId = new Map<string, ActivityEventRecord[]>(
      normalizedUserIds.map(userId => [userId, []])
    );
    if (normalizedUserIds.length === 0) {
      return recordsByUserId;
    }

    const userIdSet = new Set(normalizedUserIds);
    const preferredRecords = this.computePreferredEventRecords(table);
    const preferredRecordByEventId = new Map(preferredRecords.map(record => [record.id, record]));
    const directIdsByUserId = new Map<string, Set<string>>();

    for (const id of table.ids) {
      const record = this.normalizePersistedEventRecord(table.byId[id]);
      const recordUserId = record?.userId?.trim() ?? '';
      if (!record || !this.isRootActivityRecord(record) || !userIdSet.has(recordUserId)) {
        continue;
      }
      if (!this.shouldIncludeUserDirectRecord(record, recordUserId, preferredRecordByEventId.get(record.id))) {
        continue;
      }
      recordsByUserId.get(recordUserId)?.push(
        this.withCurrentUserWatchState(this.withResolvedSlotContext(record, table), recordUserId)
      );
      const directIds = directIdsByUserId.get(recordUserId) ?? new Set<string>();
      directIds.add(record.id);
      directIdsByUserId.set(recordUserId, directIds);
    }

    for (const userId of normalizedUserIds) {
      const directIds = directIdsByUserId.get(userId) ?? new Set<string>();
      const membershipRecords = preferredRecords
        .filter(record => record.creatorUserId !== userId)
        .filter(record => this.isRootActivityRecord(record))
        .filter(record => !this.isTrashStatus(record))
        .filter(record => !directIds.has(record.id))
        .filter(record => this.hasTrackedUserParticipation(record, userId))
        .map(record => this.buildMembershipProjectionRecord(
          userId,
          this.withCurrentUserWatchState(this.withResolvedSlotContext(record, table), userId)
        ));
      const includedIds = new Set([...directIds, ...membershipRecords.map(record => record.id)]);
      const watchlistRecords = preferredRecords
        .filter(record => this.isRootActivityRecord(record))
        .filter(record => !this.isTrashStatus(record))
        .filter(record => !includedIds.has(record.id))
        .filter(record => this.isWatchedByUser(record, userId))
        .map(record => this.buildMembershipProjectionRecord(
          userId,
          this.withCurrentUserWatchState(this.withResolvedSlotContext(record, table), userId)
        ));
      recordsByUserId.get(userId)?.push(...membershipRecords, ...watchlistRecords);
    }

    return recordsByUserId;
  }

  private buildMembershipProjectionRecord(userId: string, record: ActivityEventRecord): ActivityEventRecord {
    const normalizedUserId = userId.trim();
    const pending = this.eventPendingRequestMemberUserIds(record).includes(normalizedUserId);
    return {
      ...record,
      userId,
      type: 'events',
      pendingReason: pending ? this.pendingReasonForUser(record, normalizedUserId) : null
    };
  }

  private pendingReasonForUser(
    record: ActivityEventRecord,
    userId: string
  ): AppConstants.ActivityPendingReason {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return null;
    }
    const table = this.normalizeActivityMembersCollection(this.memoryDb.read()[ACTIVITY_MEMBERS_TABLE_NAME]);
    const ownerKey = `event:${record.id.trim()}`;
    const member = (table.idsByOwnerKey[ownerKey] ?? [])
      .map(id => table.byId[id])
      .find(entry => entry?.userId === normalizedUserId && entry.status === 'pending');
    if (member?.requestKind === 'payment'
      || (member?.requestKind === 'join' && record.pricing?.enabled)) {
      return 'payment';
    }
    if (member?.requestKind === 'waitlist') {
      return 'waitlist';
    }
    if (member?.requestKind === 'approval') {
      return 'approval';
    }
    return record.pendingReason ?? 'approval';
  }

  private shouldIncludeUserDirectRecord(
    record: ActivityEventRecord,
    userId: string,
    preferredRecord: ActivityEventRecord | undefined
  ): boolean {
    if (this.isTrashStatus(record)) {
      return true;
    }
    if (this.isInvitationRecordForUser(record, userId)) {
      return true;
    }
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return false;
    }
    if (this.isEventAdminRecord(record, normalizedUserId)) {
      return true;
    }
    return this.hasTrackedUserParticipation(preferredRecord ?? record, normalizedUserId);
  }

  private hasTrackedUserParticipation(
    record: ActivityEventRecord,
    userId: string
  ): boolean {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId || this.isSetupRequiredDemoProfile(normalizedUserId)) {
      return false;
    }
    if (this.hasDeletedEventMembership(record, normalizedUserId)) {
      return false;
    }
    return this.eventAcceptedMemberUserIds(record).includes(normalizedUserId)
      || this.eventPendingRequestMemberUserIds(record).includes(normalizedUserId)
      || this.eventInvitedMemberUserIds(record).includes(normalizedUserId);
  }

  private hasDeletedEventMembership(
    record: ActivityEventRecord,
    userId: string
  ): boolean {
    const normalizedUserId = userId.trim();
    return !!normalizedUserId
      && this.eventMemberUserIdsByStatus(record.id, 'deleted').includes(normalizedUserId);
  }

  private isSetupRequiredDemoProfile(userId: string): boolean {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return false;
    }
    const user = this.memoryDb.read()[USERS_TABLE_NAME].byId[normalizedUserId] ?? null;
    return user ? UserProfileState.isEmptyOnboardingProfile(user) : false;
  }

  private computePreferredEventRecords(table: ActivityEventRecordCollection): ActivityEventRecord[] {
    const preferredRecordByEventId = new Map<string, ActivityEventRecord>();

    for (const id of table.ids) {
      const record = this.normalizePersistedEventRecord(table.byId[id]);
      if (!record) {
        continue;
      }
      const current = preferredRecordByEventId.get(record.id);
      if (!current || this.shouldPreferRecord(record, current)) {
        preferredRecordByEventId.set(record.id, record);
      }
    }

    return [...preferredRecordByEventId.values()];
  }

  private shouldPreferRecord(next: ActivityEventRecord, current: ActivityEventRecord): boolean {
    const nextActive = this.normalizeEventStatus(next.status) === 'A';
    const currentActive = this.normalizeEventStatus(current.status) === 'A';
    if (nextActive !== currentActive) {
      return nextActive;
    }
    return next.acceptedMembers >= current.acceptedMembers;
  }

  private queryUserLocationCoordinates(userId: string): LocationCoordinates | null {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return null;
    }
    const user = this.memoryDb.read()[USERS_TABLE_NAME].byId[normalizedUserId];
    return this.normalizeLocationCoordinates(user?.locationCoordinates);
  }

  private queryUserAffinity(userId: string): number {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return 0;
    }
    const user = this.memoryDb.read()[USERS_TABLE_NAME].byId[normalizedUserId];
    return Math.max(0, Math.trunc(Number(user?.affinity) || 0));
  }

  private withResolvedDistance(
    record: ActivityEventRecord,
    viewerCoordinates: LocationCoordinates | null
  ): ActivityEventRecord {
    const eventCoordinates = this.normalizeLocationCoordinates(record.locationCoordinates);
    if (!viewerCoordinates || !eventCoordinates) {
      return record;
    }
    const distanceMeters = this.haversineDistanceMeters(viewerCoordinates, eventCoordinates);
    return {
      ...record,
      distanceKm: Math.round((distanceMeters / 1000) * 10) / 10
    };
  }

  private compareActivitiesRecords(
    left: ActivityEventRecord,
    right: ActivityEventRecord,
    options: ActivityEventActivitiesPageOptions
  ): number {
    if (options.view === 'distance' || options.sort === 'distance') {
      if (options.secondaryFilter === 'relevant') {
        return this.distanceOrderValue(left) - this.distanceOrderValue(right)
          || this.boostOrderValue(right) - this.boostOrderValue(left)
          || this.timestampOrderValue(right) - this.timestampOrderValue(left)
          || this.compareRecordIdentity(left, right);
      }
      return this.distanceOrderValue(left) - this.distanceOrderValue(right)
        || this.timestampOrderValue(right) - this.timestampOrderValue(left)
        || this.compareRecordIdentity(left, right);
    }

    if (options.secondaryFilter === 'relevant') {
      return this.dayOrderValue(left) - this.dayOrderValue(right)
        || this.boostOrderValue(right) - this.boostOrderValue(left)
        || this.timestampOrderValue(right) - this.timestampOrderValue(left)
        || this.compareRecordIdentity(left, right);
    }

    if (options.secondaryFilter === 'past') {
      return this.dayOrderValue(right) - this.dayOrderValue(left)
        || this.timestampOrderValue(right) - this.timestampOrderValue(left)
        || this.compareRecordIdentity(left, right);
    }

    return this.dayOrderValue(left) - this.dayOrderValue(right)
      || this.timestampOrderValue(left) - this.timestampOrderValue(right)
      || this.compareRecordIdentity(left, right);
  }

  private compareRecordToCursor(
    record: ActivityEventRecord,
    cursor: ActivityEventActivitiesCursor,
    options: ActivityEventActivitiesPageOptions
  ): number {
    const cursorRecord: ActivityEventRecord = {
      ...record,
      id: cursor.id,
      distanceKm: cursor.distanceMeters / 1000,
      boost: cursor.boost,
      startAtIso: new Date(cursor.startAtMs).toISOString()
    };
    return this.compareActivitiesRecords(record, cursorRecord, options);
  }

  private buildActivitiesCursor(record: ActivityEventRecord): ActivityEventActivitiesCursor {
    return {
      id: record.id,
      distanceMeters: this.distanceOrderValue(record),
      boost: this.boostOrderValue(record),
      startAtMs: this.timestampOrderValue(record)
    };
  }

  private serializeActivitiesCursor(cursor: ActivityEventActivitiesCursor): string {
    return JSON.stringify(cursor);
  }

  private parseActivitiesCursor(value: string | null | undefined): ActivityEventActivitiesCursor | null {
    const normalized = value?.trim() ?? '';
    if (!normalized) {
      return null;
    }
    try {
      const parsed = JSON.parse(normalized) as Partial<ActivityEventActivitiesCursor>;
      if (
        typeof parsed.id !== 'string'
        || !Number.isFinite(parsed.distanceMeters)
        || !Number.isFinite(parsed.boost)
        || !Number.isFinite(parsed.startAtMs)
      ) {
        return null;
      }
      return {
        id: parsed.id,
        distanceMeters: Math.max(0, Math.trunc(Number(parsed.distanceMeters))),
        boost: Math.max(0, Number(parsed.boost)),
        startAtMs: Math.trunc(Number(parsed.startAtMs))
      };
    } catch {
      return null;
    }
  }

  private distanceOrderValue(record: ActivityEventRecord): number {
    return Math.max(0, Math.round((Number(record.distanceKm) || 0) * 1000));
  }

  private boostOrderValue(record: ActivityEventRecord): number {
    return Math.max(0, Number(record.boost) || 0);
  }

  private resolveActivitiesEndTimestamp(record: ActivityEventRecord): number {
    const endAtMs = UiDateUtils.toSortableDate(record.endAtIso);
    if (Number.isFinite(endAtMs) && endAtMs > 0) {
      return endAtMs;
    }
    return this.timestampOrderValue(record);
  }

  private isPastActivitiesRecord(record: ActivityEventRecord): boolean {
    return this.resolveActivitiesEndTimestamp(record) <= Date.now();
  }

  private matchesActivitiesSecondaryFilter(
    record: ActivityEventRecord,
    secondaryFilter: ContractTypes.ActivitiesSecondaryFilter
  ): boolean {
    if (secondaryFilter === 'past') {
      return this.isPastActivitiesRecord(record);
    }
    if (secondaryFilter === 'recent' || secondaryFilter === 'relevant') {
      return !this.isPastActivitiesRecord(record);
    }
    return true;
  }

  private timestampOrderValue(record: ActivityEventRecord): number {
    return UiDateUtils.toSortableDate(record.startAtIso);
  }

  private dayOrderValue(record: ActivityEventRecord): number {
    const timestamp = this.timestampOrderValue(record);
    if (!Number.isFinite(timestamp)) {
      return 0;
    }
    return UiDateUtils.dateOnly(new Date(timestamp)).getTime();
  }

  private compareRecordIdentity(left: ActivityEventRecord, right: ActivityEventRecord): number {
    return left.id.localeCompare(right.id);
  }

  private compareExploreRecords(
    left: ActivityEventRecord,
    right: ActivityEventRecord,
    query: ActivityEventExploreQuery,
    viewerAffinity: number
  ): number {
    return this.compareExploreSortTuple(
      this.buildEventExploreSortTuple(left, query, viewerAffinity),
      this.buildEventExploreSortTuple(right, query, viewerAffinity)
    ) || this.compareRecordIdentity(left, right);
  }

  private compareEventExploreRecordToCursor(
    record: ActivityEventRecord,
    cursor: ActivityEventExploreCursor,
    query: ActivityEventExploreQuery,
    viewerAffinity: number
  ): number {
    return this.compareExploreSortTuple(
      this.buildEventExploreSortTuple(record, query, viewerAffinity),
      cursor.tuple
    ) || record.id.localeCompare(cursor.id);
  }

  private buildEventExploreCursor(
    record: ActivityEventRecord,
    query: ActivityEventExploreQuery,
    viewerAffinity: number
  ): ActivityEventExploreCursor {
    return {
      id: record.id,
      tuple: this.buildEventExploreSortTuple(record, query, viewerAffinity)
    };
  }

  private serializeEventExploreCursor(cursor: ActivityEventExploreCursor): string {
    return JSON.stringify({
      id: cursor.id,
      tuple: [...cursor.tuple]
    });
  }

  private parseEventExploreCursor(value: string | null | undefined): ActivityEventExploreCursor | null {
    const normalized = value?.trim() ?? '';
    if (!normalized) {
      return null;
    }
    try {
      const parsed = JSON.parse(normalized) as { id?: unknown; tuple?: unknown };
      if (typeof parsed.id !== 'string' || !Array.isArray(parsed.tuple) || parsed.tuple.length !== 4) {
        return null;
      }
      const tuple = parsed.tuple.map(item => Number(item));
      if (tuple.some(item => !Number.isFinite(item))) {
        return null;
      }
      return {
        id: parsed.id,
        tuple: [
          tuple[0] ?? 0,
          tuple[1] ?? 0,
          tuple[2] ?? 0,
          tuple[3] ?? 0
        ]
      };
    } catch {
      return null;
    }
  }

  private buildEventExploreSortTuple(
    record: ActivityEventRecord,
    query: ActivityEventExploreQuery,
    viewerAffinity: number
  ): ActivityEventExploreSortTuple {
    const startAtMs = this.timestampOrderValue(record);
    const endAtMs = this.resolveActivitiesEndTimestamp(record);
    const dayKey = this.dayOrderValue(record);
    const distanceMeters = this.distanceOrderValue(record);
    const ratingValue = -Math.round(clampNumber(Number(record.rating) || 0, 0, 10) * 100);
    const affinityDistance = Math.abs(this.affinityOrderValue(record) - viewerAffinity);
    const boostAffinityRank = this.boostAffinityRank(record, affinityDistance);
    const isPast = endAtMs < Date.now() ? 1 : 0;
    const pastPriority = isPast === 1 ? 0 : 1;

    if (query.view === 'distance') {
      if (query.order === 'past-events') {
        return [distanceMeters, pastPriority, -startAtMs, affinityDistance];
      }
      if (query.order === 'nearby') {
        return [distanceMeters, isPast, startAtMs, affinityDistance];
      }
      if (query.order === 'top-rated') {
        return [distanceMeters, isPast, ratingValue, startAtMs];
      }
      if (query.order === 'most-relevant') {
        return [distanceMeters, isPast, boostAffinityRank, startAtMs];
      }
      return [distanceMeters, isPast, startAtMs, affinityDistance];
    }

    if (query.order === 'past-events') {
      return [pastPriority, -dayKey, -startAtMs, distanceMeters];
    }
    if (query.order === 'nearby') {
      return [isPast, dayKey, distanceMeters, startAtMs];
    }
    if (query.order === 'top-rated') {
      return [isPast, dayKey, ratingValue, startAtMs];
    }
    if (query.order === 'most-relevant') {
      return [isPast, dayKey, boostAffinityRank, startAtMs];
    }
    return [isPast, dayKey, startAtMs, distanceMeters];
  }

  private boostAffinityRank(record: ActivityEventRecord, affinityDistance: number): number {
    const score = this.boostOrderValue(record)
      - (Math.max(0, affinityDistance) / LocalEventsRepository.AFFINITY_DISTANCE_BOOST_SCALE);
    return -Math.round(score * 1_000_000);
  }

  private compareExploreSortTuple(
    left: ActivityEventExploreSortTuple,
    right: ActivityEventExploreSortTuple
  ): number {
    for (let index = 0; index < left.length; index += 1) {
      const delta = left[index] - right[index];
      if (delta !== 0) {
        return delta;
      }
    }
    return 0;
  }

  private affinityOrderValue(record: ActivityEventRecord): number {
    return Math.max(0, Math.trunc(Number(record.affinity) || 0));
  }

  private exploreHasFriendGoing(record: ActivityEventRecord, activeUserId: string): boolean {
    return [
      record.creatorUserId,
      ...this.eventAcceptedMemberUserIds(record)
    ].some(userId =>
      userId !== activeUserId && UserProfileState.isFriendOfActiveUser(userId, activeUserId)
    );
  }

  private exploreHasOpenSpots(record: ActivityEventRecord): boolean {
    return !this.isFullRecord(record);
  }

  private isFullRecord(record: ActivityEventRecord): boolean {
    if (record.full === true) {
      return true;
    }
    if (this.isSlotParentRecord(record)) {
      return this.slotParentFull(record.upcomingSlots ?? []);
    }
    return this.directRecordFull(record.acceptedMembers, record.capacityTotal);
  }

  private slotParentFull(slots: readonly ContractTypes.EventSlotOccurrenceDTO[]): boolean {
    return slots.length === 0 || slots.every(slot => this.slotOccurrenceFull(slot));
  }

  private slotOccurrenceFull(slot: ContractTypes.EventSlotOccurrenceDTO): boolean {
    const capacityTotal = Math.max(0, Math.trunc(Number(slot.capacityTotal) || 0));
    return capacityTotal > 0 && Math.max(0, Math.trunc(Number(slot.acceptedMembers) || 0)) >= capacityTotal;
  }

  private directRecordFull(acceptedMembers: unknown, capacityTotal: unknown): boolean {
    const normalizedCapacityTotal = Math.max(0, Math.trunc(Number(capacityTotal) || 0));
    return normalizedCapacityTotal > 0
      && Math.max(0, Math.trunc(Number(acceptedMembers) || 0)) >= normalizedCapacityTotal;
  }

  private normalizeExploreTopic(value: string | null | undefined): string {
    return ActivityUtils.normalizeText(`${value ?? ''}`.replace(/^#+\s*/, '').trim());
  }

  private haversineDistanceMeters(
    from: LocationCoordinates,
    to: LocationCoordinates
  ): number {
    const earthRadiusMeters = 6_371_000;
    const latitudeDelta = this.toRadians(to.latitude - from.latitude);
    const longitudeDelta = this.toRadians(to.longitude - from.longitude);
    const fromLatitude = this.toRadians(from.latitude);
    const toLatitude = this.toRadians(to.latitude);
    const sinLatitude = Math.sin(latitudeDelta / 2);
    const sinLongitude = Math.sin(longitudeDelta / 2);
    const a = (sinLatitude * sinLatitude)
      + (Math.cos(fromLatitude) * Math.cos(toLatitude) * sinLongitude * sinLongitude);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return Math.round(earthRadiusMeters * c);
  }

  private toRadians(value: number): number {
    return value * (Math.PI / 180);
  }

  private organizerHidden(viewerId: string, organizerId: string): boolean {
    const users = this.memoryDb.read()[USERS_TABLE_NAME].byId;
    return !!users[viewerId] && !!users[organizerId] && personalBlockBetween(users[viewerId], users[organizerId]);
  }

  private shouldIncludeExploreRecord(record: ActivityEventRecord, activeUserId: string, includeTracked = false): boolean {
    const users = this.memoryDb.read()[USERS_TABLE_NAME].byId;
    if (users[record.creatorUserId]?.workspaceGroupId !== users[activeUserId]?.workspaceGroupId
      || this.organizerHidden(activeUserId, record.creatorUserId)) return false;
    if (this.isTrashStatus(record) || (!includeTracked && this.isInvitationRecordForUser(record, activeUserId))) {
      return false;
    }
    if (!this.isPublishedStatus(record.status)) {
      return false;
    }
    if (record.creatorUserId === activeUserId) {
      return false;
    }
    if (record.visibility === 'Invitation only') {
      return false;
    }
    if (record.visibility === 'Friends only' && !UserProfileState.isFriendOfActiveUser(record.creatorUserId, activeUserId)) {
      return false;
    }
    return true;
  }

  private withCurrentUserMembershipStatus(
    record: ActivityEventRecord,
    viewerUserId: string
  ): ActivityEventRecord {
    const normalizedUserId = viewerUserId.trim();
    if (!normalizedUserId) {
      return { ...record, currentUserMembershipStatus: 'none' };
    }
    const table = this.normalizeActivityMembersCollection(this.memoryDb.read()[ACTIVITY_MEMBERS_TABLE_NAME]);
    const ownerKey = `event:${record.id.trim()}`;
    const member = (table.idsByOwnerKey[ownerKey] ?? [])
      .map(id => table.byId[id])
      .find(entry => entry?.userId === normalizedUserId);
    const currentUserMembershipStatus = member?.status === 'accepted'
      ? 'accepted'
      : member?.status === 'pending'
        ? (this.isInvitationMember(member) ? 'invited' : 'pending')
        : 'none';
    return {
      ...record,
      currentUserMembershipStatus
    };
  }

  private withCurrentUserWatchState(
    record: ActivityEventRecord,
    viewerUserId: string
  ): ActivityEventRecord {
    return {
      ...record,
      watched: this.isWatchedByUser(record, viewerUserId),
      canCancelForFullRefund: Object.values(
        this.memoryDb.read()[USERS_TABLE_NAME].byId[viewerUserId.trim()]?.affiliatePayments ?? {}
      ).some(payment => payment.sourceId === record.id
        && payment.eventRefundEligible === true && payment.refunded < payment.gross)
    };
  }

  private isWatchedByUser(record: ActivityEventRecord, viewerUserId: string): boolean {
    const normalizedUserId = viewerUserId.trim();
    return !!normalizedUserId && this.normalizeUserIds(record.watchingUserIds).includes(normalizedUserId);
  }

  private shouldPreferExploreRecord(next: ActivityEventRecord, current: ActivityEventRecord): boolean {
    const nextPublished = this.isPublishedStatus(next.status);
    const currentPublished = this.isPublishedStatus(current.status);
    if (nextPublished !== currentPublished) {
      return nextPublished;
    }
    return next.activity >= current.activity;
  }

  private upsertRecord(
    byId: Record<string, ActivityEventRecord>,
    ids: string[],
    record: ActivityEventRecord
  ): void {
    const recordKey = `${record.userId}:${record.type}:${record.id}`;
    byId[recordKey] = record;
    if (!ids.includes(recordKey)) {
      ids.push(recordKey);
    }
  }

  private removeResolvedInvitationRecords(
    byId: Record<string, ActivityEventRecord>,
    ids: string[],
    record: ActivityEventRecord
  ): void {
    if (record.type === 'invitations') {
      return;
    }
    const invitedUserIds = new Set(this.eventInvitedMemberUserIds(record));
    const resolvedUserIds = new Set([
      ...this.eventAcceptedMemberUserIds(record),
      ...this.eventPendingRequestMemberUserIds(record)
    ].filter(userId => !invitedUserIds.has(userId)));
    if (resolvedUserIds.size === 0) {
      return;
    }
    const staleRecordKeys = ids.filter(recordKey => {
      const current = byId[recordKey];
      return !!current
        && current.id === record.id
        && current.type === 'invitations'
        && !this.isTrashStatus(current)
        && resolvedUserIds.has(current.userId);
    });
    for (const recordKey of staleRecordKeys) {
      delete byId[recordKey];
      const index = ids.indexOf(recordKey);
      if (index >= 0) {
        ids.splice(index, 1);
      }
    }
  }

  private normalizeCount(value: unknown): number | null {
    if (!Number.isFinite(Number(value))) {
      return null;
    }
    return Math.max(0, Math.trunc(Number(value)));
  }

  private normalizePersistedEventRecord(record: ActivityEventRecord | null | undefined): ActivityEventRecord | null {
    if (!record) {
      return null;
    }
    const normalized = {
      ...record,
      acceptedMembers: this.normalizeCount(record.acceptedMembers) ?? 0,
      pendingMembers: this.normalizeCount(record.pendingMembers) ?? 0,
      acceptedMemberUserIds: this.normalizeUserIds(record.acceptedMemberUserIds),
      pendingMemberUserIds: this.normalizeUserIds(record.pendingMemberUserIds),
      invitedMemberUserIds: this.normalizeUserIds(record.invitedMemberUserIds),
      pendingRequestMemberUserIds: this.normalizeUserIds(record.pendingRequestMemberUserIds),
      watchingUserIds: this.normalizeUserIds(record.watchingUserIds),
      policiesEnabled: record.policiesEnabled === true,
      approvalRequired: record.approvalRequired === true,
      paymentDeadlineHours: record.paymentDeadlineHours ?? 4,
      paymentDeadlineEnabled: record.paymentDeadlineEnabled ?? true,
      policies: ActivityEventDetailDTO.normalizePolicies(record.policies ?? []),
      slotTemplates: ActivityEventDetailDTO.normalizeSlotTemplates(record.slotTemplates ?? []),
      upcomingSlots: (record.upcomingSlots ?? []).map(item => ({ ...item })),
      topics: this.normalizeTopics(record.topics ?? []),
      subEventsEnabled: record.subEventsEnabled !== false,
      subEventDefinitions: ActivityEventDetailDTO.normalizeSubEventDefinitions(record.subEventDefinitions ?? []),
      subEvents: this.cloneSubEvents(record.subEvents)
    };
    return {
      ...normalized,
      full: this.isFullRecord(normalized)
    };
  }

  private normalizeActivityMembersCollection(
    table: ActivityMembersRecordCollection | null | undefined
  ): ActivityMembersRecordCollection {
    if (table && typeof table === 'object' && table.byId && Array.isArray(table.ids) && table.idsByOwnerKey) {
      return {
        byId: { ...table.byId },
        ids: [...table.ids],
        idsByOwnerKey: Object.fromEntries(
          Object.entries(table.idsByOwnerKey)
            .map(([ownerKey, ids]) => [ownerKey, Array.isArray(ids) ? [...ids] : []])
        )
      };
    }
    return {
      byId: {},
      ids: [],
      idsByOwnerKey: {}
    };
  }

  private upsertEventActivityMember(
    table: ActivityMembersRecordCollection,
    event: ActivityEventRecord,
    userId: string,
    status: AppConstants.ActivityMemberStatus,
    waitingList: boolean,
    approvalRequested: boolean,
    profile: {
      id?: string;
      name?: string;
      initials?: string;
      gender?: 'woman' | 'man';
      city?: string;
      statusText?: string;
      images?: readonly string[];
    } | null
  ): void {
    const normalizedEventId = event.id.trim();
    const normalizedUserId = userId.trim();
    if (!normalizedEventId || !normalizedUserId) {
      return;
    }
    const ownerKey = `event:${normalizedEventId}`;
    const ownerBucket = [...(table.idsByOwnerKey[ownerKey] ?? [])];
    const existingId = ownerBucket.find(id => table.byId[id]?.userId === normalizedUserId);
    const id = existingId ?? `${ownerKey}:${normalizedUserId}`;
    const existing = existingId ? table.byId[existingId] : null;
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const name = profile?.name?.trim() || 'Unknown User';
    const initials = profile?.initials?.trim() || ActivityUtils.initialsFromText(name);
    const nextStatus = status === 'pending' && existing?.status === 'accepted'
      ? 'accepted'
      : status;
    const pending = nextStatus === 'pending';
    const vipInvitation = existing?.eventVipInvitation === true
      && (existing.status === 'pending' || existing.status === 'accepted');
    const vipAudit = [...(existing?.eventVipPriceAudit ?? [])];
    if (vipInvitation && !existing.eventVipAcceptedAtIso) {
      vipAudit.push({ invitationId: `${normalizedEventId}:${normalizedUserId}:${existing.eventVipOfferedAtIso}`,
        action: 'accepted', actorUserId: normalizedUserId, atIso: nowIso,
        pricing: structuredClone(event.pricing ?? null) });
    }
    const record: ActivityMemberRecord = {
      id,
      userId: normalizedUserId,
      name,
      initials,
      gender: profile?.gender === 'woman' ? 'woman' : 'man',
      city: profile?.city?.trim() || '',
      statusText: pending
        ? (waitingList ? 'Wait-list request pending.' : approvalRequested ? 'Waiting for admin approval.' : 'Join request pending.')
        : 'Going.',
      role: normalizedUserId === event.creatorUserId ? 'Admin' : 'Member',
      status: nextStatus,
      pendingSource: pending ? 'member' : null,
      requestKind: pending ? (waitingList ? 'waitlist' : approvalRequested ? 'approval' : 'join') : null,
      invitedByActiveUser: false,
      invitedByUserId: existing?.status === 'pending' || existing?.status === 'accepted' ? existing.invitedByUserId : null,
      eventVipInvitation: existing?.eventVipInvitation === true
        && (existing.status === 'pending' || existing.status === 'accepted'),
      eventVipAcceptedAtIso: existing?.eventVipInvitation === true
        && (existing.status === 'pending' || existing.status === 'accepted')
          ? existing.eventVipAcceptedAtIso || nowIso : null,
      eventVipOfferedAtIso: existing?.eventVipOfferedAtIso ?? null,
      eventVipOfferedPricing: existing?.eventVipOfferedPricing ?? null,
      eventVipPriceAudit: vipAudit,
      metAtIso: existing?.metAtIso?.trim() || nowIso,
      actionAtIso: nowIso,
      metWhere: existing?.metWhere?.trim() || event.title,
      avatarUrl: profile?.images ? ActivityUtils.firstImageUrl(profile.images) : '',
      profile: profile ? { ...profile, id: normalizedUserId } as ActivityContracts.ActivityMemberDTO['profile'] : null,
      ownerType: 'event',
      ownerId: normalizedEventId,
      ownerKey,
      createdMs: Number.isFinite(Number(existing?.createdMs)) ? Number(existing?.createdMs) : nowMs,
      updatedMs: nowMs,
      createdAtIso: existing?.createdAtIso?.trim() || nowIso,
      updatedAtIso: nowIso
    };
    table.byId[id] = record;
    if (!table.ids.includes(id)) {
      table.ids.push(id);
    }
    if (!ownerBucket.includes(id)) {
      ownerBucket.push(id);
    }
    table.idsByOwnerKey[ownerKey] = ownerBucket;
  }

  private deleteEventActivityMember(
    table: ActivityMembersRecordCollection,
    eventId: string,
    userId: string,
    suppress = false
  ): void {
    const normalizedEventId = eventId.trim();
    const normalizedUserId = userId.trim();
    if (!normalizedEventId || !normalizedUserId) {
      return;
    }
    const ownerKey = `event:${normalizedEventId}`;
    const ownerBucket = [...(table.idsByOwnerKey[ownerKey] ?? [])];
    const memberId = ownerBucket.find(id => table.byId[id]?.userId === normalizedUserId);
    if (!memberId) {
      return;
    }
    table.byId[memberId] = {
      ...table.byId[memberId],
      ...(suppress ? { suppressionRootOwnerId: normalizedEventId } : {}),
      status: 'deleted',
      pendingSource: null,
      requestKind: null,
      updatedAtIso: new Date().toISOString()
    };
  }

  private membershipRemovalEventIds(
    table: ActivityEventRecordCollection,
    membersTable: ActivityMembersRecordCollection,
    userId: string,
    sourceId: string,
    slotSourceId: string | null
  ): string[] {
    const normalizedUserId = userId.trim();
    const explicitIds = new Set(
      [sourceId, slotSourceId ?? '']
        .map(id => id.trim())
        .filter(Boolean)
    );
    const records = table.ids
      .map(id => table.byId[id])
      .filter((record): record is ActivityEventRecord => Boolean(record));
    const parentIds = new Set<string>();
    for (const id of explicitIds) {
      const record = records.find(item => item.id === id);
      const parentId = record && this.isGeneratedSlotRecord(record)
        ? `${record.parentEventId ?? ''}`.trim()
        : id;
      if (parentId) {
        parentIds.add(parentId);
      }
    }
    const idsToLeave = new Set<string>(explicitIds);
    for (const parentId of parentIds) {
      idsToLeave.add(parentId);
      const generatedSlotPrefix = `${parentId}:slot:`;
      for (const member of Object.values(membersTable.byId)) {
        const ownerId = `${member?.ownerId ?? ''}`.trim();
        if (
          member?.ownerType === 'event'
          && member.userId === normalizedUserId
          && member.status !== 'deleted'
          && ownerId.startsWith(generatedSlotPrefix)
        ) {
          idsToLeave.add(ownerId);
        }
      }
      for (const record of records) {
        if (
          this.isGeneratedSlotRecord(record)
          && `${record.parentEventId ?? ''}`.trim() === parentId
          && this.hasEventActivityMemberFromTable(membersTable, record.id, normalizedUserId)
        ) {
          idsToLeave.add(record.id);
        }
      }
    }
    return [...idsToLeave];
  }

  private hasEventActivityMemberFromTable(
    table: ActivityMembersRecordCollection,
    eventId: string,
    userId: string
  ): boolean {
    const normalizedEventId = eventId.trim();
    const normalizedUserId = userId.trim();
    if (!normalizedEventId || !normalizedUserId) {
      return false;
    }
    const ownerKey = `event:${normalizedEventId}`;
    return (table.idsByOwnerKey[ownerKey] ?? [])
      .some(id => table.byId[id]?.userId === normalizedUserId);
  }

  private eventMemberUserIdsByStatus(
    eventId: string,
    status: AppConstants.ActivityMemberStatus
  ): string[] {
    return this.eventMemberUserIdsByStatusFromTable(
      this.normalizeActivityMembersCollection(this.memoryDb.read()[ACTIVITY_MEMBERS_TABLE_NAME]),
      eventId,
      status
    );
  }

  private eventMemberParticipatesFromTable(
    table: ActivityMembersRecordCollection,
    eventId: string,
    userId: string
  ): boolean {
    const ownerKey = `event:${eventId.trim()}`;
    const normalizedUserId = userId.trim();
    return (table.idsByOwnerKey[ownerKey] ?? [])
      .map(id => table.byId[id])
      .some(member => member?.userId === normalizedUserId
        && member.status === 'accepted'
        && member.organizerOnly !== true);
  }

  private eventAcceptedMemberUserIds(record: ActivityEventRecord): string[] {
    const projected = this.normalizeUserIds(record.acceptedMemberUserIds);
    return projected.length > 0 ? projected : this.eventMemberUserIdsByStatus(record.id, 'accepted');
  }

  private eventInvitedMemberUserIds(record: ActivityEventRecord): string[] {
    const projected = this.normalizeUserIds(record.invitedMemberUserIds);
    if (projected.length > 0) {
      return projected;
    }
    const table = this.normalizeActivityMembersCollection(this.memoryDb.read()[ACTIVITY_MEMBERS_TABLE_NAME]);
    return this.eventMemberUserIdsByPredicate(table, record.id, member =>
      member.status === 'pending' && this.isInvitationMember(member)
    );
  }

  private eventPendingRequestMemberUserIds(record: ActivityEventRecord): string[] {
    const projected = this.normalizeUserIds(record.pendingRequestMemberUserIds);
    if (projected.length > 0) {
      return projected;
    }
    const table = this.normalizeActivityMembersCollection(this.memoryDb.read()[ACTIVITY_MEMBERS_TABLE_NAME]);
    return this.eventMemberUserIdsByPredicate(table, record.id, member =>
      member.status === 'pending' && !this.isInvitationMember(member)
    );
  }

  private isInvitationRecordForUser(record: ActivityEventRecord, userId: string): boolean {
    const normalizedUserId = userId.trim();
    return !!normalizedUserId && this.eventInvitedMemberUserIds(record).includes(normalizedUserId);
  }

  private isEventAdminRecord(record: ActivityEventRecord, userId: string): boolean {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return false;
    }
    return record.creatorUserId === normalizedUserId
      || (record.adminIds ?? []).includes(normalizedUserId);
  }

  private eventMemberUserIdsByStatusFromTable(
    table: ActivityMembersRecordCollection,
    eventId: string,
    status: AppConstants.ActivityMemberStatus
  ): string[] {
    const normalizedEventId = eventId.trim();
    if (!normalizedEventId) {
      return [];
    }
    const ownerKey = `event:${normalizedEventId}`;
    const userIds = (table?.idsByOwnerKey?.[ownerKey] ?? [])
      .map(id => table?.byId?.[id])
      .filter(record => record?.status === status)
      .map(record => `${record?.userId ?? ''}`.trim())
      .filter(Boolean);
    return this.normalizeUserIds(userIds);
  }

  private eventMemberUserIdsByPredicate(
    table: ActivityMembersRecordCollection,
    eventId: string,
    predicate: (member: ActivityMemberRecord) => boolean
  ): string[] {
    const normalizedEventId = eventId.trim();
    if (!normalizedEventId) {
      return [];
    }
    const ownerKey = `event:${normalizedEventId}`;
    const userIds = (table?.idsByOwnerKey?.[ownerKey] ?? [])
      .map(id => table?.byId?.[id])
      .filter((record): record is ActivityMemberRecord => Boolean(record))
      .filter(predicate)
      .map(record => `${record.userId ?? ''}`.trim())
      .filter(Boolean);
    return this.normalizeUserIds(userIds);
  }

  private isInvitationMember(member: ActivityMemberRecord): boolean {
    return member.pendingSource === 'admin'
      || member.requestKind === 'invite'
      || member.requestKind === 'waitlist-invite';
  }

  private normalizeUserIds(userIds: readonly string[] | null | undefined): string[] {
    if (!Array.isArray(userIds)) {
      return [];
    }
    return Array.from(new Set(userIds
      .map(userId => `${userId ?? ''}`.trim())
      .filter(userId => userId.length > 0)));
  }

  private normalizeTopics(topics: readonly string[]): string[] {
    return Array.from(new Set(topics
      .map(topic => `${topic ?? ''}`.trim().replace(/^#+/, ''))
      .filter(topic => topic.length > 0)
      .slice(0, 5)));
  }

  private cloneSubEvents(items: readonly ContractTypes.SubEventDTO[] | undefined): ContractTypes.SubEventDTO[] | undefined {
    if (!Array.isArray(items)) {
      return undefined;
    }
    return ActivityEventDetailDTO.normalizeSubEvents(items);
  }

  private runtimeSubEvents(record: ActivityEventRecord | null | undefined): ContractTypes.SubEventDTO[] {
    if (record?.mode === 'Mingle') {
      const config = record.mingleConfiguration;
      if (!config) return [];
      const session = this.memoryDb.read()[MINGLE_SESSIONS_TABLE_NAME].byId[record.id];
      return Array.from({ length: config.plannedRounds }, (_, index): ContractTypes.SubEventDTO => {
        const number = index + 1, round = session?.rounds.find(item => item.roundNumber === number);
        const plannedStart = Date.parse(record.startAtIso ?? '') + index * (config.roundDurationMinutes + config.breakDurationMinutes) * 60_000;
        const start = round?.startedAtIso ?? (Number.isFinite(plannedStart) ? new Date(plannedStart).toISOString() : '');
        return { id: `mingle-round-${number}`, name: `Round ${number}`, description: '',
          startAt: start, endAt: round?.completedAtIso ?? (start ? new Date(Date.parse(start) + config.roundDurationMinutes * 60_000).toISOString() : ''),
          location: record.location, optional: false, capacityMin: 2, capacityMax: record.capacityMax ?? 0,
          tournamentGroupCapacityMin: 2, tournamentGroupCapacityMax: config.groupSize,
          groupsCount: round?.tables.length ?? 0, membersAccepted: round?.tables.reduce((sum, table) => sum + table.memberUserIds.length, 0) ?? 0,
          membersPending: 0, carsPending: 0, accommodationPending: 0, suppliesPending: 0,
          stageStatus: round?.completedAtIso ? 'F' : round ? 'A' : 'RS',
          stageFinalizedAt: round?.completedAtIso ?? null,
          slotStartOffsetMinutes: index * (config.roundDurationMinutes + config.breakDurationMinutes),
          slotDurationMinutes: config.roundDurationMinutes };
      });
    }
    const persisted = this.cloneSubEvents(record?.subEvents) ?? [];
    if (persisted.length > 0 || !record) {
      return persisted;
    }
    const definitions = ActivityEventDetailDTO.normalizeSubEventDefinitions(record.subEventDefinitions ?? []);
    if (definitions.length === 0) {
      return [];
    }
    const slotStart = UiDateUtils.parseDate(`${record.startAtIso ?? ''}`.trim()) ?? new Date();
    const items = this.subEventDefinitionTimeline(definitions)
      .map(({ item, startOffsetMinutes, durationMinutes }, index): ContractTypes.SubEventDTO => {
        const stageId = `${item.id ?? `subevent-${index + 1}`}`.trim() || `subevent-${index + 1}`;
        const startAt = new Date(slotStart.getTime() + (startOffsetMinutes * 60 * 1000));
        const endAt = new Date(startAt.getTime() + (durationMinutes * 60 * 1000));
        const isTournamentStage = this.isGeneratedTournamentStageDefinition(item);
        return {
          id: stageId,
          name: `${item.name ?? `Sub Event ${index + 1}`}`.trim(),
          description: `${item.description ?? ''}`.trim(),
          startAt: startAt.toISOString(),
          endAt: endAt.toISOString(),
          location: `${item.location ?? ''}`.trim(),
          tournamentGroupCapacityMin: item.tournamentGroupCapacityMin,
          tournamentGroupCapacityMax: item.tournamentGroupCapacityMax,
          tournamentLeaderboardType: item.tournamentLeaderboardType,
          tournamentAdvancePerGroup: item.tournamentAdvancePerGroup,
          optional: item.optional,
          pricing: item.pricing,
          capacityMin: item.capacityMin,
          capacityMax: item.capacityMax,
          membersAccepted: 0,
          membersPending: 0,
          carsPending: 0,
          accommodationPending: 0,
          suppliesPending: 0,
          slotStartOffsetMinutes: startOffsetMinutes,
          slotDurationMinutes: durationMinutes,
          stageStatus: isTournamentStage ? 'RS' : undefined,
          stageStatusReason: isTournamentStage ? 'awaiting-tournament-start' : undefined
        };
      });
    return items.map(item => ({
      ...item,
      groupsCount: this.autoTournamentGroupCount(item, items, record)
    }));
  }

  private buildTournamentGroupsState(
    userId: string,
    eventId: string,
    record: ActivityEventRecord | null
  ): ContractTypes.EventTournamentGroupsStateDTO | null {
    const normalizedEventId = `${eventId ?? ''}`.trim();
    if (!normalizedEventId || !record) {
      return null;
    }
    const subEvents = this.runtimeSubEvents(record);
    const membersTable = this.normalizeActivityMembersCollection(
      this.memoryDb.read()[ACTIVITY_MEMBERS_TABLE_NAME]
    );
    const stages = subEvents
      .map((stage, index) => ({ stage, index }))
      .filter(entry => this.isGeneratedTournamentStage(entry.stage))
      .map(({ stage, index }) => this.tournamentStageDto(
        userId,
        normalizedEventId,
        stage,
        index,
        subEvents,
        record,
        membersTable
      ));
    return {
      eventId: normalizedEventId,
      title: `${record.title ?? ''}`.trim(),
      subtitle: `${record.subtitle ?? record.timeframe ?? ''}`.trim(),
      canManage: this.isEventAdminRecord(record, `${userId ?? ''}`.trim()),
      stages
    };
  }

  private tournamentStageDto(
    userId: string,
    ownerSourceId: string,
    stage: ContractTypes.SubEventDTO,
    index: number,
    stages: readonly ContractTypes.SubEventDTO[],
    eventRecord: ActivityEventRecord | null,
    membersTable: ActivityMembersRecordCollection
  ): ContractTypes.EventTournamentStageDTO {
    const subEventId = `${stage.id ?? `subevent-${index + 1}`}`.trim() || `subevent-${index + 1}`;
    const stageRuntime = this.stageRuntimeRecord(ownerSourceId, subEventId);
    return {
      subEventId,
      title: `${stage.name ?? `Stage ${index + 1}`}`.trim() || `Stage ${index + 1}`,
      description: `${stage.description ?? ''}`.trim(),
      location: `${stage.location ?? ''}`.trim(),
      startAt: `${stage.startAt ?? ''}`.trim(),
      endAt: `${stage.endAt ?? ''}`.trim(),
      stageNumber: index + 1,
      stageStatus: `${stage.stageStatus ?? ''}`.trim(),
      leaderboardType: stage.tournamentLeaderboardType === 'Fifa' ? 'Fifa' : 'Score',
      advancePerGroup: Math.max(0, Math.trunc(Number(stage.tournamentAdvancePerGroup) || 0)),
      groups: this.stageGroupsForDisplay(ownerSourceId, stage, stages, eventRecord)
        .map((group, groupIndex) => this.tournamentGroupDto(
          userId,
          ownerSourceId,
          stage,
          group,
          groupIndex,
          stageRuntime,
          membersTable
        ))
    };
  }

  private tournamentGroupDto(
    userId: string,
    ownerSourceId: string,
    stage: ContractTypes.SubEventDTO,
    group: ContractTypes.SubEventGroupDTO,
    groupIndex: number,
    stageRuntime: ActivitySubEventStageRuntimeRecord | null,
    membersTable: ActivityMembersRecordCollection
  ): ContractTypes.EventTournamentGroupDTO {
    const capacityMin = Math.max(0, Math.trunc(Number(group.capacityMin) || 0));
    const capacityMax = Math.max(capacityMin, Math.trunc(Number(group.capacityMax) || capacityMin));
    const groupId = `${group.id ?? `${stage.id ?? 'stage'}-group-${groupIndex + 1}`}`.trim();
    const memberOwnerId = this.groupMembershipOwnerId(
      ownerSourceId,
      `${stage.id ?? ''}`.trim(),
      groupId
    );
    const groupMembers = this.groupMemberRecordsFromTable(
      membersTable,
      ownerSourceId,
      `${stage.id ?? ''}`.trim(),
      groupId
    );
    const accepted = groupMembers.filter(member => member.status === 'accepted').length;
    const pending = groupMembers.filter(member => member.status === 'pending').length;
    return {
      id: groupId,
      name: `${group.name ?? `Group ${String.fromCharCode(65 + (groupIndex % 26))}`}`.trim(),
      source: group.source === 'manual' ? 'manual' : 'generated',
      capacityMin,
      capacityMax,
      membersAccepted: accepted,
      membersPending: pending,
      memberOwnerType: 'group',
      memberOwnerId,
      viewerAccepted: groupMembers.some(member => member.status === 'accepted' && member.userId === userId),
      resourceMetricsByType: this.groupResourceMetrics(
        stageRuntime,
        `${group.id ?? ''}`.trim(),
        userId
      )
    };
  }

  private groupMemberRecordsFromTable(
    table: ActivityMembersRecordCollection,
    eventId: string,
    subEventId: string,
    groupId: string
  ): ActivityMemberRecord[] {
    const normalizedEventId = eventId.trim();
    const normalizedSubEventId = subEventId.trim();
    const normalizedGroupId = groupId.trim();
    if (!normalizedEventId || !normalizedSubEventId || !normalizedGroupId) {
      return [];
    }
    const randomRoomOwnerId = `random-room:${normalizedEventId}:${normalizedSubEventId}:${normalizedGroupId}`;
    const randomRoomMembers = (table.idsByOwnerKey[`event:${randomRoomOwnerId}`] ?? [])
      .map(id => table.byId[id])
      .filter((member): member is ActivityMemberRecord => Boolean(member) && member.status !== 'deleted');
    if (randomRoomMembers.length > 0) {
      return randomRoomMembers;
    }
    const ownerId = this.groupMembershipOwnerId(normalizedEventId, normalizedSubEventId, normalizedGroupId);
    return (table.idsByOwnerKey[`group:${ownerId}`] ?? [])
      .map(id => table.byId[id])
      .filter((member): member is ActivityMemberRecord => Boolean(member) && member.status !== 'deleted');
  }

  private groupMembershipOwnerId(eventId: string, subEventId: string, groupId: string): string {
    const normalizedEventId = eventId.trim();
    const normalizedSubEventId = subEventId.trim();
    const normalizedGroupId = groupId.trim();
    return normalizedGroupId === normalizedEventId || normalizedGroupId.startsWith(`${normalizedEventId}:`)
      ? normalizedGroupId
      : `${normalizedEventId}:${normalizedSubEventId}:${normalizedGroupId}`;
  }

  private stageRuntimeRecord(ownerId: string, subEventId: string): ActivitySubEventStageRuntimeRecord | null {
    const normalizedOwnerId = ownerId.trim();
    const normalizedSubEventId = subEventId.trim();
    if (!normalizedOwnerId || !normalizedSubEventId) {
      return null;
    }
    const table = this.normalizeStageRuntimeCollection(
      this.memoryDb.read()[ACTIVITY_SUB_EVENT_STAGE_RUNTIME_TABLE_NAME]
    );
    const record = table.byId[`${normalizedOwnerId}:${normalizedSubEventId}`] ?? null;
    return record && `${record.status ?? 'A'}`.trim() !== 'D' ? record : null;
  }

  private groupResourceMetrics(
    runtime: ActivitySubEventStageRuntimeRecord | null,
    groupId: string,
    _userId: string
  ): Partial<Record<AppConstants.AssetType, ContractTypes.EventTournamentResourceMetricDTO>> {
    const byAssetOwner = runtime?.groupResourceMetricsByAssetOwnerId?.[groupId] ?? {};
    const result: Partial<Record<AppConstants.AssetType, ContractTypes.EventTournamentResourceMetricDTO>> = {};
    for (const type of AppConstants.ASSET_TYPES) {
      let accepted = 0;
      let pending = 0;
      let capacityMin = 0;
      let capacityMax = 0;
      for (const metricsByType of Object.values(byAssetOwner)) {
        const metric = metricsByType?.[type];
        if (!metric) {
          continue;
        }
        accepted += Math.max(0, Math.trunc(Number(metric.accepted) || 0));
        pending += Math.max(0, Math.trunc(Number(metric.pending) || 0));
        capacityMin += Math.max(0, Math.trunc(Number(metric.capacityMin) || 0));
        capacityMax += Math.max(0, Math.trunc(Number(metric.capacityMax) || 0));
      }
      result[type] = {
        accepted,
        pending,
        capacityMin,
        capacityMax: Math.max(capacityMin, capacityMax)
      };
    }
    return result;
  }

  private stageGroupsForMutation(
    stage: ContractTypes.SubEventDTO,
    stages?: readonly ContractTypes.SubEventDTO[] | null,
    eventRecord?: ActivityEventRecord | null
  ): ContractTypes.SubEventGroupDTO[] {
    if (eventRecord?.mode === 'Mingle') {
      const session = this.memoryDb.read()[MINGLE_SESSIONS_TABLE_NAME].byId[eventRecord.id];
      const number = Number(stage.id.replace('mingle-round-', ''));
      const round = session?.rounds.find(item => item.roundNumber === number);
      return (round?.tables ?? []).map(table => ({ id: `${eventRecord.id}:${stage.id}:table:${table.tableNumber}`,
        name: `Table ${table.tableNumber}`, capacityMin: 2, capacityMax: eventRecord.mingleConfiguration?.groupSize ?? 2, source: 'generated' }));
    }
    const generatedGroups = this.hasTournamentGroupCapacityRule(stage)
      ? this.localGeneratedGroups(stage, stages, eventRecord)
      : [];
    const groups = generatedGroups;
    return groups
      .map((group, index): ContractTypes.SubEventGroupDTO => {
        const capacityMin = Math.max(0, Math.trunc(Number(group.capacityMin ?? stage.tournamentGroupCapacityMin ?? 0) || 0));
        const capacityMax = Math.max(
          capacityMin,
          Math.trunc(Number(group.capacityMax ?? stage.tournamentGroupCapacityMax ?? capacityMin) || capacityMin)
        );
        return {
          id: `${group.id ?? `${stage.id ?? 'stage'}-group-${index + 1}`}`.trim(),
          name: `${group.name ?? `Group ${String.fromCharCode(65 + (index % 26))}`}`.trim(),
          source: group.source === 'manual' ? 'manual' : 'generated',
          capacityMin,
          capacityMax
        };
      })
      .filter(group => group.id && group.name);
  }

  private stageGroupsForDisplay(
    ownerSourceId: string,
    stage: ContractTypes.SubEventDTO,
    stages?: readonly ContractTypes.SubEventDTO[] | null,
    eventRecord?: ActivityEventRecord | null
  ): ContractTypes.SubEventGroupDTO[] {
    const generated: ContractTypes.SubEventGroupDTO[] = this.stageGroupsForMutation(stage, stages, eventRecord).map(group => ({
      ...group,
      source: group.source === 'manual' ? 'manual' as const : 'generated' as const
    }));
    const stageId = `${stage.id ?? ''}`.trim();
    if (!ownerSourceId.trim() || !stageId) {
      return generated;
    }
    const manual = this.manualGroupRecords(ownerSourceId, stageId)
      .map(record => this.manualGroupToDto(record))
      .filter((group): group is ContractTypes.SubEventGroupDTO => Boolean(group));
    return [...generated, ...manual];
  }

  private nextTournamentGroupId(
    ownerSourceId: string,
    subEventId: string,
    table: ActivitySubEventGroupsRecordCollection
  ): string {
    const prefix = `${this.manualGroupOwnerId(ownerSourceId, subEventId) || 'stage'}:manual-group:`;
    let index = Math.max(1, this.manualGroupRecords(ownerSourceId, subEventId, table).length + 1);
    while (this.manualGroupRecords(ownerSourceId, subEventId, table).some(group => group.groupId === `${prefix}${index}`)) {
      index += 1;
    }
    return `${prefix}${index}`;
  }

  private manualGroupRecordId(ownerSourceId: string, subEventId: string, groupId: string): string {
    return `${this.manualGroupOwnerId(ownerSourceId, subEventId)}:${groupId.trim()}`;
  }

  private manualGroupOwnerId(ownerSourceId: string, subEventId: string): string {
    return `${ownerSourceId ?? ''}`.trim() && `${subEventId ?? ''}`.trim()
      ? `${ownerSourceId.trim()}:${subEventId.trim()}`
      : '';
  }

  private manualGroupRecords(
    _ownerSourceId: string,
    subEventId: string,
    sourceTable?: ActivitySubEventGroupsRecordCollection
  ): ActivitySubEventGroupRecord[] {
    const table = sourceTable ?? this.normalizeSubEventGroupsCollection(this.memoryDb.read()[ACTIVITY_SUB_EVENT_GROUPS_TABLE_NAME]);
    const ownerKey = this.manualGroupOwnerId(_ownerSourceId, subEventId);
    if (!ownerKey) {
      return [];
    }
    return (table.idsByOwnerKey[ownerKey] ?? [])
      .map(id => table.byId[id])
      .filter((record): record is ActivitySubEventGroupRecord => Boolean(record))
      .filter(record => `${record.status ?? 'A'}`.trim() !== 'D')
      .filter(record => record.ownerId === ownerKey)
      .sort((left, right) => left.createdMs - right.createdMs || left.groupId.localeCompare(right.groupId))
      .map(record => ({ ...record }));
  }

  private manualGroupToDto(record: ActivitySubEventGroupRecord | null | undefined): ContractTypes.SubEventGroupDTO | null {
    if (!record || `${record.status ?? 'A'}`.trim() === 'D' || !record.groupId.trim()) {
      return null;
    }
    const capacityMin = Math.max(0, Math.trunc(Number(record.capacityMin) || 0));
    return {
      id: record.groupId.trim(),
      name: record.name.trim() || 'Group',
      source: 'manual',
      capacityMin,
      capacityMax: Math.max(capacityMin, Math.trunc(Number(record.capacityMax) || capacityMin))
    };
  }

  private normalizeSubEventGroupsCollection(value: unknown): ActivitySubEventGroupsRecordCollection {
    return normalizeOwnerCollection<ActivitySubEventGroupRecord>(value, true);
  }

  private upsertSubEventGroupRecordCollection(
    table: ActivitySubEventGroupsRecordCollection,
    record: ActivitySubEventGroupRecord
  ): ActivitySubEventGroupsRecordCollection {
    return upsertOwnerCollection(table, record, true);
  }

  private normalizeStageRuntimeCollection(value: unknown): ActivitySubEventStageRuntimeRecordCollection {
    return normalizeOwnerCollection<ActivitySubEventStageRuntimeRecord>(value, true);
  }

  private upsertStageRuntimeGroupsCountCollection(
    value: unknown,
    groupsTable: ActivitySubEventGroupsRecordCollection,
    ownerSourceId: string,
    subEventId: string,
    stage: ContractTypes.SubEventDTO | null,
    stages: readonly ContractTypes.SubEventDTO[] | null | undefined,
    eventRecord: ActivityEventRecord | null | undefined,
    nowMs: number,
    nowIso: string
  ): ActivitySubEventStageRuntimeRecordCollection {
    const table = this.normalizeStageRuntimeCollection(value);
    const id = `${ownerSourceId.trim()}:${subEventId.trim()}`;
    const existing = table.byId[id] ?? null;
    const groupsCount = this.autoTournamentGroupCount(stage, stages, eventRecord)
      + this.manualGroupRecords(ownerSourceId, subEventId, groupsTable).length;
    const record: ActivitySubEventStageRuntimeRecord = {
      id,
      status: 'A',
      ownerId: ownerSourceId.trim(),
      subEventId: subEventId.trim(),
      stageStatus: existing?.stageStatus ?? null,
      stageStatusReason: existing?.stageStatusReason ?? null,
      stageStatusUpdatedAt: existing?.stageStatusUpdatedAt ?? null,
      stageFinalizedAt: existing?.stageFinalizedAt ?? null,
      stageFinalizedByUserId: existing?.stageFinalizedByUserId ?? null,
      stageResultRevision: existing?.stageResultRevision ?? null,
      groupsCount: Math.max(0, groupsCount),
      groupResourceMetricsByAssetOwnerId: LocalActivitySubEventStageRuntimeMapper.cloneGroupResourceMetrics(
        existing?.groupResourceMetricsByAssetOwnerId
      ),
      groupResourceReadAtByUserId: LocalActivitySubEventStageRuntimeMapper.cloneGroupResourceReadAt(
        existing?.groupResourceReadAtByUserId
      ),
      ownerKey: ownerSourceId.trim(),
      createdMs: existing?.createdMs ?? nowMs,
      updatedMs: nowMs,
      createdAtIso: existing?.createdAtIso ?? nowIso,
      updatedAtIso: nowIso
    };
    const byId = {
      ...table.byId,
      [id]: record
    };
    const ids = table.ids.includes(id) ? [...table.ids] : [...table.ids, id];
    const idsByOwnerKey = { ...table.idsByOwnerKey };
    const bucket = idsByOwnerKey[record.ownerKey] ? [...idsByOwnerKey[record.ownerKey]] : [];
    if (!bucket.includes(id)) {
      bucket.push(id);
    }
    idsByOwnerKey[record.ownerKey] = bucket;
    return { byId, ids, idsByOwnerKey };
  }

  private syncStageRuntimeGroupCountsForDefinitions(parentEventId: string): void {
    const normalizedParentId = parentEventId.trim();
    if (!normalizedParentId) {
      return;
    }
    this.memoryDb.write(state => {
      const runtimeTable = this.normalizeStageRuntimeCollection(state[ACTIVITY_SUB_EVENT_STAGE_RUNTIME_TABLE_NAME]);
      const groupsTable = this.normalizeSubEventGroupsCollection(state[ACTIVITY_SUB_EVENT_GROUPS_TABLE_NAME]);
      const records = runtimeTable.ids
        .map(id => runtimeTable.byId[id])
        .filter((record): record is ActivitySubEventStageRuntimeRecord => Boolean(record))
        .filter(record => `${record.status ?? 'A'}`.trim() !== 'D')
        .filter(record => record.ownerId === normalizedParentId || record.ownerId.startsWith(`${normalizedParentId}:`));
      if (records.length === 0) {
        return state;
      }
      const eventsBySourceId = new Map<string, ActivityEventRecord>();
      for (const eventRecord of this.computePreferredEventRecords(state[EVENTS_TABLE_NAME])) {
        const sourceId = `${eventRecord.id ?? ''}`.trim();
        if (sourceId) {
          eventsBySourceId.set(sourceId, eventRecord);
        }
      }
      const parentEventRecord = eventsBySourceId.get(normalizedParentId) ?? null;
      const autoCountByStageKey = new Map<string, number>();
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      let changed = false;
      let nextTable = runtimeTable;
      for (const record of records) {
        const eventRecord = record.ownerId === normalizedParentId
          ? parentEventRecord
          : parentEventRecord ?? eventsBySourceId.get(record.ownerId) ?? null;
        const autoCountKey = `${eventRecord?.id ?? normalizedParentId}:${record.subEventId}`;
        let autoCount = autoCountByStageKey.get(autoCountKey);
        if (autoCount === undefined) {
          const stages = this.runtimeSubEvents(eventRecord);
          const stage = stages
            .find(item => `${item.id ?? ''}`.trim() === record.subEventId) ?? null;
          if (!stage) {
            continue;
          }
          autoCount = this.autoTournamentGroupCount(stage, stages, eventRecord);
          autoCountByStageKey.set(autoCountKey, autoCount);
        }
        const groupsCount = autoCount
          + this.manualGroupRecords(record.ownerId, record.subEventId, groupsTable).length;
        if (record.groupsCount === groupsCount) {
          continue;
        }
        nextTable = this.upsertStageRuntimeRecordCollection(nextTable, {
          ...record,
          groupsCount,
          updatedMs: nowMs,
          updatedAtIso: nowIso
        });
        changed = true;
      }
      return changed
        ? {
            ...state,
            [ACTIVITY_SUB_EVENT_STAGE_RUNTIME_TABLE_NAME]: nextTable
          }
        : state;
    });
  }

  private upsertStageRuntimeRecordCollection(
    table: ActivitySubEventStageRuntimeRecordCollection,
    record: ActivitySubEventStageRuntimeRecord
  ): ActivitySubEventStageRuntimeRecordCollection {
    return upsertOwnerCollection(table, record, true);
  }

  private leaderboardGroupKey(eventId: string, subEventId: string, groupId: string): string {
    return `${eventId.trim()}::${subEventId.trim()}::${groupId.trim()}`;
  }

  private localScoreRows(
    members: readonly ContractTypes.SubEventLeaderboardMember[],
    entries: readonly ContractTypes.SubEventLeaderboardScoreEntry[],
    terminalMemberStates: ReadonlyMap<string, 'DQ' | 'R'> = new Map(),
    terminalMemberNames: ReadonlyMap<string, string> = new Map()
  ): ContractTypes.SubEventLeaderboardScoreStandingRow[] {
    const rows = new Map<string, ContractTypes.SubEventLeaderboardScoreStandingRow>();
    for (const member of members) {
      rows.set(member.id, {
        memberId: member.id,
        memberName: member.name,
        total: 0,
        updates: 0,
        positionLabel: '',
        participantState: member.name === '-----' ? 'V' : 'A'
      });
    }
    for (const entry of entries) {
      let row = rows.get(entry.memberId);
      if (!row && terminalMemberStates.has(entry.memberId)) {
        row = {
          memberId: entry.memberId,
          memberName: terminalMemberNames.get(entry.memberId) ?? entry.memberId,
          total: 0,
          updates: 0,
          positionLabel: '',
          participantState: (terminalMemberStates.get(entry.memberId) ?? 'R') as 'DQ' | 'R'
        };
        rows.set(entry.memberId, row);
      }
      if (!row) {
        continue;
      }
      row.total += Math.trunc(Number(entry.value) || 0);
      row.updates += 1;
    }
    const sorted = [...rows.values()].sort((left, right) => {
      const participantOrder = left.participantState.localeCompare(right.participantState);
      if (participantOrder !== 0) {
        return participantOrder;
      }
      if (left.total !== right.total) {
        return right.total - left.total;
      }
      return left.memberName.localeCompare(right.memberName);
    });
    let activePosition = 0;
    return sorted.map(row => ({
      ...row,
      positionLabel: row.participantState === 'A' ? `${++activePosition}` : row.participantState,
      participantState: row.participantState as 'A' | 'DQ' | 'R' | 'V'
    }));
  }

  private localFifaRows(
    members: readonly ContractTypes.SubEventLeaderboardMember[],
    matches: readonly ContractTypes.SubEventLeaderboardFifaMatch[],
    terminalMemberStates: ReadonlyMap<string, 'DQ' | 'R'> = new Map(),
    terminalMemberNames: ReadonlyMap<string, string> = new Map()
  ): ContractTypes.SubEventLeaderboardFifaStandingRow[] {
    const rows = new Map<string, ContractTypes.SubEventLeaderboardFifaStandingRow>();
    for (const member of members) {
      rows.set(member.id, {
        memberId: member.id,
        memberName: member.name,
        points: 0,
        played: 0,
        wins: 0,
        draws: 0,
        losses: 0,
        goalsFor: 0,
        goalsAgainst: 0,
        goalDiff: 0,
        positionLabel: '',
        participantState: member.name === '-----' ? 'V' : 'A'
      });
    }
    for (const match of matches) {
      let home = rows.get(match.homeMemberId);
      let away = rows.get(match.awayMemberId);
      if (!home && terminalMemberStates.has(match.homeMemberId)) {
        home = this.localTerminalFifaRow(match.homeMemberId, terminalMemberStates, terminalMemberNames);
        rows.set(match.homeMemberId, home);
      }
      if (!away && terminalMemberStates.has(match.awayMemberId)) {
        away = this.localTerminalFifaRow(match.awayMemberId, terminalMemberStates, terminalMemberNames);
        rows.set(match.awayMemberId, away);
      }
      if (!home || !away) {
        continue;
      }
      home.played += 1;
      away.played += 1;
      home.goalsFor += match.homeScore;
      home.goalsAgainst += match.awayScore;
      away.goalsFor += match.awayScore;
      away.goalsAgainst += match.homeScore;
      if (match.homeScore > match.awayScore) {
        home.wins += 1;
        home.points += 3;
        away.losses += 1;
      } else if (match.homeScore < match.awayScore) {
        away.wins += 1;
        away.points += 3;
        home.losses += 1;
      } else {
        home.draws += 1;
        away.draws += 1;
        home.points += 1;
        away.points += 1;
      }
    }
    for (const row of rows.values()) {
      row.goalDiff = row.goalsFor - row.goalsAgainst;
    }
    const sorted = [...rows.values()].sort((left, right) => {
      const participantOrder = left.participantState.localeCompare(right.participantState);
      if (participantOrder !== 0) {
        return participantOrder;
      }
      if (left.points !== right.points) {
        return right.points - left.points;
      }
      if (left.goalDiff !== right.goalDiff) {
        return right.goalDiff - left.goalDiff;
      }
      if (left.goalsFor !== right.goalsFor) {
        return right.goalsFor - left.goalsFor;
      }
      return left.memberName.localeCompare(right.memberName);
    });
    let activePosition = 0;
    return sorted.map(row => ({
      ...row,
      positionLabel: row.participantState === 'A' ? `${++activePosition}` : row.participantState,
      participantState: row.participantState as 'A' | 'DQ' | 'R' | 'V'
    }));
  }

  private localTerminalFifaRow(
    memberId: string,
    terminalMemberStates: ReadonlyMap<string, 'DQ' | 'R'>,
    terminalMemberNames: ReadonlyMap<string, string>
  ): ContractTypes.SubEventLeaderboardFifaStandingRow {
    return {
      memberId,
      memberName: terminalMemberNames.get(memberId) ?? memberId,
      points: 0,
      played: 0,
      wins: 0,
      draws: 0,
      losses: 0,
      goalsFor: 0,
      goalsAgainst: 0,
      goalDiff: 0,
      positionLabel: '',
      participantState: (terminalMemberStates.get(memberId) ?? 'R') as 'DQ' | 'R'
    };
  }

  private localAdvancingMemberIds(
    stage: ContractTypes.SubEventDTO,
    members: readonly ContractTypes.SubEventLeaderboardMember[],
    scoreEntries: readonly ContractTypes.SubEventLeaderboardScoreEntry[],
    fifaMatches: readonly ContractTypes.SubEventLeaderboardFifaMatch[]
  ): string[] {
    const rows = stage.tournamentLeaderboardType === 'Fifa'
      ? this.localFifaRows(members, fifaMatches)
      : this.localScoreRows(members, scoreEntries);
    return rows
      .filter(row => row.participantState === 'A')
      .map(row => row.memberId)
      .filter(Boolean);
  }

  private localGeneratedGroups(
    stage: ContractTypes.SubEventDTO,
    stages?: readonly ContractTypes.SubEventDTO[] | null,
    eventRecord?: ActivityEventRecord | null
  ): ContractTypes.SubEventGroupDTO[] {
    const groupCount = this.autoTournamentGroupCount(stage, stages, eventRecord);
    if (groupCount <= 0) {
      return [];
    }
    const min = Math.max(1, Math.trunc(Number(stage.tournamentGroupCapacityMin ?? stage.capacityMin) || 2));
    const max = Math.max(min, Math.trunc(Number(stage.tournamentGroupCapacityMax ?? stage.capacityMax) || min));
    return Array.from({ length: groupCount }, (_, index) => {
      const letter = String.fromCharCode(65 + (index % 26));
      return {
        id: `${stage.id ?? 'stage'}-group-${index + 1}`,
        name: `Group ${letter}`,
        capacityMin: min,
        capacityMax: max,
        source: 'generated'
      };
    });
  }

  private autoTournamentGroupCount(
    stage: ContractTypes.SubEventDTO | null | undefined,
    stages?: readonly ContractTypes.SubEventDTO[] | null,
    eventRecord?: ActivityEventRecord | null
  ): number {
    if (!stage) {
      return 0;
    }
    const sequence = stages?.length ? stages : [stage];
    let incomingCapacityMax = this.toNonNegativeInteger(
      (eventRecord as { capacityMax?: number | null } | null | undefined)?.capacityMax
    );
    for (const candidate of sequence) {
      const groupCount = this.autoTournamentGroupCountForIncoming(candidate, incomingCapacityMax);
      if (this.sameStage(candidate, stage)) {
        return groupCount;
      }
      if (this.hasTournamentStageConfig(candidate) && groupCount > 0) {
        const advancePerGroup = this.toNonNegativeInteger(candidate.tournamentAdvancePerGroup);
        incomingCapacityMax = advancePerGroup > 0 ? groupCount * advancePerGroup : 0;
      }
    }
    return this.autoTournamentGroupCountForIncoming(stage, incomingCapacityMax);
  }

  private autoTournamentGroupCountForIncoming(
    stage: ContractTypes.SubEventDTO | null | undefined,
    incomingCapacityMax: number
  ): number {
    if (!stage) {
      return 0;
    }
    return tournamentGroupCountForIncoming({
      groupCapacityMin: stage.tournamentGroupCapacityMin,
      groupCapacityMax: stage.tournamentGroupCapacityMax,
      incomingCapacityMax,
      stageCapacityMax: stage.capacityMax
    });
  }

  private hasTournamentGroupCapacityRule(stage: ContractTypes.SubEventDTO | null | undefined): boolean {
    return this.toNonNegativeInteger(stage?.tournamentGroupCapacityMin) > 0
      || this.toNonNegativeInteger(stage?.tournamentGroupCapacityMax) > 0;
  }

  private sameStage(left: ContractTypes.SubEventDTO | null | undefined, right: ContractTypes.SubEventDTO | null | undefined): boolean {
    const leftId = `${left?.id ?? ''}`.trim();
    const rightId = `${right?.id ?? ''}`.trim();
    return Boolean(leftId && leftId === rightId);
  }

  private hasTournamentStageConfig(stage: ContractTypes.SubEventDTO | null | undefined): boolean {
    return Boolean(stage)
      && stage?.optional !== true
      && (
        this.toNonNegativeInteger(stage?.tournamentGroupCapacityMin) > 0
        || this.toNonNegativeInteger(stage?.tournamentGroupCapacityMax) > 0
        || stage?.tournamentLeaderboardType === 'Score'
        || stage?.tournamentLeaderboardType === 'Fifa'
      );
  }

  private toNonNegativeInteger(value: unknown): number {
    return Math.max(0, Math.trunc(Number(value) || 0));
  }

  private subEventDefinitionTimeline(
    items: readonly ActivityContracts.SubEventDefinitionDTO[] | undefined
  ): Array<{ item: ActivityContracts.SubEventDefinitionDTO; startOffsetMinutes: number; durationMinutes: number }> {
    return ActivityEventDetailDTO.subEventDefinitionTimeline(items);
  }

  private subEventDefinitionsDurationMinutes(items: readonly ActivityContracts.SubEventDefinitionDTO[] | undefined): number {
    return this.subEventDefinitionTimeline(items)
      .reduce((total, entry) => Math.max(total, entry.startOffsetMinutes + entry.durationMinutes), 0);
  }

  private slotTemplateSubEventDefinitions(
    parent: ActivityContracts.ActivityEventRecord,
    template: ContractTypes.EventSlotTemplateDTO
  ): ActivityContracts.SubEventDefinitionDTO[] {
    if (parent.subEventsEnabled !== true) {
      return [];
    }
    const overrideDefinitions = ActivityEventDetailDTO.normalizeSubEventDefinitions(template.subEventDefinitions ?? []);
    return overrideDefinitions.length > 0
      ? overrideDefinitions
      : ActivityEventDetailDTO.normalizeSubEventDefinitions(parent.subEventDefinitions ?? []);
  }

  private isGeneratedTournamentStage(item: ContractTypes.SubEventDTO): boolean {
    return !item.optional
      && (
        (item.tournamentGroupCapacityMin ?? 0) > 0
        || (item.tournamentGroupCapacityMax ?? 0) > 0
        || item.tournamentLeaderboardType === 'Score'
        || item.tournamentLeaderboardType === 'Fifa'
      );
  }

  private isGeneratedTournamentStageDefinition(item: ActivityContracts.SubEventDefinitionDTO): boolean {
    return item.optional !== true
      && (
        (item.tournamentGroupCapacityMin ?? 0) > 0
        || (item.tournamentGroupCapacityMax ?? 0) > 0
        || item.tournamentLeaderboardType === 'Score'
        || item.tournamentLeaderboardType === 'Fifa'
      );
  }

  private materializeSlotRecords(): void {
    const table = this.memoryDb.read()[EVENTS_TABLE_NAME];
    const preferredParents = this.computePreferredEventRecords(table)
      .filter(record => this.isSlotParentRecord(record));
    if (preferredParents.length === 0) {
      return;
    }

    const nextById = { ...table.byId };
    const nextIds = [...table.ids];
    let changed = false;

    for (const parent of preferredParents) {
      const generatedRecords = this.buildGeneratedSlotRecordsForParent(parent, table);
      const generatedBySourceId = new Map(generatedRecords.map(record => [record.id, record]));
      const staleRecordKeys = nextIds.filter(recordKey => {
        const current = nextById[recordKey];
        if (!this.isGeneratedSlotRecord(current) || current?.parentEventId !== parent.id) {
          return false;
        }
        const desired = generatedBySourceId.get(current.id);
        if (!desired) {
          return true;
        }
        return recordKey !== `${desired.userId}:${desired.type}:${desired.id}`;
      });
      for (const recordKey of staleRecordKeys) {
        delete nextById[recordKey];
        changed = true;
      }
      for (const record of generatedRecords) {
        const recordKey = `${record.userId}:${record.type}:${record.id}`;
        const current = nextById[recordKey];
        if (!current || JSON.stringify(current) !== JSON.stringify(record)) {
          nextById[recordKey] = record;
          if (!nextIds.includes(recordKey)) {
            nextIds.push(recordKey);
          }
          changed = true;
        }
      }
    }

    if (!changed) {
      return;
    }

    this.memoryDb.write(currentState => ({
      ...currentState,
      [EVENTS_TABLE_NAME]: {
        byId: nextById,
        ids: nextIds.filter(id => Boolean(nextById[id]))
      }
    }));
  }

  private buildGeneratedSlotRecordsForParent(
    parent: ActivityEventRecord,
    table: ActivityEventRecordCollection
  ): ActivityEventRecord[] {
    const parentStart = this.parseEventDate(parent.startAtIso);
    const parentEnd = this.parseEventDate(parent.endAtIso);
    if (!parentStart || !parentEnd) {
      return [];
    }

    const scheduleAnchorMs = UiDateUtils.anchorDate(environment.bootstrapOffsetInDays).getTime();
    const dayMs = 24 * 60 * 60 * 1000;
    const horizonStart = new Date(Math.max(parentStart.getTime(), scheduleAnchorMs - dayMs));
    const horizonEnd = new Date(Math.min(parentEnd.getTime(), scheduleAnchorMs + (45 * dayMs)));
    if (horizonEnd.getTime() < horizonStart.getTime()) {
      return [];
    }

    const records: ActivityEventRecord[] = [];
    const templates = parent.slotTemplates ?? [];
    const membersTable = this.normalizeActivityMembersCollection(this.memoryDb.read()[ACTIVITY_MEMBERS_TABLE_NAME]);
    const overrideDates = new Set(
      templates
        .map(template => this.slotOverrideDateKey(template.overrideDate))
        .filter((value): value is string => Boolean(value))
    );
    for (const template of templates) {
      if (this.slotOverrideDateKey(template.overrideDate) || template.closed === true) {
        continue;
      }
      const templateStart = this.parseEventDate(template.startAt);
      if (!templateStart) {
        continue;
      }
      const definitions = this.slotTemplateSubEventDefinitions(parent, template);
      const definitionDurationMs = Math.max(0, this.subEventDefinitionsDurationMinutes(definitions)) * 60 * 1000;
      const starts = this.generateSlotOccurrenceStarts(parent.frequency ?? 'One-time', templateStart, horizonStart, horizonEnd);
      for (const startAt of starts) {
        const occurrenceDateKey = this.slotOccurrenceAnchorDateKey(startAt, templateStart, parentStart);
        if (occurrenceDateKey && overrideDates.has(occurrenceDateKey)) {
          continue;
        }
        const endAt = new Date(startAt.getTime() + definitionDurationMs);
        if (startAt.getTime() < parentStart.getTime() || endAt.getTime() > parentEnd.getTime()) {
          continue;
        }
        records.push(this.buildGeneratedSlotRecord(parent, table, membersTable, template, startAt, endAt, definitions));
      }
    }
    for (const template of templates) {
      const overrideDateKey = this.slotOverrideDateKey(template.overrideDate);
      if (!overrideDateKey) {
        continue;
      }
      if (template.closed === true) {
        continue;
      }
      const templateStart = this.parseEventDate(template.startAt);
      if (!templateStart) {
        continue;
      }
      const definitions = this.slotTemplateSubEventDefinitions(parent, template);
      const definitionDurationMs = Math.max(0, this.subEventDefinitionsDurationMinutes(definitions)) * 60 * 1000;
      const startAt = new Date(templateStart);
      const endAt = new Date(startAt.getTime() + definitionDurationMs);
      if (startAt.getTime() < horizonStart.getTime() || startAt.getTime() > horizonEnd.getTime()) {
        continue;
      }
      if (startAt.getTime() < parentStart.getTime() || endAt.getTime() > parentEnd.getTime()) {
        continue;
      }
      records.push(this.buildGeneratedSlotRecord(parent, table, membersTable, template, startAt, endAt, definitions));
    }
    return records;
  }

  private withResolvedSlotContext(record: ActivityEventRecord, table: ActivityEventRecordCollection): ActivityEventRecord {
    if (!this.isSlotParentRecord(record)) {
      return {
        ...record,
        nextSlot: null,
        upcomingSlots: [],
        full: this.directRecordFull(record.acceptedMembers, record.capacityTotal)
      };
    }
    const upcomingSlots = this.resolveUpcomingSlotOccurrences(record, table);
    return {
      ...record,
      nextSlot: upcomingSlots[0] ?? null,
      upcomingSlots,
      full: this.slotParentFull(upcomingSlots)
    };
  }

  private resolveUpcomingSlotOccurrences(
    parent: ActivityEventRecord,
    table: ActivityEventRecordCollection
  ): ContractTypes.EventSlotOccurrenceDTO[] {
    const parentEventId = parent.id;
    const nowMs = Date.now() - (60 * 60 * 1000);
    const membersTable = this.normalizeActivityMembersCollection(this.memoryDb.read()[ACTIVITY_MEMBERS_TABLE_NAME]);
    return table.ids
      .map(id => table.byId[id])
      .filter((record): record is ActivityEventRecord => Boolean(record))
      .filter(record => this.isGeneratedSlotRecord(record) && record.parentEventId === parentEventId)
      .filter(record => !this.isTrashStatus(record))
      .filter(record => this.generatedSlotFitsParentRange(record, parent))
      .filter(record => new Date(record.endAtIso).getTime() >= nowMs)
      .sort((left, right) => new Date(left.startAtIso).getTime() - new Date(right.startAtIso).getTime())
      .map(record => {
        const occupancy = this.slotRecordOccupancyIncludingParentAdmins(parent, record, membersTable);
        return {
          id: record.id,
          parentEventId,
          slotTemplateId: record.slotTemplateId ?? '',
          title: record.title,
          timeframe: record.timeframe,
          startAtIso: record.startAtIso,
          endAtIso: record.endAtIso,
          capacityTotal: occupancy.capacityTotal,
          acceptedMembers: occupancy.acceptedMembers,
          pendingMembers: occupancy.pendingMembers
        };
      });
  }

  private generatedSlotMembers(
    parent: ActivityEventRecord,
    membersTable: ActivityMembersRecordCollection,
    sourceId: string,
    existing: ActivityEventRecord | null,
    definitions: readonly ActivityContracts.SubEventDefinitionDTO[] | undefined = []
  ): {
    adminUserIds: string[];
    acceptedMembers: number;
    pendingMembers: number;
    capacityTotal: number;
    acceptedMemberUserIds: string[];
    pendingMemberUserIds: string[];
    invitedMemberUserIds: string[];
    pendingRequestMemberUserIds: string[];
  } {
    const adminUserIds = this.normalizeUserIds(parent.adminIds ?? []);
    const rawAcceptedMemberUserIds = this.eventMemberUserIdsByStatusFromTable(membersTable, sourceId, 'accepted');
    const acceptedMemberUserIds = this.normalizeUserIds([
      ...rawAcceptedMemberUserIds,
      ...adminUserIds
    ]);
    const acceptedMemberSet = new Set(acceptedMemberUserIds);
    const rawPendingMemberUserIds = this.eventMemberUserIdsByStatusFromTable(membersTable, sourceId, 'pending');
    const pendingMemberUserIds = rawPendingMemberUserIds.filter(userId => !acceptedMemberSet.has(userId));
    const invitedMemberUserIds = this.eventMemberUserIdsByPredicate(
      membersTable,
      sourceId,
      member => member.status === 'pending' && this.isInvitationMember(member)
    ).filter(userId => !acceptedMemberSet.has(userId));
    const pendingRequestMemberUserIds = this.eventMemberUserIdsByPredicate(
      membersTable,
      sourceId,
      member => member.status === 'pending' && !this.isInvitationMember(member)
    ).filter(userId => !acceptedMemberSet.has(userId));
    const existingAcceptedMembers = Math.max(0, Math.trunc(Number(existing?.acceptedMembers) || 0));
    const acceptedMembers = acceptedMemberUserIds.length > 0
      ? acceptedMemberUserIds.length
      : existingAcceptedMembers;
    const existingPendingMembers = Math.max(0, Math.trunc(Number(existing?.pendingMembers) || 0));
    const pendingMembers = rawPendingMemberUserIds.length > 0
      ? pendingMemberUserIds.length
      : Math.max(pendingMemberUserIds.length, existingPendingMembers);
    const slotCapacityTotal = this.slotDefinitionCapacityTotal(definitions);
    const baseCapacityTotal = slotCapacityTotal > 0
      ? slotCapacityTotal
      : Math.max(0, parent.capacityTotal);
    return {
      adminUserIds,
      acceptedMembers,
      pendingMembers,
      capacityTotal: Math.max(acceptedMembers, baseCapacityTotal),
      acceptedMemberUserIds,
      pendingMemberUserIds,
      invitedMemberUserIds,
      pendingRequestMemberUserIds
    };
  }

  private slotRecordOccupancyIncludingParentAdmins(
    parent: ActivityEventRecord,
    slot: ActivityEventRecord,
    membersTable: ActivityMembersRecordCollection | null = null
  ): { capacityTotal: number; acceptedMembers: number; pendingMembers: number } {
    const adminUserIds = this.normalizeUserIds(parent.adminIds ?? []);
    const rawAcceptedMemberUserIds = this.normalizeUserIds([
      ...(slot.acceptedMemberUserIds ?? []),
      ...(membersTable ? this.eventMemberUserIdsByStatusFromTable(membersTable, slot.id, 'accepted') : [])
    ]);
    const acceptedMemberUserIds = this.normalizeUserIds([
      ...rawAcceptedMemberUserIds,
      ...adminUserIds
    ]);
    const acceptedMembers = acceptedMemberUserIds.length > 0
      ? acceptedMemberUserIds.length
      : Math.max(0, Math.trunc(Number(slot.acceptedMembers) || 0));
    const acceptedMemberSet = new Set(acceptedMemberUserIds);
    const rawPendingMemberUserIds = this.normalizeUserIds([
      ...(slot.pendingMemberUserIds ?? []),
      ...(membersTable ? this.eventMemberUserIdsByStatusFromTable(membersTable, slot.id, 'pending') : [])
    ]);
    const pendingMemberUserIds = rawPendingMemberUserIds.filter(userId => !acceptedMemberSet.has(userId));
    const pendingMembers = rawPendingMemberUserIds.length > 0
      ? pendingMemberUserIds.length
      : Math.max(0, Math.trunc(Number(slot.pendingMembers) || 0));
    const slotCapacityTotal = this.slotDefinitionCapacityTotal(slot.subEventDefinitions);
    const baseCapacityTotal = slotCapacityTotal > 0
      ? slotCapacityTotal
      : Math.max(0, Math.trunc(Number(slot.capacityTotal) || 0));
    return {
      capacityTotal: Math.max(acceptedMembers, baseCapacityTotal),
      acceptedMembers,
      pendingMembers
    };
  }

  private slotDefinitionCapacityTotal(
    definitions: readonly ActivityContracts.SubEventDefinitionDTO[] | undefined
  ): number {
    const capacities = ActivityEventDetailDTO.normalizeSubEventDefinitions(definitions ?? [])
      .filter(item => item.optional !== true)
      .map(item => Math.max(0, Math.trunc(Number(item.capacityMax) || 0)))
      .filter(capacity => capacity > 0);
    if (capacities.length === 0) {
      return 0;
    }
    return Math.min(...capacities);
  }

  private generatedSlotFitsParentRange(record: ActivityEventRecord, parent: ActivityEventRecord): boolean {
    const parentStart = this.parseEventDate(parent.startAtIso);
    const parentEnd = this.parseEventDate(parent.endAtIso);
    const recordStart = this.parseEventDate(record.startAtIso);
    const recordEnd = this.parseEventDate(record.endAtIso);
    if (!parentStart || !parentEnd || !recordStart || !recordEnd) {
      return false;
    }
    return recordStart.getTime() >= parentStart.getTime()
      && recordEnd.getTime() <= parentEnd.getTime();
  }

  private isGeneratedSlotRecord(record: ActivityEventRecord | null | undefined): boolean {
    return Boolean(record?.generated) || record?.eventType === 'slot' || Boolean(record?.parentEventId);
  }

  private isRootActivityRecord(record: ActivityEventRecord | null | undefined): boolean {
    return Boolean(record)
      && !this.isGeneratedSlotRecord(record)
      && record?.eventType !== 'tournament-room';
  }

  private isSlotParentRecord(record: ActivityEventRecord | null | undefined): boolean {
    return Boolean(record?.slotsEnabled) && !this.isGeneratedSlotRecord(record) && (record?.slotTemplates?.length ?? 0) > 0;
  }

  private buildGeneratedSlotSourceId(parentEventId: string, slotTemplateId: string, startAt: Date): string {
    return `${parentEventId}:slot:${slotTemplateId}:${startAt.toISOString()}`;
  }

  private buildGeneratedSlotTimeframe(startAt: Date, endAt: Date): string {
    const dateLabel = startAt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    const startLabel = startAt.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    const endLabel = endAt.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    return `${dateLabel} · ${startLabel} - ${endLabel}`;
  }

  private generateSlotOccurrenceStarts(
    frequency: string,
    templateStart: Date,
    horizonStart: Date,
    horizonEnd: Date
  ): Date[] {
    const normalizedFrequency = `${frequency ?? ''}`.trim().toLowerCase();
    if (normalizedFrequency === 'one-time' || normalizedFrequency === 'custom' || !normalizedFrequency) {
      return templateStart.getTime() >= horizonStart.getTime() && templateStart.getTime() <= horizonEnd.getTime()
        ? [new Date(templateStart)]
        : [];
    }

    const starts: Date[] = [];
    const cursor = new Date(horizonStart);
    cursor.setHours(0, 0, 0, 0);
    const endDate = new Date(horizonEnd);
    endDate.setHours(0, 0, 0, 0);
    while (cursor.getTime() <= endDate.getTime()) {
      if (this.matchesSlotFrequency(cursor, templateStart, normalizedFrequency)) {
        const next = new Date(cursor);
        next.setHours(templateStart.getHours(), templateStart.getMinutes(), templateStart.getSeconds(), templateStart.getMilliseconds());
        if (next.getTime() >= horizonStart.getTime() && next.getTime() <= horizonEnd.getTime()) {
          starts.push(next);
        }
      }
      cursor.setDate(cursor.getDate() + 1);
    }
    return starts;
  }

  private matchesSlotFrequency(date: Date, templateStart: Date, frequency: string): boolean {
    return ActivityEventDetailDTO.matchesSlotFrequency(date, templateStart, frequency);
  }

  private parseEventDate(value: string | null | undefined): Date | null {
    if (!value?.trim()) {
      return null;
    }
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  private slotOverrideDateKey(value: string | null | undefined): string | null {
    const parsed = this.parseEventDate(value?.includes('T') ? value : `${value ?? ''}T00:00`);
    if (!parsed) {
      return null;
    }
    const year = parsed.getFullYear();
    const month = `${parsed.getMonth() + 1}`.padStart(2, '0');
    const day = `${parsed.getDate()}`.padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  private slotOccurrenceAnchorDateKey(occurrenceStart: Date, templateStart: Date, parentStart: Date): string | null {
    const templateOffsetMs = templateStart.getTime() - parentStart.getTime();
    return this.slotOverrideDateKey(new Date(occurrenceStart.getTime() - templateOffsetMs).toISOString());
  }

  private normalizeLocationCoordinates(value: unknown): ActivityEventRecord['locationCoordinates'] { return ActivityUtils.normalizeLocationCoordinates(value); }
}
