import { cloneImpressions } from '../../../../base/builders/accounts/user-impressions.builder';
import { LocalUsersMapper as SharedUsersMapper } from '@fssrepository/myscoutee-base/app/shared/core/local/source/mappers/accounts/user.mapper';
import { UserAffinityBuilder } from '../../../../base/builders/accounts/user-affinity.builder';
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
    const record: WorkspaceUserRecord = profile;
    record.images = profile.images.map(image => image?.trim() ?? '').filter(Boolean);
    record.affinity = UserAffinityBuilder.resolveUserAffinity(record);
    return record;
  }

  private static cloneUser(user: UserDto | WorkspaceUserRecord) {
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
      impressions: user.impressions ? cloneImpressions(user.impressions) : undefined,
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
}
