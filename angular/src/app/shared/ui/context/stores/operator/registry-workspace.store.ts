import { AppUtils } from '@fssrepository/myscoutee-base/app/shared/core/base/app-utils';
import { Injectable, computed, inject, signal } from '@angular/core';

import { WorkspaceDeploymentConfigurationService } from '../../../../core/base/services/platform/workspace-deployment-configuration.service';
import { OperatorRegistryService } from '../../../../core/base/services/operator/operator-registry.service';
import { PaymentConfigurationMapper } from '../../../../core/base/mappers/operator/payment-configuration.mapper';
import type { ListQuery } from '@fssrepository/myscoutee-components';
import type {
  OperatorGroupingTokenDto,
  OperatorClaimRequestDto,
  OperatorClaimStatusDto,
  OperatorCommunityAvailability,
  OperatorCommunityStatusDto,
  OperatorConfigurationDto,
  OperatorConfigurationSaveRequestDto,
  OperatorRevenueDto,
  OperatorRevenueReportDto,
  OperatorRevenueReportFilters,
  OperatorRevenueReportPageDto,
  OperatorRevenueSyncDto,
  OperatorSettlementFilters,
  OperatorSettlementPageDto
} from '../../../../core/contracts/operator/workspace-operator.interface';
import { OperatorLeaderboardStore } from './operator-leaderboard.store';
import { WorkspaceUserProfileStore } from '../profile/workspace-user-profile.store';

import { OperatorSettings, operatorDraft, type OperatorWorkspaceBusyAction as SettingsAction } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/operator/operator-settings';

type PaymentAction = 'register-payment' | 'save-exchange-rates';
type RegistryAction = PaymentAction
  | 'load-workspace' | 'load-claim' | 'claim-share' | 'issue-grouping-token' | 'link-operator-group'
  | 'load-revenue' | 'synchronize-revenue' | 'requeue-revenue-report' | 'load-community' | 'set-community';

export type OperatorWorkspaceBusyAction = SettingsAction | RegistryAction;

@Injectable({
  providedIn: 'root'
})
export class RegistryWorkspaceStore extends OperatorSettings<
  OperatorConfigurationDto, OperatorConfigurationSaveRequestDto, RegistryAction, PaymentAction
