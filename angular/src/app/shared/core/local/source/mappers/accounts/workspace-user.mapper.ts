import { LocalUsersMapper as SharedUsersMapper } from '@fssrepository/myscoutee-base/app/shared/core/local/source/mappers/accounts/user.mapper';
import { UserAffinityBuilder } from '../../../../base/builders/accounts/user-affinity.builder';
import type { DtoRecordMapper } from '@fssrepository/myscoutee-base/app/shared/core/local/source/mappers/common/mapper.types';
import type { UserDto, UserSelectorListItemDto } from '../../../../contracts/accounts/workspace-user.interface';
import type { WorkspaceUserRecord } from '../../entity/accounts/workspace-user.entity';

export class WorkspaceUsersMapper {
  static toDto(record: WorkspaceUserRecord): UserDto {
    const {
      activeWorkspaceGroupId: _activeWorkspace, affiliateCode: _code, affiliateRegistrations: _registrations,
      affiliateReferrerUserId: _referrer, affiliateRevenue: _revenue, affiliatePayments: _payments,
      savedPaymentMethods: _savedPaymentMethods, externalInvites: _invites, ...profile
    } = SharedUsersMapper.profileFields(record);
    return this.cloneUser(profile);
  }

  static toDtoList(records: readonly WorkspaceUserRecord[]): UserDto[] {
    return records.map(record => this.toDto(record));
  }

  static toSelectorListItem(record: WorkspaceUserRecord): UserSelectorListItemDto {
    return {
      ...SharedUsersMapper.toSelectorListItem(record),
      statusText: record.statusText,
      completion: record.completion
    };
  }

  static toSelectorListItemList(records: readonly WorkspaceUserRecord[]): UserSelectorListItemDto[] {
    return records.map(record => this.toSelectorListItem(record));
  }

  static toRecord(dto: UserDto): WorkspaceUserRecord {
    const { notificationDevices: _notificationDevices, ...profile } = this.cloneUser(dto);
    const record = profile as WorkspaceUserRecord;
    record.images = this.normalizeImages(record.images);
    record.affinity = UserAffinityBuilder.resolveUserAffinity(record);
    return record;
  }

  static toRecordList(dtos: readonly UserDto[]): WorkspaceUserRecord[] {
    return dtos.map(dto => this.toRecord(dto));
  }

  static cloneRecord(record: WorkspaceUserRecord): WorkspaceUserRecord {
    return { ...this.toRecord(this.toDto(record)), activeWorkspaceGroupId: record.activeWorkspaceGroupId, affiliateCode: record.affiliateCode,
      blockedUserIds: record.blockedUserIds?.slice(),
      integrationTokens: structuredClone(record.integrationTokens),
      integrationAccess: record.integrationAccess ? structuredClone(record.integrationAccess) : undefined,
      externalInvites: record.externalInvites?.map(invite => ({...invite})),
      affiliateReferrerUserId: record.affiliateReferrerUserId,
      affiliateRevenue: record.affiliateRevenue ? structuredClone(record.affiliateRevenue) : undefined,
      savedPaymentMethods:record.savedPaymentMethods?structuredClone(record.savedPaymentMethods):undefined,
      affiliatePayments: record.affiliatePayments ? structuredClone(record.affiliatePayments) : undefined,
      affiliateRegistrations: record.affiliateRegistrations?.map(item => ({ ...item })) };
  }

  private static cloneUser(user: UserDto | WorkspaceUserRecord): UserDto {
    return {
      ...user,
      interfaceMode: user.interfaceMode ?? 'lite',
      locationCoordinates: user.locationCoordinates
        ? {
          latitude: user.locationCoordinates.latitude,
          longitude: user.locationCoordinates.longitude
        }
        : undefined,
      languages: [...(user.languages ?? [])],
      images: [...(user.images ?? [])],
      profileDetails: user.profileDetails
        ? user.profileDetails.map(group => ({
          title: `${group.title ?? ''}`,
          rows: (group.rows ?? []).map(row => ({
            labelKey: `${row.labelKey ?? ''}`,
            value: `${row.value ?? ''}`,
            privacy: row.privacy,
            options: [...(row.options ?? [])]
          }))
        }))
        : undefined,
      impressions: user.impressions
        ? {
          score: user.impressions.score,
          host: user.impressions.host
            ? {
              ...user.impressions.host,
              vibeBadges: [...(user.impressions.host.vibeBadges ?? [])],
              personalityBadges: [...(user.impressions.host.personalityBadges ?? [])],
              personalityTraits: (user.impressions.host.personalityTraits ?? []).map(trait => ({ ...trait })),
              categoryBadges: [...(user.impressions.host.categoryBadges ?? [])]
            }
            : undefined,
          member: user.impressions.member
            ? {
              ...user.impressions.member,
              vibeBadges: [...(user.impressions.member.vibeBadges ?? [])],
              personalityBadges: [...(user.impressions.member.personalityBadges ?? [])],
              personalityTraits: (user.impressions.member.personalityTraits ?? []).map(trait => ({ ...trait })),
              categoryBadges: [...(user.impressions.member.categoryBadges ?? [])]
            }
            : undefined
        }
        : undefined,
      notificationDevices: 'notificationDevices' in user
        ? user.notificationDevices?.map(device => ({ ...device })) : undefined,
      notificationPreferences: user.notificationPreferences
        ? {
          muted: user.notificationPreferences.muted === true
        }
        : undefined,
      paymentTotals: user.paymentTotals
        ? {
          outgoing: { ...(user.paymentTotals.outgoing ?? {}) },
          incoming: { ...(user.paymentTotals.incoming ?? {}) },
          all: { ...(user.paymentTotals.all ?? {}) }
        }
        : undefined,
      activities: {
        ...user.activities
      }
    };
  }

  private static normalizeImages(images: readonly string[] | undefined): string[] {
    return (images ?? [])
      .map(image => image?.trim() ?? '')
      .filter(image => image.length > 0);
  }
}

export const localUsersMapper =
  WorkspaceUsersMapper satisfies DtoRecordMapper<WorkspaceUserRecord, UserDto>;
