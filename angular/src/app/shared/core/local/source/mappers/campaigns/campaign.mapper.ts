import type { Campaign } from '../../../../contracts/campaigns/campaign.interface';
import type { CampaignRecord } from '../../entity/campaigns/campaign.entity';
import type { WorkspaceUserRecord } from '../../entity/accounts/workspace-user.entity';
import type { UserRateRecord } from '../../entity/affinity/rate.entity';

export class LocalCampaignMapper {
  static toDto(record: CampaignRecord, owner: WorkspaceUserRecord, viewer: WorkspaceUserRecord, rating?: UserRateRecord,
    distanceKm = this.distance(owner, viewer)): Campaign {
    const copy = structuredClone(record);
    copy.attachments ??= [];
    return { ...copy, ownerName: owner.name, ownerAvatarUrl: owner.images?.[0] ?? null,
      ownerCity: owner.city, distanceKm, viewerRating: rating?.scoreGiven ?? rating?.rate ?? 0,
      viewerRatingSnapshot: rating?.ratingSnapshots?.[viewer.id] ?? rating?.ratingSnapshot };
  }
  static distance(owner: WorkspaceUserRecord, viewer: WorkspaceUserRecord): number | null {
    const a = owner.locationCoordinates; const b = viewer.locationCoordinates;
    let distanceKm: number | null = null;
    if (a && b) {
      const radians = Math.PI / 180;
      const h = Math.sin((b.latitude - a.latitude) * radians / 2) ** 2
        + Math.cos(a.latitude * radians) * Math.cos(b.latitude * radians)
        * Math.sin((b.longitude - a.longitude) * radians / 2) ** 2;
      distanceKm = Math.round(12742 * Math.asin(Math.sqrt(Math.min(1, h))) * 10) / 10;
    }
    return distanceKm;
  }
}
