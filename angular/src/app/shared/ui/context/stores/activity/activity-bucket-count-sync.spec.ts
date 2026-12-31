import { GroupWorkspaceContextService } from '../../../../core/base/services/groups/group-workspace-context.service';
import { describe, expect, it } from 'vitest';

import { ActivityStore, type ActivityCounters } from './activity.store';

describe('activity bucket count signal', () => {
  const baseCounters: Partial<ActivityCounters> = {
    events: 4,
    invitations: 2,
    hosting: 1,
    event: {
      all: 7,
      active: 4,
      pending: 1,
      invitations: 2,
      hosting: 1,
      drafts: 3,
      watchlist: 0,
      trash: 0
    }
  };

  it('uses one shared counter signal for My Events and preserves the other buckets', () => {
    const store = new ActivityStore(new GroupWorkspaceContextService());

    store.signalUserEventBucketCount('user-1', 'my-events', 5, baseCounters);

    expect(store.getUserCounterOverrides('user-1')).toMatchObject({
      hosting: 5,
      event: {
        all: 7,
        active: 4,
        pending: 1,
        invitations: 2,
        hosting: 5,
        drafts: 3,
        trash: 0
      }
    });
  });

  it('publishes every event bucket through the same signal and mirrors menu-backed buckets', () => {
    const store = new ActivityStore(new GroupWorkspaceContextService());

    store.signalUserEventBucketCount('user-1', 'active-events', 3, baseCounters);
    store.signalUserEventBucketCount('user-1', 'invitations', 6, baseCounters);
    store.signalUserEventBucketCount('user-1', 'pending', 2, baseCounters);
    store.signalUserEventBucketCount('user-1', 'drafts', 4, baseCounters);

    expect(store.getUserCounterOverrides('user-1')).toMatchObject({
      events: 3,
      invitations: 6,
      event: {
        active: 3,
        invitations: 6,
        pending: 2,
        hosting: 1,
        drafts: 4
      }
    });
  });

  it('applies the full stored event snapshot so an Active poll also reconciles inclusive All', () => {
    const store = new ActivityStore(new GroupWorkspaceContextService());

    store.signalUserEventBucketCount('user-1', 'active-events', 0, baseCounters);
    expect(store.getUserCounterOverrides('user-1').event?.all).toBe(7);

    store.signalUserEventCounterSnapshot('user-1', {
      all: 0,
      active: 0,
      pending: 0,
      invitations: 0,
      hosting: 0,
      drafts: 0,
      watchlist: 0,
      trash: 0
    });

    expect(store.getUserCounterOverrides('user-1')).toMatchObject({
      events: 0,
      invitations: 0,
      hosting: 0,
      event: {
        all: 0,
        active: 0,
        pending: 0,
        invitations: 0,
        hosting: 0,
        drafts: 0,
        trash: 0
      }
    });
  });

  it('publishes the Ticket list count through the shared menu and asset signal', () => {
    const store = new ActivityStore(new GroupWorkspaceContextService());

    store.signalUserTicketBucketCount('user-1', 3, {
      tickets: 1,
      asset: {
        cars: 2,
        accommodation: 4,
        supplies: 6,
        tickets: 1,
        carsPending: 0,
        accommodationPending: 0,
        suppliesPending: 0
      }
    });

    expect(store.getUserCounterOverrides('user-1')).toMatchObject({
      tickets: 3,
      asset: {
        cars: 2,
        accommodation: 4,
        supplies: 6,
        tickets: 3
      }
    });
  });

  it('publishes owned Asset counts as idempotent absolute values on both counter shapes', () => {
    const store = new ActivityStore(new GroupWorkspaceContextService());
    const assetBaseCounters: Partial<ActivityCounters> = {
      cars: 1,
      accommodation: 2,
      supplies: 3,
      asset: {
        cars: 1,
        accommodation: 2,
        supplies: 3,
        tickets: 4,
        carsPending: 0,
        accommodationPending: 0,
        suppliesPending: 0
      }
    };

    store.signalUserAssetBucketCount('user-1', 'Transport', 2, assetBaseCounters);
    store.signalUserAssetBucketCount('user-1', 'Transport', 2, assetBaseCounters);
    store.signalUserAssetBucketCount('user-1', 'Accommodation', 1, assetBaseCounters);

    expect(store.getUserCounterOverrides('user-1')).toMatchObject({
      cars: 2,
      accommodation: 1,
      asset: {
        cars: 2,
        accommodation: 1,
        supplies: 3,
        tickets: 4
      }
    });
  });
  it('updates all, watchlist and trash without changing the active badge', () => {
    const store = new ActivityStore(new GroupWorkspaceContextService());
    store.signalUserEventBucketCount('user', 'all', 9, baseCounters);
    store.signalUserEventBucketCount('user', 'watchlist', 3.5);
    store.signalUserEventBucketCount('user', 'trash', 2);
    expect(store.getUserCounterOverrides('user').event).toEqual({
      ...baseCounters.event, all: 9, watchlist: 3, trash: 2
    });
  });

  it('uses the latest support case counts for successive transitions and clamps underflows', () => {
    const store = new ActivityStore(new GroupWorkspaceContextService());
    store.signalUserSupportCaseStatusTransition('user', 'pending', 'picked');
    store.signalUserSupportCaseStatusTransition('user', 'picked', 'solved');
    const snapshot = store.counterOverridesByUserId();
    store.signalUserSupportCaseStatusTransition('user', 'solved', 'solved');
    store.signalUserSupportCaseStatusTransition('user', null, 'blocked');
    store.signalUserSupportCaseStatusTransition('user', 'solved', null);
    expect(store.counterOverridesByUserId()).toBe(snapshot);
    expect(snapshot['user']?.chat?.supportCases).toMatchObject({ pending: 0, picked: 0, solved: 1 });
  });

  it('applies asset deltas to the current snapshot before base counts and excludes tickets from all', () => {
    const store = new ActivityStore(new GroupWorkspaceContextService());
    store.patchUserCounterDeltas('user', { tickets: 4, asset: { cars: 2, supplies: 3, tickets: 4 } });
    store.patchUserCounterDeltas('user', { tickets: -1, asset: { cars: -3, tickets: -1, accommodation: 1 } }, { tickets: 20 });
    expect(store.getUserCounterOverrides('user')).toMatchObject({
      tickets: 3, asset: { all: 4, cars: 0, accommodation: 1, supplies: 3, tickets: 3 }
    });
  });

  it('discards unscoped and incomplete bucket snapshots', () => {
    const store = new ActivityStore(new GroupWorkspaceContextService());
    store.signalUserEventBucketCount(' ', 'pending', 3);
    store.signalUserEventCounterSnapshot('user', null);
    store.signalUserChatCounterSnapshot('user', NaN, {});
    store.signalUserChatCounterSnapshot('user', 3, undefined);
    store.signalUserRateCounterSnapshot('user', null);
    store.signalUserTicketBucketCount(' ', 4);
    store.signalUserAssetBucketCount(' ', 'Supplies', 1);
    expect(store.counterOverridesByUserId()).toEqual({});
  });
});
