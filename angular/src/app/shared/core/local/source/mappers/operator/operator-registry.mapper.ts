import type { ListQuery } from '@fssrepository/myscoutee-components';
import { PaymentConfigurationMapper } from '../../../../base/mappers/operator/payment-configuration.mapper';
import type {
  OperatorClaimRequestDto,
  OperatorClaimStatusDto,
  OperatorCommunityStatusDto,
  OperatorConfigurationDto,
  OperatorDeploymentEligibilityStatus,
  OperatorDeploymentUpdateDto,
  OperatorLeaderboardDeploymentClaimState,
  OperatorLeaderboardDeploymentDto,
  OperatorLeaderboardDeploymentPageDto,
  OperatorLeaderboardEntryDto,
  OperatorLeaderboardGroup,
  OperatorLeaderboardPageDto,
  OperatorRevenueDto,
  OperatorTlsConfigurationDto,
  OperatorSettlementDto,
  OperatorRegistryStatusDto
} from '../../../../contracts/operator/workspace-operator.interface';
import type {
  OperatorGroupingTokenRecord,
  OperatorClaimIdentityRecord,
  OperatorLedgerNodeRecord,
  OperatorNodeGroupLinkRecord,
  OperatorRegistryAuditEventRecord,
  OperatorRegistrySeedMemory,
  OperatorRegistryStateRecord
} from '../../entity/operator/operator.entity';

export interface OperatorRegistryRecordExtras {
  seedVersion: string;
  ledger: readonly OperatorLedgerNodeRecord[];
  groupLinks: readonly OperatorNodeGroupLinkRecord[];
  claimIdentity: OperatorClaimIdentityRecord;
  auditHistory: readonly OperatorRegistryAuditEventRecord[];
  claimStatus: OperatorClaimStatusDto;
  claimVerificationRequest?: OperatorClaimRequestDto | null;
  groupingTokens?: readonly OperatorGroupingTokenRecord[];
  deploymentUpdate: OperatorDeploymentUpdateDto;
  configuration: OperatorConfigurationDto;
  tlsConfiguration?: OperatorTlsConfigurationDto;
  revenue: OperatorRevenueDto;
  settlements: readonly OperatorSettlementDto[];
  community: OperatorCommunityStatusDto;
}

export class LocalOperatorRegistryMapper {
  private static readonly GROUP_ORDER: Readonly<Record<OperatorLeaderboardGroup, number>> = {
    FOUNDER: 0,
    CLAIMED: 1,
    UNCLAIMED: 2
  };

  static toStatusDto(record: OperatorRegistryStateRecord): OperatorRegistryStatusDto {
    return structuredClone(record.status);
  }

  static toRecord(
    status: OperatorRegistryStatusDto,
    extras: OperatorRegistryRecordExtras
  ): OperatorRegistryStateRecord {
    return {
      seedVersion: extras.seedVersion.trim(),
      status: structuredClone(status),
      ledger: [...structuredClone(extras.ledger)],
      groupLinks: [...structuredClone(extras.groupLinks)],
      claimIdentity: structuredClone(extras.claimIdentity),
      auditHistory: [...structuredClone(extras.auditHistory)],
      leaderboard: this.deriveLeaderboard(extras.ledger, extras.groupLinks),
      claimStatus: structuredClone(extras.claimStatus),
      claimVerificationRequest: structuredClone(
        extras.claimVerificationRequest ?? null
      ),
      groupingTokens: [...structuredClone(extras.groupingTokens ?? [])],
      deploymentUpdate: structuredClone(extras.deploymentUpdate),
      configuration: structuredClone(extras.configuration),
      tlsConfiguration: structuredClone(
        extras.tlsConfiguration ?? this.defaultTlsConfiguration()
      ),
      revenue: structuredClone(extras.revenue),
      settlements: [...structuredClone(extras.settlements)],
      community: structuredClone(extras.community)
    };
  }

  static withStatus(
    record: OperatorRegistryStateRecord,
    status: OperatorRegistryStatusDto
  ): OperatorRegistryStateRecord {
    return {
      ...record,
      status
    };
  }

