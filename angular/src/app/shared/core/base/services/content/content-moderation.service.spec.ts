import { HttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { SessionService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/session.service';
import { LocalAdminNotificationsService } from '../../../local/source/services/administration/admin-notifications.service';
import { RouteIntervalSchedulerService } from '../platform/route-interval-scheduler.service';
import { ContentModerationService } from './content-moderation.service';

describe('ContentModerationService', () => {
  function setup() {
    const get = vi.fn().mockReturnValue(of({})), post = vi.fn().mockReturnValue(of({}));
    const stop = vi.fn();
    const startInterval = vi.fn().mockReturnValue(stop);
    const runContentApprovalTick = vi.fn().mockResolvedValue(0);
    TestBed.configureTestingModule({ providers: [
      { provide: SessionService, useValue: {} },
      { provide: HttpClient, useValue: { get, post } },
      { provide: RouteIntervalSchedulerService, useValue: { startInterval } },
      { provide: LocalAdminNotificationsService, useValue: { runContentApprovalTick } }
    ] });
    const service = TestBed.inject(ContentModerationService);
    const mode = vi.fn().mockReturnValue('http');
    service['resolveRouteMode'] = mode;
    return { service, get, post, mode, startInterval, stop, runContentApprovalTick };
  }

  it('uses the selected route and carries encoded IDs, cursor, revision and command to HTTP', async () => {
    const { service, get, post, mode } = setup();
    const root = '/api/groups/a%2Fb/content-moderation';
    const query = { page: 0, pageSize: 20 };
    await service.snapshot('admin');
    await service.page('admin', 'all', 'under-review', query);
    await service.page('admin', 'feed', 'accepted', { ...query, cursor: 'next' }, 'a/b');
    await service.detail('admin', 'event:x/y', 'a/b');
    const settings = { enabled: true, autoApprove: false, delayMinutes: 0, categories: [] };
    const command = { commandId: 'cmd', adminUserId: 'admin', status: 'accepted' as const, expectedVersion: 2, message: '' };
    await service.settings('admin', 3, settings, 'a/b');
    await service.decide('event:x/y', command, undefined, 'a/b');
    expect(mode.mock.calls.map(args => args[0])).toEqual(['/admin/content-moderation', '/admin/content-moderation', '/groups', '/groups', '/groups', '/groups']);
    expect(get.mock.calls).toEqual([
      ['/api/admin/content-moderation/state', { params: { adminUserId: 'admin' } }],
      ['/api/admin/content-moderation', { params: { adminUserId: 'admin', category: 'all', status: 'under-review', pageSize: 20 } }],
      [root, { params: { adminUserId: 'admin', category: 'feed', status: 'accepted', pageSize: 20, cursor: 'next' } }],
      [root + '/event%3Ax%2Fy/detail', { params: { adminUserId: 'admin' } }]
    ]);
    expect(post.mock.calls).toEqual([
      [root + '/settings', { adminUserId: 'admin', expectedRevision: 3, settings }],
      [root + '/event%3Ax%2Fy/decision', command]
    ]);
  });

  it('starts one local worker, survives failed ticks and releases the interval', async () => {
    const { service, mode, startInterval, stop, runContentApprovalTick } = setup();
    service.setWorkerActive(true);
    expect(startInterval).not.toHaveBeenCalled();
    mode.mockReturnValue('local');
    service.setWorkerActive(true);
    service.setWorkerActive(true);
    expect(startInterval).toHaveBeenCalledOnce();
    runContentApprovalTick.mockRejectedValueOnce(new Error('offline'));
    const tick = startInterval.mock.calls[0][1];
    await tick();
    await tick();
    expect(runContentApprovalTick).toHaveBeenCalledTimes(2);
    service.setWorkerActive(false);
    expect(stop).toHaveBeenCalledOnce();
    service.setWorkerActive(true);
    TestBed.resetTestingModule();
    expect(stop).toHaveBeenCalledTimes(2);
  });
});
