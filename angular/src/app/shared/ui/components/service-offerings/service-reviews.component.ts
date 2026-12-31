import { GROUPED_LIST_SCROLL } from '../../smart-list-row';
import { Component, ChangeDetectionStrategy, computed, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { defer } from 'rxjs';
import {
  PopupComponent, FormFlowComponent, SmartListComponent, UiDateUtils,
  type PopupModel, type SmartListConfig, type SmartListLoadPage
} from '@fssrepository/myscoutee-components';
import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import { SERVICE_RATING_CRITERIA } from '../../../core/contracts/affinity/rating-snapshot';
import type { ServiceOfferingItem, ServiceReview } from '../../../core/contracts/community/service-offering.interface';
import { ServiceOfferingsStore } from '../../context/stores/services/service-offerings.store';
import { FeedbackSummaryComponent } from '../feedback-popup/feedback-summary.component';
import { evaluationFlow } from '../feedback-evaluation/evaluation-flow';

@Component({
  selector:'app-service-reviews',
  imports:[PopupComponent, FormsModule, FormFlowComponent, SmartListComponent, FeedbackSummaryComponent],
  changeDetection:ChangeDetectionStrategy.OnPush,
  template:`
    <app-popup [model]="popup()" [zIndex]="15400">
      <section>
        <app-feedback-summary [service]="true" [section]="summary()"></app-feedback-summary>
        <app-smart-list [config]="config" [loadPage]="load" [itemTemplate]="row"></app-smart-list>
      </section>
      <ng-template #row let-review>
        <button type="button" class="service-review" (click)="selected.set(review)">
          <strong>{{review.providerName}}</strong><span>★ {{review.average.toFixed(1)}} / 10</span><span>›</span>
        </button>
      </ng-template>
    </app-popup>
    @if (selected(); as review) {
      <app-popup [model]="detail()" [zIndex]="15500">
        <app-form-flow [model]="flow()!" [ngModel]="review"></app-form-flow>
      </app-popup>
    }`,
  styles:[`
    section {display:grid;grid-template-rows:auto minmax(0,1fr);height:100%;gap:0.65rem}
    button {width:100%;display:flex;align-items:center;gap:12px;padding:14px;border:1px solid #d5e0ef;
      background:#f6f9fd;border-radius:12px;color:#23436c;cursor:pointer;font:inherit}
    strong {margin-right:auto}
    button:hover {background:#e8f3fc}
  `]
})
export class ServiceReviewsComponent {
  readonly item=input.required<ServiceOfferingItem>();
  private readonly store=inject(ServiceOfferingsStore);
  private readonly i18n=inject(I18nService);
  protected readonly selected=signal<ServiceReview|null>(null);
  protected readonly popup=computed<PopupModel>(()=>({
    title:'feedback.evaluation.statistics',subtitle:this.item().service.title,size:'wide',height:'full',
    bodyLayout:'fill',onClose:()=>this.store.reviewing.set(null)
  }));
  protected readonly detail=computed<PopupModel>(()=>({
    title:this.item().service.title,size:'wide',height:'full',onClose:()=>this.selected.set(null)
  }));
  protected readonly summary=computed(()=>{
    const stats=this.item().feedback!;
    return {key:'service',icon:'star',label:'',toneClass:'feedback-organizer-carousel-card-tone-overall',
      topLabel:'feedback.evaluation.average',topCount:stats.average,responseCount:stats.count,optionCount:4,
      subtitle:`${stats.average.toFixed(1)} / 10 · ${this.i18n.translate('feedback.evaluation.count')} (${stats.count})`,
      progressPercent:stats.average*10,items:SERVICE_RATING_CRITERIA.criteria.map(({id,label})=>({
        key:id,label,icon:'star',count:Number(stats.criteria[id].toFixed(1))
      }))};
  });
  protected readonly config:SmartListConfig<ServiceReview>={
    pageSize:20,trackBy:(index)=>index,groupBy:r=>UiDateUtils.smartListDayLabel(new Date(r.submittedAtIso)),
    ...GROUPED_LIST_SCROLL,
   headerProgress:{enabled:true,placement:'inline'}
  };
  protected readonly load:SmartListLoadPage<ServiceReview>=(q,c)=>defer(()=>this.store.reviews(this.item(),q,c?.signal));
  protected readonly flow=computed(()=>{
    const row=this.selected();
    if(!row)return null;
    const service=this.item().service;
    return evaluationFlow({id:service.id,caseTitle:UiDateUtils.smartListDayLabel(new Date(row.submittedAtIso)),
      providerName:row.providerName,serviceTitle:service.title,serviceImageUrl:service.imageUrls[0]},true,k=>this.i18n.translate(k));
  });
}
