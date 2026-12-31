import type { OperatorLeaderboardEntryDto } from '../../../../contracts/operator/workspace-operator.interface';
import { SeedOperatorRegistryBuilder } from '../../../seed/builders/operator/operator-registry-seed.builder';
import { LocalOperatorRegistryMapper } from './operator-registry.mapper';

describe('LocalOperatorRegistryMapper', () => {
  it('seeds a demo card provider without replacing an explicit cash-only choice', () => {
    const initial = SeedOperatorRegistryBuilder.buildInitialRecord();
    expect(initial.configuration.payment.providerId).toBe('stripe');
    expect(initial.configuration.payment.credentialConfigured).toBe(true);
    const cashOnly = structuredClone(initial);
    cashOnly.configuration.payment.providerId = null;
    cashOnly.configuration.payment.credentialConfigured = false;
    const restored = LocalOperatorRegistryMapper.toSeedRecord({ registryRecord: cashOnly }, initial);
    expect(restored.configuration.payment.providerId).toBeNull();
    expect(restored.configuration.payment.credentialConfigured).toBe(false);
  });

  it('preserves operator identity while no database theme is exposed', () => {
    const initial = SeedOperatorRegistryBuilder.buildInitialRecord(new Date('2026-08-15T18:50:00.000Z'));
    const customized = structuredClone(initial);
    customized.configuration.branding.productName = 'Community Hub';
    customized.configuration.branding.logoUrl = 'https://example.test/logo.webp';
    const restored = LocalOperatorRegistryMapper.toSeedRecord({registryRecord:customized}, initial);
    expect(restored.configuration.branding.productName).toBe('Community Hub');
    expect(restored.configuration.branding.logoUrl).toBe('https://example.test/logo.webp');
    expect(restored.configuration.branding).not.toHaveProperty('themePreset');
  });

  it('seeds signed release metadata in the canonical package contract', () => {
    const initial = SeedOperatorRegistryBuilder.buildInitialRecord(
      new Date('2026-07-30T09:00:00.000Z')
    );
    const artifact = initial.community.announcements
      .find(announcement => announcement.kind === 'UPDATE')
      ?.update?.artifact;

    expect(artifact?.sha256Digest).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(artifact?.packageSigningKeyId).toMatch(/^pkey_[0-9a-f]{32}$/);
    expect(artifact?.signature).toMatch(/^[A-Za-z0-9+/]{86}==$/);
    const decodedSignature = atob(artifact?.signature ?? '');
    expect(decodedSignature).toHaveLength(64);
    expect(btoa(decodedSignature)).toBe(artifact?.signature);
    expect(artifact?.signatureVerified).toBe(true);
  });

  it('keeps rejected claim weight measured but excludes it from share', () => {
    const entries: OperatorLeaderboardEntryDto[] = [{
      id: 'founder',
      nodeId: null,
      label: 'Founder',
      group: 'FOUNDER',
      verifiedWeight: 100,
      sharePercent: 0,
      claimed: true,
      eligibilityStatus: 'ACTIVE',
      deploymentCount: 1,
      claimVerificationStatus: null
    }, {
      id: 'opg_approved',
      nodeId: null,
      label: 'Approved Operator',
      group: 'CLAIMED',
      verifiedWeight: 300,
      sharePercent: 0,
      claimed: true,
      eligibilityStatus: 'ACTIVE',
      operatorGroupId: 'opg_approved',
      deploymentCount: 1,
      claimVerificationStatus: 'APPROVED'
    }, {
      id: 'opg_pending',
      nodeId: null,
      label: 'Pending Operator',
      group: 'CLAIMED',
      verifiedWeight: 100,
      sharePercent: 0,
      claimed: true,
      eligibilityStatus: 'INACTIVE',
      operatorGroupId: 'opg_pending',
      deploymentCount: 1,
      claimVerificationStatus: 'PENDING_REVIEW'
    }, {
      id: 'opg_rejected',
      nodeId: null,
      label: 'Rejected Operator',
      group: 'CLAIMED',
      verifiedWeight: 600,
      sharePercent: 0,
      claimed: true,
      eligibilityStatus: 'INACTIVE',
      operatorGroupId: 'opg_rejected',
      deploymentCount: 1,
      claimVerificationStatus: 'REJECTED'
    }];

    const recalculated = LocalOperatorRegistryMapper.recalculateLeaderboard(
      entries
    );

    expect(recalculated.find(item => item.id === 'opg_rejected'))
      .toEqual(expect.objectContaining({
        verifiedWeight: 600,
        sharePercent: 0,
        claimVerificationStatus: 'REJECTED'
      }));
    expect(recalculated.find(item => item.id === 'opg_approved')?.sharePercent)
      .toBeGreaterThan(0);
    expect(recalculated.find(item => item.id === 'opg_pending')?.sharePercent)
      .toBeGreaterThan(0);
  });

  it('keeps suspended weight measured while excluding it from the local share pool', () => {
    const recalculated = LocalOperatorRegistryMapper.recalculateLeaderboard([
      {
        id: 'founder',
        nodeId: null,
        label: 'Founder',
        group: 'FOUNDER',
        verifiedWeight: 100,
        sharePercent: 0,
        claimed: true,
        eligibilityStatus: 'ACTIVE'
      },
      {
        id: 'opg_active',
        nodeId: null,
        label: 'Active',
        group: 'CLAIMED',
        verifiedWeight: 300,
        sharePercent: 0,
        claimed: true,
        eligibilityStatus: 'ACTIVE',
        claimVerificationStatus: 'APPROVED'
      },
      {
        id: 'opg_suspended',
        nodeId: null,
        label: 'Suspended',
        group: 'CLAIMED',
        verifiedWeight: 600,
        sharePercent: 0,
        claimed: true,
        eligibilityStatus: 'SUSPENDED',
        claimVerificationStatus: 'APPROVED'
      }
    ]);

    expect(recalculated.find(item => item.id === 'opg_suspended'))
      .toEqual(expect.objectContaining({
        verifiedWeight: 600,
        sharePercent: 0,
        eligibilityStatus: 'SUSPENDED'
      }));
    expect(recalculated.find(item => item.id === 'opg_active')?.sharePercent)
      .toBeGreaterThan(0);
  });

  it('migrates a legacy partially suspended group without inventing a deployment state', () => {
    const initial = SeedOperatorRegistryBuilder.buildInitialRecord(
      new Date('2026-07-29T00:00:00.000Z')
    );
    const legacyEntry: OperatorLeaderboardEntryDto = {
      id: 'legacy-partial-group',
      nodeId: 'legacy-node',
      label: 'Legacy operator',
      group: 'CLAIMED',
      verifiedWeight: 300,
      eligibleWeight: 100,
      sharePercent: 10,
      claimed: true,
      claimantUserId: 'legacy-user',
      claimantName: 'Legacy operator',
      claimantAvatarUrl: null,
      operatorGroupId: 'legacy-group',
      deploymentCount: 2,
      claimVerificationStatus: 'APPROVED',
      eligibilityStatus: 'PARTIALLY_SUSPENDED'
    };
    const migrated = LocalOperatorRegistryMapper.toSeedRecord(
      {
        registryRecord: {
          ...structuredClone(initial),
          ledger: [],
          leaderboard: [legacyEntry]
        }
      },
      initial
    );

    expect(migrated.ledger).toEqual([
      expect.objectContaining({
        id: 'legacy-partial-group',
        eligibilityStatus: 'SUSPENDED'
      })
    ]);
  });


  const mapper = LocalOperatorRegistryMapper;
  type RecordState = ReturnType<typeof SeedOperatorRegistryBuilder.buildInitialRecord>;

  it('hydrates incomplete old records without aliasing the initial workspace', () => {
    const initial = SeedOperatorRegistryBuilder.buildInitialRecord();
    const registryRecord = { status: {}, ledger: [], leaderboard: [] } as unknown as RecordState;
    const hydrated = mapper.toSeedRecord({ registryRecord }, initial);
    expect(hydrated.status.registryOptions).toEqual(initial.status.registryOptions);
    expect(hydrated.ledger.length).toBe(initial.ledger.length);
    expect(hydrated.claimStatus).toEqual(initial.claimStatus);
    expect(hydrated.configuration).toEqual(initial.configuration);
    expect(hydrated.community).toEqual(initial.community);
    expect(hydrated.settlements).toEqual(initial.settlements);
    expect(hydrated.groupingTokens).toEqual([]);
    expect(hydrated.auditHistory).toEqual(initial.auditHistory);
    expect(hydrated.tlsConfiguration).toEqual(initial.tlsConfiguration);
    expect(hydrated.claimIdentity).toEqual(initial.claimIdentity);
    const old = {
      ...registryRecord,
      claimStatus: { ...initial.claimStatus, eligibilityStatus: 'ACTIVE' as const }
    };
    const migrated = mapper.toSeedRecord(
      { registryRecord: old },
      { ...initial, tlsConfiguration: undefined! }
    );
    expect(migrated.tlsConfiguration?.mode).toBe('AUTOMATIC');
    expect(migrated.claimStatus.eligibilityStatus).toBe('ACTIVE');
    expect(hydrated.deploymentUpdate).toEqual(initial.deploymentUpdate);
    expect(hydrated.ledger).not.toBe(initial.ledger);
    expect(hydrated.status.registryOptions).not.toBe(initial.status.registryOptions);
    expect(mapper.seedRecordChanged(null, hydrated)).toBe(true);
    expect(mapper.seedRecordChanged(hydrated, structuredClone(hydrated))).toBe(false);
  });

  it('restores legacy payment and branding settings while refreshing only seed-owned data', () => {
    const initial = SeedOperatorRegistryBuilder.buildInitialRecord();
    const restore = (configuration: object) =>
      mapper.toSeedRecord(
        {
          registryRecord: {
            ...initial,
            configuration,
            community: {},
            claimStatus: { claimed: true, eligibilityStatus: 'SUSPENDED' },
            tlsConfiguration: { mode: 'MANUAL' },
            deploymentUpdate: {}
          } as unknown as RecordState
        },
        initial
      );
    const missing = restore({});
    expect(missing.configuration.branding).toEqual(initial.configuration.branding);
    expect(missing.configuration.payment.providerId).toBe(initial.configuration.payment.providerId);
    expect(missing.configuration.firebase.publicConfiguration).toEqual(
      initial.configuration.firebase.publicConfiguration
    );
    expect(missing.tlsConfiguration).toMatchObject({
      mode: 'MANUAL',
      domain: '',
      contactEmail: '',
      autoRenew: false
    });
    expect(missing.claimStatus).toMatchObject({
      verificationStatus: 'VERIFIED',
      eligibilityStatus: 'SUSPENDED'
    });
    expect(missing.community.providers).toEqual(initial.community.providers);
    const legacy = restore({
      payment: { provider: 'NONE' },
      branding: { landingLabel: 'Demo', icon: 'HEART_PNG' }
    });
    expect(legacy.configuration.payment.providerId).toBeNull();
    expect(legacy.configuration.branding).toMatchObject({
      homeLabel: 'Demo',
      logoUrl: 'assets/logo/heart.png'
    });
    const rates = 'https://rates.example.test';
    const modern = restore({ payment: { provider: 'STRIPE', exchangeRateUrl: rates } });
    expect(modern.configuration.payment).toMatchObject({ providerId: 'stripe', exchangeRateUrl: rates });
    const refreshed = mapper.toSeedRecord(
      {
        registryRecord: {
          ...modern,
          seedVersion: 'old',
          claimStatus: { claimed: false } as RecordState['claimStatus']
        }
      },
      initial
    );
    expect(refreshed.configuration.payment.exchangeRateUrl).toBe(rates);
    expect(refreshed.claimStatus).toMatchObject({
      verificationStatus: 'NOT_SUBMITTED',
      eligibilityStatus: 'INACTIVE'
    });
    expect(refreshed.configuration.payment.availableProviders).toEqual(
      initial.configuration.payment.availableProviders
    );
  });

  it('keeps founder, unclaimed and individual eligibility when migrating a legacy ranking', () => {
    const initial = SeedOperatorRegistryBuilder.buildInitialRecord();
    const leaderboard = (['ACTIVE', 'INACTIVE', 'SUSPENDED', undefined] as const).map(
      (eligibilityStatus, i) => ({
        ...initial.leaderboard[0],
        id: 'id' + i,
        nodeId: 'n' + i,
        claimantName: null,
        group: 'CLAIMED' as const,
        claimed: true,
        eligibilityStatus
      })
    ) as OperatorLeaderboardEntryDto[];
    leaderboard.push(
      { ...leaderboard[0], id: 'f', group: 'FOUNDER' },
      { ...leaderboard[0], id: 'u', group: 'UNCLAIMED', claimed: false }
    );
    const result = mapper.toSeedRecord(
      { registryRecord: { ...initial, ledger: [], leaderboard } },
      { ...initial, ledger: [] }
    );
    expect(result.ledger.map(row => row.eligibilityStatus)).toEqual([
      'ACTIVE',
      'INACTIVE',
      'SUSPENDED',
      'INACTIVE',
      'ACTIVE',
      'INACTIVE'
    ]);
    expect(result.ledger[0].measuredAt).toBe(new Date(0).toISOString());
    const migrated = mapper.toSeedRecord(
      {
        registryRecord: {
          ...initial,
          ledger: result.ledger.map((row, i) => ({
            ...row,
            eligibilityStatus: i === 0 ? undefined! : ('unknown' as never)
          }))
        }
      },
      initial
    );
    expect(migrated.ledger.slice(0, 4).every(row => row.eligibilityStatus === 'INACTIVE')).toBe(true);
  });

  it('paginates tied groups without changing source weights or counting suspended deployments', () => {
    const record = SeedOperatorRegistryBuilder.buildInitialRecord();
    const node = { ...record.ledger[0], active: true, founder: false, claimed: true, claimantName: null };
    record.ledger = ['b', 'a', 'c', 'd'].map((nodeId, i) => ({
      ...node,
      id: nodeId,
      nodeId,
      eligibilityStatus: i === 1 ? 'SUSPENDED' : 'ACTIVE',
      verifiedWeight: i < 2 ? 10 : 0
    }));
    const groupId = 'mixed';
    record.groupLinks = record.ledger.map(row => ({
      nodeId: row.nodeId!,
      operatorGroupId: groupId,
      linkedAt: row.measuredAt
    }));
    record.leaderboard = mapper.deriveLeaderboard(record.ledger, record.groupLinks);
    expect(record.leaderboard[0]).toMatchObject({
      eligibilityStatus: 'PARTIALLY_SUSPENDED',
      eligibleWeight: 10,
      verifiedWeight: 20
    });
    record.claimIdentity = { ...record.claimIdentity, operatorGroupId: groupId, nodeId: 'b' };
    record.claimStatus = { ...record.claimStatus, operatorGroupId: groupId };
    const states = {
      PENDING_REVIEW: 'pending-review',
      APPROVED: 'approved',
      VERIFIED: 'approved',
      REJECTED: 'rejected',
      WITHDRAWN: 'withdrawn',
      NOT_SUBMITTED: 'claimed'
    } as const;
    for (const verificationStatus of Object.keys(states) as (keyof typeof states)[]) {
      record.claimStatus.verificationStatus = verificationStatus;
      const result = mapper.toLeaderboardDeploymentPage(record, groupId, {
        page: 0,
        pageSize: 0,
        cursor: 'operator-deployments:mixed:invalid'
      });
      expect(result.items.map(item => item.deploymentId)).toEqual(['a', 'b', 'c', 'd']);
      expect(result.items[0]).toMatchObject({
        membershipState: 'linked',
        sharePercent: 0,
        claimState: states[verificationStatus]
      });
      expect(result.items[1]).toMatchObject({ membershipState: 'owner', sharePercent: 90 });
    }
    const empty = mapper.toLeaderboardDeploymentPage(record, 'missing', { page: 0, pageSize: 1 });
    expect(empty.items).toEqual([]);
    record.groupLinks = [];
    expect(
      mapper.toLeaderboardDeploymentPage(record, 'isolated:a', { page: 0, pageSize: 2 }).items[0].deploymentId
    ).toBe('a');
    const before = structuredClone(record.leaderboard);
    expect(mapper.recalculateLeaderboard([{ ...before[0], eligibleWeight: 0 }])[0].sharePercent).toBe(0);
    expect(
      mapper.toLeaderboardDeploymentPage(record, 'isolated:a', {
        page: 0,
        pageSize: 1,
        cursor: 'operator-deployments:isolated%3Aa:0'
      }).items[0].deploymentId
    ).toBe('a');
    const first = mapper.toLeaderboardPage(record, { page: 0, pageSize: 0 });
    expect(first.items).toHaveLength(1);
    expect(record.leaderboard).toEqual(before);
    const ranked = SeedOperatorRegistryBuilder.buildInitialRecord();
    const firstPage = mapper.toLeaderboardPage(ranked, { page: 0, pageSize: 1, cursor: 'operator:0' });
    expect(firstPage.nextCursor).toBe('operator:1');
    const secondPage = mapper.toLeaderboardPage(ranked, {
      page: 1,
      pageSize: 1,
      cursor: firstPage.nextCursor
    });
    expect(secondPage.items[0].id).not.toBe(firstPage.items[0].id);
    expect(firstPage.context?.groupSummaries).toEqual(secondPage.context?.groupSummaries);
    expect(
      mapper.recalculateLeaderboard([{ ...before[0], group: 'FOUNDER', verifiedWeight: 0 }])[0].sharePercent
    ).toBe(0);
  });
});
