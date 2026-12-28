import { GroupWorkspaceContextService } from '../../../shared/core/base/services/groups/group-workspace-context.service';
import { MOBILE_VIEWPORT_QUERY } from '@fssrepository/myscoutee-components/foundation';
import { GUIDE_CONTEXT } from '@fssrepository/myscoutee-components';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { secureRandomUuid } from '@fssrepository/myscoutee-base/app/shared/core/common/secure-random';
import { finishLandingDebug, markLandingDebug } from '@fssrepository/myscoutee-base/app/shared/core/common/landing-debug';
import { landingMode } from '../../landing-route';
import { baseGroupId, type GroupType } from '../../../shared/core/contracts/groups/group-type';
import { backendUnavailable, frontendUnavailable } from '@fssrepository/myscoutee-base/app/shared/core/common/backend-connectivity';
import { demoFailoverEnabled } from '@fssrepository/myscoutee-base/app/shared/core/common/demo-failover';
import { environment } from '../../../../environments/environment';
import { preloadAdapterMode } from '../../../shared/core/base/product-adapters';
import { POPUP_ADAPTERS, POPUP_ADAPTER } from '../../../shared/ui/context/popup-adapter-loaders';
import { ExplanationLauncherComponent } from '@fssrepository/myscoutee-base/app/shared/ui/components/explanation-popup/explanation-launcher.component';
import {
  DialogStore,
  IndicatorComponent,
  PopupComponent,
  type InfoCardData
} from '@fssrepository/myscoutee-components';
import { LANDING_EXPLANATION_GUIDE } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/landing-explanation-guide';
import { LandingGuideSurfaceDirective } from '@fssrepository/myscoutee-base/app/entry/components/entry-landing/landing-guide-surface.directive';
import { AffiliateReferralService } from '../../../shared/core/base/services/integrations/affiliate-referral.service';
import {
  ChangeDetectorRef,
  Component,
  HostListener,
  ComponentRef,
  DestroyRef,
  ErrorHandler,
  Injector,
  Type,
  untracked,
  DoCheck,
  NgZone,
  OnDestroy,
  OnInit,
  inject,
  effect,
  inputBinding,
  outputBinding,
  signal,
  viewChild,
  ViewContainerRef,
  ChangeDetectionStrategy
} from '@angular/core';
import {
  ActivatedRoute,
  Router
} from '@angular/router';
import {
  combineLatest, Subscription
} from 'rxjs';

import {
  ActivityUtils
} from '../../../shared/core/base/activity-utils';
import {
  CURRENT_PROFILE_FORM_VERSION,
  type AuthMode
} from '../../../shared/core/common/workspace-constants';
import { APP_STORAGE_KEYS } from '@fssrepository/myscoutee-base/app/shared/core/common/storage-scope';
import {
  isFirebaseLoginEnabled
} from '@fssrepository/myscoutee-base/app/shared/core/common/firebase-login-mode';
import {
  hasOperatorRole
} from '@fssrepository/myscoutee-base/app/shared/core/common/user-role';

import type { SupportedCountryDto } from '@fssrepository/myscoutee-base/app/shared/core/contracts/content/content.interface';
import type {
  EntryConsentAuditRecordDto,
  EntryConsentStateDto,
  AccountAuthProfileDto,
  FirebaseAuthRequestDto,
  LocationCoordinates,
  UserDto,
  UserSelectorListItemDto,
  UserLocationEligibilityResponseDto
} from '../../../shared/core/contracts/accounts/workspace-user.interface';
import {
  HelpCenterService
} from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/help-center.service';
import {
  FirebaseAppService
} from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/firebase-app.service';
import { WorkspaceLocationService } from '../../../shared/core/base/services/accounts/workspace-location.service';
import { AppSetupStore } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/app/app-setup.store';
import {
  I18nService
} from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import {
  LandingContentService
} from '../../../shared/core/base/services/content/landing-content.service';
import {
  PrivacyPolicyService, canonicalEntryConsentVersion, automaticPrivacyConsentEnabled
} from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/privacy-policy.service';
import {
  SessionService,
  type AppSession
} from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/session.service';
import {
  TermsPolicyService
} from '../../../shared/core/base/services/help/terms-policy.service';
import type { WorkspaceUsersService } from '../../../shared/core/base/services/accounts/workspace-users.service';

import {
  type DocumentViewerComponent,
  type DocumentViewerAction,
  type DocumentViewerActionEvent,
  type DocumentViewerActionVisibility,
  type DocumentViewerConfig
} from '@fssrepository/myscoutee-base/app/shared/ui/components/document-viewer/index';
import {
  HelpCenterRevisionDocumentViewerConfigConverter
} from '@fssrepository/myscoutee-base/app/shared/ui/converters/app/help-center-revision-document-viewer.converter';
import type {
  EntryFirebaseAuthPopupComponent
} from '@fssrepository/myscoutee-base/app/entry/components/entry-firebase-auth-popup/entry-firebase-auth-popup.component';
import {
  EntryLandingComponent
} from '../entry-landing/entry-landing.component';
import type {
  ProfileOnboardingPopupComponent
} from '../profile-onboarding-popup/profile-onboarding-popup.component';
import {
  DemoBootstrapSelectorStore, checkDemoLocation, navigateDemoMember,
  type DemoBootstrapSelectorMode
} from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/app/demo-bootstrap-selector.store';

interface EntryDemoUserSelectionEvent {
  userId: string;
  user?: UserSelectorListItemDto;
  mode: DemoBootstrapSelectorMode;
  complete: () => void;
  fail: (message?: string) => void;
}

interface EntryDemoNewProfileRequestEvent {
  complete: () => void;
  fail: () => void;
}

@Component({
  selector: 'app-entry-page',
  providers: [{ provide: GUIDE_CONTEXT, useExisting: ExplanationGuideService }, { provide: ExplanationGuideService, useFactory: () => inject(LANDING_EXPLANATION_GUIDE) }],
  standalone: true,
  imports: [
    ExplanationLauncherComponent,
    EntryLandingComponent,
    PopupComponent,
    IndicatorComponent
  ],
  templateUrl: './entry-page.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './entry-page.component.scss'
})
export class EntryPageComponent implements OnInit, OnDestroy, DoCheck {
  private readonly destroyRef = inject(DestroyRef);
  protected readonly documentViewerComponent = signal<Type<DocumentViewerComponent> | null>(null);
  private readonly privacyDocumentHost = viewChild('privacyDocumentHost', { read: ViewContainerRef });
  private readonly termsDocumentHost = viewChild('termsDocumentHost', { read: ViewContainerRef });
  private readonly popupAdapters = inject(POPUP_ADAPTERS);
  private readonly popupErrors = inject(ErrorHandler);
  private documentViewerLoad: Promise<void> | null = null;
  private readonly firebaseAuthPopupHost = viewChild.required('firebaseAuthPopupHost', { read: ViewContainerRef });
  private readonly onboardingPopupHost = viewChild.required('onboardingPopupHost', { read: ViewContainerRef });
  protected readonly firebaseAuthPopup = signal<ComponentRef<EntryFirebaseAuthPopupComponent> | null>(null);
  protected readonly onboardingPopup = signal<ComponentRef<ProfileOnboardingPopupComponent> | null>(null);
  private readonly firebaseAuthPopupInputs = signal({ open: false, mobile: false });
  private readonly onboardingPopupInputs = signal({ open: false, user: null as UserDto | null, mobile: false, title: '', message: '' });
  private firebaseAuthPopupLoad: Promise<void> | null = null;
  private onboardingPopupLoad: Promise<void> | null = null;
  private static readonly ENTRY_CONSENT_KEY = APP_STORAGE_KEYS.entryConsent;
  private static readonly ENTRY_CONSENT_AUDIT_KEY = APP_STORAGE_KEYS.entryConsentAudit;
  private static readonly ENTRY_CONSENT_AUDIT_MAX = 30;

  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly changeDetectorRef = inject(ChangeDetectorRef);
  private readonly ngZone = inject(NgZone);
  private readonly demoBootstrapSelectorStore = inject(DemoBootstrapSelectorStore);
  private readonly injector = inject(Injector);
  private readonly helpCenter = inject(HelpCenterService);
  private readonly firebaseAppService = inject(FirebaseAppService);
  private readonly appLocationService = inject(WorkspaceLocationService);
  private readonly appSetupStore = inject(AppSetupStore);
  private readonly privacyPolicy = inject(PrivacyPolicyService);
  protected readonly sessionService = inject(SessionService);
  private readonly termsPolicy = inject(TermsPolicyService);
  private readonly landingContent = inject(LandingContentService);
  private readonly landingGuide = inject(LANDING_EXPLANATION_GUIDE);
  private readonly dialogStore = inject(DialogStore);
  private readonly i18n = inject(I18nService);
  private usersService: WorkspaceUsersService | undefined;
  private loginEligibilityBusy = false;
  private firebaseEntryAccessApproved = false;
  private pendingFirebaseEntryCoordinates: LocationCoordinates | null = null;
  private entryContentLoadPromise: Promise<void> | null = null;

