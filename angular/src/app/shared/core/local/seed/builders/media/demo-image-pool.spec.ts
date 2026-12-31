import { demoAssetPlaceholder, demoAssetPlaceholderUrl, demoAssetTemplateIds, demoEventPlaceholder,
  demoEventPlaceholderUrl } from './demo-image-pool';
import catalogue from './demo-image-pool.definitions.json';

describe('Demo image catalogue', () => {
  it('resolves exact slots, template names and unassigned assets in an incomplete catalogue', () => {
    expect(demoAssetTemplateIds(' U1 ')).toEqual(catalogue.assetTemplateIdsByOwner.u1);
    expect(demoAssetTemplateIds('unknown')).toEqual([]);
    expect(demoAssetPlaceholder('custom asset-sup-1').slot).toBeGreaterThan(0);
    expect(demoAssetPlaceholderUrl('new')).toBe(demoAssetPlaceholder('u10-asset-sup-1').imageUrl);
    const [seed] = Object.entries(catalogue.assetSlotBySeed).find(([, slot]) => slot === 2)!;
    const asset = catalogue.assets[2];
    const record = catalogue.assetRecordsBySlot[2];
    try {
      Reflect.deleteProperty(catalogue.assets, '2');
      Reflect.deleteProperty(catalogue.assetRecordsBySlot, '2');
      Object.assign(catalogue.assetSlotsByTemplate, { empty: [] });
      expect(demoAssetPlaceholder('empty').slot).toBe(1);
      expect(demoAssetPlaceholder(seed)).toMatchObject({
        slot: 2, visibility: 'Public', status: 'A', title: catalogue.assets[1].title
      });
    } finally {
      catalogue.assets[2] = asset;
      catalogue.assetRecordsBySlot[2] = record;
      Reflect.deleteProperty(catalogue.assetSlotsByTemplate, 'empty');
    }
  });

  it('preserves the assigned image for an event with a missing description and isolates its topics', () => {
    const seed = 'demo-event-events:u1:e1';
    const original = catalogue.events[2];
    const url = demoEventPlaceholderUrl(seed);
    try {
      Reflect.deleteProperty(catalogue.events, '2');
      const row = demoEventPlaceholder(seed);
      expect(row).toMatchObject({ title: catalogue.events[1].title, slot: 2, imageUrl: url });
      expect(row.topics).not.toBe(catalogue.events[1].topics);
    } finally {
      catalogue.events[2] = original;
    }
    expect(demoEventPlaceholderUrl(' Unmapped ')).toEqual(demoEventPlaceholder('unmapped').imageUrl);
  });
});
