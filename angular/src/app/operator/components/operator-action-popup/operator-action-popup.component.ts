import { revenueAmountFormatter } from '../../../shared/ui/converters/operator/revenue';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import {
  OperatorUpdateStatusComponent, operatorUpdateActions
} from '@fssrepository/myscoutee-base/app/operator/components/operator-update-popup/operator-update-status.component';
import {
  OperatorConfigurationControls, type OperatorPopupActionContext as ConfigurationContext
} from '@fssrepository/myscoutee-base/app/operator/components/operator-configuration-controls';
import type { UpdateAction } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/operator/operator-settings';
import { AppUtils } from '@fssrepository/myscoutee-base/app/shared/core/base/app-utils';
import { OperatorEmailConfigurationComponent } from '@fssrepository/myscoutee-base/app/operator/components/operator-email-configuration/operator-email-configuration.component';
import {
  ChangeDetectionStrategy,
  Component,
  Pipe,
  type PipeTransform,
  DestroyRef,
  ViewChild,
  computed,
  effect,
  inject,
  signal
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { from } from 'rxjs';

import {
  type ListQuery,
  ImageCarouselComponent,
  IndicatorComponent,
  FormFlowComponent,
  type FormFlowModel,
  LinkInputComponent,
  type LinkInputConfig,
  AppMenuComponent,
  type AppMenuItem,
  type AppMenuItemSelectEvent,
  type AppMenuTrigger,
  PopupComponent,
  type PopupModel,
  SingleRowComponent,
  SmartListComponent,
  type SingleRowBadge,
  type SingleRowData,
  type SmartListConfig,
  type SmartListLoadPage,
  DialogStore,
  I18nPipe
} from '@fssrepository/myscoutee-components';
import type { DeploymentSocialLinkDto, OperatorClaimEligibilityStatus, OperatorClaimRequestDto, OperatorLeaderboardDeploymentDto, OperatorRevenueReportDto, OperatorRevenueReportFilters, OperatorRevenueSyncState, OperatorSettlementDto, OperatorSettlementFilters, OperatorTlsCertificateMode } from '../../../shared/core/contracts';

import {
  OperatorLeaderboardStore,
  type OperatorLeaderboardDeploymentFilters
} from '../../../shared/ui/context/stores/operator/operator-leaderboard.store';
import {
  OperatorMenuStore,
  type OperatorMenuKind
} from '../../../shared/ui/context/stores/operator/operator-menu.store';
import { OperatorRegistryStore } from '../../../shared/ui/context/stores/operator/operator-registry.store';
import { RegistryWorkspaceStore } from '../../../shared/ui/context/stores/operator/registry-workspace.store';

import { OperatorRevenueViewComponent } from '../operator-revenue-view/operator-revenue-view.component';

type OperatorPopupAction =
  | UpdateAction
  | 'claim-share'
  | 'create-client-code'
  | 'redeem-token'
  | 'set-claim-path'
  | 'save-exchange-rates'
  | 'register-payment'
  | 'synchronize-revenue'
  | 'requeue-revenue-report'
  | 'set-payment-provider';

type OperatorClaimPath = 'company' | 'client-code';

interface OperatorPopupActionContext extends ConfigurationContext<OperatorPopupAction> {
  claimPath?: OperatorClaimPath;
  providerId?: string | null;
  reportId?: string;
}

function formatShare(value: number, language: string): string {
  return new Intl.NumberFormat(language, {
    minimumFractionDigits: value > 0 && value < 1 ? 2 : 1,
    maximumFractionDigits: 2
  }).format(Math.max(0, value));
}

function claimEligibilityLabel(
  status: OperatorClaimEligibilityStatus, i18n: I18nService
): string {
  const key = status === 'PARTIALLY_SUSPENDED'
    ? 'operator.claim.eligibility.partially.suspended'
    : `operator.claim.eligibility.${status.toLowerCase()}`;
  return i18n.translate(key);
}

@Pipe({ name: 'safeExternalUrl', standalone: true })
class SafeExternalUrlPipe implements PipeTransform {
  transform(value: string): string | null {
    try {
      const url = new URL(value);
      return url.protocol === 'https:' && !url.username && !url.password
        ? url.toString()
        : null;
    } catch {
      return null;
    }
  }
}

@Pipe({ name: 'deploymentRow', standalone: true })
export class DeploymentRowPipe implements PipeTransform {
  private readonly i18n = inject(I18nService);

  transform(
    deployment: OperatorLeaderboardDeploymentDto, _revision: number
  ): SingleRowData<OperatorLeaderboardDeploymentDto> {
    const locale = this.i18n.currentLanguage();
    const units = new Intl.NumberFormat(locale, {
      maximumFractionDigits: 0
    }).format(Math.max(0, deployment.verifiedWeight));
    const share = formatShare(deployment.sharePercent, locale);
    const membershipLabel = this.i18n.translate(
      `operator.leaderboard.deployments.membership.${
        deployment.membershipState
      }`
    );
    const claimLabel = this.i18n.translate(
      `operator.leaderboard.deployments.claim.${deployment.claimState}`
    );
    const pendingReview = deployment.claimState === 'pending-review';
    const rejectedReview = deployment.claimState === 'rejected';
    const suspended = deployment.eligibilityStatus === 'SUSPENDED';
    const inactive = deployment.eligibilityStatus === 'INACTIVE';
    const eligibilityLabel = claimEligibilityLabel(deployment.eligibilityStatus, this.i18n);
    const shareLabel = [
      `${share}%`,
      this.i18n.translate('operator.leaderboard.share')
    ].join(' ');
    const shareBadge: SingleRowBadge = {
      label: `${share}%`,
      icon: 'pie_chart',
      ariaLabel: shareLabel,
      title: shareLabel,
      tone: deployment.sharePercent > 0 ? 'accent' : 'muted',
      position: 'top-right'
    };
    const eligibilityBadge: SingleRowBadge = {
      label: eligibilityLabel,
      icon: suspended
        ? 'pause_circle'
        : 'gpp_maybe',
      ariaLabel: eligibilityLabel,
      title: eligibilityLabel,
      tone: suspended
        ? 'danger'
        : 'muted',
      position: 'top-right'
    };
    return {
      id: deployment.deploymentId,
      title: deployment.deploymentId,
      subtitle: membershipLabel,
      detail: [
        units,
        this.i18n.translate(
          'operator.leaderboard.contribution.units'
        )
      ].join(' '),
      metaRows: pendingReview
        || rejectedReview
        || suspended
        || inactive
        ? []
        : [claimLabel],
      icon: deployment.membershipState === 'owner'
        ? 'verified_user'
        : 'link',
      surfaceTone: rejectedReview
        ? 'danger'
        : pendingReview
          ? 'warning'
          : suspended
            ? 'danger'
            : inactive
              ? 'muted'
              : deployment.membershipState === 'owner'
                ? 'accent'
                : 'success',
      toneClass: [
        'operator-leaderboard-deployment-row',
        `operator-leaderboard-deployment-row--${
          deployment.membershipState
        }`,
        pendingReview
          ? 'operator-leaderboard-deployment-row--pending-review'
          : '',
        rejectedReview
          ? 'operator-leaderboard-deployment-row--rejected'
          : '',
        suspended
          ? 'operator-leaderboard-deployment-row--suspended'
          : '',
        inactive
          ? 'operator-leaderboard-deployment-row--inactive'
          : ''
      ].filter(Boolean).join(' '),
      badges: rejectedReview
        ? [{
            label: claimLabel,
            icon: 'block',
            ariaLabel: claimLabel,
            title: claimLabel,
            tone: 'danger',
            position: 'top-right'
          }]
        : pendingReview
          ? [{
              label: claimLabel,
              icon: 'pending_actions',
              ariaLabel: claimLabel,
              title: claimLabel,
              tone: 'warning',
              position: 'top-right'
            }, shareBadge]
          : suspended
            ? [eligibilityBadge, shareBadge]
            : inactive
              ? [eligibilityBadge]
              : [shareBadge],
      eagerDetail: structuredClone(deployment)
    };
  }
}

@Pipe({ name: 'revenueReport', standalone: true })
class RevenueReportPipe implements PipeTransform {
  private readonly i18n = inject(I18nService);

  transform(report: OperatorRevenueReportDto, _revision: number, busy: boolean, requeueing: boolean) {
    return {
      actions: this.actions(report, busy, requeueing),
      currencies: this.revenueReportCurrencies(report),
      period: this.formatRevenueReportPeriod(report.period),
      failedAt: this.i18n.formatLocalDateTime(report.failedAt || report.updatedAt)
    };
  }

  private actions(
    report: OperatorRevenueReportDto, busy: boolean, requeueing: boolean
  ): readonly AppMenuItem<string, OperatorPopupActionContext>[] {
    return [{
      id: `operator-requeue-revenue-report-${report.id}`,
      label: 'operator.revenue.delivery.report.requeue',
      detail: 'operator.revenue.delivery.report.requeue.detail',
      icon: 'replay',
      palette: 'orange',
      layout: 'action',
      disabled: busy || report.status !== 'BLOCKED',
      progress: requeueing
        ? { state: 'loading', durationMs: 3000 }
        : null,
      context: {
        action: 'requeue-revenue-report',
        reportId: report.id
      }
    }];
  }

  private formatRevenueReportPeriod(value: string): string {
    const source = `${value ?? ''}`.trim();
    const timestamp = Date.parse(
      /^\d{4}-\d{2}-\d{2}$/.test(source)
        ? `${source}T00:00:00.000Z`
        : source
    );
    if (!Number.isFinite(timestamp)) {
      return source || '—';
    }
    return new Intl.DateTimeFormat(this.i18n.currentLanguage(), {
      dateStyle: 'medium',
      timeZone: 'UTC'
    }).format(new Date(timestamp));
  }

  private revenueReportCurrencies(
    report: OperatorRevenueReportDto
  ): string {
    return [...new Set(
      report.currencies
        .map(currency => currency.currencyCode.trim().toUpperCase())
        .filter(Boolean)
    )].join(', ') || '—';
  }
}

@Pipe({ name: 'settlementRow', standalone: true })
export class SettlementRowPipe implements PipeTransform {
  private readonly i18n = inject(I18nService);

  transform(settlement: OperatorSettlementDto, _revision: number) {
    const language = this.i18n.currentLanguage();
    const money = revenueAmountFormatter(language, settlement);
    const signed = new Intl.NumberFormat(language, {
      style: 'percent', minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: 'exceptZero'
    });
    return {
      trend: this.settlementTrend(settlement),
      period: this.formatSettlementPeriod(settlement.period),
      acceptedAt: this.i18n.formatLocalDateTime(settlement.acceptedAtIso),
      share: this.formatSettlementShare(settlement),
      multiplier: this.formatSettlementMultiplier(settlement.effectiveValuationMultiplierBasisPoints),
      networkPool: money(settlement.networkPoolMinor),
      networkPoolAllocation: money(settlement.networkPoolAllocationMinor),
      ttmCommissionBasis: money(settlement.ttmCommissionBasisMinor),
      ttmNetworkCommissionPool: money(settlement.ttmNetworkCommissionPoolMinor),
      indicativeNetworkValue: money(settlement.indicativeNetworkValueMinor),
      indicativeValueAllocation: money(settlement.indicativeValueAllocationMinor),
      earlierThreeMonthAverage: money(settlement.earlierThreeMonthAverageMinor),
      priorThreeMonthAverage: money(settlement.priorThreeMonthAverageMinor),
      recentThreeMonthAverage: money(settlement.recentThreeMonthAverageMinor),
      priorGrowth: signed.format(settlement.priorGrowthBasisPoints / 10_000),
      recentGrowth: signed.format(settlement.recentGrowthBasisPoints / 10_000),
      acceleration: signed.format(settlement.accelerationBasisPoints / 10_000),
      valuationAdjustment: signed.format(settlement.valuationAdjustmentBasisPoints / 10_000)
    };
  }

  private formatSettlementPeriod(value: string): string {
    const source = `${value ?? ''}`.trim();
    const timestamp = Date.parse(`${source}-01T00:00:00.000Z`);
    if (!/^\d{4}-\d{2}$/.test(source) || !Number.isFinite(timestamp)) {
      return source || '—';
    }
    return new Intl.DateTimeFormat(this.i18n.currentLanguage(), {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC'
    }).format(new Date(timestamp));
  }

  private formatSettlementMultiplier(basisPoints: number): string {
    return `${
      new Intl.NumberFormat(this.i18n.currentLanguage(), {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
      }).format(basisPoints / 10_000)
    }×`;
  }

  private formatSettlementShare(
    settlement: OperatorSettlementDto
  ): string {
    let ratio: number;
    try {
      const numerator = BigInt(settlement.shareNumerator);
      const denominator = BigInt(settlement.shareDenominator);
      if (numerator < 0n || denominator <= 0n) {
        return '—';
      }
      const fixedPoint = numerator * 1_000_000n / denominator;
      ratio = Number(fixedPoint) / 1_000_000;
    } catch {
      return '—';
    }
    return new Intl.NumberFormat(this.i18n.currentLanguage(), {
      style: 'percent',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    }).format(ratio);
  }

  private settlementTrend(
    settlement: OperatorSettlementDto
  ): 'positive' | 'negative' | 'stable' {
    if (settlement.accelerationBasisPoints > 0) {
      return 'positive';
    }
    if (settlement.accelerationBasisPoints < 0) {
      return 'negative';
    }
    return 'stable';
  }
}

@Component({
  selector: 'app-operator-action-popup',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    SafeExternalUrlPipe, DeploymentRowPipe, RevenueReportPipe, SettlementRowPipe,
    OperatorUpdateStatusComponent,
    OperatorEmailConfigurationComponent,
    AppMenuComponent,
    FormFlowComponent,
    FormsModule,
    ImageCarouselComponent,
    IndicatorComponent,
    LinkInputComponent,
    I18nPipe,
    MatIconModule,
    OperatorRevenueViewComponent,
    PopupComponent,
    SingleRowComponent,
    SmartListComponent
  ],
  templateUrl: './operator-action-popup.component.html',
  styleUrl: './operator-action-popup.component.scss'
})
export class OperatorActionPopupComponent extends OperatorConfigurationControls<RegistryWorkspaceStore> {
  protected readonly menu = inject(OperatorMenuStore);
  protected readonly registry = inject(OperatorRegistryStore);
  protected override readonly workspace = inject(RegistryWorkspaceStore);
  private readonly leaderboard = inject(OperatorLeaderboardStore);
  private readonly dialog = inject(DialogStore);

