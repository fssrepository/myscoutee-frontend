import { environment } from '../../../../../../environments/environment';
import { HttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';

import { RouteDelayService } from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/route-delay.service';
import { PricingBuilder } from '../../../base/builders/payments/pricing.builder';
import { ActivityEventDetailDTO } from '../../../contracts/common/activity.interface';
import { HttpEventsService } from './events.service';

describe('HttpEventsService', () => {
  const post = vi.fn();
  const get = vi.fn();
  const withRequestTimeout = vi.fn();

  beforeEach(() => {
    post.mockReset();
    get.mockReset();
    withRequestTimeout.mockReset().mockImplementation((_route: string, task: Promise<unknown>) => task);
    TestBed.configureTestingModule({
      providers: [
        HttpEventsService,
        { provide: HttpClient, useValue: { post, get } },
        { provide: RouteDelayService, useValue: { withRequestTimeout } }
      ]
    });
  });

  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('posts the normalized code through the validation route timeout', async () => {
    post.mockReturnValue(of({
      valid: true,
      code: 'VIPPHOTO20',
      promoCode: {
        id: 'urban-photo-vip-percent',
        code: 'VIPPHOTO20',
        action: { kind: 'decrease_percent', value: 20 }
      },
      effect: '-20%',
      messageKey: null,
      message: null
    }));

    const result = await TestBed.inject(HttpEventsService).validateCheckoutPromoCode({
      sourceId: ' i5 ',
      code: ' vipPhoto20 '
    });

    expect(post).toHaveBeenCalledWith(
      expect.stringMatching(/\/activities\/events\/checkout\/promo-code\/validate$/),
      { sourceId: 'i5', code: 'VIPPHOTO20' }
    );
    expect(withRequestTimeout).toHaveBeenCalledWith(
      '/activities/events/checkout/promo-code/validate',
      expect.any(Promise),
      'Promo code validation timed out.'
    );
    expect(result).toEqual({
      valid: true,
      code: 'VIPPHOTO20',
      promoCode: {
        id: 'urban-photo-vip-percent',
        code: 'VIPPHOTO20',
        action: { kind: 'decrease_percent', value: 20 }
      },
      effect: '-20%',
      messageKey: null,
      message: null
    });
  });

  it('sends the displayed merchant provider when starting event payment', async () => {
    post.mockReturnValue(of(null));

    const result = await TestBed.inject(HttpEventsService).payEventCheckout({
      userId: ' user-1 ',
      sourceId: ' event-1 ',
      slotSourceId: null,
      checkoutState: 'pay',
      resultState: 'succeeded',
      pendingReason: null,
      checkoutSessionId: null,
      checkoutRequest: null
    }, ' Stripe ');

    expect(result).toBeNull();
    expect(post).toHaveBeenCalledTimes(1);
    const [url, body, options] = post.mock.calls[0];
    expect(url).toMatch(/\/activities\/events\/checkout\/pay$/);
    expect(body).toMatchObject({
      userId: 'user-1',
      sourceId: 'event-1',
      checkoutState: 'pay'
    });
    expect(options.params.get('provider')).toBe('stripe');
  });

  it('preserves the backend translation key for an invalid code', async () => {
    post.mockReturnValue(of({
      valid: false,
      code: 'UNKNOWN',
      promoCode: null,
      effect: null,
      messageKey: 'event.checkout.promo.invalid',
      message: 'A localized server fallback'
    }));

    const result = await TestBed.inject(HttpEventsService).validateCheckoutPromoCode({
      sourceId: 'i5',
      code: 'unknown'
    });

    expect(result).toMatchObject({
      valid: false,
      messageKey: 'event.checkout.promo.invalid',
      message: 'A localized server fallback'
    });
  });

  it('maps the legacy English invalid message to the bundle key', async () => {
    post.mockReturnValue(of({
      valid: false,
      code: 'UNKNOWN',
      promoCode: null,
      effect: null,
      message: 'A promo code is invalid or no longer active.'
    }));

    const result = await TestBed.inject(HttpEventsService).validateCheckoutPromoCode({
      sourceId: 'i5',
      code: 'unknown'
    });

    expect(result?.messageKey).toBe('event.checkout.promo.invalid');
  });

  it('sends only the sub-event page query and returns only the backend page', async () => {
    post.mockReturnValue(of({
      mode: 'Casual',
      slots: [{ id: 'slot-13', parentEventId: 'event-1', subEventItems: [] }],
      total: 100,
      nextCursor: '24'
    }));

    const result = await TestBed.inject(HttpEventsService).loadSubEventsById(' user-1 ', ' event-1 ', {
      userId: 'user-1',
      eventId: 'event-1',
      order: 'upcoming',
      page: 1,
      pageSize: 12,
      cursor: '12'
    });

    expect(post).toHaveBeenCalledWith(
      expect.stringMatching(/\/activities\/events\/sub-events$/),
      {
        userId: 'user-1',
        eventId: 'event-1',
        order: 'upcoming',
        page: 1,
        pageSize: 12,
        cursor: '12'
      }
    );
    expect(result).toEqual({
      mode: 'Casual',
      canAccessResources: false,
      calendarCells: [],
      slots: [{ id: 'slot-13', parentEventId: 'event-1', subEventItems: [] }],
      total: 100,
      nextCursor: '24'
    });
  });

  it('merges the compact save response into the submitted detail without a redundant reload', async () => {
    post.mockReturnValue(of({
      id: 'event-1',
      userId: 'host-1',
      title: 'Saved event',
      subtitle: 'List response',
      imageUrl: 'https://example.test/server-event-image.jpg',
      subEventDefinitions: undefined
    }));
    const payload = new ActivityEventDetailDTO().apply({
      id: 'event-1',
      userId: 'host-1',
      creatorUserId: 'host-1',
      title: 'Saved event',
      subtitle: 'Editor payload',
      subEventDefinitions: [{
        id: 'stage-1',
        name: 'Opening round',
        description: 'The submitted definition',
        timing: 'After',
        offsetMinutes: 0,
        durationMinutes: 30,
        optional: false,
        capacityMin: 2,
        capacityMax: 8
      }],
      pricing: {
        ...PricingBuilder.createDefaultPricingConfig('event'),
        enabled: true,
        basePrice: 20,
        currency: 'EUR'
      },
      policiesEnabled: true,
      policies: [{ id: 'policy-1', title: 'Rules', description: 'Play fair', required: true }],
      slotsEnabled: true,
      slotTemplates: [{ id: 'slot-1', startAt: '2026-08-01T10:00:00Z' }],
      sourceLink: 'https://example.test/event',
      blindMode: 'Open Event',
      autoInviter: true
    });

    const result = await TestBed.inject(HttpEventsService).saveActivityEvent(payload);

    expect(get).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      subtitle: 'List response',
      imageUrl: 'https://example.test/server-event-image.jpg',
      sourceLink: 'https://example.test/event',
      policiesEnabled: true,
      slotsEnabled: true,
      autoInviter: true,
      subEventDefinitions: [{ id: 'stage-1', name: 'Opening round' }]
    });
  });

  it('does not turn an event-list transport failure into an authoritative empty page', async () => {
    post.mockReturnValue(throwError(() => new Error('backend restarting')));

    await expect(TestBed.inject(HttpEventsService).queryActivitiesEventDTOPage('user-1', {
      page: 0,
      pageSize: 20,
      filters: { eventScopeFilter: 'my-events' }
    })).rejects.toThrow('backend restarting');
  });

  it('still returns a successful empty event page as empty', async () => {
    post.mockReturnValue(of({ items: [], total: 0, nextCursor: null }));

    await expect(TestBed.inject(HttpEventsService).queryActivitiesEventDTOPage('user-1', {
      page: 0,
      pageSize: 20,
      filters: { eventScopeFilter: 'my-events' }
    })).resolves.toEqual({ items: [], total: 0, nextCursor: null });
  });

  it('requests one snapshot for the selected slot with no second leaderboard request', async () => {
    const slotId = 'event-1:slot:weekly:2026-09-01T01:28:16Z';
    get.mockReturnValue(of({ groups: [{ id: 'group' }], leaderboard: { groups: [], title: ' Qualifiers ' } }));
    const result = await TestBed.inject(HttpEventsService).queryTournamentStageSnapshot({
      eventId: ' event-1 ', slotId: ' ' + slotId + ' ', stageId: ' stage-1 ', userId: ' u '
    });
    expect(get).toHaveBeenCalledTimes(1);
    const [[url, { params }]] = get.mock.calls;
    expect(url).toMatch(/\/activities\/events\/tournament-groups\/stage-groups$/);
    expect(params.toString()).toBe('eventId=event-1&stageId=stage-1&slotId=' + slotId + '&userId=u&view=snapshot');
    expect(result).toMatchObject({ groups: [{ id: 'group' }], leaderboard: {
      eventId: slotId, subEventId: 'stage-1', title: 'Qualifiers'
    } });
  });

  it('keeps groups available without standings and leaves group-only reads independent', async () => {
    const service = TestBed.inject(HttpEventsService);
    const query = { eventId: 'e', stageId: 's' };
    expect(await service.queryTournamentStageGroups({ ...query, stageId: ' ' })).toEqual([]);
    expect(await service.queryTournamentStageSnapshot({ ...query, eventId: '' })).toEqual({ groups: [], leaderboard: null });
    expect(get).not.toHaveBeenCalled();
    get.mockReturnValueOnce(of({ groups: [{ id: 'a' }], leaderboard: null }))
      .mockReturnValueOnce(of([{ id: 'b' }])).mockReturnValueOnce(of(null));
    expect(await service.queryTournamentStageSnapshot(query)).toMatchObject({ groups: [{ id: 'a' }], leaderboard: null });
    expect(await service.queryTournamentStageGroups(query)).toMatchObject([{ id: 'b' }]);
    expect(get.mock.calls[1][1].params.toString()).toBe('eventId=e&stageId=s');
    expect(await service.queryTournamentStageSnapshot(query)).toEqual({ groups: [], leaderboard: null });
    expect(get).toHaveBeenCalledTimes(3);
  });

  it('returns the full stored event counter snapshot beside the selected bucket page', async () => {
    post.mockReturnValue(of({
      items: [],
      total: 0,
      nextCursor: null,
      eventCounters: {
        all: 0,
        active: 0,
        pending: 0,
        invitations: 0,
        hosting: 0,
        drafts: 0,
        trash: 0
      }
    }));

    await expect(TestBed.inject(HttpEventsService).queryActivitiesEventDTOPage('user-1', {
      page: 0,
      pageSize: 20,
      filters: { eventScopeFilter: 'active-events' }
    })).resolves.toMatchObject({
      total: 0,
      eventCounters: { all: 0, active: 0, trash: 0 }
    });
  });

  it('keeps Explore poll failures distinct from a successful empty page', async () => {
    post.mockReturnValue(throwError(() => new Error('backend unavailable')));

    await expect(TestBed.inject(HttpEventsService).queryEventExplorePage({
      userId: 'user-1',
      view: 'day',
      order: 'upcoming',
      friendsOnly: false,
      openSpotsOnly: false,
      topic: '',
      limit: 20,
      excludedSourceIds: []
    })).rejects.toThrow('backend unavailable');
  });

  it('converts event editor local wall times to UTC instants before saving', async () => {
    post.mockReturnValue(of({ id: 'event-1' }));
    get.mockReturnValue(of({
      id: 'event-1',
      userId: 'host-1',
      creatorUserId: 'host-1',
      startAtIso: '2026-08-06T16:00:00.000Z',
      endAtIso: '2026-08-06T18:00:00.000Z'
    }));
    const payload = new ActivityEventDetailDTO().apply({
      id: 'event-1',
      userId: 'host-1',
      creatorUserId: 'host-1',
      dateRange: {
        startAt: '2026-08-06T18:00',
        endAt: '2026-08-06T20:00',
        precision: 'minute'
      },
      slotsEnabled: true,
      slotTemplates: [{
        id: 'slot-1',
        startAt: '2026-08-06T18:00',
        overrideDate: null,
        closed: false
      }]
    });

    await TestBed.inject(HttpEventsService).saveActivityEvent(payload);

    const request = post.mock.calls[0]?.[1] as ActivityEventDetailDTO;
    expect(request.startAtIso).toBe(new Date('2026-08-06T18:00').toISOString());
    expect(request.endAtIso).toBe(new Date('2026-08-06T20:00').toISOString());
    expect(request.dateRange).toEqual({
      startAt: request.startAtIso,
      endAt: request.endAtIso,
      precision: 'minute'
    });
    expect(request.slotTemplates).toEqual([{
      id: 'slot-1',
      startAt: new Date('2026-08-06T18:00').toISOString(),
      overrideDate: null,
      closed: false,
      subEventDefinitions: []
    }]);
    expect(payload.startAtIso).toBe('2026-08-06T18:00');
    expect(payload.endAtIso).toBe('2026-08-06T20:00');
    expect(payload.slotTemplates[0]?.startAt).toBe('2026-08-06T18:00');
  });

  it('receives the viewer baskets with the Explore page in one request', async () => {
    const checkoutBasket = { userId: 'user-1', sourceId: 'a', status: 'waiting', items: [{ id: 'item', sourceId: 'a', label: 'Ticket', resultState: 'pending' }],
      pricingSummaryRows: [], lineItems: [], totalAmount: 2, currency: 'USD' };
    post.mockReturnValue(of({ records: [{ id: 'a', checkoutResultState: 'pending', checkoutBasket }, { id: 'b' }] }));
    const page = await TestBed.inject(HttpEventsService).queryEventExplorePage({
      userId: 'user-1', view: 'day', order: 'upcoming', friendsOnly: false, openSpotsOnly: false,
      topic: '', limit: 20, excludedSourceIds: []
    });
    expect(page.records[0].checkoutBasket).toMatchObject({ userId: 'user-1', sourceId: 'a', items: [{ id: 'item' }] });
    expect(post).toHaveBeenCalledTimes(1);
    expect(get).not.toHaveBeenCalled();
  });

  const explore = { userId: ' a ', view: 'day', order: 'upcoming', friendsOnly: false, openSpotsOnly: false,
    topic: '', limit: 20, excludedSourceIds: [' trip ', '', 'trip', null!] } as const;
  const checkout = { userId: ' a ', sourceId: ' trip ', optionalSubEventIds: [], assetSelections: [],
    acceptedPolicyIds: [], appliedPromoCodes: [], lineItems: [], totalAmount: 12, currency: 'EUR' };
  const stateChange = { userId: ' a ', sourceId: ' trip ', checkoutState: 'pay' as const };
  const failure = () => throwError(() => new Error('Forbidden'));
  const empty = { items: [], total: 0, nextCursor: null };

  it('propagates a refused takeover to the confirmation dialog and allows a retry', async () => {
    const service = TestBed.inject(HttpEventsService);
    post.mockReturnValueOnce(failure()).mockReturnValueOnce(of(null));
    await expect(service.takeOverItem(' a ', ' trip ')).rejects.toThrow('Forbidden');
    expect(post).toHaveBeenCalledWith(expect.stringMatching(/events\/take-over$/), { userId: 'a', sourceId: 'trip' });
    await expect(service.takeOverItem('a', 'trip')).resolves.toBeUndefined();
    expect(post).toHaveBeenCalledTimes(2);
    expect(get).not.toHaveBeenCalled();
  });

  it('returns synchronous empty HTTP previews and avoids requests for missing identifiers', async () => {
    const service = TestBed.inject(HttpEventsService);
    const query = { ...explore, userId: '', excludedSourceIds: [] };
    expect(service.peekKnownItemById('a', 'trip')).toBeNull();
    expect(await service.queryActivitiesEventDTOPage(' ', { page: 0, pageSize: 1 })).toEqual(empty);
    expect(await service.queryEventExplorePage(query)).toEqual({ records: [], total: 0, nextCursor: null });
    for (const [userId, id] of [['', 'trip'], ['a', ' ']]) {
      for (const method of ['queryKnownRecordById', 'loadEventDetailById', 'loadInvitationContext', 'loadSubEventsById',
        'loadCheckoutBasketByEvent', 'watchEvent', 'requestJoin', 'leaveEvent', 'querySubEventLeaderboard'] as const) {
        expect(await service[method](userId, id)).toBeNull();
      }
      expect(await service.loadCheckoutSlots({ userId, eventId: id })).toBeNull();
      expect(await service.queryTournamentGroups({ userId, eventId: id })).toBeNull();
      expect(await service.loadCheckoutPaymentAudit(userId, id, 'session')).toBeNull();
      expect(await service.saveCheckoutBasket({ ...checkout, userId, sourceId: id })).toBeNull();
      expect(await service.updateCheckoutBasketState({ ...stateChange, userId, sourceId: id })).toBeNull();
      expect(await service.payEventCheckout({ ...stateChange, userId, sourceId: id })).toBeNull();
    }
    expect(await service.loadCheckoutPaymentAudit('a', 'trip', ' ')).toBeNull();
    expect(await service.validateCheckoutPromoCode({ sourceId: ' ', code: '' })).toBeNull();
    expect(get).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
  });

  it('exports calendar text and loads a single matching event card without a list read', async () => {
    const service = TestBed.inject(HttpEventsService);
    get.mockReturnValueOnce(of('calendar')).mockReturnValueOnce(of({ id: 'trip', title: ' Trip ' }))
      .mockReturnValueOnce(of({ id: 'other' })).mockReturnValueOnce(of(null));
    expect(await service.exportCalendar()).toBe('calendar');
    expect(get).toHaveBeenCalledWith(expect.stringMatching(/calendar\/export$/), { responseType: 'text' });
    expect(await service.queryKnownRecordById(' a ', ' trip ')).toMatchObject({ id: 'trip', title: 'Trip' });
    expect(get.mock.calls[1][1].params.toString()).toBe('userId=a&eventId=trip&view=card');
    expect(await service.queryKnownRecordById('a', 'trip')).toBeNull();
    expect(await service.queryKnownRecordById('a', 'trip')).toBeNull();
    expect(post).not.toHaveBeenCalled();
  });

  it('preserves the filter and cursor for each event scope, with explicit sort taking precedence', async () => {
    const service = TestBed.inject(HttpEventsService);
    post.mockReturnValue(of({ records: [{ id: 'event', full: true }], nextCursor: 'more' }));
    for (const filter of ['all', 'active-events', 'pending', 'invitations', 'my-events', 'drafts', 'watchlist', 'trash'] as const) {
      const result = await service.queryActivitiesEventDTOPage(' a ', { page: 1, pageSize: 2.9, cursor: 'next',
        filters: { eventScopeFilter: filter, secondaryFilter: 'past', hostingPublicationFilter: 'drafts', campaignId: 'campaign' },
        sort: 'relevance', view: 'week' });
      expect(post.mock.lastCall?.[1]).toMatchObject({ userId: 'a', filter, secondaryFilter: 'past', view: 'week',
        sort: 'relevance', hostingPublicationFilter: 'drafts', campaignId: 'campaign', limit: 2, cursor: 'next' });
      expect(result).toMatchObject({ items: [{ id: 'event', full: true }], total: 1, nextCursor: 'more' });
    }
    for (const [view, sort, expected] of [['month', 'date', 'date'], ['week', 'distance', 'distance'],
      ['distance', undefined, 'distance'], ['day', undefined, 'relevance']] as const) {
      await service.queryActivitiesEventDTOPage('a', { page: 0, pageSize: 0, view, sort, filters: { secondaryFilter: 'relevant' } });
      expect(post.mock.lastCall?.[1]).toMatchObject({ view, sort: expected, limit: 10, filter: 'active-events' });
    }
    post.mockReturnValueOnce(of(null));
    expect(await service.queryActivitiesEventDTOPage('a', { page: 0, pageSize: 10 })).toEqual(empty);
  });

  it('accepts array pages and normalizes membership, checkout and fullness without sharing list data', async () => {
    const service = TestBed.inject(HttpEventsService);
    const statuses = ['accepted', 'pending', 'invited', 'trashed', 'suppressed', 'deleted', 'unchanged', 'unknown'];
    const results = ['pending', 'deleted', 'succeeded', 'failed'];
    const rows = statuses.map((currentUserMembershipStatus, i) => ({
      id: String(i), currentUserMembershipStatus, checkoutResultState: results[i], capacityTotal: 2, acceptedMembers: i,
      adminIds: ['a'], pendingMemberUserIds: ['b'], acceptedMemberUserIds: ['a'], invitedMemberUserIds: ['c'],
      pendingRequestMemberUserIds: ['d'], watched: true
    }));
    post.mockReturnValueOnce(of([...rows, { id: 'blank', capacityTotal: 2 }]));
    const page = await service.queryActivitiesEventDTOPage('a', { page: 0, pageSize: 10 });
    expect(page.total).toBe(9);
    expect(page.items.map(row => row.currentUserMembershipStatus)).toEqual([...statuses.slice(0, -1), 'none', 'none']);
    expect(page.items.slice(0, 5).map(row => row.checkoutResultState)).toEqual([...results, null]);
    expect(page.items[1].full).toBe(false);
    expect(page.items[2].full).toBe(true);
    expect(page.items[0].adminIds).not.toBe(rows[0].adminIds);
    expect(page.items[0].acceptedMemberUserIds).not.toBe(rows[0].acceptedMemberUserIds);
  });

  it('distinguishes detail, invitation and sub-event responses and handles unavailable data', async () => {
    const service = TestBed.inject(HttpEventsService);
    const member = { userId: 'a', profile: { name: 'Alex' }, involvements: [{ id: 'in' }] };
    const vipPricingOffer = { id: 'offer' };
    get.mockReturnValueOnce(of({ id: 'trip' })).mockReturnValueOnce(of(null)).mockReturnValueOnce(failure())
      .mockReturnValueOnce(of({ record: { id: 'trip' }, members: [member, {}], vipPricingOffer }))
      .mockReturnValueOnce(of({})).mockReturnValueOnce(of(null)).mockReturnValueOnce(failure());
    expect(await service.loadEventDetailById('a', 'trip')).toBeInstanceOf(ActivityEventDetailDTO);
    expect(await service.loadEventDetailById('a', 'trip')).toBeNull();
    expect(await service.loadEventDetailById('a', 'trip')).toBeNull();
    const data = await service.loadInvitationContext('a', 'trip');
    expect(data?.record?.id).toBe('trip');
    expect(data?.members[0].profile).not.toBe(member.profile);
    expect(data?.members[0].involvements?.[0]).not.toBe(member.involvements[0]);
    expect(data?.vipPricingOffer).toEqual(vipPricingOffer);
    expect(data?.vipPricingOffer).not.toBe(vipPricingOffer);
    expect(await service.loadInvitationContext('a', 'trip')).toMatchObject({ record: null, members: [], vipPricingOffer: null });
    expect(await service.loadInvitationContext('a', 'trip')).toBeNull();
    expect(await service.loadInvitationContext('a', 'trip')).toBeNull();
    for (const mode of ['Casual', 'Tournament', 'Mingle', 'unknown']) {
      post.mockReturnValueOnce(of({ mode }));
      expect(await service.loadSubEventsById('a', 'trip')).toEqual(mode === 'unknown' ? null :
        { mode, slots: [], calendarCells: [], total: null, nextCursor: null, canAccessResources: false });
    }
    post.mockReturnValueOnce(failure());
    expect(await service.loadSubEventsById('a', 'trip')).toBeNull();
  });


  it('reads legacy arrays and current Explore sort keys and returns detached card values', async () => {
    const service = TestBed.inject(HttpEventsService);
    const pricing = { quantityRules: [{ action: { value: 1 } }] };
    const full = {
      id: 'trip', userId: ' a ', type: 'hosting', title: ' Trip ', subtitle: ' Info ', avatar: 'pic', timeframe: 'today',
      adminIds: ['a'], inviter: 'b', unread: 2, activity: 3, trashedAtIso: 'past',
      creatorUserId: 'a', creatorName: 'Alex', creatorInitials: 'A', creatorAvatarUrl: 'url', creatorGender: 'woman',
      creatorCity: 'London', organizerUserId: 'a', visibility: 'Private', blindMode: 'Blind Event',
      startAtIso: 'start', endAtIso: 'end', distanceKm: 3, imageUrl: 'image', imageUrls: ['image'], campaignId: 'campaign',
      sourceLink: 'link', location: 'place', locationCoordinates: { latitude: 47, longitude: 19 }, capacityMin: 1, capacityMax: 4,
      capacityTotal: 4, acceptedMembers: 4, pendingMembers: 2, frequency: 'weekly', paymentDeadlineHours: 8,
      paymentDeadlineEnabled: false, pricing, policies: [{ id: 'terms' }], slotTemplates: [{ id: 'slot' }],
      parentEventId: 'main', slotTemplateId: 'slot', eventType: 'slot', nextSlot: { id: 'next' }, upcomingSlots: [{ id: 'next' }],
      acceptedMemberUserIds: ['a'], pendingMemberUserIds: ['b'], invitedMemberUserIds: ['c'], pendingRequestMemberUserIds: ['d'],
      pendingReason: 'approval', currentUserMembershipStatus: 'accepted', topics: ['sport'],
      subEvents: [{ pricing }, {}], subEventDefinitions: [{ pricing }, {}], mode: 'Mingle', rating: 1, boost: 2, affinity: 3
    };
    const query = { ...explore, excludedSourceIds: [...explore.excludedSourceIds] };
    post.mockReturnValueOnce(of([full, {}, { full: true }, { capacityTotal: 2 }])).mockReturnValueOnce(of({
      records: [full], total: 3.9, nextCursor: 'next', sortKeys: { trip: [1, 2] }
    })).mockReturnValueOnce(of(null));
    const legacy = await service.queryEventExplorePage(query);
    expect(legacy.total).toBe(4);
    expect(legacy.records[3]).toMatchObject({ capacityTotal: 2, acceptedMembers: 0, full: false });
    expect(post.mock.calls[0][1].excludedSourceIds).toEqual(['trip']);
    expect(legacy.records[0]).toMatchObject({ title: 'Trip', full: true, paymentDeadlineEnabled: false, mode: 'Mingle' });
    expect(legacy.records[0].pricing).not.toBe(pricing);
    expect(legacy.records[0].policies?.[0]).not.toBe(full.policies[0]);
    expect(legacy.records[1]).toMatchObject({ full: false, capacityTotal: 0, topics: [], creatorAvatarUrl: null });
    expect(await service.queryEventExplorePage({ ...query, excludedSourceIds: undefined })).toMatchObject({
      records: [{ id: 'trip', exploreSortKey: [1, 2] }], total: 3, nextCursor: 'next'
    });
    expect(await service.queryEventExplorePage(query)).toEqual({ records: [], total: 0, nextCursor: null });
  });

  it('keeps the explicit parent availability when joining the last place in a slot', async () => {
    const service = TestBed.inject(HttpEventsService);
    const slot = { sourceId: 'trip', slotSourceId: 'round', acceptedMembers: 2, capacityTotal: 2 };
    post.mockReturnValueOnce(of({ ...slot, full: false })).mockReturnValueOnce(of({ ...slot, full: true }));
    expect((await service.requestJoin('a', 'trip', { slotSourceId: 'round' }))?.full).toBe(false);
    expect((await service.requestJoin('a', 'trip', { slotSourceId: 'round' }))?.full).toBe(true);
  });

  it('maps event actions once and preserves explicit pending status, counters and payment links', async () => {
    const service = TestBed.inject(HttpEventsService);
    const result = { sourceId: ' trip ', action: ' join ', membershipStatus: 'pending', slotSourceId: 'slot',
      acceptedMembers: 2, pendingMembers: 1, capacityTotal: 1, paymentSessionId: 's', reason: 'note', counterDelta: {},
      paymentStatus: 'paid', paymentUrl: ' url ', pendingReason: 'approval' };
    post.mockReturnValue(of(result));
    for (const route of ['cancel', 'trash', 'publish', 'unpublish', 'restore'] as const) {
      expect(await service[`${route}Item`](' a ', ' trip ')).toMatchObject({
        sourceId: 'trip', membershipStatus: 'pending', full: true, capacityTotal: 2, paymentUrl: 'url', changed: true
      });
      expect(post.mock.lastCall).toEqual([expect.stringContaining('/events/' + route), { userId: 'a', sourceId: 'trip' }]);
    }
    expect(post).toHaveBeenCalledTimes(5);
    expect(get).not.toHaveBeenCalled();
    post.mockReturnValueOnce(of({})).mockReturnValueOnce(of({ sourceId: 'trip', membershipStatus: 'unchanged' }))
      .mockReturnValueOnce(of({ sourceId: 'trip', changed: false, full: true }));
    expect(await service.cancelItem('a', 'trip')).toBeNull();
    expect((await service.trashItem('a', 'trip'))?.changed).toBe(false);
    expect(await service.restoreItem('a', 'trip')).toMatchObject({ full: true, changed: false });
  });

  it('normalizes watch replies, including a missing or blank echoed ID', async () => {
    const service = TestBed.inject(HttpEventsService);
    post.mockReturnValueOnce(of({ watched: true, changed: true, eventCounters: { active: 3.5, pending: -1 } }))
      .mockReturnValueOnce(of({ sourceId: ' ', watched: false })).mockReturnValueOnce(of(null));
    expect(await service.watchEvent('a', ' t ')).toMatchObject({
      sourceId: 't', watched: true, changed: true, eventCounters: { active: 3, pending: 0, trash: 0 }
    });
    expect(await service.unwatchEvent('a', 't')).toMatchObject({ sourceId: 't', watched: false, changed: false });
    expect(post.mock.lastCall?.[0]).toContain('/events/unwatch');
    expect(await service.watchEvent('a', 't')).toBeNull();
  });

  const ticket = { id: 'ticket', kind: 'event' as const, label: 'Ticket', detail: '', sourceId: 'trip',
    quantity: 1, status: 'waiting' as const, amount: 12, currency: 'EUR', pricingSummaryRows: [] };

  it('sends basket totals only with checkout items and retains the requested join and leave scope', async () => {
    const service = TestBed.inject(HttpEventsService);
    post.mockReturnValueOnce(of({ sourceId: 'trip' })).mockReturnValueOnce(of({ sourceId: 'trip', pendingReason: 'waitlist' }))
      .mockReturnValue(of({ sourceId: 'trip', acceptedMembers: 1, capacityTotal: 4 }));
    expect(await service.requestJoin('a', 'trip')).toMatchObject({ membershipStatus: 'accepted', full: false });
    expect(post.mock.lastCall?.[1].currency).toBeUndefined();
    expect(await service.requestJoin('a', 'trip', { pendingReason: 'waitlist', basketItems: [ticket] }))
      .toMatchObject({ pendingReason: 'waitlist', membershipStatus: 'pending' });
    expect(post.mock.lastCall?.[1]).toMatchObject({ totalAmount: 0, currency: 'USD', lineItems: [], pricingSummaryRows: [] });
    await service.requestJoin('a', 'trip', { ...checkout, slotSourceId: ' slot ', paymentSessionId: ' pay ',
      basketItems: [ticket], pricingSummaryRows: [], pendingReason: 'approval', checkoutState: 'confirmed' });
    expect(post.mock.lastCall?.[1]).toMatchObject({ slotSourceId: 'slot', paymentSessionId: 'pay', totalAmount: 12,
      currency: 'EUR', checkoutState: 'confirmed', pendingReason: 'approval' });
    await service.leaveEvent('a', 'trip');
    expect(post.mock.lastCall?.[1]).toMatchObject({ removeMembershipOnly: false, checkoutState: null, slotSourceId: null });
    await service.leaveEvent('a', 'trip', { removeMembershipOnly: true, slotSourceId: ' slot ', checkoutSessionId: ' s ',
      checkoutState: 'cancelled', checkoutResultState: 'deleted' });
    expect(post.mock.lastCall?.[1]).toMatchObject({ removeMembershipOnly: true, slotSourceId: 'slot', checkoutSessionId: 's' });
  });

  it('isolates basket reads and writes and routes authorization and payment once each', async () => {
    const service = TestBed.inject(HttpEventsService);
    const basket = { ...checkout, status: 'waiting', items: [ticket] };
    get.mockReturnValueOnce(of(basket)).mockReturnValueOnce(failure());
    expect((await service.loadCheckoutBasketByEvent(' a ', ' trip '))?.items[0]).not.toBe(ticket);
    expect(get.mock.calls[0][1].params.toString()).toBe('userId=a&sourceId=trip');
    expect(await service.loadCheckoutBasketByEvent('a', 'trip')).toBeNull();
    post.mockReturnValueOnce(of(basket)).mockReturnValueOnce(failure()).mockReturnValueOnce(of(basket))
      .mockReturnValueOnce(of({ sourceId: 'trip' }));
    expect((await service.saveCheckoutBasket(checkout))?.items[0].id).toBe('ticket');
    expect(await service.saveCheckoutBasket(checkout)).toBeNull();
    expect((await service.updateCheckoutBasketState(stateChange))?.status).toBe('waiting');
    expect((await service.payEventCheckout(stateChange))?.sourceId).toBe('trip');
    expect(post.mock.lastCall?.[2]).toEqual({});
    const session = { id: 'session' };
    for (const result of [session, null]) {
      post.mockReturnValue(of(result));
      expect(await service.authorizeCheckout(checkout)).toEqual(result);
      expect(withRequestTimeout.mock.lastCall?.[3]).toBe(120000);
    }
  });


  it('normalizes optional sessions, calendar days and slots including missing prices and identifiers', async () => {
    const service = TestBed.inject(HttpEventsService);
    const query = { userId: ' a ', eventId: ' trip ' };
    const price = { key: 'ticket', amount: 12 };
    const slot = { id: 's', parentEventId: 'trip', slotSourceId: 'source', slotTemplateId: 'template', title: ' Dinner ',
      timeframe: 'today', startAtIso: 'start', endAtIso: 'end', capacityTotal: 7, acceptedMembers: 3, pendingMembers: 2,
      availableSlots: 4, bookedByViewer: true, amount: 12, currency: 'EUR', pricingSummaryRows: [price] };
    post.mockReturnValueOnce(of({ eventId: 'trip', mode: 'Casual', days: [{ dateKey: ' day ', slotCount: 1,
      availableSlots: 2, bookedByViewer: true, lowestAmount: 12, currency: 'EUR' }, {}],
      slots: [slot, { id: 'fallback' }, {}], total: 3, nextCursor: ' next ', currency: 'EUR',
      optionalSubEvents: [{ id: 't', name: ' Walk ', description: ' Tour ', startAt: 'start', endAt: 'end',
        capacityTotal: 2, reservedCount: 1, availableCount: 1, amount: 12, currency: 'EUR', pricingSummaryRows: [price] }, {}]
    })).mockReturnValueOnce(of({})).mockReturnValueOnce(of(null)).mockReturnValueOnce(failure());
    const result = await service.loadCheckoutSlots(query);
    expect(result).toMatchObject({ total: 3, eventId: 'trip', nextCursor: 'next', currency: 'EUR' });
    expect(result?.days[0]).toMatchObject({ dateKey: 'day', lowestAmount: 12 });
    expect(result?.days[1]).toMatchObject({ currency: 'USD', availableSlots: 0 });
    expect(result?.slots.map(item => item.slotSourceId)).toEqual(['source', 'fallback', null]);
    expect(result?.slots[0].pricingSummaryRows[0]).not.toBe(price);
    expect(result?.optionalSubEvents?.[0]).toMatchObject({ description: 'Tour', name: 'Walk' });
    expect(result?.optionalSubEvents?.[1].currency).toBe('USD');
    expect(await service.loadCheckoutSlots(query)).toMatchObject({ days: [], slots: [], optionalSubEvents: [], currency: 'USD' });
    expect(await service.loadCheckoutSlots(query)).toBeNull();
    expect(await service.loadCheckoutSlots(query)).toBeNull();
  });

  it('retains the payment audit data and isolates adjustments, policy and pricing details', async () => {
    const service = TestBed.inject(HttpEventsService);
    const audit = { id: ' pay ', userId: 'a', sourceId: 'trip', checkoutSessionId: 's', provider: 'provider', status: 'paid',
      bookingStartAtIso: 'start', bookingEndAtIso: 'end', bookingStatus: 'booked', auditKind: 'adjustment',
      revisionNumber: 2, adjustmentAmount: -2, bookingQuantity: 0, supersedesPaymentId: 'prior', amount: 8, currency: 'EUR',
      cancellationPolicy: { rules: [] }, refundPreview: { amount: 2 }, basketItems: [ticket],
      pricingSummaryRows: [{ key: 'ticket', label: 'Ticket', detail: 'fee', multiplier: 2, amount: 12, currency: 'USD' },
        { label: 'Total' }, {}], lineItems: [{ id: '1', label: 'Pass', detail: 'item', currency: 'EUR', amount: 10 }, {}, { id: '2' }],
      joinedAtIso: 'joined', createdAtIso: 'created' };
    get.mockReturnValueOnce(of(audit)).mockReturnValueOnce(of({})).mockReturnValueOnce(of(null)).mockReturnValueOnce(failure());
    const read = () => service.loadCheckoutPaymentAudit(' a ', ' trip ', ' s ');
    const result = await read();
    expect(get.mock.calls[0][1].params.toString()).toBe('userId=a&sourceId=trip&paymentSessionId=s');
    expect(result).toMatchObject({ id: 'pay', bookingQuantity: 1, adjustmentAmount: -2, auditKind: 'adjustment' });
    expect(result?.cancellationPolicy).not.toBe(audit.cancellationPolicy);
    expect(result?.refundPreview).not.toBe(audit.refundPreview);
    expect(result?.lineItems).toHaveLength(1);
    expect(result?.pricingSummaryRows[2]).toMatchObject({ key: 'pricing', label: 'Pricing', amount: null, currency: 'EUR' });
    expect(await read()).toMatchObject({ adjustmentAmount: null, auditKind: 'payment', currency: 'USD', lineItems: [] });
    expect(await read()).toBeNull();
    expect(await read()).toBeNull();
  });

  it('uses the submitted promotion code when the response omits it and rejects incomplete offers', async () => {
    const service = TestBed.inject(HttpEventsService);
    const validate = () => service.validateCheckoutPromoCode({ sourceId: 'trip', code: ' early ' });
    post.mockReturnValueOnce(of({ valid: true, promoCode: { action: { kind: 'decrease_percent' } } }))
      .mockReturnValueOnce(of({ valid: true })).mockReturnValueOnce(of({ valid: false, message: 'Expired' }))
      .mockReturnValueOnce(of(null)).mockReturnValueOnce(failure());
    expect(await validate()).toMatchObject({ code: 'EARLY', promoCode: { code: 'EARLY', action: { value: 0 } } });
    expect(await validate()).toMatchObject({ valid: false, messageKey: 'event.checkout.promo.invalid' });
    expect(await validate()).toMatchObject({ valid: false, message: 'Expired', messageKey: null });
    expect(await validate()).toBeNull();
    expect(await validate()).toBeNull();
  });

  it('returns no saved event after an empty or failed write without a second request', async () => {
    const service = TestBed.inject(HttpEventsService);
    const payload = new ActivityEventDetailDTO().apply({ id: 'trip', userId: 'a', title: 'Trip' });
    post.mockReturnValueOnce(of(null)).mockReturnValueOnce(failure());
    expect(await service.saveActivityEvent(payload)).toBeNull();
    expect(await service.saveActivityEvent(payload)).toBeNull();
    expect(get).not.toHaveBeenCalled();
  });

  it('normalizes Mingle participants and round parameters without sending an invalid command', async () => {
    const service = TestBed.inject(HttpEventsService);
    const participant = { userId: ' a ', name: ' Alex ', initials: ' A ', avatarUrl: ' pic ' };
    get.mockReturnValueOnce(of({ eventId: 'trip', roundNumber: 2, plannedRounds: 4, remainingSeconds: 30,
      tableNumber: 3, tables: [{ tableNumber: 3, subEventId: 's', memberOwnerId: 'o', participants: [participant, {}] }, {}],
      revision: 5, canManage: true, waitingForTable: true })).mockReturnValueOnce(of({ eventId: 'trip' }))
      .mockReturnValueOnce(of({ eventId: 'trip', tableNumber: 0 })).mockReturnValueOnce(of(null));
    expect(await service.queryMingleState(null!)).toBeNull();
    const state = await service.queryMingleState(' a ', ' trip ', 2.8);
    expect(get.mock.calls[0][1].params.toString()).toBe('userId=a&eventId=trip&roundNumber=2');
    expect(state?.tables[0].participants).toEqual([{ userId: 'a', name: 'Alex', initials: 'A', avatarUrl: 'pic' }]);
    expect(state?.tables[1]).toMatchObject({ tableNumber: 1, participants: [] });
    expect(await service.queryMingleState('a')).toMatchObject({ tableNumber: null, tables: [], remainingSeconds: 0 });
    expect((await service.queryMingleState('a'))?.tableNumber).toBe(1);
    expect(await service.queryMingleState('a')).toBeNull();
    for (const [event, user, action] of [[null!, 'a', 'pause'], ['trip', null!, 'pause'], ['trip', 'a', null!]]) {
      expect(await service.applyMingleAction(event, user, action)).toBeNull();
    }
    expect(post).not.toHaveBeenCalled();
    post.mockReturnValueOnce(of({ eventId: 'trip', revision: 6 })).mockReturnValueOnce(of(null));
    expect((await service.applyMingleAction(' trip ', ' a ', ' PAUSE ', 5))?.revision).toBe(6);
    expect(post.mock.calls[0][1]).toEqual({ actorUserId: 'a', eventId: 'trip', action: 'pause', expectedRevision: 5 });
    expect(await service.applyMingleAction('trip', 'a', 'resume')).toBeNull();
  });

  it('uses the slot for tournament group writes and normalizes stage and resource capacities', async () => {
    const service = TestBed.inject(HttpEventsService);
    const group = { actorUserId: ' a ', eventId: 'trip', subEventId: ' stage ', groupId: ' g ', name: ' Team ',
      capacityMin: 2.8, capacityMax: 1, slotId: ' slot ' };
    const response = { eventId: ' ', title: ' Cup ', subtitle: ' Details ', canManage: true, stages: [
      { subEventId: 'stage', stageNumber: 4, title: ' ', description: 'First', location: 'Field', stageStatus: 'open',
        startAt: 'start', endAt: 'end', leaderboardType: 'Fifa', advancePerGroup: 2,
        groups: [{ id: 'g', name: 'Team', source: 'manual', capacityMin: 2, capacityMax: 1,
          membersAccepted: 2, membersPending: 1, memberOwnerType: 'event', memberOwnerId: 'trip', viewerAccepted: true,
          resourceMetricsByType: { car: { accepted: 2, pending: 1, capacityMin: 1, capacityMax: 2 }, bed: {} } },
          {}, { id: ' ', source: ' ', name: ' ' }] }, {}, { subEventId: 's2', title: 'Final' }
    ] };
    get.mockReturnValueOnce(of(response)).mockReturnValueOnce(of(null));
    const data = await service.queryTournamentGroups({ userId: ' a ', eventId: ' trip ' });
    expect(data).toMatchObject({ title: 'Cup', eventId: 'trip', canManage: true });
    expect(data?.stages).toHaveLength(2);
    expect(data?.stages[0].title).toBe('Stage 4');
    expect(data?.stages[0].groups).toMatchObject([
      { id: 'g', capacityMax: 2, resourceMetricsByType: { car: { accepted: 2 }, bed: { pending: 0 } } },
      { id: 'stage-group-2', name: 'Group 2' }
    ]);
    expect(await service.queryTournamentGroups({ eventId: 'trip', userId: 'a' })).toBeNull();
    post.mockReturnValue(of({}));
    expect((await service.saveTournamentGroup(group))?.eventId).toBe('slot');
    expect(post.mock.lastCall?.[1]).toMatchObject({ actorUserId: 'a', slotId: 'slot', groupId: 'g', capacityMin: 2 });
    expect((await service.deleteTournamentGroup(group))?.eventId).toBe('slot');
    const base = { ...group, slotId: undefined, capacityMin: 0, capacityMax: 0 };
    expect((await service.saveTournamentGroup({ ...base, groupId: undefined }))?.eventId).toBe('trip');
    expect(post.mock.lastCall?.[1]).toMatchObject({ groupId: null, slotId: null });
    expect((await service.deleteTournamentGroup(base))?.eventId).toBe('trip');
    for (const query of [{ eventId: '', stageId: 's' }, { eventId: 'trip', stageId: ' ' }]) {
      expect(await service.queryTournamentStageGroups(query)).toEqual([]);
      expect(await service.queryTournamentStageSnapshot(query)).toEqual({ groups: [], leaderboard: null });
    }
  });

  it('keeps only valid leaderboard rows and maps both legacy and current member fields', async () => {
    const service = TestBed.inject(HttpEventsService);
    const rows = ['DQ', 'R', 'V', 'A'].map((participantState, i) => ({
      memberId: 'm' + i, memberName: i ? ' Alex ' : ' ', participantState, total: 3, updates: 2, positionLabel: ' 1 ',
      points: 2, played: 3, wins: 1, draws: 1, losses: 1, goalsFor: 4, goalsAgainst: 3, goalDiff: 1
    }));
    const group = {
      groupId: ' g ', title: ' Team ', advancePerGroup: 2, advancingMemberIds: [' m0 ', null], memberCount: 2,
      members: [{ id: 'm0', name: 'Alex', initials: 'A', avatarUrl: 'url' }, { memberId: 'm1', memberName: 'Ben' },
        { id: 'm2', name: ' ' }, {}],
      scoreEntries: [{ id: '1', memberId: 'm0', value: 4.9, note: ' point ', createdAtMs: 42 }, {}, { id: '2' }],
      fifaMatches: [{ id: 'f', homeMemberId: 'm0', awayMemberId: 'm1', homeScore: 2, awayScore: 1, note: ' note ', createdAtMs: 42 },
        {}, { id: 'bad' }, { id: 'bad2', homeMemberId: 'm0' }], scoreRows: [...rows, {}], fifaRows: [...rows, {}]
    };
    get.mockReturnValueOnce(of({ eventId: ' ', subEventId: ' ', title: ' Board ', leaderboardType: 'Fifa',
      groups: [group, {}, { groupId: ' ', title: ' ' }] }));
    const board = await service.querySubEventLeaderboard(' trip ', ' stage ');
    expect(board).toMatchObject({ eventId: 'trip', subEventId: 'stage', title: 'Board', leaderboardType: 'Fifa' });
    const first = board!.groups[0];
    expect(first.advancingMemberIds).toEqual(['m0']);
    expect(first.members.map(m => m.name)).toEqual(['Alex', 'Ben', 'Member']);
    expect(first.scoreEntries).toMatchObject([{ id: '1', value: 4, stageId: 'stage', groupId: 'g' }]);
    expect(first.fifaMatches).toMatchObject([{ id: 'f', homeScore: 2, awayScore: 1 }]);
    expect(first.fifaRows.map(row => row.participantState)).toEqual(['DQ', 'R', 'V', 'A']);
    expect(first.scoreRows.map(row => row.participantState)).toEqual(['DQ', 'R', 'V', 'A']);
    expect(board?.groups[2]).toMatchObject({ groupId: 'group-3', title: 'Group 3' });
  });

  it('sends scores and stage actions with normalized identifiers and optional values', async () => {
    const service = TestBed.inject(HttpEventsService);
    const score = { actorUserId: 'a', eventId: 'trip', subEventId: 'stage', groupId: 'g', mode: 'Score' };
    for (const invalid of [{ eventId: '' }, { subEventId: ' ' }, { groupId: '' }]) {
      expect(await service.upsertSubEventLeaderboardEntry({ ...score, ...invalid })).toBeNull();
    }
    expect(post).not.toHaveBeenCalled();
    post.mockReturnValue(of({}));
    for (const value of [undefined, null, 0, 3.8]) {
      const match = await service.upsertSubEventLeaderboardEntry({ ...score, scoreValue: value, homeScore: value, awayScore: value });
      expect(match).toMatchObject({ eventId: 'trip', subEventId: 'stage', groups: [] });
      expect(post.mock.lastCall?.[1]).toMatchObject({ mode: 'Score', scoreValue: value == null ? null : Math.trunc(value) });
    }
    await service.upsertSubEventLeaderboardEntry({ ...score, mode: 'Fifa', memberId: ' m ', note: ' n ',
      homeMemberId: ' a ', awayMemberId: ' b ', homeScore: -1, awayScore: 2 });
    expect(post.mock.lastCall?.[1]).toMatchObject({ mode: 'Fifa', memberId: 'm', homeMemberId: 'a', awayMemberId: 'b', homeScore: 0, note: 'n' });
    const action = { userId: 'a', sourceId: 'trip', action: ' advance ' };
    await service.applyStageAction({ ...action, subEventIndex: 2.3, reason: ' good ', slotSourceId: ' s ', subEventId: ' stage ' });
    expect(post.mock.lastCall?.[1]).toMatchObject({ action: 'advance', subEventIndex: 2, reason: 'good', slotSourceId: 's', subEventId: 'stage' });
    post.mockReturnValueOnce(of(null));
    expect(await service.applyStageAction(action)).toBeNull();
    expect(post.mock.lastCall?.[1]).toMatchObject({ subEventIndex: null, reason: null, slotSourceId: null, subEventId: null });
  });


  it('uses the default API root and sends an empty code when an older draft has none', async () => {
    const url = environment.apiBaseUrl;
    try {
      Object.assign(environment, { apiBaseUrl: undefined });
      post.mockReturnValueOnce(of(null));
      await TestBed.inject(HttpEventsService).validateCheckoutPromoCode({ sourceId: 'trip', code: null! });
      expect(post).toHaveBeenCalledWith('/api/activities/events/checkout/promo-code/validate', { sourceId: 'trip', code: '' });
    } finally {
      environment.apiBaseUrl = url;
    }
  });

  it('falls back to USD and the invoice currency for whitespace-only amounts and labels', async () => {
    const service = TestBed.inject(HttpEventsService);
    const blank = { currency: ' ' };
    post.mockReturnValueOnce(of({ ...blank, slots: [blank], days: [blank], optionalSubEvents: [blank] }));
    expect(await service.loadCheckoutSlots({ userId: 'a', eventId: 'trip' })).toMatchObject({
      currency: 'USD', days: [{ currency: 'USD' }], slots: [{ currency: 'USD' }], optionalSubEvents: [{ currency: 'USD' }]
    });
    get.mockReturnValueOnce(of({ ...blank, auditKind: ' ' })).mockReturnValueOnce(of({
      currency: 'EUR', pricingSummaryRows: [blank], lineItems: [{ ...blank, id: 'line', label: 'Ticket' }]
    }));
    expect(await service.loadCheckoutPaymentAudit('a', 'trip', 's')).toMatchObject({ currency: 'USD', auditKind: 'payment' });
    expect(await service.loadCheckoutPaymentAudit('a', 'trip', 's')).toMatchObject({
      pricingSummaryRows: [{ currency: 'EUR' }], lineItems: [{ currency: 'EUR' }]
    });
  });

});
