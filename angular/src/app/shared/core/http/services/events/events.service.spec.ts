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

  it('loads a tournament snapshot leaderboard from the selected slot owner', async () => {
    get.mockImplementation((url: string) => url.endsWith('/tournament-groups/stage-groups')
      ? of([])
      : of({
        eventId: 'event-1:slot:weekly:2026-09-01T01:28:16Z',
        subEventId: 'stage-1',
        subEventName: 'Qualifiers',
        leaderboardType: 'Score',
        groups: []
      }));

    await TestBed.inject(HttpEventsService).queryTournamentStageSnapshot({
      eventId: 'event-1',
      slotId: ' event-1:slot:weekly:2026-09-01T01:28:16Z ',
      stageId: 'stage-1'
    });

    const leaderboardCall = get.mock.calls.find(([url]) => url.endsWith('/activities/events/leaderboard'));
    expect(leaderboardCall?.[1].params.get('eventId'))
      .toBe('event-1:slot:weekly:2026-09-01T01:28:16Z');
    expect(leaderboardCall?.[1].params.get('subEventId')).toBe('stage-1');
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

  it('keeps legacy event-list read failures distinct from successful empty arrays', async () => {
    get.mockReturnValue(throwError(() => new Error('backend unavailable')));

    await expect(TestBed.inject(HttpEventsService).queryTrashedItemsByUser('user-1'))
      .rejects.toThrow('backend unavailable');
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
});
