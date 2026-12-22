import { PricingBuilder } from '../../../../base/builders/payments/pricing.builder';
import { Injectable, inject } from '@angular/core';

import type {
  LocalEventCheckoutBasketItemRecord,
  LocalEventCheckoutBasketRecord,
  LocalEventCheckoutBasketResultState,
  LocalEventCheckoutBasketStatePatchRecord,
  LocalEventCheckoutBasketStatus,
  LocalEventCheckoutLineItemRecord,
  LocalEventCheckoutPricingSummaryRowRecord
} from '../../mappers';
import { LocalEventCheckoutBasketsMapper } from '../../mappers';
import { WorkspaceMemoryDb } from '../../../../common/workspace.db';
import { APP_INDEXED_DB_KEYS } from '../../../../common/product-storage';

interface EventCheckoutBasketRecordCollection {
  byKey: Record<string, LocalEventCheckoutBasketRecord>;
  keys: string[];
}

@Injectable({
  providedIn: 'root'
})
export class LocalEventCheckoutBasketsRepository {
  private readonly memoryDb = inject(WorkspaceMemoryDb);

  async loadBasketByEvent(userId: string, sourceId: string): Promise<LocalEventCheckoutBasketRecord | null> {
    const key = this.recordKey(userId, sourceId);
    if (!key) {
      return null;
    }
    const table = await this.readTable();
    return this.activeBasket(table.byKey[key]);
  }

  async loadBasketsByEvents(
    userId: string,
    sourceIds: readonly string[]
  ): Promise<Map<string, LocalEventCheckoutBasketRecord>> {
    const normalizedUserId = `${userId ?? ''}`.trim();
    const normalizedSourceIds = [...new Set(
      sourceIds.map(sourceId => `${sourceId ?? ''}`.trim()).filter(Boolean)
    )];
    if (!normalizedUserId || normalizedSourceIds.length === 0) {
      return new Map<string, LocalEventCheckoutBasketRecord>();
    }
    const table = await this.readTable();
    const basketsBySourceId = new Map<string, LocalEventCheckoutBasketRecord>();
    for (const sourceId of normalizedSourceIds) {
      const basket = this.activeBasket(table.byKey[this.recordKey(normalizedUserId, sourceId)]);
      if (basket) {
        basketsBySourceId.set(sourceId, basket);
      }
    }
    return basketsBySourceId;
  }

  async loadActiveItemsByEvent(sourceId: string): Promise<LocalEventCheckoutBasketItemRecord[]> {
    const normalizedSourceId = `${sourceId ?? ''}`.trim();
    if (!normalizedSourceId) {
      return [];
    }
    const table = await this.readTable();
    const activeItemsByKey = new Map<string, LocalEventCheckoutBasketItemRecord>();
    for (const basket of Object.values(table.byKey)) {
      if (basket?.sourceId !== normalizedSourceId) {
        continue;
      }
      for (const item of this.uniqueReservationItems(basket.items ?? [])) {
        activeItemsByKey.set(`${basket.userId}::${this.activeItemKey(item)}`, item);
      }
    }
    return [...activeItemsByKey.values()];
  }

