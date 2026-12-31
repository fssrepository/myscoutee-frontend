import { secureRandomUuid } from '@fssrepository/myscoutee-base/app/shared/core/common/secure-random';
import { UiDateUtils } from '@fssrepository/myscoutee-components';
import { AppUtils } from '@fssrepository/myscoutee-base/app/shared/core/base/app-utils';
import { ActivityResourceBuilder } from '../../../../base/builders';
import type { UserDto } from '../../../../contracts/accounts/workspace-user.interface';
import type {
  ActivityMemberDTO,
  ActivityMemberInvolvementDTO,
  ActivityMemberOwnerRef,
  ActivityInviteCandidatesQuery
} from '../../../../contracts/common/activity.interface';
import type {
  ActivityMemberRecord,
  ActivityMembersRecordCollection,
  ActivitySubEventStageRuntimeRecord,
  ActivitySubEventResourceRecord
} from '../../entity/common/activity.entity';

import type * as AppDTOs from '../../../../contracts';
export interface LocalActivityInviteCandidateRecord {
  user: UserDto;
  metAtIso: string;
  metWhere: string;
  userRateAffinity: number;
}

export class LocalActivityInviteCandidatesMapper {
  static toEntry(
    query: ActivityInviteCandidatesQuery,
    candidate: LocalActivityInviteCandidateRecord
  ): ActivityMemberDTO {
    const user = candidate.user;
    const rowKey = `${query.owner.sourceType}:${query.owner.ownerId}`;
    return {
      id: `${rowKey}:${user.id}`,
      userId: user.id,
      name: user.name,
      initials: user.initials,
      gender: user.gender,
      city: user.city,
      statusText: user.statusText,
      role: query.owner.isAdmin && user.id === query.activeUserId ? 'Admin' : 'Member',
      status: 'pending',
      pendingSource: 'admin',
      requestKind: 'invite',
      invitedByActiveUser: true,
      metAtIso: candidate.metAtIso,
      actionAtIso: candidate.metAtIso,
      metWhere: candidate.metWhere,
      avatarUrl: AppUtils.firstImageUrl(user.images),
      profile: user
    };
  }

  static toEntries(
    query: ActivityInviteCandidatesQuery,
    candidates: readonly LocalActivityInviteCandidateRecord[]
  ): ActivityMemberDTO[] {
    return candidates.map(candidate => this.toEntry(query, candidate));
  }
}

export interface ActivityMemberProfileFallback {
  name?: string;
  initials?: string;
  city?: string;
  gender?: UserDto['gender'];
}

export type ActivityMemberProfileResolver = (
  userId: string,
  fallback: ActivityMemberProfileFallback
) => UserDto;

export class LocalActivityMembersBuilder {
  static isInvitationMember(member: ActivityMemberRecord): boolean {
    return member.pendingSource === 'admin'
      || member.requestKind === 'invite'
      || member.requestKind === 'waitlist-invite';
  }

  static eventMemberSets(table: ActivityMembersRecordCollection, eventId: string, admins?: Set<string>) {
    const accepted = new Set<string>();
    const participants = new Set<string>();
    const pending = new Set<string>();
    const invited = new Set<string>();
    const requests = new Set<string>();
    const ownerKey = `event:${eventId.trim()}`;
    table.idsByOwnerKey[ownerKey]?.forEach(key => {
      const row = table.byId[key];
      const id = row?.userId?.trim();
      if (!id) return;
      if (row.status === 'accepted') {
        accepted.add(id);
        if (row.role === 'Admin') admins?.add(id);
        if (row.organizerOnly !== true) participants.add(id);
      } else if (row.status === 'pending') {
        pending.add(id);
        (this.isInvitationMember(row) ? invited : requests).add(id);
      }
    });
    return { accepted, participants, pending, invited, requests };
  }

  static eventMembership(table: ActivityMembersRecordCollection, eventId: string, admins?: Set<string>) {
    const { accepted, participants, pending, invited, requests } = this.eventMemberSets(table, eventId, admins);
    return {
      acceptedMembers: participants.size,
      pendingMembers: pending.size,
      acceptedMemberUserIds: [...accepted].filter(id => participants.has(id)),
      pendingMemberUserIds: [...pending],
      invitedMemberUserIds: [...invited],
      pendingRequestMemberUserIds: [...requests]
    };
  }

