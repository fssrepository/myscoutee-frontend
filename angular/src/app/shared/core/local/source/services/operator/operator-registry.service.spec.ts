import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';

import { RouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/route-delay.service';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import { APP_INDEXED_DB_KEYS } from '../../../../common/product-storage';
import { SeedOperatorRegistryRepository } from '../../../seed/repositories/operator/operator-registry-seed.repository';
import { LocalOperatorRegistryRepository } from '../../repositories/operator/operator-registry.repository';
import { LocalOperatorRegistryService } from './operator-registry.service';

describe('LocalOperatorRegistryService', () => {
  let memoryDb: WorkspaceLocalMemoryDb;
  let waitForRouteDelay: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    TestBed.configureTestingModule({});
    memoryDb = TestBed.inject(WorkspaceLocalMemoryDb);
    await memoryDb.resetStorage();
    waitForRouteDelay = vi.spyOn(
      TestBed.inject(RouteDelayService),
      'waitForRouteDelay'
    ).mockResolvedValue();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  async function seedRegistry() {
    const seed = TestBed.inject(SeedOperatorRegistryRepository);
    const context = await seed.prepareBootstrap();
    await seed.seedUsers(context);
    await seed.seedRegistry(context);
  }

  it('hydrates the local workspace claim from the same registry read', async () => {
    await seedRegistry();
    const service = TestBed.inject(LocalOperatorRegistryService);
    const initial = await service.loadStatus(true);
    expect(waitForRouteDelay).toHaveBeenCalledOnce();
    expect(initial.claimOverview).toEqual(await service.loadClaimStatus());
  });

  it('hydrates once and keeps the seeded ledger, audit, leaderboard, and mutations coherent', async () => {
    const diskReadSpy = vi.spyOn(memoryDb, 'readIndexedDbTableEntry');
    const diskWriteSpy = vi.spyOn(memoryDb, 'writeIndexedDbTableEntry');
    await seedRegistry();

    const repository = TestBed.inject(LocalOperatorRegistryRepository);
    const service = TestBed.inject(LocalOperatorRegistryService);
    const initial = await service.loadStatus();
    expect(initial.claimOverview).toBeUndefined();
    const registered = await service.register({
      registryBaseUrl: 'https://registry.myscoutee.invalid',
      expectedRegistryScope: 'demo:primary'
    });
    const deploymentCode = registered.status.enrollment?.deploymentCode ?? '';
    const explicitClaim = await service.claimShare({
      legalName: 'Demo Operator s.r.o.',
      registrationNumber: '51 234 567',
      jurisdiction: 'Slovakia',
      registeredAddress: 'Main Street 1, Bratislava',
      website: 'https://operator.example.test',
      verificationContactName: 'Demo Operator',
      verificationContactRole: 'Managing director',
      verificationContactEmail: 'operator@example.test',
      authorityAttested: true
    });
    const ledgerBeforeGrouping = (await repository.read())?.ledger;
    const community = await service.loadCommunityStatus();
    const revenue = await service.loadRevenue();
    const leaderboard = await service.leaderboardPage({
      page: 0,
      pageSize: 20,
      sort: 'share',
      direction: 'desc'
    });
    const groupedOperator = leaderboard.items.find(
      item => item.group === 'CLAIMED' && item.deploymentCount === 2
    );
    const firstDeploymentPage = await service.leaderboardDeploymentPage(
      groupedOperator?.operatorGroupId ?? '',
      {
        page: 0,
        pageSize: 1
      }
    );
    const secondDeploymentPage = await service.leaderboardDeploymentPage(
      groupedOperator?.operatorGroupId ?? '',
      {
        page: 1,
        pageSize: 1,
        cursor: firstDeploymentPage.nextCursor
      }
    );
    const cached = await repository.read();

    expect(initial.lifecycle).toBe('UNCONFIGURED');
    expect(initial.registryOptions).toHaveLength(3);
    expect(registered.status.lifecycle).toBe('REGISTERED');
    expect(registered.leaderboardEntry?.id).toBe(deploymentCode);
    expect(registered.leaderboardUpserts).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: deploymentCode, group: 'UNCLAIMED' })
    ]));
    expect(registered.leaderboardTotalDelta).toBe(1);
    expect(explicitClaim.status.claimed).toBe(true);
    expect(explicitClaim.status.verificationStatus).toBe('PENDING_REVIEW');
    expect(explicitClaim.status.claimedAt).toBe(
      explicitClaim.status.verificationSubmittedAt
    );
    expect(explicitClaim.status.claimantName).toBe('Demo Operator s.r.o.');
    expect(explicitClaim.submission).toEqual({
      legalName: 'Demo Operator s.r.o.',
      registrationNumber: '51 234 567',
      jurisdiction: 'Slovakia',
      registeredAddress: 'Main Street 1, Bratislava',
      website: 'https://operator.example.test/',
      verificationContactName: 'Demo Operator',
      verificationContactRole: 'Managing director',
      verificationContactEmail: 'operator@example.test',
      authorityAttested: true
    });
    expect(explicitClaim.leaderboardEntry).toEqual(expect.objectContaining({
      group: 'CLAIMED',
      claimantName: 'Demo Operator s.r.o.',
      claimVerificationStatus: 'PENDING_REVIEW'
    }));
    expect(explicitClaim.leaderboardUpserts).toEqual(expect.arrayContaining([
      expect.objectContaining({
        group: 'CLAIMED',
        claimantName: 'Demo Operator s.r.o.'
      })
    ]));
    expect(explicitClaim.removedLeaderboardEntryIds).toEqual([deploymentCode]);
    expect(explicitClaim.leaderboardTotalDelta).toBe(0);
    expect(cached?.ledger).toEqual(ledgerBeforeGrouping);
    expect(cached?.ledger.find(item => item.id === deploymentCode)).toEqual(
      expect.objectContaining({
        claimed: true,
        claimantUserId: 'operator-demo-dev',
        claimantName: 'Demo Operator s.r.o.'
      })
    );
    expect(cached?.claimVerificationRequest).toEqual({
      legalName: 'Demo Operator s.r.o.',
      registrationNumber: '51 234 567',
      jurisdiction: 'Slovakia',
      registeredAddress: 'Main Street 1, Bratislava',
      website: 'https://operator.example.test/',
      verificationContactName: 'Demo Operator',
      verificationContactRole: 'Managing director',
      verificationContactEmail: 'operator@example.test',
      authorityAttested: true
    });
    expect(cached?.leaderboard.find(
      item => item.operatorGroupId === explicitClaim.status.operatorGroupId
    )).toEqual(expect.objectContaining({
      group: 'CLAIMED',
      claimantName: 'Demo Operator s.r.o.'
    }));
    expect(leaderboard.items.find(
      item => item.operatorGroupId === explicitClaim.status.operatorGroupId
    )).toEqual(expect.objectContaining({
      claimVerificationStatus: 'PENDING_REVIEW'
    }));
    expect(cached?.auditHistory.map(item => item.kind)).toEqual(
      expect.arrayContaining(['SEED', 'REGISTER', 'CLAIM'])
    );
    expect(community.providers).toEqual([
      expect.objectContaining({
        id: 'discord',
        purpose: 'operator.community.provider.discord.purpose',
        configured: false,
        available: true
      }),
      expect.objectContaining({
        id: 'discourse',
        purpose: 'operator.community.provider.discourse.purpose',
        configured: false,
        available: true
      })
    ]);
    expect(revenue).toEqual(expect.objectContaining({
      rulesetVersion: 'net-captured-revenue-v1',
      commissionRateBasisPoints: 500,
      currencies: [
        expect.objectContaining({
          currencyCode: 'USD',
          fractionDigits: 2,
          netPaymentMinor: 49_800,
          estimatedCommissionMinor: 2_490
        })
      ]
    }));
    expect(leaderboard.items[0]).toEqual(expect.objectContaining({
      group: 'FOUNDER',
      verifiedWeight: 100_000
    }));
    expect([
      ...firstDeploymentPage.items,
      ...secondDeploymentPage.items
    ]).toEqual([
      expect.objectContaining({
        groupId: groupedOperator?.operatorGroupId,
        eligibilityStatus: 'ACTIVE',
        membershipState: 'owner'
      }),
      expect.objectContaining({
        groupId: groupedOperator?.operatorGroupId,
        eligibilityStatus: 'ACTIVE',
        membershipState: 'linked'
      })
    ]);
    expect(firstDeploymentPage.nextCursor).toMatch(
      /^operator-deployments:/
    );
    expect(secondDeploymentPage.nextCursor).toBeNull();

    expect(diskReadSpy.mock.calls.filter(
      ([key]: [string]) => key === APP_INDEXED_DB_KEYS.operatorRegistry
    )).toHaveLength(1);
    expect(diskWriteSpy.mock.calls.filter(
      ([key]: [string, unknown]) => key === APP_INDEXED_DB_KEYS.operatorRegistry
    )).toHaveLength(4);
    expect(waitForRouteDelay).toHaveBeenCalledTimes(8);
    expect(waitForRouteDelay).toHaveBeenCalledWith(
      expect.stringMatching(/^\/operator\//),
      undefined,
      'operator.request.aborted'
    );
  });

  it('keeps explicit local fallback revenue delivery dormant and write-free', async () => {
    await seedRegistry();
    const repository = TestBed.inject(LocalOperatorRegistryRepository);
    const service = TestBed.inject(LocalOperatorRegistryService);
    const before = await repository.read();

    const synchronization = await service.synchronizeRevenue();
    const reports = await service.revenueReportPage({
      page: 0,
      pageSize: 5,
      filters: { status: 'BLOCKED' }
    });
    const after = await repository.read();

    expect(synchronization).toEqual(expect.objectContaining({
      state: 'DORMANT',
      code: 'LOCAL_FALLBACK',
      materialized: 0,
      submitted: 0,
      accepted: 0,
      pending: 0,
      blocked: 0
    }));
    expect(reports).toEqual({ items: [], total: 0 });
    expect(after).toEqual(before);
  });

  it('cursor-pages deterministic settlement history with the protocol valuation formula', async () => {
    await seedRegistry();
    const service = TestBed.inject(LocalOperatorRegistryService);

    const first = await service.settlementPage({
      page: 0,
      pageSize: 2,
      filters: { includeSuperseded: false }
    });
    const second = await service.settlementPage({
      page: 1,
      pageSize: 2,
      cursor: first.nextCursor,
      filters: { includeSuperseded: false }
    });
    const eur = await service.settlementPage({
      page: 0,
      pageSize: 5,
      filters: {
        currencyCode: 'EUR',
        includeSuperseded: true
      }
    });

    expect(first.items).toHaveLength(2);
    expect(first.nextCursor).toMatch(/^operator-settlement:/);
    expect(second.items[0]?.period <= first.items.at(-1)!.period).toBe(true);
    expect(eur.items.map(item => item.revision)).toEqual([1, 2, 1]);
    expect(eur.items[1]).toEqual(expect.objectContaining({
      shareNumerator: '277',
      shareDenominator: '5000',
      priorGrowthBasisPoints: 800,
      recentGrowthBasisPoints: 1_851,
      accelerationBasisPoints: 1_051,
      valuationAdjustmentBasisPoints: 724,
      effectiveValuationMultiplierBasisPoints: 32_172,
      ttmNetworkCommissionPoolMinor: 52_500,
      indicativeNetworkValueMinor: 3_378_060,
      networkPoolAllocationMinor: 2_908,
      indicativeValueAllocationMinor: 187_144,
      valuationIsNonBinding: true
    }));
  });

  it('keeps explicit local fallback QMAU delivery dormant and write-free', async () => {
    await seedRegistry();
    const repository = TestBed.inject(LocalOperatorRegistryRepository);
    const service = TestBed.inject(LocalOperatorRegistryService);
    const before = await repository.read();

    const synchronization = await service.synchronizeMeasurements();
    const reports = await service.measurementReportPage({
      page: 0,
      pageSize: 4,
      filters: { status: 'BLOCKED' }
    });
    const after = await repository.read();

    expect(synchronization).toEqual(expect.objectContaining({
      state: 'DORMANT',
      code: 'LOCAL_FALLBACK',
      materialized: 0,
      submitted: 0,
      accepted: 0,
      pending: 0,
      blocked: 0
    }));
    expect(reports).toEqual({ items: [], total: 0 });
    expect(after).toEqual(before);
  });

  it('withdraws the current claim when the registered deployment is disabled', async () => {
    await seedRegistry();

    const repository = TestBed.inject(LocalOperatorRegistryRepository);
    const service = TestBed.inject(LocalOperatorRegistryService);
    const registration = await service.register({
      registryBaseUrl: 'https://registry.myscoutee.invalid',
      expectedRegistryScope: 'demo:primary'
    });
    const deploymentCode = registration.status.enrollment?.deploymentCode ?? '';
    const claim = await service.claimShare({
      legalName: 'Disabled Demo Operator s.r.o.',
      registrationNumber: '51 234 567',
      jurisdiction: 'Slovakia',
      registeredAddress: 'Main Street 1, Bratislava',
      website: 'https://operator.example.test',
      verificationContactName: 'Demo Operator',
      verificationContactRole: 'Managing director',
      verificationContactEmail: 'operator@example.test',
      authorityAttested: true
    });
    const claimedRowId = claim.leaderboardEntry?.id ?? '';

    const mutation = await service.disconnect();
    const overview = await service.loadClaimStatus();
    const stored = await repository.read();

    expect(mutation.status).toEqual(expect.objectContaining({
      lifecycle: 'DISABLED',
      enabled: false
    }));
    expect(mutation.leaderboardEntry).toBeNull();
    expect(mutation.leaderboardUpserts).not.toEqual([]);
    expect(mutation.removedLeaderboardEntryIds).toContain(claimedRowId);
    expect(mutation.leaderboardTotalDelta).toBe(-1);
    expect(overview).toEqual(expect.objectContaining({
      status: expect.objectContaining({
        claimed: false,
        operatorGroupId: null,
        verificationStatus: 'WITHDRAWN'
      }),
      submission: null
    }));
    expect(stored?.ledger.find(item => item.nodeId === deploymentCode))
      .toEqual(expect.objectContaining({
        active: false,
        claimed: false,
        claimantUserId: null,
        claimantName: null,
        claimedAt: null
      }));
    expect(stored?.groupLinks.some(link => link.nodeId === deploymentCode))
      .toBe(false);
    expect(stored?.leaderboard.some(item =>
      item.nodeId === deploymentCode
      || item.id === claimedRowId
    )).toBe(false);
    expect(stored?.claimVerificationRequest).toBeNull();
    expect(stored?.auditHistory.at(-1)).toEqual(expect.objectContaining({
      kind: 'DISCONNECT',
      detail: 'Registry deployment deactivated and claim withdrawn.'
    }));
  });

  it('submits an unclaimed client-code claim with provisional leaderboard grouping', async () => {
    await seedRegistry();

    const repository = TestBed.inject(LocalOperatorRegistryRepository);
    const service = TestBed.inject(LocalOperatorRegistryService);
    const registration = await service.register({
      registryBaseUrl: 'https://registry.myscoutee.invalid',
      expectedRegistryScope: 'demo:primary'
    });
    const deploymentCode = registration.status.enrollment?.deploymentCode ?? '';
    const before = await repository.read();
    expect(before).not.toBeNull();
    await repository.write({
      ...before!,
      groupingTokens: [{
        token: 'temporary-client-code',
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        redeemedAt: null,
        operatorGroupId: 'operator-group-campus'
      }]
    });

    const claimMutation = await service.linkOperatorGroup({
      clientToken: 'temporary-client-code'
    });
    const claim = claimMutation.status;
    const after = await repository.read();

    expect(claim).toEqual(expect.objectContaining({
      claimed: true,
      operatorGroupId: 'operator-group-campus',
      verificationStatus: 'PENDING_REVIEW'
    }));
    expect(claim.claimedAt).toBe(claim.verificationSubmittedAt);
    expect(claim.sharePercent).toBeGreaterThan(0);
    expect(claimMutation.leaderboardEntry).toEqual(expect.objectContaining({
      group: 'CLAIMED',
      operatorGroupId: 'operator-group-campus',
      deploymentCount: 3,
      claimVerificationStatus: 'PENDING_REVIEW'
    }));
    expect(claimMutation.leaderboardUpserts).toEqual(expect.arrayContaining([
      expect.objectContaining({
        group: 'CLAIMED',
        operatorGroupId: 'operator-group-campus',
        deploymentCount: 3
      })
    ]));
    expect(claimMutation.removedLeaderboardEntryIds).toEqual([deploymentCode]);
    expect(claimMutation.leaderboardTotalDelta).toBe(-1);
    expect(after?.ledger.find(item => item.nodeId === deploymentCode))
      .toEqual(expect.objectContaining({
        claimed: true,
        claimantUserId: 'operator-campus'
      }));
    expect(after?.groupLinks).toEqual(expect.arrayContaining([
      expect.objectContaining({
        nodeId: deploymentCode,
        operatorGroupId: 'operator-group-campus'
      })
    ]));
    const claimedGroup = after?.leaderboard.find(
      item => item.group === 'CLAIMED'
        && item.operatorGroupId === 'operator-group-campus'
    );
    expect(claimedGroup).toEqual(expect.objectContaining({
      deploymentCount: 3,
      sharePercent: claim.sharePercent,
      claimVerificationStatus: 'PENDING_REVIEW'
    }));
    expect(after?.leaderboard).not.toEqual(before?.leaderboard);
    expect(after?.groupingTokens[0]?.redeemedAt).not.toBeNull();
    expect(after?.auditHistory.at(-1)).toEqual(expect.objectContaining({
      kind: 'CLAIM',
      detail: 'Client code claim submitted for registry review.'
    }));
  });

  it('regroups an already claimed deployment without replacing its verification', async () => {
    await seedRegistry();

    const repository = TestBed.inject(LocalOperatorRegistryRepository);
    const service = TestBed.inject(LocalOperatorRegistryService);
    const registration = await service.register({
      registryBaseUrl: 'https://registry.myscoutee.invalid',
      expectedRegistryScope: 'demo:primary'
    });
    const deploymentCode = registration.status.enrollment?.deploymentCode ?? '';
    await service.claimShare({
      legalName: 'Verified Demo Operator',
      registrationNumber: '51 234 567',
      jurisdiction: 'Slovakia',
      registeredAddress: 'Main Street 1, Bratislava',
      website: 'https://operator.example.test',
      verificationContactName: 'Demo Operator',
      verificationContactRole: 'Managing director',
      verificationContactEmail: 'operator@example.test',
      authorityAttested: true
    });
    const claimed = await repository.read();
    expect(claimed).not.toBeNull();
    await repository.write({
      ...claimed!,
      claimStatus: {
        ...claimed!.claimStatus,
        verificationStatus: 'APPROVED'
      },
      groupingTokens: [{
        token: 'approved-client-code',
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        redeemedAt: null,
        operatorGroupId: 'operator-group-campus'
      }]
    });
    const beforeRegroup = await repository.read();

    const regroupedMutation = await service.linkOperatorGroup({
      clientToken: 'approved-client-code'
    });
    const regrouped = regroupedMutation.status;
    const afterRegroup = await repository.read();

    expect(regrouped).toEqual(expect.objectContaining({
      claimed: true,
      claimantName: 'Verified Demo Operator',
      operatorGroupId: 'operator-group-campus',
      verificationStatus: 'APPROVED'
    }));
    expect(regroupedMutation.leaderboardEntry).toEqual(expect.objectContaining({
      group: 'CLAIMED',
      operatorGroupId: 'operator-group-campus',
      deploymentCount: 3
    }));
    expect(regroupedMutation.leaderboardUpserts).toEqual(expect.arrayContaining([
      expect.objectContaining({
        group: 'CLAIMED',
        operatorGroupId: 'operator-group-campus',
        deploymentCount: 3
      })
    ]));
    expect(regroupedMutation.removedLeaderboardEntryIds).toEqual([
      `claimed-group:${beforeRegroup?.claimStatus.operatorGroupId}`
    ]);
    expect(regroupedMutation.leaderboardTotalDelta).toBe(-1);
    expect(afterRegroup?.ledger).toEqual(beforeRegroup?.ledger);
    expect(afterRegroup?.groupLinks).toEqual(expect.arrayContaining([
      expect.objectContaining({
        nodeId: deploymentCode,
        operatorGroupId: 'operator-group-campus'
      })
    ]));
    expect(afterRegroup?.leaderboard.find(
      item => item.group === 'CLAIMED'
        && item.operatorGroupId === 'operator-group-campus'
    )).toEqual(expect.objectContaining({
      deploymentCount: 3,
      sharePercent: regrouped.sharePercent
    }));
    expect(afterRegroup?.auditHistory.at(-1)).toEqual(expect.objectContaining({
      kind: 'GROUP_LINK',
      detail: 'Claimed deployment linked to an operator group.'
    }));

    await repository.write({
      ...afterRegroup!,
      groupingTokens: [{
        token: 'same-group-client-code',
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        redeemedAt: null,
        operatorGroupId: 'operator-group-campus'
      }]
    });

    const sameGroupMutation = await service.linkOperatorGroup({
      clientToken: 'same-group-client-code'
    });
    const afterSameGroup = await repository.read();

    expect(sameGroupMutation.leaderboardUpserts).toEqual([]);
    expect(sameGroupMutation.removedLeaderboardEntryIds).toEqual([]);
    expect(sameGroupMutation.leaderboardTotalDelta).toBe(0);
    expect(afterSameGroup?.groupingTokens[0]?.redeemedAt).not.toBeNull();
    expect(afterSameGroup?.auditHistory.at(-1)).toEqual(expect.objectContaining({
      kind: 'GROUP_LINK',
      detail: 'Temporary client code redeemed by an already linked deployment.'
    }));
  });

  it('does not manufacture replacement workspace data when the seed is absent', async () => {
    const diskWriteSpy = vi.spyOn(memoryDb, 'writeIndexedDbTableEntry');
    const service = TestBed.inject(LocalOperatorRegistryService);

    await expect(service.loadStatus()).rejects.toThrow(
      'operator.workspace.error.unavailable'
    );

    expect(diskWriteSpy.mock.calls.some(
      ([key]: [string, unknown]) => key === APP_INDEXED_DB_KEYS.operatorRegistry
    )).toBe(false);
  });

  it('streams update phases from the service and exposes seeded release metadata', async () => {
    const diskWriteSpy = vi.spyOn(memoryDb, 'writeIndexedDbTableEntry');
    await seedRegistry();
    const service = TestBed.inject(LocalOperatorRegistryService);
    const phases: string[] = [];

    const initial = await service.loadDeploymentUpdate();
    const updated = await service.applyDeploymentUpdate(progress => {
      phases.push(progress.phase);
    });
    const community = await service.loadCommunityStatus();

    expect(initial.updateAvailable).toBe(true);
    expect(initial.progress).toEqual(expect.objectContaining({
      phase: 'IDLE',
      bytesTotal: 18_874_368
    }));
    expect(phases).toEqual([
      'CHECKING',
      'DOWNLOADING',
      'DOWNLOADING',
      'DOWNLOADING',
      'DOWNLOADING',
      'VERIFYING',
      'INSTALLING',
      'COMPLETED'
    ]);
    expect(updated).toEqual(expect.objectContaining({
      currentVersion: '1.1.0',
      updateAvailable: false,
      progress: expect.objectContaining({
        phase: 'COMPLETED',
        bytesDownloaded: 18_874_368,
        percent: 100
      })
    }));
    expect(community.announcements).toEqual(expect.arrayContaining([
      expect.objectContaining({
        kind: 'UPDATE',
        status: 'PUBLISHED',
        unread: true,
        update: expect.objectContaining({
          version: '1.1.0',
          artifact: expect.objectContaining({
            downloadUrl: 'https://github.com/fssrepository/myscoutee-frontend/releases/download/v1.1.0/myscoutee_1.1.0_amd64.deb',
            downloadUrlVerified: true,
            sizeBytes: 18_874_368
          })
        })
      }),
      expect.objectContaining({
        kind: 'MAINTENANCE',
        status: 'PUBLISHED'
      })
    ]));
    expect(diskWriteSpy.mock.calls.filter(
      ([key]: [string, unknown]) => key === APP_INDEXED_DB_KEYS.operatorRegistry
    )).toHaveLength(9);
  });

  it('persists deployment branding and write-only integration registration in Explore', async () => {
    await seedRegistry();
    const service = TestBed.inject(LocalOperatorRegistryService);

    const initial = await service.loadConfiguration();
    expect(initial.payment.availableProviders).toEqual([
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
    ]);
    const request: Parameters<typeof service.saveConfiguration>[0] = {
      adminEmails: ['operator@example.test'],
      privacyContact: {
        dataControllerName: '  Example Explore Operator  ',
        privacyContactEmail: ' Privacy@Explore.Example.test '
      },
      socialLinks: [{
        provider: 'community',
        label: 'Community',
        url: 'https://community.example.test/',
        icon: 'forum',
        handle: '@community'
      }],
      branding: {
        productName: 'Community Hub',
        logoUrl: '',
        logoCharacterIndex: -1,

      },
      payment: {
        providerId: 'stripe',
        publicBaseUrl: 'https://community.example.test',
        merchantAccount: '',
        credential: 'stripe-explore-secret'
      },
      firebase: {
        projectId: 'community-hub-explore',
        apiKey: 'browser-api-key',
        authDomain: 'community-hub-explore.firebaseapp.com',
        storageBucket: 'community-hub-explore.firebasestorage.app',
        messagingSenderId: '123456789',
        appId: '1:123456789:web:explore',
        measurementId: '',
        vapidKey: 'public-vapid-key',
        authenticationCredential: 'firebase-auth-secret',
        messagingCredential: 'firebase-messaging-secret'
      }
    };
    const saved = await service.saveConfiguration(request);
    const authentication = await service.testConfiguration({
      kind: 'FIREBASE_AUTHENTICATION'
    });
    const messaging = await service.testConfiguration({
      kind: 'FIREBASE_MESSAGING',
      destinationToken: 'explore-test-device',
      browserReadinessToken: 'browser-generated-token',
      browserConfigurationRevision:
        saved.firebase.publicConfiguration.revision,
      browserAppId: saved.firebase.publicConfiguration.appId
    });
    const persisted = await service.loadConfiguration();
    const activated = await service.activateFirebase();

    expect(initial.firebase.authenticationCredentialConfigured).toBe(false);
    expect(saved).toEqual(expect.objectContaining({
      privacyContact: {
        configured: true,
        dataControllerName: 'Example Explore Operator',
        privacyContactEmail: 'privacy@explore.example.test'
      },
      branding: expect.objectContaining({
        productName: 'Community Hub',
        homeLabel: initial.branding.homeLabel,
        logoUrl: '',
        logoCharacterIndex: -1,

        revision: 1
      }),
      payment: expect.objectContaining({
        providerId: 'stripe',
        publicBaseUrl: 'https://community.example.test',
        merchantAccount: null,
        credentialConfigured: true,
        credentialMask: '••••cret'
      }),
      firebase: expect.objectContaining({
        projectId: 'community-hub-explore',
        authenticationCredentialConfigured: true,
        messagingCredentialConfigured: true
      })
    }));
    expect(authentication.success).toBe(true);
    expect(messaging.success).toBe(true);
    expect(persisted.firebase.readyToActivate).toBe(true);
    expect(persisted.firebase.active).toBe(false);
    expect(activated.firebase.active).toBe(true);
    const payment = { ...request.payment, credential: '', exchangeRateUrl: 'https://rates.example.test' };
    const reused = await service.saveConfiguration({ ...request, payment });
    expect(reused.payment).toMatchObject({ credentialConfigured: true, credentialMask: '••••cret' });
    await expect(
      service.saveConfiguration({ ...request, payment: { ...payment, providerId: 'barion' } })
    ).rejects.toThrow('merchant.account.required');
    for (const providerId of ['barion', 'unknown', null]) {
      const updated = await service.saveConfiguration({
        ...request,
        payment: {
          ...payment,
          providerId,
          merchantAccount: 'payment@example.test',
          credential: undefined!
        }
      });
      expect(updated.payment).toMatchObject({
        providerId: providerId === 'barion' ? 'barion' : null,
        credentialConfigured: false,
        credentialMask: null
      });
    }
    expect(JSON.stringify(await TestBed.inject(LocalOperatorRegistryRepository).read())).not.toContain(
      'stripe-explore-secret'
    );
    expect(JSON.stringify(await TestBed.inject(LocalOperatorRegistryRepository).read())).not.toContain(
      'firebase-auth-secret'
    );
    expect(waitForRouteDelay).toHaveBeenCalledWith(
      expect.stringMatching(/^\/operator\//),
      undefined,
      'operator.request.aborted'
    );
  });

  const baseUrl = 'https://registry.myscoutee.invalid';
  const registration = { registryBaseUrl: baseUrl, expectedRegistryScope: 'demo:primary' };
  const submission = {
    legalName: 'Demo Operator',
    registrationNumber: '123',
    jurisdiction: 'UK',
    registeredAddress: 'Main Street',
    website: 'http://operator.example.test',
    verificationContactName: 'Operator',
    verificationContactRole: 'Director',
    verificationContactEmail: 'demo@example.test',
    authorityAttested: true
  };

  async function seededRegistry() {
    await seedRegistry();
    const service = TestBed.inject(LocalOperatorRegistryService);
    const repository = TestBed.inject(LocalOperatorRegistryRepository);
    const stored = (await repository.read())!;
    return { service, repository, stored };
  }

  it('uses the catalog scope and rejects invalid candidates before writing', async () => {
    const { service, repository, stored } = await seededRegistry();
    await expect(service.register({ registryBaseUrl: baseUrl, expectedRegistryScope: '?' })).rejects.toThrow('scope.invalid');
    await expect(service.register({ registryBaseUrl: 'https://unknown.example.test' })).rejects.toThrow('scope.required');
    const registryOptions = [{ ...stored.status.registryOptions![0], baseUrl: 'bad' },
      { ...stored.status.registryOptions![0], baseUrl, registryScope: 'demo:primary' }];
    await repository.write({ ...stored, status: { ...stored.status, registryOptions } });
    const registration = await service.register({ registryBaseUrl: baseUrl });
    expect(registration.status.selection?.registryScope).toBe('demo:primary');
    expect(registration.status.registryOptions?.map(row => row.selected)).toEqual([false, true]);
  });

  it('rejects unavailable report actions and missing group identifiers', async () => {
    const { service } = await seededRegistry();
    await expect(service.requeueMeasurementReport('unknown')).rejects.toThrow(
      'measurements.report.requeue.unavailable'
    );
    await expect(service.requeueRevenueReport('unknown')).rejects.toThrow(
      'revenue.delivery.requeue.unavailable'
    );
    await expect(service.leaderboardDeploymentPage(' ', { page: 0, pageSize: 1 })).rejects.toThrow(
      'group.invalid'
    );
  });

  it('requires an active approved group and prevents replay of a redeemed code', async () => {
    const { service, repository } = await seededRegistry();
    await expect(service.claimShare(submission)).rejects.toThrow('registration.required');
    await expect(service.linkOperatorGroup({ clientToken: 'x' })).rejects.toThrow('registration.required');
    await expect(service.issueGroupingToken()).rejects.toThrow('claim.required');
    await service.register(registration);
    await expect(service.linkOperatorGroup({ clientToken: 'x' })).rejects.toThrow('token.invalid');
    await expect(service.claimShare({ website: submission.website } as typeof submission)).rejects.toThrow(
      'verification.error.required'
    );
    const submitted = await service.claimShare(submission);
    expect(submitted.submission?.website).toBe('https://operator.example.test/');
    const current = (await repository.read())!;
    const write = vi.spyOn(repository, 'write');
    expect((await service.claimShare(submission)).status).toEqual(submitted.status);
    expect(write).not.toHaveBeenCalled();
    const valid = {
      ...current.claimStatus,
      claimed: true,
      eligibilityStatus: 'ACTIVE' as const,
      verificationStatus: 'APPROVED' as const
    };
    for (const overrides of [
      { operatorGroupId: null },
      { verificationStatus: 'PENDING_REVIEW' },
      { eligibilityStatus: 'INACTIVE' }
    ] as const) {
      await repository.write({ ...current, claimStatus: { ...valid, ...overrides } });
      await expect(service.issueGroupingToken()).rejects.toThrow('claim.required');
    }
    await repository.write({ ...current, claimStatus: valid });
    const first = await service.issueGroupingToken();
    const second = await service.issueGroupingToken();
    expect(second.clientToken).not.toBe(first.clientToken);
    const linked = await service.linkOperatorGroup(first);
    expect(linked.status.operatorGroupId).toBe(valid.operatorGroupId);
    await expect(service.linkOperatorGroup(first)).rejects.toThrow('token.invalid');
    expect((await service.linkOperatorGroup(second)).status).toEqual(linked.status);
  });

  it('creates a new node in an empty ledger and preserves the group on repeat registration', async () => {
    const { service, repository, stored } = await seededRegistry();
    await repository.write({
      ...stored,
      status: { ...stored.status, registryOptions: undefined },
      ledger: [],
      leaderboard: [],
      groupLinks: []
    });
    const first = await service.register(registration);
    expect(first.created).toBe(true);
    expect(first.status.registryOptions).toEqual([]);
    const claim = await service.claimShare(submission);
    const second = await service.register(registration);
    expect(second.created).toBe(false);
    expect(second.leaderboardEntry?.operatorGroupId).toBe(claim.status.operatorGroupId);
    const updated = (await repository.read())!;
    expect(updated.ledger).toHaveLength(1);
    expect(updated.groupLinks[0].operatorGroupId).toBe(claim.status.operatorGroupId);
    expect(updated.ledger[0].eligibilityStatus).toBe(claim.status.eligibilityStatus);
    const other = { ...updated.ledger[0], id: 'other', nodeId: 'other' };
    await repository.write({
      ...updated,
      ledger: [...updated.ledger, other],
      groupLinks: [...updated.groupLinks, { ...updated.groupLinks[0], nodeId: other.nodeId }]
    });
    const combined = await service.register(registration);
    expect(combined.leaderboardEntry).toBeNull();
    expect((await repository.read())?.leaderboard[0].deploymentCount).toBe(2);
  });

  it('does not withdraw a non-existent claim or resubmit a pending review', async () => {
    const { service, repository, stored } = await seededRegistry();
    await repository.write({
      ...stored,
      claimStatus: {
        ...stored.claimStatus,
        claimed: false,
        verificationStatus: 'NOT_SUBMITTED',
        operatorGroupId: null
      }
    });
    expect((await service.disconnect()).leaderboardEntry).toBeNull();
    expect((await service.loadClaimStatus()).status.verificationStatus).toBe('NOT_SUBMITTED');
    for (const operatorGroupId of [null, 'missing']) {
      const claimStatus = {
        ...stored.claimStatus,
        claimed: false,
        operatorGroupId,
        verificationStatus: 'PENDING_REVIEW' as const
      };
      await repository.write({ ...stored, claimStatus });
      const result = await service.claimShare(submission);
      expect(result.status).toEqual(claimStatus);
      expect(result.leaderboardEntry).toBeNull();
    }
  });

  it('rejects invalid client code dates and falls back to local identity when the target group has no claimant', async () => {
    const { service, repository } = await seededRegistry();
    await service.register(registration);
    const current = (await repository.read())!;
    const groupingTokens = ['bad', '2000-01-01', '2100-01-01'].map(expiresAt => ({
      expiresAt,
      token: expiresAt,
      operatorGroupId: 'empty-group',
      redeemedAt: null
    }));
    await repository.write({ ...current, groupingTokens });
    for (const clientToken of ['bad', '2000-01-01']) {
      await expect(service.linkOperatorGroup({ clientToken })).rejects.toThrow('token.invalid');
    }
    const result = await service.linkOperatorGroup({ clientToken: '2100-01-01' });
    expect(result.status.claimantName).toBe(current.claimIdentity.claimantName);
    expect(result.status.claimantUserId).toBe(current.claimIdentity.claimantUserId);
    expect(result.status.legalName).toBeNull();
    expect((await repository.read())?.groupingTokens[0].redeemedAt).toBeNull();
    await repository.write({ ...current, groupingTokens, ledger: [] });
    expect((await service.linkOperatorGroup({ clientToken: '2100-01-01' })).status.sharePercent).toBe(0);
  });

  it('keeps open-ended period filters inclusive and handles old records without settlements', async () => {
    const { service, repository, stored } = await seededRegistry();
    const query = { page: 0, pageSize: 10 };
    const period = stored.settlements[0].period;
    const ranged = await service.settlementPage({
      ...query,
      filters: { fromPeriod: period, throughPeriod: period }
    });
    expect(ranged.items.length).toBeGreaterThan(0);
    expect(ranged.items.every(row => row.period === period)).toBe(true);
    await repository.write({ ...stored, settlements: undefined! });
    const empty = await service.settlementPage(query);
    expect(empty.items).toEqual([]);
    expect(empty.context?.generatedAtIso).toBe(new Date(0).toISOString());
  });
});