  private readonly destroyRef = inject(DestroyRef);
  protected readonly claimPath = signal<OperatorClaimPath>('company');
  protected readonly requeueingReportId = signal<string | null>(null);
  private readonly revenueReportsSmartListRef = signal<
    SmartListComponent<OperatorRevenueReportDto, OperatorRevenueReportFilters> | null
  >(null);

  @ViewChild('revenueReportsSmartList')
  protected set revenueReportsSmartList(
    value: SmartListComponent<
      OperatorRevenueReportDto,
      OperatorRevenueReportFilters
    > | undefined
  ) {
    this.revenueReportsSmartListRef.set(value ?? null);
  }

  protected readonly kind = computed(() => this.menu.activePopup());

  protected readonly loading = computed(() => {
    switch (this.kind()) {
      case 'updates':
        return this.busyAction() === 'load-update' && !this.workspace.deploymentUpdate();
      case 'claim':
        return this.busyAction() === 'load-claim';
      case 'configuration':
        return this.busyAction() === 'load-configuration';
      case 'revenue':
        return this.busyAction() === 'load-revenue';
      case 'community':
        return this.busyAction() === 'load-community' && !this.workspace.community();
      default:
        return false;
    }
  });
  protected readonly actionItems = computed<
    readonly AppMenuItem<string, OperatorPopupActionContext>[]
  >(() => this.buildActionItems(this.kind()));
  protected readonly revenueReportQuery = computed<
    Partial<ListQuery<OperatorRevenueReportFilters>>
  >(() => ({
    page: 0,
    pageSize: 5,
    sort: 'period',
    direction: 'desc',
    filters: {
      status: 'BLOCKED',
      revision: this.workspace.revenueSync()?.synchronizedAtIso ?? ''
    }
  }));
  protected readonly revenueReportConfig: SmartListConfig<
    OperatorRevenueReportDto,
    OperatorRevenueReportFilters
  > = {
    pageSize: 5,
    initialPageSize: 5,
    defaultView: 'list',
    emptyLabel: 'operator.revenue.delivery.reports.empty',
    emptyDescription: 'operator.revenue.delivery.reports.empty.description',
    showStickyHeader: false,
    showFirstGroupMarker: false,
    preloadOffsetPx: 120,
    headerProgress: {
      enabled: true,
      placement: 'inline',
      tone: 'accent'
    },
    cacheable: {
      identity: report => report.id
    },
    trackBy: (_index, report) => report.id
  };
  protected readonly loadRevenueReportPage: SmartListLoadPage<
    OperatorRevenueReportDto,
    OperatorRevenueReportFilters
  > = (query, context) => from(
    this.workspace.revenueReportPage(query, context?.signal)
  );
  protected readonly settlementQuery = computed<
    Partial<ListQuery<OperatorSettlementFilters>>
  >(() => ({
    page: 0,
    pageSize: 6,
    sort: 'period',
    direction: 'desc',
    filters: {
      includeSuperseded: false
    }
  }));
  protected readonly settlementConfig: SmartListConfig<
    OperatorSettlementDto,
    OperatorSettlementFilters
  > = {
    pageSize: 6,
    initialPageSize: 6,
    defaultView: 'list',
    emptyLabel: 'operator.revenue.settlement.empty',
    emptyDescription: 'operator.revenue.settlement.empty.description',
    showStickyHeader: false,
    showFirstGroupMarker: false,
    preloadOffsetPx: 160,
    headerProgress: {
      enabled: true,
      placement: 'inline',
      tone: 'accent'
    },
    cacheable: {
      identity: settlement => settlement.settlementId
    },
    containerClass: {
      'operator-settlement-smart-list': true
    },
    trackBy: (_index, settlement) => settlement.settlementId
  };
  protected readonly loadSettlementPage: SmartListLoadPage<
    OperatorSettlementDto,
    OperatorSettlementFilters
  > = (query, context) => from(
    this.workspace.settlementPage(query, context?.signal)
  );
  protected readonly leaderboardDeploymentQuery = computed<
    Partial<ListQuery<OperatorLeaderboardDeploymentFilters>>
  >(() => ({
    page: 0,
    pageSize: 8,
    filters: {
      groupId:
        this.menu.selectedLeaderboardEntry()?.operatorGroupId?.trim() ?? ''
    }
  }));
  protected readonly leaderboardDeploymentConfig: SmartListConfig<
    OperatorLeaderboardDeploymentDto,
    OperatorLeaderboardDeploymentFilters
  > = {
    pageSize: 8,
    initialPageSize: 8,
    defaultView: 'list',
    emptyLabel: 'operator.leaderboard.deployments.empty',
    emptyDescription:
      'operator.leaderboard.deployments.empty.description',
    showStickyHeader: false,
    showFirstGroupMarker: false,
    preloadOffsetPx: 160,
    headerProgress: {
      enabled: true,
      placement: 'inline',
      tone: 'accent'
    },
    cacheable: {
      identity: deployment => deployment.deploymentId
    },
    containerClass: {
      'operator-leaderboard-deployment-smart-list': true
    },
    trackBy: (_index, deployment) => deployment.deploymentId
  };
  protected readonly loadLeaderboardDeploymentPage: SmartListLoadPage<
    OperatorLeaderboardDeploymentDto,
    OperatorLeaderboardDeploymentFilters
  > = (query, context) => from(
    this.leaderboard.queryDeploymentPage(query, context?.signal)
  );
  protected readonly claimPathItems = computed<
    readonly AppMenuItem<string, OperatorPopupActionContext>[]
  >(() => [
    {
      id: 'operator-claim-path-company',
      label: 'operator.claim.path.company',
      description: 'operator.claim.path.company.description',
      icon: 'business',
      kind: 'radio',
      layout: 'pill',
      palette: 'blue',
      active: this.claimPath() === 'company',
      checked: this.claimPath() === 'company',
      disabled: this.busy(),
      context: {
        action: 'set-claim-path',
        claimPath: 'company'
      }
    },
    {
      id: 'operator-claim-path-client-code',
      label: 'operator.claim.path.client.code',
      description: 'operator.claim.path.client.code.description',
      icon: 'key',
      kind: 'radio',
      layout: 'pill',
      palette: 'teal',
      active: this.claimPath() === 'client-code',
      checked: this.claimPath() === 'client-code',
      disabled: this.busy() || !this.registeredForClaim(),
      context: {
        action: 'set-claim-path',
        claimPath: 'client-code'
      }
    }
  ]);
  protected readonly claimCompanyFormModel = computed<FormFlowModel>(() => {
    this.i18n.revision();
    const translate = (key: string): string => this.i18n.translate(key);
    return {
      title: translate('operator.claim.path.company'),
      layout: 'grouped',
      header: false,
      save: null,
      completion: { controls: 'required' },
      steps: [
        {
          id: 'operator-claim-company',
          title: translate('operator.claim.verification.company'),
          icon: 'business',
          palette: 'purple',
          controls: [
            {
              id: 'operator-claim-legal-name',
              bind: 'legalName',
              kind: 'text',
              layout: 'half',
              label: translate('operator.claim.verification.legal.name'),
              required: true,
              maxLength: 160
            },
            {
              id: 'operator-claim-registration-number',
              bind: 'registrationNumber',
              kind: 'text',
              layout: 'half',
              label: translate('operator.claim.verification.registration.number'),
              required: true,
              maxLength: 80
            },
            {
              id: 'operator-claim-jurisdiction',
              bind: 'jurisdiction',
              kind: 'text',
              layout: 'half',
              label: translate('operator.claim.verification.jurisdiction'),
              required: true,
              maxLength: 80
            },
            {
              id: 'operator-claim-website',
              bind: 'website',
              kind: 'link',
              layout: 'half',
              label: translate('operator.claim.verification.website'),
              placeholder: 'https://',
              required: true,
              maxLength: 2048,
              validationError: value => {
                const website = `${value ?? ''}`.trim();
                return website && !this.validClaimWebsite(website)
                  ? translate('operator.claim.verification.error.website')
                  : null;
              }
            },
            {
              id: 'operator-claim-registered-address',
              bind: 'registeredAddress',
              kind: 'textarea',
              layout: 'wide',
              label: translate('operator.claim.verification.registered.address'),
              required: true,
              rows: 3,
              maxLength: 500
            }
          ]
        },
        {
          id: 'operator-claim-authority',
          title: translate('operator.claim.verification.authority'),
          icon: 'verified_user',
          palette: 'blue',
          controls: [
            {
              id: 'operator-claim-contact-name',
              bind: 'verificationContactName',
              kind: 'text',
              layout: 'half',
              label: translate('operator.claim.verification.contact.name'),
              required: true,
              maxLength: 120
            },
            {
              id: 'operator-claim-contact-role',
              bind: 'verificationContactRole',
              kind: 'text',
              layout: 'half',
              label: translate('operator.claim.verification.contact.role'),
              required: true,
              maxLength: 120
            },
            {
              id: 'operator-claim-contact-email',
              bind: 'verificationContactEmail',
              kind: 'text',
              layout: 'wide',
              label: translate('operator.claim.verification.contact.email'),
              required: true,
              maxLength: 254,
              validationError: value => {
                const contactEmail = `${value ?? ''}`.trim();
                return contactEmail && !this.validClaimEmail(contactEmail)
                  ? translate('operator.claim.verification.error.email')
                  : null;
              }
            },
            {
              id: 'operator-claim-attestation',
              bind: 'authorityAttested',
              kind: 'checkbox',
              layout: 'wide',
              label: translate('operator.claim.verification.attestation'),
              required: true
            }
          ]
        }
      ]
    };
  });
  protected readonly claimClientCodeFormModel = computed<FormFlowModel>(() => {
    this.i18n.revision();
    const translate = (key: string): string => this.i18n.translate(key);
    return {
      title: translate('operator.claim.path.client.code'),
      layout: 'grouped',
      header: false,
      save: null,
      completion: { controls: 'required' },
      steps: [{
        id: 'operator-claim-client-code',
        title: translate('operator.claim.client.code'),
        subtitle: translate('operator.claim.client.code.instructions'),
        icon: 'key',
        palette: 'teal',
        controls: [{
          id: 'operator-claim-client-code-value',
          bind: 'clientToken',
          kind: 'text',
          layout: 'wide',
          label: translate('operator.claim.client.code'),
          placeholder: translate('operator.claim.client.code.placeholder'),
          required: true,
          maxLength: 500
        }]
      }]
    };
  });
  protected readonly createClientCodeItems = computed<
    readonly AppMenuItem<string, OperatorPopupActionContext>[]
  >(() => this.canIssueClientCode() ? [{
    id: 'operator-create-client-code',
    ariaLabel: 'operator.claim.client.code.create',
    icon: 'link',
    palette: 'teal',
    layout: 'icon',
    disabled: this.busy(),
    progress: this.busyAction() === 'issue-grouping-token'
      ? { state: 'loading', durationMs: 3000 }
      : null,
    context: { action: 'create-client-code' }
  }] : []);
  protected readonly claimClientCodeValue = computed(() => ({
    clientToken: this.workspace.groupTokenInput()
  }));

