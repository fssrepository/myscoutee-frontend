import services from '../../data/service-offerings.json';
import type { WorkspaceUserRecord } from '../../../source/entity/accounts/workspace-user.entity';
import type { ServiceOffering } from '../../../../contracts/community/service-offering.interface';
import { COMMUNITY_BASE_GROUP_ID } from '../../../../contracts/groups/group-type';
export class SeedServiceOfferingsBuilder {
  static build(users:readonly WorkspaceUserRecord[]):ServiceOffering[]{
    const names=new Map(users.filter(u=>!u.workspaceGroupId).map(u=>[u.name,u.id]));
    const account=(name:string)=>{const id=names.get(name);if(!id)throw new Error(`Missing Community actor: ${name}`);return id;};
    return services.map(({ownerName,staffNames,...s})=>({...s,baseGroupId:COMMUNITY_BASE_GROUP_ID,ownerAccountId:account(ownerName),staffAccountIds:staffNames.map(account)} as ServiceOffering));
  }
}