  static toSeedRecord(
    memory: OperatorRegistrySeedMemory,
    initialRecord: OperatorRegistryStateRecord
  ): OperatorRegistryStateRecord {
    const existing = memory.registryRecord;
    if (!existing) {
      return structuredClone(initialRecord);
    }
    const refreshSeedOwnedData =
      `${existing.seedVersion ?? ''}`.trim() !== initialRecord.seedVersion;
    const storedLedger = existing.ledger?.length
      ? structuredClone(existing.ledger)
      : existing.leaderboard?.length
        ? this.legacyLedger(existing.leaderboard, initialRecord.ledger)
        : structuredClone(initialRecord.ledger);
    const ledger = this.normalizeLedgerEligibility(
      storedLedger,
      refreshSeedOwnedData ? initialRecord.ledger : []
    );
    const groupLinks = existing.groupLinks?.length
      ? structuredClone(existing.groupLinks)
      : structuredClone(initialRecord.groupLinks);
    return {
      seedVersion: initialRecord.seedVersion,
      status: {
        ...structuredClone(initialRecord.status),
        ...structuredClone(existing.status),
        registryOptions: existing.status.registryOptions?.length
          ? structuredClone(existing.status.registryOptions)
          : structuredClone(initialRecord.status.registryOptions)
      },
      ledger,
      groupLinks,
      claimIdentity: structuredClone(
        existing.claimIdentity ?? initialRecord.claimIdentity
      ),
      auditHistory: structuredClone(
        existing.auditHistory?.length
          ? existing.auditHistory
          : initialRecord.auditHistory
      ),
      leaderboard: this.deriveLeaderboard(ledger, groupLinks),
      claimStatus: this.normalizeClaimStatus(
        existing.claimStatus,
        initialRecord.claimStatus
      ),
      claimVerificationRequest: structuredClone(
        existing.claimVerificationRequest ?? initialRecord.claimVerificationRequest
      ),
      groupingTokens: structuredClone(existing.groupingTokens ?? []),
      deploymentUpdate: structuredClone(
        existing.deploymentUpdate
          ? {
              ...structuredClone(initialRecord.deploymentUpdate),
              ...structuredClone(existing.deploymentUpdate),
              progress: structuredClone(
                existing.deploymentUpdate.progress
                  ?? initialRecord.deploymentUpdate.progress
              )
            }
          : initialRecord.deploymentUpdate
      ),
      configuration: this.normalizeConfiguration(
        existing.configuration,
        initialRecord.configuration,
        refreshSeedOwnedData
      ),
      tlsConfiguration: this.normalizeTlsConfiguration(
        existing.tlsConfiguration,
        initialRecord.tlsConfiguration
      ),
      revenue: structuredClone(
        !refreshSeedOwnedData && existing.revenue
          ? existing.revenue
          : initialRecord.revenue
      ),
      settlements: structuredClone(
        !refreshSeedOwnedData && existing.settlements
          ? existing.settlements
          : initialRecord.settlements
      ),
      community: existing.community
        ? {
            ...structuredClone(initialRecord.community),
            ...structuredClone(existing.community),
            providers: structuredClone(
              existing.community.providers ?? initialRecord.community.providers
            ),
            announcements: structuredClone(
              existing.community.announcements
                ?? initialRecord.community.announcements
            )
          }
        : structuredClone(initialRecord.community)
    };
  }

  static seedRecordChanged(
    current: OperatorRegistryStateRecord | null,
    next: OperatorRegistryStateRecord
  ): boolean {
    return !current || JSON.stringify(current) !== JSON.stringify(next);
  }

