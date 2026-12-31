import { describe, expect, it } from 'vitest';

import type { NotificationDto } from '@fssrepository/myscoutee-base/app/shared/core/contracts/notifications/notification.interface';
import { WorkspaceNotificationRowConverter } from './workspace-notification-row.converter';

describe('WorkspaceNotificationRowConverter badges', () => {
  const converter = new WorkspaceNotificationRowConverter();

  it('opens feedback from the existing notification menu with service presentation', () => {
    const item = notification({ kind: 'feedback-evaluation-ready', sourceType: 'feedback-evaluation',
      sourceId: 'review-1', category: 'user', senderAvatarUrl: '/not-a-provider.webp' });
    const row = converter.convert(item);
    expect(row.menuActions).toEqual(['markNotificationRead', 'openNotificationFeedback']);
    expect(row).toMatchObject({ palette: 'gold', icon: 'home_repair_service', avatarUrl: null });
    expect(row.badges?.[0]?.palette).toBe('gold');
  });

  it('uses the Speed meeting rose palette and table icon without changing its event target', () => {
    const item = notification({ kind: 'mingle-table-assignment', category: 'event',
      payload: { mingle: 'true', eventId: 'meeting-1' } });
    const row = converter.convert(item);
    expect(row).toMatchObject({ palette: 'rose', icon: 'table_restaurant', avatarUrl: null });
    expect(row.badges?.[0]?.palette).toBe('rose');
    expect(row.menuActions).toContain('openNotificationEvent');
    const read = converter.convert({ ...item, readAtIso: '2026-10-14T19:00:00Z' });
    expect(read.surfaceTone).toBe('muted');
    expect(read.badges?.find(badge => badge.position === 'top-right')?.palette).toBeNull();
  });

  it('opens incoming chat requests separately from decisions without requiring an event', () => {
    expect(converter.targetActionId(notification({ kind: 'contact-chat-requested', category: 'chat', sourceType: 'contact' })))
      .toBe('openNotificationChatRequests');
    for (const kind of ['contact-chat-approved', 'contact-chat-rejected']) {
      expect(converter.targetActionId(notification({ kind, category: 'chat', sourceType: 'contact' })))
        .toBe('openNotificationChats');
    }
  });

  it('does not repeat unread state as a New badge on each row', () => {
    const row = converter.convert(notification());

    expect(row.badges?.map(badge => badge.label)).not.toContain('New');
    expect(row.badges).toHaveLength(1);
  });

  it('keeps the explicit Read status in the All view', () => {
    const row = converter.convert(notification({
      readAtIso: '2026-07-31T08:05:00.000Z'
    }));

    expect(row.badges?.map(badge => badge.label)).toContain('Read');
    expect(row.badges).toHaveLength(2);
  });

  it('renders random-room notifications with a non-user system avatar', () => {
    const row = converter.convert(notification({
      kind: 'event-random-groups',
      category: 'scheduled',
      senderName: 'MyScoutee System',
      senderAvatarUrl: '/unexpected-user-avatar.webp',
      payload: {
        eventScope: 'random-room'
      }
    }));

    expect(row.icon).toBe('auto_awesome');
    expect(row.avatarUrl).toBeNull();
    expect(row.avatarInitials).toBeNull();
    expect(row.avatarToneClass).toBe('notification-system-avatar');
    expect(row.subtitle).toContain('MyScoutee System');
  });

  it('uses the lifecycle context tone from the notification payload', () => {
    const row = converter.convert(notification({
      kind: 'event-definition-changed',
      category: 'event',
      payload: {
        notification_tone: 'warning'
      }
    }));

    expect(row.surfaceTone).toBe('warning');
    expect(row.badges?.[0]?.tone).toBe('warning');
  });

  it('uses the shared tournament-stage accent only for the avatar', () => {
    const row = converter.convert(notification({
      kind: 'event-stage-advanced',
      category: 'event',
      senderName: 'MyScoutee System',
      senderAvatarUrl: '/trophy.webp',
      payload: {
        notification_avatar_tone: 'stage',
        notification_avatar_icon: 'emoji_events',
        stageIndex: '2',
        stageTotal: '2',
        notification_tone: 'success'
      }
    }));

    expect(row.avatarUrl).toBeNull();
    expect(row.avatarInitials).toBeNull();
    expect(row.avatarToneClass).toBe('notification-stage-avatar notification-stage-avatar--positive');
    expect(row.icon).toBe('emoji_events');
    expect(row.accentHue).toBe(0);
    expect(row.surfaceTone).toBe('success');
  });

  it('crosses only a negative tournament result stage avatar', () => {
    const row = converter.convert(notification({
      kind: 'event-tournament-not-won',
      category: 'event',
      senderName: 'MyScoutee System',
      payload: {
        notification_avatar_tone: 'stage',
        notification_avatar_icon: 'emoji_events',
        stageIndex: '2',
        stageTotal: '2',
        notification_tone: 'warning'
      }
    }));

    expect(row.avatarToneClass).toBe('notification-stage-avatar notification-stage-avatar--negative');
    expect(row.icon).toBe('emoji_events');
    expect(row.accentHue).toBe(0);
  });

  it('resolves a write-side notification message key through the i18n bundle', () => {
    const row = converter.convert(notification({
      message: 'English transport fallback.',
      payload: {
        notification_message_key: 'notification.event.available.again.message'
      }
    }), {
      translate: key => key === 'notification.event.available.again.message'
        ? 'Az esemény újra elérhető.'
        : key
    });

    expect(row.detail).toBe('Az esemény újra elérhető.');
  });

  it('shows one repeat badge for an aggregated warning row', () => {
    const row = converter.convert(notification({
      occurrenceCount: 3,
      payload: { notification_tone: 'warning' }
    }));

    expect(row.badges?.map(badge => badge.label)).toContain('3');
    expect(row.badges?.find(badge => badge.label === '3')?.icon).toBe('repeat');
  });

  it('uses the location without repeating the event title for invitations', () => {
    const row = converter.convert(notification({
      kind: 'event-invite',
      title: 'Long Event Title',
      message: 'You were invited to Long Event Title at Austin.',
      payload: { location: 'Austin' }
    }), {
      translate: key => key === 'notification.kind.event-invite.message.location'
        ? 'Invitation · {location}'
        : key
    });

    expect(row.detail).toBe('Invitation · Austin');
  });

  it('uses compact asset metadata for supply contribution messages', () => {
    const row = converter.convert(notification({
      kind: 'event-supplies-contribution-added',
      message: '2 item(s) were added to a very long asset title in a very long event title.',
      payload: {
        quantity: '2',
        assetTitle: 'Shared Supplies'
      }
    }), {
      translate: key => key === 'notification.kind.event-supplies-contribution-added.message'
        ? '{quantity} added · {assetTitle}'
        : key
    });

    expect(row.detail).toBe('2 added · Shared Supplies');
  });

  it('uses compact asset access messages', () => {
    const invite = converter.convert(notification({
      kind: 'asset-member-invite',
      message: 'You were invited to use a very long asset title.',
      payload: { assetTitle: 'Very Long Asset Title' }
    }), {
      translate: key => key === 'notification.kind.asset-member-invite.message'
        ? 'Asset invitation'
        : key
    });
    const request = converter.convert(notification({
      kind: 'asset-admin-join-request',
      message: 'Riley Outside requested to use a very long asset title.',
      payload: { memberName: 'Riley Outside', assetTitle: 'Very Long Asset Title' }
    }), {
      translate: key => key === 'notification.kind.asset-admin-join-request.message'
        ? '{memberName} requested access · {assetTitle}'
        : key
    });

    expect(invite.detail).toBe('Asset invitation');
    expect(request.detail).toBe('Riley Outside requested access · Very Long Asset Title');
  });

  it('derives bundle keys from the notification kind when the backend payload has no explicit keys', () => {
    const row = converter.convert(notification({
      kind: 'asset-unavailable',
      title: 'English title fallback',
      message: 'English message fallback',
      payload: { assetTitle: 'Minibus' }
    }), {
      translate: key => key === 'notification.kind.asset-unavailable.title'
        ? 'Az eszköz nem elérhető'
        : key === 'notification.kind.asset-unavailable.message'
          ? 'A(z) {assetTitle} már nem elérhető.'
          : key
    });

    expect(row.title).toBe('Az eszköz nem elérhető');
    expect(row.detail).toBe('A(z) Minibus már nem elérhető.');
  });

  it('does not repeat the sender already shown in the subtitle', () => {
    const row = converter.convert(notification({
      senderName: 'Nova Social',
      message: 'Nova Social accepted your request.'
    }));

    expect(row.detail).toBe('Accepted your request.');
  });

  it('puts the contextual resource target after Mark as read', () => {
    const row = converter.convert(notification({
      kind: 'event-supplies-open',
      sourceType: 'event',
      sourceId: 'event-1',
      payload: {
        eventId: 'event-1',
        ownerId: 'event-1',
        subEventId: 'sub-event-1',
        resourceType: 'Supplies'
      }
    }));

    expect(row.menuActions).toEqual([
      'markNotificationRead',
      'openNotificationSupplies'
    ]);
  });

  it('keeps the contextual target available after the notification is read', () => {
    const row = converter.convert(notification({
      readAtIso: '2026-07-31T08:05:00.000Z',
      sourceType: 'event',
      sourceId: 'event-1',
      payload: { eventId: 'event-1' }
    }));

    expect(row.menuActions).toEqual(['openNotificationEvent']);
  });

  it('names an invitation target contextually', () => {
    const row = converter.convert(notification({
      kind: 'event-invite',
      sourceType: 'event',
      sourceId: 'event-1',
      payload: { eventId: 'event-1' }
    }));

    expect(row.menuActions).toEqual([
      'markNotificationRead',
      'openNotificationInvitation'
    ]);
  });

  it('opens the owning workspace for join and own-security notices', () => {
    expect(converter.roleTargetPath(notification({
      kind: 'node-member-joined', sourceType: 'operator', actionPath: '/operator'
    }))).toBe('/operator');
    for (const actionPath of ['/operator', '/admin']) {
      expect(converter.roleTargetPath(notification({
        kind: 'security-login', sourceType: 'security', actionPath
      }))).toBe(actionPath);
    }
  });

  it('rejects unrecognized workspace paths on join and security notices', () => {
    for (const actionPath of ['https://example.com', '//example.com', '/operator/other', '/game']) {
      expect(converter.roleTargetPath(notification({
        kind: 'security-login', sourceType: 'security', actionPath
      }))).toBeNull();
      expect(converter.roleTargetPath(notification({
        kind: 'node-member-joined', sourceType: 'operator', actionPath
      }))).toBeNull();
    }
  });

  it('does not offer a target without enough data to open one', () => {
    const row = converter.convert(notification({
      kind: 'scheduled-maintenance',
      category: 'app-admin',
      sourceType: 'application',
      sourceId: 'maintenance'
    }));

    expect(row.menuActions).toEqual(['markNotificationRead']);
  });
  it.each([
    ['payment', 'payment-ready', 'Payments'],
    ['announcement', 'announcement-publish', 'Announcement'],
    ['case', 'case-updated', 'Case'],
    ['user', 'user-rated', 'Ratings'],
    ['community', 'member-accepted', 'Group']
  ])('opens the %s destination with its source ID', (sourceType, kind, target) => {
    expect(converter.targetActionId(notification({ sourceType, kind, sourceId: 'id' }))).toBe(
      'openNotification' + target
    );
  });
  it('keeps unavailable announcements closed and limits admin links to known targets', () => {
    for (const kind of ['announcement-unpublish', 'announcement-trash']) {
      expect(
        converter.targetActionId(notification({ sourceType: 'announcement', kind, sourceId: 'id' }))
      ).toBeNull();
    }
    const admin = (roleTarget?: string) =>
      converter.roleTargetPath(
        notification({ sourceType: 'app-admin', payload: roleTarget ? { roleTarget } : {} })
      );
    expect(admin()).toBeNull();
    expect(admin('other')).toBeNull();
    expect(admin('stats')).toBe('/admin?notificationTarget=stats');
  });
  it.each(['Transport', 'Accommodation', undefined])(
    'resolves %s for the selected stage',
    resourceType => {
      const row = converter.convert(
        notification({
          kind: 'event-updated',
          sourceType: 'event',
          payload: {
            eventId: 'e',
            subEventId: 's',
            ownerId: 'owner',
            ...(resourceType ? { resourceType } : {})
          }
        })
      );
      expect(row.menuActions).toContain('openNotification' + (resourceType ?? 'Event'));
    }
  );
  it('uses the system warning and default tournament avatars', () => {
    expect(converter.convert(notification({ kind: 'security-login' })).icon).toBe('warning_amber');
    expect(converter.convert(notification({ payload: { eventScope: 'tournament-room' } })).icon).toBe(
      'emoji_events'
    );
    const stage = (kind: string) =>
      converter.convert(notification({ kind, payload: { notification_avatar_tone: 'stage' } }));
    expect(stage('event-tournament-won').avatarToneClass).toContain('--positive');
    expect(stage('event-stage-not-advanced').avatarToneClass).toContain('--negative');
    expect(stage(null!).avatarToneClass).toBe('notification-stage-avatar');
    expect(stage('event-stage-ready')).toMatchObject({
      icon: 'emoji_events',
      avatarToneClass: 'notification-stage-avatar'
    });
  });
});

function notification(
  patch: Partial<NotificationDto> = {}
): NotificationDto {
  return {
    id: 'notification-1',
    recipientUserId: 'user-1',
    kind: 'chat-message',
    category: 'chat',
    title: 'New message',
    message: 'A message arrived.',
    createdAtIso: '2026-07-31T08:00:00.000Z',
    readAtIso: null,
    revision: 1,
    ...patch
  };
}
