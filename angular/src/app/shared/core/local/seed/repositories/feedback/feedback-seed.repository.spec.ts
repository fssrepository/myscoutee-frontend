import { TestBed } from '@angular/core/testing';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import { SeedFeedbackBuilder } from '../../builders/feedback/feedback-seed.builder';
import { SeedFeedbackRepository } from './feedback-seed.repository';
import { FEEDBACK_STATES_TABLE_NAME } from '../../../source/entity/feedback/feedback.entity';
import { ACTIVITY_MEMBERS_TABLE_NAME, type ActivityMemberRecord } from '../../../source/entity/common/activity.entity';
import type { WorkspaceUserRecord } from '../../../source/entity/accounts/workspace-user.entity';
import type { ActivityEventRecord } from '../../../../contracts/common/activity.interface';

const users = ['host', 'alice', 'bob', 'claire', 'dan'].map(id => ({ id, name: id } as WorkspaceUserRecord));
const event = (id: string, extra: Partial<ActivityEventRecord> = {}) => ({
  id, userId: 'host', creatorUserId: 'host', title: 'Meeting', startAtIso: '2021-01-01T10:00Z',
  acceptedMembers: 3, capacityTotal: 4, acceptedMemberUserIds: ['alice', 'bob', 'claire'], status: 'A', ...extra
} as ActivityEventRecord);

describe('Feedback demo answers', () => {
  const values = [{ value: 'positive', impressionTag: 'helpful' }];
  const options = {
    users: new Map(users.map(user => [user.id, user])), activeUser: users[1], feedbackUnlockDelayMs: 120000,
    eventOverallOptions: values, hostImproveOptions: values,
    attendeeCollabOptions: [], attendeeRejoinOptions: [], personalityTraitOptions: [{ id: ' friendly ' }]
  };

  it('builds stable event and peer answers with separate traits and no self rating', () => {
    const input = { ...options, eventRecord: event('one') };
    const result = SeedFeedbackBuilder.buildSeededSubmittedState(input)!;
    expect(result).toEqual(SeedFeedbackBuilder.buildSeededSubmittedState(input));
    expect(result.organizerNote).toContain('Meeting');
    expect(Object.keys(result.answersByCardId)).toEqual([
      'feedback-event-one', 'feedback-attendee-one-bob', 'feedback-attendee-one-claire'
    ]);
    expect(result.answersByCardId['feedback-event-one']).toMatchObject({
      targetUserId: 'host', primaryValue: 'positive', tags: ['helpful'], personalityTraitIds: ['friendly']
    });
    expect(result.answersByCardId['feedback-attendee-one-bob']).toMatchObject({ eventComment: '', tags: [] });
  });

  it('rejects invalid IDs, admins, unreleased events and missing start times', () => {
    for (const row of [{} as ActivityEventRecord, event(''), event('admin', { adminIds: ['alice'] }), event('bad', { startAtIso: 'bad' }),
      event('missing', { startAtIso: undefined }), event('future', { startAtIso: '2200-01-01' })]) {
      expect(SeedFeedbackBuilder.buildSeededSubmittedState({ ...options, eventRecord: row })).toBeNull();
    }
  });

  it('uses the seed fallback host for missing creators and permits empty trait options', () => {
    const row = event('test', { creatorUserId: undefined });
    const result = SeedFeedbackBuilder.buildSeededSubmittedState({ ...options, eventRecord: row, personalityTraitOptions: [] })!;
    expect(result.answersByCardId['feedback-event-test'].targetUserId).not.toBe('alice');
    expect(result.answersByCardId['feedback-event-test'].personalityTraitIds).toEqual([]);
    const alone = SeedFeedbackBuilder.buildSeededSubmittedState({
      ...options, users: new Map([['alice', users[1]]]), eventRecord: event('solo', { creatorUserId: 'missing' }),
      personalityTraitOptions: [{ id: ' ' }]
    })!;
    expect(alone.answersByCardId['feedback-event-solo']).toMatchObject({ targetUserId: 'alice', personalityTraitIds: [] });
  });

  it('uses the seed reference date for a legacy duplicate without a valid start', () => {
    const eventRecords = [event('b'), event('a'), event('b', { startAtIso: '' }), event('a', { startAtIso: '' })];
    const records = SeedFeedbackBuilder.buildSeededPersistedStates({ ...options, eventRecords });
    expect(records[0].eventId).toBe('b');
    expect(Date.parse(records[0].submittedAtIso!)).toBeGreaterThan(0);
  });

  it('sorts by event time and ID and rotates pending, submitted and removed entries', () => {
    const eventRecords = [event('c'), event('b'), event('a'), event('first', { startAtIso: '2020-01-01' }),
      event('d'), event('e'), event('f'), {} as ActivityEventRecord];
    const states = SeedFeedbackBuilder.buildSeededPersistedStates({ ...options, eventRecords });
    expect(states.map(state => [state.id, state.removed])).toEqual([
      ['alice::a', false], ['alice::b', true], ['alice::d', false], ['alice::e', true]
    ]);
  });
});

