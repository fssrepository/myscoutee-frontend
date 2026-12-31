import { UserProfileState } from '../../../../common/user-profile-state';
import { TestBed } from '@angular/core/testing';
import { WorkspaceUsersRepository } from '../../repositories/accounts/workspace-users.repository';
import { WorkspaceChatsRepository } from '../../repositories/chat/workspace-chats.repository';
import { UserDto } from '../../../../contracts/accounts/workspace-user.interface';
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


  it('requires an existing friendship for a friends-only profile', async () => {
    const { service, insertReportIfAbsent } = fixture();
    const friend = vi.spyOn(UserProfileState, 'isFriendOfActiveUser').mockReturnValueOnce(false).mockReturnValueOnce(true);
    service.usersRepository.queryUserById = (id: string) => ({ id, name: 'Jo', profileStatus: 'friends only' });
    try {
      const request = { ...report, sourceType: 'profile' };
      expect((await service.submitReportUser(request)).submitted).toBe(false);
      expect((await service.submitReportUser(request)).submitted).toBe(true);
      expect(friend).toHaveBeenCalledWith('b', 'a');
      expect(insertReportIfAbsent).toHaveBeenCalledOnce();
    } finally { friend.mockRestore(); }
  });

  it('refuses incomplete identities and mismatched evidence without publishing a report', async () => {
    const { service, supportSession, insertReportIfAbsent } = fixture();
    for (const invalid of [{}, report, { ...report, sourceType: 'profile', sourceId: 'other' },
      { ...chat, chatId: '' }, { ...chat, messageId: '' }, { ...chat, memberEntryId: 'unexpected' },
      { ...chat, eventId: 'event' }]) {
      expect((await service.submitReportUser(invalid)).submitted).toBe(false);
    }
    service.usersRepository.queryUserById = () => null;
    expect((await service.submitReportUser(chat)).submitted).toBe(false);
    expect(supportSession.reportEvidence('a', '', 'c', 'm')).toBeNull();
    expect(supportSession.reportEvidence('', 'b', 'c', 'm')).toBeNull();
    expect(insertReportIfAbsent).not.toHaveBeenCalled();
    expect(service.roleNotifications.publish).not.toHaveBeenCalled();
  });

  it('matches accepted members and the actual event chat before submitting once', async () => {
    const { service, supportSession, insertReportIfAbsent } = fixture();
    service.eventsRepository.queryEventRecordById.mockReturnValue({ status: 'A', creatorUserId: 'other' });
    service.activityMembersService.peekMembersByOwner.mockReturnValue([
      { userId: 'a', status: 'accepted' }, { userId: 'b', status: 'pending' },
      { userId: 'b', status: 'accepted', id: 'target' }
    ]);
    const evidence = { ...chat, memberEntryId: 'target', eventId: 'e', eventTitle: 'Game', eventStartAtIso: '2026-04-04' };
    const room = { channelType: 'event', memberIds: ['a', 'b'], ownerId: 'e:slot:1' };
    supportSession.findChatById.mockReturnValue(room);
    expect((await service.submitReportUser(chat)).submitted).toBe(false);
    expect((await service.submitReportUser({ ...evidence, eventId: 'other' })).submitted).toBe(false);
    expect((await service.submitReportUser(evidence)).submitted).toBe(true);
    expect(insertReportIfAbsent.mock.calls[0][0]).toMatchObject({ eventId: 'e', memberEntryId: 'target', sourceText: 'Actual' });
    supportSession.findChatById.mockReturnValue({ ...room, eventId: 'e' });
    insertReportIfAbsent.mockResolvedValue(false);
    expect((await service.submitReportUser(evidence)).message).toContain('already');
    expect(service.roleNotifications.publish).toHaveBeenCalledOnce();
  });

  it('accepts a legacy event organizer report without optional labels', async () => {
    const { service, insertReportIfAbsent } = fixture();
    service.usersRepository.queryUserById = () => ({ id: 'a' });
    service.eventsRepository.queryEventRecordById.mockReturnValue({ status: 'A', adminIds: ['b'] });
    const result = await service.submitReportUser({ userId: 'a', targetUserId: 'b', eventId: 'e', handle: ' ' });
    expect(result.message).toContain('the selected user');
    expect(insertReportIfAbsent.mock.calls[0][0]).toMatchObject({ reporterName: 'a', handle: null, reason: '', details: '' });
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

describe('Local support chats', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('resolves support unread counts, verifies evidence and flushes user and message changes', async () => {
    const member = Object.assign(new UserDto(), { id: 'm', name: 'Member' });
    const users = {
      queryUserById: vi.fn().mockReturnValueOnce(null).mockReturnValue(member),
      upsertUser: vi.fn(record => record), flushToIndexedDb: vi.fn()
    };
    const thread = { id: 'c-support-admin-m', memberIds: ['a', 'm'], unread: 2.7 };
    const message = { messageId: 'message', senderAvatar: { userId: 'm' } };
    const chats = {
      queryChatItemById: vi.fn().mockReturnValue(thread), queryChatMessage: vi.fn().mockReturnValue(message),
      upsertSupportChatMessage: vi.fn(), flushToIndexedDb: vi.fn()
    };
    TestBed.configureTestingModule({ providers: [
      { provide: WorkspaceUsersRepository, useValue: users },
      { provide: WorkspaceChatsRepository, useValue: chats }
    ] });
    const support = TestBed.inject(LocalAdminSupportSessionService);
    expect(support.findUser('unknown')).toBeNull();
    expect(support.findUser('m')?.name).toBe('Member');
    expect((await support.saveUser(member)).name).toBe('Member');
    expect(users.flushToIndexedDb).toHaveBeenCalledOnce();
    expect(support.supportChatSummary(null as never, 'm').hasSupportChat).toBe(false);
    expect(support.supportChatSummary('a', null as never).supportChatUnread).toBe(0);
    expect(chats.queryChatItemById).not.toHaveBeenCalled();
    expect(support.supportChatSummary(' a ', ' m ')).toEqual({
      hasSupportChat: true, supportChatUnread: 2, supportChatId: thread.id
    });
    expect(chats.queryChatItemById).toHaveBeenCalledExactlyOnceWith('a', 'c-support-admin-m');
    expect(support.reportEvidence('a', 'm', thread.id, 'message')).toEqual({ chat: thread, message });
    await support.upsertSupportChatMessage(thread as never, message as never, true);
    expect(chats.upsertSupportChatMessage).toHaveBeenCalledExactlyOnceWith(thread, message, true);
    expect(chats.flushToIndexedDb).toHaveBeenCalledOnce();
  });
});
