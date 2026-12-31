import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';

import { requestWithAbort } from '@fssrepository/myscoutee-base/app/shared/core/http/request-lifecycle';
import { environment } from '../../../../../../environments/environment';
import { RouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/route-delay.service';

export interface PaymentSimulatorConfigurationAccessDto {
  url: string;
  expiresAt: string;
}

@Injectable({ providedIn: 'root' })
export class HttpPaymentSimulatorAdminService {
  private static readonly CONFIGURATION_ROUTE = '/admin/payment-simulator/configuration-access';
  private static readonly AUTHORIZATION_ROUTE = '/admin/payment-simulator/authorization-access';
  private readonly http = inject(HttpClient);
  private readonly routeDelay = inject(RouteDelayService);

  createConfigurationAccess(): Promise<PaymentSimulatorConfigurationAccessDto> {
    return this.createAccess(HttpPaymentSimulatorAdminService.CONFIGURATION_ROUTE);
  }

  createAuthorizationAccess(): Promise<PaymentSimulatorConfigurationAccessDto> {
    return this.createAccess(HttpPaymentSimulatorAdminService.AUTHORIZATION_ROUTE);
  }

  private async createAccess(route: string): Promise<PaymentSimulatorConfigurationAccessDto> {
    const authorization = route === HttpPaymentSimulatorAdminService.AUTHORIZATION_ROUTE;
    const unavailable = authorization ? 'admin.payment.simulator.authorization.unavailable' : 'admin.payment.simulator.unavailable';
    const configurationEndpoint = environment.paymentSimulatorConfigUrl?.trim();
    if (!configurationEndpoint) throw new Error(unavailable);
    const endpoint = authorization ? `${environment.apiBaseUrl}${route}` : configurationEndpoint;
    const response = await this.routeDelay.withRequestTimeout(
      route,
      requestWithAbort(this.http.post<PaymentSimulatorConfigurationAccessDto | null>(endpoint, {})),
      authorization ? 'admin.payment.simulator.authorization.timeout' : 'admin.payment.simulator.timeout'
    );
    const url = `${response?.url ?? ''}`.trim();
    const expiresAt = `${response?.expiresAt ?? ''}`.trim();
    if (!url || !expiresAt || !this.isAllowedUrl(url)) {
      throw new Error(unavailable);
    }
    return { url, expiresAt };
  }

  private isAllowedUrl(value: string): boolean {
    try {
      const parsed = new URL(value);
      return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch {
      return false;
    }
  }
}
