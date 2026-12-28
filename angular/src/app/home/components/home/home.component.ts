import { isMobileViewport } from '@fssrepository/myscoutee-components/foundation';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { ActivityUtils } from '../../../shared/core/base/activity-utils';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import { CommunityServicesHomeComponent } from '../community-services-home/community-services-home.component';
import { CommunityAnnouncementsComponent } from '../../../shared/ui/components/community-announcements/community-announcements.component';
import { WorkHomeComponent } from '../work-home/work-home.component';
import { GroupWorkspaceContextService } from '../../../shared/core/base/services/groups/group-workspace-context.service';
import {
  AppMenuComponent,
  PopupComponent,
  type PopupModel,
  type RatingSnapshot,
  DialogStore,
  type AppMenuItem,
  type AppMenuItemSelectEvent,
  type AppMenuPalette,
  type CardProfileViewData,
  type ListQuery,
  type PageResult,
  type PairCardData,
  type AppMenuRateConfig,
  type SingleCardData,
  type SmartListConfig,
  type SmartListLoadPage,
  type SmartListStateChange,
  PairCardComponent,
  SingleCardComponent,
  SmartListComponent,
  I18nPipe
} from '@fssrepository/myscoutee-components';
import { ratingCriteriaFor } from '../../../shared/core/contracts/affinity/rating-snapshot';
import { backendUnavailable } from '@fssrepository/myscoutee-base/app/shared/core/common/backend-connectivity';
import {
  WritableSignal,
  computed,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  HostListener,
  OnDestroy,
  ViewChild,
  effect,
  signal,
  inject
} from '@angular/core';
import {
  CommonModule
} from '@angular/common';
import {
  MatIconModule
} from '@angular/material/icon';
import {
  from
} from 'rxjs';
import {
  ActivitiesPopupStore, eventChatHeaderStateFromChat, eventChatPopupRequestFromChat
} from '../../../shared/ui/context/stores/activity/activities-popup.store';
import {
  WorkspaceProfileStore
} from '../../../shared/ui/context/stores/profile/workspace-profile.store';
import { HomeHeaderComponent } from '@fssrepository/myscoutee-base/app/home/components/home-header/home-header.component';

import {
  APP_STATIC_DATA
} from '../../../shared/core/common/app-static-data';

import { EventChatsService } from '../../../shared/core/base/services/chat/event-chats.service';
import { GameService } from '../../../shared/core/base/services/accounts/game.service';
import { WorkspaceUsersService } from '../../../shared/core/base/services/accounts/workspace-users.service';
import { DEFAULT_GAME_SETTINGS, type UserGameSettings } from '../../../shared/core/contracts/accounts/workspace-user.interface';
import type { UserDto, UserGameMode, UserGameSocialCard } from '../../../shared/core';
import {
  HomeGameFilterPopupComponent
} from '../home-game-filter-popup/home-game-filter-popup.component';

import {
  GameFilterForm,
  GameFilterOptionGroup,
  GameUserFacet,
  HomeGameFilterPopupContext,
  cloneGameFilter,
  createInitialGameFilter,
  getGameUserFacet,
  resolvePersonalityTraitId,
  getGameUserInterests,
  getGameUserValues,
  isGameFilterActive,
  countGameFilterSelections,
  normalizeGameFilter,
  parseGameHeightCm
} from '../../shared/home-game-filter.shared';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';
import { AppRuntimeStore } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/app/app-runtime.store';

type LocalPopup = 'filter' | 'game' | null;

interface LeavingGameCardState {
  candidate: UserDto;
  imageUrl: string | null;
  imageCount: number;
  imageIndex: number;
  initials: string;
  rating: number;
}

interface PairModeRoundState {
  woman: UserDto | null;
  man: UserDto | null;
  socialCard?: UserGameSocialCard;
}

interface HomeSmartListFilters {
  activeUserId: string;
  mode: UserGameMode;
  filterKey: string;
}

interface HomeSingleSmartListRow {
  id: string;
  mode: 'single';
  candidate: UserDto;
  socialCard?: UserGameSocialCard;
}

interface HomePairSmartListRow {
  id: string;
  mode: 'pair';
  round: PairModeRoundState;
}

type HomeSmartListRow = HomeSingleSmartListRow | HomePairSmartListRow;

interface HomeModeOption {
  key: UserGameMode;
  label: string;
  icon: string;
}

type HomeHeaderMenuContext =
  | { action: 'mode'; mode: UserGameMode }
  | { action: 'game' }
  | { action: 'filter' }
  | { action: 'chat' }
  | { action: 'history' };

const PROFILE_DETAIL_LABEL_KEYS: Record<string, string> = {
  name: 'profile.name',
  city: 'profile.city',
  birthday: 'profile.birthday',
  height: 'profile.height',
  physique: 'profile.physique',
  languages: 'profile.languages',
  horoscope: 'profile.horoscope',
  gender: 'profile.gender',
  interest: 'profile.details.interest',
  drinking: 'profile.details.drinking',
  smoking: 'profile.details.smoking',
  workout: 'profile.details.workout',
  pets: 'profile.details.pets',
  'family plans': 'profile.details.familyPlans',
  children: 'profile.details.children',
  'love style': 'profile.details.loveStyle',
  'communication style': 'profile.details.communicationStyle',
  'sexual orientation': 'profile.details.sexualOrientation',
  religion: 'profile.details.religion',
  values: 'profile.details.values'
};

const PUBLIC_PROFILE_DETAIL_KEYS = new Set(
  APP_STATIC_DATA.profileDetailGroupTemplates.flatMap(group =>
    group.rows
      .filter(row => row.privacy === 'Public')
      .map(row => row.labelKey.trim().toLowerCase())
  )
);

@Component({
  selector: 'app-home',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CommonModule,

    MatIconModule,
    HomeHeaderComponent,
    AppMenuComponent,
    PopupComponent,
    WorkHomeComponent,
    CommunityAnnouncementsComponent,
    CommunityServicesHomeComponent,
    SmartListComponent,
    SingleCardComponent,
    PairCardComponent,
    HomeGameFilterPopupComponent,
    I18nPipe
  ],
  templateUrl: './home.component.html',
  styleUrls: ['./home.component.scss']
})
export class HomeComponent implements OnDestroy {
  private readonly i18n = inject(I18nService);

  protected readonly workspace = inject(GroupWorkspaceContextService);
  private readonly userProfileStore = inject(WorkspaceUserProfileStore);
  private readonly runtimeStore = inject(AppRuntimeStore);
  private readonly chatsService = inject(EventChatsService);
  private readonly dialogStore = inject(DialogStore);
  private static readonly PAIR_MODE_SPLIT_DEFAULT_PERCENT = 50;
  private static readonly PAIR_MODE_SPLIT_MIN_PERCENT = 0;
  private static readonly PAIR_MODE_SPLIT_MAX_PERCENT = 100;
  private static readonly GAME_STACK_PRELOAD_THRESHOLD = 2;
  private static readonly GAME_STACK_PAGE_SIZE_SINGLE = 10;
  private static readonly GAME_STACK_PAGE_SIZE_PAIR = 10;
  private static readonly GAME_STACK_PHOTO_PRELOAD_TARGET = 12;
  private static readonly GAME_RATING_CONFIRMATION_MS = 120;
  private readonly gameFilterInterestGroups: GameFilterOptionGroup[] = APP_STATIC_DATA.homeGameFilterInterestGroups;
  private readonly gameFilterValuesGroups: GameFilterOptionGroup[] = APP_STATIC_DATA.homeGameFilterValuesGroups;
  protected readonly homeModeOptions: ReadonlyArray<HomeModeOption> = [
    { key: 'single', label: 'preferences', icon: 'person' },
    { key: 'friends-in-common', label: 'friends.in.common', icon: 'diversity_3' },
    { key: 'separated-friends', label: 'inside.network', icon: 'group_add' },
    { key: 'outside-network', label: 'outside.network', icon: 'groups' }
  ];
  private readonly users = signal<UserDto[]>([]);
  protected selectedRating = 0;
  protected readonly selectedHomeMode = signal<UserGameMode>('single');
  protected leftSocialQuery = '';
  protected rightSocialQuery = '';
  protected cardIndex = 0;
  protected isRatingBarBlinking = false;
  protected isCandidateImageLoading = false;
  protected isCandidateImageIndicatorRevealing = false;
  protected leavingGameCard: LeavingGameCardState | null = null;
  protected leavingPairModeWomanCard: LeavingGameCardState | null = null;
  protected leavingPairModeManCard: LeavingGameCardState | null = null;
  protected selectedCandidateImageIndex = 0;
  protected pairModeWomanImageIndex = 0;
  protected pairModeManImageIndex = 0;
  protected pairModeSplitPercent = HomeComponent.PAIR_MODE_SPLIT_DEFAULT_PERCENT;
  protected isPairModeSplitDragging = false;
  protected isPairModeWomanImageLoading = false;
  protected isPairModeManImageLoading = false;
  protected isPairModeWomanImageIndicatorRevealing = false;
  protected isPairModeManImageIndicatorRevealing = false;
  protected gameStackCardsLoaded = 0;
  protected gameInitialCardsLoadPending = false;
  protected candidateImageZoom = 1;
  protected candidateImagePanX = 0;
  protected candidateImagePanY = 0;
  protected localPopup: LocalPopup = null;
  protected readonly activeUserId = signal('');
  private readonly gameFilter: WritableSignal<GameFilterForm>;
  protected gameFilterPopupContext: HomeGameFilterPopupContext | null = null;
  protected isGameFilterSaving = false;
  private readonly failedCandidateImageUrls = new Set<string>();
  private readonly preloadedGameImageUrls = new Set<string>();
  private readonly pendingGameImageUrls = new Set<string>();
  private ratingBarBlinkTimeout: ReturnType<typeof setTimeout> | null = null;
  private ratingAdvanceTimer: ReturnType<typeof setTimeout> | null = null;
  private candidateImageIndicatorRevealTimer: ReturnType<typeof setTimeout> | null = null;
  private candidateImageLoadingPulseTimer: ReturnType<typeof setTimeout> | null = null;
  private pairModeWomanImageIndicatorRevealTimer: ReturnType<typeof setTimeout> | null = null;
  private pairModeManImageIndicatorRevealTimer: ReturnType<typeof setTimeout> | null = null;
  private pairModeWomanImageLoadingPulseTimer: ReturnType<typeof setTimeout> | null = null;
  private pairModeManImageLoadingPulseTimer: ReturnType<typeof setTimeout> | null = null;
  private gameCardLeaveTimer: ReturnType<typeof setTimeout> | null = null;
  private gameStackPaginationKey = '';
  private gameStackPaginating = false;
  private gameStackExhausted = false;
  private homeSmartListQueryKey = '';
  private homeSmartListRefreshRevision = 0;
  private unregisterExplanationContext: (() => void) | null = null;
  private inFlightServiceCardStackReloadKey: string | null = null;
  private queuedServiceCardStackReloadKey: string | null = null;
  private initialServiceCardStackLoadPromise: Promise<void> | null = null;
  private isCandidateImageDragging = false;
  private candidateDragOffsetX = 0;
  private candidateDragOffsetY = 0;
  private activeTouchId: number | null = null;
  private pairModeSplitPointerId: number | null = null;
  private pairModeSplitBounds: { left: number; width: number } | null = null;
  private readonly awaitingUserBootstrapRef = signal(false);
  private awaitingUserByIdLoadingSeen = false;
  private lastHandledActiveUserId = '';
  private lastHandledProfileSavedRevision = 0;

  @ViewChild('homeSmartList')
  private homeSmartList?: SmartListComponent<HomeSmartListRow, HomeSmartListFilters>;

  protected readonly homeSmartListQueryReady = signal(false);
  protected homeSmartListQuery: Partial<ListQuery<HomeSmartListFilters>> = {};
  protected readonly homeSmartListConfig: SmartListConfig<HomeSmartListRow, HomeSmartListFilters> = {
    pageSize: HomeComponent.GAME_STACK_PAGE_SIZE_SINGLE,
    mobilePageSizeCap: null,
    showBackgroundLoadingProgress: true,
    headerProgress: {
      enabled: true,
      state: () => this.runtimeStore.isDataSourceAvailable() ? 'active' : 'inactive'
    },
    trackBy: (_index, row) => row.id,
    emptyLabel: () => this.noCandidateTitle,
    emptyDescription: () => this.noCandidateDescription,
    pagination: {
      mode: 'rating-stars',
      ratingBarConfig: row => row ? { ...this.gameRatingBarConfig, criteriaDefinition: ratingCriteriaFor(row.mode === 'pair' ? 'dating-pair' : 'dating'), subjectKey: `${this.activeUserId()}:${row.id}` } : null,
      ratingBarValue: () => this.selectedRating,
      onRatingSelect: (row, score, _query, snapshot) => this.onHomeSmartListRatingSelect(row, score, snapshot)
    }
  };
  protected readonly homeSmartListLoadPage: SmartListLoadPage<HomeSmartListRow, HomeSmartListFilters>
    = query => from(this.loadHomeSmartListPage(query));

  protected get isPairMode(): boolean {
    return this.isOutsideNetworkMode || this.isSeparatedFriendsMode;
  }

  protected get isOutsideNetworkMode(): boolean {
    return this.selectedHomeMode() === 'outside-network';
  }

  protected get isSeparatedFriendsMode(): boolean {
    return this.selectedHomeMode() === 'separated-friends';
  }

  protected get isFriendsInCommonMode(): boolean {
    return this.selectedHomeMode() === 'friends-in-common';
  }

