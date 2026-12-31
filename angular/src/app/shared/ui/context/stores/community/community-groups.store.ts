import { POPUP_ADAPTERS, POPUP_ADAPTER } from '../../popup-adapter-loaders';
import { ActivityInvitePopupStore } from '../activity/activity-invite-popup.store';
import { CommunityGroupChangesStore } from './community-group-changes.store';
import { GroupWorkspaceStore } from './group-workspace.store';
import { DialogStore, type ListQuery } from '@fssrepository/myscoutee-components';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import { CommunityGroupConverter } from '../../../converters/community/community-group.converter';
import { GroupWorkspaceContextService } from '../../../../core/base/services/groups/group-workspace-context.service';
import { Injectable, inject, signal, effect, computed, type Type } from '@angular/core';
import type { AdminUserDto } from '../../../../core/contracts/administration/admin.interface';
import { CommunityGroupsService } from '../../../../core/base/services/groups/community-groups.service';
import { ActivityMembersService } from '../../../../core/base/services/events/activity-members.service';
import { WorkspaceUserProfileStore } from '../profile/workspace-user-profile.store';
import { MemberMenuStore } from '../app/member-menu.store';
import type { CommunityGroup, CommunityGroupSummary, SaveCommunityGroup, GroupFilters, GroupBucket, GroupSyncRequest } from '../../../../core/contracts/groups/community-group.interface';

