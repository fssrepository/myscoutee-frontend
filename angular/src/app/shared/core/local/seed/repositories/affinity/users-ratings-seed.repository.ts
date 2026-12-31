import { USER_RATES_TABLE_NAME } from '../../../source/entity/affinity/rate.entity';
import { USERS_TABLE_NAME } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/accounts/user.entity';
import type { WorkspaceUserRecord } from '../../../source/entity/accounts/workspace-user.entity';
import { Injectable, inject } from '@angular/core';

import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import type { UserRateRecord } from '../../../source/entity/affinity/rate.entity';

import { UserProfileState } from '../../../../common/user-profile-state';
import { SeedUserBuilder, SeedUserRatesBuilder } from '../../builders';

@Injectable({
  providedIn: 'root'
})
export class SeedUsersRatingsRepository {
  private static readonly DEFAULT_DEMO_USERS_COUNT = 50;
  private static readonly MIN_ACTIVITY_RATE_CONNECTIONS = 8;
  private static readonly DEMO_ACTIVITY_RATE_SEED_COVERAGE_RATIO = 0.25;
  private static readonly FEATURED_DEMO_ACTIVITY_RATE_OWNER_COUNT = 3;
  private static readonly FEATURED_DEMO_ACTIVITY_RATE_EXTRA_SINGLE_GIVEN_COUNT = 4;
  private static readonly DEFAULT_DEMO_ACTIVITY_RATE_EXTRA_SINGLE_GIVEN_COUNT = 1;
  private static readonly MAX_DEMO_ACTIVITY_RATE_BOOTSTRAP_RECORDS = 1000;

  private readonly memoryDb = inject(WorkspaceLocalMemoryDb);
  private initialized = false;

  seedDefaults(seedUsers?: readonly WorkspaceUserRecord[]): void {
    if (this.initialized) {
      return;
    }
    const users = seedUsers?.length ? seedUsers : this.querySeedUsers();
    const visibleSeedUsers = users.filter(user => UserProfileState.isActivityRateVisibleProfile(user));
    const owners = this.collectOwnersNeedingActivityRateSeed(visibleSeedUsers);
    const currentRatesCount = this.memoryDb.read()[USER_RATES_TABLE_NAME].ids.length;
    const remainingBootstrapSlots = Math.max(
      0,
      SeedUsersRatingsRepository.MAX_DEMO_ACTIVITY_RATE_BOOTSTRAP_RECORDS - currentRatesCount
    );
    if (owners.length === 0 || remainingBootstrapSlots <= 0) {
      this.initialized = true;
      return;
    }

    const records: UserRateRecord[] = [];
    const split = visibleSeedUsers.length < SeedUsersRatingsRepository.MIN_ACTIVITY_RATE_CONNECTIONS * 2
      ? visibleSeedUsers.length : Math.ceil(visibleSeedUsers.length * 2 / 3);
    const first = visibleSeedUsers.slice(0, split);
    const second = visibleSeedUsers.slice(split);
    for (const [ownerIndex, { ownerUserId, position }] of owners.entries()) {
      const cohort = position < split ? first : second;
      const ownerRecords = SeedUserRatesBuilder.buildGeneratedRateItemsForUser(cohort, ownerUserId, {
        extraSingleGivenCount: ownerIndex < SeedUsersRatingsRepository.FEATURED_DEMO_ACTIVITY_RATE_OWNER_COUNT
          ? SeedUsersRatingsRepository.FEATURED_DEMO_ACTIVITY_RATE_EXTRA_SINGLE_GIVEN_COUNT
          : SeedUsersRatingsRepository.DEFAULT_DEMO_ACTIVITY_RATE_EXTRA_SINGLE_GIVEN_COUNT,
        userCoverageRatio: SeedUsersRatingsRepository.DEMO_ACTIVITY_RATE_SEED_COVERAGE_RATIO
      })
        .map(item => SeedUserRatesBuilder.toSeedRecord(ownerUserId, item));
      if (records.length + ownerRecords.length > remainingBootstrapSlots) {
        break;
      }
      records.push(...ownerRecords);
    }
    if (records.length === 0) {
      this.initialized = true;
      return;
    }

    this.memoryDb.write(state => {
      const current = state[USER_RATES_TABLE_NAME];
      const byId = { ...current.byId };
      const ids = [...current.ids];
      const existingIds = new Set(ids);
      for (const record of records) {
        if (existingIds.has(record.id)) continue;
        byId[record.id] = record;
        existingIds.add(record.id);
        ids.push(record.id);
      }
      return {
        ...state,
        [USER_RATES_TABLE_NAME]: { ...current, byId, ids }
      };
    });
    this.initialized = true;
  }

  private querySeedUsers(): WorkspaceUserRecord[] {
    const usersTable = this.memoryDb.read()[USERS_TABLE_NAME];
    if (usersTable.ids.length > 0) {
      return usersTable.ids
        .map(id => usersTable.byId[id])
        .filter((user): user is WorkspaceUserRecord => Boolean(user?.id?.trim()));
    }
    return SeedUserBuilder.buildExpandedDemoUsers(SeedUsersRatingsRepository.DEFAULT_DEMO_USERS_COUNT);
  }

  private collectOwnersNeedingActivityRateSeed(users: readonly WorkspaceUserRecord[]) {
    const owners = new Map<string, { position: number; counterpartIds: Set<string> }>();
    users.forEach((user, position) => {
      const id = user.id.trim();
      if (id && !owners.has(id)) owners.set(id, { position, counterpartIds: new Set() });
    });

    const ratesTable = this.memoryDb.read()[USER_RATES_TABLE_NAME];
    for (const id of ratesTable.ids) {
      const record = ratesTable.byId[id];
      const ownerUserId = record?.ownerUserId?.trim();
      if (!ownerUserId) continue;
      const owner = owners.get(ownerUserId);
      if (!owner) continue;
      for (const id of this.activityRateCounterpartUserIds(record, ownerUserId)) {
        owner.counterpartIds.add(id);
      }
      if (owner.counterpartIds.size >= SeedUsersRatingsRepository.MIN_ACTIVITY_RATE_CONNECTIONS) {
        owners.delete(ownerUserId);
      }
    }

    return Array.from(owners, ([ownerUserId, { position }]) => ({ ownerUserId, position }));
  }

  private activityRateCounterpartUserIds(record: UserRateRecord, ownerUserId: string): string[] {
    if (record.mode === 'pair') {
      return [record.fromUserId.trim(), record.toUserId.trim()]
        .filter(userId => userId.length > 0 && userId !== ownerUserId);
    }
    if (record.fromUserId.trim() === ownerUserId) {
      return [record.toUserId.trim()].filter(Boolean);
    }
    if (record.toUserId.trim() === ownerUserId) {
      return [record.fromUserId.trim()].filter(Boolean);
    }
    return [];
  }
}
