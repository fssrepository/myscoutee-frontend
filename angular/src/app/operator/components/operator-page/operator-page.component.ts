import { patchVisibleRowById } from '../../../shared/ui/smart-list-row';
import { OperatorHomeComponent, deploymentActions } from '@fssrepository/myscoutee-base/app/operator/components/operator-home.component';
import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { POPUP_ADAPTERS, POPUP_ADAPTER } from '../../../shared/ui/context/popup-adapter-loaders';
import {
  type ListQuery,



  type AppMenuItem,

  SingleRowComponent,
  SmartListComponent,
  type SmartListConfig,
  type SmartListItemSelectEvent,
  type SmartListLoadPage,
  I18nPipe
} from '@fssrepository/myscoutee-components';
import { Pipe, type PipeTransform, DestroyRef } from '@angular/core';
import { NgComponentOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  Type,
  ViewChild,
  computed,
  effect,
  inject,
  signal
} from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { from } from 'rxjs';

import { USER_BY_ID_LOAD_CONTEXT_KEY } from '../../../shared/core';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';

import type {
  OperatorLeaderboardEntryDto,
  OperatorLeaderboardGroup
} from '../../../shared/core/contracts/operator/workspace-operator.interface';

import { AppRuntimeStore } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/app/app-runtime.store';
import {
  OperatorLeaderboardStore,
  type OperatorLeaderboardFilters
} from '../../../shared/ui/context/stores/operator/operator-leaderboard.store';
import {
  OperatorMenuStore,
  type OperatorMenuKind
} from '../../../shared/ui/context/stores/operator/operator-menu.store';
import { OperatorRegistryStore } from '../../../shared/ui/context/stores/operator/operator-registry.store';
import { RegistryWorkspaceStore } from '../../../shared/ui/context/stores/operator/registry-workspace.store';
import { OperatorLeaderboardSingleRowConverter } from '../../../shared/ui/converters/operator/operator-leaderboard-single-row.converter';

type OperatorActionId = Exclude<
  OperatorMenuKind,
  'community' | 'deployments'
>;

function canOpenLeaderboardDeployments(
  entry: OperatorLeaderboardEntryDto
): boolean {
  return entry.group === 'CLAIMED'
    && Boolean(entry.operatorGroupId?.trim());
}

@Pipe({ name: 'leaderboardEntry', standalone: true })
export class LeaderboardEntryPipe implements PipeTransform {
  private readonly i18n = inject(I18nService);
  private readonly rowConverter = new OperatorLeaderboardSingleRowConverter();

  transform(entry: OperatorLeaderboardEntryDto, _localeRevision: number) {
    const clickable = canOpenLeaderboardDeployments(entry);
    const label = this.i18n.translate(entry.label);
    const row = this.rowConverter.convert({
      ...entry,
      label
    }, {
      locale: this.i18n.currentLanguage(),
      shareLabel: this.i18n.translate('operator.leaderboard.share'),
      unitsLabel: this.i18n.translate('operator.leaderboard.contribution.units'),
      deploymentLabel: this.i18n.translate('operator.leaderboard.deployment'),
      deploymentsLabel: this.i18n.translate('operator.leaderboard.deployments'),
      claimedNodeLabel: this.i18n.translate('operator.leaderboard.claimed.node'),
      unclaimedNodeLabel: this.i18n.translate('operator.leaderboard.unclaimed.node'),
      pendingReviewLabel: this.i18n.translate(
        'operator.claim.verification.pending.action'
      ),
      rejectedReviewLabel: this.i18n.translate(
        'operator.claim.verification.rejected.action'
      ),
      suspendedEligibilityLabel: this.i18n.translate(
        'operator.claim.eligibility.suspended'
      ),
      partiallySuspendedEligibilityLabel: this.i18n.translate(
        'operator.claim.eligibility.partially.suspended'
      ),
      inactiveEligibilityLabel: this.i18n.translate(
        'operator.claim.eligibility.inactive'
      )
    });
    return {
      row: { ...row, clickable },
      ariaLabel: clickable ? `${this.i18n.translate('operator.leaderboard.deployments.open')}: ${label}` : null
    };
  }
}