import { canPreviewGroupMembers } from '../../../../core/contracts/groups/community-group.interface';
import { groupType } from '../../../../core/contracts/groups/group-type';
@Injectable({ providedIn: 'root' })
export class CommunityGroupsStore {
  private readonly popupAdapters = inject(POPUP_ADAPTERS);
  private readonly invites = inject(ActivityInvitePopupStore);
  private readonly dialogs = inject(DialogStore);
  private readonly i18n = inject(I18nService);
  private readonly workspace = inject(GroupWorkspaceContextService);
  private readonly service = inject(CommunityGroupsService);
  private readonly membersService = inject(ActivityMembersService);
  private readonly profile = inject(WorkspaceUserProfileStore);
  private readonly memberMenu = inject(MemberMenuStore);
  readonly openUserId = signal<string | null>(null);
  readonly exploreOpen = signal(false);
  readonly initialBucket = signal<GroupBucket>('hosting');
  readonly editor = signal<{ group: CommunityGroup | null; readOnly: boolean; loading?: boolean } | null>(null);
  readonly moderationComponent = signal<Type<unknown> | null>(null);
  readonly moderationContext = signal<{ groupId: string; name: string; actor: AdminUserDto } | null>(null);
  private editorRequest: AbortController | null = null;
  private readonly changes = inject(CommunityGroupChangesStore);
  readonly attentionDelta = this.changes.attentionDelta;
  readonly changed = computed(() => {
    const change = this.changes.change();
    return change?.accountId === this.openUserId() && groupType(change.group.groupType) === this.workspace.groupType() ? change.group : null;
  });
  private readonly workspaces = inject(GroupWorkspaceStore);
  readonly counters = this.workspaces.membershipTotals;
  readonly busy = signal(false);
  readonly error = signal('');
  constructor() {
    effect(() => { if (this.openUserId() && this.openUserId() !== this.workspace.accountId(this.profile.activeUserId())) this.close(); });
  }
  open(bucket: GroupBucket = 'hosting'): void {
    this.error.set(''); this.initialBucket.set(bucket === 'explore' ? 'hosting' : bucket); this.exploreOpen.set(bucket === 'explore');
    this.openUserId.set(this.workspace.accountId(this.profile.getActiveUserId()));
  }
  openExplore(): void { this.error.set(''); this.exploreOpen.set(true); }
  closeExplore(): void { this.exploreOpen.set(false); }
  async openInvitation(groupId: string): Promise<void> {
    this.open('invitations');
    const userId = this.openUserId()!;
    try {
      const group = await this.service.detail(userId, groupId);
      if (userId !== this.openUserId()) return;
      this.initialBucket.set(group.role === 'Admin' ? 'hosting' : group.membershipStatus === 'pending' ? 'invitations' : 'participation');
      this.changes.publish(userId, group);
      if (!group.canTakeOver) this.members(group);
    } catch (error) { this.showError(userId, error); }
  }
  closeEditor(): void { this.editorRequest?.abort(); this.editorRequest = null; this.editor.set(null); }
  close(): void { this.closeExplore(); this.closeEditor(); this.moderationContext.set(null); this.openUserId.set(null); }
  async sync(request: GroupSyncRequest, signal?: AbortSignal) {
    const accountId = this.openUserId();
    if (!accountId) throw new DOMException('Group list closed', 'AbortError');
    const revision = this.changes.revision();
    const apply = this.workspaces.beginRefresh(accountId);
    const result = await this.service.sync(accountId, request, signal);
    if (accountId !== this.openUserId() || revision !== this.changes.revision())
      throw new DOMException('Group changed while polling', 'AbortError');
    if (result.context) await apply(result.context);
    return result;
  }
  async page(query: ListQuery<GroupFilters>, signal?: AbortSignal) {
    const userId = this.openUserId();
    if (!userId) throw new DOMException('Group list closed', 'AbortError');
    const apply = query.cursor ? null : this.workspaces.beginRefresh(userId);
    const page = await this.service.page(userId, query, signal);
    signal?.throwIfAborted();
    if (userId !== this.openUserId()) throw new DOMException('Group list closed', 'AbortError');
    if (page.context) await apply?.(page.context);
    return page;
  }
  members(group: CommunityGroupSummary): void {
    if (!canPreviewGroupMembers(group)) return;
    const userId = this.openUserId();
    if (!userId) return;
    this.memberMenu.requestActivitiesNavigation({ type: 'members', ownerType: 'community', ownerId: group.id, ownerUserId: group.ownerUserId,
      communityUnderReview: group.lifecycleStatus === 'under-review',
      subtitle: group.name, canManage: group.role === 'Admin' && group.membershipStatus === 'accepted',
      acceptedMembers: group.acceptedMembers, pendingMembers: group.pendingMembers, capacityTotal: group.acceptedMembers,
      onMembersChanged: (_members, _change, _totals, acceptedViewerId) => {
        if (this.openUserId() !== userId) return;
        if (acceptedViewerId === userId) void this.refresh(userId, group.id);
        else void this.workspaces.refresh();
      } });
  }
  private async refresh(userId: string, id: string): Promise<void> {
    try { const group = await this.service.detail(userId, id); if (userId === this.openUserId()) { this.changes.publish(userId, group); void this.workspaces.refresh(); } }
    catch (error) { this.showError(userId, error); }
  }
  async save(value: SaveCommunityGroup): Promise<void> {
    const userId = this.openUserId();
    if (!userId || this.busy()) return;
    this.busy.set(true); this.error.set('');
    try { const group = await this.service.save({ ...value, userId });
      if (userId === this.openUserId()) { this.changes.publish(userId, group); this.editor.set(null); void this.workspaces.refresh(); }
    } catch (error) { this.showError(userId, error); } finally { this.busy.set(false); }
  }
  async action(action: string, group: CommunityGroupSummary): Promise<void> {
    const userId = this.openUserId();
    if (!userId) return;
    if (action === 'share') {
      await this.invites.openExternalInvitePopup('community', group.id, group.name, userId);
      return;
    }
    if (action === 'moderation') {
      if (group.role !== 'Admin' || group.membershipStatus !== 'accepted') return;
      try {
        const workspace = this.workspaces.workspaceIndex().get(group.id);
        const profile = this.profile.getUserProfile(userId);
        if (!workspace?.profileId || !profile) throw new Error('groups.forbidden');
        const component = await this.popupAdapters.load(POPUP_ADAPTER.CONTENT_MODERATION_POPUP);
        if (userId !== this.openUserId()) return;
        this.moderationComponent.set(component.ContentModerationPopupComponent);
        this.moderationContext.set({ groupId: group.id, name: group.name, actor: {
          id: workspace.profileId, name: profile.name, initials: profile.initials, email: '', headline: '', about: '', images: [...(profile.images ?? [])]
        } });
      } catch (error) { this.showError(userId, error); }
      return;
    }
    if (action === 'view' || action === 'edit') {
      this.closeEditor(); this.error.set('');
      const controller = new AbortController(); this.editorRequest = controller;
      this.editor.set({ group: null, readOnly: action === 'view', loading: true });
      try {
        const detail = await this.service.detail(userId, group.id, controller.signal);
        if (!controller.signal.aborted && userId === this.openUserId()) this.editor.set({ group: detail, readOnly: action === 'view' });
      } catch (error) {
        if (!controller.signal.aborted) { this.editor.set(null); this.showError(userId, error); }
      }
      return;
    }
    if (action !== 'report' && action !== 'join' && action !== 'restore' && action !== 'accept'
        && action !== 'remove' && action !== 'take-over') return;
    const item = CommunityGroupConverter.menu(group, userId).find(item => item.id === action);
    if (!item) return;
    const confirmation = action === 'restore' && group.canRestoreGroup ? 'restore-group'
      : action === 'restore' && group.membershipStatus === 'blocked' ? 'restore-blocked' : action;
    this.dialogs.open({ title: `groups.confirm.${confirmation}.title`,
      message: this.i18n.translateParams(`groups.confirm.${confirmation}`, { name: group.name }),
      cancelLabel: 'cancel', confirmLabel: String(item.label), confirmPalette: item.palette,
      failureMessage: 'groups.error',
      input: action === 'report' ? { label: 'groups.report.details', maxLength: 2000 } : null,
      onConfirm: details => {
        if (userId !== this.openUserId()) return;
        return action === 'report' ? this.service.report(userId, group.id, details) : this.commitAction(userId, action, group);
      } });
  }
  private async commitAction(userId: string, action: 'join' | 'restore' | 'accept' | 'remove' | 'take-over', group: CommunityGroupSummary): Promise<void> {
    if (this.busy()) return; this.busy.set(true); this.error.set('');
    try {
      if (action === 'join') {
        const joined = await this.service.join(userId, group.id);
        if (userId === this.openUserId()) this.changes.publish(userId, joined);
      } else {
        await this.membersService.applyMemberAction({ ownerType: 'community', ownerId: group.id }, userId, action);
        if (userId === this.openUserId()) void this.workspaces.refresh();
      }
    } catch (error) { this.showError(userId, error); throw error; } finally { this.busy.set(false); }
  }
  private showError(userId: string, error: unknown): void {
    if (userId === this.openUserId()) this.error.set(error instanceof Error ? error.message : 'groups.error');
  }
}
