import { POPUP_ADAPTERS, POPUP_ADAPTER } from '../../popup-adapter-loaders';
import { ActivityStore } from './activity.store';
import { EventChatsService } from '../../../../core/base/services/chat/event-chats.service';
import { ActivitiesPopupStore, eventChatHeaderStateFromChat, eventChatPopupRequestFromChat } from './activities-popup.store';
import { Injectable, Type, computed, effect, inject, signal } from '@angular/core';
import { CampaignsService } from '../../../../core/base/services/campaigns/campaigns.service';
import { GroupWorkspaceContextService } from '../../../../core/base/services/groups/group-workspace-context.service';
import type { Campaign, CampaignAction, CampaignFilters, SaveCampaign } from '../../../../core/contracts/campaigns/campaign.interface';
import type { ListQuery } from '@fssrepository/myscoutee-components';
import { WorkspaceUserProfileStore } from '../profile/workspace-user-profile.store';

interface CampaignSession { userId: string; scope: 'own' | 'all'; selectedId?: string | null; select?: (campaign: Campaign | null) => void; }
interface CampaignHistorySession { userId: string; targetUserId: string; label?: string | null; }
@Injectable({ providedIn: 'root' })
export class CampaignsStore {
  private readonly popupAdapters = inject(POPUP_ADAPTERS);
  private readonly activity = inject(ActivityStore);
  private readonly service = inject(CampaignsService);
  private readonly chats = inject(EventChatsService);
  private readonly activities = inject(ActivitiesPopupStore);
  private readonly profile = inject(WorkspaceUserProfileStore);
  private readonly workspace = inject(GroupWorkspaceContextService);
  readonly activityCampaign = signal<Campaign | null>(null);
  readonly feedbackCampaign = signal<Campaign | null>(null);
  readonly known = signal<Record<string, Campaign>>({});
  readonly selectedId = signal<string | null>(null);
  readonly selected = computed(() => this.known()[this.selectedId() ?? ''] ?? null);
  readonly counters = computed(() => {
    const id = this.profile.activeUserId();
    const overrides = this.activity.getUserCounterOverrides(id).menuCounters;
    const counters = this.profile.activeUserProfile()?.activities?.menuCounters;
    return {
      published: overrides?.['campaignsPublished'] ?? counters?.['campaignsPublished'] ?? 0,
      draft: overrides?.['campaignsDrafts'] ?? counters?.['campaignsDrafts'] ?? 0,
      trash: overrides?.['campaignsTrash'] ?? counters?.['campaignsTrash'] ?? 0
    };
  });
  readonly count = computed(() => Object.values(this.counters()).reduce((sum, count) => sum + count, 0));
  private contextUserId = '';
  readonly session = signal<CampaignSession | null>(null);
  readonly component = signal<Type<unknown> | null>(null);
  readonly editor = signal<{ userId: string; campaign: Campaign | null; readOnly: boolean; loading?: boolean } | null>(null);
  private editorRequest: AbortController | null = null;
  readonly historyTarget = signal<CampaignHistorySession | null>(null);
  readonly changed = signal<Campaign | null>(null);
  readonly busy = signal(false);
  readonly error = signal('');
  private generation = 0;
  constructor() {
    effect(() => {
      const current = this.profile.activeUserId();
      if (current !== this.contextUserId) {
        this.contextUserId = current; this.activityCampaign.set(null); this.feedbackCampaign.set(null); this.known.set({}); this.changed.set(null);
      }
      const userId = this.session()?.userId ?? this.editor()?.userId ?? this.historyTarget()?.userId;
      if (userId && (userId !== this.profile.activeUserId() || !this.workspace.isWork())) this.close();
    });
  }
  private async load(): Promise<void> {
    if (!this.component()) this.component.set((await this.popupAdapters.load(POPUP_ADAPTER.CAMPAIGNS_POPUP)).CampaignsPopupComponent);
  }
  async open(select?: CampaignSession['select'], selectedId?: string | null, scope: 'own' | 'all' = 'all'): Promise<void> {
    if (!this.workspace.isWork()) return;
    this.close(); this.selectedId.set(selectedId ?? null);
    const session = { userId: this.profile.activeUserId(), select, selectedId, scope };
    this.session.set(session);
    await this.load();
    if (select && selectedId && this.session() === session && session.userId === this.profile.activeUserId()) {
      await this.loadReference(selectedId);
    }
  }
  close(): void { this.closeEditor(); this.session.set(null); this.changed.set(null); this.selectedId.set(null); this.historyTarget.set(null); }
  closeEditor(): void { this.generation++; this.editorRequest?.abort(); this.editorRequest = null; this.editor.set(null); this.error.set(''); this.busy.set(false); }
  closeHistory(): void { this.generation++; this.historyTarget.set(null); this.error.set(''); this.busy.set(false); }
  async openHistory(target: { userId: string; label?: string | null }): Promise<void> {
    if (!this.workspace.isWork()) return;
    const userId = this.profile.activeUserId(); const generation = ++this.generation;
    await this.load();
    if (generation === this.generation && userId === this.profile.activeUserId())
      this.historyTarget.set({ userId, targetUserId: target.userId, label: target.label });
  }
  async historyPage(query: ListQuery, signal?: AbortSignal) {
    const target = this.historyTarget();
    if (!target) throw new DOMException('Campaign history closed', 'AbortError');
    const result = await this.service.history(target.userId, target.targetUserId, query, signal);
    signal?.throwIfAborted();
    if (target !== this.historyTarget()) throw new DOMException('Campaign history changed', 'AbortError');
    return result;
  }
  select(campaign: Campaign | null): void {
    if (campaign && campaign.status !== 'published') return;
    const select = this.session()?.select; this.close(); select?.(campaign);
  }
  toggleSelection(campaign: Campaign): void {
    if (!this.session()?.select || campaign.status !== 'published') return;
    this.known.update(known => ({ ...known, [campaign.id]: campaign }));
    this.selectedId.update(id => id === campaign.id ? null : campaign.id);
  }
  confirmSelection(): void {
    if (this.selectedId() && !this.selected()) return;
    this.select(this.selected());
  }
  async page(query: ListQuery<CampaignFilters>, signal?: AbortSignal) {
    const session = this.session();
    if (!session) throw new DOMException('Campaign list closed', 'AbortError');
    const counterToken = this.activity.captureUserCounterSyncToken(session.userId);
    const result = await this.service.page(session.userId, query, signal);
    signal?.throwIfAborted();
    if (session !== this.session()) throw new DOMException('Workspace changed', 'AbortError');
    const filters = query.filters ?? {};
    // Only a complete own-status query has the same scope as its menu bucket.
    if (filters.scope === 'own' && !filters.search?.trim() && !filters.category
      && (!filters.kind || filters.kind === 'both') && typeof result.total === 'number') {
      const key = { published: 'campaignsPublished', draft: 'campaignsDrafts', trash: 'campaignsTrash' }[filters.status ?? 'published'];
      this.activity.applyRealtimeCounterOverrides(counterToken, { menuCounters: { [key]: result.total } });
    }
    if (!result.items.length) return result;
    // A publish or edit may have completed while this page was in flight.
    const known = { ...this.known() };
    const items: Campaign[] = [];
    for (const row of result.items) {
      const current = known[row.id];
      if (current?.version > row.version) {
        if (current.status === (filters.status ?? 'published')) items.push(current);
      } else {
        known[row.id] = row;
        items.push(row);
      }
    }
    this.known.set(known);
    return { ...result, items };
  }
  async loadReference(id: string): Promise<void> {
    const userId = this.profile.activeUserId();
    if (this.known()[id]) return;
    try { const campaign = await this.service.detail(userId, id);
      if (userId === this.profile.activeUserId() && !this.known()[id]) this.known.update(known => ({ ...known, [id]: campaign }));
    } catch { /* A removed campaign must not prevent opening its event. */ }
  }
  async ask(campaign: Campaign): Promise<void> {
    const userId = this.profile.activeUserId();
    if (!this.workspace.isWork() || campaign.ownerUserId === userId || this.busy()) return;
    const generation = this.generation;
    this.busy.set(true); this.error.set('');
    try {
      const chat = await this.chats.ensureServiceChat({ serviceContext: 'campaign', campaignId: campaign.id,
        targetUserId: campaign.ownerUserId, title: campaign.title, lastMessage: '' });
      if (generation !== this.generation || userId !== this.profile.activeUserId()) return;
      if (!chat) throw new Error('Chat unavailable');
      this.close();
      this.activities.openEventChat(eventChatPopupRequestFromChat(chat), eventChatHeaderStateFromChat(chat));
    } catch { if (generation === this.generation && userId === this.profile.activeUserId()) this.error.set('campaign.ask.failed'); }
    finally { if (generation === this.generation) this.busy.set(false); }
  }
  async edit(campaign?: Campaign, readOnly = false): Promise<void> {
    if (!this.workspace.isWork() || this.busy()) return;
    const userId = this.profile.activeUserId(); const generation = ++this.generation;
    const controller = new AbortController(); this.editorRequest = controller;
    this.busy.set(true); this.error.set('');
    const editor = { userId, campaign: campaign ?? null, readOnly };
    this.editor.set({ ...editor, loading: Boolean(campaign) });
    try {
      const [, detail] = await Promise.all([
        this.load(),
        campaign ? this.service.detail(userId, campaign.id, controller.signal) : Promise.resolve(null)
      ]);
      if (!controller.signal.aborted && generation === this.generation && userId === this.profile.activeUserId())
        this.editor.set({ userId, campaign: detail, readOnly });
    } catch { if (!controller.signal.aborted && generation === this.generation) {
      this.editor.set({ ...editor, loading: false });
      this.error.set('campaign.load.failed');
    } }
    finally { if (generation === this.generation) { this.editorRequest = null; this.busy.set(false); } }
  }
  async save(value: SaveCampaign): Promise<void> {
    const editor = this.editor(); if (!editor || editor.readOnly || this.busy()) return;
    const generation = ++this.generation; this.busy.set(true); this.error.set('');
    try {
      const campaign = await this.service.save({ ...value, userId: editor.userId });
      if (generation === this.generation && editor.userId === this.profile.activeUserId()) { this.publish(campaign); this.editor.set(null); }
    } catch { if (generation === this.generation) this.error.set('campaign.save.failed'); }
    finally { if (generation === this.generation) this.busy.set(false); }
  }
  private publish(campaign: Campaign): void {
    if (campaign.ownerUserId === this.profile.activeUserId() && campaign.ownCounters) {
      const counts = campaign.ownCounters;
      this.activity.patchUserCounterOverrides(campaign.ownerUserId, {
        menuCounters: { campaignsPublished: counts.published, campaignsDrafts: counts.draft, campaignsTrash: counts.trash }
      });
    }
    this.known.update(known => ({ ...known, [campaign.id]: campaign }));
    this.changed.set(campaign);
  }
  async action(action: string, campaign: Campaign): Promise<void> {
    if (action === 'ratings' && campaign.ownerUserId === this.profile.activeUserId()) {
      this.close();
      const generation = this.generation, userId = this.profile.activeUserId();
      this.activityCampaign.set(campaign);
      await this.activities.ensureActivitiesPopupLoaded();
      if (generation === this.generation && userId === this.profile.activeUserId()) this.activities.openActivities('rates');
      return;
    }
    if (action === 'ask') return this.ask(campaign);
    if (action === 'view' || action === 'edit') return this.edit(campaign, action === 'view');
    if (this.busy() || !['publish', 'unpublish', 'trash', 'restore'].includes(action)) return;
    const userId = this.profile.activeUserId(); const generation = ++this.generation;
    this.busy.set(true); this.error.set('');
    try {
      const result = await this.service.action(userId, campaign.id, action as CampaignAction, campaign.version);
      if (generation === this.generation && userId === this.profile.activeUserId()) this.publish(result);
    } catch { if (generation === this.generation) this.error.set('campaign.save.failed'); }
    finally { if (generation === this.generation) this.busy.set(false); }
  }
}
