import { PrivacyPolicyService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/privacy-policy.service';
import { describe, expect, it, vi } from 'vitest';
import { SideMenuComponent } from './side-menu.component';

function controller() {
  const component = Object.create(SideMenuComponent.prototype) as any;
  component.privacyPolicy = {
    isPrivacyConsentCurrent: PrivacyPolicyService.prototype.isPrivacyConsentCurrent,
    loadConsent: vi.fn().mockResolvedValue(null),
    syncAnonymousEntryConsent: vi.fn().mockResolvedValue(false)
  };
  component.appSetupStore = { privacyMissing: { set: vi.fn() } };
  component.userProfileStore = { activeUserProfile: vi.fn(() => null), activeUserId: () => 'firebase-uid' };
  component.groupWorkspaces = { context: { accountId: vi.fn((id: string) => id) } };
  component.profileStore = {
    privacyConsentRequiredKey: () => '', settingsPopup: () => null,
    clearPrivacyConsentRequirement: vi.fn(), closeSettingsPopup: vi.fn(), requirePrivacyConsent: vi.fn()
  };
  component.activeUserLoadState = () => ({ status: 'success' });
  component.currentRoutePathRef = () => '/game';
  component.privacyConsentCheckToken = 0;
  component.privacyConsentCheckKeyRef = () => 'current';
  component.openSettingsPopup = vi.fn();
  return component;
}
describe('privacy consent after profile hydration', () => {
  afterEach(() => document.getElementById('myscoutee-consent-auto')?.remove());
  it.each([false, true])('does not automatically require/open consent when off, including load failure (%s)', failed => {
    const flag = document.createElement('script');
    flag.id = 'myscoutee-consent-auto'; flag.textContent = '0'; document.head.appendChild(flag);
    const component = controller();
    if (failed) component.privacyPolicy.loadConsent.mockRejectedValue(new Error('offline'));
    return component.ensureActivePrivacyConsent('backend-profile', { id: 'privacy', version: 2 }, 'current').then(() => {
      expect(component.openSettingsPopup).not.toHaveBeenCalled();
      expect(component.profileStore.requirePrivacyConsent).not.toHaveBeenCalled();
      expect(component.appSetupStore.privacyMissing.set).toHaveBeenCalledWith(true);
    });
  });
  it('does not use the Firebase bootstrap UID before a persisted profile arrives', () => {
    const component = controller();
    expect(component.privacyConsentAccountId()).toBe('');
    expect(component.groupWorkspaces.context.accountId).not.toHaveBeenCalled();
    component.userProfileStore.activeUserProfile.mockReturnValue({ id: 'backend-profile' });
    expect(component.privacyConsentAccountId()).toBe('backend-profile');
  });
  it('ignores a cached Firebase profile until the current session hydration succeeds', () => {
    const component = controller();
    component.userProfileStore.activeUserProfile.mockReturnValue({ id: 'firebase-uid' });
    component.activeUserLoadState = () => ({ status: 'loading' });
    expect(component.privacyConsentAccountId()).toBe('');
    expect(component.groupWorkspaces.context.accountId).not.toHaveBeenCalled();
    component.userProfileStore.activeUserProfile.mockReturnValue({ id: 'backend-profile' });
    component.activeUserLoadState = () => ({ status: 'success' });
    expect(component.privacyConsentAccountId()).toBe('backend-profile');
  });
  it('does not reopen accepted consent and dismisses a stale required window', async () => {
    const component = controller();
    component.profileStore.privacyConsentRequiredKey = () => 'previous';
    component.profileStore.settingsPopup = () => 'privacy';
    component.privacyPolicy.loadConsent.mockResolvedValue({ revisionId: 'privacy', revisionVersion: 1 });
    await component.ensureActivePrivacyConsent('backend-profile', { id: 'privacy', version: 1 }, 'current');
    expect(component.openSettingsPopup).not.toHaveBeenCalled();
    expect(component.privacyPolicy.syncAnonymousEntryConsent).not.toHaveBeenCalled();
    expect(component.profileStore.closeSettingsPopup).toHaveBeenCalledWith({ force: true });
  });
  it('keeps a privacy document opened voluntarily for reading', async () => {
    const component = controller();
    component.profileStore.settingsPopup = () => 'privacy';
    component.privacyPolicy.loadConsent.mockResolvedValue({ revisionId: 'privacy', revisionVersion: 1 });
    await component.ensureActivePrivacyConsent('backend-profile', { id: 'privacy', version: 1 }, 'current');
    expect(component.profileStore.closeSettingsPopup).not.toHaveBeenCalled();
  });
  it('does not open account consent on the landing page or after returning there', async () => {
    const component = controller();
    let resolveConsent!: (value: null) => void;
    component.privacyPolicy.loadConsent.mockReturnValue(new Promise<null>(resolve => { resolveConsent = resolve; }));
    const pending = component.ensureActivePrivacyConsent('backend-profile', { id: 'privacy', version: 2 }, 'current');
    component.currentRoutePathRef = () => '/entry';
    resolveConsent(null);
    await pending;
    expect(component.openSettingsPopup).not.toHaveBeenCalled();
    expect(component.privacyPolicy.syncAnonymousEntryConsent).not.toHaveBeenCalled();
    expect(component.isCurrentPrivacyConsentCheck('current', 1)).toBe(false);
    component.currentRoutePathRef = () => '/';
    expect(component.isCurrentPrivacyConsentCheck('current', 1)).toBe(false);
  });
  it.each(['missing', 'outdated', 'failed'])('flags %s consent without interrupting the session', async outcome => {
    const component = controller();
    if (outcome === 'outdated') component.privacyPolicy.loadConsent.mockResolvedValue({ revisionId: 'privacy', revisionVersion: 1 });
    if (outcome === 'failed') component.privacyPolicy.loadConsent.mockRejectedValue(new Error('offline'));
    await component.ensureActivePrivacyConsent('backend-profile', { id: 'privacy', version: 2 }, 'current');
    expect(component.privacyPolicy.syncAnonymousEntryConsent).toHaveBeenCalledTimes(outcome === 'failed' ? 0 : 1);
    expect(component.appSetupStore.privacyMissing.set).toHaveBeenCalledWith(true);
    expect(component.profileStore.requirePrivacyConsent).toHaveBeenCalledWith('current');
    expect(component.openSettingsPopup).not.toHaveBeenCalled();
  });
});

describe('Privacy consent after entry', () => {
  const revision = { id: 'privacy', version: 2 };

  it('clears the missing state when the anonymous entry consent is synchronized', async () => {
    const component = controller();
    component.privacyPolicy.syncAnonymousEntryConsent.mockResolvedValue(true);
    await component.ensureActivePrivacyConsent('member', revision, 'current');
    expect(component.appSetupStore.privacyMissing.set).toHaveBeenCalledWith(false);
    expect(component.profileStore.clearPrivacyConsentRequirement).toHaveBeenCalledOnce();
  });

  it.each([true, false])('ignores a stale anonymous synchronization, successful=%s', async success => {
    const component = controller();
    component.privacyPolicy.syncAnonymousEntryConsent.mockImplementation(async () => {
      component.currentRoutePathRef = () => '/entry';
      if (!success) throw new Error('offline');
      return true;
    });
    await component.ensureActivePrivacyConsent('member', revision, 'current');
    expect(component.appSetupStore.privacyMissing.set).not.toHaveBeenCalled();
    expect(component.profileStore.requirePrivacyConsent).not.toHaveBeenCalled();
  });

  it('keeps only the active account and revision open when dismissing settings', () => {
    const component = controller();
    let account = 'owner';
    component.groupWorkspaces.context.accountId = () => account;
    component.privacyPolicy.activeRevision = () => revision;
    component.closeSettingsPopup();
    component.profileStore.privacyConsentRequiredKey = () => 'owner::privacy:v2';
    component.closeSettingsPopup();
    account = 'new';
    component.closeSettingsPopup();
    account = '';
    component.closeSettingsPopup();
    account = 'owner';
    component.privacyPolicy.activeRevision = () => null;
    component.closeSettingsPopup();
    expect(component.profileStore.closeSettingsPopup.mock.calls.map(([option]: [{ keepPrivacyOpen: boolean }]) =>
      option.keepPrivacyOpen)).toEqual([false, true, false, false, false]);
  });
});
