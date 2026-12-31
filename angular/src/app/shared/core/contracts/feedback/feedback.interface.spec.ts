import {
  FeedbackDetailDto, FeedbackPageResultDto, type FeedbackCardDto, type FeedbackDto,
  type FeedbackReceivedEntryDto, type SubmittedFeedbackAnswer
} from './feedback.interface';

const date = '2026-03-01T10:00:00Z';
const answer: SubmittedFeedbackAnswer = {
  cardId: 'old', eventId: 'event', kind: 'attendee', targetUserId: 'alice', targetRole: 'Manager',
  primaryValue: ' good ', secondaryValue: ' yes ', eventComment: ' comment ', personalityTraitIds: [' kind ', ''],
  tags: ['tag ', ' '], submittedAtIso: date
};
const card: FeedbackCardDto = {
  id: 'alice', eventId: 'event', kind: 'attendee', targetUserId: 'alice', attendeeUserId: 'alice',
  targetRole: 'Manager', eventTitle: 'Title', eventSubtitle: 'City', eventImageUrl: 'event.png', eventTimeframe: 'morning',
  eventStartAtIso: date, eventLabel: 'Sun', targetName: 'Alice', targetAge: 25, targetCity: 'City', targetGender: 'woman',
  targetTraitLabel: 'Friendly', targetImageUrl: 'avatar.png', selectedTraitIds: [' kind ']
};
const host: FeedbackCardDto = { ...card, id: 'host', kind: 'event', targetRole: 'Admin', targetUserId: 'host' };
const event: FeedbackDto = {
  eventId: 'event', title: ' Title ', subtitle: ' City ', timeframe: ' morning ', imageUrl: ' img ', startAtMs: 21,
  pendingCards: 2, totalCards: 2, isRemoved: false, isFeedbacked: false, feedbackedAtMs: null
};
const response: FeedbackReceivedEntryDto = {
  viewerUserId: 'alice', viewerName: ' Alice ', viewerInitials: 'A', viewerGender: 'woman', viewerImageUrl: 'avatar.png',
  eventId: 'event', submittedAtIso: date, updatedAtIso: '', organizerNote: ' note ', answers: [answer]
};

