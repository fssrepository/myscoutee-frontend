import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type {
  UserMenuCountersDto,
  UserRealtimeLongPollResponseDto
} from '../../../../core/contracts/accounts/workspace-user.interface';
import { UserRealtimeUiConverter } from '../../../converters/profile/user-realtime-ui.converter';
import { ActivityStore } from './activity.store';
import { WorkspaceUserProfileStore } from '../profile/workspace-user-profile.store';

describe('realtime activity counter synchronization', () => {
  let activityStore: ActivityStore;
  let userProfileStore: WorkspaceUserProfileStore;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [ActivityStore, WorkspaceUserProfileStore]
    });
    activityStore = TestBed.inject(ActivityStore);
    userProfileStore = TestBed.inject(WorkspaceUserProfileStore);
  });

  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('applies ticket counters while leaving the deferred profile cursor untouched', () => {
    const token = activityStore.captureUserCounterSyncToken('user-1');

    expect(activityStore.applyRealtimeCounterOverrides(token, UserRealtimeUiConverter.toCounterPatch(snapshot(1)))).toBe(true);
    expect(activityStore.getUserCounterOverride('user-1', 'tickets')).toBe(1);
    expect(activityStore.getUserCounterOverrides('user-1').asset?.tickets).toBe(1);
    expect(userProfileStore.getUserRealtimeCursor('user-1')).toBeNull();
  });

  it('rejects a response captured before a newer local counter mutation', () => {
    const staleToken = activityStore.captureUserCounterSyncToken('user-1');
    activityStore.setUserCounterOverride('user-1', 'tickets', 2);

    expect(activityStore.applyRealtimeCounterOverrides(staleToken, UserRealtimeUiConverter.toCounterPatch(snapshot(1)))).toBe(false);
    expect(activityStore.getUserCounterOverride('user-1', 'tickets')).toBe(2);
  });

  it('rejects a response captured before a newer operation-owned counter delta', () => {
    const staleToken = activityStore.captureUserCounterSyncToken('user-1');
    activityStore.patchUserCounterDeltas('user-1', {
      invitations: -1,
      event: {
        pending: 1,
        invitations: -1
      }
    }, {
      invitations: 1,
      event: {
        all: 1,
        active: 0,
        pending: 0,
        invitations: 1,
        hosting: 0,
        drafts: 0,
        watchlist: 0,
        trash: 0
      }
    });

    expect(activityStore.applyRealtimeCounterOverrides(staleToken, UserRealtimeUiConverter.toCounterPatch({
      counters: {
        invitations: 1,
        event: { pending: 0, invitations: 1 }
      }
    }))).toBe(false);
    expect(activityStore.getUserCounterOverrides('user-1')).toMatchObject({
      invitations: 0,
      event: {
        pending: 1,
        invitations: 0
      }
    });
  });

  it('invalidates an in-flight response when its user counters are cleared', () => {
    activityStore.setUserCounterOverride('user-1', 'tickets', 2);
    const staleToken = activityStore.captureUserCounterSyncToken('user-1');
    activityStore.clearUserCounterOverrides('user-1');

    expect(activityStore.applyRealtimeCounterOverrides(staleToken, UserRealtimeUiConverter.toCounterPatch(snapshot(1)))).toBe(false);
    expect(activityStore.getUserCounterOverride('user-1', 'tickets')).toBeNull();
  });

  it('updates pending requests independently of the active Chats unread counters', () => {
    activityStore.signalUserChatCounterSnapshot('user-1', 8, {
      all: 8,
      event: 3,
      subEvent: 2,
      group: 1,
      service: 1,
      appSupport: 1
    });
    const token = activityStore.captureUserCounterSyncToken('user-1');

    const counters = { ...menuCounters(), contactRequestsPending: 1 };
    expect(activityStore.applyInactiveActivitiesCounterSnapshot(token, counters, 'chats')).toBe(true);
    expect(activityStore.getUserCounterOverrides('user-1')).toMatchObject({
      contactRequestsPending: 1,
      game: 2,
      chats: 8,
      events: 4,
      chat: { all: 8, group: 1 },
      event: { all: 7, active: 4 }
    });
    activityStore.applyInactiveActivitiesCounterSnapshot(token, { ...counters, contactRequestsPending: 0 }, 'chats');
    expect(activityStore.getUserCounterOverrides('user-1')).toMatchObject({
      contactRequestsPending: 0, chats: 8, chat: { all: 8, group: 1 }
    });
  });

  it('keeps the active Rates branch and applies only inactive Chats and Events counters', () => {
    activityStore.signalUserRateCounterSnapshot('user-1', 9);
    const token = activityStore.captureUserCounterSyncToken('user-1');

    expect(activityStore.applyInactiveActivitiesCounterSnapshot(token, menuCounters(), 'rates')).toBe(true);
    expect(activityStore.getUserCounterOverrides('user-1')).toMatchObject({
      game: 9,
      chats: 5,
      events: 4,
      chat: { all: 5, group: 2 },
      event: { all: 7, active: 4 }
    });
  });

  it('keeps the active Events branch and applies only inactive Rates and Chats counters', () => {
    activityStore.signalUserEventCounterSnapshot('user-1', {
      all: 12,
      active: 10,
      pending: 0,
      invitations: 1,
      hosting: 1,
      drafts: 0,
      watchlist: 0,
      trash: 0
    });
    const token = activityStore.captureUserCounterSyncToken('user-1');

    expect(activityStore.applyInactiveActivitiesCounterSnapshot(token, menuCounters(), 'events')).toBe(true);
    expect(activityStore.getUserCounterOverrides('user-1')).toMatchObject({
      game: 2,
      chats: 5,
      events: 10,
      invitations: 1,
      hosting: 1,
      chat: { all: 5, group: 2 },
      event: { all: 12, active: 10 }
    });
  });
  it('updates account and refund badges after a membership response and rejects late responses', () => {
    const first = activityStore.captureUserCounterSyncToken('user-1');
    const snapshot = {
      ...menuCounters(),
      contactRequestsPending: 2, blockedCount: 3, paymentRefundsPending: 1,
      menuCounters: { datingAdvanced: 3.9, feedback: 5, feedbackEvaluation_ratings: 4 }
    };
    expect(activityStore.applyCanonicalCounterOverrides(first, snapshot)).toBe(true);
    expect(activityStore.getUserCounterOverrides('user-1')).toMatchObject({
      contactRequestsPending: 2, blockedCount: 3, paymentRefundsPending: 1,
      chats: 5, event: { active: 4 }, asset: { tickets: 0 }
    });
    expect(activityStore.getUserCounterOverrides('user-1').menuCounters).toEqual({ datingAdvanced: 3 });
    activityStore.setUserCounterOverride('user-1', 'contactRequestsPending', 0);
    expect(activityStore.applyCanonicalCounterOverrides(first, snapshot)).toBe(false);
    expect(activityStore.getUserCounterOverride('user-1', 'contactRequestsPending')).toBe(0);
  });

  it('ignores malformed counter writes without invalidating the current poll', () => {
    const token = activityStore.captureUserCounterSyncToken('user-1');
    activityStore.patchUserCounterOverrides(' ', { events: 5 });
    activityStore.setUserCounterOverride('user-1', 'events', NaN);
    activityStore.patchUserCounterDeltas('user-1', null);
    activityStore.patchUserCounterDeltas('user-1', { asset: { supplies: Infinity }, events: NaN });
    activityStore.clearUserCounterOverrides(' ');
    activityStore.clearUserCounterOverrides('user-1');
    expect(activityStore.applyRealtimeCounterOverrides(token, {})).toBe(false);
    expect(activityStore.applyRealtimeCounterOverrides({ userId: ' ', revision: 0 }, { events: 1 })).toBe(false);
    expect(activityStore.getUserCounterOverride(' ', 'chats')).toBeNull();
    expect(activityStore.getUserCounterOverrides(' ')).toEqual({});
    expect(activityStore.counterOverridesByUserId()).toEqual({});
    expect(activityStore.applyRealtimeCounterOverrides(token, { events: 2 })).toBe(true);
  });

  it('clears only selected overrides and drops the last empty profile', () => {
    activityStore.patchUserCounterOverrides('user-1', { chats: 2, events: 4 });
    const token = activityStore.captureUserCounterSyncToken('user-1');
    activityStore.clearUserCounterOverrides('user-1', ['tickets']);
    expect(activityStore.captureUserCounterSyncToken('user-1')).toEqual(token);
    activityStore.clearUserCounterOverrides('user-1', ['events']);
    expect(activityStore.getUserCounterOverrides('user-1')).toEqual({ chats: 2 });
    expect(activityStore.applyRealtimeCounterOverrides(token, { events: 4 })).toBe(false);
    activityStore.clearUserCounterOverrides('user-1', ['chats']);
    expect(activityStore.counterOverridesByUserId()).toEqual({});
  });
});

function menuCounters(): UserMenuCountersDto {
  return {
    game: 2,
    chats: 5,
    invitations: 2,
    events: 4,
    hosting: 1,
    cars: 0,
    accommodation: 0,
    supplies: 0,
    tickets: 0,
    contacts: 0,
    feedback: 0,
    chat: {
      all: 5,
      event: 1,
      subEvent: 1,
      group: 2,
      service: 1,
      appSupport: 0
    },
    event: {
      all: 7,
      active: 4,
      pending: 0,
      invitations: 2,
      hosting: 1,
      drafts: 0,
      watchlist: 0,
      trash: 0
    },
    asset: { cars: 0, accommodation: 0, supplies: 0, tickets: 0 },
    feedbackCounts: { ownEvents: 0, pending: 0, feedbacked: 0, removed: 0 },
    adminJobs: 0,
    adminMetrics: 0,
    notifications: 0
  };
}

function snapshot(ticketCount: number): UserRealtimeLongPollResponseDto {
  return {
    userId: 'user-1',
    counters: {
      tickets: ticketCount,
      asset: { tickets: ticketCount }
    },
    impressions: {},
    cursor: `cursor-${ticketCount}`
  };
}
