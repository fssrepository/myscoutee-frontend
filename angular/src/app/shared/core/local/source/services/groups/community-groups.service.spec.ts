import { GroupWorkspaceContextService } from '../../../../base/services/groups/group-workspace-context.service';
import { TestBed } from '@angular/core/testing';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import { RouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/route-delay.service';
import { LocalCommunityGroupsService } from './community-groups.service';
import { LocalActivityMembersRepository } from '../../repositories/events/activity-members.repository';
import { WorkspaceRoleNotificationsService } from '../notifications/workspace-role-notifications.service';
import { LocalCommunityGroupsRepository } from '../../repositories/groups/community-groups.repository';
import { groupPriorityEnabled, COMMUNITY_BASE_GROUP_ID } from '../../../../contracts/groups/group-type';
import { WorkspaceNotificationsService } from '../notifications/workspace-notifications.service';
import { WorkspaceLocalUsersService } from '../accounts/workspace-users.service';
import { WorkspaceNotificationsRepository } from '../../repositories/notifications/workspace-notifications.repository';
import { WorkspaceUsersRepository } from '../../repositories/accounts/workspace-users.repository';
import { LocalCommunityCasesRepository } from '../../repositories/community/community-cases.repository';
import { LocalCommunityAnnouncementsRepository } from '../../repositories/community/community-announcements.repository';
import { LocalAdminModerationRepository } from '../../repositories/content/admin-moderation.repository';
import { ACTIVITY_MEMBERS_TABLE_NAME } from '../../entity/common/activity.entity';
import { NOTIFICATIONS_TABLE_NAME } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/notifications/notification.entity';
import { USERS_TABLE_NAME } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/accounts/user.entity';
import { EVENTS_TABLE_NAME } from '../../entity/events/event.entity';
import type { WorkspaceUserRecord } from '../../entity/accounts/workspace-user.entity';

type State = ReturnType<WorkspaceLocalMemoryDb['read']>;

describe('Community membership writes and recipient attention', () => {
  let state: State;
  let service: LocalCommunityGroupsService;
  let notifications: WorkspaceNotificationsRepository;
  const owner = { ownerType: 'community', ownerId: 'group' } as const;
  const notices = () => Object.values(state[NOTIFICATIONS_TABLE_NAME].byId);
  const member = (userId: string) => state[ACTIVITY_MEMBERS_TABLE_NAME].byId[`community:group:${userId}`];

  it('stores group counts on the account at mutation time, retaining workspace attention separately', async () => {
    await service.join('guest', 'group');
    expect(state.users.byId['guest'].menuCounters).toMatchObject({ groups_pending: 1, groups_participation: 0 });
    const rows = await service.page('guest', { page: 0, pageSize: 10, filters: { bucket: 'pending' } });
    expect(rows.context).toMatchObject({ pending: 1, participation: 0, trash: 0 });
    expect((await service.detail('guest', 'group')).menuCounters).toMatchObject({ groups_pending: 1 });
  });

  it('scopes pages, sync and totals to the signed-in product and preserves the original type on edit', async () => {
    const existing = await service.detail('admin', 'group');
    const context = TestBed.inject(GroupWorkspaceContextService);
    context.active.set({ groupType: 'work' } as NonNullable<ReturnType<typeof context.active>>);
    expect((await service.page('guest', { page: 0, pageSize: 10, filters: { bucket: 'explore' } })).total).toBe(0);
    expect((await service.save({ ...existing, userId: 'admin', groupType: 'work' })).groupType).toBe('dating');
    const create = { ...existing, id: undefined, userId: 'admin', groupType: undefined };
    const first = await service.save({ ...create, name: 'Design' });
    const second = await service.save({ ...create, name: 'Sales' });
    const query = { page: 0, pageSize: 1, filters: { bucket: 'hosting' as const } };
    const page = await service.page('admin', query);
    expect(page.context).toEqual(await service.workspaces('admin'));
    expect(page.context?.hosting).toBe(2);
    expect(page.context?.workspaces.map(w => w.groupId)).toEqual([first.id, second.id]);
    expect(page.total).toBe(2);
    const next = await service.page('admin', { ...query, cursor: page.nextCursor });
    expect(next.context).toBeUndefined();
    expect(next.items[0].id).not.toBe(page.items[0].id);
    const delta = await service.sync('admin', { bucket: 'hosting', knownItems: [], tailId: null, limit: 1 });
    expect(delta.context).toEqual(page.context);
    expect(delta.upserts).toEqual(page.items);
  });

  beforeEach(() => {
    const users = Object.fromEntries(['admin', 'member', 'guest'].map(id => [id, {
      id, name: id, initials: id[0], gender: 'man', city: '', languages: [], activities: {}, images: []
    } as unknown as WorkspaceUserRecord]));
    state = {
      communityGroups: { ids: ['group'], byId: { group: {
        id: 'group', name: 'Group', ownerUserId: 'admin', description: '', category: 'friends',
        visibility: 'public', hideMembers: false, version: 0, pendingMembers: 0,
        policy: { workspace: false, enabled: false, requiredFields: [] }, createdAtIso: '2026-09-26', updatedAtIso: '2026-09-26'
      } } },
      [USERS_TABLE_NAME]: { ids: Object.keys(users), byId: users },
      [EVENTS_TABLE_NAME]: { ids: [], byId: {} },
      [ACTIVITY_MEMBERS_TABLE_NAME]: { ids: [], byId: {}, idsByOwnerKey: {} },
      [NOTIFICATIONS_TABLE_NAME]: { ids: [], byId: {}, idsByRecipientUserId: {}, mutedByUserId: {}, seededUserIds: [] }
    } as unknown as State;
    TestBed.configureTestingModule({ providers: [
      { provide: WorkspaceLocalMemoryDb, useValue: {
        read: () => state,
        write: (update: (current: State) => State) => { state = update(state); },
        whenReady: async () => undefined,
        flushToIndexedDb: async () => undefined
      } },
      { provide: WorkspaceLocalUsersService, useValue: { syncRealtimeNotificationCount: vi.fn() } },
      { provide: WorkspaceUsersRepository, useValue: {
        whenReady: async () => undefined,
        queryAvailableDemoUsers: (role: string) => [{ id: role }],
        isHiddenPeer: WorkspaceUsersRepository.prototype.isHiddenPeer,
        queryUserById: (id: string) => state[USERS_TABLE_NAME].byId[id] ?? null,
        upsertUser: (user: WorkspaceUserRecord) => {
          if (!state[USERS_TABLE_NAME].byId[user.id]) state[USERS_TABLE_NAME].ids.push(user.id);
          state[USERS_TABLE_NAME].byId[user.id] = user;
        },
        selectWorkspace: async (id: string, groupId: string | null) => { state[USERS_TABLE_NAME].byId[id].activeWorkspaceGroupId = groupId; }
      } },
      { provide: LocalAdminModerationRepository, useValue: { insertReportIfAbsent: vi.fn() } },
      { provide: LocalCommunityCasesRepository, useValue: { groupAdminsChanged: vi.fn() } },
      { provide: LocalCommunityAnnouncementsRepository, useValue: { membersChanged: vi.fn() } },
      { provide: RouteDelayService, useValue: { waitForRouteDelay: async () => undefined } }
    ] });
    service = TestBed.inject(LocalCommunityGroupsService);
    notifications = TestBed.inject(WorkspaceNotificationsRepository);
    const repository = TestBed.inject(LocalActivityMembersRepository);
    // Use the same record creator and repository write as ordinary commands.
    const group = state.communityGroups.byId['group'];
    repository.replaceRecordsByOwner(owner, [
      service['newMember'](group, 'admin', 'Admin', 'accepted', null, 'admin'),
      service['newMember'](group, 'member', 'Member', 'accepted', null, 'admin')
    ]);
  });

  afterEach(() => TestBed.resetTestingModule());

  it('hides blocked members and refuses a stale community invitation', async () => {
    state.users.byId['admin'].blockedUserIds = ['member'];
    state.users.byId['guest'].blockedUserIds = ['admin'];
    const result = await service.invite('admin', 'group', ['guest']);
    expect(result.invitedUserIds).toEqual([]);
    expect(result.members.map(row => row.userId)).toEqual(['admin']);
    expect(member('member').status).toBe('accepted');
  });

  it('joins the Work base after a Work invitation, once, without an approval request', async () => {
    state.communityGroups.byId['group'].groupType = 'work';
    state.communityGroups.byId['myscoutee-work'] = {
      ...state.communityGroups.byId['group'], id: 'myscoutee-work', name: 'MyScoutee Work',
      policy: { workspace: true, enabled: false, requiredFields: [] }
    };
    state.communityGroups.ids.push('myscoutee-work');
    await service.joinWorkspaceBase('member', 'group');
    await service.joinWorkspaceBase('member', 'group');
    const membership = Object.values(state[ACTIVITY_MEMBERS_TABLE_NAME].byId)
      .filter(row => row.ownerId === 'myscoutee-work' && row.userId === 'member');
    expect(membership).toHaveLength(1);
    expect(membership[0]).toMatchObject({ status: 'accepted', role: 'Member', requestKind: null });
    expect(state[USERS_TABLE_NAME].byId['group:myscoutee-work:member']).toMatchObject({
      accountUserId: 'member', workspaceGroupId: 'myscoutee-work'
    });
    expect(notices()).toHaveLength(0);
    await expect(service.joinWorkspaceBase('guest', 'group')).rejects.toThrow('Forbidden');
    membership[0].status = 'blocked';
    await expect(service.joinWorkspaceBase('member', 'group')).rejects.toThrow('Forbidden');
  });

  function eventInviter(): string {
    state.communityGroups.byId['group'].policy.workspace = true;
    const id = 'group:group:member';
    state[USERS_TABLE_NAME].byId[id] = { ...state[USERS_TABLE_NAME].byId['member'], id, accountUserId: 'member', workspaceGroupId: 'group' };
    state[USERS_TABLE_NAME].ids.push(id);
    return id;
  }

  it('admits an event-link recipient through the normal group acceptance and reuses its profile on replay', async () => {
    const inviter = eventInviter();
    const first = await service.claimEventInvite('group', inviter, 'guest');
    expect(member('guest').status).toBe('accepted');
    expect(first).toMatchObject({id: 'group:group:guest', workspaceGroupId: 'group', accountUserId: 'guest'});
    expect(state.users.byId['guest'].activeWorkspaceGroupId).toBe('group');
    const noticeCount = notices().length;
    await service.claimEventInvite('group', inviter, 'guest');
    expect(state.users.ids.filter(id => id === first.id)).toHaveLength(1);
    expect(notices()).toHaveLength(noticeCount);
  });

  it('does not let an event link bypass removal or a pending restoration approval', async () => {
    const inviter = eventInviter();
    await service.invite('admin', 'group', ['guest']);
    await service.action('admin', 'group', 'guest', 'remove');
    await expect(service.claimEventInvite('group', inviter, 'guest')).rejects.toThrow('Forbidden');
    await service.action('guest', 'group', 'guest', 'restore');
    await expect(service.claimEventInvite('group', inviter, 'guest')).rejects.toThrow('Forbidden');
    expect(member('guest').status).toBe('pending');
    expect(state.users.byId['group:group:guest']).toBeUndefined();
  });

  const page = (userId: string, bucket: 'trash' | 'participation' | 'pending' | 'explore') =>
    service.page(userId, { page: 0, filters: { bucket }, pageSize: 20 });

  it('keeps a voluntary leave in Trash and restores accepted membership without admission', async () => {
    const left = await service.action('member', 'group', 'member', 'remove');
    expect(left.group?.membershipStatus).toBe('deleted');
    expect((await page('member', 'trash')).items.map(g => g.id)).toEqual(['group']);
    expect((await page('member', 'participation')).items).toEqual([]);
    expect((await page('member', 'explore')).items).toEqual([]);
    expect((await service.workspaces('member')).workspaces).toEqual([]);
    const restored = await service.action('member', 'group', 'member', 'restore');
    expect(restored.group).toMatchObject({ membershipStatus: 'accepted', requestKind: null, acceptedMembers: 2 });
    expect((await page('member', 'trash')).items).toEqual([]);
    expect((await page('member', 'participation')).items).toHaveLength(1);
    const count = notices().length;
    await service.action('member', 'group', 'member', 'restore');
    expect(notices()).toHaveLength(count);
  });

  it('requires fresh approval after an administrator removes a member, including invitation-only groups', async () => {
    state.communityGroups.byId['group'].visibility = 'invitation';
    await service.action('admin', 'group', 'member', 'remove');
    expect(member('member').status).toBe('blocked');
    expect((await page('member', 'trash')).items[0].membershipStatus).toBe('blocked');
    await expect(service.action('member', 'group', 'member', 'remove')).rejects.toThrow();
    await expect(service.detail('member', 'group')).rejects.toThrow();
    const restored = await service.action('member', 'group', 'member', 'restore');
    expect(restored.group).toMatchObject({ membershipStatus: 'pending', requestKind: 'join', acceptedMembers: 1 });
    expect((await page('member', 'pending')).items).toHaveLength(1);
    expect((await service.workspaces('member')).workspaces.filter(w => w.membershipStatus === 'accepted')).toEqual([]);
    await expect(service.action('member', 'group', 'member', 'accept')).rejects.toThrow('Forbidden');
    await service.action('member', 'group', 'member', 'restore');
    expect(member('member').status).toBe('pending');
    await service.action('admin', 'group', 'member', 'accept');
    expect(member('member').status).toBe('accepted');
  });

  it('retains another former member when an invitation changes the live roster', async () => {
    await service.action('member', 'group', 'member', 'remove');
    await service.invite('admin', 'group', ['guest']);
    expect((await page('member', 'trash')).items).toHaveLength(1);
    await service.action('member', 'group', 'member', 'restore');
    expect(member('member').status).toBe('accepted');
    expect(member('guest').status).toBe('pending');
  });

  it('keeps deleted groups in Trash and blocks members until an Admin restores the group', async () => {
    await service.action('member', 'group', 'member', 'remove');
    await service.action('admin', 'group', 'admin', 'remove');
    expect((await page('member', 'trash')).items[0]).toMatchObject({ lifecycleStatus: 'deleted', canRestoreGroup: false });
    await expect(service.action('member', 'group', 'member', 'restore')).rejects.toThrow('Group not found');
    await expect(service.join('member', 'group')).rejects.toThrow('Group not found');
    expect((await page('admin', 'trash')).items[0]).toMatchObject({ lifecycleStatus: 'deleted', canRestoreGroup: true });
    await service.action('admin', 'group', 'admin', 'restore');
    expect(state.communityGroups.byId['group']).toMatchObject({ lifecycleStatus: 'active', ownerUserId: 'admin' });
    expect(member('admin')).toMatchObject({ status: 'accepted', role: 'Admin' });
    expect(member('member').status).toBe('deleted');
    await service.action('member', 'group', 'member', 'restore');
    expect(member('member')).toMatchObject({ status: 'accepted', role: 'Member' });
  });

  it('allows an earlier departed Admin to restore and own the deleted group', async () => {
    await service.action('admin', 'group', 'member', 'promote-admin');
    await service.action('member', 'group', 'member', 'remove');
    await service.action('admin', 'group', 'admin', 'remove');
    expect((await page('member', 'trash')).items[0].canRestoreGroup).toBe(true);
    await service.action('member', 'group', 'member', 'restore');
    expect(state.communityGroups.byId['group']).toMatchObject({ lifecycleStatus: 'active', ownerUserId: 'member' });
    expect(member('member')).toMatchObject({ status: 'accepted', role: 'Admin' });
    const before = notices().length;
    await service.action('member', 'group', 'member', 'restore');
    expect(notices()).toHaveLength(before);
    await service.action('admin', 'group', 'admin', 'restore');
    expect(member('admin')).toMatchObject({ status: 'accepted', role: 'Member' });
  });

  it('restores membership without resurrecting former administrator privileges', async () => {
    await service.action('admin', 'group', 'member', 'promote-admin');
    await service.action('member', 'group', 'member', 'remove');
    await service.action('member', 'group', 'member', 'restore');
    expect(member('member')).toMatchObject({ status: 'accepted', role: 'Member', managerGrantedByUserId: null });
  });

  it('records the granting Admin and denies revocation by another Admin', async () => {
    await service.invite('admin', 'group', ['guest']);
    await service.action('guest', 'group', 'guest', 'accept');
    await service.action('admin', 'group', 'member', 'promote-admin');
    await service.action('member', 'group', 'guest', 'promote-admin');
    expect(member('member').managerGrantedByUserId).toBe('admin');
    expect(member('guest').managerGrantedByUserId).toBe('member');
    const before = notices().length;
    await expect(service.action('admin', 'group', 'guest', 'revoke-admin')).rejects.toThrow('Forbidden');
    expect(notices()).toHaveLength(before);
    expect(member('guest').role).toBe('Admin');
    await service.action('member', 'group', 'guest', 'revoke-admin');
    expect(member('guest').role).toBe('Member');
    expect(member('guest').status).toBe('accepted');
    expect(member('guest').managerGrantedByUserId).toBeNull();
    const committed = notices().length;
    await service.action('member', 'group', 'guest', 'revoke-admin');
    expect(notices()).toHaveLength(committed);
  });

  it('invites existing Admins to take over, then keeps responsibility and member counts on retry', async () => {
    await service.invite('admin', 'group', ['guest']);
    await service.action('guest', 'group', 'guest', 'accept');
    await service.action('admin', 'group', 'member', 'promote-admin');
    const released = await service.action('admin', 'group', 'admin', 'remove');
    expect(released.group?.lifecycleStatus).toBe('under-review');
    expect(notices().filter(n => n.kind === 'community-member-removed')).toHaveLength(0);
    expect(notices().filter(n => n.kind === 'community-owner-left').map(n => n.recipientUserId)).toEqual(['member']);
    expect((await service.detail('guest', 'group')).canTakeOver).toBe(false);
    await expect(service.action('guest', 'group', 'guest', 'take-over')).rejects.toThrow('Forbidden');
    const taken = await service.action('member', 'group', 'member', 'take-over');
    expect(taken.group?.ownerUserId).toBe('member');
    expect(taken.group?.lifecycleStatus).toBe('active');
    expect(taken.group?.acceptedMembers).toBe(2);
    const count = notices().length;
    await service.action('member', 'group', 'member', 'take-over');
    expect(notices()).toHaveLength(count);
    expect(notices().filter(n => n.kind === 'community-takeover')).toHaveLength(0);
    await expect(service.action('admin', 'group', 'guest', 'promote-admin')).rejects.toThrow();
  });

  it('offers the no-Admin fallback only to accepted members and returns the old creator as Member', async () => {
    await service.invite('admin', 'group', ['guest']);
    await service.action('admin', 'group', 'admin', 'remove');
    expect(notices().filter(n => n.kind === 'community-owner-left').map(n => n.recipientUserId)).toEqual(['member']);
    expect((await service.detail('guest', 'group')).canTakeOver).toBe(false);
    await service.action('member', 'group', 'member', 'take-over');
    expect(member('member').role).toBe('Admin');
    await service.invite('member', 'group', ['admin']);
    await service.action('admin', 'group', 'admin', 'accept');
    expect(member('admin').role).toBe('Member');
    expect((await service.detail('admin', 'group')).role).toBe('Member');
  });

  it('lets an ordinary member leave without releasing the group or generating takeover notices on retry', async () => {
    const left = await service.action('member', 'group', 'member', 'remove');
    expect(left.group?.ownerUserId).toBe('admin');
    expect(left.group?.lifecycleStatus).not.toBe('under-review');
    expect(left.group?.acceptedMembers).toBe(1);
    expect((await service.workspaces('member')).workspaces).toEqual([]);
    expect(notices().filter(n => n.kind === 'community-owner-left')).toHaveLength(0);
    const count = notices().length;
    await service.action('member', 'group', 'member', 'remove');
    expect(notices()).toHaveLength(count);
  });

  it('does not turn an earlier member departure retry into a new responsibility-release notice', async () => {
    await service.invite('admin', 'group', ['guest']);
    await service.action('guest', 'group', 'guest', 'accept');
    await service.action('guest', 'group', 'guest', 'remove');
    await service.action('admin', 'group', 'admin', 'remove');
    const before = notices().length;
    await service.action('guest', 'group', 'guest', 'remove');
    expect(notices()).toHaveLength(before);
    expect(notices().filter(n => n.kind === 'community-owner-left').map(n => n.recipientUserId)).toEqual(['member']);
  });

  it('deletes the last-member group from lists, workspaces and direct reads and tolerates retry', async () => {
    await service.action('member', 'group', 'member', 'remove');
    const result = await service.action('admin', 'group', 'admin', 'remove');
    expect(result.group?.lifecycleStatus).toBe('deleted');
    expect((await service.workspaces('admin')).workspaces).toEqual([]);
    await expect(service.detail('admin', 'group')).rejects.toThrow('Group not found');
    expect((await service.page('guest', { page: 0, pageSize: 20, filters: { bucket: 'explore' } })).items).toEqual([]);
    const count = notices().length;
    const retry = await service.action('admin', 'group', 'admin', 'remove');
    expect(retry.group?.lifecycleStatus).toBe('deleted');
    expect(notices()).toHaveLength(count);
  });

  it('persists the textual policies independently of profile visibility rules, including clearing them', async () => {
    const original = await service.detail('admin', 'group');
    const policies = [{ id: 'rule-1', title: 'Respect privacy', description: 'Do not share private group messages.', required: true }];
    const saved = await service.save({ ...original, userId: 'admin', policy: {
      ...original.policy, policiesEnabled: true, policies
    } });
    expect((await service.detail('member', 'group')).policy).toEqual({
      ...original.policy, policiesEnabled: true, policies
    });
    await service.save({ ...saved, userId: 'admin', policy: { ...saved.policy, policiesEnabled: false, policies: [] } });
    expect((await service.detail('member', 'group')).policy).toEqual({
      ...original.policy, policiesEnabled: false, policies: []
    });
  });

  it('orders Explore by distance within the same interval and supports Recent independently', async () => {
    state[USERS_TABLE_NAME].byId['guest'].locationCoordinates = { latitude: 47.48, longitude: 19.03 };
    state[USERS_TABLE_NAME].byId['admin'].locationCoordinates = { latitude: 47.51, longitude: 19.03 };
    state[USERS_TABLE_NAME].byId['member'].locationCoordinates = { latitude: 47.49, longitude: 19.03 };
    const group = state.communityGroups.byId['group'];
    group.updatedAtIso = '2026-09-26T10:00:00.000Z';
    state.communityGroups.byId['near'] = { ...group, id: 'near', ownerUserId: 'member', updatedAtIso: '2026-09-25T10:00:00.000Z' };
    state.communityGroups.ids.push('near');
    const query = { page: 0, pageSize: 1, filters: { bucket: 'explore' as const } };
    const first = await service.page('guest', query);
    expect(first.items.map(item => item.id)).toEqual(['near']);
    expect((await service.page('guest', { ...query, cursor: first.nextCursor })).items.map(item => item.id)).toEqual(['group']);
    const recent = await service.page('guest', { ...query, sort: 'updated' });
    expect(recent.items.map(item => item.id)).toEqual(['group']);
    const synced = await service.sync('guest', { bucket: 'explore', sort: 'updated', limit: 1, knownItems: [], tailId: null });
    expect(synced.upserts.map(item => item.id)).toEqual(['group']);
  });

  it('persists membership change time and leaves it unchanged on a retry', async () => {
    state.communityGroups.byId['group'].updatedAtIso = '2026-09-20T00:00:00.000Z';
    await service.join('guest', 'group');
    const changedAt = state.communityGroups.byId['group'].updatedAtIso;
    expect(changedAt > '2026-09-20T00:00:00.000Z').toBe(true);
    await service.join('guest', 'group');
    expect(state.communityGroups.byId['group'].updatedAtIso).toBe(changedAt);
  });

  it('excludes invite-only groups from every Explore order, filter and sync response', async () => {
    state.communityGroups.byId['group'].visibility = 'invitation';
    for (const sort of ['distance', 'updated'] as const) {
      for (const category of [null, 'friends'] as const) {
        const page = await service.page('guest', { page: 0, pageSize: 1, sort, filters: { bucket: 'explore', category } });
        expect(page.items).toEqual([]);
        expect(page.total).toBe(0);
        expect(page.nextCursor).toBeNull();
        const sync = await service.sync('guest', { bucket: 'explore', category, sort, limit: 1,
          knownItems: [{ id: 'group', revision: 'old' }], tailId: 'group' });
        expect(sync.upserts).toEqual([]);
        expect(sync.removedIds).toEqual(['group']);
      }
    }
    await expect(service.detail('guest', 'group')).rejects.toThrow();
  });

  it('moves a join into Pending and counts the pending operation only for the administrator', async () => {
    const joined = await service.join('guest', 'group');
    expect(joined.membershipStatus).toBe('pending');
    expect(state.communityGroups.byId['group'].pendingMembers).toBe(1);
    const query = { page: 0, pageSize: 10, filters: { bucket: 'explore' as const } };
    expect((await service.page('guest', query)).items).toHaveLength(0);
    expect((await service.page('guest', { ...query, filters: { bucket: 'pending' } })).items).toHaveLength(1);
    expect((await service.page('guest', { ...query, filters: { bucket: 'participation' } })).items).toHaveLength(0);
    expect((await service.detail('admin', 'group')).membersActivity).toBe(1);
    expect((await service.detail('member', 'group')).membersActivity).toBe(0);
    await service.join('guest', 'group');
    expect(notices().map(row => row.recipientUserId)).toEqual(['admin']);
    expect(state.communityGroups.byId['group'].pendingMembers).toBe(1);
  });

  it('notifies the affected members on acceptance, excludes the actor and does not duplicate a retry', async () => {
    await service.join('guest', 'group');
    await service.action('admin', 'group', 'guest', 'accept');
    await service.action('admin', 'group', 'guest', 'accept');
    expect(state.communityGroups.byId['group'].pendingMembers).toBe(0);
    expect(notices().filter(row => row.kind === 'community-member-joined').map(row => row.recipientUserId).sort())
      .toEqual(['guest', 'member']);
    expect(member('admin').communityUpdates ?? 0).toBe(0);
    expect(member('member').communityUpdates).toBe(1);
    expect(member('guest').communityUpdates).toBe(1);
    const notice = notices().find(row => row.recipientUserId === 'member')!;
    expect(notifications.markRead('admin', notice.id)).toBeNull();
    notifications.markRead('member', notice.id);
    notifications.markRead('member', notice.id);
    expect((await service.detail('member', 'group')).membersActivity).toBe(0);
    expect((await service.detail('guest', 'group')).membersActivity).toBe(1);
  });

  it('routes a workspace notice to its account and clears member attention only on the first read', async () => {
    const profileId = 'workspace-member';
    state.users.byId[profileId] = {
      ...state.users.byId['member'], id: profileId, accountUserId: 'member', workspaceGroupId: 'group'
    };
    const [notice] = notifications.append([{
      id: 'notice', kind: 'community-member-joined', category: 'user', recipientUserId: profileId,
      title: 'Group', message: 'New member', createdAtIso: '2026-09-27T00:00:00Z',
      sourceType: 'community', sourceId: 'group', payload: { communityAttention: 'members' }
    }]);
    expect(notice).toMatchObject({
      recipientUserId: 'member', payload: { workspaceGroupId: 'group', workspaceGroupName: 'Group' }
    });
    expect(member('member').communityUpdates).toBe(1);
    const local = TestBed.inject(WorkspaceNotificationsService);
    await expect(local.markRead('member', notice.id)).resolves.toMatchObject({ communityActivityDelta: -1, unreadCount: 0 });
    await expect(local.markRead('member', notice.id)).resolves.toMatchObject({ communityActivityDelta: 0, unreadCount: 0 });
    expect(member('member').communityUpdates).toBe(0);
    expect(TestBed.inject(WorkspaceLocalUsersService).syncRealtimeNotificationCount).toHaveBeenLastCalledWith('member', 0);
  });

  it('keeps hidden member changes private while notifying the newly accepted recipient', async () => {
    state.communityGroups.byId['group'].hideMembers = true;
    await service.join('guest', 'group');
    await service.action('admin', 'group', 'guest', 'accept');
    expect(notices().filter(row => row.kind === 'community-member-joined').map(row => row.recipientUserId)).toEqual(['guest']);
    expect((await service.detail('member', 'group')).membersActivity).toBe(0);
  });

  it('adds two operation deltas in one group and reading one leaves the other counted', async () => {
    await service.join('guest', 'group');
    await service.action('admin', 'group', 'guest', 'accept');
    await service.action('admin', 'group', 'member', 'promote-admin');
    await service.action('admin', 'group', 'member', 'promote-admin');
    expect((await service.detail('member', 'group')).membersActivity).toBe(2);
    const joined = notices().find(row => row.recipientUserId === 'member' && row.kind === 'community-member-joined')!;
    notifications.markRead('member', joined.id);
    expect((await service.detail('member', 'group')).membersActivity).toBe(1);
    expect(member('guest').communityUpdates).toBe(1);
  });

  it('counts a pending invitation for its recipient without making the workspace selectable', async () => {
    state[USERS_TABLE_NAME].byId['group:group:guest'] = {
      ...state[USERS_TABLE_NAME].byId['guest'], id: 'group:group:guest', activities: { game: 7 }
    } as WorkspaceUserRecord;
    expect((await service.detail('guest', 'group')).activity).toBe(0);
    await service.invite('admin', 'group', ['guest']);
    await service.invite('admin', 'group', ['guest']);
    const rows = (await service.workspaces('guest')).workspaces;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ membershipStatus: 'pending', membersActivity: 1, activity: 1 });
    expect(await service.detail('guest', 'group')).toMatchObject({ pendingMembers: 1, membersActivity: 1 });
    expect(await service.detail('member', 'group')).toMatchObject({ pendingMembers: 0 });
    await expect(service.resolveWorkspace('guest', 'group')).rejects.toThrow('Forbidden');
    expect(notices().map(row => row.recipientUserId)).toEqual(['guest']);
    expect(state.communityGroups.byId['group'].pendingMembers).toBe(1);
  });

  it('moves an accepted invitation into Active groups and removes it from invitation sync without double counting', async () => {
    await service.invite('admin', 'group', ['guest']);
    const page = (bucket: 'hosting' | 'participation' | 'pending' | 'invitations' | 'explore') => service.page('guest', {
      page: 0, pageSize: 10, filters: { bucket }
    });
    expect((await page('invitations')).items.map(row => row.id)).toEqual(['group']);
    expect((await page('invitations')).context).toEqual({
      hosting: 0, participation: 0, pending: 0, invitations: 1, trash: 0,
      workspaces: [expect.objectContaining({ groupId: 'group', membershipStatus: 'pending', requestKind: 'invite' })]
    });
    expect((await page('participation')).items).toEqual([]);
    expect((await page('hosting')).items).toEqual([]);
    expect((await page('explore')).items).toEqual([]);
    await service.action('guest', 'group', 'guest', 'accept');
    await service.action('guest', 'group', 'guest', 'accept');
    expect((await page('invitations')).items).toEqual([]);
    expect((await page('participation')).items.map(row => row.id)).toEqual(['group']);
    expect((await page('participation')).context?.invitations).toBe(0);
    expect((await service.sync('guest', { bucket: 'invitations', limit: 10,
      knownItems: [{ id: 'group', revision: 'before-acceptance' }], tailId: 'group' })).removedIds).toEqual(['group']);
    expect((await service.workspaces('guest')).workspaces[0].requestKind).toBeNull();
  });
  it('moves a join request Explore → Pending → Active with matching sync removals', async () => {
    const page = (bucket: 'explore' | 'pending' | 'participation') => service.page('guest', {
      page: 0, pageSize: 10, filters: { bucket }
    });
    expect((await page('explore')).items.map(row => row.id)).toEqual(['group']);
    await service.join('guest', 'group');
    expect((await page('explore')).items).toEqual([]);
    expect((await page('participation')).items).toEqual([]);
    expect((await page('pending')).items.map(row => row.id)).toEqual(['group']);
    await service.action('admin', 'group', 'guest', 'accept');
    expect((await page('pending')).items).toEqual([]);
    expect((await page('participation')).items.map(row => row.id)).toEqual(['group']);
    expect((await service.sync('guest', { bucket: 'pending', limit: 10,
      knownItems: [{ id: 'group', revision: 'before' }], tailId: 'group' })).removedIds).toEqual(['group']);
  });


  it('projects only the sync window and known revisions, even after a reorder or missing tail', async () => {
    const table = state.communityGroups;
    for (const id of ['a', 'b', 'c']) {
      table.ids.push(id);
      table.byId[id] = { ...table.byId['group'], id };
    }
    const repo = TestBed.inject(LocalActivityMembersRepository);
    const roster = vi.spyOn(repo, 'peekRecordsByOwner');
    const counts = vi.spyOn(repo, 'communityMemberCounts');
    const { items } = await service.page('guest', { page: 0, pageSize: 1 });
    expect(items[0].id).toBe('a');
    expect(counts).toHaveBeenCalledTimes(1);
    counts.mockClear();
    const knownItems = [
      { id: 'a', revision: JSON.stringify(items[0]) },
      { id: 'group', revision: 'outdated' },
      { id: 'gone', revision: '' }
    ];
    const query = { bucket: 'explore' as const, knownItems, tailId: 'b', limit: 1 };
    const delta = await service.sync('guest', query);
    expect(delta.upserts.map(row => row.id)).toEqual(['b', 'group']);
    expect(delta.removedIds).toEqual(['gone']);
    expect(delta.total).toBe(4);
    expect(counts).toHaveBeenCalledTimes(3);
    const fallback = await service.sync('guest', { ...query, tailId: 'gone', knownItems: [] });
    expect(fallback.upserts).toEqual(items);
    expect(roster).not.toHaveBeenCalled();
    const workspace = await service.save({ ...table.byId['group'], id: undefined, userId: 'admin' });
    expect((await service.workspaces('admin')).workspaces.map(w => w.groupId))
      .toEqual(['group', workspace.id].sort((a, b) => a.localeCompare(b)));
  });

  it('rejects invalid cursors and cancelled reads', async () => {
    for (const cursor of ['-1', 'x']) {
      await expect(service.page('guest', { page: 0, pageSize: 1, cursor })).rejects.toThrow('Invalid cursor');
    }
    await expect(service.page('guest', { page: 0, pageSize: 1 }, AbortSignal.abort())).rejects.toThrow();
  });

  it('restores a missing workspace to the account only on a restore request', async () => {
    const account = await service.resolveWorkspace('member', null);
    expect(account).toMatchObject({ profile: { id: 'member' }, accountProfile: null, workspace: null });
    expect(await service.resolveWorkspace('member', 'missing', true)).toEqual(account);
    await expect(service.resolveWorkspace('member', 'missing')).rejects.toThrow('Forbidden');
    await expect(service.resolveWorkspace('unknown', null)).rejects.toThrow('Profile not found');
    await expect(service.resolveWorkspace('guest', 'group')).rejects.toThrow('Forbidden');
    await expect(service.resolveWorkspace('member', 'group')).rejects.toThrow('Forbidden');
    eventInviter();
    state.communityGroups.byId['group'].policy.workspace = false;
    await expect(service.resolveWorkspace('member', 'group')).rejects.toThrow('Forbidden');
    state.communityGroups.byId['group'].policy.workspace = true;
    member('member').status = 'pending';
    await expect(service.resolveWorkspace('member', 'group', true)).rejects.toThrow('Forbidden');
    state.communityGroups.byId['group'].lifecycleStatus = 'deleted';
    await expect(service.resolveWorkspace('member', 'group', true)).rejects.toThrow('Forbidden');
  });

  it('copies profile data for admission and applies the group privacy policy only to the copy', async () => {
    const existing = eventInviter();
    const user = state.users.byId['admin'];
    user.locationCoordinates = { latitude: 47, longitude: 19 };
    user.profileDetails = [{ title: 'Details', rows: ['city', 'height'].map(labelKey => ({
      labelKey, value: 'sample', privacy: 'Private', options: []
    })) }];
    Object.assign(user, { images: undefined, gameSettings: { age: 30 } });
    const request = { ...state.communityGroups.byId['group'], userId: 'admin',
      policy: { enabled: true, requiredFields: ['city'], workspace: true } };
    await service.save(request);
    const profile = state.users.byId['group:group:admin'];
    expect(profile.images).toEqual([]);
    expect(profile.locationCoordinates).toEqual(user.locationCoordinates);
    expect(profile.locationCoordinates).not.toBe(user.locationCoordinates);
    expect(profile.gameSettings).not.toBe(user.gameSettings);
    expect(profile.profileDetails?.[0].rows.map(r => r.privacy)).toEqual(['Public', 'Private']);
    expect(user.profileDetails[0].rows[0].privacy).toBe('Private');
    expect(state.users.byId[existing].profileDetails).toBeUndefined();
  });

  it('rejects missing accounts on admission and join', async () => {
    const group = state.communityGroups.byId['group'];
    delete state.users.byId['member'];
    await expect(service.save({ ...group, userId: 'admin', policy: { ...group.policy, workspace: true } }))
      .rejects.toThrow('Profile not found');
    expect(state.communityGroups.byId['group'].policy.workspace).toBe(false);
    expect(state.users.byId['group:group:admin']).toBeUndefined();
    await expect(service.join('unknown', 'group')).rejects.toThrow('User not found');
    await expect(service.save({ ...group, userId: 'unknown', id: undefined })).rejects.toThrow('User not found');
    expect(state.communityGroups.ids).toEqual(['group']);
    const created = await service.save({ ...group, id: undefined, userId: 'admin', policy: { ...group.policy, workspace: true } });
    expect((await service.resolveWorkspace('admin', created.id)).profile.id).toBe(`group:${created.id}:admin`);
  });

  it('validates input, permissions and revision before saving changes', async () => {
    const group = state.communityGroups.byId['group'];
    const valid = { ...group, userId: 'admin' };
    for (const patch of [{ name: ' ' }, { name: 'ü'.repeat(21) }, { description: 'x'.repeat(4001) },
      { groupType: 'invalid' }, { category: 'invalid' }, { visibility: 'invalid' }]) {
      await expect(service.save({ ...valid, ...patch } as typeof valid)).rejects.toThrow('Invalid group');
    }
    await expect(service.save({ ...valid, version: group.version - 1 })).rejects.toThrow('Group changed');
    await expect(service.save({ ...valid, userId: 'member' })).rejects.toThrow('Forbidden');
    group.lifecycleStatus = 'under-review';
    await expect(service.save(valid)).rejects.toThrow('Forbidden');
    expect(state.communityGroups.byId['group']).toEqual(group);
  });

  it('validates and normalizes reports, including the reporter photo and deduplication key', async () => {
    const insert = TestBed.inject(LocalAdminModerationRepository).insertReportIfAbsent;
    for (const id of ['missing', 'admin']) await expect(service.report(id, 'group', 'report content')).rejects.toThrow('Forbidden');
    for (const text of ['  short  ', 'a'.repeat(2001)]) {
      await expect(service.report('member', 'group', text)).rejects.toThrow('groups.report.details');
    }
    expect(insert).not.toHaveBeenCalled();
    await service.report('member', 'group', '  test / report  ');
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({
      id: 'community-report:member:group:test%20%2F%20report', details: 'test / report',
      reporterImageUrl: null, targetUserId: 'admin', sourceId: 'group', sourceType: 'community'
    }));
    state.users.byId['guest'].images = ['guest.jpg'];
    await service.report('guest', 'group', 'another report');
    expect(insert).toHaveBeenLastCalledWith(expect.objectContaining({ reporterImageUrl: 'guest.jpg' }));
  });


  it('keeps moderated groups out of discovery and blocks joins and invitations under review', async () => {
    const group = state.communityGroups.byId['group'];
    group.moderationStatus = 'rejected';
    await expect(service.detail('guest', 'group')).rejects.toThrow('Group not found');
    await expect(service.join('member', 'group')).rejects.toThrow('Forbidden');
    expect((await service.page('guest', { page: 0, pageSize: 1 })).total).toBe(0);
    group.moderationStatus = 'accepted';
    group.lifecycleStatus = 'under-review';
    expect((await service.page('guest', { page: 0, pageSize: 1 })).total).toBe(0);
    await expect(service.join('admin', 'group')).rejects.toThrow('Forbidden');
    await expect(service.invite('admin', 'group', ['guest'])).rejects.toThrow('Forbidden');
    await expect(service.action('admin', 'group', 'member', 'grant-vote')).rejects.toThrow('Forbidden');
  });

  it('reuses pending and active membership on repeated joins without duplicating notifications', async () => {
    state.users.byId['guest'].initials = '';
    await service.joinWorkspaceBase('member', 'group');
    await service.join('member', 'group');
    await service.join('guest', 'group');
    expect(member('guest').initials).toBeTruthy();
    await service.join('guest', 'group');
    expect(notices()).toHaveLength(1);
    expect((await service.invite('admin', 'group', ['guest'])).invitedUserIds).toEqual([]);
    expect(member('guest').requestKind).toBe('join');
  });

  it('keeps hidden membership private when summarizing and listing pending invitations', async () => {
    state.communityGroups.byId['group'].hideMembers = true;
    await expect(service.invite('member', 'group', ['guest'])).rejects.toThrow('Forbidden');
    await expect(service.invite('admin', 'group', Array(201).fill('guest'))).rejects.toThrow('Forbidden');
    const first = await service.invite('admin', 'group', ['admin', 'unknown', 'guest', 'guest']);
    expect(first.invitedUserIds).toEqual(['guest']);
    const write = vi.spyOn(TestBed.inject(LocalActivityMembersRepository), 'replaceRecordsByOwner');
    expect((await service.invite('admin', 'group', ['guest'])).invitedUserIds).toEqual([]);
    expect(write).not.toHaveBeenCalled();
    expect(service.roster('admin', 'group', true).map(m => m.userId)).toEqual(['guest']);
    expect(service.summary('admin', 'group')).toMatchObject({
      acceptedMembers: 2, acceptedMemberUserIds: ['admin', 'member'], pendingMemberUserIds: ['guest']
    });
    expect(service.summary('member', 'group')).toMatchObject({
      acceptedMemberUserIds: ['admin', 'member'], pendingMemberUserIds: []
    });
    expect(service.summary('guest', 'group')).toMatchObject({
      acceptedMemberUserIds: ['admin'], pendingMemberUserIds: ['guest']
    });
    expect((await service.join('guest', 'group')).requestKind).toBe('invite');
  });

  it('rejects invalid event-link identities or unavailable groups before changing membership', async () => {
    const inviter = eventInviter();
    const group = state.communityGroups.byId['group'];
    const claim = () => service.claimEventInvite('group', inviter, 'guest');
    for (const [id, from, to] of [['missing', inviter, 'guest'], ['group', inviter, 'missing'],
      ['group', inviter, inviter], ['group', 'missing', 'guest'], ['group', 'member', 'guest']]) {
      await expect(service.claimEventInvite(id, from, to)).rejects.toThrow('Forbidden');
    }
    group.policy.workspace = false;
    await expect(claim()).rejects.toThrow('Forbidden');
    group.policy.workspace = true;
    for (const status of ['deleted', 'under-review'] as const) {
      group.lifecycleStatus = status;
      await expect(claim()).rejects.toThrow('Forbidden');
    }
    group.lifecycleStatus = 'active';
    group.moderationStatus = 'blocked';
    await expect(claim()).rejects.toThrow('Forbidden');
    group.moderationStatus = 'accepted';
    member('member').status = 'deleted';
    await expect(claim()).rejects.toThrow('Forbidden');
    expect(member('guest')).toBeUndefined();
  });

  it('distinguishes missing targets from invalid or unauthorized actions', async () => {
    await expect(service.action('admin', 'unknown', 'member', 'remove')).rejects.toThrow('Group not found');
    await expect(service.action('admin', 'group', 'guest', 'remove')).rejects.toThrow('Member not found');
    await expect(service.action('admin', 'group', 'member', 'unknown')).rejects.toThrow('Invalid action');
    for (const [actor, target, action] of [
      ['admin', 'member', 'restore'], ['member', 'member', 'restore'], ['member', 'member', 'step-down-admin'],
      ['member', 'member', 'set-participant'], ['member', 'admin', 'set-organizer-only'],
      ['member', 'admin', 'step-down-admin'], ['member', 'admin', 'remove'], ['member', 'member', 'grant-vote']
    ]) await expect(service.action(actor, 'group', target, action)).rejects.toThrow('Forbidden');
    await service.action('admin', 'group', 'member', 'promote-admin');
    await expect(service.action('member', 'group', 'admin', 'remove')).rejects.toThrow('Forbidden');
    await expect(service.action('admin', 'group', 'member', 'remove')).rejects.toThrow('Forbidden');
  });

  it('distinguishes organizers from participants and refreshes the counts after a removal', async () => {
    const repository = TestBed.inject(LocalActivityMembersRepository);
    expect(repository.communityMemberCounts('group')).toMatchObject({ rosterSize: 2, hasAdmin: true });
    const organizer = await service.action('admin', 'group', 'admin', 'set-organizer-only');
    expect(organizer.group).toMatchObject({ organizerOnly: true, acceptedMembers: 2 });
    expect(repository.peekCountsByOwner(owner)?.acceptedMembers).toBe(1);
    expect(repository.communityMemberCounts('group')).toMatchObject({ rosterSize: 2, hasAdmin: true });
    await service.action('admin', 'group', 'admin', 'set-participant');
    expect(repository.peekCountsByOwner(owner)?.acceptedMembers).toBe(2);
    state.users.byId['member'].activeWorkspaceGroupId = 'group';
    await service.action('admin', 'group', 'member', 'remove');
    expect(state.users.byId['member'].activeWorkspaceGroupId).toBeNull();
    expect(repository.communityMemberCounts('group').rosterSize).toBe(1);
  });

  it('refreshes community permissions on vote changes and retries without writing twice', async () => {
    state.communityGroups.byId['group'].groupType = 'community';
    await service.action('admin', 'group', 'member', 'grant-vote');
    expect(member('member').votingEligible).toBe(true);
    const version = state.communityGroups.byId['group'].version;
    await service.action('admin', 'group', 'member', 'grant-vote');
    expect(state.communityGroups.byId['group'].version).toBe(version);
    await service.action('admin', 'group', 'member', 'revoke-vote');
    expect(member('member').votingEligible).toBe(false);
    expect(TestBed.inject(LocalCommunityCasesRepository).groupAdminsChanged).toHaveBeenCalledTimes(3);
    expect(TestBed.inject(LocalCommunityAnnouncementsRepository).membersChanged).toHaveBeenCalledTimes(3);
  });

  it('keeps the existing review when another member leaves after the owner steps down', async () => {
    await service.invite('admin', 'group', ['guest']);
    await service.action('admin', 'group', 'admin', 'step-down-admin');
    await service.action('admin', 'group', 'admin', 'step-down-admin');
    expect(notices().filter(n => n.kind === 'community-owner-left')).toHaveLength(1);
    const released = state.communityGroups.byId['group'].ownerReleasedAtIso;
    await service.action('guest', 'group', 'guest', 'remove');
    expect(state.communityGroups.byId['group'].ownerReleasedAtIso).toBe(released);
  });


  it('sums only admin attention on an admin profile, ignoring negative counts', async () => {
    const profile = state.users.byId[eventInviter()];
    profile.admin = true;
    Object.assign(profile.activities, { game: 2, feedback: -1, adminJobs: 3, adminMetrics: 4, paymentRefundsPending: 5 });
    expect((await service.workspaces('member')).workspaces[0].activity).toBe(9);
    Object.assign(profile.activities, { chat: { supportCases: { pending: 2, warned: 3, picked: 1, blocked: 4 } } });
    expect((await service.detail('member', 'group')).activity).toBe(19);
  });

  it('reads legacy groups with no pending counter or missing owner profile', async () => {
    delete state.communityGroups.byId['group'].pendingMembers;
    delete state.users.byId['admin'];
    expect(await service.detail('admin', 'group')).toMatchObject({
      pendingMembers: 0, ownerName: '', ownerAvatarUrl: null, menuCounters: {}
    });
  });


  it('joins a base group without creating a workspace when its policy is off', async () => {
    const id = 'myscoutee-community';
    state.communityGroups.byId[id] = { ...state.communityGroups.byId['group'], groupType: 'community', id };
    state.communityGroups.ids.push(id);
    expect((await service.join('guest', id)).membershipStatus).toBe('accepted');
    expect(state.users.byId[`group:${id}:guest`]).toBeUndefined();
  });


  it('updates just the addressed group membership across multiple notices, even after a group disappears', () => {
    const profile = 'workspace';
    state.users.byId[profile] = { ...state.users.byId['member'], id: profile, accountUserId: 'member', workspaceGroupId: 'gone' };
    const notice = {
      id: 'one', kind: 'community-member-joined', category: 'user' as const, recipientUserId: profile,
      title: 'Group', message: 'New member', createdAtIso: '2026-09-27T00:00:00Z',
      sourceType: 'community' as const, sourceId: 'group', payload: { communityAttention: 'members' }
    };
    const before = member('member');
    const admin = member('admin');
    const [first] = notifications.append([notice, { ...notice, id: 'two' }]);
    expect(first.payload).toMatchObject({ workspaceGroupName: 'gone' });
    expect(member('member').communityUpdates).toBe(2);
    expect(before.communityUpdates ?? 0).toBe(0);
    expect(member('admin')).toBe(admin);
    const table = state[ACTIVITY_MEMBERS_TABLE_NAME];
    notifications.append([{ ...notice, id: 'gone', sourceId: 'gone' }, { ...notice, id: 'empty', sourceId: null }]);
    expect(state[ACTIVITY_MEMBERS_TABLE_NAME]).toBe(table);
  });

  it('notifies node roles only for newly active non-workspace accounts', async () => {
    const publisher = TestBed.inject(WorkspaceRoleNotificationsService);
    const join = publisher.memberJoined.bind(publisher);
    const guest = { ...state.users.byId['guest'], profileStatus: 'public' as const };
    await join({ profileStatus: 'public' }, guest);
    await join(null, { ...guest, profileStatus: 'onboarding' });
    await join(null, { ...guest, admin: true });
    await join(null, { ...guest, operator: true });
    state.users.byId['guest'] = { ...guest, workspaceGroupId: 'group' };
    await join(null, guest);
    state.users.byId['guest'] = { ...guest, accountUserId: 'member' };
    await join(null, guest);
    expect(notices()).toEqual([]);
    state.users.byId['guest'] = guest;
    await join({ profileStatus: 'onboarding' }, guest);
    expect(notices().map(row => row.recipientUserId).sort()).toEqual(['admin', 'operator']);
  });

  it('recognizes the base community and inserts a new group exactly once', () => {
    const groups = TestBed.inject(LocalCommunityGroupsRepository);
    expect(groups.find('new')).toBeNull();
    const record = { ...groups.find('group')!, id: 'new', groupType: 'community' as const };
    groups.save(record);
    groups.save({ ...record, name: 'Updated' });
    expect(groups.records().map(group => group.name)).toEqual(['Group', 'Updated']);
    expect(groupPriorityEnabled(record)).toBe(false);
    expect(groupPriorityEnabled({ ...record, id: COMMUNITY_BASE_GROUP_ID })).toBe(false);
    expect(groupPriorityEnabled({ ...record, policy: { memberMatching: true } })).toBe(true);
    expect(groupPriorityEnabled(null)).toBe(true);
  });
});
