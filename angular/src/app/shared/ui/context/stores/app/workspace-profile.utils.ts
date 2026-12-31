import { CAMPAIGN_KINDS, CAMPAIGN_CATEGORIES } from '../../../../core/contracts/campaigns/campaign.interface';
import { workspaceChatCounters } from '../../../../core/common/workspace-chat-counters';
import { supportCaseCounters } from '@fssrepository/myscoutee-base/app/shared/core/common/chat-counters';
import { cloneImpressions } from '../../../../core/base/builders/accounts/user-impressions.builder';
import { ActivityUtils } from '../../../../core/base/activity-utils';

import type { UserGameFilterPreferencesDto } from '../../../../core/contracts/common/activity.interface';
import type {
  ProfileExtDto,
  UserDto,
  UserSupportCaseCountersDto
} from '../../../../core/contracts/accounts/workspace-user.interface';
import type {
  ActivityCounters,
  ActivityAssetCounters,
  ActivityChatCounters,
  ActivityEventCounters,
  ActivityFeedbackCounters,
  ActivitySupportCaseCounters
} from '../activity/activity.store';
import type { UserProfileAdminUserDto } from '../profile/workspace-user-profile.store';

export function actionableSupportCount(cases: UserSupportCaseCountersDto | undefined): number {
  return normalizeCounterValue(cases?.pending) + normalizeCounterValue(cases?.warned)
    + normalizeCounterValue(cases?.picked) + normalizeCounterValue(cases?.blocked);
}

/** Same actionable menu total for the profile avatar and its group workspace. */
export function profileMenuBadgeCount(
  user: UserDto,
  overrides: Partial<ActivityCounters>,
  scope: 'all' | 'group' = 'all'
): number {
  const counters = { ...user.activities, ...overrides };
  if (user.admin) {
    return ['game', 'feedback', 'adminJobs', 'adminMetrics'].reduce((total, key) =>
      total + normalizeCounterValue(counters[key as keyof ActivityCounters]), 0)
      + actionableSupportCount(counters.chat?.supportCases);
  }
  // event.all already contains invitations/hosting; those menu shortcuts must not be added again.
  return ['feedback', 'paymentRefundsPending',
      ...(scope === 'group' ? [] : ['cars', 'accommodation', 'supplies', 'tickets'])]
      .reduce((total, key) => total + normalizeCounterValue(counters[key as keyof ActivityCounters]), 0)
    + normalizeCounterValue(counters.event?.all)
    + normalizeCounterValue(counters.menuCounters?.['feed'])
    + normalizeCounterValue(counters.menuCounters?.['followed'])
    + (scope === 'group' ? 0 : normalizeCounterValue(counters.menuCounters?.['groups_hosting'])
      + normalizeCounterValue(counters.menuCounters?.['groups_participation']));
}

export function normalizeCounterValue(value: unknown): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.trunc(Number(value)));
}