  constructor(
    private readonly cdr: ChangeDetectorRef,
    private readonly activitiesStore: ActivitiesPopupStore,
    private readonly profileStore: WorkspaceProfileStore,
    private readonly explanationGuide: ExplanationGuideService,
    private readonly gameService: GameService,
    private readonly usersService: WorkspaceUsersService
  ) {
    this.users.set(this.gameService.getGameCardsUsersSnapshot() as UserDto[]);
    this.unregisterExplanationContext = this.explanationGuide.registerContext('home.game');
    this.activeUserId.set(this.getActiveUserId());
    this.socialCards.set(this.gameService.peekUserGameCardsStackSnapshot(this.activeUserId()).socialCards);
    const initialFilter = createInitialGameFilter(this.activeUser());
    this.gameFilter = signal(cloneGameFilter(initialFilter));
    if (this.activeUserId()) {
      this.lastHandledActiveUserId = this.activeUserId();
      this.handleActiveUserChanged(this.activeUserId());
    } else {
      this.syncHomeSmartListQuery();
      this.homeSmartListQueryReady.set(true);
    }
    const activeUserIdSignal = this.userProfileStore.activeUserId;
    const profileSavedSignal = this.userProfileStore.profileSaved;
    this.lastHandledProfileSavedRevision = profileSavedSignal()?.revision ?? 0;
    const userByIdLoadState = this.usersService.profileExtLoadState;
    effect(() => {
      const targetUserId = activeUserIdSignal().trim();
      if (!targetUserId || targetUserId === this.lastHandledActiveUserId) {
        return;
      }
      this.lastHandledActiveUserId = targetUserId;
      this.handleActiveUserChanged(targetUserId);
    });
    effect(() => {
      const profileSaved = profileSavedSignal();
      if (!profileSaved || profileSaved.revision === this.lastHandledProfileSavedRevision) {
        return;
      }
      this.lastHandledProfileSavedRevision = profileSaved.revision;
      this.reloadHomeSmartListAfterProfileSave();
    });
    effect(() => {
      if (!this.awaitingUserBootstrapRef()) {
        return;
      }
      const status = userByIdLoadState().status;
      const activeProfile = this.userProfileStore.activeUserProfile();
      const alreadyLoaded = activeProfile?.id === this.activeUserId();
      if (status === 'loading') {
        this.awaitingUserByIdLoadingSeen = true;
        return;
      }
      const terminalStatus = status === 'success' || status === 'error' || status === 'timeout';
      if (status === 'idle' && !alreadyLoaded) {
        return;
      }
      if (!this.awaitingUserByIdLoadingSeen && !alreadyLoaded && !terminalStatus) {
        return;
      }
      if (activeProfile) {
        this.upsertHomeUser(activeProfile);
      }
      const previousReloadKey = this.serviceCardStackReloadKey();
      this.awaitingUserBootstrapRef.set(false);
      this.awaitingUserByIdLoadingSeen = false;
      this.applyFilterPreferencesFromUserProfileStore();
      if (this.gameInitialCardsLoadPending) {
        if (previousReloadKey !== this.serviceCardStackReloadKey()) {
          this.resetServiceCardState();
          this.resetGameStackPaginationState(false);
        }
        this.syncHomeSmartListQuery();
        this.homeSmartListQueryReady.set(true);
      }
      this.cdr.markForCheck();
    });
  }

  ngOnDestroy(): void {
    this.stopPairModeSplitDrag();
    if (this.ratingBarBlinkTimeout) {
      clearTimeout(this.ratingBarBlinkTimeout);
      this.ratingBarBlinkTimeout = null;
    }
    this.clearPendingRatingAdvanceTimer();
    if (this.candidateImageIndicatorRevealTimer) {
      clearTimeout(this.candidateImageIndicatorRevealTimer);
      this.candidateImageIndicatorRevealTimer = null;
    }
    this.clearCandidateImageLoadingPulseTimer();
    this.clearPairModeCandidateImageIndicatorRevealTimer('woman');
    this.clearPairModeCandidateImageIndicatorRevealTimer('man');
    this.clearPairModeCandidateImageLoadingPulseTimer('woman');
    this.clearPairModeCandidateImageLoadingPulseTimer('man');
    if (this.gameCardLeaveTimer) {
      clearTimeout(this.gameCardLeaveTimer);
      this.gameCardLeaveTimer = null;
    }
    this.cancelGameStackPaginationLoad();
    this.unregisterExplanationContext?.();
    this.unregisterExplanationContext = null;
  }

  private readonly activeUser = computed<UserDto>(() => {
    const localUser = this.users().find(user => user.id === this.activeUserId()) ?? this.users()[0] ?? null;
    const contextUser = this.userProfileStore.activeUserProfile();
    if (!localUser) {
      return contextUser ? this.toHomeUser(contextUser) : this.createFallbackActiveUser();
    }
    if (!contextUser || contextUser.id !== localUser.id) {
      return localUser;
    }
    return this.mergeActiveUserFromContext(localUser, contextUser);
  });

  protected get isAccountReactivationPending(): boolean {
    return this.profileStore.deletedAccountReactivationPending();
  }

  protected get homeHeaderControlsReady(): boolean {
    return !this.isAccountReactivationPending
      && this.memberActionsAvailable
      && this.isAvatarProfileSettled;
  }

  protected get canOpenHistory(): boolean {
    return this.isAvatarProfileSettled;
  }

  protected get isAvatarProfileSettled(): boolean {
    return this.usersService.profileExtLoadState().status === 'success';
  }

  protected get hasAvatarProfileLoadError(): boolean {
    const status = this.usersService.profileExtLoadState().status;
    return status === 'error' || status === 'timeout';
  }

  protected get isBlockedUserStatusPending(): boolean {
    return this.activeUser().profileStatus === 'blocked' && !this.isAvatarProfileSettled;
  }

  protected get isBlockedUser(): boolean {
    return this.avatarLoadedUser?.profileStatus === 'blocked' && this.isAvatarProfileSettled;
  }

  protected get isDataSourceAvailable(): boolean {
    return this.runtimeStore.isDataSourceAvailable();
  }

  protected get memberActionsAvailable(): boolean {
    return this.userProfileStore.activeUserProfile()?.id === this.activeUserId()
      && this.isDataSourceAvailable
      && (this.usersService.localModeEnabled || !backendUnavailable())
      && !this.userProfileStore.activeUserLocationMissing();
  }

  protected get locationRequired(): boolean {
    return this.userProfileStore.activeUserLocationMissing();
  }

  protected get isGameVisibilityPaused(): boolean {
    if (!this.isAvatarProfileSettled || this.isBlockedUser) {
      return false;
    }
    const status = this.resolvedActiveProfileStatus();
    return status === 'inactive'
      || status === 'deleted'
      || (!this.workspace.isCommunity() && status === 'friends only');
  }

  protected get gameVisibilityPausedTitle(): string {
    if (this.resolvedActiveProfileStatus() === 'inactive') {
      return 'profile.inactive.title';
    }
    return 'game.discovery.is.paused';
  }

  protected get gameVisibilityPausedDescription(): string {
    if (this.resolvedActiveProfileStatus() === 'inactive') {
      return 'profile.visibility.public.restore.description';
    }
    return 'profile.visibility.public.required.description';
  }

  private get avatarLoadedUser(): UserDto | null {
    const user = this.userProfileStore.activeUserProfile();
    return user?.id === this.activeUserId() ? user : null;
  }

  private resolvedActiveProfileStatus(): UserDto['profileStatus'] {
    return this.avatarLoadedUser?.profileStatus ?? this.activeUser().profileStatus ?? 'public';
  }

  protected readonly gamePageStatusClass = computed<string>(() => {
    if (!this.isDataSourceAvailable) {
      return 'game-page-status-offline';
    }
    const profileStatus = this.isBlockedUserStatusPending
      ? 'public'
      : (this.avatarLoadedUser?.profileStatus ?? this.activeUser().profileStatus);
    switch (profileStatus) {
      case 'friends only':
        return 'game-page-status-friends';
      case 'inactive':
        return 'game-page-status-inactive';
      case 'blocked':
        return 'game-page-status-blocked';
      case 'public':
      default:
        return 'game-page-status-public';
    }
  });

  protected get candidatePool(): UserDto[] {
    const serviceStack = this.gameService.peekUserGameCardsStackSnapshot(this.activeUserId());
    const hasResolvedServiceStack = serviceStack.cardUserIds.length > 0
      || serviceStack.socialCards.length > 0
      || serviceStack.nextCursor !== null
      || serviceStack.filterCount !== null;
    if (this.isFriendsInCommonMode && hasResolvedServiceStack) {
      const usersById = new Map(this.users().map(user => [user.id, user] as const));
      return this.visibleFriendsInCommonSocialCards(serviceStack.socialCards)
        .map(card => usersById.get(card.userId))
        .filter((user): user is UserDto => !!user);
    }
    if (!this.isPairMode && hasResolvedServiceStack) {
      const usersById = new Map(this.users().map(user => [user.id, user] as const));
      return serviceStack.cardUserIds
        .map(id => usersById.get(id))
        .filter((user): user is UserDto => !!user);
    }
    const excludedUserIds = new Set(this.gameService.queryExcludedGameCardUserIds(this.activeUserId(), this.selectedHomeMode()));
    const metUserIds = this.selectedHomeMode() !== 'single'
      ? null
      : new Set(this.gameService.queryMetUserIds(this.activeUserId()));
    return this.users()
      .filter(user => user.id !== this.activeUserId())
      .filter(user => this.isGameCandidateVisibleForSelectedMode(user))
      .filter(user => !excludedUserIds.has(user.id))
      .filter(user => !metUserIds || !metUserIds.has(user.id))
      .filter(user => this.matchesFilter(user));
  }

  protected get activeCandidate(): UserDto | null {
    const pool = this.candidatePool;
    if (pool.length === 0 || this.cardIndex < 0) {
      return null;
    }
    const visibleCount = Math.min(this.gameStackCardsLoaded, pool.length);
    if (this.cardIndex >= visibleCount) {
      return null;
    }
    return pool[this.cardIndex] ?? null;
  }

  protected get pairModeWomanCandidate(): UserDto | null {
    return this.pairModeCandidateForGender('woman');
  }

  protected get pairModeManCandidate(): UserDto | null {
    return this.pairModeCandidateForGender('man');
  }

  protected get hasPairModeCandidates(): boolean {
    return this.pairModeWomanCandidate !== null && this.pairModeManCandidate !== null;
  }

  protected get pairModeSplitCssValue(): string {
    if (!this.isCompactViewport()) {
      return `${HomeComponent.PAIR_MODE_SPLIT_DEFAULT_PERCENT}%`;
    }
    return `${this.pairModeSplitPercent}%`;
  }

  protected get isPairModeWomanCollapsed(): boolean {
    return this.isCompactViewport() && this.pairModeSplitPercent <= 0.1;
  }

  protected get isPairModeManCollapsed(): boolean {
    return this.isCompactViewport() && this.pairModeSplitPercent >= 99.9;
  }

  protected get hasCandidatesForCurrentMode(): boolean {
    return this.isPairMode ? this.hasPairModeCandidates : this.activeCandidate !== null;
  }

  protected get hasFilteredCandidates(): boolean {
    if (this.isFriendsInCommonMode) {
      return this.socialFriendsInCommonSingleRows().length > 0;
    }
    if (this.isPairMode) {
      return this.socialPairRows().length > 0;
    }
    return this.candidatePool.length > 0;
  }

  protected get filterBadgeCount(): number {
    return countGameFilterSelections(this.gameFilter());
  }

  protected get remainingCandidateCount(): number {
    const overrideTotal = this.gameService.peekUserGameCardsStackSnapshot(this.activeUser().id).filterCount;
    if (this.gameInitialCardsLoadPending) {
      if (overrideTotal === null) {
        return 0;
      }
      return Math.max(0, overrideTotal);
    }
    const fallback = Math.max(0, this.totalRoundsForCurrentMode() - this.cardIndex);
    if (overrideTotal === null) {
      return fallback;
    }
    return Math.max(0, overrideTotal);
  }

  protected get hasRemainingCandidatesForCurrentMode(): boolean {
    return this.remainingCandidateCount > 0;
  }

  protected get isAwaitingMoreGameCards(): boolean {
    return this.gameStackPaginating;
  }

  protected get noCandidateTitle(): string {
    if (!this.usersService.localModeEnabled && (!this.runtimeStore.isOnline() || backendUnavailable())) return this.i18n.translate('network.offline');
    if (this.gameInitialCardsLoadPending || this.isAwaitingMoreGameCards) {
      return 'Loading more cards';
    }
    if (this.hasFilteredCandidates && !this.hasRemainingCandidatesForCurrentMode) {
      return 'No more profiles';
    }
    if (this.hasFilteredCandidates) {
      return 'No cards available';
    }
    return 'No matching profiles';
  }

  protected get noCandidateDescription(): string {
    if (!this.usersService.localModeEnabled && (!this.runtimeStore.isOnline() || backendUnavailable())) {
      return this.i18n.translate('home.offline.description');
    }
    if (this.gameInitialCardsLoadPending || this.isAwaitingMoreGameCards) {
      return 'Preloading the next stack in the background.';
    }
    if (this.hasFilteredCandidates && !this.hasRemainingCandidatesForCurrentMode) {
      return 'You have reached the end of this stack.';
    }
    if (this.hasFilteredCandidates) {
      return 'Change filters to get more cards.';
    }
    return 'Adjust age or profile traits in filter settings.';
  }

  protected get ratingScale(): number[] {
    return Array.from({ length: 10 }, (_, index) => index + 1);
  }

  protected get gameRatingBarConfig(): AppMenuRateConfig {
    return {
      scale: this.ratingScale,
      actionLabel: 'go',
      guideFields: { slider: 'rating-input', action: 'pagination-next' },
      presentation: 'fullscreen',
      blinkOnSelect: false,
      readonly: !this.memberActionsAvailable || this.isBlockedUser,
      animation: this.isRatingBarBlinking ? 'blink' : 'default'
    };
  }

  protected get isFilterActive(): boolean {
    return isGameFilterActive(this.gameFilter(), this.activeUser());
  }

  protected get gameOff(): boolean {
    return this.avatarLoadedUser?.gameSettings?.enabled === false;
  }

  protected get homeCardsPaused(): boolean {
    return this.gameOff || this.avatarLoadedUser?.gameSettings?.newContacts === false;
  }

  protected readonly gameDraft = signal<UserGameSettings>(DEFAULT_GAME_SETTINGS);
  protected readonly draftMode = signal<UserGameMode>('single');
  protected readonly savingGame = signal(false);
  protected readonly gameSaveError = signal(false);

  protected readonly gamePopup = computed<PopupModel>(() => ({
    title: 'game.settings.title', size: 'small', height: 'auto', mobilePresentation: 'compact',
    headerTone: 'accent', bodyLayout: 'overflow', backdropTone: 'dim', closeOnBackdrop: !this.savingGame(),
    headerControls: [{ kind: 'menu', id: 'apply-game', menuKind: 'inline', items: [{
      id: 'apply', icon: 'check', kind: 'action', palette: 'green', disabled: this.savingGame(),
      ariaLabel: 'save', progress: this.savingGame() ? { state: 'loading', shape: 'circle' } : null
    }] }],
    onClose: () => { if (!this.savingGame()) this.closeLocalPopup(); },
    onMenuSelect: () => void this.applyGameSettings()
  }));

