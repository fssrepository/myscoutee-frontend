import { TRANSPORT_ADAPTERS, HTTP_ADAPTER, LOCAL_ADAPTER, type AdapterInstance } from '../../product-adapters';
import { Injectable, inject, signal } from '@angular/core';

import type { ListQuery } from '@fssrepository/myscoutee-components';
import type {
  CashReceiptRequestDto,
  PaymentHistoryPageDto,
  PaymentHistoryMutationDto,
  PaymentMethodRegistrationDto,
  PaymentMethodRegistrationRequestDto,
  SavedPaymentMethodsPageDto
} from '../../../contracts/payments/payment-method.interface';

import { BaseRouteModeService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/base-route-mode.service';

@Injectable({ providedIn: 'root' })
export class PaymentMethodsService extends BaseRouteModeService {
  private readonly transportAdapters = inject(TRANSPORT_ADAPTERS);
  static readonly ROUTE = '/payment-methods';
  static readonly HISTORY_POLL_INTERVAL_MS = 15000;
  private readonly localService = this.transportAdapters.reference(LOCAL_ADAPTER.PAYMENT_METHODS);
  private readonly httpService = this.transportAdapters.reference(HTTP_ADAPTER.PAYMENT_METHODS);

  private readonly displayExchangeRef = signal<{ currency: string; eurRates: Readonly<Record<string, number>> }>(
    { currency: 'EUR', eurRates: { EUR: 1 } },
    { equal: (a, b) => a.currency === b.currency && Object.keys(a.eurRates).length === Object.keys(b.eurRates).length
      && Object.entries(a.eurRates).every(([key, value]) => b.eurRates[key] === value) }
  );
  readonly displayExchange = this.displayExchangeRef.asReadonly();

  applyDisplayExchangeRates(eurRates: Readonly<Record<string, number>> | undefined, currency: string | undefined): void {
    this.displayExchangeRef.set({ currency: currency || 'EUR', eurRates: eurRates ?? { EUR: 1 } });
  }

  /** Informational total only; original quotation amounts and payment accounting remain unchanged. */
  displayTotal(rows: readonly { amount: number; currency: string }[]): { amount: number | null; currency: string; converted: boolean } {
    const { currency, eurRates } = this.displayExchange();
    let amount = 0;
    const converted = rows.some(row => row.currency !== currency);
    for (const row of rows) {
      if (row.currency === currency) { amount += row.amount; continue; }
      const source = eurRates[row.currency], target = eurRates[currency];
      if (!(source > 0 && target > 0 && Number.isFinite(source) && Number.isFinite(target))) {
        return { amount: null, currency, converted };
      }
      amount += row.amount * source / target;
    }
    return { amount, currency, converted };
  }

  readonly summaryCurrencyRevision = signal(0);
  async selectSummaryCurrency(userId: string, currency: string): Promise<void> {
    await this.service.selectSummaryCurrency(userId, currency);
    this.displayExchangeRef.update(value => ({ ...value, currency }));
    this.summaryCurrencyRevision.update(value => value + 1);
  }

  get localModeEnabled(): boolean {
    return this.isLocalRouteEnabled(PaymentMethodsService.ROUTE);
  }

  deleteCashReceipt(userId: string, paymentId: string): Promise<PaymentHistoryMutationDto> {
    return this.service.deleteCashReceipt(userId, paymentId);
  }

  recordCashReceipt(userId: string, request: CashReceiptRequestDto): Promise<PaymentHistoryMutationDto> {
    return this.service.recordCashReceipt(userId, request);
  }

  queryPage(userId: string, query: ListQuery, signal?: AbortSignal): Promise<SavedPaymentMethodsPageDto> {
    return this.service.queryPage(userId, query, signal);
  }

  beginRegistration(
    userId: string,
    request: PaymentMethodRegistrationRequestDto,
    signal?: AbortSignal
  ): Promise<PaymentMethodRegistrationDto> {
    return this.service.beginRegistration(userId, request, signal);
  }

  refreshRegistration(userId: string, registrationId: string, signal?: AbortSignal): Promise<PaymentMethodRegistrationDto> {
    return this.service.refreshRegistration(userId, registrationId, signal);
  }

  deletePaymentMethod(userId: string, paymentMethodId: string, signal?: AbortSignal): Promise<void> {
    return this.service.deletePaymentMethod(userId, paymentMethodId, signal);
  }

  queryHistory(
    userId: string,
    paymentMethodId: string,
    query: ListQuery,
    signal?: AbortSignal
  ): Promise<PaymentHistoryPageDto> {
    return this.service.queryHistory(userId, paymentMethodId, query, signal);
  }

  async queryAllHistory(userId: string, query: ListQuery, signal?: AbortSignal): Promise<PaymentHistoryPageDto> {
    const service = this.service;
    const size = Math.max(20, Math.trunc(query.pageSize || 20));
    const cursorOffset = /^history:(\d+)$/.exec(query.cursor ?? '');
    const offset = cursorOffset ? Number(cursorOffset[1]) : Math.max(0, query.page) * size;
    const firstPage = Math.floor(offset / 20);
    // SmartList polls its entire loaded window. Read bounded adapter pages
    // and retain an item offset, since a mutation can change that window by
    // one row without advancing by a whole page.
    const first = await service.queryAllHistory(userId, {
      ...query, page: firstPage, pageSize: 20, cursor: undefined
    }, signal);
    const items = [...first.items];
    const skip = offset % 20;
    for (let page = firstPage + 1; items.length < Math.min(skip + size, first.total - firstPage * 20); page++) {
      signal?.throwIfAborted();
      const next = await service.queryAllHistory(userId, { ...query, page, pageSize: 20, cursor: undefined }, signal);
      if (!next.items.length) break;
      items.push(...next.items);
    }
    const window = items.slice(skip, skip + size);
    return {
      ...first, items: window,
      nextCursor: offset + window.length < first.total ? `history:${offset + window.length}` : null
    };
  }

  requestRefund(userId: string, paymentId: string, signal?: AbortSignal): Promise<PaymentHistoryMutationDto> {
    return this.service.requestRefund(userId, paymentId, signal);
  }

  approveRefund(userId: string, paymentId: string, signal?: AbortSignal): Promise<PaymentHistoryMutationDto> {
    return this.service.approveRefund(userId, paymentId, signal);
  }

  private get service(): AdapterInstance<typeof LOCAL_ADAPTER.PAYMENT_METHODS> | AdapterInstance<typeof HTTP_ADAPTER.PAYMENT_METHODS> {
    return this.resolveRouteService(PaymentMethodsService.ROUTE, this.localService, this.httpService);
  }
}
