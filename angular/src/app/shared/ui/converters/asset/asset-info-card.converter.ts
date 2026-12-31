import {
  UiLinkUtils,
  type CardMenuActionId,
  type InfoCardData,
  type InfoCardOverlayAccessoryTone,
  type UiListConverter
} from '@fssrepository/myscoutee-components';
import { contentModerationBadge } from '../content/content-moderation-badge';
import { AppUtils } from '@fssrepository/myscoutee-base/app/shared/core/base/app-utils';
import { AssetCardBuilder } from '../../../core/base/builders/assets/asset-card.builder';
import { AssetDefaultsBuilder } from '../../../core/base/builders/assets/asset-defaults.builder';
import { AssetDto } from '../../../core/contracts/assets/asset.interface';
import type * as AppDTOs from '../../../core/contracts';
import * as AppConstants from '../../../core/common/workspace-constants';

export type AssetInfoCardModel = InfoCardData;

export interface AssetOwnedInfoCardConverterOptions {
  variant?: 'owned';
  groupLabel?: string | null;
  selectMode?: boolean;
  selected?: boolean;
  selectDisabled?: boolean;
  fallbackImageUrl?: string | null;
  fallbackSubtitle?: string | null;
}

export interface AssetExploreInfoCardConverterOptions {
  variant: 'explore';
  groupLabel?: string | null;
  availabilityLabel: string;
  canBorrow: boolean;
  canReportOwner: boolean;
}

export type AssetInfoCardConverterOptions =
  | AssetOwnedInfoCardConverterOptions
  | AssetExploreInfoCardConverterOptions;

export class AssetInfoCardConverter {
  static convert(
    card: AppDTOs.AssetDTO,
    options: AssetInfoCardConverterOptions = {}
  ): AssetInfoCardModel {
    return options.variant === 'explore'
      ? this.convertExplore(card, options)
      : this.convertOwned(card, options);
  }

  static convertList(
    cards: readonly AppDTOs.AssetDTO[],
    options: AssetInfoCardConverterOptions = {}
  ): AssetInfoCardModel[] {
    return cards.map(card => this.convert(card, options));
  }

  private static convertOwned(
    card: AppDTOs.AssetDTO,
    options: AssetOwnedInfoCardConverterOptions
  ): AssetInfoCardModel {
    const selectMode = options.selectMode === true;
    const selected = options.selected === true;
    const status = this.statusBadge(AssetCardBuilder.normalizeAssetStatus(card.status));
    const moderation = contentModerationBadge(card.moderationStatus);
    return {
      id: `asset:${card.id}`,
      status: `${card.status ?? ''}`.trim() || null,
      ownerUserId: card.ownerUserId ?? null,
      groupLabel: options.groupLabel ?? null,
      title: card.title,
      imageUrl: AssetCardBuilder.normalizeAssetLink(card.imageUrl, options.fallbackImageUrl ?? ''),
      metaRows: [this.ownedAssetMetaLine(card, options.fallbackSubtitle ?? '')],
      description: card.description,
      surfaceTone: status?.tone === 'blocked' && moderation ? 'default' : status?.tone ?? 'default',
      leadingIcon: {
        icon: AssetDefaultsBuilder.assetTypeIcon(card.type)
      },
      mediaStart: this.ownedAssetMediaStart(card),
      mediaEnd: selectMode
        ? {
            actionId: 'toggleSelection',
            actionTone: 'accent',
            variant: 'toggle',
            tone: selected ? 'selected' : 'default',
            icon: 'add',
            selected,
            selectedIcon: 'check',
            interactive: true,
            disabled: options.selectDisabled === true,
            ariaLabel: selected ? 'asset.basket.remove.aria' : 'asset.basket.add.aria'
          }
        : moderation ?? status ?? this.ownedAssetMediaEnd(card),
      menuActions: selectMode ? [] : this.ownedAssetMenuActions(card),
      clickable: false
    };
  }

  private static convertExplore(
    card: AppDTOs.AssetDTO,
    options: AssetExploreInfoCardConverterOptions
  ): AssetInfoCardModel {
    const visibility = this.assetExploreVisibility(card);
    const canBorrow = options.canBorrow === true;
    return {
      id: `asset-explore:${card.id}`,
      status: `${card.status ?? ''}`.trim() || null,
      ownerUserId: card.ownerUserId ?? null,
      groupLabel: options.groupLabel ?? null,
      title: card.title,
      imageUrl: card.imageUrl,
      metaRows: [[
        AssetDefaultsBuilder.assetTypeLabel(card.type),
        card.category ?? '',
        card.city
      ].filter(Boolean).join(' · ')],
      description: card.description,
      detailRows: [[
        card.ownerName?.trim() || 'Unknown owner',
        visibility
      ].filter(Boolean).join(' · ')],
      footerChips: [
        { label: AssetCardBuilder.assetPriceLabel(card) ?? 'Free borrow' },
        { label: this.assetExplorePolicyLabel(card) }
      ],
      leadingIcon: {
        icon: this.assetExploreVisibilityIcon(visibility),
        tone: this.assetExploreVisibilityTone(visibility)
      },
      mediaStart: {
        variant: 'badge',
        layout: 'avatar-metric',
        tone: 'cool',
        leadingAccessory: {
          label: AppUtils.initialsFromText(card.ownerName?.trim() || card.title),
          tone: this.assetExploreOwnerAvatarTone(card)
        },
        interactive: Boolean(card.ownerUserId?.trim()),
        ariaLabel: card.ownerUserId?.trim()
          ? `View ${card.ownerName?.trim() || 'asset owner'} profile`
          : null
      },
      mediaEnd: {
        variant: 'badge',
        tone: canBorrow ? 'default' : 'inactive',
        label: options.availabilityLabel,
        interactive: canBorrow,
        disabled: !canBorrow,
        ariaLabel: canBorrow ? 'asset.borrow.action' : 'asset.borrow.unavailable.aria'
      },
      menuActions: this.assetExploreMenuActions(
        canBorrow,
        options.canReportOwner === true
      ),
      clickable: false
    };
  }

