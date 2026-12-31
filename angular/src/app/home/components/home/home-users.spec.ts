import { firstValueFrom } from 'rxjs';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DialogStore } from '@fssrepository/myscoutee-components';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import { AppRuntimeStore, type LoadStatus } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/app/app-runtime.store';
import { GameService } from '../../../shared/core/base/services/accounts/game.service';
import { WorkspaceUsersService } from '../../../shared/core/base/services/accounts/workspace-users.service';
import { EventChatsService } from '../../../shared/core/base/services/chat/event-chats.service';
import { GroupWorkspaceContextService } from '../../../shared/core/base/services/groups/group-workspace-context.service';
import { DEFAULT_GAME_SETTINGS, UserDto } from '../../../shared/core/contracts/accounts/workspace-user.interface';
import type { ActivityMemberDTO, UserGameSocialCard } from '../../../shared/core/contracts/common/activity.interface';
import { ActivitiesPopupStore } from '../../../shared/ui/context/stores/activity/activities-popup.store';
import { WorkspaceProfileStore } from '../../../shared/ui/context/stores/profile/workspace-profile.store';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';
import { reportBackendReadiness } from '@fssrepository/myscoutee-base/app/shared/core/common/backend-connectivity';
import { createInitialGameFilter } from '../../shared/home-game-filter.shared';
import { HomeComponent } from './home.component';

function user(id: string, name = id): UserDto {
  return Object.assign(new UserDto(), { id, name });
}

function setup(viewer: UserDto | null = null, users: UserDto[] = []) {
  const activeUserId = signal(viewer?.id ?? '');
  const activeUserProfile = signal(viewer);
  const profileSaved = signal<{ revision: number } | null>(null);
  const available = signal(true);
  const locationMissing = signal(false);
  const reactivating = signal(false);
  const work = signal(false);
  const community = signal(false);
  const load = signal<{status: LoadStatus}>({ status: 'success' });
  const preferences = signal(createInitialGameFilter());
  const openActivities = vi.fn();
  const openEventChat = vi.fn();
  const openProfileView = vi.fn();
  const openInfo = vi.fn();
  const queryChatById = vi.fn();
  const saveGameSettings = vi.fn();
  const saveUserFilterPreferences = vi.fn();
  const service = { profileExtLoadState: load, localModeEnabled: true, saveGameSettings, saveUserFilterPreferences };
  const reset = vi.fn();
  const stack = { socialCards: [] as UserGameSocialCard[], cardUserIds: [] as string[], nextCursor: null as string | null, filterCount: null as number | null };
  TestBed.configureTestingModule({
    providers: [
      { provide: GroupWorkspaceContextService, useValue: { isCommunity: community, votingHome: community, isWork: work } },
      { provide: I18nService, useValue: { revision: signal(1), translate: (key: string) => key } },
      { provide: AppRuntimeStore, useValue: { isDataSourceAvailable: available, isOnline: available } },
      { provide: WorkspaceUsersService, useValue: service },
      { provide: WorkspaceProfileStore, useValue: { deletedAccountReactivationPending: reactivating, openProfileView } },
      { provide: ActivitiesPopupStore, useValue: { openActivities, openEventChat, homeChatItem: () => ({ id: 'home-chat' }),
        homeRatingsItem: () => ({ id: 'rates' }) } },
      { provide: DialogStore, useValue: { openInfo } },
      { provide: EventChatsService, useValue: { queryChatById } },
      { provide: ExplanationGuideService, useValue: { registerContext: () => vi.fn() } },
      { provide: WorkspaceUserProfileStore, useValue: {
        activeUserId, activeUserProfile, profileSaved, activeUserLocationMissing: locationMissing,
        datingLite: () => false, resolveUserFilterPreferences: () => preferences()
      } },
      { provide: GameService, useValue: {
        getGameCardsUsersSnapshot: () => users, peekUserGameCardsStackSnapshot: () => stack,
        resetUserGameCardsStack: reset, queryExcludedGameCardUserIds: () => [], queryMetUserIds: () => [],
        shouldUseUserGameCardsStack: () => !!stack.cardUserIds.length || !!stack.socialCards.length || stack.filterCount !== null,
        isUserGameCardsStackRequestInFlight: () => false, loadInitialUserGameCardsStackPage: async () => stack
      } }
    ]
  });
  const fixture = TestBed.createComponent(HomeComponent);
  const home = fixture.componentInstance;
  function action(id: string) {
    const item = home['homeHeader']().find(option => option.id === id);
    if (!item) throw Error('Missing header item ' + id);
    home['onHomeHeaderMenuSelect']({ id, item, context: item.context, action: 'select', sourceEvent: new Event('click') });
  }
  function toggle(id: string) {
    home['toggleGameChoice']({ id, item: { id }, action: 'select', sourceEvent: new Event('click') });
  }
  return { fixture, home, users, stack, activeUserId, activeUserProfile, profileSaved, available, locationMissing,
    work, community, service, preferences, reset, load, openActivities, openEventChat, openProfileView, openInfo,
    queryChatById, reactivating, action, toggle };

}

