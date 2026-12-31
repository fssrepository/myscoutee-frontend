import { GroupWorkspaceContextService } from '../../../../base/services/groups/group-workspace-context.service';
import { LocalCommunityAnnouncementsRepository } from '../../repositories/community/community-announcements.repository';
import { LocalCommunityCasesRepository } from '../../repositories/community/community-cases.repository';
import { type GroupType, GROUP_TYPES, baseGroupId, isBaseGroupId, groupType } from '../../../../contracts/groups/group-type';
import { WorkspaceNotificationsRepository } from '../../repositories/notifications/workspace-notifications.repository';
import { WorkspaceUsersMapper } from '../../mappers/accounts/workspace-user.mapper';
import type { WorkspaceUserRecord } from '../../entity/accounts/workspace-user.entity';
import { Injectable, inject } from '@angular/core';
import { ActivityUtils } from '../../../../base/activity-utils';
import { LocalRouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/local/source/services/platform/route-delay.service';
import { LocalCommunityGroupsRepository } from '../../repositories/groups/community-groups.repository';
import { LocalActivityMembersRepository } from '../../repositories/events/activity-members.repository';
import { WorkspaceUsersRepository } from '../../repositories/accounts/workspace-users.repository';
import { LocalAdminModerationRepository } from '../../repositories/content/admin-moderation.repository';
import { communityMemberId, groupProfileId, type CommunityGroupRecord } from '../../entity/groups/community-group.entity';
import type { ActivityMemberRecord } from '../../entity/common/activity.entity';
import type { ICommunityGroupsService, GroupSyncRequest, GroupSyncResponse, CommunityGroup, SaveCommunityGroup, GroupFilters, GroupWorkspaceSnapshot, GroupWorkspace, GroupWorkspaceSelection } from '../../../../contracts/groups/community-group.interface';
import { GROUP_CATEGORIES, emptyWorkspaceSnapshot, communityGroupSummary, groupSort, groupMembershipBucket, type CommunityGroupSummary } from '../../../../contracts/groups/community-group.interface';
import type { ListQuery, PageResult } from '@fssrepository/myscoutee-components';
import type { ActivityMemberDTO, ActivityMemberActionResultDTO, ActivityMembersSummaryDto, ActivityMembersInviteResultDTO } from '../../../../contracts/common/activity.interface';

@Injectable({ providedIn: 'root' })
export class LocalCommunityGroupsService extends LocalRouteDelayService implements ICommunityGroupsService {
  private readonly workspace = inject(GroupWorkspaceContextService);
  private readonly announcements = inject(LocalCommunityAnnouncementsRepository);
  private readonly notifications = inject(WorkspaceNotificationsRepository);
  private readonly groups = inject(LocalCommunityGroupsRepository);
  private readonly cases = inject(LocalCommunityCasesRepository);
  private readonly members = inject(LocalActivityMembersRepository);
  private readonly users = inject(WorkspaceUsersRepository);
  private readonly reports = inject(LocalAdminModerationRepository);
  async sync(userId: string, request: GroupSyncRequest, signal?: AbortSignal): Promise<GroupSyncResponse> {
    const { rows, context, hasTail } = await this.sortedGroups(userId, {
      page: 0, pageSize: request.limit, filters: request, sort: request.sort
    }, signal, request.tailId);
    const known = new Map(request.knownItems.map(item => [item.id, item.revision]));
    const upserts: CommunityGroupSummary[] = [];
    let remaining = hasTail ? rows.length : known.size + Math.min(request.limit, 50);
    rows.some(({ group, distanceKm }) => {
      const revision = known.get(group.id);
      if (remaining > 0 || known.has(group.id)) {
        const item = communityGroupSummary(this.dto(userId, group, distanceKm));
        if (!known.delete(group.id) || JSON.stringify(item) !== revision) upserts.push(item);
      }
      remaining = group.id === request.tailId ? 0 : remaining - 1;
      return remaining <= 0 && known.size === 0;
    });
    return { context, upserts, removedIds: [...known.keys()], total: rows.length };
  }

  private workspaceRow(group: CommunityGroupRecord, userId: string, member = this.member(group.id, userId)): GroupWorkspace | null {
    if (group.lifecycleStatus === 'deleted') return null;
    if (!member) return null;
    const profile = this.users.queryUserById(groupProfileId(group.id, userId));
    const membersActivity = this.membersActivity(group, member);
    const moderationPending = this.admin(member) ? group.moderationPending ?? 0 : 0;
    return {
      groupId: group.id, profileId: profile?.id ?? null, name: group.name, role: member.role,
      category: group.category, groupType: groupType(group.groupType), membershipStatus: member.status === 'accepted' ? 'accepted' : 'pending',
      requestKind: member.requestKind === 'invite' ? 'invite' : member.requestKind === 'join' ? 'join' : null,
      membersActivity, moderationPending, moderationQueueRevision: this.admin(member) ? group.moderationQueueRevision ?? 0 : 0,
      activity: (member.status === 'accepted' ? this.attention(profile) : 0) + membersActivity + moderationPending,
      policy: structuredClone(group.policy)
    };
  }
  async workspaces(userId: string): Promise<GroupWorkspaceSnapshot> {
    const type = this.workspace.groupType();
    await this.groups.ready();
    return this.groupRows(userId, type).context!;
  }
  private groupRows(userId: string, type: GroupType, query?: ListQuery<GroupFilters>, tailId?: string | null) {
    let hasTail = false;
    const context = Number(query?.cursor ?? 0) === 0 ? emptyWorkspaceSnapshot() : undefined;
    const rows: { group: CommunityGroupRecord; distanceKm: number | null }[] = [];
    const viewer = this.users.queryUserById(userId);
    const bucket = query?.filters?.bucket ?? 'explore';
    this.groups.records().forEach(group => {
      if (groupType(group.groupType) !== type) return;
      const member = this.members.communityMembership(group.id, userId);
      const own = member?.status === 'accepted' || member?.status === 'pending' ? member : undefined;
      const membership = this.restorableMembership(member) ? 'trash' : groupMembershipBucket({
        role: own?.role, membershipStatus: own?.status, requestKind: own?.requestKind
      });
      if (group.lifecycleStatus === 'deleted' && membership !== 'trash') return;
      if (context && membership !== 'explore') {
        context[membership]++;
        if (own) context.workspaces.push(this.workspaceRow(group, userId, own)!);
      }
      if (!query || membership !== bucket || (query.filters?.category && query.filters.category !== group.category)) return;
      if (bucket === 'explore' && (group.lifecycleStatus === 'under-review' || group.visibility === 'invitation'
          || (group.moderationStatus && group.moderationStatus !== 'accepted'))) return;
      if (group.id === tailId) hasTail = true;
      rows.push({ group, distanceKm: this.distanceKm(this.users.queryUserById(group.ownerUserId), viewer) });
    });
    context?.workspaces.sort((a, b) => a.name.localeCompare(b.name) || a.groupId.localeCompare(b.groupId));
    return { rows, context, hasTail };
  }
  async resolveWorkspace(userId: string, groupId: string | null, restore = false): Promise<GroupWorkspaceSelection> {
    await this.groups.ready();
    const group = groupId ? this.groups.find(groupId) : null;
    const workspace = group ? this.workspaceRow(group, userId) : null;
    if (groupId && !(restore && !group) && (!workspace?.profileId || workspace.membershipStatus !== 'accepted' || !workspace.policy.workspace)) {
      throw new Error('Forbidden');
    }
    const profile = this.users.queryUserById(workspace?.profileId ?? userId);
    if (!profile) throw new Error('Profile not found');
    return { workspace: workspace ?? null, profile: WorkspaceUsersMapper.toDto(profile),
      accountProfile: workspace ? WorkspaceUsersMapper.toDto(this.users.queryUserById(userId)!) : null };
  }
  private workspaceProfile(group: CommunityGroupRecord, accountId: string): WorkspaceUserRecord {
    const id = groupProfileId(group.id, accountId);
    const existing = this.users.queryUserById(id);
    if (existing) return existing;
    const source = this.users.queryUserById(accountId); if (!source) throw new Error('Profile not found');
    const fields: WorkspaceUserRecord = {
      id, workspaceGroupId: group.id, accountUserId: accountId,
      admin: isBaseGroupId(group.id) && source.admin === true,
      name: source.name, age: source.age, birthday: source.birthday, city: source.city,
      height: source.height, physique: source.physique, languages: [...source.languages],
      horoscope: source.horoscope, initials: source.initials, gender: source.gender,
      statusText: source.statusText, hostTier: '', traitLabel: '', completion: source.completion,
      headline: source.headline, about: source.about, images: [...(source.images ?? [])],
      locationCoordinates: source.locationCoordinates ? { ...source.locationCoordinates } : undefined,
      partitionKey: source.partitionKey, profileFormVersion: source.profileFormVersion,
      profileDetails: structuredClone(source.profileDetails ?? []), gameSettings: source.gameSettings && { ...source.gameSettings }, profileStatus: source.profileStatus,
      status: source.status, activities: { game: 0, chats: 0, invitations: 0, events: 0, hosting: 0 }
    };
    if (group.policy.enabled) fields.profileDetails?.forEach(g => g.rows.forEach(row => {
      if (group.policy.requiredFields.includes(row.labelKey)) row.privacy = 'Public';
    }));
    return fields;
  }
  private attention(user: WorkspaceUserRecord | null): number {
    if (!user) return 0;
    const a = user.activities;
    if (user.admin) {
      const support = a.chat?.supportCases;
      return [a.game, a.feedback, a.adminJobs, a.adminMetrics, support?.pending, support?.warned, support?.picked, support?.blocked]
        .reduce<number>((sum, count) => sum + Math.max(0, count ?? 0), 0);
    }
    return [a.event?.all ?? 0, a.feedback, a.paymentRefundsPending]
      .reduce<number>((sum, count) => sum + Math.max(0, count ?? 0), 0);
  }
  async page(userId: string, query: ListQuery<GroupFilters>, signal?: AbortSignal): Promise<PageResult<CommunityGroupSummary, GroupWorkspaceSnapshot>> {
    const { rows, context } = await this.sortedGroups(userId, query, signal);
    const offset = Number(query.cursor ?? 0);
    if (!Number.isInteger(offset) || offset < 0) throw new Error('Invalid cursor');
    const items = rows.slice(offset, offset + query.pageSize)
      .map(({ group, distanceKm }) => communityGroupSummary(this.dto(userId, group, distanceKm)));
    return { items, total: rows.length, nextCursor: offset + items.length < rows.length ? `${offset + items.length}` : null, context };
  }

  private async sortedGroups(userId: string, query: ListQuery<GroupFilters>, signal?: AbortSignal, tailId?: string | null) {
    signal?.throwIfAborted();
    const type = this.workspace.groupType();
    await Promise.all([this.waitForRouteDelay('/groups', signal), this.groups.ready()]);
    signal?.throwIfAborted();
    const result = this.groupRows(userId, type, query, tailId);
    const byDistance = groupSort(query.filters?.bucket ?? 'explore', query.sort) === 'distance';
    result.rows.sort((a, b) =>
      Number(isBaseGroupId(b.group.id)) - Number(isBaseGroupId(a.group.id)) || (byDistance
        ? (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity)
        : b.group.updatedAtIso.localeCompare(a.group.updatedAtIso)) || a.group.id.localeCompare(b.group.id));
    return result;
  }

  async detail(userId: string, id: string, signal?: AbortSignal): Promise<CommunityGroup> {
    const [, response] = await Promise.all([
      this.waitForRouteDelay('/groups', signal),
      this.readDetail(userId, id, signal)
    ]);
    return response;
  }

  // Aggregate service calls reuse this projection without a second route delay.
  async readDetail(userId: string, id: string, signal?: AbortSignal): Promise<CommunityGroup> {
    await this.groups.ready(); signal?.throwIfAborted();
    return this.dto(userId, this.visible(userId, id));
  }
  async save(request: SaveCommunityGroup): Promise<CommunityGroup> {
    await this.waitForRouteDelay('/groups'); await this.groups.ready();
    if (!request.name.trim() || [...request.name].length > 20 || request.description.length > 4000
      || (request.groupType != null && !GROUP_TYPES.includes(request.groupType))
      || !GROUP_CATEGORIES.includes(request.category) || !['public','private','invitation'].includes(request.visibility)) throw new Error('Invalid group');
    const existing = request.id ? this.visible(request.userId, request.id) : null;
    if (existing && (existing.lifecycleStatus === 'under-review' || !this.admin(this.member(existing.id, request.userId)))) throw new Error('Forbidden');
    if (existing && existing.version !== request.version) throw new Error('Group changed');
    const now = new Date().toISOString();
    const group: CommunityGroupRecord = {
      id: existing?.id ?? crypto.randomUUID(), ownerUserId: existing?.ownerUserId ?? request.userId,
      name: request.name.trim(), description: request.description.trim(), imageUrl: request.imageUrl,
      category: request.category, visibility: request.visibility, hideMembers: request.hideMembers,
      groupType: groupType(existing ? existing.groupType : request.groupType ?? this.workspace.groupType()),
      policy: structuredClone(request.policy), createdAtIso: existing?.createdAtIso ?? now, updatedAtIso: now,
      version: (existing?.version ?? -1) + 1, pendingMembers: existing?.pendingMembers ?? 0, moderationStatus: existing?.moderationStatus,
      moderationPending: existing?.moderationPending, moderationQueueRevision: existing?.moderationQueueRevision,
      lifecycleStatus: existing?.lifecycleStatus, ownerReleasedAtIso: existing?.ownerReleasedAtIso, takeoverCandidates: existing?.takeoverCandidates
    };
    // A group retains the Home selected at creation, including legacy Voting groups.
    const matching = existing ? existing.policy.memberMatching : request.policy.memberMatching ?? true;
    if (matching === true && group.groupType === 'community' && !isBaseGroupId(group.id)) group.policy.memberMatching = true;
    else delete group.policy.memberMatching;
    const creator = existing ? null : this.newMember(group, request.userId, 'Admin', 'accepted', null, request.userId);
    // Resolve every profile before persisting a group or changing its policy.
    const profiles = group.policy.workspace
      ? (creator ? [creator] : this.records(group.id)).filter(m => m.status === 'accepted').map(m => this.workspaceProfile(group, m.userId))
      : [];
    this.groups.save(group);
    if (creator) this.writeMembers(group.id, [creator]);
    profiles.forEach(profile => this.users.upsertUser(profile));
    return this.dto(request.userId, this.groups.find(group.id)!);
  }
  async report(userId: string, groupId: string, details: string): Promise<void> {
    await this.groups.ready();
    const group = this.visible(userId, groupId); const reporter = this.users.queryUserById(userId);
    details = details.trim();
    if (!reporter || group.ownerUserId === userId) throw new Error('Forbidden');
    if (details.length < 12 || details.length > 2000) throw new Error('groups.report.details');
    await this.reports.insertReportIfAbsent({
      id: `community-report:${[userId, groupId, details].map(encodeURIComponent).join(':')}`,
      reporterUserId: userId, reporterName: reporter.name, reporterImageUrl: reporter.images?.[0] ?? null,
      targetUserId: group.ownerUserId, handle: group.name, reason: 'groups.report', details,
      sourceType: 'community', sourceId: groupId, sourceText: group.name, createdDate: new Date().toISOString()
    });
  }
  async join(userId: string, groupId: string): Promise<CommunityGroup> {
    const [, response] = await Promise.all([
      this.waitForRouteDelay('/groups'),
      this.joinWithinRequest(userId, groupId)
    ]);
    return response;
  }

  /** Undelayed owner operation for an aggregate local request. */
  async joinWithinRequest(userId: string, groupId: string): Promise<CommunityGroup> {
    const group = this.visible(userId, groupId);
    if (group.lifecycleStatus === 'under-review' || group.moderationStatus && group.moderationStatus !== 'accepted') throw new Error('Forbidden');
    const own = this.member(groupId, userId);
    if (isBaseGroupId(groupId)) {
      const existing = this.members.communityMembership(groupId, userId);
      if (existing?.status === 'blocked') throw new Error('Forbidden');
      if (own?.status !== 'accepted') {
        this.writeMembers(groupId, [this.newMember(group, userId, 'Member', 'accepted', null, null)]);
        if (group.policy.workspace) this.users.upsertUser(this.workspaceProfile(group, userId));
      }
      return this.dto(userId, this.groups.find(group.id)!);
    }
    if (own) {
      if (own.status === 'pending' && own.requestKind === 'join')
        this.notifyMembers(group, 'join-requested', userId, own, this.records(groupId).filter(member => this.admin(member)).map(member => member.userId), false);
      return this.dto(userId, group);
    }
    const requested = this.newMember(group, userId, 'Member', 'pending', 'join', null);
    this.writeMembers(groupId, [requested]);
    this.notifyMembers(group, 'join-requested', userId, requested, this.records(groupId).filter(member => this.admin(member)).map(member => member.userId), false);
    return this.dto(userId, this.groups.find(group.id)!);
  }
  async joinWorkspaceBase(userId: string, groupId: string): Promise<void> {
    const workspace = this.visible(userId, groupId);
    if (this.member(groupId, userId)?.status !== 'accepted') throw new Error('Forbidden');
    const baseId = baseGroupId(groupType(workspace.groupType));
    if (baseId && groupId !== baseId) await this.joinWithinRequest(userId, baseId);
  }
  roster(userId: string, id: string, pendingOnly = false): ActivityMemberDTO[] {
    const group = this.visible(userId, id); const admin = this.admin(this.member(id, userId));
    return this.records(id).filter(m => !pendingOnly || m.status === 'pending')
      .filter(m => !this.users.isHiddenPeer(userId, m.userId))
      .filter(m => admin || m.status === 'accepted' || m.userId === userId)
      .filter(m => admin || !group.hideMembers || m.role === 'Admin' || m.userId === userId)
      .map(m => ({ ...m, invitedByActiveUser: m.invitedByUserId === userId, revision: m.updatedAtIso, profile: undefined }));
  }
  summary(userId: string, id: string): ActivityMembersSummaryDto {
    const group = this.dto(userId, this.visible(userId, id)); const rows = this.roster(userId, id);
    return { ownerType: 'community', ownerId: id, acceptedMembers: group.acceptedMembers,
      pendingMembers: group.pendingMembers, capacityTotal: group.acceptedMembers,
      acceptedMemberUserIds: rows.filter(m => m.status === 'accepted').map(m => m.userId),
      pendingMemberUserIds: rows.filter(m => m.status === 'pending').map(m => m.userId) };
  }
  async invite(userId: string, id: string, userIds: readonly string[]): Promise<ActivityMembersInviteResultDTO> {
    const group = this.visible(userId, id);
    if (group.lifecycleStatus === 'under-review' || !this.admin(this.member(id, userId)) || userIds.length > 200) throw new Error('Forbidden');
    const candidates = [...new Set(userIds)].filter(uid => this.users.queryUserById(uid) && !this.users.isHiddenPeer(userId, uid));
    const invitedUserIds = candidates.filter(uid => !this.member(id, uid));
    if (invitedUserIds.length) this.writeMembers(id, invitedUserIds.map(uid => this.newMember(group, uid, 'Member', 'pending', 'invite', userId)));
    candidates.forEach(uid => {
      const member = this.members.communityMembership(id, uid);
      if (member?.status === 'pending' && member.requestKind === 'invite' && member.invitedByUserId === userId)
        this.notifyMembers(group, 'invite', userId, member, [uid], false);
    });
    return { members: this.roster(userId, id), invitedUserIds, rejections: [], group: this.dto(userId, this.groups.find(group.id)!) };
  }
  /** Admission from a validated sharing link for an event in this workspace. */
  async claimEventInvite(groupId: string, inviterProfileId: string, accountId: string): Promise<WorkspaceUserRecord> {
    await this.groups.ready();
    const inviter = this.users.queryUserById(inviterProfileId);
    const recipient = this.users.queryUserById(accountId);
    const group = this.groups.find(groupId);
    const inviterMembership = this.member(groupId, inviter?.accountUserId ?? '');
    if (!group || !recipient || recipient.workspaceGroupId || inviter?.workspaceGroupId !== groupId
        || inviterMembership?.status !== 'accepted' || !group.policy.workspace
        || group.lifecycleStatus === 'deleted' || group.lifecycleStatus === 'under-review'
        || group.moderationStatus && group.moderationStatus !== 'accepted') throw new Error('Forbidden');
    const member = this.members.communityMembership(groupId, accountId);
    if (member?.status === 'blocked' || member?.status === 'pending' && member.communityAction === 'restore') throw new Error('Forbidden');
    if (member?.status !== 'accepted') {
      this.writeMembers(groupId, [this.newMember(group, accountId, 'Member', 'pending', 'invite', inviter.accountUserId!)]);
      await this.action(accountId, groupId, accountId, 'accept');
    }
    const selected = await this.resolveWorkspace(accountId, groupId);
    await this.users.selectWorkspace(accountId, groupId);
    return this.users.queryUserById(selected.profile.id)!;
  }

  async action(userId: string, id: string, targetId: string, action: string): Promise<ActivityMemberActionResultDTO> {
    let group = this.groups.find(id); if (!group) throw new Error('Group not found');
    const stored = this.members.communityMembership(id, targetId); if (!stored) throw new Error('Member not found');
    const target = { ...stored }; const self = userId === targetId;
    const admin = this.admin(this.member(id, userId)); const owner = group.ownerUserId === targetId;
    if (target.communityAction === action && target.communityActor === userId && (['grant-vote', 'revoke-vote'].includes(action) ? admin : self || admin)) {
      return this.finishAction(group, userId, target, action);
    }
    const restoreGroup = action === 'restore' && self && this.canRestoreGroup(group, target);
    if (group.lifecycleStatus === 'deleted' && !restoreGroup) throw new Error('Group not found');
    if (action !== 'restore') this.visible(userId, id);
    if (group.lifecycleStatus === 'under-review' && !['take-over', 'remove', 'restore'].includes(action)) throw new Error('Forbidden');
    switch (action) {
      case 'restore':
        if (!self || !this.restorableMembership(target)) throw new Error('Forbidden');
        if (restoreGroup) group = { ...group, ownerUserId: userId, lifecycleStatus: 'active' };
        target.role = restoreGroup ? 'Admin' : 'Member'; target.organizerOnly = false; target.managerGrantedByUserId = null;
        if (target.status === 'blocked') { target.status = 'pending'; target.role = 'Member'; target.requestKind = 'join'; target.pendingSource = 'member'; }
        else target.status = 'accepted';
        break;
      case 'accept':
        if (target.status !== 'pending' || !(target.requestKind === 'invite' ? self : admin && !self)) throw new Error('Forbidden');
        target.status = 'accepted'; target.requestKind = null; target.pendingSource = null; break;
      case 'remove':
        if (!['accepted', 'pending'].includes(target.status) || !(self || admin && !owner && !this.admin(target))) throw new Error('Forbidden'); target.status = self ? 'deleted' : 'blocked'; target.managerGrantedByUserId = null; break;
      case 'grant-vote': case 'revoke-vote':
        if (!admin || target.status !== 'accepted') throw new Error('Forbidden');
        target.votingEligible = action === 'grant-vote'; break;
      case 'promote-admin':
        if (!admin || self || target.status !== 'accepted' || this.admin(target)) throw new Error('Forbidden'); target.role = 'Admin'; target.managerGrantedByUserId = userId; break;
      case 'step-down-admin':
        if (!self || !this.admin(target)) throw new Error('Forbidden'); target.role = 'Member'; target.organizerOnly = false; target.managerGrantedByUserId = null; break;
      case 'revoke-admin':
        if (!admin || self || owner || !this.admin(target) || target.managerGrantedByUserId !== userId) throw new Error('Forbidden');
        target.role = 'Member'; target.organizerOnly = false; target.managerGrantedByUserId = null; break;
      case 'take-over':
        if (!self || !this.canTakeOver(group, target)) throw new Error('Forbidden');
        group = { ...group, ownerUserId: userId, lifecycleStatus: 'active' };
        target.role = 'Admin'; target.managerGrantedByUserId = null; break;
      case 'set-organizer-only': case 'set-participant':
        if (!self || !this.admin(target)) throw new Error('Forbidden'); target.organizerOnly = action === 'set-organizer-only'; break;
      default: throw new Error('Invalid action');
    }
    target.communityAction = action; target.communityActor = userId;
    target.updatedAtIso = new Date().toISOString(); target.actionAtIso = target.updatedAtIso; target.updatedMs = Date.now();
    if (action === 'accept' && group.policy.workspace) this.users.upsertUser(this.workspaceProfile(group, targetId));
    const rows = this.members.peekRecordsByOwner({ ownerType: 'community', ownerId: id }, true);
    const next = rows.map(m => m.userId === targetId ? target : m);
    const remaining = next.filter(m => m.status === 'accepted' || m.status === 'pending');
    if (!remaining.length) group = { ...group, lifecycleStatus: 'deleted', ownerReleasedAtIso: target.actionAtIso, takeoverCandidates: [] };
    else if ((owner && ['remove', 'step-down-admin'].includes(action)) || !remaining.some(m => this.admin(m))) {
      if (group.lifecycleStatus !== 'under-review') {
        const accepted = remaining.filter(m => m.status === 'accepted' && m.userId !== userId);
        const admins = accepted.filter(m => this.admin(m));
        group = { ...group, lifecycleStatus: 'under-review', ownerReleasedAtIso: target.actionAtIso,
          takeoverCandidates: (admins.length ? admins : accepted).map(m => m.userId) };
      }
    }
    this.groups.save({ ...group, updatedAtIso: target.actionAtIso!, version: group.version + 1 });
    this.members.replaceRecordsByOwner({ ownerType: 'community', ownerId: id }, next);
    if (['deleted', 'blocked'].includes(target.status) && this.users.queryUserById(targetId)?.activeWorkspaceGroupId === id)
      await this.users.selectWorkspace(targetId, null);
    return this.finishAction(this.groups.find(id)!, userId, target, action);
  }

  private finishAction(group: CommunityGroupRecord, userId: string, target: ActivityMemberRecord, action: string): ActivityMemberActionResultDTO {
    if (group.groupType === 'community') {
      this.cases.groupAdminsChanged(group.id);
      this.announcements.membersChanged(group.id);
    }
    const candidates = group.takeoverCandidates ?? [];
    if (group.lifecycleStatus === 'under-review' && group.ownerUserId === target.userId && group.ownerReleasedAtIso === target.actionAtIso)
      this.notifyMembers(group, 'owner-left', userId, target, candidates, true);
    if (action === 'take-over') this.notifyMembers(group, 'takeover', userId, target, candidates, true);
    this.notifyMemberTransition(group, userId, target, action);
    const left = group.lifecycleStatus === 'deleted' || userId === target.userId && target.status === 'deleted';
    return { members: left ? [] : this.roster(userId, group.id), counterOverrides: null, group: this.dto(userId, group) };
  }

  private notifyMemberTransition(group: CommunityGroupRecord, userId: string, target: ActivityMemberRecord, action: string): void {
    if (action === 'restore' && target.status === 'pending') {
      this.notifyMembers(group, 'join-requested', userId, target, this.records(group.id).filter(member => this.admin(member)).map(member => member.userId), false);
    } else if (action === 'accept' || action === 'restore') {
      const recipients = this.records(group.id).filter(member => member.status === 'accepted'
        && (!group.hideMembers || this.admin(member) || member.userId === target.userId)).map(member => member.userId);
      this.notifyMembers(group, 'member-joined', userId, target, recipients, true);
    } else if (action === 'remove') {
      if (group.ownerUserId === target.userId && group.ownerReleasedAtIso === target.actionAtIso) return;
      this.notifyMembers(group, 'member-removed', userId, target,
        [target.userId, ...this.records(group.id).filter(member => this.admin(member)).map(member => member.userId)], true);
    } else if (['promote-admin', 'revoke-admin', 'step-down-admin'].includes(action)) {
      this.notifyMembers(group, 'role-changed', userId, target, [target.userId], true);
    }
  }
  private notifyMembers(group: CommunityGroupRecord, action: string, actorId: string, subject: ActivityMemberRecord,
    recipientIds: readonly string[], attention: boolean): void {
    const sender = this.users.queryUserById(actorId);
    const kind = `community-${action}`;
    this.notifications.append([...new Set(recipientIds)].filter(id => id !== actorId).map(recipientUserId => ({
      id: `${kind}:${subject.id}:${subject.actionAtIso}:${recipientUserId}`, recipientUserId, kind, category: 'user',
      title: group.name, message: group.name, createdAtIso: subject.actionAtIso,
      senderUserId: actorId, senderName: sender?.name, senderAvatarUrl: sender?.images?.[0],
      sourceType: 'community', sourceId: group.id, actionPath: `/game?communityGroupId=${encodeURIComponent(group.id)}`,
      payload: { workspaceGroupId: group.id, workspaceGroupName: group.name, communityGroupId: group.id,
        memberUserId: subject.userId, notification_message_key: `notification.kind.${kind}.message`,
        ...(attention ? { communityAttention: 'members' } : {}) }
    })));
  }
  private visible(userId: string, id: string): CommunityGroupRecord {
    const group = this.groups.find(id); const own = this.member(id, userId);
    if (!group || group.lifecycleStatus === 'deleted' || group.lifecycleStatus === 'under-review' && !own || group.visibility === 'invitation' && !own) throw new Error('Group not found');
    if (group.moderationStatus && group.moderationStatus !== 'accepted' && !own) throw new Error('Group not found');
    return group;
  }
  private records(id: string): ActivityMemberRecord[] {
    return this.members.peekRecordsByOwner({ ownerType: 'community', ownerId: id }).filter(m => ['accepted', 'pending'].includes(m.status));
  }
  private member(id: string, userId: string): ActivityMemberRecord | undefined {
    const record = this.members.communityMembership(id, userId);
    return record?.status === 'accepted' || record?.status === 'pending' ? record : undefined;
  }
  private admin(member: ActivityMemberRecord | undefined): boolean { return member?.status === 'accepted' && member.role === 'Admin'; }
  private writeMembers(id: string, rows: ActivityMemberRecord[]): void {
    const replaced = new Set(rows.map(row => row.userId));
    const retained = this.members.peekRecordsByOwner({ ownerType: 'community', ownerId: id }, true)
      .filter(old => ['accepted', 'pending', 'deleted', 'blocked'].includes(old.status) && !replaced.has(old.userId));
    this.members.replaceRecordsByOwner({ ownerType: 'community', ownerId: id }, [...retained, ...rows]);
  }
  private membersActivity(group: CommunityGroupRecord, own?: ActivityMemberRecord): number {
    if (!own || !['accepted', 'pending'].includes(own.status)) return 0;
    return Math.max(0, own.communityUpdates ?? 0) + this.pendingMembers(group, own);
  }
  private pendingMembers(group: CommunityGroupRecord, own?: ActivityMemberRecord): number {
    return this.admin(own) ? group.pendingMembers ?? 0
      : own?.status === 'pending' && own.requestKind === 'invite' ? 1 : 0;
  }
  private canRestoreGroup(group: CommunityGroupRecord, own?: ActivityMemberRecord): boolean {
    return group.lifecycleStatus === 'deleted' && this.restorableMembership(own) && own?.role === 'Admin'
      && own.status === 'deleted';
  }
  private canTakeOver(group: CommunityGroupRecord, own?: ActivityMemberRecord): boolean {
    return group.lifecycleStatus === 'under-review' && own?.status === 'accepted'
      && (own.role === 'Admin' || !this.members.communityMemberCounts(group.id).hasAdmin);
  }
  private restorableMembership(member: ActivityMemberRecord | undefined): boolean {
    return member?.status === 'blocked' || member?.status === 'deleted' && member.requestKind == null
      && member.communityAction === 'remove' && member.communityActor === member.userId;
  }
  private distanceKm(owner: WorkspaceUserRecord | null, viewer: WorkspaceUserRecord | null): number | null {
    const meters = ActivityUtils.distanceMeters(owner?.locationCoordinates, viewer?.locationCoordinates);
    return meters == null ? null : Math.round(meters / 100) / 10;
  }
  private dto(userId: string, group: CommunityGroupRecord, distanceKm?: number | null): CommunityGroup {
    const member = this.members.communityMembership(group.id, userId);
    const own = member?.status === 'accepted' || member?.status === 'pending' || this.restorableMembership(member) ? member : undefined;
    const owner = this.users.queryUserById(group.ownerUserId); const viewer = this.users.queryUserById(userId);
    if (distanceKm === undefined) distanceKm = this.distanceKm(owner, viewer);
    return { ...group, menuCounters: Object.fromEntries(Object.entries(viewer?.menuCounters ?? {}).filter(([key]) => key.startsWith('groups_'))), canRestoreGroup: this.canRestoreGroup(group, own), canTakeOver: this.canTakeOver(group, own), ownerName: owner?.name ?? '', ownerAvatarUrl: owner?.images?.[0] ?? null,
      role: own?.role === 'Admin' ? 'Admin' : own ? 'Member' : null,
      membershipStatus: own?.status === 'blocked' ? 'blocked' : own?.status === 'deleted' ? 'deleted' : own?.status === 'accepted' ? 'accepted' : own ? 'pending' : null,
      requestKind: own?.requestKind === 'invite' ? 'invite' : own?.requestKind === 'join' ? 'join' : null, organizerOnly: own?.organizerOnly === true,
      acceptedMembers: this.members.communityMemberCounts(group.id).rosterSize,
      pendingMembers: this.pendingMembers(group, own),
      membersActivity: this.membersActivity(group, own),
      moderationPending: this.admin(own) ? group.moderationPending ?? 0 : 0,
      moderationQueueRevision: this.admin(own) ? group.moderationQueueRevision ?? 0 : 0,
      activity: (own?.status === 'accepted' ? this.attention(this.users.queryUserById(groupProfileId(group.id, userId))) : 0)
        + this.membersActivity(group, own) + (this.admin(own) ? group.moderationPending ?? 0 : 0), distanceKm };
  }
  private newMember(group: CommunityGroupRecord, userId: string, role: 'Admin' | 'Member', status: 'accepted' | 'pending', requestKind: 'invite' | 'join' | null, inviter: string | null): ActivityMemberRecord {
    const user = this.users.queryUserById(userId); if (!user) throw new Error('User not found');
    const now = new Date().toISOString(); const ownerKey = `community:${group.id}`;
    return { id: communityMemberId(group.id, userId), ownerKey, ownerType: 'community', ownerId: group.id, userId,
      name: user.name, initials: user.initials || ActivityUtils.initialsFromText(user.name), gender: user.gender,
      city: user.city, statusText: '', role, status, requestKind,
      pendingSource: requestKind ? requestKind === 'invite' ? 'admin' : 'member' : null,
      invitedByActiveUser: false, invitedByUserId: inviter, metAtIso: now, actionAtIso: now,
      metWhere: group.name, avatarUrl: user.images?.[0] ?? '', organizerOnly: false,
      createdMs: Date.now(), updatedMs: Date.now(), createdAtIso: now, updatedAtIso: now };
  }
}