  static toEntry(
    record: ActivityMemberRecord,
    resolveProfile: ActivityMemberProfileResolver,
    involvementRecords: readonly ActivityMemberRecord[] = []
  ): ActivityMemberDTO {
    return {
      id: record.id,
      userId: record.userId,
      name: record.name,
      initials: record.initials,
      gender: record.gender,
      city: record.city,
      statusText: record.statusText,
      role: record.role,
      status: record.status,
      pendingSource: record.pendingSource,
      requestKind: record.requestKind,
      invitedByActiveUser: record.invitedByActiveUser,
      invitedByUserId: record.status === 'accepted' && !record.eventVipInvitation ? null : record.invitedByUserId ?? null,
      metAtIso: record.metAtIso,
      actionAtIso: record.actionAtIso,
      metWhere: record.metWhere,
      avatarUrl: record.avatarUrl,
      involvements: this.toInvolvementEntries(involvementRecords),
      revision: record.updatedAtIso,
      attendanceStatus: record.attendanceStatus ?? null,
      checkedInAtIso: record.checkedInAtIso ?? null,
      checkedInByUserId: record.checkedInByUserId ?? null,
      checkedInTicketId: record.checkedInTicketId ?? null,
      managerGrantedByUserId: record.managerGrantedByUserId ?? null,
      organizerOnly: record.organizerOnly === true,
      profile: resolveProfile(record.userId, {
        name: record.name,
        initials: record.initials,
        city: record.city,
        gender: record.gender
      })
    };
  }

  static toRecord(
    owner: ActivityMemberOwnerRef,
    member: ActivityMemberDTO,
    existingRecord?: ActivityMemberRecord | null
  ): ActivityMemberRecord {
    const normalizedOwner = this.normalizeOwner(owner);
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const { involvements: _involvements, ...persistedMember } = member;
    const invitedByUserId = member.status === 'pending'
      && (
        member.requestKind === 'invite'
        || member.requestKind === 'waitlist-invite'
        || member.requestKind === 'approval'
      )
        ? member.invitedByUserId?.trim() || null
        : null;
    return {
      ...persistedMember,
      invitedByUserId: existingRecord?.eventVipInvitation || (
        normalizedOwner.ownerType !== 'asset' && (existingRecord?.status === 'pending' || existingRecord?.status === 'accepted')
        && (member.status === 'accepted' || member.requestKind === 'payment')
      ) ? existingRecord.invitedByUserId : invitedByUserId,
      eventVipInvitation: existingRecord?.eventVipInvitation === true,
      eventVipAcceptedAtIso: existingRecord?.eventVipAcceptedAtIso ?? null,
      eventVipOfferedAtIso: existingRecord?.eventVipOfferedAtIso ?? null,
      eventVipOfferedPricing: existingRecord?.eventVipOfferedPricing ?? null,
      eventVipPriceAudit: existingRecord?.eventVipPriceAudit ?? [],
      invitedByActiveUser: invitedByUserId ? member.invitedByActiveUser === true : false,
      ownerType: normalizedOwner.ownerType,
      ownerId: normalizedOwner.ownerId,
      ownerKey: this.ownerKey(normalizedOwner),
      createdMs: Number.isFinite(Number(existingRecord?.createdMs)) ? Number(existingRecord?.createdMs) : nowMs,
      updatedMs: nowMs,
      createdAtIso: existingRecord?.createdAtIso?.trim() || nowIso,
      updatedAtIso: nowIso
    };
  }

  static toInvolvementEntries(records: readonly ActivityMemberRecord[]): ActivityMemberInvolvementDTO[] {
    const seen = new Set<string>();
    return records
      .map(record => this.toInvolvementEntry(record))
      .filter((entry): entry is ActivityMemberInvolvementDTO => Boolean(entry))
      .filter(entry => {
        const key = `${entry.ownerType}:${entry.ownerId}`;
        if (seen.has(key)) {
          return false;
        }
        seen.add(key);
        return true;
      });
  }

  private static toInvolvementEntry(record: ActivityMemberRecord): ActivityMemberInvolvementDTO | null {
    const ownerId = `${record.ownerId ?? ''}`.trim();
    if (!ownerId || record.status === 'deleted') {
      return null;
    }
    const scope = this.ownerTypeLabel(record.ownerType);
    const slotDate = this.slotDateLabel(ownerId);
    const label = [
      record.metWhere?.trim() || scope,
      slotDate
    ].filter(value => value.length > 0).join(' · ');
    const detail = [
      scope,
      this.statusLabel(record.status),
      record.role
    ].filter(value => value.length > 0).join(' · ');
    return {
      id: `${record.ownerType}:${ownerId}`,
      ownerType: record.ownerType,
      ownerId,
      label,
      detail,
      status: record.status,
      role: record.role,
      actionAtIso: record.actionAtIso
    };
  }

