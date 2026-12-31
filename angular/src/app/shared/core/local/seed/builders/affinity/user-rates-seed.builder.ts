import { secureRandomUuid } from '@fssrepository/myscoutee-base/app/shared/core/common/secure-random';
import { UiDateUtils } from '@fssrepository/myscoutee-components';
import { AppUtils } from '@fssrepository/myscoutee-base/app/shared/core/base/app-utils';
import { environment } from '../../../../../../../environments/environment';
import type { ActivityRateDTO } from '../../../../contracts/common/activity.interface';
import type { UserRateRecord } from '../../../source/entity/affinity/rate.entity';
import { LocalUserRatesMapper } from '../../../source/mappers';
import { SEED_SCHEDULE_REFERENCE_DATE } from '../../seed-constants';

type RateUserRef = {
  id: string;
  gender?: 'woman' | 'man';
};

interface GeneratedRateItemsOptions {
  extraSingleGivenCount?: number;
  userCoverageRatio?: number;
}

export class SeedUserRatesBuilder {
  private static readonly DEFAULT_EXTRA_SINGLE_GIVEN_COUNT = 0;
  private static readonly DEFAULT_USER_COVERAGE_RATIO = 1;

  static buildGeneratedRateItemsForUser<TUser extends RateUserRef>(
    users: readonly TUser[],
    activeUserId: string,
    options: GeneratedRateItemsOptions = {}
  ): ActivityRateDTO[] {
    const otherUsers = users
      .filter(user => user.id !== activeUserId)
      .sort((a, b) => a.id.localeCompare(b.id));
    const seededUsers = this.selectSeedUsers(otherUsers, activeUserId, options.userCoverageRatio);
    const seededUserIds = new Set(seededUsers.map(user => user.id));
    // Both seed sorts are stable. Equal seeds retain the ID order of otherUsers.
    const extraTargetUsers = otherUsers
      .filter(user => !seededUserIds.has(user.id))
      .map(user => ({ user, seed: AppUtils.hashText(`rate-extra-seed:${activeUserId}:${user.id}`) }))
      .sort((a, b) => a.seed - b.seed)
      .map(entry => entry.user);
    const extraUsers = extraTargetUsers.length > 0 ? extraTargetUsers : seededUsers;
    const filterLanes: Array<{ mode: 'individual' | 'pair'; direction: ActivityRateDTO['direction'] }> = [
      { mode: 'individual', direction: 'given' },
      { mode: 'individual', direction: 'received' },
      { mode: 'individual', direction: 'mutual' },
      { mode: 'individual', direction: 'met' },
      { mode: 'pair', direction: 'given' },
      { mode: 'pair', direction: 'received' }
    ];
    const generated: ActivityRateDTO[] = [];
    const byGender = new Map<string, TUser[]>();
    if (seededUsers.length >= 5) {
      otherUsers.forEach(user => {
        if (!user.gender) return;
        const group = byGender.get(user.gender) ?? [];
        group.push(user);
        byGender.set(user.gender, group);
      });
    }
    seededUsers.forEach((user, userIndex) => {
      const laneIndex = userIndex % filterLanes.length;
      const lane = filterLanes[laneIndex];
      let secondaryUserId: string | undefined;
      if (lane.mode === 'pair') {
        secondaryUserId = lane.direction === 'received'
          ? activeUserId
          : this.selectPairSecondaryUserId(otherUsers, byGender, user, userIndex, laneIndex);
      }
      generated.push(
        this.buildGeneratedRateItemForLane(
          activeUserId,
          user.id,
          lane.mode,
          lane.direction,
          laneIndex,
          userIndex,
          0,
          secondaryUserId,
          undefined,
          lane.mode === 'pair' && lane.direction === 'received' ? this.selectSocialBridgeUserId(otherUsers, user.id, userIndex) : undefined
        )
      );
    });

    const extraSingleGivenCount = Math.max(
      0,
      Math.trunc(options.extraSingleGivenCount ?? SeedUserRatesBuilder.DEFAULT_EXTRA_SINGLE_GIVEN_COUNT)
    );
    for (let extraIndex = 0; extraIndex < extraSingleGivenCount; extraIndex += 1) {
      const targetUser = extraUsers[extraIndex % extraUsers.length];
      if (!targetUser) {
        break;
      }
      generated.push(
        this.buildGeneratedRateItemForLane(
          activeUserId,
          targetUser.id,
          'individual',
          'given',
          0,
          seededUsers.length + extraIndex,
          extraIndex + 1
        )
      );
    }
    const socialLanes: Array<{ direction: Extract<ActivityRateDTO['direction'], 'given' | 'met'>; variantIndex: number }> = [
      { direction: 'given', variantIndex: 701 },
      { direction: 'met', variantIndex: 702 }
    ];
    for (const lane of socialLanes) {
      const targetUser = extraUsers[(lane.variantIndex + extraUsers.length) % extraUsers.length];
      if (!targetUser) {
        continue;
      }
      const bridgeUserId = this.selectSocialBridgeUserId(otherUsers, targetUser.id, lane.variantIndex);
      const item = this.buildGeneratedRateItemForLane(
        activeUserId,
        targetUser.id,
        'individual',
        lane.direction,
        lane.direction === 'met' ? 3 : 0,
        seededUsers.length + lane.variantIndex,
        lane.variantIndex,
        undefined,
        'friends-in-common',
        bridgeUserId,
        1 + (AppUtils.hashText(`rate-social-bridge-count:${activeUserId}:${targetUser.id}:${lane.direction}`) % 3)
      );
      generated.push({
        ...item,
        scoreReceived: lane.direction === 'given' ? 0 : item.scoreReceived
      });
    }
    return generated;
  }

