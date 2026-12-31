import { ASSET_TYPE_LABELS, ASSET_DEFAULT_CATEGORY_OPTIONS_BY_TYPE } from '../../../common/workspace-constants';

import * as AppConstants from '../../../common/workspace-constants';
export class AssetDefaultsBuilder {
  static assetTypeLabel(type: AppConstants.AssetFilterType): string {
    return ASSET_TYPE_LABELS[type];
  }

  static assetTypeIcon(type: AppConstants.AssetFilterType): string {
    if (type === AppConstants.ASSET_TYPE_TRANSPORT) {
      return 'directions_car';
    }
    if (type === AppConstants.ASSET_TYPE_ACCOMMODATION) {
      return 'apartment';
    }
    if (type === AppConstants.ASSET_FILTER_TICKET) {
      return 'qr_code_2';
    }
    return 'shopping_basket';
  }

  static assetTypeClass(type: AppConstants.AssetFilterType): string {
    if (type === AppConstants.ASSET_TYPE_TRANSPORT) {
      return 'asset-filter-transport';
    }
    if (type === AppConstants.ASSET_TYPE_ACCOMMODATION) {
      return 'asset-filter-accommodation';
    }
    if (type === AppConstants.ASSET_TYPE_SUPPLIES) {
      return 'asset-filter-supplies';
    }
    if (type === AppConstants.ASSET_FILTER_TICKET) {
      return 'asset-filter-ticket';
    }
    return 'asset-filter-transport';
  }

  static assetCategoryOptions(type: AppConstants.AssetType): AppConstants.AssetCategory[] {
    return [...(ASSET_DEFAULT_CATEGORY_OPTIONS_BY_TYPE[type] ?? [])];
  }

  static assetCategoryLabel(category: AppConstants.AssetCategory | null | undefined): string {
    return `${category ?? ''}`.trim();
  }

  private static readonly categories = new Map(
    AppConstants.ASSET_TYPES.flatMap(type =>
      ASSET_DEFAULT_CATEGORY_OPTIONS_BY_TYPE[type].map(name => [name.toLowerCase(), { type, name }] as const)
    )
  );

  private static readonly icons: Readonly<Record<string, string>> = {
    Sedan: 'directions_car',
    SUV: 'directions_car',
    Van: 'airport_shuttle',
    Shuttle: 'airport_shuttle',
    Bus: 'directions_bus',
    Truck: 'local_shipping',
    Motorcycle: 'two_wheeler',
    Bicycle: 'pedal_bike',
    Boat: 'directions_boat',
    Flight: 'flight',
    Hotel: 'hotel',
    Apartment: 'apartment',
    House: 'home',
    Room: 'meeting_room',
    Venue: 'stadium',
    Campsite: 'cabin',
    Storage: 'warehouse',
    Workspace: 'business_center',
    Camping: 'forest',
    Cooking: 'restaurant',
    Games: 'sports_esports',
    Audio: 'speaker',
    Sports: 'sports_basketball',
    Safety: 'health_and_safety',
    Decor: 'celebration',
    Tech: 'memory'
  };

  static assetCategoryIcon(
    category: AppConstants.AssetCategory | null | undefined,
    fallbackType: AppConstants.AssetType = AppConstants.ASSET_TYPE_SUPPLIES
  ): string {
    const entry = this.categories.get(this.assetCategoryLabel(category).toLowerCase());
    return entry ? this.icons[entry.name] : this.assetTypeIcon(fallbackType);
  }

  static assetCategoryClass(category: AppConstants.AssetCategory | null | undefined): string {
    const key = this.assetCategoryLabel(category).toLowerCase();
    const entry = this.categories.get(key);
    return entry?.type === AppConstants.ASSET_TYPE_SUPPLIES
      ? `asset-category-${key}`
      : this.assetTypeClass(entry?.type ?? AppConstants.ASSET_TYPE_SUPPLIES);
  }

  static defaultCategory(type: AppConstants.AssetType): AppConstants.AssetCategory {
    return ASSET_DEFAULT_CATEGORY_OPTIONS_BY_TYPE[type]?.[0] ?? '';
  }

  static normalizeCategory(type: AppConstants.AssetType, value: unknown): AppConstants.AssetCategory {
    const name = `${value ?? ''}`.trim();
    const entry = this.categories.get(name.toLowerCase());
    return entry && entry.type === type && entry.name === name ? name : this.defaultCategory(type);
  }
}
