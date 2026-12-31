import { UserProfileState } from '../../../../common/user-profile-state';
import { Injectable, inject } from '@angular/core';
import { CAMPAIGN_CATEGORIES, CAMPAIGN_KINDS, type Campaign, type CampaignAction, type CampaignFilters, type CampaignHistoryItem, type ICampaignsService, type SaveCampaign } from '../../../../contracts/campaigns/campaign.interface';
import type { ListQuery, PageResult } from '@fssrepository/myscoutee-components';
import type { WorkspaceUserRecord } from '../../entity/accounts/workspace-user.entity';
import type { CampaignRecord } from '../../entity/campaigns/campaign.entity';
import type { UserRateRecord } from '../../entity/affinity/rate.entity';
import { LocalCampaignsRepository } from '../../repositories/campaigns/campaigns.repository';
import { LocalCommunityGroupsRepository } from '../../repositories/groups/community-groups.repository';
import { LocalActivityMembersRepository } from '../../repositories/events/activity-members.repository';
import { WorkspaceUsersRepository } from '../../repositories/accounts/workspace-users.repository';
import { LocalCampaignMapper } from '../../mappers/campaigns/campaign.mapper';
import { LocalRouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/local/source/services/platform/route-delay.service';

@Injectable({ providedIn: 'root' })
export class LocalCampaignsService extends LocalRouteDelayService implements ICampaignsService {
  private readonly campaigns = inject(LocalCampaignsRepository);
  private readonly groups = inject(LocalCommunityGroupsRepository);
  private readonly members = inject(LocalActivityMembersRepository);
  private readonly users = inject(WorkspaceUsersRepository);
  private async actor(userId: string, signal?: AbortSignal): Promise<WorkspaceUserRecord> {
     await this.campaigns.ready(); signal?.throwIfAborted();
    const actor = this.users.queryUserById(userId);
    const group = actor?.workspaceGroupId ? this.groups.find(actor.workspaceGroupId) : null;
    const member = group && actor?.accountUserId ? this.members.communityMembership(group.id, actor.accountUserId) : null;
    if (!actor || !group || group.groupType !== 'work' || group.lifecycleStatus === 'deleted'
      || !group.policy.workspace || member?.status !== 'accepted') throw new Error('Forbidden');
    return actor;
  }
  private visible(actor: WorkspaceUserRecord, id: string): CampaignRecord {
    const record = this.campaigns.find(id);
    if (!record || record.workspaceGroupId !== actor.workspaceGroupId
      || (record.ownerUserId !== actor.id && record.status !== 'published')) throw new Error('Campaign not found');
    return record;
  }
  private visibleOwner(actor: WorkspaceUserRecord, record: CampaignRecord): WorkspaceUserRecord | null {
    if (record.ownerUserId === actor.id) return actor;
    const owner = this.users.queryUserById(record.ownerUserId);
    return owner && owner.workspaceGroupId === actor.workspaceGroupId && UserProfileState.isActivityRateVisibleProfile(owner)
      ? owner : null;
  }

  private dto(actor: WorkspaceUserRecord, record: CampaignRecord, rating?: UserRateRecord): Campaign {
    const owner = this.visibleOwner(actor, record);
    if (!owner) throw new Error('Campaign not found');
    return LocalCampaignMapper.toDto(record, owner, actor, rating);
  }

  private pageRows<T, U>(rows: T[], query: Pick<ListQuery, 'cursor' | 'pageSize'>, project: (row: T) => U): PageResult<U> {
    const offset = Number(query.cursor ?? 0);
    if (!Number.isSafeInteger(offset) || offset < 0) throw new Error('Invalid cursor');
    const limit = Math.min(50, Math.max(1, query.pageSize));
    const items = rows.slice(offset, offset + limit).map(project);
    return { items, total: rows.length, nextCursor: offset + items.length < rows.length ? String(offset + items.length) : null };
  }

  async page(userId: string, query: ListQuery<CampaignFilters>, signal?: AbortSignal): Promise<PageResult<Campaign>> {
    const result = await this.withRouteDelay('/campaigns', async () => {
      const actor = await this.actor(userId, signal);
      const f = query.filters ?? {};
      const own = (f.scope ?? 'own') === 'own';
      const status = own ? f.status ?? 'published' : 'published';
      const needle = f.search?.trim().toLowerCase();
      const distance = query.sort === 'distance';
      const rows: { record: CampaignRecord; owner: WorkspaceUserRecord; distanceKm?: number | null }[] = [];
      for (const record of this.campaigns.records(actor.workspaceGroupId!)) {
        if (record.status !== status || (own && record.ownerUserId !== actor.id)
          || (f.scope === 'discover' && record.ownerUserId === actor.id)
          || (f.kind && f.kind !== 'both' && record.kind !== f.kind && record.kind !== 'both')
          || (f.category && record.category !== f.category)
          || (needle && !`${record.title}\n${record.description}`.toLowerCase().includes(needle))) continue;
        const owner = this.visibleOwner(actor, record);
        if (owner) rows.push({ record, owner, distanceKm: distance ? LocalCampaignMapper.distance(owner, actor) : undefined });
      }
      rows.sort((a, b) => (distance ? (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity)
        : b.record.updatedAtIso.localeCompare(a.record.updatedAtIso)) || a.record.id.localeCompare(b.record.id));
      const ratings = this.campaigns.ratingEvidenceByCampaign(actor.id);
      return this.pageRows(rows, query, ({ record, owner, distanceKm }) =>
        LocalCampaignMapper.toDto(record, owner, actor, ratings.get(record.id), distanceKm));
    }, signal);
    signal?.throwIfAborted();
    return result;
  }

  async detail(userId: string, id: string, signal?: AbortSignal): Promise<Campaign> {
    signal?.throwIfAborted();
    const [, response] = await Promise.all([
      this.waitForRouteDelay('/campaigns', signal),
      this.readDetail(userId, id, signal)
    ]);
    signal?.throwIfAborted();
    return response;
  }
  async validateEventCampaign(userId: string, id: string): Promise<void> {
    const actor = await this.actor(userId);
    const campaign = this.visible(actor, id);
    if (campaign.ownerUserId !== actor.id || campaign.status !== 'published') throw new Error('Forbidden');
  }

  async readDetail(userId: string, id: string, signal?: AbortSignal): Promise<Campaign> {
    const actor = await this.actor(userId, signal);
    return this.dto(actor, this.visible(actor, id), this.campaigns.ratingEvidenceByCampaign(actor.id).get(id));
  }
  async history(userId: string, targetUserId: string, query: ListQuery, signal?: AbortSignal): Promise<PageResult<CampaignHistoryItem>> {
    const result = await this.withRouteDelay('/campaigns', async () => {
      const actor = await this.actor(userId, signal);
      const target = this.users.queryUserById(targetUserId);
      if (!target || target.workspaceGroupId !== actor.workspaceGroupId || !UserProfileState.isActivityRateVisibleProfile(target)) {
        throw new Error('Profile not found');
      }
      const candidates = this.campaigns.records(actor.workspaceGroupId!)
        .filter(c => c.ownerUserId === actor.id || (c.ownerUserId === target.id && c.status === 'published'));
      const dates = this.campaigns.interactionDates(actor.id, target.id, candidates);
      const ratings = this.campaigns.ratingEvidenceByCampaign(actor.id);
      const rows = candidates.filter(c => dates.has(c.id))
        .sort((a, b) => dates.get(b.id)!.localeCompare(dates.get(a.id)!) || a.id.localeCompare(b.id));
      return this.pageRows(rows, query, c => ({
        campaign: LocalCampaignMapper.toDto(c, c.ownerUserId === actor.id ? actor : target, actor, ratings.get(c.id)),
        lastInteractionAtIso: dates.get(c.id)!
      }));
    }, signal);
    signal?.throwIfAborted();
    return result;
  }

  async save(request: SaveCampaign): Promise<Campaign> {
    const [, response] = await Promise.all([
      this.waitForRouteDelay('/campaigns'),
      (async (): Promise<Campaign> => {
        const actor = await this.actor(request.userId);
            if (!request.title.trim() || request.title.trim().length > 120 || request.description.length > 4000
              || !CAMPAIGN_KINDS.includes(request.kind) || !CAMPAIGN_CATEGORIES.includes(request.category)
              || request.imageUrls.length > 4 || request.attachments.length > 10
              || request.attachments.some(f=>!f.name||f.name.length>250||!f.mimeType||f.sizeBytes<=0||f.sizeBytes>10485760
                || !f.url?.startsWith(`data:${f.mimeType};base64,`)&&!f.url?.startsWith('/assets/'))) throw new Error('Invalid campaign');
            const existing = request.id ? this.visible(actor, request.id) : null;
            if (existing && (existing.ownerUserId !== actor.id || existing.status === 'trash')) throw new Error('Forbidden');
            if (existing && existing.version !== request.version) throw new Error('Campaign changed');
            const now = new Date().toISOString();
            const record: CampaignRecord = { id: existing?.id ?? crypto.randomUUID(), workspaceGroupId: actor.workspaceGroupId!, ownerUserId: actor.id,
              title: request.title.trim(), description: request.description.trim(), kind: request.kind, category: request.category,
              imageUrls: [...request.imageUrls], attachments:structuredClone(request.attachments),
              status: existing?.status ?? 'draft', createdAtIso: existing?.createdAtIso ?? now, updatedAtIso: now, version: (existing?.version ?? -1) + 1 };
            const saved = this.campaigns.save(record, existing?.version);
            return { ...this.dto(actor, saved), ownCounters: this.campaigns.counts(actor.workspaceGroupId, actor.id) };
      })()
    ]);
    return response;
  }
  async action(userId: string, id: string, action: CampaignAction, version: number): Promise<Campaign> {
    const [, response] = await Promise.all([
      this.waitForRouteDelay('/campaigns'),
      (async (): Promise<Campaign> => {
        const actor = await this.actor(userId); const record = this.visible(actor, id);
            if (record.ownerUserId !== actor.id) throw new Error('Forbidden');
            const transitions = { publish: ['draft', 'published'], unpublish: ['published', 'draft'], trash: [record.status, 'trash'], restore: ['trash', 'draft'] } as const;
            const next = transitions[action];
            if (!next || record.status !== next[0] || (action === 'trash' && record.status === 'trash')) throw new Error('Invalid campaign action');
            const saved = this.campaigns.save({ ...record, status: next[1], updatedAtIso: new Date().toISOString(), version: record.version + 1 }, record.version);
            return { ...this.dto(actor, saved), ownCounters: this.campaigns.counts(actor.workspaceGroupId, actor.id) };
      })()
    ]);
    return response;
  }
}
