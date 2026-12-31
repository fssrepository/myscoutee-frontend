import { signal } from '@angular/core';
import { EntryPageComponent } from './entry-page.component';
import { APP_STORAGE_KEYS } from '@fssrepository/myscoutee-base/app/shared/core/common/storage-scope';
import { automaticPrivacyConsentEnabled } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/privacy-policy.service';
import { reportBackendReadiness } from '@fssrepository/myscoutee-base/app/shared/core/common/backend-connectivity';
import { environment } from '../../../../environments/environment';

// Admission tests use prototype fixtures; component creation is covered separately.
beforeEach(() => {
  const prototype = EntryPageComponent.prototype as unknown as {
    ensureFirebaseAuthPopupLoaded(): Promise<void>;
    ensureOnboardingPopupLoaded(): Promise<void>;
  };
  vi.spyOn(prototype, 'ensureFirebaseAuthPopupLoaded').mockResolvedValue(undefined);
  vi.spyOn(prototype, 'ensureOnboardingPopupLoaded').mockResolvedValue(undefined);
});
afterEach(() => vi.restoreAllMocks());

it('releases the admin selector when its lazy workspace cannot be initialized', async () => {
  const selection = { userId: 'admin', mode: 'admin', complete: vi.fn(), fail: vi.fn() };
  const component = Object.assign(Object.create(EntryPageComponent.prototype), {
    injector: { get: vi.fn(() => { throw new Error('Workspace initialization failed'); }) },
    sessionService: { startDemoSession: vi.fn(), startTrackedDemoSession: vi.fn() },
    router: { navigateByUrl: vi.fn() }
  });

  await component.onDemoUserSelected(selection);

  expect(selection.fail).toHaveBeenCalledOnce();
  expect(selection.complete).not.toHaveBeenCalled();
  expect(component.sessionService.startDemoSession).not.toHaveBeenCalled();
  expect(component.sessionService.startTrackedDemoSession).not.toHaveBeenCalled();
  expect(component.router.navigateByUrl).not.toHaveBeenCalled();
});

describe('nginx automatic consent switch', () => {
  beforeEach(() => {
    const flag = document.createElement('script');
    flag.id = 'myscoutee-consent-auto'; flag.textContent = '0';
    document.head.appendChild(flag);
  });
  afterEach(() => document.getElementById('myscoutee-consent-auto')?.remove());

  it('skips login prompting without manufacturing consent', async () => {
    const component = Object.assign(Object.create(EntryPageComponent.prototype), {
      entryNetworkUnavailable: false, entryPrivacyLoading: true,
      privacyPolicy: { state: () => null, activeRevision: () => ({ id: 'privacy', version: 1 }) },
      loadEntryConsentState: () => null, loadEntryContent: vi.fn(),
      entryConsentPopupOpen: false, landingContentRequestToken: 1,
      endEntryPrivacyLoadingWindow: vi.fn(), syncEntryPrivacyApprovalsForRevision: vi.fn(),
      changeDetectorRef: { markForCheck: vi.fn() }, onEntryConsentStateChanged: vi.fn()
    });
    const saved = localStorage.getItem(APP_STORAGE_KEYS.entryConsent);
    component.finishEntryPrivacyLoad(1);
    expect(component.showEntryConsentPopup).toBe(false);
    expect(await component.ensureEntryConsent()).toBe(true);
    expect(component.loadEntryContent).not.toHaveBeenCalled();
    expect(component.hasEntryConsent).toBe(false);
    expect(component.onEntryConsentStateChanged).toHaveBeenCalledWith(false);
    expect(localStorage.getItem(APP_STORAGE_KEYS.entryConsent)).toBe(saved);
  });

  it('keeps a manually opened consent editable after the policy finishes loading', () => {
    const component = Object.assign(Object.create(EntryPageComponent.prototype), {
      entryNetworkUnavailable: false, landingContentRequestToken: 1,
      privacyPolicy: { state: () => null }, loadEntryContent: vi.fn(),
      syncEntryPrivacyApprovalsForRevision: vi.fn(), endEntryPrivacyLoadingWindow: vi.fn(),
      changeDetectorRef: { markForCheck: vi.fn() }, onEntryConsentStateChanged: vi.fn(),
      loadEntryConsentState: () => null
    });
    component.openEntryConsentPopup();
    component.finishEntryPrivacyLoad(1);
    expect(component.showEntryConsentPopup).toBe(true);
    expect(component.entryConsentViewOnly).toBe(false);
  });

  it.each(['1', '', '<!--# echo var="myscoutee_consent_auto" -->', 'invalid'])('keeps the original behavior for %s', value => {
    document.getElementById('myscoutee-consent-auto')!.textContent = value;
    expect(automaticPrivacyConsentEnabled()).toBe(true);
  });
  it('keeps the original behavior without the nginx snapshot', () => {
    document.getElementById('myscoutee-consent-auto')!.remove();
    expect(automaticPrivacyConsentEnabled()).toBe(true);
  });
});

describe('entry consent visibility while the policy loads', () => {
  afterEach(() => localStorage.removeItem(APP_STORAGE_KEYS.entryConsent));

  it.each(['current', 'outdated', 'missing'] as const)('checks %s consent before opening the popup', async saved => {
    if (saved !== 'missing') {
      localStorage.setItem(APP_STORAGE_KEYS.entryConsent, JSON.stringify({
        version: saved === 'current' ? 'privacy:privacy:v2' : 'privacy:privacy:v1',
        accepted: true, acceptedAtIso: '2026-10-12T12:00:00Z'
      }));
    }
    let revision: { id: string; version: number } | null = null;
    let finish!: () => void;
    const content = new Promise<void>(resolve => { finish = resolve; });
    const opened: boolean[] = [];
    let visible = false;
    const component = Object.assign(Object.create(EntryPageComponent.prototype), {
      entryNetworkUnavailable: false, entryPrivacyLoading: true, entryConsentViewOnly: false,
      privacyPolicy: { state: () => revision, activeRevision: () => revision },
      loadEntryContent: vi.fn(() => content.then(() => {
        revision = { id: 'privacy', version: 2 };
        component.entryPrivacyLoading = false;
      }))
    });
    Object.defineProperty(component, 'showEntryConsentPopup', {
      get: () => visible,
      set: (value: boolean) => { visible = value; opened.push(value); }
    });
    const pending = component.ensureEntryConsent();
    expect(visible).toBe(false);
    expect(opened).not.toContain(true);
    finish();
    expect(await pending).toBe(saved === 'current');
    expect(visible).toBe(saved !== 'current');
    if (saved === 'current') expect(opened).not.toContain(true);
  });
});

describe('Demo selector admission without visitor location', () => {
  it.each(['prompt', 'denied', 'unsupported-country'])('opens Explore directly with %s visitor location', async state => {
    const component = Object.assign(Object.create(EntryPageComponent.prototype), {
      entryNetworkUnavailable: false, ensureEntryConsent: vi.fn().mockResolvedValue(true),
      appSetupStore: { explainMissingSetup: vi.fn(() => true) },
      landingGuide: { enabled: () => true },
      landingLoginAvailability: { eligible: state !== 'unsupported-country', securityGateEnabled: true },
      locationEligibilityResolvedFromCoordinates: true,
      openDemoUserSelectorPopup: vi.fn(), appLocationService: { requestCurrentCoordinates: vi.fn() }
    });
    await component.openEntryDemo();
    expect(component.openDemoUserSelectorPopup).toHaveBeenCalledOnce();
    expect(component.appSetupStore.explainMissingSetup).not.toHaveBeenCalled();
    expect(component.appLocationService.requestCurrentCoordinates).not.toHaveBeenCalled();
  });

  it('retains privacy consent before Explore', async () => {
    const component = Object.assign(Object.create(EntryPageComponent.prototype), {
      entryNetworkUnavailable: false, ensureEntryConsent: vi.fn().mockResolvedValue(false),
      openDemoUserSelectorPopup: vi.fn()
    });
    await component.openEntryDemo();
    expect(component.openDemoUserSelectorPopup).not.toHaveBeenCalled();
    expect(component.resumeExploreAfterConsent).toBe(true);
  });
});

describe('EntryPageComponent new demo registration admission', () => {
  it('opens registration without requesting device setup and retains the invitation', async () => {
    const component = Object.assign(Object.create(EntryPageComponent.prototype), {
      buildDemoRegistrationUser: () => ({ id: 'new-demo-account' }),
      appSetupStore: { requestForLogin: vi.fn() }, pendingDemoSessionUserId: '',
      memberRedirectUrl: () => '/game?eventInvite=retained-test-invite', openOnboardingGate: vi.fn()
    });
    const request = { complete: vi.fn(), fail: vi.fn() };
    await component.onDemoNewProfileRequested(request);
    expect(component.appSetupStore.requestForLogin).not.toHaveBeenCalled();
    expect(component.pendingDemoSessionUserId).toBe('new-demo-account');
    expect(component.openOnboardingGate).toHaveBeenCalledWith(
      { id: 'new-demo-account' }, '/game?eventInvite=retained-test-invite', expect.any(Object));
    expect(request.complete).toHaveBeenCalledOnce();
    expect(request.fail).not.toHaveBeenCalled();
  });
});

