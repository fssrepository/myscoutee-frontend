import {
  ActivityResourceBuilder,
  AssetDefaultsBuilder
} from '../../../core/base/builders';
import {
  ActivityUtils
} from '../../../core/base/activity-utils';
import type * as AppDTOs from '../../../core/contracts';
import * as AppConstants from '../../../core/common/workspace-constants';
import type { UserDto } from '../../../core/contracts/accounts/workspace-user.interface';
import { type CardMenuActionId, type InfoCardData, type UiListConverter } from '@fssrepository/myscoutee-components';

export interface ActivitySubEventResourceInfoCardAssetRef {
  id: string;
  type: AppConstants.AssetType;
}

export interface ActivitySubEventResourceInfoCardSourceAsset extends ActivitySubEventResourceInfoCardAssetRef {
  ownerUserId?: string | null;
  ownerReleasedAtIso?: string | null;
  requests?: readonly AppDTOs.AssetMemberRequestDTO[];
}

export interface ActivitySubEventResourceInfoCardContext {
  ownerId?: string | null;
  subEvent?: AppDTOs.SubEventDTO | null;
  fallbackCardsByType?: Partial<Record<AppConstants.AssetType, readonly ActivitySubEventResourceInfoCardSourceAsset[]>>;
}

export interface ActivitySubEventResourceMemberSync {
  memberStatusChange?: AppDTOs.AssetMemberStatusChangeDTO | null;
}

export interface ActivitySubEventResourceInfoCardConverterOptions {
  viewOnly?: boolean;
  groupLabel?: string | null;
  context?: ActivitySubEventResourceInfoCardContext | null;
  activeUserId?: string | null;
  activeUserAssets?: readonly ActivitySubEventResourceInfoCardSourceAsset[];
  assetSettingsByKey?: Record<string, Record<string, AppDTOs.SubEventAssignedAssetSettingsDTO>>;
  users?: UserDto[];
  eventCreatorUserId?: string | null;
  memberSyncByOwnerId?: Readonly<Record<string, ActivitySubEventResourceMemberSync>>;
}

export class ActivitySubEventResourceInfoCardConverter {
  static convert(
    card: AppDTOs.SubEventResourceCardDTO,
    options: ActivitySubEventResourceInfoCardConverterOptions
  ): InfoCardData {
    const timeframe = ActivityResourceBuilder.assetRequestTimeframeLabel(
      `${card.bookingStartAtIso ?? ''}`.trim(),
      `${card.bookingEndAtIso ?? ''}`.trim()
    );
    return {
      id: card.id,
      groupLabel: options.groupLabel ?? null,
      title: card.title,
      imageUrl: card.imageUrl,
      metaRows: [
        `${card.type} · ${card.subtitle} · ${card.city}`,
        timeframe
      ].filter(Boolean),
      description: card.details,
      leadingIcon: {
        icon: this.resourceTypeIcon(card.type)
      },
      mediaStart: this.resourceMediaStart(card),
      mediaEnd: {
        variant: 'badge',
        tone: 'default',
        label: this.occupancyLabel(card),
        interactive: this.canOpenBadgeDetails(card),
        pendingCount: card.pending,
        ariaLabel: this.canOpenAssetMembers(card)
          ? 'event.resource.requests.open.aria'
          : 'event.resource.details.open.aria'
      },
      menuActions: this.resourceMenuActions(card, options),
      clickable: false
    };
  }

  static convertList(
    cards: readonly AppDTOs.SubEventResourceCardDTO[],
    options: ActivitySubEventResourceInfoCardConverterOptions
  ): InfoCardData[] {
    return cards.map(card => this.convert(card, options));
  }

  private static resourceTypeIcon(type: AppConstants.SubEventResourceFilter): string {
    return type === 'Members'
      ? 'groups'
      : AssetDefaultsBuilder.assetTypeIcon(type);
  }

  private static resourceMediaStart(
    card: AppDTOs.SubEventResourceCardDTO
  ): NonNullable<InfoCardData['mediaStart']> | null {
    if (!this.canOpenMap(card)) {
      return null;
    }
    return {
      variant: 'avatar',
      tone: 'warm',
      icon: 'location_on',
      interactive: true,
      ariaLabel: card.type === AppConstants.ASSET_TYPE_TRANSPORT ? 'event.resource.route.open.aria' : 'event.resource.accommodation.open.aria'
    };
  }

  private static resourceMenuActions(
    card: AppDTOs.SubEventResourceCardDTO,
    options: ActivitySubEventResourceInfoCardConverterOptions
  ): readonly CardMenuActionId[] {
    const actions: CardMenuActionId[] = ['viewAsset'];
    if (options.viewOnly) {
      return actions;
    }
    if (this.canJoin(card, options)) {
      actions.push('joinResource');
    }
    if (this.hasActiveUserBorrowRequest(card, options)) {
      actions.push('paymentSummary');
    }
    actions.push(card.sourceAssetId ? 'askAssetOwner' : 'askOrganizer');
    actions.push('shareAsset');
    if (this.canReportResourceManager(card, options)) {
      actions.push(card.sourceAssetId ? 'reportManager' : 'reportOrganizer');
    }
    if (this.canRemoveAssignment(card, options)) {
      actions.push('removeAssignment');
    }
    return actions;
  }

