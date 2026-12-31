import { computed, signal, type Signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import type {
  OperatorMeasurementSyncDto,
  OperatorRegistryStatusDto
} from '../../../shared/core/contracts/operator/workspace-operator.interface';
import { OperatorMenuStore } from '../../../shared/ui/context/stores/operator/operator-menu.store';
import { OperatorRegistryStore } from '../../../shared/ui/context/stores/operator/operator-registry.store';
import { RegistryWorkspaceStore } from '../../../shared/ui/context/stores/operator/registry-workspace.store';
import { type LinkInputConfig, type AppMenuItem, type PopupModel } from '@fssrepository/myscoutee-components';

import { OperatorRegistryPopupComponent } from './operator-registry-popup.component';

describe('OperatorRegistryPopupComponent', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
  });

  const select = (id: string) => ({ id, item: { id }, sourceEvent: new Event('click') });

  async function setup() {
    const status = registeredStatus();
    const statusSignal = signal<OperatorRegistryStatusDto | null>(status);
    const registryBaseUrl = signal(status.selection?.baseUrl ?? '');
    const expectedRegistryScope = signal(status.selection?.registryScope ?? '');
    const busyAction = signal<string | null>(null);
    const measurementSync = signal<OperatorMeasurementSyncDto | null>(null);
    const applyRegistryDeactivation = vi.fn();
    const error = signal('');
    const closePopup = vi.fn();
    const registryStore = {
      status: statusSignal.asReadonly(),
      replacingBinding: computed(() => registryBaseUrl() !== statusSignal()?.selection?.baseUrl),
      measurementSync: measurementSync.asReadonly(),
      busyAction: busyAction.asReadonly(),
      error: error.asReadonly(),
      notice: signal('').asReadonly(),
      registryBaseUrl: registryBaseUrl.asReadonly(),
      expectedRegistryScope: expectedRegistryScope.asReadonly(),
      registryOptions: computed(() => statusSignal()?.registryOptions ?? []),
      canRegister: computed(() =>
        busyAction() === null
        && registryBaseUrl() !== statusSignal()?.selection?.baseUrl
      ),
      setRegistryBaseUrl: (value: string) => registryBaseUrl.set(value),
      setExpectedRegistryScope: (value: string) => expectedRegistryScope.set(value),
      loadStatus: vi.fn().mockResolvedValue(status),
      synchronizeMeasurements: vi.fn(),
      measurementReportPage: vi.fn().mockResolvedValue({ items: [], total: 0 }),
      requeueMeasurementReport: vi.fn(),
      register: vi.fn(),
      disconnect: vi.fn(),
      clearFeedback: vi.fn(),
      setError: vi.fn(),
      setNotice: vi.fn()
    };

    TestBed.configureTestingModule({
      imports: [OperatorRegistryPopupComponent],
      providers: [
        { provide: OperatorRegistryStore, useValue: registryStore },
        {
          provide: RegistryWorkspaceStore,
          useValue: { applyRegistryDeactivation }
        },
        {
          provide: OperatorMenuStore,
          useValue: {
            activePopup: signal<'registration' | null>('registration').asReadonly(),
            closePopup
          }
        }
      ]
    });

    const fixture = TestBed.createComponent(OperatorRegistryPopupComponent);
    await fixture.whenStable();
    fixture.detectChanges();
    const componentView = fixture.componentInstance as unknown as {
      popupModel: () => PopupModel;
      registryUrlConfig: Signal<LinkInputConfig>;
      registryActionItems: Signal<readonly AppMenuItem<string>[]>;
      measurementSyncActionItems: Signal<readonly AppMenuItem<string>[]>;
      updateRegistryBaseUrl: (value: string) => void;
      registerNode: () => Promise<void>;
    };

    return {
      fixture, componentView, component:fixture.componentInstance, error, closePopup, registryStore,
      applyRegistryDeactivation, status, statusSignal, busyAction, measurementSync, registryBaseUrl
    };
  }

  it('loads status into a compact popup and disables only the current registry selector option', async () => {
    const {fixture,componentView,registryStore,busyAction,status,statusSignal,applyRegistryDeactivation}=await setup();
    expect(registryStore.loadStatus).toHaveBeenCalledOnce();
    busyAction.set('load');
    fixture.detectChanges();
    expect(
      (fixture.nativeElement as HTMLElement)
        .querySelector('.operator-registration__loading app-indicator')
    ).not.toBeNull();
    busyAction.set(null);
    fixture.detectChanges();

    expect(componentView.popupModel().size).toBe('small');
    expect(componentView.popupModel().height).toBe('auto');
    expect(componentView.popupModel().bodyLayout).toBe('default');
    expect(componentView.registryUrlConfig().panelMode).toBe('auto');
    expect(componentView.registryUrlConfig().availableUrls).toEqual([
      expect.objectContaining({
        url: 'https://registry.example.com',
        disabled: true
      }),
      expect.objectContaining({
        url: 'https://registry-two.example.com',
        disabled: false
      })
    ]);
    expect(fixture.nativeElement.textContent).not.toContain('Sample data');
    expect(fixture.nativeElement.textContent).not.toContain('fingerprint');
    expect(fixture.nativeElement.querySelector('[name="expectedRegistryScope"]')).toBeNull();
    expect(
      (fixture.nativeElement as HTMLElement)
        .querySelector<HTMLInputElement>('input[type="url"]')
        ?.readOnly
    ).toBe(true);
    expect(
      fixture.nativeElement.querySelectorAll('.link-input__actions .app-menu__button-row-item')
    ).toHaveLength(4);
    expect(componentView.registryActionItems().map(item => item.id)).toEqual([
      'disconnect',
      'register'
    ]);
    expect(componentView.registryActionItems()[0]).toMatchObject({
      palette: 'danger',
      disabled: false,
      progress: null
    });
    expect(componentView.measurementSyncActionItems()[0]).toMatchObject({
      id: 'synchronize-measurements',
      disabled: false,
      progress: null
    });

    busyAction.set('disconnect');
    expect(componentView.registryActionItems()[0]?.progress).toMatchObject({
      state: 'loading',
      shape: 'button'
    });

    busyAction.set(null);
    const switchedStatus: OperatorRegistryStatusDto = {
      ...status,
      selection: {
        baseUrl: 'https://registry-two.example.com',
        registryScope: 'demo:secondary',
        confirmedAt: '2026-07-29T10:00:00.000Z'
      }
    };
    registryStore.register.mockImplementation(async () => {
      statusSignal.set(switchedStatus);
      return switchedStatus;
    });
    componentView.updateRegistryBaseUrl('https://registry-two.example.com');
    await componentView.registerNode();

    expect(registryStore.register).toHaveBeenCalledOnce();
    expect(applyRegistryDeactivation).toHaveBeenCalledOnce();
  });
  it('displays lifecycle, registration feedback and the actions of the selected registry', async () => {
    const {
      component,
      registryStore,
      closePopup,
      busyAction,
      status,
      statusSignal,
      applyRegistryDeactivation,
      error
    } = await setup();
    const model = component['popupModel']();
    model.onAction?.({ action: { id: 'refresh' } } as Parameters<NonNullable<PopupModel['onAction']>>[0]);
    model.onAction?.({ action: { id: 'other' } } as Parameters<NonNullable<PopupModel['onAction']>>[0]);
    expect(registryStore.loadStatus).toHaveBeenCalledTimes(2);
    model.onClose?.(new Event('click'));
    expect(closePopup).toHaveBeenCalledOnce();
    const labels = {
      REGISTERING: 'registering',
      PENDING: 'registering',
      CONFIGURED: 'configured',
      INSPECTED: 'configured',
      ERROR: 'error',
      DISABLED: 'disabled',
      UNCONFIGURED: 'not.registered'
    } as const;
    for (const lifecycle of Object.keys(labels) as (keyof typeof labels)[]) {
      statusSignal.set({ ...status, lifecycle });
      expect(component['lifecycleLabel']()).toBe('operator.registration.status.' + labels[lifecycle]);
    }
    statusSignal.set(null);
    expect(component['currentRegistryUrl']()).toBe('');
    expect(component['lifecycleLabel']()).toContain('not.registered');
    const option = status.registryOptions![1];
    statusSignal.set({
      ...status,
      mode: 'REAL',
      registryOptions: [
        { ...option, description: 'Info' },
        { ...option, registryScope: '' }
      ]
    });
    expect(component['registryUrlConfig']().availableUrls?.[1]).toMatchObject({
      description: option.baseUrl
    });
    component['updateRegistryBaseUrl']('http://registry.example.test');
    await component['registerNode']();
    expect(registryStore.setError).toHaveBeenCalledWith('operator.registration.error.url.https.required');
    expect(registryStore.register).not.toHaveBeenCalled();
    busyAction.set('register');
    expect(component['registryActionItems']()[1].progress?.state).toBe('loading');
    busyAction.set(null);
    component['updateRegistryBaseUrl'](option.baseUrl);
    await component['registerNode']();
    expect(applyRegistryDeactivation).not.toHaveBeenCalled();
    error.set('operator.registration.error.switch.partial');
    await component['registerNode']();
    expect(applyRegistryDeactivation).toHaveBeenCalledOnce();
    statusSignal.set(null);
    registryStore.register.mockResolvedValueOnce({ ...status, enabled: false });
    component['onRegistryActionSelect'](select('register'));
    await Promise.resolve();
    expect(registryStore.setNotice).not.toHaveBeenCalled();
    component['onRegistryActionSelect'](select('other'));
    expect(registryStore.register).toHaveBeenCalledTimes(3);
    await component['disconnect']();
    expect(applyRegistryDeactivation).toHaveBeenCalledOnce();
    registryStore.disconnect.mockResolvedValueOnce({ ...status, enabled: false });
    component['onRegistryActionSelect'](select('disconnect'));
    await Promise.resolve();
    expect(registryStore.setNotice).toHaveBeenCalledWith('operator.registration.disabled');
    expect(applyRegistryDeactivation).toHaveBeenCalledTimes(2);
  });

  it('maps measurement states, periods and report actions and removes only a confirmed retry', async () => {
    const { component, registryStore, measurementSync, busyAction } = await setup();
    const icons = {
      READY: 'check_circle',
      BUSY: 'schedule',
      BLOCKED: 'report_problem',
      DORMANT: 'pause_circle',
      ERROR: 'error_outline'
    };
    const sync = {
      code: null,
      message: null,
      materialized: 1,
      submitted: 0,
      accepted: 0,
      pending: 0,
      blocked: 1,
      synchronizedAt: '2026-07-12T12:00:00Z'
    };
    expect(component['measurementReportQuery']().filters?.revision).toBe('');
    for (const state of Object.keys(icons) as (keyof typeof icons)[]) {
      measurementSync.set({ ...sync, state });
      expect(component['measurementDelivery']()?.icon).toBe(icons[state]);
      expect(component['measurementSyncActionItems']()[0].detail).toContain(state.toLowerCase());
    }
    busyAction.set('synchronize-measurements');
    expect(component['measurementSyncActionItems']()[0].progress?.state).toBe('loading');
    busyAction.set(null);
    component['onMeasurementSyncActionSelect'](select('other'));
    component['onMeasurementSyncActionSelect'](select('synchronize-measurements'));
    expect(registryStore.synchronizeMeasurements).toHaveBeenCalledOnce();
    const report = {
      id: 'blocked',
      status: 'BLOCKED' as const,
      revision: 1,
      rulesetVersion: 'v1',
      qualifiedMauCount: 1,
      actionCount: 1,
      attemptCount: 1,
      nextRetryAt: null,
      failureCode: null,
      failureMessage: null,
      batchId: null,
      acceptedAt: null,
      createdAt: null,
      period: '2026-07',
      windowStart: '2026-07-01',
      windowEnd: '2026-07-31T23:59:00Z',
      updatedAt: sync.synchronizedAt
    };
    const query = { page: 0, pageSize: 4 };
    const controller = new AbortController();
    registryStore.measurementReportPage.mockResolvedValueOnce({ items: [report], total: 1 });
    type Row = typeof report & {
      actions: Signal<AppMenuItem<string>[]>;
      dates: Signal<{ period: string; end: string }>;
    };
    const loaded = component['loadMeasurementReportPage'](query, { signal: controller.signal });
    const row = await new Promise<Row>((resolve, reject) =>
      loaded.subscribe({
        next: page => resolve(page.items[0] as unknown as Row),
        error: reject
      })
    );
    expect(registryStore.measurementReportPage).toHaveBeenCalledWith(query, controller.signal);
    expect(row.dates().period).toContain('2026');
    expect(row.dates().end).toContain('2026');
    expect(component['formatMeasurementPeriod']('unknown')).toBe('unknown');
    expect(component['formatMeasurementPeriod'](undefined!)).toBe('—');
    const config = component['measurementReportConfig'];
    expect(config.trackBy?.(0, report)).toBe(report.id);
    expect(typeof config.cacheable === 'object' && config.cacheable.identity?.(report, 0, query)).toBe(
      report.id
    );
    expect(row.actions()[0].disabled).toBe(false);
    const list = { removeVisibleItemByIdentity: vi.fn() };
    component['measurementReportsSmartList'] = list as never;
    await component['onMeasurementReportActionSelect'](null!);
    expect(registryStore.requeueMeasurementReport).not.toHaveBeenCalled();
    registryStore.requeueMeasurementReport
      .mockResolvedValueOnce({ status: 'BLOCKED' })
      .mockResolvedValueOnce({ status: 'PENDING' });
    await component['onMeasurementReportActionSelect'](report.id);
    expect(list.removeVisibleItemByIdentity).not.toHaveBeenCalled();
    const retry = component['onMeasurementReportActionSelect'](report.id);
    expect(row.actions()[0].progress?.state).toBe('loading');
    const duplicate = component['onMeasurementReportActionSelect'](report.id);
    await retry;
    await duplicate;
    expect(registryStore.requeueMeasurementReport).toHaveBeenCalledTimes(2);
    expect(list.removeVisibleItemByIdentity).toHaveBeenCalledExactlyOnceWith(report.id, {
      totalDelta: -1
    });
    expect(row.actions()[0].progress).toBeNull();
    component['measurementReportsSmartList'] = undefined;
  });
});

