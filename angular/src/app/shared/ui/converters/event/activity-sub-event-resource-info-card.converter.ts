import {
  ActivityResourceBuilder,
  AssetDefaultsBuilder
} from '../../../core/base/builders';
import {
  ActivityUtils, type AssetRequestUserSource
} from '../../../core/base/activity-utils';
import type * as AppDTOs from '../../../core/contracts';
import * as AppConstants from '../../../core/common/workspace-constants';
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
  assetsByIdentity?: ReadonlyMap<string, ActivitySubEventResourceInfoCardSourceAsset>;
  assetSettingsByKey?: Record<string, Record<string, AppDTOs.SubEventAssignedAssetSettingsDTO>>;
  users?: AssetRequestUserSource;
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
        interactive: this.isAssignableAsset(card),
        pendingCount: card.pending,
        ariaLabel: this.isAssignableAsset(card)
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
    const indexed = options.assetsByIdentity || options.viewOnly
      ? options
      : { ...options, assetsByIdentity: this.fallbackAssets(options) };
    return cards.map(card => this.convert(card, indexed));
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
    const source = this.sourceAsset(card, options);
    const viewer = this.normalizeId(options.activeUserId);
    const owner = this.normalizeId(source?.ownerUserId);
    const assignedBy = this.assetManagerUserId(card, options);
    const manager = this.normalizeId(card.assetManagerUserId) || assignedBy || owner;
    const released = owner === viewer && !!this.normalizeId(source?.ownerReleasedAtIso);
    const manages = !!viewer && manager === viewer && !released;
    const request = this.viewerRequest(source, card, options);
    if (source && !manages && !request.joined
        && (card.type === AppConstants.ASSET_TYPE_TRANSPORT || card.type === AppConstants.ASSET_TYPE_ACCOMMODATION)) {
      actions.push('joinResource');
    }
    if (request.borrowed) actions.push('paymentSummary');
    actions.push(card.sourceAssetId ? 'askAssetOwner' : 'askOrganizer');
    actions.push('shareAsset');
    const reportTarget = owner || assignedBy || this.normalizeId(options.eventCreatorUserId)
      || this.normalizeId(options.context?.subEvent?.createdByUserId);
    if (reportTarget && reportTarget !== viewer) {
      actions.push(card.sourceAssetId ? 'reportManager' : 'reportOrganizer');
    }
    if (manages) actions.push('removeAssignment');
    return actions;
  }

  private static viewerRequest(
    source: ActivitySubEventResourceInfoCardSourceAsset | null,
    card: AppDTOs.SubEventResourceCardDTO,
    options: ActivitySubEventResourceInfoCardConverterOptions
  ): { joined: boolean; borrowed: boolean } {
    const subEventId = this.contextSubEventId(options);
    const viewer = this.normalizeId(options.activeUserId);
    if (!source || !subEventId || !viewer) return { joined: false, borrowed: false };
    const status = this.activeUserStatusChange(card, options);
    if (status) {
      const active = status === 'accepted' || status === 'pending';
      return { joined: active, borrowed: active };
    }
    const users = options.users ?? [];
    let joined = false;
    const borrowed = (source.requests ?? []).some(request => {
      if (request.requestKind === 'manual'
          || !ActivityResourceBuilder.isSubEventScopedAssetRequest(request, subEventId)
          || ActivityUtils.resolveAssetRequestUserId(request, users) !== viewer) return false;
      joined = true;
      return request.requestKind === 'borrow';
    });
    return { joined, borrowed };
  }

  private static canOpenMap(card: AppDTOs.SubEventResourceCardDTO): boolean {
    if (!card.sourceAssetId || (card.type !== AppConstants.ASSET_TYPE_TRANSPORT && card.type !== AppConstants.ASSET_TYPE_ACCOMMODATION)) {
      return false;
    }
    return (card.routes ?? []).some(stop => !!`${stop ?? ''}`.trim());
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
    const id = this.normalizeId(card.sourceAssetId);
    if (!id || !AppConstants.isAssetType(card.type)) return null;
    const assets = options.assetsByIdentity ?? this.fallbackAssets(options);
    return assets.get(`${card.type}:${id}`) ?? null;
  }

  private static fallbackAssets(options: ActivitySubEventResourceInfoCardConverterOptions) {
    const assets = new Map<string, ActivitySubEventResourceInfoCardSourceAsset>();
    AppConstants.ASSET_TYPES.forEach(type => options.context?.fallbackCardsByType?.[type]?.forEach(asset => {
      const key = `${type}:${this.normalizeId(asset.id)}`;
      if (asset.type === type && !assets.has(key)) assets.set(key, asset);
    }));
    return assets;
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

  private static contextSubEventId(options: ActivitySubEventResourceInfoCardConverterOptions): string {
    return this.normalizeId(options.context?.subEvent?.id);
  }

  private static activeUserStatusChange(
    card: AppDTOs.SubEventResourceCardDTO,
    options: ActivitySubEventResourceInfoCardConverterOptions
  ): AppConstants.ActivityMemberStatus | null {
    const assetId = this.normalizeId(card.sourceAssetId);
    const change = options.memberSyncByOwnerId?.[assetId]?.memberStatusChange;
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