  private static ownedAssetMetaLine(card: AppDTOs.AssetDTO, fallbackSubtitle: string): string {
    const subtitle = card.subtitle.trim() || fallbackSubtitle.trim();
    const city = card.city.trim();
    return [AssetDefaultsBuilder.assetTypeLabel(card.type), subtitle, city].filter(Boolean).join(' · ');
  }

  private static assetExploreVisibility(card: AppDTOs.AssetDTO): AppConstants.EventVisibility {
    if (card.visibility === 'Friends only' || card.visibility === 'Invitation only') {
      return card.visibility;
    }
    return 'Public';
  }

  private static assetExploreVisibilityIcon(visibility: AppConstants.EventVisibility): string {
    if (visibility === 'Friends only') {
      return 'groups';
    }
    if (visibility === 'Invitation only') {
      return 'mail_lock';
    }
    return 'public';
  }

  private static assetExploreVisibilityTone(
    visibility: AppConstants.EventVisibility
  ): NonNullable<InfoCardData['leadingIcon']>['tone'] {
    if (visibility === 'Friends only') {
      return 'friends';
    }
    if (visibility === 'Invitation only') {
      return 'invitation';
    }
    return 'public';
  }

  private static assetExploreOwnerAvatarTone(card: AppDTOs.AssetDTO): InfoCardOverlayAccessoryTone {
    return `tone-${(AppUtils.hashText(`${card.ownerUserId ?? card.id}:${card.ownerName ?? card.title}`) % 8) + 1}` as InfoCardOverlayAccessoryTone;
  }

  private static assetExploreMenuActions(
    canBorrow: boolean,
    canReportOwner: boolean
  ): readonly CardMenuActionId[] {
    const actions: CardMenuActionId[] = ['viewAsset'];
    if (canBorrow) {
      actions.push('borrowAsset');
    }
    actions.push('contactOwner');
    if (canReportOwner) {
      actions.push('reportOwner');
    }
    return actions;
  }

  private static assetExplorePolicyLabel(card: AppDTOs.AssetDTO): string {
    const count = Math.max(0, Math.trunc(Number(card.policyCount) || 0));
    if (count <= 0) {
      return 'No policy';
    }
    return count === 1 ? '1 policy' : `${count} policies`;
  }

  private static ownedAssetMediaStart(card: AppDTOs.AssetDTO): NonNullable<InfoCardData['mediaStart']> | null {
    if (!AssetCardBuilder.canOpenMap(card)) {
      return null;
    }
    return {
      variant: 'avatar',
      tone: 'warm',
      icon: 'location_on',
      interactive: true,
      ariaLabel: 'open.property.map'
    };
  }

  private static ownedAssetMenuActions(card: AppDTOs.AssetDTO): readonly CardMenuActionId[] {
    const configuredActions = (card.menuActions ?? [])
      .map(action => `${action ?? ''}`.trim())
      .filter(action => action.length > 0);
    const actions = configuredActions.length > 0
      ? configuredActions.filter(action => action !== 'shareAsset' && action !== 'share')
      : ['editAsset', 'delete'];
    if (!actions.includes('assetAvailability')) {
      actions.unshift('assetAvailability');
    }
    const sourceLink = UiLinkUtils.normalizeHttpUrl(card.sourceLink ?? '');
    if (sourceLink && !actions.includes('externalInfo')) {
      actions.unshift('externalInfo');
    }
    return actions;
  }

  private static ownedAssetMediaEnd(card: AppDTOs.AssetDTO): NonNullable<InfoCardData['mediaEnd']> | null {
    const metrics = AssetDto.cloneMetrics(card.metrics);
    const active = metrics?.activeItems ?? 0;
    const pending = metrics?.pendingItems ?? 0;
    return {
      variant: 'badge',
      shape: 'circle',
      actionId: 'assetAvailability',
      tone: card.type === AppConstants.ASSET_TYPE_SUPPLIES ? 'warm' : 'default',
      label: `${active}`,
      detailLabel: AssetCardBuilder.capacityLabel(card),
      interactive: true,
      pendingCount: pending,
      ariaLabel: `${active} active items, ${pending} pending items`
    };
  }

  private static statusBadge(code: string) {
    switch (code) {
      case 'UR': return this.badge('Under Review', 'review');
      case 'B': return this.badge('Blocked User', 'blocked');
      case 'D': return this.badge('Deleted User', 'deleted');
      case 'T': return this.badge('Deleted', 'deleted');
      case 'I': return this.badge('Inactive User', 'inactive');
      default: return null;
    }
  }

  private static badge(label: string, tone: 'review' | 'blocked' | 'deleted' | 'inactive') {
    return { variant: 'badge', tone, label, interactive: false, ariaLabel: label } as const;
  }
}

export const assetInfoCardConverter =
  AssetInfoCardConverter satisfies UiListConverter<
    AppDTOs.AssetDTO,
    AssetInfoCardModel,
    AssetInfoCardConverterOptions
  >;
