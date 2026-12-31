import { TestBed } from '@angular/core/testing';
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { WorkspaceDeploymentConfigurationService } from '../../../base/services/platform/workspace-deployment-configuration.service';
import { PAYMENT_PROVIDER_RESPONSE_HEADER, paymentProviderSyncInterceptor } from './payment-provider-sync.interceptor';

describe('paymentProviderSyncInterceptor', () => {
  it('keeps the active provider until a response sets or explicitly clears it', () => {
    const applyPaymentProviderId = vi.fn();
    TestBed.configureTestingModule({ providers: [
      provideHttpClient(withInterceptors([paymentProviderSyncInterceptor])),
      provideHttpClientTesting(),
      { provide: WorkspaceDeploymentConfigurationService, useValue: { applyPaymentProviderId } }
    ] });
    const http = TestBed.inject(HttpClient);
    const transport = TestBed.inject(HttpTestingController);
    const send = () => {
      http.get('/profile').subscribe();
      return transport.expectOne('/profile');
    };
    send().flush({});
    const update = send();
    expect(applyPaymentProviderId).not.toHaveBeenCalled();
    update.flush({}, { headers: { [PAYMENT_PROVIDER_RESPONSE_HEADER]: 'barion' } });
    send().flush({}, { headers: { [PAYMENT_PROVIDER_RESPONSE_HEADER]: ' None ' } });
    expect(applyPaymentProviderId.mock.calls).toEqual([['barion'], [null]]);
    transport.verify();
  });
});
