import type { PhotoFeedPost } from '../../../../contracts/content/photo-feed.interface';
import type { PhotoFeedRecord } from '../../entity/content/photo-feed.entity';
import { normalizeImageDetails } from '../../../../contracts/media/image-gallery.interface';

export class LocalPhotoFeedMapper {
  static distanceKm(record: PhotoFeedRecord, origin: PhotoFeedRecord['locationCoordinates']): number {
    const radians = Math.PI / 180;
    const point = record.locationCoordinates;
    const haversine = Math.sin((point.latitude - origin.latitude) * radians / 2) ** 2
      + Math.cos(origin.latitude * radians) * Math.cos(point.latitude * radians)
      * Math.sin((point.longitude - origin.longitude) * radians / 2) ** 2;
    return 6378.137 * 2 * Math.asin(Math.min(1, Math.sqrt(haversine)));
  }

  static toDto(record: PhotoFeedRecord, origin: PhotoFeedRecord['locationCoordinates'],
    distanceKm = this.distanceKm(record, origin)): PhotoFeedPost {
    return { id: record.id, creatorUserId: record.creatorUserId, creatorName: record.creatorName,
      creatorAvatarUrl: record.creatorAvatarUrl, createdAtIso: record.createdAtIso,
      imageUrls: [...record.imageUrls], imageDetails: normalizeImageDetails(record.imageDetails, record.imageUrls), distanceKm, moderationStatus: record.moderationStatus };
  }
}
