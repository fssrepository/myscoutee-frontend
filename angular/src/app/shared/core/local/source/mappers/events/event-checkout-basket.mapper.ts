import type {
  EventCheckoutBasket,
  EventCheckoutBasketItem,
  EventCheckoutLineItem,
  EventCheckoutPricingSummaryRow,
  EventCheckoutRequest,
  EventCheckoutResultState,
  EventCheckoutState,
  EventCheckoutStateChangeRequest
} from '../../../../contracts/common/activity.interface';

export type LocalEventCheckoutBasketStatus = EventCheckoutState | 'deleted';
export type LocalEventCheckoutBasketResultState = EventCheckoutResultState;

export type LocalEventCheckoutPricingSummaryRowRecord = EventCheckoutPricingSummaryRow;
export type LocalEventCheckoutLineItemRecord = EventCheckoutLineItem;

export interface LocalEventCheckoutBasketItemRecord extends Omit<EventCheckoutBasketItem, 'status'> {
  status: LocalEventCheckoutBasketStatus;
}

export interface LocalEventCheckoutBasketRecord extends Omit<EventCheckoutBasket, 'status' | 'items'> {
  status: LocalEventCheckoutBasketStatus;
  items: LocalEventCheckoutBasketItemRecord[];
}

export interface LocalEventCheckoutBasketStatePatchRecord {
  userId: string;
  sourceId: string;
  checkoutState: LocalEventCheckoutBasketStatus;
  resultState?: LocalEventCheckoutBasketResultState | null;
  checkoutSessionId?: string | null;
}

export class LocalEventCheckoutBasketsMapper {
  static toRecordFromRequest(request: EventCheckoutRequest): LocalEventCheckoutBasketRecord | null {
    const userId = request.userId?.trim() ?? '';
    const sourceId = request.sourceId?.trim() ?? '';
    if (!userId || !sourceId) {
      return null;
    }
    const status = this.normalizeDtoStatus(request.checkoutState);
    const currency = request.currency?.trim() || 'USD';
    const items: LocalEventCheckoutBasketItemRecord[] = [];
    let slotSourceId = request.slotSourceId?.trim() || null;
    let selectedDateKey = null, checkoutSessionId = null, expiresAtIso = null;
    for (const item of request.basketItems ?? []) {
      const row = this.cloneItemRecord({
        ...item,
        status: item?.status === 'pay' ? 'pay' : status
      }, status, currency);
      if (!row) continue;
      items.push(row);
      slotSourceId ||= row.slotSourceId ?? null;
      selectedDateKey ||= row.selectedDateKey;
      checkoutSessionId ||= row.checkoutSessionId;
      expiresAtIso ||= row.expiresAtIso;
    }
    return {
      userId,
      sourceId,
      status,
      items,
      pricingSummaryRows: this.pricingRowsToRecords(request.pricingSummaryRows, currency),
      lineItems: this.lineItemsToRecords(request.lineItems, currency),
      totalAmount: this.roundMoney(request.totalAmount),
      currency,
      slotSourceId, selectedDateKey, checkoutSessionId, expiresAtIso,
      appliedPromoCodes: this.normalizeAppliedPromoCodes(request.appliedPromoCodes)
    };
  }

  static toStatePatchRecord(
    request: Pick<EventCheckoutStateChangeRequest, 'userId' | 'sourceId' | 'checkoutState' | 'resultState' | 'checkoutSessionId'>
  ): LocalEventCheckoutBasketStatePatchRecord | null {
    const userId = request.userId?.trim() ?? '';
    const sourceId = request.sourceId?.trim() ?? '';
    if (!userId || !sourceId) {
      return null;
    }
    return {
      userId,
      sourceId,
      checkoutState: this.normalizeStatus(request.checkoutState),
      resultState: request.resultState == null
        ? null
        : this.normalizeResultState(request.resultState),
      checkoutSessionId: request.checkoutSessionId?.trim() || null
    };
  }

  static toDto(record: LocalEventCheckoutBasketRecord | null | undefined): EventCheckoutBasket | null {
    const basket = this.cloneRecord(record);
    if (!basket) return null;
    return {
      ...basket,
      status: this.normalizeDtoStatus(basket.status),
      items: basket.items.map(item => ({ ...item, status: this.normalizeDtoStatus(item.status) }))
    };
  }

  static cloneRecord(record: LocalEventCheckoutBasketRecord | null | undefined): LocalEventCheckoutBasketRecord | null {
    const userId = record?.userId?.trim() ?? '';
    const sourceId = record?.sourceId?.trim() ?? '';
    if (!userId || !sourceId) {
      return null;
    }
    const currency = record?.currency?.trim() || 'USD';
    const status = this.normalizeStatus(record?.status);
    return {
      userId,
      sourceId,
      status,
      items: (record?.items ?? [])
        .map(item => this.cloneItemRecord(item, status, currency))
        .filter((item): item is LocalEventCheckoutBasketItemRecord => Boolean(item)),
      pricingSummaryRows: this.pricingRowsToRecords(record?.pricingSummaryRows, currency),
      lineItems: this.lineItemsToRecords(record?.lineItems, currency),
      totalAmount: this.roundMoney(record?.totalAmount),
      currency,
      slotSourceId: record?.slotSourceId?.trim() || null,
      selectedDateKey: record?.selectedDateKey?.trim() || null,
      checkoutSessionId: record?.checkoutSessionId?.trim() || null,
      expiresAtIso: record?.expiresAtIso?.trim() || null,
      appliedPromoCodes: this.normalizeAppliedPromoCodes(record?.appliedPromoCodes)
    };
  }

