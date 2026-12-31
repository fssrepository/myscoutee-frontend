import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ActivityInviteCandidatesQuery } from '../../../../contracts/common/activity.interface';
import { RouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/route-delay.service';
import { LocalActivityInviteCandidatesService } from '../../services/events/activity-invite-candidates.service';
import { WorkspaceUsersMapper } from '../../mappers';
import { LocalActivityInviteCandidatesRepository } from './activity-invite-candidates.repository';
import { WorkspaceChatsRepository } from '../chat/workspace-chats.repository';
import { WorkspaceContactsRepository } from '../accounts/workspace-contacts.repository';
import { LocalActivityMembersRepository } from './activity-members.repository';
import { LocalRatesRepository } from '../affinity/rates.repository';
import { WorkspaceUsersRepository } from '../accounts/workspace-users.repository';

const now = '2026-03-03T00:00:00Z';
const old = '2026-01-03T00:00:00Z';
const member = (userId: string, status = 'accepted', overrides = {}) => ({
  userId,
  status,
  actionAtIso: old,
  ...overrides
});
const rate = (userId: string, scoreGiven = 0, scoreReceived = 0, overrides = {}) => ({
  id: userId,
  userId,
  scoreGiven,
  scoreReceived,
  happenedAt: old,
  ...overrides
});
const user = (id: string) => ({
  id,
  name: id,
  initials: id,
  images: [],
  languages: [],
  activities: {},
  workspaceGroupId: 'space',
  blockedUserIds: id === 'blocked' ? ['me'] : []
});
function setup() {
  const page = vi.fn().mockReturnValue([]);
  const members = vi.fn().mockReturnValue([]);
  const conflict = vi.fn(() => (id: string) => id === 'conflict');
  const lookup = vi.fn((id: string) => (id === 'missing' ? null : user(id)));
  const room = vi.fn();
  const contacts = vi.fn().mockReturnValue([]);
  const payments = vi.fn().mockReturnValue([user('payer')]);
  TestBed.configureTestingModule({
    providers: [
      {
        provide: WorkspaceUsersRepository,
        useValue: { queryUserById: lookup, queryPaymentMembers: payments }
      },
      {
        provide: LocalActivityMembersRepository,
        useValue: { peekRecordsByOwner: members, eventInviteConflict: conflict }
      },
      { provide: LocalRatesRepository, useValue: { queryMetRateItems: page } },
      { provide: WorkspaceChatsRepository, useValue: { queryChatItemById: room } },
      { provide: WorkspaceContactsRepository, useValue: { queryContactRecordsByUser: contacts } }
    ]
  });
  const repo = TestBed.inject(LocalActivityInviteCandidatesRepository);
  const query = (
    ownerType: string,
    ownerId = 'owner',
    overrides: Partial<ActivityInviteCandidatesQuery> = {}
  ) =>
    repo.queryCandidateRecords({
      activeUserId: 'me',
      owner: { ownerType, ownerId, title: '' },
      parentOwner: null,
      existingMemberUserIds: [],
      pendingInviteUserIds: [],
      sort: 'recent',
      page: 0,
      pageSize: 16,
      ...overrides
    } as ActivityInviteCandidatesQuery);
  return { query, lookup, page, members, conflict, room, contacts, payments };
}
afterEach(() => {
  TestBed.resetTestingModule();
  vi.restoreAllMocks();
});
describe('Local invitation pages', () => {
  it('returns an empty normalized page without a valid actor and owner', async () => {
    const { query, page, lookup } = setup();
    expect(await query('asset', ' ', { page: -1, pageSize: 101 })).toEqual({
      items: [],
      total: 0,
      page: 0,
      pageSize: 100
    });
    await query('event', 'party', { activeUserId: ' ' });
    expect(lookup).not.toHaveBeenCalled();
    expect(await query('event', 'party', { activeUserId: 'missing', pageSize: 0 })).toMatchObject({
      total: 0,
      pageSize: 16
    });
    expect(page).not.toHaveBeenCalled();
  });
  it('only looks up payment recipients for a self-owned asset', async () => {
    const { query, payments, page } = setup();
    const payment = { purpose: 'payment' as const };
    expect((await query('asset', 'other', payment)).total).toBe(0);
    expect((await query('event', 'me', payment)).total).toBe(0);
    expect((await query('asset', 'me', payment)).items).toMatchObject([
      { user: { id: 'payer' }, metAtIso: '', userRateAffinity: 0 }
    ]);
    expect(payments).toHaveBeenCalledExactlyOnceWith('space', 'me');
    expect(page).not.toHaveBeenCalled();
  });
  it('excludes the chat roster and pending invitations and rejects inaccessible rooms', async () => {
    const { query, room, page } = setup();
    for (const chat of [null, { channelType: 'event' }, { channelType: 'contact', memberIds: ['other'] }]) {
      room.mockReturnValue(chat);
      expect((await query('chat')).total).toBe(0);
    }
    expect(page).not.toHaveBeenCalled();
    page.mockReturnValue(['me', 'other', 'pending', 'new'].map(id => rate(id)));
    room.mockReturnValue({
      channelType: 'contact',
      memberIds: ['other', 'me'],
      pendingMemberIds: ['pending']
    });
    expect((await query('chat')).items.map(c => c.user.id)).toEqual(['new']);
    room.mockReturnValue({ channelType: 'contact', memberIds: ['me'] });
    expect((await query('chat')).total).toBe(3);
  });
  it('keeps pending invitations first without listing them a second time as parent members', async () => {
    const { query, members, page } = setup();
    const child = [
      member('a', 'pending', { actionAtIso: '', metAtIso: old, metWhere: 'School' }),
      member('b', 'pending', { actionAtIso: now })
    ];
    members.mockImplementation(({ ownerId }) =>
      ownerId === 'owner'
        ? child
        : [
            member('a'),
            member('me'),
            member('existing'),
            member('z'),
            member('c'),
            member('p', 'pending'),
            member('blocked'),
            member('missing'),
            member('new', 'accepted', { actionAtIso: now, metWhere: 'Park' })
          ]
    );
    const result = await query('subEvent', 'owner', {
      parentOwner: { ownerType: 'event', ownerId: 'parent' },
      pendingInviteUserIds: ['a', ' b ', 'a', 'blocked', 'missing', 'me', 'manual'],
      existingMemberUserIds: [' existing ']
    });
    expect(result.items.map(c => c.user.id)).toEqual(['a', 'b', 'manual', 'new', 'c', 'z']);
    expect(result.items[0]).toMatchObject({ metAtIso: old, metWhere: 'School' });
    expect(result.items[1]).toMatchObject({ metAtIso: now, metWhere: 'Pending invitation' });
    expect(result.items[3].metWhere).toBe('Park');
    expect(result.items[4].metWhere).toBe('Parent member');
    expect(page).not.toHaveBeenCalled();
  });
  it('keeps only community invitations before people met and respects block rules before paging', async () => {
    const { query, members, page } = setup();
    members.mockReturnValue([
      member('request', 'pending'),
      member('a', 'pending', { requestKind: 'invite', actionAtIso: '', metAtIso: old }),
      member('b', 'pending', { requestKind: 'invite', actionAtIso: now, metWhere: 'Club' }),
      member('blocked', 'pending', { requestKind: 'invite' }),
      member('missing', 'pending', { requestKind: 'invite' })
    ]);
    page.mockReturnValue(['a', 'b', 'guest', 'blocked', 'missing', 'me'].map(id => rate(id)));
    const result = await query('community');
    expect(result.items.map(c => c.user.id)).toEqual(['b', 'a', 'guest']);
    expect(result.items[1]).toMatchObject({ metAtIso: old, metWhere: 'Pending invitation' });
  });
  it('ranks one combined Met list, preferring the latest encounter and then the higher affinity', async () => {
    const { query, page, conflict } = setup();
    page.mockReturnValue([
      rate('old', 9, 9),
      rate('old', 2, 0, { id: 'newer', happenedAt: now }),
      rate('both', 8, 8),
      rate('other', NaN, 7),
      rate('same', 6, NaN),
      rate('same', 10, 0, { id: 'social', socialContext: 'friends-in-common', eventName: 'Event' }),
      rate('neutral'),
      rate('future', 10, 10, { happenedAt: '2099-01-01' }),
      rate('conflict'),
      rate('existing'),
      rate(''),
      rate('me'),
      rate('missing'),
      rate('blocked')
    ]);
    const result = await query('event', 'event', { sort: 'relevant', existingMemberUserIds: ['existing'] });
    expect(result.items.map(c => [c.user.id, c.userRateAffinity])).toEqual([
      ['same', 100],
      ['both', 80],
      ['other', 70],
      ['neutral', 50],
      ['old', 40]
    ]);
    expect(result.items[0].metWhere).toBe('Event');
    expect(page).toHaveBeenCalledOnce();
    expect(page).toHaveBeenCalledWith('me');
    expect(conflict).toHaveBeenCalledOnce();
  });
  it('hydrates only the requested page after contact exclusions and latest-first sorting', async () => {
    const { query, page, contacts } = setup();
    contacts.mockReturnValue([{ id: 'contact' }, { userId: 'other' }, {}]);
    page.mockReturnValue([
      rate('old'),
      rate('old', 9, 9, { id: 'older', happenedAt: '2025-01-01' }),
      rate('new', 0, 0, { happenedAt: now }),
      rate('contact'),
      rate('other'),
      rate('empty', 0, 0, { happenedAt: 'invalid' }),
      rate('undated', 0, 0, { happenedAt: '' }),
      { id: 'empty-id' }
    ]);
    const mapper = vi.spyOn(WorkspaceUsersMapper, 'toDto');
    const result = await query('asset', 'owner', { page: 1, pageSize: 1 });
    expect(result).toMatchObject({
      total: 3,
      page: 1,
      items: [{ user: { id: 'new' }, metWhere: 'Met on MyScoutee' }]
    });
    expect(mapper).toHaveBeenCalledOnce();
  });

  it('uses the first child membership and does not reread it when there is no selection', async () => {
    const { members, query } = setup();
    members.mockImplementation(({ ownerId }) => ownerId === 'owner'
      ? [member('other'), member('a', 'pending', { metWhere: 'First' }), member('a', 'pending')]
      : [member('b')]);
    const parentOwner = { ownerType: 'event' as const, ownerId: 'trip' };
    expect((await query('subEvent', 'owner', { parentOwner })).items.map(row => row.user.id)).toEqual(['b']);
    const result = await query('subEvent', 'owner', { parentOwner, pendingInviteUserIds: ['a'] });
    expect(result.items.map(row => row.metWhere)).toEqual(['First', 'Parent member']);
  });

  it('uses the meeting date for pending events and removes conflicts before paging', async () => {
    const { query, members, page } = setup();
    members.mockReturnValue([
      member('old', 'pending'),
      member('recent', 'pending', { actionAtIso: '', metAtIso: now }),
      member('conflict', 'pending')
    ]);
    page.mockReturnValue([rate('recent'), rate('visible')]);
    const result = await query('event', 'trip', { pageSize: 2 });
    expect(result.total).toBe(3);
    expect(result.items.map(row => row.user.id)).toEqual(['recent', 'old']);
  });

  it('uses the existing route delay and maps the requested page to invite rows', async () => {
    const waitForRouteDelay = vi.fn().mockResolvedValue(undefined);
    TestBed.overrideProvider(RouteDelayService, { useValue: { waitForRouteDelay } });
    const { page } = setup();
    page.mockReturnValue([rate('friend')]);
    const response = await TestBed.inject(LocalActivityInviteCandidatesService).queryCandidates({
      activeUserId: 'me', parentOwner: null, existingMemberUserIds: [], pendingInviteUserIds: [],
      owner: { ownerType: 'event', ownerId: 'trip', title: '', subtitle: '', detail: '', dateIso: now,
        distanceKm: 0, sourceType: 'events', isAdmin: true },
      sort: 'recent', page: 0, pageSize: 5
    });
    expect(response).toMatchObject({ page: 0, pageSize: 5, total: 1, items: [{ userId: 'friend', requestKind: 'invite' }] });
    expect(waitForRouteDelay.mock.calls[0][0]).toBe('/activities/events/invite-candidates');
  });
});
