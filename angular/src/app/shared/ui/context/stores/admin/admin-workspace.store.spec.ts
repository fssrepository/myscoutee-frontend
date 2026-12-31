import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { APP_STORAGE_KEYS } from '@fssrepository/myscoutee-base/app/shared/core/common/storage-scope';
import { AppRuntimeStore } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/app/app-runtime.store';
import { UserDto } from '../../../../core/contracts/accounts/workspace-user.interface';
import type { AdminDashboardDto, AdminFeedbackDto, AdminReportedUserDto } from '../../../../core/contracts/administration/admin.interface';
import { ActivityStore } from '../activity/activity.store';
import { WorkspaceUserProfileStore } from '../profile/workspace-user-profile.store';
import { AdminMenuStore } from './admin-menu.store';
import { AdminWorkspaceStore } from './admin-workspace.store';

describe('Admin workspace', () => {
  const key = APP_STORAGE_KEYS.adminSession;
  const counts = { reportsUnresolved: 7, reportsResolved: 3, feedbackUnresolved: 5, feedbackResolved: 2 };
  const entry = (userId: string, reportId = 'r'): AdminReportedUserDto => ({
    userId, name: userId, initials: 'U', gender: 'woman', city: 'Rome', profileStatus: 'public', reportCount: 1,
    reports: [{ id: reportId, targetUserId: userId, reporterName: 'Jo', reporterUserId: 'jo', createdDate: '2026-03-01',
      reason: 'Safety', details: 'details' }]
  });
  const dashboard = (patch: Partial<AdminDashboardDto> = {}): AdminDashboardDto => ({
    activeAdmin: { id: 'moderator', name: 'Alex Lee', initials: '', email: '' },
    reportedUsers: [entry('a')], blockedUsers: [], feedback: [], ...patch
  });

  function setup() {
    const profiles = { getUserProfile: vi.fn(), setActiveUserId: vi.fn(), setProfileExt: vi.fn(),
      getProfileExt: vi.fn(), setUserProfile: vi.fn() };
    const counters = vi.fn(), clear = vi.fn();
    TestBed.configureTestingModule({ providers: [
      { provide: WorkspaceUserProfileStore, useValue: profiles },
      { provide: AppRuntimeStore, useValue: { setStatus: vi.fn() } },
      { provide: ActivityStore, useValue: { patchUserCounterOverrides: counters } },
      { provide: AdminMenuStore, useValue: { clear } }
    ] });
    return { store: TestBed.inject(AdminWorkspaceStore), profiles, counters, clear };
  }

  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.removeItem(key);
  });

  it('handles missing or malformed sessions and clears the active profile and review menus on access loss', () => {
    const { store, profiles, clear } = setup();
    expect(store.currentAdminUserId()).toBe('');
    for (const raw of ['{', 'null', '{"adminUserId":42}']) {
      localStorage.setItem(key, raw);
      expect(store.readStoredAdminId()).toBe('');
    }
    expect(store.prepareSelectedAdminSession('   ')).toBe('');
    expect(store.prepareSelectedAdminSession(' admin ')).toBe('admin');
    expect(store.currentAdminUserId()).toBe('admin');
    store.applyDashboard(dashboard());
    expect(store.currentAdminUserId()).toBe('moderator');
    store.handleAdminAccessDeniedState(' original ');
    expect(store.dashboard()).toBeNull();
    expect(store.accessDenied()).toBe(true);
    expect(store.error()).toContain('admin access');
    expect(profiles.setActiveUserId).toHaveBeenLastCalledWith('original');
    store.handleAdminAccessDeniedState();
    store.setBusy(true);
    store.setError('retry');
    store.setAccessDenied(false);
    expect(store.busy()).toBe(true);
    expect(store.error()).toBe('retry');
    expect(store.accessDenied()).toBe(false);
    store.clearError();
    expect(store.error()).toBe('');
    store.clearAdminSessionState();
    expect(clear).toHaveBeenCalledTimes(3);
    expect(store.readStoredAdminId()).toBe('');
    expect(profiles.setActiveUserId).toHaveBeenLastCalledWith('');
    vi.stubGlobal('localStorage', undefined);
    store.persistAdminSession('test');
    store.clearStoredAdminSession();
    expect(store.readStoredAdminId()).toBe('');
  });

  it('distinguishes access failures, server messages and generic failures', () => {
    const { store } = setup();
    for (const status of [401, 403]) {
      expect(store.adminErrorMessage(new HttpErrorResponse({ status }))).toContain('admin access');
    }
    expect(store.adminErrorMessage(new HttpErrorResponse({ status: 500, error: { message: ' retry ' } }))).toBe('retry');
    expect(store.adminErrorMessage(new HttpErrorResponse({ status: 500, error: { message: ' ' } }))).toContain('unavailable');
    expect(store.adminErrorMessage(new HttpErrorResponse({ status: 504 }))).toContain('unavailable');
    expect(store.adminErrorMessage(new Error('offline'))).toBe('offline');
    expect(store.adminErrorMessage(new Error(' '))).toContain('unavailable');
    expect(store.adminErrorMessage(null)).toContain('unavailable');
  });

  it('normalizes dashboard data, publishes scoped counters and retains the profile extras', () => {
    const { store, profiles, counters } = setup();
    expect(store.menuReviewCounts()).toEqual({ reports: 0, feedback: 0 });
    expect(store.reviewCountsForScope(null)).toBeNull();
    const activeAdminProfile = Object.assign(new UserDto(), {
      name: 'Noel Doe', initials: '', images: [' me ', null, ' '], about: ' hi ', headline: ' help ',
      activities: { chats: 4, chat: { contacts: 2, supportCases: { warned: 2, blocked: 1 } }, adminJobs: 4.5, adminMetrics: 2 }
    });
    profiles.getProfileExt.mockReturnValue({ experienceEntries: ['saved'] });
    const data = store.applyDashboard(dashboard({
      activeAdmin: { id: 'noel', name: 'N', initials: 'N', email: '', images: ['fallback'], headline: ' title ', about: ' bio ' },
      activeAdminProfile, reviewCounts: { ...counts, reportsResolved: -1 }, reviewCountsByScope: { main: counts, g: counts },
      feedback: [{ userImageUrl: ' a ' }, {}] as AdminFeedbackDto[]
    }));
    expect(data.feedback).toEqual([{ userImageUrl: 'a' }, { userImageUrl: null }]);
    expect(data.reviewCounts?.reportsResolved).toBe(0);
    expect(store.reviewCountsForScope('g')).toEqual(counts);
    expect(store.reviewCountsForScope(null)).toEqual(counts);
    expect(store.menuReviewCounts()).toEqual({ reports: 7, feedback: 5 });
    expect(profiles.setProfileExt.mock.calls[0][0]).toMatchObject({
      experienceEntries: ['saved'], profile: { initials: 'ND', gender: 'man', headline: 'help', about: 'hi', images: ['me'] }
    });
    expect(counters.mock.calls[0][1]).toMatchObject({ game: 7, feedback: 5, events: 1, adminJobs: 4, adminMetrics: 2,
      chat: { all: 4, contacts: 2, supportCases: { warned: 2, blocked: 1 } } });
    store.applyDashboard(dashboard({ activeAdminProfile: {} as UserDto, blockedUsers: undefined!, feedback: undefined!, reportedUsers: undefined! }));
    expect(profiles.setProfileExt.mock.calls[1][0].profile).toMatchObject({ initials: 'AL', gender: 'woman', images: [] });
  });

  it('does not replace cached profile information when updating admin counters', () => {
    const { store, profiles, counters } = setup();
    const patch = { adminJobs: 5, adminMetrics: 2 };
    store.applyAdminMenuCounters(null!, patch);
    expect(counters).not.toHaveBeenCalled();
    store.applyAdminMenuCounters('missing', patch);
    expect(profiles.setUserProfile).not.toHaveBeenCalled();
    profiles.getUserProfile.mockReturnValue({ id: 'a', name: '', initials: '', activities: { chats: 3 } });
    store.applyAdminMenuCounters(' a ', patch);
    expect(profiles.setUserProfile.mock.calls[0][0]).toMatchObject({ id: 'a', activities: { ...patch, chats: 3 } });
    store.applyDashboard(dashboard({ activeAdmin: { id: 'a', name: ' ', initials: 'AZ', email: '' } }));
    expect(profiles.setProfileExt.mock.calls[0][0].profile.initials).toBe('AZ');
  });

  it('prioritizes queue evidence over duplicate blocked reports and invalidates each index with its list', () => {
    const { store } = setup();
    expect(store.reportedUser('a')).toBeUndefined();
    expect(store.report('r')).toBeUndefined();
    expect(store.patchModerationUser({ userId: 'a' })).toBeNull();
    store.applyBlockedUsers([entry('before')]);
    expect(store.dashboard()).toBeNull();
    const user = entry('a');
    user.reports[0].reporterImageUrl = ' avatar ';
    user.reports[0].chatMessages = [];
    const duplicate = { ...entry('a'), profileStatus: 'blocked', lastReportedAtIso: '2026-05-01', imageUrl: ' x ' };
    const original = store.applyDashboard(dashboard({ reportedUsers: [user, { ...user, name: 'duplicate' }], blockedUsers: [duplicate, entry('b', 'only')] }));
    expect(store.reportedUser(' a ')).toBe(original.reportedUsers[0]);
    expect(store.blockedUser('a')).toMatchObject({ blockedAtIso: '2026-05-01', imageUrl: 'x' });
    expect(store.report(' r ')).toMatchObject({ reporterImageUrl: 'avatar' });
    expect(store.report('only')?.targetUserId).toBe('b');
    expect(store.reportedUser('b')?.userId).toBe('b');
    expect(store.patchModerationUser(null)).toBeNull();
    expect(store.patchModerationUser({ userId: 'absent' })).toBeNull();
    const changed = store.patchModerationUser({ userId: 'a', profileStatus: 'blocked', blockedAtIso: ' now ',
      hasSupportChat: true, supportChatId: ' help ', supportChatUnread: 2.7 });
    expect(store.blockedUser('a')).toBe(changed);
    expect(store.reportedUser('a')).toBe(changed);
    expect(changed).toMatchObject({ supportChatId: 'help', supportChatUnread: 2, blockedAtIso: 'now' });
    expect(original.reportedUsers[0].profileStatus).toBe('public');
    store.patchModerationUser({ userId: 'a' });
    store.patchModerationUser({ userId: 'b', profileStatus: 'public' });
    expect(store.reportedUser('b')).toBeUndefined();
    expect(store.report('only')).toBeUndefined();
    store.applyBlockedUsers([{ ...entry('c'), reports: undefined! }]);
    expect(store.blockedUser('a')).toBeUndefined();
    expect(store.blockedUser('c')?.reports).toEqual([]);
    store.clearAdminSessionState();
    expect(store.reportedUser('c')).toBeUndefined();
    expect(store.report('r')).toBeUndefined();
  });

  it('sorts a new block once and keeps the previous dashboard immutable', () => {
    const { store } = setup();
    const old = store.applyDashboard(dashboard({ blockedUsers: [
      { ...entry('b'), lastReportedAtIso: '2026-05-01' }, { ...entry('c'), blockedAtIso: '2026-04-01' }, entry('d')
    ] }));
    store.patchModerationUser({ userId: 'a', hasSupportChat: true });
    store.patchModerationUser({ userId: 'a', profileStatus: 'blocked', blockedAtIso: '2026-06-01' });
    expect(store.dashboard()?.blockedUsers[0].userId).toBe('a');
    expect(old.blockedUsers).toHaveLength(3);
    store.patchModerationUser({ userId: 'a', profileStatus: 'public', blockedAtIso: null });
    expect(store.blockedUser('a')).toBeUndefined();
    expect(store.reportedUser('a')?.blockedAtIso).toBeNull();
  });
});