  private entryConsentPopupOpen = false;
  protected get showEntryConsentPopup(): boolean { return this.entryConsentPopupOpen; }
  protected set showEntryConsentPopup(open: boolean) {
    if (open !== this.entryConsentPopupOpen) {
      this.entryConsentPopupOpen = open;
      markLandingDebug(open ? 'privacy.open' : 'privacy.close');
    }
  }
  protected showEntryTermsPopup = false;
  protected entryConsentViewOnly = false;
  protected entryPrivacyLoading = true;
  protected entryPrivacySaving = false;
  protected entryPrivacySaveMessage = '';
  protected entryPrivacySaveError = '';
  protected landingArticlesLoading = true;
  protected articleSlug = '';
  protected landingSection = '';

  protected selectArticle(slug: string): void {
    const path = ['/', this.i18n.currentLanguage(), this.landingContent.mode()];
    if (slug) path.push('articles', slug);
    void this.router.navigate(path, { queryParamsHandling: 'preserve', replaceUrl: !!this.articleSlug });
  }

  protected selectSection(fragment: string): void {
    void this.router.navigate([], { relativeTo: this.route, fragment, replaceUrl: !fragment, queryParamsHandling: 'preserve' });
  }

  protected selectLandingMode(mode: GroupType): void {
    void this.router.navigate(['/', this.i18n.currentLanguage(), mode], { queryParamsHandling: 'merge', queryParams: { mode: null } });
  }
  protected landingContentError = '';
  protected landingIdeaCards: InfoCardData[] = [];
  protected landingIdeaCount = 0;
  protected landingSupportedCountries: SupportedCountryDto[] = [];
  protected entryAuthUnavailable = false;
  protected entryAuthUnavailableLabel = 'entry.auth.unavailable';
  private entryTransportUnavailable = false;
  protected get entryNetworkUnavailable(): boolean {
    return this.entryTransportUnavailable
      || (environment.activitiesDataSource === 'http' && backendUnavailable());
  }
  protected set entryNetworkUnavailable(value: boolean) { this.entryTransportUnavailable = value; }
  protected get entryFrontendUnavailable(): boolean {
    return (typeof navigator !== 'undefined' && navigator.onLine === false) || frontendUnavailable();
  }
  protected entryNetworkUnavailableLabel = 'entry.auth.unavailable';
  protected showFirebaseAuthPopup = false;
  private firebaseEntryTransitionBusy = false;

  protected isMobileView = typeof window !== 'undefined' ? window.matchMedia(MOBILE_VIEWPORT_QUERY).matches : false;
  protected onboardingOpen = false;
  protected onboardingUser: UserDto | null = null;
  protected onboardingTitle = 'profile.setup';
  protected onboardingMessage = '';
  private pendingRedirectAfterOnboarding = '';
  private pendingDemoSessionUserId = '';
  private autoOnboardingRequested = false;
  private entryConsentAccepted = false;
  private resumeExploreAfterConsent = false;
  private postSessionGateToken = 0;
  private queryParamSubscription: Subscription | null = null;
  private landingContentRequestToken = 0;
  private landingLoginAvailability: UserLocationEligibilityResponseDto | null = null;
  private locationEligibilityResolvedFromCoordinates = false;
  private grantedLocationEligibilityPromise: Promise<void> | null = null;
  private grantedLocationEligibilityRequestToken = 0;
  private browserLocationAutoRequestAttempted = false;
  private entryApprovedPrivacySectionIds = new Set<string>();
  private entryOptionalApprovalsLoadedForRevision = '';
  private geolocationPermissionStatus: PermissionStatus | null = null;
  private geolocationPermissionState: PermissionState | null = null;
  private readonly geolocationPermissionChangeHandler = (): void => {
    this.ngZone.run(() => {
      this.geolocationPermissionState = this.geolocationPermissionStatus?.state ?? null;
      if (this.geolocationPermissionState === 'granted' && !this.loginEligibilityBusy) {
        this.browserLocationAutoRequestAttempted = false;
      }
      this.syncEntryAuthGateState();
    });
  };

  constructor() {
    effect(onCleanup => {
      const host = this.privacyDocumentHost();
      const component = this.documentViewerComponent();
      if (!host) return;
      if (!component) { void this.ensureDocumentViewerLoaded(); return; }
      const ref = untracked(() => host.createComponent(component, { bindings: [
        inputBinding('config', () => this.entryPrivacyDocumentConfig()),
        outputBinding<DocumentViewerActionEvent>('action', event => this.onEntryPrivacyDocumentAction(event))
      ], directives: [{ type: LandingGuideSurfaceDirective, bindings: [
        inputBinding('appLandingGuideSurface', () => this.entryPrivacyLoading || this.entryConsentViewOnly ? null : 'landing.consent')
      ] }] }));
      onCleanup(() => ref.destroy());
    });
    effect(onCleanup => {
      const host = this.termsDocumentHost();
      const component = this.documentViewerComponent();
      if (!host || !component) return;
      const ref = untracked(() => host.createComponent(component, {
        bindings: [inputBinding('config', () => this.entryTermsDocumentConfig())]
      }));
      onCleanup(() => ref.destroy());
    });
    this.landingContent.mode.set(this.routeMode());
    effect(() => {
      const current = this.landingContent.mode();
      const resolved = this.workspace.resolveType(current);
      if (current !== resolved) this.changeLandingMode(resolved);
    });
    this.initializeEntryFlow();
    effect(() => {
      if (!this.appSetupStore.privacyRequested()) return;
      this.appSetupStore.privacyRequested.set(false);
      this.openEntryConsentPopup();
    });
  }

  private readonly workspace = inject(GroupWorkspaceContextService);
  private readonly affiliateReferral = inject(AffiliateReferralService);

  private async loadUsersService(): Promise<WorkspaceUsersService> {
    if (this.usersService) return this.usersService;
    const { WorkspaceUsersService } = await import('../../../shared/core/base/services/accounts/workspace-users.service');
    return this.usersService ??= this.injector.get(WorkspaceUsersService);
  }

  private routeMode(): GroupType {
    const { paramMap, queryParamMap } = this.route.snapshot;
    return this.workspace.resolveType(landingMode(this.router, paramMap.get('mode'), queryParamMap));
  }

  ngOnInit(): void {
    this.landingGuide.beginVisit();
    this.syncMobileView();
    let language = this.i18n.currentLanguage();
    let lastQuery: typeof this.route.snapshot.queryParamMap | undefined;
    this.queryParamSubscription = combineLatest([this.route.paramMap, this.route.queryParamMap, this.route.fragment]).subscribe(() => {
      this.articleSlug = this.route.snapshot.paramMap.get('slug') ?? '';
      this.landingSection = this.route.snapshot.fragment ?? '';
      this.changeDetectorRef.markForCheck();
      const queryParams = this.route.snapshot.queryParamMap;
      const nextLanguage = this.i18n.currentLanguage();
      this.changeLandingMode(this.routeMode(), language !== nextLanguage);
      language = nextLanguage;
      if (queryParams === lastQuery) return;
      lastQuery = queryParams;
      this.affiliateReferral.capture(queryParams.get('affiliate'));
      const redirect = queryParams.get('redirect');
      if (redirect?.startsWith('/') && !redirect.startsWith('//')) {
        this.affiliateReferral.capture(this.router.parseUrl(redirect).queryParams['affiliate'] ?? null);
      }
      this.autoOnboardingRequested = queryParams.get('onboarding') === '1';
      this.beginAutoOnboardingIfReady();
    });
  }

  ngOnDestroy(): void {
    finishLandingDebug();
    this.queryParamSubscription?.unsubscribe();
    this.landingContentRequestToken += 1;
    this.grantedLocationEligibilityRequestToken += 1;
    this.unbindGeolocationPermissionStatus();
  }

  @HostListener('window:resize')
  protected onWindowResize(): void {
    this.syncMobileView();
  }

  @HostListener('window:offline')
  protected onBrowserOffline(): void {
    // A response started before disconnection must not reopen the entry gate.
    this.landingContentRequestToken += 1;
    this.entryContentLoadPromise = null;
    this.grantedLocationEligibilityRequestToken += 1;
    this.grantedLocationEligibilityPromise = null;
    this.markEntryNetworkUnavailable();
  }

