import { TestBed } from '@angular/core/testing';
import { GroupWorkspaceContextService } from '../../../../base/services/groups/group-workspace-context.service';
import { LocalActivityMembersRepository } from '../../repositories/events/activity-members.repository';
import { WorkspaceUsersRepository } from '../../repositories/accounts/workspace-users.repository';
import { LocalRatesRepository } from '../../repositories/affinity/rates.repository';
import { ActivityUtils } from '../../../../base/activity-utils';
import type { UserGameCardsQueryRequest, UserGameSocialCard } from '../../../../contracts/common/activity.interface';
import { LocalGameService } from './game.service';

describe('Local game response timing', () => {
  it('reads the selected group profile when injecting the local service', async () => {
    const whenReady = vi.fn();
    const queryUserById = vi.fn().mockReturnValue(null);
    TestBed.configureTestingModule({ providers: [
      { provide: GroupWorkspaceContextService, useValue: { active: () => ({ profileId: 'group-profile' }) } },
      { provide: WorkspaceUsersRepository, useValue: { whenReady, queryUserById } },
      { provide: LocalActivityMembersRepository, useValue: {} },
      { provide: LocalRatesRepository, useValue: {} }
    ] });
    const service = TestBed.inject(LocalGameService);
    await service.whenReady();
    expect(whenReady).toHaveBeenCalledOnce();
    expect(service.queryGameCardsUsersSnapshot()).toEqual([]);
    expect(queryUserById).toHaveBeenCalledExactlyOnceWith('group-profile');
  });

  it('hydrates and reads the repository during the emulated response delay', async () => {
    let releaseDelay!: () => void;
    const repository = {
      whenReady: vi.fn().mockResolvedValue(undefined),
      queryUserById: vi.fn().mockReturnValue(null)
    };
    const service = Object.assign(Object.create(LocalGameService.prototype), {
      usersRepository: repository,
      waitForRouteDelay: vi.fn(() => new Promise<void>(resolve => { releaseDelay = resolve; }))
    });
    let completed = false;
    const pending = service.queryUserGameCardsByFilter({ userId: 'account' })
      .then((response: any) => { completed = true; return response; });
    await vi.waitFor(() => expect(repository.queryUserById).toHaveBeenCalledWith('account'));
    expect(completed).toBe(false);
    releaseDelay();
    expect((await pending).cards.cardUserIds).toEqual([]);
    expect(repository.whenReady).toHaveBeenCalledOnce();
  });

  it('does not publish the result before slower repository hydration finishes', async () => {
    let releaseRead!: () => void;
    const repository = {
      whenReady: () => new Promise<void>(resolve => { releaseRead = resolve; }),
      queryUserById: vi.fn().mockReturnValue(null)
    };
    const service = Object.assign(Object.create(LocalGameService.prototype), {
      usersRepository: repository, waitForRouteDelay: vi.fn().mockResolvedValue(undefined)
    });
    let completed = false;
    const pending = service.queryUserGameCardsByFilter({ userId: 'account' }).then(() => { completed = true; });
    await Promise.resolve();
    expect(completed).toBe(false);
    expect(repository.queryUserById).not.toHaveBeenCalled();
    releaseRead();
    await pending;
    expect(completed).toBe(true);
  });
});

