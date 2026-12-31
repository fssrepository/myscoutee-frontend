import type { AssetDTO } from '../../../core/contracts';
import { AssetInfoCardConverter as cards } from './asset-info-card.converter';

const van: AssetDTO = {
  id: 'van', type: 'Transport', title: 'Shuttle', subtitle: ' Express ', description: 'Bus',
  city: ' Oslo ', capacityTotal: 4, quantity: 1, imageUrl: '', requests: []
};
const explore = { variant: 'explore', availabilityLabel: '3 left', canBorrow: true, canReportOwner: true } as const;

describe('Asset card presentation', () => {
  it.each([
    ['under review', 'review', 'Under Review'], ['UR', 'review', 'Under Review'],
    ['blocked', 'blocked', 'Blocked User'], ['deleted', 'deleted', 'Deleted User'],
    ['inactive', 'inactive', 'Inactive User'], ['trash', 'deleted', 'Deleted']
  ])('keeps badge and surface consistent for %s', (status, tone, label) => {
    expect(cards.convert({ ...van, status })).toMatchObject({
      surfaceTone: tone, mediaEnd: { tone, label, ariaLabel: label, interactive: false }
    });
  });

  it('keeps moderation distinct from the lifecycle of the owner', () => {
    expect(cards.convert({ ...van, status: 'B', moderationStatus: 'rejected' })).toMatchObject({
      surfaceTone: 'default', mediaEnd: { tone: 'purple', label: 'moderation.status.rejected' }
    });
    expect(cards.convert({ ...van, status: 'UR', moderationStatus: 'blocked' })).toMatchObject({
      surfaceTone: 'review', mediaEnd: { tone: 'danger', label: 'moderation.status.blocked' }
    });
  });

  it('uses the supplied totals without deriving counters from the request list', () => {
    const [empty, supplied] = cards.convertList([van, {
      ...van, type: 'Supplies', ownerUserId: 'owner', status: 'active',
      metrics: { allItems: 7, activeItems: 4.7, assignedItems: 1, borrowedItems: 3, pendingItems: 2 }
    }]);
    expect(empty).toMatchObject({
      id: 'asset:van', groupLabel: null, surfaceTone: 'default', mediaStart: null,
      mediaEnd: { tone: 'default', label: '0', pendingCount: 0 },
      menuActions: ['assetAvailability', 'editAsset', 'delete']
    });
    expect(empty.metaRows![0]).toContain('Express · Oslo');
    expect(supplied.mediaEnd).toMatchObject({
      actionId: 'assetAvailability', tone: 'warm', label: '4', pendingCount: 2,
      ariaLabel: '4 active items, 2 pending items'
    });
  });

  it('adds map and source actions once and removes the retired share menu actions', () => {
    const room = { ...van, type: 'Accommodation' as const, subtitle: '', locationLabel: 'Park',
      sourceLink: 'https://example.org', menuActions: ['share', 'shareAsset', ' edit ', ' ', null!] };
    const info = cards.convert(room, { fallbackSubtitle: 'Room', fallbackImageUrl: 'room.jpg', groupLabel: 'Home' });
    expect(info.metaRows![0]).toContain('Room · Oslo');
    expect(info.groupLabel).toBe('Home');
    expect(info.mediaStart).toMatchObject({ icon: 'location_on', interactive: true });
    expect(info.menuActions).toEqual(['externalInfo', 'assetAvailability', 'edit']);
    const actions = ['assetAvailability', 'externalInfo'];
    expect(cards.convert({ ...room, menuActions: actions }).menuActions).toEqual(actions);
  });

  it('replaces management with the basket toggle while assigning an asset', () => {
    for (const selected of [false, true]) {
      const row = cards.convert(van, { selectMode: true, selected, selectDisabled: selected });
      expect(row.menuActions).toEqual([]);
      expect(row.mediaEnd).toMatchObject({ actionId: 'toggleSelection', selected, disabled: selected,
        ariaLabel: selected ? 'asset.basket.remove.aria' : 'asset.basket.add.aria', tone: selected ? 'selected' : 'default' });
    }
  });

  it('keeps owner access and borrowing separate for public and restricted assets', () => {
    const row = cards.convert(van, { ...explore, canBorrow: false, canReportOwner: false });
    expect(row).toMatchObject({
      id: 'asset-explore:van', leadingIcon: { icon: 'public', tone: 'public' }, detailRows: ['Unknown owner · Public'],
      mediaStart: { interactive: false, ariaLabel: null }, mediaEnd: { interactive: false, disabled: true, tone: 'inactive' },
      footerChips: [{ label: 'Free borrow' }, { label: 'No policy' }], menuActions: ['viewAsset', 'contactOwner']
    });
    const friends = cards.convert({ ...van, status: 'A', ownerUserId: 'sam', ownerName: 'Sam Doe', category: 'Bus',
      visibility: 'Friends only', policyCount: 1, priceLabel: '5 EUR' }, { ...explore, groupLabel: 'Sat' });
    expect(friends).toMatchObject({
      groupLabel: 'Sat', leadingIcon: { icon: 'groups', tone: 'friends' },
      mediaStart: { ariaLabel: 'View Sam Doe profile', leadingAccessory: { label: 'SD' } },
      mediaEnd: { interactive: true, tone: 'default', ariaLabel: 'asset.borrow.action' },
      footerChips: [{ label: '5 EUR' }, { label: '1 policy' }],
      menuActions: ['viewAsset', 'borrowAsset', 'contactOwner', 'reportOwner']
    });
    expect(cards.convert({ ...van, ownerUserId: 'sam', visibility: 'Invitation only', policyCount: 2 }, explore))
      .toMatchObject({ leadingIcon: { icon: 'mail_lock', tone: 'invitation' },
        mediaStart: { ariaLabel: 'View asset owner profile' }, footerChips: [{ label: 'Free borrow' }, { label: '2 policies' }] });
  });
});
