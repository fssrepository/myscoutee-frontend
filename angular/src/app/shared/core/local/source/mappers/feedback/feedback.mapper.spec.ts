import type { FeedbackReceivedEntryDto, SubmittedFeedbackAnswer } from '../../../../contracts/feedback/feedback.interface';
import type { ActivityEventDTO } from '../../../../contracts/common/activity.interface';
import type { UserDto } from '../../../../contracts/accounts/workspace-user.interface';
import { LocalFeedbackMapper } from './feedback.mapper';

describe('Local feedback mode isolation', () => {
  const users = ['viewer', 'host', 'outsider', ...Array.from({ length: 7 }, (_, i) => `peer-${i}`)]
    .map(id => ({ id, name: id, initials: id, images: [] } as unknown as UserDto));
  const peers = users.filter(user => user.id.startsWith('peer-')).map(user => user.id);
  function detail(mode: 'Casual' | 'Tournament' | 'Mingle', includePeers = true, visible = users) {
    const event: Partial<ActivityEventDTO> = { id: 'event', type: 'events', userId: 'viewer', creatorUserId: 'host', mode,
      title: 'Event', status: 'A', startAtIso: '2030-01-01T10:00:00Z', endAtIso: '2030-01-01T11:00:00Z',
      acceptedMemberUserIds: ['viewer', 'outsider'], pendingMemberUserIds: [] };
    return LocalFeedbackMapper.toDetail({ query: { eventId: 'event', userId: 'viewer' },
      events: [event as ActivityEventDTO], activeUser: users[0], users: visible, nowMs: Date.parse('2030-01-01T14:00:00Z'),
      minglePeersByEventId: mode === 'Mingle' ? { event: includePeers ? peers : [] } : {} });
  }
  it('does not replace hidden participants with unrelated users', () => {
    const visible = users.filter(user => user.id !== 'host' && user.id !== 'outsider');
    expect(detail('Casual', true, visible).cards).toEqual([]);
    expect(detail('Mingle', true, visible).cards.map(card => card.targetUserId)).toEqual(peers);
  });

  for (const mode of ['Casual', 'Tournament'] as const) {
    it(`keeps ${mode} feedback based on event participants without round data`, () => {
      expect(detail(mode).cards.map(card => card.targetUserId)).toEqual(['host', 'outsider']);
    });
  }
  it('includes every completed table peer without the ordinary five-person cap', () => {
    expect(detail('Mingle').cards.map(card => card.targetUserId)).toEqual(['host', ...peers]);
  });
  it('does not substitute unrelated attendees when no table has completed', () => {
    expect(detail('Mingle', false).cards.map(card => card.targetUserId)).toEqual(['host']);
  });
});

