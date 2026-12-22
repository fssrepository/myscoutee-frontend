import { Injectable,inject } from '@angular/core';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import { SeedServiceOfferingsBuilder } from '../../builders/community/service-offerings-seed.builder';
@Injectable({providedIn:'root'})
export class SeedServiceOfferingsRepository {
  private readonly db=inject(WorkspaceLocalMemoryDb);
  seedDefaults():boolean {const state=this.db.read();const rows=SeedServiceOfferingsBuilder.build(state.users.ids.map(id=>state.users.byId[id])).filter(s=>!state.serviceOfferings.byId[s.id]);
    if(!rows.length)return false;this.db.write(s=>({...s,serviceOfferings:{ids:[...s.serviceOfferings.ids,...rows.map(row=>row.id)],byId:{...s.serviceOfferings.byId,...Object.fromEntries(rows.map(row=>[row.id,row]))}}}));return true;}
}