  static cloneItemRecord(
    record: LocalEventCheckoutBasketItemRecord | null | undefined,
    fallbackStatus: LocalEventCheckoutBasketStatus = 'draft',
    fallbackCurrency?: string | null
  ): LocalEventCheckoutBasketItemRecord | null {
    const id = record?.id?.trim() ?? '';
    const sourceId = record?.sourceId?.trim() ?? '';
    const label = record?.label?.trim() ?? '';
    if (!id || !sourceId || !label) {
      return null;
    }
    const currency = record?.currency?.trim() || fallbackCurrency?.trim() || 'USD';
    return {
      id,
      kind: this.normalizeKind(record?.kind),
      sourceId,
      slotSourceId: record?.slotSourceId?.trim() || null,
      slotTemplateId: record?.slotTemplateId?.trim() || null,
      selectedDateKey: record?.selectedDateKey?.trim() || null,
      subEventId: record?.subEventId?.trim() || null,
      resourceType: record?.resourceType ?? null,
      label,
      detail: record?.detail?.trim() || '',
      amount: this.roundMoney(record?.amount),
      currency,
      quantity: Math.max(1, Math.trunc(Number(record?.quantity) || 1)),
      status: this.normalizeStatus(record?.status ?? fallbackStatus),
      resultState: this.normalizeResultState(record?.resultState),
      pricingSummaryRows: this.pricingRowsToRecords(record?.pricingSummaryRows, currency),
      checkoutSessionId: record?.checkoutSessionId?.trim() || null,
      createdAtIso: record?.createdAtIso?.trim() || null,
      updatedAtIso: record?.updatedAtIso?.trim() || null,
      expiresAtIso: record?.expiresAtIso?.trim() || null
    };
  }

  static normalizeStatus(value: unknown): LocalEventCheckoutBasketStatus {
    return value === 'confirmed'
      || value === 'waiting'
      || value === 'approval-pending'
      || value === 'approved'
      || value === 'pay'
      || value === 'cancelled'
      || value === 'rejected'
      || value === 'deleted'
        ? value
        : 'draft';
  }

  static normalizeDtoStatus(value: unknown): EventCheckoutState {
    const status = this.normalizeStatus(value);
    return status === 'deleted' ? 'draft' : status;
  }

  static normalizeResultState(value: unknown): LocalEventCheckoutBasketResultState {
    return value === 'deleted' || value === 'succeeded' || value === 'failed'
      ? value
      : 'pending';
  }

  static isInactiveResultState(resultState: LocalEventCheckoutBasketResultState | string | null | undefined): boolean {
    return resultState === 'deleted' || resultState === 'succeeded';
  }

  static isActiveStatus(status: LocalEventCheckoutBasketStatus | string | null | undefined): boolean {
    return status === 'draft'
      || status === 'confirmed'
      || status === 'waiting'
      || status === 'approval-pending'
      || status === 'approved'
      || status === 'pay';
  }

  static recordKey(userId: string, sourceId: string): string {
    const normalizedUserId = `${userId ?? ''}`.trim();
    const normalizedSourceId = `${sourceId ?? ''}`.trim();
    return normalizedUserId && normalizedSourceId ? `${normalizedUserId}::${normalizedSourceId}` : '';
  }

  private static pricingRowsToRecords(
    rows: readonly LocalEventCheckoutPricingSummaryRowRecord[] | null | undefined,
    currency: string
  ): LocalEventCheckoutPricingSummaryRowRecord[] {
    return (rows ?? []).map(row => ({
      key: row.key?.trim() || row.label?.trim() || 'pricing',
      label: row.label?.trim() || 'Pricing',
      detail: row.detail?.trim() || null,
      amount: Number.isFinite(row.amount) ? this.roundMoney(Number(row.amount)) : null,
      currency: row.currency?.trim() || currency,
      multiplier: Number.isFinite(row.multiplier) ? Math.max(1, Math.trunc(Number(row.multiplier))) : null
    }));
  }

  private static lineItemsToRecords(
    items: readonly LocalEventCheckoutLineItemRecord[] | null | undefined,
    currency: string
  ): LocalEventCheckoutLineItemRecord[] {
    return (items ?? []).map(item => ({
      id: item.id?.trim() ?? '',
      kind: this.normalizeKind(item.kind),
      label: item.label?.trim() ?? '',
      detail: item.detail?.trim() ?? '',
      amount: this.roundMoney(item.amount),
      currency: item.currency?.trim() || currency
    })).filter(item => item.id && item.label);
  }

  private static normalizeKind(value: unknown): 'event' | 'sub_event' | 'resource' {
    return value === 'sub_event' || value === 'resource' ? value : 'event';
  }

  private static normalizeAppliedPromoCodes(value: readonly string[] | null | undefined): string[] {
    return [...new Set((value ?? [])
      .map(code => `${code ?? ''}`.trim().toUpperCase())
      .filter(Boolean))];
  }

  private static roundMoney(value: unknown): number {
    return Math.round((Number(value) || 0) * 100) / 100;
  }
}
