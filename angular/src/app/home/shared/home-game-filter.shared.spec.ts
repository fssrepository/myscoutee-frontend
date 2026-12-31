import { describe, expect, it } from 'vitest';
import { UserDto } from '../../shared/core/contracts/accounts/workspace-user.interface';
import { APP_STATIC_DATA } from '../../shared/core/common/app-static-data';
import { SeedUserBuilder } from '../../shared/core/local/seed/builders/accounts/user-seed.builder';
import { getGameUserFacet, matchesGameFilter, resolvePersonalityTraitId } from '../../shared/core/common/game-user-facet';
import { WorkspaceUsersMapper } from '../../shared/core/local/source/mappers/accounts/workspace-user.mapper';
import { defaultUserGameFilterPreferences } from '../../shared/core/contracts/common/activity.interface';
import { countGameFilterSelections, createInitialGameFilter } from './home-game-filter.shared';

function profile(value: string, id = 'configured-account'): UserDto {
  const user = new UserDto();
  user.id = id;
  user.profileDetails = [{ title: 'Relationships', rows: [
    { labelKey: 'profile.details.children', value, privacy: 'Public', options: [] }
  ] }];
  return user;
}

describe('saved game-filter profile facets', () => {
  it.each(['man', 'woman'] as const)('counts the initial Home filter once for a %s', gender => {
    const filter = { ...createInitialGameFilter(), ...defaultUserGameFilterPreferences(gender) };
    expect(countGameFilterSelections(filter)).toBe(1);
    expect(countGameFilterSelections({ ...filter, genders: [] })).toBe(0);
  });

  it.each([['No', 'no'], ['Yes', 'yes'], ['Prefer not to say', 'prefer not to say']])(
    'uses persisted %s for configured accounts', (stored, expected) => {
      expect(getGameUserFacet(profile(stored)).children).toBe(expected);
    }
  );
  it('handles incomplete imported rows and keeps the first value for repeated fields', () => {
    expect(resolvePersonalityTraitId(undefined)).toBeNull();
    const person = profile('Yes');
    Object.assign(person, { gender: undefined, traitLabel: undefined });
    person.profileDetails!.unshift({ title: 'Missing rows' } as NonNullable<UserDto['profileDetails']>[number]);
    const rows = person.profileDetails![1].rows;
    rows.push({ ...rows[0], value: 'No' }, Object.assign({ ...rows[0], labelKey: 'profile.details.pets' }, { value: undefined }));
    expect(getGameUserFacet(person)).toMatchObject({ children: 'yes', pets: '', gender: '' });
    expect(matchesGameFilter(person, { ...createInitialGameFilter(), traitLabels: ['unknown'] })).toBe(false);
  });

  it('uses edited demo profile values and preserves an explicit clear', () => {
    expect(getGameUserFacet(profile('Yes', 'u1')).children).toBe('yes');
    expect(getGameUserFacet(profile('', 'u1')).children).toBe('');
  });
  it('does not infer personal data for an unseeded real profile', () => {
    const user = profile('');
    delete user.profileDetails;
    expect(getGameUserFacet(user).children).toBe('');
    expect(getGameUserFacet(user).sexualOrientation).toBe('');
  });
  it('preserves all 50 seeded local users through the repository mapper', () => {
    const seeded = SeedUserBuilder.buildExpandedDemoUsers(50);
    for (const user of seeded) {
      const facet = getGameUserFacet(WorkspaceUsersMapper.toDto(user));
      const prior = APP_STATIC_DATA.homeUserFacetById[user.id];
      if (prior) expect(facet).toEqual({ ...prior, gender: user.gender });
      else expect(facet).toEqual({ gender: user.gender, interests: [], values: [], smoking: 'never', drinking: 'never',
        workout: 'weekly', pets: 'all pets welcome', familyPlans: 'open to both', children: 'no',
        loveStyle: 'slow-burn connection', communicationStyle: 'direct + warm',
        sexualOrientation: 'straight', religion: 'not religious' });
    }
  });
  it('seed preparation preserves existing and explicitly cleared profile details', () => {
    for (const details of [profile('Yes').profileDetails!, []]) {
      const seed = {...SeedUserBuilder.buildExpandedDemoUsers(1)[0], profileDetails: details};
      expect(SeedUserBuilder.withSeededProfileDetails(seed).profileDetails).toBe(details);
    }
  });
  it('local filtering uses the same saved values after edits and clears', () => {
    for (const record of SeedUserBuilder.buildExpandedDemoUsers(50)) {
      const user = WorkspaceUsersMapper.toDto(record);
      expect(matchesGameFilter(user, {children: [getGameUserFacet(user).children]})).toBe(true);
      expect(matchesGameFilter(user, {children: ['unmatched']})).toBe(false);
    }
    expect(matchesGameFilter(profile('Yes', 'u1'), {children: ['no']})).toBe(false);
    expect(matchesGameFilter(profile('Yes', 'u1'), {children: ['yes']})).toBe(true);
    expect(matchesGameFilter(profile('', 'u1'), {children: ['no']})).toBe(false);
    expect(matchesGameFilter(profile('', 'u1'), {children: []})).toBe(true);
  });
  it('reads saved multi-select values and lifestyle details', () => {
    const user = profile('No');
    user.profileDetails![0].rows.push(
      { labelKey: 'profile.details.interest', value: '#Travel, #Sports', privacy: 'Public', options: [] },
      { labelKey: 'profile.details.values', value: 'Family-first, Community-driven', privacy: 'Public', options: [] },
      { labelKey: 'profile.details.smoking', value: 'Occasionally', privacy: 'Public', options: [] }
    );
    expect(getGameUserFacet(user).interests).toEqual(['#Travel', '#Sports']);
    expect(getGameUserFacet(user).values).toEqual(['Family-first', 'Community-driven']);
    expect(getGameUserFacet(user).smoking).toBe('occasionally');
  });
});

it('counts narrowed height and age ranges independently and handles missing heights', () => {
  const filter = createInitialGameFilter();
  expect(countGameFilterSelections(filter)).toBe(0);
  const user = profile('Yes');
  user.height = '182 cm';
  expect(matchesGameFilter(user, { heightMinCm: 183 })).toBe(false);
  user.height = '';
  expect(matchesGameFilter(user, { heightMinCm: 183 })).toBe(true);
  user.height = '251';
  expect(matchesGameFilter(user, { heightMaxCm: 250 })).toBe(true);
  user.height = '39';
  expect(matchesGameFilter(user, { heightMinCm: 40 })).toBe(true);
  expect(countGameFilterSelections({ ...filter, heightMinCm: 150 })).toBe(1);
  expect(countGameFilterSelections({ ...filter, heightMaxCm: 190, ageMax: 40 })).toBe(2);
});
