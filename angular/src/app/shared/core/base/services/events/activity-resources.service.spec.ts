import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { ActivityStore } from '../../../../ui/context/stores/activity/activity.store';
import { WorkspaceUserProfileStore } from '../../../../ui/context/stores/profile/workspace-user-profile.store';
import { HttpActivityResourcesService } from '../../../http/services/events/activity-resources.service';
import { ActivityResourceBuilder } from '../../builders/events/activity-resource.builder';
import { environment } from '../../../../../../environments/environment';
import { LocalActivityResourcesService } from '../../../local/source/services/events/activity-resources.service';
import { LOCAL_ADAPTER, HTTP_ADAPTER, TRANSPORT_ADAPTERS } from '../../product-adapters';
import { ActivityResourcesService } from './activity-resources.service';

describe('Event resource routes', () => {
  const ref = { ownerId: 'trip', subEventId: 'hike', assetOwnerUserId: 'pilot' };
  const path = '/activities/events/subevent-resources';
  const sync = vi.fn();
  let active: string;
  let api: ActivityResourcesService;
  let adapter: HttpActivityResourcesService;
  let http: HttpTestingController;

  beforeEach(() => {
    sync.mockClear();
    active = ' pilot ';
    TestBed.configureTestingModule({ providers: [
      provideHttpClient(), provideHttpClientTesting(),
      { provide: ActivityStore, useValue: { emitActivityResourceSync: sync } },
      { provide: WorkspaceUserProfileStore, useValue: { activeUserId: () => active } },
      { provide: TRANSPORT_ADAPTERS, useValue: { reference: (id: unknown) =>
        id === HTTP_ADAPTER.ACTIVITY_RESOURCES ? TestBed.inject(HttpActivityResourcesService)
          : id === LOCAL_ADAPTER.ACTIVITY_RESOURCES ? TestBed.inject(LocalActivityResourcesService) : undefined } }
    ] });
    api = TestBed.inject(ActivityResourcesService);
    vi.spyOn(api as any, 'resolveRouteMode').mockReturnValue('http');
    adapter = TestBed.inject(HttpActivityResourcesService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    TestBed.resetTestingModule();
  });

  function expectRequest(method: string, suffix = '') {
    const req = http.expectOne(r => r.method === method && r.url.endsWith(path + suffix));
    http.verify();
    return req;
  }

  function ride(provider = 'pilot', id = 'van') {
    const state = ActivityResourceBuilder.createEmptyState({ ...ref, assetOwnerUserId: provider });
    state.assetAssignmentIds.Transport = [id];
    return state;
  }

  async function scope(viewer = 'pilot') {
    const pending = api.querySubEventResourceScope(' trip ', 'hike', viewer);
    const req = expectRequest('GET', '/scope');
    expect(req.request.params.get('viewerUserId')).toBe(viewer);
    req.flush({ viewerState: viewer === 'pilot' ? ride() : ride('other', 'bus'), visibleStates: [ride(), ride('other', 'bus')] });
    return (await pending)!;
  }

  it('removes only the requested provider from the state used by chat and tournament groups', async () => {
    const first = await scope();
    first.visibleStates[0].assetAssignmentIds.Transport!.pop();
    expect(api.peekSubEventResourceState('trip', 'hike', 'other')?.assetAssignmentIds.Transport).toEqual(['bus']);
    await scope('other');
    const pending = api.removeSubEventResourceAssignment({ ...ref, assetId: ' van ', userId: 'stale' });
    const req = expectRequest('POST', '/remove-assignment');
    expect(req.request.body).toEqual({ ...ref, userId: 'pilot', assetId: 'van' });
    req.flush(ActivityResourceBuilder.createEmptyState(ref));
    await pending;
    expect(sync.mock.calls).toEqual([[ref]]);
    expect(api.peekSubEventResourceState('trip', 'hike')).toBeNull();
    expect(api.peekSubEventResourceState('trip', 'hike', 'other')?.assetAssignmentIds.Transport).toEqual(['bus']);
  });

  it('does not send a replacement without a valid resource reference', async () => {
    const invalid = { ...ride(), subEventId: ' ' };
    expect(await api.replaceSubEventResourceState(invalid)).toBeNull();
    const pending = adapter.replaceSubEventResourceState(invalid);
    http.expectNone(() => true);
    expect(await pending).toBeNull();
  });

  it('drops vanished providers on refresh and preserves other stages', async () => {
    await scope();
    const dinner = { ...ride('other', 'shuttle'), subEventId: 'dinner' };
    const write = api.replaceSubEventResourceState(dinner, undefined, { emitActivityResourceSync: false });
    expectRequest('POST', '/replace').flush(dinner);
    await write;
    expect(sync).not.toHaveBeenCalled();
    const pending = api.querySubEventResourceScope('trip', 'hike');
    expectRequest('GET', '/scope').flush({ viewerState: ride(), visibleStates: [] });
    await pending;
    expect(api.peekSubEventResourceState('trip', 'hike', 'other')).toBeNull();
    expect(api.peekSubEventResourceState('trip', 'dinner', 'other')?.assetAssignmentIds.Transport).toEqual(['shuttle']);
  });

  it('rejects empty identities before touching either route', async () => {
    const empty = { ...ref, ownerId: '' };
    expect(api.peekSubEventResourceState(undefined, 'hike')).toBeNull();
    expect(adapter.peekSubEventResourceState(empty)).toBeNull();
    expect(await api.querySubEventResourceScope('trip', null)).toBeNull();
    expect(await adapter.querySubEventResourceScope(empty)).toBeNull();
    expect(await api.markResourceTypeRead('trip', ' ', 'Transport')).toBeNull();
    expect(await api.replaceSubEventResourceState(null)).toBeNull();
    const remove = { ...ref, userId: 'stale', assetId: 'van' };
    expect(await api.removeSubEventResourceAssignment({ ...remove, ownerId: ' ' })).toBeNull();
    expect(await api.removeSubEventResourceAssignment({ ...remove, assetId: ' ' })).toBeNull();
    active = ' ';
    expect(await api.removeSubEventResourceAssignment(remove)).toBeNull();
    expect(api.activeAssetOwnerUserId()).toBe('');
    expect(sync).not.toHaveBeenCalled();
  });

  it('emits the read receipt only after the server acknowledges it', async () => {
    const pending = api.markResourceTypeRead(' trip ', ' hike ', 'Transport');
    const req = expectRequest('POST', '/read');
    expect(req.request.body).toEqual({ ownerId: 'trip', subEventId: 'hike', userId: 'pilot', resourceType: 'Transport' });
    expect(sync).not.toHaveBeenCalled();
    const readAtIso = '2026-01-03T12:00:00Z';
    const receipt = { ...req.request.body, groupId: 'blue', readAtIso };
    req.flush(receipt);
    expect(await pending).toEqual(receipt);
    expect(sync.mock.calls).toEqual([[{ ...ref, resourceType: 'Transport', readAtIso }]]);
    const missing = api.markResourceTypeRead('trip', 'hike', 'Transport', 'viewer');
    expectRequest('POST', '/read').flush(null);
    expect(await missing).toBeNull();
    expect(sync).toHaveBeenCalledTimes(1);
  });

  it('requests exactly one normalized contribution page and handles an empty response', async () => {
    const empty = { items: [], total: 0, page: 0, pageSize: 1 };
    expect(await api.querySupplyContributionPage(null, 'hike', 'tea', 1, NaN)).toEqual(empty);
    expect(await api.querySupplyContributionPage('trip', 'hike', null, 2, 1)).toEqual(empty);
    expect(await adapter.querySupplyContributionPage({ ...ref, ownerId: '' }, 'tea', NaN, NaN)).toEqual(empty);
    expect(await adapter.querySupplyContributionPage(ref, ' ', -2, 1)).toEqual(empty);
    const pending = api.querySupplyContributionPage(' trip ', 'hike', ' tea ', 2.5, 5.9);
    const req = expectRequest('GET', '/contributions');
    expect(Object.fromEntries(req.request.params.keys().map(key => [key, req.request.params.get(key)])))
      .toEqual({ ...ref, assetId: 'tea', page: '2', pageSize: '5' });
    const data = { page: 2, pageSize: 5, total: 11, items: [{ id: 'one' }] };
    req.flush(data);
    expect(await pending).toEqual(data);
    const missing = api.querySupplyContributionPage('trip', 'hike', 'tea', NaN, NaN);
    expectRequest('GET', '/contributions').flush(null);
    expect(await missing).toEqual(empty);
  });

  it('keeps state detached across writes, partial removals and repeated deletion', async () => {
    const state = ride();
    const first = api.replaceSubEventResourceState({ ...state, ownerId: ' trip ' });
    const req = expectRequest('POST', '/replace');
    expect(req.request.body.ownerId).toBe('trip');
    req.flush(state);
    (await first)!.assetAssignmentIds.Transport!.pop();
    expect(sync.mock.calls).toEqual([[ref]]);
    expect(api.peekSubEventResourceState('trip', 'hike')?.assetAssignmentIds.Transport).toEqual(['van']);
    const remove = { ...ref, assetId: 'van', userId: 'stale' };
    const pending = api.removeSubEventResourceAssignment(remove);
    expectRequest('POST', '/remove-assignment').flush(ride('pilot', 'bus'));
    await pending;
    expect(api.peekSubEventResourceState('trip', 'hike')?.assetAssignmentIds.Transport).toEqual(['bus']);
    for (let attempt = 0; attempt < 2; attempt++) {
      const empty = ActivityResourceBuilder.createEmptyState(ref);
      const clear = api.replaceSubEventResourceState(empty);
      expectRequest('POST', '/replace').flush(empty);
      await clear;
      expect(api.peekSubEventResourceState('trip', 'hike')).toBeNull();
    }
  });

  it('keeps the previous state on a failed or aborted write and never emits a false update', async () => {
    await scope();
    const remove = { ...ref, assetId: 'van', userId: 'pilot' };
    const pending = api.removeSubEventResourceAssignment(remove);
    expectRequest('POST', '/remove-assignment').flush(null);
    await expect(pending).rejects.toThrow('was not removed');
    const save = api.replaceSubEventResourceState(ride());
    expectRequest('POST', '/replace').flush(null);
    await expect(save).rejects.toThrow('was not persisted');
    const controller = new AbortController();
    const interrupted = api.removeSubEventResourceAssignment(remove, controller.signal);
    const req = expectRequest('POST', '/remove-assignment');
    controller.abort();
    await expect(interrupted).rejects.toMatchObject({ name: 'AbortError' });
    expect(req.cancelled).toBe(true);
    await expect(api.replaceSubEventResourceState(ride(), controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect(sync).not.toHaveBeenCalled();
    expect(api.peekSubEventResourceState('trip', 'hike')?.assetAssignmentIds.Transport).toEqual(['van']);
  });

  it('keeps a local removal rejected by the manager check offline and silent', async () => {
    vi.spyOn(api as any, 'resolveRouteMode').mockReturnValue('local');
    const req = { ...ref, assetId: 'missing', userId: 'pilot' };
    expect(await api.removeSubEventResourceAssignment(req)).toBeNull();
    expect(sync).not.toHaveBeenCalled();
  });

  it('uses the default API root when the environment does not override it', async () => {
    const original = environment.apiBaseUrl;
    try {
      environment.apiBaseUrl = undefined!;
      const service = TestBed.runInInjectionContext(() => new HttpActivityResourcesService());
      const pending = service.querySubEventResourceScope(ref);
      const req = expectRequest('GET', '/scope');
      expect(req.request.url).toBe('/api' + path + '/scope');
      req.flush(null);
      expect((await pending)?.visibleStates).toEqual([]);
    } finally {
      environment.apiBaseUrl = original;
    }
  });
});
