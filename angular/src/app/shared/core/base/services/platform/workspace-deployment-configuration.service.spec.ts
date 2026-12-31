import { TestBed } from '@angular/core/testing';
import { GroupWorkspaceContextService } from '../groups/group-workspace-context.service';
import { Router } from '@angular/router';
import { EMPTY } from 'rxjs';
import { DEFAULT_PAYMENT_DEPLOYMENT } from '../../../contracts/platform/payment-deployment-configuration.interface';
import { HttpDeploymentConfigurationService } from '@fssrepository/myscoutee-base/app/shared/core/http/services/platform/deployment-configuration.service';
import { LocalDeploymentConfigurationService } from '@fssrepository/myscoutee-base/app/shared/core/local/source/services/platform/deployment-configuration.service';
import { WorkspaceDeploymentConfigurationService } from './workspace-deployment-configuration.service';
import { SessionService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/session.service';

describe('WorkspaceDeploymentConfigurationService', () => {
  const loadLocalBranding = vi.fn();

  beforeEach(() => {
    loadLocalBranding.mockReset();
    TestBed.configureTestingModule({ providers: [
      { provide: Router, useValue: { url: '/', events: EMPTY } },
      { provide: LocalDeploymentConfigurationService, useValue: { loadBranding: loadLocalBranding } },
      { provide: HttpDeploymentConfigurationService, useValue: { loadBranding: vi.fn() } },
      { provide: SessionService, useValue: { currentSession: () => ({ kind: 'demo', userId: 'owner' }) } }
    ] });
  });

  afterEach(() => TestBed.resetTestingModule());

  it('uses the configured default, respects allowed links and falls back for older responses', async () => {
    const service = TestBed.inject(WorkspaceDeploymentConfigurationService);
    const workspace = TestBed.inject(GroupWorkspaceContextService);
    loadLocalBranding.mockResolvedValueOnce({ availableWorkspaceTypes: ['work', 'dating'], defaultWorkspaceType: 'work' })
      .mockResolvedValueOnce({ availableWorkspaceTypes: ['community'], defaultWorkspaceType: 'work' })
      .mockResolvedValueOnce(DEFAULT_PAYMENT_DEPLOYMENT);
    await service.initialize();
    expect(workspace.resolveType(null)).toBe('work');
    expect(workspace.resolveType('dating')).toBe('dating');
    expect(workspace.resolveType('community')).toBe('work');
    await service.reload();
    expect(workspace.enabledTypes()).toEqual(['community']);
    expect(workspace.resolveType('work')).toBe('community');
    await service.reload();
    expect(workspace.resolveType(null)).toBe('dating');
    expect(workspace.enabledTypes()).toEqual(['dating', 'work', 'community']);
  });

  it('hydrates the payment provider from the same response as the brand', async () => {
    loadLocalBranding.mockResolvedValue({ ...DEFAULT_PAYMENT_DEPLOYMENT, paymentProviderId: 'stripe' });
    const service = TestBed.inject(WorkspaceDeploymentConfigurationService);
    await service.initialize();
    expect(service.paymentProviderId()).toBe('stripe');
    expect(loadLocalBranding).toHaveBeenCalledOnce();
  });

  it('loads the workspace switch once with branding and keeps its value on a failed refresh', async () => {
    const service = TestBed.inject(WorkspaceDeploymentConfigurationService);
    const enabled = TestBed.inject(GroupWorkspaceContextService).interfaceModeSwitchEnabled;
    loadLocalBranding.mockResolvedValueOnce({ ...DEFAULT_PAYMENT_DEPLOYMENT, interfaceModeSwitchEnabled: false })
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ ...DEFAULT_PAYMENT_DEPLOYMENT, interfaceModeSwitchEnabled: true })
      .mockResolvedValueOnce(DEFAULT_PAYMENT_DEPLOYMENT);
    await Promise.all([service.initialize(), service.initialize()]);
    expect(loadLocalBranding).toHaveBeenCalledOnce();
    expect(enabled()).toBe(false);
    await service.reload();
    expect(enabled()).toBe(false);
    await service.reload();
    expect(enabled()).toBe(true);
    enabled.set(false);
    await service.reload();
    expect(enabled()).toBe(true);
  });

  it('preserves currencies and provider on incomplete updates', () => {
    const service = TestBed.inject(WorkspaceDeploymentConfigurationService);
    service.applyPaymentCurrencies(['HUF']);
    service.applyPaymentCurrencies([]);
    service.applyPaymentCurrencies(undefined);
    expect(service.paymentCurrencies()).toEqual(['HUF']);
    service.applyPaymentCardsAvailable(true);
    expect(service.paymentCardsAvailable()).toBe(true);
    service.applyPaymentCardsAvailable(undefined);
    expect(service.paymentCardsAvailable()).toBe(false);
    service.applyPaymentProviderId(' Stripe ');
    for (const invalid of [null, 'offline', { code: 'OTHER' }, { code: 'PAYMENT_PROVIDER_CHANGED' }]) {
      expect(service.applyPaymentProviderChangeResponse(invalid)).toBe(false);
    }
    expect(service.paymentProviderId()).toBe('stripe');
  });

  it('applies a provider-change response directly without reloading configuration', () => {
    const service = TestBed.inject(WorkspaceDeploymentConfigurationService);

    expect(service.applyPaymentProviderChangeResponse({
      code: 'PAYMENT_PROVIDER_CHANGED',
      message: 'Payment provider changed to Barion. Reconnect your card.',
      currentProvider: 'barion'
    })).toBe(true);
    expect(service.paymentProviderId()).toBe('barion');
    expect(loadLocalBranding).not.toHaveBeenCalled();

    expect(service.applyPaymentProviderChangeResponse({
      code: 'PAYMENT_PROVIDER_CHANGED',
      message: 'Payment provider changed to Cash only. Start payment again.',
      currentProvider: null
    })).toBe(true);
    expect(service.paymentProviderId()).toBeNull();
    expect(loadLocalBranding).not.toHaveBeenCalled();
  });
});
