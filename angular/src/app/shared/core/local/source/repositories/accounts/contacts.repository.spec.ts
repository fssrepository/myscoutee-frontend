import { SessionService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/session.service';
import { RouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/route-delay.service';
import { UserProfileState } from '../../../../common/user-profile-state';
import { SeedContactsRepository } from '../../../seed/repositories/accounts/contacts-seed.repository';
import { LocalProfileExperiencesRepository } from './profile-experiences.repository';
import { LocalContactsService } from '../../services/accounts/contacts.service';
import { LocalGameService } from '../../services/accounts/game.service';
import { LocalActivityInviteCandidatesRepository } from '../events/activity-invite-candidates.repository';
import { WorkspaceUsersRepository } from './workspace-users.repository';
import { TestBed } from '@angular/core/testing';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import type { StoredContact } from '../../../../contracts/accounts/contact.interface';
import { USERS_TABLE_NAME } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/accounts/user.entity';
import { type WorkspaceUserRecord } from '../../entity/accounts/workspace-user.entity';
import { CONTACTS_TABLE_NAME } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/accounts/profile.entity';
import { NOTIFICATIONS_TABLE_NAME } from '@fssrepository/myscoutee-base/app/shared/core/local/source/entity/notifications/notification.entity';
import { LocalRatesRepository } from '../affinity/rates.repository';
import { WorkspaceContactsRepository } from './workspace-contacts.repository';
import { WorkspaceChatsRepository } from '../chat/workspace-chats.repository';

describe('Contact chat permission writes', () => {
  let db: WorkspaceLocalMemoryDb;
  let contacts: WorkspaceContactsRepository;
  let chats: WorkspaceChatsRepository;
  const saved = (id: string): StoredContact => ({ id, userId: id, name: id, initials: id,
    gender: 'man', city: '', avatarUrl: '', headline: '', createdAtIso: '', updatedAtIso: '',
    methods: [{ id: 'phone', type: 'phone', value: 'private number' }] });
  beforeEach(async () => {
    TestBed.configureTestingModule({});
    db = TestBed.inject(WorkspaceLocalMemoryDb);
    await db.whenReady();
    contacts = TestBed.inject(WorkspaceContactsRepository);
    chats = TestBed.inject(WorkspaceChatsRepository);
    db.write(state => ({ ...state,
      [CONTACTS_TABLE_NAME]: { byOwnerUserId: {}, ownerUserIds: [], chatAccessById: {} },
      [NOTIFICATIONS_TABLE_NAME]: { ...state[NOTIFICATIONS_TABLE_NAME], byId: {}, ids: [] },
      [USERS_TABLE_NAME]: { byId: Object.fromEntries(['a', 'b', 'c'].map(id => [id, {
        id, name: id, initials: id, gender: 'man', city: '', images: [], profileStatus: 'public',
        age: 30, birthday: '1996-01-01', height: '', physique: '', languages: [], horoscope: '', statusText: '',
        hostTier: '', traitLabel: '', completion: 100, headline: '', about: '', activities: { game: 0, chats: 0, invitations: 0, events: 0, hosting: 0, contacts: 0 }
      } as WorkspaceUserRecord])), ids: ['a', 'b', 'c'] }
    }));
    contacts.replaceContactRecordsForUser('a', [saved('b')]);
  });
  afterEach(() => TestBed.resetTestingModule());
  const notices = () => Object.values(db.read()[NOTIFICATIONS_TABLE_NAME].byId);
  const pending = (id: string) => db.read()[USERS_TABLE_NAME].byId[id].activities.contactRequestsPending ?? 0;

  it('offers met people in chat regardless of saved contacts and excludes only this room’s members and invitees', async () => {
    const invitations = TestBed.inject(LocalActivityInviteCandidatesRepository);
    const readContacts = vi.spyOn(contacts, 'queryContactRecordsByUser');
    const meeting = { mode: 'individual', direction: 'met', scoreGiven: 0, scoreReceived: 0, eventName: 'Meet' } as const;
    vi.spyOn(TestBed.inject(LocalRatesRepository), 'queryMetRateItems').mockReturnValue([
      { ...meeting, id: 'met:a:b', userId: 'b', happenedAt: '2026-01-03T00:00:00Z' },
      { ...meeting, id: 'met:a:c', userId: 'c', happenedAt: '2026-01-02T00:00:00Z' }
    ]);
    const query = (ownerType: 'asset' | 'chat', ownerId = 'a') =>
      invitations.queryCandidateRecords({
        activeUserId: 'a', parentOwner: null, sort: 'recent',
        owner: { ownerId, ownerType, title: '', subtitle: '',
          detail: '', dateIso: '', distanceKm: 0, sourceType: 'events', isAdmin: true },
        pageSize: 16, page: 0, pendingInviteUserIds: [], existingMemberUserIds: []
      });
    expect((await query('chat')).items.map(item => item.user.id)).toEqual(['b', 'c']);
    const request = contacts.changeChatAccess('a','c','request');
    expect((await query('chat', request.chat!.id)).items.map(item => item.user.id)).toEqual(['b']);
    contacts.changeChatAccess('c','a','approve',request.version);
    const room = chats.ensureContactChat('a','c');
    expect((await query('chat', room.id)).items.map(item => item.user.id)).toEqual(['b']);
    chats.addContactChatMembers('a',room.id,['b']);
    expect((await query('chat', room.id)).total).toBe(0);
    expect((await query('chat')).total).toBe(2);
    const invite = contacts.queryChatAccess('b').find(row => row.groupChatId === room.id)!;
    contacts.changeChatAccess('b','a','reject',invite.version,{groupChatId:room.id});
    expect((await query('chat',room.id)).items.map(item => item.user.id)).toEqual(['b']);
    expect(readContacts).not.toHaveBeenCalled();
    expect((await query('asset')).items.map(item => item.user.id)).toEqual(['c']);
  });

  it('excludes both sides of a personal block before paging and loading profile details', async () => {
    db.write(state => ({ ...state, users: { ...state.users, byId: { ...state.users.byId,
      a: { ...state.users.byId['a'], blockedUserIds: ['b'] }
    } } }));
    const usersRepository = TestBed.inject(WorkspaceUsersRepository);
    expect(usersRepository.queryAllUsers().find(user => user.id === 'a')).not.toHaveProperty('blockedUserIds');
    const invitations = TestBed.inject(LocalActivityInviteCandidatesRepository);
    for (const [actor, peer] of [['a', 'b'], ['b', 'a']]) {
      const service = Object.assign(Object.create(LocalContactsService.prototype), {
        usersRepository, sessionService: { activeUserId: () => actor }, waitForRouteDelay: vi.fn()
      });
      expect(await service.loadContactProfile(peer)).toEqual({ user: null, experiences: [] });
      const game = Object.assign(Object.create(LocalGameService.prototype), {
        usersRepository, workspace: { active: () => ({ profileId: actor }) }
      });
      expect(game.queryGameCardsUsersSnapshot().map((user: WorkspaceUserRecord) => user.id)).not.toContain(peer);
      const page = await invitations.queryCandidateRecords({
        activeUserId: actor, parentOwner: null, sort: 'recent',
        owner: { ownerId: actor, ownerType: 'asset', title: '', subtitle: '', detail: '',
          dateIso: '', distanceKm: 0, sourceType: 'events', isAdmin: true },
        purpose: 'payment', pageSize: 1, page: 0, pendingInviteUserIds: [], existingMemberUserIds: []
      });
      expect(page.total).toBe(1);
      expect(page.items[0].user.id).toBe('c');
    }
  });

  it('resolves contact reads and edits to the account in the repository', () => {
    db.write(state => ({...state, [USERS_TABLE_NAME]: {...state[USERS_TABLE_NAME],
      ids: [...state[USERS_TABLE_NAME].ids, 'a-group'],
      byId: {...state[USERS_TABLE_NAME].byId, 'a-group': {...state[USERS_TABLE_NAME].byId['a'],
        id: 'a-group', accountUserId: 'a', workspaceGroupId: 'group'}}
    }}));
    expect(contacts.queryContactRecordsByUser('a-group')).toEqual(contacts.queryContactRecordsByUser('a'));
    contacts.replaceContactRecordsForUser('a-group', [saved('b'), saved('c')]);
    expect(contacts.queryContactRecordsByUser('a').map(c => c.userId)).toEqual(['b', 'c']);
    expect(db.read()[CONTACTS_TABLE_NAME].byOwnerUserId['a-group']).toBeUndefined();
  });

  it('saving a contact grants no chat access; request notifies only the recipient once', () => {
    expect(() => chats.ensureContactChat('a', 'b')).toThrow();
    const requested = contacts.changeChatAccess('a', 'b', 'request');
    expect(requested.status).toBe('pending');
    expect(pending('b')).toBe(1);
    expect(pending('a')).toBe(0);
    expect(notices().map(n => n.recipientUserId)).toEqual(['b']);
    expect(contacts.queryChatAccess('b')[0].contact.methods).toEqual([]);
    expect(contacts.queryContactRecordsByUser('b')).toEqual([]);
    expect(contacts.changeChatAccess('a', 'b', 'request')).toEqual(requested);
    expect(pending('b')).toBe(1);
    expect(notices()).toHaveLength(1);
    expect(() => chats.ensureContactChat('a', 'b')).toThrow();
  });

  it('shows the active group sender name and photo without opening the blocked profile', () => {
    const room = contacts.inviteChatMembers('a', 'room', ['b', 'c']).chat;
    for (const id of ['b', 'c']) {
      const [request] = contacts.queryChatAccess(id);
      contacts.changeChatAccess(id, 'a', 'approve', request.version, request);
    }
    chats.setPersonalBlock('b', 'a', true);
    chats.appendChatMessage(chats.queryChatItemById('a', room.id)!, {
      id: 'shared', sender: 'Alice', senderAvatar: { id: 'a', initials: 'A', gender: 'woman', imageUrl: '/alice' },
      mine: true, text: 'Readable', readBy: [], time: '10:14', sentAtIso: new Date().toISOString()
    });
    const read = (owner: string) => chats.queryChatMessagesPage(chats.queryChatItemById(owner, room.id)!, { page: 0, pageSize: 10 }).items[0];
    expect(read('b')).toMatchObject({ sender: 'Alice', senderAvatar: { id: '', imageUrl: '/alice' } });
    expect(read('c').senderAvatar.id).toBe('a');
  });

  it('keeps the other member active without restoring direct access or deleting a saved contact', () => {
    const request = contacts.changeChatAccess('a', 'b', 'request');
    contacts.changeChatAccess('b', 'a', 'approve', request.version);
    const room = chats.ensureContactChat('a', 'b');
    chats.setPersonalBlock('b', 'a', true);
    expect(chats.queryChatItemById('b', room.id)).toBeNull();
    expect(chats.queryChatItemById('a', room.id)).toMatchObject({ memberIds: ['a'], title: '', avatar: '' });
    for (const [actor, peer] of [['a', 'b'], ['b', 'a']]) {
      expect(() => chats.ensureContactChat(actor, peer)).toThrow();
    }
    expect(chats.queryChatMessagesPage(room, { page: 0, pageSize: 10 })).toMatchObject({ items: [], total: 0 });
    chats.setPersonalBlock('b', 'a', false);
    expect(chats.queryChatItemById('b', room.id)).toBeNull();
    expect(() => chats.ensureContactChat('a', 'b')).toThrow();
    expect(db.read().chats.ids).toHaveLength(2);
    expect(db.read()[CONTACTS_TABLE_NAME].byOwnerUserId['a']).toHaveLength(1);
  });

  it('approval preserves both address books and enables the existing direct chat', () => {
    const request = contacts.changeChatAccess('a', 'b', 'request');
    const approved = contacts.changeChatAccess('b', 'a', 'approve', request.version);
    expect(approved.status).toBe('approved');
    expect(pending('b')).toBe(0);
    expect(contacts.queryContactRecordsByUser('b')).toEqual([]);
    expect(db.read()[USERS_TABLE_NAME].byId['b'].activities.contacts).toBe(0);
    expect(approved.contact.methods).toEqual([]);
    expect(contacts.queryContactRecordsByUser('a')[0].methods[0].value).toBe('private number');
    expect(notices().map(n => [n.kind, n.recipientUserId])).toEqual([
      ['contact-chat-requested', 'b'], ['contact-chat-approved', 'a']
    ]);
    const direct = chats.ensureContactChat('a', 'b');
    expect(chats.ensureContactChat('b', 'a').id).toBe(direct.id);
    contacts.changeChatAccess('b', 'a', 'approve', request.version);
    expect(pending('b')).toBe(0);
    expect(notices()).toHaveLength(2);
    expect(contacts.queryContactRecordsByUser('b')).toEqual([]);
  });

  it('allows requests between two unsaved members without writing to either address book', () => {
    const before = structuredClone(db.read()[CONTACTS_TABLE_NAME]);
    const initialRooms = db.read().chats.ids.length;
    const request = contacts.changeChatAccess('c', 'b', 'request');
    expect(contacts.changeChatAccess('b', 'c', 'request')).toMatchObject({ requestedBy: 'c', version: request.version });
    expect(pending('b')).toBe(1);
    expect(pending('c')).toBe(0);
    expect(() => chats.ensureContactChat('c', 'b')).toThrow();
    contacts.changeChatAccess('b', 'c', 'reject', request.version);
    expect(pending('b')).toBe(0);
    expect(db.read()[CONTACTS_TABLE_NAME].byOwnerUserId).toStrictEqual(before.byOwnerUserId);
    expect(db.read().chats.ids).toHaveLength(initialRooms + 1);
    expect(chats.queryChatItemById('b', request.chat!.id)).toBeNull();
    const retry = contacts.changeChatAccess('c', 'b', 'request');
    contacts.changeChatAccess('b', 'c', 'approve', retry.version);
    expect(pending('b')).toBe(0);
    expect(db.read().chats.ids).toHaveLength(initialRooms + 3);
    expect(retry.chat!.id).not.toBe(request.chat!.id);
    const chat = chats.ensureContactChat('c', 'b');
    expect(chats.ensureContactChat('b', 'c').id).toBe(chat.id);
    expect(db.read()[CONTACTS_TABLE_NAME].byOwnerUserId).toStrictEqual(before.byOwnerUserId);
    expect(db.read()[CONTACTS_TABLE_NAME].ownerUserIds).toStrictEqual(before.ownerUserIds);
    for (const id of ['b', 'c']) {
      expect(contacts.queryContactRecordsByUser(id)).toEqual([]);
      expect(db.read()[USERS_TABLE_NAME].byId[id].activities.contacts).toBe(0);
    }
  });

  it('rejects actor approval, stale decisions, invalid recipients and other workspaces without side effects', () => {
    const request = contacts.changeChatAccess('a', 'b', 'request');
    expect(() => contacts.changeChatAccess('a', 'b', 'approve', request.version)).toThrow();
    expect(() => contacts.changeChatAccess('b', 'a', 'approve', request.version + 1)).toThrow();
    expect(() => contacts.changeChatAccess('c', 'missing', 'request')).toThrow();
    expect(() => contacts.changeChatAccess('c', 'c', 'request')).toThrow();
    db.write(state => ({ ...state, [USERS_TABLE_NAME]: { ...state[USERS_TABLE_NAME], byId: {
      ...state[USERS_TABLE_NAME].byId, b: { ...state[USERS_TABLE_NAME].byId['b'], workspaceGroupId: 'foreign' }
    } } }));
    expect(() => contacts.changeChatAccess('b', 'a', 'approve', request.version)).toThrow();
    expect(contacts.queryChatAccess('b')).toEqual([]);
    expect(pending('b')).toBe(1);
    expect(notices()).toHaveLength(1);
  });

  it('rejects and permits a new request, without duplicating the pending counter on retries', () => {
    const request = contacts.changeChatAccess('a', 'b', 'request');
    contacts.changeChatAccess('b', 'a', 'reject', request.version);
    expect(pending('b')).toBe(0);
    expect(contacts.queryContactRecordsByUser('b')).toEqual([]);
    expect(() => chats.ensureContactChat('a', 'b')).toThrow();
    contacts.changeChatAccess('b', 'a', 'reject', request.version);
    const retry = contacts.changeChatAccess('a', 'b', 'request');
    expect(retry.version).toBeGreaterThan(request.version);
    expect(pending('b')).toBe(1);
    expect(notices().map(n => n.recipientUserId)).toEqual(['b', 'a', 'b']);
    expect(() => contacts.changeChatAccess('b', 'a', 'approve', request.version)).toThrow();
  });

  it('contact edits keep accepted permission records and update only the saved-contact count', () => {
    const request = contacts.changeChatAccess('a', 'b', 'request');
    contacts.changeChatAccess('b', 'a', 'approve', request.version);
    contacts.replaceContactRecordsForUser('a', [saved('b'), saved('c')]);
    expect(contacts.isChatApproved('a', 'b')).toBe(true);
    expect(db.read()[USERS_TABLE_NAME].byId['a'].activities.contacts).toBe(2);
    expect(pending('a')).toBe(0);
    expect(pending('b')).toBe(0);
  });

  it('keeps returned contact methods independent and preserves blocked rows when deleting another contact', async () => {
    const service = TestBed.inject(LocalContactsService);
    vi.spyOn(TestBed.inject(RouteDelayService), 'waitForRouteDelay').mockResolvedValue(undefined);
    const savedRows = await service.saveContacts('a', [saved('b'), saved('c')]);
    savedRows[1].methods[0].value = 'changed';
    expect(contacts.queryContactRecordsByUser('a')[1].methods[0].value).toBe('private number');
    chats.setPersonalBlock('a', 'b', true);
    expect(await service.deleteContact('a', ' c ')).toEqual([]);
    expect(db.read().users.byId['a'].activities.contacts).toBe(0);
    chats.setPersonalBlock('a', 'b', false);
    expect(contacts.queryContactRecordsByUser('a')).toEqual([saved('b')]);
    const manual = { ...saved('manual'), userId: '' };
    expect(await service.saveContacts('a', [manual])).toEqual([manual]);
    expect(await service.deleteContact('a', 'manual')).toEqual([]);
    expect(db.read()[CONTACTS_TABLE_NAME].ownerUserIds).not.toContain('a');
    expect(await service.deleteContact('unknown', 'not-here')).toEqual([]);
    expect(await service.deleteContact('', 'b')).toEqual([]);
    expect(contacts.queryContactRecordsByUser(' ')).toEqual([]);
    expect(contacts.replaceContactRecordsForUser('', [])).toEqual([]);
    contacts.refreshContactCounts('a', 'missing');
  });

  it('filters profile fields and their corresponding experiences per viewer without changing storage', async () => {
    const service = TestBed.inject(LocalContactsService);
    vi.spyOn(TestBed.inject(RouteDelayService), 'waitForRouteDelay').mockResolvedValue(undefined);
    const viewer = vi.spyOn(TestBed.inject(SessionService), 'activeUserId').mockReturnValue('a');
    const friend = vi.spyOn(UserProfileState, 'isFriendOfActiveUser').mockReturnValue(false);
    const rows = [
      ['profile.experience.workplace', 'Private'], ['profile.experience.school', 'Friends'],
      ['profile.profession', 'Private'], ['profile.details.interest', 'Public'], ['profile.name', 'Private']
    ].map(([labelKey, privacy]) => ({ labelKey, privacy, value: 'value', options: [] }));
    db.write(state => ({ ...state, users: { ...state.users, byId: { ...state.users.byId,
      b: { ...state.users.byId['b'], profileDetails: [{ title: 'Details', rows }] } as WorkspaceUserRecord
    } } }));
    const experience = TestBed.inject(LocalProfileExperiencesRepository);
    const entries = (['Workspace', 'School', 'Online Session'] as const).map(type => ({
      type, id: type, org: type, title: type, city: '', dateFrom: '', dateTo: '', description: ''
    }));
    experience.replaceUserExperienceRecords('b', entries);
    const guest = await service.loadContactProfile(' b ');
    expect(guest.hiddenFields).toEqual(['profile.experience.workplace', 'profile.experience.school', 'profile.profession']);
    expect(guest.experiences).toEqual([entries[2]]);
    expect(guest.user?.profileDetails?.[0].rows).toEqual(rows.slice(3));
    friend.mockReturnValue(true);
    expect((await service.loadContactProfile('b')).experiences).toEqual(entries.slice(1));
    viewer.mockReturnValue('b');
    const own = await service.loadContactProfile('b');
    expect(own.user?.profileDetails?.[0].rows).toEqual(rows);
    expect(own.experiences).toEqual(entries);
    own.experiences[0].org = 'edited';
    expect(experience.queryUserExperienceRecords('b')).toEqual(entries);
    expect((await service.loadContactProfile('a')).hiddenFields).toEqual([]);
    expect((await service.loadContactProfile('missing')).user).toBeNull();
    expect((await service.loadContactProfile(' ')).user).toBeNull();
    viewer.mockReturnValue('');
    expect((await service.loadContactProfile('b')).user).toBeNull();
  });

  it('seeds only configured peers once and keeps persisted methods separate from seed defaults', () => {
    const owner = 'bf057de7c586eede7e84bdc7';
    const seed = TestBed.inject(SeedContactsRepository);
    expect(seed.seedDefaultContacts()).toBe(false);
    const peers = [
      { ...db.read().users.byId['a'], id: 'b29df68956f3fe15e04558de', gender: 'woman', images: ['image'] },
      { id: '9f3b3f085e23af6c89dbc432', statusText: 'Status' },
      { id: '1b1c70be2349b3359a8f6f94' }
    ] as WorkspaceUserRecord[];
    db.write(state => ({ ...state, users: { ids: peers.map(peer => peer.id),
      byId: Object.fromEntries(peers.map(peer => [peer.id, peer])) } }));
    expect(seed.seedDefaultContacts()).toBe(true);
    const list = contacts.queryContactRecordsByUser(owner);
    expect(list).toMatchObject([{ gender: 'woman', avatarUrl: 'image', createdAtIso: '2026-04-22T08:15:00Z' },
      { name: 'Contact', headline: 'Status' }, { headline: '' }]);
    list[0].methods[0].value = 'private';
    contacts.replaceContactRecordsForUser(owner, list);
    expect(seed.seedDefaultContacts()).toBe(false);
    expect(contacts.queryContactRecordsByUser(owner)[0].methods[0].value).toBe('private');
  });
});
