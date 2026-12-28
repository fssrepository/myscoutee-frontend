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
import type { GroupWorkspace } from '../../../../core/contracts/groups/community-group.interface';
import type { UserDto } from '../../../../core/contracts/accounts/workspace-user.interface';
import { profileMenuBadgeCount } from '../app/workspace-profile.utils';
import { AdminWorkspaceStore } from '../admin/admin-workspace.store';

describe('Group workspace attention scope and live updates', () => {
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
    response = async () => baseline();
    TestBed.configureTestingModule({ providers: [
      { provide: CommunityGroupsService, useValue: { workspaces: () => response() } },
      { provide: WorkspaceUsersService, useValue: {} },
      { provide: AppRuntimeStore, useValue: {} },
      { provide: SessionService, useValue: { session: signal(null) } },
      { provide: WorkspaceUserProfileStore, useValue: { activeUserProfile: signal(null), activeUserId: signal(''),
        getUserProfile: () => null, getUserImpressionChangeFlags: () => ({ host: true, member: false }) } },
      { provide: ActivityStore, useValue: { getUserCounterOverrides: () => ({}) } },
      { provide: FeedbackStore, useValue: {
        userId: () => TestBed.inject(WorkspaceUserProfileStore).activeUserId(),
        counters: () => ({ attention: TestBed.inject(WorkspaceUserProfileStore).activeUserProfile()?.activities?.feedback ?? 0 })
      } },
      { provide: ContentModerationStore, useValue: { attention: (_id: string, pending: number, revision: number) => ({ pending, revision }), forScope: () => null } },
      { provide: UiPollCoordinator, useValue: {} }
    ] });
    store = TestBed.inject(GroupWorkspaceStore);
    changes = TestBed.inject(CommunityGroupChangesStore);
    TestBed.tick();
    TestBed.inject(GroupWorkspaceContextService).accountUserId.set('account');
  });
  afterEach(() => TestBed.resetTestingModule());

  it('keeps the accepted-workspace selector at 2 while Groups includes the pending invitation as 3', async () => {
    await store.refresh();
    expect(store.workspaces().map(value => value.groupId)).toEqual(['design', 'friends']);
    expect(store.menuItems('main').reduce((sum, item) => sum + Number(item.counter ?? 0), 0)).toBe(2);
    expect(store.counters()).toEqual({ hosting: 2, participation: 0, pending: 0, invitations: 1 });
    expect(store.categoryCount('explore', 'friends')).toBe(0);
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

  it('keeps default-profile badges on Main profile and omits counters in the notification filter', async () => {
    await store.refresh();
    TestBed.inject(WorkspaceUserProfileStore).getUserProfile = () => ({ id: 'account', activities: {
      menuCounters: { groups_hosting: 6, groups_participation: 2 }, game: 2, invitations: 3, event: { all: 4 }, cars: 5, tickets: 6, contacts: 80,
      contactRequestsPending: 1, paymentRefundsPending: 2, notifications: 99
    } } as unknown as UserDto);
    expect(store.menuItems('main').find(item => item.id === 'main')?.counter).toBe(25);
    expect(store.menuItems('main').find(item => item.id === 'design')?.counter).toBe(1);
    expect(store.avatarBadgeCount()).toBe(28);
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

  it('uses the admin review counts after a workspace load replaces the account with its member presentation', async () => {
    const work = { ...row('myscoutee-work', 'accepted', 'Admin'), activity: 0, membersActivity: 0 };
    const community = { ...row('myscoutee-community', 'accepted', 'Admin'), activity: 0, membersActivity: 0 };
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
      expect(counters).toEqual({ main: 4, 'myscoutee-work': 1, 'myscoutee-community': 3 });
      expect(store.avatarBadgeCount()).toBe(8);
    }
    TestBed.inject(WorkspaceUsersService).loadProfileExtById = async () => null as never;
    for (let attempt = 0; attempt < 2; attempt++) {
      await store.select(null);
      expect(store.avatarBadgeCount()).toBe(8);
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
