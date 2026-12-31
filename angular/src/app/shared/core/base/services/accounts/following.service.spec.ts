import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { RouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/route-delay.service';
import { HttpFollowingService } from '../../../http/services/accounts/following.service';
import { LocalFollowingService } from '../../../local/source/services/accounts/following.service';
import { WorkspaceUsersRepository } from '../../../local/source/repositories/accounts/workspace-users.repository';
import { WorkspaceLocalMemoryDb } from '../../../common/workspace.db';
import { maintainFollowingState } from '../../../local/source/builders/accounts/following-state.builder';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../../../../../environments/environment';
import { cachedAdapterType, HTTP_ADAPTER, LOCAL_ADAPTER } from '../../product-adapters';
import { SessionService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/session.service';
import { FollowingService } from './following.service';

describe('FollowingService selected-adapter lifecycle', () => {
  const original = environment.activitiesDataSource;
  afterEach(() => {
    environment.activitiesDataSource = original;
    TestBed.resetTestingModule();
  });
  it.each(['local', 'http'] as const)('activates the %s adapter at owner construction without constructing the counterpart', async mode => {
    environment.activitiesDataSource = mode;
    const local = vi.fn(() => ({ members: vi.fn().mockResolvedValue([]), change: vi.fn().mockResolvedValue({ eventCount: 1 }) }));
    const http = vi.fn(() => ({ members: vi.fn().mockResolvedValue([]), change: vi.fn().mockResolvedValue({ eventCount: 1 }) }));
    TestBed.configureTestingModule({ providers: [
      { provide: SessionService, useValue: {} },
      { provide: cachedAdapterType(LOCAL_ADAPTER.FOLLOWING)!, useFactory: local },
      { provide: cachedAdapterType(HTTP_ADAPTER.FOLLOWING)!, useFactory: http }
    ] });
    const service = TestBed.inject(FollowingService);
    expect(await service.members('viewer')).toEqual([]);
    expect(await service.change('viewer', 'host', true)).toEqual({ eventCount: 1 });
    const adapter = (mode === 'local' ? local : http).mock.results[0].value;
    expect(adapter.members).toHaveBeenCalledExactlyOnceWith('viewer');
    expect(adapter.change).toHaveBeenCalledExactlyOnceWith('viewer', 'host', true);
    expect(mode === 'local' ? local : http).toHaveBeenCalledOnce();
    expect(mode === 'local' ? http : local).not.toHaveBeenCalled();
  });
});

describe('Following transports', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
    vi.useRealTimers();
  });

  it.each([undefined, '/root'])('sends one request per operation with API base %s', async base => {
    const original = environment.apiBaseUrl;
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const http = TestBed.inject(HttpTestingController);
    let service: HttpFollowingService;
    try {
      environment.apiBaseUrl = base!;
      service = TestBed.inject(HttpFollowingService);
    } finally {
      environment.apiBaseUrl = original;
    }
    const url = (base ?? '/api') + '/activities/events/following';
    const members = service.members('viewer');
    http.expectOne({ method: 'GET', url: url + '/members?userId=viewer' }).flush([{ id: 'host' }]);
    expect(await members).toEqual([{ id: 'host' }]);
    const update = service.change('viewer', 'host', true);
    const change = http.expectOne({ method: 'POST', url });
    expect(change.request.body).toEqual({ userId: 'viewer', organizerId: 'host', followed: true });
    change.flush({ eventCount: 3 });
    expect(await update).toEqual({ eventCount: 3 });
    http.verify();
  });

  function setup() {
    vi.useFakeTimers();
    const expiry = new Date(Date.now() + 1000).toISOString();
    const state = signal<any>({
      users: { byId: { viewer: { id: 'viewer' }, host: { id: 'host' }, blocked: { id: 'blocked', blockedUserIds: ['viewer'] } } },
      events: { ids: ['one'], byId: { one: { id: 'one', creatorUserId: 'host', status: 'A', endAtIso: expiry } } }
    });
    const write = vi.fn((mutate: (s: any) => any) => state.update(before => maintainFollowingState(before, mutate(before))));
    const users = { followedMembers: vi.fn().mockReturnValue([{ id: 'host' }]) };
    TestBed.configureTestingModule({ providers: [
      { provide: WorkspaceLocalMemoryDb, useValue: { read: state, whenReady: async () => {}, write } },
      { provide: WorkspaceUsersRepository, useValue: users },
      { provide: RouteDelayService, useValue: { waitForRouteDelay: vi.fn() } }
    ] });
    const service = TestBed.inject(LocalFollowingService);
    TestBed.tick();
    return { service, state, expiry, write, users };
  }

  it('updates local follows, schedules expiry and disposes pending timers with the adapter', async () => {
    const { service, users, state, expiry, write } = setup();
    expect(await service.change('viewer', 'host', true)).toEqual({
      organizerIds: ['host'], eventCount: 1, eventCountDelta: 1, nextExpiryAtIso: expiry
    });
    expect(await service.members('viewer')).toEqual([{ id: 'host' }]);
    expect(users.followedMembers).toHaveBeenCalledExactlyOnceWith('viewer');
    TestBed.tick();
    expect(await service.change('viewer', 'host', false)).toMatchObject({ organizerIds: [], eventCountDelta: -1 });
    TestBed.tick();
    await service.change('viewer', 'host', true);
    TestBed.tick();
    vi.advanceTimersByTime(1001);
    TestBed.tick();
    expect(state().users.byId.viewer.following.eventCount).toBe(0);
    expect(write).toHaveBeenCalledTimes(4);
    state.update((prev: any) => ({ ...prev, users: { byId: { viewer: {
      id: 'viewer', following: { organizerIds: [], nextExpiryAtIso: new Date(Date.now() + 500).toISOString() }
    }, later: { id: 'later', following: { organizerIds: [], nextExpiryAtIso: new Date(Date.now() + 2000).toISOString() } } } } }));
    TestBed.tick();
    TestBed.resetTestingModule();
    vi.advanceTimersByTime(502);
    expect(write).toHaveBeenCalledTimes(4);
  });

  it('rejects invalid organizer changes and omits blocked follows from returned ids', async () => {
    const { service, state, write } = setup();
    for (const [actor, target] of [['viewer', 'viewer'], ['unknown', 'host'], ['viewer', 'unknown'], ['viewer', 'blocked']]) {
      await expect(service.change(actor, target, true)).rejects.toThrow('Invalid organizer');
    }
    expect(write).not.toHaveBeenCalled();
    state.update((prev: any) => ({ ...prev, users: { byId: { ...prev.users.byId, viewer: {
      id: 'viewer', following: { organizerIds: ['blocked', 'deleted'], eventCount: 0 }
    } } } }));
    expect((await service.change('viewer', 'host', true)).organizerIds).toEqual(['deleted', 'host']);
  });
});
