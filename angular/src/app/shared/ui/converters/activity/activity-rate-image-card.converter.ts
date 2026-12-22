import {
  UiDateUtils,
  type CardContextBadgeConfig,
  type ImageCardData,
  type ImageCardPerson,
  type PairCardSlot,
  type UiListConverter
} from '@fssrepository/myscoutee-components';
import { AppUtils } from '@fssrepository/myscoutee-base/app/shared/core/base/app-utils';
import type { ActivityRateDTO } from '../../../core/contracts/common/activity.interface';
import type { UserDto } from '../../../core/contracts/accounts/workspace-user.interface';
import {
  activityRateSortKey,
  type ActivityRateOrder
} from '../../../core/base/activity-rate-order';

export interface ActivityRateImageCardConverterOptions {
  ratedUsers?: readonly UserDto[];
  order?: ActivityRateOrder;
}

export class ActivityRateImageCardConverter {
  static convert(
    dto: ActivityRateDTO,
    options: ActivityRateImageCardConverterOptions
  ): ImageCardData {
    const direction = dto.direction;
    const pairCard = dto.mode === 'pair' && direction !== 'received';
    const primaryUser = this.resolvePrimaryUser(dto, options);
    const ownScore = this.rateOwnScore(dto);
    const distanceMetersExact = this.exactDistanceMeters(dto);
    const sortScore = direction === 'mutual' ? ownScore + Math.max(dto.scoreReceived, 0) : ownScore;

    return {
      id: dto.id,
      // A campaign average has no single subject or saved criterion breakdown.
      ratingDomain: dto.ratingDomain === 'campaign' && !dto.campaignId ? undefined : dto.ratingDomain,
      smartListKey: `rates:${dto.id}`,
      status: direction,
      dateIso: dto.happenedAt ?? '',
      distanceMetersExact,
      sortScore,
      localSortKey: activityRateSortKey(dto, options.order ?? {
        sort: 'happenedAt',
        secondaryFilter: 'recent'
      }),
      title: primaryUser?.name ?? dto.userId,
      subtitle: '',
      detail: '',
      mode: dto.mode,
      direction: dto.direction,
      displayedDirection: direction,
      eventName: dto.eventName,
      happenedOnLabel: this.formatMonthDayLabel(dto.happenedAt),
      primaryUser: primaryUser ? this.toImageCardPerson(primaryUser) : null,
      pairUsers: pairCard ? this.buildPairUsers(dto, options) : [],
      availableUsers: this.buildAvailableUsers(options),
      singleImageUrls: this.buildSingleImageUrls(dto, primaryUser),
      pairSlots: pairCard ? this.buildPairSlots(dto, options) : [],
      contextBadge: this.buildContextBadge(dto, options),
      stackClasses: [
        pairCard ? 'activities-rate-profile-stack-pair' : 'activities-rate-profile-stack-single',
        `activities-rate-profile-stack-${direction}`
      ],
      userId: dto.userId,
      secondaryUserId: dto.secondaryUserId ?? null,
      socialContext: dto.socialContext ?? null,
      bridgeUserId: dto.bridgeUserId ?? null,
      bridgeCount: Number.isFinite(dto.bridgeCount) ? Math.max(0, Math.trunc(Number(dto.bridgeCount))) : null,
      scoreGiven: Number.isFinite(dto.scoreGiven) ? dto.scoreGiven : null,
      scoreReceived: Number.isFinite(dto.scoreReceived) ? dto.scoreReceived : null
    };
  }

  static convertList(
    dtos: readonly ActivityRateDTO[],
    options: ActivityRateImageCardConverterOptions
  ): ImageCardData[] {
    return dtos.map(dto => this.convert(dto, options));
  }

  private static resolvePrimaryUser(
    dto: ActivityRateDTO,
    options: ActivityRateImageCardConverterOptions
  ): UserDto | null {
    return this.resolveRatedUserById(dto.userId, options);
  }

  private static resolveRatedUserById(
    userId: string | undefined,
    options: ActivityRateImageCardConverterOptions
  ): UserDto | null {
    const normalizedUserId = `${userId ?? ''}`.trim();
    if (!normalizedUserId) {
      return null;
    }
    return (options.ratedUsers ?? [])
      .find(user => user.id.trim() === normalizedUserId) ?? null;
  }

  private static buildAvailableUsers(
    options: ActivityRateImageCardConverterOptions
  ): ImageCardPerson[] {
    const usersById = new Map<string, UserDto>();
    for (const user of options.ratedUsers ?? []) {
      const normalizedUserId = user.id.trim();
      if (!normalizedUserId || usersById.has(normalizedUserId)) {
        continue;
      }
      usersById.set(normalizedUserId, user);
    }
    return [...usersById.values()].map(user => this.toImageCardPerson(user));
  }

  private static toImageCardPerson(user: UserDto): ImageCardPerson {
    return {
      id: user.id,
      name: user.name,
      age: user.age,
      city: user.city,
      gender: user.gender,
      profile: user
    };
  }

  private static buildPairUsers(
    dto: ActivityRateDTO,
    options: ActivityRateImageCardConverterOptions
  ): ImageCardPerson[] {
    return [dto.userId, dto.secondaryUserId]
      .filter((userId): userId is string => typeof userId === 'string' && userId.trim().length > 0)
      .map(userId => this.resolveRatedUserById(userId, options))
      .filter((user): user is UserDto => Boolean(user))
      .map(user => this.toImageCardPerson(user));
  }

