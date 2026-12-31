import { TestBed } from '@angular/core/testing';
import { GroupWorkspaceContextService } from '../../../../core/base/services/groups/group-workspace-context.service';
import { describe, expect, it, vi } from 'vitest';

import { ActivityStore } from './activity.store';
import { EventSubeventsPopupStore } from '../event/event-subevents-popup.store';
import {
  SubEventResourcePopupStore,
  type ResourcePopupContext
} from '../event/sub-event-resource-popup.store';

describe('activity runtime counter signals', () => {
  it('emits signed parent activity deltas with a monotonic revision', () => {
    vi.spyOn(Date, 'now').mockReturnValue(100);
    const store = new ActivityStore(new GroupWorkspaceContextService());

    store.emitActivityEventRuntimeSync({
      eventId: 'event-1',
      subEventId: 'stage-1',
      activityDelta: 2,
      source: 'groups'
    });
    const first = store.activityEventRuntimeSync();

    store.emitActivityEventRuntimeSync({
      eventId: 'event-1',
      subEventId: 'stage-1',
      activityDelta: -1,
      source: 'members'
    });
    const second = store.activityEventRuntimeSync();

    expect(first).toMatchObject({
      eventId: 'event-1',
      subEventId: 'stage-1',
      activityDelta: 2,
      source: 'groups'
    });
    expect(second).toMatchObject({
      eventId: 'event-1',
      subEventId: 'stage-1',
      activityDelta: -1,
      source: 'members'
    });
    expect(second?.updatedMs).toBeGreaterThan(first?.updatedMs ?? 0);
    vi.restoreAllMocks();
  });

  it('keeps member and resource revisions monotonic for same-millisecond writes', () => {
    vi.spyOn(Date, 'now').mockReturnValue(150);
    const store = new ActivityStore(new GroupWorkspaceContextService());

    store.emitActivityMembersSync({
      id: 'event-1:stage-1:group-1',
      acceptedMembers: 2,
      pendingMembers: 1,
      capacityTotal: 5
    });
    const firstMembersRevision = store.activityMembersSync()?.updatedMs ?? 0;
    store.emitActivityMembersSync({
      id: 'event-1',
      acceptedMembers: 2,
      pendingMembers: 3,
      capacityTotal: 5
    });

    store.emitActivityResourceSync({
      ownerId: 'event-1:stage-1:group-1',
      subEventId: 'stage-1',
      assetOwnerUserId: 'user-1'
    });
    const firstResourceRevision = store.activityResourceSync()?.updatedMs ?? 0;
    store.emitActivityResourceSync({
      ownerId: 'event-1:stage-1:group-1',
      subEventId: 'stage-1',
      assetOwnerUserId: 'user-1'
    });

    expect(store.activityMembersSync()?.updatedMs).toBeGreaterThan(firstMembersRevision);
    expect(store.activityMembersSyncByOwnerId()['event-1:stage-1:group-1']?.pendingMembers).toBe(1);
    expect(store.activityMembersSyncByOwnerId()['event-1']?.pendingMembers).toBe(3);
    expect(store.activityResourceSync()?.updatedMs).toBeGreaterThan(firstResourceRevision);
    vi.restoreAllMocks();
  });

  it('emits the successful resource-member save delta without recounting members', () => {
    vi.spyOn(Date, 'now').mockReturnValue(175);
    const store = new ActivityStore(new GroupWorkspaceContextService());

    store.emitActivityResourceMemberDeltaSync({
      ownerId: 'event-1',
      subEventId: 'subevent-1',
      assetId: 'asset-1',
      resourceType: 'Transport',
      pendingMemberDelta: 1
    });
    const first = store.activityResourceMemberDeltaSync();
    store.emitActivityResourceMemberDeltaSync({
      ownerId: 'slot-1',
      subEventId: 'subevent-2',
      assetId: 'asset-2',
      resourceType: 'Accommodation',
      pendingMemberDelta: 2
    });

    expect(first).toMatchObject({
      ownerId: 'event-1',
      subEventId: 'subevent-1',
      assetId: 'asset-1',
      resourceType: 'Transport',
      pendingMemberDelta: 1
    });
    expect(store.activityResourceMemberDeltaSync()).toMatchObject({
      ownerId: 'slot-1',
      subEventId: 'subevent-2',
      assetId: 'asset-2',
      resourceType: 'Accommodation',
      pendingMemberDelta: 2
    });
    expect(store.activityResourceMemberDeltaSync()?.updatedMs).toBeGreaterThan(first?.updatedMs ?? 0);
    vi.restoreAllMocks();
  });

  it('broadcasts every removed resource metric in one authoritative signal', () => {
    const store = new ActivityStore(new GroupWorkspaceContextService());

    store.emitActivityResourceMemberDeltaSync({
      ownerId: 'event-1',
      subEventId: 'subevent-1',
      assetId: 'asset-1',
      resourceType: 'Transport',
      acceptedMemberDelta: -1,
      pendingMemberDelta: -2,
      capacityMinDelta: -1,
      capacityMaxDelta: -4,
      resourceAssignmentRemoved: true
    });

    expect(store.activityResourceMemberDeltaSync()).toMatchObject({
      ownerId: 'event-1',
      subEventId: 'subevent-1',
      assetId: 'asset-1',
      resourceType: 'Transport',
      acceptedMemberDelta: -1,
      pendingMemberDelta: -2,
      capacityMinDelta: -1,
      capacityMaxDelta: -4,
      resourceAssignmentRemoved: true
    });
  });

  it('carries a lean member status transition with its signed counter deltas', () => {
    const store = new ActivityStore(new GroupWorkspaceContextService());

    store.emitActivityMembersSync({
      id: 'asset-1',
      eventId: 'event-1',
      subEventId: 'subevent-1',
      acceptedMembers: 1,
      pendingMembers: 0,
      capacityTotal: 4,
      acceptedMemberDelta: 0,
      pendingMemberDelta: -1,
      memberStatusChange: {
        assetId: 'asset-1',
        eventId: 'event-1',
        subEventId: 'subevent-1',
        userId: 'viewer',
        previousStatus: 'pending',
        status: 'deleted',
        acceptedMemberDelta: 0,
        pendingMemberDelta: -1
      }
    });

    expect(store.activityMembersSyncByOwnerId()['asset-1']).toMatchObject({
      eventId: 'event-1',
      subEventId: 'subevent-1',
      pendingMembers: 0,
      pendingMemberDelta: -1,
      memberStatusChange: {
        previousStatus: 'pending',
        status: 'deleted',
        pendingMemberDelta: -1
      }
    });
  });

  it('retains the authoritative assignment-removal result with the canonical zero-member snapshot', () => {
    const store = new ActivityStore(new GroupWorkspaceContextService());

    store.emitActivityMembersSync({
      id: 'asset-1',
      eventId: 'event-1',
      subEventId: 'subevent-1',
      acceptedMembers: 0,
      pendingMembers: 0,
      capacityTotal: 3,
      acceptedMemberDelta: -1,
      pendingMemberDelta: 0,
      resourceAssignmentRemoved: true,
      memberStatusChange: {
        assetId: 'asset-1',
        eventId: 'event-1',
        subEventId: 'subevent-1',
        userId: 'viewer',
        previousStatus: 'accepted',
        status: 'deleted',
        acceptedMemberDelta: -1,
        pendingMemberDelta: 0,
        resourceAssignmentRemoved: true
      }
    });

    expect(store.activityMembersSyncByOwnerId()['asset-1']).toMatchObject({
      acceptedMembers: 0,
      pendingMembers: 0,
      resourceAssignmentRemoved: true,
      memberStatusChange: {
        previousStatus: 'accepted',
        status: 'deleted',
        resourceAssignmentRemoved: true
      }
    });
  });

  it('caches resource member transitions without broadcasting a member-popup sync', () => {
    const store = new ActivityStore(new GroupWorkspaceContextService());
    const pendingLeave = {
      assetId: 'asset-1',
      eventId: 'event-1',
      subEventId: 'subevent-1',
      userId: 'viewer',
      previousStatus: 'pending' as const,
      status: 'deleted' as const,
      acceptedMemberDelta: 0,
      pendingMemberDelta: -1
    };

    const first = store.cacheActivityMemberStatusChange(pendingLeave, {
      acceptedMembers: 1,
      pendingMembers: 1,
      capacityTotal: 4
    });
    const duplicate = store.cacheActivityMemberStatusChange(pendingLeave, {
      acceptedMembers: 1,
      pendingMembers: 1,
      capacityTotal: 4
    });
    store.cacheActivityMemberStatusChange({
      ...pendingLeave,
      previousStatus: null,
      status: 'pending',
      pendingMemberDelta: 1
    }, {
      acceptedMembers: 1,
      pendingMembers: 1,
      capacityTotal: 4
    });

    expect(store.activityMembersSync()).toBeNull();
    expect(first).not.toBeNull();
    expect(duplicate).toBeNull();
    expect(store.activityMembersSyncByOwnerId()['asset-1']).toMatchObject({
      acceptedMembers: 1,
      pendingMembers: 1,
      memberStatusChange: {
        previousStatus: null,
        status: 'pending',
        pendingMemberDelta: 1
      }
    });
  });

  it('replaces a stale resource-member transition count with a canonical member snapshot', () => {
    const store = new ActivityStore(new GroupWorkspaceContextService());

    store.cacheActivityMemberStatusChange({
      assetId: 'asset-1',
      eventId: 'event-1',
      subEventId: 'subevent-1',
      userId: 'joining-user',
      previousStatus: null,
      status: 'pending',
      acceptedMemberDelta: 0,
      pendingMemberDelta: 1
    }, {
      acceptedMembers: 1,
      pendingMembers: 1,
      capacityTotal: 4
    });

    expect(store.activityMembersSyncByOwnerId()['asset-1']?.pendingMembers).toBe(2);

    store.emitActivityMembersSync({
      id: 'asset-1',
      eventId: 'event-1',
      subEventId: 'subevent-1',
      acceptedMembers: 1,
      pendingMembers: 1,
      capacityTotal: 4
    });

    expect(store.activityMembersSyncByOwnerId()['asset-1']).toMatchObject({
      acceptedMembers: 1,
      pendingMembers: 1,
      capacityTotal: 4
    });
    expect(store.activityMembersSyncByOwnerId()['asset-1']?.memberStatusChange).toBeUndefined();
  });

  it('applies identical pending deltas from distinct borrow requests', () => {
    const store = new ActivityStore(new GroupWorkspaceContextService());
    const first = store.cacheActivityMemberStatusChange({
      assetId: 'asset-1',
      requestId: 'borrow-1',
      eventId: 'event-1',
      subEventId: 'subevent-1',
      userId: 'viewer',
      previousStatus: null,
      status: 'pending',
      acceptedMemberDelta: 0,
      pendingMemberDelta: 1
    }, {
      acceptedMembers: 0,
      pendingMembers: 0,
      capacityTotal: 4
    });
    const second = store.cacheActivityMemberStatusChange({
      assetId: 'asset-1',
      requestId: 'borrow-2',
      eventId: 'event-1',
      subEventId: 'subevent-1',
      userId: 'viewer',
      previousStatus: null,
      status: 'pending',
      acceptedMemberDelta: 0,
      pendingMemberDelta: 1
    }, {
      acceptedMembers: 0,
      pendingMembers: 0,
      capacityTotal: 4
    });

    expect(first).not.toBeNull();
    expect(second).not.toBeNull();
    expect(store.activityMembersSyncByOwnerId()['asset-1']?.pendingMembers).toBe(2);
  });

  it('exposes a published resource activity delta to its parent exactly once', () => {
    const store = TestBed.runInInjectionContext(() => new SubEventResourcePopupStore());
    const context = {
      ownerId: 'event-1',
      subEvent: {
        id: 'subevent-1',
        carsAccepted: 2,
        carsPending: 3,
        carsCapacityMin: 0,
        carsCapacityMax: 8
      }
    } as ResourcePopupContext;

    store.publishSubEventResourceMetrics(context, { activityDelta: 1 });

    expect(store.subEventResourceMetricsUpdate()).toMatchObject({
      ownerId: 'event-1',
      subEventId: 'subevent-1',
      activityDelta: 1,
      subEvent: {
        carsAccepted: 2,
        carsPending: 3,
        carsCapacityMax: 8
      }
    });
    expect(store.consumeSubEventResourceActivityDelta(1)).toBe(true);
    expect(store.consumeSubEventResourceActivityDelta(1)).toBe(false);

    store.publishSubEventResourceMetrics(context, { activityDelta: -1 });

    expect(store.consumeSubEventResourceActivityDelta(2)).toBe(true);
    expect(store.consumeSubEventResourceActivityDelta(2)).toBe(false);
  });

  it('propagates the stage pending delta separately from its current value', () => {
    vi.spyOn(Date, 'now').mockReturnValue(200);
    const store = TestBed.runInInjectionContext(() => new EventSubeventsPopupStore());

    store.emitEventTournamentGroupsUpdate({
      eventId: 'event-1',
      stageId: 'stage-1',
      groupsCount: 4,
      groupsPending: 3,
      groupsPendingDelta: 1
    });

    expect(store.eventTournamentGroupsUpdate()).toMatchObject({
      eventId: 'event-1',
      stageId: 'stage-1',
      groupsCount: 4,
      groupsPending: 3,
      groupsPendingDelta: 1
    });
    vi.restoreAllMocks();
  });

  it('replaces and discards the full event sub-event definition draft with monotonic revisions', () => {
    vi.spyOn(Date, 'now').mockReturnValue(300);
    const store = TestBed.runInInjectionContext(() => new EventSubeventsPopupStore());

    store.emitEventSubeventsDefinitionDraftPreview({
      eventId: 'event-1',
      mode: 'Tournament',
      startAtIso: '2026-09-01T10:00:00Z',
      endAtIso: '2026-09-01T12:00:00Z',
      definitions: [{
        id: 'stage-1',
        name: 'Qualifier',
        description: 'Opening stage',
        timing: 'After',
        offsetMinutes: 0,
        durationMinutes: 60,
        optional: false,
        capacityMin: 2,
        capacityMax: 8
      }]
    });

    expect(store.eventSubeventsDefinitionDraftUpdate()).toMatchObject({
      updatedMs: 300,
      action: 'preview',
      eventId: 'event-1',
      mode: 'Tournament',
      definitions: [{ id: 'stage-1', name: 'Qualifier' }]
    });

    store.emitEventSubeventsDefinitionDraftPreview({
      eventId: 'event-1',
      mode: 'Tournament',
      definitions: []
    });

    expect(store.eventSubeventsDefinitionDraftUpdate()).toMatchObject({
      updatedMs: 301,
      action: 'preview',
      eventId: 'event-1',
      definitions: []
    });

    store.discardEventSubeventsDefinitionDraft('event-1');

    expect(store.eventSubeventsDefinitionDraftUpdate()).toMatchObject({
      updatedMs: 302,
      action: 'discard',
      eventId: 'event-1',
      definitions: []
    });
    vi.restoreAllMocks();
  });

  it('keeps event-save sub-event reload requests durable and monotonic', () => {
    const store = TestBed.runInInjectionContext(() => new EventSubeventsPopupStore());

    store.requestEventSubeventsReload('event-1');
    const first = store.eventSubeventsReloadRequest();
    store.requestEventSubeventsReload('event-1');

    expect(first).toEqual({
      revision: 1,
      eventId: 'event-1',
      source: 'event-save'
    });
    expect(store.eventSubeventsReloadRequest()).toEqual({
      revision: 2,
      eventId: 'event-1',
      source: 'event-save'
    });
  });

  it('preserves event member counters for the sub-event header converter', () => {
    const store = TestBed.runInInjectionContext(() => new EventSubeventsPopupStore());

    store.openEventSubeventsListPopup({
      eventId: 'event-1',
      acceptedMembers: 7,
      pendingMembers: 2,
      capacityTotal: 20
    });

    expect(store.eventSubeventsListPopup()).toMatchObject({
      eventId: 'event-1',
      acceptedMembers: 7,
      pendingMembers: 2,
      capacityTotal: 20
    });
  });
  it('keeps prior totals for a cache write followed by its broadcast and detects mixed batches', () => {
    const store = new ActivityStore(new GroupWorkspaceContextService());
    const counts = { acceptedMembers: 2, pendingMembers: 0, capacityTotal: 4 };
    const change = {
      assetId: 'bus', eventId: 'event', subEventId: 'stage', userId: 'guest',
      previousStatus: 'deleted' as const, status: 'pending' as const,
      acceptedMemberDelta: 0, pendingMemberDelta: 1
    };
    store.emitActivityMembersSync({ id: 'bus', ...counts });
    const first = store.memberChanges();
    const cached = store.cacheActivityMemberStatusChange(change, counts);
    expect(cached?.pendingMembers).toBe(1);
    store.emitActivityMembersSync({
      id: 'bus', ...counts, pendingMembers: 1, checkoutResultState: 'pending',
      currentUserMembershipStatus: 'pending', full: true, memberStatusChange: change
    });
    const latest = store.memberChanges();
    expect(latest.since).toBeLessThanOrEqual(first.revision);
    expect(first.byOwner['bus'].pendingMembers).toBe(0);
    expect(latest.byOwner['bus']).toMatchObject({
      pendingMembers: 1, full: true, currentUserMembershipStatus: 'pending', checkoutResultState: 'pending'
    });
    store.emitActivityMembersSync({ id: 'van', ...counts });
    store.emitActivityMembersSync({ id: 'bus', ...counts, viewerMembershipRemoved: true });
    expect(store.memberChanges().since).toBeGreaterThan(latest.revision);
    expect(store.activityMembersSync()?.viewerMembershipRemoved).toBe(true);
    expect(store.resourceAssignmentRevision()).toBe(0);
    expect(store.cacheActivityMemberStatusChange({ ...change, assetId: ' ' }, counts)).toBeNull();
  });

  it('distinguishes a capacity reopening from a sync with no fullness information', () => {
    const store = new ActivityStore(new GroupWorkspaceContextService());
    const counts = { id: 'trip', acceptedMembers: 2, pendingMembers: 0, capacityTotal: 4 };
    store.emitActivityMembersSync({ ...counts, full: false });
    expect(store.activityMembersSync()?.full).toBe(false);
    store.emitActivityMembersSync(counts);
    expect(store.activityMembersSync()?.full).toBeUndefined();
  });

  it('does not publish unscoped writes or empty resource deltas', () => {
    const store = new ActivityStore(new GroupWorkspaceContextService());
    store.emitActivityMembersSync({ id: ' ', acceptedMembers: 1, pendingMembers: 1, capacityTotal: 2 });
    store.emitActivityResourceSync({ ownerId: 'event', subEventId: 'stage', assetOwnerUserId: ' ' });
    store.emitActivityResourceMemberDeltaSync({
      ownerId: 'event', subEventId: 'stage', assetId: 'bus', resourceType: 'Transport', pendingMemberDelta: 0
    });
    store.emitActivityEventRuntimeSync({ eventId: 'event', subEventId: ' ', source: 'members', activityDelta: 1 });
    expect(store.activityMembersSync()).toBeNull();
    expect(store.activityResourceSync()).toBeNull();
    expect(store.activityResourceMemberDeltaSync()).toBeNull();
    expect(store.activityEventRuntimeSync()).toBeNull();
  });

  it('normalizes chat card counters and retains the last valid metric scope', () => {
    const store = new ActivityStore(new GroupWorkspaceContextService());
    const bucket = { accepted: 1.8, pending: -1, capacityMin: 4, capacityMax: 3 };
    store.emitActivityChatMetricBucketPatch({ identity: ' stage ', bucketType: 'transport', bucket });
    store.emitActivityChatMetricBucketPatch({ identity: ' ', bucketType: 'members', bucket });
    expect(store.activityChatMetricBucketPatch()).toMatchObject({
      identity: 'stage', bucketType: 'transport', bucket: { accepted: 1, pending: 0, capacityMin: 4, capacityMax: 4 }
    });
  });
  it('invalidates an assignment on removal, then restores it on the next canonical snapshot', () => {
    const store = new ActivityStore(new GroupWorkspaceContextService());
    const counts = { acceptedMembers: 1, pendingMembers: 0, capacityTotal: 2 };
    const change = {
      assetId: 'bus', eventId: 'event', subEventId: 'stage', userId: 'driver',
      previousStatus: 'accepted' as const, status: 'deleted' as const,
      acceptedMemberDelta: -1, pendingMemberDelta: 0, resourceAssignmentRemoved: true
    };
    expect(store.cacheActivityMemberStatusChange(change, counts)).toMatchObject({
      acceptedMembers: 0, pendingMembers: 0, resourceAssignmentRemoved: true
    });
    expect(store.resourceAssignmentRevision()).toBe(1);
    store.emitActivityMembersSync({ id: ' bus ', eventId: ' event ', subEventId: ' stage ', ...counts });
    expect(store.resourceAssignmentRevision()).toBe(2);
    expect(store.activityMembersSyncByOwnerId()['bus']).toMatchObject({ eventId: 'event', subEventId: 'stage', ...counts });
  });

  it('publishes a stage snapshot without leaking later edits or nonfinite deltas', () => {
    const store = new ActivityStore(new GroupWorkspaceContextService());
    const currentStage = { id: 'semi', name: 'Semifinal', stageNumber: 2, totalStages: 3, status: 'active' };
    store.emitActivityEventRuntimeSync({
      eventId: 'cup', subEventId: 'match', source: 'stage', currentStage, activityDelta: NaN
    });
    currentStage.name = 'Final';
    expect(store.activityEventRuntimeSync()).toMatchObject({ currentStage: { name: 'Semifinal' }, activityDelta: 0 });
  });
});
