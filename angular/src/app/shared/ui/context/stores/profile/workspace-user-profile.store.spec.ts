import { TestBed } from '@angular/core/testing';
import { GroupWorkspaceContextService } from '../../../../core/base/services/groups/group-workspace-context.service';
import { UserDto, type UserRealtimeLongPollResponseDto } from '../../../../core/contracts/accounts/workspace-user.interface';
import { ActivityStore, type ActivityCounters } from '../activity/activity.store';
import { WorkspaceUserProfileStore } from './workspace-user-profile.store';

const member = (id = 'member') => Object.assign(new UserDto(), { id, name: ' Chris ' });
const snapshot = (cursor: string | null = 'a'): UserRealtimeLongPollResponseDto => ({
  userId: 'member', cursor, counters: { tickets: 3, impressionsHostChanged: true },
  impressions: { host: { unreadCount: 1 }, member: { unreadCount: 2 } }
});

describe('Workspace profile state', () => {
  let profiles: WorkspaceUserProfileStore;
  let counters: ActivityStore;
  let workspace: GroupWorkspaceContextService;
  beforeEach(() => {
    profiles = TestBed.inject(WorkspaceUserProfileStore);
    counters = TestBed.inject(ActivityStore);
    workspace = TestBed.inject(GroupWorkspaceContextService);
  });
  afterEach(() => TestBed.resetTestingModule());

  it('resolves identity from the profile, current id, session or cached selector in priority order', () => {
    const cached = vi.fn(() => [member('cached')]);
    expect(profiles.resolveActiveUserId(() => null, () => [])).toBe('');
    expect(profiles.resolveActiveUserId(() => null, cached)).toBe('cached');
    expect(profiles.resolveActiveUserId(() => ({ kind: 'demo', userId: ' user ' }) as never, cached)).toBe('user');
    expect(profiles.resolveActiveUserId(() => ({ kind: 'authenticated', profile: member(' actor ') }) as never, cached)).toBe('actor');
    profiles.setActiveUserId('waiting');
    expect(profiles.resolveActiveUserId(() => null, cached)).toBe('waiting');
    profiles.setActiveUserProfile(member());
    expect(profiles.resolveActiveUserId(() => null, cached)).toBe('member');
    expect(cached).toHaveBeenCalledOnce();
    expect(profiles.reportTargetName(' member ', 'fallback', member('other'))).toBe('Chris');
    expect(profiles.reportTargetName('new', 'fallback', member('new'))).toBe('Chris');
    expect(profiles.reportTargetName('other', 'fallback', member())).toBe('fallback');
  });

  it('keeps normalized profile snapshots and saved revisions separate from callers', () => {
    expect(profiles.activeUserProfileExt()).toBeNull();
    expect(profiles.getProfileExt(' ')).toBeNull();
    expect(profiles.getProfileExt('member')).toBeNull();
    profiles.setActiveUserProfile(member(' '));
    profiles.setProfileExt({ profile: member(''), experienceEntries: [] });
    profiles.emitProfileSaved(member(''));
    expect(profiles.profileSaved()).toBeNull();
    expect(profiles.patchActiveUserProfile({ name: 'not loaded' })).toBeNull();
    profiles.setActiveUserId('member');
    expect(profiles.activeUserProfileExt()).toBeNull();
    const user = member(' member ');
    profiles.setProfileExt({ profile: user, experienceEntries: [] });
    expect(profiles.activeUserProfileExt()?.profile.id).toBe('member');
    profiles.getProfileExt('member')!.profile.name = 'external';
    expect(profiles.activeUserProfileExt()?.profile.name).toBe(user.name);
    profiles.emitProfileSaved(user);
    expect(profiles.profileSaved()).toMatchObject({ revision: 1, userId: 'member', previousProfile: null });
    const updated = profiles.patchActiveUserProfile({ name: 'another' })!;
    const last = profiles.patchActiveUserProfile(current => ({ name: current.name + ' name' }))!;
    profiles.emitProfileSaved(last, updated);
    updated.name = 'mutated';
    expect(profiles.profileSaved()).toMatchObject({ revision: 2, profile: { name: 'another name' }, previousProfile: { name: 'another' } });
  });

  it('uses product-specific chat filters and totals, excluding advanced and privileged profiles', () => {
    expect(profiles.activityMenuCounts()).toEqual({ rates: 0, chats: 0, events: 0, assets: 0 });
    expect(profiles.advancedBadgeCount()).toBe(0);
    expect(profiles.activeAdminUser()).toBeNull();
    expect(profiles.isAdminUserProfile(undefined)).toBe(false);
    for (const patch of [{ admin: true }, { hostTier: 'Admin' }, { statusText: 'Admin workspace' }, { id: 'admin' }, { id: 'admin-test' }]) {
      profiles.setActiveUserProfile(Object.assign(member(), patch));
      expect(profiles.activeAdminUser()?.name).toBe('Chris');
      expect(profiles.datingLite()).toBe(false);
    }
    for (const patch of [{ operator: true }, { profileStatus: 'blocked' }, { interfaceMode: 'advanced' }]) {
      profiles.setActiveUserProfile(Object.assign(member(), patch));
      expect(profiles.liteChatCount()).toBeNull();
    }
    const user = member();
    profiles.setActiveUserProfile(user);
    expect(profiles.advancedBadgeCount()).toBe(0);
    Object.assign(user.activities, { chat: { contacts: 3, appSupport: 1, event: 2, groupSupport: 2, campaign: 4, cases: 5 },
      game: 4, chats: 20, menuCounters: { datingAdvanced: 12, groups_hosting: 3, groups_participation: 2 } });
    profiles.setActiveUserProfile(user);
    workspace.membershipTotals.update(totals => ({ ...totals, hosting: 1, participation: 1 }));
    user.activities.menuCounters!['datingAdvanced'] = 99;
    expect(profiles.advancedBadgeCount()).toBe(9);
    profiles.patchUserNotificationPreferences('member', true);
    expect(profiles.advancedBadgeCount()).toBe(9);
    expect(profiles.activityMenuCounts()).toMatchObject({ chats: 4, rates: 4 });
    profiles.patchUserActivityCounters('member', { menuCounters: { datingAdvanced: 8 } });
    expect(profiles.advancedBadgeCount()).toBe(5);
    expect(profiles.activeUserProfile()?.activities.menuCounters).toEqual({
      datingAdvanced: 8, groups_hosting: 3, groups_participation: 2
    });
    counters.patchUserCounterOverrides('member', { menuCounters: { datingAdvanced: 3 }, game: 8 });
    expect(profiles.advancedBadgeCount()).toBe(5);
    expect(profiles.activityMenuCounts().rates).toBe(8);
    workspace.active.set({ groupType: 'work' } as never);
    expect(profiles.liteChatContexts()).toBeNull();
    expect(profiles.advancedBadgeCount()).toBe(0);
    workspace.interfaceModeSwitchEnabled.set(false);
    expect(profiles.liteChatCount()).toBe(12);
    workspace.active.set({ groupType: 'community' } as never);
    expect(profiles.liteChatCount()).toBe(13);
    counters.patchUserCounterOverrides('member', { chat: { contacts: 1 } } as Partial<ActivityCounters>);
    expect(profiles.liteChatCount()).toBe(1);
  });

  it('applies preferences and activity badges to both representations when loaded', () => {
    for (const id of [' ', 'unknown']) {
      expect(profiles.patchUserNotificationPreferences(id, true)).toBeNull();
      expect(profiles.patchUserActivityCounters(id, { tickets: 1 })).toBeNull();
    }
    profiles.setActiveUserProfile(member());
    expect(profiles.patchUserNotificationPreferences(' member ', true)?.notificationPreferences?.muted).toBe(true);
    profiles.setProfileExt({ profile: profiles.activeUserProfile()!, experienceEntries: [] });
    profiles.patchProfilePreference('member', { interfaceMode: 'advanced' });
    profiles.applyUserRealtimeProfileStatus(' ', 'inactive');
    profiles.applyUserRealtimeProfileStatus('member', undefined);
    profiles.applyUserRealtimeProfileStatus('other', 'inactive');
    profiles.applyUserRealtimeProfileStatus('member', 'inactive');
    const before = profiles.activeUserProfile();
    profiles.applyUserRealtimeProfileStatus('member', 'inactive');
    expect(profiles.activeUserProfile()).toBe(before);
    const updated = profiles.patchUserActivityCounters('member', {
      tickets: 3.8, feedback: Number.NaN, game: -4,
      event: { all: 8 }, asset: { all: 4 }, feedbackCounts: { pending: 1 }
    } as Partial<ActivityCounters>)!;
    updated.activities.tickets = 18;
    expect(profiles.activeUserProfileExt()?.profile).toMatchObject({
      profileStatus: 'inactive', notificationPreferences: { muted: true },
      activities: { tickets: 3, game: 0, feedbackCounts: { pending: 1 }, event: { all: 8 }, asset: { all: 4 } }
    });
    expect(profiles.activityMenuCounts()).toMatchObject({ events: 8, assets: 4 });
  });

  it('normalizes game filter preferences and keeps cleared filters account-specific', () => {
    const defaults = { ageMin: 18, ageMax: 70, languages: [' English '] };
    expect(profiles.resolveUserFilterPreferences('', defaults)).toEqual({ ...defaults, languages: ['English'] });
    profiles.setUserFilterPreferences('', defaults);
    profiles.setUserFilterPreferences('one', { ageMin: 32.9 });
    profiles.setUserFilterPreferences('two', { ageMin: 20 });
    expect(profiles.resolveUserFilterPreferences(' one ', defaults)).toEqual({ ageMin: 32, ageMax: 70, languages: ['English'] });
    profiles.clearUserFilterPreferences('');
    profiles.clearUserFilterPreferences('one');
    profiles.clearUserFilterPreferences('one');
    expect(profiles.getUserFilterPreferences('one')).toBeNull();
    expect(profiles.getUserFilterPreferences('two')).toEqual({ ageMin: 20 });
  });

  it('drops stale coordinates, including when only the longitude was edited', () => {
    const coords = { latitude: 3, longitude: 4 };
    profiles.applyUserRealtimeLocation('unknown', coords);
    profiles.setActiveUserProfile(member());
    const token = profiles.captureUserLocationSyncToken('member');
    profiles.applyUserRealtimeLocation('member', coords, { ...token, userId: 'other' });
    profiles.applyUserRealtimeLocation('member', coords, { ...token, longitude: 1 });
    expect(profiles.activeUserProfile()?.locationCoordinates).toBeUndefined();
    profiles.applyUserRealtimeLocation('member', coords, token);
    const current = profiles.activeUserProfile();
    profiles.applyUserRealtimeLocation('member', coords);
    expect(profiles.activeUserProfile()).toBe(current);
    profiles.applyUserRealtimeLocation('member', { ...coords, longitude: 6 });
    expect(profiles.captureUserLocationSyncToken('member').longitude).toBe(6);
  });

  it('clears only the seen impression badges, including an outstanding poll and repeats of its cursor', () => {
    profiles.setActiveUserProfile(Object.assign(member(), { impressions: { score: 9 } }));
    expect(profiles.getUserImpressions('member')?.score).toBe(9);
    profiles.setActiveUserProfile(member());
    profiles.setUserImpressions('', { score: 3 });
    expect(profiles.getUserImpressions('member')).toBeNull();
    expect(profiles.getUserImpressions(' ')).toBeNull();
    profiles.setUserImpressions('member', { score: 4 });
    expect(profiles.getUserImpressions('member')).toEqual({ score: 4 });
    profiles.clearUserImpressionChangeFlags('');
    profiles.markUserRealtimeImpressionsClosed('');
    profiles.markUserRealtimeImpressionsClosed('member');
    profiles.applyUserRealtimeSnapshot(' ', snapshot());
    expect(profiles.getUserRealtimeCursor('')).toBeNull();
    expect(profiles.getUserImpressionChangeFlags('')).toEqual({ host: false, member: false });
    profiles.applyUserRealtimeSnapshot('member', snapshot());
    expect(profiles.getUserImpressionChangeFlags('member')).toEqual({ host: true, member: false });
    profiles.markUserRealtimeImpressionsClosed('member');
    profiles.applyUserRealtimeSnapshot('member', snapshot());
    expect(profiles.getUserImpressions('member')?.host?.unreadCount).toBe(0);
    profiles.setUserRealtimePollInFlight(true);
    profiles.markUserRealtimeImpressionsClosed('member');
    profiles.applyUserRealtimeSnapshot('member', snapshot('b'));
    profiles.setUserRealtimePollInFlight(false);
    expect(profiles.getUserRealtimeCursor(' member ')).toBe('b');
    expect(profiles.getUserImpressions('member')?.member?.unreadCount).toBe(0);
    profiles.applyUserRealtimeSnapshot('member', { ...snapshot('b'), impressions: {} });
    expect(profiles.getUserImpressionChangeFlags('member')).toEqual({ host: false, member: false });
    profiles.applyUserRealtimeSnapshot('member', { ...snapshot('c'), counters: { impressionsMemberChanged: true } });
    profiles.applyUserRealtimeSnapshot('member', snapshot(null));
    expect(profiles.getUserRealtimeCursor('member')).toBe('c');
    expect(profiles.getUserImpressionChangeFlags('member')).toEqual({ host: true, member: true });
    expect(profiles.getUserImpressions('member')?.member?.unreadCount).toBe(2);
  });

  it('leaves a newer local badge untouched when the poll still delivers impression and payment data', () => {
    const other = counters.captureUserCounterSyncToken('other');
    profiles.applyUserRealtimeSnapshot('member', snapshot(), other);
    expect(profiles.getUserRealtimeCursor('member')).toBeNull();
    profiles.applyUserRealtimeSnapshot('other', { ...snapshot(), userId: 'other', paymentTotals: {} as never }, other);
    expect(counters.getUserCounterOverride('other', 'tickets')).toBe(3);
    profiles.setActiveUserProfile(member());
    const stale = counters.captureUserCounterSyncToken('member');
    counters.setUserCounterOverride('member', 'tickets', 9);
    profiles.applyUserRealtimeSnapshot('member', { ...snapshot(), paymentTotals: {
      incoming: { EUR: 4 }, outgoing: { EUR: 5 }, all: { EUR: 9 }
    } as never }, stale);
    expect(counters.getUserCounterOverride('member', 'tickets')).toBe(9);
    expect(profiles.activeUserProfile()?.paymentTotals?.all).toEqual({ EUR: 9 });
    profiles.applyUserRealtimeSnapshot('member', snapshot('next'), counters.captureUserCounterSyncToken('member'));
    expect(profiles.activeUserProfile()?.activities.tickets).toBe(3);
    expect(profiles.activeUserProfile()?.paymentTotals?.all).toEqual({ EUR: 9 });
  });
});
