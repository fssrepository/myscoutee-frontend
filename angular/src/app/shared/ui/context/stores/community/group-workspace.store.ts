import { baseGroupType, isBaseGroupId, groupType, baseGroupId } from '../../../../core/contracts/groups/group-type';
import { groupTypeTrigger } from '../../../converters/community/group-type-menu';
import { AdminWorkspaceStore } from "../admin/admin-workspace.store";
import { AdminMenuStore } from "../admin/admin-menu.store";
import { AdminWorkspaceDataService } from "../../../../core/base/services/administration/admin-workspace-data.service";
import { WorkspaceUsersService } from '../../../../core/base/services/accounts/workspace-users.service';
import { AppUtils } from '@fssrepository/myscoutee-base/app/shared/core/base/app-utils';
import { ContentModerationStore } from '../content/content-moderation.store';
import { type AppMenuItem, type AppMenuPalette, UiTaskScheduler, UiPollCoordinator } from '@fssrepository/myscoutee-components';
import { CommunityGroupChangesStore } from './community-group-changes.store';
import { DestroyRef, Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { CommunityGroupsService } from '../../../../core/base/services/groups/community-groups.service';
import { GroupWorkspaceContextService } from '../../../../core/base/services/groups/group-workspace-context.service';
import { SessionService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/session.service';
import { WorkspaceUserProfileStore } from '../profile/workspace-user-profile.store';
import { FeedbackStore } from '../feedback/feedback.store';
import { ActivityStore } from '../activity/activity.store';
import { profileMenuBadgeCount } from '../app/workspace-profile.utils';
import type { UserDto } from '../../../../core/contracts/accounts/workspace-user.interface';

import type { GroupWorkspace } from '../../../../core/contracts/groups/community-group.interface';
import { emptyWorkspaceSnapshot, groupMembershipBucket, type GroupWorkspaceSnapshot } from '../../../../core/contracts/groups/community-group.interface';

@Injectable({ providedIn: 'root' })
export class GroupWorkspaceStore {
  readonly context = inject(GroupWorkspaceContextService);
  private readonly service = inject(CommunityGroupsService);
  private readonly users = inject(WorkspaceUsersService);
  private readonly admin = inject(AdminWorkspaceStore);
  private readonly adminData = inject(AdminWorkspaceDataService);
  private readonly adminMenu = inject(AdminMenuStore);
  private sessionKey = '';
  private readonly profile = inject(WorkspaceUserProfileStore);
  private readonly activities = inject(ActivityStore);
  private readonly feedback = inject(FeedbackStore);
  private readonly session = inject(SessionService);
  private readonly moderation = inject(ContentModerationStore);
  private generation = 0;
  private refreshSequence = 0;
  private readonly workspaceSnapshots = signal<readonly GroupWorkspace[]>([]);
  readonly membershipTotals = this.context.membershipTotals;
  private readonly attentionRows = computed(() => {
    const active = this.context.active();
    const profile = this.profile.activeUserProfile();
    return this.workspaceSnapshots().filter(w => groupType(w.groupType) === this.context.groupType()).map(workspace => {
      const previousPending = workspace.moderationPending ?? 0;
      const attention = workspace.role === 'Admin' && workspace.membershipStatus === 'accepted'
        ? this.moderation.attention(workspace.groupId, previousPending, workspace.moderationQueueRevision)
        : { pending: 0, revision: 0 };
      let activity = workspace.membershipStatus === 'accepted' && active?.groupId === workspace.groupId && profile?.id === workspace.profileId
        ? (profile.admin ? this.adminMenuCount(profile, workspace.groupId)
          : profileMenuBadgeCount(profile, { ...this.activities.getUserCounterOverrides(profile.id), feedback: this.feedback.counters().attention }, 'group')) + (profile.admin ? 0 : workspace.membersActivity ?? 0)
        : Math.max(0, workspace.activity - previousPending);
      if (profile?.admin && active?.groupId !== workspace.groupId && isBaseGroupId(workspace.groupId)) {
        const reviews = this.admin.reviewCountsForScope(workspace.groupId);
        const cachedProfile = this.profile.getUserProfile(workspace.profileId ?? '');
        activity = cachedProfile?.id === workspace.profileId
          ? this.adminMenuCount(cachedProfile, workspace.groupId)
          : Math.max(0, activity - (workspace.membersActivity ?? 0))
            + (reviews?.reportsUnresolved ?? 0) + (reviews?.feedbackUnresolved ?? 0);
      }
      return { ...workspace, activity: activity + attention.pending, moderationPending: attention.pending, moderationQueueRevision: attention.revision };
    });
  });
  readonly workspaces = computed(() => this.attentionRows().filter(workspace => workspace.membershipStatus === 'accepted' && workspace.policy.workspace && !!workspace.profileId));
  private readonly accountAttention = computed(() => {
    if (this.context.groupType() !== 'dating') return 0;
    const account = this.profile.getUserProfile(this.context.accountUserId());
    if (this.profile.activeUserProfile()?.admin) {
      const reviews = this.admin.reviewCountsForScope(null);
      const count = account ? this.adminMenuCount(account, null)
        : (reviews?.reportsUnresolved ?? 0) + (reviews?.feedbackUnresolved ?? 0);
      return count + (this.moderation.forScope(null)?.pendingCount ?? 0);
    }
    if (!account) return 0;
    const overrides = this.activities.getUserCounterOverrides(account.id);
    const totals = this.membershipTotals();
    return profileMenuBadgeCount(account, { ...overrides,
      menuCounters: { ...account.activities?.menuCounters, ...overrides.menuCounters,
        groups_hosting: totals.hosting, groups_participation: totals.participation },
      ...(account.id === this.feedback.userId() ? { feedback: this.feedback.counters().attention } : {}) })
      + (account.admin ? this.moderation.forScope(null)?.pendingCount ?? 0 : 0);
  });
  readonly avatarBadgeCount = computed(() => this.accountAttention()
    + this.attentionRows().filter(workspace => !this.profile.activeUserProfile()?.admin || isBaseGroupId(workspace.groupId)).reduce((sum, workspace) => sum + workspace.activity, 0));
  private adminMenuCount(profile: UserDto, groupId: string | null): number {
    const reviews = this.admin.reviewCountsForScope(groupId);
    return profileMenuBadgeCount({ ...profile, admin: true }, {
      ...this.activities.getUserCounterOverrides(profile.id),
      ...(reviews ? { game: reviews.reportsUnresolved, feedback: reviews.feedbackUnresolved } : {})
    }, 'group');
  }
  readonly error = signal('');
  readonly counters = computed(() => this.attentionRows().reduce((counts, workspace) => {
    const bucket = groupMembershipBucket(workspace);
    if (bucket !== 'explore' && bucket !== 'trash') counts[bucket] += workspace.activity;
    return counts;
  }, { hosting: 0, participation: 0, pending: 0, invitations: 0 }));
  private readonly pollCoordinator = inject(UiPollCoordinator);
  private readonly poller = new UiTaskScheduler({
    intervalMs: () => this.context.accountUserId() ? 15000 : 0,
    state: () => this.context.accountUserId(),
    pollCoordinator: this.pollCoordinator,
    task: ({ state }) => this.refresh(state)
  });
  private readonly changes = inject(CommunityGroupChangesStore);
  constructor() {
    effect(() => {
      const change = this.changes.attentionDelta();
      if (!change || change.accountId !== this.context.accountUserId()) return;
      untracked(() => this.workspaceSnapshots.update(rows => rows.map(row => row.groupId === change.groupId
        ? { ...row, activity: Math.max(0, row.activity + change.delta), membersActivity: Math.max(0, (row.membersActivity ?? 0) + change.delta) } : row)));
    });
    effect(() => {
      const change = this.changes.change();
      if (!change || change.accountId !== this.context.accountUserId()) return;
      untracked(() => {
        if (groupType(change.group.groupType) !== this.context.groupType()) return;
        this.workspaceSnapshots.update(workspaces => {
          const previous = workspaces.find(workspace => workspace.groupId === change.group.id);
          const from = previous ? groupMembershipBucket(previous) : 'explore';
          const to = groupMembershipBucket(change.group);
          if (from !== to) this.membershipTotals.update(counts => {
            const next = { ...counts };
            if (from !== 'explore') next[from] = Math.max(0, next[from] - 1);
            if (to !== 'explore') next[to]++;
            return next;
          });
          const remaining = workspaces.filter(workspace => workspace.groupId !== change.group.id);
          if (!change.group.membershipStatus || change.group.membershipStatus === 'deleted' || change.group.membershipStatus === 'blocked') return remaining;
          return [...remaining, {
            ...previous, groupId: change.group.id, profileId: previous?.profileId ?? null,
            name: change.group.name, activity: change.group.activity, role: change.group.role ?? '',
            groupType: change.group.groupType, category: change.group.category, membershipStatus: change.group.membershipStatus,
            requestKind: change.group.requestKind,
            policy: change.group.policy, membersActivity: change.group.membersActivity,
            moderationPending: change.group.moderationPending, moderationQueueRevision: change.group.moderationQueueRevision
          }];
        });
      });
    });
    inject(DestroyRef).onDestroy(() => this.poller.destroy());
    effect(() => {
      const session = this.session.session();
      const profileId = this.profile.activeUserId();
      const accountId = session ? this.session.activeUserId() : '';
      untracked(() => {
        const key = session ? `${session.kind}:${accountId}` : '';
        if (key !== this.sessionKey) {
          this.sessionKey = key;
          this.generation++;
          this.moderation.clear();
          if (!accountId || this.context.accountUserId() !== accountId) this.context.active.set(null);
          this.context.accountUserId.set(accountId);
          this.membershipTotals.set(emptyWorkspaceSnapshot());
          this.context.switching.set(false);
          this.workspaceSnapshots.set([]);
          this.error.set('');
          this.poller.stop({ abort: true });

        }
        if (this.context.accountUserId() && profileId) {
          // The initial selector data must load while the login popup is still
          // closing. Only subsequent badge refreshes are background polling.
          void this.pollCoordinator.run('foreground', () => this.refresh(accountId));
          this.poller.restart();
        }
      });
    });
  }
  readonly workspaceIndex = computed(() => {
    const palettes: AppMenuPalette[] = ['violet', 'orange', 'blue', 'rose', 'cyan', 'gold'];
    const index = new Map<string, { profileId: string | null; palette: AppMenuPalette }>();
    this.workspaces().slice().sort((a, b) => AppUtils.compareCodeUnits(a.groupId, b.groupId))
      .forEach((row, i) => index.set(row.groupId, { profileId: row.profileId, palette: palettes[i % palettes.length] }));
    return index;
  });
  trigger(workspace: GroupWorkspace | null): Pick<AppMenuItem, 'label' | 'icon' | 'palette' | 'imageFallback' | 'imageShape'> {
    const type = workspace && baseGroupType(workspace.groupId);
    if (!workspace || type) {
      const { label, icon, palette } = groupTypeTrigger(type ?? 'dating');
      return { label, icon, palette };
    }
    return { label: workspace.name, icon: '', imageFallback: AppUtils.initialsFromText(workspace.name),
      imageShape: 'circle', palette: this.workspaceIndex().get(workspace.groupId)?.palette ?? 'violet' };
  }
  menuItems(selected: string, includeAll = false): AppMenuItem[] {
    const accountCount = this.accountAttention();
    const items: AppMenuItem[] = [
      ...(includeAll ? [{ id: 'all', label: 'all', icon: 'apps', palette: 'slate' as const }] : []),
      ...(this.context.groupType() === 'dating' ? [{ id: 'main', ...this.trigger(null),
        counter: includeAll ? null : accountCount || null, counterTone: 'alert' as const }] : []),
      ...this.workspaces().filter(workspace => !this.profile.activeUserProfile()?.admin || isBaseGroupId(workspace.groupId))
        .sort((left, right) => Number(isBaseGroupId(right.groupId)) - Number(isBaseGroupId(left.groupId)))
        .map(workspace => ({
        id: workspace.groupId, ...this.trigger(workspace), counter: includeAll ? null : workspace.activity || null,
        counterTone: 'alert' as const
      }))
    ];
    return items.map(item => ({ ...item, kind: 'radio', checked: selected === item.id, active: selected === item.id,
      showCheck: true, surface: 'tinted' }));
  }
  async refresh(accountId = this.context.accountUserId()): Promise<void> {
    if (!accountId) return;
    const apply = this.beginRefresh(accountId);
    await apply(await this.service.workspaces(accountId));
  }
  beginRefresh(accountId: string) {
    const generation = this.generation;
    const sequence = ++this.refreshSequence;
    const revision = this.context.revision();
    const mutation = this.changes.revision();
    const product = this.context.groupType();
    return async ({ workspaces, ...counts }: GroupWorkspaceSnapshot) => {
      if (revision !== this.context.revision() || generation !== this.generation || sequence !== this.refreshSequence
          || mutation !== this.changes.revision() || accountId !== this.context.accountUserId() || product !== this.context.groupType()) return;
      this.membershipTotals.set(counts);
      this.workspaceSnapshots.set(workspaces);
      const active = this.context.active();
      if (active) {
        const updated = workspaces.find(w => w.groupId === active.groupId && w.membershipStatus === 'accepted' && w.policy.workspace && w.profileId);
        if (updated) this.context.active.set(updated);
        else await this.select(baseGroupId(product));
      } else if (this.profile.activeUserProfile()?.admin) {
        // Admin sessions can restore a scoped dashboard before the selector.
        const restored = workspaces.find(workspace => workspace.profileId === this.profile.activeUserId()
          && workspace.membershipStatus === 'accepted' && workspace.policy.workspace);
        if (restored) this.context.active.set(restored);
      }
    };
  }
  async select(groupId: string | null): Promise<boolean> {
    if (this.context.switching()) return false;
    if ((this.context.active()?.groupId ?? null) === groupId
        && this.users.profileExtLoadState().status === 'success') return true;
    const generation = this.generation;
    const adminMode = this.profile.activeUserProfile()?.admin === true;
    if (adminMode) this.adminMenu.closePopup();
    this.error.set(''); this.context.switching.set(true);
    try {
      // Admin review counts remain derived from the dashboard; persisting them
      // into the workspace baseline would add them again on the next switch.
      if (!adminMode) this.workspaceSnapshots.set(this.attentionRows());
      const selected = await this.users.loadProfileExtById(this.context.accountUserId(), undefined, groupId);
      if (generation !== this.generation) return false;
      if (!selected) { this.error.set('groups.switch.failed'); return false; }
      if (adminMode && selected.profile.admin) {
        const dashboard = await this.adminData.loadDashboard(selected.profile.id);
        if (generation !== this.generation || selected.profile.id !== this.profile.activeUserId()) return false;
        this.admin.applyDashboard(dashboard);
      }
      return true;
    } catch { if (generation === this.generation) this.error.set('groups.switch.failed'); return false; }
    finally { if (generation === this.generation) this.context.switching.set(false); }
  }
}