  protected readonly configurationPaymentProviderItems = computed<
    readonly AppMenuItem<string, OperatorPopupActionContext>[]
  >(() => {
    const configuration = this.workspace.configuration();
    const selected = this.workspace.configurationDraft()?.payment.providerId ?? null;
    return [
      {
        id: 'operator-payment-provider-cash-only',
        label: 'operator.configuration.payment.provider.cash.only',
        icon: 'payments',
        kind: 'radio',
        palette: 'slate',
        active: selected === null,
        checked: selected === null,
        context: {
          action: 'set-payment-provider',
          providerId: null
        }
      },
      ...(configuration?.payment.availableProviders ?? []).map(provider => ({
        id: `operator-payment-provider-${provider.id}`,
        label: provider.label,
        icon: provider.logoUrl ? undefined : 'payments',
        imageUrl: provider.logoUrl,
        imageAlt: provider.logoAlt,
        kind: 'radio' as const,
        palette: provider.palette ?? undefined,
        surface: 'tinted' as const,
        active: selected === provider.id,
        checked: selected === provider.id,
        context: {
          action: 'set-payment-provider' as const,
          providerId: provider.id
        }
      }))
    ];
  });

  protected readonly configurationExchangeRateActionItems = computed<
    readonly AppMenuItem<string, OperatorPopupActionContext>[]
  >(() => [{
    id: 'operator-save-exchange-rates',
    label: 'operator.configuration.payment.exchange.save',
    icon: 'save', palette: 'teal', layout: 'action',
    disabled: this.configurationDisabled(),
    progress: this.busyAction() === 'save-exchange-rates'
      ? { state: 'loading', durationMs: 3000 } : null,
    context: { action: 'save-exchange-rates' }
  }]);
  protected readonly configurationPaymentActionItems = computed<
    readonly AppMenuItem<string, OperatorPopupActionContext>[]
  >(() => {
    const configuration = this.workspace.configuration();
    const draft = this.workspace.configurationDraft();
    const mode = this.paymentActionMode();
    const hasCredential = Boolean(draft?.payment.credential.trim());
    const removing = mode === 'remove';
    const credentialReady = hasCredential
      || (
        mode === 'update'
        && configuration?.payment.credentialConfigured === true
      );
    return [{
      id: `operator-${mode}-payment`,
      label: `operator.configuration.payment.${mode}`,
      detail: configuration?.payment.credentialConfigured
        ? configuration.payment.credentialMask
          || 'operator.configuration.configured'
        : 'operator.configuration.not.configured',
      icon: removing ? 'delete_outline' : 'payments',
      palette: removing ? 'red' : 'green',
      layout: 'action',
      disabled: this.configurationDisabled()
        || (
          !removing
          && (
            !this.workspace.configurationPaymentReady()
            || !credentialReady
          )
        ),
      progress: this.busyAction() === 'register-payment'
        ? { state: 'loading', durationMs: 3000 }
        : null,
      context: { action: 'register-payment' }
    }];
  });

