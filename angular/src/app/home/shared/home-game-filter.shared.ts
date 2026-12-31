import type { ActivityMemberDTO, UserGameFilterPreferencesDto } from '../../shared/core/contracts/common/activity.interface';

import { GAME_FILTER_HEIGHT_MIN_CM, GAME_FILTER_HEIGHT_MAX_CM } from '../../shared/core/common/game-user-facet';
export { GAME_FILTER_HEIGHT_MIN_CM, GAME_FILTER_HEIGHT_MAX_CM };

export const GAME_FILTER_AGE_MIN = 18;
export const GAME_FILTER_AGE_MAX = 120;
export type GameFilterMenuKind =
  | 'interests'
  | 'values'
  | 'physiques'
  | 'languages'
  | 'genders'
  | 'horoscopes'
  | 'traitLabels'
  | 'smoking'
  | 'drinking'
  | 'workout'
  | 'pets'
  | 'familyPlans'
  | 'children'
  | 'loveStyles'
  | 'communicationStyles'
  | 'sexualOrientations'
  | 'religions';

export interface GameFilterForm extends Pick<UserGameFilterPreferencesDto, 'campaignKind' | 'campaignCategory'> {
  ageMin: number;
  ageMax: number;
  heightMinCm: number;
  heightMaxCm: number;
  interests: string[];
  values: string[];
  physiques: string[];
  languages: string[];
  genders: string[];
  horoscopes: string[];
  traitLabels: string[];
  smoking: string[];
  drinking: string[];
  workout: string[];
  pets: string[];
  familyPlans: string[];
  children: string[];
  loveStyles: string[];
  communicationStyles: string[];
  sexualOrientations: string[];
  religions: string[];
}

export function homeFilterItem(count: number, disabled = false) {
  return {
    id: 'home-filter', label: 'home.filters', layout: 'pill', counterTone: 'alert',
    icon: 'filter_alt', kind: 'action', palette: 'filter', disabled,
    counter: count > 0 ? { value: count, max: 99 } : null,
    ariaLabel: 'home.filters', context: { action: 'filter' }
  } as const;
}

export interface GameType {
  pair: boolean;
  friends: boolean;
  people: readonly ActivityMemberDTO[];
}

export const DEFAULT_GAME_TYPE: GameType = { pair: false, friends: false, people: [] };

export type GameFilterResult = GameFilterForm & { gameType?: GameType };

export interface HomeGameFilterPopupContext {
  gameType?: GameType;
  work?: boolean;
  filter: GameFilterForm;
}

export function createInitialGameFilter(): GameFilterForm {
  return {
    ageMin: GAME_FILTER_AGE_MIN,
    ageMax: GAME_FILTER_AGE_MAX,
    heightMinCm: GAME_FILTER_HEIGHT_MIN_CM,
    heightMaxCm: GAME_FILTER_HEIGHT_MAX_CM,
    interests: [],
    values: [],
    physiques: [],
    languages: [],
    genders: [],
    horoscopes: [],
    traitLabels: [],
    smoking: [],
    drinking: [],
    workout: [],
    pets: [],
    familyPlans: [],
    children: [],
    loveStyles: [],
    communicationStyles: [],
    sexualOrientations: [],
    religions: []
  };
}

export function cloneGameFilter(filter: GameFilterForm): GameFilterForm {
  return {
    ...(filter.campaignKind && { campaignKind: filter.campaignKind }),
    ...(filter.campaignCategory && { campaignCategory: filter.campaignCategory }),
    ageMin: filter.ageMin,
    ageMax: filter.ageMax,
    heightMinCm: filter.heightMinCm,
    heightMaxCm: filter.heightMaxCm,
    interests: [...filter.interests],
    values: [...filter.values],
    physiques: [...filter.physiques],
    languages: [...filter.languages],
    genders: [...filter.genders],
    horoscopes: [...filter.horoscopes],
    traitLabels: [...filter.traitLabels],
    smoking: [...filter.smoking],
    drinking: [...filter.drinking],
    workout: [...filter.workout],
    pets: [...filter.pets],
    familyPlans: [...filter.familyPlans],
    children: [...filter.children],
    loveStyles: [...filter.loveStyles],
    communicationStyles: [...filter.communicationStyles],
    sexualOrientations: [...filter.sexualOrientations],
    religions: [...filter.religions]
  };
}

export function normalizeGameFilter(filter: GameFilterForm): GameFilterForm {
  const minAge = Math.max(GAME_FILTER_AGE_MIN, Math.min(filter.ageMin, filter.ageMax));
  const maxAge = Math.min(GAME_FILTER_AGE_MAX, Math.max(filter.ageMin, filter.ageMax));
  const minHeight = Math.max(GAME_FILTER_HEIGHT_MIN_CM, Math.min(filter.heightMinCm, filter.heightMaxCm));
  const maxHeight = Math.min(GAME_FILTER_HEIGHT_MAX_CM, Math.max(filter.heightMinCm, filter.heightMaxCm));
  return {
    ...cloneGameFilter(filter),
    ageMin: minAge,
    ageMax: maxAge,
    heightMinCm: minHeight,
    heightMaxCm: maxHeight
  };
}

/** Each selected option counts once; each narrowed range counts as one filter. */
export function countGameFilterSelections(filter: GameFilterForm): number {
  const age = filter.ageMin !== GAME_FILTER_AGE_MIN || filter.ageMax !== GAME_FILTER_AGE_MAX;
  const height = filter.heightMinCm !== GAME_FILTER_HEIGHT_MIN_CM || filter.heightMaxCm !== GAME_FILTER_HEIGHT_MAX_CM;
  return Number(age) + Number(height)
    + Object.values(filter).reduce((count: number, value) => count + (Array.isArray(value) ? value.length : 0), 0);
}
