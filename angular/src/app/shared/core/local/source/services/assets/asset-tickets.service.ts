import { Injectable, inject } from '@angular/core';

import { LocalRouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/local/source/services/platform/route-delay.service';
import { LocalAssetTicketsRepository } from '../../repositories/assets/asset-tickets.repository';

import type * as AssetContracts from '../../../../contracts/assets/asset.interface';
@Injectable({
  providedIn: 'root'
})
export class LocalAssetTicketsService extends LocalRouteDelayService {
  private static readonly ASSET_TICKETS_ROUTE = '/assets/tickets';
  private static readonly ASSET_TICKET_VALIDATION_ROUTE = '/assets/tickets/validate';
  private readonly assetTicketsRepository = inject(LocalAssetTicketsRepository);

  peekTicketCountByUser(userId: string): number {
    return this.assetTicketsRepository.peekTicketCountByUser(userId);
  }

  async queryTicketPage(query: AssetContracts.AssetTicketPageQueryDTO): Promise<AssetContracts.AssetTicketPageResultDTO> {
    return this.withRouteDelay(LocalAssetTicketsService.ASSET_TICKETS_ROUTE, () =>
      this.assetTicketsRepository.queryTicketPage(query));
  }

  async syncTickets(
    request: AssetContracts.AssetTicketSyncRequestDTO,
    signal?: AbortSignal
  ): Promise<AssetContracts.AssetTicketSyncResultDTO> {
    const response = await this.withRouteDelay(LocalAssetTicketsService.ASSET_TICKETS_ROUTE, async () =>
      this.assetTicketsRepository.syncTickets(request), signal);
    signal?.throwIfAborted();
    return response;
  }

  async validateTicket(
    request: AssetContracts.AssetTicketValidationRequestDTO
  ): Promise<AssetContracts.AssetTicketValidationDTO> {
    await this.waitForRouteDelay(LocalAssetTicketsService.ASSET_TICKET_VALIDATION_ROUTE);
    return this.assetTicketsRepository.validateTicket(request);
  }

}
