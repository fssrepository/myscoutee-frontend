import { describe, expect, it, vi } from 'vitest';
import { PricingBuilder } from '../payments/pricing.builder';

import type {
  AssetDTO,
  AssetMemberRequestDTO,
  ChatDTO,
  SubEventDTO
} from '../../../contracts';
import { ActivityResourceBuilder } from './activity-resource.builder';

describe('asset request timeframe', () => {
  const date = (value: Date) => value.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const time = (value: Date) => value.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const start = new Date(2030, 0, 1, 9, 5);
  const end = new Date(2030, 0, 1, 12, 30);

  it('formats the stage once per batch while keeping reservations independent', () => {
    const format = vi.spyOn(ActivityResourceBuilder, 'assetRequestTimeframeLabel');
    try {
      const stage = { id: 'walk', name: 'Walk', startAt: ' 2030-01-01T09:05:00 ', endAt: '2030-01-01T12:30:00' } as SubEventDTO;
      const event = { ownerId: 'trip', parentTitle: 'Trip' };
      const user = { id: 'alice', name: 'Alice', initials: 'A', gender: 'woman' as const };
      const manual = ActivityResourceBuilder.manualAssetRequests(stage, event, user, ' ');
      expect(format).not.toHaveBeenCalled();
      const requests = Array.from({ length: 300 }, (_, i) => manual(`r${i}`, '2029-12-01', i + 1));
      expect(format).toHaveBeenCalledTimes(1);
      expect(requests[299]).toMatchObject({
        id: 'r299', userId: 'alice', status: 'accepted', requestKind: 'manual', requestedAtIso: '2029-12-01',
        booking: {
          eventId: 'trip', slotKey: 'walk', subEventId: 'walk', quantity: 300, totalAmount: null,
          startAtIso: '2030-01-01T09:05:00', timeframe: `${date(start)} ${time(start)} - ${time(end)}`
        }
      });
      expect(requests[0].booking?.quantity).toBe(1);
      expect(requests[0].booking?.acceptedPolicyIds).not.toBe(requests[1].booking?.acceptedPolicyIds);
      const undated = ActivityResourceBuilder.manualAssetRequests({ id: 'other' } as SubEventDTO, event, user);
      expect(undated('new', undefined, 2).booking).toMatchObject({
        subEventId: 'other', startAtIso: undefined, endAtIso: undefined, timeframe: ''
      });
    } finally {
      format.mockRestore();
    }
  });

  it('uses the selected separator only for same-day bookings', () => {
    const label = (separator?: string) => ActivityResourceBuilder.assetRequestTimeframeLabel(
      '2030-01-01T09:05:00', '2030-01-01T12:30:00', separator);
    expect(label()).toBe(`${date(start)} · ${time(start)} - ${time(end)}`);
    expect(label(' / ')).toBe(`${date(start)} / ${time(start)} - ${time(end)}`);
  });

  it('shows both dates across midnight and skips incomplete ranges', () => {
    const midnight = new Date(2030, 0, 2);
    expect(ActivityResourceBuilder.assetRequestTimeframeLabel('2030-01-01T09:05:00', '2030-01-02T00:00:00', ' / '))
      .toBe(`${date(start)} ${time(start)} - ${date(midnight)} ${time(midnight)}`);
    expect(ActivityResourceBuilder.assetRequestTimeframeLabel('', '2030-01-02T00:00:00')).toBe('');
    expect(ActivityResourceBuilder.assetRequestTimeframeLabel('2030-01-01T09:05:00', '')).toBe('');
  });
});

