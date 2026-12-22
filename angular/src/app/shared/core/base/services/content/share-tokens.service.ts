import { TRANSPORT_ADAPTERS, HTTP_ADAPTER, LOCAL_ADAPTER, type AdapterInstance } from '../../product-adapters';
import { Injectable, inject } from '@angular/core';

import type { ShareTokenCreateRequest, ShareTokenResolvedItem } from '../../../contracts/content/share.interface';

import { BaseRouteModeService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/base-route-mode.service';

@Injectable({
  providedIn: 'root'
})
export class ShareTokensService extends BaseRouteModeService {
  private readonly transportAdapters = inject(TRANSPORT_ADAPTERS);
  private readonly localShareTokensService = this.transportAdapters.reference(LOCAL_ADAPTER.SHARE_TOKENS);
  private readonly httpShareTokensService = this.transportAdapters.reference(HTTP_ADAPTER.SHARE_TOKENS);

  private get shareTokensService(): AdapterInstance<typeof LOCAL_ADAPTER.SHARE_TOKENS> | AdapterInstance<typeof HTTP_ADAPTER.SHARE_TOKENS> {
    return this.resolveRouteService('/share-tokens', this.localShareTokensService, this.httpShareTokensService);
  }

  createToken(request: ShareTokenCreateRequest): Promise<string> {
    return this.shareTokensService.createToken(request);
  }

  resolveToken(token: string, userId: string): Promise<ShareTokenResolvedItem | null> {
    return this.shareTokensService.resolveToken(token, userId);
  }
}
