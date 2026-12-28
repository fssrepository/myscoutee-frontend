import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { ChatVoiceClipsService } from '../../../shared/core';
import type { ChatMessageDto } from '../../../shared/core/contracts';
import { ChatDeletedLabelPipe, ChatEmojiSuggestionsPipe, ChatVoiceSourcePipe, ChatPollPipe, ChatTextSegmentsPipe, parsePollState } from './chat-message-content';

describe('Chat message content', () => {
  it('distinguishes a pending deletion, my own deletions and a named or anonymous moderator', () => {
    TestBed.configureTestingModule({ providers: [ChatDeletedLabelPipe] });
    const pipe = TestBed.inject(ChatDeletedLabelPipe);
    const row: ChatMessageDto = {
      id: 'm', sender: 'Bob', senderAvatar: { id: 'bob', initials: 'B', gender: 'man' },
      text: '', time: '', sentAtIso: '', mine: false, readBy: []
    };
    expect(pipe.transform({ ...row, deliveryState: 'pending' })).toBe('Deleting message');
    expect(pipe.transform({ ...row, mine: true })).toBe('You deleted this message');
    expect(pipe.transform({ ...row, deletedByName: 'You' })).toBe('You deleted this message');
    expect(pipe.transform({ ...row, deletedByName: 'Sam' })).toBe('Sam deleted this message');
    expect(pipe.transform(row)).toBe('Bob deleted this message');
  });

  it('preserves empty input, complete links and non-link prefixes', () => {
    TestBed.configureTestingModule({ providers: [ChatTextSegmentsPipe, ChatEmojiSuggestionsPipe] });
    const pipe = TestBed.inject(ChatTextSegmentsPipe);
    expect(pipe.transform(null)).toEqual([{ id: 'text:0', text: '' }]);
    expect(pipe.transform('')).toEqual([{ id: 'text:0', text: '' }]);
    expect(pipe.transform('https://example.test/a')).toEqual([
      { id: 'link:0', text: 'https://example.test/a', url: 'https://example.test/a' }
    ]);
    expect(pipe.transform('plain')).toEqual([{ id: 'text:0', text: 'plain' }]);
    expect(TestBed.inject(ChatEmojiSuggestionsPipe).transform('plain')).toEqual([]);
  });

  it('treats a missing recording as an empty audio source and caches the result', async () => {
    const clips = {
      isVoiceClipUrl: (url: string) => url.startsWith('indexeddb:'),
      loadVoiceClipByUrl: vi.fn().mockResolvedValue(null)
    };
    TestBed.configureTestingModule({ providers: [ChatVoiceSourcePipe, { provide: ChatVoiceClipsService, useValue: clips }] });
    const pipe = TestBed.inject(ChatVoiceSourcePipe);
    const cache = new Map();
    for (const url of [null, ' indexeddb:missing ', 'indexeddb:missing']) {
      expect(await firstValueFrom(pipe.transform(url, cache))).toBe('');
    }
    expect(clips.loadVoiceClipByUrl).toHaveBeenCalledOnce();
  });

  it('recovers legacy options and an empty title from invalid or incomplete poll JSON', () => {
    const untitled = JSON.parse('{"type":"poll","id":"p","description":"{}"}');
    expect(parsePollState(untitled)).toEqual({ question: 'Poll', options: [] });
    const legacy = { id: 'p', type: 'poll' as const, title: ' ', subtitle: ' Yes\n\n No ' };
    for (const description of [undefined, '{', '{}', 'null', '{"options": [{"text": "No"}]}']) {
      expect(parsePollState({ ...legacy, description })).toEqual({ question: 'Poll', options: [
        { id: 'p:option:1', text: 'Yes', votes: [] }, { id: 'p:option:2', text: 'No', votes: [] }
      ] });
    }
  });

  it('trims poll choices and voter details, ignores blank rows and handles legacy gender values', () => {
    const voters = ['deleted', 'DU', 'woman', 'w', 'female', 'man'].map((gender, index) =>
      ({ userId: ' u' + index + ' ', name: ' Sam ', initials: ' ', gender, imageUrl: ' sam.jpg ' }));
    const description = JSON.stringify({ options: [
      {}, { text: ' ' }, { text: ' Yes ', votes: [{}, { userId: ' ' }, ...voters] }, { id: 'no', text: 'No' }
    ] });
    const poll = parsePollState({ id: 'p', type: 'poll', title: 'Vote', description });
    expect(poll.options.map(option => option.id)).toEqual(['p:option:3', 'no']);
    expect(poll.options[0].votes[0]).toMatchObject({ name: 'Sam', userId: 'u0', initials: 'ME', imageUrl: 'sam.jpg' });
    expect(poll.options[0].votes.map(vote => vote.gender)).toEqual(['deleted', 'deleted', 'woman', 'woman', 'woman', 'man']);
    expect(poll.options[1].votes).toEqual([]);
  });

  it('shares a pending local recording between rows and directly binds remote audio', async () => {
    const clips = {
      isVoiceClipUrl: (url: string) => url.startsWith('indexeddb:'),
      loadVoiceClipByUrl: vi.fn().mockResolvedValue({ dataUrl: 'data:audio/webm;base64,AA==' })
    };
    TestBed.configureTestingModule({ providers: [{ provide: ChatVoiceClipsService, useValue: clips }] });
    const pipe = TestBed.runInInjectionContext(() => new ChatVoiceSourcePipe());
    const cache = new Map();
    const first = pipe.transform('indexeddb:clip', cache);
    expect(pipe.transform('indexeddb:clip', cache)).toBe(first);
    expect(await firstValueFrom(first)).toBe('data:audio/webm;base64,AA==');
    expect(await firstValueFrom(pipe.transform('/audio.webm', cache))).toBe('/audio.webm');
    expect(clips.loadVoiceClipByUrl).toHaveBeenCalledOnce();
  });

  it('keeps punctuation out of the link without dropping it from the message', () => {
    const pipe = new ChatTextSegmentsPipe();
    const text = 'Go to www.example.org/test, please.';
    const parts = pipe.transform(text);
    expect(parts.map(part => part.text).join('')).toBe(text);
    expect(parts.filter(part => part.url).map(part => part.url)).toEqual(['https://www.example.org/test']);
  });

  it('keeps the active vote, caps avatars and recalculates shares when membership changes', () => {
    TestBed.configureTestingModule({ providers: [ChatPollPipe] });
    const pipe = TestBed.inject(ChatPollPipe);
    const poll = { id: 'one', type: 'poll' as const, title: 'Choose', description: JSON.stringify({
      question: 'Choose', options: [
        { text: 'A', votes: ['u1','u2','u3','u4'].map(userId => ({ userId })) },
        { text: 'B', votes: [{ userId: 'u5' }] }
      ]
    }) };
    const initial = pipe.transform(poll, 8, 'u4');
    expect(initial.voted).toBe(true);
    expect(initial.options[0].voters).toHaveLength(3);
    expect(initial.options[0].percent).toBe(50);
    const changed = pipe.transform(poll, 2, 'u6');
    expect(changed.voted).toBe(false);
    expect(changed.options.map(option => option.percent)).toEqual([80, 20]);
  });
});