describe('EntryPageComponent browser connection transitions', () => {
  it('keeps Login disabled until backend readiness is confirmed', async () => {
    const previousMode = environment.activitiesDataSource;
    environment.activitiesDataSource = 'http';
    const component = Object.assign(Object.create(EntryPageComponent.prototype), {
      entryNetworkUnavailable: false, entryAuthUnavailable: false, showFirebaseAuthPopup: false,
      sessionService: { authMode: 'firebase', accountProfile: () => null },
      synchronizeDeploymentAuthMode: vi.fn().mockResolvedValue(undefined),
      ensureEntryConsent: vi.fn().mockResolvedValue(true),
      showEntryLocationSetup: () => false,
      ensureHttpLoginAccessAllowed: vi.fn().mockResolvedValue(true)
    });
    try {
      reportBackendReadiness(true);
      // The SSE owner reports both unknown and unavailable readiness as false.
      reportBackendReadiness(false);
      expect(component.entryNetworkUnavailable).toBe(true);
      await component.openEntryAuthPopup();
      expect(component.showFirebaseAuthPopup).toBe(false);
      expect(component.ensureEntryConsent).not.toHaveBeenCalled();
      reportBackendReadiness(true);
      expect(component.entryNetworkUnavailable).toBe(false);
      await component.openEntryAuthPopup();
      expect(component.showFirebaseAuthPopup).toBe(true);
      component.entryNetworkUnavailable = true;
      reportBackendReadiness(true);
      expect(component.entryNetworkUnavailable).toBe(true);
    } finally {
      reportBackendReadiness(true);
      environment.activitiesDataSource = previousMode;
    }
  });

  function entry() {
    return Object.assign(Object.create(EntryPageComponent.prototype), {
      sessionService: { activeUserId: () => 'member', identity: () => 'session-a' },
      appLocationService: { loadSavedCoordinates: vi.fn().mockResolvedValue(null), stageLoginCoordinates: vi.fn() },
      landingContentRequestToken: 1,
      grantedLocationEligibilityRequestToken: 1,
      entryContentLoadPromise: null,
      entryNetworkUnavailable: false,
      landingLoginAvailability: { eligible: false, partitionKey: null },
      locationEligibilityResolvedFromCoordinates: true,
      syncEntryAuthGateState: vi.fn(),
      synchronizeDeploymentAuthMode: vi.fn().mockResolvedValue(undefined),
      loadEntryContent: vi.fn().mockResolvedValue(undefined)
    });
  }

  it('recovers without reload and resets the country result on every online/offline cycle', () => {
    const component = entry();
    for (let cycle = 0; cycle < 2; cycle += 1) {
      component.onBrowserOffline();
      expect(component.entryNetworkUnavailable).toBe(true);
      expect(component.locationEligibilityResolvedFromCoordinates).toBe(false);
      component.onBrowserOnline();
      expect(component.entryNetworkUnavailable).toBe(false);
      expect(component.landingLoginAvailability).toBeNull();
    }
    expect(component.loadEntryContent).toHaveBeenCalledTimes(2);
    expect(component.synchronizeDeploymentAuthMode).toHaveBeenCalledTimes(2);
  });

  it('ignores an eligibility answer arriving after disconnection', async () => {
    const component = entry();
    let resolveEligibility!: (value: { eligible: boolean }) => void;
    const eligibility = new Promise<{ eligible: boolean }>(resolve => { resolveEligibility = resolve; });
    const checkLocationEligibility = vi.fn(() => eligibility);
    component.appLocationService.loadSavedCoordinates.mockResolvedValue({ latitude: 47.4979, longitude: 19.0402 });
    Object.assign(component, {
      landingGuide: { closePopup: vi.fn() },
      appSetupStore: { guideRequested: { set: vi.fn() }, locationSetupMissing: () => false },
      usersService: { checkLocationEligibility }
    });
    const pending = component.ensureHttpLoginAccessAllowed();
    await vi.waitFor(() => expect(checkLocationEligibility).toHaveBeenCalledOnce());
    component.onBrowserOffline();
    resolveEligibility({ eligible: true });
    expect(await pending).toBe(false);
    expect(component.pendingFirebaseEntryCoordinates).toBeNull();
    expect(component.entryNetworkUnavailable).toBe(true);
    expect(component.landingLoginAvailability).toBeNull();
    expect(component.locationEligibilityResolvedFromCoordinates).toBe(false);
  });
});

describe('Login with missing privacy consent', () => {
  afterEach(() => localStorage.removeItem(APP_STORAGE_KEYS.entryConsent));

  it.each(['missing', 'outdated'])('opens setup once for %s consent and waits for the privacy action', async saved => {
    localStorage.removeItem(APP_STORAGE_KEYS.entryConsent);
    if (saved === 'outdated') {
      localStorage.setItem(APP_STORAGE_KEYS.entryConsent, JSON.stringify({
        version: 'privacy:privacy:v1', accepted: true, acceptedAtIso: '2026-10-12T12:00:00Z'
      }));
    }
    const revision = { id: 'privacy', version: 2 };
    const component = Object.assign(Object.create(EntryPageComponent.prototype), {
      entryNetworkUnavailable: false, entryAuthUnavailable: false, entryPrivacyLoading: false,
      showFirebaseAuthPopup: false, sessionService: { authMode: 'firebase', accountProfile: () => null, identity: () => null },
      synchronizeDeploymentAuthMode: vi.fn(), grantedLocationEligibilityRequestToken: 0,
      landingGuide: { closePopup: vi.fn() }, appLocationService: { loadSavedCoordinates: vi.fn() },
      privacyPolicy: { state: () => revision, activeRevision: () => revision },
      appSetupStore: { requestForLogin: vi.fn().mockResolvedValue(false), guideRequested: { set: vi.fn() }, privacyMissing: { set: vi.fn() } },
      syncEntryPrivacyApprovalsForRevision: vi.fn(), ensureDocumentViewerLoaded: vi.fn()
    });
    component.showEntryConsentPopup = false;
    await component.openEntryFirebaseAuth();
    expect(component.appSetupStore.requestForLogin).toHaveBeenCalledOnce();
    expect(component.appSetupStore.privacyMissing.set).toHaveBeenCalledWith(true);
    await component.openEntryFirebaseAuth();
    expect(component.appSetupStore.requestForLogin).toHaveBeenCalledTimes(2);
    expect(component.showEntryConsentPopup).toBe(false);
    expect(component.appLocationService.loadSavedCoordinates).not.toHaveBeenCalled();
    expect(component.showFirebaseAuthPopup).toBe(false);
    component.openEntryConsentPopup();
    expect(component.showEntryConsentPopup).toBe(true);
    expect(component.entryConsentViewOnly).toBe(false);
  });
});

describe('EntryPageComponent operator authentication gate', () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each(['prompt', 'denied', 'granted'])('waits in the location popup before Firebase even with %s permission', async permission => {
    const query = vi.fn().mockResolvedValue({ state: permission });
    vi.stubGlobal('navigator', { permissions: { query } });
    let complete!: (allowed: boolean) => void;
    const component = Object.assign(Object.create(EntryPageComponent.prototype), {
      entryNetworkUnavailable: false, entryAuthUnavailable: false, loginEligibilityBusy: false,
      showFirebaseAuthPopup: false, sessionService: { authMode: 'firebase', accountProfile: () => null, identity: () => null },
      grantedLocationEligibilityRequestToken: 0,
      synchronizeDeploymentAuthMode: vi.fn().mockResolvedValue(undefined), ensureEntryConsent: () => true,
      appLocationService: { loadSavedCoordinates: vi.fn().mockResolvedValue(null) },
      landingGuide: { closePopup: vi.fn() },
      ensureFirebaseAuthPopupLoaded: vi.fn().mockResolvedValue(undefined),
      appSetupStore: { requestForLogin: vi.fn(() => new Promise(resolve => { complete = resolve; })), guideRequested: { set: vi.fn() } }
    });
    const pending = component.openEntryAuthPopup();
    await vi.waitFor(() => expect(component.appSetupStore.requestForLogin).toHaveBeenCalledOnce());
    expect(component.showFirebaseAuthPopup).toBe(false);
    expect(query).not.toHaveBeenCalled();
    complete(true);
    await pending;
    expect(component.showFirebaseAuthPopup).toBe(true);
    expect(component.ensureFirebaseAuthPopupLoaded).toHaveBeenCalledOnce();
  });

  it('stays on entry if the restored Firebase session has expired', async () => {
    const component = Object.assign(Object.create(EntryPageComponent.prototype), {
      sessionService: { restoreAuthSession: vi.fn().mockResolvedValue(null) },
      runPostSessionGate: vi.fn()
    });
    await component.onFirebaseSessionContinueRequested();
    expect(component.runPostSessionGate).not.toHaveBeenCalled();
    expect(component.firebaseEntryTransitionBusy).toBe(false);
  });

  it('continues a signed-in profile only once after permission checks and consent are ready', async () => {
    const component = Object.assign(Object.create(EntryPageComponent.prototype), {
      sessionService: { authMode: 'firebase', accountProfile: () => ({ id: 'existing' }) },
      synchronizeDeploymentAuthMode: vi.fn(), ensureEntryConsent: vi.fn().mockResolvedValue(false),
      entryPrivacyLoading: true, entryConsentVersion: vi.fn().mockReturnValue(''),
      ensureHttpLoginAccessAllowed: vi.fn().mockResolvedValue(true),
      onFirebaseSessionContinueRequested: vi.fn(), entryNetworkUnavailable: false
    });
    await component.openEntryAuthPopup();
    component.entryPrivacyLoading = false;
    await component.openEntryAuthPopup();
    component.ensureEntryConsent.mockResolvedValue(true);
    component.loginEligibilityBusy = true;
    await component.openEntryAuthPopup();
    expect(component.ensureHttpLoginAccessAllowed).not.toHaveBeenCalled();
    component.loginEligibilityBusy = false;
    await component.openEntryAuthPopup();
    expect(component.onFirebaseSessionContinueRequested).toHaveBeenCalledOnce();
    expect(component.ensureHttpLoginAccessAllowed).toHaveBeenCalledOnce();
  });

  it('bypasses consumer region and coordinate checks but still requires privacy consent', async () => {
    const component = Object.create(EntryPageComponent.prototype) as {
      entryNetworkUnavailable: boolean;
      loginEligibilityBusy: boolean;
      showFirebaseAuthPopup: boolean;
      sessionService: {
        authMode: 'firebase';
        accountProfile: () => null;
      };
      ensureHttpLoginAccessAllowed: ReturnType<typeof vi.fn>;
      ensureEntryConsent: ReturnType<typeof vi.fn>;
      synchronizeDeploymentAuthMode: ReturnType<typeof vi.fn>;
      openEntryAuthPopup: (options: {
        forceAuthPopup?: boolean;
        bypassConsumerEligibility?: boolean;
      }) => Promise<void>;
    };
    component.entryNetworkUnavailable = false;
    component.loginEligibilityBusy = true;
    component.showFirebaseAuthPopup = false;
    component.sessionService = {
      authMode: 'firebase',
      accountProfile: () => null
    };
    component.ensureHttpLoginAccessAllowed = vi.fn().mockResolvedValue(false);
    component.ensureEntryConsent = vi.fn().mockReturnValue(true);
    component.synchronizeDeploymentAuthMode = vi.fn().mockResolvedValue(undefined);
    Object.assign(component, { firebaseMessagingService: { entryPermissionPending: false },
      landingGuide: { enabled: () => true, closePopup: vi.fn() },
      appSetupStore: { explainMissingSetup: vi.fn(() => false), guideRequested: { set: vi.fn() } } });

    await component.openEntryAuthPopup({
      forceAuthPopup: true,
      bypassConsumerEligibility: true
    });

    expect(component.ensureHttpLoginAccessAllowed).not.toHaveBeenCalled();
    expect(component.ensureEntryConsent).toHaveBeenCalledOnce();
    expect(component.showFirebaseAuthPopup).toBe(true);
  });

  it('opens the dynamic demo selector when deployment Firebase is unavailable', async () => {
    const component = Object.create(EntryPageComponent.prototype) as {
      entryNetworkUnavailable: boolean;
      loginEligibilityBusy: boolean;
      sessionService: {
        authMode: 'selector';
        accountProfile: () => null;
      };
      synchronizeDeploymentAuthMode: ReturnType<typeof vi.fn>;
      ensureEntryConsent: ReturnType<typeof vi.fn>;
      openDemoUserSelectorPopup: ReturnType<typeof vi.fn>;
      ensureHttpLoginAccessAllowed: ReturnType<typeof vi.fn>;
      openEntryAuthPopup: () => Promise<void>;
    };
    component.entryNetworkUnavailable = false;
    component.loginEligibilityBusy = false;
    component.sessionService = {
      authMode: 'selector',
      accountProfile: () => null
    };
    component.synchronizeDeploymentAuthMode = vi.fn().mockResolvedValue(undefined);
    Object.assign(component, { firebaseMessagingService: { entryPermissionPending: false },
      landingGuide: { enabled: () => true, closePopup: vi.fn() },
      appSetupStore: { explainMissingSetup: vi.fn(() => true), guideRequested: { set: vi.fn() } } });
    component.ensureEntryConsent = vi.fn().mockReturnValue(true);
    component.openDemoUserSelectorPopup = vi.fn();
    component.ensureHttpLoginAccessAllowed = vi.fn();

    await component.openEntryAuthPopup();

    expect(component.synchronizeDeploymentAuthMode).toHaveBeenCalledOnce();
    expect(component.openDemoUserSelectorPopup).toHaveBeenCalledOnce();
    expect((component as any).appSetupStore.explainMissingSetup).not.toHaveBeenCalled();
    expect(component.ensureHttpLoginAccessAllowed).not.toHaveBeenCalled();
  });
});