  protected readonly gameChoices = computed(() => {
    const draft = this.gameDraft();
    return (['newContacts', 'met', 'excludeAfterSecondMeeting'] as const).map((id): AppMenuItem => ({
      id, label: `game.settings.${id}`, kind: 'toggle', layout: 'pill', showToggleIndicator: true,
      closeOnSelect: false, disabled: this.savingGame() || (id === 'excludeAfterSecondMeeting' && !draft.met),
      checked: draft[id], palette: id === 'newContacts' ? 'violet' : id === 'met' ? 'green' : 'teal'
    }));
  });

  protected toggleGameChoice({ id }: AppMenuItemSelectEvent): void {
    if (this.savingGame() || (id !== 'newContacts' && id !== 'met' && id !== 'excludeAfterSecondMeeting')) return;
    if (id === 'excludeAfterSecondMeeting' && !this.gameDraft().met) return;
    this.gameDraft.update(draft => {
      const next = { ...draft, [id]: !draft[id] };
      next.enabled = next.newContacts || next.met;
      return next;
    });
  }

  private async applyGameSettings(): Promise<void> {
    const user = this.avatarLoadedUser;
    if (!user || this.isGameVisibilityPaused || this.savingGame()) return;
    const draft = this.gameDraft();
    const previous = user.gameSettings ?? DEFAULT_GAME_SETTINGS;
    this.savingGame.set(true);
    this.gameSaveError.set(false);
    try {
      if (previous.enabled !== draft.enabled || previous.newContacts !== draft.newContacts || previous.met !== draft.met
          || previous.excludeAfterSecondMeeting !== draft.excludeAfterSecondMeeting) {
        await this.usersService.saveGameSettings(draft);
      }
      if (this.activeUserId() !== user.id) return;
      this.closeLocalPopup();
      if (draft.enabled && this.draftMode() !== this.selectedHomeMode()) {
        this.selectHomeMode(this.draftMode());
      } else if (draft.newContacts !== previous.newContacts) {
        this.reloadHomeSmartListAfterProfileSave();
      }
    } catch {
      this.gameSaveError.set(true);
    } finally {
      this.savingGame.set(false);
    }
  }

  protected readonly gameModeItems = computed<readonly AppMenuItem<string, HomeHeaderMenuContext>[]>(() => {
    if (this.userProfileStore.datingLite()) return [];
    const mode = this.draftMode();
    const selected = this.homeModeOptions.find(option => option.key === mode);
    return [{
      id: 'home-mode',
      label: selected?.label ?? 'preferences',
      icon: selected?.icon ?? 'person',
      kind: 'select-trigger',
      layout: 'pill',
      palette: this.homeModePalette(mode),
      disabled: !this.gameDraft().enabled || this.savingGame(),
      ariaLabel: 'home.mode.select.aria',
      items: this.homeModeOptions.map(option => ({
        id: `home-mode:${option.key}`,
        label: option.label,
        icon: option.icon,
        kind: 'radio',
        active: option.key === mode,
        checked: option.key === mode,
        palette: this.homeModePalette(option.key),
        surface: 'tinted',
        context: { action: 'mode', mode: option.key }
      }))
    }];
  });

  protected readonly homeHeader = computed(() => {
    this.i18n.revision();
    return this.homeHeaderMenuItems();
  });

  private homeHeaderMenuItems(): readonly AppMenuItem<string, HomeHeaderMenuContext>[] {
    const chat = { ...this.activitiesStore.homeChatItem(), disabled: !this.homeHeaderControlsReady, context: { action: 'chat' } } as const;
    if (this.isBlockedUser) return [{ ...chat, label: 'app.support', ariaLabel: 'app.support' }];
    const items: AppMenuItem<string, HomeHeaderMenuContext>[] = [];
    const game = this.avatarLoadedUser?.gameSettings ?? DEFAULT_GAME_SETTINGS;
    const count = Number(game.newContacts) + Number(game.met) + Number(game.met && game.excludeAfterSecondMeeting);
    items.push({
      id: 'home-game', label: 'game.settings.button', icon: 'settings', kind: 'action',
      layout: 'pill', counterTone: 'alert', palette: 'violet', ariaLabel: 'game.settings.title',
      disabled: this.isGameVisibilityPaused || !this.homeHeaderControlsReady,
      counter: count ? { value: count, max: 99 } : null, context: { action: 'game' }
    });
    if (!this.isGameVisibilityPaused && this.homeSmartListQueryReady()) {
      items.push({
        id: 'home-filter', label: 'home.filters', layout: 'pill', counterTone: 'alert',
        icon: 'filter_alt',
        kind: 'action',
        palette: 'filter',
        disabled: !this.homeHeaderControlsReady || !this.memberActionsAvailable || this.isBlockedUser,
        counter: this.filterBadgeCount > 0 ? { value: this.filterBadgeCount, max: 99 } : null,
        ariaLabel: 'open.profile.filters',
        context: { action: 'filter' }
      });
    }
    items.push({
      ...this.activitiesStore.homeRatingsItem(), id: 'home-history', ariaLabel: 'open.game.history',
      disabled: !this.homeHeaderControlsReady || !this.memberActionsAvailable || !this.canOpenHistory || this.isBlockedUser,
      context: { action: 'history' }
    }, chat);
    return items;
  }

  protected onHomeHeaderMenuSelect(event: AppMenuItemSelectEvent<string, HomeHeaderMenuContext>): void {
    const context = event.context;
    if (!context) {
      return;
    }
    switch (context.action) {
      case 'game':
        if (!this.homeHeaderControlsReady || this.isGameVisibilityPaused) return;
        this.gameDraft.set({ ...(this.avatarLoadedUser?.gameSettings ?? DEFAULT_GAME_SETTINGS) });
        this.draftMode.set(this.selectedHomeMode());
        this.gameSaveError.set(false);
        this.localPopup = 'game';
        return;
      case 'mode':
        this.draftMode.set(context.mode);
        return;
      case 'filter':
        this.openFilter();
        return;
      case 'chat':
        if (this.isBlockedUser) void this.openBlockedUserSupportChat();
        else if (this.memberActionsAvailable) this.activitiesStore.openActivities('chats');
        return;
      case 'history':
        this.openHistory();
        return;
    }
  }

  private homeModePalette(mode: UserGameMode): AppMenuPalette {
    const map: Record<UserGameMode, AppMenuPalette> = {
      single: 'blue',
      'outside-network': 'violet',
      'separated-friends': 'orange',
      'friends-in-common': 'green'
    };
    return map[mode] ?? 'blue';
  }

  private readonly socialCards = signal<readonly UserGameSocialCard[]>([]);
  protected readonly socialQuerySuggestions = computed(() => {
    const left = new Set<string>();
    const right = new Set<string>();
    const users = new Map(this.users().map(user => [user.id, user.name]));
    for (const card of this.socialCardsForCurrentMode(this.socialCards())) {
      const primary = users.get(card.userId);
      const secondary = users.get(card.secondaryUserId ?? card.bridgeUserId ?? '');
      if (primary) {
        left.add(primary);
        right.add(primary);
      }
      if (secondary) {
        right.add(secondary);
      }
      const event = card.eventName?.trim();
      if (event) {
        left.add(event);
        right.add(event);
      }
      if (left.size >= 24 && right.size >= 24) {
        break;
      }
    }
    return { left: [...left].slice(0, 24), right: [...right].slice(0, 24) };
  });

  private homeSingleCard(row: HomeSmartListRow): SingleCardData {
    const candidate = row?.mode === 'single' ? row.candidate : null;
    return {
      rowId: row?.id ?? 'home-single-empty',
      slides: this.homeCandidateSlides(candidate, row?.mode === 'single' ? row.socialCard : undefined),
      guideImageSwitch: true,
      statusBadgeLabel: this.candidateActivityBadge(candidate),
      profileView: candidate
        ? {
            userId: candidate.id,
            label: candidate.name
          }
        : null,
      contextBadge: row?.mode === 'single' ? this.homeSocialContextBadge(row.socialCard) : null,
      presentation: 'fullscreen',
      state: 'default'
    };
  }

  private homePairCard(row: HomeSmartListRow): PairCardData {
    const round = row?.mode === 'pair' ? row.round : null;
    return {
      rowId: row?.id ?? 'home-pair-empty',
      stackClasses: ['activities-rate-profile-stack-pair'],
      guideImageSwitch: true,
      slots: [
        this.homePairCardSlot(
          'woman',
          this.homePairSlotLabel(round?.socialCard, 'left'),
          round?.woman ?? null,
          round?.socialCard
        ),
        this.homePairCardSlot(
          'man',
          this.homePairSlotLabel(round?.socialCard, 'right'),
          round?.man ?? null,
          round?.socialCard
        )
      ],
      presentation: 'fullscreen',
      state: 'default'
    };
  }

  protected onHomeSmartListStateChange(change: SmartListStateChange<HomeSmartListRow, HomeSmartListFilters>): void {
    const cursorChanged = change.cursorIndex !== this.cardIndex;
    this.cardIndex = change.cursorIndex;
    this.gameStackCardsLoaded = change.items.length;
    if (cursorChanged) {
      this.clearPendingRatingAdvanceTimer();
    }
    if (change.loading || change.initialLoading || this.gameInitialCardsLoadPending) {
      return;
    }
    this.maybeStartGameStackPaginationLoad();
  }

  protected openProfileView(profileView: CardProfileViewData): void {
    if (!this.memberActionsAvailable) return;
    this.profileStore.openProfileView(profileView);
  }

  protected setRating(value: number): void {
    if (!this.memberActionsAvailable || this.isBlockedUser) return;
    this.stopPairModeSplitDrag();
    if (this.ratingAdvanceTimer) {
      return;
    }
    const currentCandidate = this.isPairMode
      ? (this.hasPairModeCandidates ? this.pairModeWomanCandidate : null)
      : this.activeCandidate;
    if (!currentCandidate) {
      this.maybeStartGameStackPaginationLoad();
      return;
    }
    if (this.isPairMode) {
      const woman = this.pairModeWomanCandidate;
      const man = this.pairModeManCandidate;
      if (!woman || !man) {
        this.maybeStartGameStackPaginationLoad();
        return;
      }
      this.gameService.recordUserGameCardPairRating(
        this.activeUserId(),
        woman.id,
        man.id,
        value,
        this.isSeparatedFriendsMode ? 'separated-friends' : undefined
      );
    } else {
      const activeSocialCard = this.isFriendsInCommonMode
        ? this.visibleFriendsInCommonSocialCards(
          this.gameService.peekUserGameCardsStackSnapshot(this.activeUserId()).socialCards
        ).find(card => card.userId.trim() === currentCandidate.id)
        : undefined;
      this.gameService.recordUserGameCardRating(
        this.activeUserId(),
        currentCandidate.id,
        value,
        'single',
        activeSocialCard?.socialContext === 'friends-in-common' ? 'friends-in-common' : undefined,
        activeSocialCard?.bridgeUserId,
        activeSocialCard?.bridgeCount
      );
    }
    this.selectedRating = value;
    this.triggerRatingBarBlink();
    this.ratingAdvanceTimer = setTimeout(() => {
      this.ratingAdvanceTimer = null;
      const hasUpcomingRound = this.cardIndex + 1 < this.totalRoundsForCurrentMode();
      if (hasUpcomingRound) {
        if (this.isPairMode) {
          this.startPairModeCardLeaveAnimation(value);
        } else {
          this.startGameCardLeaveAnimation(currentCandidate, value);
        }
      }
      this.cardIndex += 1;
      this.selectedRating = 0;
      this.maybeStartGameStackPaginationLoad();
      this.preloadGameImageWindow();
      this.resetCandidateImageState();
      this.beginCandidateImageLoadingForCurrentSelection(true);
      this.cdr.markForCheck();
    }, HomeComponent.GAME_RATING_CONFIRMATION_MS);
  }

  protected selectHomeMode(mode: UserGameMode): void {
    if (!this.memberActionsAvailable || this.isBlockedUser) {
      return;
    }
    const normalizedMode = this.normalizeHomeMode(mode);
    if (this.selectedHomeMode() === normalizedMode) {
      return;
    }
    this.stopPairModeSplitDrag();
    this.selectedHomeMode.set(normalizedMode);
    this.userProfileStore.clearUserFilterCountOverride(this.activeUserId());
    this.resetServiceCardState();
    this.cardIndex = 0;
    this.leftSocialQuery = '';
    this.rightSocialQuery = '';
    this.resetCandidateImageState();
    this.resetGameStackPaginationState(false);
    this.syncHomeSmartListQuery();
    this.gameInitialCardsLoadPending = true;
    if (this.homeSmartList) {
      this.homeSmartList.reload();
      return;
    }
    void this.reloadServiceCardStack();
  }

  protected onLeftSocialQueryChanged(value: string): void {
    this.leftSocialQuery = value.trimStart();
    this.reloadSocialModeCards();
  }

  protected onRightSocialQueryChanged(value: string): void {
    this.rightSocialQuery = value.trimStart();
    this.reloadSocialModeCards();
  }

  private async openBlockedUserSupportChat(): Promise<void> {
    const user = this.avatarLoadedUser;
    if (!user || !this.memberActionsAvailable || !this.isBlockedUser) {
      return;
    }
    const activeUserId = user.id.trim();
    if (!activeUserId) {
      return;
    }
    const chat = await this.chatsService
      .queryChatById(`c-support-admin-${activeUserId}`)
      .catch(() => null);
    if (!chat) {
      this.dialogStore.openInfo('chat.load.failed', {
        title: 'support.chat.open.error.title'
      });
      return;
    }
    this.activitiesStore.openActivities('chats');
    this.activitiesStore.openEventChat(
      eventChatPopupRequestFromChat(chat),
      eventChatHeaderStateFromChat(chat)
    );
  }

  protected openHistory(): void {
    if (!this.memberActionsAvailable || !this.canOpenHistory || this.isBlockedUser) {
      return;
    }
    const initialRateFilter = this.isPairMode ? 'pair-given' : 'individual-given';
    this.activitiesStore.openActivities(
      'rates',
      undefined,
      initialRateFilter,
      this.isSeparatedFriendsMode || this.isFriendsInCommonMode
    );
  }

  protected closeLocalPopup(): void {
    this.localPopup = null;
    this.gameFilterPopupContext = null;
  }

  protected openFilter(): void {
    if (!this.memberActionsAvailable || this.isBlockedUser) {
      return;
    }
    this.gameFilterPopupContext = this.createGameFilterPopupContext();
    this.localPopup = 'filter';
  }