function registeredStatus(): OperatorRegistryStatusDto {
  return {
    mode: 'DEMO',
    lifecycle: 'REGISTERED',
    enabled: true,
    simulation: true,
    candidateDefaults: {
      baseUrl: 'https://registry.example.com',
      registryScope: 'demo:registry'
    },
    registryOptions: [
      {
        id: 'registry-primary',
        label: 'Primary registry',
        baseUrl: 'https://registry.example.com',
        registryScope: 'demo:registry',
        selected: true
      },
      {
        id: 'registry-secondary',
        label: 'Secondary registry',
        baseUrl: 'https://registry-two.example.com',
        registryScope: 'demo:secondary',
        selected: false
      }
    ],
    draftInspection: null,
    selection: {
      baseUrl: 'https://registry.example.com',
      registryScope: 'demo:registry',
      confirmedAt: '2026-07-28T10:00:00.000Z'
    },
    nodeIdentity: {
      state: 'SIMULATED',
      initializedAt: '2026-07-28T10:00:00.000Z'
    },
    enrollment: {
      deploymentCode: 'dep_demo',
      installationTestBatchId: 'batch_demo',
      installationTestAcceptedAt: '2026-07-28T10:00:00.000Z',
      installationTestLedgerIndex: 1,
      completedAt: '2026-07-28T10:00:00.000Z'
    },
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
