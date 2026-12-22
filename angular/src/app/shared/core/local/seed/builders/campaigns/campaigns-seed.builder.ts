import type { CampaignRecord } from '../../../source/entity/campaigns/campaign.entity';
import type { WorkspaceUserRecord } from '../../../source/entity/accounts/workspace-user.entity';
import { WORK_BASE_GROUP_ID } from '../../../../contracts/groups/group-type';
import templates from '../../data/work-campaigns.json';

export class SeedCampaignsBuilder {
  static build(users: readonly WorkspaceUserRecord[]): CampaignRecord[] {
    const owners = new Map(users.filter(user => user.workspaceGroupId === WORK_BASE_GROUP_ID).map(user => [user.name, user.id]));
    return templates.map(({ ownerName, ...template }) => {
      const ownerUserId = owners.get(ownerName);
      if (!ownerUserId) throw new Error(`Missing Work campaign owner: ${ownerName}`);
      return { ...template, workspaceGroupId: WORK_BASE_GROUP_ID, ownerUserId, imageUrls: [...template.imageUrls], attachments: [],
        createdAtIso: '2026-10-01T10:00:00.000Z', updatedAtIso: '2026-10-01T10:00:00.000Z', version: 0 } as CampaignRecord;
    });
  }
}
