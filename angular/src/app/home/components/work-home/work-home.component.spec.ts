import { firstValueFrom } from 'rxjs';
import { SmartListComponent, type RatingSnapshot } from '@fssrepository/myscoutee-components';
import { HomeModule } from '../../home.module';
import { signal } from '@angular/core';
import { By } from '@angular/platform-browser';
import { TestBed } from '@angular/core/testing';
import { WorkspaceUsersService } from '../../../shared/core/base/services/accounts/workspace-users.service';
import { GameService } from '../../../shared/core/base/services/accounts/game.service';
import { CampaignsService } from '../../../shared/core/base/services/campaigns/campaigns.service';
import { UserDto } from '../../../shared/core/contracts/accounts/workspace-user.interface';
import { LocalUserFilterPreferencesMapper } from '../../../shared/core/local/source/mappers/affinity/rate.mapper';
import { WorkspaceLocalUsersService } from '../../../shared/core/local/source/services/accounts/workspace-users.service';
import { CampaignsStore } from '../../../shared/ui/context/stores/activity/campaigns.store';
import { ActivitiesPopupStore } from '../../../shared/ui/context/stores/activity/activities-popup.store';
import { WorkspaceUserProfileStore } from '../../../shared/ui/context/stores/profile/workspace-user-profile.store';
import { WorkHomeStore } from '../../../shared/ui/context/stores/services/work-home.store';
import { countGameFilterSelections, createInitialGameFilter } from '../../shared/home-game-filter.shared';
import { HomeComponent } from '../home/home.component';
import { WorkHomeComponent } from './work-home.component';

describe('Work Home filters', () => {
  it('uses the Home actions with labels and keeps Work ratings independent of the last campaign', () => {
    const activityCampaign = signal({ id: 'previous' });
    const query = signal({ filters: { kind: 'both', category: null as string | null } });
    TestBed.configureTestingModule({ providers: [
      { provide: WorkHomeStore, useValue: { query } }, { provide: CampaignsStore, useValue: { activityCampaign } }
    ] });
    const activities = TestBed.inject(ActivitiesPopupStore);
    const open = vi.spyOn(activities, 'openActivities').mockImplementation(() => {});
    const home = TestBed.runInInjectionContext(() => new WorkHomeComponent()) as any;
    const openFilter = vi.fn();
    home.filterRequested.subscribe(openFilter);
    const items = home.headerItems();
    expect(items.map((item: {label: string}) => item.label)).toEqual(['home.filters', 'ratings', 'chats']);
    expect(items.some((item: {compactOnMobile?: boolean}) => item.compactOnMobile)).toBe(false);
    expect(items[0].counter).toBeNull();
    home.headerAction(items[0]);
    expect(openFilter).toHaveBeenCalledOnce();
    home.headerAction(items[1]);
    expect(activityCampaign()).toBeNull();
    expect(open).toHaveBeenCalledWith('rates', undefined, 'individual-given');
    const game = vi.fn();
    home.gameRequested.subscribe(game);
    home.gameItem = signal({ id: 'home-game' });
    query.set({filters:{kind:'both', category:null}});
    home.headerAction(home.headerItems()[0]);
    expect(game).toHaveBeenCalledOnce();
    home.gameItem = signal(undefined);
    home.headerAction(items[2]);
    expect(open).toHaveBeenCalledWith('chats');
    query.set({ filters: { kind: 'work', category: 'technology' } });
    expect(home.headerItems()[0].counter.value).toBe(2);
    home.ngOnDestroy();
  });

  it('keeps a newly opened filter intact when an older save finishes and reloads Dating on its own apply', async () => {
    const filter = createInitialGameFilter();
    const reload = vi.fn();
    const home = Object.assign(Object.create(HomeComponent.prototype), {
      gameFilterPopupContext: { work: true }, gameFilter: signal(filter), cdr: { markForCheck: vi.fn() },
      activeUserId: () => 'viewer', usersService: { saveUserFilterPreferences: vi.fn() },
      homeSmartList: { reload },
      resetServiceCardState: vi.fn(),
      resetGameStackPaginationState: vi.fn(), syncHomeSmartListQuery: vi.fn()
    });
    const saving = home.onGameFilterPopupClosed(filter);
    const dating = { work: false };
    home.gameFilterPopupContext = dating;
    await saving;
    expect(home.gameFilterPopupContext).toBe(dating);
    expect(reload).not.toHaveBeenCalled();
    await home.onGameFilterPopupClosed(filter);
    expect(reload).toHaveBeenCalledOnce();
    expect(home.gameFilterPopupContext).toBeNull();
  });

  it('saves once on apply, keeps Dating choices and isolates the next profile', async () => {
    TestBed.configureTestingModule({ providers: [
      { provide: CampaignsService, useValue: {} }, { provide: GameService, useValue: {} }
    ] });
    const profile = TestBed.inject(WorkspaceUserProfileStore);
    const store = TestBed.inject(WorkHomeStore);
    const user = Object.assign(new UserDto(), { id: 'viewer' });
    profile.setActiveUserProfile(user);
    const original = { ...createInitialGameFilter(), languages: ['en'], ageMin: 21 };
    const upsert = vi.fn();
    const userService = Object.assign(Object.create(WorkspaceLocalUsersService.prototype), {
      usersRepository: { upsertUserFilterPreferences: upsert, flushToIndexedDb: vi.fn() }, waitForRouteDelay: vi.fn()
    });
    const usersService = Object.create(WorkspaceUsersService.prototype, {
      userProfileStore: { value: profile }, userService: { value: userService }
    });
    const home = Object.create(HomeComponent.prototype, {
      usersService: { value: usersService }, cdr: { value: { markForCheck: vi.fn() } },
      activeUser: { value: () => user }, users: { value: () => [] }, activeUserId: { value: () => user.id },
      workspace: { value: { isWork: () => true } }, isBlockedUser: { value: false }, memberActionsAvailable: { value: true },
      gameFilter: { value: signal(original) }
    });
    home.openFilter();
    await home.onGameFilterPopupClosed(null);
    expect(upsert).not.toHaveBeenCalled();
    expect(store.query().filters).toMatchObject({ kind: 'both', category: null });
    home.openFilter();
    const filter = { ...home.gameFilterPopupContext.filter, campaignKind: 'business', campaignCategory: 'technology' };
    await Promise.all([home.onGameFilterPopupClosed(filter), home.onGameFilterPopupClosed(filter)]);
    expect(upsert).toHaveBeenCalledOnce();
    expect(upsert.mock.calls[0][0]).toBe(user.id);
    expect(LocalUserFilterPreferencesMapper.toDto(upsert.mock.calls[0][1])).toEqual(filter);
    expect(home.localPopup).toBeNull();
    expect(countGameFilterSelections(filter)).toBe(2);
    expect(store.query().filters).toEqual({ userId: 'viewer', kind: 'business', category: 'technology', scope: 'discover' });
    profile.setActiveUserProfile(Object.assign(new UserDto(), { id: 'other' }));
    expect(store.query().filters).toMatchObject({ userId: 'other', kind: 'both', category: null });
    profile.setActiveUserProfile(user);
    expect(profile.resolveUserFilterPreferences(user.id, createInitialGameFilter())).toEqual(filter);
    profile.setUserFilterPreferences(user.id, { campaignKind: 'both', campaignCategory: 'all' });
    expect(store.query().filters).toMatchObject({ kind: 'both', category: null });
  });
});