  private loadedKind: OperatorMenuKind | null = null;
  private configurationCredentialsActive = false;

  constructor() {
    super();
    this.configurationCredentialsActive = this.kind() === 'configuration';
    this.destroyRef.onDestroy(() => {
      if (this.configurationCredentialsActive) {
        this.workspace.clearConfigurationCredentialDrafts();
        this.configurationCredentialsActive = false;
      }
    });
    effect(() => {
      const configurationActive = this.kind() === 'configuration';
      if (this.configurationCredentialsActive && !configurationActive) {
        this.workspace.clearConfigurationCredentialDrafts();
      }
      this.configurationCredentialsActive = configurationActive;
    });
    effect(() => {
      const kind = this.kind();
      if (!kind || kind === 'registration') {
        this.loadedKind = null;
        return;
      }
      if (kind === this.loadedKind) {
        return;
      }
      this.loadedKind = kind;
      if (kind === 'claim') {
        this.claimPath.set('company');
      }
      this.workspace.clearFeedback();
      void this.load(kind);
    });
  }

  protected readonly popupModel = computed<PopupModel>(() => {
    this.i18n.revision();
    const kind = this.kind();
    const claim = kind === 'claim' ? this.workspace.claimStatus() : null;
    const deploymentEntry = kind === 'deployments'
      ? this.menu.selectedLeaderboardEntry()
      : null;
    const deploymentTitle = deploymentEntry
      ? this.i18n.translate(deploymentEntry.label)
      : this.i18n.translate('operator.leaderboard.deployments.title');
    const wide =
      kind === 'claim'
      || kind === 'configuration'
      || kind === 'revenue'
      || kind === 'community'
      || kind === 'deployments';
    return {
      title: kind === 'deployments'
        ? deploymentTitle
        : this.titleKey(kind),
      subtitle: kind === 'deployments'
        ? 'operator.leaderboard.deployments.title'
        : this.subtitleKey(kind),
      ariaLabel: kind === 'deployments'
        ? [
            this.i18n.translate(
              'operator.leaderboard.deployments.title'
            ),
            deploymentTitle
          ].join(': ')
        : this.titleKey(kind),
      translateTitle: kind !== 'deployments',
      errorMessage: kind !== 'configuration' && kind !== 'deployments' ? this.workspace.error() : null,
      closeAriaLabel: 'operator.popup.close',
      size: wide ? 'wide' : 'small',
      height: wide ? 'full' : 'auto',
      mobilePresentation: wide ? 'fullscreen' : 'compact',
      headerTone: 'accent',
      backdropTone: 'dim',
      headerPalette: this.headerPalette(kind),
      headerBadge: claim ? `${formatShare(claim.sharePercent, this.i18n.currentLanguage())}%` : null,
      translateHeaderBadge: false,
      bodyLayout: kind === 'deployments' ? 'fill' : 'default',
      onClose: () => this.close()
    };
  });

