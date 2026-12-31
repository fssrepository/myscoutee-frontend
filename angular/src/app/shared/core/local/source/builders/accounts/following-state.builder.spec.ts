import { describe, expect, it } from 'vitest';
import { isCurrentFollowedEvent, maintainFollowingState } from './following-state.builder';
import type { ActivityEventRecord } from '../../../../contracts/common/activity.interface';
const now = Date.parse('2026-09-22T12:00:00Z');
const event = { id: 'one', status: 'A', creatorUserId: 'organizer', visibility: 'Public',
  startAtIso: '2026-09-22T11:00:00Z', endAtIso: '2026-09-22T13:00:00Z' } as ActivityEventRecord;
describe('followed current events', () => {
  it('includes a running event', () => expect(isCurrentFollowedEvent(event, 'viewer', now)).toBe(true));
  it('expires exactly at its end', () => expect(isCurrentFollowedEvent(event, 'viewer', Date.parse(event.endAtIso))).toBe(false));
  it.each(['DR', 'T', 'D', 'I', 'B', 'UR'])('excludes status %s', status =>
    expect(isCurrentFollowedEvent({ ...event, status } as ActivityEventRecord, 'viewer', now)).toBe(false));
  it('excludes private events and generated tables', () => {
    expect(isCurrentFollowedEvent({ ...event, visibility: 'Invitation only' }, 'viewer', now)).toBe(false);
    expect(isCurrentFollowedEvent({ ...event, generated: true }, 'viewer', now)).toBe(false);
  });
});

describe('Following badge maintenance', () => {
  const organizer = { id: 'organizer' };
  const subscriber = (id: string, organizerIds = ['organizer']) => ({
    id, following: { organizerIds, eventCount: 0, nextExpiryAtIso: null }
  });
  const state = (users: unknown[], events: Record<string, unknown> = {}) => ({
    users: { byId: Object.fromEntries(users.map((u: any) => [u.id, u])) },
    events: { byId: events, ids: Object.keys(events) }
  } as any);
  it('visits the event table only once for a batch of subscribers and counts each event once', () => {
    const users = Array.from({ length: 300 }, (_, i) => subscriber(String(i)));
    const reads = vi.fn(() => 'unrelated');
    const before = state([organizer, ...users]);
    const after = state([organizer, ...users], {
      unrelated: { ...event, get creatorUserId() { return reads(); } },
      first: event, duplicate: { ...event, endAtIso: '2026-09-22T14:00:00Z' },
      other: { ...event, id: 'two', endAtIso: '', startAtIso: '2026-09-22T15:00:00Z' }
    });
    const updated = maintainFollowingState(before, after, now);
    expect(updated.users.byId['0'].following).toMatchObject({ eventCount: 2, nextExpiryAtIso: '2026-09-22T14:00:00.000Z' });
    expect(updated.users.byId['299'].following).toEqual(updated.users.byId['0'].following);
    expect(after.users.byId['0'].following.eventCount).toBe(0);
    expect(reads).toHaveBeenCalledOnce();
  });

  it('responds to blocks, organizer removal and expiry without rewriting unchanged rows', () => {
    const viewer = subscriber('viewer');
    const before = state([viewer, organizer], { one: event });
    expect(maintainFollowingState(before, before, now)).toBe(before);
    const blocked = { ...before, users: state([viewer, { ...organizer, blockedUserIds: ['viewer'] }]).users };
    expect(maintainFollowingState(before, blocked, now).users.byId['viewer'].following?.eventCount).toBe(0);
    const unblocked = maintainFollowingState(blocked, before, now);
    expect(unblocked.users.byId['viewer'].following?.eventCount).toBe(1);
    expect(maintainFollowingState(unblocked, unblocked, now)).toBe(unblocked);
    const expired = maintainFollowingState(unblocked, unblocked, Date.parse(event.endAtIso));
    expect(expired.users.byId['viewer'].following).toEqual(viewer.following);
    const missing = { ...blocked, users: state([viewer]).users };
    expect(maintainFollowingState(blocked, missing, now).users.byId['viewer'].following?.eventCount).toBe(1);
    const unfollow = { ...before, users: state([subscriber('viewer', [])]).users };
    expect(maintainFollowingState(unblocked, unfollow, now).users.byId['viewer'].following?.eventCount).toBe(0);
  });

  it('excludes the owner even when present in imported organizer ids', () => {
    const self = subscriber('organizer');
    const changed = maintainFollowingState(state([self]), state([self], { one: event }), now);
    expect(changed.users.byId['organizer'].following).toEqual(self.following);
  });

  it('uses the game friendship rule for private organizer schedules', () => {
    const events = { ...event, visibility: 'Friends only' } as ActivityEventRecord;
    const visibility = new Set(Array.from({ length: 100 }, (_, id) => isCurrentFollowedEvent(events, String(id), now)));
    expect(visibility).toEqual(new Set([true, false]));
  });
});
