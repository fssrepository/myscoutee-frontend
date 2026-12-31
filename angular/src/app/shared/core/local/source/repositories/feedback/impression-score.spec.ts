import { impressionScores } from './impression-score';
import { EVENTS_TABLE_NAME } from '../../entity/events/event.entity';
import { FEEDBACK_STATES_TABLE_NAME } from '../../entity/feedback/feedback.entity';
import type { WorkspaceMemorySchema } from '../../../common/workspace-memory.schema';

it('scores a finished event once and averages feedback without counting self-ratings', () => {
  const event = { id: 'e', status: 'I', creatorUserId: 'host', acceptedMemberUserIds: ['a','b','host'], endAtIso: '2026-12-28T10:00:00Z' };
  const answer = (targetUserId: string, primaryValue: string) => ({ targetUserId, primaryValue });
  const a = { userId: 'a', eventId: 'e', answersByCardId: { host: answer('host','excellent'), b: answer('b','great'), a: answer('a','great') } };
  const b = { userId: 'b', eventId: 'e', answersByCardId: { host: answer('host','needs-work') } };
  const state = {
    [EVENTS_TABLE_NAME]: { ids: ['e','copy','draft'], byId: { e: event, copy: event, draft: { ...event, id: 'd', status: 'DR' } } },
    [FEEDBACK_STATES_TABLE_NAME]: { ids: ['a','b'], byId: { a,b } }
  } as unknown as WorkspaceMemorySchema;
  const now = Date.parse('2026-12-28T12:00:00Z');
  const scores = () => Object.fromEntries(impressionScores(state, ['a','b','host','absent'], now));
  expect(impressionScores(state, ['a'], now - 1).get('a')).toBe(0);
  expect(scores()).toEqual({ a: 3, b: 6, host: 4, absent: 0 });
  a.answersByCardId.host.primaryValue = 'mixed';
  expect(scores()['host']).toBe(3);
});

it('ignores orphan records and missing or unknown ratings on a host-only event', () => {
  const state = {
    [EVENTS_TABLE_NAME]: { ids: ['e', 'missing'], byId: { e: {
      id: 'e', creatorUserId: 'host', endAtIso: '2026-12-28T10:00:00Z'
    } } },
    [FEEDBACK_STATES_TABLE_NAME]: { ids: ['missing', 'a'], byId: { a: {
      userId: 'a', eventId: 'e', answersByCardId: {
        unknown: { targetUserId: 'host', primaryValue: 'invalid' }, empty: { targetUserId: 'host' }
      }
    } } }
  } as unknown as WorkspaceMemorySchema;
  expect(impressionScores(state, ['host'], Date.parse('2026-12-28T12:00:00Z')).get('host')).toBe(2);
});