  private static normalizeConfiguration(
    existing: OperatorConfigurationDto | null | undefined,
    initial: OperatorConfigurationDto,
    refreshSeedOwnedData: boolean
  ): OperatorConfigurationDto {
    if (!existing) {
      return structuredClone(initial);
    }
    const legacy = existing as Partial<OperatorConfigurationDto> & {
      firebaseAuthenticationConfigured?: boolean;
      firebaseMessagingConfigured?: boolean;
      branding?: Partial<OperatorConfigurationDto['branding']> & {
        theme?: string;
        landingLabel?: string;
        icon?: string;
      };
      payment?: Partial<OperatorConfigurationDto['payment']> & {
        provider?: string;
      };
    };
    const branding = (legacy.branding ?? {}) as
      Partial<OperatorConfigurationDto['branding']> & {
        theme?: string;
        landingLabel?: string;
        icon?: string;
      };
    const payment = (legacy.payment ?? {}) as
      Partial<OperatorConfigurationDto['payment']> & {
        provider?: string;
      };
    const availableProviders = structuredClone(
      refreshSeedOwnedData
        ? initial.payment.availableProviders
        : payment.availableProviders ?? initial.payment.availableProviders
    );
    const requestedProviderId = `${
      payment.providerId !== undefined
        ? payment.providerId
        : payment.provider !== undefined
          ? payment.provider === 'NONE' ? null : payment.provider
          : initial.payment.providerId
    }`.trim().toLowerCase();
    const providerId = availableProviders.find(
      provider => provider.id.trim().toLowerCase() === requestedProviderId
    )?.id ?? null;
    return {
      capability: legacy.capability ?? initial.capability,
      unavailableReason: legacy.unavailableReason ?? initial.unavailableReason,
      adminEmails: PaymentConfigurationMapper.adminEmails(
        legacy.adminEmails ?? initial.adminEmails
      ),
      privacyContact: PaymentConfigurationMapper.privacyContact(
        legacy.privacyContact ?? initial.privacyContact
      ),
      socialLinks: PaymentConfigurationMapper.socialLinks(
        legacy.socialLinks ?? initial.socialLinks
      ),
      branding: {
        productName: branding.productName ?? initial.branding.productName,
        homeLabel:
          branding.homeLabel
          ?? branding.landingLabel
          ?? initial.branding.homeLabel,
        logoUrl: branding.logoUrl
          ?? (branding.icon === 'HEART_PNG'
            ? 'assets/logo/heart.png'
            : initial.branding.logoUrl),
        logoCharacterIndex:
          branding.logoCharacterIndex
          ?? initial.branding.logoCharacterIndex,
        revision: branding.revision ?? initial.branding.revision
      },
      integration: structuredClone(legacy.integration ?? initial.integration),
      payment: {
        availableProviders,
        exchangeRateUrl: payment.exchangeRateUrl ?? initial.payment.exchangeRateUrl,
        providerId,
        publicBaseUrl: providerId
          ? PaymentConfigurationMapper.publicBaseUrl(
            payment.publicBaseUrl
          ) || null
          : null,
        merchantAccount: providerId
          ? PaymentConfigurationMapper.paymentMerchantAccount(
            payment.merchantAccount
          ) || null
          : null,
        credentialConfigured: providerId
          ? payment.credentialConfigured ?? initial.payment.credentialConfigured
          : false,
        credentialMask: providerId
          ? payment.credentialMask ?? initial.payment.credentialMask
          : null
      },
      firebase: {
        ...structuredClone(initial.firebase),
        ...structuredClone(legacy.firebase ?? {}),
        publicConfiguration: {
          ...structuredClone(initial.firebase.publicConfiguration),
          ...structuredClone(
            legacy.firebase?.publicConfiguration ?? {}
          ),
          projectId:
            legacy.firebase?.projectId
            ?? initial.firebase.projectId
        },
        authenticationCredentialConfigured:
          legacy.firebase?.authenticationCredentialConfigured
          ?? legacy.firebaseAuthenticationConfigured
          ?? initial.firebase.authenticationCredentialConfigured,
        messagingCredentialConfigured:
          legacy.firebase?.messagingCredentialConfigured
          ?? legacy.firebaseMessagingConfigured
          ?? initial.firebase.messagingCredentialConfigured
      },
      updatedAt: legacy.updatedAt ?? initial.updatedAt
    };
  }

