import { AssetDefaultsBuilder as defaults } from './asset-defaults.builder';
import { ASSET_CATEGORY_OPTIONS_BY_TYPE, ASSET_TYPES } from '../../../common/workspace-constants';

describe('Asset categories', () => {
  it.each([
    ['Transport', 'directions_car'],
    ['Accommodation', 'apartment'],
    ['Ticket', 'qr_code_2'],
    ['Supplies', 'shopping_basket']
  ] as const)('resolves %s filter presentation', (type, icon) => {
    expect(defaults.assetTypeLabel(type)).toBe(type);
    expect(defaults.assetTypeIcon(type)).toBe(icon);
    expect(defaults.assetTypeClass(type)).toBe('asset-filter-' + type.toLowerCase());
  });
  it.each(ASSET_TYPES)('keeps %s category choices ordered, exact and independent of caller edits', type => {
    const options = defaults.assetCategoryOptions(type);
    expect(options).toEqual(ASSET_CATEGORY_OPTIONS_BY_TYPE[type]);
    const fallback = options[0];
    for (const category of options) {
      const label = ' ' + category.toUpperCase() + ' ';
      expect(defaults.assetCategoryIcon(label)).toBe(defaults.assetCategoryIcon(category));
      expect(defaults.assetCategoryClass(label)).toBe(
        type === 'Supplies' ? 'asset-category-' + category.toLowerCase() : defaults.assetTypeClass(type)
      );
      expect(defaults.normalizeCategory(type, ' ' + category + ' ')).toBe(category);
      expect(defaults.normalizeCategory(type, category.toLowerCase())).toBe(fallback);
    }
    options.length = 0;
    expect(defaults.normalizeCategory(type, null)).toBe(fallback);
    expect(defaults.defaultCategory(type)).toBe(fallback);
  });
  it('uses the supplied fallback for custom names and handles old data', () => {
    expect(defaults.assetCategoryIcon('Van')).toBe('airport_shuttle');
    expect(defaults.assetCategoryIcon('unknown', 'Accommodation')).toBe('apartment');
    expect(defaults.assetCategoryIcon(null)).toBe('shopping_basket');
    expect(defaults.assetCategoryClass('custom')).toBe('asset-filter-supplies');
    expect(defaults.assetCategoryLabel(undefined)).toBe('');
    expect(defaults.normalizeCategory('Transport', 'Hotel')).toBe('Sedan');
    expect(defaults.assetTypeClass('legacy' as never)).toBe('asset-filter-transport');
    expect(defaults.assetCategoryOptions('legacy' as never)).toEqual([]);
    expect(defaults.defaultCategory('legacy' as never)).toBe('');
  });
});
