import { Injectable, inject } from '@angular/core';

import { WorkspaceMemoryDb } from '../../../common/workspace.db';
import type { ChatVoiceClip } from '../../../contracts';
import { chatVoiceClipTableKey } from '@fssrepository/myscoutee-base/app/shared/core/common/storage-scope';

@Injectable({
  providedIn: 'root'
})
export class ChatVoiceClipsRepository {
  private readonly memoryDb = inject(WorkspaceMemoryDb);

  saveVoiceClip(key: string, clip: ChatVoiceClip): Promise<void> {
    return this.memoryDb.writeIndexedDbTableEntry(chatVoiceClipTableKey(key), this.cloneClip(clip));
  }

  async loadVoiceClip(key: string): Promise<ChatVoiceClip | null> {
    const clip = await this.memoryDb.readIndexedDbTableEntry<ChatVoiceClip>(chatVoiceClipTableKey(key));
    return clip ? this.cloneClip(clip) : null;
  }

  private cloneClip(clip: ChatVoiceClip): ChatVoiceClip {
    return {
      dataUrl: `${clip.dataUrl ?? ''}`,
      mimeType: `${clip.mimeType ?? ''}`.trim() || 'audio/webm',
      durationSeconds: Math.max(0, Math.trunc(Number(clip.durationSeconds) || 0)),
      sizeBytes: Math.max(0, Math.trunc(Number(clip.sizeBytes) || 0))
    };
  }
}
