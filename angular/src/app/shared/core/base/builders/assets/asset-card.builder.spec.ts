import { AssetDetailDto, AssetDto } from '../../../contracts/assets/asset.interface';
import { AssetCardBuilder } from './asset-card.builder';

describe('Legacy asset image host classification', () => {
  it.each(['https://loremflickr.com/800/600', 'http://www.loremflickr.com/800/600'])('removes images from the actual legacy service: %s', value => {
    expect(AssetCardBuilder.normalizeAssetLink(value)).toBe('');
  });
  it.each(['https://loremflickr.com.evil.test/image', 'https://evil.test/loremflickr.com/image', 'https://evil.test/image?ref=loremflickr.com/', 'https://loremflickr.com@evil.test/image'])('preserves unrelated image URLs: %s', value => {
    expect(AssetCardBuilder.normalizeAssetLink(value)).toBe(value);
  });
});

describe('Initial asset policy selection', () => {
  it('only toggles optional choices and checks required policies against trimmed selections', () => {
    const card = { policies: [{ id: ' terms ' }, { id: null, required: false }, { id: ' extra ', required: false }] } as any;
    const accepted = [' terms ', 'terms', ''];
    const extra = AssetCardBuilder.toggleOptionalAssetPolicy(card, ' extra ', accepted)!;
    expect(extra).toEqual(['terms', 'extra']);
    expect(AssetCardBuilder.toggleOptionalAssetPolicy(card, 'extra', extra)).toEqual(['terms']);
    expect(AssetCardBuilder.toggleOptionalAssetPolicy(card, 'terms', accepted)).toBeNull();
    expect(AssetCardBuilder.toggleOptionalAssetPolicy(card, null as any, accepted)).toBeNull();
    expect(AssetCardBuilder.toggleOptionalAssetPolicy(null, 'extra', accepted)).toBeNull();
    expect(AssetCardBuilder.hasRequiredAssetPolicies(card, accepted)).toBe(true);
    expect(AssetCardBuilder.hasRequiredAssetPolicies(card, ['extra'])).toBe(false);
    expect(AssetCardBuilder.hasRequiredAssetPolicies({ policies: [{}] } as any, [''])).toBe(false);
    expect(AssetCardBuilder.hasRequiredAssetPolicies({ ...card, policiesEnabled: false }, [])).toBe(true);
  });

  it('keeps required policies first, then valid saved choices without stale or duplicate ids', () => {
    const card = { policies: [{ id: ' optional ', required: false }, { id: 'first' }, { id: ' second ' },
      { id: '' }, { id: null }, { id: 'last', required: false }] } as any;
    expect(AssetCardBuilder.initialAssetPolicyIds(card)).toEqual(['first', 'second']);
    expect(AssetCardBuilder.initialAssetPolicyIds(card, [' last ', 'gone', 'first ', 'optional', 'last', null as any]))
      .toEqual(['first', 'second', 'last', 'optional']);
    expect(AssetCardBuilder.initialAssetPolicyIds({ ...card, policiesEnabled: false }, ['last'])).toEqual([]);
    expect(AssetCardBuilder.initialAssetPolicyIds({ policiesEnabled: true } as any)).toEqual([]);
  });
});

describe('Asset assignment settings', () => {
  it('uses the owner route when supplied, caps saved bounds and keeps the previous editor and override', () => {
    const source = { type: 'Transport' as const, capacityTotal: 4 };
    const previous = { capacityMin: 5, capacityMax: 7, quantity: 3, routes: ['A', ' A ', '', 'B'],
      routeEnabled: false, addedByUserId: 'owner' };
    const settings = AssetCardBuilder.assignedAssetSettings(source, previous, 'viewer');
    expect(settings).toEqual({ ...previous, capacityMin: 4, capacityMax: 4, routes: ['A', 'B'] });
    expect(AssetCardBuilder.assignedAssetSettings(source, previous, 'viewer', ['Depot']).routes).toEqual(['Depot']);
    expect(previous.routes).toHaveLength(4);
    expect(AssetCardBuilder.assignedAssetSettings({ type: 'Supplies', capacityTotal: 12 }, undefined, 'viewer'))
      .toEqual({ capacityMin: 0, capacityMax: 12, quantity: 1, addedByUserId: 'viewer', routeEnabled: false, routes: [] });
  });
});

