import { TestBed } from '@angular/core/testing';
import { SessionService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/session.service';
import { RouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/route-delay.service';
import { LOCAL_ADAPTER, HTTP_ADAPTER, TRANSPORT_ADAPTERS } from '../../product-adapters';
import { CommunityCasesService } from '../community/community-cases.service';
import { GroupWorkspaceContextService } from '../groups/group-workspace-context.service';
import { CommunityGroupChangesStore } from '../../../../ui/context/stores/community/community-group-changes.store';
import { ActivityStore } from '../../../../ui/context/stores/activity/activity.store';
import { WorkspaceUserProfileStore } from '../../../../ui/context/stores/profile/workspace-user-profile.store';
import type { ActivityMemberDTO } from '../../../contracts/common/activity.interface';
import { ActivityMembersService } from './activity-members.service';

const event = { ownerType: 'event', ownerId: 'trip' } as const;
const community = { ownerType: 'community', ownerId: 'team' } as const;
const chat = { ownerType: 'chat', ownerId: 'room' } as const;
const support = { ownerType: 'case', ownerId: 'case' } as const;
const counts = { ...event, acceptedMembers: 3, pendingMembers: 2, capacityTotal: 7 };
const summary = { ...counts, acceptedMemberUserIds: ['a'], pendingMemberUserIds: ['b'] };
const pending = { id: 'm', userId: 'guest', status: 'pending', requestKind: 'invite',
  invitedByUserId: ' profile ', involvements: [{ title: 'Weekend' }] } as unknown as ActivityMemberDTO;

function setup(local = false) {
  const profile = { activeUserId: vi.fn(() => ' profile '), getActiveUserId: () => 'profile' };
  const delay = { waitForRouteDelay: vi.fn(), resolveIntervalMs: vi.fn(() => 4200) };
  const changes = { publish: vi.fn() };
  const activity = { emitActivityMembersSync: vi.fn(), captureUserCounterSyncToken: vi.fn(() => 'token'),
    applyCanonicalCounterOverrides: vi.fn() };
  const invites = { members: [pending], rejections: [{ userId: 'busy', reason: 'capacity-full' }], invitedUserIds: ['guest'] };
  const adapter = { peekMembersByOwner: vi.fn(() => [pending]), queryMembersByOwner: vi.fn().mockResolvedValue([pending]),
    peekCountsByOwner: vi.fn().mockReturnValue(counts), peekSummaryByOwner: vi.fn().mockReturnValue(summary),
    replaceMembersByOwner: vi.fn(),
    syncMembersByOwner: vi.fn().mockResolvedValue({ upserts: [pending], removedIds: ['old'], total: 3 }),
    inviteEventMembers: vi.fn().mockResolvedValue(invites), inviteChatMembers: vi.fn().mockResolvedValue(invites),
    applyMemberAction: vi.fn().mockResolvedValue({ members: [pending], counterOverrides: { chats: 4 } }) };
  const group = { id: 'team' };
  const groups = { summary: vi.fn(() => ({ ...summary, ...community })), roster: vi.fn(() => [pending]),
    invite: vi.fn().mockResolvedValue({ ...invites, group }), action: vi.fn().mockResolvedValue({ members: [], group }) };
  const detail = { id: 'case', version: 3, membershipStatus: 'invited', ownerAccountId: 'other', members: [
    { accountId: 'other', status: 'accepted', name: 'Owner' }, { accountId: 'account', status: 'invited', name: 'Me' }
  ] };
  const cases = { detail: vi.fn().mockResolvedValue(detail), action: vi.fn().mockResolvedValue(detail) };
  TestBed.configureTestingModule({ providers: [
    { provide: SessionService, useValue: {} },
    { provide: RouteDelayService, useValue: delay },
    { provide: WorkspaceUserProfileStore, useValue: profile },
    { provide: GroupWorkspaceContextService, useValue: { accountId: () => 'account' } },
    { provide: CommunityGroupChangesStore, useValue: changes },
    { provide: CommunityCasesService, useValue: cases },
    { provide: ActivityStore, useValue: activity },
    { provide: TRANSPORT_ADAPTERS, useValue: { reference: (id: unknown) =>
      id === LOCAL_ADAPTER.COMMUNITY_GROUPS ? groups
        : id === (local ? LOCAL_ADAPTER.ACTIVITY_MEMBERS : HTTP_ADAPTER.ACTIVITY_MEMBERS) ? adapter : {} } }
  ] });
  const api = TestBed.inject(ActivityMembersService);
  vi.spyOn(api as any, 'resolveRouteMode').mockReturnValue(local ? 'local' : 'http');
  return { api, adapter, activity, profile, changes, groups, cases, detail, invites, delay };
}

describe('Activity membership routing', () => {
  it('resolves known owners by counts, falls back to events and copies requested members only', async () => {
    const { api, adapter, delay } = setup();
    expect(api.pollIntervalMs()).toBe(4200);
    await api.waitForMembersRouteDelay();
    expect(delay.waitForRouteDelay).not.toHaveBeenCalled();
    expect(api.peekCountsByOwner(event)).toEqual(counts);
    expect(api.peekMembersByOwnerId(' trip ')[0]).toMatchObject({ invitedByUserId: 'profile', invitedByActiveUser: true });
    expect(adapter.peekSummaryByOwner).not.toHaveBeenCalled();
    expect(api.peekSummaryByOwner(event)).toEqual(summary);
    expect(adapter.queryMembersByOwner).not.toHaveBeenCalled();
    expect((await api.queryMembersByOwnerId('trip'))[0].involvements).not.toBe(pending.involvements);
    const patch = await api.syncMembersByOwner(event, []);
    expect(patch).toMatchObject({ upserts: [{ invitedByActiveUser: true }], removedIds: ['old'], total: 3 });
    adapter.peekCountsByOwner.mockReturnValue(null);
    await api.queryMembersByOwnerId('trip', { pendingOnly: true });
    expect(adapter.queryMembersByOwner).toHaveBeenLastCalledWith(event, { pendingOnly: true });
    expect(api.peekMembersByOwnerId(' ')).toEqual([]);
    expect(await api.queryMembersByOwnerId(' ')).toEqual([]);
  });

  it('persists pending inviters, strips view state and emits scoped counts except for single rentals', async () => {
    const { api, adapter, activity, profile } = setup();
    const scope = { eventId: ' e ', subEventId: ' s ' };
    await api.replaceMembersByOwnerId(' ', []);
    expect(adapter.replaceMembersByOwner).not.toHaveBeenCalled();
    await api.replaceMembersByOwnerId(' trip ', [pending,
      { ...pending, requestKind: 'waitlist-invite', invitedByUserId: null, invitedByActiveUser: true },
      { ...pending, requestKind: 'approval', invitedByUserId: undefined, invitedByActiveUser: false },
      { ...pending, status: 'accepted' }, { ...pending, requestKind: null }], 8, scope);
    const [owner, rows, capacity, actor, options] = adapter.replaceMembersByOwner.mock.calls[0];
    expect([owner, capacity, actor, options]).toEqual([event, 8, 'profile', scope]);
    expect(rows.map((m: ActivityMemberDTO) => [m.invitedByUserId, m.invitedByActiveUser])).toEqual([
      ['profile', true], ['profile', true], [null, false], [null, false], [null, false]
    ]);
    expect(rows[0]).not.toHaveProperty('involvements');
    expect(activity.emitActivityMembersSync).toHaveBeenCalledExactlyOnceWith({
      id: 'trip', eventId: 'e', subEventId: 's', acceptedMembers: 3, pendingMembers: 2, capacityTotal: 7
    });
    profile.activeUserId.mockReturnValue('');
    adapter.peekCountsByOwner.mockReturnValue(null);
    await api.replaceMembersByOwnerId('trip', []);
    expect(adapter.replaceMembersByOwner).toHaveBeenLastCalledWith(event, [], undefined, 'account', undefined);
    await api.replaceMembersByOwner(event, [], null, { assetRequestId: 'r' });
    expect(activity.emitActivityMembersSync).toHaveBeenCalledOnce();
    await expect(api.replaceMembersByOwner(community, [])).rejects.toThrow('group membership');
    await expect(api.replaceMembersByOwner(support, [])).rejects.toThrow('group membership');
  });

  it('uses the profile for event invites and counter overrides, and the account for chats', async () => {
    const { api, adapter, activity, invites, changes } = setup();
    expect((await api.inviteEventMembers(event, ['guest'], 'Hi')).invitedUserIds).toEqual(['guest']);
    expect(adapter.inviteEventMembers).toHaveBeenCalledWith(event, 'profile', ['guest'], 'Hi');
    expect(activity.emitActivityMembersSync).toHaveBeenCalledExactlyOnceWith({
      id: 'trip', acceptedMembers: 3, pendingMembers: 2, capacityTotal: 7
    });
    expect(await api.inviteEventMembers(chat, ['guest'])).toEqual(invites);
    expect(adapter.inviteEventMembers).toHaveBeenCalledWith(chat, 'account', ['guest'], undefined);
    expect(activity.emitActivityMembersSync).toHaveBeenCalledOnce();
    await api.inviteEventMembers(support, []);
    await api.inviteEventMembers({ ...event, ownerId: ' ' }, []);
    expect(adapter.inviteEventMembers).toHaveBeenCalledTimes(2);
    expect(await api.applyMemberAction({ ...event, ownerId: ' ' }, 'guest', 'remove')).toEqual([]);
    await api.applyMemberAction(event, 'guest', 'accept');
    expect(adapter.applyMemberAction).toHaveBeenCalledExactlyOnceWith(event, 'profile', 'guest', 'accept', undefined, undefined);
    expect(changes.publish).not.toHaveBeenCalled();
    expect(activity.captureUserCounterSyncToken).toHaveBeenCalledWith('profile');
    expect(activity.applyCanonicalCounterOverrides).toHaveBeenCalledExactlyOnceWith('token', { chats: 4 });
    expect(activity.emitActivityMembersSync).toHaveBeenCalledTimes(2);
    adapter.applyMemberAction.mockResolvedValueOnce({ members: [], group: { id: 'team' } });
    adapter.peekCountsByOwner.mockReturnValueOnce({ ...counts, ...community });
    await api.applyMemberAction(community, 'guest', 'remove', null, { eventId: ' ', subEventId: ' ' });
    expect(changes.publish).toHaveBeenCalledExactlyOnceWith('account', { id: 'team' });
    expect(activity.emitActivityMembersSync).toHaveBeenLastCalledWith({
      id: 'team', acceptedMembers: 3, pendingMembers: 2, capacityTotal: 7
    });
    adapter.peekMembersByOwner.mockReturnValue([{ ...pending, invitedByUserId: undefined, involvements: undefined }]);
    expect(api.peekMembersByOwner(event)[0]).toMatchObject({ invitedByUserId: null, invitedByActiveUser: false, involvements: [] });
  });

  it('refreshes event counts without publishing group or account changes for a roster-only reply', async () => {
    const { api, adapter, changes, activity } = setup();
    adapter.applyMemberAction.mockResolvedValueOnce({ members: [] });
    adapter.peekCountsByOwner.mockReturnValueOnce({ ...event, acceptedMembers: 2, pendingMembers: 0, capacityTotal: 7 });
    expect(await api.applyMemberAction(event, 'guest', 'remove')).toEqual([]);
    expect(changes.publish).not.toHaveBeenCalled();
    expect(activity.applyCanonicalCounterOverrides).not.toHaveBeenCalled();
    expect(activity.emitActivityMembersSync).toHaveBeenCalledExactlyOnceWith({
      id: 'trip', acceptedMembers: 2, pendingMembers: 0, capacityTotal: 7
    });
  });

  it('keeps community and chat operations on the selected local account', async () => {
    const { api, groups, adapter, changes, delay, invites } = setup(true);
    expect(api.peekMembersByOwner(community)).toEqual([pending]);
    expect(api.peekCountsByOwner(community)).toMatchObject(community);
    expect(api.peekSummaryByOwner(community)).toEqual({ ...summary, ...community });
    expect(await api.syncMembersByOwner(community, [{ id: 'old', revision: 'r' }], { pendingOnly: true }))
      .toEqual({ upserts: [pending], removedIds: ['old'], total: 1 });
    expect(groups.roster).toHaveBeenLastCalledWith('account', 'team', true);
    expect(delay.waitForRouteDelay).toHaveBeenCalledOnce();
    groups.roster.mockReturnValue([{ ...pending, revision: '2' }]);
    expect((await api.syncMembersByOwner(community, [{ id: 'm', revision: '1' }])).upserts).toHaveLength(1);
    await api.inviteEventMembers(community, ['guest']);
    expect(groups.invite).toHaveBeenCalledExactlyOnceWith('account', 'team', ['guest']);
    await api.applyMemberAction(community, 'guest', 'accept');
    expect(groups.action).toHaveBeenCalledExactlyOnceWith('account', 'team', 'guest', 'accept');
    expect(changes.publish).toHaveBeenCalledWith('account', { id: 'team' });
    expect(changes.publish).toHaveBeenCalledTimes(2);
    expect(await api.inviteEventMembers(chat, ['guest'], 'Hi')).toEqual(invites);
    expect(adapter.inviteChatMembers).toHaveBeenCalledExactlyOnceWith('account', 'room', ['guest'], 'Hi');
    expect(adapter.inviteEventMembers).not.toHaveBeenCalled();
  });

  it('projects case membership revisions and keeps case commands separate from event membership', async () => {
    const { api, cases, detail } = setup();
    expect(api.peekMembersByOwner(support)).toEqual([]);
    expect(api.peekCountsByOwner(support)).toBeNull();
    expect(await api.queryMembersByOwner(support)).toMatchObject([
      { userId: 'other', status: 'accepted' }, { userId: 'account', status: 'pending' }
    ]);
    const poll = await api.syncMembersByOwner(support, [
      { id: 'case:other', revision: '3' }, { id: 'case:account', revision: '1' }, { id: 'old', revision: '3' }
    ], undefined, new AbortController().signal);
    expect(poll).toMatchObject({ upserts: [{ userId: 'account', status: 'pending' }], removedIds: ['old'], total: 2 });
    expect(await api.queryMembersByOwner(support, { pendingOnly: true })).toHaveLength(1);
    await expect(api.applyMemberAction(support, 'other', 'accept')).rejects.toThrow('Unsupported');
    await expect(api.applyMemberAction(support, 'account', 'promote-admin')).rejects.toThrow('Unsupported');
    await api.applyMemberAction(support, 'account', 'remove');
    detail.membershipStatus = 'accepted';
    await api.applyMemberAction(support, 'account', 'remove');
    await api.applyMemberAction(support, 'other', 'remove');
    await api.applyMemberAction(support, 'account', 'restore');
    expect(cases.action.mock.calls.map(([, body]) => body.action)).toEqual(['decline', 'leave', 'remove-member', 'join']);
    expect(cases.action).toHaveBeenLastCalledWith('case', {
      userId: 'account', version: 3, action: 'join', memberAccountIds: ['account']
    });
  });
});
