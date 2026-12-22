import { TRANSPORT_ADAPTERS, HTTP_ADAPTER, LOCAL_ADAPTER } from '../../product-adapters';
import { Injectable, inject } from '@angular/core';

import { BaseRouteModeService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/base-route-mode.service';

const MEDIA_AUDIO_UPLOAD_ROUTE = '/media/audio';

export interface MediaAudioUploadResult {
  uploaded: boolean;
  audioUrl: string | null;
}

export interface MediaAudioUploadOptions {
  dataUrl?: string | null;
  durationSeconds?: number | null;
  sizeBytes?: number | null;
}

@Injectable({
  providedIn: 'root'
})
export class AttachmentService extends BaseRouteModeService {
  private readonly transportAdapters = inject(TRANSPORT_ADAPTERS);
  private readonly localMediaService = this.transportAdapters.reference(LOCAL_ADAPTER.MEDIA);
  private readonly httpMediaService = this.transportAdapters.reference(HTTP_ADAPTER.MEDIA);

  async uploadDocument(ownerId: string, entityId: string, file: File): Promise<{ uploaded: boolean; url: string | null }> {
    return this.mediaService('/media/documents').uploadDocument(ownerId, entityId, file);
  }

  async downloadDocument(url: string, fileName: string): Promise<void> {
    const blob = await this.mediaService('/media/documents').loadDocument(url);
    const objectUrl = URL.createObjectURL(blob), anchor = document.createElement('a');
    anchor.href = objectUrl; anchor.download = fileName; anchor.click();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  }

  async uploadAudio(
    ownerId: string,
    entityId: string,
    file: File,
    options: MediaAudioUploadOptions = {}
  ): Promise<MediaAudioUploadResult> {
    return this.mediaService(MEDIA_AUDIO_UPLOAD_ROUTE).uploadAudio(ownerId, entityId, file, options);
  }

  private mediaService(route: string) {
    return this.resolveRouteService(route, this.localMediaService, this.httpMediaService);
  }
}
