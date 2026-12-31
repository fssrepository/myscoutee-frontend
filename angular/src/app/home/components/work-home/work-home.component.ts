import { ExplanationGuideService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/help/explanation-guide.service';
import { ratingCriteriaFor } from '../../../shared/core/contracts/affinity/rating-snapshot';
import {
  SmartListComponent,
  SingleCardComponent,
  type SmartListConfig,
  type SmartListLoadPage,
  type AppMenuItem,
  type AppMenuItemSelectEvent
} from '@fssrepository/myscoutee-components';
import { ChangeDetectionStrategy, Component, OnDestroy, ViewChild, inject, computed, input, output } from '@angular/core';
import { defer, map } from 'rxjs';
import { HomeHeaderComponent } from '@fssrepository/myscoutee-base/app/home/components/home-header/home-header.component';
import { WorkHomeStore } from '../../../shared/ui/context/stores/services/work-home.store';
import { CampaignsStore } from '../../../shared/ui/context/stores/activity/campaigns.store';
import { ActivitiesPopupStore } from '../../../shared/ui/context/stores/activity/activities-popup.store';
import { homeFilterItem } from '../../shared/home-game-filter.shared';
import { CampaignConverter } from '../../../shared/ui/converters/activity/campaign.converter';
import type { Campaign, CampaignFilters } from '../../../shared/core/contracts/campaigns/campaign.interface';

import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';

type WorkCard = ReturnType<typeof CampaignConverter.imageCard> & { viewerId: string };
type WorkFilters = CampaignFilters & { userId: string };

@Component({ selector: 'app-work-home', standalone: true,
  imports: [HomeHeaderComponent, SmartListComponent, SingleCardComponent],
  template: `<div class="game-page" data-guide-surface="work.home">
    <app-home-header [items]="headerItems()" (itemSelect)="headerAction($event)"></app-home-header>
    <section class="game-layout-single"><div class="game-card-deck">
      <app-smart-list class="home-smart-list" data-guide-field="work-campaigns" [config]="config" [query]="store.query()" [loadPage]="loadPage" [fullscreenItemTemplate]="cardTemplate"
        presentation="fullscreen"></app-smart-list>
      <ng-template #cardTemplate let-card>
        <app-single-card [card]="card" (detailClick)="openDetails(card.eagerDetail)"></app-single-card>
      </ng-template>
    </div></section>
  </div>
`,
  styleUrl: './work-home.component.scss', changeDetection: ChangeDetectionStrategy.OnPush
})
export class WorkHomeComponent implements OnDestroy {
  private readonly unregisterGuide = inject(ExplanationGuideService).registerContext('work.home');
  ngOnDestroy(): void { this.unregisterGuide(); }
  protected readonly store = inject(WorkHomeStore);
  private readonly campaigns = inject(CampaignsStore);
  private readonly activities = inject(ActivitiesPopupStore);
  private readonly i18n = inject(I18nService);
  @ViewChild(SmartListComponent) private list!: SmartListComponent<WorkCard, WorkFilters>;
  protected readonly config: SmartListConfig<WorkCard, WorkFilters> = {
    pageSize: 10, mobilePageSizeCap: null,
    showBackgroundLoadingProgress: true, headerProgress: { enabled: true }, trackBy: (_index, card) => card.id,
    groupBy: card => this.i18n.translate(`campaign.category.${card.eagerDetail.category}`),
    emptyLabel: 'campaign.empty', emptyDescription: 'campaign.empty.description',
    pagination: { mode: 'rating-stars', ratingBarValue: card => card?.eagerDetail.viewerRating ?? 0,
      ratingBarConfig: card => card ? { guideFields:{slider:'rating-input',action:'rating-save'},criteriaDefinition: ratingCriteriaFor(card.ratingDomain), ratingSnapshot: card.eagerDetail.viewerRatingSnapshot, subjectKey: `${card.viewerId}:${card.id}`, scale: [1,2,3,4,5,6,7,8,9,10],
        label: 'campaign.interest', actionLabel: 'save', presentation: 'fullscreen', blinkOnSelect: false } : null,
      onRatingSelect: (card, score, _query, snapshot) => {
        if (!card) return;
        const eagerDetail = this.store.rate(card.viewerId, card.eagerDetail, score, snapshot);
        if (eagerDetail) this.list.patchVisibleItemByKey(card.id, { eagerDetail });
      } }
  };
  protected readonly loadPage: SmartListLoadPage<WorkCard, WorkFilters> = (query, context) =>
    defer(() => this.store.page(query, context?.signal)).pipe(map(({ viewerId, ...page }) => ({ ...page, items: page.items.map(c => ({
      ...CampaignConverter.imageCard(c, key => this.i18n.translate(key)), viewerId
    })) })));
  readonly gameItem = input<AppMenuItem>();
  readonly gameRequested = output<void>();
  readonly filterRequested = output<void>();
  protected readonly headerItems = computed<AppMenuItem[]>(() => {
    const { kind, category } = this.store.query().filters;
    const count = Number(kind !== 'both') + Number(!!category);
    const game = this.gameItem();
    return [
      ...(game ? [game] : []),
      { ...homeFilterItem(count), guideId: 'work-kind' },
      this.activities.homeRatingsItem(),
      this.activities.homeChatItem()
    ];
  });
  protected headerAction(event: AppMenuItemSelectEvent): void {
    if (event.id === 'home-game') this.gameRequested.emit();
    if (event.id === 'home-filter') this.filterRequested.emit();
    if (event.id === 'home-chat') this.activities.openActivities('chats');
    if (event.id === 'rates') {
      this.campaigns.activityCampaign.set(null);
      this.activities.openActivities('rates', undefined, 'individual-given');
    }
  }
  protected openDetails(campaign:Campaign):void{void this.campaigns.edit(campaign,true);}
}