describe('ActivityResourceBuilder group request scoping', () => {
  it('uses only the date range persisted on the chat channel', () => {
    const chat = {
      contextStartAtIso: '2026-08-30T09:30:00Z',
      contextEndAtIso: '2026-08-30T10:30:00Z'
    } as ChatDTO;

    expect(ActivityResourceBuilder.chatResourceDateRange(chat)).toEqual({
      startAtIso: chat.contextStartAtIso,
      endAtIso: chat.contextEndAtIso
    });
    expect(ActivityResourceBuilder.chatResourceDateRange({} as ChatDTO)).toBeNull();
  });

  it('resolves the base event id from slot and group resource owner ids', () => {
    expect(ActivityResourceBuilder.authorizationEventId('event-1', 'sub-1')).toBe('event-1');
    expect(ActivityResourceBuilder.authorizationEventId(
      'event-1:slot:slot-1:2026-07-23T06:30:00Z',
      'sub-1'
    )).toBe('event-1');
    expect(ActivityResourceBuilder.authorizationEventId(
      'event-1:slot:slot-1:2026-07-23T06:30:00Z:sub-1:group-1',
      'sub-1'
    )).toBe('event-1');
  });

  it('EVENT-RUNTIME-001 keeps a MAIN_EVENT resource physically scoped to its runtime and logically scoped to the Event', () => {
    const scope = ActivityResourceBuilder.runtimeResourceScopeIdentity({
      ownerId: 'event-1',
      subEventId: 'main-event:event-1',
      runtimeKind: 'MAIN_EVENT',
      eventId: 'event-1'
    });

    expect(scope).toEqual({
      isMainEvent: true,
      eventId: 'event-1',
      resourceOwnerId: 'event-1',
      resourceScopeId: 'main-event:event-1',
      memberOwner: { ownerType: 'event', ownerId: 'event-1' },
      chatChannelType: 'mainEvent',
      chatOwnerId: 'event-1'
    });

    expect(ActivityResourceBuilder.runtimeResourceTarget({
      ownerId: 'event-1',
      subEventId: 'main-event:event-1',
      runtimeKind: 'MAIN_EVENT',
      eventId: 'event-1',
      name: 'Childless Event',
      description: 'Canonical runtime',
      location: 'Austin',
      startAt: '2026-09-01T09:00:00Z',
      endAt: '2026-09-01T11:00:00Z'
    })).toMatchObject({
      id: 'main-event:event-1',
      runtimeKind: 'MAIN_EVENT',
      eventId: 'event-1',
      name: 'Childless Event',
      optional: false
    });
  });

  it('keeps an ordinary sub-event on its existing sub-event member and chat identity', () => {
    const scope = ActivityResourceBuilder.runtimeResourceScopeIdentity({
      ownerId: 'event-1',
      subEventId: 'sub-1'
    });

    expect(scope.memberOwner).toEqual({ ownerType: 'subEvent', ownerId: 'event-1:sub-1' });
    expect(scope.chatChannelType).toBe('optionalSubEvent');
    expect(scope.chatOwnerId).toBe('event-1:sub-1');
  });

  it('keeps a generated group resource on its physical scope while using its canonical member owner', () => {
    const scope = ActivityResourceBuilder.runtimeResourceScopeIdentity({
      ownerId: 'event-1:stage-1:stage-1:group:1',
      subEventId: 'stage-1',
      groupId: 'stage-1:group:1',
      memberOwnerId: 'stage-1:group:1',
      memberOwnerType: 'group',
      eventId: 'event-1'
    });

    expect(scope).toMatchObject({
      eventId: 'event-1',
      resourceOwnerId: 'event-1:stage-1:stage-1:group:1',
      resourceScopeId: 'stage-1',
      memberOwner: { ownerType: 'group', ownerId: 'stage-1:group:1' }
    });
  });

  it('counts only requests whose booking owner matches the selected group', () => {
    const groupA = 'event-1:stage-1:stage-1:group:1';
    const groupB = 'event-1:stage-1:stage-1:group:2';
    const card = asset({
      requests: [
        request('request-a', 'user-a', groupA),
        request('request-b', 'user-b', groupB)
      ]
    });

    expect(ActivityResourceBuilder.subEventOccupancyRequestCount(card, 'stage-1', 'pending', groupA)).toBe(1);
    expect(ActivityResourceBuilder.subEventOccupancyRequestCount(card, 'stage-1', 'pending', groupB)).toBe(1);
  });

  it('counts borrow requests rather than their requested quantity', () => {
    const groupA = 'event-1:stage-1:stage-1:group:1';
    const card = asset({
      requests: [{
        ...request('request-a', 'user-a', groupA),
        booking: {
          ...request('request-a', 'user-a', groupA).booking,
          quantity: 3
        }
      }]
    });

    expect(ActivityResourceBuilder.subEventOccupancyRequestCount(card, 'stage-1', 'pending', groupA)).toBe(1);
  });

  it('matches a base-event booking to its ungrouped slot runtime owner', () => {
    const slotOwnerId = 'event-1:slot:slot-1:2026-07-23T06:30:00Z';
    const scopedRequest = request('request-slot', 'user-slot', 'event-1');

    expect(ActivityResourceBuilder.isSubEventScopedAssetRequest(
      scopedRequest,
      'stage-1',
      slotOwnerId
    )).toBe(true);
  });

  it('keeps a scoped backend request with a null id renderable', () => {
    const scopedRequest = {
      ...request('request-a', 'user-a', 'event-1:stage-1:stage-1:group:1'),
      id: null
    } as unknown as AssetMemberRequestDTO;

    expect(ActivityResourceBuilder.isSubEventScopedAssetRequest(
      scopedRequest,
      'stage-1',
      'event-1:stage-1:stage-1:group:1'
    )).toBe(true);
  });

  it('builds the persisted group metric snapshot once during local assignment persistence', () => {
    const ownerId = 'event-1:stage-1:stage-1:group:1';
    const card = asset({
      id: 'asset-1',
      type: 'Transport',
      capacityTotal: 4,
      requests: [request('request-a', 'user-a', ownerId)]
    });
    const metrics = ActivityResourceBuilder.buildPersistedResourceMetrics({
      ownerId,
      subEventId: 'stage-1',
      assetOwnerUserId: 'owner-1',
      assetAssignmentIds: { Transport: ['asset-1'] },
      assetSettingsByType: {
        Transport: {
          'asset-1': {
            capacityMin: 0,
            capacityMax: 4,
            quantity: 1,
            addedByUserId: 'owner-1',
            routeEnabled: false,
            routes: []
          }
        }
      },
      supplyContributionEntriesByAssetId: {},
      fallbackAssetCardsByType: {},
      resourceMetricsByType: {}
    }, [card]);

    expect(metrics.Transport).toEqual({
      accepted: 0,
      pending: 1,
      capacityMin: 0,
      capacityMax: 4
    });
  });

  it('does not count a supplies assignment itself as pending', () => {
    const ownerId = 'event-1:stage-1:stage-1:group:1';
    const card = asset({
      id: 'supplies-1',
      type: 'Supplies',
      capacityTotal: 6,
      requests: []
    });
    const metrics = ActivityResourceBuilder.buildPersistedResourceMetrics({
      ownerId,
      subEventId: 'stage-1',
      assetOwnerUserId: 'owner-1',
      assetAssignmentIds: { Supplies: ['supplies-1'] },
      assetSettingsByType: {
        Supplies: {
          'supplies-1': {
            capacityMin: 0,
            capacityMax: 6,
            quantity: 1,
            addedByUserId: 'owner-1',
            routeEnabled: false,
            routes: []
          }
        }
      },
      supplyContributionEntriesByAssetId: {},
      fallbackAssetCardsByType: {},
      resourceMetricsByType: {}
    }, [card]);

    expect(metrics.Supplies).toEqual({
      accepted: 0,
      pending: 0,
      capacityMin: 0,
      capacityMax: 6
    });
  });

  it('persists a participant contribution without copying the shared supplies assignment', () => {
    const metrics = ActivityResourceBuilder.buildPersistedResourceMetrics({
      ownerId: 'event-1',
      subEventId: 'stage-1',
      assetOwnerUserId: 'riley',
      assetAssignmentIds: {},
      assetSettingsByType: {},
      supplyContributionEntriesByAssetId: {
        'supplies-1': [{
          id: 'contribution-riley',
          userId: 'riley',
          quantity: 2,
          addedAtIso: '2026-09-04T04:59:00Z'
        }]
      },
      fallbackAssetCardsByType: {},
      resourceMetricsByType: {}
    }, []);

    expect(metrics.Supplies).toEqual({
      accepted: 2,
      pending: 0,
      capacityMin: 0,
      capacityMax: 0
    });
  });

});