describe('EntryPageComponent browser location permission gate', () => {
  function grantedPermissionsEntry() {
    return Object.assign(Object.create(EntryPageComponent.prototype), {
      sessionService: { activeUserId: () => 'member', identity: () => 'session-a' },
      appLocationService: { loadSavedCoordinates: vi.fn().mockResolvedValue(null), stageLoginCoordinates: vi.fn(), requestCurrentCoordinates: vi.fn() },
      locationEligibilityResolvedFromCoordinates: false,
      landingLoginAvailability: null,
      grantedLocationEligibilityRequestToken: 1,
      firebaseMessagingService: { entryPermissionPending: false },
      usersService: { checkLocationEligibility: vi.fn().mockResolvedValue({ eligible: true }) },
      appSetupStore: { requestForLogin: vi.fn(), locationSetupMissing: () => false },
      requestLocationAccessFromDialog: vi.fn().mockResolvedValue(true),
      ngZone: { run: (fn: () => void) => fn() },
      changeDetectorRef: { markForCheck: vi.fn() },
      syncEntryAuthGateState: vi.fn(),
      uiText: (key: string) => key
    });
  }

  it.each([true, false])('continues only from the current popup eligibility result (eligible=%s)', async eligible => {
    const component = grantedPermissionsEntry();
    const point = { latitude: 47, longitude: 19 };
    Object.assign(component, { grantedLocationEligibilityRequestToken: 0, landingGuide: { closePopup: vi.fn() } });
    Object.assign(component.appSetupStore, { guideRequested: { set: vi.fn() }, loginRequested: () => true, isOpen: () => true });
    component.usersService.checkLocationEligibility.mockResolvedValue({ eligible, message: 'Outside supported region' });
    component.appSetupStore.requestForLogin.mockImplementation(async (check: (point: { latitude: number; longitude: number }) => Promise<boolean>) => {
      if (!eligible) {
        await expect(check(point)).rejects.toThrow('Outside supported region');
        return false;
      }
      return check(point);
    });
    expect(await component.ensureHttpLoginAccessAllowed()).toBe(eligible);
    expect(component.usersService.checkLocationEligibility).toHaveBeenCalledExactlyOnceWith(point);
    expect(component.pendingFirebaseEntryCoordinates).toEqual(eligible ? point : null);
    expect(component.appLocationService.requestCurrentCoordinates).not.toHaveBeenCalled();
  });

  it('stops if a different session becomes active while reading coordinates or after a failed check', async () => {
    const component = grantedPermissionsEntry();
    const point = { latitude: 47, longitude: 19 };
    component.landingGuide = { closePopup: vi.fn() };
    component.appSetupStore.guideRequested = { set: vi.fn() };
    component.appLocationService.loadSavedCoordinates.mockImplementationOnce(async () => {
      component.sessionService.identity = () => 'second';
      return point;
    });
    expect(await component.ensureHttpLoginAccessAllowed()).toBe(false);
    expect(component.usersService.checkLocationEligibility).not.toHaveBeenCalled();
    component.appLocationService.loadSavedCoordinates.mockResolvedValue(point);
    component.usersService.checkLocationEligibility.mockImplementationOnce(async () => {
      component.sessionService.identity = () => 'third';
      throw Error('unavailable');
    });
    expect(await component.ensureHttpLoginAccessAllowed()).toBe(false);
    expect(component.appSetupStore.requestForLogin).not.toHaveBeenCalled();
  });

  it('shows a translated fallback in Setup when a check fails without a message', async () => {
    const component = grantedPermissionsEntry();
    delete component.uiText;
    component.i18n = { translate: (key: string) => 'localized ' + key };
    component.landingGuide = { closePopup: vi.fn() };
    component.appSetupStore.guideRequested = { set: vi.fn() };
    component.appSetupStore.error = { set: vi.fn() };
    component.appLocationService.loadSavedCoordinates.mockResolvedValue({ latitude: 47, longitude: 19 });
    component.usersService.checkLocationEligibility.mockRejectedValue(null);
    component.appSetupStore.requestForLogin.mockResolvedValue(false);
    expect(await component.ensureHttpLoginAccessAllowed()).toBe(false);
    expect(component.appSetupStore.error.set).toHaveBeenCalledWith('localized entry.permissions.location.unavailable');
  });

  it('uses the installer coordinate for eligibility and opens no setup popup', async () => {
    const component = grantedPermissionsEntry();
    const point = { latitude: 47, longitude: 19 };
    Object.assign(component, { grantedLocationEligibilityRequestToken: 0, landingGuide: { closePopup: vi.fn() } });
    Object.assign(component.appSetupStore, { guideRequested: { set: vi.fn() } });
    component.appLocationService.loadSavedCoordinates.mockResolvedValue(point);
    expect(await component.ensureHttpLoginAccessAllowed()).toBe(true);
    expect(component.pendingFirebaseEntryCoordinates).toEqual(point);
    expect(component.usersService.checkLocationEligibility).toHaveBeenCalledExactlyOnceWith(point);
    expect(component.appSetupStore.requestForLogin).not.toHaveBeenCalled();
    expect(component.appLocationService.requestCurrentCoordinates).not.toHaveBeenCalled();
  });

  it('returns to setup when a saved location is switched off', async () => {
    const component = grantedPermissionsEntry();
    component.landingGuide = { closePopup: vi.fn() };
    component.appSetupStore.guideRequested = { set: vi.fn() };
    component.appSetupStore.locationSetupMissing = () => true;
    component.appSetupStore.requestForLogin.mockResolvedValue(false);
    component.appLocationService.loadSavedCoordinates.mockResolvedValue({ latitude: 47, longitude: 19 });
    expect(await component.ensureHttpLoginAccessAllowed()).toBe(false);
    expect(component.appSetupStore.requestForLogin).toHaveBeenCalledOnce();
    expect(component.usersService.checkLocationEligibility).not.toHaveBeenCalled();
  });

  it('shows a rejected stored coordinate in the existing setup error badge', async () => {
    const component = grantedPermissionsEntry();
    Object.assign(component, { grantedLocationEligibilityRequestToken: 0, landingGuide: { closePopup: vi.fn() } });
    Object.assign(component.appSetupStore, { guideRequested: { set: vi.fn() }, error: { set: vi.fn() } });
    component.appLocationService.loadSavedCoordinates.mockResolvedValue({ latitude: 47, longitude: 19 });
    component.usersService.checkLocationEligibility.mockResolvedValue({ eligible: false, message: 'Outside supported region' });
    component.appSetupStore.requestForLogin.mockResolvedValue(false);
    expect(await component.ensureHttpLoginAccessAllowed()).toBe(false);
    expect(component.appSetupStore.requestForLogin).toHaveBeenCalledOnce();
    expect(component.appSetupStore.error.set).toHaveBeenCalledExactlyOnceWith('Outside supported region');
    expect(component.pendingFirebaseEntryCoordinates).toBeNull();
  });

  it.each(['before', 'during'])('discards the Setup check if closed %s the request', async when => {
    let open = when === 'during';
    const component = grantedPermissionsEntry();
    Object.assign(component, { grantedLocationEligibilityRequestToken: 0, landingGuide: { closePopup: vi.fn() } });
    Object.assign(component.appSetupStore, { guideRequested: { set: vi.fn() }, loginRequested: () => true, isOpen: () => open });
    component.usersService.checkLocationEligibility.mockImplementation(async () => {
      open = false;
      return { eligible: true };
    });
    component.appSetupStore.requestForLogin.mockImplementation((check: (point: { latitude: number; longitude: number }) => Promise<boolean>) => check({ latitude: 47, longitude: 19 }));
    expect(await component.ensureHttpLoginAccessAllowed()).toBe(false);
    expect(component.pendingFirebaseEntryCoordinates).toBeNull();
    expect(component.usersService.checkLocationEligibility).toHaveBeenCalledTimes(when === 'before' ? 0 : 1);
  });

  it('waits for an explicit choice in Setup when a location has not been saved', async () => {
    const component = grantedPermissionsEntry();
    component.landingGuide = { closePopup: vi.fn() };
    component.appSetupStore.guideRequested = { set: vi.fn() };
    component.appSetupStore.requestForLogin.mockResolvedValue(false);
    expect(await component.ensureHttpLoginAccessAllowed()).toBe(false);
    expect(component.appSetupStore.requestForLogin).toHaveBeenCalledOnce();
    expect(component.usersService.checkLocationEligibility).not.toHaveBeenCalled();
    expect(component.appLocationService.requestCurrentCoordinates).not.toHaveBeenCalled();
  });

  it('does not send a saved location after the session changes while loading the users service', async () => {
    const component = grantedPermissionsEntry();
    component.landingGuide = { closePopup: vi.fn() };
    component.appSetupStore.guideRequested = { set: vi.fn() };
    component.appLocationService.loadSavedCoordinates.mockResolvedValue({ latitude: 47, longitude: 19 });
    component.loadUsersService = async () => {
      component.sessionService.identity = () => 'session-b';
      return component.usersService;
    };
    expect(await component.ensureHttpLoginAccessAllowed()).toBe(false);
    expect(component.usersService.checkLocationEligibility).not.toHaveBeenCalled();
    expect(component.appSetupStore.requestForLogin).not.toHaveBeenCalled();
  });
});

