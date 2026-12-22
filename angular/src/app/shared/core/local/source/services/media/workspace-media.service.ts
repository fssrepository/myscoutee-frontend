import { Injectable, inject } from '@angular/core';
import { LocalMediaService } from '@fssrepository/myscoutee-base/app/shared/core/local/source/services/media/media.service';
import { ChatVoiceClipsService } from '../../../../base/services/chat/chat-voice-clips.service';
import type { MediaAudioUploadOptions, MediaAudioUploadResult } from '../../../../base/services/media/attachment.service';

const LOCAL_MEDIA_AUDIO_UPLOAD_ROUTE = '/media/audio';

@Injectable({ providedIn: 'root' })
export class WorkspaceLocalMediaService extends LocalMediaService {
  private readonly chatVoiceClipsService = inject(ChatVoiceClipsService);

  async uploadDocument(ownerId: string, entityId: string, file: File): Promise<{ uploaded: boolean; url: string | null }> {
    await this.waitForRouteDelay('/media/documents');
    const types = ['application/pdf', 'text/plain', 'text/csv', 'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.ms-excel',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.oasis.opendocument.text', 'application/vnd.oasis.opendocument.spreadsheet'];
    if (!ownerId || !entityId || !file.size || file.size > 10485760 || !types.includes(file.type)) throw new Error('Invalid document');
    const url = await this.readFileDataUrl(file, file.type); return { uploaded: !!url, url };
  }
  async loadDocument(url: string): Promise<Blob> {
    if (!url.startsWith('data:') && !url.startsWith('/assets/')) throw new Error('Invalid document');
    return (await fetch(url)).blob();
  }

  async uploadAudio(
    _ownerId: string,
    entityId: string,
    file: File,
    options: MediaAudioUploadOptions = {}
  ): Promise<MediaAudioUploadResult> {
    await this.waitForRouteDelay(LOCAL_MEDIA_AUDIO_UPLOAD_ROUTE);
    const normalizedEntityId = entityId.trim();
    if (!normalizedEntityId) {
      return {
        uploaded: false,
        audioUrl: null
      };
    }

    const dataUrl = options.dataUrl?.trim() || await this.readFileDataUrl(file, 'audio/');
    if (!dataUrl) {
      return {
        uploaded: false,
        audioUrl: null
      };
    }

    try {
      const audioUrl = await this.chatVoiceClipsService.saveVoiceClip(normalizedEntityId, {
        dataUrl,
        mimeType: file.type || 'audio/webm',
        durationSeconds: Math.max(0, Math.trunc(Number(options.durationSeconds) || 0)),
        sizeBytes: Math.max(0, Math.trunc(Number(options.sizeBytes ?? file.size) || 0))
      });
      return {
        uploaded: true,
        audioUrl
      };
    } catch {
      return {
        uploaded: false,
        audioUrl: null
      };
    }
  }
}