  protected async onGameFilterPopupClosed(filter: GameFilterForm | null): Promise<void> {
    if (!filter) {
      if (this.isGameFilterSaving) {
        return;
      }
      this.gameFilterPopupContext = null;
      this.localPopup = null;
      return;
    }
    this.gameFilter.set(normalizeGameFilter(filter));
    this.isGameFilterSaving = true;
    this.cdr.markForCheck();
    try {
      await this.usersService.saveUserFilterPreferences(this.activeUserId(), this.gameFilter());
    } finally {
      this.isGameFilterSaving = false;
    }
    this.gameFilterPopupContext = null;
    this.localPopup = null;
    this.userProfileStore.clearUserFilterCountOverride(this.activeUserId());
    this.resetServiceCardState();
    this.cardIndex = 0;
    this.resetCandidateImageState();
    this.resetGameStackPaginationState(false);
    this.syncHomeSmartListQuery();
    this.gameInitialCardsLoadPending = true;
    if (this.homeSmartList) {
      this.homeSmartList.reload();
      return;
    }
    void this.reloadServiceCardStack();
  }

  protected gameCardOverlay(candidate: UserDto, imageIndex: number): { primary: string; secondary: string } | null {
    const safeImageIndex = Math.max(0, imageIndex);
    const cards = this.gameCardOverlayCards(candidate);
    if (safeImageIndex >= cards.length) {
      return null;
    }
    return cards[safeImageIndex] ?? null;
  }

  private gameCardOverlayCards(candidate: UserDto): Array<{ primary: string; secondary: string }> {
    const cards: Array<{ primary: string; secondary: string }> = [];
    const seen = new Set<string>();
    const usedLabels = new Set<string>();
    const pushPair = (primaryLabel: string, secondaryLabel: string): void => {
      const normalizedPrimaryLabel = this.normalizeOverlayLabel(primaryLabel);
      const normalizedSecondaryLabel = this.normalizeOverlayLabel(secondaryLabel);
      if (usedLabels.has(normalizedPrimaryLabel) || usedLabels.has(normalizedSecondaryLabel)) {
        return;
      }
      const primaryValue = this.publicOverlayDetailValue(candidate, primaryLabel);
      const secondaryValue = this.publicOverlayDetailValue(candidate, secondaryLabel);
      if (!primaryValue || !secondaryValue) {
        return;
      }
      const primary = `${primaryLabel} · ${primaryValue}`;
      const secondary = `${secondaryLabel} · ${secondaryValue}`;
      const key = `${primary}::${secondary}`;
      if (seen.has(key)) {
        return;
      }
      seen.add(key);
      usedLabels.add(normalizedPrimaryLabel);
      usedLabels.add(normalizedSecondaryLabel);
      cards.push({ primary, secondary });
    };

    // Match the Activities rate-card pattern: fixed first pair, then prioritized detail pairs.
    pushPair('Name', 'City');
    pushPair('Languages', 'Horoscope');
    pushPair('Workout', 'Pets');
    pushPair('Gender', 'City');
    pushPair('Height', 'Physique');
    pushPair('Drinking', 'Smoking');
    pushPair('Interest', 'Values');
    pushPair('Communication style', 'Love style');
    pushPair('Family plans', 'Children');
    pushPair('Religion', 'Sexual orientation');

    return cards;
  }

  private publicOverlayDetailValue(candidate: UserDto, label: string): string {
    const normalizedLabel = this.normalizeOverlayLabel(label);
    const normalizedKey = this.normalizeOverlayLabel(PROFILE_DETAIL_LABEL_KEYS[normalizedLabel] ?? label);
    if (!PUBLIC_PROFILE_DETAIL_KEYS.has(normalizedKey)) {
      return '';
    }
    const facet = this.userFacet(candidate);
    switch (normalizedKey) {
      case 'profile.name':
        return candidate.name;
      case 'profile.city':
        return candidate.city;
      case 'profile.languages':
        return this.compactList(candidate.languages, 2);
      case 'profile.horoscope':
        return candidate.horoscope;
      case 'profile.gender':
        return candidate.gender === 'woman' ? 'Woman' : 'Man';
      case 'profile.details.workout':
        return facet.workout;
      case 'profile.details.pets':
        return facet.pets;
      case 'profile.height':
        return candidate.height;
      case 'profile.physique':
        return candidate.physique;
      case 'profile.details.drinking':
        return facet.drinking;
      case 'profile.details.smoking':
        return facet.smoking;
      case 'profile.details.interest':
        return this.compactList(this.userInterests(candidate), 2);
      case 'profile.details.values':
        return this.compactList(this.userValues(candidate), 2);
      case 'profile.details.communicationstyle':
        return facet.communicationStyle;
      case 'profile.details.lovestyle':
        return facet.loveStyle;
      case 'profile.details.familyplans':
        return facet.familyPlans;
      case 'profile.details.children':
        return facet.children;
      case 'profile.details.religion':
        return facet.religion;
      case 'profile.details.sexualorientation':
        return facet.sexualOrientation;
      default:
        return '';
    }
  }

  private normalizeOverlayLabel(value: string): string {
    return value.trim().toLowerCase();
  }

  private compactList(values: string[], maxItems: number): string {
    if (values.length === 0) {
      return '';
    }
    const selected = values.slice(0, Math.max(1, maxItems));
    if (values.length <= selected.length) {
      return selected.join(', ');
    }
    return `${selected.join(', ')} +${values.length - selected.length}`;
  }

  protected get candidateImageStack(): string[] {
    return this.activeCandidate ? this.imageStackForCandidate(this.activeCandidate) : [];
  }

  protected get candidateImage(): string | null {
    if (this.candidateImageStack.length === 0) {
      return null;
    }
    const safeIndex = Math.min(this.selectedCandidateImageIndex, this.candidateImageStack.length - 1);
    const imageUrl = this.candidateImageStack[safeIndex] ?? null;
    if (!imageUrl || this.failedCandidateImageUrls.has(imageUrl)) {
      return null;
    }
    return imageUrl;
  }

  protected gameCardIndicatorIndexes(count: number): number[] {
    return Array.from({ length: count }, (_, index) => index);
  }

  protected onCandidateImageAssetReady(imageUrl: string): void {
    if (!imageUrl || imageUrl !== this.candidateImage) {
      return;
    }
    this.markGameImagePreloaded(imageUrl);
    if (this.candidateImageLoadingPulseTimer) {
      return;
    }
    const hadPendingLoad = this.isCandidateImageLoading;
    this.isCandidateImageLoading = false;
    if (hadPendingLoad) {
      this.triggerCandidateImageIndicatorReveal();
    }
  }

  protected onCandidateImageAssetError(imageUrl: string): void {
    this.onCandidateImageAssetReady(imageUrl);
    if (!imageUrl) {
      return;
    }
    this.pendingGameImageUrls.delete(imageUrl);
    this.failedCandidateImageUrls.add(imageUrl);
    const nextAvailableImageIndex = this.candidateImageStack.findIndex(url => !this.failedCandidateImageUrls.has(url));
    if (nextAvailableImageIndex >= 0 && nextAvailableImageIndex !== this.selectedCandidateImageIndex) {
      this.selectCandidateImage(nextAvailableImageIndex);
      return;
    }
    this.cdr.markForCheck();
  }

  protected selectCandidateImage(index: number): void {
    if (index < 0 || index >= this.candidateImageStack.length) {
      return;
    }
    if (index === this.selectedCandidateImageIndex) {
      return;
    }
    this.selectedCandidateImageIndex = index;
    this.candidateImageZoom = 1;
    this.candidateImagePanX = 0;
    this.candidateImagePanY = 0;
    this.isCandidateImageDragging = false;
    this.beginCandidateImageLoadingForCurrentSelection(true);
  }

  protected onCandidateImageWheel(event: WheelEvent): void {
    if (!this.candidateImage) {
      return;
    }
    event.preventDefault();
    const zoomDelta = event.deltaY < 0 ? 0.12 : -0.12;
    this.candidateImageZoom = this.clamp(this.candidateImageZoom + zoomDelta, 1, 3.5);
    this.clampCandidateImagePan();
  }

  protected onCandidateImageMouseDown(event: MouseEvent): void {
    if (this.candidateImageZoom <= 1) {
      return;
    }
    this.isCandidateImageDragging = true;
    this.candidateDragOffsetX = event.clientX - this.candidateImagePanX;
    this.candidateDragOffsetY = event.clientY - this.candidateImagePanY;
  }

  protected onCandidateImageMouseMove(event: MouseEvent): void {
    if (!this.isCandidateImageDragging) {
      return;
    }
    this.candidateImagePanX = event.clientX - this.candidateDragOffsetX;
    this.candidateImagePanY = event.clientY - this.candidateDragOffsetY;
    this.clampCandidateImagePan();
  }

  protected onCandidateImageMouseUp(): void {
    this.isCandidateImageDragging = false;
  }

  protected onCandidateImageTouchStart(event: TouchEvent): void {
    if (this.candidateImageZoom <= 1 || event.touches.length === 0) {
      return;
    }
    const touch = event.touches[0];
    this.activeTouchId = touch.identifier;
    this.isCandidateImageDragging = true;
    this.candidateDragOffsetX = touch.clientX - this.candidateImagePanX;
    this.candidateDragOffsetY = touch.clientY - this.candidateImagePanY;
  }

  protected onCandidateImageTouchMove(event: TouchEvent): void {
    if (!this.isCandidateImageDragging || this.activeTouchId === null) {
      return;
    }
    const touch = Array.from(event.touches).find(item => item.identifier === this.activeTouchId);
    if (!touch) {
      return;
    }
    event.preventDefault();
    this.candidateImagePanX = touch.clientX - this.candidateDragOffsetX;
    this.candidateImagePanY = touch.clientY - this.candidateDragOffsetY;
    this.clampCandidateImagePan();
  }

  protected onCandidateImageTouchEnd(): void {
    this.isCandidateImageDragging = false;
    this.activeTouchId = null;
  }

  protected get candidateInitials(): string {
    return this.activeCandidate ? this.initialsForCandidate(this.activeCandidate) : 'NO';
  }

  protected pairModeCandidateImageStack(candidate: UserDto | null): string[] {
    return candidate ? this.imageStackForCandidate(candidate) : [];
  }

  protected pairModeCandidateImageIndex(gender: UserDto['gender']): number {
    return gender === 'woman' ? this.pairModeWomanImageIndex : this.pairModeManImageIndex;
  }

  protected isPairModeCandidateImageLoading(gender: UserDto['gender']): boolean {
    return gender === 'woman' ? this.isPairModeWomanImageLoading : this.isPairModeManImageLoading;
  }

  protected isPairModeCandidateImageIndicatorRevealing(gender: UserDto['gender']): boolean {
    return gender === 'woman'
      ? this.isPairModeWomanImageIndicatorRevealing
      : this.isPairModeManImageIndicatorRevealing;
  }

  protected pairModeCandidateImage(candidate: UserDto | null, gender: UserDto['gender']): string | null {
    if (!candidate) {
      return null;
    }
    const stack = this.pairModeCandidateImageStack(candidate);
    if (stack.length === 0) {
      return null;
    }
    const safeIndex = Math.min(this.pairModeCandidateImageIndex(gender), stack.length - 1);
    const imageUrl = stack[safeIndex] ?? null;
    if (imageUrl && !this.failedCandidateImageUrls.has(imageUrl)) {
      return imageUrl;
    }
    return stack.find(url => !this.failedCandidateImageUrls.has(url)) ?? null;
  }

  protected selectPairModeCandidateImage(gender: UserDto['gender'], index: number): void {
    const candidate = gender === 'woman' ? this.pairModeWomanCandidate : this.pairModeManCandidate;
    if (!candidate) {
      return;
    }
    const stack = this.pairModeCandidateImageStack(candidate);
    if (index < 0 || index >= stack.length) {
      return;
    }
    if (index === this.pairModeCandidateImageIndex(gender)) {
      return;
    }
    if (gender === 'woman') {
      this.pairModeWomanImageIndex = index;
    } else {
      this.pairModeManImageIndex = index;
    }
    this.beginPairModeCandidateImageLoading(gender, true);
  }

  protected onPairModeCandidateImageReady(candidate: UserDto, gender: UserDto['gender'], imageUrl: string): void {
    if (!this.isPairMode || !imageUrl) {
      return;
    }
    this.markGameImagePreloaded(imageUrl);
    const hasForcedPulseTimer = gender === 'woman'
      ? this.pairModeWomanImageLoadingPulseTimer !== null
      : this.pairModeManImageLoadingPulseTimer !== null;
    if (hasForcedPulseTimer) {
      return;
    }
    const currentImage = this.pairModeCandidateImage(candidate, gender);
    if (imageUrl !== currentImage) {
      return;
    }
    const hadPendingLoad = this.isPairModeCandidateImageLoading(gender);
    const finalizeReady = () => {
      if (!this.isPairMode) {
        return;
      }
      const latestImage = this.pairModeCandidateImage(candidate, gender);
      if (latestImage !== imageUrl) {
        return;
      }
      if (gender === 'woman') {
        this.isPairModeWomanImageLoading = false;
      } else {
        this.isPairModeManImageLoading = false;
      }
      if (hadPendingLoad) {
        this.triggerPairModeCandidateImageIndicatorReveal(gender);
        return;
      }
      this.cdr.markForCheck();
    };
    if (hadPendingLoad) {
      // Keep loading class briefly visible so bounce animation is perceivable.
      setTimeout(() => finalizeReady(), 80);
      return;
    }
    finalizeReady();
  }

  protected onPairModeCandidateImageError(candidate: UserDto, gender: UserDto['gender'], imageUrl: string): void {
    this.onPairModeCandidateImageReady(candidate, gender, imageUrl);
    if (!imageUrl) {
      return;
    }
    this.pendingGameImageUrls.delete(imageUrl);
    this.failedCandidateImageUrls.add(imageUrl);
    const stack = this.pairModeCandidateImageStack(candidate);
    const nextAvailableImageIndex = stack.findIndex(url => !this.failedCandidateImageUrls.has(url));
    if (nextAvailableImageIndex >= 0 && nextAvailableImageIndex !== this.pairModeCandidateImageIndex(gender)) {
      this.selectPairModeCandidateImage(gender, nextAvailableImageIndex);
      return;
    }
    this.cdr.markForCheck();
  }

