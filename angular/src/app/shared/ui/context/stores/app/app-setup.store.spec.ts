import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AppLocationService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/app-location.service';
import { FirebaseMessagingService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/notifications/firebase-messaging.service';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import { PwaService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/pwa.service';
import { UserProfileStore } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/profile/user-profile.store';
import { AppSetupStore } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/app/app-setup.store';
import { APP_STORAGE_KEYS } from '@fssrepository/myscoutee-base/app/shared/core/common/storage-scope';
import { EntryPageComponent } from '../../../../../entry/components/entry-page/entry-page.component';

describe('Setup launcher counts available device choices', () => {
  afterEach(() => {
    TestBed.resetTestingModule(); vi.unstubAllGlobals();
    localStorage.removeItem(APP_STORAGE_KEYS.locationTrackingEnabled);
  });

  it.each(['next', 'close'] as const)('reopens incomplete setup and skips saved choices on the next Login after %s', async action => {
    const point = { latitude: 47, longitude: 19 };
    const previous = localStorage.getItem(APP_STORAGE_KEYS.entryConsent);
    localStorage.removeItem(APP_STORAGE_KEYS.entryConsent);
    vi.stubGlobal('navigator', { permissions: { query: vi.fn().mockResolvedValue({ state: 'granted' }) } });
    const location = {
      trackingEnabled: signal(true), browserCoordinates: signal(point), loadSavedCoordinates: vi.fn().mockResolvedValue(point),
      setTrackingEnabled: vi.fn(), requestCurrentCoordinates: vi.fn()
    };
    const messaging = { notificationsConfigured: true, deviceNotificationsEnabled: () => false,
      refreshNotificationPermission: vi.fn(), prepareNotificationConfiguration: vi.fn().mockResolvedValue(undefined),
      requestEntryPermission: vi.fn() };
    TestBed.configureTestingModule({ providers: [
      { provide: PwaService, useValue: { dismissInstallPrompt: vi.fn() } },
      { provide: AppLocationService, useValue: location },
      { provide: FirebaseMessagingService, useValue: messaging },
      { provide: UserProfileStore, useValue: { activeUserId: () => '', activeUserLocationMissing: () => false } },
      { provide: I18nService, useValue: { translate: (key: string) => key } }
    ] });
    const store = TestBed.inject(AppSetupStore);
    const check = vi.fn().mockResolvedValue({ eligible: true });
    const entry = Object.assign(Object.create(EntryPageComponent.prototype), {
      entryNetworkUnavailable: false, entryAuthUnavailable: false, loginEligibilityBusy: false,
      grantedLocationEligibilityRequestToken: 0, entryPrivacyLoading: false, showFirebaseAuthPopup: false,
      sessionService: { authMode: 'firebase', accountProfile: () => null, identity: () => null },
      synchronizeDeploymentAuthMode: vi.fn(), syncLandingLoginAvailability: vi.fn(),
      landingGuide: { closePopup: vi.fn() }, appSetupStore: store, appLocationService: location,
      privacyPolicy: { state: () => ({}), activeRevision: () => ({ id: 'privacy', version: 1 }) },
      usersService: { checkLocationEligibility: check }, ensureFirebaseAuthPopupLoaded: vi.fn()
    });
    try {
      const first = entry.openEntryFirebaseAuth();
      await vi.waitFor(() => expect(store.loginRequested()).toBe(true));
      expect(store.loginNextEnabled()).toBe(false);
      store.close();
      await first;
      expect(entry.showFirebaseAuthPopup).toBe(false);
      const second = entry.openEntryFirebaseAuth();
      await vi.waitFor(() => expect(store.loginRequested()).toBe(true));
      expect(store.loginNextEnabled()).toBe(false);
      localStorage.setItem(APP_STORAGE_KEYS.entryConsent, JSON.stringify({
        version: 'privacy:privacy:v1', accepted: true, acceptedAtIso: new Date().toISOString()
      }));
      entry.onEntryConsentStateChanged(true);
      expect(store.loginNextEnabled()).toBe(true);
      expect(entry.showFirebaseAuthPopup).toBe(false);
      if (action === 'next') {
        await Promise.all([store.allow('next'), store.allow('next')]);
      } else {
        store.close();
      }
      await second;
      expect(store.isOpen()).toBe(false);
      expect(entry.showFirebaseAuthPopup).toBe(action === 'next');
      expect(check).toHaveBeenCalledTimes(action === 'next' ? 1 : 0);
      if (action === 'next') expect(check).toHaveBeenCalledWith(point);
      entry.showFirebaseAuthPopup = false;
      await entry.openEntryFirebaseAuth();
      expect(store.isOpen()).toBe(false);
      expect(entry.showFirebaseAuthPopup).toBe(true);
      expect(check).toHaveBeenCalledTimes(action === 'next' ? 2 : 1);
      expect(check).toHaveBeenLastCalledWith(point);
      expect(location.requestCurrentCoordinates).not.toHaveBeenCalled();
      expect(messaging.requestEntryPermission).not.toHaveBeenCalled();
    } finally {
      if (previous === null) localStorage.removeItem(APP_STORAGE_KEYS.entryConsent);
      else localStorage.setItem(APP_STORAGE_KEYS.entryConsent, previous);
    }
  });

  it.each([true, false, null])('opens Login with location off when coordinates are missing despite saved approval (%s)', async saved => {
    localStorage.removeItem(APP_STORAGE_KEYS.locationTrackingEnabled);
    if (saved !== null) localStorage.setItem(APP_STORAGE_KEYS.locationTrackingEnabled, String(saved));
    const query = vi.fn().mockResolvedValue({ state: 'granted', onchange: null });
    const getCurrentPosition = vi.fn();
    vi.stubGlobal('navigator', { permissions: { query }, geolocation: { getCurrentPosition } });
    TestBed.configureTestingModule({ providers: [
      { provide: PwaService, useValue: { dismissInstallPrompt: vi.fn() } },
      { provide: AppLocationService, useValue: {
        trackingEnabled: () => saved !== false,
        browserCoordinates: signal(null), loadSavedCoordinates: vi.fn().mockResolvedValue(null)
      } },
      { provide: FirebaseMessagingService, useValue: {
        deviceNotificationsEnabled: () => false, refreshNotificationPermission: vi.fn(),
        prepareNotificationConfiguration: vi.fn().mockResolvedValue(undefined)
      } },
      { provide: UserProfileStore, useValue: { activeUserId: () => '', activeUserLocationMissing: () => false } },
      { provide: I18nService, useValue: {} }
    ] });
    const store = TestBed.inject(AppSetupStore);
    const entry = Object.assign(Object.create(EntryPageComponent.prototype), {
      entryNetworkUnavailable: false, entryAuthUnavailable: false, loginEligibilityBusy: false,
      grantedLocationEligibilityRequestToken: 0,
      showFirebaseAuthPopup: false, sessionService: { authMode: 'firebase', accountProfile: () => null, identity: () => null },
      synchronizeDeploymentAuthMode: vi.fn().mockResolvedValue(undefined),
      ensureEntryConsent: vi.fn().mockResolvedValue(true),
      landingGuide: { closePopup: vi.fn() }, appSetupStore: store,
      appLocationService: { loadSavedCoordinates: vi.fn().mockResolvedValue(null) },
      ensureFirebaseAuthPopupLoaded: vi.fn().mockResolvedValue(undefined)
    });
    const pending = entry.openEntryAuthPopup();
    await vi.waitFor(() => expect(store.locationPermissionPending()).toBe(false));
    await vi.waitFor(() => expect(store.isOpen()).toBe(true));
    await store.refreshPermissions();
    expect(store.locationSelected()).toBe(false);
    expect(store.locationSetupMissing()).toBe(true);
    expect(entry.showFirebaseAuthPopup).toBe(false);
    expect(getCurrentPosition).not.toHaveBeenCalled();
    store.close();
    await pending;
    expect(entry.showFirebaseAuthPopup).toBe(false);
    expect(localStorage.getItem(APP_STORAGE_KEYS.locationTrackingEnabled)).toBe(saved === null ? null : String(saved));
  });

});
