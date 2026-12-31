import { TestBed } from '@angular/core/testing';
import { SessionService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/session.service';
import { RouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/route-delay.service';
import { LocalEventsService } from '../events/events.service';
import { LocalCommunityGroupsService } from '../groups/community-groups.service';
import { LocalActivityMembersService } from '../events/activity-members.service';
import { LocalEventsRepository } from '../../repositories/events/events.repository';
import { WorkspaceUsersRepository } from '../../repositories/accounts/workspace-users.repository';
import { WorkspaceUserProfileStore } from '../../../../../ui/context/stores/profile/workspace-user-profile.store';
import { PartnerIntegrationRepository } from '../../repositories/integrations/partner-integration.repository';
import { LocalOperatorRegistryRepository } from '../../repositories/operator/operator-registry.repository';
import { PartnerLocalIntegrationService } from './partner-integration.service';

describe('Local external event invitation', () => {
  it('uses the invited workspace type for the landing, even from a different active profile', async () => {
    const { service, users, groups } = setup();
    users.queryUserById.mockReturnValue({ id: 'profile', accountUserId: 'owner', workspaceGroupId: 'another-group' });
    groups.readDetail.mockResolvedValue({role: 'Admin', membershipStatus: 'accepted', groupType: 'work'});
    expect(await service.externalInviteLink({userId: 'profile', ownerType: 'community', entityId: 'work-team'}))
      .toEqual({url: '/game?partnerInvite=t&mode=work'});
    expect(groups.readDetail).toHaveBeenCalledWith('owner', 'work-team');
  });
  it('uses the account profile for a Main event when the recipient is viewing a group, and keeps retries unique', async () => {
    const users: Record<string, any> = {
      owner: {id: 'owner'}, account: {id: 'account', name: 'Recipient', images: []},
      'group-profile': {id: 'group-profile', accountUserId: 'account', workspaceGroupId: 'group'}
    };
    const event = {id: 'event', creatorUserId: 'owner', adminIds: ['owner'], endAtIso: '2099-01-01T00:00:00Z', capacityTotal: 10};
    let members: any[] = [];
    const writeMembersByOwner = vi.fn(async (_owner, updated) => { members = updated; });
    const fixture = setup();
    const { service, events, repository } = fixture;
    repository.findExternalInvite.mockReturnValue({ ownerType: 'event', ownerUserId: 'owner', entityId: 'event' });
    fixture.users.queryUserById.mockImplementation(id => users[id]);
    events.queryEventRecordById.mockReturnValue(event);
    fixture.members.peekMembersByOwner.mockImplementation(() => members);
    fixture.members.writeMembersByOwner.mockImplementation(writeMembersByOwner);
    expect(await service.claimExternalInvite('group-profile', 'token')).toEqual({eventId: 'event', workspaceGroupId: null, invitationAvailable: true});
    expect(members).toHaveLength(1);
    expect(members[0]).toMatchObject({userId: 'account', status: 'pending', requestKind: 'invite', pendingSource: 'admin'});
    await service.claimExternalInvite('group-profile', 'token');
    expect(writeMembersByOwner).toHaveBeenCalledOnce();
    expect(members).toHaveLength(1);
  });

  function setup() {
    const event = { id: 'trip', creatorUserId: 'owner', capacityTotal: 1, endAtIso: '2099-01-01T00:00:00Z' };
    const invite = { ownerUserId: 'organizer', ownerType: 'event', entityId: event.id };
    const repository = {
      whenReady: vi.fn(), flushToIndexedDb: vi.fn(), externalInvite: vi.fn().mockReturnValue({ url: '/game?partnerInvite=t' }),
      findExternalInvite: vi.fn().mockReturnValue(invite), settings: vi.fn(), mcpSettings: vi.fn()
    };
    const events = { queryEventRecordById: vi.fn().mockReturnValue(event), canExploreEvent: vi.fn().mockReturnValue(true) };
    const users = { queryUserById: vi.fn((id: string): any => ({ id })), selectWorkspace: vi.fn() };
    const members = { peekMembersByOwner: vi.fn().mockReturnValue([]), writeMembersByOwner: vi.fn() };
    const eventActions = { requestJoin: vi.fn().mockResolvedValue({ membershipStatus: 'accepted' }) };
    const groups = { readDetail: vi.fn(), invite: vi.fn(), action: vi.fn(), joinWorkspaceBase: vi.fn(), claimEventInvite: vi.fn() };
    TestBed.configureTestingModule({ providers: [
      { provide: LocalEventsService, useValue: eventActions },
      { provide: LocalCommunityGroupsService, useValue: groups },
      { provide: LocalActivityMembersService, useValue: members },
      { provide: LocalEventsRepository, useValue: events },
      { provide: WorkspaceUsersRepository, useValue: users },
      { provide: WorkspaceUserProfileStore, useValue: { activeUserId: () => 'owner' } },
      { provide: SessionService, useValue: { activeUserId: () => 'owner' } },
      { provide: PartnerIntegrationRepository, useValue: repository },
      { provide: LocalOperatorRegistryRepository, useValue: { read: vi.fn() } },
      { provide: RouteDelayService, useValue: { waitForRouteDelay: vi.fn() } }
    ] });
    const service = TestBed.inject(PartnerLocalIntegrationService);
    return { service, repository, users, members, events, eventActions, event, invite, groups };
  }

  it('checks one event for each profile before a public join without loading a roster', async () => {
    const { service, events, eventActions, members } = setup();
    expect(await service.claimExternalInvite('viewer', 't')).toEqual({
      eventId: 'trip', workspaceGroupId: null, invitationAvailable: true
    });
    expect(events.canExploreEvent.mock.calls).toEqual([['organizer', 'trip'], ['viewer', 'trip']]);
    expect(eventActions.requestJoin).toHaveBeenCalledExactlyOnceWith('viewer', 'trip', { skipLocalRouteDelay: true });
    expect(members.peekMembersByOwner).not.toHaveBeenCalled();
    expect(members.writeMembersByOwner).not.toHaveBeenCalled();
  });

  it('rechecks visibility for both sides on claim and reports a refused join', async () => {
    const { service, events, eventActions } = setup();
    const claim = () => service.claimExternalInvite('viewer', 't');
    events.queryEventRecordById.mockReturnValueOnce(null);
    await expect(claim()).rejects.toThrow('Forbidden');
    events.canExploreEvent.mockReturnValueOnce(false).mockReturnValueOnce(true).mockReturnValueOnce(false);
    await expect(claim()).rejects.toThrow('Forbidden');
    await expect(claim()).rejects.toThrow('Forbidden');
    expect(eventActions.requestJoin).not.toHaveBeenCalled();
    eventActions.requestJoin.mockResolvedValueOnce(null).mockResolvedValueOnce({ membershipStatus: 'unchanged' });
    await expect(claim()).rejects.toThrow('Event participation is unavailable');
    await expect(claim()).rejects.toThrow('Event participation is unavailable');
  });

  it('limits direct invitations to the target workspace and its remaining places', async () => {
    const { service, events, users, members, groups, event } = setup();
    events.queryEventRecordById.mockReturnValue({ ...event, acceptedMemberUserIds: ['organizer'] });
    users.queryUserById.mockImplementation(id => ({ id, accountUserId: id === 'direct' ? undefined : 'account', workspaceGroupId: 'work' }));
    groups.claimEventInvite.mockResolvedValueOnce({ id: 'guest', workspaceGroupId: 'other', accountUserId: 'account' })
      .mockResolvedValue({ id: 'guest', workspaceGroupId: 'work', accountUserId: 'account', images: ['avatar'] });
    await expect(service.claimExternalInvite('direct', 't')).rejects.toThrow('Forbidden');
    expect(groups.claimEventInvite).toHaveBeenCalledWith('work', 'organizer', 'direct');
    members.peekMembersByOwner.mockReturnValueOnce([{ userId: 'someone', status: 'accepted' }]);
    await expect(service.claimExternalInvite('profile', 't')).rejects.toThrow('Event invitation could not be created');
    expect(members.writeMembersByOwner).not.toHaveBeenCalled();
    await service.claimExternalInvite('profile', 't');
    expect(groups.claimEventInvite).toHaveBeenCalledWith('work', 'organizer', 'account');
    expect(members.writeMembersByOwner).toHaveBeenCalledExactlyOnceWith({ ownerType: 'event', ownerId: 'trip' },
      [expect.objectContaining({ userId: 'guest', avatarUrl: 'avatar', invitedByUserId: 'organizer' })], 1, 'organizer');
    expect(events.canExploreEvent).not.toHaveBeenCalled();
  });

  it('stops at missing tokens, unknown profiles, cancelled or past events', async () => {
    const { service, repository, users, events, eventActions, event } = setup();
    repository.findExternalInvite.mockReturnValueOnce(null);
    expect(await service.claimExternalInvite('viewer', 'expired')).toBeNull();
    users.queryUserById.mockReturnValueOnce(null);
    await expect(service.claimExternalInvite('unknown', 't')).rejects.toThrow('User unavailable');
    users.queryUserById.mockReturnValueOnce({ id: 'profile', accountUserId: 'gone' })
      .mockReturnValueOnce({ id: 'organizer' }).mockReturnValueOnce(null);
    await expect(service.claimExternalInvite('profile', 't')).rejects.toThrow('User unavailable');
    events.queryEventRecordById.mockReturnValueOnce({ ...event, cancelled: true })
      .mockReturnValueOnce({ ...event, endAtIso: '2000-01-01' });
    for (let attempt = 0; attempt < 2; attempt++) {
      expect(await service.claimExternalInvite('viewer', 't')).toMatchObject({ invitationAvailable: false });
    }
    expect(eventActions.requestJoin).not.toHaveBeenCalled();
  });

  it('accepts a group invite as the account and a pending request as the administrator', async () => {
    const { service, repository, users, groups } = setup();
    repository.findExternalInvite.mockReturnValue({ ownerUserId: 'host', ownerType: 'community', entityId: 'club' });
    users.queryUserById.mockReturnValueOnce({ id: 'profile', accountUserId: 'account' });
    groups.readDetail.mockResolvedValueOnce({ requestKind: 'invite' }).mockResolvedValueOnce({ requestKind: 'request' })
      .mockResolvedValue({ membershipStatus: 'accepted' });
    for (const id of ['profile', 'guest', 'guest']) {
      expect(await service.claimExternalInvite(id, 't')).toEqual({ groupId: 'club', invitationAvailable: true });
    }
    expect(groups.action.mock.calls).toEqual([
      ['account', 'club', 'account', 'accept'], ['host', 'club', 'guest', 'accept']
    ]);
    expect(users.selectWorkspace).toHaveBeenCalledWith('account', 'club');
    expect(groups.joinWorkspaceBase).toHaveBeenCalledWith('guest', 'club');
  });

  it('selects the event landing from the organizer profile and rejects non-admin group links', async () => {
    const { service, repository, users, groups, events, event } = setup();
    const link = (ownerType: 'asset' | 'community' | 'event') => service.externalInviteLink({ userId: 'viewer', ownerType, entityId: 'trip' });
    users.queryUserById.mockReturnValueOnce(null);
    await expect(link('event')).rejects.toThrow('Invalid invite target');
    await expect(link('asset')).rejects.toThrow('Invalid invite target');
    groups.readDetail.mockResolvedValueOnce({ role: 'Member' }).mockResolvedValueOnce({ role: 'Admin' })
      .mockResolvedValueOnce({ role: 'Admin', membershipStatus: 'accepted' });
    await expect(link('community')).rejects.toThrow('Forbidden');
    await expect(link('community')).rejects.toThrow('Forbidden');
    expect(repository.externalInvite).not.toHaveBeenCalled();
    expect((await link('community')).url).toContain('&mode=dating');
    events.queryEventRecordById.mockReturnValue({ ...event, adminIds: ['viewer'] });
    users.queryUserById.mockReturnValueOnce({ id: 'viewer', workspaceGroupId: 'club', accountUserId: 'owner' })
      .mockReturnValueOnce({ id: 'viewer', workspaceGroupId: 'club' });
    groups.readDetail.mockResolvedValueOnce({ groupType: 'community' }).mockResolvedValue({});
    expect((await link('event')).url).toContain('&mode=community');
    expect(groups.readDetail).toHaveBeenCalledWith('owner', 'club');
    expect((await link('event')).url).toContain('&mode=dating');
    expect((await link('event')).url).toContain('&mode=dating');
  });

  it('adds a local currency summary only if affiliate revenue is present', async () => {
    const { service, repository } = setup();
    repository.settings.mockReturnValueOnce({}).mockReturnValueOnce({
      affiliate: { revenue: { currencies: { EUR: { gross: 20, refunded: 5 } } } }
    });
    expect((await service.loadSettings()).affiliate).toBeUndefined();
    const settings = await service.loadSettings(true);
    expect(settings.affiliate?.revenue?.euroSummary).toMatchObject({ currency: 'EUR', gross: 20, refunded: 5, net: 15 });
  });
});