  protected onPairModeSplitHandlePointerDown(event: PointerEvent, stackElement: HTMLElement): void {
    if (!this.isPairMode || !this.isCompactViewport() || !stackElement) {
      return;
    }
    const bounds = stackElement.getBoundingClientRect();
    if (bounds.width <= 0) {
      return;
    }
    this.pairModeSplitBounds = { left: bounds.left, width: bounds.width };
    this.pairModeSplitPointerId = event.pointerId;
    this.isPairModeSplitDragging = true;
    this.updatePairModeSplitFromClientX(event.clientX);
    if (event.cancelable) {
      event.preventDefault();
    }
    event.stopPropagation();
    const target = event.currentTarget as HTMLElement | null;
    if (target?.setPointerCapture) {
      target.setPointerCapture(event.pointerId);
    }
    this.cdr.markForCheck();
  }

  protected pairModeCandidateInitials(candidate: UserDto | null): string {
    return candidate ? this.initialsForCandidate(candidate) : '∅';
  }

  protected candidateActivityBadge(candidate: UserDto | null): string | null {
    if (!candidate) {
      return null;
    }
    const status = candidate.statusText?.trim();
    if (!status) {
      return null;
    }
    const normalized = status.toLowerCase();
    if (normalized.includes('active') || normalized.includes('akt')) {
      return 'Active recently';
    }
    return status;
  }

  private handleActiveUserChanged(userId: string): void {
    this.stopPairModeSplitDrag();
    this.activeUserId.set(userId);
    this.localPopup = null;
    this.gameFilterPopupContext = null;
    this.resetServiceCardState();
    this.socialCards.set(this.gameService.peekUserGameCardsStackSnapshot(this.activeUserId()).socialCards);
    const initialFilter = createInitialGameFilter(this.activeUser());
    this.gameFilter.set(cloneGameFilter(initialFilter));
    this.applyFilterPreferencesFromUserProfileStore();
    this.homeSmartListQueryReady.set(false);
    this.cardIndex = 0;
    this.resetCandidateImageState();
    this.resetGameStackPaginationState(false);
    this.gameInitialCardsLoadPending = true;
    this.awaitingUserBootstrapRef.set(true);
    this.awaitingUserByIdLoadingSeen = false;
    this.cdr.markForCheck();
  }

  private reloadHomeSmartListAfterProfileSave(): void {
    if (!this.activeUserId()) {
      return;
    }
    this.homeSmartListRefreshRevision += 1;
    this.resetServiceCardState();
    this.cardIndex = 0;
    this.resetCandidateImageState();
    this.resetGameStackPaginationState(false);
    this.syncHomeSmartListQuery();
    this.homeSmartListQueryReady.set(true);
    this.gameInitialCardsLoadPending = true;
    if (this.homeSmartList) {
      this.homeSmartList.reload();
    } else {
      void this.reloadServiceCardStack();
    }
    this.cdr.markForCheck();
  }

  private resetServiceCardState(): void {
    this.clearPendingRatingAdvanceTimer();
    this.gameService.resetUserGameCardsStack(this.activeUserId());
    this.socialCards.set([]);
  }

  private clearPendingRatingAdvanceTimer(): void {
    if (this.ratingAdvanceTimer) {
      clearTimeout(this.ratingAdvanceTimer);
      this.ratingAdvanceTimer = null;
    }
    this.selectedRating = 0;
  }

  private applyFilterPreferencesFromUserProfileStore(): void {
    const next = this.userProfileStore.resolveUserFilterPreferences(this.activeUserId(), createInitialGameFilter(this.activeUser()));
    this.gameFilter.set(normalizeGameFilter(next));
  }

  private gameFilterForRequest(): GameFilterForm | null {
    return this.gameFilter();
  }

  private async reloadServiceCardStack(): Promise<void> {
    if (this.workspace.isWork() || this.workspace.isCommunity()) return;
    if (!this.isAvatarProfileSettled || !this.memberActionsAvailable || this.isGameVisibilityPaused || this.homeCardsPaused) return;
    const reloadKey = this.serviceCardStackReloadKey();
    if (this.gameService.isUserGameCardsStackRequestInFlight(this.activeUserId())) {
      if (this.inFlightServiceCardStackReloadKey !== reloadKey) {
        this.queuedServiceCardStackReloadKey = reloadKey;
      }
      return;
    }
    const requestUserId = this.activeUserId();
    this.inFlightServiceCardStackReloadKey = reloadKey;
    this.queuedServiceCardStackReloadKey = null;
    const shouldReloadSmartList = this.gameInitialCardsLoadPending === false;
    try {
      const serviceStack = await this.gameService.loadInitialUserGameCardsStackPage(
        this.activeUserId(),
        this.gameFilterForRequest(),
        this.gameStackPageSizeForCurrentMode(),
        this.selectedHomeMode(),
        this.leftSocialQuery.trim() || null,
        this.rightSocialQuery.trim() || null
      );
      if (requestUserId !== this.activeUserId() || !this.memberActionsAvailable) {
        return;
      }
      if (reloadKey !== this.serviceCardStackReloadKey()) {
        this.queuedServiceCardStackReloadKey = this.serviceCardStackReloadKey();
        return;
      }
      this.mergeGameStackUsersIntoHomeUsers();
      this.syncGameStackLoadedStateFromSnapshot(serviceStack);
      this.preloadGameImageWindow();
      if (!this.queuedServiceCardStackReloadKey) {
        this.gameInitialCardsLoadPending = false;
      }
      if (shouldReloadSmartList && !this.queuedServiceCardStackReloadKey) {
        this.homeSmartList?.reload();
      }
    } finally {
      this.inFlightServiceCardStackReloadKey = null;
      const queuedReloadKey = requestUserId === this.activeUserId()
        ? this.queuedServiceCardStackReloadKey
        : null;
      if (!queuedReloadKey) {
        this.gameInitialCardsLoadPending = false;
      }
      this.cdr.markForCheck();
      if (queuedReloadKey) {
        this.queuedServiceCardStackReloadKey = null;
        if (queuedReloadKey !== reloadKey) {
          this.resetServiceCardState();
          this.resetGameStackPaginationState(false);
          this.syncHomeSmartListQuery();
        }
        void this.reloadServiceCardStack();
      }
    }
  }

  @HostListener('window:pointermove', ['$event'])
  onWindowPointerMove(event: PointerEvent): void {
    if (!this.isPairModeSplitDragging || this.pairModeSplitPointerId !== event.pointerId) {
      return;
    }
    if (event.cancelable) {
      event.preventDefault();
    }
    this.updatePairModeSplitFromClientX(event.clientX);
  }

  @HostListener('window:pointerup', ['$event'])
  onWindowPointerUp(event: PointerEvent): void {
    if (this.pairModeSplitPointerId !== event.pointerId) {
      return;
    }
    this.stopPairModeSplitDrag();
  }

  @HostListener('window:pointercancel', ['$event'])
  onWindowPointerCancel(event: PointerEvent): void {
    if (this.pairModeSplitPointerId !== event.pointerId) {
      return;
    }
    this.stopPairModeSplitDrag();
  }

  private getActiveUserId(): string {
    const activeUserId = this.userProfileStore.activeUserId().trim();
    if (activeUserId) {
      return activeUserId;
    }
    if (this.users().length === 0) {
      return '';
    }
    return this.users()[0].id;
  }

  private clampCandidateImagePan(): void {
    const bound = (this.candidateImageZoom - 1) * 140;
    this.candidateImagePanX = this.clamp(this.candidateImagePanX, -bound, bound);
    this.candidateImagePanY = this.clamp(this.candidateImagePanY, -bound, bound);
  }

  private updatePairModeSplitFromClientX(clientX: number): void {
    if (!this.pairModeSplitBounds || this.pairModeSplitBounds.width <= 0) {
      return;
    }
    const relative = ((clientX - this.pairModeSplitBounds.left) / this.pairModeSplitBounds.width) * 100;
    this.pairModeSplitPercent = this.clamp(
      relative,
      HomeComponent.PAIR_MODE_SPLIT_MIN_PERCENT,
      HomeComponent.PAIR_MODE_SPLIT_MAX_PERCENT
    );
    this.cdr.markForCheck();
  }

  private stopPairModeSplitDrag(): void {
    if (!this.isPairModeSplitDragging && this.pairModeSplitPointerId === null && this.pairModeSplitBounds === null) {
      return;
    }
    this.isPairModeSplitDragging = false;
    this.pairModeSplitPointerId = null;
    this.pairModeSplitBounds = null;
    this.cdr.markForCheck();
  }

  private isCompactViewport(): boolean {
    return isMobileViewport();
  }

