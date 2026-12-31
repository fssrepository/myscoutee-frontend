import { TRANSPORT_ADAPTERS, HTTP_ADAPTER, LOCAL_ADAPTER } from '../../product-adapters';
import { Injectable, inject } from '@angular/core';
import { BaseRouteModeService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/base-route-mode.service';

import type { IServiceOfferingsService, ServiceOfferingFilters, SaveServiceOffering, ServiceAction } from '../../../contracts/community/service-offering.interface';
import type { ListQuery } from '@fssrepository/myscoutee-components';
@Injectable({providedIn:'root'})
export class ServiceOfferingsService extends BaseRouteModeService implements IServiceOfferingsService {
  private readonly transportAdapters = inject(TRANSPORT_ADAPTERS);
  private readonly local=this.transportAdapters.reference(LOCAL_ADAPTER.SERVICE_OFFERINGS);
  private readonly http=this.transportAdapters.reference(HTTP_ADAPTER.SERVICE_OFFERINGS);
  private get adapter():IServiceOfferingsService{return this.resolveRouteService('/service-offerings',this.local,this.http);}
  page(userId:string,query:ListQuery<ServiceOfferingFilters>,signal?:AbortSignal){return this.adapter.page(userId,query,signal);}
  reviews(userId:string,id:string,query:ListQuery,signal?:AbortSignal){return this.adapter.reviews(userId,id,query,signal);}
  detail(userId:string,id:string,signal?:AbortSignal){return this.adapter.detail(userId,id,signal);}
  save(r:SaveServiceOffering){return this.adapter.save(r);}
  action(userId:string,id:string,action:ServiceAction,version:number){return this.adapter.action(userId,id,action,version);}
}