  protected override async onAction(
    event: AppMenuItemSelectEvent<string, OperatorPopupActionContext>
  ): Promise<void> {
    const context = event.context;
    switch (context?.action) {
      case 'refresh-update':
      case 'rollback-update':
      case 'apply-update':
        await this.workspace.runUpdateAction(context.action);
        return;
      case 'claim-share':
        await this.workspace.claimShare();
        return;
      case 'create-client-code':
        await this.createClientCode();
        return;
      case 'redeem-token':
        await this.workspace.linkOperatorGroup();
        return;
      case 'set-claim-path':
        if (context.claimPath) {
          this.claimPath.set(context.claimPath);
          this.workspace.clearFeedback();
        }
        return;
      case 'save-exchange-rates':
        await this.workspace.saveConfiguration('save-exchange-rates', 'operator.configuration.payment.exchange.saved');
        return;
      case 'register-payment':
        await this.workspace.saveConfiguration(
          'register-payment',
          `operator.configuration.payment.${this.paymentActionMode()}.completed`
        );
        return;
      case 'synchronize-revenue':
        await this.workspace.synchronizeRevenue();
        return;
      case 'requeue-revenue-report': {
        const reportId = context.reportId?.trim() ?? '';
        if (!reportId) {
          return;
        }
        this.requeueingReportId.set(reportId);
        try {
          const result = await this.workspace.requeueRevenueReport(reportId);
          if (result?.status === 'PENDING') {
            this.revenueReportsSmartListRef()?.removeVisibleItemByIdentity(
              reportId,
              { totalDelta: -1 }
            );
          }
        } finally {
          this.requeueingReportId.set(null);
        }
        return;
      }
      case 'set-payment-provider':
        this.workspace.setConfigurationPayment({
          providerId: context.providerId ?? null,
          credential: ''
        });
        return;
      default:
        return super.onAction(event);
    }
  }

