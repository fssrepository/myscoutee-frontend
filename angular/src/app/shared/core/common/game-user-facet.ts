import { profileDetailValues } from './profile-detail-values';
import { APP_STATIC_DATA } from './app-static-data';
import type { UserGameFilterPreferencesDto } from '../contracts/common/activity.interface';
import type { UserDto } from '../contracts/accounts/workspace-user.interface';

export const GAME_FILTER_HEIGHT_MIN_CM = 40;
export const GAME_FILTER_HEIGHT_MAX_CM = 250;

export interface GameUserFacet {
  gender: string;
  interests: string[];
  values: string[];
  smoking: string;
  drinking: string;
  workout: string;
  pets: string;
  familyPlans: string;
  children: string;
  loveStyle: string;
  communicationStyle: string;
  sexualOrientation: string;
  religion: string;
}

export function getGameUserFacet(
  user: UserDto
): GameUserFacet {
  const details = profileDetailValues(user.profileDetails);
  const detail = (field: string) => details.get(`profile.details.${field}`.toLowerCase()) ?? '';
  const list = (field: string) => detail(field).split(',').map(value => value.trim()).filter(Boolean);
  return {
    gender: (details.get('profile.gender') ?? user.gender ?? '').toLowerCase(),
    interests: list('interest'),
    values: list('values'),
    smoking: detail('smoking').toLowerCase(),
    drinking: detail('drinking').toLowerCase(),
    workout: detail('workout').toLowerCase(),
    pets: detail('pets').toLowerCase(),
    familyPlans: detail('familyPlans').toLowerCase(),
    children: detail('children').toLowerCase(),
    loveStyle: detail('loveStyle').toLowerCase(),
    communicationStyle: detail('communicationStyle').toLowerCase(),
    sexualOrientation: detail('sexualOrientation').toLowerCase(),
    religion: detail('religion').toLowerCase()
  };
}

function matchesOption(options: string[] | undefined, target: string | undefined): boolean {
  if (!options?.length) return true;
  const normalized = target?.trim().toLowerCase();
  return options.some(option => option.trim().toLowerCase() === normalized);
}

function matchesAny(options: string[] | undefined, values: string[]): boolean {
  return !options?.length || values.some(value => matchesOption(options, value));
}

function within(value: number, min?: number, max?: number): boolean {
  return (!Number.isFinite(min) || value >= min!) && (!Number.isFinite(max) || value <= max!);
}

export function matchesGameFilter(user: UserDto, filter: UserGameFilterPreferencesDto | null): boolean {
  if (!filter) return true;
  if (!within(user.age, filter.ageMin, filter.ageMax)) return false;
  const height = Number.parseInt(user.height, 10);
  if (Number.isFinite(height) && !within(Math.max(GAME_FILTER_HEIGHT_MIN_CM, Math.min(GAME_FILTER_HEIGHT_MAX_CM, height)), filter.heightMinCm, filter.heightMaxCm)) return false;
  if (!matchesOption(filter.physiques, user.physique)
    || !matchesOption(filter.horoscopes, user.horoscope)
    || !matchesAny(filter.languages, user.languages ?? [])) return false;
  if (filter.traitLabels?.length) {
    const trait = resolvePersonalityTraitId(user.traitLabel) ?? user.traitLabel;
    if (!matchesOption(filter.traitLabels.map(value => resolvePersonalityTraitId(value) ?? value), trait)) return false;
  }
  const facet = getGameUserFacet(user);
  return matchesOption(filter.genders, facet.gender)
    && matchesAny(filter.interests, facet.interests)
    && matchesAny(filter.values, facet.values)
    && matchesOption(filter.smoking, facet.smoking)
    && matchesOption(filter.drinking, facet.drinking)
    && matchesOption(filter.workout, facet.workout)
    && matchesOption(filter.pets, facet.pets)
    && matchesOption(filter.familyPlans, facet.familyPlans)
    && matchesOption(filter.children, facet.children)
    && matchesOption(filter.loveStyles, facet.loveStyle)
    && matchesOption(filter.communicationStyles, facet.communicationStyle)
    && matchesOption(filter.sexualOrientations, facet.sexualOrientation)
    && matchesOption(filter.religions, facet.religion);
}

export function resolvePersonalityTraitId(label: string | undefined): string | null {
    const normalized = `${label ?? ''}`.trim().toLowerCase();
    if (!normalized) {
      return null;
    }
    const direct = APP_STATIC_DATA.personalityTraitCatalog.find(trait =>
      trait.id === normalized
      || trait.label.toLowerCase() === normalized
      || trait.aliases.some(alias => alias.toLowerCase() === normalized)
    );
    if (direct) {
      return direct.id;
    }
    const byWordTail = APP_STATIC_DATA.personalityTraitCatalog.find(trait =>
      normalized.endsWith(trait.label.toLowerCase())
      || trait.aliases.some(alias => normalized.endsWith(alias.toLowerCase()))
    );
    return byWordTail?.id ?? null;
  }