describe('Feedback page', () => {
  it('keeps the first received batch per event through edits, including events outside the loaded page', () => {
    const page = new FeedbackPageResultDto({ items: [event], receivedEvents: [
      { eventId: ' event ', entries: [response, {} as FeedbackReceivedEntryDto] },
      { eventId: 'event', entries: [] },
      { eventId: 'other', entries: [{ viewerUserId: 'bob' } as FeedbackReceivedEntryDto] },
      { eventId: ' ', entries: [response] },
      { eventId: 'empty', entries: undefined! }
    ] });
    expect(page.receivedEvents).toHaveLength(4);
    expect(page.receivedEntries(' event ')).toEqual([{ ...response, viewerName: 'Alice', organizerNote: 'note',
      answers: [{ ...answer, primaryValue: 'good', secondaryValue: 'yes', eventComment: '' }] }]);
    expect(page.receivedEntries('other')[0]).toMatchObject({ eventId: 'other', viewerUserId: 'bob', answers: [] });
    expect(page.itemById('other')).toBeNull();
    expect(page.patchItem({ ...event, eventId: 'other' })).toBe(page);
    expect(page.receivedEntries('missing')).toEqual([]);
    expect(page.receivedEntries(' ')).toEqual([]);
    expect(page.patchOrganizerNote(' ', 'note')).toBe(page);
    const changed = page.patchOrganizerNote('event', 'note').patchOrganizerNote('event', '').patchItem(page.removeItem(event));
    expect(changed.state.organizerNotesByEventId).toEqual({});
    expect(changed.receivedEntries('event')).toBe(page.receivedEntries('event'));
    expect(changed.itemById('event')?.isRemoved).toBe(true);
    expect(changed.eventTitleById('event')).toBe('Title');
    expect(changed.eventTitleById('unknown')).toBe('this event');
  });

  it('finds the latest update, submission or first dated answer without reordering the source', () => {
    const page = new FeedbackPageResultDto({ receivedEvents: [{ eventId: 'event', entries: [
      { ...response, viewerUserId: 'first', submittedAtIso: '', answers: [{ ...answer, submittedAtIso: '' }, answer] },
      { ...response, viewerUserId: 'second', updatedAtIso: '2026-03-03' },
      { ...response, viewerUserId: 'third', submittedAtIso: '2026-03-02' },
      { ...response, viewerUserId: 'invalid', updatedAtIso: 'invalid' },
      { ...response, viewerUserId: 'missing', submittedAtIso: '', answers: [] }
    ] }] });
    const entries = page.receivedEntries('event');
    expect(FeedbackPageResultDto.entriesLatestAtMs([entries[0]])).toBe(Date.parse(date));
    expect(entries[0].viewerUserId).toBe('first');
    expect(FeedbackPageResultDto.entriesLatestAtMs(entries)).toBe(Date.parse('2026-03-03'));
    expect(FeedbackPageResultDto.entriesLatestAtMs([{} as FeedbackReceivedEntryDto])).toBeNull();
  });

  it('moves pending, completed and removed counts with the selected event and retains host totals', () => {
    const page = new FeedbackPageResultDto({
      counts: { pending: 2, feedbacked: 3, removed: 1, ownEvents: 4 }, total: 3.8, items: [event]
    });
    expect(page.total).toBe(3);
    const first = page.applySubmitToItem(event, new FeedbackDetailDto({ cards: [card] }));
    expect(first).toMatchObject({ pendingCards: 1, isFeedbacked: false, feedbackedAtMs: null });
    const last = page.applySubmitToItem(first, new FeedbackDetailDto({ cards: [host], submittedAtIso: date }));
    expect(last).toMatchObject({ pendingCards: 0, isFeedbacked: true, feedbackedAtMs: Date.parse(date) });
    const delta = page.filterCountDelta(first, last);
    expect(page.filterCountWithDelta('feedbacked', delta)).toBe(4);
    expect(page.filterCountWithDelta('pending', delta)).toBe(1);
    expect(page.filterCountWithDelta('own-events')).toBe(4);
    expect(page.filterCountWithDelta('removed', { removed: -5 })).toBe(0);
    const removed = page.removeItem(last, 98);
    expect(page.filterCountDelta(last, removed)).toEqual({ 'own-events': 0, removed: 1, feedbacked: -1, pending: 0 });
    expect(page.restoreItem(removed)).toEqual(last);
    expect(page.itemMatchesFilter({ ...event, isOwnEvent: true }, 'own-events')).toBe(true);
    expect(page.groupTimestampMs(removed, 'removed')).toBe(98);
    expect(page.groupTimestampMs(last, 'removed')).toBe(Date.parse(date));
    expect(page.groupTimestampMs(last, 'feedbacked')).toBe(Date.parse(date));
    for (const filter of ['own-events', 'feedbacked', 'pending', 'removed'] as const) {
      expect(page.groupTimestampMs(event, filter)).toBe(21);
      expect(new FeedbackPageResultDto().filterCount(filter)).toBe(0);
    }
    const invalid = new FeedbackDetailDto({ submittedAtIso: 'broken', cards: [host] });
    expect(page.applySubmitToItem(first, invalid).feedbackedAtMs).toBeGreaterThan(0);
  });

  it('normalizes stored state and skips blank keys and missing answer values', () => {
    const dates = { ' event ': ' date ', ' ': 'x', empty: '', missing: undefined! };
    const flags = { ' valid ': true as const, ' ': true as const, missing: undefined! };
    const page = new FeedbackPageResultDto({
      allItems: [{} as FeedbackDto, { eventId: ' legacy ' } as FeedbackDto],
      state: {
        submittedCardsById: flags, submittedEventsById: dates, removedEventsById: flags,
        removedEventDatesById: dates, organizerNotesByEventId: dates,
        submittedAnswersByCardId: { ' card ': answer, ' ': answer, missing: undefined! }
      }
    });
    expect(page.allItems).toHaveLength(1);
    expect(page.itemById('legacy')).toMatchObject({ startAtMs: 0, feedbackedAtMs: null, title: '' });
    expect(page.state).toEqual({
      submittedCardsById: { valid: true }, submittedEventsById: { event: 'date' }, removedEventsById: { valid: true },
      removedEventDatesById: { event: 'date' }, organizerNotesByEventId: { event: 'date' },
      submittedAnswersByCardId: { card: expect.objectContaining({ cardId: 'old', primaryValue: 'good' }) }
    });
    expect(page.state.submittedAnswersByCardId['card'].tags).not.toBe(answer.tags);
    const sparse = { kind: 'event' } as SubmittedFeedbackAnswer;
    expect(FeedbackPageResultDto.cloneSubmittedAnswer(sparse)).toMatchObject({ targetUserId: null, tags: [], eventComment: '' });
    expect(FeedbackPageResultDto.cloneFeedbackAnswersByCardId(undefined)).toEqual({});
    const copies = FeedbackPageResultDto.cloneFeedbackAnswersByCardId({ ' legacy ': sparse, ' ': answer, missing: null!,
      attendee: answer, host: { ...answer, kind: 'event', targetRole: 'Admin' } });
    expect(copies).toMatchObject({ legacy: { cardId: 'legacy' }, host: { eventComment: 'comment' },
      attendee: { personalityTraitIds: ['kind'], tags: ['tag'] } });
  });
});

