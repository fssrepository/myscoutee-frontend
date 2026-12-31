import type { UserDto } from '../contracts/accounts/workspace-user.interface';
import { UserProfileState } from './user-profile-state';

describe('UserProfileState operator visibility', () => {
  it('keeps an operator out of game and rating visibility', () => {
    const operator = profile('public', { operator: true });

    expect(UserProfileState.isPublicGameProfile(operator)).toBe(false);
    expect(UserProfileState.isInsideNetworkGameProfile(operator)).toBe(false);
    expect(UserProfileState.isActivityRateVisibleProfile(operator)).toBe(false);
  });

  it('keeps profiles with Game off out of discovery and preserves activity rating eligibility', () => {
    for (const status of ['public', 'friends only', 'inactive'] as const) {
      const paused = {
        ...profile(status),
        gameSettings: { enabled: false, newContacts: false, met: false, excludeAfterSecondMeeting: false }
      };
      expect(UserProfileState.isPublicGameProfile(paused)).toBe(false);
      expect(UserProfileState.isInsideNetworkGameProfile(paused)).toBe(false);
      expect(UserProfileState.isActivityRateVisibleProfile(paused)).toBe(status !== 'inactive');
    }
  });

  it('preserves ordinary Member and Admin status semantics', () => {
    const member = profile('public');
    const friendsOnlyMember = profile('friends only');
    const admin = profile('public', { admin: true });

    expect(UserProfileState.isPublicGameProfile(member)).toBe(true);
    expect(UserProfileState.isInsideNetworkGameProfile(member)).toBe(true);
    expect(UserProfileState.isInsideNetworkGameProfile(friendsOnlyMember)).toBe(true);
    expect(UserProfileState.isActivityRateVisibleProfile(friendsOnlyMember)).toBe(true);
    expect(UserProfileState.isPublicGameProfile(admin)).toBe(true);
    expect(UserProfileState.isActivityRateVisibleProfile(admin)).toBe(true);
  });

  it('excludes lifecycle-deleted, blocked and inactive profiles even when an older local seed retained a visible profileStatus', () => {
    for (const status of ['D', 'B', 'I'] as const) {
      for (const profileStatus of ['public', 'friends only'] as const) {
        const user = { ...profile(profileStatus), status };
        expect(UserProfileState.isPublicGameProfile(user)).toBe(false);
        expect(UserProfileState.isInsideNetworkGameProfile(user)).toBe(false);
        expect(UserProfileState.isActivityRateVisibleProfile(user)).toBe(false);
      }
    }
  });

  it('preserves hard-hidden status handling for non-operators', () => {
    const blocked = profile('blocked');

    expect(UserProfileState.isPublicGameProfile(blocked)).toBe(false);
    expect(UserProfileState.isInsideNetworkGameProfile(blocked)).toBe(false);
    expect(UserProfileState.isActivityRateVisibleProfile(blocked)).toBe(false);
  });
});

function profile(
  profileStatus: UserDto['profileStatus'],
  overrides: Partial<Pick<UserDto, 'operator' | 'admin'>> = {}
): Pick<UserDto, 'profileStatus' | 'operator' | 'admin'> {
  return {
    profileStatus,
    ...overrides
  };
}

describe('Demo profile data and friend selection', () => {
  it('checks lifecycle codes before the legacy profile label', () => {
    expect(UserProfileState.isPublicGameProfile({ ...profile('friends only'), status: 'A' })).toBe(true);
    expect(UserProfileState.isPublicGameProfile({ ...profile('public'), status: 'F' })).toBe(false);
    expect(UserProfileState.isInsideNetworkGameProfile({ ...profile('public'), status: 'F' })).toBe(true);
    expect(UserProfileState.isInsideNetworkGameProfile(JSON.parse('{}'))).toBe(false);
  });
  it.each([
    { name: 'Ann' },
    { birthday: '2000-01-01' },
    { city: 'Paris' },
    { height: '175' },
    { physique: 'fit' },
    { languages: ['de'] },
    { images: ['a'] },
    { profileDetails: [{ rows: [{ value: 'blue' }] }] },
    { completion: 2 },
    { profileFormVersion: 1 }
  ])('recognizes existing data in %j', data => {
    expect(UserProfileState.isEmptyOnboardingProfile(data as Partial<UserDto>)).toBe(false);
  });
  it('handles incomplete imports and explicit new-profile flags', () => {
    const row = JSON.parse('{"languages":[null],"images":[null],"profileDetails":[{},{"rows":[{}]}]}');
    expect(UserProfileState.isEmptyOnboardingProfile(row)).toBe(true);
    for (const statusText of ['New', ' New Profile ']) {
      expect(UserProfileState.isEmptyOnboardingProfile({ statusText, completion: 5 })).toBe(true);
    }
  });
  it('uses the same pair in either direction and never selects a blank or self', () => {
    expect(UserProfileState.isFriendOfActiveUser('', 'a')).toBe(false);
    expect(UserProfileState.isFriendOfActiveUser(' a ', 'a')).toBe(false);
    expect(UserProfileState.isFriendOfActiveUser('a', 'b')).toBe(
      UserProfileState.isFriendOfActiveUser('b', 'a')
    );
  });
  it('returns the same leaders for reversed rosters and a single fallback, with or without a visible owner', () => {
    const owner = { id: 'me', gender: 'woman' as const, city: 'Berlin' };
    const users = [
      owner,
      { ...owner, id: '' },
      { ...owner, id: 'empty', city: '' },
      ...Array.from({ length: 300 }, (_, i) => ({
        id: 'u' + i,
        city: i % 2 ? 'Berlin' : 'Paris',
        gender: i % 3 ? ('woman' as const) : ('man' as const)
      }))
    ];
    const choose = UserProfileState.friendUsersForActiveUser.bind(UserProfileState);
    const top = choose(users, 'me', 8, owner);
    expect(top).toHaveLength(8);
    expect(choose([...users].reverse(), 'me', 8, owner)).toEqual(top);
    expect(choose(users, 'me', 1, owner)).toEqual(top.slice(0, 1));
    expect(choose(users, 'me', 8, undefined)).toHaveLength(8);
    expect(choose(users, ' ', 8, owner)).toEqual([]);
    expect(choose(users, 'me', 0, owner)).toEqual([]);
    expect(choose(users.slice(0, 3), 'me', 8, owner)).toEqual([]);
  });
  it('orders equal scores by id', () => {
    const a = { id: 'Aa', gender: 'woman' as const, city: 'Berlin' };
    const b = { ...a, id: 'BB' };
    expect(UserProfileState.friendUsersForActiveUser([b, a], 'me', 1, undefined)).toEqual([a]);
    expect(UserProfileState.friendUsersForActiveUser([a, b], 'me', 1, undefined)).toEqual([a]);
  });
});