  private static ownerTypeLabel(ownerType: ActivityMemberOwnerRef['ownerType']): string {
    switch (ownerType) {
      case 'chat': return 'Chat';
      case 'case': return 'Case';
      case 'event':
        return 'Event';
      case 'subEvent':
        return 'Sub event';
      case 'community':
      case 'group':
        return 'Group';
      case 'asset':
        return 'Asset';
    }
  }

  private static statusLabel(status: Exclude<ActivityMemberRecord['status'], 'deleted'>): string {
    switch (status) {
      case 'accepted':
        return 'Accepted';
      case 'pending':
        return 'Pending';
      case 'disqualified':
        return 'Disqualified';
      case 'removed':
        return 'Removed';
      case 'blocked':
        return 'Blocked';
    }
  }

  private static slotDateLabel(ownerId: string): string {
    const marker = ':slot:';
    const markerIndex = ownerId.indexOf(marker);
    if (markerIndex < 0) {
      return '';
    }
    const tail = ownerId.slice(markerIndex + marker.length);
    const separatorIndex = tail.indexOf(':');
    const dateText = separatorIndex >= 0 ? tail.slice(separatorIndex + 1) : tail;
    const dateMs = Date.parse(dateText);
    if (!Number.isFinite(dateMs)) {
      return '';
    }
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric'
    }).format(new Date(dateMs));
  }

  static sortEntriesForManagement(entries: readonly ActivityMemberDTO[]): ActivityMemberDTO[] {
    return [...entries].sort((left, right) => {
      const priorityComparison = this.managementPriority(left) - this.managementPriority(right);
      if (priorityComparison !== 0) {
        return priorityComparison;
      }
      const actionComparison = UiDateUtils.toSortableDate(right.actionAtIso)
        - UiDateUtils.toSortableDate(left.actionAtIso);
      return actionComparison !== 0
        ? actionComparison
        : left.userId.localeCompare(right.userId);
    });
  }

  private static managementPriority(entry: ActivityMemberDTO): number {
    if (entry.status === 'pending') {
      return 0;
    }
    if (entry.status === 'accepted' && (entry.role === 'Admin' || entry.role === 'Manager')) {
      return 1;
    }
    if (entry.status === 'accepted') {
      return 2;
    }
    return entry.status === 'disqualified' ? 3 : 4;
  }

  private static normalizeOwner(owner: ActivityMemberOwnerRef): ActivityMemberOwnerRef {
    return {
      ownerType: owner.ownerType,
      ownerId: owner.ownerId.trim()
    };
  }

  private static ownerKey(owner: ActivityMemberOwnerRef): string {
    return `${owner.ownerType}:${owner.ownerId}`;
  }

}

export class LocalActivityResourcesMapper {
  private static readonly STATUS_ACTIVE = 'A';
  private static readonly STATUS_DELETED = 'D';

  static recordId(ref: AppDTOs.ActivitySubEventResourceStateRefDTO): string {
    return ActivityResourceBuilder.recordId(ref);
  }

  static ownerKey(ref: AppDTOs.ActivitySubEventResourceStateRefDTO): string {
    return ActivityResourceBuilder.ownerKey(ref);
  }

  static normalizeState(
    state: AppDTOs.ActivitySubEventResourceStateDTO | null | undefined,
    fallbackRef?: AppDTOs.ActivitySubEventResourceStateRefDTO | null
  ): AppDTOs.ActivitySubEventResourceStateDTO | null {
    return ActivityResourceBuilder.normalizeState(state, fallbackRef);
  }

  static toRecord(
    state: AppDTOs.ActivitySubEventResourceStateDTO,
    existing?: ActivitySubEventResourceRecord | null,
    status = this.STATUS_ACTIVE
  ): ActivitySubEventResourceRecord {
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    return {
      id: existing?.id ?? this.newRecordId(state),
      status,
      ownerKey: this.ownerKey(state),
      ownerId: state.ownerId,
      subEventId: state.subEventId,
      assetOwnerUserId: state.assetOwnerUserId,
      assetAssignmentIds: ActivityResourceBuilder.cloneAssetAssignmentIds(state.assetAssignmentIds),
      assetSettingsByType: ActivityResourceBuilder.cloneAssetSettingsByType(state.assetSettingsByType),
      supplyContributionEntriesByAssetId: ActivityResourceBuilder.cloneSupplyContributionEntriesByAssetId(
        state.supplyContributionEntriesByAssetId
      ),
      fallbackAssetCardsByType: ActivityResourceBuilder.cloneFallbackAssetCardsByType(state.fallbackAssetCardsByType),
      resourceMetricsByType: ActivityResourceBuilder.cloneResourceMetricsByType(state.resourceMetricsByType),
      createdMs: existing?.createdMs ?? nowMs,
      updatedMs: nowMs,
      createdAtIso: existing?.createdAtIso ?? nowIso,
      updatedAtIso: nowIso
    };
  }