  async saveBasket(record: LocalEventCheckoutBasketRecord): Promise<LocalEventCheckoutBasketRecord | null> {
    const userId = record.userId?.trim() ?? '';
    const sourceId = record.sourceId?.trim() ?? '';
    const key = this.recordKey(userId, sourceId);
    if (!key) {
      return null;
    }
    const status = this.normalizeStatus(record.status);
    const currency = record.currency?.trim() || 'USD';
    const items = (record.items ?? [])
      .map(item => this.normalizeBasketItem({
        ...item,
        status: item?.status === 'pay' ? 'pay' : status,
        resultState: item?.resultState ?? 'pending'
      }, status, currency))
      .filter((item): item is LocalEventCheckoutBasketItemRecord => Boolean(item));
    const table = await this.readTable();
    const updatedAtIso = new Date().toISOString();
    const inactiveExistingItems = (table.byKey[key]?.items ?? [])
      .filter(item => !this.isDisplayItem(item));
    const deletedExistingItems = (table.byKey[key]?.items ?? [])
      .filter(item => this.isDisplayItem(item))
      .map(item => this.normalizeBasketItem({
        ...item,
        status: 'deleted',
        resultState: 'deleted',
        updatedAtIso
      }, status, currency))
      .filter((item): item is LocalEventCheckoutBasketItemRecord => Boolean(item));
    const storedItems = [...inactiveExistingItems, ...deletedExistingItems, ...items];
    const activeItems = this.uniqueDisplayItems(storedItems);
    const basket = LocalEventCheckoutBasketsMapper.cloneRecord({
      userId,
      sourceId,
      status,
      items: storedItems,
      pricingSummaryRows: this.aggregatePricingSummaryRows(activeItems),
      lineItems: this.lineItemsFromBasketItems(activeItems),
      totalAmount: this.totalAmountFromBasketItems(activeItems),
      currency,
      slotSourceId: record.slotSourceId ?? activeItems.find(item => item.slotSourceId?.trim())?.slotSourceId ?? null,
      selectedDateKey: activeItems.find(item => item.selectedDateKey?.trim())?.selectedDateKey ?? null,
      checkoutSessionId: activeItems.find(item => item.checkoutSessionId?.trim())?.checkoutSessionId ?? null,
      expiresAtIso: activeItems.find(item => item.expiresAtIso?.trim())?.expiresAtIso ?? null,
      appliedPromoCodes: [...(record.appliedPromoCodes ?? [])]
    });
    if (!basket) {
      return null;
    }
    const byKey = {
      ...table.byKey,
      [key]: basket
    };
    const keys = table.keys.includes(key) ? [...table.keys] : [...table.keys, key];
    await this.memoryDb.writeIndexedDbTableEntry(APP_INDEXED_DB_KEYS.eventCheckoutBaskets, { byKey, keys });
    return this.activeBasket(basket);
  }

  async updateBasketState(
    request: LocalEventCheckoutBasketStatePatchRecord
  ): Promise<LocalEventCheckoutBasketRecord | null> {
    return this.updateBasketStateMatching(request, item => this.isDisplayItem(item)
      && (request.checkoutState !== 'pay' || item.status !== 'pay'));
  }

  async finalizeAcceptedReservation(
    userId: string,
    sourceId: string
  ): Promise<LocalEventCheckoutBasketRecord | null> {
    const basket = await this.loadBasketByEvent(userId, sourceId);
    if (basket && basket.totalAmount > 0 && !basket.checkoutSessionId?.trim()) {
      return this.updateBasketState({ userId, sourceId, checkoutState: 'approved', resultState: 'pending' });
    }
    return this.updateBasketStateMatching({
      userId,
      sourceId,
      checkoutState: 'approved',
      resultState: 'succeeded'
    }, item => this.isReservationItem(item));
  }

  private async updateBasketStateMatching(
    request: LocalEventCheckoutBasketStatePatchRecord,
    shouldUpdate: (item: LocalEventCheckoutBasketItemRecord) => boolean
  ): Promise<LocalEventCheckoutBasketRecord | null> {
    const userId = request.userId?.trim() ?? '';
    const sourceId = request.sourceId?.trim() ?? '';
    const key = this.recordKey(userId, sourceId);
    if (!key) {
      return null;
    }
    const table = await this.readTable();
    const current = table.byKey[key];
    if (!current) {
      return null;
    }
    if (!current.items.some(item => shouldUpdate(item))) {
      return this.activeBasket(current);
    }
    const checkoutState = this.normalizeStatus(request.checkoutState);
    const resultState = request.resultState == null
      ? null
      : this.normalizeResultState(request.resultState);
    const checkoutSessionId = request.checkoutSessionId?.trim() || null;
    const updatedAtIso = new Date().toISOString();
    const basket = LocalEventCheckoutBasketsMapper.cloneRecord({
      ...current,
      status: checkoutState,
      checkoutSessionId: checkoutSessionId ?? current.checkoutSessionId ?? null,
      items: current.items.map(item => shouldUpdate(item)
        ? {
            ...item,
            status: checkoutState,
            resultState: resultState ?? item.resultState ?? 'pending',
            checkoutSessionId: checkoutSessionId ?? item.checkoutSessionId ?? null,
            updatedAtIso
          }
        : item)
    });
    if (!basket) {
      return null;
    }
    await this.memoryDb.writeIndexedDbTableEntry(APP_INDEXED_DB_KEYS.eventCheckoutBaskets, {
      byKey: {
        ...table.byKey,
        [key]: basket
      },
      keys: table.keys.includes(key) ? table.keys : [...table.keys, key]
    });
    return this.activeBasket(basket);
  }