  protected close(): void {
    if (this.configurationCredentialsActive) {
      this.workspace.clearConfigurationCredentialDrafts();
      this.configurationCredentialsActive = false;
    }
    this.workspace.clearFeedback();
    this.menu.closePopup();
  }

  protected readonly delivery = computed(() => {
    const sync = this.workspace.revenueSync();
    if (!sync) return null;
    this.i18n.revision();
    return {
      ...sync, label: this.revenueSyncStateLabel(sync.state), icon: this.revenueSyncStateIcon(sync.state),
      date: this.i18n.formatLocalDateTime(sync.synchronizedAtIso)
    };
  });

  protected readonly deployment = computed(() => {
    const entry = this.menu.selectedLeaderboardEntry();
    if (!entry) return null;
    this.i18n.revision();
    return {
      ...entry, eligibility: claimEligibilityLabel(entry.eligibilityStatus, this.i18n),
      share: formatShare(entry.sharePercent, this.i18n.currentLanguage())
    };
  });

  private revenueSyncStateLabel(state: OperatorRevenueSyncState): string {
    return `operator.revenue.delivery.state.${state.toLowerCase()}`;
  }

  protected revenueSyncStateIcon(state: OperatorRevenueSyncState): string {
    switch (state) {
      case 'SYNCHRONIZED':
        return 'check_circle';
      case 'PENDING':
      case 'BUSY':
        return 'schedule';
      case 'BLOCKED':
        return 'report_problem';
      case 'ERROR':
        return 'error_outline';
      case 'DORMANT':
      default:
        return 'pause_circle';
    }
  }