  private static normalizeTlsConfiguration(
    existing: OperatorTlsConfigurationDto | null | undefined,
    initial: OperatorTlsConfigurationDto | null | undefined
  ): OperatorTlsConfigurationDto {
    if (!existing) {
      return initial ? structuredClone(initial) : this.defaultTlsConfiguration();
    }
    return {
      capability: 'AVAILABLE',
      unavailableReason: null,
      enabled: existing.enabled === true,
      mode: existing.mode === 'MANUAL' ? 'MANUAL' : 'AUTOMATIC',
      domain: `${existing.domain ?? ''}`.trim().toLowerCase(),
      contactEmail: `${existing.contactEmail ?? ''}`.trim().toLowerCase(),
      autoRenew: existing.mode !== 'MANUAL' && existing.autoRenew !== false,
      certificateConfigured: existing.certificateConfigured === true,
      certificateIssuer: `${existing.certificateIssuer ?? ''}`.trim() || null,
      certificateExpiresAt:
        `${existing.certificateExpiresAt ?? ''}`.trim() || null,
      updatedAt: `${existing.updatedAt ?? ''}`.trim() || null
    };
  }

  private static defaultTlsConfiguration(): OperatorTlsConfigurationDto {
    return {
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
    };
  }

  private static normalizeClaimStatus(
    existing: OperatorClaimStatusDto | null | undefined,
    initial: OperatorClaimStatusDto
  ): OperatorClaimStatusDto {
    if (!existing) {
      return structuredClone(initial);
    }
    return {
      ...structuredClone(initial),
      ...structuredClone(existing),
      verificationCapability: existing.verificationCapability ?? 'AVAILABLE',
      verificationUnavailableReason: existing.verificationUnavailableReason ?? null,
      verificationStatus: existing.verificationStatus
        ?? (existing.claimed ? 'VERIFIED' : 'NOT_SUBMITTED'),
      verificationSubmittedAt: existing.verificationSubmittedAt
        ?? existing.claimedAt
        ?? null,
      legalName: existing.legalName ?? existing.claimantName ?? null,
      eligibilityStatus: this.claimEligibilityStatus(existing)
    };
  }

  static toLeaderboardPage(
    record: OperatorRegistryStateRecord,
    query: ListQuery
  ): OperatorLeaderboardPageDto {
    const pageSize = Math.max(1, Math.min(100, Math.trunc(Number(query.pageSize) || 20)));
    const cursorOffset = this.cursorOffset(query.cursor);
    const ordered = this.recalculateLeaderboard(record.leaderboard, record.claimStatus);
    const items = ordered.slice(cursorOffset, cursorOffset + pageSize);
    const nextOffset = cursorOffset + items.length;
    const groupSummaries = (['FOUNDER', 'CLAIMED', 'UNCLAIMED'] as const).map(group => ({
      group, itemCount: 0, verifiedWeight: 0, sharePercent: 0
    }));
    for (const row of ordered) {
      const summary = groupSummaries[this.GROUP_ORDER[row.group]];
      summary.itemCount++;
      summary.verifiedWeight += row.verifiedWeight;
      summary.sharePercent += row.sharePercent;
    }
    return {
      items,
      total: ordered.length,
      nextCursor: nextOffset < ordered.length ? `operator:${nextOffset}` : null,
      context: { snapshotBoundary: null, groupSummaries }
    };
  }

