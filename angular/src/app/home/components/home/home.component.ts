import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { AppUtils } from '@fssrepository/myscoutee-base/app/shared/core/base/app-utils';
import { getGameUserFacet, matchesGameFilter } from '../../../shared/core/common/game-user-facet';
import { UserProfileState } from '../../../shared/core/common/user-profile-state';
import { ActivityUtils } from '../../../shared/core/base/activity-utils';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import { CommunityAnnouncementsComponent } from '../../../shared/ui/components/community-announcements/community-announcements.component';
import { WorkHomeComponent } from '../work-home/work-home.component';
import { GroupWorkspaceContextService } from '../../../shared/core/base/services/groups/group-workspace-context.service';
import {
  AppMenuComponent,
  PopupComponent,
  PopupPresenceStore,
  type PopupModel,
  type RatingSnapshot,
  DialogStore,
  type AppMenuItem,
  type AppMenuItemSelectEvent,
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
  type GameFilterResult,
  type GameType,
  DEFAULT_GAME_TYPE,
  HomeGameFilterPopupContext,
  homeFilterItem,
  createInitialGameFilter,
  countGameFilterSelections,
  normalizeGameFilter
} from '../../shared/home-game-filter.shared';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';
import { AppRuntimeStore } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/app/app-runtime.store';

type LocalPopup = 'filter' | 'game' | null;

interface PairModeRoundState {
  woman: UserDto;
  man: UserDto;
  socialCard: UserGameSocialCard;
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

type HomeHeaderMenuContext =
  | { action: 'game' }
  | { action: 'filter' }
  | { action: 'chat' }
  | { action: 'history' };

const OVERLAY_PAIRS = [
  ['Name', 'profile.name', 'City', 'profile.city'],
  ['Languages', 'profile.languages', 'Horoscope', 'profile.horoscope'],
  ['Workout', 'profile.details.workout', 'Pets', 'profile.details.pets'],
  ['Gender', 'profile.gender', 'City', 'profile.city'],
  ['Height', 'profile.height', 'Physique', 'profile.physique'],
  ['Drinking', 'profile.details.drinking', 'Smoking', 'profile.details.smoking'],
  ['Interest', 'profile.details.interest', 'Values', 'profile.details.values'],
  ['Communication style', 'profile.details.communicationstyle', 'Love style', 'profile.details.lovestyle'],
  ['Family plans', 'profile.details.familyplans', 'Children', 'profile.details.children'],
  ['Religion', 'profile.details.religion', 'Sexual orientation', 'profile.details.sexualorientation']
] as const;

// Home and the static catalogue can load through each other in production.
// Read the catalogue only when the first profile card needs its public fields.
const publicOverlayPairs = computed(() => {
  const keys = new Set(APP_STATIC_DATA.profileDetailGroupTemplates.flatMap(group =>
    group.rows.filter(row => row.privacy === 'Public').map(row => row.labelKey.trim().toLowerCase())
  ));
  return OVERLAY_PAIRS.filter(([, first, , second]) => keys.has(first) && keys.has(second));
});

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
  protected readonly popupVisible = inject(PopupPresenceStore).visible;
  private readonly i18n = inject(I18nService);

