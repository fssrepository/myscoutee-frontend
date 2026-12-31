import { LocalFeedbackEvaluationsRepository } from '../../repositories/feedback/feedback-evaluations.repository';
import { SERVICE_RATING_CRITERIA } from '../../../../contracts/affinity/rating-snapshot';
import { Injectable, inject } from '@angular/core';
import { LocalRouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/local/source/services/platform/route-delay.service';
import { LocalServiceOfferingsRepository } from '../../repositories/community/service-offerings.repository';
import { LocalCommunityAccessService } from './community-access.service';
import { WorkspaceUsersRepository } from '../../repositories/accounts/workspace-users.repository';
import { personalBlockBetween } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/accounts/user.entity';
import type { WorkspaceUserRecord } from '../../entity/accounts/workspace-user.entity';
import { LocalCampaignMapper } from '../../mappers/campaigns/campaign.mapper';
import { UserProfileState } from '../../../../common/user-profile-state';
import { COMMUNITY_BASE_GROUP_ID } from '../../../../contracts/groups/group-type';
import {
  SERVICE_CATEGORIES,
  SERVICE_FREQUENCIES,
  type IServiceOfferingsService,
  type ServiceOffering,
  type ServiceOfferingItem, type ServiceSummary,
  type SaveServiceOffering,
  type ServiceAction,
  type ServiceOfferingFilters
} from '../../../../contracts/community/service-offering.interface';
import type { ListQuery } from '@fssrepository/myscoutee-components';
@Injectable({ providedIn: 'root' })
export class LocalServiceOfferingsService extends LocalRouteDelayService implements IServiceOfferingsService {
  private readonly feedback = inject(LocalFeedbackEvaluationsRepository);
  private readonly services = inject(LocalServiceOfferingsRepository);
  private readonly access = inject(LocalCommunityAccessService);
  private readonly users = inject(WorkspaceUsersRepository);
  private async actor(userId: string, signal?: AbortSignal) {
    await this.services.ready();
    signal?.throwIfAborted();
    return this.access.actor(userId);
  }
  private visible(actor: string, id: string) {
    const s = this.services.find(id);
    if (
      !s ||
      s.baseGroupId !== COMMUNITY_BASE_GROUP_ID ||
      (s.ownerAccountId !== actor &&
        (s.status !== 'published' || this.access.isHiddenPeer(actor, s.ownerAccountId)))
    )
      throw new Error('Service unavailable');
    return s;
  }
  private dto(
    actor: string,
    service: ServiceOffering,
    summaries: Map<string, ServiceSummary>,
    viewer = this.users.queryUserById(this.access.profileId(actor)),
    owner = this.users.queryUserById(this.access.profileId(service.ownerAccountId)),
    distanceKm?: number | null
  ): ServiceOfferingItem {
    if (
      !viewer ||
      !owner ||
      (actor !== service.ownerAccountId && !UserProfileState.isActivityRateVisibleProfile(owner))
    ) {
      throw new Error('Service unavailable');
    }
    return {
      service: structuredClone(service),
      ownerUserId: owner.id,
      ownerName: owner.name,
      ownerAvatarUrl: owner.images?.[0] ?? null,
      distanceKm: distanceKm === undefined ? LocalCampaignMapper.distance(owner, viewer) : distanceKm,
      feedback: summaries.get(service.id),
      canManage: service.ownerAccountId === actor
    };
  }

  private summaries(viewer: string, ids: string[]) {
    const result = new Map<string, ServiceSummary>();
    if (!ids.length) return result;
    for (const row of this.feedback.submittedForServices(viewer, new Set(ids))) {
      const id = row.serviceId!;
      let stats = result.get(id);
      if (!stats) {
        stats = { count: 0, average: 0, criteria: {}, latestAtIso: '' };
        result.set(id, stats);
      }
      stats.count++;
      stats.average += row.average!;
      if (row.submittedAtIso! > stats.latestAtIso) stats.latestAtIso = row.submittedAtIso!;
      for (const c of SERVICE_RATING_CRITERIA.criteria) stats.criteria[c.id] = (stats.criteria[c.id] ?? 0) + row.criteria[c.id];
    }
    for (const stats of result.values()) {
      stats.average /= stats.count;
      for (const c of SERVICE_RATING_CRITERIA.criteria) stats.criteria[c.id] /= stats.count;
    }
    return result;
  }

  reviews(userId: string, id: string, query: ListQuery, signal?: AbortSignal) {
    return this.withRouteDelay('/service-offerings', async () => {
      const actor = await this.actor(userId, signal);
      const service = this.visible(actor, id);
      const owner = this.users.queryUserById(this.access.profileId(service.ownerAccountId));
      if (!owner || (actor !== service.ownerAccountId && !UserProfileState.isActivityRateVisibleProfile(owner))) throw new Error('Service unavailable');
      const {page, start, end} = this.window(query);
      const rows = this.feedback.submittedForServices(this.access.profileId(actor), new Set([id]))
        .sort((a,b) => b.submittedAtIso!.localeCompare(a.submittedAtIso!) || a.id.localeCompare(b.id));
      const items = rows.slice(start, end).map(row => ({
        providerName: this.users.queryUserById(this.access.profileId(row.providerAccountId))?.name ?? '',
        average: row.average!, criteria: {...row.criteria}, submittedAtIso: row.submittedAtIso!
      }));
      return {items, nextCursor: end < rows.length ? String(page + 1) : null};
    }, signal);
  }

  private window(query: ListQuery) {
    const page = Number(query.cursor ?? 0), size = Math.max(1, Math.min(50, query.pageSize));
    if (!Number.isSafeInteger(page) || page < 0 || page > 1000000) throw new Error('Invalid cursor');
    return { page, start: page * size, end: (page + 1) * size };
  }

  detail(userId: string, id: string, signal?: AbortSignal) {
    return this.withRouteDelay(
      '/service-offerings',
      async () => {
        const actor = await this.actor(userId, signal);
        return this.dto(
          actor,
          this.visible(actor, id),
          this.summaries(this.access.profileId(actor), [id])
        );
      },
      signal
    );
  }

  page(userId: string, query: ListQuery<ServiceOfferingFilters>, signal?: AbortSignal) {
    return this.withRouteDelay(
      '/service-offerings',
      async () => {
        const actor = await this.actor(userId, signal);
        const f = query.filters ?? {};
        const scope = f.scope ?? 'own',
          own = scope === 'own',
          status = f.status ?? 'published';
        if (
          !['own', 'discover', 'all'].includes(scope) ||
          !['draft', 'published', 'trash'].includes(status) ||
          (f.maxDistanceKm != null &&
            (!Number.isFinite(f.maxDistanceKm) || f.maxDistanceKm < 1 || f.maxDistanceKm > 20000))
        ) {
          throw new Error('Invalid filters');
        }
        if (f.serviceIds && (!Array.isArray(f.serviceIds) || f.serviceIds.length > 100))
          throw new Error('Invalid service selection');
        const {page, start, end} = this.window(query);
        if (query.sort && !['distance','relevant','recent'].includes(query.sort)) throw new Error('Invalid filters');
        const needle = f.search?.trim().toLowerCase() ?? '';
        const viewer = this.users.queryUserById(this.access.profileId(actor))!;
        const rows: { service: ServiceOffering; owner: WorkspaceUserRecord; distanceKm: number | null }[] =
          [];
        for (const service of this.services.records(f.serviceIds)) {
          if (
            service.baseGroupId !== COMMUNITY_BASE_GROUP_ID ||
            service.status !== (own ? status : 'published') ||
            (own && service.ownerAccountId !== actor) ||
            (scope === 'discover' && service.ownerAccountId === actor) ||
            (f.category && service.category !== f.category) ||
            (needle && !`${service.title}\n${service.description}`.toLowerCase().includes(needle))
          )
            continue;
          const owner = this.users.queryUserById(this.access.profileId(service.ownerAccountId));
          if (
            !owner ||
            (service.ownerAccountId !== actor &&
              (!UserProfileState.isActivityRateVisibleProfile(owner) || personalBlockBetween(viewer, owner)))
          )
            continue;
          const distanceKm = LocalCampaignMapper.distance(owner, viewer);
          if (f.maxDistanceKm != null && (distanceKm == null || distanceKm > f.maxDistanceKm)) continue;
          if (
            scope === 'discover' &&
            ((service.maxDistanceKm != null && (distanceKm == null || distanceKm > service.maxDistanceKm)) ||
              (service.languages.length &&
                !service.languages.some(language => viewer.languages.includes(language))))
          )
            continue;
          rows.push({ service, owner, distanceKm });
        }
        const order = own ? 'updated' : query.sort;
        const feedbackOrder = order === 'relevant' || order === 'recent';
        const stats = feedbackOrder ? this.summaries(viewer.id, rows.map(r => r.service.id)) : null;
        rows.sort((a,b) => {
          const left = stats?.get(a.service.id), right = stats?.get(b.service.id);
          const delta = order === 'updated' ? b.service.updatedAtIso.localeCompare(a.service.updatedAtIso)
            : order === 'relevant' ? (right?.average ?? 0) - (left?.average ?? 0)
            : order === 'recent' ? (right?.latestAtIso ?? '').localeCompare(left?.latestAtIso ?? '')
            : (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity);
          return delta || a.service.id.localeCompare(b.service.id);
        });
        const window = rows.slice(start,end);
        const summaries = stats ?? this.summaries(viewer.id, window.map(r => r.service.id));
        const items = window.map(row => this.dto(actor, row.service, summaries, viewer, row.owner, row.distanceKm));
        return { items, total: rows.length, nextCursor: end < rows.length ? `${page + 1}` : null };
      },
      signal
    );
  }

  async save(r: SaveServiceOffering) {
    return this.withRouteDelay('/service-offerings', async () => {
      const actor = await this.actor(r.userId);
      if (
        !r.title?.trim() ||
        r.title.trim().length > 120 ||
        r.description == null ||
        r.description.length > 120 ||
        !SERVICE_CATEGORIES.includes(r.category) ||
        r.imageUrls.length > 4 ||
        r.languages.length > 20 ||
        !r.staffAccountIds.length ||
        r.staffAccountIds.length > 100 ||
        (r.maxDistanceKm != null &&
          (!Number.isFinite(r.maxDistanceKm) || r.maxDistanceKm < 1 || r.maxDistanceKm > 20000)) ||
        !SERVICE_FREQUENCIES.includes(r.frequency as (typeof SERVICE_FREQUENCIES)[number]) ||
        !Number.isInteger(r.durationMinutes) ||
        r.durationMinutes < 5 ||
        r.durationMinutes > 1440 ||
        r.slotTemplates.length > 366
      )
        throw new Error('Invalid service');
      const members = new Set(this.access.roster(COMMUNITY_BASE_GROUP_ID).map(m => m.userId));
      if (r.staffAccountIds.some(id => !members.has(id))) throw new Error('Invalid staff');
      if (
        r.slotsEnabled &&
        (!(Date.parse(r.endAtIso ?? '') > Date.parse(r.startAtIso ?? '')) ||
          !r.slotTemplates.length ||
          r.slotTemplates.some(
            s => !s.id || !Number.isFinite(Date.parse(s.startAt ?? '')) || !!s.subEventDefinitions?.length
          ))
      )
        throw new Error('Invalid slots');
      if (
        r.slotsEnabled &&
        (new Set(r.slotTemplates.map(s => s.id)).size !== r.slotTemplates.length ||
          r.slotTemplates.some(
            s =>
              s.overrideDate &&
              (!/^\d{4}-\d{2}-\d{2}$/.test(s.overrideDate) ||
                !Number.isFinite(Date.parse(s.overrideDate)) ||
                new Date(s.overrideDate).toISOString().slice(0, 10) !== s.overrideDate)
          ))
      )
        throw new Error('Invalid slots');
      const old = r.id ? this.visible(actor, r.id) : null;
      if (old && (old.ownerAccountId !== actor || old.status === 'trash')) throw new Error('Forbidden');
      if (old && old.version !== r.version) throw new Error('service.changed');
      const now = new Date().toISOString();
      const s = this.services.save(
        {
          id: old?.id ?? crypto.randomUUID(),
          baseGroupId: COMMUNITY_BASE_GROUP_ID,
          ownerAccountId: actor,
          title: r.title.trim(),
          description: r.description.trim(),
          sourceLink: r.sourceLink?.trim() ?? '',
          category: r.category,
          imageUrls: [...r.imageUrls],
          maxDistanceKm: r.maxDistanceKm,
          languages: [...new Set(r.languages)],
          staffAccountIds: [...new Set(r.staffAccountIds)],
          slotsEnabled: r.slotsEnabled,
          startAtIso: r.slotsEnabled ? new Date(r.startAtIso!).toISOString() : null,
          endAtIso: r.slotsEnabled ? new Date(r.endAtIso!).toISOString() : null,
          frequency: r.frequency,
          durationMinutes: r.durationMinutes,
          slotTemplates: structuredClone(r.slotTemplates),
          pricing: structuredClone(r.pricing),
          status: old?.status ?? 'draft',
          createdAtIso: old?.createdAtIso ?? now,
          updatedAtIso: now,
          version: (old?.version ?? -1) + 1
        },
        old?.version
      );
      await this.services.flush();
      return this.dto(actor, s, new Map());
    });
  }
  async action(userId: string, id: string, action: ServiceAction, version: number) {
    return this.withRouteDelay('/service-offerings', async () => {
      const actor = await this.actor(userId),
        s = this.visible(actor, id);
      if (s.ownerAccountId !== actor) throw new Error('Forbidden');
      const transitions = {
        publish: ['draft', 'published'],
        unpublish: ['published', 'draft'],
        trash: [s.status, 'trash'],
        restore: ['trash', 'draft']
      } as const;
      const next = transitions[action];
      if (!next || s.status !== next[0] || (action === 'trash' && s.status === 'trash'))
        throw new Error('Invalid transition');
      const saved = this.services.save(
        { ...s, status: next[1], updatedAtIso: new Date().toISOString(), version: s.version + 1 },
        s.version
      );
      await this.services.flush();
      return this.dto(actor, saved, new Map());
    });
  }
}