  private clamp(value: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, value));
  }

  private syncHomeSmartListQuery(): void {
    const filterKey = JSON.stringify({
      gameFilter: this.gameFilter(),
      leftSocialQuery: this.leftSocialQuery.trim(),
      rightSocialQuery: this.rightSocialQuery.trim()
    });
    const queryKey = `${this.activeUserId()}|${this.selectedHomeMode()}|${filterKey}`;
    if (this.homeSmartListQueryKey === queryKey) {
      return;
    }
    this.homeSmartListQueryKey = queryKey;
    this.homeSmartListQuery = {
      filters: {
        activeUserId: this.activeUserId(),
        mode: this.selectedHomeMode(),
        filterKey
      }
    };
  }

  private async loadHomeSmartListPage(
    query: ListQuery<HomeSmartListFilters>
  ): Promise<PageResult<HomeSmartListRow>> {
    if (!this.memberActionsAvailable || this.isBlockedUserStatusPending || this.isBlockedUser || this.isGameVisibilityPaused || this.homeCardsPaused) {
      return {
        items: [],
        total: 0,
        nextCursor: null
      };
    }
    if (!query.filters?.activeUserId?.trim()) {
      return {
        items: [],
        total: 0,
        nextCursor: null
      };
    }
    await this.waitForInitialHomeGameStack(query);
    const pageSize = Number.isFinite(query.pageSize)
      ? Math.max(1, Math.trunc(Number(query.pageSize)))
      : this.gameStackPageSizeForCurrentMode();
    // A previous page may have been short before new matching cards appeared.
    const startIndex = query.page > 0 ? (this.homeSmartList?.visibleItemCount() ?? 0) : 0;
    const endIndex = startIndex + pageSize;
    await this.ensureHomeSmartListRowsAvailable(query, endIndex);
    const total = this.totalRoundsForCurrentMode();
    return {
      items: this.homeSmartListRowsPage(startIndex, endIndex).map(row => ({
        ...row,
        cards: computed(() => {
          this.i18n.revision();
          const card = row.mode === 'pair' ? this.homePairCard(row) : this.homeSingleCard(row);
          return {
            default: card,
            active: { ...card, state: 'active' as const },
            leaving: { ...card, state: 'leaving' as const }
          };
        })
      })),
      total,
      nextCursor: endIndex < total ? String(endIndex) : null
    };
  }

  private async waitForInitialHomeGameStack(query: ListQuery<HomeSmartListFilters>): Promise<void> {
    if (this.awaitingUserBootstrapRef() && query.page === 0) {
      while (this.awaitingUserBootstrapRef()) {
        await this.waitForHomeGameStackTick();
      }
    }
    if (query.page > 0 || this.gameInitialCardsLoadPending === false) {
      return;
    }
    await this.ensureInitialServiceCardStackLoaded();
  }

  private async ensureInitialServiceCardStackLoaded(): Promise<void> {
    if (!this.gameInitialCardsLoadPending) {
      return;
    }
    if (!this.initialServiceCardStackLoadPromise) {
      this.initialServiceCardStackLoadPromise = this.reloadServiceCardStack()
        .finally(() => {
          this.initialServiceCardStackLoadPromise = null;
        });
    }
    await this.initialServiceCardStackLoadPromise;
  }

  private waitForHomeGameStackTick(): Promise<void> {
    return new Promise(resolve => {
      setTimeout(() => resolve(), 16);
    });
  }

  private async ensureHomeSmartListRowsAvailable(
    query: ListQuery<HomeSmartListFilters>,
    requiredCount: number
  ): Promise<void> {
    if (!this.memberActionsAvailable || !this.gameService.shouldUseUserGameCardsStack(this.activeUserId())) {
      return;
    }
    let pageRequestAttempted = false;
    while (this.memberActionsAvailable && this.availableServiceRowsCount() < requiredCount) {
      const snapshot = this.gameService.peekUserGameCardsStackSnapshot(this.activeUserId());
      if (snapshot.requestInFlight) {
        await this.waitForHomeGameStackTick();
        continue;
      }
      const forceRequest = snapshot.nextCursor === null
        && !this.hasUnloadedRemainingServiceRows(snapshot);
      // The initial stack already answered page zero; later preloads must query again
      // even without a cursor, because new matching cards may have appeared.
      if (forceRequest && (pageRequestAttempted || (query.page === 0 && snapshot.filterCount !== null))) {
        return;
      }
      const previousCursor = snapshot.nextCursor;
      const previousLoadedCount = this.loadedServiceRowsCount(snapshot);
      const nextSnapshot = await this.gameService.loadNextUserGameCardsStackPage(
        this.activeUserId(),
        this.gameFilterForRequest(),
        this.gameStackPageSizeForCurrentMode(),
        this.selectedHomeMode(),
        this.leftSocialQuery.trim() || null,
        this.rightSocialQuery.trim() || null,
        undefined,
        forceRequest
      );
      pageRequestAttempted = true;
      this.mergeGameStackUsersIntoHomeUsers();
      if (
        nextSnapshot.nextCursor === previousCursor
        && this.loadedServiceRowsCount(nextSnapshot) <= previousLoadedCount
      ) {
        return;
      }
    }
  }

  private loadedServiceRowsCount(serviceStack: {
    cardUserIds: string[];
    socialCards: UserGameSocialCard[];
  }): number {
    if (this.isFriendsInCommonMode) {
      return serviceStack.socialCards.filter(card => card.socialContext === 'friends-in-common').length;
    }
    if (this.isPairMode) {
      return this.socialCardsForCurrentMode(serviceStack.socialCards).length;
    }
    return serviceStack.cardUserIds.length;
  }

  private loadedRemainingServiceRowsCount(serviceStack: {
    filterCount: number | null;
    cardUserIds: string[];
    socialCards: UserGameSocialCard[];
  }): number {
    if (this.isFriendsInCommonMode) {
      return this.visibleFriendsInCommonSocialCards(serviceStack.socialCards).length;
    }
    if (this.isPairMode) {
      const ratedPairKeys = new Set(this.gameService.queryExcludedGameCardPairKeys(this.activeUserId()));
      return this.socialCardsForCurrentMode(serviceStack.socialCards).filter(card => {
        const secondUserId = card.secondaryUserId?.trim() || card.bridgeUserId?.trim() || '';
        return !ratedPairKeys.has(this.sortedHomePairKey(card.userId, secondUserId));
      }).length;
    }
    const excludedUserIds = new Set(this.gameService.queryExcludedGameCardUserIds(this.activeUserId(), this.selectedHomeMode()));
    return serviceStack.cardUserIds.filter(id => !excludedUserIds.has(id.trim())).length;
  }

  private hasUnloadedRemainingServiceRows(serviceStack: {
    filterCount: number | null;
    cardUserIds: string[];
    socialCards: UserGameSocialCard[];
  }): boolean {
    if (serviceStack.filterCount === null) {
      return false;
    }
    return serviceStack.filterCount > this.loadedRemainingServiceRowsCount(serviceStack);
  }

  private availableServiceRowsCount(): number {
    const snapshot = this.gameService.peekUserGameCardsStackSnapshot(this.activeUserId());
    if (this.isFriendsInCommonMode) {
      return snapshot.socialCards.filter(card => card.socialContext === 'friends-in-common').length;
    }
    if (this.isPairMode) {
      return this.socialCardsForCurrentMode(snapshot.socialCards).length;
    }
    return this.isPairMode ? this.pairModeCycleSize() : this.candidatePool.length;
  }

  private homeSmartListRowsPage(startIndex: number, endIndex: number): HomeSmartListRow[] {
    if (this.isFriendsInCommonMode) {
      return this.socialFriendsInCommonSingleRows().slice(startIndex, endIndex);
    }
    if (this.isPairMode) {
      return this.socialPairRows().slice(startIndex, endIndex);
    }
    return this.candidatePool
      .slice(startIndex, endIndex)
      .map(candidate => ({
        id: `single:${candidate.id}`,
        mode: 'single',
        candidate
      }));
  }

  private async onHomeSmartListRatingSelect(row: HomeSmartListRow | null, score: number, ratingSnapshot?: RatingSnapshot): Promise<void> {
    if (!this.memberActionsAvailable || this.isBlockedUser) return;
    if (!row || this.ratingAdvanceTimer) {
      return;
    }
    if (row.mode === 'pair') {
      const woman = row.round.woman;
      const man = row.round.man;
      if (!woman || !man) {
        return;
      }
      this.gameService.recordUserGameCardPairRating(
        this.activeUserId(),
        woman.id,
        man.id,
        score,
        row.round.socialCard?.socialContext === 'separated-friends' ? 'separated-friends' : undefined,
        ratingSnapshot
      );
    } else {
      this.gameService.recordUserGameCardRating(
        this.activeUserId(),
        row.candidate.id,
        score,
        'single',
        row.socialCard?.socialContext === 'friends-in-common' ? 'friends-in-common' : undefined,
        row.socialCard?.bridgeUserId,
        row.socialCard?.bridgeCount,
        ratingSnapshot
      );
    }
    const ratedRowId = row.id;
    this.selectedRating = score;
    this.triggerRatingBarBlink();
    this.ratingAdvanceTimer = setTimeout(() => {
      this.ratingAdvanceTimer = null;
      if (this.homeSmartList?.cursorItem()?.id === ratedRowId) {
        this.selectedRating = 0;
        this.cdr.markForCheck();
      }
    }, HomeComponent.GAME_RATING_CONFIRMATION_MS + 24);
  }

  private homeCandidateSlides(candidate: UserDto | null): SingleCardData['slides'];
  private homeCandidateSlides(candidate: UserDto | null, socialCard: UserGameSocialCard | undefined): SingleCardData['slides'];
  private homeCandidateSlides(
    candidate: UserDto | null,
    socialCard?: UserGameSocialCard
  ): SingleCardData['slides'] {
    if (!candidate) {
      return [{
        imageUrl: '',
        primaryLine: 'No card available',
        secondaryLine: 'Adjust filters to load more profiles',
        placeholderLabel: '∅'
      }];
    }
    const overlays = this.gameCardOverlayCards(candidate);
    const initials = this.initialsForCandidate(candidate);
    return this.imageStackForCandidate(candidate).map((imageUrl, index) => {
      const overlay = overlays[index] ?? overlays[0] ?? null;
      return {
        imageUrl,
        primaryLine: overlay?.primary ?? this.homeCandidatePrimaryLine(candidate, socialCard),
        secondaryLine: this.homeCandidateSecondaryLine(candidate, socialCard, overlay?.secondary),
        placeholderLabel: initials
      };
    });
  }

  private homePairCardSlot(
    gender: UserDto['gender'],
    label: string,
    candidate: UserDto | null,
    socialCard?: UserGameSocialCard
  ): PairCardData['slots'][number] {
    return {
      key: gender,
      label,
      tone: gender,
      slides: this.homeCandidateSlides(candidate, socialCard),
      statusBadgeLabel: this.candidateActivityBadge(candidate),
      profileView: candidate
        ? {
            userId: candidate.id,
            label: candidate.name
          }
        : null
    };
  }

  private socialPairRows(): HomePairSmartListRow[] {
    return this.socialCardsForCurrentMode(this.gameService.peekUserGameCardsStackSnapshot(this.activeUserId()).socialCards)
      .map(card => ({
        id: card.id,
        mode: 'pair' as const,
        round: {
          woman: this.userById(card.userId),
          man: this.userById(card.secondaryUserId ?? ''),
          socialCard: card
        }
      }))
      .filter(row => !!row.round.woman && !!row.round.man);
  }

  private socialFriendsInCommonSingleRows(): HomeSingleSmartListRow[] {
    return this.gameService.peekUserGameCardsStackSnapshot(this.activeUserId()).socialCards
      .filter(card => card.socialContext === 'friends-in-common')
      .flatMap(card => {
        const candidate = this.userById(card.userId);
        return candidate
          ? [{
              id: card.id,
              mode: 'single' as const,
              candidate,
              socialCard: card
            }]
          : [];
      });
  }

  private socialCardsForCurrentMode(cards: readonly UserGameSocialCard[]): UserGameSocialCard[] {
    if (this.isFriendsInCommonMode) {
      return cards.filter(card => card.socialContext === 'friends-in-common');
    }
    if (this.isSeparatedFriendsMode) {
      return cards.filter(card => card.socialContext === 'separated-friends');
    }
    if (this.isOutsideNetworkMode) {
      return cards.filter(card => !card.socialContext);
    }
    return [];
  }

  private visibleFriendsInCommonSocialCards(cards: readonly UserGameSocialCard[]): UserGameSocialCard[] {
    const excludedUserIds = new Set(this.gameService.queryExcludedGameCardUserIds(this.activeUserId(), 'friends-in-common'));
    const byCandidateUserId = new Map<string, UserGameSocialCard>();
    for (const card of cards) {
      if (card.socialContext !== 'friends-in-common') {
        continue;
      }
      const candidateUserId = card.userId.trim();
      if (!candidateUserId || excludedUserIds.has(candidateUserId)) {
        continue;
      }
      const existing = byCandidateUserId.get(candidateUserId);
      if (!existing || (card.bridgeCount ?? 0) > (existing.bridgeCount ?? 0)) {
        byCandidateUserId.set(candidateUserId, card);
      }
    }
    return [...byCandidateUserId.values()];
  }

  private sortedHomePairKey(leftUserId: string, rightUserId: string): string {
    return [leftUserId.trim(), rightUserId.trim()]
      .sort((left, right) => left.localeCompare(right))
      .join(':');
  }

  private isGameCandidateVisibleForSelectedMode(user: UserDto): boolean {
    if (user.gameSettings?.enabled === false || user.gameSettings?.newContacts === false) return false;
    if (this.isSeparatedFriendsMode) {
      return user.profileStatus === 'public' || user.profileStatus === 'friends only';
    }
    return user.profileStatus === 'public';
  }

  private userById(userId: string): UserDto | null {
    return this.users().find(user => user.id === userId) ?? null;
  }

  private homeSocialContextBadge(card: UserGameSocialCard | undefined): SingleCardData['contextBadge'] {
    if (card?.socialContext !== 'friends-in-common') {
      return null;
    }

    const bridgeUser = this.userById(card.bridgeUserId ?? '');
    if (!bridgeUser) {
      return null;
    }

    const bridgeCount = Math.max(0, Math.trunc(Number(card.bridgeCount) || 0));
    return {
      label: bridgeUser.initials || this.initialsForCandidate(bridgeUser),
      imageUrl: this.imageStackForCandidate(bridgeUser)[0] ?? null,
      counterLabel: bridgeCount > 1 ? `+${bridgeCount - 1}` : null,
      title: this.homeSocialContextBadgeTitle(bridgeUser.name, bridgeCount),
      ariaLabel: `View ${bridgeUser.name} profile`,
      profileView: {
        userId: bridgeUser.id,
        label: bridgeUser.name
      }
    };
  }

  private homeSocialContextBadgeTitle(bridgeName: string, bridgeCount: number): string {
    const extraCount = Math.max(0, Math.trunc(Number(bridgeCount) || 0) - 1);
    return extraCount > 0
      ? `Shown via ${bridgeName} and ${extraCount} more`
      : `Shown via ${bridgeName}`;
  }

  private homePairSlotLabel(
    socialCard: UserGameSocialCard | undefined,
    side: 'left' | 'right'
  ): string {
    if (!socialCard) {
      return side === 'left' ? 'Person A' : 'Person B';
    }
    if (socialCard.socialContext === 'friends-in-common') {
      return side === 'left' ? this.i18n.translate('person') : this.i18n.translate('common.friend');
    }
    if (!socialCard.socialContext) {
      return side === 'left' ? 'Person A' : 'Person B';
    }
    return side === 'left' ? this.i18n.translate('home.pair.left.empty') : this.i18n.translate('home.pair.right.empty');
  }

  private homeCandidatePrimaryLine(candidate: UserDto, socialCard?: UserGameSocialCard): string {
    if (socialCard?.socialContext === 'friends-in-common') {
      return `${candidate.name}, ${candidate.age}`;
    }
    return `${candidate.name}, ${candidate.age}`;
  }

  private homeCandidateSecondaryLine(
    candidate: UserDto,
    socialCard: UserGameSocialCard | undefined,
    fallback: string | null | undefined
  ): string {
    if (socialCard?.socialContext === 'friends-in-common') {
      const bridgeName = this.userById(socialCard.bridgeUserId ?? '')?.name ?? 'Shared friend';
      return socialCard.eventName?.trim()
        ? `${bridgeName} · ${socialCard.eventName.trim()}`
        : `${bridgeName} · ${candidate.city}`;
    }
    if (socialCard?.socialContext === 'separated-friends') {
      return socialCard.eventName?.trim() || fallback || candidate.city;
    }
    return fallback || candidate.city;
  }

  private reloadSocialModeCards(): void {
    if (!this.isSeparatedFriendsMode && !this.isFriendsInCommonMode) {
      return;
    }
    this.userProfileStore.clearUserFilterCountOverride(this.activeUserId());
    this.resetServiceCardState();
    this.cardIndex = 0;
    this.resetCandidateImageState();
    this.resetGameStackPaginationState(false);
    this.syncHomeSmartListQuery();
    this.gameInitialCardsLoadPending = true;
    void this.reloadServiceCardStack();
  }

  private normalizeHomeMode(mode: UserGameMode | string | null | undefined): UserGameMode {
    return mode === 'outside-network'
      || mode === 'separated-friends'
      || mode === 'friends-in-common'
      ? mode
      : 'single';
  }

  private resetCandidateImageState(): void {
    this.stopPairModeSplitDrag();
    this.selectedCandidateImageIndex = 0;
    this.pairModeWomanImageIndex = 0;
    this.pairModeManImageIndex = 0;
    this.isPairModeWomanImageLoading = false;
    this.isPairModeManImageLoading = false;
    this.isPairModeWomanImageIndicatorRevealing = false;
    this.isPairModeManImageIndicatorRevealing = false;
    this.candidateImageZoom = 1;
    this.candidateImagePanX = 0;
    this.candidateImagePanY = 0;
    this.isCandidateImageDragging = false;
    this.activeTouchId = null;
    this.clearPairModeCandidateImageIndicatorRevealTimer('woman');
    this.clearPairModeCandidateImageIndicatorRevealTimer('man');
    this.clearCandidateImageLoadingPulseTimer();
    this.clearPairModeCandidateImageLoadingPulseTimer('woman');
    this.clearPairModeCandidateImageLoadingPulseTimer('man');
    this.failedCandidateImageUrls.clear();
  }

  private createGameFilterPopupContext(): HomeGameFilterPopupContext {
    return {
      activeUser: this.activeUser(),
      filter: cloneGameFilter(this.gameFilter()),
      users: this.users(),
      interestOptionGroups: this.gameFilterInterestGroups,
      valueOptionGroups: this.gameFilterValuesGroups
    };
  }

  private matchesFilter(user: UserDto): boolean {
    return this.matchesUserWithFilter(user, this.gameFilter());
  }

  private matchesUserWithFilter(user: UserDto, filter: GameFilterForm): boolean {
    if (user.age < filter.ageMin || user.age > filter.ageMax) {
      return false;
    }
    const userHeight = parseGameHeightCm(user.height);
    if (userHeight !== null && (userHeight < filter.heightMinCm || userHeight > filter.heightMaxCm)) {
      return false;
    }
    if (filter.interests.length > 0) {
      const hasInterestMatch = this.userInterests(user).some(interest => filter.interests.some(selected => selected.trim().toLowerCase() === interest.trim().toLowerCase()));
      if (!hasInterestMatch) {
        return false;
      }
    }
    if (filter.values.length > 0) {
      const hasValuesMatch = this.userValues(user).some(value => filter.values.some(selected => selected.trim().toLowerCase() === value.trim().toLowerCase()));
      if (!hasValuesMatch) {
        return false;
      }
    }
    const facet = this.userFacet(user);
    if (filter.smoking.length > 0 && !filter.smoking.some(value => value.trim().toLowerCase() === facet.smoking)) {
      return false;
    }
    if (filter.drinking.length > 0 && !filter.drinking.some(value => value.trim().toLowerCase() === facet.drinking)) {
      return false;
    }
    if (filter.workout.length > 0 && !filter.workout.some(value => value.trim().toLowerCase() === facet.workout)) {
      return false;
    }
    if (filter.pets.length > 0 && !filter.pets.some(value => value.trim().toLowerCase() === facet.pets)) {
      return false;
    }
    if (filter.familyPlans.length > 0 && !filter.familyPlans.some(value => value.trim().toLowerCase() === facet.familyPlans)) {
      return false;
    }
    if (filter.children.length > 0 && !filter.children.some(value => value.trim().toLowerCase() === facet.children)) {
      return false;
    }
    if (filter.loveStyles.length > 0 && !filter.loveStyles.some(value => value.trim().toLowerCase() === facet.loveStyle)) {
      return false;
    }
    if (filter.communicationStyles.length > 0 && !filter.communicationStyles.some(value => value.trim().toLowerCase() === facet.communicationStyle)) {
      return false;
    }
    if (filter.sexualOrientations.length > 0 && !filter.sexualOrientations.some(value => value.trim().toLowerCase() === facet.sexualOrientation)) {
      return false;
    }
    if (filter.religions.length > 0 && !filter.religions.some(value => value.trim().toLowerCase() === facet.religion)) {
      return false;
    }
    if (filter.physiques.length > 0 && !filter.physiques.some(value => value.trim().toLowerCase() === user.physique?.trim().toLowerCase())) {
      return false;
    }
    if (filter.languages.length > 0) {
      const hasLanguageMatch = user.languages.some(language => filter.languages.some(selected => selected.trim().toLowerCase() === language.trim().toLowerCase()));
      if (!hasLanguageMatch) {
        return false;
      }
    }
    if (filter.genders.length > 0 && !filter.genders.some(value => value.trim().toLowerCase() === facet.gender)) {
      return false;
    }
    if (filter.horoscopes.length > 0 && !filter.horoscopes.some(value => value.trim().toLowerCase() === user.horoscope?.trim().toLowerCase())) {
      return false;
    }
    if (filter.traitLabels.length > 0 && !filter.traitLabels.some(value => (resolvePersonalityTraitId(value) ?? value.trim().toLowerCase()) === (resolvePersonalityTraitId(user.traitLabel) ?? user.traitLabel?.trim().toLowerCase()))) {
      return false;
    }
    return true;
  }

  private userInterests(user: UserDto): string[] {
    return getGameUserInterests(user);
  }

  private userValues(user: UserDto): string[] {
    return getGameUserValues(user);
  }

  private userFacet(user: UserDto): GameUserFacet {
    return getGameUserFacet(user);
  }

  private pairModeCandidateForGender(gender: UserDto['gender']): UserDto | null {
    const visibleCount = Math.min(this.gameStackCardsLoaded, this.pairModeCycleSize());
    if (this.cardIndex < 0 || this.cardIndex >= visibleCount) {
      return null;
    }
    const round = this.pairModeRoundAt(this.cardIndex);
    if (!round) {
      return null;
    }
    return gender === 'woman' ? round.woman : round.man;
  }

  private pairModeCycleSize(): number {
    return this.pairModeRounds().length;
  }

  private pairModeRounds(): PairModeRoundState[] {
    if (this.isPairMode) {
      return this.socialPairRows().map(row => row.round);
    }
    return [];
  }

  private pairModeRoundAt(index: number): PairModeRoundState | null {
    if (index < 0) {
      return null;
    }
    const rounds = this.pairModeRounds();
    if (index >= rounds.length) {
      return null;
    }
    return rounds[index] ?? null;
  }

  private imageStackForCandidate(candidate: UserDto): string[] {
    const explicitImages = (candidate.images ?? []).filter(Boolean);
    if (explicitImages.length > 0) {
      return explicitImages;
    }
    const genderFolder = candidate.gender === 'woman' ? 'women' : 'men';
    const baseSeed = this.hashText(`game-card-image:${candidate.id}:${candidate.gender}`);
    const portraitIndexes: number[] = [];
    for (let offset = 0; offset < 8 && portraitIndexes.length < 3; offset += 1) {
      const portraitIndex = (baseSeed + offset * 17) % 100;
      if (!portraitIndexes.includes(portraitIndex)) {
        portraitIndexes.push(portraitIndex);
      }
    }
    return portraitIndexes.map(index => `https://randomuser.me/api/portraits/${genderFolder}/${index}.jpg`);
  }

  private initialsForCandidate(candidate: UserDto): string {
    const parts = candidate.name.split(' ').filter(Boolean);
    if (parts.length === 0) {
      return 'U';
    }
    if (parts.length === 1) {
      return parts[0].slice(0, 2).toUpperCase();
    }
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }

  private beginCandidateImageLoadingForCurrentSelection(forceLoadingPulse = false): void {
    if (this.isPairMode) {
      this.beginPairModeCandidateImageLoading('woman', forceLoadingPulse);
      this.beginPairModeCandidateImageLoading('man', forceLoadingPulse);
      this.maybeStartGameStackPaginationLoad();
      return;
    }
    if (!this.candidateImage) {
      this.isCandidateImageLoading = false;
      this.isCandidateImageIndicatorRevealing = false;
      this.clearCandidateImageIndicatorRevealTimer();
      this.clearCandidateImageLoadingPulseTimer();
      this.maybeStartGameStackPaginationLoad();
      this.cdr.markForCheck();
      return;
    }
    const activeImage = this.candidateImage;
    const isPreloaded = this.isGameImagePreloaded(activeImage);
    this.isCandidateImageLoading = !isPreloaded;
    this.isCandidateImageIndicatorRevealing = false;
    this.clearCandidateImageIndicatorRevealTimer();
    this.clearCandidateImageLoadingPulseTimer();
    if (forceLoadingPulse && isPreloaded) {
      this.isCandidateImageLoading = true;
      this.candidateImageLoadingPulseTimer = setTimeout(() => {
        this.candidateImageLoadingPulseTimer = null;
        if (this.isPairMode || this.candidateImage !== activeImage) {
          return;
        }
        this.isCandidateImageLoading = false;
        this.isCandidateImageIndicatorRevealing = false;
        this.cdr.markForCheck();
      }, 420);
      this.cdr.markForCheck();
      return;
    }
    if (!this.isCandidateImageLoading) {
      this.triggerCandidateImageIndicatorReveal();
      return;
    }
    this.cdr.markForCheck();
  }

  private triggerCandidateImageIndicatorReveal(): void {
    this.clearCandidateImageIndicatorRevealTimer();
    this.isCandidateImageIndicatorRevealing = false;
    this.cdr.markForCheck();
    const startReveal = () => {
      this.isCandidateImageIndicatorRevealing = true;
      this.cdr.markForCheck();
      this.candidateImageIndicatorRevealTimer = setTimeout(() => {
        this.isCandidateImageIndicatorRevealing = false;
        this.candidateImageIndicatorRevealTimer = null;
        this.cdr.markForCheck();
      }, 320);
    };
    if (typeof globalThis.requestAnimationFrame === 'function') {
      globalThis.requestAnimationFrame(() => startReveal());
      return;
    }
    setTimeout(() => startReveal(), 0);
  }

  private clearCandidateImageIndicatorRevealTimer(): void {
    if (this.candidateImageIndicatorRevealTimer) {
      clearTimeout(this.candidateImageIndicatorRevealTimer);
      this.candidateImageIndicatorRevealTimer = null;
    }
  }

  private clearCandidateImageLoadingPulseTimer(): void {
    if (this.candidateImageLoadingPulseTimer) {
      clearTimeout(this.candidateImageLoadingPulseTimer);
      this.candidateImageLoadingPulseTimer = null;
    }
  }

  private beginPairModeCandidateImageLoading(gender: UserDto['gender'], forceLoadingPulse = false): void {
    const candidate = gender === 'woman' ? this.pairModeWomanCandidate : this.pairModeManCandidate;
    const imageUrl = this.pairModeCandidateImage(candidate, gender);
    if (!imageUrl) {
      if (gender === 'woman') {
        this.isPairModeWomanImageLoading = false;
        this.isPairModeWomanImageIndicatorRevealing = false;
      } else {
        this.isPairModeManImageLoading = false;
        this.isPairModeManImageIndicatorRevealing = false;
      }
      this.clearPairModeCandidateImageIndicatorRevealTimer(gender);
      this.clearPairModeCandidateImageLoadingPulseTimer(gender);
      this.cdr.markForCheck();
      return;
    }
    const isPreloaded = this.isGameImagePreloaded(imageUrl);
    if (gender === 'woman') {
      this.isPairModeWomanImageLoading = !isPreloaded;
      this.isPairModeWomanImageIndicatorRevealing = false;
    } else {
      this.isPairModeManImageLoading = !isPreloaded;
      this.isPairModeManImageIndicatorRevealing = false;
    }
    this.clearPairModeCandidateImageIndicatorRevealTimer(gender);
    this.clearPairModeCandidateImageLoadingPulseTimer(gender);
    if (forceLoadingPulse && isPreloaded) {
      if (gender === 'woman') {
        this.isPairModeWomanImageLoading = true;
        this.pairModeWomanImageLoadingPulseTimer = setTimeout(() => {
          this.pairModeWomanImageLoadingPulseTimer = null;
          if (!this.isPairMode || this.pairModeCandidateImage(this.pairModeWomanCandidate, 'woman') !== imageUrl) {
            return;
          }
          this.isPairModeWomanImageLoading = false;
          this.isPairModeWomanImageIndicatorRevealing = false;
          this.cdr.markForCheck();
        }, 420);
      } else {
        this.isPairModeManImageLoading = true;
        this.pairModeManImageLoadingPulseTimer = setTimeout(() => {
          this.pairModeManImageLoadingPulseTimer = null;
          if (!this.isPairMode || this.pairModeCandidateImage(this.pairModeManCandidate, 'man') !== imageUrl) {
            return;
          }
          this.isPairModeManImageLoading = false;
          this.isPairModeManImageIndicatorRevealing = false;
          this.cdr.markForCheck();
        }, 420);
      }
      this.cdr.markForCheck();
      return;
    }
    if (!this.isPairModeCandidateImageLoading(gender)) {
      this.triggerPairModeCandidateImageIndicatorReveal(gender);
      return;
    }
    this.cdr.markForCheck();
  }

  private triggerPairModeCandidateImageIndicatorReveal(gender: UserDto['gender']): void {
    this.clearPairModeCandidateImageIndicatorRevealTimer(gender);
    if (gender === 'woman') {
      this.isPairModeWomanImageIndicatorRevealing = false;
    } else {
      this.isPairModeManImageIndicatorRevealing = false;
    }
    this.cdr.markForCheck();
    const startReveal = () => {
      if (gender === 'woman') {
        this.isPairModeWomanImageIndicatorRevealing = true;
      } else {
        this.isPairModeManImageIndicatorRevealing = true;
      }
      this.cdr.markForCheck();
      const timer = setTimeout(() => {
        if (gender === 'woman') {
          this.isPairModeWomanImageIndicatorRevealing = false;
          this.pairModeWomanImageIndicatorRevealTimer = null;
        } else {
          this.isPairModeManImageIndicatorRevealing = false;
          this.pairModeManImageIndicatorRevealTimer = null;
        }
        this.cdr.markForCheck();
      }, 320);
      if (gender === 'woman') {
        this.pairModeWomanImageIndicatorRevealTimer = timer;
      } else {
        this.pairModeManImageIndicatorRevealTimer = timer;
      }
    };
    if (typeof globalThis.requestAnimationFrame === 'function') {
      globalThis.requestAnimationFrame(() => startReveal());
      return;
    }
    setTimeout(() => startReveal(), 0);
  }

  private clearPairModeCandidateImageIndicatorRevealTimer(gender: UserDto['gender']): void {
    if (gender === 'woman') {
      if (this.pairModeWomanImageIndicatorRevealTimer) {
        clearTimeout(this.pairModeWomanImageIndicatorRevealTimer);
        this.pairModeWomanImageIndicatorRevealTimer = null;
      }
      return;
    }
    if (this.pairModeManImageIndicatorRevealTimer) {
      clearTimeout(this.pairModeManImageIndicatorRevealTimer);
      this.pairModeManImageIndicatorRevealTimer = null;
    }
  }

  private clearPairModeCandidateImageLoadingPulseTimer(gender: UserDto['gender']): void {
    if (gender === 'woman') {
      if (this.pairModeWomanImageLoadingPulseTimer) {
        clearTimeout(this.pairModeWomanImageLoadingPulseTimer);
        this.pairModeWomanImageLoadingPulseTimer = null;
      }
      return;
    }
    if (this.pairModeManImageLoadingPulseTimer) {
      clearTimeout(this.pairModeManImageLoadingPulseTimer);
      this.pairModeManImageLoadingPulseTimer = null;
    }
  }

  private startGameCardLeaveAnimation(candidate: UserDto, rating: number): void {
    this.leavingPairModeWomanCard = null;
    this.leavingPairModeManCard = null;
    const stack = this.imageStackForCandidate(candidate);
    const safeImageIndex = stack.length === 0 ? 0 : Math.min(this.selectedCandidateImageIndex, stack.length - 1);
    this.leavingGameCard = {
      candidate,
      imageUrl: stack[safeImageIndex] ?? null,
      imageCount: stack.length,
      imageIndex: safeImageIndex,
      initials: this.initialsForCandidate(candidate),
      rating
    };
    if (this.gameCardLeaveTimer) {
      clearTimeout(this.gameCardLeaveTimer);
      this.gameCardLeaveTimer = null;
    }
    this.gameCardLeaveTimer = setTimeout(() => {
      this.leavingGameCard = null;
      this.leavingPairModeWomanCard = null;
      this.leavingPairModeManCard = null;
      this.gameCardLeaveTimer = null;
      this.cdr.markForCheck();
    }, 440);
  }

  private startPairModeCardLeaveAnimation(rating: number): void {
    this.leavingGameCard = null;
    this.leavingPairModeWomanCard = this.buildPairModeLeavingCardState(this.pairModeWomanCandidate, 'woman', rating);
    this.leavingPairModeManCard = this.buildPairModeLeavingCardState(this.pairModeManCandidate, 'man', rating);
    if (!this.leavingPairModeWomanCard && !this.leavingPairModeManCard) {
      return;
    }
    if (this.gameCardLeaveTimer) {
      clearTimeout(this.gameCardLeaveTimer);
      this.gameCardLeaveTimer = null;
    }
    this.gameCardLeaveTimer = setTimeout(() => {
      this.leavingGameCard = null;
      this.leavingPairModeWomanCard = null;
      this.leavingPairModeManCard = null;
      this.gameCardLeaveTimer = null;
      this.cdr.markForCheck();
    }, 440);
  }

  private buildPairModeLeavingCardState(
    candidate: UserDto | null,
    gender: UserDto['gender'],
    rating: number
  ): LeavingGameCardState | null {
    if (!candidate) {
      return null;
    }
    const stack = this.pairModeCandidateImageStack(candidate);
    const selectedImageIndex = gender === 'woman' ? this.pairModeWomanImageIndex : this.pairModeManImageIndex;
    const safeImageIndex = stack.length === 0 ? 0 : Math.min(selectedImageIndex, stack.length - 1);
    return {
      candidate,
      imageUrl: stack[safeImageIndex] ?? null,
      imageCount: stack.length,
      imageIndex: safeImageIndex,
      initials: this.initialsForCandidate(candidate),
      rating
    };
  }

  private triggerRatingBarBlink(): void {
    if (this.ratingBarBlinkTimeout) {
      clearTimeout(this.ratingBarBlinkTimeout);
      this.ratingBarBlinkTimeout = null;
    }
    this.isRatingBarBlinking = false;
    this.cdr.markForCheck();
    const startBlink = () => {
      this.isRatingBarBlinking = true;
      this.cdr.markForCheck();
      this.ratingBarBlinkTimeout = setTimeout(() => {
        this.isRatingBarBlinking = false;
        this.ratingBarBlinkTimeout = null;
        this.cdr.markForCheck();
      }, 420);
    };
    if (typeof globalThis.requestAnimationFrame === 'function') {
      globalThis.requestAnimationFrame(() => startBlink());
      return;
    }
    setTimeout(() => startBlink(), 0);
  }

  private totalRoundsForCurrentMode(): number {
    const serviceStack = this.gameService.peekUserGameCardsStackSnapshot(this.activeUserId());
    if (serviceStack.cardUserIds.length > 0 || serviceStack.socialCards.length > 0 || serviceStack.nextCursor !== null) {
      if (serviceStack.filterCount !== null) {
        return Math.max(
          this.gameStackCardsLoaded,
          Math.max(0, this.cardIndex) + serviceStack.filterCount
        );
      }
      const loadedCount = this.loadedServiceRowsCount(serviceStack);
      return loadedCount + (serviceStack.nextCursor !== null ? 1 : 0);
    }
    return this.candidatePool.length;
  }

  private gameStackPaginationStateKey(): string {
    const filterKey = JSON.stringify({
      gameFilter: this.gameFilter(),
      leftSocialQuery: this.leftSocialQuery.trim(),
      rightSocialQuery: this.rightSocialQuery.trim()
    });
    return `${this.activeUserId()}|${this.selectedHomeMode()}|${filterKey}`;
  }

  private serviceCardStackReloadKey(): string {
    return `${this.gameStackPaginationStateKey()}|${this.homeSmartListRefreshRevision}`;
  }

  private gameStackPageSizeForCurrentMode(): number {
    return this.isPairMode
      ? HomeComponent.GAME_STACK_PAGE_SIZE_PAIR
      : HomeComponent.GAME_STACK_PAGE_SIZE_SINGLE;
  }

  private hasMoreRoundsForCurrentMode(): boolean {
    return this.gameStackCardsLoaded < this.totalRoundsForCurrentMode();
  }

  private resetGameStackPaginationState(loadFirstPageImmediately = true): void {
    this.cancelGameStackPaginationLoad();
    this.gameStackPaginationKey = this.gameStackPaginationStateKey();
    this.gameStackExhausted = false;
    const totalRounds = this.totalRoundsForCurrentMode();
    this.gameStackCardsLoaded = loadFirstPageImmediately
      ? Math.min(totalRounds, this.gameStackPageSizeForCurrentMode())
      : 0;
    this.cardIndex = Math.min(this.cardIndex, this.gameStackCardsLoaded);
    this.cdr.markForCheck();
  }

  private syncGameStackLoadedStateFromSnapshot(serviceStack: {
    cardUserIds: string[];
    socialCards: UserGameSocialCard[];
    nextCursor: string | null;
  }): void {
    this.cancelGameStackPaginationLoad();
    this.gameStackPaginationKey = this.gameStackPaginationStateKey();
    const loadedCount = this.isPairMode || this.isFriendsInCommonMode
      ? this.loadedServiceRowsCount(serviceStack)
      : serviceStack.cardUserIds.length;
    this.gameStackCardsLoaded = loadedCount;
    this.gameStackExhausted = loadedCount <= 0 && serviceStack.nextCursor === null;
    this.cardIndex = Math.min(this.cardIndex, this.gameStackCardsLoaded);
    this.cdr.markForCheck();
  }

  private maybeStartGameStackPaginationLoad(): void {
    const stateKey = this.gameStackPaginationStateKey();
    if (stateKey !== this.gameStackPaginationKey) {
      this.resetGameStackPaginationState();
    }
    if (this.gameStackPaginating) {
      return;
    }
    if (!this.canAttemptGameStackLoad()) {
      this.gameStackExhausted = true;
      return;
    }
    const remainingCards = Math.max(0, this.gameStackCardsLoaded - (this.cardIndex + 1));
    if (remainingCards > HomeComponent.GAME_STACK_PRELOAD_THRESHOLD) {
      return;
    }
    if (this.gameStackExhausted) {
      return;
    }
    if (
      !this.hasMoreRoundsForCurrentMode()
      && !this.gameService.shouldUseUserGameCardsStack(this.activeUserId())
    ) {
      this.gameStackExhausted = true;
      return;
    }
    this.startGameStackPaginationLoad();
  }

  private startGameStackPaginationLoad(): void {
    if (this.gameService.shouldUseUserGameCardsStack(this.activeUserId())) {
      this.startServiceCardPaginationLoad();
      return;
    }
    if (this.gameStackPaginating) {
      return;
    }
    if (!this.canAttemptGameStackLoad()) {
      this.gameStackExhausted = true;
      return;
    }
    if (!this.hasMoreRoundsForCurrentMode()) {
      this.gameStackExhausted = true;
      return;
    }
    this.gameStackPaginating = true;
    const finalizePaginationLoad = () => {
      const totalRounds = this.totalRoundsForCurrentMode();
      const previousLoaded = this.gameStackCardsLoaded;
      this.gameStackCardsLoaded = Math.min(totalRounds, this.gameStackCardsLoaded + this.gameStackPageSizeForCurrentMode());
      const loadedMoreCards = this.gameStackCardsLoaded > previousLoaded;
      this.gameStackExhausted = !loadedMoreCards;
      this.gameStackPaginating = false;
      this.preloadGameImageWindow();
      this.beginCandidateImageLoadingForCurrentSelection(true);
      this.cdr.markForCheck();
    };
    finalizePaginationLoad();
  }

  private startServiceCardPaginationLoad(): void {
    if (this.gameStackPaginating || this.gameService.isUserGameCardsStackRequestInFlight(this.activeUserId())) {
      return;
    }
    const smartList = this.homeSmartList;
    if (!smartList) {
      return;
    }

    this.gameStackPaginating = true;
    void smartList.preloadNextListPage({ force: true }).then(loadedMoreCards => {
      const serviceStack = this.gameService.peekUserGameCardsStackSnapshot(this.activeUserId());
      this.gameStackCardsLoaded = smartList.visibleItemCount();
      this.gameStackExhausted = !loadedMoreCards && serviceStack.nextCursor === null
        && !this.hasUnloadedRemainingServiceRows(serviceStack);
      this.preloadGameImageWindow();
      this.beginCandidateImageLoadingForCurrentSelection(true);
    }).catch(() => {
      this.gameStackExhausted = true;
    }).finally(() => {
      this.gameStackPaginating = false;
      this.cdr.markForCheck();
    });
  }

  private cancelGameStackPaginationLoad(): void {
    this.gameStackPaginating = false;
  }

  private canAttemptGameStackLoad(): boolean {
    if (this.isPairMode) {
      return this.pairModeCycleSize() > 0;
    }
    return this.candidatePool.length > 0;
  }

  private preloadGameImageWindow(): void {
    const totalRounds = this.totalRoundsForCurrentMode();
    if (totalRounds === 0) {
      return;
    }
    let preloadedCount = 0;
    for (let roundIndex = this.cardIndex; roundIndex < totalRounds; roundIndex += 1) {
      const roundCandidates = this.gameCandidatesForRound(roundIndex);
      for (const candidate of roundCandidates) {
        const stack = this.imageStackForCandidate(candidate);
        for (const url of stack) {
          if (!url || this.failedCandidateImageUrls.has(url)) {
            continue;
          }
          if (this.isGameImagePreloaded(url)) {
            continue;
          }
          this.preloadGameImageUrl(url);
          preloadedCount += 1;
          if (preloadedCount >= HomeComponent.GAME_STACK_PHOTO_PRELOAD_TARGET) {
            return;
          }
        }
      }
    }
  }

  private gameCandidatesForRound(roundIndex: number): UserDto[] {
    if (roundIndex < 0) {
      return [];
    }
    if (this.isPairMode) {
      const round = this.pairModeRoundAt(roundIndex);
      if (!round) {
        return [];
      }
      const candidates: UserDto[] = [];
      if (round.woman) {
        candidates.push(round.woman);
      }
      if (round.man) {
        candidates.push(round.man);
      }
      return candidates;
    }
    const candidate = this.candidatePool[roundIndex] ?? null;
    return candidate ? [candidate] : [];
  }

  private preloadGameImageUrl(url: string): void {
    if (!url || this.pendingGameImageUrls.has(url) || this.preloadedGameImageUrls.has(url)) {
      return;
    }
    if (typeof Image === 'undefined') {
      return;
    }
    this.pendingGameImageUrls.add(url);
    const image = new Image();
    image.onload = () => this.markGameImagePreloaded(url);
    image.onerror = () => {
      this.pendingGameImageUrls.delete(url);
    };
    image.src = url;
  }

  private markGameImagePreloaded(url: string): void {
    if (!url) {
      return;
    }
    this.pendingGameImageUrls.delete(url);
    this.preloadedGameImageUrls.add(url);
  }

  private isGameImagePreloaded(url: string | null): boolean {
    return !!url && this.preloadedGameImageUrls.has(url);
  }

  private upsertHomeUser(user: UserDto): void {
    const nextUser = this.toHomeUser(user);
    const existingIndex = this.users().findIndex(item => item.id === nextUser.id);
    if (existingIndex >= 0) {
      this.users.set(this.users().map((item, index) => index === existingIndex ? nextUser : item));
      return;
    }
    this.users.set([nextUser, ...this.users()]);
  }

  private mergeGameStackUsersIntoHomeUsers(): void {
    this.socialCards.set(this.gameService.peekUserGameCardsStackSnapshot(this.activeUserId()).socialCards);
    const snapshotUsers = this.gameService.getGameCardsUsersSnapshot() as UserDto[];
    if (snapshotUsers.length === 0) {
      return;
    }

    const byId = new Map(this.users().map(user => [user.id, user] as const));
    for (const user of snapshotUsers) {
      byId.set(user.id, user);
    }
    this.users.set(Array.from(byId.values()));
  }

  private toHomeUser(user: UserDto): UserDto {
    return {
      ...user,
      languages: [...(user.languages ?? [])],
      images: [...(user.images ?? [])],
      activities: {
        ...ActivityUtils.copyActivityCounts(user.activities),
        adminJobs: user.activities?.adminJobs ?? 0,
        adminMetrics: user.activities?.adminMetrics ?? 0
      }
    };
  }

  private createFallbackActiveUser(): UserDto {
    return {
      id: this.activeUserId() || this.userProfileStore.activeUserId().trim(),
      name: '',
      age: 30,
      birthday: '',
      city: '',
      height: '',
      physique: '',
      languages: [],
      horoscope: '',
      initials: '',
      gender: 'woman',
      statusText: '',
      hostTier: '',
      traitLabel: '',
      completion: 0,
      headline: '',
      about: '',
      affinity: 0,
      locationCoordinates: undefined,
      images: [],
      impressions: undefined,
      profileStatus: 'public',
      activities: {
        game: 0,
        chats: 0,
        invitations: 0,
        events: 0,
        hosting: 0,
        cars: 0,
        accommodation: 0,
        supplies: 0,
        tickets: 0,
        contacts: 0,
        feedback: 0,
        adminJobs: 0,
        adminMetrics: 0
      }
    };
  }

  private mergeActiveUserFromContext(localUser: UserDto, contextUser: UserDto): UserDto {
    return {
      ...localUser,
      name: contextUser.name,
      age: contextUser.age,
      birthday: contextUser.birthday,
      city: contextUser.city,
      height: contextUser.height,
      physique: contextUser.physique,
      languages: [...(contextUser.languages ?? localUser.languages)],
      horoscope: contextUser.horoscope,
      initials: contextUser.initials,
      gender: contextUser.gender,
      statusText: contextUser.statusText,
      hostTier: contextUser.hostTier,
      traitLabel: contextUser.traitLabel,
      completion: contextUser.completion,
      headline: contextUser.headline,
      about: contextUser.about,
      images: [...(contextUser.images ?? localUser.images ?? [])],
      gameSettings: contextUser.gameSettings,
      profileStatus: contextUser.profileStatus,
      activities: {
        game: contextUser.activities?.game ?? localUser.activities.game,
        chats: contextUser.activities?.chats ?? localUser.activities.chats,
        invitations: contextUser.activities?.invitations ?? localUser.activities.invitations,
        events: contextUser.activities?.events ?? localUser.activities.events,
        hosting: contextUser.activities?.hosting ?? localUser.activities.hosting,
        cars: contextUser.activities?.cars ?? localUser.activities.cars ?? 0,
        accommodation: contextUser.activities?.accommodation ?? localUser.activities.accommodation ?? 0,
        supplies: contextUser.activities?.supplies ?? localUser.activities.supplies ?? 0,
        tickets: contextUser.activities?.tickets ?? localUser.activities.tickets ?? 0,
        contacts: contextUser.activities?.contacts ?? localUser.activities.contacts ?? 0,
        feedback: contextUser.activities?.feedback ?? localUser.activities.feedback ?? 0,
        adminJobs: contextUser.activities?.adminJobs ?? localUser.activities.adminJobs ?? 0,
        adminMetrics: contextUser.activities?.adminMetrics ?? localUser.activities.adminMetrics ?? 0
      }
    };
  }

  private hashText(value: string): number {
    let hash = 0;
    for (let index = 0; index < value.length; index += 1) {
      hash = (hash * 31 + value.charCodeAt(index)) % 104729;
    }
    return Math.abs(hash);
  }
}