  protected readonly workspace = inject(GroupWorkspaceContextService);
  private readonly userProfileStore = inject(WorkspaceUserProfileStore);
  private readonly runtimeStore = inject(AppRuntimeStore);
  private readonly chatsService = inject(EventChatsService);
  private readonly dialogStore = inject(DialogStore);
  private static readonly GAME_STACK_PRELOAD_THRESHOLD = 2;
  private static readonly GAME_STACK_PAGE_SIZE_SINGLE = 10;
  private static readonly GAME_STACK_PAGE_SIZE_PAIR = 10;
  private static readonly GAME_STACK_PHOTO_PRELOAD_TARGET = 12;
  private static readonly GAME_RATING_CONFIRMATION_MS = 120;
  private readonly usersById = signal(new Map<string, UserDto>());
  private readonly users = computed(() => Array.from(this.usersById().values()));
  protected selectedRating = 0;
  private readonly gameType = signal<GameType>(DEFAULT_GAME_TYPE);
  private readonly selectedHomeMode = computed<UserGameMode>(() => {
    const { pair, friends } = this.gameType();
    return pair ? (friends ? 'separated-friends' : 'outside-network') : (friends ? 'friends-in-common' : 'single');
  });
  private readonly friendUserIds = computed(() => this.gameType().people.map(person => person.userId));
  protected cardIndex = 0;
  protected isRatingBarBlinking = false;
  protected gameStackCardsLoaded = 0;
  protected gameInitialCardsLoadPending = false;
  protected localPopup: LocalPopup = null;
  protected readonly activeUserId = signal('');
  private readonly gameFilter: WritableSignal<GameFilterForm>;
  protected gameFilterPopupContext: HomeGameFilterPopupContext | null = null;
  protected isGameFilterSaving = false;
  private readonly preloadedGameImageUrls = new Set<string>();
  private readonly pendingGameImageUrls = new Set<string>();
  private ratingBarBlinkTimeout: ReturnType<typeof setTimeout> | null = null;
  private ratingAdvanceTimer: ReturnType<typeof setTimeout> | null = null;
  private gameStackPaginationKey = '';
  private paginationLoad: Promise<boolean> | null = null;
  private gameStackExhausted = false;
  private homeSmartListQueryKey = '';
  private homeSmartListRefreshRevision = 0;
  private unregisterExplanationContext: (() => void) | null = null;
  private initialServiceCardStackLoadPromise: Promise<void> | null = null;
  private readonly awaitingUserBootstrapRef = signal(false);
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
    = (query, context) => from(this.loadHomeSmartListPage(query, context?.signal));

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
    this.usersById.set(new Map(this.gameService.getGameCardsUsersSnapshot().map(user => [user.id, user])));
    this.unregisterExplanationContext = this.explanationGuide.registerContext('home.game');
    this.activeUserId.set(this.getActiveUserId());
    this.socialCards.set(this.gameService.peekUserGameCardsStackSnapshot(this.activeUserId()).socialCards);
    this.gameFilter = signal(createInitialGameFilter());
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
      const activeProfile = this.avatarLoadedUser;
      if (status === 'loading' || (status === 'idle' && !activeProfile)) return;
      if (activeProfile) {
        this.upsertHomeUser(activeProfile);
      }
      const previousReloadKey = this.serviceCardStackReloadKey();
      this.awaitingUserBootstrapRef.set(false);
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
    if (this.ratingBarBlinkTimeout) {
      clearTimeout(this.ratingBarBlinkTimeout);
      this.ratingBarBlinkTimeout = null;
    }
    this.clearPendingRatingAdvanceTimer();
    this.paginationLoad = null;
    this.initialServiceCardStackLoadPromise = null;
    this.unregisterExplanationContext?.();
    this.unregisterExplanationContext = null;
  }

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
    return this.resolvedActiveProfileStatus() === 'blocked' && !this.isAvatarProfileSettled;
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
      || (status === 'friends only' && !this.workspace.votingHome());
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
    return this.avatarLoadedUser?.profileStatus ?? this.userById(this.activeUserId())?.profileStatus ?? 'public';
  }

  protected readonly gamePageStatusClass = computed<string>(() => {
    if (!this.isDataSourceAvailable) {
      return 'game-page-status-offline';
    }
    const profileStatus = this.isBlockedUserStatusPending
      ? 'public'
      : this.resolvedActiveProfileStatus();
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
      const usersById = this.usersById();
      return this.visibleFriendsInCommonSocialCards(serviceStack.socialCards)
        .map(card => usersById.get(card.userId))
        .filter((user): user is UserDto => !!user);
    }
    if (!this.isPairMode && hasResolvedServiceStack) {
      const usersById = this.usersById();
      return serviceStack.cardUserIds
        .map(id => usersById.get(id))
        .filter((user): user is UserDto => !!user);
    }
    const excludedUserIds = new Set(this.gameService.queryExcludedGameCardUserIds(this.activeUserId(), this.selectedHomeMode()));
    const metUserIds = this.selectedHomeMode() !== 'single'
      ? null
      : new Set(this.gameService.queryMetUserIds(this.activeUserId()));
    const viewer = this.activeUserId();
    const filter = this.gameFilter();
    const inside = this.isSeparatedFriendsMode;
    return this.users().filter(user => user.id !== viewer && !excludedUserIds.has(user.id)
      && !metUserIds?.has(user.id)
      && (inside ? UserProfileState.isInsideNetworkGameProfile(user) : UserProfileState.isPublicGameProfile(user))
      && matchesGameFilter(user, filter));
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
    const overrideTotal = this.gameService.peekUserGameCardsStackSnapshot(this.activeUserId()).filterCount;
    if (overrideTotal !== null) return Math.max(0, overrideTotal);
    return this.gameInitialCardsLoadPending ? 0 : Math.max(0, this.totalRoundsForCurrentMode() - this.cardIndex);
  }

  protected get hasRemainingCandidatesForCurrentMode(): boolean {
    return this.remainingCandidateCount > 0;
  }

  protected get isAwaitingMoreGameCards(): boolean {
    return this.paginationLoad !== null;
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
      actionLabel: 'save',
      guideFields: { slider: 'rating-input', action: 'pagination-next' },
      presentation: 'fullscreen',
      blinkOnSelect: false,
      readonly: !this.memberActionsAvailable || this.isBlockedUser,
      animation: this.isRatingBarBlinking ? 'blink' : 'default'
    };
  }

  protected get gameOff(): boolean {
    return this.avatarLoadedUser?.gameSettings?.enabled === false;
  }

  protected get homeCardsPaused(): boolean {
    return this.gameOff || this.avatarLoadedUser?.gameSettings?.newContacts === false;
  }

  protected readonly gameDraft = signal<UserGameSettings>(DEFAULT_GAME_SETTINGS);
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
      if (this.avatarLoadedUser?.id !== user.id) return;
      this.closeLocalPopup();
      if (draft.newContacts !== previous.newContacts) {
        this.reloadHomeSmartListAfterProfileSave();
      }
    } catch {
      if (this.avatarLoadedUser?.id === user.id) this.gameSaveError.set(true);
    } finally {
      this.savingGame.set(false);
    }
  }

  protected readonly workGameItem = computed(() => gameMenuItem(
    this.avatarLoadedUser?.gameSettings, this.isGameVisibilityPaused || !this.homeHeaderControlsReady
  ));

  protected readonly homeHeader = computed(() => {
    this.i18n.revision();
    return this.homeHeaderMenuItems();
  });

  private homeHeaderMenuItems(): readonly AppMenuItem<string, HomeHeaderMenuContext>[] {
    const chat = { ...this.activitiesStore.homeChatItem(), disabled: !this.homeHeaderControlsReady, context: { action: 'chat' } } as const;
    if (this.isBlockedUser) return [{ ...chat, label: 'app.support', ariaLabel: 'app.support' }];
    const items: AppMenuItem<string, HomeHeaderMenuContext>[] = [];
    items.push(gameMenuItem(this.avatarLoadedUser?.gameSettings, this.isGameVisibilityPaused || !this.homeHeaderControlsReady));
    if (!this.isGameVisibilityPaused && this.homeSmartListQueryReady()) {
      items.push({
        ...homeFilterItem(this.filterBadgeCount, !this.homeHeaderControlsReady || !this.memberActionsAvailable || this.isBlockedUser),
        ariaLabel: 'open.profile.filters'
      });
    }
    items.push({
      ...this.activitiesStore.homeRatingsItem(), id: 'home-history', ariaLabel: 'open.game.history',
      disabled: !this.homeHeaderControlsReady || !this.memberActionsAvailable || !this.canOpenHistory || this.isBlockedUser,
      context: { action: 'history' }
    }, chat);
    return items;
  }

  protected openGameSettings(): void {
    if (!this.homeHeaderControlsReady || this.isGameVisibilityPaused) return;
    this.gameDraft.set({ ...(this.avatarLoadedUser?.gameSettings ?? DEFAULT_GAME_SETTINGS) });
    this.gameSaveError.set(false);
    this.localPopup = 'game';
  }

  protected onHomeHeaderMenuSelect(event: AppMenuItemSelectEvent<string, HomeHeaderMenuContext>): void {
    const context = event.context;
    if (!context) {
      return;
    }
    switch (context.action) {
      case 'game':
        this.openGameSettings();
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

  private readonly socialCards = signal<readonly UserGameSocialCard[]>([]);
  private homeSingleCard(row: HomeSingleSmartListRow): SingleCardData {
    const candidate = row.candidate;
    return {
      rowId: row.id,
      slides: this.homeCandidateSlides(candidate, row.socialCard),
      guideImageSwitch: true,
      statusBadgeLabel: this.candidateActivityBadge(candidate),
      profileView: { userId: candidate.id, label: candidate.name },
      contextBadge: this.homeSocialContextBadge(row.socialCard),
      presentation: 'fullscreen',
      state: 'default'
    };
  }

  private homePairCard(row: HomePairSmartListRow): PairCardData {
    const round = row.round;
    return {
      rowId: row.id,
      stackClasses: ['activities-rate-profile-stack-pair'],
      guideImageSwitch: true,
      slots: [
        this.homePairCardSlot(
          'woman',
          this.homePairSlotLabel(round.socialCard, 'left'),
          round.woman,
          round.socialCard
        ),
        this.homePairCardSlot(
          'man',
          this.homePairSlotLabel(round.socialCard, 'right'),
          round.man,
          round.socialCard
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
    if (this.avatarLoadedUser?.id !== user.id || !this.memberActionsAvailable || !this.isBlockedUser) return;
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
    this.activitiesStore.openActivities('rates', undefined, initialRateFilter);
  }

  protected closeLocalPopup(): void {
    this.localPopup = null;
    this.gameFilterPopupContext = null;
    this.cdr.markForCheck();
  }

  protected openFilter(): void {
    if (!this.memberActionsAvailable || this.isBlockedUser) {
      return;
    }
    this.gameFilterPopupContext = this.createGameFilterPopupContext();
    this.localPopup = 'filter';
  }

  protected async onGameFilterPopupClosed(filter: GameFilterResult | null): Promise<void> {
    const context = this.gameFilterPopupContext;
    if (this.isGameFilterSaving || !context) return;
    if (!filter) {
      this.closeLocalPopup();
      return;
    }
    const { gameType, ...preferences } = filter;
    const next = normalizeGameFilter(preferences);
    if (!gameType || JSON.stringify(next) !== JSON.stringify(context.filter)) {
      this.isGameFilterSaving = true;
      this.cdr.markForCheck();
      try {
        await this.usersService.saveUserFilterPreferences(this.activeUserId(), next);
      } finally {
        this.isGameFilterSaving = false;
      }
    }
    if (context !== this.gameFilterPopupContext) return;
    this.gameFilter.set(next);
    if (gameType) this.gameType.set(gameType);
    this.closeLocalPopup();
    if (context.work) return;
    this.resetServiceCardState();
    this.cardIndex = 0;
    this.resetGameStackPaginationState(false);
    this.syncHomeSmartListQuery();
    this.gameInitialCardsLoadPending = true;
    if (this.homeSmartList) {
      this.homeSmartList.reload();
      return;
    }
    void this.reloadServiceCardStack();
  }

  private gameCardOverlayCards(candidate: UserDto): Array<{ primary: string; secondary: string }> {
    const cards: Array<{ primary: string; secondary: string }> = [];
    const facet = getGameUserFacet(candidate);
    const values = {
      Name: candidate.name, City: candidate.city, Languages: candidate.languages, Horoscope: candidate.horoscope,
      Workout: facet.workout, Pets: facet.pets, Gender: candidate.gender === 'woman' ? 'Woman' : 'Man',
      Height: candidate.height, Physique: candidate.physique, Drinking: facet.drinking, Smoking: facet.smoking,
      Interest: facet.interests, Values: facet.values, 'Communication style': facet.communicationStyle,
      'Love style': facet.loveStyle, 'Family plans': facet.familyPlans, Children: facet.children,
      Religion: facet.religion, 'Sexual orientation': facet.sexualOrientation
    };
    const used = new Set<string>();
    for (const [first, , second] of publicOverlayPairs()) {
      if (used.has(first) || used.has(second)) continue;
      const primary = this.overlayValue(values[first]);
      const secondary = this.overlayValue(values[second]);
      if (!primary || !secondary) continue;
      cards.push({ primary: `${first} · ${primary}`, secondary: `${second} · ${secondary}` });
      used.add(first);
      used.add(second);
    }
    return cards;
  }

  private overlayValue(value: string | string[]): string {
    if (!Array.isArray(value)) return value;
    const label = value.slice(0, 2).join(', ');
    return value.length > 2 ? `${label} +${value.length - 2}` : label;
  }

  private candidateActivityBadge(candidate: UserDto): string | null {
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
    this.activeUserId.set(userId);
    this.gameType.set(DEFAULT_GAME_TYPE);
    this.localPopup = null;
    this.gameFilterPopupContext = null;
    this.resetServiceCardState();
    this.socialCards.set(this.gameService.peekUserGameCardsStackSnapshot(this.activeUserId()).socialCards);
    this.gameFilter.set(createInitialGameFilter());
    this.applyFilterPreferencesFromUserProfileStore();
    this.homeSmartListQueryReady.set(false);
    this.cardIndex = 0;
    this.resetGameStackPaginationState(false);
    this.gameInitialCardsLoadPending = true;
    this.awaitingUserBootstrapRef.set(true);
    this.cdr.markForCheck();
  }

  private reloadHomeSmartListAfterProfileSave(): void {
    if (!this.activeUserId()) {
      return;
    }
    this.homeSmartListRefreshRevision += 1;
    this.resetServiceCardState();
    this.cardIndex = 0;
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
    this.initialServiceCardStackLoadPromise = null;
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
    const next = this.userProfileStore.resolveUserFilterPreferences(this.activeUserId(), createInitialGameFilter());
    this.gameFilter.set(normalizeGameFilter(next));
  }

  private async reloadServiceCardStack(): Promise<void> {
    if (this.workspace.isWork() || this.workspace.votingHome()) return;
    if (!this.isAvatarProfileSettled || !this.memberActionsAvailable || this.isGameVisibilityPaused || this.homeCardsPaused) return;
    if (this.initialServiceCardStackLoadPromise) return this.initialServiceCardStackLoadPromise;
    const load = this.gameService.loadInitialUserGameCardsStackPage(
      this.activeUserId(),
      this.gameFilter(),
      this.gameStackPageSizeForCurrentMode(),
      this.selectedHomeMode(),
      this.friendUserIds()
    ).then(stack => {
      if (this.initialServiceCardStackLoadPromise !== load || !this.memberActionsAvailable) return;
      this.mergeGameStackUsersIntoHomeUsers();
      this.syncGameStackLoadedStateFromSnapshot(stack);
      this.preloadGameImageWindow();
    }).finally(() => {
      if (this.initialServiceCardStackLoadPromise !== load) return;
      this.initialServiceCardStackLoadPromise = null;
      this.gameInitialCardsLoadPending = false;
      this.cdr.markForCheck();
    });
    this.initialServiceCardStackLoadPromise = load;
    return load;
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

  private readonly gameFilterKey = computed(() => JSON.stringify({
    gameFilter: this.gameFilter(),
    friendUserIds: this.friendUserIds()
  }));

  private syncHomeSmartListQuery(): void {
    const filterKey = this.gameFilterKey();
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
    query: ListQuery<HomeSmartListFilters>,
    signal?: AbortSignal
  ): Promise<PageResult<HomeSmartListRow>> {
    const empty = { items: [], total: 0, nextCursor: null };
    if (!this.memberActionsAvailable || this.isBlockedUserStatusPending || this.isBlockedUser || this.isGameVisibilityPaused || this.homeCardsPaused) return empty;
    if (!query.filters?.activeUserId || query.filters.activeUserId !== this.activeUserId()) return empty;
    const key = this.serviceCardStackReloadKey();
    const cancelled = () => signal?.aborted || key !== this.serviceCardStackReloadKey();
    if (query.page === 0) {
      while (this.awaitingUserBootstrapRef() && !cancelled()) await this.waitForHomeGameStackTick();
      if (this.gameInitialCardsLoadPending && !cancelled()) await this.reloadServiceCardStack();
    }
    if (cancelled()) return empty;
    const pageSize = Number.isFinite(query.pageSize)
      ? Math.max(1, Math.trunc(Number(query.pageSize)))
      : this.gameStackPageSizeForCurrentMode();
    // A previous page may have been short before new matching cards appeared.
    const startIndex = query.page > 0 ? (this.homeSmartList?.visibleItemCount() ?? 0) : 0;
    const endIndex = startIndex + pageSize;
    await this.ensureHomeSmartListRowsAvailable(query, endIndex, cancelled);
    if (cancelled() || !this.memberActionsAvailable) return empty;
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

  private waitForHomeGameStackTick(): Promise<void> {
    return new Promise(resolve => {
      setTimeout(() => resolve(), 16);
    });
  }

  private async ensureHomeSmartListRowsAvailable(
    query: ListQuery<HomeSmartListFilters>,
    requiredCount: number,
    cancelled: () => boolean
  ): Promise<void> {
    if (!this.gameService.shouldUseUserGameCardsStack(this.activeUserId())) {
      return;
    }
    let pageRequestAttempted = false;
    while (!cancelled() && this.memberActionsAvailable && this.availableServiceRowsCount() < requiredCount) {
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
        this.gameFilter(),
        this.gameStackPageSizeForCurrentMode(),
        this.selectedHomeMode(),
        this.friendUserIds(),
        undefined,
        forceRequest
      );
      if (cancelled()) return;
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
    return this.selectedHomeMode() === 'single' ? serviceStack.cardUserIds.length : serviceStack.socialCards.length;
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
      return serviceStack.socialCards.filter(card => {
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
    return this.isPairMode || this.isFriendsInCommonMode
      ? this.loadedServiceRowsCount(this.gameService.peekUserGameCardsStackSnapshot(this.activeUserId()))
      : this.candidatePool.length;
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
      this.gameService.recordUserGameCardPairRating(
        this.activeUserId(),
        woman.id,
        man.id,
        score,
        row.round.socialCard.socialContext === 'separated-friends' ? 'separated-friends' : undefined,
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

  private homeCandidateSlides(candidate: UserDto, socialCard?: UserGameSocialCard): SingleCardData['slides'] {
    const overlays = this.gameCardOverlayCards(candidate);
    const initials = this.initialsForCandidate(candidate);
    return this.imageStackForCandidate(candidate).map((imageUrl, index) => {
      const overlay = overlays[index] ?? overlays[0] ?? null;
      return {
        imageUrl,
        primaryLine: overlay?.primary ?? `${candidate.name}, ${candidate.age}`,
        secondaryLine: this.homeCandidateSecondaryLine(candidate, socialCard, overlay?.secondary),
        placeholderLabel: initials
      };
    });
  }

  private homePairCardSlot(
    gender: UserDto['gender'],
    label: string,
    candidate: UserDto,
    socialCard?: UserGameSocialCard
  ): PairCardData['slots'][number] {
    return {
      key: gender,
      label,
      tone: gender,
      slides: this.homeCandidateSlides(candidate, socialCard),
      statusBadgeLabel: this.candidateActivityBadge(candidate),
      profileView: { userId: candidate.id, label: candidate.name }
    };
  }

  private readonly socialPairRows = computed<HomePairSmartListRow[]>(() => {
    const context = this.isSeparatedFriendsMode ? 'separated-friends' : undefined;
    return this.socialCards().flatMap(card => {
      if (card.socialContext !== context) return [];
      const woman = this.userById(card.userId);
      const man = this.userById(card.secondaryUserId ?? '');
      return woman && man ? [{ id: card.id, mode: 'pair' as const, round: { woman, man, socialCard: card } }] : [];
    });
  });

  private readonly socialFriendsInCommonSingleRows = computed<HomeSingleSmartListRow[]>(() => {
    return this.socialCards()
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
  });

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

  private userById(userId: string): UserDto | null {
    return this.usersById().get(userId) ?? null;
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
      imageUrl: this.imageStackForCandidate(bridgeUser)[0],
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

  private homePairSlotLabel(socialCard: UserGameSocialCard, side: 'left' | 'right'): string {
    if (!socialCard.socialContext) return side === 'left' ? 'Person A' : 'Person B';
    return this.i18n.translate(side === 'left' ? 'home.pair.left.empty' : 'home.pair.right.empty');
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

  private createGameFilterPopupContext(): HomeGameFilterPopupContext {
    return {
      work: this.workspace.isWork(),
      gameType: this.workspace.isWork() || this.userProfileStore.datingLite() ? undefined : this.gameType(),
      filter: this.gameFilter()
    };
  }

  private imageStackForCandidate(candidate: UserDto): string[] {
    const explicitImages = (candidate.images ?? []).filter(Boolean);
    if (explicitImages.length > 0) {
      return explicitImages;
    }
    const genderFolder = candidate.gender === 'woman' ? 'women' : 'men';
    const baseSeed = AppUtils.hashText(`game-card-image:${candidate.id}:${candidate.gender}`);
    return [0, 17, 34].map(offset =>
      `https://randomuser.me/api/portraits/${genderFolder}/${(baseSeed + offset) % 100}.jpg`);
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
    const filterKey = this.gameFilterKey();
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

  private resetGameStackPaginationState(loadFirstPageImmediately = true): void {
    this.paginationLoad = null;
    this.gameStackPaginationKey = this.gameStackPaginationStateKey();
    this.gameStackExhausted = false;
    this.gameStackCardsLoaded = loadFirstPageImmediately
      ? Math.min(this.totalRoundsForCurrentMode(), this.gameStackPageSizeForCurrentMode())
      : 0;
    this.cardIndex = Math.min(this.cardIndex, this.gameStackCardsLoaded);
    this.cdr.markForCheck();
  }

  private syncGameStackLoadedStateFromSnapshot(serviceStack: {
    cardUserIds: string[];
    socialCards: UserGameSocialCard[];
    nextCursor: string | null;
  }): void {
    this.paginationLoad = null;
    this.gameStackPaginationKey = this.gameStackPaginationStateKey();
    const loadedCount = this.loadedServiceRowsCount(serviceStack);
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
    if (this.paginationLoad || this.gameStackExhausted
      || this.gameStackCardsLoaded - this.cardIndex - 1 > HomeComponent.GAME_STACK_PRELOAD_THRESHOLD) return;
    if (!this.hasFilteredCandidates) {
      this.gameStackExhausted = true;
      return;
    }
    if (this.gameService.shouldUseUserGameCardsStack(this.activeUserId())) {
      this.startServiceCardPaginationLoad();
      return;
    }
    const total = this.totalRoundsForCurrentMode();
    if (this.gameStackCardsLoaded >= total) {
      this.gameStackExhausted = true;
      return;
    }
    this.gameStackCardsLoaded = Math.min(total, this.gameStackCardsLoaded + this.gameStackPageSizeForCurrentMode());
    this.preloadGameImageWindow();
    this.cdr.markForCheck();
  }

  private startServiceCardPaginationLoad(): void {
    const smartList = this.homeSmartList;
    if (!smartList || this.gameService.isUserGameCardsStackRequestInFlight(this.activeUserId())) return;

    const load = smartList.preloadNextListPage({ force: true });
    this.paginationLoad = load;
    void load.then(loadedMoreCards => {
      if (this.paginationLoad !== load) return;
      const stack = this.gameService.peekUserGameCardsStackSnapshot(this.activeUserId());
      this.gameStackCardsLoaded = smartList.visibleItemCount();
      this.gameStackExhausted = !loadedMoreCards && stack.nextCursor === null
        && !this.hasUnloadedRemainingServiceRows(stack);
      this.preloadGameImageWindow();
    }).catch(() => {
      if (this.paginationLoad === load) this.gameStackExhausted = true;
    }).finally(() => {
      if (this.paginationLoad !== load) return;
      this.paginationLoad = null;
      this.cdr.markForCheck();
    });
  }

  private preloadGameImageWindow(): void {
    const total = this.totalRoundsForCurrentMode();
    if (this.cardIndex < 0 || this.cardIndex >= total) return;
    const rows = this.isPairMode ? this.socialPairRows() : this.candidatePool;
    const end = Math.min(total, rows.length);
    let remaining = HomeComponent.GAME_STACK_PHOTO_PRELOAD_TARGET;
    for (let index = this.cardIndex; index < end; index++) {
      const row = rows[index];
      const candidates = 'round' in row ? [row.round.woman, row.round.man] : [row];
      for (const candidate of candidates) {
        for (const url of this.imageStackForCandidate(candidate)) {
          if (this.preloadedGameImageUrls.has(url)) continue;
          this.preloadGameImageUrl(url);
          if (--remaining === 0) return;
        }
      }
    }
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
    this.pendingGameImageUrls.delete(url);
    this.preloadedGameImageUrls.add(url);
  }

  private upsertHomeUser(user: UserDto): void {
    const nextUser = this.toHomeUser(user);
    const current = this.usersById();
    this.usersById.set(current.has(nextUser.id)
      ? new Map(current).set(nextUser.id, nextUser)
      : new Map([[nextUser.id, nextUser] as const, ...current]));
  }

  private mergeGameStackUsersIntoHomeUsers(): void {
    this.socialCards.set(this.gameService.peekUserGameCardsStackSnapshot(this.activeUserId()).socialCards);
    const snapshotUsers = this.gameService.getGameCardsUsersSnapshot() as UserDto[];
    if (snapshotUsers.length === 0) {
      return;
    }

    const byId = new Map(this.usersById());
    for (const user of snapshotUsers) {
      byId.set(user.id, user);
    }
    this.usersById.set(byId);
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
}

function gameMenuItem(settings: UserDto['gameSettings'], disabled: boolean): AppMenuItem<string, HomeHeaderMenuContext> {
    const game = settings ?? DEFAULT_GAME_SETTINGS;
    const count = Number(game.newContacts) + Number(game.met) + Number(game.met && game.excludeAfterSecondMeeting);
    return {
      id: 'home-game', label: 'game.settings.button', icon: 'settings', kind: 'action',
      layout: 'pill', counterTone: 'alert', palette: 'violet', ariaLabel: 'game.settings.title',
      disabled,
      counter: count ? { value: count, max: 99 } : null, context: { action: 'game' }
    };
}
