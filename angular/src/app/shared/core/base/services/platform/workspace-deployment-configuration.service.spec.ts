import { TestBed } from '@angular/core/testing';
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

  it('hydrates the payment provider from the same response as the brand', async () => {
    loadLocalBranding.mockResolvedValue({ ...DEFAULT_PAYMENT_DEPLOYMENT, paymentProviderId: 'stripe' });
    const service = TestBed.inject(WorkspaceDeploymentConfigurationService);
    await service.initialize();
    expect(service.paymentProviderId()).toBe('stripe');
    expect(loadLocalBranding).toHaveBeenCalledOnce();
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
