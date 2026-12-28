import { LocalAdminSupportSessionService } from './admin-support-session.service';
import { WorkspaceLocalUsersService } from './workspace-users.service';

describe('Local user reports', () => {
  const report = { userId: 'a', targetUserId: 'b', reason: 'Harassment', handle: 'Claimed', details: 'Report details' };
  const chat = { ...report, sourceType: 'chat', chatId: 'room', messageId: 'm', sourceText: 'Claimed' };
  function fixture() {
    const insertReportIfAbsent = vi.fn().mockResolvedValue(true);
    const supportSession = Object.assign(Object.create(LocalAdminSupportSessionService.prototype), {
      findChatById: vi.fn().mockReturnValue({ id: 'room', channelType: 'contact', memberIds: ['a', 'b', 'c'] }),
      findChatMessage: vi.fn().mockReturnValue({ messageId: 'm', senderAvatar: { userId: 'b' }, bodyText: 'Actual' })
    });
    const service = Object.assign(Object.create(WorkspaceLocalUsersService.prototype), {
      waitForRouteDelay: vi.fn(), supportSession,
      usersRepository: { queryUserById: (id: string) => ({ id, name: 'Jo', profileStatus: 'public', gameSettings: { enabled: false, newContacts: false, met: false, excludeAfterSecondMeeting: false },
        workspaceGroupId: id === 'other' ? 'different' : undefined }), accountId: (id: string) => id },
      activityMembersService: { peekMembersByOwner: vi.fn().mockReturnValue([]) },
      eventsRepository: { queryEventRecordById: vi.fn().mockReturnValue({ status: 'A', creatorUserId: 'b' }) },
      adminModerationRepository: { whenReady: vi.fn(), insertReportIfAbsent },
      roleNotifications: { publish: vi.fn() }
    });
    return { service, supportSession, insertReportIfAbsent };
  }

  it('checks the subject and omits the event lookup for a profile', async () => {
    const { service, insertReportIfAbsent } = fixture();
    for (const targetUserId of ['a', 'other', 'b']) {
      const result = await service.submitReportUser({ ...report, sourceType: 'profile', targetUserId });
      expect(result.submitted).toBe(targetUserId === 'b');
    }
    expect(service.activityMembersService.peekMembersByOwner).not.toHaveBeenCalled();
    expect(insertReportIfAbsent).toHaveBeenCalledOnce();
    expect(insertReportIfAbsent.mock.calls[0][0]).toMatchObject({ handle: 'Jo', sourceType: 'profile', sourceId: 'b' });
    expect(insertReportIfAbsent.mock.calls[0][0]).not.toHaveProperty('eventId');
  });

  it('validates room access and author, and records the actual stored message with one route delay', async () => {
    const { service, supportSession, insertReportIfAbsent } = fixture();
    await service.submitReportUser(chat);
    expect(service.waitForRouteDelay).toHaveBeenCalledOnce();
    expect(service.eventsRepository.queryEventRecordById).not.toHaveBeenCalled();
    expect(insertReportIfAbsent.mock.calls[0][0]).toMatchObject({ chatId: 'room', sourceId: 'm', sourceText: 'Actual' });
    await service.submitReportUser({ ...chat, targetUserId: 'c' });
    supportSession.findChatById.mockReturnValue(null);
    await service.submitReportUser(chat);
    expect(insertReportIfAbsent).toHaveBeenCalledOnce();
  });

  it('retains the event relationship and member entry checks', async () => {
    const { service, insertReportIfAbsent } = fixture();
    const event = { ...report, eventId: 'event' };
    await service.submitReportUser({ ...event, targetUserId: 'c' });
    await service.submitReportUser({ ...event, memberEntryId: 'wrong' });
    await service.submitReportUser(event);
    expect(insertReportIfAbsent).toHaveBeenCalledOnce();
    expect(insertReportIfAbsent.mock.calls[0][0]).toMatchObject({ eventId: 'event', targetUserId: 'b' });
  });
});