describe('Runtime asset quantities', () => {
  it('uses the previous quantity for invalid input and caps it at the current stock', () => {
    expect(AssetCardBuilder.runtimeQuantity('4.9', 7)).toBe(4);
    expect(AssetCardBuilder.runtimeQuantity(9, 3.9)).toBe(3);
    expect(AssetCardBuilder.runtimeQuantity(0, 3, 5)).toBe(3);
    expect(AssetCardBuilder.runtimeQuantity(null, 5, 2)).toBe(2);
    expect(AssetCardBuilder.runtimeQuantity(Infinity, 3, -1)).toBe(1);
    expect(AssetCardBuilder.runtimeQuantity(5, NaN)).toBe(1);
  });
});

describe('Asset card prices', () => {
  it('uses the supplied currency and keeps an existing display label', () => {
    const pricing = { enabled: true, currency: 'HUF', basePrice: 10.25 };
    expect(AssetCardBuilder.assetPriceLabel({ pricing })).toMatch(/^HUF 10[.,]25$/);
    expect(AssetCardBuilder.assetPriceLabel({ pricing, priceLabel: 'Already formatted' })).toBe('Already formatted');
    expect(AssetCardBuilder.assetPriceLabel({ pricing: { ...pricing, basePrice: 0 } })).toBe('Free borrow');
    expect(AssetCardBuilder.assetPriceLabel({ pricing: null })).toBeUndefined();
  });
});