  @HostListener('window:online')
  protected onBrowserOnline(): void {
    this.entryNetworkUnavailable = false;
    this.syncLandingLoginAvailability(null, 'reset');
    void this.synchronizeDeploymentAuthMode();
    void this.loadEntryContent();
  }

  @HostListener('window:keydown.escape', ['$event'])
  protected onGlobalEscape(event: Event): void {
    const keyboardEvent = event as KeyboardEvent;
    if (keyboardEvent.defaultPrevented) {
      return;
    }
    if (this.showFirebaseAuthPopup) {
      keyboardEvent.stopPropagation();
      this.closeFirebaseAuthPopup();
    }
  }

  protected get hasEntryConsent(): boolean {
    return !this.entryPrivacyLoading && this.loadEntryConsentState() !== null;
  }

  protected get authMode(): AuthMode {
    return this.sessionService.authMode;
  }

  protected get firebaseAuthProfile(): AccountAuthProfileDto | null {
    return this.sessionService.accountProfile();
  }

  protected get firebaseAuthIsBusy(): boolean {
    return this.firebaseEntryTransitionBusy || this.sessionService.authBusy();
  }

  protected get firebaseAuthMessage(): string {
    return this.sessionService.authNotice();
  }

  protected async openEntryDemo(): Promise<void> {
    if (this.entryNetworkUnavailable && environment.activitiesDataSource === 'http') {
      return;
    }
    if (!await this.ensureEntryConsent()) {
      this.resumeExploreAfterConsent = true;
      return;
    }
    this.resumeExploreAfterConsent = false;
    this.openDemoUserSelectorPopup();
  }

  protected async openEntryFirebaseAuth(): Promise<void> {
    await this.openEntryAuthPopup();
  }

  private async openEntryAuthPopup(
    options: {
      forceAuthPopup?: boolean;
      bypassConsumerEligibility?: boolean;
    } = {}
  ): Promise<void> {
    if (this.entryNetworkUnavailable || this.entryAuthUnavailable) {
      return;
    }
    await this.synchronizeDeploymentAuthMode();
    const consumerLogin = this.authMode === 'firebase' && !options.bypassConsumerEligibility;
    const consentReady = await this.ensureEntryConsent(consumerLogin ? 'setup' : 'consent');
    if (!consentReady && (!consumerLogin || this.entryNetworkUnavailable
      || this.entryPrivacyLoading || !this.entryConsentVersion())) return;
    if (this.authMode !== 'firebase' && !options.forceAuthPopup) {
      this.openDemoUserSelectorPopup();
      return;
    }
    if (!options.bypassConsumerEligibility && this.loginEligibilityBusy) {
      return;
    }
    this.firebaseEntryAccessApproved = false;
    if (!options.bypassConsumerEligibility) {
      this.loginEligibilityBusy = true;
      try {
        if (!await this.ensureHttpLoginAccessAllowed(!consentReady) || (!consentReady && !this.hasEntryConsent)) {
          this.pendingFirebaseEntryCoordinates = null;
          return;
        }
        this.firebaseEntryAccessApproved = true;
      } finally {
        this.loginEligibilityBusy = false;
      }
    }
    if (this.firebaseAuthProfile && !options.forceAuthPopup) {
      void this.onFirebaseSessionContinueRequested();
      return;
    }
    this.showFirebaseAuthPopup = true;
    void this.ensureFirebaseAuthPopupLoaded();
    markLandingDebug('auth.open');
  }

  private ensureFirebaseAuthPopupLoaded(): Promise<void> {
    if (this.firebaseAuthPopup()) return Promise.resolve();
    return this.firebaseAuthPopupLoad ??= this.popupAdapters.load(POPUP_ADAPTER.ENTRY_AUTH)
      .then(module => {
        if (this.destroyRef.destroyed) return;
        this.firebaseAuthPopupInputs.set({ open: this.showFirebaseAuthPopup, mobile: this.isMobileView });
        this.firebaseAuthPopup.set(this.firebaseAuthPopupHost().createComponent(module.EntryFirebaseAuthPopupComponent, {
          bindings: [
            inputBinding('open', () => this.firebaseAuthPopupInputs().open),
            inputBinding('isMobileView', () => this.firebaseAuthPopupInputs().mobile),
            inputBinding('busy', () => this.firebaseAuthIsBusy),
            inputBinding('statusMessage', () => this.firebaseAuthMessage),
            outputBinding('closeRequested', () => this.closeFirebaseAuthPopup()),
            outputBinding<FirebaseAuthRequestDto>('authRequested', request => this.onRequestFirebaseAuth(request))
          ]
        }));
      }).finally(() => { this.firebaseAuthPopupLoad = null; });
  }

  private ensureDocumentViewerLoaded(): Promise<void> {
    if (this.documentViewerComponent()) return Promise.resolve();
    return this.documentViewerLoad ??= this.popupAdapters.load(POPUP_ADAPTER.DOCUMENT_VIEWER)
      .then(module => {
        if (!this.destroyRef.destroyed) this.documentViewerComponent.set(module.DocumentViewerComponent);
      }).catch(error => this.popupErrors.handleError(error))
      .finally(() => { this.documentViewerLoad = null; });
  }

  private ensureOnboardingPopupLoaded(): Promise<void> {
    if (this.onboardingPopup()) return Promise.resolve();
    return this.onboardingPopupLoad ??= import('../profile-onboarding-popup/profile-onboarding-popup.component')
      .then(module => {
        if (this.destroyRef.destroyed) return;
        this.onboardingPopup.set(this.onboardingPopupHost().createComponent(module.ProfileOnboardingPopupComponent, {
          bindings: [
            inputBinding('open', () => this.onboardingPopupInputs().open),
            inputBinding('user', () => this.onboardingPopupInputs().user),
            inputBinding('mobile', () => this.onboardingPopupInputs().mobile),
            inputBinding('title', () => this.onboardingPopupInputs().title),
            inputBinding('message', () => this.onboardingPopupInputs().message),
            outputBinding<UserDto>('completed', user => this.onOnboardingCompleted(user)),
            outputBinding('dismissed', () => this.onOnboardingDismissed())
          ]
        }));
      }).finally(() => { this.onboardingPopupLoad = null; });
  }

  ngDoCheck(): void {
    // Keep the original live input bindings as the parent page is checked.
    if (this.firebaseAuthPopup()) {
      const current = this.firebaseAuthPopupInputs();
      if (current.open !== this.showFirebaseAuthPopup || current.mobile !== this.isMobileView) {
        this.firebaseAuthPopupInputs.set({ open: this.showFirebaseAuthPopup, mobile: this.isMobileView });
      }
    }
    if (this.onboardingPopup()) {
      const current = this.onboardingPopupInputs();
      if (current.open !== this.onboardingOpen || current.user !== this.onboardingUser
        || current.mobile !== this.isMobileView || current.title !== this.onboardingTitle
        || current.message !== this.onboardingMessage) {
        this.onboardingPopupInputs.set({ open: this.onboardingOpen, user: this.onboardingUser,
          mobile: this.isMobileView, title: this.onboardingTitle, message: this.onboardingMessage });
      }
    }
  }

  protected async openEntryOperator(): Promise<void> {
    if (this.entryNetworkUnavailable) {
      return;
    }
    const usersService = await this.loadUsersService();
    if (!usersService.localModeEnabled || this.authMode === 'firebase') {
      await this.openEntryAuthPopup({
        forceAuthPopup: this.authMode !== 'firebase',
        bypassConsumerEligibility: true
      });
      return;
    }
    if (!await this.ensureEntryConsent()) {
      return;
    }
    this.openDemoUserSelectorPopup('operator', ['operator']);
  }

  protected closeFirebaseAuthPopup(): void {
    if (this.firebaseAuthIsBusy) {
      return;
    }
    void this.sessionService.cancelFirebaseAccountLink();
    this.showFirebaseAuthPopup = false;
    markLandingDebug('auth.close');
    this.firebaseEntryAccessApproved = false;
    this.pendingFirebaseEntryCoordinates = null;
  }

  protected onRequestFirebaseAuth(request: FirebaseAuthRequestDto): void {
    if (this.firebaseAuthIsBusy) {
      return;
    }
    void this.onFirebaseAuthRequested(request);
  }

  protected openEntryConsentPopup(viewOnly = false): void {
    if (this.entryNetworkUnavailable) {
      return;
    }
    if (this.privacyPolicy.state() === null) {
      this.entryPrivacyLoading = true;
      void this.loadEntryContent();
    }
    this.syncEntryPrivacyApprovalsForRevision();
    this.entryConsentViewOnly = viewOnly;
    this.showEntryConsentPopup = true;
  }

