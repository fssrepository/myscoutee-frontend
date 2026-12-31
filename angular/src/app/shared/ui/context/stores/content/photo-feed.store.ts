import { DestroyRef, Injectable, computed, effect, inject, signal } from '@angular/core';
import { PhotoFeedService } from '../../../../core/base/services/content/photo-feed.service';
import { WorkspaceUserProfileStore } from '../profile/workspace-user-profile.store';
import { ImageGalleryStore, type ListQuery, UiTaskScheduler } from '@fssrepository/myscoutee-components';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';

import type { PhotoFeedPost, PhotoFeedFilters, PhotoFeedCounters } from '../../../../core/contracts/content/photo-feed.interface';
import type { ImageEventReference } from '../../../../core/contracts/media/image-gallery.interface';
import { FeedSeenOutboxRepository } from '../../../../core/base/repositories/content/feed-seen-outbox.repository';

@Injectable({ providedIn: 'root' })
export class PhotoFeedStore {
  private readonly service = inject(PhotoFeedService);
  private readonly profile = inject(WorkspaceUserProfileStore);
  private readonly gallery = inject(ImageGalleryStore);
  private readonly i18n = inject(I18nService);
  private readonly seenOutbox = inject(FeedSeenOutboxRepository);
  private persistScheduledFor: string | null = null;
  private readonly seenScheduler = new UiTaskScheduler({
    intervalMs: () => this.profile.activeUserId() ? 5000 : 0,
    state: () => this.profile.activeUserId(),
    task: async ({ state: userId }) => {
      await this.seenOutbox.persist(userId);
      await this.seenOutbox.withPending(userId, 50, async ids => {
        if (!ids.length || userId !== this.profile.activeUserId()) return;
        const acknowledged = await this.service.seen(userId, ids);
        await this.seenOutbox.acknowledge(userId, acknowledged);
      });
    }
  });
  readonly userId = signal<string | null>(null);
  readonly created = signal<PhotoFeedPost | null>(null);
  readonly counters = signal<PhotoFeedCounters>({ revision: 0, counts: {} });
  readonly count = computed(() => Object.values(this.counters().counts).reduce((sum, count) => sum + (count ?? 0), 0));
  private countersUserId = '';
  readonly eventPicker = signal<{ initial?: ImageEventReference | null; resolve: (event: ImageEventReference | null) => void } | null>(null);
  private galleryToken?: object;
  constructor() {
    inject(DestroyRef).onDestroy(() => this.seenScheduler.destroy());
    effect(() => {
      const userId = this.profile.activeUserId();
      if (userId) this.seenOutbox.preload(userId);
      this.seenScheduler.restart();
    });
    effect(() => {
      const active = this.profile.activeUserId();
      if (this.countersUserId !== active) {
        this.countersUserId = active;
        this.counters.set({ revision: 0, counts: {} });
      }
      if (this.userId() && this.userId() !== this.profile.activeUserId()) this.close();
    });
  }
  open(): void { this.created.set(null); this.userId.set(this.profile.activeUserId() || null); }
  close(): void {
    const owner = this.userId();
    if (owner) void this.seenOutbox.persist(owner).catch(() => {});
    this.pickEvent(null);
    this.userId.set(null);
    if (this.galleryToken) this.gallery.close(this.galleryToken);
    this.galleryToken = undefined;
  }
  applyCounters(userId: string, counters?: PhotoFeedCounters): void {
    if (!counters || userId !== this.profile.activeUserId()) return;
    if (this.countersUserId !== userId || counters.revision >= this.counters().revision) {
      this.countersUserId = userId;
      this.counters.set(counters);
    }
  }
  async page(query: ListQuery<PhotoFeedFilters>, signal?: AbortSignal) {
    const userId = this.userId();
    if (!userId) throw new DOMException('Feed closed', 'AbortError');
    const checkOwner = () => {
      signal?.throwIfAborted();
      if (userId !== this.userId() || userId !== this.profile.activeUserId()) {
        throw new DOMException('Feed profile changed', 'AbortError');
      }
    };
    const discovery = query.filters?.status === 'public';
    const cursors = new Set([query.cursor]);
    let nextQuery = query;
    const load = async (ids: string[]) => {
      checkOwner();
      const page = await this.service.page(userId, nextQuery, signal, ids);
      if (ids.length) void this.seenOutbox.acknowledge(userId, ids).catch(() => {});
      return page;
    };
    for (;;) {
      const page = discovery && !nextQuery.cursor
        ? await this.seenOutbox.withPending(userId, 5000, load)
        : await load([]);
      checkOwner();
      this.applyCounters(userId, page.context);
      if (!discovery) return page;
      const items = this.seenOutbox.unseen(userId, page.items);
      if (items.length || !page.nextCursor) return { ...page, items };
      // A locally filtered page is not the end of the public feed. Keep the
      // backend cursor advancing until SmartList can render an unseen row.
      if (cursors.has(page.nextCursor)) throw new Error('Feed cursor did not advance.');
      cursors.add(page.nextCursor);
      nextQuery = { ...nextQuery, page: nextQuery.page + 1, cursor: page.nextCursor };
    }
  }
  seen(post: PhotoFeedPost): void {
    const userId = this.userId();
    if (!userId || post.creatorUserId === userId || post.moderationStatus !== 'accepted') return;
    if (!this.seenOutbox.enqueue(userId, post.id)) return;
    if (this.persistScheduledFor === userId) return;
    this.persistScheduledFor = userId;
    const persist = () => {
      if (this.persistScheduledFor !== userId) return;
      this.persistScheduledFor = null;
      void this.seenOutbox.persist(userId).catch(() => {});
    };
    if (typeof requestIdleCallback === 'function') requestIdleCallback(persist, { timeout: 2000 });
    else setTimeout(persist, 250);
  }
  async remove(id: string): Promise<void> {
    const userId = this.userId();
    if (!userId) throw new Error('feed.removeFailed');
    this.applyCounters(userId, await this.service.remove(userId, id));
  }
  add(): void {
    const userId = this.userId();
    if (!userId) return;
    const id = crypto.randomUUID();
    const token = this.gallery.open({ images: [], imageDetails: {}, slotCount: 5, readOnly: false,
      detailsConfig: { eventRequired: true, selectEvent: (current?: ImageEventReference | null) => new Promise<ImageEventReference | null>(resolve => {
        this.pickEvent(null);
        this.eventPicker.set({ initial: current, resolve });
      }) },
      title: this.i18n.translate('feed.create'), uploadOwnerId: userId, uploadEntityId: id,
      onSave: async (imageUrls, imageDetails) => {
        const post = await this.service.create({ userId, id, imageUrls, imageDetails });
        this.applyCounters(userId, post.feedCounters);
        if (this.galleryToken === token) this.created.set(post);
      } });
    this.galleryToken = token;
  }
  pickEvent(event: ImageEventReference | null): void {
    const picker = this.eventPicker();
    this.eventPicker.set(null);
    picker?.resolve(event);
  }
  view(post: PhotoFeedPost): void {
    this.galleryToken = this.gallery.open({ images: post.imageUrls, imageDetails: post.imageDetails,
      slotCount: 5, readOnly: true, title: post.creatorName, uploadOwnerId: post.creatorUserId, uploadEntityId: post.id });
  }
}