describe('EntryPageComponent demo workspace transitions', () => {
  function demo(localModeEnabled: boolean, mode = 'admin') {
    const userId = mode + '-demo-1';
    const session = { kind: 'demo', userId, sessionId: 'selected' };
    const selection = { userId, mode, complete: vi.fn(), fail: vi.fn() };
    const admin = {
      prepareSelectedAdminSession: vi.fn((id: string) => id),
      readStoredAdminId: vi.fn(() => userId),
      clearAdminSessionState: vi.fn(), clearStoredAdminSession: vi.fn()
    };
    const sessionService = {
      currentSession: vi.fn().mockReturnValueOnce(null).mockReturnValue(session),
      startDemoSession: vi.fn(() => session), startTrackedDemoSession: vi.fn(async () => session),
      logout: vi.fn().mockResolvedValue(undefined), authNotice: () => ''
    };
    const router = { url: '/admin', navigateByUrl: vi.fn().mockResolvedValue(true) };
    const usersService = { localModeEnabled, loadProfileExtById: vi.fn().mockResolvedValue({ profile: { id: userId, admin: true } }) };
    const component = Object.assign(Object.create(EntryPageComponent.prototype), {
      injector: { get: () => admin }, usersService, sessionService, router, landingContent: { mode: () => 'dating' }
    });
    return { component, admin, usersService, router, selection, sessionService, session };
  }

  it.each([true, false])('enters the admin workspace after reading the selected profile (local=%s)', async local => {
    const { component, usersService, router, selection, sessionService } = demo(local);
    await component.onDemoUserSelected(selection);
    expect(local ? sessionService.startDemoSession : sessionService.startTrackedDemoSession).toHaveBeenCalledWith(selection.userId);
    expect(usersService.loadProfileExtById).toHaveBeenCalledWith(selection.userId, undefined, null);
    expect(router.navigateByUrl).toHaveBeenCalledExactlyOnceWith('/admin');
    expect(selection.complete).toHaveBeenCalledOnce();
    expect(selection.fail).not.toHaveBeenCalled();
    expect(sessionService.logout).not.toHaveBeenCalled();
  });

  it.each(['missing', 'error', 'cancelled', 'redirected'])('releases the new admin login on %s', async reason => {
    const { component, admin, usersService, router, selection, sessionService } = demo(false);
    if (reason === 'missing') usersService.loadProfileExtById.mockResolvedValue(null);
    if (reason === 'error') usersService.loadProfileExtById.mockRejectedValue(new Error('Offline'));
    if (reason === 'cancelled') router.navigateByUrl.mockResolvedValue(false);
    if (reason === 'redirected') router.url = '/entry?redirect=%2Fadmin';
    await component.onDemoUserSelected(selection);
    expect(selection.complete).not.toHaveBeenCalled();
    expect(selection.fail).toHaveBeenCalledOnce();
    expect(admin.clearAdminSessionState).toHaveBeenCalledOnce();
    expect(sessionService.logout).toHaveBeenCalledOnce();
  });

  it('releases the selector even if both browser cleanup and session logout fail', async () => {
    const { component, admin, router, selection, sessionService } = demo(false);
    router.navigateByUrl.mockResolvedValue(false);
    admin.clearAdminSessionState.mockImplementation(() => { throw Error('unavailable'); });
    sessionService.logout.mockRejectedValue(Error('offline'));
    await component.onDemoUserSelected(selection);
    expect(sessionService.logout).toHaveBeenCalledOnce();
    expect(selection.fail).toHaveBeenCalledOnce();
  });

  it('leaves a reused tracked demo active when retrying the navigation fails', async () => {
    const { component, admin, router, selection, sessionService, session } = demo(false);
    sessionService.currentSession.mockReset().mockReturnValueOnce({ ...session }).mockReturnValue(session);
    router.navigateByUrl.mockResolvedValue(false);
    await component.onDemoUserSelected(selection);
    expect(selection.fail).toHaveBeenCalledOnce();
    expect(admin.clearAdminSessionState).not.toHaveBeenCalled();
    expect(sessionService.logout).not.toHaveBeenCalled();
  });

  it('rejects a failed registration without storing an admin or navigating', async () => {
    const { component, admin, router, selection, sessionService } = demo(false);
    sessionService.startTrackedDemoSession.mockRejectedValue(new Error('Offline'));
    await component.onDemoUserSelected(selection);
    expect(selection.fail).toHaveBeenCalledOnce();
    expect(admin.prepareSelectedAdminSession).not.toHaveBeenCalled();
    expect(router.navigateByUrl).not.toHaveBeenCalled();
    expect(sessionService.logout).not.toHaveBeenCalled();
  });

  it('does not replace a more recent login while reading a demo profile', async () => {
    const { component, router, selection, sessionService } = demo(false);
    sessionService.currentSession.mockReturnValue({ kind: 'authenticated', sessionId: 'next-login' });
    await component.onDemoUserSelected(selection);
    expect(router.navigateByUrl).not.toHaveBeenCalled();
    expect(selection.fail).toHaveBeenCalledOnce();
    expect(sessionService.logout).not.toHaveBeenCalled();
  });

  it('releases a demo operator session on navigation errors', async () => {
    const { component, selection, sessionService, router } = demo(false, 'operator');
    router.navigateByUrl.mockRejectedValue(new Error('Workspace unavailable'));
    await component.onDemoUserSelected(selection);
    expect(sessionService.logout).toHaveBeenCalledOnce();
    expect(selection.fail).toHaveBeenCalledOnce();
  });
});

describe('EntryPageComponent demo session routing', () => {
  function completedOnboarding(localModeEnabled: boolean) {
    const session = { kind: 'demo', userId: 'new-demo-user', sessionId: 'created' };
    return Object.assign(Object.create(EntryPageComponent.prototype), {
      pendingRedirectAfterOnboarding: '/game',
      pendingDemoSessionUserId: 'new-demo-user',
      landingContent: { mode: () => 'dating' },
      usersService: { stageInitialWorkspace: vi.fn(),
        localModeEnabled,
        loadUserById: vi.fn().mockResolvedValue({ id: 'new-demo-user' })
      },
      sessionService: {
        currentSession: vi.fn().mockReturnValue(session),
        startDemoSession: vi.fn().mockReturnValue(session),
        startTrackedDemoSession: vi.fn().mockResolvedValue(session),
        logout: vi.fn().mockResolvedValue(undefined)
      },
      router: { navigateByUrl: vi.fn().mockResolvedValue(true) }
    });
  }

  it.each([true, false])('ignores a previous demo profile read after another login (found=%s)', async found => {
    const component = completedOnboarding(false);
    component.usersService.loadUserById.mockImplementation(async () => {
      component.sessionService.currentSession.mockReturnValue({ kind: 'authenticated', sessionId: 'next-login' });
      return found ? { id: 'new-demo-user' } : null;
    });
    await component.onOnboardingCompleted({ id: 'new-demo-user' });
    expect(component.sessionService.logout).not.toHaveBeenCalled();
    expect(component.router.navigateByUrl).not.toHaveBeenCalled();
  });

  it('closes the failed HTTP demo onboarding if its own registered profile is missing', async () => {
    const component = completedOnboarding(false);
    component.usersService.loadUserById.mockResolvedValue(null);
    await component.onOnboardingCompleted({ id: 'new-demo-user' });
    expect(component.sessionService.logout).toHaveBeenCalledOnce();
    expect(component.onboardingOpen).toBe(false);
    expect(component.onboardingUser).toBeNull();
    expect(component.router.navigateByUrl).not.toHaveBeenCalled();
  });

  it('registers the new HTTP profile session and reads it before opening game cards', async () => {
    const component = completedOnboarding(false);
    await component.onOnboardingCompleted({ id: 'new-demo-user' });
    expect(component.sessionService.startDemoSession).not.toHaveBeenCalled();
    expect(component.sessionService.startTrackedDemoSession).toHaveBeenCalledWith('new-demo-user');
    expect(component.usersService.loadUserById).toHaveBeenCalledWith('new-demo-user', 8000);
    expect(component.sessionService.startTrackedDemoSession.mock.invocationCallOrder[0])
      .toBeLessThan(component.usersService.loadUserById.mock.invocationCallOrder[0]);
    expect(component.usersService.loadUserById.mock.invocationCallOrder[0])
      .toBeLessThan(component.router.navigateByUrl.mock.invocationCallOrder[0]);
  });

  it('keeps local onboarding independent of server session registration', async () => {
    const component = completedOnboarding(true);
    await component.onOnboardingCompleted({ id: 'new-demo-user' });
    expect(component.sessionService.startDemoSession).toHaveBeenCalledWith('new-demo-user');
    expect(component.sessionService.startTrackedDemoSession).not.toHaveBeenCalled();
    expect(component.usersService.loadUserById).not.toHaveBeenCalled();
    expect(component.router.navigateByUrl).toHaveBeenCalledWith('/game');
  });

  it('does not open game cards when the server rejects the new session', async () => {
    const component = completedOnboarding(false);
    component.sessionService.startTrackedDemoSession.mockResolvedValue(null);
    await component.onOnboardingCompleted({ id: 'new-demo-user' });
    expect(component.usersService.loadUserById).not.toHaveBeenCalled();
    expect(component.router.navigateByUrl).not.toHaveBeenCalled();
  });

  it('starts a local demo session without registering it through the backend', async () => {
    const startDemoSession = vi.fn().mockReturnValue({
      kind: 'demo',
      userId: 'demo-user',
      sessionId: 'local-session'
    });
    const startTrackedDemoSession = vi.fn();
    const navigateByUrl = vi.fn().mockResolvedValue(true);
    const complete = vi.fn();
    const fail = vi.fn();
    const component = Object.create(EntryPageComponent.prototype) as {
      usersService: {
        localModeEnabled: boolean;
        peekCachedUserById: ReturnType<typeof vi.fn>;
      };
      sessionService: {
        currentSession: () => null;
        startDemoSession: typeof startDemoSession;
        startTrackedDemoSession: typeof startTrackedDemoSession;
        authNotice: ReturnType<typeof vi.fn>;
      };
      router: { navigateByUrl: typeof navigateByUrl };
      memberRedirectUrl: ReturnType<typeof vi.fn>;
      onDemoUserSelected: (selection: {
        userId: string;
        user?: { locationCoordinates: { latitude: number; longitude: number } };
        mode: 'member';
        complete: () => void;
        fail: (message?: string) => void;
      }) => Promise<void>;
    };
    component.usersService = {
      localModeEnabled: true,
      peekCachedUserById: vi.fn().mockReturnValue(null)
    };
    component.sessionService = {
      currentSession: () => null,
      startDemoSession,
      startTrackedDemoSession,
      authNotice: vi.fn().mockReturnValue('')
    };
    component.router = { navigateByUrl };
    component.memberRedirectUrl = vi.fn().mockReturnValue('/game');
    Object.assign(component, {
      usersService: {
        ...component.usersService,
        stageInitialWorkspace: vi.fn(),
        loadProfileExtById: vi.fn(() => new Promise(() => {})),
        checkLocationEligibility: vi.fn().mockResolvedValue({ eligible: true })
      },
      appLocationService: { loadSavedCoordinates: vi.fn().mockResolvedValue(null), pendingLoginCoordinates: () => null },
      landingContent: { mode: () => 'dating' }
    });

    await component.onDemoUserSelected({
      userId: 'demo-user',
      user: { locationCoordinates: { latitude: 47.4979, longitude: 19.0402 } },
      mode: 'member',
      complete,
      fail
    });

    expect(startDemoSession).toHaveBeenCalledWith('demo-user');
    expect(startTrackedDemoSession).not.toHaveBeenCalled();
    expect(navigateByUrl).toHaveBeenCalledWith('/game');
    expect((component.usersService as any).loadProfileExtById).not.toHaveBeenCalled();
    expect((component.usersService as any).stageInitialWorkspace).toHaveBeenCalledWith(null);
    expect(complete).toHaveBeenCalledOnce();
    expect(fail).not.toHaveBeenCalled();
  });

  it('registers an HTTP operator demo session before navigating', async () => {
    const startDemoSession = vi.fn();
    const startTrackedDemoSession = vi.fn().mockResolvedValue({
      kind: 'demo',
      userId: 'operator-demo',
      sessionId: 'tracked-session'
    });
    const navigateByUrl = vi.fn().mockResolvedValue(true);
    const complete = vi.fn();
    const fail = vi.fn();
    const component = Object.create(EntryPageComponent.prototype) as {
      usersService: { localModeEnabled: boolean };
      sessionService: {
        currentSession: () => null;
        startDemoSession: typeof startDemoSession;
        startTrackedDemoSession: typeof startTrackedDemoSession;
        authNotice: ReturnType<typeof vi.fn>;
      };
      router: { navigateByUrl: typeof navigateByUrl };
      onDemoUserSelected: (selection: {
        userId: string;
        mode: 'operator';
        complete: () => void;
        fail: (message?: string) => void;
      }) => Promise<void>;
    };
    component.usersService = { localModeEnabled: false };
    component.sessionService = {
      currentSession: () => null,
      startDemoSession,
      startTrackedDemoSession,
      authNotice: vi.fn().mockReturnValue('')
    };
    component.router = { navigateByUrl };

    await component.onDemoUserSelected({
      userId: 'operator-demo',
      mode: 'operator',
      complete,
      fail
    });

    expect(startTrackedDemoSession).toHaveBeenCalledWith('operator-demo');
    expect(startDemoSession).not.toHaveBeenCalled();
    expect(navigateByUrl).toHaveBeenCalledWith('/operator');
    expect(complete).toHaveBeenCalledOnce();
    expect(fail).not.toHaveBeenCalled();
  });
});

