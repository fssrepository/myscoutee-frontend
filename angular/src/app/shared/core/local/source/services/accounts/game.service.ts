import { personalBlockBetween } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/accounts/user.entity';
import { ActivityUtils } from '../../../../base/activity-utils';
import { GroupWorkspaceContextService } from '../../../../base/services/groups/group-workspace-context.service';
import { Injectable, inject } from '@angular/core';

import { matchesGameFilter } from '../../../../common/game-user-facet';
import { LocalRouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/local/source/services/platform/route-delay.service';
import { UserProfileState } from '../../../../common/user-profile-state';
import { LocalActivityMembersRepository } from '../../repositories/events/activity-members.repository';
import { WorkspaceUsersMapper } from '../../mappers/accounts/workspace-user.mapper';
import type { WorkspaceUserRecord } from '../../entity/accounts/workspace-user.entity';
import { WorkspaceUsersRepository } from '../../repositories/accounts/workspace-users.repository';
import { LocalRatesRepository } from '../../repositories/affinity/rates.repository';
import type {
  UserGameCardsQueryRequest,
  UserGameCardsQueryResponse,
  UserGameDataService
} from '../../../../contracts/common/activity.interface';
import type { UserDto } from '../../../../contracts/accounts/workspace-user.interface';

@Injectable({
  providedIn: 'root'
})
export class LocalGameService extends LocalRouteDelayService implements UserGameDataService {
  private static readonly USER_GAME_CARDS_ROUTE = '/game-cards/query';
  private static readonly HOME_DISTANCE_BUCKET_KM = 5;
  private static readonly HOME_DISTANCE_MAX_BUCKETS = 12;
  private static readonly HOME_DISTANCE_SCORE = 120000;
  private static readonly HOME_FRESHNESS_SCORE = 120000;
  private static readonly HOME_FRESHNESS_HALF_LIFE_DAYS = 14;
  private readonly workspace = inject(GroupWorkspaceContextService);
  private workspaceUsers(userId = this.workspace.active()?.profileId ?? this.workspace.accountUserId()): UserDto[] {
    const profile = this.usersRepository.queryUserById(userId);
    if (!profile) return [];
    return this.usersRepository.queryAllUsers().filter(user => this.workspacePeer(profile, user.id));
  }

  private workspacePeer(viewer: WorkspaceUserRecord, id: string): WorkspaceUserRecord | null {
    const peer = this.usersRepository.queryUserById(id);
    return peer && (peer.workspaceGroupId ?? null) === (viewer.workspaceGroupId ?? null)
      && !personalBlockBetween(viewer, peer) ? peer : null;
  }

  queryGameCardUserById(userId: string): UserDto | null {
    const viewer = this.usersRepository.queryUserById(this.workspace.active()?.profileId ?? this.workspace.accountUserId());
    if (!viewer || !userId.trim()) return null;
    const peer = this.workspacePeer(viewer, userId);
    if (!peer) return null;
    const user = WorkspaceUsersMapper.toDto(peer);
    return UserProfileState.isActivityRateVisibleProfile(user) ? user : null;
  }

  private readonly activityMembersRepository = inject(LocalActivityMembersRepository);
  private readonly usersRepository = inject(WorkspaceUsersRepository);
  private readonly ratesRepository = inject(LocalRatesRepository);

  async whenReady(): Promise<void> {
    await this.usersRepository.whenReady();
  }

  queryGameCardsUsersSnapshot(): UserDto[] {
    return this.workspaceUsers()
      .filter(user => user.id.trim().length > 0)
      .filter(user => UserProfileState.isActivityRateVisibleProfile(user));
  }

  async queryUserGameCardsByFilter(
    request: UserGameCardsQueryRequest,
    _requestTimeoutMs?: number
  ): Promise<UserGameCardsQueryResponse> {
    const [, response] = await Promise.all([
      this.waitForRouteDelay(LocalGameService.USER_GAME_CARDS_ROUTE),
      this.readUserGameCardsByFilter(request)
    ]);
    return response;
  }

  private async readUserGameCardsByFilter(request: UserGameCardsQueryRequest): Promise<UserGameCardsQueryResponse> {
    await this.usersRepository.whenReady();
    const normalizedUserId = request.userId.trim();
    if (!normalizedUserId) {
      return { cards: null };
    }
    const activeUser = this.usersRepository.queryUserById(normalizedUserId);
    if (!UserProfileState.isPublicGameProfile(activeUser)) {
      return {
        cards: {
          filterCount: 0,
          cardUserIds: [],
          socialCards: [],
          nextCursor: null
        }
      };
    }
    const mode = request.mode ?? 'single';
    const users = this.workspaceUsers(normalizedUserId);
    const usersById = new Map(users.map(user => [user.id, user] as const));
    if (mode !== 'single') {
      const matchById = new Map<string, boolean>();
      const matches = (id: string) => {
        if (!request.filterPreferences) return true;
        const previous = matchById.get(id);
        if (previous !== undefined) return previous;
        // Visibility has already checked both participants.
        const match = matchesGameFilter(usersById.get(id)!, request.filterPreferences);
        matchById.set(id, match);
        return match;
      };
      const left = request.leftQuery?.trim().toLowerCase();
      const right = request.rightQuery?.trim().toLowerCase();
      const friends = mode === 'friends-in-common';
      const rated = new Set(friends
        ? this.ratesRepository.queryRatedGameCardUserIds(normalizedUserId, 'single')
        : this.ratesRepository.queryRatedGameCardPairKeys(normalizedUserId));
      const filteredSocialCards = this.activityMembersRepository.queryGameSocialCards(normalizedUserId, mode, request.friendUserIds)
        .filter(card => {
          const first = card.userId.trim();
          const second = friends ? card.bridgeUserId?.trim() : card.secondaryUserId?.trim() || card.bridgeUserId?.trim();
          if (!second || !this.isSocialCardVisible(usersById, first, second, mode)) return false;
          const key = friends ? first : this.socialPairKey(first, second);
          return key !== null && !rated.has(key)
            && matches(first) && (friends || matches(second))
            && this.matchesSocialSide(usersById.get(first)!, card.eventName, left)
            && this.matchesSocialSide(usersById.get(second)!, card.eventName, right);
        });
      const pageSize = this.resolvePageSize(request.pageSize);
      const excludedSocialCardIds = this.normalizeIds(request.excludedSocialCardIds);
      const unseenSocialCards = filteredSocialCards
        .filter(card => !excludedSocialCardIds.has(card.id.trim()));
      const offset = excludedSocialCardIds.size > 0 ? 0 : this.resolveOffset(request.cursor);
      const page = unseenSocialCards.slice(offset, offset + pageSize);
      const nextOffset = offset + pageSize;
      return {
        cards: {
          filterCount: filteredSocialCards.length,
          cardUserIds: [],
          socialCards: page.map(card => ({ ...card })),
          nextCursor: nextOffset < unseenSocialCards.length ? String(nextOffset) : null
        }
      };
    }
    const pageSize = this.resolvePageSize(request.pageSize);
    const metUserIds = new Set(this.activityMembersRepository.queryMetUserIds(normalizedUserId));
    const socialCandidateUserIds = this.queryFriendsInCommonCandidateUserIds(normalizedUserId, usersById);
    const now = Date.now();
    const latestActivityMsByUserId = this.queryLatestHomeActivityMsByUserId(users, now);
    const excludedCardUserIds = this.normalizeIds(request.excludedCardUserIds);
    const filtered = this.usersRepository.queryGameStackUsers(normalizedUserId)
      .filter(user => !metUserIds.has(user.id) && !socialCandidateUserIds.has(user.id)
        && matchesGameFilter(user, request.filterPreferences ?? null));
    const unseenUsers = filtered
      .filter(user => !excludedCardUserIds.has(user.id.trim()))
      .map(user => ({ id: user.id, score: this.homeUserScore(user, activeUser, latestActivityMsByUserId, now) }))
      .sort((left, right) => right.score - left.score || left.id.localeCompare(right.id));
    const offset = excludedCardUserIds.size > 0 ? 0 : this.resolveOffset(request.cursor);
    const cardUserIds = unseenUsers
      .slice(offset, offset + pageSize)
      .map(user => user.id);
    const nextOffset = offset + pageSize;
    const nextCursor = nextOffset < unseenUsers.length ? String(nextOffset) : null;

    return {
      cards: {
        filterCount: filtered.length,
        cardUserIds,
        socialCards: [],
        nextCursor
      }
    };
  }

  didUsersMeet(leftUserId: string, rightUserId: string): boolean {
    return this.activityMembersRepository.didUsersMeet(leftUserId, rightUserId);
  }

  queryMetUserIds(userId: string): string[] {
    return this.activityMembersRepository.queryMetUserIds(userId);
  }

  private resolvePageSize(value: number | undefined): number {
    if (!Number.isFinite(value)) {
      return 10;
    }
    return Math.max(1, Math.min(50, Math.trunc(Number(value))));
  }

  private resolveOffset(cursor: string | null | undefined): number {
    if (!cursor) {
      return 0;
    }
    const parsed = Number.parseInt(cursor, 10);
    if (!Number.isFinite(parsed) || parsed < 0) {
      return 0;
    }
    return parsed;
  }

  private normalizeIds(values: readonly string[] | null | undefined): Set<string> {
    return new Set(
      (values ?? [])
        .map(value => `${value ?? ''}`.trim())
        .filter(value => value.length > 0)
    );
  }

  private queryFriendsInCommonCandidateUserIds(activeUserId: string, usersById: ReadonlyMap<string, UserDto>): Set<string> {
    const ids = new Set<string>();
    this.activityMembersRepository.queryGameSocialCards(activeUserId, 'friends-in-common').forEach(card => {
      const id = card.userId.trim();
      const bridge = card.bridgeUserId?.trim();
      if (bridge && this.isSocialCardVisible(usersById, id, bridge, 'friends-in-common')) ids.add(id);
    });
    return ids;
  }

  private queryLatestHomeActivityMsByUserId(users: UserDto[], now: number): ReadonlyMap<string, number> {
    const latestByUserId = new Map<string, number>();
    for (const user of users) {
      this.rememberLatestActivityMs(latestByUserId, user.id, this.statusFreshnessMs(user, now));
      for (const rate of this.ratesRepository.queryUserRatesByUserId(user.id)) {
        const timestamp = Date.parse(rate.happenedAtIso?.trim() || rate.updatedAtIso || rate.createdAtIso || '');
        if (!Number.isFinite(timestamp) || timestamp <= 0) {
          continue;
        }
        this.rememberLatestActivityMs(latestByUserId, rate.ownerUserId, timestamp);
        this.rememberLatestActivityMs(latestByUserId, rate.fromUserId, timestamp);
        this.rememberLatestActivityMs(latestByUserId, rate.toUserId, timestamp);
      }
    }
    return latestByUserId;
  }

  private rememberLatestActivityMs(target: Map<string, number>, userId: string | undefined, timestamp: number): void {
    const normalizedUserId = `${userId ?? ''}`.trim();
    if (!normalizedUserId || !Number.isFinite(timestamp) || timestamp <= 0) {
      return;
    }
    const current = target.get(normalizedUserId) ?? 0;
    if (timestamp > current) {
      target.set(normalizedUserId, timestamp);
    }
  }

  private statusFreshnessMs(user: UserDto, now: number): number {
    const normalized = `${user.statusText ?? ''}`.trim().toLowerCase();
    if (normalized === 'new' || normalized === 'new profile') {
      return now;
    }
    if (normalized.includes('recent')) {
      return now - (2 * 24 * 60 * 60 * 1000);
    }
    return 0;
  }

  private homeUserScore(
    candidate: UserDto,
    activeUser: UserDto | null,
    latestActivityMsByUserId: ReadonlyMap<string, number>,
    now: number
  ): number {
    return (Number(candidate.affinity) || 0)
      + this.homeDistanceScore(activeUser, candidate)
      + this.homeFreshnessScore(candidate.id, latestActivityMsByUserId, now);
  }

  private homeDistanceScore(activeUser: UserDto | null, candidate: UserDto): number {
    const distanceMeters = ActivityUtils.distanceMeters(activeUser?.locationCoordinates, candidate.locationCoordinates);
    if (distanceMeters === null) {
      return 0;
    }
    const distanceKm = Math.max(0, distanceMeters / 1000);
    const bucketIndex = Math.floor(distanceKm / LocalGameService.HOME_DISTANCE_BUCKET_KM);
    const signal = Math.max(0, 1 - (Math.min(bucketIndex, LocalGameService.HOME_DISTANCE_MAX_BUCKETS) / LocalGameService.HOME_DISTANCE_MAX_BUCKETS));
    return signal * LocalGameService.HOME_DISTANCE_SCORE;
  }

  private homeFreshnessScore(
    candidateUserId: string,
    latestActivityMsByUserId: ReadonlyMap<string, number>,
    now: number
  ): number {
    const latestActivityMs = latestActivityMsByUserId.get(candidateUserId.trim()) ?? 0;
    if (latestActivityMs <= 0) {
      return 0;
    }
    const ageMs = Math.max(0, now - latestActivityMs);
    const ageDays = ageMs / (24 * 60 * 60 * 1000);
    const signal = 1 / (1 + (ageDays / LocalGameService.HOME_FRESHNESS_HALF_LIFE_DAYS));
    return signal * LocalGameService.HOME_FRESHNESS_SCORE;
  }

  private isSocialCardVisible(
    usersById: ReadonlyMap<string, UserDto>,
    first: string,
    second: string,
    mode: 'outside-network' | 'separated-friends' | 'friends-in-common'
  ): boolean {
    const candidate = usersById.get(first);
    const other = usersById.get(second);
    return (mode === 'separated-friends'
      ? UserProfileState.isInsideNetworkGameProfile(candidate)
      : UserProfileState.isPublicGameProfile(candidate))
      && (mode === 'outside-network'
        ? UserProfileState.isPublicGameProfile(other)
        : UserProfileState.isInsideNetworkGameProfile(other));
  }

  private socialPairKey(first: string, second: string): string | null {
    if (first === second) return null;
    return first.localeCompare(second) <= 0 ? `${first}:${second}` : `${second}:${first}`;
  }

  private matchesSocialSide(user: UserDto, eventName?: string, query?: string): boolean {
    return !query || (user.name ?? '').toLowerCase().includes(query)
      || (user.city ?? '').toLowerCase().includes(query)
      || (eventName ?? '').toLowerCase().includes(query);
  }
}