  static toLeaderboardDeploymentPage(
    record: OperatorRegistryStateRecord,
    groupId: string,
    query: ListQuery
  ): OperatorLeaderboardDeploymentPageDto {
    const normalizedGroupId = groupId.trim();
    const pageSize = Math.max(
      1,
      Math.min(100, Math.trunc(Number(query.pageSize) || 20))
    );
    const groupIdByNodeId = new Map(
      record.groupLinks.map(link => [link.nodeId, link.operatorGroupId])
    );
    const deployments = record.ledger
      .filter((entry): entry is OperatorLedgerNodeRecord & { nodeId: string } => {
        const nodeId = entry.nodeId?.trim() ?? '';
        return entry.active !== false
          && entry.claimed
          && !entry.founder
          && Boolean(nodeId)
          && (
            groupIdByNodeId.get(nodeId)
              ?? `isolated:${nodeId}`
          ) === normalizedGroupId;
      })
      .sort((left, right) =>
        Math.max(0, Number(right.verifiedWeight) || 0)
          - Math.max(0, Number(left.verifiedWeight) || 0)
        || left.nodeId.localeCompare(right.nodeId)
      );
    const groupEntry = this.recalculateLeaderboard(record.leaderboard, record.claimStatus).find(entry =>
      entry.group === 'CLAIMED'
      && entry.operatorGroupId === normalizedGroupId
    );
    const eligibleGroupWeight = deployments.reduce(
      (total, entry) =>
        total + (
          this.ledgerEligibilityStatus(entry) === 'ACTIVE'
            ? Math.max(0, Number(entry.verifiedWeight) || 0)
            : 0
        ),
      0
    );
    const groupSharePercent = Math.max(
      0,
      Number(groupEntry?.sharePercent) || 0
    );
    const explicitOwnerNodeId =
      record.claimIdentity.operatorGroupId === normalizedGroupId
        ? record.claimIdentity.nodeId.trim()
        : '';
    const ownerNodeId = deployments.some(
      entry => entry.nodeId === explicitOwnerNodeId
    )
      ? explicitOwnerNodeId
      : deployments[0]?.nodeId?.trim() ?? '';
    const claimState =
      this.leaderboardDeploymentClaimState(record, normalizedGroupId);
    const cursorOffset = this.deploymentCursorOffset(normalizedGroupId, query.cursor);
    const items: OperatorLeaderboardDeploymentDto[] = deployments.slice(cursorOffset, cursorOffset + pageSize).map(entry => {
      const deploymentId = entry.nodeId.trim();
      const verifiedWeight = Math.max(
        0,
        Number(entry.verifiedWeight) || 0
      );
      const eligibilityStatus = this.ledgerEligibilityStatus(entry);
      return {
        deploymentId,
        groupId: normalizedGroupId,
        claimState,
        eligibilityStatus,
        membershipState: deploymentId === ownerNodeId ? 'owner' : 'linked',
        verifiedWeight,
        sharePercent:
          eligibilityStatus === 'ACTIVE' && eligibleGroupWeight > 0
          ? groupSharePercent * verifiedWeight / eligibleGroupWeight
          : 0
      };
    });
    const nextOffset = cursorOffset + items.length;
    return {
      items,
      total: deployments.length,
      nextCursor: nextOffset < deployments.length
        ? `operator-deployments:${
            encodeURIComponent(normalizedGroupId)
          }:${nextOffset}`
        : null
    };
  }

  static recalculateLeaderboard(
    entries: readonly OperatorLeaderboardEntryDto[],
    claimStatus?: OperatorClaimStatusDto
  ): OperatorLeaderboardEntryDto[] {
    const pendingGroup = claimStatus?.verificationStatus === 'PENDING_REVIEW'
      ? claimStatus.operatorGroupId?.trim()
      : null;
    let founderUnits = 0;
    let deploymentWeight = 0;
    let claimedWeight = 0;
    const rows = entries.map(entry => {
      const row = { ...entry, verifiedWeight: Math.max(0, Number(entry.verifiedWeight) || 0) };
      if (row.group === 'FOUNDER') {
        founderUnits += row.verifiedWeight;
      } else {
        deploymentWeight += row.verifiedWeight;
        if (row.group === 'CLAIMED' && pendingGroup && row.operatorGroupId === pendingGroup) {
          row.claimVerificationStatus = 'PENDING_REVIEW';
        }
        claimedWeight += this.displayLocalWeight(row);
      }
      return row;
    });
    const totalUnits = founderUnits + deploymentWeight;
    const founderShare = totalUnits > 0
      ? Math.max(10, (founderUnits / totalUnits) * 100)
      : 100;
    const operatorPool = Math.max(0, 100 - founderShare);
    for (const row of rows) {
      row.sharePercent = row.group === 'FOUNDER'
        ? founderUnits > 0 ? founderShare * row.verifiedWeight / founderUnits : 0
        : claimedWeight > 0 ? operatorPool * this.displayLocalWeight(row) / claimedWeight : 0;
    }
    return rows.sort((left, right) =>
      this.GROUP_ORDER[left.group] - this.GROUP_ORDER[right.group]
      || right.sharePercent - left.sharePercent
      || right.verifiedWeight - left.verifiedWeight
      || left.label.localeCompare(right.label)
    );
  }

