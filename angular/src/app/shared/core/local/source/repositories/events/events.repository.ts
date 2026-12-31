import type { WorkspaceMemorySchema } from '../../../common/workspace-memory.schema';
import { generatedSlotSourceId, mapEventSlots } from '../../../common/event-slots';
import { CONTACTS_TABLE_NAME } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/accounts/profile.entity';
import { ActivityResourceBuilder } from '../../../../base/builders/events/activity-resource.builder';
import { syncEventChatRequests } from './event-chat-requests';
import { partitionPoint, subEventDeletionSelection, upsertOwnerCollection } from '../../../common/record-collection';
import { secureRandomUuid } from '@fssrepository/myscoutee-base/app/shared/core/common/secure-random';
import { type ListQuery as SharedListQuery, clampNumber, UiDateUtils } from '@fssrepository/myscoutee-components';

import { isCurrentFollowedEvent } from '../../builders/accounts/following-state.builder';
import { MINGLE_SESSIONS_TABLE_NAME, type LocalMingleTable } from '../../entity/events/mingle.entity';
import { eventIndex, isGeneratedSlotRecord, isSlotParentRecord, retainEventIndex, sourceAlias } from './event-record-index';
import { EVENTS_TABLE_NAME } from '../../entity/events/event.entity';
import type { ActivityEventRecordCollection } from '../../entity/events/event.entity';
import { USERS_TABLE_NAME, personalBlockBetween } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/accounts/user.entity';
import { Injectable, inject } from '@angular/core';
import { environment } from '../../../../../../../environments/environment';

import type { PhotoFeedEventOption } from '../../../../contracts/content/photo-feed.interface';
import { ActivityUtils } from '../../../../base/activity-utils';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import { LocalActivityMembersRepository } from './activity-members.repository';
import { LocalActivityMembersBuilder, LocalActivitySubEventStageRuntimeMapper } from '../../mappers/common/activity.mapper';
import { LocalActivityEventDetailsMapper, LocalActivityEventsMapper } from '../../mappers/events/event.mapper';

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
import { tournamentCurrentStageFromSubEvents } from '../../../../common/tournament-group-count';

const stageActions = {
  'start-tournament': ['A', 'tournament-started'],
  'close-stage': ['SR', 'stage-closed'],
  'finalize-stage': ['F', 'stage-finalized'],
  'reopen-scores': ['SR', 'scores-reopened'],
  'suspend-tournament': ['S', 'manual-suspension'],
  'resume-tournament': ['SR', 'manual-resume']
} as const;

type LocalStageActionResult = ActivityContracts.ActivityEventStageActionResultDTO & { appliedEvent?: ActivityEventRecord };

type TournamentStage = ContractTypes.SubEventDTO & { mingleTables?: readonly LocalMingleTable[] };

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

interface LocalEventRemoval {
  childRooms: ActivityContracts.ActivityMemberOwnerRef[];
  record: ActivityEventRecord;
  rooms: ActivityEventRecord[];
}

interface ActivityEventSubEventsRecordResult {
  parentEventId: string;
  parentRecord: ActivityEventRecord;
}

type NormalizedEvent = ActivityEventRecord & Required<Pick<ActivityEventRecord, 'slotTemplates' | 'subEventDefinitions'>>;

type TerminalMember = { memberName: string; participantState: 'DQ' | 'R' };

type EventSortTuple = readonly [number, number, number, number];

interface EventPageCursor {
  id: string;
  tuple: EventSortTuple;
}

@Injectable({
  providedIn: 'root'
})
export class LocalEventsRepository {
  private buildGeneratedSlotRecord(parent: ActivityEventRecord, table: ActivityEventRecordCollection, membersTable: ActivityMembersRecordCollection, template: ContractTypes.EventSlotTemplateDTO, startAt: Date, endAt: Date, definitions: ActivityContracts.SubEventDefinitionDTO[]): ActivityEventRecord {
    const sourceId = generatedSlotSourceId(parent.id, template.id, startAt);
    const preferred = this.preferredEventById(table, sourceId);
    const existing = preferred && isGeneratedSlotRecord(preferred) ? preferred : null;
    const members = LocalActivityMembersBuilder.eventMemberSets(membersTable, sourceId);
    const adminIds = this.normalizeUserIds(parent.adminIds);
    const occupancy = this.slotOccupancy(members, adminIds, existing, definitions, parent.capacityTotal);
    return {
          id: sourceId,
          userId: LocalEventsRepository.SLOT_READ_MODEL_USER_ID,
          type: 'events',
          status: parent.status,
          adminIds,
          avatar: parent.avatar,
          title: parent.title,
          subtitle: parent.subtitle,
          timeframe: ActivityEventDetailDTO.formatTimeframeLabel(startAt, endAt, 'One-time'),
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
          locationCoordinates: ActivityUtils.normalizeLocationCoordinates(parent.locationCoordinates),
          capacityMin: parent.capacityMin,
          capacityMax: parent.capacityMax,
          ...occupancy,
          full: this.directRecordFull(occupancy.acceptedMembers, occupancy.capacityTotal),
          autoInviter: parent.autoInviter,
          frequency: parent.frequency,
          ticketing: parent.ticketing,
          approvalRequired: parent.approvalRequired === true,
          paymentDeadlineHours: parent.paymentDeadlineHours,
          paymentDeadlineEnabled: parent.paymentDeadlineEnabled,
          slotsEnabled: false,
          slotTemplates: [],
          parentEventId: parent.id,
          slotTemplateId: template.id,
          generated: true,
          eventType: 'slot',
          nextSlot: null,
          upcomingSlots: [],
          acceptedMemberUserIds: [...members.accepted],
          pendingMemberUserIds: [...members.pending],
          invitedMemberUserIds: [...members.invited],
          pendingRequestMemberUserIds: [...members.requests],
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
    return ActivityUtils.uniqueTrimmedStrings(this.eventKeys(table, eventId).flatMap(key => {
      const event = table.byId[key];
      return [event.creatorUserId, ...(event.adminIds ?? [])];
    }));
  }

  private static readonly AFFINITY_DISTANCE_BOOST_SCALE = 10_000;
  private static readonly SLOT_READ_MODEL_USER_ID = '__slot_read_model__';
  private readonly memoryDb = inject(WorkspaceLocalMemoryDb);
  private readonly activityMembersRepository = inject(LocalActivityMembersRepository);
  private readonly localScoreEntriesByGroupKey = new Map<string, ContractTypes.SubEventLeaderboardScoreEntry[]>();
  private readonly localFifaMatchesByGroupKey = new Map<string, Map<string, ContractTypes.SubEventLeaderboardFifaMatch>>();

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
    const metrics = {
      carsAccepted: LocalActivityEventDetailsMapper.nonNegativeInteger(transport?.accepted),
      carsPending: LocalActivityEventDetailsMapper.nonNegativeInteger(transport?.pending),
      carsCapacityMin: LocalActivityEventDetailsMapper.nonNegativeInteger(transport?.capacityMin),
      carsCapacityMax: LocalActivityEventDetailsMapper.nonNegativeInteger(transport?.capacityMax),
      accommodationAccepted: LocalActivityEventDetailsMapper.nonNegativeInteger(accommodation?.accepted),
      accommodationPending: LocalActivityEventDetailsMapper.nonNegativeInteger(accommodation?.pending),
      accommodationCapacityMin: LocalActivityEventDetailsMapper.nonNegativeInteger(accommodation?.capacityMin),
      accommodationCapacityMax: LocalActivityEventDetailsMapper.nonNegativeInteger(accommodation?.capacityMax),
      suppliesAccepted: LocalActivityEventDetailsMapper.nonNegativeInteger(supplies?.accepted),
      suppliesPending: LocalActivityEventDetailsMapper.nonNegativeInteger(supplies?.pending),
      suppliesCapacityMin: LocalActivityEventDetailsMapper.nonNegativeInteger(supplies?.capacityMin),
      suppliesCapacityMax: LocalActivityEventDetailsMapper.nonNegativeInteger(supplies?.capacityMax)
    };
    const table = this.memoryDb.read()[EVENTS_TABLE_NAME];
    let byId: ActivityEventRecordCollection['byId'] | undefined;
    for (const id of this.sourceKeys(table, normalizedOwnerId)) {
      const record = table.byId[id];
      let subEvents: ContractTypes.SubEventDTO[] | undefined;
      record.subEvents?.forEach((item, index) => {
        if (item.id?.trim() !== normalizedSubEventId) return;
        subEvents ??= [...record.subEvents!];
        subEvents[index] = { ...item, ...metrics };
      });
      if (!subEvents) continue;
      byId ??= { ...table.byId };
      byId[id] = { ...record, subEvents };
    }
    if (!byId) return;
    this.writeEventValues(table, byId);
  }

  queryItemsByUser(userId: string, eventId?: string): ActivityEventRecord[] {
    const keys = eventId === undefined ? undefined : this.eventKeys(this.memoryDb.read()[EVENTS_TABLE_NAME], eventId.trim());
    return this.queryUserRecords(userId, keys);
  }

  queryCalendarItemsByUser(userId: string): ActivityEventRecord[] {
    const { items: roots, preferred: storedById } = this.userEventSnapshot(userId);
    const parents = new Map(roots.filter(record => isSlotParentRecord(record)).map(record => [record.id, record]));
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
    return records.map(record => ({
      ...record,
      currentUserMembershipStatus: this.activityMembersRepository.hasAcceptedParticipant('event', record.id, userId)
        ? 'accepted' : 'none'
    }));
  }

  queryInvitationItemsByUser(userId: string, eventId?: string): ActivityEventRecord[] {
    return this.queryItemsByUser(userId, eventId)
      .filter(record => !this.isTrashStatus(record) && this.isInvitationRecordForUser(record, userId));
  }

  queryFeedbackCandidateItemsByUser(userId: string, eventId?: string): ActivityEventRecord[] {
    return this.queryItemsByUser(userId, eventId).filter(record =>
      !this.isTrashStatus(record) && !this.isInvitationRecordForUser(record, userId)
      && this.isAcceptedEventRecord(record, userId));
  }

  queryHostingItemsByUser(userId: string): ActivityEventRecord[] {
    return this.queryUserRecords(userId).filter(record => this.isEventAdminRecord(record, userId));
  }

  private queryEventRecordsByFilter(
    userId: string,
    filter: ActivityEventScopeFilter,
    hostingPublicationFilter: 'all' | 'drafts' = 'all'
  ): ActivityEventRecord[] {
    if (filter === 'trash') return this.queryTrashRecordsByUser(userId);
    if (filter === 'invitations') return this.queryInvitationItemsByUser(userId);
    const items = this.queryUserRecords(userId);
    if (filter === 'watchlist') {
      return items.filter(record => record.watched === true && !this.isTrashStatus(record)
        && this.shouldIncludeExploreRecord(record, userId));
    }
    if (filter === 'my-events' || filter === 'drafts') {
      const draftsOnly = filter === 'drafts' || hostingPublicationFilter === 'drafts';
      return items.filter(record => this.isEventAdminRecord(record, userId) && !this.isTrashStatus(record)
        && (!draftsOnly || this.isDraftStatus(record.status)));
    }
    const { active, pending, invitations, hosting, review } = this.groupUserEvents(userId, items);
    if (filter === 'all') return [...active, ...pending, ...invitations, ...hosting];
    if (filter === 'pending') return [...pending, ...review];
    return active;
  }

  private groupUserEvents(userId: string, items: readonly ActivityEventRecord[]) {
    const active: ActivityEventRecord[] = [];
    const pending: ActivityEventRecord[] = [];
    const invitations: ActivityEventRecord[] = [];
    const hosting: ActivityEventRecord[] = [];
    const review: ActivityEventRecord[] = [];
    items.forEach(record => {
      if (this.isTrashStatus(record)) return;
      const invited = this.isInvitationRecordForUser(record, userId);
      if (invited) invitations.push(record);
      if (this.isEventAdminRecord(record, userId)) {
        hosting.push(record);
        if (this.isPendingReviewStatus(record)) review.push(record);
      } else if (!invited) {
        if (this.eventAcceptedMemberUserIds(record).includes(userId)) {
          (this.isPendingReviewStatus(record) ? pending : active).push(record);
        } else if (this.eventPendingRequestMemberUserIds(record).includes(userId)) {
          pending.push(record);
        }
      }
    });
    return { active, pending, invitations, hosting, review };
  }

  private isPendingReviewStatus(record: ActivityEventRecord): boolean {
    const status = LocalActivityEventDetailsMapper.normalizeEventStatus(record.status);
    return status === 'UR' || status === 'B';
  }

  private isTrashStatus(record: ActivityEventRecord): boolean {
    const status = LocalActivityEventDetailsMapper.normalizeEventStatus(record.status);
    return status === 'T';
  }

  private restoredStatusForRecord(record: ActivityEventRecord): ActivityEventRecord['status'] {
    return LocalActivityEventDetailsMapper.normalizeEventStatus(record.statusBeforeSuppression) === 'DR' ? 'DR' : 'A';
  }

