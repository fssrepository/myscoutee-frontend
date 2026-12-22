import { Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { HttpIntegrationService } from '@fssrepository/myscoutee-base/app/shared/core/http/services/integrations/integration.service';
import type { ExternalInviteLinkRequest } from '../../../contracts/integrations/affiliate.interface';

@Injectable({ providedIn: 'root' })
export class PartnerInviteHttpService extends HttpIntegrationService {
  externalInviteLink(request: ExternalInviteLinkRequest): Promise<{url: string}> {
    return firstValueFrom(this.http.post<{url: string}>(`${this.apiBaseUrl}/auth/me/partner-invite/link`, request));
  }
}
