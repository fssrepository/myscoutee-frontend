import { TRANSPORT_ADAPTERS, HTTP_ADAPTER, LOCAL_ADAPTER, type AdapterInstance } from '../../product-adapters';
import { CommunityCasesService } from '../community/community-cases.service';
import { CommunityCaseConverter } from '../../../../ui/converters/community/community-case.converter';
import { CommunityGroupChangesStore } from '../../../../ui/context/stores/community/community-group-changes.store';
import { GroupWorkspaceContextService } from '../groups/group-workspace-context.service';

import {
  Injectable,
  inject
} from '@angular/core';

import {
  BaseRouteModeService
} from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/base-route-mode.service';
import { RouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/route-delay.service';
import type { ActivityMemberOwnerType } from '../../../common/workspace-constants';
import type {
  ActivityMemberOwnerRef,
  ActivityMemberSyncKnownItemDTO,
  ActivityMembersQueryOptions,
  ActivityMembersInviteResultDTO,
  ActivityMembersSyncResultDTO,
  ActivityMembersSummaryDto
} from '../../../contracts/common/activity.interface';
import type * as ActivityContracts from '../../../contracts/common/activity.interface';
import { WorkspaceUserProfileStore } from '../../../../ui/context/stores/profile/workspace-user-profile.store';
import { ActivityStore } from '../../../../ui/context/stores/activity/activity.store';

@Injectable({
  providedIn: 'root'
})
export class ActivityMembersService extends BaseRouteModeService {
  private readonly transportAdapters = inject(TRANSPORT_ADAPTERS);
  private readonly cases = inject(CommunityCasesService);
  private readonly groupChanges = inject(CommunityGroupChangesStore);
  private static readonly MEMBERS_ROUTE = '/activities/events/members';
  private static readonly OWNER_TYPES: readonly ActivityMemberOwnerType[] = ['event', 'subEvent', 'group', 'asset'];
  private readonly localGroups = this.transportAdapters.reference(LOCAL_ADAPTER.COMMUNITY_GROUPS);
  private readonly workspace = inject(GroupWorkspaceContextService);
  private localCommunity(owner: ActivityMemberOwnerRef): boolean { return owner.ownerType === 'community' && this.isLocalRouteEnabled('/groups'); }
  private groupActor(): string { return this.workspace.accountId(this.userProfileStore.getActiveUserId()).trim(); }
  private readonly localActivityMembersService = this.transportAdapters.reference(LOCAL_ADAPTER.ACTIVITY_MEMBERS);
  private readonly httpActivityMembersService = this.transportAdapters.reference(HTTP_ADAPTER.ACTIVITY_MEMBERS);
  private readonly userProfileStore = inject(WorkspaceUserProfileStore);
  private readonly activityStore = inject(ActivityStore);
  private readonly routeDelay = inject(RouteDelayService);
  private get activityMembersService(): AdapterInstance<typeof LOCAL_ADAPTER.ACTIVITY_MEMBERS> | AdapterInstance<typeof HTTP_ADAPTER.ACTIVITY_MEMBERS> {
    return this.resolveRouteService(ActivityMembersService.MEMBERS_ROUTE, this.localActivityMembersService, this.httpActivityMembersService);
  }

  usesLocalDataSource(): boolean {
    return this.isLocalRouteEnabled(ActivityMembersService.MEMBERS_ROUTE);
  }

  async waitForMembersRouteDelay(): Promise<void> {
    if (!this.isLocalRouteEnabled(ActivityMembersService.MEMBERS_ROUTE)) {
      return;
    }
    await this.routeDelay.waitForRouteDelay(ActivityMembersService.MEMBERS_ROUTE);
  }

  peekMembersByOwner(owner: ActivityMemberOwnerRef): ActivityContracts.ActivityMemberDTO[] {
    if (owner.ownerType === 'case') return [];
    if (this.localCommunity(owner)) return this.localGroups.roster(this.groupActor(), owner.ownerId);
    return this.presentMembers(this.activityMembersService.peekMembersByOwner(owner));
  }

  peekMembersByOwnerId(ownerId: string): ActivityContracts.ActivityMemberDTO[] {
    const owner = this.peekOwnerRefById(ownerId);
    if (!owner) {
      return [];
    }
    return this.peekMembersByOwner(owner);
  }

  async queryMembersByOwner(
    owner: ActivityMemberOwnerRef,
    options?: ActivityMembersQueryOptions
  ): Promise<ActivityContracts.ActivityMemberDTO[]> {
    if (owner.ownerType === 'case') {
      const value = await this.cases.detail(this.groupActor(), owner.ownerId);
      return CommunityCaseConverter.members(value).filter(m => !options?.pendingOnly || m.status === 'pending');
    }
    if (this.localCommunity(owner)) {
      await this.waitForMembersRouteDelay();
      return this.localGroups.roster(this.groupActor(), owner.ownerId, options?.pendingOnly);
    }
    return this.presentMembers(await this.activityMembersService.queryMembersByOwner(owner, options));
  }

  async queryMembersByOwnerId(
    ownerId: string,
    options?: ActivityMembersQueryOptions
  ): Promise<ActivityContracts.ActivityMemberDTO[]> {
    const normalizedOwnerId = ownerId.trim();
    if (!normalizedOwnerId) {
      return [];
    }
    const owner = this.peekOwnerRefById(normalizedOwnerId) ?? this.ownerRef('event', normalizedOwnerId);
    return this.queryMembersByOwner(owner, options);
  }

  async syncMembersByOwner(
    owner: ActivityMemberOwnerRef,
    knownItems: readonly ActivityMemberSyncKnownItemDTO[],
    options?: ActivityMembersQueryOptions,
    signal?: AbortSignal
  ): Promise<ActivityMembersSyncResultDTO> {
    if (owner.ownerType === 'case' || this.localCommunity(owner)) {
      signal?.throwIfAborted();
      const rows = await this.queryMembersByOwner(owner, options); signal?.throwIfAborted();
      const revisions = new Map(knownItems.map(item => [item.id, item.revision]));
      const ids = new Set(rows.map(item => item.id));
      return { upserts: rows.filter(row => row.revision !== revisions.get(row.id)),
        removedIds: knownItems.filter(item => !ids.has(item.id)).map(item => item.id), total: rows.length };
    }
    const result = await this.activityMembersService.syncMembersByOwner(
      owner,
      knownItems,
      options,
      signal
    );
    return {
      upserts: this.presentMembers(result.upserts),
      removedIds: [...result.removedIds],
      total: result.total
    };
  }

  pollIntervalMs(): number {
    return this.routeDelay.resolveIntervalMs(ActivityMembersService.MEMBERS_ROUTE, 30_000);
  }

  peekSummaryByOwner(owner: ActivityMemberOwnerRef): ActivityMembersSummaryDto | null {
    if (owner.ownerType === 'case') return null;
    if (this.localCommunity(owner)) return this.localGroups.summary(this.groupActor(), owner.ownerId);
    return this.activityMembersService.peekSummaryByOwner(owner);
  }

  peekSummaryByOwnerId(ownerId: string): ActivityMembersSummaryDto | null {
    const owner = this.peekOwnerRefById(ownerId);
    if (!owner) {
      return null;
    }
    return this.peekSummaryByOwner(owner);
  }

  async querySummariesByOwners(owners: readonly ActivityMemberOwnerRef[]): Promise<ActivityMembersSummaryDto[]> {
    const caseSummaries: ActivityMembersSummaryDto[] = await Promise.all(owners.filter(o => o.ownerType === 'case').map(async owner => {
      const members = await this.queryMembersByOwner(owner), accepted = members.filter(m => m.status === 'accepted').map(m => m.userId), pending = members.filter(m => m.status === 'pending').map(m => m.userId);
      return { ...owner, acceptedMembers: accepted.length, pendingMembers: pending.length, capacityTotal: members.length, acceptedMemberUserIds: accepted, pendingMemberUserIds: pending };
    }));
    const local = owners.filter(owner => this.localCommunity(owner));
    const others = owners.filter(owner => owner.ownerType !== 'case' && !this.localCommunity(owner));
    return [...caseSummaries, ...local.map(owner => this.localGroups.summary(this.groupActor(), owner.ownerId)),
      ...(others.length ? await this.activityMembersService.querySummariesByOwners(others) : [])];
  }

  async querySummaryByOwnerId(ownerId: string): Promise<ActivityMembersSummaryDto | null> {
    const normalizedOwnerId = ownerId.trim();
    if (!normalizedOwnerId) {
      return null;
    }
    const cachedSummary = this.peekSummaryByOwnerId(normalizedOwnerId);
    if (cachedSummary) {
      return cachedSummary;
    }
    const owner = this.peekOwnerRefById(normalizedOwnerId) ?? this.ownerRef('event', normalizedOwnerId);
    await this.activityMembersService.queryMembersByOwner(owner);
    if (this.localCommunity(owner)) return this.localGroups.summary(this.groupActor(), owner.ownerId);
    return this.activityMembersService.peekSummaryByOwner(owner);
  }

  async replaceMembersByOwner(
    owner: ActivityMemberOwnerRef,
    members: readonly ActivityContracts.ActivityMemberDTO[],
    capacityTotal?: number | null,
    options?: ActivityMembersQueryOptions
  ): Promise<void> {
    const actorUserId = this.userProfileStore.activeUserId().trim() || this.workspace.accountId(this.userProfileStore.getActiveUserId()).trim();
    if (owner.ownerType === 'community' || owner.ownerType === 'case') throw new Error('Use group membership commands');
    await this.activityMembersService.replaceMembersByOwner(
      owner,
      this.prepareMembersForPersistence(members),
      capacityTotal,
      actorUserId,
      options
    );
    this.emitActivityMembersSyncForOwner(owner, options);
  }

  async replaceMembersByOwnerId(
    ownerId: string,
    members: readonly ActivityContracts.ActivityMemberDTO[],
    capacityTotal?: number | null,
    options?: ActivityMembersQueryOptions
  ): Promise<void> {
    const normalizedOwnerId = ownerId.trim();
    if (!normalizedOwnerId) {
      return;
    }
    const owner = this.peekOwnerRefById(normalizedOwnerId) ?? this.ownerRef('event', normalizedOwnerId);
    await this.replaceMembersByOwner(owner, members, capacityTotal, options);
  }

  async inviteEventMembers(
    owner: ActivityMemberOwnerRef,
    userIds: readonly string[],
    message?: string
  ): Promise<ActivityMembersInviteResultDTO> {
    const normalizedOwner = this.ownerRef(owner.ownerType, owner.ownerId.trim());
    if (!['event', 'community', 'chat'].includes(normalizedOwner.ownerType) || !normalizedOwner.ownerId) {
      return { members: [], invitedUserIds: [], rejections: [] };
    }
    const profileId = this.userProfileStore.activeUserId().trim();
    const actorUserId = normalizedOwner.ownerType === 'event' ? profileId : this.workspace.accountId(profileId);
    if (normalizedOwner.ownerType === 'chat' && this.usesLocalDataSource()) {
      return this.localActivityMembersService.inviteChatMembers(actorUserId, normalizedOwner.ownerId, userIds, message);
    }
    const result = this.localCommunity(normalizedOwner)
      ? await this.localGroups.invite(actorUserId, normalizedOwner.ownerId, userIds)
      : await this.httpActivityMembersService.inviteEventMembers(
        normalizedOwner, actorUserId, userIds, message
      );
    if (normalizedOwner.ownerType === 'chat') return result;
    if (result.group) this.groupChanges.publish(actorUserId, result.group);
    const members = this.presentMembers(result.members);
    this.emitActivityMembersSyncForOwner(normalizedOwner);
    return {
      members,
      invitedUserIds: [...result.invitedUserIds],
      rejections: result.rejections.map(rejection => ({ ...rejection }))
    };
  }

  async applyMemberAction(
    owner: ActivityMemberOwnerRef,
    targetUserId: string,
    action: 'restore' | 'accept' | 'remove' | 'disqualify' | 'reinstate' | 'grant-vote' | 'revoke-vote' | 'promote-admin' | 'revoke-admin' | 'take-over' | 'step-down-admin' | 'set-organizer-only' | 'set-participant',
    reason?: string | null,
    options?: ActivityMembersQueryOptions
  ): Promise<ActivityContracts.ActivityMemberDTO[]> {
    const normalizedOwner = this.ownerRef(owner.ownerType, owner.ownerId.trim());
    if (owner.ownerType === 'case') {
      const actor = this.groupActor(), value = await this.cases.detail(actor, owner.ownerId);
      const self = targetUserId === actor;
      if (!['accept', 'restore', 'remove'].includes(action) || !self && action !== 'remove') throw new Error('Unsupported case member action');
      const command = action === 'remove' ? self ? value.membershipStatus === 'invited' ? 'decline' : 'leave' : 'remove-member' : 'join';
      return CommunityCaseConverter.members(await this.cases.action(value.id, { userId: actor, version: value.version, action: command, memberAccountIds: [targetUserId] }));
    }

    if (!normalizedOwner.ownerId.trim()) {
      return [];
    }
    const profileId = this.userProfileStore.activeUserId().trim();
    const actorUserId = normalizedOwner.ownerType === 'community' ? this.workspace.accountId(profileId) : profileId;
    const counterSyncToken = this.activityStore.captureUserCounterSyncToken(actorUserId);
    const result = this.localCommunity(normalizedOwner)
      ? await this.localGroups.action(actorUserId, normalizedOwner.ownerId, targetUserId, action)
      : await this.activityMembersService.applyMemberAction(
      normalizedOwner,
      actorUserId,
      targetUserId,
      action,
      reason,
      options
    );
    if (result.group) this.groupChanges.publish(actorUserId, result.group);
    const members = this.presentMembers(result.members);
    if (result.counterOverrides) {
      this.activityStore.applyCanonicalCounterOverrides(counterSyncToken, result.counterOverrides);
    }
    this.emitActivityMembersSyncForOwner(normalizedOwner, options);
    return members;
  }

  private emitActivityMembersSyncForOwner(
    owner: ActivityMemberOwnerRef,
    options?: ActivityMembersQueryOptions
  ): void {
    // One rental's members are not the whole Asset's summary.
    if (options?.assetRequestId) {
      return;
    }
    const summary = this.activityMembersService.peekSummaryByOwner(owner);
    if (!summary) {
      return;
    }
    this.emitActivityMembersSync(
      summary.ownerId,
      summary.acceptedMembers,
      summary.pendingMembers,
      summary.capacityTotal,
      options
    );
  }

  private emitActivityMembersSync(
    id: string,
    acceptedMembers: number,
    pendingMembers: number,
    capacityTotal: number,
    options?: ActivityMembersQueryOptions
  ): void {
    this.activityStore.emitActivityMembersSync({
      id,
      ...(`${options?.eventId ?? ''}`.trim() ? { eventId: `${options?.eventId ?? ''}`.trim() } : {}),
      ...(`${options?.subEventId ?? ''}`.trim() ? { subEventId: `${options?.subEventId ?? ''}`.trim() } : {}),
      acceptedMembers,
      pendingMembers,
      capacityTotal
    });
  }

  private peekOwnerRefById(ownerId: string): ActivityMemberOwnerRef | null {
    const normalizedOwnerId = ownerId.trim();
    if (!normalizedOwnerId) {
      return null;
    }
    for (const ownerType of ActivityMembersService.OWNER_TYPES) {
      const summary = this.activityMembersService.peekSummaryByOwner(this.ownerRef(ownerType, normalizedOwnerId));
      if (summary) {
        return this.ownerRef(summary.ownerType, summary.ownerId);
      }
    }
    return null;
  }

  private ownerRef(ownerType: ActivityMemberOwnerType, ownerId: string): ActivityMemberOwnerRef {
    return {
      ownerType,
      ownerId
    };
  }

  private presentMembers(entries: readonly ActivityContracts.ActivityMemberDTO[]): ActivityContracts.ActivityMemberDTO[] {
    const activeUserId = this.userProfileStore.activeUserId().trim();
    return entries.map(entry => {
      const invitedByUserId = `${entry.invitedByUserId ?? ''}`.trim() || null;
      return {
        ...entry,
        invitedByUserId,
        invitedByActiveUser: this.isInviteOwnedByActiveUser(entry, activeUserId, invitedByUserId),
        involvements: Array.isArray(entry.involvements)
          ? entry.involvements.map(involvement => ({ ...involvement }))
          : []
      };
    });
  }

  private prepareMembersForPersistence(
    entries: readonly ActivityContracts.ActivityMemberDTO[]
  ): ActivityContracts.ActivityMemberDTO[] {
    const activeUserId = this.userProfileStore.activeUserId().trim();
    return entries.map(entry => {
      const { involvements: _involvements, ...persistedEntry } = entry;
      const retainsInviter = entry.status === 'pending'
        && (
          entry.requestKind === 'invite'
          || entry.requestKind === 'waitlist-invite'
          || entry.requestKind === 'approval'
        );
      const invitedByUserId = retainsInviter
        ? (`${entry.invitedByUserId ?? ''}`.trim() || (entry.invitedByActiveUser && activeUserId ? activeUserId : null))
        : null;
      return {
        ...persistedEntry,
        invitedByUserId,
        invitedByActiveUser: this.isInviteOwnedByActiveUser(entry, activeUserId, invitedByUserId)
      };
    });
  }

  private isInviteOwnedByActiveUser(
    entry: ActivityContracts.ActivityMemberDTO,
    activeUserId: string,
    invitedByUserId: string | null
  ): boolean {
    if (entry.status !== 'pending' || (entry.requestKind !== 'invite' && entry.requestKind !== 'waitlist-invite')) {
      return false;
    }
    return Boolean(invitedByUserId) && invitedByUserId === activeUserId;
  }
}
