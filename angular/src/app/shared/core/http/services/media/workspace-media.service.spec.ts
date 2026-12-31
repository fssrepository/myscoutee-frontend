import { HttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { RouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/route-delay.service';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { WorkspaceHttpMediaService } from './workspace-media.service';

describe('Workspace media uploads', () => {
  it('uses the same media URL rules and the correct form field for each upload', async () => {
    const post = vi.fn((_url: string, _body: FormData) => of({ uploaded: true, url: 'media/example' }));
    TestBed.configureTestingModule({ providers: [
      { provide: HttpClient, useValue: { post } },
      { provide: RouteDelayService, useValue: { withRequestTimeout: (_route: string, result: Promise<unknown>) => result } }
    ] });
    const media = TestBed.inject(WorkspaceHttpMediaService);
    const image = await media.uploadImage('me', 'profile', new File(['image'], 'photo.webp'));
    const audio = await media.uploadAudio('me', 'clip', new File(['audio'], 'voice.webm'));
    const document = await media.uploadDocument('me', 'notice', new File(['document'], 'note.txt'));
    expect(image.imageUrl).toMatch(/\/media\/example$/);
    expect(audio.audioUrl).toBe(image.imageUrl);
    expect(document.url).toBe(image.imageUrl);
    expect(post.mock.calls.map(([url, data]) => [url.split('/').pop(), ...data.keys()])).toEqual([
      ['images', 'ownerId', 'entityId', 'image'],
      ['audio', 'ownerId', 'entityId', 'audio'],
      ['documents', 'ownerId', 'entityId', 'document']
    ]);
    expect(() => media.loadDocument('https://unrelated.example/file')).toThrow('Invalid media URL');
  });

  it('uses the audio URL when supplied and does not report failed or incomplete uploads as successful', async () => {
    const post = vi.fn();
    const get = vi.fn().mockReturnValue(of(new Blob()));
    TestBed.configureTestingModule({ providers: [
      { provide: HttpClient, useValue: { post, get } },
      { provide: RouteDelayService, useValue: { withRequestTimeout: (_route: string, result: Promise<unknown>) => result } }
    ] });
    const media = TestBed.inject(WorkspaceHttpMediaService);
    const file = new File(['a'], 'clip.ogg');
    const failed = { uploaded: false, audioUrl: null };
    expect(await media.uploadAudio('', 'clip', file)).toEqual(failed);
    expect(await media.uploadAudio('me', ' ', file)).toEqual(failed);
    expect(post).not.toHaveBeenCalled();
    post.mockReturnValueOnce(of({ audioUrl: ' media/audio/test ', url: 'media/old' }))
      .mockReturnValueOnce(of({ audioUrl: ' ', url: ' ' }))
      .mockReturnValueOnce(of(null))
      .mockImplementationOnce(() => { throw new Error('offline'); });
    const result = await media.uploadAudio(' me ', ' clip ', file);
    expect(result.audioUrl).toMatch(/\/media\/audio\/test$/);
    expect(post.mock.calls[0][1].get('ownerId')).toBe('me');
    expect(post.mock.calls[0][1].get('entityId')).toBe('clip');
    for (const id of ['empty', 'missing', 'offline']) {
      expect(await media.uploadAudio('me', id, file)).toEqual(failed);
    }
    await media.loadDocument('/api/media/example');
    expect(get).toHaveBeenCalledExactlyOnceWith('/api/media/example', { responseType: 'blob' });
  });
});
