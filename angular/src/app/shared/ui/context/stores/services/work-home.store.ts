import { type RatingSnapshot, type ListQuery } from '@fssrepository/myscoutee-components';
import { Injectable, computed, inject } from '@angular/core';
import { CampaignsService } from '../../../../core/base/services/campaigns/campaigns.service';
import { GameService } from '../../../../core/base/services/accounts/game.service';
import { WorkspaceUserProfileStore } from '../profile/workspace-user-profile.store';
import type { Campaign, CampaignFilters } from '../../../../core/contracts/campaigns/campaign.interface';

@Injectable({ providedIn: 'root' })
export class WorkHomeStore {
  private readonly service = inject(CampaignsService);
  private readonly game = inject(GameService);
  private readonly profile = inject(WorkspaceUserProfileStore);
  readonly query = computed(() => {
    const userId = this.profile.activeUserId();
    const { campaignKind, campaignCategory } = this.profile.filterPreferencesByUserId()[userId] ?? {};
    return {
      filters: { scope: 'discover' as const, userId, kind: campaignKind ?? 'both',
        category: campaignCategory && campaignCategory !== 'all' ? campaignCategory : null },
      sort: 'distance'
    };
  });
  async page(query: ListQuery<CampaignFilters & { userId: string }>, signal?: AbortSignal) {
    const userId = query.filters?.userId ?? '';
    const page = await this.service.page(userId, query, signal);
    signal?.throwIfAborted();
    if (userId !== this.profile.activeUserId()) throw new DOMException('Workspace changed', 'AbortError');
    return { ...page, viewerId: userId };
  }
  rate(userId: string, campaign: Campaign, rating: number, snapshot?: RatingSnapshot): Campaign | null {
    if (!userId || userId !== this.profile.activeUserId() || campaign.ownerUserId === userId) return null;
    this.game.recordUserGameCardRating(userId, campaign.ownerUserId, rating, 'single', undefined, undefined, undefined, snapshot, campaign.id);
    return { ...campaign, viewerRating: rating, viewerRatingSnapshot: snapshot };
  }
}
