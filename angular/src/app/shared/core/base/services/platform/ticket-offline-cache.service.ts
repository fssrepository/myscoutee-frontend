import { Injectable } from '@angular/core';

import type * as AssetContracts from '../../../contracts/assets/asset.interface';
import type { UserByIdQueryResponse } from '../../../contracts/accounts/workspace-user.interface';
import { offlineCacheTicketsStorageKey } from '../../../common/product-storage';
import { OfflineCacheService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/offline-cache.service';

interface CachedTicketPagePayload {
  items: readonly AssetContracts.AssetTicketDTO[];
  total: number;
  updatedAtIso: string;
}

@Injectable({
  providedIn: 'root'
})
export class TicketOfflineCacheService extends OfflineCacheService<UserByIdQueryResponse> {
  protected override userStorageKeys(userId: string): string[] {
    return [...super.userStorageKeys(userId), this.ticketStorageKey(userId, 'upcoming'), this.ticketStorageKey(userId, 'past')];
  }

  readTicketPage(userId: string, order: 'upcoming' | 'past'): CachedTicketPagePayload | null {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId) {
      return null;
    }
    const parsed = this.readJson<CachedTicketPagePayload>(this.ticketStorageKey(normalizedUserId, order));
    return parsed ? this.clone(parsed) : null;
  }

  writeTicketPage(
    userId: string,
    order: 'upcoming' | 'past',
    payload: { items: readonly AssetContracts.AssetTicketDTO[]; total: number }
  ): void {
    const normalizedUserId = userId.trim();
    if (!normalizedUserId || this.revokedUsers.has(normalizedUserId)) {
      return;
    }
    this.writeJson(this.ticketStorageKey(normalizedUserId, order), {
      items: this.clone(payload.items),
      total: Math.max(0, Math.trunc(Number(payload.total) || 0)),
      updatedAtIso: new Date().toISOString()
    } satisfies CachedTicketPagePayload);
  }

  private ticketStorageKey(userId: string, order: 'upcoming' | 'past'): string {
    return offlineCacheTicketsStorageKey(userId, order);
  }
}
