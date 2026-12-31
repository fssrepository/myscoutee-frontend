import type { ListQuery as SharedListQuery } from '@fssrepository/myscoutee-components';
import { CONTACTS_TABLE_NAME } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/accounts/profile.entity';
import type { StoredContact } from '../../../../contracts/accounts/contact.interface';
import { CHAT_MESSAGES_TABLE_NAME, CHATS_TABLE_NAME } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/chat/chat.entity';
import type { ChatThreadRecord } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/chat/chat.entity';
import { USERS_TABLE_NAME } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/accounts/user.entity';
import type { WorkspaceUserRecord } from '../../entity/accounts/workspace-user.entity';
import { TestBed } from '@angular/core/testing';

import type * as ContractTypes from '../../../../contracts';
import { COMMUNITY_BASE_GROUP_ID } from '../../../../contracts/groups/group-type';
import type { CommunityCaseRecord } from '../../entity/community/community-case.entity';
import type { ActivityEventRecord } from '../../../../contracts/common/activity.interface';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';

import { EventChatMessageMapper } from '../../mappers/chat/event-chat-message.mapper';
import { ContactsMapper } from '../../../../base/mappers/accounts/contacts.mapper';
import { WorkspaceContactsRepository } from '../accounts/workspace-contacts.repository';
import { LocalContactsService } from '../../services/accounts/contacts.service';
import { SessionService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/session.service';
import { RouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/route-delay.service';
import { WorkspaceChatsRepository } from './workspace-chats.repository';

describe('WorkspaceChatsRepository chat pages', () => {
  let memoryDb: WorkspaceLocalMemoryDb;
  let repository: WorkspaceChatsRepository;

  beforeEach(async () => {
    TestBed.configureTestingModule({});
    memoryDb = TestBed.inject(WorkspaceLocalMemoryDb);
    await memoryDb.whenReady();
    repository = TestBed.inject(WorkspaceChatsRepository);
  });

  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('restricts the local blocked list and direct profile reads to the correct viewer', async () => {
    for (const id of ['one', 'two', 'third']) seedUser(user(id));
    const service = TestBed.inject(LocalContactsService);
    const viewer = vi.spyOn(TestBed.inject(SessionService), 'activeUserId');
    vi.spyOn(TestBed.inject(RouteDelayService), 'waitForRouteDelay').mockResolvedValue(undefined);
    repository.setPersonalBlock('one', 'two', true);
    for (const [actor, peer] of [['one', 'two'], ['two', 'one']]) {
      viewer.mockReturnValue(actor);
      const page = await service.blockedPage(pageRequest({}));
      expect(page.total).toBe(actor === 'one' ? 1 : 0);
      if (actor === 'one') {
        expect(page.items[0].id).toBe('two');
        expect(Object.keys(page.items[0]).sort()).toEqual(['avatarUrl', 'city', 'id', 'initials', 'name']);
      }
      expect(await service.loadContactProfile(peer)).toEqual({ user: null, experiences: [] });
    }
    viewer.mockReturnValue('third');
    expect((await service.loadContactProfile('two')).user?.id).toBe('two');
    repository.setPersonalBlock('one', 'two', false);
    viewer.mockReturnValue('one');
    expect((await service.blockedPage(pageRequest({}))).total).toBe(0);
    expect((await service.loadContactProfile('two')).user?.id).toBe('two');
  });

  it('hides saved contacts both ways and keeps private edits independent of a block', () => {
    const contacts = TestBed.inject(WorkspaceContactsRepository);
    for (const id of ['one', 'two', 'third']) seedUser(user(id));
    const pairs = [['one', 'two'], ['two', 'one'], ['third', 'one']];
    for (const [owner, peer] of pairs) {
      contacts.replaceContactRecordsForUser(owner, ContactsMapper.toStoredContacts([{ id: 'entry', userId: peer }]));
    }
    const count = (id: string) => memoryDb.read()[USERS_TABLE_NAME].byId[id].activities.contacts;
    repository.setPersonalBlock('one', 'two', true);
    for (const id of ['one', 'two']) {
      expect(contacts.queryContactRecordsByUser(id)).toEqual([]);
      expect(count(id)).toBe(0);
    }
    expect(contacts.queryContactRecordsByUser('third')[0].userId).toBe('one');
    contacts.replaceContactRecordsForUser('one', ContactsMapper.toStoredContacts([{ id: 'manual' }]));
    contacts.deleteContactRecord('two', 'entry');
    expect(repository.isHiddenPeer('one', 'two')).toBe(true);
    repository.setPersonalBlock('one', 'two', false);
    expect(contacts.queryContactRecordsByUser('one').map(row => row.id)).toEqual(['manual', 'entry']);
    expect(count('one')).toBe(2);
    expect(count('two')).toBe(0);
  });

  it('pages archived messages with equal timestamps without repeating boundary rows', () => {
    for (const id of ['host', 'guest']) seedUser(user(id));
    const at = '2026-03-10T12:00:00Z';
    const rows = ['host', 'guest'].map(owner => chat('child', owner, 'optionalSubEvent', at,
      { ownerId: 'stage', memberIds: ['host', 'guest'] }));
    seedChats(rows);
    const ids = ['03', '01', '05', '02', '04'];
    // Seed a stored tie. Live local sends advance a stale clock before persistence.
    memoryDb.write(state => ({
      ...state,
      [CHAT_MESSAGES_TABLE_NAME]: ids.reduce((table, id) => EventChatMessageMapper.upsertMessageRecord(
        table, EventChatMessageMapper.toRecord('guest', 'child', {
          id, sender: 'host', senderAvatar: { id: 'host', initials: 'H', gender: 'woman' },
          mine: false, text: id, time: '12:00', sentAtIso: at, readBy: []
        })
      ), state[CHAT_MESSAGES_TABLE_NAME])
    }));
    repository.leaveActivityRoom({ ownerType: 'subEvent', ownerId: 'stage' }, 'guest', at);
    const archived = repository.queryChatItemById('guest', 'child', true)!;
    const page = (cursor: string | null) => repository.queryChatMessagesPage(archived, pageRequest({ pageSize: 2, cursor }));
    const first = page(null);
    const second = page(first.nextCursor);
    const last = page(second.nextCursor);
    expect(first.items.concat(second.items, last.items).map(row => row.id)).toEqual(['05', '04', '03', '02', '01']);
    expect(last.nextCursor).toBeNull();
    expect(archived.unread).toBe(0);
  });

  it('opens account contacts across group selection without exposing account event or support chats', () => {
    seedUser(user('contact-a')); seedUser(user('contact-b'));
    seedUser({...user('group-a'), accountUserId: 'contact-a', workspaceGroupId: 'group'});
    memoryDb.write(state => ({...state, [CONTACTS_TABLE_NAME]: {
      ownerUserIds: ['contact-a'], byOwnerUserId: {'contact-a': [{userId: 'contact-b'} as StoredContact]}
    }}));
    const access = TestBed.inject(WorkspaceContactsRepository);
    const pending = access.changeChatAccess('contact-a', 'contact-b', 'request');
    access.changeChatAccess('contact-b', 'contact-a', 'approve', pending.version);
    const direct = repository.ensureContactChat('group-a', 'contact-b');
    expect(direct.ownerUserId).toBe('contact-a');
    expect(direct.memberIds).toEqual(['contact-a', 'contact-b']);
    expect(repository.queryChatItemById('group-a', direct.id)?.id).toBe(direct.id);
    expect(repository.ensureContactChat('contact-a', 'contact-b').id).toBe(direct.id);
    seedChats([chat('base-event', 'contact-a', 'mainEvent', '2026-09-26T10:00:00Z'),
      chat('base-support', 'contact-a', 'appSupport', '2026-09-26T10:00:00Z')]);
    expect(repository.queryChatItemById('group-a', 'base-event')).toBeNull();
    expect(repository.queryChatItemById('group-a', 'base-support')).toBeNull();
    expect(repository.queryActivitiesChatPage('group-a', pageRequest({})).items).toEqual([]);
  });

  it('deletes only the owner’s contact and rejects stale approval after leaving', () => {
    seedUser(user('contact-a'));
    seedUser(user('contact-b'));
    const access = TestBed.inject(WorkspaceContactsRepository);
    access.replaceContactRecordsForUser('contact-a', ContactsMapper.toStoredContacts([{ id: 'entry-b', userId: 'contact-b' }]));
    access.replaceContactRecordsForUser('contact-b', ContactsMapper.toStoredContacts([{ id: 'entry-a', userId: 'contact-a' }]));
    const pending = access.changeChatAccess('contact-a', 'contact-b', 'request');
    access.changeChatAccess('contact-b', 'contact-a', 'approve', pending.version);
    const room = repository.ensureContactChat('contact-a', 'contact-b');

    expect(access.deleteContactRecord('contact-a', 'entry-b')).toEqual([]);
    expect(access.queryContactRecordsByUser('contact-b')[0].userId).toBe('contact-a');
    expect(access.isChatApproved('contact-a', 'contact-b')).toBe(true);
    expect(repository.ensureContactChat('contact-a', 'contact-b').id).toBe(room.id);

    repository.leaveChat('contact-b', room.id);
    expect(() => access.changeChatAccess('contact-b', 'contact-a', 'approve', pending.version)).toThrow();
    expect(repository.queryChatItemById('contact-b', room.id)).toBeNull();
    expect(repository.queryChatItemById('contact-a', room.id)?.id).toBe(room.id);
  });

  it('keeps a second approved direct chat separate when adding its peer to a conversation', () => {
    for (const id of ['contact-a', 'contact-b', 'contact-c', 'contact-d', 'outsider']) seedUser(user(id));
    const contacts = ['contact-b', 'contact-c', 'contact-d'].map(id => ({ userId: id } as StoredContact));
    memoryDb.write(state => ({ ...state, [CONTACTS_TABLE_NAME]: {
      ownerUserIds: ['contact-a'], byOwnerUserId: { 'contact-a': contacts }
    } }));
    const access = TestBed.inject(WorkspaceContactsRepository);
    const request = access.changeChatAccess('contact-a', 'contact-b', 'request');
    access.changeChatAccess('contact-b', 'contact-a', 'approve', request.version);
    const direct = repository.ensureContactChat('contact-a', 'contact-b');
    expect(direct.channelType).toBe('contact');
    expect(direct.eventId).toBeUndefined();
    expect(repository.queryChatItemById('contact-b', direct.id)?.memberIds).toEqual(['contact-a', 'contact-b']);
    expect(repository.ensureContactChat('contact-a', 'contact-b').id).toBe(direct.id);
    const invitationConsent = access.changeChatAccess('contact-a', 'contact-c', 'request');
    access.changeChatAccess('contact-c', 'contact-a', 'approve', invitationConsent.version);
    const requested = repository.addContactChatMembers('contact-a', direct.id, ['contact-c', 'outsider']);
    expect(requested.memberIds).toEqual(['contact-a', 'contact-b']);
    expect(requested.pendingMemberIds).toEqual(['contact-c','outsider']);
    expect(repository.queryChatItemById('outsider', direct.id)).toBeNull();
    expect(repository.queryChatItemById('contact-c', direct.id)).toBeNull();
    repository.addContactChatMembers('contact-b',direct.id,['outsider']);
    const pending = access.queryChatAccess('outsider').filter(row=>row.groupChatId===direct.id);
    expect(pending).toHaveLength(1);
    const invite = access.queryChatAccess('contact-c').find(row => row.groupChatId === direct.id)!;
    access.changeChatAccess('contact-c','contact-a','approve',invite.version,{ groupChatId:direct.id });
    const updated = repository.queryChatItemById('contact-a',direct.id)!;
    expect(updated.contactGroup).toBe(true);
    expect(updated.pendingMemberIds).toEqual(['outsider']);
    expect(updated.memberIds).toEqual(['contact-a', 'contact-b', 'contact-c']);
    expect(repository.queryChatItemById('contact-c', direct.id)?.memberIds).toEqual(updated.memberIds);
    const page = repository.queryActivitiesChatPage('contact-a', pageRequest({ filters: {chatContextFilter: 'contacts'} }));
    expect(page.items).toHaveLength(2);
    expect(page.items.find(item => item.id === direct.id)?.memberIds).toEqual(updated.memberIds);
    const second = page.items.find(item => item.id !== direct.id)!;
    expect(second.memberIds).toEqual(['contact-a', 'contact-c']);
    expect(repository.ensureContactChat('contact-c', 'contact-a').id).toBe(second.id);
    expect(repository.queryChatItemById('contact-b', second.id)).toBeNull();
    const created = memoryDb.read()[CHATS_TABLE_NAME].byId['contact-a:' + direct.id];
    repository.addContactChatMembers('contact-c', direct.id, ['contact-d']);
    const last = access.queryChatAccess('contact-d').find(row => row.groupChatId === direct.id)!;
    access.changeChatAccess('contact-d', 'contact-c', 'approve', last.version, { groupChatId: direct.id });
    const copy = memoryDb.read()[CHATS_TABLE_NAME].byId['contact-d:' + direct.id];
    expect(copy).toMatchObject({
      createdBy: 'contact-a', createdAtIso: request.requestedAtIso, groupCreatedBy: 'contact-a',
      groupCreatedAtIso: created.groupCreatedAtIso, invitedByUserId: 'contact-c', invitedAtIso: last.requestedAtIso
    });
  });

  it('sends one persisted share to both contact members and deletes the old message in both copies', () => {
    for (const id of ['share-a', 'share-b', 'share-c']) seedUser(user(id));
    memoryDb.write(state => ({ ...state, [CONTACTS_TABLE_NAME]: {
      ownerUserIds: ['share-a'], byOwnerUserId: {
        'share-a': ['share-b', 'share-c'].map(userId => ({ userId } as StoredContact))
      }
    } }));
    const access = TestBed.inject(WorkspaceContactsRepository);
    const request = access.changeChatAccess('share-a', 'share-b', 'request');
    access.changeChatAccess('share-b', 'share-a', 'approve', request.version);
    const direct = repository.ensureContactChat('share-a', 'share-b');
    const before = memoryDb.read()[USERS_TABLE_NAME].byId['share-b'].activities.chats ?? 0;
    const message: ContractTypes.ChatMessageDto = { id: 'shared-stable-id', clientId: 'shared-stable-id',
      sender: 'Sender', senderAvatar: {id: 'share-a', initials: 'SA', gender: 'man'}, text: '',
      time: '10:00', sentAtIso: '2026-09-25T10:00:00Z', mine: true, readBy: [],
      attachments: [{ id: 'attachment', type: 'event', entityId: 'event', title: 'Shared event' }] };
    repository.appendChatMessage(direct, message);
    repository.appendChatMessage(direct, message);
    const recipient = repository.queryChatItemById('share-b', direct.id)!;
    expect(recipient.unread).toBe(1);
    expect(memoryDb.read()[USERS_TABLE_NAME].byId['share-b'].activities.chats).toBe(before + 1);
    expect(memoryDb.read()[USERS_TABLE_NAME].byId['share-b'].activities.chat?.contacts).toBe(1);
    expect(repository.queryChatSharedMessages(direct, 'event').map(item => item.id)).toEqual([message.id]);
    expect(repository.queryChatSharedMessages(recipient, 'event')).toEqual([]);
    expect(repository.queryChatMessagesPage(recipient, pageRequest({})).items[0].mine).toBe(false);
    expect(() => repository.updateChatMessage(recipient, message.id, {deleted: true})).toThrow();
    repository.updateChatMessage(direct, message.id, {deleted: true});
    expect(repository.queryChatSharedMessages(direct, 'event')).toEqual([]);
    const deleted = repository.queryChatMessagesPage(recipient, pageRequest({})).items[0];
    expect(deleted.deletedAtIso).toBeTruthy();
    expect(deleted.deletedByUserId).toBe('share-a');
    // A new contact sees the existing deleted history without a fabricated unread count.
    const invitationConsent = access.changeChatAccess('share-a', 'share-c', 'request');
    access.changeChatAccess('share-c', 'share-a', 'approve', invitationConsent.version);
    repository.addContactChatMembers('share-a', direct.id, ['share-c']);
    const invite = access.queryChatAccess('share-c').find(row => row.groupChatId === direct.id)!;
    access.changeChatAccess('share-c','share-a','approve',invite.version,{ groupChatId:direct.id });
    const invited = repository.queryChatItemById('share-c', direct.id)!;
    expect(invited.unread).toBe(0);
    expect(repository.queryChatMessagesPage(invited, pageRequest({})).items[0].deletedAtIso).toBe(deleted.deletedAtIso);
    expect(repository.queryChatMessagesPage(invited, pageRequest({})).items[0].mine).toBe(false);
  });

  it('persists peer read receipts in every existing owner copy without changing other unread counts', () => {
    for (const id of ['read-a','read-b']) seedUser(user(id));
    memoryDb.write(state => ({...state,[CONTACTS_TABLE_NAME]:{ownerUserIds:['read-a'],byOwnerUserId:{'read-a':[{userId:'read-b'} as StoredContact]}}}));
    const access=TestBed.inject(WorkspaceContactsRepository);
    const pending=access.changeChatAccess('read-a','read-b','request');
    access.changeChatAccess('read-b','read-a','approve',pending.version);
    const sender=repository.ensureContactChat('read-a','read-b');
    const message:ContractTypes.ChatMessageDto={id:'read-receipt-message',sender:'Reader A',senderAvatar:{id:'read-a',initials:'RA',gender:'man'},text:'Please read',time:'10:00',sentAtIso:'2026-10-11T10:00:00Z',mine:true,readBy:[]};
    repository.appendChatMessage(sender,message);
    const peer=repository.queryChatItemById('read-b',sender.id)!;
    const senderUnread=sender.unread;
    const beforeCounter=memoryDb.read().users.byId['read-b'].activities.chats??0;
    const order=[...memoryDb.read().chatMessages.ids];
    expect(repository.markChatRead(peer,'read-b',[message.id])?.messageIds).toEqual([message.id]);
    for(const owner of [sender,peer]) {
      expect(repository.queryChatMessagesPage(owner,pageRequest({})).items.find(item=>item.id===message.id)?.readBy.map(reader=>reader.id)).toEqual(['read-b']);
    }
    expect(repository.queryChatItemById('read-a',sender.id)?.unread).toBe(senderUnread);
    expect(repository.queryChatItemById('read-b',sender.id)?.unread).toBe(0);
    expect(memoryDb.read().users.byId['read-b'].activities.chats).toBe(beforeCounter-1);
    expect(repository.markChatRead(peer,'read-b',[message.id])).toBeNull();
    expect(memoryDb.read().users.byId['read-b'].activities.chats).toBe(beforeCounter-1);
    expect(memoryDb.read().chatMessages.ids).toEqual(order);
  });

  it('rejects a saved contact from a different workspace', () => {
    seedUser(user('contact-a'));
    seedUser({ ...user('contact-b'), workspaceGroupId: 'other' });
    memoryDb.write(state => ({ ...state, [CONTACTS_TABLE_NAME]: {
      ownerUserIds: ['contact-a'], byOwnerUserId: { 'contact-a': [{ userId: 'contact-b' } as StoredContact] }
    } }));
    expect(() => repository.ensureContactChat('contact-a', 'contact-b')).toThrow();
  });

  it('keeps moderation support-message retries from incrementing unread counters twice', () => {
    const ownerId = 'moderation-retry-owner';
    seedUser(user(ownerId));
    const thread = chat('moderation-retry-chat', ownerId, 'appSupport', '2026-09-22T10:00:00Z');
    const message: ContractTypes.ChatMessageDto = {
      id: 'content-moderation:one-command', sender: 'Admin',
      senderAvatar: { id: 'admin', initials: 'AD', gender: 'system' },
      text: 'Please review this photo.', time: '10:00', sentAtIso: thread.dateIso!,
      mine: false, readBy: []
    };
    const before = memoryDb.read()[USERS_TABLE_NAME].byId[ownerId].activities.chats ?? 0;
    repository.upsertSupportChatMessage(thread, message, true);
    repository.upsertSupportChatMessage(thread, message, true);
    expect(repository.queryChatItemById(ownerId, thread.id)?.unread).toBe(1);
    expect(memoryDb.read()[USERS_TABLE_NAME].byId[ownerId].activities.chats).toBe(before + 1);
  });

  it('pages all IndexedDB chat categories by date', () => {
    seedChats([
      chat('chat-event', 'user-1', 'mainEvent', '2026-05-01T10:00:00Z'),
      chat('chat-sub-event', 'user-1', 'optionalSubEvent', '2026-05-02T10:00:00Z'),
      chat('chat-group', 'user-1', 'groupSubEvent', '2026-05-03T10:00:00Z'),
      chat('chat-service', 'user-1', 'serviceEvent', '2026-05-04T10:00:00Z'),
      chat('chat-general', 'user-1', 'general', '2026-05-05T10:00:00Z')
    ]);

    const firstPage = repository.queryActivitiesChatPage('user-1', pageRequest({ pageSize: 2 }));
    const secondPage = repository.queryActivitiesChatPage('user-1', pageRequest({
      pageSize: 2,
      cursor: firstPage.nextCursor
    }));

    expect(firstPage.total).toBe(5);
    expect(firstPage.items.map(item => item.id)).toEqual(['chat-general', 'chat-service']);
    expect(secondPage.items.map(item => item.id)).toEqual(['chat-group', 'chat-sub-event']);
  });

  it('keeps hidden channels out of Lite All before counting and paging the SmartList', () => {
    const types: NonNullable<ChatThreadRecord['channelType']>[] = [
      'mainEvent', 'contact', 'groupSubEvent', 'appSupport', 'serviceEvent', 'optionalSubEvent',
      'supportCase', 'groupSupport', 'campaign', 'case', 'general'
    ];
    seedChats(types.map((type, i) => chat(type, 'user-1', type, new Date(2026, 0, i + 1).toISOString())));
    const all = pageRequest({ pageSize: 2, filters: { chatContextFilter: ['contacts', 'appSupport'] } });
    const first = repository.queryActivitiesChatPage('user-1', all);
    expect(first.total).toBe(3);
    expect(first.items.map(item => item.id)).toEqual(['supportCase', 'appSupport']);
    expect(first.nextCursor).toBeTruthy();
    const last = repository.queryActivitiesChatPage('user-1', { ...all, page: 1, cursor: first.nextCursor! });
    expect(last.total).toBe(3);
    expect(last.items.map(item => item.id)).toEqual(['contact']);
    expect(last.nextCursor).toBeNull();
    expect(repository.queryActivitiesChatPage('user-1', pageRequest({})).total).toBe(types.length);
  });

  it('filters the IndexedDB chat page by service category only', () => {
    seedChats([
      chat('chat-event', 'user-1', 'mainEvent', '2026-05-01T10:00:00Z'),
      chat('chat-service-one', 'user-1', 'serviceEvent', '2026-05-02T10:00:00Z'),
      chat('chat-group', 'user-1', 'groupSubEvent', '2026-05-03T10:00:00Z'),
      chat('chat-service-two', 'user-1', 'serviceEvent', '2026-05-04T10:00:00Z')
    ]);

    const page = repository.queryActivitiesChatPage('user-1', pageRequest({
      filters: {
        chatContextFilter: 'service'
      },
      pageSize: 10
    }));

    expect(page.total).toBe(2);
    expect(page.items.map(item => item.id)).toEqual(['chat-service-two', 'chat-service-one']);
    expect(page.items.every(item => item.channelType === 'serviceEvent')).toBe(true);
  });

  it('filters admin support cases from IndexedDB without exposing them to normal users', () => {
    seedChats([
      chat('support-pending', 'reporter-1', 'supportCase', '2026-05-01T10:00:00Z', {
        ownerId: 'support-pending',
        supportCase: {
          status: 'pending',
          assignee: null,
          updatedAtIso: '2026-05-01T10:00:00Z'
        }
      }),
      chat('support-picked', 'reporter-2', 'supportCase', '2026-05-02T10:00:00Z', {
        ownerId: 'support-picked',
        supportCase: {
          status: 'picked',
          assignee: null,
          updatedAtIso: '2026-05-02T10:00:00Z'
        }
      }),
      chat('normal-service', 'user-1', 'serviceEvent', '2026-05-03T10:00:00Z')
    ]);

    const adminPendingPage = repository.queryActivitiesChatPage('admin-demo-ava', pageRequest({
      filters: {
        adminServiceOnly: true,
        chatContextFilter: 'service',
        supportCaseFilter: 'pending'
      },
      pageSize: 10
    }));
    const normalUserPage = repository.queryActivitiesChatPage('user-1', pageRequest({
      filters: {
        adminServiceOnly: true,
        chatContextFilter: 'service',
        supportCaseFilter: 'pending'
      },
      pageSize: 10
    }));

    expect(adminPendingPage.total).toBe(1);
    expect(adminPendingPage.items[0]?.id).toBe('support-pending');
    expect(adminPendingPage.items[0]?.ownerUserId).toBe('admin-demo-ava');
    expect(normalUserPage.total).toBe(0);
  });

  it('applies date ranges before paging IndexedDB chat rows', () => {
    seedChats([
      chat('chat-old', 'user-1', 'mainEvent', '2026-05-01T10:00:00Z'),
      chat('chat-middle', 'user-1', 'groupSubEvent', '2026-05-02T10:00:00Z'),
      chat('chat-new', 'user-1', 'serviceEvent', '2026-05-03T10:00:00Z')
    ]);

    const page = repository.queryActivitiesChatPage('user-1', pageRequest({
      pageSize: 10,
      rangeStart: '2026-05-02T00:00:00Z',
      rangeEnd: '2026-05-02T23:59:59Z'
    }));

    expect(page.total).toBe(1);
    expect(page.items.map(item => item.id)).toEqual(['chat-middle']);
  });

  it('materializes an empty published-event channel without changing attention counters', () => {
    const ownerUserId = 'user-publish-counter-test';
    const owner = user(ownerUserId);
    seedUser(owner);
    const originalChats = owner.activities.chats ?? 0;
    const originalEventChats = owner.activities.chat?.event ?? 0;
    const event = {
      id: 'event-publish-chat-test',
      title: 'Published Event',
      acceptedMemberUserIds: [ownerUserId],
      adminIds: [ownerUserId]
    } as ActivityEventRecord;

    const firstAdded = repository.syncPublishedMainEventChat(event, ownerUserId);
    const repeatedAdded = repository.syncPublishedMainEventChat(event, ownerUserId);

    const chatRecord = repository.queryChatItemById(ownerUserId, 'c-context-main-event-publish-chat-test');
    expect(chatRecord).toMatchObject({
      lastMessage: '',
      lastSenderId: null,
      unread: 0,
      channelType: 'mainEvent',
      ownerId: event.id,
      eventId: event.id,
      ownerStatus: 'A'
    });
    expect(firstAdded).toBe(true);
    expect(repeatedAdded).toBe(false);
    const publishedOwner = memoryDb.read()[USERS_TABLE_NAME].byId[ownerUserId];
    expect(publishedOwner.activities.chats).toBe(originalChats);
    expect(publishedOwner.activities.chat?.all).toBe(originalChats);
    expect(publishedOwner.activities.chat?.event).toBe(originalEventChats);
  });

  it('adds an invitee to the event chat only after acceptance, even when the channel already exists', () => {
    seedUser(user('host'));
    seedUser(user('guest'));
    const event = {
      id: 'chat-invitation', title: 'Invitation', adminIds: ['host'],
      acceptedMemberUserIds: ['host'], pendingMemberUserIds: ['guest']
    } as ActivityEventRecord;
    const chatId = 'c-context-main-chat-invitation';
    const members = () => repository.queryChatMembersPage(repository.queryChatItemById('host', chatId)!, { page: 0, pageSize: 10 }).items.map(row => row.userId);

    repository.syncPublishedMainEventChat(event);
    expect(repository.queryChatItemById('guest', chatId)).toBeNull();
    expect(members()).toEqual(['host']);

    repository.syncPublishedMainEventChat({ ...event, acceptedMemberUserIds: ['host', 'guest'], pendingMemberUserIds: [] });
    expect(repository.queryChatItemById('guest', chatId)?.memberIds).toEqual(['guest', 'host']);
    expect(members()).toEqual(['guest', 'host']);
    repository.setPersonalBlock('guest', 'host', true);
    expect(members()).toEqual(['host']);
    const guest = repository.queryChatItemById('guest', chatId)!;
    expect(guest.title).toBe('Invitation');
    expect(repository.queryChatMembersPage(guest, { page: 0, pageSize: 1 }))
      .toMatchObject({ total: 1, nextCursor: null, items: [{ userId: 'guest' }] });
    repository.setPersonalBlock('guest', 'host', false);
    expect(members()).toEqual(['guest', 'host']);
  });

  it('appends one event system message to every owner copy and updates stored attention counters once', () => {
    const eventId = 'event-member-approval-chat-test';
    const casey = user('casey');
    const riley = { ...user('riley'), name: 'Riley' };
    seedUser(casey);
    seedUser(riley);
    repository.syncPublishedMainEventChat({
      id: eventId,
      title: 'Approval Event',
      acceptedMemberUserIds: ['casey', 'riley'],
      adminIds: ['casey']
    } as ActivityEventRecord);

    const sentAtIso = '2026-08-14T13:31:15.045Z';
    expect(repository.appendEventSystemMessage(
      eventId,
      'riley',
      'joined the event.',
      'member-joined',
      sentAtIso
    )).toBe(2);
    expect(repository.appendEventSystemMessage(
      eventId,
      'riley',
      'joined the event.',
      'member-joined',
      sentAtIso
    )).toBe(0);

    for (const userId of ['casey', 'riley']) {
      const chatRecord = repository.queryChatItemById(userId, `c-context-main-${eventId}`);
      const storedUser = memoryDb.read()[USERS_TABLE_NAME].byId[userId];
      expect(chatRecord).toMatchObject({
        unread: 1,
        lastMessage: 'Riley joined the event.',
        lastSenderId: 'system'
      });
      expect(storedUser.activities.chats).toBe((user(userId).activities.chats ?? 0) + 1);
      expect(storedUser.activities.chat?.all).toBe((user(userId).activities.chat?.all ?? user(userId).activities.chats ?? 0) + 1);
      expect(storedUser.activities.chat?.event).toBe((user(userId).activities.chat?.event ?? 0) + 1);
      expect(repository.queryChatMessagesPage(chatRecord!, pageRequest({ pageSize: 10 })).total).toBe(1);
    }
  });

  it('shows names on active membership notices and hides them from a blocked peer after departure', () => {
    for (const id of ['alex', 'bea', 'chris']) seedUser({ ...user(id), name: id });
    const id = 'notice-check';
    const sync = (members: string[]) => repository.syncPublishedMainEventChat({
      id, title: 'Event', acceptedMemberUserIds: members, adminIds: ['chris']
    } as ActivityEventRecord);
    sync(['alex', 'bea', 'chris']);
    repository.appendEventSystemMessage(id, 'alex', 'joined the event.', 'member-joined', '2026-08-14T13:31:15.045Z');
    repository.setPersonalBlock('bea', 'alex', true);
    const room = (viewer: string) => repository.queryChatItemById(viewer, 'c-context-main-' + id)!;
    const history = (viewer: string) => repository.queryChatMessagesPage(room(viewer), pageRequest({})).items;
    expect(room('bea').lastMessage).toBe('alex joined the event.');
    const notice = history('bea')[0];
    expect(notice.text).toBe('alex joined the event.');
    repository.appendChatMessage(room('chris'), {
      id: 'welcome', sender: 'chris', senderAvatar: { id: 'chris', initials: 'C', gender: 'man' },
      mine: true, text: 'Welcome', time: '13:32', sentAtIso: '2026-08-14T13:32:00.000Z', readBy: [],
      replyTo: { id: notice.id, sender: 'System', text: notice.text }
    });
    sync(['bea', 'chris']);
    repository.appendEventSystemMessage(id, 'alex', 'left the event.', 'member-left', '2026-08-14T13:33:00.000Z');
    for (const [viewer, subject] of [['bea', 'A member'], ['chris', 'alex']]) {
      expect(room(viewer).lastMessage).toBe(subject + ' left the event.');
      const rows = history(viewer);
      expect(rows.find(row => row.id === notice.id)?.text).toBe(subject + ' joined the event.');
      expect(rows.find(row => row.id === 'welcome')?.replyTo?.text).toBe(subject + ' joined the event.');
    }
  });

  it('keeps an old membership action readable without the embedded name in archived messages and quotes', () => {
    for (const id of ['alex', 'bea']) seedUser(user(id));
    const eventId = 'legacy';
    const at = '2026-03-10T12:00:00Z';
    const body = 'Alex Morgan joined the event.';
    const room = chat('room', 'bea', 'mainEvent', at, { ownerId: eventId, memberIds: ['alex', 'bea'] });
    seedChats([room]);
    repository.appendEventSystemMessage(eventId, '', body, 'member-joined', at);
    const notice = repository.queryChatMessagesPage(room, pageRequest({})).items[0];
    expect(notice.text).toBe(body);
    repository.appendChatMessage(room, {
      id: 'welcome', sender: 'bea', senderAvatar: { id: 'bea', initials: 'B', gender: 'woman' },
      mine: true, text: 'Welcome', time: '12:01', sentAtIso: '2026-03-10T12:01:00Z', readBy: [],
      replyTo: { id: notice.id, sender: 'System', text: body }
    });
    repository.syncExistingEventChat({ id: eventId, acceptedMemberUserIds: ['alex'], adminIds: ['alex'] } as ActivityEventRecord);
    const archived = repository.queryChatItemById('bea', room.id, true)!;
    expect(archived.archivedAtIso).toBeTruthy();
    const rows = repository.queryChatMessagesPage(archived, pageRequest({})).items;
    expect(rows.find(row => row.id === notice.id)?.text).toBe('A member joined the event.');
    expect(rows.find(row => row.id === 'welcome')?.replyTo?.text).toBe('A member joined the event.');
  });

  it('joins only the accepted child room once and starts with no unread messages', () => {
    const now = '2026-03-10T12:00:00Z';
    seedChats(['stage', 'other'].map(id => chat(id, 'peer', 'optionalSubEvent', now,
      { ownerId: id, memberIds: ['peer'], unread: 4, lastMessage: 'Welcome' })));
    for (let i = 0; i < 2; i++) {
      repository.joinActivityRooms([{ ownerType: 'subEvent', ownerId: 'stage' }], 'me');
    }
    expect(memoryDb.read()[CHATS_TABLE_NAME].ids).toHaveLength(3);
    expect(repository.queryChatItemById('me', 'stage')).toMatchObject({
      lastMessage: 'Welcome', unread: 0, memberIds: ['peer', 'me']
    });
    expect(repository.queryChatItemById('peer', 'stage')?.memberIds).toEqual(['peer', 'me']);
    expect(repository.queryChatItemById('me', 'other')).toBeNull();
  });

  it('leaves a child room once without changing the parent chat', () => {
    for (const id of ['me', 'peer']) seedUser(user(id));
    const owners = ['me', 'peer'];
    const now = '2026-03-10T12:00:00Z';
    seedChats(owners.flatMap(id => [
      chat('parent', id, 'mainEvent', now, { ownerId: 'event', memberIds: owners }),
      chat('child', id, 'groupSubEvent', now, { ownerId: 'stage', memberIds: owners, unread: 2 })
    ]));
    const before = memoryDb.read()[CHATS_TABLE_NAME].byId['me:parent'];
    const leave = () => repository.leaveActivityRoom({ ownerType: 'group', ownerId: 'stage' }, 'me', now);
    leave();
    const archived = memoryDb.read()[CHATS_TABLE_NAME].byId['me:child'];
    expect(archived).toMatchObject({ archivedAtIso: now, unread: 0 });
    expect(repository.queryChatItemById('peer', 'child')?.memberIds).toEqual(['peer']);
    expect(repository.queryChatItemById('me', 'child')).toBeNull();
    leave();
    expect(memoryDb.read()[CHATS_TABLE_NAME].byId['me:child']).toEqual(archived);
    expect(memoryDb.read()[CHATS_TABLE_NAME].byId['me:parent']).toEqual(before);
    repository.joinActivityRooms([{ ownerType: 'group', ownerId: 'stage' }], 'me');
    expect(repository.queryChatItemById('me', 'child')?.memberIds).toEqual(['peer', 'me']);
    expect(repository.queryChatItemById('peer', 'child')?.memberIds).toEqual(['peer', 'me']);
    expect(memoryDb.read()[CHATS_TABLE_NAME].byId['me:parent']).toEqual(before);
  });

  it('keeps the original room ID when the linked event has a different ID', () => {
    const owners = ['host', 'guest'];
    const room = 'stored-room';
    const id = 'event-1';
    seedChats(owners.map(owner => chat(room, owner, 'mainEvent', '2026-03-10T12:00:00Z',
      { ownerId: id, eventId: id, memberIds: owners })));
    const event = { id, title: 'Event', acceptedMemberUserIds: ['host'], adminIds: ['host'] } as ActivityEventRecord;
    repository.syncExistingEventChat(event);
    expect(repository.queryChatItemById('guest', room)).toBeNull();
    expect(repository.queryChatItemById('host', room)?.memberIds).toEqual(['host']);
    repository.syncPublishedMainEventChat({ ...event, acceptedMemberUserIds: owners });
    expect(repository.queryChatItemById('guest', room)?.memberIds).toContain('host');
    expect(memoryDb.read()[CHATS_TABLE_NAME].ids).toHaveLength(2);
  });

  it('leaves an event without a chat unchanged when the roster shrinks', () => {
    repository.syncExistingEventChat({
      id: 'no-chat', title: 'No chat', adminIds: ['host'], acceptedMemberUserIds: ['host']
    } as ActivityEventRecord);
    expect(repository.queryChatItemById('host', 'c-context-main-no-chat')).toBeNull();
  });

  it('freezes the departing owner copy until acceptance and restores missed history on rejoin', () => {
    for (const id of ['host', 'guest']) seedUser(user(id));
    const id = 'archive-check';
    const chatId = 'c-context-main-' + id;
    const event = (accepted: boolean) => ({
      id, title: 'Event', acceptedMemberUserIds: accepted ? ['guest'] : [], adminIds: ['host'],
      pendingMemberUserIds: accepted ? [] : ['guest']
    } as ActivityEventRecord);
    const sync = (accepted: boolean) => repository.syncPublishedMainEventChat(event(accepted), 'guest');
    const stored = () => Object.values(memoryDb.read()[CHATS_TABLE_NAME].byId)
      .filter(row => row.id === chatId && row.ownerUserId === 'guest');
    const unread = () => memoryDb.read()[USERS_TABLE_NAME].byId['guest'].activities.chats ?? 0;
    const initial = unread();
    expect(sync(true)).toBe(true);
    repository.appendEventSystemMessage(id, 'guest', 'joined the event.', 'member-joined', '2026-08-14T13:31:00.000Z');
    const original = repository.queryChatItemById('guest', chatId)!;
    expect(unread()).toBe(initial + 1);
    repository.syncExistingEventChat(event(false));
    const frozen = stored()[0];
    expect(frozen).toMatchObject({ archivedAtIso: expect.any(String), unread: 0, lastMessage: 'joined the event.' });
    expect(repository.queryChatItemById('guest', chatId)).toBeNull();
    expect(repository.queryChatItemById('host', chatId)?.memberIds).toEqual(['host']);
    expect(repository.appendEventSystemMessage(id, 'guest', 'left the event.', 'member-left', '2026-08-14T13:32:00.000Z')).toBe(1);
    expect(sync(false)).toBe(false);
    expect(repository.queryChatMessagesPage(original, pageRequest({})).items).toHaveLength(0);
    const history = repository.queryChatItemById('guest', chatId, true)!;
    expect(repository.queryChatMessagesPage(history, pageRequest({})).items).toHaveLength(1);
    expect(repository.updateChatMessage(history, 'message', { text: 'Invalid' })).toBeNull();
    expect(repository.updateEventChatOwnerStatus(id, 'DR')).toBe(1);
    expect(stored()).toEqual([frozen]);
    expect(unread()).toBe(initial);
    expect(sync(true)).toBe(true);
    expect(sync(true)).toBe(false);
    expect(stored()).toHaveLength(1);
    const restored = repository.queryChatItemById('guest', chatId)!;
    expect(restored.lastMessage).toContain('left the event.');
    expect(repository.queryChatMessagesPage(restored, pageRequest({})).items).toHaveLength(2);
    expect(unread()).toBe(initial);
  });

  it('updates every physical chat copy for an event without replacing chat identity or content', () => {
    const eventId = 'event-status-test';
    const records: ChatThreadRecord[] = [
      {
        id: `c-context-main-${eventId}`,
        ownerUserId: 'casey',
        avatar: 'CB',
        title: 'Main',
        lastMessage: 'kept main message',
        lastSenderId: 'nova',
        memberIds: ['casey', 'nova'],
        unread: 0,
        channelType: 'mainEvent',
        ownerId: eventId,
        eventId,
        ownerStatus: 'A'
      },
      {
        id: `c-context-optional-${eventId}`,
        ownerUserId: 'nova',
        avatar: 'NS',
        title: 'Optional',
        lastMessage: 'kept optional message',
        lastSenderId: 'casey',
        memberIds: ['casey', 'nova'],
        unread: 1,
        channelType: 'optionalSubEvent',
        ownerId: `${eventId}:optional-1`,
        eventId,
        ownerStatus: 'A'
      }
    ];
    seedChats(records);

    expect(repository.updateEventChatOwnerStatus(eventId, 'DR')).toBe(2);
    expect(repository.queryChatItemById('casey', records[0].id)).toMatchObject({
      id: records[0].id,
      lastMessage: 'kept main message',
      ownerStatus: 'DR'
    });
    expect(repository.queryChatItemById('nova', records[1].id)).toMatchObject({
      id: records[1].id,
      lastMessage: 'kept optional message',
      unread: 1,
      ownerStatus: 'DR'
    });

    expect(repository.updateEventChatOwnerStatus(eventId, 'A')).toBe(2);
    expect(repository.queryChatItemById('casey', records[0].id)?.ownerStatus).toBe('A');
    expect(repository.queryChatItemById('nova', records[1].id)?.ownerStatus).toBe('A');
  });

  it('keeps the empty published-event channel read when it is opened', () => {
    const ownerUserId = 'user-publish-read-test';
    const owner = user(ownerUserId);
    seedUser(owner);
    const originalChats = owner.activities.chats ?? 0;
    const event = {
      id: 'event-publish-read-test',
      title: 'Published Event',
      acceptedMemberUserIds: [ownerUserId],
      adminIds: [ownerUserId]
    } as ActivityEventRecord;
    repository.syncPublishedMainEventChat(event);
    const chatRecord = repository.queryChatItemById(ownerUserId, 'c-context-main-event-publish-read-test');
    const initialRevision = chatRecord?.revision ?? 1;

    const read = repository.markChatRead(chatRecord!, ownerUserId, [], true);

    expect(read).toBeNull(); // No unread transition emits no read mutation.
    expect(repository.queryChatItemById(ownerUserId, 'c-context-main-event-publish-read-test')).toMatchObject({
      unread: 0,
      revision: initialRevision
    });
    expect(memoryDb.read()[USERS_TABLE_NAME].byId[ownerUserId].activities.chats).toBe(originalChats);
  });

  it('finds only active own shares, including messages outside the visible page', () => {
    const thread = chat('shared-history', 'user-1', 'general', '2026-09-25T10:00:00Z');
    seedChats([thread]);
    const message = (id: string, senderId: string, kind: 'event' | 'asset', deleted = false): ContractTypes.ChatMessageDto => ({
      id, sender: senderId, senderAvatar: { id: senderId, initials: 'US', gender: 'man' },
      text: '', time: '10:00', sentAtIso: '2026-09-25T10:00:00Z', mine: senderId === 'user-1', readBy: [],
      deletedAtIso: deleted ? '2026-09-25T11:00:00Z' : null,
      attachments: [{ id, type: kind, entityId: id, title: id }]
    });
    repository.appendChatMessage(thread, message('old-share', 'user-1', 'event'));
    repository.appendChatMessage(thread, message('other-sender', 'user-2', 'event'));
    repository.appendChatMessage(thread, message('deleted-share', 'user-1', 'event', true));
    repository.appendChatMessage(thread, message('asset-share', 'user-1', 'asset'));
    expect(repository.queryChatMessagesPage(thread, pageRequest({ pageSize: 1 })).items.map(item => item.id)).not.toContain('old-share');
    expect(repository.queryChatSharedMessages(thread, 'event').map(item => item.id)).toEqual(['old-share']);
    expect(repository.queryChatSharedMessages(thread, 'asset').map(item => item.id)).toEqual(['asset-share']);
  });

  it('advances the chat row revision when its message summary changes', () => {
    const original = chat('chat-row-poll', 'user-1', 'groupSubEvent', '2026-08-30T05:00:00Z', {
      revision: 7
    });
    seedChats([original]);

    repository.appendChatMessage(original, {
      id: 'message-row-poll',
      sender: 'Nova Social',
      senderAvatar: {
        id: 'nova',
        initials: 'NS',
        gender: 'woman'
      },
      text: 'Row state changed',
      time: '7:01 AM',
      sentAtIso: '2026-08-30T05:01:00Z',
      mine: false,
      readBy: []
    });

    expect(repository.queryChatItemById('user-1', 'chat-row-poll')).toMatchObject({
      lastMessage: 'Row state changed',
      lastSenderId: 'nova',
      dateIso: '2026-08-30T05:01:00Z'
    });
    expect(repository.queryChatItemById('user-1', 'chat-row-poll')?.revision).toBeGreaterThan(7);
  });

  it('does not use a different viewer’s messages when a request loses its owner', () => {
    const peer = chat('room', 'someone', 'serviceEvent', '2026-02-01');
    seedChats([peer]);
    const message = { id: 'm', mine: true, sender: 'Someone', senderAvatar: { id: 'someone', initials: 'S', gender: 'man' as const },
      text: 'Private', time: '10:00', sentAtIso: '2026-02-01T10:00:00Z', readBy: [] };
    repository.upsertSupportChatMessage(peer, message, false);
    expect(repository.queryChatMessage(peer, 'm')?.messageId).toBe('m');
    const withoutOwner = { ...peer, ownerUserId: '' };
    expect(repository.queryChatMessage(withoutOwner, 'm')).toBeNull();
    expect(repository.queryChatMessagesPage(withoutOwner, pageRequest({})).items).toEqual([]);
    expect(repository.queryChatSharedMessages(withoutOwner, 'event')).toEqual([]);
  });

  it('opens a service room once, refreshes its schedule and keeps the existing history', () => {
    seedChats([]);
    const source = chat('trip', 'member', 'serviceEvent', '2026-02-01', { memberIds: ['member', 'host'] });
    expect(repository.queryChatMessage(source, 'm')).toBeNull();
    expect(repository.ensureServiceChat(source)).toMatchObject({ id: 'trip', ownerUserId: 'member' });
    const dates = { contextStartAtIso: 'start', contextEndAtIso: 'end' };
    const changed = repository.ensureServiceChat({ ...source, ...dates })!;
    expect(changed).toMatchObject(dates);
    expect(repository.ensureServiceChat({ ...source, ...dates })?.revision).toBe(changed.revision);
    expect(repository.ensureServiceChat({ ...source, contextEndAtIso: 'later', contextStartAtIso: 'start' })?.contextEndAtIso).toBe('later');
    expect(memoryDb.read().chats.ids).toEqual(['member:trip']);
    expect(repository.ensureServiceChat({ ...source, id: 'missing', channelType: 'contact' })).toBeNull();
    expect(repository.ensureServiceChat({ ...source, id: ' ' })).toBeNull();
    expect(repository.queryChatItemById('', 'trip')).toBeNull();
    expect(repository.queryChatItemById('member', ' ')).toBeNull();
    expect(() => repository.addContactChatMembers('member', 'trip', ['new'])).toThrow('Chat unavailable');
    expect(repository.queryChatSharedMessages(source, 'asset')).toEqual([]);
  });

  it('updates support cases within their own base group, counting one case across participant copies', () => {
    const at = '2026-02-01T10:00:00Z';
    const admin = { ...user('manager'), admin: true, workspaceGroupId: 'work' };
    const other = { ...user('other'), admin: true, workspaceGroupId: 'social' };
    seedUser(admin);
    seedUser(other);
    seedUser(user('member'));
    const support = chat('help', 'manager', 'appSupport', at, {
      supportBaseGroupId: 'work', supportCase: { status: 'pending', updatedAtIso: at }
    });
    const copy = { ...support, ownerUserId: 'member', ownerId: 'service' };
    const unrelated = { ...support, ownerUserId: 'other', supportBaseGroupId: 'social' };
    seedChats([copy, unrelated, support, chat('plain', 'manager', 'contact', at)]);
    expect(repository.updateSupportCase(copy, 'pick')).toBeNull();
    expect(repository.updateSupportCase({ ...support, id: 'plain' }, 'pick')).toBeNull();
    expect(repository.updateSupportCase({ ...support, id: '' }, 'solve')).toBeNull();
    expect(repository.updateSupportCase({ ...support, ownerUserId: '' }, 'solve')).toBeNull();
    expect(repository.updateSupportCase(support, 'unknown' as never)).toBeNull();
    const counts = (id: string) => memoryDb.read().users.byId[id].activities.chat?.supportCases;
    for (const [action, status] of [['pick', 'picked'], ['unpick', 'pending'], ['solve', 'solved'],
      ['reopen', 'pending'], ['block', 'blocked']] as const) {
      const updated = repository.updateSupportCase(support, action);
      expect(updated).toMatchObject({ ownerUserId: 'manager', supportCase: {
        status, assignee: status === 'pending' ? null : { userId: 'manager', name: admin.name, initials: admin.initials }
      } });
      expect(memoryDb.read().chats.byId['member:help'].supportCase?.status).toBe(status);
      expect(counts('manager')).toMatchObject({ all: 1, [status]: 1 });
      expect(counts('other')).toMatchObject({ all: 1, pending: 1 });
    }
  });

  it('keeps demo assignees and archived moderation histories separate from live messages', () => {
    const at = '2026-02-01T10:00:00Z';
    const thread = chat('c-support-admin-user', 'user', 'appSupport', at);
    seedUser(user('user'));
    seedUser({ ...user('admin'), admin: true });
    seedChats([{ ...thread, archivedAtIso: at }]);
    const message = { id: 'msg', mine: false, sender: 'Admin', senderAvatar: { id: 'admin', initials: 'A', gender: 'woman' as const },
      text: 'Review', time: '10:00', sentAtIso: at, readBy: [] };
    repository.upsertSupportChatMessage(thread, message, true);
    expect(repository.queryChatMessage(thread, 'msg')).toBeNull();
    seedChats([]);
    repository.upsertSupportChatMessage({ ...thread, id: '' }, message, true);
    repository.upsertSupportChatMessage({ ...thread, ownerUserId: '' }, message, true);
    expect(memoryDb.read().chats.ids).toEqual([]);
    repository.upsertSupportChatMessage(thread, message, true);
    repository.upsertSupportChatMessage(thread, { ...message, id: 'again' }, true);
    expect(memoryDb.read().chats.ids).toEqual(['user:c-support-admin-user']);
    expect(memoryDb.read().users.byId['user'].activities.chat?.appSupport).toBe(2);
    for (const [id, name] of [['admin-demo-ava', 'Ava'], ['admin-demo-noel', 'Noel']]) {
      const updated = repository.updateSupportCase({ ...thread, ownerUserId: id }, 'pick');
      expect(updated?.supportCase?.assignee).toMatchObject({ userId: id, name });
    }
    expect(memoryDb.read().users.byId['admin'].activities.chat?.supportCases).toMatchObject({ picked: 1, all: 1 });
    const direct = chat('direct', 'admin', 'contact', at, { memberIds: ['admin', 'user'] });
    repository.upsertSupportChatMessage(direct, { ...message, id: 'direct' }, true);
    expect(repository.markChatRead(direct, 'admin', [], true)?.unread).toBe(0);
    expect(memoryDb.read().users.byId['admin'].activities.chat?.supportCases).toMatchObject({ picked: 1, all: 1 });
  });

  it('updates only live copies of the event, retaining the members and ignoring duplicate status changes', () => {
    const at = '2026-03-05T13:00:00Z';
    const event = chat('room', 'me', 'mainEvent', at, { ownerId: 'trip', eventId: 'trip', ownerStatus: 'A' });
    seedChats([event, { ...event, ownerUserId: 'left', archivedAtIso: at }, chat('else', 'peer', 'contact', at)]);
    expect(repository.updateEventChatOwnerStatus(' ', 'T')).toBe(0);
    expect(repository.updateEventChatOwnerStatus('trip', 'T')).toBe(1);
    expect(repository.updateEventChatOwnerStatus('trip', 'T')).toBe(0);
    expect(repository.queryChatItemById('me', 'room')).toMatchObject({ ownerStatus: 'T', memberIds: ['me'] });
    expect(repository.queryChatItemById('left', 'room', true)?.ownerStatus).toBe('A');
    expect(repository.appendEventSystemMessage('trip', 'me', ' ', 'notice', at)).toBe(0);
    expect(repository.appendEventSystemMessage('trip', 'me', 'Notice', 'notice', 'invalid')).toBe(1);
    expect(() => repository.syncPublishedMainEventChat({} as ActivityEventRecord)).toThrow('requires an event id');
    repository.leaveActivityRoom({ ownerType: 'event', ownerId: 'trip' }, 'me', at);
    expect(repository.queryChatItemById('me', 'room')).not.toBeNull();
  });

  it('uses the latest active preview on join, and restores an archived room even with no peers left', () => {
    const at = '2026-03-05T13:00:00Z';
    const room = chat('child', 'first', 'groupSubEvent', at, { ownerId: 'slot', lastMessage: 'Latest' });
    seedChats([room, { ...room, ownerUserId: 'peer', lastMessage: 'Old', dateIso: undefined },
      { ...room, id: 'alone', ownerUserId: 'me', archivedAtIso: at }]);
    repository.joinActivityRooms([], 'me');
    expect(repository.queryChatItemById('me', 'child')).toBeNull();
    repository.joinActivityRooms([{ ownerType: 'group', ownerId: 'slot' }], 'me');
    expect(repository.queryChatItemById('me', 'child')?.lastMessage).toBe('Latest');
    expect(repository.queryChatItemById('me', 'alone')?.memberIds).toEqual(['me']);
  });

  it('pages distinct members with and without stored profile fields', () => {
    seedUser({ ...user('z'), statusText: 'Busy', blockedUserIds: ['private'] });
    const room = chat('team', 'z', 'contact', '2026-02-01', { memberIds: ['z', 'a', 'z'] });
    expect(repository.queryChatMembersPage(room, { page: 0, pageSize: 1 }))
      .toMatchObject({ total: 2, nextCursor: '1', items: [{ userId: 'a', name: 'a', profile: null }] });
    const second = repository.queryChatMembersPage(room, { page: 0, pageSize: 0, cursor: '1' });
    expect(second.items[0].profile).not.toHaveProperty('blockedUserIds');
    expect(second).toMatchObject({ total: 2, nextCursor: null, items: [{ userId: 'z', statusText: 'Busy' }] });
  });

  it('resolves case access for a community profile without a separate account ID and removes former members', () => {
    seedUser({ ...user('tenant'), workspaceGroupId: COMMUNITY_BASE_GROUP_ID });
    const data = { id: 'repairs', participantAccountIds: ['tenant'], support: [] } as unknown as CommunityCaseRecord;
    memoryDb.write(state => ({ ...state, serviceCases: { ids: [data.id], byId: { [data.id]: data } } }));
    const at = '2026-03-05T13:00:00Z';
    const old = chat('room', 'former', 'general', at);
    seedChats([old]);
    const entry = chat('room', 'tenant', 'case', at, { ownerId: data.id });
    expect(repository.ensureServiceChat({ ...entry, ownerUserId: undefined })).toMatchObject({ ownerUserId: 'tenant' });
    expect(repository.queryChatItemById('former', 'room')).toBeNull();
    expect(repository.queryChatItemById('tenant', 'room')).toMatchObject({ title: entry.title });
  });

  it('keeps undated room previews behind current ones and never joins a departed peer alone', () => {
    const at = '2026-03-05T13:00:00Z';
    const parent = chat('parent', 'one', 'mainEvent', at, { ownerId: 'event', dateIso: undefined });
    const child = chat('child', 'one', 'optionalSubEvent', at, { ownerId: 'child', dateIso: undefined });
    seedChats([parent, { ...parent, ownerUserId: 'two' }, child, { ...child, ownerUserId: 'past', archivedAtIso: at }]);
    repository.syncExistingEventChat({ id: 'event', acceptedMemberUserIds: ['one', 'two', null!] } as ActivityEventRecord);
    repository.joinActivityRooms([{ ownerType: 'subEvent', ownerId: 'child' }], 'three');
    expect(repository.queryChatItemById('three', 'child')?.memberIds).toEqual(['one', 'three']);
    expect(repository.queryChatItemById('past', 'child')).toBeNull();
    const direct = chat('service', 'three', 'serviceEvent', at, { dateIso: undefined });
    expect(repository.ensureServiceChat(direct)?.dateIso).toBeTruthy();
  });

  function seedChats(records: ChatThreadRecord[]): void {
    memoryDb.write(state => ({
      ...state,
      [CHATS_TABLE_NAME]: {
        byId: Object.fromEntries(records.map(record => [recordKey(record), record])),
        ids: records.map(recordKey)
      }
    }));
  }

  function seedUser(record: WorkspaceUserRecord): void {
    memoryDb.write(state => ({
      ...state,
      [USERS_TABLE_NAME]: {
        byId: {
          ...state[USERS_TABLE_NAME].byId,
          [record.id]: record
        },
        ids: state[USERS_TABLE_NAME].ids.includes(record.id)
          ? [...state[USERS_TABLE_NAME].ids]
          : [...state[USERS_TABLE_NAME].ids, record.id]
      }
    }));
  }
});

function pageRequest(
  overrides: Partial<SharedListQuery<ContractTypes.ChatFeedFilters>> = {}
): SharedListQuery<ContractTypes.ChatFeedFilters> {
  const { filters, ...queryOverrides } = overrides;
  return {
    page: 0,
    pageSize: 10,
    sort: 'date',
    direction: 'desc',
    view: 'day',
    filters: {
      secondaryFilter: 'recent',
      chatContextFilter: 'all',
      ...filters
    },
    ...queryOverrides
  };
}

function chat(
  id: string,
  ownerUserId: string,
  channelType: ChatThreadRecord['channelType'],
  dateIso: string,
  overrides: Partial<ChatThreadRecord> = {}
): ChatThreadRecord {
  return {
    id,
    ownerUserId,
    avatar: id.slice(0, 2).toUpperCase(),
    title: id,
    lastMessage: 'Last message',
    lastSenderId: ownerUserId,
    memberIds: [ownerUserId],
    unread: 0,
    dateIso,
    channelType,
    ...overrides
  };
}

function recordKey(record: ChatThreadRecord): string {
  return `${record.ownerUserId}:${record.id}`;
}

function user(id: string): WorkspaceUserRecord {
  return {
    id,
    name: 'Publish Counter Test',
    age: 30,
    birthday: '1996-01-01',
    city: 'Bratislava',
    height: '180 cm',
    physique: 'average',
    languages: ['English'],
    horoscope: 'Capricorn',
    initials: 'PT',
    gender: 'man',
    statusText: '',
    hostTier: '',
    traitLabel: '',
    completion: 100,
    headline: '',
    about: '',
    profileStatus: 'public',
    activities: {
      game: 0,
      chats: 3,
      invitations: 0,
      events: 0,
      hosting: 0,
      chat: {
        all: 3,
        event: 2,
        subEvent: 1,
        group: 0,
        service: 0,
        appSupport: 0
      }
    }
  };
}
