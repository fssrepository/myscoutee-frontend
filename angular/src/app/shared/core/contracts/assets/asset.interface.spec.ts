import { AssetDetailDto, AssetDto, type AssetDTO, type AssetMemberRequestDTO } from './asset.interface';

const request: AssetMemberRequestDTO = {
  id: 'guest', userId: 'ana', name: 'Ana', initials: 'A', gender: 'woman', status: 'pending', note: 'Seat',
  requestKind: 'borrow', requestedAtIso: '2030-07-14', menuActions: ['remove'],
  booking: {
    eventId: 'trip', eventTitle: 'Trip', subEventId: 'stage', subEventTitle: 'Hike', slotKey: 's', slotLabel: 'Morning',
    startAtIso: 'start', endAtIso: 'end', quantity: 1, totalAmount: 10, currency: 'EUR', previousTotalAmount: 8,
    paymentSessionId: 'pay', inventoryApplied: true, acceptedPolicyIds: ['terms'], timeframe: '10-11'
  }
};

describe('Asset snapshots', () => {
  it('isolates nested request actions, policies and the borrow window from the original detail', () => {
    const original = Object.assign(new AssetDetailDto(), {
      id: 'van', requests: [request], routes: ['A', 'B'], topics: ['outdoors'], menuActions: ['edit'],
      policies: [{ id: 'terms', title: 'Terms', description: 'Read', required: true }],
      pricing: { enabled: true }, borrowWindow: { eventId: 'trip', subEventId: 'stage', startAtIso: 'a', endAtIso: 'b' }
    });
    const copy = new AssetDetailDto(original);
    const card = copy.toAssetDTO();
    expect(card).toMatchObject({ policyCount: 1, policiesEnabled: true });
    copy.policies![0].title = 'Changed';
    copy.borrowWindow!.startAtIso = 'c';
    copy.requests[0].menuActions!.pop();
    copy.requests[0].booking!.acceptedPolicyIds!.push('extra');
    expect(card.requests).toEqual([request]);
    expect(original.requests[0].menuActions).toEqual(['remove']);
    expect(original.requests[0].booking?.acceptedPolicyIds).toEqual(['terms']);
    expect(original.policies[0].title).toBe('Terms');
    expect(original.borrowWindow.startAtIso).toBe('a');
    expect(new AssetDetailDto(new AssetDetailDto()).toAssetDTO().policiesEnabled).toBe(false);
  });

  it('preserves city and blank source defaults on sparse catalog entries', () => {
    const raw: AssetDTO = { ...new AssetDto(), city: 'Oslo' };
    delete raw.locationLabel;
    delete raw.sourceLink;
    const card = new AssetDto(raw);
    expect(card).toMatchObject({ locationLabel: 'Oslo', sourceLink: '' });
    expect(card.equals({ ...raw, locationLabel: 'Oslo' })).toBe(true);
    expect(card.equals({ ...card })).toBe(true);
    const sparse = { ...card, requests: undefined } as unknown as AssetDto;
    expect(card.equals(sparse)).toBe(true);
    expect(AssetDto.clone(sparse).requests).toEqual([]);
    expect(new AssetDetailDto({ ...new AssetDetailDto(), requests: sparse.requests }).requests).toEqual([]);
    const legacy = Object.assign(new AssetDto(), sparse);
    expect(legacy.equals(card)).toBe(true);
  });

  it('uses the first nonempty accommodation route, then falls back to the city', () => {
    const room = Object.assign(new AssetDetailDto(), { type: 'Accommodation' as const, city: 'Oslo' });
    expect(room.toAssetDTO().locationLabel).toBe('Oslo');
    room.routes = [' ', ' Park ', 'Station'];
    expect(room.toAssetDTO().locationLabel).toBe('Park');
    expect(AssetDto.clone({ ...room, policiesEnabled: true }).policyCount).toBe(0);
    expect(AssetDto.clone({ ...new AssetDto(), policyCount: 2 }).policiesEnabled).toBe(true);
    expect(AssetDto.clone({ ...new AssetDto(), policyCount: 0 }).policiesEnabled).toBe(false);
  });

  it('compares both minimal and fully populated snapshots without recopying their requests', () => {
    const empty = new AssetDto();
    const card = Object.assign(new AssetDto(), {
      id: 'van', category: 'Car', sourceLink: 'link', locationLabel: 'Park', priceLabel: '€10', visibility: 'Public' as const,
      status: 'A', moderationStatus: 'approved', ownerUserId: 'owner', ownerName: 'Owner', ownerAvatarUrl: 'url',
      ownerReleasedAtIso: 'date', menuActions: ['edit'], policiesEnabled: true, policyCount: 1,
      requests: [request, { id: 'r' } as AssetMemberRequestDTO, { id: 's', booking: {} } as AssetMemberRequestDTO],
      metrics: { allItems: 3, activeItems: 1, assignedItems: 2, borrowedItems: 1, pendingItems: 2 }
    });
    expect(AssetDto.equals(null, null)).toBe(true);
    expect(AssetDto.equals(empty, null)).toBe(false);
    expect(AssetDto.equals(undefined, empty)).toBe(false);
    expect(empty.equals(undefined)).toBe(false);
    expect(AssetDto.equals(empty, new AssetDto())).toBe(true);
    expect(AssetDto.equals({ ...card }, card)).toBe(true);
    const cards = [card, empty];
    const copies = AssetDto.cloneList(cards);
    const clone = vi.spyOn(AssetDto, 'cloneRequest');
    try {
      expect(AssetDto.listEquals(cards, copies)).toBe(true);
      expect(AssetDto.listEquals(cards, cards)).toBe(true);
      expect(AssetDto.listEquals(cards, [])).toBe(false);
      expect(clone).not.toHaveBeenCalled();
      copies[0].metrics!.pendingItems++;
      expect(AssetDto.listEquals(cards, copies)).toBe(false);
    } finally {
      clone.mockRestore();
    }
    expect(AssetDto.cloneMetrics({ ...card.metrics, activeItems: NaN, pendingItems: -1 }))
      .toMatchObject({ activeItems: 0, pendingItems: 0 });
  });

  it.each([
    { menuActions: ['accept'] }, { booking: { inventoryApplied: false } }, { booking: { acceptedPolicyIds: ['extra'] } },
    { booking: { paymentSessionId: 'new' } }, { booking: { currency: 'USD' } }, { booking: { previousTotalAmount: 9 } },
    { booking: { startAtIso: 'later' } }, { booking: { endAtIso: 'earlier' } }, { booking: { slotLabel: 'evening' } },
    { booking: { eventTitle: 'New trip' } }, { booking: { subEventTitle: 'New hike' } }
  ])('publishes a changed request even if member status is unchanged %#', edit => {
    const card = Object.assign(new AssetDto(), { requests: [request] });
    const copy = AssetDto.clone(card);
    copy.requests[0] = { ...request, ...edit, booking: { ...request.booking, ...edit.booking } };
    expect(AssetDto.equals(card, copy)).toBe(false);
  });
});