describe('Work Home campaign cards', () => {
  function setup() {
    const campaign = Object.freeze({ id: 'campaign', ownerUserId: 'owner', category: 'technology', imageUrls: [], viewerRating: 3 });
    const page = vi.fn().mockResolvedValue({ items: [campaign], total: 1 });
    const record = vi.fn();
    const edit = vi.fn();
    TestBed.configureTestingModule({ imports: [HomeModule], providers: [
      { provide: CampaignsService, useValue: { page } },
      { provide: GameService, useValue: { recordUserGameCardRating: record } },
      { provide: CampaignsStore, useValue: { edit } }
    ] });
    const profile = TestBed.inject(WorkspaceUserProfileStore);
    const switchTo = (id: string) => profile.setActiveUserProfile(Object.assign(new UserDto(), { id }));
    switchTo('viewer');
    const home = TestBed.runInInjectionContext(() => new WorkHomeComponent());
    const store = TestBed.inject(WorkHomeStore);
    const query = { ...store.query(), page: 1, pageSize: 10 };
    return { home, store, query, campaign, page, edit, record, switchTo };
  }

  it('updates the visible campaign and its rating details without changing the source record', async () => {
    const { home, query, page, campaign, edit, record, switchTo } = setup();
    const { signal } = new AbortController();
    const { items: [card] } = await firstValueFrom(home['loadPage'](query, { signal }));
    expect(page).toHaveBeenCalledWith('viewer', query, signal);
    const config = home['config'];
    const list = TestBed.createComponent(SmartListComponent<typeof card, typeof query.filters>).componentInstance;
    Object.assign(home, { list });
    Object.assign(list, { config, query, presentation: 'fullscreen' });
    list.replaceVisibleItems([card, { ...card, id: 'next', eagerDetail: { ...card.eagerDetail, id: 'next', viewerRating: 4 } }]);
    expect(config.trackBy!(0, card)).toBe(campaign.id);
    expect(config.groupBy!(card, query)).toBeTruthy();
    home['openDetails'](card.eagerDetail);
    expect(edit).toHaveBeenCalledWith(campaign, true);
    const bar = config.pagination!;
    expect(bar.ratingBarValue!(null, query)).toBe(0);
    expect(bar.ratingBarValue!(list.cursorItem(), query)).toBe(3);
    expect(bar.ratingBarConfig!(null, query)).toBeNull();
    bar.onRatingSelect!(null, 2, query);
    bar.onRatingSelect!({ ...card, eagerDetail: { ...card.eagerDetail, ownerUserId: 'viewer' } }, 2, query);
    expect(record).not.toHaveBeenCalled();
    bar.onRatingSelect!({ ...card, viewerId: '' }, 1, query);
    expect(record).not.toHaveBeenCalled();
    const snapshot: RatingSnapshot = { version: 1, profileType: 'campaign', criteria: { relevance: 7, appeal: 7, clarity: 7, collaboration: 7 }, average: 7 };
    bar.onRatingSelect!(card, 7, query, snapshot);
    expect(record).toHaveBeenCalledWith('viewer', 'owner', 7, 'single', undefined, undefined, undefined, snapshot, 'campaign');
    expect(bar.ratingBarValue!(list.cursorItem(), query)).toBe(7);
    expect(bar.ratingBarConfig!(list.cursorItem(), query)).toMatchObject({ subjectKey: 'viewer:campaign', ratingSnapshot: snapshot });
    expect(campaign.viewerRating).toBe(3);
    await list.moveCursor(1);
    expect(bar.ratingBarValue!(list.cursorItem(), query)).toBe(4);
    await list.moveCursor(-1);
    expect(bar.ratingBarValue!(list.cursorItem(), query)).toBe(7);
    expect(list.cursorItem()!.eagerDetail.viewerRatingSnapshot).toBe(snapshot);
    switchTo('other');
    bar.onRatingSelect!(card, 1, { ...query, filters: { ...query.filters, userId: 'other' } });
    expect(record).toHaveBeenCalledOnce();
    home.ngOnDestroy();
  });

  it('rejects aborted or stale pages before they can replace another profile’s cards', async () => {
    const { home, query, switchTo, store } = setup();
    const controller = new AbortController();
    const pending = firstValueFrom(home['loadPage'](query, { signal: controller.signal }));
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    const stale = firstValueFrom(home['loadPage'](query));
    switchTo('other');
    await expect(stale).rejects.toMatchObject({ name: 'AbortError' });
    await expect(store.page({ page: 1, pageSize: 10 })).rejects.toMatchObject({ name: 'AbortError' });
    home.ngOnDestroy();
  });
});

