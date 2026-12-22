import { UiDateUtils } from '@fssrepository/myscoutee-components';
import { ACTIVITY_MEMBER_MET_PLACES, ACTIVITY_MEMBER_DEFAULTS } from '../../../common/workspace-constants';
import { AppUtils } from '@fssrepository/myscoutee-base/app/shared/core/base/app-utils';
import type { UserDto } from '../../../contracts/accounts/workspace-user.interface';
import type {
  ActivityMemberDTO,
  ActivityMemberOwnerRef,
  ActivityMembersSummaryDto,
} from '../../../contracts/common/activity.interface';
import type {
  ActivityMemberStatus,
  ActivityPendingSource
} from '../../../common/workspace-constants';

export type ActivityMemberSourceType = 'events' | 'hosting' | 'invitations';

export interface ActivityMemberSourceModel {
  id: string;
  type: ActivityMemberSourceType;
  isAdmin?: boolean;
}

export class ActivityMembersBuilder {

  static isEventAdminRecord(record: {
    creatorUserId: string;
    adminIds?: string[];
  }, userId: string): boolean {
    const normalizedUserId = `${userId ?? ''}`.trim();
    if (!normalizedUserId) {
      return false;
    }
    return this.normalizeUserIds([record.creatorUserId, ...(record.adminIds ?? [])]).includes(normalizedUserId);
  }

  static normalizeUserIds(userIds: readonly string[] | undefined): string[] {
    return Array.from(new Set((userIds ?? [])
      .map(userId => `${userId ?? ''}`.trim())
      .filter(userId => userId.length > 0)));
  }

  static buildActivityMembersSummary(
    owner: ActivityMemberOwnerRef,
    members: readonly ActivityMemberDTO[],
    capacityTotal: number
  ): ActivityMembersSummaryDto {
    const acceptedMemberUserIds = members
      .filter(member => member.status === 'accepted' && member.organizerOnly !== true)
      .map(member => member.userId);
    const capacityOccupyingAcceptedMembers = members
      .filter(member => member.status === 'accepted' && member.organizerOnly !== true)
      .length;
    const pendingMemberUserIds = members
      .filter(member => member.status === 'pending')
      .map(member => member.userId);
    return {
      ownerType: owner.ownerType,
      ownerId: owner.ownerId,
      acceptedMembers: capacityOccupyingAcceptedMembers,
      pendingMembers: pendingMemberUserIds.length,
      capacityTotal: Math.max(capacityOccupyingAcceptedMembers, capacityTotal),
      acceptedMemberUserIds,
      pendingMemberUserIds
    };
  }

  static toActivityMemberDTO(
    user: UserDto,
    row: ActivityMemberSourceModel,
    rowKey: string,
    activeUserId: string,
    defaults: { status: ActivityMemberStatus; pendingSource: ActivityPendingSource; invitedByActiveUser: boolean },
    metPlaces: string[] = ACTIVITY_MEMBER_MET_PLACES
  ): ActivityMemberDTO {
    const seed = AppUtils.hashText(`${rowKey}:${user.id}`);
    const metAt = UiDateUtils.addDays(new Date('2026-02-24T12:00:00'), -((seed % 220) + 1));
    const place = metPlaces.length > 0 ? metPlaces[seed % metPlaces.length] : ACTIVITY_MEMBER_DEFAULTS.forcedMetWhere;
    return {
      id: `${rowKey}:${user.id}`,
      userId: user.id,
      name: user.name,
      initials: user.initials,
      gender: user.gender,
      city: user.city,
      statusText: user.statusText,
      role: row.isAdmin && user.id === activeUserId ? 'Admin' : 'Member',
      status: defaults.status,
      pendingSource: defaults.pendingSource,
      requestKind: defaults.status === 'pending' ? 'invite' : null,
      invitedByActiveUser: defaults.invitedByActiveUser,
      metAtIso: UiDateUtils.toIsoDateTime(metAt),
      actionAtIso: UiDateUtils.toIsoDateTime(metAt),
      metWhere: place,
      avatarUrl: AppUtils.firstImageUrl(user.images),
      profile: user
    };
  }

  static sortActivityMembersByActionTimeDesc(entries: readonly ActivityMemberDTO[]): ActivityMemberDTO[] {
    return [...entries].sort((a, b) => UiDateUtils.toSortableDate(b.actionAtIso) - UiDateUtils.toSortableDate(a.actionAtIso));
  }

  static sortActivityMembersByActionTimeAsc(entries: readonly ActivityMemberDTO[]): ActivityMemberDTO[] {
    return [...entries].sort((a, b) => UiDateUtils.toSortableDate(a.actionAtIso) - UiDateUtils.toSortableDate(b.actionAtIso));
  }

}