@Component({
  selector: 'app-operator-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    LeaderboardEntryPipe,
    OperatorHomeComponent,



    I18nPipe,
    MatIconModule,
    NgComponentOutlet,
    SingleRowComponent,
    SmartListComponent
  ],
  templateUrl: './operator-page.component.html',
  styleUrl: './operator-page.component.scss'
})
export class OperatorPageComponent implements OnInit {
  private readonly popupAdapters = inject(POPUP_ADAPTERS);
  protected readonly registry = inject(OperatorRegistryStore);
  protected readonly operatorMenu = inject(OperatorMenuStore);
  protected readonly workspace = inject(RegistryWorkspaceStore);
  protected readonly leaderboard = inject(OperatorLeaderboardStore);
  private readonly runtimeStore = inject(AppRuntimeStore);
  protected readonly i18n = inject(I18nService);
  private readonly profileLoadState = this.runtimeStore.selectLoadingState(
    USER_BY_ID_LOAD_CONTEXT_KEY
  );
  private readonly registrationPopupComponentRef = signal<Type<unknown> | null>(null);
  private readonly actionPopupComponentRef = signal<Type<unknown> | null>(null);
  private readonly leaderboardSmartListRef = signal<
    SmartListComponent<OperatorLeaderboardEntryDto, OperatorLeaderboardFilters> | null
  >(null);
  private readonly initialWorkspaceLoaded = signal(false);

  @ViewChild('leaderboardSmartList')
  protected set leaderboardSmartList(
    value: SmartListComponent<
      OperatorLeaderboardEntryDto,
      OperatorLeaderboardFilters
    > | undefined
  ) {
    this.leaderboardSmartListRef.set(value ?? null);
  }

  protected readonly status = this.registry.status;
  protected readonly registrationPopupComponent = this.registrationPopupComponentRef.asReadonly();
  protected readonly actionPopupComponent = this.actionPopupComponentRef.asReadonly();
  protected readonly activePopup = this.operatorMenu.activePopup;
  protected readonly loading = computed(
    () => this.profileLoadState().status === 'idle'
      || this.profileLoadState().status === 'loading'
      || !this.initialWorkspaceLoaded()
      || (!this.status() && !this.errorMessage())
  );
  protected readonly errorMessage = computed(() => {
    const storeError = this.registry.error().trim();
    if (storeError) {
      return storeError;
    }
    const status = this.status();
    return status?.lastError?.message?.trim()
      || (status?.lifecycle === 'ERROR' ? 'operator.registration.status.error' : '');
  });
  protected readonly actionItems = computed<readonly AppMenuItem<OperatorActionId>[]>(() => {
    const claim = this.workspace.claimStatus();
    const registryActive =
      this.status()?.enabled === true
      && this.status()?.lifecycle === 'REGISTERED';
    const claimPendingReview =
      registryActive
      && claim?.verificationStatus === 'PENDING_REVIEW';
    const claimRejected =
      registryActive
      && claim?.verificationStatus === 'REJECTED';
    const claimSuspended =
      registryActive
      && claim?.claimed
      && claim.eligibilityStatus === 'SUSPENDED';
    const claimInactive =
      registryActive
      && claim?.claimed
      && claim.eligibilityStatus === 'INACTIVE'
      && !claimPendingReview
      && !claimRejected;
    return [
      ...deploymentActions(!!this.workspace.deploymentUpdate()?.updateAvailable),
      {
      id: 'registration',
      label: 'operator.action.node.registration',
      detail: this.status()?.enabled && this.status()?.lifecycle === 'REGISTERED'
        ? 'operator.action.node.registration.registered'
        : 'operator.action.node.registration.detail',
      icon: 'app_registration',
      palette: 'violet',
      kind: 'action',
      layout: 'big'
    },
    {
      id: 'claim',
      label: 'operator.action.claim.share',
      detail: claimRejected
        ? 'operator.action.claim.share.rejected'
        : claimPendingReview
          ? 'operator.action.claim.share.pending'
          : claimSuspended
            ? 'operator.action.claim.share.suspended'
            : claimInactive
              ? 'operator.action.claim.share.inactive'
              : registryActive && claim?.claimed
                ? 'operator.action.claim.share.claimed'
                : 'operator.action.claim.share.detail',
      icon: claimRejected
        ? 'block'
        : claimPendingReview
          ? 'pending_actions'
          : claimSuspended
            ? 'pause_circle'
            : claimInactive
              ? 'gpp_maybe'
              : 'redeem',
      palette: claimRejected || claimSuspended
        ? 'red'
        : claimPendingReview || claimInactive
          ? 'orange'
          : 'amber',
      kind: 'action',
      layout: 'big'
    },
    {
      id: 'revenue',
      label: 'operator.action.revenue',
      detail: 'operator.action.revenue.detail',
      icon: 'payments',
      palette: 'green',
      kind: 'action',
      layout: 'big'
    }];
  });
  protected readonly leaderboardQuery = computed<
    Partial<ListQuery<OperatorLeaderboardFilters>>
  >(() => ({
    page: 0,
    pageSize: 8,
    sort: 'share',
    direction: 'desc',
    filters: { revision: this.leaderboard.revision() }
  }));
  protected readonly leaderboardConfig: SmartListConfig<
    OperatorLeaderboardEntryDto,
    OperatorLeaderboardFilters
  > = {
    pageSize: 8,
    defaultView: 'list',
    defaultSort: 'share',
    defaultDirection: 'desc',
    defaultFilters: { revision: 0 },
    emptyLabel: 'operator.leaderboard.empty',
    emptyDescription: 'operator.leaderboard.empty.description',
    showStickyHeader: false,
    showFirstGroupMarker: true,
    preloadOffsetPx: 180,
    headerProgress: {
      enabled: true,
      placement: 'inline',
      tone: 'accent'
    },
    cacheable: {
      identity: item => item.id
    },
    sortable: {
      sortKey: item => [
        item.group === 'FOUNDER' ? 0 : item.group === 'CLAIMED' ? 1 : 2,
        -Math.max(0, Number(item.sharePercent) || 0),
        -Math.max(0, Number(item.verifiedWeight) || 0),
        item.label,
        item.id
      ]
    },
    groupBy: item => this.leaderboardGroupTitle(item.group),
    containerClass: {
      'operator-leaderboard-smart-list': true
    },
    trackBy: (_index, item) => item.id
  };
  protected readonly loadLeaderboardPage: SmartListLoadPage<
    OperatorLeaderboardEntryDto,
    OperatorLeaderboardFilters
  > = (query, context) => from(this.leaderboard.queryPage(query, context?.signal));

