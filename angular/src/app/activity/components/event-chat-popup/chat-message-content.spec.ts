import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { ChatVoiceClipsService } from '../../../shared/core';
import { ChatVoiceSourcePipe, ChatPollPipe, ChatTextSegmentsPipe } from './chat-message-content';

describe('Chat message content', () => {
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
    const pipe = new ChatPollPipe();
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
