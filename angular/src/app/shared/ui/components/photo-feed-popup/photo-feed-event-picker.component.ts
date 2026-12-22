import {
  UiDateUtils,
  PopupComponent,
  type PopupModel,
  SmartListComponent,
  InfoCardComponent,
  type InfoCardData,
  type SmartListConfig,
  type SmartListLoadPage
} from '@fssrepository/myscoutee-components';
import { computed, Component, EventEmitter, Input, Output, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { defer, map } from 'rxjs';
import { PhotoFeedService } from '../../../core/base/services/content/photo-feed.service';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import type { ImageEventReference } from '../../../core/contracts/media/image-gallery.interface';
import type { PhotoFeedEventOption } from '../../../core/contracts/content/photo-feed.interface';

@Component({
  selector: 'app-photo-feed-event-picker', standalone: true,
  imports: [PopupComponent, SmartListComponent, InfoCardComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <app-popup [model]="popupModel()">
      <app-smart-list data-guide-field="image-event-options" [config]="config" [loadPage]="loadPage" [itemTemplate]="eventTemplate"></app-smart-list>
      <ng-template #eventTemplate let-option>
        <app-info-card data-guide-field="image-event-option" [card]="option.card()" (mediaEndClick)="selected.set(option.event)"></app-info-card>
      </ng-template>
    </app-popup>
  `
})
export class PhotoFeedEventPickerComponent {
  @Input({ required: true }) userId = '';
  @Input() set initial(event: ImageEventReference | null | undefined) { this.selected.set(event ?? null); }
  @Output() readonly picked = new EventEmitter<ImageEventReference | null>();
  private readonly service = inject(PhotoFeedService);
  private readonly i18n = inject(I18nService);
  protected readonly selected = signal<ImageEventReference | null>(null);
  protected readonly config: SmartListConfig<PhotoFeedEventOption> = {
    pageSize: 10, listLayout: 'card-grid', desktopColumns: 3,
    trackBy: (_index, option) => option.event.id,
    snapMode: 'mandatory', initialScrollAnchor: 'first-item', scrollPaddingTop: '2.6rem',
    groupBy: option => {
      const date = new Date(option.startAtIso ?? '');
      return Number.isNaN(date.getTime()) ? 'Date unavailable' : UiDateUtils.smartListDayLabel(date);
    },
    headerProgress: { enabled: true },
    emptyLabel: () => this.i18n.translate('feed.event.empty')
  };
  protected readonly loadPage: SmartListLoadPage<PhotoFeedEventOption> = query =>
    defer(() => this.service.events(this.userId, query)).pipe(map(page => ({
      ...page, items: page.items.map(option => ({ ...option, card: computed(() => this.buildCard(option)) }))
    })));
  private buildCard(option: PhotoFeedEventOption): InfoCardData {
    const selected = option.event.id === this.selected()?.id;
    return { id: option.event.id, title: option.event.title, imageUrl: option.imageUrl,
      metaRows: [option.event.organizerName, option.event.location],
      dateIso: option.startAtIso, clickable: false, i18nIgnoreContent: true,
      mediaEnd: { variant: 'toggle', guideFieldId: 'image-event-select', tone: 'public', icon: 'add', selectedIcon: 'check', selected,
        ariaLabel: selected ? 'feed.event.selected' : 'feed.event.select', interactive: true } };
  }
  protected readonly popupModel = computed<PopupModel>(() => {
    return { title: 'feed.event.select', size: 'wide', height: 'full', bodyLayout: 'fill',
      mobilePresentation: 'fullscreen', backdropTone: 'dim', headerLayout: 'document',
      headerActions: [{ id: 'select', guideFieldId: 'image-event-confirm', icon: 'check', counter: this.selected() ? 1 : null,
        ariaLabel: 'feed.event.confirm', palette: 'success', disabled: !this.selected() }],
      onAction: () => { if (this.selected()) this.picked.emit(this.selected()); },
      onClose: () => this.picked.emit(null) };
  });
}