  static buildActivityRateSeedRecords<TUser extends RateUserRef>(
    users: readonly TUser[],
    options: GeneratedRateItemsOptions = {}
  ): UserRateRecord[] {
    return users.flatMap(user =>
      this.buildGeneratedRateItemsForUser(users, user.id, options)
        .map(item => this.toSeedRecord(user.id, item))
    );
  }

  private static buildGeneratedRateItemForLane(
    activeUserId: string,
    targetUserId: string,
    mode: 'individual' | 'pair',
    direction: ActivityRateDTO['direction'],
    laneIndex: number,
    userIndex: number,
    variantIndex = 0,
    secondaryUserId?: string,
    socialContextOverride?: ActivityRateDTO['socialContext'],
    bridgeUserId?: string,
    bridgeCount?: number
  ): ActivityRateDTO {
    const seed = AppUtils.hashText(
      `rate-grid:${activeUserId}:${targetUserId}:${secondaryUserId ?? ''}:${mode}:${direction}:${variantIndex}`
    );
    const happenedAtDate = UiDateUtils.shiftDate(
      new Date('2026-03-01T20:00:00'),
      SEED_SCHEDULE_REFERENCE_DATE,
      environment.bootstrapOffsetInDays
    );
    happenedAtDate.setDate(happenedAtDate.getDate() - ((laneIndex * 17) + userIndex + 1 + (variantIndex * 2)));
    const happenedAt = UiDateUtils.toIsoDateTime(happenedAtDate);
    let scoreGiven = 0;
    let scoreReceived = 0;
    if (direction === 'given') {
      scoreGiven = 4 + (seed % 7);
      scoreReceived = seed % 2 === 0 ? 4 + ((seed + 2) % 7) : 0;
    } else if (direction === 'received') {
      scoreGiven = 0;
      scoreReceived = 4 + ((seed + 3) % 7);
    } else if (direction === 'mutual') {
      scoreGiven = 4 + (seed % 7);
      scoreReceived = 4 + ((seed + 5) % 7);
    }
    const distanceMetersExact = ((2 + ((seed + laneIndex + userIndex) % 33)) * 1000)
      + Math.abs(seed % 1000);
    const socialContext: ActivityRateDTO['socialContext'] | undefined =
      socialContextOverride
      ?? (mode === 'individual' && direction !== 'met' && seed % 4 === 0
        ? 'friends-in-common'
        : mode === 'pair' && seed % 3 === 0
          ? 'separated-friends'
          : undefined);
    return {
      id: this.createRateId(),
      userId: targetUserId,
      ...(secondaryUserId ? { secondaryUserId } : {}),
      mode,
      direction,
      ...(socialContext ? { socialContext } : {}),
      ...(socialContext && bridgeUserId ? { bridgeUserId } : {}),
      ...(mode === 'pair' || scoreGiven > 0 ? { ratingSnapshot: this.seedSnapshot(mode, scoreGiven || scoreReceived, seed) } : {}),
      ...(Number.isFinite(bridgeCount) ? { bridgeCount: Math.max(1, Math.trunc(Number(bridgeCount))) } : {}),
      scoreGiven,
      scoreReceived,
      eventName: `${mode === 'pair' ? 'Pair' : 'Single'} ${direction}${variantIndex > 0 ? ' ' + (variantIndex + 1) : ''}`,
      happenedAt,
      distanceMetersExact,
      met: direction === 'met'
    };
  }