describe('Asset card conversion and editing', () => {
  const builder = AssetCardBuilder;
  const van = Object.assign(new AssetDto(), { id: 'van', title: 'Van', city: 'Oslo', capacityTotal: 4, quantity: 0 });
  const room = Object.assign(new AssetDetailDto(), { id: 'room', type: 'Accommodation' as const,
    title: 'Room', details: 'Beds', city: 'Oslo', routes: [' ', ' Park ', 'Station'] });

  it('keeps normalized heading, owner and request identities independent of the source', () => {
    expect(builder.normalizeHeading(null)).toBeNull();
    expect(builder.normalizeHeading({ id: 'a', type: 'bad' } as any)).toBeNull();
    expect(builder.normalizeHeading({ id: ' water ', type: 'Supplies' } as any))
      .toMatchObject({ id: 'water', title: '', capacityTotal: 1, quantity: 1 });
    expect(builder.normalizeHeading(van)).toMatchObject({ title: 'Van', capacityTotal: 4, quantity: 0 });
    expect(builder.normalizeOwnership(null)).toEqual({ ownerUserId: undefined, ownerName: undefined,
      ownerAvatarUrl: null, ownerReleasedAtIso: null, menuActions: [] });
    expect(builder.normalizeOwnership({ ...van, ownerUserId: ' a ', ownerName: ' Ana ', ownerAvatarUrl: ' img ',
      ownerReleasedAtIso: ' now ', menuActions: [' accept ', '', null as any] })).toEqual({
      ownerUserId: 'a', ownerName: 'Ana', ownerAvatarUrl: 'img', ownerReleasedAtIso: 'now', menuActions: ['accept']
    });
    const first = { id: ' r ', userId: ' guest ', name: ' Ana ', initials: ' A ', gender: 'woman',
      status: 'accepted', requestKind: 'invite', note: ' Note ', menuActions: [null, ' edit '], requestedAtIso: ' now ' } as any;
    expect(builder.normalizeRequestIdentity(first)).toMatchObject({ id: 'r', userId: 'guest', initials: 'A', name: 'Ana',
      gender: 'woman', status: 'accepted', requestKind: 'invite', requestedAtIso: 'now', menuActions: ['edit'] });
    expect(builder.normalizeRequestIdentity({ requestKind: 'manual' } as any)).toMatchObject({ requestKind: 'manual' });
    expect(builder.normalizeRequestIdentity({} as any)).toMatchObject({ requestKind: 'borrow', status: 'pending', menuActions: [] });
    expect(builder.cloneRequest({} as any).menuActions).toEqual([]);
    expect(builder.cloneRequest(first).menuActions).not.toBe(first.menuActions);
  });

  it('projects only valid policy, route and topic entries from sparse details', () => {
    expect(builder.normalizeDetailBody(null)).toMatchObject({ details: '', routes: [], topics: [], policies: [] });
    const detail = builder.normalizeDetailBody({ ...room, imageUrl: ' img ', sourceLink: ' link ',
      routes: [' A ', null], topics: [' hike ', null], policies: [null, { id: ' p ', title: 'Terms' },
        { title: 'Title' }, { description: 'With details', required: false }] } as any);
    expect(detail).toMatchObject({ imageUrl: 'img', sourceLink: 'link', routes: ['A'], topics: ['hike'], policies: [
      { id: 'p', required: true }, { title: 'Title' }, { description: 'With details', required: false }
    ] });
    expect(builder.assetPolicyCount(van)).toBe(0);
    expect(builder.assetPolicyCount({ ...van, policyCount: 2 })).toBe(2);
    expect(builder.assetPolicyCount({ ...room, policiesEnabled: true })).toBe(0);
    expect(builder.assetPolicyCount({ ...van, policiesEnabled: true, policyCount: NaN })).toBe(0);
    expect(builder.assetPolicyCount({ ...room, policies: detail.policies })).toBe(3);
  });

  it('keeps fallback bookings and menu actions independent from both card formats', () => {
    const form = builder.buildEmptyAssetForm('Transport');
    const card = { ...form, id: 'v', ownerAvatarUrl: 'bob.png', topics: ['travel'], menuActions: ['edit'],
      policies: [{ id: 't', title: 'Terms', required: true, description: '' }],
      requests: [{ id: 'bob', booking: { acceptedPolicyIds: ['t'] } } as any] };
    const detail = builder.resourceDetail(card);
    expect(detail.menuActions).not.toBe(card.menuActions);
    expect(detail.pricing).not.toBe(card.pricing);
    expect(detail.policies![0]).not.toBe(card.policies[0]);
    expect(builder.resourceDetail(van)).toMatchObject({ topics: [], policies: [], ownerAvatarUrl: null });
    const copy = builder.cloneFallbackCards({ Transport: [card], Supplies: [] });
    expect(copy.Transport![0].requests[0].booking.acceptedPolicyIds).not.toBe(card.requests[0].booking.acceptedPolicyIds);
    expect(copy.Transport![0].pricing).not.toBe(card.pricing);
    expect(copy.Supplies).toBeUndefined();
    expect(builder.cloneFallbackCards()).toEqual({});
    expect(builder.cloneResourceCard(van)).toMatchObject({ routes: [] });
    expect(builder.cloneCards([van, room])).toMatchObject([{ id: 'van' }, { id: 'room', description: 'Beds' }]);
    expect(builder.cloneCard(van)).not.toBe(van);
  });

  it('uses the first accommodation address for the map and save payload', () => {
    expect(builder.assetLocationLabel(room, 'Accommodation')).toBe('Park');
    expect(builder.assetLocationLabel({ ...room, routes: [] }, 'Accommodation')).toBe('Oslo');
    expect(builder.assetLocationLabel({ ...van, locationLabel: ' Depot ' }, 'Transport')).toBe('Depot');
    expect(builder.assetLocationLabel(van, 'Transport')).toBe('Oslo');
    expect(builder.assetLocationLabel({} as any, 'Accommodation')).toBe('');
    expect(builder.primaryLocation(van)).toBe('');
    expect(builder.canOpenMap(van)).toBe(false);
    const card = builder.cloneCard(room);
    expect(builder.canOpenMap(card)).toBe(true);
    expect(builder.primaryLocation({ ...card, locationLabel: ' ' })).toBe('Oslo');
    const form = builder.buildAssetFormFromCard({ ...room, topics: ['rest'], policies: [
      { id: 'terms', title: 'Terms', description: 'Here', required: true }] });
    expect(builder.buildAssetSavePayload(form)).toMatchObject({ city: 'Park', routes: ['Park'], policiesEnabled: true });
    expect(builder.buildAssetSavePayload({ ...form, routes: [] }).city).toBe('');
    expect(builder.buildAssetFormFromCard({ ...van, sourceLink: undefined })).toMatchObject({
      details: van.description, sourceLink: ''
    });
    expect(builder.buildAssetFormFromCard({ ...room, details: undefined } as any).details).toBe('');
  });

  it('distinguishes editor defaults from stored zero inventory and supply capacity', () => {
    const supplies = builder.buildEmptyAssetForm('Supplies');
    expect(supplies).toMatchObject({ capacityTotal: 6, quantity: 6 });
    expect(builder.buildAssetSavePayload({ ...supplies, capacityTotal: 0, topics: undefined,
      pricing: undefined, policies: undefined }, 'cover')).toMatchObject({ capacityTotal: 6, imageUrl: 'cover', topics: [] });
    expect(builder.capacityLabel(van)).toBe('4');
    expect(builder.quantityLabel(van)).toBe('1');
    expect(builder.storedQuantityValue(van)).toBe(0);
    expect(builder.normalizeQuantity('Transport', 3.8)).toBe(3);
    expect(builder.normalizeQuantity('Supplies', 0, 7)).toBe(7);
    expect(builder.normalizeQuantity('Supplies', 0)).toBe(1);
    expect(builder.activeAssetTypeFromFilter('Ticket')).toBe('Transport');
    expect(builder.activeAssetTypeFromFilter('Supplies')).toBe('Supplies');
    expect(builder.activeAssetTypeFromFilter('Accommodation')).toBe('Accommodation');
    expect(builder.visibilityFromCard({ visibility: 'Invitation only' })).toBe('Invitation only');
    expect(builder.visibilityFromCard({ visibility: 'Friends only' })).toBe('Friends only');
    expect(builder.visibilityFromCard({})).toBe('Public');
  });

  it('keeps window identifiers and requires both endpoints', () => {
    const window = { eventId: ' trip ', subEventId: ' hike ', startAtIso: ' a ', endAtIso: ' b ' };
    expect(builder.normalizeBorrowWindow(window)).toEqual({ eventId: 'trip', subEventId: 'hike', startAtIso: 'a', endAtIso: 'b' });
    expect(builder.normalizeBorrowWindow(null)).toBeNull();
    expect(builder.normalizeBorrowWindow({ ...window, endAtIso: ' ' })).toBeNull();
  });

  it('keeps map links out of the media field and preserves valid images', () => {
    expect(builder.isGoogleMapsLikeLink(' ')).toBe(false);
    expect(builder.normalizeAssetLink('https://google.com/maps/test', 'img')).toBe('img');
    expect(builder.normalizeAssetLink('https://maps.google.hu/test')).toBe('');
    expect(builder.normalizeAssetLink('https://goo.gl/maps/abc')).toBe('');
    expect(builder.normalizeAssetLink(undefined, null)).toBe('');
    expect(builder.normalizeAssetLink(' relative.png ')).toBe('relative.png');
    expect(builder.normalizeAssetLink('ftp://loremflickr.com/photo')).toBe('ftp://loremflickr.com/photo');
    expect(builder.normalizeAssetMedia(van).imageUrl).toBe('');
    expect(builder.normalizeAssetMediaCards([van])[0].imageUrl).toBe('');
    expect(builder.normalizeAssetMediaCards([van], { fallbackImageUrl: item => item.id })[0].imageUrl).toBe('van');
  });

  it('normalizes known lifecycle names and retains unrecognized codes', () => {
    expect(['active', 'under-review', 'under review', 'blocked', 'deleted', 'inactive', 'trashed', 'trash', ' X ', null]
      .map(value => builder.normalizeAssetStatus(value))).toEqual(['A', 'UR', 'UR', 'B', 'D', 'I', 'T', 'T', 'X', 'A']);
    expect(builder.restoredAssetStatus(van)).toBe('A');
  });
});
