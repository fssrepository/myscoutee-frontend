import type { WorkspaceUserRecord } from '../../../source/entity/accounts/workspace-user.entity';
import { SeedEventsBuilder } from '../events/events-seed.builder';
import { SeedNotificationsBuilder } from './notification-seed.builder';

describe('SeedNotificationsBuilder', () => {
  const users: WorkspaceUserRecord[] = [
    {
      id: 'u3',
      name: 'Nagy Eszter',
      initials: 'NE',
      images: ['eszter.jpg'],
      activities: {
        game: 0,
        chats: 0,
        invitations: 0,
        events: 0,
        hosting: 0
      }
    } as WorkspaceUserRecord,
    {
      id: 'u1',
      name: 'Farkas Anna',
      initials: 'FA',
      images: ['anna.jpg'],
      activities: {
        game: 0,
        chats: 0,
        invitations: 0,
        events: 0,
        hosting: 0
      }
    } as WorkspaceUserRecord
  ];

  function table(rows: WorkspaceUserRecord[]) {
    return { ids: rows.map(row => row.id), byId: Object.fromEntries(rows.map(row => [row.id, row])) };
  }

  it('returns no notifications for a blank id and uses only the required number of general senders', () => {
    expect(SeedNotificationsBuilder.buildForUser(' ', table(users))).toEqual([]);
    const donors = Array.from({ length: 60 }, (_, i) => ({ ...users[0], id: String(i) }));
    const rows = table(donors);
    Object.defineProperty(rows.byId, '59', { get() { throw new Error('unneeded sender'); } });
    const result = SeedNotificationsBuilder.buildForUser('guest', rows);
    expect(result).toHaveLength(32);
    expect(result.every(row => row.recipientUserId === 'guest')).toBe(true);
  });

  it('resolves invitation senders by explicit ID or the first eligible name, preserving read state', () => {
    const rows = table([
      ...users, { ...users[0], id: 'admin', admin: true, name: 'Lina Admin' },
      { ...users[0], id: 'first', name: 'Lina Grey' }, { ...users[0], id: 'later', name: 'Lina' },
      { ...users[0], id: 'other', name: 'Lina Grey' }
    ]);
    rows.ids.unshift('missing');
    const [invite] = SeedEventsBuilder.buildSeedInvitations('u1');
    const spy = vi.spyOn(SeedEventsBuilder, 'buildSeedInvitations').mockReturnValueOnce([
      { ...invite, inviter: ' Lina ' }, { ...invite, inviter: 'LINA GREY', creatorUserId: ' later ' },
      { ...invite, inviter: 'Lina', creatorUserId: 'absent' }, { ...invite, inviter: '', unread: 0, description: '' },
      { ...invite, inviter: 'lina grey' }, { ...invite, inviter: 'Farkas' }
    ]);
    const result = SeedNotificationsBuilder.buildForUser(' u1 ', rows).slice(0, 6);
    expect(spy).toHaveBeenCalledExactlyOnceWith('u1');
    spy.mockRestore();
    expect(result.map(item => item.senderUserId)).toEqual(['first', 'later', 'absent', null, 'first', null]);
    expect(result[3]).toMatchObject({
      senderName: 'An event organizer', readAtIso: expect.any(String), payload: { eventTitle: 'Event invitation' }
    });
  });

  it('builds a cursor-pagination-sized category mix for the selected user', () => {
    const records = SeedNotificationsBuilder.buildForUser('u3', table(users));
    const invitations = SeedEventsBuilder.buildSeedInvitationItemsByUser()['u3'] ?? [];

    expect(records.length).toBe(32 + invitations.length);
    expect(records.filter(record => !record.readAtIso).length).toBe(24 + invitations.length);
    expect(new Set(records.map(record => record.category))).toEqual(new Set([
      'user',
      'chat',
      'event',
      'event-admin',
      'asset',
      'app-admin',
      'scheduled'
    ]));
    expect(records.every(record => record.recipientUserId === 'u3')).toBe(true);
    expect(new Set(records.map(record => record.id)).size).toBe(records.length);
    expect(records
      .filter(record => record.kind === 'event-invite')
      .map(record => record.sourceId)
    ).toEqual(invitations.map(invitation => invitation.id));
  });

  it('targets any selected demo member without leaking the previous recipient', () => {
    const records = SeedNotificationsBuilder.buildForUser('u1', table(users));
    const invitations = SeedEventsBuilder.buildSeedInvitationItemsByUser()['u1'] ?? [];

    expect(records.length).toBe(32 + invitations.length);
    expect(records.every(record => record.recipientUserId === 'u1')).toBe(true);
    expect(records.every(record => record.id.startsWith('u1:notification-'))).toBe(true);
    expect(records
      .filter(record => record.kind === 'event-invite')
      .map(record => record.sourceId)
    ).toEqual(invitations.map(invitation => invitation.id));
  });
});