  protected closeEntryConsentPopup(): void {
    if (this.entryPrivacyLoading) {
      return;
    }
    this.resumeExploreAfterConsent = false;
    this.showEntryConsentPopup = false;
    this.entryConsentViewOnly = false;
    this.entryPrivacySaveMessage = '';
    this.entryPrivacySaveError = '';
  }

  protected openEntryTermsPopup(): void {
    markLandingDebug('terms.open');
    void this.ensureDocumentViewerLoaded();
    this.showEntryTermsPopup = true;
    void this.termsPolicy.prepareOpen();
  }

  protected closeEntryTermsPopup(): void {
    markLandingDebug('terms.close');
    this.showEntryTermsPopup = false;
  }

  protected entryPrivacyDocumentConfig(): DocumentViewerConfig {
    const revision = this.privacyPolicy.activeRevision();
    return HelpCenterRevisionDocumentViewerConfigConverter.convert({
      revision,
      open: this.showEntryConsentPopup,
      shell: 'popup',
      onClose: () => this.closeEntryConsentPopup(),
      ariaLabel: this.uiText('privacy.consent.aria'),
      closeAriaLabel: this.uiText('privacy.popup.close'),
      closeOnBackdrop: this.entryConsentViewOnly,
      titleFallback: this.uiText('privacy.document.title'),
      descriptionFallback: this.uiText('privacy.document.title'),
      versionLabel: this.privacyPolicy.activeVersionLabel(),
      loading: this.entryPrivacyLoading,
      loadingLabel: this.uiText('privacy.document.loading'),
      emptyState: {
        icon: 'policy',
        title: this.uiText('privacy.document.unavailable.title'),
        description: this.uiText('privacy.document.unavailable.description')
      },
      sectionMode: 'privacy',
      selectedSectionIds: this.entryApprovedPrivacySectionIds,
      actions: this.entryPrivacyDocumentActions(),
      statusMessage: this.entryPrivacySaveError || this.entryPrivacySaveMessage,
      statusTone: this.entryPrivacySaveError ? 'error' : 'default'
    });
  }

  protected entryTermsDocumentConfig(): DocumentViewerConfig {
    const revision = this.helpCenter.activeTermsRevision();
    return HelpCenterRevisionDocumentViewerConfigConverter.convert({
      revision,
      open: this.showEntryTermsPopup,
      shell: 'popup',
      onClose: () => this.closeEntryTermsPopup(),
      ariaLabel: this.uiText('terms.document.aria'),
      closeAriaLabel: this.uiText('terms.popup.close'),
      titleFallback: this.uiText('terms.document.title'),
      descriptionFallback: this.uiText('document.terms.description'),
      versionLabel: this.helpCenter.activeTermsVersionLabel(),
      loading: this.termsPolicy.loading() || (this.landingArticlesLoading && !revision),
      loadingLabel: this.uiText('terms.document.loading'),
      emptyState: {
        icon: 'rule',
        title: this.uiText('terms.document.unavailable.title'),
        description: this.uiText('terms.document.unavailable.description')
      }
    });
  }

  protected onEntryPrivacyDocumentAction(event: DocumentViewerActionEvent): void {
    if (event.id === 'entry-privacy-save') {
      void this.saveEntryPrivacyChoices(event.selectedSectionIds);
      return;
    }
    if (event.id === 'entry-privacy-accept') {
      void this.acceptEntryConsent(event.selectedSectionIds);
      return;
    }
    if (event.id === 'entry-privacy-reject') {
      this.rejectEntryConsent();
    }
  }

  protected async acceptEntryConsent(selectedSectionIds: readonly string[] = Array.from(this.entryApprovedPrivacySectionIds)): Promise<void> {
    markLandingDebug('privacy.accepted');
    const version = this.entryConsentVersion();
    if (this.entryPrivacyLoading || !version || this.entryPrivacySaving) {
      return;
    }
    this.entryPrivacySaving = true;
    this.entryPrivacySaveMessage = '';
    this.entryPrivacySaveError = '';
    try {
      this.saveEntryPrivacyApprovalState(selectedSectionIds);
    } catch {
      this.entryPrivacySaveError = this.uiText('privacy.preferences.save.error');
      this.entryPrivacySaving = false;
      return;
    }
    const nowIso = new Date().toISOString();
    const consent: EntryConsentStateDto = {
      version,
      accepted: true,
      acceptedAtIso: nowIso
    };
    localStorage.setItem(EntryPageComponent.ENTRY_CONSENT_KEY, JSON.stringify(consent));
    this.appendEntryConsentAudit('accepted', nowIso);
    this.showEntryConsentPopup = false;
    this.entryConsentViewOnly = false;
    this.entryPrivacySaving = false;
    this.onEntryConsentStateChanged(true);
    const resumeExplore = this.resumeExploreAfterConsent;
    this.resumeExploreAfterConsent = false;
    if (resumeExplore) {
      await this.openEntryDemo();
    }
  }

  protected rejectEntryConsent(): void {
    markLandingDebug('privacy.rejected');
    this.resumeExploreAfterConsent = false;
    const nowIso = new Date().toISOString();
    localStorage.removeItem(EntryPageComponent.ENTRY_CONSENT_KEY);
    this.appendEntryConsentAudit('rejected', nowIso);
    this.showEntryConsentPopup = false;
    this.entryConsentViewOnly = false;
    this.entryPrivacySaveMessage = '';
    this.entryPrivacySaveError = '';
    this.onEntryConsentStateChanged(false);
  }

  private initializeEntryFlow(): void {
    this.entryNetworkUnavailable = typeof navigator !== 'undefined' && navigator.onLine === false;
    this.entryConsentViewOnly = false;
    this.entryPrivacyLoading = this.privacyPolicy.state() === null;
    this.landingArticlesLoading = true;
    this.syncLandingLoginAvailability(null, 'reset');
    this.showFirebaseAuthPopup = false;
    void this.synchronizeDeploymentAuthMode();
    void this.loadEntryContent();
  }

  private async synchronizeDeploymentAuthMode(): Promise<void> {
    if (!isFirebaseLoginEnabled()) {
      this.sessionService.setFirebaseRuntimeAvailable(false);
      this.syncEntryAuthGateState();
      return;
    }
    await this.firebaseAppService.ensureFirebaseRuntime();
    this.syncEntryAuthGateState();
  }

  private async ensureEntryConsent(prompt: 'setup' | 'consent' = 'consent'): Promise<boolean> {
    if (this.entryNetworkUnavailable && environment.activitiesDataSource === 'http') {
      return false;
    }
    if (!automaticPrivacyConsentEnabled()) return true;
    if (this.entryPrivacyLoading || this.privacyPolicy.state() === null) {
      await this.loadEntryContent();
    }
    if ((this.entryNetworkUnavailable && environment.activitiesDataSource === 'http') || this.entryPrivacyLoading) {
      return false;
    }
    if (this.hasEntryConsent) {
      return true;
    }
    if (prompt === 'setup') {
      this.appSetupStore.privacyMissing.set(true);
      return false;
    }
    this.entryConsentViewOnly = false;
    this.showEntryConsentPopup = true;
    return false;
  }

  private async ensureHttpLoginAccessAllowed(needsConsent = false): Promise<boolean> {
    this.appSetupStore.guideRequested.set(false);
    this.landingGuide.closePopup();
    this.pendingFirebaseEntryCoordinates = null;
    const identity = this.sessionService.identity();
    const requestToken = ++this.grantedLocationEligibilityRequestToken;
    const current = () => requestToken === this.grantedLocationEligibilityRequestToken
      && identity === this.sessionService.identity();
    const check = async (coordinates: LocationCoordinates, fromPopup = false): Promise<boolean> => {
      const usersService = await this.loadUsersService();
      const result = await usersService.checkLocationEligibility(coordinates);
      if (!current() || (fromPopup && (!this.appSetupStore.loginRequested()
        || !this.appSetupStore.isOpen()))) return false;
      this.syncLandingLoginAvailability(result, 'coordinates');
      if (!result.eligible) throw new Error(this.loginUnavailableMessage(result));
      this.pendingFirebaseEntryCoordinates = coordinates;
      return true;
    };
    const coordinates = needsConsent ? null : await this.appLocationService.loadSavedCoordinates();
    if (!current()) return false;
    let error = '';
    if (coordinates && !this.appSetupStore.locationSetupMissing()) {
      try {
        return await check(coordinates);
      } catch (failure) {
        if (!current()) return false;
        error = failure instanceof Error ? failure.message : this.uiText('entry.permissions.location.unavailable');
      }
    }
    const pending = this.appSetupStore.requestForLogin(point => check(point, true));
    if (error) this.appSetupStore.error.set(error);
    return pending;
  }

