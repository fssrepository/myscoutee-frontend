import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { RouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/route-delay.service';
import { ActivityResourceBuilder } from '../../../../base/builders/events/activity-resource.builder';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import type * as DTO from '../../../../contracts';
import { LocalActivityResourcesMapper } from '../../mappers/common/activity.mapper';
import { LocalAssetsRepository } from '../../repositories/assets/assets.repository';
import { ACTIVITY_RESOURCES_TABLE_NAME, type ActivityMemberRecord } from '../../entity/common/activity.entity';
import { LocalActivityMembersRepository } from '../../repositories/events/activity-members.repository';
import { WorkspaceNotificationsRepository } from '../../repositories/notifications/workspace-notifications.repository';
import { WorkspaceUsersRepository } from '../../repositories/accounts/workspace-users.repository';
import { LocalActivityResourcesRepository } from '../../repositories/events/activity-resources.repository';
import { LocalActivitySubEventStageRuntimeRepository } from '../../repositories/events/activity-sub-event-stage-runtime.repository';
import { LocalActivityResourcesService } from './activity-resources.service';

describe('Local event resources', () => {
  const ref = { ownerId: 'trip', subEventId: 'hike', assetOwnerUserId: 'driver' };
  const group = { ...ref, ownerId: 'trip:hike:blue' };
  const delay = vi.fn().mockResolvedValue(undefined);
  let service: LocalActivityResourcesService;
  let repo: LocalActivityResourcesRepository;

  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: [{ provide: RouteDelayService, useValue: { waitForRouteDelay: delay } }] });
    await TestBed.inject(WorkspaceLocalMemoryDb).resetStorage();
    service = TestBed.inject(LocalActivityResourcesService);
    repo = TestBed.inject(LocalActivityResourcesRepository);
    delay.mockClear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  function settings(addedByUserId: string) {
    return { addedByUserId, quantity: 1, capacityMin: 1, capacityMax: 4, routeEnabled: false, routes: [] };
  }

  function ride(owner = ref, id = 'van') {
    const state = ActivityResourceBuilder.createEmptyState(owner);
    state.assetAssignmentIds.Transport = [id];
    state.assetSettingsByType.Transport = { [id]: settings('pilot') };
    return state;
  }

  async function seed(state: DTO.ActivitySubEventResourceStateDTO) {
    await repo.replaceSubEventResourceRecord(LocalActivityResourcesMapper.toRecord(state));
  }

  it('distinguishes a missing owner from an empty scope and detaches visible state from edits', async () => {
    const invalid = { ...ref, ownerId: ' ' };
    expect(service.peekSubEventResourceState(invalid)).toBeNull();
    expect(service.peekSubEventResourceState(ref)).toBeNull();
    expect(await service.querySubEventResourceScope(invalid)).toBeNull();
    expect(await service.writeSubEventResourceState(ride(invalid))).toBeNull();
    const empty = await service.querySubEventResourceScope(ref);
    expect(empty?.viewerState).toMatchObject(ref);
    expect(empty?.visibleStates).toEqual([]);
    await seed(ride());
    await seed(ride({ ...ref, assetOwnerUserId: 'other' }, 'bus'));
    const snapshot = service.peekSubEventResourceState(ref);
    const scope = (await service.querySubEventResourceScope(ref))!;
    expect(scope.visibleStates.map(state => state.assetOwnerUserId).sort()).toEqual(['driver', 'other']);
    scope.viewerState.assetAssignmentIds.Transport!.pop();
    expect(scope.visibleStates.find(row => row.assetOwnerUserId === 'driver')?.assetAssignmentIds.Transport).toEqual(['van']);
    expect(service.peekSubEventResourceState(ref)).toEqual(snapshot);
    expect(delay).toHaveBeenCalledTimes(3);
  });

  it('finds an explicit manager without materializing the asset cards of every provider', async () => {
    await seed(ride());
    const bus = ride({ ...ref, assetOwnerUserId: 'other' }, 'bus');
    bus.assetSettingsByType = {};
    await seed(bus);
    const details = vi.spyOn(TestBed.inject(LocalAssetsRepository), 'peekAssetDetailForMembershipById');
    const read = (id: string) => service.peekAssignedAssetManagerUserId(' trip ', ' hike ', id);
    expect(read(' van ')).toBe('pilot');
    expect(read('bus')).toBe('other');
    expect(read('absent')).toBeNull();
    expect(read(' ')).toBeNull();
    expect(service.peekAssignedAssetManagerUserId('', 'hike', 'van')).toBeNull();
    expect(service.peekAssignedAssetManagerUserId('trip', '', 'van')).toBeNull();
    expect(details).not.toHaveBeenCalled();
  });

  it('moves an assignment once and prevents the former manager from removing it', async () => {
    await seed(ride());
    const move = (from: string, to: string) =>
      service.transferAssignedAssetManager('trip', 'hike', 'van', from, to);
    expect(await move('', 'next')).toBe(false);
    expect(await move('pilot', '')).toBe(false);
    expect(await move('pilot', 'pilot')).toBe(false);
    expect(await move('unknown', 'next')).toBe(false);
    expect(await move('pilot', ' next ')).toBe(true);
    expect(service.peekAssignedAssetManagerUserId('trip', 'hike', 'van')).toBe('next');
    expect(await service.removeAssignedAsset('trip', 'hike', 'van', 'pilot')).toBe(false);
    expect(await service.removeAssignedAsset('trip', 'hike', 'van', '')).toBe(false);
    expect(await service.removeAssignedAsset('trip', 'hike', 'van', 'next')).toBe(true);
    expect(service.peekSubEventResourceState(ref)).toBeNull();
    expect(await move('next', 'pilot')).toBe(false);
    expect(await service.removeAssignedAsset('trip', 'hike', 'van', 'next')).toBe(false);
    expect(delay).not.toHaveBeenCalled();
  });

  it('limits read receipts to an existing group, a named user and a supported resource type', async () => {
    const request = { ...group, userId: 'guest', resourceType: 'Transport' as const };
    const mark = (changes: Partial<DTO.ActivitySubEventResourceReadRequestDTO>) =>
      service.markResourceTypeRead({ ...request, ...changes });
    expect(await mark({ ownerId: ref.ownerId })).toBeNull();
    expect(await mark({ ownerId: '' })).toBeNull();
    expect(await mark({ subEventId: '' })).toBeNull();
    expect(await mark({ ownerId: 'trip:hike:' })).toBeNull();
    expect(await mark({ userId: '' })).toBeNull();
    expect(await mark({ resourceType: 'invalid' as never })).toBeNull();
    expect(await mark({})).toBeNull();
    await service.replaceSubEventResourceState(ride(group));
    const receipt = await mark({ userId: ' guest ' });
    expect(receipt).toMatchObject({ groupId: 'blue', ownerId: group.ownerId, subEventId: 'hike',
      userId: 'guest', resourceType: 'Transport', readAtIso: expect.any(String) });
    const runtime = TestBed.inject(LocalActivitySubEventStageRuntimeRepository).peekRecord(ref);
    expect(runtime?.groupResourceReadAtByUserId?.['blue']?.['guest']?.Transport).toBe(receipt?.readAtIso);
  });

  function roster(ownerType: 'event' | 'group', ownerId: string, rows: Record<string, ActivityMemberRecord['status']>) {
    const owner = { ownerType, ownerId };
    const ownerKey = `${ownerType}:${ownerId}`;
    TestBed.inject(LocalActivityMembersRepository).replaceRecordsByOwner(owner,
      Object.entries(rows).map(([userId, status]) =>
        ({ ...owner, ownerKey, id: `${ownerKey}:${userId}`, userId, status } as ActivityMemberRecord)));
  }

  const entry = (id: string, userId: string, quantity = 2, addedAtIso = '2026-01-02T18:00:00Z') =>
    ({ id, userId, quantity, addedAtIso });

  function supplies(owner = ref) {
    const state = ActivityResourceBuilder.createEmptyState(owner);
    state.assetAssignmentIds.Supplies = ['tea'];
    state.assetSettingsByType.Supplies = { tea: settings('driver') };
    state.supplyContributionEntriesByAssetId['tea'] = [entry('one', 'driver')];
    return state;
  }

  it.each(['pending', 'removed', 'deleted'] as const)('does not send room updates to another group when the only member is %s', async status => {
    roster('event', 'random-room:' + group.ownerId, { guest: status });
    roster('group', group.ownerId, { unrelated: 'accepted' });
    const append = vi.spyOn(TestBed.inject(WorkspaceNotificationsRepository), 'append');
    await service.writeSubEventResourceState(supplies(group));
    expect(append).not.toHaveBeenCalled();
  });

  it('handles an implicit manager and hands shared supplies to the oldest remaining contributor', async () => {
    const state = supplies();
    state.assetAssignmentIds.Transport = ['van', 'bus'];
    state.assetSettingsByType.Transport = { van: settings(''), bus: settings('pilot') };
    state.assetSettingsByType.Supplies!['water'] = settings('driver');
    state.supplyContributionEntriesByAssetId['tea'].push(entry('two', 'z'), entry('three', 'a'), entry('four', 'x', 1, ''));
    state.supplyContributionEntriesByAssetId['rice'] = [entry('five', 'guest', 5)];
    await seed(state);
    await seed(ride({ ...ref, ownerId: 'trip2' }));
    const remove = (event: string, member: string) => service.removeManagedResourcesForRemovedEventMember(event, member, 'admin');
    await remove(' ', 'driver');
    await remove('trip', ' ');
    await remove('trip', 'stranger');
    expect(service.peekSubEventResourceState(ref)?.assetAssignmentIds.Transport).toHaveLength(2);
    await remove(' trip ', ' driver ');
    const updated = service.peekSubEventResourceState(ref)!;
    expect(updated.assetAssignmentIds.Transport).toEqual(['bus']);
    expect(updated.assetSettingsByType.Supplies).toEqual({
      tea: { ...settings('a') },
      rice: { ...settings('guest'), capacityMin: 0, capacityMax: 5, quantity: 5 }
    });
    expect(updated.assetAssignmentIds.Supplies).toEqual(['tea', 'rice']);
    expect(updated.supplyContributionEntriesByAssetId['tea']).toHaveLength(3);
    await remove('trip', 'guest');
    expect(service.peekSubEventResourceState(ref)?.assetAssignmentIds.Supplies).toEqual(['tea']);
    expect(service.peekSubEventResourceState({ ...ref, ownerId: 'trip2' })).toBeTruthy();
  });

  it('only enriches the requested page, retaining contributions from a missing profile', async () => {
    const state = supplies();
    state.supplyContributionEntriesByAssetId['tea'].push(entry('two', 'gone', 1, '2026-02-05'), entry('old', 'older', 1, '2024-01-02'));
    await seed(state);
    const profile = { name: 'Jean', age: 48, city: 'Rome', initials: 'J', gender: 'male' };
    const get = vi.spyOn(TestBed.inject(WorkspaceUsersRepository), 'queryUserById')
      .mockImplementation(id => id === 'driver' ? profile as DTO.UserDto : null);
    const page = await service.querySupplyContributionPage(ref, 'tea', 0, 2);
    expect(page.total).toBe(3);
    expect(page.items).toMatchObject([{ id: 'two', name: undefined }, { id: 'one', ...profile }]);
    expect(get.mock.calls).toEqual([['gone'], ['driver']]);
  });

  it('only removes explicit assignments and preserves other supplies', async () => {
    const state = supplies();
    state.assetAssignmentIds.Supplies!.push('rice');
    state.assetSettingsByType.Supplies!['unassigned'] = settings('helper');
    await seed(state);
    const remove = (assetId: string, userId: string) => service.removeSubEventResourceAssignment({ ...ref, assetId, userId });
    expect(service.peekAssignedAssetManagerUserId('trip', 'hike', 'unassigned')).toBe('helper');
    expect(await remove('unassigned', 'helper')).toBeNull();
    expect(await remove(' ', 'driver')).toBeNull();
    expect(await remove('tea', ' ')).toBeNull();
    expect(await remove('rice', 'driver')).toBeNull();
    expect(await remove('tea', 'other')).toBeNull();
    const saved = await remove(' tea ', ' driver ');
    expect(saved?.assetAssignmentIds.Supplies).toEqual(['rice']);
    expect(saved?.assetSettingsByType.Supplies?.['tea']).toBeUndefined();
    expect(saved?.supplyContributionEntriesByAssetId).toEqual({});
    expect(delay).toHaveBeenCalledTimes(1);
  });

  it('updates only the changed group counters and clears stale receipts except for the actor', async () => {
    const runtime = TestBed.inject(LocalActivitySubEventStageRuntimeRepository);
    const state = supplies(group);
    const write = () => service.writeSubEventResourceState(state, undefined, 'driver');
    const read = () => runtime.peekRecord(ref)?.groupResourceReadAtByUserId['blue'];
    const first = await write();
    expect(first?.resourceMetricsByType?.Supplies?.accepted).toBe(2);
    expect(read()?.['driver']?.Supplies).toBeTruthy();
    await service.markResourceTypeRead({ ...group, userId: 'guest', resourceType: 'Supplies' });
    await service.markResourceTypeRead({ ...group, userId: 'guest', resourceType: 'Transport' });
    const readAt = read()?.['guest']?.Supplies;
    expect(readAt).toBeTruthy();
    await write();
    expect(read()?.['guest']?.Supplies).toBe(readAt);
    state.supplyContributionEntriesByAssetId['tea'].push(entry('another', 'guest'));
    const replace = vi.spyOn(runtime, 'replaceRecord');
    expect((await write())?.resourceMetricsByType?.Supplies?.accepted).toBe(4);
    expect(replace).toHaveBeenCalledTimes(1);
    expect(read()?.['guest']?.Supplies).toBeUndefined();
    expect(read()?.['guest']?.Transport).toBeTruthy();
    expect(read()?.['driver']?.Supplies).toBeTruthy();
    await service.writeSubEventResourceState(ActivityResourceBuilder.createEmptyState(group));
    expect(runtime.peekRecord(ref)?.groupResourceMetricsByAssetOwnerId).toEqual({});
  });

  it('notifies accepted participants once on each change and ignores retries', async () => {
    roster('event', 'trip', { actor: 'accepted', guest: 'accepted', wait: 'pending', ' ': 'accepted' });
    const append = vi.spyOn(TestBed.inject(WorkspaceNotificationsRepository), 'append');
    const members = vi.spyOn(TestBed.inject(LocalActivityMembersRepository), 'peekRecordsByOwner');
    const state = supplies();
    const save = () => service.writeSubEventResourceState(state, undefined, 'actor');
    await save();
    await save();
    expect(members).toHaveBeenCalledTimes(1);
    state.supplyContributionEntriesByAssetId['tea'] = [entry('new', 'guest', 5)];
    await save();
    expect(append.mock.calls.flatMap(([rows]) => rows)).toMatchObject([
      { recipientUserId: 'guest', kind: 'event-supplies-open', senderUserId: 'actor', sourceId: 'trip' },
      { recipientUserId: 'guest', kind: 'event-supplies-contribution-added', payload: { contributionEntryId: 'one', contributorUserId: 'driver' } },
      { recipientUserId: 'guest', kind: 'event-supplies-contribution-added', message: '5 added · Supplies' },
      { recipientUserId: 'guest', kind: 'event-supplies-contribution-removed', message: '2 removed · Supplies' }
    ]);
  });

  it('uses the live capacity before stored cards and reads only the assigned assets', async () => {
    const assets = TestBed.inject(LocalAssetsRepository);
    const all = vi.spyOn(assets, 'peekOwnedAssetsByUser');
    const card = (id: string, capacityTotal: number) =>
      ({ id, type: 'Transport', requests: [], capacityTotal } as unknown as DTO.AssetDetailDTO);
    const byId = vi.spyOn(assets, 'peekOwnedAssetById').mockImplementation((_user, id) =>
      id === 'van' ? card(id, 7) as unknown as DTO.AssetDTO : null);
    vi.spyOn(assets, 'peekAssetForMembershipById').mockImplementation(id =>
      id === 'van' ? card(id, 7) as unknown as DTO.AssetDTO : null);
    vi.spyOn(assets, 'peekAssetDetailForMembershipById').mockImplementation(id => id === 'van' ? card(id, 7) : null);
    const state = ride();
    state.assetSettingsByType = {};
    state.assetAssignmentIds.Transport = ['van', 'bus', 'unknown'];
    state.fallbackAssetCardsByType = { Transport: [card('van', 3), card('bus', 4)] };
    await seed(ride({ ...ref, assetOwnerUserId: 'other' }));
    const saved = await service.writeSubEventResourceState(state);
    expect(saved?.resourceMetricsByType?.Transport).toMatchObject({ capacityMin: 1, capacityMax: 11 });
    expect(all).not.toHaveBeenCalled();
    expect(byId.mock.calls.map(([, id]) => id)).toEqual(['van', 'bus', 'unknown']);
    expect((await service.querySubEventResourceScope(ref))?.viewerState.fallbackAssetCardsByType?.Transport)
      .toMatchObject([{ id: 'van', capacityTotal: 7 }, { id: 'bus', capacityTotal: 4 }]);
  });

  it('routes removals to group members, the provider and active bookings for this stage only', async () => {
    roster('group', 'blue', { guest: 'accepted', pending: 'pending' });
    const append = vi.spyOn(TestBed.inject(WorkspaceNotificationsRepository), 'append');
    const booking = (userId: string, status: string, eventId: string, subEventId = 'hike') =>
      ({ userId, status, booking: { eventId, subEventId } });
    vi.spyOn(TestBed.inject(LocalAssetsRepository), 'peekAssetDetailForMembershipById').mockReturnValue({
      id: 'tea', type: 'Supplies', title: '  ', requests: [
        booking('accepted', 'accepted', group.ownerId), booking('pending', 'pending', 'trip'),
        booking('guest', 'accepted', 'trip'), booking('wrong', 'accepted', 'trip', 'dinner'),
        booking('elsewhere', 'accepted', 'other'), booking('rejected', 'rejected', 'trip'),
        {}, { status: 'pending' }, { status: 'accepted', booking: { eventId: 'trip', subEventId: 'hike' } }
      ]
    } as unknown as DTO.AssetDetailDTO);
    await service.writeSubEventResourceState(supplies(group), undefined, ' ');
    await service.writeSubEventResourceState(ActivityResourceBuilder.createEmptyState(group), undefined, ' ');
    const rows = append.mock.calls.flatMap(([items]) => items);
    expect(rows.slice(0, 3)).toMatchObject([
      { recipientUserId: 'guest', message: 'Contributions open · Supplies', senderUserId: null },
      { recipientUserId: 'guest', message: '2 added · Supplies', senderUserId: null },
      { recipientUserId: 'guest', message: '2 removed · Supplies', senderUserId: null }
    ]);
    const ended = rows.filter(row => row.kind === 'event-asset-assignment-removed');
    expect(ended.map(row => row.recipientUserId).sort()).toEqual(['accepted', 'driver', 'guest', 'pending']);
    expect(ended[0]).toMatchObject({ message: 'Assignment ended · Asset', sourceId: 'trip', senderUserId: null });
  });

  it('ignores a damaged provider reference on restore, lookup, cleanup and count aggregation', async () => {
    const record = LocalActivityResourcesMapper.toRecord(ride());
    record.assetOwnerUserId = ' ';
    TestBed.inject(WorkspaceLocalMemoryDb).write(state => ({ ...state, [ACTIVITY_RESOURCES_TABLE_NAME]: {
      ids: [record.id], byId: { [record.id]: record }, idsByOwnerKey: {}
    } }));
    expect((await service.querySubEventResourceScope(ref))?.visibleStates).toEqual([]);
    expect(service.peekAssignedAssetManagerUserId('trip', 'hike', 'van')).toBeNull();
    await service.removeManagedResourcesForRemovedEventMember('trip', 'pilot', 'actor');
    const saved = await service.writeSubEventResourceState(supplies());
    expect(saved?.resourceMetricsByType?.Transport?.capacityMax).toBe(0);
  });

  it('stops before side effects on abort or a rejected replacement', async () => {
    const append = vi.spyOn(TestBed.inject(WorkspaceNotificationsRepository), 'append');
    const flush = vi.spyOn(repo, 'flushToIndexedDb');
    const save = vi.spyOn(repo, 'replaceSubEventResourceRecord').mockResolvedValue(null);
    await expect(service.writeSubEventResourceState(supplies(), AbortSignal.abort())).rejects.toMatchObject({ name: 'AbortError' });
    expect(save).not.toHaveBeenCalled();
    expect(await service.writeSubEventResourceState(supplies())).toBeNull();
    expect(append).not.toHaveBeenCalled();
    expect(flush).not.toHaveBeenCalled();
  });
});