  private isPublishedStatus(status: string | null | undefined): boolean {
    return LocalActivityEventDetailsMapper.normalizeEventStatus(status) === 'A';
  }

  private isDraftStatus(status: string | null | undefined): boolean {
    return LocalActivityEventDetailsMapper.normalizeEventStatus(status) === 'DR';
  }

  private canApplyStageAction(
    action: keyof typeof stageActions,
    stage: ContractTypes.SubEventDTO,
    laterStagesUnused: () => boolean
  ): boolean {
    const status = this.normalizeStageStatus(stage.stageStatus);
    switch (action) {
      case 'start-tournament':
        return status === 'RS' && this.hasStageDatePassed(stage.startAt);
      case 'close-stage':
        return (status === 'A' || status === 'RS') && this.hasStageDatePassed(stage.endAt);
      case 'finalize-stage':
        return status === 'SR';
      case 'reopen-scores':
        return status === 'F' && laterStagesUnused();
      case 'suspend-tournament':
        return status === 'A' && this.isStageInScheduleWindow(stage);
      case 'resume-tournament':
        return status === 'S';
    }
  }

  private stageWithRuntime(ownerId: string, stage: ContractTypes.SubEventDTO): ContractTypes.SubEventDTO {
    const record = this.stageRuntimeRecord(ownerId, stage.id);
    return record
      ? LocalActivityEventsMapper.withSubEventStageRuntime(stage, LocalActivitySubEventStageRuntimeMapper.toState(record))
      : stage;
  }

  private canReopenScores(ownerId: string, stages: readonly ContractTypes.SubEventDTO[], stageIndex: number): boolean {
    for (let i = stageIndex + 1; i < stages.length; i++) {
      if (!this.isGeneratedTournamentStage(stages[i])) continue;
      const stage = this.stageWithRuntime(ownerId, stages[i]);
      const status = this.normalizeStageStatus(stage.stageStatus);
      if (status === 'RS') continue;
      if (status !== 'A' || stage.stageStatusUpdatedAt?.trim() || stage.stageFinalizedAt?.trim()) return false;
    }
    return true;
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

  private isStageInScheduleWindow(stage: ContractTypes.SubEventDTO): boolean {
    const startMs = Date.parse(stage.startAt);
    const endMs = Date.parse(stage.endAt);
    const nowMs = Date.now();
    return Number.isFinite(startMs)
      && Number.isFinite(endMs)
      && startMs <= nowMs
      && nowMs <= endMs;
  }

  private hasStageDatePassed(value: string): boolean {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) && parsed <= Date.now();
  }