  private openDemoUserSelectorPopup(
    mode: DemoBootstrapSelectorMode = 'member',
    selectableModes: readonly DemoBootstrapSelectorMode[] = [
      'member',
      'admin',
      'operator'
    ]
  ): void {
    const group = this.landingContent.mode();
    this.demoBootstrapSelectorStore.openDemoBootstrapSelector({
      mode,
      selectableModes,
      acceptsUser: (user: UserSelectorListItemDto, role) =>
        !group || role === 'operator' || Boolean(user.baseGroupTypes?.includes(group)),
      onSelect: (userId, mode, user) => new Promise<boolean | string>(resolve => {
        this.ngZone.run(() => {
          void this.onDemoUserSelected({
            userId,
            user,
            mode,
            complete: () => resolve(true),
            fail: message => resolve(message === '' ? '' : message?.trim() || false)
          });
        });
      }),
      onNewProfile: () => new Promise<boolean>(resolve => {
        this.ngZone.run(() => {
          void this.onDemoNewProfileRequested({
            complete: () => resolve(true),
            fail: () => resolve(false)
          });
        });
      })
    });
  }

  protected async onDemoUserSelected(selection: EntryDemoUserSelectionEvent): Promise<void> {
    const normalizedUserId = selection.userId.trim();
    if (!normalizedUserId) {
      selection.fail();
      return;
    }
    if (selection.mode === 'admin') {
      await this.onDemoAdminSelected(selection, normalizedUserId);
      return;
    }
    if (selection.mode === 'operator') {
      await this.onDemoOperatorSelected(selection, normalizedUserId);
      return;
    }
    const usersService = await this.loadUsersService();
    const selectedUser = usersService.localModeEnabled
      ? usersService.peekCachedUserById(normalizedUserId)
      : null;
    const coordinates = selectedUser?.locationCoordinates ?? selection.user?.locationCoordinates;
    try {
      const eligibility = checkDemoLocation(usersService, coordinates);
      if (eligibility) {
        const result = await eligibility;
        if (!result.eligible) {
          selection.fail(this.loginUnavailableMessage(result));
          return;
        }
      }
    } catch {
      selection.fail(this.uiText('entry.permissions.location.unavailable'));
      return;
    }
    if (selectedUser && this.requiresProfileOnboarding(selectedUser)) {
      this.pendingDemoSessionUserId = normalizedUserId;
      await this.openOnboardingGate(selectedUser, this.memberRedirectUrl());
      selection.complete();
      return;
    }
    await this.enterDemoWorkspace(selection, normalizedUserId, usersService, () => {
      // The destination's existing avatar hydration owns profile loading.
      if (usersService.localModeEnabled || (this.landingContent.mode() !== 'dating'
        && selection.user?.baseGroupTypes?.includes(this.landingContent.mode()))) {
        usersService.stageInitialWorkspace(baseGroupId(this.landingContent.mode()));
      }
      return navigateDemoMember(this.router, this.memberRedirectUrl(), usersService.localModeEnabled);
    });
  }

  private async enterDemoWorkspace(
    selection: EntryDemoUserSelectionEvent,
    userId: string,
    users: WorkspaceUsersService,
    open: (session: AppSession) => Promise<boolean>,
    clearWorkspace?: () => void
  ): Promise<void> {
    const previous = this.sessionService.currentSession();
    let session: AppSession | null = null;
    try {
      session = users.localModeEnabled
        ? this.sessionService.startDemoSession(userId)
        : await this.sessionService.startTrackedDemoSession(userId);
      if (!session) {
        selection.fail(this.sessionService.authNotice());
        return;
      }
      if (await open(session)) {
        selection.complete();
        return;
      }
    } catch {
      // Failed profile reads and cancelled routes leave the selector open for retry.
    }
    if (session?.kind === 'demo' && session === this.sessionService.currentSession()
        && (!previous || previous.sessionId !== session.sessionId)) {
      try { clearWorkspace?.(); } catch { /* Browser storage can be unavailable. */ }
      await this.sessionService.logout().catch(() => undefined);
    }
    selection.fail();
  }

  protected async onDemoNewProfileRequested(request: EntryDemoNewProfileRequestEvent): Promise<void> {
    const user = this.buildDemoRegistrationUser();
    this.pendingDemoSessionUserId = user.id;
    await this.openOnboardingGate(
      user,
      this.memberRedirectUrl(),
      {
        title: 'profile.setup',
        message: 'profile.setup.demo.message'
      }
    );
    request.complete();
  }

