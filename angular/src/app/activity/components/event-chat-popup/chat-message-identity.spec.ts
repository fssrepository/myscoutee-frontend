import type { ChatMessageDto } from '../../../shared/core/contracts';
import { deduplicateChatMessages, fallbackChatMessageId, isSameChatMessage, matchPendingMessageId } from './chat-message-identity';

const sender = { id: 'alice', initials: 'AL', gender: 'woman' as const };
const photo = { id: 'pic', type: 'image' as const, title: 'Image' };
const reaction = { userId: 'bob', userName: 'Bob', userGender: 'man' as const,
  userInitials: 'BO', emoji: '👍', reactedAtIso: '2026-01-01T10:00:00Z' };
function row(id: string, fields: Partial<ChatMessageDto> = {}): ChatMessageDto {
  return { id, sender: 'Alice', senderAvatar: sender, text: 'Hello', readBy: [], time: '10:00',
    sentAtIso: '2026-01-01T10:00:00Z', mine: true, ...fields };
}

describe('Chat message identity', () => {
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
});