  async purgeExpiredReservations(
    expireMembership: (userId: string, sourceId: string) => void,
    now = Date.now(),
    belongsToGroup: (userId: string, sourceId: string) => boolean = () => true
  ): Promise<number> {
    const table = await this.readTable();
    let count = 0;
    const updatedAtIso = new Date(now).toISOString();
    for (const basket of Object.values(table.byKey)) {
      if (!belongsToGroup(basket.userId, basket.sourceId)) continue;
      const due = basket.items.filter(item =>
        ['draft', 'confirmed', 'waiting', 'approval-pending', 'approved'].includes(item.status)
        && this.isReservationResultState(item.resultState)
        && Number.isFinite(Date.parse(item.expiresAtIso ?? ''))
        && Date.parse(item.expiresAtIso!) <= now);
      if (!due.length) continue;
      expireMembership(basket.userId, basket.sourceId);
      const dueItems = new Set(due);
      basket.items = basket.items.map(item => dueItems.has(item)
        ? { ...item, resultState: 'deleted', updatedAtIso } : item);
      count += due.length;
    }
    if (count) await this.memoryDb.writeIndexedDbTableEntry(APP_INDEXED_DB_KEYS.eventCheckoutBaskets, table);
    return count;
  }

  async clearBasket(userId: string, sourceId: string): Promise<void> {
    const key = this.recordKey(userId, sourceId);
    if (!key) {
      return;
    }
    const table = await this.readTable();
    if (!table.byKey[key]) {
      return;
    }
    const byKey = { ...table.byKey };
    delete byKey[key];
    await this.memoryDb.writeIndexedDbTableEntry(APP_INDEXED_DB_KEYS.eventCheckoutBaskets, {
      byKey,
      keys: table.keys.filter(item => item !== key)
    });
  }

  private async readTable(): Promise<EventCheckoutBasketRecordCollection> {
    await this.memoryDb.whenReady();
    const entry = await this.memoryDb.readIndexedDbTableEntry<EventCheckoutBasketRecordCollection>(
      APP_INDEXED_DB_KEYS.eventCheckoutBaskets
    );
    const byKey = entry?.byKey && typeof entry.byKey === 'object'
      ? Object.fromEntries(
          Object.entries(entry.byKey)
            .map(([key, basket]) => [key, LocalEventCheckoutBasketsMapper.cloneRecord(basket)])
            .filter((entry): entry is [string, LocalEventCheckoutBasketRecord] => Boolean(entry[1]))
        )
      : {};
    const keys = Array.isArray(entry?.keys)
      ? entry.keys.map(key => `${key ?? ''}`.trim()).filter(key => Boolean(byKey[key]))
      : Object.keys(byKey);
    return { byKey, keys };
  }

  private normalizeBasketItem(
    item: LocalEventCheckoutBasketItemRecord | null | undefined,
    fallbackStatus: LocalEventCheckoutBasketStatus,
    fallbackCurrency?: string | null
  ): LocalEventCheckoutBasketItemRecord | null {
    return LocalEventCheckoutBasketsMapper.cloneItemRecord(item, fallbackStatus, fallbackCurrency);
  }

  private activeBasket(
    basket: LocalEventCheckoutBasketRecord | null | undefined
  ): LocalEventCheckoutBasketRecord | null {
    const cloned = LocalEventCheckoutBasketsMapper.cloneRecord(basket);
    const activeItems = this.uniqueDisplayItems(cloned?.items ?? []);
    if (!cloned || activeItems.length === 0) {
      return null;
    }
    const currency = cloned.currency || activeItems.find(item => item.currency)?.currency || 'USD';
    return LocalEventCheckoutBasketsMapper.cloneRecord({
      ...cloned,
      status: activeItems.some(item => item.status === 'pay')
        ? 'pay'
        : activeItems.some(item => item.status === 'approved')
          ? 'approved'
          : activeItems.some(item => item.status === 'approval-pending')
            ? 'approval-pending'
            : activeItems.some(item => item.status === 'waiting')
              ? 'waiting'
              : activeItems.some(item => item.status === 'confirmed')
                ? 'confirmed'
                : 'draft',
      items: activeItems,
      pricingSummaryRows: this.aggregatePricingSummaryRows(activeItems),
      lineItems: this.lineItemsFromBasketItems(activeItems),
      totalAmount: this.totalAmountFromBasketItems(activeItems),
      currency,
      slotSourceId: activeItems.find(item => item.slotSourceId?.trim())?.slotSourceId ?? null,
      selectedDateKey: activeItems.find(item => item.selectedDateKey?.trim())?.selectedDateKey ?? null,
      checkoutSessionId: activeItems.find(item => item.checkoutSessionId?.trim())?.checkoutSessionId ?? null,
      expiresAtIso: activeItems.find(item => item.expiresAtIso?.trim())?.expiresAtIso ?? null
    });
  }

