import { describe, expect, it } from 'vitest';
import { EventChatMessageMapper } from './event-chat-message.mapper';

describe('Event chat messages', () => {
  it('keeps the asset type through a local record update and orders ties by message id', () => {
    const make = (id: string, text: string) => EventChatMessageMapper.toRecord('owner', 'trip', {
      id, text, sender: 'Alex', senderAvatar: { id: 'alex', initials: 'A', gender: 'man' },
      time: '12:00', sentAtIso: '2026-10-12T10:00:00Z', mine: true, readBy: [],
      attachments: [{ id: 'car', type: 'asset', title: 'Car', assetType: 'Transport' }]
    });
    const first = make('b', 'Initial');
    const second = make('a', 'Second');
    const initial = EventChatMessageMapper.upsertMessageRecord({ ids: [], byId: {}, idsByChatKey: {} }, first);
    const both = EventChatMessageMapper.upsertMessageRecord(initial, second);
    const edited = EventChatMessageMapper.upsertMessageRecord(both, make('b', 'Edited'));
    const key = EventChatMessageMapper.chatKey('owner', 'trip');
    expect(edited.idsByChatKey[key]).toEqual([second.recordId, first.recordId]);
    expect(initial.idsByChatKey[key]).toEqual([first.recordId]);
    expect(EventChatMessageMapper.toDto(edited.byId[first.recordId])).toMatchObject({
      text: 'Edited', attachments: [{ assetType: 'Transport' }]
    });
  });
});
