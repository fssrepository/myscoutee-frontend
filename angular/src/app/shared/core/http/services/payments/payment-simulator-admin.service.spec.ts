import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { RouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/route-delay.service';
import { environment } from '../../../../../../environments/environment';
import { HttpPaymentSimulatorAdminService } from './payment-simulator-admin.service';

describe('HttpPaymentSimulatorAdminService', () => {
  const configured = environment.paymentSimulatorConfigUrl;
  const endpoint = '/admin/simulator/config';
  const withRequestTimeout = vi.fn((_route, promise, _key) => promise);
  let http: HttpTestingController;
  let service: HttpPaymentSimulatorAdminService;

  beforeEach(() => {
    environment.paymentSimulatorConfigUrl = ' ' + endpoint + ' ';
    TestBed.configureTestingModule({ providers: [
      provideHttpClient(), provideHttpClientTesting(), { provide: RouteDelayService, useValue: { withRequestTimeout } }
    ] });
    service = TestBed.inject(HttpPaymentSimulatorAdminService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    environment.paymentSimulatorConfigUrl = configured;
    http.verify();
    withRequestTimeout.mockClear();
    TestBed.resetTestingModule();
  });

  describe.each(['configuration', 'authorization'])('%s access', kind => {
    const route = '/admin/payment-simulator/' + kind + '-access';
    const authorization = kind === 'authorization';
    const key = 'admin.payment.simulator.' + (authorization ? 'authorization.' : '');
    const request = () => authorization ? service.createAuthorizationAccess() : service.createConfigurationAccess();
    const response = () => http.expectOne({ method: 'POST', url: authorization ? environment.apiBaseUrl + route : endpoint });

    it.each(['https://payments.example/settings', 'http://localhost:8500/approve'])('normalizes %s', async url => {
      const result = request();
      const access = response();
      expect(access.request.body).toEqual({});
      expect(withRequestTimeout).toHaveBeenCalledWith(route, expect.anything(), key + 'timeout');
      access.flush({ url: ' ' + url + ' ', expiresAt: ' 2027-01-01 ' });
      await expect(result).resolves.toEqual({ url, expiresAt: '2027-01-01' });
    });

    it('does not request access when no simulator is configured', async () => {
      environment.paymentSimulatorConfigUrl = null;
      await expect(request()).rejects.toThrow(key + 'unavailable');
      expect(withRequestTimeout).not.toHaveBeenCalled();
    });

    it.each([null, { url: ' ' }, { url: 'https://payments.example' },
      { url: '/relative', expiresAt: 'later' }, { url: 'data:text/plain,test', expiresAt: 'later' }
    ])('rejects unusable access data %j', async body => {
      const result = request();
      response().flush(body);
      await expect(result).rejects.toThrow(key + 'unavailable');
    });
  });
});
