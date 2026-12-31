import { TestBed } from '@angular/core/testing';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import type { ActivityEventRecord } from '../../../../contracts/common/activity.interface';
import type { ActivityMemberRecord } from '../../entity/common/activity.entity';
import type { WorkspaceUserRecord } from '../../entity/accounts/workspace-user.entity';
import { LocalMingleRepository } from './mingle.repository';
import { LocalEventsRepository } from './events.repository';
import { LocalActivityMembersRepository } from './activity-members.repository';
import { completedMinglePeerIds } from '../../mappers/events/mingle.mapper';
import { LocalFeedbackRepository } from '../feedback/feedback.repository';

const start = Date.parse('2030-04-18T19:00:00Z');
describe('LocalMingleRepository', () => {
  let db: WorkspaceLocalMemoryDb;
  let repository: LocalMingleRepository;
  beforeEach(async () => {
    TestBed.configureTestingModule({});
    db = TestBed.inject(WorkspaceLocalMemoryDb);
    await db.resetStorage();
    vi.spyOn(Date, 'now').mockReturnValue(start);
    repository = TestBed.inject(LocalMingleRepository);
    const event = {
      id: 'event', rating: 0, boost: 0, affinity: 0, userId: 'owner', creatorUserId: 'owner', adminIds: [], type: 'hosting', status: 'A',
      title: 'Speed meeting', subtitle: 'Rounds', avatar: 'SM', timeframe: '', inviter: null,
      unread: 0, activity: 0, trashedAtIso: null, creatorName: 'Owner', creatorInitials: 'O',
      creatorGender: 'woman', creatorCity: '', visibility: 'Public', blindMode: 'Open Event',
      startAtIso: new Date(start).toISOString(), endAtIso: new Date(start + 120_000).toISOString(),
      distanceKm: 0, imageUrl: '', sourceLink: '', location: '', locationCoordinates: null,
      capacityMin: 2, capacityMax: 10, capacityTotal: 10, frequency: 'One-time',
      ticketing: false, approvalRequired: false, policiesEnabled: false, slotsEnabled: false,
      eventType: 'main', nextSlot: null, upcomingSlots: [], acceptedMembers: 4, pendingMembers: 0,
      acceptedMemberUserIds: ['a', 'b', 'c', 'd'], pendingMemberUserIds: [], invitedMemberUserIds: [],
      pendingRequestMemberUserIds: [], pendingReason: null, topics: [], subEventsEnabled: true,
      subEventDefinitions: [], subEvents: [], mode: 'Mingle',
      mingleConfiguration: { groupSize: 2, plannedRounds: 2, roundDurationMinutes: 1,
        breakDurationMinutes: 1, requireGenderBalance: false }
    } as ActivityEventRecord;
    const users = ['owner', 'a', 'b', 'c', 'd'].map((id, index) => ({ id, name: id, initials: id,
      gender: index % 2 ? 'woman' : 'man', profileStatus: 'public', images: [], age: 30, birthday: '2000-01-01', city: 'Budapest',
      height: '', physique: '', languages: [], horoscope: '', statusText: '', hostTier: '', traitLabel: '',
      completion: 100, headline: '', about: '', activities: { game: 0, chats: 0, invitations: 0, events: 0, hosting: 0 } } as WorkspaceUserRecord));
    const members = users.map(user => member(user.id, user.gender, user.id === 'owner'));
    db.write(state => ({ ...state,
      events: { byId: { event }, ids: ['event'] },
      users: { byId: Object.fromEntries(users.map(user => [user.id, user])), ids: users.map(user => user.id) },
      activityMembers: { byId: Object.fromEntries(members.map(item => [item.id, item])), ids: members.map(item => item.id),
        idsByOwnerKey: { 'event:event': members.map(item => item.id) } }
    }));
  });
  afterEach(() => { vi.restoreAllMocks(); TestBed.resetTestingModule(); });

  it('keeps outsider state private and excludes organizer-only and pending memberships from tables', () => {
    expect(repository.query('a', 'event')).toBeNull();
    expect(() => repository.apply('event', 'a', 'start')).toThrow('MINGLE_MANAGE_FORBIDDEN');
    const state = repository.apply('event', 'owner', 'start');
    expect(state.tables).toHaveLength(2);
    expect(state.tables.flatMap(table => table.participants.map(user => user.userId)).sort()).toEqual(['a', 'b', 'c', 'd']);
    expect(repository.query('outsider', 'event')).toBeNull();
    expect(repository.query('a', 'event')?.tables).toHaveLength(1);
    expect(db.read().notifications.ids).toHaveLength(4);
    const groups = TestBed.inject(LocalEventsRepository).queryTournamentStageGroups({ eventId: 'event', stageId: 'mingle-round-1', userId: 'owner' });
    expect(groups).toHaveLength(2);
    expect(groups.map(group => group.membersAccepted)).toEqual([2, 2]);
  });

  it('shows planned, active and completed rounds with the tables of that round only', () => {
    const events = TestBed.inject(LocalEventsRepository);
    const stages = () => events.queryTournamentGroups({ eventId: 'event', userId: 'owner' })!.stages;
    expect(stages()).toMatchObject([
      { stageStatus: 'RS', startAt: '2030-04-18T19:00:00.000Z', groups: [] },
      { stageStatus: 'RS', startAt: '2030-04-18T19:02:00.000Z', groups: [] }
    ]);
    repository.apply('event', 'owner', 'start');
    expect(stages()[0]).toMatchObject({ stageStatus: 'A', groups: [
      { id: 'event:mingle-round-1:table:1', membersAccepted: 2 },
      { id: 'event:mingle-round-1:table:2', membersAccepted: 2 }
    ] });
    repository.apply('event', 'owner', 'next');
    expect(stages()).toMatchObject([{ stageStatus: 'F' }, { stageStatus: 'RS', groups: [] }]);
    repository.apply('event', 'owner', 'next');
    expect(stages()[1].groups.map(group => group.id)).toEqual([
      'event:mingle-round-2:table:1', 'event:mingle-round-2:table:2'
    ]);
  });

  it('rejects an old break confirmation after the next round starts without changing that round', () => {
    repository.apply('event', 'owner', 'start', 0);
    const breakState = repository.apply('event', 'owner', 'next');
    const nextRound = repository.apply('event', 'owner', 'next', breakState.revision);
    expect(nextRound.status).toBe('ROUND');
    expect(nextRound.roundNumber).toBe(2);
    const before = structuredClone(db.read());
    expect(() => repository.apply('event', 'owner', 'next', breakState.revision)).toThrow('MINGLE_STATE_CHANGED');
    expect(db.read()).toEqual(before);
  });

  it('preserves paused time across a persisted-state round trip and advances elapsed phases once', async () => {
    repository.apply('event', 'owner', 'start');
    vi.mocked(Date.now).mockReturnValue(start + 20_000);
    expect(repository.apply('event', 'owner', 'pause').remainingSeconds).toBe(40);
    const snapshot = structuredClone(db.read());
    await repository.flushToIndexedDb();
    db.write(() => snapshot);
    vi.mocked(Date.now).mockReturnValue(start + 600_000);
    expect(repository.query('a', 'event')?.remainingSeconds).toBe(40);
    expect(repository.apply('event', 'owner', 'resume').phaseEndsAtIso).toBe(new Date(start + 640_000).toISOString());
    vi.mocked(Date.now).mockReturnValue(start + 640_000);
    expect(repository.query('a', 'event')?.status).toBe('BREAK');
    vi.mocked(Date.now).mockReturnValue(start + 700_000);
    expect(repository.query('a', 'event')?.roundNumber).toBe(2);
    expect(db.read().notifications.ids).toHaveLength(8);
    expect(repository.query('a', 'event')?.revision).toBe(5);
    expect(db.read().notifications.ids).toHaveLength(8);
    await db.resetStorage();
    expect(db.read().mingleSessions.ids).toEqual([]);
  });

  it('freezes actual edited table members at completion and uses those peers for Met and feedback', () => {
    const state = repository.apply('event', 'owner', 'start');
    const table = state.tables.find(table => table.participants.some(user => user.userId === 'a'))!;
    const previousPeer = table.participants.find(user => user.userId !== 'a')!.userId;
    const replacement = ['b', 'c', 'd'].find(id => id !== previousPeer)!;
    const members = TestBed.inject(LocalActivityMembersRepository);
    expect(members.queryMetUserIds('a')).toEqual([]);
    const records = members.peekRecordsByOwner({ ownerType: 'group', ownerId: table.memberOwnerId });
    members.replaceRecordsByOwner({ ownerType: 'group', ownerId: table.memberOwnerId }, [
      records.find(record => record.userId === 'a')!,
      { ...records.find(record => record.userId === previousPeer)!, userId: replacement, id: `edited:${replacement}` }
    ]);
    repository.apply('event', 'owner', 'complete');
    const session = db.read().mingleSessions.byId['event'];
    expect(completedMinglePeerIds(session, 'a')).toEqual([replacement]);
    expect(members.queryMetUserIds('a')).toEqual([replacement]);
    expect(Object.values(db.read().userRates.byId).some(rate => rate.met && [rate.fromUserId, rate.toUserId].includes('a')
      && [rate.fromUserId, rate.toUserId].includes(replacement) && rate.scoreGiven === 0 && rate.scoreReceived === 0)).toBe(true);
    const event = db.read().events.byId['event'];
    expect(TestBed.inject(LocalFeedbackRepository).queryMinglePeers('a', [event])).toEqual({ event: [replacement] });
    members.replaceRecordsByOwner({ ownerType: 'group', ownerId: table.memberOwnerId }, []);
    expect(repository.query('a', 'event', 1)?.tables[0].participants.map(user => user.userId).sort()).toEqual(['a', replacement].sort());
  });

  for (const mode of ['Casual', 'Tournament'] as const) {
    it(`does not start a live round or change memberships for ${mode}`, () => {
      db.write(state => ({ ...state, events: { ...state.events, byId: {
        event: { ...state.events.byId['event'], mode }
      } } }));
      const before = structuredClone(db.read().activityMembers);
      expect(repository.query('owner', 'event')).toBeNull();
      expect(() => repository.apply('event', 'owner', 'start')).toThrow('MINGLE_EVENT_NOT_FOUND');
      expect(db.read().activityMembers).toEqual(before);
      expect(db.read().mingleSessions.ids).toEqual([]);
      expect(db.read().notifications.ids).toEqual([]);
      expect(db.read().userRates.ids).toEqual([]);
    });
  }

  it('waits when balanced full tables are impossible and does not create a partial session', () => {
    db.write(state => ({ ...state, events: { ...state.events, byId: { event: { ...state.events.byId['event'],
      mingleConfiguration: { ...state.events.byId['event'].mingleConfiguration!, requireGenderBalance: true, groupSize: 6 } } } } }));
    expect(() => repository.apply('event', 'owner', 'start')).toThrow('MINGLE_TABLE_ASSIGNMENT_UNAVAILABLE_GENDER_BALANCE');
    expect(db.read().mingleSessions.ids).toEqual([]);
    expect(db.read().notifications.ids).toEqual([]);
  });
  it('only advances a valid live session and leaves repeat actions idempotent', () => {
    const apply = (action: string) => repository.apply('event', 'owner', action);
    expect(repository.query(' ')).toBeNull();
    expect(repository.completedPeers('a', ['unknown'])).toEqual({ unknown: [] });
    expect(() => apply('pause')).toThrow('MINGLE_SESSION_NOT_STARTED');
    const running = apply('start');
    expect(apply('start')).toEqual(running);
    expect(apply('resume')).toEqual(running);
    expect(() => apply('invalid')).toThrow('MINGLE_ACTION_UNSUPPORTED');
    const paused = apply('pause');
    expect(apply('pause')).toEqual(paused);
    expect(() => apply('next')).toThrow('MINGLE_STATE_CANNOT_ADVANCE');
    const stopped = apply('stop');
    expect(apply('complete')).toEqual(stopped);
    expect(repository.query('a')).toBeNull();
    expect(apply('start').roundNumber).toBe(2);
    expect(apply('next').status).toBe('COMPLETED');
    expect(() => apply('start')).toThrow('MINGLE_ROUND_LIMIT_REACHED');
  });

  it('preserves the break if the next round cannot be assigned and resumes after the roster recovers', () => {
    repository.apply('event', 'owner', 'start');
    repository.apply('event', 'owner', 'next');
    const members = TestBed.inject(LocalActivityMembersRepository);
    const owner = { ownerType: 'event' as const, ownerId: 'event' };
    const roster = members.peekRecordsByOwner(owner);
    members.replaceRecordsByOwner(
      owner,
      roster.filter(m => m.userId === 'a')
    );
    vi.mocked(Date.now).mockReturnValue(start + 61_000);
    expect(repository.query('owner')?.status).toBe('BREAK');
    expect(() => repository.apply('event', 'owner', 'next')).toThrow('MINGLE_MEMBERS_INSUFFICIENT');
    members.replaceRecordsByOwner(owner, roster);
    expect(repository.query('a')?.roundNumber).toBe(2);
  });

  it('sends a waiting notification when gender balance leaves two participants out', () => {
    db.write(state => ({
      ...state,
      events: {
        ...state.events,
        byId: {
          event: {
            ...state.events.byId['event'],
            mingleConfiguration: {
              ...state.events.byId['event'].mingleConfiguration!,
              requireGenderBalance: true,
              groupSize: 2
            }
          }
        }
      },
      activityMembers: {
        ...state.activityMembers,
        byId: { ...state.activityMembers.byId, 'event:event:b': member('b', 'woman') }
      }
    }));
    const result = repository.apply('event', 'owner', 'start');
    expect(result.tables).toHaveLength(1);
    const waiting = Object.values(db.read().notifications.byId).filter(
      n => n.kind === 'mingle-table-waiting'
    );
    expect(waiting).toHaveLength(2);
    expect(repository.query(waiting[0].recipientUserId)?.waitingForTable).toBe(true);
    expect(repository.query('owner', 'event', 42)?.tables).toEqual([]);
    expect(repository.query('owner', 'event', 42)?.roundNumber).toBe(1);
  });

  it.each([null, 'summer'])('uses only participant ratings for campaign %s', campaignId => {
    const stamp = new Date(start).toISOString();
    const rate = (
      id: string,
      fromUserId: string,
      toUserId: string,
      value: number,
      campaignId: string | null = null
    ) => ({
      id,
      fromUserId,
      toUserId,
      ownerUserId: fromUserId,
      rate: value,
      scoreGiven: value,
      mode: 'single' as const,
      campaignId,
      createdAtIso: stamp,
      updatedAtIso: stamp
    });
    const rows = [
      rate('summer', 'c', 'b', 10, 'summer'),
      rate('winter', 'c', 'b', 2, 'winter'),
      rate('normal', 'a', 'c', 9),
      rate('unrelated', 'a', 'owner', 10)
    ];
    db.write(state => ({
      ...state,
      events: { ...state.events, byId: { event: { ...state.events.byId['event'], campaignId } } },
      userRates: {
        ...state.userRates,
        byId: Object.fromEntries(rows.map(row => [row.id, row])),
        ids: rows.map(row => row.id)
      }
    }));
    const result = repository.apply('event', 'owner', 'start');
    const a = result.tables.find(t => t.participants.some(person => person.userId === 'a'))!;
    expect(a.participants.map(p => p.userId)).toEqual(['a', campaignId ? 'd' : 'c']);
  });
  it('resumes imported rounds and tolerates missing profile and configuration data on reads', () => {
    repository.apply('event', 'owner', 'start');
    repository.apply('event', 'owner', 'pause');
    const data = db.read();
    const session = { ...data.mingleSessions.byId['event'], pausedFromStatus: null };
    db.write(s => ({ ...s, mingleSessions: { ...s.mingleSessions, byId: { event: session } } }));
    expect(repository.apply('event', 'owner', 'resume').status).toBe('ROUND');
    repository.apply('event', 'owner', 'pause');
    repository.apply('event', 'owner', 'complete');
    db.write(s => ({
      ...s,
      events: {
        ...s.events,
        byId: { event: { ...s.events.byId['event'], mingleConfiguration: undefined } }
      },
      users: { ...s.users, ids: ['owner'], byId: { owner: s.users.byId['owner'] } }
    }));
    const saved = repository.query('owner', 'event');
    expect(saved?.plannedRounds).toBe(1);
    expect(saved?.tables[0].participants[0]).toMatchObject({ name: 'a', initials: '' });
    expect(() => repository.apply('event', 'owner', 'start')).toThrow('MINGLE_CONFIGURATION_REQUIRED');
  });

  it('rejects assignments when a member blocks all peers', () => {
    db.write(s => ({
      ...s,
      users: {
        ...s.users,
        byId: { ...s.users.byId, a: { ...s.users.byId['a'], blockedUserIds: ['b', 'c', 'd'] } }
      }
    }));
    expect(() => repository.apply('event', 'owner', 'start')).toThrow(
      'MINGLE_TABLE_ASSIGNMENT_UNAVAILABLE'
    );
  });

  it('skips orphaned sessions, tolerates empty table membership and stops a paused break', () => {
    const result = repository.apply('event', 'owner', 'start');
    const memberRepo = TestBed.inject(LocalActivityMembersRepository);
    memberRepo.replaceRecordsByOwner({ ownerType: 'group', ownerId: result.tables[0].memberOwnerId }, []);
    const extra = {
      ...db.read().mingleSessions.byId['event'],
      eventId: 'gone',
      updatedAtIso: new Date(start + 1000).toISOString()
    };
    db.write(s => ({
      ...s,
      mingleSessions: { ids: ['gone', 'event'], byId: { ...s.mingleSessions.byId, gone: extra } }
    }));
    expect(repository.query('owner')?.tables[0].participants).toEqual([]);
    repository.apply('event', 'owner', 'next');
    repository.apply('event', 'owner', 'pause');
    expect(repository.apply('event', 'owner', 'complete').status).toBe('COMPLETED');
    memberRepo.replaceRecordsByOwner({ ownerType: 'event', ownerId: 'event' }, []);
    expect(() => repository.apply('event', 'owner', 'start')).toThrow('MINGLE_MEMBERS_INSUFFICIENT');
  });
  it('uses the owner group for legacy records and checks roster access independently of event visibility', () => {
    const events = TestBed.inject(LocalEventsRepository);
    const stored: ActivityEventRecord = { ...db.read().events.byId['event'], adminIds: ['owner'] };
    Reflect.deleteProperty(stored, 'creatorUserId');
    vi.spyOn(events, 'queryEventRecordById').mockReturnValue(stored);
    repository.apply('event', 'owner', 'start');
    delete stored.adminIds;
    expect(repository.query('owner', 'event')).toBeNull();
    expect(repository.query('a', 'event')?.canManage).toBe(false);
  });
});

function member(userId: string, gender: 'woman' | 'man', organizerOnly = false): ActivityMemberRecord {
  return { id: `event:event:${userId}`, userId, name: userId, initials: userId, gender, city: '', statusText: '',
    role: organizerOnly ? 'Admin' : 'Member', status: 'accepted', pendingSource: null, requestKind: null,
    invitedByActiveUser: false, metAtIso: '', actionAtIso: '', metWhere: 'Speed meeting', avatarUrl: '', organizerOnly,
    ownerType: 'event', ownerId: 'event', ownerKey: 'event:event', createdMs: start, updatedMs: start,
    createdAtIso: new Date(start).toISOString(), updatedAtIso: new Date(start).toISOString() };
}