function request(id: string, userId: string, eventId: string): AssetMemberRequestDTO {
  return {
    id,
    userId,
    name: userId,
    initials: 'U',
    gender: 'man',
    status: 'pending',
    note: '',
    requestKind: 'borrow',
    requestedAtIso: '2026-07-22T12:00:00Z',
    booking: {
      eventId,
      subEventId: 'stage-1',
      quantity: 1,
      acceptedPolicyIds: []
    },
    menuActions: []
  };
}

function asset(overrides: Partial<AssetDTO>): AssetDTO {
  return {
    id: 'asset-1',
    type: 'Transport',
    title: 'Test asset',
    subtitle: '',
    city: 'Austin',
    capacityTotal: 0,
    quantity: 1,
    description: '',
    imageUrl: '',
    requests: [],
    ...overrides
  };
}

describe('resource state and capacity', () => {
  const builder = ActivityResourceBuilder;
  const ref = { ownerId: 'trip', subEventId: 'stage-1', assetOwnerUserId: 'alice' };
  const entry = { userId: 'alice', id: 'one', quantity: 2, addedAtIso: '2030-07-12T12:00:00' };
  const target = () => builder.runtimeResourceTarget({ ...ref, name: '' })!;

  it('distinguishes owner and assignment keys from the shared event scope', () => {
    expect(builder.ownerKey(ref)).toBe('alice:trip');
    expect(builder.recordId(ref)).toBe('alice:trip:stage-1');
    expect(builder.scopeId(ref)).toBe('trip:stage-1:alice');
    expect(builder.subEventAssetAssignmentKey('stage-1', 'Transport')).toBe('stage-1:Transport');
    expect(builder.authorizationEventId('  ')).toBe('');
    expect(builder.runtimeResourceTarget({ ownerId: null, subEventId: null, name: '' })).toBeNull();
    expect(builder.runtimeResourceTarget({ ...ref, runtimeKind: 'MAIN_EVENT', name: '' }))
      .toMatchObject({ eventId: 'trip', name: 'Event', optional: false });
    expect(target()).toMatchObject({ name: 'Sub Event', optional: true });
  });

  it('resolves group and event member owners even for partial chat identities', () => {
    const group = { ...ref, groupId: 'red' };
    expect(builder.runtimeResourceScopeIdentity(group)).toMatchObject({
      memberOwner: { ownerId: 'trip', ownerType: 'group' }, chatOwnerId: 'trip:stage-1:red'
    });
    expect(builder.runtimeResourceScopeIdentity({ ...group, memberOwnerId: 'event', memberOwnerType: 'event' }))
      .toMatchObject({ memberOwner: { ownerId: 'event', ownerType: 'event' } });
    for (const extra of [{}, { groupId: 'team' }, { runtimeKind: 'MAIN_EVENT' }]) {
      expect(builder.runtimeResourceScopeIdentity({ ownerId: undefined, subEventId: null, ...extra }))
        .toMatchObject({ chatChannelType: null, chatOwnerId: '', memberOwner: null });
    }
    expect(builder.runtimeResourceScopeIdentity({ ownerId: null, subEventId: 'stage' }).memberOwner?.ownerId).toBe('stage');
  });

  it('normalizes the viewer, removes foreign records and sorts distinct owners', () => {
    const viewerState = builder.createEmptyState(ref);
    const empty = builder.normalizeScope(null, ref);
    expect(empty).toEqual({ viewerState, visibleStates: [] });
    viewerState.assetAssignmentIds.Transport = [' car ', 'car', ' '];
    const visibleStates = [
      { ...viewerState, assetOwnerUserId: 'bob' },
      { ...viewerState, assetAssignmentIds: { Transport: ['old'] } },
      { ...viewerState, assetOwnerUserId: '' },
      { ...viewerState, ownerId: 'other' },
      { ...viewerState, subEventId: 'other' }
    ];
    const scope = builder.normalizeScope({ viewerState, visibleStates }, ref);
    expect(scope.visibleStates.map(state => state.assetOwnerUserId)).toEqual(['alice', 'bob']);
    expect(scope.visibleStates[0].assetAssignmentIds.Transport).toEqual(['car']);
    scope.visibleStates[0].assetAssignmentIds.Transport!.push('other');
    expect(scope.viewerState.assetAssignmentIds.Transport).toEqual(['car']);
    expect(viewerState.assetAssignmentIds.Transport).toEqual([' car ', 'car', ' ']);
    expect(builder.cloneState(null)).toBeNull();
    expect(builder.normalizeState(null)).toBeNull();
    expect(builder.hasResourceData(null)).toBe(false);
  });

  it('preserves a contribution without an owned assignment and orders valid entries by time', () => {
    const viewerState = builder.createEmptyState(ref);
    viewerState.supplyContributionEntriesByAssetId = { ' water ': [
      entry, { ...entry, quantity: -2 }, { ...entry, id: 'early', addedAtIso: '2030-07-11T12:00:00' }
    ], ' ': [entry] };
    const scope = builder.normalizeScope({ viewerState, visibleStates: [] }, ref);
    expect(scope.visibleStates).toHaveLength(1);
    expect(builder.hasResourceData(scope.viewerState)).toBe(true);
    expect(builder.resolveSupplyContributionEntries(scope.viewerState, 'water').map(item => item.id)).toEqual(['early', 'one']);
    expect(builder.resolveSupplyContributionEntries(viewerState, '')).toEqual([]);
    expect(builder.resolveSupplyContributionEntries(undefined, 'missing')).toEqual([]);
    expect(builder.cloneSupplyContributionEntriesByAssetId(null)).toEqual({});
  });

  it.each([['Transport', 'cars'], ['Accommodation', 'accommodation'], ['Supplies', 'supplies']] as const)(
    'uses %s counters from the subevent only until an assignment state is available', (type, prefix) => {
      const blank = target();
      const subEvent = { ...blank, [prefix + 'Accepted']: 2, [prefix + 'Pending']: 1,
        [prefix + 'CapacityMin']: 4, [prefix + 'CapacityMax']: 6 };
      expect(builder.chatResourceMetrics(subEvent, type, null)).toEqual({
        accepted: 2, pending: 1, capacityMin: 4, capacityMax: 6
      });
      expect(builder.chatResourceMetrics({ ...blank, [prefix + 'Accepted']: 2, [prefix + 'Pending']: 1 }, type, null))
        .toMatchObject({ capacityMin: 0, capacityMax: 3 });
      const state = builder.createEmptyState(ref);
      expect(builder.chatResourceMetrics(subEvent, type, state))
        .toMatchObject({ accepted: 0, pending: 0, capacityMin: 0, capacityMax: 0 });
      const pending = request('r1', 'a', 'trip');
      const card = asset({ id: 'item', type, capacityTotal: 7,
        requests: [pending, { ...pending, id: 'r2', status: 'accepted' }] });
      state.assetAssignmentIds[type] = ['item', 'missing'];
      state.supplyContributionEntriesByAssetId['item'] = [entry];
      state.fallbackAssetCardsByType = { [type]: [{ ...card, details: '', sourceLink: '' }] };
      expect(builder.chatResourceMetrics(subEvent, type, state)).toMatchObject({
        accepted: type === 'Supplies' ? 2 : 1, pending: type === 'Supplies' ? 0 : 1, capacityMin: 0, capacityMax: 7
      });
      state.resourceMetricsByType = { [type]: { accepted: 5.5, pending: -1, capacityMin: 1, capacityMax: 8 } };
      expect(builder.withPersistedResourceMetrics(subEvent, state)).toMatchObject({
        [prefix + 'Accepted']: 5, [prefix + 'Pending']: 0, [prefix + 'CapacityMin']: 1, [prefix + 'CapacityMax']: 8
      });
    });

  it('prefers the owned card over its fallback while keeping other stored assignments', () => {
    const state = builder.createEmptyState(ref);
    const owned = asset({ id: 'car', capacityTotal: 3 });
    const extra = { ...asset({ id: 'van', capacityTotal: 6 }), details: 'Extra', sourceLink: '' };
    state.assetAssignmentIds.Transport = ['car', 'van'];
    state.fallbackAssetCardsByType = { Transport: [
      { ...owned, capacityTotal: 8, details: '', sourceLink: '' }, extra, { ...extra, type: 'Supplies' }
    ] };
    const metrics = builder.buildPersistedResourceMetrics(state, [owned]);
    expect(metrics.Transport?.capacityMax).toBe(9);
    expect(builder.subEventOccupancyRequestCount(owned, ' ', 'accepted')).toBe(0);
    expect(builder.assetRequestQuantity(request('r', 'alice', 'trip'))).toBe(1);
    expect(builder.assetRequestQuantity({ ...request('r', 'alice', 'trip'), booking: null })).toBe(1);
  });

  it('normalizes locations, partial timeframes and a range that spans midnight', () => {
    expect(builder.normalizeAssetRoutes('Accommodation', [' Paris ', 'Paris', 'Lyon'])).toEqual(['Paris']);
    expect(builder.normalizeAssetRoutes('Accommodation', undefined)).toEqual(['']);
    expect(builder.normalizeAssetRoutes('Supplies', ['Paris'])).toEqual([]);
    expect(builder.normalizeAssetRoutes('Transport', ['A', ' B ', 'A'])).toEqual(['A', 'B']);
    expect(builder.reportContextTimeframe({ subEvent: { startAt: ' 12:00 ' } })).toBe('12:00');
    expect(builder.reportContextTimeframe({ subEvent: { endAt: '14:00' } })).toBe('14:00');
    expect(builder.reportContextTimeframe({ subEvent: {} })).toBe('');
    const range = builder.defaultAssetExploreRange({ ...target(), startAt: '2030-01-01T23:15:00' });
    expect(range.endAtIso).toMatch(/^2030-01-02T01:15/);
  });
});