  private static newRecordId(ref: AppDTOs.ActivitySubEventResourceStateRefDTO): string {
    const generation = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${secureRandomUuid()}`;
    return `${this.recordId(ref)}:${generation}`;
  }

  static toState(
    record: ActivitySubEventResourceRecord
  ): AppDTOs.ActivitySubEventResourceStateDTO | null {
    if (this.isDeleted(record)) {
      return null;
    }
    return ActivityResourceBuilder.normalizeState(record);
  }

  static cloneRecord(record: ActivitySubEventResourceRecord): ActivitySubEventResourceRecord {
    return {
      ...record,
      assetAssignmentIds: ActivityResourceBuilder.cloneAssetAssignmentIds(record.assetAssignmentIds),
      assetSettingsByType: ActivityResourceBuilder.cloneAssetSettingsByType(record.assetSettingsByType),
      supplyContributionEntriesByAssetId: ActivityResourceBuilder.cloneSupplyContributionEntriesByAssetId(
        record.supplyContributionEntriesByAssetId
      ),
      fallbackAssetCardsByType: ActivityResourceBuilder.cloneFallbackAssetCardsByType(record.fallbackAssetCardsByType)
    };
  }

  static isDeleted(record: ActivitySubEventResourceRecord | null | undefined): boolean {
    return `${record?.status ?? ''}`.trim() === this.STATUS_DELETED;
  }

}

export class LocalActivitySubEventStageRuntimeMapper {
  private static readonly STATUS_ACTIVE = 'A';
  private static readonly STATUS_DELETED = 'D';

  static normalizeRef(
    ref: AppDTOs.ActivitySubEventStageRuntimeStateRefDTO | null | undefined
  ): AppDTOs.ActivitySubEventStageRuntimeStateRefDTO | null {
    const ownerId = `${ref?.ownerId ?? ''}`.trim();
    const subEventId = `${ref?.subEventId ?? ''}`.trim();
    if (!ownerId || !subEventId) {
      return null;
    }
    return {
      ownerId,
      subEventId
    };
  }

  static recordId(ref: AppDTOs.ActivitySubEventStageRuntimeStateRefDTO): string {
    return `${ref.ownerId.trim()}:${ref.subEventId.trim()}`;
  }

  static ownerKey(ref: AppDTOs.ActivitySubEventStageRuntimeStateRefDTO): string {
    return ref.ownerId.trim();
  }

  static normalizeState(
    state: AppDTOs.ActivitySubEventStageRuntimeStateDTO | null | undefined,
    fallbackRef?: AppDTOs.ActivitySubEventStageRuntimeStateRefDTO | null
  ): AppDTOs.ActivitySubEventStageRuntimeStateDTO | null {
    const ref = this.normalizeRef(state) ?? this.normalizeRef(fallbackRef);
    if (!ref) {
      return null;
    }
    return {
      ownerId: ref.ownerId,
      subEventId: ref.subEventId,
      stageStatus: `${state?.stageStatus ?? ''}`.trim() || null,
      stageStatusReason: `${state?.stageStatusReason ?? ''}`.trim() || null,
      stageStatusUpdatedAt: `${state?.stageStatusUpdatedAt ?? ''}`.trim() || null,
      stageFinalizedAt: `${state?.stageFinalizedAt ?? ''}`.trim() || null,
      stageFinalizedByUserId: `${state?.stageFinalizedByUserId ?? ''}`.trim() || null,
      stageResultRevision: this.normalizeCount(state?.stageResultRevision),
      groupsCount: this.normalizeCount(state?.groupsCount)
    };
  }

  static toRecord(
    state: AppDTOs.ActivitySubEventStageRuntimeStateDTO,
    existing?: ActivitySubEventStageRuntimeRecord | null
  ): ActivitySubEventStageRuntimeRecord {
    const normalized = this.normalizeState(state);
    if (!normalized) {
      throw new Error('Invalid sub-event stage runtime state.');
    }
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    return {
      id: this.recordId(normalized),
      status: this.STATUS_ACTIVE,
      ownerKey: this.ownerKey(normalized),
      ownerId: normalized.ownerId,
      subEventId: normalized.subEventId,
      stageStatus: `${normalized.stageStatus ?? ''}`.trim() || null,
      stageStatusReason: `${normalized.stageStatusReason ?? ''}`.trim() || null,
      stageStatusUpdatedAt: `${normalized.stageStatusUpdatedAt ?? ''}`.trim() || null,
      stageFinalizedAt: `${normalized.stageFinalizedAt ?? ''}`.trim() || null,
      stageFinalizedByUserId: `${normalized.stageFinalizedByUserId ?? ''}`.trim() || null,
      stageResultRevision: normalized.stageResultRevision ?? existing?.stageResultRevision ?? null,
      groupsCount: normalized.groupsCount ?? existing?.groupsCount ?? null,
      groupResourceMetricsByAssetOwnerId: this.cloneGroupResourceMetrics(
        existing?.groupResourceMetricsByAssetOwnerId
      ),
      groupResourceReadAtByUserId: this.cloneGroupResourceReadAt(
        existing?.groupResourceReadAtByUserId
      ),
      createdMs: existing?.createdMs ?? nowMs,
      updatedMs: nowMs,
      createdAtIso: existing?.createdAtIso ?? nowIso,
      updatedAtIso: nowIso
    };
  }

  static toState(
    record: ActivitySubEventStageRuntimeRecord,
    viewerUserId?: string | null
  ): AppDTOs.ActivitySubEventStageRuntimeStateDTO | null {
    if (this.isDeleted(record)) {
      return null;
    }
    const normalized = this.normalizeState({
      ownerId: record.ownerId,
      subEventId: record.subEventId,
      stageStatus: record.stageStatus,
      stageStatusReason: record.stageStatusReason,
      stageStatusUpdatedAt: record.stageStatusUpdatedAt,
      stageFinalizedAt: record.stageFinalizedAt,
      stageFinalizedByUserId: record.stageFinalizedByUserId,
      stageResultRevision: record.stageResultRevision,
      groupsCount: record.groupsCount
    }, record);
    return normalized
      ? {
          ...normalized,
          groupsResourcePendingRead: 0
        }
      : null;
  }

  static cloneRecord(record: ActivitySubEventStageRuntimeRecord): ActivitySubEventStageRuntimeRecord {
    return {
      ...record,
      groupResourceMetricsByAssetOwnerId: this.cloneGroupResourceMetrics(
        record.groupResourceMetricsByAssetOwnerId
      ),
      groupResourceReadAtByUserId: this.cloneGroupResourceReadAt(
        record.groupResourceReadAtByUserId
      )
    };
  }

  static cloneGroupResourceMetrics(
    source: ActivitySubEventStageRuntimeRecord['groupResourceMetricsByAssetOwnerId'] | null | undefined
  ): ActivitySubEventStageRuntimeRecord['groupResourceMetricsByAssetOwnerId'] {
    return Object.fromEntries(Object.entries(source ?? {}).map(([groupId, byAssetOwner]) => [
      groupId,
      Object.fromEntries(Object.entries(byAssetOwner ?? {}).map(([assetOwnerUserId, metricsByType]) => [
        assetOwnerUserId,
        ActivityResourceBuilder.cloneResourceMetricsByType(metricsByType)
      ]))
    ]));
  }

  static cloneGroupResourceReadAt(
    source: ActivitySubEventStageRuntimeRecord['groupResourceReadAtByUserId'] | null | undefined
  ): ActivitySubEventStageRuntimeRecord['groupResourceReadAtByUserId'] {
    return Object.fromEntries(Object.entries(source ?? {}).map(([groupId, byUser]) => [
      groupId,
      Object.fromEntries(Object.entries(byUser ?? {}).map(([userId, readAtByType]) => [
        userId,
        { ...(readAtByType ?? {}) }
      ]))
    ]));
  }

  static isDeleted(record: ActivitySubEventStageRuntimeRecord | null | undefined): boolean {
    return `${record?.status ?? ''}`.trim() === this.STATUS_DELETED;
  }

  private static normalizeCount(value: unknown): number | null {
    if (value == null || !Number.isFinite(Number(value))) {
      return null;
    }
    return Math.max(0, Math.trunc(Number(value)));
  }
}
