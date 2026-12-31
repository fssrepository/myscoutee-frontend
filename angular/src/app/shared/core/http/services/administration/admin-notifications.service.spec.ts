import { HttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';

import { RouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/route-delay.service';
import { SessionService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/session.service';
import type { AdminNotificationCenterState, AdminNotificationRule } from '../../../contracts/administration/admin.interface';
import { AdminNotificationsSeedBuilder } from '../../../local/seed/builders/admin/admin-notifications-seed.builder';
import { HttpAdminNotificationsService } from './admin-notifications.service';

describe('HttpAdminNotificationsService', () => {
  const get = vi.fn();
  const post = vi.fn();
  const withRequestTimeout = vi.fn();

  beforeEach(() => {
    get.mockReset();
    post.mockReset();
    withRequestTimeout.mockReset().mockImplementation((_route: string, task: Promise<unknown>) => task);
    TestBed.configureTestingModule({
      providers: [
        HttpAdminNotificationsService,
        { provide: HttpClient, useValue: { get, post } },
        { provide: RouteDelayService, useValue: { withRequestTimeout } },
        { provide: SessionService, useValue: { authMode: 'local' } }
      ]
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    TestBed.resetTestingModule();
  });

  it('asks the server for each selected process bucket', async () => {
    get.mockReturnValue(of(centerState([])));

    await TestBed.inject(HttpAdminNotificationsService).loadNotificationCenter(' admin-1 ', 'failed');

    expect(get).toHaveBeenCalledWith(
      expect.stringMatching(/\/admin\/notifications$/),
      {
        params: {
          adminUserId: 'admin-1',
          filter: 'failed'
        }
      }
    );
  });

  it('posts the complete rule contract and requests the same bucket after save', async () => {
    const rule = completeRule();
    post.mockReturnValue(of(centerState([rule])));

    await TestBed.inject(HttpAdminNotificationsService).saveNotificationCenter([rule], 'admin-1', 'suspended');

    expect(post).toHaveBeenCalledWith(
      expect.stringMatching(/\/admin\/notifications$/),
      {
        adminUserId: 'admin-1',
        rules: [rule]
      },
      {
        params: { filter: 'suspended' }
      }
    );
  });
  it('distinguishes empty required responses from optional runtime and manual-run results', async () => {
    const service = TestBed.inject(HttpAdminNotificationsService);
    get.mockReturnValue(of(null));
    post.mockReturnValue(of(null));
    await expect(service.loadNotificationCenter()).rejects.toThrow('unavailable');
    await expect(service.saveNotificationCenter([])).rejects.toThrow('returned no state');
    expect(await service.loadNotificationRuleRuntime('a/b')).toBeNull();
    expect(await service.runNotificationRule('a/b')).toBeNull();
    const rule = completeRule();
    get.mockReturnValue(of(rule));
    post.mockReturnValue(of({ status: 'completed' }));
    expect(await service.loadNotificationRuleRuntime('a/b', ' mod ')).toBe(rule);
    expect(get).toHaveBeenLastCalledWith('/api/admin/notifications/a%2Fb/runtime', { params: { adminUserId: 'mod' } });
    expect(await service.runNotificationRule('a/b', ' mod ')).toEqual({ status: 'completed' });
    expect(post).toHaveBeenLastCalledWith('/api/admin/notifications/a%2Fb/run', { adminUserId: 'mod' });
  });

  function sockets() {
    const created: Socket[] = [];
    class Socket {
      static readonly OPEN = 1;
      static readonly CONNECTING = 0;
      readyState = Socket.CONNECTING;
      close = vi.fn(() => { this.readyState = 3; });
      onmessage!: (message: { data?: string }) => void;
      onerror!: () => void;
      constructor(public url: string) { created.push(this); }
    }
    vi.stubGlobal('WebSocket', Socket);
    const session = {
      currentSession: vi.fn().mockReturnValue({ kind: 'demo', sessionId: 'demo' }),
      getAccessToken: vi.fn(), currentSessionId: () => 'logged-in', authMode: 'local'
    };
    Object.assign(TestBed.inject(SessionService), session);
    return { created, session, subscribe: TestBed.inject(HttpAdminNotificationsService).subscribeNotificationRuleUpdates
      .bind(TestBed.inject(HttpAdminNotificationsService)) };
  }

  it('accepts only rule updates and drops messages after unsubscribe', async () => {
    const { created, subscribe } = sockets();
    const receive = vi.fn();
    const stop = subscribe(' mod ', receive);
    await Promise.resolve();
    const socket = created[0];
    const url = new URL(socket.url);
    expect(url.pathname).toBe('/api/admin/notifications/ws');
    expect(Object.fromEntries(url.searchParams)).toEqual({ adminUserId: 'mod', userId: 'mod', sessionKind: 'demo', sessionId: 'demo' });
    for (const data of [undefined, '{', 'null', '{"type":"other"}', '{"type":"rule-runtime"}']) socket.onmessage({ data });
    const data = '{"type":"rule-runtime","ruleKey":"checkout"}';
    socket.onmessage({ data });
    socket.readyState = 1;
    stop();
    stop();
    expect(socket.close).toHaveBeenCalledOnce();
    socket.onmessage({ data });
    expect(receive).toHaveBeenCalledExactlyOnceWith(JSON.parse(data));
  });

  it('avoids a late connection and closes pending sockets on failure or cancellation', async () => {
    const { created, session, subscribe } = sockets();
    session.currentSession.mockReturnValue({ kind: 'demo' });
    subscribe(null, vi.fn())();
    await Promise.resolve();
    expect(created).toHaveLength(0);
    const stop = subscribe(undefined, vi.fn());
    await Promise.resolve();
    expect(new URL(created[0].url).searchParams.has('sessionId')).toBe(false);
    stop();
    expect(created[0].close).toHaveBeenCalledOnce();
    subscribe('mod', vi.fn());
    await Promise.resolve();
    created[1].onerror();
    expect(created[1].close).toHaveBeenCalledOnce();
  });

  it('starts a secure authenticated connection only with a token', async () => {
    const { created, session, subscribe } = sockets();
    Object.assign(TestBed.inject(SessionService), { authMode: 'firebase' });
    session.currentSession.mockReturnValue({ kind: 'authenticated' });
    session.getAccessToken.mockResolvedValueOnce(null).mockResolvedValueOnce('test-token');
    vi.stubGlobal('window', { location: new URL('https://example.test/') });
    subscribe('mod', vi.fn());
    await Promise.resolve();
    await Promise.resolve();
    expect(created).toHaveLength(0);
    const stop = subscribe('mod', vi.fn());
    await Promise.resolve();
    await Promise.resolve();
    const url = new URL(created[0].url);
    expect(url.protocol).toBe('wss:');
    expect(url.searchParams.get('token')).toBe('test-token');
    expect(url.searchParams.get('sessionId')).toBe('logged-in');
    stop();
  });

  it('does not open a socket outside browser environments', () => {
    const { created, subscribe } = sockets();
    vi.stubGlobal('window', undefined);
    subscribe(null, vi.fn())();
    vi.stubGlobal('WebSocket', undefined);
    subscribe('mod', vi.fn())();
    expect(created).toHaveLength(0);
  });

});

function centerState(rules: AdminNotificationRule[]): AdminNotificationCenterState {
  return {
    rules,
    emailTemplates: [],
    filterCounts: {
      all: rules.length,
      active: 0,
      suspended: rules.length,
      running: 0,
      failed: 0
    },
    updatedDate: '2026-07-25T00:00:00.000Z'
  };
}

function completeRule(): AdminNotificationRule {
  const base = AdminNotificationsSeedBuilder.buildDefaultNotificationCenter().rules[0];
  return {
    ...base,
    enabled: false,
    channels: {
      pushEnabled: true,
      emailEnabled: true,
      inAppEnabled: true,
      supportChatEnabled: true
    },
    timing: {
      mode: 'interval',
      delayMinutes: 7,
      intervalMinutes: 20160,
      intervalSeconds: 1209600,
      intervalAmount: 2,
      intervalUnit: 'weeks',
      month: 11,
      dayOfMonth: 23,
      time: '14:35',
      timezone: 'Europe/Bratislava',
      cronExpression: '@every 2 weeks @ 14:35'
    },
    scheduleSlots: [{
      id: 'slot-complete',
      frequency: 'bi-weekly',
      date: '2026-07-20',
      dayOfWeek: 4,
      time: '14:35',
      timezone: 'Europe/Bratislava',
      cronExpression: '0 35 14 ? * 5',
      actionKey: 'event.scheduler.random-groups',
      enabled: true
    }],
    parameters: [
      {
        key: 'jobs.process.randomGroups.minRoomSize',
        label: 'Min room size',
        labelKey: 'admin.params.field.jobs.process.randomGroups.minRoomSize',
        group: 'Matched rooms',
        groupKey: 'admin.params.group.matched.rooms',
        valueType: 'number',
        numberValue: 3.5,
        textValue: null,
        unit: 'users',
        options: [],
        strategy: 'balanced',
        strategyKey: 'admin.params.strategy.balanced',
        readOnly: false
      },
      {
        key: 'jobs.process.randomGroups.strategy',
        label: 'Strategy',
        labelKey: 'admin.params.field.jobs.process.randomGroups.strategy',
        group: 'Matched rooms',
        groupKey: 'admin.params.group.matched.rooms',
        valueType: 'text',
        numberValue: null,
        textValue: 'affinity',
        unit: '',
        options: [{
          value: 'affinity',
          label: 'Affinity',
          labelKey: 'admin.params.strategy.affinity'
        }],
        strategy: 'affinity',
        strategyKey: 'admin.params.strategy.affinity',
        readOnly: false
      }
    ],
    message: {
      pushTitle: 'Push title',
      pushBody: 'Push body',
      emailTemplateKey: 'job-complete',
      emailSubject: 'Email subject',
      emailBody: 'Email body',
      ctaPath: '/admin/jobs'
    }
  };
}