describe('Home social card pages', () => {
  it('changes the Home query only on Apply, without saving selected people as profile preferences', async () => {
    const { home } = setup();
    const reload = vi.fn();
    const save = vi.fn();
    Object.assign(home, {
      usersService: { saveUserFilterPreferences: save },
      workspace: { isWork: () => false },
      userProfileStore: { datingLite: () => false },
      homeSmartList: { reload }, resetServiceCardState: vi.fn(),
      resetGameStackPaginationState: vi.fn()
    });
    home['activeUserId'].set('me');
    const open = () => home['gameFilterPopupContext'] = home['createGameFilterPopupContext']();
    const first = open();
    expect(first.gameType).toEqual({ pair: false, friends: false, people: [] });
    await home['onGameFilterPopupClosed'](null);
    expect(reload).not.toHaveBeenCalled();
    const saved = open();
    const gameType = { pair: false, friends: true, people: [{ userId: 'alex' } as ActivityMemberDTO] };
    await home['onGameFilterPopupClosed']({ ...saved.filter, gameType });
    expect(reload).toHaveBeenCalledOnce();
    expect(save).not.toHaveBeenCalled();
    expect(home['selectedHomeMode']()).toBe('friends-in-common');
    expect(home['friendUserIds']()).toEqual(['alex']);
    const again = open();
    expect(again.gameType).toEqual(gameType);
    await home['onGameFilterPopupClosed']({ ...again.filter, ageMin: 25, gameType: { ...gameType, pair: true } });
    expect(save).toHaveBeenCalledExactlyOnceWith('me', { ...again.filter, ageMin: 25 });
    expect(home['selectedHomeMode']()).toBe('separated-friends');
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('resolves both partners by key once per snapshot and refreshes saved profiles in place', () => {
    const { home, users, stack } = setup();
    users.push(...Array.from({ length: 300 }, (_, i) => user(String(i))));
    stack.socialCards = users.map(({ id }, i) => ({ id, userId: id, secondaryUserId: String(299 - i) }));
    home['mergeGameStackUsersIntoHomeUsers']();
    home['gameType'].set({ pair: true, friends: false, people: [] });
    const readId = vi.fn(() => '0');
    Object.defineProperty(users[0], 'id', { get: readId });
    const tail = home['homeSmartListRowsPage'](290, 300);
    expect(tail).toHaveLength(10);
    expect(tail[9]).toMatchObject({ id: '299', round: { woman: { name: '299' }, man: { name: '0' } } });
    expect(home['homeSmartListRowsPage'](299, 300)[0]).toBe(tail[9]);
    expect(readId).not.toHaveBeenCalled();
    home['upsertHomeUser'](user('299', 'Updated'));
    home['upsertHomeUser'](user('me'));
    expect(home['users']()[0].id).toBe('me');
    expect(home['users']()[300].name).toBe('Updated');
    expect(home['homeSmartListRowsPage'](299, 300)[0]).toMatchObject({ round: { woman: { name: 'Updated' } } });
  });

  it('changes modes and loads incomplete cards only once their users arrive', () => {
    const { home, users, stack } = setup();
    stack.socialCards = [
      { id: 'pair', userId: '1', secondaryUserId: '2', socialContext: 'separated-friends' },
      { id: 'single', userId: '1', socialContext: 'friends-in-common' }
    ];
    home['mergeGameStackUsersIntoHomeUsers']();
    home['gameType'].set({ pair: false, friends: true, people: [] });
    expect(home['homeSmartListRowsPage'](0, 10)).toEqual([]);
    users.push(user('1'));
    home['mergeGameStackUsersIntoHomeUsers']();
    expect(home['homeSmartListRowsPage'](0, 10)).toMatchObject([{ id: 'single', candidate: { id: '1' } }]);
    home['gameType'].set({ pair: true, friends: true, people: [] });
    expect(home['homeSmartListRowsPage'](0, 10)).toEqual([]);
    users.push(user('2'));
    home['mergeGameStackUsersIntoHomeUsers']();
    expect(home['homeSmartListRowsPage'](0, 10)).toMatchObject([{ id: 'pair' }]);
    stack.socialCards = [];
    home['mergeGameStackUsersIntoHomeUsers']();
    expect(home['homeSmartListRowsPage'](0, 10)).toEqual([]);
  });
});

describe('Home SmartList cursor', () => {
  function deck(count = 30) {
    const { home, users, stack } = setup();
    users.push(...Array.from({ length: count }, (_, i) => Object.assign(user(String(i)), { images: ['image-' + i] })));
    stack.cardUserIds = users.map(u => u.id);
    stack.filterCount = count;
    const game = home['gameService'];
    const rate = vi.fn();
    const pair = vi.fn();
    Object.assign(game, { recordUserGameCardRating: rate, recordUserGameCardPairRating: pair,
      shouldUseUserGameCardsStack: () => true, isUserGameCardsStackRequestInFlight: () => false });
    Object.defineProperty(home, 'memberActionsAvailable', { value: true, configurable: true });
    home['activeUserId'].set('viewer');
    home['mergeGameStackUsersIntoHomeUsers']();
    home['syncGameStackLoadedStateFromSnapshot'](stack);
    return { home, users, stack, rate, pair };
  }

  it('preloads only the twelve next images from the current cursor and never visits unloaded pages', () => {
    const { home, stack } = deck(300);
    const requested: string[] = [];
    Object.assign(home, { preloadGameImageUrl: (url: string) => requested.push(url) });
    home['cardIndex'] = 250;
    stack.filterCount = 10000;
    home['preloadedGameImageUrls'].add('image-250');
    home['preloadGameImageWindow']();
    expect(requested).toEqual(Array.from({ length: 12 }, (_, i) => 'image-' + (i + 251)));
    requested.length = 0;
    home['cardIndex'] = 299;
    home['preloadGameImageWindow']();
    expect(requested).toEqual(['image-299']);
    home['cardIndex'] = 10000;
    stack.filterCount = 0;
    home['preloadGameImageWindow']();
    expect(requested).toEqual(['image-299']);
  });

  it('keeps the existing pair and card order for preloading and submits only the selected round', async () => {
    const { home, stack, rate, pair } = deck();
    home['gameType'].set({ pair: true, friends: true, people: [] });
    stack.socialCards = [
      { id: 'one', userId: '4', secondaryUserId: '5', socialContext: 'separated-friends' },
      { id: 'two', userId: '1', secondaryUserId: '8', socialContext: 'separated-friends' }
    ];
    home['mergeGameStackUsersIntoHomeUsers']();
    const requested: string[] = [];
    Object.assign(home, { preloadGameImageUrl: (url: string) => requested.push(url) });
    home['preloadGameImageWindow']();
    expect(requested).toEqual(['image-4', 'image-5', 'image-1', 'image-8']);
    const [row] = home['homeSmartListRowsPage'](1, 2);
    const bar = home['homeSmartListConfig'].pagination!;
    const query = { page: 0, pageSize: 10 };
    expect(bar.ratingBarConfig!(row, query)).toMatchObject({ subjectKey: 'viewer:two' });
    vi.useFakeTimers();
    try {
      Object.assign(home, { homeSmartList: { cursorItem: () => row } });
      await bar.onRatingSelect!(row, 7, query);
      await bar.onRatingSelect!(row, 9, query);
      expect(pair.mock.calls).toEqual([['viewer', '1', '8', 7, 'separated-friends', undefined]]);
      expect(rate).not.toHaveBeenCalled();
      expect(bar.ratingBarValue!(row, query)).toBe(7);
      vi.runAllTimers();
      expect(bar.ratingBarValue!(row, query)).toBe(0);
    } finally { vi.useRealTimers(); }
  });

  it('does not apply an old preload after the active stack has changed', async () => {
    const { home, stack } = deck(10);
    const pending = Promise.resolve(true);
    const preloadNextListPage = vi.fn(() => pending);
    Object.assign(home, { homeSmartList: { preloadNextListPage, visibleItemCount: () => 99 } });
    home['cardIndex'] = 5;
    home['maybeStartGameStackPaginationLoad']();
    expect(preloadNextListPage).not.toHaveBeenCalled();
    home['cardIndex'] = 8;
    home['maybeStartGameStackPaginationLoad']();
    home['maybeStartGameStackPaginationLoad']();
    expect(preloadNextListPage).toHaveBeenCalledOnce();
    home['activeUserId'].set('other');
    stack.cardUserIds = ['x'];
    home['syncGameStackLoadedStateFromSnapshot'](stack);
    await pending;
    expect(home['gameStackCardsLoaded']).toBe(1);
  });
});

describe('Dating Home profile and header', () => {
  it('waits for the selected profile, reloads the latest filters once and reacts to a new save revision', () => {
    const { fixture, home, activeUserId, activeUserProfile, preferences, load, profileSaved, reset, reactivating } = setup();
    reactivating.set(true);
    fixture.detectChanges();
    expect(home['resolvedActiveProfileStatus']()).toBe('public');
    expect(home['homeHeaderControlsReady']).toBe(false);
    profileSaved.set({ revision: 1 });
    fixture.detectChanges();
    load.set({ status: 'idle' });
    activeUserId.set('viewer');
    fixture.detectChanges();
    expect(home['homeSmartListQueryReady']()).toBe(false);
    load.set({ status: 'loading' });
    activeUserProfile.set(user('viewer'));
    preferences.set({ ...createInitialGameFilter(), ageMin: 35 });
    fixture.detectChanges();
    expect(home['homeSmartListQueryReady']()).toBe(false);
    load.set({ status: 'success' });
    fixture.detectChanges();
    expect(home['homeSmartListQueryReady']()).toBe(true);
    expect(home['gameFilter']().ageMin).toBe(35);
    expect(reset).toHaveBeenCalledTimes(2);
    const reload = vi.fn();
    Object.assign(home, { homeSmartList: { reload } });
    profileSaved.set({ revision: 2 });
    fixture.detectChanges();
    profileSaved.set({ revision: 2 });
    fixture.detectChanges();
    expect(reload).toHaveBeenCalledOnce();
    activeUserId.set('other');
    activeUserProfile.set(user('other'));
    fixture.detectChanges();
    expect(home['homeSmartListQuery'].filters?.activeUserId).toBe('other');
  });

  it('uses the matching local status until the active profile arrives and normalizes missing fields', () => {
    const local = Object.assign(user('a'), { profileStatus: 'inactive' as const });
    const { home, activeUserProfile } = setup(null, [local]);
    expect(home['resolvedActiveProfileStatus']()).toBe('inactive');
    activeUserProfile.set(user('b'));
    expect(home['gamePageStatusClass']()).toBe('game-page-status-inactive');
    activeUserProfile.set(user('a'));
    expect(home['resolvedActiveProfileStatus']()).toBe('public');
    expect(home['toHomeUser'](Object.assign(user('a'), { images: undefined, languages: undefined, activities: { adminJobs: 4, adminMetrics: 2 } })))
      .toMatchObject({ images: [], languages: [], activities: { adminJobs: 4, adminMetrics: 2 } });
  });

  it('controls which actions remain available through loading, network, location and visibility changes', () => {
    const member = user('viewer');
    const { home, service, available, activeUserProfile, load, community, locationMissing, openProfileView, action, openActivities } = setup(member);
    const profile = { userId: 'target', label: 'Target' };
    service.localModeEnabled = false;
    reportBackendReadiness(true);
    expect(home['memberActionsAvailable']).toBe(true);
    home['openProfileView'](profile);
    expect(openProfileView).toHaveBeenCalledWith(profile);
    available.set(false);
    expect(home['gamePageStatusClass']()).toBe('game-page-status-offline');
    home['openProfileView'](profile);
    home['openFilter']();
    home['openHistory']();
    action('home-chat');
    action('home-game');
    expect(home['localPopup']).toBeNull();
    expect(openProfileView).toHaveBeenCalledOnce();
    expect(openActivities).not.toHaveBeenCalled();
    expect(home['noCandidateTitle']).toBe('network.offline');
    expect(home['noCandidateDescription']).toBe('home.offline.description');
    available.set(true);
    locationMissing.set(true);
    expect(home['locationRequired']).toBe(true);
    expect(home['homeHeaderControlsReady']).toBe(false);
    locationMissing.set(false);
    for (const status of ['error', 'timeout'] as const) {
      load.set({ status });
      expect(home['hasAvatarProfileLoadError']).toBe(true);
      home['openHistory']();
    }
    load.set({ status: 'loading' });
    expect(home['hasAvatarProfileLoadError']).toBe(false);
    activeUserProfile.set({ ...member, profileStatus: 'blocked' });
    expect(home['gamePageStatusClass']()).toBe('game-page-status-public');
    expect(home['isGameVisibilityPaused']).toBe(false);
    load.set({ status: 'success' });
    expect(home['gamePageStatusClass']()).toBe('game-page-status-blocked');
    home['openFilter']();
    home['openHistory']();
    expect(openActivities).not.toHaveBeenCalled();
    expect(home['isGameVisibilityPaused']).toBe(false);
    activeUserProfile.set({ ...member, profileStatus: 'inactive' });
    expect(home['gamePageStatusClass']()).toBe('game-page-status-inactive');
    expect(home['gameVisibilityPausedTitle']).toBe('profile.inactive.title');
    expect(home['gameVisibilityPausedDescription']).toContain('restore');
    action('home-game');
    expect(home['localPopup']).toBeNull();
    activeUserProfile.set({ ...member, profileStatus: 'deleted' });
    expect(home['isGameVisibilityPaused']).toBe(true);
    activeUserProfile.set({ ...member, profileStatus: 'friends only' });
    expect(home['isGameVisibilityPaused']).toBe(true);
    expect(home['gamePageStatusClass']()).toBe('game-page-status-friends');
    expect(home['gameVisibilityPausedTitle']).toBe('game.discovery.is.paused');
    expect(home['gameVisibilityPausedDescription']).toContain('required');
    community.set(true);
    expect(home['isGameVisibilityPaused']).toBe(false);
    activeUserProfile.set({ ...member, profileStatus: 'public' });
    expect(home['gamePageStatusClass']()).toBe('game-page-status-public');
    action('home-chat');
    action('home-history');
    home['gameType'].set({ pair: true, friends: false, people: [] });
    home['openHistory']();
    expect(openActivities.mock.calls).toEqual([['chats'], ['rates', undefined, 'individual-given'], ['rates', undefined, 'pair-given']]);
  });

  it('does not open a former profile’s support chat or display its failure after switching', async () => {
    const member = Object.assign(user('a'), { profileStatus: 'blocked' as const });
    const { home, activeUserProfile, openActivities, openEventChat, openInfo, queryChatById } = setup(member);
    queryChatById.mockResolvedValueOnce({ id: 'c-support-admin-a', title: 'Support' });
    const pending = home['openBlockedUserSupportChat']();
    activeUserProfile.set(user('b'));
    await pending;
    expect(openActivities).not.toHaveBeenCalled();
    expect(openEventChat).not.toHaveBeenCalled();
    await home['openBlockedUserSupportChat']();
    activeUserProfile.set(member);
    queryChatById.mockRejectedValueOnce(Error('old'));
    const failed = home['openBlockedUserSupportChat']();
    activeUserProfile.set(user('b'));
    await failed;
    expect(openInfo).not.toHaveBeenCalled();
    activeUserProfile.set(member);
    queryChatById.mockRejectedValueOnce(Error('unavailable'));
    await home['openBlockedUserSupportChat']();
    expect(openInfo).toHaveBeenCalledWith('chat.load.failed', { title: 'support.chat.open.error.title' });
    expect(queryChatById).toHaveBeenCalledTimes(3);
  });
});

describe('Home settings and discovery', () => {
  it('removes Game settings on the first close without another interaction', async () => {
    const viewer = user('a');
    viewer.gameSettings = { ...DEFAULT_GAME_SETTINGS, enabled: false, newContacts: false };
    const { fixture, home, action } = setup(viewer);
    action('home-game');
    fixture.detectChanges();
    await fixture.whenStable();
    const popup = () => fixture.nativeElement.querySelector('.game-settings');
    const background = fixture.nativeElement.querySelector('.game-page');
    expect(popup()).not.toBeNull();
    expect(background.inert).toBe(true);
    home['gamePopup']().onClose!(new Event('close'));
    await fixture.whenStable();
    expect(popup()).toBeNull();
    expect(background.inert).toBe(false);
  });

  it('displays the draft, blocks duplicate saves, handles failure and reloads only when discovery changes', async () => {
    const { home, service, toggle, action, activeUserProfile } = setup(user('a'));
    const reload = vi.fn();
    Object.assign(home, { homeSmartList: { reload } });
    action('home-game');
    expect(home['gamePopup']().closeOnBackdrop).toBe(true);
    expect(home['gameChoices']()).toMatchObject([{ checked: true }, { checked: false }, { disabled: true }]);
    toggle('excludeAfterSecondMeeting');
    expect(home['gameDraft']()).toEqual(DEFAULT_GAME_SETTINGS);
    await home['applyGameSettings']();
    expect(service.saveGameSettings).not.toHaveBeenCalled();
    action('home-game');
    toggle('newContacts');
    const changed = { ...DEFAULT_GAME_SETTINGS, newContacts: false, enabled: false };
    service.saveGameSettings.mockRejectedValueOnce(Error('offline'));
    const saving = home['applyGameSettings']();
    expect(home['gamePopup']().closeOnBackdrop).toBe(false);
    expect(home['gameChoices']().every(option => option.disabled)).toBe(true);
    home['gamePopup']().onClose!(new Event('click'));
    toggle('met');
    expect(home['gameDraft']()).toEqual(changed);
    const duplicate = home['applyGameSettings']();
    await saving;
    await duplicate;
    expect(home['localPopup']).toBe('game');
    expect(home['gameSaveError']()).toBe(true);
    expect(service.saveGameSettings).toHaveBeenCalledExactlyOnceWith(changed);
    await home['applyGameSettings']();
    expect(reload).toHaveBeenCalledOnce();
    expect(home['localPopup']).toBeNull();
    activeUserProfile.set({ ...user('a'), gameSettings: { ...DEFAULT_GAME_SETTINGS, met: true } });
    action('home-game');
    toggle('excludeAfterSecondMeeting');
    await home['applyGameSettings']();
    expect(service.saveGameSettings).toHaveBeenLastCalledWith({ ...DEFAULT_GAME_SETTINGS, met: true, excludeAfterSecondMeeting: true });
    expect(reload).toHaveBeenCalledOnce();
    action('home-game');
    home['gamePopup']().onClose!(new Event('close'));
    expect(home['localPopup']).toBeNull();
    activeUserProfile.set({ ...user('a'), gameSettings: changed });
    expect(home['homeCardsPaused']).toBe(true);
    expect(home['homeHeader']()[0].counter).toBeNull();
  });

  it.each([true, false])('ignores a previous profile’s settings response (failure %s)', async fail => {
    const { home, service, toggle, action, activeUserProfile } = setup(user('a'));
    action('home-game');
    toggle('met');
    if (fail) service.saveGameSettings.mockRejectedValueOnce(Error('offline'));
    const pending = home['applyGameSettings']();
    activeUserProfile.set(user('b'));
    home['localPopup'] = 'filter';
    await pending;
    await home['applyGameSettings']();
    expect(home['gameSaveError']()).toBe(false);
    expect(home['localPopup']).toBe('filter');
    expect(service.saveGameSettings).toHaveBeenCalledOnce();
  });

  it('enables the Home filter only after bootstrap and supports an unchanged advanced filter', async () => {
    const { fixture, home, action, service, reactivating } = setup(user('a'));
    reactivating.set(true);
    fixture.detectChanges();
    reactivating.set(false);
    home['onHomeHeaderMenuSelect']({ id: 'unknown', action: 'select', item: { id: 'unknown' }, sourceEvent: new Event('click') });
    action('home-filter');
    expect(home['localPopup']).toBe('filter');
    const context = home['gameFilterPopupContext']!;
    await home['onGameFilterPopupClosed']({ ...context.filter, gameType: context.gameType });
    expect(service.saveUserFilterPreferences).not.toHaveBeenCalled();
    expect(home['localPopup']).toBeNull();
    await home['onGameFilterPopupClosed'](null);
  });
});

describe('Home card content', () => {
  it('uses only public pairs, gives each label one slot and reads each profile detail once', () => {
    const { home } = setup();
    const rows = [
      { labelKey: 'profile.details.workout', value: 'Weekly' },
      { labelKey: 'profile.details.pets', value: 'Dog' },
      { labelKey: 'profile.details.familyPlans', value: 'Private' },
      { labelKey: 'profile.details.children', value: 'Never public' }
    ];
    const read = vi.fn(() => rows);
    const candidate = Object.assign(user('one', 'A B'), {
      city: 'Paris', age: 31, languages: ['French', 'English', 'German'], horoscope: 'Leo',
      gender: 'woman', statusText: 'Active today', images: ['a', 'b', 'c', 'd'], profileDetails: [{ get rows() { return read(); } }]
    });
    const row = { id: 'one', mode: 'single' as const, candidate };
    const first = home['homeSingleCard'](row);
    expect(read).toHaveBeenCalledOnce();
    expect(first.slides).toMatchObject([
      { primaryLine: 'Name · A B', secondaryLine: 'City · Paris', placeholderLabel: 'AB' },
      { primaryLine: 'Languages · French, English +1', secondaryLine: 'Horoscope · Leo' },
      { primaryLine: 'Workout · weekly', secondaryLine: 'Pets · dog' },
      { primaryLine: 'Name · A B' }
    ]);
    expect(first.statusBadgeLabel).toBe('Active recently');
    Object.assign(candidate, { name: '', languages: ['French'], statusText: 'Away' });
    expect(home['homeSingleCard'](row)).toMatchObject({ statusBadgeLabel: 'Away', slides: [
      { primaryLine: 'Languages · French', placeholderLabel: 'U' }, {}, { primaryLine: 'Gender · Woman' }, {}
    ] });
    Object.assign(candidate, { gender: 'man', name: 'Max', images: [], languages: [], profileDetails: [], statusText: '' });
    expect(home['homeSingleCard'](row).slides).toHaveLength(3);
    expect(home['homeSingleCard'](row).slides[0]).toMatchObject({ imageUrl: expect.stringContaining('/men/'), placeholderLabel: 'MA' });
    Object.assign(candidate, { gender: 'woman', images: undefined, city: '' });
    expect(home['homeSingleCard'](row).slides[0]).toMatchObject({ imageUrl: expect.stringContaining('/women/'), primaryLine: 'Max, 31' });
  });

  it('keeps the common friend profile, counter and event on the card', () => {
    const bridge = Object.assign(user('bridge', 'Bo Lee'), { images: ['bridge-photo'] });
    const { home } = setup(null, [bridge]);
    const candidate = Object.assign(user('one', 'Tim'), { images: ['one-photo'], city: 'Paris' });
    const card = (values: Partial<UserGameSocialCard>) => home['homeSingleCard']({
      id: 'one', mode: 'single', candidate,
      socialCard: { id: 'card', userId: 'one', socialContext: 'friends-in-common', ...values }
    });
    expect(card({}).contextBadge).toBeNull();
    expect(card({}).slides[0].secondaryLine).toBe('Shared friend · Paris');
    expect(card({ bridgeUserId: 'bridge', bridgeCount: 3, eventName: ' Meetup ' })).toMatchObject({
      contextBadge: { label: 'BL', imageUrl: 'bridge-photo', counterLabel: '+2', title: 'Shown via Bo Lee and 2 more',
        profileView: { userId: 'bridge' } },
      slides: [{ secondaryLine: 'Bo Lee · Meetup' }]
    });
    bridge.initials = 'B';
    expect(card({ bridgeUserId: 'bridge' }).contextBadge).toMatchObject({ label: 'B', counterLabel: null, title: 'Shown via Bo Lee' });
  });

  it('labels both pair slots and falls back to the profile when an event name is unavailable', () => {
    const { home } = setup();
    const woman = Object.assign(user('a'), { city: 'Rome', images: ['a-photo'] });
    const man = Object.assign(user('b'), { images: ['b-photo'] });
    const socialCard: UserGameSocialCard = { id: 'ab', userId: 'a', secondaryUserId: 'b' };
    const card = () => home['homePairCard']({ id: 'ab', mode: 'pair', round: { woman, man, socialCard } });
    expect(card().slots.map(slot => slot.label)).toEqual(['Person A', 'Person B']);
    socialCard.socialContext = 'separated-friends';
    expect(card().slots).toMatchObject([
      { label: 'home.pair.left.empty', slides: [{ secondaryLine: 'City · Rome' }], profileView: { userId: 'a' } },
      { label: 'home.pair.right.empty', slides: [{ secondaryLine: man.city }], profileView: { userId: 'b' } }
    ]);
    socialCard.eventName = 'Hike';
    expect(card().slots[0].slides[0].secondaryLine).toBe('Hike');
  });
});

describe('Dating Home list requests', () => {
  function pageSetup() {
    const context = setup(user('me'), [user('a'), user('b'), user('c')]);
    const { home, stack } = context;
    home['awaitingUserBootstrapRef'].set(false);
    home['syncHomeSmartListQuery']();
    const loadNext = vi.fn().mockResolvedValue(stack);
    const loadInitial = vi.fn().mockResolvedValue(stack);
    Object.assign(home['gameService'], {
      loadInitialUserGameCardsStackPage: loadInitial,
      loadNextUserGameCardsStackPage: loadNext,
      queryExcludedGameCardPairKeys: () => []
    });
    const read = (page = 0, pageSize = 2, signal?: AbortSignal) =>
      firstValueFrom(home['homeSmartListLoadPage']({ ...home['homeSmartListQuery'], page, pageSize }, { signal }));
    return { ...context, read, loadNext, loadInitial };
  }

  it('stops requesting cards when SmartList cancels the page during a cursor change', async () => {
    const { stack, read, loadNext } = pageSetup();
    const abort = new AbortController();
    stack.nextCursor = 'more';
    stack.filterCount = 3;
    loadNext.mockImplementationOnce(() => {
      abort.abort();
      stack.nextCursor = 'next';
      stack.cardUserIds.push('a');
      return stack;
    });
    const page = await read(1, 2, abort.signal);
    expect(loadNext).toHaveBeenCalledOnce();
    expect(page.items).toEqual([]);
  });

  it('does not request another profile’s cards while completing a previous page', async () => {
    const { home, activeUserProfile, stack, read, loadNext } = pageSetup();
    stack.filterCount = 3;
    stack.nextCursor = 'more';
    loadNext.mockImplementationOnce(() => {
      home['handleActiveUserChanged']('other');
      activeUserProfile.set(user('other'));
      stack.nextCursor = 'next';
      stack.cardUserIds.push('a');
      return stack;
    });
    expect((await read(1)).items).toEqual([]);
    expect(loadNext).toHaveBeenCalledOnce();
  });

  it('shares page zero and resumes from the visible count after a short page', async () => {
    const { home, loadInitial, loadNext, stack, read } = pageSetup();
    stack.filterCount = 3;
    stack.cardUserIds.push('a', 'b', 'c');
    const [page, second] = await Promise.all([read(), read()]);
    expect(loadInitial).toHaveBeenCalledOnce();
    expect(page).toMatchObject({ items: [{ id: 'single:a' }, { id: 'single:b' }], total: 3, nextCursor: '2' });
    expect(second.items.map(item => item.id)).toEqual(page.items.map(item => item.id));
    const first = page.items[0];
    const config = home['homeSmartListConfig'];
    expect(config.trackBy!(0, first)).toEqual(first.id);
    expect('cards' in first && typeof first.cards === 'function' && first.cards()).toMatchObject({
      default: { rowId: first.id }, active: { state: 'active' }, leaving: { state: 'leaving' }
    });
    Object.assign(home, { homeSmartList: { visibleItemCount: () => 1 } });
    expect(await read(1)).toMatchObject({ items: [{ id: 'single:b' }, { id: 'single:c' }], nextCursor: null });
    expect(loadNext).not.toHaveBeenCalled();
  });

  it('keeps new requests live when the first profile completes after a switch', async () => {
    const { home, loadInitial, activeUserProfile, stack, read } = pageSetup();
    let release!: () => void;
    loadInitial.mockImplementationOnce(() => new Promise(resolve => {
      release = () => resolve({ ...stack, cardUserIds: ['a'] });
    }));
    const first = read();
    home['handleActiveUserChanged']('other');
    activeUserProfile.set(user('other'));
    home['awaitingUserBootstrapRef'].set(false);
    home['syncHomeSmartListQuery']();
    stack.cardUserIds.push('b');
    stack.filterCount = 1;
    const second = read();
    release();
    expect((await first).items).toEqual([]);
    expect((await second).items).toMatchObject([{ id: 'single:b' }]);
    expect(loadInitial.mock.calls.map(args => args[0])).toEqual(['me', 'other']);
    expect(home['gameStackCardsLoaded']).toBe(1);
  });

  it('ends a cancelled bootstrap and waits for an existing page before fetching more', async () => {
    const { home, stack, read, loadNext, loadInitial, reactivating } = pageSetup();
    reactivating.set(true);
    vi.useFakeTimers();
    try {
      home['awaitingUserBootstrapRef'].set(true);
      const controller = new AbortController();
      const page = read(0, 1, controller.signal);
      controller.abort();
      await vi.advanceTimersByTimeAsync(16);
      expect((await page).items).toEqual([]);
      expect(loadInitial).not.toHaveBeenCalled();
      home['awaitingUserBootstrapRef'].set(false);
      stack.filterCount = 2;
      stack.nextCursor = 'more';
      Object.assign(stack, { requestInFlight: true });
      const next = read(1);
      expect(loadNext).not.toHaveBeenCalled();
      Object.assign(stack, { requestInFlight: false });
      loadNext.mockImplementationOnce(() => {
        stack.cardUserIds.push('a', 'b');
        stack.nextCursor = null;
        return stack;
      });
      await vi.advanceTimersByTimeAsync(16);
      expect((await next).items).toMatchObject([{ id: 'single:a' }, { id: 'single:b' }]);
      expect(loadNext).toHaveBeenCalledOnce();
      expect(loadNext.mock.calls[0].at(-1)).toBe(false);
    } finally { vi.useRealTimers(); }
  });

  it('stops at a repeated cursor and rechecks an exhausted page only on a later preload', async () => {
    const { home, stack, read, loadNext } = pageSetup();
    stack.cardUserIds.push('a');
    stack.filterCount = 1;
    expect((await read()).total).toBe(1);
    expect(loadNext).not.toHaveBeenCalled();
    loadNext.mockImplementationOnce(() => {
      stack.cardUserIds.push('b');
      stack.filterCount = 2;
      return stack;
    });
    expect((await read(1, 5)).items).toHaveLength(2);
    expect(loadNext.mock.calls[0].at(-1)).toBe(true);
    expect(loadNext).toHaveBeenCalledOnce();
    stack.nextCursor = 'stuck';
    stack.filterCount = null;
    expect(await read(1, Number.NaN)).toMatchObject({ total: 3 });
    expect(loadNext).toHaveBeenCalledTimes(2);
    expect(home['hasUnloadedRemainingServiceRows'](stack)).toBe(false);
    stack.nextCursor = null;
    expect(home['totalRoundsForCurrentMode']()).toBe(2);
  });

  it('never sends a request for an unavailable member or another workspace', async () => {
    const { home, service, work, community, activeUserProfile, read, loadInitial } = pageSetup();
    const empty = { items: [], total: 0, nextCursor: null };
    expect(await home['loadHomeSmartListPage']({ page: 0, pageSize: 1 })).toEqual(empty);
    activeUserProfile.set(null);
    expect(await read()).toEqual(empty);
    activeUserProfile.set(Object.assign(user('me'), { profileStatus: 'inactive' }));
    expect(await read()).toEqual(empty);
    activeUserProfile.set(Object.assign(user('me'), { profileStatus: 'blocked' }));
    expect(await read()).toEqual(empty);
    activeUserProfile.set(user('me'));
    service.profileExtLoadState.set({ status: 'loading' });
    await home['reloadServiceCardStack']();
    service.profileExtLoadState.set({ status: 'success' });
    work.set(true);
    expect(home['workGameItem']().id).toBe('home-game');
    await home['reloadServiceCardStack']();
    work.set(false);
    community.set(true);
    await home['reloadServiceCardStack']();
    expect(loadInitial).not.toHaveBeenCalled();
  });

  it.each([false, true])('renders a pair and rates its two subjects, with friends %s', async friends => {
    const { home, stack, read } = pageSetup();
    const pair = vi.fn();
    Object.assign(home['gameService'], { recordUserGameCardPairRating: pair, queryExcludedGameCardPairKeys: () => ['a:b'] });
    home['gameType'].set({ pair: true, friends, people: [] });
    home['syncHomeSmartListQuery']();
    const socialContext = friends ? 'separated-friends' : undefined;
    stack.socialCards.push({ id: 'pair', userId: 'b', secondaryUserId: 'a', socialContext });
    stack.filterCount = 1;
    const page = await read(0, 1);
    const row = page.items[0];
    expect('cards' in row && typeof row.cards === 'function' && row.cards()).toMatchObject({ active: { state: 'active' } });
    expect(home['hasFilteredCandidates']).toBe(true);
    expect(home['hasUnloadedRemainingServiceRows'](stack)).toBe(true);
    await home['onHomeSmartListRatingSelect'](row, 4);
    expect(pair).toHaveBeenCalledExactlyOnceWith('me', 'b', 'a', 4, socialContext, undefined);
  });

  it('preserves the bridge on ratings and counts only the strongest remaining match per person', async () => {
    const { home, stack, read } = pageSetup();
    const rate = vi.fn();
    Object.assign(home['gameService'], { recordUserGameCardRating: rate, queryExcludedGameCardUserIds: () => ['c'] });
    home['gameType'].set({ pair: false, friends: true, people: [] });
    home['syncHomeSmartListQuery']();
    const social = { id: 'connected', userId: 'a', socialContext: 'friends-in-common' as const, bridgeUserId: 'b', bridgeCount: 2 };
    stack.socialCards.push(social);
    stack.filterCount = 1;
    const { items } = await read();
    expect(home['hasFilteredCandidates']).toBe(true);
    expect(home['candidatePool'].map(candidate => candidate.id)).toEqual(['a']);
    expect(home['hasUnloadedRemainingServiceRows'](stack)).toBe(false);
    const cards = home['visibleFriendsInCommonSocialCards']([
      { id: 'other', userId: 'b' }, { ...social, userId: 'c' }, { ...social, userId: ' ' },
      { ...social, bridgeCount: undefined }, social, { ...social, bridgeCount: undefined }
    ]);
    expect(cards).toEqual([social]);
    await home['onHomeSmartListRatingSelect'](items[0], 5);
    expect(rate).toHaveBeenCalledExactlyOnceWith('me', 'a', 5, 'single', 'friends-in-common', 'b', 2, undefined);
  });

  it('uses the viewer’s status and totals even before their card appears in the directory', () => {
    const { home, stack, load, activeUserProfile, users } = pageSetup();
    users[0].profileStatus = 'blocked';
    load.set({ status: 'loading' });
    activeUserProfile.set(null);
    const peek = vi.fn().mockReturnValue(stack);
    Object.assign(home['gameService'], { peekUserGameCardsStackSnapshot: peek });
    expect(home['remainingCandidateCount']).toBe(0);
    expect(peek).toHaveBeenCalledWith('me');
    expect(home['isBlockedUserStatusPending']).toBe(false);
  });

  it('distinguishes loading, empty, exhausted and offline results in the SmartList header', () => {
    const { home, service, available, stack } = pageSetup();
    const config = home['homeSmartListConfig'];
    const query = { page: 0, pageSize: 10 };
    const labels = () => [config.emptyLabel, config.emptyDescription, config.headerProgress!.state]
      .map(value => typeof value === 'function' ? value(query) : value);
    expect(labels()).toEqual(['Loading more cards', 'Preloading the next stack in the background.', 'active']);
    expect(home['remainingCandidateCount']).toBe(0);
    home['gameInitialCardsLoadPending'] = false;
    stack.filterCount = 0;
    expect(labels()).toEqual(['No matching profiles', 'Adjust age or profile traits in filter settings.', 'active']);
    stack.cardUserIds.push('a');
    expect(labels()).toEqual(['No more profiles', 'You have reached the end of this stack.', 'active']);
    stack.filterCount = null;
    service.localModeEnabled = false;
    reportBackendReadiness(true);
    expect(labels()).toEqual(['No cards available', 'Change filters to get more cards.', 'active']);
    available.set(false);
    expect(labels()).toEqual(['network.offline', 'home.offline.description', 'inactive']);
  });

  it('uses the active cursor to finish a single rating and releases the blink when destroyed', async () => {
    const { home, stack, read, available, fixture } = pageSetup();
    stack.filterCount = 1;
    stack.cardUserIds.push('a');
    const rate = vi.fn();
    Object.assign(home['gameService'], { recordUserGameCardRating: rate });
    const [row] = (await read()).items;
    const bar = home['homeSmartListConfig'].pagination!;
    const query = { page: 0, pageSize: 1 };
    expect(bar.ratingBarConfig!(null, query)).toBeNull();
    available.set(false);
    await home['onHomeSmartListRatingSelect'](row, 9);
    available.set(true);
    await home['onHomeSmartListRatingSelect'](null, 9);
    expect(rate).not.toHaveBeenCalled();
    const change = (cursorIndex: number, loading: boolean) => home['onHomeSmartListStateChange']({
      items: [row], query, cursorIndex, loading, initialLoading: false, groups: [], total: 1,
      currentView: null, hasMore: false, progress: 0, loadingProgress: 0, loadingOverdue: false,
      scrollable: false, stickyLabel: '', cursorTotal: 1, cursorProgress: 0, cursorCanPrev: false, cursorCanNext: false
    });
    vi.useFakeTimers();
    vi.stubGlobal('requestAnimationFrame', undefined);
    try {
      await home['onHomeSmartListRatingSelect'](row, 6);
      expect(rate).toHaveBeenCalledExactlyOnceWith('me', 'a', 6, 'single', undefined, undefined, undefined, undefined);
      vi.advanceTimersByTime(0);
      expect(bar.ratingBarConfig!(row, query)).toMatchObject({ animation: 'blink' });
      change(0, true);
      expect(home['selectedRating']).toBe(6);
      change(1, true);
      expect(home['selectedRating']).toBe(0);
      change(0, false);
      await home['onHomeSmartListRatingSelect'](row, 8);
      vi.advanceTimersByTime(200);
      expect(home['selectedRating']).toBe(8);
      fixture.destroy();
      expect(home['ratingBarBlinkTimeout']).toBeNull();
      expect(home['ratingAdvanceTimer']).toBeNull();
    } finally { vi.unstubAllGlobals(); vi.useRealTimers(); }
  });

  it('only retries failed images and skips duplicate requests while loading', () => {
    const { home } = pageSetup();
    const requests: HTMLImageElement[] = [];
    vi.stubGlobal('Image', class {
      constructor() { requests.push(this as unknown as HTMLImageElement); }
    });
    try {
      home['preloadGameImageUrl']('');
      home['preloadGameImageUrl']('photo');
      home['preloadGameImageUrl']('photo');
      expect(requests).toHaveLength(1);
      requests[0].onerror!(new Event('error'));
      home['preloadGameImageUrl']('photo');
      requests[1].onload!(new Event('load'));
      home['preloadGameImageUrl']('photo');
      expect(requests).toHaveLength(2);
      expect(home['pendingGameImageUrls'].size).toBe(0);
      vi.stubGlobal('Image', undefined);
      home['preloadGameImageUrl']('no-browser');
      expect(home['pendingGameImageUrls'].size).toBe(0);
    } finally { vi.unstubAllGlobals(); }
  });

  it('paginates eligible local profiles and excludes met users only from the single pool', () => {
    const contacts = Array.from({ length: 14 }, (_, i) => Object.assign(user(String(i)), { age: 30, images: ['image'] }));
    contacts[0].profileStatus = 'friends only';
    const { home } = setup(user('me'), contacts);
    Object.assign(home['gameService'], { queryMetUserIds: () => ['1'] });
    home['gameFilter'].set({ ...createInitialGameFilter(), genders: [] });
    home['gameInitialCardsLoadPending'] = false;
    home['maybeStartGameStackPaginationLoad']();
    expect(home['gameStackCardsLoaded']).toBe(10);
    home['cardIndex'] = 9;
    home['maybeStartGameStackPaginationLoad']();
    expect(home['gameStackCardsLoaded']).toBe(12);
    home['cardIndex'] = 11;
    home['maybeStartGameStackPaginationLoad']();
    expect(home['gameStackExhausted']).toBe(true);
    home['gameType'].set({ pair: true, friends: true, people: [] });
    expect(home['candidatePool']).toHaveLength(14);
    home['cardIndex'] = 9;
    home['maybeStartGameStackPaginationLoad']();
    expect(home['gameStackExhausted']).toBe(true);
  });

  it.each(['exhausted', 'next', 'failed', 'stale failure'])('handles a %s SmartList preload', async outcome => {
    const { home, stack } = pageSetup();
    stack.cardUserIds.push('a');
    stack.filterCount = 1;
    const preloadNextListPage = vi.fn(async () => {
      if (outcome.includes('fail')) throw Error('offline');
      return outcome === 'next';
    });
    Object.assign(home, { homeSmartList: { preloadNextListPage, visibleItemCount: () => 1 } });
    home['startServiceCardPaginationLoad']();
    expect(home['isAwaitingMoreGameCards']).toBe(true);
    if (outcome === 'stale failure') home['resetGameStackPaginationState'](false);
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(home['isAwaitingMoreGameCards']).toBe(false);
    expect(home['gameStackExhausted']).toBe(['failed', 'exhausted'].includes(outcome));
  });

  it('settles a missing profile after a failed lookup without starting a second stack', () => {
    const { home, load, fixture, reactivating } = setup(null, [user('a')]);
    reactivating.set(true);
    load.set({ status: 'error' });
    fixture.detectChanges();
    expect(home['awaitingUserBootstrapRef']()).toBe(false);
    expect(home['homeSmartListQueryReady']()).toBe(true);
    expect(home['hasAvatarProfileLoadError']).toBe(true);
  });

  it('refreshes a saved profile before SmartList mounts and accepts the game menu action', async () => {
    const { home, fixture, reactivating, action, toggle, service } = setup(user('me'));
    reactivating.set(true);
    const reload = vi.spyOn(home['gameService'], 'loadInitialUserGameCardsStackPage');
    home['reloadHomeSmartListAfterProfileSave']();
    await home['initialServiceCardStackLoadPromise'];
    fixture.detectChanges();
    expect(reload).toHaveBeenCalledOnce();
    expect(home['gameInitialCardsLoadPending']).toBe(false);
    action('home-game');
    toggle('met');
    const popup = home['gamePopup']();
    const control = popup.headerControls![0];
    if (!('kind' in control) || control.kind !== 'menu') throw Error('Missing game menu');
    const item = control.items![0];
    popup.onMenuSelect!({ control, itemSelect: {
      id: item.id, item, context: item.context, sourceEvent: new Event('click'), action: 'select'
    } });
    await Promise.resolve();
    expect(service.saveGameSettings).toHaveBeenCalledOnce();
    expect(home['localPopup']).toBeNull();
  });

  it('skips missing partner records and checks legacy bridge keys when counting rated pairs', () => {
    const { home, stack } = pageSetup();
    home['gameType'].set({ pair: true, friends: false, people: [] });
    stack.socialCards.push({ id: 'legacy', userId: 'b', bridgeUserId: 'a' }, { id: 'missing', userId: 'c' });
    home['mergeGameStackUsersIntoHomeUsers']();
    Object.assign(home['gameService'], { queryExcludedGameCardPairKeys: () => ['a:b'] });
    expect(home['loadedRemainingServiceRowsCount'](stack)).toBe(1);
    expect(home['homeSmartListRowsPage'](0, 3)).toEqual([]);
  });

  it('does not open a support thread for an empty account identifier', async () => {
    const { home, queryChatById } = setup(Object.assign(user(''), { profileStatus: 'blocked' as const }));
    await home['openBlockedUserSupportChat']();
    expect(queryChatById).not.toHaveBeenCalled();
  });

  it('renders local results when no server stack is available', async () => {
    const { home, users, read, loadNext } = pageSetup();
    users[0].age = 30;
    home['gameFilter'].set({ ...createInitialGameFilter(), genders: [] });
    expect((await read()).items).toMatchObject([{ id: 'single:a' }]);
    expect(loadNext).not.toHaveBeenCalled();
  });
});
