import { SeedEventBuilder } from './event-seed.builder';
import type { UserDto } from '../../../../contracts/accounts/workspace-user.interface';

describe('SeedEventBuilder', () => {
  it('keeps the active profile first and selects distinct members deterministically', () => {
    const members = SeedEventBuilder.seededEventMemberIds;
    const users = ['a', 'b', 'c', 'd'].map(id => ({ id } as UserDto));
    expect(members('id', 3, users, ' ')).toEqual([]);
    expect(members('id', 3, [], ' a ')).toEqual(['a']);
    const all = members('id', 4, users, 'a');
    expect(all[0]).toBe('a');
    expect([...all].sort()).toEqual(['a', 'b', 'c', 'd']);
    expect(members('id', 4, users, 'a')).toEqual(all);
    expect(members('id', 5, [...users, { id: 'e' } as UserDto], 'a').sort()).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('uses the four-hour fallback for invalid or reversed dates and respects the event capacity', () => {
    const source = { id: 'x', title: 'Group', subtitle: 'Activity' };
    const build = (start: string, end: string, capacity = 18) =>
      SeedEventBuilder.buildSeededSubEventDefinitionsForEvent(source, start, end, capacity);
    const start = '2026-03-05T05:10:00';
    const defaults = build(start, '2026-03-05T09:10:00');
    expect(build('bad', 'bad')).toEqual(defaults);
    expect(build(start, '')).toEqual(defaults);
    expect(build(start, '2026-03-05T04:10:00')).toEqual(defaults);
    expect(build(start, '', 30)).not.toEqual(defaults);
  });
});
