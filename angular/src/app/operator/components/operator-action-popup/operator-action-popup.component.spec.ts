import { signal, type Signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import type {
  OperatorCommunityStatusDto,
  OperatorClaimStatusDto,
  OperatorRevenueSyncDto,
  OperatorRevenueDto,
  OperatorDeploymentUpdateDto,
  OperatorConfigurationDto,
  OperatorConfigurationSaveRequestDto,
  OperatorTlsConfigurationDto,
  OperatorTlsConfigurationUpdateDto,
  OperatorSettlementDto
} from '../../../shared/core/contracts/operator/workspace-operator.interface';
import { AppMenuComponent, DialogStore, type AppMenuItem, type AppMenuTrigger } from '@fssrepository/myscoutee-components';
import { OperatorLeaderboardStore } from '../../../shared/ui/context/stores/operator/operator-leaderboard.store';
import { OperatorMenuStore, type OperatorMenuKind } from '../../../shared/ui/context/stores/operator/operator-menu.store';
import { OperatorRegistryStore } from '../../../shared/ui/context/stores/operator/operator-registry.store';
import { RegistryWorkspaceStore } from '../../../shared/ui/context/stores/operator/registry-workspace.store';
import { DeploymentRowPipe, OperatorActionPopupComponent, SettlementRowPipe } from './operator-action-popup.component';

describe('OperatorActionPopupComponent', () => {
  const configuration = signal<OperatorConfigurationDto>(operatorConfiguration());
  const revenue = signal<OperatorRevenueDto | null>(null);
  const community = signal<OperatorCommunityStatusDto | null>(null);
  const configurationDraft = signal<OperatorConfigurationSaveRequestDto>(
    operatorConfigurationDraft('stripe')
  );
  const tlsConfiguration = signal<OperatorTlsConfigurationDto>({
    capability: 'AVAILABLE',
    unavailableReason: null,
    enabled: false,
    mode: 'AUTOMATIC',
    domain: '',
    contactEmail: '',
    autoRenew: true,
    certificateConfigured: false,
    certificateIssuer: null,
    certificateExpiresAt: null,
    updatedAt: null
  });
  const tlsConfigurationDraft = signal<OperatorTlsConfigurationUpdateDto>({
    enabled: false,
    mode: 'AUTOMATIC',
    domain: '',
    contactEmail: '',
    autoRenew: true,
    certificate: '',
    privateKey: ''
  });
  const busyAction = signal<string | null>(null);
  const deploymentUpdate = signal<OperatorDeploymentUpdateDto | null>(null);
  const error = signal('');
  const tlsDomainFeedback = signal<'success' | 'error' | null>(null);
  const tlsCertificateFeedback = signal<'success' | 'error' | null>(null);
  const tlsSaveFeedback = signal<'success' | 'error' | null>(null);
  const activePopup =
    signal<OperatorMenuKind | null>('configuration');
  const claim = signal<Partial<OperatorClaimStatusDto> | null>(null);
  const revenueSync = signal<Partial<OperatorRevenueSyncDto> | null>(null);
  const selectedLeaderboardEntry = signal<{eligibilityStatus:string; label:string; sharePercent:number; operatorGroupId?:string} | null>(null);
  const closePopup = vi.fn();
  const clearFeedback = vi.fn();
  const clearConfigurationCredentialDrafts = vi.fn();

  beforeEach(() => {
    claim.set(null);
    revenueSync.set(null);
    revenue.set(null);
    selectedLeaderboardEntry.set(null);
    closePopup.mockReset();
    closePopup.mockImplementation(() => activePopup.set(null));
    clearFeedback.mockReset();
    clearConfigurationCredentialDrafts.mockReset();
    configuration.set(operatorConfiguration());
    community.set(null);
    configurationDraft.set(operatorConfigurationDraft('stripe'));
    activePopup.set('configuration');
    busyAction.set(null);
    deploymentUpdate.set(null);
    error.set('');
    tlsDomainFeedback.set(null);
    tlsCertificateFeedback.set(null);
    tlsSaveFeedback.set(null);
    tlsConfigurationDraft.set({
      enabled: false,
      mode: 'AUTOMATIC',
      domain: '',
      contactEmail: '',
      autoRenew: true,
      certificate: '',
      privateKey: ''
    });
    TestBed.configureTestingModule({
      imports: [
        AppMenuComponent,
        OperatorActionPopupComponent
      ],
      providers: [
        {
          provide: OperatorMenuStore,
          useValue: {
            activePopup: activePopup.asReadonly(),
            selectedLeaderboardEntry,
            closePopup
          }
        },
        {
          provide: OperatorLeaderboardStore,
          useValue: {
            queryDeploymentPage: vi.fn().mockResolvedValue({ items: [], total: 0 })
          }
        },
        {
          provide: RegistryWorkspaceStore,
          useValue: {
            busyAction: busyAction.asReadonly(),
            deploymentUpdate: deploymentUpdate.asReadonly(),
            configuration: configuration.asReadonly(),
            configurationDraft: configurationDraft.asReadonly(),
            tlsConfiguration: tlsConfiguration.asReadonly(),
            tlsConfigurationDraft: tlsConfigurationDraft.asReadonly(),
            tlsConfigurationReady: signal(true).asReadonly(),
            tlsDomainFeedback: tlsDomainFeedback.asReadonly(),
            tlsCertificateFeedback: tlsCertificateFeedback.asReadonly(),
            tlsSaveFeedback: tlsSaveFeedback.asReadonly(),
            setTlsConfiguration: vi.fn(),
            configurationBrandingReady: signal(true).asReadonly(),
            configurationPaymentReady: signal(true).asReadonly(),
            configurationFirebaseDirty: signal(false).asReadonly(),
            configurationPrivacyContactReady: signal(true).asReadonly(),
            configurationPrivacyContactValidationKey: () => null,
            clearFeedback,
            clearConfigurationCredentialDrafts,
            loadConfiguration: vi.fn().mockResolvedValue(configuration()),
            setConfigurationPrivacyContact: vi.fn(),
            configurationAuthenticationTest: signal(null).asReadonly(),
            configurationMessagingTest: signal(null).asReadonly(),
            configurationAuthenticationFeedback: signal(null).asReadonly(),
            configurationMessagingFeedback: signal(null).asReadonly(),
            configurationMessagingDestinationToken: signal('').asReadonly(),
            setConfigurationMessagingDestinationToken: vi.fn(),
            error: error.asReadonly(),
            notice: signal('').asReadonly(),
            community: community.asReadonly(),
            loadCommunityStatus: vi.fn().mockResolvedValue(null),
            claimStatus: claim, claimDraft: signal({}), claimCompanyReady: signal(true), claimClientCodeReady: signal(true),
            loadClaimStatus: vi.fn(), setClaimDraft: vi.fn(), groupTokenInput: signal('token'), setGroupTokenInput: vi.fn(),
            claimShare: vi.fn(), issueGroupingToken: vi.fn(), linkOperatorGroup: vi.fn(), runUpdateAction: vi.fn(),
            setConfigurationPayment: vi.fn(), saveConfiguration: vi.fn(), loadRevenue: vi.fn(), revenueSync,
            revenue, synchronizeRevenue: vi.fn(), revenueSettlementAvailable: signal(null),
            requeueRevenueReport: vi.fn(), revenueReportPage: vi.fn().mockResolvedValue({items:[],total:0}),
            settlementPage: vi.fn().mockResolvedValue({items:[],total:0})
          }
        },
        {
          provide: OperatorRegistryStore,
          useValue: {
            status: signal({
              enabled: true,
              lifecycle: 'REGISTERED'
            }).asReadonly()
          }
        },
        {
          provide: I18nService,
          useValue: {
            revision: () => 0,
            currentLanguage: () => 'en',
            formatBytes: I18nService.prototype.formatBytes,
            formatLocalDateTime: I18nService.prototype.formatLocalDateTime,
            translate: (value: string | null | undefined) => value ?? ''
          }
        }
      ]
    });
  });

  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('uses the shared popup error without resizing Community', () => {
    activePopup.set('community');
    error.set('operator.community.error.registration.required');
    const fixture = TestBed.createComponent(OperatorActionPopupComponent);
    const model = (fixture.componentInstance as unknown as { popupModel(): any }).popupModel();
    expect(model).toEqual(expect.objectContaining({
      size: 'wide', height: 'full', mobilePresentation: 'fullscreen',
      errorMessage: 'operator.community.error.registration.required'
    }));
  });

  it('disables both update actions for a retained running job and releases both after failure', () => {
    activePopup.set('updates');
    deploymentUpdate.set({
      currentVersion: '1.0.0-qa.1', availableVersion: '1.0.0-qa.2',
      updateAvailable: true, lastCheckedAt: null, lastUpdatedAt: null,
      progress: { phase: 'INSTALLING', percent: 85, bytesDownloaded: 100,
        bytesTotal: 100, message: null, updatedAt: null }
    });
    const fixture = TestBed.createComponent(OperatorActionPopupComponent);
    const view = fixture.componentInstance as unknown as {
      actionItems: Signal<readonly AppMenuItem<string>[]>;
    };
    // A reopened durable job stays disabled even without a local pending promise.
    expect(view.actionItems().map(item => item.disabled)).toEqual([true, true]);
    expect(view.actionItems()[1].progress).toBeUndefined();
    error.set('operator.update.error.status');
    expect(view.actionItems().map(item => item.disabled)).toEqual([false, false, false]);
    error.set('');
    deploymentUpdate.update(value => ({ ...value!, progress: {
      ...value!.progress, phase: 'FAILED', message: 'operator.update.error.failed'
    } }));
    error.set('operator.update.error.failed');
    deploymentUpdate.update(value => ({...value!, updateAvailable: false}));
    expect(view.actionItems().map(item => item.disabled)).toEqual([false, false, false]);
    deploymentUpdate.update(value => ({ ...value!, rollback: {jobId:'previous',fromVersion:'1.0.0',targetVersion:'0.9.0',artifactSha256:'sha256:'+'a'.repeat(64)} }));
    expect(view.actionItems().map(item => item.disabled)).toEqual([false, false, false]);
    busyAction.set('apply-update');
    expect(view.actionItems().map(item => item.disabled)).toEqual([true, true, true]);
    expect(view.actionItems()[1].progress).toBeUndefined();
    busyAction.set(null);
    error.set('');
    deploymentUpdate.update(value => ({...value!,updateAvailable:false,progress:{...value!.progress,phase:'COMPLETED'}}));
    expect(view.actionItems().map(item => item.id)).toEqual(['operator-refresh-update','operator-rollback-update']);
    expect(view.actionItems().every(item => !item.disabled)).toBe(true);
    deploymentUpdate.update(value => ({...value!,rollback:null}));
    expect(view.actionItems().map(item => item.id)).toEqual(['operator-refresh-update']);
    deploymentUpdate.update(value => ({...value!,updateAvailable:true}));
    expect(view.actionItems().map(item => item.id)).toEqual(['operator-refresh-update','operator-apply-update']);
  });

  it('passes seeded logos and palettes to both the selected trigger and dropdown rows', () => {
    const actionFixture = TestBed.createComponent(OperatorActionPopupComponent);
    const componentView = actionFixture.componentInstance as unknown as {
      configurationPaymentProviderItems: Signal<readonly AppMenuItem<string>[]>;
      configurationPaymentProviderTrigger: () => AppMenuTrigger;
    };
    const trigger = componentView.configurationPaymentProviderTrigger();
    const items = componentView.configurationPaymentProviderItems();
    actionFixture.destroy();

    expect(trigger).toEqual(expect.objectContaining({
      label: 'Stripe',
      imageUrl: 'assets/payment-providers/stripe.svg',
      imageAlt: 'Stripe',
      palette: 'violet'
    }));
    expect(items.map(item => item.id)).toEqual([
      'operator-payment-provider-cash-only',
      'operator-payment-provider-stripe',
      'operator-payment-provider-barion'
    ]);
    expect(items[1]).toEqual(expect.objectContaining({
      icon: undefined,
      imageUrl: 'assets/payment-providers/stripe.svg',
      imageAlt: 'Stripe',
      palette: 'violet'
    }));
    expect(items[2]).toEqual(expect.objectContaining({
      icon: undefined,
      imageUrl: 'assets/payment-providers/barion.svg',
      imageAlt: 'Barion',
      palette: 'blue'
    }));

    const menuFixture = TestBed.createComponent(AppMenuComponent);
    const menu = menuFixture.componentInstance;
    menu.kind = 'select';
    menu.trigger = trigger;
    menu.items = [...items];
    menu.open = true;
    menuFixture.detectChanges();

    const host = menuFixture.nativeElement as HTMLElement;
    expect(
      host.querySelector<HTMLImageElement>('.app-menu__trigger-image img')
        ?.getAttribute('src')
    ).toBe('assets/payment-providers/stripe.svg');
    expect(
      host.querySelector('.app-menu__trigger')
        ?.classList.contains('app-menu__palette--violet')
    ).toBe(true);
    const rowImages = [...host.querySelectorAll<HTMLImageElement>(
      '.app-menu__item-image img'
    )];
    expect(rowImages.map(image => image.getAttribute('src'))).toEqual([
      'assets/payment-providers/stripe.svg',
      'assets/payment-providers/barion.svg'
    ]);
    expect(rowImages.map(image => image.alt)).toEqual(['Stripe', 'Barion']);
    expect(
      rowImages[0]?.closest('.app-menu__item')
        ?.classList.contains('app-menu__palette--violet')
    ).toBe(true);
    expect(
      rowImages[1]?.closest('.app-menu__item')
        ?.classList.contains('app-menu__palette--blue')
    ).toBe(true);
  });

  it('keeps TLS actions distinct and gives Save the standard delayed ring', () => {
    tlsConfigurationDraft.update(current => ({
      ...current,
      enabled: true,
      domain: 'app.example.test',
      contactEmail: 'operator@example.test'
    }));
    busyAction.set('save-tls');
    const actionFixture = TestBed.createComponent(OperatorActionPopupComponent);
    const componentView = actionFixture.componentInstance as unknown as {
      configurationTlsAutoRenewItems:
        Signal<readonly AppMenuItem<string>[]>;
      configurationTlsTestActionItems:
        Signal<readonly AppMenuItem<string>[]>;
      configurationTlsSaveActionItems:
        Signal<readonly AppMenuItem<string>[]>;
      showTlsSaveAction: () => boolean;
    };

    expect(
      componentView.configurationTlsSaveActionItems()
        .find(item => item.id === 'operator-save-tls')
        ?.progress
    ).toEqual({ state: 'loading', durationMs: 3000 });
    expect(componentView.showTlsSaveAction()).toBe(true);
    expect(componentView.configurationTlsAutoRenewItems()[0])
      .toEqual(expect.objectContaining({
        kind: 'toggle',
        layout: 'pill',
        showToggleIndicator: true,
        label: 'operator.configuration.tls.auto.renew',
        palette: 'teal',
        active: true,
        checked: true
      }));
    busyAction.set(null);
    tlsDomainFeedback.set('success');
    expect(
      componentView.configurationTlsTestActionItems()
        .find(item => item.id === 'operator-test-tls-domain')
    ).toEqual(expect.objectContaining({
      icon: 'check_circle',
      palette: 'green',
      progress: { state: 'success', durationMs: 1000 }
    }));
    tlsDomainFeedback.set('error');
    tlsCertificateFeedback.set('error');
    expect(componentView.configurationTlsTestActionItems()).toEqual([
      expect.objectContaining({
        icon: 'error_outline',
        palette: 'red',
        progress: { state: 'error', durationMs: 1000 }
      }),
      expect.objectContaining({
        icon: 'error_outline',
        palette: 'red',
        progress: { state: 'error', durationMs: 1000 }
      })
    ]);
    tlsSaveFeedback.set('success');
    expect(componentView.configurationTlsSaveActionItems()[0])
      .toEqual(expect.objectContaining({
        icon: 'check_circle',
        palette: 'green',
        progress: { state: 'success', durationMs: 1000 }
      }));
    tlsSaveFeedback.set('error');
    expect(componentView.configurationTlsSaveActionItems()[0])
      .toEqual(expect.objectContaining({
        icon: 'error_outline',
        palette: 'red',
        progress: { state: 'error', durationMs: 1000 }
      }));
    tlsSaveFeedback.set(null);
    expect(componentView.configurationTlsSaveActionItems()[0])
      .toEqual(expect.objectContaining({
        icon: 'save',
        palette: 'violet',
        progress: null
      }));
    actionFixture.destroy();
  });

  it('keeps the privacy contact editor distinct and without an inner title', () => {
    const actionFixture = TestBed.createComponent(OperatorActionPopupComponent);
    const componentView = actionFixture.componentInstance as unknown as {
      configurationPrivacyContactFormModel: Signal<{
        header: boolean;
        steps: readonly [{ title: string; chrome: string }];
      }>;
      configurationPrivacyContactFormValue: Signal<{
        dataControllerName: string;
        privacyContactEmail: string;
      }>;
    };

    expect(componentView.configurationPrivacyContactFormModel())
      .toEqual(expect.objectContaining({
        header: false,
        steps: [
          expect.objectContaining({
            title: '',
            chrome: 'none'
          })
        ]
      }));
    expect(componentView.configurationPrivacyContactFormValue()).toEqual({
      dataControllerName: 'Example Operator s.r.o.',
      privacyContactEmail: 'privacy@example.test'
    });
    actionFixture.destroy();
  });

  it('does not gate Firebase activation on an empty storage bucket', () => {
    const base = operatorConfiguration();
    configuration.set({
      ...base,
      firebase: {
        ...base.firebase,
        readyToActivate: true
      }
    });
    configurationDraft.set({
      ...operatorConfigurationDraft('stripe'),
      firebase: {
        ...operatorConfigurationDraft('stripe').firebase,
        apiKey: 'browser-api-key',
        authDomain: 'community.firebaseapp.com',
        projectId: 'community',
        storageBucket: '',
        messagingSenderId: '123456789',
        appId: '1:123456789:web:community',
        vapidKey: 'public-vapid-key'
      }
    });
    const actionFixture = TestBed.createComponent(OperatorActionPopupComponent);
    const componentView = actionFixture.componentInstance as unknown as {
      configurationFirebaseSaveActionItems:
        Signal<readonly AppMenuItem<string>[]>;
    };

    expect(
      componentView.configurationFirebaseSaveActionItems()
        .find(item => item.id === 'operator-activate-firebase')
        ?.disabled
    ).toBe(false);
    actionFixture.destroy();
  });

  it('allows the active saved Firebase revision to be tested again', () => {
    const base = operatorConfiguration();
    configuration.set({
      ...base,
      firebase: {
        ...base.firebase,
        active: true,
        authenticationCredentialConfigured: true,
        messagingCredentialConfigured: true
      }
    });
    const actionFixture = TestBed.createComponent(
      OperatorActionPopupComponent
    );
    const componentView = actionFixture.componentInstance as unknown as {
      configurationFirebaseTestActionItems:
        Signal<readonly AppMenuItem<string>[]>;
    };

    expect(
      componentView.configurationFirebaseTestActionItems()
        .find(item => item.id === 'operator-test-authentication')
        ?.disabled
    ).toBe(false);
    expect(
      componentView.configurationFirebaseTestActionItems()
        .find(item => item.id === 'operator-test-messaging')
        ?.disabled
    ).toBe(false);
    actionFixture.destroy();
  });

  it('scrubs write-only Firebase drafts when the configuration popup closes', () => {
    const fixture = TestBed.createComponent(OperatorActionPopupComponent);
    const componentView = fixture.componentInstance as unknown as {
      close: () => void;
    };
    clearFeedback.mockClear();
    clearConfigurationCredentialDrafts.mockClear();
    closePopup.mockClear();

    componentView.close();
    TestBed.flushEffects();

    expect(clearConfigurationCredentialDrafts).toHaveBeenCalledOnce();
    expect(clearFeedback).toHaveBeenCalledOnce();
    expect(closePopup).toHaveBeenCalledOnce();
    fixture.destroy();
  });

  it('scrubs write-only Firebase drafts when the popup switches kind', () => {
    const fixture = TestBed.createComponent(OperatorActionPopupComponent);
    clearConfigurationCredentialDrafts.mockClear();

    activePopup.set('community');
    TestBed.flushEffects();

    expect(clearConfigurationCredentialDrafts).toHaveBeenCalledOnce();
    fixture.destroy();
  });

  it('scrubs write-only Firebase drafts when the configuration popup is destroyed', () => {
    const fixture = TestBed.createComponent(OperatorActionPopupComponent);
    clearConfigurationCredentialDrafts.mockClear();

    fixture.destroy();

    expect(clearConfigurationCredentialDrafts).toHaveBeenCalledOnce();
  });

  it('does not scrub Firebase drafts when a different popup is destroyed', () => {
    activePopup.set('community');
    const fixture = TestBed.createComponent(OperatorActionPopupComponent);
    clearConfigurationCredentialDrafts.mockClear();

    fixture.destroy();

    expect(clearConfigurationCredentialDrafts).not.toHaveBeenCalled();
  });

  it('renders the complete signed package contract and explicit verification state', () => {
    activePopup.set('community');
    community.set(operatorCommunityStatus());
    const fixture = TestBed.createComponent(OperatorActionPopupComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    expect(
      [...host.querySelectorAll<HTMLElement>(
        '.operator-action-popup__release code'
      )].map(element => element.textContent?.trim())
    ).toEqual(expect.arrayContaining([
      'sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc',
      'pkey_86dfce4288ce436029e7236ac60b0604',
      'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=='
    ]));
    const verifiedState = host.querySelector<HTMLElement>(
      '.operator-action-popup__signature-state'
    );
    expect(verifiedState?.dataset['verified']).toBe('true');
    expect(verifiedState?.textContent).toContain(
      'operator.community.announcement.artifact.signature.verified'
    );

    community.update(current => {
      const announcement = current!.announcements[0]!;
      const update = announcement.update!;
      return {
        ...current!,
        announcements: [{
          ...announcement,
          update: {
            ...update,
            artifact: {
              ...update.artifact,
              downloadUrlVerified: false,
              signatureVerified: false
            }
          }
        }]
      };
    });
    fixture.detectChanges();

    const unverifiedState = host.querySelector<HTMLElement>(
      '.operator-action-popup__signature-state'
    );
    expect(unverifiedState?.dataset['verified']).toBe('false');
    expect(unverifiedState?.textContent).toContain(
      'operator.community.announcement.artifact.signature.unverified'
    );
    fixture.destroy();
  });

  it('uses the generic payment icon only when a provider has no logo', () => {
    configuration.set({
      ...operatorConfiguration(),
      payment: {
        ...operatorConfiguration().payment,
        availableProviders: [
          ...operatorConfiguration().payment.availableProviders,
          {
            id: 'manual',
            label: 'Manual provider',
            logoUrl: null,
            logoAlt: null,
            palette: 'slate'
          }
        ]
      }
    });
    configurationDraft.set(operatorConfigurationDraft('manual'));
    const fixture = TestBed.createComponent(OperatorActionPopupComponent);
    const componentView = fixture.componentInstance as unknown as {
      configurationPaymentProviderItems: Signal<readonly AppMenuItem<string>[]>;
      configurationPaymentProviderTrigger: () => AppMenuTrigger;
    };

    const manual = componentView.configurationPaymentProviderItems().at(-1);
    expect(manual).toEqual(expect.objectContaining({
      icon: 'payments',
      imageUrl: null,
      palette: 'slate'
    }));
    expect(componentView.configurationPaymentProviderTrigger()).toEqual(
      expect.objectContaining({
        icon: 'payments',
        imageUrl: null,
        palette: 'slate'
      })
    );
    fixture.destroy();
  });

  it('configures cursor settlement paging and formats an exact large rational share', () => {
    const fixture = TestBed.createComponent(OperatorActionPopupComponent);
    const componentView = fixture.componentInstance as unknown as {
      settlementConfig: {
        pageSize?: number;
        cacheable?: {
          identity: (settlement: OperatorSettlementDto) => string;
        };
      };
    };
    const settlement = {
      settlementId: `stl_${'1'.repeat(32)}`,
      shareNumerator: '3074457345618258602',
      shareDenominator: '9223372036854775807'
    } as OperatorSettlementDto;

    expect(componentView.settlementConfig.pageSize).toBe(6);
    expect(
      componentView.settlementConfig.cacheable?.identity(settlement)
    ).toBe(settlement.settlementId);
    const pipe = TestBed.runInInjectionContext(() => new SettlementRowPipe());
    const row = pipe.transform({ ...settlement, period: '2026-01', acceptedAtIso: '', currencyCode: 'USD',
      fractionDigits: 2, networkPoolMinor: 125, accelerationBasisPoints: 250 }, 0);
    expect(row.share).toBe('33.33%');
    expect(row.networkPool).toBe('$1.25');
    const invalid = { ...settlement, period: 'invalid', shareDenominator: '0',
      currencyCode: 'USD', fractionDigits: 2, accelerationBasisPoints: -2 };
    expect(pipe.transform(invalid, 0)).toMatchObject({ share: '—', period: 'invalid', trend: 'negative' });
    expect(pipe.transform({ ...invalid, period: undefined!, shareNumerator: 'NaN', accelerationBasisPoints: 0 }, 0))
      .toMatchObject({ share: '—', period: '—', trend: 'stable' });
    expect(row.acceleration).toBe('+2.50%');
    fixture.destroy();
  });

  it('shows Barion merchant routing and preserves an existing credential on update', () => {
    const base = operatorConfiguration();
    configuration.set({
      ...base,
      payment: {
        ...base.payment,
        providerId: 'barion',
        publicBaseUrl: 'https://community.example.test',
        merchantAccount: 'merchant@example.test',
        credentialConfigured: true,
        credentialMask: '••••live'
      }
    });
    configurationDraft.set(operatorConfigurationDraft('barion'));
    const fixture = TestBed.createComponent(OperatorActionPopupComponent);
    const componentView = fixture.componentInstance as unknown as {
      configurationPaymentIsBarion: () => boolean;
      configurationPaymentActionItems:
        Signal<readonly AppMenuItem<string>[]>;
    };

    expect(componentView.configurationPaymentIsBarion()).toBe(true);
    expect(componentView.configurationPaymentActionItems()[0]).toEqual(
      expect.objectContaining({
        id: 'operator-update-payment',
        disabled: false
      })
    );
    fixture.destroy();
  });

  it('hosts the selected claimed-group deployments in a cursor SmartList', () => {
    const activePopup = signal('deployments' as const);
    const selectedLeaderboardEntry = signal({
      id: 'claimed-group:opg_test',
      nodeId: null,
      label: 'Campus Operator',
      group: 'CLAIMED' as const,
      verifiedWeight: 65_000,
      sharePercent: 30,
      claimed: true,
      eligibilityStatus: 'ACTIVE' as const,
      operatorGroupId: 'opg_test',
      deploymentCount: 2
    });
    TestBed.overrideProvider(OperatorMenuStore, {
      useValue: {
        activePopup: activePopup.asReadonly(),
        selectedLeaderboardEntry:
          selectedLeaderboardEntry.asReadonly(),
        closePopup: vi.fn()
      }
    });
    const fixture = TestBed.createComponent(OperatorActionPopupComponent);
    const componentView = fixture.componentInstance as unknown as {
      leaderboardDeploymentQuery: Signal<{
        filters?: { groupId?: string };
      }>;
      leaderboardDeploymentConfig: {
        pageSize?: number;
        cacheable?: {
          identity: (deployment: { deploymentId: string }) => string;
        };
      };
      popupModel: () => {
        title?: string | null;
        headerLabel?: string | null;
        subtitle?: string | null;
        translateTitle?: boolean;
        bodyLayout?: string;
        size?: string;
      };
    };
    const pipe = TestBed.runInInjectionContext(() => new DeploymentRowPipe());
    const row = (value: Parameters<DeploymentRowPipe['transform']>[0]) => pipe.transform(value, 0);
    const deployment = {
      deploymentId: 'dep_owner',
      groupId: 'opg_test',
      claimState: 'pending-review' as const,
      eligibilityStatus: 'INACTIVE' as const,
      membershipState: 'owner' as const,
      verifiedWeight: 42,
      sharePercent: 0
    };

    expect(componentView.leaderboardDeploymentQuery().filters?.groupId)
      .toBe('opg_test');
    expect(componentView.leaderboardDeploymentConfig.pageSize).toBe(8);
    expect(
      componentView.leaderboardDeploymentConfig.cacheable
        ?.identity(deployment)
    ).toBe('dep_owner');
    expect(row(deployment))
      .toEqual(expect.objectContaining({
        title: 'dep_owner',
        subtitle: 'operator.leaderboard.deployments.membership.owner',
        surfaceTone: 'warning',
        badges: expect.arrayContaining([
          expect.objectContaining({
            label: 'operator.leaderboard.deployments.claim.pending-review'
          }),
          expect.objectContaining({
            label: '0.0%'
          })
        ])
      }));
    expect(row({
      ...deployment,
      claimState: 'rejected'
    })).toEqual(expect.objectContaining({
      surfaceTone: 'danger',
      badges: [
        expect.objectContaining({
          label: 'operator.leaderboard.deployments.claim.rejected',
          icon: 'block',
          tone: 'danger'
        })
      ]
    }));
    expect(row({
      ...deployment,
      claimState: 'approved',
      eligibilityStatus: 'SUSPENDED'
    })).toEqual(expect.objectContaining({
      surfaceTone: 'danger',
      badges: expect.arrayContaining([
        expect.objectContaining({
          label: 'operator.claim.eligibility.suspended',
          icon: 'pause_circle',
          tone: 'danger'
        }),
        expect.objectContaining({
          label: '0.0%'
        })
      ])
    }));
    for (const membershipState of ['owner','linked'] as const) {
      expect(row({...deployment,claimState:'approved',eligibilityStatus:'ACTIVE',membershipState,sharePercent:0.33}))
        .toMatchObject({surfaceTone:membershipState === 'owner' ? 'accent' : 'success',badges:[{label:'0.33%'}]});
    }
    expect(row({...deployment,claimState:'withdrawn',eligibilityStatus:'INACTIVE'}).surfaceTone).toBe('muted');
    expect(componentView.popupModel()).toEqual(expect.objectContaining({
      title: 'Campus Operator',
      subtitle: 'operator.leaderboard.deployments.title',
      translateTitle: false,
      bodyLayout: 'fill',
      size: 'wide'
    }));

    fixture.destroy();
  });
  type Action = NonNullable<Parameters<OperatorActionPopupComponent['onAction']>[0]['context']>;
  function act(component: OperatorActionPopupComponent, context: Action) {
    return component['onAction']({
      id: 'select',
      item: { id: 'select' },
      sourceEvent: new Event('click'),
      context
    });
  }

  it('switches between the two claim forms and validates submitted contact information', async () => {
    activePopup.set('claim');
    const fixture = TestBed.createComponent(OperatorActionPopupComponent);
    const component = fixture.componentInstance;
    const store = TestBed.inject(RegistryWorkspaceStore);
    fixture.detectChanges();
    expect(store.loadClaimStatus).toHaveBeenCalledExactlyOnceWith(true);
    expect(component['actionItems']()).toEqual([]);
    busyAction.set('load-claim');
    expect(component['loading']()).toBe(true);
    busyAction.set(null);
    const available = { claimed: false, verificationCapability: 'AVAILABLE' as const, sharePercent: 0.1 };
    claim.set(available);
    fixture.detectChanges();
    expect(component['popupModel']().headerBadge).toBe('0.10%');
    const steps = component['claimCompanyFormModel']().steps;
    const controls = steps.flatMap(step => step.controls ?? []);
    const validate = (bind: string, value: unknown) => {
      const field = controls.find(control => control.bind === bind)!;
      return (field.validationError as (value: unknown) => string | null)(value);
    };
    expect(validate('website', 'not a URL')).toContain('error.website');
    expect(validate('website', 'http://example.test')).toBeNull();
    expect(validate('website', undefined)).toBeNull();
    expect(validate('verificationContactEmail', 'invalid')).toContain('error.email');
    expect(validate('verificationContactEmail', 'op@example.test')).toBeNull();
    expect(validate('verificationContactEmail', null)).toBeNull();
    component['onClaimDraftChange'](store.claimDraft());
    expect(store.setClaimDraft).toHaveBeenCalledWith(store.claimDraft());
    expect(component['actionItems']()[0].disabled).toBe(false);
    busyAction.set('claim-share');
    expect(component['actionItems']()[0].progress?.state).toBe('loading');
    busyAction.set(null);
    await act(component, { action: 'claim-share' });
    expect(store.claimShare).toHaveBeenCalledOnce();
    claim.set({ ...available, verificationStatus: 'REJECTED' });
    expect(component['actionItems']()[0].id).toBe('operator-claim-rejected');
    claim.set({ ...available, verificationStatus: 'PENDING_REVIEW' });
    expect(component['actionItems']()[0].id).toBe('operator-claim-pending-review');
    claim.set({ ...available, claimed: true });
    expect(component['actionItems']()).toEqual([]);
    await act(component, { action: 'set-claim-path' });
    expect(component['claimPath']()).toBe('company');
    await act(component, { action: 'set-claim-path', claimPath: 'client-code' });
    fixture.detectChanges();
    expect(component['claimClientCodeValue']()).toEqual({ clientToken: 'token' });
    expect(component['claimClientCodeFormModel']().steps[0].controls?.[0].bind).toBe('clientToken');
    for (const input of [null, {}, { clientToken: 'new' }]) component['onClaimClientCodeChange'](input);
    expect(vi.mocked(store.setGroupTokenInput).mock.calls).toEqual([[''], [''], ['new']]);
    expect(component['actionItems']()[0].disabled).toBe(false);
    busyAction.set('link-operator-group');
    expect(component['actionItems']()[0].progress?.state).toBe('loading');
    busyAction.set(null);
    await act(component, { action: 'redeem-token' });
    expect(store.linkOperatorGroup).toHaveBeenCalledOnce();
    expect(store.loadClaimStatus).toHaveBeenCalledOnce();
  });

  it('shows a temporary code only in its original claim popup and copies it on confirmation', async () => {
    activePopup.set('claim');
    const open = vi.fn();
    TestBed.overrideProvider(DialogStore, { useValue: { open } });
    const fixture = TestBed.createComponent(OperatorActionPopupComponent);
    const component = fixture.componentInstance;
    const store = TestBed.inject(RegistryWorkspaceStore);
    const create = () => act(component, { action: 'create-client-code' });
    await create();
    expect(store.issueGroupingToken).not.toHaveBeenCalled();
    const approved = {
      claimed: true,
      operatorGroupId: 'org',
      eligibilityStatus: 'ACTIVE' as const,
      verificationStatus: 'APPROVED' as const,
      sharePercent: 2
    };
    claim.set(approved);
    busyAction.set('issue-grouping-token');
    expect(component['createClientCodeItems']()[0].progress?.state).toBe('loading');
    busyAction.set(null);
    claim.set({ ...approved, verificationStatus: 'VERIFIED' });
    expect(component['createClientCodeItems']()[0].progress).toBeNull();
    const code = { clientToken: ' code ', expiresAt: '2026-07-29T00:00:00Z' };
    vi.mocked(store.issueGroupingToken).mockResolvedValueOnce(null).mockResolvedValue(code);
    await create();
    expect(open).not.toHaveBeenCalled();
    await create();
    expect(open).toHaveBeenCalledOnce();
    const dialog = open.mock.calls[0][0];
    expect(dialog.message).toBe('code');
    const writeText = vi.fn();
    const original = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    try {
      Object.defineProperty(navigator, 'clipboard', { value: null, configurable: true });
      await expect(dialog.onConfirm()).rejects.toThrow('copy.unavailable');
      Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
      await dialog.onConfirm();
      expect(writeText).toHaveBeenCalledExactlyOnceWith('code');
    } finally {
      if (original) Object.defineProperty(navigator, 'clipboard', original);
      else Reflect.deleteProperty(navigator, 'clipboard');
    }
    const pending = create();
    activePopup.set(null);
    await pending;
    expect(open).toHaveBeenCalledOnce();
  });

  it('passes payment, exchange-rate, update and shared configuration actions to their owners', async () => {
    const fixture = TestBed.createComponent(OperatorActionPopupComponent);
    const component = fixture.componentInstance;
    const store = TestBed.inject(RegistryWorkspaceStore);
    expect(component['configurationExchangeRateUrlConfig']().required).toBe(false);
    expect(component['configurationPaymentPublicBaseUrlConfig']().required).toBe(true);
    busyAction.set('save-exchange-rates');
    expect(component['configurationExchangeRateActionItems']()[0].progress?.state).toBe('loading');
    busyAction.set('register-payment');
    expect(component['configurationPaymentActionItems']()[0].progress?.state).toBe('loading');
    busyAction.set(null);
    await act(component, { action: 'set-payment-provider', providerId: 'stripe' });
    await act(component, { action: 'set-payment-provider' });
    expect(vi.mocked(store.setConfigurationPayment).mock.calls).toEqual([
      [{ providerId: 'stripe', credential: '' }],
      [{ providerId: null, credential: '' }]
    ]);
    configuration.update(current => ({
      ...current,
      payment: {
        ...current.payment,
        providerId: 'stripe',
        credentialConfigured: true,
        credentialMask: null
      }
    }));
    configurationDraft.set(operatorConfigurationDraft(null));
    expect(component['configurationPaymentActionItems']()[0].id).toBe('operator-remove-payment');
    expect(component['configurationPaymentProviderTrigger']().palette).toBe('slate');
    await act(component, { action: 'register-payment' });
    await act(component, { action: 'save-exchange-rates' });
    await act(component, { action: 'save-branding' });
    expect(store.saveConfiguration).toHaveBeenCalledWith(
      'register-payment',
      'operator.configuration.payment.remove.completed'
    );
    expect(store.saveConfiguration).toHaveBeenCalledWith(
      'save-exchange-rates',
      'operator.configuration.payment.exchange.saved'
    );
    expect(store.saveConfiguration).toHaveBeenCalledWith(
      'save-branding',
      'operator.configuration.branding.saved'
    );
    activePopup.set('updates');
    for (const action of ['apply-update', 'rollback-update', 'refresh-update'] as const)
      await act(component, { action });
    expect(vi.mocked(store.runUpdateAction).mock.calls).toEqual([
      ['apply-update'],
      ['rollback-update'],
      ['refresh-update']
    ]);
  });
  it('hydrates each operator panel once and keeps payment configuration out of the other panels', async () => {
    const fixture = TestBed.createComponent(OperatorActionPopupComponent);
    const component = fixture.componentInstance;
    const store = TestBed.inject(RegistryWorkspaceStore);
    busyAction.set('load-configuration');
    fixture.detectChanges();
    expect(component['loading']()).toBe(true);
    expect(component['popupModel']()).toMatchObject({
      headerPalette: 'blue',
      title: 'operator.action.configuration'
    });
    expect(store.loadConfiguration).toHaveBeenCalledOnce();
    busyAction.set(null);
    expect(component['actionItems']()).toEqual([]);
    expect(component['configurationExchangeRateActionItems']()[0].progress).toBeNull();
    configuration.set(null!);
    configurationDraft.set(operatorConfigurationDraft(null));
    expect(component['configurationPaymentProviderItems']()).toHaveLength(1);
    configuration.set(operatorConfiguration());
    const provider = { ...configuration().payment.availableProviders[0], palette: undefined };
    configuration.update(current => ({
      ...current,
      payment: { ...current.payment, availableProviders: [provider] }
    }));
    configurationDraft.set(operatorConfigurationDraft(provider.id));
    expect(component['configurationPaymentProviderItems']()[1].palette).toBeUndefined();
    expect(component['configurationPaymentProviderTrigger']().palette).toBeUndefined();
    component['popupModel']().onClose?.(new Event('click'));
    expect(closePopup).toHaveBeenCalledOnce();
    expect(component['popupModel']()).toMatchObject({ title: 'operator', subtitle: '', size: 'small' });
    component['close']();
    fixture.detectChanges();
    activePopup.set('updates');
    busyAction.set('load-update');
    fixture.detectChanges();
    expect(component['loading']()).toBe(true);
    expect(component['popupModel']()).toMatchObject({
      title: 'operator.action.updates',
      headerPalette: 'teal'
    });
    activePopup.set('community');
    busyAction.set('load-community');
    fixture.detectChanges();
    expect(component['loading']()).toBe(true);
    community.set(operatorCommunityStatus());
    busyAction.set(null);
    fixture.detectChanges();
    expect(store.loadCommunityStatus).toHaveBeenCalledOnce();
    activePopup.set('deployments');
    fixture.detectChanges();
    expect(component['loading']()).toBe(false);
    expect(component['deployment']()).toBeNull();
    expect(component['popupModel']().title).toBe('operator.leaderboard.deployments.title');
    expect(component['leaderboardDeploymentQuery']().filters?.groupId).toBe('');
    selectedLeaderboardEntry.set({
      label: 'Campus',
      eligibilityStatus: 'PARTIALLY_SUSPENDED',
      sharePercent: 1.2
    });
    expect(component['deployment']()?.eligibility).toContain('partially.suspended');
  });

  it('maps all revenue states and suppresses duplicate requeues while keeping failed rows', async () => {
    activePopup.set('revenue');
    const fixture = TestBed.createComponent(OperatorActionPopupComponent);
    const component = fixture.componentInstance;
    const store = TestBed.inject(RegistryWorkspaceStore);
    busyAction.set('load-revenue');
    fixture.detectChanges();
    expect(component['popupModel']()).toMatchObject({
      headerPalette: 'green',
      title: 'operator.action.revenue'
    });
    expect(store.loadRevenue).toHaveBeenCalledOnce();
    expect(component['delivery']()).toBeNull();
    expect(component['actionItems']()[0].icon).toBe('sync');
    expect(component['revenueReportQuery']().filters?.revision).toBe('');
    const synchronizedAtIso = '2026-07-26T14:00:00Z';
    const icons = {
      SYNCHRONIZED: 'check_circle',
      PENDING: 'schedule',
      BUSY: 'schedule',
      BLOCKED: 'report_problem',
      DORMANT: 'pause_circle',
      ERROR: 'error_outline'
    };
    busyAction.set('synchronize-revenue');
    for (const state of Object.keys(icons) as (keyof typeof icons)[]) {
      revenueSync.set({ state, synchronizedAtIso, blocked: 0 });
      expect(component['delivery']()?.icon).toBe(icons[state]);
      expect(component['actionItems']()[0]).toMatchObject({
        icon: icons[state],
        progress: { state: 'loading' }
      });
    }
    busyAction.set(null);
    expect(component['revenueReportQuery']().filters?.revision).toBe(synchronizedAtIso);
    expect(component['settlementQuery']().filters?.includeSuperseded).toBe(false);
    await act(component, { action: 'synchronize-revenue' });
    expect(store.synchronizeRevenue).toHaveBeenCalledOnce();
    const list = { removeVisibleItemByIdentity: vi.fn() };
    component['revenueReportsSmartList'] = list as never;
    const requeue = (reportId?: string) => act(component, { action: 'requeue-revenue-report', reportId });
    await requeue();
    expect(store.requeueRevenueReport).not.toHaveBeenCalled();
    vi.mocked(store.requeueRevenueReport)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ status: 'PENDING' } as never);
    await requeue('r1');
    expect(list.removeVisibleItemByIdentity).not.toHaveBeenCalled();
    const retry = requeue(' r1 ');
    const duplicate = requeue('r1');
    await retry;
    await duplicate;
    expect(store.requeueRevenueReport).toHaveBeenCalledTimes(2);
    expect(list.removeVisibleItemByIdentity).toHaveBeenCalledExactlyOnceWith('r1', { totalDelta: -1 });
    expect(component['requeueingReportId']()).toBeNull();
    component['revenueReportsSmartList'] = undefined;
  });

  it('forwards cancellation and uses stable identities on all three paged lists', () => {
    const component = TestBed.createComponent(OperatorActionPopupComponent).componentInstance;
    const store = TestBed.inject(RegistryWorkspaceStore);
    const board = TestBed.inject(OperatorLeaderboardStore);
    const query = { page: 0, pageSize: 5 };
    const signal = new AbortController().signal;
    component['loadRevenueReportPage'](query, { signal });
    component['loadSettlementPage'](query, { signal });
    component['loadLeaderboardDeploymentPage'](query, { signal });
    for (const load of [store.revenueReportPage, store.settlementPage, board.queryDeploymentPage]) {
      expect(load).toHaveBeenCalledExactlyOnceWith(query, signal);
    }
    const row = { deploymentId: 'dep', settlementId: 'settlement', id: 'report' } as never;
    for (const [key, expected] of [
      ['revenueReportConfig', 'report'],
      ['settlementConfig', 'settlement'],
      ['leaderboardDeploymentConfig', 'dep']
    ] as const) {
      const config = component[key];
      expect(config.trackBy?.(0, row)).toBe(expected);
      expect(typeof config.cacheable === 'object' && config.cacheable.identity?.(row, 0, query)).toBe(
        expected
      );
    }
  });

  it('renders failed reports through the existing SmartList and shows distinct currency codes', async () => {
    activePopup.set('revenue');
    const store = TestBed.inject(RegistryWorkspaceStore);
    revenueSync.set({ state: 'BLOCKED', blocked: 3, synchronizedAtIso: '2026-07-26T14:00:00Z' });
    const items = ['2026-07-26', 'bad', null].map((period, i) => ({
      id: 'report' + i,
      status: i === 1 ? 'PENDING' : 'BLOCKED',
      period,
      revision: 1,
      attemptCount: 1,
      currencies:
        i === 0 ? [{ currencyCode: ' eur ' }, { currencyCode: 'EUR' }, { currencyCode: 'USD' }] : [],
      updatedAt: '2026-07-26T14:00:00Z',
      failedAt: i === 0 ? '2026-07-25T14:00:00Z' : null
    }));
    vi.mocked(store.revenueReportPage).mockResolvedValue({ items: items as never, total: 3 });
    const fixture = TestBed.createComponent(OperatorActionPopupComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(store.revenueReportPage).toHaveBeenCalledOnce();
    const reports = () =>
      Array.from(
        fixture.nativeElement.querySelectorAll(
          '.operator-action-popup__revenue-report'
        ) as NodeListOf<HTMLElement>
      );
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(reports()).toHaveLength(3);
    });
    expect(reports()[0]?.textContent).toContain('EUR, USD');
    expect(reports()[1]?.textContent).toContain('bad');
    fixture.componentInstance['requeueingReportId'].set('report0');
    busyAction.set('requeue-revenue-report');
    fixture.detectChanges();
    expect(store.revenueReportPage).toHaveBeenCalledOnce();
  });
  it('renders actual settlement and deployment rows with one load per list', async () => {
    activePopup.set('revenue');
    const store = TestBed.inject(RegistryWorkspaceStore);
    const board = TestBed.inject(OperatorLeaderboardStore);
    const timestamp = '2026-07-26T14:00:00Z';
    revenue.set({
      generatedAtIso: timestamp,
      rulesetVersion: 'net-captured-revenue-v1',
      commissionRateBasisPoints: 500,
      currencies: []
    });
    const item = {
      settlementId: 'stl_1',
      period: '2026-07',
      currencyCode: 'USD',
      fractionDigits: 2,
      shareNumerator: '1',
      shareDenominator: '2',
      acceptedAtIso: timestamp,
      networkPoolMinor: 550,
      accelerationBasisPoints: 10
    } as OperatorSettlementDto;
    vi.mocked(store.settlementPage).mockResolvedValue({ items: [item], total: 1 });
    const fixture = TestBed.createComponent(OperatorActionPopupComponent);
    const rendered = async (selector: string, expected: string) => {
      fixture.detectChanges();
      await fixture.whenStable();
      await vi.waitFor(() => {
        fixture.detectChanges();
        expect(fixture.nativeElement.querySelector(selector)?.textContent).toContain(expected);
      });
    };
    await rendered('.operator-action-popup__settlement', '50.00%');
    expect(store.settlementPage).toHaveBeenCalledOnce();
    vi.mocked(board.queryDeploymentPage).mockResolvedValue({
      items: [
        {
          groupId: 'org',
          deploymentId: 'node-1',
          eligibilityStatus: 'ACTIVE',
          membershipState: 'owner',
          claimState: 'approved',
          verifiedWeight: 55,
          sharePercent: 50
        }
      ],
      total: 1
    });
    selectedLeaderboardEntry.set({
      operatorGroupId: 'org',
      eligibilityStatus: 'ACTIVE',
      label: 'Campus',
      sharePercent: 50
    });
    activePopup.set('deployments');
    await rendered('.operator-action-popup__deployment-list', 'node-1');
    expect(board.queryDeploymentPage).toHaveBeenCalledOnce();
  });
});

