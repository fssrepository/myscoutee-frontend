import type { CampaignRecord } from '../../../source/entity/campaigns/campaign.entity';
import { demoAccountId } from '../accounts/demo-members';
import type { WorkspaceUserRecord } from '../../../source/entity/accounts/workspace-user.entity';
import { WORK_BASE_GROUP_ID } from '../../../../contracts/groups/group-type';
import { groupProfileId } from '../../../source/entity/groups/community-group.entity';
import templates from '../../data/work-campaigns.json';

export class SeedCampaignsBuilder {
  static build(users: Readonly<Record<string, WorkspaceUserRecord>>): CampaignRecord[] {
    return templates.map(({ ownerName, ...template }) => {
      const ownerUserId = groupProfileId(WORK_BASE_GROUP_ID, demoAccountId(ownerName));
      if (users[ownerUserId]?.workspaceGroupId !== WORK_BASE_GROUP_ID) throw new Error(`Missing Work campaign owner: ${ownerName}`);
      return { ...template, workspaceGroupId: WORK_BASE_GROUP_ID, ownerUserId, imageUrls: [...template.imageUrls], attachments: [],
        createdAtIso: '2026-10-01T10:00:00.000Z', updatedAtIso: '2026-10-01T10:00:00.000Z', version: 0 } as CampaignRecord;
    });
  }
}
