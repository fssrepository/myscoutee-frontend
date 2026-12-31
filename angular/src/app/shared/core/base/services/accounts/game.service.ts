import { TRANSPORT_ADAPTERS, HTTP_ADAPTER, LOCAL_ADAPTER } from '../../product-adapters';
import type { RatingSnapshot } from '@fssrepository/myscoutee-components';
import {
  DestroyRef,
  Injectable,
  inject
} from '@angular/core';

import {
  type LoadStatus
} from '../../../../ui/context';
import type {
  UserGameCardsDto,
  UserGameCardsQueryRequest,
  UserGameSocialCard,
  UserGameCardsStackSnapshot,
  UserGameDataService,
  UserGameMode
} from '../../../contracts/common/activity.interface';

import {
  LocalRatesRepository
} from '../../../local/source/repositories/affinity/rates.repository';

import type { UserDto } from '../../../contracts/accounts/workspace-user.interface';
import {
  BaseRouteModeService
} from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/base-route-mode.service';
import {
  RateOutboxService
} from '../affinity/rate-outbox.service';
import { AppRuntimeStore } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/app/app-runtime.store';
import { USER_GAME_CARDS_LOAD_CONTEXT_KEY } from '../../../common/workspace-constants';

export { USER_GAME_CARDS_LOAD_CONTEXT_KEY } from '../../../common/workspace-constants';

interface UserGameCardsStackState extends UserGameCardsStackSnapshot {
  seenCardUserIds: Set<string>;
  seenSocialCardIds: Set<string>;
  loadedUserIds: Set<string>;
  socialByKey: Map<string, UserGameSocialCard>;
}

