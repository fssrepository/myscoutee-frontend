import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SessionService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/session.service';
import { RouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/route-delay.service';
import { chatVoiceClipTableKey } from '@fssrepository/myscoutee-base/app/shared/core/common/storage-scope';
import { WorkspaceMemoryDb } from '../../../common/workspace.db';
import { ChatVoiceClipsService } from '../chat/chat-voice-clips.service';
import { WorkspaceLocalMediaService } from '../../../local/source/services/media/workspace-media.service';
import { AttachmentService } from './attachment.service';

describe('Local attachments', () => {
  function setup() {
    const read = vi.fn(),
      write = vi.fn(),
      delay = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        { provide: SessionService, useValue: {} },
        { provide: RouteDelayService, useValue: { waitForRouteDelay: delay } },
        {
          provide: WorkspaceMemoryDb,
          useValue: { readIndexedDbTableEntry: read, writeIndexedDbTableEntry: write }
        }
      ]
    });
    const attachments = TestBed.inject(AttachmentService);
    attachments['resolveRouteMode'] = () => 'local';
    return { read, write, delay, attachments, clips: TestBed.inject(ChatVoiceClipsService) };
  }
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
  const audio = new File(['a'], 'clip.ogg', { type: 'audio/ogg' });
  const note = new File(['abc'], 'note.txt', { type: 'text/plain' });

  it('stores the browser recording once and resolves the same scoped voice URL for playback', async () => {
    const { attachments, clips, read, write, delay } = setup();
    expect(await attachments.uploadAudio('owner', ' clip ', audio)).toEqual({
      uploaded: true,
      audioUrl: 'indexeddb:clip'
    });
    expect(delay.mock.calls[0][0]).toBe('/media/audio');
    const key = chatVoiceClipTableKey('clip');
    expect(write).toHaveBeenCalledExactlyOnceWith(key, {
      mimeType: 'audio/ogg',
      dataUrl: 'data:audio/ogg;base64,YQ==',
      durationSeconds: 0,
      sizeBytes: 1
    });
    read.mockResolvedValueOnce(write.mock.calls[0][1]);
    expect(clips.isVoiceClipUrl(' indexeddb:clip ')).toBe(true);
    expect(await clips.loadVoiceClipByUrl(' indexeddb: clip ')).toEqual(write.mock.calls[0][1]);
    expect(read).toHaveBeenCalledExactlyOnceWith(key);
  });

  it('normalizes native recording metadata and recovers legacy entries without metadata', async () => {
    const { attachments, clips, read, write } = setup();
    await attachments.uploadAudio('owner', 'clip', new File([], 'voice'), {
      dataUrl: ' data:audio/webm,record ',
      durationSeconds: 3.9,
      sizeBytes: 15
    });
    expect(write.mock.calls[0][1]).toEqual({
      dataUrl: 'data:audio/webm,record',
      mimeType: 'audio/webm',
      durationSeconds: 3,
      sizeBytes: 15
    });
    read.mockResolvedValueOnce({});
    expect(await clips.loadVoiceClipByUrl('indexeddb:clip')).toEqual({
      dataUrl: '',
      mimeType: 'audio/webm',
      durationSeconds: 0,
      sizeBytes: 0
    });
    expect(await clips.loadVoiceClipByUrl('indexeddb:missing')).toBeNull();
  });

  it('skips invalid keys and non-audio files and reports failed writes without returning a URL', async () => {
    const { attachments, clips, read, write } = setup();
    const failure = { uploaded: false, audioUrl: null };
    expect(await attachments.uploadAudio('owner', ' ', audio)).toEqual(failure);
    expect(await attachments.uploadAudio('owner', 'clip', note)).toEqual(failure);
    expect(clips.isVoiceClipUrl('indexeddb: ')).toBe(false);
    expect(clips.isVoiceClipUrl(null!)).toBe(false);
    expect(await clips.loadVoiceClipByUrl('/media/audio/example')).toBeNull();
    await expect(clips.saveVoiceClip(null!, null!)).rejects.toThrow('Voice clip key is required');
    expect(read).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
    write.mockRejectedValueOnce(new Error('quota'));
    expect(
      await attachments.uploadAudio('owner', 'clip', audio, { dataUrl: 'data:audio/webm,x', sizeBytes: 0 })
    ).toEqual(failure);
  });

  it('rejects invalid documents before reading the file', async () => {
    const { attachments } = setup();
    for (const [owner, id, file] of [
      ['', 'doc', note],
      ['owner', '', note],
      ['owner', 'doc', new File([], 'empty')],
      ['owner', 'doc', { size: 10485761, type: 'text/plain' } as File],
      ['owner', 'doc', audio]
    ] as const) {
      await expect(attachments.uploadDocument(owner, id, file)).rejects.toThrow('Invalid document');
    }
    await expect(attachments.downloadDocument('https://unrelated.example', 'x')).rejects.toThrow(
      'Invalid document'
    );
  });

  it('downloads data and bundled documents and releases their browser object URLs', async () => {
    const { attachments, delay } = setup();
    const result = await attachments.uploadDocument('owner', 'report', note);
    expect(result).toEqual({ uploaded: true, url: 'data:text/plain;base64,YWJj' });
    expect(delay.mock.calls[0][0]).toBe('/media/documents');
    vi.useFakeTimers();
    const fetchDoc = vi.fn().mockResolvedValue({ blob: async () => note });
    vi.stubGlobal('fetch', fetchDoc);
    const revokeObjectURL = vi.fn();
    vi.stubGlobal(
      'URL',
      class extends URL {
        static override createObjectURL = vi.fn(() => 'blob:doc');
        static override revokeObjectURL = revokeObjectURL;
      }
    );
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    await attachments.downloadDocument(result.url!, note.name);
    await TestBed.inject(WorkspaceLocalMediaService).loadDocument('/assets/example.txt');
    expect(fetchDoc.mock.calls).toEqual([[result.url], ['/assets/example.txt']]);
    expect(click.mock.contexts[0]).toMatchObject({ href: 'blob:doc', download: note.name });
    expect(revokeObjectURL).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1000);
    expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:doc');
  });
});