describe('Demo location admission before session creation', () => {
  const accepted = { latitude: 47.4979, longitude: 19.0402 };
  const rejected = { latitude: 30.2672, longitude: -97.7431 };
  function fixture(localModeEnabled: boolean, coordinates?: typeof accepted) {
    const user = { id: 'demo-user', locationCoordinates: coordinates };
    const session = { kind: 'demo', userId: user.id };
    const component = Object.assign(Object.create(EntryPageComponent.prototype), {
      usersService: {
        localModeEnabled,
        peekCachedUserById: () => user,
        checkLocationEligibility: vi.fn(async point => ({ eligible: point === accepted })),
        stageInitialWorkspace: vi.fn(),
        loadUserById: vi.fn().mockResolvedValue(user)
      },
      sessionService: {
        currentSession: vi.fn().mockReturnValueOnce(null).mockReturnValue(session),
        logout: vi.fn().mockResolvedValue(undefined),
        startDemoSession: vi.fn().mockReturnValue(session),
        startTrackedDemoSession: vi.fn().mockResolvedValue(session),
        authNotice: () => ''
      },
      appLocationService: { loadSavedCoordinates: vi.fn().mockResolvedValue(null),
        pendingLoginCoordinates: vi.fn().mockReturnValue(rejected),
        stageLoginCoordinates: vi.fn()
      },
      requiresProfileOnboarding: () => false,
      landingContent: { mode: () => 'dating' },
      requestLocationAccessFromDialog: vi.fn().mockResolvedValue(false),
      runPostSessionGate: vi.fn(),
      memberRedirectUrl: () => '/game',
      router: { navigateByUrl: vi.fn().mockResolvedValue(true) },
      uiText: (value: string) => value
    });
    const selection = { userId: user.id, user, mode: 'member', complete: vi.fn(), fail: vi.fn() };
    return { component, selection };
  }

  it('keeps the selector open if the location check or session registration fails', async () => {
    const { component, selection } = fixture(false, accepted);
    component.usersService.checkLocationEligibility.mockRejectedValueOnce(new Error('offline'));
    await component.onDemoUserSelected(selection);
    expect(selection.fail).toHaveBeenCalledWith('entry.permissions.location.unavailable');
    expect(component.sessionService.startTrackedDemoSession).not.toHaveBeenCalled();
    component.sessionService.authNotice = () => 'auth.session.limit.reached';
    component.sessionService.startTrackedDemoSession.mockResolvedValueOnce(null);
    await component.onDemoUserSelected(selection);
    expect(selection.fail).toHaveBeenLastCalledWith('auth.session.limit.reached');
    expect(selection.complete).not.toHaveBeenCalled();
    expect(component.router.navigateByUrl).not.toHaveBeenCalled();
  });

  for (const local of [true, false]) {
    it(`uses the selected profile's eligible point before starting a ${local ? 'local' : 'HTTP'} session`, async () => {
      const { component, selection } = fixture(local, accepted);
      await component.onDemoUserSelected(selection);
      expect(component.usersService.checkLocationEligibility).toHaveBeenCalledWith(accepted);
      expect(component.usersService.checkLocationEligibility).toHaveBeenCalledOnce();
      expect(component.appLocationService.pendingLoginCoordinates).not.toHaveBeenCalled();
      expect(component.appLocationService.stageLoginCoordinates).not.toHaveBeenCalled();
      expect(component.requestLocationAccessFromDialog).not.toHaveBeenCalled();
      const start = local ? component.sessionService.startDemoSession : component.sessionService.startTrackedDemoSession;
      expect(start).toHaveBeenCalledOnce();
      expect(component.usersService.checkLocationEligibility.mock.invocationCallOrder[0]).toBeLessThan(start.mock.invocationCallOrder[0]);
      expect(selection.complete).toHaveBeenCalledOnce();
    });

    it(`starts a ${local ? 'local' : 'HTTP'} session without stored coordinates or a permission popup`, async () => {
      const { component, selection } = fixture(local);
      await component.onDemoUserSelected(selection);
      expect(component.usersService.checkLocationEligibility).not.toHaveBeenCalled();
      expect(component.requestLocationAccessFromDialog).not.toHaveBeenCalled();
      expect(local ? component.sessionService.startDemoSession : component.sessionService.startTrackedDemoSession).toHaveBeenCalledOnce();
      expect(component.router.navigateByUrl).toHaveBeenCalledWith('/game', ...local ? [] : [{ state: { avatarLoading: true } }]);
      expect(component.runPostSessionGate).not.toHaveBeenCalled();
      expect(selection.complete).toHaveBeenCalledOnce();
    });

    it(`retains regional rejection for a ${local ? 'local' : 'HTTP'} profile without opening setup`, async () => {
      const { component, selection } = fixture(local, rejected);
      await component.onDemoUserSelected(selection);
      expect(component.requestLocationAccessFromDialog).not.toHaveBeenCalled();
      expect(component.sessionService.startDemoSession).not.toHaveBeenCalled();
      expect(component.sessionService.startTrackedDemoSession).not.toHaveBeenCalled();
      expect(selection.fail).toHaveBeenCalledOnce();
    });

    it.each([
      ['dating', ['dating'], null],
      ['work', ['work'], 'myscoutee-work'],
      ['community', ['community'], 'myscoutee-community'],
      ['work', ['dating'], 'myscoutee-work']
    ])(`leaves %s data loading to the existing load ring after ${local ? 'local' : 'HTTP'} selection`, async (mode, baseGroupTypes, httpWorkspace) => {
      const { component, selection } = fixture(local, accepted);
      component.landingContent.mode = () => mode;
      Object.assign(selection.user, { baseGroupTypes });
      component.usersService.loadProfileExtById = vi.fn().mockResolvedValue({ profile: selection.user });
      await component.onDemoUserSelected(selection);
      expect(component.usersService.loadUserById).not.toHaveBeenCalled();
      expect(component.usersService.loadProfileExtById).not.toHaveBeenCalled();
      expect(component.router.navigateByUrl).toHaveBeenCalledExactlyOnceWith('/game', ...local ? [] : [{ state: { avatarLoading: true } }]);
      expect(component.usersService.stageInitialWorkspace).toHaveBeenCalledExactlyOnceWith(httpWorkspace);
      expect(selection.complete).toHaveBeenCalledOnce();
      expect(selection.fail).not.toHaveBeenCalled();
    });

    it(`keeps a rejected ${local ? 'local' : 'HTTP'} navigation unsuccessful`, async () => {
      const { component, selection } = fixture(local);
      component.router.navigateByUrl.mockResolvedValue(false);
      await component.onDemoUserSelected(selection);
      expect(component.sessionService.logout).toHaveBeenCalledOnce();
      expect(selection.complete).not.toHaveBeenCalled();
      expect(selection.fail).toHaveBeenCalledOnce();
    });
  }
});

