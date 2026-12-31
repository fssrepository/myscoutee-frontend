import { TestBed } from '@angular/core/testing';
import { PaymentMethodsService } from './payment-methods.service';
import { SessionService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/session.service';
import { HttpPaymentMethodsService } from '../../../http/services/payments/payment-methods.service';
import { LocalPaymentMethodsService } from '../../../local/source/services/payments/payment-methods.service';
import type { ListQuery } from '@fssrepository/myscoutee-components';

// Both adapters have bounded pages; the visible SmartList window can span them.
describe('payment history visible window', () => {
  let rows: { id: string }[];
  const queryAllHistory = vi.fn(async (_userId: string, query: ListQuery) => {
    const size = Math.min(20, query.pageSize);
    const start = query.page * size;
    return { items: rows.slice(start, start + size), total: rows.length,
      nextCursor: start + size < rows.length ? `${query.page + 1}` : null,
      spendingTotals: {}, incomeTotals: {}, pendingRefundCount: 0 };
  });
  beforeEach(() => {
    rows = Array.from({ length: 73 }, (_, index) => ({ id: `receipt-${index}` }));
    queryAllHistory.mockClear();
    TestBed.configureTestingModule({ providers: [PaymentMethodsService,
      { provide: SessionService, useValue: {} },
      { provide: HttpPaymentMethodsService, useValue: { queryAllHistory } },
      { provide: LocalPaymentMethodsService, useValue: { queryAllHistory } }
    ] });
  });
  afterEach(() => TestBed.resetTestingModule());

  it('converts informational totals from the profile snapshot without requesting payment data', () => {
    const service = TestBed.inject(PaymentMethodsService);
    service.applyDisplayExchangeRates({ EUR: 1, HUF: 0.0025 }, 'EUR');
    const quotes = [{ amount: 360, currency: 'EUR' }, { amount: 7500, currency: 'HUF' }];
    expect(service.displayTotal(quotes)).toEqual({ amount: 378.75, currency: 'EUR', converted: true });
    const cached = service.displayExchange();
    service.applyDisplayExchangeRates({ HUF: 0.0025, EUR: 1 }, 'EUR');
    expect(service.displayExchange()).toBe(cached);
    service.applyDisplayExchangeRates({ EUR: 1, HUF: 0.002 }, 'EUR');
    expect(service.displayTotal(quotes).amount).toBe(375);
    service.applyDisplayExchangeRates({ EUR: 1, HUF: 0.0025 }, 'HUF');
    expect(service.displayTotal(quotes).amount).toBe(151500);
    expect(quotes[1]).toEqual({ amount: 7500, currency: 'HUF' });
    expect(queryAllHistory).not.toHaveBeenCalled();
  });

  it('does not present a partial total when a conversion rate is missing', () => {
    const service = TestBed.inject(PaymentMethodsService);
    service.applyDisplayExchangeRates({ EUR: 1 }, 'EUR');
    expect(service.displayTotal([{ amount: 12, currency: 'EUR' }])).toEqual({ amount: 12, currency: 'EUR', converted: false });
    expect(service.displayTotal([{ amount: 12, currency: 'EUR' }, { amount: 10, currency: 'USD' }]).amount).toBeNull();
  });

  it('keeps all loaded rows when polling beyond a single adapter page', async () => {
    const result = await TestBed.inject(PaymentMethodsService).queryAllHistory('payer', { page: 0, pageSize: 60 });
    expect(result.items.map(row => row.id)).toEqual(rows.slice(0, 60).map(row => row.id));
    expect(result.nextCursor).toBe('history:60');
    expect(queryAllHistory).toHaveBeenCalledTimes(3);
  });

  it('discovers a new receipt after an initially short history without dropping its tail', async () => {
    rows = rows.slice(0, 4);
    const result = await TestBed.inject(PaymentMethodsService).queryAllHistory('payer', { page: 0, pageSize: 3 });
    expect(result.items.map(row => row.id)).toEqual(rows.map(row => row.id));
    expect(result.nextCursor).toBeNull();
  });

  it('continues at the exact item offset after a one-row mutation', async () => {
    const service = TestBed.inject(PaymentMethodsService);
    const window = await service.queryAllHistory('payer', { page: 0, pageSize: 21 });
    const next = await service.queryAllHistory('payer', { page: 1, pageSize: 20, cursor: window.nextCursor });
    expect(next.items.map(row => row.id)).toEqual(rows.slice(21, 41).map(row => row.id));
    expect(new Set([...window.items, ...next.items].map(row => row.id)).size).toBe(41);
    expect(next.nextCursor).toBe('history:41');
  });

  it('propagates cancellation instead of applying a partial window', async () => {
    const controller = new AbortController();
    queryAllHistory.mockImplementationOnce(async () => {
      controller.abort();
      return { items: rows.slice(0, 20), total: rows.length, nextCursor: '1', spendingTotals: {}, incomeTotals: {}, pendingRefundCount: 0 };
    });
    await expect(TestBed.inject(PaymentMethodsService).queryAllHistory('payer', { page: 0, pageSize: 60 }, controller.signal)).rejects.toThrow();
    expect(queryAllHistory).toHaveBeenCalledTimes(1);
  });

  it('uses the latest counts when the remaining page disappears during a poll', async () => {
    const service = TestBed.inject(PaymentMethodsService);
    queryAllHistory.mockImplementationOnce(async () => {
      const first = rows.slice(0, 20);
      rows = first;
      return { items: first, total: 60, nextCursor: '1', spendingTotals: {}, incomeTotals: {}, pendingRefundCount: 2 };
    });
    const page = await service.queryAllHistory('payer', { page: 0, pageSize: 60 });
    expect(page.items).toHaveLength(20);
    expect(page).toMatchObject({ total: 20, nextCursor: null, pendingRefundCount: 0 });
    expect(queryAllHistory).toHaveBeenCalledTimes(2);
  });

  it('falls back to the default window and exchange rates', async () => {
    const service = TestBed.inject(PaymentMethodsService);
    service.applyDisplayExchangeRates({ EUR: 1, USD: 1.1 }, 'USD');
    service.applyDisplayExchangeRates(undefined, undefined);
    expect(service.displayExchange()).toEqual({ currency: 'EUR', eurRates: { EUR: 1 } });
    expect((await service.queryAllHistory('payer', { page: 0, pageSize: 0 })).items).toHaveLength(20);
  });

  it('passes payment, registration and refund arguments to the selected adapter', async () => {
    const service = TestBed.inject(PaymentMethodsService);
    const adapter = service.localModeEnabled ? TestBed.inject(LocalPaymentMethodsService) : TestBed.inject(HttpPaymentMethodsService);
    const { signal } = new AbortController();
    const page = { page: 1, pageSize: 6 };
    const register = { replacesPaymentMethodId: 'old' };
    const receipt = { requestId: 'receipt', payerUserId: 'other', currency: 'EUR', amount: 12, note: 'cash' };
    const methods = {
      queryPage: vi.fn(), queryHistory: vi.fn(), beginRegistration: vi.fn(), refreshRegistration: vi.fn(),
      deletePaymentMethod: vi.fn(), recordCashReceipt: vi.fn(), deleteCashReceipt: vi.fn(),
      requestRefund: vi.fn(), approveRefund: vi.fn()
    };
    Object.assign(adapter, methods);
    await service.queryPage('payer', page, signal);
    await service.queryHistory('payer', 'card', page, signal);
    await service.beginRegistration('payer', register, signal);
    await service.refreshRegistration('payer', 'registration', signal);
    await service.deletePaymentMethod('payer', 'old', signal);
    await service.recordCashReceipt('recipient', receipt);
    await service.deleteCashReceipt('recipient', 'receipt');
    await service.requestRefund('payer', 'payment', signal);
    await service.approveRefund('recipient', 'payment', signal);
    expect(methods.queryPage).toHaveBeenCalledExactlyOnceWith('payer', page, signal);
    expect(methods.queryHistory).toHaveBeenCalledExactlyOnceWith('payer', 'card', page, signal);
    expect(methods.beginRegistration).toHaveBeenCalledExactlyOnceWith('payer', register, signal);
    expect(methods.refreshRegistration).toHaveBeenCalledExactlyOnceWith('payer', 'registration', signal);
    expect(methods.deletePaymentMethod).toHaveBeenCalledExactlyOnceWith('payer', 'old', signal);
    expect(methods.recordCashReceipt).toHaveBeenCalledExactlyOnceWith('recipient', receipt);
    expect(methods.deleteCashReceipt).toHaveBeenCalledExactlyOnceWith('recipient', 'receipt');
    expect(methods.requestRefund).toHaveBeenCalledExactlyOnceWith('payer', 'payment', signal);
    expect(methods.approveRefund).toHaveBeenCalledExactlyOnceWith('recipient', 'payment', signal);
  });

  it('stops at an empty adapter page and trims the old tail after deletions', async () => {
    const service = TestBed.inject(PaymentMethodsService);
    queryAllHistory.mockImplementationOnce(async () => {
      const first = rows.slice(0, 20);
      rows = first.slice(0, 12);
      return { items: first, total: 60, nextCursor: '1', spendingTotals: {}, incomeTotals: {}, pendingRefundCount: 2 };
    });
    const page = await service.queryAllHistory('payer', { page: 0, pageSize: 60 });
    expect(page.items).toEqual(rows);
    expect(page.total).toBe(12);
    expect(page.nextCursor).toBeNull();
    expect(queryAllHistory).toHaveBeenCalledTimes(2);
  });
});
