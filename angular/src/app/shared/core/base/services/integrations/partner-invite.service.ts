import { Injectable, inject } from '@angular/core';
import { IntegrationService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/integrations/integration.service';
import { BaseRouteModeService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/base-route-mode.service';
import type { ExternalInviteLinkRequest } from '../../../contracts/integrations/affiliate.interface';
import { TRANSPORT_ADAPTERS, HTTP_ADAPTER, LOCAL_ADAPTER } from '../../product-adapters';
import { ShareTokensService } from '../content/share-tokens.service';

@Injectable({ providedIn: 'root' })
export class PartnerInviteService extends BaseRouteModeService {
  private readonly integrations = inject(IntegrationService);
  private readonly transportAdapters = inject(TRANSPORT_ADAPTERS);
  private readonly shareTokens = inject(ShareTokensService);
  private readonly localService = this.transportAdapters.reference(LOCAL_ADAPTER.INTEGRATION);
  private readonly httpService = this.transportAdapters.reference(HTTP_ADAPTER.INTEGRATION);

  async externalInviteLink(request: ExternalInviteLinkRequest): Promise<{url: string}> {
    const asset = request.ownerType === 'asset';
    if (asset && (this.isLocalRouteEnabled('/integrations') || this.isLocalRouteEnabled('/share-tokens'))) {
      const settings = await this.integrations.loadSettings();
      const token = await this.shareTokens.createToken({ kind: 'asset', entityId: request.entityId, assetType: request.assetType });
      if (!token) throw new Error('Share link unavailable');
      const url = new URL(this.integrations.absoluteBaseUrl(settings.affiliate.url));
      url.pathname = '/game';
      url.searchParams.set('sharedAsset', token);
      return {url: url.toString()};
    }
    const service = asset ? this.httpService : this.resolveRouteService(
      request.ownerType === 'community' ? '/groups' : '/activities/events', this.localService, this.httpService
    );
    const link = await service.externalInviteLink(request);
    return {url: this.integrations.absoluteBaseUrl(link.url)};
  }
}
