import { cloneImpressions } from '../../../../core/base/builders/accounts/user-impressions.builder';
import { UserDto } from '../../../../core/contracts/accounts/workspace-user.interface';
import {
  adminUserFromProfile, cloneAssetCounters, cloneEventCounters, cloneFeedbackCounters,
  cloneProfileExt, cloneSupportCaseCounters, cloneUserProfile, normalizeCounterValue,
  normalizeFilterPreferences, profileMenuBadgeCount
} from './workspace-profile.utils';

describe('workspace profile attention', () => {
  it('counts event attention once even when hosting and invitations have separate shortcuts', () => {
    const profile = new UserDto();
    Object.assign(profile.activities, {
      game: 2, chats: 3, feedback: 1, invitations: 3, hosting: 2, events: 7,
      event: { all: 7, invitations: 3, hosting: 2 }, notifications: 50
    });
    expect(profileMenuBadgeCount(profile, {})).toBe(8);
    expect(profileMenuBadgeCount(profile, { chats: 0 })).toBe(8);
    expect(profile.activities.chats).toBe(3);
  });

  it('counts personal assets once and excludes contact and block shortcuts', () => {
    const profile = new UserDto();
    Object.assign(profile.activities, {
      chats: 1, paymentRefundsPending: 2, contactRequestsPending: 3, blockedCount: 6,
      cars: 1, accommodation: 2, supplies: 3, tickets: 4
    });
    expect(profileMenuBadgeCount(profile, {}, 'group')).toBe(2);
    expect(profileMenuBadgeCount(profile, {})).toBe(12);
  });

  it('uses the actionable support buckets for administrators and omits solved and aggregate counts', () => {
    const profile = new UserDto();
    profile.admin = true;
    Object.assign(profile.activities, {
      chats: 100, game: 1, feedback: 2, adminJobs: 3, adminMetrics: 4,
      chat: { supportCases: { pending: 1, warned: 2, picked: 3, blocked: 4, solved: 25, all: 35 } }
    });
    expect(profileMenuBadgeCount(profile, {})).toBe(20);
    expect(profileMenuBadgeCount(profile, { adminJobs: 0 })).toBe(17);
  });

  it('ignores malformed and negative badge values without rounding a fractional count up', () => {
    expect([NaN, Infinity, -1, null, '3', 1.99].map(normalizeCounterValue)).toEqual([0, 0, 0, 0, 0, 1]);
    expect(cloneAssetCounters({ cars: -3, accommodationPending: 2.8, tickets: Infinity }))
      .toMatchObject({ cars: 0, accommodationPending: 2, tickets: 0, suppliesPending: 0 });
    expect(cloneEventCounters({ active: 3.9, all: NaN, drafts: -1 }))
      .toMatchObject({ active: 3, all: 0, drafts: 0, invitations: 0 });
    expect(cloneFeedbackCounters({ ownEvents: 1, pending: -1 }))
      .toEqual({ ownEvents: 1, pending: 0, feedbacked: 0, removed: 0 });
    expect(cloneSupportCaseCounters(undefined)).toMatchObject({ pending: 0, solved: 0, blocked: 0 });
  });
});

describe('workspace profile filters', () => {
  it('keeps the selected work category and the explicit all option', () => {
    for (const campaignCategory of ['technology', 'all'] as const) {
      const selection = { campaignKind: 'work' as const, campaignCategory };
      expect(normalizeFilterPreferences(selection)).toEqual(selection);
    }
  });

  it('retains explicit cleared lists while leaving absent fields untouched', () => {
    expect(normalizeFilterPreferences({})).toEqual({});
    expect(normalizeFilterPreferences({ interests: [' '], genders: ['invalid'], languages: [] }))
      .toEqual({ interests: [], genders: [], languages: [] });
  });

  it('keeps normalized finite age and height boundaries and rejects invalid ones', () => {
    expect(normalizeFilterPreferences({ ageMin: 21.9, ageMax: 44.1, heightMinCm: -1, heightMaxCm: 185.7 }))
      .toEqual({ ageMin: 21, ageMax: 44, heightMinCm: 0, heightMaxCm: 185 });
    expect(normalizeFilterPreferences({ ageMin: NaN, heightMaxCm: Infinity })).toEqual({});
  });

  it('normalizes gender values and trims filter labels without editing the saved selections', () => {
    const input = {
      genders: [' Woman ', 'ignored', 'MAN'], interests: [' hiking ', ''], languages: [' Hu ', 'en'],
      values: [' trust '], physiques: [' athletic '], horoscopes: [' Leo '], traitLabels: [' curious '],
      smoking: [' no '], drinking: [' rarely '], workout: [' often '], pets: [' cat '],
      familyPlans: [' maybe '], children: [' no '], loveStyles: [' time '],
      communicationStyles: [' chat '], sexualOrientations: [' bi '], religions: [' none ']
    };
    const saved = structuredClone(input);
    expect(normalizeFilterPreferences(input)).toEqual({
      genders: ['woman','man'], interests: ['hiking'], languages: ['Hu','en'],
      values: ['trust'], physiques: ['athletic'], horoscopes: ['Leo'], traitLabels: ['curious'],
      smoking: ['no'], drinking: ['rarely'], workout: ['often'], pets: ['cat'], familyPlans: ['maybe'],
      children: ['no'], loveStyles: ['time'], communicationStyles: ['chat'], sexualOrientations: ['bi'], religions: ['none']
    });
    expect(input).toEqual(saved);
  });
});

