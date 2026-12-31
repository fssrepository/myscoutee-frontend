import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { UI_TRANSLATIONS } from '@fssrepository/myscoutee-components';
import { GroupWorkspaceContextService } from '../../../shared/core/base/services/groups/group-workspace-context.service';
import { WorkspaceDeploymentConfigurationService } from '../../../shared/core/base/services/platform/workspace-deployment-configuration.service';
import { HttpPaymentSimulatorAdminService } from '../../../shared/core/http/services/payments/payment-simulator-admin.service';
import { AdminMenuStore } from '../../../shared/ui/context/stores/admin/admin-menu.store';
import { AdminPaymentSimulatorPopupComponent } from './admin-payment-simulator-popup.component';

describe('AdminPaymentSimulatorPopupComponent', () => {
  const origin = 'https://payments.example';
  const configuration = { url: origin + '/config' };
  const authorization = { url: origin + '/approve' };
  const message = { source: 'myscoutee-payment-simulator', type: 'configuration', provider: ' Stripe ' };
  function popup() {
    const activePopup = signal<string | null>(null);
    const closePopup = vi.fn(() => activePopup.set(null));
    const active = signal<{profileId: string} | null>(null);
    const accountUserId = signal('member');
    const applyPaymentProviderId = vi.fn();
    const createConfigurationAccess = vi.fn().mockResolvedValue(configuration);
    const createAuthorizationAccess = vi.fn().mockResolvedValue(authorization);
    TestBed.configureTestingModule({ providers: [
      { provide: AdminMenuStore, useValue: { activePopup, closePopup } },
      { provide: GroupWorkspaceContextService, useValue: { active, accountUserId, groupType: signal('community') } },
      { provide: WorkspaceDeploymentConfigurationService, useValue: { applyPaymentProviderId } },
      { provide: HttpPaymentSimulatorAdminService, useValue: { createAuthorizationAccess, createConfigurationAccess } },
      { provide: UI_TRANSLATIONS, useValue: { revision: signal(0), translate: (key: string) => key } }
    ] });
    const fixture = TestBed.createComponent(AdminPaymentSimulatorPopupComponent);
    const view = fixture.componentInstance;
    const frame = (): HTMLIFrameElement | null => fixture.nativeElement.querySelector('iframe');
    const tick = async () => {
      fixture.detectChanges();
      await Promise.resolve();
      await Promise.resolve();
      fixture.detectChanges();
    };
    fixture.detectChanges();
    return { fixture, view, activePopup, closePopup, active, applyPaymentProviderId, createConfigurationAccess,
      createAuthorizationAccess, frame, tick };
  }

  afterEach(() => TestBed.resetTestingModule());

  it('switches the frame, title and loading text and closes the active surface', async () => {
    const { view, active, activePopup, createConfigurationAccess, createAuthorizationAccess, closePopup, frame, tick } = popup();
    expect(frame()).toBeNull();
    activePopup.set('reports');
    await tick();
    expect(createConfigurationAccess).not.toHaveBeenCalled();
    activePopup.set('payment-simulator');
    await tick();
    expect(frame()?.src).toBe(configuration.url);
    expect(view['popupModel']().title).toBe('admin.payment.simulator');
    expect(view['loadingKey']()).toBe('admin.payment.simulator.loading');
    frame()!.dispatchEvent(new Event('load'));
    expect(view['loading']()).toBe(false);
    activePopup.set('payment-authorizations');
    active.set({ profileId: 'company' });
    await tick();
    expect(view['popupModel']().title).toBe('admin.payment.simulator.authorization');
    expect(view['loadingKey']()).toBe('admin.payment.simulator.authorization.loading');
    expect(frame()?.src).toBe(authorization.url);
    active.set({ profileId: 'company' });
    await tick();
    expect(createConfigurationAccess).toHaveBeenCalledOnce();
    expect(createAuthorizationAccess).toHaveBeenCalledOnce();
    view['popupModel']().onClose!(new Event('click'));
    await tick();
    expect(closePopup).toHaveBeenCalledOnce();
    expect(frame()).toBeNull();
  });

  it('accepts provider changes only from the active configuration frame', async () => {
    const { activePopup, applyPaymentProviderId, frame, tick } = popup();
    const send = (data: unknown, source = frame()?.contentWindow, sender = origin) =>
      window.dispatchEvent(new MessageEvent('message', { source, origin: sender, data }));
    send(message);
    activePopup.set('payment-simulator');
    send(message);
    await tick();
    send(null);
    send({ ...message, type: 'payment-authorization' });
    send({ ...message, source: 'other' });
    send({ ...message, provider: 'unknown' });
    send(message, frame()!.contentWindow, 'https://other.example');
    send(message, window);
    expect(applyPaymentProviderId).not.toHaveBeenCalled();
    send(message);
    send({ ...message, provider: 'barion' });
    send({ ...message, provider: 'none' });
    activePopup.set('payment-authorizations');
    await tick();
    send(message);
    expect(applyPaymentProviderId.mock.calls).toEqual([['stripe'], ['barion'], [null]]);
  });

  it('does not request new access when closed before the queued load', async () => {
    const { activePopup, fixture, tick, createConfigurationAccess } = popup();
    activePopup.set('payment-simulator');
    fixture.detectChanges();
    activePopup.set(null);
    await tick();
    expect(createConfigurationAccess).not.toHaveBeenCalled();
  });

  it('discards queued work after destruction', async () => {
    const { activePopup, fixture, createAuthorizationAccess } = popup();
    activePopup.set('payment-authorizations');
    fixture.detectChanges();
    fixture.destroy();
    await Promise.resolve();
    expect(createAuthorizationAccess).not.toHaveBeenCalled();
  });

  it('ignores a retry after the admin surface has closed', async () => {
    const { view, createConfigurationAccess } = popup();
    view['retry']();
    await Promise.resolve();
    expect(createConfigurationAccess).not.toHaveBeenCalled();
  });

  it.each(['resolve', 'reject'])('ignores a late %s after changing profile', async outcome => {
    const { activePopup, view, active, tick, createConfigurationAccess, frame } = popup();
    let finish!: () => void;
    createConfigurationAccess.mockReturnValueOnce(new Promise((resolve, reject) => {
      finish = () => outcome === 'resolve' ? resolve({ url: origin + '/old' }) : reject(new Error('offline'));
    }));
    activePopup.set('payment-simulator');
    await tick();
    active.set({ profileId: 'company' });
    await tick();
    finish();
    await tick();
    expect(view['errorKey']()).toBe('');
    expect(frame()?.src).toBe(configuration.url);
  });

  it.each([
    ['payment-simulator', 'network', 'admin.payment.simulator.unavailable'],
    ['payment-authorizations', new Error('network'), 'admin.payment.simulator.authorization.unavailable'],
    ['payment-simulator', new Error('admin.payment.simulator.timeout'), 'admin.payment.simulator.timeout']
  ] as const)('shows a localized error and retries %s', async (surface, error, expected) => {
    const { activePopup, fixture, createConfigurationAccess, createAuthorizationAccess, tick, view, frame } = popup();
    const load = surface === 'payment-simulator' ? createConfigurationAccess : createAuthorizationAccess;
    load.mockRejectedValueOnce(error);
    activePopup.set(surface);
    await tick();
    expect(view['errorKey']()).toBe(expected);
    expect(frame()).toBeNull();
    fixture.nativeElement.querySelector('[role=alert] button').click();
    await tick();
    expect(frame()).toBeTruthy();
    expect(load).toHaveBeenCalledTimes(2);
  });
});