export function normalizeFilterPreferences(
  preferences: UserGameFilterPreferencesDto
): UserGameFilterPreferencesDto {
  const normalizeNumber = (value: unknown): number | undefined => {
    if (!Number.isFinite(value)) {
      return undefined;
    }
    return Math.max(0, Math.trunc(Number(value)));
  };
  const normalizeStringArray = (values: unknown): string[] | undefined => {
    if (!Array.isArray(values)) {
      return undefined;
    }
    const normalized = values
      .map(value => String(value).trim())
      .filter(value => value.length > 0);
    return normalized.length > 0 ? normalized : [];
  };
  const normalizeGenderArray = (values: unknown): Array<'woman' | 'man'> | undefined => {
    if (!Array.isArray(values)) {
      return undefined;
    }
    const normalized = values
      .map(value => String(value).trim().toLowerCase())
      .filter((value): value is 'woman' | 'man' => value === 'woman' || value === 'man');
    return normalized.length > 0 ? normalized : [];
  };

  const normalized: UserGameFilterPreferencesDto = {};
  const { campaignKind, campaignCategory } = preferences;
  if (campaignKind && CAMPAIGN_KINDS.includes(campaignKind)) normalized.campaignKind = campaignKind;
  if (campaignCategory && (campaignCategory === 'all' || CAMPAIGN_CATEGORIES.includes(campaignCategory))) {
    normalized.campaignCategory = campaignCategory;
  }
  const ageMin = normalizeNumber(preferences.ageMin);
  const ageMax = normalizeNumber(preferences.ageMax);
  const heightMinCm = normalizeNumber(preferences.heightMinCm);
  const heightMaxCm = normalizeNumber(preferences.heightMaxCm);
  if (ageMin !== undefined) {
    normalized.ageMin = ageMin;
  }
  if (ageMax !== undefined) {
    normalized.ageMax = ageMax;
  }
  if (heightMinCm !== undefined) {
    normalized.heightMinCm = heightMinCm;
  }
  if (heightMaxCm !== undefined) {
    normalized.heightMaxCm = heightMaxCm;
  }

  const interests = normalizeStringArray(preferences.interests);
  const values = normalizeStringArray(preferences.values);
  const physiques = normalizeStringArray(preferences.physiques);
  const languages = normalizeStringArray(preferences.languages);
  const genders = normalizeGenderArray(preferences.genders);
  const horoscopes = normalizeStringArray(preferences.horoscopes);
  const traitLabels = normalizeStringArray(preferences.traitLabels);
  const smoking = normalizeStringArray(preferences.smoking);
  const drinking = normalizeStringArray(preferences.drinking);
  const workout = normalizeStringArray(preferences.workout);
  const pets = normalizeStringArray(preferences.pets);
  const familyPlans = normalizeStringArray(preferences.familyPlans);
  const children = normalizeStringArray(preferences.children);
  const loveStyles = normalizeStringArray(preferences.loveStyles);
  const communicationStyles = normalizeStringArray(preferences.communicationStyles);
  const sexualOrientations = normalizeStringArray(preferences.sexualOrientations);
  const religions = normalizeStringArray(preferences.religions);

  if (interests) {
    normalized.interests = interests;
  }
  if (values) {
    normalized.values = values;
  }
  if (physiques) {
    normalized.physiques = physiques;
  }
  if (languages) {
    normalized.languages = languages;
  }
  if (genders) {
    normalized.genders = genders;
  }
  if (horoscopes) {
    normalized.horoscopes = horoscopes;
  }
  if (traitLabels) {
    normalized.traitLabels = traitLabels;
  }
  if (smoking) {
    normalized.smoking = smoking;
  }
  if (drinking) {
    normalized.drinking = drinking;
  }
  if (workout) {
    normalized.workout = workout;
  }
  if (pets) {
    normalized.pets = pets;
  }
  if (familyPlans) {
    normalized.familyPlans = familyPlans;
  }
  if (children) {
    normalized.children = children;
  }
  if (loveStyles) {
    normalized.loveStyles = loveStyles;
  }
  if (communicationStyles) {
    normalized.communicationStyles = communicationStyles;
  }
  if (sexualOrientations) {
    normalized.sexualOrientations = sexualOrientations;
  }
  if (religions) {
    normalized.religions = religions;
  }

  return normalized;
}

export function cloneChatCounters(
  counters: UserDto['activities']['chat'] | null | undefined
): ActivityChatCounters {
  return workspaceChatCounters(counters, normalizeCounterValue);
}

export function cloneSupportCaseCounters(
  counters: UserSupportCaseCountersDto | null | undefined
): ActivitySupportCaseCounters {
  return supportCaseCounters(counters, normalizeCounterValue);
}

export function cloneProfileExt(profileExt: ProfileExtDto): ProfileExtDto {
  return {
    profile: cloneUserProfile(profileExt.profile),
    experienceEntries: (profileExt.experienceEntries ?? []).map(entry => ({ ...entry }))
  };
}

