import { environment } from '../../../../../../environments/environment';
import { TestBed } from '@angular/core/testing';
import { PaymentAuthorizationService } from './payment-authorization.service';
import { EventsService } from '../events/events.service';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import type { EventCheckoutPaymentAudit } from '../../../contracts/common/activity.interface';

describe('payment adapter startup boundary', () => {
  const initialConfig = {
    paymentIntegrationEnabled: environment.paymentIntegrationEnabled,
    paymentSimulatorConfigUrl: environment.paymentSimulatorConfigUrl
  };
  const action = { id: 'attempt', status: 'requires_action', paymentUrl: 'https://payments.example/confirm' };
  const loadCheckoutPaymentAudit = vi.fn();
  const createEvents = vi.fn();
  beforeEach(() => {
    loadCheckoutPaymentAudit.mockReset();
    createEvents.mockReset().mockReturnValue({ loadCheckoutPaymentAudit });
    TestBed.configureTestingModule({ providers: [PaymentAuthorizationService,
      { provide: EventsService, useFactory: createEvents },
      { provide: I18nService, useValue: { translate: (s: string) => s,
        translateParams: (key: string, params: { status: string }) => key + ' ' + params.status } }
    ] });
  });
  afterEach(() => {
    Object.assign(environment, initialConfig);
    vi.restoreAllMocks();
    vi.useRealTimers();
    TestBed.resetTestingModule();
  });

  it('does not initialize event repositories when the global popup mounts', () => {
    expect(TestBed.inject(PaymentAuthorizationService).waitingSurface()).toBeNull();
    expect(createEvents).not.toHaveBeenCalled();
  });

  it('uses the same audit adapter and arguments when authorization is requested', async () => {
    const service = TestBed.inject(PaymentAuthorizationService) as unknown as {
      waitForAuthorization(user: string, source: string, attempt: { id: string; cancelled: boolean }): Promise<EventCheckoutPaymentAudit>;
    };
    const audit = { status: 'captured' } as EventCheckoutPaymentAudit;
    loadCheckoutPaymentAudit.mockResolvedValue(audit);
    expect(await service.waitForAuthorization('user', 'event', { id: 'payment', cancelled: false })).toBe(audit);
    expect(loadCheckoutPaymentAudit).toHaveBeenCalledWith('user', 'event', 'payment');
  });

  it('does not query an audit after cancellation', async () => {
    const service = TestBed.inject(PaymentAuthorizationService) as unknown as {
      waitForAuthorization(user: string, source: string, attempt: { id: string; cancelled: boolean }): Promise<unknown>;
    };
    await expect(service.waitForAuthorization('user', 'event', { id: 'payment', cancelled: true })).rejects.toThrow('cancelled');
    expect(loadCheckoutPaymentAudit).not.toHaveBeenCalled();
  });

  it.each([null, '', 'http://[', 'javascript:void(0)', 'data:text/html,hello'])('rejects invalid payment links before opening or polling (%s)', async paymentUrl => {
    const service = TestBed.inject(PaymentAuthorizationService);
    const popup = { closed: false, close: vi.fn() };
    await expect(service.completeCustomerAction(
      { id: 'attempt', status: 'requires_action', paymentUrl }, 'member', 'event', popup as unknown as Window
    )).rejects.toThrow('payment.authorization.error.start');
    expect(popup.close).toHaveBeenCalledOnce();
    expect(service.waitingSurface()).toBeNull();
    expect(loadCheckoutPaymentAudit).not.toHaveBeenCalled();
  });

  it.each(['authorized', 'approved', 'captured'])('accepts a verified %s result without another action', async status => {
    const service = TestBed.inject(PaymentAuthorizationService);
    expect(await service.completeCustomerAction({ id: 'attempt', status }, 'member', 'event')).toBeNull();
    expect(loadCheckoutPaymentAudit).not.toHaveBeenCalled();
  });

  it('resolves a relative simulator link outside a browser', async () => {
    const service = TestBed.inject(PaymentAuthorizationService);
    environment.paymentSimulatorConfigUrl = '/simulator';
    loadCheckoutPaymentAudit.mockResolvedValue({ status: 'captured' });
    vi.stubGlobal('window', undefined);
    try {
      const completed = service.completeCustomerAction({ ...action, paymentUrl: '/pay' }, 'user', 'event');
      expect(service.waitingSurface()?.url).toBe('http://localhost/pay');
      service.receiveProviderStatus(action.id, 'captured');
      await completed;
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('keeps the reused provider window open when an older payment finishes late', async () => {
    const service = TestBed.inject(PaymentAuthorizationService);
    environment.paymentSimulatorConfigUrl = null;
    const close = vi.fn();
    const popup = { closed: false, close, focus: vi.fn(), location: { replace: vi.fn() } } as unknown as Window;
    let finishPrevious!: (audit: object) => void;
    let finishCurrent!: (audit: object) => void;
    loadCheckoutPaymentAudit.mockReturnValueOnce(new Promise(resolve => { finishPrevious = resolve; }))
      .mockReturnValueOnce(new Promise(resolve => { finishCurrent = resolve; }));
    const previous = service.completeCustomerAction(action, 'user', 'event', popup)
      .finally(() => service.closeProviderWindow(popup));
    await vi.waitFor(() => expect(loadCheckoutPaymentAudit).toHaveBeenCalledOnce());
    const next = service.completeCustomerAction({ ...action, id: 'next' }, 'user', 'event', popup);
    await vi.waitFor(() => expect(loadCheckoutPaymentAudit).toHaveBeenCalledTimes(2));
    finishPrevious({ status: 'captured' });
    const outcome = await previous;
    const prematurelyClosed = close.mock.calls.length;
    finishCurrent({ status: 'authorized' });
    expect(await next).toMatchObject({ status: 'authorized' });
    expect(prematurelyClosed).toBe(0);
    expect(outcome).toMatchObject({ status: 'captured' });
    expect(close).toHaveBeenCalledOnce();
  });

  it('reserves an isolated window only for hosted payments and navigates to the supplied URL', async () => {
    const service = TestBed.inject(PaymentAuthorizationService);
    const popup = { closed: false, close: vi.fn(), focus: vi.fn(), opener: window, location: { replace: vi.fn() } };
    const open = vi.spyOn(window, 'open').mockReturnValue(popup as unknown as Window);
    environment.paymentIntegrationEnabled = false;
    environment.paymentSimulatorConfigUrl = null;
    expect(service.openProviderWindow()).toBeNull();
    environment.paymentIntegrationEnabled = true;
    environment.paymentSimulatorConfigUrl = '/simulator';
    expect(service.openProviderWindow()).toBeNull();
    expect(open).not.toHaveBeenCalled();
    environment.paymentSimulatorConfigUrl = null;
    const reserved = service.openProviderWindow();
    expect(open).toHaveBeenCalledWith('about:blank', 'myscoutee-payment-provider', expect.stringContaining('popup=yes'));
    expect(popup.opener).toBeNull();
    const audit = { status: ' AUTHORIZED ' };
    loadCheckoutPaymentAudit.mockResolvedValue(audit);
    expect(await service.completeCustomerAction(action, ' user ', ' event ', reserved)).toBe(audit);
    expect(loadCheckoutPaymentAudit).toHaveBeenCalledWith('user', 'event', action.id);
    expect(popup.location.replace).toHaveBeenCalledWith(action.paymentUrl);
    expect(popup.focus).toHaveBeenCalledOnce();
    expect(popup.close).toHaveBeenCalledOnce();
    expect(service.waitingSurface()).toBeNull();
    popup.closed = true;
    service.closeProviderWindow(reserved);
    expect(popup.close).toHaveBeenCalledOnce();
  });

  it('reports blocked and closed windows before querying the server', async () => {
    const service = TestBed.inject(PaymentAuthorizationService);
    environment.paymentIntegrationEnabled = true;
    environment.paymentSimulatorConfigUrl = null;
    vi.spyOn(window, 'open').mockReturnValue(null);
    for (const popup of [service.openProviderWindow(), { closed: true } as Window]) {
      await expect(service.completeCustomerAction(action, 'member', 'event', popup)).rejects.toThrow('payment.authorization.error.popup');
    }
    await expect(service.completeCustomerAction({ ...action, id: ' ' }, 'member', 'event'))
      .rejects.toThrow('payment.authorization.error.start');
    expect(loadCheckoutPaymentAudit).not.toHaveBeenCalled();
  });

  describe('simulator waiting surface', () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
      environment.paymentSimulatorConfigUrl = '/simulator';
    });

    it('dismisses the matching frame while relying on the server for the final outcome', async () => {
      const service = TestBed.inject(PaymentAuthorizationService);
      const audit = { status: 'captured' };
      loadCheckoutPaymentAudit.mockResolvedValueOnce(null).mockResolvedValueOnce({ status: 'pending' }).mockResolvedValue(audit);
      const result = service.completeCustomerAction(action, 'member', 'event');
      await vi.advanceTimersByTimeAsync(0);
      service.receiveProviderStatus('other', 'captured');
      service.receiveProviderStatus(action.id, 'pending');
      expect(service.waitingSurface()).toEqual({ id: action.id, url: action.paymentUrl });
      service.receiveProviderStatus(' attempt ', ' DECLINED ');
      expect(service.waitingSurface()).toBeNull();
      await vi.advanceTimersByTimeAsync(3000);
      expect(await result).toBe(audit);
      expect(loadCheckoutPaymentAudit).toHaveBeenCalledTimes(3);
      service.receiveProviderStatus(action.id, 'captured');
      service.closeWaitingSurface();
      expect(service.waitingSurface()).toBeNull();
    });

    it.each(['declined', 'released', 'failed', 'expired', 'cancelled'])('reports %s after the result animation', async status => {
      const service = TestBed.inject(PaymentAuthorizationService);
      loadCheckoutPaymentAudit.mockResolvedValue({ status });
      const result = expect(service.completeCustomerAction(action, 'member', 'event'))
        .rejects.toThrow('payment.authorization.error.failed ' + status);
      await vi.advanceTimersByTimeAsync(50);
      expect(service.waitingSurface()?.id).toBe(action.id);
      if (status !== 'expired') service.receiveProviderStatus(action.id, 'approved');
      await vi.advanceTimersByTimeAsync(3000);
      await result;
      expect(service.waitingSurface()).toBeNull();
    });

    it('does not let an older cancelled attempt close a new one', async () => {
      const service = TestBed.inject(PaymentAuthorizationService);
      loadCheckoutPaymentAudit.mockResolvedValue({ status: 'pending' });
      const first = expect(service.completeCustomerAction(action, 'member', 'event')).rejects.toThrow('cancelled');
      await vi.advanceTimersByTimeAsync(0);
      const second = expect(service.completeCustomerAction({ ...action, id: 'next' }, 'member', 'event')).rejects.toThrow('cancelled');
      await vi.advanceTimersByTimeAsync(1500);
      await first;
      expect(service.waitingSurface()?.id).toBe('next');
      service.closeWaitingSurface();
      await vi.advanceTimersByTimeAsync(1500);
      await second;
      expect(service.waitingSurface()).toBeNull();
    });

    it('keeps the retry alive when the same checkout reopens during a result animation', async () => {
      const service = TestBed.inject(PaymentAuthorizationService);
      const audit = { status: 'captured' };
      loadCheckoutPaymentAudit.mockResolvedValue(audit);
      const first = expect(service.completeCustomerAction(action, 'member', 'event')).rejects.toThrow('cancelled');
      await vi.advanceTimersByTimeAsync(50);
      const retry = service.completeCustomerAction(action, 'member', 'event');
      await vi.advanceTimersByTimeAsync(50);
      await first;
      expect(service.waitingSurface()?.id).toBe(action.id);
      service.receiveProviderStatus(action.id, audit.status);
      await vi.advanceTimersByTimeAsync(50);
      expect(await retry).toBe(audit);
      expect(service.waitingSurface()).toBeNull();
      expect(vi.getTimerCount()).toBe(0);
    });

    it('expires the safety poll when the provider never sends a final state', async () => {
      const service = TestBed.inject(PaymentAuthorizationService);
      loadCheckoutPaymentAudit.mockResolvedValue({ status: 'pending' });
      const result = expect(service.completeCustomerAction(action, 'member', 'event')).rejects.toThrow('payment.authorization.error.timeout');
      await vi.advanceTimersByTimeAsync(187000);
      await result;
      expect(service.waitingSurface()).toBeNull();
      expect(vi.getTimerCount()).toBe(0);
    });
  });
});