@Injectable({
  providedIn: 'root'
})
export class GameService extends BaseRouteModeService {
  private readonly transportAdapters = inject(TRANSPORT_ADAPTERS);
  private static readonly USER_RATES_OUTBOX_SYNC_INTERVAL_MS = 30000;
  private static readonly USER_RATES_OUTBOX_SYNC_BATCH_SIZE = 50;
  private readonly localGameService = this.transportAdapters.reference(LOCAL_ADAPTER.GAME);
  private readonly localRatesRepository = inject(LocalRatesRepository);
  private readonly httpGameService = this.transportAdapters.reference(HTTP_ADAPTER.GAME);
  private readonly rateOutboxService = inject(RateOutboxService);
  private readonly runtimeStore = inject(AppRuntimeStore);
  private readonly userGameCardsStackStateByUserId = new Map<string, UserGameCardsStackState>();
  private userRatesOutboxSyncInFlight = false;
  private userRatesOutboxSyncKickTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    super();
    this.startUserRatesOutboxSyncLoop();
  }

  private get gameDataService(): UserGameDataService {
    return this.resolveRouteService('/game-cards/query', this.localGameService, this.httpGameService);
  }

  getGameCardUserById(userId: string): UserDto | null {
    const id = userId.trim();
    return id ? this.gameDataService.queryGameCardUserById(id) : null;
  }

  getGameCardsUsersSnapshot(): UserDto[] {
    return this.gameDataService.queryGameCardsUsersSnapshot();
  }

  didUsersMeet(leftUserId: string, rightUserId: string): boolean {
    const normalizedLeftUserId = leftUserId.trim();
    const normalizedRightUserId = rightUserId.trim();
    if (
      !normalizedLeftUserId
      || !normalizedRightUserId
      || normalizedLeftUserId === normalizedRightUserId
    ) {
      return false;
    }
    if (this.isLocalRouteEnabled('/activities/events')) {
      return this.localGameService.didUsersMeet(normalizedLeftUserId, normalizedRightUserId);
    }
    return false;
  }

  queryMetUserIds(userId: string): string[] {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return [];
    }
    if (this.isLocalRouteEnabled('/activities/events')) {
      return this.localGameService.queryMetUserIds(normalizedUserId);
    }
    return [];
  }

  queryExcludedGameCardUserIds(userId: string, mode: UserGameMode = 'single'): string[] {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return [];
    }
    if (mode !== 'single' && mode !== 'friends-in-common') {
      return [];
    }
    if (this.isLocalRouteEnabled('/activities/rates')) {
      return this.localRatesRepository.queryRatedGameCardUserIds(normalizedUserId, 'single');
    }
    return this.rateOutboxService.queryPendingRatedGameCardUserIds(normalizedUserId, 'single');
  }

  queryExcludedGameCardPairKeys(userId: string): string[] {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return [];
    }
    if (this.isLocalRouteEnabled('/activities/rates')) {
      return this.localRatesRepository.queryRatedGameCardPairKeys(normalizedUserId);
    }
    return this.rateOutboxService.queryPendingRatedGameCardPairKeys(normalizedUserId);
  }

  recordUserGameCardRating(
    raterUserId: string,
    ratedUserId: string,
    rating: number,
    mode: 'single' | 'pair' = 'single',
    socialContext?: UserGameSocialCard['socialContext'],
    bridgeUserId?: string,
    bridgeCount?: number,
    ratingSnapshot?: RatingSnapshot,
    campaignId?: string | null
  ): void {
    const queued = this.rateOutboxService.enqueueGameCardRatingOutbox({
      kind: 'game-card',
      raterUserId,
      ratedUserId,
      rating,
      mode,
      socialContext,
      bridgeUserId,
      bridgeCount,
      ratingSnapshot,
      campaignId
    });
    if (!queued) return;
    if (!campaignId) this.decrementUserGameCardsStackFilterCount(raterUserId);
    this.scheduleUserRatesOutboxFlushFromNow();
  }

  recordUserGameCardPairRating(
    raterUserId: string,
    firstRatedUserId: string,
    secondRatedUserId: string,
    rating: number,
    socialContext?: UserGameSocialCard['socialContext'],
    ratingSnapshot?: RatingSnapshot
  ): void {
    const normalizedFirstId = firstRatedUserId.trim();
    const normalizedSecondId = secondRatedUserId.trim();
    if (!normalizedFirstId || !normalizedSecondId) {
      return;
    }
    const queued = this.rateOutboxService.enqueueGameCardPairRatingOutbox({
      kind: 'game-card-pair',
      raterUserId,
      firstRatedUserId: normalizedFirstId,
      secondRatedUserId: normalizedSecondId,
      rating,
      socialContext,
      ratingSnapshot
    });
    if (!queued) return;
    this.decrementUserGameCardsStackFilterCount(raterUserId);
    this.scheduleUserRatesOutboxFlushFromNow();
  }

  kickUserRatesOutboxSync(): void {
    this.scheduleUserRatesOutboxFlushFromNow();
  }

  async loadUserGameCardsByFilter(
    request: UserGameCardsQueryRequest,
    requestTimeoutMs?: number
  ): Promise<UserGameCardsDto | null> {
    const normalizedUserId = request.userId.trim();

    if (!normalizedUserId) {
      this.setLoadStatus(USER_GAME_CARDS_LOAD_CONTEXT_KEY, 'error', 'Missing user id.');
      return null;
    }

    this.setLoadStatus(USER_GAME_CARDS_LOAD_CONTEXT_KEY, 'loading');

    try {
      const response = await this.gameDataService.queryUserGameCardsByFilter(
        {
          userId: normalizedUserId,
          mode: request.mode ?? 'single',
          friendUserIds: this.normalizeIds(request.friendUserIds),
          leftQuery: request.leftQuery ?? null,
          rightQuery: request.rightQuery ?? null,
          filterPreferences: request.filterPreferences ?? null,
          cursor: request.cursor ?? null,
          pageSize: request.pageSize,
          excludedCardUserIds: this.normalizeIds(request.excludedCardUserIds),
          excludedSocialCardIds: this.normalizeIds(request.excludedSocialCardIds)
        },
        requestTimeoutMs
      );
      if (!response.cards) {
        this.setLoadStatus(USER_GAME_CARDS_LOAD_CONTEXT_KEY, 'success');
        return null;
      }
      this.setLoadStatus(USER_GAME_CARDS_LOAD_CONTEXT_KEY, 'success');
      return {
        filterCount: Math.max(0, Math.trunc(Number(response.cards.filterCount) || 0)),
        cardUserIds: (response.cards.cardUserIds ?? [])
          .map(id => id.trim())
          .filter(id => id.length > 0),
        socialCards: (response.cards.socialCards ?? [])
          .map(card => ({
            ...card,
            id: card.id.trim(),
            userId: card.userId.trim(),
            secondaryUserId: card.secondaryUserId?.trim() || undefined,
            bridgeUserId: card.bridgeUserId?.trim() || undefined,
            eventName: card.eventName?.trim() || undefined
          }))
          .filter(card => card.id.length > 0 && card.userId.length > 0),
        nextCursor: typeof response.cards.nextCursor === 'string' && response.cards.nextCursor.trim().length > 0
          ? response.cards.nextCursor.trim()
          : null
      };
    } catch (error) {
      if (error instanceof Error && error.message === 'User game cards request timeout.') {
        this.setLoadStatus(
          USER_GAME_CARDS_LOAD_CONTEXT_KEY,
          'timeout',
          'User game cards request timeout.'
        );
        return null;
      }
      this.setLoadStatus(
        USER_GAME_CARDS_LOAD_CONTEXT_KEY,
        'error',
        'Unable to load user game cards.'
      );
      return null;
    }
  }

  async loadUserGameCardsPage(
    userId: string,
    filterPreferences: UserGameCardsQueryRequest['filterPreferences'],
    cursor: UserGameCardsQueryRequest['cursor'],
    pageSize: UserGameCardsQueryRequest['pageSize'],
    mode: UserGameCardsQueryRequest['mode'] = 'single',
    friendUserIds: string[] = [],
    requestTimeoutMs?: number,
    excludedCardUserIds: UserGameCardsQueryRequest['excludedCardUserIds'] = [],
    excludedSocialCardIds: UserGameCardsQueryRequest['excludedSocialCardIds'] = []
  ): Promise<UserGameCardsDto | null> {
    return this.loadUserGameCardsByFilter(
      {
        userId,
        mode,
        friendUserIds,
        filterPreferences: filterPreferences ?? null,
        cursor: cursor ?? null,
        pageSize,
        excludedCardUserIds,
        excludedSocialCardIds
      },
      requestTimeoutMs
    );
  }

  getUserGameCardsStackSnapshot(userId: string): UserGameCardsStackSnapshot {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return {
        filterCount: null,
        cardUserIds: [],
        socialCards: [],
        nextCursor: null,
        requestInFlight: false
      };
    }
    const state = this.ensureUserGameCardsStackState(normalizedUserId);
    return {
      filterCount: state.filterCount,
      cardUserIds: [...state.cardUserIds],
      socialCards: state.socialCards.map(card => ({ ...card })),
      nextCursor: state.nextCursor,
      requestInFlight: state.requestInFlight
    };
  }

  peekUserGameCardsStackSnapshot(userId: string): UserGameCardsStackSnapshot {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return {
        filterCount: null,
        cardUserIds: [],
        socialCards: [],
        nextCursor: null,
        requestInFlight: false
      };
    }
    return this.ensureUserGameCardsStackState(normalizedUserId);
  }

  resetUserGameCardsStack(userId: string): void {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return;
    }
    this.userGameCardsStackStateByUserId.delete(normalizedUserId);
  }

  isUserGameCardsStackRequestInFlight(userId: string): boolean {
    return this.peekUserGameCardsStackSnapshot(userId).requestInFlight;
  }

  shouldUseUserGameCardsStack(userId: string): boolean {
    const snapshot = this.peekUserGameCardsStackSnapshot(userId);
    return snapshot.cardUserIds.length > 0
      || snapshot.socialCards.length > 0
      || snapshot.nextCursor !== null
      || snapshot.filterCount !== null;
  }

  private decrementUserGameCardsStackFilterCount(userId: string): void {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return;
    }
    const state = this.userGameCardsStackStateByUserId.get(normalizedUserId);
    if (!state || state.filterCount === null) {
      return;
    }
    state.filterCount = Math.max(0, state.filterCount - 1);
  }

  async loadInitialUserGameCardsStackPage(
    userId: string,
    filterPreferences: UserGameCardsQueryRequest['filterPreferences'],
    pageSize: UserGameCardsQueryRequest['pageSize'],
    mode: UserGameCardsQueryRequest['mode'] = 'single',
    friendUserIds: string[] = [],
    requestTimeoutMs?: number
  ): Promise<UserGameCardsStackSnapshot> {
    return this.loadUserGameCardsStackPage(userId, filterPreferences, pageSize, true, mode, friendUserIds, requestTimeoutMs);
  }

  async loadNextUserGameCardsStackPage(
    userId: string,
    filterPreferences: UserGameCardsQueryRequest['filterPreferences'],
    pageSize: UserGameCardsQueryRequest['pageSize'],
    mode: UserGameCardsQueryRequest['mode'] = 'single',
    friendUserIds: string[] = [],
    requestTimeoutMs?: number,
    forceRequest = false
  ): Promise<UserGameCardsStackSnapshot> {
    return this.loadUserGameCardsStackPage(
      userId,
      filterPreferences,
      pageSize,
      false,
      mode,
      friendUserIds,
      requestTimeoutMs,
      forceRequest
    );
  }

  private async loadUserGameCardsStackPage(
    userId: string,
    filterPreferences: UserGameCardsQueryRequest['filterPreferences'],
    pageSize: UserGameCardsQueryRequest['pageSize'],
    reset: boolean,
    mode: UserGameCardsQueryRequest['mode'],
    friendUserIds: string[],
    requestTimeoutMs?: number,
    forceRequest = false
  ): Promise<UserGameCardsStackSnapshot> {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return this.getUserGameCardsStackSnapshot(userId);
    }
    const state = this.ensureUserGameCardsStackState(normalizedUserId);
    if (state.requestInFlight) {
      return this.getUserGameCardsStackSnapshot(normalizedUserId);
    }
    const excludedUserIds = new Set(this.queryExcludedGameCardUserIds(normalizedUserId, mode));
    const excludedPairKeys = new Set(mode === 'single' || mode === 'friends-in-common'
      ? [] : this.queryExcludedGameCardPairKeys(normalizedUserId));
    if (!reset && !forceRequest && state.nextCursor === null
      && (state.cardUserIds.length > 0 || state.socialCards.length > 0)
      && state.filterCount !== null && state.filterCount <= this.remainingCount(state, mode, excludedUserIds, excludedPairKeys)) {
      return this.getUserGameCardsStackSnapshot(normalizedUserId);
    }
    state.requestInFlight = true;
    try {
      // Both adapters receive the complete seen IDs. Local pagination starts
      // at the first unseen result, so it never needs a second cursor adjustment.
      const cards = await this.loadUserGameCardsPage(
        normalizedUserId,
        filterPreferences,
        reset ? null : state.nextCursor,
        pageSize,
        mode,
        friendUserIds,
        requestTimeoutMs,
        reset ? [] : [...state.seenCardUserIds],
        reset ? [] : [...state.seenSocialCardIds]
      );
      if (this.userGameCardsStackStateByUserId.get(normalizedUserId) === state) {
        if (reset) {
          state.seenCardUserIds.clear();
          state.seenSocialCardIds.clear();
          state.loadedUserIds.clear();
          state.socialByKey.clear();
          state.filterCount = null;
          state.nextCursor = null;
        }
        if (cards) {
          cards.cardUserIds.forEach(id => {
            state.seenCardUserIds.add(id);
            if (id !== normalizedUserId && !excludedUserIds.has(id)) state.loadedUserIds.add(id);
          });
          cards.socialCards?.forEach(card => {
            state.seenSocialCardIds.add(card.id);
            if (!this.shouldKeepGameSocialCard(card, mode, excludedUserIds, excludedPairKeys)) return;
            if (mode === 'friends-in-common') {
              const previous = state.socialByKey.get(card.userId);
              if (previous && previous.id !== card.id && (previous.bridgeCount ?? 0) >= (card.bridgeCount ?? 0)) return;
              state.socialByKey.set(card.userId, card);
            } else {
              state.socialByKey.set(card.id, card);
            }
          });
          state.nextCursor = cards.nextCursor;
        }
        if (reset || cards) {
          state.cardUserIds = [...state.loadedUserIds];
          state.socialCards = [...state.socialByKey.values()];
        }
        if (cards) {
          const remaining = this.remainingCount(state, mode, excludedUserIds, excludedPairKeys);
          const total = Math.min(state.filterCount ?? cards.filterCount, cards.filterCount);
          state.filterCount = state.nextCursor === null ? remaining : Math.max(remaining, total);
        }
      }
    } finally {
      state.requestInFlight = false;
    }
    return this.getUserGameCardsStackSnapshot(normalizedUserId);
  }

  private remainingCount(
    state: UserGameCardsStackState,
    mode: UserGameCardsQueryRequest['mode'],
    excludedUserIds: ReadonlySet<string>,
    excludedPairKeys: ReadonlySet<string>
  ): number {
    if (mode === 'single') {
      let count = state.loadedUserIds.size;
      excludedUserIds.forEach(id => {
        if (state.loadedUserIds.has(id)) count--;
      });
      return count;
    }
    if (!excludedUserIds.size && !excludedPairKeys.size) return state.socialCards.length;
    return state.socialCards.reduce((total, card) =>
      total + Number(this.shouldKeepGameSocialCard(card, mode, excludedUserIds, excludedPairKeys)), 0);
  }

  private shouldKeepGameSocialCard(
    card: UserGameSocialCard,
    mode: UserGameCardsQueryRequest['mode'],
    excludedUserIds: ReadonlySet<string>,
    excludedPairKeys: ReadonlySet<string>
  ): boolean {
    const userId = card.userId.trim();
    if (excludedUserIds.has(userId)) {
      return false;
    }
    if (mode === 'single' || mode === 'friends-in-common') {
      return true;
    }
    const pairKey = this.socialPairKey(card);
    return !pairKey || !excludedPairKeys.has(pairKey);
  }

  private socialPairKey(card: UserGameSocialCard): string | null {
    const firstUserId = card.userId.trim();
    const secondUserId = card.secondaryUserId?.trim() || card.bridgeUserId?.trim() || '';
    if (!firstUserId || !secondUserId || firstUserId === secondUserId) {
      return null;
    }
    return [firstUserId, secondUserId]
      .sort((left, right) => left.localeCompare(right))
      .join(':');
  }

  private ensureUserGameCardsStackState(userId: string): UserGameCardsStackState {
    const existing = this.userGameCardsStackStateByUserId.get(userId);
    if (existing) return existing;
    const next: UserGameCardsStackState = {
      filterCount: null,
      cardUserIds: [],
      socialCards: [],
      seenCardUserIds: new Set(),
      seenSocialCardIds: new Set(),
      loadedUserIds: new Set(),
      socialByKey: new Map(),
      nextCursor: null,
      requestInFlight: false
    };
    this.userGameCardsStackStateByUserId.set(userId, next);
    return next;
  }

  private normalizeIds(values: readonly string[] | null | undefined): string[] {
    return Array.from(new Set(
      (values ?? [])
        .map(value => `${value ?? ''}`.trim())
        .filter(value => value.length > 0)
    ));
  }

  private startUserRatesOutboxSyncLoop(): void {
    const flush = () => { void this.flushUserRatesOutboxBatch(); };
    const interval = setInterval(flush, GameService.USER_RATES_OUTBOX_SYNC_INTERVAL_MS);
    const initial = setTimeout(flush, 0);
    inject(DestroyRef).onDestroy(() => {
      clearTimeout(initial);
      clearInterval(interval);
      if (this.userRatesOutboxSyncKickTimer) clearTimeout(this.userRatesOutboxSyncKickTimer);
    });
  }

  private scheduleUserRatesOutboxFlushFromNow(): void {
    if (this.userRatesOutboxSyncKickTimer) {
      clearTimeout(this.userRatesOutboxSyncKickTimer);
      this.userRatesOutboxSyncKickTimer = null;
    }
    this.userRatesOutboxSyncKickTimer = setTimeout(() => {
      this.userRatesOutboxSyncKickTimer = null;
      void this.flushUserRatesOutboxBatch();
    }, GameService.USER_RATES_OUTBOX_SYNC_INTERVAL_MS);
  }

  private async flushUserRatesOutboxBatch(): Promise<void> {
    if (this.userRatesOutboxSyncInFlight) {
      return;
    }
    this.userRatesOutboxSyncInFlight = true;
    try {
      await this.rateOutboxService.flushPendingUserRatesOutboxBatch(
        GameService.USER_RATES_OUTBOX_SYNC_BATCH_SIZE
      );
    } finally {
      this.userRatesOutboxSyncInFlight = false;
    }
  }

  private setLoadStatus(contextKey: string, status: LoadStatus, message?: string): void {
    this.runtimeStore.setStatus(contextKey, status, message);
  }

}
