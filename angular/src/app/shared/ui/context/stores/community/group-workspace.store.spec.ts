import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { GroupWorkspaceStore } from './group-workspace.store';
import { CommunityGroupChangesStore } from './community-group-changes.store';
import { GroupWorkspaceContextService } from '../../../../core/base/services/groups/group-workspace-context.service';
import { CommunityGroupsService } from '../../../../core/base/services/groups/community-groups.service';
import { WorkspaceUsersService } from '../../../../core/base/services/accounts/workspace-users.service';
import { SessionService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/session.service';
import { AppRuntimeStore } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/app/app-runtime.store';
import { WorkspaceUserProfileStore } from '../profile/workspace-user-profile.store';
import { ActivityStore } from '../activity/activity.store';
import { FeedbackStore } from '../feedback/feedback.store';
import { ContentModerationStore } from '../content/content-moderation.store';
import { UiPollCoordinator } from '@fssrepository/myscoutee-components';
import type { CommunityGroup, GroupWorkspace } from '../../../../core/contracts/groups/community-group.interface';
import type { UserDto } from '../../../../core/contracts/accounts/workspace-user.interface';
import { profileMenuBadgeCount } from '../app/workspace-profile.utils';
import { AdminWorkspaceDataService } from '../../../../core/base/services/administration/admin-workspace-data.service';
import { AdminWorkspaceStore } from '../admin/admin-workspace.store';

describe('Group workspace attention scope and live updates', () => {
  const session = signal<{ kind: string } | null>(null);
  const accountId = signal('account');
  const profileId = signal('');
  const run = vi.fn((_priority: string, task: (context: object) => unknown) => task({}));
  let store: GroupWorkspaceStore;
  let changes: CommunityGroupChangesStore;
  let response: () => Promise<GroupWorkspace[]>;
  const row = (groupId: string, membershipStatus: 'accepted' | 'pending', role: string): GroupWorkspace => ({
    groupId, membershipStatus, requestKind: membershipStatus === 'pending' ? 'invite' : null, role, name: groupId, category: 'friends',
    profileId: membershipStatus === 'accepted' ? `profile:${groupId}` : null,
    activity: 1, membersActivity: 1, moderationPending: 0, moderationQueueRevision: 0,
    policy: { workspace: true, enabled: false, requiredFields: [] }
  });
  const baseline = () => [row('design', 'accepted', 'Admin'), row('friends', 'accepted', 'Admin'), row('invite', 'pending', 'Member')];

  beforeEach(() => {
    session.set(null);
    accountId.set('account');
    profileId.set('');
    run.mockClear();
    response = async () => baseline();
    TestBed.configureTestingModule({ providers: [
      { provide: CommunityGroupsService, useValue: { workspaces: async () => ({ hosting: 2, participation: 0, pending: 0, invitations: 1, trash: 0, workspaces: await response() }) } },
      { provide: WorkspaceUsersService, useValue: {} },
      { provide: AppRuntimeStore, useValue: {} },
      { provide: SessionService, useValue: { session, activeUserId: accountId } },
      { provide: WorkspaceUserProfileStore, useValue: { activeUserProfile: signal(null), activeUserId: profileId,
        getUserProfile: () => null, getUserImpressionChangeFlags: () => ({ host: true, member: false }) } },
      { provide: ActivityStore, useValue: { getUserCounterOverrides: () => ({}) } },
      { provide: FeedbackStore, useValue: {
        userId: () => TestBed.inject(WorkspaceUserProfileStore).activeUserId(),
        counters: () => ({ attention: TestBed.inject(WorkspaceUserProfileStore).activeUserProfile()?.activities?.feedback ?? 0 })
      } },
      { provide: ContentModerationStore, useValue: { clear: vi.fn(), attention: (_id: string, pending: number, revision: number) => ({ pending, revision }), forScope: () => null } },
      { provide: UiPollCoordinator, useValue: { run } }
    ] });
    store = TestBed.inject(GroupWorkspaceStore);
    changes = TestBed.inject(CommunityGroupChangesStore);
    TestBed.tick();
    TestBed.inject(GroupWorkspaceContextService).accountUserId.set('account');
  });
  afterEach(() => { TestBed.resetTestingModule(); vi.useRealTimers(); });

  it('keeps the accepted-workspace selector at 2 while Groups includes the pending invitation as 3', async () => {
    await store.refresh();
    expect(store.workspaces().map(value => value.groupId)).toEqual(['design', 'friends']);
    expect(store.menuItems('main').reduce((sum, item) => sum + Number(item.counter ?? 0), 0)).toBe(2);
    expect(store.counters()).toEqual({ hosting: 2, participation: 0, pending: 0, invitations: 1 });
  });

  it('assigns stable colours in ID order without changing the order of the selector', async () => {
    response = async () => [row('z', 'accepted', 'Member'), row('b', 'accepted', 'Admin'), row('a', 'pending', 'Member')];
    await store.refresh();
    const index = store.workspaceIndex();
    expect(index.size).toBe(2);
    expect(index.get('b')).toEqual({ profileId: 'profile:b', palette: 'violet' });
    expect(store.menuItems('b').slice(1).map(item => [item.id, item.palette])).toEqual([['z', 'orange'], ['b', 'violet']]);
    expect(store.menuItems('z')[1].checked).toBe(true);
    expect(store.workspaceIndex()).toBe(index);
    expect(store.trigger(row('unknown', 'accepted', 'Admin')).palette).toBe('violet');
  });

  it('moves group totals only for the current account and product', async () => {
    await store.refresh();
    const group: CommunityGroup = {
      ...baseline()[0], id: 'design', role: 'Member', groupType: 'dating', category: 'friends',
      membershipStatus: 'accepted', requestKind: null, ownerUserId: 'owner', ownerName: 'Owner', ownerAvatarUrl: null,
      description: '', imageUrl: null, visibility: 'public', hideMembers: false, createdAtIso: '', updatedAtIso: '',
      version: 1, organizerOnly: false, acceptedMembers: 2, pendingMembers: 0, distanceKm: null
    };
    const publish = (accountId: string, value: CommunityGroup) => {
      changes.publish(accountId, value);
      TestBed.tick();
    };
    publish('other', group);
    publish('account', { ...group, groupType: 'work' });
    expect(store.membershipTotals().hosting).toBe(2);
    publish('account', group);
    expect(store.membershipTotals()).toMatchObject({ hosting: 1, participation: 1 });
    publish('account', { ...group, name: 'Renamed' });
    expect(store.workspaceIndex().get('design')?.profileId).toBe('profile:design');
    expect(store.membershipTotals().participation).toBe(1);
    publish('account', { ...group, membershipStatus: 'deleted' });
    expect(store.membershipTotals()).toMatchObject({ participation: 0, trash: 1 });
    expect(store.workspaceIndex().has('design')).toBe(false);
    publish('account', { ...group, id: 'new', membershipStatus: 'pending', role: null, requestKind: 'join' });
    expect(store.membershipTotals().pending).toBe(1);
    publish('account', { ...group, id: 'new', membershipStatus: null });
    expect(store.membershipTotals().pending).toBe(0);
    changes.signalAttentionDelta('account', 'friends', 0);
    expect(changes.attentionDelta()).toBeNull();
  });

  it('ignores a stale response after a newer list, revision, account or product', async () => {
    const snapshot = { hosting: 12, participation: 0, trash: 0, invitations: 0, pending: 0, workspaces: baseline() };
    const older = store.beginRefresh('account');
    await store.refresh();
    await older(snapshot);
    await store.beginRefresh('other')(snapshot);
    const beforeRevision = store.beginRefresh('account');
    store.context.revision.update(value => value + 1);
    await beforeRevision(snapshot);
    const beforeProduct = store.beginRefresh('account');
    store.context.active.set({ ...baseline()[0], groupType: 'work' });
    await beforeProduct(snapshot);
    expect(store.membershipTotals().hosting).toBe(2);
    expect(store.workspaces()).toEqual([]);
  });

  it('returns to the product base when access to the selected group is lost', async () => {
    const work = { ...baseline()[0], groupType: 'work' as const };
    store.context.active.set(work);
    response = async () => [{ ...work, name: 'New name' }];
    await store.refresh();
    expect(store.context.active()?.name).toBe('New name');
    const loadProfileExtById = vi.fn().mockResolvedValueOnce({ profile: {} }).mockRejectedValueOnce(new Error('offline'));
    Object.assign(TestBed.inject(WorkspaceUsersService), { loadProfileExtById, profileExtLoadState: () => ({ status: 'success' }) });
    expect(await store.select(work.groupId)).toBe(true);
    response = async () => [];
    await store.refresh();
    expect(loadProfileExtById).toHaveBeenCalledExactlyOnceWith('account', undefined, 'myscoutee-work');
    expect(await store.select('another')).toBe(false);
    expect(store.error()).toBe('groups.switch.failed');
    expect(store.context.switching()).toBe(false);
    store.context.switching.set(true);
    expect(await store.select('another')).toBe(false);
    expect(loadProfileExtById).toHaveBeenCalledTimes(2);
  });

  it('totals the selected user’s group-profile menu badges and applies live counter changes only there', async () => {
    await store.refresh();
    const context = TestBed.inject(GroupWorkspaceContextService);
    context.active.set(baseline()[0]);
    const profile = { id: 'profile:design', activities: { game: 2, chats: 3, invitations: 4,
      event: { all: 5 }, feedback: 6, contacts: 80, contactRequestsPending: 2,
      cars: 20, tickets: 30, paymentRefundsPending: 3, notifications: 99 } } as unknown as UserDto;
    const userStore = TestBed.inject(WorkspaceUserProfileStore);
    (userStore.activeUserProfile as ReturnType<typeof signal>).set(profile);
    const overrides = signal({ event: { all: 5 } });
    TestBed.inject(ActivityStore).getUserCounterOverrides = () => overrides() as never;
    const expected = profileMenuBadgeCount(profile, {}, 'group');
    expect(expected).toBe(14);
    expect(store.menuItems('design').find(item => item.id === 'design')?.counter).toBe(expected + 1);
    expect(store.menuItems('design').find(item => item.id === 'friends')?.counter).toBe(1);
    overrides.set({ event: { all: 7 } });
    expect(store.menuItems('design').find(item => item.id === 'design')?.counter).toBe(expected + 3);
    expect(store.counters()).toEqual({ hosting: expected + 4, participation: 0, pending: 0, invitations: 1 });
  });

  it('uses two scoped memberships instead of eight account memberships on Main and hides notification filter counters', async () => {
    await store.refresh();
    TestBed.inject(WorkspaceUserProfileStore).getUserProfile = () => ({ id: 'account', activities: {
      menuCounters: { groups_hosting: 6, groups_participation: 2 }, game: 2, invitations: 3, event: { all: 4 }, cars: 5, tickets: 6, contacts: 80,
      contactRequestsPending: 1, paymentRefundsPending: 2, notifications: 99
    } } as unknown as UserDto);
    expect(store.menuItems('main').find(item => item.id === 'main')?.counter).toBe(19);
    expect(store.menuItems('main').find(item => item.id === 'design')?.counter).toBe(1);
    expect(store.avatarBadgeCount()).toBe(22);
    expect(store.menuItems('all', true).every(item => !item.counter)).toBe(true);
  });

  it('applies a read delta in place and rejects the older poll instead of restoring the old count', async () => {
    await store.refresh();
    let finish!: (rows: GroupWorkspace[]) => void;
    response = () => new Promise(resolve => { finish = resolve; });
    const inFlight = store.refresh();
    changes.signalAttentionDelta('account', 'design', -1);
    TestBed.tick();
    expect(store.counters()).toEqual({ hosting: 1, participation: 0, pending: 0, invitations: 1 });
    finish(baseline());
    await inFlight;
    expect(store.counters()).toEqual({ hosting: 1, participation: 0, pending: 0, invitations: 1 });
    changes.signalAttentionDelta('another-account', 'friends', -1);
    TestBed.tick();
    expect(store.counters()).toEqual({ hosting: 1, participation: 0, pending: 0, invitations: 1 });
  });

  it('loads the selector once at sign-in, polls in the background and stops at logout', async () => {
    vi.useFakeTimers();
    session.set({ kind: 'demo' });
    TestBed.tick();
    expect(run).not.toHaveBeenCalled();
    profileId.set('account');
    TestBed.tick();
    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledExactlyOnceWith('foreground', expect.any(Function));
    expect(store.membershipTotals().hosting).toBe(2);
    await vi.advanceTimersByTimeAsync(15000);
    expect(run).toHaveBeenLastCalledWith('background', expect.any(Function), expect.any(AbortSignal));
    store.context.accountUserId.set('');
    await vi.advanceTimersByTimeAsync(15000);
    session.set(null);
    TestBed.tick();
    await vi.advanceTimersByTimeAsync(30000);
    await store.refresh();
    expect(run).toHaveBeenCalledTimes(2);
    expect(store.workspaces()).toEqual([]);
    expect(store.membershipTotals().hosting).toBe(0);
  });

  it('discards late selections and polls when the account changes', async () => {
    const users = TestBed.inject(WorkspaceUsersService);
    const loadProfileExtById = vi.fn().mockResolvedValueOnce({ profile: {} }).mockRejectedValueOnce(new Error('old'));
    Object.assign(users, { loadProfileExtById, profileExtLoadState: () => ({ status: 'pending' }) });
    const read = store.refresh();
    const first = store.select('design');
    session.set({ kind: 'demo' });
    accountId.set('other');
    TestBed.tick();
    expect(await first).toBe(false);
    await read;
    expect(store.workspaces()).toEqual([]);
    const second = store.select(null);
    session.set(null);
    TestBed.tick();
    expect(await second).toBe(false);
    expect(store.error()).toBe('');
    expect(store.context.switching()).toBe(false);
  });

  it('ignores a stale admin dashboard and applies only the active one', async () => {
    const users = TestBed.inject(WorkspaceUserProfileStore);
    (users.activeUserProfile as ReturnType<typeof signal>).set({ id: 'admin', admin: true });
    const profile = { id: 'admin', admin: true };
    const loadProfileExtById = vi.fn().mockResolvedValue({ profile });
    Object.assign(TestBed.inject(WorkspaceUsersService), { loadProfileExtById });
    const dashboard = { reviewCounts: {} };
    const loadDashboard = vi.fn().mockResolvedValue(dashboard);
    Object.assign(TestBed.inject(AdminWorkspaceDataService), { loadDashboard });
    const applyDashboard = vi.spyOn(TestBed.inject(AdminWorkspaceStore), 'applyDashboard').mockImplementation(value => value);
    expect(await store.select('design')).toBe(false);
    expect(applyDashboard).not.toHaveBeenCalled();
    profileId.set('admin');
    expect(await store.select('design')).toBe(true);
    expect(applyDashboard).toHaveBeenCalledExactlyOnceWith(dashboard);
    loadDashboard.mockImplementationOnce(async () => {
      session.set({ kind: 'demo' });
      accountId.set('next');
      TestBed.tick();
      return dashboard;
    });
    expect(await store.select('friends')).toBe(false);
    expect(applyDashboard).toHaveBeenCalledOnce();
  });

  it('treats missing activity data as zero and updates the member badge from the active profile', async () => {
    const current = { ...baseline()[0], membersActivity: undefined, moderationPending: undefined, activity: 0 };
    response = async () => [current, { ...baseline()[1], membershipStatus: undefined, profileId: null }];
    const users = TestBed.inject(WorkspaceUserProfileStore);
    (users.activeUserProfile as ReturnType<typeof signal>).set({ id: current.profileId, activities: {} });
    store.context.active.set(current);
    await store.refresh();
    expect(store.counters().hosting).toBe(0);
    expect(store.menuItems('design')[1].counter).toBeNull();
    changes.signalAttentionDelta('account', 'design', 3);
    TestBed.tick();
    expect(store.counters().hosting).toBe(3);
  });

  it('retains the main account moderation and feedback counters during profile changes', async () => {
    const users = TestBed.inject(WorkspaceUserProfileStore);
    profileId.set('account');
    users.getUserProfile = () => ({ id: 'account', admin: true, activities: { adminJobs: 2 } } as UserDto);
    expect(store.avatarBadgeCount()).toBe(2);
    (users.activeUserProfile as ReturnType<typeof signal>).set({ id: 'account', admin: true });
    await store.refresh();
    expect(store.context.active()).toBeNull();
    expect(store.avatarBadgeCount()).toBe(2);
    users.getUserProfile = () => null;
    (users.activeUserProfile as ReturnType<typeof signal>).set({ id: 'admin', admin: true });
    expect(store.avatarBadgeCount()).toBe(0);
  });

  it('uses the inactive base dashboard or its cached profile without counting member activity twice', async () => {
    const users = TestBed.inject(WorkspaceUserProfileStore);
    const current = { ...row('office', 'accepted', 'Admin'), groupType: 'work' as const };
    const base = { ...row('myscoutee-work', 'accepted', 'Admin'), groupType: 'work' as const, activity: 4 };
    store.context.active.set(current);
    (users.activeUserProfile as ReturnType<typeof signal>).set({ id: current.profileId, admin: true });
    response = async () => [current, base];
    await store.refresh();
    expect(store.avatarBadgeCount()).toBe(3);
    TestBed.inject(AdminWorkspaceStore).reviewCountsForScope = () => ({
      reportsUnresolved: 2, feedbackUnresolved: 3, reportsResolved: 0, feedbackResolved: 0
    });
    response = async () => [current, { ...base, membersActivity: undefined, profileId: null }];
    await store.refresh();
    expect(store.avatarBadgeCount()).toBe(9);
    users.getUserProfile = () => ({ id: base.profileId, admin: true, activities: { adminJobs: 1 } } as UserDto);
    response = async () => [current, base];
    await store.refresh();
    expect(store.avatarBadgeCount()).toBe(6);
  });

  it('uses the admin review counts after a workspace load replaces the account with its member presentation', async () => {
    const work = { ...row('myscoutee-work', 'accepted', 'Admin'), groupType: 'work' as const, activity: 0, membersActivity: 0 };
    const community = { ...row('myscoutee-community', 'accepted', 'Admin'), groupType: 'community' as const, activity: 0, membersActivity: 0 };
    response = async () => [work, community];
    const users = TestBed.inject(WorkspaceUserProfileStore);
    users.getUserProfile = () => ({ id: 'account', admin: false,
      activities: { game: 0, feedback: 0, event: { all: 2 } } } as unknown as UserDto);
    TestBed.inject(AdminWorkspaceStore).reviewCountsForScope = groupId => ({
      reportsUnresolved: groupId === null ? 2 : groupId === 'myscoutee-work' ? 1 : 0,
      feedbackUnresolved: groupId === null ? 2 : groupId === 'myscoutee-community' ? 3 : 0,
      reportsResolved: 0, feedbackResolved: 0
    });
    TestBed.inject(ActivityStore).getUserCounterOverrides = () => ({ game: 0, feedback: 0 });
    await store.refresh();
    for (const workspace of [work, community]) {
      TestBed.inject(GroupWorkspaceContextService).active.set(workspace);
      (users.activeUserProfile as ReturnType<typeof signal>).set({ id: workspace.profileId, admin: true, activities: {} });
      const counters = Object.fromEntries(store.menuItems(workspace.groupId).map(item => [item.id, item.counter]));
      expect(counters).toEqual({ [workspace.groupId]: workspace === work ? 1 : 3 });
      expect(store.avatarBadgeCount()).toBe(workspace === work ? 1 : 3);
    }
    TestBed.inject(WorkspaceUsersService).loadProfileExtById = async () => null as never;
    for (let attempt = 0; attempt < 2; attempt++) {
      await store.select(null);
      expect(store.avatarBadgeCount()).toBe(3);
    }
  });

  it('retains Dating review badges when the admin dashboard restores before the account profile', () => {
    const users = TestBed.inject(WorkspaceUserProfileStore);
    (users.activeUserProfile as ReturnType<typeof signal>).set({ id: 'group:community:account', admin: true });
    TestBed.inject(AdminWorkspaceStore).reviewCountsForScope = () => ({
      reportsUnresolved: 2, feedbackUnresolved: 2, reportsResolved: 0, feedbackResolved: 0
    });
    expect(store.menuItems('main').find(item => item.id === 'main')?.counter).toBe(4);
    expect(store.avatarBadgeCount()).toBe(4);
  });

  it('restores the selector scope from the already restored admin profile', async () => {
    const community = row('myscoutee-community', 'accepted', 'Admin');
    response = async () => [community];
    const users = TestBed.inject(WorkspaceUserProfileStore);
    (users.activeUserProfile as ReturnType<typeof signal>).set({ id: community.profileId, admin: true });
    (users.activeUserId as ReturnType<typeof signal>).set(community.profileId);
    await store.refresh();
    expect(store.context.active()?.groupId).toBe(community.groupId);
  });

  it('does not grant pending administrators a moderation count or selectable workspace', async () => {
    response = async () => [{ ...row('pending-admin', 'pending', 'Admin'), activity: 8, moderationPending: 7 }];
    await store.refresh();
    expect(store.workspaces()).toEqual([]);
    expect(store.counters()).toEqual({ hosting: 0, participation: 0, pending: 0, invitations: 1 });
  });
});
