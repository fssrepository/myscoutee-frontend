import { IntegrationSettingsService } from '@fssrepository/myscoutee-base/app/shared/core/local/source/services/integrations/integration.service';
import { LocalEventsService } from '../events/events.service';
import { LocalCommunityGroupsService } from '../groups/community-groups.service';
import { LocalActivityMembersService } from '../events/activity-members.service';
import { LocalEventsRepository } from '../../repositories/events/events.repository';
import { WorkspaceUsersRepository } from '../../repositories/accounts/workspace-users.repository';
import { partitionEventInvitesByCapacity } from '../../../../base/services/events/activity-invite-capacity.policy';
import type { ActivityMemberDTO } from '../../../../contracts/common/activity.interface';
import { Injectable, inject } from '@angular/core';

import { WorkspaceUserProfileStore } from '../../../../../ui/context/stores/profile/workspace-user-profile.store';
import type { IntegrationSettingsDto, ExternalInviteLinkRequest } from '../../../../contracts/integrations/affiliate.interface';
import { PartnerIntegrationRepository } from '../../repositories/integrations/partner-integration.repository';
import { LocalOperatorRegistryRepository } from '../../repositories/operator/operator-registry.repository';
import { LocalPaymentSummaryMapper } from '../../mappers/payments/payment-summary.mapper';

@Injectable({ providedIn: 'root' })
export class PartnerLocalIntegrationService extends IntegrationSettingsService {
  private readonly eventActions = inject(LocalEventsService);
  private readonly groups = inject(LocalCommunityGroupsService);
  private readonly members = inject(LocalActivityMembersService);
  private readonly events = inject(LocalEventsRepository);
  private readonly users = inject(WorkspaceUsersRepository);
  protected readonly repository = inject(PartnerIntegrationRepository);
  protected readonly operatorRepository = inject(LocalOperatorRegistryRepository);
  protected readonly profile = inject(WorkspaceUserProfileStore);

  async externalInviteLink(request: ExternalInviteLinkRequest): Promise<{url: string}> {
    await this.repository.whenReady();
    await this.waitForRouteDelay('/integrations');
    const user = this.users.queryUserById(request.userId);
    if (!user || request.ownerType === 'asset') throw new Error('Invalid invite target');
    const actor = request.ownerType === 'community' ? user.accountUserId ?? user.id : user.id;
    let landingType = 'dating';
    if (request.ownerType === 'community') {
      const group = await this.groups.readDetail(actor, request.entityId);
      if (group.role !== 'Admin' || group.membershipStatus !== 'accepted') throw new Error('Forbidden');
      landingType = group.groupType ?? 'dating';
    } else this.requireEventInvite(actor, request.entityId);
    if (request.ownerType === 'event' && user.workspaceGroupId) {
      landingType = (await this.groups.readDetail(user.accountUserId ?? user.id, user.workspaceGroupId)).groupType ?? 'dating';
    }
    const result = this.repository.externalInvite(actor, request.ownerType, request.entityId);
    await this.repository.flushToIndexedDb();
    return { url: `${result.url}&mode=${landingType}` };
  }

