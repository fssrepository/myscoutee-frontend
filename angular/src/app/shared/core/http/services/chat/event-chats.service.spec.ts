import { HttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { ACTIVE_PROFILE } from '@fssrepository/myscoutee-base/app/shared/core/base/application-services';
import { SessionService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/session.service';
import { of } from 'rxjs';
import { describe, expect, it } from 'vitest';
import { EventHttpChatsService } from './event-chats.service';

describe('Workspace chat HTTP responses', () => {
  function serviceFor(response: unknown) {
    TestBed.configureTestingModule({ providers: [
      { provide: ACTIVE_PROFILE, useValue: { activeUserId: () => 'me', getUserProfile: () => null } },
      { provide: SessionService, useValue: {} }, { provide: HttpClient, useValue: { get: () => of(response) } }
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
    const [message] = await service.queryChatSharedMessages({
      id: 'trip', title: 'Trip', avatar: '', lastMessage: '', lastSenderId: '', memberIds: [], unread: 0
    }, 'asset');
    expect(message.attachments?.map(item => item.assetType)).toEqual(['Transport', null]);
  });
});