  protected readonly configurationPaymentProviderTrigger = computed<AppMenuTrigger>(() => {
    const configuration = this.workspace.configuration();
    const selected = this.workspace.configurationDraft()?.payment.providerId ?? null;
    const provider = configuration?.payment.availableProviders
      .find(item => item.id === selected);
    return {
      label: provider?.label ?? 'operator.configuration.payment.provider.cash.only',
      icon: provider
        ? provider.logoUrl
          ? undefined
          : 'payments'
        : 'payments',
      imageUrl: provider?.logoUrl,
      imageAlt: provider?.logoAlt,
      palette: provider?.palette ?? (provider ? undefined : 'slate'),
      layout: 'field',
      disabled: this.configurationDisabled(),
      ariaLabel: 'operator.configuration.payment.provider'
    };
  });

  protected readonly configurationExchangeRateUrlConfig = computed<LinkInputConfig>(() => {
    return {
      ...this.configurationPaymentPublicBaseUrlConfig(),
      label: this.i18n.translate('operator.configuration.payment.exchange.url'),
      placeholder: this.i18n.translate('operator.configuration.payment.exchange.url'),
      required: false
    };
  });

  protected readonly configurationPaymentPublicBaseUrlConfig = computed<LinkInputConfig>(() => {
    this.i18n.revision();
    return {
      label: this.i18n.translate(
        'operator.configuration.payment.public.url'
      ),
      placeholder: this.i18n.translate(
        'operator.configuration.payment.public.url.placeholder'
      ),
      required: true,
      maxLength: 2048,
      panelMode: 'anchored',
      pasteAriaLabel: this.i18n.translate(
        'operator.configuration.payment.public.url.paste.aria'
      ),
      openAriaLabel: this.i18n.translate(
        'operator.configuration.payment.public.url.open.aria'
      ),
      deleteAriaLabel: this.i18n.translate(
        'operator.configuration.payment.public.url.clear.aria'
      )
    };
  });

  protected readonly configurationPaymentIsBarion = computed<boolean>(() => {
    return (
      this.workspace.configurationDraft()?.payment.providerId
        ?.trim()
        .toLowerCase()
      === 'barion'
    );
  });

  protected onClaimDraftChange(value: OperatorClaimRequestDto): void {
    this.workspace.setClaimDraft(value);
  }

  protected onClaimClientCodeChange(value: unknown): void {
    if (!value || typeof value !== 'object') {
      this.workspace.setGroupTokenInput('');
      return;
    }
    const clientToken = (value as { clientToken?: unknown }).clientToken;
    this.workspace.setGroupTokenInput(`${clientToken ?? ''}`);
  }

  private validClaimEmail(value: string): boolean {
    return AppUtils.isEmail(value.trim());
  }

  private validClaimWebsite(value: string): boolean {
    try {
      const url = new URL(value.trim());
      return (
        (url.protocol === 'https:' || url.protocol === 'http:')
        && !url.username
        && !url.password
      );
    } catch {
      return false;
    }
  }

  protected busyLabel(): string {
    switch (this.busyAction()) {
      case 'issue-grouping-token':
        return 'operator.claim.client.code.issuing';
      case 'claim-share':
        return 'operator.claim.applying';
      case 'link-operator-group':
        return 'operator.claim.client.code.redeeming';
      case 'rollback-update':
        return 'operator.update.rollingback';
      case 'apply-update':
        return 'operator.update.applying';
      case 'synchronize-revenue':
        return 'operator.revenue.delivery.synchronizing';
      case 'requeue-revenue-report':
        return 'operator.revenue.delivery.report.requeue.progress';
      case 'test-authentication':
      case 'test-messaging':
      case 'test-tls-domain':
      case 'test-tls-certificate':
        return 'operator.configuration.testing';
      case 'save-branding':
      case 'save-admin-emails':
      case 'save-privacy-contact':
      case 'save-social-links':
      case 'save-integration':
      case 'save-exchange-rates':
      case 'register-payment':
      case 'register-firebase':
      case 'activate-firebase':
      case 'save-tls':
        return 'operator.configuration.saving';
      case 'set-community':
        return 'operator.community.updating';
      default:
        return 'operator.loading';
    }
  }

  protected readonly registeredForClaim = computed<boolean>(() => {
    const status = this.registry.status();
    return Boolean(status?.enabled && status.lifecycle === 'REGISTERED');
  });

  private canIssueClientCode(): boolean {
    const claim = this.workspace.claimStatus();
    return this.registeredForClaim()
      && Boolean(claim?.claimed && claim.operatorGroupId?.trim())
      && claim?.eligibilityStatus === 'ACTIVE'
      && (
        claim?.verificationStatus === 'APPROVED'
        || claim?.verificationStatus === 'VERIFIED'
      );
  }

  private async createClientCode(): Promise<void> {
    if (!this.canIssueClientCode()) {
      return;
    }
    const token = await this.workspace.issueGroupingToken();
    if (!token?.clientToken.trim()) {
      return;
    }
    const clientToken = token.clientToken.trim();
    this.dialog.open({
      title: this.i18n.translate('operator.claim.client.code.dialog.title'),
      message: clientToken,
      warningMessage: [
        this.i18n.translate('operator.group.expires'),
        this.i18n.formatLocalDateTime(token.expiresAt)
      ].join(': '),
      confirmLabel: this.i18n.translate('operator.claim.client.code.copy'),
      cancelLabel: this.i18n.translate('close'),
      busyConfirmLabel: this.i18n.translate('operator.claim.client.code.copying'),
      confirmTone: 'accent',
      confirmPalette: 'teal',
      failureMessage: this.i18n.translate(
        'operator.claim.client.code.copy.unavailable'
      ),
      onConfirm: async () => {
        const clipboard = globalThis.navigator?.clipboard;
        if (!clipboard?.writeText) {
          throw new Error(
            this.i18n.translate('operator.claim.client.code.copy.unavailable')
          );
        }
        await clipboard.writeText(clientToken);
      }
    });
  }