it('renders Work campaigns in the Home deck and opens the visible card from its details action', async () => {
  const campaign = { id: 'demo', title: 'Design', category: 'creative', imageUrls: [], ownerUserId: 'owner' };
  const page = vi.fn().mockResolvedValue({ items: [campaign], total: 1, nextCursor: null });
  const edit = vi.fn();
  TestBed.configureTestingModule({ providers: [
    { provide: CampaignsService, useValue: { page } },
    { provide: GameService, useValue: {} },
    { provide: CampaignsStore, useValue: { edit } }
  ] });
  TestBed.inject(WorkspaceUserProfileStore).setActiveUserProfile(Object.assign(new UserDto(), { id: 'viewer' }));
  const fixture = TestBed.createComponent(WorkHomeComponent);
  const filter = vi.fn();
  fixture.componentInstance.filterRequested.subscribe(filter);
  fixture.detectChanges();
  fixture.debugElement.query(By.css('app-home-header')).triggerEventHandler('itemSelect', { id: 'home-filter' });
  expect(filter).toHaveBeenCalledOnce();
  const list = fixture.componentInstance['list'];
  await vi.waitFor(() => {
    fixture.detectChanges();
    expect(list.cursorItem()?.id).toBe('demo');
  });
  fixture.debugElement.query(By.css('app-single-card')).triggerEventHandler('detailClick', { userId: 'owner' });
  expect(edit).toHaveBeenCalledWith(campaign, true);
  expect(page).toHaveBeenCalledOnce();
  list.replaceVisibleItems([]);
  fixture.detectChanges();
  expect(fixture.debugElement.query(By.css('app-single-card'))).toBeNull();
  fixture.destroy();
});
