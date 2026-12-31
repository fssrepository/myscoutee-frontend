import { Injectable, inject } from '@angular/core';
import { PricingBuilder } from '../../../../base/builders/payments/pricing.builder';
import { WorkspaceMemoryDb } from '../../../../common/workspace.db';
import { APP_INDEXED_DB_KEYS } from '../../../../common/product-storage';
import {
  LocalEventCheckoutBasketsMapper as BasketMapper,
  type LocalEventCheckoutBasketItemRecord as BasketItem,
  type LocalEventCheckoutBasketRecord as Basket,
  type LocalEventCheckoutBasketStatePatchRecord as BasketPatch
} from '../../mappers';

interface EventCheckoutBasketRecordCollection {
  byKey: Record<string, Basket>;
  keys: string[];
}

const tableKey = APP_INDEXED_DB_KEYS.eventCheckoutBaskets;
const displayOrder: readonly Basket['status'][] = ['draft', 'confirmed', 'waiting', 'approval-pending', 'approved', 'pay'];

@Injectable({ providedIn: 'root' })
export class LocalEventCheckoutBasketsRepository {
  private readonly memoryDb = inject(WorkspaceMemoryDb);

  async loadBasketByEvent(userId: string, sourceId: string): Promise<Basket | null> {
    const key = BasketMapper.recordKey(userId, sourceId);
    if (!key) return null;
    const table = await this.readTable();
    return this.activeBasket(BasketMapper.cloneRecord(table.byKey[key]));
  }

  async loadBasketsByEvents(userId: string, sourceIds: readonly string[]): Promise<Map<string, Basket>> {
    const baskets = new Map<string, Basket>();
    const ids = new Set(sourceIds.map(id => id?.trim()).filter(Boolean));
    if (!userId?.trim() || !ids.size) return baskets;
    const { byKey } = await this.readTable();
    for (const id of ids) {
      const basket = this.activeBasket(BasketMapper.cloneRecord(byKey[BasketMapper.recordKey(userId, id)]));
      if (basket) baskets.set(id, basket);
    }
    return baskets;
  }

  // Slot capacity and the viewer's selection must reflect the same snapshot.
  async loadSlotReservations(userId: string, sourceId: string) {
    const viewerKey = BasketMapper.recordKey(userId, sourceId);
    const { byKey } = await this.readTable();
    let basket: Basket | null = null;
    const reservations: BasketItem[] = [];
    for (const key in byKey) {
      if (byKey[key]?.sourceId?.trim() !== sourceId) continue;
      const record = BasketMapper.cloneRecord(byKey[key]);
      if (!record) continue;
      if (key === viewerKey) basket = this.activeBasket(record);
      reservations.push(...this.uniqueItems(record.items, true));
    }
    return { basket, reservations };
  }

  async saveBasket(record: Basket): Promise<Basket | null> {
    const incoming = BasketMapper.cloneRecord(record);
    if (!incoming) return null;
    const { userId, sourceId, status } = incoming;
    const key = BasketMapper.recordKey(userId, sourceId);
    for (const item of incoming.items) {
      if (item.status !== 'pay') item.status = status;
    }
    const active = this.activeBasket(incoming);
    await this.memoryDb.whenReady();
    await this.memoryDb.updateIndexedDbTableEntry<EventCheckoutBasketRecordCollection>(tableKey, entry => {
      const table = this.table(entry);
      const current = BasketMapper.cloneRecord(table.byKey[key]);
      const updatedAtIso = new Date().toISOString();
      const history = current?.items ?? [];
      for (const item of history) {
        if (!this.isDisplayItem(item)) continue;
        item.status = 'deleted';
        item.resultState = 'deleted';
        item.updatedAtIso = updatedAtIso;
      }
      if (!table.byKey[key]) table.keys.push(key);
      table.byKey[key] = {
        ...incoming,
        ...(active ?? {
          lineItems: [], pricingSummaryRows: [], totalAmount: 0,
          selectedDateKey: null, checkoutSessionId: null, expiresAtIso: null
        }),
        status,
        items: history.concat(incoming.items),
        slotSourceId: incoming.slotSourceId ?? active?.slotSourceId ?? null
      };
      return table;
    });
    return active;
  }

  async updateBasketState(request: BasketPatch): Promise<Basket | null> {
    return this.updateBasketStateMatching(request, false);
  }

  async finalizeAcceptedReservation(userId: string, sourceId: string): Promise<Basket | null> {
    return this.updateBasketStateMatching({ userId, sourceId, checkoutState: 'approved' }, true);
  }