  static deriveLeaderboard(
    ledger: readonly OperatorLedgerNodeRecord[],
    groupLinks: readonly OperatorNodeGroupLinkRecord[],
    claimStatus?: OperatorClaimStatusDto
  ): OperatorLeaderboardEntryDto[] {
    const groupIdByNodeId = new Map(
      groupLinks.map(link => [link.nodeId, link.operatorGroupId])
    );
    const rows: OperatorLeaderboardEntryDto[] = [];
    const claimedGroups = new Map<string, OperatorLedgerNodeRecord[]>();

    for (const entry of ledger) {
      if (entry.active === false) {
        continue;
      }
      if (entry.founder || !entry.claimed || !entry.nodeId) {
        rows.push({
          id: entry.id,
          nodeId: entry.nodeId,
          label: entry.label,
          group: entry.founder ? 'FOUNDER' : 'UNCLAIMED',
          verifiedWeight: entry.verifiedWeight,
          sharePercent: 0,
          claimed: entry.claimed,
          claimantUserId: entry.claimantUserId,
          claimantName: entry.claimantName,
          claimantAvatarUrl: entry.claimantAvatarUrl,
          operatorGroupId: null,
          deploymentCount: 1,
          eligibilityStatus: entry.founder ? 'ACTIVE' : 'INACTIVE'
        });
        continue;
      }
      const operatorGroupId = groupIdByNodeId.get(entry.nodeId)
        ?? `isolated:${entry.nodeId}`;
      const groupEntries = claimedGroups.get(operatorGroupId) ?? [];
      groupEntries.push(entry);
      claimedGroups.set(operatorGroupId, groupEntries);
    }

    for (const [operatorGroupId, entries] of claimedGroups) {
      const primary = entries[0]!;
      let verifiedWeight = 0;
      let eligibleWeight = 0;
      let active = false;
      let suspended = false;
      for (const entry of entries) {
        const weight = Math.max(0, entry.verifiedWeight);
        verifiedWeight += weight;
        const status = this.ledgerEligibilityStatus(entry);
        if (status === 'ACTIVE') {
          active = true;
          eligibleWeight += weight;
        } else if (status === 'SUSPENDED') {
          suspended = true;
        }
      }
      rows.push({
        id: `claimed-group:${operatorGroupId}`,
        nodeId: entries.length === 1 ? primary.nodeId : null,
        label: primary.claimantName || primary.label,
        group: 'CLAIMED',
        verifiedWeight,
        eligibleWeight,
        sharePercent: 0,
        claimed: true,
        claimantUserId: primary.claimantUserId,
        claimantName: primary.claimantName,
        claimantAvatarUrl: primary.claimantAvatarUrl,
        operatorGroupId,
        deploymentCount: entries.length,
        eligibilityStatus: active
          ? suspended ? 'PARTIALLY_SUSPENDED' : 'ACTIVE'
          : suspended ? 'SUSPENDED' : 'INACTIVE'
      });
    }

    return this.recalculateLeaderboard(rows, claimStatus);
  }

  private static cursorOffset(cursor: string | null | undefined): number {
    const match = /^operator:(\d+)$/.exec(`${cursor ?? ''}`.trim());
    return match ? Math.max(0, Number(match[1]) || 0) : 0;
  }

  private static deploymentCursorOffset(
    groupId: string,
    cursor: string | null | undefined
  ): number {
    const prefix = `operator-deployments:${encodeURIComponent(groupId)}:`;
    const value = `${cursor ?? ''}`.trim();
    if (!value.startsWith(prefix)) {
      return 0;
    }
    const offset = value.slice(prefix.length);
    return /^\d+$/.test(offset)
      ? Math.max(0, Number(offset) || 0)
      : 0;
  }

  private static leaderboardDeploymentClaimState(
    record: OperatorRegistryStateRecord,
    groupId: string
  ): OperatorLeaderboardDeploymentClaimState {
    if (record.claimStatus.operatorGroupId?.trim() !== groupId) {
      return 'claimed';
    }
    switch (record.claimStatus.verificationStatus) {
      case 'PENDING_REVIEW':
        return 'pending-review';
      case 'APPROVED':
      case 'VERIFIED':
        return 'approved';
      case 'REJECTED':
        return 'rejected';
      case 'WITHDRAWN':
        return 'withdrawn';
      default:
        return 'claimed';
    }
  }