  private static resourceCardAssetType(card: AppDTOs.SubEventResourceCardDTO): AppConstants.AssetType | null {
    if (!card.sourceAssetId || !AppConstants.isAssetType(card.type)) {
      return null;
    }
    return card.type;
  }

  private static canOpenMap(card: AppDTOs.SubEventResourceCardDTO): boolean {
    if (!card.sourceAssetId || (card.type !== AppConstants.ASSET_TYPE_TRANSPORT && card.type !== AppConstants.ASSET_TYPE_ACCOMMODATION)) {
      return false;
    }
    return ActivityResourceBuilder.normalizeAssetRoutes(card.type, card.routes)
      .some(stop => stop.trim().length > 0);
  }

  private static canOpenAssetMembers(card: AppDTOs.SubEventResourceCardDTO): boolean {
    return this.isAssignableAsset(card);
  }

  private static canOpenBadgeDetails(card: AppDTOs.SubEventResourceCardDTO): boolean {
    return this.isAssignableAsset(card);
  }

  private static canJoin(
    card: AppDTOs.SubEventResourceCardDTO,
    options: ActivitySubEventResourceInfoCardConverterOptions
  ): boolean {
    return this.isJoinableAssignedAsset(card, options)
      && !this.hasActiveUserJoinRequest(card, options);
  }

  private static canRemoveAssignment(
    card: AppDTOs.SubEventResourceCardDTO,
    options: ActivitySubEventResourceInfoCardConverterOptions
  ): boolean {
    return this.isSourceAssetManagedByActiveUser(card, options);
  }

  private static isJoinableAssignedAsset(
    card: AppDTOs.SubEventResourceCardDTO,
    options: ActivitySubEventResourceInfoCardConverterOptions
  ): boolean {
    return !!card.sourceAssetId
      && (card.type === AppConstants.ASSET_TYPE_TRANSPORT || card.type === AppConstants.ASSET_TYPE_ACCOMMODATION)
      && !!this.sourceAsset(card, options)
      && !this.isSourceAssetManagedByActiveUser(card, options);
  }

  private static isSourceAssetManagedByActiveUser(
    card: AppDTOs.SubEventResourceCardDTO,
    options: ActivitySubEventResourceInfoCardConverterOptions
  ): boolean {
    const activeUserId = this.normalizeId(options.activeUserId);
    const sourceAsset = this.sourceAsset(card, options);
    const sourceOwnerUserId = this.normalizeId(sourceAsset?.ownerUserId);
    if (
      activeUserId.length > 0
      && sourceOwnerUserId === activeUserId
      && this.normalizeId(sourceAsset?.ownerReleasedAtIso).length > 0
    ) {
      return false;
    }
    const scopedManagerUserId = this.normalizeId(card.assetManagerUserId)
      || this.normalizeId(this.assetManagerUserId(card, options));
    const managerUserId = scopedManagerUserId || sourceOwnerUserId;
    return activeUserId.length > 0 && managerUserId === activeUserId;
  }

  private static hasActiveUserJoinRequest(
    card: AppDTOs.SubEventResourceCardDTO,
    options: ActivitySubEventResourceInfoCardConverterOptions
  ): boolean {
    const status = this.activeUserRequestStatus(card, options);
    return status === 'accepted' || status === 'pending';
  }

  private static activeUserRequestStatus(
    card: AppDTOs.SubEventResourceCardDTO,
    options: ActivitySubEventResourceInfoCardConverterOptions
  ): AppConstants.ActivityMemberStatus | null {
    const sourceAsset = this.sourceAsset(card, options);
    const subEventId = this.contextSubEventId(options);
    const activeUserId = this.normalizeId(options.activeUserId);
    if (!sourceAsset || !subEventId || !activeUserId) {
      return null;
    }
    const syncedStatus = this.activeUserStatusChange(card, options);
    if (syncedStatus) {
      return syncedStatus;
    }
    const users = options.users ?? [];
    return (sourceAsset.requests ?? []).find(request =>
      request.requestKind !== 'manual'
      && ActivityResourceBuilder.isSubEventScopedAssetRequest(request, subEventId)
      && ActivityUtils.resolveAssetRequestUserId(request, users) === activeUserId
    )?.status ?? null;
  }

  private static hasActiveUserBorrowRequest(
    card: AppDTOs.SubEventResourceCardDTO,
    options: ActivitySubEventResourceInfoCardConverterOptions
  ): boolean {
    const sourceAsset = this.sourceAsset(card, options);
    const subEventId = this.contextSubEventId(options);
    const activeUserId = this.normalizeId(options.activeUserId);
    if (!sourceAsset || !subEventId || !activeUserId) {
      return false;
    }
    const syncedStatus = this.activeUserStatusChange(card, options);
    if (syncedStatus) {
      return syncedStatus === 'accepted' || syncedStatus === 'pending';
    }
    const users = options.users ?? [];
    return (sourceAsset.requests ?? []).some(request =>
      request.requestKind === 'borrow'
      && ActivityResourceBuilder.isSubEventScopedAssetRequest(request, subEventId)
      && ActivityUtils.resolveAssetRequestUserId(request, users) === activeUserId
    );
  }

