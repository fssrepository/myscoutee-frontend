import {Injectable,inject} from '@angular/core';
import {WorkspaceLocalMemoryDb} from '../../../../common/workspace.db';
import {SeedPaymentsBuilder} from '../../builders/payments/payments-seed.builder';
@Injectable({providedIn:'root'})
export class SeedPaymentsRepository {
  private readonly db=inject(WorkspaceLocalMemoryDb);
  seedDefaults():void {this.db.write(state=>({...state,users:SeedPaymentsBuilder.build(state)}));}
}
