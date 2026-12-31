import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { PartnerInviteService } from '../../../core/base/services/integrations/partner-invite.service';
import { ActivityInvitePopupStore } from '../../context/stores/activity/activity-invite-popup.store';
import { ExternalInvitePopupComponent } from './external-invite-popup.component';

describe('External invitation link', () => {
  const target = { ownerType: 'event' as const, entityId: 'match', title: 'Match', userId: 'owner' };
  function setup() {
    const externalInvite = signal<typeof target | null>(null);
    const externalInviteLink = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        { provide: ActivityInvitePopupStore, useValue: { externalInvite } },
        { provide: PartnerInviteService, useValue: { externalInviteLink } }
      ]
    });
    const fixture = TestBed.createComponent(ExternalInvitePopupComponent);
    fixture.detectChanges();
    const view = fixture.componentInstance;
    const show = (value: typeof target | null) => {
      externalInvite.set(value);
      fixture.detectChanges();
    };
    return { view, show, externalInviteLink, externalInvite };
  }

  it('displays the current URL and ignores a replaced link and a failure after closing', async () => {
    const { view, show, externalInviteLink, externalInvite } = setup();
    let finish!: (value: { url: string }) => void;
    let fail!: () => void;
    externalInviteLink
      .mockReturnValueOnce(new Promise(resolve => (finish = resolve)))
      .mockResolvedValueOnce({ url: 'second' })
      .mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
    show(target);
    expect(view['loading']()).toBe(true);
    show({ ...target, entityId: 'second' });
    await Promise.resolve();
    finish({ url: 'old' });
    await Promise.resolve();
    show(externalInvite());
    expect(view['url']()).toBe('second');
    expect(view['loading']()).toBe(false);
    show(target);
    expect(view['url']()).toBe('');
    view['model']().onClose?.(new Event('click'));
    expect(externalInvite()).toBeNull();
    fail();
    await Promise.resolve();
    expect(view['model']().errorMessage).toBeNull();
  });

  it('only retries a failed request once, even when the previous action fires twice', async () => {
    const { view, show, externalInviteLink } = setup();
    externalInviteLink.mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ url: 'ok' });
    show(target);
    await Promise.resolve();
    const model = view['model']();
    expect(model.errorMessage).toBe('invite.external.failed');
    const retry = () =>
      model.onAction?.({ action: model.headerActions![0], sourceEvent: new Event('click') });
    retry();
    retry();
    await Promise.resolve();
    expect(externalInviteLink).toHaveBeenCalledTimes(2);
    expect(view['url']()).toBe('ok');
    expect(view['model']().headerActions).toEqual([]);
    show(null);
    retry();
    expect(externalInviteLink).toHaveBeenCalledTimes(2);
  });

  it('ignores a retry dispatched just after closing a failed invitation', async () => {
    const { view, show, externalInviteLink } = setup();
    externalInviteLink.mockRejectedValueOnce(new Error('offline'));
    show(target);
    await Promise.resolve();
    const model = view['model']();
    model.onClose?.(new Event('click'));
    model.onAction?.({ action: model.headerActions![0], sourceEvent: new Event('click') });
    expect(externalInviteLink).toHaveBeenCalledOnce();
  });
});