describe('resource request snapshots', () => {
  const builder = ActivityResourceBuilder;
  const booking = request('r1', 'user', 'trip');

  it('detaches nested bookings and routes from their source before editing', () => {
    const source = {
      ...asset({ requests: [booking, { ...booking, id: 'legacy', booking: null }] }),
      details: 'Details', sourceLink: ' https://example.org ', topics: ['travel'], routes: ['A', 'B']
    };
    const copy = builder.cloneFallbackAssetCardsByType({ Transport: [source] }).Transport![0];
    copy.routes!.push('C');
    copy.requests[0].booking!.acceptedPolicyIds!.push('cover');
    expect(copy.requests[1].booking).toBeNull();
    expect(source.routes).toEqual(['A', 'B']);
    expect(booking.booking?.acceptedPolicyIds).toEqual([]);
    expect(builder.assetRequestSyncSignature(copy.requests[0])).not.toBe(builder.assetRequestSyncSignature(booking));
    expect(builder.assetDetailText(copy)).toBe('Details');
    expect(builder.assetSourceLink(copy)).toBe('https://example.org');
  });

  it('counts valid settings as resource data, trims stops and normalizes capacity and quantity', () => {
    const state = builder.createEmptyState({ ownerId: 'trip', subEventId: 'stage-1', assetOwnerUserId: 'user' });
    const settings = { capacityMin: -1, capacityMax: 3.8, addedByUserId: ' user ', quantity: 1.8,
      routeEnabled: true, routes: [' A ', '', ' B'] };
    state.assetSettingsByType = builder.cloneAssetSettingsByType({ Transport: { ' car ': settings, ' ': settings } });
    expect(state.assetSettingsByType.Transport).toEqual({
      car: { capacityMin: 0, capacityMax: 3, addedByUserId: 'user', quantity: 1, routeEnabled: true, routes: ['A', 'B'] }
    });
    expect(builder.hasResourceData(state)).toBe(true);
    expect(builder.normalizeScope({ viewerState: state, visibleStates: [] }, state).visibleStates).toHaveLength(1);
    expect(builder.hasResourceData(builder.createEmptyState(state))).toBe(false);
  });

  it('only calculates missing metrics and preserves fields without a fallback', () => {
    const event = builder.runtimeResourceTarget({ ownerId: 'trip', subEventId: 'hike', name: 'Walk' })!;
    const state = builder.createEmptyState({ ownerId: 'trip', subEventId: 'hike', assetOwnerUserId: 'me' });
    event.carsPending = 4;
    state.resourceMetricsByType = { Supplies: { accepted: 5, pending: 0, capacityMin: 1, capacityMax: 10 } };
    expect(builder.withPersistedResourceMetrics(event, state)).toMatchObject({ carsPending: 4, suppliesAccepted: 5 });
    const derive = vi.fn(() => ({ joined: 1, pending: 2, capacityMin: 1, capacityMax: 4 }));
    expect(builder.withPersistedResourceMetrics(event, state, derive)).toMatchObject({
      carsPending: 2, accommodationAccepted: 1, suppliesAccepted: 5
    });
    expect(derive.mock.calls).toEqual([['Transport'], ['Accommodation']]);
    expect(event.carsPending).toBe(4);
  });

  it('detects an actual change in every capacity counter', () => {
    const subEvent = builder.runtimeResourceTarget({ ownerId: 'trip', subEventId: 'stage-1', name: 'Walk' })!;
    const metrics = { joined: 2, pending: 1, capacityMin: 1, capacityMax: 8 };
    builder.assignCapacityMetrics(subEvent, { cars: metrics, accommodation: metrics, supplies: metrics });
    expect(builder.capacityMetricsChanged(subEvent, { ...subEvent })).toBe(false);
    for (const prefix of ['cars', 'accommodation', 'supplies']) {
      for (const suffix of ['Accepted', 'Pending', 'CapacityMin', 'CapacityMax']) {
        expect(builder.capacityMetricsChanged(subEvent, { ...subEvent, [prefix + suffix]: 42 })).toBe(true);
      }
    }
  });
});

