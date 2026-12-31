import {
  HttpOperatorDeploymentService, OPERATOR_NETWORK_ROUTE,
  type RemoteOperatorAnnouncement, type RemoteOperatorAnnouncementLocalization
} from '@fssrepository/myscoutee-base/app/shared/core/http/services/operator/operator-deployment.service';
import { normalizeOperatorWebsite, operatorHttpsLink } from '../../../base/operator-registry-candidate';
import { OperatorSettlementBuilder } from '../../../base/builders/operator/operator-settlement.builder';
import { AppUtils } from '@fssrepository/myscoutee-base/app/shared/core/base/app-utils';
import { HttpErrorResponse, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';

import type {
  OperatorGroupLinkRequestDto,
  OperatorGroupingTokenDto,
  OperatorClaimEligibilityStatus,
  OperatorClaimMutationResultDto,
  OperatorClaimOverviewDto,
  OperatorClaimRequestDto,
  OperatorClaimStatusDto,
  OperatorCommunityAnnouncementDto,
  OperatorCommunityAnnouncementKind,
  OperatorCommunityAnnouncementSeverity,
  OperatorCommunityAnnouncementStatus,
  OperatorCommunityProviderDto,
  OperatorCommunityStatusDto,
  OperatorConfigurationDto,
  OperatorConfigurationSaveRequestDto,
  OperatorDeploymentEligibilityStatus,
  OperatorLeaderboardDeploymentClaimState,
  OperatorLeaderboardDeploymentDto,
  OperatorLeaderboardDeploymentMembershipState,
  OperatorLeaderboardDeploymentPageDto,
  OperatorLeaderboardEntryDto,
  OperatorLeaderboardGroup,
  OperatorLeaderboardGroupSummaryDto,
  OperatorLeaderboardMutationDto,
  OperatorLeaderboardPageDto,
  OperatorLeaderboardSnapshotBoundaryDto,
  OperatorMeasurementReportDto,
  OperatorMeasurementReportFilters,
  OperatorMeasurementReportPageDto,
  OperatorMeasurementSyncDto,
  OperatorRevenueDto,
  OperatorRevenueReportDto,
  OperatorRevenueReportFilters,
  OperatorRevenueReportPageDto,
  OperatorRevenueSyncDto,
  OperatorSettlementDto,
  OperatorSettlementFilters,
  OperatorSettlementPageDto,
  OperatorRegistryMutationResultDto,
  OperatorRegistryRegisterRequestDto,
  OperatorRegistryServiceContract,
  OperatorRegistryStatusDto
} from '../../../contracts/operator/workspace-operator.interface';
import type { ListQuery } from '@fssrepository/myscoutee-components';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';

const OPERATOR_REGISTRY_ROUTE = '/operator/registry';
const OPERATOR_ANNOUNCEMENTS_ROUTE = '/operator/announcements';
const OPERATOR_REVENUE_ROUTE = '/operator/revenue';
const OPERATOR_MEASUREMENTS_ROUTE = '/operator/measurements';
const LEADERBOARD_VIEWS = ['founder', 'claimed', 'unclaimed'] as const;
const ZERO_SHA256_HASH = `sha256:${'0'.repeat(64)}`;
type RemoteLeaderboardView = typeof LEADERBOARD_VIEWS[number];

interface RemoteOperatorActionReceipt {
  acceptedAt: string | null;
  claimState: string | null;
  groupId: string | null;
  tokenExpiresAt: string | null;
}

interface RemoteOperatorActionResult {
  clientToken: string | null;
  receipt: RemoteOperatorActionReceipt;
}

type RemoteOperatorClaimStatus = Omit<
  Partial<OperatorClaimStatusDto>,
  'eligibilityStatus'
> & {
  eligibilityStatus?: string | null;
};

interface RemoteOperatorClaimOverview {
  status: RemoteOperatorClaimStatus;
  submission: OperatorClaimRequestDto | null;
}

interface RemoteOperatorLeaderboardSnapshot {
  snapshotId: string;
  formulaVersion: string;
  rulesetVersion: string;
  throughPeriod: string;
  throughLedgerIndex: number;
  throughAuditIndex: number;
  throughReviewIndex: number;
  throughEligibilityIndex: number;
  throughTransferEventIndex: number;
  ledgerHeadHash: string;
  auditHeadHash: string;
  reviewHeadHash: string;
  eligibilityHeadHash: string;
  transferEventHeadHash: string;
  founderUnitsNumerator: string;
  founderUnitsDenominator: string;
  founderShareNumerator: string;
  founderShareDenominator: string;
  measuredWeightNumerator: string;
  measuredWeightDenominator: string;
  claimedWeightNumerator: string;
  claimedWeightDenominator: string;
  createdAt: string;
  snapshotHash: string;
}

interface RemoteOperatorLeaderboardRow {
  rowId: string;
  view: RemoteLeaderboardView;
  groupId: string | null;
  label: string;
  avatarUrl: string | null;
  claimState: string;
  eligibilityStatus: string;
  deploymentCount: number;
  weightNumerator: string;
  weightDenominator: string;
  shareNumerator: string;
  shareDenominator: string;
}

interface RemoteOperatorLeaderboardPage {
  snapshot: RemoteOperatorLeaderboardSnapshot;
  view: RemoteLeaderboardView;
  items: RemoteOperatorLeaderboardRow[];
  nextCursor: string | null;
}

interface RemoteOperatorLeaderboardDeployment {
  deploymentId: string;
  groupId: string;
  claimState: string;
  eligibilityStatus: string;
  membershipState: string;
  weightNumerator: string;
  weightDenominator: string;
  shareNumerator: string;
  shareDenominator: string;
}

interface RemoteOperatorLeaderboardDeploymentPage {
  snapshot: RemoteOperatorLeaderboardSnapshot;
  groupId: string;
  items: RemoteOperatorLeaderboardDeployment[];
  nextCursor: string | null;
}

interface RemoteOperatorRegistryMutationResult {
  status: OperatorRegistryStatusDto;
  leaderboardEntry: RemoteOperatorLeaderboardRow | null;
  leaderboardUpserts?: RemoteOperatorLeaderboardRow[] | null;
  removedLeaderboardEntryIds: string[];
  leaderboardTotalDelta?: number | null;
  created: boolean;
}

interface RemoteOperatorClaimMutationResult {
  status: RemoteOperatorClaimStatus;
  submission: OperatorClaimRequestDto | null;
  leaderboardEntry: RemoteOperatorLeaderboardRow | null;
  leaderboardUpserts?: RemoteOperatorLeaderboardRow[] | null;
  removedLeaderboardEntryIds: string[];
  leaderboardTotalDelta?: number | null;
}

interface OperatorLeaderboardCursorState {
  viewIndex: number;
  viewCursor: string | null;
  throughPeriod: string | null;
  throughLedgerIndex: number | null;
  throughAuditIndex: number | null;
  throughReviewIndex: number | null;
  throughEligibilityIndex: number | null;
  throughTransferEventIndex: number | null;
  ledgerHeadHash: string | null;
  auditHeadHash: string | null;
  reviewHeadHash: string | null;
  eligibilityHeadHash: string | null;
  transferEventHeadHash: string | null;
  emitted: number;
}

interface RemoteOperatorAnnouncementPage {
  snapshot: {
    asOf: string;
    throughSequence: number;
    createdAt: string;
  };
  items: RemoteOperatorAnnouncement[];
  nextCursor: string | null;
}

interface RemoteOperatorCommunityProvider {
  id: string;
  name: string;
  purpose: string;
  url: string;
  configured: boolean;
  available: boolean;
}

interface RemoteOperatorReportPage<T> {
  items: T[];
  page: number;
  totalElements: number;
}

type RemoteOperatorSettlement = {
  [Key in keyof OperatorSettlementDto]?: unknown;
};

interface RemoteOperatorSettlementPage {
  items: RemoteOperatorSettlement[];
  nextAfterPeriod: string | null;
  nextAfterSettlementId: string | null;
  generatedAtIso: string;
}

@Injectable({
  providedIn: 'root'
})
export class HttpOperatorRegistryService
  extends HttpOperatorDeploymentService<OperatorConfigurationDto, OperatorConfigurationSaveRequestDto>
  implements OperatorRegistryServiceContract {

  private async reportPage<T>(
    route: string, errorKey: string, query: ListQuery<{status?: string}>, signal?: AbortSignal
  ) {
    this.throwIfAborted(signal);
    const page = Math.max(0, Math.min(1000000, Math.trunc(Number(query.page) || 0)));
    const size = Math.max(1, Math.min(100, Math.trunc(Number(query.pageSize) || 10)));
    let params = new HttpParams().set('page', page).set('size', size);
    if (query.filters?.status) params = params.set('status', query.filters.status);
    const path = `${route}/reports`;
    const result = await this.requireResponse(path,
      this.http.get<RemoteOperatorReportPage<T>>(`${this.apiBaseUrl}${path}`, this.requestOptions(params)).toPromise());
    this.throwIfAborted(signal);
    if (Math.trunc(Number(result.page)) !== page) throw new Error(`${errorKey}.reports.response.invalid`);
    return { items: result.items ?? [], total: Math.max(0, Math.trunc(Number(result.totalElements) || 0)) };
  }

  private async requeueReport<T>(route: string, errorKey: string, reportId: string): Promise<T> {
    const id = reportId.trim();
    if (!/^[0-9a-f]{24}$/.test(id)) throw new Error(`${errorKey}.report.id.invalid`);
    const path = `${route}/reports/${id}/requeue`;
    return this.requireResponse(path, this.http.post<T>(`${this.apiBaseUrl}${path}`, null, this.requestOptions()).toPromise());
  }

  private async registrationError(error: unknown, area: 'leaderboard' | 'claim' | 'community'): Promise<never> {
    // Older servers omit the domain code. Only an unregistered status confirms this conflict.
    if (error instanceof HttpErrorResponse && error.status === 409) {
      const registry = await this.loadStatus().catch(() => null);
      if (registry && (!registry.enabled || registry.lifecycle !== 'REGISTERED')) {
        throw new Error(`operator.${area}.error.registration.required`);
      }
    }
    throw new Error(error instanceof Error && error.message === 'operator.request.timeout'
      ? 'operator.request.timeout' : 'operator.request.failed');
  }

  readonly source = 'http' as const;
  private readonly i18n = inject(I18nService);
  private readonly endpoint = `${this.apiBaseUrl}${OPERATOR_REGISTRY_ROUTE}`;
  private claimVerificationAvailable: boolean | null = null;

  async loadStatus(workspace = false): Promise<OperatorRegistryStatusDto> {
    const params = workspace ? new HttpParams().set('view', 'workspace') : undefined;
    const remote = await this.requireResponse(
      OPERATOR_REGISTRY_ROUTE,
      this.http.get<Omit<OperatorRegistryStatusDto, 'claimOverview'> & { claimOverview?: RemoteOperatorClaimOverview | null }>(
        this.endpoint, this.requestOptions(params)
      ).toPromise()
    );
    const { claimOverview, ...status } = remote;
    return claimOverview ? { ...status, claimOverview: this.claimOverview(claimOverview) } : status;
  }

  async register(
    request: OperatorRegistryRegisterRequestDto
  ): Promise<OperatorRegistryMutationResultDto> {
    const payload: OperatorRegistryRegisterRequestDto = {
      registryBaseUrl: request.registryBaseUrl.trim(),
      ...(request.expectedRegistryScope?.trim()
        ? { expectedRegistryScope: request.expectedRegistryScope.trim() }
        : {})
    };
    const response = await this.requireResponse(
      `${OPERATOR_REGISTRY_ROUTE}/register`,
      this.http.post<RemoteOperatorRegistryMutationResult>(
        `${this.endpoint}/register`,
        payload,
        this.requestOptions()
      ).toPromise()
    );
    return this.toRegistryMutationResult(response);
  }

  async disconnect(): Promise<OperatorRegistryMutationResultDto> {
    const response = await this.requireResponse(
      `${OPERATOR_REGISTRY_ROUTE}/disconnect`,
      this.http.post<RemoteOperatorRegistryMutationResult>(
        `${this.endpoint}/disconnect`,
        null,
        this.requestOptions()
      ).toPromise()
    );
    return this.toRegistryMutationResult(response);
  }

  async synchronizeMeasurements(): Promise<OperatorMeasurementSyncDto> {
    return await this.requireResponse(
      `${OPERATOR_MEASUREMENTS_ROUTE}/synchronize`,
      this.http.post<OperatorMeasurementSyncDto>(
        `${this.apiBaseUrl}${OPERATOR_MEASUREMENTS_ROUTE}/synchronize`,
        null,
        this.requestOptions()
      ).toPromise()
    );
  }

  measurementReportPage(query: ListQuery<OperatorMeasurementReportFilters>, signal?: AbortSignal): Promise<OperatorMeasurementReportPageDto> {
    return this.reportPage<OperatorMeasurementReportDto>(OPERATOR_MEASUREMENTS_ROUTE, 'operator.measurements', query, signal);
  }

  requeueMeasurementReport(reportId: string): Promise<OperatorMeasurementReportDto> {
    return this.requeueReport<OperatorMeasurementReportDto>(OPERATOR_MEASUREMENTS_ROUTE, 'operator.measurements', reportId);
  }

  async leaderboardPage(
    query: ListQuery,
    signal?: AbortSignal
  ): Promise<OperatorLeaderboardPageDto> {
    this.throwIfAborted(signal);
    const pageSize = Math.max(1, Math.min(100, Math.trunc(Number(query.pageSize) || 20)));
    const state = this.decodeLeaderboardCursor(query.cursor);
    const items: OperatorLeaderboardEntryDto[] = [];
    let viewIndex = state.viewIndex;
    let viewCursor = state.viewCursor;
    let throughPeriod = state.throughPeriod;
    let snapshot: RemoteOperatorLeaderboardSnapshot | null = null;
    let snapshotBoundary = this.cursorSnapshotBoundary(state);
    let requestCount = 0;

    do {
      requestCount += 1;
      if (requestCount > 100) {
        throw new Error('operator.leaderboard.error.pagination');
      }
      this.throwIfAborted(signal);
      const view = LEADERBOARD_VIEWS[viewIndex]!;
      let params = new HttpParams()
        .set('view', view)
        .set('limit', pageSize - items.length);
      if (throughPeriod) {
        params = params.set('throughPeriod', throughPeriod);
      }
      if (viewCursor) {
        params = params.set('cursor', viewCursor);
      }
      const remote = await this.requireResponse(
        `${OPERATOR_NETWORK_ROUTE}/leaderboard`,
        this.http.get<RemoteOperatorLeaderboardPage>(
          `${this.operatorEndpoint}/leaderboard`,
          this.requestOptions(params)
        ).toPromise()
      ).catch(error => this.registrationError(error, 'leaderboard'));
      this.throwIfAborted(signal);
      if (remote.view !== view) {
        throw new Error('operator.leaderboard.error.response');
      }
      const remoteBoundary = this.toSnapshotBoundary(remote.snapshot);
      if (
        snapshotBoundary
        && !this.sameSnapshotBoundary(snapshotBoundary, remoteBoundary)
      ) {
        throw new Error('operator.leaderboard.error.snapshot.changed');
      }
      snapshotBoundary ??= remoteBoundary;
      snapshot ??= remote.snapshot;
      throughPeriod ??= remoteBoundary.throughPeriod;
      items.push(...remote.items.map(row => this.toLeaderboardEntry(row)));

      if (remote.nextCursor) {
        if (remote.nextCursor === viewCursor) {
          throw new Error('operator.leaderboard.error.pagination');
        }
        viewCursor = remote.nextCursor;
      } else {
        viewIndex += 1;
        viewCursor = null;
      }
    } while (items.length < pageSize && viewIndex < LEADERBOARD_VIEWS.length);

    const emitted = state.emitted + items.length;
    const nextCursor = viewIndex < LEADERBOARD_VIEWS.length
      ? this.encodeLeaderboardCursor({
          viewIndex,
          viewCursor,
          ...snapshotBoundary!,
          emitted
        })
      : null;
    return {
      items,
      total: emitted + (nextCursor ? 1 : 0),
      nextCursor,
      context: {
        snapshotBoundary,
        groupSummaries: this.toLeaderboardSummaries(snapshot, items)
      }
    };
  }

  async leaderboardDeploymentPage(
    groupId: string,
    query: ListQuery,
    signal?: AbortSignal
  ): Promise<OperatorLeaderboardDeploymentPageDto> {
    this.throwIfAborted(signal);
    const normalizedGroupId = groupId.trim();
    if (!normalizedGroupId) {
      throw new Error(
        'operator.leaderboard.deployments.error.group.invalid'
      );
    }
    const pageSize = Math.max(
      1,
      Math.min(100, Math.trunc(Number(query.pageSize) || 20))
    );
    let params = new HttpParams().set('limit', pageSize);
    const cursor = query.cursor?.trim() ?? '';
    if (cursor) {
      params = params.set('cursor', cursor);
    }
    const route = `${
      OPERATOR_NETWORK_ROUTE
    }/leaderboard/groups/${encodeURIComponent(normalizedGroupId)}/deployments`;
    const remote = await this.requireResponse(
      route,
      this.http.get<RemoteOperatorLeaderboardDeploymentPage>(
        `${this.apiBaseUrl}${route}`,
        this.requestOptions(params)
      ).toPromise()
    );
    this.throwIfAborted(signal);
    if (remote.groupId?.trim() !== normalizedGroupId) {
      throw new Error(
        'operator.leaderboard.deployments.error.response'
      );
    }
    const items = (remote.items ?? []).map(item =>
      this.toLeaderboardDeployment(item, normalizedGroupId)
    );
    const snapshotBoundary = this.toSnapshotBoundary(remote.snapshot);
    const nextCursor = remote.nextCursor?.trim() || null;
    const pageOffset = Math.max(
      0,
      Math.trunc(Number(query.page) || 0)
    ) * pageSize;
    return {
      items,
      total: pageOffset + items.length + (nextCursor ? 1 : 0),
      nextCursor,
      context: snapshotBoundary
    };
  }

  async loadClaimStatus(): Promise<OperatorClaimOverviewDto> {
    const remote = await this.requireResponse(
      `${OPERATOR_NETWORK_ROUTE}/claim`,
      this.http.get<RemoteOperatorClaimOverview>(
        `${this.operatorEndpoint}/claim`,
        this.requestOptions()
      ).toPromise()
    ).catch(error => this.registrationError(error, 'claim'));
    return this.claimOverview(remote);
  }

  private claimOverview(remote: RemoteOperatorClaimOverview): OperatorClaimOverviewDto {
    const status = this.toClaimStatus(remote.status);
    this.claimVerificationAvailable =
      status.verificationCapability === 'AVAILABLE';
    return {
      status,
      submission: this.toClaimSubmission(remote.submission)
    };
  }

  async claimShare(
    request: OperatorClaimRequestDto
  ): Promise<OperatorClaimMutationResultDto> {
    if (this.claimVerificationAvailable === null) {
      await this.loadClaimStatus();
    }
    if (!this.claimVerificationAvailable) {
      throw new Error('operator.claim.verification.backend.unavailable');
    }
    const payload = this.requireClaimVerificationRequest(request);
    const remote = await this.requireResponse(
      `${OPERATOR_NETWORK_ROUTE}/claim`,
      this.http.post<RemoteOperatorClaimMutationResult>(
        `${this.operatorEndpoint}/claim`,
        payload,
        this.requestOptions()
      ).toPromise()
    );
    const status = this.toClaimStatus(remote.status);
    this.claimVerificationAvailable =
      status.verificationCapability === 'AVAILABLE';
    return {
      status,
      submission: this.toClaimSubmission(remote.submission),
      ...this.toLeaderboardMutation(remote)
    };
  }

  async issueGroupingToken(): Promise<OperatorGroupingTokenDto> {
    const result = await this.requireResponse(
      `${OPERATOR_NETWORK_ROUTE}/claim/client-token`,
      this.http.post<RemoteOperatorActionResult>(
        `${this.operatorEndpoint}/claim/client-token`,
        null,
        this.requestOptions()
      ).toPromise()
    );
    const clientToken = result.clientToken?.trim() ?? '';
    const expiresAt = result.receipt?.tokenExpiresAt?.trim() ?? '';
    if (!clientToken || !expiresAt) {
      throw new Error('operator.group.error.token.response');
    }
    return {
      clientToken,
      expiresAt
    };
  }

  async linkOperatorGroup(
    request: OperatorGroupLinkRequestDto
  ): Promise<OperatorClaimMutationResultDto> {
    const remote = await this.requireResponse(
      `${OPERATOR_NETWORK_ROUTE}/claim/redeem`,
      this.http.post<RemoteOperatorClaimMutationResult>(
        `${this.operatorEndpoint}/claim/redeem`,
        {
          clientToken: request.clientToken.trim()
        },
        this.requestOptions()
      ).toPromise()
    );
    const status = this.toClaimStatus(remote.status);
    this.claimVerificationAvailable =
      status.verificationCapability === 'AVAILABLE';
    return {
      status,
      submission: this.toClaimSubmission(remote.submission),
      ...this.toLeaderboardMutation(remote)
    };
  }

  async loadRevenue(): Promise<OperatorRevenueDto> {
    return await this.requireResponse(
      OPERATOR_REVENUE_ROUTE,
      this.http.get<OperatorRevenueDto>(
        `${this.apiBaseUrl}${OPERATOR_REVENUE_ROUTE}`,
        this.requestOptions()
      ).toPromise()
    );
  }

  async synchronizeRevenue(): Promise<OperatorRevenueSyncDto> {
    return await this.requireResponse(
      `${OPERATOR_REVENUE_ROUTE}/synchronize`,
      this.http.post<OperatorRevenueSyncDto>(
        `${this.apiBaseUrl}${OPERATOR_REVENUE_ROUTE}/synchronize`,
        null,
        this.requestOptions()
      ).toPromise()
    );
  }

  revenueReportPage(query: ListQuery<OperatorRevenueReportFilters>, signal?: AbortSignal): Promise<OperatorRevenueReportPageDto> {
    return this.reportPage<OperatorRevenueReportDto>(OPERATOR_REVENUE_ROUTE, 'operator.revenue.delivery', query, signal);
  }

  requeueRevenueReport(reportId: string): Promise<OperatorRevenueReportDto> {
    return this.requeueReport<OperatorRevenueReportDto>(OPERATOR_REVENUE_ROUTE, 'operator.revenue.delivery', reportId);
  }

  async settlementPage(query: ListQuery<OperatorSettlementFilters>, signal?: AbortSignal): Promise<OperatorSettlementPageDto> {
    this.throwIfAborted(signal);
    const { limit, currencyCode, fromPeriod, throughPeriod, cursor } = OperatorSettlementBuilder.queryFilters(query);
    let params = new HttpParams()
      .set('includeSuperseded', Boolean(query.filters?.includeSuperseded))
      .set('limit', limit);
    if (currencyCode) {
      params = params.set('currencyCode', currencyCode);
    }
    if (fromPeriod) {
      params = params.set('fromPeriod', fromPeriod);
    }
    if (throughPeriod) {
      params = params.set('throughPeriod', throughPeriod);
    }
    if (cursor) {
      params = params
        .set('afterPeriod', cursor.afterPeriod)
        .set('afterSettlementId', cursor.afterSettlementId);
    }
    const result = await this.requireResponse(`${OPERATOR_REVENUE_ROUTE}/settlements`, this.http.get<RemoteOperatorSettlementPage>(`${this.apiBaseUrl}${OPERATOR_REVENUE_ROUTE}/settlements`, this.requestOptions(params)).toPromise());
    this.throwIfAborted(signal);
    if (!Array.isArray(result.items)) {
      throw new Error('operator.revenue.settlement.response.invalid');
    }
    const generatedAtIso = this.settlementText(result.generatedAtIso);
    if (!this.validIsoTimestamp(generatedAtIso)) {
      throw new Error('operator.revenue.settlement.response.invalid');
    }
    const nextAfterPeriod = this.settlementText(result.nextAfterPeriod);
    const nextAfterSettlementId = this.settlementText(result.nextAfterSettlementId);
    if (Boolean(nextAfterPeriod) !== Boolean(nextAfterSettlementId)) {
      throw new Error('operator.revenue.settlement.cursor.invalid');
    }
    const nextCursor = nextAfterPeriod
      ? OperatorSettlementBuilder.encodeSettlementCursor(nextAfterPeriod, nextAfterSettlementId)
      : null;
    const items = result.items.map(item => this.toSettlement(item));
    const pageOffset = Math.max(0, Math.trunc(Number(query.page) || 0)) * limit;
    return {
      items,
      total: pageOffset + items.length + (nextCursor ? 1 : 0),
      nextCursor,
      context: { generatedAtIso }
    };
  }

  async loadCommunityStatus(): Promise<OperatorCommunityStatusDto> {
    const params = new HttpParams().set('view', 'community').set('includeExpired', false).set('limit', 100);
    const { providers, page } = await this.requireResponse(
      OPERATOR_ANNOUNCEMENTS_ROUTE,
      this.http.get<{ providers: RemoteOperatorCommunityProvider[]; page: RemoteOperatorAnnouncementPage }>(
        `${this.operatorEndpoint}/announcements`, this.requestOptions(params)
      ).toPromise()
    ).catch(error => this.registrationError(error, 'community'));
    return {
      availability: 'INVISIBLE',
      updatedAt:
        page.snapshot.asOf?.trim()
        || page.snapshot.createdAt?.trim()
        || null,
      providers: providers.map(provider => this.toCommunityProvider(provider)),
      announcements: [...page.items]
        .sort((left, right) => Number(right.sequence) - Number(left.sequence))
        .map(item => this.toCommunityAnnouncement(item))
    };
  }

  private toCommunityProvider(
    provider: RemoteOperatorCommunityProvider
  ): OperatorCommunityProviderDto {
    const url = operatorHttpsLink(provider.url) ?? '';
    return {
      id: `${provider.id ?? ''}`.trim(),
      name: `${provider.name ?? ''}`.trim(),
      purpose: `${provider.purpose ?? ''}`.trim(),
      url,
      configured: provider.configured === true,
      available: provider.available === true && Boolean(url)
    };
  }

  private toCommunityAnnouncement(
    announcement: RemoteOperatorAnnouncement
  ): OperatorCommunityAnnouncementDto {
    const localization = this.announcementLocalization(announcement);
    const title = announcement.titleKey?.trim() || localization?.title?.trim()
      || announcement.announcementId;
    const body = announcement.bodyKey?.trim() || localization?.body?.trim() || '';
    const manifest = announcement.updateManifest;
    return {
      id: announcement.announcementId,
      kind: this.announcementKind(announcement.kind),
      severity: this.announcementSeverity(announcement.severity),
      status: this.announcementStatus(announcement),
      unread: true,
      title,
      body,
      publishedAt: announcement.publishedAt,
      expiresAt: announcement.expiresAt?.trim() || null,
      links: (announcement.links ?? []).map((link, index) => ({
        id: `${announcement.announcementId}:${link.relation || index}`,
        label: this.announcementLinkLabel(link.relation),
        url: link.url,
        verified: true
      })),
      update: manifest
        ? {
            version: manifest.releaseVersion,
            purpose: 'operator.community.announcement.update.verified.purpose',
            releaseNotes: [],
            artifact: {
              downloadUrl: manifest.artifactUrl,
              downloadUrlVerified: this.installableUpdate(manifest),
              sha256Digest: manifest.artifactSha256?.trim() || '',
              packageSigningKeyId:
                manifest.packageSigningKeyId?.trim() || '',
              signature: manifest.packageSignature?.trim() || '',
              signatureVerified:
                manifest.packageSignatureVerified === true,
              sizeBytes: Math.max(0, Number(manifest.artifactSizeBytes) || 0),
              compatibility: `v${manifest.minimumCompatibleVersion} – v${manifest.maximumCompatibleVersion}`
            }
          }
        : null
    };
  }

  private announcementLocalization(
    announcement: RemoteOperatorAnnouncement
  ): RemoteOperatorAnnouncementLocalization | null {
    const localizations = announcement.localizations ?? [];
    const language = this.i18n.currentLanguage().trim().toLowerCase();
    return localizations.find(item => item.locale?.trim().toLowerCase() === language)
      ?? localizations.find(
        item => item.locale?.trim().toLowerCase().split('-')[0] === language.split('-')[0]
      )
      ?? localizations.find(item => item.locale?.trim().toLowerCase() === 'en')
      ?? localizations[0]
      ?? null;
  }

  private announcementKind(value: string): OperatorCommunityAnnouncementKind {
    switch (value?.trim().toUpperCase()) {
      case 'UPDATE':
        return 'UPDATE';
      case 'MAINTENANCE':
        return 'MAINTENANCE';
      case 'SECURITY':
        return 'SECURITY';
      default:
        return 'GENERAL';
    }
  }

  private announcementSeverity(value: string): OperatorCommunityAnnouncementSeverity {
    switch (value?.trim().toUpperCase()) {
      case 'SUCCESS':
        return 'SUCCESS';
      case 'WARNING':
      case 'WARN':
        return 'WARNING';
      case 'CRITICAL':
      case 'ERROR':
        return 'CRITICAL';
      default:
        return 'INFO';
    }
  }

  private announcementStatus(
    announcement: RemoteOperatorAnnouncement
  ): OperatorCommunityAnnouncementStatus {
    const manifestStatus = announcement.updateManifest?.status?.trim().toUpperCase();
    if (manifestStatus === 'REVOKED' || manifestStatus === 'WITHDRAWN') {
      return 'WITHDRAWN';
    }
    if (
      manifestStatus === 'SUPERSEDED'
      || (
        announcement.expiresAt
        && Number.isFinite(Date.parse(announcement.expiresAt))
        && Date.parse(announcement.expiresAt) <= Date.now()
      )
    ) {
      return 'ARCHIVED';
    }
    return 'PUBLISHED';
  }

  private announcementLinkLabel(relation: string): string {
    const normalized = relation?.trim().toLowerCase();
    if (normalized === 'release-notes' || normalized === 'release_notes') {
      return 'operator.community.announcement.link.release.notes';
    }
    if (normalized === 'project') {
      return 'operator.community.announcement.link.project';
    }
    return normalized
      ? normalized.replace(/[-_]+/g, ' ').replace(/\b\w/g, value => value.toUpperCase())
      : 'operator.community.announcement.link.open';
  }

  private toClaimStatus(remote: RemoteOperatorClaimStatus): OperatorClaimStatusDto {
    const claimed = remote.claimed === true;
    const hasVerificationCapability =
      remote.verificationCapability === 'AVAILABLE'
      || remote.verificationCapability === 'BACKEND_UNAVAILABLE';
    const verificationStatus = remote.verificationStatus === 'PENDING_REVIEW'
      || remote.verificationStatus === 'APPROVED'
      || remote.verificationStatus === 'VERIFIED'
      || remote.verificationStatus === 'REJECTED'
      || remote.verificationStatus === 'WITHDRAWN'
      || remote.verificationStatus === 'NOT_SUBMITTED'
      ? remote.verificationStatus
      : claimed
        ? 'VERIFIED'
        : 'NOT_SUBMITTED';
    return {
      claimed,
      claimedAt: remote.claimedAt?.trim() || null,
      claimantUserId: remote.claimantUserId?.trim() || null,
      claimantName: remote.claimantName?.trim() || null,
      claimantAvatarUrl: operatorHttpsLink(remote.claimantAvatarUrl),
      operatorGroupId: remote.operatorGroupId?.trim() || null,
      activeLinkId: remote.activeLinkId?.trim() || null,
      sharePercent: Math.max(0, Number(remote.sharePercent) || 0),
      shareNumerator: remote.shareNumerator?.trim() || null,
      shareDenominator: remote.shareDenominator?.trim() || null,
      verificationCapability: hasVerificationCapability
        ? remote.verificationCapability!
        : 'BACKEND_UNAVAILABLE',
      verificationUnavailableReason: hasVerificationCapability
        ? remote.verificationUnavailableReason?.trim() || null
        : 'operator.claim.verification.backend.unavailable',
      verificationStatus,
      verificationSubmittedAt: remote.verificationSubmittedAt?.trim() || null,
      legalName: remote.legalName?.trim() || remote.claimantName?.trim() || null,
      eligibilityStatus: this.deploymentEligibilityStatus(
        remote.eligibilityStatus
      )
    };
  }

  private toClaimSubmission(
    remote: OperatorClaimRequestDto | null | undefined
  ): OperatorClaimRequestDto | null {
    if (!remote) {
      return null;
    }
    return {
      legalName: `${remote.legalName ?? ''}`,
      registrationNumber: `${remote.registrationNumber ?? ''}`,
      jurisdiction: `${remote.jurisdiction ?? ''}`,
      registeredAddress: `${remote.registeredAddress ?? ''}`,
      website: `${remote.website ?? ''}`,
      verificationContactName: `${remote.verificationContactName ?? ''}`,
      verificationContactRole: `${remote.verificationContactRole ?? ''}`,
      verificationContactEmail: `${remote.verificationContactEmail ?? ''}`,
      authorityAttested: remote.authorityAttested === true
    };
  }

  private requireClaimVerificationRequest(
    request: OperatorClaimRequestDto
  ): OperatorClaimRequestDto {
    const payload: OperatorClaimRequestDto = {
      legalName: `${request.legalName ?? ''}`.trim(),
      registrationNumber: `${request.registrationNumber ?? ''}`.trim(),
      jurisdiction: `${request.jurisdiction ?? ''}`.trim(),
      registeredAddress: `${request.registeredAddress ?? ''}`.trim(),
      website: normalizeOperatorWebsite(request.website),
      verificationContactName: `${request.verificationContactName ?? ''}`.trim(),
      verificationContactRole: `${request.verificationContactRole ?? ''}`.trim(),
      verificationContactEmail:
        `${request.verificationContactEmail ?? ''}`.trim().toLowerCase(),
      authorityAttested: request.authorityAttested === true
    };
    if (
      !payload.legalName
      || payload.legalName.length > 160
      || !payload.registrationNumber
      || payload.registrationNumber.length > 80
      || !payload.jurisdiction
      || payload.jurisdiction.length > 80
      || !payload.registeredAddress
      || payload.registeredAddress.length > 500
      || !payload.website
      || !payload.verificationContactName
      || payload.verificationContactName.length > 120
      || !payload.verificationContactRole
      || payload.verificationContactRole.length > 120
      || payload.verificationContactEmail.length > 254
      || !AppUtils.isEmail(payload.verificationContactEmail)
      || !payload.authorityAttested
    ) {
      throw new Error('operator.claim.verification.error.required');
    }
    return payload;
  }

  private toLeaderboardEntry(
    row: RemoteOperatorLeaderboardRow
  ): OperatorLeaderboardEntryDto {
    const group: OperatorLeaderboardGroup = row.view === 'founder'
      ? 'FOUNDER'
      : row.view === 'claimed'
        ? 'CLAIMED'
        : 'UNCLAIMED';
    const claimVerificationStatus =
      row.claimState?.trim().toLowerCase() === 'pending-review'
        ? 'PENDING_REVIEW'
        : row.claimState?.trim().toLowerCase() === 'rejected'
          ? 'REJECTED'
          : group === 'CLAIMED'
            ? 'APPROVED'
            : null;
    const eligibilityStatus = this.leaderboardEligibilityStatus(
      row.eligibilityStatus,
      group
    );
    const reportedShare =
      this.rational(row.shareNumerator, row.shareDenominator) * 100;
    return {
      id: row.rowId,
      nodeId: group === 'UNCLAIMED' ? row.rowId : null,
      label: row.label,
      group,
      verifiedWeight: this.rational(row.weightNumerator, row.weightDenominator),
      sharePercent:
        claimVerificationStatus !== 'PENDING_REVIEW'
        && (
          eligibilityStatus === 'SUSPENDED'
          || eligibilityStatus === 'INACTIVE'
        )
          ? 0
          : reportedShare,
      claimed: group !== 'UNCLAIMED',
      claimantUserId: null,
      claimantName: group === 'CLAIMED' ? row.label : null,
      claimantAvatarUrl: row.avatarUrl?.trim() || null,
      operatorGroupId: row.groupId?.trim() || null,
      deploymentCount: Math.max(0, Math.trunc(Number(row.deploymentCount) || 0)),
      eligibilityStatus,
      claimVerificationStatus
    };
  }

  private toLeaderboardDeployment(
    row: RemoteOperatorLeaderboardDeployment,
    expectedGroupId: string
  ): OperatorLeaderboardDeploymentDto {
    const claimState = this.leaderboardDeploymentClaimState(row.claimState);
    const eligibilityStatus = this.deploymentEligibilityStatus(
      row.eligibilityStatus
    );
    const reportedShare =
      this.rational(row.shareNumerator, row.shareDenominator) * 100;
    return {
      deploymentId: row.deploymentId?.trim() || '',
      groupId: row.groupId?.trim() || expectedGroupId,
      claimState,
      eligibilityStatus,
      membershipState: this.leaderboardDeploymentMembershipState(
        row.membershipState
      ),
      verifiedWeight: this.rational(
        row.weightNumerator,
        row.weightDenominator
      ),
      sharePercent:
        claimState !== 'pending-review'
        && eligibilityStatus !== 'ACTIVE'
          ? 0
          : reportedShare
    };
  }

  private leaderboardDeploymentClaimState(
    value: string
  ): OperatorLeaderboardDeploymentClaimState {
    switch (value?.trim().toLowerCase()) {
      case 'pending-review':
        return 'pending-review';
      case 'approved':
        return 'approved';
      case 'rejected':
        return 'rejected';
      case 'withdrawn':
        return 'withdrawn';
      default:
        return 'claimed';
    }
  }

  private leaderboardDeploymentMembershipState(
    value: string
  ): OperatorLeaderboardDeploymentMembershipState {
    return value?.trim().toLowerCase() === 'owner'
      ? 'owner'
      : 'linked';
  }

  private leaderboardEligibilityStatus(
    value: string | null | undefined,
    group: OperatorLeaderboardGroup
  ): OperatorClaimEligibilityStatus {
    const normalized = `${value ?? ''}`.trim().toLowerCase();
    if (normalized === 'active') {
      return 'ACTIVE';
    }
    if (normalized === 'suspended') {
      return 'SUSPENDED';
    }
    if (normalized === 'partially-suspended') {
      return 'PARTIALLY_SUSPENDED';
    }
    if (normalized === 'inactive') {
      return 'INACTIVE';
    }
    if (group !== 'FOUNDER') {
      return 'INACTIVE';
    }
    throw new Error('operator.leaderboard.error.eligibility.invalid');
  }

  private deploymentEligibilityStatus(
    value: string | null | undefined
  ): OperatorDeploymentEligibilityStatus {
    switch (`${value ?? ''}`.trim().toLowerCase()) {
      case 'active':
        return 'ACTIVE';
      case 'suspended':
        return 'SUSPENDED';
      default:
        return 'INACTIVE';
    }
  }

  private toRegistryMutationResult(
    result: RemoteOperatorRegistryMutationResult
  ): OperatorRegistryMutationResultDto {
    return {
      status: result.status,
      ...this.toLeaderboardMutation(result),
      created: result.created === true
    };
  }

  private toLeaderboardMutation(
    result: {
      leaderboardEntry: RemoteOperatorLeaderboardRow | null;
      leaderboardUpserts?: RemoteOperatorLeaderboardRow[] | null;
      removedLeaderboardEntryIds: string[];
      leaderboardTotalDelta?: number | null;
    }
  ): OperatorLeaderboardMutationDto {
    const leaderboardEntry = result.leaderboardEntry
      ? this.toLeaderboardEntry(result.leaderboardEntry)
      : null;
    const upsertsById = new Map<string, OperatorLeaderboardEntryDto>();
    for (const row of result.leaderboardUpserts ?? (
      result.leaderboardEntry ? [result.leaderboardEntry] : []
    )) {
      const entry = row === result.leaderboardEntry && leaderboardEntry
        ? leaderboardEntry
        : this.toLeaderboardEntry(row);
      const id = entry.id.trim();
      if (id) {
        upsertsById.set(id, entry);
      }
    }
    const totalDelta = Number(result.leaderboardTotalDelta);
    return {
      leaderboardEntry,
      leaderboardUpserts: [...upsertsById.values()],
      removedLeaderboardEntryIds: this.normalizedEntryIds(
        result.removedLeaderboardEntryIds
      ),
      leaderboardTotalDelta: Number.isFinite(totalDelta)
        ? Math.trunc(totalDelta)
        : 0
    };
  }

  private normalizedEntryIds(
    source: readonly string[] | null | undefined
  ): string[] {
    return [...new Set(
      (source ?? [])
        .map(id => `${id ?? ''}`.trim())
        .filter(Boolean)
    )];
  }

  private toLeaderboardSummaries(
    snapshot: RemoteOperatorLeaderboardSnapshot,
    items: readonly OperatorLeaderboardEntryDto[]
  ): OperatorLeaderboardGroupSummaryDto[] {
    const founderWeight = this.rational(
      snapshot.founderUnitsNumerator,
      snapshot.founderUnitsDenominator
    );
    const measuredWeight = this.rational(
      snapshot.measuredWeightNumerator,
      snapshot.measuredWeightDenominator
    );
    const claimedWeight = this.rational(
      snapshot.claimedWeightNumerator,
      snapshot.claimedWeightDenominator
    );
    const founderShare = this.rational(
      snapshot.founderShareNumerator,
      snapshot.founderShareDenominator
    ) * 100;
    const values: Record<
      OperatorLeaderboardGroup,
      { verifiedWeight: number; sharePercent: number }
    > = {
      FOUNDER: {
        verifiedWeight: founderWeight,
        sharePercent: founderShare
      },
      CLAIMED: {
        verifiedWeight: claimedWeight,
        sharePercent: claimedWeight > 0 ? Math.max(0, 100 - founderShare) : 0
      },
      UNCLAIMED: {
        verifiedWeight: Math.max(0, measuredWeight - claimedWeight),
        sharePercent: 0
      }
    };
    const counts = { FOUNDER: 0, CLAIMED: 0, UNCLAIMED: 0 };
    for (const item of items) counts[item.group]++;
    return (['FOUNDER', 'CLAIMED', 'UNCLAIMED'] as const).map(group => ({
      group,
      itemCount: counts[group],
      ...values[group]
    }));
  }

  private rational(numerator: string, denominator: string): number {
    const top = Number(numerator);
    const bottom = Number(denominator);
    if (!Number.isFinite(top) || !Number.isFinite(bottom) || bottom === 0) {
      return 0;
    }
    return top / bottom;
  }

  private toSnapshotBoundary(
    snapshot: RemoteOperatorLeaderboardSnapshot
  ): OperatorLeaderboardSnapshotBoundaryDto {
    if (!snapshot) {
      throw new Error('operator.leaderboard.error.snapshot.invalid');
    }
    const boundary: OperatorLeaderboardSnapshotBoundaryDto = {
      throughPeriod: `${snapshot.throughPeriod ?? ''}`.trim(),
      throughLedgerIndex: Number(snapshot.throughLedgerIndex),
      throughAuditIndex: Number(snapshot.throughAuditIndex),
      throughReviewIndex: Number(snapshot.throughReviewIndex),
      throughEligibilityIndex: Number(snapshot.throughEligibilityIndex),
      throughTransferEventIndex:
        Number(snapshot.throughTransferEventIndex),
      ledgerHeadHash: `${snapshot.ledgerHeadHash ?? ''}`.trim(),
      auditHeadHash: `${snapshot.auditHeadHash ?? ''}`.trim(),
      reviewHeadHash: `${snapshot.reviewHeadHash ?? ''}`.trim(),
      eligibilityHeadHash: `${snapshot.eligibilityHeadHash ?? ''}`.trim(),
      transferEventHeadHash:
        `${snapshot.transferEventHeadHash ?? ''}`.trim()
    };
    if (
      !/^\d{4}-(0[1-9]|1[0-2])$/.test(boundary.throughPeriod)
      || !this.validSnapshotIndex(boundary.throughLedgerIndex)
      || !this.validSnapshotIndex(boundary.throughAuditIndex)
      || !this.validSnapshotIndex(boundary.throughReviewIndex)
      || !this.validSnapshotIndex(boundary.throughEligibilityIndex)
      || !this.validSnapshotIndex(boundary.throughTransferEventIndex)
      || !this.validSnapshotHash(boundary.ledgerHeadHash)
      || !this.validSnapshotHash(boundary.auditHeadHash)
      || !this.validSnapshotHash(boundary.reviewHeadHash)
      || !this.validSnapshotHash(boundary.eligibilityHeadHash)
      || !this.validSnapshotHash(boundary.transferEventHeadHash)
    ) {
      throw new Error('operator.leaderboard.error.snapshot.invalid');
    }
    return boundary;
  }

  private cursorSnapshotBoundary(
    state: OperatorLeaderboardCursorState
  ): OperatorLeaderboardSnapshotBoundaryDto | null {
    const values = [
      state.throughPeriod,
      state.throughLedgerIndex,
      state.throughAuditIndex,
      state.throughReviewIndex,
      state.throughEligibilityIndex,
      state.throughTransferEventIndex,
      state.ledgerHeadHash,
      state.auditHeadHash,
      state.reviewHeadHash,
      state.eligibilityHeadHash,
      state.transferEventHeadHash
    ];
    if (values.every(value => value === null)) {
      return null;
    }
    if (values.some(value => value === null)) {
      throw new Error('operator.leaderboard.error.cursor.invalid');
    }
    return this.toSnapshotBoundary({
      throughPeriod: state.throughPeriod!,
      throughLedgerIndex: state.throughLedgerIndex!,
      throughAuditIndex: state.throughAuditIndex!,
      throughReviewIndex: state.throughReviewIndex!,
      throughEligibilityIndex: state.throughEligibilityIndex!,
      throughTransferEventIndex: state.throughTransferEventIndex!,
      ledgerHeadHash: state.ledgerHeadHash!,
      auditHeadHash: state.auditHeadHash!,
      reviewHeadHash: state.reviewHeadHash!,
      eligibilityHeadHash: state.eligibilityHeadHash!,
      transferEventHeadHash: state.transferEventHeadHash!
    } as RemoteOperatorLeaderboardSnapshot);
  }

  private sameSnapshotBoundary(
    left: OperatorLeaderboardSnapshotBoundaryDto,
    right: OperatorLeaderboardSnapshotBoundaryDto
  ): boolean {
    return left.throughPeriod === right.throughPeriod
      && left.throughLedgerIndex === right.throughLedgerIndex
      && left.throughAuditIndex === right.throughAuditIndex
      && left.throughReviewIndex === right.throughReviewIndex
      && left.throughEligibilityIndex === right.throughEligibilityIndex
      && left.throughTransferEventIndex === right.throughTransferEventIndex
      && left.ledgerHeadHash === right.ledgerHeadHash
      && left.auditHeadHash === right.auditHeadHash
      && left.reviewHeadHash === right.reviewHeadHash
      && left.eligibilityHeadHash === right.eligibilityHeadHash
      && left.transferEventHeadHash === right.transferEventHeadHash;
  }

  private validSnapshotIndex(value: number): boolean {
    return Number.isSafeInteger(value) && value >= 0;
  }

  private validSnapshotHash(value: string): boolean {
    return /^sha256:[0-9a-f]{64}$/.test(value);
  }

  private encodeLeaderboardCursor(state: OperatorLeaderboardCursorState): string {
    return `operator-http:${encodeURIComponent(JSON.stringify(state))}`;
  }

  private decodeLeaderboardCursor(
    cursor: string | null | undefined
  ): OperatorLeaderboardCursorState {
    const value = `${cursor ?? ''}`.trim();
    if (!value) {
      return {
        viewIndex: 0,
        viewCursor: null,
        throughPeriod: null,
        throughLedgerIndex: null,
        throughAuditIndex: null,
        throughReviewIndex: null,
        throughEligibilityIndex: null,
        throughTransferEventIndex: null,
        ledgerHeadHash: null,
        auditHeadHash: null,
        reviewHeadHash: null,
        eligibilityHeadHash: null,
        transferEventHeadHash: null,
        emitted: 0
      };
    }
    if (!value.startsWith('operator-http:')) {
      throw new Error('operator.leaderboard.error.cursor.invalid');
    }
    try {
      const parsed = JSON.parse(
        decodeURIComponent(value.slice('operator-http:'.length))
      ) as Partial<OperatorLeaderboardCursorState>;
      const viewIndex = Math.trunc(Number(parsed.viewIndex));
      const emitted = Math.max(0, Math.trunc(Number(parsed.emitted) || 0));
      if (
        !Number.isFinite(viewIndex)
        || viewIndex < 0
        || viewIndex >= LEADERBOARD_VIEWS.length
      ) {
        throw new Error();
      }
      const throughPeriod = typeof parsed.throughPeriod === 'string'
        ? parsed.throughPeriod
        : null;
      const throughLedgerIndex = this.cursorIndex(parsed.throughLedgerIndex);
      const throughAuditIndex = this.cursorIndex(parsed.throughAuditIndex);
      const throughReviewIndex = this.cursorIndex(parsed.throughReviewIndex);
      const throughEligibilityIndex = this.cursorIndex(
        parsed.throughEligibilityIndex
      );
      const ledgerHeadHash = this.cursorHash(parsed.ledgerHeadHash);
      const auditHeadHash = this.cursorHash(parsed.auditHeadHash);
      const reviewHeadHash = this.cursorHash(parsed.reviewHeadHash);
      const eligibilityHeadHash = this.cursorHash(parsed.eligibilityHeadHash);
      const hasTransferIndex = Object.prototype.hasOwnProperty.call(
        parsed,
        'throughTransferEventIndex'
      );
      const hasTransferHash = Object.prototype.hasOwnProperty.call(
        parsed,
        'transferEventHeadHash'
      );
      const completeLegacyBoundary = [
        throughPeriod,
        throughLedgerIndex,
        throughAuditIndex,
        throughReviewIndex,
        throughEligibilityIndex,
        ledgerHeadHash,
        auditHeadHash,
        reviewHeadHash,
        eligibilityHeadHash
      ].every(entry => entry !== null);
      const throughTransferEventIndex =
        !hasTransferIndex && !hasTransferHash && completeLegacyBoundary
          ? 0
          : this.cursorIndex(parsed.throughTransferEventIndex);
      const transferEventHeadHash =
        !hasTransferIndex && !hasTransferHash && completeLegacyBoundary
          ? ZERO_SHA256_HASH
          : this.cursorHash(parsed.transferEventHeadHash);
      return {
        viewIndex,
        viewCursor: typeof parsed.viewCursor === 'string'
          ? parsed.viewCursor
          : null,
        throughPeriod,
        throughLedgerIndex,
        throughAuditIndex,
        throughReviewIndex,
        throughEligibilityIndex,
        throughTransferEventIndex,
        ledgerHeadHash,
        auditHeadHash,
        reviewHeadHash,
        eligibilityHeadHash,
        transferEventHeadHash,
        emitted
      };
    } catch {
      throw new Error('operator.leaderboard.error.cursor.invalid');
    }
  }

  private cursorIndex(value: unknown): number | null {
    if (value === null || value === undefined) {
      return null;
    }
    const normalized = Number(value);
    if (!this.validSnapshotIndex(normalized)) {
      throw new Error();
    }
    return normalized;
  }

  private cursorHash(value: unknown): string | null {
    if (value === null || value === undefined) {
      return null;
    }
    const normalized = `${value}`.trim();
    if (!this.validSnapshotHash(normalized)) {
      throw new Error();
    }
    return normalized;
  }

  private toSettlement(
    source: RemoteOperatorSettlement
  ): OperatorSettlementDto {
    const settlementId = this.settlementText(source.settlementId);
    const period = this.settlementText(source.period);
    const currencyCode =
      this.settlementText(source.currencyCode).toUpperCase();
    const revision = this.settlementInteger(source.revision);
    const supersedesSettlementId =
      this.settlementText(source.supersedesSettlementId) || null;
    const beneficiaryType =
      this.settlementText(source.beneficiaryType);
    const beneficiaryId = this.settlementText(source.beneficiaryId);
    const shareNumerator = this.settlementText(source.shareNumerator);
    const shareDenominator = this.settlementText(source.shareDenominator);
    const fractionDigits = this.settlementInteger(source.fractionDigits);
    const networkPoolMinor =
      this.settlementInteger(source.networkPoolMinor);
    const networkPoolAllocationMinor =
      this.settlementInteger(source.networkPoolAllocationMinor);
    const ttmCommissionBasisMinor =
      this.settlementInteger(source.ttmCommissionBasisMinor);
    const ttmNetworkCommissionPoolMinor =
      this.settlementInteger(source.ttmNetworkCommissionPoolMinor);
    const indicativeNetworkValueMinor =
      this.settlementInteger(source.indicativeNetworkValueMinor);
    const indicativeValueAllocationMinor =
      this.settlementInteger(source.indicativeValueAllocationMinor);
    const baseValuationMultiplierBasisPoints =
      this.settlementInteger(source.baseValuationMultiplierBasisPoints);
    const recentThreeMonthAverageMinor =
      this.settlementInteger(source.recentThreeMonthAverageMinor);
    const priorThreeMonthAverageMinor =
      this.settlementInteger(source.priorThreeMonthAverageMinor);
    const earlierThreeMonthAverageMinor =
      this.settlementInteger(source.earlierThreeMonthAverageMinor);
    const recentGrowthBasisPoints =
      this.settlementInteger(source.recentGrowthBasisPoints);
    const priorGrowthBasisPoints =
      this.settlementInteger(source.priorGrowthBasisPoints);
    const accelerationBasisPoints =
      this.settlementInteger(source.accelerationBasisPoints);
    const valuationAdjustmentBasisPoints =
      this.settlementInteger(source.valuationAdjustmentBasisPoints);
    const effectiveValuationMultiplierBasisPoints =
      this.settlementInteger(source.effectiveValuationMultiplierBasisPoints);
    const throughLedgerIndex =
      this.settlementInteger(source.throughLedgerIndex);
    const throughAuditIndex =
      this.settlementInteger(source.throughAuditIndex);
    const throughReviewIndex =
      this.settlementInteger(source.throughReviewIndex);
    const throughEligibilityIndex =
      this.settlementInteger(source.throughEligibilityIndex);
    const valuationRulesetVersion =
      this.settlementText(source.valuationRulesetVersion);
    const sourceFingerprint =
      this.settlementText(source.sourceFingerprint);
    const settlementHash = this.settlementText(source.settlementHash);
    const acceptedAtIso = this.settlementText(source.acceptedAtIso);
    if (
      !/^stl_[0-9a-f]{32}$/.test(settlementId)
      || !OperatorSettlementBuilder.validSettlementPeriod(period)
      || !/^[A-Z]{3}$/.test(currencyCode)
      || ![
        fractionDigits,
        revision,
        networkPoolMinor,
        networkPoolAllocationMinor,
        ttmCommissionBasisMinor,
        ttmNetworkCommissionPoolMinor,
        indicativeNetworkValueMinor,
        indicativeValueAllocationMinor,
        baseValuationMultiplierBasisPoints,
        recentThreeMonthAverageMinor,
        priorThreeMonthAverageMinor,
        earlierThreeMonthAverageMinor,
        recentGrowthBasisPoints,
        priorGrowthBasisPoints,
        accelerationBasisPoints,
        valuationAdjustmentBasisPoints,
        effectiveValuationMultiplierBasisPoints,
        throughLedgerIndex,
        throughAuditIndex,
        throughReviewIndex,
        throughEligibilityIndex
      ].every(value => Number.isSafeInteger(value))
      || fractionDigits < 0
      || fractionDigits > 6
      || revision < 1
      || (
        revision === 1
          ? supersedesSettlementId !== null
          : !supersedesSettlementId
            || !/^stl_[0-9a-f]{32}$/.test(supersedesSettlementId)
      )
      || beneficiaryType !== 'OPERATOR_GROUP'
      || !/^opg_[0-9a-f]{32}$/.test(beneficiaryId)
      || !this.validSettlementShare(
        shareNumerator,
        shareDenominator
      )
      || networkPoolMinor < 0
      || networkPoolAllocationMinor < 0
      || networkPoolAllocationMinor > networkPoolMinor
      || ttmCommissionBasisMinor < 0
      || ttmNetworkCommissionPoolMinor < 0
      || indicativeNetworkValueMinor < 0
      || indicativeValueAllocationMinor < 0
      || indicativeValueAllocationMinor > indicativeNetworkValueMinor
      || valuationRulesetVersion
        !== 'three-month-acceleration-valuation-v1'
      || baseValuationMultiplierBasisPoints <= 0
      || recentThreeMonthAverageMinor < 0
      || priorThreeMonthAverageMinor < 0
      || earlierThreeMonthAverageMinor < 0
      || !this.settlementWithin(
        recentGrowthBasisPoints,
        -10_000,
        20_000
      )
      || !this.settlementWithin(
        priorGrowthBasisPoints,
        -10_000,
        20_000
      )
      || !this.settlementWithin(
        accelerationBasisPoints,
        -10_000,
        10_000
      )
      || !this.settlementWithin(
        valuationAdjustmentBasisPoints,
        -2_500,
        2_500
      )
      || effectiveValuationMultiplierBasisPoints <= 0
      || !this.validSettlementDerivation({
        ttmCommissionBasisMinor,
        ttmNetworkCommissionPoolMinor,
        indicativeNetworkValueMinor,
        baseValuationMultiplierBasisPoints,
        recentThreeMonthAverageMinor,
        priorThreeMonthAverageMinor,
        earlierThreeMonthAverageMinor,
        recentGrowthBasisPoints,
        priorGrowthBasisPoints,
        accelerationBasisPoints,
        valuationAdjustmentBasisPoints,
        effectiveValuationMultiplierBasisPoints
      })
      || source.valuationIsNonBinding !== true
      || throughLedgerIndex <= 0
      || throughAuditIndex < 0
      || throughReviewIndex < 0
      || throughEligibilityIndex < 0
      || !this.validSnapshotHash(sourceFingerprint)
      || !this.validSnapshotHash(settlementHash)
      || !this.validIsoTimestamp(acceptedAtIso)
    ) {
      throw new Error('operator.revenue.settlement.response.invalid');
    }
    return {
      settlementId,
      period,
      currencyCode,
      fractionDigits,
      revision,
      supersedesSettlementId,
      beneficiaryType: 'OPERATOR_GROUP',
      beneficiaryId,
      shareNumerator,
      shareDenominator,
      networkPoolMinor,
      networkPoolAllocationMinor,
      ttmCommissionBasisMinor,
      ttmNetworkCommissionPoolMinor,
      indicativeNetworkValueMinor,
      indicativeValueAllocationMinor,
      valuationRulesetVersion,
      baseValuationMultiplierBasisPoints,
      recentThreeMonthAverageMinor,
      priorThreeMonthAverageMinor,
      earlierThreeMonthAverageMinor,
      recentGrowthBasisPoints,
      priorGrowthBasisPoints,
      accelerationBasisPoints,
      valuationAdjustmentBasisPoints,
      effectiveValuationMultiplierBasisPoints,
      valuationIsNonBinding: true,
      throughLedgerIndex,
      throughAuditIndex,
      throughReviewIndex,
      throughEligibilityIndex,
      sourceFingerprint,
      settlementHash,
      acceptedAtIso
    };
  }

  private settlementText(value: unknown): string {
    return typeof value === 'string' ? value.trim() : '';
  }

  private settlementInteger(value: unknown): number {
    const normalized = Number(value);
    return Number.isSafeInteger(normalized)
      ? normalized
      : Number.NaN;
  }

  private validSettlementShare(
    numerator: string,
    denominator: string
  ): boolean {
    if (
      !/^(0|[1-9]\d*)$/.test(numerator)
      || !/^[1-9]\d*$/.test(denominator)
    ) {
      return false;
    }
    try {
      const top = BigInt(numerator);
      const bottom = BigInt(denominator);
      return top <= bottom
        && this.settlementGreatestCommonDivisor(top, bottom) === 1n;
    } catch {
      return false;
    }
  }

  private settlementGreatestCommonDivisor(
    left: bigint,
    right: bigint
  ): bigint {
    let current = left;
    let next = right;
    while (next !== 0n) {
      const remainder = current % next;
      current = next;
      next = remainder;
    }
    return current;
  }

  private settlementWithin(
    value: number,
    minimum: number,
    maximum: number
  ): boolean {
    return Number.isSafeInteger(value)
      && value >= minimum
      && value <= maximum;
  }

  private validSettlementDerivation(source: {
    ttmCommissionBasisMinor: number;
    ttmNetworkCommissionPoolMinor: number;
    indicativeNetworkValueMinor: number;
    baseValuationMultiplierBasisPoints: number;
    recentThreeMonthAverageMinor: number;
    priorThreeMonthAverageMinor: number;
    earlierThreeMonthAverageMinor: number;
    recentGrowthBasisPoints: number;
    priorGrowthBasisPoints: number;
    accelerationBasisPoints: number;
    valuationAdjustmentBasisPoints: number;
    effectiveValuationMultiplierBasisPoints: number;
  }): boolean {
    const priorGrowth = this.settlementGrowthBasisPoints(
      source.earlierThreeMonthAverageMinor,
      source.priorThreeMonthAverageMinor
    );
    const recentGrowth = this.settlementGrowthBasisPoints(
      source.priorThreeMonthAverageMinor,
      source.recentThreeMonthAverageMinor
    );
    const acceleration = this.settlementClamp(
      recentGrowth - priorGrowth,
      -10_000n,
      10_000n
    );
    const adjustment = this.settlementClamp(
      recentGrowth / 4n + acceleration / 4n,
      -2_500n,
      2_500n
    );
    const baseMultiplier =
      BigInt(source.baseValuationMultiplierBasisPoints);
    const effectiveMultiplier =
      baseMultiplier * (10_000n + adjustment) / 10_000n;
    const ttmBasis = BigInt(source.ttmCommissionBasisMinor);
    const ttmPool = ttmBasis * 500n / 10_000n;
    const indicativeValue =
      ttmBasis * effectiveMultiplier / 10_000n;
    return priorGrowth === BigInt(source.priorGrowthBasisPoints)
      && recentGrowth === BigInt(source.recentGrowthBasisPoints)
      && acceleration === BigInt(source.accelerationBasisPoints)
      && adjustment === BigInt(source.valuationAdjustmentBasisPoints)
      && effectiveMultiplier
        === BigInt(source.effectiveValuationMultiplierBasisPoints)
      && ttmPool === BigInt(source.ttmNetworkCommissionPoolMinor)
      && indicativeValue === BigInt(source.indicativeNetworkValueMinor);
  }

  private settlementGrowthBasisPoints(
    previous: number,
    current: number
  ): bigint {
    const previousValue = BigInt(previous);
    const currentValue = BigInt(current);
    if (previousValue === 0n) {
      return currentValue === 0n ? 0n : 20_000n;
    }
    return this.settlementClamp(
      (currentValue - previousValue) * 10_000n / previousValue,
      -10_000n,
      20_000n
    );
  }

  private settlementClamp(
    value: bigint,
    minimum: bigint,
    maximum: bigint
  ): bigint {
    return value < minimum
      ? minimum
      : value > maximum
        ? maximum
        : value;
  }

  private validIsoTimestamp(value: string): boolean {
    return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/
      .test(value)
      && Number.isFinite(Date.parse(value));
  }

  private throwIfAborted(signal?: AbortSignal): void {
    if (!signal?.aborted) {
      return;
    }
    const error = new Error('operator.request.aborted');
    error.name = 'AbortError';
    throw error;
  }
}
