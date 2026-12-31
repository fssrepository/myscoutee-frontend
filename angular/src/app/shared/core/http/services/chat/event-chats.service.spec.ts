import { HttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { ACTIVE_PROFILE } from '@fssrepository/myscoutee-base/app/shared/core/base/application-services';
import { SessionService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/session.service';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { EventHttpChatsService } from './event-chats.service';

describe('Workspace chat HTTP responses', () => {
  const room = { id: 'trip', title: 'Trip', avatar: '', lastMessage: '', lastSenderId: '', memberIds: [], unread: 0 };
  function serviceFor(response: unknown, userId = 'me') {
    const reply = () => {
      if (response instanceof Error) throw response;
      return of(response);
    };
    TestBed.configureTestingModule({ providers: [
      { provide: ACTIVE_PROFILE, useValue: { activeUserId: () => userId, getUserProfile: () => null } },
      { provide: SessionService, useValue: {} }, { provide: HttpClient, useValue: { get: vi.fn(reply), post: vi.fn(reply) } }
    ] });
    return TestBed.inject(EventHttpChatsService);
  }

  it('keeps event counters, metrics and a separate copy of the navigation target', async () => {
    const group = { id: 'club', name: 'Group' };
    const members = { accepted: 4, pending: 2 };
    const service = serviceFor({
      items: [{ id: 'trip', memberIds: ['me'], metrics: { members, pendingTotal: -2 },
        navigationContext: { eventId: 'trip', group } }],
      total: 1, chatCounters: { contacts: 3.9, event: 2, groupSupport: 5, cases: -1 }
    });
    const page = await service.queryActivitiesChatPage('me', { page: 0, pageSize: 10 });
    expect(page.chatCounters).toMatchObject({ contacts: 3, event: 2, groupSupport: 5, cases: 0 });
    const chat = page.items[0];
    expect(chat.metrics).toMatchObject({ members, pendingTotal: 0 });
    expect(chat.metrics?.members).not.toBe(members);
    expect(chat.navigationContext?.group).toEqual(group);
    expect(chat.navigationContext?.group).not.toBe(group);
  });

  it('keeps recognized asset types when mapping shared messages through the common HTTP reader', async () => {
    const service = serviceFor([{ id: 'message', attachments: [
      { id: 'car', type: 'asset', title: 'Car', assetType: 'Transport' },
      { id: 'unknown', type: 'asset', title: 'Unknown', assetType: 'Other' }
    ] }]);
    const [message] = await service.queryChatSharedMessages(room, 'asset');
    expect(message.attachments?.map(item => item.assetType)).toEqual(['Transport', null]);
  });

  it('passes pending-only and the cursor to the single page request and normalizes member fields', async () => {
    const member = {
      id: 'm', userId: 'ana', name: 'Ana', initials: 'AN', gender: 'woman', status: 'pending', role: 'Manager',
      pendingSource: 'admin', requestKind: 'invite', invitedByActiveUser: true, invitedByUserId: 'me',
      metAtIso: '2026-04-04', actionAtIso: '2026-04-07', metWhere: 'Park', statusText: 'Invited',
      city: 'Paris', avatarUrl: '', profile: { id: 'ana' }
    };
    const service = serviceFor({ items: [member, { id: 'bob', gender: 'man', pendingSource: 'member',
      status: 'disqualified', role: 'Admin', requestKind: 'join', metAtIso: member.metAtIso },
      { requestKind: 'waitlist' }, { requestKind: 'waitlist-invite' }, {}], total: 15.8, nextCursor: ' next ' });
    const page = await service.queryChatMembersPage(' a/b ', {
      page: 1, pageSize: 5, filters: { pendingOnly: true }, cursor: ' before '
    });
    const get = vi.mocked(TestBed.inject(HttpClient).get);
    expect(get).toHaveBeenCalledOnce();
    const [url, options] = get.mock.calls[0];
    expect(url).toMatch(/a%2Fb\/members\/page$/);
    expect(options?.params?.toString()).toContain('limit=5&cursor=before&pendingOnly=true');
    expect(page).toMatchObject({ total: 15, nextCursor: 'next' });
    expect(page.items[0]).toMatchObject(member);
    expect(page.items[1]).toMatchObject({ name: 'bob', userId: 'bob', actionAtIso: member.metAtIso,
      role: 'Admin', pendingSource: 'member', status: 'disqualified' });
    expect(page.items.map(row => row.requestKind)).toEqual(['invite', 'join', 'waitlist', 'waitlist-invite', null]);
    expect(page.items[4]).toMatchObject({ id: 'chat:a/b:chat-member-5', role: 'Member', status: 'accepted',
      pendingSource: null, metWhere: 'Chat', gender: 'man', statusText: 'Chat member', invitedByUserId: null });
    expect(page.items[4].metAtIso).toBe(page.items[4].actionAtIso);
  });

  it('uses the default limit and the returned item count when the total is missing', async () => {
    const service = serviceFor({ items: [{ userId: 'bob' }], nextCursor: ' ' });
    const page = await service.queryChatMembersPage('id', { page: 0, pageSize: 0 });
    expect(page).toMatchObject({ total: 1, nextCursor: null });
    const [, options] = vi.mocked(TestBed.inject(HttpClient).get).mock.calls[0];
    expect(options?.params?.toString()).toContain('limit=16');
    expect(options?.params?.toString()).not.toMatch(/cursor|pendingOnly/);
  });

  const event = { serviceContext: 'event' as const, eventId: ' trip ', targetUserId: ' host ',
    title: ' Test ', lastMessage: ' Hi ' };

  it('short-circuits missing member and support identities, and self-addressed chats', async () => {
    const service = serviceFor({});
    expect(await service.queryChatMembersPage(null!, { page: 0, pageSize: 5 })).toEqual({ items: [], total: 0, nextCursor: null });
    expect(await service.updateSupportCase({ ...room, id: null! }, 'solve')).toBeNull();
    for (const fields of [{ eventId: undefined }, { targetUserId: 'me' }, { targetUserId: null! }]) {
      expect(await service.ensureServiceChat({ ...event, ...fields })).toBeNull();
    }
    const http = TestBed.inject(HttpClient);
    expect(http.get).not.toHaveBeenCalled();
    expect(http.post).not.toHaveBeenCalled();
  });

  it('skips writes when there is no active user', async () => {
    const service = serviceFor({}, '');
    expect(await service.updateSupportCase(room, 'pick')).toBeNull();
    expect(await service.ensureServiceChat(event)).toBeNull();
    expect(TestBed.inject(HttpClient).post).not.toHaveBeenCalled();
  });

  it.each([null, new Error('offline')])('handles absent responses and failed requests (%s)', async response => {
    const service = serviceFor(response);
    expect(await service.queryChatMembersPage('trip', { page: 0, pageSize: 1 })).toEqual({ items: [], total: 0, nextCursor: null });
    expect(await service.updateSupportCase(room, 'pick')).toBeNull();
    expect(await service.ensureServiceChat(event)).toBeNull();
    if (!response) expect(await service.queryChatSharedMessages(room, 'event')).toEqual([]);
  });

  it('sends only the selected case action and maps the returned room', async () => {
    const subEvent = { id: 'walk' };
    const service = serviceFor({ ...room, canLeave: true, navigationContext: { subEvent } });
    const result = await service.updateSupportCase({ ...room, id: ' a/b ' }, 'pick');
    expect(TestBed.inject(HttpClient).post).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(/a%2Fb\/support-case$/), { userId: 'me', action: 'pick' }, expect.anything());
    expect(result).toMatchObject({ canLeave: true, navigationContext: { subEvent }, metrics: null });
    expect(result?.navigationContext?.subEvent).not.toBe(subEvent);
  });

  it('distinguishes organizer chats from support channels and trims optional service identifiers', async () => {
    const service = serviceFor(room);
    expect(await service.ensureServiceChat(event)).toMatchObject({ serviceContext: 'event' });
    const post = vi.mocked(TestBed.inject(HttpClient).post);
    expect(post).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/chats\/service$/),
      { serviceContext: 'event', targetUserId: 'host', eventId: 'trip', subEventId: null, assetId: null,
        title: 'Test', lastMessage: 'Hi', campaignId: null, caseId: null, caseOfferId: null, announcementId: null },
      expect.anything());
    const support = await service.ensureServiceChat({ serviceContext: 'groupSupport', targetUserId: '', title: null!, lastMessage: null! });
    expect(support?.id).toBe(room.id);
    expect(support?.serviceContext).toBeUndefined();
    const offer = { ...event, serviceContext: 'case' as const, caseId: 'case', caseOfferId: 'offer',
      campaignId: 'campaign', announcementId: 'news', subEventId: ' walk ', assetId: ' van ' };
    await service.ensureServiceChat(offer);
    expect(post.mock.calls[2][1]).toMatchObject({ caseId: 'case', caseOfferId: 'offer', subEventId: 'walk', assetId: 'van' });
  });

  it('retains the asset type on outbound attachments only when supplied', () => {
    const service = serviceFor(null);
    const attachment = { id: 'car', type: 'asset' as const, title: 'Car' };
    expect(service['toHttpChatAttachment']({ ...attachment, assetType: 'Transport' }).assetType).toBe('Transport');
    expect(service['toHttpChatAttachment'](attachment).assetType).toBeNull();
  });
});