describe('Local feedback selection and summary', () => {
  const users = ['reviewer', 'host', 'alice', 'bob'].map(id =>
    ({ id, name: id, initials: id, images: [] } as unknown as UserDto));
  afterEach(() => vi.useRealTimers());
  const nowMs = Date.parse('2026-07-22T18:00Z');
  const startAtIso = '2026-07-22T12:00Z';
  const endAtIso = '2026-07-22T13:00Z';
  const item = (id: string, extra: Partial<ActivityEventDTO> = {}) => ({
    id, title: id, userId: 'reviewer', creatorUserId: 'host', type: 'events', imageUrl: 'img.png',
    acceptedMemberUserIds: ['reviewer', 'alice'], startAtIso, endAtIso, ...extra
  } as ActivityEventDTO);
  const event = item('event');
  const base = { users, activeUser: users[0], events: [event], nowMs, states: [], receivedEvents: [] };
  const query = { userId: 'reviewer', page: 0, pageSize: 10, filter: 'pending' as const };
  const detail = (row: ActivityEventDTO, extra: Partial<Parameters<typeof LocalFeedbackMapper.toDetail>[0]> = {}) =>
    LocalFeedbackMapper.toDetail({ ...base, query: { userId: 'reviewer', eventId: row.id }, events: [row], ...extra });

  it('counts exactly the visible detail cards without formatting every detail on a list request', () => {
    const events = [event, item('other', { creatorUserId: 'hidden', acceptedMemberUserIds: ['hidden'] }),
      item('mingle', { mode: 'Mingle' }), item('future', { startAtIso: '2027-01-01' }),
      item('trash', { status: 'T' }), item('invite', { type: 'invitations' }), item('invalid', { startAtIso: 'bad' })];
    const minglePeersByEventId = { mingle: ['bob', 'alice', 'bob', 'reviewer', 'hidden', 'host'] };
    const options = { ...base, events, minglePeersByEventId };
    const page = LocalFeedbackMapper.toPageResult({ ...options, query });
    expect(page.items.map(row => [row.eventId, row.totalCards])).toEqual([['event', 2], ['mingle', 3]]);
    expect(detail(events[2], options).cards.map(c => c.targetUserId)).toEqual(['host', 'alice', 'bob']);
    for (const row of events) {
      expect(page.itemById(row.id)?.totalCards ?? 0).toBe(detail(row, options).cards.length);
    }
    expect(detail(item('mingle', { endAtIso: '2027-01-01' }), { minglePeersByEventId }).cards).toEqual([]);
  });

  it('preserves partial answers, removed state and organizer notes while paging each filter', () => {
    const events = ['a', 'b', 'c', 'd', 'e', 'f'].map(id => item(id));
    const state = { eventId: 'a', submittedAtIso: '', removed: false, organizerNote: ' own ' };
    const options = { ...base, events, states: [
      { ...state, eventId: undefined! }, { ...state, answersByCardId: {
        'feedback-event-a': { cardId: 'feedback-event-a', eventId: 'a', kind: 'event' } as SubmittedFeedbackAnswer,
        ' ': null!, missing: null!
      } },
      { ...state, eventId: 'b', submittedAtIso: startAtIso }, { ...state, eventId: 'c', submittedAtIso: startAtIso },
      { ...state, eventId: 'd', removed: true, removedAtIso: endAtIso },
      { ...state, eventId: 'e', removed: true, removedAtIso: 'bad', organizerNote: '', submittedAtIso: undefined! },
      { ...state, eventId: 'f', removed: true, submittedAtIso: endAtIso }
    ] };
    const page = LocalFeedbackMapper.toPageResult({ ...options, query });
    expect(page.items).toMatchObject([{ eventId: 'a', totalCards: 2, pendingCards: 1 }]);
    expect(page.state.organizerNotesByEventId['a']).toBe('own');
    expect(page.state.removedEventDatesById['d']).toBe(endAtIso);
    expect(page.state.submittedAnswersByCardId['feedback-event-a'].eventId).toBe('a');
    const submitted = LocalFeedbackMapper.toPageResult({ ...options, query: { ...query, filter: 'feedbacked', page: 1, pageSize: 1 } });
    expect(submitted.total).toBe(2);
    expect(submitted.items[0].eventId).toBe('b');
    const removed = LocalFeedbackMapper.toPageResult({ ...options, query: { ...query, filter: 'removed' } });
    expect(removed.items.map(row => row.eventId)).toEqual(['f', 'd', 'e']);
  });

  it('prefers the organizer record, filters unavailable times and counts only valid viewers', () => {
    const hosting = (id: string, extra: Partial<ActivityEventDTO> = {}) =>
      item(id, { type: 'hosting', creatorUserId: 'reviewer', ...extra });
    const events = [event, hosting('event'), event, item('event', { type: 'invitations', status: 'T' }),
      hosting('later', { endAtIso: undefined }), hosting('deleted', { status: 'T' }),
      hosting('missing', { startAtIso: undefined, imageUrl: undefined }), hosting('earlier', { startAtIso: '2025-01-01' }),
      item('admin', { adminIds: [null!, ' reviewer '] }), {} as ActivityEventDTO];
    const page = LocalFeedbackMapper.toPageResult({ ...base, query: { ...query, filter: 'own-events' },
      events, organizerEvents: events,
      receivedEvents: [{ eventId: ' event ', entries: [
        { viewerUserId: 'alice', submittedAtIso: startAtIso }, { viewerUserId: ' ' }
      ] as FeedbackReceivedEntryDto[] }],
      activeUser: { ...users[0], activities: { feedbackCounts: {
        ownEvents: 4, pending: 2, removed: -1, feedbacked: 1
      } } } as UserDto
    });
    expect(page.allItems).toEqual([]);
    expect(page.items.map(row => row.eventId)).toEqual(['earlier', 'admin', 'event', 'missing']);
    expect(page.itemById('event')).toMatchObject({ totalCards: 1, feedbackedAtMs: Date.parse(startAtIso) });
    expect(page.counts).toEqual({ ownEvents: 4, pending: 2, removed: 0, feedbacked: 1 });
  });

  it('handles incomplete keys and uses a stable host only when a creator was never recorded', () => {
    expect(detail(event, { events: [] }).cards).toEqual([]);
    expect(detail(item(' ')).cards).toEqual([]);
    expect(detail(event, { query: { userId: ' ', eventId: 'event' } }).cards).toEqual([]);
    const anonymous = item('anonymous', { creatorUserId: undefined, imageUrl: undefined });
    expect(detail(anonymous, { users: [users[0], {} as UserDto] }).cards[0].targetUserId).toBe('reviewer');
    expect(detail(anonymous).cards[0].targetUserId).not.toBe('reviewer');
    expect(detail(item('m', { startAtIso: undefined }), { minglePeersByEventId: { m: [] } }).cards[0].eventLabel).toBe('Recent event');
  });

  it('ranks statistics by frequency then label, excluding other events and empty reviewers', () => {
    const record = { eventId: 'event', viewerUserId: 'alice', submittedAtIso: '', updatedAtIso: '',
      overallValue: ' good ', improveValue: ' ', personalityTraitIds: [' b ', 'a', ''] };
    const stats = LocalFeedbackMapper.toStat({ query: { userId: 'host', eventId: ' event ' }, records: [
      record, { ...record, viewerUserId: 'bob', personalityTraitIds: ['b','c'] },
      { ...record, viewerUserId: 'host', personalityTraitIds: undefined! },
      { ...record, viewerUserId: ' ' }, { ...record, eventId: 'other' }
    ] });
    expect(stats.totalResponses).toBe(3);
    expect(stats.sections.map(s => s.options)).toEqual([
      [{ key: 'good', count: 3 }], [], [{ key: 'b', count: 2 }, { key: 'a', count: 1 }, { key: 'c', count: 1 }]
    ]);
  });

  it('orders undated and tied organizer feedback using counts and most recent response', () => {
    vi.useFakeTimers();
    vi.setSystemTime(nowMs);
    const self = item('solo', { acceptedMemberUserIds: ['host', 'reviewer'], imageUrl: '' });
    expect(detail(self, { nowMs: undefined }).cards.map(c => c.targetUserId)).toEqual(['host']);
    expect(detail({ ...self, creatorUserId: 'blocked', acceptedMemberUserIds: [] }).cards).toEqual([]);
    const hosted = ['a', 'b', 'c', 'd'].map(id => item(id, {
      type: 'hosting', creatorUserId: 'reviewer', title: 'Same', startAtIso: ''
    }));
    const rows = [item('m', { mode: 'Mingle', startAtIso: '', imageUrl: '' }), item('z', { userId: undefined })];
    const page = LocalFeedbackMapper.toPageResult({
      ...base, nowMs: undefined, events: [...rows, ...hosted], minglePeersByEventId: { m: [] },
      states: rows.map(row => ({ eventId: row.id, removed: false, submittedAtIso: 'bad', organizerNote: undefined! })),
      query: { ...query, page: NaN, pageSize: NaN, filter: 'feedbacked' },
      receivedEvents: ['a','b'].map(eventId => ({ eventId, entries: [{
        viewerUserId: 'alice', submittedAtIso: eventId === 'b' ? endAtIso : startAtIso
      } as FeedbackReceivedEntryDto] }))
    });
    expect(page.items.map(row => row.eventId)).toEqual(['z']);
    expect(page.organizerItems.map(row => row.eventId)).toEqual(['b', 'a', 'c', 'd']);
  });
});