describe('Local game owner profile', () => {
  it('matches snapshot visibility without loading the directory or exposing private fields', () => {
    const profiles = [
      { id: 'viewer', blockedUserIds: ['blocked'] },
      { id: 'artist', profileStatus: 'public', savedPaymentMethods: ['private'] },
      { id: 'hidden', profileStatus: 'inactive' },
      { id: 'blocked' }, { id: 'blocker', blockedUserIds: ['viewer'] },
      { id: 'group', workspaceGroupId: 'other' }, { id: 'staff', operator: true }
    ];
    const byId = new Map(profiles.map(user => [user.id, user]));
    const usersRepository = { queryUserById: vi.fn((id: string) => byId.get(id)), queryAllUsers: vi.fn(() => profiles) };
    const active = vi.fn<() => { profileId: string } | null>(() => null);
    const service = Object.assign(Object.create(LocalGameService.prototype), {
      usersRepository, workspace: { active, accountUserId: () => 'viewer' }
    }) as LocalGameService;
    expect(service.queryGameCardUserById('artist')).toMatchObject({ id: 'artist' });
    expect(usersRepository.queryUserById).toHaveBeenCalledTimes(2);
    expect(service.queryGameCardUserById('artist')).not.toHaveProperty('savedPaymentMethods');
    for (const id of ['hidden', 'blocked', 'blocker', 'group', 'staff', 'missing', ' ']) {
      expect(service.queryGameCardUserById(id)).toBeNull();
    }
    expect(usersRepository.queryAllUsers).not.toHaveBeenCalled();
    expect(service.queryGameCardsUsersSnapshot().map(user => user.id)).toEqual(['viewer', 'artist']);
    active.mockReturnValue({ profileId: 'group' });
    expect(service.queryGameCardUserById('artist')).toBeNull();
    expect(service.queryGameCardUserById('group')?.id).toBe('group');
    active.mockReturnValue({ profileId: 'missing' });
    expect(service.queryGameCardsUsersSnapshot()).toEqual([]);
    expect(service.queryGameCardUserById('artist')).toBeNull();
  });
});

function candidate(id: string, extra: object = {}) {
  return { id, name: id, profileStatus: 'public', city: 'Oslo', height: '175 cm', age: 30,
    physique: 'Fit', gender: 'woman', languages: ['Danish'], horoscope: 'Leo', traitLabel: 'The Social Charmer', ...extra };
}

function localCards(others = [candidate('a'), candidate('b')], socialCards: UserGameSocialCard[] = []) {
  const viewer = candidate('viewer', { locationCoordinates: { latitude: 0, longitude: 0 } });
  const directory = [viewer, ...others];
  const byId = new Map(directory.map(user => [user.id, user]));
  const repository = {
    queryUserById: vi.fn((id: string) => byId.get(id)), queryAllUsers: vi.fn(() => directory),
    queryGameStackUsers: vi.fn(() => others), whenReady: vi.fn().mockResolvedValue(undefined)
  };
  const membership = {
    didUsersMeet: vi.fn().mockReturnValue(true), queryMetUserIds: vi.fn().mockReturnValue([]),
    queryGameSocialCards: vi.fn(() => socialCards)
  };
  const rates = {
    queryRatedGameCardPairKeys: vi.fn().mockReturnValue([]),
    queryRatedGameCardUserIds: vi.fn().mockReturnValue([]), queryUserRatesByUserId: vi.fn().mockReturnValue([])
  };
  const service = Object.assign(Object.create(LocalGameService.prototype), {
    usersRepository: repository, waitForRouteDelay: vi.fn().mockResolvedValue(undefined),
    activityMembersRepository: membership, ratesRepository: rates,
    workspace: { active: () => null, accountUserId: () => 'viewer' }
  }) as LocalGameService;
  const page = async (filters: Partial<UserGameCardsQueryRequest> = {}) =>
    (await service.queryUserGameCardsByFilter({ userId: ' viewer ', ...filters })).cards;
  return { service, page, repository, membership, rates };
}