  constructor() {
    const releaseGuide = inject(ExplanationGuideService).registerContext('operator.home');
    inject(DestroyRef).onDestroy(releaseGuide);
    effect(() => {
      const popup = this.activePopup();
      if (popup === 'registration') {
        void this.ensureRegistrationPopupLoaded();
      } else if (popup) {
        void this.ensureActionPopupLoaded();
      }
    });
    effect(() => {
      const smartList = this.leaderboardSmartListRef();
      const mutation = this.leaderboard.latestCacheMutation();
      if (!smartList || !mutation) {
        return;
      }
      for (const id of mutation.removedEntryIds) {
        smartList.removeVisibleItemByIdentity(id, { totalDelta: 0 });
      }
      for (const entry of mutation.leaderboardUpserts) {
        if (patchVisibleRowById(smartList, entry.id, () => entry)) {
          continue;
        }
        smartList.reinsertVisibleItem(entry, {
          totalDelta: 0,
          loadedRange: 'any'
        });
      }
      smartList.adjustVisibleTotal(mutation.leaderboardTotalDelta);
      this.leaderboard.consumeCacheMutation(mutation.sequence);
    });
  }

  ngOnInit(): void {
    void this.loadInitialWorkspace();
  }

  protected openLeaderboardDeployments(
    event: SmartListItemSelectEvent<
      OperatorLeaderboardEntryDto,
      OperatorLeaderboardFilters
    >
  ): void {
    if (!canOpenLeaderboardDeployments(event.item)) {
      return;
    }
    this.operatorMenu.openLeaderboardDeployments(event.item);
  }

  private leaderboardGroupTitle(group: OperatorLeaderboardGroup): string {
    const labelKey = group === 'FOUNDER'
      ? 'operator.leaderboard.group.founder'
      : group === 'CLAIMED'
        ? 'operator.leaderboard.group.claimed.nodes'
        : 'operator.leaderboard.group.unclaimed.nodes';
    return this.i18n.translate(labelKey);
  }

  private async ensureRegistrationPopupLoaded(): Promise<void> {
    if (this.registrationPopupComponentRef()) {
      return;
    }
    const module = await this.popupAdapters.load(POPUP_ADAPTER.OPERATOR_REGISTRY_POPUP);
    this.registrationPopupComponentRef.set(module.OperatorRegistryPopupComponent);
  }

  private async ensureActionPopupLoaded(): Promise<void> {
    if (this.actionPopupComponentRef()) {
      return;
    }
    const module = await this.popupAdapters.load(POPUP_ADAPTER.OPERATOR_ACTION_POPUP);
    this.actionPopupComponentRef.set(module.OperatorActionPopupComponent);
  }

  private async loadInitialWorkspace(): Promise<void> {
    try {
      const status = await this.registry.loadStatus(true);
      if (status?.claimOverview) this.workspace.applyClaimOverview(status.claimOverview);
    } finally {
      this.initialWorkspaceLoaded.set(true);
    }
  }
}