  private lineItemsFromBasketItems(
    items: readonly LocalEventCheckoutBasketItemRecord[]
  ): LocalEventCheckoutLineItemRecord[] {
    return items.map(item => ({
      id: item.id,
      kind: item.kind,
      label: item.label,
      detail: item.detail,
      amount: Math.round((Number(item.amount) || 0) * Math.max(1, Math.trunc(Number(item.quantity) || 1)) * 100) / 100,
      currency: item.currency || 'USD'
    })).filter(item => item.id && item.label);
  }

  private totalAmountFromBasketItems(items: readonly LocalEventCheckoutBasketItemRecord[]): number {
    return Math.round(this.lineItemsFromBasketItems(items)
      .reduce((sum, item) => sum + (Number(item.amount) || 0), 0) * 100) / 100;
  }

  private aggregatePricingSummaryRows(items: readonly LocalEventCheckoutBasketItemRecord[]): LocalEventCheckoutPricingSummaryRowRecord[] {
    const grouped = new Map<string, LocalEventCheckoutPricingSummaryRowRecord>();
    for (const item of items) {
      const fallbackCurrency = item.currency?.trim() || 'USD';
      for (const row of item.pricingSummaryRows ?? []) {
        const label = row.label?.trim() || '';
        if (!label) {
          continue;
        }
        const detail = row.detail?.trim() || '';
        const amount = Number.isFinite(row.amount) ? Number(row.amount) : null;
        const currency = row.currency?.trim() || fallbackCurrency;
        const key = `${row.key?.trim() || label}::${detail}::${amount === null ? 'none' : amount}::${currency}`;
        PricingBuilder.appendPricingSummaryRow(grouped, row, key, label, detail, amount, currency);
      }
    }
    return [...grouped.values()];
  }

  private normalizeStatus(value: unknown): LocalEventCheckoutBasketStatus {
    return LocalEventCheckoutBasketsMapper.normalizeStatus(value);
  }

  private normalizeResultState(value: unknown): LocalEventCheckoutBasketResultState {
    return LocalEventCheckoutBasketsMapper.normalizeResultState(value);
  }

  private isDeletedResultState(
    resultState: LocalEventCheckoutBasketResultState | string | null | undefined
  ): boolean {
    return resultState === 'deleted';
  }

  private isReservationResultState(
    resultState: LocalEventCheckoutBasketResultState | string | null | undefined
  ): boolean {
    return resultState !== 'deleted' && resultState !== 'succeeded';
  }

  private isDisplayItem(item: LocalEventCheckoutBasketItemRecord): boolean {
    return LocalEventCheckoutBasketsMapper.isActiveStatus(item.status)
      && !this.isDeletedResultState(item.resultState);
  }

  private isReservationItem(item: LocalEventCheckoutBasketItemRecord): boolean {
    return LocalEventCheckoutBasketsMapper.isActiveStatus(item.status)
      && this.isReservationResultState(item.resultState);
  }

  private uniqueDisplayItems(
    items: readonly LocalEventCheckoutBasketItemRecord[]
  ): LocalEventCheckoutBasketItemRecord[] {
    const byKey = new Map<string, LocalEventCheckoutBasketItemRecord>();
    for (const item of items) {
      if (!this.isDisplayItem(item)) {
        continue;
      }
      byKey.set(this.activeItemKey(item), item);
    }
    return [...byKey.values()];
  }

  private uniqueReservationItems(
    items: readonly LocalEventCheckoutBasketItemRecord[]
  ): LocalEventCheckoutBasketItemRecord[] {
    const byKey = new Map<string, LocalEventCheckoutBasketItemRecord>();
    for (const item of items) {
      if (!this.isReservationItem(item)) {
        continue;
      }
      byKey.set(this.activeItemKey(item), item);
    }
    return [...byKey.values()];
  }

  private activeItemKey(item: LocalEventCheckoutBasketItemRecord): string {
    const id = item.id?.trim();
    if (id) {
      return id;
    }
    return [
      item.kind,
      item.sourceId?.trim() ?? '',
      item.slotSourceId?.trim() ?? '',
      item.subEventId?.trim() ?? '',
      item.resourceType ?? ''
    ].join(':');
  }

  private recordKey(userId: string, sourceId: string): string {
    return LocalEventCheckoutBasketsMapper.recordKey(userId, sourceId);
  }
}
