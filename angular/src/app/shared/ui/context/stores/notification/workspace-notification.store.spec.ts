import { WorkspaceNotificationStore } from './workspace-notification.store';
import { CommunityGroupChangesStore } from '../community/community-group-changes.store';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { NotificationsService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/notifications/notifications.service';
import { ActivityStore } from '../activity/activity.store';
import { NotificationCenterStore } from '@fssrepository/myscoutee-base/app/shared/ui/context/stores/notification/notification-center.store';
import { ACTIVE_PROFILE } from '@fssrepository/myscoutee-base/app/shared/core/base/application-services';

describe('NotificationCenterStore realtime unread synchronization', () => {
  const signalAttentionDelta = vi.fn();
  const markRead = vi.fn();
  const setUserCounterOverride = vi.fn();
  const patchUserActivityCounters = vi.fn();
  const patchUserNotificationPreferences = vi.fn();

  beforeEach(() => {
    signalAttentionDelta.mockReset();
    markRead.mockReset();
    setUserCounterOverride.mockReset();
    patchUserActivityCounters.mockReset();
    patchUserNotificationPreferences.mockReset();

    TestBed.configureTestingModule({
      providers: [
        { provide: NotificationCenterStore, useClass: WorkspaceNotificationStore },
        { provide: CommunityGroupChangesStore, useValue: { signalAttentionDelta } },
        {
          provide: NotificationsService,
          useValue: {
            markRead,
            pollIntervalMs: vi.fn().mockReturnValue(30_000)
          }
        },
        {
          provide: ActivityStore,
          useValue: { setUserCounterOverride }
        },
        {
          provide: ACTIVE_PROFILE,
          useValue: {
            patchUserActivityCounters,
            patchUserNotificationPreferences
          }
        }
      ]
    });
  });

  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('applies community attention only to the session that requested the read', async () => {
    const store = TestBed.inject(NotificationCenterStore);
    store.initialize('user-1', 4);
    markRead.mockResolvedValue({
      notification: { id: 'notice', sourceId: 'group' }, unreadCount: 3, communityActivityDelta: -1
    });
    await store.markRead('notice');
    expect(signalAttentionDelta).toHaveBeenCalledWith('user-1', 'group', -1);
    expect(setUserCounterOverride).toHaveBeenLastCalledWith('user-1', 'notifications', 3);

    const pending = store.markRead('another');
    store.initialize('user-2', 7);
    await pending;
    expect(signalAttentionDelta).toHaveBeenCalledTimes(1);
    expect(store.unreadCount()).toBe(7);
    expect(setUserCounterOverride).toHaveBeenLastCalledWith('user-2', 'notifications', 7);
  });

  it('updates the unread badge without changing group attention when the source or delta is absent', async () => {
    const store = TestBed.inject(NotificationCenterStore);
    store.initialize('member', 4);
    markRead.mockResolvedValueOnce({ notification: { id: 'one' }, unreadCount: 3, communityActivityDelta: -1 })
      .mockResolvedValueOnce({ notification: { id: 'two', sourceId: 'group' }, unreadCount: 2 });
    await store.markRead('one');
    await store.markRead('two');
    expect(store.unreadCount()).toBe(2);
    expect(signalAttentionDelta).not.toHaveBeenCalled();
  });
});