describe('local game pages', () => {
  it('distinguishes a missing identity from a hidden profile and forwards meeting queries', async () => {
    const { page, service, repository, membership } = localCards();
    await service.whenReady();
    expect(repository.whenReady).toHaveBeenCalledOnce();
    expect(await page({ userId: ' ' })).toBeNull();
    expect(await page({ userId: 'missing' })).toMatchObject({ filterCount: 0, cardUserIds: [] });
    expect(repository.queryAllUsers).not.toHaveBeenCalled();
    expect(service.didUsersMeet('a', 'b')).toBe(true);
    expect(membership.didUsersMeet).toHaveBeenCalledWith('a', 'b');
    expect(service.queryMetUserIds('a')).toEqual([]);
    expect(membership.queryMetUserIds).toHaveBeenCalledWith('a');
  });

  it('ranks unseen profiles once, excludes existing and mutual contacts and reuses the workspace snapshot', async () => {
    const candidates = [
      candidate('far', { locationCoordinates: { latitude: 30, longitude: 0 } }),
      candidate('near', { locationCoordinates: { latitude: 0, longitude: 0 } }),
      candidate('recent', { statusText: 'recently active' }),
      candidate('new', { statusText: 'New profile' }), candidate('mutual'), candidate('met'), candidate('seen'),
      candidate('unknown', { statusText: null }), candidate('affinity', { affinity: 500000 })
    ];
    const { page, membership, rates, repository } = localCards(candidates, [
      { id: 'm', userId: 'mutual', bridgeUserId: 'met' }, { id: 'x', userId: 'far' }
    ]);
    membership.queryMetUserIds.mockReturnValue(['met']);
    const now = new Date().toISOString();
    rates.queryUserRatesByUserId.mockReturnValueOnce([
      { happenedAtIso: 'invalid' }, { updatedAtIso: now, ownerUserId: 'near', fromUserId: 'new', toUserId: 'recent' },
      { createdAtIso: '2021-01-03T11:00:00Z', ownerUserId: 'new' }, {}
    ]);
    const score = vi.spyOn(ActivityUtils, 'distanceMeters');
    try {
      const result = await page({ excludedCardUserIds: [' seen ', ''], cursor: '8' });
      expect(result?.filterCount).toBe(7);
      expect(result?.cardUserIds.slice(0, 2)).toEqual(['affinity', 'near']);
      expect(result?.cardUserIds.slice(2)).toEqual(['new', 'recent', 'far', 'unknown']);
      expect(repository.queryAllUsers).toHaveBeenCalledOnce();
      expect(score).toHaveBeenCalledTimes(6);
    } finally {
      score.mockRestore();
    }
  });

  it('applies cursor limits after sorting and counts matching profiles before excluding seen entries', async () => {
    const { page } = localCards(Array.from({ length: 60 }, (_, i) => candidate('u' + String(59 - i).padStart(2, '0'))));
    expect((await page({ pageSize: 999, cursor: 'bad' }))?.cardUserIds).toHaveLength(50);
    expect(await page({ pageSize: 0, cursor: '-1' })).toMatchObject({ cardUserIds: ['u00'], nextCursor: '1' });
    expect(await page({ pageSize: 2, cursor: '58' })).toMatchObject({ cardUserIds: ['u58', 'u59'], nextCursor: null });
    expect(await page({ excludedCardUserIds: [' u01 ', 'u00', 'u01'], cursor: '58', pageSize: 1 }))
      .toMatchObject({ filterCount: 60, cardUserIds: ['u02'], nextCursor: '1' });
  });

  it('applies each selected preference, including alias and case normalization and inclusive bounds', async () => {
    const keys = ['interest', 'values', 'smoking', 'drinking', 'workout', 'pets', 'familyPlans', 'children',
      'loveStyle', 'communicationStyle', 'sexualOrientation', 'religion'];
    const rows = keys.map(key => ({ labelKey: 'profile.details.' + key, value: 'sample' }));
    const { page } = localCards([candidate('match', { profileDetails: [{ rows }] })]);
    const filterPreferences = {
      ageMin: 30, ageMax: 30, heightMinCm: 175, heightMaxCm: 175, interests: [' SAMPLE '], values: ['Sample'],
      smoking: ['sample'], drinking: ['sample'], workout: ['sample'], pets: ['sample'], familyPlans: ['sample'],
      children: ['sample'], loveStyles: ['sample'], communicationStyles: ['sample'], sexualOrientations: ['sample'],
      religions: ['sample'], physiques: [' fit '], languages: ['danish'], horoscopes: ['Leo'],
      traitLabels: ['social-charmer'], genders: ['Woman']
    };
    expect((await page({ filterPreferences }))?.cardUserIds).toEqual(['match']);
    for (const [field, value] of Object.entries(filterPreferences)) {
      const mismatch = typeof value === 'number' ? (field.includes('Min') ? value + 1 : value - 1) : ['absent'];
      expect((await page({ filterPreferences: { ...filterPreferences, [field]: mismatch } }))?.filterCount, field).toBe(0);
    }
    const legacy = localCards([candidate('legacy', { height: 'unknown', languages: null, traitLabel: 'custom' })]);
    expect((await legacy.page({ filterPreferences: { traitLabels: ['custom'], languages: [] } }))?.filterCount).toBe(1);
  });

  it('matches either profile or event, canonicalizes rated pairs and pages unseen social cards', async () => {
    const { page, rates } = localCards([candidate('a', { name: 'Ana' }), candidate('b'), candidate('c'), candidate('d')], [
      { id: 'one', userId: 'a', secondaryUserId: 'b' },
      { id: 'two', userId: 'a', bridgeUserId: 'c', eventName: 'Hiking' },
      { id: 'rated', userId: 'd', secondaryUserId: 'a' }, { id: 'self', userId: 'b', secondaryUserId: 'b' },
      { id: 'missing', userId: 'b' }, { id: 'unknown', userId: 'z', secondaryUserId: 'b' }
    ]);
    rates.queryRatedGameCardPairKeys.mockReturnValue(['a:d']);
    const query = { mode: 'outside-network' as const, leftQuery: ' AN ', rightQuery: 'sLo', pageSize: 1,
      filterPreferences: { genders: ['woman'] } };
    expect(await page(query)).toMatchObject({ filterCount: 2, socialCards: [{ id: 'one' }], nextCursor: '1' });
    expect(await page({ ...query, cursor: '1' })).toMatchObject({ socialCards: [{ id: 'two' }], nextCursor: null });
    expect(await page({ ...query, cursor: '8', excludedSocialCardIds: [' one '] }))
      .toMatchObject({ filterCount: 2, socialCards: [{ id: 'two' }] });
    expect(await page({ ...query, leftQuery: 'hiking', rightQuery: null }))
      .toMatchObject({ filterCount: 1, socialCards: [{ id: 'two' }] });
    expect((await page({ ...query, filterPreferences: { ageMax: 18 } }))?.filterCount).toBe(0);
    expect(rates.queryRatedGameCardUserIds).not.toHaveBeenCalled();
  });

  it('can match a saved event when a legacy profile has no name or city', async () => {
    const { page } = localCards([candidate('a', { name: null, city: null }), candidate('b')], [
      { id: 'legacy', userId: ' a ', secondaryUserId: 'b', eventName: 'Hiking' }
    ]);
    const result = await page({
      mode: 'outside-network', leftQuery: 'hiking', rightQuery: 'oslo',
      excludedSocialCardIds: [null as unknown as string, ' ']
    });
    expect(result?.socialCards?.map(card => card.id)).toEqual(['legacy']);
  });

  it('filters both friends in a pair but only the candidate for a mutual contact', async () => {
    const { page, rates } = localCards([
      candidate('a'), candidate('b', { gender: 'man', profileStatus: 'friends only' }), candidate('c')
    ], [
      { id: 'mutual', userId: 'a', bridgeUserId: 'b', socialContext: 'friends-in-common' },
      { id: 'rated', userId: 'c', bridgeUserId: 'b' },
      { id: 'private', userId: 'b', bridgeUserId: 'a' },
      { id: 'missing', userId: 'a' }
    ]);
    rates.queryRatedGameCardUserIds.mockReturnValue(['c']);
    const filterPreferences = { genders: ['woman'] };
    expect(await page({ mode: 'friends-in-common', filterPreferences })).toMatchObject({
      filterCount: 1, socialCards: [{ id: 'mutual' }]
    });
    expect((await page({ mode: 'outside-network' }))?.filterCount).toBe(0);
    expect((await page({ mode: 'separated-friends' }))?.filterCount).toBe(3);
    expect((await page({ mode: 'separated-friends', filterPreferences }))?.filterCount).toBe(0);
  });
});
