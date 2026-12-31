import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { computed, signal, untracked, Component, OnDestroy, ViewChild, effect, inject, ChangeDetectionStrategy } from '@angular/core';
import { defer, map } from 'rxjs';
import { PhotoFeedStore } from '../../context/stores/content/photo-feed.store';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import {
  PopupComponent,
  type PopupModel,
  SmartListComponent,
  InfoCardComponent,
  type InfoCardData,
  type SmartListConfig,
  type SmartListLoadPage,
  type AppMenuItemSelectEvent,
  type CardMenuRequestEvent,
  type SmartListItemMenuRequest,
  DialogStore,
  type AppMenuItem,
  ViewportSeenDirective
} from '@fssrepository/myscoutee-components';

import { PhotoFeedConverter } from '../../converters/content/photo-feed.converter';
import type { PhotoFeedPost, PhotoFeedFilters, PhotoFeedStatusFilter } from '../../../core/contracts/content/photo-feed.interface';
import { MODERATION_STATUSES } from '../../../core/contracts/content/content-moderation.interface';
import { MODERATION_STATUS_STYLE } from '../../converters/content/content-moderation-presentation';
import { FollowingStore } from '../../context/stores/activity/following.store';
import { WorkspaceProfileStore } from '../../context/stores/profile/workspace-profile.store';

import { PhotoFeedEventPickerComponent } from './photo-feed-event-picker.component';
import type { ImageEventReference } from '../../../core/contracts/media/image-gallery.interface';

