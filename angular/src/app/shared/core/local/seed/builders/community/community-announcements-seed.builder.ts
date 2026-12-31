import announcements from '../../data/community-announcements.json';
import { communityAccountLookup } from '../accounts/demo-members';
import type { WorkspaceUserRecord } from '../../../source/entity/accounts/workspace-user.entity';
import type { CommunityAnnouncementRecord } from '../../../source/entity/community/community-announcement.entity';
export class SeedCommunityAnnouncementsBuilder {
  static build(users: Readonly<Record<string, WorkspaceUserRecord>>): CommunityAnnouncementRecord[] {
    const account = communityAccountLookup(users);
    return announcements.map(({ authorName, ...row }) => ({
      ...row, authorAccountId: account(authorName)
    } as CommunityAnnouncementRecord));
  }
}