  private async updateBasketStateMatching(request: BasketPatch, finalize: boolean): Promise<Basket | null> {
    const key = BasketMapper.recordKey(request.userId, request.sourceId);
    if (!key) return null;
    const status = BasketMapper.normalizeStatus(request.checkoutState);
    const sessionId = request.checkoutSessionId?.trim();
    await this.memoryDb.whenReady();
    const saved = await this.memoryDb.updateIndexedDbTableEntry<EventCheckoutBasketRecordCollection>(tableKey, entry => {
      const table = this.table(entry);
      const current = BasketMapper.cloneRecord(table.byKey[key]);
      if (!current) return table;
      const active = finalize ? this.activeBasket(current) : null;
      const paymentDue = active && active.totalAmount > 0 && !active.checkoutSessionId;
      const result = finalize ? (paymentDue ? 'pending' : 'succeeded') : request.resultState;
      const updatedAtIso = new Date().toISOString();
      let changed = false;
      for (const item of current.items) {
        if (!this.isDisplayItem(item) || (status === 'pay' && item.status === 'pay')) continue;
        if (finalize && !paymentDue && BasketMapper.isInactiveResultState(item.resultState)) continue;
        item.status = status;
        if (result != null) item.resultState = BasketMapper.normalizeResultState(result);
        if (sessionId) item.checkoutSessionId = sessionId;
        item.updatedAtIso = updatedAtIso;
        changed = true;
      }
      if (changed) {
        current.status = status;
        if (sessionId) current.checkoutSessionId = sessionId;
        table.byKey[key] = current;
      }
      return table;
    });
    return this.activeBasket(BasketMapper.cloneRecord(saved.byKey[key]));
  }

  async purgeExpiredReservations(
    expireMembership: (userId: string, sourceId: string) => void,
    now = Date.now(),
    belongsToGroup: (userId: string, sourceId: string) => boolean = () => true
  ): Promise<number> {
    const due = (item: BasketItem) => BasketMapper.isActiveStatus(item?.status) && item.status !== 'pay'
      && !BasketMapper.isInactiveResultState(item.resultState) && Date.parse(item.expiresAtIso ?? '') <= now;
    const { byKey } = await this.readTable();
    const candidates = Object.keys(byKey).filter(key => {
      const row = byKey[key];
      return row?.items?.some(due) && belongsToGroup(row.userId, row.sourceId);
    });
    if (!candidates.length) return 0;
    const updatedAtIso = new Date(now).toISOString();
    const expired: Basket[] = [];
    let count = 0;
    await this.memoryDb.updateIndexedDbTableEntry<EventCheckoutBasketRecordCollection>(tableKey, entry => {
      const table = this.table(entry);
      for (const key of candidates) {
        const basket = BasketMapper.cloneRecord(table.byKey[key]);
        if (!basket) continue;
        const before = count;
        for (const item of basket.items) {
          if (!due(item)) continue;
          item.resultState = 'deleted';
          item.updatedAtIso = updatedAtIso;
          count++;
        }
        if (count > before) {
          table.byKey[key] = basket;
          expired.push(basket);
        }
      }
      return table;
    });
    for (const basket of expired) expireMembership(basket.userId, basket.sourceId);
    return count;
  }

  private async readTable(): Promise<EventCheckoutBasketRecordCollection> {
    await this.memoryDb.whenReady();
    return this.table(await this.memoryDb.readIndexedDbTableEntry<EventCheckoutBasketRecordCollection>(tableKey));
  }

  private table(entry: EventCheckoutBasketRecordCollection | null): EventCheckoutBasketRecordCollection {
    const byKey = entry?.byKey ?? {};
    return { byKey, keys: Array.isArray(entry?.keys) ? entry.keys : Object.keys(byKey) };
  }

  private isDisplayItem(item: BasketItem): boolean {
    return BasketMapper.isActiveStatus(item.status) && item.resultState !== 'deleted';
  }

  private uniqueItems(items: readonly BasketItem[], reservationsOnly: boolean): BasketItem[] {
    const byId = new Map<string, BasketItem>();
    for (const item of items) {
      if (!this.isDisplayItem(item) || (reservationsOnly && BasketMapper.isInactiveResultState(item.resultState))) continue;
      byId.set(item.id, item);
    }
    return [...byId.values()];
  }

  private activeBasket(basket: Basket | null): Basket | null {
    if (!basket) return null;
    const items = this.uniqueItems(basket.items, false);
    if (!items.length) return null;
    let rank = 0;
    let slotSourceId = null, selectedDateKey = null, checkoutSessionId = null;
    for (const item of items) {
      rank = Math.max(rank, displayOrder.indexOf(item.status));
      slotSourceId ||= item.slotSourceId;
      selectedDateKey ||= item.selectedDateKey;
      checkoutSessionId ||= item.checkoutSessionId;
    }
    return {
      ...basket,
      ...PricingBuilder.checkoutSummary(items, basket.currency, '::'),
      currency: basket.currency,
      status: displayOrder[rank],
      slotSourceId, selectedDateKey, checkoutSessionId, items
    };
  }
}