@Component({
  selector: 'app-photo-feed-popup', standalone: true,
  imports: [PopupComponent, SmartListComponent, InfoCardComponent, PhotoFeedEventPickerComponent, ViewportSeenDirective],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <app-popup [model]="popupModel()">
      <app-smart-list data-guide-field="feed-list" [config]="config" [loadPage]="loadPage" [query]="query()" [itemTemplate]="cardTemplate"
        (menuItemSelect)="onMenuSelect($event)"></app-smart-list>
      <ng-template #cardTemplate let-card let-openMenu="openMenu">
        <app-info-card [card]="card"
          [appViewportSeen]="query().filters.status === 'public'" (viewportSeen)="store.seen(card.eagerDetail)"
          (menuRequest)="openCardMenu(card.eagerDetail, $event, openMenu)"
          (mediaStartClick)="profiles.openProfileView({ userId: card.eagerDetail.creatorUserId })"
          (mediaEndClick)="store.view(card.eagerDetail)"></app-info-card>
      </ng-template>
    </app-popup>
    @if (store.eventPicker(); as picker) {
      <app-photo-feed-event-picker [userId]="store.userId()!" [initial]="picker.initial"
        (picked)="store.pickEvent($event)"></app-photo-feed-event-picker>
    }
  `
})
export class PhotoFeedPopupComponent implements OnDestroy {
  protected readonly store = inject(PhotoFeedStore);
  private readonly explanationGuide = inject(ExplanationGuideService);
  private readonly unregisterExplanationContext = this.explanationGuide.registerContext('community.feed');
  protected readonly profiles = inject(WorkspaceProfileStore);
  private readonly i18n = inject(I18nService);
  private readonly followingStore = inject(FollowingStore);
  private readonly dialogStore = inject(DialogStore);
  @ViewChild(SmartListComponent) private list?: SmartListComponent<InfoCardData<PhotoFeedPost>>;
  protected readonly query = signal<{ filters: PhotoFeedFilters }>({ filters: { status: 'public' } });
  protected config: SmartListConfig<InfoCardData<PhotoFeedPost>, PhotoFeedFilters> = {
    pageSize: 10, listLayout: 'card-grid', desktopColumns: 3,
    trackBy: (_index, card) => card.id, cacheable: true, sortable: true,
    groupBy: card => card.groupLabel ?? '',
    snapMode: 'mandatory', initialScrollAnchor: 'first-item', scrollPaddingTop: '2.6rem',
    pollIntervalMs: 0,
    headerProgress: { enabled: true },
    emptyLabel: () => this.i18n.translate('feed.empty')
  };
  protected readonly loadPage: SmartListLoadPage<InfoCardData<PhotoFeedPost>, PhotoFeedFilters> = (query, context) =>
    defer(() => this.store.page(query, context?.signal)).pipe(map(page => ({
      ...page, items: PhotoFeedConverter.convertList(page.items, this.store.userId())
    })));
  constructor() {
    effect(() => {
      const post = this.store.created();
      if (post && post.moderationStatus === untracked(this.query).filters.status) {
        this.list?.reinsertVisibleItem(PhotoFeedConverter.convert(post, this.store.userId()), { totalDelta: 1, loadedRange: 'any' });
      }
    });
  }
  ngOnDestroy(): void { this.unregisterExplanationContext(); }
  protected openCardMenu(
    post: PhotoFeedPost,
    request: CardMenuRequestEvent<InfoCardData>,
    openMenu: (menu: SmartListItemMenuRequest) => void
  ): void {
    const event = post.imageDetails[request.imageUrl ?? post.imageUrls[0]]?.event;
    const items: AppMenuItem[] = [];
    if (event?.organizerId && event.organizerId !== this.store.userId()) {
      const followed = () => this.followingStore.followedIds().has(event.organizerId);
      items.push({ id: 'follow-organizer', label: () => followed() ? 'event.following.unfollow' : 'event.following.follow',
        icon: () => followed() ? 'remove_circle_outline' : 'rss_feed', palette: 'cyan', surface: 'tinted', context: event });
    }
    if (post.creatorUserId === this.store.userId()) items.push({ id: 'remove-feed', label: 'feed.remove',
      icon: 'delete', palette: 'danger', surface: 'tinted', context: post });
    if (items.length) openMenu({ ...request, title: request.card.title, items });
  }
  protected onMenuSelect(event: AppMenuItemSelectEvent): void {
    if (event.id === 'remove-feed') {
      const post = event.context as PhotoFeedPost;
      if (post.creatorUserId !== this.store.userId()) return;
      this.list?.closeMenu();
      this.dialogStore.open({ title: 'feed.remove.question', message: 'feed.removeConfirm', confirmLabel: 'feed.remove',
        cancelLabel: 'cancel', confirmPalette: 'danger', failureMessage: 'feed.removeFailed',
        onConfirm: async () => {
          if (post.creatorUserId !== this.store.userId()) return;
          await this.store.remove(post.id);
          if (post.creatorUserId === this.store.userId()) {
            this.list?.removeVisibleItemByIdentity(post.id, { totalDelta: -1 });
          }
        } });
      return;
    }
    const linked = event.context as ImageEventReference | undefined;
    if (event.id !== 'follow-organizer' || !linked?.organizerId || linked.organizerId === this.store.userId()) return;
    this.list?.closeMenu();
    this.followingStore.confirmChange(linked.organizerId, linked.organizerName,
      !this.followingStore.followedIds().has(linked.organizerId));
  }
  protected readonly popupModel = computed<PopupModel>(() => {
    this.i18n.revision();
    const selected = this.query().filters.status;
    return { title: this.i18n.translate('feed.title'), size: 'wide', height: 'full', bodyLayout: 'fill',
      mobilePresentation: 'fullscreen', headerLayout: 'document',
      headerControls: [{ kind: 'menu', id: 'status', menuKind: 'select',
        trigger: { label: selected === 'public' || selected === 'seen' ? `feed.${selected}` : `moderation.status.${selected}`,
          ...(selected === 'public' ? { icon: 'public', palette: 'blue' as const }
            : selected === 'seen' ? { icon: 'visibility', palette: 'slate' as const } : MODERATION_STATUS_STYLE[selected]),
          layout: 'pill', counter: selected === 'public' || selected === 'seen' ? undefined : { value: this.store.counters().counts[selected] ?? 0, max: 9999 } },
        items: [{ id: 'public', label: 'feed.public', icon: 'public', palette: 'blue', surface: 'tinted', active: selected === 'public' },
          { id: 'seen', label: 'feed.seen', icon: 'visibility', palette: 'slate', surface: 'tinted', active: selected === 'seen' },
          ...MODERATION_STATUSES.map(id => ({ id, label: `moderation.status.${id}`, ...MODERATION_STATUS_STYLE[id], surface: 'tinted' as const, active: id === selected,
            counter: { value: this.store.counters().counts[id] ?? 0, max: 9999 } }))] }],
      onMenuSelect: event => {
        const status = event.itemSelect.id as PhotoFeedStatusFilter;
        if (status !== 'public' && status !== 'seen' && !MODERATION_STATUSES.includes(status)) return;
        this.list?.closeMenu();
        // Keep already-visible discovery cards stable while their receipts sync.
        // The next query/reopen excludes them; polling must not consume the feed without scrolling.
        this.config = { ...this.config, pollIntervalMs: status === 'public' ? 0 : 10000 };
        this.query.set({ filters: { status } });
      },
      headerActions: [{ id: 'add', icon: 'add', ariaLabel: this.i18n.translate('feed.create'), palette: 'warning' }],
      onAction: () => this.store.add(), onClose: () => this.store.close() };
  });
}
