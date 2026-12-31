import { cloneImpressions } from '../../../../base/builders/accounts/user-impressions.builder';
import type {
  UserDto,
  UserRealtimeLongPollResponseDto,
  UserMenuCountersDto
} from '../../../../contracts/accounts/workspace-user.interface';

export interface LocalUserRealtimeSnapshotState {
  sourceUser: UserDto;
  cursor: number;
  snapshot: UserRealtimeLongPollResponseDto;
}

export class LocalUserRealtimeSnapshotBuilder {
  static buildInitialState(user: UserDto): LocalUserRealtimeSnapshotState {
    return {
      sourceUser: user,
      cursor: 0,
      snapshot: this.buildInitialSnapshot(user)
    };
  }

  static resetState(state: LocalUserRealtimeSnapshotState): LocalUserRealtimeSnapshotState {
    return this.buildInitialState(state.sourceUser);
  }

  static menuCountersForUser(user: UserDto): UserMenuCountersDto {
    const activities = user.activities;
    return {
      ...activities,
      menuCounters: { ...activities?.menuCounters },
      chat: activities?.chat ? { ...activities.chat } : undefined,
      event: activities?.event ? { ...activities.event } : undefined,
      asset: activities?.asset ? { ...activities.asset } : undefined,
      feedbackCounts: activities?.feedbackCounts ? { ...activities.feedbackCounts } : undefined
    };
  }

  static rebaseState(
    state: LocalUserRealtimeSnapshotState,
    user: UserDto
  ): LocalUserRealtimeSnapshotState {
    const fresh = this.buildInitialSnapshot(user);
    return {
      ...state,
      sourceUser: user,
      snapshot: {
        ...fresh,
        cursor: String(state.cursor),
        counters: {
          ...fresh.counters,
          impressionsHostChanged: JSON.stringify(state.sourceUser.impressions?.host) !== JSON.stringify(user.impressions?.host),
          impressionsMemberChanged: JSON.stringify(state.sourceUser.impressions?.member) !== JSON.stringify(user.impressions?.member)
        }
      }
    };
  }

  static advanceState(
    state: LocalUserRealtimeSnapshotState,
    nextCursor: number
  ): LocalUserRealtimeSnapshotState {
    // Advancing the transport cursor must not manufacture domain activity.
    return {
      ...state,
      cursor: nextCursor,
      snapshot: { ...state.snapshot, cursor: String(nextCursor) }
    };
  }

  static snapshotForState(
    state: LocalUserRealtimeSnapshotState,
    options: { suppressImpressionChangeFlags?: boolean } = {}
  ): UserRealtimeLongPollResponseDto {
    if (!options.suppressImpressionChangeFlags) {
      return state.snapshot;
    }
    return {
      ...state.snapshot,
      counters: {
        ...state.snapshot.counters,
        impressionsHostChanged: false,
        impressionsMemberChanged: false
      }
    };
  }

  static withNotificationCount(
    state: LocalUserRealtimeSnapshotState,
    count: number
  ): LocalUserRealtimeSnapshotState {
    const notifications = this.count(count);
    return {
      ...state,
      sourceUser: {
        ...state.sourceUser,
        activities: {
          ...state.sourceUser.activities,
          notifications
        }
      },
      snapshot: {
        ...state.snapshot,
        counters: {
          ...state.snapshot.counters,
          notifications
        }
      }
    };
  }

  private static buildInitialSnapshot(user: UserDto): UserRealtimeLongPollResponseDto {
    return {
      userId: user.id,
      profileStatus: user.profileStatus,
      notificationDevices: user.notificationDevices?.map(device => ({ ...device })),
      counters: {
        ...this.menuCountersForUser(user),
        impressionsHostChanged: false,
        impressionsMemberChanged: false
      },
      impressions: user.impressions ? cloneImpressions(user.impressions) : {},
      paymentTotals: user.paymentTotals
        ? {
          outgoing: { ...(user.paymentTotals.outgoing ?? {}) },
          incoming: { ...(user.paymentTotals.incoming ?? {}) },
          all: { ...(user.paymentTotals.all ?? {}) }
        }
        : { outgoing: {}, incoming: {}, all: {} },
      cursor: '0'
    };
  }

  private static count(value: unknown): number {
    const numberValue = Number(value);
    return Number.isFinite(numberValue) ? Math.max(0, Math.trunc(numberValue)) : 0;
  }
}