describe('Authenticated entry location', () => {
  function entry(locationCoordinates?: { latitude: number; longitude: number }) {
    return Object.assign(Object.create(EntryPageComponent.prototype), {
      postSessionGateToken: 0,
      firebaseMessagingService: { entryPermissionPending: false },
      landingContent: { mode: () => 'work' },
      usersService: { stageInitialWorkspace: vi.fn(), loadUserById: vi.fn().mockResolvedValue({ id: 'member', locationCoordinates }) },
      sessionService: { activeUserId: () => 'member', identity: () => 'session-a' },
      appLocationService: { loadSavedCoordinates: vi.fn().mockResolvedValue(null), pendingLoginCoordinates: vi.fn().mockReturnValue(null) },
      ensureHttpLoginAccessAllowed: vi.fn().mockResolvedValue(true),
      requiresProfileOnboarding: () => false, closeOnboardingGate: vi.fn(),
      router: { navigateByUrl: vi.fn().mockResolvedValue(true) }
    });
  }
  const session = { kind: 'authenticated', accessToken: 'app-token', expiresAt: '2099-07-29T12:00:00Z', sessionId: 'session-a', profile: { id: 'member' } };
  for (const savedLocation of [false, true]) {
    it(`continues after authentication with ${savedLocation ? 'notifications missing' : 'no saved location'}`, async () => {
      const component = entry(savedLocation ? { latitude: 47, longitude: 19 } : undefined);
      component.firebaseMessagingService.entryPermissionPending = true;
      component.appSetupStore = { requestForLogin: vi.fn() };
      await component.runPostSessionGate(session, '/game');
      expect(component.appSetupStore.requestForLogin).not.toHaveBeenCalled();
      expect(component.ensureHttpLoginAccessAllowed).not.toHaveBeenCalled();
      expect(component.router.navigateByUrl).toHaveBeenCalledWith('/game');
    });
  }
  it.each(['onFirebaseAuthRequested', 'onFirebaseSessionContinueRequested'])(
    '%s retains the busy provider popup until profile loading and navigation finish', async method => {
      const component = entry({ latitude: 47, longitude: 19 });
      let resolveProfile!: (value: unknown) => void;
      let resolveNavigation!: (value: boolean) => void;
      const profile = new Promise(resolve => { resolveProfile = resolve; });
      const navigation = new Promise<boolean>(resolve => { resolveNavigation = resolve; });
      Object.assign(component, {
        showFirebaseAuthPopup: true, firebaseEntryTransitionBusy: false,
        redirectUrl: () => '/game', firebaseEntryAccessApproved: true
      });
      Object.assign(component.sessionService, {
        authBusy: () => false,
        startAuthSession: vi.fn().mockResolvedValue(session),
        restoreAuthSession: vi.fn().mockResolvedValue(session)
      });
      component.usersService.loadUserById.mockReturnValue(profile);
      component.router.navigateByUrl.mockReturnValue(navigation);
      const pending = component[method]({ provider: 'google' });
      await vi.waitFor(() => expect(component.usersService.loadUserById).toHaveBeenCalled());
      if (method === 'onFirebaseAuthRequested') expect(component.usersService.stageInitialWorkspace).toHaveBeenCalledExactlyOnceWith('myscoutee-work');
      else expect(component.usersService.stageInitialWorkspace).not.toHaveBeenCalled();
      expect(component.showFirebaseAuthPopup).toBe(true);
      expect(component.firebaseAuthIsBusy).toBe(true);
      component.closeFirebaseAuthPopup();
      expect(component.showFirebaseAuthPopup).toBe(true);
      resolveProfile({ id: 'member', locationCoordinates: { latitude: 47, longitude: 19 } });
      await vi.waitFor(() => expect(component.router.navigateByUrl).toHaveBeenCalledWith('/game'));
      expect(component.showFirebaseAuthPopup).toBe(true);
      expect(component.firebaseAuthIsBusy).toBe(true);
      resolveNavigation(false);
      await pending;
      expect(component.showFirebaseAuthPopup).toBe(true);
      expect(component.firebaseAuthIsBusy).toBe(false);
    }
  );
  it('keeps the provider dialog open when authentication fails', async () => {
    const component = entry();
    component.showFirebaseAuthPopup = true;
    component.sessionService.startAuthSession = vi.fn().mockResolvedValue(null);
    await component.onFirebaseAuthRequested({ provider: 'google' });
    expect(component.showFirebaseAuthPopup).toBe(true);
    expect(component.usersService.loadUserById).not.toHaveBeenCalled();
  });
  it.each(['onFirebaseAuthRequested', 'onFirebaseSessionContinueRequested'])('%s binds the approved point to the successful account before its profile read', async method => {
    const component = entry();
    const point = { latitude: 47, longitude: 19 };
    Object.assign(component, {
      pendingFirebaseEntryCoordinates: point,
      firebaseEntryAccessApproved: true,
      redirectUrl: () => '/game',
      runPostSessionGate: vi.fn(async () => {
        expect(component.appLocationService.stageLoginCoordinates).toHaveBeenCalledWith('member', point);
      })
    });
    component.sessionService.startAuthSession = vi.fn().mockResolvedValue(session);
    component.sessionService.restoreAuthSession = vi.fn().mockResolvedValue(session);
    component.appLocationService.stageLoginCoordinates = vi.fn();
    await component[method]({ provider: 'google' });
    expect(component.runPostSessionGate).toHaveBeenCalledWith(session, '/game', undefined, true);
    expect(component.pendingFirebaseEntryCoordinates).toBeNull();
  });
  it('does not reopen optional notification setup after the approved entry popup was closed', async () => {
    const component = entry({ latitude: 47, longitude: 19 });
    component.firebaseMessagingService.entryPermissionPending = true;
    component.appSetupStore = { requestForLogin: vi.fn() };
    await component.runPostSessionGate(session, '/game', undefined, true);
    expect(component.appSetupStore.requestForLogin).not.toHaveBeenCalled();
    expect(component.router.navigateByUrl).toHaveBeenCalledWith('/game');
  });
  it('enters on the first attempt using stored server coordinates without probing browser permission', async () => {
    const component = entry({ latitude: 47, longitude: 19 });
    await component.runPostSessionGate(session, '/game');
    expect(component.ensureHttpLoginAccessAllowed).not.toHaveBeenCalled();
    expect(component.router.navigateByUrl).toHaveBeenCalledWith('/game');
  });
  it('keeps notifications optional with a saved location', async () => {
    const component = entry({ latitude: 47, longitude: 19 });
    component.firebaseMessagingService.entryPermissionPending = true;
    const requestForLogin = vi.fn().mockResolvedValue(true);
    Object.assign(component, { appSetupStore: { requestForLogin } });
    await component.runPostSessionGate(session, '/game');
    expect(requestForLogin).not.toHaveBeenCalled();
    expect(component.ensureHttpLoginAccessAllowed).not.toHaveBeenCalled();
    expect(component.router.navigateByUrl).toHaveBeenCalledWith('/game');
  });
  it('does not request initial device coordinates during authentication', async () => {
    const component = entry();
    await component.runPostSessionGate(session, '/game');
    expect(component.ensureHttpLoginAccessAllowed).not.toHaveBeenCalled();
    component.ensureHttpLoginAccessAllowed.mockClear();
    component.appLocationService.pendingLoginCoordinates.mockReturnValue({ latitude: 47, longitude: 19 });
    await component.runPostSessionGate(session, '/game');
    expect(component.ensureHttpLoginAccessAllowed).not.toHaveBeenCalled();
  });
});


describe('landing consent status', () => {
  afterEach(() => localStorage.removeItem(APP_STORAGE_KEYS.entryConsent));

  it.each(['missing', 'outdated', 'current'])('shows only the compact prompt for missing or outdated consent (%s)', saved => {
    const revision = { id: 'privacy', version: 2, sections: [{ id: 'required' }] };
    if (saved !== 'missing') {
      localStorage.setItem(APP_STORAGE_KEYS.entryConsent, JSON.stringify({
        version: saved === 'current' ? 'privacy:privacy:v2' : 'privacy:privacy:v1',
        accepted: true, acceptedAtIso: '2026-10-12T12:00:00Z'
      }));
    }
    const original = localStorage.getItem(APP_STORAGE_KEYS.entryConsent);
    const component = Object.assign(Object.create(EntryPageComponent.prototype), {
      entryConsentPopupOpen: false, landingContentRequestToken: 1,
      privacyPolicy: { state: () => revision, activeRevision: () => revision },
      appSetupStore: { privacyMissing: { set: vi.fn() } },
      syncLandingLoginAvailability: vi.fn(), synchronizeDeploymentAuthMode: vi.fn(),
      loadEntryContent: vi.fn(), syncEntryPrivacyApprovalsForRevision: vi.fn(),
      changeDetectorRef: { markForCheck: vi.fn() }
    });
    component.initializeEntryFlow();
    expect(component.showEntryConsentPopup).toBe(false);
    component.finishEntryPrivacyLoad(1);
    expect(component.showEntryConsentPopup).toBe(false);
    expect(component.entryPrivacyUpdated).toBe(saved === 'outdated');
    expect(component.entryConsentPrompt).toBe(saved === 'current' ? null : revision);
    expect(component.appSetupStore.privacyMissing.set).toHaveBeenLastCalledWith(saved !== 'current');
    revision.version++;
    component.finishEntryPrivacyLoad(1);
    expect(component.showEntryConsentPopup).toBe(false);
    expect(component.entryPrivacyUpdated).toBe(saved !== 'missing');
    expect(component.entryConsentPrompt).toBe(revision);
    expect(component.appSetupStore.privacyMissing.set).toHaveBeenLastCalledWith(true);
    expect(localStorage.getItem(APP_STORAGE_KEYS.entryConsent)).toBe(original);
  });

  it('reports only an explicit popup transition, including its close', () => {
    const mark = vi.fn();
    window.__myscouteeLandingDebug = { mark, error: vi.fn(), finish: vi.fn() };
    try {
      const component = Object.assign(Object.create(EntryPageComponent.prototype), {
        entryConsentPopupOpen: false, landingContentRequestToken: 1,
        entryNetworkUnavailable: false, entryConsentViewOnly: false,
        endEntryPrivacyLoadingWindow: vi.fn(), syncEntryPrivacyApprovalsForRevision: vi.fn(),
        privacyPolicy: { state: () => ({}) }, loadEntryConsentState: () => null,
        changeDetectorRef: { markForCheck: vi.fn() }, onEntryConsentStateChanged: vi.fn()
      });
      component.finishEntryPrivacyLoad(1);
      expect(mark).not.toHaveBeenCalled();
      component.openEntryConsentPopup();
      expect(component.showEntryConsentPopup).toBe(true);
      expect(mark).toHaveBeenCalledExactlyOnceWith('privacy.open');
      component.finishEntryPrivacyLoad(1);
      expect(mark).toHaveBeenCalledTimes(1);
      component.showEntryConsentPopup = false;
      expect(mark).toHaveBeenLastCalledWith('privacy.close');
    } finally { delete window.__myscouteeLandingDebug; }
  });
});

