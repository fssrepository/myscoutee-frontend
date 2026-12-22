import announcements from '../../data/community-announcements.json';
import type { WorkspaceUserRecord } from '../../../source/entity/accounts/workspace-user.entity';
import type { CommunityAnnouncementRecord } from '../../../source/entity/community/community-announcement.entity';
export class SeedCommunityAnnouncementsBuilder {
  static build(users:readonly WorkspaceUserRecord[]):CommunityAnnouncementRecord[] {
    const ids=new Map(users.filter(u=>!u.workspaceGroupId).map(u=>[u.name,u.id]));
    return announcements.map(({authorName,...a})=>{
      const authorAccountId=ids.get(authorName);if(!authorAccountId)throw new Error(`Missing Community actor: ${authorName}`);
      return {...a,authorAccountId} as CommunityAnnouncementRecord;
    });
  }
}