> {
  protected get updateService() { return this.service; }

  protected override isConfigurationAction(action: string): boolean {
    return action === 'register-payment' || action === 'save-exchange-rates' || super.isConfigurationAction(action);
  }

  protected override additionalChanges(configuration: OperatorConfigurationDto, draft: OperatorConfigurationSaveRequestDto): boolean {
    return (draft.payment.providerId ?? '') !== (configuration.payment.providerId ?? '')
      || draft.payment.publicBaseUrl.trim()
        !== (configuration.payment.publicBaseUrl ?? '')
      || (draft.payment.exchangeRateUrl ?? '').trim() !== (configuration.payment.exchangeRateUrl ?? '')
      || draft.payment.merchantAccount.trim()
        !== (configuration.payment.merchantAccount ?? '')
      || Boolean(draft.payment.credential.trim());
  }

  protected override extraValidation(action: string): string | null {
    return action === 'register-payment' ? this.configurationPaymentValidationKey() : null;
  }

  protected override prepareDraft(draft: OperatorConfigurationSaveRequestDto): OperatorConfigurationSaveRequestDto {
    const next = super.prepareDraft(draft);
    next.payment.publicBaseUrl = PaymentConfigurationMapper.publicBaseUrl(draft.payment.publicBaseUrl)
      || draft.payment.publicBaseUrl.trim();
    next.payment.merchantAccount = PaymentConfigurationMapper.paymentMerchantAccount(draft.payment.merchantAccount);
    return next;
  }

  protected override applyDeployment(configuration: OperatorConfigurationDto): void {
    super.applyDeployment(configuration);
    this.deploymentConfiguration.applyPaymentProviderId(configuration.payment.providerId);
  }

  override clearFeedback(): void {
    this.revenueRef.set(null);
    this.revenueSyncRef.set(null);
    this.revenueSettlementInitialPageRef.set(null);
    this.revenueSettlementAvailableRef.set(null);
    super.clearFeedback();
  }

  protected override clearCredentials(draft: OperatorConfigurationSaveRequestDto) {
    return { ...draft, payment: { ...draft.payment, credential: '' } };
  }

  protected override reset(): void {
    this.claimStatusRef.set(null);
    this.claimDraftRef.set(this.emptyClaimDraft());
    this.groupingTokenRef.set(null);
    this.groupTokenInputRef.set('');
    this.communityRef.set(null);
    super.reset();
  }

  protected readonly service = inject(OperatorRegistryService);

  private readonly leaderboard = inject(OperatorLeaderboardStore);
  protected readonly userProfileStore = inject(WorkspaceUserProfileStore);
  protected readonly deploymentConfiguration = inject(WorkspaceDeploymentConfigurationService);

  private readonly claimStatusRef = signal<OperatorClaimStatusDto | null>(null);
  private readonly claimDraftRef = signal<OperatorClaimRequestDto>(
    this.emptyClaimDraft()
  );
  private readonly groupingTokenRef = signal<OperatorGroupingTokenDto | null>(null);
  private readonly groupTokenInputRef = signal('');

  private readonly revenueRef = signal<OperatorRevenueDto | null>(null);
  private readonly revenueSyncRef = signal<OperatorRevenueSyncDto | null>(null);
  private readonly revenueSettlementInitialPageRef =
    signal<OperatorSettlementPageDto | null>(null);
  private readonly revenueSettlementAvailableRef =
    signal<boolean | null>(null);
  private readonly communityRef = signal<OperatorCommunityStatusDto | null>(null);

  readonly claimStatus = this.claimStatusRef.asReadonly();
  readonly claimDraft = this.claimDraftRef.asReadonly();
  readonly groupingToken = this.groupingTokenRef.asReadonly();
  readonly groupTokenInput = this.groupTokenInputRef.asReadonly();

  readonly revenue = this.revenueRef.asReadonly();
  readonly revenueSync = this.revenueSyncRef.asReadonly();
  readonly revenueSettlementAvailable =
    this.revenueSettlementAvailableRef.asReadonly();
  readonly community = this.communityRef.asReadonly();

  readonly claimCompanyReady = computed(() => {
    const status = this.claimStatusRef();
    const draft = this.claimDraftRef();
    return (
      status?.verificationCapability === 'AVAILABLE'
      && status.verificationStatus !== 'PENDING_REVIEW'
      && !status.claimed
      && Boolean(draft.legalName.trim())
      && Boolean(draft.registrationNumber.trim())
      && Boolean(draft.jurisdiction.trim())
      && Boolean(draft.registeredAddress.trim())
      && Boolean(draft.verificationContactName.trim())
      && Boolean(draft.verificationContactRole.trim())
      && AppUtils.isEmail(draft.verificationContactEmail.trim())
      && this.validPublicWebsite(draft.website)
      && draft.authorityAttested
    );
  });
  readonly claimClientCodeReady = computed(
    () => Boolean(this.groupTokenInputRef().trim())
  );
  readonly claimVerificationReady = computed(() => this.claimCompanyReady());

  readonly configurationPaymentValidationKey = computed(() =>
    PaymentConfigurationMapper.paymentValidationKey(
      this.configurationDraftRef()?.payment
    )
  );
  readonly configurationPaymentReady = computed(() => Boolean(
    this.configurationDraftRef()?.payment.providerId
    && this.configurationPaymentValidationKey() === null
  ));

  async loadInitialWorkspace(): Promise<void> {
    const settled = await this.run(
      'load-workspace',
      () => Promise.allSettled([
        this.service.loadClaimStatus(),
        this.service.loadCommunityStatus()
      ])
    );
    if (!settled) {
      return;
    }
    const [claimResult, communityResult] = settled;
    if (claimResult.status === 'fulfilled') {
      this.applyClaimOverview(claimResult.value);
    }
    if (communityResult.status === 'fulfilled') {
      this.communityRef.set(communityResult.value);
    }
    const failure = settled.find(
      (result): result is PromiseRejectedResult => result.status === 'rejected'
    );
    if (failure) {
      this.errorRef.set(this.messageFromError(failure.reason));
    }
  }

  async loadClaimStatus(
    force = false
  ): Promise<OperatorClaimStatusDto | null> {
    const cached = this.claimStatusRef();
    if (cached && !force) {
      return cached;
    }
    const overview = await this.run('load-claim', () => this.service.loadClaimStatus());
    if (overview) {
      this.applyClaimOverview(overview);
    }
    return overview?.status ?? null;
  }

  async issueGroupingToken(): Promise<OperatorGroupingTokenDto | null> {
    const result = await this.run(
      'issue-grouping-token',
      () => this.service.issueGroupingToken()
    );
    if (result) {
      this.groupingTokenRef.set(result);
      this.noticeRef.set('operator.group.token.issued');
    }
    return result;
  }

  async claimShare(): Promise<OperatorClaimStatusDto | null> {
    if (!this.claimCompanyReady()) {
      this.feedbackActionRef.set('claim-share');
      this.errorRef.set('operator.claim.verification.error.required');
      return null;
    }
    const draft = structuredClone(this.claimDraftRef());
    const mutation = await this.run(
      'claim-share',
      () => this.service.claimShare(draft)
    );
    if (mutation) {
      const result = mutation.status;
      this.claimStatusRef.set(result);
      if (mutation.submission) {
        this.claimDraftRef.set(structuredClone(mutation.submission));
      }
      this.noticeRef.set(
        result.verificationStatus === 'PENDING_REVIEW'
          ? 'operator.claim.verification.submitted'
          : 'operator.claim.completed'
      );
      this.leaderboard.applyMutation(mutation);
      return result;
    }
    return null;
  }

  async linkOperatorGroup(): Promise<OperatorClaimStatusDto | null> {
    const clientToken = this.groupTokenInputRef().trim();
    if (!this.claimClientCodeReady()) {
      this.errorRef.set('operator.claim.client.code.required');
      return null;
    }
    const mutation = await this.run(
      'link-operator-group',
      () => this.service.linkOperatorGroup(clientToken)
    );
    if (mutation) {
      const result = mutation.status;
      this.claimStatusRef.set(result);
      if (mutation.submission) {
        this.claimDraftRef.set(structuredClone(mutation.submission));
      }
      this.groupTokenInputRef.set('');
      this.noticeRef.set('operator.claim.client.code.submitted');
      this.leaderboard.applyMutation(mutation);
      return result;
    }
    return null;
  }

  async loadRevenue(): Promise<OperatorRevenueDto | null> {
    const cached = this.revenueRef();
    if (
      cached
      && this.revenueSettlementAvailableRef() !== null
    ) {
      return cached;
    }
    const result = await this.run(
      'load-revenue',
      async () => {
        const [revenue, settlementPage] = await Promise.all([
          this.service.loadRevenue(),
          this.service.settlementPage({
            page: 0,
            pageSize: 6,
            sort: 'period',
            direction: 'desc',
            filters: {
              includeSuperseded: false
            }
          }).catch(() => null)
        ]);
        return { revenue, settlementPage };
      }
    );
    if (result) {
      this.revenueRef.set(result.revenue);
      this.revenueSettlementInitialPageRef.set(
        result.settlementPage
          ? structuredClone(result.settlementPage)
          : null
      );
      this.revenueSettlementAvailableRef.set(
        result.settlementPage !== null
      );
    }
    return result?.revenue ?? null;
  }

  async synchronizeRevenue(): Promise<OperatorRevenueSyncDto | null> {
    const result = await this.run(
      'synchronize-revenue',
      () => this.service.synchronizeRevenue()
    );
    if (result) {
      this.revenueSyncRef.set(result);
    }
    return result;
  }

  revenueReportPage(
    query: ListQuery<OperatorRevenueReportFilters>,
    signal?: AbortSignal
  ): Promise<OperatorRevenueReportPageDto> {
    return this.service.revenueReportPage(query, signal);
  }

  settlementPage(
    query: ListQuery<OperatorSettlementFilters>,
    signal?: AbortSignal
  ): Promise<OperatorSettlementPageDto> {
    const initialPage = this.revenueSettlementInitialPageRef();
    if (
      initialPage
      && Math.max(0, Math.trunc(Number(query.page) || 0)) === 0
      && Math.max(1, Math.trunc(Number(query.pageSize) || 0)) === 6
      && !query.cursor
      && !`${query.filters?.currencyCode ?? ''}`.trim()
      && !`${query.filters?.fromPeriod ?? ''}`.trim()
      && !`${query.filters?.throughPeriod ?? ''}`.trim()
      && query.filters?.includeSuperseded !== true
    ) {
      return Promise.resolve(structuredClone(initialPage));
    }
    return this.service.settlementPage(query, signal);
  }

  async requeueRevenueReport(
    reportId: string
  ): Promise<OperatorRevenueReportDto | null> {
    const result = await this.run(
      'requeue-revenue-report',
      () => this.service.requeueRevenueReport(reportId)
    );
    if (!result) {
      return null;
    }
    if (result.status === 'PENDING') {
      this.revenueSyncRef.update(current => {
        if (!current) {
          return current;
        }
        const blocked = Math.max(0, current.blocked - 1);
        return {
          ...current,
          state: blocked > 0 ? 'BLOCKED' : 'PENDING',
          code: blocked > 0
            ? current.code
            : 'REVENUE_DELIVERY_PENDING',
          message: blocked > 0
            ? current.message
            : 'operator.revenue.delivery.requeued.pending',
          pending: current.pending + 1,
          blocked,
          synchronizedAtIso: current.synchronizedAtIso
        };
      });
    }
    this.noticeRef.set('operator.revenue.delivery.requeued');
    return result;
  }

  async loadCommunityStatus(
    force = false
  ): Promise<OperatorCommunityStatusDto | null> {
    const cached = this.communityRef();
    if (cached && !force) {
      return cached;
    }
    const result = await this.run(
      'load-community',
      () => this.service.loadCommunityStatus()
    );
    if (result) {
      this.communityRef.set(result);
    }
    return result;
  }

  async setCommunityAvailability(
    availability: OperatorCommunityAvailability
  ): Promise<OperatorCommunityStatusDto | null> {
    const result = await this.run(
      'set-community',
      () => this.service.setCommunityAvailability(availability)
    );
    if (result) {
      this.communityRef.set(result);
      this.noticeRef.set('operator.community.updated');
    }
    return result;
  }

  setGroupTokenInput(value: string): void {
    this.groupTokenInputRef.set(`${value ?? ''}`);
  }

  setClaimDraft(patch: Partial<OperatorClaimRequestDto>): void {
    this.claimDraftRef.update(current => ({
      ...current,
      ...patch
    }));
  }

  applyRegistryDeactivation(): void {
    this.claimStatusRef.update(current => current
      ? {
          ...current,
          claimed: false,
          claimedAt: null,
          claimantUserId: null,
          claimantName: null,
          claimantAvatarUrl: null,
          operatorGroupId: null,
          activeLinkId: null,
          sharePercent: 0,
          shareNumerator: '0',
          shareDenominator: '1',
          verificationStatus:
            current.verificationStatus === 'NOT_SUBMITTED'
              ? 'NOT_SUBMITTED'
              : 'WITHDRAWN',
          legalName: null
        }
      : current
    );
    this.claimDraftRef.set(this.emptyClaimDraft());
    this.groupingTokenRef.set(null);
    this.groupTokenInputRef.set('');
  }

  setConfigurationPayment(
    patch: Partial<OperatorConfigurationSaveRequestDto['payment']>
  ): void {
    this.configurationDraftRef.update(current => {
      if (!current) {
        return current;
      }
      const providerRemoved =
        Object.prototype.hasOwnProperty.call(patch, 'providerId')
        && !`${patch.providerId ?? ''}`.trim();
      return {
        ...current,
        payment: providerRemoved
          ? {
              providerId: null,
              publicBaseUrl: '',
              merchantAccount: '',
              credential: ''
            }
          : {
              ...current.payment,
              ...patch
            }
      };
    });
  }

  private applyClaimOverview(
    overview: Awaited<ReturnType<OperatorRegistryService['loadClaimStatus']>>
  ): void {
    this.claimStatusRef.set(overview.status);
    if (overview.submission) {
      this.claimDraftRef.set(structuredClone(overview.submission));
    } else {
      this.seedClaimContact();
    }
  }

  protected configurationDraftFrom(configuration: OperatorConfigurationDto): OperatorConfigurationSaveRequestDto {
    return {
      ...operatorDraft(configuration),
      payment: {
        exchangeRateUrl: configuration.payment.exchangeRateUrl ?? '',
        providerId: configuration.payment.providerId,
        publicBaseUrl: configuration.payment.publicBaseUrl ?? '',
        merchantAccount: configuration.payment.merchantAccount ?? '',
        credential: ''
      }
    };
  }

  private emptyClaimDraft(): OperatorClaimRequestDto {
    return {
      legalName: '',
      registrationNumber: '',
      jurisdiction: '',
      registeredAddress: '',
      website: '',
      verificationContactName: '',
      verificationContactRole: '',
      verificationContactEmail: '',
      authorityAttested: false
    };
  }

  private seedClaimContact(): void {
    const profile = this.userProfileStore.activeUserProfile();
    const session = this.sessionService.currentSession();
    if (
      !profile
      && session?.kind !== 'authenticated'
    ) {
      return;
    }
    this.claimDraftRef.update(current => ({
      ...current,
      verificationContactName:
        current.verificationContactName
        || profile?.name?.trim()
        || (session?.kind === 'authenticated' ? session.profile.name.trim() : ''),
      verificationContactEmail:
        current.verificationContactEmail
        || (session?.kind === 'authenticated'
          ? session.profile.email.trim()
          : '')
    }));
  }

  private validPublicWebsite(value: string | null | undefined): boolean {
    const source = `${value ?? ''}`.trim();
    if (!source) {
      return false;
    }
    try {
      const url = new URL(source);
      return (
        (url.protocol === 'https:' || url.protocol === 'http:')
        && !url.username
        && !url.password
      );
    } catch {
      return false;
    }
  }
}
