import { GroupWorkspaceContextService } from '../../../../base/services/groups/group-workspace-context.service';
import { LocalCommunityAnnouncementsRepository } from '../../repositories/community/community-announcements.repository';
import { LocalCommunityCasesRepository } from '../../repositories/community/community-cases.repository';
import { GROUP_TYPES, baseGroupId, isBaseGroupId, groupType } from '../../../../contracts/groups/group-type';
import { WorkspaceNotificationsRepository } from '../../repositories/notifications/workspace-notifications.repository';
import { WorkspaceUsersMapper } from '../../mappers/accounts/workspace-user.mapper';
import type { WorkspaceUserRecord } from '../../entity/accounts/workspace-user.entity';
import { Injectable, inject } from '@angular/core';
import { AppUtils } from '@fssrepository/myscoutee-base/app/shared/core/base/app-utils';
import { LocalRouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/local/source/services/platform/route-delay.service';
import { LocalCommunityGroupsRepository } from '../../repositories/groups/community-groups.repository';
import { LocalActivityMembersRepository } from '../../repositories/events/activity-members.repository';
import { WorkspaceUsersRepository } from '../../repositories/accounts/workspace-users.repository';
import { LocalAdminModerationRepository } from '../../repositories/content/admin-moderation.repository';
import type { CommunityGroupRecord } from '../../entity/groups/community-group.entity';
import type { ActivityMemberRecord } from '../../entity/common/activity.entity';
import type { ICommunityGroupsService, GroupSyncRequest, GroupSyncResponse, CommunityGroup, SaveCommunityGroup, GroupFilters, GroupCounters, GroupWorkspace, GroupWorkspaceSelection } from '../../../../contracts/groups/community-group.interface';
import { GROUP_CATEGORIES, groupCounters, communityGroupSummary, groupSort, groupMembershipBucket, type CommunityGroupSummary } from '../../../../contracts/groups/community-group.interface';
import type { ListQuery, PageResult } from '@fssrepository/myscoutee-components';
import type { ActivityMemberDTO, ActivityMemberActionResultDTO, ActivityMembersSummaryDto, ActivityMembersInviteResultDTO } from '../../../../contracts/common/activity.interface';

@Injectable({ providedIn: 'root' })
export class LocalCommunityGroupsService extends LocalRouteDelayService implements ICommunityGroupsService {
  private readonly workspace = inject(GroupWorkspaceContextService);
  private enabled(group: CommunityGroupRecord): boolean {
    return this.workspace.enabledTypes().includes(groupType(group.groupType));
  }
  private readonly announcements = inject(LocalCommunityAnnouncementsRepository);
  private readonly notifications = inject(WorkspaceNotificationsRepository);
  private readonly groups = inject(LocalCommunityGroupsRepository);
  private readonly cases = inject(LocalCommunityCasesRepository);
  private readonly members = inject(LocalActivityMembersRepository);
  private readonly users = inject(WorkspaceUsersRepository);
  private readonly reports = inject(LocalAdminModerationRepository);
  async sync(userId: string, request: GroupSyncRequest, signal?: AbortSignal): Promise<GroupSyncResponse> {
    await this.groups.ready();
    const page = await this.page(userId, { page: 0, pageSize: Math.max(1, this.groups.records().length), filters: request, sort: request.sort }, signal);
    const known = new Map(request.knownItems.map(item => [item.id, item.revision]));
    const ids = new Set(page.items.map(group => group.id));
    const tail = page.items.findIndex(group => group.id === request.tailId);
    const window = tail < 0 ? known.size + Math.min(request.limit, 50) : tail + 1;
    return { upserts: page.items.filter((group, index) => (index < window || known.has(group.id)) && JSON.stringify(group) !== known.get(group.id)),
      removedIds: [...known.keys()].filter(id => !ids.has(id)), total: page.total ?? page.items.length };
  }
  async workspaces(userId: string): Promise<GroupWorkspace[]> {
    await this.groups.ready();
    return this.groups.records().filter(g => this.enabled(g) && g.lifecycleStatus !== 'deleted').flatMap(group => {
      const member = this.member(group.id, userId);
      const profile = this.users.queryUserById(this.profileId(group.id, userId));
      return member && ['accepted', 'pending'].includes(member.status)
        ? [{ groupId: group.id, profileId: profile?.id ?? null, name: group.name, role: member.role, category: group.category, groupType: groupType(group.groupType),
          membershipStatus: member.status as 'accepted' | 'pending', requestKind: member.requestKind === 'invite' ? 'invite' as const : member.requestKind === 'join' ? 'join' as const : null, membersActivity: this.membersActivity(group, member),
          activity: (member.status === 'accepted' ? this.attention(profile) : 0) + this.membersActivity(group, member) + (this.admin(member) ? group.moderationPending ?? 0 : 0),
          moderationPending: this.admin(member) ? group.moderationPending ?? 0 : 0,
          moderationQueueRevision: this.admin(member) ? group.moderationQueueRevision ?? 0 : 0,
          policy: structuredClone(group.policy) }] : [];
    }).sort((a, b) => a.name.localeCompare(b.name) || a.groupId.localeCompare(b.groupId));
  }
  async resolveWorkspace(userId: string, groupId: string | null, restore = false): Promise<GroupWorkspaceSelection> {
    await this.groups.ready();
    const types = this.workspace.enabledTypes();
    const saved = groupId ? this.groups.find(groupId) : null;
    const unavailable = groupId ? !saved || !this.enabled(saved) : !types.includes('dating');
    if (unavailable && !restore) throw new Error('Forbidden');
    const choices = groupId || unavailable ? (await this.workspaces(userId))
      .filter(w => w.membershipStatus === 'accepted' && w.policy.workspace && w.profileId) : [];
    if (unavailable) {
      const fallback = types.find(type => type === 'dating' || choices.some(w => w.groupId === baseGroupId(type)));
      if (!fallback) throw new Error('Forbidden');
      groupId = baseGroupId(fallback);
    }
    const workspace = choices.find(w => w.groupId === groupId);
    if (groupId && !workspace) throw new Error('Forbidden');
    const profile = this.users.queryUserById(workspace?.profileId ?? userId);
    if (!profile) throw new Error('Profile not found');
    return { workspace: workspace ?? null, profile: WorkspaceUsersMapper.toDto(profile),
      accountProfile: workspace ? WorkspaceUsersMapper.toDto(this.users.queryUserById(userId)!) : null };
  }
  private profileId(groupId: string, userId: string): string { return `group:${groupId}:${userId}`; }
  private admit(group: CommunityGroupRecord, accountId: string): void {
    const id = this.profileId(group.id, accountId);
    if (!group.policy.workspace) return;
    const existing = this.users.queryUserById(id);
    if (existing) { this.users.upsertUser(existing); return; }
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
    this.users.upsertUser(fields);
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
  async page(userId: string, query: ListQuery<GroupFilters>, signal?: AbortSignal): Promise<PageResult<CommunityGroupSummary, GroupCounters>> {
    signal?.throwIfAborted();
    const [, response] = await Promise.all([
      this.waitForRouteDelay('/groups'),
      (async (): Promise<PageResult<CommunityGroupSummary, GroupCounters>> => {
        await this.groups.ready();
        signal?.throwIfAborted();
        const bucket = query.filters?.bucket ?? 'explore';
        const rows = this.groups.records().filter(g => this.enabled(g) && (g.lifecycleStatus !== 'deleted' || bucket === 'trash')).filter(g => {
          const trashed = this.restorableMembership(this.members.peekRecordsByOwner({ ownerType: 'community', ownerId: g.id }, true).find(m => m.userId === userId));
          if (bucket === 'trash') return trashed;
          const own = this.member(g.id, userId);
          const admin = this.admin(own);
          if (bucket === 'hosting') return admin;
          if (bucket === 'invitations') return own?.status === 'pending' && own.requestKind === 'invite';
          if (bucket === 'pending') return own?.status === 'pending' && own.requestKind !== 'invite';
          if (bucket === 'participation') return !admin && own?.status === 'accepted';
          return g.lifecycleStatus !== 'under-review' && !own && !trashed && g.visibility !== 'invitation'
            && (!g.moderationStatus || g.moderationStatus === 'accepted');
        }).filter(g => !query.filters?.category || query.filters.category === g.category)
          .map(g => this.dto(userId, g)).sort((a, b) =>
            Number(isBaseGroupId(b.id)) - Number(isBaseGroupId(a.id)) || (groupSort(bucket, query.sort) === 'distance'
              ? (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity)
              : b.updatedAtIso.localeCompare(a.updatedAtIso)) || a.id.localeCompare(b.id));
        const offset = Number(query.cursor ?? 0);
        if (!Number.isInteger(offset) || offset < 0) throw new Error('Invalid cursor');
        const items = rows.slice(offset, offset + query.pageSize).map(communityGroupSummary);
        return { items, total: rows.length, nextCursor: offset + items.length < rows.length ? `${offset + items.length}` : null,
          context: groupCounters(this.users.queryUserById(userId)?.menuCounters) };

      })()
    ]);
    signal?.throwIfAborted();
    return response;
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
      groupType: groupType(request.groupType ?? existing?.groupType),
      policy: structuredClone(request.policy), createdAtIso: existing?.createdAtIso ?? now, updatedAtIso: now,
      version: (existing?.version ?? -1) + 1, pendingMembers: existing?.pendingMembers ?? 0, moderationStatus: existing?.moderationStatus,
      moderationPending: existing?.moderationPending, moderationQueueRevision: existing?.moderationQueueRevision,
      lifecycleStatus: existing?.lifecycleStatus, ownerReleasedAtIso: existing?.ownerReleasedAtIso, takeoverCandidates: existing?.takeoverCandidates
    };
    if (!this.enabled(group)) throw new Error('Forbidden');
    this.groups.save(group);
    if (!existing) this.writeMembers(group.id, [this.newMember(group, request.userId, 'Admin', 'accepted', null, request.userId)]);
    this.records(group.id).filter(m => m.status === 'accepted').forEach(m => this.admit(group, m.userId));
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
      const existing = this.members.peekRecordsByOwner({ ownerType: 'community', ownerId: groupId }, true).find(m => m.userId === userId);
      if (existing?.status === 'blocked') throw new Error('Forbidden');
      if (own?.status !== 'accepted') {
        this.writeMembers(groupId, [...this.records(groupId).filter(m => m.userId !== userId),
          this.newMember(group, userId, 'Member', 'accepted', null, null)]);
        this.admit(group, userId);
      }
      return this.dto(userId, group);
    }
    if (own && ['accepted', 'pending'].includes(own.status)) {
      if (own.status === 'pending' && own.requestKind === 'join')
        this.notifyMembers(group, 'join-requested', userId, own, this.records(groupId).filter(member => this.admin(member)).map(member => member.userId), false);
      return this.dto(userId, group);
    }
    if (group.visibility === 'invitation') throw new Error('Forbidden');
    const requested = this.newMember(group, userId, 'Member', 'pending', 'join', null);
    this.writeMembers(groupId, [...this.records(groupId).filter(m => m.userId !== userId), requested]);
    this.notifyMembers(group, 'join-requested', userId, requested, this.records(groupId).filter(member => this.admin(member)).map(member => member.userId), false);
    return this.dto(userId, group);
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
    const rows = this.records(id);
    const candidates = [...new Set(userIds)].filter(uid => this.users.queryUserById(uid) && !this.users.isHiddenPeer(userId, uid));
    const invitedUserIds = candidates.filter(uid => !rows.some(m => m.userId === uid));
    this.writeMembers(id, [...rows, ...invitedUserIds.map(uid => this.newMember(group, uid, 'Member', 'pending', 'invite', userId))]);
    for (const member of this.records(id)) if (candidates.includes(member.userId) && member.status === 'pending'
      && member.requestKind === 'invite' && member.invitedByUserId === userId)
      this.notifyMembers(group, 'invite', userId, member, [member.userId], false);
    return { members: this.roster(userId, id), invitedUserIds, rejections: [], group: this.dto(userId, group) };
  }
  /** Admission from a validated sharing link for an event in this workspace. */
  async claimEventInvite(groupId: string, inviterProfileId: string, accountId: string): Promise<WorkspaceUserRecord> {
    await this.groups.ready();
    const inviter = this.users.queryUserById(inviterProfileId);
    const recipient = this.users.queryUserById(accountId);
    const group = this.groups.find(groupId);
    const inviterMembership = this.member(groupId, inviter?.accountUserId ?? '');
    if (!group || !this.enabled(group) || !recipient || recipient.workspaceGroupId || inviter?.workspaceGroupId !== groupId
        || inviterMembership?.status !== 'accepted' || !group.policy.workspace
        || group.lifecycleStatus === 'deleted' || group.lifecycleStatus === 'under-review'
        || group.moderationStatus && group.moderationStatus !== 'accepted') throw new Error('Forbidden');
    const member = this.members.peekRecordsByOwner({ownerType: 'community', ownerId: groupId}, true).find(m => m.userId === accountId);
    if (member?.status === 'blocked' || member?.status === 'pending' && member.communityAction === 'restore') throw new Error('Forbidden');
    if (member?.status !== 'accepted') {
      this.writeMembers(groupId, [...this.records(groupId).filter(m => m.userId !== accountId),
        this.newMember(group, accountId, 'Member', 'pending', 'invite', inviter.accountUserId!)]);
      await this.action(accountId, groupId, accountId, 'accept');
    }
    const selected = await this.resolveWorkspace(accountId, groupId);
    await this.users.selectWorkspace(accountId, groupId);
    return this.users.queryUserById(selected.profile.id)!;
  }

  async action(userId: string, id: string, targetId: string, action: string): Promise<ActivityMemberActionResultDTO> {
    let group = this.groups.find(id); if (!group || !this.enabled(group)) throw new Error('Group not found');
    const rows = this.members.peekRecordsByOwner({ ownerType: 'community', ownerId: id }, true);
    const stored = rows.find(m => m.userId === targetId); if (!stored) throw new Error('Member not found');
    const target = { ...stored }; const self = userId === targetId;
    const admin = this.admin(this.member(id, userId)); const owner = group.ownerUserId === targetId;
    if (target.communityAction === action && target.communityActor === userId && (['grant-vote', 'revoke-vote'].includes(action) ? admin : self || admin)) {
      if (group.groupType === 'community') { this.cases.groupAdminsChanged(id); this.announcements.membersChanged(id); }
      this.notifyMemberTransition(group, userId, target, action);
      if (action === 'take-over') this.notifyMembers(group, 'takeover', userId, target, group.takeoverCandidates ?? [], true);
      if (group.lifecycleStatus === 'under-review' && group.ownerUserId === target.userId && group.ownerReleasedAtIso === target.actionAtIso)
        this.notifyMembers(group, 'owner-left', userId, target, group.takeoverCandidates ?? [], true);
      return { members: group.lifecycleStatus === 'deleted' || self && target.status === 'deleted' ? [] : this.roster(userId, id), counterOverrides: null, group: this.dto(userId, group) };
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
        if (!self || !this.canTakeOver(group, rows, target)) throw new Error('Forbidden');
        group = { ...group, ownerUserId: userId, lifecycleStatus: 'active' };
        target.role = 'Admin'; target.managerGrantedByUserId = null; break;
      case 'set-organizer-only': case 'set-participant':
        if (!self || !this.admin(target)) throw new Error('Forbidden'); target.organizerOnly = action === 'set-organizer-only'; break;
      default: throw new Error('Invalid action');
    }
    if (stored.status === target.status && stored.role === target.role
      && !['set-organizer-only', 'set-participant', 'take-over', 'grant-vote', 'revoke-vote'].includes(action))
      return { members: this.roster(userId, id), counterOverrides: null, group: this.dto(userId, group) };
    target.communityAction = action; target.communityActor = userId;
    target.updatedAtIso = new Date().toISOString(); target.actionAtIso = target.updatedAtIso; target.updatedMs = Date.now();
    if (action === 'accept') this.admit(group, targetId);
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
    this.writeMembers(id, next);
    if (group.groupType === 'community') { this.cases.groupAdminsChanged(id); this.announcements.membersChanged(id); }
    if (group.lifecycleStatus === 'under-review' && group.ownerUserId === target.userId && group.ownerReleasedAtIso === target.actionAtIso)
      this.notifyMembers(group, 'owner-left', userId, target, group.takeoverCandidates ?? [], true);
    if (action === 'take-over') this.notifyMembers(group, 'takeover', userId, target, group.takeoverCandidates ?? [], true);
    if (['deleted', 'blocked'].includes(target.status) && this.users.queryUserById(targetId)?.activeWorkspaceGroupId === id)
      await this.users.selectWorkspace(targetId, null);
    this.notifyMemberTransition(group, userId, target, action);
    return { members: group.lifecycleStatus === 'deleted' || self && target.status === 'deleted' ? [] : this.roster(userId, id), counterOverrides: null, group: this.dto(userId, group) };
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
      title: group.name, message: group.name, createdAtIso: subject.actionAtIso ?? new Date().toISOString(),
      senderUserId: actorId, senderName: sender?.name, senderAvatarUrl: sender?.images?.[0],
      sourceType: 'community', sourceId: group.id, actionPath: `/game?communityGroupId=${encodeURIComponent(group.id)}`,
      payload: { workspaceGroupId: group.id, workspaceGroupName: group.name, communityGroupId: group.id,
        memberUserId: subject.userId, notification_message_key: `notification.kind.${kind}.message`,
        ...(attention ? { communityAttention: 'members' } : {}) }
    })));
  }
  private visible(userId: string, id: string): CommunityGroupRecord {
    const group = this.groups.find(id); const own = this.member(id, userId);
    if (!group || !this.enabled(group) || group.lifecycleStatus === 'deleted' || group.lifecycleStatus === 'under-review' && !own || group.visibility === 'invitation' && (!own || !['accepted', 'pending'].includes(own.status))) throw new Error('Group not found');
    if (group.moderationStatus && group.moderationStatus !== 'accepted' && !own) throw new Error('Group not found');
    return group;
  }
  private records(id: string): ActivityMemberRecord[] {
    return this.members.peekRecordsByOwner({ ownerType: 'community', ownerId: id }).filter(m => ['accepted', 'pending'].includes(m.status));
  }
  private member(id: string, userId: string): ActivityMemberRecord | undefined { return this.records(id).find(m => m.userId === userId); }
  private admin(member: ActivityMemberRecord | undefined): boolean { return member?.status === 'accepted' && member.role === 'Admin'; }
  private writeMembers(id: string, rows: ActivityMemberRecord[]): void {
    const retained = this.members.peekRecordsByOwner({ ownerType: 'community', ownerId: id }, true)
      .filter(old => ['deleted', 'blocked'].includes(old.status) && !rows.some(row => row.userId === old.userId));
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
  private canTakeOver(group: CommunityGroupRecord, rows: ActivityMemberRecord[], own?: ActivityMemberRecord): boolean {
    return group.lifecycleStatus === 'under-review' && own?.status === 'accepted'
      && (own.role === 'Admin' || !rows.some(m => this.admin(m)));
  }
  private restorableMembership(member: ActivityMemberRecord | undefined): boolean {
    return member?.status === 'blocked' || member?.status === 'deleted' && member.requestKind == null
      && member.communityAction === 'remove' && member.communityActor === member.userId;
  }
  private dto(userId: string, group: CommunityGroupRecord): CommunityGroup {
    group = this.groups.find(group.id) ?? group;
    const rows = this.records(group.id);
    const own = rows.find(m => m.userId === userId) ?? this.members.peekRecordsByOwner({ ownerType: 'community', ownerId: group.id }, true)
      .find(m => m.userId === userId && this.restorableMembership(m));
    const owner = this.users.queryUserById(group.ownerUserId); const viewer = this.users.queryUserById(userId);
    const a = owner?.locationCoordinates; const b = viewer?.locationCoordinates;
    let distanceKm: number | null = null;
    if (a && b) {
      const rad = Math.PI / 180;
      const h = Math.sin((b.latitude - a.latitude) * rad / 2) ** 2 + Math.cos(a.latitude * rad)
        * Math.cos(b.latitude * rad) * Math.sin((b.longitude - a.longitude) * rad / 2) ** 2;
      distanceKm = Math.round(12742 * Math.asin(Math.sqrt(Math.min(1, h))) * 10) / 10;
    }
    return { ...group, menuCounters: Object.fromEntries(Object.entries(this.users.queryUserById(userId)?.menuCounters ?? {}).filter(([key]) => key.startsWith('groups_'))), canRestoreGroup: this.canRestoreGroup(group, own), canTakeOver: this.canTakeOver(group, rows, own), ownerName: owner?.name ?? '', ownerAvatarUrl: owner?.images?.[0] ?? null,
      role: own?.role === 'Admin' ? 'Admin' : own ? 'Member' : null,
      membershipStatus: own?.status === 'blocked' ? 'blocked' : own?.status === 'deleted' ? 'deleted' : own?.status === 'accepted' ? 'accepted' : own ? 'pending' : null,
      requestKind: own?.requestKind === 'invite' ? 'invite' : own?.requestKind === 'join' ? 'join' : null, organizerOnly: own?.organizerOnly === true,
      acceptedMembers: rows.filter(m => m.status === 'accepted').length,
      pendingMembers: this.pendingMembers(group, own),
      membersActivity: this.membersActivity(group, own),
      moderationPending: this.admin(own) ? group.moderationPending ?? 0 : 0,
      moderationQueueRevision: this.admin(own) ? group.moderationQueueRevision ?? 0 : 0,
      activity: (own?.status === 'accepted' ? this.attention(this.users.queryUserById(this.profileId(group.id, userId))) : 0)
        + this.membersActivity(group, own) + (this.admin(own) ? group.moderationPending ?? 0 : 0), distanceKm };
  }
  private newMember(group: CommunityGroupRecord, userId: string, role: 'Admin' | 'Member', status: 'accepted' | 'pending', requestKind: 'invite' | 'join' | null, inviter: string | null): ActivityMemberRecord {
    const user = this.users.queryUserById(userId); if (!user) throw new Error('User not found');
    const now = new Date().toISOString(); const ownerKey = `community:${group.id}`;
    return { id: `${ownerKey}:${userId}`, ownerKey, ownerType: 'community', ownerId: group.id, userId,
      name: user.name, initials: user.initials || AppUtils.initialsFromText(user.name), gender: user.gender,
      city: user.city, statusText: '', role, status, requestKind,
      pendingSource: requestKind ? requestKind === 'invite' ? 'admin' : 'member' : null,
      invitedByActiveUser: false, invitedByUserId: inviter, metAtIso: now, actionAtIso: now,
      metWhere: group.name, avatarUrl: user.images?.[0] ?? '', organizerOnly: false,
      createdMs: Date.now(), updatedMs: Date.now(), createdAtIso: now, updatedAtIso: now };
  }
}
