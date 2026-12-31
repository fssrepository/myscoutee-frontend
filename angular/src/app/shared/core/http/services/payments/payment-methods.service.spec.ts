import { environment } from '../../../../../../environments/environment';
import { HttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import type { ListQuery } from '@fssrepository/myscoutee-components';
import { RouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/route-delay.service';
import { Observable, of, throwError } from 'rxjs';
import { HttpPaymentMethodsService } from './payment-methods.service';

describe('HttpPaymentMethodsService', () => {
  const post = vi.fn();
  const get = vi.fn();
  const remove = vi.fn();
  const page = { page: 0, pageSize: 6 } as ListQuery;
  const registration = {
    id: 'attempt', provider: 'example', status: 'pending', paymentUrl: 'https://payments.example/register',
    verificationHold: { amount: 125, currency: 'HUF' }, expiresAtIso: '2026-12-26T14:00:00Z',
    replacesPaymentMethodId: null, paymentMethod: null
  };
  let service: HttpPaymentMethodsService;

  beforeEach(() => {
    get.mockReset();
    remove.mockReset();
    post.mockReset();
    TestBed.configureTestingModule({ providers: [
      HttpPaymentMethodsService,
      { provide: HttpClient, useValue: { post, get, delete: remove } },
      { provide: RouteDelayService, useValue: { waitForRouteDelay: vi.fn(), withRequestTimeout: (_: string, task: Promise<unknown>) => task } }
    ] });
    service = TestBed.inject(HttpPaymentMethodsService);
  });
  afterEach(() => TestBed.resetTestingModule());

  it('passes through the same URL and verification terms on creation and reopening', async () => {
    post.mockReturnValue(of(registration));
    const request = { provider: 'example' };
    expect(await service.beginRegistration('member', request)).toEqual(registration);
    expect(post).toHaveBeenCalledWith(expect.stringMatching(/\/payment-methods\/registrations$/), request, expect.anything());
    get.mockReturnValue(of({ currentProvider: ' Example ', pendingRegistration: registration, canAdd: false }));
    const result = await service.queryPage('member', page);
    expect(result.currentProvider).toBe('example');
    expect(result.pendingRegistration).toEqual(registration);
    expect(result.canAdd).toBe(false);
  });

  it.each([['none', 'none'], [' ', null], [null, null], [42, null]])('handles current provider %s', async (value, expected) => {
    get.mockReturnValue(of({ currentProvider: value }));
    expect((await service.queryPage('member', page)).currentProvider).toBe(expected);
  });

  it('retains the original registration without adding a hold or changing the payment URL', async () => {
    const noHold = { ...registration, verificationHold: undefined };
    get.mockReturnValue(of(noHold));
    expect(await service.refreshRegistration('member', 'a/b')).toEqual(noHold);
    expect(get.mock.calls[0][0]).toMatch(/registrations\/a%2Fb$/);
  });

  it('rejects missing registration identities and preserves operator change responses', async () => {
    post.mockReturnValue(of({ id: '  ' }));
    await expect(service.beginRegistration('member', {})).rejects.toThrow('invalid registration');
    const changed = { status: 409, error: { code: 'PAYMENT_PROVIDER_CHANGED', currentProvider: 'example' } };
    post.mockReturnValue(throwError(() => changed));
    await expect(service.beginRegistration('member', {})).rejects.toBe(changed);
  });

  it('never sends an already cancelled registration and unsubscribes during polling', async () => {
    const subscribe = vi.fn();
    const teardown = vi.fn();
    const stream = new Observable(() => { subscribe(); return teardown; });
    post.mockReturnValue(stream);
    await expect(service.beginRegistration('member', {}, AbortSignal.abort())).rejects.toMatchObject({ name: 'AbortError' });
    expect(subscribe).not.toHaveBeenCalled();
    const controller = new AbortController();
    get.mockReturnValue(stream);
    const pending = service.refreshRegistration('member', 'attempt', controller.signal);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(teardown).toHaveBeenCalledOnce();
  });

  it('keeps the active user and replacement ID separate from provider credentials', async () => {
    const input = { replacesPaymentMethodId: 'old/id' };
    post.mockReturnValue(of(registration));
    await service.beginRegistration('  member  ', input);
    expect(post.mock.calls[0][1]).toEqual(input);
    expect(post.mock.calls[0][2].params.toString()).toBe('userId=member');
    remove.mockReturnValue(of(undefined));
    await service.deletePaymentMethod('member', ' old/id ');
    expect(remove.mock.calls[0][0]).toMatch(/payment-methods\/old%2Fid$/);
    expect(remove.mock.calls[0][1].params.get('userId')).toBe('member');
  });

  it('does not resume registrations without an ID or infer a provider from a saved card', async () => {
    get.mockReturnValueOnce(of(null)).mockReturnValueOnce(of({
      items: [{ id: 'card', provider: 'example' }], pendingRegistration: { id: '  ' }, nextCursor: ' next '
    }));
    expect(await service.queryPage('', page)).toMatchObject({ canAdd: false, items: [], total: 0, pendingRegistration: null });
    expect(get.mock.calls[0][1].params.has('userId')).toBe(false);
    expect(await service.queryPage('member', page)).toMatchObject({
      total: 1, nextCursor: 'next', pendingRegistration: null, currentProvider: null
    });
  });

  it('keeps card, member and direction filters in the history request and discards invalid totals', async () => {
    const item = { id: 'receipt' };
    const euroSummary = { currency: 'EUR', incoming: 8, outgoing: 2 };
    get.mockReturnValueOnce(of({
      items: [item], total: 4.9, nextCursor: ' next ', pendingRefundCount: 2.8, euroSummary,
      incomeTotals: { ' eur ': 8, HUF: -1, USD: 'invalid', ' ': 3 }, spendingTotals: { HUF: 0, eur: 2 }
    })).mockReturnValueOnce(of(null));
    const query = { ...page, page: -1, pageSize: 100, filters: { direction: ' income ', counterpartyUserId: ' other ' } };
    expect(await service.queryHistory('member', ' saved/id ', query)).toEqual({
      items: [item], total: 4, nextCursor: 'next', pendingRefundCount: 2, euroSummary,
      incomeTotals: { EUR: 8 }, spendingTotals: { HUF: 0, EUR: 2 }
    });
    const [url, options] = get.mock.calls[0];
    expect(url).toMatch(/payment-methods\/saved%2Fid\/history$/);
    expect(Object.fromEntries(new URLSearchParams(options.params.toString()))).toEqual({
      userId: 'member', page: '0', size: '50', direction: 'income', counterpartyUserId: 'other'
    });
    expect(await service.queryAllHistory('member', { ...page, pageSize: 0 })).toEqual({
      items: [], total: 0, nextCursor: null, pendingRefundCount: 0, euroSummary: null, incomeTotals: {}, spendingTotals: {}
    });
    expect(get.mock.calls[1][0]).toMatch(/payment-methods\/history$/);
    expect(get.mock.calls[1][1].params.get('size')).toBe('6');
  });

  it.each([
    ['requestRefund', 'refund-request'], ['approveRefund', 'refund-approve']
  ] as const)('uses the server rows and summary returned by %s', async (method, path) => {
    const item = { id: 'refund' };
    const items = [{ id: 'original' }, item];
    const euroSummary = { currency: 'EUR' };
    post.mockReturnValueOnce(of({ item, items, euroSummary, pendingRefundCount: 1, incomeTotals: { eur: 5 } }))
      .mockReturnValueOnce(of({ item: { id: ' ' } }));
    const response = await service[method]('member', ' original/id ');
    expect(post.mock.calls[0][0]).toMatch(new RegExp('/history/original%2Fid/' + path + '$'));
    expect(post.mock.calls[0][2].params.get('userId')).toBe('member');
    expect(response).toEqual({ item, items, euroSummary, pendingRefundCount: 1, incomeTotals: { EUR: 5 }, spendingTotals: {} });
    expect(response.items?.[0]).not.toBe(items[0]);
    await expect(service[method]('member', 'original')).rejects.toThrow('invalid refund response');
  });

  it('saves the summary currency independently of a manual payment and its deletion', async () => {
    const input = { payerUserId: 'payer', requestId: 'id', amount: 10, currency: 'HUF', note: 'ticket' };
    const item = { id: 'cash/id' };
    post.mockReturnValueOnce(of(undefined)).mockReturnValueOnce(of({ item }));
    await service.selectSummaryCurrency('member', 'EUR');
    expect(post).toHaveBeenCalledWith(expect.stringMatching(/\/summary-currency$/), { currency: 'EUR' });
    expect(await service.recordCashReceipt('member', input)).toEqual({ item });
    expect(post).toHaveBeenCalledWith(expect.stringMatching(/\/history\/cash$/), input, expect.anything());
    remove.mockReturnValue(of({ item }));
    expect(await service.deleteCashReceipt('member', item.id)).toMatchObject({ items: [item], pendingRefundCount: 0 });
    expect(remove.mock.calls[0][0]).toMatch(/\/history\/cash\/cash%2Fid$/);
  });

  it('rejects a registration that completes without a response and releases the first response immediately', async () => {
    post.mockReturnValueOnce(new Observable(subscriber => subscriber.complete()));
    await expect(service.beginRegistration('member', {})).rejects.toMatchObject({ name: 'EmptyError' });
    const teardown = vi.fn();
    post.mockReturnValueOnce(new Observable(subscriber => {
      subscriber.next({ id: 'first' });
      return teardown;
    }));
    expect(await service.beginRegistration('member', {})).toMatchObject({ id: 'first' });
    expect(teardown).toHaveBeenCalledOnce();
  });

  it('uses the relative API when the deployment omits the endpoint', async () => {
    const original = environment.apiBaseUrl;
    try {
      Reflect.deleteProperty(environment, 'apiBaseUrl');
      const relative = TestBed.runInInjectionContext(() => new HttpPaymentMethodsService());
      get.mockReturnValue(of(null));
      await relative.queryPage('member', page);
      expect(get).toHaveBeenCalledWith('/api/payment-methods', expect.anything());
    } finally {
      environment.apiBaseUrl = original;
    }
  });
});