describe('partially populated resource records', () => {
  const builder = ActivityResourceBuilder;
  const ref = { ownerId: 'trip', subEventId: 'stage-1', assetOwnerUserId: 'alice' };
  const blank = builder.createEmptyState(ref);

  it('falls back to the requested scope when any persisted owner field is missing', () => {
    for (const key of Object.keys(ref)) {
      const partial = { ...blank, [key]: null };
      expect(builder.normalizeState(partial, ref)).toEqual(blank);
      expect(builder.normalizeState(partial)).toBeNull();
    }
    expect(builder.normalizeState(blank, ref)).not.toBe(blank);
    expect(builder.normalizeState(null, ref)).toEqual(blank);
    expect(builder.authorizationEventId('event:slot:start')).toBe('event');
    expect(builder.authorizationEventId('event', undefined)).toBe('event');
    expect(builder.runtimeResourceTarget({ ownerId: null, subEventId: 'main', name: '', runtimeKind: 'MAIN_EVENT' }))
      .toMatchObject({ name: 'Event', eventId: null });
  });

  it('uses the last owned card and falls back only to matching, otherwise unavailable assets', () => {
    const source = asset({ id: 'car', capacityTotal: 7 });
    const extra = { ...source, id: 'bus', details: '', sourceLink: '', capacityTotal: 5 };
    const state = { ...blank, assetAssignmentIds: { Transport: ['car', 'ghost', 'bus'] },
      fallbackAssetCardsByType: { Transport: [extra] } };
    const owned = [asset({ id: 'car', capacityTotal: 3 }), source];
    expect(builder.resolveAssignedAssetIds(state, 'Transport', owned)).toEqual(['car', 'bus']);
    expect(builder.resolveAssignedAssetIds(null, 'Transport', owned)).toEqual([]);
    expect(builder.buildPersistedResourceMetrics(state, owned).Transport?.capacityMax).toBe(12);
    expect(builder.resolveAssignedAssetSettings(null, 'Transport')).toEqual({});
  });

  it('drops empty contribution rows and defaults legacy route and metric fields', () => {
    const legacy = JSON.parse(JSON.stringify({
      ...blank,
      assetAssignmentIds: { Transport: [' car ', null, ''] },
      assetSettingsByType: { Transport: { car: { routes: ['  Stop ', null] }, bus: {} } },
      supplyContributionEntriesByAssetId: { water: [null, {}, { id: 'one', userId: 'a', quantity: 0 }] },
      resourceMetricsByType: { Transport: {} }
    }));
    const normalized = builder.normalizeState(legacy)!;
    expect(normalized.assetAssignmentIds.Transport).toEqual(['car']);
    expect(normalized.assetSettingsByType.Transport).toMatchObject({
      car: { routes: ['Stop'], routeEnabled: true, addedByUserId: '', quantity: 0, capacityMax: 0 },
      bus: { routes: [], routeEnabled: false }
    });
    expect(normalized.supplyContributionEntriesByAssetId).toEqual({});
    expect(normalized.resourceMetricsByType?.Transport).toEqual({ accepted: 0, pending: 0, capacityMin: 0, capacityMax: 0 });
  });

  it('treats missing inventory and quantities as zero when evaluating unassigned capacity', () => {
    const subEvent = builder.runtimeResourceTarget({ ...ref, name: 'Trip' })!;
    for (const type of ['Transport', 'Accommodation', 'Supplies'] as const) {
      expect(builder.chatResourceMetrics(subEvent, type, undefined)).toMatchObject({ accepted: 0, pending: 0 });
    }
    const card = asset({ type: 'Supplies', id: 'water' });
    const state = { ...blank, assetAssignmentIds: { Supplies: ['water'] },
      supplyContributionEntriesByAssetId: { water: [{ id: 'empty', quantity: 0, userId: 'alice', addedAtIso: '' }] } };
    const snapshot = { ...state, fallbackAssetCardsByType: { Supplies: [{ ...card, details: '', sourceLink: '' }] } };
    expect(builder.chatResourceMetrics(subEvent, 'Supplies', snapshot)).toMatchObject({ accepted: 0, capacityMax: 0 });
    expect(builder.buildPersistedResourceMetrics(state, [card]).Supplies).toEqual({
      accepted: 0, pending: 0, capacityMin: 0, capacityMax: 0
    });
  });

  it('compares both directions of slot bookings and handles an unbooked request', () => {
    const booked = request('r', 'user', 'trip:slot:2026-07-12');
    expect(builder.isSubEventScopedAssetRequest(booked, 'stage-1', 'trip')).toBe(true);
    expect(builder.isSubEventScopedAssetRequest(booked, 'stage-1', 'other')).toBe(false);
    const noStage = { ...booked, booking: { ...booked.booking, subEventId: '' } };
    expect(builder.isSubEventScopedAssetRequest(noStage, '', 'trip')).toBe(true);
    const group = request('r', 'user', 'trip:slot:2026-07-12:stage-1:group-A');
    expect(builder.isSubEventScopedAssetRequest(group, 'stage-1', 'trip')).toBe(false);
    expect(builder.isSubEventScopedAssetRequest(group, 'stage-1', 'trip:slot:2026-07-12:stage-1:group-B')).toBe(false);
    const manual = { ...booked, requestKind: 'manual' as const, id: 'manual:stage-1:water', booking: null };
    expect(builder.isSubEventManualAssignmentRequest({ requestKind: 'manual' } as AssetMemberRequestDTO, 'stage-1')).toBe(false);
    expect(builder.isSubEventScopedAssetRequest(manual, 'stage-1', 'trip')).toBe(false);
    expect(builder.isSubEventScopedAssetRequest(manual, 'stage-1')).toBe(true);
    const unbooked = { ...booked, userId: undefined, requestKind: undefined, booking: null };
    expect(builder.isSubEventScopedAssetRequest(unbooked, 'stage-1')).toBe(false);
    expect(builder.isSubEventScopedAssetRequest(booked, '', 'trip:slot:2026-07-12')).toBe(false);
    expect(JSON.parse(builder.assetRequestSyncSignature(unbooked))).toMatchObject({
      userId: '', requestKind: '', bookingQuantity: '', bookingAcceptedPolicyIds: []
    });
    expect(builder.assetDetailText({ description: ' Description ' })).toBe('Description');
    expect(builder.assetDetailText({})).toBe('');
    expect(builder.assetSourceLink({})).toBe('');
  });
});