it('keeps the selected landing group for members and allows all operator groups', () => {
  const openDemoBootstrapSelector = vi.fn();
  const component = Object.assign(Object.create(EntryPageComponent.prototype), {
    demoBootstrapSelectorStore: { openDemoBootstrapSelector },
    landingContent: { mode: () => 'work' }
  });
  component.openDemoUserSelectorPopup();
  const { acceptsUser } = openDemoBootstrapSelector.mock.calls[0][0];
  expect(acceptsUser({ baseGroupTypes: ['work'] }, 'member')).toBe(true);
  expect(acceptsUser({ baseGroupTypes: ['dating'] }, 'member')).toBe(false);
  expect(acceptsUser({}, 'admin')).toBe(false);
  expect(acceptsUser({}, 'operator')).toBe(true);
});

describe('Entry page content transitions', () => {
  function entry() {
    const display = {
      state: { ideasTotal: 7, supportedCountries: [{ countryCode: 'HU' }], loginAvailability: { eligible: true } },
      ideaCards: [{ id: 'one' }]
    };
    const loadDisplayState = vi.fn().mockResolvedValue(display);
    const component = Object.assign(Object.create(EntryPageComponent.prototype), {
      landingContent: { requestedMode: signal('dating'), loadDisplayState },
      changeDetectorRef: { markForCheck: vi.fn() },
      ngZone: { run: (task: () => void) => task() },
      landingContentRequestToken: 0, landingLoginAvailability: null,
      grantedLocationEligibilityRequestToken: 0,
      syncEntryPrivacyApprovalsForRevision: vi.fn(), loadEntryConsentState: () => null,
      onEntryConsentStateChanged: vi.fn()
    });
    return { component, loadDisplayState, display };
  }

  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('releases the current workspace as soon as its articles arrive without a delayed callback', async () => {
    const { component, loadDisplayState, display } = entry();
    await Promise.all([component.loadEntryContent(), component.loadEntryContent()]);
    expect(loadDisplayState).toHaveBeenCalledOnce();
    expect(component.landingContent.requestedMode()).toBe('dating');
    expect(component.landingIdeaCount).toBe(7);
    expect(component.landingSupportedCountries).toEqual(display.state.supportedCountries);
    expect(component.entryPrivacyLoading).toBe(false);
    expect(component.landingArticlesLoading).toBe(false);
    component.changeLandingMode('dating');
    expect(loadDisplayState).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(50);
    let finish!: (value: unknown) => void;
    loadDisplayState.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    component.changeLandingMode('work');
    expect(loadDisplayState).toHaveBeenCalledTimes(2);
    expect(component.landingContent.requestedMode()).toBe('work');
    expect(component.landingIdeaCards).toEqual([]);
    vi.advanceTimersByTime(50);
    expect(component.landingArticlesLoading).toBe(true);
    finish({ state: { ideasTotal: 1 }, ideaCards: [{ id: 'work' }] });
    await component.entryContentLoadPromise;
    expect(component.landingSupportedCountries).toEqual([]);
    expect(component.landingIdeaCount).toBe(1);
    expect(component.landingArticlesLoading).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(['resolve', 'reject'])('ignores a stale %s after changing language', async outcome => {
    const { component, loadDisplayState, display } = entry();
    let finish!: () => void;
    loadDisplayState.mockReturnValueOnce(new Promise((resolve, reject) => {
      finish = () => outcome === 'reject' ? reject(new Error('offline')) : resolve(display);
    }));
    const stale = component.loadEntryContent();
    loadDisplayState.mockResolvedValueOnce({ state: { ideasTotal: 2 }, ideaCards: [{ id: 'de' }] });
    component.changeLandingMode('dating', true);
    await component.entryContentLoadPromise;
    finish();
    await stale;
    expect(component.landingIdeaCards).toEqual([{ id: 'de' }]);
    expect(component.landingContentError).toBe('');
    expect(component.onEntryConsentStateChanged).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('clears failed content, allows retry and retains a resolved location on a later successful load', async () => {
    const { component, loadDisplayState } = entry();
    loadDisplayState.mockRejectedValueOnce(new Error('offline'));
    await component.loadEntryContent();
    expect(component.entryNetworkUnavailable).toBe(true);
    expect(component.landingContentError).toBe('content.load.error.title');
    expect(component.landingArticlesLoading).toBe(false);
    expect(component.landingSupportedCountries).toEqual([]);
    expect(component.landingIdeaCount).toBe(0);
    component.syncLandingLoginAvailability({ eligible: false }, 'coordinates');
    await component.loadEntryContent();
    expect(component.landingLoginAvailability.eligible).toBe(false);
    expect(component.landingContentError).toBe('');
    expect(component.landingIdeaCount).toBe(7);
    component.ngOnDestroy();
    component.changeDetectorRef.markForCheck.mockClear();
    vi.runAllTimers();
    expect(component.changeDetectorRef.markForCheck).not.toHaveBeenCalled();
  });
});

describe('Entry routing after authentication', () => {
  const account = { kind: 'authenticated', profile: { id: ' user ', name: 'Alex Turner', email: 'alex@example.org', initials: '' } };
  const demo = { kind: 'demo', userId: 'member' };

  function entry(redirect: string | null = '/events') {
    const identity = signal('one');
    return Object.assign(Object.create(EntryPageComponent.prototype), {
      sessionService: { identity, ensureSession: vi.fn(), restoreAuthSession: vi.fn(), logout: vi.fn() },
      route: { snapshot: { queryParamMap: { get: () => redirect } } },
      router: { navigateByUrl: vi.fn().mockResolvedValue(true) },
      usersService: { loadUserById: vi.fn() },
      changeDetectorRef: { detectChanges: vi.fn() },
      ngZone: { run: (task: () => void) => task() },
      postSessionGateToken: 0, onboardingOpen: false, showFirebaseAuthPopup: true,
      pendingDemoSessionUserId: '', destroyRef: { destroyed: false }
    });
  }

  it.each([
    [{ admin: true }, '/events', '/admin'],
    [{ hostTier: ' Admin ' }, '/events', '/admin'],
    [{ operator: true }, '/events', '/operator'],
    [{ profileFormVersion: 2 }, '/events', '/events'],
    [{ profileFormVersion: 2 }, '/admin', '/game'],
    [{ profileFormVersion: 2 }, '/admin/workspace', '/game']
  ] as const)('routes a loaded profile %o from %s to %s without another lookup', async (profile, from, to) => {
    const component = entry();
    await component.runPostSessionGate(account, from, profile);
    expect(component.router.navigateByUrl).toHaveBeenCalledExactlyOnceWith(to);
    expect(component.usersService.loadUserById).not.toHaveBeenCalled();
    expect(component.onboardingOpen).toBe(false);
  });

  it.each([null, { admin: true }, { operator: true }, { profileStatus: 'blocked' }, { profileStatus: 'deleted' }])(
    'does not offer a profile form for %o', profile => {
      expect(entry().requiresProfileOnboarding(profile)).toBe(false);
    }
  );

  it('uses the existing session before trying a restore, and handles a missing demo profile', async () => {
    const component = entry('invalid');
    component.sessionService.ensureSession.mockResolvedValue(demo);
    component.usersService.loadUserById.mockRejectedValue(new Error('missing'));
    await component.beginExistingSessionGate();
    expect(component.sessionService.restoreAuthSession).not.toHaveBeenCalled();
    expect(component.usersService.loadUserById).toHaveBeenCalledExactlyOnceWith('member', 8000);
    expect(component.router.navigateByUrl).toHaveBeenCalledExactlyOnceWith('/game');
  });

  it('restores a missing session at most once per automatic onboarding request', async () => {
    const component = entry();
    component.autoOnboardingRequested = true;
    component.entryConsentAccepted = true;
    component.beginAutoOnboardingIfReady();
    component.beginAutoOnboardingIfReady();
    await vi.waitFor(() => expect(component.sessionService.restoreAuthSession).toHaveBeenCalledOnce());
    expect(component.router.navigateByUrl).not.toHaveBeenCalled();
    expect(component.autoOnboardingRequested).toBe(false);
  });

  it.each([
    [{ name: '  Alex Turner  ', email: '', initials: '', imageUrl: ' photo ' }, 'Alex Turner', 'AT', ['photo']],
    [{ name: '', email: ' a@b.test ', initials: ' Q ' }, 'a@b.test', 'Q', []],
    [{ name: '', email: '', initials: '' }, 'Firebase User', 'FU', []]
  ] as const)('prepares registration for %o when the first server profile is missing', async (profile, name, initials, images) => {
    const component = entry();
    component.sessionService.restoreAuthSession.mockResolvedValue({ ...account, profile: { id: ' member ', ...profile } });
    await component.beginExistingSessionGate();
    expect(component.usersService.loadUserById).toHaveBeenCalledWith(undefined, 8000);
    expect(component.onboardingUser).toMatchObject({ id: 'member', name, initials, images, profileStatus: 'onboarding' });
    expect(component.showFirebaseAuthPopup).toBe(false);
    expect(component.onboardingOpen).toBe(true);
    expect(component.onboardingTitle).toBe('account.registration.required');
    expect(component.pendingRedirectAfterOnboarding).toBe('/events');
    expect(component.router.navigateByUrl).not.toHaveBeenCalled();
  });

  it.each(['active', 'onboarding'])('opens the appropriate form for an outdated %s profile', async status => {
    const component = entry();
    const user = { id: 'member', profileStatus: status, profileFormVersion: 0 };
    await component.runPostSessionGate(account, '/events', user);
    expect(component.onboardingUser).toBe(user);
    expect(component.onboardingTitle).toBe(status === 'active' ? 'profile.setup' : 'account.registration.required');
    expect(component.onboardingMessage).toBe(status === 'active' ? '' : 'profile.setup.registration.message');
    await component.onOnboardingDismissed();
    expect(component.onboardingOpen).toBe(false);
    expect(component.onboardingUser).toBeNull();
    expect(component.pendingRedirectAfterOnboarding).toBe('');
    expect(component.sessionService.logout).toHaveBeenCalledOnce();
    expect(component.router.navigateByUrl).toHaveBeenCalledExactlyOnceWith('/entry');
  });

  it('discards a profile after the session changes while the editor is loading', async () => {
    const component = entry();
    component.ensureOnboardingPopupLoaded = vi.fn(async () => component.sessionService.identity.set('two'));
    await component.runPostSessionGate(account, '/events', { id: 'one', profileStatus: 'onboarding' });
    expect(component.onboardingOpen).toBe(false);
    expect(component.showFirebaseAuthPopup).toBe(true);
    expect(component.changeDetectorRef.detectChanges).not.toHaveBeenCalled();
  });

  it('closes the profile form when navigation fails and returns to the selected route on success', async () => {
    const component = entry();
    component.router.navigateByUrl.mockResolvedValueOnce(false).mockRejectedValueOnce(Error('interrupted'));
    for (const route of ['/events', '/game']) {
      component.pendingRedirectAfterOnboarding = route;
      component.onboardingOpen = true;
      component.onboardingUser = account.profile;
      await component.onOnboardingCompleted(account.profile);
      expect(component.router.navigateByUrl).toHaveBeenLastCalledWith(route);
      expect(component.onboardingOpen).toBe(false);
      expect(component.onboardingUser).toBeNull();
    }
    await component.onOnboardingCompleted(account.profile);
    expect(component.router.navigateByUrl).toHaveBeenLastCalledWith('/events');
  });

  it('creates a new demo profile without retaining an admin redirect', async () => {
    const component = entry('/admin/workspace');
    const request = { complete: vi.fn() };
    await component.onDemoNewProfileRequested(request);
    expect(component.pendingDemoSessionUserId).toMatch(/^demo-profile-/);
    expect(component.onboardingUser).toMatchObject({
      id: component.pendingDemoSessionUserId, profileFormVersion: 0, profileStatus: 'onboarding'
    });
    expect(component.pendingRedirectAfterOnboarding).toBe('/game');
    expect(request.complete).toHaveBeenCalledOnce();
    expect(component.initialsFromText('   ')).toBe('U');
  });

  it('does not open a registration form after its page has been destroyed', async () => {
    const component = entry();
    component.ensureOnboardingPopupLoaded = vi.fn(async () => { component.destroyRef.destroyed = true; });
    await component.runPostSessionGate(account, '/events');
    expect(component.onboardingOpen).toBe(false);
    expect(component.changeDetectorRef.detectChanges).not.toHaveBeenCalled();
  });

  it('ignores a superseded request both before and after the profile lookup', async () => {
    const component = entry();
    const pending = component.runPostSessionGate(account, '/events');
    component.postSessionGateToken++;
    await pending;
    expect(component.usersService.loadUserById).not.toHaveBeenCalled();
    component.usersService.loadUserById.mockImplementation(async () => {
      component.sessionService.identity.set('two');
      return { admin: true };
    });
    await component.runPostSessionGate(account, '/events');
    expect(component.router.navigateByUrl).not.toHaveBeenCalled();
  });

  it('forwards a local incomplete profile through the editor before starting the demo session', async () => {
    const component = entry(null);
    const profile = { id: 'm', profileStatus: 'onboarding' };
    component.usersService = { localModeEnabled: true, peekCachedUserById: () => profile };
    const selection = { userId: ' m ', mode: 'member', complete: vi.fn(), fail: vi.fn() };
    await component.onDemoUserSelected(selection);
    expect(component.pendingDemoSessionUserId).toBe('m');
    expect(component.pendingRedirectAfterOnboarding).toBe('/game');
    expect(component.onboardingUser).toBe(profile);
    expect(selection.complete).toHaveBeenCalledOnce();
    await component.onDemoUserSelected({ ...selection, userId: '  ' });
    expect(selection.fail).toHaveBeenCalledOnce();
  });

  it('bridges selector completions and errors to their original request', async () => {
    const component = entry();
    const open = vi.fn();
    component.demoBootstrapSelectorStore = { openDemoBootstrapSelector: open };
    component.landingContent = { mode: () => 'work' };
    component.openDemoUserSelectorPopup();
    const options = open.mock.calls[0][0];
    const select = vi.fn();
    component.onDemoUserSelected = select;
    const profile = { id: 'one' };
    select.mockImplementationOnce(request => request.complete());
    expect(await options.onSelect('one', 'member', profile)).toBe(true);
    expect(select.mock.calls[0][0]).toMatchObject({ userId: 'one', mode: 'member', user: profile });
    for (const [message, value] of [['', ''], ['  disabled  ', 'disabled'], [undefined, false]]) {
      select.mockImplementationOnce(request => request.fail(message));
      expect(await options.onSelect('one', 'member', profile)).toBe(value);
    }
    component.onDemoNewProfileRequested = vi.fn().mockImplementationOnce(req => req.complete())
      .mockImplementationOnce(req => req.fail());
    expect(await options.onNewProfile()).toBe(true);
    expect(await options.onNewProfile()).toBe(false);
  });

  it('uses the operator selector only for a local session with consent', async () => {
    const component = entry();
    component.entryNetworkUnavailable = true;
    component.openEntryAuthPopup = vi.fn();
    component.openDemoUserSelectorPopup = vi.fn();
    component.ensureEntryConsent = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    component.usersService.localModeEnabled = true;
    component.sessionService.authMode = 'selector';
    await component.openEntryOperator();
    expect(component.ensureEntryConsent).not.toHaveBeenCalled();
    component.entryNetworkUnavailable = false;
    await component.openEntryOperator();
    expect(component.openDemoUserSelectorPopup).not.toHaveBeenCalled();
    await component.openEntryOperator();
    expect(component.openDemoUserSelectorPopup).toHaveBeenCalledExactlyOnceWith('operator', ['operator']);
    component.usersService.localModeEnabled = false;
    await component.openEntryOperator();
    component.sessionService.authMode = 'firebase';
    await component.openEntryOperator();
    expect(component.openEntryAuthPopup.mock.calls).toEqual([
      [{ forceAuthPopup: true, bypassConsumerEligibility: true }],
      [{ forceAuthPopup: false, bypassConsumerEligibility: true }]
    ]);
  });

  it('keeps busy login open, lets a handled Escape pass and cancels only the idle account link', () => {
    const component = entry();
    const cancel = vi.fn();
    const submit = vi.fn();
    Object.assign(component.sessionService, { authBusy: () => false, authNotice: () => 'notice', cancelFirebaseAccountLink: cancel });
    component.onFirebaseAuthRequested = submit;
    component.firebaseEntryTransitionBusy = true;
    component.onRequestFirebaseAuth({ provider: 'google' });
    component.closeFirebaseAuthPopup();
    expect(submit).not.toHaveBeenCalled();
    expect(cancel).not.toHaveBeenCalled();
    expect(component.firebaseAuthMessage).toBe('notice');
    component.firebaseEntryTransitionBusy = false;
    component.onRequestFirebaseAuth({ provider: 'google' });
    expect(submit).toHaveBeenCalledExactlyOnceWith({ provider: 'google' });
    const stopPropagation = vi.fn();
    component.onGlobalEscape({ defaultPrevented: true, stopPropagation });
    expect(component.showFirebaseAuthPopup).toBe(true);
    component.onGlobalEscape({ stopPropagation });
    component.onGlobalEscape({ stopPropagation });
    expect(stopPropagation).toHaveBeenCalledOnce();
    expect(cancel).toHaveBeenCalledOnce();
    expect(component.showFirebaseAuthPopup).toBe(false);
    expect(component.pendingFirebaseEntryCoordinates).toBeNull();
  });
});

describe('Entry page routes and lazy dependencies', () => {
  it('keeps language and query parameters while opening, replacing and closing an article', () => {
    const navigate = vi.fn();
    const component = Object.assign(Object.create(EntryPageComponent.prototype), {
      router: { navigate }, route: {}, i18n: { currentLanguage: () => 'hu' },
      landingContent: { mode: () => 'work' }, articleSlug: ''
    });
    component.selectArticle('article-a');
    expect(navigate).toHaveBeenLastCalledWith(['/', 'hu', 'work', 'articles', 'article-a'],
      { queryParamsHandling: 'preserve', replaceUrl: false });
    component.articleSlug = 'article-a';
    component.selectArticle('article-b');
    expect(navigate).toHaveBeenLastCalledWith(['/', 'hu', 'work', 'articles', 'article-b'],
      { queryParamsHandling: 'preserve', replaceUrl: true });
    component.selectArticle('');
    expect(navigate).toHaveBeenLastCalledWith(['/', 'hu', 'work'],
      { queryParamsHandling: 'preserve', replaceUrl: true });
    component.selectSection('features');
    expect(navigate).toHaveBeenLastCalledWith([], {
      relativeTo: component.route, fragment: 'features', replaceUrl: false, queryParamsHandling: 'preserve'
    });
    component.selectSection('');
    expect(navigate).toHaveBeenLastCalledWith([], expect.objectContaining({ fragment: '', replaceUrl: true }));
    component.selectLandingMode('community');
    expect(navigate).toHaveBeenLastCalledWith(['/', 'hu', 'community'],
      { queryParamsHandling: 'merge', queryParams: { mode: null } });
    expect(component.isAdminShellRedirect(null)).toBe(false);
  });

  it('resolves the users service once for overlapping requests', async () => {
    const service = {};
    const component = Object.assign(Object.create(EntryPageComponent.prototype), {
      injector: { get: vi.fn(() => service) }
    });
    const first = component.loadUsersService();
    const next = component.loadUsersService();
    expect(await first).toBe(service);
    expect(await next).toBe(service);
    expect(await component.loadUsersService()).toBe(service);
    expect(component.injector.get).toHaveBeenCalledOnce();
  });

  it('skips native logs and mobile layout in an environment without a browser window', () => {
    const component = Object.create(EntryPageComponent.prototype);
    vi.stubGlobal('window', undefined);
    try {
      component.logNativeAuthStage('entry-auth-finished');
      component.onWindowResize();
      expect(component.isMobileView).toBe(false);
    } finally { vi.unstubAllGlobals(); }
  });

  it('initializes the configured Firebase runtime before refreshing the entry controls', async () => {
    const enabled = environment.firebaseLoginEnabled;
    const component = Object.assign(Object.create(EntryPageComponent.prototype), {
      firebaseAppService: { ensureFirebaseRuntime: vi.fn() },
      syncEntryAuthGateState: vi.fn()
    });
    try {
      environment.firebaseLoginEnabled = true;
      await component.synchronizeDeploymentAuthMode();
      expect(component.firebaseAppService.ensureFirebaseRuntime).toHaveBeenCalledOnce();
      expect(component.syncEntryAuthGateState).toHaveBeenCalledOnce();
    } finally { environment.firebaseLoginEnabled = enabled; }
  });

  it('uses the browser random bytes on older WebViews without randomUUID', () => {
    const component = Object.create(EntryPageComponent.prototype);
    const getRandomValues = vi.fn(crypto.getRandomValues.bind(crypto));
    vi.stubGlobal('crypto', { getRandomValues });
    try {
      expect(component.randomToken()).toMatch(/^[a-z0-9]+-[0-9a-f]{8}-/);
      expect(getRandomValues).toHaveBeenCalledOnce();
    } finally { vi.unstubAllGlobals(); }
  });
});
