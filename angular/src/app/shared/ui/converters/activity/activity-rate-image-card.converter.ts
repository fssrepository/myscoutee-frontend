import {
  UiDateUtils,
  type CardContextBadgeConfig,
  type ImageCardData,
  type ImageCardPerson,
  type PairCardSlot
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

interface RateCardContext {
  usersById: ReadonlyMap<string, UserDto>;
  availableUsers: readonly ImageCardPerson[];
}

type RateCard = ImageCardData & { readonly rateProfiles: RateCardContext };

export class ActivityRateImageCardConverter {
  static convert(
    dto: ActivityRateDTO,
    options: ActivityRateImageCardConverterOptions,
    previous?: RateCard
  ): RateCard {
    // A score update can target an earlier page than the last SmartList conversion.
    return this.card(dto, previous?.rateProfiles ?? this.context(options), options.order);
  }

  private static card(dto: ActivityRateDTO, options: RateCardContext, order?: ActivityRateOrder): RateCard {
    const direction = dto.direction;
    const pairCard = dto.mode === 'pair' && direction !== 'received';
    const primaryUser = this.resolveRatedUserById(dto.userId, options);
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
      localSortKey: activityRateSortKey(dto, order ?? {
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
      availableUsers: options.availableUsers,
      rateProfiles: options,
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
  ): RateCard[] {
    if (!dtos.length) return [];
    const context = this.context(options);
    return dtos.map(dto => this.card(dto, context, options.order));
  }

  private static context(options: ActivityRateImageCardConverterOptions): RateCardContext {
    const usersById = new Map<string, UserDto>();
    options.ratedUsers?.forEach(user => {
      const id = user.id.trim();
      if (id && !usersById.has(id)) usersById.set(id, user);
    });
    return { usersById, availableUsers: Array.from(usersById.values(), user => this.toImageCardPerson(user)) };
  }

  private static resolveRatedUserById(
    userId: string | undefined,
    options: RateCardContext
  ): UserDto | null {
    return options.usersById.get(userId?.trim() ?? '') ?? null;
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
    options: RateCardContext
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
    options: RateCardContext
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
    options: RateCardContext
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
      imageUrl: AppUtils.firstImageUrl(bridgeUser.images) || null,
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