  private static canReportResourceManager(
    card: AppDTOs.SubEventResourceCardDTO,
    options: ActivitySubEventResourceInfoCardConverterOptions
  ): boolean {
    const reportTargetUserId = this.normalizeId(this.reportTargetUserId(card, options));
    const activeUserId = this.normalizeId(options.activeUserId);
    return reportTargetUserId.length > 0 && reportTargetUserId !== activeUserId;
  }

  private static isAssignableAsset(card: AppDTOs.SubEventResourceCardDTO): boolean {
    return !!card.sourceAssetId
      && AppConstants.isAssetType(card.type);
  }

  private static occupancyLabel(card: AppDTOs.SubEventResourceCardDTO): string {
    return `${card.accepted} / ${card.capacityTotal}`;
  }

  private static sourceAsset(
    card: AppDTOs.SubEventResourceCardDTO,
    options: ActivitySubEventResourceInfoCardConverterOptions
  ): ActivitySubEventResourceInfoCardSourceAsset | null {
    const type = this.resourceCardAssetType(card);
    const sourceAssetId = this.normalizeId(card.sourceAssetId);
    if (!type || !sourceAssetId) {
      return null;
    }
    return this.findSourceAsset(type, sourceAssetId, options);
  }

  private static findSourceAsset(
    type: AppConstants.AssetType,
    sourceAssetId: string,
    options: ActivitySubEventResourceInfoCardConverterOptions
  ): ActivitySubEventResourceInfoCardSourceAsset | null {
    return (options.activeUserAssets ?? []).find(asset =>
      asset.type === type && this.normalizeId(asset.id) === sourceAssetId
    ) ?? (options.context?.fallbackCardsByType?.[type] ?? []).find(asset =>
      asset.type === type && this.normalizeId(asset.id) === sourceAssetId
    ) ?? null;
  }

  private static assetManagerUserId(
    card: AppDTOs.SubEventResourceCardDTO,
    options: ActivitySubEventResourceInfoCardConverterOptions
  ): string | null {
    const subEventId = this.contextSubEventId(options);
    const sourceAssetId = this.normalizeId(card.sourceAssetId);
    if (!subEventId || !sourceAssetId || (card.type !== AppConstants.ASSET_TYPE_TRANSPORT && card.type !== AppConstants.ASSET_TYPE_ACCOMMODATION)) {
      return null;
    }
    const settings = options.assetSettingsByKey?.[ActivityResourceBuilder.subEventAssetAssignmentKey(subEventId, card.type)];
    const managerUserId = this.normalizeId(settings?.[sourceAssetId]?.addedByUserId);
    return managerUserId || null;
  }

  private static reportTargetUserId(
    card: AppDTOs.SubEventResourceCardDTO,
    options: ActivitySubEventResourceInfoCardConverterOptions
  ): string | null {
    const sourceAsset = this.sourceAsset(card, options);
    const managerUserId = this.normalizeId(sourceAsset?.ownerUserId) || this.normalizeId(this.assetManagerUserId(card, options));
    if (managerUserId) {
      return managerUserId;
    }
    return this.normalizeId(options.eventCreatorUserId) || this.normalizeId(options.context?.subEvent?.createdByUserId) || null;
  }

  private static contextSubEventId(options: ActivitySubEventResourceInfoCardConverterOptions): string {
    return this.normalizeId(options.context?.subEvent?.id);
  }

  private static activeUserStatusChange(
    card: AppDTOs.SubEventResourceCardDTO,
    options: ActivitySubEventResourceInfoCardConverterOptions
  ): AppConstants.ActivityMemberStatus | null {
    const assetId = this.normalizeId(card.sourceAssetId);
    const change = assetId
      ? options.memberSyncByOwnerId?.[assetId]?.memberStatusChange
      : null;
    if (
      !change
      || this.normalizeId(change.userId) !== this.normalizeId(options.activeUserId)
      || this.normalizeId(change.subEventId) !== this.contextSubEventId(options)
    ) {
      return null;
    }
    const contextEventId = this.normalizeId(options.context?.ownerId);
    if (contextEventId && this.normalizeId(change.eventId) !== contextEventId) {
      return null;
    }
    return change.status;
  }

  private static normalizeId(value: string | null | undefined): string {
    return `${value ?? ''}`.trim();
  }
}

export const activitySubEventResourceInfoCardConverter =
  ActivitySubEventResourceInfoCardConverter satisfies UiListConverter<
    AppDTOs.SubEventResourceCardDTO,
    InfoCardData,
    ActivitySubEventResourceInfoCardConverterOptions
  >;
