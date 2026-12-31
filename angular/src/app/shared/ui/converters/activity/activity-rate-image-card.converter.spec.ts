import { UserDto } from '../../../core/contracts/accounts/workspace-user.interface';
import type { ActivityRateDTO } from '../../../core/contracts/common/activity.interface';
import { ActivityRatePairCardConverter, ActivityRateSingleCardConverter } from './activity-rate-card.converter';
import { ActivityRateImageCardConverter as Cards } from './activity-rate-image-card.converter';

const rate: ActivityRateDTO = {
  id: 'r', userId: '1', secondaryUserId: '2', mode: 'pair', direction: 'given',
  eventName: 'Hike', happenedAt: '2026-03-04T10:00:00Z', scoreGiven: 6, scoreReceived: 7
};
const display = { badge: { label: 'Rate' }, displayedDirection: 'given' as const, activeUserGender: 'man' as const };
function person(id: string, name = 'Person ' + id) {
  return Object.assign(new UserDto(), {
    id, name, gender: id === '2' ? 'man' : 'woman', age: 30, city: 'Rome', images: [' ', ' photo-' + id + ' ']
  });
}

describe('Activity rate cards', () => {
  it('shares a single directory across a page, preserving the first profile and both ordered slots', () => {
    const users = Array.from({ length: 300 }, (_, i) => person(String(i)));
    const read = vi.fn(() => '0');
    Object.defineProperty(users[0], 'id', { get: read });
    const rows = Cards.convertList(Array.from({ length: 300 }, (_, i) => ({
      ...rate, id: String(i), userId: ' 299 ', distanceMetersExact: 1590.7
    })), { ratedUsers: [...users, person(' 299 ', 'Later'), person(' ')] });
    expect(read).toHaveBeenCalledTimes(2);
    expect(rows[299].availableUsers).toBe(rows[0].availableUsers);
    expect(rows[299].availableUsers).toHaveLength(300);
    expect(rows[299].title).toBe('Person 299');
    expect(rows[299].pairUsers?.map(user => user.id)).toEqual(['299', '2']);
    const pair = ActivityRatePairCardConverter.convert(rows[299], display);
    expect(pair.slots[0]).toMatchObject({ label: 'Person A', profileView: { userId: '299' } });
    expect(pair.slots[0].slides[0]).toMatchObject({ imageUrl: 'photo-299', secondaryLine: 'Rome - 1.6 km' });
    expect(pair.slots[1]).toMatchObject({ label: 'Person B', profileView: { userId: '2' } });
    expect(Cards.convert(rate, { ratedUsers: [person('1', 'Next page')] }).title).toBe('Next page');
    expect(Cards.convertList([], {})).toEqual([]);
  });

  it('uses the common friend for received pairs and the primary profile for the single card', () => {
    const row = Cards.convert({
      ...rate, direction: 'received', socialContext: 'separated-friends', bridgeUserId: '2', bridgeCount: 3
    }, { ratedUsers: [person('1'), person('2')] });
    expect(row.pairSlots).toEqual([]);
    const card = ActivityRateSingleCardConverter.convert(row, { ...display, displayedDirection: 'received' });
    expect(card.contextBadge).toMatchObject({
      counterLabel: '+2', title: 'Shown via Person 2 and 2 more', imageUrl: 'photo-2',
      profileView: { userId: '2' }
    });
    expect(card.profileView?.userId).toBe('1');
  });

  it('handles missing and blank profiles, absent photos and placeholder pair labels', () => {
    const missing = Cards.convert({ ...rate, secondaryUserId: undefined, scoreGiven: NaN, scoreReceived: NaN,
      happenedAt: '', socialContext: 'friends-in-common', ratingDomain: 'campaign' }, {});
    expect(missing).toMatchObject({ title: '1', primaryUser: null, sortScore: 5, scoreGiven: null,
      scoreReceived: null, happenedOnLabel: 'Activity date', ratingDomain: undefined });
    expect(missing.pairSlots?.map(slot => slot.label)).toEqual(['Person', 'Common friend']);
    const pair = ActivityRatePairCardConverter.convert(missing, display);
    expect(pair.slots[1].profileView).toBeNull();
    const mutual = Cards.convert({ ...rate, direction: 'mutual', socialContext: 'separated-friends' }, {});
    expect(mutual.sortScore).toBe(13);
    expect(mutual.pairSlots?.map(slot => slot.label)).toEqual(['Friend A', 'Friend B']);
    const met = { ...rate, direction: 'met', mode: 'individual', socialContext: 'friends-in-common' } as const;
    expect(Cards.convert(met, {}).contextBadge).toBeNull();
    const known = Cards.convert({ ...met, bridgeUserId: '1' }, { ratedUsers: [{ ...person('1'), images: [] }] });
    expect(known.singleImageUrls!.length).toBeLessThanOrEqual(2);
    expect(known.contextBadge).toMatchObject({ title: 'Shown via Person 1', imageUrl: null, counterLabel: null });
  });

  it('renders incomplete rows restored from earlier caches and skips blank image values', () => {
    const row = Cards.convert({
      ...rate, mode: 'individual', socialContext: 'friends-in-common', bridgeUserId: '1', happenedAt: null!
    }, { ratedUsers: [{ ...person('1'), images: [null!, ' friend '] }] });
    expect(row.dateIso).toBe('');
    expect(row.contextBadge?.imageUrl).toBe('friend');
    expect(row.singleImageUrls?.[0]).toBe('friend');
    const anonymous = Cards.convert({ ...rate, userId: undefined! }, {});
    expect(anonymous.primaryUser).toBeNull();
    expect(Cards.convert({ ...rate, userId: '' }, {}).singleImageUrls).toEqual(anonymous.singleImageUrls);

    const legacy = { ...display, displayedDirection: undefined! };
    const single = ActivityRateSingleCardConverter.convert({
      ...row, primaryUser: { id: 'alice', name: 'Alice', age: 30, city: 'Rome', gender: 'woman' },
      eventName: undefined, happenedOnLabel: undefined, stackClasses: [], contextBadge: null,
      direction: 'met', displayedDirection: undefined, distanceMetersExact: undefined,
      pairUsers: undefined, singleImageUrls: undefined
    }, legacy);
    expect(single.profileView?.userId).toBe('alice');
    expect(single.stackClasses).toContain('activities-rate-profile-stack-single');
    expect(single.contextBadge).toBeNull();

    const pair = ActivityRatePairCardConverter.convert({
      ...anonymous, stackClasses: [], singleImageUrls: [null!, ' '], displayedDirection: 'mutual',
      pairSlots: anonymous.pairSlots!.map((slot, i) => ({
        ...slot, profileView: undefined, slides: [{ ...slot.slides[0], imageUrl: i ? 'photo' : null! }]
      }))
    }, legacy);
    expect(pair.stackClasses).toContain('activities-rate-profile-stack-mutual');
    expect(pair.slots[1].slides[0].imageUrl).toBe('photo');
    expect(pair.slots[1].profileView).toBeNull();
  });
});
