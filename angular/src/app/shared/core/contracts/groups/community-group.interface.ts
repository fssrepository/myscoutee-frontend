import type { UserDto } from '../accounts/workspace-user.interface';
import type { GroupType } from './group-type';
import type { ListQuery, PageResult } from '@fssrepository/myscoutee-components';
export const GROUP_CATEGORIES = ['friends', 'work', 'sport', 'learning', 'hobbies', 'neighbourhood'] as const;
export type GroupCategory = typeof GROUP_CATEGORIES[number];
export type GroupVisibility = 'public' | 'private' | 'invitation';
export type GroupBucket = 'hosting' | 'participation' | 'pending' | 'invitations' | 'explore' | 'trash';
export function groupMembershipBucket(group: { role?: string | null; membershipStatus?: string | null; requestKind?: string | null }): GroupBucket {
  if (group.membershipStatus === 'deleted' || group.membershipStatus === 'blocked') return 'trash';
  if (group.membershipStatus === 'accepted' && group.role === 'Admin') return 'hosting';
  if (group.membershipStatus === 'pending' && group.requestKind === 'invite') return 'invitations';
  if (group.membershipStatus === 'pending') return 'pending';
  return group.membershipStatus === 'accepted' ? 'participation' : 'explore';
}
export type GroupSort = 'distance' | 'updated';
export function groupSort(bucket: GroupBucket, sort?: string | null): GroupSort {
  return sort === 'distance' || sort === 'updated' ? sort : bucket === 'explore' ? 'distance' : 'updated';
}
export interface GroupPolicy {
  memberMatching?: boolean;
  workspace: boolean; enabled: boolean; requiredFields: string[];
  policiesEnabled?: boolean;
  policies?: import('../events/event.interface').EventPolicyDTO[];
}
export interface CommunityGroup {
  menuCounters?: Record<string, number>;
  groupType?: GroupType;
  lifecycleStatus?: 'active' | 'under-review' | 'deleted' | null;
  canTakeOver?: boolean;
  canRestoreGroup?: boolean;
  membersActivity?: number;
  moderationPending?: number;
  moderationQueueRevision?: number;
  moderationStatus?: import('../content/content-moderation.interface').ModerationStatus | null;
  revision?: string;
  id: string; ownerUserId: string; ownerName: string; ownerAvatarUrl: string | null;
  name: string; description: string; imageUrl: string | null; category: GroupCategory;
  visibility: GroupVisibility; hideMembers: boolean; policy: GroupPolicy;
  createdAtIso: string; updatedAtIso: string; version: number;
  role: 'Admin' | 'Member' | null; membershipStatus: 'accepted' | 'pending' | 'deleted' | 'blocked' | null;
  requestKind: 'invite' | 'join' | null; organizerOnly: boolean;
  acceptedMembers: number; pendingMembers: number; activity: number; distanceKm: number | null;
}
export interface SaveCommunityGroup {
  groupType?: GroupType;
  userId: string; id?: string; name: string; description: string; imageUrl: string | null;
  category: GroupCategory; visibility: GroupVisibility; hideMembers: boolean; policy: GroupPolicy; version?: number;
}
export type CommunityGroupSummary = Omit<CommunityGroup, 'description' | 'policy'>;
export function canPreviewGroupMembers(group: CommunityGroupSummary): boolean {
  return group.membershipStatus !== 'deleted' && group.membershipStatus !== 'blocked' && (!group.hideMembers || (group.role === 'Admin' && group.membershipStatus === 'accepted'));
}
export function communityGroupSummary(group: CommunityGroup | CommunityGroupSummary): CommunityGroupSummary {
  const { description, policy, ...summary } = group as CommunityGroup;
  return summary;
}
export interface GroupFilters { bucket: GroupBucket; category?: GroupCategory | null; }
export interface GroupCounters { hosting: number; participation: number; pending: number; invitations: number; trash: number; }
export const GROUP_COUNTER_BUCKETS = ['hosting', 'participation', 'pending', 'invitations', 'trash'] as const;
export interface GroupWorkspaceSnapshot extends GroupCounters { workspaces: GroupWorkspace[]; }
export function emptyWorkspaceSnapshot(): GroupWorkspaceSnapshot {
  return { hosting: 0, participation: 0, pending: 0, invitations: 0, trash: 0, workspaces: [] };
}
export interface GroupWorkspace {
  groupType?: GroupType;
  membersActivity?: number;
  moderationPending?: number;
  moderationQueueRevision?: number;
  category?: GroupCategory; membershipStatus?: 'accepted' | 'pending';
  requestKind?: 'invite' | 'join' | null;
  groupId: string; profileId: string | null; name: string; role: string; activity: number; policy: GroupPolicy;
}
export interface GroupWorkspaceSelection { workspace: GroupWorkspace | null; profile: UserDto; accountProfile?: UserDto | null; }
export interface GroupSyncRequest { bucket: GroupBucket; category?: GroupCategory | null; sort?: GroupSort; limit: number; knownItems: readonly { id: string; revision: string }[]; tailId: string | null; }
export interface GroupSyncResponse { context?: GroupWorkspaceSnapshot; upserts: CommunityGroupSummary[]; removedIds: string[]; total: number; }
export interface ICommunityGroupsService {
  sync(userId: string, request: GroupSyncRequest, signal?: AbortSignal): Promise<GroupSyncResponse>;
  workspaces(userId: string): Promise<GroupWorkspaceSnapshot>;
  page(userId: string, query: ListQuery<GroupFilters>, signal?: AbortSignal): Promise<PageResult<CommunityGroupSummary, GroupWorkspaceSnapshot>>;
  detail(userId: string, id: string, signal?: AbortSignal): Promise<CommunityGroup>;
  save(request: SaveCommunityGroup): Promise<CommunityGroup>;
  join(userId: string, groupId: string): Promise<CommunityGroup>;
  report(userId: string, groupId: string, details: string): Promise<void>;
}
