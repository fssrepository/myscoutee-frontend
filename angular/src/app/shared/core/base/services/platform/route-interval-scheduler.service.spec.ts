import { TestBed } from '@angular/core/testing';
import { RouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/route-delay.service';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RouteIntervalSchedulerService } from './route-interval-scheduler.service';

describe('Route interval scheduler', () => {
  afterEach(() => vi.useRealTimers());

  it('uses the route interval and stops the local worker on repeated teardown', () => {
    const resolveIntervalMs = vi.fn().mockReturnValueOnce(20).mockReturnValueOnce(0);
    TestBed.configureTestingModule({ providers: [{ provide: RouteDelayService, useValue: { resolveIntervalMs } }] });
    const scheduler = TestBed.inject(RouteIntervalSchedulerService);
    vi.useFakeTimers();
    const tick = vi.fn();
    const stop = scheduler.startInterval('/admin/notifications', tick, { fallbackIntervalMs: 60000 });
    expect(resolveIntervalMs).toHaveBeenCalledWith('/admin/notifications', 60000);
    vi.advanceTimersByTime(19);
    expect(tick).not.toHaveBeenCalled();
    vi.advanceTimersByTime(21);
    expect(tick).toHaveBeenCalledTimes(2);
    stop();
    stop();
    const disabled = scheduler.startInterval('/admin/content-moderation', tick);
    vi.advanceTimersByTime(60000);
    disabled();
    expect(tick).toHaveBeenCalledTimes(2);
  });
});