export function cloneUserProfile(user: UserDto): UserDto {
  return {
    ...user,
    locationCoordinates: user.locationCoordinates ? { ...user.locationCoordinates } : undefined,
    notificationDevices: user.notificationDevices?.map(device => ({ ...device })),
    languages: [...(user.languages ?? [])],
    images: [...(user.images ?? [])],
    profileDetails: cloneProfileDetails(user.profileDetails),
    notificationPreferences: user.notificationPreferences
      ? {
        muted: user.notificationPreferences.muted === true
      }
      : undefined,
    paymentTotals: user.paymentTotals
      ? {
        outgoing: { ...(user.paymentTotals.outgoing ?? {}) },
        incoming: { ...(user.paymentTotals.incoming ?? {}) },
        all: { ...(user.paymentTotals.all ?? {}) }
      }
      : undefined,
    activities: {
      ...ActivityUtils.copyActivityCounts(user.activities),
      menuCounters: user.activities?.menuCounters ? { ...user.activities.menuCounters } : undefined,
      notifications: user.activities?.notifications ?? 0,
      paymentRefundsPending: user.activities?.paymentRefundsPending ?? 0,
      contactRequestsPending: user.activities?.contactRequestsPending ?? 0,
      blockedCount: user.activities?.blockedCount ?? 0,
      chat: cloneChatCounters(user.activities?.chat),
      event: cloneEventCounters(user.activities?.event),
      asset: cloneAssetCounters(user.activities?.asset),
      feedbackCounts: cloneFeedbackCounters(user.activities?.feedbackCounts),
      adminJobs: user.activities?.adminJobs ?? 0,
      adminMetrics: user.activities?.adminMetrics ?? 0
    },
    impressions: user.impressions ? cloneImpressions(user.impressions) : undefined
  };
}

export function adminUserFromProfile(profile: UserDto | null): UserProfileAdminUserDto | null {
  const id = `${profile?.id ?? ''}`.trim();
  if (!id || !profile) {
    return null;
  }
  const name = `${profile.name ?? ''}`.trim() || 'Admin';
  return {
    id,
    name,
    initials: `${profile.initials ?? ''}`.trim() || 'AD',
    email: `${id}@myscoutee.local`,
    headline: profile.headline ?? null,
    about: profile.about ?? null,
    images: [...(profile.images ?? [])]
  };
}

export function cloneEventCounters(counters: Partial<ActivityEventCounters> | undefined | null): ActivityEventCounters {
  return {
    all: normalizeCounterValue(Number(counters?.all) || 0),
    active: normalizeCounterValue(Number(counters?.active) || 0),
    pending: normalizeCounterValue(Number(counters?.pending) || 0),
    invitations: normalizeCounterValue(Number(counters?.invitations) || 0),
    hosting: normalizeCounterValue(Number(counters?.hosting) || 0),
    drafts: normalizeCounterValue(Number(counters?.drafts) || 0),
    watchlist: normalizeCounterValue(Number(counters?.watchlist) || 0),
    trash: normalizeCounterValue(Number(counters?.trash) || 0)
  };
}

export function cloneAssetCounters(counters: Partial<ActivityAssetCounters> | undefined | null): ActivityAssetCounters {
  return {
    all: normalizeCounterValue(counters?.all),
    cars: normalizeCounterValue(Number(counters?.cars) || 0),
    accommodation: normalizeCounterValue(Number(counters?.accommodation) || 0),
    supplies: normalizeCounterValue(Number(counters?.supplies) || 0),
    tickets: normalizeCounterValue(Number(counters?.tickets) || 0),
    carsPending: normalizeCounterValue(Number(counters?.carsPending) || 0),
    accommodationPending: normalizeCounterValue(Number(counters?.accommodationPending) || 0),
    suppliesPending: normalizeCounterValue(Number(counters?.suppliesPending) || 0)
  };
}

export function cloneFeedbackCounters(
  counters: Partial<ActivityFeedbackCounters> | undefined | null
): ActivityFeedbackCounters {
  return {
    ownEvents: normalizeCounterValue(Number(counters?.ownEvents) || 0),
    pending: normalizeCounterValue(Number(counters?.pending) || 0),
    feedbacked: normalizeCounterValue(Number(counters?.feedbacked) || 0),
    removed: normalizeCounterValue(Number(counters?.removed) || 0)
  };
}

function cloneProfileDetails(groups: UserDto['profileDetails']): UserDto['profileDetails'] {
  if (!groups) {
    return undefined;
  }
  return groups.map(group => ({
    title: `${group.title ?? ''}`,
    rows: (group.rows ?? []).map(row => ({
      labelKey: `${row.labelKey ?? ''}`,
      value: `${row.value ?? ''}`,
      privacy: row.privacy,
      options: [...(row.options ?? [])]
    }))
  }));
}
