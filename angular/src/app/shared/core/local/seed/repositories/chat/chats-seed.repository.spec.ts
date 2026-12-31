import type { ChatMessageDto } from '@fssrepository/myscoutee-base/app/shared/core/contracts/chat/chat.interface';
import type { ChatThreadRecord } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/chat/chat.entity';
import { SeedChatsBuilder } from '../../builders/chat/chats-seed.builder';
import { vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import { SeedChatsRepository } from './chats-seed.repository';
import { SeedUsersRepository } from '../accounts/users-seed.repository';
import { CHATS_TABLE_NAME, CHAT_MESSAGES_TABLE_NAME } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/chat/chat.entity';
import { USERS_TABLE_NAME } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/accounts/user.entity';

describe('Demo chat seed persistence and counters', () => {
  let db: WorkspaceLocalMemoryDb;
  let seed: SeedChatsRepository;
  beforeEach(async () => {
    TestBed.configureTestingModule({});
    db = TestBed.inject(WorkspaceLocalMemoryDb);
    await db.resetStorage();
    seed = TestBed.inject(SeedChatsRepository);
  });
  afterEach(() => TestBed.resetTestingModule());

  const thread: ChatThreadRecord = { ownerUserId: 'owner', id: 'help', avatar: '', title: 'Help',
    memberIds: ['owner','guest'], unread: 1, lastMessage: 'Original', lastSenderId: 'guest' };
  const message = (id: string, minute: number, sender = 'guest'): ChatMessageDto => ({
    id, sender, text: id, mine: false, senderAvatar: { id: sender, initials: 'AB', gender: 'woman' },
    sentAtIso: new Date(2027, 0, 1, 10, minute).toISOString(), time: '', readBy: []
  });

  it('merges unordered messages once per thread and pages newest first without losing reads', () => {
    const input = [message('last', 4), message('second', 2), message('mine', 3, 'owner'), message('first', 1)];
    seed.seedChatMessages(thread, input);
    expect(seed.queryChatItemById(' owner ', 'help')).toMatchObject({ lastMessage: 'last', lastSenderId: 'guest', unread: 1 });
    expect(seed.queryChatMessagesPage(thread, 0, 2).map(row => row.id)).toEqual(['last','mine']);
    expect(seed.queryChatMessagesPage(thread, 1, 2).map(row => row.id)).toEqual(['second','first']);
    expect(seed.queryChatMessagesPage(thread, 2, 2)).toEqual([]);
    expect(seed.queryChatMessagesPage(thread, 0, NaN)[2].readBy).toMatchObject([{ id: 'owner', initials: 'AB' }]);
    expect(input.every(item => !item.readBy.length)).toBe(true);
    const previous = db.read()[CHAT_MESSAGES_TABLE_NAME];
    seed.seedChatMessages(thread, [message('first', 6), message('new', 5)]);
    const stored = db.read()[CHAT_MESSAGES_TABLE_NAME];
    expect(previous.ids).toHaveLength(4);
    expect(previous.idsByChatKey['owner:help'][0]).toBe('owner:help:first');
    expect(stored.ids).toHaveLength(5);
    expect(stored.idsByChatKey['owner:help']).toHaveLength(5);
    expect(seed.queryChatMessagesPage(thread, 0, 2).map(row => row.id)).toEqual(['first', 'new']);
    expect(db.read()[CHATS_TABLE_NAME].ids).toEqual(['owner:help']);
  });

  it('uses the owner’s reader identity and keeps the summary when the latest message has no content', () => {
    const last = { ...message('last', 3), text: '', readBy: [{ id: 'owner', initials: 'XY', gender: 'man' as const }] };
    seed.seedChatMessages({ ...thread, memberIds: undefined! }, [last, message('first', 1)]);
    const [newest, oldest] = seed.queryChatMessagesPage(thread, 0, 10);
    expect(newest.readBy).toEqual([]);
    expect(oldest.readBy).toMatchObject([{ id: 'owner', initials: 'XY' }]);
    expect(seed.queryChatItemById('owner', 'help')?.lastMessage).toBe('Original');
    expect(seed.queryChatMessagesPage({ ...thread, id: 'missing' }, 0, 1)).toEqual([]);
  });

  it('ignores incomplete owners, missing threads and empty imports', () => {
    seed.seedChatMessages({ ...thread, ownerUserId: undefined }, [message('test', 1)]);
    seed.seedChatMessages({ ...thread, id: undefined! }, [message('test', 1)]);
    seed.seedChatMessages(thread, []);
    expect(seed.queryChatItemById(null!, null!)).toBeNull();
    expect(seed.queryChatItemById('owner', '')).toBeNull();
    expect(seed.queryChatMessagesPage(thread, 0, 1)).toEqual([]);
    expect(seed.queryChatMessagesPage({ ...thread, ownerUserId: undefined, id: undefined! }, 0, 1)).toEqual([]);
    expect(db.read()[CHATS_TABLE_NAME].ids).toEqual([]);
    expect(seed.seedContextualRecordsForUser('', [])).toBe(false);
  });

  it('imports a thread without synthesizing messages for a missing profile', () => {
    const catalogue = SeedChatsBuilder.buildRecordCollection({ owner: [thread] });
    const load = vi.spyOn(SeedChatsBuilder, 'buildSeedRecordCollection').mockReturnValueOnce(catalogue);
    try {
      seed.seedDefaults();
      expect(seed.queryChatMessagesPage(thread, 0, 10)).toEqual([]);
      expect(db.read()[CHAT_MESSAGES_TABLE_NAME].ids).toEqual([]);
      expect(db.read()[CHATS_TABLE_NAME].byId['owner:help'].unread).toBe(0);
    } finally {
      load.mockRestore();
    }
  });

  it('replaces placeholder profile badges with the unread total of actual threads', () => {
    seed.seedDefaults();
    const users = TestBed.inject(SeedUsersRepository).seedDefaults();
    seed.stampStoredChatCountersForUsers(users.map(user => user.id));
    const state = db.read();
    for (const user of users) {
      const total = state[CHATS_TABLE_NAME].ids.map(id => state[CHATS_TABLE_NAME].byId[id])
        .filter(chat => chat.ownerUserId === user.id).reduce((sum, chat) => sum + chat.unread, 0);
      expect(state[USERS_TABLE_NAME].byId[user.id].activities.chats).toBe(total);
      expect(state[USERS_TABLE_NAME].byId[user.id].activities.chat?.all).toBe(total);
    }
    expect(seed.stampStoredChatCountersForUsers(users.map(user => user.id))).toBe(false);
  });

  it('does not overwrite an existing thread or read receipts when the seed owner is recreated', () => {
    seed.seedDefaults();
    const threadId = db.read()[CHATS_TABLE_NAME].ids[0];
    expect(threadId).toBeTruthy();
    const messageId = db.read()[CHAT_MESSAGES_TABLE_NAME].ids[0];
    db.write(state => ({ ...state,
      [CHATS_TABLE_NAME]: { ...state[CHATS_TABLE_NAME], byId: { ...state[CHATS_TABLE_NAME].byId,
        [threadId]: { ...state[CHATS_TABLE_NAME].byId[threadId], unread: 0, lastMessage: 'Kept after reload' } } },
      [CHAT_MESSAGES_TABLE_NAME]: { ...state[CHAT_MESSAGES_TABLE_NAME], byId: { ...state[CHAT_MESSAGES_TABLE_NAME].byId,
        [messageId]: { ...state[CHAT_MESSAGES_TABLE_NAME].byId[messageId], text: 'Edited message' } } }
    }));
    const threads = structuredClone(db.read()[CHATS_TABLE_NAME]);
    const messages = structuredClone(db.read()[CHAT_MESSAGES_TABLE_NAME]);
    const reloaded = TestBed.runInInjectionContext(() => new SeedChatsRepository());
    reloaded.seedDefaults();
    const stored = threads.byId[threadId];
    expect(reloaded.queryChatItemById(stored.ownerUserId, stored.id)?.lastMessage).not.toBe('Kept after reload');
    expect(db.read()[CHATS_TABLE_NAME]).toEqual(threads);
    expect(db.read()[CHAT_MESSAGES_TABLE_NAME]).toEqual(messages);
  });
});