  private static buildSingleImageUrls(
    dto: ActivityRateDTO,
    user: UserDto | null
  ): string[] {
    const seedUserId = user?.id ?? dto.userId ?? dto.id;
    const seededCount = 1 + (AppUtils.hashText(`rate-photo-count:${seedUserId || dto.id}`) % 4);
    const desiredCount = dto.direction === 'met' ? Math.min(2, seededCount) : seededCount;
    return this.buildDisplayImageUrls(user?.images, Math.max(1, Math.min(4, desiredCount)));
  }

  private static buildPairSlots(
    dto: ActivityRateDTO,
    options: ActivityRateImageCardConverterOptions
  ): PairCardSlot[] {
    return ([0, 1] as const).map(index => {
      const slot = index === 0 ? 'woman' : 'man';
      const label = this.resolvePairSlotLabel(dto, index);
      const user = this.resolveRatedUserById(index === 0 ? dto.userId : dto.secondaryUserId, options);
      return {
        key: slot,
        label,
        tone: user?.gender ?? slot,
        slides: user
          ? this.buildPairSlotSlides(dto, slot, user)
          : [{
              imageUrl: '',
              primaryLine: `${label} - waiting`,
              secondaryLine: 'No pair card yet',
              placeholderLabel: ''
            }],
        profileView: user
          ? {
            userId: user.id,
            label: user.name
          }
          : null
      };
    });
  }

  private static buildContextBadge(
    dto: ActivityRateDTO,
    options: ActivityRateImageCardConverterOptions
  ): CardContextBadgeConfig | null {
    const social = dto.mode === 'individual' ? dto.socialContext === 'friends-in-common'
      : dto.direction === 'received' && dto.socialContext === 'separated-friends';
    if (!social) {
      return null;
    }
    const bridgeUser = this.resolveRatedUserById(dto.bridgeUserId, options);
    if (!bridgeUser) {
      return null;
    }
    const bridgeCount = Math.max(0, Math.trunc(Number(dto.bridgeCount) || 0));
    return {
      label: AppUtils.initialsFromText(bridgeUser.name),
      imageUrl: this.firstProfileImageUrl(bridgeUser),
      counterLabel: bridgeCount > 1 ? `+${bridgeCount - 1}` : null,
      title: this.contextBadgeTitle(bridgeUser.name, bridgeCount),
      ariaLabel: `View ${bridgeUser.name} profile`,
      profileView: {
        userId: bridgeUser.id,
        label: bridgeUser.name
      }
    };
  }

  private static contextBadgeTitle(bridgeName: string, bridgeCount: number): string {
    const extraCount = Math.max(0, Math.trunc(Number(bridgeCount) || 0) - 1);
    return extraCount > 0
      ? `Shown via ${bridgeName} and ${extraCount} more`
      : `Shown via ${bridgeName}`;
  }

  private static firstProfileImageUrl(user: UserDto): string | null {
    return user.images
      ?.map(image => `${image ?? ''}`.trim())
      .find(image => image.length > 0) ?? null;
  }

  private static buildPairSlotSlides(
    dto: ActivityRateDTO,
    slot: 'woman' | 'man',
    user: UserDto
  ): PairCardSlot['slides'] {
    const seededCount = 2 + (AppUtils.hashText(`pair-rate-photo-count:${dto.id}:${slot}:${user.id}`) % 2);
    return this.buildDisplayImageUrls(user.images, seededCount).map(imageUrl => ({
      imageUrl,
      primaryLine: `${user.name}, ${user.age}`,
      secondaryLine: `${user.city} - ${this.distanceKmFromMeters(this.exactDistanceMeters(dto))} km`,
      placeholderLabel: AppUtils.initialsFromText(user.name)
    }));
  }

  private static buildDisplayImageUrls(images: readonly string[] | undefined, count: number): string[] {
    const normalizedCount = Math.max(1, Math.min(4, Math.trunc(count)));
    const source = (images ?? [])
      .map(image => `${image ?? ''}`.trim())
      .filter(image => image.length > 0);
    if (source.length === 0) {
      return Array.from({ length: normalizedCount }, () => '');
    }
    return Array.from({ length: normalizedCount }, (_item, index) => source[index % source.length]);
  }

  private static resolvePairSlotLabel(dto: ActivityRateDTO, index: 0 | 1): string {
    if (dto.socialContext === 'friends-in-common') {
      return index === 0 ? 'Person' : 'Common friend';
    }
    if (dto.socialContext === 'separated-friends') {
      return index === 0 ? 'Friend A' : 'Friend B';
    }
    return index === 0 ? 'Person A' : 'Person B';
  }

  private static rateOwnScore(dto: ActivityRateDTO): number {
    if (Number.isFinite(dto.scoreGiven) && dto.scoreGiven > 0) {
      return Math.min(10, Math.max(1, dto.scoreGiven));
    }
    return 5;
  }

  private static exactDistanceMeters(dto: ActivityRateDTO): number {
    if (Number.isFinite(dto.distanceMetersExact)) {
      return Math.max(0, Math.trunc(Number(dto.distanceMetersExact)));
    }
    return 0;
  }

  private static distanceKmFromMeters(distanceMeters: number): number {
    const meters = Math.max(0, Math.trunc(Number(distanceMeters) || 0));
    return Math.round((meters / 1000) * 10) / 10;
  }

  private static formatMonthDayLabel(isoValue: string | null | undefined): string {
    const date = UiDateUtils.parseDate(isoValue);
    return date ? UiDateUtils.shortMonthDayLabel(date) : 'Activity date';
  }
}

export const activityRateImageCardConverter =
  ActivityRateImageCardConverter satisfies UiListConverter<
    ActivityRateDTO,
    ImageCardData,
    ActivityRateImageCardConverterOptions
  >;
