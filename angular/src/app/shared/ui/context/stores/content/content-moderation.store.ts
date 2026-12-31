import { Injectable, signal } from '@angular/core';
import type { ContentModerationSnapshot } from '../../../../core/contracts/content/content-moderation.interface';
@Injectable({ providedIn: 'root' })
export class ContentModerationStore {
  readonly snapshot = signal<ContentModerationSnapshot | null>(null);
  private readonly groups = signal(new Map<string, ContentModerationSnapshot>(), { equal: () => false });
  private readonly groupListeners = new Set<(groupId: string) => void>();

  onGroupChange(listener: (groupId: string) => void): () => void {
    this.groupListeners.add(listener);
    return () => this.groupListeners.delete(listener);
  }
  attention(groupId: string, pending = 0, revision = 0) {
    const snapshot = this.groups().get(groupId);
    return snapshot && snapshot.revision >= revision
      ? { pending: snapshot.pendingCount, revision: snapshot.revision } : { pending, revision };
  }
  clearGlobal() { this.snapshot.set(null); }
  forScope(groupId?: string | null): ContentModerationSnapshot | null { return groupId ? this.groups().get(groupId) ?? null : this.snapshot(); }
  apply(snapshot: ContentModerationSnapshot | null | undefined, groupId?: string | null) {
    if (groupId) {
      if (snapshot && snapshot.revision >= (this.groups().get(groupId)?.revision ?? -1)) {
        this.groups.update(groups => groups.set(groupId, snapshot));
        this.groupListeners.forEach(notify => notify(groupId));
      }
      return;
    }
    if (snapshot && snapshot.revision >= (this.snapshot()?.revision ?? -1)) this.snapshot.set(snapshot);
  }
  clear() { this.snapshot.set(null); this.groups.set(new Map()); }
}