  private toStageActionResult(
    sourceId: string,
    stage: ContractTypes.SubEventDTO,
    stageIndex: number,
    action: string,
    autoInviter?: boolean | null
  ): ActivityContracts.ActivityEventStageActionResultDTO {
    return {
      sourceId,
      subEventId: stage.id,
      subEventIndex: stageIndex,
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
      const index = stages.findIndex(stage => stage.id === normalizedSubEventId);
      if (index >= 0) {
        return index;
      }
    }
    if (fallbackIndex == null) return -1;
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
    const distance = view === 'distance' || query.sort === 'distance';
    const calendar = view === 'week' || view === 'month';
    const now = Date.now();
    const scopeFilter = this.activitiesEventScopeFilter(query);
    const filteredRecords = this.queryEventRecordsByFilter(
      normalizedUserId,
      scopeFilter,
      this.activitiesHostingPublicationFilter(query)
    );
    const viewerCoordinates = this.queryUserLocationCoordinates(normalizedUserId);
    const rows = filteredRecords
      .filter(record => (!query.filters?.campaignId || record.campaignId === query.filters.campaignId)
        && (scopeFilter === 'trash' || (this.resolveActivitiesEndTimestamp(record) <= now) === (secondaryFilter === 'past')))
      .map(item => {
        const record = this.withResolvedDistance(item, viewerCoordinates);
        const tuple = this.activitiesSortTuple(this.buildActivitiesCursor(record), distance, secondaryFilter);
        return { record, tuple };
      });
    const cursor = calendar ? null : this.parseActivitiesCursor(query.cursor);
    const after = cursor ? { id: cursor.id, tuple: this.activitiesSortTuple(cursor, distance, secondaryFilter) } : null;
    const { page, next } = this.sortedEventPage(rows, after, calendar ? rows.length : query.pageSize);
    return {
      records: page.map(row => row.record),
      total: rows.length,
      nextCursor: next ? JSON.stringify(this.buildActivitiesCursor(next.record)) : null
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

  queryExploreItems(userId: string, includeTracked = false): ActivityEventRecord[] {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return [];
    }
    return this.exploreRecords(normalizedUserId, includeTracked);
  }

  canExploreEvent(userId: string, eventId: string): boolean {
    const viewer = userId.trim();
    if (!viewer || !eventId) return false;
    const table = this.memoryDb.read()[EVENTS_TABLE_NAME];
    return this.eventKeys(table, eventId).some(key => this.isExploreCandidate(table.byId[key], viewer, true));
  }

  private isExploreCandidate(record: ActivityEventRecord, userId: string, includeTracked: boolean): boolean {
    return !!record && !isGeneratedSlotRecord(record) && this.shouldIncludeExploreRecord(record, userId, includeTracked);
  }

  private exploreRecords(normalizedUserId: string, includeTracked: boolean, keys?: readonly string[]): ActivityEventRecord[] {
    const table = this.memoryDb.read()[EVENTS_TABLE_NAME];
    const byEventId = new Map<string, ActivityEventRecord>();

    for (const id of keys ?? table.ids) {
      const record = table.byId[id];
      if (!this.isExploreCandidate(record, normalizedUserId, includeTracked)) continue;
      const existing = byEventId.get(record.id);
      if (!existing || record.activity >= existing.activity) byEventId.set(record.id, record);
    }

    const project = this.viewerEventProjection(table, normalizedUserId);
    const records: ActivityEventRecord[] = [];
    byEventId.forEach(record => records.push(this.withCurrentUserMembershipStatus(project(record), normalizedUserId)));
    return records;
  }

  queryEventRecordById(userId: string, eventId: string): ActivityEventRecord | null {
    const normalizedEventId = eventId.trim();
    if (!normalizedEventId) {
      return null;
    }
    const table = this.memoryDb.read()[EVENTS_TABLE_NAME];
    const record = this.preferredEventById(table, normalizedEventId);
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
    const project = this.viewerEventProjection(table, userId.trim());
    return this.withResolvedDistance(project(record), viewerCoordinates);
  }

  private canLinkFeedEvent(record: ActivityEventRecord, userId: string): boolean {
    const users = this.memoryDb.read()[USERS_TABLE_NAME].byId;
    return this.isRootActivityRecord(record) && this.isPublishedStatus(record.status)
      && users[record.creatorUserId]?.workspaceGroupId === users[userId]?.workspaceGroupId
      && (this.isEventAdminRecord(record, userId) || this.hasTrackedUserParticipation(record, userId)
        || this.shouldIncludeExploreRecord(record, userId, true));
  }

  private feedEventReference(record: ActivityEventRecord): PhotoFeedEventOption['event'] {
    return {
      id: record.id, title: record.title, organizerId: record.creatorUserId,
      organizerName: record.creatorName, location: record.location ?? ''
    };
  }

  feedEventReferences(userId: string, ids: readonly string[]): Map<string, PhotoFeedEventOption['event']> {
    const table = this.memoryDb.read()[EVENTS_TABLE_NAME];
    const references = new Map<string, PhotoFeedEventOption['event']>();
    for (const id of new Set(ids)) {
      const record = this.preferredEventById(table, id);
      if (record && this.canLinkFeedEvent(record, userId)) references.set(id, this.feedEventReference(record));
    }
    return references;
  }

  queryFeedEventPage(userId: string, query: SharedListQuery) {
    const preferred = this.preferredEventMap(this.memoryDb.read()[EVENTS_TABLE_NAME]);
    const cursor = query.cursor ? preferred.get(query.cursor) : undefined;
    if (query.cursor && (!cursor || !this.canLinkFeedEvent(cursor, userId))) throw new Error('Invalid event cursor.');
    const compare = (a: ActivityEventRecord, b: ActivityEventRecord) =>
      (b.startAtIso ?? '').localeCompare(a.startAtIso ?? '') || a.id.localeCompare(b.id);
    const rows = [...preferred.values()].filter(row => this.canLinkFeedEvent(row, userId)).sort(compare);
    const start = cursor ? partitionPoint(rows, row => compare(row, cursor) <= 0) : 0;
    const size = Math.max(1, Math.min(50, Math.trunc(query.pageSize) || 10));
    const items = rows.slice(start, start + size).map(record => ({
      event: this.feedEventReference(record), imageUrl: record.imageUrl, startAtIso: record.startAtIso
    }));
    return { items, total: rows.length, nextCursor: start + size < rows.length ? items[items.length - 1].event.id : null };
  }

  queryGeneratedTournamentRoomsByParent(parentEventId: string): ActivityEventRecord[] {
    const normalizedParentEventId = parentEventId.trim();
    if (!normalizedParentEventId) {
      return [];
    }
    const table = this.memoryDb.read()[EVENTS_TABLE_NAME];
    return (eventIndex(table).byParent.get(normalizedParentEventId) ?? [])
      .map(id => table.byId[id])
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
    const record = this.preferredEventById(table, normalizedEventId);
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
    const recordsFor = (id: string) => this.eventKeys(table, id)
      .map(key => this.normalizePersistedEventRecord(table.byId[key]))
      .filter(record => record !== null);
    const selected = recordsFor(normalizedEventId);
    const selectedRecord = this.preferredSubEventsDefinitionRecord(selected, userId);
    if (!selectedRecord) {
      return null;
    }
    const parentEventId = isGeneratedSlotRecord(selectedRecord)
      ? `${selectedRecord.parentEventId ?? ''}`.trim() || selectedRecord.id
      : selectedRecord.id;
    const parentRecord = this.preferredSubEventsDefinitionRecord(
      (parentEventId === normalizedEventId ? selected : recordsFor(parentEventId)).filter(item => !isGeneratedSlotRecord(item)),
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
    const joined = (type: AppConstants.ActivityMemberOwnerType, id: string) =>
      this.activityMembersRepository.hasAcceptedParticipant(type, id, normalizedUserId);

    return slots.flatMap(slot => {
      const items = slot.subEventItems ?? [];
      const id = slot.id?.trim() ?? '';
      // A concrete slot has its own roster. A parent's membership only applies to unsplit slots.
      const owner = slot.slotSourceId?.trim() || slot.parentEventId?.trim() || id;
      const selected: ContractTypes.SubEventDTO[] = [];
      const wholeSlot = joined('event', owner) || (owner !== id && joined('event', id))
        || items.some((item, index) => {
          const stage = item.id?.trim() || LocalActivityEventsMapper.fallbackSubEventId(index);
          if (joined('subEvent', stage) || (owner && joined('subEvent', `${owner}:${stage}`))
            || (id && id !== owner && joined('subEvent', `${id}:${stage}`))) {
            if (this.isTournamentSubEvent(item)) return true;
            selected.push(item);
          }
          return this.hasGroupParticipant(owner, stage, item.groupsCount, normalizedUserId);
        });
      if (wholeSlot) return [{ ...slot, subEventItems: [...items] }];
      return selected.length ? [{ ...slot, subEventItems: selected }] : [];
    });
  }

  queryAcceptedEventOwnerIdsByUser(ownerIds: readonly string[], userId: string): Set<string> {
    return this.activityMembersRepository.queryAcceptedOwnerIdsByUserAndOwners('event', ownerIds, userId);
  }

  private hasGroupParticipant(owner: string, stage: string, count: number | null | undefined, userId: string): boolean {
    const joined = (id: string) => this.activityMembersRepository.hasAcceptedParticipant('group', id, userId);
    const generated = (id: string) => joined(this.groupMembershipOwnerId(owner, stage, id)) || joined(id);
    const groups = Number(count);
    if (Number.isFinite(groups)) {
      for (let index = 1; index <= groups; index++) {
        if (generated(`${stage}:group:${index}`) || generated(`${stage}-group-${index}`)) return true;
      }
    }
    return this.manualGroupRecords(owner, stage).some(group => joined(group.groupId));
  }

  private isTournamentSubEvent(item: ContractTypes.SubEventDTO | null | undefined): boolean {
    return Math.max(0, Math.trunc(Number(item?.groupsCount) || 0)) > 0
      || `${item?.tournamentLeaderboardType ?? ''}`.trim() === 'Score'
      || `${item?.tournamentLeaderboardType ?? ''}`.trim() === 'Fifa';
  }

  private preferredSubEventsDefinitionRecord(
    records: readonly NormalizedEvent[],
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

  private subEventsDefinitionRecordScore(record: NormalizedEvent, userId: string): number {
    const slotTemplateCount = record.slotTemplates.length;
    const definitionCount = record.subEventDefinitions.length;
    const runtimeItemCount = record.subEvents?.length ?? 0;
    return (
      (isGeneratedSlotRecord(record) ? -10_000 : 0)
      + (record.userId === userId && record.type === 'hosting' ? 2_000 : 0)
      + (record.creatorUserId === userId ? 1_000 : 0)
      + (record.type === 'hosting' ? 400 : 0)
      + (record.subEventsEnabled === false ? -500 : 100)
      + (record.slotsEnabled === true ? 500 : 0)
      + (slotTemplateCount * 100)
      + (definitionCount * 40)
      + (runtimeItemCount * 10)
      + (LocalActivityEventDetailsMapper.normalizeEventStatus(record.status) === 'A' ? 5 : 0)
    );
  }

  peekKnownItemById(userId: string, itemId: string): ActivityEventRecord | null {
    const normalizedUserId = userId.trim();
    const normalizedItemId = itemId.trim();
    if (!normalizedUserId || !normalizedItemId) {
      return null;
    }
    const keys = this.eventKeys(this.memoryDb.read()[EVENTS_TABLE_NAME], normalizedItemId);
    if (!keys.length) return null;
    // Keep the personal projection ahead of Explore, including watchlist and invitation rules.
    return this.queryUserRecords(normalizedUserId, keys)[0]
      ?? this.exploreRecords(normalizedUserId, false, keys)[0]
      ?? null;
  }

  synchronizeEventMemberProjection(eventId: string): ActivityEventRecord | null {
    const normalizedEventId = eventId.trim();
    if (!normalizedEventId) {
      return null;
    }
    const table = this.memoryDb.read()[EVENTS_TABLE_NAME];
    const keys = this.eventKeys(table, normalizedEventId);
    if (!keys.length) return null;
    this.memoryDb.write(state => this.projectEventMemberships(state, state[ACTIVITY_MEMBERS_TABLE_NAME], keys));
    retainEventIndex(table, this.memoryDb.read()[EVENTS_TABLE_NAME]);
    this.materializeSlotRecords(table.byId[keys[0]].parentEventId || normalizedEventId);
    return this.preferredEventById(this.memoryDb.read()[EVENTS_TABLE_NAME], normalizedEventId) ?? null;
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
    const viewer = this.memoryDb.read()[USERS_TABLE_NAME].byId[normalizedUserId];
    const viewerAffinity = Math.max(0, Math.trunc(Number(viewer?.affinity) || 0));
    const excludedSourceIds = new Set(this.normalizeUserIds(query.excludedSourceIds));
    const followedIds = query.followedOnly
      ? new Set(viewer?.following?.organizerIds) : null;
    const selected = followedIds && query.followedOrganizerIds?.length ? new Set(query.followedOrganizerIds) : null;
    const now = Date.now();
    const rows = this.queryExploreItems(normalizedUserId, query.followedOnly)
      .filter(record => (!followedIds || (followedIds.has(record.creatorUserId)
        && (!selected || selected.has(record.creatorUserId)) && isCurrentFollowedEvent(record, normalizedUserId, now)))
        && !excludedSourceIds.has(record.id)
        && (!query.mode || record.mode === query.mode)
        && (!query.friendsOnly || this.exploreHasFriendGoing(record, normalizedUserId))
        && (!query.openSpotsOnly || !record.full)
        && (!selectedTopic || record.topics?.some(topic => this.normalizeExploreTopic(topic) === selectedTopic)))
      .map(item => {
        const record = this.withResolvedDistance(item, viewerCoordinates);
        return { record, tuple: this.buildEventExploreSortTuple(record, query, viewerAffinity, now) };
      });
    const { page, next } = this.sortedEventPage(rows, this.parseEventExploreCursor(query.cursor), query.limit);
    return {
      records: page.map(({ record, tuple }) => ({ ...record, exploreSortKey: tuple })),
      total: rows.length,
      nextCursor: next ? JSON.stringify({ id: next.record.id, tuple: next.tuple }) : null
    };
  }

  saveEventSnapshot(record: ActivityEventRecord): ActivityEventRecord | null {
    if (!record.id?.trim() || !record.creatorUserId) {
      return null;
    }

    this.memoryDb.write(state => {
      const table = state[EVENTS_TABLE_NAME];
      const nextById = { ...table.byId };
      const ids = this.upsertRecord(table, nextById, record);
      const stale = this.resolvedInvitationKeys(table, record);
      for (const key of stale) delete nextById[key];
      return {
        ...state,
        [EVENTS_TABLE_NAME]: {
          byId: nextById,
          ids: stale.size ? ids.filter(key => !stale.has(key)) : ids
        }
      };
    });
    this.materializeSlotRecords(record.id);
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
    const table = this.memoryDb.read()[EVENTS_TABLE_NAME];
    let byId: ActivityEventRecordCollection['byId'] | undefined;
    for (const recordKey of this.eventKeys(table, normalizedSourceId)) {
      const current = table.byId[recordKey];
      if (!this.isRootActivityRecord(current)) {
        continue;
      }
      const watchingUserIds = new Set(this.normalizeUserIds(current.watchingUserIds));
      if (watched) {
        watchingUserIds.add(normalizedUserId);
      } else {
        watchingUserIds.delete(normalizedUserId);
      }
      const nextWatchingUserIds = [...watchingUserIds];
      const previous = current.watchingUserIds ?? [];
      if (nextWatchingUserIds.length === previous.length && nextWatchingUserIds.every((id, i) => id === previous[i])) {
        continue;
      }
      byId ??= { ...table.byId };
      byId[recordKey] = {
        ...current,
        watchingUserIds: nextWatchingUserIds
      };
    }
    if (byId) this.writeEventValues(table, byId);
    return byId ? this.peekKnownItemById(normalizedUserId, normalizedSourceId) : record;
  }

  private writeEventValues(table: ActivityEventRecordCollection, byId: ActivityEventRecordCollection['byId']): void {
    const updated = { ...table, byId };
    this.memoryDb.write(state => ({ ...state, [EVENTS_TABLE_NAME]: updated }));
    // Watch and resource metrics preserve keys, aliases, parent links and row order.
    retainEventIndex(table, this.memoryDb.read()[EVENTS_TABLE_NAME]);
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
      let nextIds = table.ids;
      const recordKeys = this.resolveStateRecordKeysFromTable(table, normalizedUserId, normalizedSourceId);
      let changed = false;

      for (const recordKey of recordKeys) {
        const current = table.byId[recordKey];
        const currentStatus = LocalActivityEventDetailsMapper.normalizeEventStatus(current.status);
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
        const source = this.eventKeys(table, normalizedSourceId)
          .map(recordKey => table.byId[recordKey])
          .find(record => this.hasTrackedUserParticipation(record, normalizedUserId));
        if (source) {
          const sourceStatus = LocalActivityEventDetailsMapper.normalizeEventStatus(source.status);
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
          nextIds = this.upsertRecord(table, nextById, directRecord);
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
    const member = this.memberForOwner(table, `event:${sourceId}`, userId);
    const suppressed = member?.status === 'deleted' && member.suppressionRootOwnerId === sourceId;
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
      const table = current[ACTIVITY_MEMBERS_TABLE_NAME];
      const members = { ...table, byId: { ...table.byId } };
      this.updateChildRoomMemberships(members, sourceId, userId, true, childRooms);
      return { ...current, [ACTIVITY_MEMBERS_TABLE_NAME]: members };
    });
    return childRooms;
  }

  private updateChildRoomMemberships(
    table: ActivityMembersRecordCollection, sourceId: string, userId: string,
    restore: boolean, rooms: ActivityContracts.ActivityMemberOwnerRef[]
  ): void {
    const groupPrefix = `group:${sourceId}:`;
    const subEventPrefix = `subEvent:${sourceId}:`;
    for (const key of Object.keys(table.idsByOwnerKey)) {
      if (!key.startsWith(groupPrefix) && !key.startsWith(subEventPrefix)) continue;
      const row = this.memberForOwner(table, key, userId);
      if (!row || (restore
        ? row.status !== 'deleted' || row.suppressionRootOwnerId !== sourceId
        : row.status !== 'accepted')) continue;
      table.byId[row.id] = {
        ...row, status: restore ? 'accepted' : 'deleted', suppressionRootOwnerId: restore ? undefined : sourceId
      };
      rooms.push({ ownerType: row.ownerType, ownerId: row.ownerId });
    }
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
      let nextIds = table.ids;
      const recordKeys = this.resolveStateRecordKeysFromTable(table, userId, sourceId);
      let changed = false;

      for (const recordKey of recordKeys) {
        const current = table.byId[recordKey];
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
      for (const id of this.eventKeys(table, normalizedSourceId)) {
        const current = table.byId[id];
        if (LocalActivityEventDetailsMapper.normalizeEventStatus(current.status) !== 'UR') {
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

  applyStageAction(request: ActivityContracts.ActivityEventStageActionRequestDTO): LocalStageActionResult | null {
    const normalizedUserId = request.userId.trim();
    const normalizedSourceId = request.sourceId.trim();
    const normalizedSlotSourceId = `${request.slotSourceId ?? ''}`.trim();
    const runtimeOwnerId = normalizedSlotSourceId || normalizedSourceId;
    const action = request.action.trim() as keyof typeof stageActions;
    if (!normalizedUserId || !normalizedSourceId || !Object.hasOwn(stageActions, action)) {
      return null;
    }
    let result: LocalStageActionResult | null = null;
    const table = this.memoryDb.read()[EVENTS_TABLE_NAME];
    this.memoryDb.write(state => {
      const preferred = this.preferredEventById(table, normalizedSourceId);
      if (!preferred || !this.isEventAdminRecord(preferred, normalizedUserId)) {
        return state;
      }
      const generated = !!normalizedSlotSourceId || !preferred.subEvents?.length;
      const stages = normalizedSlotSourceId
        ? this.generatedSlotSubEvents(table, preferred, normalizedSlotSourceId)
        : LocalActivityEventsMapper.tournamentStages(preferred);
      const index = this.resolveStageIndex(stages, request.subEventId, request.subEventIndex);
      if (index < 0) return state;
      const stage = this.stageWithRuntime(runtimeOwnerId, stages[index]);
      if (!this.canApplyStageAction(action, stage, () => this.canReopenScores(runtimeOwnerId, stages, index))) {
        result = this.toStageActionResult(runtimeOwnerId, stage, index, action, preferred.autoInviter);
        return state;
      }
      const starting = action === 'start-tournament';
      const [status, defaultReason] = stageActions[action];
      const reason = request.reason?.trim() || defaultReason;
      const nextStatus = action === 'resume-tournament' && !this.hasStageDatePassed(stage.endAt) ? 'A' : status;
      const nowIso = new Date().toISOString();
      const change = {
        stageStatus: nextStatus,
        stageStatusReason: reason,
        stageStatusUpdatedAt: nowIso,
        stageFinalizedAt: nextStatus === 'F' ? nowIso : null,
        stageFinalizedByUserId: nextStatus === 'F' ? normalizedUserId : null,
        stageResultRevision: this.nextStageResultRevision(stage, nextStatus)
      };
      result = {
        ...this.toStageActionResult(runtimeOwnerId, { ...stage, ...change }, index, action, starting ? false : preferred.autoInviter),
        appliedEvent: { ...preferred, subEvents: stages }
      };
      if (generated && !starting) return state;

      const byId = { ...table.byId };
      for (const id of this.eventKeys(table, normalizedSourceId)) {
        const current = table.byId[id];
        const copy = { ...current };
        if (!generated) {
          const subEvents = this.cloneSubEvents(current.subEvents) ?? [];
          const localIndex = this.resolveStageIndex(subEvents, stage.id, index);
          if (localIndex < 0) continue;
          subEvents[localIndex] = { ...subEvents[localIndex], ...change };
          copy.subEvents = subEvents;
          copy.currentStage = tournamentCurrentStageFromSubEvents(subEvents);
        }
        if (starting) {
          copy.autoInviter = false;
          if (!normalizedSlotSourceId && index === 0) copy.visibility = 'Invitation only';
        }
        byId[id] = copy;
      }
      return { ...state, [EVENTS_TABLE_NAME]: { ...table, byId } };
    });
    const updated = this.memoryDb.read()[EVENTS_TABLE_NAME];
    if (updated !== table) retainEventIndex(table, updated);
    return result;
  }

  private generatedSlotSubEvents(
    table: ActivityEventRecordCollection,
    parent: ActivityEventRecord,
    slotId: string
  ): ContractTypes.SubEventDTO[] {
    const key = this.eventKeys(table, slotId).find(id => table.byId[id].parentEventId === parent.id);
    const slot = key ? table.byId[key] : undefined;
    if (slot?.subEvents?.length) {
      return LocalActivityEventsMapper.tournamentStages({ ...slot, subEvents: ActivityEventDetailDTO.normalizeSubEvents(slot.subEvents) });
    }
    // generatedSlotSourceId appends the ISO instant after the template ID, which can include colons.
    const instant = slotId.match(/:(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z)$/)?.[1];
    const start = UiDateUtils.parseDate(instant);
    const date = start ? UiDateUtils.toIsoDate(start) : null;
    const query: ActivityEventSubEventsQueryDTO = {
      userId: '', eventId: parent.id, order: 'upcoming', view: 'day', anchorDate: date, rangeStart: date, rangeEnd: date
    };
    return LocalActivityEventsMapper.toSubEventsSlots(parent.id, slot ?? parent, query, slotId)[0]?.subEventItems ?? [];
  }

  private tournamentStage(ownerId: string, stageId: string, eventId = '') {
    const table = this.memoryDb.read()[EVENTS_TABLE_NAME];
    const parentId = eventId && eventId !== ownerId ? eventId : ActivityResourceBuilder.authorizationEventId(ownerId);
    let record = this.preferredEventBySource(table, ownerId);
    let stages = this.runtimeSubEvents(record);
    let stage = stages.find(item => item.id?.trim() === stageId);
    // A generated slot may have runtime data before it has a persisted event or stage.
    if (!stage && parentId !== ownerId) {
      record = this.preferredEventBySource(table, parentId);
      stages = this.runtimeSubEvents(record);
      stage = stages.find(item => item.id?.trim() === stageId);
    }
    return stage;
  }

  querySubEventLeaderboard(eventId: string, subEventId: string): ContractTypes.SubEventLeaderboardState | null {
    const normalizedEventId = eventId.trim();
    const normalizedSubEventId = subEventId.trim();
    if (!normalizedEventId || !normalizedSubEventId) {
      return null;
    }
    const stage = this.tournamentStage(normalizedEventId, normalizedSubEventId);
    if (!stage) {
      return null;
    }
    const leaderboardType = stage.tournamentLeaderboardType === 'Fifa' ? 'Fifa' : 'Score';
    const membersTable = this.memoryDb.read()[ACTIVITY_MEMBERS_TABLE_NAME];
    const groups = this.stageGroupsForDisplay(normalizedEventId, stage).map(group => {
      const groupId = group.id;
      const groupMemberRecords = this.groupMemberRecordsFromTable(
        membersTable,
        normalizedEventId,
        normalizedSubEventId,
        groupId
      );
      const members: ContractTypes.SubEventLeaderboardMember[] = [];
      const terminal = new Map<string, TerminalMember>();
      for (const member of groupMemberRecords) {
        if (member.status === 'accepted') {
          members.push({ id: member.userId, name: member.name.trim() || '-----' });
        } else if (member.status === 'disqualified' || member.status === 'removed') {
          terminal.set(member.userId, {
            memberName: member.name.trim() || member.userId,
            participantState: member.status === 'disqualified' ? 'DQ' : 'R'
          });
        }
      }
      const memberCount = Math.max(members.length, 2, Math.trunc(Number(group.capacityMax) || 4));
      const advancePerGroup = Math.max(1, Math.trunc(Number(stage.tournamentAdvancePerGroup) || 1));
      for (let memberIndex = members.length; memberIndex < memberCount; memberIndex += 1) {
        members.push({ id: `${groupId}-member-${memberIndex + 1}`, name: '-----' });
      }
      const key = this.leaderboardGroupKey(normalizedEventId, normalizedSubEventId, groupId);
      const scoreEntries = this.localScoreEntriesByGroupKey.get(key) ?? [];
      const fifaMatches = Array.from(this.localFifaMatchesByGroupKey.get(key)?.values() ?? [], match => ({ ...match }));
      const scoreRows = this.localScoreRows(members, scoreEntries, terminal);
      const fifaRows = this.localFifaRows(members, fifaMatches, terminal);
      // Standings display results against removed players. Advancement excludes those matches.
      let ranking = leaderboardType === 'Score' ? scoreRows : fifaRows;
      if (leaderboardType === 'Fifa' && terminal.size) ranking = this.localFifaRows(members, fifaMatches, new Map());
      return {
        groupId,
        title: group.name,
        memberCount,
        advancePerGroup,
        advancingMemberIds: ranking.filter(row => row.participantState === 'A' && row.memberId)
          .slice(0, advancePerGroup).map(row => row.memberId),
        members,
        scoreEntries: scoreEntries.map(entry => ({ ...entry })),
        fifaMatches,
        scoreRows,
        fifaRows
      };
    });
    return {
      eventId: normalizedEventId,
      subEventId: normalizedSubEventId,
      title: stage.name.trim(),
      leaderboardType,
      groups
    };
  }

  queryAcceptedTournamentStageMemberUserIds(ownerId: string, stage: ContractTypes.SubEventDTO): string[] | null {
    const groups = this.stageGroupsForDisplay(ownerId, stage);
    // An unassigned stage uses the event roster. Empty assigned groups have no audience.
    if (!groups.length) return null;
    const table = this.memoryDb.read()[ACTIVITY_MEMBERS_TABLE_NAME];
    const accepted = new Set<string>();
    for (const group of groups) {
      for (const member of this.groupMemberRecordsFromTable(table, ownerId, stage.id, group.id)) {
        if (member.status === 'accepted' && member.userId.trim()) accepted.add(member.userId.trim());
      }
    }
    return [...accepted];
  }

  queryTournamentGroups(query: ContractTypes.EventTournamentGroupsQueryDTO): ContractTypes.EventTournamentGroupsStateDTO | null {
    const normalizedUserId = `${query.userId ?? ''}`.trim();
    const normalizedEventId = `${query.eventId ?? ''}`.trim();
    if (!normalizedUserId || !normalizedEventId) {
      return null;
    }
    const record = this.preferredEventById(this.memoryDb.read()[EVENTS_TABLE_NAME], normalizedEventId) ?? null;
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
    const stage = this.tournamentStage(ownerSourceId, normalizedStageId, normalizedEventId);
    if (!stage) {
      return [];
    }
    const stageRuntime = this.stageRuntimeRecord(ownerSourceId, normalizedStageId);
    const membersTable = this.memoryDb.read()[ACTIVITY_MEMBERS_TABLE_NAME];
    return this.stageGroupsForDisplay(ownerSourceId, stage)
      .map(group => this.tournamentGroupDto(
        `${query.userId ?? ''}`.trim(),
        ownerSourceId,
        stage,
        group,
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
      leaderboard: this.querySubEventLeaderboard(query.slotId?.trim() || eventId, stageId)
    };
  }

  queryTournamentStagePending(ownerSourceId: string, stageId: string): number {
    return this.queryTournamentStageGroups({ eventId: ownerSourceId, stageId }).reduce((stageTotal, group) => {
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
    const parentSourceId = ActivityResourceBuilder.authorizationEventId(normalizedOwnerSourceId);
    const state = this.memoryDb.read();
    const table = state[EVENTS_TABLE_NAME];
    const keys = this.sourceKeys(table, parentSourceId);
    if (!keys.length) return;

    const runtimeTable = state[ACTIVITY_SUB_EVENT_STAGE_RUNTIME_TABLE_NAME];
    const slotPrefix = `${parentSourceId}:slot:`;
    let groupsPending = this.queryTournamentStagePending(parentSourceId, normalizedStageId);
    if (normalizedOwnerSourceId !== parentSourceId) {
      groupsPending += this.queryTournamentStagePending(normalizedOwnerSourceId, normalizedStageId);
    }
    for (const owner of Object.keys(runtimeTable.idsByOwnerKey)) {
      if (owner === normalizedOwnerSourceId || !owner.startsWith(slotPrefix)) continue;
      if (this.stageRuntimeRecord(owner, normalizedStageId)) {
        groupsPending += this.queryTournamentStagePending(owner, normalizedStageId);
      }
    }

    let byId: ActivityEventRecordCollection['byId'] | undefined;
    for (const key of keys) {
      const record = table.byId[key];
      let stageFound = false;
      let activity = 0;
      const subEvents = (record.subEvents ?? []).map(item => {
        if (item.id?.trim() === normalizedStageId) {
          stageFound = true;
          activity += groupsPending;
          return { ...item, groupsPending };
        }
        activity += LocalActivityEventDetailsMapper.nonNegativeInteger(item.groupsPending);
        return item;
      });
      if (!stageFound) continue;
      byId ??= { ...table.byId };
      byId[key] = { ...record, subEvents, activity };
    }
    if (byId) this.writeEventValues(table, byId);
  }

  private tournamentGroupTarget(actorUserId: string, eventId: string, ownerSourceId: string) {
    const state = this.memoryDb.read();
    const table = state[EVENTS_TABLE_NAME];
    const owner = this.preferredEventBySource(table, ownerSourceId);
    const isSlot = Boolean(eventId && eventId !== ownerSourceId);
    const parent = isSlot ? this.preferredEventBySource(table, eventId) : owner;
    const definitionRecord = owner ?? parent;
    const users = state[USERS_TABLE_NAME].byId;
    // Match the server for persisted slots and slots that only have a generated source ID.
    const matchesParent = !isSlot || (owner
      ? owner.parentEventId === eventId && parent
        && users[owner.creatorUserId]?.workspaceGroupId === users[parent.creatorUserId]?.workspaceGroupId
      : ownerSourceId.startsWith(`${eventId}:slot:`));
    const canManage = Boolean(matchesParent && parent && this.isEventAdminRecord(parent, actorUserId));
    return { definitionRecord, canManage };
  }

  saveTournamentGroup(request: ContractTypes.EventTournamentGroupUpsertRequestDTO): ContractTypes.EventTournamentGroupsStateDTO | null {
    const actorUserId = `${request.actorUserId ?? ''}`.trim();
    const eventId = `${request.eventId ?? ''}`.trim();
    const ownerSourceId = `${request.slotId ?? ''}`.trim() || eventId;
    const subEventId = `${request.subEventId ?? ''}`.trim();
    const name = `${request.name ?? ''}`.trim();
    if (!actorUserId || !ownerSourceId || !subEventId || !name) {
      return null;
    }
    const { definitionRecord, canManage } = this.tournamentGroupTarget(actorUserId, eventId, ownerSourceId);
    if (!canManage || !definitionRecord) {
      return this.buildTournamentGroupsState(actorUserId, ownerSourceId, definitionRecord);
    }

    const groupId = `${request.groupId ?? ''}`.trim();
    const capacityMin = Math.max(0, Math.trunc(Number(request.capacityMin) || 0));
    const capacityMax = Math.max(capacityMin, Math.trunc(Number(request.capacityMax) || capacityMin));
    const stages = this.runtimeSubEvents(definitionRecord);
    const stage = stages.find(item => item.id === subEventId) ?? null;
    this.memoryDb.write(state => {
      const groupsTable = state[ACTIVITY_SUB_EVENT_GROUPS_TABLE_NAME];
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
      const nextGroupsTable = upsertOwnerCollection(groupsTable, record);
      const nextStageRuntimeTable = this.upsertStageRuntimeGroupsCountCollection(
        state[ACTIVITY_SUB_EVENT_STAGE_RUNTIME_TABLE_NAME],
        nextGroupsTable,
        ownerSourceId,
        subEventId,
        stage,
        nowMs,
        nowIso
      );
      return {
        ...state,
        [ACTIVITY_SUB_EVENT_GROUPS_TABLE_NAME]: nextGroupsTable,
        [ACTIVITY_SUB_EVENT_STAGE_RUNTIME_TABLE_NAME]: nextStageRuntimeTable
      };
    });
    return this.buildTournamentGroupsState(actorUserId, ownerSourceId, definitionRecord, stages);
  }

  deleteTournamentGroup(request: ContractTypes.EventTournamentGroupDeleteRequestDTO): ContractTypes.EventTournamentGroupsStateDTO | null {
    const actorUserId = `${request.actorUserId ?? ''}`.trim();
    const eventId = `${request.eventId ?? ''}`.trim();
    const ownerSourceId = `${request.slotId ?? ''}`.trim() || eventId;
    const subEventId = `${request.subEventId ?? ''}`.trim();
    const groupId = `${request.groupId ?? ''}`.trim();
    const { definitionRecord, canManage } = this.tournamentGroupTarget(actorUserId, eventId, ownerSourceId);
    const recordId = this.manualGroupRecordId(ownerSourceId, subEventId, groupId);
    const existing = this.memoryDb.read()[ACTIVITY_SUB_EVENT_GROUPS_TABLE_NAME].byId[recordId];
    if (!canManage || !definitionRecord || !subEventId || !groupId || !existing || existing.status === 'D') {
      return this.buildTournamentGroupsState(actorUserId, ownerSourceId, definitionRecord);
    }

    const stages = this.runtimeSubEvents(definitionRecord);
    const stage = stages.find(item => item.id === subEventId) ?? null;
    this.memoryDb.write(state => {
      const groupsTable = state[ACTIVITY_SUB_EVENT_GROUPS_TABLE_NAME];
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const nextGroupsTable = upsertOwnerCollection(groupsTable, {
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
    return this.buildTournamentGroupsState(actorUserId, ownerSourceId, definitionRecord, stages);
  }

  markTournamentGroupsDeletedByParentSubEventIds(parentEventId: string, subEventIds: readonly string[]): number {
    const selection = subEventDeletionSelection(parentEventId, subEventIds);
    if (!selection) return 0;
    const { normalizedParentEventId, normalizedSubEventIds, nowMs, nowIso } = selection;
    let changedCount = 0;
    this.memoryDb.write(state => {
      const table = state[ACTIVITY_SUB_EVENT_GROUPS_TABLE_NAME];
      const runtimes = state[ACTIVITY_SUB_EVENT_STAGE_RUNTIME_TABLE_NAME];
      let byId = table.byId;
      // The service retires the stage runtimes before asking us to retire their groups.
      for (const owner of Object.keys(runtimes.idsByOwnerKey)) {
        if (owner !== normalizedParentEventId && !owner.startsWith(`${normalizedParentEventId}:`)) continue;
        for (const stageId of normalizedSubEventIds) {
          const ownerKey = this.manualGroupOwnerId(owner, stageId);
          for (const id of table.idsByOwnerKey[ownerKey] ?? []) {
            const record = byId[id];
            if (record?.ownerId !== ownerKey || record.status?.trim() === 'D') continue;
            if (byId === table.byId) byId = { ...byId };
            byId[id] = { ...record, status: 'D', updatedMs: nowMs, updatedAtIso: nowIso };
            const key = this.leaderboardGroupKey(owner, stageId, record.groupId);
            this.localScoreEntriesByGroupKey.delete(key);
            this.localFifaMatchesByGroupKey.delete(key);
            changedCount += 1;
          }
        }
      }
      return changedCount ? { ...state, [ACTIVITY_SUB_EVENT_GROUPS_TABLE_NAME]: { ...table, byId } } : state;
    });
    return changedCount;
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
      const pairKey = JSON.stringify(ActivityUtils.compareCodeUnits(homeMemberId, awayMemberId) < 0
        ? [homeMemberId, awayMemberId] : [awayMemberId, homeMemberId]);
      const matches = this.localFifaMatchesByGroupKey.get(key) ?? new Map<string, ContractTypes.SubEventLeaderboardFifaMatch>();
      const nextMatch: ContractTypes.SubEventLeaderboardFifaMatch = {
        id: matches.get(pairKey)?.id ?? `local-fifa-${Date.now()}-${secureRandomUuid()}`,
        stageId: subEventId,
        groupId,
        homeMemberId,
        awayMemberId,
        homeScore: Math.max(0, Math.trunc(Number(request.homeScore) || 0)),
        awayScore: Math.max(0, Math.trunc(Number(request.awayScore) || 0)),
        note: `${request.note ?? ''}`.trim(),
        createdAtMs: Date.now()
      };
      matches.set(pairKey, nextMatch);
      this.localFifaMatchesByGroupKey.set(key, matches);
      return this.querySubEventLeaderboard(eventId, subEventId);
    }

    const memberId = `${request.memberId ?? ''}`.trim();
    if (!memberId || request.scoreValue === null || request.scoreValue === undefined) {
      return this.querySubEventLeaderboard(eventId, subEventId);
    }
    const scoreEntries = this.localScoreEntriesByGroupKey.get(key) ?? [];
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

    const initialTable = this.memoryDb.read()[EVENTS_TABLE_NAME];
    const preferredRecord = this.preferredEventById(initialTable, normalizedSourceId);
    if (!preferredRecord || this.organizerHidden(normalizedUserId, preferredRecord.creatorUserId)) {
      return null;
    }
    const acceptedStatus = accepted && !approvalRequested;

    const idsToJoin = normalizedSlotSourceId && normalizedSlotSourceId !== normalizedSourceId
      ? [normalizedSourceId, normalizedSlotSourceId] : [normalizedSourceId];
    this.memoryDb.write(state => {
      const eventTable = state[EVENTS_TABLE_NAME];
      const usersTable = state[USERS_TABLE_NAME];
      const members = state[ACTIVITY_MEMBERS_TABLE_NAME];
      const nextMembersTable = { ...members, byId: { ...members.byId } };

      for (const joinedId of idsToJoin) {
        const key = this.eventKeys(eventTable, joinedId)[0];
        if (key === undefined) continue;
        const current = eventTable.byId[key];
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

      return this.projectEventMemberships(state, nextMembersTable, this.relatedKeys(eventTable, idsToJoin));
    });

    retainEventIndex(initialTable, this.memoryDb.read()[EVENTS_TABLE_NAME]);
    this.materializeSlotRecords(preferredRecord.parentEventId || normalizedSourceId);
    const refreshed = this.preferredEventById(this.memoryDb.read()[EVENTS_TABLE_NAME], normalizedSlotSourceId || normalizedSourceId)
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
    const initialTable = this.memoryDb.read()[EVENTS_TABLE_NAME];
    const preferredRecord = this.preferredEventById(initialTable, normalizedSourceId);
    if (!preferredRecord) {
      return null;
    }
    const rooms = new Map<string, ActivityEventRecord>();
    const childRooms: ActivityContracts.ActivityMemberOwnerRef[] = [];
    const joined = preferredRecord.acceptedMemberUserIds?.includes(normalizedUserId)
      && !this.isEventAdminRecord(preferredRecord, normalizedUserId);
    if (joined) this.trashItem(normalizedUserId, normalizedSourceId);
    const before = this.memoryDb.read()[EVENTS_TABLE_NAME];
    this.memoryDb.write(state => {
      const eventTable = state[EVENTS_TABLE_NAME];
      const members = state[ACTIVITY_MEMBERS_TABLE_NAME];
      const nextMembersTable = { ...members, byId: { ...members.byId } };
      const idsToLeave = this.membershipRemovalEventIds(
        eventTable, members, normalizedUserId, normalizedSourceId, normalizedSlotSourceId
      );
      const nowIso = new Date().toISOString();
      for (const eventId of idsToLeave) {
        const member = this.memberForOwner(members, `event:${eventId}`, normalizedUserId);
        if (!member) continue;
        nextMembersTable.byId[member.id] = {
          ...member,
          ...(joined && eventId === normalizedSourceId ? { suppressionRootOwnerId: eventId } : {}),
          status: 'deleted', pendingSource: null, requestKind: null, updatedAtIso: nowIso
        };
      }
      if (joined) {
        this.updateChildRoomMemberships(nextMembersTable, normalizedSourceId, normalizedUserId, false, childRooms);
      }

      return this.projectEventMemberships(state, nextMembersTable, this.relatedKeys(eventTable, idsToLeave), (current, updated) => {
        if (current.id !== normalizedSourceId && current.generated && current.eventType === 'tournament-room'
            && current.acceptedMemberUserIds?.includes(normalizedUserId) && !updated.acceptedMemberUserIds?.includes(normalizedUserId)) {
          rooms.set(current.id, updated);
        }
      });
    });

    retainEventIndex(before, this.memoryDb.read()[EVENTS_TABLE_NAME]);
    this.materializeSlotRecords(preferredRecord.parentEventId || normalizedSourceId);
    const refreshed = this.preferredEventById(this.memoryDb.read()[EVENTS_TABLE_NAME], normalizedSourceId)
      ?? preferredRecord;
    return { record: this.buildMembershipProjectionRecord(normalizedUserId, refreshed), rooms: [...rooms.values()], childRooms };
  }

  isItemTrashed(userId: string, sourceId: string): boolean {
    const record = this.findItem(userId, sourceId);
    return !!record && this.isTrashStatus(record);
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
    const snapshot = this.userEventSnapshot(normalizedUserId);
    const now = Date.now();
    const groups = this.groupUserEvents(normalizedUserId,
      snapshot.items.filter(record => this.resolveActivitiesEndTimestamp(record) > now));
    const invitations = groups.invitations.length;
    const hostingItems = groups.hosting;
    const pending = groups.pending.length + groups.review.length;
    const active = groups.active.length;
    const hosting = hostingItems.length;
    const all = new Set([...groups.active, ...groups.pending, ...groups.invitations, ...hostingItems]
      .map(record => record.id)).size;
    const watchlist = snapshot.items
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
        drafts: hostingItems.filter(record => LocalActivityEventDetailsMapper.normalizeEventStatus(record.status) === 'DR').length,
        watchlist,
        trash: this.queryTrashRecordsByUser(normalizedUserId, snapshot).length
      }
    };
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
    return [...new Set(this.eventKeys(table, normalizedSourceId))].filter(key => {
      const record = table.byId[key];
      return this.isEventAdminRecord(record, normalizedUserId) || record.userId === normalizedUserId;
    });
  }

  private findItem(
    userId: string,
    sourceId: string
  ): ActivityEventRecord | null {
    const normalizedUserId = userId.trim();
    const normalizedSourceId = sourceId.trim();
    if (!normalizedUserId || !normalizedSourceId) {
      return null;
    }
    const table = this.memoryDb.read()[EVENTS_TABLE_NAME];
    // A participant can have a personal trash copy while the host stays active.
    const personal = table.byId[`${normalizedUserId}:events:${normalizedSourceId}`]
      ?? table.byId[`${normalizedUserId}:invitations:${normalizedSourceId}`]
      ?? table.byId[`${normalizedUserId}:hosting:${normalizedSourceId}`];
    if (personal?.id === normalizedSourceId && personal.userId === normalizedUserId) return personal;

    const key = this.eventKeys(table, normalizedSourceId).find(id => {
      const record = table.byId[id];
      return record.userId === normalizedUserId || this.isEventAdminRecord(record, normalizedUserId)
        || this.hasTrackedUserParticipation(record, normalizedUserId);
    });
    return key ? table.byId[key] : null;
  }

  private queryUserRecords(userId: string, keys?: readonly string[]): ActivityEventRecord[] {
    return this.userEventSnapshot(userId, keys).items;
  }

  private userEventSnapshot(userId: string, keys?: readonly string[]) {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId || this.isSetupRequiredDemoProfile(normalizedUserId)) {
      return { items: [], preferred: new Map<string, ActivityEventRecord>() };
    }
    const table = this.memoryDb.read()[EVENTS_TABLE_NAME];
    const direct: ActivityEventRecord[] = [];
    const preferredRecordByEventId = this.preferredEventMap(table, keys, record => {
      if (record.userId === normalizedUserId && this.isRootActivityRecord(record)) direct.push(record);
    });
    const project = this.viewerEventProjection(table, normalizedUserId);
    const directRecords = direct
      .filter(record => this.shouldIncludeUserDirectRecord(record, normalizedUserId, preferredRecordByEventId.get(record.id)!))
      .map(project);
    const directIds = new Set(directRecords.map(record => record.id));
    const membership: ActivityEventRecord[] = [];
    const watchlist: ActivityEventRecord[] = [];
    preferredRecordByEventId.forEach(record => {
      if (directIds.has(record.id) || !this.isRootActivityRecord(record) || this.isTrashStatus(record)) return;
      const member = record.creatorUserId !== normalizedUserId && this.hasTrackedUserParticipation(record, normalizedUserId);
      if (!member && (!this.isWatchedByUser(record, normalizedUserId)
        || !this.shouldIncludeExploreRecord(record, normalizedUserId))) return;
      const resolved = project(record);
      (member ? membership : watchlist).push(this.buildMembershipProjectionRecord(normalizedUserId, resolved));
    });
    return { items: [...directRecords, ...membership, ...watchlist], preferred: preferredRecordByEventId };
  }

  private queryTrashRecordsByUser(userId: string, snapshot = this.userEventSnapshot(userId)): ActivityEventRecord[] {
    const normalizedUserId = userId.trim();
    const table = this.memoryDb.read()[EVENTS_TABLE_NAME];
    const trashedDirectRecords = snapshot.items.filter(record => this.isTrashStatus(record));
    const trashIds = new Set(trashedDirectRecords.map(record => record.id));
    const deletedMembershipRecords = [...snapshot.preferred.values()]
      .filter(record => record.creatorUserId !== normalizedUserId)
      .filter(record => !isGeneratedSlotRecord(record))
      .filter(record => !this.isTrashStatus(record))
      .filter(record => !trashIds.has(record.id))
      .filter(record => this.hasDeletedEventMembership(record, normalizedUserId))
      .map(record => this.buildMembershipProjectionRecord(normalizedUserId, this.withResolvedSlotContext(record, table)));
    return [...trashedDirectRecords, ...deletedMembershipRecords];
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
    const membership = this.activityMembersRepository.eventMembership(record.id.trim(), userId);
    const member = membership?.status === 'pending' ? membership : undefined;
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
    preferredRecord: ActivityEventRecord
  ): boolean {
    return this.isTrashStatus(record) || this.isInvitationRecordForUser(record, userId)
      || this.isEventAdminRecord(record, userId) || this.hasTrackedUserParticipation(preferredRecord, userId);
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
      && this.memberForOwner(this.memoryDb.read()[ACTIVITY_MEMBERS_TABLE_NAME], `event:${record.id.trim()}`, normalizedUserId)?.status === 'deleted';
  }

  private isSetupRequiredDemoProfile(userId: string): boolean {
    const user = this.memoryDb.read()[USERS_TABLE_NAME].byId[userId];
    return user ? UserProfileState.isEmptyOnboardingProfile(user) : false;
  }

  eventKeys(table: ActivityEventRecordCollection, id: string): readonly string[] {
    return eventIndex(table).byEvent.get(id) ?? [];
  }

  private relatedKeys(table: ActivityEventRecordCollection, ids: readonly string[]): string[] {
    const { byEvent, order } = eventIndex(table);
    return ids.flatMap(id => byEvent.get(id) ?? []).sort((a, b) => order.get(a)! - order.get(b)!);
  }

  private sourceKeys(table: ActivityEventRecordCollection, id: string): readonly string[] {
    const keys = this.eventKeys(table, id);
    const { aliases, order } = eventIndex(table);
    const extra = aliases.get(id);
    return extra ? [...keys, ...extra].sort((a, b) => order.get(a)! - order.get(b)!) : keys;
  }

  private preferredEventById(table: ActivityEventRecordCollection, id: string): ActivityEventRecord | undefined {
    return this.computePreferredEventRecords(table, this.eventKeys(table, id))[0];
  }

  private preferredEventBySource(table: ActivityEventRecordCollection, id: string): ActivityEventRecord | null {
    const aliases = eventIndex(table).aliases.get(id);
    if (!aliases) return this.preferredEventById(table, id) ?? null;
    // The winning copy may no longer carry the alias. Resolve all copies of
    // the candidate events before testing their chosen source.
    const ids = new Set(aliases.map(key => table.byId[key].id));
    ids.add(id);
    return this.computePreferredEventRecords(table, this.relatedKeys(table, [...ids]))
      .find(record => record.id === id || sourceAlias(record) === id) ?? null;
  }

  private computePreferredEventRecords(table: ActivityEventRecordCollection, keys: readonly string[] = table.ids): ActivityEventRecord[] {
    return [...this.preferredEventMap(table, keys).values()];
  }

  private preferredEventMap(
    table: ActivityEventRecordCollection,
    keys: readonly string[] = table.ids,
    collect?: (record: ActivityEventRecord) => void
  ): Map<string, ActivityEventRecord> {
    const preferredRecordByEventId = new Map<string, ActivityEventRecord>();

    for (const id of keys) {
      const record = this.normalizePersistedEventRecord(table.byId[id]);
      if (!record) {
        continue;
      }
      collect?.(record);
      const current = preferredRecordByEventId.get(record.id);
      if (!current || this.shouldPreferRecord(record, current)) {
        preferredRecordByEventId.set(record.id, record);
      }
    }

    return preferredRecordByEventId;
  }

  private shouldPreferRecord(next: ActivityEventRecord, current: ActivityEventRecord): boolean {
    const nextActive = LocalActivityEventDetailsMapper.normalizeEventStatus(next.status) === 'A';
    const currentActive = LocalActivityEventDetailsMapper.normalizeEventStatus(current.status) === 'A';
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
    return ActivityUtils.normalizeLocationCoordinates(user?.locationCoordinates);
  }

  private withResolvedDistance(
    record: ActivityEventRecord,
    viewerCoordinates: LocationCoordinates | null
  ): ActivityEventRecord {
    if (!viewerCoordinates) return record;
    const eventCoordinates = ActivityUtils.normalizeLocationCoordinates(record.locationCoordinates);
    const distance = ActivityUtils.distanceMeters(viewerCoordinates, eventCoordinates ?? undefined);
    if (distance === null) return record;
    return { ...record, distanceKm: Math.round(Math.round(distance) / 100) / 10 };
  }

  private sortedEventPage(
    rows: { record: ActivityEventRecord; tuple: EventSortTuple }[],
    cursor: EventPageCursor | null,
    pageSize: number
  ) {
    rows.sort((a, b) => this.compareEventOrder(a.tuple, b.tuple) || a.record.id.localeCompare(b.record.id));
    const start = cursor ? partitionPoint(rows, row =>
      (this.compareEventOrder(row.tuple, cursor.tuple) || row.record.id.localeCompare(cursor.id)) <= 0) : 0;
    const limit = Math.max(1, Math.trunc(Number(pageSize) || 10));
    const page = !start && limit >= rows.length ? rows : rows.slice(start, start + limit);
    return { page, next: start + limit < rows.length ? page[page.length - 1] : null };
  }

  private activitiesSortTuple(
    { distanceMeters, startAtMs, boost }: ActivityEventActivitiesCursor,
    distance: boolean,
    filter: ContractTypes.ActivitiesSecondaryFilter
  ): EventSortTuple {
    const rank = filter === 'relevant' ? -boost : 0;
    if (distance) return [distanceMeters, rank, -startAtMs, 0];
    const day = this.dayOrderValue(startAtMs);
    return [filter === 'past' ? -day : day, rank, filter === 'recent' ? startAtMs : -startAtMs, 0];
  }

  private buildActivitiesCursor(record: ActivityEventRecord): ActivityEventActivitiesCursor {
    return {
      id: record.id,
      distanceMeters: this.distanceOrderValue(record),
      boost: this.boostOrderValue(record),
      startAtMs: this.timestampOrderValue(record)
    };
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
        || !Number.isFinite(new Date(parsed.startAtMs!).getTime())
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
    return UiDateUtils.toSortableDate(record.startAtIso);
  }

  private timestampOrderValue(record: ActivityEventRecord): number {
    // UiDateUtils sorts an absent date as Infinity, which a JSON cursor cannot represent.
    const start = UiDateUtils.toSortableDate(record.startAtIso);
    return Number.isFinite(start) ? start : 0;
  }

  private dayOrderValue(timestamp: number): number {
    return timestamp === 0 ? 0 : UiDateUtils.dateOnly(new Date(timestamp)).getTime();
  }

  private parseEventExploreCursor(value: string | null | undefined): EventPageCursor | null {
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
        tuple: [tuple[0], tuple[1], tuple[2], tuple[3]]
      };
    } catch {
      return null;
    }
  }

  private buildEventExploreSortTuple(
    record: ActivityEventRecord,
    query: ActivityEventExploreQuery,
    viewerAffinity: number,
    now: number
  ): EventSortTuple {
    const startAtMs = this.timestampOrderValue(record);
    const endAtMs = this.resolveActivitiesEndTimestamp(record);
    const distanceMeters = this.distanceOrderValue(record);
    const ratingValue = -Math.round(clampNumber(Number(record.rating) || 0, 0, 10) * 100);
    const affinityDistance = Math.abs(this.affinityOrderValue(record) - viewerAffinity);
    const boostAffinityRank = this.boostAffinityRank(record, affinityDistance);
    const isPast = endAtMs < now ? 1 : 0;
    const pastPriority = isPast === 1 ? 0 : 1;

    if (query.view === 'distance') {
      if (query.order === 'past-events') {
        return [distanceMeters, pastPriority, -startAtMs, affinityDistance];
      }
      if (query.order === 'top-rated') {
        return [distanceMeters, isPast, ratingValue, startAtMs];
      }
      if (query.order === 'most-relevant') {
        return [distanceMeters, isPast, boostAffinityRank, startAtMs];
      }
      return [distanceMeters, isPast, startAtMs, affinityDistance];
    }

    const dayKey = this.dayOrderValue(startAtMs);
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

  private compareEventOrder(
    left: EventSortTuple,
    right: EventSortTuple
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

  private slotParentFull(slots: readonly ContractTypes.EventSlotOccurrenceDTO[]): boolean {
    return slots.every(slot => this.directRecordFull(slot.acceptedMembers, slot.capacityTotal));
  }

  private directRecordFull(acceptedMembers: unknown, capacityTotal: unknown): boolean {
    const normalizedCapacityTotal = Math.max(0, Math.trunc(Number(capacityTotal) || 0));
    return normalizedCapacityTotal > 0
      && Math.max(0, Math.trunc(Number(acceptedMembers) || 0)) >= normalizedCapacityTotal;
  }

  private normalizeExploreTopic(value: string | null | undefined): string {
    return ActivityUtils.normalizeText(`${value ?? ''}`.replace(/^#+\s*/, '').trim());
  }

  private organizerHidden(viewerId: string, organizerId: string): boolean {
    const users = this.memoryDb.read()[USERS_TABLE_NAME].byId;
    return !!users[viewerId] && !!users[organizerId] && personalBlockBetween(users[viewerId], users[organizerId]);
  }

  private shouldIncludeExploreRecord(record: ActivityEventRecord, activeUserId: string, includeTracked = false): boolean {
    const users = this.memoryDb.read()[USERS_TABLE_NAME].byId;
    if (users[record.creatorUserId]?.workspaceGroupId !== users[activeUserId]?.workspaceGroupId
      || this.organizerHidden(activeUserId, record.creatorUserId)) return false;
    if (!this.isPublishedStatus(record.status) || (!includeTracked && this.isInvitationRecordForUser(record, activeUserId))) {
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
    const member = this.activityMembersRepository.eventMembership(record.id.trim(), normalizedUserId);
    const currentUserMembershipStatus = member?.status === 'accepted'
      ? 'accepted'
      : member?.status === 'pending'
        ? (LocalActivityMembersBuilder.isInvitationMember(member) ? 'invited' : 'pending')
        : 'none';
    return {
      ...record,
      currentUserMembershipStatus
    };
  }

  private viewerEventProjection(table: ActivityEventRecordCollection, userId: string) {
    const payments = this.memoryDb.read()[USERS_TABLE_NAME].byId[userId]?.affiliatePayments;
    let refundable: Set<string> | undefined;
    if (payments) {
      for (const payment of Object.values(payments)) {
        if (payment.eventRefundEligible === true && payment.sourceId && payment.refunded < payment.gross) {
          (refundable ??= new Set()).add(payment.sourceId);
        }
      }
    }
    return (record: ActivityEventRecord): ActivityEventRecord => ({
      ...this.withResolvedSlotContext(record, table),
      watched: this.isWatchedByUser(record, userId),
      canCancelForFullRefund: refundable?.has(record.id) ?? false
    });
  }

  private isWatchedByUser(record: ActivityEventRecord, viewerUserId: string): boolean {
    const normalizedUserId = viewerUserId.trim();
    return !!normalizedUserId && this.normalizeUserIds(record.watchingUserIds).includes(normalizedUserId);
  }

  private upsertRecord(
    table: ActivityEventRecordCollection,
    byId: Record<string, ActivityEventRecord>,
    record: ActivityEventRecord
  ): string[] {
    const key = `${record.userId}:${record.type}:${record.id}`;
    byId[key] = record;
    return eventIndex(table).order.has(key) ? table.ids : [...table.ids, key];
  }

  private resolvedInvitationKeys(table: ActivityEventRecordCollection, record: ActivityEventRecord): Set<string> {
    const stale = new Set<string>();
    if (record.type === 'invitations') return stale;
    let resolved: Set<string> | undefined;
    for (const key of this.eventKeys(table, record.id)) {
      const current = table.byId[key];
      if (current.type !== 'invitations' || this.isTrashStatus(current)) continue;
      if (!resolved) {
        resolved = new Set([
          ...this.eventAcceptedMemberUserIds(record),
          ...this.eventPendingRequestMemberUserIds(record)
        ]);
        for (const id of this.eventInvitedMemberUserIds(record)) resolved.delete(id);
      }
      if (resolved.has(current.userId)) stale.add(key);
    }
    return stale;
  }

  private normalizePersistedEventRecord(record: ActivityEventRecord | null | undefined): NormalizedEvent | null {
    if (!record) {
      return null;
    }
    const normalized = {
      ...record,
      acceptedMembers: LocalActivityEventDetailsMapper.nonNegativeInteger(record.acceptedMembers),
      pendingMembers: LocalActivityEventDetailsMapper.nonNegativeInteger(record.pendingMembers),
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
      topics: LocalActivityEventDetailsMapper.normalizeTopics(record.topics ?? []),
      subEventsEnabled: record.subEventsEnabled !== false,
      subEventDefinitions: ActivityEventDetailDTO.normalizeSubEventDefinitions(record.subEventDefinitions ?? []),
      subEvents: this.cloneSubEvents(record.subEvents)
    };
    return {
      ...normalized,
      full: normalized.full === true || (isSlotParentRecord(normalized)
        ? this.slotParentFull(normalized.upcomingSlots)
        : this.directRecordFull(normalized.acceptedMembers, normalized.capacityTotal))
    };
  }

  private memberForOwner(table: ActivityMembersRecordCollection, ownerKey: string, userId: string): ActivityMemberRecord | undefined {
    const direct = table.byId[`${ownerKey}:${userId}`];
    if (direct?.ownerKey === ownerKey && direct.userId === userId) return direct;
    // Seeded and imported memberships may use independent record IDs.
    const legacy = table.idsByOwnerKey[ownerKey]?.find(key => table.byId[key]?.userId === userId);
    return legacy ? table.byId[legacy] : undefined;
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
    const ownerKey = `event:${normalizedEventId}`;
    const existing = this.memberForOwner(table, ownerKey, normalizedUserId);
    const id = existing?.id ?? `${ownerKey}:${normalizedUserId}`;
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
      eventVipInvitation: vipInvitation,
      eventVipAcceptedAtIso: vipInvitation ? existing.eventVipAcceptedAtIso || nowIso : null,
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
    if (!existing) {
      table.ids = [...table.ids, id];
      table.idsByOwnerKey = {
        ...table.idsByOwnerKey,
        [ownerKey]: [...(table.idsByOwnerKey[ownerKey] ?? []), id]
      };
    }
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
    const parentIds = new Set<string>();
    for (const id of explicitIds) {
      const key = this.eventKeys(table, id)[0];
      const record = key === undefined ? undefined : table.byId[key];
      const parentId = record && isGeneratedSlotRecord(record)
        ? `${record.parentEventId ?? ''}`.trim()
        : id;
      if (parentId) {
        parentIds.add(parentId);
      }
    }
    const idsToLeave = new Set<string>(explicitIds);
    const { byParent } = eventIndex(table);
    // A membership can outlive its generated slot. Match its owner key even without a current event.
    const prefixes = [...parentIds].map(id => `event:${id}:slot:`);
    for (const key of Object.keys(membersTable.idsByOwnerKey)) {
      if (!prefixes.some(prefix => key.startsWith(prefix))) continue;
      const member = this.memberForOwner(membersTable, key, normalizedUserId);
      if (member && member.status !== 'deleted') idsToLeave.add(member.ownerId);
    }
    for (const parentId of parentIds) {
      idsToLeave.add(parentId);
      for (const key of byParent.get(parentId) ?? []) {
        const { id } = table.byId[key];
        if (this.memberForOwner(membersTable, `event:${id}`, normalizedUserId)) idsToLeave.add(id);
      }
    }
    return [...idsToLeave];
  }

  // All owner copies of one event share a membership bucket. Project it once
  // per write and apply each copy's own capacity when updating that record.
  private projectEventMemberships(
    state: WorkspaceMemorySchema,
    table: ActivityMembersRecordCollection,
    keys: readonly string[],
    onUpdate?: (previous: ActivityEventRecord, updated: ActivityEventRecord) => void
  ): WorkspaceMemorySchema {
    const events = state[EVENTS_TABLE_NAME];
    const byId = { ...events.byId };
    const projections = new Map<string, ReturnType<typeof LocalActivityMembersBuilder.eventMembership>>();
    const affected = keys.map(key => {
      const record = events.byId[key];
      let members = projections.get(record.id);
      if (!members) {
        members = LocalActivityMembersBuilder.eventMembership(table, record.id);
        projections.set(record.id, members);
      }
      const capacityTotal = Math.max(members.acceptedMembers, record.capacityTotal);
      const updated = {
        ...record, ...members, capacityTotal,
        full: this.directRecordFull(members.acceptedMembers, capacityTotal)
      };
      byId[key] = updated;
      onUpdate?.(record, updated);
      return updated;
    });
    return {
      ...state,
      [ACTIVITY_MEMBERS_TABLE_NAME]: table,
      [CONTACTS_TABLE_NAME]: syncEventChatRequests(state[CONTACTS_TABLE_NAME], affected, table),
      [EVENTS_TABLE_NAME]: { ...events, byId }
    };
  }

  private eventAcceptedMemberUserIds(record: ActivityEventRecord): string[] {
    const projected = this.normalizeUserIds(record.acceptedMemberUserIds);
    return projected.length > 0 ? projected : this.eventMemberUserIdsByPredicate(
      this.memoryDb.read()[ACTIVITY_MEMBERS_TABLE_NAME], record.id, member => member.status === 'accepted'
    );
  }

  private eventInvitedMemberUserIds(record: ActivityEventRecord): string[] {
    const projected = this.normalizeUserIds(record.invitedMemberUserIds);
    if (projected.length > 0) {
      return projected;
    }
    const table = this.memoryDb.read()[ACTIVITY_MEMBERS_TABLE_NAME];
    return this.eventMemberUserIdsByPredicate(table, record.id, member =>
      member.status === 'pending' && LocalActivityMembersBuilder.isInvitationMember(member)
    );
  }

  private eventPendingRequestMemberUserIds(record: ActivityEventRecord): string[] {
    const projected = this.normalizeUserIds(record.pendingRequestMemberUserIds);
    if (projected.length > 0) {
      return projected;
    }
    const table = this.memoryDb.read()[ACTIVITY_MEMBERS_TABLE_NAME];
    return this.eventMemberUserIdsByPredicate(table, record.id, member =>
      member.status === 'pending' && !LocalActivityMembersBuilder.isInvitationMember(member)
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

  private eventMemberUserIdsByPredicate(
    table: ActivityMembersRecordCollection,
    eventId: string,
    predicate: (member: ActivityMemberRecord) => boolean
  ): string[] {
    const normalizedEventId = eventId.trim();
    if (!normalizedEventId) {
      return [];
    }
    const userIds = new Set<string>();
    for (const id of table.idsByOwnerKey[`event:${normalizedEventId}`] ?? []) {
      const row = table.byId[id];
      if (!row || !predicate(row)) continue;
      const userId = row.userId?.trim();
      if (userId) userIds.add(userId);
    }
    return [...userIds];
  }

  private normalizeUserIds(userIds: readonly string[] | null | undefined): string[] {
    if (!Array.isArray(userIds)) {
      return [];
    }
    return Array.from(new Set(userIds
      .map(userId => `${userId ?? ''}`.trim())
      .filter(userId => userId.length > 0)));
  }

  private cloneSubEvents(items: readonly ContractTypes.SubEventDTO[] | undefined): ContractTypes.SubEventDTO[] | undefined {
    if (!Array.isArray(items)) {
      return undefined;
    }
    return ActivityEventDetailDTO.normalizeSubEvents(items);
  }

  private runtimeSubEvents(record: ActivityEventRecord | null | undefined): TournamentStage[] {
    if (record?.mode === 'Mingle') {
      const config = record.mingleConfiguration;
      if (!config) return [];
      const session = this.memoryDb.read()[MINGLE_SESSIONS_TABLE_NAME].byId[record.id];
      const rounds = new Map(session?.rounds.map(round => [round.roundNumber, round]));
      const initialStart = Date.parse(record.startAtIso ?? '');
      const count = LocalActivityEventsMapper.stageGroupCounter(record.capacityMax);
      return Array.from({ length: config.plannedRounds }, (_, index): TournamentStage => {
        const number = index + 1;
        const round = rounds.get(number);
        const offset = index * (config.roundDurationMinutes + config.breakDurationMinutes);
        const start = round ? Date.parse(round.startedAtIso) : initialStart + offset * 60_000;
        const end = start + config.roundDurationMinutes * 60_000;
        const stage: TournamentStage = {
          id: `mingle-round-${number}`, name: `Round ${number}`, description: '',
          eventId: record.id, mingleTables: round?.tables ?? [],
          startAt: round?.startedAtIso ?? (Number.isFinite(start) ? new Date(start).toISOString() : ''),
          endAt: round?.completedAtIso ?? (Number.isFinite(end) ? new Date(end).toISOString() : ''),
          location: record.location, optional: false, capacityMin: 2, capacityMax: record.capacityMax ?? 0,
          tournamentGroupCapacityMin: 2, tournamentGroupCapacityMax: config.groupSize,
          membersAccepted: round?.tables.reduce((sum, table) => sum + table.memberUserIds.length, 0) ?? 0,
          membersPending: 0, carsPending: 0, accommodationPending: 0, suppliesPending: 0,
          stageStatus: round?.completedAtIso ? 'F' : round ? 'A' : 'RS',
          stageFinalizedAt: round?.completedAtIso ?? null,
          slotStartOffsetMinutes: offset,
          slotDurationMinutes: config.roundDurationMinutes
        };
        stage.groupsCount = count(stage);
        return stage;
      });
    }
    return record ? LocalActivityEventsMapper.tournamentStages(record) : [];
  }

  private buildTournamentGroupsState(
    userId: string,
    eventId: string,
    record: ActivityEventRecord | null,
    subEvents = this.runtimeSubEvents(record)
  ): ContractTypes.EventTournamentGroupsStateDTO | null {
    if (!record) return null;
    const membersTable = this.memoryDb.read()[ACTIVITY_MEMBERS_TABLE_NAME];
    const stages = subEvents
      .map((stage, index) => ({ stage, index }))
      .filter(entry => this.isGeneratedTournamentStage(entry.stage))
      .map(({ stage, index }) => this.tournamentStageDto(
        userId,
        eventId,
        stage,
        index,
        membersTable
      ));
    return {
      eventId,
      title: `${record.title ?? ''}`.trim(),
      subtitle: `${record.subtitle ?? record.timeframe ?? ''}`.trim(),
      canManage: this.isEventAdminRecord(record, userId),
      stages
    };
  }

  private tournamentStageDto(
    userId: string,
    ownerSourceId: string,
    stage: TournamentStage,
    index: number,
    membersTable: ActivityMembersRecordCollection
  ): ContractTypes.EventTournamentStageDTO {
    const subEventId = stage.id;
    const stageRuntime = this.stageRuntimeRecord(ownerSourceId, subEventId);
    return {
      subEventId,
      title: stage.name || `Stage ${index + 1}`,
      description: stage.description,
      location: stage.location?.trim() ?? '',
      startAt: stage.startAt,
      endAt: stage.endAt,
      stageNumber: index + 1,
      stageStatus: `${stage.stageStatus ?? ''}`.trim(),
      leaderboardType: stage.tournamentLeaderboardType === 'Fifa' ? 'Fifa' : 'Score',
      advancePerGroup: Math.max(0, Math.trunc(Number(stage.tournamentAdvancePerGroup) || 0)),
      groups: this.stageGroupsForDisplay(ownerSourceId, stage)
        .map(group => this.tournamentGroupDto(
          userId,
          ownerSourceId,
          stage,
          group,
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
    stageRuntime: ActivitySubEventStageRuntimeRecord | null,
    membersTable: ActivityMembersRecordCollection
  ): ContractTypes.EventTournamentGroupDTO {
    const capacityMin = Math.max(0, Math.trunc(Number(group.capacityMin) || 0));
    const capacityMax = Math.max(capacityMin, Math.trunc(Number(group.capacityMax) || capacityMin));
    const memberOwnerId = this.groupMembershipOwnerId(ownerSourceId, stage.id, group.id);
    const members = this.groupMemberRecordsFromTable(membersTable, ownerSourceId, stage.id, group.id);
    let membersAccepted = 0;
    let membersPending = 0;
    let viewerAccepted = false;
    for (const member of members) {
      if (member.status === 'accepted') {
        membersAccepted++;
        if (member.userId === userId) viewerAccepted = true;
      } else if (member.status === 'pending') {
        membersPending++;
      }
    }
    return {
      id: group.id,
      name: group.name,
      source: group.source === 'manual' ? 'manual' : 'generated',
      capacityMin,
      capacityMax,
      membersAccepted,
      membersPending,
      memberOwnerType: 'group',
      memberOwnerId,
      viewerAccepted,
      resourceMetricsByType: this.groupResourceMetrics(stageRuntime, group.id)
    };
  }

  private groupMemberRecordsFromTable(
    table: ActivityMembersRecordCollection,
    eventId: string,
    subEventId: string,
    groupId: string
  ): ActivityMemberRecord[] {
    const normalizedEventId = eventId.trim();
    const normalizedSubEventId = subEventId?.trim();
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
    const table = this.memoryDb.read()[ACTIVITY_SUB_EVENT_STAGE_RUNTIME_TABLE_NAME];
    const record = table.byId[LocalActivitySubEventStageRuntimeMapper.recordId({ ownerId, subEventId })];
    return record && !LocalActivitySubEventStageRuntimeMapper.isDeleted(record) ? record : null;
  }

  private groupResourceMetrics(
    runtime: ActivitySubEventStageRuntimeRecord | null,
    groupId: string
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

  private stageGroupsForDisplay(ownerSourceId: string, stage: TournamentStage): ContractTypes.SubEventGroupDTO[] {
    const stageId = stage.id;
    const generated = stage.mingleTables
      ? stage.mingleTables.map(table => ({
          id: `${stage.eventId}:${stageId}:table:${table.tableNumber}`,
          name: `Table ${table.tableNumber}`,
          capacityMin: 2,
          capacityMax: stage.tournamentGroupCapacityMax,
          source: 'generated' as const
        }))
      : this.localGeneratedGroups(stage);
    const manual = this.manualGroupRecords(ownerSourceId, stageId)
      .sort((left, right) => left.createdMs - right.createdMs || left.groupId.localeCompare(right.groupId))
      .map(record => this.manualGroupToDto(record))
      .filter((group): group is ContractTypes.SubEventGroupDTO => Boolean(group));
    return manual.length ? [...generated, ...manual] : generated;
  }

  private nextTournamentGroupId(
    ownerSourceId: string,
    subEventId: string,
    table: ActivitySubEventGroupsRecordCollection
  ): string {
    const prefix = `${this.manualGroupOwnerId(ownerSourceId, subEventId)}:manual-group:`;
    const existing = this.manualGroupRecords(ownerSourceId, subEventId, table);
    let index = existing.length + 1;
    const used = new Set(existing.map(record => record.groupId));
    while (used.has(prefix + index)) {
      index += 1;
    }
    return `${prefix}${index}`;
  }

  private manualGroupRecordId(ownerSourceId: string, subEventId: string, groupId: string): string {
    return `${this.manualGroupOwnerId(ownerSourceId, subEventId)}:${groupId.trim()}`;
  }

  private manualGroupOwnerId(ownerSourceId: string, subEventId: string): string {
    const owner = `${ownerSourceId ?? ''}`.trim();
    const stage = `${subEventId ?? ''}`.trim();
    return owner && stage ? `${owner}:${stage}` : '';
  }

  private manualGroupRecords(
    ownerSourceId: string,
    subEventId: string,
    sourceTable?: ActivitySubEventGroupsRecordCollection
  ): ActivitySubEventGroupRecord[] {
    const table = sourceTable ?? this.memoryDb.read()[ACTIVITY_SUB_EVENT_GROUPS_TABLE_NAME];
    const ownerKey = this.manualGroupOwnerId(ownerSourceId, subEventId);
    if (!ownerKey) {
      return [];
    }
    return (table.idsByOwnerKey[ownerKey] ?? [])
      .map(id => table.byId[id])
      .filter(record => record?.ownerId === ownerKey && record.status?.trim() !== 'D');
  }

  private manualGroupToDto(record: ActivitySubEventGroupRecord): ContractTypes.SubEventGroupDTO | null {
    if (!record.groupId.trim()) {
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

  private upsertStageRuntimeGroupsCountCollection(
    table: ActivitySubEventStageRuntimeRecordCollection,
    groupsTable: ActivitySubEventGroupsRecordCollection,
    ownerSourceId: string,
    subEventId: string,
    stage: ContractTypes.SubEventDTO | null,
    nowMs: number,
    nowIso: string
  ): ActivitySubEventStageRuntimeRecordCollection {
    const id = `${ownerSourceId.trim()}:${subEventId.trim()}`;
    const existing = table.byId[id] ?? null;
    const groupsCount = (stage?.groupsCount ?? 0)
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
    return upsertOwnerCollection(table, record);
  }

  private syncStageRuntimeGroupCountsForDefinitions(parentEventId: string): void {
    const normalizedParentId = parentEventId.trim();
    this.memoryDb.write(state => {
      const runtimeTable = state[ACTIVITY_SUB_EVENT_STAGE_RUNTIME_TABLE_NAME];
      const groupsTable = state[ACTIVITY_SUB_EVENT_GROUPS_TABLE_NAME];
      let byId = runtimeTable.byId;
      let counts: Map<string, number> | undefined;
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      for (const owner of Object.keys(runtimeTable.idsByOwnerKey)) {
        if (owner !== normalizedParentId && !owner.startsWith(`${normalizedParentId}:`)) continue;
        if (!counts) {
          const parent = this.preferredEventById(state[EVENTS_TABLE_NAME], normalizedParentId);
          const stages = this.runtimeSubEvents(parent);
          counts = new Map(stages.map(stage => [stage.id.trim(), LocalActivityEventDetailsMapper.nonNegativeInteger(stage.groupsCount)]));
        }
        for (const id of runtimeTable.idsByOwnerKey[owner]) {
          const record = byId[id];
          if (!record || LocalActivitySubEventStageRuntimeMapper.isDeleted(record)) continue;
          const generated = counts.get(record.subEventId);
          if (generated === undefined) continue;
          const groupsCount = generated + this.manualGroupRecords(owner, record.subEventId, groupsTable).length;
          if (record.groupsCount === groupsCount) continue;
          if (byId === runtimeTable.byId) byId = { ...byId };
          byId[id] = { ...record, groupsCount, updatedMs: nowMs, updatedAtIso: nowIso };
        }
      }
      return byId === runtimeTable.byId
        ? state
        : { ...state, [ACTIVITY_SUB_EVENT_STAGE_RUNTIME_TABLE_NAME]: { ...runtimeTable, byId } };
    });
  }

  private leaderboardGroupKey(eventId: string, subEventId: string, groupId: string): string {
    return `${eventId.trim()}::${subEventId.trim()}::${groupId.trim()}`;
  }

  private localScoreRows(
    members: readonly ContractTypes.SubEventLeaderboardMember[],
    entries: readonly ContractTypes.SubEventLeaderboardScoreEntry[],
    terminal: ReadonlyMap<string, TerminalMember>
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
      if (!row) {
        const former = terminal.get(entry.memberId);
        if (!former) continue;
        row = { memberId: entry.memberId, ...former, total: 0, updates: 0, positionLabel: '' };
        rows.set(entry.memberId, row);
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
    return this.assignPositions(sorted);
  }

  private localFifaRows(
    members: readonly ContractTypes.SubEventLeaderboardMember[],
    matches: readonly ContractTypes.SubEventLeaderboardFifaMatch[],
    terminal: ReadonlyMap<string, TerminalMember>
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
    const player = (id: string) => {
      const row = rows.get(id);
      if (row) return row;
      const former = terminal.get(id);
      if (!former) return;
      const added = this.localTerminalFifaRow(id, former);
      rows.set(id, added);
      return added;
    };
    for (const match of matches) {
      const home = player(match.homeMemberId);
      const away = player(match.awayMemberId);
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
    return this.assignPositions(sorted);
  }

  private assignPositions<T extends ContractTypes.SubEventLeaderboardScoreStandingRow | ContractTypes.SubEventLeaderboardFifaStandingRow>(
    rows: T[]
  ): T[] {
    let activePosition = 0;
    for (const row of rows) {
      row.positionLabel = row.participantState === 'A' ? String(++activePosition) : row.participantState;
    }
    return rows;
  }

  private localTerminalFifaRow(
    memberId: string,
    former: TerminalMember
  ): ContractTypes.SubEventLeaderboardFifaStandingRow {
    return {
      memberId,
      ...former,
      points: 0,
      played: 0,
      wins: 0,
      draws: 0,
      losses: 0,
      goalsFor: 0,
      goalsAgainst: 0,
      goalDiff: 0,
      positionLabel: ''
    };
  }

  private localGeneratedGroups(stage: ContractTypes.SubEventDTO): ContractTypes.SubEventGroupDTO[] {
    const groupCount = stage.groupsCount ?? 0;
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

  private isGeneratedTournamentStage(item: ContractTypes.SubEventDTO): boolean {
    return !item.optional
      && (
        (item.tournamentGroupCapacityMin ?? 0) > 0
        || (item.tournamentGroupCapacityMax ?? 0) > 0
        || item.tournamentLeaderboardType === 'Score'
        || item.tournamentLeaderboardType === 'Fifa'
      );
  }

  private isSlotOf(record: ActivityEventRecord, parentId: string): boolean {
    // Tournament chat rooms share the parent link with scheduled occurrences.
    return record.parentEventId === parentId && record.eventType !== 'tournament-room';
  }

  private materializeSlotRecords(parentId: string): void {
    const table = this.memoryDb.read()[EVENTS_TABLE_NAME];
    const { slotParents, byParent, order } = eventIndex(table);
    if (!slotParents.has(parentId)) return;
    const parent = this.preferredEventById(table, parentId);
    if (!parent || !isSlotParentRecord(parent)) return;

    const generated = this.buildGeneratedSlotRecordsForParent(parent, table);
    const desired = new Map(generated.map(record => [record.id, record]));
    const stale = new Set<string>();
    for (const key of byParent.get(parent.id) ?? []) {
      const current = table.byId[key];
      if (!this.isSlotOf(current, parent.id)) continue;
      const record = desired.get(current.id);
      if (!record || key !== `${record.userId}:${record.type}:${record.id}`) stale.add(key);
    }
    const updates = new Map<string, ActivityEventRecord>();
    for (const record of generated) {
      const key = `${record.userId}:${record.type}:${record.id}`;
      const current = table.byId[key];
      if (!current || JSON.stringify(current) !== JSON.stringify(record)) updates.set(key, record);
    }
    if (!stale.size && !updates.size) return;

    const byId = { ...table.byId };
    for (const key of stale) delete byId[key];
    const ids = stale.size ? table.ids.filter(key => !stale.has(key)) : [...table.ids];
    updates.forEach((record, key) => {
      byId[key] = record;
      if (!order.has(key)) ids.push(key);
    });
    this.memoryDb.write(state => ({ ...state, [EVENTS_TABLE_NAME]: { byId, ids } }));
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

    const membersTable = this.memoryDb.read()[ACTIVITY_MEMBERS_TABLE_NAME];
    return mapEventSlots(parent, parentStart, parentEnd, { start: horizonStart, end: horizonEnd },
      (template, start, end, definitions) =>
        this.buildGeneratedSlotRecord(parent, table, membersTable, template, start, end, definitions));
  }

  private withResolvedSlotContext(record: ActivityEventRecord, table: ActivityEventRecordCollection): ActivityEventRecord {
    if (!isSlotParentRecord(record)) {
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
    const membersTable = this.memoryDb.read()[ACTIVITY_MEMBERS_TABLE_NAME];
    const adminIds = this.normalizeUserIds(parent.adminIds);
    return (eventIndex(table).byParent.get(parentEventId) ?? [])
      .map(id => table.byId[id])
      .filter(record => this.isSlotOf(record, parentEventId))
      .filter(record => !this.isTrashStatus(record))
      .filter(record => this.generatedSlotFitsParentRange(record, parent))
      .filter(record => new Date(record.endAtIso).getTime() >= nowMs)
      .sort((left, right) => new Date(left.startAtIso).getTime() - new Date(right.startAtIso).getTime())
      .map(record => {
        const members = LocalActivityMembersBuilder.eventMemberSets(membersTable, record.id);
        // Persisted occurrences can also carry IDs from the server.
        this.normalizeUserIds(record.acceptedMemberUserIds).forEach(id => members.accepted.add(id));
        this.normalizeUserIds(record.pendingMemberUserIds).forEach(id => members.pending.add(id));
        return {
          id: record.id,
          parentEventId,
          slotTemplateId: record.slotTemplateId ?? '',
          title: record.title,
          timeframe: record.timeframe,
          startAtIso: record.startAtIso,
          endAtIso: record.endAtIso,
          ...this.slotOccupancy(members, adminIds, record, record.subEventDefinitions, record.capacityTotal)
        };
      });
  }

  // Like Go slotOccurrence, count parent admins once and exclude them from pending totals.
  private slotOccupancy(
    members: ReturnType<typeof LocalActivityMembersBuilder.eventMemberSets>,
    adminIds: string[],
    existing: ActivityEventRecord | null,
    definitions: readonly ActivityContracts.SubEventDefinitionDTO[] | undefined,
    capacity: number
  ) {
    const { accepted, pending, invited, requests } = members;
    adminIds.forEach(id => accepted.add(id));
    const hasPendingIds = pending.size > 0;
    for (const id of pending) {
      if (!accepted.has(id)) continue;
      pending.delete(id);
      invited.delete(id);
      requests.delete(id);
    }
    const acceptedMembers = accepted.size || Math.max(0, Math.trunc(Number(existing?.acceptedMembers) || 0));
    const pendingMembers = hasPendingIds ? pending.size : Math.max(0, Math.trunc(Number(existing?.pendingMembers) || 0));
    let limit = 0;
    for (const item of ActivityEventDetailDTO.normalizeSubEventDefinitions(definitions ?? [])) {
      const max = Math.trunc(Number(item.capacityMax));
      if (!item.optional && max > 0 && (!limit || max < limit)) limit = max;
    }
    return {
      capacityTotal: Math.max(acceptedMembers, limit || Math.trunc(Number(capacity) || 0)),
      acceptedMembers,
      pendingMembers
    };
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

  private isRootActivityRecord(record: ActivityEventRecord | null | undefined): boolean {
    return Boolean(record)
      && !isGeneratedSlotRecord(record)
      && record?.eventType !== 'tournament-room';
  }

  private parseEventDate(value: string | null | undefined): Date | null {
    if (!value?.trim()) {
      return null;
    }
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

}
