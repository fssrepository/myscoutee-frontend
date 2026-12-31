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
import { ActivityUtils } from '../../../shared/core/base/activity-utils';
import { Component, inject, signal, computed, effect, untracked, ChangeDetectionStrategy } from '@angular/core';
import { defer,map } from 'rxjs';
import { HomeHeaderComponent } from '@fssrepository/myscoutee-base/app/home/components/home-header/home-header.component';
import { ServiceOfferingsStore } from '../../../shared/ui/context/stores/services/service-offerings.store';
import { WorkspaceProfileStore } from '../../../shared/ui/context/stores/profile/workspace-profile.store';
import { ActivitiesPopupStore } from '../../../shared/ui/context/stores/activity/activities-popup.store';
import { SERVICE_CATEGORY_STYLE, ServiceOfferingConverter, type ServiceImageCard } from '../../../shared/ui/converters/services/service-offering.converter';
import { ServiceOfferingEditorComponent } from '../../../shared/ui/components/service-offerings/service-offering-editor.component';

import { I18nService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/localization/i18n.service';
import { SERVICE_CATEGORIES,type ServiceOfferingFilters,type ServiceCategory } from '../../../shared/core/contracts/community/service-offering.interface';

type ServiceHomeCard = ServiceImageCard & { viewerId: string };
type ServiceHomeFilters = ServiceOfferingFilters & { userId: string };
@Component({selector:'app-community-services-home',standalone:true,imports:[HomeHeaderComponent,SmartListComponent,SingleCardComponent,ServiceOfferingEditorComponent],
 template:`<div class="game-page" data-guide-surface="community.services.home">
   <app-home-header [items]="items()" (itemSelect)="headerAction($event)"></app-home-header>
   <section class="game-layout-single"><div class="game-card-deck">
   <app-smart-list class="home-smart-list" data-guide-field="service-discovery" [config]="config" [query]="query()" [loadPage]="loadPage" presentation="fullscreen" [fullscreenItemTemplate]="card" ></app-smart-list>
   <ng-template #card let-card><app-single-card [card]="card" (detailClick)="openProfile($event.userId)"></app-single-card></ng-template>
 </div></section></div>
 @if(!store.session()){@if(store.editor();as editor){<app-service-offering-editor [editor]="editor"></app-service-offering-editor>}}`,
 changeDetection: ChangeDetectionStrategy.Eager,
 styleUrl:'./community-services-home.component.scss'})
export class CommunityServicesHomeComponent {
 private readonly guide=inject(ExplanationGuideService);
 constructor(){effect(onCleanup=>onCleanup(untracked(() => this.guide.registerContext('community.services.home'))));}
 protected readonly store=inject(ServiceOfferingsStore);
 private readonly profiles=inject(WorkspaceProfileStore);
 private readonly activities=inject(ActivitiesPopupStore);
 private readonly i18n=inject(I18nService);
 protected readonly filters=signal<ServiceOfferingFilters>({scope:'discover'});
 protected readonly query=computed(()=>({filters:{...this.filters(),userId:this.store.profileId()},sort:'distance'}));
 protected readonly config:SmartListConfig<ServiceHomeCard,ServiceHomeFilters>={pageSize:10,mobilePageSizeCap:null,trackBy:(_,card)=>card.id,showBackgroundLoadingProgress:true,headerProgress:{enabled:true},emptyLabel:'service.empty',emptyDescription:'service.empty.description',
   groupBy:card=>card.eagerDetail?.distanceKm==null?this.i18n.translate('service.title'):ActivityUtils.activityGroupLabel({distanceMetersExact:card.eagerDetail.distanceKm*1000},'distance',{dateUnavailable:'',weekPrefix:''}),
   pagination:{mode:'rating-stars',ratingBarValue:card=>card?.eagerDetail?this.store.score(card.eagerDetail):0,
   ratingBarConfig:card=>card?{guideFields:{slider:'rating-input',action:'rating-save'},criteriaDefinition:ratingCriteriaFor(card.ratingDomain),subjectKey:`${card.viewerId}:${card.id}`,scale:[1,2,3,4,5,6,7,8,9,10],label:'affinity',actionLabel:'go',presentation:'fullscreen',blinkOnSelect:false}:null,
   onRatingSelect:(card,score,_query,snapshot)=>{if(card?.viewerId && card.viewerId === this.store.profileId()) this.store.rate(card.eagerDetail,score,snapshot);}}};
 protected readonly loadPage:SmartListLoadPage<ServiceHomeCard,ServiceHomeFilters>=(q,c)=>defer(()=>this.store.page(q,c?.signal)).pipe(map(p=>({...p,items:p.items.map(item=>({
     ...ServiceOfferingConverter.imageCard(item,k=>this.i18n.translate(k),'fullscreen'), viewerId: q.filters?.userId ?? ''
   }))})));
 protected readonly items = computed<AppMenuItem[]>(() => {const category=this.filters().category;return [
   {id:'category',label:category?`service.category.${category}`:'service.category.all',...(category?SERVICE_CATEGORY_STYLE[category]:{icon:'category',palette:'teal' as const}),kind:'select-trigger',layout:'pill',items:(['',...SERVICE_CATEGORIES] as const).map(id=>({id,label:id?`service.category.${id}`:'service.category.all',...(id?SERVICE_CATEGORY_STYLE[id]:{icon:'category',palette:'teal' as const}),surface:'tinted',kind:'radio',active:id===(category??''),checked:id===(category??'')}))},
   { ...this.activities.homeRatingsItem(), compactOnMobile: true },
   this.activities.homeChatItem()
 ]; });
 protected headerAction(e: AppMenuItemSelectEvent): void {
   if (e.id === 'rates') this.activities.openActivities('rates');
   else if (e.id === 'home-chat') this.activities.openActivities('chats');
   else if (!e.id || SERVICE_CATEGORIES.includes(e.id as ServiceCategory)) this.filters.update(f => ({ ...f, category: e.id as ServiceCategory || null }));
 }
 protected openProfile(userId:string):void{void this.profiles.openProfileView({userId});}
}
