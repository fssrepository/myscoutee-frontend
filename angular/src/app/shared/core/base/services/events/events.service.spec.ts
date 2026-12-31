import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { HttpEventsService } from '../../../http/services/events/events.service';
import { TestBed } from '@angular/core/testing';
import { SessionService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/accounts/session.service';
import { RouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/route-delay.service';
import { LOCAL_ADAPTER, HTTP_ADAPTER, TRANSPORT_ADAPTERS } from '../../product-adapters';
import { WorkspaceUserProfileStore } from '../../../../ui/context/stores/profile/workspace-user-profile.store';
import { WorkspaceUsersService } from '../accounts/workspace-users.service';
import { LocalEventsService } from '../../../local/source/services/events/events.service';
import { ActivityEventDetailDTO, type ActivityEventExploreQuery } from '../../../contracts/common/activity.interface';
import { EventsService } from './events.service';

describe('EventsService', () => {
  function setup(mode: 'local' | 'http') {
    const personal = { id: 'trip', userId: 'viewer', type: 'invitations', adminIds: ['admin'], watched: true };
    const repository = { peekKnownItemById: vi.fn().mockReturnValue(personal),
      queryItemsByUser: vi.fn(), queryExploreItems: vi.fn() };
    const local = Object.assign(Object.create(LocalEventsService.prototype), { eventsRepository: repository });
    TestBed.configureTestingModule({ providers: [
      provideHttpClient(), provideHttpClientTesting(), HttpEventsService,
      { provide: SessionService, useValue: {} },
      { provide: RouteDelayService, useValue: {} },
      { provide: WorkspaceUsersService, useValue: {} },
      { provide: WorkspaceUserProfileStore, useValue: {} },
      { provide: TRANSPORT_ADAPTERS, useValue: { reference: (id: unknown) =>
        id === LOCAL_ADAPTER.EVENTS ? local : id === HTTP_ADAPTER.EVENTS ? TestBed.inject(HttpEventsService) : undefined } }
    ] });
    const api = TestBed.inject(EventsService);
    vi.spyOn(api as any, 'resolveRouteMode').mockReturnValue(mode);
    return { api, local, repository, personal, http: TestBed.inject(HttpTestingController) };
  }

  it('delegates records and cards to one indexed repository lookup each, including misses', async () => {
    const { api, repository, personal, http } = setup('local');
    expect(api.peekKnownRecordById('viewer', ' trip ')).toBe(personal);
    expect(api.peekKnownItemById('viewer', ' trip ')).toMatchObject(personal);
    expect(await api.queryKnownRecordById('viewer', ' trip ')).toBe(personal);
    expect(repository.peekKnownItemById.mock.calls).toEqual(Array(3).fill(['viewer', 'trip']));
    repository.peekKnownItemById.mockReturnValue(null);
    expect(api.peekKnownItemById('viewer', 'gone')).toBeNull();
    expect(await api.queryKnownRecordById('viewer', 'gone')).toBeNull();
    expect(repository.queryItemsByUser).not.toHaveBeenCalled();
    expect(repository.queryExploreItems).not.toHaveBeenCalled();
    http.verify();
  });

  it('keeps synchronous and empty lookups offline', async () => {
    const { api, http } = setup('http');
    expect(api.peekKnownItemById('viewer', ' ')).toBeNull();
    expect(api.peekKnownRecordById('viewer', ' ')).toBeNull();
    expect(await api.queryKnownRecordById('viewer', ' ')).toBeNull();
    expect(await api.queryKnownRecordById(' ', 'trip')).toBeNull();
    expect(api.peekKnownItemById('viewer', 'trip')).toBeNull();
    expect(api.peekKnownRecordById('viewer', 'trip')).toBeNull();
    http.verify();
  });

  it.each(['personal', 'explore', 'missing', 'wrong id', 'failure'])(
    'requests exactly one card without either list for a %s response', async kind => {
      const { api, repository, http, personal } = setup('http');
      const pending = api.queryKnownRecordById(' viewer ', ' trip ');
      const request = http.expectOne(req => req.method === 'GET' && req.url.endsWith('/activities/events/detail'));
      expect(request.request.params.get('userId')).toBe('viewer');
      expect(request.request.params.get('eventId')).toBe('trip');
      expect(request.request.params.get('view')).toBe('card');
      http.verify();
      if (kind === 'failure') {
        request.flush(null, { status: 503, statusText: 'Unavailable' });
        await expect(pending).rejects.toMatchObject({ status: 503 });
      } else if (kind === 'personal' || kind === 'explore') {
        const card = kind === 'personal' ? personal : { id: 'trip', watched: true, checkoutResultState: 'pending' };
        request.flush(card);
        expect(await pending).toMatchObject(card);
      } else {
        request.flush(kind === 'missing' ? null : { id: 'other' });
        expect(await pending).toBeNull();
      }
      expect(repository.peekKnownItemById).not.toHaveBeenCalled();
      http.verify();
    }
  );

  function activeViewer() {
    Object.assign(TestBed.inject(SessionService), { currentSession: () => ({ userId: 'viewer' }) });
    Object.assign(TestBed.inject(WorkspaceUsersService), { peekCachedUsers: () => [{ id: 'viewer' }] });
    Object.assign(TestBed.inject(WorkspaceUserProfileStore), {
      resolveActiveUserId: (session: () => { userId: string }, users: () => { id: string }[]) =>
        users()[0].id === session().userId ? session().userId : ''
    });
  }

  it.each(['local', 'http'] as const)('exports the active calendar via %s only', async mode => {
    const { api, local, http } = setup(mode);
    const signal = new AbortController().signal;
    Object.assign(TestBed.inject(WorkspaceUserProfileStore), { resolveActiveUserId: () => '' });
    local.exportCalendar = vi.fn().mockResolvedValue('local');
    const remote = vi.spyOn(TestBed.inject(HttpEventsService), 'exportCalendar').mockResolvedValue('http');
    await expect(api.exportCalendar(signal)).rejects.toThrow('No active user');
    activeViewer();
    await expect(api.exportCalendar(signal)).resolves.toBe(mode);
    expect(local.exportCalendar.mock.calls).toEqual(mode === 'local' ? [['viewer']] : []);
    expect(remote.mock.calls).toEqual(mode === 'http' ? [[signal]] : []);
    http.verify();
  });

  it('limits calendar rows to intersecting events but keeps list and trash pagination and counters', async () => {
    const { api, local } = setup('local');
    activeViewer();
    const spanning = { startAtIso: '2026-03-01T10:00', endAtIso: '2026-03-04T10:00' };
    const items = [spanning, { startAtIso: '2026-04-04T10:00', endAtIso: '2026-04-05T10:00' }];
    const context = { eventCounters: { hosting: 3 } };
    const page = { items, total: 9, nextCursor: 'more' };
    local.queryActivitiesEventDTOPage = vi.fn().mockResolvedValue({ ...page, ...context });
    const signal = new AbortController().signal;
    const query = { page: 0, pageSize: 2, rangeStart: '2026-03-03', rangeEnd: '2026-03-09' };
    for (const view of ['month', 'week']) {
      const calendar = { ...query, view };
      expect(await api.loadActivityEvents(calendar, { signal })).toEqual({ items: [spanning], total: 1, context });
      expect(local.queryActivitiesEventDTOPage).toHaveBeenLastCalledWith('viewer', calendar, signal);
    }
    expect(await api.loadActivityEvents(query)).toEqual({ ...page, context });
    expect(await api.loadActivityEvents({ ...query, view: 'week', filters: { eventScopeFilter: 'trash' } }))
      .toEqual({ ...page, context });
  });

  it('keeps Explore pagination, exclusions and the configured refresh interval', async () => {
    const { api, local } = setup('local');
    const resolveIntervalMs = vi.fn().mockReturnValue(12000);
    Object.assign(TestBed.inject(RouteDelayService), { resolveIntervalMs });
    const query: ActivityEventExploreQuery = { userId: 'viewer', view: 'day', order: 'upcoming', friendsOnly: false, topic: '',
      openSpotsOnly: true, excludedSourceIds: ['trip'], limit: 3, cursor: 'next' };
    const page = { records: [], total: 0, nextCursor: null };
    local.queryEventExplorePage = vi.fn().mockResolvedValue(page);
    expect(await api.queryEventExplorePage(query)).toBe(page);
    expect(local.queryEventExplorePage).toHaveBeenCalledExactlyOnceWith(query);
    expect(api.explorePollIntervalMs()).toBe(12000);
    expect(resolveIntervalMs).toHaveBeenCalledExactlyOnceWith('/activities/events/explore');
  });

  it('drops incomplete detail, invitation, slot, basket and audit addresses before transport', async () => {
    const { api, http } = setup('http');
    for (const [userId, eventId] of [['', 'trip'], ['viewer', ' ']]) {
      expect(await api.loadEventDetailById(userId, eventId)).toBeNull();
      expect(await api.loadInvitationContext(userId, eventId)).toBeNull();
      expect(await api.loadSubEventsById(userId, eventId)).toBeNull();
      expect(await api.loadCheckoutBasketByEvent(userId, eventId)).toBeNull();
      expect(await api.loadCheckoutPaymentAudit(userId, eventId, 'ref')).toBeNull();
      expect(await api.loadCheckoutSlots({ userId, eventId })).toBeNull();
    }
    expect(await api.loadCheckoutPaymentAudit('viewer', 'trip', ' ')).toBeNull();
    expect(await api.loadCheckoutSlots({} as never)).toBeNull();
    expect(await api.validateCheckoutPromoCode({} as never)).toBeNull();
    http.verify();
  });

  it('uses the trimmed address without dropping the selected slot, cursor or payment reference', async () => {
    const { api, local } = setup('local');
    const query = { userId: 'viewer', eventId: 'trip', cursor: 'slots' };
    const ids = [' viewer ', ' trip '] as const;
    for (const method of ['loadEventDetailById', 'loadInvitationContext', 'loadCheckoutBasketByEvent'] as const) {
      local[method] = vi.fn().mockResolvedValue({ id: 'trip' });
      expect(await api[method](...ids)).toEqual({ id: 'trip' });
      expect(local[method]).toHaveBeenCalledExactlyOnceWith('viewer', 'trip');
    }
    local.loadSubEventsById = vi.fn();
    local.loadCheckoutSlots = vi.fn();
    local.loadCheckoutPaymentAudit = vi.fn();
    await api.loadSubEventsById(...ids, query);
    await api.loadCheckoutSlots({ ...query, userId: ids[0], eventId: ids[1] });
    await api.loadCheckoutPaymentAudit(...ids, ' ref ');
    expect(local.loadSubEventsById).toHaveBeenCalledExactlyOnceWith('viewer', 'trip', query);
    expect(local.loadCheckoutSlots).toHaveBeenCalledExactlyOnceWith(query);
    expect(local.loadCheckoutPaymentAudit).toHaveBeenCalledExactlyOnceWith('viewer', 'trip', 'ref');
  });

  it('keeps provider, policies and slot during checkout and canonicalizes promo codes', async () => {
    const { api, local } = setup('local');
    const address = { userId: ' viewer ', sourceId: ' trip ', slotSourceId: 'slot' };
    const basket = { ...address, optionalSubEventIds: [], assetSelections: [], acceptedPolicyIds: ['policy'],
      appliedPromoCodes: [], lineItems: [], totalAmount: 34, currency: 'EUR' };
    const change = { ...address, checkoutState: 'pay' as const, checkoutSessionId: 'ref' };
    const ids = { userId: 'viewer', sourceId: 'trip' };
    local.saveCheckoutBasket = vi.fn();
    local.updateCheckoutBasketState = vi.fn();
    local.payEventCheckout = vi.fn();
    local.authorizeCheckout = vi.fn();
    local.validateCheckoutPromoCode = vi.fn();
    await api.saveCheckoutBasket(basket);
    await api.updateCheckoutBasketState(change);
    await api.payEventCheckout(change, 'stripe');
    await api.authorizeCheckout({ ...basket, ...ids });
    await api.validateCheckoutPromoCode({ sourceId: address.sourceId, code: ' sale ' });
    await api.validateCheckoutPromoCode({ sourceId: address.sourceId, code: null! });
    expect(local.saveCheckoutBasket).toHaveBeenCalledExactlyOnceWith({ ...basket, ...ids });
    expect(local.updateCheckoutBasketState).toHaveBeenCalledExactlyOnceWith({ ...change, ...ids });
    expect(local.payEventCheckout).toHaveBeenCalledExactlyOnceWith({ ...change, ...ids }, 'stripe');
    expect(local.authorizeCheckout).toHaveBeenCalledExactlyOnceWith({ ...basket, ...ids });
    expect(local.validateCheckoutPromoCode.mock.calls).toEqual([
      [{ sourceId: 'trip', code: 'SALE' }], [{ sourceId: 'trip', code: '' }]
    ]);
    expect(address.userId).toBe(' viewer ');
  });

  it('never sends a basket write or payment without a viewer and source', async () => {
    const { api, http } = setup('http');
    expect(await api.saveCheckoutBasket({} as never)).toBeNull();
    expect(await api.updateCheckoutBasketState({ userId: 'u', sourceId: ' ', checkoutState: 'pay' })).toBeNull();
    expect(await api.payEventCheckout({ userId: '', sourceId: 'trip', checkoutState: 'pay' })).toBeNull();
    http.verify();
  });

  it('sends each event lifecycle or watch command once to the selected adapter', async () => {
    const { api, local } = setup('local');
    const draft = new ActivityEventDetailDTO().apply({ id: 'trip' });
    local.saveActivityEvent = vi.fn().mockResolvedValue(draft);
    expect(await api.saveActivityEvent(draft)).toBe(draft);
    expect(local.saveActivityEvent).toHaveBeenCalledExactlyOnceWith(draft);
    for (const command of ['publishItem', 'watchEvent', 'unwatchEvent', 'takeOverItem', 'unpublishItem',
      'cancelItem', 'trashItem', 'restoreItem'] as const) {
      local[command] = vi.fn();
      await api[command]('viewer', 'trip');
      expect(local[command]).toHaveBeenCalledExactlyOnceWith('viewer', 'trip');
    }
    local.requestJoin = vi.fn();
    local.leaveEvent = vi.fn();
    await api.requestJoin('viewer', 'trip');
    await api.leaveEvent('viewer', 'trip');
    expect(local.requestJoin).toHaveBeenCalledExactlyOnceWith('viewer', 'trip', {});
    expect(local.leaveEvent).toHaveBeenCalledExactlyOnceWith('viewer', 'trip', {});
  });

  it('keeps tournament stages, slot-specific groups and leaderboard edits distinct', async () => {
    const { api, local } = setup('local');
    const query = { eventId: 'cup', userId: 'viewer' };
    const stage = { ...query, slotId: 'slot', stageId: 'final' };
    const group = { actorUserId: 'viewer', eventId: 'cup', slotId: 'slot', subEventId: 'final', groupId: 'a' };
    const edit = { ...group, name: 'Team A', capacityMin: 1, capacityMax: 3 };
    const score = { ...group, mode: 'Score', scoreValue: 3 };
    const action = { userId: 'viewer', sourceId: 'cup', subEventId: 'final', action: 'start' };
    const snapshot = { groups: [], leaderboard: null };
    local.queryTournamentStageSnapshot = vi.fn().mockResolvedValue(snapshot);
    local.queryTournamentGroups = vi.fn();
    local.queryTournamentStageGroups = vi.fn();
    local.querySubEventLeaderboard = vi.fn();
    expect(await api.queryTournamentStageSnapshot(stage)).toBe(snapshot);
    expect(local.queryTournamentStageSnapshot).toHaveBeenCalledExactlyOnceWith(stage);
    expect(local.queryTournamentStageGroups).not.toHaveBeenCalled();
    expect(local.querySubEventLeaderboard).not.toHaveBeenCalled();
    await api.queryTournamentGroups(query);
    await api.queryTournamentStageGroups(stage);
    await api.querySubEventLeaderboard('slot', 'final');
    expect(local.queryTournamentGroups).toHaveBeenCalledExactlyOnceWith(query);
    expect(local.queryTournamentStageGroups).toHaveBeenCalledExactlyOnceWith(stage);
    expect(local.querySubEventLeaderboard).toHaveBeenCalledExactlyOnceWith('slot', 'final');
    local.saveTournamentGroup = vi.fn();
    local.applyStageAction = vi.fn();
    local.upsertSubEventLeaderboardEntry = vi.fn();
    local.deleteTournamentGroup = vi.fn();
    await api.saveTournamentGroup(edit);
    await api.applyStageAction(action);
    await api.upsertSubEventLeaderboardEntry(score);
    await api.deleteTournamentGroup(group);
    expect(local.saveTournamentGroup).toHaveBeenCalledExactlyOnceWith(edit);
    expect(local.applyStageAction).toHaveBeenCalledExactlyOnceWith(action);
    expect(local.upsertSubEventLeaderboardEntry).toHaveBeenCalledExactlyOnceWith(score);
    expect(local.deleteTournamentGroup).toHaveBeenCalledExactlyOnceWith(group);
  });

  it('preserves the selected mingle round and expected revision', async () => {
    const { api, local } = setup('local');
    local.queryMingleState = vi.fn();
    local.applyMingleAction = vi.fn();
    await api.queryMingleState('viewer', 'trip', 2);
    await api.applyMingleAction('trip', 'viewer', 'start', 4);
    expect(local.queryMingleState).toHaveBeenCalledExactlyOnceWith('viewer', 'trip', 2);
    expect(local.applyMingleAction).toHaveBeenCalledExactlyOnceWith('trip', 'viewer', 'start', 4);
  });
});
