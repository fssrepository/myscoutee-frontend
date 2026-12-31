import { POPUP_ADAPTERS, POPUP_ADAPTER } from '../../../shared/ui/context/popup-adapter-loaders';
import { Component, signal, type Signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import { UI_BRANDING, type ListQuery, type AppMenuItem } from '@fssrepository/myscoutee-components';
import type {
  OperatorClaimStatusDto,
  OperatorLeaderboardEntryDto,
  OperatorRegistryStatusDto
} from '../../../shared/core/contracts/operator/workspace-operator.interface';
import { AppRuntimeStore } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/app/app-runtime.store';
import {
  OperatorLeaderboardStore,
  type OperatorLeaderboardCacheMutation,
  type OperatorLeaderboardFilters
} from '../../../shared/ui/context/stores/operator/operator-leaderboard.store';
import {
  OperatorMenuStore,
  type OperatorMenuKind
} from '../../../shared/ui/context/stores/operator/operator-menu.store';
import { OperatorRegistryStore } from '../../../shared/ui/context/stores/operator/operator-registry.store';
import { RegistryWorkspaceStore } from '../../../shared/ui/context/stores/operator/registry-workspace.store';
import { LeaderboardEntryPipe, OperatorPageComponent } from './operator-page.component';

@Component({ template: '' })
class PopupStub {}

describe('OperatorPageComponent', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
  });

  function setup() {
    const error = signal('');
    const load = vi.fn().mockResolvedValue({
      OperatorRegistryPopupComponent: PopupStub, OperatorActionPopupComponent: PopupStub
    });
    const registryStatus = signal<OperatorRegistryStatusDto | null>(
      registeredStatus()
    );
    const registryBusyAction = signal<string | null>(null);
    const activePopup = signal<OperatorMenuKind | null>('registration');
    const leaderboardRevision = signal(0);
    const leaderboardCacheMutation =
      signal<OperatorLeaderboardCacheMutation | null>(null);
    const workspaceBusyAction = signal<string | null>(null);
    const claimStatus = signal<OperatorClaimStatusDto | null>(null);
    const loadStatus = vi.fn().mockResolvedValueOnce(null).mockResolvedValue({ claimOverview: { submission: null } });
    const applyClaimOverview = vi.fn();
    const invalidateLeaderboard = vi.fn();
    const consumeCacheMutation = vi.fn();
    const openLeaderboardDeployments = vi.fn();

    TestBed.configureTestingModule({
      imports: [OperatorPageComponent],
      providers: [
        {provide:POPUP_ADAPTERS,useValue:{load}},
        {
          provide: UI_BRANDING,
          useValue: signal({
            productName: 'MyScoutee',
            homeLabel: 'Community',
            logoUrl: 'assets/logo/heart.webp',
            logoCharacterIndex: null,
            revision: 1
          }).asReadonly()
        },
        {
          provide: OperatorRegistryStore,
          useValue: {
            status: registryStatus.asReadonly(),
            busyAction: registryBusyAction.asReadonly(),
            error: error.asReadonly(),
            loadStatus
          }
        },
        {
          provide: OperatorMenuStore,
          useValue: {
            activePopup: activePopup.asReadonly(),
            open: (kind: OperatorMenuKind) => activePopup.set(kind),
            openLeaderboardDeployments,
            closePopup: () => activePopup.set(null)
          }
        },
        {
          provide: RegistryWorkspaceStore,
          useValue: {
            busyAction: workspaceBusyAction.asReadonly(),
            deploymentUpdate: signal(null).asReadonly(),
            claimStatus: claimStatus.asReadonly(),
            applyClaimOverview,
            loadDeploymentUpdate: vi.fn()
          }
        },
        {
          provide: OperatorLeaderboardStore,
          useValue: {
            revision: leaderboardRevision.asReadonly(),
            error: signal<string | null>(null).asReadonly(),
            latestCacheMutation: leaderboardCacheMutation.asReadonly(),
            consumeCacheMutation,
            invalidate: invalidateLeaderboard,
            queryPage: vi.fn().mockResolvedValue({ items: [], total: 0 })
          }
        },
        {
          provide: AppRuntimeStore,
          useValue: {
            selectLoadingState: () => signal({ status: 'success' }).asReadonly()
          }
        },
        {
          provide: I18nService,
          useValue: {
            revision: () => 0,
            currentLanguage: () => 'en',
            translate: (value: string) => value
          }
        }
      ]
    });

    const fixture = TestBed.createComponent(OperatorPageComponent);
    const componentView = fixture.componentInstance as unknown as {
      loadInitialWorkspace: () => Promise<void>;
      loading: Signal<boolean>;
      leaderboardQuery: Signal<Partial<ListQuery<OperatorLeaderboardFilters>>>;
      actionItems: Signal<readonly AppMenuItem<string>[]>;
      openLeaderboardDeployments: (
        event: { item: OperatorLeaderboardEntryDto }
      ) => void;
      leaderboardSmartList: {
        patchVisibleItem: (
          predicate: (item: OperatorLeaderboardEntryDto) => boolean,
          patch: (item: OperatorLeaderboardEntryDto) => OperatorLeaderboardEntryDto
        ) => boolean;
        removeVisibleItemByIdentity: (
          id: string,
          options: { totalDelta: number }
        ) => boolean;
        reinsertVisibleItem: (
          item: OperatorLeaderboardEntryDto,
          options: { totalDelta: number; loadedRange: string }
        ) => boolean;
        adjustVisibleTotal: (delta: number) => boolean;
      };
    };
    return { fixture, componentView, registryBusyAction, activePopup, leaderboardCacheMutation, workspaceBusyAction,
      claimStatus, loadStatus, applyClaimOverview, invalidateLeaderboard, consumeCacheMutation, openLeaderboardDeployments,
      registryStatus, load, error };
  }

  it('keeps the leaderboard mounted while registration refreshes and the popup closes', async () => {
    const {fixture,componentView,registryBusyAction, activePopup, leaderboardCacheMutation, workspaceBusyAction,
      claimStatus,loadStatus,applyClaimOverview,invalidateLeaderboard,consumeCacheMutation,openLeaderboardDeployments}=setup();
    await componentView.loadInitialWorkspace();
    expect(applyClaimOverview).not.toHaveBeenCalled();
    expect(loadStatus).toHaveBeenCalledExactlyOnceWith(true);
    await componentView.loadInitialWorkspace();
    expect(applyClaimOverview).toHaveBeenCalledExactlyOnceWith({ submission: null });
    const initialQuery = componentView.leaderboardQuery();

    registryBusyAction.set('load');
    expect(componentView.loading()).toBe(false);
    expect(componentView.actionItems().find(item => item.id === 'registration')?.progress)
      .toBeUndefined();

    activePopup.set(null);
    expect(componentView.loading()).toBe(false);
    expect(componentView.leaderboardQuery()).toBe(initialQuery);
    expect(invalidateLeaderboard).not.toHaveBeenCalled();
    expect(componentView.actionItems().map(item => item.id)).toEqual([
      'updates',
      'configuration',
      'registration',
      'claim',
      'revenue'
    ]);
    expect(componentView.actionItems().at(-1)).toEqual(expect.objectContaining({
      label: 'operator.action.revenue',
      palette: 'green',
      layout: 'big'
    }));
    claimStatus.set({
      claimed: true,
      claimedAt: '2026-07-29T12:00:00Z',
      claimantUserId: 'operator-demo',
      claimantName: 'Campus Operator',
      claimantAvatarUrl: null,
      operatorGroupId: 'opg_campus',
      sharePercent: 0,
      verificationCapability: 'AVAILABLE',
      verificationUnavailableReason: null,
      verificationStatus: 'REJECTED',
      verificationSubmittedAt: '2026-07-29T12:00:00Z',
      legalName: 'Campus Operator Ltd.',
      eligibilityStatus: 'INACTIVE'
    });
    expect(componentView.actionItems().find(item => item.id === 'claim'))
      .toEqual(expect.objectContaining({
        label: 'operator.action.claim.share',
        detail: 'operator.action.claim.share.rejected',
        icon: 'block',
        palette: 'red'
      }));
    workspaceBusyAction.set('claim-share');
    expect(componentView.actionItems().find(item => item.id === 'claim')?.progress)
      .toBeUndefined();
    workspaceBusyAction.set('load-configuration');
    expect(componentView.actionItems().find(item => item.id === 'configuration')?.progress)
      .toBeUndefined();
    workspaceBusyAction.set('load-revenue');
    expect(componentView.actionItems().find(item => item.id === 'revenue')?.progress)
      .toBeUndefined();
    registryBusyAction.set('register');
    expect(componentView.actionItems().find(item => item.id === 'registration')?.progress)
      .toBeUndefined();

    const registeredDeployment: OperatorLeaderboardEntryDto = {
      id: 'dep_registered',
      nodeId: 'dep_registered',
      label: 'dep_registered',
      group: 'UNCLAIMED',
      verifiedWeight: 0,
      sharePercent: 0,
      claimed: false,
      eligibilityStatus: 'INACTIVE',
      deploymentCount: 1
    };
    const updatedExistingGroup: OperatorLeaderboardEntryDto = {
      id: 'claimed-group:campus',
      nodeId: null,
      label: 'Campus Operator',
      group: 'CLAIMED',
      verifiedWeight: 65_000,
      sharePercent: 30.03,
      claimed: true,
      eligibilityStatus: 'ACTIVE',
      operatorGroupId: 'campus',
      deploymentCount: 2
    };
    const presenter = TestBed.runInInjectionContext(() => new LeaderboardEntryPipe());
    expect(presenter.transform(updatedExistingGroup, 0).row.clickable).toBe(true);
    expect(presenter.transform(registeredDeployment, 0).row.clickable).toBe(false);
    componentView.openLeaderboardDeployments({ item: updatedExistingGroup });
    expect(openLeaderboardDeployments).toHaveBeenCalledWith(updatedExistingGroup);
    componentView.openLeaderboardDeployments({ item: registeredDeployment });
    expect(openLeaderboardDeployments).toHaveBeenCalledOnce();

    const patchVisibleItem = vi.fn()
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(true);
    const removeVisibleItemByIdentity = vi.fn().mockReturnValue(false);
    const reinsertVisibleItem = vi.fn().mockReturnValue(true);
    const adjustVisibleTotal = vi.fn().mockReturnValue(true);
    componentView.leaderboardSmartList = {
      patchVisibleItem,
      removeVisibleItemByIdentity,
      reinsertVisibleItem,
      adjustVisibleTotal
    };
    leaderboardCacheMutation.set({
      sequence: 1,
      leaderboardUpserts: [registeredDeployment, updatedExistingGroup],
      removedEntryIds: ['node-operator-demo'],
      leaderboardTotalDelta: -1
    });
    TestBed.tick();

    expect(removeVisibleItemByIdentity).toHaveBeenCalledWith(
      'node-operator-demo',
      { totalDelta: 0 }
    );
    expect(patchVisibleItem).toHaveBeenCalledTimes(2);
    expect(patchVisibleItem.mock.calls[1][1](registeredDeployment)).toBe(updatedExistingGroup);
    expect(reinsertVisibleItem).toHaveBeenCalledOnce();
    expect(reinsertVisibleItem).toHaveBeenCalledWith(registeredDeployment, {
      totalDelta: 0,
      loadedRange: 'any'
    });
    expect(adjustVisibleTotal).toHaveBeenCalledOnce();
    expect(adjustVisibleTotal).toHaveBeenCalledWith(-1);
    expect(consumeCacheMutation).toHaveBeenCalledWith(1);
    expect(componentView.leaderboardQuery()).toBe(initialQuery);
    expect(invalidateLeaderboard).not.toHaveBeenCalled();

    fixture.destroy();
  });

  it('loads the registration and action panels separately and reuses them', async () => {
    const { fixture, activePopup, load } = setup();
    const view = fixture.componentInstance;
    for (const popup of ['registration', 'claim', 'registration', 'revenue'] as const) {
      activePopup.set(popup);
      TestBed.tick();
      await Promise.resolve();
    }
    expect(load.mock.calls).toEqual([
      [POPUP_ADAPTER.OPERATOR_REGISTRY_POPUP],
      [POPUP_ADAPTER.OPERATOR_ACTION_POPUP]
    ]);
    expect(view['registrationPopupComponent']()).toBeTruthy();
    expect(view['actionPopupComponent']()).toBeTruthy();
    view['leaderboardSmartList'] = undefined;
    expect(view['leaderboardSmartListRef']()).toBeNull();
  });
  it('resolves registration errors and orders founder, claimed and unclaimed groups', async () => {
    const { fixture, error, registryStatus, componentView } = setup();
    const view = fixture.componentInstance;
    await componentView.loadInitialWorkspace();
    registryStatus.set(null);
    expect(componentView.loading()).toBe(true);
    error.set('  offline ');
    expect(view['errorMessage']()).toBe('offline');
    expect(componentView.loading()).toBe(false);
    expect(componentView.actionItems().find(item => item.id === 'registration')?.detail).toBe(
      'operator.action.node.registration.detail'
    );
    error.set('');
    registryStatus.set({ ...registeredStatus(), lifecycle: 'ERROR' });
    expect(view['errorMessage']()).toBe('operator.registration.status.error');
    registryStatus.set(registeredStatus());
    expect(view['errorMessage']()).toBe('');
    const config = view['leaderboardConfig'];
    for (const [index, group] of (['FOUNDER', 'CLAIMED', 'UNCLAIMED'] as const).entries()) {
      const item = {
        id: 'a',
        label: 'Name',
        group,
        sharePercent: 0,
        verifiedWeight: 0
      } as OperatorLeaderboardEntryDto;
      expect((config.sortable as any).sortKey(item)[0]).toBe(index);
      expect(config.groupBy!(item, { page: 0, pageSize: 8 })).toContain('operator.leaderboard.group.');
    }
  });
  it.each([
    ['PENDING_REVIEW', 'ACTIVE', 'pending', 'pending_actions', 'orange'],
    ['APPROVED', 'SUSPENDED', 'suspended', 'pause_circle', 'red'],
    ['APPROVED', 'INACTIVE', 'inactive', 'gpp_maybe', 'orange'],
    ['VERIFIED', 'ACTIVE', 'claimed', 'redeem', 'amber']
  ] as const)(
    'presents %s and %s on a registered claim',
    (verificationStatus, eligibilityStatus, detail, icon, palette) => {
      const { componentView, claimStatus } = setup();
      claimStatus.set({ claimed: true, verificationStatus, eligibilityStatus } as OperatorClaimStatusDto);
      expect(componentView.actionItems().find(item => item.id === 'claim')).toMatchObject({
        detail: 'operator.action.claim.share.' + detail,
        icon,
        palette
      });
    }
  );
});

function registeredStatus(): OperatorRegistryStatusDto {
  return {
    mode: 'DEMO',
    lifecycle: 'REGISTERED',
    enabled: true,
    simulation: true,
    candidateDefaults: null,
    registryOptions: [],
    draftInspection: null,
    selection: null,
    nodeIdentity: {
      state: 'SIMULATED',
      initializedAt: null
    },
    enrollment: null,
    audit: {
      createdAt: null,
      updatedAt: null,
      lastAttemptAt: null,
      lastSuccessAt: null,
      disabledAt: null,
      updatedBy: null
    },
    lastError: null
  };
}