  static toSeedRecord(ownerId: string, item: ActivityRateDTO): UserRateRecord {
    const record = LocalUserRatesMapper.toRecord(ownerId, item);
    const snapshots: NonNullable<UserRateRecord['ratingSnapshots']> = {};
    if (item.ratingSnapshot) snapshots[ownerId] = item.ratingSnapshot;
    if (item.mode === 'individual' && item.scoreReceived > 0) {
      snapshots[item.userId] = this.seedSnapshot('individual', item.scoreReceived, AppUtils.hashText(item.userId));
    }
    if (Object.keys(snapshots).length) record.ratingSnapshots = snapshots;
    return record;
  }

  private static seedSnapshot(mode: ActivityRateDTO['mode'], average: number, seed: number) {
    const delta = Math.min(average - 1, 10 - average, 1 + seed % 3);
    const offset = seed % 2 ? delta : -delta;
    const criteria: Record<string, number> = mode === 'pair'
      ? { chemistry: average + offset, interests: average - offset, values: average, compatibility: average }
      : { attraction: average + offset, personality: average - offset, interests: average, values: average };
    return { version: 1 as const, profileType: mode === 'pair' ? 'dating-pair' : 'dating', average, criteria };
  }

  private static createRateId(): string {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return `rate-${Date.now()}-${secureRandomUuid()}`;
  }

  private static selectPairSecondaryUserId<TUser extends RateUserRef>(
    users: readonly TUser[],
    byGender: ReadonlyMap<string, TUser[]>,
    primary: TUser,
    userIndex: number,
    laneIndex: number
  ): string | undefined {
    const opposite = primary.gender && this.oppositeGender(primary.gender);
    const candidates = opposite && byGender.get(opposite);
    // The pair-given lane starts at the fifth distinct seed user.
    const pool = candidates ?? users.filter(user => user.id !== primary.id);
    const index = (userIndex + laneIndex + 1) % pool.length;
    return pool[index]?.id;
  }

  private static selectSocialBridgeUserId<TUser extends RateUserRef>(
    users: readonly TUser[],
    targetUserId: string,
    variantIndex: number
  ): string | undefined {
    // Users are already in ID order, so the first minimum also wins ties.
    let bestId: string | undefined;
    let bestSeed = Infinity;
    users.forEach(user => {
      if (user.id === targetUserId) return;
      const seed = AppUtils.hashText(`rate-social-bridge:${targetUserId}:${variantIndex}:${user.id}`);
      if (seed < bestSeed) {
        bestId = user.id;
        bestSeed = seed;
      }
    });
    return bestId;
  }

  private static oppositeGender(gender: 'woman' | 'man'): 'woman' | 'man' {
    return gender === 'woman' ? 'man' : 'woman';
  }

  private static selectSeedUsers<TUser extends RateUserRef>(
    users: readonly TUser[],
    activeUserId: string,
    requestedCoverageRatio: number | undefined
  ): TUser[] {
    const coverageRatio = this.normalizeCoverageRatio(requestedCoverageRatio);
    if (coverageRatio >= 1 || users.length <= 1) {
      return [...users];
    }
    if (coverageRatio <= 0) {
      return [];
    }
    const targetCount = Math.max(1, Math.round(users.length * coverageRatio));
    return users
      .map(user => ({
        user,
        seed: AppUtils.hashText(`rate-seed-coverage:${activeUserId}:${user.id}`)
      }))
      .sort((left, right) => left.seed - right.seed)
      .slice(0, targetCount)
      .map(entry => entry.user)
      .sort((left, right) => left.id.localeCompare(right.id));
  }

  private static normalizeCoverageRatio(value: number | undefined): number {
    if (!Number.isFinite(value)) {
      return SeedUserRatesBuilder.DEFAULT_USER_COVERAGE_RATIO;
    }
    return Math.max(0, Math.min(1, Number(value)));
  }

}
