import type { ChatMessageDto } from '../../../shared/core/contracts';
import { deduplicateChatMessages, fallbackChatMessageId, isSameChatMessage, ChatMessageIndex } from './chat-message-identity';

function matchPendingMessageId(rows: ChatMessageDto[], ack: ChatMessageDto) {
  return new ChatMessageIndex(rows).matchPending(ack)?.id ?? null;
}

const sender = { id: 'alice', initials: 'AL', gender: 'woman' as const };
const photo = { id: 'pic', type: 'image' as const, title: 'Image' };
const reaction = { userId: 'bob', userName: 'Bob', userGender: 'man' as const,
  userInitials: 'BO', emoji: '👍', reactedAtIso: '2026-01-01T10:00:00Z' };
function row(id: string, fields: Partial<ChatMessageDto> = {}): ChatMessageDto {
  return { id, sender: 'Alice', senderAvatar: sender, text: 'Hello', readBy: [], time: '10:00',
    sentAtIso: '2026-01-01T10:00:00Z', mine: true, ...fields };
}

describe('Chat message identity', () => {
  it('resolves a legacy collision before a later client or server match', () => {
    const first = row('a', { attachments: [photo] });
    const later = row('b', { clientId: 'c' });
    const index = new ChatMessageIndex([first, later, row('dup', { attachments: [photo] })]);
    expect(index.match({ ...first, id: 'b' })).toBe(first);
    expect(index.match({ ...later, id: '' })).toBe(later);
    expect(index.match(row('x', { text: 'missing' }))).toBeUndefined();
    expect(new ChatMessageIndex([first]).match({ ...first, id: 'legacy' })).toBe(first);
    expect(index.position('missing')).toBe(-1);
    expect(index.get(' b ')).toBe(later);
    const undated = row('legacy', { sentAtIso: '' });
    expect(new ChatMessageIndex([undated]).get('legacy')).toBe(undated);
  });

  it('keeps the first match and pending order when live rows arrive before a collision', () => {
    const saved = row('saved', { text: 'Stored' });
    const first = row('a', { deliveryState: 'pending', clientId: 'c' });
    const next = row('b', { deliveryState: 'timed-out', clientId: 'd' });
    const index = new ChatMessageIndex([saved]);
    const original = index.rows;
    index.prepend(first);
    index.prepend(next);
    expect(original).toEqual([saved]);
    expect(index.match(row('legacy'))).toBe(next);
    expect(index.matchPending(row('ack'))).toBe(next);
    expect(index.matchPending(row('ack', { clientId: 'c' }))).toBe(first);
    expect(index.get('saved')).toBe(saved);
    expect(index.position('missing')).toBe(-1);
    const pending: ChatMessageDto[] = [];
    index.forEachPending(item => pending.push(item));
    expect(pending).toEqual([next, first]);
  });

  it('reads only indexed pins after prepending a message and preserves thread order for equal pin times', () => {
    const unpinned = row('plain');
    const old = row('old', { pinnedAtIso: '2026-01-01T10:01:00Z' });
    const recent = row('recent', { pinnedAtIso: '2026-01-01T10:02:00Z' });
    const first = row('first', { pinnedAtIso: recent.pinnedAtIso });
    const index = new ChatMessageIndex([old, unpinned, recent]);
    Object.defineProperty(unpinned, 'pinnedAtIso', { get() { throw new Error('rescanned'); } });
    index.prepend(first);
    index.prepend(row('latest'));
    expect(index.hasPins).toBe(true);
    expect(index.pinnedMessages()).toEqual([first, recent, old]);
    expect(new ChatMessageIndex([]).hasPins).toBe(false);
  });

  it('uses the server or client ID across edits and does not treat absent IDs as equal', () => {
    const original = row('saved', { clientId: 'pending' });
    expect(isSameChatMessage(original, row(' saved ', { text: 'Changed' }))).toBe(true);
    expect(isSameChatMessage(original, row('other', { clientId: ' pending ', text: 'Changed' }))).toBe(true);
    expect(isSameChatMessage(row('', { sentAtIso: '' }), row('', { sentAtIso: '' }))).toBe(false);
    expect(isSameChatMessage(original, row('other', { sentAtIso: '2026-01-01T10:00:01Z' }))).toBe(false);
  });

  it('compares text, sender and ordered attachments for older messages arriving without identifiers', () => {
    const first = row('', { attachments: [photo] });
    const copy = row('real', { text: ' Hello ', attachments: [{ ...photo, title: ' Image ' }] });
    const different = row('', { attachments: [{ ...photo, id: 'different' }] });
    expect(isSameChatMessage(first, copy)).toBe(true);
    expect(isSameChatMessage(first, different)).toBe(false);
    expect(isSameChatMessage(first, { ...copy, senderAvatar: { ...sender, id: 'other' } })).toBe(false);
    expect(isSameChatMessage(first, { ...copy, text: 'Other' })).toBe(false);
    expect(fallbackChatMessageId(first, 'room')).toBe(fallbackChatMessageId(copy, ' room '));
    expect(fallbackChatMessageId(first, 'room')).not.toBe(fallbackChatMessageId(first, 'other'));
    expect(fallbackChatMessageId(first)).not.toBe(fallbackChatMessageId(different));
    expect(fallbackChatMessageId(row(''))).toMatch(/^chat-message:/);
  });

  it('keeps independent ID namespaces, skips blank identifiers and preserves unique references', () => {
    const rows = [row('c'), row('b', { clientId: 'c' }), row(''), row(' ')];
    const result = deduplicateChatMessages(rows);
    expect(result).toHaveLength(4);
    rows.forEach((value, index) => expect(result[index]).toBe(value));
  });

  it('retains the confirmed row, early readers and longer reaction list in either arrival order', () => {
    const saved = row('stored', { clientId: 'c' });
    const local = row('temp', { clientId: 'c', deliveryState: 'timed-out', reactions: [reaction], readBy: [sender] });
    for (const pair of [[saved, local], [local, saved]]) {
      expect(deduplicateChatMessages(pair)).toEqual([{ ...saved, readBy: [sender], reactions: [reaction] }]);
    }
    const edited = row('stored', { text: 'edited', reactions: [reaction] });
    expect(deduplicateChatMessages([saved, edited])).toEqual([{ ...edited, clientId: 'c' }]);
    expect(deduplicateChatMessages([saved, saved])).toEqual([{ ...saved, reactions: [] }]);
    expect(deduplicateChatMessages([row('a'), row('a', { deliveryState: 'pending' })])).toMatchObject([{ id: 'a' }]);
  });

  it('prefers an exact outgoing client ID to a closer timestamp and ignores confirmed and incoming rows', () => {
    const near = row('near', { deliveryState: 'pending' });
    const exact = row('exact', { deliveryState: 'timed-out', clientId: 'a', text: 'Before' });
    const ack = row('ack', { clientId: ' a ' });
    const rows = [row('peer', { ...exact, mine: false }), row('sent', { clientId: 'a' }), near, exact];
    expect(matchPendingMessageId(rows, ack)).toBe('exact');
    expect(matchPendingMessageId(rows, { ...ack, mine: false })).toBeNull();
    expect(matchPendingMessageId([near], ack)).toBe('near');
  });

  it('includes the 45 second boundary and keeps the first of equally close matches', () => {
    const pending = row('first', { deliveryState: 'pending' });
    const rows = [{ ...pending, mine: false }, row('sent'), { ...pending, text: 'Unrelated' },
      pending, { ...pending, id: 'second' }];
    expect(matchPendingMessageId(rows, row('ack', { sentAtIso: '2026-01-01T10:00:45Z' }))).toBe('first');
    expect(matchPendingMessageId(rows, row('ack', { sentAtIso: '2026-01-01T10:00:45.001Z' }))).toBeNull();
  });

  it('updates only the single pending identity and keeps it searchable by client and send time', () => {
    const pending = row('draft', { clientId: 'c', deliveryState: 'timed-out' });
    const saved = row('stored', { clientId: 'c', sentAtIso: '2026-01-01T10:01:00Z' });
    const index = new ChatMessageIndex([pending]);
    expect(index.confirmPending(0, saved)).toEqual([saved]);
    expect(index.match({ ...saved, clientId: undefined, id: 'legacy' })).toBe(saved);
    expect(index.match({ ...pending, id: 'other' })).toBe(saved);
    expect(index.match(pending)).toBe(saved);
    expect(index.match({ ...pending, id: 'legacy', clientId: undefined })).toBeUndefined();
    expect(index.matchPending(pending)).toBeUndefined();
  });

  it('leaves time collisions, reordered, pinned and concurrent sends unchanged for reconciliation', () => {
    const draft = row('draft', { clientId: 'c', deliveryState: 'pending' });
    const newer = row('later', { sentAtIso: '2026-01-01T10:01:00Z' });
    const older = row('prior', { sentAtIso: '2026-01-01T09:59:00Z' });
    const saved = row('stored', { clientId: 'c' });
    const cases: [ChatMessageDto[], number, ChatMessageDto][] = [
      [[draft, row('same-time')], 0, saved],
      [[draft, older], 0, { ...saved, sentAtIso: older.sentAtIso }],
      [[draft, older], 0, { ...saved, sentAtIso: '2026-01-01T09:58:00Z' }],
      [[newer, draft], 1, { ...saved, sentAtIso: '2026-01-01T10:02:00Z' }],
      [[newer, draft], 0, saved],
      [[draft, { ...older, deliveryState: 'pending' }], 0, saved],
      [[draft], 0, { ...saved, clientId: 'other' }],
      [[draft], 0, { ...saved, pinnedAtIso: draft.sentAtIso }],
      [[{ ...draft, pinnedAtIso: draft.sentAtIso }], 0, saved],
      [[draft, older], 0, { ...saved, id: older.id }]
    ];
    for (const [rows, position, ack] of cases) {
      const index = new ChatMessageIndex(rows);
      expect(index.confirmPending(position, ack)).toBeNull();
      expect(index.rows).toBe(rows);
      expect(index.get('draft')?.deliveryState).toBe('pending');
    }
  });
});