  private async load(kind: Exclude<OperatorMenuKind, 'registration'>): Promise<void> {
    switch (kind) {
      case 'updates':
        // The operator page loads this once with the workspace. Opening the
        // popup must only reveal the cached snapshot.
        return;
      case 'claim':
        await this.workspace.loadClaimStatus(true);
        return;
      case 'configuration':
        await this.workspace.loadConfiguration();
        return;
      case 'revenue':
        await this.workspace.loadRevenue();
        return;
      case 'community':
        await this.workspace.loadCommunityStatus();
        return;
      case 'deployments':
        return;
    }
  }

  private buildActionItems(
    kind: OperatorMenuKind | null
  ): readonly AppMenuItem<string, OperatorPopupActionContext>[] {
    switch (kind) {
      case 'updates':
        return operatorUpdateActions(this.workspace);
      case 'claim': {
        const claim = this.workspace.claimStatus();
        if (!claim) {
          return [];
        }
        if (this.claimPath() === 'company') {
          if (claim.verificationStatus === 'REJECTED') {
            return [{
              id: 'operator-claim-rejected',
              label: 'operator.claim.verification.rejected.action',
              icon: 'block',
              palette: 'red',
              layout: 'action',
              disabled: true,
              context: { action: 'claim-share' }
            }];
          }
          if (claim.verificationStatus === 'PENDING_REVIEW') {
            return [{
              id: 'operator-claim-pending-review',
              label: 'operator.claim.verification.pending.action',
              icon: 'pending_actions',
              palette: 'orange',
              layout: 'action',
              disabled: true,
              context: { action: 'claim-share' }
            }];
          }
          if (claim.claimed) {
            return [];
          }
          return [{
            id: 'operator-claim-share',
            label: 'operator.claim.apply',
            icon: 'verified',
            palette: 'purple',
            layout: 'action',
            disabled: this.busy()
              || !this.registeredForClaim()
              || !this.workspace.claimCompanyReady(),
            progress: this.busyAction() === 'claim-share'
              ? { state: 'loading', durationMs: 3000 }
              : null,
            context: { action: 'claim-share' }
          }];
        }
        return [{
          id: 'operator-redeem-token',
          label: 'operator.claim.apply',
          icon: 'verified',
          palette: 'purple',
          layout: 'action',
          disabled: this.busy()
            || !this.registeredForClaim()
            || !this.workspace.claimClientCodeReady(),
          progress: this.busyAction() === 'link-operator-group'
            ? { state: 'loading', durationMs: 3000 }
            : null,
          context: { action: 'redeem-token' }
        }];
      }
      case 'revenue': {
        const sync = this.workspace.revenueSync();
        return [{
          id: 'operator-synchronize-revenue',
          label: 'operator.revenue.delivery.synchronize',
          detail: sync
            ? this.revenueSyncStateLabel(sync.state)
            : 'operator.revenue.delivery.synchronize.detail',
          icon: sync ? this.revenueSyncStateIcon(sync.state) : 'sync',
          palette: this.revenueSyncPalette(sync?.state),
          layout: 'action',
          disabled: this.busy(),
          progress: this.busyAction() === 'synchronize-revenue'
            ? { state: 'loading', durationMs: 3000 }
            : null,
          context: { action: 'synchronize-revenue' }
        }];
      }
      case 'configuration':
      case 'community':
      default:
        return [];
    }
  }

  private paymentActionMode(): 'register' | 'update' | 'remove' {
    const configuration = this.workspace.configuration();
    const selectedProvider = this.workspace.configurationDraft()?.payment.providerId ?? null;
    const registeredProvider = configuration?.payment.providerId ?? null;
    if (!selectedProvider && registeredProvider) {
      return 'remove';
    }
    if (
      selectedProvider
      && selectedProvider === registeredProvider
      && configuration?.payment.credentialConfigured
    ) {
      return 'update';
    }
    return 'register';
  }

  private revenueSyncPalette(
    state: OperatorRevenueSyncState | undefined
  ): 'green' | 'orange' | 'red' | 'slate' {
    switch (state) {
      case 'SYNCHRONIZED':
        return 'green';
      case 'PENDING':
      case 'BUSY':
        return 'orange';
      case 'BLOCKED':
      case 'ERROR':
        return 'red';
      case 'DORMANT':
      default:
        return 'slate';
    }
  }

  private titleKey(kind: OperatorMenuKind | null): string {
    switch (kind) {
      case 'updates':
        return 'operator.action.updates';
      case 'claim':
        return 'operator.action.claim.share';
      case 'configuration':
        return 'operator.action.configuration';
      case 'revenue':
        return 'operator.action.revenue';
      case 'community':
        return 'operator.community';
      case 'deployments':
        return 'operator.leaderboard.deployments.title';
      default:
        return 'operator';
    }
  }

  private subtitleKey(kind: OperatorMenuKind | null): string {
    switch (kind) {
      case 'updates':
        return 'operator.update.subtitle';
      case 'claim':
        return 'operator.claim.subtitle';
      case 'configuration':
        return 'operator.configuration.subtitle';
      case 'revenue':
        return 'operator.revenue.subtitle';
      case 'community':
        return 'operator.community.subtitle';
      case 'deployments':
        return 'operator.leaderboard.deployments.subtitle';
      default:
        return '';
    }
  }

  private headerPalette(
    kind: OperatorMenuKind | null
  ): 'teal' | 'violet' | 'blue' | 'green' | 'slate' {
    switch (kind) {
      case 'updates':
        return 'teal';
      case 'claim':
        return 'violet';
      case 'configuration':
        return 'blue';
      case 'revenue':
        return 'green';
      case 'deployments':
        return 'teal';
      case 'community':
      default:
        return 'slate';
    }
  }

}
