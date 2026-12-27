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
      openDemoUserSelectorPopup: vi.fn(), requestCurrentLocation: vi.fn()
    });
    await component.openEntryDemo();
    expect(component.openDemoUserSelectorPopup).toHaveBeenCalledOnce();
    expect(component.appSetupStore.explainMissingSetup).not.toHaveBeenCalled();
    expect(component.requestCurrentLocation).not.toHaveBeenCalled();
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
      grantedLocationEligibilityPromise: null,
      entryNetworkUnavailable: false,
      landingLoginAvailability: { eligible: false, partitionKey: null },
      locationEligibilityResolvedFromCoordinates: true,
      browserLocationAutoRequestAttempted: true,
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
      expect(component.browserLocationAutoRequestAttempted).toBe(false);
    }
    expect(component.loadEntryContent).toHaveBeenCalledTimes(2);
    expect(component.synchronizeDeploymentAuthMode).toHaveBeenCalledTimes(2);
  });

  it('ignores an eligibility answer arriving after disconnection', async () => {
    const component = entry();
    let resolveEligibility!: (value: { eligible: boolean }) => void;
    const eligibility = new Promise<{ eligible: boolean }>(resolve => { resolveEligibility = resolve; });
    const requestStarted = vi.fn();
    Object.assign(component, {
      ngZone: { run: (fn: () => void) => fn() },
      queryGeolocationPermissionState: vi.fn().mockResolvedValue('granted'),
      requestCurrentLocation: vi.fn().mockResolvedValue({ latitude: 47.4979, longitude: 19.0402 }),
      usersService: { checkLocationEligibility: () => { requestStarted(); return eligibility; } }
    });
    const pending = component.resolveBrowserLocationAccess(1);
    await vi.waitFor(() => expect(requestStarted).toHaveBeenCalledOnce());
    component.onBrowserOffline();
    resolveEligibility({ eligible: true });
    await pending;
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
  it.each(['prompt', 'denied', 'granted'])('waits in the location popup before Firebase even with %s permission', async permission => {
    let complete!: (allowed: boolean) => void;
    const component = Object.assign(Object.create(EntryPageComponent.prototype), {
      entryNetworkUnavailable: false, entryAuthUnavailable: false, loginEligibilityBusy: false,
      showFirebaseAuthPopup: false, sessionService: { authMode: 'firebase', accountProfile: () => null, identity: () => null },
      grantedLocationEligibilityRequestToken: 0,
      synchronizeDeploymentAuthMode: vi.fn().mockResolvedValue(undefined), ensureEntryConsent: () => true,
      appLocationService: { loadSavedCoordinates: vi.fn().mockResolvedValue(null) },
      queryGeolocationPermissionState: vi.fn().mockResolvedValue(permission),
      landingGuide: { closePopup: vi.fn() },
      ensureFirebaseAuthPopupLoaded: vi.fn().mockResolvedValue(undefined),
      appSetupStore: { requestForLogin: vi.fn(() => new Promise(resolve => { complete = resolve; })), guideRequested: { set: vi.fn() } }
    });
    const pending = component.openEntryAuthPopup();
    await vi.waitFor(() => expect(component.appSetupStore.requestForLogin).toHaveBeenCalledOnce());
    expect(component.showFirebaseAuthPopup).toBe(false);
    expect(component.queryGeolocationPermissionState).not.toHaveBeenCalled();
    complete(true);
    await pending;
    expect(component.showFirebaseAuthPopup).toBe(true);
    expect(component.ensureFirebaseAuthPopupLoaded).toHaveBeenCalledOnce();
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
      isLoginBlockedByLandingBundle: ReturnType<typeof vi.fn>;
      isLoginLocationRequiredByLandingBundle: ReturnType<typeof vi.fn>;
      ensureHttpLoginAccessAllowed: ReturnType<typeof vi.fn>;
      ensureEntryConsent: ReturnType<typeof vi.fn>;
      openBundledLoginUnavailableInfo: ReturnType<typeof vi.fn>;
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
    component.isLoginBlockedByLandingBundle = vi.fn().mockReturnValue(true);
    component.isLoginLocationRequiredByLandingBundle = vi.fn().mockReturnValue(true);
    component.ensureHttpLoginAccessAllowed = vi.fn().mockResolvedValue(false);
    component.ensureEntryConsent = vi.fn().mockReturnValue(true);
    component.openBundledLoginUnavailableInfo = vi.fn();
    component.synchronizeDeploymentAuthMode = vi.fn().mockResolvedValue(undefined);
    Object.assign(component, { firebaseMessagingService: { entryPermissionPending: false },
      landingGuide: { enabled: () => true, closePopup: vi.fn() },
      appSetupStore: { explainMissingSetup: vi.fn(() => false), guideRequested: { set: vi.fn() } } });

    await component.openEntryAuthPopup({
      forceAuthPopup: true,
      bypassConsumerEligibility: true
    });

    expect(component.isLoginBlockedByLandingBundle).not.toHaveBeenCalled();
    expect(component.isLoginLocationRequiredByLandingBundle).not.toHaveBeenCalled();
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
      isLoginBlockedByLandingBundle: ReturnType<typeof vi.fn>;
      isLoginLocationRequiredByLandingBundle: ReturnType<typeof vi.fn>;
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
    component.isLoginBlockedByLandingBundle = vi.fn().mockReturnValue(false);
    component.isLoginLocationRequiredByLandingBundle = vi.fn().mockReturnValue(false);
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
      appLocationService: { loadSavedCoordinates: vi.fn().mockResolvedValue(null), stageLoginCoordinates: vi.fn() },
      locationEligibilityResolvedFromCoordinates: false,
      landingLoginAvailability: null,
      grantedLocationEligibilityRequestToken: 1,
      grantedLocationEligibilityPromise: null,
      firebaseMessagingService: { entryPermissionPending: false },
      queryGeolocationPermissionState: vi.fn().mockResolvedValue('granted'),
      requestCurrentLocation: vi.fn().mockResolvedValue({ latitude: 47, longitude: 19 }),
      usersService: { checkLocationEligibility: vi.fn().mockResolvedValue({ eligible: true }) },
      appSetupStore: { requestForLogin: vi.fn(), locationSetupMissing: () => false },
      requestLocationAccessFromDialog: vi.fn().mockResolvedValue(true),
      dialogStore: { openInfo: vi.fn() },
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
    expect(component.requestCurrentLocation).not.toHaveBeenCalled();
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
    expect(component.requestCurrentLocation).not.toHaveBeenCalled();
    expect(component.queryGeolocationPermissionState).not.toHaveBeenCalled();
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

  it('discards an eligibility response after the setup popup was closed', async () => {
    const component = grantedPermissionsEntry();
    Object.assign(component, { grantedLocationEligibilityRequestToken: 0, landingGuide: { closePopup: vi.fn() } });
    Object.assign(component.appSetupStore, { guideRequested: { set: vi.fn() }, loginRequested: () => false, isOpen: () => false });
    component.appSetupStore.requestForLogin.mockImplementation((check: (point: { latitude: number; longitude: number }) => Promise<boolean>) => check({ latitude: 47, longitude: 19 }));
    expect(await component.ensureHttpLoginAccessAllowed()).toBe(false);
    expect(component.pendingFirebaseEntryCoordinates).toBeNull();
  });

  it('waits for an explicit user action while browser permission is prompt', async () => {
    const component = Object.create(EntryPageComponent.prototype) as {
      grantedLocationEligibilityRequestToken: number;
      queryGeolocationPermissionState: ReturnType<typeof vi.fn>;
      requestCurrentLocation: ReturnType<typeof vi.fn>;
      resolveBrowserLocationAccess: (requestToken: number) => Promise<void>;
    };
    Object.assign(component, { sessionService: { activeUserId: () => 'member', identity: () => 'session-a' } });
    component.grantedLocationEligibilityRequestToken = 7;
    component.queryGeolocationPermissionState = vi.fn().mockResolvedValue('prompt');
    component.requestCurrentLocation = vi.fn();

    await component.resolveBrowserLocationAccess(7);

    expect(component.queryGeolocationPermissionState).toHaveBeenCalledOnce();
    expect(component.requestCurrentLocation).not.toHaveBeenCalled();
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
    return Object.assign(Object.create(EntryPageComponent.prototype), {
      pendingRedirectAfterOnboarding: '/game',
      pendingDemoSessionUserId: 'new-demo-user',
      usersService: {
        localModeEnabled,
        loadUserById: vi.fn().mockResolvedValue({ id: 'new-demo-user' })
      },
      sessionService: {
        startDemoSession: vi.fn().mockReturnValue({ kind: 'demo', userId: 'new-demo-user' }),
        startTrackedDemoSession: vi.fn().mockResolvedValue({ kind: 'demo', userId: 'new-demo-user' }),
        logout: vi.fn().mockResolvedValue(undefined)
      },
      router: { navigateByUrl: vi.fn().mockResolvedValue(true) }
    });
  }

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
      ['work', ['dating'], undefined]
    ])(`leaves %s data loading to the existing load ring after ${local ? 'local' : 'HTTP'} selection`, async (mode, baseGroupTypes, httpWorkspace) => {
      const { component, selection } = fixture(local, accepted);
      component.landingContent.mode = () => mode;
      Object.assign(selection.user, { baseGroupTypes });
      component.usersService.loadProfileExtById = vi.fn().mockResolvedValue({ profile: selection.user });
      await component.onDemoUserSelected(selection);
      expect(component.usersService.loadUserById).not.toHaveBeenCalled();
      expect(component.usersService.loadProfileExtById).not.toHaveBeenCalled();
      expect(component.router.navigateByUrl).toHaveBeenCalledExactlyOnceWith('/game', ...local ? [] : [{ state: { avatarLoading: true } }]);
      const workspace = local && mode === 'work' ? 'myscoutee-work' : httpWorkspace;
      if (!local && (mode === 'dating' || workspace === undefined)) {
        expect(component.usersService.stageInitialWorkspace).not.toHaveBeenCalled();
      } else {
        expect(component.usersService.stageInitialWorkspace).toHaveBeenCalledExactlyOnceWith(workspace);
      }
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
      usersService: { loadUserById: vi.fn().mockResolvedValue({ id: 'member', locationCoordinates }) },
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

  it.each(['missing', 'outdated', 'current'])('counts %s consent without prompting on startup or refresh', saved => {
    const revision = { id: 'privacy', version: 2 };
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
    expect(component.appSetupStore.privacyMissing.set).toHaveBeenLastCalledWith(saved !== 'current');
    revision.version++;
    component.finishEntryPrivacyLoad(1);
    expect(component.showEntryConsentPopup).toBe(false);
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