describe('Feedback detail', () => {
  it('prefers exact card IDs, then the earliest matching legacy answer, without mixing targets', () => {
    const detail = new FeedbackDetailDto({ cards: [host, card,
      { ...card, id: 'manager', targetUserId: 'other' },
      { ...card, id: 'exact', targetRole: 'Member' },
      { ...card, id: 'no-target', targetUserId: undefined }
    ] });
    const result = detail.withPersistedState({
      eventId: 'event', removed: false, organizerNote: ' Message ', submittedAtIso: date, answersByCardId: {
        old: answer,
        duplicate: { ...answer, primaryValue: 'wrong' },
        unknown: {} as SubmittedFeedbackAnswer,
        h: { ...answer, kind: 'event' },
        exact: { ...answer, primaryValue: 'direct' }
      }
    });
    expect(result.organizerNote).toBe('Message');
    expect(result.cards.map(c => c.answerPrimary)).toEqual(['good', 'good', '', 'direct', '']);
    expect(result.cards[0].eventComment).toBe('comment');
    expect(result.cards[1]).toMatchObject({ eventComment: '', selectedTraitIds: ['kind'] });
    expect(result.withPersistedState(null)).toEqual(result);
    const incomplete = result.withPersistedState({
      eventId: 'event', submittedAtIso: '', organizerNote: undefined!, removed: false,
      answersByCardId: { host: { kind: 'event' } as SubmittedFeedbackAnswer }
    });
    expect(incomplete.cards[0]).toMatchObject({ answerPrimary: '', answerSecondary: '', selectedTraitIds: [], eventComment: '' });
    expect(incomplete.organizerNote).toBe('');
    expect(result.withEmptyAnswers().cards.every(c => !c.answerPrimary && !c.eventComment && !c.selectedTraitIds?.length)).toBe(true);
  });

  it('keeps only valid pending cards for this event and excludes the reviewer', () => {
    const detail = new FeedbackDetailDto({ eventId: 'event', cards: [
      host, card, { ...card, eventId: 'other' }, {} as FeedbackCardDto, { id: 'bad' } as FeedbackCardDto
    ] });
    expect(detail.cards).toHaveLength(3);
    expect(detail.pending().cards).toHaveLength(2);
    const pending = detail.pending({ activeUserId: ' alice ', fallbackTitle: ' Title ' });
    expect(pending.title).toBe('Title');
    expect(pending.cards.map(c => c.id)).toEqual(['host']);
    expect(pending.pending({ fallbackTitle: 'ignored' }).title).toBe('Title');
    expect(pending.submitted({ submittedAtIso: date }).submittedAtIso).toBe(date);
  });

  it('limits form traits to three distinct values and accepts comments only on event cards', () => {
    const detail = new FeedbackDetailDto({ cards: [host, card] });
    const result = detail.withFormValue({ cards: [null, [], 0, {}, { id: ' ' }, {
      id: ' alice ', answerPrimary: ' ok ', answerSecondary: 2, eventComment: 'ignore',
      selectedTraitIds: [null, 'a', ' a', 'b', 'c', 'd']
    }, { id: 'host', eventComment: ' Great ', selectedTraitIds: 'one' }] });
    expect(result.cards[0]).toMatchObject({ eventComment: 'Great', selectedTraitIds: ['one'] });
    expect(result.cards[1]).toMatchObject({ answerPrimary: 'ok', answerSecondary: '2', eventComment: '', selectedTraitIds: ['a','b','c'] });
    expect(detail.withFormValue(null).cards[0].selectedTraitIds).toEqual([]);
    expect(detail.withFormValue({ cards: [{ id: 'host', selectedTraitIds: null }, { id: 'alice', selectedTraitIds: '' }] })
      .cards.map(c => c.selectedTraitIds)).toEqual([[], []]);
  });
});

describe('Feedback participants', () => {
  const people = ['self', 'host', 'a', 'b', 'c', 'd', 'e', 'f'].map(id => ({ id }));
  const users = new Map(people.map(person => [person.id, person]));

  it('resolves accepted members before pending, skipping duplicates, hidden participants and the host', () => {
    const event = { id: 'event', acceptedMemberUserIds: [' ', 'self', 'host', 'hidden', ' c ', 'a', 'a'],
      pendingMemberUserIds: ['b', 'd', 'f', 'e'] };
    const selected = FeedbackPageResultDto.feedbackAttendeesForEvent(event, 'host', users, 'self');
    expect(selected.map(user => user.id)).toEqual(['c', 'a', 'b', 'd', 'f']);
    expect(FeedbackPageResultDto.feedbackAttendeesForEvent(
      { id: 'event', pendingMemberUserIds: ['hidden'] }, 'host', users, 'self')).toEqual([]);
  });

  it('retains the deterministic demo sample only for events with no listed peers', () => {
    const event = { id: 'empty' };
    const select = (source: typeof users) => FeedbackPageResultDto.feedbackAttendeesForEvent(event, 'host', source, 'self');
    expect(select(new Map())).toEqual([]);
    expect(select(new Map(people.slice(0, 2).map(p => [p.id, p])))).toEqual([]);
    expect(FeedbackPageResultDto.feedbackAttendeesForEvent(
      { id: 'listed', acceptedMemberUserIds: ['host', 'self'] }, 'host', users, 'self')).toEqual([]);
    const sample = select(users);
    expect(sample).toEqual(select(users));
    expect(new Set(sample).size).toBe(2);
    expect(sample.map(person => person.id)).not.toContain('self');
    const odd = new Map(users);
    odd.delete('f');
    expect(select(odd).length).toBeGreaterThanOrEqual(3);
  });
});
