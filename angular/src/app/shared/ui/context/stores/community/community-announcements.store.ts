import { ActivityStore } from '../activity/activity.store';
import { ActivitiesPopupStore } from '../activity/activities-popup.store';
import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { CommunityAnnouncementsService } from '../../../../core/base/services/community/community-announcements.service';
import { GroupWorkspaceContextService } from '../../../../core/base/services/groups/group-workspace-context.service';
import { WorkspaceUserProfileStore } from '../profile/workspace-user-profile.store';
import { DialogStore, type AppMenuPalette, type ListQuery } from '@fssrepository/myscoutee-components';

import { COMMUNITY_BASE_GROUP_ID } from '../../../../core/contracts/groups/group-type';
import type { CommunityAnnouncement, AnnouncementAction, AnnouncementFilters, SaveAnnouncement, VoteChoice } from '../../../../core/contracts/community/community-announcement.interface';

export type AnnouncementEditor = { value: CommunityAnnouncement | null; readOnly: boolean; view?: 'details' | 'voting' };
@Injectable({ providedIn: 'root' })
export class CommunityAnnouncementsStore {
  private readonly activity = inject(ActivityStore);
  readonly menuCounters = computed(() => ({
    ...this.profile.activeUserProfile()?.activities?.menuCounters,
    ...this.activity.getUserCounterOverrides(this.profile.activeUserId())?.menuCounters
  }));
  private readonly activities = inject(ActivitiesPopupStore);
  private readonly service = inject(CommunityAnnouncementsService);
  private readonly profile = inject(WorkspaceUserProfileStore);
  private readonly workspace = inject(GroupWorkspaceContextService);
  private readonly dialogs = inject(DialogStore);
  readonly groupId = computed(() => {
    const group = this.workspace.active();
    return group?.groupType === 'community' && group.groupId !== COMMUNITY_BASE_GROUP_ID ? group.groupId : '';
  });
  readonly userId = computed(() => this.profile.activeUserId());
  readonly canManage = computed(() => !!this.groupId() && this.workspace.active()?.role === 'Admin');
  readonly editor = signal<AnnouncementEditor | null>(null);
  readonly changed = signal<CommunityAnnouncement | null>(null);
  readonly busy = signal(false);
  readonly error = signal('');
  private generation = 0;
  private previousIdentity = '';
  private get identity(): string { return `${this.userId()}:${this.groupId()}`; }
  constructor() { effect(() => this.syncIdentity()); }

  private syncIdentity(): void {
    const key = this.identity;
    if (key === this.previousIdentity) return;
    this.previousIdentity = key;
    this.closeEditor();
    this.changed.set(null);
  }

  async openReference(id: string): Promise<void> {
    this.syncIdentity();
    const groupId = this.groupId();
    if (!groupId) return;
    await this.mutate(async () => {
      const item = await this.service.detail(this.userId(), id);
      return () => {
        if (item.communityId === this.groupId()) this.edit(item, true);
      };
    });
  }
  closeEditor(): void { this.setEditor(null); }
  private setEditor(editor: AnnouncementEditor | null): void {
    this.generation++;
    this.editor.set(editor);
    this.busy.set(false);
    this.error.set('');
  }
  async page(query: ListQuery<AnnouncementFilters>, signal?: AbortSignal) {
    const key = this.identity; if (!this.groupId()) throw new DOMException('No community', 'AbortError');
    const result = await this.service.page(this.userId(), { ...query, filters: { ...query.filters!, communityId: this.groupId() } }, signal);
    if (key !== this.identity) throw new DOMException('Changed', 'AbortError'); return result;
  }
  edit(value: CommunityAnnouncement | null = null, readOnly = false): void { this.syncIdentity(); this.setEditor({ value, readOnly }); }
  viewVoting(value: CommunityAnnouncement): void { this.syncIdentity(); this.setEditor({ value, readOnly: true, view: 'voting' }); }
  async save(value: SaveAnnouncement): Promise<void> {
    await this.mutate(async () => { const result = await this.service.save({ ...value, userId: this.userId(), communityId: this.groupId() });
      return () => { this.applyCounters(result); this.changed.set(result); this.editor.set(null); }; });
  }
  async command(item: CommunityAnnouncement, action: AnnouncementAction, choice?: VoteChoice, palette?: AppMenuPalette): Promise<void> {
    const identity = this.identity; let generation = this.generation;
    const apply = async () => {
      if (identity !== this.identity || generation !== this.generation || this.busy()) throw new Error('announcement.changed');
      generation++;
      await this.mutate(async () => {
        const result = await this.service.action(item.id, { userId: this.userId(), version: item.version, action, choice });
        return () => { this.applyCounters(result); this.changed.set(result); this.editor.update(editor => editor?.value?.id === item.id ? { ...editor, value: result } : editor); };
      }, true);
    };
    this.dialogs.open({ title: `announcement.confirm.${action}`, message: item.title,
        warningMessage: action === 'vote' ? 'announcement.vote.final' : null,
        confirmLabel: action === 'vote' ? `announcement.choice.${choice}` : `announcement.action.${action}`,
        confirmPalette: palette, cancelLabel: 'cancel', failureMessage: 'announcement.failed', onConfirm: apply });
  }
  feedback(item: CommunityAnnouncement): void {
    if (!this.groupId() || this.canManage() || item.status !== 'published' || item.communityId !== this.groupId()) return;
    const request = {
      chatId: `c-moderation-group-${this.userId()}`,
      channelType: 'groupSupport' as const,
      parentZIndex: null,
      serviceChat: { serviceContext: 'groupSupport' as const, announcementId: item.id, targetUserId: '', title: '', lastMessage: '' }
    };
    this.activities.openEventChat(request, { ...request, title: this.workspace.active()?.name });
  }
  private applyCounters(result: CommunityAnnouncement): void {
    this.activity.patchUserCounterOverrides(this.userId(), { menuCounters: {
      ...result.menuCounters,
      ...(typeof result.votesCount === 'number' ? { votes: result.votesCount } : {})
    } });
  }
  private async mutate(work: () => Promise<() => void>, rethrow = false): Promise<void> {
    if (this.busy()) return; const gen = ++this.generation; this.busy.set(true); this.error.set('');
    try {
      const apply = await work();
      this.syncIdentity();
      if (gen === this.generation) apply();
    }
    catch (e) {
      this.syncIdentity();
      if (gen === this.generation) this.error.set(e instanceof Error && e.message === 'announcement.changed' ? e.message : 'announcement.failed');
      if (rethrow) throw e;
    }
    finally { if (gen === this.generation) this.busy.set(false); }
  }
}
