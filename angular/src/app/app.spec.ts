import { Component, ErrorHandler, signal, type WritableSignal } from '@angular/core';
import { By } from '@angular/platform-browser';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { type UiBranding as DeploymentBrandingDto } from '@fssrepository/myscoutee-components';
import { DEFAULT_DEPLOYMENT_BRANDING, DEFAULT_DEPLOYMENT_PRIVACY_CONTACT, DEFAULT_DEPLOYMENT_SOCIAL_LINKS } from './shared/core/contracts';
import { DeploymentConfigurationService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/deployment-configuration.service';

import { App, SHELL_EXTENSIONS } from '@fssrepository/myscoutee-base/app/app';
import { WorkspaceOverlays } from './workspace-overlays';
import { routes } from './app.routes';
import { AppSetupStore } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/app/app-setup.store';
import { PaymentAuthorizationService } from './shared/core/base/services/payments/payment-authorization.service';
import { POPUP_ADAPTERS, POPUP_ADAPTER } from './shared/ui/context/popup-adapter-loaders';

@Component({ selector: 'test-setup-popup', template: 'setup' })
class SetupPopup {}
@Component({ selector: 'test-payment-popup', template: 'payment' })
class PaymentPopup {}

describe('App', () => {
  let branding: WritableSignal<DeploymentBrandingDto>;

  beforeEach(async () => {
    branding = signal(structuredClone(DEFAULT_DEPLOYMENT_BRANDING));
    await TestBed.configureTestingModule({
      imports: [App, SetupPopup, PaymentPopup],
      providers: [
        provideRouter(routes),
        { provide: SHELL_EXTENSIONS, useValue: { overlays: WorkspaceOverlays, loadSideMenu: vi.fn() } },
        {
          provide: DeploymentConfigurationService,
          useValue: {
            branding,
            firebaseMessagingConfigured: signal(false),
            socialLinks: signal(DEFAULT_DEPLOYMENT_SOCIAL_LINKS),
            privacyContact: signal(DEFAULT_DEPLOYMENT_PRIVACY_CONTACT),
            initialize: vi.fn().mockResolvedValue(DEFAULT_DEPLOYMENT_BRANDING)
          }
        }
      ]
    }).compileComponents();
  });

  afterEach(() => vi.restoreAllMocks());

  it('should create the app', () => {
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance;
    expect(app).toBeTruthy();
  });

  it('should render the entry page', async () => {
    const fixture = TestBed.createComponent(App);
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/');
    fixture.detectChanges();
    await fixture.whenStable();
    const page = fixture.debugElement.query(By.css('app-entry-page')).componentInstance;
    const resize = vi.spyOn(page, 'onWindowResize');
    window.dispatchEvent(new Event('resize'));
    expect(resize).toHaveBeenCalledOnce();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('app-entry-page')).not.toBeNull();
    expect(compiled.querySelector('.entry-brand')?.getAttribute('aria-label'))
      .toBe(DEFAULT_DEPLOYMENT_BRANDING.productName);
    const escape = vi.spyOn(page, 'onGlobalEscape');
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(escape).toHaveBeenCalledOnce();
    window.dispatchEvent(new Event('offline'));
    expect(page.entryNetworkUnavailable).toBe(true);
    const reload = vi.spyOn(page, 'loadEntryContent').mockResolvedValue(undefined);
    window.dispatchEvent(new Event('online'));
    expect(page.entryNetworkUnavailable).toBe(false);
    expect(reload).toHaveBeenCalledOnce();
  });

  it('loads setup only when requested, shows its loading surface and retains the mounted instance', async () => {
    const open = signal(false);
    vi.spyOn(TestBed.inject(AppSetupStore), 'isOpen').mockImplementation(open);
    let finish!: (value: any) => void;
    const load = vi.spyOn(TestBed.inject(POPUP_ADAPTERS), 'load')
      .mockImplementation(() => new Promise<any>(resolve => { finish = resolve; }));
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    expect(load).not.toHaveBeenCalled();
    open.set(true);
    fixture.detectChanges();
    expect(load).toHaveBeenCalledExactlyOnceWith(POPUP_ADAPTER.APP_SETUP);
    expect(fixture.nativeElement.querySelector('app-indicator')).not.toBeNull();
    // A request closed during download must not be reopened when code arrives.
    open.set(false);
    finish({ AppSetupPopupComponent: SetupPopup });
    await fixture.whenStable();
    fixture.detectChanges();
    const mounted = fixture.nativeElement.querySelector('test-setup-popup');
    expect(mounted).not.toBeNull();
    expect(open()).toBe(false);
    open.set(true);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('test-setup-popup')).toBe(mounted);
    expect(load).toHaveBeenCalledTimes(1);
    fixture.destroy();
  });

  it('keeps payment code unloaded until a provider waiting surface exists', async () => {
    const surface = signal<{id: string; url: string} | null>(null);
    vi.spyOn(TestBed.inject(PaymentAuthorizationService), 'waitingSurface').mockImplementation(surface);
    const load = vi.spyOn(TestBed.inject(POPUP_ADAPTERS), 'load')
      .mockResolvedValue({ PaymentAuthorizationPopupComponent: PaymentPopup } as any);
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    expect(load).not.toHaveBeenCalled();
    surface.set({ id: 'payment', url: 'https://provider.invalid/waiting' });
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(load).toHaveBeenCalledExactlyOnceWith(POPUP_ADAPTER.PAYMENT_AUTHORIZATION);
    const mounted = fixture.nativeElement.querySelector('test-payment-popup');
    expect(mounted).not.toBeNull();
    surface.set(null);
    fixture.detectChanges();
    surface.set({ id: 'next-payment', url: 'https://provider.invalid/next' });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('test-payment-popup')).toBe(mounted);
    expect(load).toHaveBeenCalledTimes(1);
    fixture.destroy();
  });

  it('resolves a removed landing mode when the deployment changes the available products', async () => {
    const fixture = TestBed.createComponent(App);
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/hu/work?redirect=%2Fgame#features');
    fixture.detectChanges();
    await fixture.whenStable();
    const page = fixture.debugElement.query(By.css('app-entry-page')).componentInstance;
    await router.navigateByUrl('/hu/work?redirect=%2Fgame%3Fref%3Dcontact#contact');
    await fixture.whenStable();
    expect(page.landingSection).toBe('contact');
    expect(page.landingContent.mode()).toBe('work');
    page.workspace.enabledTypes.set(['community']);
    await fixture.whenStable();
    expect(page.landingContent.mode()).toBe('community');
    await page.entryContentLoadPromise;
    fixture.detectChanges();
    expect(page.landingArticlesLoading).toBe(false);
    fixture.destroy();
  });

  it('keeps the same consent panel while opening and closing the document', async () => {
    const fixture = TestBed.createComponent(App);
    await TestBed.inject(Router).navigateByUrl('/en/dating');
    fixture.detectChanges();
    await fixture.whenStable();
    const page = fixture.debugElement.query(By.css('app-entry-page')).componentInstance;
    await page.entryContentLoadPromise;
    fixture.detectChanges();
    const panel = () => fixture.nativeElement.querySelector('.entry-consent') as HTMLElement | null;
    const original = panel()!;
    expect(original.querySelector('.entry-consent-version')?.textContent).toBe(page.privacyVersion());
    expect(page.documentViewerComponent()).toBeNull();
    original.querySelector<HTMLButtonElement>('button.options')!.click();
    fixture.detectChanges();
    expect(panel()).toBe(original);
    expect(original.hasAttribute('inert')).toBe(true);
    await page.ensureDocumentViewerLoaded();
    fixture.detectChanges();
    expect(panel()).toBe(original);
    fixture.debugElement.query(By.css('app-document-viewer .ui-popup__close')).nativeElement.click();
    fixture.detectChanges();
    expect(panel()).toBe(original);
    expect(original.hasAttribute('inert')).toBe(false);
    fixture.destroy();
  });

  it('shows compact choices from Setup and loads the shared document viewer only for more options', async () => {
    const fixture = TestBed.createComponent(App);
    const router = TestBed.inject(Router);
    const setup = TestBed.inject(AppSetupStore);
    const load = vi.spyOn(TestBed.inject(POPUP_ADAPTERS), 'load');
    await router.navigateByUrl('/hu/work?redirect=%2Fgame%3Faffiliate%3Ddemo');
    fixture.detectChanges();
    await fixture.whenStable();
    const page = fixture.debugElement.query(By.css('app-entry-page')).componentInstance;
    await page.entryContentLoadPromise;
    expect(page.landingContent.mode()).toBe('work');
    setup.openPrivacy();
    fixture.detectChanges();
    expect(setup.privacyRequested()).toBe(false);
    expect(page.showEntryConsentPopup).toBe(false);
    expect(page.documentViewerComponent()).toBeNull();
    const compact = fixture.nativeElement.querySelector('.setup-consent');
    expect(compact.querySelector('.ui-popup__badge').textContent.trim()).toBe(page.privacyVersion());
    compact.querySelector('button.options').click();
    fixture.detectChanges();
    expect(page.showEntryConsentPopup).toBe(true);
    await page.ensureDocumentViewerLoaded();
    fixture.detectChanges();
    const viewers = () => fixture.debugElement.queryAll(By.css('app-document-viewer'))
      .map(element => element.componentInstance);
    const privacy = viewers().find(viewer => viewer.config().open);
    expect(privacy.config().closeOnBackdrop).toBe(true);
    const action = vi.spyOn(page, 'onEntryPrivacyDocumentAction');
    privacy.action.emit({ id: 'dismiss', selectedSectionIds: [] });
    expect(action).toHaveBeenCalledOnce();
    const closeDocument = () => fixture.debugElement
      .query(By.css('app-document-viewer .ui-popup__close')).nativeElement.click();
    closeDocument();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.setup-consent')).toBe(compact);
    compact.querySelector('.ui-popup__close').click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.setup-consent')).toBeNull();
    const landing = fixture.debugElement.query(By.css('app-entry-landing'));
    landing.triggerEventHandler('consentRequested');
    fixture.detectChanges();
    const preferences = viewers().find(viewer => viewer.config().open);
    expect(preferences.config().closeOnBackdrop).toBe(true);
    closeDocument();
    fixture.detectChanges();
    landing.triggerEventHandler('termsRequested');
    fixture.detectChanges();
    expect(viewers().map(viewer => viewer.config().open)).toEqual([true]);
    expect(load.mock.calls.filter(([key]) => key === POPUP_ADAPTER.DOCUMENT_VIEWER)).toHaveLength(1);
    fixture.destroy();
  });

  it('shows the existing unavailable document from Setup if no policy can be approved', async () => {
    const fixture = TestBed.createComponent(App);
    await TestBed.inject(Router).navigateByUrl('/en/dating');
    fixture.detectChanges();
    await fixture.whenStable();
    const page = fixture.debugElement.query(By.css('app-entry-page')).componentInstance;
    await page.entryContentLoadPromise;
    page.privacyPolicy.applyState({ ...page.privacyPolicy.state(), activeRevision: null, revisions: [] });
    TestBed.inject(AppSetupStore).openPrivacy();
    fixture.detectChanges();
    await page.ensureDocumentViewerLoaded();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.setup-consent')).toBeNull();
    expect(page.entryPrivacyDocumentConfig()).toMatchObject({ open: true, sections: [] });
    expect(page.entryPrivacyDocumentConfig().actions.at(-1).disabled).toBe(true);
    fixture.destroy();
  });

  it('reports overlay import errors for both setup and payment', async () => {
    vi.spyOn(TestBed.inject(AppSetupStore), 'isOpen').mockReturnValue(true);
    vi.spyOn(TestBed.inject(PaymentAuthorizationService), 'waitingSurface').mockReturnValue({
      id: 'pay',
      url: 'test'
    } as any);
    const error = new Error('Import failed');
    vi.spyOn(TestBed.inject(POPUP_ADAPTERS), 'load').mockRejectedValue(error);
    const handle = vi.spyOn(TestBed.inject(ErrorHandler), 'handleError').mockImplementation(() => {});
    const fixture = TestBed.createComponent(WorkspaceOverlays);
    fixture.detectChanges();
    await fixture.whenStable();
    await vi.waitFor(() => expect(handle).toHaveBeenCalledTimes(2));
    expect(handle).toHaveBeenCalledWith(error);
  });

  it('discards lazy setup and payment results after destroying the shell', async () => {
    vi.spyOn(TestBed.inject(AppSetupStore), 'isOpen').mockReturnValue(true);
    vi.spyOn(TestBed.inject(PaymentAuthorizationService), 'waitingSurface').mockReturnValue({ id:'pay', url:'test' } as any);
    vi.spyOn(TestBed.inject(POPUP_ADAPTERS), 'load').mockResolvedValue({
      AppSetupPopupComponent: SetupPopup, PaymentAuthorizationPopupComponent: PaymentPopup
    } as any);
    const fixture = TestBed.createComponent(WorkspaceOverlays);
    const overlays = fixture.componentInstance as any;
    fixture.detectChanges();
    fixture.destroy();
    await Promise.resolve();
    expect(overlays.setupPopupComponent()).toBeNull();
    expect(overlays.paymentPopupComponent()).toBeNull();
  });
});