  private static legacyLedger(
    leaderboard: readonly OperatorLeaderboardEntryDto[],
    fallback: readonly OperatorLedgerNodeRecord[]
  ): OperatorLedgerNodeRecord[] {
    const measuredAt = fallback[0]?.measuredAt ?? new Date(0).toISOString();
    const fallbackEligibilityById = new Map(
      fallback.map(entry => [entry.id, entry.eligibilityStatus])
    );
    return leaderboard.map(entry => ({
      id: entry.id,
      nodeId: entry.nodeId,
      label: entry.label,
      active: true,
      founder: entry.group === 'FOUNDER',
      verifiedWeight: entry.verifiedWeight,
      claimed: entry.claimed,
      eligibilityStatus: entry.group === 'FOUNDER'
        ? 'ACTIVE'
        : entry.group === 'UNCLAIMED' || !entry.claimed
          ? 'INACTIVE'
          : this.deploymentEligibilityStatus(
            entry.eligibilityStatus,
            fallbackEligibilityById.get(entry.id)
          ),
      claimantUserId: entry.claimantUserId ?? null,
      claimantName: entry.claimantName ?? null,
      claimantAvatarUrl: entry.claimantAvatarUrl ?? null,
      measuredAt,
      claimedAt: entry.claimed ? measuredAt : null
    }));
  }

  private static normalizeLedgerEligibility(
    ledger: readonly OperatorLedgerNodeRecord[],
    seedFallback: readonly OperatorLedgerNodeRecord[] = []
  ): OperatorLedgerNodeRecord[] {
    const fallbackById = new Map(
      seedFallback.map(entry => [entry.id, entry.eligibilityStatus])
    );
    return ledger.map(entry => ({
      ...entry,
      eligibilityStatus: this.ledgerEligibilityStatus({
        ...entry,
        eligibilityStatus:
          entry.eligibilityStatus
          ?? fallbackById.get(entry.id)
          ?? 'INACTIVE'
      })
    }));
  }

  private static ledgerEligibilityStatus(
    entry: OperatorLedgerNodeRecord
  ): OperatorLedgerNodeRecord['eligibilityStatus'] {
    if (entry.founder) {
      return 'ACTIVE';
    }
    if (entry.active === false || !entry.claimed) {
      return 'INACTIVE';
    }
    switch (entry.eligibilityStatus) {
      case 'ACTIVE':
      case 'SUSPENDED':
      case 'INACTIVE':
        return entry.eligibilityStatus;
      default:
        return 'INACTIVE';
    }
  }

  private static deploymentEligibilityStatus(
    value: OperatorLeaderboardEntryDto['eligibilityStatus'] | null | undefined,
    fallback: OperatorDeploymentEligibilityStatus | undefined
  ): OperatorDeploymentEligibilityStatus {
    switch (value) {
      case 'ACTIVE':
      case 'SUSPENDED':
      case 'INACTIVE':
        return value;
      case 'PARTIALLY_SUSPENDED':
        /*
         * PARTIALLY_SUSPENDED is a group aggregate, never a deployment
         * state. Preserve an available per-deployment fallback; otherwise
         * migrate conservatively without granting eligible weight.
         */
        return fallback ?? 'SUSPENDED';
      default:
        return fallback ?? 'INACTIVE';
    }
  }

  private static displayLocalWeight(entry: OperatorLeaderboardEntryDto): number {
    if (entry.group !== 'CLAIMED' || entry.claimVerificationStatus === 'REJECTED') {
      return 0;
    }
    if (entry.claimVerificationStatus === 'PENDING_REVIEW' || entry.eligibilityStatus === 'ACTIVE') {
      return entry.verifiedWeight;
    }
    return entry.eligibilityStatus === 'PARTIALLY_SUSPENDED'
      ? Math.max(0, Math.min(entry.verifiedWeight, Number(entry.eligibleWeight) || 0))
      : 0;
  }

  private static claimEligibilityStatus(
    status: OperatorClaimStatusDto
  ): OperatorClaimStatusDto['eligibilityStatus'] {
    switch (status.eligibilityStatus) {
      case 'ACTIVE':
      case 'SUSPENDED':
      case 'INACTIVE':
        return status.eligibilityStatus;
      default:
        return 'INACTIVE';
    }
  }
}