  async claimExternalInvite(userId: string, token: string) {
    return this.withRouteDelay('/integrations', async () => {
      await this.repository.whenReady();
      const invite = this.repository.findExternalInvite(token);
      if (!invite) return null;
      let user = this.users.queryUserById(userId);
      if (!user) throw new Error('User unavailable');
      if (invite.ownerType === 'community') {
        const actor = user.accountUserId ?? user.id;
        await this.groups.invite(invite.ownerUserId, invite.entityId, [actor]);
        const group = await this.groups.readDetail(actor, invite.entityId);
        if (group.membershipStatus !== 'accepted') {
          await this.groups.action(group.requestKind === 'invite' ? actor : invite.ownerUserId, invite.entityId, actor, 'accept');
        }
        await this.groups.joinWorkspaceBase(actor, invite.entityId);
        await this.users.selectWorkspace(actor, invite.entityId);
        await this.repository.flushToIndexedDb();
        return {groupId: invite.entityId, invitationAvailable: true};
      }
      const event = this.requireEventInvite(invite.ownerUserId, invite.entityId);
      const ownerProfile = this.users.queryUserById(invite.ownerUserId);
      const workspaceGroupId = ownerProfile?.workspaceGroupId ?? null;
      if (Date.parse(event.endAtIso) <= Date.now() || event.cancelled) return {eventId: event.id, workspaceGroupId, invitationAvailable: false};
      if (workspaceGroupId) {
        user = await this.groups.claimEventInvite(workspaceGroupId, invite.ownerUserId, user.accountUserId ?? user.id);
        await this.groups.joinWorkspaceBase(user.accountUserId!, workspaceGroupId);
      }
      if (!workspaceGroupId && user.accountUserId) {
        user = this.users.queryUserById(user.accountUserId);
        if (!user) throw new Error('User unavailable');
      }
      if ((ownerProfile?.workspaceGroupId ?? null) !== (user.workspaceGroupId ?? null)) throw new Error('Forbidden');
      const owner = {ownerType: 'event' as const, ownerId: event.id};
      const current = this.members.peekMembersByOwner(owner);
      const inviterCanInvite = event.adminIds?.includes(invite.ownerUserId) || event.creatorUserId === invite.ownerUserId
        || event.acceptedMemberUserIds?.includes(invite.ownerUserId);
      if (!inviterCanInvite) {
        if (!this.events.queryExploreItems(user.id, true).some(item => item.id === event.id)) throw new Error('Forbidden');
        const result = await this.eventActions.requestJoin(user.id, event.id, { skipLocalRouteDelay: true });
        if (!result || result.membershipStatus === 'unchanged') throw new Error('Event participation is unavailable');
        return {eventId: event.id, workspaceGroupId, invitationAvailable: true};
      }
      if (!current.some(member => member.userId === user.id && ['accepted', 'pending'].includes(member.status))) {
        const now = new Date().toISOString();
        const candidate: ActivityMemberDTO = {id: `event:${event.id}:${user.id}`, userId: user.id, name: user.name,
          initials: user.initials, gender: user.gender, city: user.city, statusText: user.statusText, role: 'Member',
          status: 'pending', pendingSource: 'admin', requestKind: 'invite', invitedByActiveUser: false,
          invitedByUserId: invite.ownerUserId, metAtIso: now, actionAtIso: now, metWhere: event.location, avatarUrl: user.images?.[0] ?? ''};
        const partition = partitionEventInvitesByCapacity(current, [candidate], event.capacityTotal);
        if (!partition.acceptedAdditions.length) throw new Error('Event invitation could not be created');
        await this.members.writeMembersByOwner(owner, [...current, candidate], event.capacityTotal, invite.ownerUserId);
      }
      await this.repository.flushToIndexedDb();
      return {eventId: event.id, workspaceGroupId, invitationAvailable: true};
    });
  }

  private requireEventInvite(actor: string, entityId: string) {
    const event = this.events.queryEventRecordById(actor, entityId);
    if (!event || !(event.adminIds?.includes(actor) || event.creatorUserId === actor || event.acceptedMemberUserIds?.includes(actor) || this.events.queryExploreItems(actor, true).some(item => item.id === entityId))) throw new Error('Forbidden');
    return event;
  }

  protected override async settingsSnapshot(owner: string, admin = false): Promise<IntegrationSettingsDto> {
    const settings = await super.settingsSnapshot(owner, admin);
    if (settings.affiliate?.revenue) {
      const revenue = settings.affiliate.revenue;
      revenue.euroSummary = LocalPaymentSummaryMapper.build(owner,
        Object.entries(revenue.currencies).map(([currency, row]) => ({ currency, gross: row.gross, refunded: row.refunded })));
    }
    return settings;
  }
}