describe('workspace profile snapshots', () => {
  it('handles incomplete profile records and missing currency and field lists', () => {
    const profile = { id: 'a', paymentTotals: {}, profileDetails: [{}, { rows: [{}] }] } as UserDto;
    const copy = cloneProfileExt({ profile } as Parameters<typeof cloneProfileExt>[0]);
    expect(copy.experienceEntries).toEqual([]);
    expect(copy.profile.paymentTotals).toEqual({ incoming: {}, outgoing: {}, all: {} });
    expect(copy.profile.profileDetails).toEqual([
      { title: '', rows: [] }, { title: '', rows: [{ labelKey: '', value: '', options: [], privacy: undefined }] }
    ]);
    expect(adminUserFromProfile(profile)).toMatchObject({
      name: 'Admin', initials: 'AD', headline: null, about: null, images: []
    });
  });

  it('detaches devices and experience entries when a profile is edited', () => {
    const device = { id: 'phone' };
    const job = { id: 'job' };
    const profile = Object.assign(new UserDto(), { notificationDevices: [device] });
    const copy = cloneProfileExt({ profile, experienceEntries: [job as never] });
    expect(copy.profile.notificationDevices?.[0]).toEqual(device);
    expect(copy.profile.notificationDevices?.[0]).not.toBe(device);
    expect(copy.experienceEntries[0]).toEqual(job);
    expect(copy.experienceEntries[0]).not.toBe(job);
  });

  it('isolates profile edits from the previously saved images, options and notification preferences', () => {
    const profile = new UserDto();
    profile.images = ['one.webp'];
    profile.languages = ['hu'];
    profile.profileDetails = [{ title: 'Details', rows: [
      { labelKey: 'pets', value: 'Cat', privacy: 'Friends', options: ['Cat'] }
    ] }];
    profile.notificationPreferences = { muted: true };
    const copy = cloneUserProfile(profile);
    copy.images!.push('two.webp');
    copy.languages.pop();
    copy.profileDetails![0].rows[0].options.push('Dog');
    copy.profileDetails![0].rows[0].privacy = 'Public';
    copy.notificationPreferences!.muted = false;
    expect(profile.images).toEqual(['one.webp']);
    expect(profile.languages).toEqual(['hu']);
    expect(profile.profileDetails[0].rows[0]).toMatchObject({ options: ['Cat'], privacy: 'Friends' });
    expect(profile.notificationPreferences.muted).toBe(true);
  });

  it('isolates a partial profile with no details from edits to shared counters and coordinates', () => {
    const profile = new UserDto();
    Object.assign(profile, { profileDetails: undefined, locationCoordinates: { latitude: 12, longitude: 34 }, impressions: { score: 55 } });
    profile.activities.menuCounters = { feed: 3 };
    const copy = cloneUserProfile(profile);
    expect(copy.profileDetails).toBeUndefined();
    expect(copy.impressions?.score).toBe(55);
    expect(copy.impressions).not.toBe(profile.impressions);
    expect(copy.activities.menuCounters).not.toBe(profile.activities.menuCounters);
    expect(copy.locationCoordinates).not.toBe(profile.locationCoordinates);
  });

  it('isolates currency totals, chat channels and support cases between snapshots', () => {
    const profile = new UserDto();
    profile.paymentTotals = { incoming: { EUR: 4 }, outgoing: { USD: 6 }, all: { EUR: 4, USD: 6 } };
    profile.activities.chat = { event: 3, cases: 1, supportCases: { pending: 1 } };
    const copy = cloneUserProfile(profile);
    copy.paymentTotals!.incoming['EUR'] = 7;
    copy.paymentTotals!.outgoing['USD'] = 9;
    copy.paymentTotals!.all['EUR'] = 0;
    copy.activities.chat!.supportCases!.pending = 0;
    expect(copy.activities.chat).toMatchObject({ event: 3, cases: 1, groupSupport: 0 });
    expect(profile.activities.chat.supportCases?.pending).toBe(1);
    expect(profile.paymentTotals).toEqual({ incoming: { EUR: 4 }, outgoing: { USD: 6 }, all: { EUR: 4, USD: 6 } });
  });

  it('detaches impression traits and badges without creating a missing section', () => {
    const host = { vibeBadges: ['welcome'], personalityTraits: [{ id: 'a', label: 'Warm' }] };
    const copy = cloneImpressions({ host, score: 50 });
    expect(copy.score).toBe(50);
    copy.host!.personalityTraits![0].label = 'Changed';
    copy.host!.vibeBadges!.pop();
    expect(host.personalityTraits[0].label).toBe('Warm');
    expect(host.vibeBadges).toEqual(['welcome']);
    expect(copy.member).toBeUndefined();
  });

  it('rejects missing administrator identities and supplies display defaults only for identified profiles', () => {
    const profile = new UserDto();
    profile.id = '   ';
    expect(adminUserFromProfile(profile)).toBeNull();
    expect(adminUserFromProfile(null)).toBeNull();
    profile.id = ' admin-4 ';
    profile.name = ' ';
    profile.initials = '';
    expect(adminUserFromProfile(profile)).toMatchObject({
      id: 'admin-4', email: 'admin-4@myscoutee.local', name: 'Admin', initials: 'AD'
    });
  });
});