function operatorCommunityStatus(): OperatorCommunityStatusDto {
  return {
    availability: 'AVAILABLE',
    updatedAt: '2026-07-30T09:00:00.000Z',
    providers: [],
    announcements: [{
      id: 'ann_release_1_2_3',
      kind: 'UPDATE',
      severity: 'SUCCESS',
      status: 'PUBLISHED',
      unread: true,
      title: 'MyScoutee 1.2.3',
      body: 'Signed GitHub Release package.',
      publishedAt: '2026-07-30T09:00:00.000Z',
      expiresAt: null,
      links: [],
      update: {
        version: '1.2.3',
        purpose: 'Signed release',
        releaseNotes: [],
        artifact: {
          downloadUrl:
            'https://github.com/fssrepository/myscoutee-frontend/releases/download/v1.2.3/myscoutee_1.2.3_amd64.deb',
          downloadUrlVerified: true,
          sha256Digest:
            'sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc',
          packageSigningKeyId:
            'pkey_86dfce4288ce436029e7236ac60b0604',
          signature:
            'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==',
          signatureVerified: true,
          sizeBytes: 18_874_368,
          compatibility: 'v1.0.0 – v2.0.0'
        }
      }
    }]
  };
}

function operatorConfiguration(): OperatorConfigurationDto {
  return {
    capability: 'AVAILABLE',
    unavailableReason: null,
    adminEmails: [],
    privacyContact: {
      configured: true,
      dataControllerName: 'Example Operator s.r.o.',
      privacyContactEmail: 'privacy@example.test'
    },
    socialLinks: [],
    branding: {
      productName: 'MyScoutee',
      homeLabel: 'Community',
      logoUrl: 'assets/logo/heart.webp',
      logoCharacterIndex: null,

      revision: 1
    },
    payment: {
      availableProviders: [
        {
          id: 'stripe',
          label: 'Stripe',
          logoUrl: 'assets/payment-providers/stripe.svg',
          logoAlt: 'Stripe',
          palette: 'violet'
        },
        {
          id: 'barion',
          label: 'Barion',
          logoUrl: 'assets/payment-providers/barion.svg',
          logoAlt: 'Barion',
          palette: 'blue'
        }
      ],
      providerId: null,
      publicBaseUrl: null,
      merchantAccount: null,
      credentialConfigured: false,
      credentialMask: null
    },
    firebase: {
      projectId: 'myscoutee',
      authenticationCredentialConfigured: false,
      messagingCredentialConfigured: false,
      publicConfiguration: {
        revision: 0,
        apiKey: '',
        authDomain: '',
        projectId: 'myscoutee',
        storageBucket: '',
        messagingSenderId: '',
        appId: '',
        measurementId: null,
        vapidKey: null
      },
      active: false,
      readyToActivate: false,
      authenticationTestedAt: null,
      messagingTestedAt: null,
      activatedAt: null
    },
    updatedAt: '2026-07-28T18:00:00.000Z'
  };
}

function operatorConfigurationDraft(
  providerId: string | null
): OperatorConfigurationSaveRequestDto {
  return {
    adminEmails: [],
    privacyContact: {
      dataControllerName: 'Example Operator s.r.o.',
      privacyContactEmail: 'privacy@example.test'
    },
    socialLinks: [],
    branding: {
      productName: 'MyScoutee',
      logoUrl: 'assets/logo/heart.webp',
      logoCharacterIndex: null,

    },
    payment: {
      providerId,
      publicBaseUrl: providerId
        ? 'https://community.example.test'
        : '',
      merchantAccount: providerId === 'barion'
        ? 'merchant@example.test'
        : '',
      credential: ''
    },
    firebase: {
      projectId: 'myscoutee',
      apiKey: '',
      authDomain: '',
      storageBucket: '',
      messagingSenderId: '',
      appId: '',
      measurementId: '',
      vapidKey: '',
      authenticationCredential: '',
      messagingCredential: ''
    }
  };
}
