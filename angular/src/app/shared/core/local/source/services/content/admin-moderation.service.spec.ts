import { TestBed } from '@angular/core/testing';
import { RouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/route-delay.service';
import { WORK_BASE_GROUP_ID } from '../../../../contracts/groups/group-type';
import { WorkspaceUsersRepository } from '../../repositories/accounts/workspace-users.repository';
import { LocalAdminModerationRepository } from '../../repositories/content/admin-moderation.repository';
import { LocalCommunityGroupsRepository } from '../../repositories/groups/community-groups.repository';
import { WorkspaceNotificationsRepository } from '../../repositories/notifications/workspace-notifications.repository';
import { LocalAdminSupportSessionService } from '../accounts/admin-support-session.service';
import { WorkspaceLocalUsersService } from '../accounts/workspace-users.service';
import { LocalAdminModerationService } from './admin-moderation.service';

const admin = { id: 'admin-demo-noel', name: 'Noel', email: 'admin@example.org', initials: 'NS', images: ['avatar'] };

function setup() {
  const people = new Map<string, any>([
    [admin.id, { ...admin, admin: true }],
    ['member', { id: 'member', profileStatus: 'friends only', name: 'Sam', initials: 'SM' }],
    ['manager', { id: 'manager', workspaceGroupId: 'team' }],
    ['employee', { id: 'employee', workspaceGroupId: 'team' }],
    ['work', { id: 'work', workspaceGroupId: WORK_BASE_GROUP_ID, admin: true }]
  ]);
  const queryUserById = (id: string) => people.get(id) ?? null;
  const support = {
    findUser: queryUserById, saveUser: vi.fn(async user => people.set(user.id, user)),
    upsertSupportChatMessage: vi.fn(), supportChatSummary: vi.fn(() => ({ supportChatId: 'support', supportChatUnread: 4 }))
  };
  const reports = { whenReady: vi.fn(), setReportWarned: vi.fn() };
  const notifications = { whenReady: vi.fn(), append: vi.fn(items => items), unreadCount: () => 3, flushToIndexedDb: vi.fn() };
  const syncRealtimeNotificationCount = vi.fn();
  const groups = { find: vi.fn(id => id === 'team' ? { name: 'Studio', groupType: 'work' } : undefined) };
  TestBed.configureTestingModule({ providers: [
    { provide: LocalAdminModerationRepository, useValue: reports },
    { provide: WorkspaceNotificationsRepository, useValue: notifications },
    { provide: LocalAdminSupportSessionService, useValue: support },
    { provide: WorkspaceLocalUsersService, useValue: { syncRealtimeNotificationCount } },
    { provide: WorkspaceUsersRepository, useValue: { queryUserById } },
    { provide: LocalCommunityGroupsRepository, useValue: groups },
    { provide: RouteDelayService, useValue: { waitForRouteDelay: async () => {} } }
  ] });
  return { people, support, reports, notifications, syncRealtimeNotificationCount, service: TestBed.inject(LocalAdminModerationService) };
}

describe('Local admin moderation', () => {
  it('preserves friends-only visibility through repeated block and unblock requests', async () => {
    const { service, people, support } = setup();
    expect((await service.blockUser(' member ', admin, 'reason'))?.userPatch).toMatchObject({
      userId: 'member', profileStatus: 'blocked', supportChatId: 'c-support-admin-member'
    });
    await service.blockUser('member', admin, 'retry');
    expect(people.get('member').previousProfileStatus).toBe('friends only');
    expect(support.upsertSupportChatMessage).toHaveBeenCalledTimes(2);
    expect((await service.unblockUser('member', admin))?.userPatch).toMatchObject({
      profileStatus: 'friends only', supportChatUnread: 4
    });
    await service.unblockUser('member', admin);
    expect(people.get('member').profileStatus).toBe('friends only');
    expect(support.saveUser).toHaveBeenCalledTimes(2);
    expect(support.supportChatSummary).toHaveBeenCalledExactlyOnceWith(admin.id, 'member');
  });

  it('falls back to public for legacy blocks and ignores missing profiles', async () => {
    const { service, people } = setup();
    for (const previousProfileStatus of ['blocked', undefined]) {
      people.set('member', { id: 'member', profileStatus: 'blocked', previousProfileStatus });
      expect((await service.unblockUser('member', admin))?.userPatch?.profileStatus).toBe('public');
    }
    expect(await service.unblockUser('gone', admin)).toBeNull();
    expect(await service.blockUser('gone', admin, '')).toBeNull();
  });

  it('keeps warning evidence and owner-specific support messages in the same product', async () => {
    const { service, reports, support } = setup();
    await service.warnUser(' member ', admin, 'check', ' report ');
    expect(reports.setReportWarned).toHaveBeenCalledExactlyOnceWith('report', admin.id, expect.any(String));
    expect(support.upsertSupportChatMessage).toHaveBeenNthCalledWith(1, expect.objectContaining({
      channelType: 'appSupport', ownerUserId: 'member', unread: 1, supportCase: expect.objectContaining({ status: 'warned' })
    }), expect.objectContaining({ mine: false, text: 'check', senderAvatar: expect.objectContaining({ gender: 'man' }) }), true);
    expect(support.upsertSupportChatMessage).toHaveBeenNthCalledWith(2, expect.objectContaining({
      title: 'MyScoutee Support · Sam', ownerUserId: admin.id, unread: 0
    }), expect.objectContaining({ mine: true }), false);
    await service.warnUser('employee', { ...admin, id: 'work' }, 'check');
    expect(reports.setReportWarned).toHaveBeenCalledOnce();
    await expect(service.warnUser('employee', admin, 'denied')).rejects.toThrow('workspace');
    await expect(service.warnUser('employee', { ...admin, id: 'manager' }, '')).rejects.toThrow('App-admin');
  });

  it('keeps group support separate, with a stable message id and one copy for self', async () => {
    const { service, support, people } = setup();
    const manager = { id: 'manager' } as typeof admin;
    await expect(service.sendSupportMessage('employee', { ...admin, id: 'other' }, '', 'solved')).rejects.toThrow('same workspace');
    await service.sendSupportMessage('employee', manager, 'done', 'solved', 'stable');
    expect(support.upsertSupportChatMessage).toHaveBeenLastCalledWith(expect.objectContaining({
      title: 'Studio · Reported user', avatar: 'U', channelType: 'groupSupport', supportCase: undefined
    }), expect.objectContaining({ id: 'stable', sender: 'Admin' }), false);
    people.get('manager').workspaceGroupId = 'archived';
    await service.sendSupportMessage('manager', manager, 'note', 'solved');
    expect(support.upsertSupportChatMessage).toHaveBeenCalledTimes(3);
    expect(support.upsertSupportChatMessage.mock.calls[2][0].title).toContain('archived');
    expect(service.baseGroupId('manager')).toBeNull();
    await service.sendSupportMessage('member', manager, 'support', 'solved');
    expect(support.upsertSupportChatMessage.mock.calls[3][0].channelType).toBe('appSupport');
  });

  it('skips blank inputs and missing moderators', async () => {
    const { service, notifications, support } = setup();
    for (const [id, actor] of [[' ', admin], ['member', null]] as const) {
      expect(await service.warnUser(id, actor, '')).toBeNull();
      expect(await service.blockUser(id, actor, '')).toBeNull();
      expect(await service.unblockUser(id, actor)).toBeNull();
      expect(await service.sendSupportMessage(id, actor, '', 'solved')).toBeNull();
      await service.sendFeedbackResolvedNotification('f', id, actor, '');
    }
    await service.sendFeedbackResolvedNotification('', 'member', admin, '');
    expect(notifications.whenReady).not.toHaveBeenCalled();
    expect(support.upsertSupportChatMessage).not.toHaveBeenCalled();
  });

  it('updates the unread badge and flushes only when a feedback notification was added', async () => {
    const { service, notifications, syncRealtimeNotificationCount } = setup();
    await service.sendFeedbackResolvedNotification(' f ', ' member ', admin, 'done', ' Map ');
    expect(notifications.append.mock.calls[0][0][0]).toMatchObject({
      recipientUserId: 'member', kind: 'feedback-resolved', title: 'Map', senderAvatarUrl: 'avatar',
      payload: { feedbackSubject: 'Map', feedbackId: 'f', senderUserId: admin.id }
    });
    notifications.append.mockReturnValueOnce([]);
    await service.sendFeedbackResolvedNotification('f', 'member', { ...admin, images: [] }, 'done');
    expect(notifications.append.mock.calls[1][0][0]).toMatchObject({ title: 'Feedback', senderAvatarUrl: null });
    expect(syncRealtimeNotificationCount).toHaveBeenCalledExactlyOnceWith('member', 3);
    expect(notifications.flushToIndexedDb).toHaveBeenCalledOnce();
  });
});
