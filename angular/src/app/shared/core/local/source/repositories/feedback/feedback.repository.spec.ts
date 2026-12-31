import { TestBed } from '@angular/core/testing';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import { FeedbackDetailDto } from '../../../../contracts/feedback/feedback.interface';
import { SeedUsersRepository } from '../../../seed/repositories/accounts/users-seed.repository';
import { FEEDBACK_STATES_TABLE_NAME } from '../../entity/feedback/feedback.entity';
import { LocalMingleRepository } from '../events/mingle.repository';
import { LocalEventsRepository } from '../events/events.repository';
import { WorkspaceUsersRepository } from '../accounts/workspace-users.repository';
import { LocalFeedbackRepository } from './feedback.repository';

describe('Stored event feedback', () => {
  const eventId = 'event';
  const submittedAtIso = '2026-03-04T10:00:00Z';
  const card = {
    id: 'one', kind: 'event' as const, eventId, eventTitle: 'Event', eventSubtitle: '', eventImageUrl: '',
    eventLabel: '', eventTimeframe: '', eventStartAtIso: '', targetName: 'Alex',
    answerPrimary: 'good', answerSecondary: 'timing', selectedTraitIds: [' helpful ', '']
  };

  async function setup() {
    const db = TestBed.inject(WorkspaceLocalMemoryDb);
    await db.resetStorage();
    const [guest, host, peer] = TestBed.inject(SeedUsersRepository).seedDefaults();
    const repo = TestBed.inject(LocalFeedbackRepository);
    const users = TestBed.inject(WorkspaceUsersRepository);
    const events = TestBed.inject(LocalEventsRepository);
    vi.spyOn(events, 'feedbackAdminUserIds').mockReturnValue([host.id, 'missing', '']);
    const eventRows = vi.spyOn(events, 'queryItemsByUser').mockReturnValue([{ id: eventId, creatorUserId: host.id }] as any);
    const counts = (id: string) => users.queryUserById(id)!.activities.feedbackCounts!;
    const detail = new FeedbackDetailDto({ eventId, submittedAtIso, cards: [
      { ...card, targetUserId: host.id, targetRole: 'Admin' },
      { ...card, id: 'two', kind: 'attendee', targetUserId: peer.id, targetRole: 'Manager' }
    ] });
    return { db, guest, host, peer, repo, users, detail, eventRows, counts };
  }

  it('checks completed contacts only for Mingle events', async () => {
    const { guest, peer, repo } = await setup();
    const completed = vi.spyOn(TestBed.inject(LocalMingleRepository), 'completedPeers')
      .mockReturnValue({ mixer: [peer.id] });
    const events: Parameters<typeof repo.queryMinglePeers>[1] = [{ id: eventId }, { id: 'mixer', mode: 'Mingle' }];
    expect(repo.queryMinglePeers(guest.id, events)).toEqual({ mixer: [peer.id] });
    expect(completed).toHaveBeenCalledExactlyOnceWith(guest.id, ['mixer']);
  });

  it('resolves the stored answer by key and filters hidden targets without mutating the saved entry', async () => {
    const { guest, host, peer, repo, users, detail } = await setup();
    repo.submitFeedback(guest.id, detail);
    const hidden = vi.spyOn(users, 'isHiddenPeer').mockImplementation((viewer, id) => viewer === guest.id && id === peer.id);
    const actual = repo.queryFeedbackState(' ' + guest.id, ' event ')!;
    expect(actual.answersByCardId?.['one']).toMatchObject({ targetUserId: host.id, primaryValue: 'good', personalityTraitIds: ['helpful'] });
    expect(actual.answersByCardId?.['two']).toBeUndefined();
    actual.answersByCardId!['one'].personalityTraitIds.length = 0;
    hidden.mockRestore();
    const stored = repo.queryFeedbackStates(guest.id);
    expect(stored[0].answersByCardId?.['two'].targetRole).toBe('Manager');
    expect(stored[0].answersByCardId?.['one'].personalityTraitIds).toEqual(['helpful']);
    expect(repo.queryFeedbackStates(host.id)).toEqual([]);
    expect(repo.queryFeedbackState(guest.id, 'other')).toBeUndefined();
  });

  it('applies one badge change per transition and keeps the answer when editing a note', async () => {
    const { guest, host, repo, detail, counts, db } = await setup();
    const initial = counts(host.id)?.ownEvents ?? 0;
    repo.submitFeedback(guest.id, detail);
    repo.submitFeedback(guest.id, detail);
    expect(counts(host.id).ownEvents).toBe(initial + 1);
    repo.saveFeedbackNote({ userId: guest.id, eventId, text: ' Great game ' });
    expect(repo.queryFeedbackState(guest.id, eventId)).toMatchObject({ organizerNote: 'Great game', submittedAtIso });
    repo.removeFeedbackEvent(guest.id, eventId);
    expect(counts(host.id).ownEvents).toBe(initial);
    expect(repo.queryFeedbackState(guest.id, eventId)?.removedAtIso).toBeTruthy();
    repo.restoreFeedbackEvent(guest.id, eventId);
    expect(counts(host.id).ownEvents).toBe(initial + 1);
    expect(db.read()[FEEDBACK_STATES_TABLE_NAME].ids).toEqual([guest.id + '::event']);
  });

  it('returns only visible, nonempty responses from others and preserves legacy answer timestamps', async () => {
    const { db, repo, guest, host, peer, users, detail } = await setup();
    repo.submitFeedback(guest.id, detail);
    for (const id of ['deleted', 'hidden', host.id, peer.id]) {
      repo.saveFeedbackNote({ userId: id, eventId, text: id });
    }
    repo.removeFeedbackEvent('empty', eventId);
    repo.saveFeedbackNote({ userId: peer.id, eventId: 'other', text: 'Another note' });
    vi.spyOn(users, 'isHiddenPeer').mockImplementation((_, id) => id === 'hidden');
    const lookup = users.queryUserById.bind(users);
    vi.spyOn(users, 'queryUserById').mockImplementation(id =>
      id === peer.id ? { ...lookup(id)!, gender: 'woman', name: 'Jo Doe', initials: '' } : lookup(id));
    const received = repo.queryReceivedFeedback(host.id, [eventId, 'other']);
    expect(received.map(r => r.eventId)).toEqual(['other', eventId]);
    const entries = received[1].entries;
    expect(entries).toHaveLength(3);
    expect(entries[0].viewerUserId).toBe(guest.id);
    expect(entries[1]).toMatchObject({ viewerUserId: 'deleted', viewerName: 'deleted' });
    expect(entries[2]).toMatchObject({ viewerGender: 'woman', viewerInitials: 'JD' });
    const key = guest.id + '::event';
    db.write(state => {
      const table = state[FEEDBACK_STATES_TABLE_NAME];
      return { ...state, [FEEDBACK_STATES_TABLE_NAME]: { ...table, ids: [...table.ids, 'missing'],
        byId: { ...table.byId, [key]: { ...table.byId[key], submittedAtIso: null } } } };
    });
    const stats = repo.queryReceivedFeedbackStatRecords(host.id, eventId);
    expect(stats).toHaveLength(3);
    expect(stats[0]).toMatchObject({ viewerUserId: guest.id, submittedAtIso, overallValue: 'good',
      improveValue: 'timing', personalityTraitIds: ['helpful'] });
    expect(stats[1].overallValue).toBe('');
    expect(repo.queryFeedbackStates(guest.id)[0].submittedAtIso).toBe('');
  });

  it('limits statistics to an active organizer or admin of this event', async () => {
    const { repo, guest, host, eventRows } = await setup();
    repo.saveFeedbackNote({ userId: guest.id, eventId, text: 'Nice game' });
    eventRows.mockReturnValue([{ type: 'invitations' }, { status: 'T' }, { adminIds: ['other'] }] as any);
    expect(repo.queryReceivedFeedbackStatRecords(host.id, eventId)).toEqual([]);
    eventRows.mockReturnValue([{ adminIds: [host.id] }] as any);
    expect(repo.queryReceivedFeedbackStatRecords(host.id, eventId)).toHaveLength(1);
    expect(eventRows).toHaveBeenLastCalledWith(host.id, eventId);
  });

  it('limits comments by Unicode code point and supplies missing role and date', async () => {
    const { guest, repo } = await setup();
    const answer = (n: number) => new FeedbackDetailDto({ eventId, cards: [{ ...card, eventComment: '🎾'.repeat(n) }] });
    expect(() => repo.submitFeedback(guest.id, answer(161))).toThrow('160');
    expect(repo.queryFeedbackStates(guest.id)).toEqual([]);
    repo.submitFeedback(guest.id, answer(160));
    const state = repo.queryFeedbackState(guest.id, eventId)!;
    expect(state.answersByCardId?.['one']).toMatchObject({ targetRole: 'Member', targetUserId: null });
    expect(state.submittedAtIso).toBeTruthy();
  });

  it('ignores requests without an identity, event or answer', async () => {
    const { guest, repo, db } = await setup();
    repo.removeFeedbackEvent('', eventId);
    repo.restoreFeedbackEvent(guest.id, ' ');
    repo.submitFeedback(guest.id, new FeedbackDetailDto());
    expect(repo.queryFeedbackStates('')).toEqual([]);
    expect(repo.queryReceivedFeedback(' ', [eventId])).toEqual([]);
    expect(repo.queryReceivedFeedback(guest.id, [])).toEqual([]);
    expect(repo.queryReceivedFeedbackStatRecords('', eventId)).toEqual([]);
    expect(repo.queryReceivedFeedbackStatRecords(guest.id, '')).toEqual([]);
    expect(db.read()[FEEDBACK_STATES_TABLE_NAME].ids).toEqual([]);
  });
});