describe('Feedback seed persistence', () => {
  let db: WorkspaceLocalMemoryDb;
  let seed: SeedFeedbackRepository;
  beforeEach(async () => {
    db = TestBed.inject(WorkspaceLocalMemoryDb);
    await db.resetStorage();
    seed = TestBed.inject(SeedFeedbackRepository);
  });
  afterEach(() => TestBed.resetTestingModule());

  it('fills only missing showcase slots and preserves existing counts and answers on rerun', () => {
    const hosted = new Map([['host', [event('one', { status: 'T' }), event('one'), event('one'),
      event('two'), event('skip', { creatorUserId: 'bob' }), event(''), event('future', { startAtIso: '2200-02-01' })]]]);
    hosted.set('alice', ['a', 'b', 'c'].map(id => event(id, { type: 'events' })));
    expect(seed.seedDefaults([], hosted)).toBe(false);
    expect(seed.seedDefaults(users, hosted)).toBe(true);
    const first = structuredClone(db.read()[FEEDBACK_STATES_TABLE_NAME]);
    expect(first.ids.filter(id => id.endsWith('::one'))).toHaveLength(3);
    expect(first.ids.filter(id => id.endsWith('::two'))).toHaveLength(3);
    expect(first.ids).toHaveLength(8);
    expect(seed.seedDefaults(users, hosted)).toBe(false);
    expect(db.read()[FEEDBACK_STATES_TABLE_NAME]).toEqual(first);
  });

  it('uses accepted and pending members first and replaces blank feedback without duplicating its ID', () => {
    const hosted = new Map([['host', [event('one')]]]);
    const rows = ['alice', 'bob', 'claire', 'dan'].map((userId, index) => ({
      id: userId, userId, status: index === 0 ? 'accepted' : 'pending'
    } as ActivityMemberRecord));
    rows.push({ id: 'guest', userId: 'guest', status: 'removed' } as unknown as ActivityMemberRecord);
    const blank = { id: 'alice::one', userId: 'alice', eventId: 'one', submittedAtIso: null, removed: false,
      organizerNote: '', answersByCardId: undefined! };
    const visible = { ...blank, id: 'bob::one', userId: 'bob', organizerNote: 'Do not replace' };
    db.write(state => ({ ...state,
      [ACTIVITY_MEMBERS_TABLE_NAME]: { ...state[ACTIVITY_MEMBERS_TABLE_NAME],
        idsByOwnerKey: { 'event:one': [...rows.map(row => row.id), 'missing'] },
        byId: Object.fromEntries(rows.map(row => [row.id, row])) },
      [FEEDBACK_STATES_TABLE_NAME]: { ids: [blank.id, visible.id], byId: { [blank.id]: blank, [visible.id]: visible } }
    }));
    expect(seed.seedDefaults(users, hosted)).toBe(true);
    const table = db.read()[FEEDBACK_STATES_TABLE_NAME];
    expect(table.byId[visible.id]).toEqual(visible);
    expect(table.ids).toEqual([blank.id, visible.id, 'claire::one']);
    expect(table.byId[blank.id].organizerNote).toContain('Meeting');
  });

  it('prefers the published copy, falls back to the owner and ignores unresolvable records', () => {
    const hosted = new Map([['host', [
      event('one', { status: 'DR', title: 'Unpublished' }),
      event('one', { status: undefined, creatorUserId: undefined, adminIds: ['host'] }),
      event('lost', { userId: undefined, creatorUserId: undefined, adminIds: ['host'] }),
      {} as ActivityEventRecord
    ]]]);
    const peers = [...users, { id: 'guest' } as WorkspaceUserRecord];
    expect(seed.seedDefaults(peers, hosted)).toBe(true);
    const table = db.read()[FEEDBACK_STATES_TABLE_NAME];
    expect(table.ids).toHaveLength(1);
    expect(table.byId[table.ids[0]].organizerNote).toContain('Meeting');
  });

  it('does not seed a solo host or events with an unknown organizer', () => {
    const hosted = new Map([['host', [event('one'), event('two', { creatorUserId: 'unknown', adminIds: ['host'] })]]]);
    expect(seed.seedDefaults([users[0]], hosted)).toBe(false);
  });
});