  private async onDemoAdminSelected(
    selection: EntryDemoUserSelectionEvent,
    adminUserId: string
  ): Promise<void> {
    try {
      const { AdminWorkspaceStore } = await import('../../../shared/ui/context/stores/admin/admin-workspace.store');
      const workspace = this.injector.get(AdminWorkspaceStore);
      const usersService = await this.loadUsersService();
      await this.enterDemoWorkspace(selection, adminUserId, usersService, async session => {
        workspace.prepareSelectedAdminSession(adminUserId);
        const profile = await usersService.loadProfileExtById(adminUserId, undefined, baseGroupId(this.landingContent.mode()));
        if (!profile || session !== this.sessionService.currentSession()) return false;
        // A guard redirect can complete successfully while returning the user to entry.
        return await this.router.navigateByUrl('/admin') && this.router.url.split(/[?#]/, 1)[0] !== '/entry';
      }, () => workspace.clearAdminSessionState());
    } catch {
      selection.fail();
    }
  }

  private async onDemoOperatorSelected(
    selection: EntryDemoUserSelectionEvent,
    operatorUserId: string
  ): Promise<void> {
    const usersService = await this.loadUsersService();
    await this.enterDemoWorkspace(selection, operatorUserId, usersService, () => this.router.navigateByUrl('/operator'));
  }

  protected async onFirebaseAuthRequested(request: FirebaseAuthRequestDto): Promise<void> {
    this.firebaseEntryTransitionBusy = true;
    this.logNativeAuthStage('entry-auth-started');
    try {
      const entryCoordinates = this.pendingFirebaseEntryCoordinates;
      const entryAccessApproved = this.firebaseEntryAccessApproved;
      const session = await this.sessionService.startAuthSession(request);
      this.logNativeAuthStage(session ? 'entry-session-returned' : 'entry-session-empty');
      if (!session) {
        return;
      }
      if (session.kind === 'authenticated' && entryCoordinates) {
        await this.appLocationService.stageLoginCoordinates(session.profile.id, entryCoordinates);
      }
      this.pendingFirebaseEntryCoordinates = null;
      this.firebaseEntryAccessApproved = false;
      this.logNativeAuthStage('entry-post-gate-started');
      await this.runPostSessionGate(session, this.redirectUrl(), undefined, entryAccessApproved);
      this.logNativeAuthStage('entry-post-gate-finished');
    } finally {
      this.firebaseEntryTransitionBusy = false;
      this.logNativeAuthStage('entry-auth-finished');
    }
  }

  private logNativeAuthStage(stage: string): void {
    if (typeof window === 'undefined') return;
    try {
      window.MyScouteeNativeAuth?.logAuthStage(stage);
    } catch {
      // Diagnostics must not affect authentication.
    }
  }

  protected async onFirebaseSessionContinueRequested(): Promise<void> {
    this.firebaseEntryTransitionBusy = true;
    try {
      await preloadAdapterMode(environment.activitiesDataSource);
      const entryCoordinates = this.pendingFirebaseEntryCoordinates;
      const entryAccessApproved = this.firebaseEntryAccessApproved;
      const session = await this.sessionService.restoreAuthSession();
      if (!session) {
        return;
      }
      if (session.kind === 'authenticated' && entryCoordinates) {
        await this.appLocationService.stageLoginCoordinates(session.profile.id, entryCoordinates);
      }
      this.pendingFirebaseEntryCoordinates = null;
      this.firebaseEntryAccessApproved = false;
      await this.runPostSessionGate(session, this.redirectUrl(), undefined, entryAccessApproved);
    } finally {
      this.firebaseEntryTransitionBusy = false;
    }
  }

  protected onEntryConsentStateChanged(accepted: boolean): void {
    this.entryConsentAccepted = accepted;
    this.appSetupStore.privacyMissing.set(this.entryConsentVersion().length > 0 && !accepted);
    this.beginAutoOnboardingIfReady();
  }

  protected async onOnboardingCompleted(_user: UserDto): Promise<void> {
    const usersService = await this.loadUsersService();
    const redirect = this.pendingRedirectAfterOnboarding || this.redirectUrl();
    const demoSessionUserId = this.pendingDemoSessionUserId;
    this.pendingRedirectAfterOnboarding = '';
    this.pendingDemoSessionUserId = '';
    if (demoSessionUserId) {
      const session = usersService.localModeEnabled
        ? this.sessionService.startDemoSession(demoSessionUserId)
        : await this.sessionService.startTrackedDemoSession(demoSessionUserId);
      if (!session) {
        this.onboardingOpen = false;
        this.onboardingUser = null;
        return;
      }
    }
    try {
      if (demoSessionUserId && !usersService.localModeEnabled) {
        // Read under the registered session before displaying protected media,
        // just as the ordinary demo selector does after sign-in.
        const user = await usersService.loadUserById(demoSessionUserId, 8000);
        if (!user) {
          await this.sessionService.logout();
          this.onboardingOpen = false;
          this.onboardingUser = null;
          return;
        }
      }
      const navigated = await this.router.navigateByUrl(redirect);
      if (navigated && demoSessionUserId) {
        this.demoBootstrapSelectorStore.closeDemoBootstrapSelector();
      }
      if (!navigated) {
        this.onboardingOpen = false;
        this.onboardingUser = null;
      }
    } catch {
      this.onboardingOpen = false;
      this.onboardingUser = null;
    }
  }

  protected async onOnboardingDismissed(): Promise<void> {
    this.onboardingOpen = false;
    this.onboardingUser = null;
    this.pendingRedirectAfterOnboarding = '';
    this.pendingDemoSessionUserId = '';
    await this.sessionService.logout();
    await this.router.navigateByUrl('/entry');
  }

  private redirectUrl(): string {
    const redirect = this.route.snapshot.queryParamMap.get('redirect');
    if (redirect && redirect.startsWith('/')) {
      return redirect;
    }
    return '/game';
  }

  private memberRedirectUrl(): string {
    const redirect = this.redirectUrl();
    return this.isAdminShellRedirect(redirect) ? '/game' : redirect;
  }

  private syncMobileView(): void {
    this.isMobileView = typeof window !== 'undefined' ? window.matchMedia(MOBILE_VIEWPORT_QUERY).matches : false;
  }

  private beginAutoOnboardingIfReady(): void {
    if (!this.autoOnboardingRequested || (automaticPrivacyConsentEnabled() && !this.entryConsentAccepted)) {
      return;
    }
    this.autoOnboardingRequested = false;
    void this.beginExistingSessionGate();
  }

  private async beginExistingSessionGate(): Promise<void> {
    const session = await this.sessionService.ensureSession() ?? await this.sessionService.restoreAuthSession();
    if (!session) {
      return;
    }
    await this.runPostSessionGate(session, this.redirectUrl());
  }

  private async runPostSessionGate(
    session: AppSession,
    redirectUrl: string,
    loadedUser?: UserDto,
    entryAccessApproved = false
  ): Promise<void> {
    const gateToken = ++this.postSessionGateToken;
    const sessionIdentity = this.sessionService.identity();
    await preloadAdapterMode(environment.activitiesDataSource);
    if (gateToken !== this.postSessionGateToken || sessionIdentity !== this.sessionService.identity()) return;
    const adminShellRedirect = this.isAdminShellRedirect(redirectUrl);
    let user: UserDto | null = loadedUser ?? null;
    if (!loadedUser) {
      try {
        const usersService = await this.loadUsersService();
        user = await usersService.loadUserById(session.kind === 'demo' ? session.userId : undefined, 8000);
      } catch {
        user = null;
      }
    }
    if (gateToken !== this.postSessionGateToken || sessionIdentity !== this.sessionService.identity()) {
      return;
    }
    if (!user && session.kind === 'authenticated') {
      await this.openOnboardingGate(
        this.buildFirebaseRegistrationUser(session.profile),
        redirectUrl,
        {
          title: 'account.registration.required',
          message: 'profile.setup.registration.message'
        }
      );
      return;
    }
    if (!user) {
      this.closeOnboardingGate();
      await this.router.navigateByUrl(redirectUrl);
      return;
    }
    if (this.isAdminUser(user)) {
      this.closeOnboardingGate();
      await this.router.navigateByUrl('/admin');
      return;
    }
    if (this.isOperatorUser(user)) {
      this.closeOnboardingGate();
      await this.router.navigateByUrl('/operator');
      return;
    }
    if (adminShellRedirect) {
      this.closeOnboardingGate();
      await this.router.navigateByUrl('/game');
      return;
    }
    if (!this.requiresProfileOnboarding(user)) {
      this.closeOnboardingGate();
      await this.router.navigateByUrl(redirectUrl);
      return;
    }
    await this.openOnboardingGate(
      user,
      redirectUrl,
      user.profileStatus === 'onboarding'
        ? {
            title: 'account.registration.required',
            message: 'profile.setup.registration.message'
          }
        : undefined
    );
  }

  private requiresProfileOnboarding(user: UserDto | null | undefined): boolean {
    if (
      !user
      || this.isAdminUser(user)
      || this.isOperatorUser(user)
      || user.profileStatus === 'blocked'
      || user.profileStatus === 'deleted'
    ) {
      return false;
    }
    return user.profileStatus === 'onboarding'
      || ActivityUtils.positiveInteger(user.profileFormVersion) < CURRENT_PROFILE_FORM_VERSION;
  }

  private isAdminUser(user: UserDto | null | undefined): boolean {
    return user?.admin === true || `${user?.hostTier ?? ''}`.trim().toLowerCase() === 'admin';
  }

  private isOperatorUser(user: UserDto | null | undefined): boolean {
    return hasOperatorRole(user);
  }

  private isAdminShellRedirect(redirectUrl: string): boolean {
    const normalizedRedirect = `${redirectUrl ?? ''}`.trim();
    return normalizedRedirect === '/admin' || normalizedRedirect === '/admin/workspace';
  }

  private closeOnboardingGate(): void {
    this.ngZone.run(() => {
      this.onboardingOpen = false;
      this.onboardingUser = null;
      this.onboardingTitle = 'profile.setup';
      this.onboardingMessage = '';
      this.pendingRedirectAfterOnboarding = '';
      this.pendingDemoSessionUserId = '';
      this.changeDetectorRef.detectChanges();
    });
  }

  private async openOnboardingGate(
    user: UserDto,
    redirectUrl: string,
    copy?: { title: string; message?: string }
  ): Promise<void> {
    copy ??= { title: 'profile.setup' };
    // Keep the auth popup open (and its busy state bound) until the onboarding
    // component is ready, then switch surfaces in one change-detection turn.
    await this.ensureOnboardingPopupLoaded();
    this.ngZone.run(() => {
      this.pendingRedirectAfterOnboarding = redirectUrl;
      this.onboardingUser = user;
      this.onboardingTitle = copy.title;
      this.onboardingMessage = copy.message ?? '';
      this.showFirebaseAuthPopup = false;
      this.onboardingOpen = true;
      this.changeDetectorRef.detectChanges();
    });
  }

  private buildFirebaseRegistrationUser(profile: Extract<AppSession, { kind: 'authenticated' }>['profile']): UserDto {
    const name = profile.name.trim() || profile.email.trim() || 'Firebase User';
    const imageUrl = profile.imageUrl?.trim();
    return {
      id: profile.id.trim(),
      name,
      age: 0,
      birthday: '',
      city: '',
      height: '',
      physique: '',
      languages: [],
      horoscope: '',
      initials: profile.initials.trim() || this.initialsFromText(name),
      gender: 'man',
      statusText: '',
      hostTier: '',
      traitLabel: '',
      completion: 0,
      headline: '',
      about: '',
      images: imageUrl ? [imageUrl] : [],
      profileStatus: 'onboarding',
      activities: this.emptyActivities()
    };
  }

  private buildDemoRegistrationUser(): UserDto {
    const userId = `demo-profile-${this.randomToken()}`;
    return {
      id: userId,
      name: '',
      age: 0,
      birthday: '',
      city: '',
      height: '',
      physique: '',
      languages: [],
      horoscope: '',
      initials: '',
      gender: 'man',
      statusText: '',
      hostTier: '',
      traitLabel: '',
      completion: 0,
      profileFormVersion: 0,
      headline: '',
      about: '',
      images: [],
      profileDetails: [],
      profileStatus: 'onboarding',
      activities: this.emptyActivities()
    };
  }

  private randomToken(): string {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return `${Date.now().toString(36)}-${secureRandomUuid()}`;
  }

  private emptyActivities(): UserDto['activities'] {
    return {
      game: 0,
      chats: 0,
      invitations: 0,
      events: 0,
      hosting: 0,
      cars: 0,
      accommodation: 0,
      supplies: 0,
      tickets: 0,
      contacts: 0,
      feedback: 0,
      event: {
        all: 0,
        active: 0,
        pending: 0,
        invitations: 0,
        hosting: 0,
        drafts: 0,
        trash: 0
      },
      asset: {
        cars: 0,
        accommodation: 0,
        supplies: 0,
        tickets: 0
      },
      feedbackCounts: {
        ownEvents: 0,
        pending: 0,
        feedbacked: 0,
        removed: 0
      },
      adminJobs: 0,
      adminMetrics: 0
    };
  }

  private initialsFromText(value: string): string {
    const initials = value
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map(part => part.charAt(0).toUpperCase())
      .join('');
    return initials || 'U';
  }

  private requestCurrentLocation(): Promise<LocationCoordinates | null> {
    return this.appLocationService.requestCurrentCoordinates();
  }


  private uiText(value: string): string {
    return this.i18n.translate(value);
  }

  private loadEntryConsentState(): EntryConsentStateDto | null {
    const expectedVersion = this.entryConsentVersion();
    if (!expectedVersion) {
      return null;
    }
    const raw = localStorage.getItem(EntryPageComponent.ENTRY_CONSENT_KEY);
    if (!raw) {
      return null;
    }
    try {
      const parsed = JSON.parse(raw) as Partial<EntryConsentStateDto>;
      if (
        canonicalEntryConsentVersion(parsed.version ?? '') !== expectedVersion ||
        parsed.accepted !== true ||
        typeof parsed.acceptedAtIso !== 'string' ||
        parsed.acceptedAtIso.length === 0
      ) {
        return null;
      }
      return {
        version: expectedVersion,
        accepted: true,
        acceptedAtIso: parsed.acceptedAtIso
      };
    } catch {
      return null;
    }
  }

  private appendEntryConsentAudit(action: EntryConsentAuditRecordDto['action'], tsIso: string): void {
    const record: EntryConsentAuditRecordDto = {
      tsIso,
      action,
      version: this.entryConsentVersion(),
      source: 'entry',
      userAgent: navigator.userAgent
    };
    const existing = this.loadEntryConsentAudit();
    existing.unshift(record);
    const trimmed = existing.slice(0, EntryPageComponent.ENTRY_CONSENT_AUDIT_MAX);
    localStorage.setItem(EntryPageComponent.ENTRY_CONSENT_AUDIT_KEY, JSON.stringify(trimmed));
  }

  private loadEntryConsentAudit(): EntryConsentAuditRecordDto[] {
    const raw = localStorage.getItem(EntryPageComponent.ENTRY_CONSENT_AUDIT_KEY);
    if (!raw) {
      return [];
    }
    try {
      const parsed = JSON.parse(raw) as EntryConsentAuditRecordDto[];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  protected changeLandingMode(mode: GroupType, languageChanged = false): void {
    if (!languageChanged && mode === this.landingContent.mode()) return;
    this.landingContent.mode.set(mode);
    this.landingContentRequestToken++;
    this.entryContentLoadPromise = null;
    this.landingIdeaCards = [];
    this.landingIdeaCount = 0;
    void this.loadEntryContent();
  }

  private async loadEntryContent(): Promise<void> {
    if (this.entryContentLoadPromise) {
      return this.entryContentLoadPromise;
    }
    const requestToken = ++this.landingContentRequestToken;
    const groupId = baseGroupId(this.landingContent.mode());
    this.landingContentError = '';
    this.startEntryPrivacyLoadingWindow();
    this.startLandingArticlesLoadingWindow();
    this.entryContentLoadPromise = (async () => {
      try {
        const displayState = await this.landingContent.loadDisplayState(groupId);
        this.ngZone.run(() => {
          if (requestToken !== this.landingContentRequestToken) {
            return;
          }
          this.entryNetworkUnavailable = typeof navigator !== 'undefined' && navigator.onLine === false;
          this.landingIdeaCards = displayState.ideaCards;
          this.landingIdeaCount = displayState.state.ideasTotal;
          this.landingSupportedCountries = displayState.state.supportedCountries ?? [];
          if (!this.locationEligibilityResolvedFromCoordinates
            && (displayState.state.loginAvailability || this.landingLoginAvailability === null)) {
            this.syncLandingLoginAvailability(displayState.state.loginAvailability, 'bundle');
          }
          this.finishEntryPrivacyLoad(requestToken);
          this.changeDetectorRef.markForCheck();
        });
      } catch {
        this.ngZone.run(() => {
          if (requestToken !== this.landingContentRequestToken) {
            return;
          }
          this.landingIdeaCards = [];
          this.landingIdeaCount = 0;
          this.landingContentError = 'content.load.error.title';
          this.landingSupportedCountries = [];
          this.markEntryNetworkUnavailable();
          markLandingDebug('landing.content.failed');
          this.finishEntryPrivacyLoad(requestToken);
        });
      }
    })().finally(() => {
      this.ngZone.run(() => {
        if (requestToken !== this.landingContentRequestToken) {
          return;
        }
        this.endLandingArticlesLoadingWindow();
        this.changeDetectorRef.markForCheck();
      });
      if (requestToken === this.landingContentRequestToken) {
        this.entryContentLoadPromise = null;
      }
    });
    return this.entryContentLoadPromise;
  }

  private finishEntryPrivacyLoad(requestToken: number): void {
    if (requestToken !== this.landingContentRequestToken) {
      return;
    }
    this.endEntryPrivacyLoadingWindow();
    this.syncEntryPrivacyApprovalsForRevision();
    this.changeDetectorRef.markForCheck();
    this.onEntryConsentStateChanged(this.hasEntryConsent);
  }

  private entryConsentVersion(): string {
    const revision = this.privacyPolicy.activeRevision();
    if (!revision) {
      return '';
    }
    return `privacy:${revision.id}:v${revision.version}`;
  }

  private entryPrivacyDocumentActions(): readonly DocumentViewerAction[] {
    if (!this.showEntryConsentPopup) {
      return [];
    }
    if (this.entryConsentViewOnly) {
      return [{
        id: 'entry-privacy-save',
        label: this.entryPrivacySaveButtonLabel(),
        icon: 'check_circle',
        palette: 'blue',
        disabled: !this.canRunEntryPrivacySaveAction(),
        visible: this.entryPrivacySaveActionVisibility(),
        progress: this.entryPrivacySaving
          ? {
              state: 'loading',
              shape: 'button'
            }
          : null
      }];
    }
    return [
      {
        id: 'entry-privacy-reject',
        label: this.uiText(this.hasEntryConsent ? 'privacy.consent.revoke' : 'cancel'),
        palette: 'slate',
        disabled: this.entryPrivacySaving
      },
      {
        id: 'entry-privacy-accept',
        label: this.uiText('privacy.consent.accept'),
        icon: this.entryPrivacySaving ? 'hourglass_top' : null,
        palette: 'blue',
        disabled: !this.canAcceptEntryPrivacy(),
        progress: this.entryPrivacySaving
          ? {
              state: 'loading',
              shape: 'button'
            }
          : null
      }
    ];
  }

  private entryPrivacySaveActionVisibility(): DocumentViewerActionVisibility {
    const revision = this.privacyPolicy.activeRevision();
    if (!this.entryConsentViewOnly || !revision) {
      return false;
    }
    if (!this.hasEntryConsent) {
      return true;
    }
    return this.privacyPolicy.hasOptionalPrivacySections(revision) ? 'dirty' : false;
  }

  private canRunEntryPrivacySaveAction(): boolean {
    return !this.entryPrivacyLoading && !this.entryPrivacySaving;
  }

  private canAcceptEntryPrivacy(): boolean {
    const revision = this.privacyPolicy.activeRevision();
    return !this.entryConsentViewOnly
      && !this.entryPrivacyLoading
      && !this.entryPrivacySaving
      && Boolean(revision)
      && (revision?.sections.length ?? 0) > 0;
  }

  private entryPrivacySaveButtonLabel(): string {
    if (this.entryPrivacySaving) {
      return this.uiText('saving');
    }
    return this.uiText(!this.hasEntryConsent ? 'privacy.preferences.approve' : 'privacy.preferences.save');
  }

  private async saveEntryPrivacyChoices(selectedSectionIds: readonly string[]): Promise<void> {
    if (!this.canRunEntryPrivacySaveAction()) {
      return;
    }
    this.entryPrivacySaving = true;
    this.entryPrivacySaveMessage = '';
    this.entryPrivacySaveError = '';
    try {
      this.saveEntryPrivacyApprovalState(selectedSectionIds);
      this.entryPrivacySaveMessage = this.uiText('privacy.preferences.save.success');
      if (!this.hasEntryConsent) {
        this.entryPrivacySaving = false;
        await this.acceptEntryConsent(selectedSectionIds);
        return;
      } else {
        this.closeEntryConsentPopup();
      }
    } catch {
      this.entryPrivacySaveError = this.uiText('privacy.preferences.save.error');
    } finally {
      this.entryPrivacySaving = false;
    }
  }

  private saveEntryPrivacyApprovalState(selectedSectionIds: readonly string[]): void {
    const revision = this.privacyPolicy.activeRevision();
    if (!revision) {
      return;
    }
    const optionalSectionIds = this.privacyPolicy.optionalPrivacySectionIds(revision.sections);
    const approvedSectionIds = Array.from(new Set(selectedSectionIds))
      .filter(sectionId => optionalSectionIds.has(sectionId))
      .sort(ActivityUtils.compareCodeUnits);
    this.privacyPolicy.saveEntryOptionalApprovals(revision, approvedSectionIds);
    this.entryApprovedPrivacySectionIds = new Set(approvedSectionIds);
    this.entryOptionalApprovalsLoadedForRevision = this.privacyPolicy.revisionKey(revision);
  }

  private syncEntryPrivacyApprovalsForRevision(): void {
    const revision = this.privacyPolicy.activeRevision();
    const optionalSectionIds = this.privacyPolicy.optionalPrivacySectionIds(revision?.sections ?? []);
    if (!revision) {
      this.entryApprovedPrivacySectionIds = this.privacyPolicy.filteredSectionIds(this.entryApprovedPrivacySectionIds, optionalSectionIds);
      return;
    }
    const revisionKey = this.privacyPolicy.revisionKey(revision);
    if (this.entryOptionalApprovalsLoadedForRevision !== revisionKey) {
      this.entryApprovedPrivacySectionIds = this.privacyPolicy.loadEntryOptionalApprovals(revision);
      this.entryOptionalApprovalsLoadedForRevision = revisionKey;
      return;
    }
    this.entryApprovedPrivacySectionIds = this.privacyPolicy.filteredSectionIds(this.entryApprovedPrivacySectionIds, optionalSectionIds);
  }

  private startEntryPrivacyLoadingWindow(): void {
    this.entryPrivacyLoading = true;
  }

  private endEntryPrivacyLoadingWindow(): void {
    this.entryPrivacyLoading = false;
  }

  private startLandingArticlesLoadingWindow(): void {
    this.landingArticlesLoading = true;
  }

  private endLandingArticlesLoadingWindow(): void {
    this.changeDetectorRef.markForCheck();
    setTimeout(() => {
      this.ngZone.run(() => {
        this.landingArticlesLoading = false;
        this.changeDetectorRef.markForCheck();
      });
    }, 100);
  }

  private syncLandingLoginAvailability(
    availability: UserLocationEligibilityResponseDto | null | undefined,
    source: 'bundle' | 'coordinates' | 'reset' = 'bundle'
  ): void {
    if (source === 'coordinates') {
      this.locationEligibilityResolvedFromCoordinates = true;
    } else if (source === 'reset') {
      this.locationEligibilityResolvedFromCoordinates = false;
      this.browserLocationAutoRequestAttempted = false;
    }
    this.landingLoginAvailability = availability
      ? {
          eligible: availability.eligible !== false,
          partitionKey: availability.partitionKey ?? null,
          message: availability.message ?? null,
          securityGateEnabled: availability.securityGateEnabled === true,
          locationRequired: availability.locationRequired === true
        }
      : null;
    this.syncEntryAuthGateState();
  }

  private markEntryNetworkUnavailable(): void {
    this.entryNetworkUnavailable = true;
    this.entryNetworkUnavailableLabel = 'entry.auth.unavailable';
    this.syncLandingLoginAvailability(null, 'reset');
  }

  private syncEntryAuthGateState(): void {
    // A previous rejected browser sample must not turn Login into a permanent block.
    // The selected profile and the retryable Setup flow decide admission on click.
    this.entryAuthUnavailable = demoFailoverEnabled() && environment.activitiesDataSource === 'local';
    this.entryAuthUnavailableLabel = 'entry.auth.unavailable';
    // Device setup stays available from its launcher during and after sign-in.
    this.changeDetectorRef.markForCheck();
  }

  private isLoginBlockedByLandingBundle(): boolean {
    return this.landingLoginAvailability !== null
      && this.locationEligibilityResolvedFromCoordinates
      && this.landingLoginAvailability.securityGateEnabled === true
      && this.landingLoginAvailability.eligible === false;
  }

  private isLoginLocationRequiredByLandingBundle(): boolean {
    return !this.entryNetworkUnavailable
      && !this.locationEligibilityResolvedFromCoordinates;
  }

  private openBundledLoginUnavailableInfo(): void {
    this.dialogStore.openInfo(this.loginUnavailableMessage(this.landingLoginAvailability), {
      title: 'account.registration.required',
      confirmLabel: 'OK'
    });
  }

  private loginUnavailableMessage(availability: UserLocationEligibilityResponseDto | null): string {
    return availability?.message?.trim()
      || 'Login is currently unavailable from your country or region for security reasons. Please come back later.';
  }

  private resolveBrowserLocationAccessIfNeeded(): void {
    if (this.authMode !== 'firebase' || !this.isLoginLocationRequiredByLandingBundle()
      || this.grantedLocationEligibilityPromise || this.browserLocationAutoRequestAttempted) {
      return;
    }

    this.browserLocationAutoRequestAttempted = true;
    const requestToken = ++this.grantedLocationEligibilityRequestToken;
    this.grantedLocationEligibilityPromise = this.resolveBrowserLocationAccess(requestToken)
      .finally(() => {
        if (requestToken === this.grantedLocationEligibilityRequestToken) {
          this.ngZone.run(() => {
            this.grantedLocationEligibilityPromise = null;
            this.syncEntryAuthGateState();
          });
        }
      });
  }

  private async resolveBrowserLocationAccess(requestToken: number): Promise<void> {
    const accountId = this.sessionService.activeUserId();
    try {
      const permissionState = await this.queryGeolocationPermissionState();
      if (
        requestToken !== this.grantedLocationEligibilityRequestToken
        || permissionState !== 'granted'
      ) {
        return;
      }

      const coordinates = await this.requestCurrentLocation();
      if (requestToken !== this.grantedLocationEligibilityRequestToken || !coordinates) {
        return;
      }

      let result: UserLocationEligibilityResponseDto;
      try {
        const usersService = await this.loadUsersService();
        if (requestToken !== this.grantedLocationEligibilityRequestToken) return;
        result = await usersService.checkLocationEligibility(coordinates);
      } catch {
        if (requestToken === this.grantedLocationEligibilityRequestToken) {
          this.ngZone.run(() => this.markEntryNetworkUnavailable());
        }
        return;
      }
      if (requestToken !== this.grantedLocationEligibilityRequestToken) {
        return;
      }

      if (result.eligible && accountId && accountId === this.sessionService.activeUserId()) {
        await this.appLocationService.stageLoginCoordinates(accountId, coordinates);
      }
      if (requestToken !== this.grantedLocationEligibilityRequestToken) return;
      this.ngZone.run(() => {
        this.syncLandingLoginAvailability(result, 'coordinates');
        if (result.eligible && !accountId && accountId === this.sessionService.activeUserId()) {
          this.pendingFirebaseEntryCoordinates = coordinates;
        }
        this.changeDetectorRef.markForCheck();
      });
    } catch {
      // Login retries the permission and eligibility check if the silent refresh cannot complete.
    }
  }

  private async queryGeolocationPermissionState(): Promise<PermissionState | null> {
    if (typeof navigator === 'undefined' || !navigator.permissions?.query) {
      return null;
    }

    try {
      const status = await navigator.permissions.query({ name: 'geolocation' as PermissionName });
      this.bindGeolocationPermissionStatus(status);
      this.geolocationPermissionState = status.state;
      return status.state;
    } catch {
      return null;
    }
  }

  private bindGeolocationPermissionStatus(status: PermissionStatus): void {
    if (this.geolocationPermissionStatus === status) {
      return;
    }

    this.unbindGeolocationPermissionStatus();
    this.geolocationPermissionStatus = status;
    this.geolocationPermissionState = status.state;
    status.addEventListener('change', this.geolocationPermissionChangeHandler);
  }

  private unbindGeolocationPermissionStatus(): void {
    if (!this.geolocationPermissionStatus) {
      return;
    }

    this.geolocationPermissionStatus.removeEventListener('change', this.geolocationPermissionChangeHandler);
    this.geolocationPermissionStatus = null;
    this.geolocationPermissionState = null;
  }

}