describe('resource defaults and legacy payloads', () => {
  const builder = ActivityResourceBuilder;
  const ref = { ownerId: 'trip', subEventId: 'stage-1', assetOwnerUserId: 'alice' };

  it('rejects a stage reference without its asset owner', () => {
    expect(builder.normalizeRef({ ...ref, assetOwnerUserId: null })).toBeNull();
  });

  it('uses the supplied times as-is, with a two hour default when missing or invalid', () => {
    const startAt = '2030-07-12T12:00';
    const endAt = '2030-07-12T14:00';
    const subEvent = builder.runtimeResourceTarget({ ...ref, name: 'Walk', startAt, endAt })!;
    expect(builder.reportContextTimeframe({ subEvent })).toBe(startAt + ' - ' + endAt);
    expect(builder.defaultAssetExploreRange(subEvent)).toEqual({ startAtIso: startAt, endAtIso: endAt });
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(2030, 6, 12, 12, 0));
      const missing = JSON.parse('{"id":"stage-1"}');
      expect(builder.defaultAssetExploreRange(missing)).toEqual({ startAtIso: startAt, endAtIso: endAt });
      expect(builder.defaultAssetExploreRange({ ...missing, startAt: 'invalid' }).endAtIso).toBe(endAt);
    } finally {
      vi.useRealTimers();
    }
  });

  it('recognizes manual requests only for their own stage and removes them from occupancy', () => {
    const manual = { ...request('manual:stage-1:car', 'alice', 'trip'), requestKind: 'manual' as const };
    expect(builder.isSubEventManualAssignmentRequest(manual, 'stage-1')).toBe(true);
    expect(builder.isSubEventManualAssignmentRequest(manual, 'stage-2')).toBe(false);
    expect(builder.isSubEventManualAssignmentRequest(manual, '')).toBe(false);
    expect(builder.subEventOccupancyRequestCount(asset({ requests: [manual] }), 'stage-1', 'pending', 'trip')).toBe(0);
  });

  it('copies pricing, policies and missing collection defaults independently', () => {
    const policy = { id: 'terms', title: 'Terms', description: 'Details', required: true };
    const pending = request('r1', 'alice', 'trip');
    delete pending.booking!.acceptedPolicyIds;
    const source = { ...asset({ requests: [pending] }), details: 'Car', sourceLink: '', policies: [policy],
      pricing: PricingBuilder.createDefaultPricingConfig('asset') };
    const copy = builder.cloneFallbackAssetCardsByType({ Transport: [source] }).Transport![0];
    expect(copy).toMatchObject({ policies: [policy], routes: [], topics: [], requests: [{ booking: { acceptedPolicyIds: [] } }] });
    expect(copy.pricing).not.toBe(source.pricing);
    expect(copy.policies![0]).not.toBe(policy);
  });

  it('accepts a legacy payload with no contribution map, routes, title or owner', () => {
    const legacy = JSON.parse('{"runtimeStageId":null,"subEventId":"stage-1","assetAssignmentIds":{},"assetSettingsByType":{},"routes":[null," "]}');
    expect(builder.authorizationEventId(legacy.ownerId, legacy.runtimeStageId)).toBe('');
    expect(builder.runtimeResourceTarget(legacy)?.name).toBe('Sub Event');
    expect(builder.hasResourceData(legacy)).toBe(false);
    expect(builder.hasResourceData({ ...legacy, supplyContributionEntriesByAssetId: { water: null } })).toBe(false);
    expect(builder.buildPersistedResourceMetrics(legacy, []).Supplies?.accepted).toBe(0);
    expect(builder.cloneAssetSettingsByType({ Transport: {} })).toEqual({});
    expect(builder.normalizeAssetRoutes('Transport', legacy.routes)).toEqual(['']);
    expect(builder.normalizeAssetRoutes('Transport', undefined)).toEqual(['']);
    expect(builder.normalizeAssetRoutes('Accommodation', [...legacy.routes, ' One ', 'Two'])).toEqual(['One']);
  });

  it('resolves chat source aliases without counting duplicate assignments or hiding a real card', () => {
    const supply = (id: string, sourceAssetId: string | null) => ({
      ...asset({ type: 'Supplies', id, capacityTotal: 7 }), details: '', sourceLink: '', sourceAssetId
    });
    const first = supply('one', ' shared ');
    const second = supply('two', 'shared');
    const actual = supply('shared', null);
    const cards = [first, second];
    const state = { ...builder.createEmptyState(ref), assetAssignmentIds: { Supplies: ['one', 'shared'] },
      fallbackAssetCardsByType: { Supplies: cards } };
    const subEvent = builder.runtimeResourceTarget({ ...ref, name: 'Trip' })!;
    const aliases = builder.chatResourceMetrics(subEvent, 'Supplies', state);
    expect(aliases.cards?.get('shared')).toBe(first);
    expect(aliases).toMatchObject({ accepted: 0, pending: 0, capacityMax: 7 });
    cards.push(actual);
    const resolved = builder.chatResourceMetrics(subEvent, 'Supplies', state);
    expect(resolved.cards?.get('shared')).toBe(actual);
    expect(resolved.capacityMax).toBe(14);
  });
});
