import { Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { HttpMediaService } from '@fssrepository/myscoutee-base/app/shared/core/http/services/media/media.service';
import type { MediaAudioUploadResult } from '../../../base/services/media/attachment.service';

const HTTP_MEDIA_AUDIO_UPLOAD_ROUTE = '/media/audio';

@Injectable({ providedIn: 'root' })
export class WorkspaceHttpMediaService extends HttpMediaService {
  async uploadDocument(ownerId: string, entityId: string, file: File): Promise<{ uploaded: boolean; url: string | null }> {
    const data = new FormData(); data.append('ownerId', ownerId); data.append('entityId', entityId); data.append('document', file, file.name);
    const result = await this.routeDelay.withRequestTimeout('/media/documents',
      firstValueFrom(this.http.post<{ uploaded: boolean; url: string | null }>(`${this.apiBaseUrl}/media/documents`, data)), 'Document upload timeout');
    return { uploaded: result.uploaded, url: this.normalizeReturnedMediaUrl(result.url) };
  }
  loadDocument(url: string): Promise<Blob> {
    if (!url.startsWith(`${this.apiBaseUrl}/media/`) && !url.startsWith('/api/media/')) throw new Error('Invalid media URL');
    return firstValueFrom(this.http.get(url, { responseType: 'blob' }));
  }

  async uploadAudio(
    ownerId: string,
    entityId: string,
    file: File,
    _options?: unknown
  ): Promise<MediaAudioUploadResult> {
    const normalizedOwnerId = ownerId.trim();
    const normalizedEntityId = entityId.trim();
    if (!normalizedOwnerId || !normalizedEntityId) {
      return {
        uploaded: false,
        audioUrl: null
      };
    }
    const formData = new FormData();
    formData.append('ownerId', normalizedOwnerId);
    formData.append('entityId', normalizedEntityId);
    formData.append('audio', file, file.name);
    try {
      type UploadResponse = {
        uploaded?: boolean | null;
        audioUrl?: string | null;
        url?: string | null;
      };
      const response = await this.routeDelay.withRequestTimeout(
        HTTP_MEDIA_AUDIO_UPLOAD_ROUTE,
        this.http
          .post<UploadResponse | null>(`${this.apiBaseUrl}/media/audio`, formData)
          .toPromise(),
        'Media audio upload request timeout.'
      );
      const audioUrl = this.normalizeReturnedMediaUrl(
        (typeof response?.audioUrl === 'string' && response.audioUrl.trim().length > 0
          ? response.audioUrl.trim()
          : null)
        ?? (typeof response?.url === 'string' && response.url.trim().length > 0
          ? response.url.trim()
          : null)
      );
      return {
        uploaded: response?.uploaded !== false && audioUrl !== null,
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
