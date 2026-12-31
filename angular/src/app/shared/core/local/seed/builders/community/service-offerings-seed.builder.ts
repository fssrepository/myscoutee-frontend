import services from '../../data/service-offerings.json';
import { communityAccountLookup } from '../accounts/demo-members';
import type { WorkspaceUserRecord } from '../../../source/entity/accounts/workspace-user.entity';
import type { ServiceOffering } from '../../../../contracts/community/service-offering.interface';
import { COMMUNITY_BASE_GROUP_ID } from '../../../../contracts/groups/group-type';
export class SeedServiceOfferingsBuilder {
  static build(users: Readonly<Record<string, WorkspaceUserRecord>>): ServiceOffering[] {
    const account = communityAccountLookup(users);
    return services.map(({ ownerName, staffNames, ...row }) => ({
      ...row, baseGroupId: COMMUNITY_BASE_GROUP_ID, ownerAccountId: account(ownerName), staffAccountIds: staffNames.map(account)
    } as ServiceOffering));
  }
}
