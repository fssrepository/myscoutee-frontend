import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import type { ActivityMemberDTO, ActivityMemberOwnerRef } from '../../../contracts/common/activity.interface';
import { environment } from '../../../../../../environments/environment';
import { HttpActivityMembersService } from './activity-members.service';

describe('HTTP membership cache', () => {
  const owner = { ownerType: 'event', ownerId: 'trip' } as const;
  const blank = { ...owner, ownerId: ' ' };
  const chat = { ownerType: 'chat', ownerId: 'room' } as const;
  const row = (id: string, status = 'accepted') =>
    ({ id, userId: 'u' + id, status, involvements: [{ title: 'Weekend' }] } as unknown as ActivityMemberDTO);
  let service: HttpActivityMembersService;
  let http: HttpTestingController;
  const request = (path = '') => http.expectOne(r => r.url.endsWith('/activities/events/members' + path));
  const offline = (path = '', body: object | string = 'offline') =>
    request(path).flush(body, { status: 409, statusText: 'Conflict' });

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    service = TestBed.inject(HttpActivityMembersService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it('rejects invalid owners and missing targets without network requests', async () => {
    expect(service.peekCountsByOwner(blank)).toBeNull();
    expect(service.peekCountsByOwner(null!)).toBeNull();
    expect(service.peekSummaryByOwner(owner)).toBeNull();
    expect(service.peekMembersByOwner(blank)).toEqual([]);
    expect(await service.queryMembersByOwner(blank)).toEqual([]);
    expect(service.peekSummaryByOwner({ ownerType: 'case', ownerId: 'case' })).toBeNull();
    expect(await service.syncMembersByOwner(blank, [])).toEqual({ upserts: [], removedIds: [], total: 0 });
    await service.replaceMembersByOwner(blank, []);
    for (const invalid of [blank, { ownerType: 'group', ownerId: 'g' } as const, owner]) {
      expect(await service.inviteEventMembers(invalid, 'actor', [' '])).toEqual({ members: [], invitedUserIds: [], rejections: [] });
      expect(await service.applyMemberAction(invalid, 'actor', '', 'accept')).toEqual({ members: [], counterOverrides: null });
    }
  });

  it('falls back to the default API and replaces a complete roster without stage metadata', async () => {
    const original = environment.apiBaseUrl;
    try {
      environment.apiBaseUrl = undefined!;
      const api = TestBed.runInInjectionContext(() => new HttpActivityMembersService());
      const save = api.replaceMembersByOwner(owner, [row('x')]);
      const req = http.expectOne('/api/activities/events/members/replace');
      expect(req.request.body).toMatchObject({ eventId: null, subEventId: null, actorUserId: '' });
      req.flush(null);
      await save;
      expect(api.peekCountsByOwner(owner)?.acceptedMembers).toBe(1);
    } finally {
      environment.apiBaseUrl = original;
    }
  });

  it('keeps canonical counts through empty polls and returns isolated summary arrays', async () => {
    const save = service.replaceMembersByOwner(owner, [row('a'), row('b', 'pending')], 15);
    request('/replace').flush(null);
    await save;
    const cached = service.peekSummaryByOwner(owner)!;
    cached.pendingMemberUserIds.pop();
    cached.acceptedMemberUserIds.pop();
    const poll = service.syncMembersByOwner(owner, []);
    request('/sync').flush(null);
    expect(await poll).toEqual({ upserts: [], removedIds: [], total: 0 });
    const counts = { ...owner, acceptedMembers: 1, pendingMembers: 1, capacityTotal: 15 };
    expect(service.peekCountsByOwner(owner)).toEqual(counts);
    expect(service.peekSummaryByOwner(owner)).toEqual({
      ...counts, acceptedMemberUserIds: ['ua'], pendingMemberUserIds: ['ub']
    });
  });

  it('patches just the changed IDs among 300 members and keeps original roster order', async () => {
    const rows = Array.from({ length: 300 }, (_, i) => row(String(i)));
    const full = service.queryMembersByOwner({ ...owner, ownerId: ' trip ' });
    request().flush(rows);
    const original = await full;
    original[1].involvements!.length = 0;
    const roster = service['cachedMembersByOwnerKey']['event:trip'].members;
    const untouched = roster.get('1')!;
    const read = vi.spyOn(roster, 'values');
    const sync = service.syncMembersByOwner(owner, [{ id: ' 0 ', revision: 'r' }, {} as never],
      { eventId: ' e ', subEventId: ' s ' });
    const req = request('/sync');
    expect(req.request.body).toEqual({ owner, eventId: 'e', subEventId: 's', assetRequestId: null,
      knownItems: [{ id: '0', revision: 'r' }] });
    req.flush({ upserts: [row('0', 'pending'), { ...row('new'), organizerOnly: true }],
      removedIds: [' 2 ', 'absent', null], total: 300.8 });
    const result = await sync;
    expect(result.total).toBe(300);
    expect(result.removedIds).toEqual(['2', 'absent']);
    result.upserts[0].userId = 'mutated';
    const counts = service.peekCountsByOwner(owner)!;
    expect(counts).toEqual({ ...owner, acceptedMembers: 298, pendingMembers: 1, capacityTotal: 300 });
    counts.pendingMembers = 10;
    expect(service.peekCountsByOwner(owner)?.pendingMembers).toBe(1);
    expect(read).not.toHaveBeenCalled();
    expect(roster.get('1')).toBe(untouched);
    const members = service.peekMembersByOwner(owner);
    expect(members[1].involvements).toEqual([{ title: 'Weekend' }]);
    expect(members.slice(0, 3).map(m => m.id)).toEqual(['0', '1', '3']);
    expect(members.at(-1)?.id).toBe('new');
    const summary = service.peekSummaryByOwner(owner)!;
    expect(summary.pendingMemberUserIds).toEqual(['u0']);
    expect(summary.acceptedMemberUserIds).toHaveLength(298);
  });

  it('isolates pending and rental requests on success and failures', async () => {
    const asset = { ownerType: 'asset', ownerId: 'boat' } as const;
    const rental = { assetRequestId: 'r', eventId: ' e ', subEventId: ' s ' };
    const write = service.replaceMembersByOwner(asset, [row('a')], 7.9, ' actor ', rental);
    const replace = request('/replace');
    expect(replace.request.body).toMatchObject({ owner: asset, actorUserId: 'actor', capacityTotal: 7, eventId: 'e', subEventId: 's' });
    replace.flush(null);
    await write;
    const pending = service.queryMembersByOwner(asset, { pendingOnly: true, ...rental });
    const req = request();
    expect(req.request.params.get('ownerType')).toBe('asset');
    expect(req.request.params.get('eventId')).toBe('e');
    expect(req.request.params.get('subEventId')).toBe('s');
    expect(req.request.params.get('pendingOnly')).toBe('true');
    expect(req.request.params.get('assetRequestId')).toBe('r');
    req.flush([row('p', 'pending')]);
    expect(await pending).toHaveLength(1);
    const scoped = service.queryMembersByOwner(asset, rental);
    request().flush(null);
    expect(await scoped).toEqual([]);
    const patch = service.syncMembersByOwner(asset, [], rental);
    request('/sync').flush({ removedIds: ['a'], total: -1 });
    expect((await patch).total).toBe(0);
    const failed = service.queryMembersByOwner(asset, rental);
    offline();
    await expect(failed).rejects.toMatchObject({ status: 409 });
    const partial = service.queryMembersByOwner(asset, { pendingOnly: true });
    offline();
    expect(await partial).toEqual([]);
    const full = service.queryMembersByOwner(asset);
    offline();
    expect(await full).toEqual([row('a')]);
    expect(service.peekCountsByOwner(asset)?.capacityTotal).toBe(7);
  });

  it('sends distinct invitations and handles legacy, structured, chat and missing replies', async () => {
    const invite = (ref: ActivityMemberOwnerRef = owner, message?: string) =>
      service.inviteEventMembers(ref, ' actor ', [' ua ', 'ub', 'ua', ' '], message);
    const legacy = invite(owner, 'Meet');
    const old = request('/invite');
    expect(old.request.body).toEqual({ owner, actorUserId: 'actor', userIds: ['ua', 'ub'], message: 'Meet' });
    old.flush([row('a')]);
    expect(await legacy).toMatchObject({ invitedUserIds: ['ua'], rejections: [{ userId: 'ub', reason: 'unknown' }] });
    const structured = invite({ ownerType: 'community', ownerId: 'group' });
    const group = { id: 'group' };
    const rejections = [{ userId: 'a', reason: 'capacity-full' }, { userId: 'b', reason: 'already-member' }];
    request('/invite').flush({ group, members: [{ id: 'x', userId: 'ux' }], invitedUserIds: [' ux ', null, 'ux'],
      rejections: [...rejections, { userId: ' c ' }, null] });
    expect(await structured).toMatchObject({ group, invitedUserIds: ['ux'],
      rejections: [...rejections, { userId: 'c', reason: 'unknown' }] });
    const chatInvite = invite(chat);
    const response = { members: [], invitedUserIds: ['ua'], rejections: [] };
    request('/invite').flush(response);
    expect(await chatInvite).toEqual(response);
    expect(service.peekCountsByOwner(chat)).toBeNull();
    const missing = invite();
    request('/invite').flush(null);
    expect(await missing).toEqual({ members: [], invitedUserIds: [], rejections: [], group: null });
  });

  it('preserves canonical overrides and scopes actions, failures and legacy responses', async () => {
    const scoped = service.applyMemberAction(owner, ' actor ', ' u ', 'remove', ' why ',
      { eventId: ' e ', subEventId: ' s ', targetMemberId: ' m ', assetRequestId: ' r ' });
    const req = request('/action');
    expect(req.request.body).toEqual({ owner, actorUserId: 'actor', targetUserId: 'u', action: 'remove',
      reason: 'why', eventId: 'e', subEventId: 's', targetMemberId: 'm', assetRequestId: 'r' });
    const response = { members: [row('a')], group: { id: 'g' }, counterOverrides: { chats: 2 } };
    req.flush(response);
    expect(await scoped).toEqual(response);
    expect(service.peekCountsByOwner(owner)).toBeNull();
    const act = () => service.applyMemberAction(owner, 'actor', 'u', 'accept');
    const legacy = act();
    request('/action').flush([row('b')]);
    expect((await legacy).members).toEqual([row('b')]);
    expect(service.peekCountsByOwner(owner)?.acceptedMembers).toBe(1);
    const empty = act();
    request('/action').flush(null);
    expect((await empty).members).toEqual([]);
    for (const error of ['tournament-registration-closed', { detail: 'tournament-registration-closed' }]) {
      const closed = act();
      offline('/action', error);
      await expect(closed).rejects.toThrow('event.tournament.registration.closed.message');
    }
    const failed = act();
    offline('/action', { message: 'unexpected', reason: 'failed' });
    await expect(failed).rejects.toMatchObject({ status: 409 });
  });
});
